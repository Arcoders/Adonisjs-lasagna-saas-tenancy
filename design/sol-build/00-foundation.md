# 00 Foundation: the constitution for sol

Read this file in full before any other, including if you intend to touch one surface. Four of its
parts change how the rest reads: the direction, the baseline ledger of what already works, the
discipline, and the catalogue of constructs that actually force something under sol's own compiler
and lint settings.

## 1. What sol is

Sol is the multitenancy kernel for AdonisJS on PostgreSQL. It owns tenant identity, isolation,
lifecycle, scope, and the seams through which everything else attaches. It is built fresh at `0.0.0`
rather than repaired in place, and when it carries the platform, `packages/core` is deleted.

Three sentences define the scope, and `02-boundary.md` argues each one:

- **Sol owns what every tenant-aware line of code needs.** Routing a query to the right schema,
  knowing which tenant is active, refusing to act for a tenant that must not be acted for.
- **Sol owns the vocabulary satellites must agree on**, even where it owns no implementation. The
  metering contract is the case that proves this is a real category and not a hiding place.
- **Sol owns audit**, because the promise that a cross-tenant escape is never invisible cannot be
  conditional on a package being installed.

Everything else is a satellite.

### What this is not

It is not a rewrite from zero. Section 3 is a ledger of controls that already ship and work, and
carrying them across is most of sol's content by volume. It is not a repackaging either: the two
things that change are the boundary, which moves six features out, and the published surface, which
shrinks from 634 symbols to the 158 anyone actually imports.

It is not a security programme. It moves several boundaries from a regular expression over one method
name onto a type, which is a real improvement and not a guarantee.

## 2. The governing direction

Not negotiable, and a document that softens one of these is wrong rather than pragmatic.

**Root, never symptom.** If three call sites are wrong, the deliverable is not three corrected call
sites. It is the construct that makes the fourth one fail to compile, plus the two the construct
turned up. Where three copies of a thing exist, the answer is one implementation, never a fourth.

**Nothing hardwired.** Every numeric bound is a named constant with a host override. Every vocabulary
that grows with the world (statuses, drivers, strategies, failure kinds, jurisdictions) is a declared
set with an open type outward and a closed array inward. A literal in a branch is a defect with a
future date on it.

**Additive before breaking.** Think one move further: an additive form nearly always exists and is
usually the more correct one. Sol at `0.0.0` may break anything, which makes this rule easier to
ignore and more important to keep, because the habits set here are the ones that will be in place
when `1.0.0` makes breaking expensive.

**A promise without a mechanism is an intention.** Every invariant in every topic document names the
construct that enforces it and says where that construct lives. Where a mechanism only makes a bug
less likely, the document says so. An honest weak mechanism is usable. A dishonest strong one is how
core arrived at 124 findings.

**Five years, not one.** Every hard decision states what it leaves open and what it closes for good.
A design that requires a code change for something the host could have configured has failed.

## 3. The baseline ledger: what already ships and must be carried

Core is not bad code. It is 35,447 lines carrying 70 repo-level guard scripts, 41 architectural specs
and 335 specs in its own suite, and the majority of it works. A design pass that forgets this
proposes rebuilding solved problems and misses the four things that are actually structural.

These carry across to sol substantially unchanged. Any document proposing to redesign one of them
owes an argument that names the defect. **Corrected by the audit of 2026-09-14**
(`AUDIT-2026-09-14.md`, finding 26): that sentence is right for a redesign, and it was being read as
a reason not to read a carried control against the ledger that measured it, which inverts the burden
of proof. A carried control equally owes the list of rows in `design/core-readiness/FINDINGS.md` that
were measured against it, and every row on that list is a work item in the wave that moves the
control rather than an inheritance that rides in with it. The paragraph after the table carries that
list for the two controls the audit found riding the baseline with eight rows between them.

