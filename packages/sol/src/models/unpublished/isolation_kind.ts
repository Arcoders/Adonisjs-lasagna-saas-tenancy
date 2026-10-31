import type { LucidModel } from '@adonisjs/lucid/types/model'
import type { IsolationKind } from '../../types/isolation_kind.js'

/**
 * Read the declarative `static isolation` marker off a model constructor,
 * defaulting to `tenant` so an unmarked model behaves like the historical
 * tenant-routed default.
 */
export function resolveIsolationKind(modelConstructor: LucidModel): IsolationKind {
  const declared = (modelConstructor as unknown as { isolation?: IsolationKind })?.isolation
  return declared ?? 'tenant'
}
