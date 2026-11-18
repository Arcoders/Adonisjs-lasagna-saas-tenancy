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
 * Files inside that directory which are NOT the policy engine, each with the reason.
 *
 * WAVE 1 PUT THEM THERE AND RULE 2 IS NARROWER THAN THE DIRECTORY NOW. `02-module-map.md` section 3
 * gives `compliance/` the policy engine AND the compliance service AND the erasure command, which is
 * a packaging decision rather than a claim that all three are the engine. Before the move the
 * service sat in `src/services/` and the commands in `src/commands/`, so rule 2 never reached them
 * and rule 3, the gentler one with a reviewed allowlist, did.
 *
 * MEASURED, AND ALL SIX WERE FALSE POSITIVES OF THE ENGINE RULE ON NON-ENGINE CODE. Rule 2's
 * country-code test is `^[A-Z]{2,3}$` over string literals, which is honest over evaluation code and
 * wrong over a Redis call: `redis.set(key, '1', 'NX', 'PX', ttl)` reports two jurisdictions and
 * `res === 'OK'` reports a third. The fourth is the purge command's `description`, which names GDPR
 * in operator-facing help text and is already a reviewed row in rule 3's allowlist.
 *
 * Rule 3 still judges every one of these, so nothing is unguarded: what changes is which of the two
 * rules owns them, back to the one that owned them before the move.
 */
export const NOT_THE_ENGINE = [
  {
    path: 'packages/ai/src/compliance/ai_compliance_service.ts',
    why: 'the service that runs purges and assembles reports, not the evaluator. It calls Redis with `NX` and `PX` and compares the reply to `OK`, which rule 2 reads as three jurisdictions',
  },
  {
    path: 'packages/ai/src/compliance/purge_lease.ts',
    why: "G7 moved the lease out of the service and into its own module, so the three literals the row above describes moved with it: `redis.set(key, token, 'NX', 'PX', ttl)` reports two jurisdictions and `res !== 'OK'` reports a third. Same false positive, same reason, one file further along. Rule 3 still judges it",
  },
  {
    path: 'packages/ai/src/compliance/ai_compliance_controls.ts',
    why: 'the control renderer, which reads what the engine decided rather than deciding it',
  },
  {
    path: 'packages/ai/src/compliance/commands/ai_compliance_capabilities.ts',
    why: 'an ace entrypoint that prints what the engine answered; a command is not the engine',
  },
  {
    path: 'packages/ai/src/compliance/commands/tenant_ai_purge.ts',
    why: 'an ace entrypoint whose operator-facing description names the workflow, already a reviewed row in rule 3 s allowlist for exactly that reason',
  },
]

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
    path: 'packages/ai/src/compliance/commands/tenant_ai_purge.ts',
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
export function auditBakedRegulations(files, notEngineRows = NOT_THE_ENGINE) {
  const problems = []
  const allowed = new Map(ALLOWLIST.map((e) => [e.path, e.reason]))
  const notTheEngine = new Map(notEngineRows.map((e) => [e.path, e.why]))
  const notTheEngineSeen = new Set()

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
    if (path.startsWith(ENGINE_PREFIX) && notTheEngine.has(path)) notTheEngineSeen.add(path)
    if (path.startsWith(ENGINE_PREFIX) && !notTheEngine.has(path)) {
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

  // A NOT_THE_ENGINE row for a file that is no longer under the engine prefix is dead permission,
  // held in the same direction as the allowlist below and for the same reason.
  for (const { path } of notEngineRows) {
    if (!notTheEngineSeen.has(path)) {
      problems.push(
        `${path}: declared as not the policy engine and it is no longer under ${ENGINE_PREFIX}. Delete the row.`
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
