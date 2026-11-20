# 12 Contracts: sol's own interfaces in front of five libraries and five vocabularies

Core declares five hard runtime dependencies. Every one of the nine satellites declares zero and
resolves everything through peers, with the heavy ones optional. Core does not follow the discipline
it imposes on its satellites, and four of the five leak into its published signatures.

The extraction plan from 16 August is right about all of this, its coupling map is still exact, and
this document adopts its design with one correction and one addition.

The document has a second half, and it arrived later. Five demands in the ledger ask sol for a shape
rather than for a behaviour: the extension seam's type, the admission check for a new extension
surface, the error code vocabulary, the failure posture vocabulary, and a tenant-scoped read that can
skip the in-process layer. They are the same act as the four library contracts, one level up, and CTR-05
to CTR-09 in section 3 carry them. Three of the five close their demand. Two, CTR-05 and CTR-09, lower theirs
from absent to partial and name what is left, one because a type cannot reach a body that captures
another invocation's handle, the other because the mode has no entrant until the wave that lands one.

## 1. What already ships

**Observed**, counting files importing each library in `packages/core/src`:

| Library | Files | Surface used | Transitive tree |
|---|---|---|---|
| `opossum` | **1** | about twelve members of `CircuitBreaker` | none |
| `bentocache` | **1** | `BentoCache`, `bentostore`, three drivers | six packages |
| `@opentelemetry/api` | **2** | `trace`, `context`, `SpanStatusCode`, three types | none |
| `bullmq` | **2**, one of them types only | `Queue` plus three types | **the heaviest**: pins `ioredis`, `msgpackr`, `cron-parser`, `semver` |
| `luxon` | **24**, three types only | `DateTime` | none |

Those are the plan's numbers, re-measured today and unchanged.

What also already ships, and is the reason this is a small wave rather than a large one:

- `circuit_breaker_service.ts:30-36`, `tenant_queue_service.ts:9` and `resilience_service.ts:6`
  **already** use `import('...').then(m => m.default).catch(() => null)` for redis, db and logger. The
  lazy-import idiom is established.
- `CircuitBreakerService` is already half decoupled. Its `markers` answer `isOpen()` and `run()`
  without touching opossum, and `#openRejection()` builds the `EOPENBREAKER` error by hand.
- `check-peer-ranges.mjs` **derives** optional-versus-required from the barrel rather than from a
  list, and ships `--self-test`. It is the guard this wave extends rather than duplicates.
- `jobs_lazy_import_queue.spec.ts` already pins that the queue is not imported eagerly.

## 2. The gap

Four defects, three of them latent rather than live.

**A second copy of `@opentelemetry/api` loses every span in silence.** It is a singleton-registry
package: the `TracerProvider` an application registers lives in a global bound to *that* copy. With a
second copy, `trace.getTracer()` returns the no-op tracer and all of core's instrumentation
disappears with no error, taking with it the spans `packages/ai` hangs off them. `@boringnode/queue`
declares it a peer for exactly this reason. Fails open, silently, and no current test would notice.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 10): the paragraph above
describes core and stays true of core. For sol the hazard is a non-event rather than a wrapped one,
because CTR-02's tracer publishes on `node:diagnostics_channel`, a Node built-in, and no file in sol
imports `@opentelemetry/api`. A package that holds no copy of a singleton registry cannot hold the
second copy. The bridge from sol's channels to an OpenTelemetry exporter is the host's: the
framework's own packages already publish through the same channels (**Observed**, `@adonisjs/http-server@9.0.2`,
`@adonisjs/events@10.2.0` and `@adonisjs/health@3.1.0` each ship a `tracing_channels.d.ts` importing
`node:diagnostics_channel`), and `@adonisjs/otel` is announced to consume them, which it does not yet
do, since its own announcement says it "relies on the OpenTelemetry SDK's monkey-patching behavior"
today and "will shift" to the channels. Section 5's first item says what that means for the red spec.

**A second copy of `luxon` breaks `instanceof`.** `@adonisjs/lucid@22.4.2` declares `luxon` a
mandatory peer, and core requires lucid as a non-optional peer, so every application already has one.
Declaring it again in `dependencies` with a looser range permits a second, and `instanceof DateTime`
then fails between them.

**`bullmq` is a packaging contradiction.** `@adonisjs/queue` is an optional peer while `bullmq` is a
hard dependency, and `@adonisjs/queue@0.6.1` does not use bullmq at all. A host that dispatches no
jobs installs the whole engine with a pinned `ioredis` that can duplicate the one
`@adonisjs/redis` brings.

**The leak is invisible to the gate.** `getCache`, `cacheFor` and `buildCacheStack` live in
`services/index.ts` and return an inferred `BentoCache<...>`. `/services` has no api-extractor config,
so the type leaves through the public surface and no golden sees it. This is `03-abi.md`'s wave 0 and
it is why that wave comes first: without it, this wave's fix is unverifiable.

## 3. The invariants

**CTR-01. Sol declares no runtime dependencies.**

*Statement.* `"dependencies": {}`. The five move to `peerDependencies`, four marked optional, `luxon`
required. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 10), written into
this field on 2026-09-15 because the Mechanism below carried the correction and the Statement did
not: four move, three marked optional and `luxon` required, and `@opentelemetry/api` moves to
nothing, per CTR-02.

*Altitude.* Replaces four separate decisions about whether a given library is core's business.

*Mechanism.* A spec asserting the `dependencies` object is empty, plus `check-peer-ranges.mjs`
extended to the four optional peers, reusing its existing barrel-derived optional-versus-required
logic rather than adding a list. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`,
finding 10): "four optional peers" was written when the tracer had a library under it. It no longer
does. CTR-02's tracer publishes on `node:diagnostics_channel`, so `@opentelemetry/api` is neither a
dependency nor a peer of sol and this invariant is trivially true for tracing; the optional peers are
the three that remain, `opossum`, `bentocache` and the queue's. The scan gains one rule in the same
extension: a specifier imported anywhere under sol's source that is not a Node built-in, not a
relative path and not a declared peer is a violation, so an import of `@opentelemetry/api` with no
declaration is red before any golden is regenerated. Added 2026-09-15 for CTR-02's mutant: the literal
specifier `@opentelemetry/api` anywhere under sol's source is a violation whether or not it is
declared, because a declaration would otherwise satisfy the rule above, and the scan's `--self-test`
plants both.

*Why the pattern becomes inexpressible.* Adding a runtime dependency fails a spec, and the spec reads
`package.json` rather than a list of forbidden names, so a library nobody thought of is covered.

*Fail posture.* CI failure.

*Mutant.* Add any dependency: red. And the guard itself gets a mutant, because a previous session's
guard of this shape only passed its own control test on the second attempt. Added by the audit of
2026-09-14 (finding 10): import `trace` from `@opentelemetry/api` in any file under sol's source
without declaring it: the undeclared-specifier rule goes red, and the bare-boot test in section 6
runs with no OpenTelemetry package installed at all and must still boot.

*Guard.* The `dependencies` spec, and `check-peer-ranges.mjs` with the undeclared-specifier rule,
both `--self-test`ed by planting the mutant above. Neither exists in this repository today; wave 6
writes them.

*Anchors.*
- `scan` `scripts/check-peer-ranges.mjs` must contain `undeclared specifier`
- `spec` `packages/sol/tests/@architecture/boundaries/no_runtime_dependencies.spec.ts` must contain `dependencies`

*Additive or breaking.* Breaking for a host that relied on transitive resolution. Nothing is
published, so the blast radius is this repo.

**CTR-02. Each library sits behind a sol interface with zero third-party imports.**

*Statement.* `contracts/<x>.ts` declares the interface and imports nothing.
`adapters/<x>_<lib>.ts` is the only file importing the library, behind a lazy `import()` with a
`.catch(() => null)`. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 10):
for the tracer there is no library. `contracts/tracer.ts` declares `TenantTracer` as before, and
`adapters/tracer_diagnostics_channel.ts` is the one file that publishes, through
`diagnostics_channel.tracingChannel(name)` from `node:diagnostics_channel`, a Node built-in that cannot
be absent and needs no lazy import. Sol imports `@opentelemetry/api` nowhere. Decided 2026-09-15 under
the audit roadmap's step 0b, by the orchestrator under the user's delegation, taking finding 10's
recommendation and reversible; the alternative kept visible is the wrapped library the two sentences
before the correction describe. The channel names are a
closed array, `SOL_TRACE_CHANNELS`, seeded from the three spans the old core mints that stay in sol
(**Observed**: five `withSpan` sites in `packages/core/src`, `tenancy.http.resolve`, `tenancy.run`,
the extension invoker, and two in `quota_service.ts` that leave with the quota engine), and a
subscriber that wants to be total over them writes a `Record` over the array. The bridge from those
channels to an exporter is the host's: the framework's own packages publish the same way, and
`@adonisjs/otel` is announced to consume the channels and does not yet, so what sol promises is the
publication and not the export. Two facts are stated so nobody has to rediscover them: on Node 24,
sol's floor, `node:diagnostics_channel` is stable and `TracingChannel` carries the label "1 - Experimental"
(**Fetched**, the v24 documentation page; the label became stable in v26.8.0), and the framework's
`@adonisjs/http-server@9.0.2`, `@adonisjs/events@10.2.0` and `@adonisjs/health@3.1.0` already publish
through it on that floor, so sol is not the first adopter on the version it requires. The old
surface's `setTenant`, `addEvent`, `addEventOnActive` and `addLink` set attributes on an active
OpenTelemetry span that sol no longer holds; whether they become fields of the channel's context
message or are deleted is wave 6's decision against the golden, and the crosswalk row for
`TelemetryService` already marks the rename.

*Altitude.* Replaces per-call-site knowledge of which library is underneath, and it is what makes
CTR-01's optional peers survivable at runtime rather than only at install time.

*Mechanism.* The two-file split, plus ABI-03 from `03-abi.md`: a scan over every golden for identifiers
resolving outside sol's module graph. The allowlist starts with the current five leaks and only
shrinks, and this wave empties it. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`,
finding 10): for the tracer the mechanism is stronger than the split, because there is no adapter
importing a third-party library to police. The golden scan's allowlist has no OpenTelemetry entry to
hold, the scan's subject includes the identifier `@opentelemetry/api` itself, and CTR-01's
undeclared-specifier rule catches an import that never reaches a signature. A closed `SOL_TRACE_CHANNELS`
array is the vocabulary a subscriber is total over, and a `Record` keyed on it is how a bridge that
forgets a channel fails to compile rather than silently dropping a trace.

*Why the pattern becomes inexpressible.* A published signature cannot mention a third-party type,
because the golden scan fails. The leak that `bentocache` has today would be caught at the point of
export rather than at the point somebody notices.

*Fail posture.* Per contract, per domain, in section 4. There is no global default.

*Mutant.* Return an `opossum` `CircuitBreaker` from a published method: the scan goes red. Added by
the audit of 2026-09-14 (finding 10): let an OpenTelemetry type reach a published signature of
`/observability`, or import `@opentelemetry/api` in the tracer adapter: the golden scan shows the
identifier and goes red, and the undeclared-specifier rule goes red first. The control the mutant
proves is the sentence the definition of done asks for, that no golden contains an `@opentelemetry/api`
identifier. **Corrected 2026-09-15, by the panel over the audit's step 0b**: the second half of that
mutant, an import inside the adapter's body, never reaches a signature and the golden cannot see it.
What goes red is CTR-01's scan, on the undeclared specifier and, since declaring the package a peer
would satisfy that rule, on the literal specifier itself, the second subject CTR-01 gained the same
day. The control the two halves prove is then two sentences: no golden contains an
`@opentelemetry/api` identifier, and no sol source names the specifier.

*Guard.* ABI-03's golden scan from `03-abi.md`, and the span-reaches-exporter spec of section 5, which
is the one spec that imports the two OpenTelemetry dev dependencies and installs the subscriber that
bridges `SOL_TRACE_CHANNELS` to an exporter. Neither exists in this repository today; wave 6 writes both.

*Anchors.*
- `choke` `packages/sol/src/adapters/tracer_diagnostics_channel.ts` must contain `tracingChannel(`
- `exhaustive` `packages/sol/src/contracts/tracer.ts` must contain `SOL_TRACE_CHANNELS`
- `spec` `packages/sol/tests/@integration/fault_injection/span_reaches_exporter.spec.ts` must contain `@opentelemetry/sdk-trace-base`

