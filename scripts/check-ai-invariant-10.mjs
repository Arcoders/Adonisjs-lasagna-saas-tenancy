#!/usr/bin/env node
// check-ai-invariant-10: the I10 structural guard for the AI satellite.
//
// I10 (packages/ai/ARCHITECTURE.md): "No priced egress happens without a resolved price,
// and cost_gate.ts is the only module that resolves or applies one."
//
// Two halves, and both matter for different reasons.
//
// The COVERAGE half: the priced-egress set is the same closed set I9 already pins (chat
// through the streaming spine, the embedding ingest, the retrieval query embed), and each
// one has to run the cost gate BEFORE it reserves anything. An egress that skipped the
// gate would spend real money outside the budget that exists to bound it, and because the
// gate is inert when `config.ai.cost` is absent, a missing call looks exactly like a host
// who did not configure a governor. Nothing would go red. Hence a scan.
//
// The CHOKE half, in two strengths, because naming a price and looking one up are not
// the same act. CALLING `.priceBook(` outside `cost_gate.ts` is the invariant itself and
// admits no exemption whatever: the reference implementation this wave was designed
// against had its price table in two modules, so its gate and its meter could disagree
// about what a request cost, silently and forever. Merely NAMING `ModelPrice` /
// `ModelPriceResolver` is refused too, but three modules are exempt with written reasons
// (`PRICE_NAME_EXEMPT`), because the type has to be declared, exported and validated
// somewhere and none of those resolves a value. Those exemptions are themselves checked
// in both directions, so one cannot outlive its reason.
//
// The exemptions surfaced the day the corpus was fixed: this scan used to ask git for
// `packages/ai/src/**\/*.ts`, which matches at depth >= 2 only, so the six modules
// directly under `src/` were never read. See `scripts/check-corpus-pathspecs.mjs`.
//
// Pure auditors exported for a focused unit test; the runner scans the real files via
// the shared corpus helper.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const GATE = 'packages/ai/src/cost/cost_gate.ts'
const SPINE = 'packages/ai/src/stream/stream_extension.ts'
const CHAT = 'packages/ai/src/chat/ai_chat_controller.ts'
const RETRIEVAL = 'packages/ai/src/retrieval/retrieval_service.ts'
const INGESTION = 'packages/ai/src/retrieval/embedding_ingestion_service.ts'

/**
 * The closed priced-egress set. Deliberately the same three modules I9 lists as holding a
 * provider dial: every egress that costs money is an egress, and the two guards would be
 * describing different worlds if these lists ever diverged.
 */
const PRICED_EGRESS = [CHAT, RETRIEVAL, INGESTION]

/** Files that must exist for this guard to mean anything. A move must be loud, not silent. */
const PINNED = [GATE, SPINE, ...PRICED_EGRESS]

