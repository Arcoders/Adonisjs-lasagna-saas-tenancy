# D7-compliance-erasure (final)

## Headline

The diagnosis is unchanged; four of the seven mechanisms were re-built because they claimed
inexpressibility they did not have. The largest change is D7-I3: the first design filed each
capability into one of three declared sets, and the reviewer showed that `HOST_EVIDENCED` was an
absorbing member — one line reproduces #1001 under the new guard. There are no longer three sets
and no second filing decision at all: there is ONE decider table keyed on the ids the manifest
itself marks decidable, `decidedBy` becomes a required field whose value is fixed to `'library'`
on the `kind: 'enforce'` arm of a now-discriminated `CapabilityDescriptor`, and `extraction.body.dlp`
is decided by the report because it is `enforce`, not because someone filed it correctly. Second,
D7-I1's resolver type is dead — `async () => false` typechecks and is this repo's own idiom, eight
times in one golden spec — and is replaced by a branded reading whose *asserting* members
(`registered` / `none`) have a sole constructor while the honest `unlooked` member stays free to
write, so degrading truthfully is cheap and forging an absence does not compile. Third, D7-I7's
`onHeld` policy was a parameter dressed as a type, and the answer is not a better parameter: the
lease is removed from the erasure's control flow entirely, so "you may not erase" is not
expressible on either path. Four findings are rebutted with evidence and each rebuttal changed the
design — most consequentially, the cross-domain objection that `extractionBodyInspected` is false
forever is refuted by what D3 actually landed on (D3-I1 routes the DLP window through the payload),
which dissolves open decision 3 and re-points a fix-order row from D2-I1 to D3-I1.

## Findings ledger

| # | Reviewer finding (short) | Accepted / Rebutted | What changed, or the evidence that refutes it |
|---|---|---|---|
| 1 | D7-I1: `offsiteReplication: () => Promise<boolean>` is satisfied by `async () => false`; the thunk-of-a-literal is the house idiom (`ai_generated_matrix_golden.spec.ts:89,110,128,151,164,177,189,205`) | **Accepted** | Verified: eight occurrences, all `offsiteReplication: async () => false`, plus a ninth at `:228` (`async () => registered`). The resolver type is withdrawn. The field's type becomes `DestinationReading = {kind:'registered',count} \| {kind:'none'} \| {kind:'unlooked',detail}`, a `unique symbol`-branded union whose `registered`/`none` members are minted ONLY by `readAuditDestinations(registry)`. `async () => false` has no replacement spelling that compiles; `{kind:'unlooked'}` is freely constructible and is the honest degradation. |
| 2 | D7-I1: a brand is defeated by one `as`, and must accommodate the literal `ReportPosture` constructions in `attest.ts:203-213`, `behavior_extraction_dlp_posture_capability.spec.ts` and `security_ai_policy_cannot_widen_residency.spec.ts` | **Accepted on the cast; REBUTTED on the accommodation** | The cast half is right and the scan is now half the mechanism, not decoration (`check-ai-posture-reading-minted.mjs`, shaped on `check-ai-invariant-14.mjs` including its anti-inert clause). The accommodation half is wrong: `grep -rn "ReportPosture\|reportPosture" packages/ai/{src,tests}` returns 12 hits in 5 files, and the ONLY literal construction of a `ReportPosture` tree-wide is `attest.ts:205` (`PROBE`) — which D7-I3 deletes. Both named specs build a **`DeployPosture`** literal (`behavior_extraction_dlp_posture_capability.spec.ts:27-37`, `security_ai_policy_cannot_widen_residency.spec.ts:14,47`), not a `ReportPosture`. Control: the same grep finds `PROBE` and both `reportPosture` call sites in `src/services/`, so it reaches both trees. **What changed**: the brand ships on the full reading with zero spec accommodation and zero `.d.ts` ripple — and the cost the review did not name is that branding a `DeployPosture` FIELD would break those two `DeployPosture` factories, which is why the extraction half of D7-I1 is now an honest weak mechanism rather than a brand (row 3). |
| 3 | D7-I1: the parity mutant is inert — `composeOutputGate` pushes an inspector for `redactOutput` alone, and for the protected config both sides read true while zero detectors see the extraction answer | **Accepted** | Verified at `output_gate.ts:71-72` (`detectors.length > 0`) and `:80-89` (`if (options.redactOutput)` pushes independently), so "an inspector was pushed" is the wrong oracle. The parity spec is deleted. Two things replace it: the derivation calls the exported `outputDlpEngaged(dlp)` that `output_gate.ts:71` already computes (one owner of the predicate), and the oracle becomes **behavioural** — a real extraction whose answer carries a detectable value must come back masked, which is only observable because D3-I1 puts the answer on the gate's output path. And per the brief's own lesson, a brand here would force a shape and not the derivation, so the extraction clause is labelled an honest weak mechanism in those words. |
| 4 | Coverage audit / strongest objection: D7 defers `extractionBodyInspected` to D2-I1, but D2-I1 is a size-measurement invariant that never routes `toolCall` through an inspector, so the honest value is `false` **forever** | **Accepted on the prerequisite; REBUTTED on the permanence** | The prerequisite was misnamed and the row is rewritten. But the permanence claim is refuted by what the sibling domain landed on: **D3-I1 (final)** states that "`boundedFragmentGate`, `composeOutputGate` and `FragmentPipeline.validate` take a `MeasuredFragment` so the bound and the DLP window read the payload rather than `data`" (`D3-extraction-final.md:64`), and D3's own coverage row for `ai_extract_controller.ts:1144` says "the masking half is now real, because the answer is the gate's output" (`:191`). The reviewer read D2's final and not D3's. **What changed**: fix-order row 2 now names D3-I1; **open decision 3 is withdrawn** — after D3-I1 a deployment with `inspectBody: true` and detectors genuinely inspects and reports `true`, so the only config whose report flips is `detectors: []`, which is the correction, not a mass 403. |
| 5 | Coverage audit: `ai_compliance_controls.ts:141` is covered by the mutant, not by the mechanism | **Accepted** | Subsumed by row 1: after the branded reading, `offsiteReplication: false` and `async () => false` both fail to compile at that line, and the injected-resolver spec is now the second line rather than the only one. |
| 6 | D7-I2: `readReplicationLag` has three paths and four states — a configured sink whose replicate job never ran, or a deployment with no committed rows, yields `{kind:'measured', lag:0}` and earns the receipt sentence | **Accepted narrowed; the stated mechanism is REBUTTED** | The "replicate job has never run" half is refuted at `ai_audit_reader.ts:382-395`: `readReplicationPositions` is a LEFT JOIN of `MAX(seq) AS head_seq` against `COALESCE(c.last_replicated_seq, 0)`, and its own docblock says "tenants that have never replicated appear with `replicatedSeq: 0`". So a never-run replicator over a tenant with committed rows yields `lag = headSeq > 0`, not 0. The genuine residue is narrower and real: `worstReplicationLag([])` returns `0` (`audit_replication.ts:164-171`) and `positions` is empty only when the audit table holds **no committed rows at all**. **What changed**: `ReplicationReading` gains a fourth member `{kind:'nothing-committed'}` rather than a general rework of `measured`, minted from `positions.length === 0`, and `attest.ts`'s arm for it says the chain is empty rather than that every row is confirmed. |
| 7 | D7-I2: anchor slip — `define_config.ts:1306` is the `onMatch?:` field; `AiDlpAction` and `AI_DLP_ACTIONS` live in `constants.ts` and are already public surface (`index.ts:27`) | **Accepted** | Verified: `index.ts:27` exports `AI_DLP_ACTIONS`; `constants.ts` holds the type. Anchors corrected throughout. It matters for the "additive or breaking" read: the vocabulary is already published, so only the `output.dlp` **param** is a manifest change. |
| 8 | D7-I3: inexpressibility fails — `HOST_EVIDENCED` is an absorbing member; appending an id satisfies rule 5 in both directions, compiles, and reports `info` forever | **Accepted — invariant rebuilt** | The three declared sets are gone. `decidedBy: 'library' \| 'host'` becomes a **required field on `CapabilityDescriptor`**, and the descriptor becomes a discriminated union on `kind` whose `'enforce'` arm types `decidedBy` as the literal `'library'`. `extraction.body.dlp` is `kind: 'enforce'`, so filing it as host-evidenced is a type error, not a one-line append. The residual escape — an `attest`-kind capability the library could decide, filed `'host'` — costs a `hostResponsibility` sentence naming whose job it is, and is carried in Known-uncaught rather than claimed shut. |
| 9 | D7-I3: rule 5's `boundAt` half carries no signal — 16 attest descriptors, all naming `attest.ts`, 9 with no arm | **Accepted** | Verified by the reviewer's own counts and by the manifest. The `boundAt` half is not kept as written: after the rebuild, every `decidedBy: 'library'` descriptor names `boundAt: 'src/compliance/deciders.ts'`, so the existing rules 1-2 ("the id appears in its `boundAt` file") regain signal for exactly the set they are checked over, and `attest.ts` stops being named by anything it does not decide. |
| 10 | D7-I3: rule 5 has to regex-parse `HOST_EVIDENCED` out of source; `npm run check` spawns `execFileSync(process.execPath, [guard])` with no tsx | **Accepted** | Verified at `scripts/check.mjs:85` and its header `:3-5`. The rebuilt rule parses `decidedBy:` out of the manifest the same way `parseManifest` already parses `kind:` and `boundAt:` (`check-ai-invariant-12.mjs:75-85`), and the decider keys the way `parseDeciders` already does (`:90-97`). Both halves are source scans over data literals, and I say so rather than implying a type. |
| 11 | D7-I3: the three-set taxonomy drops the `kind` dimension; "shared by `evaluateEgress` and `attestCapability`" is only true of the enforce∩posture subset, since `evaluate.ts:139` skips non-enforce descriptors | **Accepted — invariant rebuilt** | Verified at `evaluate.ts:139` (`if (descriptor.kind !== 'enforce') continue`). There is now ONE table, `CAPABILITY_DECIDERS: Record<DecidedCapabilityId, Decider>`, and `kind` keeps its only job — whether a failing requirement refuses traffic. The gate keeps the `kind !== 'enforce'` filter; the report does not apply it. A decider whose verdict needs request facts receives `facts: null` from the report path and returns `{kind:'undecidable'}` explicitly, which is a written arm rather than a filing decision. |
| 12 | Coverage audit: "assert set equality against the DECLARED complement" is what makes the guard bypassable | **Accepted** | Same defect as row 8; the complement is no longer declared anywhere. Set equality is now against a field on the descriptor whose value the type system constrains for every `enforce` id. |
| 13 | D7-I4: `wouldRefuseBy` would have **zero** consumers; the compensating claim that it is rendered in the golden matrix is false | **Accepted** | Verified: `residency_gate.ts:230-245` (`judgePolicy`) reads `decision.allowed` and `decision.refusedBy[0]` and returns a string; the decision object dies there. `generateComplianceControls` never builds a `ComplianceDecision` — it calls `attestCapability` per requirement at `generated_controls.ts:113-121`. **What changed**: the invariant now names a sink that exists in this repo's rails — `guard.ai_advisory_would_refuse` plus an `ai_advisory_would_refuse` counter, emitted by a new `rehearsePolicy()` beside `judgePolicy` in `residency_gate.ts`, carrying the obligation id, capability and reason in the metadata exactly as `guard.ai_residency_denied` (`ai_guard_registry.ts:380-393`) already does per refused request. `wouldRefuseBy` has one production consumer on day one. |
| 14 | D7-I5: the rebuilt guard is not runnable — a `.mjs` guard cannot import `purge_plan.ts` — and it contradicts the "already ships: extend its depth" row | **Accepted** | Both halves verified (`check.mjs:85`, and the "already ships" row as written). The mechanism no longer says "imports". `check-ai-purge-covers-stores.mjs` keeps its stub-discovery and written-decision halves untouched and replaces ONLY its `purged`-claim test: instead of grepping `purgeTenant`/`autoPurge` method bodies for a quoted step name (`:248-265`), it parses the `AI_PURGE_STORES` data literal by regex — the `parseDeciders` technique — and checks that each `{kind:'purged'}` table names a descriptor whose `requires` chain terminates. That is deeper than today and does not need a build. The typed reachability proof moves to `tests/@architecture/boundaries/ai_purge_plan_is_total.spec.ts`, which runs under tsx and CAN import the module. |
| 15 | D7-I5: the totality assertion has no fail posture, and `autoPurge`'s outer `catch` calls `#autoPurgeFailed(tenant, trigger, [])`, degrading the payload to `failed: 'unknown'` | **Accepted** | Verified at `ai_compliance_service.ts:313-317` and `:471-478`. There is now **no assertion to swallow**: the runner is a `for` over the plan that emits exactly one `PurgeStep` per applicable descriptor, so `steps.length === plan.length` holds by construction rather than by a check that can throw. Separately, `steps` is hoisted above the `try` so the outer catch reports what actually ran — a one-line change that removes `'unknown'` from the guard payload's reachable values. |
| 16 | D7-I5: `requires` is a single step name, so a store with two preconditions is not expressible | **Accepted** | `requires: readonly PurgeStepName[]` (empty array for the unconditioned stores). Costs nothing and removes a shape the table could not express. |
| 17 | D7-I6: the mutant is inert against the likeliest regression — `run()` stops calling `parsePurgeIntent` — and mutant (b) needs the ace harness mutant (a) was designed to avoid | **Accepted — mechanism rebuilt** | A pure-function spec cannot see wiring, and the fix is not a third spec: `AiComplianceService.purgeTenant/purgeUser/purgeSource` are collapsed into one `purge(intent: PurgeIntent, opts)`. `PurgeIntent` is a `unique symbol`-branded discriminated union minted only by `parsePurgeIntent`. Reinstating `const scope = this.principal ? 'user' : …` yields a plain string with nothing to pass it to, and every existing call site of the three old methods fails to resolve — the catalogue's "renaming the symbol" construct. Verified the blast radius is in-package: `grep -rn "compliance\.purge(Tenant\|User\|Source)"` over `packages/ai/{src,providers}`, `examples`, `apps` returns exactly three hits, all in `tenant_ai_purge.ts:132,134,136`. |
| 18 | D7-I7: `onHeld` is a **parameter**, not a property of the path; the invariant's own second mutant writes the code it calls unwritable, and it is not labelled guard-backed | **Accepted — invariant rebuilt** | The reviewer is right and a better parameter is not the answer. The lease is removed from the erasure's control flow: `#run`'s `lock === 'held'` early return (`ai_compliance_service.ts:329-338`) is **deleted**, along with the fabricated `steps: [{step:'epoch', status:'skipped', code:'purge_in_progress'}]` it returned — a summary row naming a step nothing planned. Nothing between either entry point and the deletes reads a lease, so "you may not erase" is not expressible on either path, with no policy word to edit. The lease governs only the once-per-erasure emission. Named cost: two concurrent operator purges now both do the work instead of one printing "already running"; every delete is idempotent and the duplicate is visible as `emission: 'deduped'`. `behavior_ai_compliance_service.spec.ts:311-317` (asserting `steps[0].code === 'purge_in_progress'`) must go RED and be amended. |
| 19 | Missed: `attestCapability(id: string, …)` is unbranded, and `generated_controls.ts:115`'s `resolved?.id ?? requirement.capability` can hand it an arbitrary host string for an honest-looking `info`, with no counterpart to `evaluate.ts:128-137`'s refusal | **Accepted** | Verified at `attest.ts:32` and `generated_controls.ts:114-115`. Folded into D7-I3: the decider entry point takes `CapabilityId`, so the `??` fallback stops compiling and the author must branch on `resolved === undefined`. That branch renders the report's missing second line — an unresolvable cited id becomes an `action-needed` control naming the unknown capability, mirroring the gate's `unknown_capability` refusal rather than an `info` that reads like a considered verdict. |
| 20 | Missed: `replicationLag` stays optional — `reportPosture`'s extras default it to `null` with an approving comment (`posture.ts:44-49`), and `GeneratedControlDeps.replicationLag?` is optional too (`:47`, consumed at `:111`) | **Accepted** | Verified verbatim, including the `deps.replicationLag ? await deps.replicationLag() : null` at `:111`. Both become **required**, and the type they are required at is the branded `ReplicationReading`, so "the caller did not look" has to be spelled `{kind:'unlooked'}` and cannot be reached by omission. This is the fail posture the first design claimed and enforced on only one of the two facts. |
| 21 | Missed: the lag-0 fourth state | **Accepted narrowed** | See row 6; the union gains `{kind:'nothing-committed'}`. |
| 22 | Missed: `check-docs-code.mjs` is not in `npm run check`, so D7-I1/I2/I6's R11 docs repairs sit behind a CI-only job | **Accepted for the local gate; REBUTTED on "weaker than the Guard rows imply"** | `scripts/check.mjs:3-5` does exclude it — accurate. But it is not merely CI-optional: it is a gating step at `.github/workflows/ci.yml:69` and is in `check:full` (`package.json:59`). So the claim is that a contributor's `npm run check` is green on a stale sentence, which is true, and not that the sentence is unpinned. **What changed anyway**: the load-bearing prose pin is moved off prose. The runbook's stale "four rows in order: `epoch`, `memory`, `companion`, `embeddings`" is now generated from `AI_PURGE_STORES` and pinned by the architectural spec that imports the table, so the document cannot drift from the plan; only the surrounding narrative stays behind `check-docs-code`. |
| 23 | Cross-domain (not a review finding, from `D3-extraction-final.md:212`): "do not 'fix' `decide()`'s `default: undefined` into a `Record` and turn a graceful `info` into a build break" | **Answered, and D3's stated reason is refuted** | D7-I3 does replace the switch with a `Record`, and D3's concern is honoured: a capability added with `decidedBy: 'host'` compiles and lands on `info` exactly as today. The build break happens only when the author writes `decidedBy: 'library'`, which is a claim to decide it. D3's safety argument — "`ATTESTED_CAPABILITIES` is derived by PROBING which arms exist, so a missing arm lands on `info` rather than lying" — rests on an export with **one** occurrence tree-wide, its own declaration (`attest.ts:217`; control `DECIDED_CAPABILITIES` → 4 hits in the same invocation). The probe never protected anything, and the graceful path is preserved by the descriptor field instead. |

