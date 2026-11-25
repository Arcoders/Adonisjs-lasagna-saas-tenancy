#!/usr/bin/env node
/**
 * Wave 0's three measurable censuses of the AI satellite, taken before any rebuild code moves.
 *
 * `18-verification.md` section 7 lists ten things that must be instrumented before the rebuild
 * starts, "prerequisites, not follow-ups". Three of them are measurements over this tree and are
 * taken here: item 2, the suite census as a golden; item 4, the untyped-failure census; and item 5,
 * the refusal-code reachability census. Item 1 is the 183 locations, anchored by
 * `build-location-anchors.mjs`. Item 3 is the mutant corpus. Items 6 and 9 cannot be taken in this
 * repository at all and say so in the record rather than quietly reading as done.
 *
 * WHY A CENSUS AND NOT A PARAGRAPH. Each of these three is a sentence somebody could otherwise write
 * from memory, and two of them turned out to be wrong when measured. "A suite that shrinks is a diff
 * someone signs, never a quieter run" is the property, and it needs a committed number to be a
 * property at all.
 *
 * WHAT THE MEASUREMENT CORRECTED, and this is the half worth reading.
 *
 *   - **Item 5's predicted gap is not a quantity.** The document says the trip matrix "is total over
 *     the 51 guard ids, not over the 65 error codes, so there is a 14-code gap at minimum". 14 is 65
 *     minus 51, which subtracts a count of guard ids from a count of error codes. They are different
 *     vocabularies and neither is a subset of the other, so the difference measures nothing. Measured
 *     here: every one of the 65 codes is named by at least one `src` file outside its own declaration,
 *     so the reachability gap in that direction is ZERO, and 5 codes are named by no spec at all.
 *     That is the real number and it is a fifth of the predicted one.
 *   - **Item 4's subject is wider than a 500.** There is no explicit `.status(500)` anywhere in
 *     `packages/ai/src`, and a census that stopped there would have reported a clean sheet. The actual
 *     subject is criterion 5(a)'s own sentence, "every failure leaving an AI route carries one of the
 *     65 error codes with a status the package chose", and measured against THAT there are six
 *     responses whose `error` literal is not one of the 65. `STATUS_BY_CODE` is a total
 *     `Record<AIErrorCode, number>`, so a real code cannot lack a status; what it cannot do is stop a
 *     route answering with a string that was never a code.
 *   - **Item 2 needed no correction.** All ten tier counts reproduce the frozen census at `e861abd`
 *     exactly, 295 spec files over 91 security, 104 behavior, 49 architecture, 23 resilience, 10
 *     isolation, 5 performance and 13 integration. The carry preserved the suite's shape to the file.
 *
 * ITEM 7 IS NOT SEPARABLE FROM ITEM 3, which is a finding rather than an omission. It asks for a
 * guard-to-pattern crosswalk so that "a lot already exists and must not be rebuilt" becomes a table
 * with a count. The count is here: 20 `check-ai-*` scanners exporting 24 pure auditors, and 51
 * runtime guard ids of which every single one has an emit site outside the registry. The MAPPING is
 * not derivable, and not because it is hard: the scanners' corpora are nearly identical, each taking
 * `packages/ai/src` whole at 165 to 169 files, so "which scanner covers this file" is uniform and
 * tells a reader nothing. What item 7 actually wants is which scanner's SUBJECT is a given pattern's
 * defect, which is 97 judgements that only a plant can confirm, and that is the corpus's `caughtBy`
 * field. Writing it here as a derived table would be a claim dressed as a measurement.
 *
 * THE HARVESTED HALF IS DATED AND ATTRIBUTED RATHER THAN HELD, and the line between the two is where
 * this instrument stops being able to check itself. Spec FILES, error codes and guard ids are read
 * off the tree, so `--check` holds them strictly and in both directions. Test CASE counts come from
 * the runners, which take minutes, so they are recorded with the command that produced them and the
 * commit they were taken at, and the gate resolves that commit rather than re-deriving the number. A
 * stale harvest is therefore visible and not refused, which is said here instead of implied.
 *
 * Run:  node design/ai-rebuild/build-wave0-census.mjs
 *       node design/ai-rebuild/build-wave0-census.mjs --check
 *       node design/ai-rebuild/build-wave0-census.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

import { stripComments } from '../sol-build/carry-readers.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..')
const OUTPUT = join(HERE, 'wave0-census.json')

/** Where the 65 codes are declared, and the one file a code naming itself does not count as a use. */
export const EXCEPTION_MODULE = 'packages/ai/src/runtime/ai_exception.ts'

/** Where the 51 runtime guard ids are declared, on the same footing. */
export const GUARD_REGISTRY_MODULE = 'packages/ai/src/guards/ai_guard_registry.ts'

/**
 * The test-case counts, harvested from the runners rather than typed.
 *
 * Raising or lowering one is the diff somebody signs, which is criterion 1(a)'s whole point.
 *
 * `atSpecFiles` IS THE STALENESS CHECK AND IT REPLACED A WORSE ONE OF MINE. The first version carried
 * the commit the harvest was run at and had `--check` resolve it with `git cat-file`, so "this run
 * happened" was checked rather than asserted. That cannot work, and the commit that added the token
 * settle choke's spec is the proof: a commit which changes the suite has to record counts from its
 * own tree, whose hash does not exist yet, so the field would name the parent while carrying numbers
 * the parent does not produce. Checkable and wrong. What is actually derivable is the spec-file count
 * the harvest saw, held against the count this run derives, so a harvest that has fallen behind the
 * suite is REPORTED rather than attested. Staleness is printed and not refused, because a test-case
 * count takes minutes to re-derive and a gate that demanded one on every run would be skipped.
 */
