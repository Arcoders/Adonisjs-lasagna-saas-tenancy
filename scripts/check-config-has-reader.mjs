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
 *
 * IT MOVED TO 37 ON 2026-12-02, which is the equality working rather than an inconvenience.
 * `13-audit-worm.md`'s WRM-07 adds `acknowledgeUnscopedAuditAppends` to the top level, where it has
 * to live because `AcknowledgementFlag` is `Extract<keyof MultitenancyConfig, 'acknowledge${string}'>`
 * and reads the top-level keys, and this gate refused the run until the number moved in the same
 * diff. That is the whole value of holding it in both directions: a field added to sol's published
 * configuration cannot arrive without a reviewer seeing a second line about it, and the gate told
 * the truth about which of its two failure modes had happened rather than making the author guess.
 * The field's reader is `health/unpublished/worm_scope_seam_check.ts`, which is why it is not in the
 * ledger beside the three blocks that have none.
 */
export const SUBJECT_FLOOR = 37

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
  // CTR-08's derived boot validator, added 2026-11-10 with the module itself. It reads
  // `resilience.redis.rateLimit` in order to REFUSE a value outside `FAILURE_POLICIES`, and this
  // gate's whole doctrine is that validating a block is not reading it: without this row, a posture
  // block that lost its last real consumer would read as consumed by the one module that only ever
  // checks it, and the R4 shape this gate exists to find would be masked by a guard.
  'src/boot/assert_config_vocabularies.ts',
]

/**
 * The published config blocks reached by a VOCABULARY rather than by name, for which a bare string
 * literal anywhere counts as a read.
 *
 * ROOT 11 OF THE ROUND OF 2026-11-07. `runtime_role_verdict.ts` binds
 * `const policyFlag: AcknowledgedBy = 'acknowledgeNoBackofficeBackstop'` and the read is
 * `config[finding.flag]`, which no syntactic reader can tie to a block, so the rule has to exist.
 * What it must not do is excuse every OTHER block: counting every identifier-shaped string literal
 * in the package gave this gate a 787-name read universe, 766 of them from that one rule, and a lens
 * showed with a measured control that twenty of fifty plausible block names collide with an
 * unrelated bare string, so an unread block named `audit` passed while the identical block named
 * `retentionPolicy` was correctly reported.
 *
 * It is a LIST and not a pattern because `acknowledge*` as a prefix rule would license a whole
 * family nobody has written yet. Two rows today, and a third is a diff a reviewer reads.
 */
