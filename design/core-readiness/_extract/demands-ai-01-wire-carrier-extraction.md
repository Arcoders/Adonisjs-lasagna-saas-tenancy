# Core demands from the AI rebuild's wire / carrier / extraction group (D1, D2, D3)

I read `design/ai-rebuild/05-egress.md`, `04-carrier.md` and `06-extraction.md` end to end, and their
analyses `analysis/D1-wire-and-providers-final.md`, `D2-stream-spine-final.md` and
`D3-extraction-final.md` where a mechanism claim needed its reasoning. Everything below was then checked
against the tree rather than against the documents. In core I read `packages/core/src/utils/safe_fetch.ts`
whole, `src/utils/url.ts` around its two address predicates, `src/utils/signals.ts` whole,
`src/services/extensions/execute_extension.ts` whole, `src/services/doctor/types.ts`, `src/services/index.ts`,
`src/services/metrics_service.ts`, the `exports` and `typesVersions` maps in `packages/core/package.json`,
all four `etc/*.api.md` goldens with their four `api-extractor*.json` configs, and the guards
`scripts/check-api-report.mjs`, `scripts/check-safe-fetch-classification.mjs`, `scripts/check-publish-coverage.mjs`
and `packages/core/tests/@architecture/boundaries/no_raw_outbound_fetch.spec.ts` (70 `check-*.mjs` scripts
exist; I opened the four that could plausibly already cover a row). On the satellite side I read
`packages/ai/src/providers/base_provider.ts`, `openai_compatible_embedding_provider.ts`,
`src/services/residency_gate.ts`, `src/services/provider_circuit.ts`, `src/services/embedding_ingestion_service.ts`,
`src/gateway/stream_extension.ts`, `src/gateway/host_deadline.ts`, `src/validate_config.ts` and the
container wiring in `packages/ai/providers/ai_provider.ts`. I re-ran the three control greps `05-egress.md`
publishes and all three hold: `getReader()` appears in `packages/ai/src` at exactly `base_provider.ts:70` and
`embedding_ingestion_service.ts:544`; `maxBytes` and `content-length` return **zero** hits in
`packages/core/src/utils/safe_fetch.ts`, and `maxBytes` returns zero hits in the whole of `packages/core/src`.

