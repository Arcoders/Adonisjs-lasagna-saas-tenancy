#!/usr/bin/env node
/**
 * The satellites' carry, held rather than merely asserted. Wave 10's instrument.
 *
 * ## WHY THIS GATE LANDS BEFORE THE FIRST ROW MOVES
 *
 * This repository has measured the cost of the other ordering twice and written it down both
 * times. The kernel's carry landed 279 files and `check-carried-diff.mjs` landed two commits
 * later, and in between the closing round of `WAVE-2-2026-10-31-the-carry.md` rewrote a carried
 * security guard so that `isSafeIdentifier` accepted any string, with every gate in the repository
 * green. `check-ai-carried-diff.mjs` then took the opposite ordering on purpose and says so in its
 * own first paragraph: it landed BEFORE the bytes it judges. `CLAUDE.md` records the lesson in one
 * clause, that what the late landing cost is the ordering and not that tree.
 *
 * The satellites' carry is in a worse state than either was, and that is this gate's subject. The
 * three minimal satellites of 2026-11-11 already answer seven of the 62 `departs` rows, and NOTHING
 * anywhere records that they do. This paragraph read "eleven of the 62, in whole or in part" from
 * the commit that wrote it until 2026-12-06, which was the count before the census held with
 * `declaredNames` corrected four rows, while rule 8's own comment eleven lines below said seven:
 * one number in this file outliving its measurement, in the file whose subject is that exact shape. There is no ledger to read, so the class
 * of defect the kernel's gate exists to catch cannot even be stated here: a satellite body has no
 * frozen anchor, a verdict has no word, and a row that has moved reads exactly like a row that has
 * not.
 *
 * ## THE SUBJECT IS DERIVED AND NEVER LISTED
 *
 * The rows are the `departs` rows of `CARRY-MANIFEST.md`, read out of the generated table, which is
 * the posture `check-departed-relations.mjs` already takes over the same column for the same reason.
 * A gate carrying its own copy of the list is a gate that goes green when the manifest grows, and
 * the manifest is generated, so the list it would be copying moves without a hand touching it.
 *
 * ## THE FOUR VERDICTS, AND WHY `carried` AND `rewritten` ARE NOT ENOUGH
 *
 * The kernel's carry has three words for a file that lands, and all three describe a BODY arriving.
 * The satellites' carry has a fourth state that the kernel's never had, and folding it into
 * `rewritten` would be exactly the R6 shape this repository is named after, an absence recorded as
 * a value:
 *
 *   `carried`        The body lands and the only differences are inside module specifiers. A frozen
 *                    sibling path becoming an import of sol's published entry is such a difference
 *                    and does not make a row `rewritten`, because the specifier is the whole of the
 *                    change. THIS ENTRY SAID "plus the named export MFT-07 forces beside a default
 *                    binding" UNTIL 2026-12-06, and rule 4 never admitted it: `carried` is decided
 *                    by `specifierOnly`, and an appended export is not a change inside a string
 *                    literal, so the promise was one this gate refuses. 43 of the 62 frozen bodies
 *                    carry a default binding, which this entry read as 51 until three predicates
 *                    were run over the frozen tree on 2026-12-06 and agreed on 43 of the 54 that
 *                    are TypeScript at all. THE USER DECIDED ON 2026-12-06 THAT RULE 4 GAINS THE
 *                    CLAUSE and the vocabulary gains nothing, which is the reading
 *                    `CARRY-MANIFEST.md` has carried for the kernel since the user's decision of
 *                    2026-09-25, so the two carries keep one word for one edit. The shape is the
 *                    kernel's as well: `check-carried-diff.mjs` holds a row's `namedExport` as the
 *                    EXACT TAIL of the landed body and strips it before reversing the specifiers,
 *                    so one appended line is admitted and an export anywhere else is not, and the
 *                    name is derivable from the frozen default binding rather than accepted.
 *                    IT IS NOT IMPLEMENTED HERE, because the class is still empty and a rule with
 *                    no subject is what this file's own rules 1 and 6 cost to declare. It falls due
 *                    in the commit that first lets a satellite BARREL publish such a module, and
 *                    the `./commands` commit of 2026-12-06 is not that one: a module entry is
 *                    exempt from rules 1 to 4 of `check-barrel-covers-modules.mjs`, which skips
 *                    these three packages entirely anyway for having no `entry-directories.json`,
 *                    and ace reaches a command through `commands.json` and its default binding
 *                    while no `export *` line names it. `satellite-carry-apply.mjs` NOTES the
 *                    default binding and never appends, so no row can arrive needing a decision
 *                    nobody took.
 *   `rewritten`      The body lands and changes past that, for a reason from the closed vocabulary
 *                    below. It still reverses to `frozenBlob`.
 *   `reimplemented`  The SUBJECT lands and the body does not. The satellite answers the same demand
 *                    with code written here, so there is no sequence of rewrites that reaches the
 *                    frozen bytes and the row does not pretend there is. Measured on 2026-12-06:
 *                    `packages/metrics/src/metrics_service.ts` imports neither Redis nor Lucid nor
 *                    a model, takes a `MetricCounterStore` seam where the frozen file reached for
 *                    the container, and its own docblock says what it keeps from the frozen kernel
 *                    is a NUMBER. Calling that `rewritten` would make rule 1 green over a single
 *                    pair restating the whole file, which is a null mutant wearing a mutant's name.
 *   `pending`        Nothing has landed. Wave 10 still owes the row. The list only shrinks.
 *
 * ## A HAND-AUTHORED DERIVATIVE IS `reimplemented` AND NEVER `rewritten`, AND THE ARGUMENT IS THE
 * ## APPLY TOOL'S OWN
 *
 * Four of the seven rows the three minimal satellites already answer keep most of the frozen text:
 * measured on 2026-12-06 by counting frozen code lines that survive verbatim, `compliance/types.ts`
 * keeps 31 of 32, `quota/keys.ts` 150 of 167, `events/tenant_anonymized.ts` 9 of 10 and
 * `compliance_report_service.ts` 51 of 69. It is tempting to call those `rewritten` and encode the
 * difference as pairs, and it would be wrong. `design/ai-rebuild/ai-carry-apply.mjs` says why in its
 * own words, about the three rows it refused to put in its ledger: writing such rows by hand "would
 * have made rule 1 of the gate prove only that a hand had been consistent with itself". A `carried`
 * or `rewritten` row records what an APPLY TOOL did to a frozen body it had just written. None of
 * these seven bodies was produced that way. A hand wrote them on 2026-11-11 beside the frozen file,
 * so there is no edit sequence to record and a hand-typed one would be a reversal proving its own
 * author's arithmetic. The percentage belongs in the row's `why`, where a reader can see how much was
 * borrowed; it does not buy the row a word that claims a mechanism it does not have.
 *
 * So the first state of this ledger was seven `reimplemented` rows and no `carried` or `rewritten`
 * one, which meant RULES 1 AND 6 HAD NO SUBJECT IN THIS TREE. That was declared here rather than
 * left for somebody to discover, because a rule whose corpus is empty while its self-test passes is
 * exactly what wave 9 measured in `check-tick-fanout-derived.mjs`: the self-test proves the
 * predicate and only a real corpus proves the rule is reachable.
 *
 * ## HALF OF THAT CLOSED ON 2026-12-06 AND THE OTHER HALF IS STILL OPEN, AND THE RUN SAYS WHICH
 *
 * `design/sol-build/satellite-carry-apply.mjs` landed with `src/rollup.ts`, this wave's first
 * applied row, so RULE 1 HAS A SUBJECT: one body, held against its frozen blob, and a hand's edit
 * to `packages/metrics/src/rollup.ts` is red. RULE 6 DOES NOT. That row lands BYTE-IDENTICAL,
 * because the frozen file has no relative specifier and imports only luxon, so it records ZERO
 * pairs and rule 6's loop never runs over it. A byte-identical row is the strongest subject rule 1
 * can have and no subject at all for rule 6, which is the opposite of what the row was expected to
 * buy. Rule 6 becomes live on the first row whose specifier actually MOVES, and the measurement
 * worth carrying there is that flattening a group leaves many sibling specifiers already correct:
 * `src/services/quota/plan_storage.ts` reaches `./keys.js` frozen and `./keys.js` landed.
 *
 * None of that is asserted in the closing report any more. The run COUNTS `reversed` and the pairs
 * it held and prints which rule has no subject, so this paragraph cannot outlive the tree the way
 * the sentence it replaced did within one commit.
 *
 * ## `reimplemented` IS THE CAUTIOUS WORD, SO IT IS THE EXPENSIVE ONE
 *
 * Rule 5 of `check-ai-carried-diff.mjs` carries the argument this gate inherits: a vocabulary where
 * the cautious word is always safe is a vocabulary that counts nothing. `reimplemented` asks for no
 * reversal, so left unpriced it would be the word every row drifts to. What it costs instead is a
 * NAME CENSUS held against the tree in both directions. The row lists every name the frozen file
 * declares, splits them into `kept` and `dropped`, gives each dropped name a reason, and rule 5
 * then demands that the destination package declare every kept name and declare none of the dropped
 * ones. So the word cannot be written without reading both files, and the day a dropped name
 * reappears or a kept one goes the run is red.
 *
 * ## THE RULES
 *
 *   1. THE REVERSAL, and every other rule serves it. For a `carried` or `rewritten` row, take the
 *      landed body, replace each recorded rewrite's new text with its old text, hash the result as
 *      a git blob and demand `frozenBlob` back. A row listing an edit it did not make is red, a row
 *      making an edit it did not list is red, and a body edited by a hand with no row is red.
 *   2. COVERAGE IN BOTH DIRECTIONS. The ledger's keys are exactly the `departs` set. A departs row
 *      with no ledger row is red, and a ledger row naming a file the manifest does not send away is
 *      red. This is the rule that makes the pending list a ceiling rather than a note.
 *   3. THE DESTINATION. A row that claims a body must name a `to` that exists on disk and that sits
 *      inside the package the manifest names beside the row, so a row cannot land a compliance file
 *      in the metrics package and read correctly. A `pending` row must name no destination at all,
 *      because a destination is the claim that something arrived.
 *   4. THE VERDICT WORD IS JUDGED AND NEVER ACCEPTED. `carried` requires its rewrites to differ only
 *      inside a specifier, decided by blanking every string literal and comparing what is left.
 *      `rewritten` requires a reason from the vocabulary AND rewrites that reach past a specifier,
 *      so the cautious word is not free. `reimplemented` requires the census and a `why` over a
 *      floor, because the row is the only place that decision is argued. `pending` requires the
 *      absence of all of it.
 *   5. THE `reimplemented` CENSUS AGAINST THE TREE, in both directions, which is what makes rule 4's
 *      third branch cost something. Every kept name must be declared by the destination package and
 *      every dropped name must not. This needs NO frozen tree on purpose, which is a correction to
 *      the first version of this gate: reading the frozen declarations is the only part that needs
 *      the corpus, so one undivided rule left a bare run reporting every row unjudgeable, and the
 *      one rule live in this tree today was inert under `npm run check`, which passes no corpus.
 *      The names come from `declaredNames` of `carry-readers.mjs` and not from an expression written
 *      here, which is the one thing the round of 2026-09-28 asks for by name: a second, weaker
 *      reader beside a tested one this bundle already ships is how a census stopped reproducing with
 *      the gate green. The `default` binding is the one name judged against the row's own landed
 *      module rather than the package, because a package-wide set cannot tell which module carries
 *      one; {@link DEFAULT_BINDING} carries the measurement that forced the split.
 *   6. AN INVENTED PAIR. A pair whose two sides are equal records an edit that never happened, and
 *      rule 1 cannot see it because reversing it is a no-op. A pair with an empty replacement cannot
 *      be located at all, which is the deletion-mutant trap `CLAUDE.md` carries. And a pair whose
 *      replacement spans essentially the whole landed body is a RESTATEMENT rather than a rewrite:
 *      it would make rule 1's hash green while recording nothing a reader can check, which is the
 *      one way a `rewritten` row could be written by a hand and still reverse. And a pair whose
 *      replacement is NOWHERE IN THE LANDED BODY records an edit nobody made, which is the fourth
 *      form and the one this gate shipped without: found on 2026-12-06 while writing the campaign's
 *      mutant for the first row with real pairs, by reverting that row's house-voice repair in the
 *      body and leaving its pair on the row. Reversing an absent replacement is a no-op, so the
 *      body was then CLOSER to frozen and rule 1 reached the blob, the em dash was back in the tree,
 *      and nothing in `scripts/` scans `packages/` for one. The kernel's `check-carried-diff.mjs`
 *      never had this hole, because it consumes pairs in site order and reports the first it cannot
 *      find. All four are red here so that rule 1's hash is not the only thing a reader gets.
 *   7. THE FROZEN TREE, widened by `--corpus <dir of the repository at e861abd>` or SOL_FROZEN_CORPUS,
 *      in two halves. Every `frozenBlob` is held against `git ls-tree`'s answer for the frozen
 *      commit, and every `reimplemented` row's census is held COMPLETE against the frozen file's own
 *      declarations, so a name the frozen file declares and the row neither keeps nor drops is red.
 *      Without the corpus both halves print NOT RUN and the run still exits 0, which is the posture
 *      the kernel's gate takes and the reason is the same: a rule that cannot see its baseline must
 *      say so rather than report green. The completeness half no longer filters `default` out of the
 *      frozen declarations, which is the clause that let three services drop their default binding
 *      under a census reading `dropped: []`.
 *   8. THE PENDING CEILING, a ratchet in this file's own source. `PENDING_CEILING` below is a number
 *      a commit has to lower, so a row cannot quietly go back to `pending` once it has landed.
 *   9. THE LAYOUT, DERIVED AND NEVER READ OFF THE ROW. A row's `to` is held against the placement
 *      rules of `DECISION-2026-12-06-satellite-layout.md`, which {@link expectedDestination}
 *      computes from the frozen path and the destination package. Rule 3 asks only that the
 *      destination exist and sit in the right package, so until this rule a row could land a
 *      compliance control at `packages/compliance/src/whatever.ts` and read correctly, and the
 *      layout would have been prose. A row that lands elsewhere declares `layoutWhy` over a floor,
 *      which is the absorbed-module case: `src/services/metrics_validation.ts` landed INSIDE
 *      `metrics_service.ts` on 2026-11-11 and no derivation gives that. A `layoutWhy` on a row that
 *      lands exactly where the layout puts it is red too, for rule 6's reason: it records a
 *      divergence that does not exist, and a reader would go looking for one.
 *
 * ## WHAT IT CANNOT DO, in the words this bundle asks for
 *
 * With no frozen tree a body, its `frozenBlob` and this gate's ledger can all be rewritten together,
 * which is two coordinated edits across two committed artefacts, each one a diff a reviewer reads.
 * That is weaker than the frozen monorepo and this file does not pretend otherwise: pass `--corpus`
 * and rule 7 says which root it ran against. It is the same footing `invariant-bodies.hash.json`,
 * `census-derivations.json` and `check-isthmus-pillar.mjs` already stand on.
 *
 * And rule 9 judges a ROW's claim and never the tree, which is the limit to know before trusting it.
 * A file sitting at a path the layout forbids, with no ledger row naming it, is invisible to this
 * rule: the subject is the 62 rows and a satellite's own code is not carried from anywhere. What
 * holds the layout for a file nobody carried is review, and this gate does not pretend otherwise.
 *
 * And rule 5 compares NAMES, so it holds the ARRIVAL of a subject and never the FIDELITY of the
 * substitute, which is the limit `check-satellite-contract-debt.mjs` states about itself in the same
 * words. A `reimplemented` row whose kept name is a class with none of the frozen behaviour passes
 * rule 5 exactly as a faithful one does. What answers that is the satellite's own specs, and the row
 * is where the argument lives.
 *
 * Run:        node scripts/check-satellite-carried-diff.mjs [--corpus <dir>]
 * Self-test:  node scripts/check-satellite-carried-diff.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import { blobId } from '../design/sol-build/carry-apply.mjs'
import { declaredNames } from '../design/sol-build/carry-readers.mjs'

if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
const MANIFEST = 'design/sol-build/CARRY-MANIFEST.md'
const LEDGER = 'design/sol-build/satellite-carry-ledger.json'
const FROZEN_COMMIT = 'e861abd'
const FROZEN_PACKAGE = 'packages/core'

/**
 * Rule 8's ratchet. A commit that lands a row lowers this in the same diff. It started at 55, which
 * is the 62 departs rows less the seven the three minimal satellites already answer, it was 54 with
 * `src/rollup.ts`, this wave's first applied row, 53 with
 * `src/commands/tenant_compliance_report.ts` and the `./commands` entry, 50 with the three built-in
 * compliance controls that read only the resolved config, 48 with the two metrics events as the
 * first `rewritten` rows of this carry, 47 with the retention control a hand wrote, 45 with the two
 * quotas events, 41 with the four migration stubs, 37 with the four backoffice models on
 * 2026-12-07, 35 with the metrics drain of 2026-12-08: `src/services/metrics/flusher.ts`,
 * which writes one tenant at a time because the policy its own models brought refuses the frozen
 * statement, and `src/services/doctor/checks/metrics_freshness_check.ts`, whose frozen read answers
 * `metrics_absent` on every host for the same reason. It was 33 with the two quotas rows of the
 * same day, `src/middleware/enforce_rate_limit_middleware.ts`, the first middleware row of the
 * carry, and `src/services/quota/plan_storage.ts`, `reimplemented` with its `storage` probe dropped
 * and the read that probe gated kept. **It is 31 with the two metrics commands of 2026-12-09**,
 * which arrive with that package's `./commands` entry and are the first two rows to carry the
 * eleventh reason word, `satellite-api`: both frozen bodies construct a service the frozen kernel
 * let reach for its own singletons, and the landed one is wired from seams by its provider.
 * **It is 30 with the metrics middleware of 2026-12-10, which is the LAST row that package owes**,
 * so the satellite this carry opened on is the first one closed. What that row carries is the
 * writer of the `metrics:*` keyspace: the drain landed on 2026-12-08 reading a keyspace nothing in
 * this tree wrote, and the three counters this middleware records are a closed vocabulary where
 * the frozen service offered two methods and nothing bounding the name.
 * **And it is 29 with the quota middleware of the same day, the last row THAT package owes**, so
 * two of the three satellites this wave opened on are closed and the 29 are compliance's four and
 * the 25 of the four packages that do not exist. That row is a change of PROTOCOL rather than of
 * spelling: the frozen `consume` was one atomic round trip and the landed rail commits usage only
 * through a settle on a reservation, so what lands is a hold and a settle, both before the
 * handler, which is the frozen semantics in two calls.
 */
