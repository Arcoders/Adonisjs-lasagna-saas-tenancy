import IsolationConfigException from '../exceptions/unpublished/isolation_config_exception.js'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import type { Plane } from '../types/isolation_kind.js'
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
 * The catalog read. Its three bindings are the scope column, the schema and the relation names, in
 * that order, and all three sit in the fixed text rather than inside a declared expression.
 *
 * `relkind = 'r'` IS A LITERAL HERE AND ISO-07 IS WHAT REPLACES IT. A partitioned parent is
 * `relkind = 'p'`, which is where `ENABLE ROW LEVEL SECURITY` and `FORCE ROW LEVEL SECURITY` apply,
 * so under this literal a partitioned relation under a correct policy is absent from the result in
 * exactly the way a relation with no policy is absent. ISO-07's `PROBED_RELKINDS` binds the closed
 * array in its place; leaving the literal here is the honest state of this commit and not a view
 * about the defect.
 */
const CATALOG_SQL = `WITH want AS (SELECT ?::name AS scope_column)
    SELECT ${buildCatalogProjection()}
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      CROSS JOIN want w
     WHERE n.nspname = ? AND c.relkind = 'r' AND c.relname = ANY(?)`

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

/** What one probe run read, both halves together because they are read together. */
export interface RlsCatalogProbe {
  /** One row per relation the catalog answered for. A relation it held no row for is absent. */
  readonly rows: readonly RlsCatalogRow[]
  /** The roles `current_user` holds, including inherited ones. Empty means no role held. */
  readonly heldRoles: readonly string[]
}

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
 * It asserts the four facts a row predicate needs to be a wall: row security ENABLED, FORCED so the
 * relation's owner does not bypass it, at least one policy, and a NOT NULL tenant column, because a
 * nullable one admits a row no policy can see and no tenant owns. It throws
 * `IsolationConfigException`, a 500 rather than a retryable 503, since the fix is a deploy. Pure (no
 * db, no app) so the provider's boot path stays unit-testable; `probeRlsCatalog` supplies the probe.
 *
 * ISO-08 ADDS TWO FACTS TO THOSE FOUR AND BOTH ARE READERS OF A FIELD THE QUERY DID NOT USED TO
 * RETURN. The first is the role comparison: a relation counts as protected only when at least one of
 * its policies grants a role this connection actually holds, because `policyCount >= 1` is satisfied
 * by a policy restricted to a role nothing in this process can be, which separates nothing and reads
 * identically to a correct one. The second is `assertPolicyGucAgrees`, ISO-09's catalog guard, which
 * compares the setting a policy names against the plane's declaration. Both are ordered AFTER the
 * four, because a relation with no policy at all has nothing for either of them to read and a
 * refusal naming the setting would be the wrong sentence to hand an operator who has not run the
 * migration.
 *
 * WHERE THE ROLE READER DISCRIMINATES, which has to be said here rather than left implied: the
 * comparison runs on every boot and its outcome CHANGES only for a relation whose policies are all
 * restricted to roles this connection does not hold. Both shipped stubs create their policy with no
 * `TO` clause, so `polroles` is `{0}`, the grant is public and the branch is satisfied for free. Sol
 * ships no role-restricted policy, so on a sol-only host this reader is total and never
 * discriminates. The production path that enters the branch is a satellite's migration and it is a
 * named one, Conto's two deliberately role-restricted policies. Stating it the other way, as though
 * sol alone exercised it, is the eleventh form of the inert guard and is the claim core made about
 * `pluginScope.run`.
 */
export function assertRowScopeRlsPresent(
  probe: RlsCatalogProbe,
  relations: readonly ProtectedRelation[]
): void {
  const byRelation = new Map(probe.rows.map((r) => [r.relation, r]))
  for (const relation of relations) {
    const entry = PLANE_ROW_SCOPE[relation.plane]
    const migration = entry.rowScope ? entry.installedBy : '<none>'
    const row = byRelation.get(relation.relation)
    if (!row) {
      throw new IsolationConfigException(
        `Relation "${relation.relation}" is derived as per-tenant on the "${relation.plane}" plane ` +
          `by model ${relation.model}, and the RLS catalog probe did not find it. Either the ` +
          `relation does not exist in this schema or the "${migration}" migration did not create ` +
          `its policy. sol derived this relation from the model's own declarations, so the fix is ` +
          `in the migration rather than in a list.`
      )
    }
    const missing: string[] = []
    if (!row.rowSecurity) missing.push('ROW LEVEL SECURITY is not ENABLED')
    if (!row.forceRowSecurity) missing.push('it is not FORCED (the table owner bypasses RLS)')
    if (row.policyCount < 1) missing.push('it has no RLS policy')
    if (!row.scopeColumnNotNull) {
      missing.push(
        `its tenant column "${relation.tenantColumn}" is nullable or missing (must be NOT NULL)`
      )
    }
    if (row.policyCount > 0 && !grantsAHeldRole(row.policyRoles, probe.heldRoles)) {
      missing.push(
        `none of its ${row.policyCount} policy/policies grants a role this connection holds ` +
          `(held: ${probe.heldRoles.length > 0 ? probe.heldRoles.join(', ') : 'none'}), so every ` +
          `policy on it is inert and the relation is read unfiltered`
      )
    }
    if (missing.length > 0) {
      throw new IsolationConfigException(
        `Relation "${relation.relation}" on the "${relation.plane}" plane, derived from model ` +
          `${relation.model}: ${missing.join('; ')}. Run the "${migration}" migration so every ` +
          `derived relation on this plane carries its policy, or move the model off the plane.`
      )
    }
    if (entry.rowScope) assertPolicyGucAgrees(relation, row, entry.guc)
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
 * Kept separate from {@link assertRowScopeRlsPresent} so the decision stays unit-testable; the
 * provider boot probe pairs them. ISO-07 is what turns the pair into one report whose only accessor
 * is a total `verdictFor`.
 */
export async function probeRlsCatalog(
  db: { connection(name: string): { rawQuery(sql: string, bindings?: unknown[]): Promise<any> } },
  connectionName: string,
  schema: string,
  tables: string[],
  scopeColumn: string
): Promise<RlsCatalogProbe> {
  const connection = db.connection(connectionName)
  const catalog = await connection.rawQuery(CATALOG_SQL, [scopeColumn, schema, tables])
  const roles = await connection.rawQuery(HELD_ROLES_SQL)
  const rawRows = (catalog.rows ?? catalog) as Array<Record<string, unknown>>
  const rawRoles = (roles.rows ?? roles) as Array<Record<string, unknown>>
  return {
    rows: rawRows.map(decodeCatalogRow),
    heldRoles: rawRoles.map((entry) => String(entry.rolname)),
  }
}
