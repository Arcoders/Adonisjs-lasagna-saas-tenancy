#!/usr/bin/env node
/**
 * The AI rebuild's work list, held against the tree on every run.
 *
 * `design/ai-rebuild/round1-anchors.json` is the 183 confirmed locations anchored by CODE TEXT
 * rather than by line number, born once from the frozen tree at `e861abd` by
 * `build-location-anchors.mjs`, whose docblock carries the measurement that made it necessary: 60 of
 * the 183 no longer named the code they were measured on, four of the five criticals among them, and
 * nothing in this repository could see it because `build-coverage.mjs` asks whether a location is
 * CLAIMED by an invariant and never whether it is still TRUE.
 *
 * This gate is the half that runs without the frozen tree, so it can sit in the register and be paid
 * for on every cadence. The generator needs `--corpus` and therefore cannot: a guard that refuses
 * unless somebody has the old monorepo checked out is a guard that is skipped.
 *
 * SIX RULES.
 *
 *   1. EVERY ROW'S CLAIM ABOUT THE TREE HOLDS. An `open` row's anchor matches its file exactly once;
 *      a `closed` row's matches zero times. Both are judged with comments stripped, through the
 *      generator's own `normalise`, because a docblock that mentions a symbol reads identically to
 *      code that uses it. That is not hypothetical here: the retired `isCarriedReservation` still
 *      occurs twice in `ingestion_offload.ts`, in the two comments explaining what it was, so a raw
 *      text match would report three closed locations as open.
 *   2. BOTH DIRECTIONS AGAINST THE VENDORED 183. Every location has exactly one row and every row
 *      names a location. A census that can silently shrink is the failure `18-verification.md`
 *      section 4 prices for the mutant corpus, applied one level down to the corpus's own subject.
 *   3. THE TOTAL IS EXACT AND THE CLOSED COUNT ONLY RISES. `TOTAL` is equality and not a minimum,
 *      because a deleted row is the failure this rule exists for and a minimum cannot see it.
 *      `CLOSED_FLOOR` is the ratchet: the work list is allowed to shrink and never to grow back, so
 *      re-opening a closed location means editing this gate, in a diff a reviewer reads. That is the
 *      footing `check-mutant-campaigns.mjs` gives `CAMPAIGN_FLOOR` and `check-backoffice-sweeps.mjs`
 *      gives `DECLARING_MODULE`.
 *   4. A CLOSED ROW NAMES A COMMIT THAT EXISTS. `closedBy` is resolved with `git cat-file`, so "this
 *      was fixed in abc1234" is a checked claim rather than a sentence. What it cannot check is
 *      whether that commit is the one that closed it, which is why the row also carries a reason a
 *      reviewer reads.
 *   5. A HAND ROW'S REASON IS SUBSTANTIVE, at the 60-character floor `18-verification.md` puts on a
 *      mutant's `why` and the no-silent-guard allowlist already puts on its own reasons. Ten rows are
 *      judgements rather than derivations, and a judgement recorded as "n/a" is not one.
 *   6. THE CENSUS'S OWN HEADER AGREES WITH ITS ROWS. The counts are recomputed and compared. Without
 *      the frozen tree this gate cannot know the anchors reproduce, so what it can do instead is
 *      refuse a file whose summary has been edited away from its contents, which is the cheap half of
 *      the same property.
 *
 * A THIRD THING A ROW MAY SAY, SINCE `e420c68`: `repairedBy`, on a row that stays OPEN. Rules 1 and
 * 2 between them mean a repair that leaves its anchored line alone can never close its row, and
 * until that commit it could not say anything either, because `reason` is a hand-row field and the
 * generator refused every hand row over a clean derivation. So nine such repairs across D4, D5 and
 * D7 are recorded only in the prose of `REPAIRED_FLOOR` and `CLOSED_FLOOR` below. A repaired row
 * names its commit, which rule 4 resolves, carries a reason at rule 5's floor, keeps the DERIVED
 * anchor, and is counted by its own ratchet. It is not a status and does not come out of `open`:
 * the construct is still there and still held exactly once, which is why the next edit deleting
 * A4's `WHERE EXCLUDED` clause would restore the defect with the row unchanged. Catching that is
 * `check-ai-checkpoint-monotonic.mjs`'s job, not this gate's.
 *
 * WHAT THIS CANNOT DO. It cannot tell whether an anchor names the construct its finding MEANT; that
 * is what the hand rows' reasons are for and they are read, not checked. It cannot tell a repair from
 * a deletion: a location whose code was removed rather than fixed also matches zero times, and rule 4
 * buys only that somebody named a commit. The same is true one step further in: `repairedBy` is a
 * claim about a defect, resolved to a commit and never to a behaviour. And it says nothing about
 * whether a guard catches the defect, which is the mutant corpus's job.
 *
 * Run:  node scripts/check-ai-location-anchors.mjs
 *       node scripts/check-ai-location-anchors.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { normalise, countOf } from '../design/ai-rebuild/build-location-anchors.mjs'
import { readRenames, todayPath } from '../design/ai-rebuild/ai-renames.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

const ANCHORS = join(ROOT, 'design', 'ai-rebuild', 'round1-anchors.json')
const LOCATIONS = join(ROOT, 'design', 'ai-rebuild', 'round1-locations.json')

/** The vendored round's own count. Equality, so a deleted row is a red run. */
const TOTAL = 183