export const HARVEST = {
  command: 'npm test  and  npm run test:satellites',
  takenAt: '2026-11-25',
  atSpecFiles: 368,
  sol: { tests: 809, passed: 804, failedByDeclaredFloor: 5 },
  // 2548 after T10, and `atSpecFiles` did NOT move with it, because T10's seven cases
  // landed in a spec file that already existed. So the staleness check this field exists
  // for could not have reported this one: a harvest can fall behind the suite without
  // falling behind the file count, which is worth knowing before trusting a green run.
  //
  // 2570 after G3, and this time the file count DID move, by the two spec files that rail
  // added: `ai_capability_decidability_is_declared.spec.ts` in the contracts tier and
  // `behavior_ai_generated_control_reads_params.spec.ts` in the behaviour tier. The second
  // of those exists because G3's own witness, as `10-compliance-erasure.md` specifies it,
  // was an amendment to a spec in the `docs` tier that `bin/test.ts` does not run, so the
  // plant for that defect survived the whole suite. sol is unchanged at its declared floor
  // of five, re-measured rather than carried forward.
  // 2602 after D7-I2's dlp slice, over one new spec file in the security tier,
  // `security_output_dlp_action_is_attested.spec.ts`. Its seven cases are the slice's
  // witnesses and three of them are the oracles two plants were watched against: the
  // decider ignoring the required action, and the posture asserting `block` over
  // whatever the host configured. sol and the three minimal satellites were re-measured
  // rather than carried forward, and sol is at its declared floor of five with the same
  // five names.
  // 2683 after D6, over SIX new spec files and eighty-one cases across six rails, re-measured
  // here rather than carried forward. The two worth naming are witnesses that only exist
  // because a plant survived: `resilience_ai_audit_anchor_failures_observable.spec.ts`, whose
  // first plant proved that the carried `behavior_ai_audit_anchor_best_effort.spec.ts` is INERT,
  // which A6 predicted in prose and nobody had measured, and
  // `security_ai_audit_above_head_real_pg.spec.ts`, which reads a replication row ahead of the
  // chain head on a real cluster rather than against a fake that cannot have one. sol is at its
  // declared floor of five with the same five names.
  // 2699 after A7, over two new spec files: the scheme's own behaviour spec and
  // `isolation_principal_hash_differs_across_tenants.spec.ts`, which A7 names. Both re-measured
  // rather than carried forward, and sol is at its declared floor of five with the same names.
  // 2716 after W2, over two new spec files: the single-sourcing boundary rule and
  // security_vendor_4xx_never_opens_the_circuit.spec.ts, which exists because the ternary plant
  // survived 2703 tests with the classifier already in place. sol is at its declared floor of
  // five with the same five names.
  // 2722 after W3, over two new spec files: the admission boundary rule and the vendor-4xx
  // witness W2 owed. sol is at its declared floor of five with the same five names.
  // 2728 after W4, over ONE new spec file,
  // `resilience_residency_resolver_deadline.spec.ts`, which the invariant says could not have
  // existed before the rail: a never-settling resolver awaited bare holds the runner open until
  // the suite times out, so there was nothing to assert against. Its six cases are the whole
  // movement; the rest of W4 re-pointed existing specs rather than adding any. sol is at its
  // declared floor of five with the same five names.
  // 2735 after W6, over one new spec file,
  // `contracts_ai_route_criteria_documented.spec.ts`, plus two cases added to the router
  // behaviour spec. The contracts tier RUNS, which is why W6's documentation witness is there
  // and not in the `docs` tier this runner names out. sol is at its declared floor of five with
  // the same five names.
  // 2741 after W5, over SIX new cases and NO new spec file, which `atSpecFiles` cannot see: the
  // staleness check is a file count, so cases added to an existing spec move the harvested total
  // and leave the guard silent. Re-measured by hand here rather than left stale, because a number
  // nobody re-reads is the thing this repository keeps finding. sol is at its declared floor of
  // five with the same five names.
  // 2745 after W7, over one new spec file, `security_provider_refuses_an_empty_model.spec.ts`,
  // plus two cases in the re-route spec, which is the only place in the suite where the whole
  // routing path is observable. sol is at its declared floor of five with the same five names.
  // 2754 after W8, over one new spec file, `behavior_doctor_reports_an_empty_population.spec.ts`,
  // plus four cases in the stop-reason spec. That closes D1: thirteen rails to go in the bundle
  // and eight of this one landed. sol is at its declared floor of five with the same five names.
  // 2770 after D9-I1, its closing round and D9-I6, over four new spec files: the whole-number
  // predicate's witness, the cancelled-run witness, and sol's two cases for the write tier and the
  // shared-tier predicate, which land in sol's own suite rather than this count. sol moves to 809
  // and is at its declared floor of five with the same five names. The round is the reason this
  // number moved twice: eight of the cases it added exist because a lens reproduced a defect no
  // tier here could see, and four of those drive hosts the suite had no shape for.
  // 2774 after N2, over one new spec file, `ai_idempotency_code_space_closed.spec.ts`, whose four
  // cases are the code space held in both directions plus the clause that keeps a numeric duration
  // out of `bumpEpoch`. sol is unchanged at 809 and at its declared floor of five.
  // 2779 after N4, over one new spec file, `security_idempotency_header_validated_before_eligibility.spec.ts`,
  // whose five cases are the four cells plus the null arm. sol is unchanged at 809 and at its
  // declared floor of five.
  // 2783 after N5, over one new spec file, `behavior_semantic_index_rows_do_not_outlive_answers.spec.ts`,
  // whose four cases are the ring's length, one row's deadline across a later write, the drop on
  // read, and the single call that writes both. sol unchanged at 809 and at its floor of five.
  // 2787 after N7, over one new spec file, `behavior_metric_sink_swallows_a_rejecting_backend.spec.ts`,
  // whose four cases are the rejection, the synchronous throw, the healthy null arm and the brand.
  // Two cases in `behavior_ai_metric_families.spec.ts` were INVERTED rather than added, because they
  // asserted the transparent contract this rail replaces. sol unchanged at 809 and at its floor.
  // 2792 after N8, over one new spec file, `behavior_ingestion_status_narrows_every_count.spec.ts`,
  // whose five cases are the four counts a status endpoint hands a client plus the arm that refuses a
  // fractional one. That is seven of D9's eight rails landed; N3 is the last and ships in its own
  // release, which `FIXORDER.md` puts there for a rollback reason and not a correctness one. sol
  // unchanged at 809 and at its declared floor of five, re-measured here with the five names read
  // rather than carried forward.
  // 2796 after N3's PREREQUISITE, the dual-address hold read, over one new spec file,
  // `behavior_idempotency_hold_reads_both_addresses.spec.ts`. Its four cases are the fallback being
  // inert while the two mints agree, the next binary finding what the previous one wrote, the replay
  // path never paying for the migration, and the one that needed asserting rather than assuming: an
  // outage on the current address refuses instead of falling through to the v1 address, where a
  // fallthrough would have SUCCEEDED and looked correct. sol unchanged at 809 and at its floor of
  // five.
  // 2800 after N3, which CLOSES D9, over one new spec file,
  // `security_idempotency_key_preimage_is_injective.spec.ts`. Its four cases are the newline in the
  // principal borrowing the session segment, the absent session against the empty one, a pairwise
  // property over a hostile corpus of 110 scopes, and the same property over `operationMac`, whose
  // canonical array is the construct `entryKey` was routed onto. Nothing else in the suite moved
  // although EVERY stored address did, which is the measurement worth keeping: no spec pinned a
  // literal key value. sol unchanged at 809 and at its floor of five.
  // 2802 after P6's PREREQUISITE, the honest host-redis binding, over one new spec file,
  // `contracts_host_redis_binding_is_checked.spec.ts`. Its two cases are the type-only import
  // still being type-only and the seam declaring no variadic `set`; the half that actually
  // prevents the regression is a pair of compile-time assertions in the same file, which no test
  // count can see and `npm run typecheck` is the gate for. **THIS NUMBER WAS STALE FOR ONE
  // COMMIT and the reason is the note it proves**: the design gates were run while that spec was
  // still UNTRACKED, so `git ls-files` did not list it, the census derived 336 against a
  // committed 336, and the gate was green over a suite that already had 337 files. `d83ce9f`
  // should have carried this bump and did not; it is fixed forward here rather than amended,
  // because the measurement is more useful recorded than hidden. `git add` before running a
  // census, every time. sol unchanged at 809 and at its declared floor of five.
  // 2808 after P6's second half, over one new spec file,
  // `resilience_companion_bus_double_matches_binding.spec.ts`. Its six cases are the first
  // RUNNABLE behavioural witness this package has had for D8-I6, and they exist because the one
  // the bundle specifies cannot run here: P6's mutant (a) lives in the integration tier, and
  // `bin/test.integration.ts` refuses with exit 2 because sol carried the unit half of the
  // satellite test kit and not the stack half. Two of the six are the pair that replaces it one
  // layer down and instantly, the manager double dropping a third argument in silence against the
  // connection double honouring it, because the end-to-end negative costs five seconds of every
  // run and the brand makes that binding a compile error anyway. sol unchanged at 809 and at its
  // declared floor of five.
  // 2835 after P4, over THREE new spec files:
  // `behavior_companion_attach_refusals_are_counted.spec.ts`, whose eighteen cases are a table over
  // every function that raises a companion refusal plus the case holding that table total against
  // the source in both directions; `security_companion_rate_limit_writes_no_row.spec.ts`, whose five
  // cases prove the no-audit property survived the exit unification as a table entry rather than as
  // the position of a `return`; and `security_companion_refusal_names_its_session.spec.ts`, whose
  // four cases are the subject riding on the refusal instead of in an ambient `let`. The eighteen
  // are a table and not eighteen hand-written cases on purpose: the repair does not add seven
  // emissions, it moves the decision into one exit, so a spec asserting seven lines would have
  // described the controller rather than the mechanism. sol unchanged at 809 and at its declared
  // floor of five, with the five names read rather than carried forward.
  // 2840 after K5, over ONE new spec file,
  // `security_anonymous_route_never_broadcasts.spec.ts`, plus one case in the emission matrix
  // that REPLACED a hand-named flood. The four new cases are the flood through an armed prologue,
  // the control showing the same guard is as loud as ever outside one, the post-fence guard that
  // proves the scope ENDS, and the precondition case: with no rate-limit policy the limiter trips
  // nothing, so a spec written without a real one would assert the absence of an event that was
  // never going to happen. The matrix's replacement case is a reach CENSUS held in both
  // directions against a two-branch drive, since a refusing limiter stops the prologue before the
  // token is claimed and one configuration cannot reach both guards. sol unchanged at 809 and at
  // its declared floor of five.
  // 2842 after P2, over NO new spec file and two cases in the emission matrix, which
  // `atSpecFiles` cannot see: the staleness check is a file count, so cases added to an existing
  // spec move the harvested total and leave the guard silent. Re-measured by hand here rather
  // than left stale. The two are P2's own mutants read as witnesses, the anonymous op's flood
  // against a total audience record and the payload guard's flood against a registry entry, and
  // the second drives LEGITIMATE handoffs rather than an attacker because that is the case the
  // entry exists for. Two of K5's four cases were CORRECTED rather than added, since P2 suppresses
  // the emission one of them used as a control and the guard the other read as post-fence. sol
  // unchanged at 809 and at its declared floor of five.
  // 2872 after D8-I5 and D8-I1, over FIVE new spec files and a rewrite, re-measured here rather
  // than carried forward. P5 added `behavior_companion_payload_boundary.spec.ts`, whose five cases
  // assert the base64 bound as ARITHMETIC over nine configured bounds rather than over the three
  // sizes a case happens to post, and `behavior_ai_companion_check.spec.ts`, whose six cases pin a
  // doctor row that used to print the words "the default". P1 added
  // `contracts_companion_deps_require_a_limiter.spec.ts`,
  // `ai_companion_bounds_have_consumers.spec.ts` and `behavior_companion_config_bounds.spec.ts`,
  // and the last of those is the one worth naming: `assertCompanionConfig` had NO spec at all, so
  // its unknown-key refusal, its five bounded integers and the cross-field rule refusing a token
  // that outlives its session were all reachable only by a host writing the wrong config. A search
  // of the whole tree for that refusal's message found nothing.
  // `security_companion_handoff_is_bounded.spec.ts` is REWRITTEN rather than extended, announced
  // in its commit and in its carry row: it asserted the inverse of the property, requiring the
  // bucket key to contain the session id under the message "neither of which the caller picks",
  // and the session id arrives in a request header. sol unchanged at 809 and at its floor of five.
  // 2881 after D8-I3, which CLOSES D8, over TWO new spec files and five cases added to existing
  // ones, re-measured here rather than carried forward.
  // `security_companion_refused_attach_writes_nothing.spec.ts` is the witness P3 names: it counts
  // string keys across an at-cap refusal, and it could not have existed before the identity split,
  // because the cap's member was the session id and a refused attach had therefore already written
  // the record and minted the token by the time the cap answered.
  // `security_companion_attach_is_rate_bounded.spec.ts` is the attach's own window, and its second
  // case is the one that matters: the bucket key is a MAC over the tenant and the principal, which
  // is the difference between this bound and the handoff's per-session one that P1 records as a
  // residue because a caller can rotate the header it is keyed on.
  // THE FOUR ADDED CASES ARE WHERE THE MECHANISM SHOWS, and two of them are in files that were
  // green over the defect for the life of the feature. `performance_companion_stream_cap_holds.spec.ts`
  // gains "two concurrent attaches presenting the same handle are not one stream", and every case
  // that file already had passes DISTINCT members, the one labelled ANTI-INERT included, so none of
  // them could go red when the member stopped identifying the attach. `behavior_companion_config_bounds.spec.ts`
  // gains the attach rate's bound and the argued ABSENCE of a cross-field rule against the stream
  // cap, asserted so a future author has to come past it rather than infer it. The fifth added case
  // is the one no document named: a resume that refuses after the admission has been taken gives
  // the slot back, because the new order holds a slot on a path the runner's own `finally` never
  // reaches. sol unchanged at 809 and at its declared floor of five, with the five names read
  // rather than carried forward.
  // ONE CASE IN THIS SUITE IS LOAD-SENSITIVE AND IT IS NOT THIS RAIL'S, measured here because a
  // count is where somebody will meet it: "iban-mod97 keeps a running remainder rather than
  // re-folding per candidate" in `security_output_dlp_detectors.spec.ts` asserts that twice the
  // shipped scan's wall-clock stays under a reference shape's, and it failed once during this rail
  // at 810ms against 488ms while two other suites were running, then passed on an idle machine. A
  // relative timing assertion measures the machine as well as the code.
  // 2887 after X3, over NO new spec file and six cases in three existing ones, which
  // `atSpecFiles` cannot see: the staleness check is a file count, so cases added to an existing
  // spec move the harvested total and leave the guard silent. Re-measured by hand here rather
  // than left stale, which is the third rail in a row to need that note. One of the six is a
  // case added BESIDE an inert one rather than replacing it, and keeping both is what measures
  // the inertness: with X3's `break` planted, `a client that hangs up does not buy a re-ask
  // nobody will read` passes and `a liveness abort between attempts is an abort, not a schema
  // refusal` fails, so the old case's blindness is observed instead of argued. sol unchanged at
  // 809 and at its declared floor of five, with the five names read rather than carried forward.
  // 2895 after X4, again over NO new spec file and eight cases in four existing ones, so
  // `atSpecFiles` cannot see this rail either and the AI total is re-measured by hand. Two of the
  // eight replace nothing and repair two cases the design had filed as INERT: `stops rather than
  // following a self-referential schema forever` tests `auditExactness`'s own `MAX_AUDIT_DEPTH`
  // and says nothing about the unbounded walk two functions below it, and `drops dangerous keys
  // at every level, arrays included` exercised `deepSanitize` with no depth case at all. Both
  // stayed green with the `RangeError` shipped. The depth cases are TWO because the array arm is
  // the one `.map` left broken, and a third asserts the direction that matters more: the freeze
  // walk sharing one counter from one root cannot refuse what validation accepted, which is the
  // case that fails under two counters while every other one passes. sol unchanged at 809 and at
  // its declared floor of five, with the five names read rather than carried forward.
  // 2901 after X2, over no new spec file again and six cases net across three existing ones, so
  // `atSpecFiles` cannot see this rail either. The net hides a REWRITE rather than additions:
  // `behavior_host_deadline.spec.ts` imported the two halves X2 made module-private, so all
  // thirteen of its cases were re-driven through `runHostCallback`, which hands `work` the
  // composed signal and therefore lets a test capture it and assert on it exactly as a host does.
  // Every property survived and three were added, the sharpest being the ORDERING: a throw must
  // be classified before `dispose` aborts the child, which was a comment repeated at four call
  // sites and is a case now. Three OTHER specs were corrected rather than added, in three
  // different files, each named for the property this rail makes true while asserting the
  // half-measure its own title denies. sol unchanged at 809 and at its declared floor of five.
  // 2907 after X6, over no new spec file for the fifth rail running, so `atSpecFiles` cannot see
  // this one either and the AI total is re-measured by hand. Four of the six are the two new
  // guard ids' matrix recipes, which the emission matrix drives as two cases each; the other two
  // are the boot relations, and one of them exists to assert a DOCUMENTATION BREAK where somebody
  // reads it: `MAX_AI_MAX_EXTRACT_CHARS` falls from 262_144 to 87_040, because as an independent
  // literal it advertised a maximum the package's own idempotency store could not hold. It is
  // pinned as a literal and not against the constant on purpose, since a spec that reads the
  // constant cannot tell anybody the published figure moved. sol unchanged at 809 and at its
  // declared floor of five, with the five names read rather than carried forward.
  // 2908 after X1, over no new spec file for the SIXTH rail running, which is now a fact about
  // this rail rather than a coincidence: D3's invariants are nearly all re-statements of
  // behaviour the package already had witnesses for, so the work is making an existing case
  // assert the right thing rather than adding a case. The one net addition is the half of
  // `behavior_extraction_redaction_reaches_the_answer` that could not exist before, the CACHED
  // idempotency entry carrying the mask, because a mask that reaches the 200 body and not the
  // cache comes off on the retry and nothing in this package could reach the cache from the
  // output gate. Twelve other specs were corrected rather than added. Two of those were found
  // BY this rail and are nobody's invariant: `security_audit_seam_extraction_non_pii_fields` and
  // `security_router_provider_allowlist` each wrote their spine's option type out by hand, so
  // they kept compiling against a signature that no longer exists and failed at RUNTIME, the
  // second and third instances of a class the extract controller's own spec already documents.
  // sol unchanged at 809 and at its declared floor of five, with the five names read rather than
  // carried forward.
  // 2915 after X7, over no new spec file for the SEVENTH rail running, which is now simply what
  // D3 is: its invariants are re-statements of behaviour the package already had witnesses for,
  // so the work is making an existing case assert the right thing. Seven cases net, and three of
  // them exist because the suite was asserting the DEFECT. `behavior_reference_gate.spec.ts`'s
  // "a field the answer left out contributes nothing" pinned
  // `collectReferences(schema, { po: '' })` as contributing nothing, which is a field the answer
  // DID carry, so the spec was the reason the empty-identifier hole survived three waves; it is
  // rewritten with the third state and two arm cases beside it. `behavior_one_shot_drain`'s
  // dispose case asserted the OPPOSITE of what the repair makes true, since the request arm
  // deliberately releases no latch it does not own. And `behavior_ai_config.spec.ts` gains the
  // `documents` refusal, where nothing anywhere had driven that block's validation: its only
  // cases live in the integration tier this runner does not run. sol unchanged at 809 and at its
  // declared floor of five, with the five names read rather than carried forward.
  // 2921 after X5, over ONE new spec file, `contracts_ai_caller_model_bounded.spec.ts`, which
  // exists because nothing anywhere drove the rule it replaces. All four controllers carried the
  // same unbounded model check, the parse functions are module-private, and no behavioural case
  // ever sent a bad `model`, so four copies of one rule were unobserved as well as wrong. Its
  // four cases hold the rule and its DERIVATION from the audit column width; the two added to
  // `behavior_extract_controller.spec.ts` hold one surface end to end, since the parsers cannot be
  // called from a spec and the scan is what holds the other five. The foreign-literal positions
  // in this census moved with no literal changing, because the one-line import X5 adds to
  // `ai_embed_controller.ts` shifted them: the census records where a literal is, and that is a
  // position, not a fact about the code. sol unchanged at 809 and at its declared floor of five.
  // 2932 after X8, which CLOSES D3, over one new spec file, `contracts_ai_call_hold_scope.spec.ts`.
  // Its four cases hold the hold's ARITHMETIC: round one is the whole aggregate so no existing
  // caller's budget moves, the hold decreases as the rounds are used up, a round outside the plan
  // clamps toward over-reserving, and it RE-ESTIMATES rather than apportioning, which is driven in
  // both carry configurations because with no carry the apportionment happens to be right and a
  // single case would have passed for the wrong reason.
  //
  // The other seven are corrections, and five of them are the rail finding its own blind spots.
  // One case in `behavior_extract_controller.spec.ts` exists because the PLANT SURVIVED: pinning
  // the controller at the shipped over-hold left all 2925 cases green, since the arithmetic had a
  // spec and nothing proved the controller passes its attempt number. Four in
  // `security_ai_cost_reserve_ordering.spec.ts` failed at RUNTIME, because an `as never` at every
  // call site of its options helper had been swallowing two signature changes: X8's required
  // `hold` and, found by annotating that helper's return type, X1's `MeasuredFragment` gate. sol
  // unchanged at 809 and at its declared floor of five.
  // 2945 after D7-I1, which CLOSES D7, over TWO new spec files and thirteen cases, both of them
  // first specs rather than additions: `behavior_ai_audit_replication_control.spec.ts`, because no
  // spec in the suite imported that control at all while it wrote `offsiteReplication: false` into
  // the posture it attested from, and `behavior_ai_compliance_check.spec.ts`, which is the AI
  // compliance doctor check's first spec of any kind. Two of the thirteen are REWRITES rather than
  // additions and they are the ones worth the line: the parity case in
  // `behavior_extraction_dlp_posture_capability.spec.ts` asserted `inspectBody: true` as inspected
  // with no detector configured anywhere, so it held the defect as the contract, and it was watched
  // failing against the shipped derivation planted back. sol unchanged at 809 and at its declared
  // floor of five with the same five names, re-measured rather than carried forward.
  // 2981 after M3, over ONE new spec file, `behavior_image_fault_attribution.spec.ts`, whose
  // thirty-six cases are a table over the whole closed refusal vocabulary. It exists because the
  // suite asserted every REASON this rail answers with and never once the CLASSIFICATION, which is
  // where the defect was: `behavior_image_prepare.spec.ts`'s preparer-without-dimensions case pins
  // the reason and says nothing about the 400 a client was handed for a picture it sent correctly.
  // Three of the seventeen codes have no producer until M1 and M2 land, and their rows carry the
  // reason rather than a skip, because a code in the vocabulary that nothing can produce is a real
  // state of this rail mid-fix-order. ONE CASE IS A REWRITE: the same preparer case now asserts
  // `preparer_declared_no_dimensions`, which is the rename, and the two plants that matter were
  // watched against the new file rather than that one, the rename reverted and `request_aborted`
  // re-mapped to the host seam. sol unchanged at 809 and at its declared floor of five with the
  // same five names, re-measured rather than carried forward.
  // 2983 after M4, over NO new spec file and two cases in the emission matrix, which is the shape
  // `atSpecFiles` cannot see and which the staleness check therefore cannot report. The two are
  // forced rather than written: `TRIP_MATRIX` is `Record<AiGuardId, TripRecipe>`, so
  // `guard.ai_image_refused` was a typecheck failure until it had a recipe, and the typecheck
  // naming the missing key is this rail's cheapest mechanism. `runtimeGuards.declared` moves 62 to
  // 63 and that is the number worth reading: before M4 the image rail had NO counter at all, and
  // the control grep is in the registry row. WHAT THIS COUNT STILL CANNOT SEE is the two gates M4's
  // own guard list names, `ai_runbook_covers_guards.spec.ts` and
  // `ai_guard_catalogue_documented.spec.ts`: both are in the `docs` tier that `bin/test.ts` names
  // out, so a new guard id reaches neither, which is the same absence G3's inert witness measured.
  // sol unchanged at 809 and at its declared floor of five with the same five names.
  // 2994 after M1, which closes the last of D11's four, over TWO new spec files and eight cases
  // added or re-pointed. `security_prepared_set_rebounds_both_dimensions.spec.ts` exists for a
  // property no existing case could express: its five cases assert the POSITION of the refusal,
  // four images at a per-image cap refusing at the THIRD, because the sibling spec can only
  // observe that a set over budget is refused and an end-of-loop total answers that identically.
  // `resilience_cost_gate_refuses_an_unrepresentable_estimate.spec.ts` is the safe-integer arm,
  // and its third case asserts in code what the clause's docblock says in prose, that past the
  // frontier two different integers are one value.
  // THREE OF THE WITNESSES FOUND DEFECTS IN THEMSELVES RATHER THAN IN THE RAIL, and the brand's
  // own mint was one of them: `{ ...image, [ADMITTED_IMAGE]: 'admitted' }` typechecks and throws
  // `ReferenceError` on the first request, because `declare const` gives the symbol no runtime
  // value. Five cases said so, which is the argument for landing a brand with a run and not with
  // a typecheck. sol unchanged at 809 and at its declared floor of five with the same five names.
  // 2996, AND THE CORRECTION IS THE NOTE. M1's commit measured 2994 and landed 2996: the last two
  // cases of that rail went into `ai_invariant_14_content_projection.spec.ts` AFTER the suite had
  // been read, because `npm run check` then went red on `check-ai-invariant-14.mjs` over a type
  // annotation and the widening it needed arrived with its two cases. `atSpecFiles` could not see
  // it either, both cases landing in a file that already existed. Fixed forward here rather than
  // hidden, which is the posture P6's own stale harvest set: the measurement is more useful
  // recorded than quiet. Read the run and not the row.
  // 2999 after M2, which CLOSES D11, over no new spec file and three cases in
  // `behavior_image_prepare.spec.ts`, so `atSpecFiles` cannot see this rail either. The three are
  // the whole invariant: a preparer declaring 100,000 square against a 512 by 384 fixture refuses
  // with `preparer_geometry_mismatch`; the SAME case still refuses with a host signature
  // registered over the PNG magic, which is the disarm the first design had no answer to and which
  // the second pass against the built-in table alone defeats; and a real format outside that table
  // stays `unmeasurable` with its declaration standing, which is the residue M2 declares rather
  // than hides. Their neighbour, "a well-behaved preparer wins over the header", is this wave's
  // regression guard and stayed green throughout: it declares 512 by 384 against a 512 by 384
  // fixture, so it is structurally incapable of exhibiting the defect while its TITLE asserts the
  // trust that was the bug. sol unchanged at 809 and at its declared floor of five.
  // 3022 after B3, and `atSpecFiles` CAN see this rail, which makes it the exception worth
  // naming: the staleness check is a file count and B3 is the first rail in six to land a new
  // spec file, `ai_invariant_d10_i3_config_keys.spec.ts`, so the gate went red by itself instead
  // of needing the total re-measured by hand. The twenty-three cases are ten in that file, twelve
  // in the rewritten `ai_config_keys_match_interface.spec.ts` and one in
  // `behavior_ai_cost_config.spec.ts`. The twelve are the ones to read: the shipped group had
  // three cases over one hand list and a fourth asserting the parse ran over a real interface,
  // and the rewrite splits the inheritance half out BY NAME, one case per inherited field, over
  // both of the package's two `extends` instances. That split is the whole point. The reader the
  // old group used stops at `node.members`, so the `embedding` list it would have produced omits
  // `apiKey`, which is required, and a walk against it refuses every valid embedding config while
  // a guard diffing the generated file against a fresh run of the same parse reads green. Writing
  // a second heritage-resolving reader in the spec would have reproduced that exactly, the two
  // agreeing because they implement the same algorithm, which is why the naive reader is kept and
  // confined to interfaces with no heritage clause and refuses outright on one that has it.
  // sol unchanged at 809 and at its declared floor of five with the same five names.
  // 3031 after B1, over ONE new spec file, `behavior_image_signature_clause.spec.ts`, so
  // `atSpecFiles` sees this rail too. The nine cases are six in that file, two in
  // `behavior_provider_circuit_config.spec.ts` and one in `behavior_ai_config.spec.ts`, and the
  // six are the ones to read: they are the parity between the boot validator and the matcher,
  // driven from both ends. The two modules each decided whether a host's image-signature clause
  // was usable and they disagreed, so `hex: '  '` passed the validator's regex (whitespace is in
  // the character class) and its even-length test (zero is even) and was then refused by the
  // matcher. A host's signature booted clean, read as configured in every report, and identified
  // no file ever. The second group drives `matchImageSignature` rather than a copy of the rule,
  // because the invariant is not that the test exists but that there is no second place it could
  // be missing from. TWENTY-SIX ASSERTIONS IN TWO SPECS ALSO MOVED, and none of them is a case:
  // B1 replaced four admission helpers with one, so a bound that said "must be an integer between
  // 1 and N" now says "must be a positive integer <= N" from the single helper, and the field
  // name stays in every regex because what each case is about is which knob was refused.
  // sol unchanged at 809 and at its declared floor of five with the same five names.
  // 3060 after B2 and Q3, which `FIXORDER.md` marks as one change rather than two, over TWO new
  // spec files: `behavior_retrieval_limit.spec.ts` and
  // `behavior_ai_semantic_cache_check.spec.ts`. Nineteen cases, and three of them are the rail
  // rather than its packaging.
  //
  // The eight in the resolver's file exist because the clamp was written TWICE and both copies
  // clamped the branch the client named and left the fallback alone, so `{ maxLimit: 5 }` with
  // `defaultLimit` unset served the resolved default of 8 to every request that asked for
  // nothing, on both paths. Its group docblock carries the sentence the invariant insists on:
  // the spec constructs the resolver's arguments DIRECTLY and does not go through
  // `assertAiConfig`, because a pure resolver is specified over its whole input domain and not
  // over the domain boot admits. That is not style. Boot refuses the self-contradictory pair now,
  // so a later simplification routing these through `assertAiConfig` would make it
  // unconstructible and quietly delete the only thing that kills the unclamped-fallback mutant.
  //
  // THE ONE TO READ IS IN A FILE THAT ALREADY EXISTED and `atSpecFiles` cannot see it. The case
  // in `behavior_chat_semantic_near_hit.spec.ts` titled "a deployment with no embeddings wired
  // degrades to the exact tier" is the double-count configuration and it could not see it: it
  // asserted two answers and no refusal, which was true, and wired no metric sink. Planted, it
  // reports FOUR misses for two requests. The exact tier reported one because
  // `willTrySimilarity` was false with no retrieval service, and the similarity method reported
  // one on its way out because the CALL SITE never checked that service, so the method's own
  // docblock calling that arm unreachable was false. The fix-order row expected B2's refusal to
  // make this latent; `acknowledgeInertSimilarityTier` admits exactly that posture on purpose, so
  // the configuration stayed reachable and the gate had to move in the same change.
  //
  // Twenty-six assertions across nine carried specs also moved and not one input did: the brand
  // on `search`'s `opts.limit` makes a raw number a compile error, so every fixture reaches the
  // one mint. sol unchanged at 809 and at its declared floor of five with the same five names.
  // 3064 AND NOT 3060, corrected by hand in the census commit, which is what `atSpecFiles` cannot
  // see: four cases landed in `behavior_ai_config.spec.ts`, a file that already existed, so the
  // staleness check stayed green over a stale total. They are there because the corpus row for
  // the ordering relation named a case in that file which did not exist: the ticket was written
  // from the invariant's own mutant list rather than from a spec, the arm was planted, and the
  // run came back GREEN. That is the honesty bound's whole subject met inside the commit meant to
  // be honouring it, and the four cases plus the group docblock recording it are the repair.
  // 3082 after D10's SECOND HALF, which closes D10, over ONE new spec file and eighteen cases
  // across four rails. `atSpecFiles` moves by one, `ai_guard_reasons_are_declared.spec.ts` in the
  // contracts tier, and cannot see the other fourteen: five went into the mount-refusal spec for
  // B6 and five more for B5, two into the injection gate spec for B4, one into the emission matrix
  // and two into the companion bounds contract, all files that already existed. So the AI total is
  // re-measured by hand for the seventh rail running.
  //
  // `runtimeGuards.declared` MOVES 63 TO 64 AND THAT IS THE NUMBER WORTH READING. B5's permissive
  // notice, `guard.ai_route_mount_incomplete`, is its own registry entry rather than a reason on
  // `guard.ai_route_mount`, because that guard is `failMode: 'closed'` at `severity: 'high'` and
  // an operator paging on a high closed route-mount trip should not be paged for a deliberately
  // switched-off feature. Its verb needed no widening of the taxonomy: EIGHT entries already read
  // `failMode: 'open'` with `:rejected`, which is the established pair for something specific
  // refused and a flow degraded rather than stopped.
  //
  // AND IT STILL CANNOT SEE THE TWO DOCS GATES a new guard id owes, `ai_runbook_covers_guards` and
  // `ai_guard_catalogue_documented`, because both sit in the `docs` tier `bin/test.ts` names out
  // while the docs tree is uncarried. That is the same absence M4 recorded and it is declared debt
  // rather than this rail's: `check-docs-code.mjs` is red in the guard register for it.
  //
  // THE ONE CASE THAT IS A CORRECTION RATHER THAN AN ADDITION: `a wired hook mounts clean` had
  // asserted `deepEqual(result, {})`, which made a case about a silent posture also a pin on the
  // mount gate's return shape, and B6 widens that return to carry the parsed chain. sol unchanged
  // at 809 and at its declared floor of five with the same five names, re-measured rather than
  // carried forward.
  //
  // 3119 after D13, over FOUR new spec files and thirty-seven cases across ten rails, re-measured
  // rather than carried forward. `atSpecFiles` moved by four, which is the staleness check doing
  // what it exists for: 361 to 365.
  //
  // THREE OF THE FOUR EXIST BECAUSE THE DOCUMENT'S OWN WITNESS COULD NOT BE WRITTEN AS SPECIFIED,
  // which is the thing to carry out of this harvest.
  // `security_retrieval_zero_source_row.spec.ts` drives the REAL retrieval service over the fake
  // vector environment, because the short-circuit R2 is about lives inside
  // `RetrievalService.retrieve` and every spec that hands a controller a fake retrieval bypasses
  // the subject; it is also where the producer-side mutant R2 names was watched SURVIVING.
  // `security_audit_client_fields_are_bounded.spec.ts` is the four-endpoint witness R5 says its
  // own strength rests on, and writing it is what found R6's defect: the chat case failed because
  // the parser's refusal escaped the controller, which is a fix-order constraint neither document
  // states. And `security_semantic_cache_output_transform.spec.ts` asserts the DECISION rather
  // than the streaming pair R4 asks for, because with the repair in place such a request is not
  // shareable, so the pair has an observable outcome only in the tree that still has the defect.
  //
  // The fourth, `behavior_recording_overflow_is_counted.spec.ts`, is the first spec in this
  // package to assert anything at all about the overflow path: nothing at `e861abd` did, and
  // `behavior_chat_memory_flow.spec.ts` never reaches 256 KiB.
  //
  // sol unchanged at 809 and at its declared floor of five with the same five names, re-measured
  // rather than carried forward.
  //
  // 3159 after D12, over THREE new spec files and forty cases, re-measured rather than carried
  // forward. The three are worth naming individually, because two of them exist only because
  // something was MISSING rather than wrong, which is a different reason from the usual one.
  //
  // `behavior_document_paginator_conformance.spec.ts` is the one K4 opens with and it is the
  // sharpest absence this rail found: the control the invariant publishes is
  // `grep -rln "checkDocumentPaginatorBehavior" packages/ai/tests` returning NOTHING while the
  // same grep for each of the other three behavioural checkers returns one file. So that location
  // was not behind an inert guard, it was behind no guard, and the only way to demonstrate the
  // defect was to write the file first and watch one of its ten cases fail against the shipped
  // comparator.
  //
  // `security_image_metadata_refused.spec.ts` carries both halves of K3's posture, and neither
  // alone is the acceptance: a host-prepared image carrying metadata must be REFUSED, and an
  // EXIF-bearing phone JPEG with no preparer must be ADMITTED. The second is the case that goes
  // red the day somebody makes the posture uniform, which is the only mechanism there can be
  // against a change that reads as a security improvement.
  //
  // `behavior_ai_image_metadata_check.spec.ts` is the posture doctor check, which exists at all
  // because the check K3 specifies cannot work: it asks for a count of images shipped unverified
  // and `tenant:doctor` runs in a CLI process whose counters are fresh, so that reads zero on
  // every deployment forever.
  //
  // Four more cases landed in files that already existed and two of them are the measurement:
  // K2's "an admissible catalog followed by an inadmissible one" exists because the plant for it
  // SURVIVED on a suite that had no witness for the mutant the document names, and the two
  // erasure cases exist on BOTH sides of the parser seam because the gap table's row says the
  // defect was "caught by neither side".
  satellites: { metrics: 11, compliance: 14, quotas: 37, ai: 3159 },
}

