import type { TenantDataChangePayload } from '../../events/tenant_data_changed.js'

/** What a data-change dispatcher is: payload in, anything (or a promise of it) out. */
export type DataChangeDispatcher = (payload: TenantDataChangePayload) => unknown | Promise<unknown>

/**
 * The dispatch sink behind `TracksDataChanges`, swappable for tests, and the mutator that swaps it.
 * Defaults to dispatching the real AdonisJS event; a unit test overrides it to capture payloads
 * without a booted emitter. Lazy-imports the event so the mixin stays app.booted-safe.
 *
 * It lives here and not in `tracks_data_changes.ts` because `/models` publishes every module directly
 * in `src/models/`: a process-wide test mutator left there would be published API (`24-layout.md`
 * rule 9, the user's decision of 2026-09-25 under MFT-07). The state moves with the mutator.
 */
export const dataChangeSink: { dispatch: DataChangeDispatcher } = {
  dispatch: async (payload) => {
    const { default: TenantDataChanged } = await import('../../events/tenant_data_changed.js')
    return TenantDataChanged.dispatch(payload)
  },
}

/**
 * Test seam: override the data-change dispatcher. Returns a restore function.
 * @internal swaps a process-wide sink; not re-exported from the `/mixins` barrel.
 */
export function __setDataChangeDispatcherForTests(fn: DataChangeDispatcher): () => void {
  const previous = dataChangeSink.dispatch
  dataChangeSink.dispatch = fn
  return () => {
    dataChangeSink.dispatch = previous
  }
}
