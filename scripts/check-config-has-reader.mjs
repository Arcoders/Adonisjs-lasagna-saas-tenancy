/**
 * Checks that every top-level block of the published `MultitenancyConfig` is READ somewhere in
 * this package, or is declared as a block that is not.
 *
 * WHY THIS EXISTS, MEASURED. The round of 2026-11-05 found three published config surfaces whose
 * implementation had departed to a satellite while the configuration stayed, and the three fail in
 * three different ways, which is why one gate is worth more than three repairs:
 *
 *   - `compliance.anonymize` was a seam for GDPR Article 17 erasure, published with its own type
 *     and a worked example. The command it backed departs to `@adonisjs-lasagna/compliance`. A host
 *     could wire the function that redacts a data subject's rows, typecheck it, boot clean, and
 *     have sol never call it. Nothing failed, which on that subject is the worst available outcome.
 *   - `impersonation` kept its whole block and, worse, kept its VALIDATION. Three boot refusals
 *     were reachable from a block whose service departs to `@adonisjs-lasagna/impersonation`, so a
 *     host carrying its old config could be refused the boot over a secret length or a duration
 *     ordering, for a feature sol no longer has. With a valid secret it booted and nothing read it.
 *   - `plans` was the same shape and `044cf63` had already removed it, which is how the class was
 *     noticed at all: one instance was repaired and nothing looked for the others.
 *
 * Each is this repository's R4 and R6 read off the published surface: a control resolved,
 * validated, documented and read by nobody, and an absence a host cannot distinguish from an
 * answer. `01-diagnosis.md` measures 75 of the old core's 124 defects as those two shapes, and a
 * config block is where a host meets them first, because it is the one surface a host WRITES.
 *
 * HOW IT READS, and both halves are the TypeScript AST rather than text. The subject is the
 * top-level property signatures of `MultitenancyConfig`. The readers are every property-access name
 * and the first segment of every dotted string literal, gathered from the package's sources with
 * two directories excluded: `src/types/`, because a field declaring itself is not a reader, and
 * `src/boot/config_defaults.ts`, because resolving a default is a WRITE and counting it would make
 * every field its own reader. A field in neither set is reported.
 *
 * WHAT IT DOES NOT REACH, said rather than implied. Its subject is the TOP LEVEL only. A dead field
 * NESTED inside a live block is invisible to it: `resilience.redis.quota`, `.cache` and `.metrics`
 * were exactly that, three failure policies of departed consumers inside a `resilience` block whose
 * siblings are read, and this gate would have passed over all three. Going a level deeper means
 * resolving the type of every block, and a reader that resolves types across nineteen entries is a
 * different instrument from this one; `SUBJECT_FLOOR` at least refuses a run whose subject
 * collapsed. The three were found by hand and are named here so the limit is a known one.
 *
 * Run:    node scripts/check-config-has-reader.mjs
 * Test:   node scripts/check-config-has-reader.mjs --self-test
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import process from 'node:process'

const require = createRequire(import.meta.url)
const ts = require('typescript')

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const PACKAGE_DEFAULT = join(ROOT, 'packages', 'sol')

/** The interface whose top-level blocks are the subject. */
export const SUBJECT_INTERFACE = 'MultitenancyConfig'
/** Where it is declared, relative to the package. */
export const SUBJECT_FILE = 'src/types/config.ts'
/** Where a block with no reader is declared, in the shape every other ledger here has. */
export const LEDGER = 'packages/sol/config-readers.ledger.json'

/**
 * How many top-level blocks the subject must yield, held in BOTH directions.
 *
 * Equality and not a minimum, for the reason `DEPARTED_FLOOR` carries: a reader that stopped
 * matching would leave this gate green over nothing, and a subject that can quietly become empty is
 * the shape `check-evidence-corpus.mjs` rule 9 exists for. It read 36 when this gate landed, which
 * is after `impersonation` and `compliance` were removed and before anything else moves.
 */
export const SUBJECT_FLOOR = 36

/**
 * Sources that are not readers.
 *
 * A declaration is not a read, and a default is a WRITE: counting either would make every field its
 * own reader. The three config-bounds modules are excluded for a sharper reason, measured on the
 * first run of this gate: VALIDATING a block is not implementing it. With them counted, the gate
 * found `compliance` on the pre-repair tree and missed `impersonation`, whose block was read at
 * `assert_config_bounds.ts` by the very cross-field refusal that made it harmful. A block whose
 * only reader checks whether its values are well formed is the exact shape finding 13 reports: the
 * host is told its configuration is wrong, or told nothing, by a package that will never act on it.
 */
export const NOT_READERS = [
  'src/types/',
  'src/boot/config_defaults.ts',
  'src/boot/assert_config_bounds.ts',
  'src/boot/numeric_config_fields.ts',
  'src/boot/secret_config_fields.ts',
]

const norm = (p) => String(p).split(sep).join('/')

/** Every `.ts` under a directory, recursively and sorted. */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const entry of readdirSync(dir).sort()) {
    const abs = join(dir, entry)
    if (statSync(abs).isDirectory()) walk(abs, out)
    else if (entry.endsWith('.ts')) out.push(abs)
  }
  return out
}