/**
 * Tracked `.ts` paths under a directory, filtered in JavaScript rather than by a git pathspec, and
 * REFUSING when the corpus is empty.
 *
 * The refusal is the whole reason this is a function. `scripts/lib/tracked-files.mjs` exists because
 * "a scan with nothing to scan is indistinguishable from a scan that found nothing wrong, and the
 * second is what it reports", and the first version of this instrument rolled its own walk without
 * that door. It was one `git ls-files` behaviour away from writing a census of zeros: run where
 * `packages/` is absent, which is exactly what `check-generators-honour-check.mjs`'s scratch tree is,
 * an empty list would have produced `specFiles: 0` and a `--check` in that tree would have compared
 * zero against zero and passed. That gate found it on the first run, by reporting that this generator
 * writes nothing. It is not imported from the `scripts/` door because this bundle's generators take no
 * dependency on the code gates, which `check-evidence-corpus.mjs` holds in the other direction.
 */
function trackedTs(dir) {
  let listing
  try {
    listing = execFileSync('git', ['ls-files', '-z', '--', dir], {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    })
  } catch {
    listing = ''
  }
  const paths = listing
    .split('\0')
    .filter((path) => path.endsWith('.ts'))
    .sort()
  if (paths.length === 0) {
    const error = new Error(
      `build-wave0-census: REFUSING, no tracked .ts file under ${dir}.\n` +
        '  A census with an empty corpus reports success having read nothing, so it is refused here\n' +
        "  rather than written as a row of zeros. This is the instrument's subject missing, not a\n" +
        '  measurement of zero, and the two must never produce the same file.'
    )
    error.noSubject = true
    throw error
  }
  return paths
}

