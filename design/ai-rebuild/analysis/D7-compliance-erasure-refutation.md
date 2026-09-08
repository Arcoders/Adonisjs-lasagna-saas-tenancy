# D7-compliance-erasure — adversarial review

## Verdict summary

The diagnosis survives almost intact — I re-derived every structural claim it makes about
the tree and found no fabricated anchor, and its four R13 "inert double" calls (the
PX-ignoring lock fake, the superset detector fixture, the `summary.ok`-only audit spec,
the `info`-only advisory spec) are all true of the source. What does not survive is the
*mechanism* half of four of the seven invariants. Three assert inexpressibility they do
not have (D7-I1's resolver type is satisfied by `async () => false`, an idiom that already
appears eight times in this repo's own golden spec; D7-I3's set-equality rule is defeated
by appending the id to `HOST_EVIDENCED`; D7-I7's `onHeld` policy is a parameter, and the
analysis's own second mutant test writes the code it says is unwritable), and D7-I4's
compensating detection channel does not exist — `wouldRefuseBy` would have zero consumers
in the tree. The single strongest objection is cross-domain: D7 defers the honesty of
`extractionBodyInspected` to D2-I1, but D2-I1 as D2 actually wrote it is a
*size-measurement* invariant that never routes the tool-call carrier through an inspector,
so under the two plans as written the honest value of that fact is `false` forever, and
the fix-order row's stated mitigation never fires.

## Per-invariant findings

### D7-I1: A compliance-facing reader never re-derives a runtime fact; it calls the function the rail obeys, or is handed a resolver for it

- **Inexpressibility holds**: **NO** — two bypasses.
  1. `offsiteReplication: () => Promise<boolean>` is satisfied by `async () => false`.
     The invariant claims "`{ offsiteReplication: false }` stops compiling ... the exact
     literal at controls.ts:141 and :59 becomes a type error, not a review note". True of
     the *spelling*; false of the *defect*. The thunk-of-a-literal is already the house
     idiom: `packages/ai/tests/@architecture/docs/ai_generated_matrix_golden.spec.ts:89,
     110, 128, 151, 164, 177, 189, 205` each pass `offsiteReplication: async () => false`.
     A future author writing that same line in `ai_compliance_controls.ts` reproduces
     "a compliance artifact asserting an absence it never looked up", and it typechecks.
     `check-ai-posture-single-derivation.mjs` does not see it either: the invariant scopes
     that scan to re-derived *predicates* inside `posture.ts`, not to constant resolvers
     supplied at control sites.
  2. The brand. A TypeScript brand is defeated by one `as`. It also has to accommodate the
     literal `ReportPosture` constructions that already exist —
     `packages/ai/src/compliance/attest.ts:203-213` (`PROBE`),
     `behavior_extraction_dlp_posture_capability.spec.ts`'s posture factory,
     `security_ai_policy_cannot_widen_residency.spec.ts` — and whatever escape lets those
     compile is available to `src/`. The honesty bound says it "did not prototype
     branding"; that admission is accurate, but "the brand stops the 'just build the
     object inline' workaround" is stated as fact and is not one.
- **Rebuilds something that ships**: no. `resolveKeyPrefix` is at
  `packages/ai/src/services/redis_keyspace.ts:113-126` with exactly the three-state
  fail-loud posture claimed, one consumer at `:227`, and it genuinely is not called by
  `ai_compliance_check.ts:45`. Control grep used: `resolveKeyPrefix` over `packages/ai`
  (5 hits: decl + 1 src consumer + 3 in
  `security_redis_keyspace_sweep_is_prefix_correct.spec.ts`), against the control symbol
  `attestCapability` over `packages/ai/src` + `packages/ai/providers` (6 hits) — the
  control returning hits proves the search reaches both trees. The provider's live
  resolver at `ai_provider.ts:878-889` is real and is plumbed only to
  `generateComplianceControls`, never to `compliance.register(aiAuditReplicationControl(...))`
  at `:873`. "Wire, do not author" is the correct read.
- **Hardwires something**: no.
- **Mutant is real**: **partly NO.** Two mutants are proposed; one works and one is inert
  for the defect that matters.
  - The `aiAuditReplicationControl` mutant is real. The control is a factory
    (`ai_compliance_controls.ts:125`), so a spec injecting `async () => true` goes red the
    moment the body ignores the injected resolver. Good mutant, and the analysis is right
    that no spec imports this control today (no file under `packages/ai/tests` names
    `aiAuditReplicationControl`).
  - The **parity mutant is inert**. It asserts that `deployPosture(ai)` agrees with the
    real `composeOutputGate` about whether "an inspector was actually pushed". That is not
    a parity with the property the posture claims. `composeOutputGate` pushes an inspector
    for `options.redactOutput` alone (`output_gate.ts:81-90`), so a config with a host
    redaction hook and no detectors makes the two sides disagree on a perfectly legitimate
    deployment; and, far worse, for the config the invariant exists to protect
    (`inspectBody: true` + detectors) *both* sides read true while **zero detectors ever
    see the extraction answer**: the composed gate inspects `bounded.data`
    (`output_gate.ts:107`) and the extraction answer is collected off `fragment.toolCall`
    (`ai_extract_controller.ts:899`). This is precisely the corpus's "structural scan
    asserting a validator is WIRED while the depth of what it measures is delegated
    elsewhere" form — the same form D2's own analysis says leaves `check-ai-invariant-8`
    green with a bound measuring the wrong field.
  - The claim that `behavior_extraction_dlp_posture_capability.spec.ts:109` enshrines
    defect #1005 is **verified verbatim**: `assert.isTrue(read({ inspectBody: true }))`
    with no `outputDlp` in scope. That half of the mutant section is exactly right.
- **Finding**: the type change relocates the defect rather than removing it
  (`async () => false`), and the parity spec that is supposed to backstop the type is
  green for the one config the invariant is written about. What actually holds this
  invariant up is one injected-resolver spec on one of the four controls.

### D7-I2: A fact with more than two states is spelled with more than two members

- **Inexpressibility holds**: yes for the two type changes, with one uncovered state.
  `attest.ts:78-95` really does branch on `posture.replicationLag === 0` and
  `typeof === 'number'`, and `attest.ts:112` really is
  `posture.outputDlpDetectors.length > 0` — both stop compiling against the proposed
  shapes. The metric-split honest limit is accurate and correctly labelled as weaker.
  **But** the mechanism claims `readReplicationLag`'s "three return paths already
  correspond exactly to the three members". There are four states and three paths.
  `worstReplicationLag` (`packages/ai/src/services/audit_replication.ts:164-171`) seeds
  `worst = 0` and returns it for an empty `positions` array, and `positions()` is a bare
  read of `readReplicationPositions()` (`ai_audit_replicator.ts:82-84`). So a deployment
  with a sink configured whose replicate job has never run — or one with no committed rows
  at all — yields `{kind:'measured', lag:0}` and earns the strongest sentence in the file:
  "Every committed audit row is confirmed off-site ... under a receipt stored with the
  high-water mark" (`attest.ts:78-84`). `ReplicationReading` as specified carries R6
  forward inside its own `measured` member.
- **Rebuilds something that ships**: no, with one anchor slip. `PurgeStepStatus` really
  does contain `'skipped'` (`ai_compliance_service.ts:64`) and `#step` records all three
  (`:359-378`). `AiDlpAction` is anchored at `define_config.ts:1306` — that line is the
  `onMatch?: AiDlpAction` *field*; the type and `AI_DLP_ACTIONS` live in `constants.ts`
  and are already public surface (`packages/ai/src/index.ts:27-28`). Doesn't change the
  conclusion; the vocabulary genuinely ships. `resolveDlpAction` is at
  `output_dlp.ts:155-157` exactly as claimed.
- **Hardwires something**: no. `AI_PURGE_AUDIT_UNWRITTEN_METRIC` joins named constants.
- **Mutant is real**: yes, all three. (c) is verified against source:
  `behavior_ai_compliance_service.spec.ts` "a best-effort kernel-audit failure never flips
  the purge" asserts only `assert.isTrue(summary.ok)` and would stay green with
  `AI_PURGE_FAILURES_METRIC` re-emitted from the audit catch — a genuine
  discarded-outcome inert guard. (b)'s premise is verified too: `onMatch` appears in
  exactly 6 spec files, none compliance-facing
  (`behavior_ai_preset_expands_into_real_blocks`, `docs_ai_surface_documented`,
  `security_ai_guard_emission_matrix`, `security_output_dlp_split_fragment`,
  `behavior_output_redaction_flow`, `security_output_dlp_config`).
- **Finding**: the `measured` member is still two states in one — an unrun sink and a
  fully-caught-up sink are both `lag: 0`, and `lag: 0` is the arm that prints the receipt
  sentence. The union needs a fourth member (or `measured` must carry whether any
  checkpoint exists), otherwise this fixes the read-failure collapse and leaves the
  never-ran collapse, which is the one a fresh deployment actually hits.

### D7-I3: One requirement, one judge

- **Inexpressibility holds**: **NO.** The exhaustive `Record` only bites once an id is a
  member of one of the three *unions*, and choosing which union is the author's decision —
  the same decision that was got wrong for `extraction.body.dlp`. The escape hatch is
  `HOST_EVIDENCED: readonly CapabilityId[]`, a plain declared array in
  `packages/ai/src/compliance/capabilities.ts`. Appending a new posture-decidable id there
  is one line, satisfies rule 5's set-equality in *both* directions, compiles, and the
  report says `info` forever: #1001 reproduced under the new guard, by the shortest path.
  Rule 5's other half ("every posture-decided descriptor's `boundAt` file mentions its
  id") does not apply to `HOST_EVIDENCED` members at all — and today it would carry no
  signal anyway: `grep -c "kind: 'attest'" packages/ai/src/compliance/capabilities.ts`
  → 16 and `grep -c "boundAt: 'src/compliance/attest.ts'"` → 16, i.e. all sixteen attest
  descriptors already name attest.ts as their binding while nine of them have no arm
  (16 minus the 7 attest-kind arms in `decide()`). The field that would flag a false
  binding claim is uniformly false already.
  Secondary: the "three disjoint sets whose union equals `AI_CAPABILITY_IDS`" taxonomy
  drops the `kind` dimension. Seven attest-kind ids are posture-decided today
  (`audit.replication.offsite`, `training.optout`, `telemetry.content_free`,
  `erasure.tenant`, `erasure.principal`, `erasure.source`, `provenance.sources`) and must
  live in `POSTURE_DECIDERS`, but `evaluateEgress` skips non-enforce descriptors at
  `evaluate.ts:139`, so "shared by `evaluateEgress` and `attestCapability`" is only true
  of the enforce-and-posture subset, and rule 5 cannot distinguish a correctly-filed
  attest-kind id from a mis-filed enforce-kind one.
- **Rebuilds something that ships**: no. Verified in the live tree at `e861abd`:
  `grep -rn ATTESTED_CAPABILITIES` over `packages/ai/{src,tests,providers}`, `scripts`,
  `docs` → **1 hit**, `attest.ts:217`, its own declaration. Control grep in the same
  invocation: `DECIDED_CAPABILITIES` → **4 hits** (`evaluate.ts:171` plus
  `ai_invariant_12_capability_binding.spec.ts:13,66,188`). The control returning four
  proves the search works, so the absence is real. `check-ai-invariant-12.mjs:133` really
  does narrow to `descriptors.filter(d => d.kind === 'enforce')` for rules 1-3, and
  `parseDeciders` (`:90-97`) really is a regex over the `DECIDERS` table.
  `resolveCapabilityId` and `assertCapabilityParams` both exist as described.
- **Hardwires something**: no.
- **Mutant is real**: yes, with a caveat. (a) The four unpinned arms are genuinely
  unpinned, and a set-equality spec goes red when one is deleted — *but only because the
  set shrinks*. Deleting an arm and appending the id to `HOST_EVIDENCED` in the same diff
  keeps it green, which is the bypass above expressed as a mutant. (b) is real and its
  premise is verified: `ai_generated_matrix_golden.spec.ts:148-159` configures
  `detectors: ['pan-luhn','jwt']` against `FIXTURE`'s `zz.art2.inspection`, whose
  requirement is `params: { detectors: ['pan-luhn'] }` (`:41`) — a strict superset, so
  params-blindness cannot be exhibited by that double. R13 call confirmed.
- **Finding**: rule 5 is a *partition* check, not a *correctness* check, and the partition
  has an unguarded absorbing member. Without a rule constraining what may enter
  `HOST_EVIDENCED` — the obvious candidate being "no `HOST_EVIDENCED` descriptor may name
  `boundAt: 'src/compliance/attest.ts'`", which nine descriptors violate today and which
  would therefore have to land as data-plus-guard in one change — the guard is green on
  the exact defect it was written for. Note also that rule 5 must regex-parse
  `HOST_EVIDENCED` out of source: `npm run check` spawns each guard with
  `execFileSync(process.execPath, [guard])` (`scripts/check.mjs:85`), plain node with no
  tsx, so both halves of rule 5 are source scans, not just the `boundAt` half flagged.

### D7-I4: An advisory obligation is EVALUATED, on a non-refusing channel that the report renders

- **Inexpressibility holds**: the analysis says outright it is "HONESTLY WEAK as a
  type-level mechanism" and "a guard-backed invariant, not a type-backed one". That
  admission is accurate and is not itself a finding. **But the compensating claim in the
  same paragraph is false.** It says "`wouldRefuseBy` is rendered into an auditor-facing
  artifact, so an empty field on a violated advisory rule is visible in the golden matrix
  spec". It is not rendered anywhere. A grep for `evaluateEgress|ComplianceDecision`
  across `packages/ai` returns only `compliance/types.ts:104`, `compliance/evaluate.ts`,
  `compliance/policy_engine.ts:45,190` and four spec files. The one production consumer is
  `packages/ai/src/services/residency_gate.ts:238-245`, which reads `decision.allowed` and
  `decision.refusedBy[0]` and discards everything else. `generateComplianceControls` never
  constructs a `ComplianceDecision` at all: it calls `attestCapability` per requirement
  (`generated_controls.ts:113-121`) against a `ReportPosture`, and the advisory downgrade
  at `:136-138` is over *attestation statuses*, not over refusal reasons. So as specified,
  `wouldRefuseBy` has **zero** consumers.
- **Rebuilds something that ships**: no.
- **Hardwires something**: no.
- **Mutant is real**: yes, but it pins the field rather than the outcome. Restoring
  `if (obligation.severity === 'advisory') continue` above the requirement loop makes the
  proposed unit spec red, because that spec drives `evaluateEgress` directly. The claim
  that the nearest existing spec stays green is verified:
  `ai_generated_matrix_golden.spec.ts:174-184` asserts only
  `assert.equal(advisory.status, 'info')`, which is equally true when nothing was
  evaluated.
- **Finding**: as written this invariant fixes the data structure and not the defect.
  #1011's harm is "the rehearsal reports zero problems to the operator"; after D7-I4 the
  four request-fact capabilities (`egress.model.pinned`, `egress.provider.allowlist`,
  `egress.provider.local_only`, `extraction.body.dlp`) still produce nothing an operator
  can read — no report line, no audit-row field, no metric — because the only structure
  carrying `wouldRefuseBy` is thrown away one function later. The invariant needs a named
  sink (the `ai.*` audit row's metadata, a `guard.ai_advisory_would_refuse` emission, or a
  per-request counter), and the fix-order row putting D7-I3 before D7-I4 does not supply
  one, because the report path does not go through `evaluateEgress` at all.

### D7-I5: A purge is a total run over a declared store table

- **Inexpressibility holds**: yes. `Record<PurgeStepName, PurgeStoreDescriptor>` genuinely
  makes a new `PurgeStepName` (`ai_compliance_service.ts:57-64`) without a descriptor a
  compile error, using the same device as `DECIDERS: Record<EnforceCapabilityId, Decider>`
  (`evaluate.ts:45`). Deleting `#gateOpen` (`:354-356`) genuinely removes the
  position-in-a-sequence precondition from all four call sites (`:195`, `:232`, `:264`,
  `:291` — I confirmed the gate is applied on all four paths). The honest limit
  ("`requires` is still a human judgement") is accurate.
- **Rebuilds something that ships**: no. `'skipped'` is already in `PurgeStepStatus`
  (`:64`) and already used for `no_principal` (`:245`), `purge_in_progress` (`:335`),
  `embeddings_not_configured` (`:383`) and `rowscope_unsupported` (`:393`).
- **Hardwires something**: no. `residency: 'backoffice'` is a category label, not a schema
  name, and does not trip `check-no-hardcoded-backoffice.mjs` (its patterns are
  `\bbackoffice\.<table>` in raw SQL and `connectionName: 'backoffice'`,
  `scripts/check-no-hardcoded-backoffice.mjs:36-38`). Minor: `requires` is a single step
  name rather than a set, so a store with two preconditions is not expressible.
- **Mutant is real**: yes. Planting `requires: 'epoch'` on the `feedback` and
  `action_ledger` descriptors makes the new spec's
  `assert.deepEqual(feedback.calls, ['tenant-c'])` fail. And the claim that a spec must go
  RED is verified verbatim: `behavior_ai_compliance_service.spec.ts:237-249` asserts
  `assert.deepEqual(summary.steps.map(s => [s.step, s.status]), [['epoch','failed']])` —
  it encodes the defect as the contract. The integration spec really is silent:
  `security_ai_purge_completeness_real_stores.spec.ts` calls `compliance.purgeTenant` at
  `:311` on an all-healthy path and never calls `autoPurge`.
- **Finding**: two mechanism gaps, neither fatal to the invariant itself.
  1. **The rebuilt guard is not runnable as specified.** The mechanism says
     `check-ai-purge-covers-stores.mjs` "stops grepping method bodies for a quoted step
     name and **imports** `AI_PURGE_STORES`". `npm run check` runs each guard as
     `execFileSync(process.execPath, [join(HERE, guard)])` (`scripts/check.mjs:85`) —
     plain node, no tsx — and `check.mjs`'s own header (`:3-5`) says the aggregate
     deliberately excludes guards that need a build. A `.mjs` guard cannot import
     `purge_plan.ts`. The only precedent for importing TS from a script is
     `scripts/scaffold_test_tree.ts`, which is not in the `check` list. So the guard has
     to keep parsing source with a regex — the same class of control the invariant says it
     is replacing — and the "already ships" row for this same script says "extend its
     DEPTH ... do not replace it", which contradicts the mechanism row.
  2. **The totality assertion has no stated fail posture, and the one path that most needs
     it swallows it.** "A store that produces no step at all becomes a runner invariant
     violation (`steps.length !== plan.length`)" — if that throws, it throws inside
     `autoPurge`, whose outer `catch` (`ai_compliance_service.ts:315-318`) calls
     `#autoPurgeFailed(tenant, trigger, [])` with an **empty** steps array, so the guard
     payload degrades to `failed: 'unknown'` (`:471-478`): exactly the signal loss this
     invariant exists to remove.

### D7-I6: The erasure command parses each input once into a typed intent

- **Inexpressibility holds**: yes for the scope half. `this.principal!` (`:132`) and
  `this.source!` (`:134`) are present and load-bearing as claimed, and a discriminated
  `PurgeIntent` genuinely removes both. The `includeDeleted` half is honestly labelled
  "that half is honestly weaker", and that label is accurate:
  `TenantRepositoryContract.findByIdOrFail(id, includeDeleted?)`
  (`packages/core/src/types/contracts.ts:107`) leaves the argument optional, so nothing
  types the call site into passing `true`.
- **Rebuilds something that ships**: no. The `--actor` flag exists
  (`tenant_ai_purge.ts:67-71`), `actorId: opts.actorId ?? null` is a designed nullable on
  the kernel row (`ai_compliance_service.ts:461`), and the lifecycle path writes
  `lifecycle:<trigger>` (`:306`). For the absence claim the analysis reports
  `includeDeleted` → 0 hits in `packages/ai/{src,providers}` with `findByIdOrFail` → 3
  hits as control; I confirmed the contract side (`contracts.ts:102,106,107,110` all carry
  the parameter) and the AI-side call at `tenant_ai_purge.ts:94` omitting it.
- **Hardwires something**: no.
- **Mutant is real**: **partly NO — the guard cannot see the wiring.** The invariant's own
  rationale for driving the pure function is that it "sidesteps the panel's one unverified
  link (whether the ace parser forwards an empty string)". That trade has a cost the
  analysis does not name: `security_purge_scope_never_widens.spec.ts`, driving
  `parsePurgeIntent({...})` directly, stays **green** against the most likely regression,
  which is not "the parse got weaker" but "`run()` stopped calling the parse". A future
  author who reinstates `const scope = this.principal ? 'user' : ...` inline at
  `tenant_ai_purge.ts:101` leaves the parser and its spec untouched and reintroduces the
  full defect. The same gap applies to `#preview` "takes the same parsed intent" (`:144`),
  asserted with no named guard, and to mutant (b), which asserts "the resolver was called
  with `includeDeleted === true`" — an assertion requiring `run()` to be driven, i.e.
  exactly the ace harness (a) was designed to avoid. As stated, the two mutants belong to
  two different harnesses and only one of them is specified.
- **Finding**: the invariant needs a third, wiring-level pin — an architectural scan
  asserting `tenant_ai_purge.ts` contains no scope ternary outside `parsePurgeIntent`, or
  a command-level spec — or the mutant it names is inert against the regression it is most
  likely to face.

### D7-I7: Mutual exclusion and once-per-erasure emission are two mechanisms with opposite fail postures

- **Inexpressibility holds**: **NO for the `autoPurge` half; yes for the release half.**
  - Release: correct and clean. `#releaseLock(tenantId)`
    (`ai_compliance_service.ts:504-511`) issues a bare `redis.del` and the stored value is
    the constant `'1'` (`:489-495`). Replacing it with `lease.release()` on a handle that
    closes over a per-acquisition token genuinely removes "delete by name" from the
    callable surface — there is no function left that takes a tenant id and deletes the
    key. `AiRedisLock` (`redis_seam.ts:117-122`) does need `eval` added, exactly as
    stated.
  - `onHeld`: the claim is "`autoPurge` calling something that can answer 'you may not
    erase' stops being possible once the lifecycle path passes `onHeld: 'proceed'` and the
    seam's return type for that policy has no `'held'` member". The policy is a
    **parameter**, not a property of the path. Nothing types `autoPurge` to `'proceed'`;
    a one-word edit at the call site restores the refusal the analysis proved is wrong.
    The invariant's **own second mutant test** — "make `autoPurge` route through the
    `'refuse'` policy" — is the code it says cannot be written. An invariant whose mutant
    writes the pattern it calls inexpressible is guard-backed, and unlike D7-I4 it is not
    labelled as such.
- **Rebuilds something that ships**: no. `pg_advisory_xact_lock` is correctly cited as
  prior art to reference rather than rebuild, and the Redis lock seam genuinely lacks
  `eval` today.
- **Hardwires something**: no — this invariant *removes* a hardwiring, and it is the
  strongest hardwiring answer in the domain. `PURGE_LOCK_TTL_MS = 10 * 60 * 1000`
  (`ai_compliance_service.ts:43`) is confirmed a fixed ten minutes over an erasure
  `vector_store_service.ts:89` calls uncapped, and the target machinery exists:
  `packages/ai/src/constants.ts` is a real module and `assertBoundedInteger` is used 22
  times in `validate_config.ts`.
- **Mutant is real**: yes. The double at `behavior_ai_compliance_service.spec.ts:116-125`
  is verified structurally incapable of exhibiting either defect — its
  `set(key, _v, ..._args)` discards the `PX` argument entirely and its `del(key)` deletes
  unconditionally from a `Set` — which is exactly why the lock spec at `:311-317` ("a
  concurrent purge is skipped by the per-tenant lock") is green. A fake honouring `PX` on
  a virtual clock exhibits both. Good call.
- **Finding**: half the invariant is type-backed and half is a naming convention presented
  as a type. The `onHeld` split is the right *design*; it is not an *inexpressibility*,
  and the plan should say so, because the mistake it prevents (routing the lifecycle path
  through `'refuse'`) is the mistake the panel already proved someone would make.

## Coverage quality audit

Per instruction I did not re-count the table. On quality, four rows are nominal:

- **`packages/ai/src/compliance/posture.ts:28` → D7-I1.** Nominal, and the residue note
  under-states the problem. It defers the honest value to D2-I1 and offers a fallback
  ("derive the fact with a third input ... which is `false` today and **flips with
  D2-I1**"). It does not flip. D2-I1, as `design-analysis/D2-stream-spine.md:9-17`
  actually states it, is a *size-measurement* invariant: it introduces
  `fragmentPayloadChars`, has `boundedFragmentGate` / `createOneShotCollector` / the
  tool-loop accumulator read it, bans `.data.length` under `packages/ai/src/gateway/`, and
  closes `one_shot.ts:89` and `tool_loop.ts:217`. It never routes `toolCall` content
  through an inspector, and `composeOutputGate` would still call `window(bounded.data)`
  (`output_gate.ts:107`) while the extraction answer is read off `fragment.toolCall`
  (`ai_extract_controller.ts:899`). So under the two plans as written, the honest value of
  `extractionBodyInspected` is `false` **permanently**, which turns open decision 3 from
  "one wave or a release note" into "any profile requiring `mode: 'inspected'` refuses
  100% of chat and embedding egress, forever". The fix-order row naming D2-I1 as the
  prerequisite names the wrong prerequisite; what is needed is a new invariant (D2's or
  D3's) that makes the DLP inspector observe the tool-call carrier.
- **`packages/ai/src/compliance/evaluate.ts:125` → D7-I4.** Nominal: the invariant adds a
  field with no consumer (above), so the confirmed framing — "the rehearsal is
  indistinguishable from 'nothing would be refused'" — is unaddressed at the layer an
  operator reads.
- **`packages/ai/src/services/ai_compliance_controls.ts:141` → D7-I1.** Covered by the
  mutant, not by the mechanism, because `async () => false` typechecks.
- **`packages/ai/src/compliance/attest.ts:195` → D7-I3.** The residue note is honest, but
  the sentence "the guard must assert set equality against the DECLARED `HOST_EVIDENCED`
  complement" is exactly what makes the guard bypassable: asserting against a declared
  complement means the complement can absorb anything.

## What the analysis MISSED

1. **`attestCapability` takes an unbranded `string`.** `attest.ts:32` is
   `attestCapability(id: string, posture: ReportPosture)` and returns an honest `info` for
   an unpublished id. D7-I3 changes the first parameter to `resolvedId` but no invariant
   narrows it to `CapabilityId`. While it is `string`,
   `generated_controls.ts:115`'s `resolved?.id ?? requirement.capability` can hand it an
   arbitrary host-authored string and get `info` — the same "reports info instead of
   deciding" outcome through a different door. `evaluate.ts:128-137` explicitly refuses an
   unknown capability "so a bypassed boot check degrades to a denial rather than to an
   unenforced rule"; the report has no such second line, and no invariant adds one.
2. **`replicationLag` stays optional everywhere.** D7-I1's fail posture is "a compliance
   artifact may say 'I could not tell' and may never assert an absence it did not look
   up", but the mechanism only makes `offsiteReplication` a required resolver.
   `reportPosture`'s second argument declares `replicationLag?: number | null` and defaults
   it to `null` with an approving comment (`posture.ts:44-49`), and
   `GeneratedControlDeps.replicationLag` is optional too (`generated_controls.ts:47`,
   consumed at `:111` as `deps.replicationLag ? await deps.replicationLag() : null`). A
   caller that simply omits the resolver produces the same never-looked-up `null` the
   invariant is written against, and no invariant closes it.
3. **The lag-0 fourth state** (see D7-I2's finding): a configured sink that has never run
   earns the report's strongest sentence.
4. **`check-docs-code.mjs` is not in `npm run check`.** D7-I1, D7-I2 and D7-I6 all put
   docs repairs behind it (the reworded `controls.ts:41-44` comment, the runbook alert
   list, the stale `ai-runbook.md` summary prose). `scripts/check.mjs:3-5` states the
   aggregate "Excludes gates that need a build (check-docs-code)". Those R11 repairs are
   pinned by a CI-only job, not by the gate a contributor runs, which is weaker than the
   Guard rows imply. The stale prose itself is verified: `ai-runbook.md` still says the
   real run "prints the per-step summary, four rows in order: `epoch`, `memory`,
   `companion`, `embeddings`", omitting `feedback` and `action_ledger`.
5. **Internal inconsistency on `check-ai-purge-covers-stores`.** The "already ships" table
   says extend its depth and do not replace it; D7-I5's mechanism replaces its detection
   method outright with an import that cannot run under `npm run check`. One of the two
   rows has to give.
6. **No false "already ships" claims found.** Every row I checked is true of `e861abd`:
   `resolveKeyPrefix` (`redis_keyspace.ts:113-126`), the provider's live off-site resolver
   (`ai_provider.ts:878-889`), `readReplicationLag` degrading to `null`
   (`ai_provider.ts:1141-1149`), `GeneratedControlDeps` thunks
   (`generated_controls.ts:34-49, 109-112`), `'skipped'` in `PurgeStepStatus`
   (`ai_compliance_service.ts:64, 359-378`), `AiBackofficePurgeSeam` required,
   `check-ai-purge-covers-stores`'s text-presence `purged` claim
   (`scripts/check-ai-purge-covers-stores.mjs:248-265`), `resolveCapabilityId`,
   `assertCapabilityParams`, `DECIDED_CAPABILITIES` + rule 3
   (`check-ai-invariant-12.mjs:155-177`), `guard.ai_auto_purge_failed`
   (`ai_guard_registry.ts:396`), the `--actor` flag, `pg_advisory_xact_lock`, and the
   three-state attestation vocabulary (`attest.ts:13-25`). This is a materially better
   baseline ledger than the previous bundle's.

## What I did not verify

- **I did not run any suite, guard or typecheck.** No `npm run test`, no
  `npm run gate -- ai`, no `npm run check`. Every "this spec would go red / stay green"
  judgement above is read off the spec source and its doubles at `e861abd`, exactly as the
  analysis's own honesty bound says of itself. The judgements I am most confident in are
  those where I quoted the assertion verbatim
  (`behavior_ai_compliance_service.spec.ts:237-249` and `:319-327`,
  `behavior_extraction_dlp_posture_capability.spec.ts:109`,
  `ai_generated_matrix_golden.spec.ts:41` vs `:155`, `:174-184`, and the lock double at
  `:116-125`).
- **I did not verify the bentocache tiering claim** behind fix-order row 1 — that
  `bumpEpoch`'s read-back (`gateway/idempotency.ts:1090-1104`) resolves off the L1 the
  same call wrote, so the epoch step cannot fail on a real Redis outage. I read the method
  and it does `set` then `get` through `this.#store` with a fail-closed comparison;
  whether the store's `set` resolves and its `get` answers from L1 with L2 down is a
  property of the store implementation I did not open. The fix-order argument rests
  entirely on that property, and it is the argument the analysis calls "the domain's
  unrecoverable ordering mistake".
- **I did not verify the ace parser question** (whether `--principal ""` arrives as an
  empty string). Like the analysis, I treat D7-I6 as holding either way.
- **I did not prototype branding `ReportPosture`,** and I did not enumerate its `.d.ts`
  consumers. I did confirm it is not re-exported from `packages/ai/src/index.ts` and is
  not on the `exports` map (`packages/ai/package.json:19-26`), which makes the analysis's
  ripple worry more conservative than necessary, not wrong.
- **I did not read the docs pages** the invariants cite except `ai-runbook.md` around
  :690-705. In particular I did not check
  `docs/guides/satellites/ai-compliance.md:274-275` for the `effectiveFrom: '2027-01-01'`
  advisory example D7-I4 says does not exercise the feature it documents.
- **My greps were narrowed to `packages/ai`, `packages/core/src`, `scripts` and `docs`.**
  A repo-wide grep timed out repeatedly in this environment, so an occurrence outside
  those trees (e.g. `examples/`, `apps/rental`) would not have been seen. The absence
  claims above are absences within those trees, and each is paired with a control symbol
  that returned hits from the same invocation.
