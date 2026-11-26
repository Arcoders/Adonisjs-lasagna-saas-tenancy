import { admissionFor } from '../../../src/egress/provider_circuit.js'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { getConfig } from '@adonisjs-lasagna/sol'
import { executeExtension, ExtensionTimeoutError } from '@adonisjs-lasagna/sol/sdk'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import StreamExtensionService from '../../../src/stream/stream_extension.js'
import type { StreamExtensionOptions, StreamResult } from '../../../src/stream/stream_extension.js'
import ProviderCircuit, {
  resolveProviderCircuitSettings,
  type ProviderCircuitKey,
} from '../../../src/egress/provider_circuit.js'
import AIException from '../../../src/runtime/ai_exception.js'
import { FakeQuota, FakeStreamTarget, testStreamTimeout } from '../../helpers/stream_doubles.js'
import type { StreamFragment } from '../../../src/config/ai_provider_contract.js'

/**
 * Fault-injection tier: a provider BROWNOUT, driven through the real streaming spine and
 * the real `executeExtension` deadline.
 *
 * A brownout is the case a breaker exists for and the one a unit test cannot honestly
 * prove. The socket opens, the vendor accepts the request, and then nothing arrives: no
 * error to classify, no connection reset, just a stall that burns a reservation and a
 * response deadline per request. The unit tier drives that shape through a mimic of
 * `executeExtension`; this drives the REAL one, so the deadline, its `ExtensionTimeoutError`
 * and the abort ordering are production's rather than a stand-in's.
 *
 * What is faked is only the socket: a provider that yields nothing and never returns. What
 * is real is the spine, the deadline, the quota rail and the circuit's own state machine.
 *
 * What this does NOT prove, stated plainly: a timed-out provider call is not cancelled
 * upstream. `executeExtension` rejects and aborts our side, and the vendor may well finish
 * generating an answer we will never read and may still be billed for. The breaker's job
 * is to stop us starting the NEXT one, not to undo this one.
 */

const TENANT = { id: randomUUID() } as unknown as TenantModelContract
const KEY: ProviderCircuitKey = {
  provider: 'claude',
  keyFingerprint: `brownout-${randomUUID().replace(/-/g, '').slice(0, 12)}`,
}

/** Well below the tier's own patience, so a slow box cannot flake this. */
const DEADLINE_MS = 120
const BOUND_MS = 5_000

let ready = false

/** How many times the brownout provider was actually dialed, so the fault is pinned. */
let dials = 0

/** A provider that accepts the call and then stalls forever, honouring the abort. */
const stalling = () =>
  async function* (signal: AbortSignal): AsyncGenerator<StreamFragment> {
    dials += 1
    await new Promise<void>((resolve) => {
      if (signal.aborted) return resolve()
      signal.addEventListener('abort', () => resolve(), { once: true })
    })
  }

/** A healthy provider, for the control and the recovery legs. */
const healthy = () =>
  async function* (): AsyncGenerator<StreamFragment> {
    dials += 1
    yield { data: 'hola', tokens: 1 }
  }

function options(circuitKey: ProviderCircuitKey = KEY): StreamExtensionOptions {
  return {
    label: 'ai:chat',
    tenant: TENANT,
    quota: 'aiTokens',
    worstCase: 100,
    circuitKey,
    timeoutMs: testStreamTimeout(DEADLINE_MS),
    validateFragment: (fragment) => fragment,
  }
}

/** The spine wired exactly as production wires it: the REAL deadline and its error type. */
function spine(breaker: ProviderCircuit, quota: FakeQuota) {
  return new StreamExtensionService({
    quota,
    circuit: breaker,
    runExtension: executeExtension,
    isTimeoutError: (error) => error instanceof ExtensionTimeoutError,
  })
}

