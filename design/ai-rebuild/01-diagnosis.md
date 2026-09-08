# 01 Diagnosis: six families, not one hundred and eighty three bugs

This document answers one question: **what kind of thing went wrong here?**

It matters because the answer decides the shape of the plan. If 183 locations are 183 independent
mistakes, the correct response is 183 careful patches and a stronger review culture. If they are a
small number of design decisions read from many angles, patching them one at a time will close each
symptom, leave every cause, and reopen the same class within a year in code nobody has written yet.

The evidence says the second, and it is more specific than "badly designed". Section 1 gives the
census. Sections 2 through 7 give the six families. Section 8 says what a per-defect plan gets
wrong, using the cases where landing the obvious fix first makes the system measurably worse.

## 1. The census

183 locations carry a confirmed defect, out of 203 touched: **5 critical, 58 high, 88 medium,
32 low**, across 66 source files. The five criticals sit in four files. The concentration is not
uniform, and where it clusters is itself evidence:

| Locations | File | Severity mix |
|---|---|---|
| 10 | `src/validate_config.ts` | 2 high, 6 medium, 2 low |
| 9 | `src/gateway/ai_companion_controller.ts` | 2 critical, 1 high, 4 medium, 2 low |
| 8 | `src/gateway/ai_extract_controller.ts` | 1 critical, 3 high, 3 medium, 1 low |
| 7 | `src/gateway/ai_chat_controller.ts` | 1 high, 4 medium, 2 low |
| 7 | `src/testing/conformance.ts` | 1 high, 6 medium |
| 6 each | `cost_gate.ts`, `idempotency.ts`, `stream_extension.ts`, `tool_loop.ts`, `tool_executor.ts`, `providers/wire/` | mixed |

Two of those rows are worth pausing on, because neither is a request path.

`validate_config.ts` holds a tenth of the corpus. A file that only validates configuration should
not be able to carry ten confirmed defects, and the reason it can is family B below: it exports two
peer validators of unequal strength, eight lines apart, and offers a free choice at every call site.

`testing/conformance.ts` holds seven. That file is not shipped code at all; it is the harness
**hosts run against their own seam implementations** to find out whether they satisfy the contract.
A defect there is a contract that was never actually checked, on the customer's side of the line.

### The 16 clusters

A cross-correlation pass over the 249 confirmed statements found that 82 of them share a root with
at least one other, collapsing into 16 clusters. The largest is fifteen defects, including one
critical, arising from a single decision about a type. That ratio, 82 defects from 16 decisions, is
the quantitative form of this document's argument.

## 2. The root census

Thirteen candidate root causes were put to every one of the thirteen subsystem analyses, each of
which was told to confirm with file and line evidence, refute with evidence, or report the root as
not applicable. The results:

| Root | Confirmed in | Refuted |
|---|---|---|
| **R4** a control resolved, clamped, validated, documented, and read by nothing | **13 of 13** | 0 |
| **R6** absence conflated with a value | **13 of 13** | 0 |
| R2 a vocabulary closed over what the seam did, not over the domain | 11 of 13 | 0 |
| R8 a conformance harness that drives the raw host seam, not the entry point | 11 of 13 | 0 |
| R3 a hand-rolled shape check over a type someone else owns | 10 of 13 | 0 |
| R7 a derived quantity declared as a free-standing knob | 9 of 13 | 0 |
| R5 a bound placed downstream of the accumulation it prevents | 8 of 13 | 1 |
| R11 a docblock used as the control | 8 of 13 | 0 |
| R12 the right pattern installed at a call site instead of at the seam that owns it | 8 of 13 | 0 |
| R13 a spec green because its double cannot exhibit the defect | 8 of 13 | 0 |
| R1 a two-carrier type with a one-carrier guard | 6 of 13 | 0 |
| R9 reserve and settle disagreeing, one silently clamping the other | 6 of 13 | 0 |
| R10 a fail-closed gate that cannot observe its own failure | 6 of 13 | 1 |

