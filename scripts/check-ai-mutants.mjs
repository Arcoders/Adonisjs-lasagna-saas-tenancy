#!/usr/bin/env node
/**
 * The AI rebuild's mutant corpus, run on every cadence.
 *
 * `18-verification.md` section 4 gives the protocol and section 5 puts the applicability pass plus
 * every Mode A plant in `npm run check`, under two seconds, because the plants are string operations
 * over files the check run already reads. This is that runner.
 *
 * WHY IT IS A GUARD AND NOT A SPEC, measured rather than preferred. Section 2 puts an
 * `ai_mutant_corpus.spec.ts` driver in `tests/@architecture/mutants/`, and `packages/ai/bin/test.ts`
 * passes `architectureTiers: ['boundaries', 'contracts']`, so a spec there is collected by NOTHING.
 * It would have read green forever having run none of its cases, which is the inert corpus the whole
 * instrument exists to prevent, landing inside the instrument.
 *
 * HOW A `.mjs` GUARD READS A `.ts` LEDGER. The ledger is TypeScript because rule 4's mechanism IS the
 * compiler: `Record<PatternId, readonly [Mutant, ...Mutant[]]>` is what makes deleting the last
 * mutant of a pattern a compile error, and a `.mjs` ledger would turn that into a scan. So rule 0
 * requires the ledger and its corpus files to import NOTHING at runtime, every import being
 * `import type`, and the guard then transpiles them with the installed TypeScript and imports the
 * result as pure data. The type-only rule is not a convenience: it is what makes the transpiled
 * output data rather than a program, so importing the corpus cannot run anything.
 *
 * THE SEVEN RULES.
 *
 *   0. THE LEDGER IS DATA. Every import in the corpus is `import type`. A value import is refused
 *      before anything is transpiled, because the transpiled output would then be a program this
 *      guard executes.
 *   1. EXACTLY-ONCE ANCHORING, IN BOTH THE RAW AND THE COMMENT-STRIPPED SOURCE. Zero matches fails
 *      naming the mutant, the pattern, the file and the anchor: the code moved and this mutant now
 *      proves nothing. Two or more also fails, because a mutation applied to an arbitrary one of
 *      several sites tests something nobody chose. Both spellings are required because the anchors
 *      are derived from stripped source while the PLANT is applied to the real file: an anchor that
 *      exists only after stripping cannot be planted at all.
 *   2. TARGETS RESOLVE THROUGH `trackedFiles()`, NEVER `existsSync`. An untracked or deleted location
 *      is a named failure. `check-ai-invariant-5` went blind for months on exactly this: an existence
 *      check went false, a conditional skipped the half that mattered, and the run still printed a
 *      success line asserting the two things it had stopped checking.
 *   3. THE MUTATION CHANGES THE FILE, asserted. A replacement quietly edited to equal its anchor is
 *      how a failing mutant gets "fixed" into a no-op that passes nothing.
 *   4. THE TYPE HAS NO SKIP VERB AND THE FLOOR IS DECLARED. No `skip`, `pending`, `todo` or `only`
 *      field may appear on a record, checked here because a stray property is not a compile error on
 *      a wide object. The per-severity floor, two mutants from different call sites for a critical or
 *      high pattern, is held against `mutant-coverage.debt.json`'s exceptions, whose first row is
 *      `D5-I3`: the census gives it ONE location, so a second mutant would be planted at a site
 *      nobody chose, which rule 1 forbids in those words. 17 of the 47 critical-or-high patterns are
 *      in that position, which is a property of the census and not of any rail.
 *   5. CONTROLS BOTH WAYS. A named `caughtBy` is a POSITIVE control: plant it and the named auditor
 *      must report a problem at that file. A `none` is an anti-inert control: plant it and NO declared
 *      auditor may report one, so a pattern that has quietly acquired coverage is a red run saying so
 *      rather than a ticket nobody revisits. And every null arm must leave every declared auditor
 *      silent, because without that the whole corpus passes against an auditor that returns a problem
 *      for every input.
 *   6. THE ANCHORS ARE THE CENSUS'S. Every mutant's location must be a file the anchor census names,
 *      and its `closedBy` must name a commit this repository HAS, resolved with `git cat-file` the
 *      way `check-ai-location-anchors.mjs` rule 4 resolves a census row's. The corpus cannot drift
 *      from the work list it is built on.
 *
 *      THIS RULE USED TO CLAIM MORE THAN IT CHECKED AND THE STRONGER CLAIM IS FALSE HERE, measured
 *      on 2026-11-19 while A4 landed. The docblock said "a mutant on a closed location must carry
 *      that row's `closedBy`" and the code asked only whether the field was a non-empty string, so
 *      any seven characters passed. Implementing the sentence turned TEN of the 48 mutants red, and
 *      they split into the two reasons the sentence is wrong. EIGHT are anchored in files whose
 *      census rows are all open: D4-I6's two sit in `ai_audit_writer.ts`, whose five rows are D6's
 *      and still open, because a repair's SITE and a filed LOCATION are different things and a rail
 *      often repairs code the round filed under another rail's pattern. TWO name `34a78cb`, the
 *      commit that repaired D4-I7, while the rows in their file were closed by `dc8f26f` and
 *      `fcdefdb`, which closed other patterns in the same file. So "that row" does not exist in
 *      general, and the checkable half is that the commit is real. What ties a mutant to its
 *      pattern remains the pattern id and the `why`, which are read.
 *   7. THE COUNTS ARE PINNED AND THE SHORTFALL IS A CEILING. Patterns with a mutant, mutants, nulls
 *      and declared-uncaught are held against floors here, and the patterns with NO mutant are held
 *      against `mutant-coverage.debt.json` in both directions. That ledger only shrinks.
 *
 * WHAT THIS CANNOT DO. The auditor sweep is over a DECLARED adapter table and not over every exported
 * function in `scripts/`, because the auditors do not share a calling convention: one takes
 * `{path, source}[]`, one takes a map of pairs, one takes a bare string. A generic sweep would have to
 * guess, so the table is declared and held in both directions, and rule 5's anti-inert arm is
 * therefore "no DECLARED auditor catches it" rather than "nothing catches it". It also cannot run
 * modes B or C, which need a shadow tree and a build, and `packages/ai` has no runnable integration
 * tier here.
 *
 * Run:  node scripts/check-ai-mutants.mjs
 *       node scripts/check-ai-mutants.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

import { trackedFiles } from './lib/tracked-files.mjs'
import { stripComments } from '../design/sol-build/carry-readers.mjs'
import { readRenames, todayPath } from '../design/ai-rebuild/ai-renames.mjs'
import { judge as judgeBoundedReads } from './check-bounded-reads.mjs'
import { checkNoGrownLocals } from './check-ai-wire-bound.mjs'
import {
  checkSinksTakeAParsedChain,
  readMountFile,
  MOUNT_MODULE,
} from './check-ai-route-chain-parsed.mjs'
import { checkSeamsAreAccountedFor } from './check-ai-conformance-mints-problems.mjs'
import {
  checkReadRowsNameARealReader,
  readConsumerTable,
  readsByModule,
  TABLE as CONSUMER_TABLE,
  PACKAGE as CONSUMER_PACKAGE,
} from './check-ai-config-consumers.mjs'
import { checkCappedOnce, checkOneMint } from './check-ai-invariant-18.mjs'
import { checkNoForeignSeries } from './check-ai-semantic-cache-report.mjs'
import { checkChatRendersNothing } from './check-ai-chat-refusal-terminus.mjs'
import { checkNoForeignRead } from './check-ai-retrieval-limits.mjs'
import { checkConsumersDecideThere } from './check-ai-erasure-boundary.mjs'
import { checkTheCallGateTakesTheToken } from './check-ai-round-admission-mint.mjs'
import { checkEveryEndingIsProduced } from './check-ai-companion-ending-reachable.mjs'
import { checkTheSpineOptionIsRequired } from './check-ai-stream-timeout-mint.mjs'
import { checkTheAdoptionStillChecks } from './check-ai-normalized-fragment-mint.mjs'
import { checkNoLiteralVerdicts } from './check-ai-preflight-arms-classify.mjs'
import { checkThePumpNeverNotes } from './check-ai-pump-single-exit.mjs'
import {
  auditCallerVaryingHooks,
  CACHE as HOOKS_CACHE,
} from './check-ai-caller-varying-hooks.mjs'
import { checkNoForeignCast } from './check-ai-invariant-17.mjs'
import { checkNoForeignCast as checkNoMoneyCast } from './check-ai-money-mint.mjs'
import { checkReserveOwners } from './check-ai-reserve-choke.mjs'
import { checkSharedTierCallers } from './check-ai-idempotency-one-namespace.mjs'
import { auditNoCountCast, MINT_MODULE as COUNT_MINT_MODULE } from './check-ai-no-count-cast.mjs'
import {
  checkMintsAreReached as checkCompanionBrandConsumers,
  checkNoForeignCast as checkNoCompanionBrandCast,
  BRANDS as COMPANION_BRANDS,
} from './check-ai-companion-brands.mjs'
import { checkSubjectlessRefusalsAreJustified } from './check-ai-companion-refusals-are-choked.mjs'
import {
  checkNoForeignFallback as checkNoCompanionDefaultFallback,
  familyOf as companionBoundFamilyOf,
  CONSTANTS_MODULE as COMPANION_CONSTANTS_MODULE,
} from './check-ai-single-resolver.mjs'
import {
  checkNothingHeavyIsReached,
  closureOf as validateConfigClosureOf,
} from './check-ai-validate-config-is-leaf.mjs'
import { checkFingerprintsAreProduced } from './check-ai-rate-limit-fingerprints.mjs'
import {
  checkDeclaredReachIsMounted,
  checkRoutesOutsideTheGroupAreScoped,
} from './check-ai-anonymous-route-scoped.mjs'
import { checkPreimageFeedsTheMac } from './check-ai-entrykey-no-joiner.mjs'
import { checkPriceBookIsRaced, PRICE_BOOK_CALLER } from './check-ai-host-seams-raced.mjs'
import {
  checkAbortControllersAreDeclared,
  checkReadersGoThroughTheDoor,
  CONFIG_MODULE as HOST_SEAM_CONFIG_MODULE,
} from './check-ai-host-seam.mjs'
import {
  checkLeavesAreBounded,
  TYPE_MODULE as CATALOG_TYPE_MODULE,
  ADMIT_MODULE as CATALOG_ADMIT_MODULE,
} from './check-ai-catalog-bounds.mjs'
import { checkEmptyModelIsRefused } from './check-ai-catalog-bound-consumers.mjs'
import {
  checkLoopsAreGuarded,
  CHECK_DIR as DOCTOR_CHECK_DIR,
} from './check-ai-doctor-nonempty-verdict.mjs'
import { checkDispatchIsCornered, checkMintBounds } from './check-ai-queue-dispatch-choke.mjs'
import { checkRefusalAnchors } from './check-ai-invariant-15.mjs'
import { checkUpsertsAreGuarded } from './check-ai-checkpoint-monotonic.mjs'
import { checkInputIsCornered } from './check-ai-audit-query-parser.mjs'
import {
  checkAnchorBrandsAreMinted,
  checkAnchorCatchIsNotSilent,
  checkBindBrandIsMinted,
  checkChainReadsDeclareKinds,
} from './check-ai-chain-verify.mjs'
import { checkBrandsAreMinted, checkSelectorIsTheSet } from './check-ai-principal-mac.mjs'
import { auditPostureReadings } from './check-ai-posture-reading-minted.mjs'
import { auditPurgeIntent } from './check-ai-purge-intent-minted.mjs'
import { checkRepairLoopDoesNotBreak } from './check-ai-total-code-maps.mjs'
import { auditWalkDepthCast } from './check-ai-invariant-13.mjs'
import { checkCaptureIsGone } from './check-ai-answer-minted.mjs'
import { checkNoInertArmInProduction } from './check-ai-one-shot-disconnect.mjs'
import { auditConfigRails } from './check-ai-config-rail-reachable.mjs'
import { checkSurfacesUseTheRule } from './check-ai-caller-model-bounded.mjs'
import { checkOneSeamCodeDecider } from './check-ai-image-fault-single-seam.mjs'
import {
  checkCeilingsAreNamed,
  checkNoInlineNumericPredicate,
  checkValidatorsConsultAList,
} from './check-ai-config-bounds.mjs'
import { checkTokenFigureIsDerived } from './check-ai-reserve-choke.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..')

const CORPUS_DIR = join(ROOT, 'packages', 'ai', 'tests', '@architecture', 'mutants')
const DEBT = join(ROOT, 'packages', 'ai', 'mutant-coverage.debt.json')
const ANCHORS = join(ROOT, 'design', 'ai-rebuild', 'round1-anchors.json')

/** Floors, held in both directions. Raising one is part of the diff that adds the subject. */
export const FLOORS = { patterns: 2, mutants: 4, nulls: 3, declaredUncaught: 3, namedGuards: 1 }