| Control | Where it lives today | Why it carries |
|---|---|---|
| The three-adapter model | `models/adapters/`, one base class per plane | The clearest thing in the package. Which schema a query hits is decided by which class a model extends, at compile time, with no ambient state. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 4): read in the tree, the decision was already a static the adapter reads, `static isolation` at `models/base/isolation_kind.ts`, which each base class sets and which defaults an undeclared model to `tenant`; and Lucid 22's generated schema classes take the base-class position away, since a model that extends `CustomerSchema` cannot also extend `TenantBaseModel`. What carries is the compile-time choice in its target form: a required `static plane` on every model, set as a value by the three base classes or by the three mixins, four of each since 2026-09-15 when ISO-01 added `PerTenantBackofficePlane` and `TenantBackofficeModel`, forced at the registration choke that receives the class as a value, and read by one adapter that refuses an undeclared plane rather than defaulting it. `06-isolation.md` section 1 and ISO-01 carry the mechanism and the line numbers. |
| The isolation driver seam | `services/isolation/`, `pooled_pg`, `rowscope-pg`, `sqlite_memory` | Swapping the isolation strategy is a config value, and the RLS variant is a real second implementation rather than a flag on the first. |
| `ConnectionLru` with grace eviction | `services/isolation/connection_lru.ts` | Bounded pools with a release path that survives in-flight work. Rediscovering this is weeks. |
| The Isthmus | `isthmus/registry.ts`, 23 declared guards, `check-isthmus.mjs` | Every guard is a registry row with a declared fail mode, severity and phase, and a script that fails CI when a guard stops emitting. The registry is the model for how sol declares controls, and `09-isthmus.md` extends rather than replaces it. |
| `WormLedgerWriter` | `services/worm_ledger_writer.ts`, consumed by crypto through `/internal` | One append-only hash chain, already shared. `13-audit-worm.md` fixes its verdict and keeps the primitive. |
| The resolver chain | `providers/resolver_chain.ts`, seeded into a registry at boot | Async, ordered, guarded. The legacy synchronous switch is the part that goes. |
| The satellite ABI | `sdk/`, manifest, contract versions, configure kit, migration alias map | `buildMigrationAliasMap` is fail-closed fleet-wide on a duplicate or chained alias, and `filterAlreadyPublished` already recognises the legacy un-namespaced form. This is the machinery that makes the six extractions cheap. |
| The guarantee tree | `tests/@guarantees/`, `satellite-test-kit`, `assertGuaranteeTree` | Test layout is single-sourced and pinned per package. Sol inherits it on day one. |
| Baseline guards in integration | `baseline_guard.ts`, `createBaselineGuards` | Named baselines restored between groups, naming the offender. The answer to shared-process test drift, already built. |
| Deterministic spec order | `spec_order.ts`, a `files: () => URL[]` thunk | The run does not depend on the filesystem. |

**The ledger rows that live inside a carried control, per the correction above.** No document
proposed redesigning the adapter or the pool, so under the sentence as it stood no document had to
name these eight, and the audit found all eight riding the baseline row into sol. They are listed
here so that wave 2 and wave 3 in `20-execution.md` carry them as items, and each clause is the
ledger row's own summary, read there and not re-measured here; the rows carry the file and the line.
In the three-adapter model, fixed in the move in wave 2: F31, `static isolation` selects schema
qualification only and never reaches the connection decision, so a model that declares the marker
without a `static connection` is routed to the wrong driver; F32, the middleware degrades a
non-serving tenant to central mode and the adapter re-resolves the tenant from the raw request, so a
warm LRU connection serves a suspended tenant silently; F94, `options.client` and
`options.connection` return before the connected-pool assert and the seal, which is the one unsealed
route to the wrong schema and the route the audit found again independently as its finding 2. In
`ConnectionLru` and the pool around it, landed in wave 3 with the derived connection ceiling: F85, an
unreadable pool reads as idle and evictable, because `false` is both "no query in flight" and "could
not read the pool"; F86, `assertConnected` passes a draining pool because it checks registration
only, while the clone path already consults `hasPendingRelease`; F87, `markUsed` has one caller in
the whole monorepo, so a satellite holding a raw client has no way to keep its connection alive; F88,
the hard ceiling is enforced per `ConnectionLru` and the replica pool builds its own with no ceiling
at all; F89, a ceiling set below the cap is never enforced, because eviction compares against the
cap.

