# Context pack — the database trust boundary

Repository: `C:/multitenancy-package` @ branch `LASAGNA-140726/recover-crypto`, HEAD `e861abd`.
Every claim below carries `file:line` and was read, not inferred. Where a mechanism does
**not** exist, the search that established the absence is stated.

Scope note: `design/conto-universal-monetization/**` is the design being rewritten. It is
**not** repo mechanism and is cited only where it makes a claim about the repo that the repo
contradicts.

---

## 0. The one-paragraph orientation

There are **two** RLS stories in this repo, and only one of them is wired. The
`rowscope-pg` tenant story (`enable_rls_tenant_isolation.stub`) has a GUC setter
(`withTenantRls`), a config flag (`isolation.rowScopeRls`), a **boot probe that fails
closed**, an integration proof under a real `NOBYPASSRLS` role in CI, and a crypto satellite
that consumes it. The **backoffice** story
(`enable_rls_backoffice_isolation.stub`) has **none of that**: no GUC setter anywhere in
`src/`, no config flag, no boot probe, no test, and a hardcoded `TABLES` list that already
omits five tables the repo ships. Beyond that: the repo has **zero** `GRANT`/`REVOKE` in any
migration or stub, **zero** `SECURITY DEFINER`, **zero** `CREATE ROLE` outside CI/replication
bootstrap, **zero** `VIEW` of any kind, and **no notion of a role name in host config**. The
only privilege separation that exists in config is a single optional *connection name*
(`isolation.provisionConnectionName`) used exclusively for `CREATE EXTENSION`. The PostgreSQL
14 floor is published in prose in three places and enforced by nothing.

---

## 1. Row-level security

### 1.1 `packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub` — read in full

It is a **stub** (a template), 81 lines. The `{{{ exports(...) }}}` header
(`enable_rls_backoffice_isolation.stub:1-3`) emits to
`app.migrationsPath(\`${Date.now()}_enable_rls_backoffice_isolation.ts\`)`. Backslash-escaped
backticks and `\`\${...}\`` inside the stub body are stub-escaping, not runtime syntax.

**Constants** (`:33-46`):

```
const SCHEMA = 'backoffice'
const TABLES = [
  'tenant_audit_logs',
  'tenant_brandings',
  'tenant_feature_flags',
  'tenant_metrics',
  'tenant_metrics_monthly',
  'tenant_plans',
  'tenant_webhooks',
  'tenant_webhook_deliveries',
]
const TENANT_COLUMN = 'tenant_id'
const GUC = 'app.backoffice_tenant_id'
const POLICY = 'backoffice_tenant_isolation'
```

**The exact GUC name: `app.backoffice_tenant_id`** (`:45`). It is **different** from the
tenant GUC `app.tenant_id` (`packages/core/src/services/isolation/rls.ts:29`).

**The emitted SQL** (`:54-64`) — one `DO $$` block per table, `ref` being
`"backoffice"."<table>"`:

```sql
DO $$ BEGIN
IF to_regclass('"backoffice"."tenant_audit_logs"') IS NOT NULL THEN
EXECUTE 'ALTER TABLE "backoffice"."tenant_audit_logs" ENABLE ROW LEVEL SECURITY';
EXECUTE 'ALTER TABLE "backoffice"."tenant_audit_logs" FORCE ROW LEVEL SECURITY';
EXECUTE 'DROP POLICY IF EXISTS backoffice_tenant_isolation ON "backoffice"."tenant_audit_logs"';
EXECUTE 'CREATE POLICY backoffice_tenant_isolation ON "backoffice"."tenant_audit_logs"
  USING (("tenant_id")::text = nullif(current_setting(''app.backoffice_tenant_id'', true), ''''))
  WITH CHECK (("tenant_id")::text = nullif(current_setting(''app.backoffice_tenant_id'', true), ''''))';
END IF; END $$;
```

- **The policy predicate**: `("tenant_id")::text = nullif(current_setting('app.backoffice_tenant_id', true), '')`,
  identical in `USING` and `WITH CHECK` (`:61-62`). Cast to `text` on the left so a `uuid` or
  `text` column both work.
- **`FORCE ROW LEVEL SECURITY` IS issued** (`:58`), and `NO FORCE` in `down()` (`:75`). This
  matters: without it the table owner bypasses the policy, and apps usually connect as the
  owner.
- **The `to_regclass` guard** (`:56`): `IF to_regclass('<ref>') IS NOT NULL THEN … END IF`.
  A table that is not installed is **silently skipped**. `:52-53` states the rationale
  ("the satellite tables are individually opt-in, so a missing one is normal"). **This is the
  opposite posture from the tenant stub**, which `RAISE EXCEPTION`s on a missing table
  (`enable_rls_tenant_isolation.stub:54-56`). Consequence for a money table: if you add
  `conto_*` to `TABLES` and mistype it, or the migration ordering puts the RLS migration
  before the `CREATE TABLE`, the migration **succeeds with zero protection applied** and
  nothing later notices.

**The documented sweep caveat** (`:26-29`, verbatim):

> IMPORTANT: a cross-tenant sweep (retry drain, full audit export) needs the GUC
> UNSET — under this policy it would otherwise return zero rows. Enable this only
> once you have wired the GUC on both the per-tenant and the sweep paths. The
> app's runtime role must NOT have BYPASSRLS or SUPERUSER (they skip RLS).

Note the internal contradiction a designer will trip on: `:21-22` says reset the GUC to `''`
for cross-tenant sweeps, while `:26-27` says the sweep needs the GUC **UNSET**. Both produce
the same predicate (`nullif` makes both NULL), and both make the sweep return **zero rows** —
so the "sweep works" claim in `:21-22` is false under this policy as written. A cross-tenant
sweep over an RLS-protected backoffice table needs a *second policy* or a *different role*,
neither of which the repo ships.

**`down()`** (`:68-80`) drops the policy, issues `NO FORCE`, then `DISABLE ROW LEVEL
SECURITY`, all inside the same `to_regclass` guard.

### 1.2 The wiring for this stub does not exist

- **Nothing sets `app.backoffice_tenant_id`.** Repo-wide grep for `backoffice_tenant_id`
  returns exactly two hits: the stub itself (`:18`, `:45`) and one prose mention in
  `docs/start/concepts.md:82`. There is **no** helper in any `src/` tree. Compare
  `app.tenant_id`, which has `setTenantRlsGuc` / `withTenantRls` /
  `DEFAULT_RLS_GUC` (`packages/core/src/services/isolation/rls.ts:29,69,135`) exported from
  three barrels (`src/index.ts:140`, `src/services/index.ts:109-110`,
  `src/services/isolation/index.ts:38`).
- **No config flag acknowledges or verifies it.** `IsolationConfig`
  (`packages/core/src/types/config/isolation.ts:10-191`) has `rowScopeRls`, `rowScopeTables`,
  `rowScopeColumn` — all documented "For `rowscope-pg`". Nothing backoffice-RLS-shaped.
- **No boot probe covers it.** The probe is gated on the driver:
  `if (choice === 'rowscope-pg' && config.isolation?.rowScopeRls === true)`
  (`packages/core/src/providers/installers/isolation_wiring.ts:87`). The default driver is
  `schema-pg` (`isolation_wiring.ts:55`), so on a normal schema-per-tenant deployment
  **the probe never runs at all**.
- **No test.** No spec references `enable_rls_backoffice_isolation` outside the stub and
  `configure.ts:114`.
- **No post-publish hint.** `configure.ts:612` reads `if (selectedCore.includes('rls'))
  postPublishRls(command)` — the hint fires for `--with=rls` only, **never** for
  `--with=rls-backoffice`.