| # | What core must provide | Demanded by | Core anchor today | Status | Additive or breaking | Why the satellite cannot do it itself |
|---|---|---|---|---|---|---|
| 1 | `SafeFetchOptions` accepts `maxBytes`, and the buffered branch stops accumulating and fails with a typed `SafeFetchError` when the response body crosses it. | `05-egress.md` W1 (D1-I1), named as a hard prerequisite by `04-carrier.md` §5 row 1 and by `06-extraction.md`'s opening paragraph | `packages/core/src/utils/safe_fetch.ts:624-634` builds `const chunks: Buffer[] = []` from `res.on('data', …)` and `Buffer.concat`s with no cap of any kind; the option bag is `safe_fetch.ts:63-124` | `absent` | Additive: a new optional field on `SafeFetchOptions` and a new failure code. `packages/ai/src/providers/base_provider.ts:27` types `deps.fetch` as `(url, opts: SafeFetchOptions) => Promise<Response>`, so the field reaches the satellite seam by naming, with no signature change | The accumulation happens inside `pinnedRequest`'s `res.on('data')` handler, before any `Response` object exists for a caller to wrap. And the satellite may not own a transport at all: `packages/core/tests/@architecture/boundaries/no_raw_outbound_fetch.spec.ts` walks **every** `packages/<pkg>/src` (`srcRoots()` at `:41-45`) banning bare `fetch(` and `node:http(s)` imports, with exactly one exemption, `core/src/utils/safe_fetch.ts` (`:26`). `OpenAICompatibleEmbeddingProvider.embed` reaches that branch because `#post` never passes `streaming`, so the whole body is resident before `await res.json()` at `openai_compatible_embedding_provider.ts:79` |
| 2 | The same cap honoured on the streaming branch, so a bounded body is the transport's property and not each caller's. | `05-egress.md` W1 (D1-I1) statement, in those words: "enforced on both the buffered path and the streaming path" | `safe_fetch.ts:617-622` resolves `new Response(Readable.toWeb(res) …)` and counts nothing. The streaming path is **not** bounded today, but core also does not accumulate on it: residency is whatever the consumer holds | `absent` | Additive at the type; behaviourally breaking mid-stream, because a body that used to end now errors after headers have already been handed to the caller | **This is the weakest row in the table and I am flagging it rather than dropping it.** The satellite *can* bound this branch and already does: `#drainBounded` (`packages/ai/src/services/embedding_ingestion_service.ts:541-580`) is a hand-rolled bounded reader that cancels in its `finally` at `:575`, and W1's own answer for the provider path is an AI-side branded source, not a core change. It is in the table because W1's statement demands it of core and because eight other `safeFetch` consumer modules across `billing`, `crypto`, `sso` and core's own `webhook_service.ts` carry no cap of any kind |
| 3 | A discriminant meaning "the cap fired" that a caller can branch on, i.e. a fifth member of `SafeFetchFailureKind` or an equivalent field. | `05-egress.md` W1 ("failing with a typed `SafeFetchError`"; `analysis/D1…:11` spells it `body_too_large`) read against W2 (D1-I2), whose transport arm is `Record<SafeFetchFailureKind, EgressVerdict>` | `safe_fetch.ts:137-145` is a closed four-member union, `refused / transient / tls / aborted`, and `SafeFetchError.kind` defaults from `retryable` at `:166`. None of the four means "too large" | `partially exists` — the class and its `code: string` exist; the *kind* taxonomy has no member for it | **Breaking, and deliberately so.** A fifth member reddens every total `Record` over the union, which is exactly the compile gate W2 is being written to install | The union is core's. W2's whole mechanism is totality over it, so the satellite cannot add the member locally and must not want to; the two halves of the same bundle collide here, and only core can reconcile them |
| 4 | `isLoopbackUrl` reachable from a published subpath. | `05-egress.md` W2 (D1-I2), which says `isLoopbackEndpoint` is deleted and "its one caller uses core's `isLoopbackUrl`"; and D1's known-uncaught **AI-D1-K3**, whose proposed scan requires that a hostname comparison "must import a classifier from core's url module" | Defined and module-exported at `packages/core/src/utils/url.ts:387`. `src/utils/url.ts` is **not** in the `exports` map (there is no `./url` and no wildcard), and `/safe-fetch` re-exports only `isInternalAddressLiteral` and `validateExternalHttpsUrl` (`safe_fetch.ts:18`). `/internal` re-exports `validateExternalHttpsUrl` and `validateResolvedHostIsPublic` (`src/internal.ts:85`). Repo-wide, `isLoopbackUrl` has exactly one consumer, `safe_fetch.ts:445` | `exists but is not exported` | Additive: one name added to `safe_fetch.ts:18`, or a new `./url` pair in `exports` **and** `typesVersions` | Node's exports gate blocks a deep import, so there is no reachable spelling of the symbol today. Re-deriving it needs `hostForms` (`url.ts:446`, exported from the module but unreachable for the same reason) and `classifyIpLiteral` (module-private). The satellite already has the copy written without them and the copy is the defect: `residency_gate.ts:104-114` hand-rolls `host === 'localhost' \|\| host === '::1' \|\| host === '127.0.0.1' \|\| host.startsWith('127.')`, which `https://127.0.0.1.attacker.example/v1` walks through under `mode: 'local-only'` |
| 5 | The address predicate core publishes to satellites must not be, by default, the one that answers true for RFC1918 — either by publishing its narrower sibling beside it or by warning at the import site. | `05-egress.md` §4, "the near miss the whole bundle keeps", and `analysis/D1…:231` | `safe_fetch.ts:18` publishes `isInternalAddressLiteral` and nothing narrower. Its own docblock is accurate and says so plainly (`url.ts:266-273`: "loopback **or a private range**"), and `:275-278` returns `INTERNAL_ADDRESS_CODES.has(classified)` | `exists but is wrong` — wrong as a *published selection*, not wrong as a function | Additive | The satellite imports exactly what the subpath offers: `packages/ai/src/validate_config.ts:2-5` already imports `isInternalAddressLiteral` and `validateExternalHttpsUrl` from `/safe-fetch`. It cannot change which symbol core re-exports there. See the notes: this row is core's defect even though the satellite's own review is what caught it |
| 6 | An api-extractor golden over every published entry point, so a type that is reachable through a subpath is nameable and its movement is gated. | The worked example is `08-cost-quota.md`'s `QuotaReservation`; this group needs it because W1 and W3 both move `/safe-fetch`'s published surface (a new `SafeFetchOptions` field and a new `SafeFetchFailureKind` member) and no gate would see either | Four configs — `api-extractor.json` (`.`), `.mixins`, `.plugin`, `.sdk` — against **twenty** entries in `packages/core/package.json`'s `exports`. `/safe-fetch`, `/signals`, `/services`, `/types`, `/internal` and eleven others have no golden. `scripts/check-api-report.mjs:18-21` states the per-entry opt-in: "a package with no config is skipped, not failed". `etc/saas-tenancy.api.md:584` carries the `ae-forgotten-export` warning for `QuotaReservation` | `partially exists` | Additive | A satellite cannot add an api-extractor config to core's package folder. Verified nuance on the worked example: `QuotaReservation` **is** nameable through `/services` (`src/services/index.ts:67`) and `packages/ai` does name it, type-only, at three sites. What is missing is the golden over `/services`, so the type moves ungated, and the warning in the `.` golden is the only visible trace |
| 7 | `executeExtension` and `ExtensionTimeoutError` importable as **values** without eagerly loading `@adonisjs/redis`. | `04-carrier.md` C4 (D2-I4). **Undeclared as a core demand**: `analysis/D2…:26` and `:87` both conclude "Core is not touched", and the workaround they leave behind is the shape this pass exists to find | `src/services/index.ts:78-79` exports them; the same barrel exports `MetricsService` at `:62`, whose `src/services/metrics_service.ts:1-2` are top-level `import redis from '@adonisjs/redis/services/main'` and `import db from '@adonisjs/lucid/services/db'`, both of which top-level-`await` `app.booted(…)` | `exists but is wrong` | Additive: a narrow subpath, or a `./services/extensions` entry in `exports` + `typesVersions` | The barrel is core's. The satellite's only move is the one it made, and it is a re-declared predicate over a core class: `stream_extension.ts:101` declares `isTimeoutError?: (error: unknown) => boolean` as an **optional** injected dep, and `:390` defaults it to `() => false`. Production supplies it correctly at `packages/ai/providers/ai_provider.ts:367` (`error instanceof ExtensionTimeoutError`) because `providers/` loads under an Ignitor, but every `src/`-side construction silently classifies a core timeout as a plain provider error. Three separate docblocks in `packages/ai/src` (`stream_extension.ts:2-5`, `cost_gate.ts`, `idempotency.ts`) name the eager-Redis load as the reason |
| 8 | A `DoctorCheck` return that can distinguish "I checked and found nothing" from "I checked nothing". | `05-egress.md` W8, whose N=0 arm it calls an honest weak mechanism; and D1's known-uncaught **AI-D1-K5**, which names the fix as "a repo-wide contract change in core's doctor surface" | `packages/core/src/services/doctor/types.ts:93`: `run(ctx: DoctorContext): Promise<DiagnosisIssue[]> \| DiagnosisIssue[]`. Exported through `/services` (`src/services/index.ts:213`) | `exists but is wrong` | Breaking for every implementor of `DoctorCheck` (core ships at least a dozen under `src/services/doctor/checks/`, and `06-extraction.md` §1 counts fourteen factories in `packages/ai`) | The return type is core's and it is what both packages' checks satisfy. A satellite-local convention cannot make `return []` unwritable; W8 concedes this and buys a narrow scan instead, `scripts/check-ai-doctor-nonempty-verdict.mjs`, which D1 itself records as blind to `.map`, `.forEach`, `for (let i…)` and an early `if (!list.length) return []` |