Four repo-level guards deserve naming individually because they are the pattern sol generalises:
`check-peer-ranges.mjs` derives optional-versus-required from the barrel rather than from a list;
`buildMigrationAliasMap` fails the whole fleet map on any duplicate rather than skipping the bad row;
`check-japa-thunk-contract` pins a contract that would otherwise silently change; and
`check-bench-paths` verifies every `new URL(...)` resolves. All four share a shape: **derive the
expected set from the source of truth, then fail on divergence.** That shape is the answer to most of
`01-diagnosis.md`.

### What does not carry

Named here so no document has to re-argue it.

- **Nothing on the resolution path.** An earlier draft of this document listed the synchronous
  five-branch `resolveTenantId` switch here, on the strength of `CLAUDE.md`'s description of it as
  "the synchronous legacy switch". **Observed: it is already gone.** `extensions/request.ts:181`
  states it directly: "There is no separate legacy switch to fall to any more: resolution has ONE
  authority (the chain)". The correction is left visible rather than deleted, because a stale
  description in the project's own onboarding file is the same defect this bundle is about, and
  `05-identity.md` carries what the resolution path actually needs.
- **The hand-listed lint scope.** Section 5 measures it.
- **`SATELLITE_BUNDLES` as the home for five of its six entries.** They become packages. The line read
  "six of its seven" until 2026-09-24, when `DECISION-2026-09-24-carry-verdicts.md` read the frozen map
  at `configure.ts:78-99`: its keys are `audit`, `feature_flags`, `webhooks`, `branding`, `metrics` and
  `quotas`, six in all, covering nine migration templates, and `02-boundary.md` section 6 spends a
  section arguing that audit is the one that cannot leave. So five leave with eight templates, and read
  literally the old sentence emptied the map of the bundle that publishes
  `create_tenant_audit_logs_table.stub`, which is the migration the audit floor sits on.
- **The `.query(`-shaped cross-tenant boundary.** Measured at 45 blind sites in
  `_evidence/MEASUREMENTS.md`, and replaced by a type in `06-isolation.md`.

## 4. The discipline every wave holds to

1. **Every wave is an independent PR, red first.** A failing spec that states the gap, then the fix.
   Per item: the package's unit suite, `npm run gate -- sol`, and `npm run check`. Per wave: the full
   `npm run build:all && npm run typecheck`, `npm run lint`, and `node scripts/check-docs-code.mjs`.
2. **Commit as `arcoders`.** Nothing is pushed without the user's word.
3. **Every numeric bound is a `DEFAULT_*` and `MAX_*` pair** in a constants module, the `MAX_*`
   imported into config validation and asserted at boot. A cap the host may not tune says so in its
   own docblock. An invariant coupling two constants gets an architectural spec, not a comment.
4. **Every host seam ships both a boot-time shape check and a request-time fail-closed consumer.**
   Boot validation never inspects a hook's return value, because a hook that returns the wrong thing
   at boot may return the right thing later, and a hook that is not a function never will.
5. **Every validation branch routes through one failure function**, never a bare throw, so the
   emission of the guard event cannot be forgotten at a new branch.
6. **Every new outcome is a named-constant metric or a registered guard**, emitted best-effort off
   the reject path. A state change nothing can observe is not a state change anyone can operate.
7. **A relaxed fail-closed default carries a paired acknowledgement flag and a doctor check.** The
   host may choose the weaker posture. It may not choose it silently. The flag is attached to a
   refusal and never to a warning, in every environment, because a warning gives the deliberate
   posture and the forgotten one the same running system. **Corrected by the audit of 2026-09-14**
   (`AUDIT-2026-09-14.md`, finding 3), which found `acknowledgeNoMembershipGate` cited in this bundle
   as this rule already in place while the old core attached it to a refusal in production and to a
   warning in development and test; `11-config-boot.md`'s CFG-05 is the first application of the rule
   as written here.
