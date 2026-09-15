/** authorizer_registry.ts:147 rewritten to fill CTR-05's seam with the capability ON the run. */
import type { AuthorizerDecision } from '@old-core/services/authorizer_registry.js'
import type { PluginName } from '@old-core/sdk/brands.js'
import type { WriteHandle } from '../shared/services_internal.js'
import type { TenantAuthorizerEntryV2, Ctx, Tenant } from '../shared/plugin_surface.js'
import { runExtension } from './run_extension.js'

export async function authorizeOneB(
  entry: TenantAuthorizerEntryV2,
  owner: PluginName,
  trusted: ReadonlySet<PluginName>,
  handle: WriteHandle,
  ctx: Ctx,
  tenant: Tenant,
  deadlineMs: number
): Promise<AuthorizerDecision> {
  return runExtension(
    async (run) => run.complete(await entry.authorize(ctx, tenant, run.caps)),
    {
      label: `authorizer:${entry.name}`,
      timeoutMs: deadlineMs,
      plugin: owner,
      trust: trusted.has(owner) ? 'trusted' : 'untrusted',
      handle,
    }
  )
}