const PENDING_CEILING = 29

const VERDICTS = ['carried', 'rewritten', 'reimplemented', 'pending']
const BODY_VERDICTS = ['carried', 'rewritten', 'reimplemented']

/**
 * Why a satellite row is `rewritten`. A closed vocabulary, and it is this gate's own rather than
 * `CARRY-MANIFEST.md`'s, because the two carries differ in what counts as mechanical. Seven words
 * are shared with the kernel's table and mean the same thing there; `kernel-api` is the one a
 * satellite carry needs and the kernel's never could, since sol had no published kernel to call.
 */
const REASONS = {
  'doc-comment': 'a doc comment api-extractor refuses, repaired where it is written',
  'old-name': 'the package or provider name sol replaces, in code or in prose',
  'forced-export': "ABI-02's export on a declaration a published signature names",
  'seam-types': 'the types a published signature names split out of the module',
  split: 'the module keeps one destination and the rest moves, as the row states',
  'string-paths': 'a frozen path written as a string moves with its file or leaves with it',
  're-exports': 'a re-export the satellite entry does not publish, dropped, because the barrel publishes',
  // THE SECOND CLAUSE ARRIVED WITH THE FOUR STUB ROWS, on 2026-12-06, and it is the gloss widening
  // rather than the vocabulary. The test is the SECOND half of this sentence and it fitted those
  // four exactly: each hard-coded `withSchema('backoffice')` where sol publishes
  // `backofficeSchemaName` as the host's decision, and the repair is `getConfig()` from sol's root
  // entry, which changes the shape. What did not fit is the first half, because those bodies reached
  // nothing at all. The alternative was a tenth word for the eight stub rows of the 62 and it was
  // refused: all eight end in the same place, a call on sol's published surface, and splitting one
  // reason by what the frozen body happened to do instead is a vocabulary that grows with its
  // corpus. The user's direction on 2026-12-06 for MFT-07 was the same, a clause and not a word.
  'kernel-api':
    "a frozen reach into the kernel's internals, or a value the frozen body hard-coded that sol publishes as the host's decision, becomes a call on sol's published surface, which changes the shape and not only the specifier",
  // THE SECOND CLAUSE ARRIVED WITH THE FIRST TWO ROWS TO USE THIS WORD, on 2026-12-06, and it is a
  // widening of the gloss rather than of the vocabulary. The word was written for the house voice,
  // which is where ten of the 62 rows were expected to need it. What the two metrics event rows
  // needed it for is narrower and worse: the frozen prose asserted a dispatcher this tree does not
  // have and, in one of them, a satellite package that exists nowhere in this repository. A reason
  // word whose gloss cannot say that would have been used anyway, silently, which is how a closed
  // vocabulary stops meaning anything.
  'docblock-rewrite':
    'the prose is rewritten past what api-extractor forces, under the house voice or because it asserted something this tree does not do',
  // THE TENTH WORD, and it is the first the vocabulary has gained since it was written. It arrived
  // with `src/models/satellites/tenant_plan.ts` on 2026-12-07 and the user took it over the
  // alternative of widening a gloss, for a reason the two earlier widenings do not have: the other
  // nine words all describe what the CARRY did to a body, a reach re-pointed, a name forced, prose
  // repaired. This one describes what THIS TREE refuses to accept, which is a different kind of
  // fact and the one a reader of the row most needs, because the repair is not the carrier's
  // judgement and can be looked up. `TenantPlanSource` arrived as
  // `'stripe' | 'manual' | 'backfill' | string`, which collapses to `string`, and CTR-08's scan
  // `check-closed-record-keys.mjs` refuses it off the parse tree, names the repair in its message
  // and admits NO declared debt, so the row could not land either way without it. The word is a
  // CLASS rather than this corpus: the remaining rows meet eleven other scans of this repository,
  // and a frozen body that any of them refuses lands repaired with this word beside it. Measured on
  // 2026-12-07, exactly one of the 62 frozen bodies carries the shape rule 1 of that scan refuses.
  'guard-refused':
    "the frozen body carries a shape a guard of this repository refuses, repaired to what that guard's own message names rather than declared as debt",
  // THE ELEVENTH WORD, and it is `kernel-api`'s MIRROR rather than a third widening of that gloss.
  // It arrived with the two metrics command rows on 2026-12-09 and the direction was chosen
  // deliberately: `kernel-api` has been widened twice, which is the one open question the user
  // reserved about this vocabulary, so a new class takes a word here instead of making that question
  // harder to answer. The pair reads as one distinction. `kernel-api` names a frozen reach whose
  // repair lands on SOL's published surface; this one names a frozen reach whose repair lands on
  // THIS PACKAGE's own, because a `reimplemented` row gave that collaborator a different shape.
  //
  // WHAT THE TWO COMMAND ROWS NEEDED IT FOR, concretely. Both frozen bodies say
  // `new MetricsService()`: the frozen service was a zero-argument class that reached for the redis
  // and Lucid singletons in its own module body, and the landed one takes a seam record its provider
  // wires, so a command asks the container for it, exactly as the frozen compliance command already
  // asked for its own service. And `recomputeMonthlyRollup` answered `void` where it now answers
  // what it did, so the body that called it for effect reports the three ways of having written
  // nothing.
  //
  // IT IS A CLASS AND NOT THIS CORPUS, which is the test the tenth word was taken under. Three of
  // the eight rows the three existing packages still owe call a service one of the seven
  // `reimplemented` rows reshaped: `track_metrics_middleware`, `enforce_quota_middleware` and
  // `tenant_gdpr_anonymize`. A vocabulary that could not say that would have had `kernel-api`
  // written on those rows for something it does not mean, silently, which is how a closed vocabulary
  // stops meaning anything.
  'satellite-api':
    "a frozen reach into a collaborator the kernel carried becomes a call on the satellite's own surface, which a `reimplemented` row of this same carry gave a different shape, so what moves is the call and not the specifier",
}

