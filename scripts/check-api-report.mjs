#!/usr/bin/env node
/**
 * The api-extractor golden-diff gate, carried from the monorepo sol replaces at `e861abd`, with
 * ABI-02 added and every way of passing without verifying anything removed.
 *
 * WHAT IT DOES. For every api-extractor config in every package: refuse a golden carrying the
 * detector's own diagnostics, refuse a config that has disarmed those diagnostics, refuse a config
 * that writes no report, then regenerate the rollup and diff it against its committed golden.
 *
 * WHAT CHANGED IN THE CARRY. The frozen version could pass without verifying a single surface in
 * three ways, and `03-abi.md` records where that leads: sixteen of twenty entry points produced no
 * diff on any change and 49 warnings sat committed inside the goldens as expected content.
 *
 *   1. ABI-02, and its subject is the DIAGNOSTIC and not the word `Warning:`. api-extractor writes
 *      the same message in two shapes, `// Warning: (ae-forgotten-export) ...` and
 *      `// src/tenancy.ts:147:21 - (ae-forgotten-export) ...`, and only the first carries the prefix.
 *      Measured on the frozen tree, the golden `03-abi.md` section 2 names holds 43 of the first and
 *      6 of the second, which is the 49 that section reports and had never observed. The scan runs
 *      first and needs no api-extractor, so it is the half that works in a tree with no
 *      `node_modules`, which is the tree this was carried into.
 *   2. No configs found, and no packages found, were `Skipping` and exit 0. Both are violations now.
 *   3. Nothing built was `Skipping` and exit 0.
 *
 * WHAT ITS OWN CLOSING ROUND FOUND, AND IT WAS WORSE THAN WHAT THE CARRY FIXED.
 *
 *   - **Change 3 was unreachable code.** `ExtractorConfig.loadFileAndPrepare` validates that
 *     `mainEntryPointFilePath` exists and throws when it does not, so the `existsSync` guard behind
 *     it could never be true, the "entry not built" violation was dead, and the unhandled throw
 *     aborted the loop so that every diagnostic already found was discarded unprinted. The entry is
 *     now checked textually BEFORE the loader runs, both the loader and the extractor run inside
 *     try/catch, and the summary is printed from a `finally` so a failure mid-loop still reports
 *     what was found.
 *   - **One word in a config disarmed a surface.** `apiReport.enabled: false` makes `Extractor.invoke`
 *     return success and no change unconditionally, so the surface read as verified while nothing
 *     watched it. A disabled report is a violation, here and in ABI-01's rule 3.
 *   - **And one line disarmed the alarm itself.** The diagnostics reach the golden only because
 *     api-extractor's bundled defaults set `addToApiReportFile: true` on six message ids, and that
 *     switch is independent of `logLevel`. Overriding it to false in a package's own config removes
 *     every diagnostic line from the golden without touching a byte of source, and ABI-02 then has
 *     nothing to find. Measured: the frozen main entry produces 40,720 bytes with 49 diagnostics
 *     honestly, and 34,454 bytes with zero when that one override is added. So the effective
 *     `messages` block is read and an override that reduces the report is refused.
 *   - **The self-test asserted the exported helpers and never the script.** Eleven of fourteen
 *     planted mutations survived it, including turning `localBuild: false` into `true`, which makes
 *     this gate overwrite the very golden it is diffing. Every case now spawns the real script.
 *
 * WHAT IT CANNOT TELL. Whether a surface has a golden at all: that is `check-api-entry-coverage.mjs`
 * and ABI-01, which this gate imports its config naming and golden resolving from, so the two cannot
 * drift apart on where a golden lives.
 *
 * Run:    node scripts/check-api-report.mjs [--package <dir>]...   (after a build)
 * Test:   node scripts/check-api-report.mjs --self-test
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync, statSync } from 'node:fs'
import { join, basename, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { parseJsonc, goldenOf, subjects, declarationFor } from './check-api-entry-coverage.mjs'

const SELF = fileURLToPath(import.meta.url)

/** How a config is discovered. Kept identical to the frozen gate so the carry is a carry. */
export const isConfig = (f) => /^api-extractor(\.[^.]+)?\.json$/.test(f)

/**
 * ABI-02's subject: a line carrying an api-extractor message code, which both shapes of the same
 * diagnostic have and which is what the tool actually writes.
 */
