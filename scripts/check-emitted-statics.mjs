#!/usr/bin/env node
/**
 * ISO-02's emit scan: the `declare` on every narrowed static is there, and nothing is emitted for it.
 *
 * WHY A SCAN AND NOT THE COMPILER, which is the whole reason this file exists and is stated in the
 * invariant's own Mutant field. Drop `declare` from the twenty-two lines and leave everything else as
 * it was: `tsc` exits 0 with the SAME diagnostics at the same places, so the compiler cannot tell the
 * mutant from the original. What changes is the EMIT. Under the compiler flags `00-foundation.md`
 * section 5 lists, which leave `useDefineForClassFields` at its default, a class field is emitted as a
 * defined property, so `static query: never` emits `static query;` and assigns `undefined` to the
 * subclass's own static at class-definition time, shadowing the inherited function. At runtime
 * `typeof Model.query` is then `'undefined'`, a direct call throws, and the SANCTIONED route throws
 * too, because `forTenant` reaches `query` through the class. The step 0c probe of 2026-09-15
 * observed every clause of that paragraph.
 *
 * SO THERE ARE TWO RULES AND THEY READ TWO TREES. Rule 1 reads the SOURCE and is red on a
 * `static <name>: never` line for a narrowed name that does not begin with `declare`, which catches
 * the mutant at the moment it is written. Rule 2 reads the COMPILED output and is red on an own
 * static of a narrowed name, which catches it even if some future TypeScript emits the property for a
 * spelling rule 1 would accept. Neither is redundant: the first runs with no build and is the one a
 * person meets, the second is the only one whose subject is the artefact a host installs.
 *
 * RULE 3 IS THE OTHER DIRECTION AND IT IS THE ONE THAT KEEPS THE LIST HONEST. The narrowed names live
 * in `src/models/unpublished/narrowed_statics.ts` as data, and the `declare static` lines live on two
 * authoring forms as source text. Rule 3 holds them against each other in BOTH directions, per form:
 * a name in the array with no line is red, and a line with no name in the array is red. Without it the
 * array would be a comment, and adding a name to it while forgetting one of the two classes would
 * leave the mixin form, which `03-abi.md` calls the default authoring shape, with an open static and
 * a green gate.
 *
 * RULE 4 IS THE DECLARATION STATICS, and it reaches exactly one name rather than three. ISO-02's
 * Mechanism asks this scan to be red on `^\s*static (plane|scope)\s*;` as well, and that rule already
 * exists, in `check-model-declarations.mjs`, where ISO-01 owns it and a 32-case self-test watches it.
 * Writing it again here would be the second spelling of one fact that `00-foundation.md`'s discipline
 * rule 3 forbids, so this file takes the name NEITHER scan covered: `tenantColumn`, which ISO-02's
 * own `forTenant` reads and whose shadow spelling builds a filter with no column, which is the whole
 * shared relation handed to one tenant.
 *
 * WHAT IT DOES NOT DO. It reads sol's own output and sol's own sources. A host's model that drops
 * `declare` from a narrowed line is reached by nothing here, which is honest rather than repairable:
 * ISO-02's altitude is a type on a class a host extends, and a host that re-declares an inherited
 * static has written the one spelling no library can refuse. What a host gets instead is the runtime
 * failure, loudly, at its first query.
 *
 * Run:   node scripts/check-emitted-statics.mjs [--package <dir>]
 * Test:  node scripts/check-emitted-statics.mjs --self-test
 */
import { readFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'
import process from 'node:process'

const NODE_FLOOR = [24, 2, 0]
function refuseOldNode() {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major > NODE_FLOOR[0] || (major === NODE_FLOOR[0] && minor >= NODE_FLOOR[1])) return
  console.error(
    `check-emitted-statics: refusing to run on Node ${process.versions.node}. ` +
      `This guard tests \`import.meta.main\`, which begins to exist in 24.2.0, so on an older ` +
      `runtime it would exit 0 having examined nothing. Use the version in .nvmrc.`
  )
  process.exit(2)
}

