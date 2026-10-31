#!/usr/bin/env node
/**
 * The api-extractor golden-diff gate, carried from the monorepo sol replaces at `e861abd`, with ABI-02
 * added and every way of passing without verifying anything removed, and, since wave 2, the one place
 * where api-extractor's `ae-forgotten-export` is judged by the property it approximates (ABI-08) and
 * where the module augmentations no golden prints are read (ABI-09).
 *
 * WHAT IT DOES. For every api-extractor config in every package: refuse a golden carrying the
 * detector's own diagnostics, refuse a config that has disarmed those diagnostics, refuse a config
 * that writes no report, then regenerate the report and diff it against its committed golden. For a
 * package that commits an owner map, `entry-directories.json`, it also judges ABI-08 and ABI-09 and
 * diffs a ledger of cross-entry references, `etc/<package>.cross-entry.md`, like a golden.
 *
 * ABI-08, IN ONE PARAGRAPH. api-extractor analyses one entry at a time, so `ae-forgotten-export`
 * reports a type ANOTHER entry of the same package publishes as if nobody did. This gate, and never a
 * config, takes that one id out of the report in memory, and judges in its place, by declaration and
 * with the TypeScript checker, that every package declaration a published signature reaches is exported
 * by an entry owning the directory that declares it. `abi-judgement.mjs` carries the judgement and says
 * what it reads from where; `03-abi.md`'s ABI-08 carries the rule. A package with no owner map is not
 * judged and keeps the id in its report, where ABI-02 reads it exactly as before, which is what the
 * closing round of 2026-10-01 required after finding the first version held every package against
 * sol's map and would have refused every satellite's golden forever.
 *
 * WHAT `--update` IS NOW. The only writer of a golden and of the ledger. It runs api-extractor in
 * verify mode, so every report lands in the config's temporary folder and never in `etc/`, judges
 * those reports with every clause a verify run applies, ABI-02's scan and the golden import-line
 * clause included, and copies them into `etc/` only when the whole run is clean. A refused run leaves
 * `etc/` exactly as it was; the round of 2026-10-01 found the first version writing goldens before the
 * clauses that refused them, leaving `etc/` and the ledger out of step.
 *
 * WHY A RUN CAN REFUSE BEFORE IT JUDGES ANYTHING. Three things are checked first, because a judgement
 * read through a tool nobody validated is a pass nobody earned:
 *   1. The pin. The root `package.json` pins `@microsoft/api-extractor` to one exact version, the
 *      installed one must be it, and every doc model must say it was written by it.
 *   2. The stamp, `check-api-report.stamp.json`, written only by a full green `--self-test`: the
 *      version it ran under, how many cases it ran, and a digest of this gate's whole module closure,
 *      read with `carry-readers.mjs`'s `allSpecifiers`. A changed gate with an old stamp is red until
 *      its self-test has run again. `scripts/guards.register.mjs` holds the case count against a floor.
 *   3. The canary: one fixture carrying the four scenarios ABI-08 names, judged by the installed
 *      api-extractor, whose judgement must say exactly the four sentences they expect and no other, or
 *      nothing is judged. The self-test proves the judgement against one api-extractor; the canary is
 *      what the cadence sees of the one installed today.
 *
 * WHAT CHANGED IN THE CARRY, AND STAYS. The frozen version could pass without verifying a single
 * surface in three ways: ABI-02's subject is the DIAGNOSTIC in both of the shapes api-extractor writes
 * it, `// Warning: (ae-...)` and `// src/x.ts:1:2 - (ae-...)`; no configs and no packages are
 * violations, not skips; and nothing built is a violation. Its own closing round of wave 0 added that
 * the entry is checked before the loader runs, that `apiReport.enabled: false` is a violation, that an
 * override taking a reported id out of the report is refused, and that every self-test case spawns.
 *
 * WHAT IT CANNOT TELL. Whether a surface has a golden at all: that is ABI-01's
 * `check-api-entry-coverage.mjs`, whose config naming and golden resolution this imports so the two
 * cannot drift. Whether a cross-entry reference should exist. And, said plainly, the stamp can be
 * typed by hand like any committed digest; what makes that answerable is that it is a diff.
 *
 * Run:     node scripts/check-api-report.mjs [--package <dir>]... [--update]   (after a build)
 * Test:    node scripts/check-api-report.mjs --self-test [--only <case>] [--jobs <n>]
 */
import { readFileSync, writeFileSync, existsSync, readdirSync, mkdirSync, rmSync, mkdtempSync, cpSync, realpathSync } from 'node:fs'
import { join, basename, resolve, dirname, relative, sep, posix } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createRequire } from 'node:module'
import { execFileSync, spawn } from 'node:child_process'
import { tmpdir, cpus } from 'node:os'
import { createHash } from 'node:crypto'
import { parseJsonc, goldenOf, subjects, targetOf, keyReason, configNameFor, collidingKeys, nonCodeWithTypes } from './check-api-entry-coverage.mjs'
import {
  OWNER_MAP,
  RECLASSIFIED,
  LINK_ID,
  readOwnerMap,
  readLayoutTable,
  ownershipViolations,
  outPrefixOf,
  modelShape,
  loadTypescript,
  analyse,
  exportJudgement,
  judge,
  renderLedger,
  linkAnswer,
  bareVerdictFor,
  dependencySets,
  typesVerdictFor,
  importLineViolations,
  augmentationViolations,
  renderAugmentations,
} from './abi-judgement.mjs'
import { xeWrite, fakeExtractor, XE_ENTRIES, xeGolden, xeConfigName } from './abi-fixtures.mjs'
import { allSpecifiers } from '../design/sol-build/carry-readers.mjs'

const SELF = fileURLToPath(import.meta.url)

/** The repository this gate belongs to: the root whose `package.json` pins api-extractor. */
const ROOT = resolve(dirname(SELF), '..')

/** How a config is discovered. Kept identical to the frozen gate so the carry is a carry. */
export const isConfig = (f) => /^api-extractor(\.[^.]+)?\.json$/.test(f)

/**
 * ABI-02's subject: a line carrying an api-extractor message code, which both shapes of the same
 * diagnostic have and which is what the tool actually writes.
 */
export const DIAGNOSTIC = /(^|\s)Warning:|\((?:ae|tsdoc)-[a-z0-9-]+\)/

/**
 * The message ids api-extractor's bundled defaults put INTO the report. Read from the installed
 * api-extractor when it can be found, and falling back to this snapshot of 7.59.1 when it cannot.
 */
export const DEFAULT_REPORTED = [
  'ae-forgotten-export',
  'ae-incompatible-release-tags',
  'ae-internal-missing-underscore',
  'ae-internal-mixed-release-tag',
  'ae-unresolved-inheritdoc-reference',
  'ae-unresolved-inheritdoc-base',
]

/** Where api-extractor lives, or null. `SOL_API_EXTRACTOR` names a module file to use instead. */
export function findExtractor(cwd = process.cwd()) {
  const env = process.env.SOL_API_EXTRACTOR
  if (env && existsSync(env)) return env
  if (env === '') return null
  try {
    return createRequire(join(cwd, 'noop.js')).resolve('@microsoft/api-extractor')
  } catch {
    try {
      return createRequire(join(ROOT, 'noop.js')).resolve('@microsoft/api-extractor')
    } catch {
      return null
    }
  }
}

/** The installed api-extractor's own version, read from its package.json, or null. */
export function extractorVersion(extractorPath) {
  if (!extractorPath) return null
  let d = dirname(extractorPath)
  for (let i = 0; i < 5; i++) {
    const p = join(d, 'package.json')
    if (existsSync(p)) {
      const v = parseJsonc(readFileSync(p, 'utf8'), p)
      if (!v.error && v.value.name === '@microsoft/api-extractor') return v.value.version || null
    }
    d = dirname(d)
  }
  return null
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

/**
 * The exact api-extractor version the root `package.json` pins. ABI-08 reads a doc model only at that
 * version, so a range is refused: `^7.58.9` let a fresh install move the format under a judgement
 * validated against another one.
 */
export function pinnedVersion(root = ROOT) {
  const p = join(root, 'package.json')
  if (!existsSync(p)) return { error: `${p} does not exist, so no api-extractor version is pinned` }
  const parsed = parseJsonc(readFileSync(p, 'utf8'), p)
  if (parsed.error) return { error: parsed.error }
  const spec = parsed.value.devDependencies?.['@microsoft/api-extractor'] ?? parsed.value.dependencies?.['@microsoft/api-extractor']
  if (typeof spec !== 'string') return { error: `${p} does not declare @microsoft/api-extractor` }
  if (!/^\d+\.\d+\.\d+$/.test(spec)) return { error: `${p} declares @microsoft/api-extractor as ${spec}, a range; ABI-08 reads a doc model only at one exact version` }
  return { version: spec }
}

/** One violation per line of a golden carrying a diagnostic. The count is the measurement. */
export function warningsIn(text, label) {
  const v = []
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
 * switches are independent. A CONFIG may not do this for any id, the one ABI-08 reclassifies included;
 * the gate's own in-memory override is not a config and is not read here.
 *
 * The `default` clause is refused for what it says and not for what it does. Measured with 7.59.1 on
 * 2026-09-30: `ExtractorConfig.loadFile` merges the bundled defaults, which give each reported id its
 * own rule, and an id's rule outranks `default`, so `default.addToApiReportFile: false` moves no
 * diagnostic out of a golden. The carried message said it "empties every golden", which was false.
 */
export function disarmed(effectiveMessages, ids, label, where) {
  const v = []
  const block = effectiveMessages?.extractorMessageReporting || {}
  if (block.default && block.default.addToApiReportFile === false) {
    v.push(
      `${label}: ${where} sets extractorMessageReporting.default.addToApiReportFile false. Under api-extractor 7.59.1 it removes none ` +
        `of the reported ids, whose own rules outrank it, and it is refused as a stated intent to disarm the report`
    )
  }
  for (const id of ids) {
    if (block[id] && block[id].addToApiReportFile === false) {
      v.push(`${label}: ${where} sets ${id}.addToApiReportFile false, so that diagnostic never reaches a golden and ABI-02 has nothing to find`)
    }
  }
  return v
}

/**
 * One config as api-extractor loads it, `extends` chain and bundled defaults included, held to the two
 * config rules that read messages and switches. The raw read before this saw only the config and the
 * base beside it: the closing round of 2026-10-06 shipped a hidden type and a narrower release tag
 * through one `extends` line, on a package with an owner map and on one without, with every gate green.
 * The raw read stays for a run with no api-extractor installed, which is red for that reason anyway.
 */
export function configAsLoaded(ExtractorConfig, c, ids, judged) {
  let loaded
  try {
    loaded = ExtractorConfig.loadFile(c.configPath)
  } catch (e) {
    return [`${c.label}: api-extractor cannot load it (${firstLine(e)})`]
  }
  const v = disarmed(loaded.messages, ids, c.label, 'its messages as api-extractor loads them, extends included,')
  if (judged) {
    const on = [
      loaded.apiReport?.includeForgottenExports === true ? 'apiReport.includeForgottenExports' : null,
      loaded.docModel?.enabled === true && loaded.docModel?.includeForgottenExports === true ? 'docModel.includeForgottenExports' : null,
    ].filter(Boolean)
    for (const s of on) {
      v.push(`${c.label}: sets ${s}, under which api-extractor checks the references of declarations no entry exports, so its ae-forgotten-export stream reaches below the first layer ABI-08 holds it to; leave it unset`)
    }
  }
  return v
}

/**
 * ABI-08's in-memory override: the one reclassified id out of the report, every other id as the config
 * says. The merged messages object is SPREAD and never deleted: `loadFile` merges the bundled defaults
 * into it, and deleting the block, measured on 2026-09-30, dropped seven forgotten exports to none.
 */
export function withReclassified(configObject) {
  const messages = configObject.messages || {}
  const rep = messages.extractorMessageReporting || {}
  return {
    ...configObject,
    messages: { ...messages, extractorMessageReporting: { ...rep, [RECLASSIFIED]: { logLevel: 'none', addToApiReportFile: false } } },
    // Either switch makes api-extractor check the references of declarations no entry exports, so its
    // stream reaches below the first layer ABI-08 holds it to. A config that sets one is refused by
    // `configAsLoaded`; switching both off here keeps the judgement's own sentences true in that run.
    apiReport: { ...(configObject.apiReport || {}), includeForgottenExports: false },
    docModel: { ...(configObject.docModel || {}), includeForgottenExports: false },
  }
}

/** Pass 1's in-memory config: no report, a doc model of everything reachable, into a scratch file. */
export function asModel(configObject, apiJsonFilePath) {
  return {
    ...configObject,
    apiReport: { ...(configObject.apiReport || {}), enabled: false },
    // api-extractor trims `@internal` from the doc model by default, which took a truly unexported
    // @internal type out of the judgement in round 3.
    docModel: { enabled: true, apiJsonFilePath, includeForgottenExports: true, releaseTagsToTrim: [] },
    dtsRollup: { enabled: false },
    tsdocMetadata: { enabled: false },
  }
}

/** The shape half of the trim repair: the PREPARED config must trim nothing and include forgotten exports. */
export function configShape(prepared, label) {
  const v = []
  const trim = prepared?.docModelGenerationOptions?.releaseTagsToTrim
  if (!(trim instanceof Set) || trim.size !== 0) v.push(`${label}: the prepared doc model trims release tags (${trim instanceof Set ? [...trim].join(', ') : 'unknown'}), so a trimmed declaration is invisible to the judgement`)
  if (prepared?.docModelIncludeForgottenExports !== true) v.push(`${label}: the prepared doc model does not include forgotten exports, so nothing reachable is judged`)
  return v
}

/**
 * Every config in a package directory, with its golden, its entry and its effective messages. `dir` is
 * absolute, because `subjects` resolves every directory a run names: `ExtractorConfig.prepare` refuses a
 * relative config path, and the closing round of 2026-10-06 watched a relative `--package` fail every
 * config of a package the committed gate had verified from the same command.
 */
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
      goldenFolder: g.folder,
      enabled: g.enabled,
      entry: entryRaw ? resolve(dir, entryRaw.replace('<projectFolder>/', '')) : null,
      messages: { ...(inherited?.messages || {}), ...(p.value.messages || {}) },
      label: `${pkgName}:${name}`,
    })
  }
  return { configs: out, pkg: parsed.value }
}

/**
 * The configs ABI-01 ties to an exports key, keyed by config name. Only these define what is
 * NAMEABLE: a config with no key, or a barrel with no key, exports to nobody a consumer can reach.
 */
export function entryTied(pkg) {
  const tied = new Map()
  const colliding = collidingKeys(pkg.exports || {})
  for (const [key, value] of Object.entries(pkg.exports || {})) {
    if (keyReason(key) || colliding.has(key)) continue
    const t = targetOf(value)
    if (!t.target || !/\.(js|mjs|cjs)$/.test(t.target)) continue
    tied.set(configNameFor(key), { key, target: t.target })
  }
  return tied
}

/** Where the ledger lives: beside the goldens, one per package. */
export function ledgerPathOf(dir, pkgName, configs) {
  const folder = (configs.find((c) => c.name === 'api-extractor.json') || configs[0])?.goldenFolder || 'etc'
  const unscoped = pkgName.includes('/') ? pkgName.split('/').pop() : pkgName
  return join(dir, folder, `${unscoped}.cross-entry.md`)
}

