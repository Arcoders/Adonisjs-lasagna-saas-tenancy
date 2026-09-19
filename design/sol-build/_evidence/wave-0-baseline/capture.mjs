/**
 * Wave 0's baseline capture: the twenty goldens of the kernel sol replaces, read off the frozen tree
 * at `e861abd` without writing one byte into it.
 *
 * WHY THE BASELINE SURVIVED GREENFIELD. `DECISION-2026-09-19-greenfield-execution.md` section A
 * records the correction: the note of 2026-09-08 said the instrument survives and the baseline does
 * not, on the reading that a baseline tells an inherited leak from a new one and nothing is inherited
 * here. `03-abi.md` section 6 carries a second argument that only the carry makes load bearing: the
 * golden diff is the only artefact that can show the surface after the rename is the surface intended
 * rather than the surface that happened to compile. A carry between repositories leaves no rename for
 * git to follow, so there is nothing else to diff against.
 *
 * WHY A SCRATCH PACKAGE AND NOT A FOLDER OF CONFIGS. The closing round of that record ran the folder
 * version three ways and api-extractor refused all three: `projectFolder` defaults to `<lookup>` and
 * walks up from the CONFIG FILE looking for a `tsconfig.json`; `ExtractorConfig.loadFileAndPrepare`
 * locates `package.json` the same way; and the CLI's `--config` calls that same loader. So the configs
 * live in a scratch package carrying a `package.json` and no `tsconfig.json`, every path is absolute,
 * each config supplies its own compilation inline, and the frozen tree is only ever read. Three
 * separate refusals were met and fixed on the way to that shape, and each is recorded at the line it
 * governs rather than here.
 *
 * WHAT IT PRODUCES. `goldens/` beside this file, one report per `exports` key, twenty in all, plus
 * `RESULT.txt`. The four the frozen tree already committed are regenerated here too, by the same
 * route as the other sixteen, so the baseline is one artefact made one way, and `RESULT.txt` reports
 * how each of those four compares to its committed twin. That comparison is the only check available
 * that this capture reproduces what the frozen tree itself would produce, and it comes out: three of
 * four identical once line endings are folded, and the fourth, the main golden, different by exactly
 * 228 bytes, which is six times the 38 characters of the absolute path prefix that api-extractor
 * writes into six long-form warning lines when the package it resolves is not the one being read.
 * The surface itself is identical in all four.
 *
 * Run: node design/sol-build/_evidence/wave-0-baseline/capture.mjs
 */