/** The top-level property names of the subject interface, from the AST. */
export function subjectBlocksOf(source) {
  const sf = ts.createSourceFile('config.ts', source, ts.ScriptTarget.ESNext, true)
  const found = []
  ts.forEachChild(sf, (node) => {
    if (!ts.isInterfaceDeclaration(node) || node.name.text !== SUBJECT_INTERFACE) return
    for (const member of node.members) {
      if (ts.isPropertySignature(member) && member.name) found.push(member.name.getText(sf))
    }
  })
  return found
}

/**
 * Every name this source could be READING off a config object.
 *
 * Two shapes, because a host's config is reached both ways in this package: `config.isolation` and
 * `getConfig().scope` are property accesses, and `assertConfigBounds` navigates dotted PATHS given
 * as strings, so `'plugins.limits.maxSchedules'` makes `plugins` read. A destructuring binding is
 * also counted, since `const { doctor } = getConfig()` is a read with no dot in it.
 */
export function readNamesOf(source, fileName = 'x.ts') {
  const sf = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true)
  const names = new Set()
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node)) names.add(node.name.text)
    else if (ts.isElementAccessExpression(node) && ts.isStringLiteral(node.argumentExpression)) {
      names.add(node.argumentExpression.text)
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      const head = node.text.split('.')[0]
      if (/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(head)) names.add(head)
    } else if (ts.isObjectBindingPattern(node)) {
      for (const element of node.elements) {
        const key = element.propertyName ?? element.name
        if (ts.isIdentifier(key)) names.add(key.text)
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(sf, visit)
  return names
}

function readLedger(packageDir) {
  const abs = join(ROOT, LEDGER)
  if (!existsSync(abs)) return { rows: {} }
  void packageDir
  return JSON.parse(readFileSync(abs, 'utf8'))
}

export function judge({ subject, readers, ledger, floor = SUBJECT_FLOOR }) {
  const violations = []
  if (subject.length !== floor) {
    violations.push(
      `the subject is ${subject.length} top-level block(s) of ${SUBJECT_INTERFACE} and the floor ` +
        `says ${floor}. Either a block was added or removed, which is part of the diff that does ` +
        `it, or the reader stopped matching and this gate is about to pass over everything`
    )
  }
  const declared = ledger.rows ?? {}
  for (const block of subject) {
    const read = readers.has(block)
    const row = declared[block]
    if (!read && row === undefined) {
      violations.push(
        `${SUBJECT_INTERFACE}.${block} is published and nothing in this package reads it. A host ` +
          `can set it, typecheck clean and boot clean, and get nothing: that is the R4 and R6 shape ` +
          `this design exists to remove, and on a block like compliance it is silent. Delete it, ` +
          `so a host that keeps the key gets a compile error naming it, or declare it in ${LEDGER} ` +
          `with a reason and the condition that removes the row`
      )
    }
    if (read && row !== undefined) {
      violations.push(
        `${SUBJECT_INTERFACE}.${block} is declared in ${LEDGER} as having no reader, and it has ` +
          `one. A ledger that outlives its reason is a list, so the row goes in the commit that ` +
          `gave the block a reader`
      )
    }
    if (row !== undefined && (row.why === undefined || row.removedWhen === undefined)) {
      violations.push(
        `${LEDGER} row for ${block} needs both \`why\` and \`removedWhen\`. The two legitimate ` +
          `cases here are a block a later wave reads and a block that is debt, and a ledger that ` +
          `cannot tell them apart is a list`
      )
    }
  }
  for (const block of Object.keys(declared)) {
    if (!subject.includes(block)) {
      violations.push(
        `${LEDGER} declares ${block}, which ${SUBJECT_INTERFACE} does not publish. A row for a ` +
          `block that no longer exists is a row nothing can ever clear`
      )
    }
  }
  return { violations, counts: { subject: subject.length, declared: Object.keys(declared).length } }
}

function readPackage(packageDir) {
  const subjectAbs = join(packageDir, SUBJECT_FILE)
  if (!existsSync(subjectAbs)) return undefined
  const subject = subjectBlocksOf(readFileSync(subjectAbs, 'utf8'))
  const readers = new Set()
  let readerFiles = 0
  for (const abs of walk(join(packageDir, 'src'))) {
    const rel = norm(relative(packageDir, abs))
    if (NOT_READERS.some((skip) => rel.startsWith(`${skip}`) || rel === skip)) continue
    readerFiles++
    for (const name of readNamesOf(readFileSync(abs, 'utf8'), rel)) readers.add(name)
  }
  return { subject, readers, readerFiles, ledger: readLedger(packageDir) }
}

async function main(argv) {
  if (argv.includes('--self-test')) return selfTest()
  const pkg = readPackage(PACKAGE_DEFAULT)
  if (pkg === undefined) {
    console.error(
      `check-config-has-reader: ${norm(join(PACKAGE_DEFAULT, SUBJECT_FILE))} is absent, so this ` +
        `run reports nothing about the published configuration`
    )
    process.exit(1)
  }
  const { violations, counts } = judge(pkg)
  console.log(
    `packages/sol: ${counts.subject} top-level config block(s), ${pkg.readerFiles} reader file(s) ` +
      `walked, ${counts.declared} declared with no reader`
  )
  if (violations.length > 0) {
    for (const line of violations) console.error(`VIOLATION  ${line}`)
    console.error(`check-config-has-reader: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log('check-config-has-reader: every published config block is read, or says why not')
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (what, ok, detail = '') => {
    cases++
    if (!ok) failures++
    console.log(`${ok ? 'ok  ' : 'FAIL'} ${what}${detail ? ` :: ${detail}` : ''}`)
  }

  // ---- The subject reader -----------------------------------------------------------------------
  const iface = `export interface MultitenancyConfig {
  /** doc */
  isolation?: IsolationConfig
  compliance?: { anonymize?: TenantAnonymizer }
  baseDomain: string
}
export interface Other { nope?: string }`
  say(
    'subject: the top-level blocks come from the right interface',
    JSON.stringify(subjectBlocksOf(iface)) === '["isolation","compliance","baseDomain"]',
    JSON.stringify(subjectBlocksOf(iface))
  )
  say(
    'subject: a sibling interface is not the subject',
    !subjectBlocksOf(iface).includes('nope')
  )
  say('subject: an absent interface yields nothing', subjectBlocksOf('const x = 1').length === 0)

  // ---- The reader reader ------------------------------------------------------------------------
  for (const [source, name, want, why] of [
    ['const a = config.isolation', 'isolation', true, 'a property access is a read'],
    ['const a = getConfig().scope.horizon', 'scope', true, 'and so is one through a call'],
    ["fail('plugins.limits.max')", 'plugins', true, 'a dotted path string reads its first segment'],
    ['const { doctor } = getConfig()', 'doctor', true, 'a destructuring binding is a read'],
    ["const a = config['queue']", 'queue', true, 'and an element access with a literal'],
    ['interface X { compliance?: Y }', 'compliance', false, 'a declaration is not a read'],
    ['const a = { impersonation: 1 }', 'impersonation', false, 'and neither is writing a default'],
  ]) {
    say(`readers: ${why}`, readNamesOf(source).has(name) === want, source)
  }

  // ---- The judge --------------------------------------------------------------------------------
  const base = { subject: ['a', 'b'], readers: new Set(['a', 'b']), ledger: { rows: {} }, floor: 2 }
  say('judge: every block read is clean', judge(base).violations.length === 0)
  say(
    'judge: a block nothing reads is red',
    judge({ ...base, readers: new Set(['a']) }).violations.some((v) => v.includes('nothing in this package reads it'))
  )
  say(
    'judge: and a declared row clears it',
    judge({
      ...base,
      readers: new Set(['a']),
      ledger: { rows: { b: { why: 'wave 9 reads it', removedWhen: 'wave 9 lands' } } },
    }).violations.length === 0
  )
  say(
    'judge: a row whose block HAS a reader is red, so the ledger only shrinks',
    judge({ ...base, ledger: { rows: { a: { why: 'x', removedWhen: 'y' } } } }).violations.some((v) =>
      v.includes('and it has')
    )
  )
  say(
    'judge: a row missing removedWhen is red',
    judge({
      ...base,
      readers: new Set(['a']),
      ledger: { rows: { b: { why: 'only half a row' } } },
    }).violations.some((v) => v.includes('removedWhen'))
  )
  say(
    'judge: a row for a block the interface does not publish is red',
    judge({ ...base, ledger: { rows: { gone: { why: 'x', removedWhen: 'y' } } } }).violations.some(
      (v) => v.includes('does not publish')
    )
  )
  say(
    'judge: a subject that shrank is red even though every block left is read',
    judge({ subject: ['a'], readers: new Set(['a']), ledger: { rows: {} }, floor: 2 }).violations.some(
      (v) => v.includes('the floor')
    )
  )

  // ---- The real package, judged last and for real ----------------------------------------------
  const real = readPackage(PACKAGE_DEFAULT)
  say('real: the package is readable', real !== undefined)
  if (real !== undefined) {
    const out = judge(real)
    say(
      'real: every published config block is read, or declared',
      out.violations.length === 0,
      JSON.stringify(out.violations)
    )
    say(
      'real: and the subject is at its floor, so the reader still matches',
      real.subject.length === SUBJECT_FLOOR,
      `${real.subject.length}`
    )
    say(
      'real: the reader walked a non-trivial number of files',
      real.readerFiles > 100,
      `${real.readerFiles}`
    )
  }

  console.log(`check-config-has-reader --self-test: ${cases} case(s), ${failures} failure(s)`)
  if (failures > 0) process.exitCode = 1
}

if (import.meta.main === undefined) {
  console.error(
    `check-config-has-reader: Node ${process.versions.node} does not have import.meta.main, so ` +
      `this guard would exit 0 having examined nothing. Use >=24.2.0.`
  )
  process.exit(2)
}
if (import.meta.main) await main(process.argv.slice(2))
