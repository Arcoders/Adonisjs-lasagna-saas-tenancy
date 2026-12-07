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
import { fileURLToPath, pathToFileURL } from 'node:url'

if (!import.meta.main) {
  // A guard that is imported rather than run must not silently do nothing: every script in this
  // register refuses on a Node older than 24.2, where `import.meta.main` does not exist and every
  // one of them was a no-op at exit 0.
}

const require = createRequire(import.meta.url)
const ts = require('typescript')

/**
 * The one package whose `src/models/` publishes the base classes and the mixins every other
 * package's models are BUILT from, so its shim table is read while judging any of them.
 *
 * IT IS NOT A DEFAULT SUBJECT ANY MORE AND THAT CHANGE HAS A MEASUREMENT BEHIND IT. Until
 * 2026-12-07 this name was `PACKAGE_DEFAULT`, the only package the scan ever judged, because no
 * package but sol declared a model. Wave 10's four backoffice models arrived in `metrics` and
 * `quotas`, and widening the subject by itself would have left the rule INERT on exactly them:
 * a model extending `TenantBackofficeModel` reaches no heritage name a satellite's own
 * `src/models/` can answer for, so `discoverModels` found none of the four and the run printed
 * `0 model(s)` and "ISO-01's declarations hold". That was planted against a scratch package and
 * watched before the models landed. So the shim table is now the union of the kernel's and the
 * judged package's own, which keeps it DERIVED rather than listed in both directions: the day sol
 * adds a fifth base class every satellite's models are covered by it with no edit here.
 */
const KERNEL_PACKAGE = 'packages/sol'
/**
 * The same directory resolved from THIS MODULE'S LOCATION and not from the caller's CWD.
 *
 * IT IS SEPARATE FROM {@link KERNEL_PACKAGE} BECAUSE A SPEC CAUGHT THE DIFFERENCE, and the defect
 * is worth the paragraph. `packages/sol` is a path relative to the repository root, which is where
 * `npm run check` runs every guard from, so using it as the shim table's default was invisible on
 * the one run anybody makes. `isolation_protected_set.spec.ts` calls `run('.')` with the CWD inside
 * `packages/sol`, where `packages/sol/src/models` resolves to `packages/sol/packages/sol/src/models`
 * and does not exist, so the shim table came back EMPTY, no model reached a heritage name the scan
 * knew, and the source-derived set was `[]`. ISO-05's comparison of the boot-derived set against
 * this one then reported drift, which is exactly what that spec exists to do and the reason it is a
 * real control rather than a restatement. The kernel's location is a fact about the repository, so
 * it is derived from the file that states it; `KERNEL_PACKAGE` stays for what a run PRINTS, since
 * an absolute path in a report tells a reader nothing they did not know.
 *
 * `run` is the ONE place this is a default. {@link shimTable} takes the directory and supplies none,
 * which was measured rather than tidied: a default on both read like two controls and was one, since
 * `run` always passes the argument, so planting the CWD-relative path into `shimTable` left the
 * self-test case for this defect GREEN. Two defaults that have to agree are one drift away from
 * disagreeing, and the unreachable one is the half nothing would catch.
 */
const KERNEL_DIR = join(import.meta.dirname, '..', KERNEL_PACKAGE)
/**
 * Where a model may be declared in this repository, relative to the package.
 *
 * IT IS THE WHOLE OF `src` AND NOT `src/models`, and the narrower pair is the hole the round of
 * 2026-11-04 measured from the other end. This gate is the control `06-isolation.md` section 4 names
 * for "the model nobody registered", and until this date its subject was two directories. Sol's own
 * `TenantAuditLog` is declared in `src/audit/`, because it belongs to the audit subsystem rather than
 * to the model vocabulary, so the one model in this package that the gate existed to judge was the one
 * model it could not see: it declared `plane = 'backoffice'` with no `scope`, reached no
 * `registerModel`, and this scan printed "ISO-01's declarations hold" over it for every commit from
 * the carry to that round. The derived relation set was empty on every bare install as a consequence,
 * which is the boot refusal finding 3 names, and no gate here could tell anybody why.
 *
 * A model is not a directory, which is the lesson under the repair. `src/models/` holds the base
 * classes and the mixins a model is BUILT from, and a subsystem that owns a relation declares it
 * beside the code that reads it. So the subject is every module the package ships and the walk is
 * recursive; what keeps it cheap is that the discovery test is a heritage clause and not a parse of
 * every file's meaning.
 */
