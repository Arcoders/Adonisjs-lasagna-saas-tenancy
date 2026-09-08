# 10 Compliance and erasure: what a report may assert, and what a delete may be gated on

Sixteen locations, eight of them high. This rail owns the fifth of the five orderings in
`19-execution.md` section 1, the only mistake in the bundle that cannot be undone after the fact,
because its failure mode is permanent unrecoverable retention of tool output in a shared PostgreSQL
schema.

Two halves, one root each. The reporting half authors facts about the deployment that nobody looked
up, and sends one requirement to two judges that have already drifted apart. The erasure half gates
four deletes on a position in a sequence, and gates the run on one lock carrying two policies whose
correct fail postures are opposite.

## 1. What already ships

The reviewer checked every "already ships" claim in the first draft against `e861abd` and found no
false one, calling it a materially better baseline ledger than the previous bundle's. Most of this
rail is preserved rather than rebuilt.

- **The three-state attestation vocabulary** (`attest.ts:13-25`): satisfied, action-needed and info,
  where info is the graceful path for a capability the library cannot decide. G3 keeps that arm.
- **`DECIDERS: Record<EnforceCapabilityId, Decider>`** at `evaluate.ts:45`. The device G3 and G5 copy
  is already in this file, a closed `Record` over a hand-written `Extract` union. The package invented
  the pattern and applied it to one of its two judges.
- **`resolveCapabilityId`, `assertCapabilityParams`, and rule 3 of `check-ai-invariant-12.mjs:155-177`**
  pinning `DECIDED_CAPABILITIES` against the manifest. G3 generalises that rule rather than adding a
  guard.
- **The producers the reporting rail does not call**: `resolveKeyPrefix` (`redis_keyspace.ts:113-126`)
  throws rather than guessing and the purge sweep obeys it; the provider resolves the real off-site
  destination at `ai_provider.ts:878-889`; `readReplicationLag` degrades rather than lying at
  `ai_provider.ts:1141-1149`; `GeneratedControlDeps` already takes thunks (`generated_controls.ts:34-49`,
  consumed `:109-112`).
- **`'skipped'` is already a `PurgeStepStatus`** (`ai_compliance_service.ts:64`, rendered `:359-378`),
  in use for `no_principal` (`:245`), `purge_in_progress` (`:335`), `embeddings_not_configured`
  (`:383`) and `rowscope_unsupported` (`:393`). G5 needs no new vocabulary.
- **`AiBackofficePurgeSeam` is required**, and `check-ai-purge-covers-stores.mjs` already discovers
  migration stubs and Redis key families and demands a written decision per store. G5 keeps three of
  that guard's four halves untouched.
- **`guard.ai_auto_purge_failed`** (`ai_guard_registry.ts:396`) and **`guard.ai_residency_denied`**
  (`:380-393`), the second being the shape G4's guard copies down to the bounded metadata; the DLP
  action vocabulary `AI_DLP_ACTIONS` and `AiDlpAction` in `constants.ts`, public at `index.ts:27`,
  resolved by `resolveDlpAction` (`output_dlp.ts:155-157`), with the review's anchor correction that
  `define_config.ts:1306` is the `onMatch?:` field; `pg_advisory_xact_lock` at
  `vector_store_service.ts:265` and `:517` and `ai_audit_writer.ts:559`; and the `--actor` flag.

## 2. The gap

**The report asserts what it never looked up.** `ai_compliance_controls.ts:141` writes
`offsiteReplication: false` as a literal, a few lines of wiring from a provider that resolves the real
value, so `attest.ts:96` can only ever take the `action-needed` arm and every attestation already reads
"no confirmed copy" whatever the deployment does. **The panel moved this claim, and the correction sets
the order:** the emitted status is `info`, not `action-needed`, because `:148-149` softens it, so the
defect is a false evidence sentence plus an understated verdict rather than a false pass, at medium
severity. Two siblings share the shape: `ai_compliance_check.ts:45` reads `redis?.options?.keyPrefix`
and folds "no prefix" into "could not tell" while `resolveKeyPrefix` throws for the sweep, and
`posture.ts:28` derives `extractionBodyInspected` from `ai?.extract?.inspectBody === true`, the config
flag rather than the control's evidence. `01-diagnosis.md` family C calls that second one the variant
that converts an inert control into a false statement to a regulator.

**One requirement, two judges, already drifted.** `audit.chain`, `output.dlp` and `input.classifier`
each have a decider at `evaluate.ts:46-85` and a hand-written twin at `attest.ts:58-134`.
`evaluate.ts:67-69` compares the obligation's required detector list against the configured one;
`attest.ts:112-116` reports satisfied for **any** non-empty list, so an obligation requiring `['jwt']`
against a deployment configured with `['pan-luhn']` is refused by the gate and reported satisfied by
the report. Nothing catches it because the golden's fixture cannot express it:
`ai_generated_matrix_golden.spec.ts:148-159` configures `['pan-luhn','jwt']` against a requirement for
`['pan-luhn']` (fixture at `:41`), a strict superset, so that double is structurally incapable of
exhibiting params-blindness. **Panel correction:** the obvious per-defect fix, "add an arm for
`extraction.body.dlp` at `attest.ts:195`", is wrong as stated, because the verdict is `mode` dependent
and the report path has no params to read.

**A precondition expressed as a position in a sequence.** `#gateOpen` asks whether the step named
`epoch` failed and gates everything textually after it, at `ai_compliance_service.ts:195`, `:232`,
`:264` and `:291`. Two of the gated deletes are PostgreSQL deletes in the shared `backoffice` schema,
`backoffice.ai_extraction_feedback` and `backoffice.ai_action_ledger`, which do not depend on a Redis
cache-epoch rotation at all, against a class docblock at `:18-20` promising that "a failure in one
store never silently skips the others". **This is latent at `e861abd`, and why it is latent is the
whole ordering:** `bumpEpoch` (`gateway/idempotency.ts:1090-1104`) verifies the rotation by reading
back through the same cache the call just wrote, so the epoch step is structurally incapable of failing
on a real Redis outage and the gate is effectively always open.