const PACKAGE_DEFAULT = 'packages/sol'

/** Where the array of narrowed names lives, relative to the package. */
const LIST_SOURCE = 'src/models/unpublished/narrowed_statics.ts'

/**
 * The two authoring forms that carry the lines, and the class name inside each file whose body is the
 * subject.
 *
 * They are named rather than discovered, and that is the one place this scan is a list. The
 * alternative was to discover "every class declaring `scope = 'per-tenant'`", which is what
 * `check-model-declarations.mjs` derives its shim table by, and it would make this gate silently
 * cover nothing the day a form was renamed: a discovery rule that finds zero subjects is green. A
 * named pair is red when the file or the class moves, which is the direction that matters for a list
 * of two.
 */
const FORMS = [
  { file: 'src/models/tenant_backoffice_model.ts', className: 'TenantBackofficeModel' },
  { file: 'src/models/planes.ts', className: 'WithPerTenantBackofficePlane' },
]

/** The compiled tree rule 2 reads, which is the one ISO-02's guard field names. */
const EMIT_ROOT = 'build/src/models'

/** The declaration static this scan owns; `plane` and `scope` are ISO-01's scan's. */
const DECLARATION_STATIC = 'tenantColumn'

// @sol-invariant ISO-02 scan
/** Rule 1's subject: a narrowed line that does not begin with `declare`. */
const UNDECLARED_LINE = /^\s*static\s+([A-Za-z_$][\w$]*)\s*:\s*never\s*$/
/** Rule 1's null shape, the spelling that is correct. */
const DECLARED_LINE = /^\s*declare\s+static\s+([A-Za-z_$][\w$]*)\s*:\s*never\s*$/
// @sol-invariant-end ISO-02

/** Rule 2's and rule 4's subject: a static emitted with no value. */
const emittedShadow = (names) =>
  new RegExp(`^\\s*static\\s+(${names.map((n) => n.replace(/\$/g, '\\$')).join('|')})\\s*;`)

function jsFiles(dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...jsFiles(path))
    else if (entry.name.endsWith('.js')) out.push(path)
  }
  return out.sort()
}

/**
 * The narrowed names, read out of the array literal in the source rather than imported.
 *
 * It is read as TEXT on purpose. Importing the module would need the package built, and rule 1 is
 * the rule a person runs before a build; it would also make this gate silent whenever the build is
 * stale, which is the state a repository spends most of its time in.
 */
export function readNarrowedNames(source) {
  const match = /export const NARROWED_MODEL_STATICS = \[([\s\S]*?)\] as const/.exec(source)
  if (!match) return undefined
  return [...match[1].matchAll(/'([A-Za-z_$][\w$]*)'/g)].map((m) => m[1])
}

/**
 * The narrowed lines a class body carries, with whether each one has `declare`.
 *
 * The body is taken from the class's opening brace to the matching one by counting braces, so a line
 * in a sibling class in the same file is not read as this class's. `planes.ts` carries four mixins and
 * only one of them is a subject.
 */
export function readNarrowedLines(source, className) {
  // The name is matched to a WORD BOUNDARY, because a prefix match is how the self-test's renamed
  // subject slipped through on the first run: `indexOf('class TenantBackofficeModel')` finds
  // `class TenantBackofficeModelV2`, so a renamed form would have been judged as though it were
  // still there, which is the one thing a named subject list exists to refuse.
  const start = new RegExp(`class ${className}\\b`).exec(source)?.index ?? -1
  if (start === -1) return undefined
  const open = source.indexOf('{', start)
  if (open === -1) return undefined
  let depth = 0
  let end = -1
  for (let i = open; i < source.length; i += 1) {
    if (source[i] === '{') depth += 1
    else if (source[i] === '}') {
      depth -= 1
      if (depth === 0) {
        end = i
        break
      }
    }
  }
  if (end === -1) return undefined
  const lines = []
  for (const line of source.slice(open, end).split(/\r?\n/)) {
    const declared = DECLARED_LINE.exec(line)
    if (declared) {
      lines.push({ name: declared[1], declared: true })
      continue
    }
    const bare = UNDECLARED_LINE.exec(line)
    if (bare) lines.push({ name: bare[1], declared: false })
  }
  return lines
}