const MODEL_ROOTS = ['src', 'tests/fixtures/models']
/**
 * The compiled tree the emit rule reads, which is the one ISO-01's guard field names.
 *
 * Widened with {@link MODEL_ROOTS} and for the same reason: a model outside `src/models/` emitted its
 * shadowed static into `build/src/<subsystem>/`, where rule 4 was not looking either. The two roots
 * are one subject read twice, once as source and once as emit, so a hole in either is a hole in both.
 */
const EMIT_ROOT = 'build/src'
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

/**
 * Every `static plane`/`static scope`/`static tenantColumn` a class body or a mixin's returned class
 * declares.
 *
 * `tenantColumn` JOINED THIS READER WITH ISO-05 and it is read for rule 6 rather than for rules 1 to
 * 3. The shadow list stays the two routing statics: a valueless `tenantColumn` is
 * `check-emitted-statics.mjs`'s subject, not this scan's, and `FixtureUndeclaredColumn` carries no
 * marker here for exactly that reason.
 */
function declarationsIn(classLike) {
  const found = { plane: undefined, scope: undefined, tenantColumn: undefined, shadowed: [] }
  for (const member of classLike.members ?? []) {
    const name = memberName(member)
    if (name !== 'plane' && name !== 'scope' && name !== 'tenantColumn') continue
    const literal = staticLiteral(member)
    if (literal !== undefined) found[name] = literal
    else if (staticWithoutValue(member) && name !== 'tenantColumn') found.shadowed.push(name)
  }
  return found
}

/**
 * The shim table: every exported name in `src/models/` that WRITES a plane or an axis, derived by
 * reading the declarations in its body. A mixin is a function whose body declares a class; a base
 * class declares them directly.
 *
 * IT READS THE KERNEL'S DIRECTORY AND NEVER THE JUDGED PACKAGE'S, which is {@link KERNEL_PACKAGE}'s
 * measurement and then a correction to it. The first half is that a satellite declares no shim of
 * its own and extends one sol publishes, so judging a satellite against its own `src/models/` finds
 * an empty table and therefore no models at all.
 *
 * THE CORRECTION IS THAT A UNION OF THE TWO IS WORSE THAN EITHER, and a self-test case written for
 * rule 5 is what found it rather than a review. `src/models/` means the OPPOSITE THING in the two
 * kinds of package. In sol it holds the base classes and the mixins a model is built FROM, which is
 * what {@link MODEL_ROOTS} argues at length; in a satellite, rule 2 of
 * `DECISION-2026-12-06-satellite-layout.md` puts the MODELS there. So a satellite model that
 * declares a plane or an axis of its own would land in the shim table, and `discoverModels` skips
 * every name the table carries: rule 5's own fixture, a satellite model declaring
 * `plane = 'central'`, came back with no violations and no models at all. A shim comes from the
 * kernel, full stop, and a satellite that writes a mixin anyway loses the shim's plane rather than
 * its discovery, which is red and not green.
 */
