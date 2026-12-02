import IsolationConfigException from '../exceptions/unpublished/isolation_config_exception.js'
import { PG_SQLSTATE, parsePgError } from './pg_error.js'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import { assertNever } from '../sdk/assert_never.js'
import type { Plane } from '../types/isolation_kind.js'
import type { TenantNullMeaning } from '../types/tenant_null.js'
import { TABLE_PRIVILEGE_CANDIDATES } from './engine_baselines.js'
import type { DeclaredSubject } from './tenant_keys.js'
import { RUNTIME_ROLE_SHAPE } from './runtime_role_shape.js'
import type { RuntimeRoleFacts } from './runtime_role_shape.js'
import { PLANE_ROW_SCOPE } from './plane_row_scope.js'
import { PLATFORM_CLAIM_FUNCTION, PLATFORM_READ_FUNCTIONS } from './platform_read_functions.js'
import type { ProtectedRelation } from './protected_relation.js'

/**
 * One policy's grant list, with the public pseudo-role mapped onto its own arm.
 *
 * THE PUBLIC CASE IS A MEMBER OF THIS UNION AND NOT A SENTINEL STRING, which is ISO-08's "the
 * mapping of `polroles = {0}`, the public pseudo-role, onto the public case is part of the
 * declaration rather than left to each caller". A policy created with no `TO` clause applies to
 * everybody, and both shipped stubs create exactly that, so the arm is the common case rather than
 * an edge. Carrying it as a role NAMED `public` would make every caller re-learn that `public` is a
 * reserved word no `CREATE ROLE` can take, and a caller that did not know it would read the
 * broadest policy there is as the narrowest.
 */
export type PolicyGrant =
  | { readonly policy: string; readonly grant: 'public' }
  | { readonly policy: string; readonly grant: 'roles'; readonly roles: readonly string[] }

/**
 * One policy's qualifier and check expressions, as the catalog renders them.
 *
 * BOTH EXPRESSIONS ARE CARRIED AND NOT ONLY THE QUALIFIER, because a policy written `FOR INSERT`
 * has no `USING` clause at all: `polqual` is null and the tenant predicate lives entirely in
 * `polwithcheck`. Reading the qualifier alone would make such a policy name no setting, which is the
 * state ISO-09's catalog guard refuses, so the write-side policy of a correctly installed host would
 * have failed the boot.
 *
 * `policy` travels on the row because a refusal has to name the object an operator then goes and
 * reads. ISO-08's statement is explicit that the policy half of the projection is per policy rather
 * than per relation, since "a flat list of roles across every policy on a table cannot say which
 * policy carries which role", and the same is true of a qualifier: a relation with a tenant policy
 * and a platform policy has two qualifiers and only one of them is this guard's subject.
 */
export interface PolicyQualifier {
  readonly policy: string
  readonly qualifier: string | null
  readonly check: string | null
}

/**
 * One field of the catalog read: the SQL that produces it and the decoder that is also its type
 * witness.
 *
 * ONE ENTRY CARRIES BOTH HALVES SO THERE IS NO SECOND PLACE TO DRIFT. `decode` is not a convenience:
 * it is what {@link RlsCatalogRow} is derived from, so a field's TypeScript type and the expression
 * that feeds it cannot disagree, and it is also the row mapping, so there is no third place either.
 * ISO-08's altitude is "adding a field to a type and remembering to add it to the SQL, in two files",
 * and a declaration that carried the SQL alone would have left the mapping as that second file.
 */
export interface CatalogColumn<T> {
  readonly sql: string
  readonly decode: (raw: unknown) => T
}

const column = <T>(sql: string, decode: (raw: unknown) => T): CatalogColumn<T> => ({ sql, decode })

/**
 * PostgreSQL renders a boolean over the wire as `true` or as `'t'` depending on the driver and on
 * whether the value came back inside a json aggregate, and a NULL means the thing being asked about
 * is absent rather than false. All three collapse to false here, which is the fail-closed reading:
 * an absent column is not a NOT NULL column.
 */
const decodeBool = (raw: unknown): boolean => raw === true || raw === 't'

/**
 * `json_agg` over no rows is NULL rather than an empty array, and some drivers hand back the JSON as
 * text rather than as a parsed value. Both are the same absence of policies to a caller, so this is
 * the one place either shape is turned into an array.
 */
function decodeJsonArray(raw: unknown): readonly Record<string, unknown>[] {
  const parsed = typeof raw === 'string' ? (JSON.parse(raw) as unknown) : raw
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (entry): entry is Record<string, unknown> => typeof entry === 'object' && entry !== null
  )
}

const decodeStringArray = (raw: unknown): readonly string[] =>
  Array.isArray(raw) ? raw.map((value) => String(value)) : []

/** The name `pg_policies` uses for the public pseudo-role, which `CREATE ROLE` cannot take. */
const PUBLIC_PSEUDO_ROLE = 'public'

const decodeGrants = (raw: unknown): readonly PolicyGrant[] =>
  decodeJsonArray(raw).map((entry) => {
    const policy = String(entry.policy)
    const roles = decodeStringArray(entry.roles)
    if (roles.includes(PUBLIC_PSEUDO_ROLE)) return { policy, grant: 'public' as const }
    return { policy, grant: 'roles' as const, roles }
  })

const decodeQualifiers = (raw: unknown): readonly PolicyQualifier[] =>
  decodeJsonArray(raw).map((entry) => ({
    policy: String(entry.policy),
    qualifier: typeof entry.qualifier === 'string' ? entry.qualifier : null,
    check: typeof entry.check === 'string' ? entry.check : null,
  }))

/**
 * THE ONE DECLARATION OF THE CATALOG READ, which is ISO-08 in a sentence: the row type, the `SELECT`
 * list and the decoding of every field all come from here and from nowhere else.
 *
 * WHAT IT REPLACED AND WHY THE SPLIT COST SOMETHING REAL. The carried module hand-wrote five members
 * on an interface and hand-wrote a `SELECT` list beside it, and the two had drifted: the query
 * counted rows in `pg_policies` and read `polroles` nowhere, so a policy restricted to one role and
 * a policy that applies to everybody produced the same `policyCount` and a relation whose only
 * policy no connection could ever satisfy read as protected. That is not a hypothetical shape for
 * this declaration to prevent. It is where `policyRoles` was lost.
 *
 * EVERY KEY IS ALSO THE COLUMN ALIAS, quoted, so there is no snake-case mapping anywhere. A mapping
 * would be a fourth place a field can be spelled, and the one thing this declaration is for is that
 * there are not several. PostgreSQL preserves a quoted identifier exactly, so the result row's keys
 * are these keys, and `decodeCatalogRow` reads each field by the name it was declared under.
 *
 * NOTHING IN AN EXPRESSION IS A BOUND PARAMETER, which is the second thing to know before adding an
 * entry. The scope column an expression needs reaches it as `w.scope_column` out of the one-row
 * `want` CTE in the query below, not as a `?`. The carried query bound it positionally and carried a
 * comment explaining that the binding was first because the expression appeared in the SELECT list
 * before the WHERE clause, which made the binding order a consequence of this object's key order:
 * re-ordering two entries, a change no reviewer would read as behavioural, would have asked for the
 * schema name under the column name's parameter.
 *
 * THE POLICY HALF READS THE `pg_policies` VIEW AND ISO-08's STATEMENT NAMES `pg_policy`, and the
 * divergence is measured rather than incidental. The view is the one of the two the cross-tenant
 * review of 2026-09-16 OBSERVED the runtime role reading, in section K of its run, and this read
 * feeds a boot refusal: trading an observed privilege for an unobserved one here would risk refusing
 * every host's boot to gain nothing. The view also already does the two things reading the catalog
 * table would have cost, since it resolves `polroles` into role names through `pg_authid`, which is
 * a restricted catalog an ordinary role cannot read for itself, and renders the two expressions with
 * `pg_get_expr`. What the view does not distinguish, a real role named `public`, cannot exist.
 */
export const RLS_CATALOG_COLUMNS = {
  relation: column('c.relname', (raw) => String(raw)),
  rowSecurity: column('c.relrowsecurity', decodeBool),
  forceRowSecurity: column('c.relforcerowsecurity', decodeBool),
  scopeColumnNotNull: column(
    `(SELECT bool_or(a.attnotnull) FROM pg_attribute a
            WHERE a.attrelid = c.oid AND a.attname = w.scope_column
              AND a.attnum > 0 AND NOT a.attisdropped)`,
    decodeBool
  ),
  /**
   * Whether the relation carries the tenant column AT ALL, which is the eighth field and the one
   * ISO-14 could not land without.
   *
   * `bool_or` over no rows is NULL, and `decodeBool` reads NULL as `false`, so until this field
   * existed `scopeColumnNotNull` answered the same `false` for a nullable column and for a column
   * the relation does not have. That cost nothing while both answers refused: the verdict required
   * `NOT NULL` of every relation, so either state was `unprotected`. ISO-14 makes the requirement
   * depend on the declaration, and under `unattributed` or `shared-default` a nullable column is the
   * CORRECT state, so the absent column would have been admitted by the comparison that exists to
   * hold the declaration against the catalog. That is `01-diagnosis.md`'s R6 with a new consequence:
   * "the relation does not have this column" folded into "the column admits nulls", one of which is
   * a deployment somebody has to fix and the other of which is a design.
   *
   * ISO-08's own null mutant is what this is: "add an eighth entry to the declaration and both this
   * list and `RlsCatalogRow` carry it with no other edit". Nothing about the projection, the row
   * type or the decoding changed to admit it.
   */
  scopeColumnPresent: column(
    `EXISTS (SELECT 1 FROM pg_attribute a
            WHERE a.attrelid = c.oid AND a.attname = w.scope_column
              AND a.attnum > 0 AND NOT a.attisdropped)`,
    decodeBool
  ),
  policyCount: column(
    `(SELECT count(*) FROM pg_policies p
            WHERE p.schemaname = n.nspname AND p.tablename = c.relname)`,
    (raw) => Number(raw ?? 0)
  ),
  policyRoles: column(
    `(SELECT json_agg(json_build_object('policy', p.policyname, 'roles', p.roles))
            FROM pg_policies p
           WHERE p.schemaname = n.nspname AND p.tablename = c.relname)`,
    decodeGrants
  ),
  policyQuals: column(
    `(SELECT json_agg(json_build_object(
              'policy', p.policyname, 'qualifier', p.qual, 'check', p.with_check))
            FROM pg_policies p
           WHERE p.schemaname = n.nspname AND p.tablename = c.relname)`,
    decodeQualifiers
  ),
} as const

/** The type a declared field's decoder produces, which is the field's type on the row. */
export type CatalogValue<E> = E extends CatalogColumn<infer T> ? T : never

