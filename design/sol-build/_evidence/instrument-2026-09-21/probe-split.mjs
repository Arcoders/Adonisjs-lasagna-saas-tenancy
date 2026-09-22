// Does any single source file of the frozen package declare symbols that CROSSWALK.md sends to
// two different sol entry points? Finding 46 of the closing round of 2026-09-19 says no.
import { readFileSync } from 'node:fs'

const census = JSON.parse(readFileSync('design/sol-build/_evidence/carry-surface.json', 'utf8'))
const crosswalk = readFileSync('design/sol-build/CROSSWALK.md', 'utf8')

/** Symbol to its sol destination, read from the generated table rather than from the generator. */
const to = new Map()
for (const m of crosswalk.matchAll(/^\| `([^`]+)` \| (?:value|type) \| `[^`]*` \| `([^`]+)` \|/gm)) {
  to.set(m[1], m[2])
}
console.log('simbolos colocados leidos de CROSSWALK.md:', to.size)

const split = []
let withGuidance = 0
for (const f of census.files) {
  const dests = new Set()
  for (const d of f.declares) if (to.has(d)) dests.add(to.get(d))
  if (dests.size > 0) withGuidance++
  if (dests.size > 1) split.push([f.path, [...dests].sort()])
}
console.log('ficheros que declaran algun simbolo que el mapa coloca:', withGuidance)
console.log('ficheros que PARTEN entre dos destinos:', split.length)
for (const [p, d] of split.sort()) console.log('  ', p, '->', d.join(', '))
