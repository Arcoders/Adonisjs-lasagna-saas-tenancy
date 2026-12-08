# DECISION 2026-12-06: the satellites' layout, written before the first row

## A. What is here

Where each of the 62 `departs` rows of `CARRY-MANIFEST.md` lands inside the package the manifest
names beside it, as five placement rules rather than 62 hand-taken answers, plus the gate rule that
makes those five a control instead of a paragraph. Nothing of the 30 rows still pending has moved.
What this commit lands is the decision, the table it produces, and a run that goes red when a row
lands anywhere else.

The user's decision of 2026-12-06 opens wave 10 by the three packages that already exist, `metrics`
with 16 rows, `compliance` with 12 and `quotas` with 9, which is 37 of the 62. The layout below
covers all seven packages anyway, because the rules cost nothing extra to state over the other 25
rows and a layout that stops at a third of its subject is a layout somebody re-decides later from a
worse position.

## B. Why a layout is owed at all, and the measurement that made it blocking

`design/ai-rebuild/ai-carry-apply.mjs` is not reusable here, and the shallow reason is that it
hardwires `packages/ai` together with its census and ledger paths. The reason that matters is
underneath it. The AI carry moved `packages/ai/<path>` to the SAME path, so its apply tool needed no
opinion about destinations at all. This carry sends `packages/core/src/services/metrics_service.ts`
to a different package AND to a different path inside it, and that second half is a decision per row.
It is the shape of the user's decision of 2026-09-22 for sol, which is recorded in
`DECISION-2026-09-24-carry-layout.md`: the layout is written first, as its own commit, and no row is
taken before it.

**What made it blocking rather than tidy is a measurement of the gate that landed on the same day.**
Rule 3 of `scripts/check-satellite-carried-diff.mjs` holds a row's destination against the PACKAGE
the manifest names and against the file existing on disk, and nothing more. So before this commit a
compliance control could have landed at any path at all under `packages/compliance/src/` and the run
would have been green, the ledger would have read correctly, and the first reader to notice would
have been a human. The layout was going to be prose, and `CLAUDE.md`'s first convention is that prose
is not a control.

## C. The three decisions the user took, and the measurement each rested on

**1. A satellite's `src/` gets kind directories, and the line is a framework role.** The three
packages are flat today, `src/*.ts` with one `metrics/src/adapters/`, and the 30 pending rows bring
four kinds that flatness has no place for. The decision is `src/commands/`, `src/events/`,
`src/middleware/` and `src/models/`, with the subsystem's own modules staying flat beside them. The
line is that each of those four is addressed by something OUTSIDE the package: ace loads a command,
the HTTP kernel stacks a middleware, Lucid maps a model and the emitter dispatches an event. That is
why `exceptions/` and `types/` do not get directories, which is the right answer for the two rows
`impersonation` will bring, and it is why every satellite here carries one flat `src/types.ts`.

The alternative measured and refused was a directory wherever a kind has two or more members. It
reads cheaper and it is worse: `metrics` departs one middleware and `quotas` two, so the rule leaves
`metrics/src/` with its middleware flat while `quotas/src/middleware/` exists, and the rule a reader
infers from the tree is then a number rather than a reason. That is the shape `CLAUDE.md` records in
two guards of the AI rebuild, a rule that pinned a spelling instead of a rule.

**The price is paid in this commit and it is one file.** `packages/compliance/src/tenant_anonymized.ts`
landed flat on 2026-11-11 and is an event, so it moves to `packages/compliance/src/events/`, which
re-points its ledger row's `to`, the package barrel and the spec that imports it. Leaving it where it
was is the member-count rule wearing a different hat, since `compliance` has exactly one event. The
move is invisible to the ABI: `packages/compliance/etc/compliance.api.md` is byte-identical after it,
because api-extractor reports declarations and not the modules they came from.

**2. The satellites gain `./commands` and no other entry.** They publish `.` and `./provider` today,
one api-extractor config and one golden each. `metrics` and `compliance` depart two commands each and
gain `./commands`; `quotas` departs none and gains nothing. Three measurements decide the rest.
`PluginSpec.middleware` already exists in sol's `/plugin` surface, so a satellite's route middleware
is wired by DECLARATION in its provider and the host never imports it, which makes a `./middleware`
entry surface nobody would reach. The decision of 2026-09-22 withdraws published surface with no
measured demand, and `packages/quotas/src/index.ts` already applies that to `keys.js` in a comment of
its own, so the four departing models stay internal until something imports one. And ace is the one
case where an entry is forced, because a host hands `adonisrc.ts` a module to import and
`MFT-07`'s measured finding is that `export *` does not re-export a default binding, which all four
command modules have.

