# 00 Foundation: the constitution for the AI satellite rebuild

This file is settled relative to every other document here. Where a topic doc disagrees with it,
this file is right.

It states five things: what this rebuild is and what it refuses to be, the governing direction it
inherits, the measured baseline of what already ships so that no wave rebuilds a working control,
the discipline every wave holds itself to, and the honesty bound. It closes with the section
template each topic doc is written against.

Everything in section 3 was verified against the tree at `e861abd` during the design pass. Where a
prior document asserted something that verification contradicted, the correction is recorded here
rather than quietly dropped, because a baseline ledger that is trusted and stale is worse than no
ledger at all. Section 4 now closes with the same record for the two corrections a bundle-wide
reconciliation pass made to this file. Both were settled against the compiler and the tree rather
than by argument, and both had already cost a sibling document a false claim.

## 1. What this is

A red team read the 119 changed source files of `packages/ai` at `e861abd` with three blind lenses
per subsystem. 280 findings were judged by a full three-lens adversarial panel, none left
unverified. 249 statements survived. Collapsed onto the files they touch, those 249 statements are
**183 locations carrying a confirmed defect**, out of 203 locations touched: 5 critical, 58 high,
88 medium, 32 low. A cross-correlation pass then found that 82 of the confirmed defects share a
root with at least one other, collapsing into 16 clusters.

**Every number in this bundle is sized on the 183, never on the raw finding count.** The panel
judges statements, not sites. Two blind lenses routinely file one defect twice, once anchored on a
documented contract and once on a speculative consequence, and the panel keeps the first and kills
the second. Counting statements inflates the real work by about 26 per cent.

Two properties of that corpus govern how it must be read, and both cost the design pass real time
to respect:

Between 76 and 91 per cent of the panel's votes arrived carrying a written correction: a narrowed
scope, a moved severity, a corrected line. Most findings are real **and** mis-stated. Nothing in
this bundle was planned from a finding's title. Every location was read together with the panel's
correction fields.

Eleven severities moved once a defect was read beside its neighbours, in both directions. A defect
is not a fixed-size object, and the same is true of a fix.

### What the evidence actually says

The package has 295 spec files, 66 source-scan guards in `npm run check`, a lint-clean tree and
green gates. This is not absent rigor. It is rigor applied at the wrong altitude: guards written
per call site instead of per invariant, vocabularies closed over what a seam happened to do rather
than over the domain it serves, and bounds attached to one carrier of a two-carrier type.

82 defects arising from 16 decisions is the signature of design-level causes. That is the argument
for a rebuild rather than a patch campaign, and it is the only argument this bundle makes for one.
`01-diagnosis.md` states the six families those causes fall into.

### What this is not

It is not a rewrite from zero. Section 3 is long on purpose. A great deal of this package is
correct, guarded, and hard-won, and the fastest way to convert a rebuild into a regression is to
re-implement a control that already works.

It is not a claim that the result is secure. Security is a property the operator earns by wiring
the mechanisms correctly. This bundle ships mechanisms and fail-closed defaults; the operator owns
the policy. No document here claims the satellite is unhackable, prompt-injection-proof, or
compliant with any named regulation.

It is not a patch campaign wearing a rebuild's name. If a wave in this bundle can be satisfied by
editing the line a finding points at, that wave is written wrong and `01-diagnosis.md` explains why.

## 2. The governing direction (non-negotiable)

No patches, no theater, everything solved from the root, nothing hardwired. Concretely, every item
in this bundle is expressed as one of:

- a **type** that makes the bad state unrepresentable, or
- a proper **seam** (an injected dependency or a host contract), or
- a **config field** validated at boot, or
- a **named constant** in `packages/ai/src/constants.ts`, or
- a **source-scan guard** in `npm run check`.

Never as a local `try/catch` that silently swallows, never as an inline literal, and never as a
schema or table string literal. Fail posture (fail-open versus fail-closed) is set by an explicit
policy attached to the seam, not by whether a particular caller remembered to wrap a call. Every
numeric bound, TTL, window, threshold, table name and schedule is a named constant or a validated
`config.ai` field. Schema and connection names are always the injected `schemaName` and
`connectionName` dependencies.

Two rules earn their place because this corpus is made of their violations:

