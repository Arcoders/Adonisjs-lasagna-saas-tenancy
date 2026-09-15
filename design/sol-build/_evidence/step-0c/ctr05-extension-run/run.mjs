// Runs the probe three ways and writes every output under tsc-output/.
//
//  1. tsc 5.9.3 (installed here) on tsconfig.json: expected exit 0. A red means either a Direction A
//     statement failed or a `@ts-expect-error` line compiled (TS2578 unused directive).
//  2. tsc 5.9.3 on a copy of src/ with every `@ts-expect-error` line neutralised: expected red, and the
//     error list is the observed evidence for each mutant.
//  3. tsc 6.0.3 from the old monorepo's node_modules on tsconfig.json, because that is the version the
//     old workspace pins (`~6.0`): a second reading of the same claim under the compiler the code is
//     built with today.
//
// Byte-level edits live in this file rather than in a shell one-liner, per CLAUDE.md.

import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const out = join(here, 'tsc-output')
rmSync(out, { recursive: true, force: true })
mkdirSync(out, { recursive: true })

const TSC_LOCAL = join(here, 'node_modules', 'typescript', 'bin', 'tsc')
const TSC_OLD = 'C:/multitenancy-package/node_modules/typescript/bin/tsc'

function tsc(bin, project, name) {
  const version = spawnSync(process.execPath, [bin, '--version'], { encoding: 'utf8' }).stdout.trim()
  const r = spawnSync(process.execPath, [bin, '-p', project, '--pretty', 'false'], {
    cwd: here,
    encoding: 'utf8',
  })
  const text = `$ node ${bin} -p ${project} --pretty false\n# ${version}\n# exit ${r.status}\n${r.stdout}${r.stderr}`
  writeFileSync(join(out, `${name}.txt`), text)
  const lines = (r.stdout + r.stderr).split(/\r?\n/).filter((l) => /error TS\d+/.test(l))
  return { version, status: r.status, lines }
}

// Build the stripped copy: every `// @ts-expect-error ...` comment line becomes an inert comment on
// the same line number, so the error positions in run 2 line up with src/.
const stripped = join(here, 'src-stripped')
rmSync(stripped, { recursive: true, force: true })
mkdirSync(stripped, { recursive: true })
let directives = 0
for (const f of readdirSync(join(here, 'src'))) {
  const src = readFileSync(join(here, 'src', f), 'utf8')
  const res = src.replace(/^(\s*)\/\/ @ts-expect-error(.*)$/gm, (_m, ws, rest) => {
    directives++
    return `${ws}// (directive stripped)${rest}`
  })
  writeFileSync(join(stripped, f), res)
}
const base = JSON.parse(readFileSync(join(here, 'tsconfig.json'), 'utf8'))
base.files = base.files.map((p) => p.replace(/^src\//, 'src-stripped/'))
writeFileSync(join(here, 'tsconfig.stripped.json'), JSON.stringify(base, null, 2))

const summary = []
const r1 = tsc(TSC_LOCAL, 'tsconfig.json', '1-ts593-with-directives')
summary.push(`run 1  tsc ${r1.version}  tsconfig.json           exit ${r1.status}  errors ${r1.lines.length}`)
const r2 = tsc(TSC_LOCAL, 'tsconfig.stripped.json', '2-ts593-directives-stripped')
summary.push(`run 2  tsc ${r2.version}  tsconfig.stripped.json  exit ${r2.status}  errors ${r2.lines.length}  (directives stripped: ${directives})`)
const r3 = tsc(TSC_OLD, 'tsconfig.json', '3-ts603-with-directives')
summary.push(`run 3  tsc ${r3.version}  tsconfig.json           exit ${r3.status}  errors ${r3.lines.length}`)

// Bucket run 2's errors by probe file so each mutant's observed code is legible.
const byFile = new Map()
for (const l of r2.lines) {
  const m = /^(.*?)\((\d+),(\d+)\): error (TS\d+): (.*)$/.exec(l)
  if (!m) continue
  const key = m[1].replace(/\\/g, '/')
  if (!byFile.has(key)) byFile.set(key, [])
  byFile.get(key).push(`  line ${m[2]}  ${m[4]}  ${m[5]}`)
}
const bucketText = [...byFile.entries()].map(([f, ls]) => `${f}\n${ls.join('\n')}`).join('\n\n')
writeFileSync(join(out, '2-errors-by-file.txt'), bucketText)

// Errors outside the probe (the old core or the AI satellite under a compiler they were not built
// with) are reported separately so they are never mistaken for a probe result.
const foreign = (lines) => lines.filter((l) => !/src(-stripped)?[\\/](sol_seam|probe_)/.test(l))
summary.push(`run 1 errors outside probe files: ${foreign(r1.lines).length}`)
summary.push(`run 2 errors outside probe files: ${foreign(r2.lines).length}`)
summary.push(`run 3 errors outside probe files: ${foreign(r3.lines).length}`)

const text = summary.join('\n')
writeFileSync(join(out, 'SUMMARY.txt'), text + '\n')
console.log(text)
console.log('\n--- run 2 errors by file ---\n' + bucketText)
if (foreign(r1.lines).length) console.log('\n--- run 1 foreign errors ---\n' + foreign(r1.lines).join('\n'))
