/**
 * CTR-01's scan: sol declares no runtime dependencies, and nothing reaches a package it did not declare.
 *
 * `12-contracts.md`'s CTR-01 asks for two things and `anchor-debt.json` has carried both as debt
 * since the bundle was written: a spec asserting `dependencies` is empty, and this scan "extended to
 * the optional peers", with one rule added on 2026-09-15 for CTR-02's mutant. The spec is
 * `tests/@architecture/boundaries/no_runtime_dependencies.spec.ts` and lands with this file.
 *
 * WHY THE SPECIFIERS COME OFF THE PARSE TREE AND NEVER OFF A GREP, which is the first thing to know
 * before editing any rule here. Three files in this package name a third-party package in PROSE on
 * purpose: `contracts/tracer.ts` and `observability/resilience.ts` explain why `@opentelemetry/api`
 * is absent, and `contracts/breaker.ts` and `adapters/breaker_opossum.ts` explain what `opossum`
 * does and does not do underneath. A text match would report every one of them, and the repair a
 * reader would reach for is deleting the explanation. `check-backoffice-sweeps.mjs`'s rule 4 and
 * `check-departed-relations.mjs` both record the same lesson, the second after its first reader
 * matched a quote on both sides and went blind to the interpolated form every migration uses.
 *
 * THE SIX RULES.
 *   1. `dependencies` IS EMPTY. CTR-01's statement, read off the manifest rather than off a list of
 *      forbidden names, so a library nobody thought of is covered.
 *   2. EVERY DECLARED PEER IS ALSO A devDependency. Without this an optional peer can be declared
 *      and never installed here, so the suite exercises only the degraded path and the real one is
 *      never run by anything. That is how a two-posture contract comes to have one tested posture.
 *   3. THE OPTIONAL SET IS COHERENT, AND luxon IS NOT IN IT. Every `peerDependenciesMeta` row names
 *      a declared peer, and `luxon` carrying an `optional` row is a violation with CTR-03 named:
 *      `types/contracts.ts` declares `createdAt: DateTime`, so the compiler enforces that dependency
 *      whatever the manifest says, and `@adonisjs/lucid` itself declares luxon a required peer.
 *   4. NO UNDECLARED SPECIFIER under `packages/sol/src`. A specifier that is not a Node builtin, not
 *      relative and not a declared peer is a violation, which is the rule that catches an import
 *      that never reaches a signature and so can never show up in a golden.
 *   5. THE `@opentelemetry/api` LITERAL IS A VIOLATION ANYWHERE under that source, declared or not.
 *      Added for CTR-02's mutant, because declaring the package a peer would otherwise satisfy rule
 *      4 and the tracer's whole correction is that sol imports it nowhere.
 *   6. AN OPTIONAL PEER IS REACHED ONLY BY A LAZY `import()` CARRYING A `.catch`, AND ONLY FROM
 *      `src/adapters/`. This is CTR-02's statement given a reader, and it closed a gap this wave
 *      left open for one commit: on 2026-11-10 the breaker landed its adapter, and turning its
 *      `import('opossum')` into a static top-level import left the typecheck clean, the suite clean
 *      and every one of the nineteen goldens byte-identical, because the package is installed on
 *      this machine and the type position does not move. Rule 4 cannot see it either, since the
 *      package IS declared. A type-only import is allowed anywhere, because the compiler erases it
 *      and no runtime edge survives. The exceptions are declared in {@link LAZY_EXCEPTIONS} with a
 *      reason and held in BOTH directions, so a row naming a site that no longer imports that
 *      package is a violation too.
 *
 * WHAT THIS SCAN CANNOT DO, said rather than implied. It reads import SPECIFIERS, so it cannot see a
 * package reached through a computed specifier, `import(someVariable)`, and it does not try: the
 * rule would need dataflow and the honest answer is that a module written that way is outside what
 * this gate judges. It also cannot tell whether a `.catch` handler does something sensible, only
 * that one is attached; what the handler must RETURN is the adapter's business and the contract
 * spec's.
 *
 * Run:   node scripts/check-peer-ranges.mjs
 * Suite: node scripts/check-peer-ranges.mjs --self-test
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { builtinModules } from 'node:module'
import { join, relative, sep } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..')
const PKG = 'packages/sol'
const SRC = `${PKG}/src`
const MANIFEST = `${PKG}/package.json`
const ADAPTERS = 'src/adapters/'
const FORBIDDEN_LITERAL = '@opentelemetry/api'

/** Peers that must never be marked optional, with the invariant that keeps them required. */
const REQUIRED_PEERS = {
  luxon: 'CTR-03. `types/contracts.ts` declares `createdAt: DateTime`, so the compiler enforces it whatever the manifest says, and `@adonisjs/lucid` declares luxon a required peer of its own.',
}

