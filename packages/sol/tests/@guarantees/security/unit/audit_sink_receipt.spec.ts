import { test } from '@japa/runner'
import {
  AUDIT_SINK_REJECTIONS,
  parseAuditSinkReceipt,
  type AuditSinkReceipt,
} from '../../../../src/audit/audit_sink_receipt.js'
import AuditLogDestinationRegistry, {
  AUDIT_CONTRACT_VERSION,
  type AuditLogDestination,
  type AuditLogEntry,
} from '../../../../src/audit/audit_log_destination_registry.js'
import { reportSinkReceipt } from '../../../../src/audit/unpublished/sink_receipt_report.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'

/**
 * WRM-06's receipt: an audit destination says what happened, and a sink that does not answer is
 * unregistrable or reported rather than silent.
 *
 * WHY THIS FILE IS THE FIRST OF ITS KIND. Measured on 2026-12-02: `packages/sol/tests` held NO spec
 * naming `AuditLogDestination`, `AuditLogDestinationRegistry` or the fan-out, so a published
 * extension surface a host wires its observability into had no behavioural witness in this package at
 * all. That is the same hole the WORM writer had at the opening of this wave and it has the same
 * cause, since wave 2's carry subject never included test files, and it is why the contract change
 * below broke NOTHING in this repository: the golden is the only reader, which is exactly what the
 * fix order predicted when it re-pointed this ordering.
 *
 * THE PARSER IS DRIVEN DIRECTLY AND SO IS THE REPORTING, and neither goes through `AuditLogService`.
 * `#fanOut` reaches the registry through `app.container.make`, so in a unit process there is no
 * container and the fan-out returns before any destination is called: a test that drove `log()` would
 * assert over a path that never ran, which is the inert-witness shape. `reportSinkReceipt` takes the
 * three values it needs, so every outcome is reachable with no application.
 */

const ENTRY: AuditLogEntry = {
  id: 'row-1',
  tenantId: 'tenant-1',
  actorType: 'admin',
  actorId: 'actor-1',
  action: 'tenant.updated',
  metadata: null,
  ipAddress: null,
  createdAt: '2026-12-02T00:00:00.000Z',
}

const ROW = { tenantId: 'tenant-1', action: 'tenant.updated' }

const ACCEPTED: AuditSinkReceipt = {
  kind: 'accepted',
  through: { chain: { kind: 'tenant', tenantId: 'tenant-1' }, seq: '7', checksum: 'c'.repeat(64) },
  remote: { id: 'remote-7' },
}

function rejections(): number {
  return snapshotIsthmusCounters().rejected.find((r) => r.id === 'audit.sink_rejected')?.value ?? 0
}

function deferrals(): number {
  return snapshotIsthmusCounters().rejected.find((r) => r.id === 'audit.sink_deferred')?.value ?? 0
}

/** A destination that answers with whatever the test hands it, including values the type forbids. */
function sink(name: string, answer: unknown, contractVersion = AUDIT_CONTRACT_VERSION) {
  return {
    name,
    contractVersion,
    write: async (_entry: AuditLogEntry) => answer as AuditSinkReceipt,
  } satisfies AuditLogDestination
}

