# Measured evidence for the sol build

Every number in this bundle that is marked **observed** was produced by a script in this directory,
run against the working tree on 2026-09-07 at `e861abd` plus uncommitted design work. Each script is
re-runnable and prints its own numbers, so a reviewer can disagree with a claim by running it rather
than by re-reading the source.

This matters because the two design bundles this one builds on both close with the same honesty
bound: *"Nothing was run. Every status is read from source."* That bound is what let three dead
premises survive into `design/ai-rebuild/`, and it is what let the core inventory report a plan
collision that one of the two satellites had already reconciled. Reading is cheap and it is wrong at
a rate nobody can estimate. So this bundle inverts the default: a claim is observed, or it says it is
a reading.

The audit of 2026-09-14 added a second kind of evidence beside these scripts: compile probes. Every
type-level claim the bundle had marked "not compiled" was compiled under sol's flags, then three
more were compiled against the real `@adonisjs/lucid` 22.4.2 and the old core's real sources in the
audit's step 0c. Their sources, `tsconfig` files and `RESULT.md` records live under `step-0c/`, with
their own `README.md`, and they are historical measurements on the same footing as the scripts here.

## The scripts

Twelve measurement scripts here, and three generators in the parent directory. Every one runs in a
few seconds against the working tree, with no build and no database.

| Script | Answers |
|---|---|
| `abi-demand.mjs` | What every consumer actually imports from core, per subpath, per symbol, split by production and test. Its answer IS the committed `abi-demand.json`; it writes nothing. Re-derive it with `node design/sol-build/_evidence/abi-demand.mjs --corpus <dir> --print`, which prints `censo _evidence/abi-demand.json: <n> bytes sha256:<hex>  IDENTICO` against the tree it measured. |
| `abi-supply.mjs` | What core publishes per entry point, resolved through the barrels, and which of it nobody imports. Its answer IS the committed `abi-supply.json`; it writes nothing. Re-derive it the same way, with `--corpus <dir> --print`. |
| `abi-report.mjs` | The demand set printed by subpath and symbol, which is the input to the entry-point design in `03-abi.md`. |
| `backoffice-reach.mjs` | How many shared-schema access sites the cross-tenant guard cannot see, split by Lucid method, and how many are on a table that even has a tenant column. |
| `backoffice-models.mjs` | Which backoffice models are tenant-scoped and which are not, which is the distinction the guard cannot make. |
| `background-floor.mjs` | Every production entry into a tenant scope, split by whether it passes the lifecycle floor. |
| `lint-scope-drift.mjs` | The gap between the hand-written file list enabling the two strictest lint rules and the surface it claims to cover. |
| `test-audit.mjs` | Skipped tests, tautologies, assertion-free tests and assertion density, per package. |
| `test-coverage-gap.mjs` | Which source files no spec names, and how the suite is distributed across the five guarantees. |
| `command-coverage.mjs` | Whether each ace command is exercised, checked by its signature rather than by its class. |
| `specs-that-pin.mjs` | Specs whose titles suggest they certify the present state rather than a guarantee. |

| Generator | Produces |
|---|---|
| `../build-crosswalk.mjs` | `CROSSWALK.md`, and reports any symbol with no placement. |
| `../build-bundle-impact.mjs` | `BUNDLE-IMPACT.md`, the documents in the three finished bundles that name a moved symbol. |
| `../build-invariants.mjs` | `INVARIANTS.md`, and fails when an invariant block is missing a required field. |

A note on this table, since it is the kind of thing this bundle is about: it listed three scripts
while eleven existed, for most of the time these documents were being written, and it was corrected
by counting the directory rather than by remembering. A hand-maintained inventory drifts from its
subject, which is `01-diagnosis.md`'s condition four, and the author of a document about that
condition is not exempt from it. In sol this table would be generated.

## What was observed

### 1. The demand set is 158 symbols, not 634

`abi-demand.mjs`, production sources only, eleven consumer packages plus the two demo apps and the
benchmark workspace:

| Entry point | Symbols | Import sites | Consumers |
|---|---|---|---|
| `/services` | 45 | 164 | 11 |
| `/sdk` | 18 | 71 | 9 |
| `/types` | 16 | 111 | 11 |
| `/events` | 16 | 35 | 6 |
| `/models/satellites` | 9 | 14 | 4 |
| `/internal` | 9 | 15 | 3 |
| `/plugin` | 8 | 27 | 10 |
| `/safe-fetch` | 7 | 20 | 4 |
| `/exceptions` | 7 | 15 | 3 |
| `/health` | 6 | 7 | 4 |
| `.` | 5 | 14 | 6 |
| `/base-models` | 3 | 30 | 6 |
| `/jobs`, `/config`, `/signals`, `/mixins`, `/middleware` | 9 combined | 96 combined | 8 |
| **Total** | **158** | **579** | **11** |

