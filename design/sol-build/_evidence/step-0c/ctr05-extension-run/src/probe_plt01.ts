/**
 * Is landing CTR-05 the same break as PLT-01's capability threading, from the point of view of the
 * invoker's signature? Compiled with `sol_seam_plt01.ts`, where the run carries the capability object
 * (section 7 decision 5 as recommended) and two invokers differ only in whether the plugin identity
 * the mint needs is required or optional.
 */

import {
  runExtensionRequired,
  runExtensionOptional,
  type ExtensionRun,
  type PluginCapabilities,
  type RunExtension,
} from './sol_seam_plt01.js'
import { authorizer } from '@core/sdk/builders.js'
import { pluginName, type PluginName } from '@core/sdk/brands.js'
import type {
  TenantAuthorizerEntry,
  AuthorizerDecision,
  TenantAuthorizer,
} from '@core/services/authorizer_registry.js'

declare const ctx: Parameters<TenantAuthorizerEntry['authorize']>[0]
declare const tenant: Parameters<TenantAuthorizerEntry['authorize']>[1]

// ---------------------------------------------------------------------------------------------
// P1. The invoker's signature. CTR-05's published spelling (body receives the run; options carry
// label, timeoutMs, signal) is filled by each PLT-01 variant.
// ---------------------------------------------------------------------------------------------

// P1a. Identity REQUIRED: a seam field typed on CTR-05's spelling refuses the PLT-01 invoker, because
// the field's options lack `plugin`. From the signature's point of view that is a SECOND break, on the
// options parameter, landing at every site that fills a seam field.
// @ts-expect-error RunOptions is not assignable to RunOptions & { plugin: PluginName }
export const p1a: RunExtension = runExtensionRequired

// P1b. Identity OPTIONAL: the same field accepts the PLT-01 invoker. PLT-01 is then ADDITIVE on the
// invoker's signature; the body already received the run under CTR-05 and now finds `caps` on it.
export const p1b: RunExtension = runExtensionOptional

// ---------------------------------------------------------------------------------------------
// P2. The plugin-facing callback. PLT-01 changes `authorize(ctx, tenant)` to `authorize(ctx, tenant, caps)`.
// That is a different function from the body the invoker receives, and the compiler shows it.
// ---------------------------------------------------------------------------------------------

type Plt01Authorizer = (
  ctx: Parameters<TenantAuthorizer>[0],
  tenant: Parameters<TenantAuthorizer>[1],
  caps: PluginCapabilities
) => AuthorizerDecision | Promise<AuthorizerDecision>

// P2a. Today's two-parameter authorizer is assignable to the three-parameter type: an author who
// ignores caps keeps compiling. PLT-01's break is on the CALLER (the registry must pass caps), not on
// every author.
const todayEntry: TenantAuthorizerEntry = authorizer({
  name: 'probe_authorizer',
  authorize: () => ({ allow: true }),
})
export const p2a: Plt01Authorizer = todayEntry.authorize

// P2b. Calling today's entry with the third argument is refused: the registry call site at
// authorizer_registry.ts:147 is where PLT-01 lands, in the same closure CTR-05 rewrites.
// @ts-expect-error Expected 2 arguments, but got 3
export const p2b = todayEntry.authorize(ctx, tenant, undefined as unknown as PluginCapabilities)

// P2c. The 147 site with BOTH landed: one closure, one run, caps read from the run.
interface Plt01Entry {
  readonly name: TenantAuthorizerEntry['name']
  readonly authorize: Plt01Authorizer
  readonly plugin: PluginName
}
declare const plt01Entry: Plt01Entry
export const p2c: Promise<AuthorizerDecision> = runExtensionRequired(
  async (run: ExtensionRun) => run.complete(await plt01Entry.authorize(ctx, tenant, run.caps)),
  { label: `authorizer:${plt01Entry.name}`, timeoutMs: 1000, plugin: plt01Entry.plugin }
)

// ---------------------------------------------------------------------------------------------
// P3. What the invoker needs that the registry does not hold. Minting caps needs the identity of the
// plugin whose callback runs. Today's `TenantAuthorizerEntry` carries `name` (the authorizer's slug),
// not the plugin's; `define_plugin.ts:207` calls `AuthorizerRegistry.register(entry)` with no plugin,
// while `:221` calls `CapabilityRegistry.register(entry, name)` with it. So PLT-01 also changes the
// registry surface, which CTR-05 never touches.
// ---------------------------------------------------------------------------------------------

// @ts-expect-error Property 'plugin' does not exist on type 'TenantAuthorizerEntry'
export const p3: PluginName = todayEntry.plugin

// P3b. What the mint would be handed today, if forced: the authorizer's own slug re-minted as a plugin
// name. It compiles, and it is wrong, which is why the identity must come from registration.
export const p3b: PluginName = pluginName(todayEntry.name)