**Additive before breaking.** Think one move further. An additive form that is also more correct
almost always exists, and this bundle found one for the largest cluster in the corpus. Breaking a
published type is a last resort, and a document that proposes one must say exactly what it buys
that the additive form cannot. `03-public-surface.md` takes exactly one break and argues it on
price, not on necessity.

**A promise without a mechanism is an intention.** Every claim in every topic doc names the thing
that stops it drifting in three years. This rule is not decoration here: `01-diagnosis.md` shows
that a docblock used as the control is the single most pervasive root cause in the corpus, present
in eight of the thirteen subsystems, with the falsifying code frequently sitting in a different
file from the promise.

## 3. The baseline ledger: what already ships

Verified at `e861abd` during this design pass. Each entry names its anchor so a wave can find the
seam it must not break, and the control grep that proved the search worked. A wave that touches
this surface preserves the property. It does not re-implement it.

### 3a. The four claims carried into this bundle, re-verified

**The chaos tier is not a false green. The conclusion holds; the stated mechanism does not.**
`failLoudIfFaultInfraRequired` is imported by 2 of the 12 specs in
`packages/ai/tests/@integration/fault_injection/`, covering 6 skip sites. The other ten gate with
japa's `.skip(() => !ready, ...)` and never call it. The kit's own source says so at
`packages/satellite-test-kit/src/fault_infra.ts:16-19`. The tier-wide property comes from a
stronger mechanism instead: `requireNoSkips`, set from `faultInfraRequired()` in
`packages/ai/bin/test.fault.ts` and consumed at `packages/satellite-test-kit/src/runner_logic.ts:144`,
which needs no per-spec wiring and cannot be outgrown when the tier adds a file. CI sets
`REQUIRE_FAULT_INFRA=1` at `.github/workflows/ci.yml:624`, and
`scripts/check-optional-tiers-in-ci.mjs` runs both directions of the pin plus anti-inert assertions
on each list being non-empty. Note the tier is `continue-on-error: true` and fires only on a
`[chaos]` title, so it is honest about skips and non-gating by design.

**Host-seam deadlines: the numerator is exact, the denominator does not exist.**
`gateway/host_deadline.ts` ships, and exactly nine `composeDeadlineSignal` call sites exist in
`src`, each genuinely consumed (every one pairs with a `raceDeadline` await rather than merely
composing a signal). Core's `executeExtension` composes the caller's signal with the internal
timeout controller before the no-timeout fast path. But no enumeration of "twelve host seams"
exists anywhere in the tree, and the fraction is wrong in both directions. At least four more
seams are deadline-guarded through the injected `runExtension` path bound at
`packages/ai/providers/ai_provider.ts:223`: `compliance/policy_engine.ts:156`,
`gateway/ai_companion_controller.ts:662`, `gateway/stream_extension.ts:475`,
`services/ai_audit_writer.ts:613`. That is thirteen guarded seams under two mechanisms. And more
than three host callbacks run with no deadline of either kind, concretely `cost.priceBook` at
`gateway/cost_gate.ts:530` and `:575` and `tools.resolveTools` at `gateway/tool_gate.ts:58`. The
honest framing is "thirteen seams guarded by two mechanisms, and an unenumerated remainder that
must first be enumerated". `11-host-seams.md` enumerates it, which is the actual deliverable.

**The audit checkpoint table exists and is written; the readers are dead.** Confirmed, with a
gradient the summary flattens. `writeCheckpoint` (`services/ai_audit_reader.ts:299`) inserts into a
table built at `:171` from `qualifyBackofficeTable(deps.schemaName, AI_AUDIT_CHECKPOINT_TABLE)`,
called from `commands/ai_audit_archive.ts:143` after the export succeeds. `readCheckpoint`
(`:262`) has zero production callers and is referenced only by a unit spec. `readCheckpoints`
(`:276`) is referenced nowhere at all, not even by a spec. A third similarly named method,
`readReplicationCheckpoint` (`:317`), **is live**, consumed at `services/ai_audit_replicator.ts:107`
against a different table. A rebuild that greps for "checkpoint" and prunes will kill working
off-site replication resume.

**The test kit's four mechanisms all exist and are all consumed.** The guarantee tree
(`assertGuaranteeTree`, consumed by `packages/ai/tests/@architecture/boundaries/ai_guarantee_tree.spec.ts`),
the anti-inert zero-spec guard (`runner_logic.ts:158`, exit 1 on a glob that matched no files), the
baseline guards (`createBaselineGuards`, consumed at `run_integration_suite.ts:167`), and the
deterministic spec order (`resolveOrderedSpecFiles`, consumed as a files thunk by both runners and
pinned by `check-japa-thunk-contract`). The kit also generalized its three env gates into one
`requiredRun(envVar, copy)` shape with `copy` required rather than defaulted, so a fourth gate
cannot ship without someone deciding what its skip costs.

