# Old-tree measurements behind the cross-tenant review of 2026-09-16

Every line below was run on 2026-09-16 against `C:\multitenancy-package` at commit `e861abd`, the
commit the bundle's line numbers cite. The working tree there carried thirteen untracked entries, all
older than the review: design bundles, two `bash.exe.stackdump` files, a stray file named `&1`, and three
migration files under `apps/rental/database/migrations/backoffice/`, which sit inside section 4's grep
path and contain no `unscoped(`. No tracked file was modified. These are historical measurements of the
package sol replaces, not gates. **Corrected the same day** after the review's panel, which found the
first version saying three untracked files, fourteen resolved handlers and twenty grep lines.

## 1. The admin's reads leave no record, and two of them read the fleet

`admin-get-audit.mjs` maps every `router.get(` in `packages/admin/src/routes.ts` to its handler and
asks whether the handler's body calls `auditAdminAction(`. Output, `admin-get-audit.txt`:

- 14 `GET` handlers matched, 12 resolved by the script; 2 more routes are the inline `/openapi.json` and
  `/docs` closures (`routes.ts:256` and `:260`), which serve no tenant data.
- The two unresolved handlers are the `/actions` routes, whose controller is built with an argument
  (`routes.ts:242`, `new AdminActionsController(actionGuards)`); read by hand,
  `controllers/admin_actions_controller.ts:50` (`list`) and `:55` (`contractVersion`) write none, and
  the file's only audit call is at `:34`, inside the dispatch handler.
- The twelve resolved handlers all return tenant data or tenant state, and none writes an audit row.
  Ten of them are per tenant, `/tenants/:id` and everything under it. Two read the fleet: `GET /tenants`
  lists every tenant through the repository (`admin_controller.ts:50-65`, `repo.all(...)`), and `GET
  /health/report` runs the doctor with no tenant option (`admin_controller.ts:186-194`), which walks
  every tenant, deleted ones included (`packages/core/src/services/doctor/doctor_service.ts:57-73`,
  `repo.each(..., { includeDeleted: true })`).
- The per-tenant reads go through services handed the raw tenant id, for example
  `controllers/metrics_controller.ts:22-23`, `svc.getForTenant(tenant.id, days)`, and
  `controllers/audit_logs_controller.ts:24-25`, `svc.listForTenant(tenant.id, page, limit, ...)`.
- One host middleware gates every admin route alike: the routes accept a single `middleware` option,
  documented as "Middleware applied to every admin route" (`routes.ts:53-54`), and apply it to the whole
  group (`routes.ts:248-250`).
- `grep -rn "auditAdminAction(" packages/admin/src --include=*.ts` returns 21 lines: the definition at
  `controllers/helpers.ts:49` and 20 call sites, all in mutating handlers.

## 2. A mutation with no resolver is recorded with no actor

`packages/admin/src/controllers/helpers.ts:64-65`:

```
      actorType: 'admin',
      actorId: actorId ?? null,
```

The docblock above it (`:44-47`) states the choice: a config mutation writes a row with `actorId:
null` when no resolver is wired. `packages/admin/src/admin_actor.ts:6-12` states the rule that the
acting admin's identity comes only from the host's resolver and never from the request body.

## 3. The admin is a satellite-shaped private package, not an application

`packages/admin/package.json`: `"private": true`, exports `.` and `./provider`, and declares a
`lasagnaSatellite` block (`name: "admin"`, `satelliteApi: 1`, `pluginApiVersion: 1`,
`minMergedCoverage`, `provider`, `install`, `docs`), with `@adonisjs-lasagna/saas-tenancy` and
`@adonisjs-lasagna/sso` among its peers.

## 4. `unscoped()` has no production caller

```
grep -rn --include=*.ts "unscoped(" packages/*/src apps \
  | grep -v "\.spec\.\|/tests/\|node_modules\|/build/" | grep -v ":\s*\*\|:\s*//" \
  | grep -v "export function unscoped"
```

Every remaining hit is a string: the three `ref:` texts at `packages/core/src/isthmus/registry.ts:394`,
`:410` and `:442`, and the refusal messages at `packages/core/src/models/scoping.ts:81`, `:84`,
`:213`, `:229` and `:244`. No production file calls the function. The satellites that name it
(`packages/ai/src/gateway/access_gate.ts:200`, `jobs/index.ts:134`,
`services/ai_retrieval_gate_check.ts:61`) do so in a metadata string or a docblock.

