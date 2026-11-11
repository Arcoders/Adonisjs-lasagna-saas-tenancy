#!/usr/bin/env node
// check-ai-no-baked-regulations: the "nada cableado" guard for the AI satellite.
//
// The constitution this enforces, in one sentence: THIS LIBRARY NEVER KNOWS THE NAME OF
// A REGULATION. Adding a country, a norm, or next year's amendment is configuration, so
// no company ever waits for a library release to comply with its own government.
//
// The failure it prevents is not dramatic and that is exactly why it needs a machine.
// Hardcoding a citation is always the shortest path. One `frameworks: ['gdpr:art30']`
// in a control is five seconds of work and reads as helpfulness in review; what it
// actually does is move a fact that changes with the world into an artifact that
// changes with a release, and it strands every operator whose regulator is not the one
// that got hardcoded. The design that replaced it (a closed capability vocabulary in
// code, open effective-dated citations in host data) only survives if regressing to
// the short path fails a gate.
//
// Three rules, each closing a different way back in:
//
//   1. No framework token is MINTED in source. A `frameworks:` array may be empty (a
//      control that attests and cites nothing) or built from host data by
//      interpolation, but a quoted literal inside one is a citation this library
//      invented on an operator's behalf.
//   2. The policy engine itself (`src/compliance/**`) contains no regulation name and
//      no country code in any string literal. It is the module a future contributor
//      would most naturally "help" by special-casing a jurisdiction.
//   3. Everywhere else in `packages/ai/src`, a regulation name in a string literal
//      needs an allowlist entry with a reason. Prose in a comment is free; a string is
//      something a user reads or a machine compares, so it is a deliberate act.
//
// Pure auditor exported for a focused unit test; the runner scans the real files.

import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/**
 * Regulation and framework vocabulary. Deliberately spelled out rather than derived:
 * the list being visible is what makes adding to it a decision somebody makes on
 * purpose, and every entry here is a name whose appearance in a string literal means
 * this library has taken a position on a jurisdiction.
 */
const REGULATION_WORDS =
  /\b(gdpr|hipaa|ccpa|cpra|pipl|pipeda|lgpd|popia|appi|dpdp|pdpa|ferpa|glba|coppa|sox|hitech|euaiact|eu[\s-]?ai[\s-]?act|soc[\s-]?2|iso[\s-]?27001|iso[\s-]?42001|nist|pci[\s-]?dss|ley[\s-]?09[\s-]?08)\b/i

/**
 * ISO-3166 codes as standalone string literals, inside the policy engine only. Narrow
 * on purpose: a bare two-letter code is a jurisdiction, while the same letters inside
 * a sentence are not, and a guard that cannot tell the difference gets disabled.
 */
const COUNTRY_CODE_LITERAL = /^(?:[A-Z]{2}|[A-Z]{3})$/

/** Where the policy engine lives. Rule 2's blast zone. */
const ENGINE_PREFIX = 'packages/ai/src/compliance/'

/**
 * Reviewed exceptions to rule 3, each with the reason it is not a baked regulation.
 *
 * Both entries name a data-subject workflow in help text an operator reads at a
 * terminal. Neither is a citation this library acts on, neither reaches the compliance
 * report, and neither changes what is enforced. They stay because a purge command that
 * refused to say what it is for would be worse documentation in the name of a cleaner
 * grep.
 */
const ALLOWLIST = [
  {
    path: 'packages/ai/src/commands/tenant_ai_purge.ts',
    reason:
      'operator-facing help text for the erasure command; names the workflow a user is looking for, ' +
      'is never compared, parsed, or reported against',
  },
]

/** Is a line a comment? Prose about a regulation is not a baked regulation. */
function isComment(line) {
  const t = line.trim()
  return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')
}

/** Blank comment lines so the rules read code only. */
function stripComments(source) {
  return source
    .split('\n')
    .map((line) => (isComment(line) ? '' : line))
    .join('\n')
}

/** 1-based line number of a character offset. */
function lineAt(code, index) {
  return code.slice(0, index).split('\n').length
}