/**
 * How many of the 183 are closed. A RATCHET: raise it when a location closes, never lower it.
 *
 * Four at birth, and all four closed by Fase B rather than by a rail: three are
 * `isCarriedReservation`, retired by MTR-02 in `ec2cc0f`, and one is the embedding provider's
 * unbounded `await res.json()`, bounded by EGR-01 in `daf3c5e`.
 *
 * SEVEN SINCE `1616dcf`, and those three are the first a RAIL has closed. D1-I1 bounded the two
 * dialect tool-argument accumulators and the framer's pending tail, and the closures land in the
 * commit after the repair rather than in it, which is forced rather than chosen: rule 4 resolves
 * `closedBy` with `git cat-file`, so a row can only name a commit that already exists and a commit
 * cannot name itself. That is also why the bundle's rule that a rail writes its pattern's mutant IN
 * the repairing commit is unachievable for a rail whose repair lands in this repository, and the
 * mutant corpus moves in the same pair of commits for the same reason.
 *
 * EIGHT SINCE `11d0a6a`. D4-I2 deletes `isValidToolDefinition` rather than editing it, so
 * `tool_gate.ts:480` names a declaration with no successor to re-anchor to. It is the first
 * closure here whose repair REMOVED a control instead of bounding one, which is the case rule 4
 * is weakest against: a location whose code was deleted matches zero times whether it was
 * repaired or merely dropped, and nothing in this gate can tell those apart. What distinguishes
 * them is the row's reason, which is read rather than checked, and here it is that the five
 * shapes the deleted four-field predicate admitted moved into a `Record` the compiler holds
 * total against `keyof AIToolHostDefinition`, so the check is stricter after the deletion than
 * it was before it.
 *
 * NINE SINCE `e920095`. D4-I3 narrows `requiresConfirmation` to `?: true`, so `tool_gate.ts:159`
 * closes on the gap it was filed for rather than on its line disappearing: the refusal moved
 * into `actionRefusalFor` and is still there, and what is repaired is that the field no longer
 * DECLARES a value it refuses. That is the distinction rule 4 cannot make and the row's reason
 * carries: an anchor matching zero times says the text went, not that the defect did.
 *
 * TEN SINCE `1cf966c`, AND THE RATCHET NOW UNDERSTATES THE WORK. D4-I8 closes two defects and
 * one row: `tool_input.ts:86` was the sanitizer call and the line is gone, while its sibling
 * `tool_input.ts:71` is the INVOCATION line, which a repair made of a narrowed return type and
 * a door elsewhere does not touch. Rule 1 can only close a row whose anchor stops matching, so
 * a location repaired without its line moving stays open for ever and no honest edit here
 * changes that. The ratchet is still the right instrument, because the alternative, letting a
 * hand row claim `closed` over an anchor that still matches, is a census that can say anything.
 * What it costs is that this number is a FLOOR on progress and not a measure of it, which is
 * worth knowing before anybody reads 173 as the amount of work left.
 *
 * ELEVEN SINCE `4e915bf`. D4-I4 closes `tool_gate.ts:343`, the silent truncation of the one line
 * a human reads before authorizing a mutation, and this one is a CLEAN closure of the kind rule 1
 * is good at: the expression is gone and cannot be written back under any spelling, because the
 * return type is branded and `.slice`, `.substring` and a template-literal re-wrap each give the
 * same TS2322. The unfiled mirror in `review_gate.ts` closes in the same commit and has no row,
 * because the round never filed it, which is the other direction of the same blind spot: the
 * census counts findings and not defects.
 *
 * THIRTEEN SINCE D4-I5, AND THAT PASS PRODUCED ALL THREE OUTCOMES RULE 1 CAN HAVE, which is why
 * it is the one to read before trusting this number again.
 *
 *   - `tool_executor.ts:328` and `:350` CLOSED: the boolean and the branch it drove are gone.
 *   - `:346` and `:351` RE-ANCHORED AND STILL OPEN. They are D4-I7's, finding 219, the ledger
 *     storing a result for a hand-back no code performs. D4-I5 rewrote the two ledger branches
 *     into one action read out of a `Record`, so their original text stopped matching while the
 *     defect did not move: the settle call still writes the result and nothing still reads it.
 *     Closing them would have been the easy read and a false one. `:351` is the only row in the
 *     census declaring `derivation: 'absent'` with `status: 'open'`, which is exactly that
 *     shape: the derivation is honestly gone and the defect is honestly there.
 *   - `:332` is REPAIRED AND UNCLOSABLE. Its finding is the audit row carrying gate time instead
 *     of handler time, closed by a branded `HandlerMillis`, and its anchor is the metric line,
 *     which deliberately KEEPS whole-call time because that is the right number for a metric.
 *
 * So this count is a floor twice over: it cannot see a repair that leaves its line alone, and it
 * can be moved by a repair that leaves its defect alone. Only the rows' reasons tell them apart,
 * and they are read rather than checked.
 *
 * TWENTY-FOUR SINCE `1990cfd`. D7-I2's dlp slice closes `compliance/posture.ts:20`, the posture
 * field that knew which detectors are configured and nothing about what a match does. It is a
 * clean closure of the kind rule 1 is good at, the old line being unwritable now that the field is
 * not a `readonly string[]`, and the row's reason also records what the new type does NOT buy,
 * because the second plant measured it: an empty detector list under `kind: 'on'` still typechecks.
 * The slice leaves D7-I2's other three rows open and says so, two of them blocked by D3-I1 and one
 * repaired against an anchor that still matches.
 *
 * TWENTY-SIX SINCE `28b4ca9`, AND ONE OF THE TWO CHANGED THE INSTRUMENT THAT CLOSED IT. Q1 closes
 * `cost_gate.ts:323`, the divisor floor and the clamp beside it, and `:359`, the estimator's exit,
 * where a fractional micros figure left a function whose docblock promised whole ones. Both are
 * clean closures: the first text is gone and the second is a `wholeMicros(...)` call whose branded
 * return type refuses the bare arithmetic with TS2322.
 *
 * `:359` is the one to read, because deriving its anchor against today's tree STOPPED NAMING ITS
 * CONSTRUCT. The frozen line is `return (`, which occurs three times in the frozen file, so the
 * derivation widened to two lines and was right. Q1's repair removed one of today's three matches,
 * and the next derivation found `return (` unique at width one and pointed a high-severity row
 * about fractional micros at the `return (` inside `isModelPrice`, an unrelated predicate forty
 * lines away. Unique in today's tree, correct by construction, wrong in fact, and SILENT: the row
 * would have read open and matching for ever, which is worse than red. So
 * `build-location-anchors.mjs` now requires a candidate to occur exactly once in the FROZEN file
 * before judging it against today, which is what makes it a name for a construct rather than a
 * string that happens to be rare right now. Re-deriving all 183 rows after that change moved no
 * committed anchor, so the hole was real and this rail is the first to have stepped in it.
 *
 * Q1'S THIRD LOCATION, `:353`, STAYS OPEN AND MUST NOT BE CLOSED. Its anchor is
 * `priceFloor(input.price.requestMicros) +`, the fractional fee term, and the repair deliberately
 * leaves that line exactly where it is: the rounding happens once at the exit, so the interior
 * terms stay ordinary numbers and a host may keep declaring `requestMicros: 0.4`. The defect is
 * repaired and its line is quiet, which is the first half of the floor-in-both-directions above,
 * met for the third time. Worse than for `tool_input.ts:71`: a cleanly-derived open row cannot
 * carry a `reason` at all, because `reason` is a hand row's field and a hand row over a location
 * that derives cleanly is refused, so the only record of this one is a commit message.
 *
 * TWENTY-SEVEN SINCE `581ac50`, AND THAT PASS MOVED TWO ANCHORS WHILE CLOSING ONE. Q2 closes
 * `embedding_ingestion_service.ts:265`, framing 1045, the offload submit reserving currency with
 * none of the precondition its two siblings restated: the engine refuses a hold of zero with an
 * untyped `Error`, so a host pricing a model at nothing got `rate_limit_unavailable` on every
 * async ingest to it for ever. The line is gone, replaced by the package's one currency mint.
 *
 * `ai_extract_controller.ts:920` ALSO stopped matching and is RE-ANCHORED, still open. Its old
 * anchor was `worstCaseMicros: plan.cost.worstCaseMicros,`, and what removed that text is Q2
 * making the spine carry the resolved plan whole instead of copying three of its fields out at two
 * controllers. Its defect is framing 19, every repair attempt reserving the whole N-call aggregate
 * so a wallet that can afford the request is denied, and that is exactly as true afterwards: the
 * same plan with the same `worstCaseMicros` is handed to each attempt in turn. Closing it would
 * have been the easy read and a false one. That is the second half of the floor above, met for the
 * third time, and it is the same shape D4-I5 measured at `tool_executor.ts:346` and `:351`.
 *
 * TWENTY-EIGHT SINCE `f1cc106`. Q5 closes `cost_gate.ts:531`, the `} catch { return false }` of
 * `isModelPriced`, which is framing 226 and the cleanest closure in this rail: the function is
 * gone, replaced by one that answers a three-member verdict, and the catch returns `unavailable`.
 * The row's reason carries what the fold cost, because it is two things and the finding named one:
 * the operator was told their catalog is unpriced while their price book was down, AND the re-route
 * consent gate was never armed, so a tenant was crossed to another vendor, admitted, on nobody's
 * authority, during an outage. It also records one closure the census never filed, a malformed
 * price shape being folded in with `null`, which is the same fold on a different input.
 *
 * TWENTY-NINE SINCE `023ea2c`. Q6 closes `cost_gate.ts:575`, the gate's own await of a host price
 * book with nothing bounding it. The line is gone: the await sits inside a `raceDeadline` over a
 * deadline composed from `cost.priceBookTimeoutMs`, and a blown deadline refuses with
 * `price_book_timeout` rather than being absorbed by the arm that reports `price_book_error`. What
 * closed it is the REQUIRED third argument on `ModelPriceResolver` rather than the race: it made
 * both `.priceBook(` sites stop compiling, which is what threaded a signal through four more
 * surfaces and eight call sites. The row's reason records what a stall used to pin, since it is not
 * a reservation: at that point no currency hold exists, so what it held was the liveness handle,
 * the connection and the request slot, once per candidate through the router's budget filter.
 *
 * THIRTY SINCE `89e59da`, AND Q7 IN BETWEEN CLOSED NOTHING. Q8 closes
 * `embedding_ingestion_service.ts:543`, the `if (!body) return ''` of `#drainBounded`, and for once
 * the anchor and the defect are the same line: the empty string stood for two different facts, no
 * body object and a body that drained to nothing, so an ingest of nothing succeeded as a one-chunk
 * ingest. The row's reason also records the sibling arm the census never filed, since the result
 * union does not reach it: a zero-byte 200 drains to the empty string, which is assignable to any
 * `text: string`, so the success member is branded.
 *
 * Q7 is the pass's one rail with nothing for its follower to close, and that is in its own commit
 * message rather than here: its census location is the parse side's `sourceUrl` check, which has no
 * LENGTH bound, and the repair is a payload ceiling one level up, so the line is untouched and
 * `COVERAGE.md`'s row for it already said "NOT covered: a sourceUrl field-length bound as such".
 * That is this count's floor met four times in one pass, and the fourth time the generated table
 * had written it down in advance.
 *
 * THIRTY-THREE SINCE `d35b7a5`, AND D6'S FIRST TWO RAILS CLOSED NOTHING. A1 closes all three of its
 * locations at once, `ai_audit_controller.ts:59`, `:80` and `:89`, which is the first clean set this
 * bundle has had: every query-parameter read left the controller for one parser, so the early return
 * that dropped an array-shaped filter, the unexamined read of a time bound and the conditional
 * spread that decided whether a bound applied are all three gone rather than moved. What keeps them
 * closed is not the deletion: the controller has no vocabulary and no reader of its own, the scan
 * bans `request.input(` outside the parser with NO allowlist, and the time bounds are branded so
 * re-widening the field does not typecheck.
 *
 * The two rails before it are the other half of this count's floor, and they are worth reading
 * together with the four above. A4 is the first row in the census to carry `repairedBy`, which is a
 * field this gate did not have until that commit: its repair ADDS a `WHERE EXCLUDED` line and leaves
 * the anchored `ON CONFLICT ... DO UPDATE SET` line exactly as it was, so the row cannot be closed
 * and now says so instead of reading like one nobody had touched. A8 closed nothing either, and for
 * a different reason: its three sites are not pack locations at all, which the invariant states in
 * those words, because the review found them unassigned. It did MOVE two rows it does not own,
 * `ai_compliance_controls.ts:141` and `:149`, and both are re-anchored OPEN on the footing G4 set
 * for `residency_gate.ts:134`.
 *
 * THIRTY-FIVE SINCE `5ed2ee9`, AND THEY ARE THE RAIL'S TWO HIGHEST. A2 closes
 * `ai_audit_writer.ts:549`, where the anchor IS the defect: `return { ok: true, checked }`, the exit
 * of a fold that only ever visits rows that exist. A3 closes `:506`, the unbounded 26-column SELECT
 * three commands reached. Neither is closed by a deletion, which is what the rows' reasons carry:
 * the verdict is a union whose `intact` arm needs branded evidence the fold cannot construct, and
 * the fold now lives in a module with no database client, where writing a SELECT is a compile error
 * rather than a lint failure. Both plants were watched, including the forged reconciliation the
 * review demonstrated.
 *
 * THIRTY-SIX SINCE `2d5e93e`. A5 closes `ai_audit_writer.ts:702`, which is the rail's last high and
 * the one row where the anchor, the finding and the defect are the same line: the fold hashed a
 * truncated cost and this line bound the fractional one into a bigint column, so the row verified
 * against a value the database never saw. SEVEN columns disagreed where the finding named two, and
 * all 26 close together, because the mechanism is not a list: the same minter runs on both sides, so
 * there is one expression where there were two that had to agree.
 *
 * THIRTY-EIGHT SINCE `aacc143`, AND ONE OF THE TWO WENT QUIET A COMMIT BEFORE ITS DEFECT CLOSED.
 * A7 closes `audit_seam.ts:374`, finding 193's unkeyed non-tenant-scoped digest over an
 * enumerable identifier, and `ai_companion_controller.ts:482`, which is the same defect one field
 * away from its own remedy: the unsalted digest sat in the same object literal as
 * `companionUserMac(macKey, tenant.id, principal)`, a keyed tenant-scoped MAC of the same value,
 * keyed precisely because the principal is usually an email.
 *
 * THE INSTRUMENT FACT IS THE INVERSE OF WHAT D4 MEASURED ABOUT T7. There the repair left its
 * line quiet, so the closed count could not see it; here the TEXT moved a commit before the
 * defect did. `cb6b9b8` renamed `hashAuditPrincipal` to `auditPrincipalMac` and moved the body
 * into a derivation registry while leaving version 1 exactly as unkeyed as it was, so between
 * that commit and `aacc143` both rows read closable and the defect was untouched. Rule 1 judges
 * TEXT, which is what makes it a ratchet rather than an opinion, and the price is that it cannot
 * see a rename that carries a defect with it. Only the rows' reasons tell those apart, and they
 * are read rather than checked.
 *
 * FORTY-ONE SINCE 3692c6d, AND W2 CLOSED THREE AT ONCE. Two findings sat on one line,
 * base_provider.ts:148, and they were the same ternary: every non-429 status collapsed into a
 * provider-health code, so a vendor 400 opened a circuit keyed by the API key that every tenant
 * on it shares, and the 503 the client got invited the retry that manufactured the next failure.
 * :269 is the probe collapsing a TLS rejection into unreachable, which left tls_untrusted with no
 * producer at all: the vocabulary had the word and nothing ever said it. And residency_gate.ts:113
 * was one prefix test, host.startsWith("127."), true of 127.0.0.1.attacker.example, so local-only
 * sent a tenant's prompts to whoever registered that name.
 *
 * THE PLANT FOR THE FIRST ONE SURVIVED THE WHOLE SUITE before its witness existed, over 2703
 * tests, with the classifier and both total records already in place. A closed row is not the same
 * claim as a watched one, and this count cannot tell them apart: only the rows' reasons can.
 *
 * FORTY-THREE SINCE cfed1e8. W3 closes provider_circuit.ts:357, where THREE findings sat on one
 * line because they were one field with one reader: a call admitted before the circuit opened was
 * credited as the half-open probe and closed the window on a success that proved nothing. And :415,
 * a refusal advertising Retry-After 1 while the breaker held for up to a whole window, whose cause
 * was a fallback that fired only for a CLOSED circuit, which never refuses.
 *
 * The first of those is the one to read twice: its witness did not exist and COULD NOT, because
 * record took a key, so the recording side had no way to tell a stale verdict from the probe. The
 * invariant said so and the pass confirmed it.
 *
 * FORTY-FOUR SINCE 5776801, AND W4 IS THE CLEAREST CASE YET OF THIS COUNT BEING A FLOOR. The
 * rail closes ONE row, `residency_gate.ts:93`, where the anchor is the defect:
 * `result = await resolver(tenant)`, the host residency hook awaited bare. That expression no
 * longer compiles under any spelling, because the hook is a union whose arms are not all
 * callable.
 *
 * Its other three rows are REPAIRED AND UNCLOSABLE, and all three for the same reason, which is
 * new: the repair is a TYPE change plus a parameter, so the lines these rows were derived onto
 * are untouched. `:85` is the signature line of the function that gained the memo, `:134` is a
 * `judgeChatEgress(` call whose enclosing function gained a parameter, and
 * `types/model_catalog.ts:183` is `readonly signal: AbortSignal`, a field whose TYPE was always
 * right and whose DOCBLOCK was false: it promised the host that the signal fires on client
 * disconnect, and both callers passed a controller nobody could abort. A rail that repairs by
 * changing what a type admits leaves most of its anchored lines quiet, so four defects close and
 * the count moves by one.
 *
 * FORTY-FIVE SINCE fd3fc79. W6 closes `model_router.ts:706`, where the anchor is the defect:
 * `return contextKey(b) - contextKey(a)` over a `-Infinity` sentinel, so two entries declaring
 * no window gave NaN, `compare` returned it because NaN is not 0, and every criterion after
 * `context` was skipped. The reason to read this one is that it was invisible from every
 * direction: the engine coerces NaN to +0 and the sort is stable, so the pair tied and ranked by
 * catalog position, which is a plausible answer. A criterion answers `Ordering` now and the
 * subtraction does not compile.
 *
 * FORTY-SIX SINCE d78850d. W5 closes `model_catalog.ts:204`, the dedupe keyed on the id alone,
 * which refused a whole catalog over a second provider serving one id. The refusal message
 * argued that the winner would otherwise depend on write order, and the row’s reason records
 * that the argument was wrong about this case and that the message said so against itself: the
 * tie-break at the end of `compare` already makes the outcome deterministic. The identity is a
 * (provider, id) pair minted in one place now, and the relaxation is the user’s decision.
 */
