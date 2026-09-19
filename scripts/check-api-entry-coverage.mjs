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
 *   6. A run that found no package, or a package that publishes nothing, or an `exports` value this
 *      gate cannot reduce to a surface. All three are violations and not skips, because `README.md`
 *      section 4 already records four scripts here that exit zero over a corpus they never walked.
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
 * unwatched. The surface is a runtime condition; `types` is where its declarations are.
 *
 * WHAT IT CANNOT TELL. Whether a golden's CONTENT is right: that is `check-api-report.mjs`, which
 * regenerates and diffs, and ABI-02, which refuses a golden carrying the detector's diagnostics.
 *
 * It reads JSON and nothing else, so it runs in a tree with no `node_modules`.
 *
 * Run:    node scripts/check-api-entry-coverage.mjs [--package <dir>]...
 * Test:   node scripts/check-api-entry-coverage.mjs --self-test
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, mkdirSync, rmSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const SELF = fileURLToPath(import.meta.url)

/** How `check-api-report.mjs` discovers a config. A name this misses is a surface it never sees. */
export const ENUMERATOR = /^api-extractor(\.[^.]+)?\.json$/

/** Every config-shaped name, including the ones the enumerator misses, so rule 5 can report them. */
const CONFIG_SHAPED = /^api-extractor(\..+)?\.json$/

/** Conditions that name a runtime entry. `types` is deliberately not among them; see the docblock. */
const RUNTIME_CONDITIONS = ['import', 'require', 'node', 'default']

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
 * The runtime target an `exports` value publishes. `reason` means this gate cannot reduce the value
 * to a surface, which is a violation rather than a skip: see rule 6.
 */
export function targetOf(value) {
  if (typeof value === 'string') return { target: value }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const k of RUNTIME_CONDITIONS) {
      if (typeof value[k] === 'string') return { target: value[k] }
      if (value[k] && typeof value[k] === 'object') {
        const nested = targetOf(value[k])
        if (nested.target) return nested
      }
    }
    return {
      reason:
        'a conditional export with no runtime target among ' +
        RUNTIME_CONDITIONS.join(', ') +
        '. A `types` condition names declarations, not a surface',
    }
  }
  return { reason: `an exports value of type ${Array.isArray(value) ? 'array' : typeof value}` }
}

/** The declaration file a runtime target implies: `./build/src/x.js` gives `<pkg>/build/src/x.d.ts`. */
export function declarationFor(dir, target) {
  return resolve(dir, target.replace(/^\.\//, '').replace(/\.js$/, '.d.ts'))
}

/** The golden a config resolves to, and whether its report is switched on. */
export function goldenOf(cfg, pkgName, inherited) {
  const report = { ...(inherited?.apiReport || {}), ...(cfg.apiReport || {}) }
  const folder = report.reportFolder || '<projectFolder>/etc/'
  const unscoped = pkgName.includes('/') ? pkgName.split('/').pop() : pkgName
  const file = report.reportFileName || `${unscoped}.api.md`
  return {
    folder: folder.replace('<projectFolder>/', '').replace(/\/$/, ''),
    file,
    // api-extractor defaults this to false, so an absent value is not an enabled report.
    enabled: report.enabled === true,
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
  for (const [key, value] of Object.entries(exportsMap)) {
    const t = targetOf(value)
    if (t.reason) {
      // Rule 6. Not a skip: a value this gate cannot reduce is a surface it cannot watch.
      v.push(`${label}: exports key ${key} is ${t.reason}, so this gate cannot tell what it publishes`)
      continue
    }
    if (/\.(json|md|txt|css)$/.test(t.target)) { declaredNonCode++; continue }
    if (!/\.(js|mjs|cjs)$/.test(t.target)) {
      v.push(`${label}: exports key ${key} publishes ${t.target}, which is neither a code file nor a declared non-code asset`)
      continue
    }
    surfaces.set(key, t.target)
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
    const goldenPath = join(dir, g.folder, g.file)
    if (!existsSync(goldenPath)) {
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

/** Package directories to judge: those named on the command line, else every workspace package. */
export function subjects(argv, root = process.cwd()) {
  const named = []
  for (let i = 0; i < argv.length; i++) if (argv[i] === '--package') named.push(argv[i + 1])
  if (named.length) return named.filter(Boolean)
  const pkgs = join(root, 'packages')
  if (!existsSync(pkgs)) return []
  return readdirSync(pkgs)
    .map((p) => join(pkgs, p))
    .filter((p) => statSync(p).isDirectory() && existsSync(join(p, 'package.json')))
    .sort()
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
  for (const g of state.goldens) writeFileSync(join(dir, 'etc', g), '## API Report\n')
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
    }, 1, 'cannot tell what it publishes'],
    ['rule6-conditional-missing-config', (s) => {
      s.pkg.exports['./sdk'] = { types: './build/src/sdk/index.d.ts', import: './build/src/sdk/index.js' }
      delete s.files['api-extractor.sdk.json']
      s.goldens = ['thing.api.md']
    }, 1, 'has no api-extractor config'],
    ['package-json-export-is-not-a-surface', (s) => { s.pkg.exports['./package.json'] = './package.json' }, 0, 'entradas publicadas: 2'],
    ['jsonc-comments-and-trailing-commas', (s) => {
      s.files['api-extractor.sdk.json'] =
        '/* block */\n{\n  // the path below contains // inside a string\n  "extends": "./api-extractor.json",\n  "mainEntryPointFilePath": "<projectFolder>/build/src/sdk/index.d.ts",\n  "apiReport": { "enabled": true, "reportFileName": "thing.sdk.api.md", },\n}\n'
    }, 0, 'entradas publicadas: 2'],
    // The string this gate must not rewrite while removing trailing commas.
    ['jsonc-comma-brace-inside-a-string', (s) => {
      s.files['api-extractor.sdk.json'] = {
        extends: './api-extractor.json',
        mainEntryPointFilePath: '<projectFolder>/build/src/sdk/index.d.ts',
        apiReport: { enabled: true, reportFileName: 'odd, }name.api.md' },
      }
      s.goldens = ['thing.api.md', 'odd, }name.api.md']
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
    ['package-flag-with-no-value', ['--package'], () => '.', 1, 'A run with no subject is not a pass'],
    ['package-that-does-not-exist', ['--package', join(root, 'nope')], () => '.', 1, 'has no package.json'],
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

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()

  const dirs = subjects(process.argv.slice(2))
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
