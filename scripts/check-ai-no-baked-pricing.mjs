#!/usr/bin/env node
// check-ai-no-baked-pricing: the "nothing hardwired" guard for the currency cost governor.
//
// The constitution for this package says no vendor price table, ever. The reason is not
// purity: a bundled price is wrong the week a vendor changes a tier, wrong for every
// negotiated contract, and wrong for every BYOK deployment, and being wrong here means
// enforcing a budget against a number nobody chose. So prices are the host's, supplied
// through `config.ai.cost.priceBook`, and this scan proves none crept back into source.
//
// The worked counter-example is the reference implementation this wave was designed
// against: it duplicated its price table across two modules, so the number a request was
// gated on and the number it was billed at could drift apart with nothing to notice.
//
// Two rules, deliberately narrow so the guard stays honest rather than noisy:
//
//   1. No numeric literal bound to a price-shaped identifier anywhere in packages/ai/src,
//      outside constants.ts (which holds unit conversions and bounds, not prices).
//   2. No vendor model name on a line that also mentions money.
//
// Pure auditor exported for a focused unit test; the runner scans the real files via
// git ls-files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * The one file allowed to bind a number to a cost-shaped name. It holds unit conversions
 * (tokens per price unit), bounds (the chars-per-token ceiling, the currency label length)
 * and metric names. None of those is a price: a price answers "what does this model cost",
 * and nothing in there does.
 */
const UNIT_CONSTANTS = 'packages/ai/src/constants.ts'

/**
 * A number bound to a price-shaped identifier: `inputMicrosPerKToken: 3`, `const costPer =
 * 0.002`, `pricePerToken = 15`. The `micros`/`rate` stems are included because they are
 * how a price would most naturally be smuggled in under a different word.
 *
 * Two alternatives, and the shape of them is what keeps this guard from crying wolf. The
 * first matches an identifier that STARTS with a price stem (`cost = 3`, `priceMicros: 2`);
 * the second matches one that embeds a stem in camelCase (`inputMicrosPerKToken: 3`), and
 * is case-SENSITIVE on purpose. A naive case-insensitive `\w*cost\w*` would fire on every
 * `cost_price_unknown: 402` in the error-status table, which is a snake_case error code
 * next to an HTTP status and has nothing to do with money. Prices in this codebase are
 * camelCase properties; error codes are snake_case. The regex encodes that difference
 * rather than needing an allowlist that would rot.
 */
const PRICE_LITERAL = new RegExp(
  [
    '(?:^|[^A-Za-z0-9_])(?:price|pricing|cost|micros|rate)[A-Za-z0-9]*\\s*[:=]\\s*-?\\d',
    '[a-z0-9](?:Price|Pricing|Cost|Micros|Rate)[A-Za-z0-9]*\\s*[:=]\\s*-?\\d',
  ].join('|')
)

/**
 * Vendor model identifiers. Model NAMES are legitimate elsewhere in the package (the
 * allow-list, the provider defaults), so this only fires when one shares a line with a
 * money word, which is what a baked price table looks like.
 */
const VENDOR_MODEL =
  /\b(?:gpt|claude|deepseek|kimi|moonshot|mistral|gemini|llama|qwen|ernie)[-\w.]*\b/i
/**
 * Deliberately loose, and without word boundaries: a real baked table is as likely to be
 * written `PRICES_USD` or `COST_PER_KTOKEN` as `price`, and `\b` never fires inside
 * SCREAMING_SNAKE because `_` is a word character. Looseness is safe here because this
 * rule ALSO requires a vendor model name on the same line, and it is the pair that makes
 * a price table rather than either half alone.
 */
const MONEY_WORD = /pric|cost|micros|(?:^|[^A-Za-z])(?:usd|eur|cents?)(?![A-Za-z])|per[-_]?k?token/i

/**
 * A number that is self-evidently not a price even beside a cost-shaped name: zero.
 * The negative lookahead is load-bearing. Without it `= 0.002` matches on its leading
 * `0` and is waved through, which is exactly the fractional per-token rate this guard
 * exists to catch.
 */
const HARMLESS = /[:=]\s*-?0+(?:\.0+)?(?![.\d])/

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/**
 * Audit AI source files for baked pricing. `files` is a list of `{ path, source }`.
 * Returns problem strings (empty = ok). Pure, so a unit test can drive it without a
 * filesystem.
 */
export function auditBakedPricing(files) {
  const problems = []

  for (const { path, source } of files) {
    source.split('\n').forEach((line, i) => {
      if (isComment(line)) return

      if (path !== UNIT_CONSTANTS && PRICE_LITERAL.test(line) && !HARMLESS.test(line)) {
        problems.push(
          `${path}:${i + 1}: a numeric literal bound to a price-shaped identifier. ` +
            `The library ships no prices: resolve it through config.ai.cost.priceBook, ` +
            `or move a genuine unit constant to constants.ts.`
        )
      }

      if (VENDOR_MODEL.test(line) && MONEY_WORD.test(line)) {
        problems.push(
          `${path}:${i + 1}: a vendor model name on a line that also mentions money. ` +
            `That is the shape of a baked price table; the host owns the price book.`
        )
      }
    })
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
  const problems = auditBakedPricing(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-no-baked-pricing: ${problems.length} baked-pricing violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-no-baked-pricing: OK (${files.length} AI source file(s), no vendor price in source).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