## Notes

### What I could not verify

- **Why `packages/ai/src/gateway/host_deadline.ts` exists at all rather than calling core's `executeExtension`.**
  Its docblock (`:1-17`) argues for one copy of a deadline and never mentions core. `executeExtension`
  already races (`execute_extension.ts:127`), already composes the caller's signal
  (`:107`, through core's own `composeSignals`), and already aborts on the timeout (`:123`). The most
  likely reason is the eager-Redis load in row 7 — `host_deadline.ts` is imported by `src/` modules that
  must stay unit-loadable — but no comment says so and I did not run anything, so I am recording the
  duplication as a fact and the reason as unverified.
- **Whether any core spec already pins the buffered-branch behaviour.** I read the guard scripts and the
  one architectural spec that names `safe_fetch.ts`; I did not enumerate `packages/core/tests/` for a
  behavioural spec over `pinnedRequest`'s body handling, so "no core spec asserts a body cap" is inferred
  from the zero `maxBytes` hits in `src`, not from reading the test tree.
- **Every mutant, red-guard and green-spec claim in the three documents.** The documents say plainly in
  their own honesty bounds that none was verified by planting the mutant and watching a run, and neither
  did I. Nothing in this table rests on one; where a document's *mechanism premise* about core was
  checkable I checked it, and two failed (below).

### Two mechanism premises about core that did not survive the tree

- **`05-egress.md` W2 and `analysis/D1…:71` both say `isLoopbackUrl` is imported "from the same core url
  subpath `validate_config.ts:3` already uses".** There is no core url subpath. `validate_config.ts:2-5`
  imports from `/safe-fetch`, and `/safe-fetch` does not re-export `isLoopbackUrl` (`safe_fetch.ts:18`).
  As written, W2's residency arm does not compile. That is row 4, and it is the reason the row is
  load-bearing rather than cosmetic.
- **The near miss in `05-egress.md` §4 has a core root and I can name it.** The review's account is that a
  first draft reached for `isInternalAddressLiteral` and would have admitted every RFC1918 endpoint under
  `mode: 'local-only'`. Core's naming is not what caused that, and core's documentation is not either:
  `url.ts:266-273` states "loopback **or a private range**" in the first sentence of the docblock, which
  is as clear as a docblock gets. What caused it is core's **publication choice**. The only address
  predicate a satellite can reach is the wider one, the narrower one is unreachable through any subpath,
  and `safe_fetch.ts:14-17` argues on the re-export line itself that a caller "validating a declared
  origin at boot has to reach the same verdict the transport reaches at call time" — which is precisely
  what the AI package was doing when it reached for the wrong verdict. A careful reader chose the wrong
  function because it was the only function. That is a core defect, and it is row 5.

### Where the two satellite designs demand the same thing in different words

- **Running host-supplied code under a deadline that races rather than only cancels.** Conto answers this
  with core: every one of its seven extensible surfaces is "executed under `executeExtension` (deadline +
  `AbortSignal` + explicit `failOpen`)" (`conto-universal-monetization/04-extension-and-adoption.md:17-18`),
  and `10-testing.md:222` calls `executeExtension` "the only thing that demonstrates" the hostile-extension
  suite. The AI bundle answers the same question with a second implementation: `05-egress.md` W4 builds
  `callHostSeam({ scope, name, timeoutMs, run })` over AI-local `raceDeadline` and `composeDeadlineSignal`
  (`host_deadline.ts:27`, `:80`), and `06-extraction.md` X2 renames that pair into `runHostCallback` with a
  three-member cause union. Neither AI document names `executeExtension` anywhere. If both bundles ship as
  written the repo has two host-callback deadline seams with different fail postures and different cause
  vocabularies, which is the condition core's own `signals.ts:11-13` says it exists to prevent for signal
  composition. This is one decision and it should be made once, in core, before either bundle is executed.