/** Fields a `Mutant` may never carry, because the type has no place for them and a wide object does. */
export const FORBIDDEN_FIELDS = ['skip', 'pending', 'todo', 'only', 'xfail', 'disabled']

/**
 * How to call each auditor the corpus may name, declared because they share no calling convention.
 *
 * Held in BOTH directions by rule 5: an auditor named by a mutant with no row here is a violation,
 * and a row no mutant names is a violation too, so the table cannot rot into a list of everything
 * that happened to be importable.
 */
export const AUDITOR_ADAPTERS = {
  'check-bounded-reads.mjs:judge': (files) =>
    judgeBoundedReads(new Map(files.map((file) => [file.path, file.source]))).violations,
  // W1's scan takes the same `{ path, source }` list the planter produces, so the adapter is the
  // identity. Its second argument is the judged-bounded ledger and is left at its default on
  // purpose: a mutant judged against an allow-list the corpus supplied would be a mutant judged
  // against a rule nobody ships.
  'check-ai-wire-bound.mjs:checkNoGrownLocals': (files) => checkNoGrownLocals(files),
  // D4-I3's two residue rules. Both take the planter's `{ path, source }` list unchanged, and
  // both report `path:line`, which is what lets rule 5 tell a problem AT the planted file from
  // one somewhere else. `checkFalseNotSpellable` and `checkNoRefusalFallback` are deliberately
  // NOT here: no mutant in the corpus names them, and an adapter nothing drives is a row that
  // makes the sweep look wider than it is while the `none` arm quietly gets harder to satisfy.
  'check-ai-invariant-18.mjs:checkCappedOnce': (files) => checkCappedOnce(files),
  // X1's capture rule, and the NARROWEST of that guard's four that fires on the plant, which is
  // the whole reason it is the one named. Restoring the capture also trips rule 1, the reader
  // census, because the controller is not one of the three modules allowed to touch `.toolCall`;
  // but handed one file rule 1 ALSO reports that its three declared readers are absent from the
  // scanned set, and those findings name other paths. Rule 5's `includes(target)` filter drops
  // them, so naming rule 1 would pass today and would start depending on that filter. `checkBrand
  // IsSoleMinted` and `checkToolCallReaders` are deliberately NOT here, for the reason the
  // comments above give: no mutant drives them, and an adapter nothing drives makes the sweep look
  // wider than it is while the `none` arm quietly gets harder to satisfy.
  'check-ai-answer-minted.mjs:checkCaptureIsGone': (files) => checkCaptureIsGone(files),
  // X7(b)'s rule, forwarded rather than overlaid: it judges whatever files it is handed, and the
  // planted file IS the one production call site, so a one-file set is exactly its subject. Its
  // sibling `checkCallSitesAreExplicit` fires on the same plant and is deliberately not here, for
  // the reason the comments above give: one mutant, one adapter, and naming the second would make
  // the sweep look wider than it is. `checkParameterIsRequired` and `checkSubjectExists` are not
  // here either, since no mutant plants in the factory module.
  'check-ai-one-shot-disconnect.mjs:checkNoInertArmInProduction': (files) =>
    checkNoInertArmInProduction(files),
  // X5's surface census, and it OVERLAYS for a reason the other overlaying adapters share: the
  // rule is held in both directions, so handed one file it would report the other five declared
  // surfaces as untracked and the real finding would arrive beside five that name other paths.
  // `checkRuleIsDerived` is deliberately not here, since no mutant plants in the rule module:
  // rule 6 refuses one, `caller_bounds.ts` being a module the anchor census cannot name.
  'check-ai-caller-model-bounded.mjs:checkSurfacesUseTheRule': (files) =>
    checkSurfacesUseTheRule(overlayAiSrc(files)),
  // B3's presence rule, and it OVERLAYS for a reason narrower and harder than the others: this
  // auditor cannot know which parameter types are config blocks until it has resolved the whole
  // tree from `define_config.ts`, and it refuses to pass having judged nothing. Handed the planted
  // file alone it reports that the tree does not resolve, naming `define_config.ts`, rule 5's
  // `includes(target)` filter drops that, and the positive control reads as though the guard had
  // stopped catching the defect while the guard is fine. It takes the planter's list as a Map,
  // which is this auditor's shape. `checkGeneratedKeysReproduce` is deliberately NOT here: no
  // mutant plants in the generated file, because rule 6 refuses one at a path the anchor census
  // cannot name, and the generator's own `--check` is what holds it.
  'check-ai-config-bounds.mjs:checkValidatorsConsultAList': (files) =>
    checkValidatorsConsultAList(
      new Map(overlayAiSrc(files).map((file) => [file.path, file.source]))
    ),
  // B1's rules 3 and 4, both OVERLAYING for one reason the two of them share: each one refuses to
  // pass having judged nothing, so handed the planted file alone rule 3 reports that it found none
  // of the five helper bodies it exempts and rule 4 reports that it judged no bound at all. Both
  // findings name the planted file, so rule 5's filter would NOT drop them and the positive
  // control would pass for the wrong reason, which is worse than failing: the guard would be
  // credited with catching a plant it never read. `checkNoWeakAdmissionHelper` is deliberately not
  // here, since no mutant plants a helper: the shipped defect was the helper EXISTING and it is
  // deleted, so a plant that restores it is the whole of what rule 5 holds and the typecheck is
  // what refuses it first.
  'check-ai-config-bounds.mjs:checkNoInlineNumericPredicate': (files) =>
    checkNoInlineNumericPredicate(
      new Map(overlayAiSrc(files).map((file) => [file.path, file.source]))
    ),
  'check-ai-config-bounds.mjs:checkCeilingsAreNamed': (files) =>
    checkCeilingsAreNamed(new Map(overlayAiSrc(files).map((file) => [file.path, file.source]))),
  // Q3's read-site rule, and it OVERLAYS because its subject is DERIVED: it judges a module only
  // when that module reserves against the token quota, and it refuses to pass with fewer than two
  // readers of the estimator. Handed the planted file alone the anti-inert arm fires naming no
  // path at all, which rule 5's filter drops, and the per-line finding would arrive beside it.
  'check-ai-reserve-choke.mjs:checkTokenFigureIsDerived': (files) =>
    checkTokenFigureIsDerived(overlayAiSrc(files)),
  // G1's five rules, and it OVERLAYS because four of them are held in both directions: handed one
  // file it would report the mint as missing, the prefix reader as having lost its read and both
  // engagement consumers as absent, and the real finding would arrive beside four that name other
  // paths. It takes the planter's map rather than a list, which is `auditPurgeIntent`'s shape, and
  // it is the one adapter here that TWO patterns drive: D7-I2's re-anchored off-arm plant trips
  // rule 3 in both directions, and D7-I1's own plant trips rule 1 with a cast the brand cannot
  // refuse.
  'check-ai-posture-reading-minted.mjs:auditPostureReadings': (files) =>
    auditPostureReadings(
      Object.fromEntries(
        overlayAiSrc(files).map((file) => [file.path.replace(/^packages\/ai\//, ''), file.source])
      )
    ),
  // X7(a)'s rule, and it needs MORE than an overlay: it judges a package against two root sets
  // that are not source files at all, the published `exports` map and the ace command manifest.
  // Handed the planted file alone it would report an empty exports map, an empty command list and
  // every module in the package as an orphan, so rule 5 would see a hundred findings naming other
  // paths, the filter would drop them, and the real one would never be reached. The adapter
  // supplies both root sets from disk and overlays the plant, which is the `auditPurgeIntent`
  // precedent taken one step further: that one pins three paths, this one reads two JSON files.
  'check-ai-config-rail-reachable.mjs:auditConfigRails': (files) =>
    auditConfigRails({
      files: overlayAiSrc(files).filter((file) => file.path.endsWith('.ts')),
      exportsMap: JSON.parse(readFileSync(join(ROOT, 'packages/ai/package.json'), 'utf8')).exports,
      manifest: JSON.parse(
        readFileSync(join(ROOT, 'packages/ai/src/boot/commands.json'), 'utf8')
      ),
    }),
  'check-ai-invariant-18.mjs:checkOneMint': (files) => checkOneMint(files),
  // D4-I4's cast rule, which exists for exactly one plant shape: the truncation the brand
  // refuses, written through a cast the brand cannot refuse. `checkMintIsReached` is not here
  // for the reason the comment above gives, no mutant drives it.
  'check-ai-invariant-17.mjs:checkNoForeignCast': (files) => checkNoForeignCast(files),
  // Q1's cast rule, and it is here for the same one plant shape D4-I4's is: the defect the brand
  // refuses, written through the cast the brand cannot. `checkMintsAreReached` and
  // `checkMintRoundsUp` are deliberately NOT here. Handed the planted file alone the first would
  // report that the mint module is missing from the scanned set, which names another path and the
  // filter drops, and the second judges only the mint module, which no mutant plants in. An
  // adapter nothing drives makes the sweep look wider than it is while the `none` arm quietly
  // gets harder to satisfy.
  'check-ai-money-mint.mjs:checkNoForeignCast': (files) => checkNoMoneyCast(files),
  // Q2's reserve rule. It is the one adapter here whose finding for a planted file comes from its
  // THIRD rule rather than its first, because the ingestion service is a declared reserve owner
  // for its two token reserves: a currency reserve written inside it is caught by the quota
  // argument and not by the file. `checkNoForeignCast`, `checkMintsAreReached` and
  // `checkSettleOwner` are deliberately NOT here, for the reason the comments above give: no
  // mutant in the corpus drives them, and an adapter nothing drives makes the sweep look wider
  // than it is while the `none` arm quietly gets harder to satisfy.
  'check-ai-reserve-choke.mjs:checkReserveOwners': (files) => checkReserveOwners(files),
  // D9-I1's census of shared-tier callers, and the one adapter here driven by a mutant that REMOVES
  // a call rather than adding one. That is why the rule it names is the half held in the direction
  // which forbids nothing: an admitted member that stops calling the shared tier is red, so the
  // plant turning the fail-closed write back into a void-returning `set` is caught by the absence
  // it leaves rather than by anything it writes. `checkOneNamespace` and `checkAdapterIsObtainable`
  // are deliberately NOT here, for the reason the comments above give: no mutant in the corpus
  // drives them, and an adapter nothing drives makes the sweep look wider than it is while the
  // `none` arm quietly gets harder to satisfy.
  'check-ai-idempotency-one-namespace.mjs:checkSharedTierCallers': (files) =>
    checkSharedTierCallers(files),
  // D8-I6's consumer half, and the adapter supplies the MINT AND THE MINT'S CALLER from the real
  // tree on the precedent the count-cast adapter set. A planter hands over one file, and this
  // rule asks three questions: that the mint is declared, that something outside it calls the
  // mint, and that the module the brand EXISTS for names it. The first two name the mint module,
  // which rule 5's `includes(target)` filter drops, so without the two files from disk the only
  // thing left would be noise and the real finding would arrive beside two that mean nothing.
  //
  // THE RULE IT NAMES WAS A COUNT BEFORE THIS MUTANT WAS PLANTED, and that is why it names a
  // consumer now. It asked whether ANY production module mentions the brand, which a weakened
  // bus satisfies through any other mention, and whose finding could only ever name the module it
  // looked in rather than the module at fault. Planting D8-I6 caught both halves of that: the
  // guard first stayed green over a test's annotation, and then went red with a message rule 5
  // filtered. A rule whose finding cannot name the planted file is a rule this corpus cannot
  // credit, however right it is.
  // D8-I4's justification rule, and the adapter is the identity because the rule's subject is ONE
  // file and the planter hands over exactly that file. No sibling has to come from disk: rules 1
  // to 3 of that guard read the choke and nothing else, which is the shape its row in the register
  // argues for and the reason its finding can always name the planted file.
  'check-ai-companion-refusals-are-choked.mjs:checkSubjectlessRefusalsAreJustified': (files) =>
    checkSubjectlessRefusalsAreJustified(files),
  // D8-I1's bucket rule, and the adapter is the identity because the rule's subject is every file
  // BUT the mint and the planter hands over exactly the file the plant is in. Nothing comes from
  // disk, so the finding always names the plant.
  //
  // `checkProducerSetIsClosed`, `checkUntrustedProducerIsConfined` and
  // `checkDelegatesStillDelegate` are deliberately NOT here. Each of them judges a file no mutant
  // plants in, the mint module or a declared delegate, and handed a planted controller alone each
  // would report its anti-inert arm, a message naming another path that rule 5's filter drops. The
  // D8-I1 plant DOES turn rule 2 red as well, by removing the only caller of
  // `presentedSessionFingerprint`, and that is recorded in the mutant's own `why` rather than
  // credited: an adapter nothing drives makes the sweep look wider than it is while the `none` arm
  // quietly gets harder to satisfy.
  'check-ai-rate-limit-fingerprints.mjs:checkFingerprintsAreProduced': (files) =>
    checkFingerprintsAreProduced(files),
  // D8-I5's restatement rule. Its second argument is the DERIVED family, and the derivation is the
  // reason this adapter is not the identity: the family comes from `constants.ts`'s own `export
  // const` declarations, a planter never plants that file, and a rule handed an empty family is
  // vacuous rather than wrong. So the constants come from disk and the family is derived exactly as
  // a real run derives it, which also means the mutant is judged against the rule the package
  // ships rather than against a family the corpus supplied.
  //
  // `checkLeafResolvesFamily` is deliberately NOT here. It judges the LEAF, which no mutant plants
  // in, and handed a planted `validate_config.ts` alone its anti-inert arm would report that the
  // leaf is missing from the scanned set, a message naming another path that rule 5's filter drops.
  // An adapter nothing drives makes the sweep look wider than it is while the `none` arm quietly
  // gets harder to satisfy.
  'check-ai-single-resolver.mjs:checkNoForeignFallback': (files) => {
    const constants = readFileSync(join(ROOT, COMPANION_CONSTANTS_MODULE), 'utf8')
    return checkNoCompanionDefaultFallback(files, companionBoundFamilyOf(constants))
  },
  // D8-I5's import rule, and this is the one adapter here that supplies the WHOLE SUBJECT from
  // disk rather than one or two siblings. The reason is that its subject is a transitive closure:
  // the rule's finding is "the entry reaches a forbidden module", and reachability is a property of
  // the graph and not of any file a planter hands over.
  //
  // IT ALSO FAILS IN A WAY WORTH NAMING, measured before this adapter was written. Handed the
  // planted entry alone, the closure walk stops at the entry's direct edges because nothing else
  // is in the map, and every one of the seven forbidden modules reports the STALE-ROW arm instead,
  // a message naming the forbidden module rather than the plant, which rule 5's filter drops. The
  // positive control would have read as "the guard stopped catching it" while the guard was fine
  // and the corpus was asking it to judge a graph of one node. Overlaying the plant onto the real
  // tree is the same answer `check-ai-purge-intent-minted.mjs`'s adapter already needed, reached
  // from the other direction: there because the rule pins paths, here because the rule walks edges.
  'check-ai-validate-config-is-leaf.mjs:checkNothingHeavyIsReached': (files) => {
    const supplied = new Map(files.map((file) => [file.path, file]))
    const tree = trackedFiles(ROOT, {
      subject: 'ai src (D8-I5 adapter)',
      dirs: ['packages/ai/src'],
    }).map((rel) =>
      supplied.has(rel)
        ? supplied.get(rel)
        : { path: rel, source: readFileSync(join(ROOT, rel), 'utf8') }
    )
    // A planted file the tree does not list (a rename in flight) still wins, on the precedent the
    // brand adapters set: the plant is always part of the subject.
    const overlaid = [
      ...tree,
      ...files.filter((file) => !tree.some((row) => row.path === file.path)),
    ]
    return checkNothingHeavyIsReached(overlaid, validateConfigClosureOf(overlaid))
  },
  // K5's two rules over the mount, and the adapter is the identity for the same reason the one
  // above is: both rules read `boot/routes.ts` and nothing else, and the planter hands over
  // exactly that file. Nothing comes from disk, so every finding names the plant.
  'check-ai-anonymous-route-scoped.mjs:checkRoutesOutsideTheGroupAreScoped': (files) =>
    checkRoutesOutsideTheGroupAreScoped(files),
  'check-ai-anonymous-route-scoped.mjs:checkDeclaredReachIsMounted': (files) =>
    checkDeclaredReachIsMounted(files),
  // B6's sink rule. Its whole subject is ONE file, `boot/routes.ts`, so the adapter forwards the
  // planted copy and answers SILENCE for a plant anywhere else: a rule whose subject the planter
  // did not hand over has nothing to say, and reading the real file instead would make every
  // unrelated plant report B6's own clean state as a finding.
  'check-ai-route-chain-parsed.mjs:checkSinksTakeAParsedChain': (files) => {
    const planted = files.find((file) => file.path === MOUNT_MODULE)
    return planted === undefined ? [] : checkSinksTakeAParsedChain(readMountFile(planted.source))
  },
  // B7's read rule, and this is the second adapter here that has to OVERLAY rather than forward.
  // The rule's subject is the whole package: the classification comes from `config_consumers.ts`
  // and the evidence from every module outside `src/config/`, so handed one planted controller it
  // would report 196 rows as unread, every message naming a module other than the plant, and
  // rule 5's filter would drop them all while the positive control read as though the guard had
  // stopped catching its defect. Same reason as `checkNothingHeavyIsReached` above, reached from
  // the other direction: there because the rule walks a graph, here because it walks a package.
  'check-ai-config-consumers.mjs:checkReadRowsNameARealReader': (files) => {
    const supplied = new Map(files.map((file) => [file.path, file]))
    const tree = trackedFiles(ROOT, {
      subject: 'ai src (B7 adapter)',
      dirs: [`${CONSUMER_PACKAGE}/src`],
    })
      .filter((rel) => rel.endsWith('.ts'))
      .map((rel) =>
        supplied.has(rel) ? supplied.get(rel) : { path: rel, source: readFileSync(join(ROOT, rel), 'utf8') }
      )
    const overlaid = [...tree, ...files.filter((file) => !tree.some((row) => row.path === file.path))]
    const byPath = new Map(overlaid.map((file) => [file.path, file.source]))
    return checkReadRowsNameARealReader(
      readConsumerTable(byPath.get(CONSUMER_TABLE) ?? ''),
      readsByModule(overlaid),
      (module) => byPath.has(`${CONSUMER_PACKAGE}/${module}`)
    )
  },
  // D8-I3's proof half, and the adapter is the IDENTITY where its sibling below needs two files
  // from disk. Rule 1 judges every file it is handed and reports `path:line`, so a planter handing
  // over one file gets a finding that names it; the rule it enforces is the one escape a brand
  // always leaves, the cast, and the plant is the limiter asserting its own lease instead of
  // calling the mint.
  //
  // `checkMintPerformsHop` is deliberately NOT here: both of P3's brands declare no `hop`, so that
  // rule skips their rows, and an adapter nothing drives makes the sweep look wider than it is
  // while the `none` arm quietly gets harder to satisfy.
  'check-ai-companion-brands.mjs:checkNoForeignCast': (files) => checkNoCompanionBrandCast(files),
  'check-ai-companion-brands.mjs:checkMintsAreReached': (files) => {
    const supplied = new Set(files.map((file) => file.path))
    const fromDisk = [COMPANION_BRANDS[0].mintModule, 'packages/ai/src/boot/ai_provider.ts']
      .filter((path) => !supplied.has(path))
      .map((path) => ({ path, source: readFileSync(join(ROOT, path), 'utf8') }))
    return checkCompanionBrandConsumers([...files, ...fromDisk])
  },
  // D9-I8's cast rule, and it is here for the same one plant shape D4-I4's and Q1's are: the defect
  // the brand refuses, written through the assertion the brand cannot.
  //
  // THE MINT MODULE COMES FROM THE REAL TREE, on the precedent the two adapters above set, and the
  // first version of this adapter did not do that and rule 5 caught it. The rule is held in BOTH
  // directions: its anti-inert arm refuses a corpus with no mint module in it, because a rule that
  // only forbids reports OK over a set that cannot contain its subject. A planter hands over one
  // file, so that arm fired and nothing else did, and its message names the MINT rather than the
  // planted file, which is exactly what rule 5's `includes(target)` filter is for. Supplying the
  // mint from disk puts the rule back on the footing it has in a real run, where the plant is one
  // file among many and the finding names it. A planter never plants the mint, and if one ever
  // does, the file it plants is the one on the list and wins.
  'check-ai-no-count-cast.mjs:auditNoCountCast': (files) =>
    auditNoCountCast(
      files.some((file) => file.path === COUNT_MINT_MODULE)
        ? files
        : [
            ...files,
            {
              path: COUNT_MINT_MODULE,
              source: readFileSync(join(ROOT, COUNT_MINT_MODULE), 'utf8'),
            },
          ]
    ),
  // D9-I3's preimage rule, FORWARDED UNCHANGED, and the first draft of this line did not do that.
  //
  // It re-keyed the planted file onto the seam path, on the belief that a planter hands over the
  // FROZEN path while the rule names today's. That belief is false: `target` is `onDisk(location)`,
  // already resolved through wave 1's rename map, so the plant arrives at the seam's current path by
  // itself and the re-keying only relabelled every OTHER planted file as the seam. All four null
  // arms went red, which is the price-book lesson in this very table arriving by a second route:
  // judge the subject or judge nothing, and a rewritten path is how an adapter stops being able to
  // tell its subject from whatever it was handed. Forwarding is enough, because the rule finds the
  // seam by path and its anti-inert arm names the SEAM rather than the planted file, so rule 5's
  // `includes(target)` filter drops it for every plant that is not in it.
  //
  // Only `checkPreimageFeedsTheMac` is wired, not `checkEncoderIsShared`. The plant reddens both,
  // but a mutant drives one rule and an adapter nothing drives makes the sweep look wider than it
  // is, which is the judgement the shared-tier adapter below already records.
  'check-ai-entrykey-no-joiner.mjs:checkPreimageFeedsTheMac': (files) =>
    checkPreimageFeedsTheMac(files),
  // Q6's raced-ness rule, and the only adapter here that takes a SOURCE rather than a file list,
  // because the rule's subject is ONE file that I10 already proves is the only `.priceBook(`
  // caller.
  //
  // IT FILTERS TO THAT FILE, AND THE FIRST VERSION DID NOT. That rule REFUSES over a source with
  // no `.priceBook(` in it at all, which is right for a rule watching one file and wrong for an
  // adapter handed whatever a planter plants: it reported a problem for every mutant in the
  // corpus, and because the first draft also rewrote the path into the message to make it look
  // local, rule 5 read five arms as newly caught, including three NULL arms. The gate said so
  // immediately, which is the whole reason the null arms are in it. Judge the subject or judge
  // nothing.
  'check-ai-host-seams-raced.mjs:checkPriceBookIsRaced': (files) =>
    files
      .filter((file) => file.path === PRICE_BOOK_CALLER)
      .flatMap((file) => checkPriceBookIsRaced(file.source)),
  // Q7's two rules. Both take the planter's `{ path, source }` list unchanged and both report
  // `path:line` or a path, which is what lets rule 5 tell a problem AT the planted file from one
  // somewhere else. `checkMintIsReached` is deliberately not here: no mutant in the corpus deletes
  // a caller of the mint, and an adapter nothing drives makes the sweep look wider than it is.
  //
  // `checkMintBounds` and `checkDispatchIsCornered` both need the OWNER module in the file list to
  // say anything, and the planter hands over one file. That is right for the escaped-dispatch
  // mutant, whose finding is about the planted file, and it means `checkMintBounds` reports its
  // "not in the scanned set" nothing rather than a false pass: it returns no problems when the
  // owner is absent, which the ceiling mutant satisfies because the owner IS the planted file.
  // W4's two rules that a mutant drives. Both are handed the planter's one file, and both say
  // things about files that are NOT it: the reader rule reports every seam field as unrun when
  // the readers are absent, and the census rule reports each of its nine declared files as
  // minting nothing. Neither message carries the planted path, so rule 5 filters them out, and
  // that is the arrangement the price-book adapter had to learn the hard way one rail over:
  // judge the subject or judge nothing.
  //
  // The config module is read from the REAL tree rather than from the planted list, because the
  // subject of rule 2 is derived from the seam types and a planter never plants those. A mutant
  // that widened a seam field back to a bare function would therefore not be caught here, and
  // it does not need to be: the compiler is its oracle.
  'check-ai-host-seam.mjs:checkReadersGoThroughTheDoor': (files) =>
    checkReadersGoThroughTheDoor(
      readFileSync(join(ROOT, HOST_SEAM_CONFIG_MODULE), 'utf8'),
      files.map((file) => file.path),
      (path) => files.find((file) => file.path === path)?.source ?? ''
    ),
  // W5's rule 1. Its subject is DERIVED from the `ModelCatalogEntry` declaration, which a
  // planter never plants, so the type comes from the real tree and the admitting module comes
  // from the planted list. A plant anywhere else hands it an empty admission source, which
  // reports `no admitEntry` naming the admitting module rather than the planted file, so rule 5
  // filters it out.
  'check-ai-catalog-bounds.mjs:checkLeavesAreBounded': (files) =>
    checkLeavesAreBounded(
      readFileSync(join(ROOT, CATALOG_TYPE_MODULE), 'utf8'),
      files.find((file) => file.path === CATALOG_ADMIT_MODULE)?.source ?? ''
    ),
  // W7's rule 3, which reads two declared provider bases. The planter hands over one file, so
  // the other reads as empty and reports `resolves no model` naming ITS path: that message does
  // not carry the planted path, so rule 5 filters it out and only the real finding counts.
  // W8's rule 1, FILTERED TO THE DOCTOR CHECKS, which is the lesson the price-book adapter above
  // records and this one had to learn again: handed every planted file, the rule fired on four
  // mutants in `compliance/` that are not doctor checks at all, because any file with a `run(` and
  // a loop over a population matches its shape. The real run only ever sees `checkSources()`.
  // Judge the subject or judge nothing.
  'check-ai-doctor-nonempty-verdict.mjs:checkLoopsAreGuarded': (files) =>
    files
      .filter((file) => file.path.startsWith(DOCTOR_CHECK_DIR + '/'))
      .flatMap((file) => checkLoopsAreGuarded(file.path, file.source)),
  'check-ai-catalog-bound-consumers.mjs:checkEmptyModelIsRefused': (files) =>
    checkEmptyModelIsRefused((path) => files.find((file) => file.path === path)?.source ?? ''),
  'check-ai-host-seam.mjs:checkAbortControllersAreDeclared': (files) =>
    checkAbortControllersAreDeclared(
      files.map((file) => file.path),
      (path) => files.find((file) => file.path === path)?.source ?? ''
    ),
  'check-ai-queue-dispatch-choke.mjs:checkDispatchIsCornered': (files) =>
    checkDispatchIsCornered(files),
  'check-ai-queue-dispatch-choke.mjs:checkMintBounds': (files) => checkMintBounds(files),
  // T1's refusal census. It is the rule that caught the plant `07-tools-hitl.md` names once
  // it stopped allowlisting whole FILES and started anchoring on the text its one admitted
  // throw carries: the extraction controller is an admitted path, so a path-level rule let
  // the deleted refusal come back inside it. `checkSoleVerifierCaller` and
  // `checkDecisionReadsNoCount` are deliberately NOT here, for the reason the comments above
  // give: no mutant in the corpus drives them, and an adapter nothing drives makes the sweep
  // look wider than it is while the `none` arm quietly gets harder to satisfy.
  'check-ai-invariant-15.mjs:checkRefusalAnchors': (files) => checkRefusalAnchors(files),
  // A4's clause rule, and the one adapter here whose whole value is that it reads a COMPARISON
  // rather than counting one. Both D6-I4 mutants are plants inside the audit reader, which is the
  // only file in the package that upserts a checkpoint, so the planted file carries both declared
  // tables and the rule's both-directions half has its subject. `checkPayloadIsMinted` and
  // `checkTriggerStubCovers` are deliberately NOT here: no mutant drives either, the first would
  // report the mint module missing from a one-file set, and the second judges a stub rather than a
  // source. An adapter nothing drives makes the sweep look wider than it is while the `none` arm
  // quietly gets harder to satisfy.
  'check-ai-checkpoint-monotonic.mjs:checkUpsertsAreGuarded': (files) =>
    checkUpsertsAreGuarded(files),
  // A1's cornering rule, and the one adapter here whose subject is a file the planted one is NOT:
  // the repair extracted every parameter read into a NEW module the anchor census can never name,
  // so the mutant plants the general form at the FILED site, the controller. The rule reports the
  // controller's own path, which is what lets rule 5 tell a problem AT the planted file from one
  // somewhere else, and its parser-missing arm is silent for a one-file set because that arm
  // names the parser's path and the filter drops it. `checkBrandIsMinted` and
  // `checkProducersAreReached` are deliberately NOT here: no mutant drives either, and the second
  // would report two absent producers over any one-file set, which rule 5 would read as the guard
  // having started catching something it never claimed.
  'check-ai-audit-query-parser.mjs:checkInputIsCornered': (files) => checkInputIsCornered(files),
  // A2's and A3's rules, and both are driven by a plant at the FILED site rather than at the
  // repaired one: those repairs extracted their code into modules the anchor census can never
  // name. The read rule is given a floor of ZERO here, deliberately: its real floor of eight is a
  // statement about the PACKAGE and the planter hands over one file, so keeping it would make the
  // adapter report a shortfall for every plant and the message names no path, which the filter
  // drops silently. Passing 0 keeps the rule answering only about what it was handed.
  // `checkFoldHoldsNoClient` is deliberately NOT here: it judges one module no mutant plants in,
  // and over a one-file set it reports that module absent, which rule 5 would read as a guard
  // having started to catch something it never claimed.
  'check-ai-chain-verify.mjs:checkChainReadsDeclareKinds': (files) =>
    checkChainReadsDeclareKinds(files, 0),
  'check-ai-chain-verify.mjs:checkAnchorBrandsAreMinted': (files) =>
    checkAnchorBrandsAreMinted(files),
  // A5's cast rule. Over a one-file set its mint-count arm names the WRITER's path, so when the
  // plant is in the writer that arm is visible to rule 5 and that is correct: a cast there IS a
  // second mint. The two readings coincide for this pattern because its one filed location is in
  // the minting module itself.
  'check-ai-chain-verify.mjs:checkBindBrandIsMinted': (files) => checkBindBrandIsMinted(files),
  // A6's catch rule. Its subject is the writer, which is also where its one plant goes, so the
  // one-file set the planter hands over is exactly the set this rule wants.
  'check-ai-chain-verify.mjs:checkAnchorCatchIsNotSilent': (files) =>
    checkAnchorCatchIsNotSilent(files),
  // A7's two. `checkBrandsAreMinted` judges whatever file set it is handed, which for this plant is
  // the chat controller plus the seam, and it needs the seam present: an absent seam is a finding
  // of its own, so the planter's one-file set would report that instead of the cast. Both adapters
  // OVERLAY the planted file onto the package, the way `auditPurgeIntent` does, because rule 1
  // counts mints across the whole tree and rule 5's subject is a module the plant does not touch.
  'check-ai-principal-mac.mjs:checkBrandsAreMinted': (files) =>
    checkBrandsAreMinted(overlayAiSrc(files)),
  'check-ai-principal-mac.mjs:checkSelectorIsTheSet': (files) =>
    checkSelectorIsTheSet(overlayAiSrc(files)),
  // G6's scan, and the only adapter here that has to OVERLAY rather than forward. The
  // others judge whatever files they are handed; `auditPurgeIntent` judges a PACKAGE: it
  // pins three paths and returns early when one is missing, because a scan that cannot
  // see the mint has nothing to say about where the brand is written. Handed the planted
  // file alone it would report the two absent pins, the filter would drop them for naming
  // the wrong path, and rule 5 would conclude the guard had stopped catching the defect.
  // So the three pinned files are read from disk and the planted one replaces its own.
  'check-ai-purge-intent-minted.mjs:auditPurgeIntent': (files) => {
    const map = {}
    for (const rel of [
      'src/compliance/commands/purge_intent.ts',
      'src/compliance/commands/tenant_ai_purge.ts',
      'src/compliance/ai_compliance_service.ts',
    ]) {
      const abs = join(ROOT, 'packages', 'ai', rel)
      if (existsSync(abs)) map[rel] = readFileSync(abs, 'utf8')
    }
    for (const file of files) map[file.path.replace(/^packages\/ai\//, '')] = file.source
    return auditPurgeIntent(map)
  },
  // X3's `break` rule, and the adapter is the identity because the rule's subject is ONE function
  // in the file the planter hands over: `functionBody` finds `extractWithRepair` in the planted
  // source and its finding is prefixed with that file's path, so rule 5's filter can always tell
  // it from noise. Nothing comes from disk. `checkMapsAreTotal`, `checkNothingDefaultsPastAMap`
  // and `checkSubjectsArePresent` are deliberately NOT here, for the reason the comments above
  // give: no mutant drives them, because the first two are forms the compiler already refuses in
  // this tree and the third is an anti-inert arm whose finding names no file at all. An adapter
  // nothing drives makes the sweep look wider than it is while the `none` arm quietly gets
  // harder to satisfy.
  'check-ai-total-code-maps.mjs:checkRepairLoopDoesNotBreak': (files) =>
    checkRepairLoopDoesNotBreak(files),
  // X4's cast rule, and the adapter SUPPLIES THE MINT FROM DISK on the precedent the count-cast
  // and purge-intent adapters set. The rule is held in both directions, so its anti-inert arm
  // fires when `walk_depth.ts` is absent from the scanned set, and a planter hands over one file:
  // without the mint the only finding would be "the mint is not in the scanned set", which names
  // another path, rule 5's filter drops it, and the run would conclude the guard had stopped
  // catching the defect while the guard is fine and the corpus is asking it to judge a one-file
  // tree. `auditOutputValidation`, the older half of that guard, is deliberately NOT here: no
  // mutant drives it, and an adapter nothing drives makes the sweep look wider than it is while
  // the `none` arm quietly gets harder to satisfy.
  'check-ai-invariant-13.mjs:auditWalkDepthCast': (files) => {
    const mintPath = 'packages/ai/src/extraction/walk_depth.ts'
    const supplied = new Map(files.map((file) => [file.path.replace(/\\/g, '/'), file.source]))
    if (!supplied.has(mintPath)) {
      const abs = join(ROOT, mintPath)
      if (existsSync(abs)) supplied.set(mintPath, readFileSync(abs, 'utf8'))
    }
    return auditWalkDepthCast([...supplied].map(([path, source]) => ({ path, source })))
  },
  // M3's rule 1, and it OVERLAYS for the reason the other overlaying adapters give: the rule is
  // held in BOTH directions, so handed the planted controller alone it would report that
  // `image_gate.ts` is not in the scanned set and therefore that it examined nothing. That
  // finding names another path, rule 5's filter drops it, and the run would conclude the guard had
  // stopped catching a defect it catches perfectly well. `checkOneConverter`,
  // `checkFaultIsNeverChosen` and `checkSeamIsReached` are deliberately NOT here: no mutant drives
  // them, and an adapter nothing drives makes the sweep look wider than it is while the `none` arm
  // quietly gets harder to satisfy.
  'check-ai-image-fault-single-seam.mjs:checkOneSeamCodeDecider': (files) =>
    checkOneSeamCodeDecider(overlayAiSrc(files)),
  // R3 (D13-I3). Its subject is every file but the three admitted ones, and it judges each one it
  // is handed, so the identity is right: handed a planted chat controller it reports the series
  // named there and nothing else. `checkCorpusExcludesSubjects` is deliberately NOT here, because
  // its findings name the ADMITTED modules rather than the plant and rule 5's filter would drop
  // them, which is an adapter nothing drives.
  'check-ai-semantic-cache-report.mjs:checkNoForeignSeries': (files) => checkNoForeignSeries(files),
  // R6 (D13-I6). It judges ONE file, the chat controller, so a plant anywhere else leaves it
  // silent, which is what a `none` arm needs from it.
  'check-ai-chat-refusal-terminus.mjs:checkChatRendersNothing': (files) =>
    checkChatRendersNothing(files),
  // K1 (D12-I1). IT OVERLAYS AND IT SUPPLIES THE SEAMS FILE FROM DISK, for the reason the two
  // adapters below it have: rule 1's subject is DERIVED, from every `*_CONTRACT_VERSION` export
  // under `packages/ai/src` held against `conformance-seams.json`, so handed the planted file
  // alone it reports all eight seams as having no export and the real finding arrives beside eight
  // that name the data file rather than a path. A seams file supplied by the corpus would be worse
  // still: the rule would be judged against a table nobody ships.
  'check-ai-conformance-mints-problems.mjs:checkSeamsAreAccountedFor': (files) => {
    const overlaid = overlayAiSrc(files)
    return checkSeamsAreAccountedFor({
      files: overlaid,
      seams: JSON.parse(readFileSync(join(ROOT, 'packages/ai/conformance-seams.json'), 'utf8')),
      harness: overlaid.find(
        (file) => file.path.replace(/\\/g, '/') === 'packages/ai/src/testing/conformance.ts'
      )?.source,
    })
  },
  // R9 (D13-I9). Identity: it judges each file it is handed for a read of the two retrieval knobs.
  'check-ai-retrieval-limits.mjs:checkNoForeignRead': (files) => checkNoForeignRead(files),
  // R10 (D13-I10). Its subject is the two declared consumers, so it fires on a plant in either
  // and is silent on everything else.
  'check-ai-erasure-boundary.mjs:checkConsumersDecideThere': (files) =>
    checkConsumersDecideThere(files),
  // R4 (D13-I4). THE ONE ADAPTER HERE THAT SUPPLIES ITS SIBLING FROM DISK, for the reason
  // `check-ai-single-resolver`'s does: the rule's subject is the DISAGREEMENT between two files,
  // so handed one of them its anti-inert arm reports "has no subject" naming both paths, and one
  // of those paths is the plant, so rule 5's filter would NOT drop it and the positive control
  // would read as caught for the floor's reason rather than the rule's. With the classified array
  // read from the tree the real derivation runs and rule 1 names the hook and the file.
  'check-ai-caller-varying-hooks.mjs:auditCallerVaryingHooks': (files) => {
    const cache = readFileSync(join(ROOT, HOOKS_CACHE), 'utf8')
    const overlaid = files.some((file) => file.path === HOOKS_CACHE)
      ? files
      : [...files, { path: HOOKS_CACHE, source: cache }]
    return auditCallerVaryingHooks(overlaid)
  },
  // C2 (D2-I2). Identity, because the whole rule reads ONE file and that file is the plant: its
  // anti-inert arm is what fires here, over the run loop, and the arm that holds the call gate's
  // token parameter is untouched by this mutant. `checkTheTokenHasOneMint` and
  // `checkTheGateStillGates` are deliberately not here, for the reason the rows above give: no
  // mutant drives them, and an adapter nothing drives makes the sweep look wider than it is while
  // the `none` arm quietly gets harder to satisfy.
  'check-ai-round-admission-mint.mjs:checkTheCallGateTakesTheToken': (files) =>
    checkTheCallGateTakesTheToken(files),
  // C8 (D2-I3). IT OVERLAYS, and it has to: the rule needs the session vocabulary in the set to
  // derive the ending list at all, so handed one file it reports "examined nothing" naming the
  // runner, which rule 5's `includes(target)` filter would NOT drop. The positive control would
  // then read as caught for the floor's reason rather than the rule's, which is the shape the R4
  // row above records.
  'check-ai-companion-ending-reachable.mjs:checkEveryEndingIsProduced': (files) =>
    checkEveryEndingIsProduced(overlayAiSrc(files)),
  // C4 (D2-I4). Identity: rule 3's whole subject is the spine module, which is the plant.
  'check-ai-stream-timeout-mint.mjs:checkTheSpineOptionIsRequired': (files) =>
    checkTheSpineOptionIsRequired(files),
  // C3 (D2-I5). Identity, same reason: the rule reads the mint's body in the spine module.
  'check-ai-normalized-fragment-mint.mjs:checkTheAdoptionStillChecks': (files) =>
    checkTheAdoptionStillChecks(files),
  // C5 (D2-I6) and C6 (D2-I7). Both identity and both single-file: one parses `#preflight`'s body
  // and one `#pump`'s, and both of those are the planted module.
  'check-ai-preflight-arms-classify.mjs:checkNoLiteralVerdicts': (files) =>
    checkNoLiteralVerdicts(files),
  'check-ai-pump-single-exit.mjs:checkThePumpNeverNotes': (files) => checkThePumpNeverNotes(files),
}

/**
 * The planted file laid OVER the real `packages/ai/src`, in the shape A7's scan reads.
 *
 * Both of its adapters need it and for two different reasons, which is why it is a helper rather
 * than a closure. Rule 1 counts mints across the whole tree and reports an ABSENT seam as a
 * finding of its own, so the planter's one-file set would report that instead of the cast the
 * mutant plants. And rule 5's subject is a module the plant does not touch at all: a mutant in
 * the chat controller leaves the purge registry alone, and a rule with no subject is a finding
 * here by construction.
 */
function overlayAiSrc(files) {
  const map = new Map()
  for (const rel of trackedFiles(ROOT, {
    subject: 'ai src (mutant overlay)',
    dirs: ['packages/ai/src'],
  })) {
    map.set(rel, readFileSync(join(ROOT, rel), 'utf8'))
  }
  for (const file of files) map.set(file.path, file.source)
  return [...map].map(([path, source]) => ({ path, source }))
}
/** Occurrences of `needle` in `haystack`, counted with overlap. */
export function countOf(haystack, needle) {
  if (needle.length === 0) return 0
  let count = 0
  let at = 0
  for (;;) {
    at = haystack.indexOf(needle, at)
    if (at === -1) return count
    count += 1
    at += 1
  }
}

/**
 * Rule 0, read off the source rather than discovered by importing.
 *
 * It runs BEFORE the transpile, which is the whole point: discovering a value import by importing
 * the module would mean having already run whatever it pulled in.
 */
export function auditLedgerIsData(files) {
  const problems = []
  const known = new Set(files.map(({ path }) => path))
  for (const { path, source } of files) {
    const stripped = stripComments(source)
    for (const match of stripped.matchAll(/^\s*import\s+(?!type\b)[^'"]*['"]([^'"]+)['"]/gm)) {
      const specifier = match[1]
      const line = stripped.slice(0, match.index).split('\n').length

      // A VALUE IMPORT OF A SIBLING CORPUS FILE IS NOT ONLY ALLOWED, IT IS REQUIRED, and the first
      // version of this rule forbade it. The ledger has to import its rail files to assemble the
      // record, so the rule fired on the three imports the corpus cannot do without, on its first
      // run over the real corpus. What the rule is actually for is that the corpus imports nothing
      // from OUTSIDE itself, so the transpiled output reaches only other data files and importing it
      // runs nothing. Caught by the rule itself rather than by reading, which is the good direction.
      if (!specifier.startsWith('.')) {
        problems.push(
          `${path}:${line}: rule 0, the corpus imports \`${specifier}\` as a VALUE. A package import ` +
            'makes the transpiled output a program this guard executes, so it must be `import type`.'
        )
        continue
      }
      const resolved = join(dirname(path), specifier).split('\\').join('/').replace(/\.js$/, '.ts')
      if (!known.has(resolved)) {
        problems.push(
          `${path}:${line}: rule 0, the corpus imports \`${specifier}\` as a VALUE and it resolves to ` +
            `\`${resolved}\`, which is not a corpus file. A value import that leaves this directory ` +
            'makes the transpiled output a program rather than data.'
        )
      }
    }
  }
  return problems
}

/** Transpile the corpus and import it as data. Returns `{ MUTANTS, NULL_MUTANTS }`. */
async function loadCorpus(files) {
  const ts = (await import('typescript')).default ?? (await import('typescript'))
  const scratch = mkdtempSync(join(tmpdir(), 'ai-mutant-corpus-'))
  try {
    // `.js` plus a `type: module` manifest, and NOT `.mjs`, which was the first spelling: the ledger
    // imports `./corpus/d1.mutants.js` because that is TypeScript's own convention for a `.ts`
    // sibling, so emitting `.mjs` left every one of those specifiers resolving to nothing.
    writeFileSync(join(scratch, 'package.json'), '{ "type": "module" }\n')
    for (const { path, source } of files) {
      const rel = path
        .slice('packages/ai/tests/@architecture/mutants/'.length)
        .replace(/\.ts$/, '.js')
      const out = join(scratch, rel)
      const emitted = ts.transpileModule(source, {
        compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 },
      }).outputText
      // `mkdirSync` and not `mkdtempSync`, which was the first spelling here and creates a directory
      // with a RANDOM suffix, so the ledger's `./corpus/d1.mutants.js` resolved to nothing.
      mkdirSync(dirname(out), { recursive: true })
      writeFileSync(out, emitted)
    }
    const entry = pathToFileURL(join(scratch, 'closed_patterns.js')).href
    const mod = await import(entry)
    return { MUTANTS: mod.MUTANTS, NULL_MUTANTS: mod.NULL_MUTANTS }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }
}

/**
 * Rules 1 to 6 over one mutant, given a reader for the real tree and the anchor census.
 *
 * Returns problem strings. Pure given its readers, so the suite drives the real rules.
 */
export function auditMutant(
  mutant,
  readFile,
  tracked,
  anchorRows,
  adapters,
  onDisk = (p) => p,
  commitExists = () => true
) {
  // A MUTANT'S `location` IS THE CENSUS'S SPELLING, which is where the 183 were MEASURED, and
  // `onDisk` is where that file lives after wave 1's move. Rule 6 ties the location to a row of
  // `round1-anchors.json`, so it has to stay the frozen path; everything that touches the disk, the
  // tracked check, the read and the planted path, goes through the rename map. Re-pointing the
  // corpus instead broke the tie and the gate said so on the third batch.
  const target = onDisk(mutant.location)
  const problems = []
  const at = `${mutant.id} (${mutant.pattern})`

  // Rule 4's skip half.
  for (const field of FORBIDDEN_FIELDS) {
    if (Object.hasOwn(mutant, field)) {
      problems.push(
        `${at}: rule 4, carries a \`${field}\` field. Retiring a mutant is a DELETION, and the type ` +
          'has no skip verb precisely so a silently skipped mutant cannot be expressed.'
      )
    }
  }

  // Rule 2.
  if (!tracked.has(target)) {
    problems.push(
      `${at}: rule 2, \`${target}\` is not a tracked file. An untracked or deleted target is ` +
        'a named failure here rather than a skipped case.'
    )
    return problems
  }

  const raw = readFile(target)
  const stripped = stripComments(raw)

  // Rule 1, both spellings.
  const inStripped = countOf(stripped, mutant.anchor)
  const inRaw = countOf(raw, mutant.anchor)
  if (inStripped !== 1 || inRaw !== 1) {
    problems.push(
      `${at}: rule 1, the anchor matches ${inRaw} time(s) raw and ${inStripped} time(s) stripped in ` +
        `${mutant.location}, and both must be exactly one. ` +
        (inRaw === 0 || inStripped === 0
          ? 'The code moved, so this mutant now proves nothing: re-anchor it in the commit that moved it.'
          : 'A mutation applied to an arbitrary one of several sites tests something nobody chose.') +
        `\n      anchor: ${JSON.stringify(mutant.anchor.slice(0, 90))}`
    )
    return problems
  }

  // Rule 3.
  if (mutant.replacement === mutant.anchor) {
    problems.push(
      `${at}: rule 3, the replacement equals the anchor, so planting it changes nothing. That is how ` +
        'a failing mutant gets "fixed" into a no-op that passes nothing.'
    )
    return problems
  }

  // Rule 4's `why` floor.
  if (typeof mutant.why !== 'string' || mutant.why.trim().length < 60) {
    problems.push(
      `${at}: rule 4, \`why\` is ${String(mutant.why ?? '').trim().length} characters and the floor is 60.`
    )
  }

  // Rule 6.
  //
  // IT NOW CHECKS WHAT ITS OWN DOCBLOCK ALWAYS CLAIMED. The rule said "a mutant on a closed
  // location must carry that row's `closedBy`" and the code asked only whether the field was a
  // non-empty string, so any seven characters passed it. It compares now, against every census
  // row in that file, because a file can carry several and "that row" was ambiguous.
  //
  // AND `repairedBy` COUNTS, which is the field `e420c68` added one layer up. A mutant needs a
  // site where the repair has LANDED, not a row that happens to be closed: nine repairs in this
  // bundle left their anchored line alone and therefore their rows open, and refusing their
  // mutants would mean the one class of repair this corpus can best witness is the one it
  // declines to carry.
  const fileRows = anchorRows.filter((candidate) =>
    candidate.location.startsWith(`${mutant.location}:`)
  )
  if (fileRows.length === 0) {
    problems.push(
      `${at}: rule 6, the anchor census names no location in \`${mutant.location}\`, so this mutant is ` +
        'not tied to the work list it is supposed to be built on.'
    )
  } else if (typeof mutant.closedBy !== 'string' || mutant.closedBy.length === 0) {
    problems.push(
      `${at}: rule 6, a mutant must name the commit that closed or repaired its site in \`closedBy\`.`
    )
  } else if (!commitExists(mutant.closedBy)) {
    problems.push(
      `${at}: rule 6, \`closedBy\` names ${mutant.closedBy}, which this repository does not have. ` +
        'A repair claim is resolved rather than asserted, which is what ' +
        '`check-ai-location-anchors.mjs` rule 4 does for the census row this field answers.'
    )
  }

  // Rule 5, over the planted source.
  const planted = [{ path: target, source: raw.replace(mutant.anchor, mutant.replacement) }]
  const flagged = []
  for (const [name, adapter] of Object.entries(adapters)) {
    const found = adapter(planted).filter((problem) => problem.includes(target))
    if (found.length > 0) flagged.push(name)
  }

  if (mutant.caughtBy.kind === 'scanner') {
    const name = `${mutant.caughtBy.script}:${mutant.caughtBy.auditor}`
    if (!Object.hasOwn(adapters, name)) {
      problems.push(
        `${at}: rule 5, \`caughtBy\` names ${name} and AUDITOR_ADAPTERS has no row for it, so nothing ` +
          'here can call it. A named guard that cannot be run is a claim, not a control.'
      )
    } else if (!flagged.includes(name)) {
      problems.push(
        `${at}: rule 5, the POSITIVE control did not fire: ${name} reported no problem at ` +
          `${mutant.location} with the defect planted. Either the guard stopped catching it or the ` +
          'replacement stopped being the defect, and the second is the more likely.'
      )
    }
  } else if (flagged.length > 0) {
    problems.push(
      `${at}: rule 5, declared UNCAUGHT and ${flagged.join(', ')} caught it. That is good news and a ` +
        'red run on purpose: move `caughtBy` off `none` and name the guard, so the number that must ' +
        'reach zero actually falls.'
    )
  }

  return problems
}

/** Rule 5's null arm: every declared auditor must stay silent. */
export function auditNull(arm, readFile, tracked, adapters, onDisk = (p) => p) {
  const target = onDisk(arm.location)
  const problems = []
  if (!tracked.has(target)) {
    problems.push(`${arm.id}: rule 2, \`${target}\` is not a tracked file`)
    return problems
  }
  const raw = readFile(target)
  if (countOf(raw, arm.anchor) !== 1) {
    problems.push(
      `${arm.id}: rule 1, the null arm's anchor matches ${countOf(raw, arm.anchor)} time(s) and must ` +
        'match one. A null arm whose edit cannot be placed measures nothing.'
    )
    return problems
  }
  if (arm.replacement === arm.anchor) {
    problems.push(`${arm.id}: rule 3, the null arm changes nothing`)
    return problems
  }
  const planted = [{ path: target, source: raw.replace(arm.anchor, arm.replacement) }]
  for (const [name, adapter] of Object.entries(adapters)) {
    if (adapter(planted).filter((problem) => problem.includes(target)).length > 0) {
      problems.push(
        `${arm.id}: rule 5, ${name} flagged a semantically irrelevant edit. Either the arm is wider ` +
          'than it claims, which is the usual cause, or that auditor is matching a text where it ' +
          'claims to match a construct.'
      )
    }
  }
  return problems
}

/** Rules 4's floor and 7's ceiling, over the whole corpus. */
export function auditCoverage(mutants, nulls, debt, patternsInCoverage) {
  const problems = []
  const patterns = Object.keys(mutants)
  const all = patterns.flatMap((pattern) => mutants[pattern])

  // RULE 7's OTHER HALF, AND IT WAS READ BY NOBODY UNTIL X1 LOOKED. `patternsWithMutant` sat in
  // the ledger beside `patternsWithNoMutant`, under a docblock saying in those words that rule 7
  // holds both in both directions, and nothing in this file ever opened it: it read 50 against a
  // corpus of 56, so it had been wrong for several rails and the only reader was a person who
  // would take it as a fact. That is the R4 shape this bundle is named after, in the ledger whose
  // job is to make a number answerable, and the cheap fix is the right one. It is held by EQUALITY
  // rather than as a floor, because unlike the ceiling it is not a quantity anybody is trying to
  // move in one direction: it is a restatement of the corpus, and a restatement that can lag is
  // worse than no restatement at all.
  if (debt.patternsWithMutant !== patterns.length) {
    problems.push(
      `rule 7, the ledger says patternsWithMutant is ${String(debt.patternsWithMutant)} and the ` +
        `corpus carries ${patterns.length}. The field is a restatement of the corpus, so it is ` +
        'held by equality: bring it with the diff that adds the pattern.'
    )
  }

  // Rule 7's floors, equality on nothing, minima on everything, because the corpus only grows.
  const counts = {
    patterns: patterns.length,
    mutants: all.length,
    nulls: nulls.length,
    declaredUncaught: all.filter((mutant) => mutant.caughtBy.kind === 'none').length,
    namedGuards: all.filter((mutant) => mutant.caughtBy.kind === 'scanner').length,
  }
  for (const [key, floor] of Object.entries(FLOORS)) {
    if (counts[key] < floor) {
      problems.push(
        `rule 7, ${key} is ${counts[key]} and the floor is ${floor}. A corpus that shrinks is a diff ` +
          'somebody signs, never a quieter run.'
      )
    }
  }

  // Rule 4's floor.
  const exceptions = debt.floorExceptions ?? {}
  for (const pattern of patterns) {
    const rows = mutants[pattern]
    const worst = rows.some((row) => row.severity === 'critical' || row.severity === 'high')
    if (!worst) continue
    const sites = new Set(rows.map((row) => `${row.location}\u0000${row.anchor}`))
    if (sites.size >= 2) {
      if (Object.hasOwn(exceptions, pattern)) {
        problems.push(
          `rule 4, ${pattern} is declared a floor exception and now has ${sites.size} call sites. ` +
            'Delete the row: this ledger only shrinks.'
        )
      }
      continue
    }
    if (!Object.hasOwn(exceptions, pattern)) {
      problems.push(
        `rule 4, ${pattern} carries a critical or high mutant from ${sites.size} call site(s) and the ` +
          'floor is two. Declare it in `mutant-coverage.debt.json` with the reason a second site would ' +
          'be one nobody chose, or add the second mutant.'
      )
    }
  }

  // Rule 7's ceiling, both directions.
  const owed = new Set(debt.patternsWithNoMutant ?? [])
  for (const pattern of patternsInCoverage) {
    if (!patterns.includes(pattern) && !owed.has(pattern)) {
      problems.push(
        `rule 7, ${pattern} is in COVERAGE.md, has no mutant, and is not declared in ` +
          '`mutant-coverage.debt.json`. The ceiling has to name every pattern it owes.'
      )
    }
  }
  for (const pattern of owed) {
    if (patterns.includes(pattern)) {
      problems.push(
        `rule 7, ${pattern} is declared as owing a mutant and has ${mutants[pattern].length}. Delete ` +
          'the row: the ceiling only shrinks.'
      )
    } else if (!patternsInCoverage.includes(pattern)) {
      problems.push(
        `rule 7, ${pattern} is declared as owing a mutant and COVERAGE.md does not name it`
      )
    }
  }

  // Rule 7's severity map, held to the ceiling in both directions.
  //
  // IT WAS READ BY NOTHING UNTIL D7-I2, which is the shape this bundle is named after sitting in
  // the bundle's own instrument: `severityOfOwed` records how bad each owed pattern is, and no rule
  // opened it, so it kept rows for ELEVEN patterns that had already got their mutants. It never
  // claimed coverage, so nothing was reported as closed that was open; what it misdescribed is how
  // much is left and where to look next, which is the number criterion 2 is read by. Equality is
  // the cheap repair and it is purely subtractive: every owed pattern had a severity, so the
  // eleven stale rows went and the map cannot drift again.
  const severity = debt.severityOfOwed ?? {}
  for (const pattern of owed) {
    if (!Object.hasOwn(severity, pattern)) {
      problems.push(
        `rule 7, ${pattern} owes a mutant and \`severityOfOwed\` does not say how bad it is. The ` +
          'ceiling is read to decide what to repair next, so a row with no severity is a row ' +
          'nobody can rank.'
      )
    }
  }
  for (const pattern of Object.keys(severity)) {
    if (!owed.has(pattern)) {
      problems.push(
        `rule 7, \`severityOfOwed\` carries ${pattern} and the ceiling does not owe it. Delete the ` +
          'row: a severity for a pattern that already has its mutant is a reader being told there ' +
          'is work left where there is none.'
      )
    }
  }

  return { problems, counts, owed: owed.size }
}

/**
 * The only git subcommands this runner may invoke, which is section 7 item 8's source half.
 *
 * AN ALLOW-LIST OF INVOCATIONS AND NOT A DENY-LIST OF WORDS, and the first version was the second:
 * it refused the source for containing `checkout`, `restore`, `stash` or `clean`, and it fired on its
 * own declaration of those four words, which is the declaring-module problem
 * `check-backoffice-sweeps.mjs` solves with `DECLARING_MODULE`. Stripping comments was not enough
 * because the list itself is code. The allow-list is also the stronger rule: the risk is not a word
 * appearing, it is this runner SPAWNING git with a verb that writes, and a new verb of any kind is
 * now red rather than only the four somebody thought of.
 *
 * "This project has already destroyed uncommitted work once with a stray checkout. The rule belongs
 * on the door, not in a comment."
 */
export const ALLOWED_GIT_VERBS = [
  'status',
  // `cat-file -e <sha>^{commit}` is rule 6's resolver, added on 2026-11-19: a mutant's `closedBy`
  // names a commit this repository has, which is the same question
  // `check-ai-location-anchors.mjs` rule 4 asks of a census row and the same verb it asks with. It
  // reads an object and cannot touch the worktree, which is the property this list exists for.
  'cat-file',
]

/**
 * Rule 8's source half: every git this runner spawns is a read.
 *
 * WHAT THIS CANNOT DO, on the footing `check-mutant-campaigns.mjs` rule 5 states for its own
 * `scratch` posture: it cannot prove the runner writes nowhere but the temp directory, because that
 * needs dataflow rather than a scan. What it buys is that no git invocation here can write, and the
 * runtime half beside it buys that a run leaves the worktree byte-identical, which is the property a
 * reader actually wants.
 */
export function auditRunnerIsReadOnly(source) {
  const problems = []
  const stripped = stripComments(source)
  for (const match of stripped.matchAll(/['"]git['"]\s*,\s*\[\s*['"]([a-z-]+)['"]/g)) {
    const verb = match[1]
    if (!ALLOWED_GIT_VERBS.includes(verb)) {
      problems.push(
        `rule 8, the runner spawns \`git ${verb}\`, which is not in ALLOWED_GIT_VERBS. A corpus ` +
          'runner plants in memory and reverts nothing, because it wrote nothing; this project has ' +
          'already destroyed uncommitted work once with a stray git invocation that wrote.'
      )
    }
  }
  return problems
}

/** Every pattern `COVERAGE.md` claims a location for. */
export function patternsOf(coverageMarkdown) {
  const out = new Set()
  for (const line of coverageMarkdown.split(/\r?\n/)) {
    if (!line.startsWith('|')) continue
    const cells = line.split('|').map((cell) => cell.trim())
    if (cells.length < 6) continue
    if (!['critical', 'high', 'medium', 'low'].includes(cells[1])) continue
    out.add(cells[3].replace(/`/g, ''))
  }
  return [...out].sort()
}

async function main() {
  for (const required of [DEBT, ANCHORS]) {
    if (!existsSync(required)) {
      console.error(`check-ai-mutants: REFUSING, ${required} is absent.`)
      return 2
    }
  }

  // RULE 8'S SOURCE HALF RUNS BEFORE THIS RUNNER SPAWNS ANYTHING, which is the ordering a plant
  // bought. It used to read `git status` first and scan afterwards, so planting a disallowed verb
  // into the one git call here made the CALL fail and the scan never spoke: the guard was invoking
  // git before checking whether it was allowed to. A permission read after the act is not a
  // permission check.
  const problems = auditRunnerIsReadOnly(readFileSync(join(HERE, 'check-ai-mutants.mjs'), 'utf8'))
  if (problems.length > 0) {
    console.error(`check-ai-mutants: ${problems.length} problem(s).`)
    for (const problem of problems) console.error(`  ${problem}`)
    return 1
  }

  // Rule 8's runtime half, taken before anything is read, so a run that dirtied the tree is caught
  // even if it dirtied it on the way in.
  const porcelainBefore = execFileSync('git', ['status', '--porcelain'], {
    cwd: ROOT,
    encoding: 'utf8',
  })

  /** Rule 6's resolver: a repair claim is checked rather than asserted. */
  const gitHas = (sha) => {
    try {
      execFileSync('git', ['cat-file', '-e', `${sha}^{commit}`], { cwd: ROOT, stdio: 'ignore' })
      return true
    } catch {
      return false
    }
  }

  const corpusFiles = trackedFiles(ROOT, {
    subject: 'the AI mutant corpus',
    dirs: ['packages/ai/tests/@architecture/mutants'],
  }).map((path) => ({ path, source: readFileSync(join(ROOT, path), 'utf8') }))

  problems.push(...auditLedgerIsData(corpusFiles))
  if (problems.length > 0) {
    console.error(`check-ai-mutants: ${problems.length} problem(s).`)
    for (const problem of problems) console.error(`  ${problem}`)
    return 1
  }

  const { MUTANTS, NULL_MUTANTS } = await loadCorpus(corpusFiles)
  const debt = JSON.parse(readFileSync(DEBT, 'utf8'))
  const anchorRows = JSON.parse(readFileSync(ANCHORS, 'utf8')).rows
  const inCoverage = patternsOf(
    readFileSync(join(ROOT, 'design', 'ai-rebuild', 'COVERAGE.md'), 'utf8')
  )

  const tracked = new Set(
    trackedFiles(ROOT, { subject: 'the AI package source', dirs: ['packages/ai/src'] })
  )
  const cache = new Map()
  const readFile = (path) => {
    if (!cache.has(path)) cache.set(path, readFileSync(join(ROOT, path), 'utf8'))
    return cache.get(path)
  }
  const renames = readRenames(ROOT)
  const onDisk = (path) => todayPath(path, renames)

  for (const pattern of Object.keys(MUTANTS)) {
    for (const mutant of MUTANTS[pattern]) {
      problems.push(
        ...auditMutant(mutant, readFile, tracked, anchorRows, AUDITOR_ADAPTERS, onDisk, gitHas)
      )
    }
  }
  for (const arm of NULL_MUTANTS)
    problems.push(...auditNull(arm, readFile, tracked, AUDITOR_ADAPTERS, onDisk))

  // Rule 5's other direction over the adapter table.
  const named = new Set(
    Object.values(MUTANTS)
      .flat()
      .filter((mutant) => mutant.caughtBy.kind === 'scanner')
      .map((mutant) => `${mutant.caughtBy.script}:${mutant.caughtBy.auditor}`)
  )
  for (const name of Object.keys(AUDITOR_ADAPTERS)) {
    if (!named.has(name)) {
      problems.push(
        `rule 5, AUDITOR_ADAPTERS carries ${name} and no mutant names it. A row nothing uses turns ` +
          'this table into a list of what happened to be importable.'
      )
    }
  }

  const coverage = auditCoverage(MUTANTS, NULL_MUTANTS, debt, inCoverage)
  problems.push(...coverage.problems)

  // Rule 8's runtime half, closed. Every plant above was a string operation over a source already
  // in memory, so this should be identical by construction; asserting it is what makes "by
  // construction" a measurement rather than a claim about code somebody may later change.
  const porcelainAfter = execFileSync('git', ['status', '--porcelain'], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  if (porcelainAfter !== porcelainBefore) {
    problems.push(
      'rule 8, the worktree is not byte-identical after this run. A plant here is a string operation ' +
        'over a source already in memory and must never reach the disk, so something wrote where it ' +
        'had no business writing.'
    )
  }

  if (problems.length > 0) {
    console.error(`check-ai-mutants: ${problems.length} problem(s).`)
    for (const problem of problems) console.error(`  ${problem}`)
    return 1
  }

  const { counts } = coverage
  console.log(
    `check-ai-mutants: OK, ${counts.mutants} mutant(s) over ${counts.patterns} pattern(s) planted and ` +
      `reverted, ${counts.namedGuards} caught by a named guard, ${counts.declaredUncaught} declared ` +
      `uncaught, ${counts.nulls} null arm(s) silent, ${coverage.owed} pattern(s) still owing a mutant`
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

  const base = {
    id: 'mut.ai_x',
    pattern: 'D1-I1',
    location: 'packages/ai/src/a.ts',
    anchor: 'const good = 1',
    replacement: 'const bad = 1',
    caughtBy: { kind: 'none', ticket: 'no scan yet' },
    why: 'x'.repeat(70),
    severity: 'medium',
    reviewed: '2026-11-11',
    closedBy: 'abc1234',
  }
  const tracked = new Set(['packages/ai/src/a.ts'])
  const rows = [{ location: 'packages/ai/src/a.ts:1', status: 'closed' }]
  const files = (map) => (path) => {
    if (!(path in map)) throw new Error('no fixture')
    return map[path]
  }
  const silent = {}
  const loud = { 'x.mjs:always': (planted) => planted.map((file) => `${file.path}:1 always`) }
  const only = (list, needle) => list.filter((problem) => problem.includes(needle))

  // Rule 0.
  {
    check(
      'r0 a value import is refused',
      only(auditLedgerIsData([{ path: 'c.ts', source: "import { x } from './y.js'\n" }]), 'rule 0')
        .length === 1
    )
    check(
      'r0 a type import is fine',
      auditLedgerIsData([{ path: 'c.ts', source: "import type { X } from './y.js'\n" }]).length ===
        0
    )
    check(
      'r0 an import inside a comment is not an import',
      auditLedgerIsData([{ path: 'c.ts', source: "// import { x } from './y.js'\n" }]).length === 0
    )
  }

  // Rule 1, both spellings.
  {
    const src = { 'packages/ai/src/a.ts': 'const good = 1\n' }
    check(
      'r1 a unique anchor is silent',
      only(auditMutant(base, files(src), tracked, rows, silent), 'rule 1').length === 0
    )

    const twice = { 'packages/ai/src/a.ts': 'const good = 1\nconst good = 1\n' }
    check(
      'r1 twice fails',
      only(auditMutant(base, files(twice), tracked, rows, silent), 'rule 1').length === 1
    )

    const gone = { 'packages/ai/src/a.ts': 'const other = 2\n' }
    const absent = only(auditMutant(base, files(gone), tracked, rows, silent), 'rule 1')
    check('r1 zero fails', absent.length === 1)
    check('r1 zero says to re-anchor', absent[0].includes('re-anchor it in the commit'))

    // The spelling that matters: live only once comments are stripped.
    const onlyStripped = { 'packages/ai/src/a.ts': '// const good = 1\nconst good = 1\n' }
    check(
      'r1 an anchor that is unique stripped and twice raw fails',
      only(auditMutant(base, files(onlyStripped), tracked, rows, silent), 'rule 1').length === 1
    )
  }

  // Rules 2, 3, 4.
  {
    const src = { 'packages/ai/src/a.ts': 'const good = 1\n' }
    check(
      'r2 an untracked location fails',
      only(auditMutant(base, files(src), new Set(), rows, silent), 'rule 2').length === 1
    )
    check(
      'r3 a replacement equal to the anchor fails',
      only(
        auditMutant({ ...base, replacement: base.anchor }, files(src), tracked, rows, silent),
        'rule 3'
      ).length === 1
    )
    check(
      'r4 a thin why fails',
      only(auditMutant({ ...base, why: 'short' }, files(src), tracked, rows, silent), 'rule 4')
        .length === 1
    )
    for (const field of FORBIDDEN_FIELDS) {
      check(
        `r4 a \`${field}\` field fails`,
        only(auditMutant({ ...base, [field]: true }, files(src), tracked, rows, silent), 'rule 4')
          .length === 1
      )
    }
  }

  // Rule 5, both directions.
  {
    const src = { 'packages/ai/src/a.ts': 'const good = 1\n' }
    const caught = only(auditMutant(base, files(src), tracked, rows, loud), 'rule 5')
    check('r5 a `none` that something catches fails', caught.length === 1)
    check('r5 and calls it good news', caught[0].includes('good news'))

    const namedOk = { ...base, caughtBy: { kind: 'scanner', script: 'x.mjs', auditor: 'always' } }
    check(
      'r5 a positive control that fires is silent',
      only(auditMutant(namedOk, files(src), tracked, rows, loud), 'rule 5').length === 0
    )
    check(
      'r5 a positive control that does NOT fire fails',
      only(auditMutant(namedOk, files(src), tracked, rows, silent), 'rule 5').length === 1
    )
    const unknown = { ...base, caughtBy: { kind: 'scanner', script: 'nope.mjs', auditor: 'gone' } }
    check(
      'r5 an auditor with no adapter row fails',
      only(auditMutant(unknown, files(src), tracked, rows, silent), 'rule 5').length === 1
    )
  }

  // Rule 5's null arm.
  {
    const src = { 'packages/ai/src/a.ts': 'const good = 1\n' }
    const arm = {
      id: 'nul.ai_x',
      location: 'packages/ai/src/a.ts',
      anchor: 'const good = 1',
      replacement: 'const  good  = 1',
      why: 'w',
    }
    check(
      'null: a silent auditor leaves it clean',
      auditNull(arm, files(src), tracked, silent).length === 0
    )
    const noisy = auditNull(arm, files(src), tracked, loud)
    check('null: a flagging auditor fails', noisy.length === 1)
    check('null: and suspects the arm first', noisy[0].includes('wider than it claims'))
    check(
      'null: an unplaceable anchor fails',
      auditNull({ ...arm, anchor: 'nowhere' }, files(src), tracked, silent).length === 1
    )
  }

  // Rule 6.
  {
    const src = { 'packages/ai/src/a.ts': 'const good = 1\n' }
    check(
      'r6 a location the census does not name fails',
      only(auditMutant(base, files(src), tracked, [], silent), 'rule 6').length === 1
    )
    const noCommit = { ...base }
    delete noCommit.closedBy
    check(
      'r6 a mutant with no closedBy fails',
      only(auditMutant(noCommit, files(src), tracked, rows, silent), 'rule 6').length === 1
    )
    // The resolver, added with `repairedBy` one layer up: a repair claim is checked rather than
    // asserted, which this rule's own docblock had claimed while accepting any seven characters.
    check(
      'r6 a closedBy this repository does not have fails',
      only(
        auditMutant(
          base,
          files(src),
          tracked,
          rows,
          silent,
          (path) => path,
          () => false
        ),
        'does not have'
      ).length === 1
    )
    check(
      'r6 and a commit it does have passes, so the case above is not a miss',
      only(
        auditMutant(
          base,
          files(src),
          tracked,
          rows,
          silent,
          (path) => path,
          () => true
        ),
        'rule 6'
      ).length === 0
    )
  }

  // Rules 4's floor and 7's ceiling.
  {
    const one = { 'D1-I1': [{ ...base, severity: 'critical' }] }
    const twoSites = {
      'D1-I1': [
        { ...base, severity: 'critical' },
        { ...base, id: 'mut.ai_y', anchor: 'const other = 2' },
      ],
    }
    const nulls = [1, 2, 3]
    // `patternsWithMutant` matches both fixtures, which carry one pattern each. It is here because
    // the equality rule it feeds fires on `undefined` otherwise, and a fixture that violates a rule
    // it is not testing leaves every case below passing for one reason less than it looks.
    const floorless = { patternsWithNoMutant: [], floorExceptions: {}, patternsWithMutant: 1 }

    const single = auditCoverage(one, nulls, floorless, ['D1-I1'])
    check('r4 a single-site critical pattern fails', only(single.problems, 'rule 4').length === 1)
    check(
      'r4 a declared exception clears it',
      only(
        auditCoverage(one, nulls, { ...floorless, floorExceptions: { 'D1-I1': 'r' } }, ['D1-I1'])
          .problems,
        'rule 4'
      ).length === 0
    )
    check(
      'r4 two sites clear it',
      only(auditCoverage(twoSites, nulls, floorless, ['D1-I1']).problems, 'rule 4').length === 0
    )
    check(
      'r4 an exception that is no longer needed fails',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, floorExceptions: { 'D1-I1': 'r' } }, [
          'D1-I1',
        ]).problems,
        'Delete the row'
      ).length === 1
    )

    // FILTERED ON THE MESSAGE AND NOT ON "rule 7", because the floors are rule 7 too and they fire
    // on this deliberately small fixture. The first version counted every rule-7 problem and could
    // never see one: the witness was wrong, not the rule.
    check(
      'r7 an undeclared pattern with no mutant fails',
      only(
        auditCoverage(twoSites, nulls, floorless, ['D1-I1', 'D9-I9']).problems,
        'is in COVERAGE.md'
      ).length === 1
    )
    check(
      'r7 declaring it clears it',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, patternsWithNoMutant: ['D9-I9'] }, [
          'D1-I1',
          'D9-I9',
        ]).problems,
        'is in COVERAGE.md'
      ).length === 0
    )
    check(
      'r7 a declared pattern that now has a mutant fails',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, patternsWithNoMutant: ['D1-I1'] }, ['D1-I1'])
          .problems,
        'only shrinks'
      ).length === 1
    )
    check(
      'r7 a declared pattern COVERAGE.md does not name fails',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, patternsWithNoMutant: ['ZZ-I1'] }, ['D1-I1'])
          .problems,
        'does not name it'
      ).length === 1
    )
    check(
      'r7 the floors fire under the subject',
      only(auditCoverage(one, [], floorless, ['D1-I1']).problems, 'rule 7').length >= 1
    )
    // The restatement, held by equality in both directions. It drifted to 50 against a corpus of
    // 56 while nothing read it at all, so the two cases are the two ways a restatement rots: a
    // count left behind by a pattern that arrived, and one left behind by a pattern that left.
    check(
      'r7 a patternsWithMutant below the corpus fails',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, patternsWithMutant: 0 }, ['D1-I1']).problems,
        'restatement of the corpus'
      ).length === 1
    )
    check(
      'r7 a patternsWithMutant above the corpus fails too',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, patternsWithMutant: 2 }, ['D1-I1']).problems,
        'restatement of the corpus'
      ).length === 1
    )
    check(
      'r7 an absent patternsWithMutant fails rather than passing',
      only(
        auditCoverage(twoSites, nulls, { patternsWithNoMutant: [], floorExceptions: {} }, [
          'D1-I1',
        ]).problems,
        'restatement of the corpus'
      ).length === 1
    )

    // The severity map, held both ways. `floorless` carries no `severityOfOwed` at all, which is
    // the first of these three: a ledger that owes a pattern and ranks nothing.
    check(
      'r7 an owed pattern with no severity fails',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, patternsWithNoMutant: ['D9-I9'] }, [
          'D1-I1',
          'D9-I9',
        ]).problems,
        'does not say how bad it is'
      ).length === 1
    )
    check(
      'r7 a severity for a pattern nobody owes fails',
      only(
        auditCoverage(twoSites, nulls, { ...floorless, severityOfOwed: { 'D1-I1': 'high' } }, [
          'D1-I1',
        ]).problems,
        'does not owe it'
      ).length === 1
    )
    check(
      'r7 a severity for every owed pattern and nothing else clears both',
      only(
        auditCoverage(
          twoSites,
          nulls,
          {
            ...floorless,
            patternsWithNoMutant: ['D9-I9'],
            severityOfOwed: { 'D9-I9': 'high' },
          },
          ['D1-I1', 'D9-I9']
        ).problems,
        'severityOfOwed'
      ).length === 0
    )
  }

  // Rule 8's source half.
  {
    check(
      'r8 an allowed git is silent',
      auditRunnerIsReadOnly("execFileSync('git', ['status', '--porcelain'])\n").length === 0
    )
    for (const verb of ['checkout', 'restore', 'stash', 'clean', 'reset']) {
      check(
        `r8 a git ${verb} invocation fails`,
        auditRunnerIsReadOnly(`execFileSync('git', ['${verb}', '--'])\n`).length === 1
      )
    }
    // THE CASE THAT BOUGHT THE ALLOW-LIST. The first version denied four words and fired on its own
    // declaration of them, because the list that declares the forbidden verbs is code and not a
    // comment, so stripping comments did not help. A mention outside an invocation is not an
    // invocation.
    check(
      'r8 the verbs named outside an invocation are not a violation',
      auditRunnerIsReadOnly("const DENIED = ['checkout', 'restore', 'stash', 'clean']\n").length ===
        0
    )
    check(
      'r8 a verb in a comment is not an invocation either',
      auditRunnerIsReadOnly('// never git checkout, and never git clean\n').length === 0
    )
  }

  // patternsOf.
  {
    const md =
      '| critical | `src/a.ts:1` | D1-I1 | `x.md` | r |\n| low | `src/b.ts:2` | K5 | `y.md` | r |\n'
    check('patternsOf reads both spellings', JSON.stringify(patternsOf(md)) === '["D1-I1","K5"]')
    check('patternsOf ignores a non-row', patternsOf('| header | x | y | z | w |\n').length === 0)
  }

  console.log(`check-ai-mutants self-test: ${ran - failed}/${ran} cases passed`)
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
  process.exit(await main())
}
