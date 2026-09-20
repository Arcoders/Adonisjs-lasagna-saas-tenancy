/**
 * How many backoffice-model access sites the cross-tenant guard cannot see.
 *
 * `scripts/check-backoffice-isolation.mjs` builds ONE regex,
 * `\b(<models>)\.query\(`, so every other Lucid entry point onto the same
 * shared-schema table is invisible to it. This counts the reachable set the
 * same way the guard discovers its models, then splits it by method.
 *
 * Run: node design/sol-build/_evidence/backoffice-reach.mjs
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join, sep } from 'node:path'
import { declareCorpus, assertWalked, CORPUS } from './corpus.mjs'

declareCorpus({
  script: 'backoffice-reach.mjs',
  kind: CORPUS,
  reads: ['packages', 'examples/api', 'apps/rental'],
})

const posix = (p) => p.split(sep).join('/')

/**
 * Model class names declared as backoffice models, discovered from source, and
 * split by whether the table actually has a tenant column.
 *
 * The guard cannot demand a `tenant_id` filter on a table that has no
 * `tenant_id`. `TenantWebhookDelivery` is scoped through its parent webhook and
 * carries no column of its own, so counting its two `create()` sites as
 * unscoped overstates the gap. That distinction is the whole subject of
 * invariant I1 in `06-isolation.md`, so it has to be measured, not assumed.
 */
function discoverModels() {
  const scoped = new Set()
  const unscoped = new Set()
  const walk = (d) => {
    for (const e of readdirSync(d)) {
      if (['node_modules', 'build', '.git', 'coverage'].includes(e)) continue
      const p = join(d, e)
      if (statSync(p).isDirectory()) walk(p)
      else if (/\.ts$/.test(e)) {
        const src = readFileSync(p, 'utf8')
        if (!/extends\s+BackofficeBaseModel/.test(src)) continue
        const hasTenantId = /declare\s+tenantId\b/.test(src) || /columnName:\s*'tenant_id'/.test(src)
        for (const m of src.matchAll(/class\s+([A-Za-z_$][\w$]*)\s+extends\s+BackofficeBaseModel/g)) {
          ;(hasTenantId ? scoped : unscoped).add(m[1])
        }
      }
    }
  }
  walk('packages')
  return { scoped: [...scoped].sort(), unscoped: [...unscoped].sort() }
}

const { scoped: SCOPED_MODELS, unscoped: UNSCOPED_MODELS } = discoverModels()
const MODELS = [...SCOPED_MODELS, ...UNSCOPED_MODELS].sort()
assertWalked(MODELS.length, 'backoffice models', 'backoffice-reach.mjs')
// Every Lucid static that reaches a row, not only `.query(`.
const METHODS = [
  'query',
  'find',
  'findOrFail',
  'findBy',
  'findByOrFail',
  'findMany',
  'first',
  'firstOrFail',
  'all',
  'create',
  'createMany',
  'updateOrCreate',
  'updateOrCreateMany',
  'firstOrCreate',
  'fetchOrCreateMany',
  'truncate',
]
const RE = new RegExp(`\\b(${MODELS.join('|')})\\.(${METHODS.join('|')})\\(`, 'g')
const SCOPE_RE = /tenant_?id/i
const EXEMPT_RE = /backoffice-scope-exempt/

const hits = []
const walk = (d) => {
  for (const e of readdirSync(d)) {
    if (['node_modules', 'build', '.git', 'coverage'].includes(e)) continue
    const p = join(d, e)
    if (statSync(p).isDirectory()) walk(p)
    else if (/\.ts$/.test(e) && !/[\\/]models[\\/]/.test(p)) {
      const lines = readFileSync(p, 'utf8').split('\n')
      for (let i = 0; i < lines.length; i++) {
        RE.lastIndex = 0
        let m
        while ((m = RE.exec(lines[i]))) {
          const stmt = lines.slice(i, Math.min(lines.length, i + 6)).join('\n')
          const marker = lines.slice(Math.max(0, i - 1), Math.min(lines.length, i + 6)).join('\n')
          hits.push({
            file: posix(p),
            line: i + 1,
            model: m[1],
            method: m[2],
            scoped: SCOPE_RE.test(stmt),
            exempt: EXEMPT_RE.test(marker),
            seenByGuard: m[2] === 'query',
            isTest: /\/tests?\//.test(posix(p)),
          })
        }
      }
    }
  }
}
walk('packages')
walk('examples/api')
walk('apps/rental')

const src = hits.filter((h) => !h.isTest)
const byMethod = new Map()
for (const h of src) byMethod.set(h.method, (byMethod.get(h.method) ?? 0) + 1)

console.log(`modelos backoffice descubiertos: ${MODELS.length}`)
console.log(`sitios de acceso en producción: ${src.length}\n`)
console.log('método               sitios  ¿lo ve el guard?')
for (const [meth, n] of [...byMethod].sort((a, b) => b[1] - a[1])) {
  console.log(`${(meth + ' '.repeat(20)).slice(0, 20)} ${String(n).padStart(6)}  ${meth === 'query' ? 'sí' : 'NO'}`)
}

const SCOPABLE = new Set(SCOPED_MODELS)
const blind = src.filter((h) => !h.seenByGuard)
const blindUnscoped = blind.filter((h) => !h.scoped && !h.exempt)
const reachable = blindUnscoped.filter((h) => SCOPABLE.has(h.model))
const structural = blindUnscoped.filter((h) => !SCOPABLE.has(h.model))

console.log(`\nmodelos con columna de tenant: ${SCOPED_MODELS.length}`)
console.log(`modelos sin columna de tenant: ${UNSCOPED_MODELS.length} (${UNSCOPED_MODELS.join(', ')})`)
console.log(`\ninvisibles al guard: ${blind.length}`)
console.log(`invisibles Y sin filtro ni exención: ${blindUnscoped.length}`)
console.log(`  de los cuales sobre una tabla QUE SÍ tiene tenant_id: ${reachable.length}`)
console.log(`  sobre una tabla sin columna de tenant (el guard no puede exigir nada): ${structural.length}`)
console.log('\nlos alcanzables:')
for (const h of reachable.slice(0, 40)) {
  console.log(`  ${h.file}:${h.line}  ${h.model}.${h.method}()`)
}
if (reachable.length > 40) console.log(`  y ${reachable.length - 40} más`)
