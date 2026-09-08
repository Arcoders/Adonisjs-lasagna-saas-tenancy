# 03 The public surface: additive, with one deliberate break

This document settles the second open question: **is the rebuild additive behind the existing public
surface, or does it take a breaking version?**

The answer is **additive across all seven subpath exports, with exactly one deliberate break, and it
is not the one the brief expected.** The largest cluster in the corpus, the one that looked certain
to force a contract change, does not need one. A much smaller thing does.

## 1. What already ships

`packages/ai` is at `0.1.0`, labelled `experimental` in `docs/reference/stability.md`, and
unpublished. Seven subpath exports, each with its own api-extractor golden in `etc/`:

| Entry | Golden | What it publishes |
|---|---|---|
| `.` | `ai.api.md`, 1252 lines | About 130 named exports: `defineAiConfig`, the vocabulary constants, `AIProviderRegistry`, `AIException`, the message helpers, and the config and contract types. |
| `./provider` | 15 lines | One default export typed `SatelliteProviderConstructor`. The 1,325-line file behind it publishes no named surface. The one entry a rebuild can freely gut. |
| `./routes` | 37 lines | `multitenancyAiRoutes(options)` plus erased option types. Nothing host-implemented. |
| `./tools` | 109 lines | `defineTool`, `defineAiTools`, `readOnlyTool`, `validateToolInput`, and the host-implemented `AIToolHostDefinition.handler`, `AIToolAuthorizer`, `AIToolResolver`. Deliberately free of Adonis singletons so it is importable from `config/multitenancy.ts` before boot, and that constraint is itself part of the contract. |
| `./jobs` | 140 lines | The two job entry points and their injection seams. `payload: unknown` on the queue-facing entry means the **serialized payload shape**, not the TypeScript type, is the real contract. |
| `./commands` | 17 lines | The ace command-loader protocol. The real surface is `commands.json` plus the command names and flags, guarded by the integrity specs. |
| `./testing` | 263 lines | The mocks and **ten conformance checkers**. This is a second class of host-facing contract: the checkers are the executable definition of five host seams. `examples/api` extends `MockAIProvider` and overrides `stream()`, so it is a host-subclassed base class, not merely a fixture. |

**The golden is a real gate.** `scripts/check-api-report.mjs` regenerates each entry's rollup from
the built declaration files through api-extractor's programmatic API and diffs it against the
committed `etc/*.api.md`, as a blocking CI step. Every published entry is covered, which is why this
inventory could be read off `etc/` rather than guessed. **It is also the definition of published in
this package**, which section 8 records this document forgetting once.

**Vocabularies are already append-only by construction.** Every one is a string-keyed `as const`
array with its type derived by indexed access: `AI_ERROR_CODES`, `AI_GUARD_REGISTRY`,
`AI_AUDIT_OPS`, `AI_ROUTE_REJECT_REASONS`, `AI_CAPABILITY_IDS`, `AI_DLP_ACTIONS`. Nothing is a
number, so nothing can be renumbered. Adding is additive and only renaming breaks.

**Versioned envelopes already refuse an unknown version, in two layers.** `AI_CONTRACT_VERSION = 2`
checked through core's `assertContractCompat`, and seven config-seam versions read by
`assertAiConfig` at boot where a version newer than the satellite aborts the boot. The asymmetry
matters and is easy to miss: an **old** provider only warns. That is why `AIProviderRegistry.assertShape`
exists and why `check-extension-contracts.mjs` requires a shape gate for any surface past v1.

**The strongest prior art in the package is the audit row's `fieldsVersion`.** It is required at
construction on purpose, so a row built without a deliberate version is a compile error; the version
list is append-only; and the canonical field sets are a `Record` keyed by the version union, chosen
table-driven from the first bump rather than the third, so a version added without its serialization
is a compile error rather than a row verifying under a field set it was never written with. **Model
every new envelope in this bundle on that, not on a fresh design.**

## 2. The gap

Three things, and only the third is a version question.

### 2a. The golden records warnings instead of refusing them

`packages/ai/etc/ai.api.md` carries **15 `ae-forgotten-export` warnings**: symbols reachable from
`AiConfig` but not importable. Among them are two host-implemented seams, `ResidencyResolver` and
`RedactOutput`, and the anomaly summary a host's own callback receives.

Because `check-api-report.mjs` diffs the committed report, a warning already sitting inside it is
permanently green. `index.ts`'s own docblocks say in three separate places that the golden caught
exactly this class before, for `AICostConfig`, `ModelPrice` and `AiSemanticCacheConfig`. It recurred
anyway, because catching it once and recording the result is not a mechanism.

### 2b. A published contract number has already drifted

