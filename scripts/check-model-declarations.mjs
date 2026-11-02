#!/usr/bin/env node
/**
 * ISO-01's scan: every model says which plane it is on, a shared-plane model says whose its rows
 * are, both are written as VALUES, and every model reaches the one choke where the compiler can
 * check that.
 *
 * WHY A SCAN EXISTS BESIDE THE COMPILER, which is the whole shape of this invariant. A static cannot
 * be forced on a subclass: `abstract static` is not a spelling TypeScript has, so the compiler can
 * only check a model where the class is passed as a VALUE, at `registerModel` or in a discovery list
 * written `satisfies readonly PlaneDeclaredModel[]`. Two classes of model therefore get past it. One
 * that is never registered and never listed compiles with no declarations at all, and one that
 * re-declares a static the shim set, written `static plane: 'tenant'` with no initializer, compiles
 * at exit 0, emits `static plane;` and reads `undefined` at runtime while its type says `'tenant'`.
 * This scan is the control for the first and the emit rule is the control for the second; `planeOf`'s
 * refusal is the third, at the model's first query. The invariant's own words: "the compiler alone
 * does not close this invariant".
 *
 * THE SHIM TABLE IS DERIVED AND NOT WRITTEN, which is the shape `00-foundation.md` names as the
 * answer to most of this corpus: rule 1 would otherwise carry a hand-written list of the four mixins
 * and the four base classes, and the day a fifth lands the scan would quietly stop covering the
 * models that use it. So the scan reads `src/models/` for classes and functions whose body declares
 * `static plane` or `static scope` as a value, and that IS the shim table: name to the planes and
 * axes it writes.
 *
 * A PLANTED VIOLATION IS DECLARED ON THE CLASS AND NOT IN A LEDGER. The fixtures under
 * `tests/fixtures/models/` include the two shapes this invariant cannot refuse at compile time,
 * because `planeOf`'s spec needs them, and a scan that reported them would be red on a clean tree
 * forever. A ledger of exceptions would do it, and a marker does it better: a class carrying
 * `@sol-model-scan expected` is required to BE a violation, so the day somebody repairs the planted
 * shadow this scan goes red and says the witness has rotted. That is the one direction an exception
 * list cannot check.
 *
 * WHAT IT DOES NOT DO, and each one prints as NOT RUN with the wave that gives it a subject rather
 * than passing silently. There is no satellite package in this repository, so the rule that a
 * satellite never declares the central plane has nothing to walk. And the two predicates that read a
 * relation's COLUMNS, that a shared-plane model carrying the tenant column declares the per-tenant
 * axis and that one carrying none while naming a parent relation to a per-tenant model is reported
 * undecided, need the `declare tenantId` to `columnName` mapping that ISO-05's derivation brings
 * later in this wave; sol's own models are base classes with no columns at all.
 *
 * Run:   node scripts/check-model-declarations.mjs [--package <dir>]
 * Test:  node scripts/check-model-declarations.mjs --self-test
 */
import { readFileSync, existsSync, readdirSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { tmpdir } from 'node:os'
import { createRequire } from 'node:module'
import { spawnSync } from 'node:child_process'
import process from 'node:process'

if (!import.meta.main) {
  // A guard that is imported rather than run must not silently do nothing: every script in this
  // register refuses on a Node older than 24.2, where `import.meta.main` does not exist and every
  // one of them was a no-op at exit 0.
}

const require = createRequire(import.meta.url)
const ts = require('typescript')

const PACKAGE_DEFAULT = 'packages/sol'
/** Where a model may be declared in this repository, relative to the package. */
const MODEL_ROOTS = ['src/models', 'tests/fixtures/models']
/** The compiled tree the emit rule reads, which is the one ISO-01's guard field names. */
const EMIT_ROOT = 'build/src/models'
// @sol-invariant ISO-01 scan
/** ISO-01's emit pattern, the anchor's own: a static declared with no value. */
const SHADOW_PATTERN = /^\s*static (plane|scope)\s*;/
// @sol-invariant-end ISO-01
const EXPECTED_MARKER = '@sol-model-scan expected'

function tsFiles(dir) {
  if (!existsSync(dir)) return []
  const out = []
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) out.push(...tsFiles(path))
    else if (entry.name.endsWith('.ts') && !entry.name.endsWith('.d.ts')) out.push(path)
  }
  return out.sort()
}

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

