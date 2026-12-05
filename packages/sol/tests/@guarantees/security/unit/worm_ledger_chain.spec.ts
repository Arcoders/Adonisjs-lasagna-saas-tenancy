import { test } from '@japa/runner'
import WormLedgerWriter, {
  WORM_LEDGER_COLUMNS,
  type WormDb,
  type WormLedgerRow,
  type WormQueryClient,
  type WormVerifyBudget,
  type WormVerifyResult,
} from '../../../../src/audit/worm_ledger_writer.js'
import { CURRENT_CANONICAL_FORMAT, wormChecksum } from '../../../../src/audit/worm_canonical.js'
// THE THREE REFUSALS ARE DECLARED IN `chain_errors.ts` as of 2026-12-03, because WRM-03 gives
// sol a second chained relation and the mechanics both of them run cannot import their errors
// from one of the two writers. The published names did not change, which `etc/sol.audit.api.md`
// is the proof of; what moved is the module a spec reaches for them by.
import {
  WormLedgerScopeError,
  WormLedgerUnscopedError,
  WormLedgerWriteError,
} from '../../../../src/audit/chain_errors.js'
import {
  WORM_WRITE_SCOPE_KINDS,
  unscopedAppendRefused,
  type WormWriteScope,
} from '../../../../src/audit/worm_write_scope.js'
import { isCanonicalWormSeam, solActiveScope } from '../../../../src/audit/sol_active_scope.js'
import {
  __resetWormSeamReportForTests,
  observedWormWriterSeams,
} from '../../../../src/audit/unpublished/worm_seam_report.js'
import { renderChainKey, type WormChainKey } from '../../../../src/audit/worm_chain_key.js'
import {
  __resetIsthmusCounters,
  __setIsthmusDispatcherForTests,
  snapshotIsthmusCounters,
} from '../../../../src/isthmus/audit.js'
import { PG_RETRYABLE_CONSTRAINTS } from '../../../../src/isolation/pg_error.js'
import {
  WORM_APPEND_FUNCTION_NAME,
  WORM_CHAINS_FUNCTION_NAME,
  WORM_CHAIN_MOVED_SQLSTATE,
  WORM_TAIL_FUNCTION_NAME,
  wormAppendFunction,
  wormTailFunction,
} from '../../../../src/audit/unpublished/worm_append.js'
import {
  auditChainInstallSubject,
  renderAuditChainInstall,
} from '../../../../src/audit/audit_chain_install.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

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
/**
 * Order two stored rows by `seq`, descending, THROUGH `BigInt` and never through `Number`.
 *
 * The column is `bigint` and the writer now binds its decimal text, so a fake that sorted through
 * `Number` would order `9007199254740993` and `9007199254740992` arbitrarily and would therefore
 * hand the writer the wrong tail in exactly the range WRM-08's string `seq` exists for. The fake has
 * to model the column's type, not JavaScript's.
 */
const bySeqDesc = (a: Record<string, unknown>, b: Record<string, unknown>): number => {
  const left = BigInt(String(a.seq))
  const right = BigInt(String(b.seq))
  return left === right ? 0 : left < right ? 1 : -1
}

class FakeWormLedger {
  rows: Array<Record<string, unknown>> = []
  /** Every statement the writer issued, so a test can assert what it qualified them with. */
  statements: string[] = []
  /** When set, the roster function answers `42883`, which is a host that predates it. */
  rosterAbsent = false
  /** Chain keys the DIRECT read hides while the roster still names them: the row policy, modelled. */
  hidden = new Set<string>()
  /**
   * Per chain, the highest `seq` the DIRECT read returns, while the roster still sees the tail.
   *
   * A policy can hide a SUFFIX as well as a whole chain, and that state is what the reconciliation
   * compares tails for rather than merely comparing which chains appeared. It needs its own field
   * because deleting the row from `rows` would hide it from the roster too, which is a different
   * fixture: an absent row and an invisible one are the two states this verdict separates.
   */
  visibleThrough = new Map<string, string>()

