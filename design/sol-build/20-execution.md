# 20 Execution: building sol beside core, and deleting core

Read this before writing code. It carries the waves, the orderings that cannot be reversed, the rule
that keeps two kernels from ever running in one process, and the condition under which
`packages/core` is deleted.

## 1. The shape of the build

Sol is a new workspace package, `packages/sol`, published as `@adonisjs-lasagna/sol` at `0.0.0`. Core
stays in the tree, buildable and green, until the last consumer stops importing it.

The user's reason for building fresh rather than repairing was speed, and it buys more than that.
The extraction plan's riskiest wave was wave 5, four batches moving eight features out of core, with
seven Isthmus guards, nine models, fourteen commands and their migrations to relocate, plus a
23-guards-before-equals-23-after counting spec to prove nothing vanished. **Building sol fresh
deletes that wave.** There is no extraction, because the six departing features are simply never put
in. The guard-counting spec still gets written, and it counts across sol plus six satellites rather
than proving a move was lossless.

What building fresh does not delete is the consumer migration, and `04-crosswalk.md` measures it at
157 symbols across 579 sites in thirteen workspaces.

## 2. The rule that matters more than the waves

**Sol and core may never both be loaded in one application.**

Both register a provider that binds container singletons, wires the three base-model connections and
attaches adapters to base classes. Two providers doing that in one process is not a conflict that
throws; it is a race in which the second registration wins for some singletons and the first wins for
others, decided by provider order. The symptoms would be intermittent cross-tenant routing, which is
the single worst failure this platform can have.

*Mechanism.* Sol's provider asserts at `register()` that `@adonisjs-lasagna/saas-tenancy` is not
resolvable, and refuses to boot if it is. Core gets the mirror assertion in the same commit that
creates sol. Both messages name the other package and say to remove it.

*Why this is not paranoia.* During waves 8 through 11 the monorepo contains both, and every demo
application and every satellite migrates one at a time. The window in which a half-migrated app has
both in its dependency tree is weeks long, and the failure is silent.

*Fail posture.* Fail-closed at boot, loudly, with the package name in the message.

*Mutant.* Install both in the fixture app: boot must throw.

## 3. The waves

Each wave is an independent pull request, red first, gated per item by the package's unit suite plus
`npm run gate -- sol` plus `npm run check`, and per wave by `npm run build:all && npm run typecheck`
plus `npm run lint` plus `node scripts/check-docs-code.mjs`.

### Wave 0: the instrument, against core

`03-abi.md`'s ABI-01 and ABI-02, landed on **core**, before `packages/sol` exists.

This is the wave most likely to be skipped and it is the one that must not be. It runs against core
because core is what exists, and because the sixteen missing configs and the 49 committed warnings
are core's, and their first red run is the baseline everything later is diffed against. A gate built
after the surface it measures has no baseline and cannot tell a regression from an inheritance.

Deliverable: `check-api-entry-coverage.mjs` with `--self-test`, the sixteen missing api-extractor
configs, the goldens they produce, and the warning rule. Core's golden set goes from four to twenty.

### Wave 1: the skeleton

`packages/sol` at `0.0.0`, empty of behaviour and complete in machinery. This is the wave that proves
the platform's own onboarding path, which is the extraction plan's argument restated: if creating a
kernel package needs a step nobody wrote down, we find out here rather than in wave 10.

The thirteen boxes from the extraction plan's section 3.3 apply, plus the four places a new workspace
must be registered or CI breaks: a `build:sol` script and its position in the `build:all` chain, the
lockfile via `npm install --package-lock-only --legacy-peer-deps`, `publish.yml`, and
`docs/reference/stability.md`. `scripts/check-lockfile-workspaces.mjs` guards the third of those in
the first CI job.

Sol declares `minMergedCoverage` on day one, measured from its first green run rather than
aspirational, which closes the gap where core is the only published package without one.

### Wave 2: the kernel, moved

Types, the three base models, the isolation drivers, `ConnectionLru`, scope activation, config and
boot, the Isthmus registry, the SDK and the plugin surface. Pure moves with renames, no behaviour
change, following `04-crosswalk.md`'s placement map.

The gate on this wave is unusual and it is the point: **the api-extractor goldens for sol's seventeen
entry points are generated here, and they are the specification.** Every later wave's diff is against
these.

Nothing consumes sol yet. It builds, it typechecks, its suite is core's suite moved, and no
application imports it.

### Wave 3: lifecycle

`07-lifecycle.md`, LIF-01 then LIF-02 and LIF-04 together, then LIF-03. The ordering inside is irreversible and
section 4 of that document argues why.

First wave with a behaviour change. Background work starts refusing suspended tenants.

### Wave 4: the shared-plane boundary

`06-isolation.md`, ISO-01 then ISO-02 then ISO-03. Touches 117 call sites across seven packages, which is why it
lands before the consumer migration rather than during it: doing both to the same file in two
different waves means reading it twice and merging twice.

