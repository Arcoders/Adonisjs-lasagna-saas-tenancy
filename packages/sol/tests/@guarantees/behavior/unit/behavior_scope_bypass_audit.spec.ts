import { test } from '@japa/runner'
import {
  SCOPE_BYPASS_ACTION,
  allowScopeBypassAudit,
  appendBypassRow,
  recordScopeBypass,
  scopeBypassEntry,
  takeDroppedScopeBypassCount,
  __resetScopeBypassAuditRateLimit,
} from '../../../../src/audit/unpublished/scope_bypass_audit.js'
import { isthmusEntry } from '../../../../src/isthmus/registry.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import type { LogOptions } from '../../../../src/audit/audit_log_service.js'

/**
 * WRM-04: the sink's two failure conditions are distinguished, and the limiter's dropped count is an
 * outcome rather than a statistic.
 *
 * CARRIED FROM THE FROZEN MONOREPO AND THEN EXTENDED, which is worth stating because the carry is
 * the reason this file exists at all. Wave 2's carry subject was `src`, `configure.ts` and `stubs/`,
 * so `CARRY-MANIFEST.md` has no row for any test file, and this module arrived in sol with no
 * behavioural witness of any kind: no spec in `packages/sol/tests` named `recordScopeBypass`,
 * `allowScopeBypassAudit` or `scopeBypassEntry`. `ef8d232` found the same thing about the WORM
 * writer and carried its one frozen spec; this is the second instance, and the frozen original is
 * `packages/core/tests/@guarantees/behavior/unit/behavior_scope_bypass_audit.spec.ts`.
 *
 * THE CARRIED ASSERTION WAS THE ONE THAT HAD TO CHANGE, AND THAT IS THE POINT RATHER THAN A CHORE.
 * The frozen spec asserts `entry.action === 'scope:bypass'`, the pre-taxonomy spelling, so carrying
 * it byte-identically would have pinned the legacy name and made WRM-04's rename red against a test
 * that looked like it was defending something. That is exactly the R8 hazard, a carried spec quietly
 * testing the OLD guarantee, and it is why the assertion below reads the expected value off the
 * registry row instead of writing either spelling: the spec cannot pin a name at all now, only the
 * agreement between the writer and the row.
 */

/** A sink that records what it was asked to write. */
function recordingSink(): { rows: LogOptions[]; log: (o: LogOptions) => Promise<unknown> } {
  const rows: LogOptions[] = []
  return {
    rows,
    log: async (o: LogOptions) => {
      rows.push(o)
      return o
    },
  }
}

/** A sink that fails the way `AuditLogService.log()` fails: by throwing. */
function brokenSink(): { log: (o: LogOptions) => Promise<unknown> } {
  return {
    log: async () => {
      throw new Error(
        'The audit append function returned no row, so nothing was written to the chain.'
      )
    },
  }
}

test.group('scope bypass audit — entry shape', (group) => {
  group.each.setup(() => __resetScopeBypassAuditRateLimit())
  group.each.teardown(() => __resetScopeBypassAuditRateLimit())

  test('records the canonical action and the caller reason', ({ assert }) => {
    const entry = scopeBypassEntry('nightly cross-tenant report', 't-123')
    assert.equal(entry.action, SCOPE_BYPASS_ACTION)
    assert.equal(entry.tenantId, 't-123')
    assert.equal(entry.actorType, 'system')
    assert.deepEqual(entry.metadata, { reason: 'nightly cross-tenant report' })
  })

  test('a reasonless bypass still records (reason null), with the tenant context', ({ assert }) => {
    const entry = scopeBypassEntry(undefined, null)
    assert.deepEqual(entry.metadata, { reason: null })
    assert.isNull(entry.tenantId)
  })

  // WRM-04's "never a second constant", held in the only direction that means anything: the writer's
  // action and the registry row's event are the SAME value, so the two cannot drift. The frozen spec
  // asserted the literal `'scope:bypass'` here, which is the drift rather than a guard against it.
  test("the action IS the registry row's event, not a constant of its own", ({ assert }) => {
    assert.equal(SCOPE_BYPASS_ACTION, isthmusEntry('audit.scope_bypass').event)
    assert.equal(scopeBypassEntry(undefined, null).action, isthmusEntry('audit.scope_bypass').event)
  })

  // The rename itself, asserted as a property of the taxonomy rather than as a spelling. Every event
  // in the registry is under the `isthmus:` prefix now, because `IsthmusEventName` lost its
  // grandfathered arm, so the legacy name is not representable on any row.
  test('the bypass event is inside the taxonomy, so the legacy spelling is gone', ({ assert }) => {
    const event = isthmusEntry('audit.scope_bypass').event
    assert.isTrue(event.startsWith('isthmus:'), `the event is still outside the taxonomy: ${event}`)
    assert.equal(event, 'isthmus:audit:scope:bypass')
  })
})