/**
 * One row of the RLS catalog probe for a derived relation, DERIVED FROM
 * {@link RLS_CATALOG_COLUMNS} and carrying no hand-written member.
 *
 * The derivation is one-directional and ISO-08's mechanism says so in those words: this type cannot
 * gain a member the declaration lacks, and it is the scan rather than the type that keeps the SQL
 * coming from the declaration, because a mapped type derives where a `Record` over a closed array
 * forces. The spelling the type cannot forbid is an intersection written elsewhere,
 * `RlsCatalogRow & { policyRoles: readonly string[] }`, which compiles and puts the split back, so
 * `check-rls-catalog-projection.mjs` covers that spelling instead of this block pretending the type
 * does.
 */
export type RlsCatalogRow = {
  readonly [K in keyof typeof RLS_CATALOG_COLUMNS]: CatalogValue<(typeof RLS_CATALOG_COLUMNS)[K]>
}

const CATALOG_FIELDS = Object.keys(RLS_CATALOG_COLUMNS) as (keyof typeof RLS_CATALOG_COLUMNS)[]

/**
 * The `SELECT` list, built from the declaration and from nothing else.
 *
 * It is a function of no arguments rather than a constant so that a spec can observe the null mutant
 * ISO-08 names: add an eighth entry to the declaration and both this list and {@link RlsCatalogRow}
 * carry it with no other edit.
 */
export function buildCatalogProjection(): string {
  return CATALOG_FIELDS.map((field) => `${RLS_CATALOG_COLUMNS[field].sql} AS "${field}"`).join(
    ',\n           '
  )
}

/** Decode one driver row into the declared shape, by the names the declaration gave the fields. */
function decodeCatalogRow(raw: Record<string, unknown>): RlsCatalogRow {
  const row: Record<string, unknown> = {}
  for (const field of CATALOG_FIELDS) row[field] = RLS_CATALOG_COLUMNS[field].decode(raw[field])
  return row as RlsCatalogRow
}

/**
 * The relation kinds the catalog read covers, as a closed array bound into the query.
 *
 * IT IS `['r', 'p']` AND THE SECOND MEMBER IS THE WHOLE POINT. A partitioned parent is
 * `relkind = 'p'`, and `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` apply to it, so
 * under the `relkind = 'r'` literal the carried query pinned, a partitioned money table under a
 * correct policy was absent from the result in exactly the way a table with no policy is absent. A
 * partitioned relation correctly protected and one with no policy at all were indistinguishable to
 * every caller, and nobody had noticed the query was ordinary tables only because the set it covered
 * was written down nowhere.
 *
 * THE DEFAULT IS BREAKING AND THAT IS THE USER'S DECISION OF RECORD, `06-isolation.md` section 7's
 * decision 4: defaulting to `['r']` keeps the demand's additive framing and keeps the blind spot,
 * "which means the first partitioned money table anybody creates is unprotected and passing", while
 * `['r', 'p']` "fails a boot that is green today, and it fails it because the system is wrong rather
 * than because the check changed its mind".
 *
 * THE OVERRIDE IS THE PROBE'S LAST PARAMETER AND NOT A CONFIGURATION FIELD, which is a divergence
 * from the natural reading of "a host override" and is taken on a measurement. `MultitenancyConfig`
 * already carries 38 top-level fields against `11-config-boot.md`'s acceptance item of 32, which is
 * open debt this invariant has no business adding to, and no host has asked for the override yet:
 * section 7's decision 4 says it "exists for the case where somebody has a reason". A defaulted
 * parameter on the published probe is a real override, reachable by a host driver through its own
 * `catalog.probe` declaration, and it costs the configuration nothing. If a host does come with a
 * reason that has to travel through configuration, the field arrives then, additively.
 *
 * What a named constant does NOT do is stop anybody writing `relkind = 'r'` into the query a second
 * time, and ISO-07's guard field says so: the compiler holds the vocabulary and the integration spec
 * holds the binding. That spec needs a real PostgreSQL and this repository has no integration tier,
 * so the binding is held here by the unit assertion that the query carries these values as a
 * parameter and by nothing stronger.
 */
export const PROBED_RELKINDS = ['r', 'p'] as const

/** One relation kind the probe covers. */
export type ProbedRelkind = (typeof PROBED_RELKINDS)[number]

/**
 * What the probe found about one relation: protected, unprotected with the row that says why, or
 * never looked at.
 *
 * IT IS A DISCRIMINATED OBJECT AND NEVER A STRING UNION, and ISO-07's mechanism is careful about
 * exactly what that buys, because an earlier version of its block claimed something false twice. The
 * object does **not** make `if (report.verdictFor(r))` a compile error: TypeScript's always-truthy
 * diagnostic fires on a function reference or a regular expression literal, not on a call expression
 * whose type is an object union, and `00-foundation.md` section 5 records that there is no
 * `strict-boolean-expressions` rule anywhere in this configuration to catch it. That claim is
 * deleted, and a truthiness test on a verdict still compiles and is still silently always true.
 *
 * What the object DOES force is two things a string union does not. A caller cannot write
 * `verdict === 'protected'`, because an object type and a string literal have no overlap and the
 * comparison is an error, so the shape of the value cannot be guessed from a habit. And a caller
 * cannot learn anything without reaching `verdict.kind`, which is consumed through a closed `switch`
 * plus `assertNever`, so a fourth verdict breaks every consumer that has not decided what it means.
 * The closed switch is what makes a truthiness test useless rather than what makes it impossible.
 *
 * BOTH PRESENT ARMS CARRY THE ROW, and `protected` carries it for a reason that is not symmetry:
 * ISO-09's catalog GUC guard asks a SECOND question off the same row, whether each policy reads the
 * setting this plane declares, and that question is live precisely when the relation is otherwise
 * protected. A `protected` arm with no row would have forced the caller back to a collection, which
 * is the thing this report exists to remove.
 */
export type RlsVerdict =
  | { readonly kind: 'protected'; readonly row: RlsCatalogRow }
  | {
      readonly kind: 'unprotected'
      readonly row: RlsCatalogRow
      readonly missing: readonly string[]
    }
  | { readonly kind: 'not-found' }

/**
 * What one probe run found, as a total function and not as an array.
 *
 * THERE IS NO EMPTY RESULT TO MISREAD, which is ISO-07 in one sentence. The carried probe returned
 * `RlsCatalogRow[]`, so a relation the query never covered was absent from the result in exactly the
 * way a relation with no policy is absent, and reading an empty collection as a pass is the habit
 * this replaces at every caller present and future. The array this report is built from is not
 * reachable through it: `verdictFor` cannot return undefined, and a caller that wants to ignore an
 * unexamined relation has to write the `not-found` branch and sign it.
 *
 * THE ROLES THE CONNECTION HOLDS ARE INSIDE IT AND NOT ON IT. ISO-08's role comparison needs them,
 * and exposing them beside `verdictFor` would have given this interface a second accessor and a
 * caller a second thing to get wrong. They are read in the same call on the same connection and they
 * are closed over, so the comparison that reads them cannot be handed a set read elsewhere.
 *
 * WHAT IS A RUNTIME PROPERTY RATHER THAN A COMPILE-TIME ONE, said here because ISO-07 says it: the
 * report was built over the relations that were actually REQUESTED. `verdictFor` cannot return
 * undefined, and a probe handed the wrong schema answers `not-found` for everything, which is why
 * ISO-06's null mutant asserts a positive verdict and not only a failure.
 */
export interface RlsCatalogReport {
  verdictFor(relation: ProtectedRelation): RlsVerdict
}

/**
 * The catalog read. Its four bindings are the scope column, the schema, the relation kinds and the
 * relation names, in that order, and all four sit in the fixed text rather than inside a declared
 * expression.
 *
 * THE RELATION KIND IS A BOUND PARAMETER NOW AND IT USED TO BE THE LITERAL `'r'`, which is ISO-07
 * at this line. {@link PROBED_RELKINDS} carries the set and its own docblock carries what the literal
 * cost: a partitioned parent is `relkind = 'p'`, and that is where `ENABLE ROW LEVEL SECURITY` and
 * `FORCE ROW LEVEL SECURITY` apply, so a partitioned relation under a correct policy was absent from
 * the result in exactly the way a relation with no policy is absent.
 */
const CATALOG_SQL = `WITH want AS (SELECT ?::name AS scope_column)
    SELECT ${buildCatalogProjection()}
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN want w
     WHERE n.nspname = ? AND c.relkind = ANY(?) AND c.relname = ANY(?)`

/**
 * The roles this connection actually holds, which is ISO-08's second declared read.
 *
 * It is here rather than at the call site so that the comparison in {@link assertRowScopeRlsPresent}
 * has a NAMED source and not an implied one, and it is issued by {@link probeRlsCatalog} on the same
 * connection at the same boot phase as the catalog read, because a role set read from a different
 * connection answers about a different `current_user`.
 *
 * `pg_has_role(current_user, oid, 'USAGE')` and not a membership join: a role the connection holds
 * through two levels of inheritance grants a policy just as directly as one it is a member of, and a
 * one-level join would read an inherited grant as absent and refuse a boot that was correctly
 * configured. `pg_roles` is a view over `pg_authid` with the password nulled and is readable by any
 * role, so this read needs no privilege the runtime role does not have.
 */
const HELD_ROLES_SQL = `SELECT rolname FROM pg_roles WHERE pg_has_role(current_user, oid, 'USAGE')`

/** Every setting name a policy's two expressions read, in the order they appear. */
function settingsReadBy(policy: PolicyQualifier): readonly string[] {
  const found: string[] = []
  for (const expression of [policy.qualifier, policy.check]) {
    if (expression === null) continue
    // `current_setting('app.tenant_id'::text, true)` is how the catalog renders the call the stubs
    // write, and the cast and the missing_ok argument are both optional in the source, so the name
    // is read up to its closing quote rather than by matching the whole call.
    for (const match of expression.matchAll(/current_setting\(\s*'([^']*)'/g)) {
      const name = match[1]
      if (name !== undefined && name !== '' && !found.includes(name)) found.push(name)
    }
  }
  return found
}

/** True when at least one of a relation's policies grants a role this connection could satisfy. */
function grantsAHeldRole(grants: readonly PolicyGrant[], heldRoles: readonly string[]): boolean {
  return grants.some(
    (grant) => grant.grant === 'public' || grant.roles.some((role) => heldRoles.includes(role))
  )
}

/**
 * ISO-14's boot comparison, as a record over {@link TENANT_NULL_MEANINGS} and not as three branches.
 *
 * WHAT IT ANSWERS is the one question a declaration and a catalog can disagree about: the
 * nullability the meaning requires. `not-null` says there is no null row, so the column is
 * `NOT NULL`. The other two both say a null row exists and differ only in who may read it, which is
 * ISO-13's policies and not this comparison's business, so both require the column to admit nulls.
 *
 * IT IS A RECORD BECAUSE A FOURTH MEANING MUST NOT COMPILE, which is ISO-14's first construct:
 * `TENANT_NULL_MEANINGS` gains a member and this object fails `satisfies` in the same build, so
 * nobody adds a meaning and leaves the boot comparison answering `undefined` for it. A `switch` with
 * `assertNever` would hold the same property and ISO-07's campaign measured why the record is the
 * better shape here: the backstop a `switch` needs is `assertNever`, and a mutant of that backstop
 * has to ADD the fourth arm to be observable at all, while a record simply fails to be built.
 *
 * `means` is on the record rather than written into each refusal, so the sentence an operator reads
 * is derived from the declaration they wrote. A refusal per branch is three sentences that drift.
 */