8. **Adding a guard is five steps, not four.** A registry row, an emit before the throw, a behavioural
   emission recipe in the matrix spec, the silent-guard scan green, and **a mutant in the corpus
   naming that guard**. A guard nobody has watched fail is not a guard. `19-verification.md` owns the
   corpus, and the fifth step is the only thing that makes step four's promise checkable.
   **Extended 2026-10-31** by `WAVE-2-2026-10-31-the-carry.md`: a guard's own test of whether it is the
   process entry point is part of the guard, and it may not rest on a runtime feature newer than the
   declared engine floor. The measured reason is that 33 scripts here tested `import.meta.main`, which
   begins to exist in Node 24.2.0, while `engines.node` admitted `>=24.0.0`, so on an admitted version
   every one of them exited 0 having examined nothing. An undefined answer to "am I the entry point" is
   refused with a reason, never read as "no".
9. **A spec may be rewritten freely. What may not change is that the mutant for the pattern that spec
   closes still goes red.** Sol legitimately changes behaviour everywhere, so "updated to reflect new
   behaviour" is available as an excuse on every single spec in the package. This rule is the only
   thing standing between that and a suite that quietly stops testing the old guarantee.
10. **Prose is not a control.** Any load-bearing claim in a docblock becomes a type, acquires a named
    spec, or is deleted. Core has this defect at its sharpest: `plugin_execution_scope.ts` documents
    a scope that production never enters, and `plugin_permissions.ts` cites that scope as the reason
    declared permissions need no enforcement.
11. **Widening a boolean to a union forces nothing here.** Section 5 measures why, and states the
    three forms that do work.
12. **An open vocabulary is opened with `(string & {})` and never with a bare `| string`, and a
    vocabulary that is branched on is either closed or its `switch` carries a declared default rather
    than `assertNever`.** An earlier revision of this rule read: "A `Record` keyed on a published union
    is total only if that union is closed. This package opens unions on purpose so a member added later
    reaches a host's default branch, which is correct and which also means `Record<OpenUnion, V>`
    silently accepts a missing member. Key totality mechanisms on the closed `as const` array, never on
    the exported open type. Open outward, closed inward, applied to the guard and not only to the
    contract." **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 7), which
    compiled the claim under sol's flags rather than reading it. A union opened as
    `'a' | 'b' | (string & {})`, the spelling `IsolationDriverName` uses at
    `services/isolation/driver.ts:14-19` in the package sol replaces, keeps `Record` total, so a map
    missing a literal member is still a compile error, and what it loses is `switch` exhaustiveness,
    because the remainder after the literals is `string & {}` rather than `never` and `assertNever` in
    the default arm does not typecheck. A union opened with a bare `'a' | 'b' | string` collapses to
    `string` and breaks both: `Record` over it accepts `{}` and the `switch` has no remainder to check.
    So a vocabulary that is branched on is either closed or its `switch` carries a declared default
    rather than `assertNever`, and the scan `12-contracts.md`'s CTR-08 ships looks for the bare
    `| string` opening of an exported vocabulary, which is the spelling that collapses, rather than for
    a `Record` keyed on the exported type, which the compiler already keeps total. Keying a total map
    on the closed `as const` array stays the habit, because it says where the vocabulary lives; it is
    no longer claimed as the thing that keeps the map total. Open outward, closed inward, still holds.
13. **No raw control byte reaches a source file.** Seven files in this repo carry raw NUL bytes, four
    of them security specs, and the effect is that `grep` prints `Binary file X matches` and no lines
    while `grep -c` still answers with a plausible count. The idiom those files use is correct; the
    encoding is not. Sol ships `check-no-control-bytes.mjs`, and it is the cheapest guard in the
    bundle because a verification pass that cannot read a file will report it green.
14. **A record that adds or changes an invariant closes with a behaviour-only round, and the record
    says what that round found, including when it found nothing.** The round's lenses are forbidden, in
    writing, every finding about wording, counts, citations, specs and evidence scripts, and are asked
    for one thing: a concrete sequence of events in which the built system does something wrong. One
    lens is given a side and told to build the strongest case that the changes this record just made
    left a real host worse off, because a neutral lens defers to the mechanism most recently written
    and an assigned one has to attack it. A finding that is going to change a mechanism is reproduced
    before the fix is written, and the reproduction lands in `_evidence/` with the assertion that names
    it. A round that comes back empty says so in those words, because a round that found nothing and a
    round nobody sat are different facts and only one of them is evidence. The measured reason: the
    third panel over `REVIEW-2026-09-16-cross-tenant.md` found that `13-audit-worm.md`'s WRM-11 broke
    the WORM chain at its second append, a defect the review had planted itself, and the two earlier
    panels over the same text had both read past it. `19-verification.md`'s VRF-06 is this rule with
    the seven fields and a gate, and the gate can force the shape and never the round, which it says in
    its own docblock.
