/**
 * ABI-05's gate: removal is dated, never silent.
 *
 * `03-abi.md`'s ABI-05 names this file in its own mechanism field and the file did not exist. That is
 * the shape `01-diagnosis.md` calls R4 with the fuse lit: an invariant whose control is written down,
 * reviewed, cited by a generated table, and read by nothing. The subject was violated at the same
 * time, which is how the absence was found rather than reasoned about:
 * `src/audit/audit_log_service.ts` carried `@deprecated` with no removal date and the `/audit` golden
 * printed it, from the day of the carry.
 *
 * WHAT A DATE BUYS, because a reader will ask why a tag needs one at all. A `@deprecated` with no date
 * is a promise with no deadline, and the only thing that ever removes such a symbol is somebody
 * noticing. `04-crosswalk.md` is a nine-package migration that will want the tag on every renamed
 * symbol, so the habit set now is the one in place when there are hundreds of them. The date is not a
 * commitment to remove ON it: the wording is "removed no earlier than", so it is the floor under the
 * removal and the thing a consumer plans against.
 *
 * THE HORIZON IS SIX MONTHS AND THAT IS A DECISION THIS GATE MAKES, said out loud because ABI-05's
 * own block does not state one. The invariant requires a date and says nothing about how to choose it,
 * so without a default every date is invented at the moment somebody writes a tag, which is the
 * judgement call ABI-05 exists to replace. Six months from the deprecation is what this gate suggests
 * in its failure message; it does not ENFORCE a horizon, because a host-facing symbol and an internal
 * alias do not deserve the same one, and a rule that forced them equal would be obeyed by writing the
 * minimum. ABI-05's block should carry the horizon, and that it does not is named here rather than
 * fixed quietly: changing an invariant body owes a behaviour-only closing round.
 *
 * THE THREE RULES.
 *   1. EVERY `@deprecated` CARRIES A REMOVAL DATE, in the form `removed no earlier than YYYY-MM-DD`.
 *      Absent or malformed fails the run. The tag is read off the JSDoc the TypeScript parser
 *      produces and never off the text, because this file's own docblock writes the tag in order to
 *      explain it and a scan that matched the string would count that and every mention in prose.
 *   2. A DATE THAT HAS PASSED WARNS AND DOES NOT FAIL, which is ABI-05's fail posture exactly. A
 *      passed date means the symbol is removable, not that the build is broken, and failing there
 *      would make the clock itself break CI on a day nobody changed anything. That is the difference
 *      between a gate somebody acts on and a gate somebody deletes.
 *   3. THE DATE IS A REAL DATE. `2027-02-30` matches the shape and is not a day, and a floor nobody
 *      can reach is worse than no floor. It is parsed and compared back, so a shape that round-trips
 *      to something else is malformed.
 *
 * WHAT IT DOES NOT DO. It cannot tell whether a deprecated symbol still has callers, which is the
 * question that decides whether the date is realistic; `knip` answers a version of that for the
 * repository and nothing answers it for a consumer. And it says nothing about a symbol REMOVED without
 * a prior deprecation: that one is caught by the golden diff, which is ABI-05's own
 * inexpressibility field and `check-api-report.mjs`'s subject.
 *
 * Run: `node scripts/check-deprecation-dates.mjs [--package <dir>]`
 *      `node scripts/check-deprecation-dates.mjs --self-test`
 */
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import process from 'node:process'
import ts from 'typescript'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

/** The tag this gate is about. */
export const TAG = 'deprecated'

/** The phrase a dated deprecation carries, which is ABI-05's own wording. */
export const PHRASE = 'removed no earlier than'

/** The horizon the failure message suggests, in months. Not enforced; see the docblock. */
export const SUGGESTED_HORIZON_MONTHS = 6

/** One path spelling, so a walked path and a reported one compare on Windows too. */
const norm = (p) => String(p).split('\\').join('/')

/** Every `.ts` module under a package's `src`, which is the subject. */
export function modulesOf(packageDir, read = readdirSync, has = existsSync) {
  const base = join(packageDir, 'src')
  if (!has(base)) return []
  const out = []
  const walk = (dir) => {
    for (const entry of read(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) walk(full)
      else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(full)
    }
  }
  walk(base)
  return out.sort()
}

/**
 * Every `@deprecated` tag in one module, off the parse tree with the symbol it sits on.
 *
 * `ts.getJSDocTags` and not a regular expression, for the reason rule 1 gives: this gate's own
 * docblock, and ABI-05's block, and the invariant table all write the tag in prose.
 */
