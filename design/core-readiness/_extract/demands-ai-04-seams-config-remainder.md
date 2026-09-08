# Core demands: seams, config and boot (AI rails 11–14, 16–17, plus the Conto overlap)

I read `design/ai-rebuild/11-host-seams.md` end to end (it is the cross-rail seam enumeration and the
only document in the set that names core capabilities directly), then `12-conformance-and-guards.md`
sections 1–3 with K1 and K5 in full, `13-config-boot.md` sections 1–2 with B3, B4, B5, B6 and B7 in
full, `14-companion.md` sections 1–2, `16-images.md` sections 1–2 and `17-chat-retrieval.md`
sections 1–2 with R10; plus `08-cost-quota.md` §2 and Q2/Q4/Q5 for the worked example the brief
names. On the Conto side I read `04-extension-and-adoption.md` §1 and its honesty bound,
`10-testing.md` §7 and `14-execution-plan.md` §3, which is where Conto states its quota coupling.
Against the tree I read `packages/core/src/services/extensions/execute_extension.ts` in full,
`src/utils/signals.ts`, `src/services/quota_service.ts` (the `reserve` body and the
`QuotaReservation` declaration), `src/sdk/guard_audit.ts`, `src/sdk/contract_version.ts`,
`src/sdk/index.ts`, `src/internal.ts`, `src/services/index.ts`, `src/exceptions/index.ts`,
`src/providers/assert_config_bounds.ts`, `src/providers/numeric_config_fields.ts`,
`src/types/config.ts`, `tests/@architecture/contracts/numeric_fields_bounded.spec.ts`, the exports
map and `typesVersions` in `packages/core/package.json`, all four `api-extractor*.json` configs and
all four goldens in `packages/core/etc/`, and `scripts/check-api-report.mjs`,
`scripts/check-extension-contracts.mjs` and `scripts/check-satellite-config-wiring.mjs`. On the AI
side I read `packages/ai/src/gateway/host_deadline.ts` in full, plus the seam declarations and
re-declarations in `stream_extension.ts`, `cost_gate.ts`, `compliance/policy_engine.ts`,
`services/ai_audit_writer.ts`, `services/ingestion_offload.ts` and `providers/ai_provider.ts`.

Status was decided by reading the exports map, the barrel that names the symbol, and the goldens —
never from the design documents. Where a design claim and the tree disagreed I recorded the tree.

