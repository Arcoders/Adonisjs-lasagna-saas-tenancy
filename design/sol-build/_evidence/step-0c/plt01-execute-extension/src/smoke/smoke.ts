import { executeExtension } from '@old-core/services/extensions/execute_extension.js'
import type { TenantAuthorizerEntry } from '@old-core/services/authorizer_registry.js'
export const probe: typeof executeExtension = executeExtension
export type Entry = TenantAuthorizerEntry