## 5. The bypass event carries no actor, and its limiter drops silently

- `packages/core/src/models/scoping.ts:33`: `unscoped<T>(fn, opts?: { reason?: string })`, the reason
  optional.
- `packages/core/src/models/scope_bypass_audit.ts:52`: `actorType: 'system'`, and the entry carries no
  `actorId`.
- `scope_bypass_audit.ts:12`: `MAX_PER_WINDOW = 50` over a 10 second window. `suppressedInWindow` is
  written at `:15`, `:25`, `:28` and `:39` and read nowhere in `packages/core/src`
  (`grep -rn suppressedInWindow packages/core/src`), so every bypass past the fiftieth in a window is
  neither recorded nor counted anywhere an operator can see.

## 6. The backoffice RLS stub admits no cross-tenant read, and its comment says otherwise

`packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub`:

- `:61-62`: the policy is
  `USING ((tenant_id)::text = nullif(current_setting('app.backoffice_tenant_id', true), ''))` with the
  same `WITH CHECK`, and no other policy.
- `:20` advises resetting the setting to `''` for "the genuinely cross-tenant sweeps", `:23` says an
  unset or empty setting "matches no rows", and `:26-27` says a sweep "needs the GUC UNSET" because
  "under this policy it would otherwise return zero rows" (one sentence of the stub, split here at a
  dash). Under the policy at `:61-62` an unset and an empty setting both return zero rows, so no
  spelling the comment offers reads more than one tenant. The engine run in `../engine/RESULT.txt`,
  claims O2, O3 and O5, observes it.
- `:28-29` states, in the comment and nowhere in code, that "The app's runtime role must NOT have
  BYPASSRLS or SUPERUSER".
- `:34-43` is the hand-written `TABLES` list, which includes `tenant_webhook_deliveries` at `:42`, and
  `:44` sets `TENANT_COLUMN = 'tenant_id'`; the loop at `:50-64` skips a relation that does not exist
  and not one that exists without the column. Section 10 shows that relation has no such column; the
  engine run's claim O6 shows the loop's policy failing with `42703` on a relation shaped that way.

## 7. Reporting reads the shared plane raw, records nothing, and is fresh to the day at best

- `packages/reporting/src/reporting_service.ts:259`:
  `return { conn: db.connection(cfg.backofficeConnectionName), schema: cfg.backofficeSchemaName }`.
- `:47` describes the service as "Cross-tenant reporting over the backoffice `tenant_metrics` table",
  and `:106` is `getTopTenants`, which the dashboard calls for its top-N list
  (`controllers/reporting_dashboard_controller.ts:141-143`).
- `:242-245`: `getDataAsOf(): Promise<string | null>` runs `SELECT MAX(period)::text AS as_of`, so "no
  data yet" is `null`.
- `:69-82`: for a monthly aggregate with rollups enabled, the service picks the monthly rollup or the
  daily base through `chooseAggregateSource` and returns the rows without saying which it read.
- `packages/reporting/src/validate_config.ts:22-27`: the rollup read path is "Opt-in", serves
  "whole-month, fully-closed, covered windows" from `tenant_metrics_monthly`, and is "Off by default".
- `packages/reporting/src/rollup_source.ts:5-13`: the file is the "Pure source-selection for the
  optional monthly rollup", and the rollup "is ONLY eligible for whole-month, fully-closed windows".
- `packages/core/src/commands/tenant_metrics_rollup.ts:5-9` recomputes the rollup and pairs it with
  `tenant:metrics:flush` on a schedule, "flush daily, roll up after the month closes"; the flush
  command itself is `packages/core/src/commands/tenant_metrics_flush.ts:7-8`, "Flush Redis metric
  counters to the database for all tenants". So the default read path aggregates on read over a base
  table a host fills by schedule, and the old tree's own documentation pairs that schedule with a day.
- `grep -rn -i "audit\|actor" packages/reporting/src --include=*.ts` returns one line, a cache factory
  at `controllers/reporting_dashboard_controller.ts:127`, which is neither.
- `packages/reporting/package.json` declares a `lasagnaSatellite` block (`name: "reporting"`), and its
  README calls the package "Cross-tenant analytics & reporting".

## 8. The two chain tables live on the shared plane, and disagree about a tenant