*Additive or breaking.* Breaking. `getCircuit` returns a different type, and
`04-crosswalk.md` marks `TelemetryService`, `CircuitBreakerService` and `TenantQueueService` as the
three symbols that move **and** rename, so their consumers change the path, the name and the call
shape in one edit.

*Answers.* `17-background.md`'s BGD-04. The queue's lazy import is conventional today and a spec is all
that holds it. The two-file split makes the adapter the only importer, so after this lands there is
no eager import left to add, and BGD-04's fail posture is this contract's: `TenantQueue` is the one of
the four that fails closed, at the first `dispatch()` rather than at boot.

**CTR-03. `luxon` is a required peer, permanently, and the argument lives beside the declaration.**

*Statement.* `luxon` never becomes optional. The reason is a comment on the declaration so nobody
reopens it.

*Altitude.* Replaces the question "now that most luxon files left, can it be optional?", which will
otherwise be asked once a year.

*Mechanism.* Prose beside the declaration, which is the one place `00-foundation.md`'s discipline
rule 10 permits it, because the claim is about a decision rather than about behaviour. The mechanical
half is that `types/contracts.ts` declares `createdAt: DateTime` and `deletedAt: DateTime | null`, so
the compiler enforces the dependency whatever the manifest says.

*Why it holds.* `TenantModelContract` is the package's central type, consumed at 63 import sites, more
than any other symbol. Its dates are `DateTime` because the host's `Tenant` is a Lucid model and
`@column.dateTime()` returns luxon. Migrating them to native `Date` would diverge from what Lucid
returns, which is a regression rather than a cleanup.

*Correction to the plan.* Its section 1.6 counts six luxon files remaining after the extraction.
**Observed: with audit staying in sol per `02-boundary.md`, seventeen of the twenty-four leave and
seven stay**: `freshness.ts`, `jobs/uninstall_tenant.ts`,
`models/satellites/tenant_audit_log.ts`, `services/doctor/checks/provisioning_stalled_check.ts`,
`testing/builders.ts`, `types/contracts.ts` and `utils/soft_delete.ts`. The extra one is the audit
row, and the verdict is unchanged: five of the seven touch Lucid-typed columns.

*Additive or breaking.* A one-line manifest change.

**CTR-04. A missing optional peer degrades per a declared posture, and the posture is in the matrix.**

*Statement.* Each contract declares what happens when its library is absent, and each declaration is
a row in the policy matrix in `docs/architecture.md`.

*Altitude.* Replaces four independent judgement calls made at four adapter sites.

*Mechanism.* `02-boundary.md`'s BND-03: a `whenAbsent` field on the declaration and
`check-policy-matrix.mjs` failing when a declaration has no matrix row.

*Why the pattern becomes inexpressible.* A library cannot be made optional without someone writing
down what its absence means, in the place the project keeps policy.

*Fail posture.* Per contract, section 4.

*Mutant.* Add a fifth contract with no matrix row.

*Additive or breaking.* Additive.

**CTR-05. The extension seam has one published spelling, and a narrowed seam cannot be filled with sol's invoker.**

*Statement.* Sol publishes `RunExtension` as the only type a host seam declared in sol is written
with, and the body it takes is `(run: ExtensionRun) => Promise<ExtensionResult<T>>`. `ExtensionRun`
carries the deadline's `AbortSignal` and is the only producer of `ExtensionResult<T>`, which the body
must return. Core publishes no seam type at all today: `executeExtension` takes
`fn: (signal: AbortSignal) => Promise<T>` at `services/extensions/execute_extension.ts:70` in the
package sol replaces, and the ledger records four re-declarations across three satellite files, of
which `ai_audit_writer.ts:75` drops the parameter outright. `executeExtension` is assignable to that
narrower field today, so core aborts a signal the destination write was never handed. Under CTR-05 that
assignment stops typechecking, and the site it stops at is the line that fills the field. **Corrected
by step 0c of the audit, compiled on 2026-09-15**: "four re-declarations across three satellite files"
is, on disk at `e861abd`, three hand-written spellings and one import. The spellings are
`gateway/stream_extension.ts:78`, `compliance/policy_engine.ts:54` and `services/ai_audit_writer.ts:75`
under `packages/ai/src`; the fourth site, `gateway/ai_companion_controller.ts:161`, annotates its field
with the `RunExtension` that line `:6` of the same file imports from `stream_extension.ts` rather than
re-declaring it. Two of the three spellings export a type named `RunExtension`, the exact name sol
publishes, so after the move a satellite file importing its local `RunExtension` compiles clean against
the wrong spelling until the scan's first predicate runs, which is why `04-crosswalk.md`'s honesty
bound now lists a row retiring the satellite's own name as one the crosswalk owes, rather than leaving
the scan to notice. The
four fill sites are `runExtension: executeExtension` at `packages/ai/providers/ai_provider.ts:223`,
`:366` and `:533`, which sit under `providers/` and outside `src/`, and at
`packages/ai/src/routes/operations/companion.ts:55`, all **Observed**; the four bindings this block
argues from are the fills, not the spellings.

*Altitude.* Replaces four re-declarations across three files, and the review step that would have to
notice the fifth. It also replaces the per-site habit of remembering to thread a signal, which is the
habit that produced the four. It does not replace a satellite's freedom to declare a field of its own
shape, and the inexpressibility field says so rather than implying otherwise. **Corrected by step 0c
of the audit, compiled on 2026-09-15**, and written into this field the same day: three hand-written
spellings and one import across four files, and the review step that would have to notice the next
one.

*Mechanism.* The catalogue's third construct, a branded type with a private constructor, married to
its fourth, a result object. `ExtensionRun` is minted only by sol's invoker and `ExtensionResult<T>`
only by `run.complete(value)`. The forcing site is not the satellite's declaration and not its body:
it is the assignment where sol's invoker fills the seam field. Read from the ledger's own spelling,
`runExtension?: <T>(fn: () => Promise<T>, opts: {...}) => Promise<T>` filled with `executeExtension`
at `ai_provider.ts:223`, `:366`, `:533` and `routes/operations/companion.ts:55`: after CTR-05 the
invoker's first parameter returns `Promise<ExtensionResult<T>>` and the field's returns `Promise<T>`,
so neither direction of the parameter comparison succeeds and the fill is a type error at all four
bindings. That is the measured defect turned into a compile failure, and it is worth saying where the
failure lands, because it lands in wiring code rather than in the module that declared the narrow
field. In the shape the ledger measured that wiring is the satellite's own provider file, which is
first-party. If a host application ever fills such a field, the error lands in application code that
no workspace typecheck sees, and section 7 records that. **Corrected by step 0c of the audit, compiled
on 2026-09-15** against the real `execute_extension.ts:69-72` and the three satellite spellings, under
TypeScript 5.9.3 and the old workspace's 6.0.3, with 128 real sources in the program and zero errors
from them: the forcing site is spelling-dependent. It is the fill for the ledger's spelling, whose body
returns `Promise<T>`, and for a body parameter that is a proper subtype of `ExtensionRun`, such as
`(run: ExtensionRun & { failOpen: boolean })`, where the fill refuses sol's invoker and the sentence
above about wiring code is true, **Observed** in both. It is not the fill for a field that keeps
`Promise<ExtensionResult<T>>` as its return while dropping the run, `fn: () => Promise<ExtensionResult<T>>`,
or widening it to a supertype, `fn: (run: { signal: AbortSignal }) => Promise<ExtensionResult<T>>`:
both accept the invoker at the fill, **Observed**, and the red moves into the body inside the declaring
module, where `complete` does not exist on the widened parameter and no bare value is an
`ExtensionResult`. The invariant holds under every spelling tried, because no honest body can be
written against a field of either shape; what moves is the line the compiler names, so the compile
failure this block promises lands in wiring code for the shapes the ledger measured and in the
declaring module for the two above.

The sixth construct carries what the compiler cannot reach, and it carries less than an earlier
reading of this block claimed. `check-seam-redeclaration.mjs` runs across the workspace, the scope
`03-abi.md`'s ABI-04 already establishes for `check-abi-demand.mjs`, and it has exactly two predicates,
both decidable from source without knowing what a body does. First, an object type member whose
annotation is a hand-written function type taking a callback in a seam position, rather than a
reference to `RunExtension`; the predicate is structural rather than keyed on a member name, because
a member named `runner` or `withDeadline` is the same defect. Second, a type assertion anywhere
outside sol's own source whose target type is `ExtensionResult`, which is the double cast named
below. Nothing in this block scans for the third residue, and the field after this one says so.

*Why this is honestly weak.* Structural typing means no type sol publishes can stop a satellite
declaring a narrower field, and three spellings survive. First, `fn: () => Promise<any>` in the
annotation accepts sol's invoker in one direction and a body with no run in the other, because `any`
is assignable both ways; `no-explicit-any` covers 24 named files, which `00-foundation.md` section 5
measures, and reading those 24 paths as all belonging to core's `/plugin` surface rather than to any
satellite is this pass's own reading and not section 5's claim. The scan sees this one. Second,
`undefined as unknown as ExtensionResult<T>` inside a body whose member is annotated `RunExtension`:
no rule in the measured config forbids a double cast, and the scan sees it only because the assertion
names `ExtensionResult` in source. **Corrected by step 0c of the audit, compiled on 2026-09-15**: the
double cast is the narrower spelling of this residue and not the residue. A single assertion,
`({ value: 1 }) as ExtensionResult<number>`, compiles too, **Observed**, because an object literal and
the branded type overlap enough for one `as`; the residue is any type assertion whose target is
`ExtensionResult`, single or double, which is what the scan's second predicate already says, and the
mutant field now plants the single cast so the mutant is as wide as the predicate. Third, a body that
keeps the precise annotation, receives its run,
ignores it, and completes with a run captured from an enclosing invocation. It compiles, the
annotation reads `RunExtension`, no assertion appears, and the extension is then cancelled by a
different invocation's signal, which is demand 23's failure sentence verbatim. **Nothing in this
block catches the third residue.** A predicate that could is scope-sensitive rather than textual, of
the shape "inside a body whose parameter is an `ExtensionRun`, `complete` must be called on the
parameter this body received", and it is an AST rule this pass has neither written nor costed.
Claiming the workspace scan covers it, which an earlier revision did, is the fourth form of inert
guard: the mutant that was planted for that claim planted the residue the scan already sees. Demand
23 is routed `partial` on exactly this, and its note names the uncovered residue rather than filing
it under a scan. **Extended by step 0c of the audit, compiled on 2026-09-15**: under section 8's
decision 5 taken as one object, the run carries PLT-01's capability object as well as the deadline, so
a body that completes with a run captured from a trusted plugin's invocation runs under that plugin's
capabilities inside an untrusted plugin's body, **Observed** to compile against a run carrying `caps`;
the third residue then leaks trust as well as cancellation, and neither this block nor
`10-platform.md`'s PLT-01 is a control on it. Section 8's decision 5 records that as the second of its
two measured costs.

*Fail posture.* Compile failure at every site that fills a seam field with sol's invoker, which is
four measured bindings today. CI failure at the scan for the hand-written annotation and for the
double cast, which since step 0c of the audit reads as any assertion whose target is `ExtensionResult`.
No posture at all for the captured run. Nothing changes at runtime: a body that ignores
its signal still runs to its deadline and is still aborted, so this invariant adds no new refusal
path to the request.

*Mutant.* The fixture is the ledger's own spelling plus the line that fills it, because a declaration
on its own names no sol type and cannot be made to fail. Declare
`runExtension?: <T>(fn: () => Promise<T>, opts: { label: string; timeoutMs: number }) => Promise<T>`,
write `runExtension: executeExtension` against it, and the fill does not compile. Null mutant:
declare the field as `RunExtension` and the same fill compiles. Second mutant, on the first scan
predicate, because discipline rule 8 applies to a scan as much as to a guard: annotate a seam member
with a hand-written function type and watch `check-seam-redeclaration.mjs` go red. Third mutant, on
the second predicate: write `undefined as unknown as ExtensionResult<T>` in a satellite body and
watch the scan go red while the compiler stays green. **Corrected by step 0c of the audit, compiled on
2026-09-15**: the third mutant is planted on the single cast, `({ value: 1 }) as ExtensionResult<number>`,
which compiles as well, **Observed**, so the mutant is as wide as the predicate it tests; the double
cast is a second planting of the same mutant and not its definition. There is deliberately no fourth mutant for the
captured run, because there is no control to plant it against, and a mutant that went red there would
be measuring something other than what this block ships.

