import type { MultitenancyConfig, ResolvedMultitenancyConfig } from './types/config.js'
import type { WarmPoolConfig } from './types/isolation_config.js'
import { isProductionNodeEnv } from './sdk/env.js'
import { DEFAULT_SOFT_DELETE_RETENTION_DAYS as SOFT_DELETE_RETENTION_DEFAULT } from './lifecycle/soft_delete.js'
import { getStore } from './boot/config_store.js'
import { isResolvedBySol, resolveConfig } from './boot/config_defaults.js'
import {
  hasRecordedDeclaredIsolationFields,
  recordDeclaredIsolationFields,
} from './boot/unpublished/declared_config_seam.js'

/**
 * How many days a soft-deleted tenant is kept before `tenant:purge-expired` may remove it, when the
 * host sets no `softDelete.retentionDays`.
 *
 * It is published because a SECOND package reports on it. The compliance satellite's data-retention
 * control states a host's retention posture, and a control that reports one number while sol purges
 * by another is the absence-conflated-with-a-value shape this kernel exists to refuse: two constants
 * nobody ties together, where the one module whose job is not to lie about the posture is the one
 * holding the copy. One number, one owner, and `config.softDelete.retentionDays` overrides it.
 *
 * Declared here and assigned from `lifecycle/soft_delete.ts` rather than re-exported, for the reason
 * `tenancy.ts`'s `runAsPlatform` gives: no entry owns `src/lifecycle/`, so a bare re-export is a
 * side door past MFT-07. An assignment cannot drift from its source the way a second signature can,
 * so this is the cheaper half of that trade.
 */
export const DEFAULT_SOFT_DELETE_RETENTION_DAYS = SOFT_DELETE_RETENTION_DEFAULT

/**
 * Recursively freeze the config so a consumer cannot mutate the shared singleton
 * out from under concurrent requests (`getConfig().isolation.driver = ...`). Plain
 * objects and arrays are frozen deep; functions (e.g. `authorizeTenantAccess`) are
 * frozen shallowly so they stay callable; primitives pass through. Class instances
 * (a stateful custom resolver in `resolverChain`/`resolvers`, documented to hit a
 * cache or remote service) are left untouched so they keep owning their own state.
 * Already-frozen branches are skipped so a config that reuses a shared sub-object
 * is cheap and cycle-safe.
 */
function deepFreeze<T>(value: T): T {
  if (value === null || value === undefined) return value
  if (Object.isFrozen(value)) return value
  if (Array.isArray(value)) {
    for (const item of value) deepFreeze(item)
    return Object.freeze(value)
  }
  // Recurse into PLAIN objects only. A class instance (`constructor !== Object`)
  // is left alone: freezing a stateful custom resolver would violate its
  // ownership and can break a resolver that mutates its own fields to cache or
  // batch. Only the framework's plain config tree is sealed against mutation.
  if (typeof value === 'object' && (value as object).constructor === Object) {
    for (const key of Object.keys(value)) deepFreeze((value as Record<string, unknown>)[key])
    return Object.freeze(value)
  }
  if (typeof value === 'function') return Object.freeze(value)
  return value
}

/**
 * Anchors the user's `config/multitenancy.ts` to the MultitenancyConfig INPUT
 * type and resolves it against the single `CONFIG_DEFAULTS`. Same input→resolved
 * pattern as `@adonisjs/lucid` and `@adonisjs/auth`: the value is type-checked at
 * the call site (IDE autocomplete + `tsc` catch shape errors before boot) and the
 * returned {@link ResolvedMultitenancyConfig} has the always-present tunables
 * filled in. `setConfig` re-resolves idempotently, so an app that writes an
 * untyped config object without calling this still gets a resolved `getConfig()`.
 */
export function defineConfig(config: MultitenancyConfig): ResolvedMultitenancyConfig {
  // WHICH ISOLATION FIELDS THE HOST WROTE IS RECORDED HERE AND NOT IN `setConfig`, which is finding
  // 5 of the round of 2026-11-06. This function is the host's own object's one stop before
  // resolution folds its absences, and resolution is what destroys the distinction the seam carries.
  // `setConfig` used to record it, on a premise sol's own stub refutes: the stub writes
  // `export default defineConfig({...})`, so by the time the provider reads
  // `app.config.get('multitenancy')` every isolation default is already a present field and the
  // seam recorded all of them as declarations. See `isResolvedBySol`.
  recordDeclaredIsolationFields(config)
  return resolveConfig(config)
}