Two roots are present in **every single subsystem**, and neither is a coding mistake. R4 is a
control that was designed, written, wired into config, validated at boot, documented for operators,
and then read by nothing. R6 is a type decision: a boolean or a null asked to carry a domain with
three or more members, so that "I do not know" is spelled the same way as "no".

The analyses also refused two roots where they did not hold, with evidence, which is the reason to
trust the rest. R10 was refuted in the tool domain: the action ledger's replay read is a separate
SQL statement against the store, not a cache the same call populated, and the file argues the point
explicitly in its own source.

Eleven further roots were named by the analyses themselves, not supplied to them. They are folded
into the families below rather than listed as a longer table, because a flat list of twenty-four
numbered causes is exactly the altitude problem this document is about.

## 3. Family A: the type carries more than the guard reads

**The shape.** A value travels on two channels and every bound, inspector and meter was written
against one of them. Or a value has three states and the type has room for two.

**The flagship.** `StreamFragment` carries the model's bytes in two places, `data: string` and
`toolCall?: AIToolCall`. The docblock records the decision and its justification: for the chat loop,
tool calls are intercepted between rounds and never streamed to the client, so `data` really is the
answer. That is true for chat and **false for extraction**, where the tool call *is* the answer.
Fifteen defects follow, one per rail: the output gate reads `fragment.data.length`, so `inspectBody:
true` wires DLP detectors onto a field the extraction answer never occupies; the one-shot collector
short-circuits on non-default events, so the total-answer ceiling skips tool-call frames; the wire
accumulators append with no cap because the declared ceiling lives downstream; the loop pump swallows
tool-call frames; and the re-sent-prompt meter counts the assistant turn's `content` while omitting
the `toolCalls` it re-sends on the same turn.

`gateway/output_gate.ts` and `gateway/one_shot.ts` contain zero occurrences of `toolCall`.

**The same shape elsewhere.** The image rail bounds bytes and prices pixels: bytes get a per-image
bound, a per-request bound and a deliberate re-application to the preparer's output, while pixels,
the sole multiplier on the cost reservation, have a floor and no ceiling anywhere in the package.
The audit writer has two serializations of one row, one that the hash covers and one that the
database stores. And R6 runs through every subsystem: a verify that answers `{ ok: true, checked: 0 }`
identically for "verified", "this tenant never used AI" and "somebody deleted every row"; a
replication lag clamped with `Math.max(0, ...)` so the fingerprint of removed rows prints as "fully
replicated"; a `lag: null` that means both "no sink is wired" and "the read failed".

**The structural answer.** One measured payload per carrier, produced by a total function every gate
is compelled to call, with a scan that reddens the build when a new payload-bearing field is added
to the interface and not to the accessor. Three-state verdicts wherever the domain has three
members, and the third member spelled explicitly rather than inferred from a null. Details in
`04-carrier.md` and `05-egress.md`.

## 4. Family B: the control exists twice, and one copy is wrong

**The shape.** The package contains a correct implementation of a control **and** an incorrect one.
This is the family that most decisively rules out ignorance as the cause.

**The evidence.** The abort-source discrimination exists as a total function once, in
`stream_extension.ts`, and as four hand-written `catch` prologues elsewhere, three of them carrying
the same copy-pasted comment. The refusal terminus is owned by `gate_chain.ts` for three operations
and hand-written ten times in the chat controller, with three steps uncovered. The companion
controller has a correct single-emission-site refusal helper eleven lines away from eight bare
throws in the same class. `resolveKeyPrefix` exists, and a doctor check re-implements it. The
provider builds the correct off-site replication resolver and plumbs it to one of the two consumers
that need it, twelve lines apart. `slice(0, 64)` appears at four call sites and is absent at the
fifth, which is the one that performs the durable write.

