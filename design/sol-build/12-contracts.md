# 12 Contracts: sol's own interfaces in front of five libraries

Core declares five hard runtime dependencies. Every one of the nine satellites declares zero and
resolves everything through peers, with the heavy ones optional. Core does not follow the discipline
it imposes on its satellites, and four of the five leak into its published signatures.

The extraction plan from 16 August is right about all of this, its coupling map is still exact, and
this document adopts its design with one correction and one addition.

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

**D1. Sol declares no runtime dependencies.**

*Statement.* `"dependencies": {}`. The five move to `peerDependencies`, four marked optional, `luxon`
required.

*Altitude.* Replaces four separate decisions about whether a given library is core's business.

*Mechanism.* A spec asserting the `dependencies` object is empty, plus `check-peer-ranges.mjs`
extended to the four optional peers, reusing its existing barrel-derived optional-versus-required
logic rather than adding a list.

*Why the pattern becomes inexpressible.* Adding a runtime dependency fails a spec, and the spec reads
`package.json` rather than a list of forbidden names, so a library nobody thought of is covered.

*Fail posture.* CI failure.

*Mutant.* Add any dependency: red. And the guard itself gets a mutant, because a previous session's
guard of this shape only passed its own control test on the second attempt.

*Additive or breaking.* Breaking for a host that relied on transitive resolution. Nothing is
published, so the blast radius is this repo.

**D2. Each library sits behind a sol interface with zero third-party imports.**

*Statement.* `contracts/<x>.ts` declares the interface and imports nothing.
`adapters/<x>_<lib>.ts` is the only file importing the library, behind a lazy `import()` with a
`.catch(() => null)`.

*Altitude.* Replaces per-call-site knowledge of which library is underneath, and it is what makes
D1's optional peers survivable at runtime rather than only at install time.

*Mechanism.* The two-file split, plus A3 from `03-abi.md`: a scan over every golden for identifiers
resolving outside sol's module graph. The allowlist starts with the current five leaks and only
shrinks, and this wave empties it.

*Why the pattern becomes inexpressible.* A published signature cannot mention a third-party type,
because the golden scan fails. The leak that `bentocache` has today would be caught at the point of
export rather than at the point somebody notices.

*Fail posture.* Per contract, per domain, in section 4. There is no global default.

*Mutant.* Return an `opossum` `CircuitBreaker` from a published method: the scan goes red.

*Additive or breaking.* Breaking. `getCircuit` returns a different type, and
`04-crosswalk.md` marks `TelemetryService`, `CircuitBreakerService` and `TenantQueueService` as the
three symbols that move **and** rename, so their consumers change the path, the name and the call
shape in one edit.

**D3. `luxon` is a required peer, permanently, and the argument lives beside the declaration.**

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

**D4. A missing optional peer degrades per a declared posture, and the posture is in the matrix.**

*Statement.* Each contract declares what happens when its library is absent, and each declaration is
a row in the policy matrix in `docs/architecture.md`.

*Altitude.* Replaces four independent judgement calls made at four adapter sites.

*Mechanism.* `02-boundary.md`'s B3: a `whenAbsent` field on the declaration and
`check-policy-matrix.mjs` failing when a declaration has no matrix row.

*Why the pattern becomes inexpressible.* A library cannot be made optional without someone writing
down what its absence means, in the place the project keeps policy.

*Fail posture.* Per contract, section 4.

*Mutant.* Add a fifth contract with no matrix row.

*Additive or breaking.* Additive.

## 4. The four postures

Each is a row in the matrix, and each is argued from what the wrong answer costs.

| Contract | Without the peer | Posture | Why |
|---|---|---|---|
| `TenantTracer` | a no-op tracer | **fail-open** | This is already what OpenTelemetry gives you with no provider registered. The change is that it becomes explicit rather than accidental. Losing a trace harms no data. |
| `TenantBreaker` | the existing `markers` | **fail-open** | The fast-fail path is already independent of opossum, so the protection survives. Only the statistics are lost. |
| `TenantCache` | an in-memory L1, no L2, no bus | **fail-open, announced at boot** | One pod stays correct. Several pods without a bus serve stale reads, which is a correctness problem the operator must be told about, so the degradation is announced once and loudly. |
| `TenantQueue` | a clear failure at the first `dispatch()` | **fail-closed** | Losing jobs silently is worse than not starting. The message names the `npm i`. |

The cache row is the interesting one and it is where the plan and this document agree for a reason
worth stating: fail-open with an announcement is a third posture, not a softer fail-open. The
announcement is the mechanism; without it this row would be a silent correctness downgrade, which is
exactly the R6 family `01-diagnosis.md` is about.

## 5. Fix order

Wave 0 (`03-abi.md`'s instrument) before anything here, because `bentocache`'s leak is invisible until
`/services` has a golden, and "we removed the leak" is unverifiable without a baseline showing it was
there.

Then, per contract, red first:

1. **Tracing first**, and with a genuinely red spec: a real `TracerProvider` asserting that a span
   from the telemetry service reaches an exporter. `@opentelemetry/sdk-trace-base` and
   `context-async-hooks` are already dev dependencies at the root. That spec does not exist today, and
   the D2 defect (a second copy silently losing every span) is invisible without it.
2. **Breaker second.** The safety net is that `hardening/circuit_breaker*.spec.ts` and
   `satellite_db_down.spec.ts` must pass **untouched**.
3. **Cache and queue third**, together, because they are the two that let `dependencies: {}` land, and
   landing that in the same commit is what makes D1's spec meaningful.

## 6. Acceptance

- Red first: a span from sol's tracer reaches a real exporter. Fails today because no such spec
  exists and the assertion has never been made.
- `dependencies: {}`, with a spec and a mutant on the spec.
- No golden contains an identifier from any of the five, except `DateTime` in `TenantModelContract`,
  which D3 declares permanent.
- **The bare-boot test**: sol without any of the four optional peers installed boots, resolves a
  tenant, routes a query, and degrades per section 4. Not `ERR_MODULE_NOT_FOUND`. This runs in the
  fault-injection tier and it is the acceptance criterion that actually decides whether this wave
  worked.
- `check-peer-ranges.mjs --self-test` green, with the four optional peers in its subject.
- `test:fault` shows no regression.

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
