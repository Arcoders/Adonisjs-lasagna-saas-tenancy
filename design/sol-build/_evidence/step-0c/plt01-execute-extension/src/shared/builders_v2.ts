import { authorizerName } from '@old-core/sdk/brands.js'
import { AUTHORIZER_CONTRACT_VERSION } from '@old-core/services/authorizer_registry.js'
import type { TenantAuthorizerV2, TenantAuthorizerEntryV2 } from './authorizer_v2.js'

/** builders.ts:36-51 with the V2 callback type. Nothing else changes. */
export function authorizerV2(spec: {
  readonly name: string
  readonly authorize: TenantAuthorizerV2
  readonly order?: number
  readonly contractVersion?: number
}): TenantAuthorizerEntryV2 {
  return {
    kind: 'authorizer',
    name: authorizerName(spec.name),
    authorize: spec.authorize,
    contractVersion: spec.contractVersion ?? AUTHORIZER_CONTRACT_VERSION,
    ...(spec.order !== undefined ? { order: spec.order } : {}),
  }
}