**The cause underneath, and it is the sharpest finding in the corpus.** `validate_config.ts` exports
`assertPositiveInteger(label, value)` and `assertBoundedInteger(label, value, max)`, eight lines
apart, same shape, identical in a diff. **25 of 47 numeric admissions took the weak one**, including
the four that produce that file's highest-severity locations. This is not a memory lapse. It is an
exported, documented, equally legitimate-looking API sitting next to the correct one, and the choice
leaves no record of whether a ceiling was considered and rejected or never considered at all.

The same shape produced the unknown-key gap (nine hand-copied walks covering 8 of 29 config
interfaces) and the deadline gap (a `*TimeoutMs` field you may or may not remember to add: ten
exist, nine seams raced, six callbacks not).

**The structural answer.** Delete the weak peer rather than patch the twenty-sixth call site. Where
two implementations of one control must coexist, the correct one owns the seam and the other becomes
a caller. Where a control is opt-in by remembering to add a field, the field becomes required or the
control moves to the composer. Details in `13-config-boot.md` and `11-host-seams.md`.

## 5. Family C: the control exists and nothing reads it

**The shape.** R4, present in all thirteen subsystems. A control is written, wired, validated at
boot, documented, and consumed by nobody. The distinguishing property is that **it reports itself as
enforced**.

**The evidence.** `companion.handoffPerMinute` is resolved, clamped, boot-validated and documented,
and read by nothing; the only anonymous route the package mounts falls back to a global rate limit
that is absent by default. That is one of the five criticals. `readCheckpoint` and `readCheckpoints`
exist to seed an incremental verify that was never wired; a whole verify option and a critical
guard's emitter are dead beside them. `paginateDocument` is an orphaned module with no caller and no
export, while its config is fully validated at boot and the docs describe the pipeline as live.
`ModelCatalogEntry.maxOutputTokens` is validated, copied, and read nowhere.

**Two variants worth naming separately.** The first is a *test escape hatch that became the
production default*: `one_shot.ts` documents that "a caller with no request to wire (a unit spec)
passes nothing and gets a signal that never fires", and the only production caller passes nothing. A
spec pins the escape hatch as correct behaviour. The second is worse, because it converts an inert
control into a false statement to a regulator: the compliance posture reads `inspectBody === true`
from config, evaluation returns compliant, and attestation emits "output inspection runs across the
fragment seam with detectors". The reporting rail answers from the flag rather than from the
control's own evidence, so an inert control attests as satisfied.

**The structural answer.** A declared control must have a named consumer or it does not exist as a
field, enforced by a scan in the genre the repo already runs. A capability may only attest from
evidence the control itself produced, three-valued, with "not measured" as its own member. Details
in `06-extraction.md` and `10-compliance-erasure.md`.

## 6. Family D: the bound is in the wrong place

**The shape.** The bound is real, correct and named, and it sits downstream of the thing it is meant
to prevent.

**The evidence.** The declared 16,000-character ceiling on tool arguments is enforced after both
wire adapters have already materialized the whole string by repeated append. The SSE frame buffer
grows with no cap. `streamBytes` reads the body with no byte ceiling. Every one of those is upstream
of any fragment existing, which is why counting tool-call payloads at the collector cannot prevent a
single one of the four confirmed wire OOMs.

The reserve and settle halves of one estimate disagree, and core's settle Lua clamps `used` to
`worst`, so **every under-reservation stops being recorded rather than being refused**. The budget
dashboard reads healthy while the rail is being blown. That is the most dangerous property in the
whole corpus, because it is silent by construction.

**A variant the compliance analysis named.** A precondition expressed as a *position in a sequence*
rather than as a dependency. The auto-purge gate asks "did the step named epoch fail", and gates
four deletes behind it, two of which are PostgreSQL deletes that do not depend on the Redis epoch at
all. Today that is latent only because the epoch step is structurally incapable of failing.

**The structural answer.** Bounds at the point of admission, never at the point of inspection. One
function that places a hold, with the reserve rail's precondition inside it. Preconditions expressed
as declared dependencies. Details in `04-carrier.md`, `08-cost-quota.md` and `10-compliance-erasure.md`.

## 7. Family E: the guard is green and blind

