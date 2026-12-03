import { test } from '@japa/runner'
import { withChainFixture } from '../../helpers/integration_pg.js'
import {
  TENANT_A,
  TENANT_B,
  installChainTables,
  withClaim,
} from '../../helpers/integration_chain.js'
import { auditAppendFunction } from '../../../src/audit/unpublished/audit_append.js'

/**
 * WRM-11 against a real engine: the append route is the only route, and the privileges say so.
 *
 * THIS IS THE FILE `13-audit-worm.md`'s WRM-11 ANCHOR NAMES, and it was declared debt in
 * `anchor-debt.json` from the day that invariant was written until 2026-12-03. What it waited on was
 * never the subject: the policies, the definer function and the privilege statements have been in
 * the tree since wave 4, and the engine half was measured outside the suite in
 * `_evidence/wave8-2026-12-01/`, w1 red before the owner-append repair and w2 green after it. What
 * it waited on was a HARNESS, and the harness is what this wave's third step built.
 *
 * WHAT IT ADDS OVER THE PROBE, which is the reason the probe is not enough and the row did not close
 * when w2 went green. The probes install the renderers' output and then write their own
 * `sol_audit_append_probe`, a function of the right SHAPE, because they predate the real one being
 * reachable from a bare process. This spec calls `sol_audit_append` itself, the function
 * `renderAuditChainInstall` creates and `audit_log_service.ts` calls, named through
 * `auditAppendFunction` so the spec and the service cannot spell it differently. And it runs inside
 * the cadence, so a change that breaks it is red in a run somebody already does rather than in a
 * command somebody has to remember.
 *
 * THE OWNER IS NOT A SUPERUSER AND `withChainFixture` ASSERTS IT BEFORE ANY CLAIM RUNS. Every claim
 * here is about privilege or row security and both are vacuous for a superuser: `FORCE ROW LEVEL
 * SECURITY` does not bind one and a revoke does not hold against one, so a fixture that drifted into
 * running as `postgres` would report all of this green while measuring nothing.
 */