With test files included it is 174 symbols across 930 sites.

### 2. Core publishes 634 symbols and 460 of them are imported by nobody

`abi-supply.mjs`, resolving each of the twenty `exports` keys through its barrel:

| Entry point | Published | Imported | Never imported |
|---|---|---|---|
| `/services` | 207 | 49 | **158** |
| `.` | 104 | 9 | 95 |
| `/plugin` | 51 | 8 | 43 |
| `/sdk` | 53 | 19 | 34 |
| `/health` | 37 | 6 | 31 |
| `/internal` | 32 | 10 | 22 |
| `/testing` | 15 | 2 | 13 |
| everything else | 135 | 51 | 64 |
| **Total** | **634** | **174** | **460** |

Seventy-three per cent of the published surface has no consumer anywhere in this monorepo. The 207
figure for `/services` matches, by a different method, the count the core inventory reached by
running api-extractor over the same entry point, which is the only cross-check available for this
scanner.

**What this does not say.** This scanner reads barrels, so it answers "which names are exported".
It cannot answer "which types are reachable through a public signature", which is the question behind
the forgotten-export class. Those are different questions and the inventory's finding of 45
unnameable types stands as a reading, not as something this bundle re-observed.

### 3. The instrument covers four entry points out of twenty

Read from `packages/core/package.json` and `ls packages/core/api-extractor*.json`: twenty `exports`
keys, four api-extractor configs (`.`, `/mixins`, `/plugin`, `/sdk`), four goldens in `etc/`.

The plan at `design/_inputs/el-core-tienes-estas-playful-nest.md` recorded this three weeks earlier
as four configs for seventeen subpaths. Three entry points were added since and none acquired a
config, so the gate covers a smaller fraction of the surface today than when the gap was first
written down.

### 4. Forty-five backoffice access sites are invisible to the cross-tenant guard

`backoffice-reach.mjs` discovers the same model set the guard discovers (18 classes extending
`BackofficeBaseModel`), then counts every Lucid static that reaches a row rather than only `.query(`:

| Method | Production sites | Guard sees it |
|---|---|---|
| `query` | 72 | yes |
| `find` | 26 | no |
| `findOrFail` | 9 | no |
| `create` | 7 | no |
| `updateOrCreate` | 3 | no |

117 sites total, 45 invisible, and 28 of those carry no `tenant_id` filter and no exemption marker.
`scripts/check-backoffice-isolation.mjs:35` builds one regex, `\b(<models>)\.query\(`, so the other
four methods were never in scope.

Of those 28, three backoffice models have **no tenant column at all** (`Tenant` itself,
`TenantWebhookDelivery`, which is scoped through its parent webhook, and a spec fixture), so eight
sites are on tables where no filter could be demanded. **The reachable figure is 20**, and
**seventeen of the twenty are in `packages/billing`**, every one a `find()` or `findOrFail()` by
primary key, including `billing_webhook_controller.ts:55`, which is an untrusted-input path.

What this does and does not say: `find(id)` by primary key is a cross-tenant read only when the id
reaches it from somewhere the tenant does not own. The script measures syntactic reach and cannot
measure that. The finding is that twenty accesses to a shared-schema table are outside the guard's
subject, not that twenty exploits exist.

### 5. `pluginScope.run` has zero call sites in production

`grep -rn "pluginScope\.run" packages/*/src/` returns nothing. It returns 21 hits under
`packages/*/tests/`. The three controls that read the scope are live and reachable
(`tenant_adapter.ts:102`, `capability_registry.ts:125`, `plugin_core_access.ts:22`), so all three
evaluate a predicate that is false at every production call. Confirms the inventory.

### 6. `tenancy.run` performs no lifecycle check

`tenancy.ts:62` calls `ensureConnected(tenant)`, which resolves the active isolation driver and calls
`driver.connect(tenant)`. There is no read of tenant status anywhere on that path. The lifecycle
classifier exists at `middleware/tenant_lifecycle_disposition.ts`, which is the HTTP tree. Confirms
the inventory, and locates the asymmetry: the classifier lives in the middleware layer, so the
background path could not reach it without an import that crosses layers.