export function shimTable(kernelDir) {
  const table = new Map()
  for (const file of tsFiles(join(kernelDir, 'src/models'))) {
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
            file: relative(kernelDir, file).split(sep).join('/'),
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
          tenantColumn: own.tenantColumn ?? fromShim.find((s) => s.tenantColumn)?.tenantColumn,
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
export function judgeModels(models, { satellite = false } = {}) {
  const violations = []
  for (const model of models) {
    const where = `${model.file}:${model.line} ${model.name}`
    const faults = []
    // RULE 5, ARMED ON 2026-12-07 BY WAVE 10'S FIRST SATELLITE MODELS. `06-isolation.md`'s ISO-01
    // rule decides a platform-scoped relation's plane by who owns its MIGRATION: the central plane
    // when sol owns it, which is sol's own session ledger on the central connection, and the shared
    // plane declared `scope: 'platform'` with its reason when a satellite owns it. So a satellite
    // declaring `central` puts its table on the connection and in the schema sol's own ledger owns,
    // where no satellite migration runs and no policy of this bundle reaches it. The subject is
    // derived from the manifest key sol's own `configure` discovers a satellite by rather than from
    // "the package is not sol", so a fifth satellite is covered the day its package.json carries
    // one and the kernel can never be its own false positive.
    if (satellite && model.plane === 'central') {
      faults.push(
        "declares `plane = 'central'` in a package whose package.json carries `lasagnaSatellite`, " +
          "and the central plane is the one sol's own migrations own: a satellite's " +
          'platform-scoped relation goes on the SHARED plane, declared `scope: ' +
          "'platform'` with its reason, because the plane follows who owns the migration"
      )
    }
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
    // RULE 6, HALF ARMED BY ISO-05. Until the derivation landed, this scan printed rule 6 as NOT RUN
    // because "no model in this repository declares a column". That was true of a DATABASE column,
    // which is what the second half still waits for, and ISO-05 made it false of the `tenantColumn`
    // STATIC: the per-tenant arm of `ScopeDeclared` requires one, the derivation renders SQL from it,
    // and both are readable from source here. The two directions are the rule, because each catches a
    // different mistake. A shared-plane model carrying the column and declaring `platform` says its
    // rows belong to the deployment while naming the column that says whose tenant they are, and it
    // would be left OUT of the derived protected set, so its relation carries tenant data with no
    // policy. One declaring `per-tenant` and no column cannot be derived at all and `tenantColumnOf`
    // refuses it at its first `forTenant`, which is later than here.
    if (model.plane === 'backoffice') {
      if (model.scope === 'platform' && model.tenantColumn !== undefined) {
        faults.push(
          `declares \`scope = 'platform'\` and \`tenantColumn = '${model.tenantColumn}'\`, which ` +
            `disagree: a platform-scoped relation's rows belong to the deployment, so ISO-05 leaves ` +
            `it out of the protected set and no policy is required of the relation whose tenant ` +
            `column it just named`
        )
      }
      if (model.scope === 'per-tenant' && model.tenantColumn === undefined) {
        faults.push(
          'declares `per-tenant` on the shared plane and no `tenantColumn`, so ISO-05 cannot derive ' +
            'it and `tenantColumnOf` refuses it at its first `forTenant` call rather than here'
        )
      }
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

/**
 * ISO-05's SOURCE-derived set: the per-tenant models on each plane, walked from source.
 *
 * WHY A SECOND DERIVATION EXISTS AT ALL, which is ISO-05's completeness half. The boot derivation
 * sees only the models the application IMPORTED, so a per-tenant model in a file nothing imports is
 * absent from it, and the probe never asks about its relation while the boot reports protected. This
 * one walks the directory, so the two are computed from different inputs and can be COMPARED rather
 * than confirming each other. ISO-05's guard field is explicit that the comparison is the point:
 * "asserting that the derived set contains the declarations it was derived from is the same statement
 * twice and is not a guard".
 *
 * IT ANSWERS IN MODELS AND NOT IN RELATION NAMES, which is a measurement rather than a shortcut. A
 * relation name is `Model.table`, and in the common case no author writes it: Lucid defines it during
 * `BaseModel.boot()` from the naming strategy, which is a function a host can replace. Source cannot
 * evaluate it. What a disagreement between the two sets means is also stated in models rather than
 * relations by the invariant itself, "a CI failure naming the model that did not register", so the
 * comparable unit is the model and nothing is lost.
 *
 * IT IS DRIVER-AGNOSTIC, so it answers per plane and the caller intersects with the active driver's
 * `protection`. A scan cannot know which driver a host will run, and baking one in would make this
 * half agree with the boot half only on the driver somebody happened to choose here.
 */
export function deriveSourceRelations(models) {
  const byPlane = { tenant: [], backoffice: [] }
  for (const model of models) {
    // A planted witness is not a declaration. `FixtureShadowed` reads `undefined` for its plane at
    // runtime and `FixtureUndeclared` declares nothing, so including either would make this set
    // disagree with boot's by construction and the comparison would report a defect that is the
    // fixture doing its job.
    if (model.expected) continue
    if (model.shadowed.length > 0) continue
    if (model.plane === 'tenant') byPlane.tenant.push(model.name)
    else if (model.plane === 'backoffice' && model.scope === 'per-tenant') {
      byPlane.backoffice.push(model.name)
    }
  }
  byPlane.tenant.sort()
  byPlane.backoffice.sort()
  return byPlane
}

/**
 * Whether this package is a satellite, read off the manifest key rather than off its name.
 *
 * `lasagnaSatellite` is the key sol's own `configure` discovers an installed satellite by, and the
 * key `scripts/check-satellite-migrations.mjs` already judges a package through, so rule 5's
 * subject is the same set those two answer for. The alternative, "every package but
 * {@link KERNEL_PACKAGE}", would have made a scratch directory or a future tooling package a
 * satellite by default, which is a predicate about a path and not about a package.
 */
export function isSatellite(packageDir) {
  const manifest = join(packageDir, 'package.json')
  if (!existsSync(manifest)) return false
  try {
    return Boolean(JSON.parse(readFileSync(manifest, 'utf8')).lasagnaSatellite)
  } catch {
    return false
  }
}

export function run(packageDir, kernelDir = KERNEL_DIR) {
  const shims = shimTable(kernelDir)
  const models = discoverModels(packageDir, shims)
  const satellite = isSatellite(packageDir)
  const source = judgeModels(models, { satellite })
  const emit = judgeEmit(packageDir)
  return { shims, models, source, emit, relations: deriveSourceRelations(models), satellite }
}

/**
 * Every package of this workspace, expanded from the root `package.json` off the DISK.
 *
 * NOT FROM `git ls-files`, and that is wave 10's own finding rather than a preference: mutant 3 of
 * `design/sol-build/_evidence/round-2026-12-06/kill-satellite-carry-mutants.mjs` survived against a
 * gate whose corpus was the git index, because an untracked declaration is invisible to it. A
 * package npm installs is a package this scan judges, and the workspaces key is what npm itself
 * expands, so the two cannot disagree about what a package is.
 *
 * A pattern this function cannot expand is a REFUSAL and never a quieter run: silently judging
 * fewer packages is the shape where a rule reports green over a subject it never had.
 */
export function workspacePackages(repoRoot = '.') {
  const root = JSON.parse(readFileSync(join(repoRoot, 'package.json'), 'utf8'))
  const patterns = root.workspaces ?? []
  const out = []
  const unexpandable = []
  for (const pattern of patterns) {
    const star = pattern.indexOf('*')
    if (star === -1) {
      if (existsSync(join(repoRoot, pattern, 'package.json'))) out.push(pattern)
      continue
    }
    if (star !== pattern.length - 1 || !pattern.endsWith('/*')) {
      unexpandable.push(pattern)
      continue
    }
    const parent = pattern.slice(0, -2)
    const abs = join(repoRoot, parent)
    if (!existsSync(abs)) continue
    for (const entry of readdirSync(abs, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue
      const dir = `${parent}/${entry.name}`
      if (existsSync(join(repoRoot, dir, 'package.json'))) out.push(dir)
    }
  }
  return { packages: out.sort(), unexpandable }
}

/** One package's reading, printed, with its violations returned prefixed by the package. */
function report(packageDir) {
  const { shims, models, source, emit, relations, satellite } = run(packageDir)
  const expected = models.filter((m) => m.expected).length
  console.log(
    `${packageDir}: ${models.length} model(s) over ${MODEL_ROOTS.length} root(s), ` +
      `${shims.size} shim(s) derived from ${packageDir === KERNEL_PACKAGE ? 'src/models/' : `${KERNEL_PACKAGE}/src/models/`}, ` +
      `${expected} planted witness(es), ` +
      `${emit.ran ? `${emit.files} compiled module(s) scanned for a valueless static` : 'emit rule NOT RUN'}`
  )
  console.log(
    satellite
      ? `rule 5  a satellite never declares the central plane: ran over ${models.length} model(s), ` +
          'this package declaring lasagnaSatellite'
      : 'rule 5  a satellite never declares the central plane: NOT RUN, this package declares no ' +
          "lasagnaSatellite, so it is the kernel and the central plane is its own"
  )
  console.log(
    `rule 6a the tenant column agrees with the axis: ran over ` +
      `${models.filter((m) => m.plane === 'backoffice').length} shared-plane model(s)`
  )
  console.log(
    'rule 6b a parent-owned relation reads undecided: NOT RUN, no model in this repository names a ' +
      "relationship to another model; ISO-12's relation naming is what gives it a subject"
  )
  console.log(
    `ISO-05  source-derived per-tenant models: tenant [${relations.tenant.join(', ')}], ` +
      `backoffice [${relations.backoffice.join(', ')}]. ` +
      (satellite
        ? 'There is no boot-derived twin for a satellite: `isolation_protected_set.spec.ts` runs ' +
          "in sol's process, where none of these modules is imported, so the comparison is " +
          'per-package while the boot half is per-process. A satellite model unregistered here is ' +
          'caught by rule 3 and not by that spec'
        : 'The boot-derived set is compared against this one by isolation_protected_set.spec.ts; ' +
          "a plane's list here with no twin there is a model the application never imported")
  )
  if (!emit.ran) console.log(`rule 4  emit: NOT RUN, ${emit.reason}`)
  return [...source, ...emit.violations].map((v) => `${packageDir}: ${v}`)
}

function main(argv) {
  const at = argv.indexOf('--package')
  let subjects
  if (at === -1) {
    // EVERY PACKAGE AND NOT SOL ALONE, since 2026-12-07. No row in `scripts/guards.register.mjs`
    // passes an argument to any guard, so the single-package default was the whole reach of this
    // scan under `npm run check`, and the day a satellite declared a model it was unjudged. See
    // {@link KERNEL_PACKAGE} for the half of that gap a wider subject does not close on its own.
    const { packages, unexpandable } = workspacePackages('.')
    if (unexpandable.length > 0) {
      console.error(
        `check-model-declarations: cannot expand the workspace pattern(s) ` +
          `${unexpandable.join(', ')}, so some packages would go unjudged. Refusing rather than ` +
          `reporting on the ones it could reach`
      )
      return 2
    }
    subjects = packages
  } else {
    subjects = [argv[at + 1]]
  }
  for (const packageDir of subjects) {
    if (existsSync(join(packageDir, 'package.json'))) continue
    console.error(`check-model-declarations: ${packageDir} is not a package directory`)
    return 2
  }
  const failures = []
  for (const packageDir of subjects) failures.push(...report(packageDir))
  if (failures.length > 0) {
    console.error(`check-model-declarations: ${failures.length} violation(s)`)
    for (const failure of failures) console.error(`  - ${failure}`)
    return 1
  }
  console.log(
    `check-model-declarations: ISO-01's declarations hold over ${subjects.length} package(s)`
  )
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

  // THE FIXTURE TREE IS ITS OWN KERNEL, which is not cosmetic: with the real `packages/sol` as the
  // shim source these fixtures read sol's eight shims beside their own four, so the first case
  // below went red the moment the shim table learned a second root. A fixture judged against the
  // repository it is a fixture FOR is a fixture whose answers move when that repository does.
  const judge = (models, extras) => {
    const dir = tree(models, extras)
    try {
      return { ...run(dir, dir), dir }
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

  // THE COLUMN JOINED THIS FIXTURE WITH ISO-05's RULE 6a, and watching it arrive is the point: the
  // shim writes the plane and the axis, so this model satisfied rules 1 to 3 with no column, and rule
  // 6a then reported the pair it is about, `per-tenant` with nothing to derive from. The column is
  // the model's own line by construction, which is what the mixin's docblock says, so the fixture
  // writes it and the two cases below hold rule 6a in both directions.
  const perTenantShim = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
  static tenantColumn = 'tenant_id'
}
registerModel(Invoice)
`)
  say('the per-tenant shim satisfies rule 2 for the model that composes it', perTenantShim.source.length === 0, JSON.stringify(perTenantShim.source))

  const perTenantNoColumn = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {}
registerModel(Invoice)
`)
  say(
    'rule 6a: a per-tenant shared-plane model with no tenantColumn is red',
    perTenantNoColumn.source.some((v) => v.includes('no `tenantColumn`'))
  )

  const platformWithColumn = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Catalogue extends compose(BaseModel, BackofficePlane) {
  static scope = 'platform' as const
  static reason = 'every tenant reads one row set'
  static tenantColumn = 'tenant_id'
}
registerModel(Catalogue)
`)
  say(
    'rule 6a: a platform-scoped model that names a tenant column is red, which is the direction that leaves a relation unprotected',
    platformWithColumn.source.some((v) => v.includes('disagree'))
  )

  const platformNoColumn = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Catalogue extends compose(BaseModel, BackofficePlane) {
  static scope = 'platform' as const
  static reason = 'every tenant reads one row set'
}
registerModel(Catalogue)
`)
  say('rule 6a null mutant: a platform model with no column is green', platformNoColumn.source.length === 0, JSON.stringify(platformNoColumn.source))

  // ISO-05's source-derived set, which the boot-derived set is compared against. The two assertions
  // are the two shapes that must not enter it: a planted witness, because including one would make
  // the comparison report a defect that is the fixture doing its job, and a platform-scoped relation,
  // because its rows belong to the deployment and a policy keyed on the tenant setting would return
  // zero rows for every read of it. The second is ISO-05's own null mutant.
  const derivable = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {}
registerModel(Order)
export class Invoice extends compose(BaseModel, PerTenantBackofficePlane) {
  static tenantColumn = 'owner_tenant_id'
}
registerModel(Invoice)
export class Catalogue extends compose(BaseModel, BackofficePlane) {
  static scope = 'platform' as const
  static reason = 'every tenant reads one row set'
}
registerModel(Catalogue)
`)
  // Read off `run()`'s own result rather than recomputed here, so the self-test judges the value the
  // gate actually produces and not a second derivation written beside it.
  const derivedSet = derivable.relations
  say('ISO-05: the source derivation carries the tenant-plane model', derivedSet.tenant.includes('Order'))
  say('ISO-05: and the per-tenant shared-plane model', derivedSet.backoffice.includes('Invoice'))
  say(
    'ISO-05 null mutant: a platform-scoped shared-plane model is NOT in the derived set',
    !derivedSet.backoffice.includes('Catalogue'),
    JSON.stringify(derivedSet)
  )

  // THE PLANTED WITNESS IS EXCLUDED, and this case exists because a mutant survived without it.
  // `deriveSourceRelations` drops a model carrying `@sol-model-scan expected` and one with a
  // shadowed static, because the BOOT derivation refuses both and a source set that carried them
  // would make the two-set comparison red on a clean tree forever, which is how a real disagreement
  // becomes invisible. The campaign's M31 removes both guards; it was caught by the suite and NOT by
  // this gate, so the gate was reporting a derivation whose exclusions it never checked.
  const markedWitness = judge(`
import { compose } from '@adonisjs/core/helpers'
import { BaseModel } from '@adonisjs/lucid/orm'
export class Order extends compose(BaseModel, TenantPlane) {}
registerModel(Order)
/**
 * @sol-model-scan expected a witness for the shadow the compiler cannot refuse
 */
export class Shadowed extends compose(BaseModel, TenantPlane) {
  static plane: 'tenant'
}
registerModel(Shadowed)
`)
  say(
    'ISO-05: a model carrying the scan marker is NOT in the source-derived set',
    !markedWitness.relations.tenant.includes('Shadowed'),
    JSON.stringify(markedWitness.relations)
  )
  say(
    'ISO-05: and the well-formed model beside it still is, so the exclusion is not a dead population',
    markedWitness.relations.tenant.includes('Order'),
    JSON.stringify(markedWitness.relations)
  )
  say(
    'ISO-05: the marked model is still DISCOVERED, so the exclusion is a judgement and not a blind spot',
    markedWitness.models.some((m) => m.name === 'Shadowed'),
    JSON.stringify(markedWitness.models.map((m) => m.name))
  )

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

  // --- the kernel's shims reaching another package's models -------------------------------------
  // This block is the one the widening of 2026-12-07 rests on, and it is written in BOTH
  // directions, because the half that matters is the one that was green before: a satellite judged
  // against its own `src/models/` alone discovers nothing and the run says the declarations hold.
  const SATELLITE_MODEL = `
import { TenantBackofficeModel, registerModel } from '@adonisjs-lasagna/sol/models'
export default class TenantMetric extends TenantBackofficeModel {
  static tenantColumn = 'tenant_id'
  static tenantNull = 'not-null' as const
  static platformRead = { grant: 'shared-plane:read' } as const
}
registerModel(TenantMetric)
`
  const satelliteTrees = (model = SATELLITE_MODEL, manifest = '{"lasagnaSatellite":{"name":"m"}}') => {
    const kernel = mkdtempSync(join(tmpdir(), 'model-decl-kernel-'))
    mkdirSync(join(kernel, 'src/models'), { recursive: true })
    writeFileSync(join(kernel, 'package.json'), '{"name":"sol"}')
    writeFileSync(join(kernel, 'src/models/planes.ts'), SHIMS)
    writeFileSync(
      join(kernel, 'src/models/tenant_backoffice_model.ts'),
      `import { BaseModel } from '@adonisjs/lucid/orm'
export class TenantBackofficeModel extends BaseModel {
  static plane = 'backoffice' as const
  static scope = 'per-tenant' as const
}
`
    )
    const satellite = mkdtempSync(join(tmpdir(), 'model-decl-satellite-'))
    mkdirSync(join(satellite, 'src/models'), { recursive: true })
    writeFileSync(join(satellite, 'package.json'), manifest)
    writeFileSync(join(satellite, 'src/models/tenant_metric.ts'), model)
    return { kernel, satellite, drop: () => {
      rmSync(kernel, { recursive: true, force: true })
      rmSync(satellite, { recursive: true, force: true })
    } }
  }

  {
    const { kernel, satellite, drop } = satelliteTrees()
    try {
      const alone = run(satellite, satellite)
      say(
        'a satellite judged against its own src/models/ discovers NOTHING, which is the hole the ' +
          'widening closes rather than a hypothetical',
        alone.models.length === 0 && alone.source.length === 0,
        JSON.stringify({ models: alone.models.length, source: alone.source })
      )
      const withKernel = run(satellite, kernel)
      say(
        "and with the kernel's shims it is discovered and clean",
        withKernel.models.length === 1 && withKernel.source.length === 0,
        JSON.stringify({ models: withKernel.models.map((m) => m.name), source: withKernel.source })
      )
      say(
        'the axis reaches the model through the kernel shim rather than being written on it',
        withKernel.models[0]?.scope === 'per-tenant' && withKernel.models[0]?.plane === 'backoffice',
        JSON.stringify(withKernel.models[0])
      )
      say(
        'and ISO-05 derives the relation, so a satellite model is in the per-tenant set',
        withKernel.relations.backoffice.includes('TenantMetric'),
        JSON.stringify(withKernel.relations)
      )
      say('the manifest key is what makes it a satellite', withKernel.satellite === true)
    } finally {
      drop()
    }
  }

  {
    // The same model with no `registerModel`, to prove the widening did not buy a discovery that
    // judges nothing: a satellite model nobody registers has to be red for the same reason sol's is.
    const { kernel, satellite, drop } = satelliteTrees(
      SATELLITE_MODEL.replace('registerModel(TenantMetric)\n', '')
    )
    try {
      const unregistered = run(satellite, kernel)
      say(
        "an unregistered satellite model is red, so the wider subject carries rule 3 with it",
        unregistered.source.some((v) => v.includes('never reaches `registerModel`')),
        JSON.stringify(unregistered.source)
      )
    } finally {
      drop()
    }
  }

  // --- rule 5: a satellite never declares the central plane -------------------------------------
  const CENTRAL_MODEL = `
import { BaseModel } from '@adonisjs/lucid/orm'
export class SessionLedger extends BaseModel {
  static plane = 'central' as const
}
registerModel(SessionLedger)
`
  {
    const { kernel, satellite, drop } = satelliteTrees(CENTRAL_MODEL)
    try {
      const red = run(satellite, kernel)
      say(
        'rule 5: a satellite declaring the central plane is red',
        red.source.some((v) => v.includes("declares `plane = 'central'`")),
        JSON.stringify(red.source)
      )
    } finally {
      drop()
    }
  }
  {
    // THE NULL ARM, and it is the half that keeps rule 5 from being a rule about a plane rather
    // than about a package: the same declaration in the kernel is correct and has to stay green.
    const { kernel, satellite, drop } = satelliteTrees(CENTRAL_MODEL, '{"name":"not-a-satellite"}')
    try {
      const green = run(satellite, kernel)
      say(
        'rule 5 null arm: the same declaration in a package with no lasagnaSatellite is clean',
        green.source.length === 0 && green.models.length === 1,
        JSON.stringify(green.source)
      )
      say('and isSatellite says so', green.satellite === false)
    } finally {
      drop()
    }
  }

  // --- the workspace expansion ------------------------------------------------------------------
  {
    const repo = mkdtempSync(join(tmpdir(), 'model-decl-ws-'))
    mkdirSync(join(repo, 'packages/a'), { recursive: true })
    mkdirSync(join(repo, 'packages/b'), { recursive: true })
    mkdirSync(join(repo, 'packages/not-a-package'), { recursive: true })
    writeFileSync(join(repo, 'package.json'), '{"workspaces":["packages/*"]}')
    writeFileSync(join(repo, 'packages/a/package.json'), '{"name":"a"}')
    writeFileSync(join(repo, 'packages/b/package.json'), '{"name":"b"}')
    const expanded = workspacePackages(repo)
    say(
      'the workspace expansion finds the packages off the disk and skips a directory with no manifest',
      expanded.packages.join(',') === 'packages/a,packages/b' && expanded.unexpandable.length === 0,
      JSON.stringify(expanded)
    )
    writeFileSync(join(repo, 'package.json'), '{"workspaces":["packages/*/src"]}')
    const refused = workspacePackages(repo)
    say(
      'a pattern it cannot expand is reported rather than quietly judged smaller',
      refused.packages.length === 0 && refused.unexpandable.join(',') === 'packages/*/src',
      JSON.stringify(refused)
    )
    rmSync(repo, { recursive: true, force: true })
  }

  // --- the kernel's directory does not depend on the caller's CWD ------------------------------
  // THIS CASE EXISTS BECAUSE A SPEC FOUND THE DEFECT AND THIS SUITE DID NOT. The shim table's
  // default was `packages/sol`, a path relative to the repository root, which is where every run in
  // `npm run check` starts, so it was right on the only run anybody makes and wrong for
  // `isolation_protected_set.spec.ts`, which calls `run('.')` with the CWD inside the package: the
  // table came back empty, nothing was discovered, and ISO-05's comparison reported drift. See
  // {@link KERNEL_DIR}. A spawn from another directory is what holds it, because every other case
  // in this file runs from wherever the suite was started.
  {
    const elsewhere = spawnSync(
      process.execPath,
      [
        '--input-type=module',
        '-e',
        `const m = await import(${JSON.stringify(pathToFileURL(fileURLToPath(import.meta.url)).href)})\n` +
          `const r = m.run('.')\n` +
          `console.log(JSON.stringify({ models: r.models.length, shims: r.shims.size }))`,
      ],
      { cwd: join(import.meta.dirname, '..', KERNEL_PACKAGE), encoding: 'utf8' }
    )
    let read
    try {
      read = JSON.parse(`${elsewhere.stdout}`.trim())
    } catch {
      read = undefined
    }
    say(
      "run('.') from inside the kernel package finds its shims, so the default is not CWD-relative",
      read !== undefined && read.shims > 0 && read.models > 0,
      `${elsewhere.stdout}${elsewhere.stderr}`
    )
  }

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
  say(
    'spawn: the bare run judges every workspace package and says how many',
    /declarations hold over \d+ package\(s\)/.test(realRun.out) &&
      ['packages/sol', 'packages/metrics', 'packages/quotas', 'packages/compliance'].every((p) =>
        realRun.out.includes(`${p}: `)
      ),
    realRun.out.slice(-600)
  )
  say(
    "spawn: rule 5 ran over the satellites and printed NOT RUN for the kernel's own package",
    /rule 5 {2}a satellite never declares the central plane: ran over/.test(realRun.out) &&
      /rule 5 {2}a satellite never declares the central plane: NOT RUN/.test(realRun.out),
    realRun.out.slice(0, 900)
  )

  // --- the real package -------------------------------------------------------------------------
  const real = run(KERNEL_PACKAGE)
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