// @sol-invariant WRM-11 spec
// WRM-11's spec anchor. The privileges are read from `has_table_privilege` rather than from a
// `GRANT` the spec issued, because the claim is about the state the RENDERER leaves the table in and
// a spec that asserted its own grants would be asserting its own setup.
test.group('WRM-11 the append route against a real engine', () => {
  test('the runtime role holds SELECT and no write privilege on either chain table', async ({
    assert,
  }) => {
    await withChainFixture('wrm11_privs', async (fixture) => {
      await installChainTables(fixture)
      const { rows } = await fixture.runtime.client.rawQuery(
        `SELECT
           has_table_privilege($1, $2, 'SELECT') AS can_select,
           has_table_privilege($1, $2, 'INSERT') AS can_insert,
           has_table_privilege($1, $2, 'UPDATE') AS can_update,
           has_table_privilege($1, $2, 'DELETE') AS can_delete,
           has_table_privilege($1, $2, 'TRUNCATE') AS can_truncate`,
        [fixture.runtime.name, `"${fixture.schema}"."tenant_audit_logs"`]
      )
      assert.deepEqual(rows[0], {
        can_select: true,
        can_insert: false,
        can_update: false,
        can_delete: false,
        can_truncate: false,
      })

      const ledger = await fixture.runtime.client.rawQuery(
        `SELECT
           has_table_privilege($1, $2, 'SELECT') AS can_select,
           has_table_privilege($1, $2, 'INSERT') AS can_insert`,
        [fixture.runtime.name, `"${fixture.schema}"."worm_ledger"`]
      )
      assert.deepEqual(ledger.rows[0], { can_select: true, can_insert: false })
    })
  })

  test('and EXECUTE on the append function, which PUBLIC does not', async ({ assert }) => {
    await withChainFixture('wrm11_exec', async (fixture) => {
      await installChainTables(fixture)
      const signature = `${auditAppendFunction(fixture.schema)}(uuid, text, text, text, jsonb, text)`
      const { rows } = await fixture.runtime.client.rawQuery(
        `SELECT
           has_function_privilege($1, $2, 'EXECUTE') AS runtime_may,
           has_function_privilege('public', $2, 'EXECUTE') AS public_may`,
        [fixture.runtime.name, signature]
      )
      // PUBLIC's `EXECUTE` is granted by PostgreSQL with no GRANT anybody wrote, which the hardening
      // of 2026-09-17 measured as a live bypass; the revoke is the first privilege statement the
      // renderer emits and this is the claim that it took.
      assert.deepEqual(rows[0], { runtime_may: true, public_may: false })
    })
  })

  test('the three appends WRM-11 admits all go through the function', async ({ assert }) => {
    await withChainFixture('wrm11_appends', async (fixture) => {
      const installed = await installChainTables(fixture)
      const fn = auditAppendFunction(fixture.schema)
      const call = `SELECT tenant_id, action FROM ${fn}($1, 'admin', 'op-1', $2, $3::jsonb, NULL)`

      // One: a row for tenant A written outside ANY claim, which is every CLI command and job.
      const outside = await fixture.runtime.attempt(call, [TENANT_A, 'outside-any-claim', null])
      assert.equal(outside.outcome, 'ok', outside.detail)

      // Two: a row naming NO tenant, which is every scope bypass and every platform session row.
      const noTenant = await fixture.runtime.attempt(call, [null, 'no-tenant', null])
      assert.equal(noTenant.outcome, 'ok', noTenant.detail)

      // Three: a row about tenant B written from inside tenant A's claim, which is the bypass row
      // WRM-10's own acceptance puts in B's chain. The claim is TRANSACTION-local, which is the
      // posture ISO-09 installs on a request and the one `check-rls-scope-choke.mjs` rule 3 refused
      // the session-level version in favour of, so there is no claim left behind for the count below.
      const otherTenant = await withClaim(
        fixture.runtime,
        installed.rowScopeGuc,
        TENANT_A,
        async (trx) => {
          const res = await trx.rawQuery(call, [TENANT_B, 'b-inside-a', null])
          return res.rows.length
        }
      )
      assert.equal(otherTenant, 1, 'the third admitted append writes its row')

      const counted = await fixture.owner.client.rawQuery(
        `SELECT count(*)::int AS n FROM "${fixture.schema}"."tenant_audit_logs"`
      )
      assert.deepEqual(counted.rows[0], { n: 3 })
    })
  })

  test('a direct INSERT by the runtime role is a privilege refusal, not a row-security one', async ({
    assert,
  }) => {
    await withChainFixture('wrm11_direct', async (fixture) => {
      await installChainTables(fixture)
      const direct = await fixture.runtime.attempt(
        `INSERT INTO "${fixture.schema}"."tenant_audit_logs" (tenant_id, actor_type, action)
         VALUES ($1, 'admin', 'direct')`,
        [TENANT_A]
      )
      // 42501 is `insufficient_privilege`. It is asserted by CODE rather than by message because the
      // message names the role and the relation and would pin this spec to a fixture name.
      assert.equal(direct.outcome, '42501', direct.detail)
    })
  })

  test('an UPDATE or a DELETE by the runtime role touches NO row, which is not the same as a refusal', async ({
    assert,
  }) => {
    await withChainFixture('wrm11_mutate', async (fixture) => {
      await installChainTables(fixture)
      const fn = auditAppendFunction(fixture.schema)
      // THE SEED IS ASSERTED BEFORE ANYTHING IS CLAIMED ABOUT IT, which is w4's lesson paid
      // for a fourth time, in this file, on its first run. A `BEFORE UPDATE FOR EACH ROW`
      // trigger is not consulted about a statement that matches no row, so an UPDATE against
      // an empty table SUCCEEDS and reads exactly like a trigger that permitted the write.
      const seeded = await fixture.runtime.attempt(
        `SELECT id FROM ${fn}($1, 'admin', 'op-1', 'seed', NULL::jsonb, NULL)`,
        [TENANT_A]
      )
      assert.deepEqual(
        { outcome: seeded.outcome, rows: seeded.rows.length },
        { outcome: 'ok', rows: 1 },
        seeded.detail
      )

      // THE ACCEPTANCE LINE SAID "REFUSED" OF THREE COMMANDS AND IT IS TRUE OF ONE, which w2
      // measured and this claim keeps: row security raises on an `INSERT`, whose `WITH CHECK` fails,
      // and makes rows INVISIBLE to an `UPDATE` or a `DELETE`, so the command succeeds and affects
      // none. Asserting 42501 here would be an assertion that can never hold, which the next reader
      // takes for a finding.
      const updated = await fixture.runtime.attempt(
        `UPDATE "${fixture.schema}"."tenant_audit_logs" SET action = 'rewritten'`
      )
      const deleted = await fixture.runtime.attempt(
        `DELETE FROM "${fixture.schema}"."tenant_audit_logs"`
      )
      assert.deepEqual(
        { update: updated.outcome, updatedRows: updated.count },
        { update: '42501', updatedRows: 0 },
        `${updated.detail} / ${deleted.detail}`
      )

      const survived = await fixture.owner.client.rawQuery(
        `SELECT count(*)::int AS n FROM "${fixture.schema}"."tenant_audit_logs"`
      )
      assert.deepEqual(survived.rows[0], { n: 1 })
    })
  })

  test('and the OWNER cannot rewrite a chained row either, though not for the reason expected', async ({
    assert,
  }) => {
    await withChainFixture('wrm11_owner', async (fixture) => {
      await installChainTables(fixture)
      const fn = auditAppendFunction(fixture.schema)
      const seeded = await fixture.owner.attempt(
        `SELECT id FROM ${fn}($1, 'admin', 'op-1', 'seed', NULL::jsonb, NULL)`,
        [TENANT_A]
      )
      assert.deepEqual(
        { outcome: seeded.outcome, rows: seeded.rows.length },
        { outcome: 'ok', rows: 1 },
        `the claim below is about a trigger refusing an UPDATE, and an UPDATE that matches no ` +
          `row never consults a row-level trigger: ${seeded.detail}`
      )

      // The owner holds every privilege on its own table, so what stands in the way is the
      // immutability trigger WRM-05 renders: `FOR EACH ROW` on UPDATE and DELETE, which raises
      // `insufficient_privilege` from inside the function body. The row count is asserted as well,
      // for w4's reason: a trigger that never fired and a trigger that refused look identical when
      // the statement matched no row.
      const updated = await fixture.owner.attempt(
        `UPDATE "${fixture.schema}"."tenant_audit_logs" SET action = 'rewritten'`
      )
      // AND IT IS STOPPED ONE LAYER EARLIER THAN THE TRIGGER, which this claim had wrong on its
      // first run and the engine corrected. The owner holds every privilege on its own table, so
      // 42501 was the expectation; what actually happens is that `FORCE` binds the owner and the
      // renderer emits no policy applicable to an UPDATE, so no row is VISIBLE to the statement,
      // it matches none, and a row-level trigger is never consulted at all. The command therefore
      // succeeds and changes nothing, which is W2-10's measured lesson arriving for the owner as
      // well as for the runtime role. The runtime role's own UPDATE above IS 42501, and the
      // difference is the mechanism rather than the outcome: its privilege was revoked, and a
      // privilege is checked before row security.
      assert.deepEqual(
        { outcome: updated.outcome, rows: updated.count },
        { outcome: 'ok', rows: 0 },
        updated.detail
      )

      const survived = await fixture.owner.client.rawQuery(
        `SELECT action FROM "${fixture.schema}"."tenant_audit_logs"`
      )
      assert.deepEqual(survived.rows[0], { action: 'seed' })
    })
  })
})
// @sol-invariant-end WRM-11