`docs/reference/contract-versions.md:71` publishes `AI_CONTRACT_VERSION` as `1`.
`packages/ai/src/sdk/contract_version.ts:26` is `2`, and the same page documents the v2 tool-calling
bump at length. `check-extension-contracts.mjs` does gate the AI surface and even requires its shape
gate, but it asserts only that the constant is **named** in the extensibility guide. It never
compares the **value** against the reference table. The page's own text says the exported constant is
authoritative and to read it in code rather than hardcoding an integer, which is advice the page then
fails to follow.

This is the whole mechanism question in miniature, and it is the reason to distrust any promise in
this bundle that has no scan behind it.

### 2c. Where the clusters actually press on types

Seven of the sixteen clusters imply a contract question. Six of them resolve additively. The
findings, in order of how much they looked like a break:

## 3. `StreamFragment` does not need to break

The fact that decides it was established rather than assumed: **no host seam ever receives a
fragment.** Control grep proved the search works (`preparer?: ImagePreparer` in `define_config.ts`
returns one hit) while `StreamFragment` in the same file returns zero, and every reader of `.data`
lives in `src/gateway/` or `src/providers/`. Hosts **produce** fragments. Every bound, inspector and
meter is ours.

That asymmetry is what lets the additive form carry the guarantee rather than merely permit it:

1. Add an exported total accessor, `fragmentPayload(f)`, returning the measured text and whether it
   is truncatable. `data` is truncatable. `toolCall.arguments` is **not**, because clipping
   accumulated JSON yields invalid JSON, so the honest bounded action there is to refuse. That is
   itself the more-correct additive the house rule predicts.
2. Route the output gate, the one-shot collector, the tool loop, the fragment pipeline, the SSE
   writer and both controllers through it.
3. Add a scan in the exact genre of `check-ai-invariant-14.mjs`, which already makes an object
   literal setting `parts` outside one module a red build. It makes a bare `.data` read outside the
   accessor module a red build, **and** structurally asserts that every payload-bearing field
   declared on the `StreamFragment` interface appears in the accessor's switch, so the day a v4
   field is added the build reddens instead of the meter going quiet.

Zero published-type movement, no contract-version bump, no host-provider edit, and fifteen defects
including a critical close together.

**Two things must not be absorbed into that decision.** The wire OOM half is upstream of any fragment
existing: the frame buffer grows uncapped, both adapters append uncapped, and the body is read with
no ceiling. Those need bounds in the wire parsers whatever the contract does, and landing the
collector fix first would only make the obvious regression spec pass over four unfixed defects. And
the abort-vocabulary cluster's root is upstream of all three vocabularies: the shipped
`raceDeadline()` rejects with a bare `Error`, so "the deadline fired" and "the seam threw" are
already indistinguishable before any union is consulted. Fix the carrier first, then the vocabulary.
The repair that gives that root a name does not resignature `raceDeadline`, it retires it, so section
4 states the ordering under the surviving name.

### The residual, stated honestly

One bad state stays representable under the accessor: a fragment whose payload field disagrees with
its `event`. The accessor can fail closed on it and emit a registered guard, which satisfies the
house rule's "a type that makes the bad state unrepresentable, **or** a registered guard".
Detectable-and-refused is weaker than unrepresentable and this document will not pretend otherwise.

Turning `StreamFragment` into a discriminated union closed inside the package would buy three precise
things: `tokens: 0` on a tool call becomes a type fact instead of a docblock promise; a fragment kind
added later is a compile error in every in-package switch **by construction**, where the accessor plus
scan achieves that only for as long as the scan keeps working; and the accessor loses its default arm.

It would cost every host provider's yields, the HTTP provider's parse signature, every
`MockAIProvider` subclass (the demo app is standing proof hosts subclass it), a contract-version bump
to 3, and a mandatory new `assertShape` arm rejecting a v2 provider at registration rather than
mid-stream.

**So it is breaking-preferable, not breaking-required, and the real argument is price.** `0.1.0`,
experimental, unpublished, both host implementations of the contract inside this repo. The bill will
never be lower than it is this week. **Recommendation: take the accessor now and record the
discriminated union as a decision the user owns**, in section 6.

## 4. The one break worth taking

`StructuredOutputRejection` and `AIProbeReason` are **the only two published refusal unions with no
`(string & {})` tail.** Nine others already carry it. The package knows why and says so: the content
part kind's docblock reads "inside, a dropped part is a bug; outside, a required rewrite is a broken
promise", so the package's own switches run the closed union and fail the build while hosts get the
open one and reach a default branch.