| # | What core must provide | Demanded by | Core anchor today | Status | Additive or breaking | Why the satellite cannot do it itself |
|---|---|---|---|---|---|---|
| 1 | `QuotaReservation` nameable from the entry point a host imports, not only from `/services` | `08-cost-quota.md` Q4 (D5-I4); Conto `14-execution-plan.md` §3 | declared `packages/core/src/services/quota_service.ts:101-110`; exported on `/services` at `src/services/index.ts:64-69`; **absent from the root barrel**, which exports `QuotaService` alone at `src/index.ts:85`, logged `ae-forgotten-export` at `etc/saas-tenancy.api.md:584` | `partially exists` | Additive | The type is minted by `QuotaService.reserve` and never constructed by a caller. The AI's `isCarriedReservation` (`packages/ai/src/services/ingestion_offload.ts:212-222`) is a 4-of-7 copy wrong in both directions; a satellite copy of a type whose declaration it cannot see is a guess by construction |
| 2 | A total parser for a `QuotaReservation` that crossed a serialization boundary, with the inert handle as a named member, shipped beside `reserve()` | `08-cost-quota.md` Q4 | absent. Belongs beside `quota_service.ts:482`; the inert handle is minted at `:509-517` and its semantics are written only in the docblock at `:93-100` | `absent` | Additive | The inert handle is `{ id: '', day: '', ttl: 0, op: false }` and means "nothing to enforce; settle and release are no-ops". That fact exists in one docblock in core. `isNonEmptyString(v.id)` at `ingestion_offload.ts:215` rejects it, so every async ingest for an unbudgeted tenant answers 202 and can never run. A satellite-side parser reproduces the guess in a new place |
| 3 | The `worstCase` precondition on `reserve` raised as a typed, code-carrying exception rather than a bare `Error` | `08-cost-quota.md` Q2 | `packages/core/src/services/quota_service.ts:494-498`: `const worst = Math.floor(worstCase)` then `if (!(worst > 0)) throw new Error(...)` | `exists but is wrong` | Additive (a subclass of `Error`) | The AI discriminates reserve failures by `error.code` at `packages/ai/src/gateway/stream_extension.ts:967-974`. Core's precondition throw carries no `code`, so it falls into that function's fail-closed default and a config bug is reported to the client as `rate_limit_unavailable`, a 503. The satellite cannot attach a code to an error it did not throw |
| 4 | `reserve` refusing a non-finite or above-`MAX_SAFE_INTEGER` `worstCase` | `16-images.md` §2, final paragraph ("can still drive `worstCaseMicros` past `Number.MAX_SAFE_INTEGER` and into `reserve`") | `quota_service.ts:494-498`. `Math.floor(Infinity) === Infinity` and `!(Infinity > 0)` is `false`, so `Infinity` passes the guard and reaches `String(worst)` at `:551` | `exists but is wrong` | Additive in practice (no config that boots today produces such a value) | The satellite can clamp its own estimate, but the number crosses into core's Redis Lua arithmetic and the hold ledger. A representability bound enforced by the caller is enforced only by the callers who remembered, which is the shape rail 11 exists to delete |
| 5 | A bare-safe, exported structural contract for the `reserve`/`settle`/`release` trio | AI `stream_extension.ts` `StreamQuota` + `cost_gate.ts` `CostQuotaRail` (the shape Q2 and Q4 both type against); Conto `14-execution-plan.md` §3, which plans a third copy and cites the AI's by file and line | absent as a contract. The class is `quota_service.ts:127`, exported as a value only on `/services` | `absent` | Additive | The `/services` barrel top-level-loads redis (`src/services/metrics_service.ts:1` imports `@adonisjs/redis/services/main`), so a module that must load in a bare unit runner cannot value-import `QuotaService`. The only way left to name it is to restate its methods, and the identical three-method shape now exists at `packages/ai/src/gateway/stream_extension.ts:47-52` and `packages/ai/src/gateway/cost_gate.ts:225-231`, with Conto's a third |
| 6 | `executeExtension`'s terminal classification exported as a function or a result type, rather than written to a span attribute and discarded | `11-host-seams.md` S4 (D3-I2), whose `HostCallFailure` is the closed union `caller_aborted \| seam_deadline \| seam_threw` | `packages/core/src/services/extensions/execute_extension.ts:142-150`, `classifyExtensionOutcome(error, signal)`, module-private, consumed once at `:134` | `exists but is not exported` | Additive | The classification reads `signal.aborted` on the composed signal core builds at `:107` and never hands back. From outside, a caller-abort and a seam throw are the same rejection. Core already computes the exact discrimination S4 needs and throws it away |
| 7 | The internal timeout controller aborting **with a reason** | `11-host-seams.md` S4; the whole point of its three-member failure arm | `execute_extension.ts:123`: `controller.abort()`, no argument | `exists but is wrong` | Additive | `attributeAbort` at `packages/ai/src/gateway/stream_extension.ts:989-999` returns `'timeout'` by elimination after ruling out its own three signals, with the comment "executeExtension's internal timeout aborted the fn signal". The AI's own `composeDeadlineSignal` aborts with `new Error('host_seam_closed')` at `packages/ai/src/gateway/host_deadline.ts:102` and its docblock at `:98-101` states the rule core is breaking. The satellite cannot set a reason on a controller it does not own |
| 8 | The composed signal aborted when the extension completes, not merely `clearTimeout` | `11-host-seams.md` S4's fail posture ("Racing a seam frees the request... It does not stop somebody else's code from running") | `execute_extension.ts:130-132` is `finally { if (timer) clearTimeout(timer) }` with no abort; the no-timeout fast path at `:109-113` has no `finally` at all | `exists but is wrong` | Additive | A cooperative `fn` that captured the signal at `:108` and kept working past the return holds a signal that can now never fire — the permanently-defused child the AI already fixed in its own copy and wrote up at `host_deadline.ts:60-78`. The satellite supplies `fn`; it does not own the controller or the `finally` |
| 9 | `ExecuteExtensionOptions` reachable without pulling the eager barrel, so a satellite seam is typed against the whole option set | AI's three `RunExtension` re-declarations; Conto `04-extension-and-adoption.md` §1, which requires an explicit `failOpen` on each of its seven surfaces | `execute_extension.ts:27-54`, seven members, exported as a type on `/services` only (`src/services/index.ts:79`) | `exists but is not exported` (bare-safely) | Additive | `packages/ai/src/gateway/stream_extension.ts:67-71` restates it as 3 of 7 (`label`, `timeoutMs`, `signal`) and drops `rateLimit`, `rateLimitKey`, `getRedis` and `failOpen` — the last being the member Conto's design says every one of its surfaces must set. Parameter contravariance means a seam typed against the copy can never be handed the fuller options, so the loss is permanent for that seam |
| 10 | A published `runExtension` seam type that a satellite cannot narrow into losing the signal parameter | `11-host-seams.md` S1 and S4 (a required signal in the signature, "by construction rather than by review") | absent as a published type. Core's own shape is `fn: (signal: AbortSignal) => Promise<T>` at `execute_extension.ts:70` | `absent` | Additive | `packages/ai/src/services/ai_audit_writer.ts:75` declares `runExtension?: <T>(fn: () => Promise<T>, opts: {...}) => Promise<T>` — no signal parameter — and `executeExtension` is assignable to it, so core aborts a signal the destination write was never handed. That is exactly the bug class S1 makes uncompilable at call sites, reintroduced one level up by the re-declaration. Four re-declarations exist: `stream_extension.ts:78-81`, `policy_engine.ts:54-57`, `ai_audit_writer.ts:75`, and the options type at `stream_extension.ts:67-71` |
| 11 | Core exception codes readable without a value import of the class | AI `classifyReserveError` (`stream_extension.ts:967-974`); the same pattern will be Conto's, whose seven surfaces all map provider errors | `static readonly code = 'E_TENANT_QUOTA_EXCEEDED'` at `src/exceptions/quota_exceeded_exception.ts:14`; `'E_DEPENDENCY_UNAVAILABLE'` at `src/exceptions/dependency_unavailable_exception.ts:30`. The classes are exported from `/exceptions`; the strings are static class members | `partially exists` | Additive | A `static readonly` is reachable only by importing the class as a value. A satellite that must classify without that import retypes the literal, as the AI does at `stream_extension.ts:969-970`, and a core rename then leaves both copies compiling and one of them silently wrong |
| 12 | Either an extension point on `NUMERIC_CONFIG_FIELDS`, or a declared boundary on the `numeric_fields_bounded` guard's corpus | `13-config-boot.md` B1 and B7 (the R4 family: a number validated, clamped, stored, documented and read by nothing) | registry at `src/providers/numeric_config_fields.ts`, enforced at `src/providers/assert_config_bounds.ts:55-61`; neither exported from any subpath. The coverage guard's corpus is exactly two files, `tests/@architecture/contracts/numeric_fields_bounded.spec.ts:20-23` | `partially exists` | Additive | `config.ai` is a member of `MultitenancyConfig` through the `SatelliteConfigRegistry` merge (`src/types/config.ts:29` and `:431`), so core's own claim that "EVERY numeric leaf in the config type is registered" (`numeric_config_fields.ts:10-12`) is true only of core's two files and silently excludes every satellite's merged block. A satellite cannot widen a core spec's file list, and cannot learn from outside that it is uncovered |
| 13 | `SatelliteConfigRegistry` nameable from the root entry point | Conto `14-execution-plan.md` §3 (moving `plans?: PlansConfig` onto it); AI `packages/ai/src/define_config.ts:1766` augments it through `/types` | `src/types/config.ts:29` (an empty interface), extended by `MultitenancyConfig` at `:431`; logged `ae-forgotten-export` in `etc/saas-tenancy.api.md` | `partially exists` | Additive | It is the declaration-merging seam every satellite must augment. A satellite cannot declare a merge target that the surface its host imports cannot name, and the golden records that the root surface cannot |
| 14 | `NON_SURFACE_CONTRACT_VERSIONS` derived from the tree rather than hand-listed | `12-conformance-and-guards.md` S5/D12-I1 ("a seam with no entry is a deferred row that must name a ticket, not a silent allowlist"); Conto `04-extension-and-adoption.md` §1, which says each new surface "needs... its row in `scripts/check-extension-contracts.mjs`" | the `Set` at `scripts/check-extension-contracts.mjs:134-148`; the meta-check that consumes it at `:213-233` scans every `packages/*/src/**` file for `export const *_CONTRACT_VERSION` | `exists but is wrong` | Additive to core's published surface (this is a repo script, not a published API) | All seven of the AI's host-config seam constants sit in that hand-maintained `Set` today (`packages/ai/src/types/{document_paginator,field_predicate,image_preparer,model_catalog,output_parser,reference_resolver,review_rule}.ts`). D12-I1's derived corpus produces new ones automatically, and each will red a repo gate until a human edits a file outside the satellite. The satellite cannot make a repo-level allowlist derive itself |
| 15 | `compareContractVersion` distinguishing "declared nothing" from "declared an older version" | `12-conformance-and-guards.md` K1 ("The asymmetry K1 turns on is the kernel's") | `src/sdk/contract_version.ts:27-35`: `undefined` returns `'warn'` and `declared < current` returns `'warn'`; `assertContractCompat` throws only on `'fail'` (`:88-99`) | `exists but is wrong` | **Breaking**: `ContractCompatLevel` is published on `/sdk` and pinned in `etc/saas-tenancy.sdk.api.md`, and the docblock at `:19-22` says the signature and messages are frozen by the `/sdk` ABI test | The three-member level is core's, and the two states K1 needs to separate are folded into one of its members. The AI works around it with `contractVersion ?? 0 < 2` at `ai_provider_registry.ts:74-86`, which is a fourth hand-rolled version comparison beside the four in `conformance.ts:44` that K1 exists to delete |

