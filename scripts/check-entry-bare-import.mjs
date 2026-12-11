#!/usr/bin/env node
/**
 * EGR-06: every published entry point imports in a bare Node process, or this is red.
 *
 * ## WHAT IT REPLACES, which is a judgement nobody was making
 *
 * "Can a unit runner import this" is a question the demand ledger asks four separate times, in rows
 * 4, 30 and 31 and again as an open question about `/exceptions`, and no mechanism has ever answered
 * it. The answer is not a property of a symbol, it is a property of the module graph behind the
 * entry that publishes it, and it changes the day somebody adds an import at a barrel's top level.
 * One gate answers it for every entry at once, including the ones nobody has thought of, because
 * the subject is the `exports` map itself and not a list of names.
 *
 * ## THE SUBJECT IS THE CHOKE `03-abi.md` ALREADY ESTABLISHED
 *
 * ABI-01 made the `exports` map the api gate's subject, so this gate reads the same map and cannot
 * drift from it the way a hand-written file list drifted in `eslint.config.js`. A new entry arrives
 * already covered.
 *
 * ## THREE OUTCOMES, AND THE THIRD IS WHY THIS IS NOT "FAILS ON A THROW"
 *
 * A clean exit is green. A throw is red, naming the entry and the error. And NO EXIT within the
 * deadline is red, naming the entry and the deadline, because a module that never lets the process
 * end neither throws nor finishes, and a gate specified as "fails on a throw" would HANG there and
 * somebody would triage it as CI flake.
 *
 * **AND EGR-06 PREDICTS THE WRONG SHAPE FOR THE THIRD OUTCOME, measured on Node 24.15.0 while
 * writing this gate's own suite.** The invariant and its second mutant both describe "a top level
 * that awaits a promise nothing settles" as the case the deadline exists for. It is not: Node
 * DETECTS that state, prints `Warning: Detected unsettled top-level await at <file>:<line>` and
 * exits **13**, so it is red on the exit code and names its own cause, which is a better diagnosis
 * than a deadline could give. The deadline is reachable for a different shape, and the difference is
 * an OPEN HANDLE: a module that starts a timer or a listener and then awaits something nothing
 * settles keeps the event loop alive, so the detector never fires and the process runs for ever.
 * Both shapes are red, which is why the invariant's verdict survives its prediction being wrong,
 * and the fixture in this gate's suite is the shape that actually hangs.
 *
 * Neither predicted shape is what the two red entries did either:
 * `@adonisjs/core/services/router` dereferences an application nothing booted and throws a
 * `TypeError` at once, which is the first outcome.
 *
 * The deadline is a `DEFAULT_*` and `MAX_*` pair per `00-foundation.md`'s discipline rule 3,
 * because a deadline that is a literal in a branch is the defect this bundle is about at its
 * smallest.
 *
 * ## ZERO EXCEPTIONS, BY THE USER'S DECISION OF 2026-12-04
 *
 * `15-egress.md`'s EGR-06 names `/commands` as its one exception and its honesty bound says of that
 * row: "a list of one is still a list and the next entry added to it will be added by somebody in a
 * hurry". **Measured on 2026-12-04 and the row is not needed**: `/commands` imports cleanly, because
 * `commands/main.ts` resolves command modules through `commands.json` with `await import()` at call
 * time, which is the lazy shape this gate is blind to on purpose. So there is no exception list
 * here, no allowlist and no ledger, and adding one is a decision somebody has to defend in a diff.
 *
 * ## WHAT HAS NO BEARING ON THIS GATE, said plainly rather than left to be discovered
 *
 * A lazy `await import('@adonisjs/redis/services/main')` inside a function body does not run at
 * import time and is invisible here, which is the CORRECT answer: a lazily loaded dependency is
 * exactly the shape that makes an entry bare-safe. That is also the null mutant of the campaign.
 *
 * ## WHAT IT JUDGES IS THE BUILD, which is a refusal rather than a silent pass
 *
 * The `exports` map points at `build/`, so this gate judges what the last `npm run build:all`
 * emitted. With no build present every entry would fail to resolve and the run would be a wall of
 * red that says nothing about the source, so a missing build is exit 2 with the command to run.
 *
 * Run:   node scripts/check-entry-bare-import.mjs
 * Suite: node scripts/check-entry-bare-import.mjs --self-test
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'

const ROOT = resolve(import.meta.dirname, '..')

/** The package whose `exports` map is the subject. */
export const SUBJECT_PACKAGE = 'packages/sol'

