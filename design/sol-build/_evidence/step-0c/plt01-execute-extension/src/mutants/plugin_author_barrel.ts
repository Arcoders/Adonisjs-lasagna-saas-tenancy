/** A plugin author reaching for the minter or the class value through the plugin barrel. */
// @ts-expect-error TS2724 the plugin barrel has no exported member named 'mintCapabilities'.
import { mintCapabilities } from '../shared/plugin_surface.js'
import { type PluginCapabilities, type Ctx } from '../shared/plugin_surface.js'

declare const ctx: Ctx
export const fromBarrel: unknown = mintCapabilities
export const ctxRef: Ctx = ctx
export type CapsAlias = PluginCapabilities