**One lock, two policies, opposite fail postures.** `#run` returns early on `lock === 'held'`
(`:329-338`) with `ok: false` and a fabricated
`steps: [{step:'epoch', status:'skipped', code:'purge_in_progress'}]`, a summary row naming a step
nothing planned; release is by name, so a holder whose TTL lapsed deletes a successor's key (`:507`).
**The panel killed the obvious fix.** The finding reads as "make `autoPurge` take the lock too", but on
the lifecycle path a `'held'` result returns without purging, fires a false
`guard.ai_auto_purge_failed` and permanently abandons a non-retryable erasure; the reviewer then killed
the first design's replacement, an `onHeld` policy parameter, because a parameter is one word from the
same mistake. **Four shipped doubles cannot see any of this.** The lock double at
`behavior_ai_compliance_service.spec.ts:116-125` uses NX semantics, ignores `PX` entirely and deletes
unconditionally from a `Set`; `:237-249` asserts the step list deep-equals `[['epoch','failed']]`,
encoding the gate as the contract; `:311-317` asserts `steps[0].code === 'purge_in_progress'`;
`:319-327` asserts only `assert.isTrue(summary.ok)`; and
`security_ai_purge_completeness_real_stores.spec.ts` calls `purgeTenant` at `:311` on an all-healthy
path and never calls `autoPurge`.

## 3. The invariants

Numbering: **G followed by the analysis id, so G3 is D7-I3.** All seven of the analysis's invariants
are carried and none was dropped. This rail holds no critical, so G2, G4 and G6 compress the tail into
argued prose in the shape of `04-carrier.md` invariants C3 to C7.

### G1. A compliance-facing reader never authors a runtime fact, and only the module owning a lookup may mint an assertion about it

**Statement.** `offsiteReplication: DestinationReading` and `replicationLag: ReplicationReading` become
branded unions whose asserting members (`registered`, `none`, `measured`) are minted only by
`readAuditDestinations(registry)` and `readReplicationLag(replicator)`, while `{kind:'unlooked', detail}`
stays freely constructible. Both are required on `reportPosture`'s second argument (`posture.ts:36-52`)
and on `GeneratedControlDeps` (`generated_controls.ts:47`). `AiRedisProbe` (`redis_seam.ts:124-128`)
loses `options`, and `ai_compliance_check.ts:45` takes a `KeyPrefixReading` minted by
`readKeyPrefix(redis)` around the throw `resolveKeyPrefix` already performs.

**Altitude.** Three per-call-site patches, "inject the resolver at `controls.ts:141`", "add a third
branch at `check.ts:45`", "also check `detectors.length` at `posture.ts:28`", are one author error three
times. The proof is that the correct producer exists in all three cases (`ai_provider.ts:881-886`,
`redis_keyspace.ts:113-125`, `output_gate.ts:71`) and is simply not called.

**Mechanism.** A branded nominal type, a field required at construction, and a source scan, three of the
foundation's catalogue constructs. The brands live in a new `packages/ai/src/compliance/readings.ts`,
each minter beside its data, and `scripts/check-ai-posture-reading-minted.mjs` bans the brand symbols and
`as <Reading>` outside the three minting modules, with the anti-inert clause from
`check-ai-invariant-14.mjs:18-20`.

**Why the pattern becomes inexpressible.** `offsiteReplication: false` and `async () => false` both stop
compiling at `ai_compliance_controls.ts:59` and `:141`, with no third spelling of the assertion outside
the mint; omitting the lag stops compiling because the field is required; `redis?.options?.keyPrefix`
becomes TS2339 because the probe no longer declares `options`. **A third clause is an honest weak
mechanism, in those words:** deriving `extractionBodyInspected` from the exported `outputDlpEngaged(dlp)`
that `output_gate.ts:71` already computes forces nothing, since a brand forces a value's shape and never
its derivation. It buys one owner for the predicate, a scan banning `inspectBody` reads outside
`define_config.ts`, `output_gate.ts` and `ai_extract_controller.ts` (4 hits today, control `outputDlp`
returns 23), and a behavioural oracle replacing the parity spec the reviewer showed was inert.

**Fail posture.** Fail-closed on the claim. `unlooked` renders as "this control did not look up whether a
destination is registered", a true and visibly deficient sentence in an auditor-facing document, never as
satisfied and never as an absence; `unresolvable` is a `warn` issue, never `[]`.

**Mutant.** Write `{kind:'none'}` inline into `aiAuditReplicationControl`: the scan reddens and typecheck
fails on the missing brand, and a new `behavior_ai_audit_replication_control.spec.ts` pins the honest
sentence, no spec importing that control today (0 hits, control `aiRightToErasureControl` returns 3).
Restore `typeof keyPrefix === 'string'` and it does not compile; with the seam reverted, a new
`behavior_ai_compliance_check.spec.ts` is this check's first spec of any kind. **Null mutant:** rename
`attestation` to `verdict`, reflow the union, add `// never write offsiteReplication: false here`; the
scan matches the brand and the cast and never the words.

**Guard, and breaking.** The scan plus those specs; the reworded comment at
`ai_compliance_controls.ts:41-44` is pinned by `check-docs-code.mjs`, a CI step (`ci.yml:69`) that is
**not** in `npm run check` (`check.mjs:3-5`), so a contributor's local gate is green on a stale sentence.
Breaking on two package-internal signatures and on `GeneratedControlDeps`, but in-package, since
`ReportPosture` is neither re-exported from `index.ts` nor on the `exports` map
(`packages/ai/package.json:19-26`). A plain boolean keeps `false` writable forever, which is the defect.

### G2. A fact with more than two states is spelled with more than two members

Five of the sixteen locations are a boolean or a `null` answering a question whose domain has three or
more members, and every collapse resolves toward the flattering answer: `observe` reads as inspecting, a
failed lag read as no sink wired, an empty chain as a fully receipted one, a failed `userInfo()` as no
operator, a successful erasure with an unwritten audit row as a failed erasure. One vocabulary decision
replaces four "add an else branch" patches. `DeployPosture.outputDlpDetectors` becomes
`{ detectors: readonly string[]; action: AiDlpAction | 'off' }`; `ReplicationReading` carries four
members, `not-configured`, `unlooked`, `nothing-committed` and `measured`, because an empty chain and a
caught-up chain are different claims; the operator identity becomes
`ActorAttribution = {kind:'explicit',id} | {kind:'os-user',id} | {kind:'unavailable',code}`, replacing
`safeOsUser()` at `tenant_ai_purge.ts:183-189`; and erasure-failed and audit-write-failed split onto two
constants, `AI_PURGE_AUDIT_UNWRITTEN_METRIC` joining `ai_compliance_service.ts:36-40` and taking the
emission at `:466`.