/*
 * 55 AFTER P4 (D8-I4), which closed three in one commit: `ai_companion_controller.ts:241`, `:328`
 * and `:472`. The floor had sat at 46 over 52 real closures for several rails, which is the shape
 * a ratchet is allowed to have and not one worth keeping: a floor nine rows below the tree cannot
 * see the next eight regressions. Raised to the measurement.
 *
 * 61 AFTER P3 (D8-I3), WHICH CLOSES D8, over two locations that are one decision:
 * `companion_limiter.ts:145`, the cap's ZSET member, and `ai_companion_controller.ts:240`, the
 * attach's ordering. P5's and P1's closures took it to 59 in between, so this raise is six rows
 * rather than two and the floor is at the measurement again.
 *
 * THE BRIEFING FOR THAT RAIL LISTED ONE OF THE TWO, which is worth a line here because this file
 * is where somebody checks. `:240` was named and `:145` was not, and `:145` is the HIGH one: the
 * member was `opened.sessionId`, a resumable handle, so two attaches presenting one handle wrote
 * one member and the cap counted them as one stream. The instrument is the authority over any
 * summary of it, and `--check --corpus` is the command that answers.
 *
 * 64 AFTER X3 (D3-I3), the first rail of D3, over all three of its locations:
 * `structured_output.ts:239`, the catch that filed a host's schema fault as the re-askable
 * verdict and bought it once per configured repair; `:329`, the `break` that reported a client
 * hang-up as whatever the previous attempt had been refused for; and
 * `ai_extract_controller.ts:952`, the projection that named this host's total bound and this
 * host's output gate with one code.
 *
 * ALL THREE CLOSE RATHER THAN REPAIRING IN PLACE, and for the three different reasons the rows
 * carry: the first because the catch's whole body is one call into a total map now, the second
 * because the branch returns instead of falling through, and the third because
 * `fragment_rejected` is EXCLUDED from the map's key, so the conflated arm is not a line anybody
 * can write. The third is the one worth reading before trusting this number, because it is the
 * case where a text ratchet and the mechanism agree for different reasons: the anchor is gone
 * because a comma left it, and the defect is gone because the compiler now refuses it.
 */
/*
 * 66 AFTER X4 (D3-I4), over TWO of its three locations rather than all three.
 * `schema_check.ts:233` closes because the untyped arm counts its properties before it walks, and
 * `structured_output.ts:215` because the top-level sanitize carries a depth and now sits inside a
 * try. The THIRD, `schema_check.ts:226`, is repaired in place and counted by the other ratchet:
 * its anchor is the `case undefined:` label, and what was wrong there was never that line but the
 * absence of a statement under it, so the repair leaves its line quiet. That is the floor being a
 * floor in both directions, which this file already records, met once more from the same side.
 */
/*
 * 70 AFTER X2 (D3-I2), over FOUR locations of which only two are its own.
 * `field_predicates.ts:125` and `reference_gate.ts:209` are D3-I2's filings. The other two,
 * `image_prepare.ts:96` and `:97`, are D11-I3's, closed one rail early BY THEIR PRODUCER, and
 * that is the ordering D11's own analysis asks for rather than an overreach: it says the abort
 * arm is "fed by the `HostCallFailure = 'caller_aborted'` value D3-I2 landed" and "I am not
 * building a second abort classifier". D3-I2 produces the cause, D11-I3 maps it to a fault, and
 * repairing the producer removed the filed lines. D11-I3's remaining locations are untouched.
 *
 * Worth knowing before the images rail opens, because its work list now reads two rows shorter
 * than its document does.
 */
/*
 * 71 AFTER X6 (D3-I6), over ONE of its two locations. `derivation_trace.ts:118` closes because the
 * comparison is a statement now with an emission in its over-cap arm. The other,
 * `ai_extract_controller.ts:631`, is repaired in place and counted by the other ratchet: its
 * anchor is the 200 send, the filing itself cites a line in `auditFailure` while the write is
 * twenty lines above it, and what was wrong was NEITHER line. The entry was dropped by the store,
 * so all three of the things that close it live in other files.
 */
/*
 * 72 AFTER X1 (D3-I1), over ONE of its three locations, and the interesting row is the one that
 * did NOT close. `ai_extract_controller.ts:892` closes: its anchor is the local
 * `const calls: { name: string; arguments: string }[] = []` that the producer filled and the
 * controller read, and the collector mints the answer now, so the array and both its users are
 * gone. The CRITICAL, `:1144`, is repaired in place and counted by the other ratchet.
 *
 * THE THIRD IS `one_shot.ts:89` AND IT IS D2-I1's, SO IT IS RE-ANCHORED AND LEFT OPEN. X1 rewrote
 * the anchored line, the collector's event allow-list, because `tool_call` is the carrier an
 * extraction answer travels on and the total bound was charging `data: ''` as zero characters. A
 * row whose anchor is gone has to be closed or re-derived, and closing it would have claimed the
 * carrier rail's invariant: D2-I1 wants the accounting event-classified through an
 * `ANSWER_PAYLOAD_BY_EVENT` map, which X1 did not write, and its filing covers a second concern
 * besides. So the row carries the new line and stays open for D2.
 *
 * READ IT BESIDE THE 70 BLOCK ABOVE, because the two decisions look contradictory and are not.
 * X2 CLOSED two of D11-I3's rows and this rail REFUSES to close one of D2-I1's, and the test is
 * not whose rail filed the row but whether the repair satisfies the sentence the row was filed
 * under. D11-I3's own analysis says it is not building a second abort classifier and names the
 * producer X2 landed as what feeds its arm, so removing the filed lines finished it. Nothing in
 * `04-carrier.md` says the map is somebody else's job. A work list that understates what is left
 * is worse than one that overstates it, because the overstatement gets found by the next rail.
 */
