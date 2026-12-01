import { test } from '@japa/runner'
import WormLedgerWriter, {
  WORM_LEDGER_COLUMNS,
  WormLedgerScopeError,
  WormLedgerWriteError,
  wormChecksum,
  type WormDb,
  type WormLedgerRow,
  type WormQueryClient,
} from '../../../../src/audit/worm_ledger_writer.js'

/**
 * The WORM writer's behavioural suite, carried from the frozen monorepo's
 * `packages/core/tests/@guarantees/security/unit/security_worm_ledger.spec.ts` at the opening of
 * wave 8 and changed in one line, its import.
 *
 * WHY IT IS ARRIVING NOW AND NOT IN THE CARRY. Wave 2's subject was `src`, `configure.ts` and
 * `stubs/`, so `CARRY-MANIFEST.md` has no row for any test file and the 280 landing rows never
 * reached this one. The effect was measured at the opening of wave 8 and is worth stating plainly:
 * `packages/sol` held NO spec that named `WormLedgerWriter`, `wormChecksum`, `canonicalWormFields`
 * or `stableStringify`, so four hundred lines of published, golden-pinned, security-critical code
 * had no behavioural witness in this package at all. `19-verification.md`'s R8 worries about a
 * carried spec quietly testing the old guarantee; this is the other direction, a carried
 * implementation with no spec to quietly change.
 *
 * WHAT IT IS FOR IN THIS WAVE, which is the half worth reading. `13-audit-worm.md`'s WRM-08 argues
 * that a byte golden over the canonicaliser is the only control that sees a serialisation change,
 * and its first mutant asserts BOTH halves: reorder two fields and the golden goes red WHILE every
 * behavioural test stays green. The green half had no subject in this tree, because there were no
 * behavioural tests, so the mutant could not have attributed its failure to the golden. These eight
 * tests are that subject. They are deliberately blind to field order: every one of them computes an
 * expectation through the same canonicaliser the writer uses, which is exactly why a reordering is
 * invisible to them and why the golden is not redundant.
 *
 * Discipline rule 9 applies and is met by the pairing above rather than by this file being
 * unchanged: a spec may be rewritten freely as long as the mutant for the pattern it closes still
 * goes red, and the mutants here are the tamper cases, each of which was watched failing against a
 * plant in the commit that carried this file.
 */

/**
 * The shared schema and connection this spec wires the writer with, and they are deliberately NOT
 * `backoffice`.
 *
 * THE CARRIED SPEC USED THE PRODUCTION DEFAULT AND COULD NOT HAVE CAUGHT THE HAZARD IT SITS ON.
 * `backoffice_table.ts`'s docblock states that hazard in its own words: the shared schema is
 * operator configuration, and a writer that hardcoded the `backoffice.` prefix would 503 on every
 * host that renamed it. A spec wired with the literal `backoffice` renders the same SQL either way,
 * so it is blind to exactly that. Wiring a renamed schema makes the last test below a real
 * assertion rather than a tautology, and it is also what `check-no-hardcoded-backoffice.mjs` asked
 * for: that guard is ISO-10's, it landed in wave 4, and it went red on this file's first run with
 * four violations, because a byte-identical carry of a test predates every rule the tree has gained
 * since the tree it came from.
 */
const SHARED_SCHEMA = 'renamed_shared'
const SHARED_CONNECTION = 'renamed_shared_conn'

/**
 * An in-memory shared-plane `worm_ledger` that answers the writer's four query shapes (advisory
 * lock, tail read, insert, verify sweep). It stores rows exactly as the writer binds them and
 * returns `metadata` as a parsed object, so it models jsonb readback, where key order is NOT
 * preserved and which the `stableStringify` checksum has to survive.
 */
class FakeWormLedger {
  rows: Array<Record<string, unknown>> = []
  /** Every statement the writer issued, so a test can assert what it qualified them with. */
  statements: string[] = []

  db(): WormDb {
    return { connection: () => this.#client() }
  }

  #client(): WormQueryClient {
    const self = this
    const client: WormQueryClient = {
      async rawQuery(sql: string, bindings: readonly unknown[] = []) {
        self.statements.push(sql)
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
        if (sql.includes('ORDER BY seq DESC')) {
          const tid = bindings[0]
          const tail = self.rows
            .filter((r) => r.tenant_id === tid)
            .sort((a, b) => Number(b.seq) - Number(a.seq))[0]
          return { rows: tail ? [{ seq: tail.seq, checksum: tail.checksum }] : [] }
        }
        if (sql.includes('INSERT INTO')) {
          const insertedRow: Record<string, unknown> = {}
          WORM_LEDGER_COLUMNS.forEach((col, i) => (insertedRow[col] = bindings[i]))
          if (typeof insertedRow.metadata === 'string')
            insertedRow.metadata = JSON.parse(insertedRow.metadata as string)
          self.rows.push(insertedRow)
          return { rows: [] }
        }
        if (sql.includes('ORDER BY tenant_id')) {
          let rows = self.rows
          if (sql.includes('WHERE tenant_id'))
            rows = rows.filter((r) => r.tenant_id === bindings[0])
          rows = [...rows].sort(
            (a, b) =>
              String(a.tenant_id).localeCompare(String(b.tenant_id)) ||
              Number(a.seq) - Number(b.seq)
          )
          return { rows }
        }
        return { rows: [] }
      },
      async transaction(cb) {
        return cb(client)
      },
    }
    return client
  }
}

