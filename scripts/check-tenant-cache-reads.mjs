/**
 * CTR-09's door: a tenant cache namespace is built in one place, and the withdrawn spellings stay gone.
 *
 * `12-contracts.md`'s CTR-09 names this scan in its sixth mechanism: it "runs across the workspace
 * and fails on `getCache().namespace(` and on any tenant-prefixed namespace built outside the
 * adapter". That is the residue the block is explicit about not being able to close with types,
 * because a contract is a door and not a wall.
 *
 * WHAT THE SUBJECT IS NOT, because the obvious reading of "any tenant-prefixed namespace" does not
 * survive contact with this tree. Measured on 2026-11-10: `'tenant:'` opens the name of every ace
 * command sol ships (`tenant:create`, `tenant:doctor`, `tenant:audit:export`), and `'tenant_'`
 * opens `tenant_audit_logs`, `tenant_id`, the breaker's circuit label and the configured queue
 * prefix. A rule over either literal would report dozens of lines that have nothing to do with a
 * cache, and the repair a reader would reach for is renaming a command. So the rule is aimed at the
 * things that can only mean a cache namespace.
 *
 * THE THREE RULES, all read off the parse tree rather than off text, because this file's own
 * docblock and three source docblocks name the withdrawn spellings in prose in order to explain why
 * they are withdrawn. A grep would report every explanation and the cheap repair would be deleting
 * it. `check-departed-relations.mjs` learned the same thing the hard way on 2026-11-06.
 *   1. NO `.namespace(` CALL OUTSIDE THE CACHE ADAPTER. This is `getCache().namespace(` and every
 *      other route to the same thing, including one through a local variable, which is why the rule
 *      is on the CALL and not on the receiver. Inside sol the compiler already closes it, because
 *      `SharedCache` has no such member, and that is stronger than CTR-09 predicted; the rule's
 *      remaining subject is a satellite that still carries the expression against the old surface,
 *      and this repository holding only one package today is a fact about today.
 *   2. THE WITHDRAWN SPELLINGS STAY WITHDRAWN. `buildCache`, `buildCacheStack`, `CacheInstance`,
 *      `CacheNamespace` and `CACHE_NAMESPACE_PREFIX` were published or internal names that wave 6
 *      removed, four of them for having no measured demand anywhere in `CROSSWALK.md` and the last
 *      because it was the SECOND tenant prefix. An identifier still naming one is a migration that
 *      did not happen, and the ratchet only ever tightens.
 *   3. `TENANT_CACHE_PREFIX` HAS EXACTLY TWO READERS IN PRODUCTION CODE, the contract that declares
 *      it and the adapter that applies it. This is "a tenant-prefixed namespace built outside the
 *      adapter" made precise: anybody else reading that constant is interpolating it, and the only
 *      reason to interpolate it is to build the namespace the adapter exists to own. Held in both
 *      directions, so the adapter dropping its own read is a violation too: that would mean the
 *      prefix is being spelt somewhere by hand.
 *
 * WHY TESTS ARE OUT OF SUBJECT, stated rather than quietly skipped. A case asserting that a written
 * key lands under the declared prefix has to name the constant, and that is the assertion that makes
 * rule 3 worth anything. The subject is `src/` under every package.
 *
 * WHAT THIS CANNOT DO. It cannot see a namespace built from a string assembled at runtime, and it
 * does not claim to: the honest bound is that the prefix constant and the `.namespace` call are the
 * two spellings a migration leaves behind, and a module that hand-rolls `'tenant' + ':' + id` is
 * reached by nothing here. CTR-09's own block says the residue is caught by a scan rather than by
 * the compiler and that a contract is a door; this is the door and not a wall.
 *
 * Run:   node scripts/check-tenant-cache-reads.mjs
 * Suite: node scripts/check-tenant-cache-reads.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = join(import.meta.dirname, '..')
const PACKAGES = 'packages'

/** The adapter CTR-02 puts the cache library behind, and the only place a namespace is built. */
const CACHE_ADAPTER = 'src/adapters/cache_bentocache.ts'

/** The contract that declares the prefix. The second of rule 3's two legal readers. */
const CACHE_CONTRACT = 'src/contracts/cache.ts'

/** Names wave 6 withdrew. The ratchet only tightens, so closing a row means deleting it. */
const WITHDRAWN = {
  buildCache:
    'withdrawn by CTR-02: it returned `BentoCache<{ cache: BentoStore }>`, which is the leak that put two rows in `abi-foreign-types.json`, and `CROSSWALK.md` measures no import site for it anywhere',
  buildCacheStack:
    'withdrawn by CTR-02 for the same reason and with the same measurement: no crosswalk row, so no measured demand',
  CacheInstance: 'withdrawn with the builders it was derived from, `ReturnType<typeof buildCache>`',
  CacheNamespace: 'replaced by the `TenantCache` interface, which names no third-party type',
  CACHE_NAMESPACE_PREFIX:
    'withdrawn because it was the SECOND tenant cache prefix: it spelt `tenant_` while `cacheFor` spelt `tenant:`, so the two tenant-scoped paths did not share a namespace and each tenant quietly had two caches. `TENANT_CACHE_PREFIX` is the one answer',
}