// ---------------------------------------------------------------------------------------------
// The stamp: this gate's module closure, the version its self-test ran under, and its case count.
// ---------------------------------------------------------------------------------------------

export const STAMP_NAME = 'check-api-report.stamp.json'

/**
 * Every module this gate reaches by a relative import, transitively, as paths from the repository
 * root. The specifiers come from `carry-readers.mjs`'s `allSpecifiers`, the reader this repository
 * already tested for the forms a weaker one missed, and not from an expression of its own; that a
 * second, weaker reader was once written beside it is the worst finding the census provenance round
 * recorded. Bytes are hashed with line endings folded, so a checkout's line endings move nothing.
 */
export function gateClosure(entry = SELF, root = ROOT) {
  const seen = new Map()
  const queue = [resolve(entry)]
  while (queue.length) {
    const at = queue.shift()
    const rel = relative(root, at).split(sep).join('/')
    if (seen.has(rel) || !existsSync(at)) continue
    const source = readFileSync(at, 'utf8')
    seen.set(rel, createHash('sha256').update(source.replace(/\r\n/g, '\n')).digest('hex'))
    for (const spec of allSpecifiers(source)) if (spec.startsWith('.')) queue.push(resolve(dirname(at), spec))
  }
  const modules = [...seen].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([rel, sha256]) => ({ rel, sha256 }))
  return { modules, digest: digestOf(modules) }
}

export const digestOf = (modules) => createHash('sha256').update(modules.map((m) => `${m.rel}:${m.sha256}`).join('\n')).digest('hex')

/** The stamp this gate reads: the committed one, or the provisional one its own self-test hands its children. */
export function stampPath() {
  return process.env.SOL_ABI08_STAMP || join(dirname(SELF), STAMP_NAME)
}

/** The stamp checked against this gate, the pin and the installed tool. Each failure is a reason to judge nothing. */
export function stampViolations(pinned) {
  const at = stampPath()
  if (!existsSync(at)) return [`ABI-08: no stamp at ${at}. Run node scripts/check-api-report.mjs --self-test, which writes it on a full green run, and commit it`]
  const parsed = parseJsonc(readFileSync(at, 'utf8'), at)
  if (parsed.error) return [`ABI-08: ${parsed.error}`]
  const s = parsed.value
  if (!s || typeof s.version !== 'string' || typeof s.cases !== 'number' || typeof s.digest !== 'string' || !Array.isArray(s.modules)) {
    return [`ABI-08: ${at} is not { version, cases, digest, modules }`]
  }
  const v = []
  if (digestOf(s.modules) !== s.digest) v.push(`ABI-08: the stamp's module list does not produce its own digest, so one of the two was edited without the other`)
  const now = gateClosure()
  if (now.digest !== s.digest) {
    const was = new Map(s.modules.map((m) => [m.rel, m.sha256]))
    const is = new Map(now.modules.map((m) => [m.rel, m.sha256]))
    const moved = [...new Set([...was.keys(), ...is.keys()])].filter((k) => was.get(k) !== is.get(k)).sort()
    v.push(`ABI-08: the gate's module closure changed since its self-test last ran green (${moved.join(', ')}). Run node scripts/check-api-report.mjs --self-test and commit the stamp it writes`)
  }
  if (s.cases !== PLANNED_CASES) v.push(`ABI-08: the stamp records ${s.cases} self-test case(s) and the gate defines ${PLANNED_CASES}. Run --self-test and commit the stamp`)
  if (pinned && s.version !== pinned) v.push(`ABI-08: the stamp was written under api-extractor ${s.version}, and the root package.json pins ${pinned}. Run --self-test under the pinned version and commit the stamp`)
  return v
}

// ---------------------------------------------------------------------------------------------
// One package: pass 1 (the doc models), the checker, pass 2 (the reports), the judgement.
// ---------------------------------------------------------------------------------------------

/** What every package's judgement shares: the tool, its TypeScript, and the pin. */
export async function makeContext(extractorPath, pinned) {
  const ae = await import(pathToFileURL(extractorPath).href)
  const mod = ae.default ?? ae
  return { ae: { Extractor: mod.Extractor, ExtractorConfig: mod.ExtractorConfig, CompilerState: mod.CompilerState }, ts: loadTypescript(extractorPath), pinned, extractorPath }
}

const firstLine = (e) => String(e?.message ?? e).split('\n')[0].slice(0, 200)

/**
 * The ambient environment of the program one config is judged in. A host's program carries the types
 * its own configuration lists; the gate's carries those the package's tsconfig lists, or none when it
 * lists none, which is TypeScript 6's default and the compiler sol builds with. api-extractor's own 5.9.3
 * parses the tsconfig without its file name, so left alone it added every `@types` package reachable
 * from the WORKING DIRECTORY, and the closing round of 2026-10-06 got two verdicts on one package from
 * two directories, one of them green over a global a host does not have. The override extends the
 * tsconfig api-extractor itself resolved for this config, so everything else that tsconfig writes
 * stays as written, and `judgePackage` runs from the package's directory, so even the resolution of a
 * listed types package starts there. A config that sets `overrideTsconfig` itself is refused, since the
 * gate's override would replace it and the config would state a program nothing builds.
 */
export function programEnvironment(ts, ExtractorConfig, c, pkgJson) {
  let plain
  try {
    plain = ExtractorConfig.prepare({ configObject: ExtractorConfig.loadFile(c.configPath), configObjectFullPath: c.configPath, packageJsonFullPath: pkgJson })
  } catch (e) {
    return { error: `${c.label}: its config could not be loaded (${firstLine(e)})` }
  }
  if (plain.overrideTsconfig) {
    return { error: `${c.label}: sets compiler.overrideTsconfig, and this gate builds the program from the package's own tsconfig with the types it lists, so a config cannot replace it` }
  }
  const tsconfigPath = plain.tsconfigFilePath
  if (!tsconfigPath || !existsSync(tsconfigPath)) return { error: `${c.label}: names the tsconfig ${tsconfigPath || '(none)'}, which does not exist` }
  const read = ts.readConfigFile(tsconfigPath, ts.sys.readFile)
  if (read.error) return { error: `${c.label}: its tsconfig ${tsconfigPath} cannot be read (${ts.flattenDiagnosticMessageText(read.error.messageText, ' ')})` }
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(tsconfigPath), undefined, tsconfigPath)
  return { override: { extends: tsconfigPath.split(sep).join('/'), compilerOptions: { types: parsed.options.types ?? [] } } }
}

/** Where the augmentations file lives: beside the goldens, one per package. */
export function augmentationsPathOf(dir, pkgName, configs) {
  const folder = (configs.find((c) => c.name === 'api-extractor.json') || configs[0])?.goldenFolder || 'etc'
  const unscoped = pkgName.includes('/') ? pkgName.split('/').pop() : pkgName
  return join(dir, folder, `${unscoped}.augmentations.md`)
}

/**
 * The whole run over one package. `mode` is `verify`, `update` (judge the temporary reports and name
 * what to copy and what to remove, which the caller does only when the WHOLE run is clean) or `canary`
 * (judge only).
 *
 * The program is built as from the package's directory, and not by changing the process's: TypeScript's
 * node system memoizes `process.cwd()` the first time anything asks, so a `chdir` moves nothing after the
 * first program. Measured on 2026-10-06: with the canary run first, every later package resolved its
 * `types` from the canary's directory, and a package that listed a types package it ships beside it was
 * refused by api-extractor in this gate and passed alone. So the directory TypeScript reads is set for
 * the run of one package and put back after it, on the instance api-extractor itself analyses with.
 */
export async function judgePackage(ctx, dir, info, mode) {
  return asFrom(ctx.ts, dir, () => judgeFromInside(ctx, dir, info, mode))
}

/** Run `fn` with the directory TypeScript reads set to `dir`, and put it back after; see `judgePackage`. */
export async function asFrom(ts, dir, fn) {
  const sys = ts.sys
  const previous = sys.getCurrentDirectory
  sys.getCurrentDirectory = () => dir
  try {
    return await fn()
  } finally {
    sys.getCurrentDirectory = previous
  }
}

/**
 * A config prepared the way this gate prepares every config it runs: shaped by `shape`, with the
 * program pinned by `programEnvironment`. Exported so the self-test writes a golden through the same
 * program the gate judges, and not through one of its own.
 */
export function preparedWith(ExtractorConfig, c, pkgJson, environment, shape) {
  const o = shape(ExtractorConfig.loadFile(c.configPath))
  const configObject = { ...o, compiler: { ...(o.compiler || {}), overrideTsconfig: environment.override } }
  return ExtractorConfig.prepare({ configObject, configObjectFullPath: c.configPath, packageJsonFullPath: pkgJson })
}