### 7. `settle` returns `void`

`quota_service.ts:625`, `async settle(reservation: QuotaReservation, cumulativeUsed: number):
Promise<void>`. Confirms the inventory.

### 8. Readiness answers `ok` with no checks registered, and a spec pins it

`behavior_health_service.spec.ts` contains a group named "HealthService: readiness with no checks"
whose body asserts `report.status === 'ok'` against an empty checks map. The defect is not
unguarded, it is guarded in place. Confirms the inventory.

### 9. Seven source files carry raw NUL bytes and grep will not read them

Not in either input document. Found by scanning every tracked `.ts`, `.mjs`, `.json` and `.md` under
`packages/`, `scripts/` and `design/` for byte 0:

| File | NULs | What they are |
|---|---|---|
| `packages/ai/src/constants.ts` | 2 | a shared-principal sentinel prefix, and a docblock quoting it |
| `packages/ai/src/services/ai_audit_anomaly_watcher.ts` | 2 | composite key separator |
| `packages/crypto/src/testing/in_memory_wrapped_dek_store.ts` | 1 | composite key separator |
| four `packages/ai/tests/@guarantees/security/unit/*.spec.ts` | 1 each | fuzz payloads |

The idiom is correct. A NUL separator is the standard way to make a composite key immune to
delimiter injection, and a NUL fuzz payload is a real test input. The **encoding** is the defect:
written as a raw byte rather than the escape `'\u0000'`, which compiles to the identical string. The
consequence is that `file` reports these as `data`, `grep` prints `Binary file X matches` and no
lines, and `grep -c` still returns a plausible count. Any verification pass that used grep over these
seven files read green over files it never opened, and four of the seven are security specs.

### 10. Core is the only published package with no coverage floor

Read from every `packages/*/package.json`: nine satellites declare `lasagnaSatellite.minMergedCoverage`,
ranging from `ai` at 60/60/60 to `sso` at 98/73/97. `@adonisjs-lasagna/saas-tenancy` declares none.
Confirms the plan.

### 11. Conto is already reconciled with the extraction plan, AI is not

`design/conto-universal-monetization/14-execution-plan.md` carries a section 3 titled "`B3` the
`quota_service.ts` collision" and a section 4 titled "Ordering against the core plan" with an edge
table and a wave diagram. Its risk R2, the hard quotas cutover, is rated **low** with the argument
that the usage rail consumes public `getUsage()` behind its own structural interface and makes zero
edits to `quota_service.ts`.

`design/ai-rebuild/` contains no reference to the extraction plan. Its `08-cost-quota.md` asks for the
`QuotaReservation` parser to ship "in **core**, not here", written when core was the only candidate
owner.

So the collision the core inventory reported as open is open for one of the two bundles, not both.

### 12. The kernel has no consumer of the rail it owns

`grep -rn "\.reserve(\|\.settle(\|\.release("` over `packages/core/src/` returns only Lucid's
`db.manager.release(...)`, which is connection pooling and unrelated. Zero calls to the quota rail
from inside core. Every caller is a satellite: twenty in `packages/ai/src` across six files.

Paired with finding 11, this is the whole argument of `02-boundary.md`.

### 13. The invariant gate goes red on an incomplete invariant

The only claim in this bundle verified by planting a mutant and watching, rather than by reading.

`build-invariants.mjs` parses each invariant BLOCK for the fields the section template in
`00-foundation.md` requires: a mechanism, an inexpressibility argument, a fail posture, a mutant, and
an additive-or-breaking verdict. Appending an invariant with a statement and no mechanism to
`09-isthmus.md` moved the exit code from 0 to 1 and named the block plus its five missing fields.
Restoring the file returned it to 0.

The gate parses blocks rather than document names on purpose. The AI bundle's crosswalk gate exists
because a coverage table keyed on a document *name* never noticed that two documents had lost an
entire invariant, and the table stayed green.

It found two real gaps in this bundle's own documents before that test was run: `B4` in
`17-background.md` had no mechanism section at all, and `T3` in `18-testing.md` stated its own
weakness in prose the gate did not recognise. Both were fixed rather than exempted, and the gate was
then taught to accept two explicit escapes and nothing else: a deferral naming another document, and
an honest declaration of weakness. A silent omission stays red.

Current state: **74 invariants across 18 documents, 30 of them breaking, 0 incomplete.**

### 14. Core's test suite is clean by every mechanical measure