**AND THE FIRST MEASUREMENT IS WRONG TOO, FOUND THE DAY A MIDDLEWARE ROW LANDED, AND THE DECISION
IS STILL RIGHT.** The clause above reads that `PluginSpec.middleware` wires a satellite's route
middleware by DECLARATION so the host never imports it, which makes a `./middleware` entry surface
nobody would reach. That seam takes a middleware and a plane scope out of
`'tenant' | 'central' | 'universal'`, so what it wires is one middleware over a whole plane's
routes. `enforce_rate_limit_middleware`, which landed on 2026-12-08, is a per-route FACTORY whose
options shorten ONE route's window: `router.post('/api/upload', handler).use(enforceRateLimit({
windowSeconds: 300 }))` is the shape its own docblock ships, and no declaration can carry a
per-route argument. So the host DOES import it, through the package barrel, which the frozen
monorepo also did for its sibling `enforceQuota` while leaving `enforceRateLimit` out of its root
barrel by what looks like an oversight. The decision stands and its reason is now the other one: a
second published entry buys nothing a barrel line does not, and `./commands` is forced because ace
imports a module rather than a name. What the barrel line costs is one more row on the owner map's
list in section G, and it is counted there.

**THAT LAST CLAUSE IS THE WRONG REASON AND THE DECISION IS RIGHT ANYWAY, measured on 2026-12-06
while the entry was being landed.** What a host hands `adonisrc.ts` is ace's LOADER, which sol
publishes as `src/commands/main.ts` and the AI satellite as `src/boot/main.ts`, two byte-identical
copies of `getMetaData()` plus a `getCommand()` that reads `commands.json` and imports the row's
`filePath`. So the entry's exports target is a module and not an `index.js`, which makes it a MODULE
entry: rule 5 of `scripts/check-barrel-covers-modules.mjs` is the only rule that runs over one, and
its whole content is that the directory carries no `index.ts`. No `export *` line names a command
module in this repository at all, `etc/sol.commands.api.md` is fourteen lines holding two functions
and not one command class, and the default binding is what ace itself imports. So MFT-07 costs the
eleven command rows of the 62 nothing, and the entry is forced by ace needing a module to import
rather than by the star's blindness to a default.

**3. Each satellite gets its own `configure.ts` and `stubs/migrations/`.** Four rows are migration
stubs, three in `metrics` and one in `quotas`, and none of the three packages has either file today.
This is sol's route and the AI satellite's, and the alternative is a per-tenant seam that does not fit
the subject: all four tables extend the frozen `backoffice_base_model`, so they are backoffice-plane
relations, one table for the fleet carrying a tenant column, while
`lasagnaSatellite.perTenantMigrations` and `scripts/check-satellite-migrations.mjs` exist for
migrations that run once per tenant. What it buys is that a model cannot land with no table a host can
create, which is the absence-conflated-with-a-value shape the kernel exists to refuse.

## D. The five placement rules, in order

They are stated here and implemented once, in `expectedDestination` of
`scripts/check-satellite-carried-diff.mjs`. A frozen path `p` departing to package `k` lands at:

1. **A stub keeps its whole path.** `stubs/<rest>` lands at `packages/<k>/stubs/<rest>`, because what
   reads a stub is `configure.ts`, by that path.
2. **A framework role keeps its directory.** `src/<kind>/<file>` lands at
   `packages/<k>/src/<kind>/<file>` for the four kinds of decision 1.
3. **`src/models/satellites/` loses its second segment.** It lands at `packages/<k>/src/models/<file>`,
   because `satellites/` is sol's word for "this model belongs to a satellite", which inside the
   satellite says nothing.
4. **A group below the subsystem keeps its name when it carries its own barrel.** A path at least two
   levels below `src/services/` whose own directory has an `index.ts` that is itself a departing row
   of the same package lands at `packages/<k>/src/<group>/<file>`.
5. **Everything else flattens to its basename**, at `packages/<k>/src/<file>`.

Rule 4 is the one worth an argument, and the argument is a measurement. `src/services/compliance/` is
the subsystem root and the subsystem root IS the package, so it becomes `src/` and its barrel becomes
the package's own `src/index.ts`; a `src/compliance/` inside `packages/compliance` would be the
package's name written twice. One level deeper, `controls/` carries a barrel that DECLARES a name,
`builtInControls`, where the subsystem barrel declares nothing and only re-exports, which is the
difference between a group that is a unit and a directory that is a shelf. The mechanism the gate
uses is the depth plus the barrel's presence, both readable from the manifest with no frozen tree,
and that is deliberate: rule 5 of the same gate was one undivided rule needing `--corpus` in its first
version and was therefore inert under `npm run check`, which passes none.

Rule 4 is also keyed on the barrel and not on the depth alone, and the tree says why.
`src/services/doctor/checks/metrics_freshness_check.ts` is exactly as deep and its directory's barrel
is no row of this package, so it flattens to `packages/metrics/src/metrics_freshness_check.ts`, which
is right: sol owns the doctor, and what departs is one check and not a group.

## E. What the five rules decide, over all 62 rows

The split by rule is 8 rows on rule 1, 20 on rule 2, 8 on rule 3, 6 on rule 4 and 20 on rule 5. Over
the 37 of the three packages that exist it is 4, 12, 4, 6 and 11. The tables below are generated from
the same function the gate runs, so the document and the control cannot disagree about a path.

**THE `State` COLUMN IS A READING OF 2026-12-06 AND THE LEDGER IS THE AUTHORITY, which is declared
once here rather than corrected 62 times.** The `Lands at` and `Rule` columns are derived and cannot
drift, because `expectedDestination` produced them and rule 9 re-derives them on every run. `State`
is the one column that moves with every landing commit, and a record that chases it is a record whose
numbers outlive their measurement, which is what the opening section of `CLAUDE.md` is about.
`design/sol-build/satellite-carry-ledger.json` carries the live verdict for all 62 rows and
`node scripts/check-satellite-carried-diff.mjs` prints the split; where this column disagrees with
that run, the run is right. The first row to make it stale was `src/rollup.ts`, applied on
2026-12-06 by `design/sol-build/satellite-carry-apply.mjs` and reading `pending` below.

### metrics, 16 rows

| Frozen path | Lands at | Rule | State |
|---|---|---|---|
| `src/commands/tenant_metrics_flush.ts` | `src/commands/tenant_metrics_flush.ts` | 2 | pending |
| `src/commands/tenant_metrics_rollup.ts` | `src/commands/tenant_metrics_rollup.ts` | 2 | pending |
| `src/events/metric_recorded.ts` | `src/events/metric_recorded.ts` | 2 | pending |
| `src/events/metrics_flushed.ts` | `src/events/metrics_flushed.ts` | 2 | pending |
| `src/middleware/track_metrics_middleware.ts` | `src/middleware/track_metrics_middleware.ts` | 2 | pending |
| `src/models/satellites/tenant_custom_metric.ts` | `src/models/tenant_custom_metric.ts` | 3 | pending |
| `src/models/satellites/tenant_metric_monthly.ts` | `src/models/tenant_metric_monthly.ts` | 3 | pending |
| `src/models/satellites/tenant_metric.ts` | `src/models/tenant_metric.ts` | 3 | pending |
| `src/rollup.ts` | `src/rollup.ts` | 5 | pending |
| `src/services/doctor/checks/metrics_freshness_check.ts` | `src/metrics_freshness_check.ts` | 5 | pending |
| `src/services/metrics_service.ts` | `src/metrics_service.ts` | 5 | landed 2026-11-11 |
| `src/services/metrics_validation.ts` | `src/metrics_service.ts`, declared | 5 | landed, divergence declared |
| `src/services/metrics/flusher.ts` | `src/flusher.ts` | 5 | pending |
| `stubs/migrations/create_tenant_custom_metrics_table.stub` | `stubs/migrations/create_tenant_custom_metrics_table.stub` | 1 | pending |
| `stubs/migrations/create_tenant_metrics_monthly_table.stub` | `stubs/migrations/create_tenant_metrics_monthly_table.stub` | 1 | pending |
| `stubs/migrations/create_tenant_metrics_table.stub` | `stubs/migrations/create_tenant_metrics_table.stub` | 1 | pending |

### compliance, 12 rows

| Frozen path | Lands at | Rule | State |
|---|---|---|---|
| `src/commands/tenant_compliance_report.ts` | `src/commands/tenant_compliance_report.ts` | 2 | pending |
| `src/commands/tenant_gdpr_anonymize.ts` | `src/commands/tenant_gdpr_anonymize.ts` | 2 | pending |
| `src/events/tenant_anonymized.ts` | `src/events/tenant_anonymized.ts` | 2 | landed 2026-11-11, moved here 2026-12-06 |
| `src/services/compliance/compliance_report_service.ts` | `src/compliance_report_service.ts` | 5 | landed 2026-11-11 |
| `src/services/compliance/controls/access_authorization_control.ts` | `src/controls/access_authorization_control.ts` | 4 | pending |
| `src/services/compliance/controls/audit_immutability_control.ts` | `src/controls/audit_immutability_control.ts` | 4 | pending |
| `src/services/compliance/controls/data_retention_control.ts` | `src/controls/data_retention_control.ts` | 4 | pending |
| `src/services/compliance/controls/index.ts` | `src/controls/index.ts` | 4 | pending |
| `src/services/compliance/controls/secret_encryption_control.ts` | `src/controls/secret_encryption_control.ts` | 4 | pending |
| `src/services/compliance/controls/tenant_isolation_control.ts` | `src/controls/tenant_isolation_control.ts` | 4 | pending |
| `src/services/compliance/index.ts` | `src/index.ts` | 5 | pending |
| `src/services/compliance/types.ts` | `src/types.ts` | 5 | landed 2026-11-11 |

### quotas, 9 rows

| Frozen path | Lands at | Rule | State |
|---|---|---|---|
| `src/events/quota_tracked.ts` | `src/events/quota_tracked.ts` | 2 | pending |
| `src/events/tenant_quota_exceeded.ts` | `src/events/tenant_quota_exceeded.ts` | 2 | pending |
| `src/middleware/enforce_quota_middleware.ts` | `src/middleware/enforce_quota_middleware.ts` | 2 | pending |
| `src/middleware/enforce_rate_limit_middleware.ts` | `src/middleware/enforce_rate_limit_middleware.ts` | 2 | pending |
| `src/models/satellites/tenant_plan.ts` | `src/models/tenant_plan.ts` | 3 | pending |
| `src/services/quota_service.ts` | `src/quota_service.ts` | 5 | landed 2026-11-11 |
| `src/services/quota/keys.ts` | `src/keys.ts` | 5 | landed 2026-11-11 |
| `src/services/quota/plan_storage.ts` | `src/plan_storage.ts` | 5 | pending |
| `stubs/migrations/create_tenant_plans_table.stub` | `stubs/migrations/create_tenant_plans_table.stub` | 1 | pending |

### The four packages that do not exist yet, 25 rows

| Frozen path | Package | Lands at | Rule |
|---|---|---|---|
| `src/commands/tenant_webhooks_encrypt_secrets.ts` | webhooks | `src/commands/tenant_webhooks_encrypt_secrets.ts` | 2 |
| `src/commands/tenant_webhooks_retry.ts` | webhooks | `src/commands/tenant_webhooks_retry.ts` | 2 |
| `src/models/satellites/tenant_webhook_delivery.ts` | webhooks | `src/models/tenant_webhook_delivery.ts` | 3 |
| `src/models/satellites/tenant_webhook.ts` | webhooks | `src/models/tenant_webhook.ts` | 3 |
| `src/services/webhook_service.ts` | webhooks | `src/webhook_service.ts` | 5 |
| `src/services/webhook_transformer_registry.ts` | webhooks | `src/webhook_transformer_registry.ts` | 5 |
| `stubs/migrations/create_tenant_webhook_deliveries_table.stub` | webhooks | `stubs/migrations/create_tenant_webhook_deliveries_table.stub` | 1 |
| `stubs/migrations/create_tenant_webhooks_table.stub` | webhooks | `stubs/migrations/create_tenant_webhooks_table.stub` | 1 |
| `src/commands/tenant_feature_flag_delete.ts` | feature-flags | `src/commands/tenant_feature_flag_delete.ts` | 2 |
| `src/commands/tenant_feature_flag_get.ts` | feature-flags | `src/commands/tenant_feature_flag_get.ts` | 2 |
| `src/commands/tenant_feature_flag_list.ts` | feature-flags | `src/commands/tenant_feature_flag_list.ts` | 2 |
| `src/commands/tenant_feature_flag_set.ts` | feature-flags | `src/commands/tenant_feature_flag_set.ts` | 2 |
| `src/models/satellites/tenant_feature_flag.ts` | feature-flags | `src/models/tenant_feature_flag.ts` | 3 |
| `src/services/evaluation_strategy_registry.ts` | feature-flags | `src/evaluation_strategy_registry.ts` | 5 |
| `src/services/feature_flag_service.ts` | feature-flags | `src/feature_flag_service.ts` | 5 |
| `stubs/migrations/create_tenant_feature_flags_table.stub` | feature-flags | `stubs/migrations/create_tenant_feature_flags_table.stub` | 1 |
| `src/commands/tenant_impersonate.ts` | impersonation | `src/commands/tenant_impersonate.ts` | 2 |
| `src/exceptions/impersonation_invalid_exception.ts` | impersonation | `src/impersonation_invalid_exception.ts` | 5 |
| `src/middleware/impersonation_middleware.ts` | impersonation | `src/middleware/impersonation_middleware.ts` | 2 |
| `src/services/impersonation_service.ts` | impersonation | `src/impersonation_service.ts` | 5 |
| `src/types/impersonation.ts` | impersonation | `src/impersonation.ts` | 5 |
| `src/models/satellites/tenant_branding.ts` | branding | `src/models/tenant_branding.ts` | 3 |
| `src/services/branding_service.ts` | branding | `src/branding_service.ts` | 5 |
| `src/services/cross_domain_redirect_service.ts` | branding | `src/cross_domain_redirect_service.ts` | 5 |
| `stubs/migrations/create_tenant_brandings_table.stub` | branding | `stubs/migrations/create_tenant_brandings_table.stub` | 1 |

## F. The divergences, and the one shape no rule over a path can reach

A row may land somewhere the rules do not put it, and then it declares `layoutWhy` on its ledger row
with a reason over a floor, which rule 9 prints on every run. There is exactly one today.

`src/services/metrics_validation.ts` landed INSIDE `packages/metrics/src/metrics_service.ts` on
2026-11-11, where both of its assertions sit verbatim and are called directly. No derivation over a
path can produce that destination, because the question the layout answers is where a file goes and
this row's answer is that the file did not arrive as a file. That is the one shape rule 9 admits a
declaration for rather than bending the rules around, and bending them would have been the cheap
move: a sixth rule reading "or wherever the subject actually went" makes the other five unfalsifiable.

**One more divergence is foreseen and is not declared yet, because its row has not landed.**
`src/types/impersonation.ts` derives to `packages/impersonation/src/impersonation.ts` under rule 5,
and a satellite's types belong in the `src/types.ts` every package here already has, so the row that
lands it will either absorb it there with a `layoutWhy` or argue for the derived path. It is named
here so the decision is visible before somebody meets it, and not so that it is pre-taken.

**And an exception on a row that lands where the layout already puts it is red.** It records a
divergence that does not exist and sends a reader looking for one, which is rule 6 of the same gate
applied to a different artefact: the invented pair and the invented exception are the same mistake.

**THE SECOND DIVERGENCE CLASS ARRIVED WITH THE FOUR STUB ROWS ON 2026-12-06, AND IT IS RULE 1's OWN
STATED REASON BEING FALSE OF A SATELLITE.** Rule 1 above keeps a stub's whole path "because what
reads a stub is `configure.ts`, by that path". That is true of sol, whose own
`packages/sol/src/configure.ts` names each stub it publishes, and it is false of a satellite: sol's
configure hands an installed satellite to `publishSatellite`, which publishes
`(await readdir(dir)).sort()`, so for these rows the file NAME is the run order. Rule 5 of
`scripts/check-stubs-render.mjs` refuses a satellite stub with no ordinal prefix for exactly that
reason, and it reported all four the moment the two `lasagnaSatellite.migrations` keys landed, which
is what made the rule's subject real. So the four landed as `0001_` to `0003_` in `metrics` and
`0001_` in `quotas`, each row declaring its `layoutWhy` with the order it claims and why. The
ordering WITHIN a package is the part no rule over a path can derive, which is the same shape as the
absorbed row above: the derivation answers where a file goes and not what position it takes among
its siblings.

What this costs is honest and small: rule 1 now has one row of the eight stub rows landing where it
says and four landing one segment longer. Amending rule 1 to derive the prefix was measured and
refused, because the ordinal is a decision per package and a derivation that invented one would put
a `create` after an `alter` on the first satellite that departs both.

## G. What it costs, measured

- **Two published entries and two goldens**, `metrics/./commands` and `compliance/./commands`, taking
  the tree from 32 goldens to 34, each with its own `api-extractor.commands.json`. Compliance's
  landed on 2026-12-06 and the tree is at 33: metrics departs two commands whose bodies call
  `flush`, `flushCustomMetrics` and `recomputeMonthlyRollup` on a service that answers none of the
  three yet, since those methods live in rows this wave has not landed, so an entry there today
  would publish a loader over an empty manifest.

  **BOTH ENTRIES ARE IN AND THE TREE IS AT 34 SINCE 2026-12-09**, and the ordering this bullet
  predicted is exactly the ordering that was paid. The three methods arrived first, `flush` and
  `flushCustomMetrics` with the drain of 2026-12-08 and `recomputeMonthlyRollup` with its executor
  the day after, and the entry landed with the two rows in one commit after them. What the bullet did
  not predict is the third obstacle: both frozen bodies say `new MetricsService()`, and the landed
  service takes a seam record its provider wires, so each command asks the container for it. That is
  the carry's ELEVENTH reason word, `satellite-api`, which is `kernel-api`'s mirror: a frozen reach
  whose repair lands on this package's own reimplemented surface rather than on sol's.
- **Three `configure.ts` hooks and four stubs**, with `scripts/check-stubs-render.mjs` widened past
  its current 14 sol stubs and 12 AI ones. Its rule 4 COMPILES every rendered migration and found
  three shipped defects the first time it ran, so the four satellite stubs are judged rather than
  merely copied.

  **THE THREE HOOKS ARE NOT OWED, measured on 2026-12-06 when the four stubs landed, and what is
  owed instead is three MANIFEST KEYS.** sol's own `configure` discovers every installed satellite
  by reading its `package.json#lasagnaSatellite`, and `packages/sol/src/configure.ts:343` calls
  `publishSatellite` with that manifest's `migrations` directory and `:352` calls
  `registerSatelliteInRcFile`, which writes the manifest's `provider` and `commands` into the host's
  `adonisrc.ts`. So a satellite needs a `configure.ts` of its own only to publish something the
  manifest cannot describe, which is why the AI satellite has one: it publishes a regulatory-profile
  config and a model catalog the host then owns. The three satellites here publish migrations and
  nothing else, so the manifest is the whole route. The widening of `check-stubs-render.mjs` was
  owed and is one row per package in `PACKAGE_FLOORS`, which its own rule 0 demanded the hour the
  two directories appeared.

  **AND THE KEYS BEING ABSENT IS SILENT IN BOTH DIRECTIONS**, which is why
  `scripts/check-satellite-migrations.mjs` gained the rules rather than this record gaining a
  sentence. `publishSatellite` returns an empty result for a satellite with no `migrations` key and
  the configure run reports success; `registerSatelliteInRcFile` writes a provider and says nothing
  about commands it was not told about; and a `files` array that does not ship `stubs` publishes a
  tarball where the manifest points at a directory the host does not have, which no gate in a
  repository can feel because the directory is right here. The compliance satellite was in the
  second of those three states from `65f7d94` until this commit.