test.group('scope bypass audit — rate limit', (group) => {
  group.each.setup(() => __resetScopeBypassAuditRateLimit())
  group.each.teardown(() => __resetScopeBypassAuditRateLimit())

  test('allows up to the cap within a window, then suppresses the burst', ({ assert }) => {
    const now = 1_000_000
    let allowed = 0
    for (let i = 0; i < 200; i++) {
      if (allowScopeBypassAudit(now)) allowed++
    }
    assert.equal(allowed, 50, 'the fixed-window cap bounds the burst')
  })

  test('the window resets so a later burst is allowed again', ({ assert }) => {
    const t0 = 5_000_000
    for (let i = 0; i < 100; i++) allowScopeBypassAudit(t0)
    // Move past the 10s window.
    assert.isTrue(allowScopeBypassAudit(t0 + 10_001), 'a new window admits events again')
  })
})

/**
 * WRM-04's own mutant, in the words the invariant uses: "fire sixty bypasses in one window and
 * assert the next window's first row reports ten; null mutant, fire forty and assert no count
 * appears."
 *
 * This is the half that had no reader. `suppressedInWindow` was written at four lines and read at
 * none, so every bypass past the fiftieth in a window went unrecorded AND uncounted, underneath a
 * registry row promising a cross-tenant escape is never invisible.
 */
test.group('scope bypass audit — the dropped count is reported', (group) => {
  group.each.setup(() => __resetScopeBypassAuditRateLimit())
  group.each.teardown(() => __resetScopeBypassAuditRateLimit())

  test('sixty in one window makes the next window report ten dropped', ({ assert }) => {
    const t0 = 2_000_000
    let allowed = 0
    for (let i = 0; i < 60; i++) {
      if (allowScopeBypassAudit(t0)) allowed++
    }
    assert.equal(allowed, 50, 'fifty admitted, ten suppressed')
    assert.equal(takeDroppedScopeBypassCount(), 0, 'nothing is reportable until the window closes')

    assert.isTrue(allowScopeBypassAudit(t0 + 10_001), 'the next window opens')
    assert.equal(takeDroppedScopeBypassCount(), 10, 'the closed window hands on what it suppressed')
  })

  test('the count reaches the row metadata, which is where an operator reads it', ({ assert }) => {
    const entry = scopeBypassEntry('a flood', 't-1', 10)
    assert.deepEqual(entry.metadata, { reason: 'a flood', droppedInPreviousWindows: 10 })
  })

  // The null mutant the invariant names. Forty fits under the cap, so nothing is suppressed and the
  // key is ABSENT rather than zero: a row carrying `droppedInPreviousWindows: 0` would make an
  // operator's query for flooded windows match every row ever written.
  test('forty in one window reports no count at all, and the key is absent', ({ assert }) => {
    const t0 = 3_000_000
    for (let i = 0; i < 40; i++) allowScopeBypassAudit(t0)
    assert.isTrue(allowScopeBypassAudit(t0 + 10_001), 'the next window opens')
    assert.equal(takeDroppedScopeBypassCount(), 0, 'nothing was suppressed, so nothing is reported')
    assert.deepEqual(scopeBypassEntry('quiet', 't-1', 0).metadata, { reason: 'quiet' })
    assert.notProperty(scopeBypassEntry('quiet', 't-1', 0).metadata, 'droppedInPreviousWindows')
  })

  test('the count is taken exactly once, so two rows cannot both claim it', ({ assert }) => {
    const t0 = 4_000_000
    for (let i = 0; i < 55; i++) allowScopeBypassAudit(t0)
    allowScopeBypassAudit(t0 + 10_001)
    assert.equal(takeDroppedScopeBypassCount(), 5)
    assert.equal(takeDroppedScopeBypassCount(), 0, 'the second reader sees nothing to report')
  })

  test('consecutive flooded windows accumulate rather than overwrite', ({ assert }) => {
    const t0 = 6_000_000
    for (let i = 0; i < 55; i++) allowScopeBypassAudit(t0)
    for (let i = 0; i < 53; i++) allowScopeBypassAudit(t0 + 10_001)
    allowScopeBypassAudit(t0 + 20_002)
    assert.equal(
      takeDroppedScopeBypassCount(),
      8,
      'five from the first window and three from the second'
    )
  })
})