export const DIAGNOSTIC = /(^|\s)Warning:|\((?:ae|tsdoc)-[a-z0-9-]+\)/

/**
 * The message ids api-extractor's bundled defaults put INTO the report. Read from the installed
 * api-extractor when it can be found, so a version that adds a seventh is covered without an edit
 * here, and falling back to this snapshot of 7.58.9 with a printed note when it cannot.
 */
export const DEFAULT_REPORTED = [
  'ae-forgotten-export',
  'ae-incompatible-release-tags',
  'ae-internal-missing-underscore',
  'ae-internal-mixed-release-tag',
  'ae-unresolved-inheritdoc-reference',
  'ae-unresolved-inheritdoc-base',
]

/** Where api-extractor lives, or null. `SOL_API_EXTRACTOR` names a tree to borrow it from. */
export function findExtractor(cwd = process.cwd()) {
  const env = process.env.SOL_API_EXTRACTOR
  if (env && existsSync(env)) return env
  try {
    return createRequire(join(cwd, 'noop.js')).resolve('@microsoft/api-extractor')
  } catch {
    return null
  }
}

/** The ids that the installed api-extractor puts into the report, derived when possible. */
export function reportedIds(extractorPath) {
  if (!extractorPath) return { ids: DEFAULT_REPORTED, derived: false }
  const defaults = resolve(extractorPath, '..', 'schemas', 'api-extractor-defaults.json')
  if (!existsSync(defaults)) return { ids: DEFAULT_REPORTED, derived: false }
  const parsed = parseJsonc(readFileSync(defaults, 'utf8'), 'api-extractor-defaults.json')
  if (parsed.error) return { ids: DEFAULT_REPORTED, derived: false }
  const block = parsed.value?.messages?.extractorMessageReporting || {}
  const ids = Object.entries(block)
    .filter(([, v]) => v && v.addToApiReportFile === true)
    .map(([k]) => k)
  return ids.length ? { ids, derived: true } : { ids: DEFAULT_REPORTED, derived: false }
}

/** One violation per line of a golden carrying a diagnostic. The count is the measurement. */
export function warningsIn(goldenPath, label) {
  const v = []
  const text = readFileSync(goldenPath, 'utf8')
  const lines = text.split(/\r?\n/)
  for (let i = 0; i < lines.length; i++) {
    if (DIAGNOSTIC.test(lines[i])) {
      v.push(`${label}: golden carries an api-extractor diagnostic at line ${i + 1}: ${lines[i].trim().slice(0, 120)}`)
    }
  }
  return v
}

/**
 * An override that takes a diagnostic OUT of the report. `logLevel: none` alone does not: the two
 * switches are independent, and the frozen tree silences the console while still writing the lines.
 * What removes them is `addToApiReportFile: false`, on `default` or on one of the reported ids.
 */
export function disarmed(effectiveMessages, ids, label, where) {
  const v = []
  const block = effectiveMessages?.extractorMessageReporting || {}
  if (block.default && block.default.addToApiReportFile === false) {
    v.push(`${label}: ${where} sets extractorMessageReporting.default.addToApiReportFile false, which empties every golden of its diagnostics`)
  }
  for (const id of ids) {
    if (block[id] && block[id].addToApiReportFile === false) {
      v.push(`${label}: ${where} sets ${id}.addToApiReportFile false, so that diagnostic never reaches a golden and ABI-02 has nothing to find`)
    }
  }
  return v
}

/** Every config in a package directory, with its golden, its entry and its effective messages. */
export function configsOf(dir) {
  const pkgPath = join(dir, 'package.json')
  if (!existsSync(pkgPath)) return { error: `${dir}: has no package.json` }
  const parsed = parseJsonc(readFileSync(pkgPath, 'utf8'), `${dir}/package.json`)
  if (parsed.error) return { error: parsed.error }
  const pkgName = parsed.value.name || basename(dir)

  const names = readdirSync(dir).filter(isConfig).sort()
  let base = null
  if (names.includes('api-extractor.json')) {
    const bp = parseJsonc(readFileSync(join(dir, 'api-extractor.json'), 'utf8'), `${pkgName}/api-extractor.json`)
    if (bp.error) return { error: bp.error }
    base = bp.value
  }

  const out = []
  for (const name of names) {
    const p = parseJsonc(readFileSync(join(dir, name), 'utf8'), `${pkgName}/${name}`)
    if (p.error) return { error: p.error }
    const inherited = name === 'api-extractor.json' ? null : base
    const g = goldenOf(p.value, pkgName, inherited)
    const entryRaw = p.value.mainEntryPointFilePath || inherited?.mainEntryPointFilePath || ''
    out.push({
      name,
      pkgName,
      dir,
      configPath: join(dir, name),
      goldenPath: join(dir, g.folder, g.file),
      enabled: g.enabled,
      entry: entryRaw ? resolve(dir, entryRaw.replace('<projectFolder>/', '')) : null,
      messages: { ...(inherited?.messages || {}), ...(p.value.messages || {}) },
      label: `${pkgName}:${name}`,
    })
  }
  return { configs: out }
}