15. **A mechanism described by analogy inherits the credibility of what it is compared to and none of
    its evidence.** The words `the same shape`, `the same construct`, `the same way`, `likewise` and
    `similarly`, inside an invariant's Statement, Mechanism or Altitude, import a construct that has
    been observed into a claim that has not, and the import is invisible because the surrounding
    paragraph usually carries real `**Observed**` markers. A block that leans on one owes two things in
    the same field: the address of what it is comparing to, an invariant ID or a line of an
    `_evidence/` result, and, where that thing was observed and this claim was not, the word `read`,
    `not run` or `design` in its own sentence rather than in an honesty bound four hundred lines away.
    WRM-11's tail read is the case that produced the rule, and what makes it sharp is that the
    primitive which refuted it, `FORCE` binding the owner, was already an assertion of the very run the
    paragraph was citing.

## 5. The forcing constructs that actually work here

Sol's compiler and lint settings are not the AI package's, and a mechanism that forces something
there may force nothing here. These were read from `tsconfig.json` at the repo root, which
`packages/core/tsconfig.json` extends with nothing but an `include`, and from `eslint.config.js`.

**What is on**: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `declaration`,
`experimentalDecorators`, `emitDecoratorMetadata`, `module: NodeNext`.

**What is off, and matters**: `useUnknownInCatchVariables` is `false`, so `catch (error)` is typed
`any` and a mechanism relying on catch-narrowing does not exist. `noImplicitOverride` is off.

