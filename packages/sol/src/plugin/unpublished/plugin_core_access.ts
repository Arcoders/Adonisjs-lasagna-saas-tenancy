import { activePluginCapabilities } from './plugin_capabilities.js'
import { emitIsthmusEvent } from '../../isthmus/audit.js'
import UnauthorizedCoreAccessException from '../unauthorized_core_access_exception.js'

/**
 * The core-access funnel. Called at the head of every sanctioned accessor for a
 * core singleton an untrusted plugin has no business touching.
 * When the active invocation's capability denies host singletons it emits
 * `guard.plugin_core_access` and throws {@link UnauthorizedCoreAccessException}; otherwise (core's
 * own code, which holds no capability, or a plugin whose capability grants it) it is a no-op.
 *
 * THE PREDICATE IS GONE AND THE OBJECT IS WHAT IT READS, which is PLT-01. The frozen body asked
 * `pluginScope.current()` for a `{ plugin, trusted }` pair and decided for itself what trust meant,
 * on a scope with zero call sites in any `src/`, so this function was live, correct code evaluating
 * something false at every production call. It now asks the invocation what it was granted, and the
 * invocation holds a capability because the invoker could not have called the plugin without minting
 * one. What has NOT changed is the direction of the default: `undefined` means no plugin invocation
 * is on the stack, which is core's own code and is trusted. PLT-01's block says in those words why
 * that is not closed and cannot be closed by this funnel.
 *
 * ONE ACCESSOR REACHES IT AND THE DOCBLOCK USED TO CLAIM TWO. `resolveTenantRepository` is the whole
 * reader set in this package; `resolveDatabase`, which the frozen comment named beside it and which
 * `unauthorized_core_access_exception.ts` still named on the day this was written, exists nowhere in
 * sol. It is a single throw-site either way, so the Isthmus registry names one file, which is the
 * property `guard.plugin_core_access`'s `guardFile` row rests on.
 *
 * It is labeled friction, NOT a hard boundary: a plugin that imports the db service or the
 * repository symbol directly reaches around it. The Postgres read-only role is what actually denies
 * a write.
 *
 * `surface` is a short, developer-supplied label of what was refused (e.g.
 * `tenant-repository`); it rides the guard event metadata for triage.
 */
export function assertCoreAccessAllowed(surface: string): void {
  const caps = activePluginCapabilities()
  if (caps === undefined || caps.hostSingletons === 'granted') return

  const attributed = caps.plugin ?? '(unnamed)'
  emitIsthmusEvent('guard.plugin_core_access', {
    metadata: { plugin: attributed, surface },
  })
  throw new UnauthorizedCoreAccessException(
    `refusing untrusted plugin "${attributed}" access to core "${surface}"`,
    { plugin: caps.plugin }
  )
}