- **A unit-loadable path to core's runtime seams.** Row 7 is AI's version. Conto's invariant 11
  (`08-invariants.md:41`) scans that "no `executeExtension`" appears under `src/ledger/`, which means Conto
  value-imports it elsewhere in its own `src/` and will meet the same barrel the moment it wants a unit
  spec over that module. Neither design states it as a core demand; both are shaped by it.

### Demands I checked and left out, with the reason

- **`executeExtension`'s `if (!timeoutMs)` (`execute_extension.ts:109`), which takes the identical untimed
  path for `undefined`, `0` and `NaN`.** This is a real core precondition that is not catchable, and
  `04-carrier.md` C4 restates it. It is not a row because the satellite closed it inside its own package
  and the analysis says so in terms (`analysis/D2…:26`, `:87`): a branded `StreamTimeoutMs` minted only by
  `resolveStreamTimeoutMs`, whose range excludes both, "Core is not touched". Worth carrying into the later
  design session anyway, because Conto now depends on the same seam and will have to re-derive the same
  defence, and because `ExecuteExtensionOptions.timeoutMs` is a bare `number?` (`:30`) for every other
  caller.
- **A total mapping over `SafeFetchFailureKind`.** W2 wants `Record<SafeFetchFailureKind, EgressVerdict>`.
  The union is closed, four-member, and already exported from `/safe-fetch` (`safe_fetch.ts:137-145`), so
  the record compiles and forces today. Nothing is needed from core except row 3's reconciliation.