## Invariants

### D7-I1: A compliance-facing reader never authors a runtime fact. A fact it did not look up is spelled "I did not look", and only the module that owns the lookup can mint an assertion about it

- **Statement**: `ReportPosture`'s two lookup-dependent facts stop being plain values.
  `offsiteReplication: DestinationReading` and `replicationLag: ReplicationReading` are
  branded discriminated unions whose *asserting* members can only be produced by
  `readAuditDestinations(registry)` and `readReplicationLag(replicator)`; the
  non-asserting member (`{kind:'unlooked', detail}`) is freely constructible, so
  degrading honestly is the cheap move and forging an absence does not compile. Both
  are REQUIRED on `reportPosture`'s second argument and on `GeneratedControlDeps` — no
  default, no `?`. The `ai_compliance` doctor check stops reading
  `redis?.options?.keyPrefix`: `AiRedisProbe` loses `options` entirely, and the check
  takes a `KeyPrefixReading` minted by `readKeyPrefix(redis)` in `redis_keyspace.ts`,
  which wraps the throw `resolveKeyPrefix` already performs into that reading's third
  member. Third clause, weaker and labelled: `deployPosture`'s `extractionBodyInspected`
  is derived by calling the exported `outputDlpEngaged(dlp)` that `output_gate.ts:71`
  already computes, rather than restating half of it.
- **Altitude argument**: three per-call-site patches — "inject the resolver at
  controls.ts:141", "add a third branch at check.ts:45", "also check `detectors.length`
  at posture.ts:28" — are the same author error three times: a compliance reader
  restating or fabricating a predicate whose real home is elsewhere in this package.
  The proof of altitude is that the correct producer already exists in all three cases
  (`ai_provider.ts:881-886`, `resolveKeyPrefix` at `redis_keyspace.ts:113-125`,
  `output_gate.ts:71`) and simply is not called. It is D2's R12 applied to READS.