const WHY_FLOOR = 120

/**
 * Every string literal replaced by ONE placeholder, so what is left is the code around the
 * specifiers. The placeholder is a fixed token and not length-preserving padding, which the first
 * version got wrong and the self-test caught: a specifier of a different length then blanked to a
 * different width, so `from '../../x.js'` and `from '@adonisjs-lasagna/sol/types'` compared unequal
 * and EVERY specifier-only change read as a body change. That is the exact defect this gate exists
 * to refuse in the other direction, a rule pinning a spelling rather than a rule, and it would have
 * made the `carried` verdict unreachable.
 */
export function blankStrings(text) {
  return String(text).replace(/'[^'\n]*'|"[^"\n]*"|`[^`]*`/g, '<string>')
}

/**
 * True when every pair changes nothing outside a string literal. A malformed pair is NOT
 * specifier-only, because a pair with one side is not a pair; rule 6 is what names it, and this
 * function has to survive reaching it, since rule 4 runs over the same rows.
 */
export function specifierOnly(pairs) {
  return pairs.every(
    (pair) =>
      Array.isArray(pair) &&
      pair.length === 2 &&
      typeof pair[0] === 'string' &&
      typeof pair[1] === 'string' &&
      blankStrings(pair[0]) === blankStrings(pair[1])
  )
}

/**
 * The landed body with each recorded rewrite undone. Pairs run LAST FIRST, because one pair's new
 * text can sit inside another's, which is the ordering `check-ai-carried-diff.mjs` measured and
 * documented. The replacement is a FUNCTION so a `$` in the old text is text and not a pattern,
 * which is the trap `CLAUDE.md` carries after a `$\`` inserted 9026 characters of a file into
 * itself.
 */
export function reverse(landed, rewrites) {
  let body = landed
  for (let i = rewrites.length - 1; i >= 0; i--) {
    const [from, to] = rewrites[i]
    if (to === '') continue
    body = body.split(to).join(from)
  }
  return body
}

/** Rule 1. */
export function checkReversal(ledger, bodyOf) {
  const violations = []
  let reversed = 0
  for (const [path, row] of Object.entries(ledger)) {
    if (row.verdict !== 'carried' && row.verdict !== 'rewritten') continue
    const landed = bodyOf(row.to)
    if (landed === null) {
      violations.push(`rule 1: ${path} claims ${row.to}, which has no body to reverse`)
      continue
    }
    const got = blobId(Buffer.from(reverse(landed, row.rewrites ?? []), 'utf8'))
    if (got !== row.frozenBlob) {
      violations.push(
        `rule 1: ${path} reverses to ${got} and the row says ${row.frozenBlob}, so the rewrites do not describe the edit`
      )
      continue
    }
    reversed++
  }
  return { violations, reversed }
}

/** Rule 2. */
export function checkCoverage(departs, ledger) {
  const violations = []
  for (const path of Object.keys(departs)) {
    if (!(path in ledger)) violations.push(`rule 2: ${path} departs and no ledger row names it`)
  }
  for (const path of Object.keys(ledger)) {
    if (!(path in departs))
      violations.push(`rule 2: the ledger names ${path}, which is not a departs row of the manifest`)
  }
  return { violations }
}

/** Rule 3. */
export function checkDestinations(departs, ledger, exists) {
  const violations = []
  for (const [path, row] of Object.entries(ledger)) {
    const pkg = departs[path]
    if (row.verdict === 'pending') {
      if (row.to) violations.push(`rule 3: ${path} is pending and names a destination, ${row.to}`)
      continue
    }
    if (!row.to) {
      violations.push(`rule 3: ${path} is ${row.verdict} and names no destination`)
      continue
    }
    if (!exists(row.to)) violations.push(`rule 3: ${path} lands at ${row.to}, which is not on disk`)
    if (pkg && !row.to.startsWith(`packages/${pkg}/`))
      violations.push(
        `rule 3: ${path} departs to ${pkg} and the row lands it at ${row.to}, which is another package`
      )
  }
  return { violations }
}

/** Rule 4. */
export function checkVerdicts(ledger) {
  const violations = []
  const counts = Object.fromEntries(VERDICTS.map((v) => [v, 0]))
  for (const [path, row] of Object.entries(ledger)) {
    if (!VERDICTS.includes(row.verdict)) {
      violations.push(`rule 4: ${path} carries the verdict ${JSON.stringify(row.verdict)}, which is not one of the four`)
      continue
    }
    counts[row.verdict]++
    const pairs = row.rewrites ?? []
    if (row.verdict === 'pending') {
      if (pairs.length) violations.push(`rule 4: ${path} is pending and records ${pairs.length} rewrite(s)`)
      if (row.names) violations.push(`rule 4: ${path} is pending and carries a name census`)
      continue
    }
    if (!row.frozenBlob) violations.push(`rule 4: ${path} is ${row.verdict} and names no frozenBlob`)
    if (row.verdict === 'carried') {
      if (row.why) violations.push(`rule 4: ${path} is carried and carries a reason, which only rewritten takes`)
      if (!specifierOnly(pairs))
        violations.push(
          `rule 4: ${path} is carried and a rewrite reaches outside a string literal, so the body changed`
        )
    }
    if (row.verdict === 'rewritten') {
      const reasons = row.why ?? []
      if (!Array.isArray(reasons) || reasons.length === 0)
        violations.push(`rule 4: ${path} is rewritten and names no reason`)
      for (const r of Array.isArray(reasons) ? reasons : [])
        if (!(r in REASONS)) violations.push(`rule 4: ${path} is rewritten for ${r}, which is not in the vocabulary`)
      if (pairs.length && specifierOnly(pairs))
        violations.push(
          `rule 4: ${path} calls itself rewritten and changes nothing but a specifier, which is the cautious word taken for free`
        )
    }
    if (row.verdict === 'reimplemented') {
      if (pairs.length)
        violations.push(
          `rule 4: ${path} is reimplemented and records ${pairs.length} rewrite(s), so it claims a reversal it cannot have`
        )
      if (typeof row.why !== 'string' || row.why.length < WHY_FLOOR)
        violations.push(
          `rule 4: ${path} is reimplemented and its why is ${typeof row.why === 'string' ? row.why.length : 0} characters, under the floor of ${WHY_FLOOR}`
        )
      if (!row.names || !Array.isArray(row.names.kept) || !Array.isArray(row.names.dropped))
        violations.push(`rule 4: ${path} is reimplemented and carries no name census`)
      for (const d of row.names?.dropped ?? [])
        if (!d || typeof d.because !== 'string' || d.because.length === 0)
          violations.push(`rule 4: ${path} drops ${d?.name ?? '(unnamed)'} with no reason`)
    }
  }
  return { violations, counts }
}

