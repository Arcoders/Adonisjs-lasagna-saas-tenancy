import { test } from '@japa/runner'
import {
  executeExtension,
  ExtensionTimeoutError,
  type ExtensionRun,
} from '../../../../src/sdk/execute_extension.js'

/**
 * CTR-05'S SEAM, AND THE HALF A SPEC CAN WITNESS.
 *
 * `12-contracts.md`'s CTR-05 puts its forcing site at the assignment where sol's invoker fills a
 * seam field, which is a COMPILE failure and therefore not a case. That half was compiled against
 * this package on 2026-11-11 instead: the ledger's own narrow spelling refuses the fill with TS2328,
 * the spelling that drops the parameter outright refuses it with TS2322, and the same field spelt
 * `RunExtension` accepts it, which is the null arm. A spec cannot assert any of that, and pretending
 * otherwise would be the shape this bundle refuses.
 *
 * WHAT THE CASES BELOW DO ASSERT is that the run reaching a body is a real one: that its signal is
 * the composed signal the old parameter carried, that it aborts when the deadline fires, that the
 * value a body completes with is the value the caller receives, and that the two postures around the
 * deadline are unchanged. That last one matters more than it looks: CTR-05's `Fail posture` says
 * "nothing changes at runtime", so these cases are what holds that sentence, and a change that broke
 * cancellation while keeping the types happy would fail here.
 *
 * MEASURED BEFORE WRITING: nothing under `tests/` named `executeExtension` at all. Its two live call
 * sites, `audit/audit_log_service.ts` and `plugin/unpublished/authorizer_registry.ts`, were covered
 * only through their own callers, and both of them IGNORED the signal they were handed, which is the
 * habit no type can fix and which the run at least makes visible at the call site.
 */

test.group('CTR-05: the run sol hands an extension body', () => {
  test('the body receives a run and the value it completes with reaches the caller', async ({
    assert,
  }) => {
    let seen: ExtensionRun | undefined
    const out = await executeExtension(
      async (run) => {
        seen = run
        return run.complete(41 + 1)
      },
      { label: 'probe' }
    )
    assert.equal(out, 42)
    assert.isDefined(seen)
    // The run is the only producer of a result, so a body holding one holds the thing that lets it
    // finish. This is the property the seam's unfillability rests on.
    assert.isFunction(seen?.complete)
  })

  test('the run carries a live signal that is not aborted on the happy path', async ({
    assert,
  }) => {
    const out = await executeExtension(
      async (run) => {
        assert.isFalse(run.signal.aborted)
        return run.complete('ok')
      },
      { label: 'probe' }
    )
    assert.equal(out, 'ok')
  })

  test("the caller's own signal reaches the body even with no timeout set", async ({ assert }) => {
    // The no-timeout fast path composes the caller's signal too, which `ExecuteExtensionOptions`
    // promises in those words. A body that only ever saw the deadline controller would read this as
    // not aborted.
    const controller = new AbortController()
    controller.abort()
    const out = await executeExtension(
      async (run) => {
        assert.isTrue(run.signal.aborted)
        return run.complete('saw it')
      },
      { label: 'probe', signal: controller.signal }
    )
    assert.equal(out, 'saw it')
  })

  test('the deadline rejects with the timeout error and aborts the run', async ({ assert }) => {
    let aborted = false
    await assert.rejects(
      () =>
        executeExtension(
          async (run) => {
            run.signal.addEventListener('abort', () => {
              aborted = true
            })
            await new Promise((resolve) => setTimeout(resolve, 200))
            return run.complete('too late')
          },
          { label: 'probe', timeoutMs: 10 }
        ),
      ExtensionTimeoutError
    )
    // Aborting is best-effort cleanup AFTER the deadline wins the race, which the invoker's own
    // docblock argues for: the timeout is the authoritative reason the caller sees.
    assert.isTrue(aborted)
  })

  test('a body that throws surfaces its own error rather than a result', async ({ assert }) => {
    const boom = new Error('the body failed')
    const caught = await executeExtension(
      async () => {
        throw boom
      },
      { label: 'probe' }
    ).catch((error: unknown) => error)
    assert.equal(caught, boom)
  })
})