/*
 * 74 AFTER X7 (D3-I7), over TWO of its four locations, and this is the first rail of D3 whose
 * every filed location is its own. `ai_extract_controller.ts:896` closes because
 * `target: oneShotStreamTarget(),` is gone, and three absences were agreeing on that one line: a
 * `??` default over the target, an optional parameter on the factory, and a controller nothing
 * holds behind it. `reference_gate.ts:130` closes because the condition was
 * `typeof node === 'string' && node.length > 0` and the `> 0` dropped a present-and-empty
 * identifier out of the walk beside an absent one.
 *
 * THE OTHER TWO ARE COUNTED BY THE OTHER RATCHET, and between them they are the two shapes that
 * field exists for, arriving in one rail. `document_paginate.ts:105`'s anchor is the rail's own
 * signature, which was never wrong: the defect is that nothing imports the module, an absence
 * living in every other file in the package. And `ai_extract_controller.ts:688`'s anchor is
 * `if (models === undefined) {`, a branch a no-catalog deployment genuinely takes; what was wrong
 * is what it SKIPPED. Neither repair could move its line, and neither is the kind of repair a
 * reader would doubt.
 */
/*
 * 75 AFTER X5 (D3-I5), over ONE of its two reddened locations, and the other is the second
 * cross-rail re-anchoring of this rail. `ai_extract_controller.ts:1991` closes: four controllers
 * carried the unbounded model check verbatim and the line is gone from all four.
 *
 * `ai_chat_controller.ts:2118` IS D13-I5's AND STAYS OPEN, decided the same way X1 decided D2-I1's
 * row. `17-chat-retrieval.md`'s R5 is the same sentence from the other end and its SUBSTANCE is
 * landed, the bound at the parser derived from the column's own declared width, fail-closed as a
 * 400, on all six surfaces. What is not landed is R5's `ClientText` brand and its
 * `security_audit_client_fields_are_bounded.spec.ts` over all four endpoints. R5 says in its own
 * words that its strength rests on that spec rather than on the brand, so the row is most of the
 * way closed and what closes it is a spec somebody still has to write.
 *
 * READ THE THREE TOGETHER, because they are one rule applied three times and the answers differ.
 * X2 CLOSED two of D11-I3's rows, because D11-I3 says it is not building a second abort classifier
 * and names X2's producer as what feeds its arm. X1 RE-ANCHORED D2-I1's, because `04-carrier.md`
 * asks for a map X1 did not write. X5 re-anchors this one, because R5 asks for a witness X5 did
 * not write. The test is never whose rail filed the row; it is whether the repair satisfies the
 * sentence the row was filed under, and when in doubt the row stays open, because an overstatement
 * is what the next rail finds and an understatement is what nobody does.
 */
/*
 * 78 AFTER G1 (D7-I1), WHICH CLOSES D7, over all three of its own locations and no other rail's.
 * `compliance/posture.ts:28` closes on the conjunction, `services/ai_compliance_check.ts:45` on a
 * minted `KeyPrefixReading` plus a seam that no longer declares the field, and
 * `services/ai_compliance_controls.ts:141` on the brand, which is the second half of a line A8 had
 * already moved and left open for exactly this reason.
 *
 * TWO ROWS THIS RAIL COULD HAVE TOUCHED AND DID NOT, which is the same judgement the three above
 * record and the answers differ again. `ai_compliance_controls.ts:149` is D7-I2's, the softening
 * that reads `standing === null`, and its line is BYTE-IDENTICAL in the repair on purpose: the
 * question it asks is whether anything was measured, which is one boolean, while the two readings
 * collapsed into that null are D7-I2's four-member reading. And `ai_extract_controller.ts:1144` is
 * D3-I1's, repaired in place with `repairedBy: 9e3c9f2` and a reason saying so; the honest
 * derivation needed the posture's own sibling field rather than that controller's wiring line, so
 * moving it would have bought a closure nobody needed and lost the anchor that records the repair.
 *
 * 79 AFTER M3 (D11-I3), the first of D11's four, over ONE location of its own and no other rail's.
 * `image_prepare.ts:157` closes on the rename: `dimensions_missing` served the upload path and the
 * preparer path, which are opposite faults, so a host ignoring width and height was answered with
 * a 400 the client could not have caused, and the preparer path emits
 * `preparer_declared_no_dimensions` now.
 *
 * THIS PATTERN ARRIVED WITH TWO OF ITS THREE FILINGS ALREADY CLOSED, which is the ordering D11's
 * own analysis asks for rather than an overreach by X2: `:96` and `:97` closed with X2 of
 * `06-extraction.md`, because D11-I3 says in its own words that it builds no second abort
 * classifier and names X2's producer as what feeds its arm. X2 produced the cause; M3 maps it to a
 * fault. What M3 added is the half X2 could not reach.
 *
 * AND NO ROW CLOSED FOR THE DISJUNCTION ITSELF, which is the repair's largest half. It lived in
 * `ai_extract_controller.ts` and no location was ever filed there for this pattern: the round
 * filed the collapse where the codes are PRODUCED, not where they were classified. So the closed
 * count cannot see it, which is this file's floor-in-both-directions met from the third direction,
 * a repair whose site was never filed. The mutant that restores the disjunction is what records
 * it, and `check-ai-image-fault-single-seam.mjs` rule 1 is what catches it.
 *
 * 84 AFTER B1, B2 AND Q3, AND THE LAST CRITICAL IN THE CORPUS IS AMONG THEM. Five rows closed in
 * one census commit, which is the most any pass here has closed, and the arithmetic is worth the
 * sentence because B3 one commit earlier closed NONE of its two. The same three rails, measured by
 * the counter, look like nothing and then like a lot; what separates them is whether round 1
 * anchored on a signature or on the defective line, and that is a property of how the round wrote
 * its rows rather than of how much a rail repaired.
 *
 * `embedding_ingestion_service.ts:280` is the critical: two halves of ONE reservation, one pricing
 * forty thousand characters and the other reserving 512 tokens for them, twenty lines apart in the
 * same function. `validate_config.ts:2176` is the breaker that could never trip and read healthy
 * doing it. `:851` closed on a mechanism whose ARROW is reversed from the one its row describes,
 * because the module the row says to import from is a named member of
 * `check-ai-validate-config-is-leaf.mjs`'s forbidden set, and the row's reason carries that
 * correction rather than the row quietly standing on a false sentence.
 *
 * 92 AFTER D13, WHICH CLOSED EIGHT OF ITS TWELVE AND IS THE MOST ANY RAIL HERE HAS CLOSED. The
 * arithmetic is worth the sentence for the same reason the 84 was: D10 closed FIVE in its first
 * half and NONE in its second over four invariants, and D11 moved the counter on ONE of its six
 * rows. What separates them is still whether round 1 anchored on the defective line or on a
 * signature, and D13's round anchored on the line nearly everywhere: `embeddedTokens = embedded
 * .tokens`, `return { matches: [], model: request.model ?? '', tokens: 0 }`,
 * `return stamp > turnStartedAt` and `const sources = batchSources.length > 0 ? batchSources :
 * [null]` are each the defect written out, so deleting the defect deleted the anchor.
 *
 * THE FOUR THAT DID NOT CLOSE ARE FOUR DIFFERENT REASONS and only the rows carry them. Two,
 * `ai_retrieve_controller.ts:208` and `ai_chat_controller.ts:2118`, were re-anchored by earlier
 * rails onto the REPAIR, so their anchors match and rule 1 forbids closing them; what D13 landed
 * is the mechanism each row said was still owed, a scan and a four-endpoint spec. `:536` is a
 * `prose` row whose anchored object is correct and stays, because the repair added a second,
 * narrower attribution record rather than moving this one. And `:490` is the shared replay's own
 * audit row, which must stay: a replay that served somebody else's answer has to record that it
 * did, and the defect was one frame earlier, that the request was shareable at all.
 *
 * 101 AFTER D12, WHICH CLOSED NINE OF ITS TEN, and that is a higher rate than D13's eight of
 * twelve. The arithmetic says the same thing it has said four times now and it is still a property
 * of how ROUND 1 WROTE ITS ROWS rather than of how much a rail repairs: eight of these ten anchors
 * are the defective line written out, `if (!sample) return undefined`,
 * `comparisons[leaf.path] ?? 'exact'`, `if (first === null) return problems`,
 * `return left.every((page, index) => page.kind === right[index]?.kind)`, so deleting the defect
 * deleted the anchor. D10 anchored four of its own on SIGNATURES and closed none of them.
 *
 * WHAT IS WORTH MORE THAN THE NUMBER IS THAT SEVEN OF THE NINE SIT IN ONE FILE, which is the
 * shape of this rail rather than a coincidence: `testing/conformance.ts` held a second, weaker
 * copy of five admission rules, so the round filed five locations in it and one repoint closed
 * them together. `12-conformance-and-guards.md` says it in one line, that a conformance checker
 * which does not call the production gate is not a contract but a second opinion, and the count is
 * what that sentence looks like applied once.
 *
 * AND THE ONE THAT DID NOT CLOSE IS THE SHAPE THIS FILE KEEPS WARNING ABOUT. `eval_score.ts:182`
 * is repaired in place: its anchor is the `Object.entries(comparisons)` loop header, UNCHANGED
 * TEXT that moved into `resolveComparisons`, so rule 2 forbids closing it while what is false
 * about the location is now its claim rather than its line. Only the row's reason tells it apart
 * from a row nobody touched, which is why `REPAIRED_FLOOR` exists.
 *
 * 113 AFTER D2, WHICH IS THE LARGEST SINGLE MOVE THIS COUNT HAS MADE, and the arithmetic is the
 * rail's shape rather than its virtue. Twelve of its nineteen locations closed. Round 1 anchored
 * almost every one of them on the DEFECTIVE LINE itself: `outcome: 'expired',`, `pending = true`,
 * `deps.usage.calls += 1`, the conditional `timeoutMs` spread, the bare
 * `catch { return { failed: 'provider_unavailable' } }`. Deleting the defect therefore deleted the
 * anchor, which is the same property D13 measured at eight of twelve and D10 at zero of seven: it
 * is a fact about how the round wrote its rows and not about how much a rail repaired.
 *
 * TWO OF THE TWELVE WERE ALREADY HAND ROWS THAT EARLIER RAILS LEFT OPEN ON PURPOSE, and both
 * reasons were right. R7 re-anchored `gate_chain.ts:334` when it renamed `auditFailure`, saying a
 * rename moves a line without touching a defect; X1 re-anchored `one_shot.ts:89` and wrote that an
 * inline predicate is not the carrier map D2-I1 asks for, and that closing somebody else's row for
 * having moved its line is how a work list comes to understate what is left. Both are closed here
 * by the rail that owned them, which is what those reasons were waiting for.
 */
