#!/usr/bin/env node
/**
 * Plants a defect in each rule `DECISION-2026-09-29-carry-rows.md` adds to `build-carry-manifest.mjs`, and
 * requires the run to go red naming the case that exists for it. A rule nobody has watched fail is not a
 * rule, and a case that stays green with its rule removed is not a case.
 *
 * Every mutant runs in a fresh scratch copy of `design/` that is thrown away, so nothing here writes in the
 * repository; `_evidence/hardening-2026-09-29/mutate-crosswalk-destinations.mjs` is the precedent and the
 * reason, since its first version planted in the live tree and the round of that day broke it twice.
 *
 * Each mutant disables one condition, or one branch of one reader, and names the self-test case that must
 * then fail. The last two are held against the committed documents rather than a fixture, because a reader
 * that stops reaching the rows it reads fails there first.
 *
 * Run: node design/sol-build/_evidence/decision-2026-09-29/mutate-carry-rows.mjs
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const GEN = 'design/sol-build/build-carry-manifest.mjs'

function run(argv, cwd) {
  try {
    return { code: 0, out: execFileSync(process.execPath, argv, { cwd, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }) }
  } catch (e) {
    return { code: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'carry-rows-'))
  cpSync(join(ROOT, 'design'), join(dir, 'design'), { recursive: true })
  return dir
}

/**
 * [label, exact text to find, what to put there, the case that must fail], and optionally the file to plant
 * in and the suite to run, which default to the generator and its self-test.
 */
