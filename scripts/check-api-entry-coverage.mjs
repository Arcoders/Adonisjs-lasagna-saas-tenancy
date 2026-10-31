#!/usr/bin/env node
/**
 * ABI-01: the gate's subject is the `exports` map, and an entry point without a golden fails.
 *
 * WHY THIS EXISTS, MEASURED. In the tree sol replaces, four api-extractor configs covered twenty
 * `exports` keys, so sixteen published surfaces produced no diff on any change. `01-diagnosis.md`
 * records that the ratio drifted rather than merely being wrong: three entry points were added and
 * none of them brought a config, because adding one was a per-entry decision somebody had to
 * remember. `03-abi.md`'s ABI-01 removes the decision. This gate is that invariant with a subject,
 * and it is the first thing built in this repository, before `packages/sol` exists, because a gate
 * built after the surface it measures has no baseline.
 *
 * THE RULES, AND WHY EACH IS HERE RATHER THAN IMPLIED.
 *   1. An `exports` key with no config. This is ABI-01 itself.
 *   2. A config with no `exports` key, which pins a surface nobody can import and makes the golden
 *      count read higher than the published surface.
 *   3. A config whose golden was never committed, or whose report is switched off. `apiReport.enabled`
 *      is the half that was missing until the closing round of 2026-09-19 measured it: a config with
 *      `"enabled": false` makes `Extractor.invoke` return success and no change unconditionally, so
 *      the surface reads verified and is watched by nothing.
 *   4. A config whose `mainEntryPointFilePath` is not the declaration twin of what its own key
 *      publishes. Without this, sixteen configs all naming the MAIN entry satisfy rules 1 to 3 and
 *      produce sixteen copies of one golden.
 *   5. A config name `check-api-report.mjs` cannot enumerate, since it finds configs with
 *      `^api-extractor(\.[^.]+)?\.json$` and a second dot makes the surface invisible to the gate
 *      that produces the goldens.
 *   6. A run that found no package, or a package that publishes nothing, or an `exports` entry outside
 *      the closed shape below. All three are violations and not skips, because `README.md` section 4
 *      already records four scripts here that exit zero over a corpus they never walked.
 *   7. A `types` condition that is not the declaration twin of the key's runtime target, the `.d.ts`
 *      tsc emits beside that `.js`. Added on 2026-10-01 by `DECISION-2026-10-01-cross-entry-class.md`:
 *      ABI-08 judges the declarations a config names, which rule 4 ties to the runtime target, and a
 *      host reads the ones the `types` condition names. In that round a narrowed `types` condition left
 *      both gates green while a host importing twenty names the ledger admitted got TS2305 on each. A key
 *      with no `types` condition is its twin already, because TypeScript looks beside the `.js` itself.
 *   8. A report this gate cannot name the way api-extractor names it: a `reportFileName` that is not a
 *      plain file name, a token other than `<unscopedPackageName>`, or a report variant other than the
 *      complete one. The golden this gate reads is the file api-extractor compares, by construction, and
 *      it lies inside its package: in a folder two packages share, one package's `--update` removed the
 *      other's goldens as its own strays in the second round of 2026-10-06.
 *
 * THE SHAPE IS CLOSED, AND WHY IT IS NOT MODELLED. An `exports` key is `.` or a `./` subpath with no
 * `*`, and its value is a string, `{ "import": <js> }`, or `{ "types": <d.ts>, "import": <js> }` in that
 * key order, every value a string. Node and TypeScript read a condition object in key order, TypeScript
 * adds `types@<range>` keys and object and array targets, and each reading this gate modelled left a
 * spelling where it and a host read different declarations: rule 7 was written against one, the closing
 * round of 2026-10-06 reached the same TS2305 through four more, and the key-order walk written in reply
 * missed an object-valued `types` and an array. Sol writes the third shape and needs no other, so the
 * vocabulary is the three and anything else is refused, which is a total function where the model was a
 * partial one.
 *
 * WHAT ITS OWN CLOSING ROUND FOUND, AND WHY THE SELF-TEST NOW SPAWNS. The first version's self-test
 * called the exported helpers and never the script, so the whole `import.meta.main` block was
 * asserted by nothing: eleven of fourteen planted mutations survived it, including deleting the
 * no-subject refusal and deleting the non-zero exit, either of which makes this gate report its
 * findings and pass. Every case below runs the real script as a child process and asserts its exit
 * code and its output. A gate whose own test cannot see its exit code is the twelfth form of inert
 * guard with the instrument as its subject.
 *
 * AND `types` IS NOT A SURFACE. `targetOf` used to try the `types` condition first, so an entry
 * published as `{ "types": "./build/x.d.ts", "import": "./build/x.js" }`, which is the standard
 * shape, resolved to the declaration, failed the code-file filter and was dropped with no note. A
 * published subpath escaped rules 1, 3, 4 and 5 inside the gate whose one job is that no surface goes
 * unwatched. The surface is the `import` target; `types` is where its declarations are.
 *
 * WHAT IT CANNOT TELL. Whether a golden's CONTENT is right: that is `check-api-report.mjs`, which
 * regenerates and diffs, and ABI-02, which refuses a golden carrying the detector's diagnostics. And
 * it reads `extends` only as the base config every other config extends, which is how the four
 * configs it was written against are laid out; `check-api-report.mjs` holds the golden api-extractor
 * resolves through the real chain equal to the one named here, and refuses a difference before it
 * writes anything.
 *
 * It reads JSON and nothing else, so it runs in a tree with no `node_modules`.
 *
 * Run:    node scripts/check-api-entry-coverage.mjs [--package <dir> | --package=<dir>]...
 * Test:   node scripts/check-api-entry-coverage.mjs --self-test
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdirSync, rmSync, realpathSync } from 'node:fs'
import { join, basename, resolve, dirname, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const SELF = fileURLToPath(import.meta.url)

/** How `check-api-report.mjs` discovers a config. A name this misses is a surface it never sees. */
export const ENUMERATOR = /^api-extractor(\.[^.]+)?\.json$/