test.group('WRM-06 the audit sink receipt', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(async () => {})
    return () => __setIsthmusDispatcherForTests(undefined)
  })

  test('the three well-formed receipts parse as themselves', ({ assert }) => {
    assert.deepEqual(parseAuditSinkReceipt(ACCEPTED), ACCEPTED)
    assert.deepEqual(parseAuditSinkReceipt({ kind: 'rejected', reason: 'unreachable' }), {
      kind: 'rejected',
      reason: 'unreachable',
    })
    assert.deepEqual(parseAuditSinkReceipt({ kind: 'deferred', retryAfterMs: 30_000 }), {
      kind: 'deferred',
      retryAfterMs: 30_000,
    })
  })

  test('every member of the rejection vocabulary parses, so the array and the parser agree', ({
    assert,
  }) => {
    // The direction a `Record` cannot check: the array is the published vocabulary and the parser
    // decides membership, so a member added to one and not the other is a value a host may return
    // and sol reads as malformed.
    for (const reason of AUDIT_SINK_REJECTIONS) {
      assert.deepEqual(parseAuditSinkReceipt({ kind: 'rejected', reason }), {
        kind: 'rejected',
        reason,
      })
    }
  })

  test('a plain-JavaScript sink returning undefined is a malformed receipt', ({ assert }) => {
    // The case the TYPE cannot reach: `assertRegistrable` checks a name, a `typeof` and a contract
    // version, so this destination registers on an untyped host and the caller then reads
    // `receipt.kind` as `undefined`.
    assert.deepEqual(parseAuditSinkReceipt(undefined), {
      kind: 'rejected',
      reason: 'malformed-receipt',
    })
    assert.deepEqual(parseAuditSinkReceipt(null), { kind: 'rejected', reason: 'malformed-receipt' })
    assert.deepEqual(parseAuditSinkReceipt('ok'), { kind: 'rejected', reason: 'malformed-receipt' })
    assert.deepEqual(parseAuditSinkReceipt({}), { kind: 'rejected', reason: 'malformed-receipt' })
  })

  test('an `accepted` receipt missing its anchor is malformed and NOT accepted', ({ assert }) => {
    // Folding this into success would reintroduce the swallow one field in: a checkpoint reads
    // `through`, so an accepted row whose position nobody can use is not an accepted row.
    for (const broken of [
      { kind: 'accepted', remote: { id: 'r' } },
      { kind: 'accepted', through: {}, remote: { id: 'r' } },
      {
        kind: 'accepted',
        through: { chain: { kind: 'platform' }, seq: 7, checksum: 'c' },
        remote: { id: 'r' },
      },
      { kind: 'accepted', through: ACCEPTED.kind === 'accepted' ? ACCEPTED.through : undefined },
      {
        kind: 'accepted',
        through: ACCEPTED.kind === 'accepted' ? ACCEPTED.through : undefined,
        remote: {},
      },
    ]) {
      assert.equal(
        parseAuditSinkReceipt(broken).kind === 'rejected' &&
          (parseAuditSinkReceipt(broken) as { reason: string }).reason,
        'malformed-receipt'
      )
    }
  })

  test('a rejection naming a reason outside the vocabulary is malformed', ({ assert }) => {
    assert.deepEqual(parseAuditSinkReceipt({ kind: 'rejected', reason: 'because' }), {
      kind: 'rejected',
      reason: 'malformed-receipt',
    })
  })

  test('a deferral with no finite delay is malformed', ({ assert }) => {
    for (const bad of [
      { kind: 'deferred' },
      { kind: 'deferred', retryAfterMs: 'soon' },
      { kind: 'deferred', retryAfterMs: Number.POSITIVE_INFINITY },
    ]) {
      assert.equal((parseAuditSinkReceipt(bad) as { reason?: string }).reason, 'malformed-receipt')
    }
  })

  test('an accepted receipt is reported as nothing at all', ({ assert }) => {
    const receipt = reportSinkReceipt('datadog', ROW, ACCEPTED)
    assert.equal(receipt.kind, 'accepted')
    assert.equal(rejections(), 0)
    assert.equal(deferrals(), 0)
  })

  test('a rejection is counted on its own row and names the reason', ({ assert }) => {
    reportSinkReceipt('datadog', ROW, { kind: 'rejected', reason: 'refused-by-remote' })
    assert.equal(rejections(), 1)
    assert.equal(deferrals(), 0, 'a refusal is not a throttle')
  })

  test('a malformed receipt arrives through the rejection row, not a second one', ({ assert }) => {
    // The invariant asks for "its own metric" and the metadata reason is that: one event an operator
    // alerts on, rather than two counters to add up to answer "did this destination take it".
    const receipt = reportSinkReceipt('datadog', ROW, undefined)
    assert.deepEqual(receipt, { kind: 'rejected', reason: 'malformed-receipt' })
    assert.equal(rejections(), 1)
  })

  test('a deferral is counted on the OTHER row, which is why `deferred` is a member', ({
    assert,
  }) => {
    // Reporting a rate limit as a rejection would be two paths and one status again: an operator
    // alerting on refused rows must not be woken by a throttle.
    reportSinkReceipt('datadog', ROW, { kind: 'deferred', retryAfterMs: 30_000 })
    assert.equal(deferrals(), 1)
    assert.equal(rejections(), 0)
  })

  test('a destination declaring contract version 1 is refused at registration', ({ assert }) => {
    // The control for a host that is not type-checked, and demand 47's reachability question
    // answered by driving it rather than assuming the admission check runs.
    const registry = new AuditLogDestinationRegistry()
    assert.throws(() => registry.register(sink('legacy', ACCEPTED, 1)))
    assert.isFalse(registry.has('legacy'))
  })

  test('a destination declaring the current version registers, which is the null arm', ({
    assert,
  }) => {
    const registry = new AuditLogDestinationRegistry()
    registry.register(sink('datadog', ACCEPTED))
    assert.isTrue(registry.has('datadog'))
    assert.lengthOf(registry.list(), 1)
    assert.equal(AUDIT_CONTRACT_VERSION, 2, 'WRM-06 bumps the contract as a MAJOR')
  })

  test('the registry hands the entry to the sink and returns its receipt', async ({ assert }) => {
    const seen: AuditLogEntry[] = []
    const registry = new AuditLogDestinationRegistry()
    registry.register({
      name: 'datadog',
      contractVersion: AUDIT_CONTRACT_VERSION,
      write: async (entry) => {
        seen.push(entry)
        return ACCEPTED
      },
    })
    const [destination] = registry.list()
    const receipt = await destination?.write(ENTRY)
    assert.deepEqual(seen, [ENTRY])
    assert.equal(receipt?.kind, 'accepted')
  })
})