> **TRAP.** `--with=rls-backoffice` publishes a migration that, once run, makes every
> tenant-scoped backoffice read return **zero rows** (fail-closed) because nothing in the
> package sets the GUC. It will look like data loss, not like a security control.

### 1.3 The tenant RLS story (the one that is wired)

`packages/core/stubs/migrations/enable_rls_tenant_isolation.stub` — constants at `:39-43`:
`SCHEMA='public'`, `TABLES=['posts','comments','invoices'] // TODO: your rowScopeTables`,
`TENANT_COLUMN='tenant_id'`, `GUC='app.tenant_id'`, `POLICY='tenant_isolation'`.

Differences from the backoffice stub that a designer must not paper over:

| | tenant stub | backoffice stub |
|---|---|---|
| missing table | `RAISE EXCEPTION` (`:52-57`) | silently skipped (`:52-56`) |
| scope column | `ALTER COLUMN … SET NOT NULL` (`:62`), reverted in `down()` (`:80`) | **not touched** |
| GUC | `app.tenant_id` | `app.backoffice_tenant_id` |
| boot verification | yes (`isolation_wiring.ts:87-101`) | none |
| ships default TABLES | placeholder `posts/comments/invoices` | 8 real table names |

Policy emitted (`enable_rls_tenant_isolation.stub:64-68`):

```sql
CREATE POLICY tenant_isolation ON "public"."posts"
  USING ("tenant_id"::text = nullif(current_setting('app.tenant_id', true), ''))
  WITH CHECK ("tenant_id"::text = nullif(current_setting('app.tenant_id', true), ''))
```

**The GUC setter** — `packages/core/src/services/isolation/rls.ts`:

```ts
export const DEFAULT_RLS_GUC = 'app.tenant_id'                       // :29
const GUC_NAME = /^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/i             // :37

export interface RlsQueryRunner { rawQuery(sql: string, bindings?: any[]): Promise<unknown> }  // :40-42
export interface RlsTransactor { transaction<R>(callback: (trx: RlsQueryRunner) => Promise<R>): Promise<R> }  // :45-47

export async function setTenantRlsGuc(
  runner: RlsQueryRunner,
  tenantId: string,
  options: SetTenantRlsGucOptions = {}
): Promise<void>                                                      // :69-73

export async function withTenantRls<T>(
  tenantId: string,
  fn: (trx: RlsQueryRunner) => T | Promise<T>,
  options: WithTenantRlsOptions = {}
): Promise<T>                                                         // :135-139
```

`setTenantRlsGuc` calls `assertSafeIdentifier(tenantId, 'tenant id')` (`:74`), validates the
GUC name against `GUC_NAME` and on failure emits `guard.rls_guc_name` then throws (`:76-85`),
then issues **`select set_config(?, ?, ?)` with `[guc, tenantId, true]`** (`:91`) — all three
bound, `is_local` hardcoded `true`. `:86-90` documents that a session-level GUC is
**deliberately never exposed** because it would leak across a pooled connection.

`WithTenantRlsOptions` (`:94-105`): `connectionName?: string`, `gucName?: string`,
`transactor?: RlsTransactor`. Default transactor is `@adonisjs/lucid/services/db`, `.connection(name)`
when `connectionName` is given (`:107-110`).

> **TRAP (documented, load-bearing).** `rls.ts:117-121`: a query inside `fn` that does **not**
> use `trx` runs on a different pooled connection where the GUC is unset, so RLS returns
> **zero rows** — "no leak, but no data either". `rls.ts:123-126`: `withTenantRls` does **not**
> open a `tenancy.run()` scope, so a `withTenantScope` model inside the callback still throws
> its strict-scope guard before RLS is ever consulted.

**The boot probe** — `packages/core/src/services/isolation/rls_boot_probe.ts`:

```ts
export interface RlsCatalogRow {
  table: string; rowSecurity: boolean; forceRowSecurity: boolean;
  policyCount: number; scopeColumnNotNull: boolean            // :10-22
}
export function assertRowScopeRlsPresent(catalogRows: RlsCatalogRow[], tables: string[], scopeColumn: string): void  // :38-42
export function assertRowScopeTablesDeclared(tables: readonly string[]): void                                        // :78
export async function probeRlsCatalog(db, connectionName: string, schema: string, tables: string[], scopeColumn: string): Promise<RlsCatalogRow[]>  // :95-101
```

It throws `IsolationConfigException` (500, not a retryable 503 — `:33-35`) when any scoped
table lacks: RLS ENABLED (`:53`), FORCE (`:54`), ≥1 policy (`:55`), or a NOT NULL scope column
(`:56-58`). `assertRowScopeTablesDeclared` closes the empty-list false green (`:78-88`).
The catalog query (`:106-119`) is verbatim:

```sql
SELECT c.relname AS table,
       c.relrowsecurity AS row_security,
       c.relforcerowsecurity AS force_row_security,
       (SELECT count(*) FROM pg_policies p
          WHERE p.schemaname = n.nspname AND p.tablename = c.relname) AS policy_count,
       (SELECT bool_or(a.attnotnull) FROM pg_attribute a
          WHERE a.attrelid = c.oid AND a.attname = ? AND a.attnum > 0 AND NOT a.attisdropped)
         AS scope_col_notnull
  FROM pg_class c
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = ? AND c.relkind = 'r' AND c.relname = ANY(?)
```

Bindings `[scopeColumn, schema, tables]` (`:118`). Note `relkind = 'r'` — **ordinary tables
only**. A partitioned table (`relkind='p'`) or a view would return no row and the probe would
report "not found in the RLS catalog probe" (`:47-50`). If the money ledger is ever
partitioned, this probe breaks.

> **TRAP — stale doc comment.** `packages/core/src/types/config/isolation.ts:62-63` still says
> of `rowScopeRls`: *"This is an acknowledgment flag, **not a runtime check**: it records that
> you made the call deliberately."* That is false since `isolation_wiring.ts:87-101` — it **is**
> a runtime check that aborts boot. `docs/reference/configuration.md:73` repeats the stale
> framing. A designer reading the type will under-estimate the blast radius of setting the flag.

The probe is called against `config.centralConnectionName` and `config.centralSchemaName`
(`isolation_wiring.ts:95-97`) — **not** the backoffice connection/schema.

### 1.4 Every other place RLS is set up or tested