const CLOSED_FLOOR = 113

/**
 * How many OPEN rows name the commit that repaired their defect in place. A RATCHET upward, like
 * `CLOSED_FLOOR`, and for the same reason: a repair does not un-happen by being edited out.
 *
 * ONE SINCE `e420c68`, AND THIS FIELD EXISTS BECAUSE THE FLOOR HAD BEEN RECORDED NINE TIMES IN
 * PROSE. A4's repair adds a `WHERE EXCLUDED.last_seq > cp.last_seq` line and leaves
 * `ai_audit_reader.ts:306`'s anchored `ON CONFLICT ... DO UPDATE SET last_seq = EXCLUDED.last_seq`
 * line exactly as it was, so rule 1 is satisfied by it matching once and rule 2 forbids calling
 * the row closed. Until this commit such a row could not even carry a reason: `reason` is a
 * hand-row field and the generator refused every hand row over a clean derivation. So nine
 * repairs across D4, D5 and D7 are recorded only in the docblock above, which is read rather than
 * counted. `repairedBy` makes it a commit-named fact the header totals, and it deliberately does
 * not come out of `open`: the anchored construct is still there and still held.
 *
 * THREE SINCE `583d0ab`, BOTH OF THEM A6'S, AND ONE OF THEM AFTER THE ROW HAD ALREADY CLOSED.
 * `ai_audit_writer.ts:475` is the ordinary shape: the anchored `await this.#anchorSafe(entry)`
 * survives as a substring of the posture line that replaced it, so the construct is still there
 * and the row stays open while the repair becomes a commit-named fact instead of a sentence.
 * `:598` is the one worth the paragraph. Its anchor is `} catch {`, two tokens that are not a
 * handle on anything, which is the same uselessness `tenant_ai_purge.ts:186` already records.
 * A6's repair first wrote `catch (error)`, the anchored text stopped matching and the row was
 * closed with a `closedBy`. Then rule 6 of `check-ai-chain-verify.mjs` was TIGHTENED, because a
 * bound name the body never reads is the shipped defect with a parameter attached, so the right
 * code unbound it, `} catch {` came back, and rule 1 of this gate went red over a closed row
 * whose anchor matched once again. A row that closes because of how its repair is SPELLED was
 * never closed, and the gate reported that before anybody suspected it.
 *
 * SIX SINCE 5776801, AND THE THREE ARE ONE RAIL’S. W4 is the first pass where the repaired
 * count moves further than the closed one, which is what a type-level repair looks like from
 * here: `residency_gate.ts:85` and `:134` and `types/model_catalog.ts:183` all hold constructs
 * that are still exactly there and are no longer the defect. The third is the one to read,
 * because it is the first row in this census repaired by a change to a DOCBLOCK’S TRUTH rather
 * than to any code the row names: the field promised a signal that fires on client disconnect,
 * the two callers passed a controller nobody holds, and now they pass the request’s own latch.
 *
 * SEVEN SINCE fd3fc79, AND THE SEVENTH IS A SENTENCE RATHER THAN A STATEMENT.
 * `types/model_catalog.ts:107` anchors the `AiRouteCriterion` declaration, which is unchanged
 * and correct: the open union is what keeps a host’s default branch reachable. What was wrong
 * is the prose above it, and it was wrong about the one criterion whose implementation had been
 * repaired, promising that an undeclared context window is "neutral, never last" while the
 * router sorted undeclared last. The descriptions are data now and a spec holds them against
 * the published bullets in both directions, which is the second row in this census repaired by
 * making a docblock true.
 *
 * EIGHT SINCE d78850d, AND THIS ONE IS A LINE THAT WAS RIGHT ALL ALONG. `model_catalog.ts:236`
 * anchors the capabilities shape check, and what was wrong was not what it did but what it did
 * NOT do: it admitted a list of non-empty strings with no ceiling on the list or on any
 * element, so a one-item array could carry five megabytes while every container bound passed.
 * The check is still exactly what it was and still correct, with a length bound and a
 * per-element judge around it, so the anchor matches once and the row stays open. Four of the
 * last eight repairs are this shape, which is worth knowing before reading either count as the
 * amount of work done.
 *
 * ELEVEN SINCE 86e46ef, AND W7 CLOSED NOTHING AT ALL, which is the fourth rail in a row whose
 * repair leaves its anchored lines quiet and the clearest case yet of why this pair of counts has
 * to be read together. All three of W7's rows are declarations that were ALWAYS RIGHT:
 * `base_provider.ts:134` is the empty-string default the invariant deliberately keeps, and
 * `types/model_catalog.ts:139` and `:140` are an optional number whose only problem was that
 * nothing read it, which is the R4 shape this rebuild is named after. A repair that gives a field
 * a READER cannot move a text ratchet, by construction.
 *
 * FIFTEEN SINCE d7aead6, AND W8 CLOSED NOTHING EITHER, which makes it five rails in a row and the
 * sharpest instance of what this count is for. All FOUR of W8's locations are lines that were
 * correct: the branch that finalizes a dialect's tool calls, a loop over a population that can be
 * empty, the deprecation read, and `effectiveStatus` itself. In every one of them the defect was
 * what was NOT beside the line, which is the one thing a text ratchet can never see.
 *
 * So D1 ends with a closed count of 46 and a repaired count of 15, and the thirteen rails of this
 * bundle are now a third of the way through a work list whose closed column understates them by
 * design. Read the rows' reasons, not the numbers.
 */
/*
 * 20 AFTER K5, whose `ai_guard_registry.ts:220` is the clearest instance of the class this field
 * exists for: the anchored line is the registry entry's own id, and the repair moved the decision
 * to the route mount without touching it. Adding a second hand-written `dispatchPolicy` to that
 * line would have closed the row and been the defect's own shape applied once more.
 */
/*
 * 22 AFTER X4, whose `schema_check.ts:226` is the class this field exists for seen from the
 * cleanest angle yet: the anchored line is a `case` LABEL. A repair that adds a statement under a
 * label cannot move the label, so no text ratchet can see it, and the only alternative would have
 * been to re-anchor the row onto the new statement, which would make the row describe the repair
 * instead of the defect. The reason is where the measurement lives.
 */
/*
 * 23 AFTER X6, whose `ai_extract_controller.ts:631` is this field's clearest case yet, past X4's
 * `case` label: the anchor is not merely untouched by the repair, it was never the defect, and
 * the row already SAID the filed line names a different concern from its finding. A filing can
 * cite the line a reader would look at rather than the line that is wrong, and when the wrong
 * thing is an ABSENCE three files away, no text ratchet can see the repair at all. That row now
 * carries both facts, which is the only place either is recorded.
 */
/*
 * 24 AFTER X1, and this one is a CRITICAL, which is the first time this field has held one.
 * `ai_extract_controller.ts:1144`'s anchor is the gate's own
 * `...(ai?.extract?.inspectBody === true ? { dlp: ai.outputDlp } : {})`, the line that wires the
 * detectors, and the repair does not touch it, because what was wrong was never where the
 * detectors are wired but which STRING they were handed. Every output control in this package
 * measured `fragment.data`, and a `tool_call` frame carries `data: ''` with its payload in
 * `toolCall.arguments`, so the per-fragment bound admitted an answer of any size, the total bound
 * charged it as zero, and a detector configured against the answer inspected the empty string.
 * The repair is `measure`, `applyPayload` and a window that reads `bounded.payload`, all of it in
 * two other files.
 *
 * So the pattern across the four blocks of this field is now legible: a `case` label, a line that
 * was never the defect, a 200 send whose defect was an absence three files away, and now a
 * correct wiring handed the wrong input. None of the four is a repair that failed to land, and no
 * text ratchet can see any of them.
 */
/*
 * 26 AFTER X7, two at once, and they are the two ways this field's subject arises rather than two
 * instances of one. `document_paginate.ts:105` is the extreme case: its anchor is
 * `export async function paginateDocument(options: {`, and the defect is that NOTHING IMPORTS THE
 * MODULE. An absence distributed over every other file in the package cannot be anchored anywhere,
 * so no text ratchet in any form could see either the defect or the repair, and what closes it is
 * a boot refusal in a third file naming a config block. `ai_extract_controller.ts:688` is the
 * ordinary case seen cleanly: `if (models === undefined) {` is a correct branch for a deployment
 * that declares no catalog, and what was wrong is the line that was NOT there, the task resolution
 * it skipped.
 *
 * Across the six blocks of this field the pattern is now hard to miss: a `case` label, a line that
 * was never the defect, a 200 send whose defect was an absence three files away, a correct wiring
 * handed the wrong input, a module nobody imports, and a branch that skipped a call. Every one is
 * a repair that landed and left its line quiet, and only these reasons record them.
 */