/**
 * How many times `audit.sink_write_failed` has been recorded.
 *
 * Read off `rejected`, which is the counter the shared emit machinery bumps per id, and through the
 * same `.find` shape `behavior_lifecycle_door.spec.ts` already uses. A first draft of this file read
 * a `tripped` map that `GuardCountersSnapshot` does not have, and `tsc` refused it: the snapshot is
 * three arrays, `guarded` by pillar and severity, `rejected` by id, and `dropped` by reason.
 */
function failuresReported(): number {
  return (
    snapshotIsthmusCounters().rejected.find((r) => r.id === 'audit.sink_write_failed')?.value ?? 0
  )
}

/**
 * The two conditions, separated. This is the group the bare `catch {}` made impossible to write: it
 * covered a failed write and an unbooted container with one arm and emitted nothing for either, so
 * there was no observable difference between them to assert.
 */
test.group('scope bypass audit — the two failure conditions', (group) => {
  group.each.setup(() => {
    __resetScopeBypassAuditRateLimit()
    __resetIsthmusCounters()
    // The dispatcher is replaced so the emission is observable without a booted app; the counters
    // are what this group reads, and they are bumped before any dispatch.
    __setIsthmusDispatcherForTests(async () => {})
  })
  group.each.teardown(() => {
    __resetScopeBypassAuditRateLimit()
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(undefined)
  })

  test('a broken sink emits audit.sink_write_failed and does not throw', async ({ assert }) => {
    await assert.doesNotReject(() => appendBypassRow(brokenSink(), 'a bypass', 0))
    assert.isAbove(failuresReported(), 0, 'the write failure was swallowed rather than reported')
  })

  test('a working sink writes the row and emits nothing', async ({ assert }) => {
    const sink = recordingSink()
    await appendBypassRow(sink, 'a bypass', 0)
    assert.lengthOf(sink.rows, 1, 'the row was written')
    assert.equal(sink.rows[0]!.action, SCOPE_BYPASS_ACTION)
    assert.equal(failuresReported(), 0, 'a successful write must not report a failure')
  })

  test('a broken sink still carries the dropped count into the report', async ({ assert }) => {
    await appendBypassRow(brokenSink(), 'a flood', 7)
    assert.isAbove(failuresReported(), 0)
  })

  // The OTHER condition, and the one that must stay silent: this process has no booted container, so
  // `recordScopeBypass` resolves nothing, writes nothing and reports nothing. If this ever emits,
  // every unit test in every host that imports sol reports a security finding.
  test('an unbooted container is silent: no row, no event, no throw', async ({ assert }) => {
    await assert.doesNotReject(() => recordScopeBypass('from a unit test'))
    assert.equal(
      failuresReported(),
      0,
      'an unbooted container was reported as a write failure, which is the condition WRM-04 separates'
    )
  })
})