- **One file moved**, with its barrel, its spec and its ledger row, and no golden byte changed.
- **An owner map per package that gains a second source-owning entry**, which this record did not
  name in its first draft and `20-execution.md`'s wave 10 has required since 2026-10-01 by
  `DECISION-2026-10-01-cross-entry-class.md`: a package is judged by ABI-08 only when it commits
  `entry-directories.json`, and one without it keeps `ae-forgotten-export` in its report under
  ABI-02. Measured on 2026-12-06: the only `entry-directories.json` in the tree is sol's, so neither
  the three satellites nor the AI package with its seven entries commits one. Two published entries
  are what makes a cross-entry reference possible at all, so the commit that lands `./commands` is
  where that obligation falls due, and the rule it has to satisfy is already written: no cross-entry
  reference and neither file is needed, or the owner map and its layout table land before the first
  golden. That table is a different artefact from this record, which decides where a FILE goes while
  ABI-08's decides which DIRECTORY an entry owns, and the two sharing the phrase "layout table" is
  the kind of collision worth naming once in writing.

  **THE SECOND HALF OF THAT BULLET IS CORRECTED BY THE COMMIT THAT LANDED `./commands`, and the
  correction is the difference between possible and present.** A cross-entry reference became
  POSSIBLE with the second entry and no golden carries one: `etc/compliance.commands.api.md` is two
  functions returning `any`, exactly as sol's is, so the escape the bullet itself names is the one
  the tree is in. `scripts/check-api-report.mjs` judges ABI-08 and ABI-09 only over a package that
  commits the map, says so by name on every run, and the compliance package's three configs
  verified green with no map on 2026-12-06. So the owner maps are their own commit by the user's
  decision of that day, and what they cost was measured first rather than left for that commit to
  discover: given a hypothetical `entry-directories.json` per package, with `.` owning `src` and
  `./provider` owning `providers`, MFT-07's scan returns three violations and none of them is about
  a default binding. `packages/metrics/src/rollup.ts`, this wave's first carried row, sits in a
  directory `.` owns with no `export *` line naming it. `packages/compliance/src/index.ts:3`
  re-exports `./events/tenant_anonymized.js`, which `.` does not own, and that line is one THIS
  record's decision 1 wrote. And `packages/quotas/src/keys.ts` is deliberately unpublished with a
  five-line argument in its own barrel. Each one is a decision between publishing surface the
  decision of 2026-09-22 withdraws and moving the module to the `src/unpublished/` that
  `24-layout.md` section 5 established and that these five placement rules do not derive, so each
  move owes a `layoutWhy` on its row or a sixth rule.

  **AND THE COUNT IS SIX SINCE 2026-12-08, re-measured the same way rather than reasoned about.**
  Four rows landed that day, `enforce_rate_limit_middleware`, `flusher`, `metrics_freshness_check`
  and `plan_storage`, and three of them add a row to this list: `packages/metrics/src/flusher.ts`
  and `packages/quotas/src/plan_storage.ts` sit directly in a directory `.` owns with no `export *`
  line naming them, which is `rollup.ts`'s and `keys.ts`'s class exactly, and
  `packages/quotas/src/index.ts` re-exports `./middleware/enforce_rate_limit_middleware.js`, which
  is `compliance/src/index.ts:3`'s class one directory over. The fourth, `metrics_freshness_check`,
  adds NOTHING, because rule 5 flattens it to `src/` and the barrel publishes it: a module the
  layout puts where the entry already owns it is a module MFT-07 has no opinion about, which is the
  cheapest evidence there is that these five rules and that scan are pulling the same way. The
  measurement is `node` over copies of the three packages in a scratch tree with an
  `entry-directories.json` written from each package's OWN `exports` keys; writing the map into the
  real tree and deleting it afterwards is how a measurement becomes a commit nobody meant to make,
  and giving a package a hypothetical `./commands` it does not publish turns rule 6 red over a
  directory nobody claimed, which reads as a finding and is the measurer's own mistake.

  **AND IT IS SEVEN SINCE 2026-12-09, where the interesting half is what added nothing.** The metrics
  satellite published `./commands` and landed its two command rows that day, and neither command
  module is a violation: a module entry is exempt from rules 1 to 4 of
  `check-barrel-covers-modules.mjs`, so the same measurement over the same packages now reports one
  barrel entry and TWO module entries for metrics with no row for either command. That is the
  `./commands` reading of `65f7d94` confirmed from the other side rather than restated. What did add
  one is `packages/metrics/src/rollup_runner.ts`, the monthly rollup's executor, which is
  `flusher.ts`'s class exactly: a flat module in a directory `.` owns, reached by the service through
  a lazy import and named by no `export *` line. So the list is three in metrics (`flusher`,
  `rollup`, `rollup_runner`), one in compliance and three in quotas (`keys`, `plan_storage` and the
  barrel line reaching `src/middleware/`). The shape of the eventual decision has not moved: each
  flat module is either published surface the decision of 2026-09-22 withdraws or a move into the
  `src/unpublished/` these five rules do not derive.