The attestation's sentences are keyed `Record<(typeof AI_DLP_ACTIONS)[number] | 'off', DlpEvidence>`, on
the closed `as const` array and never on the published open union, so the change is a widening of
`types.ts:132-152` plus an `action` param on the `output.dlp` descriptor (`capabilities.ts:330-341`),
manifest v3. Every one of these unions is consumed by a `switch` with **no `default:` arm**, checked,
because a `default` absorbs a new member instead of failing and `model_router.ts:772` is the in-repo
proof. The forcing is real where the types are: `attest.ts:78-95` branches on
`posture.replicationLag === 0` and on `typeof === 'number'`, and neither comparison compiles against a
four-member union; `:112` stops compiling once `outputDlpDetectors` is an object; an empty
`catch { return null }` in the actor path has no return type to land on. **The counter split is the
honest limit and is not type-enforced**, resting on guard-registry discipline alone. Fail-closed on the
claim and fail-open on the operation: the `lag === null` softening at `ai_compliance_controls.ts:149` is
kept for `not-configured` alone, which is what it was written for, and `ActorAttribution.unavailable`
warns, emits `guard.ai_purge_unattributed` and proceeds, with `acknowledgeUnattributedPurge` and a
doctor line per foundation rule 7.

Four mutants: collapse `unlooked` into `not-configured`; return `{kind:'measured', lag:0}` for an empty
`positions` array; attest `onMatch: 'observe'` against an obligation requiring `action: 'block'`, which
`security_output_dlp_action_is_attested.spec.ts` must refuse, no compliance-facing spec reading `onMatch`
today; and re-emit `AI_PURGE_FAILURES_METRIC` from the audit catch, where
`behavior_ai_compliance_service.spec.ts:319-327` asserts only `assert.isTrue(summary.ok)` and stays
green, so it is an inert guard here and is extended rather than replaced. The null mutant renames
`attest.ts`'s local `reading` to `lagReading` and adds a comment containing `replicationLag === 0`;
nothing may react. **Breaking** on two posture fields and on the manifest version, and what that buys is
an obligation able to demand enforcement rather than merely inspection, which no additive form expresses.

### G3. One requirement, one judge, and for a capability that refuses traffic the decidability field has one legal value

**Statement.** `CapabilityDescriptor` (`capabilities.ts:83-111`) gains a required
`decidedBy: 'library' | 'host'` and becomes a discriminated union on `kind`, whose `'enforce'` arm types
`decidedBy` as the literal `'library'` and whose `{kind:'attest', decidedBy:'host'}` arm requires a
`hostResponsibility: string`. One table, `CAPABILITY_DECIDERS: Record<DecidedCapabilityId, Decider>`,
takes `(params, posture, facts: EgressFacts | null)` and returns
`{kind:'holds'} | {kind:'refused',reason} | {kind:'undecidable'}` with evidence. `evaluateEgress` calls
it with real facts and keeps its `kind !== 'enforce'` filter (`evaluate.ts:139`);
`attestCapability(id: CapabilityId, params, posture)` calls the same table with `facts: null`, and a
decider needing facts returns `undecidable` as a written arm. `evaluateEgress` resolves the deprecation
alias before dispatch, becoming the fourth and last consumer of `resolveCapabilityId`.
`ATTESTED_CAPABILITIES` and `PROBE` are deleted.

**Altitude.** Three locations, but the count that matters is three capabilities with two implementations
each. The per-defect fixes are "add an arm for `extraction.body.dlp`", which the panel proved wrong as
stated, "call `resolveCapabilityId` at `evaluate.ts:127`", and "find a consumer for
`ATTESTED_CAPABILITIES`". One shared judge answers all three and deletes three duplicates.

**Mechanism.** A field required at construction, a `Record<(typeof CLOSED_ARRAY)[number], V>`, and a
source scan. `decidedBy` being required makes all 23 descriptors a compile error until edited.
`DecidedCapabilityId` is two hand-written `Extract<CapabilityId, ...>` unions in the shape
`EnforceCapabilityId` already ships in at `capabilities.ts:433-442`. The table lives in a new
`packages/ai/src/compliance/deciders.ts`, which becomes the `boundAt` of every `decidedBy: 'library'`
descriptor, so rules 1 and 2 of `check-ai-invariant-12.mjs` regain signal and `attest.ts` stops being
named by sixteen descriptors it does not decide. Rule 3 generalises to set equality in both directions
between the parsed table keys and the manifest ids carrying `decidedBy: 'library'`, by the regex
technique the guard already uses at `:75-97`. Both halves are source scans over data literals, because
`npm run check` runs guards as plain node (`check.mjs:85`).

**Why the pattern becomes inexpressible.** `extraction.body.dlp` is `kind: 'enforce'`, so
`decidedBy: 'host'` is a type error: the reviewer's one-line bypass has no spelling, because there is no
declared complement to append to and the field that would absorb it is constrained by the `kind` the
descriptor carries. Adding an id to `DecidedCapabilityId` without a decider is a compile error.
`default: return undefined` at `attest.ts:195` ceases to exist because there is no switch left. And
`generated_controls.ts:115`'s `resolved?.id ?? requirement.capability` stops compiling once the parameter
is `CapabilityId`, forcing a branch that renders an `action-needed` control naming the unknown capability
instead of an `info` reading like a considered verdict. **Honest limit:** an `attest`-kind capability the
library could decide can still be filed `decidedBy: 'host'`, at the price of a `hostResponsibility`
sentence naming whose job it is, a reviewable false statement rather than a silent list append; section 7
carries it as known-uncaught rather than claiming it shut.

