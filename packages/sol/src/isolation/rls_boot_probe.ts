import IsolationConfigException from '../exceptions/unpublished/isolation_config_exception.js'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import { assertNever } from '../sdk/assert_never.js'
import type { Plane } from '../types/isolation_kind.js'
import type { TenantNullMeaning } from '../types/tenant_null.js'
import { PLANE_ROW_SCOPE } from './plane_row_scope.js'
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
 * `pluginScope.run`.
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
