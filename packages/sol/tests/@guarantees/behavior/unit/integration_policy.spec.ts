import { test } from '@japa/runner'
import {
  DEFAULT_CLUSTER,
  clusterRefusal,
  clusterTargetFrom,
  decideIntegrationExit,
  describeTarget,
  toPgPlaceholders,
  type IntegrationRunFacts,
} from '../../../helpers/integration_policy.js'

/**
 * The integration tier's three decisions, witnessed in the suite that needs NO cluster.
 *
 * WHY THEY ARE HERE AND NOT IN THE TIER THEY BELONG TO. A refusal cannot be witnessed by the run it
 * refuses: the integration runner exits 2 before japa is configured, so the one thing it does that
 * matters most has no spec on that side of the fence. The same split `runner_entries.ts` already has
 * with `runner_logic.ts`, for the same reason, and it is what makes the posture a mechanism rather
 * than a paragraph in a header.
 *
 * The three are the cluster target, the exit fold and the placeholder translation. The last one is
 * not a policy at all on paper and is here because the tier's FIRST RUN found it: sol writes its raw
 * statements for Lucid, which takes `?`, and a `pg.Client` answered `42601` on the writer's own tail
 * read. A unit fake never looks at the SQL, so the shape of what sol SENDS is something only this
 * tier can be wrong about, which is the same class as w3's `42804`.
 */

const FACTS: IntegrationRunFacts = {
  sawProcessError: false,
  runnerEnded: true,
  total: 4,
  failed: 0,
  skipped: 0,
  currentExitCode: 0,
  globs: ['tests/@integration/fault_injection/**/*.spec.ts'],
  cwd: 'C:/LASAGNA/packages/sol',
}

test.group('the integration tier: the cluster it looks for', () => {
  test('an empty environment resolves the throwaway cluster, not 5432', ({ assert }) => {
    // 5432 is the developer's own service and this repository does not know its credential, which is
    // why the default is the trust-auth cluster every engine probe in `_evidence/` was run against.
    // A default of 5432 would mean a test suite asking a person for a password.
    assert.deepEqual(clusterTargetFrom({}), DEFAULT_CLUSTER)
    assert.equal(DEFAULT_CLUSTER.port, 55497)
  })

  test('each libpq variable overrides its own field and nothing else', ({ assert }) => {
    assert.deepEqual(clusterTargetFrom({ PGPORT: '6000' }), { ...DEFAULT_CLUSTER, port: 6000 })
    assert.deepEqual(clusterTargetFrom({ PGHOST: 'db.internal' }), {
      ...DEFAULT_CLUSTER,
      host: 'db.internal',
    })
    assert.deepEqual(clusterTargetFrom({ PGUSER: 'ci' }), { ...DEFAULT_CLUSTER, user: 'ci' })
    assert.deepEqual(clusterTargetFrom({ PGDATABASE: 'template1' }), {
      ...DEFAULT_CLUSTER,
      database: 'template1',
    })
  })

  test('an EMPTY variable is treated as absent rather than as a hostname of zero length', ({
    assert,
  }) => {
    // `PGHOST=` is what a shell leaves behind when a variable is set from an unset one, and a client
    // asked to connect to the empty host fails in a way that reads like the server being down.
    assert.deepEqual(clusterTargetFrom({ PGHOST: '', PGPORT: '', PGUSER: '' }), DEFAULT_CLUSTER)
  })

  test('a PGPORT that is not a port REFUSES instead of falling back', ({ assert }) => {
    // The one input whose wrong value is indistinguishable from the right one afterwards: both a
    // typo and the default end in a connection failure, and only one of them is what was asked for.
    for (const bad of ['notaport', '0', '-1', '70000', '5432.5']) {
      const answer = clusterTargetFrom({ PGPORT: bad })
      assert.isString(answer, `PGPORT=${bad} should refuse`)
      assert.include(String(answer), 'not a TCP port')
    }
  })

  test('the refusal names the target it tried and the two commands that create one', ({
    assert,
  }) => {
    const text = clusterRefusal(DEFAULT_CLUSTER, 'connect ECONNREFUSED')
    assert.include(text, describeTarget(DEFAULT_CLUSTER))
    assert.include(text, 'connect ECONNREFUSED')
    assert.include(text, 'initdb.exe')
    assert.include(text, 'pg_ctl.exe')
    // It says what it does to the server it reaches, because the harness drops databases and roles.
    assert.include(text, 'DROPS databases and roles')
  })
})