The abort cluster needs to add members to exactly these two unions immediately. The additive dodge, a
parallel V2 union, is the fourth copy the house rules forbid.

**Open both outward now.** It breaks a host doing an exhaustive switch exactly once, and buys the
right to add refusal reasons forever without another break. This is a package minor
(`0.1.0` to `0.2.0`). `AI_CONTRACT_VERSION` stays at 2, because the provider contract does not move.

**And the ordering that matters, under its corrected name.** This document first wrote the trigger as
`raceDeadline()` returning a discriminated outcome. It does not: `06-extraction.md`'s X2, which is
D3-I2 in the analysis, has `gateway/host_deadline.ts` **stop exporting** `raceDeadline` and
`composeDeadlineSignal` and export `runHostCallback` instead, whose `HostCallOutcome` carries `ok` or
one cause from the closed set `'caller_aborted' | 'seam_deadline' | 'seam_threw'`, and X2's own guard
asserts the two old names are no longer exported. So the discriminated outcome that must land before
any refusal-union member is `runHostCallback`'s. The substance of the ordering is unchanged and holds
for the reason it always held: until a caller abort, a seam deadline and a seam throw are three
distinguishable causes, a union member added earlier is a name nothing can produce. Section 8 records
how the old name came to be here, and `10-compliance-erasure.md` section 5 carries a correction of the
same shape.

## 5. What the version number cannot reach

Three surfaces no api-extractor diff will ever see. Each needs its own announcement path.

**Migrations.** `stubs/migrations` and the per-tenant migrations are public, not in the `exports`
map, and **already copied and extended by a real host**: `apps/rental` carries three backoffice
migrations derived from them. The audit checksum is **positional**, keyed by an append-only field
version, so field order is load-bearing across rows written years earlier. The `migrationAliases`
mechanism already in `package.json` is the existing precedent for renaming without orphaning; extend
it rather than renaming a migration.

**Conformance strictness.** The `/testing` checkers are executable contracts whose **types never move
while their verdicts are public behaviour**. Two of the clusters make them stricter, so a host seam
that passes conformance today can start failing with no type change and no golden diff. This is a
distinct kind of breaking change and it must be announced and dated as one. The rule worth writing
down: **a conformance checker that does not import the production gate is not a contract, it is a
second opinion.** Only the model-catalog checker does it right today.

**Deep imports past the exports map.** `benchmarks/src/load/internal.ts` re-exports
`estimateWorstCaseMicros` and `createOutputWindow` by relative path into `build/src/gateway/`, with a
comment noting the exports map blocks subpath imports of the package name. Those are precisely the
modules the cost cluster rewrites and the module map moves. `check-bench-paths` validates `new URL()`
resolution, not static imports, so this breaks silently. Either add them to the exports map
deliberately or extend the scan.

## 6. Durability: what keeps this surface stable for five to ten years

1. **Promote the golden from record to gate.** Make `ae-forgotten-export` a red build. Fifteen lines
   of `export type` fixes today's instances; the mechanism is what stops the sixteenth. This is the
   single cheapest durability change in this bundle.
2. **Named option objects in every public signature.** Already right for the routes entry, and
   `check-routes-options-naming` keeps it so. One violation to fix while breaking is cheap:
   `readOnlyTool(name, description, inputSchema, handler)` is four positional parameters
   (`etc/ai.tools.api.md:74`) on the documented minimal tool path, so a fifth option can never be
   added without a breaking signature or an overload thicket. **The rule's scope is the exported
   surface of the seven entries and nothing else**, which is the correction section 8 records: this
   document also listed `raceDeadline(work, signal, label)` here, and `raceDeadline` appears in none
   of the seven goldens.
3. **Unions open outward, closed inward, as a scanned rule.** Add a scan asserting every exported
   `*RejectReason` / `*Rejection` / `*Reason` carries the string tail while the internal switch runs
   the closed union. The best existing form is a type derived by indexed access from a published
   const array, so the vocabulary is both readable and closed inward.
4. **Every version bump ships three things**, not one: the integer, an `assertShape` or
   `assertAiConfig` arm that **refuses** rather than warns, and a conformance checker that imports the
   production admission gate. The image and paginator clusters are what happens when the third is a
   second opinion instead of the real gate.
5. **Assert the documented contract table against the exported constants**, or generate it. Section
   2b is standing proof it is needed.
6. **Append-only identifiers, asserted.** Two of the vocabularies are **persisted**: guard ids reach
   isthmus events, and audit ops reach a database column the writer's own comment notes has no check
   constraint. A rename silently orphans historical rows. Add a scan asserting these arrays are
   append-only against the previous commit, the same way the golden is diffed.
