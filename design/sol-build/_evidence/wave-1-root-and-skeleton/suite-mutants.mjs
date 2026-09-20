#!/usr/bin/env node
/**
 * W1-S. The suite's own integrity, planted.
 *
 * The closing round of 2026-09-20 found one root cause behind six of its eight surviving mutants:
 * the suite pinned THAT something ran and never WHAT ran. Deleting a whole guarantee's directory,
 * planting a failing spec one level above a `unit/` leaf, switching the architecture tier off at
 * the call site, deleting the sort the deterministic-order module exists for, and deleting one of
 * the two process-level handlers all left `npm test` and `npm run check` green.
 *
 * Every case here is one of those, planted in the real tree, run, and restored. A case marked NULL
 * must NOT be seen.
 *
 * Run: node design/sol-build/_evidence/wave-1-root-and-skeleton/suite-mutants.mjs
 */
import { readFileSync, writeFileSync, rmSync, cpSync, mkdtempSync, mkdirSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..', '..', '..')
const SOL = join(ROOT, 'packages', 'sol')

function run(command, args) {
  try {
    execFileSync(command, args, { cwd: ROOT, encoding: 'utf8', shell: true, stdio: 'pipe' })
    return { code: 0, out: '' }
  } catch (e) {
    return { code: e.status ?? -1, out: (e.stdout ?? '') + (e.stderr ?? '') }
  }
}

const suite = () => run('npm', ['test'])
const guards = () => run('node', ['scripts/check-typecheck-covers-tests.mjs'])

/** Plant, run, restore. The restore is in a `finally` so a crash cannot leave the tree mutated. */
function planted(mutate, restore, judge) {
  try {
    mutate()
    return judge()
  } finally {
    restore()
  }
}

const CASES = [
  {
    name: 'S1  a whole guarantee directory is deleted, and its two specs go with it',
    judge: () => {
      const from = join(SOL, 'tests', '@guarantees', 'isolation')
      const backup = join(mkdtempSync(join(tmpdir(), 'w1-s1-')), 'isolation')
      cpSync(from, backup, { recursive: true })
      return planted(
        () => rmSync(from, { recursive: true, force: true }),
        () => {
          cpSync(backup, from, { recursive: true })
          rmSync(dirname(backup), { recursive: true, force: true })
        },
        suite
      )
    },
  },
  {
    name: 'S2  a failing spec one level ABOVE a unit leaf, which no glob reaches',
    judge: () => {
      const stray = join(SOL, 'tests', '@guarantees', 'isolation', 'isolation_stray.spec.ts')
      return planted(
        () =>
          writeFileSync(
            stray,
            "import { test } from '@japa/runner'\n" +
              "test.group('stray', () => { test('fails', ({ assert }) => { assert.equal(1, 2) }) })\n"
          ),
        () => rmSync(stray, { force: true }),
        suite
      )
    },
  },
  {
    name: 'S3  the architecture tier is switched off at the single source',
    judge: () => {
      const file = join(SOL, 'tests', 'helpers', 'suite.ts')
      const original = readFileSync(file, 'utf8')
      return planted(
        () => writeFileSync(file, original.replace('withArchitecture: true', 'withArchitecture: false')),
        () => writeFileSync(file, original),
        suite
      )
    },
  },
  {
    name: 'S4  the sort leaves the deterministic-order module',
    judge: () => {
      const file = join(SOL, 'tests', 'helpers', 'spec_order.ts')
      const original = readFileSync(file, 'utf8')
      return planted(
        () => writeFileSync(file, original.replace('  files.sort()\n', '')),
        () => writeFileSync(file, original),
        suite
      )
    },
  },
  {
    name: 'S5  the uncaughtException half of the handler pair is deleted',
    judge: () => {
      const file = join(SOL, 'tests', 'helpers', 'runner_entries.ts')
      const original = readFileSync(file, 'utf8')
      return planted(
        () => writeFileSync(file, original.replace("  process.on('uncaughtException', onProcessError)\n", '')),
        () => writeFileSync(file, original),
        suite
      )
    },
  },
  {
    name: 'S6  the build config stops declaring its own includes and inherits the ones covering tests/',
    judge: () => {
      const file = join(SOL, 'tsconfig.build.json')
      const original = readFileSync(file, 'utf8')
      const without = JSON.parse(original)
      delete without.include
      return planted(
        () => writeFileSync(file, JSON.stringify(without, null, 2) + '\n'),
        () => writeFileSync(file, original),
        guards
      )
    },
  },
  {
    name: 'S7  a spec added inside a unit leaf is selected and runs',
    expect: 'green',
    judge: () => {
      const dir = join(SOL, 'tests', '@guarantees', 'behavior', 'unit')
      const added = join(dir, 'behavior_planted_null.spec.ts')
      return planted(
        () => {
          mkdirSync(dir, { recursive: true })
          writeFileSync(
            added,
            "import { test } from '@japa/runner'\n" +
              "test.group('planted', () => { test('passes', ({ assert }) => { assert.equal(1, 1) }) })\n"
          )
        },
        () => rmSync(added, { force: true }),
        suite
      )
    },
  },
]

const lines = []
const say = (s) => { lines.push(s); console.log(s) }

say('W1-S. The suite pins WHAT ran, planted.')
say('')

const base = suite()
say(`NULL MUTANT (unmutated tree)                                        exit ${base.code}   ` + (base.code === 0 ? 'GREEN, as it must be' : 'RED, and nothing below means anything'))
if (base.code !== 0) {
  writeFileSync(join(HERE, 'w1-4-suite-mutants.txt'), lines.join('\n') + '\n')
  process.exit(1)
}
say('')

let bad = 0
for (const c of CASES) {
  const r = c.judge()
  const counts = (/Tests\s+.*$/m.exec(r.out) ?? ['(all passed)'])[0].trim()
  const want = c.expect === 'green' ? 0 : 1
  const ok = (r.code === 0 ? 0 : 1) === want
  say(`  ${c.name}${c.expect === 'green' ? '   [NULL]' : ''}`)
  say(`      exit ${r.code}   ${r.code === 0 ? 'GREEN' : 'RED'}   ${counts}   ${ok ? 'as expected' : '*** NOT AS EXPECTED ***'}`)
  if (!ok) bad++
}

say('')
const after = suite()
say(`RESTORED                                                            exit ${after.code}`)
if (!existsSync(join(SOL, 'tests', '@guarantees', 'isolation'))) {
  say('*** THE ISOLATION TIER WAS NOT RESTORED, restore it from git before committing ***')
  bad++
}
writeFileSync(join(HERE, 'w1-4-suite-mutants.txt'), lines.join('\n') + '\n')
process.exitCode = bad === 0 && after.code === 0 ? 0 : 1
