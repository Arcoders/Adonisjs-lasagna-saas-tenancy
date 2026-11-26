import type { TenantModelContract } from '../types/contracts.js'
import type { BackupMetadata, CloneResult } from '../types/backup.js'
import type { DeclarativeHooks } from '../types/hooks.js'
import type { PluginName } from './brands.js'
import type { ExtensionRun } from './execute_extension.js'

export type TenantLifecyclePhase = 'before' | 'after'

export type TenantLifecycleEvent =
  | 'provision'
  | 'destroy'
  | 'backup'
  | 'restore'
  | 'clone'
  | 'migrate'

/**
 * A lifecycle hook, as a host or a plugin author writes one.
 *
 * THE SECOND PARAMETER IS F26'S, and like PLT-01's third on `TenantAuthorizer` it binds the invoker
 * and not the author. `run.signal` is the deadline's signal, so a hook that threads it into a
 * `fetch` or a query unwinds when the deadline fires; a one-parameter hook stays assignable under
 * TypeScript's arity rule, so every hook written before this wave compiles unchanged and keeps the
 * documented caveat that a non-cooperative hook runs on past its deadline in the background. What
 * the parameter removes is the invoker's ability to call a hook with nothing at all, which is the
 * state `HookRegistry.run` was in: `await hook(ctx)`, with no deadline, no signal and no
 * attribution, for 25 call sites across eight commands, two jobs and the healer.
 */
export type TenantLifecycleHook<C = TenantHookContext> = (
  ctx: C,
  run: ExtensionRun
) => void | Promise<void>

export interface TenantHookContext {
  tenant: TenantModelContract
}

export interface TenantBackupHookContext extends TenantHookContext {
  metadata?: BackupMetadata
}

export interface TenantRestoreHookContext extends TenantHookContext {
  fileName: string
}

export interface TenantCloneHookContext {
  source: TenantModelContract
  destination: TenantModelContract
  result?: CloneResult
}

export interface TenantMigrateHookContext extends TenantHookContext {
  direction: 'up' | 'down'
}

export interface HookContextByEvent {
  provision: TenantHookContext
  destroy: TenantHookContext
  backup: TenantBackupHookContext
  restore: TenantRestoreHookContext
  clone: TenantCloneHookContext
  migrate: TenantMigrateHookContext
}

type HookKey = `${TenantLifecyclePhase}:${TenantLifecycleEvent}`

const PHASE_EVENTS: Array<[TenantLifecyclePhase, TenantLifecycleEvent]> = [
  ['before', 'provision'],
  ['after', 'provision'],
  ['before', 'destroy'],
  ['after', 'destroy'],
  ['before', 'backup'],
  ['after', 'backup'],
  ['before', 'restore'],
  ['after', 'restore'],
  ['before', 'clone'],
  ['after', 'clone'],
  ['before', 'migrate'],
  ['after', 'migrate'],
]

/**
 * The declarative key of one phase and event, `beforeProvision` and its eleven siblings.
 *
 * `Capitalize<E>` is what makes it a type rather than a cast. The frozen body read `event[0]`,
 * which `noUncheckedIndexedAccess` types as `string | undefined` on a string, asserted it away
 * with a `!` and then cast the whole template to `keyof DeclarativeHooks`. `charAt(0)` is total
 * where `[0]` is not, and the template literal type says which key comes out, so the cast is a
 * narrowing of `string` to the exact capitalisation rather than a claim about the key space.
 */
function declarativeKey<P extends TenantLifecyclePhase, E extends TenantLifecycleEvent>(
  phase: P,
  event: E
): `${P}${Capitalize<E>}` {
  const cap = (event.charAt(0).toUpperCase() + event.slice(1)) as Capitalize<E>
  return `${phase}${cap}`
}

/**
 * One registered hook and the plugin that supplied it, which is F26's attribution half.
 *
 * The ledger row says an `after` failure "is logged with `phase` and `event` and never the plugin
 * that registered it", and the reason was structural rather than an oversight: the store held bare
 * functions, so by the time `run` logged there was nothing to attribute. `undefined` is the host's
 * own declarative hook, which `config.hooks` supplies and which needs no plugin name because the
 * host is not a plugin.
 */