- **A gap in a guard's subject, named rather than left**: `scripts/check-model-declarations.mjs` is
  ISO-01's scan and its `PACKAGE_DEFAULT` is `packages/sol`, while no row in
  `scripts/guards.register.mjs` passes an argument to any guard. So the four models this layout places
  arrive unjudged by the scan that exists to catch a model declaring no plane. The commit that lands
  the first satellite model widens that subject, and it is named here because a residue in somebody's
  head is the gap the standing order of 2026-09-19 forbids.

  **THAT COMMIT LANDED ON 2026-12-07 AND THE SUBJECT WAS THE SMALLER HALF OF THE REPAIR, which is
  the correction worth keeping here.** Widening the package list alone would have left the rule
  INERT on exactly the four models this bullet is about. The scan's shim table is DERIVED from the
  judged package's `src/models/`, and a satellite declares no shim: it extends `TenantBackofficeModel`,
  which sol publishes, so none of the four reached a heritage name the scan knew. A model was planted
  in a scratch package before the rows landed and the run printed `0 model(s)` and "ISO-01's
  declarations hold". The shim table is the kernel's now. It is not a UNION with the judged package's
  either, and a self-test case written for rule 5 is what refused that first draft: `src/models/`
  means the opposite thing in the two kinds of package, shims in sol and MODELS here by decision 1's
  rule 2, so a union read a satellite model that declares a plane as a shim and `discoverModels`
  skips every name the table carries. **Rule 5 is live with the same commit**, which is the one ISO-01
  predicate this repository had never run: a package whose `package.json` carries `lasagnaSatellite`
  never declares `plane = 'central'`, derived from the key sol's own `configure` discovers a
  satellite by rather than from "the package is not sol".

  **AND THE SIBLING GUARD HAD A SHIPPED HOLE OF THE SAME CLASS, found by a plant while widening this
  one.** `scripts/check-emitted-statics.mjs` owns `tenantColumn`'s shadow, because
  `check-model-declarations.mjs` excludes that one name by name, and its emit root was
  `build/src/models`. The one model in this repository that declares the static compiles to
  `build/src/audit/`, since a subsystem owns the relation it reads. So `static tenantColumn;` was
  planted into the compiled audit model and BOTH gates exited 0: rule 4's whole subject was
  unreachable on the only model that has it. The root is `build/src` now, the same subject the
  sibling reads, and the emit half runs over every workspace package.