- **Mechanism** (**a branded / nominal type on the carrier** + **a field required at
  construction** + **a source scan in `npm run check`**; and an **honest weak mechanism**
  for the third clause): the brands and the readings live in a new
  `packages/ai/src/compliance/readings.ts`; the minting functions live where the data
  does (`readAuditDestinations` beside the registry read in `providers/ai_provider.ts`,
  `readReplicationLag` beside `worstReplicationLag`, `readKeyPrefix` in
  `services/redis_keyspace.ts`). `reportPosture` (`posture.ts:36-52`) takes both
  readings as required fields; `GeneratedControlDeps.replicationLag?` (`generated_controls.ts:47`)
  drops its `?`; `ai_compliance_controls.ts:46-73` and `:125-158` take the readings
  their provider already resolves at `ai_provider.ts:864-886`.
  `AiRedisProbe` (`redis_seam.ts:124-128`) loses `options`.
  `scripts/check-ai-posture-reading-minted.mjs` bans the brand symbols and
  `as DestinationReading` / `as ReplicationReading` / `as KeyPrefixReading` outside the
  three minting modules, and carries the anti-inert clause from
  `check-ai-invariant-14.mjs:18-20` (it fails if nothing calls the minters).
- **Why the pattern becomes inexpressible**: `offsiteReplication: false` and
  `offsiteReplication: async () => false` both stop compiling at `controls.ts:59` and
  `:141`, and there is no third spelling of "assert no destination is registered"
  outside the minting module. Omitting the lag stops compiling because the field is
  required. `redis?.options?.keyPrefix` at `ai_compliance_check.ts:45` becomes TS2339
  because the probe seam no longer declares `options`, so the two-state read cannot be
  written at all. **Honest weak mechanism** for the third clause, in these words: nothing
  type-level stops `deployPosture` from computing `extractionBodyInspected` wrongly — a
  brand would force the value's SHAPE and not its DERIVATION, which is the mistake this
  pass exists to stop repeating. What the clause buys is one owner for the predicate
  (`outputDlpEngaged`), a narrow scan banning `inspectBody` reads outside
  `define_config.ts`, `output_gate.ts` and `ai_extract_controller.ts` (4 hits today,
  control: `outputDlp` in the same tree → 23 hits), and a behavioural oracle instead of
  a structural one.
- **Fail posture**: fail-closed on the CLAIM. `unlooked` never renders as `satisfied`
  and never renders as "no destination is registered"; it renders as "this control did
  not look up whether a destination is registered", which is a true and visibly
  deficient sentence in an auditor-facing document. `unresolvable` on the key prefix is
  a `warn` issue, never `[]`. The rule: a compliance artifact may say "I could not tell"
  and may never assert an absence it did not look up.