  db(): WormDb {
    return { connection: () => this.#client() }
  }

  #client(): WormQueryClient {
    const self = this
    const client: WormQueryClient = {
      async rawQuery(sql: string, bindings: readonly unknown[] = []) {
        self.statements.push(sql)
        if (sql.includes('pg_advisory_xact_lock')) return { rows: [] }
        // THE FAKE MODELS WRM-11's TWO DEFINER FUNCTIONS AND NOT A TAIL `SELECT` AND AN `INSERT`,
        // because that is what the writer issues now: the runtime role holds `SELECT` on the table
        // and nothing else, so a fake that answered a direct `INSERT` would be modelling a privilege
        // the production path deliberately does not have.
        // THE ROSTER IS MODELLED AND CAN BE MADE TO VANISH, which is what the two new arms need.
        // `rosterAbsent` reproduces a host whose install predates the function, where the engine
        // answers `42883`; `rosterHides` reproduces the state the row policy puts a serving session
        // in, where the roster names a chain the direct read does not return. Neither is reachable
        // from a fake that only modelled the tail, and the second is the defect the integration
        // tier found: the fake agreed with the writer because both were asked the same question.
        if (sql.includes(WORM_CHAINS_FUNCTION_NAME)) {
          if (self.rosterAbsent) {
            throw Object.assign(
              new Error(`function ${WORM_CHAINS_FUNCTION_NAME}() does not exist`),
              { code: '42883' }
            )
          }
          const tails = new Map<string, Record<string, unknown>>()
          for (const r of [...self.rows].sort(bySeqDesc)) {
            if (!tails.has(String(r.chain_key))) tails.set(String(r.chain_key), r)
          }
          return {
            rows: [...tails].map(([chain, r]) => ({
              chain,
              tail_seq: r.seq,
              tail_checksum: r.checksum,
            })),
          }
        }
        if (sql.includes(WORM_TAIL_FUNCTION_NAME)) {
          const key = bindings[0]
          const tail = self.rows.filter((r) => r.chain_key === key).sort(bySeqDesc)[0]
          return { rows: tail ? [{ seq: tail.seq, checksum: tail.checksum }] : [] }
        }
        if (sql.includes(WORM_APPEND_FUNCTION_NAME)) {
          // The function's parameters, positionally, which is the order the writer binds them in.
          const [id, tenantId, chainKey, seq, format, checksum, prevChecksum] = bindings
          const [, , , , , , , action, subjectHash, category, reason, metadata, occurredAt] =
            bindings
          // AND THE RE-READ AND THE REFUSAL ARE MODELLED TOO, which is what makes the `40001` arm
          // reachable from a unit spec at all. A fake that only inserted would have left the
          // function's whole reason for existing untested, and the arm it guards is the one that
          // writes a row whose `prev_checksum` names something that is no longer its predecessor.
          const tail = self.rows.filter((r) => r.chain_key === chainKey).sort(bySeqDesc)[0]
          const expectedSeq = BigInt(String(tail?.seq ?? 0)) + 1n
          const expectedPrev = (tail?.checksum ?? null) as string | null
          if (BigInt(String(seq)) !== expectedSeq || (prevChecksum ?? null) !== expectedPrev) {
            throw Object.assign(
              new Error(
                `sol_worm_append: the chain ${String(chainKey)} moved under this append. The row is NOT written.`
              ),
              { code: WORM_CHAIN_MOVED_SQLSTATE }
            )
          }
          const insertedRow: Record<string, unknown> = {
            id,
            tenant_id: tenantId,
            chain_key: chainKey,
            seq,
            format,
            checksum,
            prev_checksum: prevChecksum,
            action,
            subject_hash: subjectHash,
            category,
            reason,
            metadata: typeof metadata === 'string' ? JSON.parse(metadata) : metadata,
            occurred_at: occurredAt,
          }
          self.rows.push(insertedRow)
          return { rows: [insertedRow] }
        }
        if (sql.includes('ORDER BY chain_key')) {
          // THE DIRECT READ IS WHAT THE POLICY FILTERS AND THE ROSTER IS NOT, which is the whole
          // asymmetry the sixth verdict rests on: one is the session's own `SELECT` and the other is
          // a definer function. A fake that filtered both would have hidden the defect twice.
          let rows = self.rows.filter((r) => {
            if (self.hidden.has(String(r.chain_key))) return false
            const through = self.visibleThrough.get(String(r.chain_key))
            return through === undefined || BigInt(String(r.seq)) <= BigInt(through)
          })
          if (sql.includes('WHERE chain_key'))
            rows = rows.filter((r) => r.chain_key === bindings[0])
          rows = [...rows].sort(
            (a, b) => String(a.chain_key).localeCompare(String(b.chain_key)) || -bySeqDesc(a, b)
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

/**
 * The configuration the install tests commit, which is the renamed schema this file uses throughout
 * rather than the production default, for the reason the schema constant above gives.
 */
const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_renamed',
  backofficeConnectionName: SHARED_CONNECTION,
  backofficeSchemaName: SHARED_SCHEMA,
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

/** A budget big enough for every chain this file builds, named once so no test invents one. */
const BUDGET: WormVerifyBudget = { rows: 1_000, ms: 30_000 }

const TENANT_1: WormChainKey = { kind: 'tenant', tenantId: 'tenant-1' }
const PLATFORM: WormChainKey = { kind: 'platform' }

/**
 * Narrow a verdict, failing loudly rather than through an `as`.
 *
 * WRM-02's verdict is a union whose arms carry different fields, so reading `result.checked` after
 * asserting the kind needs a narrowing, and the cheap way to get one is a cast. A cast is what makes
 * an assertion inert here: `(result as { checked: number }).checked` on a `broken` verdict reads
 * `undefined` and `assert.equal(undefined, undefined)` passes. These two throw instead, so the test
 * that asserted the wrong kind says so.
 */
function intact(result: WormVerifyResult): Extract<WormVerifyResult, { kind: 'intact' }> {
  if (result.kind !== 'intact') throw new Error(`expected an intact verdict, got ${result.kind}`)
  return result
}
function broken(result: WormVerifyResult): Extract<WormVerifyResult, { kind: 'broken' }> {
  if (result.kind !== 'broken') throw new Error(`expected a broken verdict, got ${result.kind}`)
  return result
}
function incomplete(result: WormVerifyResult): Extract<WormVerifyResult, { kind: 'incomplete' }> {
  if (result.kind !== 'incomplete') {
    throw new Error(`expected an incomplete verdict, got ${result.kind}`)
  }
  return result
}
function unverifiable(
  result: WormVerifyResult
): Extract<WormVerifyResult, { kind: 'unverifiable' }> {
  if (result.kind !== 'unverifiable') {
    throw new Error(`expected an unverifiable verdict, got ${result.kind}`)
  }
  return result
}

/**
 * Construct a writer over a fake ledger.
 *
 * THE DEFAULTS ARE THE HELPER'S AND NOT THE TYPE'S, which is the distinction WRM-07 is about.
 * `WormLedgerWriterDeps` requires both `activeScope` and `acknowledgeUnscopedAuditAppends`, so a
 * construction that omits either does not compile, and the two defaults here reproduce what
 * `writer(fake)` used to mean when the seam was optional: no scope, and that posture acknowledged.
 * Every test below that is not ABOUT the posture therefore reads exactly as it did, and the ones that
 * are pass both values explicitly.
 */
function writer(
  fake: FakeWormLedger,
  activeScope: () => WormWriteScope = () => ({ kind: 'unscoped' }),
  acknowledgeUnscopedAuditAppends = true
) {
  return new WormLedgerWriter({
    getDb: async () => fake.db(),
    connectionName: SHARED_CONNECTION,
    schemaName: SHARED_SCHEMA,
    activeScope,
    acknowledgeUnscopedAuditAppends,
  })
}

function unscopedRefusalsReported(): number {
  return (
    snapshotIsthmusCounters().rejected.find((r) => r.id === 'guard.worm_unscoped_append_refused')
      ?.value ?? 0
  )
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

    assert.deepEqual([e1.seq, e2.seq, e3.seq], ['1', '2', '3'])
    assert.isNull(e1.prevChecksum)
    assert.equal(e2.prevChecksum, e1.checksum)
    assert.equal(e3.prevChecksum, e2.checksum)
    assert.equal(
      e2.checksum,
      wormChecksum(
        CURRENT_CANONICAL_FORMAT,
        { ...row({ action: 'a2' }), chain: TENANT_1, seq: '2' },
        e1.checksum
      )
    )

    const result = await w.verify({ budget: BUDGET, chain: TENANT_1 })
    assert.equal(result.kind, 'intact')
    assert.equal(intact(result).checked, 3)
    // The anchor is where the walk GOT TO, which is the whole reason `intact` carries one: an
    // operator resuming from it starts after the tail rather than at the beginning.
    assert.deepEqual(intact(result).through, {
      chain: TENANT_1,
      seq: '3',
      checksum: e3.checksum,
    })
  })

  test('each tenant has its own chain starting at seq 1, and so does the platform', async ({
    assert,
  }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    const a = await w.append(row({ tenantId: 'A' }))
    const b = await w.append(row({ tenantId: 'B' }))
    assert.deepEqual([a.seq, b.seq], ['1', '1'])
    assert.deepEqual(
      [a.chain, b.chain],
      [
        { kind: 'tenant', tenantId: 'A' },
        { kind: 'tenant', tenantId: 'B' },
      ]
    )
    assert.equal((await w.verify({ budget: BUDGET })).kind, 'intact')
  })

  test('metadata key order does not change the checksum (jsonb reordering survives)', async ({
    assert,
  }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row({ metadata: { alpha: 1, beta: 2 } }))
    // Simulate jsonb readback reordering the keys.
    fake.rows[0]!.metadata = { beta: 2, alpha: 1 }
    assert.equal((await w.verify({ budget: BUDGET, chain: TENANT_1 })).kind, 'intact')
  })

  test('a rewritten row is caught as a checksum break', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row({ action: 'a1' }))
    await w.append(row({ action: 'a2' }))
    fake.rows[1]!.action = 'tampered' // rewrite past the (disabled) triggers
    const result = await w.verify({ budget: BUDGET, chain: TENANT_1 })
    assert.equal(result.kind, 'broken')
    assert.equal(broken(result).at.reason, 'checksum')
    assert.equal(broken(result).at.seq, '2')
    assert.deepEqual(broken(result).at.chain, TENANT_1)
  })

  test('a deleted row is caught as a gap', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.append(row())
    await w.append(row())
    fake.rows.splice(1, 1) // delete seq 2
    const result = await w.verify({ budget: BUDGET, chain: TENANT_1 })
    assert.equal(result.kind, 'broken')
    assert.equal(broken(result).at.reason, 'gap')
  })