interface RegisteredHook {
  readonly hook: TenantLifecycleHook<never>
  readonly plugin: PluginName | undefined
}

/**
 * The deadline one lifecycle hook gets before it is abandoned, and it is a HANG BACKSTOP rather than
 * a budget.
 *
 * F26's sentence is "a hanging `before:provision` hook blocks tenant provisioning indefinitely", and
 * indefinitely is the defect; ten minutes is not a performance target. A lifecycle hook is not on
 * the request path and can legitimately do real work: a backup hook moves data, a provision hook may
 * run a migration. So the default is generous enough that no honest hook should ever meet it, and a
 * caller with a legitimately longer one passes its own, exactly as `authorizeAll` takes a
 * `deadlineMs` beside `AUTHORIZER_DEADLINE_MS`. There is deliberately no config field: a knob with
 * one reader inside this package and no host asking for it is the R4 shape
 * `check-config-has-reader.mjs` exists to refuse, and the parameter is already the seam a host-side
 * knob would read into on the day one is asked for.
 *
 * IT IS A DEADLINE AND NOT CANCELLATION, which is `execute_extension.ts`'s own caveat and matters
 * more here than on the request path. A cooperative hook that threads `run.signal` unwinds; a
 * non-cooperative one keeps running in the background while the caller is unblocked, so the
 * provisioning this hook was holding proceeds to its own failure rather than waiting on a hook that
 * will never return.
 */
export const TENANT_HOOK_DEADLINE_MS = 600_000

export default class HookRegistry {
  /**
   * Every event's hooks in one store, which is why the value type is `never` in the parameter
   * position: a hook of ANY context is assignable to `TenantLifecycleHook<never>`, because a
   * function's parameter is contravariant and `never` is assignable to every context. So writing
   * needs no cast at all, and reading is the one place the key proves which context these hooks
   * take. The frozen body wrote `TenantLifecycleHook<any>` here and in three other places, which
   * made every hook in the registry callable with anything, the registry's own `run` included.
   *
   * It stores a PAIR since F26, for the attribution the ledger row says was missing. That is the
   * same shape `AuthorizerRegistry` took for PLT-01 and the same one `CapabilityRegistry` already
   * had: the identity has to arrive at registration, because at invocation time there is nothing
   * left to ask.
   */
  readonly #hooks = new Map<HookKey, RegisteredHook[]>()

  before<E extends TenantLifecycleEvent>(
    event: E,
    hook: TenantLifecycleHook<HookContextByEvent[E]>,
    plugin?: PluginName
  ): this {
    return this.#register('before', event, hook, plugin)
  }

  after<E extends TenantLifecycleEvent>(
    event: E,
    hook: TenantLifecycleHook<HookContextByEvent[E]>,
    plugin?: PluginName
  ): this {
    return this.#register('after', event, hook, plugin)
  }

  loadDeclarative(hooks: DeclarativeHooks | undefined): this {
    if (!hooks) return this
    for (const [phase, event] of PHASE_EVENTS) {
      const hook = hooks[declarativeKey(phase, event)]
      // The host's own hooks carry no plugin name, which is not an omission: `config.hooks` is the
      // host's, and the host is not a plugin. `run` logs them as `host`.
      if (hook) this.#register(phase, event, hook, undefined)
    }
    return this
  }