/*
 * 27 AFTER X8 (D3-I8), and `ai_extract_controller.ts:920` is the clearest case this field has: the
 * row had ALREADY been re-anchored once, by the pass that followed Q2, because Q2 deleted its
 * original anchor (`worstCaseMicros: plan.cost.worstCaseMicros,`) by making the spine carry the
 * plan whole, and that was an improvement rather than this row's defect. Right then; the aggregate
 * was still handed to every attempt. X8 closes it by ADDING a line beside the anchored one, a
 * required `hold: CallHold` the controller fills with `nextCallHold(plan.cost, spend.attempts)`.
 *
 * So the text moved once and the defect did not, and then the defect was repaired and the text did
 * not. The anchors gate stayed GREEN through X8, which that rail's code commit says it would not:
 * the sentence was carried forward from the four earlier rails of D3 without re-reading the run.
 * An addition beside an anchored line is invisible to a text ratchet, which is why this field
 * exists, and the seventh entry is the one that says so most plainly.
 *
 * 29 AFTER M1 (D11-I1), AND BOTH OF ITS ROWS ARE REPAIRED RATHER THAN CLOSED, which means that
 * rail of `16-images.md` closes NO location at all while being the one the whole document hangs
 * from. Neither is an omission and the two are different shapes.
 *
 * `image_gate.ts:375` anchors the long-edge FLOOR, and the floor is not the defect: the defect is
 * that it was the only geometry test in the function, so a header declaring a billion by a billion
 * returned `ok`. M1 moved that clause into `admitPreparedPart` with six others beside it, two of
 * them the pixel ceilings, so the construct the row names is unchanged by design and deleting it
 * to close the row would have removed a control a thumbnail still needs.
 *
 * `image_prepare.ts:131` anchors the preparer's re-bound of returned bytes, which is correct and
 * stays; what the round filed there is the half about the SET, and `COVERAGE.md` records that as
 * covered on the wire half exactly and on the memory half PARTIALLY, with the number. The total is
 * running now, so peak resident bytes fall from the count bound times the per-image bound to the
 * budget plus one image, which is a large improvement and is not the operator's number. The row
 * stays open on that half rather than being closed on the other.
 *
 * So the closed count is a floor for a FOURTH reason beyond the three this file already records:
 * a repair whose anchored line is a control it keeps on purpose. What holds both is behavioural,
 * `security_image_admission.spec.ts`'s three new cases and
 * `security_prepared_set_rebounds_both_dimensions.spec.ts`'s five, plus the brand's own scan.
 *
 * 30 AFTER M2 (D11-I2), WHICH CLOSES D11, and the rail's arithmetic is worth the sentence: of its
 * SIX locations, two closed with X2 of `06-extraction.md` a rail early, ONE closed here with M3,
 * and THREE are repaired in place. So the smallest rail in the bundle moved the closed count by
 * one while repairing the defect every part of its document hangs from.
 *
 * M2's row is the D3-I8 shape exactly: the repair ADDS a clause beside the anchored line and
 * leaves that line alone, and an addition beside an anchored line is invisible to a text ratchet,
 * which is the reason this field exists. The anchored text is the geometry-PRESENCE check and it
 * stays, because a preparer that declared nothing has nothing to compare; what the round filed
 * there is the comparison that was missing above it, which already existed in
 * `testing/conformance.ts` and which production never ran.
 *
 * 32 AFTER B3 (D10-I3), AND IT IS THE FIRST RAIL WHOSE CLOSED COUNT DOES NOT MOVE AT ALL. Both of
 * its filed locations are repaired in place and neither closes, which is not an accident of two
 * rows but a property of what round 1 filed there: the anchors are `function assertCostConfig(`
 * and `function assertEmbeddingConfig(`, the SIGNATURES, because the finding is that each
 * validator decides on its own what a key of its block is. A repair to that decides it elsewhere,
 * in a generated list, and adds a walk inside the body, so the signature is exactly where it was.
 * D11 moved the counter by one of six; this rail moves it by none of two. The shape is now
 * ordinary enough that the useful question about a rail is not how many rows it closed.
 *
 * What holds these two is the scan, `check-ai-config-bounds.mjs` rule 2, plus
 * `behavior_ai_cost_config.spec.ts`'s unknown-key case and the anti-incomplete-parse group of
 * `ai_config_keys_match_interface.spec.ts`. The second is the one worth naming, because deleting
 * heritage resolution from the generator was planted and watched: that group goes red naming
 * `apiKey` and seven cases of `behavior_ai_config.spec.ts` go red beside it, which converts the
 * rail's hardest fix-order claim from a reading into an observation.
 *
 * 34 AFTER B2, AND BOTH OF THE NEW TWO ARE OTHER RAILS' ROWS. `ai_retrieve_controller.ts:208` is
 * D13-I9's and `ai_chat_controller.ts:740` is D13-I3's, and B2 moved both lines while satisfying
 * neither sentence in full: R9 also asks for a scan that is not written, and R3 asks for the gate
 * to become a SWITCH on the plan's discriminant where what landed is a four-clause gate with the
 * right fourth clause. Both are re-anchored IN the commit that moved them and both stay open,
 * which is the criterion read the only way it reads: the question is not whose row it is, it is
 * whether the repair satisfies the sentence the row was filed under, and in doubt the row stays
 * open.
 *
 * The second of the two is the one to read. The fix-order row expected B2's boot refusal to make
 * that double count unreachable rather than fixed; `acknowledgeInertSimilarityTier` admits the
 * posture on purpose, so the configuration stayed reachable and the row's own instruction bound.
 * It was LIVE, and the method's docblock said it was not: it called its own missing-service arm
 * unreachable "while `willTrySimilarity` gates the call site on the same fact", and
 * `willTrySimilarity` gated who REPORTS, four hundred lines up. Planted back, the witness reports
 * four misses for two requests.
 *
 * 38 AFTER D10's SECOND HALF, AND ALL FOUR OF ITS ROWS LAND HERE RATHER THAN IN THE CLOSED COUNT.
 * B4, B5, B6 and B7 between them repaired `define_config.ts:1367`, `routes.ts:126`,
 * `mount_gate.ts:135` and `mount_gate.ts:299`, and every one of the four anchors still matches
 * exactly once, so rule 2 forbids calling any of them closed.
 *
 * THE SENTENCE THAT STOOD HERE SAID D10 CLOSED NOTHING ACROSS ITS SEVEN INVARIANTS AND THAT WAS
 * FALSE, which is worth leaving written down because of where it was written. D10's FIRST half
 * closed five rows, `validate_config.ts:851` and `:2176` in `55e1a88` and
 * `embedding_ingestion_service.ts:280` with `validate_config.ts:2237` and `:2309` in `5f40c48`,
 * which is what took `CLOSED_FLOOR` from 79 to 84. What is true is narrower and is the thing the
 * count is for: **this half closed none of its four**, and B3 closed neither of its two. A rail that
 * closes five rows and then four more repairs that move no counter is exactly the mixture this
 * file's warning is about, and stating it as "the rail closed nothing" turned a floor into a claim
 * about the whole rail. The claim was checked against the rows after it was committed, in the
 * message of `b367482`, which carries it uncorrected.
 *
 * The four are four different reasons, which is why they are worth reading together:
 *
 *   - `mount_gate.ts:135` is a SIGNATURE, and `isAbsentAiMiddleware` is kept deliberately as one
 *     arm of the new parse. Deleting it would have moved this counter by removing a published
 *     symbol that answers a real question.
 *   - `define_config.ts:1367` is a declaration that was never the defect. `onError` is correctly
 *     two-valued; what was collapsed was the failure DOMAIN behind it, which lived in a boolean.
 *   - `routes.ts:126` is the only one whose repair is AT its line: the bare `return` returns a
 *     named skip reason now, so the anchor survives as a PREFIX of the repaired line.
 *   - `mount_gate.ts:299` is a row whose repair is mostly somebody else's. What made its finding
 *     false is the companion rail's P1 and P3 wiring the handoff's bounds; B7 adds the record that
 *     says so, which its own honesty bound already limited itself to in those words.
 *
 * 41 AFTER D13, and the three it adds are three shapes this count has not carried together before.
 * `ai_chat_controller.ts:536` is a `prose` row gaining a `repairedBy` for the first time, which is
 * what the field was added for: the line is a comment about the construct the finding is about, the
 * construct is correct and stays, and the repair is a second record beside it. `:490` is the
 * ordinary in-place shape, an audit row that must survive a repair one frame earlier than itself.
 * And `gate_chain.ts:334` is the FOREIGN-ROW shape for the third time in this census: it is
 * D2-I6's location, D2 has not started, and R7's rename of `auditFailure` moved the anchored line
 * without touching the defect, so the row is re-anchored and left open rather than closed. Its own
 * coverage row says what it is about and it is not R7's: a seam that HANGS rather than throws.
 *
 * 42 AFTER D12, AND THE ONE IT ADDS IS THE CHEAPEST POSSIBLE INSTANCE OF WHY THIS COUNT EXISTS.
 * `eval_score.ts:182` and `:195` are two ends of ONE loop, and the rail repaired both in one
 * change: `:195` was the `?? 'exact'` and it is gone, so it closes, while `:182` is the loop header
 * that walks the overrides, which is unchanged TEXT that moved into `resolveComparisons` and still
 * matches exactly once. The same commit, the same repair, the same function, and one row closes
 * while the other cannot. The reader who trusts the closed count here learns that half of K7
 * landed; the reader who reads the rows learns that all of it did.
 *
 * 48 AFTER D2, AND THE NET IS SEVEN NEW MINUS ONE THAT LEFT, which is worth the sentence because
 * the subtraction looks like a regression and is the opposite. `gate_chain.ts:334` was counted here
 * with `repairedBy: ed1b074`, R7's rename; D2's C5 closed it, so it moves out of this count and
 * into `CLOSED_FLOOR`. A row leaving this set upward is the only direction that is not a loss.
 *
 * The seven it adds are the other half of D2's shape, and each is a different reason a line
 * survived its own repair. `tool_loop.ts:217` is a push that gained a guard, and adding a guard
 * around a line does not move it. `stream_extension.ts:772` is three lines of `break` / `}` /
 * `this.#commit(run)` whose defect was the statement BETWEEN them. `:841` is the trusted lookup
 * KEPT EXACTLY AS IT WAS, because the repair is upstream: the word it indexes with has passed a
 * membership check before the line is reachable. `:850` reads the same text and means something
 * else, since the value in it is sanitized now. `:437` is a correct `if` whose missing arm was the
 * defect. `companion_stream.ts:269` is an unchanged flush whose two halves, the metric and the
 * audit row, both moved. And `:275` is the interlock itself, bounded rather than relocated, with
 * its own declared residual still standing.
 */