/**
 * The tier a spec file belongs to, as the taxonomy spells it.
 *
 * `@guarantees` names its tier one level down and the other two trees name theirs at the top, so this
 * is two cases rather than a slice depth. A path that is neither is returned whole, which makes a new
 * tree loud in the census instead of silently folded into a sibling.
 */
export function tierOf(path) {
  const rel = path.replace('packages/ai/tests/', '')
  const parts = rel.split('/')
  if (parts[0] === '@guarantees' || parts[0] === '@architecture' || parts[0] === '@integration') {
    return `${parts[0]}/${parts[1]}`
  }
  return parts[0]
}

/** The closed vocabulary declared by `AI_ERROR_CODES`, in declaration order. */
export function declaredCodes(source) {
  const block = source.match(/AI_ERROR_CODES[^=]*=\s*\[([\s\S]*?)\]\s*as const/)
  if (block === null)
    throw new Error('build-wave0-census: AI_ERROR_CODES is not an `as const` array any more')
  return [...block[1].matchAll(/'([a-z0-9_]+)'/g)].map((match) => match[1])
}

/** The guard ids declared by `AI_GUARD_REGISTRY`, read off its `id:` fields. */
export function declaredGuardIds(source) {
  return [...source.matchAll(/\bid:\s*'(guard\.[a-z0-9_.]+)'/g)].map((match) => match[1])
}

