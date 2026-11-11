/**
 * CTR-06's scan: an extension surface does not hand-roll its own admission check.
 *
 * WHAT THIS GATE SHIPS AND WHAT IT DOES NOT, and the reason is a premise of CTR-06 that is FALSE
 * against this tree. That block opens with "Today `assertRegistrable` appears in no barrel and no
 * golden, so a satellite authoring the extension surface the standard asks it to author cannot name
 * the check its first-party siblings share. Making it nameable is the whole of demand 47". Measured
 * on 2026-11-11: `assertRegistrable` IS in the golden, at `etc/sol.sdk.api.md:123`, as a protected
 * member of the published `ExtensionRegistry`. That sentence was true of the package sol replaces,
 * where the base class sat at `services/extension_registry.ts` and published nothing; wave 2's carry
 * published the base class from `/sdk`, and demand 47's "nameable" half came with it. So the part of
 * CTR-06 that is still unmet is the OTHER half, which its own altitude field states: "It also
 * replaces `protected` as the boundary, which is the weaker half of today's shape: a subclass can
 * override `register` and never call the check, and nothing observes that." This gate is that
 * observation. `defineExtensionRegistry` and the `RegisteredExtension` brand are NOT here, because
 * the reachability argument CTR-06 gives for them is that sol's own registries become the factory's
 * first consumers on the landing commit, and that is a conversion of seven first-party registries
 * resting on a premise this run falsified; it is a decision and not a scan.
 *
 * THE PREDICATE IS NARROW ON PURPOSE AND CTR-06 SAYS WHY. An earlier revision of that block proposed
 * "a class with a `register` method", which is unusable: every AdonisJS service provider in the tree
 * declares `register`, three of them named by anchor in `00-foundation.md` section 3, so the rule
 * would be red from birth against unrelated code and switched off or exempted within a week, which
 * is the outcome `21-demand-coverage.md` records for exactly that shape. So the predicate is
 * structural: an exported class that keeps its OWN map and has a method that WRITES into it under a
 * name, and that does not route through the shared admission check.
 *
 * ROUTING THROUGH THE CHECK means one of two things, both read off the parse tree. The class extends
 * `ExtensionRegistry`, which is the published base whose `assertRegistrable` runs the four uniform
 * checks; or it calls `assertRegistrable` itself. Extending is what sol's seven registries do today.
 *
 * THE FALSE-POSITIVE CLASS IS DECLARED HERE RATHER THAN DISCOVERED LATER, in the way `03-abi.md`'s
 * ABI-04 declares its own. A cache, an index or a pool keyed by a name is the same shape from
 * outside as an extension surface, and nothing in the source distinguishes them, because the
 * difference is what the map is FOR. The escape is a one-line marker in the file,
 * `@sol-not-an-extension-surface`, followed by the reason, which is reviewable in a diff and which
 * this gate requires to carry text rather than stand alone. Held in both directions: a marker in a
 * file the predicate does not flag is a violation too, so the list of escapes only shrinks.
 *
 * WHAT IT CANNOT DO. It cannot tell a surface that calls the check and then ignores its answer, and
 * it cannot see a registry whose storage is not a `Map` field, an object literal index for instance.
 * It is also inert against a consumer that is not a workspace sibling, which is the greenfield
 * question section 7 of `12-contracts.md` names for all five of that document's new scans.
 *
 * Run:   node scripts/check-extension-registries.mjs
 * Suite: node scripts/check-extension-registries.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..')
const PACKAGES = 'packages'

/** The published base whose `assertRegistrable` is the shared admission check. */
const BASE = 'ExtensionRegistry'
const CHECK = 'assertRegistrable'

/** The one-line escape for a name-keyed map that is not an extension surface. */
const MARKER = '@sol-not-an-extension-surface'