- `packages/core/stubs/migrations/create_worm_ledger_table.stub:10`:
  `this.schema.withSchema('backoffice').createTable(...)`; `:12`: `table.uuid('tenant_id').notNullable()`;
  `:40`: `table.unique(['tenant_id', 'seq'], 'worm_ledger_tenant_seq_uq')`.
- `packages/core/stubs/migrations/create_tenant_audit_logs_table.stub:10`:
  `this.schema.withSchema('backoffice').createTable(...)`; `:12`: `table.uuid('tenant_id').nullable()`.
- `packages/core/src/models/satellites/tenant_audit_log.ts:14`:
  `export default class TenantAuditLog extends BackofficeBaseModel`, with `static readonly table =
  'tenant_audit_logs'` at `:15`.
- `packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub:34-35`: the `TABLES` list opens
  with `'tenant_audit_logs'`.
- `packages/core/src/services/worm_ledger_writer.ts:61` and `:86`: `readonly tenantId: string`, the
  chain keyed on a tenant; its docblock at `:5-7` places the chain "in the shared `backoffice` schema";
  `:287-289` serializes a chain with `pg_advisory_xact_lock(hashtext(?))` over a prefix and the tenant.
- `packages/admin/src/controllers/helpers.ts:70-84`: the admin's audit write catches its own failure
  and logs one `admin.audit.write_failed` line; `packages/core/src/models/scope_bypass_audit.ts:78-80`:
  the bypass write catches its failure and drops it with no line.

## 9. The central and shared planes are two connections today, and one role runs everything

- `packages/core/src/models/base/central_base_model.ts:13`: `static connection = 'public'`, with a
  naming strategy that prefixes `centralSchemaName`.
- `packages/core/src/models/base/backoffice_base_model.ts:5`: `static connection = 'backoffice'`.
- `packages/core/stubs/migrations/create_tenants_table.stub:24` creates `tenants` in the `backoffice`
  schema, and both demo applications' `Tenant` extends `BackofficeBaseModel`
  (`examples/api/app/models/backoffice/tenant.ts:43`, `apps/rental/app/models/backoffice/tenant.ts:40`).
- `packages/core/src/commands/setup_backoffice.ts:21` creates the shared schema through the default
  connection and runs its migrations with the same `db`; `services/isolation/schema_pg_driver.ts:78`
  creates every tenant schema through the application's connection. The one separate connection the
  old tree knows, `isolation.provisionConnectionName`, serves vector provisioning only and defaults to
  the central connection (`services/isolation/vector_provisioning.ts:114-116`).
- The two production files that read `rolsuper` warn about pgvector and about the AI audit triggers
  (`services/doctor/checks/pgvector_extension_check.ts:64`,
  `packages/ai/src/services/ai_audit_check.ts:85`); a crypto test helper reads it to decide whether it
  may create a database (`packages/crypto/tests/helpers/real_crypto_pg.ts:386`). `rolbypassrls` is read
  by two specs, `packages/core/tests/@guarantees/isolation/integration/isolation_rowscope_rls.spec.ts:43`
  and
  `packages/crypto/tests/@guarantees/isolation/integration/isolation_wrapped_dek_rowscope_rls_enforced_real_pg.spec.ts:70`,
  and by no production file (`git grep -n rolbypassrls -- packages`). Corrected the same day after the
  review's second panel, which found the first version saying one spec and not saying production files.

## 10. One relation on the stub's list has no tenant column

`packages/core/stubs/migrations/create_tenant_webhook_deliveries_table.stub:10-17` creates
`tenant_webhook_deliveries` in the `backoffice` schema with a `webhook_id` referencing
`backoffice.tenant_webhooks` and no `tenant_id`; the stub mentions a tenant only in its file and table
names and in the name of the table it references (`:2`, `:7`, `:16`).

## 11. Nothing asks for a tenant hierarchy

`git grep -n -i -E "hierarch|parent_?tenant|agency|sub-?tenant" -- packages/admin packages/reporting
packages/core/src`, in the old tree, returns four lines, all about Transmit channel paths or the model
inheritance hierarchy. The same pattern as `grep -rn -i -E` over this repository's
`design/core-readiness`, which the old tree does not track, returns three lines, about the plugin
exception hierarchy and the model inheritance hierarchy. No demand, admin handler or report asks for a
tenant to read another tenant's rows.