/**
 * Failure responses whose `error` field is a string literal, split by whether it is a real code.
 *
 * WHAT THIS CANNOT TELL, on the same footing `check-bounded-reads.mjs` states for its own seam: it
 * judges the LITERAL and not the data flow, so a response built from a variable is invisible to it
 * and a literal in a shape that never reaches a route would be counted. Both limits are one-directional
 * and the direction is safe: it under-reports rather than inventing a violation.
 *
 * AND THE UNDER-REPORTING HAS NOW BITTEN ONCE, measured on 2026-11-12, so read five as a FLOOR and
 * not as progress. D4-I5 routed the tool-result failure word through a total `Record` instead of a
 * bare literal, which is a real improvement for a different reason, and this count fell from SIX to
 * FIVE with nothing repaired: `tool_executor.ts`'s `tool_execution_failed` stopped matching
 * `error: '...'` because the word now arrives from a lookup. The word is still handed to the model
 * and it is still not a declared error code. `TOOL_FAILURE_WORDS` in that module exists so a reader
 * looking for these words finds them, and whether a tool-result turn's `error` field is this
 * instrument's subject at all is a question item 4 never settled.
 */
export function foreignErrorLiterals(files, codes) {
  const known = new Set(codes)
  const out = []
  for (const { path, source } of files) {
    for (const match of source.matchAll(/error:\s*'([a-z0-9_]+)'/g)) {
      const literal = match[1]
      if (known.has(literal)) continue
      const line = source.slice(0, match.index).split('\n').length
      out.push({ at: `${path}:${line}`, literal })
    }
  }
  return out.sort((a, b) => a.at.localeCompare(b.at))
}