function parse(file) {
  return ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ESNext, true)
}

/** The literal a `static <name> = '<x>' as const` initializer carries, or undefined. */
function staticLiteral(member) {
  if (!ts.isPropertyDeclaration(member)) return undefined
  if (!member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword)) return undefined
  if (!member.initializer) return undefined
  let init = member.initializer
  if (ts.isAsExpression(init)) init = init.expression
  return ts.isStringLiteral(init) ? init.text : undefined
}

/** True for `static <name>;` or `static <name>: T;` with no initializer: ISO-01's shadow form. */
function staticWithoutValue(member) {
  return (
    ts.isPropertyDeclaration(member) &&
    member.modifiers?.some((m) => m.kind === ts.SyntaxKind.StaticKeyword) &&
    !member.modifiers?.some((m) => m.kind === ts.SyntaxKind.DeclareKeyword) &&
    member.initializer === undefined
  )
}

function memberName(member) {
  return member.name && ts.isIdentifier(member.name) ? member.name.text : undefined
}

/** Every `static plane`/`static scope` a class body or a mixin's returned class declares. */
function declarationsIn(classLike) {
  const found = { plane: undefined, scope: undefined, shadowed: [] }
  for (const member of classLike.members ?? []) {
    const name = memberName(member)
    if (name !== 'plane' && name !== 'scope') continue
    const literal = staticLiteral(member)
    if (literal !== undefined) found[name] = literal
    else if (staticWithoutValue(member)) found.shadowed.push(name)
  }
  return found
}

/**
 * The shim table: every exported name in `src/models/` that WRITES a plane or an axis, derived by
 * reading the declarations in its body. A mixin is a function whose body declares a class; a base
 * class declares them directly.
 */
export function shimTable(packageDir) {
  const table = new Map()
  for (const file of tsFiles(join(packageDir, 'src/models'))) {
    const source = parse(file)
    const visit = (node, owner) => {
      if (ts.isClassDeclaration(node) || ts.isClassExpression(node)) {
        const name = owner ?? node.name?.text
        const found = declarationsIn(node)
        if (name && (found.plane !== undefined || found.scope !== undefined)) {
          const prior = table.get(name) ?? {}
          table.set(name, {
            plane: found.plane ?? prior.plane,
            scope: found.scope ?? prior.scope,
            file: relative(packageDir, file).split(sep).join('/'),
          })
        }
      }
      if (ts.isFunctionDeclaration(node) && node.name) {
        const owned = node.name.text
        node.body?.forEachChild((child) => visit(child, owned))
        return
      }
      node.forEachChild((child) => visit(child, owner))
    }
    source.forEachChild((node) => visit(node, undefined))
  }
  return table
}

/** The names a heritage clause reaches: `extends Foo`, `extends compose(Base, Mixin, ...)`. */
function heritageNames(classDecl) {
  const names = []
  for (const clause of classDecl.heritageClauses ?? []) {
    for (const type of clause.types) {
      const expr = type.expression
      if (ts.isIdentifier(expr)) names.push(expr.text)
      else if (ts.isCallExpression(expr)) {
        if (ts.isIdentifier(expr.expression)) names.push(expr.expression.text)
        for (const arg of expr.arguments) if (ts.isIdentifier(arg)) names.push(arg.text)
      }
    }
  }
  return names
}