/** Every config-shaped name, including the ones the enumerator misses, so rule 5 can report them. */
const CONFIG_SHAPED = /^api-extractor(\..+)?\.json$/

/**
 * The config filename an `exports` key must use. `.` takes the base config; every other subpath
 * takes one dot-free segment, so `./models/satellites` is `api-extractor.models-satellites.json`
 * and not `api-extractor.models.satellites.json`, which rule 5 refuses.
 */
export function configNameFor(key) {
  if (key === '.') return 'api-extractor.json'
  return `api-extractor.${key.replace(/^\.\//, '').replace(/\//g, '-')}.json`
}

/**
 * JSON with comments, which is what api-extractor configs are. One state machine handles comments
 * AND trailing commas, because the first version stripped comments with a machine that respected
 * strings and then removed trailing commas with a plain regex over the result, which would rewrite
 * the contents of any string containing a comma followed by a brace.
 */
export function parseJsonc(text, where) {
  const out = []
  let inString = false
  let inLine = false
  let inBlock = false
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    const d = text[i + 1]
    if (inLine) {
      if (c === '\n') { inLine = false; out.push(c) }
      continue
    }
    if (inBlock) {
      if (c === '*' && d === '/') { inBlock = false; i++ }
      continue
    }
    if (inString) {
      out.push(c)
      if (c === '\\') { out.push(d ?? ''); i++; continue }
      if (c === '"') inString = false
      continue
    }
    if (c === '"') { inString = true; out.push(c); continue }
    if (c === '/' && d === '/') { inLine = true; i++; continue }
    if (c === '/' && d === '*') { inBlock = true; i++; continue }
    if (c === ',') {
      // A trailing comma is one whose next non-space, non-comment character closes a container.
      let j = i + 1
      let scanLine = false
      let scanBlock = false
      while (j < text.length) {
        const e = text[j]
        const f = text[j + 1]
        if (scanLine) { if (e === '\n') scanLine = false; j++; continue }
        if (scanBlock) { if (e === '*' && f === '/') { scanBlock = false; j++ } j++; continue }
        if (e === '/' && f === '/') { scanLine = true; j += 2; continue }
        if (e === '/' && f === '*') { scanBlock = true; j += 2; continue }
        if (/\s/.test(e)) { j++; continue }
        break
      }
      if (text[j] === '}' || text[j] === ']') continue
      out.push(c)
      continue
    }
    out.push(c)
  }
  try {
    return { value: JSON.parse(out.join('')) }
  } catch (e) {
    return { error: `${where}: is not parseable as JSON with comments (${e.message})` }
  }
}

/**
 * Why an `exports` key is outside the closed shape, or null. A key is `.` or a `./` subpath with no `*`:
 * a key with no leading `.` is a condition and not a subpath, so an `exports` object of conditions would
 * be read as subpaths named `types` and `import`, and a pattern is a family of surfaces no config can
 * enumerate.
 */
export function keyReason(key) {
  if (key === '.') return null
  if (!key.startsWith('./') || key.length === 2) return 'is not "." or a "./" subpath, so this gate cannot tell which surface it names'
  if (key.includes('*')) return 'is a subpath pattern, a family of surfaces no single config and no single golden can watch'
  return null
}

/**
 * The runtime target an `exports` value publishes, and its `types` condition when it has one, over the
 * closed shape the docblock gives: a string, `{ import }`, or `{ types, import }` in that key order with
 * string values. `reason` completes the sentence "exports key K ..." and is a violation, not a skip.
 */
export function targetOf(value) {
  if (typeof value === 'string') return { target: value, types: null }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const keys = Object.keys(value)
    const shape = keys.join(', ')
    if ((shape === 'import' || shape === 'types, import') && keys.every((k) => typeof value[k] === 'string')) {
      return { target: value.import, types: value.types ?? null }
    }
    const strings = keys.every((k) => typeof value[k] === 'string')
    return {
      reason:
        `is the condition object { ${shape} }${strings ? '' : ' with a value that is not a string'}, and the shapes this gate admits are a string, ` +
        '{ import } and { types, import } in that order with string values, because on every other shape a host and this gate can read different declarations',
    }
  }
  return { reason: `is an exports value of type ${value === null ? 'null' : Array.isArray(value) ? 'array' : typeof value}, so this gate cannot tell what it publishes` }
}