const TENANT_NULL_COLUMN_SHAPE = {
  'not-null': {
    notNull: true,
    means: 'that no row of this relation belongs to no tenant',
  },
  'unattributed': {
    notNull: false,
    means:
      'that a null row belongs to no tenant yet, which no tenant reads or writes and only a ' +
      'platform session reaches',
  },
  'shared-default': {
    notNull: false,
    means: 'that a null row is a default every tenant reads and no tenant changes',
  },
} as const satisfies Record<
  TenantNullMeaning,
  { readonly notNull: boolean; readonly means: string }
>

/**
 * The six facts a row predicate needs to be a wall, in one place, as a verdict.
 *
 * THREE ARE THE CARRIED CHECK, ONE IS ISO-08's, AND TWO ARE ISO-14's. Row security ENABLED, FORCED
 * so the relation's owner does not bypass it, and at least one policy are carried. ISO-08 adds the
 * role comparison, because `policyCount >= 1` is satisfied by a policy restricted to a role nothing
 * in this process can be, which separates nothing and reads identically to a correct one. ISO-14
 * splits what used to be the fourth carried fact into the two it was hiding.
 *
 * WHAT ISO-14 CHANGED, because this field said something that is no longer true and the reason is
 * worth more than the correction. The carried fact was "a NOT NULL tenant column, because a nullable
 * one admits a row no policy can see and no tenant owns", and it was unconditional. That sentence is
 * right about `not-null` and wrong as a universal: ISO-14 says a nullable tenant column is a
 * DECLARATION, `unattributed` or `shared-default`, and the second clause of the carried reason is
 * exactly what those two meanings are for. So the requirement is now read off the model's own
 * `tenantNull` through {@link TENANT_NULL_COLUMN_SHAPE} and compared in both directions: a
 * `not-null` relation whose column admits nulls refuses, and so does an `unattributed` or
 * `shared-default` relation whose column is `NOT NULL`, because that declaration is then about a row
 * the relation cannot hold. The second direction is new reach rather than new strictness, and it is
 * the half a one-directional check would have missed.
 *
 * AND THE ABSENT COLUMN IS ITS OWN FACT, which is the sixth. `scopeColumnPresent`'s own docblock
 * carries why it had to become a field of ISO-08's declaration before this comparison could exist.
 *
 * IT LIVES HERE RATHER THAN IN THE ASSERTION BECAUSE ISO-07 MOVED IT. The decision was the
 * assertion's while the probe returned rows; now the probe returns a total function and the verdict
 * is what that function answers, so a second caller of the report gets the same six facts rather
 * than re-deriving five of them and forgetting the sixth, which is the shape ISO-08's altitude is
 * about one module over.
 */
function verdictOf(
  relation: ProtectedRelation,
  row: RlsCatalogRow,
  heldRoles: readonly string[]
): RlsVerdict {
  const missing: string[] = []
  if (!row.rowSecurity) missing.push('ROW LEVEL SECURITY is not ENABLED')
  if (!row.forceRowSecurity) missing.push('it is not FORCED (the table owner bypasses RLS)')
  if (row.policyCount < 1) missing.push('it has no RLS policy')
  const declared = TENANT_NULL_COLUMN_SHAPE[relation.tenantNull]
  if (!row.scopeColumnPresent) {
    missing.push(
      `it does not carry the tenant column "${relation.tenantColumn}" its model declares, so ` +
        `there is no column for a row policy to key on and no column for sol's filter to read. ` +
        `This is its own reason and not "the column is nullable": the catalog answers NULL for a ` +
        `column that is absent and false for one that admits nulls, and ISO-14 admits a nullable ` +
        `column under two of the three meanings, so folding the two together would have let an ` +
        `absent column through the comparison that exists to find it`
    )
  } else if (row.scopeColumnNotNull !== declared.notNull) {
    missing.push(
      `its tenant column "${relation.tenantColumn}" is ` +
        `${row.scopeColumnNotNull ? 'NOT NULL' : 'nullable'} while the model declares ` +
        `\`static tenantNull = '${relation.tenantNull}'\`, which means ${declared.means} and ` +
        `therefore requires the column to be ` +
        `${declared.notNull ? 'NOT NULL' : 'nullable'}. One of the two is wrong and sol cannot ` +
        `tell which: either the declaration names the wrong meaning, or the migration that ` +
        `created the column disagrees with it`
    )
  }
  if (row.policyCount > 0 && !grantsAHeldRole(row.policyRoles, heldRoles)) {
    missing.push(
      `none of its ${row.policyCount} policy/policies grants a role this connection holds ` +
        `(held: ${heldRoles.length > 0 ? heldRoles.join(', ') : 'none'}), so every policy on it is ` +
        `inert and the relation is read unfiltered`
    )
  }
  return missing.length > 0 ? { kind: 'unprotected', row, missing } : { kind: 'protected', row }
}

/**
 * The report, closing over the rows and the roles so neither is reachable through it.
 *
 * `not-found` IS ANSWERED BY CONSTRUCTION and not by a branch somebody remembered to write: a
 * relation the map holds no row for has no other answer available, which is what makes
 * {@link RlsCatalogReport.verdictFor} total.
 */
function buildReport(
  rows: readonly RlsCatalogRow[],
  heldRoles: readonly string[]
): RlsCatalogReport {
  const byRelation = new Map(rows.map((row) => [row.relation, row]))
  return {
    verdictFor(relation: ProtectedRelation): RlsVerdict {
      const row = byRelation.get(relation.relation)
      if (row === undefined) return { kind: 'not-found' }
      return verdictOf(relation, row, heldRoles)
    },
  }
}

/** The migration an operator is sent to, for a plane whose entry is known to carry one. */
function installerOf(plane: ProtectedRelation['plane']): string {
  const entry = PLANE_ROW_SCOPE[plane]
  return entry.rowScope ? entry.installedBy : '<none>'
}

/**
 * ISO-09's catalog GUC guard, ARMED, which is what this commit does to a guard that already had a
 * registry row and half a mechanism.
 *
 * WHAT THE OTHER HALF CATCHES AND THIS ONE CANNOT. `setRowScopeGuc` refuses a setting name that is
 * not a `class.name` pair, which is the configuration typo. This one reads the name out of the
 * POLICY and compares it against the plane's declaration, which is the expensive case and the reason
 * ISO-09 says the guard cannot rest on the host override alone: on an upgrade that renames the
 * setting in `PLANE_ROW_SCOPE`, the already-applied policy still names the old one, the setter now
 * sets the new one, and every read on that plane returns zero rows, fail-closed and silent. Nothing
 * else in this package can see that state, because both halves are individually correct.
 *
 * IT REFUSES ON TWO SHAPES AND BOTH ARE IN ISO-09's GUARD FIELD. A policy that reads a setting the
 * plane does not declare is the rename, and it is named with both names. A relation NO policy of
 * which reads the declared setting is the host override "that names a GUC no policy reads", and it
 * has to be its own refusal rather than being folded into the first, since an override to a name no
 * policy mentions produces no mismatching name to find.
 *
 * A POLICY THAT READS NO SETTING AT ALL IS NOT REFUSED, and that is deliberate rather than a gap. A
 * rendered platform policy's qualifier names only its check function,
 * `(SELECT central.sol_platform_read_allowed('<grant>', '<relation>'))`, which
 * `REVIEW-2026-09-16-cross-tenant.md` printed as `pg_policies` returns it, so a relation carrying
 * ISO-13's platform policy beside its tenant policy has one expression naming no setting. Refusing
 * on it would refuse every host that installed ISO-13, and the reading of those functions, through
 * `pg_depend` to `pg_proc` with the definer flag and the pinned search path, is ISO-09's extension
 * and lands with ISO-13. The second shape above is what keeps that permissiveness from costing
 * anything: a relation needs a policy that does read the declared setting whatever else it carries.
 */
function assertPolicyGucAgrees(relation: ProtectedRelation, row: RlsCatalogRow, guc: string): void {
  const disagreeing = row.policyQuals.flatMap((policy) =>
    settingsReadBy(policy)
      .filter((name) => name !== guc)
      .map((name) => ({ policy: policy.policy, name }))
  )
  if (disagreeing.length > 0) {
    const named = disagreeing.map((entry) => `"${entry.policy}" reads "${entry.name}"`).join(', ')
    emitIsthmusEvent('guard.rls_guc_name', {
      metadata: {
        plane: relation.plane,
        relation: relation.relation,
        declared: guc,
        found: disagreeing.map((entry) => entry.name).join(','),
      },
    })
    throw new IsolationConfigException(
      `Relation "${relation.relation}" on the "${relation.plane}" plane carries a policy reading a ` +
        `different transaction setting from the one sol sets: ${named}, while this plane declares ` +
        `"${guc}". Every read of this relation returns zero rows and raises no error, because the ` +
        `policy asks for a setting nothing sets. Either the policy predates a rename of the ` +
        `setting, in which case re-run the "${installerOf(relation.plane)}" migration so the ` +
        `policy reads the current name, or a host override named a setting the policy does not read.`
    )
  }
  if (!row.policyQuals.some((policy) => settingsReadBy(policy).includes(guc))) {
    emitIsthmusEvent('guard.rls_guc_name', {
      metadata: { plane: relation.plane, relation: relation.relation, declared: guc, found: '' },
    })
    throw new IsolationConfigException(
      `Relation "${relation.relation}" on the "${relation.plane}" plane has ${row.policyCount} ` +
        `policy/policies and not one of them reads "${guc}", the transaction setting this plane ` +
        `declares and sol sets. Nothing ties a row on this relation to the tenant whose request is ` +
        `reading it, so the policy separates nothing and a sweep across every tenant is one query ` +
        `away. Re-run the "${installerOf(relation.plane)}" migration, or remove a host override ` +
        `that renamed the setting away from what the policies read.`
    )
  }
}

