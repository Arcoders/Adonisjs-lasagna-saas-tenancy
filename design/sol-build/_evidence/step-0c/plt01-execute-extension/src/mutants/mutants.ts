/**
 * The states the design says must not compile, each under a `@ts-expect-error`. This
 * file compiling GREEN means every expectation was met. The stripped copy under
 * src/mutants_raw/ is the same file without the directives and must go RED with the
 * error codes recorded in RESULT.md.
 */
import type { AuthorizerDecision } from '@old-core/services/authorizer_registry.js'
import type { PluginName } from '@old-core/sdk/brands.js'
import { PluginCapabilities, mintCapabilities, type WriteHandle } from '../shared/services_internal.js'
import type { TenantAuthorizerEntryV2, Ctx, Tenant } from '../shared/plugin_surface.js'
import { runExtension, type ExtensionResult } from '../variant_b/run_extension.js'
import type { LedgerSeamField } from '../variant_b/ctr05_today.js'
import type { TenantAuthorizerV3 } from '../variant_c/verdict.js'

declare const entry: TenantAuthorizerEntryV2
declare const ctx: Ctx
declare const tenant: Tenant
declare const owner: PluginName
declare const handle: WriteHandle
declare const signal: AbortSignal

// M1. PLT-01 mutant, invoker side: invoke the plugin callback without minting.
export async function m1(): Promise<AuthorizerDecision> {
  // @ts-expect-error TS2554 Expected 3 arguments, but got 2.
  return entry.authorize(ctx, tenant)
}

// M2. PLT-01 mutant: construct the capability with `new` from outside the class.
// @ts-expect-error TS2673 Constructor of class 'PluginCapabilities' is private.
export const m2 = new PluginCapabilities(owner, 'trusted', signal, { mode: 'read-only', select: handle.select })

// M3. PLT-01 mutant: forge the capability as an object literal with the same public shape.
// @ts-expect-error TS2741 Property '#brand' is missing: the ES private field is not satisfiable structurally.
export const m3: PluginCapabilities = {
  plugin: owner,
  trust: 'trusted',
  signal,
  db: { mode: 'read-write', select: handle.select, insert: handle.insert },
  isMinted: () => true,
}

// M4. PLT-01: an untrusted plugin's db exposes no insert. Absence of the ability is the posture.
export async function m4(): Promise<void> {
  const caps = mintCapabilities({ plugin: owner, trust: 'untrusted', signal, handle })
  if (caps.db.mode === 'read-only') {
    // @ts-expect-error TS2339 Property 'insert' does not exist on type 'ReadOnlyDb'.
    await caps.db.insert('insert into t values (1)', signal)
  }
}

// M5. CTR-05 mutant, the fill: the ledger's narrow field filled with sol's invoker.
// @ts-expect-error TS2328 Types of parameters 'fn' and 'fn' are incompatible: Promise<T> is not Promise<ExtensionResult<T>>.
export const m5: LedgerSeamField = runExtension

// M6. CTR-05 mutant, the body: a body that returns a bare value rather than run.complete(value).
export async function m6(): Promise<AuthorizerDecision> {
  return runExtension(
    // @ts-expect-error TS2322 '{ allow: true }' is not an ExtensionResult.
    async () => ({ allow: true }),
    { label: 'x', timeoutMs: 10, plugin: owner, trust: 'trusted', handle }
  )
}

// M7. CTR-05 mutant: an ExtensionResult forged outside run.complete.
// @ts-expect-error TS2741 Property '#brand' is missing in the literal but required in ExtensionResult<number>.
export const m7: ExtensionResult<number> = { value: 1, isMinted: () => true }

// M8. Variant C: a plugin body that never touches caps cannot produce a verdict.
// @ts-expect-error TS2322 '{ allow: true }' is not an AuthorizerVerdict.
export const m8: TenantAuthorizerV3 = async (_ctx, _tenant) => ({ allow: true })

// M9. The one-break question, stated as a type. `OldInvoker` is execute_extension.ts:69-72 as
// published. Variant A assigns the old core's `executeExtension` to it (registry_a.ts witness)
// and compiles. CTR-05's invoker does not fit it: CTR-05 IS a change to that signature.
import type { ExecuteExtensionOptions } from '@old-core/services/extensions/execute_extension.js'
export type OldInvoker = <T>(fn: (signal: AbortSignal) => Promise<T>, options: ExecuteExtensionOptions) => Promise<T>
// @ts-expect-error TS2322 CTR-05's body type and return type both differ from the old parameter.
export const m9: OldInvoker = runExtension
