/**
 * CTR-05's two directions, against sol's spelling in `sol_seam.ts` and against the REAL narrowed
 * fields the old AI satellite declares (imported, not retyped).
 *
 * Direction A: a seam fill typed on the published spelling accepts the invoker. No directive; a red
 * here fails the run.
 *
 * Direction B: a seam narrowed by a plugin is rejected when the invoker is passed to it. Each mutant
 * carries `@ts-expect-error`; if the line compiled, tsc would report an unused directive (TS2578) and
 * the run would go red. `run.mjs` also compiles a copy with the directives stripped so the actual
 * error codes are observed rather than inferred.
 *
 * Direction C: what compiles that the block says compiles (the third residue), and what compiles
 * that the block does not mention (the forcing site moving from the fill to the body).
 */

import {
  runExtension,
  runExtensionAsPublished,
  type ExtensionRun,
  type ExtensionResult,
  type RunExtension,
  type RunOptions,
} from './sol_seam.js'
import { executeExtension } from '@core/services/extensions/execute_extension.js'
import { authorizer, requestMacro } from '@core/sdk/builders.js'
import { definePlugin } from '@core/sdk/plugin.js'
import type { TenantAuthorizerEntry, AuthorizerDecision } from '@core/services/authorizer_registry.js'
import type { RunExtension as AiStreamRunExtension } from '@ai/gateway/stream_extension.js'
import type { RunExtension as AiPolicyRunExtension } from '@ai/compliance/policy_engine.js'
import type { AiAuditWriterDeps } from '@ai/services/ai_audit_writer.js'

// ---------------------------------------------------------------------------------------------
// Direction A. The published spelling accepts sol's invoker (CTR-05's null mutant).
// ---------------------------------------------------------------------------------------------

interface SolShapedDeps {
  readonly runExtension: RunExtension
}

export const a1: SolShapedDeps = { runExtension }
export const a2: RunExtension = runExtension
export const a3: RunExtension = runExtensionAsPublished

// A4. The authorizer_registry.ts:147 site rewritten under CTR-05. The plugin author's entry is the REAL
// builder's output; its `authorize(ctx, tenant)` is untouched. Only core's closure changes: it now
// receives the run and must complete on it.
const entry: TenantAuthorizerEntry = authorizer({
  name: 'probe_authorizer',
  authorize: () => ({ allow: true }),
})
declare const ctx: Parameters<TenantAuthorizerEntry['authorize']>[0]
declare const tenant: Parameters<TenantAuthorizerEntry['authorize']>[1]
export const a4: Promise<AuthorizerDecision> = runExtension(
  async (run) => run.complete(await entry.authorize(ctx, tenant)),
  { label: `authorizer:${entry.name}`, timeoutMs: 1000 }
)

// A5. A body that threads the deadline's signal, which is what the seam exists to make possible.
export const a5: Promise<boolean> = runExtension(async (run) => run.complete(run.signal.aborted), {
  label: 'probe:signal',
})

// A6. The plugin builder surface is unchanged by CTR-05: the same `definePlugin` call as probe_today.ts.
export default definePlugin({
  name: 'probe_plugin_ctr05',
  satelliteApi: 1,
  authorizers: () => [entry],
  requestMacros: () => [
    requestMacro({ name: 'probeValue', resolve: async () => 42, requireTenant: true }),
  ],
})

// ---------------------------------------------------------------------------------------------
// Direction B. A narrowed seam rejects sol's invoker at the fill.
// ---------------------------------------------------------------------------------------------

// B1. CTR-05's own mutant: the ledger's spelling (ai_audit_writer.ts:75), retyped here character for
// character, filled with sol's invoker.
type LedgerNarrow = <T>(fn: () => Promise<T>, opts: { label: string; timeoutMs: number }) => Promise<T>
// @ts-expect-error CTR-05 mutant 1: the field's fn returns Promise<T>; the invoker's body returns Promise<ExtensionResult<T>>
export const b1: LedgerNarrow = runExtension

// B1b. The same spelling with the invoker's own options type, so the red is attributable to the body
// parameter alone and not to an options mismatch.
type LedgerNarrowSameOpts = <T>(fn: () => Promise<T>, opts: RunOptions) => Promise<T>
// @ts-expect-error same red with identical options: the body parameter alone carries it
export const b1b: LedgerNarrowSameOpts = runExtension

// B2. The REAL field, imported from packages/ai/src/services/ai_audit_writer.ts:75.
// @ts-expect-error the real narrowed field rejects sol's invoker
export const b2: NonNullable<AiAuditWriterDeps['runExtension']> = runExtension

// B3. The REAL signal-carrying re-declaration at packages/ai/src/gateway/stream_extension.ts:78.
// @ts-expect-error core's own spelling, re-declared in a satellite, rejects sol's invoker
export const b3: AiStreamRunExtension = runExtension