**What is not configured at all**: there is no `strict-boolean-expressions` rule anywhere in
`eslint.config.js`. Verified by search, with the control that the file does contain `rules:` blocks so
the search works. This is discipline rule 11's whole basis: a call site written `if (await
seams.isReady(x))` keeps compiling when `isReady` widens from `boolean` to a three-member string
union, and because all three members are non-empty strings it becomes silently always-true. A union
alone is a documentation change wearing a type's clothes.

**And the two strictest rules are scoped by a hand-written list.** `eslint.config.js` enables
`no-explicit-any` and `no-non-null-assertion` for exactly 24 named files, described in its own comment
as "the `/plugin` public surface". Measured by `_evidence/lint-scope-drift.mjs`:

- `src/sdk/` holds 19 files. **Nine are outside the list**, including `manifest.ts`, `configure_kit.ts`
  and `contract.ts`.
- Those nine contain **seven uses of `any`**, all in `manifest.ts`, which parses third-party
  `lasagnaSatellite` manifest input, and one non-null assertion in `dependencies.ts:170`.
- No listed file is missing from disk, so the list is stale by omission rather than by rot.

The seven casts are locally guarded (`typeof (entry as any).pkg === 'string'` before use), so this is
not a live bug. It is the shape this bundle is about: a control that exists, is documented as covering
a surface, and covers 15 of that surface's 24 files, with the gap on the parser of untrusted input.
Sol derives the rule's file set from the entry-point map instead of listing it.

### The catalogue

A topic document may claim a compile-time forcing function only with one of these, and must name
which it is using.

| Construct | Forces what | Precedent in this repo |
|---|---|---|
| `Record<(typeof CLOSED_ARRAY)[number], V>` | A new vocabulary member is a compile error until it has an entry. | `TENANT_STATUSES` with the doctor's state matrix, which is machine-checked for completeness. |
| Closed `switch` plus `assertNever` | A new union member is a compile error at every consumer that must handle it. | `sdk/assert_never.ts`, already used on the plugin entry kinds. |
| A branded type with a private constructor | A value of the right shape but the wrong provenance is unrepresentable. | `sdk/brands.ts`, `guard.plugin_extension_identifier`. |
| A result object rather than a string union | A truthiness test on the outcome is a type error at the point of use, which a union cannot achieve without `strict-boolean-expressions`. | The three-member verdicts in the AI bundle, adopted here for the same reason. |
| Renaming the symbol | The old call site fails to resolve, so a semantic change cannot pass as a no-op. | Sol at `0.0.0` can use this everywhere, and `04-crosswalk.md` is what makes it affordable. |
| A single choke every path must traverse, plus a source scan | Reaching the capability another way is a CI failure rather than a review miss. | `check-quota-key-tenant-scoped.mjs`, `check-no-silent-catch.mjs`. |
| Boot-time derivation | An inconsistent pair is unconfigurable, because the second value is computed from the first. | `check-peer-ranges.mjs` deriving optional-versus-required from the barrel. |
| `exactOptionalPropertyTypes` on a required-or-absent field | Passing `undefined` explicitly is a type error, so "unset" and "set to nothing" stay distinct. | Repo-wide since the strictness pass. |

Two constructs are explicitly **not** available and no document may cite them: widening a boolean to a
string union, and any mechanism that depends on `catch` being typed `unknown`.

## 6. The honesty bound

- **Twelve claims in this bundle are observed**, each by a script in `_evidence/`. Everything else is
  a reading of source, and reads at a rate of error nobody can estimate. Both predecessor bundles
  were entirely readings, and both shipped false premises.
- **No mutant was planted.** Every "this guard would stay green with the defect present" is a reading
  of the guard's source. `19-verification.md` owns converting these into observations and it is work
  item one.
- **The suite, the build and the gates were not run.** None of them answers a question this pass
  asked, and each costs upwards of ten minutes.
- **The forgotten-export count of 45 is inherited, not re-derived.** `_evidence/abi-supply.mjs`
  answers a different question (which names are exported) and cannot answer that one (which types are
  reachable through a public signature).
- **`abi-supply.mjs` parses barrels with regular expressions.** Its 634 is calibrated against
  api-extractor's independent 207 for `/services` and should be treated as accurate to a few per cent.
- **Line numbers are from `e861abd` plus uncommitted design work** and will drift. Anchors give file
  plus symbol wherever the symbol is findable by search.
- **Sol does not make the platform correct.** It makes a specific list of wrong states
  unrepresentable, and every topic document states which ones it leaves reachable.

## 7. The section template

Every topic document is structured so a reviewer checks it the same way.

1. **What already ships**, with anchors, so the delta is legible and nobody rebuilds a working control.
2. **The gap**, as a concrete failure the current code exhibits, with its location, and marked
   observed or read.
3. **The invariants.** Each opens `**<FAMILY>-<NN>. <statement>**`, where the family is claimed once
   in `design/invariant-families.json` and is unique across the whole repository, so the bare ID is
   an address and `grep -r ISO- design/` is a domain. Each then carries: the altitude argument,
   meaning which per-call-site fixes it replaces; the mechanism and where it lives; **why the pattern
   becomes inexpressible**; the fail posture; the mutant; the guard; the anchors, meaning the files
   and kinds that will carry the mechanism once there is code; and whether it is additive or
   breaking. `23-invariant-anchors.md` owns the ID scheme, the anchor syntax and the four gates that
   keep them, and `INVARIANTS.md` reports every field a block is missing by name rather than by
   count.
4. **Fix order**, wherever landing the obvious fix first makes the system worse, argued from the code.
5. **Acceptance**: the red-first spec that states the gap, and the green condition.
6. **The honesty bound**: what this document does not cover.
7. **Open decisions owned by the user**, each with a recommended default.

On point 3, the field carrying the weight is "why the pattern becomes inexpressible". "We will
validate X" is not a mechanism. A mechanism is a type in which the bad state has no representation, a
total function over a closed union that stops compiling when a member is added, one choke every path
must traverse, a boot-time derivation that makes an inconsistent pair unconfigurable, or a scan in
`npm run check`. Where the mechanism only makes the bug less likely, say so in that field.