/** Every single- or double-quoted string literal in the (comment-stripped) source. */
function stringLiterals(code) {
  const out = []
  const re = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1/g
  let match
  while ((match = re.exec(code)) !== null) {
    out.push({ value: match[2], index: match.index })
  }
  return out
}

/**
 * @param files array of { path, source } with repo-relative paths
 */
export function auditBakedRegulations(files) {
  const problems = []
  const allowed = new Map(ALLOWLIST.map((e) => [e.path, e.reason]))

  for (const { path, source } of files) {
    const code = stripComments(source)

    // Rule 1: no minted framework token, anywhere.
    const frameworkArrays = [...code.matchAll(/frameworks\s*:\s*\[([^\]]*)\]/g)]
    for (const match of frameworkArrays) {
      const body = match[1] ?? ''
      const literal = /(['"])((?:\\.|(?!\1)[^\\\n])*)\1/.exec(body)
      if (literal) {
        problems.push(
          `${path}:${lineAt(code, match.index)}: mints the framework token ${literal[0]} in source. ` +
            'A citation is host data: leave the array empty to attest without citing, or build it from ' +
            'a host-authored obligation'
        )
      }
    }

    const literals = stringLiterals(code)

    // Rule 2: the policy engine names no jurisdiction at all.
    if (path.startsWith(ENGINE_PREFIX)) {
      for (const { value, index } of literals) {
        if (REGULATION_WORDS.test(value)) {
          problems.push(
            `${path}:${lineAt(code, index)}: the policy engine names a regulation ("${value.slice(0, 60)}"). ` +
              'The engine decides capabilities; which regulation requires one is host data'
          )
        }
        if (COUNTRY_CODE_LITERAL.test(value)) {
          problems.push(
            `${path}:${lineAt(code, index)}: the policy engine carries a country code ("${value}"). ` +
              'Jurisdiction is resolved by the host through applicableProfiles, never here'
          )
        }
      }
      continue
    }

    // Rule 3: elsewhere, a regulation name in a string needs a reviewed reason.
    for (const { value, index } of literals) {
      if (!REGULATION_WORDS.test(value)) continue
      if (allowed.has(path)) continue
      problems.push(
        `${path}:${lineAt(code, index)}: names a regulation in a string literal ` +
          `("${value.slice(0, 60)}"). Say what the MECHANISM does instead, or add a reviewed entry to ` +
          'ALLOWLIST in scripts/check-ai-no-baked-regulations.mjs explaining why this string is not a citation'
      )
    }
  }

  // An allowlist entry for a file that no longer needs one is dead permission, and dead
  // permission is how an allowlist grows into a blanket exemption.
  const scanned = new Set(files.map((f) => f.path))
  for (const entry of ALLOWLIST) {
    if (!scanned.has(entry.path)) continue
    const file = files.find((f) => f.path === entry.path)
    const stillNeeded = stringLiterals(stripComments(file.source)).some((l) =>
      REGULATION_WORDS.test(l.value)
    )
    if (!stillNeeded) {
      problems.push(
        `${entry.path} is on the ALLOWLIST but no longer names a regulation in any string literal; ` +
          'remove the entry rather than leaving a standing exemption'
      )
    }
  }

  return problems
}

function run() {
  const paths = execFileSync('git', ['ls-files', 'packages/ai/src', 'packages/ai/providers'], {
    cwd: repoRoot,
    encoding: 'utf8',
  })
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.endsWith('.ts'))

  const files = paths.map((rel) => ({
    path: rel,
    source: readFileSync(join(repoRoot, rel), 'utf8'),
  }))
  const problems = auditBakedRegulations(files)

  if (problems.length > 0) {
    console.error(
      `check-ai-no-baked-regulations: ${problems.length} hardwired-regulation violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  console.log(
    `check-ai-no-baked-regulations: OK (${files.length} AI source file(s); no framework token is minted ` +
      'in source and the policy engine names no jurisdiction).'
  )
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  run()
}
