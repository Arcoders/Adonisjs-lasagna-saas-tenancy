#!/usr/bin/env node
/**
 * W1-F. What the twelve scanners in `_evidence/` do, before and after the fence.
 *
 * The BEFORE column cannot be re-run: the amendment that produced the after column is in the same
 * commit as the scanners. It is the run performed on 2026-09-20 immediately before the fence was
 * written, in this tree with no `packages/` directory, and it reproduces the ten rows
 * `DECISION-2026-09-19-greenfield-execution.md` measured in
 * `_evidence/greenfield-2026-09-19/g4_evidence_scripts_at_wave_one.txt` plus the two that file left
 * out, `abi-partition` and `abi-report`. `abi-partition` is the row worth noticing: it exited ZERO
 * and rewrote its own committed census, identically, so nothing in `git status` showed it.
 *
 * The AFTER column is produced by running this file, and the corpus column with it: the same
 * scanners pointed at the frozen monorepo, which is what re-deriving a measurement now looks like.
 *
 * Run: node design/sol-build/_evidence/wave-1-root-and-skeleton/fence-state.mjs [--corpus <dir>]
 */
import { readdirSync, readFileSync, writeFileSync, statSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const EVIDENCE = join(HERE, '..')
const ROOT = join(EVIDENCE, '..', '..', '..')

/** The run of 2026-09-20 immediately before the fence, in this tree with no packages/ directory. */
const BEFORE = {
  'abi-demand': ['EXIT 1', 'ENOENT on readdirSync(packages)'],
  'abi-partition': ['EXIT 0', 'printed a table AND rewrote its committed census'],
  'abi-report': ['EXIT 0', 'read the committed census, correctly'],
  'abi-supply': ['EXIT 1', 'ENOENT on packages/core'],
  'background-floor': ['EXIT 1', 'ENOENT on readdirSync(packages)'],
  'backoffice-models': ['EXIT 1', 'ENOENT on readdirSync(packages)'],
  'backoffice-reach': ['EXIT 1', 'ENOENT on readdirSync(packages)'],
  'command-coverage': ['EXIT 0', 'comandos con commandName: 0'],
  'lint-scope-drift': ['EXIT 1', 'ENOENT on eslint.config.js, which wave 1 then created'],
  'specs-that-pin': ['EXIT 0', 'paquete: core, over nothing'],
  'test-audit': ['EXIT 0', 'paquete: core, over nothing'],
  'test-coverage-gap': ['EXIT 0', 'paquete: core, over nothing'],
}

const corpusFlag = process.argv.indexOf('--corpus')
const corpus = corpusFlag >= 0 ? process.argv[corpusFlag + 1] : 'C:/multitenancy-package'

function run(script, args) {
  try {
    const out = execFileSync(process.execPath, [join(EVIDENCE, script), ...args], {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: 'pipe',
      timeout: 120_000,
    })
    return { code: 0, line: (out.split(/\r?\n/).find((l) => l.trim() !== '') ?? '').slice(0, 64) }
  } catch (e) {
    const text = (e.stdout ?? '') + (e.stderr ?? '')
    return { code: e.status ?? -1, line: (text.split(/\r?\n/).find((l) => l.trim() !== '') ?? '').slice(0, 64) }
  }
}

/** Nothing this file runs may change a committed measurement, and it proves it rather than saying it. */
function census() {
  return readdirSync(EVIDENCE)
    .filter((f) => f.endsWith('.json'))
    .map((f) => `${f}:${statSync(join(EVIDENCE, f)).size}`)
    .join(' ')
}

const names = readdirSync(EVIDENCE)
  .filter((f) => f.endsWith('.mjs') && f !== 'corpus.mjs')
  .map((f) => f.replace(/\.mjs$/, ''))
  .sort()

const before = census()
const lines = []
const say = (s) => { lines.push(s); console.log(s) }

say('W1-F. The twelve scanners of _evidence/, before the fence and after it.')
say('')
say(`corpus for the third column: ${corpus}${existsSync(corpus) ? '' : '   (ABSENT: that column is the refusal)'}`)
say('')
say('scanner              before the fence                              after, no corpus   pointed at the corpus')
say('-'.repeat(118))

for (const name of names) {
  const b = BEFORE[name] ?? ['?', '?']
  const bare = run(`${name}.mjs`, [])
  const aimed = run(`${name}.mjs`, ['--corpus', corpus])
  say(
    `${(name + ' '.repeat(20)).slice(0, 20)} ${(b[0] + '  ' + b[1] + ' '.repeat(44)).slice(0, 46)} ` +
      `exit ${bare.code}             exit ${aimed.code}  ${aimed.code === 0 ? aimed.line : ''}`
  )
}

const after = census()
say('')
say(`committed censuses, before this run: ${before}`)
say(`committed censuses, after  this run: ${after}`)
say(before === after ? 'UNCHANGED, which is the whole point of the fence.' : 'CHANGED *** THE FENCE FAILED ***')

writeFileSync(join(HERE, 'w1-3-fence.txt'), lines.join('\n') + '\n')
process.exitCode = before === after ? 0 : 1
