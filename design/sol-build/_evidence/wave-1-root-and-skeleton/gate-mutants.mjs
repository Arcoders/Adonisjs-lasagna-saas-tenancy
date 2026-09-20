#!/usr/bin/env node
/**
 * W1-G. The two ABI instruments, planted against the REAL package rather than against a fixture.
 *
 * Wave 0 watched both go red under `--self-test`, which proves the rule. This proves the other
 * half `00-foundation.md` asks for and which the old core failed on three security controls at
 * once: that the control is REACHABLE, meaning production actually enters the state it reads. The
 * subject here is `packages/sol` as it ships.
 */
import { readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'

const PKG = 'packages/sol/package.json'
const GOLDEN = 'packages/sol/etc/sol.providers-sol_provider.api.md'

function gate(script) {
  try {
    execFileSync(process.execPath, [script], { encoding: 'utf8', stdio: 'pipe' })
    return 0
  } catch (e) {
    return e.status ?? -1
  }
}

const lines = []
const say = (s) => { lines.push(s); console.log(s) }

say('W1-G. ABI-01 and ABI-02 planted against packages/sol as it ships.')
say('')
say(`NULL MUTANT  ABI-01 on the tree as committed                exit ${gate('scripts/check-api-entry-coverage.mjs')}`)
say(`NULL MUTANT  ABI-02 on the tree as committed                exit ${gate('scripts/check-api-report.mjs')}`)
say('')

// G1. A published surface with nothing watching it. This is ABI-01 itself, and the sixteen entry
// points of the frozen tree are what it looks like when nobody notices for three weeks.
const pkg = readFileSync(PKG, 'utf8')
const mutated = JSON.parse(pkg)
mutated.exports['./types'] = { types: './build/src/boot/single_kernel.d.ts', import: './build/src/boot/single_kernel.js' }
writeFileSync(PKG, JSON.stringify(mutated, null, 2) + '\n')
const g1 = gate('scripts/check-api-entry-coverage.mjs')
writeFileSync(PKG, pkg)
say(`G1  an exports key with no api-extractor config             exit ${g1}   ${g1 !== 0 ? 'RED' : 'GREEN *** UNREACHABLE ***'}`)

// G2. The alarm promoted to expected output, which is how 49 warnings sat inside a committed
// golden in the tree sol replaces.
const golden = readFileSync(GOLDEN, 'utf8')
writeFileSync(GOLDEN, golden.replace('```ts', '```ts\n// Warning: (ae-forgotten-export) The symbol "X" needs to be exported by the entry point'))
const g2 = gate('scripts/check-api-report.mjs')
writeFileSync(GOLDEN, golden)
say(`G2  a diagnostic pasted into the committed golden            exit ${g2}   ${g2 !== 0 ? 'RED' : 'GREEN *** UNREACHABLE ***'}`)

// G3. The switch that empties every golden without touching a byte of source.
const cfgPath = 'packages/sol/api-extractor.providers-sol_provider.json'
const cfg = readFileSync(cfgPath, 'utf8')
writeFileSync(cfgPath, cfg.replace('"docModel": { "enabled": false },', '"messages": { "extractorMessageReporting": { "default": { "logLevel": "none", "addToApiReportFile": false } } },\n  "docModel": { "enabled": false },'))
const g3 = gate('scripts/check-api-report.mjs')
writeFileSync(cfgPath, cfg)
say(`G3  a config override that empties the report                exit ${g3}   ${g3 !== 0 ? 'RED' : 'GREEN *** UNREACHABLE ***'}`)

say('')
say(`RESTORED     ABI-01 exit ${gate('scripts/check-api-entry-coverage.mjs')}   ABI-02 exit ${gate('scripts/check-api-report.mjs')}`)
writeFileSync('design/sol-build/_evidence/wave-1-root-and-skeleton/w1-2-gate-mutants.txt', lines.join('\n') + '\n')
