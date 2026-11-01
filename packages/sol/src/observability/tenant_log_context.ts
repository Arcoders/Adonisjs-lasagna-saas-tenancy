import { AsyncLocalStorage } from 'node:async_hooks'
import type { ActiveTenantScope } from '../types/scope.js'

/**
 * The `AsyncLocalStorage` store for a tenant scope, and since LIF-02 the store IS the scope.
 *
 * It used to hold `{ tenantId }` plus whatever else a caller passed, which made the tenant id the
 * only fact that survived a context boundary. `AUDIT-2026-09-14.md` finding 5 is what changed it: if
 * the store is a string, then SCP-01's horizon can only be checked where the scope is entered, and a
 * four-minute job checked at entry keeps writing after its tenant is suspended. The store is
 * therefore the branded `ActiveTenantScope` itself, so the adapter's per-query routing reads the whole
 * scope back and SCP-01's comparison has something to compare.
 *
 * THE CLASS NAME IS NOW A WART AND IT IS KEPT ON PURPOSE. What this holds is the active scope and not
 * a logging concern, so `TenantScopeStore` would read better. It is a carried module published from
 * `/observability`, and `24-layout.md` line 118 says moving or renaming one is a decision rather than
 * an edit a wave takes in passing. Named here so the next reader knows it was seen.
 */

/**
 * The child-logger bindings derived from the active scope.
 *
 * THIS IS A PROJECTION NOW, NOT THE STORE, and the difference is a real defect avoided rather than a
 * tidy-up. Before LIF-02 the store and the bindings were one object, so `bind` could pass the store
 * straight to `logger.child()`. The store now carries the tenant MODEL, and handing that to a logger
 * would serialise an entire Lucid row, including whatever a host put in its metadata column, into
 * every log line inside every tenant scope. So `bind` names the fields it wants and the model is not
 * among them.
 */
export interface TenantLogContextData {
  tenantId: string
  /** Which door opened the scope. Additive in the log output, and the cheapest operational fact there is. */
  tenantEntry: string
}

export interface LoggerLike {
  child(bindings: Record<string, unknown>): LoggerLike
  trace(...args: any[]): void
  debug(...args: any[]): void
  info(...args: any[]): void
  warn(...args: any[]): void
  error(...args: any[]): void
  fatal(...args: any[]): void
}

/**
 * Propagates the active tenant scope across async boundaries using an AsyncLocalStorage store. It
 * runs a function with the scope bound, exposes it and the tenant id to code that reads it back, and
 * wraps a base logger so log lines emitted anywhere within the scope inherit the tenant bindings.
 */
export default class TenantLogContext {
  readonly #als = new AsyncLocalStorage<ActiveTenantScope>()

  /**
   * Execute `fn` with the given scope bound to AsyncLocalStorage. Any code that reads `current` or
   * calls `getLogger` from inside `fn` (including async continuations) will see it.
   *
   * It takes an `ActiveTenantScope` and NOT a tenant id, which is what makes the two background sites
   * that used to call it with a bare `{ tenantId }` literal fail to compile: that is LIF-02's brand
   * doing its work at the sites `07-lifecycle.md` section 2 measured.
   */
  run<T>(scope: ActiveTenantScope, fn: () => T): T {
    return this.#als.run(scope, fn)
  }

  /**
   * The active scope, if any. Returns `undefined` outside a `run()` scope. This is what SCP-01's
   * horizon check and SCP-05's actor read will call.
   */
  current(): ActiveTenantScope | undefined {
    return this.#als.getStore()
  }

  /**
   * Returns the active tenantId or `undefined` outside a `run()` scope. Kept as its own accessor
   * because the adapter calls it on every query routing and reads nothing else.
   */
  currentTenantId(): string | undefined {
    return this.#als.getStore()?.tenantId
  }

  /**
   * Wraps a base logger with the active scope's bindings (or returns the logger unchanged if no scope
   * is active). The bindings are the projection above and never the store, so no tenant model reaches
   * a log line.
   */
  bind<L extends LoggerLike>(logger: L): L {
    const scope = this.#als.getStore()
    if (!scope) return logger
    // `satisfies` rather than an annotation, because a value whose type is the INTERFACE gets no
    // implicit index signature and `child` takes a `Record<string, unknown>`. This keeps the shape
    // checked against the documented projection and keeps the literal type the logger will accept.
    const bindings = {
      tenantId: scope.tenantId,
      tenantEntry: scope.entry,
    } satisfies TenantLogContextData
    return logger.child(bindings) as L
  }
}

export { TenantLogContext }