`test-audit.mjs` over 335 spec files: **2,197 tests, 4,752 assertions (2.2 per test), 44,522 lines of
spec against 34,665 of source.** Zero skipped tests. Zero tautological assertions. Zero tests with no
assertion.

**The instrument needed more correction than the subject.** The first run reported 60 assertion-free
tests and one tautology. All 61 were scanner defects, and each one inflated a finding:

| Defect | Effect |
|---|---|
| `\btest` matched the `test` in `SOME_RE.test(...)` | Every regex predicate call counted as a test, and every one looked assertion-free |
| `test(?:\.\w+)*` matched `test.group(` | Group titles counted as tests |
| The assertion pattern missed `response.assertStatus(...)` | Every integration test using the HTTP client's fluent assertions looked assertion-free |
| Paren-counting to find a test body broke on a regex literal containing `)` | Four bodies truncated before their assertions |

Validated afterwards against two files counted by hand, matching both. Recorded at length because a
document making measured claims owes the reader how much to trust its ruler, and this one was wrong
four times.

### 15. Forty-nine source files, 3,407 lines, that no spec names

`test-coverage-gap.mjs`, counting a file as named when a spec imports its path, mentions an exported
symbol, or mentions an ace command's signature string.

That third clause moves the number from 70 files to 49. Core's command unit specs are deliberately
metadata-only (the command module graph top-level-awaits `app.booted`), so execution coverage lives
in the demo app's e2e suite and is driven by signature. **`command-coverage.mjs` finds that 15 of
core's 37 commands are reachable only that way**, so a scan keyed on class names invents a
twenty-file hole that does not exist.

The remaining 49 cluster into three groups plus three notable singles:

| Cluster | Files | Lines |
|---|---|---|
| Doctor checks | 6 | 788, and **five are named by no test file at all** |
| Provider installers (the boot path) | 6 | 572, three named nowhere |
| Ace commands with no coverage by either route | 8 | 795 |
| `default_lucid_adapter.ts`, `rate_limiter.ts`, `extension_registry.ts` | 3 | 337 |

Two of this bundle's own findings sit in that uncovered set: `lasagna:health-check`, which exits `0`
on an unmeasured system, and `plugin:doctor`, which reports whether the firewall is configured rather
than whether it is reachable. Neither has a test.

### 16. One spec certifies a defect, and five that look like it do not

`specs-that-pin.mjs` searches test titles for the tells of a spec asserting the present rather than a
guarantee, then cross-references against the symbols this bundle's breaking invariants touch. Nineteen
titles carry a tell; six are in a file naming an affected symbol.

Reading the six: **five are legitimate.** The most alarming, "with no hook configured, a tenant-id
swap is served (the documented IDOR boundary)", is correct: `services/membership_gate.ts` warns at
boot unless `acknowledgeNoMembershipGate` is set, so the relaxed posture carries a paired
acknowledgement flag, which is the discipline rule already implemented.

**The sixth is real**: `behavior_health_service.spec.ts:13-19` asserts readiness returns `ok` with an
empty checks map, while the doctor's own spec calls the identical shape "the false-green shape".

### 17. The performance guarantee is two specs and an empty slot

`performance/unit` holds 2 specs of 335. `performance/integration` holds a `README.md` and nothing
else. Defensible, since performance work lives in the `benchmarks` workspace, and not currently
stated anywhere.

## What was not observed

Stated so the bundle's limits are as legible as its claims.

- **One mutant was planted, and only one** (item 13). Every other claim of the form "this guard would stay green with the defect
  present" is a reading of the guard's source, exactly as in the two predecessor bundles.
  `19-verification.md` makes converting these into observations its first work item.
- **The suite was not run**, nor `npm run build`, `npm run check`, or `npm run gate`. Those take
  upwards of ten minutes each and none of them answers a question this design pass asked.
- **The forgotten-export count was not re-derived.** Doing it properly means running api-extractor
  over all twenty entry points, which the inventory did once. Its 45 stands as its number.
- **`abi-supply.mjs` resolves barrels with regular expressions, not the TypeScript compiler.** It
  will miss a conditional re-export and will count a name that a later `export {}` shadows. The
  cross-check against api-extractor's independent 207 for `/services` is the only calibration it has.
  Treat the 634 as accurate to within a few per cent, not exact.
- **`backoffice-reach.mjs` counts syntactic reach, not semantic risk.** A `find()` on a
  tenant-scoped primary key is safe; the script cannot tell that from a `find()` on a provider-global
  id. It reports 28 unfiltered sites, and the eleven billing ones were classified by reading them.