### 3b. Ten more controls that ship, and are already guarded

1. **`AI_GUARD_REGISTRY`**, 51 entries at `e861abd`, consumed by 87 `emitAiGuardEvent` call sites
   across 41 files, collision-proof against the kernel registry by a mandatory `ai_` id segment,
   with a `dispatch: 'count-only'` mode for guards an unauthenticated caller can trip at will. Four
   interlocking guards keep it honest, and one of them is load-bearing in a way a rebuild will
   destroy by accident: `ai_guard_id_union_finite.spec.ts` pins `AiGuardId` as a finite literal
   union at the type level, so a new guard is a **compile error** until it has an emission recipe.
   Reconstructing the registry with a `string`-typed id keeps every runtime test green and silently
   removes that compile-time completeness.

2. **The threat-vector coverage matrix**, `ai_threat_vector_coverage_matrix.spec.ts`, 28 vectors at
   `e861abd`. It carries four assertions, and the third is the non-obvious one: the published table
   in the security guide must list exactly the vectors the matrix maps. It was added because the
   matrix previously pinned code to disk but never code to the page a reader gets, so the guide went
   on citing a stale count while every gate stayed green.

3. **`fail()` as the single validation choke.** `validate_config.ts:164`, with `failAiConfig()` at
   `:177` as its public face. 244 `fail(` call sites against exactly one `throw new` in the whole
   file, and that throw is inside `fail()`. The property is "one emit point instead of one per
   message", and it is preserved by that ratio. Reorganizing the file into per-section modules each
   with their own throw dissolves the choke while every individual message still reads correctly.

4. **Nothing hardwired, mechanized.** 140 exported `DEFAULT_*` and `MAX_*` constants in
   `constants.ts`, consumed by 22 `assertBoundedInteger` call sites in `validate_config.ts`. The
   part a rebuild loses is not the constants, which are mechanical to re-derive, but the coupling
   specs: `ai_confirmation_lifetime_relations.spec.ts` pins
   `TOOL_ACTION_LEDGER_TTL_MS >= TOOL_CONFIRMATION_TTL_MS`, and without it the at-most-once fence
   develops a window where a confirmation outlives its ledger row.

5. **No hardcoded backoffice.** `scripts/check-no-hardcoded-backoffice.mjs` guards a real past bug
   whose failure mode is silent then catastrophic: on a renamed-backoffice deployment the WORM
   ledger and AI audit are fail-closed, so a literal surfaces as 503s rather than a warning.

6. **Per-invariant source-scan guards**, one `check-ai-invariant-N.mjs` per architectural invariant,
   each with a paired architectural spec. **This family is 12 of 14, not 14 of 14.** Invariants I3
   (the cost governor is fail-closed) and I6 (provider credentials per-tenant, encrypted, never
   logged) are declared and cited across the threat table and have no scan. Control grep:
   `ls scripts/ | grep ai-invariant` returns twelve files, 1, 2, 4, 5, 7 through 14. Section 3d says
   why that matters more than it looks.

7. **The docs-integrity tier**, twelve specs under `tests/@architecture/docs/` that fail the build
   when code and the published page disagree. Several exist because a specific page went stale
   undetected, and the failures they catch are invisible to typecheck, lint and the whole suite.

8. **Contract-parity specs** under `tests/@architecture/contracts/`, pinning two representations of
   one fact against each other. The load-bearing one is the DDL pair: the test harness creates
   `backoffice.ai_audit_replication_checkpoints` by hand and would otherwise silently diverge from
   the shipped migration stub, which is the purest form of false green (every integration and chaos
   spec passing against a schema no customer has).

9. **Boot validation is shape-only, with the return-shape guarantee deferred to a request-time
   fail-closed consumer.** Fifteen `typeof !== 'function'` checks, five paired `acknowledge<X>`
   booleans. The rule that boot validation never inspects a hook's return value is counter-intuitive
   and a rebuild will be tempted to strengthen it, which would turn a config error into a boot-time
   side effect against the host's database.

