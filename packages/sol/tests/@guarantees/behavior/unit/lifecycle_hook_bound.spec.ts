import { test } from '@japa/runner'
import HookRegistry, { TENANT_HOOK_DEADLINE_MS } from '../../../../src/sdk/hook_registry.js'
import { pluginName } from '../../../../src/sdk/brands.js'
import type { ExtensionRun } from '../../../../src/sdk/execute_extension.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'

/**
 * F26's witnesses: a lifecycle hook runs through sol's invoker, with a deadline, a signal and the
 * name of whoever registered it.
 *
 * WHAT THE LEDGER ROW SAYS AND WHY IT IS ONE CHOKE RATHER THAN 25 PATCHES.
 * `design/core-readiness/FINDINGS.md`'s F26 reads: "`HookRegistry.run` invokes host- and
 * satellite-supplied hooks with no deadline, no abort signal and no attribution, the one seam family
 * with none of the three, while the authorizer chain and the audit fan-out both go through
 * `executeExtension`". Its remedy is "route hook invocation through `executeExtension` and carry a
 * registration label on each hook", and `AUDIT-2026-09-14.md`'s finding 28 counts the subject at 25
 * `hooks.run(` call sites. Measured on 2026-11-26: 25 exactly, over eleven files, which is eight ace
 * commands, two jobs and the healer. The task that opened this wave read it as seven commands; the
 * extra three files are `tenant_reprovision.ts`, `jobs/install_tenant.ts`, `jobs/uninstall_tenant.ts`
 * and `lifecycle/tenant_healer.ts`. None of that changes where the repair goes: every one of those
 * sites calls the same `run`, so the deadline, the signal and the label land once.
 *
 * WHAT NO CASE HERE REACHES. A real provisioning run: these drive the registry directly, because the
 * 25 callers need an ace command or a queue job and this package has no tier for either. What the
 * cases cover is the property the callers all inherit from one function, which is the whole reason
 * F26's remedy is a choke.
 */

const tenant = { id: 'acme' } as unknown as TenantModelContract

/** A hook that records whether it was handed a run, and what was on it. */
function recording(seen: Array<{ hasSignal: boolean; hasCaps: boolean }>) {
  return (_ctx: { tenant: TenantModelContract }, run: ExtensionRun) => {
    seen.push({ hasSignal: run?.signal instanceof AbortSignal, hasCaps: run?.caps !== undefined })
  }
}

test.group('F26 a lifecycle hook is invoked through sol invoker', () => {
  test('the hook receives a run carrying the deadline signal and the capability', async ({
    assert,
  }) => {
    const seen: Array<{ hasSignal: boolean; hasCaps: boolean }> = []
    const hooks = new HookRegistry()
    hooks.before('provision', recording(seen))
    await hooks.run('before', 'provision', { tenant })
    assert.deepEqual(seen, [{ hasSignal: true, hasCaps: true }])
  })

  test('a before-hook that overruns its deadline aborts the operation rather than blocking it', async ({
    assert,
  }) => {
    // F26's sentence verbatim: "a hanging `before:provision` hook blocks tenant provisioning
    // indefinitely". The deadline is passed explicitly here because the default is ten minutes and
    // a spec is not the place to find that out; the DEFAULT being generous is the design, and the
    // parameter being there is what makes it testable at all.
    const hooks = new HookRegistry()
    hooks.before('provision', () => new Promise<void>(() => {}))
    await assert.rejects(
      () => hooks.run('before', 'provision', { tenant }, 25),
      /exceeded its 25ms execution deadline/
    )
  })

  test('an after-hook that overruns its deadline is logged and the operation continues', async ({
    assert,
  }) => {
    // The two phases keep the postures the frozen contract gave them, and a timeout is just another
    // throw: `define_plugin.ts`'s `provisionExtensions` relies on an after-hook failure being
    // logged rather than propagated, and this is the case that says a deadline did not change that.
    const ran: string[] = []
    const hooks = new HookRegistry()
    hooks.after('provision', () => new Promise<void>(() => {}))
    hooks.after('provision', () => {
      ran.push('second')
    })
    await hooks.run('after', 'provision', { tenant }, 25)
    assert.deepEqual(ran, ['second'], 'a hung after-hook must not swallow the ones behind it')
  })

  test('a hook that threads the signal is told when the deadline fired', async ({ assert }) => {
    // The honest half of "a deadline, not cancellation": sol aborts the signal, and only a
    // cooperative hook unwinds. A hook that ignores it runs on in the background, which
    // `execute_extension.ts` documents and which no test here can observe.
    let aborted = false
    const hooks = new HookRegistry()
    hooks.after('provision', async (_ctx, run) => {
      await new Promise<void>((resolve) => {
        run.signal.addEventListener('abort', () => {
          aborted = true
          resolve()
        })
      })
    })
    await hooks.run('after', 'provision', { tenant }, 25)
    assert.isTrue(aborted, 'the hook must be able to learn that its deadline passed')
  })

  test('the default deadline is a hang backstop and not a budget', ({ assert }) => {
    // Pinned so that lowering it to something request-shaped is a failing spec rather than a quiet
    // change: a backup hook moves data and a provision hook may run a migration, so a number that
    // looks tidy here breaks a host whose hook is legitimately slow.
    assert.isAtLeast(TENANT_HOOK_DEADLINE_MS, 600_000)
  })

  test('a hook registered by a plugin carries that plugin into the invocation', async ({
    assert,
  }) => {
    const plugin = pluginName('reporting')
    const seen: Array<string | undefined> = []
    const hooks = new HookRegistry()
    hooks.after(
      'provision',
      (_ctx, run) => {
        seen.push(run.caps.plugin)
      },
      plugin
    )
    await hooks.run('after', 'provision', { tenant })
    assert.deepEqual(
      seen,
      [plugin],
      'the registration label is what the ledger row says was missing'
    )
  })

  test("a host's own declarative hook carries no plugin, which is not an omission", async ({
    assert,
  }) => {
    const seen: Array<string | undefined> = []
    const hooks = new HookRegistry()
    hooks.loadDeclarative({
      afterProvision: (_ctx, run) => {
        seen.push(run.caps.plugin)
      },
    })
    await hooks.run('after', 'provision', { tenant })
    assert.deepEqual(seen, [undefined], 'config.hooks is the host’s, and the host is not a plugin')
  })

  test('a one-parameter hook written before this wave still compiles and still runs', async ({
    assert,
  }) => {
    // The asymmetry PLT-01 documented, applied here: the second parameter binds the INVOKER, which
    // can no longer call a hook with nothing, and not the author. Every hook in every host that
    // ignores the run keeps working, which is what makes F26 additive for authors.
    const ran: string[] = []
    const hooks = new HookRegistry()
    hooks.after('provision', (ctx) => {
      ran.push(ctx.tenant.id)
    })
    await hooks.run('after', 'provision', { tenant })
    assert.deepEqual(ran, ['acme'])
  })

  test('hooks still run in registration order, and the invoker did not reorder them', async ({
    assert,
  }) => {
    const ran: string[] = []
    const hooks = new HookRegistry()
    hooks.after('provision', () => {
      ran.push('first')
    })
    hooks.after('provision', () => {
      ran.push('second')
    })
    await hooks.run('after', 'provision', { tenant })
    assert.deepEqual(ran, ['first', 'second'])
  })

  test('a before-hook that throws still propagates, which is the posture the carry landed', async ({
    assert,
  }) => {
    const hooks = new HookRegistry()
    hooks.before('destroy', () => {
      throw new Error('refusing')
    })
    await assert.rejects(() => hooks.run('before', 'destroy', { tenant }), /refusing/)
  })
})