*Guard.* The compiler at the fill sites, the workspace scan for two of the three residues, and a
corpus mutant naming the scan. The production path that enters this state is the one every plugin
callback already takes: `10-platform.md` section 1 records `executeExtension` as how every plugin
callback is actually invoked, and `authorizer_registry.ts:147` is a live call site, so this is a type
on a path production traverses rather than a control beside it. The four fill sites are equally live:
they are the bindings the ledger's own blast-radius column counts. **Corrected by the audit of
2026-09-14** (`AUDIT-2026-09-14.md`, finding 28): the sentence about every plugin callback rests on a
claim `10-platform.md` section 1 has withdrawn, and this field no longer leans on it. Reachability
here rests on the four fill sites and on the authorizer call site, each a binding a ledger row
counts, and on nothing wider. The ledger's F26 and F81 record two callback families, lifecycle hooks
through `HookRegistry.run` and plugin request macros, that reach no invoker at all in the package
sol replaces, so a seam type on the invoker does not reach them until wave 5 routes them through it.
Until that wave CTR-05 is reachable exactly where the fills are, and it is not a control on hooks or
macros; saying so is what keeps this a type on a path production traverses rather than a claim about
one. **Corrected by step 0c of the audit, compiled on 2026-09-15**, the measured shape behind that
withdrawal: `executeExtension` has exactly two call sites in `packages/core/src`,
`authorizer_registry.ts:147`, the one section of `PluginSpec`'s seven that traverses the invoker, and
`audit_log_service.ts:87`, which runs the host's audit destinations and is no plugin seam. Middleware
is adapted bare at `extensions/router.ts:72-74`, a request macro's `spec.resolve` runs raw at
`extensions/request.ts:442` with the memo written after the await at `:443`, a lifecycle hook runs raw
at `hook_registry.ts:123` behind 25 `hooks.run(` call sites, and a data-change subscriber runs at
`plugin_data_change.ts:74` inside `runInScope` with no deadline and no signal, all **Observed** at
`e861abd`. The type therefore sits on one live plugin seam and one live host seam plus the four fills,
and the reachability claim is exactly that wide.

*Additive or breaking.* Breaking, for every extension body signature and for every site that fills a
seam field. It breaks the adjacent surface to the one `10-platform.md`'s PLT-01 breaks when it threads a
capability object, and section 5 argues when the two should land together and on what that depends,
because at `authorizer_registry.ts:147` PLT-01's callback and CTR-05's body are two different functions. PLT-01's
honesty bound names threading through `executeExtension` as read and not compiled, and CTR-05 inherits
that uncertainty rather than resolving it. **Corrected by step 0c of the audit, compiled on 2026-09-15**:
the uncertainty is resolved and the two are not one break by the machinery. The capability threads
through `executeExtension` with its published signature unchanged, **Observed** by compiling a
capability minted inside the closure the invoker already takes against `execute_extension.ts:69-72`
unmodified. PLT-01 and CTR-05 meet in one statement at `authorizer_registry.ts:147` on two different
tokens, the third argument of `entry.authorize` and the body `executeExtension` receives, and on two
different `package.json` exports subpaths of the package sol replaces, `./plugin` at `package.json:56`
re-exporting `TenantAuthorizer` through `sdk/plugin.ts:83-87` and `./services` at `:46` exporting
`executeExtension` through `services/index.ts:78`, so the crosswalk carries one row for each. They
become one break only if section 8's decision 5 is taken as one object, and section 5 says what
follows for the order in which they land.

**CTR-06. The admission check for a new extension surface is published, and it is the one sol's own registries run.**

*Statement.* `/sdk` publishes `defineExtensionRegistry`, which returns a registry whose registration
path performs the three checks core keeps `protected` at `services/extension_registry.ts:85` in the
package sol replaces: name collision, `typeof` of the entry, and contract version. A registration
yields a branded `RegisteredExtension`, and sol's own registries are built by that factory and by
nothing else. Today `assertRegistrable` appears in no barrel and no golden, so a satellite authoring
the extension surface the standard asks it to author cannot name the check its first-party siblings
share. Making it nameable is the whole of demand 47, and this block closes the demand on that and
claims no more.

*Altitude.* Makes the check available, which is what demand 47 asks for, and forces its use inside
sol, where sol is both the author and the reader. Where sol is not the reader, which is the case the
demand actually names, it replaces nothing by construction and the next field says so. It also
replaces `protected` as the boundary, which is the weaker half of today's shape: a subclass can
override `register` and never call the check, and nothing observes that. Whether any of the nine
already does was not measured here.

*Mechanism.* The catalogue's sixth construct, a single choke every path traverses plus a source scan,
with the third for the brand. Inside sol the factory is the only producer of `RegisteredExtension`
and sol's internal consumers accept only that type, so a future sol registry cannot be hand-rolled
past the admission check without the consumer failing to typecheck. `check-extension-registries.mjs`
runs across the workspace, per ABI-04's precedent. Its predicate is not "a class with a `register`
method", which an earlier revision proposed and which is unusable: every AdonisJS service provider in
the tree declares `register`, and `00-foundation.md` section 3 names three of them by anchor, so that
predicate is red from birth against unrelated code and would be switched off or exempted within a
week, which is the outcome `21-demand-coverage.md` records for exactly that shape. The predicate is
narrower and structural: an exported class that keeps an own map keyed by a registration name and
exposes a method writing into it, and that does not obtain its entries from the factory. Its
false-positive class is declared in its own header rather than discovered later, in the way
`03-abi.md`'s ABI-04 declares its own: a cache or an index keyed by name that is not an extension surface
looks the same from outside, and the escape is a one-line declaration in the file that says which it
is, reviewable in a diff.

*Why this is honestly weak.* Two halves, and only one of them forces anything, and it forces it
inside sol rather than at the satellite. There is no position in sol's ABI where a satellite hands
sol a registry: `10-platform.md` section 1 records `definePlugin`'s builder surface as `authorizer`,
`middleware`, `requestMacro`, `permission`, `defineCapability` and `schedule`, and
`CapabilityRegistry` as `provide` and `consume`. A satellite registers entries into registries sol
owns; it never supplies the registry. An earlier revision of this block wrote that a satellite cannot
hand sol a registry without going through the factory, which is true only because that state has no
constructor anywhere in the design, and a claim true for want of a caller is the eleventh form of
inert guard stated as a feature. What the brand really forces is sol's own future registry authors,
and even there `handRolled as unknown as RegisteredExtension` fills a branded consumer, because no
rule in the measured lint config forbids a double cast, the same hole CTR-05 records against the same
construct. For a surface the satellite owns and sol never reads, which is Conto's anchor-sink
registry, what remains is availability plus the workspace scan, which is what demand 47 asked for and
is why the demand is routed `closed` on reachability rather than on enforcement. The scan is inert
against a consumer that is not a workspace sibling, which is the greenfield question section 7 names
for all five of this document's new scans.

*Fail posture.* Fail-closed at registration, which is boot time. A colliding or mistyped entry is
refused rather than registered unchecked, which is what the base class already does and what this
invariant preserves while making it reachable.

*Mutant.* Register two entries under one name through a satellite registry built by the factory:
refused. Then the mutant that matters for reachability, stated as a production observation rather
than a spec one: delete the admission call inside the factory and watch sol's resolver registry
refuse nothing at boot, where `00-foundation.md` section 3 records the resolver chain as seeded into
a registry at boot and therefore names a path production actually takes. The count of registries
whose specs would go red is not the measure here and is deliberately not quoted, because
`02-boundary.md` section 4 records that core's `CapabilityRegistry` is designed, guarded, versioned
and has zero first-party providers: its specs would go red under this mutant with no production path
behind them, which is the eleventh way a guard goes inert wearing a green spec.

*Guard.* The factory's own specs, the workspace scan with its declared false-positive class, and a
corpus mutant naming the scan. `03-abi.md`'s ABI-04 is not the reachability guard here and this block
does not claim it: ABI-04 fails only when a published symbol has no importer **and** no `@publishedFor`
tag, and "a documented extension point" is one of its three accepted reasons, so a factory published
for satellites would satisfy ABI-04 with a tag and no importer indefinitely. What keeps this from
becoming a published copy nobody enters is that sol's own registries are its first consumers on the
day it lands, which is a fact about the landing commit rather than a promise about a gate.

*Additive or breaking.* Breaking for the first-party registries, which stop extending a base class
and start calling a factory, and additive to the published surface. The ledger counts nine subclasses
in the monorepo sol replaces and none of them exists in this tree. Two of the nine leave with their
satellites under `02-boundary.md` section 5, feature flags' `evaluation_strategy_registry` and
`webhook_transformer_registry`, so sol writes seven of them fresh and those two become consumers of
the published factory rather than migrations of it. Nothing here is published today, so no host
breaks.

**CTR-07. Every failure sol raises carries a code from one closed array, and what the code means is a total table over that array.**

*Statement.* `SOL_ERROR_CODES` is an `as const` array in a module that imports nothing, `SolErrorCode`
is its element type, and `ERROR_PERMANENCE` is a second `as const` array in the same module, so the
module's transitive import graph stays empty. `SOL_ERROR_META` is a `Record` over the codes giving
each code exactly one thing, its permanence, typed from `ERROR_PERMANENCE`. `17-background.md`'s BGD-02
imports that array rather than declaring its own, which is what makes the derivation in the mechanism
one-directional and what keeps the acceptance spec about an empty import graph true. Today the
strings live as `static readonly code` on the classes, `'E_TENANT_QUOTA_EXCEEDED'` at
`exceptions/quota_exceeded_exception.ts:14` and `'E_DEPENDENCY_UNAVAILABLE'` at
`exceptions/dependency_unavailable_exception.ts:30` in the package sol replaces, reachable only by
importing the class as a value, so `packages/ai` retypes the literals at
`gateway/stream_extension.ts:969-970`. Six classes mean "temporarily unavailable" and they share no
base class. The table carries no HTTP status column and no separate retry hint, because a column no
named invariant reads is the R4 shape this bundle exists to prevent and the ledger's observation that
two of the six carry a retry hint is a fact about core rather than a demand on sol.

*Altitude.* Replaces one measured retyping, the two literals at `stream_extension.ts:969-970`, plus
Conto's seven surfaces, which the ledger names as the next consumer and therefore as prospective
rather than counted. Summing the two into one number, which an earlier revision did, adds an observed
figure to a projected one. It also replaces the ad hoc "temporarily unavailable" family with one
field on one table. It is the spelling `DEMAND-COVERAGE.md` says demand 9 has nowhere to put: the
metering exception's code has no home while codes live on classes. Demand 9 stays `partial`, because
naming the vocabulary is not the same as naming the exception type, and this block does not claim
otherwise.

*Mechanism.* The catalogue's first construct,
`Record<(typeof SOL_ERROR_CODES)[number], ErrorMeta>`, so a new code is a compile error until
somebody writes down whether it is permanent. A class declares `static readonly code: SolErrorCode`,
which makes a code outside the array a type error at the class. The seventh construct is what stops
this becoming a second vocabulary beside BGD-02's: a job refusal's permanence is **derived** from
`SOL_ERROR_META[code].permanence` rather than set beside the code, so the refusal has no independent
setter and the pair cannot be configured inconsistent. That derivation is an edit to
`17-background.md`'s BGD-02, and it is not a promise about a later wave: part 3 of this pack quotes BGD-02's
statement and mechanism and gives the replacement text, so the derivation lands in the same change as
the table. Without it this block would ship two vocabularies over one axis, which is the defect demand
24's own ledger note predicts and which CTR-08, the next block, exists to close on the other axis.

*Why the pattern becomes inexpressible.* A satellite cannot learn a code by copying a literal that
has no importable source, because the array is importable without the class and carries no module
graph behind it, so demand 6's objection to importing the class does not apply to it. A new failure
kind cannot ship undecided about permanence, because the `Record` does not compile until it has an
entry. A refusal cannot disagree with its code about permanence, because after part 3's edit it does
not carry an independent field to disagree with. What stays expressible is a satellite typing the
literal anyway, which no type can prevent, and that is what the scan counts.