10. **`npm run check` as one aggregated gate**, 66 guards behind one command. Several encode
    negative facts no test can express: no baked model names, no baked prices, no baked regulation
    citations, no prompt logging for training, no provider-side prompt cache. Each exists to prevent
    a specific commercially or legally material regression that would look completely normal in
    review.

### 3c. Corrections to the previous bundle's baseline ledger

`design/ai-enterprise-hardening/00-foundation.md` established this discipline and this bundle
inherits it. Its arithmetic has since gone stale, which is itself an argument for the mechanisms in
`18-verification.md`:

- Section 2 says the guard registry has "27 entries today". It has 51.
- Section 2 says the coverage matrix pins "each of the 18 vectors". It pins 28, and has grown a
  fourth assertion that section 2 does not describe.
- Section 3 lists audit consumption as a genuine gap with "no read/query API, no export, no
  incremental verify, no retention story". Substantially closed at `e861abd`:
  `services/ai_audit_reader.ts`, `commands/ai_audit_archive.ts` and `commands/ai_audit_replicate.ts`
  all ship, with two checkpoint tables. What remains open is narrower and specific, and
  `09-audit-chain.md` states it exactly. **A plan quoting that section verbatim would propose
  building a surface that exists.**

The lesson is not that the previous bundle was careless. It is that a hand-maintained count inside a
prose document has no mechanism holding it to the thing it counts, which is precisely the root cause
family this rebuild exists to close. `18-verification.md` pins this bundle's own numbers to a golden
harvested from the runners, for that reason.

### 3d. The two guards that do not exist, and why they are where the criticals are

Of the fourteen published invariants, I3 and I6 have no source-scan guard. I3 is "the cost governor
is fail-closed". Three of the sixteen clusters and two of the five criticals live inside I3's
subject matter. Meanwhile I8, "output is bounded", **does** have a guard, and
`scripts/check-ai-invariant-8.mjs:11` states plainly that it asserts only that a `validateFragment`
bound is wired, delegating the depth of what that validator measures to a behavioral spec. That
behavioral spec measures `fragment.data`. `gateway/output_gate.ts` and `gateway/one_shot.ts` contain
zero occurrences of `toolCall` (control grep: `fragment.data` returns hits at `:37` and `:107` in
the same file, so the search works).

So the published invariant is green, its guard is correct, and the invariant is false for one of the
type's two carriers. That single sentence is the thesis of this rebuild in miniature, and
`04-carrier.md` is the wave that closes it.

## 4. The discipline every wave holds to

1. **Every wave is an independent PR**, red first: a failing spec that states the gap, then the fix.
   Gated by `npm run gate -- ai` plus `npm run check` per item, and the full
   `npm run build:all && npm run typecheck` plus `npm run lint` per wave.
2. **Commit as `arcoders`, no Co-Authored-By trailer.** Nothing is pushed without the user's word.
3. **Every numeric bound is a `DEFAULT_*` and `MAX_*` pair** in `constants.ts`, the `MAX_*` imported
   into `validate_config.ts` and asserted with `assertBoundedInteger`. Non-tunable hard caps carry
   "Not host-tunable" in their JSDoc. An invariant coupling two constants gets an architectural
   spec, not a comment.
4. **Every new host seam ships both a `typeof === 'function'` boot check and a request-time
   fail-closed consumer.** Boot validation never inspects a hook's return value.
5. **Every validation branch routes through `fail()`**, never a bare throw.
6. **Every new outcome is an observable named-constant metric or a registered guard**, emitted
   best-effort off the reject path, never a silent state change.
7. **A relaxed fail-closed default carries a paired `acknowledge<X>` boolean and a doctor check.**
8. **Adding a guard is now a five-step act, not four.** The four steps stand: a registry literal in
   `AI_GUARD_REGISTRY`, `emitAiGuardEvent` before the throw, a behavioral emission recipe in the
   matrix spec, and `no_silent_ai_guard` green. The fifth is new and it is the whole point of this
   bundle: **a mutant in the corpus naming that guard.** A guard nobody has watched fail is not a
   guard, and the fifth step is the only thing that makes that sentence enforceable rather than
   quotable. `18-verification.md` specifies the corpus.
9. **A spec may be rewritten freely. What may not change is that the mutant for the pattern that
   spec closes still makes it go red.** This is the rule that survives a rebuild which legitimately
   changes behaviour. "Updated to reflect new behaviour" is exactly how a suite quietly stops
   testing the old guarantee, and review judgement is not a mechanism against it.