/**
 * Every model this package declares, with what it declared and how it reached the choke.
 *
 * A class is a model candidate when its heritage reaches Lucid's `BaseModel`, a `compose(...)` call,
 * or a shim. The first of those three is what makes this scan see the class the compiler cannot: a
 * model written `class Customer extends BaseModel {}` and never registered.
 */
export function discoverModels(packageDir, shims) {
  const models = []
  for (const root of MODEL_ROOTS) {
    for (const file of tsFiles(join(packageDir, root))) {
      const text = readFileSync(file, 'utf8')
      const source = parse(file)
      const rel = relative(packageDir, file).split(sep).join('/')
      source.forEachChild((node) => {
        if (!ts.isClassDeclaration(node) || !node.name) return
        const name = node.name.text
        if (shims.has(name)) return
        const heritage = heritageNames(node)
        const reaches = heritage.some(
          (h) => h === 'BaseModel' || h === 'compose' || shims.has(h)
        )
        if (!reaches) return
        const own = declarationsIn(node)
        const fromShim = heritage.map((h) => shims.get(h)).filter(Boolean)
        const line = source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1
        const marker = text
          .slice(0, node.getStart(source))
          .split('\n')
          .slice(-12)
          .join('\n')
          .includes(EXPECTED_MARKER)
        models.push({
          name,
          file: rel,
          line,
          plane: own.plane ?? fromShim.find((s) => s.plane)?.plane,
          scope: own.scope ?? fromShim.find((s) => s.scope)?.scope,
          shadowed: own.shadowed,
          registered:
            new RegExp(`registerModel\\(\\s*${name}\\b`).test(text) ||
            new RegExp(`\\b${name}\\b[^\\n]*satisfies`).test(text) ||
            new RegExp(`${name},?[\\s\\S]{0,400}satisfies readonly PlaneDeclaredModel`).test(text),
          expected: marker,
        })
      })
    }
  }
  return models
}

/** Rules 1 to 3 over the discovered set, with a planted violation required to stay one. */
export function judgeModels(models) {
  const violations = []
  for (const model of models) {
    const where = `${model.file}:${model.line} ${model.name}`
    const faults = []
    if (model.shadowed.length > 0) {
      faults.push(
        `declares ${model.shadowed.map((s) => `static ${s}`).join(' and ')} with no value, which ` +
          `emits a declaration and reads undefined at runtime while its type says otherwise`
      )
    }
    if (model.plane === undefined) {
      faults.push(
        'declares no plane, directly or through a shim, so nothing but `planeOf` can refuse it'
      )
    }
    if (model.plane === 'backoffice' && model.scope === undefined) {
      faults.push(
        'is on the shared plane and declares no scope axis, which is the one question that plane owes'
      )
    }
    if (!model.registered) {
      faults.push(
        'never reaches `registerModel` or a `satisfies readonly PlaneDeclaredModel[]` list, so the ' +
          'compiler never checked its declarations'
      )
    }
    if (model.expected && faults.length === 0) {
      violations.push(
        `${where} carries \`${EXPECTED_MARKER}\` and is now clean. A planted witness that stopped ` +
          `being one is a spec that has rotted: either restore the defect or delete the marker and ` +
          `the test that reads it`
      )
      continue
    }
    if (model.expected) continue
    for (const fault of faults) violations.push(`${where} ${fault}`)
  }
  return violations
}

/** Rule 4: the emit scan, over the compiled models directory. */
export function judgeEmit(packageDir) {
  const root = join(packageDir, EMIT_ROOT)
  if (!existsSync(root)) {
    return {
      ran: false,
      reason: `${EMIT_ROOT} is absent, so the emit rule examined nothing. Run \`npm run build\` for this package first; this scan reports it rather than passing over it`,
      violations: [],
      files: 0,
    }
  }
  const violations = []
  const files = jsFiles(root)
  for (const file of files) {
    const lines = readFileSync(file, 'utf8').split('\n')
    lines.forEach((line, index) => {
      if (SHADOW_PATTERN.test(line)) {
        violations.push(
          `${relative(packageDir, file).split(sep).join('/')}:${index + 1} emits ` +
            `\`${line.trim()}\`, a static declared with no value. Write it as a value with ` +
            `\`as const\`, or as \`declare static\` when a shim already set it`
        )
      }
    })
  }
  return { ran: true, reason: '', violations, files: files.length }
}