/**
 * Every derived relation carries its policy, or the boot fails naming the first one that does not.
 *
 * WHAT IT USED TO READ WAS A CLAIM AND IT NOW READS A DERIVATION, which is ISO-05 in one sentence.
 * `isolation.rowScopeRls: true` was the operator ASSERTING they had run the
 * `enable_rls_tenant_isolation` migration, and the tables it was checked over were
 * `isolation.rowScopeTables`, a list the same operator hand-wrote. Both are gone. The subject is now
 * the set ISO-05 derives from the models' own declarations and the active driver's `protection`, so
 * there is no claim to trust and no list to forget a table from, and the relations each carry the
 * tenant column their own model declared rather than sharing one the configuration named.
 *
 * ISO-07 MOVED THE DECISION AND LEFT THIS FUNCTION THE REFUSALS. The six facts a row predicate needs
 * are `verdictOf`'s now, because the probe returns a total function rather than an array; what is
 * here is the consumption, a closed `switch` over `verdict.kind` with `assertNever` in the default,
 * so a fourth verdict breaks this consumer rather than falling through it. `not-found` is a FAILURE
 * and ISO-07's fail posture says why: a relation that was declared and cannot be found is either a
 * typo or a relation kind the probe does not cover, and both are reasons to stop.
 *
 * ISO-08's SECOND READER IS THE LINE AFTER THE `protected` ARM, and the ordering is deliberate.
 * `assertPolicyGucAgrees` is ISO-09's catalog guard and it asks a different question from the
 * verdict: not "does this relation carry a policy" but "does the policy read the setting sol sets".
 * A relation with no policy at all has nothing for it to read, and a refusal naming the setting
 * would be the wrong sentence to hand an operator who has not run the migration, so the verdict goes
 * first and this reads the row the `protected` arm carries.
 *
 * WHERE THE ROLE READER DISCRIMINATES, which has to be said somewhere rather than left implied: the
 * comparison runs on every boot and its outcome CHANGES only for a relation whose policies are all
 * restricted to roles this connection does not hold. Both shipped stubs create their policy with no
 * `TO` clause, so `polroles` is `{0}`, the grant is public and the branch is satisfied for free. Sol
 * ships no role-restricted policy, so on a sol-only host that reader is total and never
 * discriminates. The production path that enters the branch is a satellite's migration and it is a
 * named one, Conto's two deliberately role-restricted policies. Stating it the other way, as though
 * sol alone exercised it, is the eleventh form of the inert guard and is the claim core made about
 * `pluginScope.run`, the member wave 5 deleted with the scope it entered: that predicate was read by
 * three live controls and written by nobody, which is the shape this paragraph exists to avoid
 * repeating here.
 */
export function assertRowScopeRlsPresent(
  report: RlsCatalogReport,
  relations: readonly ProtectedRelation[]
): void {
  for (const relation of relations) {
    const entry = PLANE_ROW_SCOPE[relation.plane]
    const migration = entry.rowScope ? entry.installedBy : '<none>'
    const verdict = report.verdictFor(relation)
    switch (verdict.kind) {
      case 'not-found':
        throw new IsolationConfigException(
          `Relation "${relation.relation}" is derived as per-tenant on the "${relation.plane}" ` +
            `plane by model ${relation.model}, and the RLS catalog probe did not find it. Either ` +
            `the relation does not exist in this schema, or its relation kind is outside ` +
            `PROBED_RELKINDS (${PROBED_RELKINDS.join(', ')}), or the "${migration}" migration did ` +
            `not create its policy. sol derived this relation from the model's own declarations, so ` +
            `the fix is in the migration rather than in a list. Not finding a relation is a FAILURE ` +
            `and never a pass: an absent row and a row with no policy used to be the same answer.`
        )
      case 'unprotected':
        throw new IsolationConfigException(
          `Relation "${relation.relation}" on the "${relation.plane}" plane, derived from model ` +
            `${relation.model}: ${verdict.missing.join('; ')}. Run the "${migration}" migration so ` +
            `every derived relation on this plane carries its policy, or move the model off the plane.`
        )
      case 'protected':
        if (entry.rowScope) assertPolicyGucAgrees(relation, verdict.row, entry.guc)
        break
      default:
        return assertNever(verdict, 'RLS catalog verdict')
    }
  }
}

/**
 * ISO-05's third fail state: a plane whose wall is armed and whose derived set is empty.
 *
 * THE FUNCTION SURVIVES ISO-05 AND ITS SUBJECT DOES NOT, which is the invariant's own wording, "it is
 * the reason the function survives the change rather than being published as a name with no subject".
 * What it used to assert was that `isolation.rowScopeTables` was non-empty whenever
 * `isolation.rowScopeRls` was true, and it existed because an empty list used to SKIP the probe
 * (`if (tables.length > 0)`), so the claim reported protected while nothing was checked. Both the
 * list and the flag are gone. The predicate underneath them is the one worth keeping, and ISO-05
 * states it over the derived set instead: a plane the active driver declares `row-scope` for, whose
 * `installedBy` migration the ledger says is applied, that derives ZERO relations is a boot failure
 * naming the plane, because a wall with nothing behind it is a host that armed a backstop and
 * declared no relation for it to protect.
 *
 * WHAT THE SUBJECT COSTS AND WHY IT IS STILL HERE, because this is the branch ISO-05's history turns
 * on and a reader deserves it in one place. The audit of 2026-09-14 re-scoped this check off the
 * backoffice plane, on the ground that under ISO-09's default install every fresh host applies the
 * backoffice migration before declaring a single per-tenant model, so failing on an empty set would
 * fail every install. The cross-tenant review of 2026-09-16 then measured that false: WRM-11 keeps
 * sol's own `tenant_audit_logs` and `worm_ledger` on the shared plane as per-tenant relations, so a
 * fresh host derives at least two. The hardening of 2026-09-17 withdrew the re-scoping, and its own
 * closing round made it say what the withdrawal did not buy: the restored branch fires on the same
 * predicate nothing enters, so an unreachable report was replaced by an unreachable refusal. It is
 * kept as a TOTAL read over the derivation with an empty subject today, written here as defence in
 * depth rather than as a control anybody relies on, and it becomes reachable again the day a decision
 * moves those two relations off the shared plane.
 *
 * Pure, so the provider's boot path stays unit-testable: the caller derives the set and the armed
 * planes and this decides.
 */
export function assertRowScopeTablesDeclared(
  relations: readonly ProtectedRelation[],
  armedPlanes: readonly Plane[]
): void {
  for (const plane of armedPlanes) {
    if (relations.some((relation) => relation.plane === plane)) continue
    const entry = PLANE_ROW_SCOPE[plane]
    const migration = entry.rowScope ? entry.installedBy : '<none>'
    throw new IsolationConfigException(
      `The "${plane}" isolation plane is walled by row-level security and derives no relation to ` +
        `protect. The active driver declares backstop "row-scope" for it and the migration ` +
        `"${migration}" is in the applied-migration ledger, so the policies exist and no model ` +
        `declares a relation behind them. That is a wall with nothing behind it, and the two states ` +
        `it used to be indistinguishable from are "protected" and "nothing was checked". Declare ` +
        `the per-tenant models on this plane (ISO-01's \`static plane\` and \`static scope\`, and ` +
        `\`registerModel\`), or roll back the "${migration}" migration so the plane is honestly ` +
        `unarmed.`
    )
  }
}

/**
 * Impure companion: read the RLS catalog state for `tables` in `schema`, and the roles the
 * connection holds, from the given Lucid connection.
 *
 * TWO READS AND ONE CALL, which is ISO-08's "issued on the same connection the probe runs on, at the
 * same boot phase" made structural rather than conventional. A caller cannot obtain the rows without
 * the role set, so the role comparison in {@link assertRowScopeRlsPresent} can never be handed a
 * role set read somewhere else, against a different `current_user`, or defaulted to empty by a
 * caller who did not know it had to ask.
 *
 * ISO-07 TURNED THE RETURN INTO A REPORT, so there is no collection at the call site whose emptiness
 * could be read as a pass and no rows array reachable through what this hands back. The two reads and
 * the one call survive that change unaltered, and the roles are closed over by the report rather than
 * carried on it, which is what leaves `verdictFor` as its only accessor.
 *
 * Kept separate from {@link assertRowScopeRlsPresent} so the decision stays unit-testable; the
 * provider boot probe pairs them.
 */
export async function probeRlsCatalog(
  db: { connection(name: string): { rawQuery(sql: string, bindings?: unknown[]): Promise<any> } },
  connectionName: string,
  schema: string,
  tables: string[],
  scopeColumn: string,
  relkinds: readonly ProbedRelkind[] = PROBED_RELKINDS
): Promise<RlsCatalogReport> {
  const connection = db.connection(connectionName)
  const catalog = await connection.rawQuery(CATALOG_SQL, [
    scopeColumn,
    schema,
    [...relkinds],
    tables,
  ])
  const roles = await connection.rawQuery(HELD_ROLES_SQL)
  const rawRows = (catalog.rows ?? catalog) as Array<Record<string, unknown>>
  const rawRoles = (roles.rows ?? roles) as Array<Record<string, unknown>>
  return buildReport(
    rawRows.map(decodeCatalogRow),
    rawRoles.map((entry) => String(entry.rolname))
  )
}

/**
 * ISO-15's layer-one statement: every privileged fact the engine controls of this document rest on.
 *
 * CARRIED VERBATIM from `_evidence/hardening-2026-09-17/engine/e1_iso15_allowlist.mjs`, where every
 * one of these reads was run as a runtime role against PostgreSQL 17.3 and returns what the check
 * needs (**Observed**: [K1] clean on the fixture as this document requires it, [K2] naming every
 * relation with the runtime role made a member of the owner, and [K3] that membership being the whole
 * backstop gone). An edit that reformats this statement is an edit to the thing the evidence is about.
 *
 * `current_user` IS NEVER SCHEMA-QUALIFIED. `pg_catalog.current_user` parses as a table reference and
 * raises `42P01`, which is the error the first version of these reads made [E5-T10]: every read here
 * qualifies its FUNCTIONS and leaves its keywords bare.
 *
 * THE FUNCTION READ HERE COVERS TWO SCHEMAS AND AXIS 4 COVERS EVERY SCHEMA, which is not a
 * duplication. This one is layer one asking whether a definer function in the planes' own schemas is
 * owned by the serving role or by a bypassing role; axis 4 is the widening of 2026-09-17, made because
 * the narrow form was a live bypass: a definer function owned by a `BYPASSRLS` role in a schema
 * neither plane reads, executable because PostgreSQL grants `EXECUTE` on a new function to `PUBLIC`
 * with no `GRANT` anybody writes, reads every tenant's rows past `FORCE` while every read below
 * answers clean [E1-4b, E1-4c, E1-4d].
 */