10. **Prose is not a control.** Any load-bearing claim in a docblock either becomes a type, acquires
    a named spec, or is deleted. The repo already invented the answer for one case
    (`ai_confirmation_lifetime_relations.spec.ts`, whose own docblock records that a constant relation
    claimed in writing for months that a spec pinned it, and none did). `01-diagnosis.md` shows that
    case was not unique.
11. **Widening a boolean to a union is not a forcing function in this repo, and a topic doc may not
    claim it is.** This rule exists because the adversarial review of the design found the trap live.
    R6 (absence conflated with a value) was confirmed in all thirteen subsystems, and the natural
    mechanism against it is to widen a two-state value into a three-member union so that "I do not
    know" gets its own member. But `eslint.config.js` extends `@adonisjs/eslint-config` and enables
    no `strict-boolean-expressions` rule (control: the file does contain `rules:` blocks, so the
    search works). So a call site like `if (await seams.isPriced(provider, id))` at
    `services/model_router.ts:489` **keeps compiling** when `isPriced` returns
    `'priced' | 'unpriced' | 'unavailable'`, and because all three members are non-empty strings it
    silently becomes always-true. Widening that particular boolean without changing the call site
    turns the router's budget filter into a no-op that admits every unpriced candidate, which
    violates invariant I10 while typecheck stays green.

    So a three-state refactor lands as one of these, and the topic doc says which: rename the symbol
    so the old call site fails to resolve; return an **object** rather than a string union, so a
    truthiness test is a type error at the point of use; or enable `strict-boolean-expressions` for
    the touched files first. A union alone is a documentation change wearing a type's clothes.

12. **A `Record` keyed on a published union is not total unless that union is verified closed,
    because this package opens its unions on purpose.** `AiRouteCriterion` is `'preference' |
    'status' | 'context' | 'capabilities' | (string & {})`, and its docblock says why: "Open, so a
    criterion added in a later version reaches a host's default branch." That is the correct
    durability pattern and `03-public-surface.md` argues for extending it. But it means
    `Record<AiRouteCriterion, Comparator>` accepts a missing member silently, so any mechanism
    claiming "a criterion without a comparator is a compile error" is void.

    Most vocabularies in this package ship as a pair: a closed `as const` array and an open type
    derived beside it. `AI_ROUTE_CRITERIA` is the closed twin of the type above. **A totality
    mechanism keys on the closed array, `Record<(typeof AI_ROUTE_CRITERIA)[number], V>`, never on the
    exported open union.** Open outward, closed inward, applied to the guard rather than only to the
    contract.

    One vocabulary inverts the derivation on purpose, and it is the one two other documents build
    `Record`s on. `AiRouteOperation` (`routes/mount_gate.ts:25-59`) is hand-written as a closed
    seven-member union with no `(string & {})` tail, and `AI_ROUTE_OPERATIONS` is derived from it at
    `:51-59` with `as const satisfies readonly AiRouteOperation[]`. Its docblock states the reason:
    a host writing `operations: [...AI_ROUTE_OPERATIONS]` would be back to a list that widens the
    day this package adds a route, which is the one property the option exists to prevent, so the
    array stays internal (zero hits in `src/index.ts` and in all seven api goldens) while the type
    ships. The instruction above is unchanged by that, because it forbids keying on an **open**
    union and this one is closed. What it asks a doc to check is **closedness, not export**:
    `Record<AiRouteOperation, () => void>` is shipped and genuinely total at `routes.ts:107`, the
    closed form is published at `etc/ai.api.md:611`, and a doc keying on it says so and says where
    it verified it. If that union ever grows a `(string & {})` tail, every `Record` on it stops
    being total in silence, which is why closedness is stated rather than assumed.

### The forcing constructs that actually work here

Rules 11 and 12 come from the same discovery, made by the adversarial review of this design and
verified against the tree: **the repo's own durability patterns systematically defeat the naive
type-level mechanisms.** A topic doc may only claim a compile-time forcing function using one of
these, and must name which:

