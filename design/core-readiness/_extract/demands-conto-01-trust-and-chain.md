# Core demands extracted from Conto 17 (database trust model) and 18 (ledger chain)

I read `design/conto-universal-monetization/README.md` and `00-foundation.md` for the bundle's conventions
(the eight doctrines, the naming boundary `conto`/`billing`/`billing_*`, the "asks of core travel in one PR"
rule, and the honesty-bound template), then both target documents end to end — `17-database-trust-model.md`
(1 416 lines) and `18-ledger-chain-and-verification.md` (1 285 lines). Every core claim either document makes
was then opened in the tree rather than believed: `packages/core/src/services/isolation/rls.ts`,
`rls_boot_probe.ts`, `identifier.ts`, `isthmus/guarded_identifier.ts`, `utils/backoffice_table.ts`,
`services/worm_ledger_writer.ts`, `services/tenant_scheduler_service.ts`,
`services/audit_log_destination_registry.ts`, `services/extension_registry.ts`,
`services/compliance/controls/audit_immutability_control.ts`, `services/doctor/types.ts`,
`services/doctor/doctor_service.ts`, `services/doctor/tenant_ledger_reconcile.ts`,
`services/doctor/checks/pgvector_extension_check.ts`, `providers/installers/isolation_wiring.ts`,
`sdk/manifest.ts`, `sdk/configure_kit.ts`, `types/contracts.ts`, `types/config.ts`, `internal.ts`, the three
migration stubs the documents cite, `scripts/check-backoffice-isolation.mjs`,
`scripts/check-no-hardcoded-backoffice.mjs`, and `packages/core/tests/@architecture/docs/commands_documented.spec.ts`.
Status was decided from `packages/core/package.json`'s twenty `exports` entries and the four api-extractor
goldens in `packages/core/etc/`, plus the four `api-extractor*.json` configs, which pin only `.`, `/mixins`,
`/plugin` and `/sdk` — **no golden covers `/services`, `/internal`, `/types`, `/events` or `/health`**, so
"exported" and "in a golden" are two different facts in this table and I say which one I mean.