/** Names from `vocabulary` that no file of `files` mentions as a quoted literal. */
export function unnamed(vocabulary, files) {
  return vocabulary.filter((name) => !files.some(({ source }) => source.includes(`'${name}'`)))
}

/** Every census section, pure given its file lists so the suite drives it with fixtures. */
export function derive({ specFiles, srcFiles, exceptionSource, registrySource }) {
  const codes = declaredCodes(exceptionSource)
  const guardIds = declaredGuardIds(registrySource)

  const byTier = {}
  for (const path of specFiles.map(({ path: p }) => p)) {
    const tier = tierOf(path)
    byTier[tier] = (byTier[tier] ?? 0) + 1
  }

  const srcOutsideException = srcFiles.filter(({ path }) => path !== EXCEPTION_MODULE)
  const srcOutsideRegistry = srcFiles.filter(({ path }) => path !== GUARD_REGISTRY_MODULE)

  return {
    suite: {
      specFiles: specFiles.length,
      byTier: Object.fromEntries(
        Object.keys(byTier)
          .sort()
          .map((key) => [key, byTier[key]])
      ),
      harvested: HARVEST,
    },
    refusalCodes: {
      declared: codes.length,
      withNoProducerInSrc: unnamed(codes, srcOutsideException),
      namedByNoSpec: unnamed(codes, specFiles),
    },
    untypedFailures: {
      explicitStatus500Sites: srcFiles.filter(({ source }) => /\.status\(\s*500\s*\)/.test(source))
        .length,
      foreignErrorLiterals: foreignErrorLiterals(srcFiles, codes),
    },
    runtimeGuards: {
      declared: guardIds.length,
      withNoEmitSite: unnamed(guardIds, srcOutsideRegistry),
    },
  }
}