| Construct | Forces what | Verified precedent |
|---|---|---|
| `Record<(typeof CLOSED_ARRAY)[number], V>` | A new vocabulary member is a compile error until it has an entry. | `security_ai_guard_emission_matrix.spec.ts`, and the audit row's canonical field sets keyed by the version union. |
| A field required at construction | A value built without a deliberate choice does not compile. | `AiAuditRow.fieldsVersion`: "a row constructed without a deliberate version is a compile error". |
| A sole constructor plus a source scan | Only one module may mint the invariant-bearing shape. | `aiMessage()` and `check-ai-invariant-14.mjs`, which reddens on an object literal setting `parts` outside one module. |
| A branded or nominal type | A structurally identical literal cannot be forged at a call site. | Needed wherever a doc claims a value "cannot be forged"; a plain interface is forgeable in one object literal. |
| Renaming the symbol | Every existing call site fails to resolve, so none is silently carried forward. | The answer to rule 11. |
| A source scan in `npm run check` | Anything the type system cannot see. | Twelve `check-ai-invariant-N.mjs` scripts. |
| A `switch` with no `default:` arm, **in a position that cannot fall through** | A new union member is a compile error, but only where the enclosing function has an annotated return type that does not include `undefined` and every arm returns, or a `const exhaustive: never = value` follows the switch. | Verified against the repo's own `tsc` 6.0.3 under `packages/ai`'s exact `compilerOptions`: the returning form fails `TS2366`, the `never` form fails `TS2322`. `12-conformance-and-guards.md`'s K4 is the design that reaches for it. |

The seventh row carries its condition inside the row because the condition **is** the construct.
The same `switch` with the same missing `default:` is silent in three positions, all measured in the
same compiler run: when the enclosing return type is inferred rather than annotated; when the switch
is a statement whose arms have side effects and the function returns later; and, the one that reads
as forcing and is not, when the switch sits in an unannotated callback such as the one passed to
`.every()`, **even where the function containing that callback is annotated `: boolean`**. Adding
`: boolean` to that callback flips the identical code from silent to `TS2366`. The mechanism is
`strictNullChecks`, which the root `tsconfig.json` turns on through `strict: true`; this repo does
not enable `noImplicitReturns`, so nothing else is holding the arm shut. It follows that **the
rating does not travel with the construct**: a doc may not carry a rating from one invariant to
another on the grounds that both switch on a union with no default, and a doc claiming this row
names which of the two forcing positions its site is in.

And the constructs that do **not** force anything here, each of which a design invariant tried and
the review caught: widening a boolean to a string union; a `Record` over an open union; a plain
structural interface described as unforgeable; a `switch` with a `default:` arm, which absorbs the
new member instead of failing; and a `switch` with **no** `default:` arm sitting in any of the three
silent positions above, which absorbs the new member exactly as the `default:` arm does while
reading like the seventh row.

### What the adversarial review changed in this section

A bundle-wide reconciliation pass read all twenty one documents against each other, against the
analyses and against the tree. Two of its findings land here, and both are the same shape: a
sentence in the constitution that was true of most of the repo and was read as true of all of it,
with a sibling document paying the cost.

**The catalogue was silent on the `switch` with no `default:` arm, in both directions, and the
silence propagated a false compile-time claim.** The list of traps named the `switch` **with** a
default arm; the forcing table named no switch at all. A topic doc reaching for the construct
therefore had no row to name and no trap to check itself against, in a section whose rule says a doc
"may only claim a compile-time forcing function using one of these, and must name which".
`12-conformance-and-guards.md`'s K4 handled that honestly, declaring "Mechanism, and it is not a
construct from the foundation's catalogue" and stating the position condition correctly, but its
honesty was itself a violation of the rule as written. K6 then wrote "rated exactly as K4's is" over
a site that is a side-effecting statement rather than a returning switch, which is precisely the
boundary K4's condition marks and K6 did not repeat.

The question was settled against the compiler rather than by reasoning. A scratch project carrying
`packages/ai`'s exact `compilerOptions`, compiled with the repo's own `tsc` 6.0.3, was given the
same four-member union in five positions. Two go red: the annotated non-undefined return type with
every arm returning (`TS2366`) and the `const exhaustive: never = value` fall-through (`TS2322`).
Three compile clean: the inferred return type, the void or side-effecting statement, and the
unannotated `.every()` callback under an outer function annotated `: boolean`. Annotating that
callback flips it to `TS2366`, which is the control proving the discrimination is real and not a
probe artefact. Removing `strictNullChecks` silences the first case as well, which is what identifies
the mechanism. The seventh row and the fifth trap above are that result, and they make K4's
parenthetical unnecessary and K6's transplant visible. Neither of those two edits is made here; they
belong to `12-conformance-and-guards.md` and the reconciliation pass carries them.