const PREFIX_CONSTANT = 'TENANT_CACHE_PREFIX'

/**
 * Directories a source walk must never enter, and the first run is why this list exists.
 *
 * `build/` holds the EMITTED declarations, which still carried every withdrawn spelling because the
 * tree had not been rebuilt, so the gate reported generated output as unmigrated source. Worse,
 * `packages/sol/.tmp-provider-wiring-<pid>-<rand>/app/node_modules/@adonisjs-lasagna/sol/` is a
 * leftover from a provider-wiring case that copies the package into a fixture app: a VENDORED COPY
 * of pre-change sol, judged as if it were this tree. A scan that reads its own build output and a
 * snapshot of its own past cannot distinguish a migration that has not happened from one that has.
 */
const SKIP_DIRS = new Set(['node_modules', 'build', 'coverage', 'etc', 'stubs'])

/** Every `.ts` file under a directory, recursively, as paths relative to it. */
export function walk(dir, root = dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    // A dot directory is tooling or a scratch tree. The leftover fixture app above is one of them,
    // and so is anything a future harness drops beside the package.
    if (entry.isDirectory() && (SKIP_DIRS.has(entry.name) || entry.name.startsWith('.'))) continue
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, root, out)
    else if (entry.name.endsWith('.ts')) out.push(relative(root, full).split(sep).join('/'))
  }
  return out
}

/**
 * The three things this gate looks for in one source, off the parse tree.
 *
 * Identifiers and call expressions only, so a name appearing in a comment or inside a string is
 * invisible, which is the whole reason this is not a text match.
 */