const RUNTIME_ROLE_SQL = `WITH subject AS (
  SELECT ?::regclass[] AS relations, ?::regnamespace[] AS schemas,
         ?::text[] AS ledger, ?::text[] AS privileges
)
SELECT
  r.rolsuper AS "connectionIsSuperuser",
  r.rolbypassrls AS "connectionBypassesRls",
  r.rolreplication AS "connectionCanReplicate",
  ARRAY(SELECT c.oid::regclass::text FROM pg_class c
        WHERE c.oid = ANY (s.relations) AND pg_has_role(current_user, c.relowner, 'MEMBER')
        ORDER BY 1) AS "relationsOwnedByConnection",
  ARRAY(SELECT c.oid::regclass::text FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner
        WHERE c.oid = ANY (s.relations) AND (o.rolsuper OR o.rolbypassrls)
        ORDER BY 1) AS "relationsWithBypassingOwner",
  ARRAY(SELECT c.oid::regclass::text FROM pg_class c JOIN pg_roles o ON o.oid = c.relowner
        WHERE c.relnamespace = ANY (s.schemas) AND c.relkind IN ('v', 'm')
          AND (o.rolsuper OR o.rolbypassrls)
        ORDER BY 1) AS "viewsWithBypassingOwner",
  ARRAY(SELECT p.oid::regprocedure::text FROM pg_proc p JOIN pg_roles o ON o.oid = p.proowner
        WHERE p.pronamespace = ANY (s.schemas)
          AND (pg_has_role(current_user, p.proowner, 'MEMBER') OR o.rolsuper OR o.rolbypassrls)
        ORDER BY 1) AS "functionsOwnedByConnectionOrBypassing",
  ARRAY(SELECT n.nspname::text FROM pg_namespace n
        WHERE n.oid = ANY (s.schemas) AND has_schema_privilege(current_user, n.oid, 'CREATE')
        ORDER BY 1) AS "schemasTheConnectionCanCreateIn",
  ARRAY(SELECT b.rolname::text FROM pg_roles b
        WHERE (b.rolsuper OR b.rolbypassrls) AND b.rolname <> current_user
          AND pg_has_role(current_user, b.oid, 'MEMBER')
        ORDER BY 1) AS "bypassingRolesTheConnectionCanBecome",
  ARRAY(SELECT l.rel || ':' || p.priv FROM unnest(s.ledger) AS l(rel)
        CROSS JOIN unnest(s.privileges) AS p(priv)
        WHERE has_table_privilege(current_user, l.rel, p.priv)
        ORDER BY 1) AS "ledgerPrivilegesTheConnectionHolds",
  ARRAY(SELECT p.rolname::text FROM pg_roles p
        WHERE p.rolname IN ('pg_execute_server_program', 'pg_read_server_files', 'pg_write_server_files')
          AND pg_has_role(current_user, p.oid, 'MEMBER')
        ORDER BY 1) AS "osReachingRolesTheConnectionHolds"
FROM pg_roles r CROSS JOIN subject s WHERE r.rolname = current_user`

/** Axis 6's first half, which `pg_roles` projects for `setdatabase = 0` only [E1-5f]. */
const ROLCONFIG_SQL = `SELECT r.rolconfig FROM pg_catalog.pg_roles r WHERE r.rolname = current_user`

// ISO-16's boot read: the engine's own version integer and the privilege vocabulary it accepts, asked
// on the same connection and in the same phase as ISO-15's axes. `engine_baselines.ts` is the record
// this is compared against and `unpublished/runtime_role_verdict.ts` is where the refusal lives.
//
// NO MARKER HERE, AND THE ABSENCE IS A NAMED GAP RATHER THAN AN OVERSIGHT. ISO-16's `Anchors` field
// declares a `record` and a `spec` and nothing for the boot read, so a marker on this read would be
// one `check-anchors.mjs` refuses in its other direction, a marker no declaration asks for. Giving the
// invariant a `derivation` anchor is the right fix and it edits an invariant body, which owes a
// behaviour-only closing round under `00-foundation.md`'s rules 14 and 15; it is owed rather than done
// quietly here.
/**
 * `server_version_num` as the engine reports it.
 *
 * `current_setting` and not `version()`, because the string that function returns carries the build
 * triplet and whatever suffix the distribution added, and a major parsed out of it is a parse of
 * somebody's packaging. This setting is an integer the engine computes itself.
 */
const SERVER_VERSION_SQL = `SELECT current_setting('server_version_num') AS server_version_num`

/**
 * One candidate privilege name, tried against a relation every cluster has.
 *
 * THE RESULT IS NOT THE ANSWER, which is the thing to understand about this statement: whether the
 * serving role holds `SELECT` on `pg_class` is of no interest here. What is being read is whether the
 * engine KNOWS the name, because `has_table_privilege` raises `22023` on one it does not, and that
 * raise is the trial's signal. `pg_catalog.pg_class` is the subject rather than one of the ledger
 * relations so that the vocabulary is derived before the subject is known and so a host with an empty
 * ledger still derives one.
 */
const TABLE_PRIVILEGE_TRIAL_SQL = `SELECT has_table_privilege(current_user, 'pg_catalog.pg_class'::regclass, ?) AS held`

// @sol-invariant ISO-15 derivation
// ISO-15's boot read: the facts about the serving role, asked of the engine on every connection the
// application serves with. The verdict over them is `unpublished/runtime_role_verdict.ts`.
/**
 * Read ISO-15's two layers on one serving connection.
 *
 * SIX STATEMENTS AND NOT ONE, which diverges from ISO-15's "in the same catalog query ISO-06 already
 * issues" and is the honest shape of it. The invariant's sentence is about cost and about one
 * `current_user`: a role set read on another connection answers about another role, which is the
 * mistake ISO-08 closed by returning two reads from one call. Both properties survive here, because
 * this function takes a connection NAME and issues every statement on it, so a caller cannot combine
 * facts read from two connections. What does not survive is the single round trip, and the reason is
 * that the observed sets have different shapes, different parameters and different cardinalities: one
 * statement returning all of them would be a union of six unrelated projections, which is harder to
 * read and harder to compare against the evidence that measured each one separately.
 *
 * AXIS 5 IS NOT READ HERE, and the absence is a row in `isolation-axis.debt.json` rather than a gap in
 * this function. See `runtime_role_shape.ts` for the user's decision of 2026-11-03 and for what it
 * costs, which is the one measured bypass neither layer reaches without it.
 */
export async function probeRuntimeRoleShape(
  db: { connection(name: string): { rawQuery(sql: string, bindings?: unknown[]): Promise<any> } },
  connectionName: string,
  subject: {
    readonly relations: readonly string[]
    readonly schemas: readonly string[]
    readonly ledger: readonly string[]
  }
): Promise<RuntimeRoleFacts> {
  const connection = db.connection(connectionName)
  const rows = async (
    sql: string,
    bindings?: unknown[]
  ): Promise<Array<Record<string, unknown>>> => {
    const result = await connection.rawQuery(sql, bindings)
    return (result.rows ?? result) as Array<Record<string, unknown>>
  }

  // ISO-16, FIRST, because layer one's ledger read needs its answer. The version is read here rather
  // than in a phase of its own for the reason ISO-15's own reads are: a fact read on another
  // connection is a fact about another cluster, and this function takes a connection NAME and issues
  // every statement on it, so a caller cannot combine two engines' answers.
  const [version] = await rows(SERVER_VERSION_SQL)
  const serverVersionNum = Number(version?.server_version_num)
  if (!Number.isInteger(serverVersionNum) || serverVersionNum <= 0) {
    // The same refusal shape as the missing `pg_roles` row below: a read that will not answer is not
    // a cluster with no version. `server_version_num` is a GUC every PostgreSQL has, so no row or an
    // unparseable one means the read did not happen.
    throw new IsolationConfigException(
      `ISO-16's boot read did not return an integer server_version_num on connection ` +
        `"${connectionName}" (got ${JSON.stringify(version?.server_version_num)}). That setting ` +
        `exists on every PostgreSQL, so this is a read that did not happen rather than an engine ` +
        `with no version, and sol refuses rather than adjudicating against a number it invented.`
    )
  }

  // ISO-16's trial. One statement per candidate and the failure caught, because the engine ABORTS on
  // an unknown privilege name rather than returning false: a single statement over the whole array
  // would raise `22023` on the first name this major does not know and take the five it does with it.
  // The cost is one round trip per candidate, once, at boot.
  const tablePrivilegesAccepted: string[] = []
  for (const candidate of TABLE_PRIVILEGE_CANDIDATES) {
    try {
      await rows(TABLE_PRIVILEGE_TRIAL_SQL, [candidate])
      tablePrivilegesAccepted.push(candidate)
    } catch (error) {
      // ONLY THE ENGINE'S OWN REFUSAL IS AN ANSWER, which is the second half of finding 1 of the
      // round of 2026-11-06 and the reason the first half went unseen for a day. A bare `catch {}`
      // here folded two states into one: "this major does not know this privilege name", which is
      // the answer the trial is asking for, and "this statement never reached the engine", which is
      // a defect in sol. The statement above carried a `$1` knex has never substituted, so every one
      // of the six candidates threw a JS `Error` before any socket was touched, this loop recorded
      // the vocabulary as EMPTY, and the verdict compared an empty set against the recorded one and
      // reported on an engine nobody had asked anything. That is this bundle's own R6 shape inside
      // the probe written to refuse it.
      //
      // `22023` is `invalid_parameter_value`, which is what PostgreSQL raises for an unrecognised
      // privilege type, and it is the only outcome that means what the comment below says. Anything
      // else, a JS error with no `code` among them, is re-thrown so a read that did not happen is
      // never reported as a cluster that answered.
      // THROUGH WRM-09's PARSER AND NOT OFF A CAST, which is what this line was: a
      // `(error as { code?: unknown })?.code !== '22023'` whose SQLSTATE lived in no vocabulary and
      // whose cast asserted a shape it did not check. `parsePgError` answers `not-pg` for a JS error
      // with no code, so the re-throw this comment promises is the same re-throw, reached by a
      // discrimination instead of by a comparison that `undefined !== '22023'` happened to satisfy.
      const parsed = parsePgError(error)
      if (parsed.kind !== 'pg' || parsed.sqlstate !== PG_SQLSTATE.invalidParameterValue) throw error
      // The name is one this engine does not know. That is the trial's answer and not an error: the
      // count comparison in the verdict is what decides whether the answer is the expected one.
    }
  }

  // Layer one. The four bindings are the relation subject, the two plane schemas, the ledger and the
  // privilege vocabulary the trial just derived, so the subject travels as data and this statement
  // carries no name of its own. They are bound once into a `subject` CTE and read back as `s.*`,
  // because two of the four are needed in more than one place; see the note on
  // `TENANT_KEY_DERIVATION_SQL` for why `$1` is not a placeholder knex has ever substituted.
  const [one] = await rows(RUNTIME_ROLE_SQL, [
    [...subject.relations],
    [...subject.schemas],
    [...subject.ledger],
    tablePrivilegesAccepted,
  ])
  if (!one) {
    // A READ THAT WILL NOT ANSWER IS A REFUSAL, on the same footing as the ledger read in
    // `verify_row_scope_backstop.ts`: `pg_roles` carries a row for every role that can log in, so no
    // row for `current_user` means the read did not happen rather than that the role is clean, and
    // conflating the two is the R6 shape this bundle is named after.
    throw new IsolationConfigException(
      `ISO-15's boot read returned no row for current_user on connection "${connectionName}". ` +
        `pg_roles carries a row for every role that can log in, so this is a read that did not ` +
        `happen rather than a role with no privileges, and sol refuses rather than reporting clean.`
    )
  }

  const list = (key: string): readonly string[] => {
    const value = one[key]
    return Array.isArray(value) ? value.map((item) => String(item)) : []
  }

  // Axis 1, over the three role catalogs. The column LIST comes from `pg_attribute` and the VALUES
  // from `pg_roles`, because `pg_attribute` is readable to any role while `pg_authid`'s rows are not
  // [E5-T9].
  const columnsOf = async (relation: string): Promise<readonly string[]> =>
    (await rows(RUNTIME_ROLE_SHAPE.axis1.sql, [relation])).map((row) => String(row.column_name))
  const roleColumns = [
    ...new Set([
      ...(await columnsOf('pg_catalog.pg_authid')),
      ...(await columnsOf('pg_catalog.pg_roles')),
    ]),
  ].sort()
  const authMemberColumns = [...(await columnsOf('pg_catalog.pg_auth_members'))].sort()

  // Axis 2, filtered by reachability itself rather than by a property of the target, which is the
  // defect in the form layer one uses.
  const memberships = (await rows(RUNTIME_ROLE_SHAPE.axis2.sql)).map((row) => ({
    roleName: String(row.role_name),
    canSetRole: row.can_set_role === true,
  }))

  // Axis 3, by OID, because PostgreSQL 14 removed the pinned-dependency rows and the semantic read
  // answers the empty set on 17.3 [E5-T1].
  const pinnedRoles = (await rows(RUNTIME_ROLE_SHAPE.axis3.sql)).map((row) => String(row.role_name))

  // Axis 4, in every schema.
  const definerFunctions = (await rows(RUNTIME_ROLE_SHAPE.axis4.sql)).map((row) => ({
    signature: String(row.signature),
    proconfig: row.proconfig === null || row.proconfig === undefined ? '' : String(row.proconfig),
  }))

  // Axis 6, both halves, because a boot that read `rolconfig` alone is blind to the per-database
  // default, which is settable by a non-superuser on itself and takes effect on the next session
  // [E1-5f, E1-5g, E1-5h].
  const settingNames = new Set<string>()
  for (const row of await rows(ROLCONFIG_SQL)) {
    for (const pair of toStringArray(row.rolconfig)) settingNames.add(settingNameOf(pair))
  }
  for (const row of await rows(RUNTIME_ROLE_SHAPE.axis6.sql)) {
    for (const pair of toStringArray(row.setconfig)) settingNames.add(settingNameOf(pair))
  }

  return {
    connectionIsSuperuser: one.connectionIsSuperuser === true,
    connectionBypassesRls: one.connectionBypassesRls === true,
    connectionCanReplicate: one.connectionCanReplicate === true,
    relationsOwnedByConnection: list('relationsOwnedByConnection'),
    relationsWithBypassingOwner: list('relationsWithBypassingOwner'),
    viewsWithBypassingOwner: list('viewsWithBypassingOwner'),
    functionsOwnedByConnectionOrBypassing: list('functionsOwnedByConnectionOrBypassing'),
    schemasTheConnectionCanCreateIn: list('schemasTheConnectionCanCreateIn'),
    bypassingRolesTheConnectionCanBecome: list('bypassingRolesTheConnectionCanBecome'),
    ledgerPrivilegesTheConnectionHolds: list('ledgerPrivilegesTheConnectionHolds'),
    osReachingRolesTheConnectionHolds: list('osReachingRolesTheConnectionHolds'),
    roleColumns,
    authMemberColumns,
    memberships,
    pinnedRoles,
    definerFunctions,
    roleSettingNames: [...settingNames].sort(),
    serverVersionNum,
    tablePrivilegesAccepted,
  }
}