*Fail posture.* Compile failure on a missing entry. No runtime posture changes here: a consumer that
meets an unrecognised code keeps whatever default it has today, for the reason `17-background.md`'s
BGD-02 gives when it refuses to smuggle a new default for unknown errors into a different invariant.

*Mutant.* Add a member to `SOL_ERROR_CODES` with no `SOL_ERROR_META` entry: compile error. Change a
class's `code` to a string the array does not contain: type error at the class. Set a refusal's
permanence to something other than its code's: not expressible after part 3's edit, because the
constructor takes a code and derives the field, and a mutant that adds the setter back is the one
that shows the derivation is doing work. Null mutant: add the code and its meta together and the
build stays green.

*Guard.* The `Record`, plus `check-error-codes.mjs`, run across the workspace, which counts string
literals matching the code shape that are not imports from the array. That scan is honestly weak on
its own, in the way `06-isolation.md`'s ISO-03 is weak: it is a ratchet on a count rather than a boundary,
and it fails on an unrecorded increase rather than on the defect itself. On reachability: the array
itself is entered by every refusal path, because the exception classes it constrains have measured
importers in `CROSSWALK.md` rows 115 to 120, and the permanence column's named production reader is
BGD-02's worker retry decision, which part 3's edit points at this table. If that edit is dropped, the
column has no reader and the fallback in section 8's decision 7 applies, which is to ship the array
alone.

*Additive or breaking.* Breaking for the exception classes, whose `code` becomes constrained rather
than free, and for the AI package's retyped literals at `stream_extension.ts:969-970`, which become
imports. Additive for the array and the table themselves.

**CTR-08. There is one closed array of failure postures, every totality keys on the array, and every posture decision is a closed switch.**

*Statement.* `FAILURE_POLICIES` ships as an `as const` array of three members, `'fail-closed'`,
`'fail-open'` and `'fail-open-announced'`, and `FailurePolicy` is declared as its element type and
stays closed. Three members from day one, because `02-boundary.md`'s BND-03 already declares `whenAbsent`
with those three and this document's own section 4 uses the third for `TenantCache`, while
`types/config.ts:341` in the package sol replaces publishes a two member union, verified closed and
re-exported from `/services`: that mismatch is the two vocabularies over one axis this invariant
exists to end. One array serves both, `whenAbsent` is typed from it, config validation derives its
accepted set from it, every consumer that builds a total map keys on the array, and every consumer
that branches on the value uses a closed `switch` with `assertNever`. Section 4's matrix carries a
posture cell that is a member of the array spelled verbatim, with the prose in the Why column, which
is edit 2.3. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 7): keying the
maps on the array stays the habit, because it says where the vocabulary lives, and it is not what keeps
them total, since the compiler keeps `Record` total over the closed type and over a `(string & {})`
opening alike; the one spelling this block refuses, in source and by scan, is the bare `| string`
opening of the vocabulary, which collapses the maps and the switch together.

*Altitude.* Replaces the per consumer decision about how to spell a posture, and it replaces the
divergence before it costs anything. The ledger records two satellites building total `Record`s over
`FailurePolicy` and `CROSSWALK.md` measures five import sites in `ai` alone; the two numbers measure
different things and neither was re-derived here. It also replaces the branch this pass did re-read:
`services/resilience_service.ts` in the package sol replaces decides the whole posture with
`if (opts.policy === 'fail-open')` and throws in the else arm, and `CROSSWALK.md:141` lands
`ResilienceService` in `/observability` with an importer in `ai`. The ledger also records that
widening the union today moves nothing any gate would notice, because `/services` has no golden.

*Mechanism.* `00-foundation.md`'s discipline rule 12, applied to the guard and not only to the
contract, plus the catalogue's second construct where the value is branched on rather than mapped.
The first construct gives the totality, `Record<(typeof FAILURE_POLICIES)[number], V>`. The second
gives the decision: the resilience carrier's posture branch becomes a closed `switch` over the code's
posture with `assertNever` in the default arm, so a third member is a compile error at the decision
rather than a silent fall into the throwing arm. The seventh gives the boot half: config validation
computes its accepted set from the array instead of comparing against two literals, so a value the
array does not contain cannot be configured, and a member added to the array is accepted with no
second edit **to the validator**, which is the only place that sentence is true; the maps and the
switch each cost an edit, and the mutant field is where that cost is stated. `check-policy-matrix.mjs`
gains one narrow rule, that a matrix row's posture cell is a member of the array, which is all a
derivation over that column can honestly buy and which is only checkable because edit 2.3 rewrites
the four cells into bare members first. The sixth construct is `check-closed-record-keys.mjs`, run
across the workspace, which fails on any `Record<FailurePolicy, ...>` and names the array to key on
instead, and carries a second clause forbidding an equality test against a posture literal outside a
`switch`, which is the shape `resilience_service.ts` uses today. **Corrected by the audit of
2026-09-14** (`AUDIT-2026-09-14.md`, finding 7), which compiled the hazard the first clause guarded and
found the compiler does not produce it: `Record` over a union opened with `(string & {})` still requires
every literal member, so `Record<FailurePolicy, V>` stays total under the only open spelling this
platform uses, and the clause was, in this block's own words below, two re-keyings and no safety. The
first clause is retargeted, and the file keeps its name because `19-verification.md`'s VRF-03 table and
this document's section 6 and section 7 cite it: it now derives the set of exported vocabularies, every
exported type alias whose union carries a string literal member, and is red on two spellings, an alias
in that set that also carries a bare `string` member, and a union anywhere in the workspace that names
an alias in that set beside a bare `string`. Both spellings are in the package sol replaces,
**Observed** on 2026-09-15 at `e861abd`: `models/satellites/tenant_plan.ts:5` is
`export type TenantPlanSource = 'stripe' | 'manual' | 'backfill' | string`; `types/config.ts:449`
widens the exported `TenantResolverStrategy` of `:88-93` inline as
`Array<TenantResolverStrategy | string | TenantResolver>`; and `services/isolation/registry.ts:58` and
`:85` do the same to `IsolationDriverName` in a parameter. The `(string & {})` opening is not a scan
hit, because what it costs is `switch` exhaustiveness and the compiler reports that itself,
`assertNever` over the branded remainder does not typecheck, which is `00-foundation.md`'s discipline
rule 12 as corrected. The equality clause is unchanged.

*Why this is honestly weak.* Three things, and the first is the one an earlier revision got wrong in
the reader's favour. The scan does force something observable today: the ledger records two satellite
maps keyed on `FailurePolicy`, so `check-closed-record-keys.mjs` goes red against both on the landing
commit and buys two re-keyings. What it does not buy is safety while the type is closed, because
`Record<FailurePolicy, V>` and `Record<(typeof FAILURE_POLICIES)[number], V>` are the same type after
alias expansion, so a map keyed on the type is already total and the scan is a style rule over it.
The scan's value arrives on the day somebody gives this vocabulary an open type outward by adding
`(string & {})`, which is the day `00-foundation.md` section 2 actively contemplates: every map keyed
on the array stays total and every map keyed on the type silently stops being. **Corrected by the
audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 7): that day does not arrive through
`(string & {})`. Compiled under sol's flags, a `Record` keyed on
`'fail-closed' | 'fail-open' | (string & {})` still refuses a map missing a literal member, so a map
keyed on the type stays exactly as total as one keyed on the array; what the branded opening costs is
exhaustiveness, `assertNever` in the resilience switch stops typechecking, and that is a compile error
at the decision rather than a silent hole. The day the scan is for is the day somebody writes a bare
`| string`, which collapses the union to `string`, lets `Record` accept `{}` and leaves the switch
nothing to check, and the retargeted first clause is what makes that spelling a CI failure instead of a
review miss. Second, and this is
the real cost of shipping three members where core published two: a consumer that branches on the
value rather than building a map is not reached by the `Record` at all. That is not hypothetical and
it is not the satellites, it is the type's own carried-across implementation, and the `switch` in the
mechanism exists for it. Until that switch is written the widening routes `fail-open-announced` down
the fail-closed arm silently, which is the R6 shape at the exact moment the block that introduces it
would be easiest to describe as costless. Third, the type is kept closed on purpose: sol owns the
whole posture space, a host does not invent a fourth posture, and opening the union so that the scan
would bite would be inventing the hazard the guard then catches.

*Fail posture.* CI failure at compile for a missing entry and for a switch that stopped being total,
and fail-closed at boot for a configured value the array does not contain, which is the one place
this invariant refuses anything at runtime.

