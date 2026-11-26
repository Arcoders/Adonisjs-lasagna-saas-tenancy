import PluginException from './plugin_exception.js'

/**
 * Thrown when plugin code whose capability denies host singletons reaches for one it is not allowed
 * to touch: the host tenant repository, which is cross-tenant enumeration and mutation, reached
 * through the sanctioned core-access funnel `resolveTenantRepository`. A 403: the plugin is
 * authenticated (installed) but not authorized for core access.
 *
 * ONE FUNNEL AND NOT TWO. This sentence named `resolveDatabase` beside it from the carry until
 * PLT-01, and no such accessor exists in sol: the frozen core's shared-db handle departed with the
 * modules that reached it, so the name in the list was a surface a reader could look for and never
 * find. `plugin_core_access.ts` carries the same correction, because the same claim was in both.
 *
 * READ HONESTLY: this is IN-PROCESS FRICTION, not a hard boundary. It raises
 * the cost of a careless or opportunistic reach, but a plugin that imports the db
 * service or the repository symbol directly bypasses it. The real, Postgres-enforced
 * containment is the read-only role that denies a write regardless of which JS
 * path the query took. See `.github/SECURITY.md`.
 */
export default class UnauthorizedCoreAccessException extends PluginException {
  static status = 403
  static code = 'E_UNAUTHORIZED_CORE_ACCESS'
}

export { UnauthorizedCoreAccessException }