/**
 * How long a bare import may take before the gate calls it hung.
 *
 * Generous on purpose: this is not a performance budget, it is the line between "threw" and "never
 * returned". A cold Node start plus a barrel that reaches a hundred modules is a few hundred
 * milliseconds on this tree, and the state it exists to catch never completes at all, so the cost
 * of being generous is paid once per red and the cost of being tight is a flake that reads like a
 * hang.
 */
export const DEFAULT_BARE_IMPORT_DEADLINE_MS = 20_000

/** The ceiling on the deadline, so a host or a caller cannot raise it until a hang reads as slow. */
export const MAX_BARE_IMPORT_DEADLINE_MS = 60_000

/** The specifier each `exports` key is imported as, which is what a consumer would write. */
export function specifierFor(packageName, key) {
  return key === '.' ? packageName : `${packageName}/${key.replace(/^\.\//, '')}`
}

/**
 * The target a key resolves to, out of the two shapes this repository's manifests use: a bare
 * string, or the conditional record whose `import` is the runtime half.
 */
export function targetOf(value) {
  if (typeof value === 'string') return value
  if (value && typeof value === 'object' && typeof value.import === 'string') return value.import
  return undefined
}

/**
 * The entries to judge, read off the package's own `exports` map.
 *
 * AN ENTRY WHOSE TARGET IS JSON IS IMPORTED WITH THE ATTRIBUTE, which is a widening of 2026-12-10
 * rather than an exemption, and the distinction is the point. The release pass published
 * `"./package.json": "./package.json"` in all five manifests, because
 * `require.resolve('<dep>/package.json')` throws ERR_PACKAGE_PATH_NOT_EXPORTED without it and
 * sol's own `src/sdk/configure_kit.ts` documents what that costs. A bare `await import()` of a JSON
 * module throws ERR_IMPORT_ATTRIBUTE_MISSING, so this gate went red on a correct entry. Skipping
 * such a key would have been the cheap repair and the wrong one: the question this gate asks, can a
 * consumer reach this entry in a bare process, is a REAL question about a JSON entry too, and the
 * honest answer is to ask it the way a consumer has to, with `with { type: 'json' }`.
 */
export function entriesOf(manifest) {
  const map = manifest?.exports
  if (map === null || typeof map !== 'object') return []
  return Object.keys(map).map((key) => {
    const target = targetOf(map[key])
    return {
      key,
      specifier: specifierFor(manifest.name, key),
      json: typeof target === 'string' && target.endsWith('.json'),
    }
  })
}

/**
 * Import one specifier in a fresh Node process with no application and no container.
 *
 * `--input-type=module` with a bare `await import(...)` rather than a written file, so nothing on
 * disk has to be created and the child's module resolution is the repository's own.
 */