export function judge(pkg) {
  const problems = []
  const notRun = []
  const listPath = join(pkg, LIST_SOURCE)
  if (!existsSync(listPath)) {
    return {
      problems: [`${LIST_SOURCE} is missing, so there is no list of narrowed statics to hold`],
      notRun,
    }
  }
  const names = readNarrowedNames(readFileSync(listPath, 'utf8'))
  if (names === undefined || names.length === 0) {
    return {
      problems: [`${LIST_SOURCE} carries no NARROWED_MODEL_STATICS array this scan can read`],
      notRun,
    }
  }

  for (const form of FORMS) {
    const path = join(pkg, form.file)
    if (!existsSync(path)) {
      problems.push(`${form.file} is missing, and ISO-02's narrowed statics live on it`)
      continue
    }
    const lines = readNarrowedLines(readFileSync(path, 'utf8'), form.className)
    if (lines === undefined) {
      problems.push(`${form.file} carries no class ${form.className}, whose body this scan judges`)
      continue
    }

    // Rule 1: the `declare` is the mechanism, so a bare line is the emit mutant in source form.
    for (const line of lines) {
      if (line.declared) continue
      problems.push(
        `${form.file}: \`static ${line.name}: never\` has no \`declare\`, so ` +
          `\`static ${line.name};\` is emitted and the inherited method is shadowed with undefined. ` +
          `tsc cannot see this; write \`declare static ${line.name}: never\`.`
      )
    }

    // Rule 3, both directions, so the array is load-bearing rather than decorative.
    const written = new Set(lines.map((l) => l.name))
    for (const name of names) {
      if (!written.has(name)) {
        problems.push(
          `${form.file}: ${name} is in NARROWED_MODEL_STATICS and class ${form.className} ` +
            `does not narrow it, so it is callable on every model of this authoring form`
        )
      }
    }
    for (const name of written) {
      if (!names.includes(name)) {
        problems.push(
          `${form.file}: class ${form.className} narrows ${name}, which is not in ` +
            `NARROWED_MODEL_STATICS, so the list and the lines disagree`
        )
      }
    }
  }

  // Rules 2 and 4 read the build, which may not be there. A missing build prints NOT RUN rather than
  // passing silently: a rule whose subject is absent has verified nothing, and saying so is the
  // difference between this gate and the eleven evidence scripts wave 1 had to repair.
  const emitRoot = join(pkg, EMIT_ROOT)
  const compiled = jsFiles(emitRoot)
  if (compiled.length === 0) {
    notRun.push(
      `${EMIT_ROOT} has no compiled output, so the emit rules examined nothing. ` +
        `Run \`npm run build:all\` or \`npm run gate -- sol\` first.`
    )
  } else {
    const shadow = emittedShadow([...names, DECLARATION_STATIC])
    for (const path of compiled) {
      const rel = relative(pkg, path).replace(/\\/g, '/')
      const source = readFileSync(path, 'utf8')
      source.split(/\r?\n/).forEach((line, index) => {
        const hit = shadow.exec(line)
        if (!hit) return
        problems.push(
          `${rel}:${index + 1}: \`static ${hit[1]};\` is emitted, so the own static reads ` +
            `undefined at runtime while its type says otherwise. A \`declare\` is missing.`
        )
      })
    }
  }

  return { problems, notRun }
}

