/** authorizer_registry.ts:147 under variant C, still against the unmodified old invoker. */
import { executeExtension } from '@old-core/services/extensions/execute_extension.js'
import type { PluginName } from '@old-core/sdk/brands.js'
import type { WriteHandle } from '../shared/capabilities.js'
import type { Ctx, Tenant } from '../shared/authorizer_v2.js'
import { mintAuthorizerCaps, type AuthorizerVerdict, type TenantAuthorizerV3 } from './verdict.js'

export function authorizeOneC(
  authorize: TenantAuthorizerV3,
  owner: PluginName,
  trust: 'trusted' | 'untrusted',
  handle: WriteHandle,
  ctx: Ctx,
  tenant: Tenant,
  deadlineMs: number
): Promise<AuthorizerVerdict> {
  return executeExtension(
    (signal) => Promise.resolve(authorize(ctx, tenant, mintAuthorizerCaps(owner, trust, signal, handle))),
    { label: `authorizer:${owner}`, timeoutMs: deadlineMs }
  )
}

/** A body that touches its capability compiles. */
export const compliant: TenantAuthorizerV3 = async (_ctx, tenant, caps) => {
  const rows = await caps.db.select(`select 1 where '${tenant.id}' <> ''`, caps.signal)
  return rows.length > 0 ? caps.allow() : caps.deny('not a member')
}
