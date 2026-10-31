import app from '@adonisjs/core/services/app'
import IsolationDriverRegistry from './registry.js'
import type { IsolationDriver } from './driver.js'
import { activeDriverCache } from './unpublished/active_driver_seam.js'

/**
 * Cached lookup of the active `IsolationDriver`. Container resolution
 * isn't free, so we memoize after the first call. Tests can clear the
 * cache via `__resetActiveDriverCache`, which lives with the cache in
 * `unpublished/active_driver_seam.ts`.
 */

export async function getActiveDriver(): Promise<IsolationDriver> {
  if (!activeDriverCache.registry) {
    activeDriverCache.registry = await app.container.make(IsolationDriverRegistry)
  }
  return activeDriverCache.registry.active()
}