/**
 * How many routed surfaces this gate must find, held as a floor because the subject is DERIVED.
 *
 * The seven are `AuditLogDestinationRegistry`, `TenantResolverRegistry`, `IsolationDriverRegistry`,
 * `AuthorizerRegistry`, `CapabilityRegistry`, `TenantMiddlewareRegistry` and `BootstrapperRegistry`,
 * which is exactly the count `12-contracts.md`'s CTR-06 predicted sol would write fresh.
 *
 * THIS EXISTS BECAUSE THE GATE WAS GREEN OVER NOTHING ON ITS FIRST RUN. The predicate looked for a
 * class declaring its own `Map` and writing into it, and sol's registries declare no map: `entries`
 * is `protected readonly` on the published base. So zero subjects were examined and the run printed
 * that every surface routes through the check. A rule whose subject is derived needs a count held
 * against a number, or a rename, a refactor or a bad predicate turns it off in silence. Rule 10 of
 * `check-rls-probe-choke.mjs` carries `CONNECT_FLOOR` for the same reason.
 *
 * It is a FLOOR and not an equality, because a new first-party registry is a normal thing to add and
 * should not have to edit this gate; what must never happen is the number going DOWN without
 * somebody saying so.
 */
const SURFACE_FLOOR = 7

const SKIP_DIRS = new Set(['node_modules', 'build', 'coverage', 'etc', 'stubs'])

/** Every `.ts` file under a directory, recursively, as paths relative to it. */
export function walk(dir, root = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.isDirectory() && (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.'))) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, root, out)
    else if (entry.name.endsWith('.ts')) out.push(relative(root, full).split(sep).join('/'))
  }
  return out
}

const parse = (path, source) =>
  ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)

/** The marker and its reason, if the file carries one. */
export function readMarker(source) {
  const at = source.indexOf(MARKER)
  if (at === -1) return undefined
  const line = source.slice(at + MARKER.length, source.indexOf('\n', at) === -1 ? undefined : source.indexOf('\n', at))
  return { reason: line.replace(/^[:\s-]+/, '').trim() }
}

/**
 * Every exported class in a source that keeps its own name-keyed map and writes into it, with
 * whether it routes through the shared check.
 *
 * The map must be a property of the class, so a module-level cache passed around is not a subject,
 * and the write must be a `.set(` on that property, which is what "exposes a method writing into it"
 * means in a form a parser can decide.
 */
