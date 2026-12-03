import { test } from '@japa/runner'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'
import type { AuditSinkReceipt } from '@adonisjs-lasagna/sol/audit'
import AiAuditWriter, {
  type AuditAnchorDestination,
  type AuditAnchorRegistry,
} from '../../../../src/audit/ai_audit_writer.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'
import { fakeAuditEnv, sampleAuditRow } from '../../../helpers/fake_audit_db.js'
import { completedValue, fakeExtensionRun } from '../../../helpers/extension_run.js'

/**
 * A broken audit destination is OBSERVABLE, which is A6 and is an honest weak mechanism.
 *
 * ## What the shipped guard asserted, and why it was reported as inert rather than as coverage
 *
 * `behavior_ai_audit_anchor_best_effort.spec.ts` asserts that every failure mode is SURVIVABLE and
 * asserts nothing about it being visible, and its `runNow` double with a synchronously throwing
 * `write()` cannot even reach the settle: the throw happens inside the body the double awaits, so
 * the rejection never becomes a settled result. It therefore stays green against every plant here,
 * which is exactly what A6 predicted of it.
 *
 * ## The double is ASYNC on purpose, and that is the finding behind it
 *
 * A destination's realistic bad day is HANGING rather than throwing, and the `timedOut` split only
 * exists because the kernel's `executeExtension` rethrows a distinguishable `ExtensionTimeoutError`.
 * So `runLikeExtension` below rejects with that NAME after a deadline, and a contracts-tier spec
 * pins the name against the real `executeExtension`: without that pin the `timedOut` assertion
 * would be self-referential, asserting that this file's own double does what this file's own double
 * does.
 */