  test('a broken prev-link is caught', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.append(row())
    fake.rows[1]!.prev_checksum = 'b'.repeat(64)
    const result = await w.verify({ budget: BUDGET, chain: TENANT_1 })
    assert.equal(result.kind, 'broken')
    assert.equal(broken(result).at.reason, 'prev_link')
  })

  test('every statement is qualified with the configured schema and never a backoffice literal', async ({
    assert,
  }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.verify({ budget: BUDGET, chain: TENANT_1 })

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

test.group('WRM-02, the verdict has a member for "I did not finish"', () => {
  test('an empty table answers `empty` and not an intact chain of length zero', async ({
    assert,
  }) => {
    // The first of the three situations `{ ok: true }` collapsed. An empty ledger is not a verified
    // one, and on the audit surface the difference is the whole point: an operator who has never
    // seen `intact` should learn that from the report rather than from a green tick.
    const w = writer(new FakeWormLedger())
    assert.equal((await w.verify({ budget: BUDGET })).kind, 'empty')
  })

  test('and `empty` is PROVEN by the roster rather than inferred from zero rows', async ({
    assert,
  }) => {
    // THE SIXTH VERDICT'S FIRST HALF, and it is the defect the integration tier found on
    // 2026-12-03. `verify` reads the table with a direct `SELECT`, which the row policy filters, so
    // a walk on the connection a host SERVES with saw no row and answered `empty`: the verdict that
    // means the chain has no rows was standing in for "I could not see", which is `{ ok: true }`
    // standing in for "I could not measure" one layer out and in the same function. Two rows, the
    // roster naming their chain, the direct read hiding it.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.append(row())
    fake.hidden.add(renderChainKey(TENANT_1))

    const verdict = await w.verify({ budget: BUDGET })
    assert.equal(verdict.kind, 'unreadable')
    assert.deepEqual(
      verdict.kind === 'unreadable' ? { reason: verdict.reason, chains: verdict.chains } : {},
      { reason: 'row-security', chains: [renderChainKey(TENANT_1)] }
    )
  })

  test('and a walk shown ONE chain of two does not answer `intact` about the ledger', async ({
    assert,
  }) => {
    // THE SIXTH VERDICT'S SECOND HALF AND THE WORSE ONE. A session carrying one tenant's claim is
    // shown that tenant's chain and no other, so the walk reads a chain end to end, finds nothing
    // wrong, and returns a verdict an auditor reads as "the ledger verifies". Nothing went wrong and
    // no budget was spent, so none of the original five could have said otherwise: the reconciliation
    // against the roster is the only thing that can.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row({ tenantId: 'tenant-1' }))
    await w.append(row({ tenantId: 'tenant-2' }))
    fake.hidden.add('tenant:tenant-2')

    const verdict = await w.verify({ budget: BUDGET })
    assert.equal(verdict.kind, 'unreadable')
    assert.deepEqual(
      verdict.kind === 'unreadable' ? verdict.chains : [],
      ['tenant:tenant-2'],
      'it names the chain it could not see and not the one it read'
    )
  })

  test('and a SUFFIX hidden from the walk is the same finding, since a policy can hide part of a chain', async ({
    assert,
  }) => {
    // The reconciliation compares the TAIL each chain reached and not merely which chains appeared,
    // because a predicate that hides later rows leaves a prefix that verifies perfectly. The fake
    // hides the chain from the direct read after two rows are written and then writes a third
    // through the definer route, which the roster sees and the walk cannot.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    const visible = await w.verify({ budget: BUDGET })
    assert.equal(visible.kind, 'intact')

    // One more row, and the direct read is made to stop at the first while the roster still reports
    // a tail of 2. Deleting the row instead would have hidden it from the ROSTER as well, which is
    // a different fixture: an absent row and an invisible one are the two states this separates.
    await w.append(row())
    fake.visibleThrough.set(renderChainKey(TENANT_1), '1')
    const verdict = await w.verify({ budget: BUDGET })
    assert.equal(verdict.kind, 'unreadable')
    assert.deepEqual(verdict.kind === 'unreadable' ? verdict.chains : [], [
      renderChainKey(TENANT_1),
    ])
    assert.equal(
      verdict.kind === 'unreadable' ? verdict.checked : -1,
      1,
      'and it reports what it DID verify, which is the prefix that was shown to it'
    )
  })

  test('a host whose install predates the roster function answers `no-chain-route`', async ({
    assert,
  }) => {
    // The third state, and the one a build cannot measure at all: with no roster function there is
    // no way to tell an empty chain from an invisible one, so it says that rather than picking. A
    // build that answered `empty` here would be making the exact claim the member exists to refuse.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    fake.rosterAbsent = true

    const verdict = await w.verify({ budget: BUDGET })
    assert.deepEqual(
      verdict.kind === 'unreadable' ? { kind: verdict.kind, reason: verdict.reason } : verdict,
      { kind: 'unreadable', reason: 'no-chain-route' }
    )
  })

  test('a chain longer than the row budget answers `incomplete`, not `intact`', async ({
    assert,
  }) => {
    // WRM-02's own mutant, in its own words. This is the situation the old return type could not
    // express at all, because it had no budget: the fold was unbounded, so "I stopped early" was not
    // a state the writer could be in and `{ ok: true }` was the only success it had.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    await w.append(row())
    await w.append(row())
    const result = await w.verify({ budget: { rows: 2, ms: 30_000 }, chain: TENANT_1 })
    assert.equal(result.kind, 'incomplete')
    const stopped = incomplete(result)
    assert.equal(stopped.reason, 'row-budget')
    assert.equal(stopped.checked, 2)
    // The anchor names a row the walk VERIFIED, so a resume starts after it rather than skipping one.
    assert.equal(stopped.through?.seq, '2')
  })

  test('a budget that admits nothing is refused rather than answered', async ({ assert }) => {
    // Admitted, it would make `incomplete` with `checked: 0` mean two different things, "the walk ran
    // out of time" and "the walk was never allowed to start", which is the collapse this verdict
    // exists one level up to undo. So it is a caller's bug and it throws.
    const w = writer(new FakeWormLedger())
    await assert.rejects(() => w.verify({ budget: { rows: 0, ms: 1 } }), /at least 1/)
    await assert.rejects(() => w.verify({ budget: { rows: 1, ms: 0 } }), /at least 1ms/)
  })

  test('`intact` carries an anchor and `empty` carries nothing to resume from', async ({
    assert,
  }) => {
    // The arms differ in what they can say, which is what makes the union worth having over a
    // boolean and a bag of optional fields: `empty` has no position, so it has no field for one, and
    // a consumer cannot read an anchor off it by accident.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    const full = await w.verify({ budget: BUDGET, chain: TENANT_1 })
    assert.equal(full.kind, 'intact')
    assert.equal(intact(full).through.seq, '1')
    assert.notProperty(await w.verify({ budget: BUDGET, chain: PLATFORM }), 'through')
  })
})

test.group('WRM-08, a row this build cannot render is unverifiable and not broken', () => {
  test('a stored format outside CANONICAL_FORMATS answers `unverifiable`, never `broken`', async ({
    assert,
  }) => {
    // WRM-08's sixth mutant: write the row, then put a format id in the column that this build has
    // never heard of, which is what a hand-edited row, a corrupted column or a restore from a build
    // with a second format reaches. Reporting it `broken` would be a false accusation of tampering,
    // which is the worst answer available here and the one an operator is least equipped to unpick.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    fake.rows[0]!.format = '99'
    const result = await w.verify({ budget: BUDGET, chain: TENANT_1 })
    assert.equal(result.kind, 'unverifiable')
    const cannot = unverifiable(result)
    assert.equal(cannot.reason, 'unknown-canonical-format')
    assert.equal(cannot.stored, '99')
    assert.deepEqual(cannot.at, { chainKey: 'tenant:tenant-1', seq: '1' })
  })

  test('a format column holding a non-string answers the same way rather than coercing it', async ({
    assert,
  }) => {
    // The parser takes `unknown` and not `string`, because what comes out of a `text` column through
    // a driver is whatever the driver decided: a `null`, a number, a Buffer. `String(raw)` would turn
    // a null into the four characters `null` and then fail to find them in the vocabulary, which is
    // the right verdict reached by a coercion that could just as easily have found `'1'`.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    fake.rows[0]!.format = null
    assert.equal(
      unverifiable(await w.verify({ budget: BUDGET, chain: TENANT_1 })).reason,
      'unknown-canonical-format'
    )
  })

  test('a chain_key this build cannot read answers `unverifiable` with its own reason', async ({
    assert,
  }) => {
    // Not in WRM-08's list of reasons and could not have been: WRM-10's `chain_key` is a `text`
    // column read back as a string exactly as `format` is, so it has the same unreadable state. The
    // position reported is the RAW columns, because the one thing that cannot be constructed here is
    // the parsed chain key the verdict exists to report as unreadable.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    fake.rows[0]!.chain_key = 'cohort:7'
    const result = await w.verify({ budget: BUDGET })
    assert.equal(unverifiable(result).reason, 'unknown-chain-key')
    assert.equal(unverifiable(result).stored, 'cohort:7')
    assert.deepEqual(unverifiable(result).at, { chainKey: 'cohort:7', seq: '1' })
  })

  test('the chain is verified from the STORED chain_key and not re-derived from tenant_id', async ({
    assert,
  }) => {
    // The half that makes verification mean anything. Re-deriving the key would recompute the one the
    // writer SHOULD have written and hash that, so a row whose stored `chain_key` says `platform`
    // while its `tenant_id` names a tenant would verify clean: the single disagreement the column
    // exists to make visible would be the one thing invisible.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    fake.rows[0]!.chain_key = 'platform'
    const result = await w.verify({ budget: BUDGET })
    assert.equal(result.kind, 'broken')
    assert.equal(broken(result).at.reason, 'checksum')
    assert.deepEqual(broken(result).at.chain, PLATFORM)
  })
})

/**
 * How many times `guard.worm_retry_unattributed` has been recorded, read off the `rejected` counter
 * the shared emit machinery bumps per id, which is the shape `behavior_scope_bypass_audit.spec.ts`
 * already uses for `audit.sink_write_failed`.
 */
function unattributedReported(): number {
  return (
    snapshotIsthmusCounters().rejected.find((r) => r.id === 'guard.worm_retry_unattributed')
      ?.value ?? 0
  )
}

/** A ledger whose INSERT throws the driver error the test names, so the catch arm is reachable. */
class ThrowingLedger extends FakeWormLedger {
  constructor(private readonly onInsert: unknown) {
    super()
  }

  override db(): WormDb {
    const inner = super.db()
    const self = this
    return {
      connection: () => {
        const client = inner.connection('')
        // THE WRAPPER HANDS ITSELF TO THE TRANSACTION CALLBACK AND THE FIRST VERSION HANDED THE
        // INNER CLIENT, which is why all four of this group's tests failed on their first run: the
        // writer does every statement INSIDE `client.transaction(...)`, so a wrapper whose
        // `transaction` called `cb(client)` was bypassed for exactly the statement it exists to
        // intercept, and the insert never threw. A fake that is transparent at the one seam under
        // test is the inert-witness shape, and here it showed up as four reds rather than four
        // greens, which is the direction that gets looked at.
        const wrapper: ReturnType<WormDb['connection']> = {
          async rawQuery(sql: string, bindings?: readonly unknown[]) {
            // THE SEAM IS THE APPEND FUNCTION AND NOT AN `INSERT`, which it was until WRM-11's ledger
            // half landed and which is a second reason this file reads the function NAME from the
            // module rather than matching SQL text: the writer stopped issuing an `INSERT` at all,
            // and a fake still watching for one intercepts nothing while looking like it does.
            if (sql.includes(WORM_APPEND_FUNCTION_NAME)) throw self.onInsert
            return client.rawQuery(sql, bindings)
          },
          transaction: async (cb) => cb(wrapper),
        }
        return wrapper
      },
    }
  }
}

test.group('WRM-11, the ledger reaches its rows through two definer functions', () => {
  test('neither the tail read nor the append is a direct statement against the table', async ({
    assert,
  }) => {
    // The ledger half wave 4 declared and did not land. `AUDIT_APPEND_COVERS` read
    // `['tenant_audit_logs']` and `chainTablesWithOwnWriter()` answered `worm_ledger`, which reached
    // its rows with a direct `SELECT` for the tail and a direct `INSERT` as the RUNTIME role. The
    // assertion is in both directions, because the interesting half is the ABSENCE: a writer that
    // called the functions AND kept an `INSERT` somewhere would pass a presence-only check.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row())
    assert.isTrue(
      fake.statements.some((sql) => sql.includes(WORM_TAIL_FUNCTION_NAME)),
      'the tail was not read through the definer function'
    )
    assert.isTrue(
      fake.statements.some((sql) => sql.includes(WORM_APPEND_FUNCTION_NAME)),
      'the row was not appended through the definer function'
    )
    assert.isFalse(
      fake.statements.some((sql) => /\bINSERT\s+INTO\b/i.test(sql)),
      'the writer still issues a direct INSERT, which the runtime role has no privilege for'
    )
  })

  test('the definer function names carry the configured schema and never a backoffice literal', ({
    assert,
  }) => {
    // The same hazard `backoffice_table.ts` records about the table, applied to the functions: a
    // writer that hardcoded the prefix would call a function that does not exist on every host that
    // renamed its shared schema, and the symptom would be every audit write throwing.
    assert.equal(wormTailFunction(SHARED_SCHEMA), `"${SHARED_SCHEMA}"."${WORM_TAIL_FUNCTION_NAME}"`)
    assert.equal(
      wormAppendFunction(SHARED_SCHEMA),
      `"${SHARED_SCHEMA}"."${WORM_APPEND_FUNCTION_NAME}"`
    )
    assert.notInclude(wormTailFunction(SHARED_SCHEMA), 'backoffice')
  })

  test('the append refuses with 40001 when the chain moved under the caller', async ({
    assert,
  }) => {
    // The arm the two-function shape has and the one-function shape does not, which is the price of
    // the user's decision of 2026-12-02 and the thing that keeps it from being a hole. The fake
    // models the re-read, so this is reachable without a database: a row inserted between the tail
    // read and the append makes the caller's `seq` and `prev_checksum` describe a chain that no
    // longer exists, and writing it would produce a `prev_link` break indistinguishable from
    // tampering for ever.
    const fake = new FakeWormLedger()
    const w = writer(fake)
    await w.append(row({ action: 'first' }))
    // A stale append, assembled by hand because the writer's own lock makes it unreachable: the
    // caller believes the chain is still empty.
    const stale = await import('../../../../src/audit/unpublished/worm_append.js')
    const client = fake.db().connection(SHARED_CONNECTION)
    let code: unknown
    try {
      await client.rawQuery(`SELECT * FROM ${wormAppendFunction(SHARED_SCHEMA)}(?, ?, ?, ?)`, [
        'id',
        'tenant-1',
        'tenant:tenant-1',
        '1',
      ])
    } catch (error) {
      code = (error as { code?: unknown }).code
    }
    assert.equal(code, stale.WORM_CHAIN_MOVED_SQLSTATE)
  })

  test('the install renders all FOUR functions and grants EXECUTE on each, revoking from PUBLIC', ({
    assert,
  }) => {
    // WRM-11's privilege shape for the ledger, as the migration renders it. The REVOKE from PUBLIC is
    // not decoration: PostgreSQL grants `EXECUTE` on a new function to PUBLIC with no GRANT anybody
    // wrote, which the hardening of 2026-09-17 measured as a live bypass in its own right.
    setConfig(CONFIG)
    try {
      const out = renderAuditChainInstall(['app_role'])
      const text = out.join('\n')
      // The loop is over a LIST and the list is what a fourth function has to join, which is
      // why `sol_worm_chains` arriving on 2026-12-03 is one line here rather than a new case:
      // its privilege shape is its siblings', and what differs is only that it takes no
      // argument, which the `\([^)]*\)` in each pattern already admits.
      for (const fn of [
        'sol_audit_append',
        WORM_TAIL_FUNCTION_NAME,
        WORM_CHAINS_FUNCTION_NAME,
        WORM_APPEND_FUNCTION_NAME,
      ]) {
        assert.include(text, `CREATE OR REPLACE FUNCTION "${SHARED_SCHEMA}"."${fn}"`)
        assert.match(
          text,
          new RegExp(`REVOKE ALL ON FUNCTION "${SHARED_SCHEMA}"\\."${fn}"\\([^)]*\\) FROM PUBLIC`)
        )
        assert.match(
          text,
          new RegExp(
            `GRANT EXECUTE ON FUNCTION "${SHARED_SCHEMA}"\\."${fn}"\\([^)]*\\) TO "app_role"`
          )
        )
      }
      // And the table itself: SELECT and nothing else, with every write privilege revoked.
      assert.include(
        text,
        `REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "${SHARED_SCHEMA}"."worm_ledger" FROM "app_role"`
      )
      assert.include(text, `GRANT SELECT ON "${SHARED_SCHEMA}"."worm_ledger" TO "app_role"`)
    } finally {
      __resetConfigForTests()
    }
  })

  test('both members of IMMUTABLE_TABLES have a declared append route now', ({ assert }) => {
    // The declaration that made the gap findable, read in its closed state. The empty answer means
    // "every member has a route" and not "no table needs checking", which is the easiest thing in
    // that module to misread: a THIRD member joining the array makes this red again.
    setConfig(CONFIG)
    try {
      const subject = auditChainInstallSubject()
      assert.deepEqual([...subject.covered].sort(), [...subject.declared].sort())
      assert.lengthOf(subject.ownWriter, 0)
    } finally {
      __resetConfigForTests()
    }
  })
})

test.group('WRM-09, the retry reports the one arm that could regress in silence', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    // The dispatcher is replaced so the emission is observable without a booted app; the counters
    // are bumped before any dispatch, and they are what this group reads.
    __setIsthmusDispatcherForTests(async () => {})
  })
  group.each.teardown(() => {
    __resetIsthmusCounters()
    __setIsthmusDispatcherForTests(undefined)
  })

  test('a 23505 with no constraint is surfaced AND counted', async ({ assert }) => {
    // THIS TEST EXISTS BECAUSE A PLANT SURVIVED. Deleting the emission from the writer's catch left
    // the whole suite at its floor of five, so the one arm of WRM-09's fail posture that can regress
    // without anybody noticing had no witness at all: if a driver upgrade stopped populating
    // `constraint`, every append under contention would stop retrying and start failing, and the
    // block's answer to that is this counter. A control nobody has watched is not a control, and an
    // emission nobody reads is the R4 shape one layer in.
    const w = writer(new ThrowingLedger({ code: '23505' }))
    await assert.rejects(() => w.append(row()), /could not be written/)
    assert.isAbove(
      unattributedReported(),
      0,
      'the unattributed 23505 was surfaced without a report'
    )
  })

  test('a 23505 naming ANOTHER constraint is surfaced and NOT counted', async ({ assert }) => {
    // The boundary in the direction that matters: this one is not the regression, it is an ordinary
    // collision on something else, and counting it would make the metric say nothing.
    const w = writer(new ThrowingLedger({ code: '23505', constraint: 'worm_ledger_pkey' }))
    await assert.rejects(() => w.append(row()), /could not be written/)
    assert.equal(unattributedReported(), 0)
  })

  test('a non-database failure is surfaced and NOT counted', async ({ assert }) => {
    const w = writer(new ThrowingLedger(new Error('socket closed')))
    await assert.rejects(() => w.append(row()), /could not be written/)
    assert.equal(unattributedReported(), 0)
  })

  test('MY constraint colliding is retried rather than surfaced, which is the null arm', async ({
    assert,
  }) => {
    // The append fails in the end, because this fake throws on every attempt, and what the null arm
    // asserts is that it tried the declared number of times rather than giving up on the first: a
    // predicate that surfaced its own collision would have made one attempt.
    const ledger = new ThrowingLedger({
      code: '23505',
      constraint: PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq,
    })
    const w = writer(ledger)
    await assert.rejects(() => w.append(row()), /could not be written/)
    // COUNTED ON THE ALLOCATED FORM, which is one per attempt, and that is a repair EGR-07's
    // transition forced: for one release every append takes TWO advisory locks, the retiring
    // single-key spelling and the allocated two-key one, so a filter on `pg_advisory_xact_lock`
    // counts six and the number this case is about is three. The allocated form is the one that
    // survives the carrier's deletion, so this assertion does not move again.
    assert.lengthOf(
      ledger.statements.filter((sql) => sql.includes('pg_advisory_xact_lock(?, hashtext(?))')),
      3,
      'the collision on its own constraint was not retried'
    )
    assert.equal(unattributedReported(), 0)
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
      activeScope: () => ({ kind: 'unscoped' }),
      acknowledgeUnscopedAuditAppends: true,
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
    const w = writer(fake, () => ({ kind: 'scoped', tenantId: 'other-tenant' }))
    try {
      await w.append(row({ tenantId: 'tenant-1' }))
      assert.fail('expected a scope error')
    } catch (error) {
      assert.instanceOf(error, WormLedgerScopeError)
    }
    assert.lengthOf(fake.rows, 0)
  })
})