7. **Deprecation with a date, which this repo does not have.** There is no `@deprecated` tag anywhere
   in the seven goldens and no removal calendar; `stability.md` answers the question with a version
   label, which stops working the moment the package reaches `1.0.0`. Adopt TSDoc `@deprecated since
   X, removed no earlier than <date>` so api-extractor carries the tag into the golden, keep the old
   export forwarding for at least two minors, and pair it with a scan that fails when a dated removal
   passes unactioned. Otherwise the date is an intention too.

## 7. Acceptance

- `check-api-report.mjs` fails on any `ae-forgotten-export`, and `etc/ai.api.md` has zero.
- A scan asserts every exported refusal union carries the open tail; the two that do not, do.
- A scan asserts the documented contract-version value equals the exported constant.
- A scan asserts the persisted vocabularies are append-only against the previous commit.
- The `StreamFragment` accessor scan reddens on a bare `.data` read outside the accessor module, and
  on a payload-bearing interface field missing from the accessor's switch. Both proven by mutants.
- `readOnlyTool` takes an option object. It is the only signature on this list, and section 8 says
  why `raceDeadline` left it.

## 8. What the adversarial review changed

One correction, and it is a cross-rail collision of the same class as the four `19-execution.md`
section 3 reconciled. It is not among those four, which is the point worth recording: a reconciliation
that names its collisions is still a reading, and this one it did not see.

**A package-internal function was carried here as a public signature.** The first draft listed two
violations of the named-option-object rule, `readOnlyTool` and `raceDeadline`, and turned both into an
acceptance criterion, "`readOnlyTool` and `raceDeadline` take option objects". `raceDeadline` is not
published. It has **zero hits across all seven api goldens** in `packages/ai/etc/`, and so does
`composeDeadlineSignal`; neither is exported from `src/index.ts`; and all nine of `raceDeadline`'s call
sites live inside `packages/ai/src/`, six in `src/gateway/` and three in `src/services/`. `readOnlyTool`
by contrast sits at `etc/ai.tools.api.md:74` with exactly the four positional parameters this document
describes, so half of the item was right and half of it was about a function no host can call.

Two consequences, and the second is the sharper one. `06-extraction.md`'s X2 is **correct** to call
retiring `raceDeadline` additive at the published surface, so this rail's count of one deliberate break
stands. And the acceptance criterion this document held was an `npm run check` assertion about the
ergonomics of a function whose sibling rail's guard asserts is no longer exported, with both checks
sitting in the same run: one of them had to fail on the day the other passed.

The mistake is worth naming precisely, because it is the bundle's own subject. A durability rule about
**published** signatures was applied by reading a function's shape rather than by reading the goldens,
which are the definition of published in this package and the one artifact section 1 was otherwise
built from entirely. Section 6 item 2 now writes that scope down, and `raceDeadline`'s repair belongs
to X2's discriminated outcome rather than to this rail's ergonomics.

**The same stale trigger name is still in `19-execution.md` wave 4**, which orders "`raceDeadline`
returns a discriminated outcome first". The ordering there is the one section 4 carries and its
substance is unchanged; the name is corrected here and routed to that document rather than edited from
here.

## 9. Honesty bound

Opening the two refusal unions is a real break for any host with an exhaustive switch over them.
There is no way to make it not one, and the argument is that doing it now costs less than doing it
after publication.

The accessor plus scan is weaker than a discriminated union, in a way that is precise: it holds for
as long as the scan holds, and a scan is source text matching. The union would hold by construction.
This document recommends the accessor on price and records the union as the user's decision.

The api-extractor golden is blind to behaviour. Conformance strictness, migration field order and the
benchmark's deep imports all change what a host experiences with no diff in `etc/`. Section 5 gives
each its own gate because the golden cannot be taught to see them.

And the bound section 8 leaves standing: the goldens were read for `raceDeadline`, `composeDeadlineSignal`
and `readOnlyTool` in the repair pass, and for the seven-entry inventory in section 1. Every other
published-or-not claim in this document rests on the first pass's reading rather than on a fresh grep
over `etc/`.

## 10. Open decisions owned by the user

1. **`StreamFragment`: accessor now, or discriminated union now?** Recommended: accessor now, union
   recorded as a follow-up. Take the union in this rebuild if this is the last structural change
   before publication, because the price only rises. Section 3 states both bills exactly.
2. **`0.1.0` to `0.2.0` for the two opened unions**, or hold both changes until a single pre-1.0
   break. Recommended: `0.2.0` now, since the abort cluster needs the members immediately.
3. **Whether conformance-strictness changes get a dated deprecation window** (recommended, one minor)
   or land with the wave, given the package is unpublished and both host implementations are in-repo.