async function judgeFromInside(ctx, dir, { pkg, configs }, mode) {
  const out = { violations: [], writes: [], removes: [], ledger: [], ledgerRows: 0, augmentationRows: 0, verified: 0, goldensRead: 0, judged: false, linksAdmitted: 0 }
  const v = out.violations
  const label = pkg.name || basename(dir)
  if (underNodeModules(dir)) {
    v.push(`${label}: ${dir} lies inside a node_modules directory, where TypeScript reads every declaration as a library's, so the package cannot be judged there`)
    return out
  }
  const pkgJson = join(dir, 'package.json')
  const { Extractor, ExtractorConfig, CompilerState } = ctx.ae
  const tied = entryTied(pkg)
  const outPrefix = outPrefixOf(dir)
  const buildable = configs.filter((c) => c.entry && existsSync(c.entry))
  const members = buildable.filter((c) => tied.has(c.name))
  const owner = readOwnerMap(dir)
  // An optional peer is judged entry by entry where an owner map can admit it, and refused everywhere
  // else, so a package with no map keeps the refusal it had.
  const admitOptional = owner.present && !owner.error
  const bareVerdict = bareVerdictFor(ctx.ts, dir, pkg, { admitOptional })
  const typesVerdict = typesVerdictFor(ctx.ts, dir, pkg, { admitOptional })

  // The program each config is judged in. One that cannot be pinned leaves nothing of this package
  // verified, because a verdict over a program a host cannot reproduce is the defect being closed.
  const environments = new Map(buildable.map((c) => [c.configPath, programEnvironment(ctx.ts, ExtractorConfig, c, pkgJson)]))
  const unpinned = [...environments.values()].filter((e) => e.error)
  if (unpinned.length) {
    v.push(...unpinned.map((e) => e.error))
    v.push(`${label}: the program this gate judges could not be pinned to the package's tsconfig, so nothing here is verified`)
    return out
  }
  const prepare = (c, shape) => preparedWith(ExtractorConfig, c, pkgJson, environments.get(c.configPath), shape)

  // An exports key in a shape ABI-01 refuses has no target this gate can tie, so a judgement would call
  // nameable only what the other entries export. It is refused here too, so this gate alone cannot pass
  // a package whose surface it only partly read.
  const colliding = collidingKeys(pkg.exports || {})
  const untied = Object.entries(pkg.exports || {})
    .filter(([k, value]) => keyReason(k) || targetOf(value).reason || colliding.has(k) || nonCodeWithTypes(value))
    .map(([k]) => k)
  if (owner.present && untied.length) {
    v.push(`${label}: exports key${untied.length > 1 ? 's' : ''} ${untied.join(', ')} ${untied.length > 1 ? 'are' : 'is'} outside the shape ABI-01 admits, so the judgement cannot tell what ${untied.length > 1 ? 'they publish' : 'it publishes'} and nothing here is judged`)
  }

  if (owner.present && owner.error) v.push(`${label}: ${owner.error}`)
  let ownershipClean = false
  if (owner.present && !owner.error && untied.length === 0) {
    const layoutDoc = resolve(dir, owner.map.layout.document)
    const layout = readLayoutTable(layoutDoc, owner.map.layout.heading)
    if (layout.error) v.push(`${label}: ${OWNER_MAP} names a layout table that cannot be read: ${layout.error}`)
    else {
      const ov = ownershipViolations(label, tied, owner.map, layout, outPrefix)
      v.push(...ov)
      ownershipClean = ov.length === 0
    }
  }

  let compilerState = null
  if (members.length) {
    try {
      compilerState = CompilerState.create(prepare(members[0], (o) => o), { additionalEntryPoints: members.map((c) => c.entry) })
    } catch (e) {
      v.push(`${label}: the shared program could not be built (${firstLine(e)})`)
    }
  }

  // Pass 1 and the checker, for a package that commits an owner map. The judgement runs only over a
  // map that read clean and an exports map every entry of which was analysed: a partial judgement
  // would call nameable only what the analysed entries happen to export.
  let models = null
  let analysis = null
  let nameable = null
  const entryInfo = members.map((c) => ({ key: tied.get(c.name).key, label: c.label, file: c.entry }))
  if (owner.present && !owner.error && ownershipClean && compilerState) {
    const missing = [...tied].filter(([name]) => !members.some((c) => c.name === name)).map(([, t]) => t.key)
    if (missing.length) {
      v.push(`${label}: the cross-entry judgement needs every entry of the exports map analysed, and ${missing.join(', ')} has no buildable config, so nothing here is judged`)
    } else {
      models = new Map()
      let shapeOk = true
      const scratch = mkdtempSync(join(tmpdir(), 'sol-abi08-model-'))
      try {
        for (const c of members) {
          const modelPath = join(scratch, `${c.name}.model.json`)
          try {
            const prepared = prepare(c, (o) => asModel(o, modelPath))
            const cs = configShape(prepared, c.label)
            if (cs.length) {
              shapeOk = false
              v.push(...cs)
            }
            Extractor.invoke(prepared, {
              localBuild: true,
              compilerState,
              messageCallback: (m) => {
                m.handled = true
                m.logLevel = 'none'
              },
            })
            const model = JSON.parse(readFileSync(modelPath, 'utf8'))
            const shape = modelShape(model, pkg.name, c.label, ctx.pinned)
            if (shape.length) {
              shapeOk = false
              v.push(...shape)
            }
            models.set(tied.get(c.name).key, model)
          } catch (e) {
            shapeOk = false
            v.push(`${c.label}: the doc model could not be produced (${firstLine(e)}), so this package is not judged`)
          }
        }
      } finally {
        rmSync(scratch, { recursive: true, force: true })
      }
      if (!shapeOk) {
        models = null
        v.push(`${label}: the doc model is not in the shape ABI-08 reads, so nothing here is judged nameable`)
      } else {
        try {
          analysis = analyse(ctx.ts, compilerState.program, dir, outPrefix, entryInfo)
          const owned = new Map([...owner.map.entries].map(([k, d]) => [k, d]))
          const first = exportJudgement({ entries: entryInfo, analysis, owned })
          v.push(...first.violations)
          nameable = first.nameable
        } catch (e) {
          v.push(`${label}: the checker could not analyse the declarations (${firstLine(e)}), so nothing here is judged`)
          analysis = null
          models = null
        }
      }
    }
  }
  const reclassify = analysis !== null && nameable !== null

  // WHEN THE JUDGEMENT WAS OWED AND DID NOT RUN, THE GOLDENS ARE NOT COMPARABLE, AND SAYING SO ONCE IS
  // THE WHOLE OF THIS. Every report still carries the `ae-forgotten-export` lines ABI-08 takes out in
  // memory, so a comparison with the golden reports a change that is the skipped judgement and not a
  // changed surface. Measured by the closing round of `WAVE-2-2026-10-31-the-carry.md`: one entry whose
  // extraction threw printed "public API changed ... run --update" for the eleven entries that had not
  // changed, so the real cause was one line in thirteen and the printed remedy was wrong for all eleven.
  const judgementSkipped = Boolean(owner.present && !owner.error && ownershipClean && compilerState) && !reclassify
  if (judgementSkipped) {
    v.push(`${label}: the goldens were not compared, because the judgement above did not run and every report still carries the lines ABI-08 takes out. Fix the reason above first`)
  }

  // Pass 2: the reports, in verify mode always, so nothing reaches `etc/` from here.
  const heard = new Map()
  for (const c of buildable) {
    let config
    try {
      config = prepare(c, reclassify ? withReclassified : (o) => o)
    } catch (e) {
      v.push(`${c.label}: its config could not be loaded (${firstLine(e)})`)
      continue
    }
    // Where api-extractor reads and writes this golden, read from api-extractor itself and held to where
    // the gate and ABI-01 read it. They parted on three legal configs in the closing round of
    // 2026-10-06, an extension-less name, a second variant and a token, and the sole writer reported
    // success over a file nothing reads; so a mismatch is refused before anything is written.
    const reports = config.reportConfigs || []
    let destination = null
    if (reports.length !== 1 || reports[0].variant !== 'complete') {
      v.push(`${c.label}: writes ${reports.length} report variant(s) (${reports.map((r) => r.variant).join(', ')}), and the gate and ABI-01 watch the complete report alone; sol publishes @public only, so leave reportVariants unset`)
    } else {
      destination = join(config.reportFolder, reports[0].fileName)
      if (resolve(destination) !== resolve(c.goldenPath)) {
        v.push(`${c.label}: api-extractor reads and writes this golden at ${destination}, and the gate and ABI-01 read ${c.goldenPath}, so a write would land where nothing reads it`)
        destination = null
      } else if (!resolve(destination).startsWith(dir + sep)) {
        // A folder another package can share is one whose files this gate cannot tell apart from that
        // package's, and the sweep below would remove them: the second round of 2026-10-06 watched one
        // package's `--update` delete another's goldens and ledger from a shared folder, exit 0.
        v.push(`${c.label}: writes its golden at ${destination}, outside the package directory, where another package's files can lie and --update would treat them as this package's`)
        destination = null
      }
    }
    const key = tied.get(c.name)?.key
    const heardHere = new Set()
    const counted = []
    let result
    try {
      result = Extractor.invoke(config, {
        localBuild: false,
        showVerboseMessages: false,
        compilerState: members.includes(c) ? compilerState : undefined,
        messageCallback: (m) => {
          if (reclassify && m.messageId === RECLASSIFIED) {
            const n = /The symbol "([^"]+)"/.exec(m.text)
            if (n) heardHere.add(n[1])
            m.handled = true
            return
          }
          if (reclassify && key && m.messageId === LINK_ID && linkAnswer(analysis, nameable, key, m)) {
            out.linksAdmitted++
            m.logLevel = 'none'
            m.handled = true
            return
          }
          // A changed or missing report is said once, by this gate, from `apiReportChanged`.
          if (m.messageId === 'console-api-report-not-copied') {
            m.logLevel = 'none'
            m.handled = true
            return
          }
          if (m.logLevel === 'error' || m.logLevel === 'warning') counted.push(m)
          m.handled = true
        },
      })
    } catch (e) {
      v.push(`${c.label}: extraction threw (${firstLine(e)})`)
      continue
    }
    out.verified++
    if (key) heard.set(key, heardHere)
    if (counted.length) {
      const errors = counted.filter((m) => m.logLevel === 'error').length
      const shown = counted.slice(0, 3).map((m) => `${m.messageId}: ${String(m.text).slice(0, 140)}`)
      v.push(`${c.label}: api-extractor reported ${errors} error(s) and ${counted.length - errors} warning(s) [${shown.join(' | ')}${counted.length > 3 ? ` | and ${counted.length - 3} more` : ''}]`)
    }
    // api-extractor compares a report with its golden after folding every run of whitespace, so a literal
    // type whose spacing changed passed verify in the second round of 2026-10-06 while a host compiled
    // against the golden failed. The gate compares the bytes, line endings folded.
    let changedExactly = false
    if (mode === 'verify' && destination && !result.apiReportChanged) {
      const temp = join(config.reportTempFolder, reports[0].fileName)
      if (existsSync(temp) && existsSync(c.goldenPath)) changedExactly = readFileSync(temp, 'utf8').replace(/\r\n/g, '\n') !== readFileSync(c.goldenPath, 'utf8').replace(/\r\n/g, '\n')
    }
    if (mode === 'verify' && !judgementSkipped && (result.apiReportChanged || changedExactly)) {
      v.push(`${c.label}: public API changed but the committed etc/*.api.md was not updated. Fix: node scripts/check-api-report.mjs --package ${dir} --update, read the diff, and commit the golden and the ledger`)
    }
    if (mode === 'canary' || !destination) continue
    const temp = join(config.reportTempFolder, reports[0].fileName)
    const subject = mode === 'update' ? temp : c.goldenPath
    if (!existsSync(subject)) {
      if (mode === 'update') v.push(`${c.label}: api-extractor wrote no report at ${temp}`)
      continue
    }
    const text = readFileSync(subject, 'utf8')
    // A committed golden was counted when ABI-02 read it, before anything ran; a report is counted here.
    if (mode === 'update') out.goldensRead++
    // In verify mode the committed golden was scanned by ABI-02 and by the structural half of the
    // import-line clause before anything ran, and only the half that needs a resolver runs here; in
    // update mode the report about to replace it is scanned by both, before it is copied.
    if (mode === 'update') {
      v.push(...warningsIn(text, c.label))
      v.push(...importLineViolations(text, c.label, pkg, key, { structural: true, bareVerdict }))
      out.writes.push({ text: text.replace(/\r\n/g, '\n'), to: destination })
    } else {
      v.push(...importLineViolations(text, c.label, pkg, key, { structural: false, bareVerdict }))
    }
  }

  // The judgement, ABI-09, the ledger and the augmentations file. Each generated file is diffed like a
  // golden and exists exactly when it has a row, so "no rows" has one representation in a tree.
  const generated = new Set()
  if (reclassify && models) {
    const j = judge({ pkgName: pkg.name, entries: entryInfo, models, heard, analysis, nameable, outPrefix, bareVerdict, typesVerdict, optional: { declared: dependencySets(pkg).optionalPeers, admitted: owner.map.optionalPeers } })
    v.push(...j.violations)
    const aug = augmentationViolations({ analysis, nameable, ownerMap: owner.map, pkg, dir, label })
    v.push(...aug.violations)
    out.judged = true
    out.ledger = j.ledger
    out.ledgerRows = j.ledger.length
    out.augmentationRows = aug.rows.length
    if (mode !== 'canary') {
      for (const [path, rows, text, what] of [
        [ledgerPathOf(dir, pkg.name, configs), j.ledger, renderLedger(pkg.name, j.ledger), 'the cross-entry ledger'],
        [augmentationsPathOf(dir, pkg.name, configs), aug.rows, renderAugmentations(pkg.name, aug.rows), 'the augmentations file'],
      ]) {
        generated.add(resolve(path))
        const have = existsSync(path) ? readFileSync(path, 'utf8').replace(/\r\n/g, '\n') : null
        const want = rows.length ? text : null
        if (have === want) continue
        if (mode === 'update') {
          if (want === null) out.removes.push(resolve(path))
          else out.writes.push({ text: want, to: path })
        } else {
          v.push(
            want === null
              ? `${label}: ${what} ${path} holds rows this run does not compute, which computes none; --update removes it`
              : `${label}: ${what} ${path} does not match the ${rows.length} row(s) this run computes. Run --update and read the diff`
          )
        }
      }
    }
  }

  // A golden on disk in another case than its config names is the file api-extractor compares here and a
  // file that does not exist on a case-sensitive filesystem, so it is refused, and the sweep below reads
  // every named golden by the name the disk gives it, so it never calls the golden a stray of itself:
  // the second round of 2026-10-06 watched `--update` delete such a golden and exit 0.
  const named = new Set(configs.map((c) => resolve(c.goldenPath)))
  if (mode !== 'canary') {
    let diskDir = null
    try {
      diskDir = realpathSync.native(dir)
    } catch {}
    for (const c of configs) {
      if (!existsSync(c.goldenPath) || !diskDir) continue
      const onDisk = realpathSync.native(c.goldenPath)
      named.add(resolve(onDisk))
      const want = relative(dir, c.goldenPath).split(sep).join('/')
      const have = relative(diskDir, onDisk).split(sep).join('/')
      if (want !== have && want.toLowerCase() === have.toLowerCase()) {
        v.push(`${c.label}: names its golden ${want}, which is on disk as ${have}, in another case, so on a case-sensitive filesystem the golden does not exist; rename the file`)
      }
    }
  }
  // What lies in a golden folder that nothing of this package writes describes a surface nothing
  // watches: a golden whose config is gone, or a generated file left by a package no longer judged. The
  // round of 2026-10-06 left both behind a green run. A verify run refuses them and `--update` removes
  // them. A generated file of a package whose judgement did not run for another reason is left alone,
  // since that run is red already and the file may be exactly right.
  if (mode !== 'canary') {
    const judgementRan = out.judged || !owner.present
    for (const folder of new Set(configs.map((c) => dirname(resolve(c.goldenPath))))) {
      if (!existsSync(folder)) continue
      for (const f of readdirSync(folder)) {
        const p = resolve(join(folder, f))
        const golden = f.endsWith('.api.md') && !named.has(p)
        const generatedFile = judgementRan && (f.endsWith('.cross-entry.md') || f.endsWith('.augmentations.md')) && !generated.has(p)
        if (!golden && !generatedFile) continue
        if (mode === 'update') out.removes.push(p)
        else v.push(`${label}: ${relative(dir, p).split(sep).join('/')} is a ${golden ? 'golden no config' : 'generated file no judgement'} of this package writes, so it describes a surface nothing watches; --update removes it`)
      }
    }
  }
  return out
}

// ---------------------------------------------------------------------------------------------
// The canary: four scenarios ABI-08 names, judged by the installed api-extractor before any package.
// ---------------------------------------------------------------------------------------------

/**
 * The four scenarios in one fixture package, so the canary costs one program and not four: an
 * unexported `@internal` type, an alias-only home, a two-layer closure whose second layer is
 * `@internal`, and the null, which is the base fixture's three cross-entry references. The judgement
 * must say exactly these four sentences and nothing else, so a tool that drops an item, trims a tag,
 * renames a declaration or loses a correct reference changes what is said and the run judges nothing.
 *
 * The ledger rows are not compared, and that is a measurement rather than an omission: the rows and the
 * sentences come from one judgement over one stream and one model, so every change a tool can make to
 * a row says a sentence first, and the comparison written for the rows was a branch no tool the
 * self-test can build ever reached, which is an ornament and not a check.
 */
export const CANARY = {
  controls: ['internalUnexported', 'aliasOnly', 'deep'],
  expect: [
    '@fx/sol: _HiddenInternal (declared at build/src/internal/hidden_internal.d.ts) is reachable from the published signatures of ./isolation and nameable from no entry of the exports map',
    '@fx/sol:api-extractor.isolation.json: its golden prints TenantRecordShape (declared at build/src/types/aliased.d.ts), which ./types publishes only as TenantRecord, so the printed name is one no consumer can import',
    '@fx/sol: Outer (declared at build/src/sdk/unpublished/deep.d.ts) is reachable from the published signatures of ./sdk and nameable from no entry of the exports map',
    '@fx/sol: Inner (declared at build/src/sdk/unpublished/deep.d.ts) is reachable from the published signatures of ./sdk and nameable from no entry of the exports map',
  ],
}

/**
 * Whether a path lies inside a `node_modules` directory, where TypeScript reads every declaration as a
 * library's and resolves its relative imports as one: the second round of 2026-10-06 ran the canary with
 * TEMP under such a directory, and it failed as a series of disagreements no operator could read.
 */
export const underNodeModules = (p) => resolve(p).split(sep).includes('node_modules')

export async function canary(ctx) {
  if (underNodeModules(tmpdir())) {
    return [
      `ABI-08: the temporary directory ${tmpdir()} lies inside a node_modules directory, where TypeScript reads every declaration as a library's, so the canary cannot judge there; point TEMP elsewhere`,
      'ABI-08: the canary did not end as its cases expect under the installed api-extractor, so no package is judged',
    ]
  }
  const root = mkdtempSync(join(tmpdir(), 'sol-abi08-canary-'))
  const v = []
  try {
    const dir = join(root, 'canary')
    xeWrite(dir, CANARY.controls)
    const info = configsOf(dir)
    const r = await judgePackage(ctx, dir, info, 'canary')
    const said = new Set(r.violations)
    for (const want of CANARY.expect) if (!said.has(want)) v.push(`ABI-08's canary expected the installed api-extractor's judgement to say "${want}"`)
    for (const s of said) if (!CANARY.expect.includes(s)) v.push(`ABI-08's canary did not expect the judgement to say "${s.slice(0, 300)}"`)
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
  return v.length ? [...v, 'ABI-08: the canary did not end as its cases expect under the installed api-extractor, so no package is judged'] : []
}

// ---------------------------------------------------------------------------------------------
// The self-test. Every case SPAWNS this script; the ABI-08 and ABI-09 cases spawn it over
// hand-written declarations with no compiler.
// ---------------------------------------------------------------------------------------------

function spawnSelf(args, cwd, env, entry = SELF) {
  return new Promise((done) => {
    const child = spawn(process.execPath, [entry, ...args], { cwd, env: { ...process.env, ...(env || {}) }, stdio: ['ignore', 'pipe', 'pipe'] })
    let out = ''
    child.stdout.on('data', (d) => (out += d))
    child.stderr.on('data', (d) => (out += d))
    child.on('close', (code) => done({ code: code ?? 1, out }))
  })
}

function fixture(root, name, mutate) {
  const dir = join(root, name)
  mkdirSync(join(dir, 'build', 'src', 'sdk'), { recursive: true })
  mkdirSync(join(dir, 'etc'), { recursive: true })
  const state = {
    pkg: { name: '@scope/thing', exports: { '.': './build/src/index.js', './sdk': './build/src/sdk/index.js' } },
    files: {
      // The three `enabled` blocks are required by api-extractor's own schema, not decoration: a
      // config without them fails validation, the diff half never runs, and the diff cases then pass
      // identically on a gate that has been mutated to rewrite its own goldens.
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
  writeFileSync(join(dir, 'tsconfig.json'), JSON.stringify({ compilerOptions: { target: 'ES2022', skipLibCheck: true }, files: ['build/src/index.d.ts'] }, null, 2))
  writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '1.0.0', ...state.pkg }, null, 2))
  for (const [f, body] of Object.entries(state.files)) writeFileSync(join(dir, f), typeof body === 'string' ? body : JSON.stringify(body, null, 2))
  for (const [g, body] of Object.entries(state.goldens)) writeFileSync(join(dir, 'etc', g), body)
  for (const d of state.declarations) writeFileSync(join(dir, d), 'export declare function a(): void;\n')
  return dir
}