const REPAIRED_FLOOR = 48

/** The floor `18-verification.md` puts on a mutant's `why`, applied to a hand row's reason. */
const REASON_FLOOR = 60

/** `true` when the object graph is a row shaped the way the generator writes them. */
function isRow(value) {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof value.location === 'string' &&
    typeof value.anchor === 'string' &&
    (value.status === 'open' || value.status === 'closed') &&
    (value.anchorSource === 'derived' || value.anchorSource === 'hand')
  )
}

/**
 * The six rules over a census and the locations it claims to cover.
 *
 * `readFile` and `commitExists` are injected so the self-test drives every rule with fixtures and no
 * repository, which is rule 11 of `check-evidence-corpus.mjs` applied to this gate's own suite.
 */
export function auditAnchors(census, locations, readFile, commitExists) {
  const problems = []

  if (!Array.isArray(census?.rows)) {
    problems.push('the census has no `rows` array; it is not a census this gate can read')
    return problems
  }

  for (const row of census.rows) {
    if (!isRow(row)) {
      problems.push(`a row is not shaped like one: ${JSON.stringify(row).slice(0, 120)}`)
      continue
    }

    const file = row.location.slice(0, row.location.lastIndexOf(':'))
    let source
    try {
      source = readFile(file)
    } catch {
      problems.push(`${row.location}: rule 1, the file is not readable, so the row claims nothing`)
      continue
    }

    // Rule 1.
    const hits = countOf(normalise(source), row.anchor)
    if (row.status === 'open' && hits !== 1) {
      problems.push(
        `${row.location}: rule 1, an open row's anchor must match exactly once and matches ${hits}. ` +
          (hits === 0
            ? 'Either the code was repaired, in which case the row closes with the commit that did it, or it moved, in which case the row needs re-deriving.'
            : 'An anchor matching twice tests whichever site the runner reaches first, which is a site nobody chose.')
      )
    }
    if (row.status === 'closed' && hits !== 0) {
      problems.push(
        `${row.location}: rule 1, a closed row's anchor must match nothing and matches ${hits}. ` +
          'The code it named is back, so the location is open again and this gate will not say otherwise.'
      )
    }

    // Rule 4.
    if (row.status === 'closed') {
      if (typeof row.closedBy !== 'string' || row.closedBy.length === 0) {
        problems.push(`${row.location}: rule 4, a closed row must name the commit that closed it`)
      } else if (!commitExists(row.closedBy)) {
        problems.push(
          `${row.location}: rule 4, \`closedBy\` names ${row.closedBy}, which this repository does not have`
        )
      }
    }

    // Rule 4, the same question asked of a repair. A row claiming its defect was repaired in
    // place names the commit that did it, and that commit has to exist here: the claim is
    // stronger than the derivation it sits on, since the anchor still matches and only this
    // field says the defect is gone.
    if (typeof row.repairedBy === 'string' && row.repairedBy.length > 0) {
      if (row.status !== 'open') {
        problems.push(
          `${row.location}: rule 4, \`repairedBy\` is for a row whose anchor still matches, and ` +
            `this row is ${row.status}. A closed row names its commit in \`closedBy\`.`
        )
      } else if (!commitExists(row.repairedBy)) {
        problems.push(
          `${row.location}: rule 4, \`repairedBy\` names ${row.repairedBy}, which this repository does not have`
        )
      }
      const reason = typeof row.reason === 'string' ? row.reason.trim() : ''
      if (reason.length < REASON_FLOOR) {
        problems.push(
          `${row.location}: rule 5, a repaired-in-place row's reason is ${reason.length} characters ` +
            `and the floor is ${REASON_FLOOR}. This field is the ONLY thing saying the defect is ` +
            `gone while its line is not, so a reason nobody can read makes the claim unfalsifiable.`
        )
      }
    }

    // Rule 5.
    if (row.anchorSource === 'hand') {
      const reason = typeof row.reason === 'string' ? row.reason.trim() : ''
      if (reason.length < REASON_FLOOR) {
        problems.push(
          `${row.location}: rule 5, a hand row's reason is ${reason.length} characters and the floor is ` +
            `${REASON_FLOOR}. Ten of these rows are judgements, and one recorded in four words is not one.`
        )
      }
    }
  }

  // Rule 2, in both directions.
  const rowKeys = new Set(census.rows.filter(isRow).map((row) => row.location))
  const locKeys = new Set(locations.map((loc) => `${loc.file}:${loc.line}`))
  for (const key of locKeys) {
    if (!rowKeys.has(key)) problems.push(`${key}: rule 2, the vendored 183 name it and no row covers it`)
  }
  for (const key of rowKeys) {
    if (!locKeys.has(key)) problems.push(`${key}: rule 2, a row covers it and the vendored 183 do not name it`)
  }
  const duplicates = census.rows.filter(isRow).length - rowKeys.size
  if (duplicates > 0) problems.push(`rule 2, ${duplicates} location(s) carry more than one row`)

  // Rule 3.
  const rows = census.rows.filter(isRow)
  if (rows.length !== TOTAL) {
    problems.push(
      `rule 3, the census carries ${rows.length} rows and the vendored round has ${TOTAL}. ` +
        'This is equality and not a minimum, because a deleted row is what the rule is for.'
    )
  }
  const closed = rows.filter((row) => row.status === 'closed').length
  if (closed < CLOSED_FLOOR) {
    problems.push(
      `rule 3, ${closed} location(s) are closed and the ratchet stands at ${CLOSED_FLOOR}. ` +
        'A location does not re-open by being edited out of the census; raise or lower the floor in this gate.'
    )
  }

  const repaired = rows.filter(
    (row) => typeof row.repairedBy === 'string' && row.repairedBy.length > 0
  ).length
  if (repaired < REPAIRED_FLOOR) {
    problems.push(
      `rule 3, ${repaired} location(s) are repaired in place and the ratchet stands at ` +
        `${REPAIRED_FLOOR}. A repair does not un-happen by being edited out of the census; raise ` +
        'or lower the floor in this gate, in a diff a reviewer reads.'
    )
  }

  // Rule 6.
  const recomputed = {
    total: rows.length,
    open: rows.filter((row) => row.status === 'open').length,
    closed,
    byHand: rows.filter((row) => row.anchorSource === 'hand').length,
    repaired,
  }
  for (const key of Object.keys(recomputed)) {
    if (census.counts?.[key] !== recomputed[key]) {
      problems.push(
        `rule 6, the header says ${key}=${census.counts?.[key]} and the rows say ${recomputed[key]}. ` +
          'The census was edited by hand, which is the one thing this file may never be.'
      )
    }
  }

  return problems
}

