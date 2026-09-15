/** `new` through the type-only barrel export: the class is not a value here. */
import type { PluginCapabilities } from '../shared/plugin_surface.js'

export const viaBarrel = new PluginCapabilities()