export const DYNAMICALLY_READ_BLOCKS = [
  'acknowledgeNoBackofficeBackstop',
  'acknowledgeServingRoleOwnsAuditChain',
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

  /** The textual forms that ARE a config object in this package, measured rather than imagined. */
  const isConfigExpression = (expr) => {
    if (expr === undefined) return false
    const text = expr.getText(sf)
    if (/^getConfig\(\)$/.test(text)) return true
    if (/^getStore\(\)\??\.current$/.test(text)) return true
    return /\.config\.get(<[^>]*>)?\(\s*['"]multitenancy['"]\s*\)$/.test(text)
  }

  /** Whether a type annotation names the whole config, as opposed to one of its blocks. */
  const namesWholeConfig = (type) =>
    type !== undefined && /\b(Resolved)?MultitenancyConfig\b/.test(type.getText(sf))

  // PASS ONE: which local names hold the config object. A parameter typed `MultitenancyConfig`, or a
  // binding initialised from one of the forms above, is a config root; a property access on anything
  // else is a property access on something else.
  const roots = new Set()
  const collectRoots = (node) => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (isConfigExpression(node.initializer) || namesWholeConfig(node.type)) {
        roots.add(node.name.text)
      }
    } else if (
      (ts.isParameter(node) || ts.isPropertyDeclaration(node) || ts.isPropertySignature(node)) &&
      node.name !== undefined &&
      ts.isIdentifier(node.name) &&
      namesWholeConfig(node.type)
    ) {
      roots.add(node.name.text)
    }
    ts.forEachChild(node, collectRoots)
  }
  ts.forEachChild(sf, collectRoots)

  const isConfigRoot = (expr) => {
    if (expr === undefined) return false
    if (isConfigExpression(expr)) return true
    if (ts.isIdentifier(expr)) return roots.has(expr.text)
    // `this.#config`, `this.config`: the declaration was typed, so the property name is the root.
    if (ts.isPropertyAccessExpression(expr) && expr.expression.kind === ts.SyntaxKind.ThisKeyword) {
      return roots.has(expr.name.text)
    }
    if (ts.isNonNullExpression(expr) || ts.isParenthesizedExpression(expr)) {
      return isConfigRoot(expr.expression)
    }
    return false
  }

  // PASS TWO: the reads themselves, each tied to a config object rather than to a bare name.
  const visit = (node) => {
    if (ts.isPropertyAccessExpression(node) && isConfigRoot(node.expression)) {
      names.add(node.name.text)
    } else if (
      ts.isElementAccessExpression(node) &&
      ts.isStringLiteral(node.argumentExpression) &&
      isConfigRoot(node.expression)
    ) {
      names.add(node.argumentExpression.text)
    } else if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) {
      // THE WHOLE LITERAL AND NEVER ITS FIRST DOTTED SEGMENT, which is the narrow half of finding 12
      // of the round of 2026-11-06. Some blocks are read through a VOCABULARY rather than by name:
      // `runtime_role_verdict.ts` binds `const policyFlag: AcknowledgedBy =
      // 'acknowledgeNoBackofficeBackstop'` and the read is `config[finding.flag]`, which no
      // syntactic reader can tie to a block. So an exact literal counts.
      //
      // What it does NOT do any more is split on dots and count the head of every string in the
      // package. That rule, plus counting the name of EVERY property access anywhere, is what made
      // this gate a name-collision oracle: a published block went unreported whenever its name
      // happened to appear as a property or a dotted prefix of some unrelated string. A plant proved
      // it, and the two blocks this sharpening then found, `acknowledgeNoBackofficeBackstop` and
      // `acknowledgeServingRoleOwnsAuditChain`, are read by exactly this vocabulary and by nothing
      // else, so both halves were measured on the same run.
      // AND ONLY FOR THE BLOCKS THAT ARE ACTUALLY READ THAT WAY, which is root 11 of the round of
      // 2026-11-07 and the rest of the same narrowing. Counting EVERY identifier-shaped string
      // literal in the package gave this gate a 787-name read universe of which 766 came from this
      // one rule, while exactly TWO blocks need it. A lens measured the cost with a control: an
      // unread block named `retentionPolicy` is correctly reported, and the identical block renamed
      // `audit` is not, because `'audit'` appears as a bare string somewhere unrelated. Twenty of
      // fifty plausible block names collide that way, among them `redis`, `database`, `schema`,
      // `session`, `timeout`, `limits`, `connection` and `migrations`.
      //
      // So the vocabulary is DECLARED rather than inferred. A block reached as `config[flag]` is a
      // real shape and no syntactic reader can tie it to a name, which is why the rule exists; a
      // declared list is what keeps it from excusing every other block too, and adding to that list
      // is a diff a reviewer reads.
      if (DYNAMICALLY_READ_BLOCKS.includes(node.text)) names.add(node.text)
    } else if (ts.isVariableDeclaration(node) && ts.isObjectBindingPattern(node.name)) {
      // `const { doctor } = getConfig()` is a read with no dot in it, and `{ redis: conn }` reads
      // `redis` rather than `conn`, which is why the PROPERTY name is what counts.
      if (isConfigRoot(node.initializer) || namesWholeConfig(node.type)) {
        for (const element of node.name.elements) {
          const key = element.propertyName ?? element.name
          if (ts.isIdentifier(key)) names.add(key.text)
        }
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
    [
      'function f(config: MultitenancyConfig) { return config.isolation }',
      'isolation',
      true,
      'a property access on a config-typed parameter is a read',
    ],
    ['const a = getConfig().scope.horizon', 'scope', true, 'and so is one through getConfig()'],
    [
      'const a = getStore().current?.isolation',
      'isolation',
      true,
      'and so is one through the store',
    ],
    [
      "const c = ctx.app.config.get<MultitenancyConfig>('multitenancy'); const a = c.queue",
      'queue',
      true,
      'and one through a binding the provider made',
    ],
    ['const { doctor } = getConfig()', 'doctor', true, 'a destructuring binding is a read'],
    [
      'const { redis: conn } = getConfig()',
      'redis',
      true,
      'and a renamed one reads the PROPERTY and not the local',
    ],
    [
      "function f(config: MultitenancyConfig) { return config['queue'] }",
      'queue',
      true,
      'and an element access with a literal',
    ],
    [
      "const flag: AcknowledgedBy = 'acknowledgeNoBackofficeBackstop'",
      'acknowledgeNoBackofficeBackstop',
      true,
      'a whole string literal is a read, for the blocks reached as config[flag]',
    ],
    // ROOT 11 OF THE ROUND OF 2026-11-07: the whole-string rule applies ONLY to the declared
    // vocabulary. Counting every identifier-shaped literal gave this gate a 787-name read universe,
    // 766 of them from that rule, and twenty of fifty plausible block names collide with a bare
    // string somewhere unrelated.
    [
      "const kind = 'audit'",
      'audit',
      false,
      'a bare string that is NOT a declared dynamic block is no longer a read',
    ],
    [
      "const kind = 'retentionPolicy'",
      'retentionPolicy',
      false,
      'and the lens control: the block it measured against behaves the same way',
    ],
    ['interface X { compliance?: Y }', 'compliance', false, 'a declaration is not a read'],
    ['const a = { impersonation: 1 }', 'impersonation', false, 'and neither is writing a default'],
    // FINDING 12 OF THE ROUND OF 2026-11-06, both halves. The reader counted the name of EVERY
    // property access and the first dotted segment of EVERY string, so a published block went
    // unreported whenever its name collided with something unrelated. Both of these were `true`.
    [
      'const a = opts.label; const b = pool.label',
      'label',
      false,
      'a property access on something that is NOT the config is not a read',
    ],
    [
      "fail('plugins.limits.max')",
      'plugins',
      false,
      'and the first segment of an arbitrary dotted string is not one either',
    ],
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