// ISO-17's boot read: one catalog query per plane, over the relations the subject declares. The body
// is carried in `tenant_keys.ts` from the evidence that measured it, `deriveReferenceFindings` is the
// verdict over these rows, and `scripts/check-tenant-keys.mjs` holds the body against that evidence.
/**
 * Read every reference, unique key and exclusion constraint ISO-17 has something to say about.
 *
 * ONE READ PER PLANE AND NOT ONE FOR THE FLEET, because the statement resolves a declared relation
 * name against a SCHEMA and the two planes live in two. Passing the shared plane's schema with the
 * tenant plane's relations would resolve every one of them to `NULL`, which the derivation reports as
 * `declared-relation-missing` rather than refusing: a read that silently found nothing would be this
 * whole invariant answering green on a host that has the defect, which is the same failure its own
 * closing round measured about `search_path`.
 *
 * The three arrays travel as bindings rather than as a table, which is the one substitution this
 * package makes to the measured body beside binding the schema. The rows come back untyped on
 * purpose: `deriveReferenceFindings` is what gives them a kind, and it refuses a kind the vocabulary
 * does not declare rather than letting an undeclared finding reach a boot as an advisory.
 */
export async function probeTenantKeys(
  db: { connection(name: string): { rawQuery(sql: string, bindings?: unknown[]): Promise<any> } },
  connectionName: string,
  schema: string,
  subject: DeclaredSubject
): Promise<readonly { readonly finding?: unknown; readonly obj?: unknown }[]> {
  const result = await db
    .connection(connectionName)
    // FIVE BINDINGS, IN THE ORDER THE PLACEHOLDERS APPEAR, and the schema is the first AND the last
    // because the statement needs it in the `resolved` CTE and again in `universe`. See that
    // statement's docblock for why a positional repeat was chosen over a CTE that binds once, and
    // for what holds the order: knex refuses a list whose length does not match the `?` count, so
    // dropping one of these is a red run and not a silent mis-binding.
    .rawQuery(TENANT_KEY_DERIVATION_SQL, [
      schema,
      [...subject.relations],
      [...subject.tenantColumns],
      [...subject.tenantNulls],
      schema,
    ])
  return (result.rows ?? result) as readonly {
    readonly finding?: unknown
    readonly obj?: unknown
  }[]
}
/**
 * ISO-17's boot read, carried verbatim from the evidence but for the two substitutions above.
 *
 * IT TAKES FIVE BINDINGS AND NOT FOUR, AND THE SCHEMA IS BOUND TWICE, which is finding 1 of the
 * round of 2026-11-06. The placeholders were written `$1` to `$4`, and `$n` is PostgreSQL's
 * placeholder syntax and not knex's: knex substitutes `?` and `:name` only
 * (`knex/lib/formatter/rawFormatter.js`), counts what it substituted, and throws
 * `Expected 4 bindings, saw 0` before a socket is touched. So this statement could not run at all,
 * and nor could the three others in its class.
 *
 * SO THE ORDER OF THE BINDINGS IS PART OF THE STATEMENT: the schema, the declared relation names,
 * their tenant columns, their ISO-14 meanings, and the schema again, because `?` is positional and
 * the schema is needed in two places. A `subject` CTE binding each value once would be proof against
 * a reordering of the CTEs, which this shape is not, and it was deliberately not taken here:
 * `check-tenant-keys.mjs` re-derives this body from the measured evidence by applying the
 * substitutions it lists, so the smaller the licensed difference the more that gate proves. A
 * restructured query would make "carried verbatim" a much weaker claim. What guards the order
 * instead is knex's own count, which refuses a binding list of the wrong length, and the named list
 * in that gate. `RUNTIME_ROLE_SQL` above, which no gate re-derives, does use the CTE.
 *
 * One read over two hundred relations, 799 constraints and 600 indexes cost of
 * the order of a tenth of a second on one warm machine, beside ISO-06's probe and ISO-15's six axes,
 * and the design quotes the order rather than the figure.
 */
