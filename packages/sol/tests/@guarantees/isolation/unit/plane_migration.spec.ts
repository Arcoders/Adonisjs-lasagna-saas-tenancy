import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  PLANE_POLICY_NAMES,
  dropRelationPolicies,
  renderPlatformFunctionGrants,
  renderPlatformPlaneObjects,
  renderPoliciesFor,
} from '../../../../src/isolation/plane_migration.js'
import { IMMUTABLE_TABLES } from '../../../../src/audit/immutable_tables.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import { FixtureInvoice } from '../../../fixtures/models/declared_models.js'
import type { SharedPlaneRelation } from '../../../../src/isolation/shared_plane_relation.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * ISO-13's renderer: what statements a shared-plane relation's migration emits, and what they say.
 *
 * WHY THE RENDERER IS SPECCED AT ALL, when the thing it produces is SQL nothing here executes. Two
 * reasons, and the first is the invariant's own instruction. ISO-13's guard field asks that the
 * fault-injection spec "installs the functions and policies from the renderer's output rather than
 * from hand-written SQL, since a mutant of the renderer can only turn red a spec that installs what
 * the renderer emits". That makes this module the single source the engine tier will be driven from,
 * and a renderer nothing checks is then a renderer whose defects the engine tier reproduces faithfully
 * and reports as correct. The second reason is cheaper and was paid for on 2026-11-03: a divergence
 * between this output and SCP-05's ledger stub left every platform read dead on a default host, and
 * nothing in this tree could see it because the two spellings live in two files of different kinds.
 *
 * WHAT THIS FILE CANNOT WITNESS, said plainly. Every claim ISO-13 makes about PostgreSQL's BEHAVIOUR
 * is out of reach here: that the wrapped call is planned as an `InitPlan` [P1], that `FORCE` binds a
 * non-superuser owner [O0b], that a temporary table shadowing the ledger forges nothing under a pinned
 * path [N19]. Those are `platform_read_engine.spec.ts` in the fault-injection tier, which this tree
 * does not have and this package's debt records. What is witnessable is the TEXT, and the text is
 * where a mutant of this module lands.
 */

/** A per-tenant declaration, which is the arm the renderer branches on most. */
const perTenant = (
  overrides: Partial<Extract<SharedPlaneRelation, { scope: 'per-tenant' }>> = {}
): SharedPlaneRelation => ({
  scope: 'per-tenant',
  relation: 'invoices',
  tenantColumn: 'tenant_id',
  tenantNull: 'not-null',
  platformRead: { grant: 'shared-plane:read' },
  model: 'Invoice',
  ...overrides,
})

const BO = 'bo_schema'
const CENTRAL = 'central_schema'

/** The two schema names the model-driven entries read from the configuration. */
const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: CENTRAL,
  backofficeConnectionName: 'backoffice_conn',
  backofficeSchemaName: BO,
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

/** One statement of `out` matching `re`, or `undefined`, with whitespace flattened for reading. */
const find = (out: readonly string[], re: RegExp): string | undefined =>
  out.map((s) => s.replace(/\s+/g, ' ').trim()).find((s) => re.test(s))

const all = (out: readonly string[], re: RegExp): string[] =>
  out.map((s) => s.replace(/\s+/g, ' ').trim()).filter((s) => re.test(s))