/** Cases that need no api-extractor, over a package with no owner map. Each spawns the script. */
const BASE_CASES = [
  ['r1-relative-import-line', (s) => { s.goldens['thing.api.md'] = "## API\n\nimport type { X } from '../internal/x.js';\n" }, 1, 'relative specifier'],
  ['r1-import-equals-line', (s) => { s.goldens['thing.api.md'] = "## API\n\nimport H = require('./h.js');\n" }, 1, 'import-equals require'],
  ['r1-self-name-not-a-key', (s) => { s.goldens['thing.api.md'] = "## API\n\nimport type { X } from '@scope/thing/nope';\n" }, 1, 'not an exports key'],
  ['r1-self-name-own-entry', (s) => { s.goldens['thing.api.md'] = "## API\n\nimport type { X } from '@scope/thing';\n" }, 1, 'imports its own entry'],
  ['r1-null-sibling-entry-and-third-party', (s) => { s.goldens['thing.api.md'] = "## API\n\nimport type { DateTime } from 'luxon';\nimport type { Y } from '@scope/thing/sdk';\n" }, 1, 'is not installed'],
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
  ['disarmed-default', (s) => { s.files['api-extractor.json'].messages = { extractorMessageReporting: { default: { addToApiReportFile: false } } } }, 1, 'stated intent to disarm'],
  ['null-loglevel-none-is-allowed', (s) => { s.files['api-extractor.json'].messages = { extractorMessageReporting: { default: { logLevel: 'none' } } } }, 1, 'is not installed'],
  ['no-config-in-the-package', (s) => { s.files = {}; s.goldens = {} }, 1, 'no api-extractor config was found'],
]

const RUN_CASES = [
  ['no-subject-is-not-a-pass', () => [], 1, 'A run with no subject is not a pass'],
  ['package-that-does-not-exist', (root) => ['--package', join(root, 'nope')], 1, 'has no package.json'],
  // An argument the run ignored would judge something other than what was asked, which `--package=`
  // did until the closing round of 2026-10-06 watched --update write into a package nobody named.
  ['unknown-argument-is-refused', (root) => ['--pakage', join(root, 'nope')], 1, 'this run does not take --pakage'],
]