- **Mutant test**: **positive (a)** — replace `aiAuditReplicationControl`'s injected
  reading with `{kind:'none'}` written inline: `check-ai-posture-reading-minted` goes
  red AND typecheck fails on the missing brand. New
  `tests/@guarantees/behavior/unit/behavior_ai_audit_replication_control.spec.ts`
  (no spec imports this control today — `grep -rn "aiAuditReplicationControl" packages/ai/tests`
  → 0, control `aiRightToErasureControl` → 3) asserts that with `{kind:'registered',count:1}`
  and `{kind:'unlooked'}` the control reports `satisfied` with the "best-effort and
  unreceipted" sentence. **positive (b)** — restore `typeof keyPrefix === 'string'` in
  `ai_compliance_check.ts`: it does not compile; with the probe seam reverted too, a new
  `behavior_ai_compliance_check.spec.ts` (no spec of any kind exists for this check
  today — `grep -rn "aiComplianceCheck" packages/ai/tests` → 0, control
  `AiComplianceService` → 5) asserts a non-string prefix yields one `warn` issue.
  **positive (c)** — restore `extractionBodyInspected: ai?.extract?.inspectBody === true`:
  `behavior_extraction_dlp_posture_capability.spec.ts:109` must be **amended** as part of
  the fix (it asserts `read({inspectBody: true})` is `true` with no `outputDlp` in scope
  — verified verbatim — and so enshrines #1005), and the new
  `behavior_extraction_redaction_reaches_the_answer` case (D3-I1's spec) must show the
  answer coming back unmasked for that config while the posture claims inspection.
  **NULL mutant** — rename the local `attestation` to `verdict` throughout
  `aiAuditReplicationControl`, reflow the `DestinationReading` union across more lines,
  and add the comment `// never write offsiteReplication: false here`. The scan must stay
  silent (it matches the brand symbol and `as <Reading>`, never the words) and every spec
  must stay green.
- **Guard**: `scripts/check-ai-posture-reading-minted.mjs` in `npm run check`, plus the
  three specs above. The reworded `ai_compliance_controls.ts:41-44` comment is pinned by
  `check-docs-code.mjs`, which runs at `.github/workflows/ci.yml:69` and NOT in
  `npm run check` — stated because ledger row 22 is right that a contributor's local gate
  is green on it.
- **Additive or breaking**: breaking on two package-internal signatures (`reportPosture`,
  `aiAuditReplicationControl`) and on `GeneratedControlDeps`. `ReportPosture` is exported
  from `compliance/types.ts` but is not re-exported from `packages/ai/src/index.ts` and is
  not on the `exports` map (`packages/ai/package.json:19-26`), so the ripple is
  in-package. It buys what additive cannot: a plain `boolean` keeps `false` writable
  forever, which IS the defect.
- **Closes**: packages/ai/src/compliance/posture.ts:28,
  packages/ai/src/services/ai_compliance_controls.ts:141,
  packages/ai/src/services/ai_compliance_check.ts:45

### D7-I2: A fact with more than two states is spelled with more than two members, and "nobody looked" is never spelled the same way as "it is off"

- **Statement**: `DeployPosture.outputDlpDetectors` becomes
  `{ detectors: readonly string[]; action: AiDlpAction | 'off' }`, carrying the resolved
  three-valued action. `ReplicationReading` (D7-I1's carrier) has FOUR members —
  `{kind:'not-configured'}`, `{kind:'unlooked', detail}`, `{kind:'nothing-committed'}`,
  `{kind:'measured', lag}` — because an empty fleet and a caught-up fleet are different
  claims. The purge command's operator identity is
  `ActorAttribution = {kind:'explicit',id} | {kind:'os-user',id} | {kind:'unavailable',code}`.
  Erasure-failed and audit-write-failed land on two named constants, never one. Every one
  of these unions is consumed by a `switch` with **no `default:` arm** — checked, because
  a `default` absorbs a new member instead of failing (`model_router.ts:772` is the
  in-repo example of the trap).
- **Altitude argument**: one vocabulary decision replacing four independent "add an else
  branch" patches. This is R6 and it is the dominant read-path root here: five of the
  sixteen locations are a boolean or a `null` answering a question whose domain has three
  or more members, and in every case the collapse resolves toward the more flattering
  answer — `observe` reads as inspecting, a failed lag read reads as no sink wired, an
  empty chain reads as a fully-receipted one, a failed `userInfo()` reads as no operator,
  a successful erasure with an unwritten audit row reads as a failed erasure. D5-I5 named
  this root for the price seam and D6-I2 for the verify verdict; this is its
  compliance-reporting instance and I name it the same way deliberately.
- **Mechanism** (**a `Record<(typeof CLOSED_ARRAY)[number], V>`** for the action arms,
  **contract-change** for the unions, **named-constant** for the counter split): the
  vocabulary already ships — `AI_DLP_ACTIONS` and `AiDlpAction` are in
  `packages/ai/src/constants.ts` and exported publicly at `index.ts:27`, and
  `resolveDlpAction` is at `output_dlp.ts:155-157` — so this is a widening of
  `types.ts:132-152` plus an `action` param on the `output.dlp` descriptor
  (`capabilities.ts:330-341`, manifest v3). The attestation's three sentences are keyed
  `Record<(typeof AI_DLP_ACTIONS)[number] | 'off', DlpEvidence>`, total over the closed
  `as const` array rather than over the open published union. `ReplicationReading`'s
  fourth member is produced by `readReplicationLag` from `positions.length === 0`.
  `ActorAttribution` replaces `safeOsUser()` at `tenant_ai_purge.ts:183-189`.
  `AI_PURGE_AUDIT_UNWRITTEN_METRIC` joins the constants at
  `ai_compliance_service.ts:36-40` and takes the emission at `:466`.
- **Why the pattern becomes inexpressible**: `attest.ts:78-95` branches on
  `posture.replicationLag === 0` and `typeof === 'number'`; against a four-member union
  neither comparison compiles and the author must write all four arms. `attest.ts:112`
  (`posture.outputDlpDetectors.length > 0`) stops compiling the moment the field is an
  object. An empty `catch { return null }` in the actor path stops compiling once the
  return type has no `null` member. Adding a fifth DLP action is a compile error in the
  evidence Record. **Honest limit**: the counter split is NOT type-enforced — nothing
  stops a future caller emitting the wrong constant; it rests on the guard-registry
  discipline and the emission-matrix recipe, which is weaker than the type changes above.
- **Fail posture**: fail-closed on the CLAIM, fail-open on the operation. `unlooked` and
  `nothing-committed` never render as the receipt sentence; the `lag === null` softening
  at `controls.ts:149` is preserved for the `not-configured` member only, which is what it
  was written for. `ActorAttribution.unavailable` warns, emits
  `guard.ai_purge_unattributed`, and does NOT refuse the erasure — refusing a lawful
  Article 17 erasure over a missing OS username is the worse failure — and per the house
  rule the relaxation carries a paired `acknowledgeUnattributedPurge` config field and a
  doctor line.
- **Mutant test**: **positive (a)** collapse `ReplicationReading`'s `unlooked` back into
  `not-configured` in `readReplicationLag`'s catch — the new
  `behavior_ai_audit_replication_control.spec.ts` case "a sink is configured and the
  query throws" asserts `action-needed` with evidence matching `/could not/` and NOT
  matching `/No audit destination is registered/`. **positive (b)** return
  `{kind:'measured', lag:0}` for an empty `positions` array — the case "a configured sink
  with nothing committed" asserts the evidence does not contain `receipt`.
  **positive (c)** set `onMatch: 'observe'` with `detectors: ['pan-luhn']` against an
  obligation requiring `output.dlp` with `params: { action: 'block' }`: a new
  `security_output_dlp_action_is_attested.spec.ts` must refuse. No compliance-facing spec
  reads `onMatch` today — it appears in exactly six spec files, none of them compliance
  (control confirmed by the reviewer and by the analysis). **positive (d)** emit
  `AI_PURGE_FAILURES_METRIC` from the audit catch again: a new
  `security_ai_purge_failure_counters_are_disjoint.spec.ts` asserts a run whose every step
  is `ok` but whose `auditLog` throws increments the audit counter and leaves
  `ai_purge_failures` at zero. `behavior_ai_compliance_service.spec.ts:319-327` asserts
  only `assert.isTrue(summary.ok)` — verified verbatim — and stays green with the defect
  planted; it is an inert guard for this property and is extended, not replaced.
  **NULL mutant** — rename `ReplicationReading`'s local `reading` to `lagReading` in
  `attest.ts`, reflow the four arms, and add a comment containing the words
  `replicationLag === 0`. No spec and no scan may react.
- **Guard**: the four-step guard act for `guard.ai_purge_unattributed` (`AI_GUARD_REGISTRY`
  literal in `isthmus/ai_guard_registry.ts`, the emission before the warn, a recipe in
  `security_ai_guard_emission_matrix.spec.ts`, `no_silent_ai_guard.spec.ts` kept green) +
  the four specs above.
- **Additive or breaking**: breaking on `DeployPosture.outputDlpDetectors` and
  `ReportPosture.replicationLag` and on the manifest version (v2 → v3, adding an `action`
  param). It buys what additive cannot: an obligation that can demand ENFORCEMENT rather
  than merely inspection. Without the param a profile has no way to say "block, not
  observe", so a purely additive fix improves the evidence sentence and leaves the gate as
  generous as it is today.
- **Closes**: packages/ai/src/compliance/posture.ts:20,
  packages/ai/src/services/ai_compliance_controls.ts:149,
  packages/ai/src/services/ai_compliance_service.ts:466

### D7-I3: One requirement, one judge. Whether this library can decide a capability is a required field on the capability, and for a capability that refuses traffic the field has only one legal value

- **Statement**: `CapabilityDescriptor` gains a REQUIRED `decidedBy: 'library' | 'host'`
  and becomes a discriminated union on `kind`, whose `'enforce'` arm types `decidedBy` as
  the literal `'library'` and whose `{kind:'attest', decidedBy:'host'}` arm requires
  `hostResponsibility: string`. There is exactly one decider table,
  `CAPABILITY_DECIDERS: Record<DecidedCapabilityId, Decider>`, with
  `Decider = (params, posture: ReportPosture, facts: EgressFacts | null) => RequirementVerdict`
  and `RequirementVerdict = {kind:'holds',evidence} | {kind:'refused',reason,evidence} | {kind:'undecidable',evidence}`.
  `evaluateEgress` calls it with real facts and keeps its `kind !== 'enforce'` filter;
  `attestCapability(id: CapabilityId, params, posture)` calls the same table with
  `facts: null`. A decider that needs facts returns `{kind:'undecidable'}` on that path,
  as a written arm. `evaluateEgress` resolves the deprecation alias before dispatch,
  becoming the fourth and last consumer of `resolveCapabilityId`. `ATTESTED_CAPABILITIES`
  and `PROBE` are deleted; `DECIDED_CAPABILITIES` is derived from the one table.
- **Altitude argument**: three locations, but the count that matters is the duplication
  removed. `audit.chain`, `output.dlp` and `input.classifier` each have a decider in
  `evaluate.ts:46-85` AND a hand-written twin in `attest.ts:58-134`, and the twins have
  already drifted: `evaluate.ts:67-69` compares the obligation's required detector list
  against the configured one while `attest.ts:112-116` reports `satisfied` for ANY
  non-empty list, so an obligation requiring `['jwt']` against a deployment configured
  with `['pan-luhn']` is refused by the gate and reported satisfied by the report. The
  per-defect fixes are "add an arm for `extraction.body.dlp`" (which the panel proved
  would be WRONG as stated, since the verdict is `mode`-dependent and the report has no
  params), "call `resolveCapabilityId` at evaluate.ts:127", and "find a consumer for
  `ATTESTED_CAPABILITIES`". One shared judge answers all three and deletes three duplicate
  implementations.
- **Mechanism** (**a field required at construction** + **`Record<(typeof CLOSED)[number], V>`**
  + **a source scan in `npm run check`**): `decidedBy` on `CapabilityDescriptor`
  (`capabilities.ts:83-111`) is required, so all 23 descriptors are a compile error until
  edited and every future one must choose. `DecidedCapabilityId = EnforceCapabilityId | AttestDecidedCapabilityId`,
  both hand-written `Extract<CapabilityId, …>` unions in the shape
  `EnforceCapabilityId` already ships in (`capabilities.ts:433-442`). The table lives in a
  new `packages/ai/src/compliance/deciders.ts`, which becomes the `boundAt` of every
  `decidedBy: 'library'` descriptor. `attest.ts:54-198` shrinks to a renderer over
  `RequirementVerdict`; `generated_controls.ts:113-115` passes `requirement.params ?? {}`
  and must branch on `resolved === undefined` because the `??` fallback no longer
  typechecks against `CapabilityId`. `check-ai-invariant-12.mjs` rule 3 is generalised:
  set equality in BOTH directions between the parsed `CAPABILITY_DECIDERS` keys and the
  manifest ids carrying `decidedBy: 'library'`, parsed by the same regex technique the
  guard already uses at `:75-97`. Rules 1-2 (the id appears in its `boundAt` file) apply
  to that same set.
- **Why the pattern becomes inexpressible**: `extraction.body.dlp` is `kind: 'enforce'`,
  so `decidedBy: 'host'` is a **type error** — the reviewer's one-line bypass (append the
  id to a declared complement) has no spelling, because there is no complement to append
  to and the field that would absorb it is constrained by the `kind` it already carries.
  Adding an id to `DecidedCapabilityId` without a decider is a compile error, exactly as
  `DECIDERS: Record<EnforceCapabilityId, Decider>` already makes it. Marking a descriptor
  `decidedBy: 'library'` without adding it to the union fails the two-direction rule 3.
  Calling the entry point without params stops compiling once the parameter is required.
  `default: return undefined` at `attest.ts:195` ceases to exist because there is no
  switch left. **Honest limit, stated rather than dressed up**: an `attest`-kind
  capability that the library COULD decide can still be filed `decidedBy: 'host'`. That
  costs a `hostResponsibility` sentence naming whose job it is — a reviewable false
  statement in an auditor-facing string rather than a silent list append — and it is
  carried in Known-uncaught, not claimed shut. Both halves of rule 3 are source scans over
  data literals, because `npm run check` runs guards as plain node (`check.mjs:85`).
- **Fail posture**: fail-closed at the gate (unchanged: an unreadable param refuses, per
  `evaluate.ts:20-24`); fail-honest at the report (`undecidable` renders as `info` with the
  descriptor's `hostResponsibility`, preserving `attest.ts:13-18`'s contract); and newly
  fail-loud for an unresolvable cited id, which becomes `action-needed` naming the unknown
  capability instead of an `info` that reads like a verdict.
- **Mutant test**: **positive (a)** delete the `telemetry.content_free`, `erasure.tenant`,
  `erasure.source` or `provenance.sources` entry — four arms the panel confirmed nothing
  pins today — and typecheck fails on the `Record`; additionally set that id's
  `decidedBy` to `'host'` in the same diff (the reviewer's escape, expressed as a mutant):
  a new `tests/@architecture/boundaries/ai_capability_decidability_is_declared.spec.ts`
  goes red on the two-direction set equality, and for any `enforce` id the edit does not
  compile at all. Do NOT write the `training.optout` mutant — the panel showed it is
  already caught by `behavior_ai_compliance_controls.spec.ts:26-36`. **positive (b)**
  configure `outputDlp: { detectors: ['pan-luhn'] }` against an obligation requiring
  `output.dlp` with `params: { detectors: ['jwt'] }` and assert the generated control
  reports `action-needed`. Today `ai_generated_matrix_golden.spec.ts:148-159` configures
  `['pan-luhn','jwt']` against a requirement for `['pan-luhn']` (fixture at `:41`) — a
  strict superset, so params-blindness cannot be exhibited by that double. That inert
  guard (R13) is why this shipped, and the fixture is amended in the same change.
  **positive (c)** hand `attestCapability` an unpublished string via
  `generated_controls.ts`: the call does not compile; with the type reverted, a spec
  asserts the control reads `action-needed`, not `info`. **NULL mutant** — reorder the
  entries of `CAPABILITY_DECIDERS`, rename the `Decider` parameter `posture` to `deploy`,
  and add a comment containing `HOST_EVIDENCED`. Rule 3 must stay silent (it parses keys
  and `decidedBy:` values, not order or prose) and every spec must stay green.
- **Guard**: `check-ai-invariant-12.mjs` rule 3, generalised, plus
  `tests/@architecture/boundaries/ai_invariant_12_capability_binding.spec.ts` extended to
  import the one table. `ai_capability_negotiation.spec.ts:180`
  (`assert.lengthOf(deprecated, 0)`) stays green and unchanged.
- **Additive or breaking**: breaking on `attestCapability`'s signature (exported from
  `compliance/attest.ts`, six in-package consumers), on `CapabilityDescriptor` (a new
  required field on every entry), and on the manifest version. It buys the one thing
  additive cannot: today the report physically cannot see `requirement.params`, so no
  additive change makes a params-directed capability decidable.
- **Closes**: packages/ai/src/compliance/attest.ts:195,
  packages/ai/src/compliance/attest.ts:217,
  packages/ai/src/compliance/evaluate.ts:127

### D7-I4: An advisory obligation is EVALUATED, and what it would have refused lands on a named operator-visible rail, not only on a returned field

- **Statement**: `evaluateEgress` runs every decider for every in-force obligation
  regardless of severity, and `ComplianceDecision` gains
  `wouldRefuseBy: readonly ComplianceRefusal[]`, populated for advisory obligations and
  empty for mandatory ones (whose failures go to `refusedBy`). `allowed` is computed from
  `refusedBy` alone, so the enforcement outcome is byte-identical to today. A new
  `rehearsePolicy(decision, tenant)` beside `judgePolicy` in `residency_gate.ts` emits
  `guard.ai_advisory_would_refuse` and the `ai_advisory_would_refuse` counter, one per
  would-be refusal, carrying `{ obligation, capability, reason }` in the bounded metadata
  exactly as `guard.ai_residency_denied` already does per refused request. The generated
  control for an advisory obligation renders its verdicts and keeps its `info` status.
- **Altitude argument**: one location, but the fix is a contract change plus a rail, and
  it cannot be written before D7-I3 exists. Advisory rehearsal produces nothing today not
  because of the `continue` per se but because the only way to run a decider is to be on
  the refusal path, so "evaluate without refusing" is not expressible. Once the deciders
  are pure `(params, posture, facts) => RequirementVerdict`, running them off the refusal
  path is free and the `continue` at `:125` becomes a routing decision.
- **Mechanism** (**honest weak mechanism**, plus the guard-registry four-step act):
  `ComplianceDecision.wouldRefuseBy` in `types.ts:104-109`; the branch at
  `evaluate.ts:125` becomes a target selector; `rehearsePolicy` in
  `residency_gate.ts:230-245`; `generated_controls.ts:132-139` renders the advisory
  verdicts it already downgrades to `info`. The gate's consumers are unchanged —
  `residency_gate.ts:238-245` reads `allowed` and `refusedBy[0]`, `policy_engine.ts:190`
  discards the rest.
- **Why the pattern becomes inexpressible**: it does not. **Honest weak mechanism**:
  nothing type-level makes "skip the deciders" unwritable; a future author can re-add a
  `continue`. What it buys is that the field now has a production consumer on day one
  (the reviewer's finding was that it had zero), that the consumer is a registry-declared
  guard which `no_silent_ai_guard.spec.ts` and the emission matrix both pin, and that an
  operator gets a counter they can alert on — which is the harm #1011 actually names
  ("the rehearsal reports zero problems to the operator"). I am calling this a
  guard-backed invariant, not a type-backed one, and the rail is the reason the label is
  now worth having.
- **Fail posture**: fail-open by construction and by design — an advisory obligation must
  never refuse. The relaxation is safe precisely because it is the definition of the
  severity, not a default someone chose. The emission is fail-open too: a guard-emit
  throw must not touch the request path.
- **Mutant test**: **positive** restore `if (obligation.severity === 'advisory') continue`
  above the requirement loop. A new
  `behavior_advisory_rehearsal_records_what_would_refuse.spec.ts` drives an in-force
  advisory obligation requiring `egress.model.pinned: { models: ['model-a'] }` against
  facts naming `model-b` and asserts `decision.allowed === true`, `refusedBy` empty, and
  `wouldRefuseBy[0].reason === 'model_not_permitted'`; a sibling
  `security_ai_guard_emission_matrix.spec.ts` recipe asserts the guard fired once with
  the obligation id in its metadata. The nearest existing spec,
  `ai_generated_matrix_golden.spec.ts:174-184`, asserts only
  `assert.equal(advisory.status, 'info')` — verified verbatim — which is equally true when
  nothing was evaluated, so it stays green with the mutant and is an inert guard for this
  property. **NULL mutant** — rename the loop variable `obligation` to `rule` in
  `evaluateEgress` and add a comment containing the word `continue`. Neither spec nor the
  emission matrix may react.
- **Guard**: the two specs above, plus a line in
  `tests/@architecture/docs/ai_compliance_capabilities_documented.spec.ts` pinning that the
  advisory section of `docs/guides/satellites/ai-compliance.md` names the counter. Note
  that the docs' advisory example uses `effectiveFrom: '2027-01-01'`, which the in-force
  check at `evaluate.ts:121` skips one line earlier — the example does not exercise the
  feature it documents and must be changed to an in-force rule in the same change.
- **Additive or breaking**: additive. A new field on a returned interface, plus one new
  registry entry; every current consumer reads `allowed` and `refusedBy`.
- **Closes**: packages/ai/src/compliance/evaluate.ts:125

### D7-I5: A purge is a total run over a declared store table. Each store names its own preconditions and its residency, and a store not attempted is a RECORDED `skipped`, never an absence

- **Statement**: `AI_PURGE_STORES: Record<PurgeStepName, PurgeStoreDescriptor>` declares,
  per store, its `residency` (`'redis' | 'backoffice' | 'tenant-schema'`), the steps it
  `requires` (`readonly PurgeStepName[]`, the epoch rotation for Redis-resident stores and
  empty for everything else) and the scopes it applies to. The runner is a `for` over the
  applicable descriptors that emits exactly one `PurgeStep` each, so `steps.length` equals
  the plan's length **by construction** rather than by an assertion. A precondition
  failure produces `{status:'skipped', code:'precondition_failed'}` rows, not silence, and
  `guard.ai_auto_purge_failed`'s payload names the failed AND the skipped steps.
  `#gateOpen` is deleted, and `steps` is hoisted above `autoPurge`'s `try` so the outer
  catch reports what ran.
- **Altitude argument**: this is THIS DOMAIN'S OWNED ROOT (D7-R14) and it is not R5. The
  precondition is expressed as a POSITION IN A SEQUENCE — "everything textually after this
  `if` is gated" — so the set of stores it protects and the set it blocks are unrelated by
  construction. Two PostgreSQL deletes in the shared `backoffice` schema are abandoned
  because a Redis cache-epoch rotation failed, and the class docblock at
  `ai_compliance_service.ts:18-20` promises the exact opposite ("a failure in one store
  never silently skips the others"). Declaring the dependency makes the wrong coupling a
  data edit somebody must justify instead of an accident of line order.
- **Mechanism** (**`Record<(typeof CLOSED)[number], V>`** + **total function** + **a source
  scan in `npm run check`**): `packages/ai/src/services/purge_plan.ts` holds the descriptor
  type and the exhaustive `Record`, keyed on `PurgeStepName` (`ai_compliance_service.ts:57-64`),
  so adding a step without a descriptor is a compile error — the same device `DECIDERS`
  uses at `evaluate.ts:45`. The runner replaces the four hand-written sequences at
  `:193-205`, `:230-251`, `:262-268` and `:288-298` and the gate at `:195`/`:232`/`:264`/`:291`.
  `#autoPurgeFailed` (`:471-484`) reports `failed` and `skipped` separately.
  `scripts/check-ai-purge-covers-stores.mjs` keeps its stub discovery, its Redis-family
  discovery and its written-decision requirement untouched, and replaces ONLY the
  `purged`-claim test at `:248-265`: instead of grepping the `purgeTenant` and `autoPurge`
  method bodies for a quoted step name, it parses the `AI_PURGE_STORES` literal by regex —
  the technique `parseDeciders` already uses at `check-ai-invariant-12.mjs:90-97` — and
  checks that every `{kind:'purged'}` table names a descriptor whose `requires` chain
  terminates from an empty state on BOTH the operator and the lifecycle plan. The typed
  proof lives in `tests/@architecture/boundaries/ai_purge_plan_is_total.spec.ts`, which runs
  under tsx and imports the module a `.mjs` guard cannot.
- **Why the pattern becomes inexpressible**: after this, "skip the backoffice deletes when
  Redis fails" requires writing `requires: ['epoch']` on the `feedback` descriptor — a
  visible data edit in a reviewed table, next to the sentence explaining why a backoffice
  row outlives the tenant — rather than being the default consequence of where a line
  sits. A store that produces no step at all is not reachable, because the runner iterates
  the plan; there is no shorter-summary path to swallow. **Honest limit**: the `requires`
  value is still a human judgement; nothing proves that `memory` genuinely needs the
  epoch. What the mechanism guarantees is that the judgement is written down once and
  enforced everywhere instead of being re-expressed by line order in four methods.
- **Fail posture**: fail-open on erasure, fail-loud on the record. A store whose
  precondition failed is still not attempted (that judgement is preserved for Redis), but
  a store with no precondition is ALWAYS attempted, and every non-attempt is on the
  summary, in the audit metadata and in the guard payload. `'unknown'` leaves the guard
  payload's reachable values.
- **Mutant test**: **positive** plant `requires: ['epoch']` on the `feedback` and
  `action_ledger` descriptors. New
  `tests/@guarantees/security/unit/security_backoffice_erasure_survives_a_redis_outage.spec.ts`
  sets `idempotency.fail = true` and asserts `feedback.calls` and `actionLedger.calls` are
  both `['tenant-c']`, and that the summary reads
  `epoch: failed, memory: skipped(precondition_failed), companion: skipped(precondition_failed), feedback: ok, action_ledger: ok, embeddings: …`.
  **A spec must go RED as part of this fix, not merely be added**:
  `behavior_ai_compliance_service.spec.ts:237-249` asserts
  `assert.deepEqual(summary.steps.map(s => [s.step, s.status]), [['epoch','failed']])` —
  verified verbatim — and encodes the defect as the contract. The integration spec
  `security_ai_purge_completeness_real_stores.spec.ts` calls `purgeTenant` at `:311` on an
  all-healthy path and never calls `autoPurge`, so it is silent either way.
  **NULL mutant** — reorder the `AI_PURGE_STORES` entries, rename the runner's local
  `descriptor` to `store`, and add a comment containing `#gateOpen`. The rebuilt guard
  must stay silent (it parses `requires:` arrays, not order or prose) and every spec must
  stay green.
- **Guard**: the rebuilt `check-ai-purge-covers-stores.mjs` reachability rule +
  `ai_purge_plan_is_total.spec.ts` + the guard-payload recipe in
  `security_ai_guard_emission_matrix.spec.ts`.
- **Additive or breaking**: additive at the published surface — `PurgeSummary` gains rows
  it always should have had, and `PurgeStepStatus` already contains `'skipped'`
  (`ai_compliance_service.ts:64`, already used for `no_principal` `:245`,
  `purge_in_progress` `:335`, `embeddings_not_configured` `:383` and
  `rowscope_unsupported` `:393`). Any consumer asserting an exact step LIST changes, which
  is one in-repo spec.
- **Closes**: packages/ai/src/services/ai_compliance_service.ts:291

### D7-I6: The erasure command parses its inputs once into a minted intent, and no absent or unreadable input resolves to the wider blast radius

- **Statement**: `parsePurgeIntent(flags, attribution)` is the sole constructor of a
  `PurgeIntent`, a `unique symbol`-branded discriminated union
  `{scope:'tenant'} | {scope:'user', principal} | {scope:'source', source}` carrying a
  required `actor: ActorAttribution` (D7-I2). It returns `{ok:true, intent} | {ok:false, reason}`;
  an empty-but-present `--principal` or `--source` is `{ok:false}`, never a fall-through
  to `'tenant'`. `AiComplianceService.purgeTenant/purgeUser/purgeSource` collapse into one
  `purge(tenant, intent, opts)` that accepts nothing else. Tenant resolution goes through
  `resolveErasureTarget(id)`, which passes `includeDeleted: true` and returns
  `{kind:'live', tenant} | {kind:'soft-deleted', tenant} | {kind:'absent'}` — the command
  proceeds on both found members and reports which, because "soft-deleted" and "never
  existed" are different failures and the population this command serves is by
  construction soft-deleted. `#preview` takes the same intent, so the dry run cannot
  report a different scope from the real run.
- **Altitude argument**: three locations, one rule. Each is the same author move: an input
  read ad hoc at the point of use with the fallback chosen for convenience rather than by
  policy. The file already applies the correct rule to one of its four inputs
  (`if (!this.tenant)` at `:80`), which is the clearest possible evidence that the right
  altitude is "every input", not "this input". Fixing them one at a time yields four
  independent checks and no reason a fifth flag would get one.
- **Mechanism** (**a branded / nominal type on the carrier** + **a sole constructor plus a
  source scan** + **renaming the symbol**; and an **honest weak mechanism** for
  `includeDeleted`): the brand and `parsePurgeIntent` live in
  `packages/ai/src/commands/purge_intent.ts`. Collapsing the three service methods into
  `purge(tenant, intent, opts)` makes every existing call site fail to resolve — verified
  to be exactly three, all in `tenant_ai_purge.ts:132,134,136` (`grep` over
  `packages/ai/{src,providers}`, `examples`, `apps`). The two non-null assertions
  `this.principal!` (`:132`) and `this.source!` (`:134`), which are load-bearing today,
  become unnecessary. `resolveErasureTarget` wraps
  `TenantRepositoryContract.findById(id, true)` (`packages/core/src/types/contracts.ts:105`).
  `scripts/check-ai-purge-intent-minted.mjs` bans `as PurgeIntent` and the brand symbol
  outside the constructor module, and bans `findById`/`findByIdOrFail` inside
  `tenant_ai_purge.ts`, with the anti-inert clause (it fails if nothing calls
  `parsePurgeIntent`).
- **Why the pattern becomes inexpressible**: the destructive `'tenant'` member stops being
  constructible from a falsy narrowing flag, because the parse's failure channel is a
  separate variant the caller must handle and `scope` is no longer a ternary over two
  optional strings. Reinstating that ternary at `:101` — the reviewer's regression, and the
  likeliest one — produces a plain string with nothing to pass it to, because `purge()`
  takes only a branded `PurgeIntent` and the three old methods no longer exist. That is
  the wiring pin the first design lacked. **Honest weak mechanism** for `includeDeleted`,
  in these words: `TenantRepositoryContract.findByIdOrFail(id, includeDeleted?)` leaves the
  argument optional and belongs to core, so nothing types the call site into passing
  `true`. What the clause buys is that the resolution has ONE home in this package, that
  home's return type has three members consumed by a `switch` with no `default`, and the
  scan makes reintroducing a bare `findByIdOrFail` in this command a red build.
  `includeDeleted` appears ZERO times in `packages/ai/{src,providers}` today (control
  `findByIdOrFail` → 3 hits from the same invocation); after this it appears once.
- **Fail posture**: fail-closed on scope (refuse and exit 1 rather than widen); fail-open
  on attribution (warn, emit `guard.ai_purge_unattributed`, proceed — refusing a lawful
  erasure over a missing username is the worse outcome, and per the house rule the
  relaxation carries `acknowledgeUnattributedPurge` plus a doctor line); fail-open on a
  soft-deleted target, which is the whole point.
- **Mutant test**: **positive (a)** restore
  `const scope = this.principal ? 'user' : this.source ? 'source' : 'tenant'` at `:101`
  and call `compliance.purge` with it: it does not compile, and
  `check-ai-purge-intent-minted` goes red on the reintroduced shape. With the brand
  reverted, a new `security_purge_scope_never_widens.spec.ts` drives
  `parsePurgeIntent({tenant:'t', principal:'', force:true})` and asserts `{ok:false}` with
  a reason naming `--principal`, and the same for `--source`. The pure function sidesteps
  the one link nobody verified (whether ace forwards `--principal ""` as an empty string);
  the invariant holds either way, and the WIRING is now held by the type rather than by
  that spec. **positive (b)** restore `repo.findByIdOrFail(this.tenant)` at `:94`: the scan
  goes red; behaviourally, a repository double whose `findById(id, false)` returns null for
  a soft-deleted row must still yield `{kind:'soft-deleted'}` and a completed purge.
  **NULL mutant** — rename `parsePurgeIntent`'s local `flags` to `input`, reflow the
  `PurgeIntent` union, and add a comment containing `this.principal ? 'user'`. The scan
  must stay silent (it matches member access and casts, not comment text — the comment
  stripper is `check-ai-invariant-14.mjs`'s) and every spec must stay green.
- **Guard**: `scripts/check-ai-purge-intent-minted.mjs` in `npm run check` + the two specs.
  `docs/guides/satellites/ai-runbook.md:690-700`'s summary description ("four rows in
  order: `epoch`, `memory`, `companion`, `embeddings`") is stale — it predates the two
  backoffice steps and is prose functioning as a control (R11). Under D7-I5 that list is
  generated from `AI_PURGE_STORES` and pinned by the architectural spec, so it cannot drift
  again; the surrounding narrative stays behind `check-docs-code.mjs`, which is a CI step
  (`ci.yml:69`) and not part of `npm run check`.
- **Additive or breaking**: breaking on three package-internal service methods with three
  in-package call sites; additive at the published surface. The only observable behaviour
  change is that two previously-accepted invocations now exit 1 with a message, which is
  the intended correction.
- **Closes**: packages/ai/src/commands/tenant_ai_purge.ts:94,
  packages/ai/src/commands/tenant_ai_purge.ts:101,
  packages/ai/src/commands/tenant_ai_purge.ts:186

### D7-I7: Erasure and once-per-erasure emission are two mechanisms with opposite fail postures. Nothing on the path to a delete consults a lease, and a lease is released only through the handle that holds it

- **Statement**: `AiPurgeLeaseSeam.acquire(tenantId)` returns
  `{kind:'acquired', lease} | {kind:'held'} | {kind:'unavailable', code}`, and its result
  is consulted at exactly ONE place: the decision whether to write the `ai.purge` audit row
  and increment `AI_PURGE_TOTAL_METRIC`. No code between either entry point and any delete
  reads it. `#run`'s `lock === 'held'` early return (`ai_compliance_service.ts:329-338`) is
  deleted, and with it the fabricated `steps: [{step:'epoch', status:'skipped', code:'purge_in_progress'}]`
  it returned — a summary row naming a step nothing planned. The lease carries a
  per-acquisition token and is released ONLY by `lease.release()`, a compare-and-delete
  against that token; `#releaseLock(tenantId)` — release by name — ceases to exist. The
  lease is renewed on an interval while the purge runs. `PurgeSummary` gains
  `emission: 'recorded' | 'deduped'`.
- **Altitude argument**: two locations that look opposite and are one decision. #1015 says
  `autoPurge` should take the lock; the panel proved that fix is WRONG, because a `'held'`
  result on the lifecycle path abandons a non-retryable erasure and fires a false
  `guard.ai_auto_purge_failed`. #1010/#1012 says the release must be ownership-checked.
  Both follow from one root nobody had named (D7-R15): a single boolean lock carrying two
  policies whose correct fail postures are opposite — erasure must be fail-open, emission
  must be fail-closed. Separating them is what makes the class docblock at
  `ai_compliance_service.ts:22-23` true for both paths for the first time, and it is why
  the obvious patch to either location makes the other worse.
- **Mechanism** (**seam** + **named-constant** + **removing the call**, NOT a policy
  parameter): `AiPurgeLeaseSeam` and `AiPurgeLease` in `services/redis_seam.ts` beside
  `AiRedisLock` (`:117-122`), which gains `eval` for the compare-and-delete; the
  implementation and the renew timer in `ai_compliance_service.ts:486-511`, replacing
  `#acquireLock` and `#releaseLock`. `PURGE_LOCK_TTL_MS` (`:43`) is joined by
  `AI_PURGE_LEASE_RENEW_INTERVAL_MS` and both move to `packages/ai/src/constants.ts` as
  `DEFAULT_*`/`MAX_*` pairs asserted through `assertBoundedInteger` in
  `validate_config.ts` (used 22 times there), per the no-hardwiring rule — the current
  constant is a fixed ten minutes over a batched erasure `vector_store_service.ts:89`
  describes as "resumable and uncapped overall", which is an assumption dressed as a bound
  (R7). The correct-exclusion prior art is in-package and is referenced rather than
  re-derived: `pg_advisory_xact_lock` at `vector_store_service.ts:265,517` and
  `ai_audit_writer.ts:559`.
- **Why the pattern becomes inexpressible**: `redis.del(lockKey)` by a non-holder is not
  reachable, because no function takes a tenant id and deletes the key — release is a
  method on a handle that closes over its own token. And `autoPurge` calling something that
  can answer "you may not erase" is not expressible because there is no such call anywhere
  between an entry point and a delete: the reviewer is right that a `'proceed'` policy
  parameter is a one-word edit away from the refusal the panel proved wrong, so the answer
  is to delete the policy rather than to name it. **Honest limits, two**: two concurrent
  sweeps can still run — that is the deliberate choice, since every delete is idempotent
  and abandoning a lifecycle erasure is strictly worse than redundant SCAN+DEL load; and
  the renew timer reduces lapse without eliminating it under a stalled process. What it
  eliminates is a HOLDER deleting a SUCCESSOR's lease. Named cost of the change: two
  concurrent operator purges now both do the work instead of one printing "already
  running".
- **Fail posture**: erasure fail-open (a lease that cannot be acquired never blocks a
  delete on either path); emission fail-closed (no lease, no duplicate audit row or
  counter). Both are now properties of where the lease is read, not of which method the
  caller entered through.
- **Mutant test**: **positive (a)** replace `lease.release()` with an unconditional
  `del(key)`. A new `security_purge_lease_is_owner_scoped.spec.ts` uses a fake Redis that
  HONOURS `PX` on a virtual clock: A acquires, the clock advances past the TTL, B acquires,
  A releases, and the spec asserts B's key is still present. The existing double at
  `behavior_ai_compliance_service.spec.ts:116-125` implements `set(key, _v, ..._args)` with
  NX semantics and **ignores `PX` entirely**, and its `del(key)` deletes unconditionally
  from a `Set` — verified, and structurally incapable of exhibiting either defect (R8/R13),
  which is why the lock spec at `:311-317` is green. **positive (b)** reintroduce a lease
  read on the erasure path in `autoPurge`: a spec asserts that with a lease already held,
  `feedback.calls` is still `['tenant-c']`, no `guard.ai_auto_purge_failed` was emitted,
  and `summary.emission === 'deduped'`. **A spec must go RED as part of this fix**:
  `behavior_ai_compliance_service.spec.ts:311-317` asserts
  `summary.steps[0].code === 'purge_in_progress'` and encodes the deleted branch as the
  contract. **NULL mutant** — rename the lease handle local from `lease` to `held`, reflow
  the renew timer, and add a comment containing `redis.del`. Neither spec may react and no
  scan is involved.
- **Guard**: the two mutant specs + `check-ai-purge-covers-stores.mjs`'s existing Redis
  family decision for `ai:purge:lock` (`{kind:'survives'}`), whose written reason
  ("erasing it mid-run is how a second purge would start on top of the first") becomes
  true rather than aspirational.
- **Additive or breaking**: additive at the published surface (`PurgeSummary` gains a
  field); breaking on the internal `AiComplianceDeps.getRedis` shape, which gains `eval`
  (one line in `providers/ai_provider.ts`), and on the held-lock behaviour of `#run`.
- **Closes**: packages/ai/src/services/ai_compliance_service.ts:284,
  packages/ai/src/services/ai_compliance_service.ts:507

## Fix-order constraints

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **D7-I5** (per-store preconditions; backoffice deletes decoupled from the epoch) and **D7-I6** (`includeDeleted: true` on the recovery command) | The idempotency-store repair — D9-I1's durable seam and the L2-authoritative `bumpEpoch` read-back (`gateway/idempotency.ts:1090-1104`; findings #22/#61/#62/#65) | **The domain's unrecoverable ordering mistake.** Today `bumpEpoch` "verifies" the purge by reading the bentocache L1 the same call just wrote, so the epoch step cannot fail on a real Redis outage and `#gateOpen` is effectively always open — #1007 is latent. Making the read authoritative is precisely what arms the gate for the first time, and from that moment any Redis blip during `TenantDeleted` abandons `backoffice.ai_extraction_feedback` and `backoffice.ai_action_ledger`, while #1008 removes the only remedy. It is the one case here where landing the CORRECT fix first converts a silent compliance lie into permanent retention in a shared schema. **Carried from the review**: neither I nor the reviewer opened the bentocache adapter, so the L1/L2 property this rests on is asserted from `bumpEpoch`'s own `set`-then-`get` and not verified. The ORDER is safe regardless — landing D7-I5/I6 first costs nothing if the property is false. |
| **D3-I1** (the answer is minted by the gate; `composeOutputGate` and `FragmentPipeline.validate` take a `MeasuredFragment`, so the DLP window reads the payload rather than `data`) | **D7-I1**'s corrected `extractionBodyInspected` derivation | **Corrected prerequisite.** The first design named D2-I1, and the reviewer is right that D2-I1 as landed is a size-measurement invariant that never routes `toolCall` through an inspector. The right prerequisite is D3-I1 as landed (`D3-extraction-final.md:64`, and its coverage row for `ai_extract_controller.ts:1144` at `:191`). Until it lands, the extraction answer travels on `fragment.toolCall` (`ai_extract_controller.ts:899`) while the gate inspects `bounded.data` (`output_gate.ts:107`), so a truthful `extractionBodyInspected` is `false` for every config and shipping D7-I1 alone replaces one over-claim with a narrower one and pins it in a new spec. **Open decision 3 is withdrawn**: after D3-I1 the only config whose report flips is `detectors: []`, which is the correction rather than a mass 403. |
| **D7-I1**'s minted `DestinationReading` (#1006/#1002) | **D7-I2**'s `ReplicationReading` members and any argument about the `lag === null` downgrade (#1014) | Cluster 9 states it: while `offsiteReplication` is a literal `false` at `ai_compliance_controls.ts:141`, `attest.ts:96` can only ever take the `action-needed` arm, so every attestation is already "no confirmed copy" and the downgrade at `:149` is arguing about a verdict decided eight lines earlier. Tuning the downgrade first produces a rule that reads correct and changes nothing. |
| **D7-I3** (the one params-aware decider table returning a `RequirementVerdict`) | **D7-I4** (the advisory would-refuse channel) | Running a decider without refusing is not expressible until the deciders are pure functions returning a verdict rather than a refusal reason consumed on the refusal path. Moving the `continue` at `evaluate.ts:125` first gives an advisory obligation the mandatory obligation's REFUSALS, which is the one thing the severity forbids. |
| **D7-I3**'s `decidedBy` field and the decider table | The generalised `check-ai-invariant-12` rule 3 | The guard fails on day one otherwise: every descriptor has to carry `decidedBy` before a set-equality rule over it can pass, and today sixteen `attest` descriptors name `boundAt: 'src/compliance/attest.ts'` while nine have no arm. Guard and data must land in the same change. |
| Nothing — explicitly | "Make `autoPurge` take the purge lock" (the obvious reading of #1015), and any `onHeld`-style policy parameter | The panel refuted the first: `#run`'s held-lock branch (`:330-338`) returns `ok: false` WITHOUT purging, which on the lifecycle path fires a false `guard.ai_auto_purge_failed` and permanently abandons a non-retryable erasure. The reviewer refuted the second: a policy parameter is a one-word edit from the same mistake. D7-I7 removes the lease from the erasure path instead; do not schedule either shape at any position. |

## Location coverage

| Location (file:line) | Invariant | Note |
|---|---|---|
| packages/ai/src/commands/tenant_ai_purge.ts:94 | D7-I6 | Covered, and upgraded since the first design: the resolution has one home returning a three-member union, and the WIRING is now held by the branded intent plus the collapsed service method rather than by a pure-function spec the reviewer showed could not see it. `includeDeleted` itself stays an honest weak mechanism (core's parameter is optional). **Residue D7-I5 absorbs**: even with `includeDeleted: true`, a destroyed tenant's schema is gone, so the embeddings step at `ai_compliance_service.ts:202-204` throws and records `failed` (only `rowscope_unsupported` maps to `skipped`, `:393`). The `residency: 'tenant-schema'` descriptor must map a dropped schema to `skipped` with a code, or the documented remedy remains a red run. |
| packages/ai/src/commands/tenant_ai_purge.ts:101 | D7-I6 | Fully covered, and the reviewer's regression is closed: reinstating the ternary yields a value nothing accepts, because `purgeTenant`/`purgeUser`/`purgeSource` no longer exist. The one link nobody verified — whether ace forwards `--principal ""` as an empty string — remains deliberately outside the mechanism: the parse refuses an empty value if one arrives and is inert if the parser refuses first. |
| packages/ai/src/commands/tenant_ai_purge.ts:186 | D7-I6 (vocabulary from D7-I2) | Covered: `ActorAttribution` is a required field on the minted intent, so the empty `catch { return null }` has no return type to land on. Open decision 2 stands: warn-and-proceed (my recommendation) versus demanding `--actor`. Refusing an Article 17 erasure over a missing OS username is the worse failure, and the house rule pairs the relaxation with `acknowledgeUnattributedPurge` and a doctor line. |
| packages/ai/src/compliance/attest.ts:195 | D7-I3 | Covered, and the mechanism is rebuilt: the reviewer's `HOST_EVIDENCED` bypass has no spelling because there is no declared complement and `kind: 'enforce'` types `decidedBy` to `'library'`. Residue: capabilities the library genuinely cannot decide still land on `info` — correctly, and that graceful path is preserved on purpose, answering D3-final's known-uncaught row. |
| packages/ai/src/compliance/attest.ts:217 | D7-I3 | Covered: the inert export is deleted along with `PROBE`, and the drift guard becomes a real two-direction rule over a declared field. Residue: this is housekeeping plus a guard gap, not a runtime defect. The four genuinely unpinned arms (`telemetry.content_free` `:147`, `erasure.tenant` `:155`, `erasure.source` `:169`, `provenance.sources` `:183`) are what the new rule protects, and deleting one is now a typecheck failure, not only a guard failure. |
| packages/ai/src/compliance/evaluate.ts:125 | D7-I4 | Covered, with the reviewer's fatal gap closed: `wouldRefuseBy` now has a production consumer (`rehearsePolicy`) and an operator-readable sink (`guard.ai_advisory_would_refuse` + counter). The type-level honesty is unchanged and is labelled an honest weak mechanism in those words. |
| packages/ai/src/compliance/evaluate.ts:127 | D7-I3 | Covered by resolving the id once in the shared entry point, plus the newly-narrowed `CapabilityId` parameter that closes the report's missing second line (the reviewer's missed finding #1). LATENT at `e861abd`: no descriptor carries `deprecated` (`capabilities.ts:135-420`) and `ai_capability_negotiation.spec.ts:180` pins that with `assert.lengthOf(deprecated, 0)`. It arms on the first deprecation. Do NOT design against refuted #1016. |
| packages/ai/src/compliance/posture.ts:20 | D7-I2 | Covered by carrying the resolved `AiDlpAction` and keying the evidence on the closed `AI_DLP_ACTIONS` array (the open published union would not be total). Anchor corrected: the type and the array live in `constants.ts` and are public at `index.ts:27`; `define_config.ts:1306` is the `onMatch?:` field. Residue: making a profile able to DEMAND enforcement needs the `action` param, which is manifest v3 — open decision 4. |
| packages/ai/src/compliance/posture.ts:28 | D7-I1 | Covered on the derivation, and downgraded honestly since the first design: no brand, because a brand forces a shape and not a derivation. One owner for the predicate (`outputDlpEngaged`), a narrow scan, and a behavioural oracle replacing the parity spec the reviewer showed was inert. Prerequisite corrected from D2-I1 to **D3-I1**, which is what actually routes the DLP window through the payload; the "false forever" reading is refuted in ledger row 4. |
| packages/ai/src/services/ai_compliance_check.ts:45 | D7-I1 | Covered, and strengthened to a compile error: `AiRedisProbe` loses `options`, so `redis?.options?.keyPrefix` is TS2339 and the two-state read cannot be written. The check consumes a `KeyPrefixReading` minted from the same `resolveKeyPrefix` throw the sweep obeys. Residue the panel flagged: the info branch's "No action needed; this confirms the path is active" asserts a sweep it never runs — reworded in the same change, not a second defect. This check has NO spec of any kind today; the mutant adds the first. |
| packages/ai/src/services/ai_compliance_controls.ts:141 | D7-I1 | Covered by the mechanism now, not only by the mutant: after the branded reading, both `false` and `async () => false` fail to compile here, which is precisely what the reviewer showed the first design did not achieve. Note the emitted STATUS is `info`, not `action-needed` (softened at `:148-149`); the defect is the evidence sentence plus an understated verdict, and the panel's severity read is medium. Open decision 6 stands (promoting the truthful state to `satisfied`). |
| packages/ai/src/services/ai_compliance_controls.ts:149 | D7-I2 | Covered by the four-member reading. The `not-configured → info` softening is KEPT — it was written for that member and is correct there — and `unlooked` and `nothing-committed` are not softened. |
| packages/ai/src/services/ai_compliance_service.ts:284 | D7-I7 | Covered by removing the lease from the erasure path entirely, rather than by an `onHeld` parameter the reviewer correctly called a naming convention presented as a type. Residue, deliberate and now visible: two concurrent sweeps can still run, reported as `emission: 'deduped'` rather than prevented. |
| packages/ai/src/services/ai_compliance_service.ts:291 | D7-I5 | Covered, and the two mechanism gaps the reviewer found are closed: the guard parses the `AI_PURGE_STORES` literal instead of importing TypeScript into a plain-node script, and totality is structural (a `for` over the plan) rather than an assertion that `autoPurge`'s outer catch would swallow into `failed: 'unknown'`. This is the location under the fix-order constraint; nothing about it is safe to land after the idempotency repair. |
| packages/ai/src/services/ai_compliance_service.ts:466 | D7-I2 | Covered by splitting the counter, with the honest limit stated: the split is named-constant discipline, not a type. Residue: neither `ai_purge_failures` nor `ai_purge_total` is referenced by any dashboard, doc or spec (3 hits each, all in-file), so this removes a hazard for an operator who wires an alert rather than fixing a broken one. The runbook alert list should name both. |
| packages/ai/src/services/ai_compliance_service.ts:507 | D7-I7 | Covered by the owner-token handle plus renewal — the half the reviewer passed clean. Note the TTL alone already breaks exclusivity before any DEL is involved; the unconditional DEL is what makes the breach persist. Open decision 5 stands: Redis + token (my default, since the seam and constants exist) versus the strictly more correct PG session advisory lock. |

## Known-uncaught

| Location or pattern | Why no mechanism closes it today | What would |
|---|---|---|
| An `attest`-kind capability the library COULD decide, filed `decidedBy: 'host'` | The discriminated descriptor closes this for every `kind: 'enforce'` id — including `extraction.body.dlp`, the one the defect came from — but an `attest` id's decidability is a judgement, and nothing proves a `'host'` filing false. It costs writing a `hostResponsibility` sentence naming whose job it is, which is reviewable, not silent. `caughtBy: {kind:'none'}`, with a ticket. | A rule that every `attest` descriptor whose posture facts are all present on `ReportPosture` must be `decidedBy: 'library'`. That is a semantic claim about a decider that does not exist yet, so it cannot be written before the capability is. |
| `readAuditDestinations` / `readReplicationLag` / `readKeyPrefix` computing the wrong reading | A brand forces a SHAPE, never a BEHAVIOUR. The minting function's own correctness is pinned by one spec each and by nothing structural. | Nothing type-level. This is the honest bound and it is stated inside D7-I1 rather than parked here as an excuse; the three specs are the whole of it. |
| `deployPosture` computing `extractionBodyInspected` wrongly a second time | Same class. Named as an honest weak mechanism in D7-I1: the predicate has one owner and a narrow scan bans `inspectBody` reads outside three modules, but no type stops the owner from being wrong. | The behavioural oracle D3-I1 makes possible (a detectable value in an extraction answer must come back masked). It is written; it is a spec, not a compiler. |
| The `requires` value on a `PurgeStoreDescriptor` | It is a human judgement. Nothing proves `memory` genuinely needs the epoch, only that the judgement is written once and enforced everywhere. | Nothing, and the invariant says so. The value of the change is that the coupling becomes a reviewed data edit instead of line order in four methods. |
| Two concurrent purge sweeps for one tenant | Deliberate. Every delete is idempotent, and abandoning a non-retryable lifecycle erasure is strictly worse than redundant SCAN+DEL load. | A PG session advisory lock held for the erasure's duration (open decision 5), which removes the TTL and ownership problems and costs a held DB session. |
| Whether ace forwards `--principal ""` as an empty string | The parser is a dependency and is not in the pinned tree; neither the panel, the analysis nor the reviewer could resolve it with a file:line. | An integration spec driving the real ace runner. D7-I6 is stated so it holds either way, which is why it was not written. |
| A false sentence in a docs page that exists | `check-docs-code.mjs` and `test:integrity` check that documentation EXISTS, not that it is true — the same bound D3-final records. It is also a CI step (`ci.yml:69`), not part of `npm run check`. | For the purge summary specifically, generating the row list from `AI_PURGE_STORES` under D7-I5 removes the prose from the loop. For the rest, nothing; I do not know how to write a docs-truth gate and will not claim one. |

## Honesty bound

- **I ran nothing.** No `npm run test`, no `npm run gate -- ai`, no `npm run check`, no
  typecheck. Every "this spec goes red / stays green" judgement is read from the spec
  source and its doubles at `e861abd`. The four I quoted verbatim this pass and am
  confident in: `behavior_ai_compliance_service.spec.ts:237-249` and `:311-317` and
  `:319-327`, and `behavior_extraction_dlp_posture_capability.spec.ts:101-115`. The lock
  double at `:116-125` I re-read and it does discard `PX` and `del` unconditionally.
- **I did not prototype the brands.** `DestinationReading`, `ReplicationReading`,
  `KeyPrefixReading` and `PurgeIntent` are asserted to behave the way `AdmittedPayload`
  does in D3-I1 and `FragmentChars` in D2-I1, both of which were prototyped by their
  domains; I did not compile mine. I DID verify the ripple I was worried about:
  `ReportPosture` has exactly one literal construction site tree-wide (`attest.ts:205`,
  deleted by D7-I3), is not re-exported from `packages/ai/src/index.ts` and is not on the
  `exports` map, so the `.d.ts` worry in the first design was too conservative. I also
  verified the cost the review missed: **`DeployPosture`** IS built as a literal in two
  specs (`behavior_extraction_dlp_posture_capability.spec.ts:27-37`,
  `security_ai_policy_cannot_widen_residency.spec.ts`), which is one reason the extraction
  clause is not branded.
- **The discriminated `CapabilityDescriptor` is the one type change I am least sure lands
  cleanly.** `AI_CAPABILITY_MANIFEST` is typed `readonly CapabilityDescriptor[]` and is not
  `as const` (`capabilities.ts:131`), and `EnforceCapabilityId` is a hand-written
  `Extract<CapabilityId, …>` (`:433-442`), not derived from the data. So the union between
  manifest DATA and decider CODE is closed by a source scan, exactly as rule 3 already
  closes it for `enforce` — not by the compiler. I say that rather than implying the type
  does more than it does.
- **I did not verify the bentocache tiering claim** behind fix-order row 1, and neither did
  the reviewer. The row's argument rests on `bumpEpoch`'s read-back resolving off the L1 its
  own `set` populated (`gateway/idempotency.ts:1090-1104`); I read the method and it does
  `set` then `get` through `this.#store` with a fail-closed comparison, but the store's
  tiering is a property of the adapter I did not open. The ORDER is safe either way.
- **I did not read `docs/guides/satellites/ai-compliance.md:274-275`** to confirm the
  advisory example's `effectiveFrom: '2027-01-01'`; that claim carries over from the
  analysis and the reviewer did not check it either. I DID re-read `ai-runbook.md` around
  `:690-705` and the "four rows in order" prose is stale as described.
- **Absence claims and their controls, run this pass**:
  `grep -rn "ReportPosture\|reportPosture" packages/ai/{src,tests}` → 12 hits in 5 files,
  one literal construction (`attest.ts:205`);
  `grep -rn "compliance\.purge(Tenant|User|Source)" packages/ai/{src,providers} examples apps`
  → 3 hits, all `tenant_ai_purge.ts:132,134,136`;
  `grep -rn "check-docs-code" .github/workflows package.json` → `ci.yml:69`,
  `package.json:50,59`. The `ATTESTED_CAPABILITIES` → 1 hit and `DECIDED_CAPABILITIES` → 4
  hits control pair is the reviewer's, re-used rather than re-run.
- **Severity**: I have used the panel's corrected severities throughout, not the filed ones.
  Five of the seven "high" filings were moved down by at least one lens, and two locations
  (#1003/#1018, #1017) are guard gaps and observability defects with no wrong runtime output
  at all. Size the plan on that.