// ---------------------------------------------------------------------------------------------
// The self-test. Every case SPAWNS this script.
// ---------------------------------------------------------------------------------------------

function spawnSelf(args, cwd, env) {
  try {
    const out = execFileSync(process.execPath, [SELF, ...args], {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
      env: { ...process.env, ...(env || {}) },
    })
    return { code: 0, out }
  } catch (e) {
    return { code: typeof e.status === 'number' ? e.status : 1, out: `${e.stdout || ''}${e.stderr || ''}` }
  }
}

function fixture(root, name, mutate) {
  const dir = join(root, name)
  mkdirSync(join(dir, 'build', 'src', 'sdk'), { recursive: true })
  mkdirSync(join(dir, 'etc'), { recursive: true })
  const state = {
    pkg: { name: '@scope/thing', exports: { '.': './build/src/index.js', './sdk': './build/src/sdk/index.js' } },
    files: {
      // The three `enabled` blocks are required by api-extractor's own schema, not decoration: a
      // config without them fails validation, the diff half never runs, and the two cases below
      // then pass identically on a gate that has been mutated to rewrite its own goldens.
      'api-extractor.json': {
        mainEntryPointFilePath: '<projectFolder>/build/src/index.d.ts',
        apiReport: { enabled: true, reportFolder: '<projectFolder>/etc/' },
        docModel: { enabled: false },
        dtsRollup: { enabled: false },
        tsdocMetadata: { enabled: false },
      },
    },
    goldens: { 'thing.api.md': '## API Report\n\nexport declare function a(): void;\n' },
    declarations: ['build/src/index.d.ts'],
  }
  mutate?.(state)
  // A tsconfig naming the entry, because without one api-extractor never completes an analysis and
  // the two diff-half cases below pass for the wrong reason: the first version of this fixture had
  // no tsconfig, every extraction failed, the golden was never rewritten whatever `localBuild` said,
  // and the mutation that makes this gate overwrite its own subject survived the self-test.
  writeFileSync(
    join(dir, 'tsconfig.json'),
    JSON.stringify({ compilerOptions: { target: 'ES2022', skipLibCheck: true }, files: ['build/src/index.d.ts'] }, null, 2)
  )
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.0.0', ...state.pkg }, null, 2))
  for (const [f, body] of Object.entries(state.files)) {
    writeFileSync(join(dir, f), typeof body === 'string' ? body : JSON.stringify(body, null, 2))
  }
  for (const [g, body] of Object.entries(state.goldens)) writeFileSync(join(dir, 'etc', g), body)
  for (const d of state.declarations) writeFileSync(join(dir, d), 'export declare function a(): void;\n')
  return dir
}