  /**
   * Run one phase's hooks for one event.
   *
   * EVERY HOOK GOES THROUGH SOL'S INVOKER, which is F26 and `20-execution.md`'s wave 5 item. The
   * frozen body was `await hook(ctx)`, so the three things the authorizer chain had since the carry,
   * a deadline, an abort signal and an attribution, were absent at the one seam family that had none
   * of them, over 25 call sites. The invoker is reached through a lazy import because this module is
   * `/sdk`'s and is imported by `types/hooks.ts` for `DeclarativeHooks`, so a static edge to the
   * invoker's closure, which reaches the tracer and the rate limiter, would widen what loading a
   * TYPE pulls in.
   *
   * THE TWO PHASES KEEP THEIR POSTURES AND A TIMEOUT IS JUST ANOTHER THROW. `before` propagates, so
   * a hook that overruns its deadline aborts the operation it was holding, fail-closed, which is the
   * direction F26's "blocks provisioning indefinitely" asks for. `after` logs and continues, which
   * is the contract `define_plugin.ts`'s `provisionExtensions` already documents and relies on.
   */
  async run<E extends TenantLifecycleEvent>(
    phase: TenantLifecyclePhase,
    event: E,
    ctx: HookContextByEvent[E],
    deadlineMs: number = TENANT_HOOK_DEADLINE_MS
  ): Promise<void> {
    // The read is where the key proves the context, so this is the registry's one cast and it
    // widens exactly one thing, the hook's parameter, from `never` to the context `E` names. The
    // key and the context come from the same `E`, so there is no pair of them that can disagree.
    const hooks = this.#hooks.get(`${phase}:${event}`) as
      | Array<{
          readonly hook: TenantLifecycleHook<HookContextByEvent[E]>
          readonly plugin: PluginName | undefined
        }>
      | undefined
    if (!hooks || hooks.length === 0) return

    const { executeExtension } = await import('./execute_extension.js')
    for (const [index, { hook, plugin }] of hooks.entries()) {
      try {
        await executeExtension(async (run) => run.complete(await hook(ctx, run)), {
          // The index is in the label because a hook has no name of its own: a plugin may
          // register two for one event and the host's declarative ones are anonymous by
          // construction, so `hook:before:provision#1` is the only thing that distinguishes them
          // in a timeout message or a trace.
          label: `hook:${phase}:${event}#${index}`,
          timeoutMs: deadlineMs,
          ...(plugin !== undefined ? { plugin } : {}),
        })
      } catch (error) {
        if (phase === 'before') throw error
        await this.#logAfterFailure(phase, event, error, plugin)
      }
    }
  }

  async #logAfterFailure(
    phase: TenantLifecyclePhase,
    event: TenantLifecycleEvent,
    error: unknown,
    plugin: PluginName | undefined
  ): Promise<void> {
    // `unknown` rather than `any`, and the message is read once rather than at each call site.
    // The frozen body read `error?.message` off an `any`, which is `undefined` for everything a
    // hook can throw that is not an Error, so a thrown string logged an after-hook failure with
    // no reason in it at all. A throw is not required to be an Error and this corpus has code
    // that throws strings.
    const message = error instanceof Error ? error.message : String(error)
    // `plugin` is F26's missing column: the ledger row's complaint is that an `after` failure "is
    // logged with `phase` and `event` and never the plugin that registered it", so an operator
    // reading a provisioning log could see that a hook failed and not whose. `undefined` is the
    // host's own declarative hook and is logged as `host` rather than omitted, because an absent
    // field reads as a field nobody filled in.
    const attributed = plugin ?? 'host'
    try {
      const { default: logger } = await import('@adonisjs/core/services/logger')
      logger.error(
        { phase, event, plugin: attributed, error: message },
        'after-hook failed; continuing'
      )
    } catch {
      // logger unavailable (e.g. unit tests without booted app); fall back to stderr
      console.error(
        `[multitenancy] after-hook failed (${phase}:${event}, plugin ${attributed}):`,
        message
      )
    }
  }

  clear(): this {
    this.#hooks.clear()
    return this
  }

  #register(
    phase: TenantLifecyclePhase,
    event: TenantLifecycleEvent,
    hook: TenantLifecycleHook<never>,
    plugin: PluginName | undefined
  ): this {
    const key: HookKey = `${phase}:${event}`
    const entry: RegisteredHook = { hook, plugin }
    const existing = this.#hooks.get(key)
    if (existing) existing.push(entry)
    else this.#hooks.set(key, [entry])
    return this
  }
}

export { HookRegistry }