const MUTANTS = [
  ['la entrada deja de derivarse del destino', '      if (entry !== want) {', '      if (false) {', 'una fila cuya entrada no es la de su directorio falla'],
  ['una entrada de modulo sin su modulo deja de verse', '      if (n !== 1) v.push(', '      if (false) v.push(', 'una entrada de modulo sin la fila de su modulo falla'],
  ['una fila sobre un barril de la ola 2 deja de verse', "    if (owner !== undefined && owner !== 'none' && !Object.hasOwn(MODULE_ENTRY_FILES, owner)) {", '    if (false) {', 'una fila que aterriza donde la ola 2 escribe un barril falla'],
  ['un censo sin aristas deja de ser rojo', '  if (files.length > 0 && !files.some((f) => Array.isArray(f.localImports))) {', '  if (false) {', 'un censo sin aristas deja la regla inerte, asi que es rojo'],
  ['el vocabulario de razones se abre', '      if (!Object.hasOwn(REASONS, r)) v.push(', '      if (false) v.push(', 'una razon fuera del vocabulario falla'],
  ['una fila rewritten sin razon pasa', "    if (verdict === 'rewritten' && rs.length === 0) {", '    if (false) {', 'una fila rewritten sin razon falla, que es lo que hacia libre la columna'],
  ['una fila carried con razones pasa', "    if (verdict !== 'rewritten' && rs.length > 0) {", '    if (false) {', 'una fila carried con razones falla'],
  ['split deja de exigirse', ".entries.size > 1 && !rs.includes('split')) {", ".entries.size > 99 && !rs.includes('split')) {", 'un fichero que parte entre dos entradas sin decir split falla'],
  ['imports-departing deja de exigirse', "      if (gone.length > 0 && !rs.includes('imports-departing')) {", '      if (false) {', 'una fila acarreada que importa un fichero que se va falla'],
  ['imports-departing sin importacion pasa', "      if (gone.length === 0 && rs.includes('imports-departing')) {", '      if (false) {', 'imports-departing sobre un fichero que no importa nada que se vaya falla'],
  ['wave-2-anchor deja de exigirse', "    if (anchored && !rs.includes('wave-2-anchor')) {", '    if (false) {', 'un destino anclado en la ola 2 y acarreado sin decirlo falla'],
  ['wave-2-anchor sin ancla pasa', "    if (!anchored && rs.includes('wave-2-anchor')) v.push(", '    if (false) v.push(', 'wave-2-anchor en un destino sin ancla de la ola 2 falla'],
  ['wave-1-collision deja de exigirse', "    if (exists && !rs.includes('wave-1-collision')) v.push(", '    if (false) v.push(', 'una fila acarreada sobre un fichero ya commiteado falla'],
  ['wave-1-collision sin fichero pasa', "    if (!exists && rs.includes('wave-1-collision')) v.push(", '    if (false) v.push(', 'wave-1-collision donde nada esta commiteado falla'],
  ['un fichero de simbolos renombrados vuelve a poder publicar', "      if (says.size === 0 && renamedTo.size > 0 && (verdict === 'carried' || verdict === 'rewritten')) {", '      if (false) {', 'un fichero cuyos simbolos colocados estan todos renombrados y publica su nombre congelado falla'],
  ['REDECLARED sobre un simbolo sin colocar pasa', "    if (to === undefined || !(to.startsWith('.') || to.startsWith('/'))) {", '    if (false) {', 'un simbolo re-declarado que CROSSWALK.md no coloca en una entrada falla'],
  ['REDECLARED con un invariante inexistente pasa', '    if (invariantIds !== null && !invariantIds.has(id)) {', '    if (false) {', 'un simbolo re-declarado por un invariante que INVARIANTS.md no tiene falla'],
  ['una fila que publica lo re-declarado pasa', "      if ((r[2] === 'carried' || r[2] === 'rewritten') && r[1] !== UNPUBLISHED) {", '      if (false) {', 'una fila acarreada que publica el simbolo re-declarado desde su entrada falla'],
  ['una fila default:X deja de colocar el fichero de X', "placed.has(`default:${symbol}`) ? `default:${symbol}` : null", 'null', 'una fila default:X coloca el fichero que declara X, y contradecirla falla'],
  ['lo re-declarado vuelve a sujetar su fichero en la entrada', '    if (Object.hasOwn(redeclared, symbol)) continue\n', '', 'mutante nulo: el fichero que declara el simbolo re-declarado se va con su satelite y no falla'],
  ['la columna de entradas de la seccion 3 deja de leerse', "/`([^`]+)`/.exec(m[2])?.[1] ?? 'none'", "'none'", '24-layout.md seccion 3 da la entrada de cada directorio'],
  // The closing round's repairs of 2026-09-29, each with the case written for it.
  ['un unpublished/ bajo cualquier padre vuelve a pasar', "      if (owner === undefined || owner === 'none' || Object.hasOwn(MODULE_ENTRY_FILES, owner)) {", '      if (false) {', 'un unpublished/ bajo un directorio que la seccion 3 no lista falla'],
  ['un destino fuera de src/ vuelve a pasar', "      if (!path.startsWith('stubs/') || rel !== path) {", '      if (false) {', 'un fichero que aterriza fuera de src/ sin ser una plantilla falla'],
  ['el lastre vuelve a quedarse con la ultima fila', 'out.set(path, Math.min(out.get(path) ?? Infinity, Number(wave[1])))', 'out.set(path, Number(wave[1]))', 'el lastre da la ola mas temprana de una ruta, en cualquier orden de claves'],
  ['split vuelve a sostenerse en una sola direccion', "      v.push(`${path} says split, and neither CROSSWALK.md splits it nor DECLARED_SPLITS names it`)", '      void 0', 'split sin particion en CROSSWALK.md ni en DECLARED_SPLITS falla'],
  ['una linea de DECLARED_SPLITS rancia pasa', "    if (r !== undefined && !(r[3] ?? []).includes('split')) v.push(", '    if (false) v.push(', 'una linea de DECLARED_SPLITS cuya fila no dice split falla'],
  ['un fichero mixto publica un nombre renombrado', "      if (says.size > 0 && renamedTo.size > 0 && entry !== UNPUBLISHED && !(row[3] ?? []).includes('split')) {", '      if (false) {', 'un fichero mixto que publica y declara un simbolo renombrado sin partirse falla'],
  ['el unpublished/ de otra entrada vuelve a valer', 'ownDirs.some((d) => to.startsWith(d) && !to.slice(d.length).includes(\'/\'))', "to.includes('/unpublished/')", 'un fichero de simbolos renombrados en el unpublished/ de OTRA entrada falla'],
  ['lo re-declarado vuelve a vigilarse solo en su entrada', "      if ((r[2] === 'carried' || r[2] === 'rewritten') && r[1] !== UNPUBLISHED) {", "      if ((r[2] === 'carried' || r[2] === 'rewritten') && r[1] === to) {", 'una fila que publica el simbolo re-declarado desde otra entrada falla'],
  ['importar un descartado con declaraciones pasa', '    if (hit.length > 0) v.push(', '    if (false) v.push(', 'una fila que aterriza e importa un fichero descartado que declara algo falla'],
  ['una fila default:X vuelve a colocar cualquier fichero que declare X', "file.declares.includes('default') && placed.has(`default:${symbol}`)", 'placed.has(`default:${symbol}`)', 'una fila default:X no coloca un fichero que declara X sin exportacion por defecto'],
  // The rest of the closing round: re-exports, names of departing files, files an invariant publishes.
  ['un re-export sin decir re-exports pasa', "      v.push(`${path} publishes from ${entry} and re-exports what that entry does not publish, what another entry publishes, or a default, and its row does not say re-exports`)", '      void 0', 'un modulo publicado que re-exporta un modulo sin publicar sin decirlo falla'],
  ['un default reexportado deja de verse', '      if ((file.reExportsDefault ?? []).length > 0) needs = true', '      void 0', 're-exportar un default publica dos enlaces de un nombre, y sin decirlo falla'],
  ['re-exports sin re-export pasa', "    if (!needs && rs.includes('re-exports')) v.push(", '    if (false) v.push(', 're-exports en un modulo que no re-exporta nada falla'],
  ['un censo sin aristas de re-exportacion deja de ser rojo', '  if (files.length > 0 && !files.some((f) => Array.isArray(f.reExports))) {', '  if (false) {', 'un censo sin aristas de re-exportacion es rojo'],
  ['nombrar un fichero que se va sin decirlo pasa', "    if (named > 0 && !rs.includes('names-departing')) v.push(", '    if (false) v.push(', 'un fichero que el censo registra nombrando un fichero que se va, sin decirlo, falla'],
  ['names-departing sin nombre pasa', "    if (named === 0 && rs.includes('names-departing')) v.push(", '    if (false) v.push(', 'names-departing en un fichero que no nombra nada que se vaya falla'],
  ['una fila que retira lo que un invariante publica pasa', '    if (r !== undefined && r[1] !== want) v.push(', '    if (false) v.push(', 'un fichero que un invariante publica y la fila retira falla'],
  ['un invariante inexistente en PUBLISHED_BY_INVARIANT pasa', "    if (invariantIds !== null && !invariantIds.has(id)) v.push(`PUBLISHED_BY_INVARIANT", "    if (false) v.push(`PUBLISHED_BY_INVARIANT", 'un invariante que INVARIANTS.md no tiene en PUBLISHED_BY_INVARIANT falla'],
  ['el lector de defaults reexportados lee cualquier clausula', "    if (/(?:^|[\\s,])default(?:\\s+as\\b|\\s*,|\\s*$)/.test(m[1])) out.add(m[2])", '    out.add(m[2])', 'a forwarded named binding is not', 'design/sol-build/carry-readers.mjs', ['design/sol-build/carry-readers.mjs', '--self-test']],
  ['la columna Renamed de CROSSWALK.md deja de leerse', 'for (const m of crosswalk.matchAll(/^\\| `([^`]+)` \\| (?:value|type) \\| `[^`]*` \\| `[^`]+` \\| `([^`]+)` \\|/gm)) {', 'for (const m of crosswalk.matchAll(/(?!)/gm)) {', 'CROSSWALK.md da'],
]

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const nullDir = scratch()
const nulls = [run([GEN, '--check'], nullDir), run([GEN, '--self-test'], nullDir)]
rmSync(nullDir, { recursive: true, force: true })
console.log(`mutante nulo: ${nulls.every((r) => r.code === 0) ? 'VERDE' : 'ROJO'}`)
if (nulls.some((r) => r.code !== 0)) {
  console.error('la corrida sin tocar no esta verde, asi que nada de lo de abajo significa algo')
  for (const r of nulls) if (r.code !== 0) console.error(r.out.trim().split('\n').slice(-3).join('\n'))
  process.exit(1)
}

let alive = 0
for (const [label, from, to, mustFail, target = GEN, gate = [GEN, '--self-test']] of MUTANTS) {
  const dir = scratch()
  try {
    const path = join(dir, target)
    const text = readFileSync(path, 'utf8')
    const n = text.split(from).length - 1
    if (n !== 1) {
      console.log(`SIN PLANTAR  ${label}  (el texto ancla aparece ${n} veces)`)
      alive++
      continue
    }
    writeFileSync(path, text.replace(from, to))
    const r = run(gate, dir)
    const ok = r.code !== 0 && new RegExp(`FALLA\\s+${escape(mustFail)}`).test(r.out)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${label}`)
    if (!ok) {
      console.log(`        salio ${r.code}: ${r.out.trim().split('\n').filter((l) => l.startsWith('FALLA')).slice(0, 3).join(' | ') || r.out.trim().split('\n').slice(-2).join(' ')}`)
      alive++
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (alive > 0) {
  console.error(`\n${alive} mutantes vivos`)
  process.exit(1)
}
console.log(`\nlos ${MUTANTS.length} mutantes muertos, cada uno en una copia que se tira`)