**Fail posture.** Fail-closed at the gate, unchanged, since an unreadable param refuses per
`evaluate.ts:20-24`; fail-honest at the report, where `undecidable` renders as `info` with the
descriptor's `hostResponsibility`, preserving `attest.ts:13-18`'s contract; newly fail-loud for an
unresolvable cited id.

**Mutant.** Delete the `telemetry.content_free`, `erasure.tenant`, `erasure.source` or
`provenance.sources` entry, four arms the panel confirmed nothing pins today, and typecheck fails on the
`Record`; set that id's `decidedBy` to `'host'` in the same diff, the reviewer's escape as a mutant, and
`ai_capability_decidability_is_declared.spec.ts` reddens on the two-direction set equality, while for any
`enforce` id the edit does not compile. Do not write the `training.optout` mutant;
`behavior_ai_compliance_controls.spec.ts:26-36` already catches it. Configure `detectors: ['pan-luhn']`
against an obligation requiring `['jwt']` and the generated control must read `action-needed`, which
amends the golden's fixture at `ai_generated_matrix_golden.spec.ts:41` and its case at `:148-159` in the
same change. **Null mutant:** reorder `CAPABILITY_DECIDERS`, rename the `Decider` parameter `posture` to
`deploy`, add a comment containing `HOST_EVIDENCED`; rule 3 must stay silent.

**Guard, and breaking.** The generalised rule 3 plus
`tests/@architecture/boundaries/ai_invariant_12_capability_binding.spec.ts` extended to import the one
table; `ai_capability_negotiation.spec.ts:180` stays green and unchanged. Breaking on
`attestCapability`'s signature with six in-package consumers, on `CapabilityDescriptor`, and on the
manifest version. Today the report physically cannot see `requirement.params`, so no additive change
makes a params-directed capability decidable.

### G4. An advisory obligation is evaluated, and what it would have refused reaches an operator

`evaluateEgress` runs every decider for every in-force obligation regardless of severity, and
`ComplianceDecision` gains `wouldRefuseBy: readonly ComplianceRefusal[]`, populated for advisory
obligations and empty for mandatory ones, with `allowed` still computed from `refusedBy` alone so the
enforcement outcome is byte-identical to today. A new `rehearsePolicy(decision, tenant)` beside
`judgePolicy` in `residency_gate.ts:230-245` emits `guard.ai_advisory_would_refuse` and a counter of the
same name, one per would-be refusal, carrying `{ obligation, capability, reason }` in bounded metadata
exactly as `guard.ai_residency_denied` does per refused request. It cannot precede G3, because advisory
rehearsal produces nothing today not from the `continue` at `evaluate.ts:125` but because the only way to
run a decider is to be on the refusal path.

**This is an honest weak mechanism, in those words:** nothing type-level makes "skip the deciders"
unwritable and a future author can re-add a `continue`. It buys a production consumer on day one, exactly
what the reviewer found the field lacked, a registry-declared guard pinned by `no_silent_ai_guard.spec.ts`
and the emission matrix, and a counter an operator can alert on, which is the harm the finding names.
Fail-open by construction and by design, because an advisory obligation must never refuse, so the
relaxation is the definition of the severity rather than a default somebody chose. The mutant restores
`if (obligation.severity === 'advisory') continue`, and
`behavior_advisory_rehearsal_records_what_would_refuse.spec.ts` drives an in-force advisory obligation
requiring `egress.model.pinned: { models: ['model-a'] }` against facts naming `model-b`, asserting
`allowed === true`, `refusedBy` empty and `wouldRefuseBy[0].reason === 'model_not_permitted'`; the nearest
existing spec, `ai_generated_matrix_golden.spec.ts:174-184`, asserts only
`assert.equal(advisory.status, 'info')`, equally true when nothing was evaluated, so it stays green and is
an inert guard here. The null mutant renames the loop variable `obligation` to `rule` and adds a comment
containing the word `continue`; neither spec nor the emission matrix may react. Guarded by those two specs
plus a line in `tests/@architecture/docs/ai_compliance_capabilities_documented.spec.ts` pinning that the
advisory section of `docs/guides/satellites/ai-compliance.md` names the counter; that page's example uses
`effectiveFrom: '2027-01-01'`, which the in-force check at `evaluate.ts:121` skips one line earlier, so it
does not exercise the feature it documents and changes in the same commit. **Additive:** one field on a
returned interface plus one registry entry.

### G5. A purge is a total run over a declared store table, and a store not attempted is a recorded `skipped`, never an absence

**Statement.** `AI_PURGE_STORES: Record<PurgeStepName, PurgeStoreDescriptor>` declares per store its
`residency` (`'redis' | 'backoffice' | 'tenant-schema'`), the steps it `requires` (a
`readonly PurgeStepName[]`, the epoch rotation for Redis-resident stores and empty for everything else)
and the scopes it applies to. The runner is a `for` over the applicable descriptors emitting exactly one
`PurgeStep` each, so `steps.length` equals the plan's length **by construction** rather than by an
assertion that could throw. A precondition failure produces
`{status:'skipped', code:'precondition_failed'}` rows rather than silence, and
`guard.ai_auto_purge_failed`'s payload names failed and skipped separately (`:471-484`). `#gateOpen` is
deleted, and `steps` is hoisted above `autoPurge`'s `try` so the outer catch reports what actually ran.

**Altitude.** This is the rail's own root and it is not "add a check". The precondition is a position in a
sequence, so the set of stores it protects and the set it blocks are unrelated by construction. Declaring
the dependency turns the wrong coupling from an accident of line order in four methods into a data edit
somebody must justify, beside the sentence explaining why a backoffice row outlives the tenant.