/**
 * WRM-07's four situations, the posture over the one of them that has a flag, and the two reports
 * that make a host's choice visible.
 *
 * WHY THE POSTURE TABLE IS A TEST AND NOT A PATH THROUGH `append`. `unscopedAppendRefused` is a pure
 * function of the scope and the acknowledgement, so the eight answers are asserted as a table rather
 * than reached through eight writers over a fake ledger. That matters for the three members that are
 * never refused: `bypass` and `platform` are admitted BY CONSTRUCTION, and a test that only exercised
 * them through `append` would pass equally if they were admitted by accident, because an append that
 * succeeds says nothing about which branch admitted it. The table says the refusal is false for them
 * whatever the flag is, which is the claim.
 */
test.group('WORM ledger, WRM-07 the tenancy-scope seam', (group) => {
  group.each.setup(() => {
    __resetIsthmusCounters()
    __resetWormSeamReportForTests()
  })

  test('the refusal is the `unscoped` member and the flag, and nothing else', ({ assert }) => {
    const scopes: WormWriteScope[] = [
      { kind: 'scoped', tenantId: 'tenant-1' },
      { kind: 'unscoped' },
      { kind: 'bypass', released: 'tenant-1' },
      { kind: 'platform', session: 'session-1' },
    ]
    assert.deepEqual(
      scopes.map((s) => s.kind),
      [...WORM_WRITE_SCOPE_KINDS],
      'the table covers every member of the published vocabulary, in its order'
    )
    assert.deepEqual(
      scopes.map((s) => unscopedAppendRefused(s, false)),
      [false, true, false, false],
      'unacknowledged: only `unscoped` is refused'
    )
    assert.deepEqual(
      scopes.map((s) => unscopedAppendRefused(s, true)),
      [false, false, false, false],
      'acknowledged: nothing is refused'
    )
  })

  test('an unscoped append is refused, counted, and writes no row', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake, () => ({ kind: 'unscoped' }), false)
    try {
      await w.append(row({ tenantId: 'tenant-1' }))
      assert.fail('expected the unscoped refusal')
    } catch (error) {
      assert.instanceOf(error, WormLedgerUnscopedError)
      assert.notInstanceOf(
        error,
        WormLedgerWriteError,
        'the refusal is about the caller, so it is not wrapped as a write failure'
      )
      assert.match(String((error as Error).message), /acknowledgeUnscopedAuditAppends/)
    }
    assert.lengthOf(fake.rows, 0)
    assert.equal(unscopedRefusalsReported(), 1, 'the refusal is attributable rather than silent')
  })

  test('the same append with the flag set is written and not counted', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake, () => ({ kind: 'unscoped' }), true)
    const entry = await w.append(row({ tenantId: 'tenant-1' }))
    assert.equal(entry.seq, '1')
    assert.lengthOf(fake.rows, 1)
    assert.equal(unscopedRefusalsReported(), 0)
  })

  test('a bypass row is never refused, even with the flag unset', async ({ assert }) => {
    // The one append this posture must never eat: `recordScopeBypass` writes exactly when the scope
    // has been dropped, and `02-boundary.md` promises that row is never invisible.
    const fake = new FakeWormLedger()
    const w = writer(fake, () => ({ kind: 'bypass', released: 'tenant-1' }), false)
    const entry = await w.append(row({ tenantId: 'tenant-1' }))
    assert.equal(entry.seq, '1')
    assert.equal(unscopedRefusalsReported(), 0)
  })

  test('a bypass row ABOUT another tenant is admitted with no comparison', async ({ assert }) => {
    // WRM-10's own acceptance: a bypass row about tenant B written from tenant A's scope joins B's
    // chain. A comparison here would refuse exactly that row.
    const fake = new FakeWormLedger()
    const w = writer(fake, () => ({ kind: 'bypass', released: 'tenant-a' }), false)
    const entry = await w.append(row({ tenantId: 'tenant-b' }))
    assert.equal(entry.tenantId, 'tenant-b')
    assert.deepEqual(
      entry.chain,
      { kind: 'tenant', tenantId: 'tenant-b' },
      'the chain is derived from the ROW and never from the write scope, which is what makes the ' +
        'bypass row land in the chain it is about'
    )
  })

  test('a platform row is never refused, even with the flag unset', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake, () => ({ kind: 'platform', session: 'session-1' }), false)
    const entry = await w.append(row({ tenantId: 'tenant-1' }))
    assert.equal(entry.seq, '1')
    assert.equal(unscopedRefusalsReported(), 0)
  })

  test('a scoped append whose tenant matches is written', async ({ assert }) => {
    const fake = new FakeWormLedger()
    const w = writer(fake, () => ({ kind: 'scoped', tenantId: 'tenant-1' }), false)
    const entry = await w.append(row({ tenantId: 'tenant-1' }))
    assert.equal(entry.seq, '1')
  })

  test('the seam report answers `undefined` before any writer is constructed', ({ assert }) => {
    // The three-state answer rather than a boolean: "no writer was built here" is not "the seam is
    // fine", and a doctor line that said the second over the first would publish a measurement
    // nobody made.
    assert.isUndefined(observedWormWriterSeams())
  })

  test('the report names a host seam as not canonical and sol own as canonical', ({ assert }) => {
    const fake = new FakeWormLedger()
    const echo: () => WormWriteScope = () => ({ kind: 'scoped', tenantId: 'tenant-1' })
    writer(fake, echo)
    const afterEcho = observedWormWriterSeams()
    assert.isDefined(afterEcho)
    assert.equal(afterEcho?.total, 1)
    assert.deepEqual(afterEcho?.seams.map(isCanonicalWormSeam), [false])

    writer(fake, solActiveScope)
    const afterBoth = observedWormWriterSeams()
    assert.equal(afterBoth?.total, 2)
    assert.deepEqual(
      afterBoth?.seams.map(isCanonicalWormSeam),
      [false, true],
      'identity and not shape: the echo answers the same union and is still not sol own seam'
    )
  })

  test('a wrapper around the canonical seam is not canonical', ({ assert }) => {
    // The residue WRM-07 admits: a wrapper may return anything, so reporting it as canonical would
    // be the inert-guard answer. `===` is what makes this unforgeable from outside the module.
    const fake = new FakeWormLedger()
    writer(fake, () => solActiveScope())
    assert.deepEqual(observedWormWriterSeams()?.seams.map(isCanonicalWormSeam), [false])
  })

  test('the report counts constructions it did not inspect rather than dropping them', ({
    assert,
  }) => {
    const fake = new FakeWormLedger()
    for (let i = 0; i < 11; i++) writer(fake, () => ({ kind: 'unscoped' }))
    const observed = observedWormWriterSeams()
    assert.equal(observed?.total, 11)
    assert.equal(observed?.seams.length, 8, 'the cap, so a diagnostic cannot leak closures')
    assert.equal(observed?.dropped, 3, 'and what it could not inspect is a number, not a silence')
  })
})