/* c8 ignore start */
function selfTest() {
  let cases = 0
  const scratch = mkdtempSync(join(tmpdir(), 'sol-emitted-statics-'))
  const fail = (what, detail) => {
    console.error(`FAIL ${what}: ${detail}`)
    rmSync(scratch, { recursive: true, force: true })
    process.exit(1)
  }
  const expect = (what, condition, detail) => {
    cases += 1
    if (!condition) fail(what, detail)
  }

  const NAMES = ['all', 'create', 'query', 'transaction']
  const listSource = (names = NAMES) =>
    `export const NARROWED_MODEL_STATICS = [\n${names.map((n) => `  '${n}',`).join('\n')}\n] as const\n`
  const classBody = (names, { declare = true, extra = '' } = {}) =>
    names.map((n) => `  ${declare ? 'declare ' : ''}static ${n}: never`).join('\n') + extra

  let planted = 0
  const plant = (options = {}) => {
    planted += 1
    const pkg = join(scratch, `pkg-${planted}`)
    mkdirSync(join(pkg, 'src/models/unpublished'), { recursive: true })
    writeFileSync(join(pkg, LIST_SOURCE), options.list ?? listSource(), 'utf8')
    writeFileSync(
      join(pkg, 'src/models/tenant_backoffice_model.ts'),
      options.baseClass ??
        `export class TenantBackofficeModel extends BaseModel {\n${classBody(NAMES)}\n}\n`,
      'utf8'
    )
    writeFileSync(
      join(pkg, 'src/models/planes.ts'),
      options.mixin ??
        `export function PerTenantBackofficePlane(Base) {\n  class WithPerTenantBackofficePlane extends Base {\n${classBody(NAMES)}\n  }\n  return WithPerTenantBackofficePlane\n}\n`,
      'utf8'
    )
    if (options.emitted !== undefined) {
      mkdirSync(join(pkg, EMIT_ROOT), { recursive: true })
      writeFileSync(join(pkg, EMIT_ROOT, 'tenant_backoffice_model.js'), options.emitted, 'utf8')
    }
    return pkg
  }

  const clean = plant({ emitted: 'class TenantBackofficeModel extends BaseModel {\n}\n' })
  const base = judge(clean)
  expect('the null run is green', base.problems.length === 0, base.problems.join('; '))
  expect('the null run runs the emit rules', base.notRun.length === 0, base.notRun.join('; '))

  // THE MUTANT THE COMPILER CANNOT SEE, which is this gate's whole reason for existing.
  const dropped = judge(
    plant({
      baseClass: `export class TenantBackofficeModel extends BaseModel {\n${classBody(NAMES, { declare: false })}\n}\n`,
      emitted: 'class TenantBackofficeModel extends BaseModel {\n}\n',
    })
  )
  expect(
    'a line with no declare is red',
    dropped.problems.some((p) => /has no `declare`/.test(p)),
    dropped.problems.join('; ')
  )
  expect(
    'and it is red once per line',
    dropped.problems.filter((p) => /has no `declare`/.test(p)).length === NAMES.length,
    dropped.problems.join('; ')
  )

  // One line out of four, which is the realistic shape of the mistake.
  const oneDropped = judge(
    plant({
      baseClass: `export class TenantBackofficeModel extends BaseModel {\n  declare static all: never\n  static create: never\n  declare static query: never\n  declare static transaction: never\n}\n`,
      emitted: 'class TenantBackofficeModel extends BaseModel {\n}\n',
    })
  )
  expect(
    'one dropped declare out of four is red',
    oneDropped.problems.length === 1 && /static create: never` has no `declare`/.test(oneDropped.problems[0]),
    oneDropped.problems.join('; ')
  )

  // THE SAME MUTANT ON THE MIXIN, which is the form `03-abi.md` calls the default.
  const mixinDropped = judge(
    plant({
      mixin: `export function PerTenantBackofficePlane(Base) {\n  class WithPerTenantBackofficePlane extends Base {\n${classBody(NAMES, { declare: false })}\n  }\n  return WithPerTenantBackofficePlane\n}\n`,
      emitted: 'class X {\n}\n',
    })
  )
  expect(
    'the mixin form is a subject too',
    mixinDropped.problems.some((p) => p.startsWith('src/models/planes.ts')),
    mixinDropped.problems.join('; ')
  )

  // Rule 3, the direction that leaves a static open.
  const missingLine = judge(
    plant({
      list: listSource([...NAMES, 'truncate']),
      emitted: 'class X {\n}\n',
    })
  )
  expect(
    'a name with no line is red on both forms',
    missingLine.problems.filter((p) => /truncate is in NARROWED_MODEL_STATICS/.test(p)).length === 2,
    missingLine.problems.join('; ')
  )

  // Rule 3, the direction that leaves a dead line.
  const extraLine = judge(
    plant({
      baseClass: `export class TenantBackofficeModel extends BaseModel {\n${classBody(NAMES)}\n  declare static findBy: never\n}\n`,
      emitted: 'class X {\n}\n',
    })
  )
  expect(
    'a line with no name is red',
    extraLine.problems.some((p) => /narrows findBy, which is not in/.test(p)),
    extraLine.problems.join('; ')
  )

  // Rule 2: the emitted own static, which is the same mutant one tree over.
  const emittedShadowed = judge(
    plant({ emitted: 'class TenantBackofficeModel extends BaseModel {\n    static query;\n}\n' })
  )
  expect(
    'an emitted narrowed static is red',
    emittedShadowed.problems.some((p) => /`static query;` is emitted/.test(p)),
    emittedShadowed.problems.join('; ')
  )

  // Rule 4: the declaration static NEITHER scan covered before this file.
  const emittedColumn = judge(
    plant({ emitted: 'class Invoice extends TenantBackofficeModel {\n    static tenantColumn;\n}\n' })
  )
  expect(
    'an emitted tenantColumn is red',
    emittedColumn.problems.some((p) => /`static tenantColumn;` is emitted/.test(p)),
    emittedColumn.problems.join('; ')
  )

  // And `plane` is NOT this scan's subject, which is the discipline-rule-3 boundary made testable: if
  // somebody adds it here, this case goes red and points at `check-model-declarations.mjs`.
  const emittedPlane = judge(
    plant({ emitted: 'class Invoice extends TenantBackofficeModel {\n    static plane;\n}\n' })
  )
  expect(
    'an emitted plane is ISO-01 scan territory and not this one',
    emittedPlane.problems.length === 0,
    emittedPlane.problems.join('; ')
  )

  // A missing build prints NOT RUN and does not pass silently.
  const noBuild = judge(plant({}))
  expect('a missing build is NOT RUN', noBuild.notRun.length === 1, JSON.stringify(noBuild.notRun))
  expect('and it is not a problem', noBuild.problems.length === 0, noBuild.problems.join('; '))

  // The list itself, which is the input everything else rests on.
  const noList = judge(plant({ list: 'export const SOMETHING_ELSE = [] as const\n' }))
  expect(
    'an unreadable list is red',
    noList.problems.some((p) => /carries no NARROWED_MODEL_STATICS array/.test(p)),
    noList.problems.join('; ')
  )
  const emptyList = judge(plant({ list: 'export const NARROWED_MODEL_STATICS = [\n] as const\n' }))
  expect(
    'an empty list is red rather than vacuously green',
    emptyList.problems.length > 0,
    'an empty list passed'
  )

  // A renamed form, which is the case a discovery rule would have been silent about.
  const renamedClass = judge(
    plant({
      baseClass: `export class TenantBackofficeModelV2 extends BaseModel {\n${classBody(NAMES)}\n}\n`,
      emitted: 'class X {\n}\n',
    })
  )
  expect(
    'a renamed subject class is red',
    renamedClass.problems.some((p) => /carries no class TenantBackofficeModel\b/.test(p)),
    renamedClass.problems.join('; ')
  )

  // A sibling class in the same file is not read as the subject's body, which is what `planes.ts`
  // needs: it carries four mixins and one of them is a subject.
  const siblingPkg = plant({
    mixin: `export function TenantPlane(Base) {\n  class WithTenantPlane extends Base {\n    static query: never\n  }\n  return WithTenantPlane\n}\nexport function PerTenantBackofficePlane(Base) {\n  class WithPerTenantBackofficePlane extends Base {\n${classBody(NAMES)}\n  }\n  return WithPerTenantBackofficePlane\n}\n`,
    emitted: 'class X {\n}\n',
  })
  const sibling = judge(siblingPkg)
  expect(
    'a sibling class in the same file is not the subject',
    sibling.problems.length === 0,
    sibling.problems.join('; ')
  )

  // A missing form file, which is the case that would otherwise reduce the gate to one form.
  rmSync(join(siblingPkg, 'src/models/planes.ts'), { force: true })
  const missingForm = judge(siblingPkg)
  expect(
    'a missing form file is red',
    missingForm.problems.some((p) => /planes.ts is missing/.test(p)),
    missingForm.problems.join('; ')
  )

  // THE LAST CASE IS THE REAL PACKAGE, in the shape `check-platform-sessions.mjs` ends with and for
  // the reason its own first run proved: a gate whose every case is a fixture has never met its
  // subject. The build may be absent here, so only the source rules are asserted.
  const real = judge(PACKAGE_DEFAULT)
  expect(
    'the real package passes the source rules',
    real.problems.filter((p) => !/is emitted/.test(p)).length === 0,
    real.problems.join('; ')
  )

  // And the real package's list is the twenty-two the derivation spec closed.
  const realNames = readNarrowedNames(readFileSync(join(PACKAGE_DEFAULT, LIST_SOURCE), 'utf8'))
  expect('the real list is readable', Array.isArray(realNames), 'unreadable')
  expect(
    'the real list has the twenty-two names',
    realNames.length === 22,
    `read ${realNames?.length} names`
  )

  // The spawned run, because every assertion above calls `judge` and none of them would notice the
  // exit code being wrong, which is verbatim the defect wave 0's closing round removed from two
  // other gates in this directory.
  const spawnOn = (pkg) =>
    spawnSync(process.execPath, [new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1'), '--package', pkg], {
      encoding: 'utf8',
    })
  const spawnedClean = spawnOn(clean)
  expect('a clean package exits 0', spawnedClean.status === 0, spawnedClean.stdout + spawnedClean.stderr)
  const spawnedRed = spawnOn(
    plant({
      baseClass: `export class TenantBackofficeModel extends BaseModel {\n${classBody(NAMES, { declare: false })}\n}\n`,
      emitted: 'class X {\n}\n',
    })
  )
  expect('a red package exits 1', spawnedRed.status === 1, `status ${spawnedRed.status}`)
  expect(
    'and the red run names the repair',
    /write `declare static/.test(spawnedRed.stdout + spawnedRed.stderr),
    spawnedRed.stdout + spawnedRed.stderr
  )

  rmSync(scratch, { recursive: true, force: true })
  console.log(`check-emitted-statics self-test: ${cases} cases, all green`)
}
/* c8 ignore stop */

if (import.meta.main) {
  refuseOldNode()
  const argv = process.argv.slice(2)
  if (argv.includes('--self-test')) {
    selfTest()
    process.exit(0)
  }
  const at = argv.indexOf('--package')
  const pkg = at === -1 ? PACKAGE_DEFAULT : argv[at + 1]
  const { problems, notRun } = judge(pkg)
  for (const line of notRun) console.log(`NOT RUN    ${line}`)
  for (const line of problems) console.error(`ISO-02     ${line}`)
  if (problems.length > 0) {
    console.error(
      `\ncheck-emitted-statics: ${problems.length} problem(s). The \`declare\` modifier is ` +
        `load-bearing: without it a class field is emitted as a defined property and assigns ` +
        `undefined over the inherited method, which tsc exits 0 on and which breaks the sanctioned ` +
        `forTenant route as well as the unscoped ones.`
    )
    process.exit(1)
  }
  console.log(
    `check-emitted-statics: ISO-02's narrowed statics are declared on both authoring forms` +
      (notRun.length > 0 ? ', and the emit rules did not run' : ' and nothing is emitted for them')
  )
}