test.group('isolation: ISO-13 renders the shared plane behind its policies', () => {
  test('a per-tenant relation gets row security enabled AND forced, which are two statements', ({
    assert,
  }) => {
    // FORCE is the one that binds the table's OWNER, which is what makes a view that owner owns read
    // zero rows with no claim [N23] and what ISO-15's boot read exists to keep true: the same view
    // owned by a superuser reads every tenant [M12]. ENABLE alone leaves the owner reading everything,
    // so a renderer that emitted one of the two would look right and protect nobody who runs
    // migrations.
    const out = renderPoliciesFor(perTenant(), BO, CENTRAL)
    assert.isDefined(find(out, /^ALTER TABLE "bo_schema"\."invoices" ENABLE ROW LEVEL SECURITY$/))
    assert.isDefined(find(out, /^ALTER TABLE "bo_schema"\."invoices" FORCE ROW LEVEL SECURITY$/))
  })

  test('the platform read policy is FOR SELECT and wraps its call in a scalar subquery', ({
    assert,
  }) => {
    // The shape is the mechanism and not a style, which ISO-13's [P1] measured: wrapped in a scalar
    // subquery with literal arguments PostgreSQL plans an InitPlan and calls the function twice over
    // 20,003 rows, while a bare call and a wrap whose argument reads the row each called it 20,004
    // times. `check-rls-scope-choke.mjs` rule 4 holds this same property over this same output.
    const out = renderPoliciesFor(perTenant(), BO, CENTRAL)
    const policy = find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformRead} `))
    assert.isDefined(policy)
    assert.include(policy!, 'FOR SELECT')
    assert.include(
      policy!,
      `USING ((SELECT "${CENTRAL}"."sol_platform_read_allowed"('shared-plane:read', 'invoices')))`
    )
    // Not FOR ALL, which is the mutant [M1] measured letting a claim update tenant B's row.
    assert.notInclude(policy!, 'FOR ALL')
  })

  test('a relation declared denied names the denial function and carries no grant', ({
    assert,
  }) => {
    // The two members of ISO-01's extension are exclusive, so a `denied` relation has no grant to
    // name. It still gets a platform policy rather than none: a relation with no platform policy at
    // all is one whose refusal is the absence of a rule, and ISO-13 wants the refusal to be a function
    // that raises with its own message, so a sweep is told why rather than reading zero rows.
    const out = renderPoliciesFor(
      perTenant({ platformRead: { denied: 'ledger rows are never read across tenants' } }),
      BO,
      CENTRAL
    )
    const policy = find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformRead} `))
    assert.isDefined(policy)
    assert.include(policy!, `(SELECT "${CENTRAL}"."sol_platform_read_denied"('invoices'))`)
    assert.notInclude(policy!, 'sol_platform_read_allowed')
  })

  test('only an unattributed relation gets the two platform write policies', ({ assert }) => {
    // ISO-14's three meanings, and the write policies exist for exactly one of them. `not-null` has no
    // null row to write; `shared-default` has rows every tenant reads, which no session should be able
    // to plant; `unattributed` is the declaration that says a null is a row belonging to no tenant
    // yet, which is the only row a platform session may write.
    const writable = renderPoliciesFor(perTenant({ tenantNull: 'unattributed' }), BO, CENTRAL)
    const insert = find(
      writable,
      new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformInsert} `)
    )
    const del = find(writable, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformDelete} `))
    assert.isDefined(insert)
    assert.isDefined(del)
    assert.include(insert!, 'FOR INSERT')
    assert.include(del!, 'FOR DELETE')
    // The null row AND the grant, both, because an INSERT requires no visibility: the write function
    // carries the designated-connection clause for that reason [F6-Q2, F6-Q3].
    assert.include(insert!, '"tenant_id" IS NULL AND')
    assert.include(insert!, 'sol_platform_unattributed_write_allowed')

    for (const meaning of ['not-null', 'shared-default'] as const) {
      const out = renderPoliciesFor(perTenant({ tenantNull: meaning }), BO, CENTRAL)
      assert.isUndefined(
        find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformInsert} `)),
        `${meaning} must get no platform insert policy`
      )
      assert.isUndefined(
        find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformDelete} `)),
        `${meaning} must get no platform delete policy`
      )
    }
  })

  test('a denied relation gets no write policy even when it declares unattributed', ({
    assert,
  }) => {
    // Both halves have to hold, because the write function takes the relation's own grant and a denied
    // relation has none to give. Written as a single condition on the meaning, an `unattributed`
    // relation that declined platform reads would get an INSERT policy naming a grant that does not
    // exist.
    const out = renderPoliciesFor(
      perTenant({ tenantNull: 'unattributed', platformRead: { denied: 'no sweep reads this' } }),
      BO,
      CENTRAL
    )
    assert.isUndefined(
      find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformInsert} `))
    )
  })

  test('a member of IMMUTABLE_TABLES gets FOR SELECT, an owner read and an owner append, and no platform write', ({
    assert,
  }) => {
    // Four properties in one branch, each measured. A tenant half written `FOR ALL` lets a tenant
    // append its own row past WRM-11's append function the moment the insert privilege comes back
    // [M8b, M16], which is what the old stub did for both of its tables. The owner read exists because
    // WRM-11's append runs as the owner and numbers the chain by reading its tail, which `FORCE` would
    // otherwise return nothing to [A10, A11, M17]. The owner APPEND exists because that same function
    // then writes the row it numbered, which is the half nobody wrote down until 2026-12-01: this
    // assertion used to pin its ABSENCE as correct, over rendered text no engine here executes, while
    // a real engine refused every append to either chain table `42501`
    // (`_evidence/wave8-2026-12-01/engine/`, W1-08 to W1-10 and W1-11b). And no platform write policy,
    // whatever the relation declared, because WRM-11 owns those appends and a second route to them is
    // a second answer to who may write the evidence.
    const relation = IMMUTABLE_TABLES[0]
    const out = renderPoliciesFor(perTenant({ relation, tenantNull: 'unattributed' }), BO, CENTRAL)
    const tenant = find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.tenant} `))
    assert.isDefined(tenant)
    assert.include(tenant!, 'FOR SELECT')
    assert.notInclude(tenant!, 'FOR ALL')
    assert.notInclude(tenant!, 'WITH CHECK')

    const owner = find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.ownerRead} `))
    assert.isDefined(owner)
    assert.include(owner!, 'FOR SELECT TO CURRENT_USER USING (true)')

    const append = find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.ownerAppend} `))
    assert.isDefined(append)
    assert.include(append!, 'FOR INSERT TO CURRENT_USER WITH CHECK (true)')

    assert.isUndefined(
      find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformInsert} `))
    )
    assert.isUndefined(
      find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformDelete} `))
    )
  })

  test('exactly one rendered policy on a member is applicable to an INSERT, and it is the owner append', ({
    assert,
  }) => {
    // WRM-11's statement in the form the renderer can be held to: "the table's only `INSERT` policy is
    // scoped `TO` the owner". The case above names the policies it expects and so cannot see a SECOND
    // insert-applicable one arriving from somewhere else, which is the shape that made the hole
    // findable only against an engine: the same declaration rendered on a NON-member produces two
    // insert-applicable policies, the tenant policy as `FOR ALL` and `platformInsert` [W1-05], so the
    // `!immutable` conjunct was taking away two policies and not one. Counting is what sees that, and
    // a policy admits an insert if it is written `FOR INSERT` or `FOR ALL`, which is how
    // `pg_policies.cmd` reports the same statements back [W1-03, W1-04].
    const relation = IMMUTABLE_TABLES[0]
    const out = renderPoliciesFor(perTenant({ relation, tenantNull: 'unattributed' }), BO, CENTRAL)
    const insertable = all(out, /^CREATE POLICY .* FOR (INSERT|ALL) /)
    assert.lengthOf(insertable, 1)
    assert.include(insertable[0]!, `CREATE POLICY ${PLANE_POLICY_NAMES.ownerAppend} `)
    assert.include(insertable[0]!, 'TO CURRENT_USER')
  })

  test('a non-immutable relation gets neither owner policy', ({ assert }) => {
    // The boundary of the branch above, in the direction that matters: an owner read on an ordinary
    // relation would hand every tenant's rows to whoever runs migrations, which is the opposite of
    // what FORCE was emitted for two statements earlier, and an owner append would let the same role
    // plant a row in any tenant with no claim and no function in the way.
    const out = renderPoliciesFor(perTenant(), BO, CENTRAL)
    assert.isUndefined(find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.ownerRead} `)))
    assert.isUndefined(find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.ownerAppend} `)))
  })

  test('a platform-scoped relation renders nothing at all', ({ assert }) => {
    // ISO-01 says its rows belong to the deployment and not to a tenant, so there is no predicate to
    // write. Returning an empty list rather than a tenant policy with an invented column is the same
    // decision ISO-05 makes keeping it out of the protected set, and the declaration's own `reason` is
    // what makes it a decision somebody wrote.
    const out = renderPoliciesFor(
      {
        scope: 'platform',
        relation: 'deployment_settings',
        reason: 'one row per deployment',
        model: 'Setting',
      },
      BO,
      CENTRAL
    )
    assert.lengthOf(out, 0)
  })

  test('every partition gets row security and the tenant policy, and the platform policies do not', ({
    assert,
  }) => {
    // The partition story has two halves and they pull in opposite directions. Each leaf carries the
    // tenant policy as a second layer, because a leaf with its row security removed and a privilege
    // granted is tenant B's rows read and emptied with no claim [M11]. The platform policies go on the
    // PARENT only, because that is the object the runtime role is granted and the rows are reached
    // through it, so a claim is admitted once rather than once per leaf.
    const out = renderPoliciesFor(perTenant(), BO, CENTRAL, { partitions: ['invoices_2026'] })
    assert.isDefined(
      find(out, /^ALTER TABLE "bo_schema"\."invoices_2026" ENABLE ROW LEVEL SECURITY$/)
    )
    assert.isDefined(
      find(out, /^ALTER TABLE "bo_schema"\."invoices_2026" FORCE ROW LEVEL SECURITY$/)
    )
    assert.lengthOf(all(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.tenant} `)), 2)
    assert.lengthOf(all(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.platformRead} `)), 1)
    assert.isUndefined(
      find(
        out,
        new RegExp(
          `CREATE POLICY ${PLANE_POLICY_NAMES.platformRead} ON "bo_schema"\\."invoices_2026"`
        )
      )
    )
  })

  test('the grant names the parent only, never a leaf', ({ assert }) => {
    // This is the half a policy cannot carry: with privileges on the parent alone a direct read or
    // delete of a leaf is a privilege refusal [N22], while a leaf privilege granted by mistake with the
    // leaf's row security removed is [M11].
    const out = renderPoliciesFor(perTenant(), BO, CENTRAL, {
      partitions: ['invoices_2026'],
      grantTo: ['app_runtime'],
    })
    const grants = all(out, /^GRANT /)
    assert.lengthOf(grants, 1)
    assert.include(grants[0]!, '"bo_schema"."invoices" TO "app_runtime"')
    assert.notInclude(grants.join(' '), 'invoices_2026')
  })

  test('an immutable relation is granted SELECT AND NOTHING ELSE', ({ assert }) => {
    // CORRECTED 2026-11-05, AND THE OLD ASSERTION WAS THE DEFECT RATHER THAN A WEAKER TEST OF IT.
    // This test required `GRANT SELECT, INSERT`, on the reading that an append-only table is one the
    // runtime role appends to. `13-audit-worm.md`'s WRM-11 says the opposite in those words: "the
    // runtime role holds `SELECT` and nothing else, `INSERT`, `UPDATE`, `DELETE` and `TRUNCATE`
    // explicitly revoked", because the whole construct is that one `SECURITY DEFINER` function is
    // the only route to a chain row. The `INSERT` this test used to demand is precisely the
    // privilege whose absence makes that function a boundary instead of a convention: with it, the
    // runtime role writes a chain row directly and skips the sequencing and the checksum the append
    // computes. Case E2-P11 of `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt` measures
    // the shape now rendered and E2-X13 measures what the revoke buys on a split host.
    //
    // The assertion is a set difference over the engine's whole privilege vocabulary rather than a
    // list of the three names this used to check, for the reason ISO-15's own verdict partition now
    // uses one: a list admits in silence any name a later major adds, and `TRIGGER` on a chain table
    // is as good as an `INSERT` because a trigger intercepts the append.
    const out = renderPoliciesFor(perTenant({ relation: IMMUTABLE_TABLES[1] }), BO, CENTRAL, {
      grantTo: ['app_runtime'],
    })
    const grant = find(out, /^GRANT /)
    assert.isDefined(grant)
    assert.include(grant!, 'GRANT SELECT ON')
    const granted = grant!.slice('GRANT '.length, grant!.indexOf(' ON '))
    assert.deepEqual(
      granted.split(',').map((name) => name.trim()),
      ['SELECT'],
      'WRM-11 asks for SELECT and nothing else on a chain table'
    )
  })

  test('a MUTABLE relation still gets the four writes, so the narrowing is immutable-only', ({
    assert,
  }) => {
    // The other side of the same correction, which is what keeps it from being a blanket tightening:
    // an ordinary per-tenant shared-plane relation is one the application reads and writes through
    // its policies, and taking its writes away would break every host. Only a member of
    // `IMMUTABLE_TABLES` is narrowed, and only because WRM-11 owns its appends.
    const out = renderPoliciesFor(perTenant({ relation: 'invoices' }), BO, CENTRAL, {
      grantTo: ['app_runtime'],
    })
    const grant = find(out, /^GRANT /)
    assert.include(grant!, 'GRANT SELECT, INSERT, UPDATE, DELETE ON')
  })

  test('the tenant predicate reads the plane setting and the relation own column', ({ assert }) => {
    // The column comes from the model's declaration rather than from one name asked of every relation,
    // which is ISO-14's correction: a single scope column asked of relations carrying another returns
    // the NOT NULL half false for every one of them.
    const out = renderPoliciesFor(perTenant({ tenantColumn: 'owner_tenant' }), BO, CENTRAL)
    const tenant = find(out, new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.tenant} `))
    assert.include(tenant!, '"owner_tenant"')
    assert.include(tenant!, "current_setting('app.backoffice_tenant_id', true)")
  })

  test('shared-default admits a null row to every tenant and not-null does not', ({ assert }) => {
    // The two meanings differ in the predicate and in nothing else, which is why they are one `Record`
    // over the three arms rather than three branches: a fourth meaning fails the record in the build.
    const shared = find(
      renderPoliciesFor(perTenant({ tenantNull: 'shared-default' }), BO, CENTRAL),
      new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.tenant} `)
    )
    const strict = find(
      renderPoliciesFor(perTenant({ tenantNull: 'not-null' }), BO, CENTRAL),
      new RegExp(`^CREATE POLICY ${PLANE_POLICY_NAMES.tenant} `)
    )
    assert.include(shared!, 'IS NULL')
    assert.notInclude(strict!, 'IS NULL')
  })

  test('the down migration drops every policy name the record carries, on the parent and each leaf', ({
    assert,
  }) => {
    // Over `Object.values(PLANE_POLICY_NAMES)` rather than over a hand-written list, so a policy added
    // to the record is dropped by the same edit that creates it. A `down` that missed one would leave a
    // relation carrying a policy whose function the same `down` dropped, which fails closed: every read
    // of that relation returns zero rows and raises nothing.
    setConfig(CONFIG)
    try {
      const parentAndOneLeaf = 2
      const out = dropRelationPolicies(FixtureInvoice, { partitions: ['invoices_2026'] })
      const names = Object.values(PLANE_POLICY_NAMES)
      for (const name of names) {
        assert.lengthOf(
          out.filter((s) => s.includes(`DROP POLICY IF EXISTS ${name} ON`)),
          parentAndOneLeaf,
          `${name} must be dropped on the parent and on the leaf`
        )
      }
      // And row security comes back off in both halves, NO FORCE before DISABLE, so a re-run of `up`
      // is not the only way back to a readable table.
      assert.lengthOf(
        out.filter((s) => s.includes('NO FORCE ROW LEVEL SECURITY')),
        parentAndOneLeaf
      )
      assert.lengthOf(
        out.filter((s) => s.includes('DISABLE ROW LEVEL SECURITY')),
        parentAndOneLeaf
      )
    } finally {
      __resetConfigForTests()
    }
  })

  test('the function grants revoke from PUBLIC before granting to anybody', ({ assert }) => {
    // Order matters here for the same reason SCP-05's ledger gives: `ALTER DEFAULT PRIVILEGES` on the
    // schema grants EXECUTE on a function created after it, so a host that set one would otherwise
    // leave PUBLIC holding the check functions.
    const out = renderPlatformFunctionGrants(CENTRAL, ['app_runtime'])
    const revokes = out.filter((s) => s.startsWith('REVOKE'))
    const grants = out.filter((s) => s.startsWith('GRANT'))
    assert.lengthOf(revokes, 6)
    assert.lengthOf(grants, 6)
    assert.isBelow(out.indexOf(revokes[0]!), out.indexOf(grants[0]!))
  })

  test('every role designated gets EXECUTE, because designated is not granted', ({ assert }) => {
    // [F6-P2, F6-P3, F6-P4]: a sweep on a role that was designated but not granted fails with the same
    // 42501 the clause itself raises, so the renderer grants the plane to every live designated role in
    // the same pass as the runtime role.
    const out = renderPlatformFunctionGrants(CENTRAL, ['app_runtime', 'ops_reader'])
    assert.lengthOf(
      out.filter((s) => s.includes('TO "ops_reader"')),
      6
    )
  })
})