| # | What core must provide | Demanded by | Core anchor today | Status | Additive or breaking | Why the satellite cannot do it itself |
|---|---|---|---|---|---|---|
| 1 | Export `probeRlsCatalog`, `assertRowScopeRlsPresent`, `assertRowScopeTablesDeclared` and `RlsCatalogRow` from a subpath (`/services` or `/internal`) so a satellite can run core's RLS catalog probe instead of writing a second one | `17-database-trust-model.md` §1.3, §4.1.1 · inv 91 | `packages/core/src/services/isolation/rls_boot_probe.ts:95` / `:38` / `:78` / `:10` — all four are module-level `export`s, and the **only** importer in the repo is `packages/core/src/providers/installers/isolation_wiring.ts:4-6` | `exists but is not exported` | Additive (four new names on an existing subpath; `/internal` has no golden, `/services` has none either, so nothing moves) | §1.3 forbids a second query over the identical `FROM pg_class c JOIN pg_namespace n … WHERE n.nspname = ? AND c.relname = ANY(?)` clause, and §4.1.1 makes the boot probe the only tier that can see the four inherited `0001`–`0006` tables. Conto can build its own catalog-driven table list and feed it in — what it cannot do is reach the function to feed. Copying it is precisely the duplication the bundle exists to remove |
| 2 | Add `policyRoles: readonly string[]` to `RlsCatalogRow`, sourced from `pg_policy.polroles` on the same `FROM` clause | `17-database-trust-model.md` §1.3, §2.4 · inv 91 | `packages/core/src/services/isolation/rls_boot_probe.ts:10-22` carries exactly five fields (`table`, `rowSecurity`, `forceRowSecurity`, `policyCount`, `scopeColumnNotNull`); the query at `:106-119` counts rows in the `pg_policies` **view** and never reads `polroles` | `partially exists` (the row type ships; the field does not) | Additive — the type is a return value with no third-party constructor today | Invariant 91 compares the policy set against a declared allowlist of the two deliberately role-restricted policies (`conto_movement_integrity`, `conto_sweep_read`). A satellite that queried `pg_policy` separately would be the second copy of the `FROM` clause §1.3 refuses; the field is one more column on a query core already issues |
| 3 | Bind `relkind` in `probeRlsCatalog`'s `WHERE` instead of the literal `'r'` | `17-database-trust-model.md` §2.4 (`CONTO_PROBED_RELKINDS`) · inv 91 | `packages/core/src/services/isolation/rls_boot_probe.ts:117` — `WHERE n.nspname = ? AND c.relkind = 'r' AND c.relname = ANY(?)` | `exists but is wrong` | Additive if the parameter defaults to `['r']`; breaking if made required | A partitioned parent is `relkind = 'p'`, and `ENABLE`/`FORCE ROW LEVEL SECURITY` apply to the parent. The literal sits inside core's own SQL string: a partitioned money table under a correct policy and one under no policy both return zero rows, and they are indistinguishable to the caller. No satellite-side argument can widen a literal |
| 4 | Export `DEFAULT_BACKOFFICE_RLS_GUC` beside `DEFAULT_RLS_GUC`, and have the backoffice RLS stub read it rather than carry its own literal | `17-database-trust-model.md` §4.3 · inv 92 | `packages/core/src/services/isolation/rls.ts:29` exports `DEFAULT_RLS_GUC = 'app.tenant_id'` (in the root golden, `etc/saas-tenancy.api.md:191`); the backoffice name is a **stub literal**, `packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub:45` `const GUC = 'app.backoffice_tenant_id'` | `absent` — it would belong in `services/isolation/rls.ts` next to line 29 | Additive (one new const on a surface that already carries its sibling) | Conto can declare the constant and scan for drift, and the document says so. What no satellite can do is make **core's stub** read it: the two values must be byte-equal across two packages, and only the stub's owner can remove one of the two places the string exists |
| 5 | Give `withTenantRls`'s callback a transaction client a Lucid model can bind to, not a structural `{ rawQuery }` | `17-database-trust-model.md` §4.3 · inv 92 (`withContoScope` / `ContoScopeContext`) — **not stated as an ask by either document** | `packages/core/src/services/isolation/rls.ts:40-42` declares `RlsQueryRunner { rawQuery(...) }` and `:135-145` types the callback `fn: (trx: RlsQueryRunner) => T`. The runtime value is a Lucid transaction client; the declared type exposes one method | `exists but is wrong` (for this consumer) | Additive to the signature under `strictFunctionTypes` (existing callbacks stay assignable), but it puts a `@adonisjs/lucid` type on a public core surface, which is the real cost | §4.3 makes `withContoScope` consume `withTenantRls` rather than build a second GUC setter, and `ContoScopeContext` must hand back *repositories already bound to the transaction* — that is the whole structural argument for invariant 92. Binding a `BackofficeBaseModel` to what core hands back needs a cast today, which is the `as any` class `resolveTenantRepository()` was built to kill. The type is core's |
| 6 | Stop the backoffice RLS stub hardcoding `const SCHEMA = 'backoffice'` while every reader honours `backofficeSchemaName` (or un-exempt `/stubs/` from the hardcoded-backoffice guard) | `18-ledger-chain-and-verification.md` §10 (trap note 1) | `packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub:33` `const SCHEMA = 'backoffice'`; the guard that would catch it skips the path — `scripts/check-no-hardcoded-backoffice.mjs:84` `rel.includes('/stubs/')`. Meanwhile `packages/core/src/utils/backoffice_table.ts:22` and `probeRlsCatalog`'s `schema` argument both honour the config | `exists but is wrong` | Additive to the published surface; behavioural for a **new** install's generated migration only (an installed host holds its own copy) | This is core's own shipped stub, not conto's future one: a renamed-backoffice host today gets policies created in `backoffice` and queries issued against the configured schema. A satellite guard cannot un-exempt a repo scan, and conto's own stubs inherit the same exemption by construction |
| 7 | `audit_immutability_control` must select `t.tgenabled` and require `IN ('O','A')`, with a two-case control fixture (`DISABLE` and `ENABLE REPLICA`) | `17-database-trust-model.md` §2.4 and §7 · `18-ledger-chain-and-verification.md` §1 and §7 | `packages/core/src/services/compliance/controls/audit_immutability_control.ts:34` selects `t.tgname` and nothing else; `:44-56` returns `status: 'satisfied'` on name presence alone, against `soc2:CC7.2`, `soc2:CC7.3`, `gdpr:art30`, `iso:A.8.15` and two HIPAA citations (`:17-24`) | `exists but is wrong` | No type surface moves. **Breaking to the verdict**: a host whose triggers are present-but-disabled flips from `satisfied` to `action-needed` | The control is core's, shipped, and cited against six framework controls. A satellite cannot repair another package's compliance control, and standing up a second one is the second compliance system D-doctrine forbids. Both documents file it as a live repo defect rather than as design context |
| 8 | A shared link-rule module — `chainChecksum`, `linkChain`, `ChainTail`/`ChainLink`, `chainLockKey` — with both existing writers rewritten onto it | `18-ledger-chain-and-verification.md` §4 · inv 97, 98 | `packages/core/src/services/chain/` **does not exist**. The rule lives inline at `packages/core/src/services/worm_ledger_writer.ts:165-169` as `wormChecksum`, and AI holds a second fold in `packages/ai/src/services/ai_audit_writer.ts` | `absent` — it would belong at `packages/core/src/services/chain/chain_link.ts`, re-exported from `internal.ts` | Additive. **Verified free of golden churn**: the four `api-extractor*.json` configs point at `build/src/index.d.ts`, `models/mixins`, `sdk/plugin` and `sdk/index` only, so nothing published from `/internal` moves a golden | The link rule is the one place a divergence is undetectable until an audit: a third fold that computes `sha256(canonical + "\n" + prev)` its own way produces a self-consistent chain of wrong bytes and every constraint commits it. §4 narrows the extraction to the rule precisely because the three *walks* legitimately differ. Conto cannot rewrite core's and AI's writers onto a module it declares in its own package |
| 9 | Failing that, make `wormChecksum` / `canonicalWormFields` / `stableStringify` reachable from `/internal` — **the fallback §4 declares is not available today** | `18-ledger-chain-and-verification.md` §4 ("If core says no, conto imports `wormChecksum` from `/internal`") | `worm_ledger_writer.ts:137`, `:151`, `:165` are module-level `export`s, but `packages/core/src/internal.ts:91-92` re-exports **only** `default as WormLedgerWriter` and `type WormDb` from that module. No subpath reaches `wormChecksum` | `exists but is not exported` | Additive | The declared "if core says no" exit is not an exit: there is no import path to the function today, so a refusal on row 8 leaves conto with no option but the fourth copy the whole section exists to prevent. Whichever answer core gives, one of rows 8 or 9 has to land or §4's premise fails |
| 10 | A published partitioning of the `pg_advisory_*` key space — the namespaces and lock classes already in use, exported, so a fourth writer can know which keys are taken | `18-ledger-chain-and-verification.md` §2a, §4 (`ChainNamespace`) · inv 69, 97 | Three contenders, all private: `worm_ledger_writer.ts:27` `const WORM_LEDGER_LOCK_PREFIX = 'worm_ledger:'` used at `:288` as `pg_advisory_xact_lock(hashtext(?))` (single-key form); `services/doctor/tenant_ledger_reconcile.ts:334` `pg_try_advisory_xact_lock(1)` — deliberately contending on **Lucid's global migration lock key** — and `:28` `const RECONCILE_LOCK_CLASS = 0x4c41` used at `:339-341` in the two-key form | `partially exists` / `exists but is not exported` | Additive if the new constants only publish today's values; changing an existing key would be breaking across a rolling deploy | §4's `ChainNamespace` union bounds the three *chains* against each other and, as the document itself concedes, cannot reach invariant 69's per-command locks. It also cannot reach the two core locks above, which neither document knows about: core already uses two different lock forms and one private class id, and publishes neither. Only the owner of those two call sites can say what the space contains |
| 11 | Make core's host-seam registration gate reusable — `ExtensionRegistry`'s `assertRegistrable` (name collision, `typeof`, contract version) reachable by a satellite declaring a new host seam | `18-ledger-chain-and-verification.md` §8 (`ContoChainAnchorSink`) with `00-foundation.md` §5.9 | `packages/core/src/services/extension_registry.ts:85` `protected assertRegistrable(...)`; nine core registries extend it (`audit_log_destination_registry.ts:51`, `capability_registry.ts`, `authorizer_registry.ts`, `webhook_transformer_registry.ts`, `evaluation_strategy_registry.ts`, `bootstrapper_registry.ts`, `tenant_middleware_registry.ts`, `resolvers/registry.ts`, `isolation/registry.ts`). It appears in **no barrel and no golden** | `exists but is not exported` | Additive | §8 declines to add a return value to `AuditLogDestination` (`audit_log_destination_registry.ts:40`, `write(entry): Promise<void> | void`, at `AUDIT_CONTRACT_VERSION = 1`) and declares its own sink instead — which means a tenth host seam that needs the same boot check §5.9 mandates. Nine core surfaces get it from one base class; the satellite would write a tenth copy of a gate core already owns |
| 12 | A publisher that does not treat a differently-slugged stub as already published — the `formerPackageNames` shape, or at minimum a warning | `18-ledger-chain-and-verification.md` §10 (trap note 2) | `packages/core/src/sdk/configure_kit.ts:317-321`: `new RegExp('^\\d+_(?:' + slug + '__)?' + stub + '\\.ts$')`, called at `:484` to push the stub onto `skipped`. Its own docblock (`:303-316`) names the exposure | `exists but is wrong` | Behavioural. A naive widening that re-publishes is worse than the skip (it re-creates a live table), so the fix is a declared former-slug list, not a looser regex | The publisher is core's and runs before the satellite's own configure hook. A conto stub silently classified as published creates no table, and the host learns about it as a `42P01` at the first money write rather than at `configure`. The satellite cannot see the host's migrations directory at the moment the decision is made |
| 13 | A published way to name the host's tenant relation, for §5's re-pointed foreign key and §3's collision probe | `17-database-trust-model.md` §5 (the `0009` FK swap) and §3 (`platform_scope_collision`) | `packages/core/src/types/contracts.ts:105-160` — `TenantRepositoryContract` is entirely row-oriented (`findById`, `findByDomain`, `all`, `countByStatus?`, `whereIn`, …). No table name, no connection name, no schema. `types/config.ts` carries `backofficeSchemaName` / `backofficeConnectionName` (`:432-433`) and nothing about `tenants` | `absent` — it would belong on the repository contract or the config | Additive | §5 writes `to_regclass('tenants')` and §3 queries "the `tenants` table" for the reserved scope id, and core deliberately never names that relation: the package's whole contract is that it does not import the host's `Tenant` model. A satellite that hardcodes `tenants` has invented a host requirement core does not make. (§3's half has a satellite-side exit — ask the repository by id — and §5's does not, because a foreign key needs a real relation name) |
| 14 | A checked-in byte golden over `canonicalWormFields`, living in core's own suite | `18-ledger-chain-and-verification.md` §5b ("the same golden is retrofitted to `worm_ledger` and `ai_audit_logs`") · inv 98 | `packages/core/src/services/worm_ledger_writer.ts:151-162` is unversioned and coerces `Number(seq)` at `:154` and `Number(dbRow.seq)` at `:257`; no fixture pins its output bytes anywhere in `packages/core/tests/` | `absent` | Additive (a fixture and a spec) | The bytes belong to core's live rows in two host apps. A fixture inside conto pinning core's canonicaliser is a spec over a module conto does not own, and it would not run in the suite that gates a change to `worm_ledger_writer.ts` — so the refactor it exists to catch would land green |
| 15 | `TenantSchedule.statuses` accepting a widened status set, with `TenantStatus` published | `18-ledger-chain-and-verification.md` §6(1) (`CONTO_CHAIN_VERIFY_STATUSES`) · inv 99 | `packages/core/src/services/tenant_scheduler_service.ts:49` `readonly statuses?: readonly TenantStatus[]`, defaulting to `SCHEDULER_ACTIVE_STATUSES = ['active']` at `:22`; `types/contracts.ts:30` `TENANT_STATUSES = ['provisioning','active','suspended','failed','deleted']`. Both in goldens: `etc/saas-tenancy.plugin.api.md:173`/`:353`, `etc/saas-tenancy.api.md:759`/`:1057` | `exists and is exported` | None needed | Nothing to ask for — recorded so a later session does not re-file it. The schedule fans out over the tenant registry through `TenantQueueService`; only core holds that fan-out, so the widened set has to be expressible on core's type, and it is |
| 16 | `DoctorCheck` registration reachable, so ten new conto rows appear in `node ace tenant:doctor` | `17-database-trust-model.md` §7 (five rows) · `18-ledger-chain-and-verification.md` §6(2), §6(4), §7, §8 (five more) | `packages/core/src/services/doctor/types.ts:88` `DoctorCheck`, `doctor_service.ts:39` `register()`, bound as a container singleton at `providers/installers/diagnostics_wiring.ts:20`, exported from `/services` (`services/index.ts:213`), consumed exactly this way by `packages/backup/src/index.ts:28`. **Not in any golden** — `/services` has no api-extractor config | `exists and is exported` | None needed for registration. `DoctorContext` (`types.ts:51-80`) carries `tenants`, `repo`, `attemptFix`, `reconcileLedger`, `allowNetworkProbes` and **no database handle**, so each check resolves its own connection, as core's own checks do | The doctor *run* is core's ace command reading core's container-bound registry; a satellite cannot make `tenant:doctor` report a row any other way. Recorded as satisfied so the later session does not design a seam that already ships |

