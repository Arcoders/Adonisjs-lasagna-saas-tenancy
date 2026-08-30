#!/usr/bin/env node
// check-corpus-pathspecs: no source scan may ask git for its corpus with a `**` pathspec.
//
// The bug this closes is not a wrong value in one script. It is a pathspec form that
// reads as "everything underneath" and means something narrower: git's `**` is only
// magic as a whole path component, so `packages/ai/src/**\/*.ts` requires a literal
// `/` after `src` and therefore matches at depth >= 2 ONLY. Every file sitting
// directly under the directory is dropped, and the scan then reports OK over a corpus
// it never read. Nothing goes red, because a scan that found nothing and a scan that
// looked at nothing produce the same output.
//
// It was not hypothetical. Eleven AI guards were blind to `constants.ts`,
// `define_config.ts`, `index.ts`, `routes.ts`, `tools.ts` and `validate_config.ts`;
// four repo-wide guards plus the shared backoffice-model discovery were blind to 110
// `packages/<pkg>/src/*.ts` files; the prompt-cache guard scanned 5 of the 11 provider
// modules its entire docblock is about; and two pathspecs matched NOTHING AT ALL
// (`packages/ai/tenant_migrations/**\/*.ts`, whose two migrations both live at depth 1,
// and `packages/ai/providers/**\/*.ts`). Widening the corpus immediately surfaced three
// real I10 hits that had been sitting in `define_config.ts`, `index.ts` and
// `validate_config.ts`.
//
// The lesson had already been learned once, in a comment in
// `check-safe-fetch-classification.mjs`, and carried nowhere. That is what makes this
// a guard rather than another comment: the fix belongs on the door, not on the value.
//
// The sanctioned way to name a corpus is `scripts/lib/tracked-files.mjs`, which takes
// DIRECTORIES, filters extensions in JavaScript, and refuses an empty result. Both
// inert pathspecs above would have failed loudly the day they were written.
//
// Comments are stripped before scanning, so the two places that WARN about the trap in
// prose (this file, and the comments in check-ai-invariant-9 and
// check-safe-fetch-classification) do not trip it.

import { readFileSync, readdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')
const SCRIPTS = join(repoRoot, 'scripts')

/** The helper every corpus must come from, and the floor that keeps it from going unused. */
const HELPER = 'scripts/lib/tracked-files.mjs'
const MIN_HELPER_CALLERS = 12

/**
 * A git pathspec containing `**`, inside a call that asks git for files.
 *
 * Matched on the LINE rather than parsed, because every call site in this repo writes
 * the pathspec as a literal on one line, and a scanner that needed a parser to see a
 * string literal would be the more fragile of the two.
 */
const LS_FILES = /\bls-files\b/
const DOUBLE_STAR_PATHSPEC = /['"][^'"]*\*\*[^'"]*['"]/

function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Lines of `source` that are code, as `[lineNumber, text]`. */
function codeLines(source) {
  return source
    .split('\n')
    .map((text, i) => [i + 1, text])
    .filter(([, text]) => !isComment(text))
}

/**
 * Audit scanner sources for a `**` corpus pathspec. `files` is `{ path, source }[]`.
 * Returns problem strings (empty = ok). Pure, so a unit test can drive it.
 */
export function auditCorpusPathspecs(files) {
  const problems = []
  for (const { path, source } of files) {
    for (const [line, text] of codeLines(source)) {
      if (!LS_FILES.test(text)) continue
      if (!DOUBLE_STAR_PATHSPEC.test(text)) continue
      problems.push(
        `${path}:${line}: asks git for a corpus with a \`**\` pathspec. That form matches at ` +
          `depth >= 2 only, so every file directly under the directory is silently dropped and ` +
          `the scan reports OK over a corpus it never read. Name directories through ` +
          `${HELPER} instead, which also refuses an empty corpus`
      )
    }
  }
  return problems
}

/**
 * Audit that the helper is actually load-bearing. A shared corpus module nobody calls
 * is the same inert control as a guard with an empty subject: it reads as protection
 * while every scanner quietly rolls its own pathspec again.
 */
export function auditHelperAdoption(files) {
  const callers = files.filter(({ source }) => /from '\.(?:\/lib)?\/tracked-files\.mjs'/.test(source))
  if (callers.length >= MIN_HELPER_CALLERS) return []
  return [
    `${HELPER}: only ${callers.length} scanner(s) take their corpus from the shared helper, ` +
      `below the floor of ${MIN_HELPER_CALLERS}. Either the helper is being abandoned one ` +
      `scanner at a time, or the floor is stale and should move with a reason.`,
  ]
}

function run() {
  const files = []
  for (const dir of [SCRIPTS, join(SCRIPTS, 'lib')]) {
    for (const name of readdirSync(dir)) {
      if (!name.endsWith('.mjs')) continue
      const abs = join(dir, name)
      const rel = abs.slice(repoRoot.length + 1).split('\\').join('/')
      files.push({ path: rel, source: readFileSync(abs, 'utf8') })
    }
  }

  if (files.length === 0) {
    console.error('check-corpus-pathspecs: found no scanner sources to audit. Refusing to pass.')
    process.exit(1)
  }

  const problems = [...auditCorpusPathspecs(files), ...auditHelperAdoption(files)]
  if (problems.length > 0) {
    console.error(
      `check-corpus-pathspecs: ${problems.length} corpus violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-corpus-pathspecs: OK (${files.length} scanner(s); no \`**\` corpus pathspec, and the ` +
      `shared helper is used by at least ${MIN_HELPER_CALLERS}).`
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
