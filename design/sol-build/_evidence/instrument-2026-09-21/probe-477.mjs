import { readFileSync } from 'node:fs'

const supply = JSON.parse(readFileSync('design/sol-build/_evidence/abi-supply.json', 'utf8'))
const pairs = []
const names = new Set()
for (const [entry, v] of Object.entries(supply)) {
  for (const s of v.symbols) {
    pairs.push(`${entry}#${s}`)
    names.add(s)
  }
}
console.log('pares (entrada, simbolo):', pairs.length)
console.log('nombres distintos:', names.size)

const crosswalk = readFileSync('design/sol-build/CROSSWALK.md', 'utf8')
const placed = new Set()
for (const m of crosswalk.matchAll(/^\| `([^`]+)` \| (?:value|type) \|/gm)) placed.add(m[1])
console.log('simbolos en CROSSWALK.md:', placed.size)

const unrowedNames = [...names].filter((n) => !placed.has(n))
const unrowedPairs = pairs.filter((p) => !placed.has(p.split('#')[1]))
console.log('nombres publicados SIN fila:', unrowedNames.length)
console.log('pares publicados SIN fila:', unrowedPairs.length)

const multi = new Map()
for (const p of pairs) {
  const n = p.split('#')[1]
  multi.set(n, (multi.get(n) ?? 0) + 1)
}
const fromMany = [...multi.values()].filter((c) => c > 1)
console.log('nombres que publican desde mas de una entrada:', fromMany.length)
console.log('pares de mas por esa causa:', fromMany.reduce((a, c) => a + c - 1, 0))
