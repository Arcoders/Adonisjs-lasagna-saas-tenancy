import app from '@adonisjs/core/services/app'
import TenantLogContext from './tenant_log_context.js'

/**
 * THE LOGGER SERVICE IS REACHED LAZILY AND THAT IS WHAT MAKES THIS ENTRY IMPORTABLE. The frozen body
 * imported `@adonisjs/core/services/logger` at the top, and that module's own body runs
 * `await app.booted(...)`, so loading it in a process with no app throws
 * `Cannot read properties of undefined (reading 'booted')`. This file is reached by `export *` from
 * `src/observability/index.ts`, so the throw was not this module's alone: it was the whole
 * `/observability` ENTRY, for any importer outside a booted app.
 *
 * NOBODY HIT IT UNTIL THE AI SATELLITE WAS CARRIED, and the reason is worth keeping. sol's own specs
 * import by relative source path, `../../src/observability/...`, which never walks the barrel. A
 * satellite imports the published ENTRY, `@adonisjs-lasagna/sol/observability`, and that resolves to
 * the barrel: the AI's unit runner died during spec collection, before a single test, with a stack
 * that named only the logger service. This is EGR-06's class, the same one
 * `isolation/unpublished/orphaned_schema_report.ts` already carries a note about, and the repair is
 * the shape four other modules of this package already use for exactly this import.
 *
 * `app` stays at the top on purpose: that service's module body binds nothing and reads nothing, so
 * it loads in a bare process. The one that cannot is the logger.
 */
const lazyLogger = () => import('@adonisjs/core/services/logger').then((m) => m.default)

/**
 * Returns the AdonisJS root logger wrapped with the active tenant context
 * (if any). Inside an HTTP request handled by `TenantGuardMiddleware` or a
 * tenant queue job, log lines automatically carry `{ tenantId }`.
 *
 * Outside any tenant context, this returns the plain root logger.
 */
export async function tenantLogger() {
  const ctx = await app.container.make(TenantLogContext)
  return ctx.bind(await lazyLogger())
}