export function deprecationsIn(source, path = 'module.ts') {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const out = []
  const walk = (node) => {
    for (const tag of ts.getJSDocTags(node)) {
      if (tag.tagName.text !== TAG) continue
      const comment =
        typeof tag.comment === 'string'
          ? tag.comment
          : (tag.comment ?? []).map((part) => part.text ?? '').join('')
      const name =
        ts.isVariableDeclaration(node) || ts.isFunctionDeclaration(node)
          ? node.name?.getText(file)
          : ts.isTypeAliasDeclaration(node) ||
              ts.isInterfaceDeclaration(node) ||
              ts.isClassDeclaration(node) ||
              ts.isMethodDeclaration(node) ||
              ts.isPropertySignature(node) ||
              ts.isPropertyDeclaration(node)
            ? node.name?.getText(file)
            : undefined
      const line = file.getLineAndCharacterOfPosition(tag.getStart(file)).line + 1
      out.push({ name: name ?? '(unnamed declaration)', comment: comment.trim(), line })
    }
    ts.forEachChild(node, walk)
  }
  walk(file)
  return out
}

/** The date a deprecation names, or why it has none. */
export function dateOf(comment) {
  const at = comment.indexOf(PHRASE)
  if (at === -1) return { kind: 'absent' }
  const rest = comment.slice(at + PHRASE.length).trimStart()
  const match = /^(\d{4}-\d{2}-\d{2})/.exec(rest)
  if (!match) return { kind: 'malformed', saw: rest.slice(0, 20) }
  const text = match[1]
  const parsed = new Date(`${text}T00:00:00Z`)
  // A shape that is not a day: `2027-02-30` parses and normalises to March, so it round-trips to
  // something else. A floor nobody can reach is worse than no floor.
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== text) {
    return { kind: 'malformed', saw: text }
  }
  return { kind: 'dated', date: text, at: parsed }
}

/** The whole judgement, over an injectable clock so rule 2 can be driven without waiting. */
export function judge(packageDir, options = {}) {
  const { now = new Date(), read = (p) => readFileSync(p, 'utf8') } = options
  const violations = []
  const warnings = []
  let tags = 0

  for (const path of modulesOf(packageDir)) {
    const rel = norm(relative(packageDir, path))
    for (const found of deprecationsIn(read(path), rel)) {
      tags += 1
      const date = dateOf(found.comment)
      const where = `${rel}:${found.line} ${found.name}`
      if (date.kind === 'absent') {
        const suggestion = new Date(now)
        suggestion.setUTCMonth(suggestion.getUTCMonth() + SUGGESTED_HORIZON_MONTHS)
        violations.push(
          `${where} is @deprecated with no removal date. ABI-05's form is "@deprecated Use X, ` +
            `${PHRASE} YYYY-MM-DD": a tag with no date is a promise with no deadline, and the only ` +
            `thing that ever removes such a symbol is somebody noticing. Six months from today is ` +
            `${suggestion.toISOString().slice(0, 10)}, and the horizon is yours to choose`
        )
      } else if (date.kind === 'malformed') {
        violations.push(
          `${where} says "${PHRASE} ${date.saw}", which is not a date of the form YYYY-MM-DD. A ` +
            `floor a consumer cannot read, or one that is not a real day, is worse than no floor`
        )
      } else if (date.at.getTime() < now.getTime()) {
        warnings.push(
          `${where} may be removed: its floor was ${date.date}. ABI-05 warns rather than failing ` +
            `here, because a passed date means the symbol is removable and not that the build broke`
        )
      }
    }
  }

  return { violations, warnings, tags }
}

function main(argv) {
  const at = argv.indexOf('--package')
  const packageDir = at === -1 ? join(ROOT, 'packages', 'sol') : argv[at + 1]
  const { violations, warnings, tags } = judge(packageDir)
  for (const w of warnings) console.error(`WARNING    ${w}`)
  for (const v of violations) console.error(`VIOLATION  ${v}`)
  console.log(
    `check-deprecation-dates: ${tags} @deprecated tag(s), ${warnings.length} removable, ` +
      `${violations.length} violation(s)`
  )
  if (violations.length > 0) process.exit(1)
}

