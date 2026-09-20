/**
 * Which backoffice models are tenant-scoped, and which are not.
 *
 * The cross-tenant guard treats every model extending `BackofficeBaseModel`
 * the same, so it cannot distinguish "this query forgot its tenant filter"
 * from "this table has no tenant column". That distinction is what
 * `06-isolation.md` turns into a type, so it has to be measured first.
 *
 * Run: node design/sol-build/_evidence/backoffice-models.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({ script: 'backoffice-models.mjs', kind: CORPUS, reads: ['packages'] })

const posix = (p) => p.split(sep).join('/')

function walk(dir, out = []) {
  for (const e of readdirSync(dir)) {
    if (['node_modules', 'build', '.git', 'coverage'].includes(e)) continue
    const p = join(dir, e)
    if (statSync(p).isDirectory()) walk(p, out)
    else if (/\.ts$/.test(e)) out.push(posix(p))
  }
  return out
}

const sources = walk('packages')

const rows = []
for (const f of sources) {
  const src = readFileSync(f, 'utf8')
  const m = src.match(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+BackofficeBaseModel/)
  if (!m) continue
  // A tenant scope column is declared as a Lucid column named tenantId, or a
  // columnName mapping onto tenant_id.
  const hasTenantId = /declare\s+tenantId\b/.test(src) || /columnName:\s*'tenant_id'/.test(src)
  const tableName = src.match(/static\s+table\s*=\s*'([^']+)'/)?.[1] ?? '(derived)'
  rows.push({ model: m[1], file: f, table: tableName, tenantScoped: hasTenantId })
}

assertWalked(rows.length, 'backoffice models', 'backoffice-models.mjs')

rows.sort((a, b) => Number(b.tenantScoped) - Number(a.tenantScoped) || a.model.localeCompare(b.model))

const scoped = rows.filter((r) => r.tenantScoped)
const unscoped = rows.filter((r) => !r.tenantScoped)

console.log(`modelos backoffice: ${rows.length}`)
console.log(`  con columna de tenant: ${scoped.length}`)
console.log(`  sin columna de tenant: ${unscoped.length}\n`)

console.log('CON columna de tenant (el guard debería exigir el filtro):')
for (const r of scoped) console.log(`  ${(r.model + ' '.repeat(28)).slice(0, 28)} ${r.table}`)
console.log('\nSIN columna de tenant (el guard no puede exigir nada):')
for (const r of unscoped) console.log(`  ${(r.model + ' '.repeat(28)).slice(0, 28)} ${r.table}  ${r.file}`)