- **A repo-wide guard on `SafeFetchError` classification.** `scripts/check-safe-fetch-classification.mjs`
  already ships, is derived from `git ls-files` rather than a package prefix (`:79-91`), already exempts
  only `packages/core/src/utils/safe_fetch.ts`, and already states in its own header (`:18-24`) that its
  count rule is a floor and that the sharp AI-specific rule lives in
  `packages/ai/tests/@architecture/boundaries/ai_pin_refusal_is_not_a_class_check.spec.ts`. W2's extension
  of it is an extension of a live guard, not a core gap.
- **A provider circuit breaker.** `packages/ai/src/services/provider_circuit.ts:19-24` opens by arguing
  that core's `CircuitBreakerService` "is not this and never was: its probe is `SELECT 1` against the
  tenant's Postgres". I read both and the argument holds. W3's branded `ProviderAdmission` is entirely the
  satellite's.
- **A distinguishable reason on core's timeout abort.** `execute_extension.ts:123` calls
  `controller.abort()` with no reason, while its sibling `onRequestDisconnect` aborts with
  `new Error('client_disconnect')` (`signals.ts:55`) and AI's own `composeDeadlineSignal` aborts with
  `host_seam_closed` (`host_deadline.ts:102`). I built a demand out of this and then withdrew it: the
  satellite distinguishes core's timeout by catching `ExtensionTimeoutError` outside the `fn`
  (`stream_extension.ts:487`, `:902`, `:906`), not by reading a reason, so it can do it itself.
  Related and left as an observation rather than a claim: `attributeAbort`'s `'timeout'` fall-through at
  `stream_extension.ts:998` looks unreachable from its only call site, because `:480` guards on
  `run.composed?.aborted` and `run.composed` is `composeSignals` over exactly the three signals
  `attributeAbort` then tests (`:663`). That is an AI-side matter for `04-carrier.md` C8 and not a core
  demand.

### One demand that belongs to the satellite, stated because it looks like core's

`06-extraction.md` X4 gives `deepSanitize` and `deepFreeze` a required branded `WalkDepth`. There are two
`deepFreeze`s in this repo: the satellite's (`packages/ai/src/gateway/ai_extract_controller.ts:1889`) and
core's (`packages/core/src/config.ts:17`, applied at `:84` to host-supplied config). Both recurse with no
depth parameter. X4 repairs only the satellite's, which is correct: core's is module-private, is not
exported from any subpath, and is not on any path X4 names. It is worth one line in a later core pass on
its own merits — a deeply nested host config reaches it through `setConfig` — but it is not a demand this
group makes, and folding it in here would be inventing one.