/**
 * The exports keys whose config names collide: `./sdk/core` and `./sdk-core` both need
 * `api-extractor.sdk-core.json`, so one published key would have no config and no golden of its own, which
 * the second round of 2026-10-06 shipped with both gates green.
 */
export function collidingKeys(exportsMap) {
  const byName = new Map()
  for (const key of Object.keys(exportsMap || {})) {
    if (keyReason(key)) continue
    const name = configNameFor(key)
    if (!byName.has(name)) byName.set(name, [])
    byName.get(name).push(key)
  }
  return new Set([...byName.values()].filter((keys) => keys.length > 1).flat())
}

/**
 * Whether an exports value publishes a non-code file under a `types` condition: a host reads those
 * declarations, and no config and no golden watch them, since a non-code target is no surface.
 */
export function nonCodeWithTypes(value) {
  const t = targetOf(value)
  return !t.reason && /\.(json|md|txt|css)$/.test(t.target) && t.types !== null
}

/**
 * The declaration file a runtime target implies, the twin tsc emits beside it: `./build/src/x.js` gives
 * `<pkg>/build/src/x.d.ts`, and `.mjs` and `.cjs` give `.d.mts` and `.d.cts`.
 */
export function declarationFor(dir, target) {
  return resolve(dir, target.replace(/^\.\//, '').replace(/\.(m|c)?js$/, (_, k) => `.d.${k || ''}ts`))
}

/** api-extractor 7.59.1's suffix for a report, which it strips from `reportFileName` and puts back. */
const REPORT_SUFFIX = '.api.md'

/**
 * The golden a config resolves to, and whether its report is switched on, named as api-extractor 7.59.1
 * names the complete report: `reportFileName` is a base, a trailing `.api.md` is stripped and put back,
 * and `<unscopedPackageName>` is expanded. The first version took the name verbatim, so an extension-less
 * name, which api-extractor's own schema recommends, put this gate's read and `check-api-report.mjs`'s
 * write on a file api-extractor never compares, and the closing round of 2026-10-06 watched `--update`
 * report success into that loop. What is not mirrored is refused in `issue`, rule 8: any other token,
 * any character outside a plain file name, and a variant list other than the complete report alone.
 */
export function goldenOf(cfg, pkgName, inherited) {
  const report = { ...(inherited?.apiReport || {}), ...(cfg.apiReport || {}) }
  const folder = report.reportFolder || '<projectFolder>/etc/'
  const unscoped = pkgName.includes('/') ? pkgName.split('/').pop() : pkgName
  const raw = report.reportFileName
  const issues = []
  if (raw !== undefined && (typeof raw !== 'string' || !/^(?:[A-Za-z0-9_.-]|<unscopedPackageName>)+$/.test(raw))) {
    issues.push(`apiReport.reportFileName ${JSON.stringify(raw)} is not a plain file name, and <unscopedPackageName> is the only token this gate expands as api-extractor does`)
  }
  const variants = report.reportVariants
  if (variants !== undefined && !(Array.isArray(variants) && variants.length === 1 && variants[0] === 'complete')) {
    issues.push(`apiReport.reportVariants is ${JSON.stringify(variants)}, and the goldens this gate and check-api-report.mjs watch are the complete report alone`)
  }
  const name = typeof raw === 'string' && raw ? raw : '<unscopedPackageName>'
  const base = name.endsWith(REPORT_SUFFIX) ? name.slice(0, -REPORT_SUFFIX.length) : name
  return {
    folder: folder.replace('<projectFolder>/', '').replace(/\/$/, ''),
    file: `${base}${REPORT_SUFFIX}`.replaceAll('<unscopedPackageName>', unscoped),
    // api-extractor defaults this to false, so an absent value is not an enabled report.
    enabled: report.enabled === true,
    issue: issues.length ? issues.join('; ') : null,
  }
}

/** The whole judgement for one package directory. */
export function inspect(dir) {
  const v = []
  const pkgPath = join(dir, 'package.json')
  if (!existsSync(pkgPath)) return { violations: [`${dir}: has no package.json`], entries: 0, configs: 0 }

  const parsed = parseJsonc(readFileSync(pkgPath, 'utf8'), `${dir}/package.json`)
  if (parsed.error) return { violations: [parsed.error], entries: 0, configs: 0 }
  const pkg = parsed.value
  const label = pkg.name || basename(dir)

  const exportsMap = pkg.exports
  if (!exportsMap || typeof exportsMap !== 'object') {
    return { violations: [`${label}: declares no exports map, so this gate has no subject in it`], entries: 0, configs: 0 }
  }

  const surfaces = new Map()
  let declaredNonCode = 0
  const colliding = collidingKeys(exportsMap)
  for (const [key, value] of Object.entries(exportsMap)) {
    // Rule 6, over the closed shape. Not a skip: a key or a value this gate does not admit is a surface
    // it cannot watch.
    const kr = keyReason(key)
    if (kr) {
      v.push(`${label}: exports key ${key} ${kr}`)
      continue
    }
    if (colliding.has(key)) {
      v.push(`${label}: exports key ${key} needs config ${configNameFor(key)}, which another exports key needs too, so one of them would have no config and no golden of its own`)
      continue
    }
    const t = targetOf(value)
    if (t.reason) {
      v.push(`${label}: exports key ${key} ${t.reason}`)
      continue
    }
    if (nonCodeWithTypes(value)) {
      v.push(`${label}: exports key ${key} publishes the non-code file ${t.target} under the types condition ${t.types}, whose declarations a host reads and no config and no golden watch`)
      continue
    }
    if (/\.(json|md|txt|css)$/.test(t.target)) { declaredNonCode++; continue }
    if (!/\.(js|mjs|cjs)$/.test(t.target)) {
      v.push(`${label}: exports key ${key} publishes ${t.target}, which is neither a code file nor a declared non-code asset`)
      continue
    }
    surfaces.set(key, t.target)
    // Rule 7.
    const twin = declarationFor(dir, t.target)
    if (t.types !== null && resolve(dir, t.types.replace(/^\.\//, '')) !== twin) {
      v.push(
        `${label}: exports key ${key} names ${t.types} as its types condition, and the declaration twin of its runtime target ${t.target} is ` +
          `${twin.slice(resolve(dir).length + 1).split('\\').join('/')}, so a host reads declarations no golden describes`
      )
    }
  }
  if (surfaces.size === 0) {
    v.push(`${label}: exports map publishes no code surface`)
    return { violations: v, entries: 0, configs: 0, label }
  }

  const present = readdirSync(dir).filter((f) => CONFIG_SHAPED.test(f)).sort()
  const expected = new Map([...surfaces.keys()].map((k) => [configNameFor(k), k]))

  for (const [name, key] of expected) {
    if (!ENUMERATOR.test(name)) {
      v.push(`${label}: exports key ${key} needs config ${name}, which check-api-report.mjs cannot enumerate`)
    }
  }

  const baseParsed = present.includes('api-extractor.json')
    ? parseJsonc(readFileSync(join(dir, 'api-extractor.json'), 'utf8'), `${label}/api-extractor.json`)
    : null
  if (baseParsed?.error) v.push(baseParsed.error)
  const base = baseParsed?.value || null

  for (const [name, key] of expected) {
    if (!present.includes(name)) {
      v.push(`${label}: exports key ${key} has no api-extractor config (expected ${name})`)
      continue
    }
    const cfgParsed = parseJsonc(readFileSync(join(dir, name), 'utf8'), `${label}/${name}`)
    if (cfgParsed.error) { v.push(cfgParsed.error); continue }
    const cfg = cfgParsed.value

    const wantEntry = declarationFor(dir, surfaces.get(key))
    const gotEntry = cfg.mainEntryPointFilePath
    if (!gotEntry) {
      v.push(`${label}: ${name} declares no mainEntryPointFilePath`)
    } else {
      // Resolved, not joined: a config may spell the same file with a leading `./`, with `..`, or
      // absolutely, and all three are legal api-extractor.
      const resolved = resolve(dir, gotEntry.replace('<projectFolder>/', ''))
      if (resolved !== wantEntry) {
        v.push(
          `${label}: ${name} pins ${gotEntry} but exports key ${key} publishes ` +
            `${surfaces.get(key)}, so its golden would watch another surface`
        )
      }
    }

    const g = goldenOf(cfg, pkg.name || basename(dir), name === 'api-extractor.json' ? null : base)
    if (!g.enabled) {
      v.push(`${label}: ${name} does not set apiReport.enabled true, so it writes no report and watches nothing`)
    }
    // Rule 8.
    if (g.issue) v.push(`${label}: ${name}: ${g.issue}`)
    const goldenPath = join(dir, g.folder, g.file)
    if (!resolve(goldenPath).startsWith(resolve(dir) + sep)) {
      v.push(`${label}: ${name} names golden ${g.folder}/${g.file}, outside the package directory, where another package's goldens can lie`)
    } else if (!existsSync(goldenPath)) {
      v.push(`${label}: ${name} names golden ${g.folder}/${g.file}, which does not exist`)
    }
  }

  for (const name of present) {
    if (!expected.has(name)) {
      v.push(`${label}: ${name} pins a surface that no exports key publishes`)
    }
  }

  return { violations: v, entries: surfaces.size, configs: present.length, nonCode: declaredNonCode, label }
}

/**
 * Package directories to judge, as absolute paths: each `--package <dir>` or `--package=<dir>`, resolved
 * against `root`, else every workspace package. `flags` are the other arguments the caller takes, and an
 * argument that is neither is refused in `error` rather than ignored. The first version read only the
 * two-word form, so `--package=packages/a` named nothing and the run fell through to every package, and
 * the closing round of 2026-10-06 watched `--update` write goldens into a package nobody named; wave 0's
 * finding 21 had recorded the same misreading on the read side and left it.
 */
export function subjects(argv, root = process.cwd(), flags = []) {
  const named = []
  const refused = []
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--package') {
      const d = argv[i + 1]
      if (d === undefined || d.startsWith('--')) refused.push('--package with no directory after it')
      else {
        named.push(d)
        i++
      }
    } else if (a.startsWith('--package=')) {
      const d = a.slice('--package='.length)
      if (d) named.push(d)
      else refused.push('--package= with no directory in it')
    } else if (!flags.includes(a)) refused.push(a)
  }
  if (refused.length) {
    const takes = ['--package <dir>', '--package=<dir>', ...flags].join(', ')
    return { dirs: [], error: `this run does not take ${refused.join(', ')}; it takes ${takes}, and an argument it ignored would judge something other than what was asked` }
  }
  // Each directory once, by the name the disk gives it: one package named twice, in two spellings, was
  // judged twice and its second removal of a stray crashed, in the second round of 2026-10-06.
  if (named.length) {
    const seen = new Set()
    const dirs = []
    for (const d of named.map((x) => resolve(root, x))) {
      let id = d
      try {
        id = realpathSync.native(d)
      } catch {}
      if (process.platform === 'win32') id = id.toLowerCase()
      if (seen.has(id)) continue
      seen.add(id)
      dirs.push(d)
    }
    return { dirs }
  }
  const pkgs = join(root, 'packages')
  if (!existsSync(pkgs)) return { dirs: [] }
  return {
    dirs: readdirSync(pkgs)
      .map((p) => resolve(pkgs, p))
      .filter((p) => statSync(p).isDirectory() && existsSync(join(p, 'package.json')))
      .sort(),
  }
}

// ---------------------------------------------------------------------------------------------
// The self-test. Every case SPAWNS this script, because the run block is where the exit codes are.
// ---------------------------------------------------------------------------------------------

/** Run this script as a child process and return its exit code and combined output. */
function spawnSelf(args, cwd) {
  try {
    const out = execFileSync(process.execPath, [SELF, ...args], { cwd, encoding: 'utf8', stdio: 'pipe' })
    return { code: 0, out }
  } catch (e) {
    return { code: typeof e.status === 'number' ? e.status : 1, out: `${e.stdout || ''}${e.stderr || ''}` }
  }
}

/** Build a package fixture under `root`, applying one mutation to its shape. */
function fixture(root, name, mutate) {
  const dir = join(root, name)
  mkdirSync(join(dir, 'build', 'src', 'sdk'), { recursive: true })
  mkdirSync(join(dir, 'etc'), { recursive: true })
  const state = {
    pkg: { name: '@scope/thing', exports: { '.': './build/src/index.js', './sdk': './build/src/sdk/index.js' } },
    files: {
      'api-extractor.json': {
        mainEntryPointFilePath: '<projectFolder>/build/src/index.d.ts',
        apiReport: { enabled: true, reportFolder: '<projectFolder>/etc/' },
      },
      'api-extractor.sdk.json': {
        extends: './api-extractor.json',
        mainEntryPointFilePath: '<projectFolder>/build/src/sdk/index.d.ts',
        apiReport: { enabled: true, reportFileName: 'thing.sdk.api.md' },
      },
    },
    goldens: ['thing.api.md', 'thing.sdk.api.md'],
  }
  mutate?.(state)
  writeFileSync(join(dir, 'package.json'), JSON.stringify(state.pkg, null, 2))
  for (const [f, body] of Object.entries(state.files)) {
    const text = typeof body === 'string' ? body : `// a comment, because real configs carry them\n${JSON.stringify(body, null, 2)}`
    writeFileSync(join(dir, f), text)
  }
  // A golden named with a folder lands there; a bare name lands in etc/.
  for (const g of state.goldens) {
    const p = g.includes('/') ? join(dir, g) : join(dir, 'etc', g)
    mkdirSync(dirname(p), { recursive: true })
    writeFileSync(p, '## API Report\n')
  }
  return dir
}

function selfTest() {
  const root = join(tmpdir(), 'sol-abi01-selftest')
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })

  /** [name, mutation, expected exit code, a string the output must contain] */
  const cases = [
    ['compliant', null, 0, 'entradas publicadas: 2'],
    ['rule1-missing-config', (s) => { delete s.files['api-extractor.sdk.json']; s.goldens = ['thing.api.md'] }, 1, 'has no api-extractor config'],
    ['rule2-orphan-config', (s) => { s.files['api-extractor.ghost.json'] = { extends: './api-extractor.json', mainEntryPointFilePath: '<projectFolder>/build/src/ghost.d.ts', apiReport: { enabled: true } } }, 1, 'no exports key publishes'],
    ['rule3-missing-golden', (s) => { s.goldens = ['thing.api.md'] }, 1, 'which does not exist'],
    ['rule3-report-disabled', (s) => { s.files['api-extractor.sdk.json'].apiReport.enabled = false }, 1, 'writes no report and watches nothing'],
    ['rule4-points-at-main', (s) => { s.files['api-extractor.sdk.json'].mainEntryPointFilePath = '<projectFolder>/build/src/index.d.ts' }, 1, 'would watch another surface'],
    // A leading `./`, a `..` hop and an absolute spelling all name the same file and must stay green.
    ['rule4-null-equivalent-spelling', (s) => { s.files['api-extractor.sdk.json'].mainEntryPointFilePath = '<projectFolder>/build/src/../src/sdk/index.d.ts' }, 0, 'entradas publicadas: 2'],
    ['rule5-unenumerable-dotted-key', (s) => {
      s.pkg.exports['./models.satellites'] = './build/src/models_satellites.js'
      s.files['api-extractor.models.satellites.json'] = { extends: './api-extractor.json', mainEntryPointFilePath: '<projectFolder>/build/src/models_satellites.d.ts', apiReport: { enabled: true, reportFileName: 'thing.ms.api.md' } }
      s.goldens.push('thing.ms.api.md')
    }, 1, 'cannot enumerate'],
    ['rule5-null-two-segment-key', (s) => {
      s.pkg.exports['./models/satellites'] = './build/src/models/satellites/index.js'
      s.files['api-extractor.models-satellites.json'] = { extends: './api-extractor.json', mainEntryPointFilePath: '<projectFolder>/build/src/models/satellites/index.d.ts', apiReport: { enabled: true, reportFileName: 'thing.ms.api.md' } }
      s.goldens.push('thing.ms.api.md')
    }, 0, 'entradas publicadas: 3'],
    ['rule6-no-exports', (s) => { delete s.pkg.exports }, 1, 'declares no exports map'],
    // The shape that escaped the first version entirely.
    ['rule6-conditional-types-first', (s) => {
      s.pkg.exports['./sdk'] = { types: './build/src/sdk/index.d.ts', import: './build/src/sdk/index.js' }
    }, 0, 'entradas publicadas: 2'],
    ['rule6-conditional-no-runtime', (s) => {
      s.pkg.exports['./sdk'] = { types: './build/src/sdk/index.d.ts' }
    }, 1, 'exports key ./sdk is the condition object { types }, and the shapes this gate admits'],
    ['rule6-conditional-missing-config', (s) => {
      s.pkg.exports['./sdk'] = { types: './build/src/sdk/index.d.ts', import: './build/src/sdk/index.js' }
      delete s.files['api-extractor.sdk.json']
      s.goldens = ['thing.api.md']
    }, 1, 'has no api-extractor config'],
    ['package-json-export-is-not-a-surface', (s) => { s.pkg.exports['./package.json'] = './package.json' }, 0, 'entradas publicadas: 2'],
    // Rule 7: the `types` condition is the twin of the runtime target, at the top and nested.
    ['rule7-types-not-the-twin', (s) => {
      s.pkg.exports['./sdk'] = { types: './build/src/sdk/narrow.d.ts', import: './build/src/sdk/index.js' }
    }, 1, 'names ./build/src/sdk/narrow.d.ts as its types condition'],
    // The closed shape. Every refusal below is a spelling the closing round of 2026-10-06 compiled a host
    // against, and got TS2305 on a name both gates admitted, or a neighbour of one; the key-order walk
    // written first in reply still passed the object-valued and the array-valued `types`.
    ['shape-refuses-a-nested-condition', (s) => {
      s.pkg.exports['./sdk'] = { import: { types: './build/src/narrow.d.ts', default: './build/src/sdk/index.js' } }
    }, 1, 'exports key ./sdk is the condition object { import } with a value that is not a string'],
    // Refused although a host reads the twin through it: the vocabulary is closed, not modelled.
    ['shape-refuses-a-nested-twin', (s) => {
      s.pkg.exports['./sdk'] = { import: { types: './build/src/sdk/index.d.ts', default: './build/src/sdk/index.js' } }
    }, 1, 'exports key ./sdk is the condition object { import } with a value that is not a string'],
    ['shape-refuses-a-versioned-types-condition', (s) => {
      s.pkg.exports['./sdk'] = { 'types@>=5.0': './build/src/sdk/narrow.d.ts', types: './build/src/sdk/index.d.ts', import: './build/src/sdk/index.js' }
    }, 1, 'exports key ./sdk is the condition object { types@>=5.0, types, import }'],
    ['shape-refuses-node-before-import', (s) => {
      s.pkg.exports['./sdk'] = { node: './build/src/sdk/narrow.js', import: './build/src/sdk/index.js' }
    }, 1, 'exports key ./sdk is the condition object { node, import }'],
    ['shape-refuses-default-before-import', (s) => {
      s.pkg.exports['./sdk'] = { default: './build/src/sdk/narrow.js', import: './build/src/sdk/index.js' }
    }, 1, 'exports key ./sdk is the condition object { default, import }'],
    ['shape-refuses-a-second-runtime-condition', (s) => {
      s.pkg.exports['./sdk'] = { import: './build/src/sdk/index.js', default: './build/src/sdk/narrow.js' }
    }, 1, 'exports key ./sdk is the condition object { import, default }'],
    ['shape-refuses-an-object-valued-types', (s) => {
      s.pkg.exports['./sdk'] = { types: { import: './build/src/sdk/narrow.d.ts' }, import: './build/src/sdk/index.js' }
    }, 1, 'exports key ./sdk is the condition object { types, import } with a value that is not a string'],
    ['shape-refuses-an-array-valued-types', (s) => {
      s.pkg.exports['./sdk'] = { types: ['./build/src/sdk/narrow.d.ts'], import: './build/src/sdk/index.js' }
    }, 1, 'exports key ./sdk is the condition object { types, import } with a value that is not a string'],
    // A `types` after `import` is one no host reads, since both stop at the first key that matches.
    ['shape-refuses-types-after-import', (s) => {
      s.pkg.exports['./sdk'] = { import: './build/src/sdk/index.js', types: './build/src/sdk/index.d.ts' }
    }, 1, 'exports key ./sdk is the condition object { import, types }'],
    ['shape-refuses-an-array-value', (s) => {
      s.pkg.exports['./sdk'] = ['./build/src/sdk/index.js']
    }, 1, 'exports key ./sdk is an exports value of type array'],
    ['shape-null-import-alone', (s) => {
      s.pkg.exports['./sdk'] = { import: './build/src/sdk/index.js' }
    }, 0, 'entradas publicadas: 2'],
    // An `exports` object of conditions has keys that are not subpaths; read as subpaths, `types` and
    // `import` would each have asked for a config.
    ['shape-refuses-conditions-at-the-top', (s) => {
      s.pkg.exports = { types: './build/src/index.d.ts', import: './build/src/index.js' }
    }, 1, 'exports key types is not "." or a "./" subpath'],
    ['shape-refuses-a-subpath-pattern', (s) => {
      s.pkg.exports['./features/*'] = './build/src/features/*.js'
    }, 1, 'exports key ./features/* is a subpath pattern'],
    ['rule7-null-mjs-twin', (s) => {
      s.pkg.exports['./sdk'] = { types: './build/src/sdk/index.d.mts', import: './build/src/sdk/index.mjs' }
      s.files['api-extractor.sdk.json'].mainEntryPointFilePath = '<projectFolder>/build/src/sdk/index.d.mts'
    }, 0, 'entradas publicadas: 2'],
    ['jsonc-comments-and-trailing-commas', (s) => {
      s.files['api-extractor.sdk.json'] =
        '/* block */\n{\n  // the path below contains // inside a string\n  "extends": "./api-extractor.json",\n  "mainEntryPointFilePath": "<projectFolder>/build/src/sdk/index.d.ts",\n  "apiReport": { "enabled": true, "reportFileName": "thing.sdk.api.md", },\n}\n'
    }, 0, 'entradas publicadas: 2'],
    // The string this gate must not rewrite while removing trailing commas. It sits in a report folder
    // because rule 8 refuses it as a report name, and the golden is looked for under that folder.
    ['jsonc-comma-brace-inside-a-string', (s) => {
      s.files['api-extractor.sdk.json'] = {
        extends: './api-extractor.json',
        mainEntryPointFilePath: '<projectFolder>/build/src/sdk/index.d.ts',
        apiReport: { enabled: true, reportFolder: '<projectFolder>/odd, }etc/', reportFileName: 'thing.sdk.api.md' },
      }
      s.goldens = ['thing.api.md', 'odd, }etc/thing.sdk.api.md']
    }, 0, 'entradas publicadas: 2'],
    // Rule 8: the golden is the file api-extractor 7.59.1 compares. An extension-less name is its base,
    // as api-extractor's schema recommends, so the golden is `<name>.api.md` and not `<name>`; the first
    // version read `etc/thing.sdk`, which is the file the sole writer then wrote, in a loop.
    ['rule8-null-extensionless-name', (s) => {
      s.files['api-extractor.sdk.json'].apiReport.reportFileName = 'thing.sdk'
    }, 0, 'entradas publicadas: 2'],
    ['rule8-extensionless-name-is-not-the-golden', (s) => {
      s.files['api-extractor.sdk.json'].apiReport.reportFileName = 'thing.sdk'
      s.goldens = ['thing.api.md', 'thing.sdk']
    }, 1, 'names golden etc/thing.sdk.api.md, which does not exist'],
    ['rule8-null-unscoped-token', (s) => {
      s.files['api-extractor.sdk.json'].apiReport.reportFileName = '<unscopedPackageName>.sdk'
    }, 0, 'entradas publicadas: 2'],
    ['rule8-refuses-another-token', (s) => {
      s.files['api-extractor.sdk.json'].apiReport.reportFileName = '<packageName>.sdk.api.md'
    }, 1, 'apiReport.reportFileName "<packageName>.sdk.api.md" is not a plain file name'],
    ['rule8-refuses-a-second-variant', (s) => {
      s.files['api-extractor.sdk.json'].apiReport.reportVariants = ['public', 'complete']
    }, 1, 'apiReport.reportVariants is ["public","complete"]'],
    // Inherited from the base config, where the four configs it was written against put such settings.
    ['rule8-refuses-an-inherited-variant', (s) => {
      s.files['api-extractor.json'].apiReport.reportVariants = ['complete', 'beta']
    }, 1, 'api-extractor.sdk.json: apiReport.reportVariants is ["complete","beta"]'],
    ['rule8-null-complete-alone', (s) => {
      s.files['api-extractor.sdk.json'].apiReport.reportVariants = ['complete']
    }, 0, 'entradas publicadas: 2'],
  ]

  let failed = 0
  for (const [name, mutate, expectedCode, needle] of cases) {
    const dir = fixture(root, name, mutate)
    const r = spawnSelf(['--package', dir], root)
    const ok = r.code === expectedCode && r.out.includes(needle)
    if (!ok) failed++
    const first = (r.out.split('\n').find((l) => l.startsWith('VIOLACION')) || r.out.split('\n')[0] || '').trim()
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(36)} exit=${r.code} (want ${expectedCode})  ${first.slice(0, 96)}`)
  }

  // Cases about the RUN rather than about one package. Each spawns the script too.
  const runCases = [
    ['no-packages-dir-is-not-a-pass', [], (cwd) => mkdirSync(join(cwd, 'empty'), { recursive: true }) && 'empty', 1, 'A run with no subject is not a pass'],
    ['package-flag-with-no-value', ['--package'], () => '.', 1, 'this run does not take --package with no directory after it'],
    ['package-that-does-not-exist', ['--package', join(root, 'nope')], () => '.', 1, 'has no package.json'],
    ['unknown-argument-is-refused', ['--pakage', join(root, 'compliant')], () => '.', 1, 'this run does not take --pakage'],
    // The equals form names one package and the run judges that one: before, it named nothing, and the
    // run judged every package under packages/ instead.
    ['package-equals-form-names-one', ['--package=packages/good'], (cwd) => {
      const eq = join(cwd, 'eqroot', 'packages')
      mkdirSync(eq, { recursive: true })
      fixture(eq, 'good', null)
      fixture(eq, 'bad', (s) => { delete s.files['api-extractor.sdk.json']; s.goldens = ['thing.api.md'] })
      return 'eqroot'
    }, 0, 'paquetes: 1   entradas publicadas: 2'],
  ]
  for (const [name, args, prep, expectedCode, needle] of runCases) {
    const sub = prep(root)
    const cwd = sub === '.' ? root : join(root, sub)
    const r = spawnSelf(args, cwd)
    const ok = r.code === expectedCode && r.out.includes(needle)
    if (!ok) failed++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(36)} exit=${r.code} (want ${expectedCode})`)
  }

  // The run over a real workspace root, which is the shape this gate ships for.
  const ws = join(root, 'workspace')
  mkdirSync(join(ws, 'packages'), { recursive: true })
  fixture(join(ws, 'packages'), 'good', null)
  fixture(join(ws, 'packages'), 'bad', (s) => { delete s.files['api-extractor.sdk.json']; s.goldens = ['thing.api.md'] })
  const wsRun = spawnSelf([], ws)
  const wsOk = wsRun.code === 1 && wsRun.out.includes('paquetes: 2') && wsRun.out.includes('has no api-extractor config')
  if (!wsOk) failed++
  console.log(`  ${wsOk ? 'ok  ' : 'FAIL'}  ${'workspace-walk-finds-both'.padEnd(36)} exit=${wsRun.code} (want 1)`)

  rmSync(root, { recursive: true, force: true })
  console.log(`\ncasos: ${cases.length + runCases.length + 1}   fallos: ${failed}`)
  process.exit(failed ? 1 : 0)
}

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()

  const asked = subjects(process.argv.slice(2))
  if (asked.error) {
    console.log('paquetes: 0   entradas publicadas: 0   configs: 0')
    console.log(`VIOLACION  ${asked.error}`)
    process.exit(1)
  }
  const dirs = asked.dirs
  if (dirs.length === 0) {
    console.log('paquetes: 0   entradas publicadas: 0   configs: 0')
    console.log(
      'VIOLACION  no package was found to judge. Name one with --package <dir>, or run this from a ' +
        'root with packages/. A run with no subject is not a pass.'
    )
    process.exit(1)
  }

  let entries = 0
  let configs = 0
  let nonCode = 0
  const violations = []
  for (const dir of dirs) {
    const r = inspect(dir)
    entries += r.entries
    configs += r.configs
    nonCode += r.nonCode || 0
    violations.push(...r.violations)
  }

  console.log(
    `paquetes: ${dirs.length}   entradas publicadas: ${entries}   configs: ${configs}` +
      (nonCode ? `   no-codigo declarados: ${nonCode}` : '')
  )
  for (const v of violations) console.log(`VIOLACION  ${v}`)
  if (violations.length) process.exit(1)
}
