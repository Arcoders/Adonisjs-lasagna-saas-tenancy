import app from '@adonisjs/core/services/app'
import { TENANT_REPOSITORY } from '../types/contracts.js'
import { assertCoreAccessAllowed } from '../plugin/unpublished/plugin_core_access.js'
import type { TenantRepositoryContract, TenantMetadata } from '../types/contracts.js'

/**
 * Resolve the host's tenant repository from the container.
 *
 * ONE CAST, AND IT IS ON THE RESULT RATHER THAN ON THE KEY. The container cannot infer a return
 * type from a `Symbol` token, and `types/contracts.ts` keeps that symbol in a types-only module
 * on purpose (no runtime imports), so the lookup's result has to be named by hand. Funnelling
 * every lookup through here means that happens in exactly one place instead of 50+ call sites
 * repeating it.
 *
 * The frozen body cast twice, `make(key: any)` in this signature and `TENANT_REPOSITORY as any`
 * at the call, and the second one existed only because of the first: a parameter typed
 * `make(key: symbol)` accepts the symbol with no cast at all. Both the app container and an HTTP
 * context's request-scoped resolver satisfy that shape, which was measured by compiling each
 * against it rather than assumed, and a satellite reading this signature now learns which key
 * kind the resolver is asked for instead of reading `any`.
 *
 * That ~40-site funnel is also the core-access choke point: because untrusted
 * plugin code has no legitimate reason to reach the cross-tenant repository,
 * `assertCoreAccessAllowed` denies the lookup (and emits `guard.plugin_core_access`)
 * when untrusted plugin code is on the stack. Core and trusted plugins pass through
 * unchanged. Because every one of core's own callers routes through here, the gate
 * covers core's usage cleanly, but it is still only IN-PROCESS FRICTION, not a
 * boundary: `TENANT_REPOSITORY` is a global `Symbol.for`, so a plugin can reconstruct
 * the key and call `container.make` directly, reaching around this gate exactly as a
 * direct db import reaches around `resolveDatabase`. The hard boundary that actually
 * denies an untrusted write is the read-only Postgres role.
 *
 * Pass a request-scoped resolver when you already have one (e.g. an HTTP
 * controller's `ctx.containerResolver`); it defaults to the app container, which
 * is correct for the singleton `TENANT_REPOSITORY` binding.
 */
export async function resolveTenantRepository<TMeta extends object = TenantMetadata>(
  resolver: { make(key: symbol): Promise<unknown> } = app.container
): Promise<TenantRepositoryContract<TMeta>> {
  assertCoreAccessAllowed('tenant-repository')
  return (await resolver.make(TENANT_REPOSITORY)) as TenantRepositoryContract<TMeta>
}