export const TENANT_KEY_DERIVATION_SQL = `
WITH RECURSIVE resolved AS (
  -- Qualified with the schema and never left to search_path: ISO-15 empties search_path for the
  -- duration of its own axes, and an unqualified to_regclass there resolves every declared name to
  -- NULL, which is this whole read answering silently green on a host with a crossing reference.
  SELECT relname,
         to_regclass(CASE WHEN strpos(relname, '.') > 0 THEN relname ELSE (? || '.' || relname) END) AS relid,
         tenant_col, tenant_null
    FROM unnest(?::text[], ?::text[], ?::text[])
           AS sol_declared(relname, tenant_col, tenant_null)
),
family(root, relid, tenant_col, tenant_null) AS (
  SELECT r.relid, r.relid, r.tenant_col, r.tenant_null FROM resolved r WHERE r.relid IS NOT NULL
  UNION ALL
  SELECT f.root, i.inhrelid, f.tenant_col, f.tenant_null FROM family f JOIN pg_inherits i ON i.inhparent = f.relid
),
per_tenant AS (
  SELECT f.*, a.attnotnull AS tenant_not_null, c.relkind
    FROM family f
    JOIN pg_class c ON c.oid = f.relid
    LEFT JOIN pg_attribute a ON a.attrelid = f.relid AND a.attname = f.tenant_col
   WHERE f.tenant_col IS NOT NULL
),
universe AS (
  SELECT c.oid, c.oid::regclass::text AS obj FROM pg_class c
   WHERE c.relnamespace = ?::regnamespace AND c.relkind IN ('r', 'p')
),
-- Every unique index on a per-tenant relation whose key a caller can collide with. This is an
-- INVENTORY and not a refusal: a key that is fleet-wide on purpose, a provider's id or an
-- idempotency key, is indistinguishable in the catalog from one that forgot the tenant.
uniq AS (
  SELECT f.relid, i.indexrelid::regclass::text AS obj,
         (SELECT bool_or(a.attname = f.tenant_col)
            FROM generate_series(0, i.indnkeyatts - 1) AS s
            JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[s]) AS carries_tenant,
         (SELECT bool_or(i.indkey[s] = 0) FROM generate_series(0, i.indnkeyatts - 1) AS s) AS has_expression,
         -- A surrogate key is the PRIMARY key whose caller-supplied part is one engine-generated
         -- column. The partition columns do not count against it: a partitioned table's primary key
         -- must contain them, so requiring one column outright printed one line per partition, on a
         -- daily-partitioned relation one more every day.
         (i.indisprimary
          AND EXISTS (
            SELECT 1 FROM pg_attribute a
              LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
             WHERE a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
               AND (a.attidentity IN ('a', 'd')
                 OR pg_get_expr(ad.adbin, ad.adrelid) ~ '^(nextval[(]|gen_random_uuid[(][)]|uuidv7[(][)])'))
          AND NOT EXISTS (
            SELECT 1 FROM generate_series(1, i.indnkeyatts - 1) AS s
             WHERE NOT EXISTS (
               SELECT 1 FROM pg_partitioned_table pt
                WHERE pt.partrelid = i.indrelid
                  AND i.indkey[s] = ANY (pt.partattrs::int2[]))
               AND NOT EXISTS (
               SELECT 1 FROM pg_inherits inh
                 JOIN pg_partitioned_table pt2 ON pt2.partrelid = inh.inhparent
                WHERE inh.inhrelid = i.indrelid
                  AND i.indkey[s] = ANY (pt2.partattrs::int2[])))) AS surrogate,
         i.indisvalid,
         (has_table_privilege(current_user, i.indrelid, 'INSERT')
          OR has_table_privilege(current_user, i.indrelid, 'UPDATE')) AS collidable
    FROM per_tenant f
    JOIN pg_index i ON i.indrelid = f.relid AND i.indisunique
),
fk AS (
  SELECT c.conname::text AS obj, c.convalidated, c.confdeltype, c.confupdtype,
         child.tenant_not_null AND parent.tenant_not_null AS both_not_null,
         child.tenant_null AS child_meaning,
         parent.relkind AS parent_relkind, child.relkind AS child_relkind,
         (SELECT bool_or(ac.attname = child.tenant_col)
            FROM generate_subscripts(c.conkey, 1) AS s
            JOIN pg_attribute ac ON ac.attrelid = c.conrelid AND ac.attnum = c.conkey[s]) AS child_carries,
         (SELECT bool_and((ac.attname = child.tenant_col) = (ap.attname = parent.tenant_col))
            FROM generate_subscripts(c.conkey, 1) AS s
            JOIN pg_attribute ac ON ac.attrelid = c.conrelid AND ac.attnum = c.conkey[s]
            JOIN pg_attribute ap ON ap.attrelid = c.confrelid AND ap.attnum = c.confkey[s]) AS paired,
         (to_jsonb(c) ->> 'confdelsetcols') AS del_set_cols,
         array_length(c.conkey, 1) AS key_width,
         (SELECT a.attnum FROM pg_attribute a
           WHERE a.attrelid = c.conrelid AND a.attname = child.tenant_col) AS child_col_attnum
    FROM pg_constraint c
    JOIN per_tenant child ON child.relid = c.conrelid
    JOIN per_tenant parent ON parent.relid = c.confrelid
   WHERE c.contype = 'f'
     -- A partition inherits its parent's constraint as a row of its own, so without this the same
     -- constraint is read once per partition and the partitioned case is judged as a plain one.
     AND c.conparentid = 0
),
-- The shape the only cascade sol ships already has: a relation nobody declared, referencing a
-- declared per-tenant relation. Its rows belong to a tenant through their parent and no column says
-- so, which is section 7's decision 1, and until that lands nothing else in this document sees it.
fk_from_undeclared AS (
  SELECT c.conname::text AS obj
    FROM pg_constraint c
    JOIN universe u ON u.oid = c.conrelid
    JOIN per_tenant parent ON parent.relid = c.confrelid
   WHERE c.contype = 'f'
     AND NOT EXISTS (SELECT 1 FROM family f WHERE f.relid = c.conrelid)
),
-- And the same reference read from the other end: a declared per-tenant child naming a parent that
-- nothing declared, so nothing knows whether that parent's rows belong to a tenant.
fk_to_undeclared AS (
  SELECT c.conname::text AS obj
    FROM pg_constraint c
    JOIN per_tenant child ON child.relid = c.conrelid
    JOIN universe u ON u.oid = c.confrelid
   WHERE c.contype = 'f'
     AND NOT EXISTS (SELECT 1 FROM family f WHERE f.relid = c.confrelid)
),
exc AS (
  SELECT c.conname::text AS obj,
         (SELECT bool_or(a.attname = f.tenant_col AND op.oprname = '=')
            FROM generate_subscripts(c.conkey, 1) AS s
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[s]
            JOIN pg_operator op ON op.oid = c.conexclop[s]) AS carries_tenant_eq,
         (has_table_privilege(current_user, c.conrelid, 'INSERT')
          OR has_table_privilege(current_user, c.conrelid, 'UPDATE')) AS collidable
    FROM pg_constraint c
    JOIN per_tenant f ON f.relid = c.conrelid
   WHERE c.contype = 'x'
)
-- REFUSING kinds: a reference that can be written across the boundary, on a shape where the repair
-- exists. Everything else reports.
SELECT DISTINCT 'reference-without-tenant' AS finding, obj FROM fk
 WHERE both_not_null AND parent_relkind = 'r' AND child_relkind = 'r'
   AND (child_carries IS NOT TRUE OR paired IS NOT TRUE)
UNION ALL
-- An action that WRITES the tenant column, on the composite shape ISO-17 prescribes. The delete path
-- takes a column list and the UPDATE path does not: PostgreSQL refuses a column list on ON UPDATE with
-- 0A000, so any update action of that kind writes every referencing column, the tenant included, and
-- there is no spelling that keeps the action and protects the column. The two paths are therefore read
-- separately, which the first version did not do: it read the delete path's list as though it governed
-- both, so the repair this invariant recommends silenced the check that recommends it.
SELECT DISTINCT 'reference-action-writes-tenant', obj FROM fk
 WHERE child_carries AND key_width > 1
   AND (confupdtype IN ('n', 'd')
     OR (confdeltype IN ('n', 'd')
         AND (del_set_cols IS NULL OR del_set_cols = ''
              OR del_set_cols ~ ('(^|[^0-9])' || child_col_attnum || '([^0-9]|$)'))))
UNION ALL
-- REPORTING kinds.
SELECT 'declared-relation-missing', relname FROM resolved WHERE relid IS NULL
UNION ALL
-- A declared column the relation does not carry left every later test NULL, so a rename nobody
-- followed downgraded a refusal to a report. It is its own finding instead.
SELECT DISTINCT 'declared-column-missing', f.relid::regclass::text FROM per_tenant f WHERE f.tenant_not_null IS NULL
UNION ALL
SELECT DISTINCT 'relation-not-declared', u.obj FROM universe u
 WHERE NOT EXISTS (SELECT 1 FROM family f WHERE f.relid = u.oid)
UNION ALL
SELECT DISTINCT 'reference-from-undeclared-relation', obj FROM fk_from_undeclared
UNION ALL
SELECT DISTINCT 'reference-to-undeclared-relation', obj FROM fk_to_undeclared
UNION ALL
SELECT DISTINCT 'reference-tenant-nullable', obj FROM fk
 WHERE both_not_null IS NOT TRUE AND (child_carries IS NOT TRUE OR paired IS NOT TRUE)
UNION ALL
SELECT DISTINCT 'reference-partitioned', obj FROM fk
 WHERE (parent_relkind = 'p' OR child_relkind = 'p')
   AND (child_carries IS NOT TRUE OR paired IS NOT TRUE)
UNION ALL
-- The corpus's deliberate shape: a reference whose whole key IS the tenant column, where an action
-- that nulls it is the host detaching a row from a tenant on purpose. Reported and never refused.
SELECT DISTINCT 'reference-action-clears-tenant', obj FROM fk
 WHERE child_carries AND key_width = 1 AND child_meaning IS DISTINCT FROM 'unattributed'
   AND (confdeltype IN ('n', 'd') OR confupdtype IN ('n', 'd'))
UNION ALL
-- A cascade writes the tenant column by definition, and it is the one write of it that keeps a subtree
-- consistent rather than moving a row across a boundary. Reported, because the statement that reaches
-- it is the provisioning connection's and never a tenant's, and because a boot that passes must not be
-- read as saying no action writes the column.
SELECT DISTINCT 'reference-action-cascades-tenant', obj FROM fk
 WHERE child_carries AND key_width > 1 AND confupdtype = 'c'
UNION ALL
SELECT DISTINCT 'reference-not-validated', obj FROM fk WHERE convalidated IS FALSE
UNION ALL
SELECT DISTINCT 'unique-key-fleet-wide', obj FROM uniq
 WHERE collidable AND indisvalid AND NOT surrogate AND (carries_tenant IS NOT TRUE OR has_expression)
UNION ALL
SELECT DISTINCT 'unique-index-invalid', obj FROM uniq WHERE NOT indisvalid
UNION ALL
-- The line that decides whether the residual oracle over a surrogate key is arithmetic or guesswork.
-- The exemption above treats a sequence and a random default alike, which is right for exempting a
-- key from the inventory and wrong for telling an operator which relations are exposed, so the fact
-- is produced here rather than promised in prose.
SELECT DISTINCT 'surrogate-key-sequential', i.indexrelid::regclass::text
  FROM per_tenant f
  JOIN pg_index i ON i.indrelid = f.relid AND i.indisprimary
  JOIN pg_attribute a ON a.attrelid = i.indrelid AND a.attnum = i.indkey[0]
  LEFT JOIN pg_attrdef ad ON ad.adrelid = a.attrelid AND ad.adnum = a.attnum
 WHERE (a.attidentity IN ('a', 'd')
    OR pg_get_expr(ad.adbin, ad.adrelid) ~ '^nextval[(]')
   -- The root only: a partition carries the same key and naming each one is the per-partition noise
   -- this pass removed from the inventory one finding earlier.
   AND NOT EXISTS (SELECT 1 FROM pg_inherits inh WHERE inh.inhrelid = i.indrelid)
UNION ALL
SELECT DISTINCT 'exclusion-without-tenant-equality', obj FROM exc WHERE collidable AND carries_tenant_eq IS NOT TRUE
ORDER BY 1, 2`

/** The NAME half of a `name=value` setting pair, which is what axis 6 adjudicates. */
function settingNameOf(pair: string): string {
  const index = pair.indexOf('=')
  return (index < 0 ? pair : pair.slice(0, index)).trim()
}

/**
 * A PostgreSQL `text[]` as the driver hands it back, which is an array on one driver and a brace
 * string on another.
 *
 * Both spellings are read rather than one being assumed, because `rolconfig` and `setconfig` are the
 * two columns in this probe whose type is an array of text and no spec in this tree has yet exercised
 * the node driver's parsing of them. A value it cannot read becomes the empty list, which is safe in
 * the one direction that matters: axis 6's permitted set is empty, so an unparsed value CANNOT turn a
 * refusal into a pass, it can only fail to find a setting that is there. That residual is written here
 * rather than left for a reader to discover, and the fault-injection spec against a real engine is
 * what closes it.
 */
function toStringArray(value: unknown): readonly string[] {
  if (Array.isArray(value)) return value.map((item) => String(item))
  if (typeof value !== 'string') return []
  const trimmed = value.trim()
  if (!trimmed.startsWith('{') || !trimmed.endsWith('}')) return []
  const inner = trimmed.slice(1, -1).trim()
  return inner.length === 0 ? [] : inner.split(',').map((item) => item.replace(/^"|"$/g, ''))
}