**Mechanism.** A `Record<(typeof CLOSED_ARRAY)[number], V>` keyed on `PurgeStepName`
(`ai_compliance_service.ts:57-64`), so a new step without a descriptor is a compile error, the same device
`DECIDERS` uses at `evaluate.ts:45`; a total function replacing the four hand-written sequences at
`:193-205`, `:230-251`, `:262-268` and `:288-298` and their four gates at `:195`, `:232`, `:264`, `:291`;
and a source scan. `check-ai-purge-covers-stores.mjs` keeps its stub discovery, Redis-family discovery and
written-decision requirement untouched and replaces only the `purged`-claim test at `:248-265`: instead of
grepping method bodies for a quoted step name it parses the `AI_PURGE_STORES` literal by regex, the
technique `parseDeciders` uses at `check-ai-invariant-12.mjs:90-97`, and checks that every
`{kind:'purged'}` table names a descriptor whose `requires` chain terminates from an empty state on both
the operator and the lifecycle plan. The typed reachability proof lives in
`tests/@architecture/boundaries/ai_purge_plan_is_total.spec.ts`, which runs under tsx and can import the
module a plain-node guard cannot.

**Why the pattern becomes inexpressible.** "Skip the backoffice deletes when Redis fails" then requires
writing `requires: ['epoch']` on the `feedback` descriptor, a visible edit in a reviewed table, and a
store producing no step at all is unreachable because the runner iterates the plan, with no
shorter-summary path to swallow. **Honest limit:** the `requires` value is a human judgement and nothing
proves `memory` genuinely needs the epoch. The mechanism guarantees the judgement is written once and
enforced everywhere.

**Fail posture.** Fail-open on erasure, fail-loud on the record. A store whose precondition failed is
still not attempted, preserving the Redis judgement deliberately, but a store with no precondition is
always attempted, and every non-attempt is on the summary, in the audit metadata and in the guard payload.
`'unknown'` leaves the guard payload's reachable values.

**Mutant.** Plant `requires: ['epoch']` on the `feedback` and `action_ledger` descriptors.
`tests/@guarantees/security/unit/security_backoffice_erasure_survives_a_redis_outage.spec.ts` sets
`idempotency.fail = true` and asserts `feedback.calls` and `actionLedger.calls` are both `['tenant-c']`,
with the summary reading `epoch: failed`, `memory: skipped(precondition_failed)`,
`companion: skipped(precondition_failed)`, `feedback: ok`, `action_ledger: ok`. **A spec must go red as
part of this fix rather than merely being added:** `behavior_ai_compliance_service.spec.ts:237-249`
asserts the step list deep-equals `[['epoch','failed']]` and encodes the defect as the contract. **Null
mutant:** reorder the `AI_PURGE_STORES` entries, rename the runner's local `descriptor` to `store`, add a
comment containing `#gateOpen`; the rebuilt guard parses `requires:` arrays, not order or prose.

**Guard, and additive.** The rebuilt reachability rule, `ai_purge_plan_is_total.spec.ts`, and the
guard-payload recipe in `security_ai_guard_emission_matrix.spec.ts`. Additive at the published surface,
since `PurgeSummary` gains rows it should always have had and `PurgeStepStatus` already contains
`'skipped'`; one in-repo spec asserting an exact step list changes. **One residue this invariant absorbs
from G6:** even with `includeDeleted: true` a destroyed tenant's schema is gone, so the embeddings step at
`:202-204` throws and records `failed`, because only `rowscope_unsupported` maps to `skipped` (`:393`).
The `residency: 'tenant-schema'` descriptor must map a dropped schema to `skipped` with a code, or the
documented remedy stays a red run.

### G6. The erasure command parses its inputs once into a minted intent

`parsePurgeIntent(flags, attribution)` becomes the sole constructor of a `PurgeIntent`, a
`unique symbol`-branded discriminated union over `tenant`, `user` and `source` carrying a required
`actor: ActorAttribution` from G2 and returning `{ok:true, intent} | {ok:false, reason}`, so an
empty-but-present `--principal` or `--source` is a refusal and never a fall-through to `'tenant'`.
`purgeTenant`, `purgeUser` and `purgeSource` collapse into one `purge(tenant, intent, opts)`. Tenant
resolution goes through `resolveErasureTarget(id)`, which passes `includeDeleted: true` and returns
`{kind:'live'} | {kind:'soft-deleted'} | {kind:'absent'}`; the command proceeds on both found members and
reports which, because the population it serves is by construction soft-deleted. `#preview` takes the same
intent, so the dry run cannot report a different scope from the real run.

Three locations, one rule, and the file already applies that rule to one of its four inputs
(`if (!this.tenant)` at `tenant_ai_purge.ts:80`), which is the clearest evidence that the right altitude
is every input rather than this input. The catalogue constructs are a branded type, a sole constructor
plus a source scan, and renaming the symbol: collapsing the three service methods makes every existing
call site fail to resolve, verified to be exactly three, all at `tenant_ai_purge.ts:132,134,136`, and the
load-bearing `this.principal!` and `this.source!` assertions become unnecessary.
`scripts/check-ai-purge-intent-minted.mjs` bans `as PurgeIntent` and the brand outside
`packages/ai/src/commands/purge_intent.ts`, bans `findById` and `findByIdOrFail` inside
`tenant_ai_purge.ts`, and carries the anti-inert clause. Reinstating the ternary at `:101`, the reviewer's
likeliest regression, then produces a plain string with nothing to pass it to, which is the wiring pin the
first design lacked. **Honest weak mechanism for `includeDeleted`, in those words:** core's
`findByIdOrFail(id, includeDeleted?)` leaves the argument optional and belongs to core
(`packages/core/src/types/contracts.ts:105`), so nothing types the call site into passing `true`; the
clause buys one home for the resolution, a three-member return consumed by a `switch` with no `default`,
and a scan making a bare `findByIdOrFail` here a red build. `includeDeleted` appears zero times in
`packages/ai/{src,providers}` today and once after.