**Rule 12's premise said "every vocabulary" and one vocabulary inverts it, deliberately, and it is
the one two other invariants key `Record`s on.** `AiRouteOperation` declares the closed type by
hand and derives the array from it with `satisfies`, the opposite direction from the pair the rule
described, because exporting the array would hand a host a list that widens under it. The rule's
instruction survived intact, since it forbids keying on an open union and this union is closed, but
the premise was false and the falsity was not harmless: `12-conformance-and-guards.md`'s K5, its
open decision 4 and `13-config-boot.md`'s B5 all key `Record`s on that union and had to reason
about whether they were complying with a rule whose stated shape their construct does not have.
Reading the rule as written, a correct construct looks questionable. The premise is now "most
vocabularies", the inversion is named with its reason, and the check the rule asks for is stated as
closedness rather than export, verified at `mount_gate.ts:30` through `:37` with the shipped
`Record` at `routes.ts:107` as the in-repo precedent.

The general lesson is the one this bundle keeps re-learning at its own expense. A universally
quantified sentence in a constitution is a mechanism-free claim like any other, and the way it fails
is not that somebody disagrees with it. It is that somebody obeys it and is wrong, or notices the
exception and has to write "this is not a construct from the catalogue" in the document that was
supposed to supply the construct.

## 5. The honesty bound

- This bundle does not make the AI satellite unhackable or prompt-injection-proof. The boundary
  remains structural role separation plus tenant-pure context. Every detector here is
  defense in depth with a stated fail posture, never the boundary.
- The mutant corpus proves that a **named** pattern is caught by a **named** guard. It does not
  prove the absence of unknown patterns. A search that returns nothing is not proof of absence, and
  `18-verification.md` replaces the criterion that assumed otherwise with a seeded-recall control.
- Every "this spec stays green with the defect planted" claim in this bundle was read from spec
  source during the design pass. **None was verified by planting the mutant and observing.** Every
  domain analysis states this limit about itself. Converting those readings into observations is
  work item one of `18-verification.md`, not a footnote.
- The design pass did not run the suite, the build, or `npm run gate`. Line numbers are from
  `e861abd` and will drift as waves land. Anchors are given as file plus symbol wherever the symbol
  is stable enough to grep.
- The one exception is section 4's seventh construct, checked by compiling a scratch project under
  `packages/ai`'s exact `compilerOptions` with the repo's own `tsc`. That is stronger than reading,
  and it is still not a run against the real module graph, where an inferred return type or a
  callback boundary can move a switch from the forcing position into a silent one without the shape
  on the page changing. A claim about a real file is observed in `18-verification.md`'s corpus or it
  is not observed.
- Recorded spend is expected to **rise** after the cost waves, while real spend stays flat, because
  the confirmed defects say spend is under-recorded today. This is stated here so that the first
  honest measurement is not read as a regression and "fixed".
- The library does not decide whether any processing activity is lawful. Compliance is a property of
  the operator. This bundle stands pending legal advice where it touches erasure and retention.

## 6. The section template

Every topic doc is structured so a reviewer can check it the same way:

1. **What already ships** on this topic, with anchors, so the delta is clear.
2. **The gap**, stated as a concrete failure the current code exhibits, with the location and the
   panel's correction where the correction narrowed or moved the claim.
3. **The invariants**, each with: the statement, the altitude argument (which per-call-site fixes it
   replaces), the mechanism and where it lives, **why the pattern becomes inexpressible**, the fail
   posture, the mutant, the guard, and whether it is additive or breaking.
4. **Fix order**, wherever landing the obvious fix first makes the system worse, with the argument
   from the code rather than from taste.
5. **Acceptance**: the red-first spec that states the gap and the green condition.
6. **The honesty bound**: what this does not cover.
7. **Open decisions owned by the user**, each with a recommended default.

On point 3, the field that carries the weight is "why the pattern becomes inexpressible". "We will
validate X" is not a mechanism. A mechanism is a type where the bad state has no representation, a
total function over a union that stops compiling when a member is added, a single choke every path
must traverse, a boot-time derivation that makes an inconsistent pair unconfigurable, or a scan in
`npm run check`. **Where a mechanism only makes the bug less likely, the doc says so.** An honest
weak mechanism is usable. A dishonest strong one is how this corpus got here.