/** A ledger row as `renderLedger` writes it, so a case cannot assert a row the gate never prints. */
const row = (entry, name, file, homes, where = 'signature') => `| \`${entry}\` | \`${name}\` | \`${file}\` | ${homes.map((h) => `\`${h}\``).join(', ')} | ${where} |`
const BASE_ROWS = [
  row('.', 'LasagnaCapabilities', 'build/src/plugin/capabilities.d.ts', ['./plugin']),
  row('./isolation', 'TenantModelContract', 'build/src/types/contracts.d.ts', ['./types']),
  row('./sdk', 'PluginException', 'build/src/plugin/exceptions.d.ts', ['./plugin']),
]
const REACH = (decl, file, froms) => `${decl} (declared at ${file}) is reachable from the published signatures of ${froms}`

/**
 * The cases over judged packages. `null` cases commit the fixture through `--update` and then verify
 * it, and must be green with the rows named. `defect` cases commit the NULL fixture, plant the defect,
 * rewrite every golden through api-extractor with the reclassification so the diff matches, and must
 * go red on the judgement alone. `run` cases carry their own procedure.
 */
const XE_CASES = [
  // ---- nulls
  { name: 'null-base', kind: 'null', controls: [], rows: BASE_ROWS },
  { name: 'null-value-positions', kind: 'null', controls: ['valuePositions'], rows: [row('./isolation', 'PluginException', 'build/src/plugin/exceptions.d.ts', ['./plugin'])] },
  { name: 'null-module-entry', kind: 'null', controls: ['moduleEntry'], rows: [row('.', 'ProviderOptions', 'build/src/providers/sol_provider.d.ts', ['./providers/sol_provider'])] },
  { name: 'null-unique-symbol', kind: 'null', controls: ['uniqueSymbol'], rows: [] },
  { name: 'null-owner-map-extra-directory', kind: 'null', controls: ['extraDir'], rows: [] },
  { name: 'null-alias-both-names', kind: 'null', controls: ['aliasBoth'], rows: [row('./isolation', 'TenantRecordShape', 'build/src/types/aliased.d.ts', ['./types'])] },
  {
    name: 'null-declaration-forms',
    kind: 'null',
    controls: ['declForms'],
    rows: ['FormInterface', 'FormAlias', 'FormClass', 'FormAbstract', 'formFn', 'FormConstEnum', 'FormEnum', 'FormNs', 'formConst', 'formLet', 'formArrow'].map((n) => row('./isolation', n, 'build/src/types/forms.d.ts', ['./types'])),
  },
  { name: 'null-enum-in-initializers', kind: 'null', controls: ['enumInitCross'], rows: [row('./isolation', 'Mode', 'build/src/types/mode.d.ts', ['./types'], 'initializer only')] },
  { name: 'null-link-to-another-entry', kind: 'null', controls: ['linkCross'], rows: [] },
  { name: 'null-default-home-with-named-export', kind: 'null', controls: ['defaultHomeNamed'], rows: [row('.', 'SolProvider', 'build/src/providers/sol_provider.d.ts', ['./providers/sol_provider'])] },
  { name: 'null-augmentations-moved', kind: 'null', controls: ['augmented'], rows: [] },
  { name: 'null-augmentations-moved-lower-case-drive', kind: 'null', controls: ['augmented'], rows: [], lowerDrive: true },
  { name: 'null-bare-specifier-declared', kind: 'null', controls: ['luxonDeclared'], rows: [] },
  { name: 'null-signature-names-an-augmented-third-party-type', kind: 'null', controls: ['augmentedThirdPartyInSignature'], rows: [] },
  { name: 'null-beta-names-beta-across-entries', kind: 'null', controls: ['betaCrossBeta'], rows: [row('./isolation', 'BetaShape', 'build/src/types/shape.d.ts', ['./types'])] },
  { name: 'null-entry-re-exports-a-third-party-type', kind: 'null', controls: ['thirdPartyReExport'], rows: [] },
  { name: 'null-namespace-export-of-an-owned-module', kind: 'null', controls: ['namespaceExportOwned'], rows: [] },
  // ---- ABI-08 defects, with the golden diff matching
  { name: 'defect-hidden', kind: 'defect', controls: ['hidden'], needles: [REACH('HiddenOptions', 'build/src/isolation/unpublished/hidden.d.ts', './isolation')] },
  { name: 'defect-shadow', kind: 'defect', controls: ['shadow'], needles: [REACH('LasagnaCapabilities', 'build/src/isolation/unpublished/shadow.d.ts', './isolation')] },
  { name: 'defect-deep-two-layers', kind: 'defect', controls: ['deep'], needles: [REACH('Outer', 'build/src/sdk/unpublished/deep.d.ts', './sdk'), REACH('Inner', 'build/src/sdk/unpublished/deep.d.ts', './sdk')] },
  { name: 'defect-deep-through-another-entry', kind: 'defect', controls: ['deepCross'], needles: [REACH('RowMeta', 'build/src/types/unpublished/row_meta.d.ts', './isolation, ./types')] },
  { name: 'defect-three-layers-behind-another-entry', kind: 'defect', controls: ['threeBehind'], needles: ['LayerOne', 'LayerTwo', 'LayerThree'].map((n) => REACH(n, 'build/src/types/unpublished/layers.d.ts', './isolation, ./types')) },
  { name: 'defect-collision-renamed', kind: 'defect', controls: ['collision'], needles: ['so its golden prints Widget_2'] },
  { name: 'defect-ghost-barrel', kind: 'defect', controls: ['ghostbarrel'], needles: [REACH('SecretShape', 'build/src/ghost/secret.d.ts', './isolation')] },
  { name: 'defect-home-lost', kind: 'defect', controls: ['homeLost'], needles: [REACH('TenantModelContract', 'build/src/types/contracts.d.ts', './isolation')] },
  { name: 'defect-release-tag-across-entries', kind: 'defect', controls: ['betaCross'], needles: ['useShape is marked @public but names BetaShape (published by ./types), which is marked @beta'] },
  { name: 'defect-namespace-member', kind: 'defect', controls: ['namespaced'], needles: [REACH('Limits', 'build/src/sdk/unpublished/ns.d.ts', './sdk')], forbid: ['disagree'] },
  { name: 'defect-side-door-control', kind: 'defect', controls: ['sidedoorControl'], needles: [REACH('HiddenOptions', 'build/src/internal/hidden.d.ts', './isolation')] },
  { name: 'defect-side-door', kind: 'defect', controls: ['sidedoor'], needles: ['./isolation exports HiddenOptions (declared at build/src/internal/hidden.d.ts) from src/internal, which it does not own'] },
  { name: 'defect-side-door-renamed', kind: 'defect', controls: ['sidedoorRenamed'], needles: ['./isolation exports IsolationOptions (declared at build/src/internal/hidden.d.ts) from src/internal, which it does not own'] },
  { name: 'defect-side-door-namespace', kind: 'defect', controls: ['sidedoorNamespace'], needles: ['./isolation exports internals.HiddenOptions (declared at build/src/internal/hidden.d.ts) from src/internal'] },
  { name: 'defect-side-door-namespace-bare', kind: 'defect', controls: ['sidedoorNamespaceBare'], needles: ['./isolation exports internals.HiddenOptions (declared at build/src/internal/hidden.d.ts) from src/internal'] },
  { name: 'defect-side-door-cross-entry', kind: 'defect', controls: ['sidedoorCrossEntry'], needles: ['./isolation exports TenantModelContract (declared at build/src/types/contracts.d.ts) from src/types, which it does not own'] },
  // What the refusal means for another entry: a declaration published only through a side door is not
  // nameable through it, so the entry that names it is told nobody exports it.
  { name: 'defect-side-door-used-by-another-entry', kind: 'defect', controls: ['sidedoorUsedElsewhere'], needles: ['./isolation exports HiddenOptions (declared at build/src/internal/hidden.d.ts) from src/internal, which it does not own', REACH('HiddenOptions', 'build/src/internal/hidden.d.ts', './sdk')] },
  { name: 'defect-owner-map-undeclared-directory', kind: 'defect', controls: ['extraDirUndeclared'], needles: ['./plugin exports CacheContract (declared at build/src/contracts/cache.d.ts) from src/contracts, which it does not own'] },
  // A broken owner map means nothing is judged, so the id stays in the report and the diff moves with
  // it: stripping the id from a package nobody judged would hide every forgotten export it has.
  { name: 'defect-owner-map-double-claim', kind: 'defect', controls: ['ownerDoubleClaim'], needles: ['gives src/types to both ./types and ./isolation'], diffMoves: true },
  { name: 'defect-owner-map-missing-key', kind: 'defect', controls: ['ownerMissingKey'], needles: ['entry-directories.json names no directory for ./sdk'], diffMoves: true },
  { name: 'defect-internal-unexported', kind: 'defect', controls: ['internalUnexported'], needles: [REACH('_HiddenInternal', 'build/src/internal/hidden_internal.d.ts', './isolation')] },
  { name: 'defect-internal-member-only', kind: 'defect', controls: ['internalMemberOnly'], needles: [REACH('HiddenOptions', 'build/src/internal/hidden.d.ts', './isolation')] },
  { name: 'defect-alias-only-home', kind: 'defect', controls: ['aliasOnly'], needles: ['prints TenantRecordShape (declared at build/src/types/aliased.d.ts), which ./types publishes only as TenantRecord'] },
  { name: 'defect-declaration-forms-hidden', kind: 'defect', controls: ['declFormsHidden'], needles: ['FirstMode', 'SecondMode', 'HiddenBase', 'HiddenNs', 'hiddenConst'].map((n) => REACH(n, 'build/src/internal/forms.d.ts', './isolation')) },
  { name: 'defect-enum-in-an-initializer', kind: 'defect', controls: ['enumInitHidden'], needles: ['names Mode (declared at build/src/internal/hidden_mode.d.ts) only inside an initializer, which api-extractor does not analyse, and no entry exports it'] },
  { name: 'defect-enum-in-an-initializer-masked-by-a-namesake', kind: 'defect', controls: ['enumInitHiddenMasked'], needles: ['names Mode (declared at build/src/internal/hidden_mode.d.ts) only inside an initializer, which api-extractor does not analyse, and no entry exports it'] },
  { name: 'defect-home-bound-only-as-default', kind: 'defect', controls: ['defaultHome'], needles: ['its golden prints SolProvider (declared at build/src/providers/sol_provider.d.ts), which ./providers/sol_provider publishes only as default'] },
  { name: 'defect-import-equals-hidden', kind: 'defect', controls: ['importEqualsHidden'], needles: ['carries an import-equals declaration of H'] },
  { name: 'defect-import-equals-masked', kind: 'defect', controls: ['importEqualsCrossMasked'], needles: ['carries an import-equals declaration of H'] },
  { name: 'defect-bare-specifier-types-undeclared', kind: 'defect', controls: ['luxonUndeclared'], needles: ['imports luxon, whose declarations come from @types/luxon, which @fx/sol does not declare'] },
  { name: 'defect-bare-specifier-no-declarations', kind: 'defect', controls: ['luxonNoTypes'], needles: ['imports luxon, whose declarations do not resolve'] },
  { name: 'defect-bare-specifier-ambient-module', kind: 'defect', controls: ['ambientModule'], needles: ['imports virtual-thing, a package @fx/sol declares neither as a dependency nor as a peer'] },
  { name: 'defect-link-to-nothing', kind: 'defect', controls: ['linkNowhere'], needles: ['ae-unresolved-link'] },
  { name: 'defect-name-with-no-declaration', kind: 'defect', controls: ['undeclaredName'], needles: ['undeclaredOf (in build/src/isolation/undeclared.d.ts) names Missing, which the checker resolves to no declaration'] },
  { name: 'defect-export-of-nothing', kind: 'defect', controls: ['exportsMissing'], needles: ['./isolation exports Missing, which the checker resolves to no declaration'] },
  { name: 'defect-owner-map-names-a-key-nobody-exports', kind: 'defect', controls: ['ownerExtraKey'], needles: ['entry-directories.json gives directories to ./ghost, which is not an exports key with a runtime target'], diffMoves: true },
  { name: 'defect-layout-table-forgets-an-entry', kind: 'defect', controls: ['layoutForgetsAnEntry'], needles: ['entry-directories.json gives directories to ./sdk, and the layout table it names gives that entry none'], diffMoves: true },
  // ---- ABI-09 defects
  { name: 'abi09-hidden-type-in-an-owned-file', kind: 'defect', controls: ['augHiddenOwned'], nullControls: ['augmented'], needles: ["augments @adonisjs/core/http's Router with hidden typed by HiddenMacro (declared at build/src/unpublished_aug.d.ts), which no entry exports"], forbid: ['augmentation of @adonisjs/core/http names HiddenMacro'] },
  { name: 'abi09-hidden-type-in-an-unowned-file', kind: 'defect', controls: ['augHiddenUnowned'], nullControls: ['augmented'], needles: ["augments @adonisjs/core/http's Router with hidden typed by HiddenMacro (declared at build/src/identity/hidden_macro.d.ts), which no entry exports"] },
  { name: 'abi09-router-augmentation-left-behind', kind: 'defect', controls: ['augLeftBehind'], needles: ['build/src/http/router_macros.d.ts carries a module augmentation that no published entry\'s declarations reach'] },
  { name: 'abi09-route-scope-callback-left-behind', kind: 'defect', controls: ['augCallbackBehind'], nullControls: ['augmented'], needles: [REACH('RouteScopeCallback', 'build/src/http/route_callback.d.ts', '.')] },
  { name: 'abi09-plugin-no-longer-reaches-it', kind: 'defect', controls: ['augPluginUnreached'], nullControls: ['augmented'], needles: ['nothing in ./plugin\'s declarations imports it, so a host importing only ./plugin loses its members'] },
  { name: 'abi09-member-typed-inline', kind: 'defect', controls: ['augInline'], nullControls: ['augmented'], needles: ["augments @adonisjs/core/http's Router with central typed inline"] },
  { name: 'abi09-target-not-declared', kind: 'defect', controls: ['augUndeclaredTarget'], nullControls: ['augmented'], needles: ['augments @adonisjs/http-server, which @fx/sol declares neither as a dependency nor as a peer'] },
  { name: 'abi09-augmentation-with-no-row', kind: 'defect', controls: ['augUndeclaredRow'], nullControls: ['augmented'], needles: ['carries a module augmentation, and entry-directories.json names no entry that must reach it'] },
  { name: 'abi09-non-interface-inside-an-augmentation', kind: 'defect', controls: ['augNonInterface'], nullControls: ['augmented'], needles: ['declares a TypeAliasDeclaration inside its augmentation of @adonisjs/core/http'] },
  { name: 'abi09-member-typed-by-a-third-party-type', kind: 'defect', controls: ['augMemberThirdParty'], nullControls: ['augmented'], needles: ["augments @adonisjs/core/http's Router with ready typed by Promise, which is not a declaration of this package that an entry publishes"] },
  { name: 'abi09-augmentation-file-imports-undeclared', kind: 'defect', controls: ['augBareImport'], nullControls: ['augmented'], needles: ['build/src/http_augmentations.d.ts imports @adonisjs/http-server, a package @fx/sol declares neither as a dependency nor as a peer'] },
  { name: 'abi09-row-for-a-module-with-no-augmentation', kind: 'defect', controls: ['augStaleRow'], nullControls: ['augmented'], needles: ['entry-directories.json names src/tenancy as a module augmentation, and no declaration a published entry reaches there carries one'] },
  { name: 'abi09-relative-augmentation-target', kind: 'defect', controls: ['augRelativeTarget'], nullControls: ['augmented'], needles: ["augments ./types/registry.js, a module of the package's own by a relative name"] },
  { name: 'abi09-import-type-of-an-undeclared-module', kind: 'defect', controls: ['augImportTypeUndeclared'], nullControls: ['augmented'], needles: ["names import('@adonisjs/http-server').Router through an import type", 'build/src/http_augmentations.d.ts imports @adonisjs/http-server, a package @fx/sol declares neither as a dependency nor as a peer'] },
  { name: 'abi09-row-names-no-entry', kind: 'defect', controls: ['augRowNotAnEntry'], nullControls: ['augmented'], needles: ['entry-directories.json says ./nope must reach src/http_augmentations, and ./nope is not an entry the exports map publishes'] },
  { name: 'abi09-declare-global-by-path-reference', kind: 'defect', controls: ['declareGlobal'], needles: ['carries declare global', 'carries a triple-slash path reference'] },
  { name: 'abi09-export-import-alias', kind: 'defect', controls: ['exportImportAlias'], needles: ['carries an import-equals declaration of Options'] },
  { name: 'abi09-imports-field', kind: 'defect', controls: ['importsField'], needles: ['package.json carries an imports field'] },
  // ---- the closing round of 2026-10-06, host lens: what a host resolves, and what merges into nothing
  { name: 'defect-paths-alias-a-host-cannot-resolve', kind: 'defect', controls: ['pathsAlias'], needles: ['imports ~types/contracts.js, which a host resolving it from the shipped declaration does not resolve'] },
  { name: 'defect-module-suffix-a-host-does-not-take', kind: 'defect', controls: ['moduleSuffixes'], needles: ['imports ./contracts.js, which a host resolving it from the shipped declaration reaches as build/src/types/contracts.d.ts, and the gate judged build/src/types/contracts.gate.d.ts'] },
  { name: 'defect-extensionless-specifier', kind: 'defect', controls: ['bundlerExtensionless'], needles: ['imports ../types/contracts, which a host resolving it from the shipped declaration does not resolve'] },
  { name: 'defect-specifier-in-the-wrong-case', kind: 'defect', controls: ['miscasedImport'], needles: ['imports ../Types/contracts.js, whose case differs from the file on disk, build/src/types/contracts.d.ts'] },
  { name: 'defect-bare-specifier-optional-peer', kind: 'defect', controls: ['optionalPeer'], needles: ['imports opt-lib, a peer @fx/sol marks optional, and entry-directories.json does not admit it for ./types'] },
  { name: 'null-cross-entry-namespace-export', kind: 'null', controls: ['namespaceCrossEntry'], rows: [row('./isolation', 'Limits', 'build/src/sdk/limits_ns.d.ts', ['./sdk'])] },
  { name: 'defect-link-to-a-missing-member', kind: 'defect', controls: ['linkMissingMember'], needles: ['ae-unresolved-link'] },
  { name: 'null-link-to-a-member', kind: 'null', controls: ['linkMember'], rows: [] },
  { name: 'defect-home-exports-a-class-as-a-type', kind: 'defect', controls: ['typeOnlyClassHome'], needles: ['./plugin exports PluginException as a type only, and it declares a value'] },
  { name: 'abi09-script-declaration-file', kind: 'defect', controls: ['scriptGlobals'], needles: ['build/src/internal/env_globals.d.ts is a script, so every declaration in it is global'] },
  { name: 'abi09-target-that-does-not-resolve', kind: 'defect', controls: ['augTargetUnresolved'], nullControls: ['augmented'], needles: ['augments @adonisjs/core/types/http, which does not resolve from it'] },
  { name: 'abi09-interface-that-merges-into-nothing', kind: 'defect', controls: ['augMergesNothing'], nullControls: ['augmented'], needles: ['with an interface HttpRouter that @adonisjs/core/http does not declare'] },
  { name: 'abi09-heritage-of-a-third-party-type', kind: 'defect', controls: ['augHeritageThirdParty'], nullControls: ['augmented'], needles: ["augments @adonisjs/core/http's Request with a heritage clause naming CookieJar"] },
  // ---- the closing round of 2026-10-06, ABI-08 lens: names nothing answers, globals, and false reds
  { name: 'defect-qualified-name-with-no-declaration', kind: 'defect', controls: ['unresolvedQualified'], needles: ['routerOf (in build/src/isolation/qualified.d.ts) names Missing, which the checker resolves to no declaration'] },
  { name: 'defect-import-type-with-no-declaration', kind: 'defect', controls: ['unresolvedImportType'], needles: ['routerOf (in build/src/isolation/import_type.d.ts) names Missing, which the checker resolves to no declaration'] },
  { name: 'defect-namespace-member-with-no-declaration', kind: 'defect', controls: ['unresolvedNamespaceMember'], needles: ['./isolation exports Http.Missing, which the checker resolves to no declaration'] },
  { name: 'defect-initializer-names-an-undeclared-package', kind: 'defect', controls: ['initializerUndeclared'], needles: ['build/src/types/mode_ref.d.ts imports tenant-modes, a package @fx/sol declares neither as a dependency nor as a peer'] },
  // Also the guard on the directory TypeScript reads: the canary runs first, and with its directory left
  // as TypeScript's this package's own types package is not found and api-extractor throws instead.
  { name: 'defect-global-a-types-package-declares', kind: 'defect', controls: ['globalTypesListed'], needles: ['currentGlobal (in build/src/types/global_ref.d.ts) names TenantGlobal, a global @types/tenant-globals declares'], forbid: ['Unable to follow symbol'] },
  { name: 'defect-types-directive-undeclared', kind: 'defect', controls: ['globalByDirectiveUndeclared'], needles: ['build/src/types/global_ref.d.ts carries a types directive for tenant-globals, a types package @fx/sol declares neither'] },
  { name: 'defect-unique-symbol-in-a-type-query', kind: 'defect', controls: ['uniqueSymbolInTypeQuery'], needles: ['a published declaration of ./sdk names the unique symbol kBrand (declared at build/src/sdk/unpublished/brand.d.ts) outside a computed key'] },
  { name: 'null-type-query-of-globalThis', kind: 'null', controls: ['globalThisRef'], rows: [] },
  { name: 'null-global-loaded-by-a-declared-directive', kind: 'null', controls: ['globalByDirectiveDeclared'], rows: [] },
  { name: 'null-global-loaded-by-a-subpath-directive', kind: 'null', controls: ['globalBySubpathDirective'], rows: [] },
  { name: 'null-node-global-listed-in-types', kind: 'null', controls: ['nodeGlobalListed'], rows: [] },
  { name: 'null-global-of-a-module-the-closure-imports', kind: 'null', controls: ['globalOfAnImportedModule'], rows: [] },
  { name: 'null-anonymous-default-exports', kind: 'null', controls: ['anonymousDefaults'], rows: [] },
  // ---- the closing round of 2026-10-06, ABI-09 lens: what an augmentation ships by other routes
  { name: 'abi09-type-argument-with-no-declaration', kind: 'defect', controls: ['augUnresolvedTypeArgument'], nullControls: ['augmented'], needles: ["augments @adonisjs/core/http's Request with tenantKey typed by Macro, whose type argument is NoSuchType, which resolves to no declaration"] },
  { name: 'abi09-new-interface-shipped-into-the-target', kind: 'defect', controls: ['augNewInterface'], nullControls: ['augmented'], needles: ['with an interface TenantScope that @adonisjs/core/http does not declare'] },
  { name: 'abi09-import-type-in-a-heritage-clause', kind: 'defect', controls: ['augTypeofImport'], nullControls: ['augmented'], needles: ["names typeof import('./internal/hidden_cfg.js') through an import type"] },
  { name: 'abi09-heritage-clause-of-a-lib-type', kind: 'defect', controls: ['augHeritageRecord'], nullControls: ['augmented'], needles: ["augments @adonisjs/core/http's Router with a heritage clause naming Record"] },
  { name: 'abi09-inline-type-argument', kind: 'defect', controls: ['augInlineTypeArgument'], nullControls: ['augmented'], needles: ["with central typed by Macro, whose type argument is (callback: () => void) => { secret: string }, written inline"] },
  { name: 'abi09-member-typed-by-a-beta-type', kind: 'defect', controls: ['augBetaMember'], nullControls: ['augmented'], needles: ['with central typed by BetaScopeMacro (declared at build/src/route_scope.d.ts), which is marked @beta'] },
  { name: 'abi09-row-omits-an-entry-that-reaches-it', kind: 'defect', controls: ['augRowOmitsAReacher'], nullControls: ['augmented'], needles: ["./plugin reaches build/src/http_augmentations.d.ts's module augmentation and entry-directories.json's row for src/http_augmentations does not name it"] },
  { name: 'abi09-target-is-a-dependency', kind: 'defect', controls: ['augTargetIsADependency'], nullControls: ['augmented'], needles: ['augments @adonisjs/core/http, a dependency of @fx/sol and not a peer'] },
  { name: 'abi09-augmentation-without-importing-its-target', kind: 'defect', controls: ['augWithoutTargetImport'], nullControls: ['augmented'], needles: ['augments @adonisjs/core/http without importing it'], forbid: ['that @adonisjs/core/http does not declare'] },
  { name: 'null-augmentation-reached-by-a-types-directive', kind: 'null', controls: ['augReachedByDirective'], rows: [] },
  // A computed key is how a container binding is keyed, and the one part of a member its type does not
  // judge: these reach the walk over the block, each branch of it on its own.
  { name: 'null-augmentation-keyed-by-a-published-symbol', kind: 'null', controls: ['augKeyPublished'], rows: [] },
  { name: 'abi09-key-no-entry-exports', kind: 'defect', controls: ['augKeyUnexported'], nullControls: ['augmented'], needles: ['augmentation of @adonisjs/core/http names TENANT_KEY (declared at build/src/internal/keys.d.ts), which no entry exports'] },
  { name: 'abi09-key-with-no-declaration', kind: 'defect', controls: ['augKeyUnresolved'], nullControls: ['augmented'], needles: ['augmentation of @adonisjs/core/http names NO_SUCH_KEY, which resolves to no declaration'] },
  { name: 'null-augmentation-keyed-by-a-global-every-reacher-loads', kind: 'null', controls: ['augKeyGlobalLoaded'], rows: [] },
  { name: 'abi09-key-a-global-declares', kind: 'defect', controls: ['augKeyGlobal'], nullControls: ['augmented'], needles: ['augmentation of @adonisjs/core/http names TENANT_GLOBAL_KEY, a global @types/tenant-globals declares'] },
  { name: 'abi09-reach-through-a-paths-alias', kind: 'defect', controls: ['augReachThroughPathsAlias'], nullControls: ['augmented'], needles: ['build/src/plugin/request_macro.d.ts imports ~root/http_augmentations.js, which a host resolving it from the shipped declaration does not resolve'] },
  { name: 'abi09-target-is-an-optional-peer', kind: 'defect', controls: ['augTargetIsAnOptionalPeer'], nullControls: ['augmented'], needles: ['augments @adonisjs/core/http, a peer @fx/sol marks optional, so a host may not have it at all'], forbid: ['does not declare'] },
  { name: 'defect-types-directive-to-an-unpublished-subpath', kind: 'defect', controls: ['typesDirectiveToAnUnpublishedSubpath'], needles: ['build/src/types/directive_user.d.ts carries a types directive for @fx/sol/nope, a subpath of this package its exports map does not publish'] },
  // ---- procedures
  { name: 'new-cross-entry-reference-is-a-ledger-diff', kind: 'run', run: 'newReference' },
  { name: 'ledger-row-deleted', kind: 'run', run: 'ledgerDrift' },
  { name: 'golden-written-by-plain-api-extractor', kind: 'run', run: 'plainGolden' },
  { name: 'config-disarms-the-reclassified-id', kind: 'run', run: 'configDisarms' },
  { name: 'other-ids-still-reach-the-golden', kind: 'run', run: 'otherIds' },
  { name: 'update-writes-nothing-over-a-violation', kind: 'run', run: 'updateRefuses', controls: ['hidden'], needle: 'HiddenOptions' },
  { name: 'update-writes-nothing-over-a-renamed-name', kind: 'run', run: 'updateRefuses', controls: ['collision'], needle: 'Widget_2' },
  { name: 'update-writes-nothing-over-a-release-tag', kind: 'run', run: 'updateRefuses', controls: ['betaCross'], needle: 'marked @beta' },
  { name: 'update-writes-nothing-over-an-import-line', kind: 'run', run: 'updateRefuses', controls: ['luxonUndeclared'], needle: 'imports luxon' },
  { name: 'update-writes-nothing-over-a-relative-import-line', kind: 'run', run: 'updateRefuses', controls: ['unresolvedRelative'], needle: "imports by the relative specifier ./gone.js" },
  { name: 'entry-without-a-config-is-not-judged', kind: 'run', run: 'entryWithoutConfig' },
  { name: 'owner-map-held-against-its-layout-table', kind: 'run', run: 'layoutDisagrees' },
  { name: 'owner-map-omits-the-entry-own-directory', kind: 'run', run: 'updateRefuses', controls: ['ownerOmitsOwnDirectory'], needle: 'does not give ./sdk the directory its own target lies in (src/sdk)' },
  { name: 'owner-map-names-no-layout-table', kind: 'run', run: 'ownerMapEdit', edit: 'dropLayout', needle: 'names no layout table' },
  { name: 'owner-map-carries-an-unread-field', kind: 'run', run: 'ownerMapEdit', edit: 'unreadField', needle: 'carries exemptions, which this gate does not read' },
  { name: 'owner-map-without-augmentations', kind: 'run', run: 'ownerMapEdit', edit: 'dropAugmentations', needle: 'carries no augmentations object' },
  { name: 'owner-map-entry-with-no-directory', kind: 'run', run: 'ownerMapEdit', edit: 'emptyEntry', needle: 'gives ./sdk no directory list' },
  { name: 'layout-table-row-it-cannot-read', kind: 'run', run: 'layoutUnreadable' },
  { name: 'second-package-without-a-map-keeps-the-id', kind: 'run', run: 'secondPackageKeepsId' },
  { name: 'second-package-without-a-map-null', kind: 'run', run: 'secondPackageNull' },
  { name: 'model-loses-fileUrlPath', kind: 'run', run: 'tamper', tamper: 'fileUrlPath', needle: 'has no fileUrlPath' },
  { name: 'model-loses-canonicalReference', kind: 'run', run: 'tamper', tamper: 'canonicalReference', needle: 'has no canonicalReference' },
  { name: 'model-loses-excerptTokens', kind: 'run', run: 'tamper', tamper: 'excerptTokens', needle: 'has no excerptTokens' },
  { name: 'model-loses-releaseTag', kind: 'run', run: 'tamper', tamper: 'releaseTag', needle: 'unknown releaseTag' },
  { name: 'model-names-another-version', kind: 'run', run: 'tamper', tamper: 'toolVersion', needle: 'the doc model was written by api-extractor 7.0.0' },
  { name: 'installed-version-is-not-the-pin', kind: 'run', run: 'tamper', tamper: 'none', version: '7.60.0', needle: 'the installed api-extractor is 7.60.0' },
  { name: 'canary-under-a-tool-that-trims-internal', kind: 'run', run: 'tamper', tamper: 'trimInternal', needle: "the canary did not end as its cases expect" },
  // The agreement, isolated: a tool whose stream stops reporting one declaration, and one whose stream
  // names a declaration its own doc model does not carry. No other clause sees either.
  { name: 'stream-stops-reporting-a-declaration', kind: 'run', run: 'tamper', tamper: 'none', messages: 'dropPluginException', needle: "the checker finds ./sdk naming PluginException (declared at build/src/plugin/exceptions.d.ts) outside an initializer, and api-extractor's ae-forgotten-export stream does not report it" },
  { name: 'stream-names-what-the-model-lacks', kind: 'run', run: 'tamper', tamper: 'none', messages: 'renamePluginException', needle: 'api-extractor reports PluginExceptionX as a forgotten export, and the doc model carries no declaration of that name' },
  { name: 'model-attaches-a-name-to-another-file', kind: 'run', run: 'tamper', tamper: 'moveFile', needle: 'the doc model and the checker disagree about what ./types exports' },
  { name: 'stream-reports-what-the-checker-does-not-reach', kind: 'run', run: 'tamper', tamper: 'none', messages: 'outerToInner', controls: ['deep'], needle: 'api-extractor reports Inner (declared at build/src/sdk/unpublished/deep.d.ts) as a forgotten export, and the checker finds no published declaration of ./sdk naming that declaration' },
  // The canary alone: a tool that misbehaves only on what the canary plants, over a package with none
  // of it, so every expected sentence is said and one more is.
  { name: 'canary-hears-what-it-did-not-expect', kind: 'run', run: 'tamper', tamper: 'none', messages: 'outerRenamed', needle: "ABI-08's canary did not expect the judgement to say" },
  { name: 'canary-misses-what-it-expected', kind: 'run', run: 'tamper', tamper: 'dropInner', needle: "ABI-08's canary expected the installed api-extractor's judgement to say \"@fx/sol: Inner (declared at build/src/sdk/unpublished/deep.d.ts)" },
  { name: 'prepared-config-trims-release-tags', kind: 'run', run: 'tamper', tamper: 'none', prepared: 'trim', needle: 'the prepared doc model trims release tags' },
  { name: 'stamp-missing', kind: 'run', run: 'stampMissing' },
  { name: 'stamp-records-another-case-count', kind: 'run', run: 'stampEdit', edit: 'cases', needle: 'self-test case(s) and the gate defines' },
  { name: 'stamp-written-under-another-version', kind: 'run', run: 'stampEdit', edit: 'version', needle: 'the stamp was written under api-extractor 7.58.9' },
  { name: 'stamp-module-list-edited', kind: 'run', run: 'stampEdit', edit: 'modules', needle: "the stamp's module list does not produce its own digest" },
  { name: 'closure-module-changed-with-the-stamp-left', kind: 'run', run: 'closureMoved' },
  { name: 'root-pins-a-range', kind: 'run', run: 'rootPinsARange' },
  // ---- the closing round of 2026-10-06: what moves no golden, what the runner reads, what it writes
  { name: 'augmentation-member-renamed-is-a-diff', kind: 'run', run: 'augmentationDrift', plant: 'rename' },
  { name: 'augmentation-member-made-optional-is-a-diff', kind: 'run', run: 'augmentationDrift', plant: 'optional' },
  { name: 'augmentation-interface-deleted-is-a-diff', kind: 'run', run: 'augmentationDrift', plant: 'deleteRouter' },
  { name: 'config-extends-a-disarm-judged', kind: 'run', run: 'updateRefuses', controls: ['betaLeak', 'extendsDisarmsRelease'], needle: 'its messages as api-extractor loads them, extends included, sets ae-incompatible-release-tags.addToApiReportFile false' },
  { name: 'config-extends-a-disarm-unjudged', kind: 'run', run: 'updateRefuses', controls: ['hidden', 'noOwnerMap', 'extendsDisarmsForgotten'], needle: 'its messages as api-extractor loads them, extends included, sets ae-forgotten-export.addToApiReportFile false' },
  { name: 'config-includes-forgotten-exports', kind: 'run', run: 'updateRefuses', controls: ['configIncludesForgotten'], needle: 'sets apiReport.includeForgottenExports, under which', forbid: ['the two disagree', 'nameable from no entry'] },
  { name: 'config-doc-model-includes-forgotten-exports', kind: 'run', run: 'updateRefuses', controls: ['configDocModelIncludesForgotten'], needle: 'sets docModel.includeForgottenExports, under which', forbid: ['the two disagree', 'nameable from no entry'] },
  { name: 'config-overrides-the-tsconfig', kind: 'run', run: 'updateRefuses', controls: ['configOverridesTsconfig'], needle: "api-extractor.sdk.json: sets compiler.overrideTsconfig, and this gate builds the program from the package's own tsconfig" },
  { name: 'exports-key-outside-the-shape-is-not-judged', kind: 'run', run: 'updateRefuses', controls: ['exportsOutsideShape'], needle: 'exports key ./types is outside the shape ABI-01 admits, so the judgement cannot tell what it publishes and nothing here is judged' },
  { name: 'verdict-does-not-depend-on-the-working-directory', kind: 'run', run: 'cwdIndependent', controls: ['globalTypesUnlisted'], needle: 'Unable to follow symbol for "TenantGlobal"' },
  { name: 'stale-golden-is-refused-and-removed', kind: 'run', run: 'staleGolden' },
  { name: 'stale-ledger-of-an-unjudged-package', kind: 'run', run: 'staleLedger' },
  { name: 'ledger-emptied-is-removed', kind: 'run', run: 'ledgerEmptied' },
  { name: 'report-name-without-an-extension', kind: 'run', run: 'reportName', variant: 'extensionless', golden: 'sol.isolation.api.md' },
  { name: 'report-name-with-the-unscoped-token', kind: 'run', run: 'reportName', variant: 'token', golden: 'sol.isolation.api.md' },
  { name: 'report-name-with-another-token', kind: 'run', run: 'reportName', variant: 'otherToken', refused: true, needle: 'api-extractor reads and writes this golden at' },
  { name: 'report-with-a-second-variant', kind: 'run', run: 'reportName', variant: 'variants', refused: true, needle: 'writes 2 report variant(s) (public, complete)' },
  { name: 'relative-package-path', kind: 'run', run: 'relativePackage' },
  { name: 'package-equals-form-names-one', kind: 'run', run: 'packageEquals' },
]

/** The augmentation plants of the drift cases, and what the augmentations file says after each. */
const AUG_DRIFTS = {
  rename: { plant: (s) => s.replace('tenant: RouteScopeMacro;', 'tenancy: RouteScopeMacro;'), after: (t) => t.includes('| `Router` | `tenancy` |') && !t.includes('| `Router` | `tenant` |') },
  optional: { plant: (s) => s.replace('tenant: RequestTenantMacro;', 'tenant?: RequestTenantMacro;'), after: (t) => t.includes('| `Request` | `tenant?` |') },
  deleteRouter: { plant: (s) => s.replace('    interface Router {\n        tenant: RouteScopeMacro;\n    }\n', ''), after: (t) => !t.includes('`Router`') && t.includes('| `Request` | `tenant` |') },
}

/** The `apiReport` edits of the report-name cases, by name. */
const REPORT_NAMES = {
  extensionless: (r) => (r.reportFileName = 'sol.isolation'),
  token: (r) => (r.reportFileName = '<unscopedPackageName>.isolation'),
  otherToken: (r) => (r.reportFileName = '<packageName>.isolation'),
  variants: (r) => (r.reportVariants = ['public', 'complete']),
}

/** How many cases a full self-test runs: computed from the case lists, never typed. */
export const PLANNED_CASES = BASE_CASES.length + RUN_CASES.length + 2 + XE_CASES.length

/** The doc-model tampers a fake api-extractor can apply, by name, as source the wrapper loads. */
const TAMPERS = {
  none: (m) => m,
  fileUrlPath: (m) => (m.members[0].members.forEach((i) => delete i.fileUrlPath), m),
  canonicalReference: (m) => (m.members[0].members.forEach((i) => delete i.canonicalReference), m),
  excerptTokens: (m) => (m.members[0].members.forEach((i) => delete i.excerptTokens), m),
  releaseTag: (m) => (m.members[0].members.forEach((i) => delete i.releaseTag), m),
  toolVersion: (m) => ((m.metadata.toolVersion = '7.0.0'), m),
  trimInternal: (m) => ((m.members[0].members = m.members[0].members.filter((i) => i.releaseTag !== 'Internal')), m),
  moveFile: (m) => {
    for (const i of m.members[0].members) if (i.name === 'TenantModelContract' && !String(i.canonicalReference).includes('!~')) i.fileUrlPath = 'build/src/plugin/exceptions.d.ts'
    return m
  },
  // A drop below the first layer says no new sentence anywhere: no stream reports the item and no
  // checker walk reaches it, so only the canary's expected sentence going missing can see it.
  dropInner: (m) => ((m.members[0].members = m.members[0].members.filter((i) => i.name !== 'Inner')), m),
}

/** What a fake api-extractor does to a message before the gate hears it, by name. */
const MESSAGE_TAMPERS = {
  dropPluginException: (m) => !(m.messageId === 'ae-forgotten-export' && /"PluginException"/.test(m.text)),
  renamePluginException: (m) => {
    if (m.messageId === 'ae-forgotten-export') m.text = String(m.text).replace('"PluginException"', '"PluginExceptionX"')
    return true
  },
  outerToInner: (m) => {
    if (m.messageId === 'ae-forgotten-export') m.text = String(m.text).replace('"Outer"', '"Inner"')
    return true
  },
  outerRenamed: (m) => {
    if (m.messageId === 'ae-forgotten-export') m.text = String(m.text).replace('"Outer"', '"OuterX"')
    return true
  },
}

/** What a fake api-extractor does to a prepared config, by name. */
const PREPARED_TAMPERS = {
  trim: (c) => {
    if (c.docModelGenerationOptions) c.docModelGenerationOptions.releaseTagsToTrim = new Set([1])
    return c
  },
}

/** Edits to a fixture's owner map, by name. */
const OWNER_MAP_EDITS = {
  dropLayout: (m) => delete m.layout,
  unreadField: (m) => (m.exemptions = ['./isolation']),
  dropAugmentations: (m) => delete m.augmentations,
  emptyEntry: (m) => (m.entries['./sdk'] = []),
}

/**
 * A copy of this gate's closure under its own root, with its own pin and a stamp that matches it, so
 * a case can change what only a root or a stamp holds without touching this repository.
 */
function closureTree(root, name, extractor, pinSpec) {
  const tree = join(root, name)
  rmSync(tree, { recursive: true, force: true })
  for (const m of gateClosure().modules) cpSync(join(ROOT, m.rel), join(tree, m.rel))
  writeFileSync(join(tree, 'package.json'), JSON.stringify({ name: 'scratch-root', private: true, devDependencies: { '@microsoft/api-extractor': pinSpec } }, null, 2))
  const gate = join(tree, 'scripts', 'check-api-report.mjs')
  writeFileSync(join(tree, 'scripts', STAMP_NAME), JSON.stringify({ version: extractorVersion(extractor), cases: PLANNED_CASES, ...gateClosure(gate, tree) }, null, 2))
  return { tree, gate }
}

async function xeRun(c, root, extractor, env) {
  const loaded = await import(pathToFileURL(extractor).href)
  const { Extractor, ExtractorConfig } = loaded.default ?? loaded
  const gate = (dir, extra = [], more = {}) => spawnSelf(['--package', dir, ...extra], root, { ...env, ...more })
  // Goldens written by api-extractor directly, through the program the gate itself would build.
  const ts = loadTypescript(extractor)
  const bypass = (dir, shape) =>
    asFrom(ts, dir, () => {
      const pkgJson = join(dir, 'package.json')
      for (const f of readdirSync(dir).filter(isConfig)) {
        const c = { configPath: join(dir, f), label: f }
        const environment = programEnvironment(ts, ExtractorConfig, c, pkgJson)
        if (environment.error) throw new Error(environment.error)
        Extractor.invoke(preparedWith(ExtractorConfig, c, pkgJson, environment, shape), { localBuild: true, messageCallback: (m) => { m.handled = true; m.logLevel = 'none' } })
      }
    })
  const fresh = (name, controls, opts) => {
    const dir = join(root, 'xe', name)
    rmSync(dir, { recursive: true, force: true })
    xeWrite(dir, controls, opts)
    return dir
  }
  // A package with no owner map and one entry. Its own forgotten exports stay in its report, and the base
  // fixture has three cross-entry references no owner map admits, so the plain twin publishes `./types`.
  const plainOneEntry = (name) => {
    const plain = join(root, 'xe', name)
    rmSync(plain, { recursive: true, force: true })
    xeWrite(plain, ['noOwnerMap', 'uniqueSymbol'], { name: '@fx/plain' })
    const pj = join(plain, 'package.json')
    const pk = JSON.parse(readFileSync(pj, 'utf8'))
    pk.exports = { './types': pk.exports['./types'] }
    writeFileSync(pj, JSON.stringify(pk, null, 2))
    for (const f of readdirSync(plain).filter(isConfig)) if (f !== 'api-extractor.types.json') rmSync(join(plain, f))
    return plain
  }
  const ledgerOf = (dir) => (existsSync(join(dir, 'etc', 'sol.cross-entry.md')) ? readFileSync(join(dir, 'etc', 'sol.cross-entry.md'), 'utf8') : '')
  const etcFiles = (dir) => (existsSync(join(dir, 'etc')) ? readdirSync(join(dir, 'etc')).filter((f) => f.endsWith('.md')).sort() : [])
  const violations = (r) => r.out.split('\n').filter((l) => l.startsWith('VIOLACION'))

  if (c.kind === 'null') {
    const written = fresh(c.name, c.controls)
    // A drive letter in the other case reaches the gate as a different string for the same file.
    const dir = c.lowerDrive ? written.replace(/^([A-Za-z]):/, (_, d) => `${d.toLowerCase()}:`) : written
    const u = await gate(dir, ['--update'])
    const r = await gate(dir)
    const ledger = ledgerOf(dir)
    // Every null fixture is the base plus its control, so its ledger is the base's three rows plus the
    // rows the case names, exactly: a row the case did not name is as much a failure as a missing one.
    const want = [...new Set([...BASE_ROWS, ...c.rows])]
    const missing = want.filter((x) => !ledger.includes(x))
    const extra = (ledger.match(/^\| `/gm) || []).length - want.length
    const ok = u.code === 0 && r.code === 0 && missing.length === 0 && extra === 0
    return { ok, r: u.code !== 0 ? u : r, note: missing.length ? `ledger lacks ${missing.join(' ; ')}` : extra ? `ledger has ${extra} row(s) more than the case names` : `${want.length} ledger rows` }
  }
  if (c.kind === 'defect') {
    const dir = fresh(c.name, c.nullControls || [])
    const u = await gate(dir, ['--update'])
    if (u.code !== 0) return { ok: false, r: u, note: `--update on the null fixture failed: ${violations(u).join(' | ').slice(0, 400)}` }
    xeWrite(dir, c.controls)
    await bypass(dir, withReclassified)
    const r = await gate(dir)
    const missing = c.needles.filter((n) => !r.out.includes(n))
    // A case over a broken owner map asserts what "not judged" means, which is two observable things: the
    // id stays in the report, so the golden diff moves, and no sentence of the judgement is said.
    const NOT_JUDGED = ['nameable from no entry', 'which it does not own', 'the two disagree', 'only inside an initializer']
    const forbidden = [...(c.forbid || []), ...(c.diffMoves ? NOT_JUDGED : [])].filter((n) => r.out.includes(n))
    const moved = r.out.includes('public API changed')
    const diffWrong = c.diffMoves ? !moved : moved
    return {
      ok: r.code === 1 && !missing.length && !forbidden.length && !diffWrong,
      r,
      note: missing.length
        ? `MISSING ${missing.join(' ; ')}`
        : forbidden.length
          ? `FORBIDDEN ${forbidden.join(' ; ')}`
          : diffWrong
            ? c.diffMoves
              ? 'the golden diff did not move, so the id was taken out of a package nobody judged'
              : 'the golden diff went red too, so the case does not isolate the judgement'
            : '',
    }
  }
  switch (c.run) {
    case 'newReference': {
      const dir = fresh(c.name, [])
      await gate(dir, ['--update'])
      xeWrite(dir, ['newReference'])
      const r = await gate(dir)
      const red = r.code === 1 && r.out.includes('cross-entry ledger') && r.out.includes('does not match the 4 row(s)')
      const u = await gate(dir, ['--update'])
      const g = await gate(dir)
      const has = ledgerOf(dir).includes(row('./sdk', 'TenantModelContract', 'build/src/types/contracts.d.ts', ['./types']))
      return { ok: red && u.code === 0 && g.code === 0 && has, r, note: `red before --update: ${red}; row after: ${has}; green after: ${g.code === 0}` }
    }
    case 'ledgerDrift': {
      const dir = fresh(c.name, [])
      await gate(dir, ['--update'])
      const lp = join(dir, 'etc', 'sol.cross-entry.md')
      writeFileSync(lp, readFileSync(lp, 'utf8').split('\n').filter((l) => !l.includes('TenantModelContract')).join('\n'))
      const r = await gate(dir)
      return { ok: r.code === 1 && r.out.includes('cross-entry ledger'), r }
    }
    case 'plainGolden': {
      const dir = fresh(c.name, [])
      await gate(dir, ['--update'])
      await bypass(dir, (o) => o)
      const r = await gate(dir)
      return { ok: r.code === 1 && r.out.includes('golden carries an api-extractor diagnostic') && r.out.includes('ae-forgotten-export'), r }
    }
    case 'configDisarms': {
      const dir = fresh(c.name, [], { messages: { extractorMessageReporting: { 'ae-forgotten-export': { logLevel: 'none', addToApiReportFile: false } } } })
      const r = await gate(dir, ['--update'])
      return { ok: r.code === 1 && r.out.includes('never reaches a golden') && etcFiles(dir).length === 0, r }
    }
    case 'otherIds': {
      // The id must still reach the REPORT, where ABI-02 reads it: an override that replaced the merged
      // messages object instead of spreading it would leave the id a console warning and pass a
      // weaker needle.
      const dir = fresh(c.name, ['betaLeak'])
      const r = await gate(dir, ['--update'])
      const inReport = r.out.split('\n').some((l) => l.includes('golden carries an api-extractor diagnostic') && l.includes('ae-incompatible-release-tags'))
      return { ok: r.code === 1 && inReport && etcFiles(dir).length === 0, r }
    }
    case 'updateRefuses': {
      const dir = fresh(c.name, c.controls)
      const r = await gate(dir, ['--update'])
      const written = etcFiles(dir)
      const forbidden = (c.forbid || []).filter((n) => r.out.includes(n))
      return { ok: r.code === 1 && r.out.includes(c.needle) && written.length === 0 && !forbidden.length, r, note: `files written: ${written.length}${forbidden.length ? `; FORBIDDEN ${forbidden.join(' ; ')}` : ''}` }
    }
    case 'layoutDisagrees': {
      const dir = fresh(c.name, ['extraDir'])
      const doc = join(dir, 'design', '24-layout.md')
      writeFileSync(doc, readFileSync(doc, 'utf8').replace(/^\| `src\/contracts\/` \| `\/plugin` \|.*$/m, '| `src/contracts/` | none | x | 0 |'))
      const r = await gate(dir, ['--update'])
      return { ok: r.code === 1 && r.out.includes('and the layout table it names gives it src/plugin') && etcFiles(dir).length === 0, r }
    }
    case 'entryWithoutConfig': {
      const dir = fresh(c.name, [])
      rmSync(join(dir, xeConfigName('./sdk')))
      const r = await gate(dir, ['--update'])
      return { ok: r.code === 1 && r.out.includes('needs every entry of the exports map analysed, and ./sdk has no buildable config') && etcFiles(dir).length === 0, r }
    }
    case 'ownerMapEdit': {
      const dir = fresh(c.name, [])
      const p = join(dir, OWNER_MAP)
      const m = JSON.parse(readFileSync(p, 'utf8'))
      OWNER_MAP_EDITS[c.edit](m)
      writeFileSync(p, JSON.stringify(m, null, 2))
      const r = await gate(dir, ['--update'])
      return { ok: r.code === 1 && r.out.includes(c.needle) && etcFiles(dir).length === 0, r }
    }
    case 'layoutUnreadable': {
      const dir = fresh(c.name, [])
      const doc = join(dir, 'design', '24-layout.md')
      writeFileSync(doc, readFileSync(doc, 'utf8').replace('| `src/types/` |', '| src/types/ |'))
      const r = await gate(dir, ['--update'])
      return { ok: r.code === 1 && r.out.includes("a row's Directory cell is not one backticked path: src/types/") && etcFiles(dir).length === 0, r }
    }
    case 'stampEdit': {
      const stamp = JSON.parse(readFileSync(env.SOL_ABI08_STAMP, 'utf8'))
      if (c.edit === 'cases') stamp.cases -= 1
      if (c.edit === 'version') stamp.version = '7.58.9'
      if (c.edit === 'modules') stamp.modules = stamp.modules.slice(1)
      const at = join(root, `${c.name}.stamp.json`)
      writeFileSync(at, JSON.stringify(stamp))
      const dir = fresh(c.name, [])
      const r = await gate(dir, ['--update'], { SOL_ABI08_STAMP: at })
      return { ok: r.code === 1 && r.out.includes(c.needle) && etcFiles(dir).length === 0, r }
    }
    case 'rootPinsARange': {
      const { gate: scratchGate } = closureTree(root, `${c.name}-tree`, extractor, `^${extractorVersion(extractor)}`)
      const dir = fresh(c.name, [])
      const r = await spawnSelf(['--package', dir, '--update'], root, { ...env, SOL_ABI08_STAMP: '' }, scratchGate)
      return { ok: r.code === 1 && r.out.includes('a range; ABI-08 reads a doc model only at one exact version') && etcFiles(dir).length === 0, r }
    }
    case 'secondPackageKeepsId': {
      const judged = fresh(`${c.name}-judged`, [])
      const plain = join(root, 'xe', `${c.name}-plain`)
      rmSync(plain, { recursive: true, force: true })
      xeWrite(plain, ['hidden', 'noOwnerMap'], { name: '@fx/plain' })
      const r = await gate(judged, ['--package', plain, '--update'])
      const ok = r.code === 1 && r.out.includes('@fx/plain') && r.out.includes('golden carries an api-extractor diagnostic') && r.out.includes('ae-forgotten-export') && etcFiles(plain).length === 0 && etcFiles(judged).length === 0
      return { ok, r }
    }
    case 'secondPackageNull': {
      const judged = fresh(`${c.name}-judged`, [])
      const plain = plainOneEntry(`${c.name}-plain`)
      const u = await gate(judged, ['--package', plain, '--update'])
      const r = await gate(judged, ['--package', plain])
      return { ok: u.code === 0 && r.code === 0 && etcFiles(plain).length === 1, r: u.code ? u : r, note: `plain goldens: ${etcFiles(plain).length}` }
    }
    case 'tamper': {
      const fake = fakeExtractor(root, c.name, extractor, {
        version: c.version || extractorVersion(extractor),
        tamper: TAMPERS[c.tamper],
        messages: c.messages ? MESSAGE_TAMPERS[c.messages] : null,
        prepared: c.prepared ? PREPARED_TAMPERS[c.prepared] : null,
      })
      const dir = fresh(c.name, c.controls || [])
      const r = await gate(dir, ['--update'], { SOL_API_EXTRACTOR: fake })
      return { ok: r.code === 1 && r.out.includes(c.needle) && etcFiles(dir).length === 0, r }
    }
    case 'stampMissing': {
      // The refusal, and the sentence that tells an operator what it cost: a package with an owner map
      // was skipped whole, its goldens included, which the refusal alone does not say.
      const dir = fresh(c.name, [])
      const r = await gate(dir, ['--update'], { SOL_ABI08_STAMP: join(root, 'no-such-stamp.json') })
      const said = r.out.includes('ABI-08: no stamp at') && r.out.includes('@fx/sol: commits an owner map and is not judged, for the reason above, so its goldens were not verified either')
      return { ok: r.code === 1 && said && etcFiles(dir).length === 0, r }
    }
    case 'closureMoved': {
      // A copy of the gate's closure with its own root, pin and a stamp that matched it; then one
      // module of the closure changes and the stamp does not.
      const { tree, gate: scratchGate } = closureTree(root, `${c.name}-tree`, extractor, extractorVersion(extractor))
      const judgement = join(tree, 'scripts', 'abi-judgement.mjs')
      writeFileSync(judgement, readFileSync(judgement, 'utf8') + '\n// a changed module of the closure\n')
      const dir = fresh(c.name, [])
      const r = await spawnSelf(['--package', dir, '--update'], root, { ...env, SOL_ABI08_STAMP: '' }, scratchGate)
      return { ok: r.code === 1 && r.out.includes("the gate's module closure changed since its self-test last ran green (scripts/abi-judgement.mjs)") && etcFiles(dir).length === 0, r }
    }
    case 'augmentationDrift': {
      // A member renamed, made optional or deleted moves no golden, so only the augmentations file sees
      // it, and the case asserts exactly that: red with the goldens unmoved, then a diff --update writes.
      const dir = fresh(c.name, ['augmented'])
      const u0 = await gate(dir, ['--update'])
      const ap = join(dir, 'etc', 'sol.augmentations.md')
      const before = existsSync(ap) ? readFileSync(ap, 'utf8') : ''
      const file = join(dir, 'build', 'src', 'http_augmentations.d.ts')
      const planted = AUG_DRIFTS[c.plant].plant(readFileSync(file, 'utf8'))
      writeFileSync(file, planted)
      const r = await gate(dir)
      const red = r.code === 1 && r.out.includes('the augmentations file') && r.out.includes('does not match') && !r.out.includes('public API changed')
      const u = await gate(dir, ['--update'])
      const g = await gate(dir)
      const after = existsSync(ap) ? readFileSync(ap, 'utf8') : ''
      const moved = before !== '' && after !== before && AUG_DRIFTS[c.plant].after(after)
      return { ok: u0.code === 0 && red && u.code === 0 && g.code === 0 && moved, r, note: `red with goldens unmoved: ${red}; the file says the change: ${moved}` }
    }
    case 'cwdIndependent': {
      // The same package from two working directories, one of which holds the types package: one verdict.
      const dir = fresh(c.name, c.controls)
      const fromRoot = await gate(dir, ['--update'])
      const fromPackage = await spawnSelf(['--package', dir, '--update'], dir, env)
      const same = violations(fromRoot).join('\n') === violations(fromPackage).join('\n')
      const ok = fromRoot.code === 1 && fromPackage.code === 1 && same && fromPackage.out.includes(c.needle) && etcFiles(dir).length === 0
      return { ok, r: fromPackage, note: `one verdict from both directories: ${same}` }
    }
    case 'staleGolden': {
      const dir = fresh(c.name, [])
      const u0 = await gate(dir, ['--update'])
      const stray = join(dir, 'etc', 'sol.ghost.api.md')
      writeFileSync(stray, readFileSync(join(dir, 'etc', 'sol.api.md'), 'utf8'))
      const r = await gate(dir)
      const red = r.code === 1 && r.out.includes('etc/sol.ghost.api.md is a golden no config of this package writes')
      const u = await gate(dir, ['--update'])
      const gone = !existsSync(stray)
      const g = await gate(dir)
      return { ok: u0.code === 0 && red && u.code === 0 && gone && g.code === 0, r, note: `red: ${red}; removed by --update: ${gone}; green after: ${g.code === 0}` }
    }
    case 'staleLedger': {
      const dir = plainOneEntry(c.name)
      const u0 = await gate(dir, ['--update'])
      const stray = join(dir, 'etc', 'plain.cross-entry.md')
      writeFileSync(stray, renderLedger('@fx/plain', [{ entry: './types', name: 'Gone', file: 'build/src/gone.d.ts', homes: ['.'], where: 'signature' }]))
      const r = await gate(dir)
      const red = r.code === 1 && r.out.includes('etc/plain.cross-entry.md is a generated file no judgement of this package writes')
      const u = await gate(dir, ['--update'])
      const gone = !existsSync(stray)
      const g = await gate(dir)
      return { ok: u0.code === 0 && red && u.code === 0 && gone && g.code === 0, r, note: `red: ${red}; removed by --update: ${gone}; green after: ${g.code === 0}` }
    }
    case 'ledgerEmptied': {
      // Rows dropping to none removes the ledger, so "no rows" is one state in a tree and not two.
      const dir = fresh(c.name, [])
      const u0 = await gate(dir, ['--update'])
      const lp = join(dir, 'etc', 'sol.cross-entry.md')
      const had = existsSync(lp)
      xeWrite(dir, ['noCrossReferences'])
      const r = await gate(dir)
      const red = r.code === 1 && r.out.includes('holds rows this run does not compute')
      const u = await gate(dir, ['--update'])
      const gone = !existsSync(lp)
      const g = await gate(dir)
      return { ok: u0.code === 0 && had && red && u.code === 0 && gone && g.code === 0, r, note: `red: ${red}; removed by --update: ${gone}; green after: ${g.code === 0}` }
    }
    case 'reportName': {
      const dir = fresh(c.name, [])
      const cp = join(dir, xeConfigName('./isolation'))
      const cfg = JSON.parse(readFileSync(cp, 'utf8'))
      REPORT_NAMES[c.variant](cfg.apiReport)
      writeFileSync(cp, JSON.stringify(cfg, null, 2))
      const u = await gate(dir, ['--update'])
      const all = existsSync(join(dir, 'etc')) ? readdirSync(join(dir, 'etc')) : []
      if (c.refused) return { ok: u.code === 1 && u.out.includes(c.needle) && all.length === 0, r: u, note: `etc: ${all.join(', ')}` }
      const g = await gate(dir)
      // Every file the run wrote is one api-extractor compares: none without the report suffix.
      const ok = u.code === 0 && g.code === 0 && all.includes(c.golden) && all.every((f) => f.endsWith('.md'))
      return { ok, r: u.code !== 0 ? u : g, note: `etc: ${all.join(', ')}` }
    }
    case 'relativePackage': {
      const dir = fresh(c.name, [])
      const u = await spawnSelf(['--package', basename(dir), '--update'], dirname(dir), env)
      const g = await spawnSelf(['--package', basename(dir)], dirname(dir), env)
      return { ok: u.code === 0 && g.code === 0 && etcFiles(dir).length > 0, r: u.code !== 0 ? u : g }
    }
    case 'packageEquals': {
      // `--package=<dir>` names one package; before, it named nothing and --update wrote into every one.
      const base = join(root, 'xe', c.name)
      rmSync(base, { recursive: true, force: true })
      const a = join(base, 'packages', 'a')
      const b = join(base, 'packages', 'b')
      xeWrite(a, [])
      xeWrite(b, [])
      const u = await spawnSelf(['--package=packages/a', '--update'], base, env)
      return { ok: u.code === 0 && u.out.includes('paquetes: 1') && etcFiles(a).length > 0 && etcFiles(b).length === 0, r: u, note: `a: ${etcFiles(a).length} files, b: ${etcFiles(b).length}` }
    }
  }
  return { ok: false, r: null, note: `no procedure ${c.run}` }
}

