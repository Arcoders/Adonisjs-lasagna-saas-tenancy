import { test } from '@japa/runner'
import {
  SEEDED_DESIGNATION_REASON,
  seedDesignatedRoleSql,
  servingConnectionNames,
  sessionUserOf,
} from '../../../../src/isolation/designated_roles.js'
import {
  designateRoleSql,
  liveDesignatedRolesSql,
  withdrawRoleSql,
} from '../../../../src/isolation/unpublished/designated_role_writes.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * ISO-13's designated set: the clause that binds a cross-tenant read to a CONNECTION and not to a
 * secret alone.
 *
 * WHY IT EXISTS, which is the correction the decision of 2026-09-18 made.
 * `DECISION-2026-09-18-mint-and-read.md` set out to move the session MINT to a third role held only
 * in designated processes, and measured that this does nothing: the same secret presented on the
 * serving connection still reads every tenant [F1-C2], and the construct refuses the mint in the very
 * process decision 8 requires it in. So the clause moved to the READ. A platform claim is admitted
 * only when `session_user` names a live row of `sol_platform_designated_roles`, and that clause is
 * carried by all three functions a claim reaches, not by the read alone.
 *
 * `session_user` AND NOT `current_user`, which is the whole reason this is checkable at all. Inside a
 * definer function `current_user` is the OWNER [F1-D0], `SET SESSION AUTHORIZATION` is refused to a
 * non-superuser [F1-D2], and `SET ROLE` moves `current_user` while leaving `session_user` untouched,
 * so a member who reaches the mint is still refused the read [F1-D3, F1-D3c].
 *
 * THE SEEDING ASKS THE ENGINE AND DOES NOT READ A NAME, and that is this file's main subject. A first
 * version of the invariant seeded "the role the configuration names for the application", and its
 * closing round refuted that in one run: an application authenticating through a connection string, a
 * `PGUSER`, a pooler that rewrites the server-side user, or simply a second credential for its jobs,
 * is seeded with a name that matches no backend, boots clean, serves tenants normally, and refuses
 * every cross-tenant read at its first sweep [F6-N1, F6-N2, F6-N3]. Seeded from the OBSERVED
 * `session_user` the upgrade is the no-op it was claimed to be [F6-N4].
 *
 * WHAT THE SEEDED POSTURE IS WORTH IS NOTHING, AND IT SAYS SO. It designates the connection the
 * request path already holds, so on a host that has not narrowed its processes the clause admits
 * exactly what it would have admitted without it. That is ISO-13's eighth weak place, and HLT-04
 * reports which of the two postures a host is in, because from outside the database they are
 * indistinguishable and the seeded one is the weaker.
 */

const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_schema',
  backofficeConnectionName: 'backoffice_conn',
  backofficeSchemaName: 'bo_schema',
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

/** A connection that answers `SELECT session_user` with whatever the backend was told to say. */
const backendAnswering = (rows: unknown) => ({
  asked: [] as string[],
  async rawQuery(sql: string) {
    this.asked.push(sql)
    return rows
  },
})

