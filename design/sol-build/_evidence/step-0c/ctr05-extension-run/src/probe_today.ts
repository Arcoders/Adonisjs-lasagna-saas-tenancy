/**
 * TODAY, against the real old core and the real AI satellite at C:/multitenancy-package (e861abd),
 * through the tsconfig's path mapping. Every statement in this file is expected to COMPILE. That is
 * the measured defect CTR-05 describes: core's invoker is assignable to every narrower spelling a
 * satellite hand-wrote, including the one that drops the signal parameter outright.
 */

import { executeExtension } from '@core/services/extensions/execute_extension.js'
import { authorizer, requestMacro } from '@core/sdk/builders.js'
import { definePlugin } from '@core/sdk/plugin.js'
import type { TenantAuthorizerEntry, AuthorizerDecision } from '@core/services/authorizer_registry.js'
import type { RunExtension as AiStreamRunExtension } from '@ai/gateway/stream_extension.js'
import type { RunExtension as AiPolicyRunExtension } from '@ai/compliance/policy_engine.js'
import type { AiAuditWriterDeps } from '@ai/services/ai_audit_writer.js'

// T1. packages/ai/src/gateway/stream_extension.ts:78, filled at packages/ai/providers/ai_provider.ts:366.
export const t1: AiStreamRunExtension = executeExtension

// T2. packages/ai/src/compliance/policy_engine.ts:54, filled at packages/ai/providers/ai_provider.ts:223.
export const t2: AiPolicyRunExtension = executeExtension

// T3. packages/ai/src/services/ai_audit_writer.ts:75 drops the signal parameter; filled at
// packages/ai/providers/ai_provider.ts:533. This compiles, and that is the defect.
export const t3: NonNullable<AiAuditWriterDeps['runExtension']> = executeExtension

// T4. The body ai_audit_writer.ts:623 writes against T3: it never receives the signal the invoker aborts.
export const t4: Promise<void> = t3(() => Promise.resolve(undefined), {
  label: 'ai-audit:probe',
  timeoutMs: 1,
})

// T5. The authorizer_registry.ts:147 shape, verbatim: the plugin's callback is wrapped in a closure that
// core owns, and the closure is what the invoker receives. The plugin author's `authorize(ctx, tenant)`
// never sees the signal.
const entry: TenantAuthorizerEntry = authorizer({
  name: 'probe_authorizer',
  authorize: () => ({ allow: true }),
})
declare const ctx: Parameters<TenantAuthorizerEntry['authorize']>[0]
declare const tenant: Parameters<TenantAuthorizerEntry['authorize']>[1]
export const t5: Promise<AuthorizerDecision> = executeExtension(
  () => Promise.resolve(entry.authorize(ctx, tenant)),
  { label: `authorizer:${entry.name}`, timeoutMs: 1000 }
)

// T6. The plugin builder surface as a satellite author writes it today. Compiles, and stays the
// reference for probe_ctr05.ts, which shows CTR-05 changes nothing here.
export default definePlugin({
  name: 'probe_plugin',
  satelliteApi: 1,
  authorizers: () => [entry],
  requestMacros: () => [
    requestMacro({ name: 'probeValue', resolve: async () => 42, requireTenant: true }),
  ],
})
