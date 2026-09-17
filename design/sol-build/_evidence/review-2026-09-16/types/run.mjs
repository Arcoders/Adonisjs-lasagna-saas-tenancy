// Runs the cross-tenant review's type probes and checks that each expected error is the one claimed.
//
// Three runs. (1) The probes as written must exit 0, which only proves every `@ts-expect-error` found
// SOME error on its next line. (2) A copy with every directive blanked (line numbers kept) must fail
// exactly on the lines after the directives, every error on such a line carrying the message fragment
// the directive's comment names, on no other line, and with as many errors as directives; that is
// what turns "something failed there" into "the claimed thing failed there". (3) Controls that must go red: an unused directive (TS2578), and P2 with the satellite's
// augmentation removed, so the grant it declares stops resolving.
import { execFileSync } from 'node:child_process'
import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'

const HERE = new URL('.', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
const TSC = join(HERE, 'node_modules/typescript/bin/tsc')
const base = JSON.parse(readFileSync(join(HERE, 'tsconfig.json'), 'utf8'))
const out = []
let failed = 0
const log = (s) => { out.push(s); console.log(s) }

function tsc(rootDir, label) {
  const cfg = { ...base, compilerOptions: { ...base.compilerOptions, rootDir, noEmit: true }, include: [`${rootDir}/**/*.ts`] }
  const file = join(HERE, `tsconfig.${label}.json`)
  writeFileSync(file, JSON.stringify(cfg, null, 2))
  try {
    const stdout = execFileSync(process.execPath, [TSC, '-p', file, '--pretty', 'false'], { cwd: HERE, encoding: 'utf8' })
    return { code: 0, text: stdout }
  } catch (e) {
    return { code: e.status, text: String(e.stdout ?? '') }
  }
}

// One entry per diagnostic, with its indented continuation lines folded into `text`, because under
// `exactOptionalPropertyTypes` the reason (which property, which brand) is often on the second line.
function errors(text) {
  const list = []
  for (const line of text.split('\n')) {
    const m = /^(.+?)\((\d+),(\d+)\): error (TS\d+):/.exec(line)
    if (m) list.push({ file: m[1].replace(/\\/g, '/').split('/').pop(), line: Number(m[2]), code: m[4], text: line })
    else if (/^\s+\S/.test(line) && list.length) list[list.length - 1].text += '\n' + line
  }
  return list
}

// Run 1.
const r1 = tsc('src', 'run1')
log(`run 1, probes as written: exit ${r1.code}`)
if (r1.code !== 0) { failed++; log(r1.text) }

// Run 2.
rmSync(join(HERE, 'src-blank'), { recursive: true, force: true })
mkdirSync(join(HERE, 'src-blank'))
const expected = []
for (const f of readdirSync(join(HERE, 'src'))) {
  const lines = readFileSync(join(HERE, 'src', f), 'utf8').split('\n')
  lines.forEach((l, i) => {
    const m = /^(\s*)\/\/ @ts-expect-error expects: (.+)$/.exec(l)
    if (m) {
      expected.push({ file: f, line: i + 2, frag: m[2].trim() })
      lines[i] = `${m[1]}// (directive blanked by run.mjs)`
    } else if (/^\s*\/\/ @ts-expect-error/.test(l)) {
      failed++
      log(`  FAIL ${f}:${i + 1} carries a directive that names no expected message`)
    }
  })
  writeFileSync(join(HERE, 'src-blank', f), lines.join('\n'))
}
const r2 = tsc('src-blank', 'run2')
const got = errors(r2.text)
log(`run 2, directives blanked: exit ${r2.code}, ${got.length} errors, ${expected.length} directives`)
for (const e of expected) {
  const hit = got.filter((g) => g.file === e.file && g.line === e.line)
  const ok = hit.length > 0 && hit.every((h) => h.text.includes(e.frag))
  if (!ok) failed++
  log(`  ${ok ? 'ok  ' : 'FAIL'} ${e.file}:${e.line} ${hit.map((h) => h.code).join(',') || 'no error'} "${e.frag}"`)
}
if (got.length !== expected.length) {
  failed++
  log(`  FAIL ${got.length} errors for ${expected.length} directives: a directive line carries more than its claimed error`)
}
for (const g of got) {
  if (!expected.some((e) => e.file === g.file && e.line === g.line)) {
    failed++
    log(`  FAIL unexpected error with no directive: ${g.text}`)
  }
}

// Run 3a: an unused directive must be reported.
rmSync(join(HERE, 'src-control'), { recursive: true, force: true })
mkdirSync(join(HERE, 'src-control'))
for (const f of readdirSync(join(HERE, 'src'))) copyFileSync(join(HERE, 'src', f), join(HERE, 'src-control', f))
writeFileSync(join(HERE, 'src-control', 'z_unused_directive.ts'), '// @ts-expect-error TS0000 nothing fails here\nexport const fine = 1\n')
const r3 = tsc('src-control', 'run3')
const unused = errors(r3.text).filter((g) => g.code === 'TS2578')
log(`run 3a, planted unused directive: exit ${r3.code}, TS2578 count ${unused.length} (expected exit 2 and 1)`)
if (!(r3.code === 2 && unused.length === 1)) failed++

// Run 3b: remove the satellite's augmentation; the satellite grant must stop resolving.
rmSync(join(HERE, 'src-control', 'z_unused_directive.ts'))
writeFileSync(join(HERE, 'src-control', 'p2_satellite_augments.ts'), "export {}\n")
const r4 = tsc('src-control', 'run4')
const all4 = errors(r4.text)
log(`run 3b, augmentation removed: exit ${r4.code}, ${all4.length} errors`)
for (const g of all4) log(`  ${g.text.split('\n')[0]}`)
// Every use of the satellite's grant must stop compiling: the grant list, the switch arm, the model's
// platformRead declaration and its registration.
const okLine =
  readFileSync(join(HERE, 'src', 'p2_use.ts'), 'utf8')
    .split(/\r?\n/)
    .findIndex((l) => l.includes("grants: ['shared-plane:read', 'reporting:read']")) + 1
const mustBreak = [
  ['p2_use.ts', (g) => g.line === okLine && g.text.includes('"reporting:read"')],
  ['p2_use.ts', (g) => g.code === 'TS2678' && g.text.includes('"reporting:read"')],
  ['p5_platform_read_transaction.ts', (g) => g.text.includes('"reporting:read"')],
  ['p7_scope_axis.ts', (g) => g.text.includes('typeof Metric')],
]
for (const [file, pred] of mustBreak) {
  const ok = all4.some((g) => g.file === file && pred(g))
  if (!ok) failed++
  log(`  ${ok ? 'ok  ' : 'FAIL'} a use of the removed grant in ${file} stopped compiling`)
}
if (r4.code === 0) failed++

log(failed === 0 ? 'RESULT: every claim observed as stated' : `RESULT: ${failed} claim(s) did not hold`)
writeFileSync(join(HERE, 'RESULT.txt'), out.join('\n') + '\n')
process.exit(failed === 0 ? 0 : 1)