/** A circuit whose window is small enough to reach in a test but still rate-based. */
function circuit(): ProviderCircuit {
  return new ProviderCircuit({
    settings: {
      ...resolveProviderCircuitSettings(undefined),
      volumeThreshold: 4,
      errorRateThreshold: 0.5,
      openMs: 1_000,
    },
  })
}

/** Fail a test that hangs instead of letting the tier stall on it. */
async function withinBound<T>(work: Promise<T>, label: string): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  const bound = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(`${label} exceeded ${BOUND_MS}ms`)), BOUND_MS)
  })
  try {
    return await Promise.race([work, bound])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

test.group('AI provider brownout: the circuit opens and stops the spend', (group) => {
  group.setup(async () => {
    // The tier is gated on real infrastructure even though this spec's fault is
    // in-process: a green run with no infrastructure proves nothing about the others,
    // and self-skipping consistently is what keeps that signal honest.
    try {
      await db.connection(getConfig().centralConnectionName).rawQuery('SELECT 1')
    } catch {
      ready = false
      return async () => {}
    }
    ready = true
    return async () => {}
  })

  group.each.setup(() => {
    dials = 0
  })

  test('a stalled provider times out, is charged nothing, and is recorded as a failure', async ({
    assert,
  }) => {
    const quota = new FakeQuota()
    const c = circuit()
    const result = await withinBound(
      spine(c, quota).stream(new FakeStreamTarget(), stalling(), options()),
      'a single brownout call'
    )

    // Worth recording precisely, because it is not the shape a unit test suggests. A
    // provider that unwinds cooperatively on the abort ends the iteration cleanly, so
    // the spine commits an empty stream and resolves `aborted` with reason `timeout`
    // rather than a pre-flight failure. The client gets a 200 with nothing in it, which
    // is exactly why "the request did not error" is not evidence of provider health.
    assert.equal(result.outcome, 'aborted')
    assert.equal((result as { reason: string }).reason, 'timeout')
    assert.equal(dials, 1)
    // Charged nothing, but the reservation WAS taken and released: a stall still costs
    // a round trip on the budget rail even though it produced no tokens.
    assert.equal(quota.releases, 1)
    assert.deepEqual(
      quota.settles.filter((n) => n !== 0),
      [],
      'nothing was generated, so nothing is charged'
    )

    const sample = c.snapshot()[0]
    assert.equal(sample?.failures, 1, 'a stall with no first fragment is the provider fault')
  }).skip(() => !ready, 'Postgres unavailable')

  test('a sustained brownout opens the circuit, and the next request costs nothing at all', async ({
    assert,
  }) => {
    const quota = new FakeQuota()
    const c = circuit()
    const svc = spine(c, quota)

    for (let i = 0; i < 4; i++) {
      await withinBound(
        svc.stream(new FakeStreamTarget(), stalling(), options()),
        `brownout call ${i + 1}`
      )
    }

    assert.equal(c.state(KEY), 'open')
    assert.equal(dials, 4)
    const reservesBefore = quota.reserveCalls

    const refused = await withinBound(
      svc.stream(new FakeStreamTarget(), stalling(), options()),
      'the refused call'
    )

    // ANNOTATED, and that is the point of the annotation rather than tidiness. This tier
    // is opt-in and needs real Postgres and Redis, so it is exactly where a stale shape
    // sits unnoticed: `spentMicros` arrived on this union after the case was written, and
    // the assertion was wrong for as long as nobody ran it. `assert.deepEqual` takes
    // `any` on both sides, so nothing was going to catch that — but a variable declared
    // as the union is checked by the same `tsc --noEmit` the per-change gate already
    // runs, which does not need the tier to run at all. A field added to `StreamResult`
    // now fails the gate here.
    //
    // `undefined` because these options wire no governor, which is a different statement
    // from "priced at zero".
    const expected: StreamResult = {
      outcome: 'failed_preflight',
      // D2-I3, and this is the gate the comment above promised: a field added to
      // `StreamResult` fails `tsc --noEmit` HERE, which is how this annotation earned
      // its keep on the first field anybody added since it was written. An open circuit
      // never dialed, so this refusal is not an error in the metric family.
      dialed: false,
      error: 'provider_circuit_open',
      spentMicros: undefined,
    }
    assert.deepEqual(refused, expected)
    assert.equal(dials, 4, 'the provider must not be dialed again')
    assert.equal(quota.reserveCalls, reservesBefore, 'and no budget may be held for it')
    assert.equal(c.retryAfterSeconds(KEY), 1)
  }).skip(() => !ready, 'Postgres unavailable')

  test('the refusal is refused per credential, not per tenant', async ({ assert }) => {
    // The same tenant on a different key is unaffected, which is the whole point of
    // keying the circuit on the credential.
    const c = circuit()
    const svc = spine(c, new FakeQuota())
    for (let i = 0; i < 4; i++) {
      await withinBound(svc.stream(new FakeStreamTarget(), stalling(), options()), `warm ${i}`)
    }
    assert.equal(c.state(KEY), 'open')

    const other = await withinBound(
      svc.stream(
        new FakeStreamTarget(),
        healthy(),
        options({ provider: 'claude', keyFingerprint: 'a-different-credential' })
      ),
      'the other credential'
    )
    assert.equal(other.outcome, 'completed')
  }).skip(() => !ready, 'Postgres unavailable')

  test('once the provider recovers, one probe closes the circuit and traffic resumes', async ({
    assert,
  }) => {
    const c = circuit()
    const svc = spine(c, new FakeQuota())
    for (let i = 0; i < 4; i++) {
      await withinBound(svc.stream(new FakeStreamTarget(), stalling(), options()), `warm ${i}`)
    }
    assert.equal(c.state(KEY), 'open')

    // Ride out the open window, then serve one healthy request.
    await new Promise((resolve) => setTimeout(resolve, 1_050))
    assert.equal(c.state(KEY), 'half_open')

    const probe = await withinBound(
      svc.stream(new FakeStreamTarget(), healthy(), options()),
      'the half-open probe'
    )
    assert.equal(probe.outcome, 'completed')
    assert.equal(c.state(KEY), 'closed')

    const after = await withinBound(
      svc.stream(new FakeStreamTarget(), healthy(), options()),
      'the request after recovery'
    )
    assert.equal(after.outcome, 'completed', 'nothing was wedged by the outage')
  }).skip(() => !ready, 'Postgres unavailable')

  test('a healthy provider never opens anything (the anti-vacuity control)', async ({ assert }) => {
    const c = circuit()
    const svc = spine(c, new FakeQuota())
    for (let i = 0; i < 10; i++) {
      const result = await withinBound(
        svc.stream(new FakeStreamTarget(), healthy(), options()),
        `healthy ${i}`
      )
      assert.equal(result.outcome, 'completed')
    }
    assert.equal(c.state(KEY), 'closed')
    assert.equal(dials, 10)
  }).skip(() => !ready, 'Postgres unavailable')

  test('the refusal is the typed 503 a client can act on', async ({ assert }) => {
    const c = circuit()
    for (let i = 0; i < 4; i++) {
      c.record(admissionFor(KEY, { holdsProbe: false }), {
        kind: 'failure',
        ttfbMs: DEADLINE_MS,
        code: 'provider_unavailable',
      })
    }

    try {
      c.admit(KEY, TENANT.id)
      assert.fail('an open circuit must refuse')
    } catch (error) {
      assert.instanceOf(error, AIException)
      assert.equal((error as AIException).aiCode, 'provider_circuit_open')
      assert.equal((error as AIException).httpStatus, 503)
      assert.isTrue((error as AIException).isRetryable())
      assert.isAbove((error as AIException).retryAfterSeconds ?? 0, 0)
    }
  }).skip(() => !ready, 'Postgres unavailable')
})