Fail-closed on scope, fail-open on attribution per G2, fail-open on a soft-deleted target. The mutants
restore the ternary at `:101`, which does not compile, and `repo.findByIdOrFail(this.tenant)` at `:94`,
which reddens the scan; with the brand reverted, `security_purge_scope_never_widens.spec.ts` drives
`parsePurgeIntent` with `principal: ''` and asserts a refusal naming `--principal`. The null mutant renames
the local `flags` to `input` and adds a comment containing `this.principal ? 'user'`; the scan matches
member access and casts, not comment text, using `check-ai-invariant-14.mjs`'s comment stripper. The stale
runbook prose at `docs/guides/satellites/ai-runbook.md:690-700` ("four rows in order: `epoch`, `memory`,
`companion`, `embeddings`") predates the two backoffice steps and is prose functioning as a control; under
G5 that list is generated from `AI_PURGE_STORES` and pinned by the architectural spec, so it cannot drift
again. **Breaking** on three package-internal methods with three in-package call sites, additive at the
published surface, and the only observable change is that two previously accepted invocations now exit 1
with a message.

### G7. Erasure and once-per-erasure emission are two mechanisms with opposite fail postures, and nothing on the path to a delete consults a lease

**Statement.** `AiPurgeLeaseSeam.acquire(tenantId)` returns
`{kind:'acquired', lease} | {kind:'held'} | {kind:'unavailable', code}`, consulted at exactly one place:
whether to write the `ai.purge` audit row and increment `AI_PURGE_TOTAL_METRIC`. No code between either
entry point and any delete reads it. `#run`'s `lock === 'held'` early return (`:329-338`) is deleted, and
with it the fabricated `purge_in_progress` step. The lease carries a per-acquisition token and is released
only by `lease.release()`, a compare-and-delete against that token; `#releaseLock(tenantId)`, release by
name, ceases to exist. The lease renews on an interval while the purge runs, and `PurgeSummary` gains
`emission: 'recorded' | 'deduped'`.

**Altitude.** Two locations that look opposite and are one decision. The root nobody had named is a single
boolean lock carrying two policies whose correct fail postures are opposite, since erasure must be
fail-open and emission fail-closed. Separating them makes the class docblock at `:22-23` true on both paths
for the first time, and it is why the obvious patch to either location makes the other worse.

**Mechanism: a seam, a named constant, and removing the call, not a policy parameter.** `AiPurgeLeaseSeam`
and `AiPurgeLease` live in `services/redis_seam.ts` beside `AiRedisLock` (`:117-122`), which gains `eval`
for the compare-and-delete; the implementation and renew timer replace `#acquireLock` and `#releaseLock` at
`:486-511`. `PURGE_LOCK_TTL_MS` (`:43`) is joined by `AI_PURGE_LEASE_RENEW_INTERVAL_MS` and both move to
`constants.ts` as `DEFAULT_*` and `MAX_*` pairs asserted through `assertBoundedInteger` in
`validate_config.ts`, per foundation rule 3; the current constant is a fixed ten minutes over a batched
erasure `vector_store_service.ts:89` calls "resumable and uncapped overall", an assumption dressed as a
bound.

**Why the pattern becomes inexpressible.** `redis.del(lockKey)` by a non-holder is unreachable, because no
function takes a tenant id and deletes the key: release is a method on a handle closing over its own token.
And `autoPurge` calling something that can answer "you may not erase" is not expressible because no such
call exists anywhere between an entry point and a delete. The reviewer is right that a `'proceed'` policy
parameter is one word from the refusal the panel proved wrong, so the answer is to delete the policy rather
than to name it. **Two honest limits:** two concurrent sweeps can still run, the deliberate choice, and the
renew timer reduces lapse without eliminating it under a stalled process. What it eliminates is a holder
deleting a successor's lease.

**Fail posture.** Erasure fail-open, so a lease that cannot be acquired never blocks a delete on either
path; emission fail-closed, so no lease means no duplicate audit row and no duplicate counter. Both are
properties of where the lease is read rather than of which method the caller entered through.

**Mutant.** Replace `lease.release()` with an unconditional `del(key)`.
`security_purge_lease_is_owner_scoped.spec.ts` uses a fake Redis honouring `PX` on a virtual clock: A
acquires, the clock advances past the TTL, B acquires, A releases, and B's key must still be present. The
shipped double at `behavior_ai_compliance_service.spec.ts:116-125` ignores `PX` and deletes unconditionally
from a `Set`, structurally incapable of exhibiting either defect, which is why the lock spec at `:311-317`
is green. Reintroduce a lease read on the erasure path in `autoPurge` and a spec must assert
`feedback.calls` is still `['tenant-c']`, no `guard.ai_auto_purge_failed` fired, and
`summary.emission === 'deduped'`. **A spec must go red as part of this fix:** `:311-317` asserts
`summary.steps[0].code === 'purge_in_progress'` and encodes the deleted branch as the contract. **Null
mutant:** rename the lease handle local from `lease` to `held`, reflow the renew timer, add a comment
containing `redis.del`; neither spec may react and no scan is involved.

**Guard, and breaking.** The two mutant specs plus the existing Redis-family decision for `ai:purge:lock`
in `check-ai-purge-covers-stores.mjs` (`{kind:'survives'}`), whose written reason, that erasing it mid-run
is how a second purge would start on top of the first, becomes true rather than aspirational. Additive at
the published surface; breaking on the internal `AiComplianceDeps.getRedis` shape, which gains `eval`, one
line in `providers/ai_provider.ts`, and on the held-lock behaviour of `#run`.

## 4. What the adversarial review changed

Four of this rail's seven mechanisms were rebuilt because they claimed an inexpressibility they did not
have. The diagnosis survived intact: the reviewer re-derived every structural claim it makes about the tree
and found no fabricated anchor.

**A resolver type is not a mechanism when the repo's own idiom satisfies it.** The first draft typed
`offsiteReplication` as `() => Promise<boolean>` and called that a forcing function. `async () => false`
typechecks against it, and it is this repo's house idiom: eight occurrences in one golden spec
(`ai_generated_matrix_golden.spec.ts:89,110,128,151,164,177,189,205`) plus a ninth at `:228`. The resolver
type was withdrawn entirely for the branded reading, where the asserting members have a sole constructor
and the honest `unlooked` member stays free to write. **Degrading truthfully is the cheap move and forging
an absence does not compile.**

**A declared complement is a hole with a name.** G3's first form filed each capability into one of three
declared sets and asserted set equality against the declared `HOST_EVIDENCED` complement. The reviewer
showed `HOST_EVIDENCED` was an absorbing member: appending an id satisfies the rule in both directions,
compiles, and reports `info` forever, reproducing the original defect under the new guard in one line.
There is no complement now and no second filing decision at all, and `extraction.body.dlp` is decided by
the report because it is `enforce`, not because somebody filed it correctly.

**A policy parameter is a naming convention presented as a type.** G7's first form gave the lease an
`onHeld` policy so the operator path could refuse while the lifecycle path proceeded. The reviewer pointed
out that a parameter is one word from the mistake the panel had already refuted, and that the invariant's
own second mutant wrote the code it called unwritable. The answer was not a better parameter: the lease
left the erasure control flow entirely, so "you may not erase" has no spelling on either path and no policy
word remains to edit.

**And one rebuttal moved a fix-order row rather than a mechanism.** The review's strongest objection was
cross-domain, that G1 defers the honesty of `extractionBodyInspected` to D2-I1, a size-measurement
invariant that never routes `toolCall` through an inspector, so the honest value would be `false` forever.
The prerequisite half is accepted and the row is rewritten. The permanence half is refuted by what the
sibling rail landed on: `06-extraction.md`'s D3-I1 has `composeOutputGate` and `FragmentPipeline.validate`
take a measured fragment, so the DLP window reads the payload rather than `data`
(`D3-extraction-final.md:64`, and its coverage row for `ai_extract_controller.ts:1144` at `:191`). The
reviewer read the wrong sibling's final, and the only config whose report then flips is `detectors: []`,
the correction rather than a mass 403. A related rebuttal reshaped G1: the reviewer asked the brand to
accommodate literal `ReportPosture` constructions in two named specs, and both build a **`DeployPosture`**
(`behavior_extraction_dlp_posture_capability.spec.ts:27-37`,
`security_ai_policy_cannot_widen_residency.spec.ts:14,47`), while the only literal `ReportPosture`
tree-wide is `attest.ts:205`, which G3 deletes. The brand ships with zero spec accommodation, and the cost
the review did not name is why the extraction clause is not branded: branding a `DeployPosture` field would
break those two factories.

**And a table nobody edited can still contradict a document that was corrected.** The bundle-wide read
found this rail's section 5 carrying the corrected trigger while `FIXORDER.md`'s D7 cross-rail row still
named the withdrawn one, with nothing in this document telling a reader which of the two to believe. The
preamble below now names the generated table and says why it still reads the old way. `FIXORDER.md` stays
unedited, because a generated table repaired by hand stops being evidence of what generated it.

## 5. Fix order

Six constraints, generated into `FIXORDER.md`, two of them crossing rails. The first is the fifth of the
five orderings in `19-execution.md` section 1, and the only one in the bundle that cannot be undone after
the fact.

**The trigger's name was corrected by the cross-rail reconciliation and this document carries the corrected
name.** The analysis orders this rail before "the L2-authoritative `bumpEpoch` read-back", but
`15-async-idempotency.md`'s D9-I1 **deletes** that read-back rather than repairing it, because the wired
cache exposes no L1-bypassing read and a verification answered by the L1 the same call populated cannot be
made honest. The constraint's substance is unchanged and holds for the reason it always held: the
compliance gate is safe today only because the epoch step cannot fail, and the repair is what makes it able
to fail. `19-execution.md` section 3 records the correction. `FIXORDER.md` is generated from the analyses,
which the reconciliation did not re-run, so its D7 cross-rail row still names the L2-authoritative
`bumpEpoch` read-back as the trigger; that row must not be hand-edited, and this document is where the
corrected trigger lives.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **G5 and G6, landed together as wave 5** | **Wave 6, the idempotency-store repair: D9-I1's durable seam and the deletion of the `bumpEpoch` read-back (`gateway/idempotency.ts:1090-1104`)** | Today `bumpEpoch` verifies the purge by reading back through the cache the same call just wrote, so the epoch step cannot fail on a real Redis outage and `#gateOpen` is effectively always open. Repairing the store arms the gate for the first time, and from that moment any Redis blip during `TenantDeleted` abandons `backoffice.ai_extraction_feedback` and `backoffice.ai_action_ledger`, while a destroyed schema removes the only remedy. It is the one case in the bundle where landing the correct fix first converts a silent compliance lie into permanent retention in a shared schema. **Wave 5 exists solely to make wave 6 safe and must not be merged into it.** |
| **`06-extraction.md`'s D3-I1** | G1's `extractionBodyInspected` derivation | Corrected prerequisite. Until D3-I1 lands the extraction answer travels on `fragment.toolCall` (`ai_extract_controller.ts:899`) while the gate inspects `bounded.data` (`output_gate.ts:107`), so a truthful `extractionBodyInspected` is `false` for every config, and shipping G1 alone replaces one over-claim with a narrower one and pins it in a new spec. |
| G1's minted `DestinationReading` | G2's `ReplicationReading` members, and any argument about the `lag === null` downgrade | While `offsiteReplication` is a literal `false` at `ai_compliance_controls.ts:141`, `attest.ts:96` can only take the `action-needed` arm, so every attestation already reads "no confirmed copy" and the downgrade at `:149` argues about a verdict decided eight lines earlier. Tuning it first produces a rule that reads correct and changes nothing. |
| G3's decider table | G4's advisory would-refuse channel | Running a decider without refusing is not expressible until the deciders are pure functions returning a verdict rather than a refusal reason consumed on the refusal path. Moving the `continue` at `evaluate.ts:125` first gives an advisory obligation the mandatory obligation's refusals, the one thing the severity forbids. |
| G3's `decidedBy` field and the decider table, in the same commit as the guard | The generalised `check-ai-invariant-12` rule 3 as a later commit | The guard fails on day one otherwise: every descriptor must carry `decidedBy` before a set-equality rule over it can pass, and today sixteen `attest` descriptors name `boundAt: 'src/compliance/attest.ts'` while nine have no arm. |
| Nothing, explicitly | "Make `autoPurge` take the purge lock", and any `onHeld`-style policy parameter | The panel refuted the first: `#run`'s held-lock branch (`:330-338`) returns `ok: false` without purging, which on the lifecycle path fires a false `guard.ai_auto_purge_failed` and permanently abandons a non-retryable erasure. The reviewer refuted the second. G7 removes the lease from the erasure path instead; do not schedule either shape at any position. |

## 6. Acceptance

The red-first spec is the wave's headline and states the gap directly:
`tests/@guarantees/security/unit/security_backoffice_erasure_survives_a_redis_outage.spec.ts` sets
`idempotency.fail = true` and asserts `feedback.calls` and `actionLedger.calls` are both `['tenant-c']`. It
fails today, for exactly the reason this rail exists.

Green means all of the following. `behavior_ai_compliance_service.spec.ts:237-249` and `:311-317` go red
for the right reason and are amended in the same PR, each rewrite announced in the PR description per
`19-execution.md` section 5, while `:319-327` is extended rather than replaced because it asserts only
`assert.isTrue(summary.ok)`. `check-ai-posture-reading-minted.mjs`, `check-ai-purge-intent-minted.mjs` and
the rebuilt `check-ai-purge-covers-stores.mjs` reachability rule are in `npm run check`, each with its
positive mutant red and its null mutant silent. `offsiteReplication: false` and `async () => false` both
fail to compile at `ai_compliance_controls.ts:141`, and `redis?.options?.keyPrefix` is TS2339 at
`ai_compliance_check.ts:45`. Set equality holds in both directions between `CAPABILITY_DECIDERS`'s keys and
the manifest ids carrying `decidedBy: 'library'`, with `ATTESTED_CAPABILITIES` and `PROBE` deleted. The
golden's fixture at `ai_generated_matrix_golden.spec.ts:41` stops being a strict superset of the
requirement, so params-blindness is exhibitable at all. `guard.ai_advisory_would_refuse` and
`guard.ai_purge_unattributed` complete the five-step guard act, mutant included. Two specs exist where none
existed, since `aiAuditReplicationControl` and the AI compliance doctor check each have zero. Sixteen
locations close here; the extraction prerequisite closes in `06-extraction.md` and the idempotency half in
`15-async-idempotency.md`.

## 7. Honesty bound

The library does not decide whether any processing activity is lawful, per `00-foundation.md` section 5.
This rail stops the package asserting things it never checked, and stops a Redis outage abandoning a
PostgreSQL delete. It does not make an operator compliant with any named regulation and stands pending
legal advice.

**The brands force shape and never behaviour.** `readAuditDestinations`, `readReplicationLag` and
`readKeyPrefix` computing the wrong reading is caught by one spec each and by nothing structural, stated
inside G1 rather than parked here as an excuse. **`extractionBodyInspected` is the weakest clause on the
rail**, an honest weak mechanism in G1's own words, whose behavioural oracle only exists once D3-I1 lands.
**The `requires` value is a human judgement**: nothing proves `memory` needs the epoch, only that the
judgement is written once and enforced everywhere. **Two concurrent purge sweeps remain possible,
deliberately**, because every delete is idempotent and abandoning a non-retryable lifecycle erasure is
strictly worse than redundant SCAN and DEL load; the named cost is that two concurrent operator purges both
do the work instead of one printing "already running". **An `attest`-kind capability the library could
decide can still be filed `decidedBy: 'host'`**, at the price of a reviewable false sentence rather than a
silent list append, carried as known-uncaught with a ticket.

**The cache tiering claim under the first ordering was not verified**, by the analysis or by the reviewer.
`bumpEpoch` does `set` then `get` through `this.#store` with a fail-closed comparison, and whether that
`get` is answered from L1 with L2 down is a property of an adapter nobody opened. The order is safe either
way, because landing G5 and G6 first costs nothing if the property turns out false. **The discriminated
`CapabilityDescriptor` is the type change least certain to land cleanly**: `AI_CAPABILITY_MANIFEST` is
`readonly CapabilityDescriptor[]` and is not `as const` (`capabilities.ts:131`), and `EnforceCapabilityId`
is hand-written rather than derived from the data (`:433-442`), so the union between manifest data and
decider code is closed by a source scan and not by the compiler. Whether ace forwards `--principal ""` as
an empty string is unresolved, and G6 is stated so that it holds either way. A docs page that exists but is
false is caught by nothing here, since `check-docs-code.mjs` and `test:integrity` check that documentation
exists rather than that it is true, and the former is a CI step (`ci.yml:69`) outside `npm run check`.

Severities are the panel's corrected ones, never the filed ones: five of the seven high filings on this
rail were moved down by at least one lens, and two locations are guard gaps and observability defects with
no wrong runtime output at all. Size the work on that.

**Every claim in this document that a guard goes red or that a spec stays green was read from spec source
during the design pass. None of it was verified by planting the mutant and watching what happened.** That
limit binds the whole bundle, and converting these readings into observations is work item one of
`18-verification.md`. Until then, the mechanism half of this rail is a set of hypotheses with file and line
numbers attached.

## 8. Open decisions owned by the user

1. **Warn and proceed on an unattributed purge, or demand `--actor`?** The analysis's open decision 2.
   Recommended: warn, emit `guard.ai_purge_unattributed` and proceed, with `acknowledgeUnattributedPurge`
   and a doctor line, because refusing a lawful Article 17 erasure over a missing OS username is worse.
2. **Does the `action` param on the `output.dlp` descriptor land, taking the manifest to v3?** Decision 4.
   Recommended yes: without it a profile cannot demand blocking rather than observing, and an additive fix
   improves the evidence sentence while leaving the gate as generous as it is today.
3. **A Redis lease with an owner token, or a PostgreSQL session advisory lock?** Decision 5. Recommended
   the Redis lease, since the seam and constants exist and the in-package prior art for the alternative is
   transaction-scoped, the wrong lifetime for a batched erasure. The advisory lock is strictly more correct
   and costs a held database session.
4. **Does the truthful `{kind:'registered'}` state get promoted from `info` to `satisfied`?** Decision 6.
   Recommended yes once the reading is real, because the current `info` was written for a value that could
   only ever be false.
5. **Is the removal of the "already running" message announced as an operator-facing behaviour change?**
   Recommended yes, in the PR description and the runbook, because an operator relying on that message is
   relying on a control that abandons lifecycle erasures.

The analysis's open decision 3, on deployments requiring inspected mode, was **withdrawn** during the
repair once the extraction prerequisite moved from D2-I1 to D3-I1: the only config whose report flips is
`detectors: []`. The analysis's open decision 1 is not restated anywhere in the repaired text and so is not
carried here.
