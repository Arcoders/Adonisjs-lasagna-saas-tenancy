import { test } from '@japa/runner'
import type { QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import { settleTokens, type TokenSettleRail } from '../../../../src/gateway/money.js'
import { AI_TOKENS_CLAMPED_METRIC } from '../../../../src/config/constants.js'
import { isBridgedAiMetric } from '../../../../src/guards/ai_metric_counters.js'

/**
 * Q9's clamp counter, watched firing and watched staying silent.
 *
 * The invariant lands in wave 0 rather than in the cost rail's wave 7 for one reason, and it is the
 * reason this spec exists at all: a counter added after the reservation is fixed can never
 * demonstrate that it was ever firing, and a permanently silent counter is indistinguishable from an
 * inert one. So the cases below are not "the counter works"; they are the four engine answers that
 * must NOT be counted as a clamp, which is the half that decides whether the number means anything
 * once the sizing is repaired and it falls to zero.
 *
 * It reads `SettleOutcome.clampedBy` rather than comparing the used tokens to the reservation, which
 * diverges from the invariant's own wording. `SettleOutcome` did not exist when Q9 was written; now
 * the engine reports its own clamp, and comparing here would re-implement the engine's arithmetic one
 * layer away and disagree with it the day its rounding moves.
 */

const reservation = { id: 'r1', worstCase: 512 } as unknown as QuotaReservation

/** A rail that answers one fixed outcome and records what it was asked to settle. */
function railAnswering(outcome: SettleOutcome): TokenSettleRail & { asked: number[] } {
  const asked: number[] = []
  return {
    asked,
    async settle(_reservation, cumulativeUsed) {
      asked.push(cumulativeUsed)
      return outcome
    },
  }
}

/** A metric sink that records every write. */
function sink() {
  const writes: Array<{ tenantId: string; name: string; value: number }> = []
  return {
    writes,
    emit: (tenantId: string, name: string, value: number) =>
      void writes.push({ tenantId, name, value }),
  }
}

test.group('Q9: the token settle choke', () => {
  test('a clamped settle counts exactly one clamp, attributed to the tenant', async ({
    assert,
  }) => {
    const rail = railAnswering({ kind: 'settled', committedDelta: 512, clampedBy: 1_488 })
    const metrics = sink()

    await settleTokens(rail, 't1', reservation, 2_000, metrics.emit)

    assert.deepEqual(metrics.writes, [{ tenantId: 't1', name: AI_TOKENS_CLAMPED_METRIC, value: 1 }])
    assert.deepEqual(rail.asked, [2_000], 'the cumulative figure reaches the rail unchanged')
  })

  test('a settle with nothing clamped counts nothing', async ({ assert }) => {
    const rail = railAnswering({ kind: 'settled', committedDelta: 300, clampedBy: 0 })
    const metrics = sink()

    await settleTokens(rail, 't1', reservation, 300, metrics.emit)

    // The whole value of the counter is that it reaches zero when the sizing is right, so a settled
    // outcome that clamped nothing must be silent. A counter that fires on every settle measures
    // traffic and nothing else.
    assert.deepEqual(metrics.writes, [])
  })

  test('the three outcomes that are not a clamp count nothing', async ({ assert }) => {
    // Each of these would otherwise inflate the number the sizing repair is measured against.
    // `inert` is an unbudgeted plan, which boot accepts with severity `info`, so every host without
    // a token quota would look like a host with a clamping problem. `reaped` means the hold's TTL
    // fired, so nothing was held to clamp against. `unavailable` is a Redis blip, and counting it
    // would make the counter a dependency-health metric wearing a clamp's name.
    for (const outcome of [
      { kind: 'inert' } as const,
      { kind: 'reaped' } as const,
      { kind: 'unavailable', dependency: 'redis' } as const,
    ]) {
      const metrics = sink()
      await settleTokens(railAnswering(outcome), 't1', reservation, 9_999, metrics.emit)
      assert.deepEqual(metrics.writes, [], `${outcome.kind} must not count as a clamp`)
    }
  })

  test('a metric sink that throws does not fail the settle', async ({ assert }) => {
    const rail = railAnswering({ kind: 'settled', committedDelta: 512, clampedBy: 100 })

    // Fail-open on the COUNTER only. A metric must never be able to fail a request the engine has
    // already settled, which is why the emit is wrapped and the rail call is not.
    await settleTokens(rail, 't1', reservation, 2_000, () => {
      throw new Error('metrics backend down')
    })

    assert.deepEqual(rail.asked, [2_000], 'the settle still happened')
  })

  test('a rail that throws propagates, because the four call sites do not agree', async ({
    assert,
  }) => {
    // THIS IS THE CASE THAT PINS A DECISION rather than a behaviour. The four token settle sites have
    // three different postures: the ingestion settle has no `try` at all, retrieval's catch emits and
    // RETHROWS, and the spine's two swallow because a settle blip must never abort a stream. A choke
    // that swallowed would silently make the first two fail-open, which is a request-path change
    // nobody asked for in a wave whose claim is that it makes none outside the four routings.
    const rail: TokenSettleRail = {
      async settle() {
        throw new Error('engine unreachable')
      },
    }

    await assert.rejects(
      () => settleTokens(rail, 't1', reservation, 2_000, () => {}),
      'engine unreachable'
    )
  })

  test('the metric name is bound, so the fleet rail counts it rather than dropping it', ({
    assert,
  }) => {
    // NOT REDUNDANT WITH THE FAMILY DRIFT SPEC NEXT DOOR, and the difference is the whole hole this
    // closes. That spec holds every family the BINDINGS can produce against the help table, so a
    // family bound with no help is red; it was watched going red for this very family. What it cannot
    // see is a metric NAME with no binding at all, because such a name produces no family. And
    // `countAiMetric` returns silently on an unmapped name, by contract, so a constant landed without
    // a row in FAMILY_BINDINGS is a counter that is born inert on the fleet rail: emitted at the call
    // site, counted by nobody, and indistinguishable from a counter that is simply never firing,
    // which is the exact state Q9 exists to make impossible.
    assert.isTrue(isBridgedAiMetric(AI_TOKENS_CLAMPED_METRIC))
  })
})
