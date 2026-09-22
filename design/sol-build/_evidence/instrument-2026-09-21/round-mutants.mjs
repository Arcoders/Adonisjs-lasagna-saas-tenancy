/**
 * The closing round's first lens: plant a defect in each mechanism this commit writes and require
 * the gate that claims to hold it to go red. A gate nobody has watched fail is not a gate.
 *
 * Every mutation happens in a scratch copy of `design/`, never in the repository.
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()

function run(argv, cwd) {
  try {
    const out = execFileSync(process.execPath, argv, { cwd, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 })
    return { code: 0, out }
  } catch (e) {
    return { code: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

/** A scratch tree holding `design/` and `scripts/`, which is what every design gate reads. */
function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'round-'))
  cpSync(join(ROOT, 'design'), join(dir, 'design'), { recursive: true })
  cpSync(join(ROOT, 'scripts'), join(dir, 'scripts'), { recursive: true })
  // CLAUDE.md is cited from seven files of the bundle and rule 4d resolves it against the
  // repository root, so a copy without it reddens the null run on a defect that is the copy's.
  if (existsSync(join(ROOT, 'CLAUDE.md'))) cpSync(join(ROOT, 'CLAUDE.md'), join(dir, 'CLAUDE.md'))
  return dir
}

const MUTANTS = [
  // --- build-carry-manifest.mjs, the generator's own rules
  ['el techo sin fila deja de mirar hacia arriba', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('  if (unrowed > ceiling) {', '  if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['el techo sin fila deja de mirar hacia abajo, que es lo que lo hace encoger', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('  if (unrowed < ceiling) {', '  if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['el conjunto cerrado de veredictos se abre', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('if (!VERDICTS.includes(verdict)) {', 'if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['la colision de dos ficheros en un destino deja de reportarse', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('      if (claimed.has(to)) {', '      if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['el choque con anchor-debt.json deja de reportarse', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('      if (wave !== undefined && wave !== CARRY_WAVE) {', '      if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['la contradiccion con CROSSWALK.md deja de reportarse', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('      if (says.size > 0 && !says.has(entry)) {', '      if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['el suelo de entradas de 03-abi.md se desarma', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('  if (entries.length < entryFloor) {', '  if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['una fila que nombra un fichero fuera del censo deja de reportarse', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('    if (!known.has(path)) {', '    if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['un destino fuera de packages/sol/ deja de reportarse', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace("      } else if (!to.startsWith(DESTINATION_ROOT)) {", '      } else if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],

  // --- the generator's --check, judged by the gate over generators
  ['el generador escribe con --check en vez de comparar', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace("    if (process.argv.includes('--check')) {", '    if (false) {'),
    ['design/sol-build/check-generators-honour-check.mjs']],

  // --- the table itself
  ['la tabla generada se edita a mano', 'design/sol-build/CARRY-MANIFEST.md',
    (s) => s.replace('| 368 |', '| 999 |'),
    ['design/sol-build/build-carry-manifest.mjs', '--check']],
  ['la cifra del README se queda atras', 'design/sol-build/README.md',
    (s) => s.replace('The 368 files of the package frozen', 'The 369 files of the package frozen'),
    ['design/sol-build/check-readme-counts.mjs']],
  ['la cifra sin fila del README se queda atras', 'design/sol-build/README.md',
    (s) => s.replace('368 have no row today', '360 have no row today'),
    ['design/sol-build/check-readme-counts.mjs']],

  // --- carry-surface.mjs, the census scanner
  ['el escaner del censo pierde su suelo de sujeto', 'design/sol-build/_evidence/carry-surface.mjs',
    (s) => s.replace("assertWalked(subject.length, `carriable files under ${CORE}`, 'carry-surface.mjs')",
                     "assertWalked(1, `carriable files under ${CORE}`, 'carry-surface.mjs')"),
    ['design/sol-build/check-evidence-corpus.mjs']],
  ['el escaner del censo deja de declarar su fixture', 'design/sol-build/_evidence/carry-surface.mjs',
    (s) => s.replace("  fixture: 'carry-surface.fixture.json',", ''),
    ['design/sol-build/check-evidence-corpus.mjs']],
  ['el censo commiteado se vacia a dos bytes', 'design/sol-build/_evidence/carry-surface.json',
    () => '{}',
    ['design/sol-build/check-evidence-corpus.mjs']],
  ['el escaner del censo importa un escritor', 'design/sol-build/_evidence/carry-surface.mjs',
    (s) => s.replace("import { readdirSync, readFileSync, existsSync } from 'node:fs'",
                     "import { readdirSync, readFileSync, existsSync, writeFileSync } from 'node:fs'"),
    ['design/sol-build/check-evidence-corpus.mjs']],

  // --- the fence's birth
  ['la valla deja nacer un censo que ya existe', 'design/sol-build/_evidence/corpus.mjs',
    (s) => s.replace('      if (emit && born) {', '      if (false) {'),
    ['design/sol-build/check-evidence-corpus.mjs']],
  ['la valla deja nacer un censo que ya existe (visto por take-census)', 'design/sol-build/_evidence/corpus.mjs',
    (s) => s.replace('      if (emit && born) {', '      if (false) {'),
    ['design/sol-build/take-census.mjs', '--self-test']],
  ['el parto se escribe sin comprobar el digest', 'design/sol-build/take-census.mjs',
    (s) => s.replace('  if (bytes !== Number(header[2]) || sha !== header[3]) {', '  if (false) {'),
    ['design/sol-build/take-census.mjs', '--self-test']],
  ['la herramienta escribe fuera de _evidence/', 'design/sol-build/take-census.mjs',
    (s) => s.replace('  if (at !== inside && !at.startsWith(inside + sep)) {', '  if (false) {'),
    ['design/sol-build/take-census.mjs', '--self-test']],

  // --- floors that only shrink
  ['se borra un escaner y el suelo no se mueve', 'design/sol-build/_evidence/carry-surface.mjs',
    null,
    ['design/sol-build/check-evidence-corpus.mjs'], 'delete'],

  // --- check-crossrefs rule 4d
  ['la regla 4d se desarma', 'design/sol-build/check-crossrefs.mjs',
    (s) => s.replace('      const isRecord = RECORD_FILE.test(span)', '      const isRecord = true'),
    ['design/sol-build/check-crossrefs.mjs', '--self-test']],
  ['una cita a la tabla generada se escribe mal', 'design/sol-build/README.md',
    (s) => s.replace('| `CARRY-MANIFEST.md` |', '| `CARRY-MANIFESTO.md` |'),
    ['design/sol-build/check-crossrefs.mjs']],

  // --- the rules the round itself added
  ['el suelo de CROSSWALK.md se desarma, que dejaria la comprobacion cruzada inerte', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('  if (placed.size < crosswalkFloor) {', '  if (false) {'),
    ['design/sol-build/build-carry-manifest.mjs', '--self-test']],
  ['la valla vuelve a aceptar --print y --emit en un scanner que no es historical', 'design/sol-build/_evidence/corpus.mjs',
    (s) => s.replace('  if (spec.kind !== HISTORICAL && (printOnly || emit)) {', '  if (false) {'),
    ['design/sol-build/check-evidence-corpus.mjs', '--self-test']],
  ['la linea de comandos de take-census vuelve a saltarse el escaner', 'design/sol-build/take-census.mjs',
    (s) => s.replace('  const valueAt = flag >= 0 ? flag + 1 : -1', '  const valueAt = flag + 1'),
    ['design/sol-build/take-census.mjs', '--self-test']],
  ['el generador vuelve a morir con ENOENT en vez de negarse', 'design/sol-build/build-carry-manifest.mjs',
    (s) => s.replace('  if (existsSync(path)) return readFileSync(path, \'utf8\')', '  return readFileSync(path, \'utf8\')'),
    ['design/sol-build/build-carry-manifest.mjs', '--check'], 'no-census'],
  ['se borra la llamada a la regla 10 y el contador no lo nota', 'design/sol-build/check-evidence-corpus.mjs',
    (s) => s.replace('      violations.push(...emitIsRefused(dir, name, declared, cwd))\n      emitted++\n', ''),
    ['design/sol-build/check-evidence-corpus.mjs']],

  // --- the shared constant
  ['la tabla nueva sale del conjunto NOT_A_RECORD', 'design/sol-build/bundle-files.mjs',
    (s) => s.replace("  'CARRY-MANIFEST.md',\n", ''),
    ['design/sol-build/check-record-closing-round.mjs']],
]

let red = 0
let green = 0
for (const [label, file, patch, argv, mode] of MUTANTS) {
  const dir = scratch()
  const at = join(dir, file)
  try {
    if (mode === 'no-census') {
      const before = readFileSync(at, 'utf8')
      const after = patch(before)
      if (after === before) {
        console.log(`NO PLANTADO  ${label}`)
        continue
      }
      writeFileSync(at, after)
      rmSync(join(dir, 'design/sol-build/_evidence/carry-surface.json'))
    } else if (mode === 'delete') {
      rmSync(at)
      rmSync(join(dir, 'design/sol-build/_evidence/carry-surface.json'))
      rmSync(join(dir, 'design/sol-build/_evidence/carry-surface.fixture.json'))
    } else {
      const before = readFileSync(at, 'utf8')
      const after = patch(before)
      if (after === before) {
        console.log(`NO PLANTADO  ${label}`)
        continue
      }
      writeFileSync(at, after)
    }
    const r = run(argv, dir)
    if (r.code !== 0) {
      red++
      console.log(`ROJO   ${label}`)
    } else {
      green++
      console.log(`VERDE  ${label}   <-- EL MUTANTE SOBREVIVE`)
    }
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

// The null run: the real tree, unpatched, has to be green or every red above is the copy.
const dir = scratch()
const nulls = [
  ['design/sol-build/build-carry-manifest.mjs', '--self-test'],
  ['design/sol-build/build-carry-manifest.mjs', '--check'],
  ['design/sol-build/check-evidence-corpus.mjs'],
  ['design/sol-build/check-crossrefs.mjs'],
  ['design/sol-build/check-readme-counts.mjs'],
  ['design/sol-build/check-record-closing-round.mjs'],
  ['design/sol-build/take-census.mjs', '--self-test'],
  ['design/sol-build/check-generators-honour-check.mjs'],
]
let nullBad = 0
for (const argv of nulls) {
  const r = run(argv, dir)
  if (r.code !== 0) {
    nullBad++
    console.log(`MUTANTE NULO ROJO  ${argv.join(' ')}\n${r.out.split('\n').slice(-6).join('\n')}`)
  }
}
rmSync(dir, { recursive: true, force: true })

console.log(`\nmutantes: ${red + green}   rojos: ${red}   SUPERVIVIENTES: ${green}   nulos rojos: ${nullBad}`)
process.exitCode = green > 0 || nullBad > 0 ? 1 : 0