export function readSource(path, source) {
  const namespaceCalls = []
  const withdrawn = []
  const prefixReads = []
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const lineOf = (node) => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1

  const visit = (node) => {
    // Rule 1: a call of a `.namespace(...)` member, however the receiver was obtained.
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === 'namespace'
    ) {
      // The RECEIVER, not the whole property access, or the message reads
      // `getCache().namespace.namespace(`.
      namespaceCalls.push({
        line: lineOf(node),
        text: node.expression.expression.getText(file).slice(0, 60),
      })
    }

    // Rules 2 and 3 read identifiers, and only in a position where the name is being USED: a
    // property called `buildCache` on somebody else's object is not sol's withdrawn function, and
    // neither is an object-literal key.
    if (ts.isIdentifier(node)) {
      const parent = node.parent
      const isMemberName = parent && ts.isPropertyAccessExpression(parent) && parent.name === node
      const isPropertyKey =
        parent &&
        (ts.isPropertyAssignment(parent) || ts.isPropertySignature(parent)) &&
        parent.name === node
      if (!isMemberName && !isPropertyKey) {
        // `Object.hasOwn` and not `in`, which was this gate's own first real finding: `in` walks the
        // prototype chain, so `constructor`, `toString` and `valueOf` all read as withdrawn cache
        // spellings and the reason printed was `function Object() { [native code] }`. Two source
        // files have an identifier called `constructor`, so the gate was red over nothing on the
        // first tree it ever judged.
        if (Object.hasOwn(WITHDRAWN, node.text)) withdrawn.push({ line: lineOf(node), name: node.text })
        if (node.text === PREFIX_CONSTANT) prefixReads.push({ line: lineOf(node) })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { namespaceCalls, withdrawn, prefixReads }
}

/**
 * The gate, pure over its inputs.
 *
 * `files` maps a path like `packages/sol/src/x.ts` to its source. Only paths with a `src/` segment
 * are judged, for the reason the module docblock gives about tests.
 */
export function check(files, exceptions = {}) {
  const v = []
  const usedExceptions = new Set()
  let judged = 0
  let namespaceSites = 0
  const prefixReaders = new Set()

  for (const [path, source] of files) {
    const inSrc = path.includes('/src/')
    if (!inSrc) continue
    judged++
    const suffix = path.slice(path.indexOf('/src/') + 1)
    const { namespaceCalls, withdrawn, prefixReads } = readSource(path, source)

    for (const call of namespaceCalls) {
      namespaceSites++
      if (suffix === CACHE_ADAPTER) continue
      const key = `${path}|namespace`
      if (key in exceptions) {
        usedExceptions.add(key)
        continue
      }
      v.push(
        `rule 1  ${path}:${call.line} calls \`${call.text}.namespace(\` outside ${CACHE_ADAPTER}. ` +
          `CTR-09 names this expression as the residue it cannot close with types: a namespace built ` +
          `here is a tenant prefix nobody validated and a read nobody stated a staleness for`
      )
    }

    for (const hit of withdrawn) {
      v.push(
        `rule 2  ${path}:${hit.line} names \`${hit.name}\`, which is ${WITHDRAWN[hit.name]}. ` +
          `This ratchet only tightens, so the way to clear this is the migration and not an exemption`
      )
    }

    if (prefixReads.length > 0) prefixReaders.add(suffix)
    if (prefixReads.length > 0 && suffix !== CACHE_ADAPTER && suffix !== CACHE_CONTRACT) {
      v.push(
        `rule 3  ${path}:${prefixReads[0].line} reads \`${PREFIX_CONSTANT}\`, and only ` +
          `${CACHE_CONTRACT} may declare it and ${CACHE_ADAPTER} apply it. Reading it anywhere else ` +
          `means a tenant namespace is being built outside the adapter, which is what CTR-09 forbids`
      )
    }
  }

  // Rule 3, the other direction. The adapter not reading the constant means the prefix is being
  // spelt by hand somewhere, which is the failure this rule exists for wearing a different hat.
  if (judged > 0 && !prefixReaders.has(CACHE_ADAPTER)) {
    v.push(
      `rule 3  ${CACHE_ADAPTER} does not read \`${PREFIX_CONSTANT}\`, so either the adapter is gone ` +
        `or it has stopped applying the declared prefix and is spelling one of its own`
    )
  }

  for (const key of Object.keys(exceptions)) {
    if (usedExceptions.has(key)) continue
    v.push(
      `rule 1  the exception ${key} names a site that no longer calls \`.namespace(\`. An exemption ` +
        `pointing at nothing excuses nothing, and the next module to take that path inherits it`
    )
  }

  return { violations: v, judged, namespaceSites }
}

function main() {
  const base = join(ROOT, PACKAGES)
  if (!existsSync(base)) {
    console.error(`check-tenant-cache-reads: ${PACKAGES}/ is not there, so there is nothing to judge`)
    process.exit(2)
  }
  const files = new Map(
    walk(base).map((rel) => [`${PACKAGES}/${rel}`, readFileSync(join(base, rel), 'utf8')])
  )
  const { violations, judged, namespaceSites } = check(files)
  console.log(
    `${PACKAGES}: ${judged} production file(s) judged of ${files.size} walked, ` +
      `${namespaceSites} \`.namespace(\` call site(s), ${Object.keys(WITHDRAWN).length} withdrawn spelling(s) held`
  )
  for (const line of violations) console.log(`VIOLACION  ${line}`)
  if (violations.length > 0) {
    console.log(`check-tenant-cache-reads: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log("check-tenant-cache-reads: CTR-09's door holds, and the withdrawn spellings are gone")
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
  const fires = (result, rule) => result.violations.some((x) => x.startsWith(rule))
  const ADAPTER = `packages/sol/${CACHE_ADAPTER}`
  const CONTRACT = `packages/sol/${CACHE_CONTRACT}`
  /** Every run needs the adapter present and reading the prefix, or rule 3's reverse arm fires. */
  const withAdapter = (entries) =>
    new Map([[ADAPTER, `const p = ${PREFIX_CONSTANT}\nx.namespace('a')`], ...entries])

  // --- readSource -----------------------------------------------------------------------------
  const r = (src) => readSource('packages/sol/src/x.ts', src)
  ok('readSource: a namespace call is seen', r("cache.namespace('a')").namespaceCalls.length === 1)
  ok(
    'readSource: a namespace call through a local is seen too',
    r("const c = getCache()\nc.namespace('a')").namespaceCalls.length === 1
  )
  ok('readSource: a namespace call in a comment is not', r("// cache.namespace('a')").namespaceCalls.length === 0)
  ok('readSource: a namespace call in a string is not', r('const s = "cache.namespace(x)"').namespaceCalls.length === 0)
  ok('readSource: a withdrawn identifier is seen', r('buildCache()').withdrawn.length === 1)
  ok('readSource: a withdrawn name imported is seen', r("import { buildCache } from 'y'").withdrawn.length === 1)
  ok('readSource: a withdrawn name in prose is not', r('/** buildCache is withdrawn */').withdrawn.length === 0)
  ok(
    'readSource: a member called buildCache on another object is not sol withdrawn function',
    r('other.buildCache()').withdrawn.length === 0
  )
  ok(
    'readSource: an object-literal key named CacheNamespace is not a reference',
    r('const o = { CacheNamespace: 1 }').withdrawn.length === 0
  )
  ok('readSource: a prefix read is seen', r(`const a = ${PREFIX_CONSTANT}`).prefixReads.length === 1)
  ok('readSource: a prefix read in prose is not', r(`/** ${PREFIX_CONSTANT} is the one answer */`).prefixReads.length === 0)
  ok('readSource: line numbers are 1-based', r(`\n\nbuildCache()`).withdrawn[0]?.line === 3)

  // --- the three defects the first real run found in this gate --------------------------------
  ok(
    'readSource: `constructor` is NOT a withdrawn spelling, which `in` said it was',
    r('class A { constructor() {} }\nconst c = constructor').withdrawn.length === 0
  )
  ok(
    'readSource: neither is any other Object.prototype key',
    r('const a = toString\nconst b = valueOf\nconst c = hasOwnProperty').withdrawn.length === 0
  )
  ok(
    'walk: node_modules is never entered',
    !SKIP_DIRS.has('src') && SKIP_DIRS.has('node_modules')
  )
  ok('walk: build output is never entered', SKIP_DIRS.has('build'))
  ok(
    'rule 1: the message names the receiver and not the member twice',
    check(
      withAdapter([['packages/sol/src/x.ts', "getCache().namespace('a')"]])
    ).violations.some((x) => x.includes('`getCache()`') || x.includes('`getCache().namespace(`'))
  )

  // --- subject scoping ------------------------------------------------------------------------
  const testFile = new Map([
    [ADAPTER, `const p = ${PREFIX_CONSTANT}`],
    ['packages/sol/tests/x.spec.ts', `const a = ${PREFIX_CONSTANT}\nbuildCache()\nx.namespace('a')`],
  ])
  ok('subject: a test file is not judged at all', check(testFile).violations.length === 0)
  ok('subject: and the count says so', check(testFile).judged === 1)

  // --- rule 1 ---------------------------------------------------------------------------------
  ok('rule 1: the adapter may call namespace', !fires(check(withAdapter([])), 'rule 1'))
  const outside = withAdapter([['packages/sol/src/observability/cache.ts', "getCache().namespace('tenant:' + id)"]])
  ok('rule 1: a namespace call outside the adapter fires', fires(check(outside), 'rule 1'))
  const satellite = withAdapter([['packages/ai/src/store.ts', "getCache().namespace('tenant:' + id)"]])
  ok('rule 1: and it fires in another package, which is the workspace half', fires(check(satellite), 'rule 1'))
  ok(
    'rule 1: a declared exception passes',
    !fires(check(satellite, { 'packages/ai/src/store.ts|namespace': 'why' }), 'rule 1')
  )
  ok(
    'rule 1: a stale exception fires, so the list only shrinks',
    fires(check(withAdapter([]), { 'packages/ai/src/store.ts|namespace': 'why' }), 'rule 1')
  )

  // --- rule 2 ---------------------------------------------------------------------------------
  ok('rule 2: a clean tree passes', !fires(check(withAdapter([])), 'rule 2'))
  for (const name of Object.keys(WITHDRAWN)) {
    ok(
      `rule 2: \`${name}\` still referenced fires`,
      fires(check(withAdapter([['packages/sol/src/x.ts', `const a = ${name}`]])), 'rule 2')
    )
  }
  ok(
    'rule 2: the message carries the reason the name went',
    check(withAdapter([['packages/sol/src/x.ts', 'const a = CACHE_NAMESPACE_PREFIX']]))
      .violations.some((x) => x.includes('two caches'))
  )

  // --- rule 3 ---------------------------------------------------------------------------------
  ok('rule 3: the adapter reading the prefix passes', !fires(check(withAdapter([])), 'rule 3'))
  ok(
    'rule 3: the contract reading it passes too',
    !fires(check(withAdapter([[CONTRACT, `export const ${PREFIX_CONSTANT} = 'tenant:'`]])), 'rule 3')
  )
  ok(
    'rule 3: a third reader fires',
    fires(check(withAdapter([['packages/sol/src/scope/x.ts', `const a = ${PREFIX_CONSTANT}`]])), 'rule 3')
  )
  ok(
    'rule 3: THE REVERSE ARM FIRES when the adapter stops applying the prefix',
    fires(check(new Map([[ADAPTER, "x.namespace('a')"]])), 'rule 3')
  )
  ok(
    'rule 3: the reverse arm does not fire over an empty subject',
    !fires(check(new Map([['packages/sol/tests/x.spec.ts', 'const a = 1']])), 'rule 3')
  )

  console.log(
    `check-tenant-cache-reads --self-test: ${passed + failed} case(s), ${passed} passed, ${failed} failed`
  )
  return failed === 0
}

// Guarded: importing this module must not run a scan. Node 24.2.0 is where `import.meta.main`
// begins to exist; below it the global is `undefined` and the script would exit 0 having examined
// nothing, which is how 33 guards here were silent no-ops. A floor that is not read is not a floor.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) process.exit(selfTest() ? 0 : 1)
  else main()
}