test.group('ISO-13 the designated set is seeded from what the engine answers', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(CONFIG)
    return () => __resetConfigForTests()
  })

  test('it ASKS session_user rather than reading a configured name', ({ assert }) => {
    // The statement is the mechanism. A seeding that read `config.isolation.role`, or any other name
    // the host wrote down, would agree with the configuration and disagree with the backend, which is
    // the failure [F6-N1] measured: clean boot, normal serving, and every sweep refused.
    const connection = backendAnswering({ rows: [{ role_name: 'app_runtime' }] })
    return sessionUserOf(connection).then((name) => {
      assert.equal(name, 'app_runtime')
      assert.lengthOf(connection.asked, 1)
      assert.include(connection.asked[0]!, 'session_user')
      assert.notInclude(connection.asked[0]!, 'current_user')
    })
  })

  test('it reads a bare array as well as a rows envelope, because Lucid returns both', async ({
    assert,
  }) => {
    // Not a convenience: the two shapes come back from different drivers and a reader that handled one
    // would answer `undefined` on the other, which this module turns into "no role observed" and the
    // migration turns into a host with an EMPTY designated set. An empty set refuses every
    // cross-tenant read on every host [F2-U1], which is a posture nobody chose.
    assert.equal(await sessionUserOf(backendAnswering([{ role_name: 'from_array' }])), 'from_array')
    assert.equal(
      await sessionUserOf(backendAnswering({ rows: [{ role_name: 'from_envelope' }] })),
      'from_envelope'
    )
  })

  test('a blank or absent answer is undefined and not an empty role name', async ({ assert }) => {
    // The distinction this bundle is named after. An empty string designated as a role name would be a
    // live row matching no backend, so the set would look narrowed while admitting nobody, and the
    // refusal an operator met would name a role that is not a role.
    assert.isUndefined(await sessionUserOf(backendAnswering({ rows: [] })))
    assert.isUndefined(await sessionUserOf(backendAnswering({ rows: [{ role_name: '   ' }] })))
    assert.isUndefined(await sessionUserOf(backendAnswering({ rows: [{ role_name: 42 }] })))
    assert.isUndefined(await sessionUserOf(backendAnswering(undefined)))
  })

  test('the serving connections are the two the application serves with, de-duplicated', ({
    assert,
  }) => {
    // Two and not every name in the host's database config, which is a bound rather than an oversight.
    // The provisioning connection is deliberately absent: ISO-15 refuses a serving boot that carries
    // one, and designating it would put the owner's credential into the set that admits cross-tenant
    // reads.
    assert.deepEqual([...servingConnectionNames()], ['central_conn', 'backoffice_conn'])
  })

  test('a host whose shared plane is the central connection seeds ONE name', ({ assert }) => {
    // The default topology. Two rows naming one connection would ask the same backend twice and write
    // one row anyway through the conflict clause, so this is about the question asked and not the row
    // written.
    setConfig({
      ...CONFIG,
      backofficeConnectionName: 'central_conn',
    } as unknown as MultitenancyConfig)
    assert.deepEqual([...servingConnectionNames()], ['central_conn'])
  })
})

test.group(
  'ISO-13 the seeding statement is idempotent and never reverses a withdrawal',
  (group) => {
    group.each.setup(() => {
      __resetConfigForTests()
      setConfig(CONFIG)
      return () => __resetConfigForTests()
    })

    test('it targets the partial index over the LIVE rows, so a re-run adds nothing', ({
      assert,
    }) => {
      // `ON CONFLICT (role_name) WHERE withdrawn_at IS NULL DO NOTHING`, against the same partial unique
      // index the renderer creates. The predicate is what makes it match the index at all: without it
      // PostgreSQL cannot infer the arbiter and the statement fails, which would make the migration
      // unrunnable on its second run.
      const sql = seedDesignatedRoleSql('central_schema')
      assert.include(sql, '"central_schema"."sol_platform_designated_roles"')
      assert.include(sql, 'ON CONFLICT (role_name) WHERE withdrawn_at IS NULL DO NOTHING')
    })

    test('DO NOTHING and never an upsert, because a withdrawal is the operator decision', ({
      assert,
    }) => {
      // The one behaviour a blanket upsert would get wrong. A role an operator has WITHDRAWN has a row
      // with `withdrawn_at` set, which the partial index excludes, so an upsert would insert a fresh live
      // row and silently re-designate it on the next migration run. A migration is not the place to
      // reverse an operator's decision.
      const sql = seedDesignatedRoleSql('central_schema')
      assert.notInclude(sql, 'DO UPDATE')
      assert.notInclude(sql, 'withdrawn_at = NULL')
    })

    test('the schema is quoted and a quote inside it is escaped', ({ assert }) => {
      // The schema name is the host's, so it reaches this statement as data and leaves it as an
      // identifier. Doubling an embedded quote is what keeps that true, and it is the same reason every
      // name in the renderer's own output is quoted.
      assert.include(seedDesignatedRoleSql('we"ird'), '"we""ird"')
    })

    test('the role name and the reason are BOUND, never interpolated', ({ assert }) => {
      // The role name comes from the engine's own answer, which is not a reason to interpolate it: the
      // answer is a string a pooler or a connection string chose, and the only thing that makes it safe
      // is that it never becomes SQL text.
      const sql = seedDesignatedRoleSql('central_schema')
      assert.include(sql, 'VALUES (?, ?)')
    })

    test('the recorded reason says the role was OBSERVED and that this is the weaker posture', ({
      assert,
    }) => {
      // A sentence an operator reads in the set rather than a blank, and the distinction HLT-04 reports:
      // a reader of the set must be able to tell sol's seeding from a narrowing somebody performed on
      // purpose, because the two look identical from outside and one of them is worth nothing.
      assert.include(SEEDED_DESIGNATION_REASON, 'session_user')
      assert.include(SEEDED_DESIGNATION_REASON, 'weaker')
      assert.include(SEEDED_DESIGNATION_REASON, 'narrow it')
    })
  }
)

