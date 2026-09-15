# 04 Crosswalk: paying for the clean ABI

The user chose a clean ABI redesign over preserving core's surface. That decision is correct and it
is not free, and this document is the invoice. It exists so the price is a list of rows rather than a
discovery made in the middle of a wave.

Two generated tables carry the data. `CROSSWALK.md` maps every symbol to its new home.
`BUNDLE-IMPACT.md` names every document in the two waiting satellite designs that would have to be
re-pointed. Both regenerate from the same scan that measured the demand, so neither can drift from
the numbers the rest of the bundle argues from.

## 1. What already ships

Nothing. Core has never been renamed, and there is no migration machinery for its own surface. What
does exist and is directly reusable:

- `buildMigrationAliasMap` in `sdk/configure_kit.ts` solves the same shape for migrations, with
  ownership by construction and a fail-closed fleet-wide rule on any duplicate or chained alias.
- `filterAlreadyPublished` recognises both the namespaced and the legacy un-namespaced form, which is
  the general pattern for "the same thing under two names during a transition".
- `docs/redirects.json` plus the `buildEnd` hook do it for documentation URLs.

The precedent is that this project already treats renames as data with a gate, three times, in three
domains. Sol's ABI migration is the fourth and it is the largest.

## 2. The gap, measured

**Observed, `build-crosswalk.mjs`: 157 symbols across 579 production import sites in 13 workspaces.**
Of those, 22 symbols across 49 sites leave core for a satellite package rather than moving to a sol
entry point, and the remaining 135 land somewhere in sol's seventeen entries.

**Observed, `build-bundle-impact.mjs`: 70 documents in the three finished design bundles name at
least one moved symbol, across 51 distinct symbols and 334 mentions.** The heaviest are
`design/conto-rebuild-handoff/context-packs/adonis.md` at 31,
`design/ai-rebuild/analysis/D5-cost-and-quota-final.md` at 27, and
`design/conto-rebuild-handoff/context-packs/db.md` at 19.

This is the number that decides whether the decision was affordable, and it says yes. 334 mentions
across 70 documents is a careful day's work with a generated checklist. It would not be, if the two
bundles had to be re-derived rather than re-pointed, and the difference is entirely that the crosswalk
is generated.

Six symbols are excluded from that count as ambiguous, because their names are also ordinary English:
`middleware`, `permission`, `authorizer`, `schedule`, `tenancy` and `safeFetch`. `BUNDLE-IMPACT.md`
lists them with their raw match counts rather than dropping them, because a name that is also a word
is exactly what a manual pass misses. They need a human read, and that read is a work item in
`20-execution.md` rather than a footnote here.

## 3. What the crosswalk shows that the demand table did not

Three things fall out of the mapping that were not visible in the counts.

**The top of the list is not where the work is.** `TenantModelContract` has 63 import sites and moves
from `/types` to `/types` under the same name. `getConfig` has 41 sites and moves from `/config` to
`.`. Both are mechanical. The expensive rows are further down: `TelemetryService`,
`CircuitBreakerService` and `TenantQueueService` each move **and** are renamed, because
`12-contracts.md` replaces the class with the contract, so a consumer changes the import path, the
symbol and the call shape in one edit.

**Twenty-two symbols leaving for satellites are cheaper than they look, and one is not.**
`MetricsService`, `WebhookService`, `BrandingService`, `FeatureFlagService` and
`ComplianceReportService` are each imported by two to seven sites in one or two packages, mostly
`packages/admin`, which is `private: true` and already peer-declares `@adonisjs-lasagna/sso`. That is
the model. The exception is the quota engine: `QuotaService` alone has 7 sites across four
consumers, and `packages/ai` reaches it through a structural interface at one wiring point, which
means the AI package's cost is one line and the demo applications' cost is not.

**`packages/admin` pays the most and matters the least.** It is the largest single consumer by symbol
count and it is a private workspace package, so its churn is real work and zero published breakage.
`20-execution.md` uses it as the first migration target for exactly that reason: it exercises the
whole crosswalk against a package nobody outside this repo compiles.

## 4. The invariants

**XWK-01. The crosswalk is generated, and a symbol with no placement is visible.**
*Altitude.* Replaces a hand-maintained rename table, which is the artefact class this bundle's
`01-diagnosis.md` identifies as condition four: an enumeration nobody reviews for what is missing.
*Mechanism.* `build-crosswalk.mjs` reads the same `abi-demand.json` that produced every demand number
in this bundle. A symbol with no row in the placement map and no satellite owner lands in `?` and is
listed under "Unplaced" in the output, and the script prints the count.
*Why the pattern becomes inexpressible.* A symbol cannot be forgotten by omission, because omission
produces a row rather than an absence. This is the difference between this table and
`eslint.config.js`'s hand-written file list, measured at nine files short in `01-diagnosis.md`.
*Fail posture.* The generator reports; the gate version in `npm run check` fails.
*Mutant.* Remove a placement row for a symbol that is still imported. The unplaced count goes from
zero to one.
*Additive or breaking.* Additive.