export function readSource(path, source) {
  const file = parse(path, source)
  const lineOf = (node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
  const found = []

  for (const node of file.statements) {
    if (!ts.isClassDeclaration(node) || node.name === undefined) continue
    if (!(node.modifiers ?? []).some((m) => m.kind === ts.SyntaxKind.ExportKeyword)) continue

    // Routing first, because it also decides whether a map has to be found at all.
    const heritage = (node.heritageClauses ?? []).flatMap((h) => h.types)
    const extendsBase = heritage.some(
      (t) => ts.isIdentifier(t.expression) && t.expression.text === BASE
    )

    // A CLASS THAT EXTENDS THE BASE IS A SURFACE WHATEVER ITS BODY LOOKS LIKE, and this arm is the
    // repair of a defect this gate shipped with for one run. Sol's seven registries do not declare
    // `entries` at all: the map is `protected readonly entries` on `ExtensionRegistry` and they only
    // write into it. So the own-map predicate matched NONE of them and the first real run reported
    // "every name-keyed extension surface routes through the shared admission check" having
    // examined zero surfaces, which is the R6 shape produced by the gate written to refuse it. The
    // floor below is the second half of that repair.
    if (extendsBase) {
      found.push({ name: node.name.text, line: lineOf(node), routed: true })
      continue
    }

    // The map fields this class declares, by name.
    const maps = new Set()
    for (const member of node.members) {
      if (!ts.isPropertyDeclaration(member) || !ts.isIdentifier(member.name)) continue
      const typeNamesMap =
        member.type !== undefined &&
        ts.isTypeReferenceNode(member.type) &&
        ts.isIdentifier(member.type.typeName) &&
        member.type.typeName.text === 'Map'
      const initialisesMap =
        member.initializer !== undefined &&
        ts.isNewExpression(member.initializer) &&
        ts.isIdentifier(member.initializer.expression) &&
        member.initializer.expression.text === 'Map'
      if (typeNamesMap || initialisesMap) maps.add(member.name.text)
    }
    if (maps.size === 0) continue

    // A write into one of them, anywhere in the class body.
    let writes = false
    const visit = (inner) => {
      if (
        ts.isCallExpression(inner) &&
        ts.isPropertyAccessExpression(inner.expression) &&
        inner.expression.name.text === 'set' &&
        ts.isPropertyAccessExpression(inner.expression.expression) &&
        inner.expression.expression.expression.kind === ts.SyntaxKind.ThisKeyword &&
        maps.has(inner.expression.expression.name.text)
      ) {
        writes = true
      }
      ts.forEachChild(inner, visit)
    }
    for (const member of node.members) visit(member)
    if (!writes) continue

    // It does not extend the base, so the only other way through is calling the check itself.
    let callsCheck = false
    const seek = (inner) => {
      if (
        ts.isCallExpression(inner) &&
        ts.isPropertyAccessExpression(inner.expression) &&
        inner.expression.name.text === CHECK
      ) {
        callsCheck = true
      }
      ts.forEachChild(inner, seek)
    }
    for (const member of node.members) seek(member)

    found.push({ name: node.name.text, line: lineOf(node), routed: callsCheck })
  }
  return found
}

/** Whether a walked path is production source of some package, which is this gate's whole subject. */
const isSubject = (rel) => /^packages\/[^/]+\/src\//.test(rel)

export function check(files) {
  const violations = []
  let judged = 0
  let surfaces = 0
  let markers = 0

  for (const [rel, source] of files) {
    if (!isSubject(rel)) continue
    judged++
    const classes = readSource(rel, source)
    const marker = readMarker(source)
    const unrouted = classes.filter((c) => !c.routed)

    if (marker !== undefined) {
      markers++
      if (marker.reason === '') {
        violations.push(
          `${rel}  carries \`${MARKER}\` with no reason after it. The escape is a declaration a reviewer reads, so it has to say which kind of map this is`
        )
      }
      if (unrouted.length === 0) {
        violations.push(
          `${rel}  carries \`${MARKER}\` and nothing in it is a name-keyed map this gate would flag, so the escape answers for nothing and must go`
        )
      }
      continue
    }

    for (const c of classes) {
      if (c.routed) {
        surfaces++
        continue
      }
      violations.push(
        `${rel}:${c.line}  \`${c.name}\` keeps its own name-keyed map and writes into it without routing through \`${CHECK}\`, so this surface admits an entry that the four uniform checks never saw. Extend \`${BASE}\`, or call the check, or declare the file with \`${MARKER}\` and a reason if the map is a cache or an index rather than an extension surface`
      )
    }
  }

  if (surfaces < SURFACE_FLOOR) {
    violations.push(
      `floor  ${surfaces} routed surface(s) found and the floor is ${SURFACE_FLOOR}. Either a first-party registry stopped extending \`${BASE}\`, or this gate's predicate stopped matching them, and the second is how it reported a clean run over zero subjects on its first run`
    )
  }

  return { violations, judged, surfaces, markers }
}

function main() {
  const base = join(ROOT, PACKAGES)
  if (!existsSync(base)) {
    console.error(`check-extension-registries: ${PACKAGES}/ is not there, so there is nothing to judge`)
    process.exit(2)
  }
  const files = new Map(
    walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
  )
  const { violations, judged, surfaces, markers } = check(files)
  console.log(
    `${PACKAGES}: ${judged} production file(s) judged, ${surfaces} surface(s) routed through \`${CHECK}\`, ` +
      `${markers} declared non-surface(s)`
  )
  for (const line of violations) console.log(`VIOLACION  ${line}`)
  if (violations.length > 0) {
    console.log(`check-extension-registries: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-extension-registries: every name-keyed extension surface routes through the shared admission check'
  )
}

// ---------------------------------------------------------------------------------------------
// The suite.
// ---------------------------------------------------------------------------------------------

function selfTest() {
  let passed = 0
  let failed = 0
  const ok = (name, condition) => {
    if (condition) passed++
    else {
      failed++
      console.log(`FALLO  ${name}`)
    }
  }
  const SRC = 'packages/sol/src/x.ts'
  const r = (src) => readSource(SRC, src)
  /**
   * A fixture world plus enough routed surfaces to clear the floor, so a case measures its own
   * subject rather than the floor. The floor itself is cased separately below.
   */
  const padding = () =>
    Array.from({ length: SURFACE_FLOOR }, (_, i) => [
      `packages/sol/src/pad_${i}.ts`,
      `export class Pad${i} extends ${BASE}<string, number> {}`,
    ])
  const run = (src, path = SRC) => check(new Map([[path, src], ...padding()]))
  const fires = (result) => result.violations.length > 0

  const HAND_ROLLED = `export class Surface {
  private readonly entries = new Map<string, number>()
  register(name: string, value: number): void {
    this.entries.set(name, value)
  }
}`
  const ROUTED_BY_EXTENDS = `export class Surface extends ExtensionRegistry<string, number> {
  private readonly entries = new Map<string, number>()
  register(name: string, value: number): void {
    this.entries.set(name, value)
  }
}`
  const ROUTED_BY_CALL = `export class Surface {
  private readonly entries = new Map<string, number>()
  register(entry: { name: string }): void {
    const name = this.assertRegistrable(entry)
    this.entries.set(name, 1)
  }
}`

  // --- readSource -----------------------------------------------------------------------------
  ok('readSource: a hand-rolled name-keyed surface is found', r(HAND_ROLLED).length === 1)
  ok('readSource: it is reported as NOT routed', r(HAND_ROLLED)[0]?.routed === false)
  ok('readSource: extending the base counts as routed', r(ROUTED_BY_EXTENDS)[0]?.routed === true)
  ok('readSource: calling the check counts as routed', r(ROUTED_BY_CALL)[0]?.routed === true)
  ok(
    'readSource: a NON-exported class is not a subject',
    r(HAND_ROLLED.replace('export class', 'class')).length === 0
  )
  ok(
    'readSource: a class with a map it never writes into is not a subject',
    r('export class X { private readonly m = new Map<string, number>()\n  has(n: string) { return this.m.has(n) } }').length === 0
  )
  ok(
    'readSource: a class with no map is not a subject, which is every service provider',
    r('export class Provider { register(): void {} boot(): void {} }').length === 0
  )
  ok(
    'readSource: a MODULE-LEVEL map is not a subject, because it is not the class\'s own',
    r('const cache = new Map<string, number>()\nexport class X { put(n: string) { cache.set(n, 1) } }').length === 0
  )
  ok(
    'readSource: a map declared by TYPE rather than initialiser counts',
    r('export class X { private readonly m: Map<string, number>\n  add(n: string) { this.m.set(n, 1) } }').length === 1
  )
  ok(
    'readSource: a `.set` on something else is not a write into the map',
    r('export class X { private readonly m = new Map<string, number>()\n  go(o: { set(k: string): void }) { o.set("a") } }').length === 0
  )
  ok('readSource: the class name and line come back', r(HAND_ROLLED)[0]?.name === 'Surface' && r(HAND_ROLLED)[0]?.line === 1)
  ok(
    'readSource: the shape inside a COMMENT is invisible',
    r(`// ${HAND_ROLLED.split('\n').join(' ')}\nexport class Y {}`).length === 0
  )

  // --- readMarker -----------------------------------------------------------------------------
  ok('readMarker: the reason comes back', readMarker(`// ${MARKER}: it is a cache`)?.reason === 'it is a cache')
  ok('readMarker: a bare marker has an empty reason', readMarker(`// ${MARKER}`)?.reason === '')
  ok('readMarker: no marker is undefined', readMarker('const a = 1') === undefined)

  // --- check ----------------------------------------------------------------------------------
  ok('check: a hand-rolled surface is a violation', fires(run(HAND_ROLLED)))
  ok('check: a routed surface is clean', !fires(run(ROUTED_BY_EXTENDS)))
  ok('check: a surface that calls the check is clean', !fires(run(ROUTED_BY_CALL)))
  // The padding contributes `SURFACE_FLOOR` routed surfaces, so the subject under test is the one
  // past it. Asserting a bare 1 here was this suite's own stale case after the floor landed.
  ok('check: a routed surface is counted', run(ROUTED_BY_EXTENDS).surfaces === SURFACE_FLOOR + 1)
  ok(
    'check: the marker clears a hand-rolled map',
    !fires(run(`// ${MARKER}: a per-tenant connection cache, not a surface\n${HAND_ROLLED}`))
  )
  ok(
    'check: a marker with NO reason is a violation',
    fires(run(`// ${MARKER}\n${HAND_ROLLED}`))
  )
  ok(
    'check: THE REVERSE ARM FIRES for a marker in a file with nothing to excuse',
    fires(run(`// ${MARKER}: nothing here\nexport class Plain {}`))
  )
  ok('check: a marker is counted', run(`// ${MARKER}: a cache\n${HAND_ROLLED}`).markers === 1)
  ok('check: a test file is out of subject', !fires(run(HAND_ROLLED, 'packages/sol/tests/x.spec.ts')))

  // --- the floor ------------------------------------------------------------------------------
  ok(
    'floor: a tree with no routed surface at all is a VIOLATION and not a clean run',
    check(new Map([['packages/sol/src/x.ts', 'export class Plain {}']])).violations.some((v) =>
      v.startsWith('floor')
    )
  )
  ok(
    'floor: one surface short of the floor fires',
    check(new Map(padding().slice(1))).violations.some((v) => v.startsWith('floor'))
  )
  ok('floor: exactly the floor is clean', !fires(check(new Map(padding()))))
  ok(
    'floor: MORE than the floor is clean, because a new registry should not edit this gate',
    !fires(
      check(
        new Map([
          ...padding(),
          ['packages/sol/src/extra.ts', `export class Extra extends ${BASE}<string, number> {}`],
        ])
      )
    )
  )
  ok(
    'the base-extending arm: a subclass that declares NO map of its own is still a surface, which is every registry sol has',
    r(`export class R extends ${BASE}<string, number> { register(e: { name: string }) { this.entries.set(e.name, 1) } }`)[0]
      ?.routed === true
  )

  // --- the walk -------------------------------------------------------------------------------
  ok('walk: build output is never entered', SKIP_DIRS.has('build'))
  ok('isSubject: a package src file is subject', isSubject('packages/sol/src/a.ts'))
  ok('isSubject: tests are not', !isSubject('packages/sol/tests/a.spec.ts'))

  // --- the real tree, which is the case that finds things ---------------------------------------
  const base = join(ROOT, PACKAGES)
  if (existsSync(base)) {
    const files = new Map(
      walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
    )
    const real = check(files)
    ok('the real tree: it judges more than one production file', real.judged > 1)
    ok(
      `the real tree: clean (${real.violations.join(' | ') || 'no violations'})`,
      real.violations.length === 0
    )
  }

  console.log(
    `check-extension-registries --self-test: ${passed + failed} case(s), ${passed} passed, ${failed} failed`
  )
  return failed === 0
}

// Guarded: importing this module must not run a scan. Node 24.2.0 is where `import.meta.main`
// begins to exist; below it the global is `undefined` and the script would exit 0 having examined
// nothing, which is how 33 guards here were silent no-ops.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  else main()
}