test.group("ISO-13 an operator's designation and its withdrawal", () => {
  /**
   * THESE THREE HAD NO WITNESS UNTIL THE CAMPAIGN SAID SO, which is why this group exists and is
   * worth the sentence. The statements moved to `unpublished/designated_role_writes.ts` when ABI-08
   * refused them as published API, and the move left them unspecced: the group above covers the
   * SEEDING, which is a different function in a different module, so M19 and M20 of the ISO-13
   * campaign both came back ALIVE. A spec that covers the sibling of the thing under test is the
   * shape a mutant campaign exists to find.
   */

  test('the designation is DO NOTHING, so it never reverses a withdrawal', ({ assert }) => {
    // The one behaviour a blanket upsert gets wrong, and it is about authority rather than rows. A
    // withdrawal is an operator's decision recorded as a row; the partial index excludes it, so an
    // upsert run by the next migration inserts a fresh LIVE row and re-designates a role somebody
    // deliberately removed from the set that admits cross-tenant reads.
    const sql = designateRoleSql('central_schema')
    assert.include(sql, 'ON CONFLICT (role_name) WHERE withdrawn_at IS NULL DO NOTHING')
    assert.notInclude(sql, 'DO UPDATE')
    // RETURNING, because the command distinguishes "written" from "already designated" by whether a
    // row came back, and both are exit code 0 with different messages.
    assert.include(sql, 'RETURNING role_name')
  })

  test('the withdrawal is an UPDATE and never a DELETE', ({ assert }) => {
    // ISO-13 makes the relation append-only and the engine enforces it with a trigger refusing a
    // DELETE or a TRUNCATE to the owner included, so a deletion fails loudly against a real engine.
    // What this asserts is that nothing in the package tries: a DELETE makes a withdrawal
    // indistinguishable from a designation that never happened, and "who designated this role, who
    // withdrew it and when" is the whole reason the relation keeps history [F6-R1, F6-R2, F6-R3].
    const sql = withdrawRoleSql('central_schema')
    assert.match(sql, /^UPDATE /)
    assert.notInclude(sql, 'DELETE')
    assert.include(sql, 'withdrawn_at = clock_timestamp()')
    assert.include(sql, 'withdrawn_by = session_user')
  })

  test('the withdrawal only touches a LIVE row, which makes it idempotent', ({ assert }) => {
    // Withdrawing an already withdrawn role updates nothing and returns nothing, which the command
    // reports as the state it is rather than as an error: the postcondition the operator wanted, that
    // this role cannot be swept from, already holds.
    assert.include(
      withdrawRoleSql('central_schema'),
      'WHERE role_name = ? AND withdrawn_at IS NULL'
    )
  })

  test('the listing reads live rows only, and in a stable order', ({ assert }) => {
    // A withdrawn row is history and not a designation, so a listing that showed it would tell an
    // operator their host is narrowed to a role that cannot sweep. The order is so that two runs of
    // the command are comparable.
    const sql = liveDesignatedRolesSql('central_schema')
    assert.include(sql, 'WHERE withdrawn_at IS NULL')
    assert.include(sql, 'ORDER BY role_name')
    assert.include(sql, 'designated_at')
    assert.include(sql, 'designated_by')
  })

  test('all three name the same relation in the same schema, quoted', ({ assert }) => {
    // Written once in the module and read by all three, so they cannot disagree about which schema or
    // which relation they mean. ISO-10's rule reaches here the way it reaches the renderer: the
    // central schema is a name the host owns, so it arrives as an argument rather than as a literal.
    for (const sql of [
      designateRoleSql('we"ird'),
      withdrawRoleSql('we"ird'),
      liveDesignatedRolesSql('we"ird'),
    ]) {
      assert.include(sql, '"we""ird"."sol_platform_designated_roles"')
    }
  })

  test('the role name is BOUND in every statement that takes one', ({ assert }) => {
    // The name came back from the engine's own answer, which is not a reason to interpolate it: the
    // answer is a string a pooler or a connection string chose, and what makes it safe is that it
    // never becomes SQL text.
    assert.include(designateRoleSql('central_schema'), 'VALUES (?, ?)')
    assert.include(withdrawRoleSql('central_schema'), 'role_name = ?')
  })
})