/**
 * The census's one entry that is not an identifier. `export default` declares a binding the
 * IMPORTING module names, so `declaredNames` reports it as `default`, and it is also the name every
 * frozen consumer of these services imports. It therefore cannot be left out of the census, and it
 * cannot be judged the way every other name is: a PACKAGE-WIDE name set cannot answer for it,
 * because every module carrying a default export contributes the same `default`, and one anywhere in
 * the package would answer yes for all of them. Rule 5 judges this name against the row's OWN
 * landed module and every other name against the package.
 *
 * Until 2026-12-06 rule 7 filtered this name out instead, and the cost was measured rather than
 * argued: four censuses in this tree read `dropped: []` while three of their modules had dropped
 * the default binding, which is the one name their frozen consumers import. The ledger said nothing
 * was lost about the only loss that stopped a row from carrying.
 */
const DEFAULT_BINDING = 'default'

/**
 * Rule 5, the half that needs NO frozen tree: the census against the destination package. This is
 * the split the first version did not have, and it mattered. Reading the frozen declarations is the
 * only part of the census that needs the corpus, so a single rule left a bare run with rule 5
 * reporting every row unjudgeable, which is to say the one rule live in this tree today was inert
 * without an argument nothing in `npm run check` passes. The expensive half is this one, because it
 * is the half a word cannot fake: it reads the tree a reviewer edits.
 */
export function checkCensus(ledger, packageNamesOf, departs, bodyOf) {
  const violations = []
  let judged = 0
  let defaults = 0
  for (const [path, row] of Object.entries(ledger)) {
    if (row.verdict !== 'reimplemented' || !row.names) continue
    const kept = row.names.kept ?? []
    const dropped = (row.names.dropped ?? []).map((d) => d.name)
    const inPackage = packageNamesOf(departs[path])
    for (const n of kept)
      if (n !== DEFAULT_BINDING && !inPackage.has(n))
        violations.push(`rule 5: ${path} keeps ${n} and the ${departs[path]} package declares no such name`)
    for (const n of dropped)
      if (n !== DEFAULT_BINDING && inPackage.has(n))
        violations.push(`rule 5: ${path} drops ${n} and the ${departs[path]} package declares it, so the census is stale`)
    const keepsDefault = kept.includes(DEFAULT_BINDING)
    const dropsDefault = dropped.includes(DEFAULT_BINDING)
    if (keepsDefault || dropsDefault) {
      const landed = bodyOf ? bodyOf(row.to) : null
      if (landed === null) {
        violations.push(
          `rule 5: ${path} ${keepsDefault ? 'keeps' : 'drops'} the default binding and ${row.to} has no body to read it from`
        )
      } else {
        const declaresDefault = declaredNames(landed).includes(DEFAULT_BINDING)
        if (keepsDefault && !declaresDefault)
          violations.push(
            `rule 5: ${path} keeps the default binding and ${row.to} declares none, so a frozen consumer importing it by default does not compile`
          )
        if (dropsDefault && declaresDefault)
          violations.push(
            `rule 5: ${path} drops the default binding and ${row.to} declares one, so the census is stale`
          )
        defaults++
      }
    }
    judged++
  }
  return { violations, judged, defaults }
}

/**
 * Rule 7's second half: the census is COMPLETE over the frozen file's declarations. It widens with
 * the corpus for the same reason rule 7's first half does, and a bare run says NOT RUN rather than
 * reporting green over a census it could not read.
 *
 * IT USED TO FILTER `default` OUT OF THE FROZEN DECLARATIONS BY NAME, and that one clause is what
 * let three services drop their default binding with every gate green. The filter was not careless:
 * `default` is ambiguous in rule 5's package-wide set, so admitting it there would have reported a
 * genuine drop as stale whenever any sibling module carried one. What was wrong was the remedy.
 * Silencing the name in the rule that reads the FROZEN file hid the loss at its source, when the
 * place to pay was rule 5, which now judges this one name against the row's own landed module. See
 * {@link DEFAULT_BINDING}.
 */
export function checkCensusAgainstFrozen(ledger, frozenSourceOf) {
  const violations = []
  let judged = 0
  for (const [path, row] of Object.entries(ledger)) {
    if (row.verdict !== 'reimplemented' || !row.names) continue
    const frozen = frozenSourceOf(path)
    if (frozen === null) {
      violations.push(`rule 7: ${path} is reimplemented and its frozen body is unreadable, so the census cannot be completed`)
      continue
    }
    const declared = declaredNames(frozen)
    const listed = new Set([...(row.names.kept ?? []), ...(row.names.dropped ?? []).map((d) => d.name)])
    for (const n of declared)
      if (!listed.has(n))
        violations.push(`rule 7: ${path} declares ${n} in the frozen tree and the census neither keeps nor drops it`)
    for (const n of listed)
      if (!declared.includes(n))
        violations.push(`rule 7: ${path}'s census names ${n}, which the frozen file does not declare`)
    judged++
  }
  return { violations, judged }
}

/** The share of a landed body a single replacement may span before it is a restatement. */
const SWALLOW_SHARE = 0.9

/** Rule 6. */
export function checkPairs(ledger, bodyOf) {
  const violations = []
  let held = 0
  for (const [path, row] of Object.entries(ledger)) {
    const pairs = row.rewrites ?? []
    held += pairs.length
    const landed = pairs.length ? bodyOf(row.to) : null
    for (const [i, pair] of pairs.entries()) {
      if (!Array.isArray(pair) || pair.length !== 2) {
        violations.push(`rule 6: ${path} pair ${i} is not a two-element pair`)
        continue
      }
      const [from, to] = pair
      if (from === to) violations.push(`rule 6: ${path} pair ${i} has equal sides, so it records an edit that never happened`)
      if (to === '')
        violations.push(`rule 6: ${path} pair ${i} replaces with nothing, which has no position and cannot be reversed`)
      if (landed !== null && to !== '' && !landed.includes(to))
        violations.push(
          `rule 6: ${path} pair ${i} replaces ${JSON.stringify(to)}, which the landed body does not contain, so the row records an edit nobody made`
        )
      if (landed !== null && to !== '' && to.length >= SWALLOW_SHARE * landed.length)
        violations.push(
          `rule 6: ${path} pair ${i} replaces ${to.length} of the landed body's ${landed.length} characters, which is a restatement and not a rewrite`
        )
    }
  }
  return { violations, held }
}

/** Rule 7. */
export function checkFrozen(ledger, frozenBlobs) {
  const violations = []
  let held = 0
  for (const [path, row] of Object.entries(ledger)) {
    if (!row.frozenBlob) continue
    const real = frozenBlobs.get(path)
    if (real === undefined) {
      violations.push(`rule 7: ${path} is not a file of the frozen package at ${FROZEN_COMMIT}`)
      continue
    }
    if (real !== row.frozenBlob)
      violations.push(`rule 7: ${path} is ${real} in the frozen tree and the row says ${row.frozenBlob}`)
    else held++
  }
  return { violations, held }
}

/** Rule 8. */
export function checkCeiling(counts, ceiling = PENDING_CEILING) {
  const violations = []
  if (counts.pending > ceiling)
    violations.push(
      `rule 8: ${counts.pending} rows are pending and the ceiling in this file is ${ceiling}, so a row went back to pending`
    )
  return { violations, pending: counts.pending, ceiling }
}

/**
 * The four kinds that keep a directory inside a satellite, and the line between them and everything
 * else is a FRAMEWORK ROLE rather than a member count. ace loads a command, the HTTP kernel stacks a
 * middleware, Lucid maps a model and the emitter dispatches an event: each of the four is addressed
 * by something outside the package, so the directory names a role a reader of AdonisJS already
 * knows. `exceptions/` and `types/` are not such roles, which is why every satellite here carries
 * one flat `src/types.ts` and why `src/types/impersonation.ts` will land in it rather than in a
 * `src/types/` of its own.
 *
 * A member count was the alternative and it is worse in a way this repository has paid for: `metrics`
 * departs one middleware and `quotas` two, so a rule keyed on the count leaves `metrics/src/` with
 * its middleware flat while `quotas/src/middleware/` exists, and the rule a reader infers from the
 * tree is then a number rather than a reason. That is the "pin a spelling rather than a rule" shape
 * `CLAUDE.md` records in two guards.
 */
const KIND_DIRECTORIES = ['commands', 'events', 'middleware', 'models']

/**
 * Where a frozen path lands inside its satellite, DERIVED. The five clauses are the placement rules
 * of `DECISION-2026-12-06-satellite-layout.md` in the order that record states them, and they decide
 * all 62 `departs` rows, not only the 37 of the three packages that exist.
 *
 * `departs` is passed because clause 4 reads it: whether a group keeps its directory depends on
 * whether the group's own barrel is itself a departing row of the same package, which is a fact
 * about the manifest and needs no frozen tree. That is deliberate, so this rule is live under
 * `npm run check`, which passes no corpus: rule 5's first version was one undivided rule needing the
 * corpus and was therefore inert on the one run anybody makes.
 */
