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
// The CHOKE half: only `cost_gate.ts` may name `ModelPriceResolver`, `ModelPrice`, or read
// `.cost.priceBook`. The reference implementation this wave was designed against had its
// price table in two modules, so its gate and its meter could disagree about what a
// request cost, silently and forever. One module resolves, one module applies, and this is
// what keeps it that way.
//
// Pure auditor exported for a focused unit test; the runner scans the real files via
// git ls-files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

const GATE = 'packages/ai/src/gateway/cost_gate.ts'
const SPINE = 'packages/ai/src/gateway/stream_extension.ts'
const CHAT = 'packages/ai/src/gateway/ai_chat_controller.ts'
const RETRIEVAL = 'packages/ai/src/services/retrieval_service.ts'
const INGESTION = 'packages/ai/src/services/embedding_ingestion_service.ts'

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
// The reservations a priced egress places. The currency one must not come after the
// token one: the money gate is the tighter of the two and refusing after a token hold
// was placed means the hold has to be unwound, which is the bug this ordering avoids.
const TOKEN_RESERVE = /\bquota\.reserve\s*\(\s*tenant\s*,\s*AI_TOKENS_QUOTA/
const COST_HOLD = /\bholdCost\s*\(/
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

    // 1. One pricing choke. A second module holding a price is how a gate and a meter
    //    start disagreeing about what the same request cost.
    if (path !== GATE && (PRICE_TYPE.test(code) || PRICE_BOOK.test(code))) {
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

    // 3. Money before tokens. A currency refusal must cost zero token reservation.
    if (priced) {
      const holdAt = lineOf(source, COST_HOLD)
      const tokenAt = lineOf(source, TOKEN_RESERVE)
      if (holdAt !== -1 && tokenAt !== -1 && holdAt > tokenAt) {
        problems.push(
          `${path}:${holdAt + 1}: the currency hold is placed AFTER the token reserve on line ` +
            `${tokenAt + 1} (I10); reserve money first so an over-budget refusal holds no tokens`
        )
      }
      const gateAt = lineOf(source, ENFORCE)
      if (gateAt !== -1 && tokenAt !== -1 && gateAt > tokenAt) {
        problems.push(
          `${path}:${gateAt + 1}: the cost gate runs AFTER quota.reserve on line ${tokenAt + 1} ` +
            `(I10); a refused call must cost zero reserved budget`
        )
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

function run() {
  const paths = execFileSync('git', ['ls-files', 'packages/ai/src/**/*.ts'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditPricedEgress(files)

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