test.group('F26 the after-hook failure LOG carries the plugin', () => {
  /**
   * Capture what the registry writes when it reports an after-hook failure.
   *
   * It writes to `console.error`, and in this tier that is the path actually taken rather than a
   * fallback nobody reaches: `#logAfterFailure` resolves the logger with
   * `await import('@adonisjs/core/services/logger')`, which THROWS in a process that has not booted
   * an app, and this tier has no app. That is the same property `jobs/uninstall_tenant.ts` has and
   * which EGR-06 is about, used here on purpose.
   */
  function captureStderr<T>(fn: () => Promise<T>): Promise<{ result: T; lines: string[] }> {
    const lines: string[] = []
    const original = console.error
    console.error = (...args: unknown[]) => {
      lines.push(args.map((a) => String(a)).join(' '))
    }
    return fn()
      .then((result) => ({ result, lines }))
      .finally(() => {
        console.error = original
      })
  }

  test('THE ROW COMPLAINT IS ABOUT THE LOG LINE AND THIS IS THE CASE THAT READS IT', async ({
    assert,
  }) => {
    // WRITTEN BECAUSE A MUTANT SURVIVED THE WHOLE SUITE, which is the second time in this wave that
    // the explanation was the witness and not the guard. F26's row says an `after` failure "is
    // logged with `phase` and `event` and never the plugin that registered it", and the wave's
    // first witnesses asserted the plugin reaches the hook's CAPABILITY, which is the invocation
    // side. Nothing read the log line. So passing `undefined` where `#logAfterFailure` takes
    // `plugin` left all 893 tests green while the exact column the ledger row is about went missing
    // again, and the campaign's fifteenth mutant is what said so.
    const plugin = pluginName('reporting')
    const hooks = new HookRegistry()
    hooks.after(
      'provision',
      () => {
        throw new Error('extension install failed')
      },
      plugin
    )
    const { lines } = await captureStderr(() => hooks.run('after', 'provision', { tenant }))
    assert.lengthOf(lines, 1, 'one failure, one report')
    assert.include(
      lines[0] ?? '',
      'plugin reporting',
      'the plugin that registered the hook is what an operator needs and what the row says was absent'
    )
    assert.include(
      lines[0] ?? '',
      'after:provision',
      'beside the phase and the event it always had'
    )
    assert.include(lines[0] ?? '', 'extension install failed', 'and the reason')
  })

  test("a host's own hook is reported as `host` rather than with the field missing", async ({
    assert,
  }) => {
    // The other half of the attribution, and the reason `undefined` is not simply omitted: an
    // absent field reads as a field nobody filled in, so the host's own declarative hook is named.
    const hooks = new HookRegistry()
    hooks.after('provision', () => {
      throw new Error('host hook failed')
    })
    const { lines } = await captureStderr(() => hooks.run('after', 'provision', { tenant }))
    assert.include(lines[0] ?? '', 'plugin host')
  })

  test('the reason survives a thrown non-Error, which the frozen body lost', async ({ assert }) => {
    // `#logAfterFailure` reads `error instanceof Error ? error.message : String(error)`. The frozen
    // body read `error?.message` off an `any`, which is `undefined` for everything a hook can throw
    // that is not an Error, so a thrown string logged a failure with no reason in it at all. A throw
    // is not required to be an Error and this corpus has code that throws strings.
    const hooks = new HookRegistry()
    hooks.after('provision', () => {
      throw 'a bare string'
    })
    const { lines } = await captureStderr(() => hooks.run('after', 'provision', { tenant }))
    assert.include(lines[0] ?? '', 'a bare string')
  })
})