**The shape.** This family is why the package could reach 295 spec files, 66 guards and a clean
lint with 183 confirmed defects in it. Every subsystem found instances.

**The forms, all found in this tree:**

- **A structural scan that asserts a validator is wired**, explicitly delegating the depth of what it
  measures to a behavioral spec, where the behavioral spec measures the wrong field. This is I8, and
  it is the reason the output bound is published as an invariant and false for the extraction answer.
- **A test double structurally incapable of exhibiting the defect**: a never-throwing `auditFailure`,
  tool arguments of `'{}'`, a discarded return value, an assertion on termination rather than on
  outcome, a lock double that ignores the expiry argument. The idempotency epoch read-back has three
  specs, all using a Map double where `get` reflects `set` and `set` can throw, which are exactly the
  two properties production does not have.
- **A fault injected above the layer that swallows it.** The chaos tier's Redis-down spec defines an
  outage store at the package's own seam. Production's fault enters at the driver, below a
  third-party remote-cache layer that converts it into a clean resolve. The tier that exists
  specifically for that fault cannot reach it.
- **A totality guard total over the wrong domain.** The semantic-cache sharing spec enumerates the
  request body's fields and calls that totality, while the hazard includes config-supplied hooks that
  vary by caller. The double is fine and the spec drives the real function. The domain is wrong, so
  the guard is green, correct and blind.
- **A hand-written anti-inert half.** Three places correctly recognized that deriving an expectation
  from the field under test makes a guard inert, and then hand-wrote the boundary. A hand-written
  anti-inert half is complete on the day it is written and silently incomplete afterwards.
- **A spec whose synthetic source is hand-typed with no tie to the real file it covers.** Rewrite the
  real file into a shape the auditor cannot read and the spec stays green forever.
- **A guard that passes vacuously in CI.** `check-ai-architecture-doc.mjs` validates the document
  that defines the fourteen invariants. That document is git-ignored, so on any CI clone the guard
  prints OK and exits 0. The docblock is honest that this is deliberate and is "the only place a gate
  on an untracked file can be", which is true, and still leaves the invariant document unreadable by
  the two engineers joining the team.
- **A docblock used as the control.** Eight subsystems, roughly thirty-eight instances, frequently
  with the falsifying code in a different file. The companion controller states "a session id is
  minted by this package" about a value read from a raw request header eleven lines above. The
  confirmation parser states that a dropped token "is the same outcome as not sending it", which is
  falsified 116 lines away in another file where an unmatched token becomes a fatal 403.

**And the sharpest case: specs that pin the defect as the contract.** At least five, across four
subsystems. One asserts a replay hand-back that no production caller performs. One asserts the 403
that is the bug. One asserts that a bucket is keyed on a value "the caller does not pick" when it is
a raw request header. Fixing the code without rewriting these makes the suite go red for the right
reason, and the rebuild must say so out loud rather than quietly editing them.

**The structural answer.** The mutant corpus of `18-verification.md`, and the rule that adding a
guard is a five-step act whose fifth step is a mutant naming that guard. Every anti-inert half is
derived from a set rather than hand-enumerated. Every load-bearing prose claim becomes a type or
acquires a named spec.

## 8. Family F: a foreign contract restated instead of imported

**The shape.** The package needs to know the shape of a type it does not own, and writes its own
version of that knowledge.

**The evidence.** `isCarriedReservation` is a hand-rolled 4-of-7 shape check against core's
`QuotaReservation`, and it is wrong in **both** directions: it rejects the documented inert handle
that core returns for any unbudgeted plan, and it accepts a reservation that settles nothing because
it never reads the three fields core's Redis key builders actually use. That is a critical, and it
means 100 per cent of async ingests on an unbudgeted tenant answer 202 and then fail forever.

The root is one level down and it is instructive: `QuotaReservation` is logged as a forgotten export
in **core's own api-extractor golden**. It is reachable through `QuotaService.reserve` and not
importable. The AI package hand-rolled a fourth copy of the shape because it could not name the type.