---

## Notes

### What I could not verify, and why

- **Every SQLSTATE, `tgenabled` state table, `hashtext` typing and live-server behaviour** the two documents
  claim to have executed on PostgreSQL 14.24. This pass had no database. The four-state `tgenabled` table
  (§2.4 / §7), the `NULL <> 0` fall-through, the `nullif`-in-a-negated-conjunction fail-open, the `42501` on a
  `WITH CHECK` violation, the `42P10` on `ON CONFLICT` through an `INSTEAD OF` view, and the zero-row
  materialisation are all reported as executed and are all unverified here. They are also all *outside* core:
  none of them changes a row above.
- **Doc 18 §4's claim that `pg_advisory_xact_lock(hashtext(...))` "keys on an `int4`".** `hashtext` returns
  `integer`, but the single-key overload core uses at `worm_ledger_writer.ts:288` takes a `bigint`, so the
  key space is int8 with only 2^32 values reachable through `hashtext`. I could not execute
  `pg_typeof` here. What I *did* verify from the tree is sharper and is what row 10 rests on: core issues the
  single-key form in one place and the two-key form in another, and `tenant_ledger_reconcile.ts:334`
  deliberately takes the single-key key `1` to contend with Lucid's global migration lock — so a `hashtext`
  value of `1` would put the WORM chain and every `migration:run` on one lock. Whether that is reachable is a
  live-server question I did not answer.