function selfTest() {
  const root = join(tmpdir(), 'sol-abi02-selftest')
  rmSync(root, { recursive: true, force: true })
  mkdirSync(root, { recursive: true })
  const extractor = findExtractor(process.cwd())

  // Cases that need no api-extractor. Each spawns the script and asserts its exit code.
  const cases = [
    ['clean-reaches-the-diff-half', null, 1, 'is not installed'],
    ['abi02-short-form', (s) => { s.goldens['thing.api.md'] = '## API\n\nWarning: (ae-missing-release-tag) "a" is missing a release tag\n' }, 1, 'diagnostic at line 3'],
    ['abi02-long-form-no-prefix', (s) => { s.goldens['thing.api.md'] = '## API\n\n// src/tenancy.ts:147:21 - (ae-forgotten-export) The symbol "run" needs exporting\n' }, 1, 'diagnostic at line 3'],
    ['abi02-tsdoc-category', (s) => { s.goldens['thing.api.md'] = '## API\n\n// Warning: (tsdoc-escape-right-brace) The "}" should be escaped\n' }, 1, 'diagnostic at line 3'],
    ['abi02-null-the-word-in-prose', (s) => { s.goldens['thing.api.md'] = '## API\n\nThis surface warns callers about nothing.\n' }, 1, 'is not installed'],
    ['abi02-null-symbol-named-warning', (s) => { s.goldens['thing.api.md'] = '## API\n\nexport declare function warningFor(x: string): void;\n' }, 1, 'is not installed'],
    ['golden-missing', (s) => { s.goldens = {} }, 1, 'which does not exist'],
    ['report-disabled', (s) => { s.files['api-extractor.json'].apiReport.enabled = false }, 1, 'writes no report'],
    ['entry-not-built', (s) => { s.declarations = [] }, 1, 'entry not built'],
    ['disarmed-per-id', (s) => { s.files['api-extractor.json'].messages = { extractorMessageReporting: { 'ae-forgotten-export': { logLevel: 'warning', addToApiReportFile: false } } } }, 1, 'never reaches a golden'],
    ['disarmed-default', (s) => { s.files['api-extractor.json'].messages = { extractorMessageReporting: { default: { addToApiReportFile: false } } } }, 1, 'empties every golden'],
    ['null-loglevel-none-is-allowed', (s) => { s.files['api-extractor.json'].messages = { extractorMessageReporting: { default: { logLevel: 'none' } } } }, 1, 'is not installed'],
    ['no-config-in-the-package', (s) => { s.files = {}; s.goldens = {} }, 1, 'no api-extractor config was found'],
  ]

  let failed = 0
  for (const [name, mutate, expectedCode, needle] of cases) {
    const dir = fixture(root, name, mutate)
    const r = spawnSelf(['--package', dir], root, { SOL_API_EXTRACTOR: '' })
    const ok = r.code === expectedCode && r.out.includes(needle)
    if (!ok) failed++
    const first = (r.out.split('\n').find((l) => l.startsWith('VIOLACION')) || '').trim()
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(34)} exit=${r.code} (want ${expectedCode})  ${first.slice(0, 92)}`)
  }

  const runCases = [
    ['no-subject-is-not-a-pass', [], 1, 'A run with no subject is not a pass'],
    ['package-that-does-not-exist', ['--package', join(root, 'nope')], 1, 'has no package.json'],
  ]
  for (const [name, args, expectedCode, needle] of runCases) {
    const r = spawnSelf(args, root, { SOL_API_EXTRACTOR: '' })
    const ok = r.code === expectedCode && r.out.includes(needle)
    if (!ok) failed++
    console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(34)} exit=${r.code} (want ${expectedCode})`)
  }

  // The two cases that need a real api-extractor. They are the ones that guard the diff half, and
  // the most dangerous mutation this gate has, `localBuild: false` becoming `true`, is only visible
  // here: it makes the gate rewrite the golden it is diffing. Counted as skipped, never silent.
  let skipped = 0
  if (!extractor) {
    skipped = 2
    console.log(`  skip  ${'diff-half-needs-api-extractor'.padEnd(34)} set SOL_API_EXTRACTOR to run these 2`)
  } else {
    const dir = fixture(root, 'diff-half', (s) => {
      s.goldens['thing.api.md'] = '## API Report File for "@scope/thing"\n\nstale\n'
    })
    const before = readFileSync(join(dir, 'etc', 'thing.api.md'), 'utf8')
    const r = spawnSelf(['--package', dir], root, { SOL_API_EXTRACTOR: extractor })
    const after = readFileSync(join(dir, 'etc', 'thing.api.md'), 'utf8')
    const red = r.code === 1
    const untouched = before === after
    if (!red) failed++
    if (!untouched) failed++
    console.log(`  ${red ? 'ok  ' : 'FAIL'}  ${'stale-golden-goes-red'.padEnd(34)} exit=${r.code} (want 1)`)
    console.log(`  ${untouched ? 'ok  ' : 'FAIL'}  ${'gate-does-not-rewrite-the-golden'.padEnd(34)} ${untouched ? 'golden untouched' : 'GOLDEN WAS REWRITTEN'}`)
  }

  rmSync(root, { recursive: true, force: true })
  console.log(`\ncasos: ${cases.length + runCases.length + 2 - skipped} ejecutados, ${skipped} omitidos   fallos: ${failed}`)
  process.exit(failed ? 1 : 0)
}

