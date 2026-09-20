#!/usr/bin/env node
/**
 * W1-M. The wave-1 mutant battery for `20-execution.md` section 2's rule.
 *
 * Every case plants one defect in the tree, runs `npm test`, restores the file and runs again. A
 * case marked `expect: green` is a NULL mutant: it must NOT be seen, and each one is here because
 * a reading of this battery was once wrong in that direction.
 *
 * Run: node design/sol-build/_evidence/wave-1-root-and-skeleton/mutants.mjs
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..', '..', '..')

const PROVIDER = 'packages/sol/src/providers/sol_provider.ts'
const KERNEL = 'packages/sol/src/boot/single_kernel.ts'
const RUNNER = 'packages/sol/tests/helpers/runner_logic.ts'

const MUTANTS = [
  {
    name: 'M1  the provider never calls the assertion: the wiring is deleted and the fold is untouched',
    file: PROVIDER,
    from: '    assertSingleKernel(resolverFor(this.app.appRoot))',
    to: '    void assertSingleKernel',
  },
  {
    name: 'M2  the provider resolves from its OWN module url instead of the application root',
    file: PROVIDER,
    from: '    assertSingleKernel(resolverFor(this.app.appRoot))',
    to: '    assertSingleKernel((specifier) => import.meta.resolve(specifier))',
  },
  {
    name: 'M3  the resolver catch-all: ANY failure reads as absence, which is R6 with a fail-open ending',
    file: KERNEL,
    from: '    if (typeof code === \'string\' && ABSENT.has(code)) return { present: false }\n    if (code === PRESENT_WITHOUT_LOCATION) return { present: true, at: undefined }\n    throw error',
    to: '    void code\n    return { present: false }',
  },
  {
    name: 'M4  a package whose exports refuse a subpath is read as ABSENT rather than present',
    file: KERNEL,
    from: '    if (code === PRESENT_WITHOUT_LOCATION) return { present: true, at: undefined }',
    to: '    if (code === PRESENT_WITHOUT_LOCATION) return { present: false }',
  },
  {
    name: 'M5a the refusal drops the package name from ONE of the three places it says it',
    file: KERNEL,
    from: '    `sol refuses to boot: ${LEGACY_KERNEL} is installed in this application, and it is the kernel ` +',
    to: '    `sol refuses to boot: a second kernel is installed in this application, and it is the kernel ` +',
    expect: 'green',
  },
  {
    name: 'M5b it drops the name from EVERY place, leaving only the resolved location',
    file: KERNEL,
    all: ['${LEGACY_KERNEL}', 'a second kernel'],
    after: 'export function assertSingleKernel',
  },
  {
    name: 'M6  the zero-spec guard leaves the unit runner fold',
    file: RUNNER,
    from: '    input.summary.aggregates.total === 0 &&',
    to: '    false &&',
  },
]

function run() {
  try {
    execFileSync('npm', ['test'], { cwd: ROOT, encoding: 'utf8', shell: true, stdio: 'pipe' })
    return { code: 0, out: '' }
  } catch (e) {
    return { code: e.status ?? -1, out: (e.stdout ?? '') + (e.stderr ?? '') }
  }
}

const lines = []
const say = (s) => { lines.push(s); console.log(s) }

say('W1-M. The wave-1 mutant battery for `20-execution.md` section 2.')
say('')
say('Every case plants one defect, runs `npm test`, restores the file and runs again.')
say('A case marked NULL must NOT be seen: it is here because a reading of this battery was once')
say('wrong in that direction, and a mutant that does not remove the property proves nothing.')
say('')

const base = run()
say(`NULL MUTANT (unmutated tree)                                        exit ${base.code}   ` + (base.code === 0 ? 'GREEN, as it must be' : 'RED, and nothing below means anything'))
if (base.code !== 0) {
  writeFileSync(join(HERE, 'w1-1-mutants.txt'), lines.join('\n') + '\n')
  process.exit(1)
}
say('')

let bad = 0
for (const m of MUTANTS) {
  const path = join(ROOT, m.file)
  const original = readFileSync(path, 'utf8')
  let mutated
  if (m.all) {
    const at = original.indexOf(m.after)
    mutated = original.slice(0, at) + original.slice(at).replaceAll(m.all[0], m.all[1])
  } else {
    if (!original.includes(m.from)) { say(`  ${m.name}\n      PATTERN NOT FOUND, mutant not planted`); bad++; continue }
    mutated = original.replace(m.from, m.to)
  }
  if (mutated === original) { say(`  ${m.name}\n      NO CHANGE, mutant not planted`); bad++; continue }
  writeFileSync(path, mutated)
  const r = run()
  writeFileSync(path, original)
  const counts = (/Tests\s+.*$/m.exec(r.out) ?? ['(all passed)'])[0].trim()
  const want = m.expect === 'green' ? 0 : 1
  const ok = (r.code === 0 ? 0 : 1) === want
  say(`  ${m.name}${m.expect === 'green' ? '   [NULL]' : ''}`)
  say(`      exit ${r.code}   ${r.code === 0 ? 'GREEN' : 'RED'}   ${counts}   ${ok ? 'as expected' : '*** NOT AS EXPECTED ***'}`)
  if (!ok) bad++
}

say('')
const after = run()
say(`RESTORED                                                            exit ${after.code}`)
writeFileSync(join(HERE, 'w1-1-mutants.txt'), lines.join('\n') + '\n')
process.exitCode = bad === 0 && after.code === 0 ? 0 : 1