- **Whether adding `policyRoles` (row 2) is free at runtime.** `probeRlsCatalog` currently counts rows in the
  `pg_policies` *view*; `polroles` lives on the `pg_policy` *catalog*. The two are joinable but they are not
  the same relation, so "one more column on a query core already issues" is a design claim I read off the SQL
  rather than one I ran.
- **Line 63 vs 64 in `pgvector_extension_check.ts`.** Doc 17 §1.4 anchors the `pg_roles` read at `:63`; the
  `rawQuery` is at `:64`. Immaterial, noted so the next reader is not surprised.
- **Whether the four inherited tables (`billing_customers`, `billing_subscriptions`,
  `billing_processed_events`, `billing_usage_events`) exist as described.** I did not open
  `packages/billing/stubs/`; §4.1.1's account of them is taken as given, and row 1's "why" does not depend on
  the specific four.

### Where the two bundles ask for the same thing in different words

- **The RLS catalog probe (rows 1–3) and the AI rebuild's isolation rails.** Both bundles reach for a boot-time
  catalog read of `relrowsecurity` / `relforcerowsecurity` / policy state over a satellite's own backoffice
  tables. There is exactly one implementation in the repo
  (`rls_boot_probe.ts:95`) and it is unreachable from any subpath, so **both bundles are on a path to declaring
  their own row type and their own `FROM pg_class` clause.** Conto's §1.3 says out loud that it will do this
  "if core says no". Two satellites each getting their own version of this is the single most expensive
  duplication in the demand set, because a probe that disagrees with another probe about what "protected"
  means is worse than no probe.