## Notes

### What I could not verify

- **The design's `runExtension` binding count.** `11-host-seams.md` §1 says four mechanism-B seams
  "reach it through the injected `runExtension` bound at `packages/ai/providers/ai_provider.ts:223`",
  which reads as one binding serving four. The tree has **four separate bindings**:
  `providers/ai_provider.ts:223`, `:366`, `:533` and `src/routes/operations/companion.ts:55`, plus a
  fifth direct `executeExtension(...)` call at `providers/ai_provider.ts:1075`. The four consumers
  the enumeration names (`policy_engine.ts:156`, `ai_companion_controller.ts:662`,
  `stream_extension.ts:475`, `ai_audit_writer.ts:613`) are correct. The consequence for row 10 is
  that four bindings, not one, would have to be re-typed.
- **What happens downstream of an `Infinity` `worstCase` (row 4).** I verified that core's guard
  admits it and that `String(worst)` reaches the Lua `eval` at `quota_service.ts:551`. I did **not**
  run the Lua and do not claim what Redis does with `"Infinity"`. The row stands on the admission,
  not on the consequence.
- **Whether the four goldens' coverage gap is deliberate.** `scripts/check-api-report.mjs:14-21`
  documents per-entry opt-in ("a package with no config is skipped, not failed"), so the absence of
  a golden for `/services`, `/signals`, `/internal`, `/exceptions`, `/types` and eleven other
  entries is a choice the script supports. I could not find a document stating that the choice was
  taken for these specific entries. Four of the twenty entries in `packages/core/package.json`'s
  exports map are goldened; the root golden alone carries **49 distinct `ae-forgotten-export`
  warnings**, `QuotaReservation` among them.
