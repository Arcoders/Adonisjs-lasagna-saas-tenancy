// The derivation ISO-17's boot read runs, in one place, because three probes read it and a second
// copy is how two of them would drift apart.
//
// `DERIVATION_V1` is the version this pass wrote on the morning of 2026-09-18, kept verbatim and never
// repaired, because `g6_mutants.mjs` measures what it answered: the panel's mutation lens handed it
// thirteen planted crossings and it returned one finding, and that finding was a key that is correct.
// A record that shows only the repaired query proves nothing about the repair.
//
// `derivationV2` is what the panel left standing. Four of its clauses exist because a lens measured a
// host getting worse, not because a reading suggested it:
//   - the subject is ISO-01's declarations, NOT ISO-05's policy-filtered set, so a host that declined
//     the backoffice backstop does not thereby decline its referential integrity
//   - a reference is in scope only where BOTH tenant columns are NOT NULL, because on a nullable one
//     the composite key stops being checked at all and DELETES a control the host holds today
//   - a reference whose parent is partitioned is reported and never refused, because a unique
//     constraint on a partitioned table must contain every partition column, so the shape ISO-17 asks
//     for cannot be written there at all
//   - a reference from a relation nobody declared into a declared one is its own finding, because the
//     only cascade sol ships that already crosses tenants is exactly that shape
//   - a unique key is an INVENTORY line and never a refusal, and it is read through the runtime
//     role's own privileges, because a key a caller cannot reach directly is rarely a namespace it
//     writes into. That clause is a NOISE FILTER on a report and not a control: the closing round
//     reached such a key three ways the privilege read does not see, through a definer function, an
//     auto-updatable view and a definer trigger, and ISO-17's honest limits say so.
//
// Both read one input, which a boot read binds as a parameter and which the probes put in a table:
//   public.sol_declared(relname text, tenant_col name NULL, tenant_null text NULL)
// One row per relation ISO-01 registered on the shared plane. `tenant_col` is the declared tenant
// column for a per-tenant relation and NULL for a platform-scoped one, because a reference to a
// platform-scoped parent is legitimate and one to a relation nobody declared is not. `tenant_null` is
// ISO-14's declared meaning, and it is read because what a referential action that nulls the tenant
// column COSTS depends on it: under `shared-default` the row is published to every tenant, and under
// `unattributed` it leaves every tenant's reach, which the corpus already does on purpose.

export const DERIVATION_V1 = `
WITH declared(relid, tenant_col) AS (
  SELECT relname::regclass, tenant_col FROM public.sol_declared WHERE tenant_col IS NOT NULL
),
uniq AS (
  SELECT d.relid, i.indexrelid::regclass::text AS obj, i.indisprimary,
         i.indnkeyatts, i.indkey::int2[] AS keycols, d.tenant_col,
         (SELECT bool_or(a.attname = d.tenant_col)
            FROM generate_subscripts(i.indkey::int2[], 1) AS s
            JOIN pg_attribute a ON a.attrelid = d.relid AND a.attnum = i.indkey[s - 1]
         ) AS carries_tenant,
         (SELECT bool_or(i.indkey[s - 1] = 0) FROM generate_subscripts(i.indkey::int2[], 1) AS s) AS has_expression,
         (i.indnkeyatts = 1 AND EXISTS (
            SELECT 1 FROM pg_attribute a
             WHERE a.attrelid = d.relid AND a.attnum = i.indkey[0]
               AND (a.attidentity IN ('a', 'd')
                 OR pg_get_expr(ad.adbin, ad.adrelid) ~ '(nextval|gen_random_uuid|uuidv7)')
          )) AS surrogate
    FROM declared d
    JOIN pg_index i ON i.indrelid = d.relid AND i.indisunique
    LEFT JOIN pg_attrdef ad ON ad.adrelid = d.relid AND ad.adnum = i.indkey[0]
),
fk AS (
  SELECT c.conname::text AS obj, c.convalidated,
         (SELECT bool_or(a.attname = d.tenant_col)
            FROM generate_subscripts(c.conkey, 1) AS s
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[s]) AS child_carries,
         (SELECT bool_or(a.attname = p.tenant_col)
            FROM generate_subscripts(c.confkey, 1) AS s
            JOIN pg_attribute a ON a.attrelid = c.confrelid AND a.attnum = c.confkey[s]) AS parent_carries
    FROM pg_constraint c
    JOIN declared d ON d.relid = c.conrelid
    JOIN declared p ON p.relid = c.confrelid
   WHERE c.contype = 'f'
),
exc AS (
  SELECT c.conname::text AS obj,
         (SELECT bool_or(a.attname = d.tenant_col)
            FROM generate_subscripts(c.conkey, 1) AS s
            JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[s]) AS carries_tenant
    FROM pg_constraint c
    JOIN declared d ON d.relid = c.conrelid
   WHERE c.contype = 'x'
)
SELECT 'unique-key-without-tenant' AS finding, obj FROM uniq
 WHERE NOT surrogate AND (carries_tenant IS NOT TRUE OR has_expression)
UNION ALL
SELECT 'reference-without-tenant', obj FROM fk WHERE child_carries IS NOT TRUE OR parent_carries IS NOT TRUE
UNION ALL
SELECT DISTINCT 'reference-not-validated', obj FROM fk WHERE convalidated IS FALSE
UNION ALL
SELECT 'exclusion-without-tenant', obj FROM exc WHERE carries_tenant IS NOT TRUE
ORDER BY 1, 2`

/**
 * @param schema the shared plane's schema, which `11-config-boot.md` calls backofficeSchemaName
 * @param runtimeRole the role the application connects as, whose privileges decide whether a caller
 *   can collide with a key at all. Reading it is what exempts sol's own chain tables without naming
 *   them: the runtime role holds SELECT on a member of `IMMUTABLE_TABLES` and nothing else.
 */
export function derivationV2(schema = 'backoffice', runtimeRole = 'current_user') {
  const role = runtimeRole === 'current_user' ? 'current_user' : `'${runtimeRole}'`
  return `
WITH RECURSIVE resolved AS (
  -- Qualified with the schema and never left to search_path: ISO-15 empties search_path for the
  -- duration of its own axes, and an unqualified to_regclass there resolves every declared name to
  -- NULL, which is this whole read answering silently green on a host with a crossing reference.
  SELECT relname,
         to_regclass(CASE WHEN strpos(relname, '.') > 0 THEN relname ELSE '${schema}.' || relname END) AS relid,
         tenant_col, tenant_null
    FROM public.sol_declared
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
   WHERE c.relnamespace = '${schema}'::regnamespace AND c.relkind IN ('r', 'p')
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
         (has_table_privilege(${role}, i.indrelid, 'INSERT')
          OR has_table_privilege(${role}, i.indrelid, 'UPDATE')) AS collidable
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
         (has_table_privilege(${role}, c.conrelid, 'INSERT')
          OR has_table_privilege(${role}, c.conrelid, 'UPDATE')) AS collidable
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
}

/** The two kinds that refuse a boot. Everything else is a line the doctor prints. */
export const REFUSING = ['reference-without-tenant', 'reference-action-writes-tenant']