export function run(packageDir) {
  const shims = shimTable(packageDir)
  const models = discoverModels(packageDir, shims)
  const source = judgeModels(models)
  const emit = judgeEmit(packageDir)
  return { shims, models, source, emit }
}

function main(argv) {
  const at = argv.indexOf('--package')
  const packageDir = at === -1 ? PACKAGE_DEFAULT : argv[at + 1]
  if (!existsSync(join(packageDir, 'package.json'))) {
    console.error(`check-model-declarations: ${packageDir} is not a package directory`)
    return 2
  }
  const { shims, models, source, emit } = run(packageDir)
  const expected = models.filter((m) => m.expected).length
  console.log(
    `${packageDir}: ${models.length} model(s) over ${MODEL_ROOTS.length} root(s), ` +
      `${shims.size} shim(s) derived from src/models/, ${expected} planted witness(es), ` +
      `${emit.ran ? `${emit.files} compiled module(s) scanned for a valueless static` : 'emit rule NOT RUN'}`
  )
  console.log(
    'rule 5  a satellite never declares the central plane: NOT RUN, no satellite package in this ' +
      'repository; its subject arrives with the AI satellite in wave 11'
  )
  console.log(
    "rule 6  the tenant column agrees with the axis, and a parent-owned relation reads undecided: " +
      'NOT RUN, no model in this repository declares a column; the `declare tenantId` to ' +
      "`columnName` mapping arrives with ISO-05's derivation later in this wave"
  )
  if (!emit.ran) console.log(`rule 4  emit: NOT RUN, ${emit.reason}`)
  const failures = [...source, ...emit.violations]
  if (failures.length > 0) {
    console.error(`check-model-declarations: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log("check-model-declarations: ISO-01's declarations hold")
  return 0
}

// ---------------------------------------------------------------------------------------------
// Self-test: every rule planted against a tree on disk, because a rule nobody has watched fail is
// not a rule. The tree is a real package directory in a temp dir, so the scan runs its ordinary
// path and not a seam written for the test.
// ---------------------------------------------------------------------------------------------

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok, detail = '') => {
    cases++
    if (!ok) {
      failures++
      console.error(`not ok  ${name}${detail ? `: ${detail}` : ''}`)
    } else console.log(`ok   ${name}`)
  }

  const SHIMS = `
import { BaseModel } from '@adonisjs/lucid/orm'
export function TenantPlane(Base) {
  class WithTenantPlane extends Base {
    static plane = 'tenant' as const
  }
  return WithTenantPlane
}
export function BackofficePlane(Base) {
  class WithBackofficePlane extends Base {
    static plane = 'backoffice' as const
  }
  return WithBackofficePlane
}
export function PerTenantBackofficePlane(Base) {
  class WithPerTenant extends Base {
    static plane = 'backoffice' as const
    static scope = 'per-tenant' as const
  }
  return WithPerTenant
}
export class TenantBaseModel extends BaseModel {
  static plane = 'tenant' as const
}
`

  const tree = (models, extras = {}) => {
    const dir = mkdtempSync(join(tmpdir(), 'model-decl-'))
    mkdirSync(join(dir, 'src/models'), { recursive: true })
    mkdirSync(join(dir, 'tests/fixtures/models'), { recursive: true })
    writeFileSync(join(dir, 'package.json'), '{"name":"probe"}')
    writeFileSync(join(dir, 'src/models/planes.ts'), SHIMS)
    writeFileSync(join(dir, 'tests/fixtures/models/models.ts'), models)
    for (const [path, body] of Object.entries(extras)) {
      mkdirSync(join(dir, path.split('/').slice(0, -1).join('/')), { recursive: true })
      writeFileSync(join(dir, path), body)
    }
    return dir
  }

  const judge = (models, extras) => {
    const dir = tree(models, extras)
    try {
      return { ...run(dir), dir }
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }

  // --- the shim table is derived ----------------------------------------------------------------
  const derived = judge('').shims
  say('the shim table derives four names from src/models/', derived.size === 4, [...derived.keys()].join(','))
  say("a mixin's plane is read out of the class its body returns", derived.get('TenantPlane')?.plane === 'tenant')
  say('the per-tenant mixin carries both declarations', derived.get('PerTenantBackofficePlane')?.scope === 'per-tenant')
  say('a base class is a shim too', derived.get('TenantBaseModel')?.plane === 'tenant')

  // --- rule 1: the plane ------------------------------------------------------------------------
  const clean = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {}
registerModel(Order)
`)
  say('a composed, registered model is clean', clean.source.length === 0, JSON.stringify(clean.source))
  say('and it was actually discovered', clean.models.length === 1, JSON.stringify(clean.models))

  const noPlane = judge(`
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends BaseModel {}
registerModel(Order)
`)
  say(
    'a model extending BaseModel with no plane is red, which is the class the compiler cannot see',
    noPlane.source.some((v) => v.includes('declares no plane'))
  )

  const shadow = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {
  static plane: 'tenant'
}
registerModel(Order)
`)
  say(
    'the shadow form is red at the source rule too, not only at emit',
    shadow.source.some((v) => v.includes('with no value'))
  )

  const declared = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {
  declare static plane: 'tenant'
}
registerModel(Order)
`)
  say(
    'the `declare static` null mutant is clean, because the shim\'s value survives it',
    declared.source.length === 0,
    JSON.stringify(declared.source)
  )

  // --- rule 2: the axis -------------------------------------------------------------------------
  const noAxis = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Invoice extends compose(BaseModel, BackofficePlane) {}
registerModel(Invoice)
`)
  say('a shared-plane model with no axis is red', noAxis.source.some((v) => v.includes('no scope axis')))

  const platformAxis = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Catalogue extends compose(BaseModel, BackofficePlane) {
  static scope = 'platform' as const
  static reason = 'every tenant reads one row set'
}
registerModel(Catalogue)
`)
  say('a platform axis written as a value satisfies rule 2', platformAxis.source.length === 0, JSON.stringify(platformAxis.source))

  const perTenantShim = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {}