- **Whether the `/exceptions` barrel is bare-safe.** `packages/ai/src/gateway/access_gate.ts`
  value-imports from it and is a request-path module, which is evidence but not proof; I did not
  trace its transitive imports. Row 11 does not depend on this — it depends on the code strings
  being `static` members, which I read.

### Where the two designs demand the same thing in different words

- **Rows 1, 2 and 5 are one demand seen from two sides.** The AI reaches core's quota rail by
  restating its three methods twice (`StreamQuota`, `CostQuotaRail`) and by hand-rolling a shape
  check on its return value (`isCarriedReservation`). Conto's `14-execution-plan.md` §3 arrives at
  the same place independently and says so, citing the AI's own comment at
  `packages/ai/src/gateway/stream_extension.ts:45-48` — "structurally satisfied by core's
  QuotaService" — as the pattern it will copy. If each satellite gets its own answer, core ends with
  three structural interfaces over one class and two independent readings of the inert handle. This
  is the single most important merge in the table.
- **Row 9 is where the two designs would diverge in shape.** The AI's copy of
  `ExecuteExtensionOptions` has no `failOpen`; Conto's `04-extension-and-adoption.md` §1 makes an
  explicit per-surface `failOpen` a requirement of all seven of its surfaces. A shared option type
  settles it once; two copies means the AI's seams can never express the posture Conto's design
  treats as mandatory.