test.group('isolation: ISO-13 plane functions are definer, path-pinned and qualified', () => {
  const objects = renderPlatformPlaneObjects(CENTRAL)
  const functions = objects.filter((s) => /CREATE OR REPLACE FUNCTION/.test(s))

  test('every function it creates is SECURITY DEFINER with the path pinned', ({ assert }) => {
    // The ledger is reachable only through definer functions, and the pinned path is what makes their
    // bodies mean what they say: without it a temporary table shadowing the ledger forges a session and
    // the fleet is read [M7a], and an operator the runtime role defines answers the grant check [M7b].
    assert.isAbove(functions.length, 0)
    for (const fn of functions) {
      const name = /FUNCTION\s+"[^"]+"\."([^"]+)"/.exec(fn)?.[1] ?? fn.slice(0, 40)
      const prologue = fn.split('$sol$')[0]!
      assert.match(prologue, /SECURITY DEFINER/, `${name} must be SECURITY DEFINER`)
      assert.include(
        prologue.replace(/\s+/g, ' '),
        'SET search_path = pg_catalog, pg_temp',
        `${name} must pin its search path`
      )
    }
  })

  test('the claim function names the one setting ISO-09 record carries', ({ assert }) => {
    // `guard.rls_guc_name` reads this body out of the catalog at boot and refuses when the name it
    // finds is not the one `PLANE_ROW_SCOPE` carries, so this body is the database's half of a pair
    // and the record is the package's.
    const claim = functions.find((s) => s.includes('sol_platform_claim'))
    assert.isDefined(claim)
    assert.include(claim!, "current_setting('app.platform_session', true)")
  })

  test('the resolver hashes the secret exactly as the ledger stub writes it, with no extension', ({
    assert,
  }) => {
    // THE WITNESS FOR THE DEFECT OF 2026-11-03, and the reason it is a spec rather than a comment.
    // This body read `encode(digest(v_secret, 'sha256'), 'hex')` until `check-rls-scope-choke.mjs`
    // asked rule 5 for a qualified name. `digest` is pgcrypto, and SCP-05's ledger stub writes and
    // compares that digest with `sha256(convert_to(...))` precisely so the ledger needs no extension,
    // so on a host without pgcrypto every platform read failed here, at the mint's own assert, with
    // "function digest(text, unknown) does not exist": the whole read path, dead, on a default host.
    // Nothing could see it because the two spellings live in a stub and a renderer. This reads the
    // stub off disk and holds the pair together, so the next divergence is red here.
    // THE COMMENTS COME OUT FIRST, and that is not a convenience. The body carries a `--` comment
    // that names the old spelling in order to explain why it left, so a reader of the raw text finds
    // `digest(` in a function that does not call it. The property is about the SQL the engine
    // executes, and a comment is not executable, which is the same reason
    // `check-rls-scope-choke.mjs`'s rule 5 strips comments and single-quoted strings before it judges
    // a body: without that, the trigger function's own refusal message reads as three calls.
    const resolver = functions.find((s) => s.includes('sol_platform_session_resolve'))
    assert.isDefined(resolver)
    const executable = resolver!.replace(/--[^\n]*/g, '')
    assert.include(executable, 'sha256')
    assert.notInclude(executable, 'digest(')

    const stub = readFileSync(
      join(import.meta.dirname, '../../../../stubs/migrations/create_platform_session_ledger.stub'),
      'utf8'
    )
    assert.include(stub, "sha256(convert_to(p_secret, 'UTF8'))")
    assert.notInclude(stub, 'digest(')
  })

  test('the designated set is append-only by trigger, not by the command that writes it', ({
    assert,
  }) => {
    // A DELETE would make a withdrawal indistinguishable from a designation that never happened, and
    // the owner is included because the owner is who runs migrations and the point of this relation is
    // that its history is evidence [F6-R1, F6-R2, F6-R3].
    const trigger = find(objects, /^CREATE TRIGGER sol_platform_designated_no_delete/)
    assert.isDefined(trigger)
    assert.include(trigger!, 'BEFORE DELETE OR TRUNCATE')
    assert.include(trigger!, 'FOR EACH STATEMENT')
  })

  test('one live row per role and any number of withdrawn ones', ({ assert }) => {
    // The partial index is what makes a withdrawal a record rather than a deletion while keeping the
    // set unable to say two things about one role at once.
    const index = find(
      objects,
      /^CREATE UNIQUE INDEX IF NOT EXISTS sol_platform_designated_roles_live/
    )
    assert.isDefined(index)
    assert.include(index!, '(role_name) WHERE withdrawn_at IS NULL')
  })

  test('the designated relation revokes ALL from PUBLIC', ({ assert }) => {
    // Written out rather than assumed, for the reason SCP-05's own ledger gives and not by analogy:
    // `ALTER DEFAULT PRIVILEGES` on the schema grants DML on a relation created after it, so a host
    // that set one would leave request-path code able to designate itself.
    assert.isDefined(
      find(objects, /^REVOKE ALL ON "central_schema"\."sol_platform_designated_roles" FROM PUBLIC$/)
    )
  })

  test('every object it creates is qualified with the schema it was given', ({ assert }) => {
    // ISO-10's rule reaching this module: the central schema is a name the host can rename, so nothing
    // here is a literal. A statement naming an unqualified object would land in whichever schema headed
    // the migrator's `search_path`, which is the class ISO-10 closed in two stubs and which the ledger
    // stub carried as a fourth.
    for (const statement of objects) {
      const creates =
        /^(CREATE (?:TABLE|OR REPLACE FUNCTION|TRIGGER|UNIQUE INDEX)|REVOKE|DROP TRIGGER)/.exec(
          statement.trim()
        )
      if (creates === null) continue
      assert.include(
        statement,
        `"${CENTRAL}"`,
        `must name the central schema: ${statement.slice(0, 70)}`
      )
    }
  })

  test('the schema is the argument and not a literal, so two schemas render differently', ({
    assert,
  }) => {
    const other = renderPlatformPlaneObjects('other_central')
    assert.notDeepEqual(other, objects)
    assert.isTrue(other.every((s) => !s.includes(`"${CENTRAL}"`)))
  })
})