- **`assertSafeIdentifier` as the one identifier gate.** Conto §1 routes a database *role name* through it and
  §3 relies on the nil UUID satisfying `SAFE_IDENT`; the AI bundle routes tenant ids and schema names through
  the same function. Verified: `isthmus/guarded_identifier.ts:52` over `identifier.ts:9`
  `/^[a-zA-Z0-9_-]{1,63}$/` in NFKC form, exported on `/sdk` and pinned at `etc/saas-tenancy.sdk.api.md:17`.
  This one is already single-sourced and needs nothing — recorded because it is the shape the other demands
  should copy, and because "the role-name regex is narrower than PostgreSQL's" (§ honesty bound) is a real,
  accepted cost that both bundles inherit rather than each re-deciding.
- **The chain rule (rows 8–9) is stated as one ask by Conto §4 and is the same object the AI bundle's audit
  chain depends on.** Conto explicitly scopes the extraction to the *link rule* and leaves three verify walks
  standing. Any later session that widens the extraction to the walk is changing a decision Conto took with a
  stated reason (core's walk and AI's have already diverged on the lower bound), not filling a gap.

### Demands that look like core's and are not

- **The five plus five doctor rows.** Row 16 settles it: `DoctorService` is a container singleton and
  `packages/backup` already registers into it from a satellite. No seam is needed. `PluginSpec` has no
  `doctorChecks` section (`etc/saas-tenancy.plugin.api.md:155-178`), and it does not need one.