const ENFORCE = /\benforceCostGate\s*\(/
// Where a price lives. Only the gate may name any of these.
const PRICE_TYPE = /\bModelPriceResolver\b|\bModelPrice\b/
const PRICE_BOOK = /\.priceBook\b/
/**
 * CALLING the host's price book, as opposed to naming it. This is the act the
 * invariant is actually about: a second module that RESOLVES a price is how a gate
 * and a meter come to disagree about what one request cost. Nothing is ever exempt
 * from this one, including the modules below.
 */
const PRICE_RESOLVE = /\.priceBook\s*\(/

/**
 * The modules that may NAME the price types without resolving one, each with the
 * reason it has to.
 *
 * This list exists because the scan was blind to them. `packages/ai/src/**\/*.ts`
 * matches at depth >= 2 only, so the six files sitting directly under `src/` were
 * never read, and the day the corpus was fixed all three of these surfaced at once.
 * They are not violations: a type has to be DECLARED somewhere, a host cannot write
 * a price book without IMPORTING it, and the boot validator has to say the word to
 * explain what it wants. None of them resolves a price, which is why the separate
 * {@link PRICE_RESOLVE} rule above admits no exemptions at all — an entry here buys
 * the right to mention a price, never the right to look one up.
 */
export const PRICE_NAME_EXEMPT = {
  'packages/ai/src/config/define_config.ts':
    'declares ModelPrice and ModelPriceResolver. The host writes the price book against these types, so their declaration site is the host-facing config module by construction; declaring a shape is not resolving a value',
  'packages/ai/src/boot/index.ts':
    're-exports the price types so a host can import them. The api-extractor golden caught their absence as a forgotten export: reachable from AiConfig is not the same as importable, and a host cannot type a priceBook it cannot name',
  'packages/ai/src/config/validate_config.ts':
    'boot-validates that the host supplied a priceBook function and names ModelPrice in the failure text so the operator reads the signature it wants. A typeof check is not a lookup, and the PRICE_RESOLVE rule still forbids this file calling one',
  'packages/ai/src/async/index.ts':
    're-exports the price types for the same reason `src/boot/index.ts` above does, and it is the AI carry of 2026-11-11 that made it necessary: `/jobs` publishes signatures reaching AiConfig, so ABI-02 reported ModelPrice and ModelPriceResolver as forgotten exports of that entry and refused its golden until the entry named them. A barrel line is the weakest possible mention, and the PRICE_RESOLVE rule still forbids this file looking a price up',
  'packages/ai/src/config/config_keys.generated.ts':
    "B7 (D10-I7)'s field census, and the mention is the dotted PATH `cost.priceBook` inside a string literal. `PRICE_BOOK` matches `.priceBook`, which a config path spells the same way a property access does, so this is a match on data rather than on code: the file is a generated list of every leaf field reachable from AiConfig and contains no expression at all. Nothing hand-edits it, and the PRICE_RESOLVE rule still forbids it looking a price up",
  'packages/ai/src/config/config_consumers.ts':
    "B7 (D10-I7)'s consumer table, and the mention is the same dotted path as a `Record` key, `'cost.priceBook': { kind: 'read', module: 'src/cost/cost_gate.ts' }`. The row NAMES the gate as the reader, which is this invariant's own answer written down where a later author will see it, so the mention is the opposite of a second resolver. An entry here buys the right to mention a price and never the right to look one up, and this file is HAND-written, which is exactly why the unexempted PRICE_RESOLVE rule is what keeps it honest",
}
// The reservations a priced egress places. The currency one must not come after the
// token one: the money gate is the tighter of the two and refusing after a token hold
// was placed means the hold has to be unwound, which is the bug this ordering avoids.
const TOKEN_RESERVE = /\bquota\.reserve\s*\(\s*tenant\s*,\s*AI_TOKENS_QUOTA/
/**
 * Placing the currency hold, in either of the two spellings a priced egress uses.
 *
 * `reserveCostPlan` arrived with `08-cost-quota.md`'s Q2, which made it the package's only
 * currency reserve and left `holdCost` as a three-line wrapper over it. Both are the act this rule
 * orders against the token reserve, and naming only the wrapper would have gone quiet on the one
 * site that calls the mint directly, which is `reserveForOffload`: the site this rule could not
 * see at all until the `linesOf` repair below.
 */
const COST_HOLD = /\bholdCost\s*\(|\breserveCostPlan\s*\(/
// The fail-open shape this invariant forbids, mirroring I9's: a gate that only runs when
// something happened to be wired. Inertness is a property of the CONFIG, never of whether
// a caller remembered to pass a dependency.
const OPTIONAL_GATE = /if\s*\(\s*(?:this\.)?(?:deps\.)?#?(?:cost|costGate)\s*\)\s*\{?\s*$/

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Blank comment lines so line ORDER comparisons are not thrown off by prose. */
function stripComments(source) {
  return source
    .split('\n')
    .map((line) => (isComment(line) ? '' : line))
    .join('\n')
}

/** First 0-based line index matching `re`, or -1. Comment lines are blanked first. */
function lineOf(source, re) {
  return stripComments(source)
    .split('\n')
    .findIndex((line) => re.test(line))
}

/** EVERY 0-based line index matching `re`, in order. Comment lines are blanked first. */
export function linesOf(source, re) {
  const found = []
  stripComments(source)
    .split('\n')
    .forEach((line, index) => {
      if (re.test(line)) found.push(index)
    })
  return found
}

/**
 * The last index in `[from, to)` matching `re`, or -1.
 *
 * Rule 3 pairs each token reserve with the gate and the hold in ITS OWN window rather than with
 * the first in the file, and this is the reader that makes a window readable.
 */
function lastMatchIn(source, re, from, to) {
  const lines = stripComments(source).split('\n')
  for (let at = to - 1; at >= from; at -= 1) {
    if (re.test(lines[at] ?? '')) return at
  }
  return -1
}

/**
 * Audit AI source files for I10 violations: a priced egress that never runs the cost gate,
 * a currency hold placed after the token hold, a price resolved outside the gate, or a gate
 * made conditional. `files` is a list of `{ path, source }`. Returns problem strings
 * (empty = ok). Pure, so a unit test can drive it without a filesystem.
 */
export function auditPricedEgress(files) {
  const problems = []
  const seen = new Set(files.map((file) => file.path))

  for (const path of PINNED) {
    if (!seen.has(path)) {
      problems.push(
        `${path}: missing. I10 is enforced here; if it moved, update this guard rather than dropping the rule.`
      )
    }
  }

  for (const { path, source } of files) {
    const code = stripComments(source)
    const priced = PRICED_EGRESS.includes(path)

    // 1. One pricing choke, in two strengths. RESOLVING a price outside the gate is
    //    the invariant itself and nothing is exempt from it; merely NAMING the types
    //    is exempt for the three modules that declare, export and validate them.
    if (path !== GATE && PRICE_RESOLVE.test(code)) {
      problems.push(
        `${path}:${lineOf(source, PRICE_RESOLVE) + 1}: calls the host price book outside ` +
          `cost_gate.ts (I10). One module resolves a price and one applies it; a second ` +
          `resolver is how a gate and a meter start disagreeing about what a request cost`
      )
    } else if (
      path !== GATE &&
      !(path in PRICE_NAME_EXEMPT) &&
      (PRICE_TYPE.test(code) || PRICE_BOOK.test(code))
    ) {
      problems.push(
        `${path}:${lineOf(source, PRICE_TYPE.test(code) ? PRICE_TYPE : PRICE_BOOK) + 1}: ` +
          `resolves or names a price outside cost_gate.ts (I10); take a resolved CostPlan instead`
      )
    }

    // 2. A module that dials a priced provider runs the gate. Inert-when-unconfigured is
    //    the gate's own decision, never the call site's.
    if (priced && !ENFORCE.test(code)) {
      problems.push(
        `${path}: priced egress that never calls enforceCostGate (I10); every provider call ` +
          `this package pays for is priced before it is reserved`
      )
    }

    // 3. Money before tokens, at EVERY token reserve rather than at the first one.
    //
    //    THIS RULE WAS INERT OVER HALF ITS SUBJECT AND `08-cost-quota.md`'s honesty bound says
    //    so: `lineOf` answers the FIRST match per file, so in the ingestion service the gate and
    //    hold inside `ingest` were the only pair ever examined and `reserveForOffload`'s own pair,
    //    a hundred lines further down, was never read. The rule reported OK over a site it had not
    //    looked at, which is the ninth form of inert guard in this bundle and the one that is
    //    hardest to see, because the rule is real and its subject is half missing.
    //
    //    The repair pairs each token reserve with the LAST gate and the LAST hold above it and
    //    below the previous token reserve, which is its own window. That needs no notion of a
    //    function, which this script family does not have. **What it buys and what it does not**:
    //    a second reserve with no gate of its own is now red, and a reserve whose window contains
    //    its gate below it is red. What it cannot do is tell whether the gate it paired with is in
    //    the same function; a gate at the top of a file would cover a reserve anywhere below it
    //    until the next reserve. That is weaker than scopes and strictly stronger than one pair
    //    per file.
    if (priced) {
      const tokenAts = linesOf(source, TOKEN_RESERVE)
      let windowFrom = 0
      for (const tokenAt of tokenAts) {
        const holdAt = lastMatchIn(source, COST_HOLD, windowFrom, tokenAt + 1)
        const gateAt = lastMatchIn(source, ENFORCE, windowFrom, tokenAt + 1)
        if (holdAt === -1) {
          problems.push(
            `${path}:${tokenAt + 1}: a token reserve with no currency hold above it in its own ` +
              `window (from line ${windowFrom + 1}) (I10); reserve money first so an over-budget ` +
              `refusal holds no tokens`
          )
        }
        if (gateAt === -1) {
          problems.push(
            `${path}:${tokenAt + 1}: a token reserve with no enforceCostGate above it in its own ` +
              `window (from line ${windowFrom + 1}) (I10); a refused call must cost zero ` +
              `reserved budget`
          )
        }
        windowFrom = tokenAt + 1
      }
    }

    // 4. Absence must never be permission.
    if (priced || path === SPINE) {
      const optionalAt = lineOf(source, OPTIONAL_GATE)
      if (optionalAt !== -1) {
        problems.push(
          `${path}:${optionalAt + 1}: the cost gate is applied conditionally on a dependency ` +
            `being present (I10); take the config as a required dep and let the gate decide ` +
            `inertness from config.ai.cost`
        )
      }
    }
  }

  return problems
}

/**
 * Audit the naming exemptions themselves, in BOTH directions, the way the purge
 * coverage map is audited. An entry for a file that is gone, or for a file that has
 * stopped naming a price, is an exemption standing over nothing: it would quietly
 * re-admit whatever module moves in under that path next. The reason must be written,
 * because "we forgot" and "it has to be here" look identical once the line is green.
 *
 * Separate from {@link auditPricedEgress} because it is only meaningful over the REAL,
 * COMPLETE corpus: a focused unit test drives the per-file rules with a handful of
 * synthetic files, where an exempt module's absence means nothing at all.
 */
export function auditPriceNameExemptions(files) {
  const problems = []
  for (const [path, why] of Object.entries(PRICE_NAME_EXEMPT)) {
    if (typeof why !== 'string' || why.trim().length < 40) {
      problems.push(
        `${path}: is exempt from the I10 naming rule with no written reason. Say why this ` +
          `module has to name a price type and cannot take a resolved CostPlan instead.`
      )
    }
    const file = files.find((candidate) => candidate.path === path)
    if (file === undefined) {
      problems.push(
        `${path}: is exempt from the I10 naming rule but is not in the scanned corpus. Drop ` +
          `the exemption, or fix the path if the module moved.`
      )
      continue
    }
    const code = stripComments(file.source)
    if (!PRICE_TYPE.test(code) && !PRICE_BOOK.test(code)) {
      problems.push(
        `${path}: is exempt from the I10 naming rule but names no price type any more. ` +
          `Remove the exemption; a standing exemption re-admits whatever moves in next.`
      )
    }
  }
  return problems
}

/** The two scope brands X8 added, and the one module allowed to assert either. */
const SCOPE_BRANDS = ['RequestWorstCase', 'CallHold']

/**
 * X8's cast rule, and the ONLY rule X8 adds. The first design wanted a syntactic guard over
 * `worstCaseMicros` reads and it is dropped, because it would have gone red on three legitimate
 * aggregate reads: the audit row's `estimatedCostMicros`, the over-cap refusal and
 * `hasCostToHold`. A scan needing a carve-out for correct code is a scan that will be silenced.
 *
 * What is left is the residue every brand in this package has. `CallHold` makes
 * `hold: plan.worstCaseMicros` a type error at the one place that used to write it, and
 * `as CallHold` puts it straight back with the type's blessing. So the assertion is confined to
 * `cost_gate.ts`, where it IS the mint, and held in both directions: a gate that stops asserting
 * means the brands are no longer produced and every signature naming them is unreachable.
 *
 * The laundered form is forbidden in the gate too, which the other brand rules here do not need to
 * say: `as unknown as CallHold` inside the mint module would pass a direct match while bypassing
 * the compiler's only check on what is being minted.
 */
export function auditScopeBrandCasts(files) {
  const problems = []
  const gate = files.find((file) => file.path.replace(/\\/g, '/') === GATE)
  if (gate === undefined) {
    problems.push(
      `${GATE} is not in the scanned set, so X8's cast rule examined nothing and this guard would ` +
        'report OK. It is where the two scope brands are declared and minted.'
    )
    return problems
  }

  for (const brand of SCOPE_BRANDS) {
    const direct = new RegExp(`as\\s+${brand}\\b`, 'g')
    const laundered = new RegExp(`as\\s+unknown\\s+as\\s+${brand}\\b`)
    let mintedHere = false
    for (const file of files) {
      const normalized = file.path.replace(/\\/g, '/')
      const bare = stripComments(file.source)
      const hits = [...bare.matchAll(direct)]
      if (normalized === GATE) {
        mintedHere = hits.length > 0
        if (laundered.test(bare)) {
          problems.push(
            `${GATE}: asserts \`as unknown as ${brand}\`, the laundered form. Inside the mint the ` +
              'cast IS the mint, and laundering it bypasses the compiler’s only check on ' +
              'what is being minted.'
          )
        }
        continue
      }
      if (hits.length > 0) {
        problems.push(
          `${normalized}: asserts \`as ${brand}\` ${hits.length} time(s), and the one sanctioned ` +
            `site is ${GATE}. The two brands exist because a request aggregate and a per-call ` +
            'hold were one number: every repair attempt reserved everything all N calls can ' +
            'commit, so attempt two was refused a request the gate had already approved. A cast ' +
            'here puts that back with the type’s blessing.'
        )
      }
    }
    if (!mintedHere) {
      problems.push(
        `${GATE} carries no \`as ${brand}\` at all. Either the brand is no longer minted, in ` +
          'which case every signature naming it is unreachable and the scope claim is empty, or ' +
          'the mint moved and this rule moves with it. A rule that only forbids goes green the ' +
          'moment its subject leaves.'
      )
    }
  }
  return problems
}

function run() {
  const paths = trackedFiles(repoRoot, { subject: 'ai src (I10)', dirs: ['packages/ai/src'] })

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = [
    ...auditPricedEgress(files),
    ...auditPriceNameExemptions(files),
    ...auditScopeBrandCasts(files),
  ]

  if (problems.length > 0) {
    console.error(
      `check-ai-invariant-10: ${problems.length} I10 (priced-egress) violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-invariant-10: OK (${files.length} AI source file(s), every priced egress is gated and cost_gate.ts is the only pricing module).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
