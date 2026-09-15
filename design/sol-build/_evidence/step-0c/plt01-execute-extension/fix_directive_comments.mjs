// Corrects the predicted error codes in the @ts-expect-error comments to the codes tsc 5.9.3
// actually reported (tsc-output/mutants_raw.txt). Exact-string edits in a script file.
import { readFileSync, writeFileSync } from 'node:fs'
const edits = [
  ['src/mutants/mutants.ts', [
    ["// @ts-expect-error TS2322 the ES private field #brand is not satisfiable structurally.",
     "// @ts-expect-error TS2741 Property '#brand' is missing: the ES private field is not satisfiable structurally."],
    ["// @ts-expect-error TS2322 neither direction of the parameter comparison succeeds.",
     "// @ts-expect-error TS2328 Types of parameters 'fn' and 'fn' are incompatible: Promise<T> is not Promise<ExtensionResult<T>>."],
    ["// @ts-expect-error TS2322 private field #brand.",
     "// @ts-expect-error TS2741 Property '#brand' is missing in the literal but required in ExtensionResult<number>."],
  ]],
  ['src/mutants/plugin_author_barrel.ts', [
    ["// @ts-expect-error TS2305 Module has no exported member 'mintCapabilities'.",
     "// @ts-expect-error TS2724 the plugin barrel has no exported member named 'mintCapabilities'."],
  ]],
  ['src/mutants/plugin_author_new.ts', [
    ["// @ts-expect-error TS1361 'PluginCapabilities' cannot be used as a value because it was exported using 'export type'.",
     "// @ts-expect-error TS2673 private constructor, and TS1361 the class was imported using 'import type' so it is not a value here (two errors on one line)."],
  ]],
]
let n = 0
for (const [file, pairs] of edits) {
  let text = readFileSync(file, 'utf8')
  for (const [from, to] of pairs) {
    const count = text.split(from).length - 1
    if (count !== 1) throw new Error(`${file}: expected exactly one occurrence of ${JSON.stringify(from)}, found ${count}`)
    text = text.replace(from, to)
    n++
  }
  writeFileSync(file, text)
}
console.log(`corrected ${n} directive comments`)