/**
 * Read every tracked path, and REFUSE by name when one of them is not on disk.
 *
 * A tracked file that is absent is a half-finished deletion or a dirty tree, and the measurement
 * cannot be taken over it. The first version let `readFileSync` throw, so the instrument answered a
 * missing spec with a `node:fs` stack trace naming no subject, which is `check-ai-invariant-5`'s
 * lesson inverted: that guard went blind for months because an existence check went false and a
 * conditional skipped the half that mattered, and this went loud in a way that tells a reader nothing.
 * A properly deleted file is untracked, so the count drops and `--check` goes red on the count, which
 * is the designed path and stays available.
 */
function readAll(paths) {
  const missing = []
  const files = []
  for (const path of paths) {
    try {
      files.push({ path, source: stripComments(readFileSync(join(ROOT, path), 'utf8')) })
    } catch {
      missing.push(path)
    }
  }
  if (missing.length > 0) {
    const error = new Error(
      `build-wave0-census: ${missing.length} tracked file(s) are not on disk, so no census can be taken ` +
        `over them:\n  ${missing.join('\n  ')}\n` +
        'A deletion that is finished leaves the file untracked and moves a count instead.'
    )
    error.census = true
    throw error
  }
  return files
}

/**
 * Where two censuses differ, as lines a reader can act on.
 *
 * It walks both trees rather than diffing text, because the text diff is what already failed and the
 * question a reader has next is WHICH measurement moved. A list is reported as what arrived and what
 * left, a scalar as both values, and an object by its keys; a key present on one side only is named
 * rather than skipped, since that is how a hand edit deleting a section would otherwise read as equal.
 */
export function differences(committed, derived, path = '') {
  const out = []
  const scalar = (value) => value === null || typeof value !== 'object'

  if (scalar(committed) || scalar(derived)) {
    if (JSON.stringify(committed) !== JSON.stringify(derived)) {
      out.push(
        `${path || 'census'}: committed ${JSON.stringify(committed)}, derived ${JSON.stringify(derived)}`
      )
    }
    return out
  }

  if (Array.isArray(committed) && Array.isArray(derived)) {
    const key = (item) => JSON.stringify(item)
    const was = new Set(committed.map(key))
    const now = new Set(derived.map(key))
    const arrived = [...now].filter((item) => !was.has(item))
    const left = [...was].filter((item) => !now.has(item))
    for (const item of arrived) out.push(`${path}: ARRIVED ${item}`)
    for (const item of left) out.push(`${path}: LEFT ${item}`)
    return out
  }

  for (const key of new Set([...Object.keys(committed ?? {}), ...Object.keys(derived ?? {})])) {
    const here = path === '' ? key : `${path}.${key}`
    if (!(key in (committed ?? {}))) {
      out.push(`${here}: absent from the committed census, derived ${JSON.stringify(derived[key])}`)
      continue
    }
    if (!(key in (derived ?? {}))) {
      out.push(`${here}: committed ${JSON.stringify(committed[key])}, and nothing derives it now`)
      continue
    }
    out.push(...differences(committed[key], derived[key], here))
  }
  return out
}

export function render(census) {
  return (
    JSON.stringify(
      {
        _: [
          "Wave 0's three measurable censuses of the AI satellite, taken before any rebuild code moves.",
          'Generated by build-wave0-census.mjs, whose docblock carries what the measurement corrected in',
          'two of the three. NEVER edited by hand: every count here is re-derived by `--check` except the',
          'harvested test cases, which name the command and the commit they came from.',
        ],
        derivedBy: 'design/ai-rebuild/build-wave0-census.mjs',
        ...census,
      },
      null,
      2
    ) + '\n'
  )
}