export function probeImport(
  specifier,
  { cwd = ROOT, deadlineMs = DEFAULT_BARE_IMPORT_DEADLINE_MS, json = false } = {}
) {
  // The attribute is what a consumer has to write for a JSON entry, so the probe writes it too.
  // Without it node throws ERR_IMPORT_ATTRIBUTE_MISSING and the gate would be measuring its own
  // omission rather than the entry.
  const expression = json
    ? `await import(${JSON.stringify(specifier)}, { with: { type: 'json' } })`
    : `await import(${JSON.stringify(specifier)})`
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', expression], {
    cwd,
    encoding: 'utf8',
    timeout: deadlineMs,
    windowsHide: true,
  })
  // THE DEADLINE IS READ FROM THE KILL AND NOT FROM THE CLOCK. `spawnSync` with `timeout` kills the
  // child and reports the signal, so a module that never returns is distinguishable from one that
  // exited non-zero, which is the whole reason this gate has three outcomes instead of two.
  const killed = result.error?.code === 'ETIMEDOUT' || result.signal !== null
  if (killed) {
    return { outcome: 'deadline', detail: `no exit within ${deadlineMs}ms` }
  }
  if (result.status === 0) return { outcome: 'green', detail: 'imported' }
  // EXIT 13 IS NODE NAMING ITS OWN CAUSE, which is worth carrying rather than reducing to "exit
  // 13". It is `ERR_UNSETTLED_TOP_LEVEL_AWAIT`: the module's top level awaited something nothing
  // settled, the loop emptied, and the detector fired. EGR-06 predicts that shape reaching the
  // DEADLINE, and it does not, so the message says what happened instead of what was expected.
  if (result.status === 13) {
    return {
      outcome: 'threw',
      detail:
        'exit 13, an unsettled top-level await: the module awaited something nothing settled and ' +
        'node detected it rather than hanging',
    }
  }
  const text = `${result.stderr ?? ''}`.split('\n')
  const line =
    text.find((l) => /Error|error:/.test(l))?.trim() ?? text.find((l) => l.trim() !== '')?.trim() ?? ''
  return { outcome: 'threw', detail: line.slice(0, 160) || `exit ${result.status}` }
}

/** The judgement over a list of probe results, kept pure so the self-test can hand it fixtures. */
export function judge(results, { entryCount } = {}) {
  const violations = []
  for (const { key, specifier, outcome, detail } of results) {
    if (outcome === 'green') continue
    if (outcome === 'deadline') {
      violations.push(
        `${key} (${specifier}) did not exit: ${detail}. A top level that awaits a promise nothing ` +
          `settles neither throws nor lets the process end, which is the outcome this gate has a ` +
          `deadline for.`
      )
      continue
    }
    violations.push(`${key} (${specifier}) threw on import in a bare process: ${detail}`)
  }
  // ANTI-INERT. An `exports` map this gate could not read, or one it read as empty, leaves every
  // rule above judging nothing and exiting 0 with a cheerful line, which is the
  // `check-no-audit-forks.mjs` failure of wave 8 over 664 files.
  if (results.length === 0) {
    violations.push(
      'the entry list is empty, so this gate judged nothing. The `exports` map moved, or the ' +
        'manifest could not be read.'
    )
  }
  if (entryCount !== undefined && results.length !== entryCount) {
    violations.push(
      `${results.length} entry(ies) were probed and the manifest declares ${entryCount}, so the ` +
        `gate is not judging the whole map.`
    )
  }
  return violations
}