### Wave 5: the platform

`10-platform.md`, PLT-01 then PLT-02, with PLT-03 as PLT-01's acceptance test. Rewrites the 21 specs that call
`pluginScope.run`, and discipline rule 9 applies to every one of them.

### Wave 6: the dependency contracts

`12-contracts.md`. Tracer, cache, queue and breaker behind sol's own interfaces, `dependencies: {}`,
and `luxon` as a required peer with the permanent argument recorded beside the declaration.

Lands after wave 2 because it changes what the goldens contain, and the goldens have to exist first
for that change to be visible. Lands before wave 10 because the six satellites are written against
whatever sol publishes.

### Wave 7: metering

`14-metering.md`, MTR-01 and MTR-03 together, then MTR-02, then MTR-04. MTR-06 lands **early, in wave 2**, out of order,
because every quota name minted before it is a name that silently means unlimited when misspelled,
and two satellites are about to mint several.

### Wave 8: audit and the chain

`13-audit-worm.md`. The audit floor stays in sol per `02-boundary.md` section 6, so this wave has no
extraction in it, and the `WormVerifyResult` change is breaking for `packages/crypto`, which already
consumes the writer.

### Wave 9: egress, health, background

`15-egress.md`, `16-health-doctor.md`, `17-background.md`. Three documents, one wave, because they
share no files and each is small.

`maxBytes` on the fetch options and the fifth failure kind land here, and both are additive to a
union two satellite rails compile total `Record`s against, so they are additive in form and breaking
in effect. This is the wave where the AI bundle's `05-egress.md` becomes buildable, since
`isLoopbackUrl` acquires a public home.

### Wave 10: the six satellites

`metrics`, `webhooks`, `branding`, `feature-flags`, `impersonation`, `compliance`, plus the `quotas`
engine as a seventh package.

Ordered by containment, following the extraction plan's own batching, which was right: metrics,
feature flags and branding first because they are self-contained and validate the recipe including
the first guard migration; webhooks and quotas next, with `billing.requires: ["quotas"]` resolved
against an external package and a spec that installs billing without quotas and checks the message;
impersonation and compliance last.

Audit is not in this list, and `02-boundary.md` section 6 says why.

### Wave 11: the consumer migration

`04-crosswalk.md`'s ordering: `admin` first, then `benchmarks` and `satellite-template`, then
`crypto`, then the six satellites' own consumers, then `ai` and the two demo applications.

The rule is that `build-crosswalk.mjs` regenerates after every step and its unplaced count stays
zero.

### Wave 12: the deletion

`packages/core` is deleted when, and only when, all four hold:

1. `abi-demand.mjs` reports zero import sites resolving to `@adonisjs-lasagna/saas-tenancy` anywhere
   in the workspace.
2. `build-bundle-impact.mjs` reports zero non-ambiguous mentions in the three design bundles, and the
   six ambiguous names have been read by a person.
3. The demo applications' end-to-end suites pass against sol, including the 263-test rental suite.
4. `test:fault` runs green against sol.

The deletion is one commit, and it removes the `build` script, the `build:all` entry, the
`publish.yml` row and the workspace directory together.

## 4. The orderings that may not be reversed

Six, each argued in its own document and collected here because a wave plan is where they get lost.

| # | Ordering | Why reversing it is worse than slow |
|---|---|---|
| 1 | The instrument before any surface it measures | Wave 2 generates seventeen goldens. Without wave 0, there is no baseline and no way to tell an inherited leak from a new one. Two independent passes reached this ordering separately. |
| 2 | LIF-01 before LIF-02 | LIF-02 forces ten background sites to invent a transport mapping in one commit, under exactly the pressure that produced the gap. |
| 3 | ISO-01 before ISO-02 | `forTenant` needs the tenant column and the exempt set. Without ISO-01 that is eighteen guesses in the commit that breaks 117 sites. |
| 4 | PLT-01 before PLT-02 | Enforcing permissions against the inert predicate produces an inert enforcement that tests green, which is worse than the current state because it looks closed. |
| 5 | MTR-01 with MTR-03 | They touch the same nine sites. Split, the migration happens twice, and the intermediate state is the exact shape being removed. |
| 6 | MTR-06 before any new quota name | A misspelled name silently means unlimited. Two satellites are about to add names, and every one added before MTR-06 is a permanent trap. |

## 5. Cadence, and what to run when

Per item: the package's unit suite, `npm run gate -- sol`, `npm run check`, and the api-extractor
golden when the public surface moved.

Per wave: `npm run build:all && npm run typecheck`, `npm run lint`,
`node scripts/check-docs-code.mjs`, `node scripts/check-api-report.mjs`, `npm run knip:deps`.