/** Run promise-returning tasks with at most `n` in flight, keeping the results in order. */
async function pool(tasks, n) {
  const results = new Array(tasks.length)
  let next = 0
  const worker = async () => {
    while (next < tasks.length) {
      const i = next++
      results[i] = await tasks[i]()
    }
  }
  await Promise.all(Array.from({ length: Math.max(1, n) }, worker))
  return results
}

async function selfTest() {
  const t0 = Date.now()
  const root = mkdtempSync(join(tmpdir(), 'sol-abi-selftest-'))
  const extractor = findExtractor(process.cwd())
  const onlyAt = process.argv.indexOf('--only')
  const onlySet = onlyAt > 0 ? new Set(String(process.argv[onlyAt + 1] || '').split(',').filter(Boolean)) : null
  const only = onlySet ? { has: (n) => onlySet.has(n) } : null
  const jobsAt = process.argv.indexOf('--jobs')
  const jobs = jobsAt > 0 ? Number(process.argv[jobsAt + 1]) : Math.min(4, Math.max(1, cpus().length - 1))
  const pin = pinnedVersion()

  // Children read a provisional stamp computed exactly as a committed one would be, so the stamp check
  // they run is the real check over the real closure, and only the file's location differs.
  const env = { SOL_API_EXTRACTOR: extractor || '' }
  if (extractor) {
    const provisional = join(root, 'provisional.stamp.json')
    writeFileSync(provisional, JSON.stringify({ version: extractorVersion(extractor), cases: PLANNED_CASES, ...gateClosure() }))
    env.SOL_ABI08_STAMP = provisional
  }

  let failed = 0
  let ran = 0
  const print = (ok, name, tail) => console.log(`  ${ok ? 'ok  ' : 'FAIL'}  ${name.padEnd(56)} ${tail}`)

  for (const [name, mutate, expectedCode, needle] of BASE_CASES) {
    if (only && !only.has(name)) continue
    ran++
    const dir = fixture(root, name, mutate)
    const r = await spawnSelf(['--package', dir], root, { SOL_API_EXTRACTOR: '' })
    const ok = r.code === expectedCode && r.out.includes(needle)
    if (!ok) failed++
    const first = (r.out.split('\n').find((l) => l.startsWith('VIOLACION')) || '').trim()
    print(ok, name, `exit=${r.code} (want ${expectedCode})  ${first.slice(0, 80)}`)
  }
  for (const [name, args, expectedCode, needle] of RUN_CASES) {
    if (only && !only.has(name)) continue
    ran++
    const r = await spawnSelf(args(root), root, { SOL_API_EXTRACTOR: '' })
    const ok = r.code === expectedCode && r.out.includes(needle)
    if (!ok) failed++
    print(ok, name, `exit=${r.code} (want ${expectedCode})`)
  }

  let skipped = 0
  if (!extractor) {
    skipped = 2 + XE_CASES.length
    console.log(`  skip  ${'the diff half and every ABI-08 and ABI-09 case'.padEnd(56)} api-extractor is not installed; ${skipped} cases not run`)
  } else if (pin.error || extractorVersion(extractor) !== pin.version) {
    skipped = 2 + XE_CASES.length
    failed++
    console.log(`  FAIL  ${'the pin'.padEnd(56)} ${pin.error || `the installed api-extractor is ${extractorVersion(extractor)} and the root pins ${pin.version}`}`)
  } else {
    if (!only || only.has('stale-golden-goes-red') || only.has('gate-does-not-rewrite-the-golden')) {
      ran += 2
      const dir = fixture(root, 'diff-half', (s) => {
        s.goldens['thing.api.md'] = '## API Report File for "@scope/thing"\n\nstale\n'
        s.pkg.exports = { '.': './build/src/index.js' }
      })
      const before = readFileSync(join(dir, 'etc', 'thing.api.md'), 'utf8')
      const r = await spawnSelf(['--package', dir], root, env)
      const after = readFileSync(join(dir, 'etc', 'thing.api.md'), 'utf8')
      const red = r.code === 1 && r.out.includes('public API changed')
      const untouched = before === after
      if (!red) failed++
      if (!untouched) failed++
      print(red, 'stale-golden-goes-red', `exit=${r.code} (want 1)`)
      print(untouched, 'gate-does-not-rewrite-the-golden', untouched ? 'golden untouched' : 'GOLDEN WAS REWRITTEN')
    }
    // Each case prints the moment it ends, so a reader, or a mutation run watching for the first FAIL,
    // does not wait for the whole pool.
    const chosen = XE_CASES.filter((c) => !only || only.has(c.name))
    await pool(
      chosen.map((c) => async () => {
        let res
        try {
          res = await xeRun(c, root, extractor, env)
        } catch (e) {
          res = { ok: false, r: null, note: `THREW ${String(e.stack || e.message).slice(0, 400)}` }
        }
        ran++
        if (!res.ok) failed++
        print(res.ok, c.name, `exit=${res.r ? res.r.code : '-'} ${res.note || ''}`)
        if (!res.ok || process.argv.includes('--verbose')) for (const l of (res.r?.out || '').split('\n').filter((x) => x.startsWith('VIOLACION'))) console.log(`          ${l.slice(0, 260)}`)
      }),
      jobs
    )
  }

  rmSync(root, { recursive: true, force: true })
  console.log(`\ncasos: ${ran} ejecutados, ${skipped} omitidos   fallos: ${failed}   planificados: ${PLANNED_CASES}   segundos: ${((Date.now() - t0) / 1000).toFixed(1)}`)
  // A full green run writes the stamp; a partial or red run writes nothing.
  if (!only && !failed && !skipped && extractor) {
    if (ran === PLANNED_CASES) {
      writeFileSync(join(dirname(SELF), STAMP_NAME), JSON.stringify({ version: extractorVersion(extractor), cases: ran, ...gateClosure() }, null, 2) + '\n')
      console.log(`stamp written: ${join(dirname(SELF), STAMP_NAME)}`)
    } else console.log(`stamp NOT written: ran ${ran} of ${PLANNED_CASES} planned`)
  }
  process.exit(failed ? 1 : 0)
}

