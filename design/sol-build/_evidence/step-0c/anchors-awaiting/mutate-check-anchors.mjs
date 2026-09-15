// Mutation test of check-anchors.mjs's awaiting outcome. A historical measurement like the scripts
// beside it in _evidence/, not a gate: it runs from the repository root, copies the gate into the
// system temp directory, plants each mutant on the copy and never touches the repository file.
//
// Two kinds of mutant, because they need two kinds of run.
//
// The first four edit validate() and are judged by --self-test: the awaiting branch removed, widened
// to every source root, widened to tool roots, and the list never filled. Each must turn the
// self-test red.
//
// The fifth edits main(), where the present roots are detected, and no self-test case can reach it:
// the self-test calls validate() directly with a fixture. It is judged by staging a tree that carries
// a copy of design/sol-build and an EMPTY packages/ directory and running the real gate there. The
// original must be red, because every anchor under packages/ now names a file the scan reached the
// root of and did not find, which is the designed-and-never-built failure. The mutant, which hands
// validate() an empty list of present roots, must be green with every one of those anchors reported
// as awaiting, which is the silent pass the gate's docblock forbids and the reason presentRoots()
// exists as a seam with its own self-test assertions.
//
// Run:  node design/sol-build/_evidence/step-0c/anchors-awaiting/mutate-check-anchors.mjs
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, copyFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { spawnSync } from 'node:child_process'

const SRC = 'design/sol-build/check-anchors.mjs'
const BUNDLE = 'design/sol-build'
const WORK = join(tmpdir(), 'sol-anchors-awaiting-mutants')
rmSync(WORK, { recursive: true, force: true })
mkdirSync(WORK, { recursive: true })
const original = readFileSync(SRC, 'utf8')

const selfTestMutants = [
  {
    name: 'awaiting branch removed: an absent root is a violation again',
    from: 'if (SOURCE_ROOTS.includes(root) && !present.includes(root)) {',
    to: 'if (false) {',
  },
  {
    name: 'awaiting branch too wide: a present root is also treated as awaiting',
    from: 'if (SOURCE_ROOTS.includes(root) && !present.includes(root)) {',
    to: 'if (SOURCE_ROOTS.includes(root)) {',
  },
  {
    name: 'awaiting branch swallows tool roots too',
    from: 'if (SOURCE_ROOTS.includes(root) && !present.includes(root)) {',
    to: 'if (!present.includes(root)) {',
  },
  {
    name: 'awaiting list never filled: the outcome is silent',
    from: 'awaiting.push(`${d.id}: ${d.kind} ${d.path} awaits the ${root}/ tree`)',
    to: 'void 0',
  },
  {
    name: 'root test hardcoded to packages/: an anchor under src/ is judged by the wrong root',
    from: 'if (SOURCE_ROOTS.includes(root) && !present.includes(root)) {',
    to: "if (SOURCE_ROOTS.includes(root) && !present.includes('packages')) {",
  },
]

let bad = 0
const plant = (m) => {
  const n = original.split(m.from).length - 1
  if (n !== 1) {
    console.log(`SETUP  ${m.name}: pattern found ${n} times`)
    bad++
    return null
  }
  return original.replace(m.from, m.to)
}

console.log('--- self-test mutants, judged by --self-test on a copy ---')
for (const m of selfTestMutants) {
  const text = plant(m)
  if (text === null) continue
  const path = join(WORK, 'mutant-' + selfTestMutants.indexOf(m) + '.mjs')
  writeFileSync(path, text)
  const r = spawnSync('node', [path, '--self-test'], { encoding: 'utf8' })
  const red = r.status !== 0
  const fails = ((r.stdout || '').match(/^FALLA/gm) || []).length
  console.log(`${red ? 'RED  ' : 'GREEN'}  ${m.name}  (exit ${r.status}, failing cases ${fails})`)
  if (!red) bad++
}
const clean = join(WORK, 'clean.mjs')
writeFileSync(clean, original)
const c = spawnSync('node', [clean, '--self-test'], { encoding: 'utf8' })
const okLines = ((c.stdout || '').match(/^ok  /gm) || []).length
console.log(`${c.status === 0 ? 'GREEN' : 'RED  '}  unmutated copy  (exit ${c.status}, ok lines ${okLines})`)
if (c.status !== 0) bad++

console.log('--- wiring mutant, judged by the real run over a staged tree with an empty packages/ ---')
const stage = (name, gateText) => {
  const root = join(WORK, name)
  const dest = join(root, BUNDLE)
  mkdirSync(dest, { recursive: true })
  mkdirSync(join(root, 'packages'), { recursive: true })
  for (const e of readdirSync(BUNDLE)) {
    const p = join(BUNDLE, e)
    if (statSync(p).isDirectory()) continue
    copyFileSync(p, join(dest, e))
  }
  writeFileSync(join(dest, 'check-anchors.mjs'), gateText)
  const r = spawnSync('node', [SRC], { encoding: 'utf8', cwd: root })
  const out = r.stdout || ''
  const violations = (out.match(/^VIOLACION/gm) || []).length
  const awaiting = (out.match(/^EN ESPERA/gm) || []).length
  const summary = (out.match(/^anclas declaradas.*$/m) || [''])[0]
  return { status: r.status, violations, awaiting, summary }
}
const wiring = {
  name: 'present roots detection returns nothing: every designed anchor awaits forever',
  from: 'const sourceRootsPresent = presentRoots()',
  to: 'const sourceRootsPresent = []',
}
const wired = plant(wiring)
if (wired !== null) {
  const o = stage('original', original)
  const m = stage('mutant', wired)
  console.log(`original over the staged tree: exit ${o.status}, violations ${o.violations}, awaiting ${o.awaiting}`)
  console.log(`  ${o.summary}`)
  console.log(`mutant over the staged tree:   exit ${m.status}, violations ${m.violations}, awaiting ${m.awaiting}`)
  console.log(`  ${m.summary}`)
  const originalRed = o.status !== 0 && o.violations > 0 && o.awaiting === 0
  const mutantGreen = m.status === 0 && m.violations === 0 && m.awaiting === o.violations
  console.log(`${originalRed ? 'RED  ' : 'WRONG'}  original: the empty packages/ tree is the designed-and-never-built failure`)
  console.log(`${mutantGreen ? 'GREEN' : 'WRONG'}  ${wiring.name}  (the escape the self-test cannot see; presentRoots is the seam that pins it)`)
  if (!originalRed || !mutantGreen) bad++
}

console.log(bad === 0 ? 'mutation test: every self-test mutant red, clean copy green, wiring escape reproduced' : `mutation test: ${bad} problem(s)`)
process.exit(bad === 0 ? 0 : 1)
