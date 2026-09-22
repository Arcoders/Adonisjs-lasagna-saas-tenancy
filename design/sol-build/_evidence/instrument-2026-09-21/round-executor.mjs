/**
 * The closing round's second lens: type what a person would type, from where they would type it,
 * and read what comes back. A refusal that names the wrong cause is the defect this commit exists
 * to repair, so this lens is aimed at the refusals it writes.
 */
import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

const ROOT = process.cwd()
const FROZEN = 'C:/multitenancy-package'

function run(argv, cwd = ROOT, env = {}) {
  try {
    const out = execFileSync(process.execPath, argv, {
      cwd,
      encoding: 'utf8',
      stdio: 'pipe',
      maxBuffer: 256 * 1024 * 1024,
      env: { ...process.env, ...env },
    })
    return { code: 0, out }
  } catch (e) {
    return { code: e.status ?? -1, out: `${e.stdout ?? ''}${e.stderr ?? ''}` }
  }
}

const show = (label, r) => {
  const first = r.out.trim().split('\n')[0] ?? ''
  console.log(`[exit ${String(r.code).padStart(2)}] ${label}\n          ${first.slice(0, 160)}`)
}

console.log('=== 1. lo que el escaner hace sin corpus, que es lo que un CI escribiria por error')
show('carry-surface.mjs (sin nada)', run(['design/sol-build/_evidence/carry-surface.mjs']))

console.log('\n=== 2. el parto sobre un censo que ya existe')
show('take-census carry-surface.mjs --corpus <frozen>', run(['design/sol-build/take-census.mjs', 'carry-surface.mjs', '--corpus', FROZEN]))

console.log('\n=== 3. desde otro directorio, que es el caso que el mensaje viejo diagnosticaba mal')
const sub = join(ROOT, 'design', 'sol-build')
show('take-census desde design/sol-build/', run([join(ROOT, 'design/sol-build/take-census.mjs'), 'carry-surface.mjs', '--corpus', FROZEN], sub))
show('carry-surface --print desde design/sol-build/', run([join(ROOT, 'design/sol-build/_evidence/carry-surface.mjs'), '--corpus', FROZEN, '--print'], sub))

console.log('\n=== 4. sin argumentos y con argumentos mal puestos')
show('take-census (sin nada)', run(['design/sol-build/take-census.mjs']))
show('take-census sin --corpus', run(['design/sol-build/take-census.mjs', 'carry-surface.mjs']))
show('take-census con el orden invertido', run(['design/sol-build/take-census.mjs', '--corpus', FROZEN, 'carry-surface.mjs']))
show('take-census con un escaner que no existe', run(['design/sol-build/take-census.mjs', 'nope.mjs', '--corpus', FROZEN]))

console.log('\n=== 5. --emit sobre un escaner CORPUS, que nunca deberia nacer nada')
show('test-audit.mjs --corpus <frozen> --print --emit', run(['design/sol-build/_evidence/test-audit.mjs', '--corpus', FROZEN, '--print', '--emit']))

console.log('\n=== 6. la variable de entorno, que es la otra via a un corpus')
show('carry-surface --print con SOL_EVIDENCE_CORPUS', run(['design/sol-build/_evidence/carry-surface.mjs', '--print'], ROOT, { SOL_EVIDENCE_CORPUS: FROZEN }))

console.log('\n=== 7. un corpus que no es el arbol congelado')
const fake = mkdtempSync(join(tmpdir(), 'fake-corpus-'))
mkdirSync(join(fake, 'packages/core/src'), { recursive: true })
writeFileSync(join(fake, 'packages/core/package.json'), '{ "exports": { ".": "./build/src/index.js" } }\n')
writeFileSync(join(fake, 'packages/core/src/index.ts'), 'export const x = 1\n')
show('carry-surface --print contra un corpus ajeno', run(['design/sol-build/_evidence/carry-surface.mjs', '--corpus', fake, '--print']))
show('take-census contra un corpus ajeno', run(['design/sol-build/take-census.mjs', 'carry-surface.mjs', '--corpus', fake]))
rmSync(fake, { recursive: true, force: true })

console.log('\n=== 8. el censo borrado: lo que ve quien no tiene el arbol congelado')
const clone = mkdtempSync(join(tmpdir(), 'clone-'))
for (const d of ['design', 'scripts']) {
  execFileSync('cmd', ['/c', 'xcopy', '/E', '/I', '/Q', '/Y', join(ROOT, d).replace(/\//g, '\\'), join(clone, d).replace(/\//g, '\\')], { stdio: 'pipe' })
}
rmSync(join(clone, 'design/sol-build/_evidence/carry-surface.json'))
show('carry-surface --print con el censo ausente', run(['design/sol-build/_evidence/carry-surface.mjs', '--corpus', FROZEN, '--print'], clone))
show('check-evidence-corpus con el censo ausente', run(['design/sol-build/check-evidence-corpus.mjs'], clone))
show('build-carry-manifest con el censo ausente', run(['design/sol-build/build-carry-manifest.mjs', '--check'], clone))
const born = run(['design/sol-build/take-census.mjs', 'carry-surface.mjs', '--corpus', FROZEN], clone)
show('take-census con el censo ausente', born)
if (born.code === 0) {
  const a = readFileSync(join(ROOT, 'design/sol-build/_evidence/carry-surface.json'))
  const b = readFileSync(join(clone, 'design/sol-build/_evidence/carry-surface.json'))
  console.log(`          re-nacido identico al commiteado: ${a.equals(b)}`)
}
rmSync(clone, { recursive: true, force: true })