/**
 * Sites allowed to reach an optional peer outside an adapter's lazy `.catch` import.
 *
 * Keyed `<path under packages/sol>|<package>`. Held in both directions by rule 6: a row whose site
 * no longer imports that package is a violation, because an exemption pointing at nothing excuses
 * nothing and the next module to take that path inherits it. That is the same footing rule 3 of
 * `check-no-raw-transaction.mjs` stands on, which caught exactly that on 2026-11-10.
 */
/**
 * `@adonisjs/queue` is optional for the PACKAGE and required for the `/jobs` ENTRY, which rule 6
 * measured on its first real run and no document in this bundle had written down.
 *
 * Four modules do `class X extends Job<...>`, and a base class cannot arrive through a lazy import:
 * the class declaration needs it at module evaluation, so there is no shape of this code in which
 * the import is deferred. That is not a defect to repair, it is what those modules ARE. The
 * consequence is the part worth stating, because it is a fact about what a host gets: with the peer
 * absent, every other entry works and `/jobs` cannot be loaded at all. `peerDependenciesMeta` has
 * no way to say "optional for the package, required for one entry", so this is where it is said.
 */
const JOBS_ENTRY_NEEDS_IT =
  'Extends `Job` from `@adonisjs/queue`, which is a BASE CLASS and therefore needed at module ' +
  'evaluation: there is no lazy shape for it. `@adonisjs/queue` is optional for the package and ' +
  'required for the `/jobs` entry, so a host without it loses this entry and keeps every other ' +
  'one. Nothing in `peerDependenciesMeta` can express that, which is why it is declared here.'

const LAZY_EXCEPTIONS = {
  'src/boot/queue_wiring.ts|@adonisjs/queue':
    "The framework's own queue package, reached to register sol's jobs with its Locator so a " +
    'dispatched job does not dead-letter at the worker. It is not a library behind a CTR-02 ' +
    'contract and has no adapter: there is nothing to put in front of it, because what sol wants ' +
    'from it is a side effect on ITS registry and not a service sol re-exposes. The import sits in ' +
    'a try/catch whose failure path warns through `warnWhenBooted`, which is handled absence in a ' +
    'shape rule 6 deliberately cannot read, and the installer is the one place a host without the ' +
    'package must still boot cleanly.',
  'src/jobs/install_tenant.ts|@adonisjs/queue': JOBS_ENTRY_NEEDS_IT,
  'src/jobs/uninstall_tenant.ts|@adonisjs/queue': JOBS_ENTRY_NEEDS_IT,
  'src/jobs/unpublished/tenant_job.ts|@adonisjs/queue': JOBS_ENTRY_NEEDS_IT,
  'src/jobs/unpublished/tenant_scheduler_tick_job.ts|@adonisjs/queue': JOBS_ENTRY_NEEDS_IT,
}

/** Every `.ts` file under a directory, recursively. */
export function walk(dir, root = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, root, out)
    else if (entry.name.endsWith('.ts')) out.push(relative(root, full).split(sep).join('/'))
  }
  return out
}

/** The package a specifier names, or null when it names no package. */
export function packageOf(specifier) {
  if (specifier.startsWith('.') || specifier.startsWith('/')) return null
  if (specifier.startsWith('node:')) return null
  const parts = specifier.split('/')
  const name = specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]
  if (builtinModules.includes(name)) return null
  return name
}

/**
 * Every import site in one TypeScript source, off the parse tree.
 *
 * `kind` is `static`, `type` or `dynamic`. For a dynamic one, `caught` says whether a `.catch` is
 * attached to the import expression itself, which is the shape CTR-02's statement names.
 */