export function expectedDestination(path, pkg, departs = {}) {
  const base = `packages/${pkg}/`
  const parts = String(path).split('/')
  const file = parts[parts.length - 1]

  // 1. A stub keeps its whole path, because what reads it is `configure.ts`, by that path.
  if (parts[0] === 'stubs') return base + path

  // 2. A framework role keeps its directory.
  if (parts.length === 3 && parts[0] === 'src' && KIND_DIRECTORIES.includes(parts[1]))
    return `${base}src/${parts[1]}/${file}`

  // 3. `src/models/satellites/` loses the `satellites/` segment. It is sol's word for "this model
  // belongs to a satellite", which inside the satellite says nothing at all.
  if (parts.length === 4 && parts[0] === 'src' && parts[1] === 'models' && parts[2] === 'satellites')
    return `${base}src/models/${file}`

  // 4. A group two or more levels below `src/services/` keeps its directory name when it carries its
  // own barrel. The DEPTH is what separates a group from the subsystem root, and the subsystem root
  // is the package itself: `src/services/compliance/` becomes `src/`, so its barrel becomes the
  // package's own `src/index.ts` and its modules sit beside it. One level deeper, `controls/` holds a
  // barrel that DECLARES a name of its own, `builtInControls`, where the subsystem barrel declares
  // nothing and only re-exports. That measured difference is the argument; the mechanism here is the
  // depth and the barrel's presence, both of which this gate can read without the frozen tree.
  if (parts[0] === 'src' && parts[1] === 'services' && parts.length >= 5) {
    const group = parts[parts.length - 2]
    const barrel = [...parts.slice(0, -1), 'index.ts'].join('/')
    if (departs[barrel] === pkg) return `${base}src/${group}/${file}`
  }

  // 5. Everything else flattens to its basename beside the package's own modules.
  return `${base}src/${file}`
}

/**
 * Rule 9's floor for a declared divergence, in the spirit of {@link WHY_FLOOR} and lower than it: the
 * subject is one path and not a whole verdict, so the argument is shorter while still being an
 * argument rather than a word.
 */
const LAYOUT_WHY_FLOOR = 80

/** Rule 9. */
export function checkLayout(departs, ledger) {
  const violations = []
  let judged = 0
  let exceptions = 0
  for (const [path, row] of Object.entries(ledger)) {
    const pkg = departs[path]
    if (!row.to || !pkg) {
      if (row.layoutWhy)
        violations.push(
          `rule 9: ${path} declares a layout exception and names no destination the layout could disagree with`
        )
      continue
    }
    const want = expectedDestination(path, pkg, departs)
    if (row.to === want) {
      judged++
      if (row.layoutWhy)
        violations.push(
          `rule 9: ${path} declares a layout exception while landing exactly where the layout puts it, ${want}, so the row records a divergence that does not exist`
        )
      continue
    }
    if (!row.layoutWhy) {
      violations.push(
        `rule 9: ${path} lands at ${row.to} and the layout puts it at ${want}, with nothing declaring the divergence`
      )
      continue
    }
    if (String(row.layoutWhy).length < LAYOUT_WHY_FLOOR) {
      violations.push(
        `rule 9: ${path} diverges from the layout and its layoutWhy is ${String(row.layoutWhy).length} characters, under the floor of ${LAYOUT_WHY_FLOOR}`
      )
      continue
    }
    exceptions++
  }
  return { violations, judged, exceptions }
}

/** The `departs` rows of the generated manifest, as path to package. */
export function readDeparts(manifestText) {
  const out = {}
  for (const line of manifestText.split('\n')) {
    if (!line.startsWith('| `')) continue
    const cells = line.split('|').map((s) => s.trim())
    if (cells[5] !== 'departs') continue
    const file = cells[1].replace(/`/g, '')
    const pkg = cells[3].replace(/`/g, '').replace('@adonisjs-lasagna/', '')
    out[file] = pkg
  }
  return out
}

export function validate(corpus) {
  const { departs, ledger, bodyOf, exists, frozenSourceOf, packageNamesOf, frozenBlobs } = corpus
  const violations = []
  const r2 = checkCoverage(departs, ledger)
  const r3 = checkDestinations(departs, ledger, exists)
  const r4 = checkVerdicts(ledger)
  const r6 = checkPairs(ledger, bodyOf)
  const r1 = checkReversal(ledger, bodyOf)
  const r5 = checkCensus(ledger, packageNamesOf, departs, bodyOf)
  const r8 = checkCeiling(r4.counts, corpus.ceiling)
  const r9 = checkLayout(departs, ledger)
  const r7 = frozenBlobs ? checkFrozen(ledger, frozenBlobs) : null
  const r7b = frozenBlobs ? checkCensusAgainstFrozen(ledger, frozenSourceOf) : null
  for (const r of [r1, r2, r3, r4, r5, r6, r8, r9]) violations.push(...r.violations)
  for (const r of [r7, r7b]) if (r) violations.push(...r.violations)
  return {
    violations,
    rows: Object.keys(ledger).length,
    departs: Object.keys(departs).length,
    counts: r4.counts,
    reversed: r1.reversed,
    censusJudged: r5.judged,
    censusDefaults: r5.defaults,
    frozenHeld: r7 ? r7.held : null,
    censusCompleted: r7b ? r7b.judged : null,
    pending: r8.pending,
    ceiling: r8.ceiling,
    layoutJudged: r9.judged,
    layoutExceptions: r9.exceptions,
    pairsHeld: r6.held,
  }
}

/**
 * Directories that are inside a package and are not its source. Each is named with its reason,
 * because an exclusion list is the shape this gate refuses elsewhere and the only thing that makes
 * one honest is that a reader can disagree with each entry.
 */
const NOT_SOURCE = new Set([
  'node_modules', // another package's code, and it declares thousands of names
  'build', // the compiled output of this same source, so it would count every name twice
  'dist', // the same, under the other name a build has used here
  'coverage', // instrumented copies, which carry the declarations of the source they measure
  'tests', // a fixture may legitimately name a dropped symbol in order to assert it is gone
  'etc', // the api-extractor goldens, which are reports about declarations and not declarations
])

/**
 * Every TypeScript source of a package, found by WALKING THE DISK.
 *
 * THIS READS THE DISK AND NOT `git ls-files`, AND THE FIRST VERSION DID THE OPPOSITE. Mutant 3 of
 * `_evidence/round-2026-12-06/kill-satellite-carry-mutants.mjs` SURVIVED against it: a dropped name
 * written back into a NEW file is untracked until somebody stages it, so the git index does not
 * list it and rule 5 reported seven censuses held while the name it says is gone was sitting in the
 * package. The mutant was written to tell a tree walk from a hard-coded list, which is wave 9's
 * finding, and it found a third reading underneath both: the index is not the tree either.
 */
export function sourceFilesOf(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (NOT_SOURCE.has(entry.name)) continue
      sourceFilesOf(join(dir, entry.name), out)
      continue
    }
    if (entry.isFile() && /\.ts$/.test(entry.name) && !/\.d\.ts$/.test(entry.name))
      out.push(join(dir, entry.name))
  }
  return out
}

function corpusFrom(argv, env = process.env) {
  const i = argv.indexOf('--corpus')
  if (i >= 0 && argv[i + 1]) return argv[i + 1]
  return env.SOL_FROZEN_CORPUS ?? null
}

function frozenBlobsFrom(corpusDir) {
  const out = execFileSync('git', ['-C', corpusDir, 'ls-tree', '-r', FROZEN_COMMIT, `${FROZEN_PACKAGE}/`], {
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  })
  const map = new Map()
  for (const line of out.split('\n')) {
    const m = /^\d+ blob ([0-9a-f]{40})\t(.+)$/.exec(line)
    if (!m) continue
    map.set(m[2].slice(FROZEN_PACKAGE.length + 1), m[1])
  }
  return map
}