| Location | What it is |
|---|---|
| `packages/core/stubs/migrations/enable_rls_tenant_isolation.stub` | tenant RLS stub (opt-in, `--with=rls`) |
| `packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub` | backoffice RLS stub (opt-in, `--with=rls-backoffice`) |
| `packages/crypto/stubs/migrations/create_crypto_wrapped_deks_rowscope.stub:82-89` | the **only shipped migration that creates a table with RLS already on it** |
| `packages/core/src/services/isolation/rls.ts` | `setTenantRlsGuc` / `withTenantRls` / `DEFAULT_RLS_GUC` |
| `packages/core/src/services/isolation/rls_boot_probe.ts` | catalog probe + fail-closed assertions |
| `packages/core/src/providers/installers/isolation_wiring.ts:70-101` | the boot warning + the probe call site |
| `packages/core/tests/@guarantees/isolation/integration/isolation_rowscope_rls.spec.ts` | the five-case enforcement proof (see below) |
| `packages/core/tests/@guarantees/isolation/unit/isolation_rls.spec.ts` | deterministic unit coverage of the helpers |
| `packages/crypto/tests/helpers/real_crypto_pg.ts:283-303` | `rowscopeRlsDdl` — re-issues the stub's DDL verbatim for the crypto real-PG tier |
| `packages/crypto/tests/@guarantees/isolation/integration/isolation_wrapped_dek_rowscope_rls_enforced_real_pg.spec.ts` | crypto's own `NOBYPASSRLS` proof |
| `packages/crypto/tests/@guarantees/isolation/integration/isolation_wrapped_dek_rowscope_two_tenant_real_pg.spec.ts:132-160` | two-tenant round-trip under the stub's forced policy |
| `packages/crypto/tests/@architecture/contracts/contracts_testkit_ddl_matches_stubs.spec.ts:112-119` | pins the test helper's DDL to the stub's (`'ENABLE ROW LEVEL SECURITY'`, `'FORCE ROW LEVEL SECURITY'`, `'app.tenant_id'`) |
| `.github/workflows/ci.yml:567-584` | creates the `rls_ci` role that makes the proof real |
| `packages/core/tests/fixtures/config/database.ts:50-83` | the `rls_probe` / `rls_probe_single` connections |
| `packages/core/src/services/isolation/pgbouncer_probe.ts:19,57` | notes the tenant GUC is a bound `set_config` per transaction, hence transaction-pooling-safe |
| docs: `docs/guides/data-isolation/rowscope-pg.md:143-209`, `docs/architecture.md:234-282,754-755,831,842`, `docs/guides/security.md:85,110-111`, `docs/reference/production-checklist.md:72,153` | prose |

**The enforcement proof** (`isolation_rowscope_rls.spec.ts`) is worth a designer's attention
because it is the template for proving a money-table policy:

- It detects whether the probe role is actually subject to RLS (`:40-46`):
  `select current_setting('is_superuser') = 'on' as super, coalesce((select rolbypassrls from pg_roles where rolname = current_user), false) as bypass`
- It **fails loudly rather than skipping** when `RLS_DB_USER` is set but the role is still
  privileged (`:56-64`) — the anti-false-green rule.
- It otherwise `.skip(() => !rlsEnforced, …)` all five tests (`:121,126,140,167,194`).
  **On a developer machine with a superuser DB user, all five silently skip.**
- The five cases: top-level `orWhere` cannot escape (`:103`); unset GUC returns nothing
  (`:123`); `WITH CHECK` blocks a cross-tenant insert, asserted against
  `/row-level security|violates row-level/i` (`:128-139`); a query that ignores the `trx` sees
  zero rows (`:142`); the GUC does not survive commit on a pinned single-backend connection
  (`:169`).
- Setup grants are explicit: `GRANT SELECT, INSERT ON ${TABLE} TO PUBLIC` and
  `GRANT USAGE, SELECT ON SEQUENCE ${TABLE}_id_seq TO PUBLIC` (`:95-96`). These are **test
  scaffolding**, not a product mechanism.

---

## 2. Roles and privileges

### 2.1 How a host configures its database connection

Both host apps are structurally identical: **one** set of credentials, reused for every
connection.

`examples/api/config/database.ts`:

```ts
const baseConnection = {
  client: 'pg' as const,
  connection: {
    host: env.get('DB_HOST'), port: env.get('DB_PORT'), user: env.get('DB_USER'),
    ...(dbPassword !== undefined ? { password: dbPassword } : {}),
    database: env.get('DB_DATABASE'),
  },
  migrations: { naturalSort: true, paths: ['./database/migrations/backoffice'] },
}                                                                        // :13-26
```

Three connections, all spreading `baseConnection` (`:37-68`): the central connection keyed by
`multitenancyConfig.centralConnectionName` with `searchPath: [centralSchemaName]`; `backoffice`
with `searchPath: [backofficeSchemaName]` and `paths: ['./database/migrations/backoffice']`;
and the `tenant` **template** with `searchPath: ['public']` and
`paths: ['./database/migrations/tenant']`. Pools: `sharedPool = { pool: { min: 0, max: 20,
idleTimeoutMillis: 10_000 } }`, `tenantTemplatePool = { pool: { min: 0, max: 3,
idleTimeoutMillis: 5_000 } }` (`:34-35`).

`apps/rental/config/database.ts` is the same shape (`:11-24` base, `:32-70` connections); the
only difference is the central connection gets its own `paths: ['./database/migrations/central']`
(`:41-44`).

**There is exactly ONE database user in a host app: `DB_USER`.** The migration role, the
request role, and the DDL role are the same principal. `apps/rental` and `examples/api` never
name a second user.

The only place a second user appears is the **test fixture**,
`packages/core/tests/fixtures/config/database.ts:50-100`, which adds three extra connections:

- `rls_probe` — `user: process.env.RLS_DB_USER ?? env.get('DB_USER')` (`:60`), lazy pool.
- `rls_probe_single` — same role, `pool: { min: 1, max: 1, … }` (`:81`) so a transaction and a
  later bare query provably share one backend.
- `plugin_ro` — `user: process.env.PLUGIN_RO_DB_USER ?? env.get('DB_USER')` (`:94`).

All three **default to the main `DB_USER`**, i.e. to a privileged role, and the specs that use
them self-skip in that case.

### 2.2 What exists, by keyword

| Searched | Found in the repo (excluding `design/`) |
|---|---|
| `GRANT` | Only in CI role bootstrap (`.github/workflows/ci.yml:582-583,602-603`) and in **test setup**: `packages/core/tests/@guarantees/isolation/integration/isolation_rowscope_rls.spec.ts:95-96`, `packages/core/tests/@guarantees/security/integration/security_plugin_read_only_role.spec.ts:52-53`, `packages/crypto/tests/@guarantees/isolation/integration/isolation_wrapped_dek_rowscope_rls_enforced_real_pg.spec.ts:94`. **Zero GRANTs in any migration or stub.** |
| `REVOKE` | **Zero occurrences outside comments.** The only mentions are comments explaining why a *trigger* was chosen instead: `packages/core/stubs/migrations/create_worm_ledger_table.stub:46` ("unlike REVOKE, which the table owner can bypass"), `create_tenant_audit_logs_table.stub:38`, `packages/ai/stubs/migrations/0001_create_ai_audit_logs_table.stub:54`, and the three published copies in `examples/api/database/migrations/backoffice/0021…:46`, `0002…:30`, `apps/rental/…/0020…:46`, `0004…:30`. |
| `CREATE ROLE` | `.github/workflows/ci.yml:579` (`rls_ci`), `:599` (`plugin_ro`), and `deploy/postgres/init-replica.sh:22` (`CREATE ROLE replicator WITH REPLICATION LOGIN PASSWORD …`). **None in application code, config, migrations, or stubs.** |
| `SECURITY DEFINER` | **Zero occurrences in the repo.** Only in the design docs being rewritten (`design/conto-universal-monetization/08-invariants.md:33`, `03-ledger-and-data.md:220`, `16-operational-checklist.md:80`). No plpgsql function in this repo is `SECURITY DEFINER`; the WORM/audit trigger functions are `LANGUAGE plpgsql` with no security clause (`create_worm_ledger_table.stub:51-57`). |
| `current_user` | Only in **privilege self-detection**, never in a policy predicate: `isolation_rowscope_rls.spec.ts:43`, `isolation_wrapped_dek_rowscope_rls_enforced_real_pg.spec.ts:70` (`rolbypassrls`), `packages/core/src/services/doctor/checks/pgvector_extension_check.ts:64` and `packages/ai/src/services/ai_audit_check.ts:85` (both `SELECT rolsuper FROM pg_roles WHERE rolname = current_user`), `packages/core/tests/@integration/drivers/database_pg_driver.spec.ts:33` and `database_pg_crud_isolation.spec.ts:31` (`rolcreatedb`), `packages/crypto/tests/helpers/real_crypto_pg.ts:386`. |
| `pg_class` | `rls_boot_probe.ts:115`, `audit_immutability_control.ts:36`, `packages/ai/src/services/ai_embedding_binding_check.ts:137`, benchmark catalog counts, several constraint-introspection migrations. |
| `has_column_privilege` | **Zero occurrences.** |
| `has_table_privilege` | **Zero occurrences.** |
| `relowner` | **Zero occurrences.** Table ownership is never checked, anywhere. |
| `BYPASSRLS` | Only in prose/comments and in the two self-detection probes above. Nothing enforces it. |
| `security_invoker` | **Zero occurrences.** |