export function importsOf(path, source) {
  const sites = []
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

  const record = (specifier, kind, caught, node) => {
    const pkg = packageOf(specifier)
    if (pkg === null) return
    const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
    sites.push({ path, specifier, package: pkg, kind, caught, line })
  }

  const visit = (node) => {
    // `import x from 'y'`, `import type x from 'y'`, `export ... from 'y'`
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const typeOnly = node.importClause?.isTypeOnly === true
      record(node.moduleSpecifier.text, typeOnly ? 'type' : 'static', false, node)
    } else if (ts.isExportDeclaration(node) && node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
      record(node.moduleSpecifier.text, node.isTypeOnly ? 'type' : 'static', false, node)
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      // `import('y').Thing` in a type position, which is erased.
      record(node.argument.literal.text, 'type', false, node)
    } else if (
      ts.isCallExpression(node) &&
      node.expression.kind === ts.SyntaxKind.ImportKeyword &&
      node.arguments.length > 0 &&
      ts.isStringLiteral(node.arguments[0])
    ) {
      // Walk out through any chain attached to the import call and ask whether a `.catch` is on it.
      // `import('x').then(...).catch(...)` counts, which is the breaker's and the queue's shape, and
      // so does `import('x').catch(...)`, which is the cache's.
      let caught = false
      let cursor = node
      while (
        cursor.parent &&
        ts.isPropertyAccessExpression(cursor.parent) &&
        cursor.parent.expression === cursor
      ) {
        if (cursor.parent.name.text === 'catch') caught = true
        const call = cursor.parent.parent
        if (!call || !ts.isCallExpression(call)) break
        cursor = call
      }
      record(node.arguments[0].text, 'dynamic', caught, node)
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return sites
}

// @sol-invariant CTR-01 scan
// CTR-01's scan. The span is all six rules, because the invariant is one claim with two halves that
// only hold together: "sol declares no runtime dependencies" is worth nothing if the source can
// still reach a package the manifest does not declare, and the declaration half is worth nothing if
// an optional peer is reached in a way that makes it mandatory in practice. Rule 6 is the one that
// closed a measured gap rather than a predicted one, so a change to it should move this fragment.
/** Rules 1 to 3, over the manifest alone. */
export function checkManifest(manifest, required = REQUIRED_PEERS) {
  const v = []
  const deps = manifest.dependencies ?? {}
  const peers = manifest.peerDependencies ?? {}
  const dev = manifest.devDependencies ?? {}
  const meta = manifest.peerDependenciesMeta ?? {}

  // Rule 1
  const names = Object.keys(deps)
  if (names.length > 0) {
    v.push(
      `rule 1  CTR-01: \`dependencies\` must be {} and declares ${names.length}: ${names.join(', ')}. ` +
        `A runtime dependency is a package every host installs whether it uses that feature or not`
    )
  }

  // Rule 2
  for (const name of Object.keys(peers)) {
    if (!(name in dev)) {
      v.push(
        `rule 2  peer \`${name}\` is not a devDependency, so nothing in this repository installs it ` +
          `and no case can exercise the path that uses it. A contract with two postures needs both run`
      )
    }
  }

  // Rule 3
  for (const name of Object.keys(meta)) {
    if (!(name in peers)) {
      v.push(`rule 3  peerDependenciesMeta names \`${name}\`, which is not a declared peer`)
    }
  }
  for (const [name, why] of Object.entries(required)) {
    if (meta[name]?.optional === true) {
      v.push(`rule 3  peer \`${name}\` is marked optional and must not be. ${why}`)
    }
  }
  return v
}

/** Rules 4 to 6, over the source. */
export function checkSource(files, manifest, exceptions = LAZY_EXCEPTIONS) {
  const v = []
  const peers = manifest.peerDependencies ?? {}
  const meta = manifest.peerDependenciesMeta ?? {}
  const optional = new Set(Object.keys(meta).filter((n) => meta[n]?.optional === true))
  const usedExceptions = new Set()
  let siteCount = 0

  for (const [path, source] of files) {
    for (const site of importsOf(path, source)) {
      siteCount++

      // Rule 5, before rule 4, because this one does not care whether it is declared.
      if (site.specifier === FORBIDDEN_LITERAL || site.package === FORBIDDEN_LITERAL) {
        v.push(
          `rule 5  ${path}:${site.line} names \`${FORBIDDEN_LITERAL}\`, which no file under sol's ` +
            `source may import at all. CTR-02's tracer publishes on \`node:diagnostics_channel\` and ` +
            `there is no version of that correction in which this specifier appears`
        )
        continue
      }

      // Rule 4
      if (!(site.package in peers)) {
        v.push(
          `rule 4  ${path}:${site.line} imports \`${site.specifier}\` and \`${site.package}\` is not ` +
            `a declared peer. An import that never reaches a signature shows up in no golden, so ` +
            `this is the only rule that can see it`
        )
        continue
      }

      // Rule 6
      if (!optional.has(site.package)) continue
      const key = `${path}|${site.package}`
      if (site.kind === 'type') continue
      const inAdapter = path.startsWith(ADAPTERS)
      if (site.kind === 'dynamic' && site.caught && inAdapter) continue
      if (key in exceptions) {
        usedExceptions.add(key)
        continue
      }
      const reason =
        site.kind === 'static'
          ? 'a STATIC import, so a host without the package fails to load this module and the ' +
            '`.catch(() => null)` the contract promises never runs'
          : !site.caught
            ? 'a lazy import with no `.catch` attached, so an absent package rejects into whatever ' +
              'awaited it rather than degrading to the declared posture'
            : `a lazy import outside \`${ADAPTERS}\`, and CTR-02 puts the only file naming a library there`
      v.push(
        `rule 6  ${path}:${site.line} reaches the optional peer \`${site.package}\` through ${reason}. ` +
          `Declare it in LAZY_EXCEPTIONS with a reason, or move it behind the contract's adapter`
      )
    }
  }

  // Rule 6, the other direction.
  for (const key of Object.keys(exceptions)) {
    if (usedExceptions.has(key)) continue
    const [path, pkg] = key.split('|')
    v.push(
      `rule 6  LAZY_EXCEPTIONS admits ${path} reaching \`${pkg}\` and it does not import it. An ` +
        `exemption pointing at nothing excuses nothing, and the next module to take that path inherits it`
    )
  }

  return { violations: v, siteCount, optional: [...optional].sort() }
}
// @sol-invariant-end CTR-01

function main() {
  const manifest = JSON.parse(readFileSync(join(ROOT, MANIFEST), 'utf8'))
  const srcDir = join(ROOT, SRC)
  let files
  try {
    statSync(srcDir)
    files = new Map(
      walk(srcDir).map((rel) => [`src/${rel}`, readFileSync(join(srcDir, rel), 'utf8')])
    )
  } catch {
    console.error(`check-peer-ranges: ${SRC} is not there, so there is nothing to judge`)
    process.exit(2)
  }

  const violations = [...checkManifest(manifest), ...checkSource(files, manifest).violations]
  const { siteCount, optional } = checkSource(files, manifest)

  console.log(
    `${PKG}: ${Object.keys(manifest.dependencies ?? {}).length} runtime dependency(ies), ` +
      `${Object.keys(manifest.peerDependencies ?? {}).length} peer(s) of which ${optional.length} optional ` +
      `(${optional.join(', ')}), ${siteCount} third-party import site(s) over ${files.size} file(s), ` +
      `${Object.keys(LAZY_EXCEPTIONS).length} declared exception(s)`
  )
  for (const line of violations) console.log(`VIOLACION  ${line}`)
  if (violations.length > 0) {
    console.log(`check-peer-ranges: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log("check-peer-ranges: CTR-01 holds, and every optional peer is behind its adapter's lazy import")
}

// ---------------------------------------------------------------------------------------------
// The suite. Pure over its inputs, so each case plants a violation against a patched input rather
// than against the filesystem, which is `19-verification.md`'s VRF-02.
// ---------------------------------------------------------------------------------------------

const BASE_MANIFEST = {
  dependencies: {},
  peerDependencies: {
    '@adonisjs/core': '^7.0.0',
    bentocache: '^1.0.0',
    luxon: '^3.0.0',
    opossum: '^9.0.0',
  },
  devDependencies: {
    '@adonisjs/core': '^7.0.0',
    bentocache: '^1.0.0',
    luxon: '^3.0.0',
    opossum: '^9.0.0',
  },
  peerDependenciesMeta: { bentocache: { optional: true }, opossum: { optional: true } },
}

function selfTest() {
  let passed = 0
  let failed = 0
  const check = (name, condition) => {
    if (condition) passed++
    else {
      failed++
      console.log(`FALLO  ${name}`)
    }
  }
  const clone = (o) => JSON.parse(JSON.stringify(o))
  const fires = (violations, rule) => violations.some((x) => x.startsWith(rule))

  // --- packageOf ------------------------------------------------------------------------------
  check('packageOf: relative is no package', packageOf('../x.js') === null)
  check('packageOf: absolute is no package', packageOf('/x.js') === null)
  check('packageOf: node: prefix is a builtin', packageOf('node:fs') === null)
  check('packageOf: bare builtin is a builtin', packageOf('fs') === null)
  check('packageOf: bare package', packageOf('opossum') === 'opossum')
  check('packageOf: subpath', packageOf('bentocache/drivers/redis') === 'bentocache')
  check('packageOf: scoped', packageOf('@adonisjs/core') === '@adonisjs/core')
  check('packageOf: scoped subpath', packageOf('@adonisjs/core/services/app') === '@adonisjs/core')

  // --- importsOf ------------------------------------------------------------------------------
  const sites = (src) => importsOf('src/x.ts', src)
  check('importsOf: static import', sites("import x from 'opossum'")[0]?.kind === 'static')
  check('importsOf: type import', sites("import type x from 'opossum'")[0]?.kind === 'type')
  check(
    'importsOf: inline type import is still a static declaration',
    sites("import { type A } from 'opossum'")[0]?.kind === 'static'
  )
  check('importsOf: export from', sites("export * from 'opossum'")[0]?.kind === 'static')
  check(
    'importsOf: export type from is type-only',
    sites("export type { A } from 'opossum'")[0]?.kind === 'type'
  )
  check(
    'importsOf: import type node is erased',
    sites('type A = import("opossum").Thing')[0]?.kind === 'type'
  )
  check('importsOf: bare dynamic', sites("await import('opossum')")[0]?.kind === 'dynamic')
  check('importsOf: bare dynamic is uncaught', sites("await import('opossum')")[0]?.caught === false)
  check(
    'importsOf: catch directly on the import',
    sites("import('opossum').catch(() => null)")[0]?.caught === true
  )
  check(
    'importsOf: catch after a then',
    sites("import('opossum').then((m) => m.default).catch(() => null)")[0]?.caught === true
  )
  check(
    'importsOf: then without catch is uncaught',
    sites("import('opossum').then((m) => m.default)")[0]?.caught === false
  )
  check('importsOf: relative imports are skipped', sites("import x from '../y.js'").length === 0)
  check('importsOf: builtins are skipped', sites("import fs from 'node:fs'").length === 0)
  check(
    'importsOf: a package named in prose only is invisible',
    sites('/** this file does not import @opentelemetry/api and says so */').length === 0
  )
  check(
    'importsOf: a commented-out import is invisible',
    sites("// import x from 'opossum'").length === 0
  )
  check('importsOf: line numbers are 1-based', sites("\n\nimport x from 'opossum'")[0]?.line === 3)

  // --- rule 1 ---------------------------------------------------------------------------------
  check('rule 1: an empty dependencies object passes', !fires(checkManifest(BASE_MANIFEST), 'rule 1'))
  const withDep = clone(BASE_MANIFEST)
  withDep.dependencies = { luxon: '^3.0.0' }
  check('rule 1: one runtime dependency fires', fires(checkManifest(withDep), 'rule 1'))
  const withTypesDep = clone(BASE_MANIFEST)
  withTypesDep.dependencies = { '@types/luxon': '^3.0.0' }
  check(
    'rule 1: a types-only runtime dependency fires too, because the rule reads the object',
    fires(checkManifest(withTypesDep), 'rule 1')
  )
  const noDeps = clone(BASE_MANIFEST)
  delete noDeps.dependencies
  check('rule 1: an absent dependencies key is empty', !fires(checkManifest(noDeps), 'rule 1'))

  // --- rule 2 ---------------------------------------------------------------------------------
  check('rule 2: every peer is a devDependency', !fires(checkManifest(BASE_MANIFEST), 'rule 2'))
  const peerNotInstalled = clone(BASE_MANIFEST)
  delete peerNotInstalled.devDependencies.opossum
  check('rule 2: a peer nothing installs fires', fires(checkManifest(peerNotInstalled), 'rule 2'))
  const extraDev = clone(BASE_MANIFEST)
  extraDev.devDependencies.c8 = '^10.0.0'
  check(
    'rule 2: a devDependency that is not a peer is fine, since test tooling is not a peer',
    !fires(checkManifest(extraDev), 'rule 2')
  )

  // --- rule 3 ---------------------------------------------------------------------------------
  check('rule 3: a coherent optional set passes', !fires(checkManifest(BASE_MANIFEST), 'rule 3'))
  const metaStranger = clone(BASE_MANIFEST)
  metaStranger.peerDependenciesMeta.bullmq = { optional: true }
  check('rule 3: a meta row for a non-peer fires', fires(checkManifest(metaStranger), 'rule 3'))
  const luxonOptional = clone(BASE_MANIFEST)
  luxonOptional.peerDependenciesMeta.luxon = { optional: true }
  check('rule 3: luxon marked optional fires with CTR-03 named', fires(checkManifest(luxonOptional), 'rule 3'))
  check(
    'rule 3: and the message says why luxon stays required',
    checkManifest(luxonOptional).some((x) => x.includes('CTR-03'))
  )
  const luxonNotOptional = clone(BASE_MANIFEST)
  luxonNotOptional.peerDependenciesMeta.luxon = { optional: false }
  check(
    'rule 3: an explicit optional:false on luxon is not a violation',
    !fires(checkManifest(luxonNotOptional), 'rule 3')
  )

  // --- rule 4 ---------------------------------------------------------------------------------
  const srcOk = new Map([
    ['src/adapters/breaker_opossum.ts', "import type X from 'opossum'\nconst l = () => import('opossum').catch(() => null)"],
  ])
  check('rule 4: a declared peer passes', !fires(checkSource(srcOk, BASE_MANIFEST, {}).violations, 'rule 4'))
  const srcUndeclared = new Map([['src/x.ts', "import x from 'left-pad'"]])
  check(
    'rule 4: an undeclared specifier fires',
    fires(checkSource(srcUndeclared, BASE_MANIFEST, {}).violations, 'rule 4')
  )
  const srcUndeclaredType = new Map([['src/x.ts', "import type x from 'left-pad'"]])
  check(
    'rule 4: an undeclared specifier fires even type-only, because the package must still resolve to build',
    fires(checkSource(srcUndeclaredType, BASE_MANIFEST, {}).violations, 'rule 4')
  )
  const srcBuiltin = new Map([['src/x.ts', "import fs from 'node:fs'\nimport path from 'path'"]])
  check(
    'rule 4: builtins are not undeclared',
    !fires(checkSource(srcBuiltin, BASE_MANIFEST, {}).violations, 'rule 4')
  )

  // --- rule 5 ---------------------------------------------------------------------------------
  const srcOtel = new Map([['src/x.ts', "import { trace } from '@opentelemetry/api'"]])
  check(
    'rule 5: the forbidden literal fires',
    fires(checkSource(srcOtel, BASE_MANIFEST, {}).violations, 'rule 5')
  )
  const otelDeclared = clone(BASE_MANIFEST)
  otelDeclared.peerDependencies['@opentelemetry/api'] = '^1.0.0'
  otelDeclared.devDependencies['@opentelemetry/api'] = '^1.0.0'
  check(
    'rule 5: declaring it as a peer does NOT satisfy the rule, which is why rule 5 exists',
    fires(checkSource(srcOtel, otelDeclared, {}).violations, 'rule 5')
  )
  const srcOtelType = new Map([['src/x.ts', "import type { Span } from '@opentelemetry/api'"]])
  check(
    'rule 5: a type-only import of it fires too',
    fires(checkSource(srcOtelType, BASE_MANIFEST, {}).violations, 'rule 5')
  )
  const srcOtelSub = new Map([['src/x.ts', "await import('@opentelemetry/api/experimental')"]])
  check(
    'rule 5: a subpath of it fires',
    fires(checkSource(srcOtelSub, BASE_MANIFEST, {}).violations, 'rule 5')
  )
  const srcOtelProse = new Map([['src/x.ts', '/** sol imports @opentelemetry/api nowhere. */']])
  check(
    'rule 5: naming it in prose does not fire, which is the whole reason this reads the AST',
    checkSource(srcOtelProse, BASE_MANIFEST, {}).violations.length === 0
  )

  // --- rule 6 ---------------------------------------------------------------------------------
  const lazyGood = new Map([
    ['src/adapters/breaker_opossum.ts', "const l = () => import('opossum').catch(() => null)"],
  ])
  check('rule 6: a caught lazy import in an adapter passes', !fires(checkSource(lazyGood, BASE_MANIFEST, {}).violations, 'rule 6'))
  const lazyChain = new Map([
    ['src/adapters/breaker_opossum.ts', "const l = () => import('opossum').then((m) => m.default).catch(() => null)"],
  ])
  check(
    'rule 6: a catch after a then passes',
    !fires(checkSource(lazyChain, BASE_MANIFEST, {}).violations, 'rule 6')
  )
  const staticInAdapter = new Map([['src/adapters/breaker_opossum.ts', "import CB from 'opossum'"]])
  check(
    'rule 6: A STATIC IMPORT IN THE ADAPTER FIRES, which is the gap this rule was written to close',
    fires(checkSource(staticInAdapter, BASE_MANIFEST, {}).violations, 'rule 6')
  )
  check(
    'rule 6: and the message says a host without the package cannot even load the module',
    checkSource(staticInAdapter, BASE_MANIFEST, {}).violations.some((x) => x.includes('STATIC'))
  )
  const typeInAdapter = new Map([['src/adapters/breaker_opossum.ts', "import type CB from 'opossum'"]])
  check(
    'rule 6: a type-only import is allowed, because the compiler erases it',
    !fires(checkSource(typeInAdapter, BASE_MANIFEST, {}).violations, 'rule 6')
  )
  const uncaught = new Map([['src/adapters/breaker_opossum.ts', "const l = () => import('opossum')"]])
  check(
    'rule 6: a lazy import with no catch fires',
    fires(checkSource(uncaught, BASE_MANIFEST, {}).violations, 'rule 6')
  )
  const outsideAdapter = new Map([['src/observability/x.ts', "const l = () => import('opossum').catch(() => null)"]])
  check(
    'rule 6: a caught lazy import OUTSIDE an adapter fires',
    fires(checkSource(outsideAdapter, BASE_MANIFEST, {}).violations, 'rule 6')
  )
  const requiredPeerAnywhere = new Map([['src/x.ts', "import app from '@adonisjs/core'"]])
  check(
    'rule 6: a REQUIRED peer may be imported statically anywhere, since a host always has it',
    !fires(checkSource(requiredPeerAnywhere, BASE_MANIFEST, {}).violations, 'rule 6')
  )
  const excepted = new Map([['src/boot/w.ts', "await import('bentocache')"]])
  check(
    'rule 6: a declared exception passes',
    !fires(checkSource(excepted, BASE_MANIFEST, { 'src/boot/w.ts|bentocache': 'why' }).violations, 'rule 6')
  )
  check(
    'rule 6: a stale exception fires, so the list only shrinks',
    fires(
      checkSource(new Map([['src/x.ts', 'export const a = 1']]), BASE_MANIFEST, {
        'src/boot/w.ts|bentocache': 'why',
      }).violations,
      'rule 6'
    )
  )
  const subpathLazy = new Map([
    ['src/adapters/cache_bentocache.ts', "const l = () => import('bentocache/drivers/redis').catch(() => null)"],
  ])
  check(
    'rule 6: a subpath of an optional peer is judged as that peer',
    !fires(checkSource(subpathLazy, BASE_MANIFEST, {}).violations, 'rule 6')
  )
  const subpathStatic = new Map([
    ['src/adapters/cache_bentocache.ts', "import { redisDriver } from 'bentocache/drivers/redis'"],
  ])
  check(
    'rule 6: and a STATIC subpath import fires, which is how a driver entry point sneaks a hard edge back',
    fires(checkSource(subpathStatic, BASE_MANIFEST, {}).violations, 'rule 6')
  )

  // --- the counters --------------------------------------------------------------------------
  const counted = checkSource(
    new Map([['src/adapters/a.ts', "import type X from 'opossum'\nimport app from '@adonisjs/core'"]]),
    BASE_MANIFEST,
    {}
  )
  check('counters: every third-party site is counted', counted.siteCount === 2)
  check('counters: the optional set is reported sorted', counted.optional.join(',') === 'bentocache,opossum')

  console.log(`check-peer-ranges --self-test: ${passed + failed} case(s), ${passed} passed, ${failed} failed`)
  return failed === 0
}

// Guarded: importing this module must not run a scan. Node 24.2.0 is where `import.meta.main`
// begins to exist; below it the global is `undefined`, every guard reads false and the script exits
// 0 having examined nothing, which is how 33 of them were silent no-ops under an `engines.node` that
// still said `>=24.0.0`. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  else main()
}
