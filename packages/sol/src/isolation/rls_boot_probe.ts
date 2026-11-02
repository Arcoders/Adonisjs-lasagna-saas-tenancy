import IsolationConfigException from '../exceptions/unpublished/isolation_config_exception.js'
import type { Plane } from '../types/isolation_kind.js'
import { PLANE_ROW_SCOPE } from './plane_row_scope.js'
import type { ProtectedRelation } from './protected_relation.js'

/**
 * One row of the RLS catalog probe for a scoped table: whether Row-Level
 * Security is enabled, whether it is FORCED (the table owner bypasses RLS
 * otherwise, and apps usually connect as the owner), and how many policies
 * exist. Sourced from `pg_class.relrowsecurity` / `relforcerowsecurity` and
 * `pg_policies` by the boot probe.
 */
export interface RlsCatalogRow {
  table: string
  rowSecurity: boolean
  forceRowSecurity: boolean
  policyCount: number
  /**
   * Whether the scoped column is `NOT NULL` on this table (false when nullable OR
   * absent). A nullable scoped column is a latent isolation hole: a NULL-scoped
   * row is invisible to the fail-closed policy but the column must be NOT NULL so
   * such a row can never be written in the first place.
   */
  scopeColumnNotNull: boolean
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
 * db, no app) so the provider's boot path stays unit-testable; `probeRlsCatalog` supplies the rows.
 */
export function assertRowScopeRlsPresent(
  catalogRows: readonly RlsCatalogRow[],
  relations: readonly ProtectedRelation[]
): void {
  const byTable = new Map(catalogRows.map((r) => [r.table, r]))
  for (const relation of relations) {
    const entry = PLANE_ROW_SCOPE[relation.plane]
    const migration = entry.rowScope ? entry.installedBy : '<none>'
    const row = byTable.get(relation.relation)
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
    if (missing.length > 0) {
      throw new IsolationConfigException(
        `Relation "${relation.relation}" on the "${relation.plane}" plane, derived from model ` +
          `${relation.model}: ${missing.join('; ')}. Run the "${migration}" migration so every ` +
          `derived relation on this plane carries its policy, or move the model off the plane.`
      )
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
 * Impure companion: read the RLS catalog state for `tables` in `schema` from the
 * given Lucid connection. Kept separate from {@link assertRowScopeRlsPresent} so
 * the decision stays unit-testable; the provider boot probe pairs them.
 */
export async function probeRlsCatalog(
  db: { connection(name: string): { rawQuery(sql: string, bindings?: unknown[]): Promise<any> } },
  connectionName: string,
  schema: string,
  tables: string[],
  scopeColumn: string
): Promise<RlsCatalogRow[]> {
  // The scope-column NOT NULL flag is a correlated subselect over pg_attribute,
  // so its `?` (the column name) is the FIRST positional binding (it appears in
  // the SELECT list, before the WHERE clause). bool_or yields NULL when the
  // column is absent on the table, which maps to scopeColumnNotNull=false below.
  const result = await db.connection(connectionName).rawQuery(
    `SELECT c.relname AS table,
            c.relrowsecurity AS row_security,
            c.relforcerowsecurity AS force_row_security,
            (SELECT count(*) FROM pg_policies p
               WHERE p.schemaname = n.nspname AND p.tablename = c.relname) AS policy_count,
            (SELECT bool_or(a.attnotnull) FROM pg_attribute a
               WHERE a.attrelid = c.oid AND a.attname = ? AND a.attnum > 0 AND NOT a.attisdropped)
              AS scope_col_notnull
       FROM pg_class c
       JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = ? AND c.relkind = 'r' AND c.relname = ANY(?)`,
    [scopeColumn, schema, tables]
  )
  const rows = (result.rows ?? result) as Array<Record<string, unknown>>
  return rows.map((r) => ({
    table: String(r.table),
    rowSecurity: r.row_security === true || r.row_security === 't',
    forceRowSecurity: r.force_row_security === true || r.force_row_security === 't',
    policyCount: Number(r.policy_count ?? 0),
    scopeColumnNotNull: r.scope_col_notnull === true || r.scope_col_notnull === 't',
  }))
}
