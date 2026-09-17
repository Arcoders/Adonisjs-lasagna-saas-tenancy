// For every GET route the old admin mounts, does its handler write an audit row?
// Measured against C:\multitenancy-package at e861abd.
import { readFileSync } from 'node:fs'

const ROOT = 'C:/multitenancy-package/packages/admin/src'
const routes = readFileSync(`${ROOT}/routes.ts`, 'utf8')

// `const c = new AdminController()` and friends, so a route's receiver maps to its class.
const classOf = {}
for (const m of routes.matchAll(/const (\w+) = new (\w+)\(\)/g)) classOf[m[1]] = m[2]
const fileOf = {
  AdminController: 'admin_controller.ts',
  AuditLogsController: 'controllers/audit_logs_controller.ts',
  WebhooksController: 'controllers/webhooks_controller.ts',
  FeatureFlagsController: 'controllers/feature_flags_controller.ts',
  BrandingController: 'controllers/branding_controller.ts',
  SsoController: 'controllers/sso_controller.ts',
  MetricsController: 'controllers/metrics_controller.ts',
  QuotasController: 'controllers/quotas_controller.ts',
  AdminActionsController: 'controllers/admin_actions_controller.ts',
}

// The body of `async <method>(` up to the next class member at the same indentation.
function body(file, method) {
  const lines = readFileSync(`${ROOT}/${file}`, 'utf8').split('\n')
  const start = lines.findIndex((l) => l.startsWith(`  async ${method}(`) || l.startsWith(`  ${method}(`))
  if (start < 0) return null
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^ {2}(async |static |get |[A-Za-z#_]+\()/.test(lines[i]) || /^\}/.test(lines[i])) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join('\n')
}

// Corrected 2026-09-16 after panel 1: the first version counted every matched route as "resolved",
// including the two whose controller the script could not map, so its summary said 14 where it had
// resolved 12. The three counts are now separate.
let matched = 0
let resolved = 0
let audited = 0
for (const m of routes.matchAll(/router\.get\('([^']+)',\s*\(ctx\) => (\w+)\.(\w+)\(ctx\)/g)) {
  const [, path, receiver, method] = m
  const cls = classOf[receiver]
  const file = fileOf[cls]
  const b = file ? body(file, method) : null
  const writes = b === null ? 'UNRESOLVED' : /auditAdminAction\(/.test(b)
  matched++
  if (b !== null) resolved++
  if (writes === true) audited++
  console.log(`GET ${path.padEnd(46)} ${cls}.${method}: writes an audit row = ${writes}`)
}
console.log(`GET handlers matched: ${matched}; resolved by this script: ${resolved}; of the resolved, writing an audit row: ${audited}`)
console.log('(the two documentation routes, /openapi.json and /docs, are inline closures and serve no tenant data)')
