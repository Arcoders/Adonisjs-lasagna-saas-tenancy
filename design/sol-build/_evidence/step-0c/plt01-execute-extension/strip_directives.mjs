// Copies src/mutants/*.ts to src/mutants_raw/*.ts with every `// @ts-expect-error` line removed,
// so the same mutants can be watched going RED. A script file, never a shell one-liner.
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join } from 'node:path'
const src = new URL('./src/mutants/', import.meta.url)
const out = new URL('./src/mutants_raw/', import.meta.url)
mkdirSync(out, { recursive: true })
let removed = 0
for (const name of readdirSync(src)) {
  if (!name.endsWith('.ts')) continue
  const lines = readFileSync(new URL(name, src), 'utf8').split('\n')
  const kept = lines.filter((l) => {
    const hit = /^\s*\/\/ @ts-expect-error/.test(l)
    if (hit) removed++
    return !hit
  })
  writeFileSync(new URL(name, out), kept.join('\n'))
}
console.log(`stripped ${removed} directive lines into ${join('src', 'mutants_raw')}`)