/** A `runExtension` double that bounds like the kernel's and rejects with its error NAME. */
const runLikeExtension: RunExtension = async (fn, options) => {
  const controller = new AbortController()
  // CAPPED FOR UNIT SPEED, and the cap is not a shortcut: the writer passes
  // `AI_AUDIT_ANCHOR_TIMEOUT_MS`, which is two seconds, and japa's per-test timeout is shorter
  // than that, so a double honouring the real deadline fails the test it is there to make pass and
  // leaves a pending fan-out that fires during the NEXT test. That happened: the hanging case timed
  // out and its guard landed in the following case's captured array. What the cap preserves is the
  // only thing this double is for, which is that a deadline rejects with the kernel's error NAME.
  const deadline = Math.min(options?.timeoutMs ?? 50, 50)
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    // THE BODY IS NOT AWAITED BEFORE THE RACE, and the first version of this double awaited it,
    // which hung for ever on the one destination shape the deadline exists for. That is the exact
    // defect this package documents one module over, in `ai_audit_replicator.ts`: "an unbounded
    // await there is a cron that silently stops replicating while every gauge still reads
    // healthy". A test double is a place it is just as easy to write and just as quiet.
    const body = (async () => completedValue(await fn(fakeExtensionRun(controller.signal))))()
    return await Promise.race([
      body,
      new Promise<never>((_resolve, reject) => {
        timer = setTimeout(() => {
          controller.abort()
          const error = new Error(`extension timed out after ${deadline}ms`)
          error.name = 'ExtensionTimeoutError'
          reject(error)
        }, deadline)
      }),
    ])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function registryOf(...destinations: AuditAnchorDestination[]): AuditAnchorRegistry {
  return { list: () => destinations }
}

test.group('resilience: a broken audit destination is counted, not swallowed', (group) => {
  let captured: IsthmusGuardTrippedPayload[] = []

  group.each.setup(() => {
    captured = []
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })
  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('one rejecting destination and one hanging one produce ONE guard with both counts', async ({
    assert,
  }) => {
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () =>
        registryOf(
          {
            name: 'siem',
            write: async () => {
              throw new Error('siem said no')
            },
          },
          { name: 'worm', write: () => new Promise<AuditSinkReceipt>(() => {}) }
        ),
      runExtension: runLikeExtension,
    })

    const entry = await writer.append(sampleAuditRow())
    await new Promise<void>((resolve) => setImmediate(resolve))

    assert.equal(entry.seq, 1, 'the canonical row is durable either way, which is the fail-open')
    const trips = captured.filter((p) => p.id === 'guard.ai_audit_anchor_failed')
    assert.lengthOf(trips, 1, 'one fan-out is one guard, however many destinations failed')
    const meta = trips[0]!.metadata as Record<string, unknown>
    assert.equal(meta.attempted, 2)
    assert.equal(meta.failed, 2)
    assert.equal(meta.timedOut, 1, 'the deadline is split out because the kernel distinguishes it')
    assert.equal(meta.reason, 'destination_failed')
  })

  test('a throwing getDestinations is the same guard with attempted: 0', async ({ assert }) => {
    // The two throws that reach the wrapper rather than the per-destination runner are
    // `getDestinations()` and `registry.list()`, and both escape the kernel's telemetry span
    // entirely, which is what made a resolution failure invisible without an OTel SDK.
    // `attempted: 0` is a different fact from "no destinations are configured": one is a host that
    // wired none, the other is a host whose registry would not answer.
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () => {
        throw new Error('container down')
      },
      runExtension: runLikeExtension,
    })

    await writer.append(sampleAuditRow())
    await new Promise<void>((resolve) => setImmediate(resolve))

    const trips = captured.filter((p) => p.id === 'guard.ai_audit_anchor_failed')
    assert.lengthOf(trips, 1)
    const meta = trips[0]!.metadata as Record<string, unknown>
    assert.equal(meta.attempted, 0)
    assert.equal(meta.reason, 'registry_unreadable')
  })

  test('a throwing registry.list() is reported too, which the first version missed', async ({
    assert,
  }) => {
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () => ({
        list: () => {
          throw new Error('registry down')
        },
      }),
      runExtension: runLikeExtension,
    })

    await writer.append(sampleAuditRow())
    await new Promise<void>((resolve) => setImmediate(resolve))

    assert.lengthOf(
      captured.filter((p) => p.id === 'guard.ai_audit_anchor_failed'),
      1
    )
  })

  test('A HEALTHY FAN-OUT EMITS NOTHING, which is the anti-inert half', async ({ assert }) => {
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () =>
        registryOf({
          name: 'siem',
          // WRM-06: a HEALTHY destination is one that returns an `accepted` receipt. Before the
          // receipt existed, "healthy" and "answered nothing" were the same fake.
          write: async () => ({
            kind: 'accepted' as const,
            through: { chain: { kind: 'platform' as const }, seq: '1', checksum: 'c'.repeat(64) },
            remote: { id: 'remote-1' },
          }),
        }),
      runExtension: runLikeExtension,
    })

    await writer.append(sampleAuditRow())
    await new Promise<void>((resolve) => setImmediate(resolve))

    assert.lengthOf(captured, 0, 'a guard that fires for everything reports nothing')
  })

  test('no destinations at all emits nothing either, since that is a posture and not a fault', async ({
    assert,
  }) => {
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () => registryOf(),
      runExtension: runLikeExtension,
    })
    await writer.append(sampleAuditRow())
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.lengthOf(captured, 0)
  })

  test('the DETACHED posture does not wait, and still counts', async ({ assert }) => {
    // The posture is a named policy now rather than a property of where an `await` sits. What
    // `detached` buys is that a slow destination cannot hold the request; what it costs is that
    // the guard arrives after the append has already resolved, which this case shows by having to
    // wait for it.
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      anchorMode: 'detached',
      getDestinations: async () =>
        registryOf({
          name: 'siem',
          write: () =>
            new Promise<AuditSinkReceipt>((_resolve, reject) => {
              setTimeout(() => reject(new Error('siem said no')), 20)
            }),
        }),
      runExtension: runLikeExtension,
    })

    await writer.append(sampleAuditRow())
    // THE CLAIM IS THAT THE APPEND DID NOT WAIT, not that nothing started: `void` still runs the
    // fan-out up to its first await, so a stricter ordering assertion would be about microtask
    // scheduling rather than about the posture. What `detached` buys is that a destination taking
    // twenty milliseconds does not add twenty milliseconds to the request, which is this gap.
    assert.lengthOf(
      captured.filter((p) => p.id === 'guard.ai_audit_anchor_failed'),
      0,
      'the append resolved before the fan-out could fail'
    )

    await new Promise<void>((resolve) => setTimeout(resolve, 40))
    assert.lengthOf(
      captured.filter((p) => p.id === 'guard.ai_audit_anchor_failed'),
      1,
      'and the failure is still counted, just later'
    )
  })
})