test.group('the integration tier: the exit fold', () => {
  test('a clean run keeps japa own code', ({ assert }) => {
    assert.deepEqual(decideIntegrationExit(FACTS), { code: 0 })
    assert.deepEqual(decideIntegrationExit({ ...FACTS, failed: 2, currentExitCode: 1 }), {
      code: 1,
    })
  })

  test('a process-level error is a failure and is NOT excused as a teardown race', ({ assert }) => {
    // `runner_logic.ts` describes this fold as downgrading a lingering exit 1 to 0 on a clean pass,
    // which is the frozen runner's behaviour and is declined here: a fold that turns a non-zero code
    // into a pass whenever it cannot name a failure cannot tell a teardown race from a channel the
    // harness does not know about, and the one it would hide is the one worth having.
    const out = decideIntegrationExit({ ...FACTS, sawProcessError: true, currentExitCode: 0 })
    assert.equal(out.code, 1)
    assert.include(String(out.reason), 'NOT excused')
  })

  test('a run that matched no spec is a failure, naming the globs and the directory', ({
    assert,
  }) => {
    const out = decideIntegrationExit({ ...FACTS, total: 0 })
    assert.equal(out.code, 1)
    assert.include(String(out.reason), 'fault_injection')
    assert.include(String(out.reason), FACTS.cwd)
  })

  test('and ANY skipped test fails the run, which is the tier-wide requireNoSkips', ({
    assert,
  }) => {
    // The property `fault_infra.ts` and `real_pg.ts` both attribute to this runner and neither can
    // provide: their own gates are per site and only cover sites that call them, so a spec gating
    // itself with japa's `.skip` is invisible to both. This needs no per-spec wiring and no env var.
    const out = decideIntegrationExit({ ...FACTS, skipped: 1, currentExitCode: 0 })
    assert.equal(out.code, 1)
    assert.include(String(out.reason), '1 test(s) SKIPPED')
  })
})

test.group('the integration tier: Lucid placeholders against pg', () => {
  test('no binding means no translation at all, which is every rendered statement', ({
    assert,
  }) => {
    // The renderers return finished DDL, full of `$sol_audit_append$` dollar bodies and `?` in no
    // position at all. Translating that text would be the one way to break it.
    const ddl =
      'CREATE FUNCTION f() RETURNS void AS $body$ BEGIN RAISE; END $body$ LANGUAGE plpgsql'
    assert.equal(toPgPlaceholders(ddl, 0), ddl)
  })

  test('Lucid `?` becomes $1, $2 in order', ({ assert }) => {
    assert.equal(
      toPgPlaceholders('SELECT seq, checksum FROM f(?)', 1),
      'SELECT seq, checksum FROM f($1)'
    )
    assert.equal(
      toPgPlaceholders('SELECT * FROM f(?, ?, ?::jsonb)', 3),
      'SELECT * FROM f($1, $2, $3::jsonb)'
    )
  })

  test('a statement already written for pg passes through untouched', ({ assert }) => {
    // The tier's second run forced this branch: the first version refused every spec in the tier,
    // which is the refusal working on the wrong subject.
    const sql = 'SELECT has_table_privilege($1, $2, $3)'
    assert.equal(toPgPlaceholders(sql, 3), sql)
  })

  test('a `?` INSIDE a quoted literal is not a placeholder, and the count says so', ({
    assert,
  }) => {
    // The whole reason this is a function with a refusal rather than a `replace`. The literal below
    // carries one `?` and the statement carries one real placeholder, so a naive translator would
    // produce a valid query asking a different question.
    assert.equal(
      toPgPlaceholders(`INSERT INTO t (q, v) VALUES ('what?', ?)`, 1),
      `INSERT INTO t (q, v) VALUES ('what?', $1)`
    )
    assert.throws(
      () => toPgPlaceholders(`SELECT * FROM t WHERE q = 'what?'`, 1),
      /refuses rather than sending/
    )
  })

  test('a doubled quote inside a literal does not end it', ({ assert }) => {
    assert.equal(
      toPgPlaceholders(`SELECT * FROM t WHERE q = 'it''s ? here' AND v = ?`, 1),
      `SELECT * FROM t WHERE q = 'it''s ? here' AND v = $1`
    )
  })

  test('a count mismatch refuses and names BOTH numbers', ({ assert }) => {
    assert.throws(() => toPgPlaceholders('SELECT * FROM f(?)', 2), /2 binding\(s\) and found 1/)
  })

  test('and the two dialects mixed in one statement refuse rather than renumber', ({ assert }) => {
    // THE ARM IS NARROWER THAN THE FIRST VERSION OF THIS CASE ASSUMED, which the suite said rather
    // than a reading. Written `f(?, $2)` with two bindings it throws the COUNT message, because one
    // `?` against two bindings is caught first, and the mixing arm was unreachable from that input.
    // It needs the counts to AGREE and a `$n` to be present anyway, which is the only state in which
    // the translated numbering could collide with a number already written.
    assert.throws(
      () => toPgPlaceholders('SELECT * FROM f(?) UNION SELECT * FROM g($1)', 1),
      /Mixing the two dialects/
    )
  })
})