// ---------------------------------------------------------------------------------------------
// The run.
// ---------------------------------------------------------------------------------------------

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it the global is `undefined`,
// every guard below reads false and this script exits 0 having examined nothing, which is how
// all 33 of them were silent no-ops while `engines.node` still said `>=24.0.0`. Measured with a
// 24.1.0 binary on 2026-10-31. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(`this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`)
  process.exit(2)
}
if (import.meta.main) {
  if (process.argv.includes('--self-test')) await selfTest()
  const update = process.argv.includes('--update')

  const violations = []
  let dirs = []
  const all = []
  const pkgs = new Map()
  let goldensRead = 0
  let verified = 0
  let judgedPackages = 0
  let ledgerRows = 0
  let augmentationRows = 0
  let linksAdmitted = 0
  let idsDerived = false
  let written = 0
  let removed = 0

  // Everything prints from here, so a throw anywhere above still reports what was found.
  const report = () => {
    console.log(
      `paquetes: ${dirs.length}   configs: ${all.length}   goldens leidos: ${goldensRead}   verificados: ${verified}   ` +
        `juzgados: ${judgedPackages}   filas cross-entry: ${ledgerRows}   filas de aumentacion: ${augmentationRows}   links admitidos: ${linksAdmitted}   ` +
        `ids de diagnostico: ${idsDerived ? 'derivados' : 'del snapshot 7.59.1'}${update ? `   MODO --update, escritos: ${written}   eliminados: ${removed}` : ''}`
    )
    for (const v of violations) console.log(`VIOLACION  ${v}`)
  }

  try {
    const asked = subjects(process.argv.slice(2), process.cwd(), ['--update'])
    dirs = asked.dirs
    if (asked.error) {
      violations.push(asked.error)
    } else if (dirs.length === 0) {
      violations.push('no package was found to judge. Name one with --package <dir>, or run from a root with packages/. A run with no subject is not a pass.')
    } else {
      for (const dir of dirs) {
        const r = configsOf(dir)
        if (r.error) {
          violations.push(r.error)
          continue
        }
        pkgs.set(dir, r)
        all.push(...r.configs)
      }
      if (all.length === 0 && violations.length === 0) violations.push('no api-extractor config was found in any package, so no surface is watched.')
    }

    const found = findExtractor()
    const rep = reportedIds(found)
    idsDerived = rep.derived

    // ABI-02 and the config rules first: they need nothing installed, and neither does asking whether a
    // surface was built. In --update mode the committed goldens are not the subject; the reports that
    // would replace them are, and they are scanned before anything is copied. The messages a config
    // carries are read raw only when no api-extractor is installed; otherwise they are read below as
    // api-extractor loads them, `extends` included, and reading both would say each finding twice.
    for (const c of all) {
      if (!found) violations.push(...disarmed(c.messages, rep.ids, c.label, 'its effective messages block'))
      if (!c.enabled) violations.push(`${c.label}: apiReport.enabled is not true, so this config writes no report and the surface reads verified while nothing watches it`)
      if (!c.entry) violations.push(`${c.label}: declares no mainEntryPointFilePath`)
      else if (!existsSync(c.entry)) violations.push(`${c.label}: entry not built (${c.entry} missing), so its golden cannot be verified. Run a build.`)
      if (update) continue
      if (!existsSync(c.goldenPath)) {
        violations.push(`${c.label}: names golden ${c.goldenPath}, which does not exist`)
        continue
      }
      goldensRead++
      const text = readFileSync(c.goldenPath, 'utf8')
      violations.push(...warningsIn(text, c.label))
      const info = pkgs.get(c.dir)
      if (info) violations.push(...importLineViolations(text, c.label, info.pkg, entryTied(info.pkg).get(c.name)?.key, { structural: true }))
    }

    if (all.length > 0) {
      if (!found) {
        violations.push('@microsoft/api-extractor is not installed, so the golden diff did not run. Install dependencies, or set SOL_API_EXTRACTOR.')
      } else {
        const pin = pinnedVersion()
        const installed = extractorVersion(found)
        const anyJudged = [...pkgs.keys()].some((d) => existsSync(join(d, OWNER_MAP)))
        const refusals = []
        if (pin.error) refusals.push(`ABI-08: ${pin.error}`)
        else if (installed !== pin.version) refusals.push(`ABI-08: the installed api-extractor is ${installed}, and the root package.json pins ${pin.version}. Install the pinned version`)
        if (anyJudged && !refusals.length) refusals.push(...stampViolations(pin.version))
        let ctx
        try {
          ctx = await makeContext(found, pin.version ?? null)
        } catch (e) {
          violations.push(`the api-extractor at ${found} could not be loaded with the TypeScript it analyses with (${firstLine(e)})`)
          throw e
        }
        for (const c of all) violations.push(...configAsLoaded(ctx.ae.ExtractorConfig, c, rep.ids, existsSync(join(c.dir, OWNER_MAP))))
        if (anyJudged && !refusals.length) refusals.push(...(await canary(ctx)))
        violations.push(...refusals)
        const writes = []
        const removes = []
        for (const [dir, info] of pkgs) {
          if (existsSync(join(dir, OWNER_MAP)) && refusals.length) {
            violations.push(`${info.pkg.name}: commits an owner map and is not judged, for the reason${refusals.length > 1 ? 's' : ''} above, so its goldens were not verified either`)
            continue
          }
          const r = await judgePackage(ctx, dir, info, update ? 'update' : 'verify')
          violations.push(...r.violations)
          verified += r.verified
          goldensRead += r.goldensRead
          ledgerRows += r.ledgerRows
          augmentationRows += r.augmentationRows
          linksAdmitted += r.linksAdmitted
          if (r.judged) judgedPackages++
          writes.push(...r.writes)
          removes.push(...r.removes)
        }
        if (update) {
          if (violations.length === 0) {
            // Removals first, each once: a file a removal and a write both name, which a case-insensitive
            // filesystem allows, ends written; a file two packages or two spellings both name is removed once.
            for (const p of new Set(removes)) {
              rmSync(p)
              removed++
            }
            for (const w of writes) {
              mkdirSync(dirname(w.to), { recursive: true })
              writeFileSync(w.to, w.text)
              written++
            }
          } else {
            violations.push(`--update wrote nothing: ${writes.length} file(s) were ready to write and ${removes.length} to remove, and the run is not clean, so etc/ is as it was`)
          }
        }
      }
    }
  } finally {
    report()
  }

  if (violations.length) process.exit(1)
}