**XWK-02. Every renamed symbol carries a dated deprecation in the old package for one release.**
*Altitude.* Replaces "the compiler will find it", which is true for TypeScript consumers in this
repo and false for a published library.
*Mechanism.* ABI-03's rule from `03-abi.md`, applied to the whole crosswalk: core gains
`@deprecated Use <sol entry>#<name>, removed no earlier than <date>` on every moved symbol before sol
publishes, so api-extractor writes the redirect into core's golden and the diff is reviewable.
**Corrected 2026-09-15** (the audit's step 0b): the rule this field cites as ABI-03's is ABI-05's,
`Removal is dated, never silent`, whose mechanism is the dated `@deprecated` tag api-extractor writes
into the golden and `check-deprecation-dates.mjs` fails on; ABI-03 is the rule that no third-party
type appears in a published signature. The wrong id stood because `check-invariant-ids.mjs` checks
that a cited id opens a block and cannot check that it opens the right one. **Extended by the audit of
2026-09-14** (`AUDIT-2026-09-14.md`, finding 6): the same shape carries a published event name, which
no `@deprecated` tag reaches because a host subscribes to it as a string at runtime, so there the
redirect is a dated alias entry that makes the emitter dispatch the legacy name beside the derived one
for one release, and `09-isthmus.md`'s GRD-05 applies it to the one Isthmus event that shipped outside
its taxonomy.
*Why it becomes inexpressible.* Deleting core requires a commit in which every moved symbol carries a
tag, so a symbol cannot be dropped by being forgotten.
*Fail posture.* CI failure on a missing or malformed date.
*Mutant.* Move a symbol without tagging its old name.
*Additive or breaking.* Additive to core, and the last additive thing core ever receives.
*Note.* Nothing is published today, so this buys nothing externally. It buys the internal migration a
compiler error with an instruction in it instead of a "cannot find module", and it is the rehearsal
for the first real deprecation after `1.0.0`.

**XWK-03. The two waiting bundles are re-pointed before either is executed, and the re-pointing is
checked.**
*Altitude.* Replaces discovering a stale symbol name mid-wave, which is how `design/ai-rebuild/`
came to carry three dead premises.
*Mechanism.* `build-bundle-impact.mjs` runs as a gate after the migration: any design document naming
a symbol that sol does not publish fails. The ambiguous six are excluded by name and listed, so the
exclusion is visible rather than silent.
*Why it becomes inexpressible.* A design document cannot keep referring to a symbol that no longer
exists, because the reference is checked against the published surface rather than against memory.
*Fail posture.* CI failure, in the design lane rather than the build lane.
*Mutant.* Leave one `QuotaService` mention in an AI document after the rename.
*Additive or breaking.* Additive.
*Honest limit.* This checks names, not meaning. A document whose *argument* depended on the old
shape passes this gate while being wrong, and `08-cost-quota.md`'s request that the parser ship "in
core" is exactly that case: the name survives, the premise does not. Section 5 handles those by hand.

## 5. The four premises that die with the rename

Named here because XWK-03's gate cannot catch them, and because the last bundle shipped three of these
undetected.

1. **`design/ai-rebuild/08-cost-quota.md`: "The fix belongs in core, not here: export
   `QuotaReservation` from core's entry point and ship a total parser beside `reserve()`."** The
   conclusion is right and the address is wrong twice over. The parser ships beside the *contract* in
   sol's `/metering`, not beside `reserve()`, because `reserve()` is in the quotas satellite after
   `02-boundary.md`. Rewrite, do not re-point.

2. **`design/ai-rebuild/05-egress.md`'s prescribed fix does not compile today**, because
   `isLoopbackUrl` is re-exported from no public subpath. Sol's `/egress` publishes it, so the fix
   becomes buildable. This one is repaired by the rename rather than broken by it, and the document
   should say so rather than silently starting to work.

3. **The handoff's decision 2, "core publishes the reserve, settle and release contract".** Half
   right. Sol publishes the contract; the rail that implements it does not live in sol.
   `02-boundary.md` section 4 carries the argument.

4. **The handoff's section 5b, "the plan and this inventory must be reconciled before either is
   executed".** True when written, and already half done: `design/conto-universal-monetization/14-execution-plan.md`
   sections 3 and 4 reconcile against the extraction plan in writing, with an edge table and a wave
   diagram. Only the AI bundle is unreconciled. Recorded in `_evidence/MEASUREMENTS.md` item 11.

## 6. Fix order

The crosswalk is generated **before** the first rename and regenerated after each wave, and the
ordering inside the migration is by blast radius ascending, which is the opposite of the usual
instinct.

1. **`packages/admin` first.** Largest symbol count, private package, zero published surface. If the
   crosswalk is wrong, it is wrong here first and cheaply.
2. **`benchmarks` and `satellite-template` second.** Both are non-shipping and both exercise
   `/base-models` and `/sdk`, the two entries with the highest site-to-symbol ratio.
3. **`packages/crypto` third**, because it is the only consumer of `/internal`'s envelope primitives
   and the only package that hand-copies a type rather than importing it. It is the test of whether
   `/secrets` was designed correctly.
4. **The six departing satellites next**, each with its own extraction, so the crosswalk row and the
   package move land together rather than in two passes.
5. **`packages/ai` and the two demo applications last**, because they have the most sites and because
   `packages/ai` is where the waiting bundle will be executed against whatever surface exists at that
   point.

The rule that makes this ordering matter: **the crosswalk is regenerated after every step and the
unplaced count must stay zero.** A step that moves a symbol without a row makes the next step's table
wrong, so the failure surfaces one step later at the latest.

## 7. Acceptance

- `build-crosswalk.mjs` reports zero unplaced symbols before the first rename, and after each wave.
- `abi-demand.mjs` run after the migration reports zero import sites resolving to `/services`,
  `/internal`, `/config`, `/safe-fetch`, `/signals`, `/base-models` or `/mixins`.
- `build-bundle-impact.mjs` reports zero non-ambiguous mentions of a symbol sol does not publish,
  across all three design bundles.
- The six ambiguous names have been read by a person and the reading is recorded in
  `BUNDLE-IMPACT.md`'s excluded section.
- `packages/admin` compiles against sol with no `saas-tenancy` import remaining.

## 8. The honesty bound

- **The impact scan matches text, not references.** It over-reports a symbol name inside a quoted
  code block and under-reports a reference written as prose ("core's quota service"). The six
  ambiguous names are the visible part of that limit; the invisible part is prose references, and
  nothing here finds them.
- **The placement map in `build-crosswalk.mjs` is by hand.** 135 rows, each a decision from
  `03-abi.md` section 3. The generator proves every symbol has a row. It cannot prove the row is
  right, and three placements are genuinely arguable: `consumeRateLimit` in `/sdk` rather than a
  rate-limiting entry, `ReadReplicaService` in `/isolation` rather than `/observability`, and
  `qualifyBackofficeTable` in `/isolation` rather than `/models`.
- **The demand scan sees this monorepo only.** Nothing is published, so today that is the whole
  world. It stops being true the moment sol ships.
- **Section 5 is a reading of four documents**, not a systematic pass. There may be a fifth dead
  premise, and the method that found these four was reading the two bundles' quota and egress
  sections because the boundary decision sent me there.
- **Three rows the crosswalk owes since the audit of 2026-09-14, and does not carry.** The placement
  map is built from what consumers import from core today, so a symbol the design retires or replaces
  has no row until somebody adds one. Step 0b produced three: the AI satellite's own exported type
  named `RunExtension` (`gateway/stream_extension.ts:78`, `compliance/policy_engine.ts:54`), which
  carries the exact name sol publishes and would compile clean against the wrong spelling after the
  move, per `12-contracts.md`'s CTR-05; the seven production files importing `qualifyBackofficeTable`,
  which `06-isolation.md`'s ISO-12 replaces with `backoffice.table(trx, name)`; and the satellite call
  sites passing `{ client: trx }` to a tenant-plane model, which `08-scope.md`'s SCP-04 makes a type
  error, whose count this bundle has not measured. Each is a row for the wave that lands its
  invariant, written here so the generator's "every symbol has a row" is not read as "every retirement
  has one".

## 9. Open decisions owned by the user

1. **Are the two waiting bundles re-pointed before sol ships, or after?** Recommended: after sol's
   ABI is frozen and before either bundle is executed. Doing it earlier means re-pointing twice,
   because the ABI will move during the build. Doing it later means executing a bundle against names
   that do not exist, which is the failure XWK-03 exists to prevent.
2. **Does core get the deprecation tags at all, given nothing is published?** Recommended: yes, per
   XWK-02's note. It costs one mechanical commit and it is the only rehearsal this project will get
   before a deprecation matters.
3. **Should `build-crosswalk.mjs` and `build-bundle-impact.mjs` move into `scripts/` as real gates,
   or stay in `design/`?** Recommended: move both when the migration starts, because a generator that
   is not in `npm run check` is a document, and this bundle's own diagnosis says a document is not a
   control.