function gitHas(sha) {
  try {
    execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: ROOT, stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

function main() {
  if (!existsSync(ANCHORS)) {
    console.error('check-ai-location-anchors: REFUSING, round1-anchors.json is absent.')
    console.error('')
    console.error('  The work list is the subject every later mutant anchors to. With no census there')
    console.error('  is nothing to hold against the tree, and a guard that passes over no subject is')
    console.error('  the shape this bundle is named after. Birth it:')
    console.error('')
    console.error("    node design/ai-rebuild/build-location-anchors.mjs --corpus 'C:\\multitenancy-package'")
    return 2
  }

  const census = JSON.parse(readFileSync(ANCHORS, 'utf8'))
  const locations = JSON.parse(readFileSync(LOCATIONS, 'utf8'))
  // A ROW'S LOCATION IS THE MEASUREMENT'S ADDRESS AND NOT A PATH ON THIS DISK, and wave 1's move
  // is what separates the two. The 183 were measured against the frozen tree, so a row says
  // `packages/ai/src/isthmus/ai_guard_registry.ts:220` because that is where the defect was found.
  // The rename map says where that file lives now. Doing it here, in the reader, is what keeps the
  // census itself byte-identical across all four move commits: the anchors are code text and the
  // move changes no anchor's text, which was measured over all 183 rows before the first file moved.
  const renames = readRenames(ROOT)
  const cache = new Map()
  const readFile = (file) => {
    if (!cache.has(file)) cache.set(file, readFileSync(join(ROOT, todayPath(file, renames)), 'utf8'))
    return cache.get(file)
  }

  const problems = auditAnchors(census, locations, readFile, gitHas)

  if (problems.length > 0) {
    console.error(`check-ai-location-anchors: ${problems.length} problem(s).`)
    for (const problem of problems) console.error(`  ${problem}`)
    return 1
  }

  const counts = census.counts
  console.log(
    `check-ai-location-anchors: OK, ${counts.total} locations held against the tree ` +
      `(${counts.open} open, ${counts.repaired} of them repaired in place, ${counts.closed} ` +
      `closed, ${counts.byHand} anchored by hand)`
  )
  return 0
}

/* ------------------------------------------------------------------ self-test */

function selfTest() {
  let ran = 0
  let failed = 0
  const check = (name, condition) => {
    ran += 1
    if (!condition) {
      failed += 1
      console.error(`  FAIL ${name}`)
    }
  }

  const row = (over = {}) => ({
    location: 'a.ts:1',
    severity: 'high',
    status: 'open',
    anchorSource: 'derived',
    anchor: 'const target = 1',
    lines: 1,
    ...over,
  })
  const census = (rows) => ({
    counts: {
      total: rows.length,
      open: rows.filter((r) => r.status === 'open').length,
      closed: rows.filter((r) => r.status === 'closed').length,
      byHand: rows.filter((r) => r.anchorSource === 'hand').length,
      repaired: rows.filter((r) => typeof r.repairedBy === 'string' && r.repairedBy.length > 0)
        .length,
    },
    rows,
  })
  const locs = (keys) =>
    keys.map((key) => ({
      file: key.slice(0, key.lastIndexOf(':')),
      line: Number(key.slice(key.lastIndexOf(':') + 1)),
      severity: 'high',
    }))
  const files = (map) => (file) => {
    if (!(file in map)) throw new Error('no fixture')
    return map[file]
  }
  const yes = () => true
  const no = () => false

  // This suite drives the rules with TOTAL and CLOSED_FLOOR as they stand, so every case names the
  // rule it plants rather than the count. Rules 3's two arms are therefore checked by their message.
  const only = (problems, needle) => problems.filter((p) => p.includes(needle))

  // Rule 1: an open anchor must match exactly once.
  {
    const src = { 'a.ts': 'const target = 1\n' }
    const clean = auditAnchors(census([row()]), locs(['a.ts:1']), files(src), yes)
    check('r1 a unique open anchor is silent', only(clean, 'rule 1').length === 0)

    const twice = { 'a.ts': 'const target = 1\nconst target = 1\n' }
    check('r1 twice is a problem', only(auditAnchors(census([row()]), locs(['a.ts:1']), files(twice), yes), 'rule 1').length === 1)

    const gone = { 'a.ts': 'const other = 2\n' }
    const absent = only(auditAnchors(census([row()]), locs(['a.ts:1']), files(gone), yes), 'rule 1')
    check('r1 zero is a problem', absent.length === 1)
    check('r1 zero says how to close it', absent[0].includes('commit that did it'))
  }

  // Rule 1: the anchor is judged with comments stripped, which is the isCarriedReservation case.
  {
    const src = { 'a.ts': '// isCarriedReservation was here\nconst other = 2\n' }
    const closed = row({ status: 'closed', closedBy: 'abc', anchorSource: 'hand', reason: 'x'.repeat(70), anchor: 'isCarriedReservation was here' })
    check(
      'r1 a closed anchor surviving only in a comment stays closed',
      only(auditAnchors(census([closed]), locs(['a.ts:1']), files(src), yes), 'rule 1').length === 0
    )
    const live = { 'a.ts': 'const isCarriedReservation was here = 1\n' }
    check(
      'r1 a closed anchor back in code is a problem',
      only(auditAnchors(census([closed]), locs(['a.ts:1']), files(live), yes), 'rule 1').length === 1
    )
  }

  // Rule 2: both directions.
  {
    const src = { 'a.ts': 'const target = 1\n' }
    const uncovered = auditAnchors(census([row()]), locs(['a.ts:1', 'b.ts:9']), files(src), yes)
    check('r2 an uncovered location is a problem', only(uncovered, 'and no row covers it').length === 1)

    const unknown = auditAnchors(census([row({ location: 'z.ts:4', anchor: 'x' })]), locs(['a.ts:1']), files({ 'z.ts': 'x\n' }), yes)
    check('r2 a row off the list is a problem', only(unknown, 'do not name it').length === 1)

    const dup = auditAnchors(census([row(), row()]), locs(['a.ts:1']), files(src), yes)
    check('r2 two rows for one location is a problem', only(dup, 'more than one row').length === 1)
  }

  // Rule 3: equality on the total, ratchet on the closed count.
  {
    const src = { 'a.ts': 'const target = 1\n' }
    const short = auditAnchors(census([row()]), locs(['a.ts:1']), files(src), yes)
    check('r3 a census under the total is a problem', only(short, `has ${TOTAL}`).length === 1)
    check('r3 and says equality is the point', short.some((p) => p.includes('not a minimum')))
    // BOTH ratchets fire over a one-row census, and the case says so rather than relaxing to an
    // "at least one": the closed count is under its floor and so is the repaired count, and
    // asserting one would have hidden whichever of the two a later edit broke.
    check('r3 both ratchets fire', only(short, 'the ratchet stands at').length === 2)
    check(
      'r3 and the repaired ratchet is one of them',
      only(short, 'repaired in place and the ratchet').length === 1
    )
    check(
      'r3 a census carrying its repaired rows trips only the closed ratchet',
      (() => {
        // The fixture carries exactly `REPAIRED_FLOOR` repaired rows, derived rather than typed,
        // and THAT is the case's subject now. Its first version built ONE row and asserted one
        // ratchet, which was true while the floor was one and false the moment A5's repair moved
        // it to two: the case then reported the repaired ratchet firing as a failure of this
        // assertion rather than as the correct behaviour it is. A fixture that hard-codes a number
        // a ratchet owns measures the fixture.
        const names = Array.from({ length: REPAIRED_FLOOR }, (_, index) => `r${index}.ts`)
        const repaired = names.map((name) => ({
          ...row(),
          location: `${name}:1`,
          repairedBy: 'abc1234',
          reason: 'x'.repeat(REASON_FLOOR),
        }))
        const tree = Object.fromEntries(names.map((name) => [name, 'const target = 1\n']))
        const keys = names.map((name) => `${name}:1`)
        return (
          only(
            auditAnchors(census(repaired), locs(keys), files(tree), yes),
            'the ratchet stands at'
          ).length === 1
        )
      })()
    )
    check(
      'r3 a repaired row naming a commit this repository lacks is a problem',
      (() => {
        const unknownCommit = census([
          { ...row(), repairedBy: 'nope123', reason: 'x'.repeat(REASON_FLOOR) },
        ])
        const no = () => false
        return only(auditAnchors(unknownCommit, locs(['a.ts:1']), files(src), no), 'does not have')
          .length === 1
      })()
    )
    check(
      'r3 a repaired row with a thin reason is a problem, since the field is the only claim',
      (() => {
        const thin = census([{ ...row(), repairedBy: 'abc1234', reason: 'done' }])
        return only(auditAnchors(thin, locs(['a.ts:1']), files(src), yes), 'unfalsifiable').length === 1
      })()
    )
  }

  // Rule 4: a closed row names a commit that exists.
  {
    const gone = { 'a.ts': 'const other = 2\n' }
    const noCommit = row({ status: 'closed', anchorSource: 'hand', reason: 'x'.repeat(70) })
    check('r4 no commit is a problem', only(auditAnchors(census([noCommit]), locs(['a.ts:1']), files(gone), yes), 'rule 4').length === 1)

    const bad = row({ status: 'closed', closedBy: 'deadbee', anchorSource: 'hand', reason: 'x'.repeat(70) })
    const unknown = only(auditAnchors(census([bad]), locs(['a.ts:1']), files(gone), no), 'rule 4')
    check('r4 an unknown commit is a problem', unknown.length === 1)
    check('r4 and names it', unknown[0].includes('deadbee'))

    const good = row({ status: 'closed', closedBy: 'abc1234', anchorSource: 'hand', reason: 'x'.repeat(70) })
    check('r4 a resolvable commit is silent', only(auditAnchors(census([good]), locs(['a.ts:1']), files(gone), yes), 'rule 4').length === 0)
  }

  // Rule 5: a hand row's reason carries weight.
  {
    const src = { 'a.ts': 'const target = 1\n' }
    const thin = row({ anchorSource: 'hand', reason: 'n/a' })
    const out = only(auditAnchors(census([thin]), locs(['a.ts:1']), files(src), yes), 'rule 5')
    check('r5 a thin reason is a problem', out.length === 1)
    check('r5 reports both numbers', out[0].includes('3 characters') && out[0].includes(String(REASON_FLOOR)))

    const missing = row({ anchorSource: 'hand' })
    check('r5 a missing reason is a problem', only(auditAnchors(census([missing]), locs(['a.ts:1']), files(src), yes), 'rule 5').length === 1)

    const derived = row({ anchorSource: 'derived' })
    check('r5 a derived row needs no reason', only(auditAnchors(census([derived]), locs(['a.ts:1']), files(src), yes), 'rule 5').length === 0)
  }

  // Rule 6: the header may not drift from the rows.
  {
    const src = { 'a.ts': 'const target = 1\n' }
    const edited = census([row()])
    edited.counts.open = 99
    const out = only(auditAnchors(edited, locs(['a.ts:1']), files(src), yes), 'rule 6')
    check('r6 an edited header is a problem', out.length === 1)
    check('r6 and says what it means', out[0].includes('edited by hand'))
  }

  // A malformed census is refused rather than skipped.
  {
    check('a census with no rows array is refused', auditAnchors({}, [], files({}), yes).length === 1)
    const junk = auditAnchors(census([{ nope: true }]), [], files({}), yes)
    check('a malformed row is named', junk.some((p) => p.includes('not shaped like one')))

    // ONE FIELD AT A TIME, and the campaign is why. `{ nope: true }` is rejected by all four of
    // isRow's conjuncts at once, so a mutation that deletes any single one of them still fails it and
    // M13 survived. A row missing ONLY its location isolates that conjunct, which is the one the rest
    // of the loop depends on: it is read before anything else and nothing downstream re-checks it.
    const noLocation = { severity: 'high', status: 'open', anchorSource: 'derived', anchor: 'x', lines: 1 }
    const out = auditAnchors(census([noLocation]), [], files({}), yes)
    check('a row missing only its location is named', out.some((p) => p.includes('not shaped like one')))
  }

  console.log(`check-ai-location-anchors self-test: ${ran - failed}/${ran} cases passed`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main) {
  process.exit(process.argv.includes('--self-test') ? selfTest() : main())
}