- **Row 14 lands on both.** The AI's S5 wants its seam corpus derived; Conto's §1 accepts the
  hand-maintained row as a cost ("because that guard already exists and already demands all four").
  Those are opposite readings of the same file, and only one can be right after both land.
- **Rows 6, 7 and 8 are one demand.** The AI needs core's `executeExtension` to answer "who ended
  this" — as a classification (6), as a reason on the signal (7), and by not leaving the signal
  undead (8). Conto's `10-testing.md` §7 leans on the same seam for its hang case ("no raw
  exception, no hang, no silence... that is what `executeExtension` with its deadline and
  `AbortSignal` buys"), which today it can only demonstrate by catching `ExtensionTimeoutError`.

### Demands that look like core's and are the satellite's, with the reason

- **`composeDeadlineSignal` / `raceDeadline` (`packages/ai/src/gateway/host_deadline.ts`) as a core
  export.** This is the most tempting row in the whole pass and I left it out. Core's
  `composeSignals` (`src/utils/signals.ts:15-20`) composes only; there is no timeout-to-signal
  helper in core, and `signals.ts:11-13` claims to be "the single `AbortSignal.any` composition
  point **in the kernel**" — a claim scoped to the kernel, which the AI's third composition point
  does not falsify. The satellite can build this and has, correctly, including the `dispose`-aborts
  lesson core has not learned (which is row 8, and that half **is** core's).
- **The AI's `fail()` config choke** (`packages/ai/src/validate_config.ts:164`, 244 call sites, one
  `throw`). Core has its own choke at `src/providers/assert_config_bounds.ts:34-38` emitting
  `guard.config_bounds`; the AI's emits `guard.ai_config_invalid`. Two chokes over two config
  subtrees with two guard ids is the correct shape, not drift. Only the bounds *registry* is a core
  demand (row 12), not the choke.
- **B5's `reasons` tuple narrowing `emitAiGuardEvent`.** `13-config-boot.md` explicitly places the
  narrowing "at the AI wrapper (`ai_guard_audit.ts:72`) without touching the kernel's
  `GuardEmitOptions`", and it is right to: core's `GuardEmitOptions.metadata` is deliberately an
  open `Record` (`src/sdk/guard_audit.ts:159-173`) shared by every satellite.
- **K5's `dispatch: false` transport and P2's count-only posture.** Both already ship. Core declares
  `dispatch?: boolean` at `src/sdk/guard_audit.ts:172` and honours it at `:309`, alongside the
  registry-level `dispatchPolicy: 'count-only'` at `:136` and `:309`. Both designs correctly call
  themselves first consumers rather than requesters.
- **`ISTHMUS_BUDGETS` contention between the AI's 30 `warn` guards and core's.** Not a demand:
  `createGuardAudit`'s docblock at `src/sdk/guard_audit.ts:247-248` states, and the body at `:254`
  confirms, that "each call gets its own windows, counters, dispatcher", so the AI's `warn` window
  is satellite-local. `14-companion.md` reads this correctly.
- **R10's erasure marks and R5's varchar bound** (`17-chat-retrieval.md`). Both live entirely in the
  AI's own Redis namespace and its own backoffice migrations. No core anchor exists and none should.
- **Everything in `16-images.md`.** Four invariants, all inside `packages/ai/src`. Its only core
  contact is the `MAX_SAFE_INTEGER` sentence, which is row 4.
- **P6's `RedisManager.subscribe` arity mismatch** (`14-companion.md` §2). The two- versus
  three-argument shape is `@adonisjs/redis`'s, not core's; core neither wraps nor re-exports it.

### One measured correction to the source material

`11-host-seams.md` §1 says core's `executeExtension` "composes the caller's signal with the internal
timeout controller before the no-timeout fast path". That is **true and I verified it**:
`src/services/extensions/execute_extension.ts:103-107` builds the controller and calls
`composeSignals([controller.signal, options.signal])` at `:107`, before the `if (!timeoutMs)` branch
at `:109`. The claim survives contact with the tree, which is worth recording because several of
that section's counts did not.