function realCorpus(corpusDir) {
  const manifestText = readFileSync(join(ROOT, MANIFEST), 'utf8')
  const departs = readDeparts(manifestText)
  const ledger = JSON.parse(readFileSync(join(ROOT, LEDGER), 'utf8'))
  delete ledger._

  const packages = new Set(Object.values(departs))
  const namesByPackage = new Map()
  for (const pkg of packages) {
    const names = new Set()
    for (const f of sourceFilesOf(join(ROOT, 'packages', pkg)))
      for (const n of declaredNames(readFileSync(f, 'utf8'))) names.add(n)
    namesByPackage.set(pkg, names)
  }

  return {
    departs,
    ledger,
    bodyOf: (to) => (to && existsSync(join(ROOT, to)) ? readFileSync(join(ROOT, to), 'utf8') : null),
    exists: (to) => existsSync(join(ROOT, to)),
    frozenSourceOf: (path) => {
      if (!corpusDir) return null
      const abs = join(corpusDir, FROZEN_PACKAGE, path)
      return existsSync(abs) ? readFileSync(abs, 'utf8') : null
    },
    packageNamesOf: (pkg) => namesByPackage.get(pkg) ?? new Set(),
    frozenBlobs: corpusDir ? frozenBlobsFrom(corpusDir) : null,
  }
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (label, ok) => {
    cases++
    if (!ok) failures++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${label}`)
  }

  const FROZEN = "import { A } from '../../x.js'\nexport const a = 1\n"
  const LANDED = "import { A } from '@adonisjs-lasagna/sol/types'\nexport const a = 1\n"
  const BLOB = blobId(Buffer.from(FROZEN, 'utf8'))
  const SPEC_PAIR = [["from '../../x.js'", "from '@adonisjs-lasagna/sol/types'"]]

  const base = {
    departs: { 'src/a.ts': 'metrics' },
    ledger: {
      'src/a.ts': {
        to: 'packages/metrics/src/a.ts',
        frozenBlob: BLOB,
        verdict: 'carried',
        rewrites: SPEC_PAIR,
      },
    },
    bodyOf: () => LANDED,
    exists: () => true,
    frozenSourceOf: () => FROZEN,
    packageNamesOf: () => new Set(['a']),
    frozenBlobs: new Map([['src/a.ts', BLOB]]),
    ceiling: 0,
  }
  const run = (over = {}) => validate({ ...base, ...over })

  say('a clean carried row passes every rule', run().violations.length === 0)
  say('and the reversal is counted rather than assumed', run().reversed === 1)
  say(
    'two specifiers of DIFFERENT LENGTHS still read as specifier-only, which the first blankStrings got wrong and made the carried verdict unreachable',
    specifierOnly([["from '../../x.js'", "from '@adonisjs-lasagna/sol/types'"]])
  )
  say(
    'a change in the code AROUND a specifier is not specifier-only, so the placeholder did not blank too much',
    !specifierOnly([["import { A } from '../x.js'", "import { B } from '../x.js'"]])
  )
  say(
    'a malformed pair is not specifier-only and does not crash rule 4, which runs over the same rows as rule 6',
    !specifierOnly([['only-one-side']])
  )

  // Rule 1
  say(
    'a landed body edited with no pair for it is red',
    run({ bodyOf: () => LANDED.replace('const a = 1', 'const a = 2') }).violations.some((v) =>
      v.startsWith('rule 1')
    )
  )
  say(
    'a pair describing an edit that was not made is red',
    run({
      ledger: {
        'src/a.ts': { ...base.ledger['src/a.ts'], rewrites: [["from '../../x.js'", "from '@adonisjs-lasagna/sol/sdk'"]] },
      },
    }).violations.some((v) => v.startsWith('rule 1'))
  )
  say(
    'a row whose destination has no body is red and says so',
    run({ bodyOf: () => null }).violations.some((v) => v.includes('no body to reverse'))
  )
  say(
    'pairs reverse LAST FIRST, so a nested pair still reaches the frozen blob',
    (() => {
      const landed = "import { A } from 'two'\nexport const a = 1\n"
      const rewrites = [
        ["from '../../x.js'", "from 'one'"],
        ["from 'one'", "from 'two'"],
      ]
      return (
        checkReversal(
          { 'src/a.ts': { to: 'x', frozenBlob: BLOB, verdict: 'carried', rewrites } },
          () => landed
        ).violations.length === 0
      )
    })()
  )

  // Rule 2
  say(
    'a departs row with no ledger row is red',
    run({ departs: { 'src/a.ts': 'metrics', 'src/b.ts': 'quotas' } }).violations.some((v) =>
      v.includes('departs and no ledger row names it')
    )
  )
  say(
    'a ledger row naming a file the manifest does not send away is red',
    run({ departs: {} }).violations.some((v) => v.includes('not a departs row of the manifest'))
  )

  // Rule 3
  say(
    'a body row with no destination is red',
    run({
      ledger: { 'src/a.ts': { frozenBlob: BLOB, verdict: 'carried', rewrites: [] } },
    }).violations.some((v) => v.includes('names no destination'))
  )
  say(
    'a destination that is not on disk is red',
    run({ exists: () => false }).violations.some((v) => v.includes('not on disk'))
  )
  say(
    'a row landing in another package than the manifest names is red',
    run({
      ledger: { 'src/a.ts': { ...base.ledger['src/a.ts'], to: 'packages/quotas/src/a.ts' } },
    }).violations.some((v) => v.includes('which is another package'))
  )
  say(
    'a pending row naming a destination is red',
    run({
      ledger: { 'src/a.ts': { verdict: 'pending', to: 'packages/metrics/src/a.ts' } },
      ceiling: 1,
    }).violations.some((v) => v.includes('is pending and names a destination'))
  )

  // Rule 4
  say(
    'a verdict outside the four is red',
    run({ ledger: { 'src/a.ts': { ...base.ledger['src/a.ts'], verdict: 'moved' } } }).violations.some(
      (v) => v.includes('which is not one of the four')
    )
  )
  say(
    'a carried row whose rewrite reaches outside a string is red',
    run({
      ledger: {
        'src/a.ts': {
          ...base.ledger['src/a.ts'],
          rewrites: [['export const a = 1', 'export const b = 1']],
        },
      },
    }).violations.some((v) => v.includes('reaches outside a string literal'))
  )
  say(
    'a rewritten row with no reason is red',
    run({
      ledger: {
        'src/a.ts': { ...base.ledger['src/a.ts'], verdict: 'rewritten', why: [] },
      },
    }).violations.some((v) => v.includes('names no reason'))
  )
  say(
    'a rewritten row whose reason is outside the vocabulary is red',
    run({
      ledger: {
        'src/a.ts': { ...base.ledger['src/a.ts'], verdict: 'rewritten', why: ['because-i-said-so'] },
      },
    }).violations.some((v) => v.includes('which is not in the vocabulary'))
  )
  // THE NULL ARM OF THE CASE ABOVE, and it is here because the tenth word landed on 2026-12-07 and
  // the case above would have stayed green whether or not the vocabulary had learned it. A rule that
  // refuses an unknown word proves nothing about which words are known, so the word every later row
  // of this class will carry is held by name in the direction that matters.
  say(
    'and `guard-refused`, the tenth word, is admitted',
    run({
      ledger: {
        'src/a.ts': {
          ...base.ledger['src/a.ts'],
          verdict: 'rewritten',
          why: ['guard-refused'],
          rewrites: [['const a = 1', 'const a = 2']],
        },
      },
    }).violations.every((v) => !v.includes('vocabulary'))
  )
  // AND THE SAME FOR THE ELEVENTH, which landed on 2026-12-09 with the two metrics command rows. The
  // case above is a copy and that is the point: the pair of them is the whole of what holds this
  // vocabulary's two newest members, since rule 4 reads a table and a table is data a hand can lose.
  say(
    'and `satellite-api`, the eleventh word, is admitted',
    run({
      ledger: {
        'src/a.ts': {
          ...base.ledger['src/a.ts'],
          verdict: 'rewritten',
          why: ['satellite-api'],
          rewrites: [['const a = 1', 'const a = 2']],
        },
      },
    }).violations.every((v) => !v.includes('vocabulary'))
  )
  say(
    'a rewritten row that changes nothing but a specifier is red, which is the cautious word taken for free',
    run({
      ledger: {
        'src/a.ts': { ...base.ledger['src/a.ts'], verdict: 'rewritten', why: ['doc-comment'] },
      },
    }).violations.some((v) => v.includes('the cautious word taken for free'))
  )
  say(
    'a carried row carrying a reason is red, because only rewritten takes one',
    run({
      ledger: { 'src/a.ts': { ...base.ledger['src/a.ts'], why: ['doc-comment'] } },
    }).violations.some((v) => v.includes('only rewritten takes'))
  )
  say(
    'a pending row recording a rewrite is red',
    run({
      ledger: { 'src/a.ts': { verdict: 'pending', rewrites: SPEC_PAIR } },
      ceiling: 1,
    }).violations.some((v) => v.includes('is pending and records'))
  )
  say(
    'a body row with no frozenBlob is red',
    run({
      ledger: { 'src/a.ts': { to: 'packages/metrics/src/a.ts', verdict: 'carried', rewrites: SPEC_PAIR } },
    }).violations.some((v) => v.includes('names no frozenBlob'))
  )

  // Rule 4, the reimplemented branch, and rule 5
  const REIMPL_FROZEN = 'export const kept = 1\nexport const gone = 2\n'
  const REIMPL_BLOB = blobId(Buffer.from(REIMPL_FROZEN, 'utf8'))
  const reimpl = (over = {}) => ({
    'src/a.ts': {
      to: 'packages/metrics/src/a.ts',
      frozenBlob: REIMPL_BLOB,
      verdict: 'reimplemented',
      why: 'The satellite answers this demand with code written here, against a seam rather than the container, so there is no sequence of rewrites that reaches the frozen bytes.',
      names: { kept: ['kept'], dropped: [{ name: 'gone', because: 'the drain that read it departs too' }] },
      ...over,
    },
  })
  const reimplBase = {
    ...base,
    ledger: reimpl(),
    frozenSourceOf: () => REIMPL_FROZEN,
    packageNamesOf: () => new Set(['kept']),
    frozenBlobs: new Map([['src/a.ts', REIMPL_BLOB]]),
  }
  say('a clean reimplemented row passes', validate(reimplBase).violations.length === 0)
  say('and its census is counted', validate(reimplBase).censusJudged === 1)
  say(
    'a reimplemented row recording a rewrite is red, because it claims a reversal it cannot have',
    validate({ ...reimplBase, ledger: reimpl({ rewrites: SPEC_PAIR }) }).violations.some((v) =>
      v.includes('claims a reversal it cannot have')
    )
  )
  say(
    'a reimplemented row whose why is under the floor is red',
    validate({ ...reimplBase, ledger: reimpl({ why: 'it was easier' }) }).violations.some((v) =>
      v.includes('under the floor')
    )
  )
  say(
    'a reimplemented row with no census is red',
    validate({ ...reimplBase, ledger: reimpl({ names: undefined }) }).violations.some((v) =>
      v.includes('carries no name census')
    )
  )
  say(
    'a dropped name with no reason is red',
    validate({
      ...reimplBase,
      ledger: reimpl({ names: { kept: ['kept'], dropped: [{ name: 'gone' }] } }),
    }).violations.some((v) => v.includes('with no reason'))
  )
  say(
    'a frozen name the census neither keeps nor drops is red, which is the half a word cannot fake',
    validate({
      ...reimplBase,
      ledger: reimpl({ names: { kept: ['kept'], dropped: [] } }),
    }).violations.some((v) => v.includes('neither keeps nor drops it'))
  )
  say(
    'a census naming something the frozen file does not declare is red',
    validate({
      ...reimplBase,
      ledger: reimpl({
        names: { kept: ['kept', 'invented'], dropped: [{ name: 'gone', because: 'x' }] },
      }),
    }).violations.some((v) => v.includes('which the frozen file does not declare'))
  )
  say(
    'a kept name the destination package does not declare is red',
    validate({ ...reimplBase, packageNamesOf: () => new Set() }).violations.some((v) =>
      v.includes('declares no such name')
    )
  )
  say(
    'a dropped name the destination package DOES declare is red, so the census cannot go stale quietly',
    validate({ ...reimplBase, packageNamesOf: () => new Set(['kept', 'gone']) }).violations.some((v) =>
      v.includes('so the census is stale')
    )
  )
  say(
    'a reimplemented row whose frozen body cannot be read is reported rather than passed over',
    validate({ ...reimplBase, frozenSourceOf: () => null }).violations.some((v) =>
      v.includes('the census cannot be completed')
    )
  )
  say(
    "rule 5's expensive half needs NO corpus, so a bare run still holds the census against the tree",
    validate({ ...reimplBase, frozenBlobs: null, packageNamesOf: () => new Set() }).violations.some(
      (v) => v.includes('declares no such name')
    )
  )
  say(
    'and a bare run reports the completeness half as not run rather than green',
    validate({ ...reimplBase, frozenBlobs: null }).censusCompleted === null
  )
  // Rule 5 and rule 7 over the DEFAULT BINDING. Until 2026-12-06 rule 7 filtered this name out of
  // the frozen declarations, and the single case that lived here passed BECAUSE of that filter: its
  // census keeps `ctl` and says nothing at all about the default binding its own fixture declares.
  // The cost in this tree was four censuses reading `dropped: []` while three of their modules had
  // dropped the one name their frozen consumers import. These cases hold both directions of the
  // claim and, in the last one, the mechanism, since a package-wide set would pass it.
  const DEFAULT_FROZEN = 'const ctl = {}\nexport default ctl\n'
  const DEFAULT_BLOB = blobId(Buffer.from(DEFAULT_FROZEN, 'utf8'))
  const WITH_DEFAULT = 'const ctl = {}\nexport default ctl\n'
  const WITHOUT_DEFAULT = 'export const ctl = {}\n'
  const defaultCase = (over = {}, names = { kept: ['ctl', 'default'], dropped: [] }) => ({
    ...reimplBase,
    ledger: reimpl({ frozenBlob: DEFAULT_BLOB, names }),
    frozenSourceOf: () => DEFAULT_FROZEN,
    packageNamesOf: () => new Set(['ctl']),
    frozenBlobs: new Map([['src/a.ts', DEFAULT_BLOB]]),
    bodyOf: () => WITH_DEFAULT,
    ...over,
  })
  const DROPS_DEFAULT = {
    kept: ['ctl'],
    dropped: [{ name: 'default', because: 'the only consumer that imported it by default departed too' }],
  }
  say(
    'a row KEEPING the default binding against a landed module that declares one passes',
    validate(defaultCase()).violations.length === 0
  )
  say(
    'and the default claim is COUNTED, so the rule cannot go inert without the count saying so',
    validate(defaultCase()).censusDefaults === 1
  )
  say(
    'a frozen default binding the census neither keeps nor drops is red, which the old filter made invisible',
    validate(defaultCase({}, { kept: ['ctl'], dropped: [] })).violations.some((v) =>
      v.includes('neither keeps nor drops it')
    )
  )
  say(
    'a row keeping the default binding whose landed module declares none is red, which is the shape three services shipped',
    validate(defaultCase({ bodyOf: () => WITHOUT_DEFAULT })).violations.some((v) =>
      v.includes('declares none')
    )
  )
  say(
    'a row DROPPING the default binding whose landed module declares none passes, so the honest drop is recordable',
    validate(defaultCase({ bodyOf: () => WITHOUT_DEFAULT }, DROPS_DEFAULT)).violations.length === 0
  )
  say(
    'a row dropping the default binding whose landed module declares one is red, so that census cannot go stale either',
    validate(defaultCase({}, DROPS_DEFAULT)).violations.some((v) =>
      v.includes('declares one, so the census is stale')
    )
  )
  say(
    "the default binding is judged against the ROW'S OWN module and never the package, which is the half a package-wide set cannot answer",
    validate(
      defaultCase({
        bodyOf: () => WITHOUT_DEFAULT,
        packageNamesOf: () => new Set(['ctl', 'default']),
      })
    ).violations.some((v) => v.includes('declares none'))
  )
  say(
    'a default claim whose landed body cannot be read is reported rather than passed over',
    validate(defaultCase({ bodyOf: () => null })).violations.some((v) =>
      v.includes('has no body to read it from')
    )
  )

  // Rule 6
  say(
    'a pair with equal sides is red, which rule 1 cannot see',
    run({
      ledger: {
        'src/a.ts': { ...base.ledger['src/a.ts'], rewrites: [["from '../../x.js'", "from '../../x.js'"]] },
      },
      bodyOf: () => FROZEN,
    }).violations.some((v) => v.includes('equal sides'))
  )
  say(
    'a pair replacing with nothing is red',
    run({
      ledger: { 'src/a.ts': { ...base.ledger['src/a.ts'], rewrites: [["from '../../x.js'", '']] } },
      bodyOf: () => FROZEN,
    }).violations.some((v) => v.includes('has no position'))
  )
  say(
    'a pair whose replacement is nowhere in the landed body is red, so a row cannot claim an edit nobody made',
    run({
      ledger: {
        'src/a.ts': {
          ...base.ledger['src/a.ts'],
          rewrites: [...SPEC_PAIR, ["'the frozen prose'", "'the prose nobody wrote'"]],
        },
      },
    }).violations.some((v) => v.includes('the landed body does not contain'))
  )
  say(
    'and rule 1 is GREEN over that row, which is why the clause is rule 6 and not a hash',
    !run({
      ledger: {
        'src/a.ts': {
          ...base.ledger['src/a.ts'],
          rewrites: [...SPEC_PAIR, ["'the frozen prose'", "'the prose nobody wrote'"]],
        },
      },
    }).violations.some((v) => v.startsWith('rule 1'))
  )
  say(
    'a malformed pair is reported rather than crashing the run',
    run({
      ledger: { 'src/a.ts': { ...base.ledger['src/a.ts'], rewrites: [['only-one-side']] } },
    }).violations.some((v) => v.includes('not a two-element pair'))
  )
  say(
    'a pair restating the whole landed body is red, which is the one way a hand-typed reversal could pass rule 1',
    run({
      ledger: {
        'src/a.ts': { ...base.ledger['src/a.ts'], rewrites: [[FROZEN, LANDED]] },
      },
    }).violations.some((v) => v.includes('a restatement and not a rewrite'))
  )
  say(
    'and such a pair DOES reverse to the frozen blob, so rule 1 alone would have passed it',
    checkReversal(
      { 'src/a.ts': { to: 'x', frozenBlob: BLOB, verdict: 'rewritten', rewrites: [[FROZEN, LANDED]] } },
      () => LANDED
    ).violations.length === 0
  )
  say(
    'an ordinary specifier pair is well under the restatement share',
    run().violations.length === 0
  )

  // Rule 7
  say(
    'a frozenBlob that disagrees with the frozen tree is red',
    run({ frozenBlobs: new Map([['src/a.ts', 'f'.repeat(40)]]) }).violations.some((v) =>
      v.startsWith('rule 7')
    )
  )
  say(
    'a row naming a file the frozen package does not hold is red',
    run({ frozenBlobs: new Map() }).violations.some((v) => v.includes('not a file of the frozen package'))
  )
  say('without a corpus rule 7 is not run and reports null', run({ frozenBlobs: null }).frozenHeld === null)
  say('with a corpus rule 7 counts what it held', run().frozenHeld === 1)

  // Rule 8
  say(
    'more pending rows than the ceiling is red',
    validate({
      ...base,
      ledger: { 'src/a.ts': { verdict: 'pending' } },
      departs: { 'src/a.ts': 'metrics' },
      ceiling: 0,
    }).violations.some((v) => v.startsWith('rule 8'))
  )
  say(
    'pending rows at the ceiling pass',
    validate({
      ...base,
      ledger: { 'src/a.ts': { verdict: 'pending' } },
      departs: { 'src/a.ts': 'metrics' },
      ceiling: 1,
    }).violations.length === 0
  )

  // readDeparts
  say(
    'readDeparts reads the verdict column and not the vocabulary table above it',
    (() => {
      const text = [
        '| departs | 62 | Nothing lands in sol and the file is wave 10s to carry |',
        '| File | Core reach | To | Entry | Verdict | Why | Changed by |',
        '| `src/a.ts` | named | `@adonisjs-lasagna/metrics` | unpublished | departs |  |  |',
        '| `src/b.ts` | `.` | `packages/sol/src/b.ts` | `.` | carried |  |  |',
      ].join('\n')
      const d = readDeparts(text)
      return Object.keys(d).length === 1 && d['src/a.ts'] === 'metrics'
    })()
  )

  // The corpus reader, whose first version read the git index and let mutant 3 live. A self-test
  // cannot plant an UNTRACKED file without writing into the package, so the index-versus-disk half
  // is the campaign's to prove and these cases hold the rest: that the walk is recursive and that
  // it refuses the directories inside a package that are not its source.
  const metricsDir = join(ROOT, 'packages', 'metrics')
  const walked = sourceFilesOf(metricsDir).map((f) => f.slice(metricsDir.length + 1).replace(/\\/g, '/'))
  say('the corpus walk is recursive, so a nested adapter is in it', walked.includes('src/adapters/redis_counter_store.ts'))
  say('and it reaches the provider beside src/', walked.includes('providers/metrics_provider.ts'))
  say('it excludes tests, where a fixture may name a dropped symbol to assert it is gone', !walked.some((f) => f.startsWith('tests/')))
  say('it excludes etc/, which holds reports about declarations and not declarations', !walked.some((f) => f.startsWith('etc/')))
  say('it excludes node_modules and build output', !walked.some((f) => /^(node_modules|build|dist|coverage)\//.test(f)))
  say('and it found something, so the walk is not silently empty', walked.length > 0)
  say(
    "a package that does not exist yet walks to nothing rather than throwing, which four of this wave's seven are",
    sourceFilesOf(join(ROOT, 'packages', 'webhooks')).length === 0
  )
  say(
    'and a row claiming a body in an absent package is red on both counts, destination and census',
    (() => {
      const out = validate({
        ...reimplBase,
        departs: { 'src/a.ts': 'webhooks' },
        exists: () => false,
        packageNamesOf: () => new Set(),
      })
      return (
        out.violations.some((v) => v.includes('not on disk')) &&
        out.violations.some((v) => v.includes('declares no such name'))
      )
    })()
  )

  // Rule 9, the layout. The derivation cases name the real frozen paths they came from, because a
  // fixture path proves the arithmetic and a real one proves the arithmetic is about this wave.
  const LAYOUT_DEPARTS = {
    'src/commands/tenant_metrics_flush.ts': 'metrics',
    'src/events/metric_recorded.ts': 'metrics',
    'src/models/satellites/tenant_metric.ts': 'metrics',
    'src/rollup.ts': 'metrics',
    'src/services/metrics/flusher.ts': 'metrics',
    'src/services/doctor/checks/metrics_freshness_check.ts': 'metrics',
    'stubs/migrations/create_tenant_metrics_table.stub': 'metrics',
    'src/services/compliance/index.ts': 'compliance',
    'src/services/compliance/types.ts': 'compliance',
    'src/services/compliance/controls/index.ts': 'compliance',
    'src/services/compliance/controls/data_retention_control.ts': 'compliance',
  }
  const dest = (p) => expectedDestination(p, LAYOUT_DEPARTS[p], LAYOUT_DEPARTS)
  say(
    'rule 1 of the layout: a stub keeps its whole path, because configure.ts copies it by that path',
    dest('stubs/migrations/create_tenant_metrics_table.stub') ===
      'packages/metrics/stubs/migrations/create_tenant_metrics_table.stub'
  )
  say(
    'rule 2: a framework role keeps its directory',
    dest('src/commands/tenant_metrics_flush.ts') === 'packages/metrics/src/commands/tenant_metrics_flush.ts' &&
      dest('src/events/metric_recorded.ts') === 'packages/metrics/src/events/metric_recorded.ts'
  )
  say(
    "rule 3: `models/satellites/` loses the segment that says \"belongs to a satellite\" inside the satellite",
    dest('src/models/satellites/tenant_metric.ts') === 'packages/metrics/src/models/tenant_metric.ts'
  )
  say(
    'rule 4: a group below the subsystem keeps its directory when it carries its own barrel',
    dest('src/services/compliance/controls/data_retention_control.ts') ===
      'packages/compliance/src/controls/data_retention_control.ts' &&
      dest('src/services/compliance/controls/index.ts') === 'packages/compliance/src/controls/index.ts'
  )
  say(
    'rule 4 is the BARREL and not the depth alone: `doctor/checks/` is just as deep and has no barrel row, so it flattens',
    dest('src/services/doctor/checks/metrics_freshness_check.ts') ===
      'packages/metrics/src/metrics_freshness_check.ts'
  )
  say(
    'and the subsystem root is the package, so ITS barrel becomes the package barrel rather than a `src/compliance/`',
    dest('src/services/compliance/index.ts') === 'packages/compliance/src/index.ts' &&
      dest('src/services/compliance/types.ts') === 'packages/compliance/src/types.ts'
  )
  say(
    'rule 5: everything else flattens to its basename',
    dest('src/rollup.ts') === 'packages/metrics/src/rollup.ts' &&
      dest('src/services/metrics/flusher.ts') === 'packages/metrics/src/flusher.ts'
  )
  const layoutRow = (over) => ({
    departs: { 'src/services/metrics/flusher.ts': 'metrics' },
    ledger: { 'src/services/metrics/flusher.ts': { verdict: 'reimplemented', to: 'packages/metrics/src/flusher.ts', ...over } },
  })
  say(
    'a row landing where the layout puts it is judged rather than merely accepted',
    (() => {
      const r = checkLayout(layoutRow({}).departs, layoutRow({}).ledger)
      return r.violations.length === 0 && r.judged === 1 && r.exceptions === 0
    })()
  )
  say(
    'a row landing somewhere else with nothing declaring it is red, which is the whole reason this rule exists beside rule 3',
    (() => {
      const row = layoutRow({ to: 'packages/metrics/src/whatever.ts' })
      return checkLayout(row.departs, row.ledger).violations.some((v) => v.startsWith('rule 9'))
    })()
  )
  say(
    'a declared divergence under the floor is red, so the exception is an argument and not a word',
    (() => {
      const row = layoutRow({ to: 'packages/metrics/src/whatever.ts', layoutWhy: 'because' })
      return checkLayout(row.departs, row.ledger).violations.some((v) => v.includes('under the floor'))
    })()
  )
  say(
    'a declared divergence over the floor passes and is COUNTED as an exception rather than disappearing',
    (() => {
      const row = layoutRow({
        to: 'packages/metrics/src/whatever.ts',
        layoutWhy:
          'the module was absorbed into another on 2026-11-11 and no derivation over a path can give that, so the row names the file it landed inside',
      })
      const r = checkLayout(row.departs, row.ledger)
      return r.violations.length === 0 && r.exceptions === 1 && r.judged === 0
    })()
  )
  say(
    'an INVENTED exception is red, for rule 6 of this gate\'s reason: it sends a reader looking for a divergence that is not there',
    (() => {
      const row = layoutRow({
        layoutWhy:
          'a reason long enough to clear the floor, on a row that lands exactly where the layout already puts it',
      })
      return checkLayout(row.departs, row.ledger).violations.some((v) => v.includes('does not exist'))
    })()
  )
  say(
    'a pending row that declares a layout exception is red, since it names no destination to diverge from',
    (() => {
      const departs = { 'src/rollup.ts': 'metrics' }
      const ledger = { 'src/rollup.ts': { verdict: 'pending', layoutWhy: 'a reason long enough to clear the floor on a row that has not landed anything at all yet' } }
      return checkLayout(departs, ledger).violations.some((v) => v.includes('names no destination'))
    })()
  )

  // The real tree, which is where the last cases belong.
  const corpusDir = corpusFrom(process.argv)
  const real = validate(realCorpus(corpusDir))
  say('the real ledger is clean', real.violations.length === 0)
  for (const line of real.violations) console.log(`      ${line}`)
  say(
    'the real subject is the whole departs set and not a subset',
    real.departs === real.rows && real.departs > 0
  )
  say(
    'anti-inert for rule 1: the real run REVERSED at least one applied body, which was false until 2026-12-06 and is what the first applied row bought',
    real.reversed > 0 && real.counts.carried + real.counts.rewritten === real.reversed
  )
  say(
    'anti-inert for rule 5: the real run held at least one name census',
    real.counts.reimplemented > 0 && real.censusJudged === real.counts.reimplemented
  )
  say(
    'and rule 6 is reported by its COUNT rather than by a sentence, so the day a pair lands this stops reading as a declaration',
    typeof real.pairsHeld === 'number' && real.pairsHeld === Object.values(realCorpus(corpusDir).ledger).reduce((n, r) => n + (r?.rewrites?.length ?? 0), 0)
  )
  say(
    'anti-inert for rule 9: the real run DERIVED a destination for every row that claims one, so the layout is held in this tree and not only in the fixtures above',
    real.layoutJudged + real.layoutExceptions === real.counts.carried + real.counts.rewritten + real.counts.reimplemented
  )

  console.log(`check-satellite-carried-diff --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) {
    process.exit(selfTest() ? 0 : 1)
  }
  const corpusDir = corpusFrom(process.argv)
  const out = validate(realCorpus(corpusDir))
  for (const line of out.violations) console.error(`VIOLACION  ${line}`)
  if (out.violations.length === 0) {
    const c = out.counts
    console.log(
      `check-satellite-carried-diff: ${out.rows} row(s) over ${out.departs} departs row(s), ${c.carried} carried, ${c.rewritten} rewritten, ${c.reimplemented} reimplemented, ${c.pending} pending (ceiling ${out.ceiling})`
    )
    console.log(
      `check-satellite-carried-diff: ${out.reversed} body/bodies reversed to their frozen blob, ${out.censusJudged} name census/censuses held against the tree, ${out.censusDefaults} of them claiming a default binding judged against the row's own module`
    )
    console.log(
      out.frozenHeld === null
        ? 'check-satellite-carried-diff: rule 7 NOT RUN in both halves, no frozen corpus given, so no frozenBlob was held and no census was completed'
        : `check-satellite-carried-diff: rule 7 held ${out.frozenHeld} frozenBlob(s) and completed ${out.censusCompleted} census/censuses against ${FROZEN_PACKAGE} at ${FROZEN_COMMIT}`
    )
    console.log(
      `check-satellite-carried-diff: rule 9 derived the destination of ${out.layoutJudged} row(s) from the layout and ${out.layoutExceptions} declared a divergence with its reason`
    )
    // This line was a SENTENCE until 2026-12-06 and it said that rules 1 and 6 have no subject
    // until a row is applied by a tool. The commit that applied the first row made half of it
    // false, in the file whose whole subject is a number outliving its measurement, so what it
    // prints now is DERIVED from the run: `reversed` is rule 1's real subject and `pairsHeld` is
    // rule 6's. A reader gets a count and not a claim, and the declaration only appears while the
    // count that justifies it is zero.
    const noSubject = []
    if (out.reversed === 0) noSubject.push('1')
    if (out.pairsHeld === 0) noSubject.push('6')
    console.log(
      noSubject.length === 0
        ? `check-satellite-carried-diff: rule 1 held ${out.reversed} applied body/bodies and rule 6 held ${out.pairsHeld} pair(s), so both have a subject in this tree`
        : `check-satellite-carried-diff: rule ${noSubject.join(' and rule ')} ${noSubject.length > 1 ? 'have' : 'has'} NO SUBJECT in this tree, measured here and not declared: ${out.reversed} applied body/bodies and ${out.pairsHeld} recorded pair(s). A rule covered only by its own fixtures is covered by its predicate and not by its reach.`
    )
  }
  process.exit(out.violations.length === 0 ? 0 : 1)
}