Per wave with a behaviour change (3, 4, 5, 7, 8, 9): `npm run test:integration`, then
`cd examples/api && npx tsx ace.ts backoffice:setup && npx tsx ace.ts test e2e`.

Before wave 12: `npm run test:fault`.

**Environment notes, all previously paid for.** The `check` scans read lines, so run them after the
formatter. `git commit -m` with a PowerShell here-string does not commit; use `-F`. Run core's and a
satellite's suites in separate commands on Windows. The AI package's integration and chaos tiers drop
`backoffice` tables from the shared demo database, so re-run `backoffice:setup` after any table churn
or every route answers 503. Port 3333 is held by another project on this machine and AdonisJS falls
back to a random port silently, so read the banner.

## 6. What each wave leaves reviewable

Every wave ends with the repo green and something a person can look at.

| Wave | The artefact |
|---|---|
| 0 | Core's golden count goes from 4 to 20, and the first diff shows what sixteen entry points were publishing unwatched. |
| 1 | `packages/sol` builds, its suite runs, and `npm run check` passes with a package that does nothing. |
| 2 | Seventeen goldens. This is sol's specification and the largest single reviewable artefact in the programme. |
| 3 | A job refusing a suspended tenant, with the Isthmus event. |
| 4 | 117 call sites carrying an explicit tenant, and a compile error where one is missing. |
| 5 | The plugin doctor reporting red on a configuration it reports green on today. |
| 6 | `dependencies: {}` and a golden containing no third-party identifier. |
| 7 | `settle` returning a verdict, and the AI package's hand-rolled validator deleted. |
| 8 | One hash chain with a bounded verdict, consumed by crypto and audit. |
| 9 | The AI bundle's `05-egress.md` fix compiling for the first time. |
| 10 | Six satellites, and a `/services` entry point that no longer exists to shrink. |
| 11 | `abi-demand.mjs` reporting zero legacy imports. |
| 12 | The commit that deletes 35,447 lines. |

## 7. Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Sol and core both load in one app during waves 8 to 11 | medium | **critical** | Section 2's mutual boot assertion, landed in wave 1 |
| R2 | ISO-02's mechanism does not survive Lucid's decorator machinery | medium | high | `19-verification.md`'s first item compiles a scratch model under sol's exact `compilerOptions` before wave 4 is planned |
| R3 | PLT-01 cannot thread a capability through `executeExtension` without changing its published signature | medium | high | Read it before wave 5 is planned; if it breaks, it becomes a crosswalk row rather than a surprise |
| R4 | Wave 4 and wave 11 collide on the same files | high | medium | Wave 4 lands first, deliberately, and wave 11 rebases onto it |
| R5 | A guard disappears in wave 10 and nobody notices | medium | high | The counting spec, 23 before and 23 after, distributed across sol and six satellites |
| R6 | The two waiting bundles are executed against a surface that moved | medium | high | `04-crosswalk.md`'s XWK-03 gate, and the ordering in its section 9 item 1 |
| R7 | Coverage falls because the best-covered code left | high | medium | The aggregate lcov floor never moves; each package meets its own measured floor; no threshold is lowered in the whole programme |
| R8 | Sol's suite is core's suite moved, so it tests the old guarantees | high | medium | Discipline rule 9 on every rewritten spec, and `19-verification.md`'s corpus |
| R9 | The demo database loses backoffice tables during wave 10 | high | low | Re-run `backoffice:setup` after each batch |

R8 deserves a note rather than a row. Wave 2 moves 335 specs, and every one of them can be adjusted
with the sentence "updated to reflect sol's behaviour". That sentence is available on every spec in
the programme and it is true often enough to be plausible. The mutant corpus is the only mechanism
that distinguishes a legitimate rewrite from a quiet retreat, which is why `19-verification.md` is
not optional and why discipline rule 8 makes a mutant the fifth step of adding a guard.

## 8. The honesty bound

- **The wave count is a plan, not an estimate.** No duration is given anywhere in this document,
  because none was measured and a fabricated one would be `feedback_plan_depth_expectations`'s
  "numbers that look measured".
- **Waves 5, 8 and 9 are planned against documents not yet written.** `12`, `13`, `15`, `16` and `17`
  are pending, so their internal orderings may add a seventh irreversible constraint.
- **The claim that building fresh deletes the extraction wave is a judgement**, not a measurement. It
  assumes the six departing features can be written into satellites without first existing in sol,
  which is true for their code and not obviously true for their migrations: a host that already ran
  core's `create_tenant_metrics_table` needs the metrics satellite to recognise the legacy
  un-namespaced ledger name. `filterAlreadyPublished` already handles exactly that, which is why this
  is a judgement rather than a gap, and it is the first thing to check in wave 10.
- **Nothing here was run.** No wave was rehearsed, no gate was executed, and the four deletion
  conditions in section 3 are conditions rather than observations.