*Mutant.* Add a hypothetical fourth member to the array and watch the two consumer total maps and the
resilience switch's `assertNever` go red until each decides. A fourth rather than
`fail-open-announced`, because the third member is in the shipping state from day one and a member
that is already there cannot be planted. The config validator is deliberately not in this list: it
derives its accepted set from the array, so it stays green when the array grows, and an earlier
revision that listed its self test as going red was describing a validator that pins the set by hand,
which is the second vocabulary this block exists to prevent. Null mutant: add the fourth together
with its entries and its switch arm, and the build is green. Second mutant, for the matrix rule:
write a posture in a matrix row that the array does not contain and watch `check-policy-matrix.mjs`
go red; note that adding a member to the array does **not** turn the matrix red, because enlarging
the legal set can only widen what a row may say. Third mutant, for the equality clause: write
`policy === 'fail-open'` in a workspace file outside a switch and watch the scan go red. Fourth
mutant, for the record clause, and it has to be planted on the state that clause exists for: give
`FailurePolicy` a `(string & {})` member, key a map on the type, drop an entry, and confirm the map
compiles while `check-closed-record-keys.mjs` goes red. Its null arm is the same map keyed on the
array, which does not compile. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`,
finding 7): planted as written, the fourth mutant does not do what it says. **Observed** in the audit's
compiled probe, the map with a missing entry does not compile under the `(string & {})` member, so its
"compiles while the scan goes red" half is false and the mutant would have surfaced as a spec nobody
could make pass. It is re-planted on the spelling that does collapse: write
`export type FailurePolicy = (typeof FAILURE_POLICIES)[number] | string`, key a map on the type, drop
an entry, and confirm the map compiles, since `{}` is now accepted, while the retargeted
`check-closed-record-keys.mjs` goes red on the exported bare `| string`. Its null arm is the same alias
opened with `(string & {})` instead, on which the map with a missing entry does not compile and the
scan stays green, which is the compiler doing the work the earlier clause claimed for the scan. Fifth
mutant, for the inline spelling: write `Array<FailurePolicy | string>` in a workspace signature and
watch the scan go red naming the alias.

*Guard.* The `Record`, the switch, the derived validator, the matrix cell rule and the two scan
clauses, each with a corpus mutant. The record clause's corpus entry is the one that carries
`19-verification.md`'s VRF-03 shape, because its claim is about a state the corpus has to construct
rather than one the tree is in, and part 3 adds it to VRF-03's table rather than leaving it cited from
here with no row there. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 7):
the first scan clause is the bare `| string` clause, not the `Record` clause, and its corpus entry and
its VRF-03 row are re-planted as the mutant field now says, `| string` where they said
`(string & {})`, with `tsc` green and the scan red still the assertion; until the VRF-03 row that names
this document's `Record` mutant is rewritten, it describes a state the compiler refuses to enter.

*Anchors.*
- `record` `packages/sol/src/contracts/failure_policy.ts` must contain `FAILURE_POLICIES = [`
- `exhaustive` `packages/sol/src/observability/resilience.ts` must contain `assertNever(`
- `scan` `scripts/check-closed-record-keys.mjs` must contain `| string`

*Additive or breaking.* Breaking on landing rather than later. The array ships with three members
while the published union has two, so every exhaustive consumer of the two member union changes:
`CROSSWALK.md` measures five `FailurePolicy` import sites in `ai`, the ledger records two satellites
building total `Record`s over it, and the resilience carrier's `if` becomes a switch. Additive for
the array and for the derived validator considered alone. This is precisely the break the invariant
exists to make visible rather than silent, and making it visible on the landing commit is cheaper
than making it visible on the day a fourth posture arrives.

**CTR-09. A tenant-scoped cache read states the staleness it accepts, and the shared-only read has no local layer to hit.**

*Statement.* The `TenantCache` contract of CTR-02 exposes one tenant-scoped read whose mode argument is
required and is a member of `CACHE_READ_MODES`, and it answers with a result object that separates a
miss from a stored null. `shared-only` is served by a stack the adapter builds with no local driver
at all. **Observed on `bentocache@1.6.1`**: `CacheStackDrivers` declares `l1Driver` and `l2Driver`
both optional, `CacheStack` constructs a local cache only inside `if (drivers.l1Driver)`, every later
use of it is optional chained, and one branch is written explicitly for the case `l2 && !l1`. So the
bypass is structural rather than an option the library may or may not honour, and this is a reading
of the compiled package rather than of its documentation. Today `utils/cache.ts:93-97` in the package
sol replaces returns `getCache().namespace('tenant:<id>')` off the memoised singleton at `:60-72` and
offers no layer choice, and `buildCacheStack` gives a satellite a different L1 rather than a bypass of
the shared one.

*Altitude.* Replaces the comment "this one must not be served from memory", which
`00-foundation.md`'s discipline rule 10 says is not a control, at every site that would need it.
Concretely it replaces the decision the AI design had to take instead: its IDN-01 deletes `bumpEpoch`'s
read-back at `gateway/idempotency.ts:1096` rather than repairing it, because the seam it needed had no
spelling, and that design's honesty bound files the result as residue it cannot close.

*Mechanism.* The catalogue's first construct in the adapter,
`Record<(typeof CACHE_READ_MODES)[number], Reader>`, so a new mode cannot fall through to a default.
The fourth for the answer, a result object rather than `T | undefined`, so a miss and a stored null
stay distinct. The migration needs no rename: the mode argument is required, so every existing call
site of `cacheFor` fails to typecheck on arity rather than inheriting a mode nobody chose. The sixth
carries the door: `check-tenant-cache-reads.mjs` runs across the workspace and fails on
`getCache().namespace(` and on any tenant-prefixed namespace built outside the adapter.
`CROSSWALK.md:142` measures one production import site for `cacheFor`, in `ai`, and `:173` one for
`getCache`, in `reporting`; `BUNDLE-IMPACT.md` counts 20 `cacheFor` mentions across three design
documents, which is a different number measuring a different thing.

*Why the pattern becomes inexpressible.* Inside the contract there is no spelling of a tenant-scoped
read that does not name its staleness, because the argument is required and has no default, and a
`shared-only` read cannot quietly become a local-first one, because the object it reads through has
no local layer to consult and does not populate one on the way back. Outside the contract the door
stays open and this block does not pretend otherwise: `CROSSWALK.md:173` lands `getCache` in
`/observability` unrenamed, so `getCache().namespace('tenant:' + id).get(key)` remains one line, and
that line is the body of the very site this invariant replaces. That residue is caught by the scan
rather than by the compiler, and it is the residue every contract in this document has, because a
contract is a door and not a wall.

*Fail posture.* Compile failure for an unstated mode. At runtime, where the L2 peer is absent, a
`shared-only` read answers with a miss rather than with the local value. That is a different posture
from the rest of `TenantCache`, so edit 2.3 gives it its own row in section 4's matrix with
`fail-closed` in the posture cell rather than hiding a second posture inside the cache row's cell.
Answering "I do not know" with a value is the R6 shape `01-diagnosis.md` is about, and this is the one
place in this document where it would otherwise be tempting.

*Mutant.* Poison L1 under the tenant namespace with a value L2 does not hold, then read `shared-only`
and assert the L2 value comes back. Null mutant: the same read in `local-first` returns the poisoned
value, which is what proves the two paths are distinguishable in the environment the spec runs in
rather than merely differently named. Second mutant, with its own null arm, because a miss on its own
is what an unconfigured deployment also produces: remove the L2 driver and assert that `shared-only`
misses **while** `local-first` in the same process still returns its L1 value, so the miss is
attributable to the absent local layer rather than to an empty stack. Third mutant, on the scan: write
`getCache().namespace('tenant:' + id)` in a workspace file and watch `check-tenant-cache-reads.mjs` go
red.

*Guard.* The fault-injection tier specs and the workspace scan. The reachability answer is
uncomfortable and is given plainly, and an earlier revision gave it wrongly. Sol has no reader of its
own that needs `shared-only`. The entrant the ledger names is the `AiIdempotencyStore` literal at
`ai_provider.ts:230-238`, which calls `cacheFor(tenantId).get` and `.set` and is the one measured
`cacheFor` import site; that is the call site the required mode argument breaks, and it is where the
mode is chosen in production. The read-back at `idempotency.ts:1096` was not a current entrant when this
block was written, because AI's IDN-01 deletes it; it is the read this seam makes repairable, which is why
the demand exists. **It is the entrant now, as of 2026-11-20**: with the mode in hand that read was
REPAIRED rather than deleted, which is the choice this block's altitude field claims for itself, and
`bumpEpoch` confirms a purge through `shared-only` instead of through a `local-first` read its own write
had just answered. `03-abi.md`'s ABI-04 does not settle reachability and
this block does not claim it does: ABI-04 fails only when a published symbol has no importer **and** no
`@publishedFor` tag, and "a documented extension point" is one of its accepted reasons, so a tag
would keep this seam alive forever with nobody entering it, which is the eleventh way a guard goes
inert applied to the guard that was supposed to catch it. The commitment instead is a decision
recorded here and checkable in a diff: `shared-only` lands in the wave that lands a consumer that
enters it, it carries no `@publishedFor` tag, and if no consumer enters it the mode is deleted rather
than tagged. That contingency is why demand 48 was routed `partial` rather than `closed`, since a
`closed` row prints no note in the main table and the contingency would have vanished from the only
table anyone reads. **It was discharged on 2026-11-20 and the row is `closed`**, carrying its note in
the ledger's closed-rows-with-a-note section; the RULE above it is not discharged and does not expire,
so if the entrant ever leaves, the mode goes with it. It
pins nothing about the default tenant stack's L1, which is demand 29 and stays partial.

*Additive or breaking.* Breaking for the one measured `cacheFor` call site, `ai_provider.ts:230-238`,
which gains a required argument and therefore fails to typecheck on arity. Additive as a mode and as
a contract method. No rename is involved: `CROSSWALK.md:142` lands `cacheFor` in `/observability` with
its Renamed column empty, and `04-crosswalk.md` does not mention the symbol at all, so a block
claiming the crosswalk already carries a rename would be a mention that resolves to nothing.

**CTR-10. A tenant-scoped write a caller's correctness rests on reports which tier took it, and "it wrote" stops meaning "the fleet can see it".**

*Statement.* `TenantCache` exposes a second write, `writeShared`, answering with a result object whose
`tier` is a member of `CACHE_WRITE_TIERS`, three words: `shared`, `local-only` and `unknown`. It also
exposes `sharedTier()`, which answers whether this process has a shared layer AT ALL, so a fail-closed
caller's write and its read can agree about where this deployment's answers live. The ordinary
`write` is unchanged and keeps its fail-open posture. `writeShared` writes the configured
stack first and the shared store second, and the tier it names is the conjunction of the two
acknowledgements. **Observed on `bentocache@1.6.1`**, and this is the measurement the invariant rests
on rather than a reading of its documentation: `CacheStack.set` writes the local layer, computes
`l2Success`, uses it only to gate the invalidation-bus publish and returns `true` regardless
(`index.js:1551-1568`), and `RemoteCache#tryCacheOperation` swallows a remote fault into a fallback
exactly when the stack has a local layer to fall back on (`:1352`). So on the configured stack a dead
shared layer produces a resolved write that landed in one process, silently, and nothing a caller can
read distinguishes it from a write the whole fleet can see. Added 2026-11-20 by the write-tier pass
(`RECORD-2026-11-20-write-tier-and-the-reader-that-disagreed.md`), whose behaviour-only closing round
moved three of the fields below before any of them was allowed to stand.

*Altitude.* This is the write half of the axis CTR-09 opened, and the reason it is a second invariant
rather than a widening of that one is that CTR-09's statement, mechanism and mutant are all about a
READ. What it replaces is the per-caller patch the AI bundle's D9-I1 had to design instead: a `set`
widened to `Promise<boolean>`, which the measurement above shows detects nothing; a read-back after
the write, which only the `shared-only` read makes honest and which still answers a question about
the past rather than about the operation; a `suppressL2Errors` flag threaded to two call sites; and a
per-caller "did it really land" check in each fail-closed writer. One method on the contract answers
all four, and it answers them where the two stores are, which is the only place in the workspace that
knows which is which. **It also answers `AUDIT-2026-09-14.md`'s finding 22, priority 2**, which filed exactly
this and filed it as a blocker on the seam: "CTR-09 gives cache reads a mode and gives writes none ...
or the seam that CTR-09 exists to publish cannot carry its first consumer." The finding sat for
sixty-seven days and was found again from the other end, by the consumer discovering it had nothing to
read.

*Mechanism.* **A result object rather than a conflation**, which is CTR-09's fourth construct applied
to the write, and **`Record<(typeof CLOSED_ARRAY)[number], V>`** at the consumer. The result's two
failing members carry a `reason`, so an operator chasing a refused erasure reads the store's own
sentence rather than a code. The asymmetry with the read is deliberate and is argued at the method: a
`shared-only` READ rejects where the shared layer cannot be consulted, because a read that cannot
look has no answer to give, while a write that cannot reach the shared tier HAS a partial outcome and
the caller's next move depends on which one happened, so the outcome is a value. The order of the two
writes is itself part of the mechanism: the configured stack first, so a tier-reporting write keeps
the local warm and gives the invalidation bus its chance to publish, and the
shared store second, whose dead-L2 posture is a rejection rather than a fallback and is therefore the
only acknowledgement worth having. Both stores address one keyspace, measured, so the second write is
an idempotent re-put rather than a second value.

**AND THE PREDICATE IS PART OF THE MECHANISM, NOT A CONVENIENCE, which the closing round of
2026-11-20 established by measuring its absence.** Four lenses found the same defect independently and
all four reproduced it. A `shared-only` READ on a host with no peer answers a MISS, by CTR-09's own
fail posture, and that method's docblock names the trap in those words: a miss means "the shared layer
has no value for this key, OR this process has no shared layer", so it is safe to compare against
something the caller wrote and never safe to read as an answer. The AI satellite's first fail-closed
reader did the forbidden thing and read it as "this tenant's cache epoch has never been rotated", so
on a no-peer host its fail-closed keyspace was pinned to the never-bumped epoch and no purge could
move it: `bumpEpoch` reported success and a paid, PII-bearing review hold stayed collectable for the
rest of its TTL. On a host that had chosen `fail-closed` replays, one purge attempt also killed
`Idempotency-Key` replay protection permanently. The writer obeyed the rule and the reader did not,
and the thing that was missing was not a second vocabulary but one fact: does a shared layer exist.
Where it does, a fail-closed caller must not accept a local answer; where it does not, the local layer
IS the fleet, the degradation is already announced, and refusing is a refusal to operate rather than a
control. A `false` return is read as a refusal in both
positions, which no reading of the library says it produces and which is the conservative direction:
a library that starts reporting a refused write through its return value must not be read as having
stored anything.

*Why this is a partial mechanism.* The three tiers are a closed array and the consumer reads them
through a total `Record`, so a fourth tier is a compile error at the consumer rather than a silent
default. **Two things about those tiers were measured by the closing round and neither is what this
field claimed.** `unknown` is effectively DEAD with the library as installed: reaching it needs the
configured stack's `set` to reject or answer `false`, and `CacheStack.set` does neither, since it
never awaits the local write, swallows every remote fault when an L1 exists, and `return true` is its
only exit, which a ten megabyte value into a five megabyte L1 confirmed. The arm stays because the
conservative reading demands it, and the tier earns its keep one layer up in the consumer's own
`catch`. And a `shared` tier is NOT a promise that the other processes have been told: the publish
is gated on the configured stack's own remote leg succeeding and `set` hides that by resolving
`true` either way, so bytes can be on the shared tier with no invalidation sent and nothing here can
observe the difference. What `shared` means is that a process which READS the shared layer will see
them, which is why a reader whose correctness depends on the answer reads that layer rather than
trusting it was told. What no construct here forces is that the ADAPTER tells the truth: it is hand written, and a
future author can return `{tier: 'shared'}` in one line from a body that wrote nothing. What the
design buys is that the lie would live in one extracted function with seven cases on it instead of at
every writer, which `00-foundation.md` calls an honest weak mechanism in those words. And every member
of `CacheWriteResult` is a truthy object, so `if (await cache.writeShared(...))` is silently always
true: that is the boolean-widening trap wearing a costume, and the answer is the consumer's `Record`
rather than a type.

*Fail posture.* Fail-closed for the caller and fail-open for the contract, which is a pair rather than
a contradiction. The method never throws on an absent peer: a host without `bentocache` gets
`local-only` with a reason, because a write that refused there would turn an optional peer into a hard
dependency for anybody who wanted a tier, which is the whole of CTR-01. **What a caller may do with
`local-only` depends on `sharedTier()`, and an earlier version of this field got that wrong in a way
the closing round measured as a bricked feature.** It said the one caller refuses, so a single-pod host
could not complete a purge until the peer was installed. Two deployments answer `local-only` and only
one of them is a failure: a host with no shared layer answers it on every write for ever, nothing
having failed, and refusing there made every review hold a permanent 503 on a configuration this
kernel advertises as supported, asymmetrically, since the collect still worked. A host WITH a shared
layer that answered `local-only` is the real failure, and that is what a fail-closed caller refuses. That consequence is the
one `AUDIT-2026-09-14.md`'s finding 22 predicted in those words, it is section 4c's row, and the
satellite's hatch is where an operator acknowledges it rather than discovering it. **The one false
answer the method can give is declared**: where the configured stack's remote leg succeeds and the
shared store's own write then fails, the answer is `local-only` while the bytes are shared. That is a
false negative, so a fail-closed caller retries an idempotent re-put. The opposite error, `shared`
over bytes that are not, cannot happen without the shared store's own acknowledgement, and that is the
direction this invariant exists to close.

*Mutant.* Return `{tier: 'shared'}` unconditionally after the configured write, which is today's
adapter wearing the new type and is the same mutant the AI bundle's D9-I1 plants one layer up. **Watched
on 2026-11-20**: three cases of `cache_queue_contracts.spec.ts` go red, the dead-shared-layer case, the
declared-false-negative case and the acknowledgement case, while the five-failure floor stays exactly
where it was. Second mutant, for the degraded arm, because a miss-shaped answer there is what an
unconfigured host also produces: make the no-library branch throw instead of answering `local-only`
and watch the CTR-01 case go red alone. **Watched the same day.** Null mutant: rename the local
`envelope` to `wrapped`, reflow the two `try` blocks, add the comment `// never resolve 'shared'
without the shared store's ack`; all seven cases stay green, because the guard is behavioural and
nothing here reads the source. Third mutant, on the bound the connection gained: remove
`maxRetriesPerRequest` and the fault-injection case hangs rather than failing, which is why that tier
is owed rather than met and why the constant arrived with this invariant rather than with the cache.

*Guard.* The seven cases of
`packages/sol/tests/@guarantees/behavior/unit/cache_queue_contracts.spec.ts`, which are behavioural
and are the whole of the enforcement, since the mechanism is a shape and not a scan. The reachability
answer is the same one CTR-09 gives and is given plainly: sol has no writer of its own that needs a
tier. The entrant is the AI satellite's `bumpEpoch`, which rotates a tenant's cache epoch on a GDPR
erasure and refuses on anything but `shared`, and it lands in the same wave by the rule CTR-09's guard
field already states for the read mode: **this member lands with a consumer that enters it, carries no
`@publishedFor` tag, and is deleted rather than tagged if that consumer ever leaves.** What this does
NOT claim is that `bentocache@1.6.1` behaves against a real Redis as the four readings above say. The
stand-in in that spec encodes those readings, so the cases prove the adapter routes and reports
correctly given them, and the library half is owed to a fault-injection tier this package still does
not have. `12-contracts.md`'s own honesty bound already carries that debt for CTR-09 and it is the
same debt, not a second one.

*Anchors.*
- `result` `packages/sol/src/contracts/cache.ts` must contain `CACHE_WRITE_TIERS = [`
- `spec` `packages/sol/tests/@guarantees/behavior/unit/cache_queue_contracts.spec.ts` must contain `CTR-10`


*Additive or breaking.* Additive, and measurably so: a new const, a new type and two new members on
`TenantCache`, with `npm run typecheck` clean across all five workspaces on the landing commit because
nothing in the workspace implements that interface outside the adapter. The golden for
`/observability` moves by sixteen lines. **ONE BEHAVIOUR CHANGE FOR EVERY EXISTING CALLER WAS CLAIMED
HERE AS AN IMPROVEMENT AND THE CLOSING ROUND WITHDREW HALF OF IT.** The connection gains
`connectTimeout: 5000`, which bounds a blackholed connect and which no lens found a cost for. It also
gained `maxRetriesPerRequest: 1`, on the argument that a verdict which cannot be produced in bounded
time is not a verdict, and that is withdrawn: measured, an ordinary `TenantCache.write` spanning a 1.5
second Redis blip went from slow and correct, 1534 ms with the value on the shared tier and the publish
sent, to fast and silently wrong, 76 ms with nothing on the shared tier, no publish, no return value
and no announcement. That is host application code diverging its own fleet on a half-second hiccup. It
also moved the window for a pre-existing floating `MaxRetriesPerRequestError` from about 11.3 seconds
of outage to about half a second, and Node's default for an unhandled rejection is fatal. What it
bought was real and is given up deliberately: a degraded local-first read answered in 125 ms with it
and 10831 ms without. The trade taken is that a cache read may be slow during an outage, which is the
posture every path in this product has always had, rather than every host acquiring a new silent
failure mode so that one fail-closed caller gets a faster refusal.

## 4. The four postures

Each is a row in the matrix, and each is argued from what the wrong answer costs.

| Contract | Without the peer | Posture | Why |
|---|---|---|---|
| `TenantTracer` | a no-op tracer, which since the audit of 2026-09-14 means a channel with no subscriber | `fail-open` | This is already what OpenTelemetry gives you with no provider registered. The change is that it becomes explicit rather than accidental. Losing a trace harms no data. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 10): there is no peer on this row any more, because `node:diagnostics_channel` is a Node built-in. The degraded state is a channel nobody subscribes to, which Node publishes to nobody, and the posture is unchanged. |
| `TenantBreaker` | the degraded circuit of `adapters/breaker_opossum.ts`, which trips on its own | `fail-open` | The posture this row chose is right and the reason it gave was false, which wave 6 measured on the day it took the row's subject. It read that the fast-fail path is already independent of opossum, so the protection survives and only the statistics are lost. Against the carried `circuit_breaker_service.ts` the `markers` map was independent as a thing to READ, and every marker in it was WRITTEN by an opossum `'open'` event, so a host without the peer had a breaker that could never trip and would have fired a 5s `SELECT 1` on every request against a database that was never coming back. Refusing the boot instead would make an optional peer a hard dependency, which is the whole of CTR-01, so the mechanism changed and the posture did not: the adapter ships a degraded circuit that counts CONSECUTIVE failures, trips at `volumeThreshold` clamped to at least one, keeps the probe ceiling through its own `Promise.race` and half-opens after `resetTimeout`. What is genuinely lost is the rolling-window percentage, so `circuitBreaker.threshold` is the one configured field a host without the peer does not get read, and a tenant failing intermittently trips later than it would with the library. Decided 2026-11-10 by the user, with the alternative kept visible, which was to correct this cell downwards and let a library-less host run with no breaker at all. |
| `TenantCache` | an in-memory L1, no L2, no bus | `fail-open-announced` | The announcement is at boot, and it is the posture rather than a decoration on it. One pod stays correct. Several pods without a bus serve stale reads, which is a correctness problem the operator must be told about, so the degradation is announced once and loudly. |
| `TenantQueue` | a clear failure at the first `dispatch()` | `fail-closed` | Losing jobs silently is worse than not starting. The message names the `npm i`. |

The cache row is the interesting one and it is where the plan and this document agree for a reason
worth stating: fail-open with an announcement is a third posture, not a softer fail-open. The
announcement is the mechanism; without it this row would be a silent correctness downgrade, which is
exactly the R6 family `01-diagnosis.md` is about.

**The posture cells are bare members of `FAILURE_POLICIES` as of 2026-11-10, which is the first half
of edit 2.3, landed with CTR-08 and before any rule reads them.** Until then the cache row read
"fail-open, announced at boot", which is a sentence and not a member, so a membership rule over this
column had nothing to check and the prose moved to the Why column where the rest of the argument
already lives. The rule itself is CTR-04's, and when this
paragraph was written it said the gate "does not exist in this repository, so what the rewrite buys
today is that the column is CHECKABLE and not that it is checked". **It was written the day before
the gate landed.** `scripts/check-policy-matrix.mjs` has judged this table since 2026-11-11, with
eight rules over the parse tree, both directions on three of them and a self-test; the column is
checked, and the correction is dated 2026-11-20 because that is when somebody ran it while changing
the table.

**The fifth row edit 2.3 asked for HAS landed, on 2026-11-20, and it landed in a table of its own
rather than in the matrix, which the gate decided and not the author.** The row is in section 4b
below. Until that date this paragraph said the row does not land, on
CTR-09's own decision rather than as an omission: the mode is admitted only in the wave that lands a
consumer entering it, with no consumer "the mode is deleted rather than tagged", and a row for a
posture no code can take is the one thing `CLAUDE.md` forbids outright. That argument stands and the
row lands because its condition was met, not because the rule was relaxed. `shared-only` is in
`contracts/cache.ts`, the adapter serves it from a store built with no local driver, and the AI
satellite's `bumpEpoch` enters it to confirm a response-cache purge.

**THE MEASUREMENT THIS PARAGRAPH RESTED ON HAD BEEN STALE FOR NINE DAYS, which is the part to carry
rather than the row.** It read "Measured on 2026-11-10: `shared-only` is not in this tree ... the only
candidate is the AI satellite, which has not been carried". The satellite was carried on 2026-11-11,
one day later, and `contracts/cache.ts` carried the same sentence in its own docblock, so two
documents went on stating a precondition that the tree had already discharged, and the node sat
unopened until somebody asked whether the AI's L2 layering was ready. A contingency that names
another package's state is a claim about today: it has to be re-measured, and the cheapest place to
notice is wherever the next wave reads first.

**`check-policy-matrix.mjs` EXISTS, AND THIS DOCUMENT SAID IT DID NOT, which is the third stale
statement about the tree found in section 4 in one pass.** The paragraph below the matrix still read
"the rule itself is CTR-04's and is not here yet: `check-policy-matrix.mjs` does not exist in this
repository, so what the rewrite buys today is that the column is CHECKABLE and not that it is
checked". It was written on 2026-11-10 and the gate landed on 2026-11-11, with eight rules, a
register row and a self-test, and it has been judging this table ever since. The column is checked.

**THE FIFTH ROW CANNOT LIVE IN THE MATRIX, and that is a measurement rather than a preference.**
Writing it there was tried first and the gate refused it twice over. Rule 2 wants the first column to
be ONE code span naming an exported interface of exactly one module under `src/contracts/`, so a cell
reading "`TenantCache`, the `shared-only` read" resolves to no declaration at all. And rule 3 is the
one that settles it: every contract has EXACTLY ONE ROW, held in both directions, because a module
with two rows is a contract declaring two postures and that is the shape CTR-04's own mutant plants.
So the instruction edit 2.3 gives, "a row of its own in section 4's matrix", is unachievable as
written, and the reason is the same one that put the capability postures in 4a: the matrix's axis is
an OPTIONAL PEER and its adapter, and this row's subject is neither. The peer is the same
`bentocache` for both cache rows. What is honoured is the substance of the edit, which is that a
second posture is not hidden inside the cache row's cell, and 4b is where it is not hidden.

### 4a. The capability postures, which are BND-03's and not CTR-04's

| Capability | Without the provider | Posture | Why |
|---|---|---|---|
| `metering` | nothing provides `MeteringRail`, so the quota rail cannot be resolved at all | `fail-closed` | `14-metering.md`'s MTR-05, and the cost is stated so it can be disagreed with: a host that installs `ai` without `quotas` gets refusals rather than free inference. The opposite posture turns a missing npm package into unbounded provider spend, so this is a judgement about which failure an operator would rather have, and the recoverable one is the 503. The refusal is `CapabilityAbsentException`, whose message names the install, which is the shape `TenantQueue`'s row above already settled. |

**THIS IS A SECOND TABLE AND NOT A ROW IN THE ONE ABOVE, for a reason that is about the gate rather
than about tidiness.** Rule 2 of `check-policy-matrix.mjs` requires a row's first column to name an
exported interface of exactly one module under `src/contracts/`, because the matrix above is about
OPTIONAL PEERS and their adapters, which is CTR-04's axis. `MeteringRail` is published from
`src/metering/` and has no adapter and no library, so a row for it up there is red on a rule that is
correct. Capabilities are BND-03's axis: the thing that may be absent is a PACKAGE the host did not
install, not a library an adapter wraps. The gate reads the two tables with two readers keyed on
their own first column, so neither rule reaches the other's subject.

**The row lands WITH the code that can take the posture, which section 4 has already paid for once.**
The fifth row that edit 2.3 asked for did not land because `shared-only` was not in this tree and the
row would have described a posture no code can take. This one is in the same position and passes it:
`METERING_CAPABILITY` declares `fail-closed` from `/metering`, the quotas satellite PROVIDES the
capability through `defineCapability`, and the AI satellite RESOLVES it through
`requireCapability`, which is the path that throws. Before MTR-05 the AI imported the engine's
package and asked the container for its class, so there was no capability to be absent and this row
would have been prose. That row's own condition was met on 2026-11-20 and it is in 4b below.

### 4b. The read-mode postures, which are CTR-09's and not CTR-04's either

| Read | Without a shared layer | Posture | Why |
|---|---|---|---|
| `TenantCache.read` with `shared-only` | a miss, every time, because there is no shared layer to answer from | `fail-closed` | Edit 2.3's fifth row, landed 2026-11-20 with the mode and its entrant. The cache row in the matrix asks "what can this process answer", and this read asks "what can the OTHER processes see", so the degraded answer that is right for the first is a lie in the second: serving the in-process map here would tell a caller that a value is visible fleet-wide when the fleet cannot see it, and the only caller that exists is confirming a GDPR erasure. A miss is therefore the answer, and a caller must not read a miss as a value, which `contracts/cache.ts` says at the method itself. Refusing the read instead was considered and rejected, because a cache read that throws on a host that simply has not installed `bentocache` turns an optional peer into a hard dependency, which is the whole of CTR-01. Where the peer IS installed and its L2 is down the read REJECTS rather than missing, and that took nothing to arrange: measured on `bentocache@1.6.1`, `RemoteCache#tryCacheOperation` swallows a remote fault into a fallback value exactly when the stack has a local layer to fall back on, and this stack is built without one. |

**THIS IS A THIRD TABLE FOR THE SAME REASON 4a IS A SECOND, and the reason is a rule rather than
tidiness.** The matrix above is about an optional peer and its adapter, and both of its cache rows
would name the same peer and the same adapter, so rule 3 of `check-policy-matrix.mjs` refuses them:
every contract has exactly one row, held in both directions. The axis here is a READ MODE of one
contract, which that matrix cannot express, and `readCapabilityMatrix` and the matrix reader both
stop at the next `###` heading, so neither rule reaches this table. **What that costs is stated
rather than hidden: no rule reads this table.** A posture cell here could name something
`FAILURE_POLICIES` does not contain and nothing would notice, which is exactly what section 4 said
about its own column before its gate was written. The honest bound is that the cell is CHECKABLE, by
the rule CTR-09 would have to acquire, and that it is not checked today.

### 4c. The write-tier posture, which is CTR-10's and is a pair rather than a cell

| Write | Without a shared layer | Posture | Why |
|---|---|---|---|
| `TenantCache.writeShared` | `local-only` with a reason, never a rejection | `fail-open` at the contract, `fail-closed` at the caller **where a shared layer exists** | The two halves are not a hedge. The contract must not refuse, because a write that threw on a host which simply has not installed `bentocache` would turn an optional peer into a hard dependency for anybody who wanted a tier, which is the whole of CTR-01 and the same argument 4b's row makes for answering a miss. The caller must refuse where a shared layer EXISTS and answered `local-only`, because there a fleet is real and cannot see the value, and the only caller that exists is confirming a GDPR erasure. **The qualifier is the closing round of 2026-11-20's and it replaces a sentence that bricked a supported host.** This cell used to say the caller refuses full stop, and that a single-pod host's purge could not complete until the peer was installed. Two deployments answer `local-only` and only one is a failure: a host with no shared layer answers it on every write for ever with nothing having failed, so refusing there made every review hold a permanent 503 on a configuration this kernel advertises as supported, and asymmetrically, since the collect still worked. Worse, with the satellite's hatch set that host passed the write and was then refused by a read asking a tier that does not exist whether it held the value, so the acknowledgement did nothing at all. `sharedTier()` is the fact both sides read now, and `ai.acknowledgeSinglePodIdempotency` narrows to the host it was always about: a peer installed, one process, and a shared layer that will not take the write. |

**THIS IS A FOURTH TABLE AND THE SAME RULE PUT IT HERE.** Rule 3 of `check-policy-matrix.mjs` gives
every contract exactly one row in section 4's matrix, held in both directions, and `TenantCache`
already has it. The axis here is a WRITE of one contract, which that matrix cannot express, and the
readers stop at the next `###`, so no rule reads this table either. That bound is 4b's and is repeated
rather than assumed: a posture cell here could name something `FAILURE_POLICIES` does not contain and
nothing would notice. **This row is worse off than 4b's in one way worth stating**: its posture cell
names TWO members, so even the rule 4b says it is checkable by would have to be taught that a pair is
legal before it could read this row at all.

Wave 0 (`03-abi.md`'s instrument) before anything here, because `bentocache`'s leak is invisible until
`/services` has a golden, and "we removed the leak" is unverifiable without a baseline showing it was
there.

Then, per contract, red first:

1. **Tracing first**, and with a genuinely red spec: a real `TracerProvider` asserting that a span
   from the telemetry service reaches an exporter. `@opentelemetry/sdk-trace-base` and
   `context-async-hooks` are already dev dependencies at the root. That spec does not exist today, and
   the CTR-02 defect (a second copy silently losing every span) is invisible without it.
   **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 10): the spec keeps its
   shape and changes its subject. The span leaves sol on a `TracingChannel` and reaches the exporter
   through a subscriber the spec installs, which is the smallest bridge a host would write and the
   one `@adonisjs/otel` is announced to become. The two OpenTelemetry dev dependencies stay dev
   dependencies, and the spec is the only file in sol's tree that imports them, which the
   undeclared-specifier rule of CTR-01 is scoped to allow under `tests/`.
2. **Breaker second.** The safety net is that `hardening/circuit_breaker*.spec.ts` and
   `satellite_db_down.spec.ts` must pass **untouched**.
3. **Cache and queue third**, together, because they are the two that let `dependencies: {}` land, and
   landing that in the same commit is what makes CTR-01's spec meaningful.

The five vocabulary invariants order themselves against that spine rather than sitting inside it.

CTR-08 comes before CTR-04's matrix rows are written, and this is the one ordering here that cannot be
reversed: the matrix's posture cells are checked for membership of `FAILURE_POLICIES`, so writing
rows against a hand-typed pair of literals and unifying afterwards means the rows were never checked
against anything. CTR-08 also lands as a break rather than as an addition, because its array has three
members on the day it ships and the published union has two, and the consumer that costs the most is
not a satellite: the resilience carrier decides the posture with an equality test today and becomes a
closed switch in the same commit.

CTR-07 is not independent of the rest of the bundle, and an earlier ordering that called it so was wrong.
Its permanence column is the same axis `17-background.md`'s BGD-02 owns for a job refusal, so BGD-02's field
becomes derived from `SOL_ERROR_META[code].permanence` in the same commit, which is the edit part 3
of the routing pack quotes. Landing CTR-07 first and unifying later is landing the two-vocabularies
defect on purpose and hoping to remember. If the derivation is judged out of scope for the wave, the
permanence column comes out of the table and CTR-07 ships as codes alone, which is still the whole of
demand 24.

CTR-09 needs CTR-02's cache contract to exist, so it lands with the cache rather than before it, and its
`shared-only` mode lands in the wave that lands a consumer that enters it, per its own guard field.

CTR-05 and `10-platform.md`'s PLT-01 both touch the extension surface, and whether they must land in one
commit depends on a fact neither document has established. PLT-01 changes the plugin's own callback,
`authorize(ctx, tenant)` becoming `authorize(ctx, tenant, caps)`. CTR-05 changes the body
`executeExtension` receives and, more sharply, the type of every site that fills a seam field with
`executeExtension`. At `authorizer_registry.ts:147` those are two different functions.
`10-platform.md`'s honesty bound says it is unverified whether the capability object can be threaded
without changing `executeExtension`'s published signature. If it cannot, the two are one break and
land together. If it can, they are adjacent waves with one crosswalk row each, and forcing them into
one commit buys nothing. That fact is the first thing PLT-01's wave should test. **Corrected by step 0c
of the audit, compiled on 2026-09-15**: the fact is established, and it is the second branch. The
capability threads through `executeExtension` with its published signature unchanged, **Observed**, so
CTR-05 and PLT-01 are adjacent waves with one crosswalk row each, `./plugin` and `./services` being
distinct exports subpaths of the package sol replaces, unless section 8's decision 5 is taken as one
object, in which case they land together by decision and not by the machinery. What fixes the order is
a decision `10-platform.md` owns and has taken: its section 7's fourth decision, taken on 2026-09-15,
keeps the plugin identity optional on the invoker's options, with absence minting the untrusted
capability object, so a field typed `RunExtension` accepts the PLT-01 invoker, PLT-01 is additive on
the invoker's signature, and CTR-05 lands first with its four fill sites breaking once. Under the other
answer the same field refuses that invoker for a missing `plugin` member and every fill site breaks a
second time. The registry change is PLT-01's under either answer and CTR-05 never touches a registry:
`define_plugin.ts:207` registers an authorizer with no plugin name while `:221` registers a capability
with one, **Observed**. The test this paragraph asked PLT-01's wave to run first has been run, and the
wave inherits its result. CTR-06 follows CTR-05 either
way, because the factory admits seams whose type CTR-05 defines and a factory landing first would have to
admit both shapes.

## 6. Acceptance

- Red first: a span from sol's tracer reaches a real exporter. Fails today because no such spec
  exists and the assertion has never been made.
- `dependencies: {}`, with a spec and a mutant on the spec.
- No golden contains an identifier from any of the five, except `DateTime` in `TenantModelContract`,
  which CTR-03 declares permanent.
- **The bare-boot test**: sol without any of the four optional peers installed boots, resolves a
  tenant, routes a query, and degrades per section 4. Not `ERR_MODULE_NOT_FOUND`. This runs in the
  fault-injection tier and it is the acceptance criterion that actually decides whether this wave
  worked. **Corrected by the audit of 2026-09-14** (finding 10): three optional peers, because the
  tracer publishes on `node:diagnostics_channel` and has no library under it, as CTR-01's mechanism
  now says; the test's shape does not change.
- `check-peer-ranges.mjs --self-test` green, with the four optional peers in its subject, three since
  the same correction.
- `test:fault` shows no regression.
- Red first for CTR-05, and the fixture is a declaration plus the line that fills it, because a narrowed
  declaration on its own names no sol type and cannot be made to fail. A fixture declaring
  `runExtension?: <T>(fn: () => Promise<T>, opts) => Promise<T>` and assigning sol's invoker into it:
  it compiles today and must stop compiling. The null fixture, the same field annotated
  `RunExtension`, must still compile, because a check that rejects both proves nothing. Then a second
  fixture annotating the field `fn: () => Promise<any>` and filling it: the compiler must stay green
  and `check-seam-redeclaration.mjs` must go red, which is the criterion showing the scan and not the
  type carries that residue. There is no criterion for the captured-run residue, which nothing in CTR-05
  covers.
- Red first for CTR-09: the poisoned L1 spec in the fault-injection tier, asserting that a `shared-only`
  read returns the L2 value and that a `local-first` read returns the poisoned one. Both halves, or
  the two paths were never shown to be distinguishable. Then the no-L2 spec with its own null arm:
  `shared-only` misses while `local-first` in the same process still answers from L1.
- A satellite fixture registers a colliding entry through `defineExtensionRegistry` and is refused,
  and removing the admission call from the factory lets sol's resolver registry admit a colliding
  resolver at boot. The boot observation is the criterion; a registry spec going red is not, because
  a spec entering a state production never enters is the failure this bundle keeps finding.
- `SOL_ERROR_CODES` is importable in a spec that imports no exception class, and the spec asserts the
  transitive import graph of that module is empty, which is the same assertion `02-boundary.md` makes
  of the metering contract. That assertion is why `ERROR_PERMANENCE` lives in this module and BGD-02
  imports it from here rather than the reverse. A second spec asserts a job refusal's permanence
  cannot be set apart from its code.
- `check-closed-record-keys.mjs --self-test` green; its real run red on the landing commit against the
  two satellite maps keyed on `FailurePolicy`, which is a re-keying rather than a hazard; and red
  against a `Record` keyed on a `FailurePolicy` that has been given a `(string & {})` member, which is
  the state the clause exists for. A run against today's closed type proves only that the two
  spellings agree. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 7): the
  `Record` clause is dropped, so the real run is red on the landing commit against the bare `| string`
  openings the old tree carries, `models/satellites/tenant_plan.ts:5`, `types/config.ts:449` and
  `services/isolation/registry.ts:58` and `:85`, **Observed**, and against nothing keyed on a closed or
  `(string & {})` type, because the compiler keeps those total; the self-test plants the bare opening
  and the inline widening and asserts both red, and plants the branded opening and asserts green.
- The resilience posture decision is a `switch` with `assertNever`, and a fourth array member fails to
  compile there. An equality test against a posture literal outside a switch turns the scan red.
- Each of the five new scans states, in its own header, the tree it walks. A scan that walks only
  sol's own source cannot see any of the satellite source four of the five are written about.

## 7. The honesty bound

- **The five file counts are observed.** The claim that a second OpenTelemetry copy loses spans
  silently is read from how the package works and from `@boringnode/queue`'s peer declaration, and
  **was not reproduced** by installing two copies.
- **The seventeen-and-seven luxon split is observed** by classifying each of the 24 files against
  `02-boundary.md`'s boundary. The classification is mine and three files could be argued:
  `freshness.ts` is generic date handling that no longer has an obvious consumer once metrics leaves,
  and `testing/builders.ts` builds a `TenantModelContract` so it follows the contract wherever it goes.
- **No adapter was written.** The claim that each library's used surface fits behind the interfaces in
  the plan's section 3.2 is a reading of about twelve opossum members and three bentocache drivers,
  not a compiled adapter.
- **`bentocache`'s six transitive packages were not audited.** The count comes from the plan.
- **The five vocabulary invariants were routed into this document after the rest of it was written**,
  from five demands the ledger carried open with nothing pointing at them. Nothing in CTR-05 to CTR-09 was
  compiled, and two of them make claims about the type system a reviewer should test before
  believing: that sol's invoker stops being assignable to a field whose callback returns
  `Promise<T>`, and that a factory can be the only producer of a branded registration inside sol.
  Both claims are readings of the rules, not observations of `tsc`. **Corrected by step 0c of the
  audit, compiled on 2026-09-15**: the first claim is now an observation of `tsc`. CTR-05's fill
  refusal was compiled against the real `execute_extension.ts:69-72` and the three satellite spellings
  under TypeScript 5.9.3 and the old workspace's 6.0.3, with 128 real sources in the program and zero
  errors from them, and it holds, with the qualification CTR-05's mechanism now carries about where the
  red lands. CTR-06's factory claim was not compiled and stays a reading, as does everything in CTR-07
  to CTR-09.
- **CTR-05's compiler half bites at the fill site, not at the declaration**, and the demand is routed
  partial. Three spellings survive a narrowed seam: an `any` in the annotation, a double cast to
  `ExtensionResult`, and a body that keeps the precise annotation and completes with a run captured
  from an enclosing invocation. The scan sees the first two. **Nothing sees the third**, which is
  demand 23's own failure sentence, and covering it needs a scope-sensitive AST rule this pass has
  not written. None of the three is forbidden by the measured lint config, whose 24 named files
  `00-foundation.md` section 5 records; reading those 24 as containing no satellite file is this
  pass's inference rather than section 5's measurement. **Corrected by step 0c of the audit, compiled
  on 2026-09-15**: the fill is where it bites for the ledger's spelling and for a subtype of
  `ExtensionRun`; for a field that keeps the branded return and drops or widens the run it bites in the
  body, and the second residue is any assertion to `ExtensionResult`, single or double, as CTR-05 now
  says.
- **CTR-05's compile failure can land outside the workspace.** In the shape the ledger measured, the four
  sites that fill a `runExtension` field are the satellite's own provider files, which a workspace
  typecheck sees. A host application that fills such a field is broken by CTR-05 in code no gate here
  runs, and that is a break with no red-first observation available to us.
- **All five of this document's new scans police source that may not live in sol.**
  `check-seam-redeclaration.mjs`, `check-error-codes.mjs`, `check-extension-registries.mjs` and
  `check-closed-record-keys.mjs` are written about satellite files, and `check-tenant-cache-reads.mjs`
  about one call site in `ai` and one in `reporting`. Each is declared to run across the workspace,
  the scope ABI-04 already establishes. Each is inert against a consumer that is not a workspace sibling,
  and whether AI and Conto share sol's workspace or consume a published sol is the open greenfield
  question. Until it is answered, these five are guards over first-party code and nothing more.
- **CTR-07's permanence column depends on an edit to `17-background.md`'s BGD-02**, which the routing pack
  quotes rather than deferring. If that edit does not land, the bundle carries two vocabularies over
  one axis, which is the defect demand 24's own ledger note predicts, and the fallback in section 8's
  decision 7 applies instead: ship the array with codes alone.
- **CTR-08's record clause forces two re-keyings today and no safety.** The two satellite maps go red on
  the landing commit, which is real work and no new guarantee, because while the type is closed a map
  keyed on it is already total. The clause's value arrives if the type is ever opened, so its corpus
  entry has to construct the state it guards and is the one entry in this document that cannot be
  planted by patching the shipped tree. **Corrected by the audit of 2026-09-14** (finding 7, compiled):
  the `Record` clause is dropped, because a `(string & {})` opening keeps a `Record` total and only a
  bare `| string` opening collapses it, so the scan's subject is now that bare opening on an exported
  vocabulary and it has four subjects in the old tree on its first run; the corpus entry plants a bare
  `| string` member, which the shipped tree can carry.
- **CTR-08's cost falls hardest on a consumer that is not a satellite.** `services/resilience_service.ts`
  in the package sol replaces decides the posture with `if (opts.policy === 'fail-open')` and throws
  in the else arm, read this pass rather than taken from the ledger. Widening to three members without
  the `switch` routes `fail-open-announced` into the throwing arm silently, so the switch is not
  tidiness, it is the difference between the widening being visible and being an R6 defect.
- **Whether `bentocache` can be built as an L2-only stack is now observed rather than read.** On
  `bentocache@1.6.1`, `CacheStackDrivers` makes both drivers optional, `CacheStack` builds its local
  cache only inside `if (drivers.l1Driver)`, every later use is optional chained, and one branch is
  written for `l2 && !l1`. The reading is of the compiled package in the monorepo sol replaces, so it
  is accurate for that version and is not a promise about a future one. A version bump that made an
  L1 mandatory would move CTR-09's mechanism from structural to an option flag, and that is what the peer
  range has to protect.
- **CTR-09's `shared-only` mode has no entrant that is live today.** The `cacheFor` site at
  `ai_provider.ts:230-238` is where the required mode argument lands, and it will choose the mode the
  store needs, which is not necessarily `shared-only`. The read the mode exists for was deleted by
  AI's IDN-01. Demand 48 is therefore routed partial, and the mode is deleted rather than tagged if the
  consuming wave does not arrive.
- **The four seam re-declarations across three files, and the six classes meaning "temporarily
  unavailable", are the ledger's counts, not re-derived.** Both are anchored to files and lines in
  `DEMANDS.md`, and this pass read the anchors rather than re-counting the corpus. Whether any of the
  nine registry subclasses already overrides `register` and skips the admission check was not measured
  at all. **Corrected by step 0c of the audit, compiled on 2026-09-15**: the seam count was re-derived
  and is three spellings plus one import, as CTR-05's statement now says; the six classes stay the
  ledger's count.

## 8. Open decisions owned by the user

1. **Does sol ship the adapters, or a separate package per adapter?** Recommended: sol ships them,
   behind optional peers. A package per adapter is five more publish targets to buy a boundary the
   lazy import already provides.
2. **Should the cache contract's boot announcement be an error in production?** A multi-pod
   deployment serving stale reads is a real correctness problem, and `isProductionNodeEnv` already
   exists in `/sdk`. Recommended: no, warn everywhere, because sol cannot know the deployment is
   multi-pod and refusing to boot a single-pod production app would be wrong. The doctor check is
   where this becomes actionable.
3. **Does `TenantQueue`'s fail-closed fire at boot or at first dispatch?** Recommended: first
   dispatch, as the plan says. A host that configures a queue and dispatches nothing in some
   deployments is a normal shape, and failing at boot would refuse it.
4. **Is `fail-open-announced` a third member of `FAILURE_POLICIES`, or an announce flag orthogonal to
   a two member posture?** CTR-08 assumes the first and ships a three member array, because
   `02-boundary.md`'s BND-03 already declares three and section 4 above already uses the third. Reopening
   this is not free: it changes CTR-08's array on the landing commit, every total map with it, and the
   resilience carrier's decision, which is the site the widening would otherwise break silently. The
   recommendation stands, and the cost is that every consumer gains a branch it must decide, which is
   the point rather than the price.
5. **Does CTR-05's `ExtensionRun` carry PLT-01's capability object, or does the capability travel beside it?**
   Recommended: one object. Both are minted per invocation by the same invoker, both are branded, and
   two handles mean two things a body can drop. `10-platform.md`'s honesty bound already flags that
   threading a capability through `executeExtension` was read and not compiled, and section 5 above
   makes that fact the thing which decides whether CTR-05 and PLT-01 are one commit or two.
   **Extended by step 0c of the audit, compiled on 2026-09-15**: it has been compiled, and the
   recommendation stands with two measured costs written beside it. First, one object is what makes
   PLT-01 depend on CTR-05's signature change, so this decision, and not the machinery, decides whether
   the two are one break: compiled apart they are two tokens in one statement at
   `authorizer_registry.ts:147` on two exports subpaths, and compiled together, with the capability on
   `ExtensionRun` and the deadline delegated to the unmodified invoker, they are one, both **Observed**.
   Second, it widens CTR-05's third residue from cancellation to trust: a body that completes with a run
   captured from another invocation now carries that invocation's capability object, so a trusted
   plugin's capabilities travel into an untrusted plugin's body, **Observed** to compile, and CTR-05's
   weak field says so. The minter stays a standalone function the invoker calls rather than becoming
   the invoker, because `10-platform.md`'s PLT-03 doctor has to mint a capability object to report on
   without running an extension, and the compiled shape keeps that possible. The decision itself stays
   the user's, as this section's title says.
6. **Does `FAILURE_POLICIES` ship in `/observability` beside the type, or in `/types` with the other
   closed vocabularies?** `CROSSWALK.md` lands `FailurePolicy` in `/observability`; `03-abi.md`
   section 3 describes `/types` as where contracts and closed vocabularies live. Recommended: both
   move to `/types`, since the array and its type must not be importable from two places, and a
   posture is a vocabulary before it is an observability concern. This is a one line change to the
   crosswalk input and it should be decided before the rename wave, not after.
7. **Does `SOL_ERROR_META` carry anything besides permanence?** Recommended: no, and not yet. An HTTP
   status column and a retry delay are both obvious and both would ship with no named reader in sol,
   which is the R4 shape at the exact moment it is cheapest to avoid. The moment an invariant owns a
   failure to response mapping, that document adds the column and its reader in one commit. If the
   BGD-02 derivation is judged too large for the wave, the fallback is a table with no columns at all,
   which is to say the array alone, and that still closes demand 24 on the letter of what it asks.
8. **Is `check-seam-redeclaration.mjs` extended with a scope-sensitive rule for the captured run?**
   Recommended: not in this wave, and not silently. The rule is decidable in principle, "inside a body
   whose parameter is an `ExtensionRun`, `complete` is called on the parameter this body received",
   and it is the only thing that would move demand 23 from partial to closed. It is an AST rule rather
   than a text scan and it has not been costed. Leaving it undone is acceptable; leaving it undone
   while the demand reads closed is not.