## H. What this does not decide

It does not decide a single verdict. Those are the ledger's, one per row, taken as the row lands, and
the four words are `carried`, `rewritten`, `reimplemented` and `pending`.

It does not decide whether `PluginSpec` gains a seam for doctor checks. The measurement is that the AI
satellite registers its checks in the plugin's `boot` hatch, twenty `doctor.register(` calls over
the twenty modules of `packages/ai/src/diagnostics/`, so the hatch is the
established route and `metrics`'s one freshness check needs no sol edit. A declared seam would be
stronger, on PLT-02's own argument that declaring a capability is what grants it, and it would be a
fifth sol root found inside a satellite wave, which is the pattern `CLAUDE.md` tells the reader to
expect rather than a surprise. It is not taken here and it is not owed by any row.

It does not create the four absent packages, and it does not touch WRM-01's deletion half or the
compliance consumer of WRM-05's reader, which are wave 10's and not the layout's.

## I. There is no round, and what stands in its place

The user ended the round-and-record loop on 2026-11-07, in these words: "arreglamos todas y nos
movemos, no mas rondas". So this record cites no lens, and
`design/sol-build/check-record-closing-round.mjs` carries a row for it in `NO_CLOSING_ROUND` with
that reason, which is the fourth row there admitted for something other than predating the rule and
the same footing `WAVE-9-2026-12-05-the-egress-floor.md` stands on.

What stands in its place is narrower than a lens and is not a commit message. The layout is a RULE in
the gate rather than a paragraph here, it was watched going RED against the real tree on two of the
seven landed rows before anything was repaired, and its fourteen self-test cases include the three
ways the rule could have been written inert: an exception with no reason, an exception shorter than
an argument, and an exception on a row the layout already agrees with.

What no reader has checked is the layout's JUDGEMENT. Rule 9 holds that a row lands where these five
rules say, and nothing anywhere holds that the five rules are the right ones. A lens given this
record would be told to argue that the rules produce a package a maintainer navigates worse than the
flat tree of 2026-11-11, and that argument has not been made by anybody.