Elsewhere: a loopback check written as `host.startsWith('127.')` beside core's
`isInternalAddressLiteral`, which the same file already imports. A `=> void` seam signature over an
`async` fail-loud emitter, where TypeScript's void-return assignability makes dropping a rejectable
promise legal at eleven boundaries by design. And an anchor for the audit chain stored on a table the
migration stub says outright is "deliberately NOT append-only", with the monotonicity the whole
detector rests on asserted only in prose.

**The structural answer.** The owner of a type exports its parser. Fix `QuotaReservation` in core,
export a total `isReservationHeld` beside `reserve`, and delete the copy. Never patch the copy's
clauses, which is the symptom fix and leaves it to drift again. Details in `08-cost-quota.md`.

## 9. What a per-defect plan gets wrong

The clusters found five places where landing the obvious fix first makes the system strictly worse.
None of these was visible to the panel, because the panel judges each finding alone. They are the
concrete reason this bundle is ordered rather than merely enumerated.

1. **The quota reservation predicate.** "Validate the three missing fields" re-rejects the inert
   handle a default unbudgeted deployment produces, which is the critical. It takes the failure from
   "unbudgeted deployments fail" to "unbudgeted deployments fail for two independent reasons".
   Represent the inert form first.
2. **The audit chain anchor.** Anchoring `verify()` to the checkpoint before the mark is monotonic
   hands an attacker a cheaper two-step erasure than the one being closed: re-archive an old window
   to rewind the mark, then truncate above it, and the chain verifies green against its own anchor.
3. **The anonymous companion route.** Enforcing the rate limit before changing the bucket key ships
   a guard that one header rotation defeats, and simultaneously activates a guard flood that
   exhausts the shared severity dispatch window and silences twenty-nine other AI guards. That is
   the exact harm the guard registry's own source argues count-only exists to prevent for the
   sibling guard on the same route.
4. **The stream byte ceiling.** Adding the downstream bound first masks four confirmed wire defects
   and leaves them untested behind a green spec. The cluster's phrasing is worth keeping: doing this
   first is worse than doing nothing.
5. **The GDPR erasure rail.** Repairing the idempotency store is what turns the auto-purge gate
   fail-closed for the first time, at which point any Redis blip during a tenant deletion abandons
   two PostgreSQL deletes the cache epoch does not protect. The correct repair converts a silent
   compliance failure into permanent, unrecoverable retention of tool output in a shared schema.
   This is the one ordering mistake in the bundle that cannot be undone after the fact.

## 10. From families to waves

| Family | The single structural answer | Where |
|---|---|---|
| A. The type carries more than the guard reads | One measured payload per carrier, total accessor, scan over the interface's payload fields. Three-state verdicts. | `04`, `05`, `06` |
| B. The control exists twice, one copy wrong | Delete the weak peer. The correct implementation owns the seam; everything else is a caller. | `13`, `11` |
| C. The control exists and nothing reads it | A declared control has a named consumer or it is not a field. Attestation from the control's own evidence. | `06`, `10`, `12` |
| D. The bound is in the wrong place | Bounds at admission. One function places a hold. Preconditions as dependencies, not positions. | `04`, `08`, `10` |
| E. The guard is green and blind | The mutant corpus, and the fifth step of the guard act. | `18` |
| F. A foreign contract restated | The type's owner exports its parser. | `08` |

The waves themselves, with their forced order, are in `19-execution.md`.

## 11. The honesty bound of this diagnosis

The six families are a reading of the evidence, not a measurement. The root census in section 2 is a
measurement: thirteen independent analyses, each told to refute where refutation was warranted, and
two of them did refute a root with evidence.

Nothing in this document was verified by planting a defect and observing a guard. Every "this spec
stays green" claim was read from spec source during the design pass. That limit is inherited by
every topic doc and is the first work item of `18-verification.md`.

The 183 are the defects a red team found in 119 changed files at one commit. They are not the
defects that exist. A search that returns nothing proves nothing, which is why the success criterion
that assumed otherwise has been replaced rather than kept.