// B4. The REAL re-declaration at packages/ai/src/compliance/policy_engine.ts:54.
// @ts-expect-error same
export const b4: AiPolicyRunExtension = runExtension

// B5. The seam narrowed by a plugin in the sense the task names: the callback's parameter type is a
// SUBTYPE of ExtensionRun (it demands a `failOpen` the run does not carry, which is the shape the
// audit's line 999 reports Conto's seven registries want). Parameter contravariance under
// strictFunctionTypes: ExtensionRun is not assignable to NarrowRun, so the fill is refused.
type NarrowRun = ExtensionRun & { readonly failOpen: boolean }
type NarrowedSeam = <T>(
  fn: (run: NarrowRun) => Promise<ExtensionResult<T>>,
  opts: { label: string; timeoutMs: number }
) => Promise<T>
// @ts-expect-error ExtensionRun lacks failOpen, so the invoker cannot fill a seam whose body demands it
export const b5: NarrowedSeam = runExtension

// B6. The reverse fill: core's invoker cannot fill sol's spelling either. The two are not
// interchangeable in either direction, which is what "one published spelling" has to mean.
// @ts-expect-error executeExtension's fn takes a signal and returns Promise<T>
export const b6: RunExtension = executeExtension

// B7. A body that ignores the run and returns a bare value is refused: the invoker demands the result
// object only `run.complete` produces.
// @ts-expect-error { allow: true } is not an ExtensionResult
export const b7: Promise<AuthorizerDecision> = runExtension(async () => ({ allow: true }), {
  label: 'probe:bare',
})

// B8. A body that returns the raw value the old invoker returned (Promise<T>) is refused for the same
// reason, so a migrated call site cannot forget `complete`.
// @ts-expect-error Promise<AuthorizerDecision> is not Promise<ExtensionResult<AuthorizerDecision>>
export const b8 = runExtension(() => Promise.resolve(entry.authorize(ctx, tenant)), {
  label: `authorizer:${entry.name}`,
})

// ---------------------------------------------------------------------------------------------
// Direction C. What compiles.
// ---------------------------------------------------------------------------------------------

// C1. The third residue, named by the block as uncaught: a body that keeps the precise annotation,
// receives its run, ignores it, and completes with a run captured from an enclosing invocation. It
// compiles, and the inner extension is then cancelled by the outer invocation's signal.
export async function c1(): Promise<number> {
  return runExtension(
    async (outer) => {
      const inner = await runExtension(async (_ignored) => outer.complete(1), { label: 'inner' })
      return outer.complete(inner)
    },
    { label: 'outer' }
  )
}

// C2. The block names the double cast `undefined as unknown as ExtensionResult<T>` as the second
// residue. A SINGLE cast also compiles when the source type overlaps the target: an object literal
// with `value` is assertable to ExtensionResult<number> because ExtensionResult<number> is assignable
// to `{ value: number }`. The scan predicate the block states ("a type assertion whose target type is
// ExtensionResult") catches both spellings; the prose should not imply two casts are needed.
export const c2: Promise<number> = runExtension(
  async () => ({ value: 1 }) as ExtensionResult<number>,
  { label: 'probe:single-cast' }
)

// C3. A narrowed field that DROPS the run but keeps the branded return type accepts the invoker at the
// fill (fewer parameters are always assignable). The forcing site is not the fill for this spelling:
// it is the body, which has nothing in scope that produces an ExtensionResult. CTR-05's mechanism
// field says the forcing site "is the assignment where sol's invoker fills the seam field"; that is
// true of the ledger's spelling and not of this one.
type DropRunKeepResult = <T>(fn: () => Promise<ExtensionResult<T>>, opts: RunOptions) => Promise<T>
export const c3: DropRunKeepResult = runExtension
// @ts-expect-error nothing in scope produces an ExtensionResult, so no honest body can be written
export const c3body: Promise<AuthorizerDecision> = c3(async () => ({ allow: true }), {
  label: 'probe:drop-run',
})

// C4. Same shape with a SUPERTYPE parameter (the mirror of B5): `{ signal }` is a supertype of
// ExtensionRun, so the fill compiles, and the body cannot complete because `{ signal }` has no
// `complete`. Again the red lands in the body, not at the fill.
type WidenedSeam = <T>(
  fn: (run: { readonly signal: AbortSignal }) => Promise<ExtensionResult<T>>,
  opts: RunOptions
) => Promise<T>
export const c4: WidenedSeam = runExtension
// @ts-expect-error `{ signal }` carries no `complete`
export const c4body: Promise<number> = c4(async (run) => run.complete(1), { label: 'probe:widened' })