function selfTest() {
  let cases = 0
  const failures = []
  const say = (what, ok, detail = '') => {
    cases += 1
    if (!ok) failures.push(`${what}${detail ? `: ${detail}` : ''}`)
  }

  const scratch = mkdtempSync(join(tmpdir(), 'deprecation-dates-'))
  try {
    const plant = (name, body) => {
      const dir = join(scratch, name)
      const file = join(dir, 'src', 'thing.ts')
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, body)
      return dir
    }
    const NOW = new Date('2026-11-04T00:00:00Z')

    // ---- Rule 1 --------------------------------------------------------------------------------
    let out = judge(
      plant('dated', `/**\n * Old.\n * @deprecated Use Next, ${PHRASE} 2027-05-04.\n */\nexport type Old = string\n`),
      { now: NOW }
    )
    say('a dated deprecation is clean', out.violations.length === 0, JSON.stringify(out.violations))
    say('and it is counted', out.tags === 1, String(out.tags))

    out = judge(plant('undated', '/**\n * Old.\n * @deprecated Use Next instead.\n */\nexport type Old = string\n'), {
      now: NOW,
    })
    say('an undated one is red', out.violations.some((v) => v.includes('no removal date')))
    say(
      'and the message names the symbol and suggests a floor six months out',
      out.violations.some((v) => v.includes('Old') && v.includes('2027-05-04')),
      JSON.stringify(out.violations)
    )

    out = judge(
      plant('malformed', `/**\n * @deprecated ${PHRASE} soon.\n */\nexport type Old = string\n`),
      { now: NOW }
    )
    say('a date that is not a date is red', out.violations.some((v) => v.includes('not a date')))

    // ---- Rule 3 --------------------------------------------------------------------------------
    out = judge(
      plant('notaday', `/**\n * @deprecated ${PHRASE} 2027-02-30.\n */\nexport type Old = string\n`),
      { now: NOW }
    )
    say(
      'a shape that is not a real day is red, not accepted by the regex alone',
      out.violations.some((v) => v.includes('2027-02-30')),
      JSON.stringify(out.violations)
    )
    say('dateOf agrees', dateOf(`${PHRASE} 2027-02-30`).kind === 'malformed')
    say('and a real day parses', dateOf(`${PHRASE} 2027-05-04`).date === '2027-05-04')

    // ---- Rule 2 --------------------------------------------------------------------------------
    const passed = plant('passed', `/**\n * @deprecated ${PHRASE} 2026-01-01.\n */\nexport type Old = string\n`)
    out = judge(passed, { now: NOW })
    say('a passed floor WARNS', out.warnings.some((w) => w.includes('may be removed')))
    say('and does not fail the run', out.violations.length === 0, JSON.stringify(out.violations))
    out = judge(passed, { now: new Date('2025-01-01T00:00:00Z') })
    say('while a future floor says nothing at all', out.warnings.length === 0 && out.violations.length === 0)

    // ---- The reader ----------------------------------------------------------------------------
    say(
      'the tag is read off the parse tree, so prose naming it does not count',
      deprecationsIn('// @deprecated in a line comment\nconst x = 1\n').length === 0
    )
    say(
      'and a docblock that MENTIONS the word without the tag does not count',
      deprecationsIn('/**\n * Talks about deprecated things.\n */\nexport const x = 1\n').length === 0
    )
    say(
      'a tag on a function is found with its name',
      deprecationsIn('/**\n * @deprecated gone\n */\nexport function oldOne() {}\n')[0]?.name === 'oldOne'
    )
    say(
      'a tag on an interface is found too',
      deprecationsIn('/**\n * @deprecated gone\n */\nexport interface OldShape { a: string }\n')[0]?.name ===
        'OldShape'
    )
    say('a module with no tag yields nothing', deprecationsIn('export const x = 1\n').length === 0)
    say(
      'a package with no src is an empty subject rather than a crash',
      judge(join(scratch, 'nothing-here'), { now: NOW }).tags === 0
    )

    // ---- The real package, which is the case that finds things ---------------------------------
    const real = join(ROOT, 'packages', 'sol')
    if (existsSync(join(real, 'src'))) {
      const realOut = judge(real)
      say(
        'real: every @deprecated in packages/sol carries a removal date',
        realOut.violations.length === 0,
        JSON.stringify(realOut.violations)
      )
      say('real: and the subject is not empty, so this says something', realOut.tags > 0, String(realOut.tags))
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  console.log(`check-deprecation-dates --self-test: ${cases} case(s), ${failures.length} failure(s)`)
  if (failures.length > 0) {
    for (const f of failures) console.error(`FAIL ${f}`)
    process.exit(1)
  }
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`, every
// guard in this repository guarded this way is a silent no-op, and finding 1 of
// `WAVE-2-2026-10-31-the-carry.md` is the measurement: 33 of them printed nothing and exited 0.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()
  else main(process.argv.slice(2))
}