if (import.meta.main) {
  if (process.argv.includes('--self-test')) selfTest()

  const violations = []
  let dirs = []
  let all = []
  let goldensRead = 0
  let verified = 0
  let extractorUsed = null
  let idsDerived = false

  // Everything prints from here, so a throw anywhere above still reports what was found.
  const report = () => {
    console.log(
      `paquetes: ${dirs.length}   configs: ${all.length}   goldens leidos: ${goldensRead}   ` +
        `verificados: ${verified}   ids de diagnostico: ${idsDerived ? 'derivados' : 'del snapshot 7.58.9'}`
    )
    for (const v of violations) console.log(`VIOLACION  ${v}`)
  }

  try {
    dirs = subjects(process.argv.slice(2))
    if (dirs.length === 0) {
      violations.push('no package was found to judge. Name one with --package <dir>, or run from a root with packages/. A run with no subject is not a pass.')
    } else {
      for (const dir of dirs) {
        const r = configsOf(dir)
        if (r.error) { violations.push(r.error); continue }
        all.push(...r.configs)
      }
      if (all.length === 0 && violations.length === 0) {
        violations.push('no api-extractor config was found in any package, so no surface is watched.')
      }
    }

    const found = findExtractor()
    extractorUsed = found
    const rep = reportedIds(found)
    idsDerived = rep.derived

    // ABI-02 and the config rules first: they need nothing installed, and neither does asking
    // whether a surface was built, which is why that question lives here rather than behind the
    // extractor. Behind it, it was unreachable in two different ways at once.
    const buildable = new Set()
    for (const c of all) {
      violations.push(...disarmed(c.messages, rep.ids, c.label, 'its effective messages block'))
      if (!c.enabled) {
        violations.push(`${c.label}: apiReport.enabled is not true, so this config writes no report and the surface reads verified while nothing watches it`)
      }
      if (!c.entry) {
        violations.push(`${c.label}: declares no mainEntryPointFilePath`)
      } else if (!existsSync(c.entry)) {
        violations.push(`${c.label}: entry not built (${c.entry} missing), so its golden cannot be verified. Run a build.`)
      } else {
        buildable.add(c.name + '\u0000' + c.dir)
      }
      if (!existsSync(c.goldenPath)) {
        violations.push(`${c.label}: names golden ${c.goldenPath}, which does not exist`)
        continue
      }
      goldensRead++
      violations.push(...warningsIn(c.goldenPath, c.label))
    }

    if (all.length > 0) {
      if (!found) {
        violations.push('@microsoft/api-extractor is not installed, so the golden diff did not run. Install dependencies, or set SOL_API_EXTRACTOR.')
      } else {
        const { Extractor, ExtractorConfig } = await import(pathToFileURL(found).href)
        for (const c of all) {
          // Already reported above as unbuilt or entryless, and the loader below would throw on it.
          if (!buildable.has(c.name + '\u0000' + c.dir)) continue
          let config
          try {
            config = ExtractorConfig.loadFileAndPrepare(c.configPath)
          } catch (e) {
            violations.push(`${c.label}: its config could not be loaded (${String(e.message).split('\n')[0].slice(0, 160)})`)
            continue
          }
          let result
          try {
            // localBuild false is verify mode: it must never overwrite the committed report.
            result = Extractor.invoke(config, { localBuild: false, showVerboseMessages: false })
          } catch (e) {
            violations.push(`${c.label}: extraction threw (${String(e.message).split('\n')[0].slice(0, 160)})`)
            continue
          }
          verified++
          if (!(result.succeeded && !result.apiReportChanged)) {
            const reason = result.apiReportChanged
              ? 'public API changed but the committed etc/*.api.md was not updated'
              : `extraction failed (${result.errorCount} error(s))`
            violations.push(
              `${c.label}: ${reason}. Fix: ( cd ${c.dir} && npx api-extractor run --local --config ${c.name} ) and commit the golden`
            )
          }
        }
      }
    }
  } finally {
    report()
  }

  if (violations.length) process.exit(1)
}
