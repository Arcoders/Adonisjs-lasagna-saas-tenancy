#!/usr/bin/env node
/**
 * Plants the defects the crosswalk repairs of 2026-09-29 exist to catch, and asserts the run goes red for
 * each. `HARDENING-2026-09-29-crosswalk-destinations.md` is the record that cites it.
 *
 * EVERY MUTANT RUNS IN A FRESH SCRATCH COPY OF `design/`, never in the repository, which is the shape
 * `_evidence/instrument-2026-09-21/round-mutants.mjs` already had. The first version of this harness
 * planted in the live tree and restored afterwards, with a guard that refused to write a file back unless
 * it still held what was planted. The closing round of 2026-09-29 broke it twice without touching the
 * guard: killed after its first plant, it left `build-crosswalk.mjs` placing a symbol at `/internal`; and a
 * mutant whose regeneration exits non-zero left `CROSSWALK.md` rewritten, because the table was added to
 * the restore list only after a regeneration that succeeded. A copy that is thrown away needs no restore.
 *
 * WHY EACH ONE. The first is the defect as `83c0e1a` committed it, planted in the owner map and
 * regenerated, because the rule reads the rendered table and a mutant that leaves the table as it was
 * tests nothing. The last is the closing round's reproduction of the same defect by another door: a
 * table of deleted entries in `03-abi.md` that the entry reader took for entries. Between them, the two
 * forms of a MAP row the decision order never reads, an empty placement the reader could not parse,
 * the empty token for a deep consumer, and the three halves of the entry and crosswalk counts.
 *
 * Run: node design/sol-build/_evidence/hardening-2026-09-29/mutate-crosswalk-destinations.mjs
 */
import { cpSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const XWALK_GEN = 'design/sol-build/build-crosswalk.mjs'
const MANIFEST_GEN = 'design/sol-build/build-carry-manifest.mjs'
const ABI = 'design/sol-build/03-abi.md'

function run(argv, cwd) {
  try {
    return { code: 0, out: execFileSync(process.execPath, argv, { cwd, encoding: 'utf8', stdio: 'pipe', maxBuffer: 64 * 1024 * 1024 }) }
  } catch (e) {
    return { code: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

function scratch() {
  const dir = mkdtempSync(join(tmpdir(), 'xwalk-dest-'))
  cpSync(join(ROOT, 'design'), join(dir, 'design'), { recursive: true })
  if (existsSync(join(ROOT, 'CLAUDE.md'))) cpSync(join(ROOT, 'CLAUDE.md'), join(dir, 'CLAUDE.md'))
  return dir
}

/** Replaces one exact anchor in a file of the copy, or reports that the anchor is gone. */
function plant(dir, file, from, to) {
  const path = join(dir, file)
  const text = readFileSync(path, 'utf8')
  const n = text.split(from).length - 1
  if (n !== 1) return `el texto ancla aparece ${n} veces en ${file}`
  writeFileSync(path, text.replace(from, to))
  return null
}

const MUTANTS = [
  {
    label: 'un simbolo colocado en /internal, regenerado, pone roja la comprobacion del manifiesto',
    plants: [[XWALK_GEN, "  createResolverStateBaseline: '/testing',\n", "  createResolverStateBaseline: '/internal',\n"]],
    regenerate: true,
    gate: [MANIFEST_GEN, '--check'],
    expect: /places symbols at \/internal, which is not an entry point/,
  },
  {
    label: 'una linea de MAP para un simbolo retenido no la lee nadie, y falla',
    plants: [[XWALK_GEN, "  CustomDomainMiddleware: '/middleware',\n", "  CustomDomainMiddleware: '/middleware',\n  HeaderResolver: '/sdk',\n"]],
    gate: [XWALK_GEN, '--check'],
    expect: /MAP places HeaderResolver, which is also decided by LEAVING or WITHHELD/,
  },
  {
    label: 'una linea de MAP para un simbolo que se va con un satelite no la lee nadie, y falla',
    plants: [[XWALK_GEN, "  CustomDomainMiddleware: '/middleware',\n", "  CustomDomainMiddleware: '/middleware',\n  QuotaService: '/metering',\n"]],
    gate: [XWALK_GEN, '--check'],
    expect: /MAP places QuotaService, which is also decided by LEAVING or WITHHELD/,
  },
  {
    label: 'el nombre desnudo de un simbolo retenido como default:X tambien se ve, que es la media publicacion',
    plants: [[XWALK_GEN, "  CustomDomainMiddleware: '/middleware',\n", "  CustomDomainMiddleware: '/middleware',\n  TenantAdapter: '/isolation',\n"]],
    gate: [XWALK_GEN, '--check'],
    expect: /MAP places TenantAdapter, which is also decided by LEAVING or WITHHELD/,
  },
  {
    label: 'un par de renombre con la entrada vacia es un simbolo sin colocar, no una fila que nadie lee',
    plants: [[XWALK_GEN, "  createResolverStateBaseline: '/testing',\n", "  createResolverStateBaseline: ['', 'resolverBaseline'],\n"]],
    gate: [XWALK_GEN],
    expect: /symbols are placed by nothing/,
  },
  {
    label: 'la ausencia de subpath vuelta a pintar como token vacio pone rojo --check',
    plants: [[XWALK_GEN, '  e.from.add(r.subpath ?? DEEP)\n', '  e.from.add(r.subpath)\n']],
    gate: [XWALK_GEN, '--check'],
    expect: /CROSSWALK\.md does not match its sources/,
  },
  {
    label: 'el lector de entradas vuelve a leer todo el documento, y su propio caso lo caza',
    plants: [[MANIFEST_GEN, '  if (header < 0) return out\n', '  if (header < 0) return out\n  for (const m of abi.matchAll(/^\\|\\s*`(\\.|\\/[a-z0-9_/-]+)`\\s*\\|/gm)) if (!out.includes(m[1])) out.push(m[1])\n  return out\n']],
    gate: [MANIFEST_GEN, '--self-test'],
    expect: /FALLA\s+una tabla de entradas borradas en otra parte de 03-abi\.md no se lee como entradas/,
  },
  {
    label: 'la mitad del punto se cae del filtro, y un destino ./x escapa entre las dos mitades',
    plants: [[MANIFEST_GEN, "filter((d) => d.startsWith('.') || d.startsWith('/'))", "filter((d) => d.startsWith('/'))"]],
    gate: [MANIFEST_GEN, '--self-test'],
    expect: /FALLA\s+un destino que empieza por punto y no es la entrada raiz falla/,
  },
  {
    label: 'la cuenta de entradas vuelve a ser un suelo, y una entrada de mas deja de verse',
    plants: [[MANIFEST_GEN, '  if (entries.length !== entryFloor) {', '  if (entries.length < entryFloor) {']],
    gate: [MANIFEST_GEN, '--self-test'],
    expect: /FALLA\s+una entrada de mas es tan roja como una de menos/,
  },
  {
    label: 'la cuenta de CROSSWALK.md vuelve a ser un suelo, y una fila de mas deja de verse',
    plants: [[MANIFEST_GEN, '  if (placed.size !== crosswalkFloor) {', '  if (placed.size < crosswalkFloor) {']],
    gate: [MANIFEST_GEN, '--self-test'],
    expect: /FALLA\s+un CROSSWALK\.md con una fila de mas que la cuenta declarada es rojo/,
  },
  {
    label: 'la reproduccion de la ronda: una tabla de entradas borradas y /internal regenerado, rojo',
    plants: [
      [ABI, '**`/internal` is deleted.**', '| Deleted entry | Where its symbols go |\n|---|---|\n| `/internal` | gone |\n\n**`/internal` is deleted.**'],
      [XWALK_GEN, "  createResolverStateBaseline: '/testing',\n", "  createResolverStateBaseline: '/internal',\n"],
    ],
    regenerate: true,
    gate: [MANIFEST_GEN, '--check'],
    expect: /places symbols at \/internal, which is not an entry point/,
  },
]

const nullDir = scratch()
const nulls = [run([XWALK_GEN, '--check'], nullDir), run([MANIFEST_GEN, '--check'], nullDir), run([MANIFEST_GEN, '--self-test'], nullDir)]
rmSync(nullDir, { recursive: true, force: true })
console.log(`mutante nulo: ${nulls.every((r) => r.code === 0) ? 'VERDE' : 'ROJO'}`)
if (nulls.some((r) => r.code !== 0)) {
  console.error('la corrida sin tocar no esta verde, asi que nada de lo de abajo significa algo')
  for (const r of nulls) if (r.code !== 0) console.error(r.out.trim().split('\n').slice(-3).join('\n'))
  process.exit(1)
}

let alive = 0
for (const m of MUTANTS) {
  const dir = scratch()
  try {
    const missing = m.plants.map(([file, from, to]) => plant(dir, file, from, to)).find(Boolean)
    if (missing) {
      console.log(`SIN PLANTAR  ${m.label}  (${missing})`)
      alive++
      continue
    }
    if (m.regenerate) {
      const g = run([XWALK_GEN], dir)
      if (g.code !== 0) {
        console.log(`FALLA  ${m.label}  (la regeneracion no corrio: ${g.out.trim().split('\n').pop()})`)
        alive++
        continue
      }
    }
    const r = run(m.gate, dir)
    const ok = r.code !== 0 && m.expect.test(r.out)
    console.log(`${ok ? 'ok  ' : 'FALLA'}  ${m.label}`)
    console.log(`        salio ${r.code}${ok ? '' : `: ${r.out.trim().split('\n').slice(-2).join(' ')}`}`)
    if (!ok) alive++
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

if (alive > 0) {
  console.error(`\n${alive} mutantes vivos`)
  process.exit(1)
}
console.log(`\nlos ${MUTANTS.length} mutantes muertos, cada uno en una copia que se tira`)