### 2.3 The only role-adjacent thing in config

`packages/core/src/types/config/isolation.ts:25-33`:

```ts
  /**
   * Lucid connection used for privileged provisioning DDL that the app's
   * request-serving role must NOT be able to run, currently `CREATE EXTENSION`
   * for pgvector … Defaults to `centralConnectionName`; the app's normal query
   * path never uses it.
   */
  provisionConnectionName?: string
```

It is a **connection name, not a role name** — the role is whatever that Lucid connection's
`user` is, and the host apps do not define such a connection. It is consumed at
`packages/core/src/services/isolation/vector_provisioning.ts:114-117`:

```ts
export function provisionConnectionName(): string {
  const cfg = getConfig()
  return cfg.isolation?.provisionConnectionName ?? cfg.centralConnectionName
}
```

and when unset it **warns and proceeds on the app's own connection**
(`vector_provisioning.ts:172-178`). It is used for `CREATE EXTENSION` only (`:148`).

The second role-adjacent surface is `PluginReadOnlyConfig`
(`packages/core/src/types/config.ts:411-429`) — `{ user: string; password?: string }` — for
routing **untrusted plugin code** to a SELECT-only Postgres role. `:418-419` states the
requirement in the type's own doc:

> The role MUST be provisioned `NOSUPERUSER NOBYPASSRLS` with no write grants (or
> `ALTER ROLE ... SET default_transaction_read_only = on`); otherwise the denial
> the adapter relies on does not fire.

Nothing verifies that at boot. The CI role that proves it is created at
`.github/workflows/ci.yml:592-605`, notably `ALTER ROLE plugin_ro SET
default_transaction_read_only = on;` (`:604`).

> **What a money-ledger designer must take from §2:** there is **no** migration/DDL role, **no**
> column-privilege mechanism, **no** `SECURITY DEFINER` precedent, and **no** place in host
> config to name a role. The `REVOKE UPDATE (balance, held_balance)` + `SECURITY DEFINER`
> trigger pattern in `design/conto-universal-monetization/08-invariants.md:33` and
> `16-operational-checklist.md:80` would be **entirely new construction**, including a new
> config surface for the role name, a new connection in every host `config/database.ts`, and a
> new doctor check — none of which has a precedent to copy. The repo's *existing* answer to
> "make this table un-rewritable" is a **BEFORE UPDATE/DELETE/TRUNCATE trigger that raises**,
> chosen explicitly because it fires "regardless of role (unlike REVOKE, which the table owner
> can bypass)" (`create_worm_ledger_table.stub:44-48`).

---

## 3. `packages/core/src/utils/backoffice_table.ts`

Two exports, 37 lines.

```ts
export function qualifyBackofficeTable(schema: string, table: string): string {
  assertSafeIdentifier(schema, 'backoffice schema name')
  assertSafeIdentifier(table, 'backoffice table name')
  return `"${schema}"."${table}"`
}                                                                    // :22-26

export function backofficeTable(table: string): string {
  return qualifyBackofficeTable(getConfig().backofficeSchemaName, table)
}                                                                    // :35-37
```

**What it validates**: both identifiers go through `assertSafeIdentifier`
(`packages/core/src/isthmus/guarded_identifier.ts:52-60`), whose policy leaf is
`packages/core/src/services/isolation/identifier.ts`:

```ts
const SAFE_IDENT = /^[a-zA-Z0-9_-]{1,63}$/                            // identifier.ts:9
function isCanonicalForm(value: string): boolean {
  return value === value.normalize('NFKC')                            // identifier.ts:22-24
}
export function isSafeIdentifier(value: unknown): value is string {
  return typeof value === 'string' && SAFE_IDENT.test(value) && isCanonicalForm(value)
}                                                                     // identifier.ts:51-53
```

So: ASCII alphanumerics, `_` and `-` only, 1–63 chars (PostgreSQL `NAMEDATALEN - 1`), and
**NFKC-canonical** — a homoglyph like `tenant_℀` is **rejected, never folded**, because folding
would collide with a real `tenant_a` (`identifier.ts:11-21`). On failure it emits
`guard.tenant_identifier` (count-only, never broadcast — `guarded_identifier.ts:19-26`) then
throws:

```
Refusing to use unsafe <kind> "<value>" in DDL. Tenant ids must match
/^[a-zA-Z0-9_-]{1,63}$/ in canonical (NFKC) form (UUID v4 satisfies this).
```

**Notes for a designer**: `qualifyBackofficeTable` is **pure and bare-safe** — no booted
import, so barrel-free writers (WORM ledger, AI audit) can call it from their own unit runners
(`backoffice_table.ts:17-20`). It **only quotes**; it does not check the table exists, does not
consult the catalog, and does not lowercase. `backofficeTable()` requires a booted config
(`getConfig()` throws otherwise).

**The guard that forces its use**: `scripts/check-no-hardcoded-backoffice.mjs`. Regexes verbatim
(`:41-43`):

```js
const RAW_SQL_RE = /\bbackoffice\.(?!(?:js|ts|mjs|cjs|json|d\.ts)\b)[a-z_]{2,}/
const CONN_RE = /(?:connectionName|connection)\s*:\s*['"]backoffice['"]|\.connection\(\s*['"]backoffice['"]\s*\)/
const EXEMPT_RE = /backoffice-literal-ok/
```

Two allowed paths (`:48-57`): `packages/core/src/utils/backoffice_table.ts` and
`packages/core/src/models/base/backoffice_base_model.ts`. Wholesale-exempt paths (`:81-88`):
anything containing `/tests/` or `/stubs/`, anything starting with `examples/` or
`packages/satellite-test-kit/`. Corpus is `dirs: ['packages']` filtered to
`path.includes('/src/') || path.includes('/providers/')` (`:115-119`).

> **TRAP.** `/stubs/` is exempt — and **every migration stub hardcodes the literal**. E.g.
> `packages/billing/stubs/migrations/0001_create_billing_customers_table.stub:18`:
> `this.schema.withSchema('backoffice').createTable(this.tableName, …)`. Same in
> `create_worm_ledger_table.stub:10`. So a host that renames `backofficeSchemaName` gets
> runtime code that honours the rename and **migrations that create the tables in the wrong
> schema**. `apps/rental/config/multitenancy.ts:23` and `examples/api/config/multitenancy.ts:45`
> both use the literal `'backoffice'`, so the divergence is untested. Any new money migration
> inherits this: do not assume the schema name is configurable for DDL.

---

## 4. `scripts/check-backoffice-isolation.mjs` — read in full (105 lines)

**Regexes, verbatim** (`:35-37`):