function main(argv) {
  const specFiles = readAll(
    trackedTs('packages/ai/tests').filter((path) => path.endsWith('.spec.ts'))
  )
  const srcFiles = readAll(trackedTs('packages/ai/src'))
  const census = derive({
    specFiles,
    srcFiles,
    exceptionSource: readFileSync(join(ROOT, EXCEPTION_MODULE), 'utf8'),
    registrySource: readFileSync(join(ROOT, GUARD_REGISTRY_MODULE), 'utf8'),
  })
  const rendered = render(census)

  if (argv.includes('--check')) {
    if (!existsSync(OUTPUT)) {
      console.error(
        'build-wave0-census --check: wave0-census.json is absent. Run it without --check first.'
      )
      return 1
    }
    // The harvested test-case counts are the one part `--check` cannot re-derive. What it CAN derive
    // is whether the suite has moved since the harvest saw it, which is reported and not refused:
    // re-deriving a test count takes minutes, and a gate that demanded one on every run would be
    // skipped. There is no second gate for any of this: a `scripts/check-*` holding what this
    // generator already holds would be the redundant device this bundle punishes.
    if (HARVEST.atSpecFiles !== census.suite.specFiles) {
      console.log(
        `build-wave0-census: STALE harvest. It saw ${HARVEST.atSpecFiles} spec file(s) on ` +
          `${HARVEST.takenAt} and the tree now has ${census.suite.specFiles}, so the test-case counts ` +
          'are from a different suite. Re-run the two commands in `HARVEST.command` and update it.'
      )
    }
    const committedText = readFileSync(OUTPUT, 'utf8')
    if (committedText !== rendered) {
      console.error('build-wave0-census --check: the committed census does not reproduce.')
      console.error('  Either the tree moved under a count, or the file was edited by hand.')
      // NAMING THE CAUSE AND NOT THE COUNT. The first version printed the four totals, which on the
      // plant that proved this gate reachable were IDENTICAL to the committed ones: the plant renamed
      // a foreign error literal, so the set changed and its size did not. A refusal that prints a
      // number the reader can also read in the committed file has told them nothing.
      for (const line of differences(JSON.parse(committedText), JSON.parse(rendered))) {
        console.error(`  ${line}`)
      }
      return 1
    }
    console.log(
      `build-wave0-census: OK, ${census.suite.specFiles} spec file(s) over ${Object.keys(census.suite.byTier).length} tier(s), ` +
        `${census.refusalCodes.declared} code(s), ${census.runtimeGuards.declared} guard id(s) reproduce`
    )
    return 0
  }

  writeFileSync(OUTPUT, rendered)
  console.log(
    `build-wave0-census: written, ${census.suite.specFiles} spec file(s), ${census.refusalCodes.declared} code(s) ` +
      `(${census.refusalCodes.namedByNoSpec.length} named by no spec), ${census.untypedFailures.foreignErrorLiterals.length} ` +
      `foreign error literal(s), ${census.runtimeGuards.declared} guard id(s)`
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

  // tierOf: the two spellings, and a stranger kept whole.
  check(
    'tierOf reads @guarantees one level down',
    tierOf('packages/ai/tests/@guarantees/security/unit/x.spec.ts') === '@guarantees/security'
  )
  check(
    'tierOf reads @architecture the same way',
    tierOf('packages/ai/tests/@architecture/boundaries/x.spec.ts') === '@architecture/boundaries'
  )
  check(
    'tierOf reads @integration the same way',
    tierOf('packages/ai/tests/@integration/evals/x.spec.ts') === '@integration/evals'
  )
  check(
    'tierOf keeps a stranger whole',
    tierOf('packages/ai/tests/helpers/x.spec.ts') === 'helpers'
  )

  // declaredCodes: the array, and a refusal when the shape moves.
  {
    const source = "export const AI_ERROR_CODES = [\n  'a_b',\n  'c_d',\n] as const\n"
    check(
      'declaredCodes reads the array',
      JSON.stringify(declaredCodes(source)) === '["a_b","c_d"]'
    )
    let threw = false
    try {
      declaredCodes('export const AI_ERROR_CODES: string[] = []')
    } catch {
      threw = true
    }
    check('declaredCodes refuses when the shape moves', threw)
  }

  // declaredGuardIds.
  {
    const source = "const R = [{ id: 'guard.ai_one' }, { id: 'guard.ai_two' }]"
    check(
      'declaredGuardIds reads the ids',
      JSON.stringify(declaredGuardIds(source)) === '["guard.ai_one","guard.ai_two"]'
    )
    check(
      'declaredGuardIds ignores a non-guard id',
      declaredGuardIds("{ id: 'other.thing' }").length === 0
    )
  }

  // foreignErrorLiterals: the split, and that a real code is not reported.
  {
    const files = [
      { path: 'a.ts', source: "x({ error: 'real_code' })\ny({ error: 'not_a_code' })\n" },
    ]
    const out = foreignErrorLiterals(files, ['real_code'])
    check('a known code is not foreign', out.length === 1)
    check(
      'the foreign one is named with its line',
      out[0].at === 'a.ts:2' && out[0].literal === 'not_a_code'
    )
  }

  // unnamed: both directions.
  {
    const files = [{ path: 'a.ts', source: "const x = 'used'\n" }]
    check(
      'unnamed finds the unused',
      JSON.stringify(unnamed(['used', 'unused'], files)) === '["unused"]'
    )
    check('unnamed finds none when all are used', unnamed(['used'], files).length === 0)
    check('unnamed over no files reports everything', unnamed(['a', 'b'], []).length === 2)
  }

  // derive: the declaring module does not count as a use of its own vocabulary.
  {
    const exceptionSource = "export const AI_ERROR_CODES = [\n  'only_code',\n] as const\n"
    const registrySource = "const R = [{ id: 'guard.only' }]"
    const census = derive({
      specFiles: [],
      srcFiles: [
        { path: EXCEPTION_MODULE, source: exceptionSource },
        { path: GUARD_REGISTRY_MODULE, source: registrySource },
      ],
      exceptionSource,
      registrySource,
    })
    check(
      'a code named only in its declaration has no producer',
      JSON.stringify(census.refusalCodes.withNoProducerInSrc) === '["only_code"]'
    )
    check(
      'a guard named only in its registry has no emit site',
      JSON.stringify(census.runtimeGuards.withNoEmitSite) === '["guard.only"]'
    )
    check(
      'and the declared counts still read from the declaration',
      census.refusalCodes.declared === 1 && census.runtimeGuards.declared === 1
    )

    const withUse = derive({
      specFiles: [],
      srcFiles: [
        { path: EXCEPTION_MODULE, source: exceptionSource },
        { path: GUARD_REGISTRY_MODULE, source: registrySource },
        { path: 'packages/ai/src/other.ts', source: "throw mk('only_code')\nemit('guard.only')\n" },
      ],
      exceptionSource,
      registrySource,
    })
    check(
      'a use outside the declaration clears both',
      withUse.refusalCodes.withNoProducerInSrc.length === 0 &&
        withUse.runtimeGuards.withNoEmitSite.length === 0
    )
  }

  // differences: the four shapes, and the one that made the first refusal useless.
  {
    check('differences on equal trees is silent', differences({ a: 1 }, { a: 1 }).length === 0)
    check(
      'differences names a changed scalar with both values',
      differences({ a: 1 }, { a: 2 })[0] === 'a: committed 1, derived 2'
    )
    // The plant that proved this gate reachable renamed a foreign literal, so the LIST changed and
    // its length did not. A size comparison reports nothing here, which is why this walks the items.
    const moved = differences({ xs: ['keep', 'old'] }, { xs: ['keep', 'new'] })
    check('a same-length list reports what arrived and what left', moved.length === 2)
    check(
      'and says which is which',
      moved.some((l) => l.includes('ARRIVED "new"')) && moved.some((l) => l.includes('LEFT "old"'))
    )
    check(
      'a section deleted by hand is named',
      differences({ a: { b: 1 } }, {})[0] === 'a: committed {"b":1}, and nothing derives it now'
    )
    check(
      'a section that only derives now is named',
      differences({}, { a: 1 })[0] === 'a: absent from the committed census, derived 1'
    )
    check(
      'nesting is reported by path',
      differences({ a: { b: 1 } }, { a: { b: 2 } })[0] === 'a.b: committed 1, derived 2'
    )
  }

  // derive: the 500 count, which is the measurement that made item 4 look clean.
  {
    const exceptionSource = "export const AI_ERROR_CODES = ['c'] as const\n"
    const census = derive({
      specFiles: [],
      srcFiles: [{ path: 'packages/ai/src/a.ts', source: 'res.status(500).send({})\n' }],
      exceptionSource,
      registrySource: '',
    })
    check('an explicit 500 is counted', census.untypedFailures.explicitStatus500Sites === 1)
  }

  console.log(`build-wave0-census self-test: ${ran - failed}/${ran} cases passed`)
  return failed === 0 ? 0 : 1
}

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest())
  try {
    process.exit(main(process.argv.slice(2)))
  } catch (error) {
    // A missing SUBJECT is exit 2 and a missing FILE is exit 1, and the distinction is the one
    // `check-traceability.mjs` was corrected for on 2026-11-03: "I could not see the subject" came
    // back as the same code as "I saw it and it is wrong", so a gate that never ran could not be told
    // from one that found something.
    if (error?.noSubject === true) {
      console.error(error.message)
      process.exit(2)
    }
    if (error?.census !== true) throw error
    console.error(error.message)
    process.exit(1)
  }
}