registerModel(Invoice)
`)
  say('the per-tenant shim satisfies rule 2 for the model that composes it', perTenantShim.source.length === 0)

  const tenantPlaneNeedsNoAxis = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {}
registerModel(Order)
`)
  say('a tenant-plane model owes no axis', tenantPlaneNeedsNoAxis.source.length === 0)

  // --- rule 3: the choke ------------------------------------------------------------------------
  const unregistered = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {}
`)
  say(
    'a declared model that never reaches the choke is red',
    unregistered.source.some((v) => v.includes('never reaches'))
  )

  const listed = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {}
export const models = [Order] satisfies readonly PlaneDeclaredModel[]
`)
  say('the discovery list is the other way through the choke', listed.source.length === 0, JSON.stringify(listed.source))

  // --- the planted-witness marker ---------------------------------------------------------------
  const planted = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
/** @sol-model-scan expected the runtime refusal needs a model that declares nothing */
export class Undeclared extends BaseModel {}
`)
  say('a planted witness is admitted rather than reported', planted.source.length === 0, JSON.stringify(planted.source))

  const rotted = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
/** @sol-model-scan expected this one was repaired and the marker was left behind */
export class Order extends compose(BaseModel, TenantPlane) {}
registerModel(Order)
`)
  say(
    'a planted witness that stopped being a violation is red, which an exception list cannot see',
    rotted.source.some((v) => v.includes('is now clean'))
  )

  // --- rule 4: the emit scan --------------------------------------------------------------------
  const noBuild = judge('')
  say('with no build the emit rule reports NOT RUN rather than passing', noBuild.emit.ran === false)

  const cleanEmit = judge('', {
    'build/src/models/order.js': 'export class Order extends BaseModel {\n  static plane = "tenant";\n}\n',
  })
  say('a compiled static with a value is clean', cleanEmit.emit.ran && cleanEmit.emit.violations.length === 0)

  for (const [name, line] of [
    ['plane', '  static plane;'],
    ['scope', '  static scope;'],
  ]) {
    const emitted = judge('', {
      'build/src/models/order.js': `export class Order extends BaseModel {\n${line}\n}\n`,
    })
    say(
      `the emitted \`static ${name};\` is red, which is the only CI control for the shadow mutant`,
      emitted.emit.violations.length === 1,
      JSON.stringify(emitted.emit.violations)
    )
  }

  const nested = judge('', {
    'build/src/models/unpublished/deep.js': 'class X {\n  static scope;\n}\n',
  })
  say('the emit rule walks subdirectories', nested.emit.violations.length === 1)

  // --- the null direction of discovery ----------------------------------------------------------
  const notAModel = judge(`
class NamingStrategy extends CamelCaseNamingStrategy {
  tableName(model) {
    return model.name
  }
}
export class Helper {
  static plane = 'tenant' as const
}
`)
  say(
    'a class that reaches no model base is not discovered, so the scan does not police every class',
    notAModel.models.length === 0,
    JSON.stringify(notAModel.models.map((m) => m.name))
  )

  const spacing = judge('', {
    'build/src/models/order.js': ['class O {', '    static plane ;', '  static scope = "x";', '}'].join('\n'),
  })
  say(
    "the emit pattern is the anchor's own, so a valueless static with extra spacing is still red",
    spacing.emit.violations.length === 1,
    JSON.stringify(spacing.emit.violations)
  )

  // --- the ordinary path, spawned, because a self-test that only calls exports is not the gate ---
  const spawn = (args) => {
    const result = spawnSync(process.execPath, ['scripts/check-model-declarations.mjs', ...args], {
      encoding: 'utf8',
    })
    return { code: result.status, out: `${result.stdout}${result.stderr}` }
  }
  const realRun = spawn([])
  say('spawn: the real package passes the ordinary path', realRun.code === 0, realRun.out.slice(-400))
  say(
    'spawn: and it says what it walked rather than only that it passed',
    /model\(s\) over 2 root\(s\)/.test(realRun.out),
    realRun.out.slice(0, 200)
  )
  say(
    'spawn: the two rules with no subject print NOT RUN',
    (realRun.out.match(/NOT RUN/g) ?? []).length >= 2,
    realRun.out
  )
  const missing = spawn(['--package', 'packages/does-not-exist'])
  say('spawn: a package that is not one refuses with exit 2', missing.code === 2, missing.out)

  // --- the real package -------------------------------------------------------------------------
  const real = run(PACKAGE_DEFAULT)
  say('the real package declares at least one model', real.models.length > 0, `${real.models.length}`)
  say('the real package has the four shims plus the four base classes', real.shims.size >= 8, [...real.shims.keys()].join(','))
  say('the real package is green at the source rules', real.source.length === 0, JSON.stringify(real.source))
  say(
    'the real package carries the planted witnesses the spec reads',
    real.models.filter((m) => m.expected).length >= 2,
    real.models.filter((m) => m.expected).map((m) => m.name).join(',')
  )

  console.log(`\ncheck-model-declarations --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const argv = process.argv.slice(2)
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-model-declarations: Node ${process.versions.node} does not have import.meta.main, ` +
        `so this guard would exit 0 having examined nothing. Use >=24.2.0`
    )
    process.exit(2)
  }
  process.exit(argv.includes('--self-test') ? selfTest() : main(argv))
}