```js
const QUERY_RE = new RegExp(`\\b(${BACKOFFICE_MODELS.join('|')})\\.query\\(`)
const SCOPE_RE = /tenant_?id/i
const EXEMPT_RE = /backoffice-scope-exempt/
```

`BACKOFFICE_MODELS` is **discovered, not hand-listed** (`:33`), via
`scripts/lib/discover-backoffice-models.mjs`, whose own regex is
`/\bclass\s+([A-Za-z0-9_]+)\s+extends\s+BackofficeBaseModel\b/g`
(`discover-backoffice-models.mjs:15`). As of HEAD that discovers 16 classes across
`packages/*/src/`: 5 billing (`BillingCustomer`, `BillingInvoiceSnapshot`,
`BillingProcessedEvent`, `BillingSubscription`, `BillingUsageEvent`), 9 core, 1
`satellite-template`, 1 sso.

**The scanner** (`:39-53`):

```js
function scan(text) {
  const lines = text.split('\n')
  const violations = []
  for (let i = 0; i < lines.length; i++) {
    const m = QUERY_RE.exec(lines[i])
    if (!m) continue
    const end = Math.min(lines.length, i + 6)
    const stmt = lines.slice(i, end).join('\n')
    const marker = lines.slice(Math.max(0, i - 1), end).join('\n')
    if (SCOPE_RE.test(stmt) || EXEMPT_RE.test(marker)) continue
    violations.push({ line: i + 1, model: m[1] })
  }
  return violations
}
```

- **Window size: 6 lines** — `i` through `i + 5` inclusive (`const end = Math.min(lines.length, i + 6)`).
- **Exemption marker: `// backoffice-scope-exempt: <reason>`**, matched by the bare substring
  `backoffice-scope-exempt` anywhere in lines `i-1 … i+5` (`:48`). The `: <reason>` suffix is
  **documentation convention, not enforced** — `EXEMPT_RE` is `/backoffice-scope-exempt/` with no
  capture and no requirement of a reason.
- Corpus (`:74-78`): tracked files under `dirs: ['packages']` matching
  `/^packages\/[^/]+\/src\//`. Model definition files are skipped:
  `if (rel.includes('/models/satellites/')) continue` (`:84`).

**What it can see**: a literal `SomeBackofficeModel.query(` on one line, where a
`tenant_id`/`tenantId` token appears within the next six lines.

**What it CANNOT see** (each of these is a live bypass a money designer must not rely on the
guard to catch):

1. **A filter more than 5 lines below the `.query(`** — a long builder chain scopes on line
   `i+7` and the guard reports a violation (false positive) *or*, worse, the reverse: a chain
   that mentions `tenant_id` in an unrelated `select('tenant_id')` or `orderBy('tenant_id')`
   within the window **passes** with no filter at all. `SCOPE_RE` is `/tenant_?id/i` — it does
   not require `.where`. **This is a permissive detector.**
2. **Anything that is not `.query(`** — `Model.find()`, `Model.all()`, `Model.first()`,
   `Model.updateOrCreate()`, `Model.create()`, `Model.truncate()`, a relation traversal, or
   `db.from('backoffice.x')` raw SQL. None match `QUERY_RE`.
3. **An aliased or re-exported model**: `import X as Y` then `Y.query()` — the class *name*
   must appear literally.
4. **Anything outside `packages/*/src/`** — `apps/rental/**`, `examples/api/**`, every
   `tests/` tree, and any host application code. A host's money query is completely
   unguarded.
5. **`/models/satellites/` files themselves** (`:84`) — a scope in a model's own static helper
   is invisible.
6. `.query(` split across lines (`Model\n  .query()`).

**`--self-test`: YES, with control fixtures** (`:55-70`) — three checks, one known-bad and two
known-good:

```js
const bad = 'const x = TenantWebhook.query()\n  .where(\'id\', id)\n  .first()'
const goodScoped = 'TenantWebhook.query()\n  .where(\'tenant_id\', tenantId)'
const goodExempt = '// backoffice-scope-exempt: sweep\nTenantWebhook.query()'
const checks = [
  ['known-bad is flagged', scan(bad).length === 1],
  ['scoped query passes', scan(goodScoped).length === 0],
  ['exempt query passes', scan(goodExempt).length === 0],
]
```

It exits before the real scan (`:69`). Note the self-test **hardcodes `TenantWebhook`**, so it
depends on discovery having found that class; `:32` says discovery "falls back gracefully in
--self-test" but there is no explicit fallback in `discover-backoffice-models.mjs` — an empty
discovery would make `QUERY_RE` the pathological `\b()\.query\(`.

**The corpus cannot be silently empty**: `trackedFiles` (`scripts/lib/tracked-files.mjs:75-81`)
**throws** when it matches zero files, and refuses any `dirs` entry containing `*`
(`:53-61`). The header (`:1-30`) documents why: a `**` git pathspec silently dropped 110 files
across eleven guards, and "a scan with nothing to scan is indistinguishable from a scan that
found nothing wrong".

There is a parallel Japa spec enforcing the same rule at unit time:
`backoffice_models_tenant_scoped.spec.ts` (named at `check-backoffice-isolation.mjs:15-17`).
`check-backoffice-isolation.mjs` is registered in `npm run check`
(`scripts/check.mjs:26`), alongside `check-no-hardcoded-backoffice.mjs` (`:27`),
`check-migration-order.mjs` (`:17`) and `check-satellite-migrations.mjs` (`:47`).

---

## 5. Migration mechanics

### 5.1 How Lucid runs migrations here

`packages/core/src/services/isolation/tenant_migration_runner.ts`:

```ts
export async function runTenantMigrations(
  connectionName: string,
  opts: MigrateOptions,
  deps: TenantMigrationDeps = {}
): Promise<MigrateResult>                                             // :40-44

const runAgainst = async (name: string): Promise<MigrateResult> => {
  const runner = new MigrationRunner(db, app, { ...opts, connectionName: name })
  await runner.run()
  if (runner.error) throw runner.error
  return { executed: runner.migratedFiles ? Object.keys(runner.migratedFiles).length : 0 }
}                                                                     // :50-55
```

Key facts a designer must build against:

- **Lucid's `Migrator` resolves its directories from the CONNECTION's `migrations.paths`, never
  from its options bag** (`:28-30`). Extra paths (satellite per-tenant migrations) are folded
  in by **cloning the tenant connection into a throwaway registration**
  `__migpaths_<connectionName>_<seq>` whose `migrations.paths` is
  `[...basePaths, ...extra]`, running against that, and releasing it in a `finally`
  (`:66-78`). `basePaths` falls back to `['database/migrations']` (`:67`).
- That temp clone is **a second real pool outside the driver LRU's accounting**, so it is gated
  by `runWithinOperationalBudget` (`:65`), itself bounded by
  `isolation.operationalConnectionBudget` (default 4 —
  `packages/core/src/types/config/isolation.ts:142-153`) and clamped to
  `maxTenantConnectionsHardCeiling`.
- `seq` is a **module-level monotonic counter** (`:20`) — a process-global. Two concurrent
  `migrate()` calls in one process are safe; two processes are not distinguished.
- `migration:run` **sorts by filename** (`scripts/check-migration-order.mjs:3`), and Lucid
  breaks a timestamp tie **alphabetically** (`:6-10`).

### 5.2 Transaction behaviour

Lucid wraps **each migration in its own transaction**. This is stated as a load-bearing
assumption at `packages/core/src/services/tenant_healer.ts:179-190`:

> Lucid runs each migration in its own transaction, so the colliding migration rolls back
> cleanly and any earlier migrations that committed are forward progress … **Assumption + known
> limitation**: this relies on Lucid wrapping each migration in a transaction. A migration that
> opts OUT (`static disableTransactions = true`, needed for `CREATE INDEX CONCURRENTLY` etc.)
> that creates one object and then collides on a later DDL statement leaves the first object
> un-rolled-back and unrecorded, so a re-heal would re-collide on that orphan and never
> converge. That combination … **is unsupported by the benign net**; such migrations should be
> authored idempotently (`IF NOT EXISTS`).

The benign-collision net keys off SQLSTATEs in `DUPLICATE_OBJECT_SQLSTATES`
(`tenant_healer.ts:160`, set defined just above the excerpt), walking up to 8 links of
`.originalError ?? .cause` to find a code (`pgErrorCode`, `:168-175`).

### 5.3 `disableTransactions` in the repo

Repo-wide grep: **exactly one production use**.

`packages/ai/tenant_migrations/1785196800000_bind_ai_embeddings_to_tenant.ts:41` —
`static disableTransactions = true`. Its rationale (`:34-38`) is the template a money migration
should copy if it ever needs one:

> Transactions are disabled deliberately. Inside one transaction the ACCESS EXCLUSIVE lock
> taken by `ADD CONSTRAINT` would be held until commit, so the validation scan would run under
> it and the `NOT VALID` split would buy nothing. **Every statement is written to be
> re-runnable**, so a run interrupted partway (a lock timeout during validation, say) is
> repaired by running it again.

`:26-32` also states the lock/cost model explicitly: adding a `NOT NULL` column with a constant
default is metadata-only on PG 11+, and the CHECK is added `NOT VALID` then validated under
SHARE UPDATE EXCLUSIVE, concurrent with reads and writes — **no table rewrite**.

Also notable in that file: a per-tenant migration cannot be told which tenant it is running
for. Lucid hands it a query client only (`:59-72`). It recovers the tenant by asking Postgres
`SELECT current_database() AS database, current_schema() AS schema` (`:90-92`) and requiring the
active driver's `schemaName()`/`databaseName()` to agree (`:97-108`). **A money migration that
needs the tenant id must do the same, or be a backoffice migration.**

### 5.4 How satellite stubs get published

`packages/core/configure.ts`:

```ts
export const SATELLITE_BUNDLES: Record<string, string[]> = {          // :78-98
  audit: ['create_tenant_audit_logs_table'],
  feature_flags: ['create_tenant_feature_flags_table'],
  webhooks: ['create_tenant_webhooks_table', 'create_tenant_webhook_deliveries_table'],
  branding: ['create_tenant_brandings_table'],
  metrics: ['create_tenant_metrics_table', 'create_tenant_custom_metrics_table',
            'create_tenant_metrics_monthly_table'],
  quotas: ['create_tenant_plans_table'],
}

export const OPT_IN_BUNDLES: Record<string, string[]> = {             // :107-120
  'rls': ['enable_rls_tenant_isolation'],
  'rls-backoffice': ['enable_rls_backoffice_isolation'],
  'maintenance': ['add_maintenance_to_tenants_table'],
}

export const ALL_FEATURES = Object.keys(SATELLITE_BUNDLES)            // :122
export const KNOWN_FEATURES = [...ALL_FEATURES, ...Object.keys(OPT_IN_BUNDLES)]  // :123

export function resolveMigrationStubs(selected: string[]): string[]   // :174
```

`resolveMigrationStubs` (`:174-187`) flattens selected features into ordered stub names —
selection order, then bundle order, deduped by first appearance, unknown features skipped.

> **TRAP — an orphan stub.** `packages/core/stubs/migrations/create_worm_ledger_table.stub`
> **is in no bundle**. Grep for `worm_ledger_table` finds only the stub itself, the two
> already-published host copies (`examples/api/database/migrations/backoffice/0021_create_worm_ledger_table.ts`,
> `apps/rental/database/migrations/backoffice/0020_create_worm_ledger_table.ts`), and two crypto
> test references. So `configure --with=<anything>` **cannot publish the WORM ledger**; the host
> copies were placed by hand. `check-migration-order.mjs` verifies bundle→stub exists
> (`:270-273`) but **never** stub→bundle, so the orphan is invisible to CI. If the money design
> assumes "the WORM ledger is a configure feature", it is not.

The publish loop (`configure.ts:533-556`):

```ts
const resolved = resolveMigrationStubs(selectedCore)
const existing = await listExistingMigrations(migrationsDir)
const { toPublish, skipped } = filterAlreadyPublished(resolved, existing)
const before = await snapshotMigrationDir(migrationsDir)
for (const name of toPublish) {
  await codemods.makeUsingStub(stubsRoot, `migrations/${name}.stub`, {})
}
await finalizeNewMigrations(migrationsDir, before, toPublish)
```

`:538-539` notes the snapshot is taken **after** the unconditional `tenants` migration, "whose
fixed zero prefix is load-bearing (`--with=maintenance` ALTERs that table) and must not be
re-stamped".

`packages/core/src/sdk/configure_kit.ts`:

```ts
export function filterAlreadyPublished(stubs: string[], existing: string[])
  : { toPublish: string[]; skipped: string[] }                        // :50-53
export async function listExistingMigrations(dir: string): Promise<string[]>  // :71
export function satelliteMigrationDirs(hostRoot: string, satellites: DiscoveredSatellite[]): string[]  // :176-179
export function migrationSlug(packageName: string): string            // :296
export async function snapshotMigrationDir(dir: string): Promise<Set<string>>  // :342
export function stubMigrationName(stubFile: string): string           // :354
export async function finalizeNewMigrations(dir: string, before: Set<string>, order: string[], slug?: string): Promise<void>  // :392-397
export async function publishSatellite(codemods, satellite, hostMigrationsDir): Promise<{ published: string[]; skipped: string[] }>  // :453-457
```

**`isStubPublished`** (`:317-321`) — NOT exported, module-private:

```ts
function isStubPublished(stub: string, existing: string[], slug: string): boolean {
  const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const re = new RegExp(`^\\d+_(?:${esc(slug)}__)?${esc(stub)}\\.ts$`)
  return existing.some((file) => re.test(file))
}
```

Its documented cost (`:303-315`): it also matches the **legacy un-namespaced** `<ts>_<stub>.ts`,
so "if a DIFFERENT satellite later ships a stub with the same basename while a legacy file
already exists for it, the newcomer is treated as already-published" — i.e. **its table is
silently never created**. Mitigation is a naming convention, not a mechanism: "Name your
migration's TABLE for your package". **A `conto` package reusing a basename another satellite
already published is a silently-missing-table hazard.**

**`finalizeNewMigrations`** (`:392-429`) — the whole point (`:368-390`): stubs each name
themselves `${Date.now()}_<name>.ts`, so two stubs rendered in the same millisecond tie and
Lucid breaks the tie alphabetically. Two real shipped bugs are named:
`tenant_webhook_deliveries` sorted ahead of the `tenant_webhooks` its FK points at, and
billing's `add_processing_status_…` sorted ahead of the `create_…` it alters. The fix: the i-th
name in `order` gets `base + i` where
`const base = Math.max(Date.now(), highestTimestamp(before) + 1)` (`:416`), padded to
`TIMESTAMP_WIDTH = 13` (`:335`, `:422`). Target filename:
`` `${stamp}_${slug ? `${slug}__` : ''}${name}.ts` `` (`:423`). **A rename whose target already
exists is skipped** (`:424`) — never clobbers. Core publishes its own stubs **un-namespaced**
(`:390`; `configure.ts:548` passes no slug).

**`satelliteMigrationDirs`** (`:176-185`) returns **root-relative, forward-slashed** paths, and
the reason is a hard constraint (`:169-174`): `tenant:migrate` folds these into
`MigrateOptions.extraMigrationPaths`, Lucid resolves each with `new URL(dir, app.appRoot)`, and
**an absolute path breaks on Windows** because the drive letter `C:` parses as a URL scheme.
Only satellites declaring `perTenantMigrations` contribute (`:181`).

`publishSatellite` (`:453-501`): refuses a migrations dir that escapes the package root
(`:462-467`), reads `.stub` files in `readdir().sort()` order (`:471`, `:478-480`), skips
already-published (`:484`), snapshots (`:491`), publishes via `codemods.makeUsingStub`
(`:493-495`), then `finalizeNewMigrations(hostMigrationsDir, before, published, slug)` (`:498`).

**Ordering policy guard** — `scripts/check-migration-order.mjs`. `analyzeStub` (`:50-80`) reads
`protected tableName = '…'`, `.createTable(` → creates, `.alterTable(` and `.inTable(` →
references, plus a raw-SQL `ALTER TABLE` regex
`/ALTER\s+TABLE\s+(?:IF\s+EXISTS\s+)?(?:"?\w+"?\s*\.\s*)?"?(\w+)"?/gi` (`:73`).
**A stub that interpolates its table name (`ALTER TABLE ${t}`) simply does not match**
(`:71-72`) — which is exactly what both RLS stubs do, so **neither RLS stub's dependencies are
checked by this guard**. `ordinalProblems` (`:143-162`) requires every stub in a 2+-stub
satellite dir to carry an `NNNN_` prefix. It has a `--self-test` with 15 assertions
(`:164-225`).

---

## 6. The declared PostgreSQL floor

**Where 14 is published** (three places, all prose):

- `README.md:118` — `- **PostgreSQL 14+** (PostgreSQL-only by design)`
- `packages/core/README.md:130` — identical line
- `docs/reference/production-checklist.md:29` —
  `| PostgreSQL (server)         | 14+ (16 recommended) | Yes |`
- also `docs/start/why.md:71` (`<LasagnaCard … title="PostgreSQL 14+">`),
  `docs/start/quickstart.md:15`, `docs/start/tutorial/index.md:36`,
  `docs/.vitepress/theme/components/HomeStack.vue:30`.

**What enforces it: NOTHING.**

Searched: `server_version`, `server_version_num`, `current_setting('server_version…`,
`SELECT version()`, `pg_version`, `MIN_PG`, `pgFloor`, `versionFloor`, `>= 14`, `14+`, and every
file under `scripts/`. Findings:

- The only `SELECT version()` in the repo is `benchmarks/src/harness/provision.ts:51`, and it
  records a label into benchmark metadata (`benchmarks/src/harness/env.ts:30`).
- **No `scripts/check-*.mjs` mentions a PostgreSQL version.** The 76 entries in `scripts/`
  contain no version gate.
- **No doctor check covers it.** The 15 checks in
  `packages/core/src/services/doctor/checks/` are: circuit_breaker, connection_pool,
  failed_tenants, long_running_queries, membership_gate, metrics_freshness, migration_drift,
  migration_state, pgbouncer, pgvector_extension, provisioning_stalled, queue_stuck,
  replica_lag, schema_drift, tenant_lifecycle. None probes the server version.
- **No `engines` field declares it** — `package.json:17` and the per-package `engines` blocks
  are Node-only.
- **CI never runs against 14.** `.github/workflows/ci.yml:953` and `:1081` both pin
  `image: postgres:16-alpine`; `deploy/docker-compose.prod.yml:19,53` and
  `deploy/docker-compose.e2e.yml:14,44` pin `postgres:16-alpine`;
  `CONTRIBUTING.md:59` suggests `postgres:15`. **The floor is 14 and nothing in the repo has
  ever executed against 14.**

The design docs already flag this: `design/conto-universal-monetization/CLOSURE-RECORD.md:43`
— *"N8 | The PostgreSQL 14 floor is watched by nobody … the scan is new work"*. That is
**correct**, and confirmed here.

Practical consequence for a money design: any construct newer than 14 (`MERGE` is 15,
`security_invoker` views are 15, `NULLS NOT DISTINCT` is 15, `ANY_VALUE` is 16, `pg_stat_io`
is 16) will pass every gate in this repo and fail at a customer's 14 server.

---

## 7. Views

**No migration or stub in this repository creates a VIEW of any kind.**

Searched (case-sensitive, whole repo): `CREATE VIEW`, `CREATE OR REPLACE VIEW`,
`CREATE MATERIALIZED VIEW`, `.createView`, `createViewOrReplace`, `dropView`,
`security_invoker`, `INSTEAD OF INSERT|UPDATE|DELETE`. **Zero matches.**

Consequences a designer must internalise:

- **`security_invoker` does not appear anywhere.** There is no precedent, no test, and no
  version guard for it — and it is a **PostgreSQL 15+** feature, i.e. **above the declared 14
  floor**. A design that puts the money ledger behind a `security_invoker` view raises the
  floor and nothing in the repo would catch that.
- **`INSTEAD OF` triggers do not exist.** The repo's only triggers are the append-only
  `BEFORE UPDATE / BEFORE DELETE / BEFORE TRUNCATE` guards on the WORM ledger and the audit
  tables (`create_worm_ledger_table.stub:59-78`, `create_tenant_audit_logs_table.stub`,
  `packages/ai/stubs/migrations/0001_create_ai_audit_logs_table.stub`).
- **The RLS boot probe would not see a view anyway** — `WHERE … c.relkind = 'r'`
  (`rls_boot_probe.ts:117`) restricts to ordinary tables.

---

## 8. The existing append-only precedent (what NOT to reinvent)

`packages/core/stubs/migrations/create_worm_ledger_table.stub` is the closest thing in the repo
to a money ledger, and a `conto` design should either extend it or state why it does not.

Table shape (`:10-42`): `id uuid PRIMARY KEY DEFAULT gen_random_uuid()`, `tenant_id uuid NOT
NULL`, `seq bigint NOT NULL`, `checksum char(64) NOT NULL`, `prev_checksum char(64) NULL`,
`action string NOT NULL`, `subject_hash char(64) NULL`, `category`, `reason`,
`metadata jsonb NOT NULL DEFAULT '{}'`, `occurred_at timestamptz NOT NULL`,
`created_at timestamptz NOT NULL DEFAULT now()`, plus
`table.unique(['tenant_id','seq'], 'worm_ledger_tenant_seq_uq')` and
`table.index(['tenant_id','created_at'], 'worm_ledger_tenant_created_idx')`.

Chain definition (`:14-18`): `checksum = sha256(canonical(row, seq) + '\n' + prev_checksum)`,
computed **in the writer**; `UNIQUE(tenant_id, seq)` backs an **advisory-locked** writer.

Immutability (`:44-79`), issued via `this.defer(async (db) => …)`:

```sql
CREATE OR REPLACE FUNCTION backoffice.worm_ledger_no_mutate()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'worm_ledger is append-only; UPDATE/DELETE is forbidden'
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;
```

Three triggers: `worm_ledger_no_update` (BEFORE UPDATE, FOR EACH ROW), `worm_ledger_no_delete`
(BEFORE DELETE, FOR EACH ROW), `worm_ledger_no_truncate` (**BEFORE TRUNCATE, FOR EACH
STATEMENT** — `:71-78`, because "TRUNCATE bypasses per-row triggers"). All three
`DROP TRIGGER IF EXISTS` first, so re-running is safe. The chosen error code is
`insufficient_privilege` → SQLSTATE **`42501`**, the same code the design docs expect from a
column-privilege `REVOKE` — but produced by a trigger, not a grant.

`:46-48` states the design rationale explicitly: the triggers "fire on every UPDATE/DELETE
regardless of role (**unlike REVOKE, which the table owner bypasses**). This is why the
two-phase shred marks COMMITTED by APPENDING a second row, never by UPDATE-ing the PENDING
one."

The verification counterpart is a **compliance control, not a doctor check**:
`packages/core/src/services/compliance/controls/audit_immutability_control.ts` — id
`'audit-immutability'` (`:15`), frameworks `soc2:CC7.2`, `soc2:CC7.3`, `gdpr:art30`,
`iso:A.8.15`, `hipaa:164.312(b)`, `hipaa:164.312(c)(1)` (`:17-24`). It checks for exactly three
trigger names on `tenant_audit_logs` (`:3-7`) via:

```sql
SELECT t.tgname
  FROM pg_trigger t
  JOIN pg_class c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = ?
   AND c.relname = 'tenant_audit_logs'
   AND t.tgname = ANY(?)
```

bound `[schema, TRIGGERS]` (`:33-42`). `:29-32` calls out that `nspname` **must** be the
configured schema, not a hardcoded `'backoffice'`. **There is no equivalent control for
`worm_ledger`** — the WORM ledger's triggers are verified by nothing.

---

## 9. Consolidated trap list

1. **`app.backoffice_tenant_id` has no setter.** Publishing `--with=rls-backoffice` and running
   the migration makes every tenant-scoped backoffice query return zero rows. (`§1.2`)
2. **The backoffice stub's `TABLES` list is already incomplete.** It names 8 tables and omits
   `tenant_custom_metrics` (shipped in the `metrics` bundle — `configure.ts:88-92`),
   `worm_ledger`, `tenant_sso_configs`, all five `billing_*` tables, and all `ai_*` tables. A
   money table added to the backoffice schema gets **no** protection unless someone hand-edits
   the published migration. (`§1.1`)
3. **The backoffice stub's `to_regclass` guard skips silently; the tenant stub's `RAISE
   EXCEPTION` does not.** Copying the wrong one gives a migration that "succeeds" with zero
   policies applied. (`§1.1`)
4. **The RLS boot probe never runs on the default driver.** It is gated on
   `choice === 'rowscope-pg'` (`isolation_wiring.ts:87`) while the default is `schema-pg`
   (`:55`). (`§1.2`)
5. **`isolation.rowScopeRls`'s own doc comment says it is "not a runtime check". It is.**
   (`isolation.ts:62-63` vs `isolation_wiring.ts:87-101`) (`§1.3`)
6. **The RLS integration proof self-skips on every developer machine** (superuser DB user), and
   only fails loudly when `RLS_DB_USER` is set. Green locally proves nothing.
   (`isolation_rowscope_rls.spec.ts:56-64,121`) (`§1.4`)
7. **`check-backoffice-isolation.mjs` is a permissive detector**: `SCOPE_RE = /tenant_?id/i`
   over a 6-line window with no requirement that the token be a `where`, and it only sees
   `<Model>.query(` in `packages/*/src/`. A host app's money query is entirely unguarded.
   (`§4`)
8. **Migration stubs hardcode `withSchema('backoffice')` and the guard exempts `/stubs/`.**
   Runtime honours `backofficeSchemaName`; DDL does not. (`§3`)
9. **`create_worm_ledger_table.stub` is in no bundle** and cannot be published by `configure`;
   `check-migration-order.mjs` never checks for orphan stubs. (`§5.4`)
10. **`isStubPublished` can silently skip a new satellite's migration** whose basename collides
    with a legacy un-namespaced file — the table is never created, no error. (`§5.4`)
11. **The PG 14 floor is prose only, and CI has never run against 14** (always
    `postgres:16-alpine`). A 15/16-only construct ships green. (`§6`)
12. **`satelliteMigrationDirs` must stay root-relative** — an absolute path breaks
    `new URL(dir, app.appRoot)` on Windows, and the team develops on Windows.
    (`configure_kit.ts:169-174`) (`§5.4`)
13. **A per-tenant migration is not told its tenant.** It must recover it from
    `current_database()` / `current_schema()` and cross-check against the active driver's
    namer, or fail loudly. (`bind_ai_embeddings_to_tenant.ts:59-109`) (`§5.3`)
14. **`disableTransactions = true` voids the healer's benign-collision net** unless every
    statement is independently re-runnable. (`tenant_healer.ts:184-190`) (`§5.2`)
15. **`withTenantRls` does not open a `tenancy.run()` scope**, and any query inside it that
    ignores `trx` gets zero rows, not an error. (`rls.ts:117-126`) (`§1.3`)
16. **`provisionConnectionName` silently falls back to the app's own connection** with only a
    logger warning when unset. (`vector_provisioning.ts:114-117,172-178`) (`§2.3`)

---

## 10. Quick file index

| Path | Why it matters |
|---|---|
| `packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub` | the backoffice policy, unwired |
| `packages/core/stubs/migrations/enable_rls_tenant_isolation.stub` | the tenant policy, wired |
| `packages/core/stubs/migrations/create_worm_ledger_table.stub` | the append-only ledger precedent |
| `packages/core/src/services/isolation/rls.ts` | `setTenantRlsGuc` / `withTenantRls` |
| `packages/core/src/services/isolation/rls_boot_probe.ts` | catalog probe + fail-closed asserts |
| `packages/core/src/providers/installers/isolation_wiring.ts` | the probe's only call site |
| `packages/core/src/services/isolation/tenant_migration_runner.ts` | how migrations actually run |
| `packages/core/src/services/tenant_healer.ts` | per-migration transaction assumption |
| `packages/core/src/utils/backoffice_table.ts` | `qualifyBackofficeTable` |
| `packages/core/src/services/isolation/identifier.ts` | `SAFE_IDENT` + NFKC policy |
| `packages/core/src/isthmus/guarded_identifier.ts` | `assertSafeIdentifier` (throws + audits) |
| `packages/core/src/types/config/isolation.ts` | `IsolationConfig` (incl. the stale `rowScopeRls` doc) |
| `packages/core/src/types/config.ts:411-429` | `PluginReadOnlyConfig` (the only role credentials in config) |
| `packages/core/configure.ts` | `SATELLITE_BUNDLES` / `OPT_IN_BUNDLES` / `resolveMigrationStubs` |
| `packages/core/src/sdk/configure_kit.ts` | `isStubPublished` / `finalizeNewMigrations` / `satelliteMigrationDirs` |
| `packages/core/src/services/compliance/controls/audit_immutability_control.ts` | the only trigger-existence verifier |
| `scripts/check-backoffice-isolation.mjs` | the tenant-scoping guard |
| `scripts/check-no-hardcoded-backoffice.mjs` | the schema-literal guard |
| `scripts/check-migration-order.mjs` | the publish-order guard |
| `scripts/lib/tracked-files.mjs` | empty-corpus refusal (the anti-false-green door) |
| `packages/core/tests/@guarantees/isolation/integration/isolation_rowscope_rls.spec.ts` | the enforcement proof |
| `packages/core/tests/fixtures/config/database.ts` | `rls_probe` / `rls_probe_single` / `plugin_ro` |
| `.github/workflows/ci.yml:567-605` | the only `CREATE ROLE` + `GRANT` for tests |
| `packages/crypto/stubs/migrations/create_crypto_wrapped_deks_rowscope.stub` | the only shipped table born with RLS on |
| `packages/ai/tenant_migrations/1785196800000_bind_ai_embeddings_to_tenant.ts` | the only `disableTransactions = true` |