- **`reads: 'primary'` on those doctor rows.** Core's `ReadReplicaService` is opt-in and per-tenant, cloning a
  tenant connection; the backoffice connection is not replica-routed by it. `reads: 'primary'` is a conto-side
  declaration on a conto-side literal.
- **`tenant:conto:trust` and `tenant:conto:ledger:verify` tripping `commands_documented.spec.ts`.** Both
  documents call this a "cross-package ask" (§7, §6(5)). It is not an ask of core's *code*: the spec at
  `packages/core/tests/@architecture/docs/commands_documented.spec.ts` walks every
  `packages/<pkg>/src/commands/commands.json` in the workspace and compares against the repo-level
  `docs/reference/commands.md`. Conto adds its rows to the docs page; core changes nothing. The gate goes red
  on conto's wave and is cleared from conto's wave. Worth correcting, because "an ask of core" and "a core
  gate I will make red" are budgeted differently.
- **`PG_ERROR_CODES` / `isDecidedPgError` / `PgErrorCode` (doc 18 §3a).** These appear **nowhere in
  `packages/`** — grep over every package's `.ts` returns zero hits. They are a design-time literal of the
  bundle's own, not a shipped core surface, so "`23502` and `23503` are not in `PG_ERROR_CODES` today" is a
  statement about a literal that does not exist yet. Nothing is owed by core.
- **`assertBoundedInteger` and the `DEFAULT_*`/`MAX_*` mould.** `00-foundation.md` §5.8 anchors it at
  `packages/ai/src/validate_config.ts:189`. Core has no such helper (grep: zero hits in `packages/core`). The
  precedent is AI's, and conto copying AI is a satellite-to-satellite matter.
- **`MAX_APPEND_ATTEMPTS = 3` (`worm_ledger_writer.ts:28`, private) re-derived as
  `MAX_CONTO_CHAIN_APPEND_ATTEMPTS` "3, core's number and for core's reason".** A re-derived constant, and a
  real one — but the satellite can simply choose 3. What it cannot learn is that core changed its. Left out of
  the table because it fails the load-bearing test; recorded here because it is the exact shape the hunt is
  for, and because rows 8–10 would naturally carry it if the extraction lands.
- **`WormVerifyBreak.reason` (`worm_ledger_writer.ts:88`, `'gap' | 'prev_link' | 'checksum'`) widened to four
  and then five members.** Conto owns its own verifier by §2's decision, so it owns its own union. Not a demand.
- **`activeScopeTenantId` optional on core's writer (`:127-133`).** Doc 18 §1 lists it as an absence conto
  "must answer rather than inherit" — but §2 establishes conto does not consume the writer at all, so there is
  nothing to inherit. No demand.

### Two things the tree says that neither document does

- **`probeRlsCatalog`'s only caller is doubly gated and points at the wrong connection.**
  `providers/installers/isolation_wiring.ts:87-100` runs it only when `isolation.driver === 'rowscope-pg'`
  **and** `isolation.rowScopeRls === true`, against `config.centralConnectionName` /
  `config.centralSchemaName`. Doc 17 §1.3 says "the `schema`/`connection` arguments already present are used
  against the **backoffice** connection rather than only the central one", which reads as a small change to a
  call site. It is not: for a `schema-pg` host — the package's headline topology — the probe never runs at
  all, so there is no existing backoffice RLS verification for conto to extend. Row 1 is therefore load-bearing
  in a way §1.3 understates: conto is not widening a probe, it is the first caller of one.
- **`rolbypassrls` is read nowhere in the repository.** Doc 17 §1.4 cites two shipped precedents for reading
  `pg_roles` (`pgvector_extension_check.ts:64` and `packages/ai/src/services/ai_audit_check.ts:84`) and both
  select `rolsuper` **only**, at `warn`. Invariant 86 refuses on `SUPERUSER` **or** `BYPASSRLS`; only the first
  half has a precedent. A satellite can query the second column itself, so this is not a table row — but core's
  two checks today report a clean bill to a host whose app role holds `BYPASSRLS`, which is the exact principal
  core's own backoffice RLS stub warns about at `enable_rls_backoffice_isolation.stub:29`
  (*"must NOT have BYPASSRLS or SUPERUSER"*). A stub that states the requirement and two checks that cannot see
  half of it is a live gap in core, adjacent to row 7 and worth its own item.
