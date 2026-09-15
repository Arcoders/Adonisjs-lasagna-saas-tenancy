/** `new` through the type-only barrel export: the class is not a value here. */
import type { PluginCapabilities } from '../shared/plugin_surface.js'

// @ts-expect-error TS2673 private constructor, and TS1361 the class was imported using 'import type' so it is not a value here (two errors on one line).
export const viaBarrel = new PluginCapabilities()