function row(overrides: Partial<WormLedgerRow> = {}): WormLedgerRow {
  return {
    tenantId: 'tenant-1',
    action: 'crypto:shred:pending',
    subjectHash: 'a'.repeat(64),
    category: 'marketing',
    reason: 'consent',
    metadata: {},
    occurredAt: '2026-07-04T10:00:00.000Z',
    ...overrides,
  }
}

function writer(fake: FakeWormLedger, activeScopeTenantId?: () => string | undefined) {
  return new WormLedgerWriter({
    getDb: async () => fake.db(),
    connectionName: SHARED_CONNECTION,
    schemaName: SHARED_SCHEMA,
    ...(activeScopeTenantId !== undefined ? { activeScopeTenantId } : {}),
  })
}

test.group('WORM ledger, the append-only hash chain', () => {
  test('append links a per-tenant chain (seq, prev, checksum) that verifies', async ({
    assert,
  }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    const e1 = await w.append(row({ action: 'a1' }))
    const e2 = await w.append(row({ action: 'a2' }))
    const e3 = await w.append(row({ action: 'a3' }))

    assert.deepEqual([e1.seq, e2.seq, e3.seq], [1, 2, 3])
    assert.isNull(e1.prevChecksum)
    assert.equal(e2.prevChecksum, e1.checksum)
    assert.equal(e3.prevChecksum, e2.checksum)
    assert.equal(e2.checksum, wormChecksum(row({ action: 'a2' }), 2, e1.checksum))

    const result = await w.verify('tenant-1')
    assert.isTrue(result.ok)
    assert.equal(result.checked, 3)
  })

  test('each tenant has its own chain starting at seq 1', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    const a = await w.append(row({ tenantId: 'A' }))
    const b = await w.append(row({ tenantId: 'B' }))
    assert.deepEqual([a.seq, b.seq], [1, 1])
    assert.isTrue((await w.verify()).ok)
  })

  test('metadata key order does not change the checksum (jsonb reordering survives)', async ({
    assert,
  }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row({ metadata: { alpha: 1, beta: 2 } }))
    // Simulate jsonb readback reordering the keys.
    fake.rows[0]!.metadata = { beta: 2, alpha: 1 }
    assert.isTrue((await w.verify('tenant-1')).ok)
  })

  test('a rewritten row is caught as a checksum break', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row({ action: 'a1' }))
    await w.append(row({ action: 'a2' }))
    fake.rows[1]!.action = 'tampered' // rewrite past the (disabled) triggers
    const result = await w.verify('tenant-1')
    assert.isFalse(result.ok)
    assert.equal(result.break?.reason, 'checksum')
    assert.equal(result.break?.seq, 2)
  })

  test('a deleted row is caught as a gap', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.append(row())
    await w.append(row())
    fake.rows.splice(1, 1) // delete seq 2
    const result = await w.verify('tenant-1')
    assert.isFalse(result.ok)
    assert.equal(result.break?.reason, 'gap')
  })

  test('a broken prev-link is caught', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.append(row())
    fake.rows[1]!.prev_checksum = 'b'.repeat(64)
    const result = await w.verify('tenant-1')
    assert.isFalse(result.ok)
    assert.equal(result.break?.reason, 'prev_link')
  })

  test('every statement is qualified with the configured schema and never a backoffice literal', async ({
    assert,
  }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.verify('tenant-1')

    // The tail read, the insert and the verify sweep all name the relation; the advisory lock does
    // not, so the assertion is over the statements that reach the table rather than over all four.
    const naming = fake.statements.filter((sql) => sql.includes('worm_ledger'))
    assert.isAbove(naming.length, 0, 'no statement reached the ledger relation')
    for (const sql of naming) {
      assert.include(sql, `"${SHARED_SCHEMA}"."worm_ledger"`)
      assert.notInclude(
        sql,
        'backoffice',
        'the writer qualified a statement with the production default rather than the configured schema'
      )
    }
  })
})

test.group('WORM ledger, fail-closed', () => {
  test('a write failure throws WormLedgerWriteError (never a silent success)', async ({
    assert,
  }) => {
    const w = new WormLedgerWriter({
      getDb: async () => {
        throw new Error('db down')
      },
      connectionName: SHARED_CONNECTION,
      schemaName: SHARED_SCHEMA,
    })
    await assert.rejects(() => w.append(row()), /could not be written/)
    try {
      await w.append(row())
      assert.fail('expected a throw')
    } catch (error) {
      assert.instanceOf(error, WormLedgerWriteError)
    }
  })

  test('an append whose tenant differs from the active scope is refused', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake, () => 'other-tenant')
    try {
      await w.append(row({ tenantId: 'tenant-1' }))
      assert.fail('expected a scope error')
    } catch (error) {
      assert.instanceOf(error, WormLedgerScopeError)
    }
    assert.lengthOf(fake.rows, 0)
  })
})