/**
 * ISO-09's extension to `guard.rls_guc_name`: the plane functions, read from the catalog.
 *
 * `guard.rls_guc_name` cannot find the claim's name in a platform policy's qualifier, and that is not
 * a limitation of the read but a consequence of the design: a rendered platform policy names only the
 * check function, `(SELECT central.sol_platform_read_allowed('<grant>', '<relation>'))`, which is what
 * the review's run printed as `pg_policies` returns it. The claim's name lives in ONE database object
 * instead, which is section 7's decision 7 taken in its platform half, so the guard reads that
 * object's body.
 *
 * THREE FACTS PER FUNCTION AND EACH ONE IS A MUTANT THE REVIEW RAN. `prosecdef`, because a check
 * function that is not a definer reads the ledger as the CALLER, which the runtime role holds no
 * privilege on, so every claimed read would fail instead of being admitted. `proconfig`, because with
 * no `SET` clause an operator the runtime role defines in a schema it owns answers the grant check and
 * a session without the relation's grant reads the fleet [M7b]; with the path pinned it cannot
 * [N19b]. And the body of the claim function, because that is the one place the claim's name exists:
 * on an upgrade that renames it, every policy would keep calling a function reading a setting the
 * mints no longer write, and every read on the plane would return zero rows, fail-closed and silent,
 * which is precisely the failure this invariant exists to end.
 *
 * Both reads are **Observed** readable by the runtime role in section K of the review's run [K6, K7],
 * and the run also shows the path missing when a function drops it [M7c].
 */
const PLANE_FUNCTION_SQL = `SELECT p.proname::text AS name,
       p.prosecdef AS is_definer,
       COALESCE(pg_catalog.array_to_string(p.proconfig, ','), '') AS config,
       p.prosrc AS body
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
 WHERE n.nspname = ?
   AND p.proname = ANY(?)
 ORDER BY 1`

/**
 * Which functions each policy on these relations depends on, through `pg_depend`.
 *
 * STRUCTURAL AND NOT TEXTUAL, which is the half a qualifier comparison cannot do. A policy's
 * dependency on a function is a catalog row PostgreSQL maintains, so this read answers "what does this
 * policy actually call" without parsing SQL the engine has already rewritten. That matters because a
 * satellite writing its own policy function instead of calling the plane's is ISO-13's second weak
 * place, and it is exactly what this read sees: a policy depending on a function the plane did not
 * create is named and refused.
 */
const POLICY_DEPENDENCY_SQL = `SELECT c.relname::text AS relation,
       pol.polname::text AS policy,
       p.proname::text AS function_name,
       fn.nspname::text AS function_schema
  FROM pg_catalog.pg_policy pol
  JOIN pg_catalog.pg_class c ON c.oid = pol.polrelid
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_catalog.pg_depend d
    ON d.objid = pol.oid
   AND d.classid = 'pg_catalog.pg_policy'::pg_catalog.regclass
   AND d.refclassid = 'pg_catalog.pg_proc'::pg_catalog.regclass
  JOIN pg_catalog.pg_proc p ON p.oid = d.refobjid
  JOIN pg_catalog.pg_namespace fn ON fn.oid = p.pronamespace
 WHERE n.nspname = ?
   AND c.relname = ANY(?)
 ORDER BY 1, 2, 3`

/** What one plane function looks like in the catalog. */
export interface PlaneFunctionFacts {
  readonly name: string
  readonly isDefiner: boolean
  readonly config: string
  readonly body: string
}

/** One policy's dependency on one function, as `pg_depend` reports it. */
export interface PolicyFunctionDependency {
  readonly relation: string
  readonly policy: string
  readonly functionName: string
  readonly functionSchema: string
}

/** Read both halves on the connection the plane's relations live on. */
export async function probePlaneFunctions(
  db: { connection(name: string): { rawQuery(sql: string, bindings?: unknown[]): Promise<any> } },
  connectionName: string,
  centralSchema: string,
  planeSchema: string,
  relations: readonly string[]
): Promise<{
  readonly functions: readonly PlaneFunctionFacts[]
  readonly dependencies: readonly PolicyFunctionDependency[]
}> {
  const connection = db.connection(connectionName)
  const rowsOf = async (
    sql: string,
    bindings: unknown[]
  ): Promise<Array<Record<string, unknown>>> => {
    const result = await connection.rawQuery(sql, bindings)
    return (result.rows ?? result) as Array<Record<string, unknown>>
  }
  const functions = (
    await rowsOf(PLANE_FUNCTION_SQL, [centralSchema, [...PLATFORM_READ_FUNCTIONS]])
  ).map((row) => ({
    name: String(row.name),
    isDefiner: row.is_definer === true,
    config: String(row.config ?? ''),
    body: String(row.body ?? ''),
  }))
  const dependencies = (await rowsOf(POLICY_DEPENDENCY_SQL, [planeSchema, [...relations]])).map(
    (row) => ({
      relation: String(row.relation),
      policy: String(row.policy),
      functionName: String(row.function_name),
      functionSchema: String(row.function_schema),
    })
  )
  return { functions, dependencies }
}

/**
 * ISO-09's refusal over the plane's functions, and ISO-13's over the policies that call them.
 *
 * WHAT IT DOES NOT COMPARE IS THE QUALIFIER TEXT, and the reason is worth more than the comparison
 * would be. ISO-13's boot-level paragraph asks for every policy field "as `pg_policies` returns them,
 * the command, the permissiveness, the qualifier and the check", compared against the renderer's
 * output. The command and the permissiveness are robust and ISO-08's projection already carries them.
 * The qualifier is not: PostgreSQL rewrites what it stores, adding casts and parentheses the renderer
 * did not write, and the review measured its own output matching only because it read what that
 * cluster returned. A text comparison written here, against no engine, would refuse every real host
 * on a difference of punctuation, which is the gate that gets silenced. So the structural half is what
 * lands: `pg_depend` says which functions a policy calls, which is the fact the text was a proxy for,
 * and it cannot disagree with the engine because the engine maintains it. The field-by-field text diff
 * is owed to the fault-injection tier, where a real cluster can calibrate it, and that is where
 * ISO-13's guard field puts it.
 */
export function assertPlaneFunctionsAgree(
  probe: {
    readonly functions: readonly PlaneFunctionFacts[]
    readonly dependencies: readonly PolicyFunctionDependency[]
  },
  centralSchema: string,
  claim: string
): void {
  const found = new Map(probe.functions.map((fn) => [fn.name, fn]))

  for (const name of PLATFORM_READ_FUNCTIONS) {
    const fn = found.get(name)
    if (!fn) {
      emitIsthmusEvent('guard.rls_guc_name', {
        metadata: { plane: 'backoffice', relation: name, declared: claim, found: 'absent' },
      })
      throw new IsolationConfigException(
        `The platform plane function "${centralSchema}"."${name}" does not exist, and every ` +
          `platform policy ISO-13 renders calls one of the six. A host whose relations carry those ` +
          `policies and whose functions are absent refuses every cross-tenant read with an ` +
          `undefined-function error rather than a refusal anybody can read. Run the ` +
          `"create_platform_plane_functions" migration (node ace migration:run).`
      )
    }
    if (!fn.isDefiner) {
      emitIsthmusEvent('guard.rls_guc_name', {
        metadata: {
          plane: 'backoffice',
          relation: name,
          declared: 'SECURITY DEFINER',
          found: 'invoker',
        },
      })
      throw new IsolationConfigException(
        `The platform plane function "${centralSchema}"."${name}" is not SECURITY DEFINER. It reads ` +
          `the session ledger, which the runtime role holds no privilege on, so as an invoker ` +
          `function it refuses every claimed read instead of admitting the ones a session grants. ` +
          `Re-run the "create_platform_plane_functions" migration rather than altering the function.`
      )
    }
    if (!fn.config.includes('search_path=pg_catalog, pg_temp')) {
      emitIsthmusEvent('guard.rls_guc_name', {
        metadata: {
          plane: 'backoffice',
          relation: name,
          declared: 'search_path=pg_catalog, pg_temp',
          found: fn.config || '(none)',
        },
      })
      throw new IsolationConfigException(
        `The platform plane function "${centralSchema}"."${name}" does not pin its search_path to ` +
          `"pg_catalog, pg_temp" (it carries ${fn.config || 'no SET clause'}). Without the pinned ` +
          `path an operator the runtime role defines in a schema it owns can answer this function's ` +
          `own grant check, and a session without a relation's grant reads every tenant: that was ` +
          `planted and observed as mutant M7b. Re-run the migration.`
      )
    }
  }

  // THE CLAIM'S NAME, READ OUT OF THE ONE BODY THAT CARRIES IT. This is the comparison ISO-09's
  // extension exists for and the upgrade it protects against: a rename in sol's record with the
  // already-created function still reading the old name means the mints set one setting and the
  // policies read another, so every cross-tenant read returns zero rows with no error.
  const claimFn = found.get(PLATFORM_CLAIM_FUNCTION)
  if (claimFn && !claimFn.body.includes(claim)) {
    emitIsthmusEvent('guard.rls_guc_name', {
      metadata: {
        plane: 'backoffice',
        relation: PLATFORM_CLAIM_FUNCTION,
        declared: claim,
        found: 'other',
      },
    })
    throw new IsolationConfigException(
      `The platform claim function "${centralSchema}"."${PLATFORM_CLAIM_FUNCTION}" does not name ` +
        `"${claim}", which is the claim PLANE_ROW_SCOPE declares and the two mints set. Every ` +
        `platform policy on this host calls this function, so it reading another name means every ` +
        `cross-tenant read returns zero rows and raises nothing, which is the silent fail-closed ` +
        `failure ISO-09 exists to end. Re-run the "create_platform_plane_functions" migration so ` +
        `the function is rendered from the record again.`
    )
  }

  // A POLICY THAT CALLS A FUNCTION THE PLANE DID NOT CREATE, which is ISO-13's second weak place seen
  // structurally: a satellite writing its own policy function can leave a name unqualified or its
  // path open, which reopens M7a or M7b for its relations. The scan reads sol's renderer output only
  // and this read reads the engine, so between them the case is covered for every relation whose
  // policy depends on a function at all.
  const permitted = new Set<string>(PLATFORM_READ_FUNCTIONS)
  for (const dependency of probe.dependencies) {
    if (permitted.has(dependency.functionName) && dependency.functionSchema === centralSchema) {
      continue
    }
    emitIsthmusEvent('guard.rls_guc_name', {
      metadata: {
        plane: 'backoffice',
        relation: dependency.relation,
        declared: [...permitted].join(','),
        found: `${dependency.functionSchema}.${dependency.functionName}`,
      },
    })
    throw new IsolationConfigException(
      `The policy "${dependency.policy}" on "${dependency.relation}" depends on ` +
        `"${dependency.functionSchema}"."${dependency.functionName}", which is not one of the ` +
        `platform plane functions sol created in "${centralSchema}". A policy calling a function ` +
        `sol did not render is a policy sol cannot vouch for: it may leave a name unqualified or its ` +
        `search_path open, which is how a planted relation or a planted operator answers a grant ` +
        `check (mutants M7a and M7b). Render the relation's policies with ISO-13's renderer, or, if ` +
        `this function is deliberate, it is this host's own and belongs in its own review rather ` +
        `than behind sol's name.`
    )
  }
}
// @sol-invariant-end ISO-15