/**
 * Typed sugar for the F2 warm-pool block (`isolation.warmPool`). Anchors the value
 * to {@link WarmPoolConfig} at the call site (IDE autocomplete + `tsc` catch shape
 * errors) exactly like `defineConfig`. Adds nothing at runtime, so a host can
 * equally write the object literal; it exists for discoverability and parity with
 * the other `define*` helpers. The tenant set stays operator-declared: pass a
 * static `tenants` list or an authenticated `selectTenants` hook, never a value
 * derived from a request.
 */
export function defineWarmPool(config: WarmPoolConfig): WarmPoolConfig {
  return config
}

export function setConfig(config: MultitenancyConfig, options?: { inProduction?: boolean }): void {
  const store = getStore()
  // In production a second set is refused: swapping the isolation config out from
  // under in-flight requests is never intentional (a double boot, a stray call),
  // and silently honouring it could re-point tenants at the wrong schema. Outside
  // production the call is permitted so test suites can re-seed per case.
  //
  // "In production" is the app's own verdict when the provider calls this
  // (`app.inProduction`, the single authority); the NODE_ENV read is the fallback
  // for direct callers (tests, tooling) that have no booted app in hand.
  const inProduction = options?.inProduction ?? isProductionNodeEnv()
  if (store.current !== null && inProduction) {
    throw new Error(
      '@adonisjs-lasagna/sol: setConfig was called a second time in production. ' +
        'The multitenancy configuration is set once at boot and is immutable thereafter.'
    )
  }
  // WHICH ISOLATION FIELDS THE HOST ITSELF WROTE, recorded here ONLY for a config that has not been
  // through `defineConfig`, which is finding 5 of the round of 2026-11-06. Resolution is what
  // destroys the distinction: `CONFIG_DEFAULTS` folds an absent `maxTenantConnections` into the
  // constant 50 and nothing afterwards can tell that from a host that chose 50. The derived
  // connection ceiling needs it, since a number the host wrote is a claim worth refusing when the
  // server cannot hold it and a number sol invented is not.
  //
  // THIS CALL USED TO BE UNCONDITIONAL AND THAT MADE THE SEAM ANSWER BACKWARDS. On the documented
  // install the object arriving here has already been resolved by `defineConfig`, so every isolation
  // default was present and every field read as declared. `defineConfig` now records the host's own
  // literal, and the mark `resolveConfig` leaves is what tells the two callers apart; a host that
  // wrote an untyped object literal and never called `defineConfig` still records correctly, here,
  // which is the case this call was written for.
  // AND NOTHING RECORDED YET, which is root 12 of the round of 2026-11-07. The mark is
  // non-enumerable, so a spread, a `structuredClone` or a JSON round trip drops it, and
  // `export default { ...defineConfig({...}), extraKey }` is an ordinary line: the clone arrived
  // here looking unresolved and sol's own defaults were recorded as the host's declarations, which
  // reinstates finding 5's boot refusal for a host that declared nothing.
  // `hasRecordedDeclaredIsolationFields` carries the rest of the reasoning.
  if (!isResolvedBySol(config) && !hasRecordedDeclaredIsolationFields()) {
    recordDeclaredIsolationFields(config)
  }
  // Resolve here (not only in `defineConfig`) so the store is the single choke
  // point: an app that wrote an untyped config object, or a test that seeds a
  // partial one, still yields a fully-resolved `getConfig()`. `resolveConfig` is
  // idempotent, so re-resolving a config that already went through `defineConfig`
  // is a no-op.
  store.current = deepFreeze(resolveConfig(config))
}

// `__resetConfigForTests` used to live here. It now sits on the `/testing`
// barrel (src/testing/config_reset.ts): this module is public at `/config`, so
// a test-only reset exported from it was a test seam on the app-facing surface.

export function getConfig(): ResolvedMultitenancyConfig {
  const store = getStore()
  if (!store.current) {
    throw new Error('@adonisjs-lasagna/sol not configured. Add SolProvider to your providers list.')
  }
  return store.current
}