function manifestAt(relative) {
  const path = join(ROOT, relative, 'package.json')
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${name}`)
    }
  }

  // The pure half: the three outcomes and both anti-inert rules.
  const row = (key, outcome, detail = '') => ({ key, specifier: `pkg/${key}`, outcome, detail })
  say('all green is clean', judge([row('.', 'green'), row('sdk', 'green')]).length === 0)
  say(
    'a throw is a violation naming the entry',
    judge([row('health', 'threw', 'TypeError: booted')]).some((v) => v.includes('health'))
  )
  say(
    'a deadline is a violation naming the deadline rather than a hang',
    judge([row('commands', 'deadline', 'no exit within 20000ms')]).some((v) =>
      v.includes('did not exit')
    )
  )
  say('an empty list is a violation', judge([]).some((v) => v.includes('judged nothing')))
  say(
    'probing fewer entries than the manifest declares is a violation',
    judge([row('.', 'green')], { entryCount: 19 }).some((v) => v.includes('whole map'))
  )
  say(
    'probing exactly the declared count is clean',
    judge([row('.', 'green')], { entryCount: 1 }).length === 0
  )

  // The derivation: the specifier a consumer would write, for both key shapes.
  say("the root key becomes the bare package name", specifierFor('@scope/pkg', '.') === '@scope/pkg')
  say(
    'a subpath key drops its leading dot-slash',
    specifierFor('@scope/pkg', './sdk') === '@scope/pkg/sdk'
  )
  say(
    'a nested subpath keeps its shape',
    specifierFor('@scope/pkg', './providers/sol_provider') === '@scope/pkg/providers/sol_provider'
  )
  say('a manifest with no exports map yields no entries', entriesOf({ name: 'x' }).length === 0)
  say(
    'the entry list is the map keys, in the map order',
    entriesOf({ name: 'p', exports: { '.': {}, './a': {}, './b': {} } })
      .map((e) => e.key)
      .join(',') === '.,./a,./b'
  )

  // The JSON widening of 2026-12-10, in both directions and through both target shapes, because a
  // predicate that answered true for everything would make every entry need the attribute and a
  // predicate that answered false for everything is the red this repaired.
  say('a bare string target is read as the target', targetOf('./build/src/index.js') === './build/src/index.js')
  say(
    'a conditional record is read through its import condition',
    targetOf({ types: './x.d.ts', import: './x.js' }) === './x.js'
  )
  say('a record with no import condition has no target', targetOf({ types: './x.d.ts' }) === undefined)
  say(
    'an entry whose target is JSON is marked, and its siblings are not',
    (() => {
      const entries = entriesOf({
        name: 'p',
        exports: {
          './package.json': './package.json',
          '.': { types: './build/src/index.d.ts', import: './build/src/index.js' },
          './data': './build/src/data.json',
        },
      })
      return (
        entries.find((e) => e.key === './package.json')?.json === true &&
        entries.find((e) => e.key === '.')?.json === false &&
        entries.find((e) => e.key === './data')?.json === true
      )
    })()
  )

  // THE SPAWNING HALF IS TESTED BY SPAWNING, because a gate whose runner is asserted only through
  // fixtures has never been watched doing the one thing it does. Three real modules in a scratch
  // directory, one per outcome, which is also the only way the deadline branch is exercised at all.
  const scratch = mkdtempSync(join(tmpdir(), 'bare-import-selftest-'))
  try {
    writeFileSync(join(scratch, 'clean.mjs'), 'export const ok = 1\n')
    writeFileSync(join(scratch, 'throws.mjs'), "throw new TypeError('planted at the top level')\n")
    // THE HANGING FIXTURE CARRIES AN OPEN HANDLE AND THAT IS THE MEASUREMENT, not a flourish.
    // Without the interval, node detects the unsettled top-level await and exits 13, which is the
    // first outcome and not the third; with it, the loop stays alive, the detector never fires and
    // the process runs for ever. EGR-06's second mutant describes the first shape and expects the
    // third verdict.
    writeFileSync(
      join(scratch, 'hangs.mjs'),
      'const keep = setInterval(() => {}, 1000)\nawait new Promise(() => {})\nexport const never = keep\n'
    )
    writeFileSync(join(scratch, 'unsettled.mjs'), 'await new Promise(() => {})\nexport const never = 1\n')
    // The JSON pair, spawned rather than asserted: without the attribute node refuses the import
    // and the gate would be measuring its own omission, which is the red of 2026-12-10.
    writeFileSync(join(scratch, 'data.json'), '{ "ok": 1 }\n')

    const clean = probeImport('./clean.mjs', { cwd: scratch })
    say(`a clean module is green (${clean.outcome})`, clean.outcome === 'green')

    const jsonWith = probeImport('./data.json', { cwd: scratch, json: true })
    say(`a JSON target with the attribute is green (${jsonWith.outcome})`, jsonWith.outcome === 'green')
    const jsonWithout = probeImport('./data.json', { cwd: scratch })
    say(
      `the same JSON target without the attribute THREW, which is the red this widening repaired (${jsonWithout.outcome})`,
      jsonWithout.outcome === 'threw' && /attribute/i.test(jsonWithout.detail)
    )

    const threw = probeImport('./throws.mjs', { cwd: scratch })
    say(`a module that throws at its top level is threw (${threw.outcome})`, threw.outcome === 'threw')
    say(
      `the throw's own message is carried (${threw.detail.slice(0, 40)})`,
      threw.detail.includes('planted at the top level')
    )

    // The deadline, with a short one so the suite does not wait twenty seconds for it.
    const hung = probeImport('./hangs.mjs', { cwd: scratch, deadlineMs: 1_500 })
    say(`a module that holds the loop open is deadline (${hung.outcome})`, hung.outcome === 'deadline')
    say(`the deadline is named in the detail`, hung.detail.includes('1500ms'))

    // AND THE SHAPE EGR-06 PREDICTED, asserted as what it actually is: red, by exit code, naming
    // its own cause. Keeping both fixtures is what makes the correction a measurement rather than a
    // sentence in a docblock.
    const unsettled = probeImport('./unsettled.mjs', { cwd: scratch, deadlineMs: 4_000 })
    say(
      `an unsettled top-level await is threw and not deadline (${unsettled.outcome})`,
      unsettled.outcome === 'threw'
    )
    say(
      'and its detail names the unsettled top-level await',
      unsettled.detail.includes('unsettled top-level await')
    )
  } finally {
    rmSync(scratch, { recursive: true, force: true })
  }

  say(
    'the deadline default is under its own ceiling, which is what the pair is for',
    DEFAULT_BARE_IMPORT_DEADLINE_MS < MAX_BARE_IMPORT_DEADLINE_MS
  )

  // THE LAST CASES ARE THE REAL PACKAGE.
  const manifest = manifestAt(SUBJECT_PACKAGE)
  if (manifest === null) {
    say('the real manifest is present', false)
  } else {
    const entries = entriesOf(manifest)
    say(`the real map yields entries (${entries.length})`, entries.length > 0)
    say(
      'the real map includes the root and a subpath, so the derivation is not one-shaped',
      entries.some((e) => e.key === '.') && entries.some((e) => e.key !== '.')
    )
  }

  console.log(`check-entry-bare-import --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-entry-bare-import: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const manifest = manifestAt(SUBJECT_PACKAGE)
  if (manifest === null) {
    console.error(
      `check-entry-bare-import: refusing, ${SUBJECT_PACKAGE}/package.json is missing, so there is no map to read`
    )
    process.exit(2)
  }
  const entries = entriesOf(manifest)
  const built = join(ROOT, SUBJECT_PACKAGE, 'build')
  if (!existsSync(built)) {
    console.error(
      `check-entry-bare-import: refusing, ${SUBJECT_PACKAGE}/build is missing, so every entry would ` +
        `fail to resolve and the run would say nothing about the source. Run \`npm run build:all\` first.`
    )
    process.exit(2)
  }

  const results = entries.map((entry) => ({
    ...entry,
    ...probeImport(entry.specifier, { json: entry.json }),
  }))
  const violations = judge(results, { entryCount: entries.length })

  console.log(
    `check-entry-bare-import: ${results.length} entry(ies) of ${manifest.name} imported in a bare ` +
      `process, deadline ${DEFAULT_BARE_IMPORT_DEADLINE_MS}ms`
  )
  for (const r of results) {
    if (r.outcome !== 'green') console.error(`  ${r.outcome.padEnd(8)} ${r.key}  ${r.detail}`)
  }
  for (const violation of violations) console.error(`VIOLATION  ${violation}`)
  if (violations.length > 0) {
    console.error(`check-entry-bare-import: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-entry-bare-import: every published entry imports with no application and no container, with no exceptions'
  )
}