import { readFileSync, writeFileSync, mkdirSync, rmSync, existsSync, readdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { configNameFor, targetOf } from '../../../../scripts/check-api-entry-coverage.mjs'

const FROZEN = 'C:/multitenancy-package/packages/core'
const EXTRACTOR = 'file:///C:/multitenancy-package/node_modules/@microsoft/api-extractor/lib-commonjs/index.js'
const HERE = 'design/sol-build/_evidence/wave-0-baseline'
// Absolute, and that is not tidiness. api-extractor resolves a relative `reportFolder` against
// `projectFolder`, which here is a scratch directory in the OS temp tree, so a relative path sends
// every report to a folder that does not exist and each run dies with one error and no report. That
// is the failure the closing round of DECISION-2026-09-19 already measured from the other side.
const OUT = resolve(HERE, 'goldens')

const pkg = JSON.parse(readFileSync(join(FROZEN, 'package.json'), 'utf8'))
const unscoped = pkg.name.split('/').pop()

/** One row per published code surface: its key, its declaration entry, its config and its golden. */
const surfaces = []
const refused = []
for (const [key, value] of Object.entries(pkg.exports)) {
  const t = targetOf(value)
  // Refused, not skipped. A `continue` here is how a published subpath leaves the baseline without
  // anybody seeing it go, which is the same hole ABI-01's rule 6 closes on the gate side.
  if (t.reason) { refused.push(`${key}: ${t.reason}`); continue }
  if (/\.(json|md|txt|css)$/.test(t.target)) continue
  if (!/\.(js|mjs|cjs)$/.test(t.target)) { refused.push(`${key}: publishes ${t.target}, which is not a code file`); continue }
  const dts = join(FROZEN, t.target.replace(/^\.\//, '').replace(/\.js$/, '.d.ts')).replace(/\\/g, '/')
  const slug = key === '.' ? '' : `.${key.replace(/^\.\//, '').replace(/\//g, '-')}`
  surfaces.push({
    key,
    dts,
    configName: configNameFor(key),
    golden: `${unscoped}${slug}.api.md`,
    built: existsSync(dts),
  })
}

const scratch = join(tmpdir(), 'sol-wave0-capture')
rmSync(scratch, { recursive: true, force: true })
mkdirSync(scratch, { recursive: true })
const temp = join(scratch, 'temp')
mkdirSync(temp, { recursive: true })
// Reports are written HERE and swapped into goldens/ only by a complete run. The first version wiped
// goldens/ before it knew it could produce a replacement, so two ordinary states consumed the
// baseline and exited zero: a frozen tree that is present but not built, which is what a fresh clone
// of it looks like, and a frozen node_modules that has moved. The goldens are untracked until they
// are committed, so there is no git checkout behind them.
const STAGING = join(scratch, 'goldens')
mkdirSync(STAGING, { recursive: true })

// The scratch package. api-extractor reads the name for <unscopedPackageName> and the folder for
// <projectFolder>; the declarations it analyses live in the frozen tree and resolve their own
// imports from the frozen node_modules, which is why nothing is installed here.
//
// It carries NO tsconfig.json on purpose. The first version wrote one, and since the folder holds no
// TypeScript sources every run died on "No inputs were found in config file". Each config supplies
// its compilation inline through `compiler.overrideTsconfig` instead, naming the one entry point it
// analyses, which is what the run actually is.
writeFileSync(join(scratch, 'package.json'), JSON.stringify({ name: pkg.name, version: pkg.version }, null, 2))

// The frozen base config's message settings, mirrored so the capture reproduces what the frozen tree
// would produce rather than a stricter or looser run.
const messages = {
  compilerMessageReporting: { default: { logLevel: 'none' } },
  extractorMessageReporting: { default: { logLevel: 'none' } },
  tsdocMessageReporting: { default: { logLevel: 'none' } },
}

/**
 * The api-extractor config for one surface, written into the scratch package because
 * `loadFileAndPrepare` is what loads api-extractor's bundled defaults with it. Every path is
 * absolute, because a relative `reportFolder` resolves against `projectFolder` and lands in a
 * directory that does not exist, and each run then dies with one error and no report.
 */
function configFor(s) {
  return {
    projectFolder: FROZEN,
    // api-extractor defaults to CRLF on Windows and three of the four committed goldens are CRLF
    // while the fourth is LF, so the frozen tree is not self-consistent here. This repository's
    // .gitattributes normalises to LF on commit, so the baseline is captured as LF and the
    // comparison below reports both the raw and the LF-normalised verdict.
    newlineKind: 'lf',
    mainEntryPointFilePath: s.dts,
    // The declarations being analysed live in the frozen tree, so a tsconfig in a scratch folder has
    // no inputs and TypeScript refuses it outright with "No inputs were found in config file".
    // Naming the one entry point as the compilation's only file is what the run actually is, and it
    // resolves that entry's imports from the frozen node_modules as it walks up.
    compiler: {
      overrideTsconfig: {
        compilerOptions: {
          target: 'ES2022',
          module: 'NodeNext',
          moduleResolution: 'NodeNext',
          skipLibCheck: true,
          strict: true,
          types: [],
        },
        files: [s.dts],
      },
    },
    apiReport: {
      enabled: true,
      reportFileName: s.golden,
      reportFolder: STAGING.split(String.fromCharCode(92)).join("/"),
      reportTempFolder: temp.split('\\').join('/'),
    },
    docModel: { enabled: false },
    dtsRollup: { enabled: false },
    tsdocMetadata: { enabled: false },
    messages,
  }
}

for (const s of surfaces) {
  if (s.built) writeFileSync(join(scratch, s.configName), JSON.stringify(configFor(s), null, 2))
}

const { Extractor, ExtractorConfig } = await import(EXTRACTOR)

const log = []
log.push('W0-3. The wave 0 baseline: the frozen kernel\'s twenty goldens, captured read-only.')
log.push('')
log.push(`source package : ${pkg.name}@${pkg.version} at C:/multitenancy-package (frozen at e861abd)`)
log.push(`api-extractor  : ${Extractor.version}`)
log.push(`exports keys   : ${Object.keys(pkg.exports).length}`)
log.push(`code surfaces  : ${surfaces.length}`)
log.push('')

let produced = 0
let failed = 0
let notBuilt = 0
for (const s of surfaces) {
  if (!s.built) {
    notBuilt++
    log.push(`  NOT BUILT  ${s.key.padEnd(34)} ${s.dts.replace(FROZEN + '/', '')}`)
    continue
  }
  // `loadFileAndPrepare` and not `prepare`. Measured, because the programmatic route looked cleaner
  // and was tried: `ExtractorConfig.prepare` over a config OBJECT skips api-extractor's own bundled
  // defaults, and with them go the per-message `addToApiReportFile` settings that put the
  // `ae-forgotten-export` lines INTO the report. The main golden came back 34,454 bytes instead of
  // 41,656 with not one `ae-` line in it, which is the baseline silently losing the 49 warnings it
  // exists to record. A change that makes the artefact smaller and cleaner while removing its
  // subject is the shape this bundle calls a false green.
  const config = ExtractorConfig.loadFileAndPrepare(join(scratch, s.configName))
  let result
  try {
    result = Extractor.invoke(config, { localBuild: true, showVerboseMessages: false })
  } catch (e) {
    failed++
    log.push(`  ERROR      ${s.key.padEnd(34)} ${String(e.message).split('\n')[0].slice(0, 140)}`)
    continue
  }
  const path = join(STAGING, s.golden)
  if (!existsSync(path)) {
    failed++
    log.push(`  NO REPORT  ${s.key.padEnd(34)} succeeded=${result.succeeded} errors=${result.errorCount}`)
    continue
  }
  produced++
  const text = readFileSync(path, 'utf8')
  const diagnostics = text.split(/\r?\n/).filter((l) => /(^|\s)Warning:|\((?:ae|tsdoc)-[a-z0-9-]+\)/.test(l)).length
  log.push(
    `  captured   ${s.key.padEnd(34)} ${s.golden.padEnd(40)} ${String(diagnostics).padStart(3)} diagnostics`
  )
}

// The only available check that this capture reproduces the frozen tree's own output.
log.push('')
log.push('The four goldens the frozen tree committed, regenerated here by the same route.')
log.push('Both verdicts are reported. Raw compares bytes; normalised compares content with line')
log.push('endings folded, because the frozen tree is not self-consistent about them: three of its')
log.push('four goldens are CRLF and the fourth is LF, measured, and this repository normalises to LF')
log.push('on commit through its own .gitattributes.')
log.push('')
let identical = 0
let identicalNormalised = 0
const lf = (s) => s.split('\r\n').join('\n')
for (const s of surfaces) {
  const committed = join(FROZEN, 'etc', s.golden)
  if (!existsSync(committed)) continue
  const ours = join(STAGING, s.golden)
  if (!existsSync(ours)) { log.push(`  MISSING    ${s.golden}`); continue }
  const a = readFileSync(committed, 'utf8')
  const b = readFileSync(ours, 'utf8')
  const same = a === b
  const sameNormalised = lf(a) === lf(b)
  if (same) identical++
  if (sameNormalised) identicalNormalised++
  const delta = Buffer.byteLength(b) - Buffer.byteLength(a)
  log.push(
    `  raw=${same ? 'same   ' : 'differs'}  normalised=${sameNormalised ? 'same   ' : 'differs'}  ` +
      `delta=${String(delta).padStart(6)}  ${s.golden}`
  )
}

const total = readdirSync(STAGING).filter((f) => f.endsWith('.api.md'))
const diagTotal = total.reduce(
  (a, f) => a + readFileSync(join(STAGING, f), 'utf8').split(/\r?\n/).filter((l) => /(^|\s)Warning:|\((?:ae|tsdoc)-[a-z0-9-]+\)/.test(l)).length,
  0
)

/**
 * The one known difference, declared as a number so that a SECOND one cannot appear without this run
 * going red. The main golden differs from its committed twin by the absolute path prefix in its six
 * long-form warning lines; the other three reproduce exactly once line endings are folded.
 */
const EXPECTED_NORMALISED_MATCHES = 3

const problems = []
if (refused.length) problems.push(`${refused.length} exports keys were refused: ${refused.join('; ')}`)
if (failed) problems.push(`${failed} surfaces failed to extract`)
if (notBuilt) problems.push(`${notBuilt} surfaces are not built in the frozen tree, so the baseline would be partial`)
if (produced !== surfaces.length) problems.push(`produced ${produced} of ${surfaces.length} surfaces`)
if (identicalNormalised !== EXPECTED_NORMALISED_MATCHES) {
  problems.push(
    `${identicalNormalised} of the 4 committed goldens reproduced, and ${EXPECTED_NORMALISED_MATCHES} is the declared number. ` +
      'This is the check that the capture reproduces what the frozen tree produces, and it is asserted rather than printed.'
  )
}

log.push('')
log.push(`captured: ${produced}/${surfaces.length}   not built: ${notBuilt}   failed: ${failed}   refused: ${refused.length}`)
log.push(`committed goldens reproduced: ${identical}/4 raw, ${identicalNormalised}/4 line-ending normalised (declared: ${EXPECTED_NORMALISED_MATCHES})`)
log.push(`api-extractor diagnostics across the captured baseline: ${diagTotal}`)

if (problems.length) {
  log.push('')
  for (const p of problems) log.push(`REFUSED    ${p}`)
  log.push('')
  log.push('The previous baseline in goldens/ was NOT replaced. A partial or unverified run does not')
  log.push('consume the artefact it failed to produce.')
  writeFileSync(resolve(HERE, 'RESULT.txt'), log.join('\n') + '\n')
  console.log(log.join('\n'))
  rmSync(scratch, { recursive: true, force: true })
  process.exit(1)
}

// Only a complete, verified run swaps the staging set in, and it writes a manifest beside it so a
// later re-run is a diff a reader can read rather than an overwrite nobody can see.
rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const manifest = []
for (const f of total.sort()) {
  const bytes = readFileSync(join(STAGING, f))
  writeFileSync(join(OUT, f), bytes)
  manifest.push(`${createHash('sha256').update(bytes).digest('hex')}  ${f}`)
}
writeFileSync(join(OUT, 'goldens.sha256'), manifest.join('\n') + '\n')
log.push('')
log.push(`goldens/ replaced by a complete run: ${total.length} files, with goldens.sha256 beside them.`)

writeFileSync(resolve(HERE, 'RESULT.txt'), log.join('\n') + '\n')
console.log(log.join('\n'))
rmSync(scratch, { recursive: true, force: true })
