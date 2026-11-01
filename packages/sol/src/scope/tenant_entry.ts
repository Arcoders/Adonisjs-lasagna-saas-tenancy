import app from '@adonisjs/core/services/app'
import BootstrapperRegistry from './bootstrapper_registry.js'
import TenantLogContext from '../observability/tenant_log_context.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import { tenancyCache } from '../boot/tenancy_seam.js'
import {
  leaseTenantConnection,
  releaseTenantConnectionLease,
} from '../isolation/unpublished/process_connection_budget.js'
import type { BootstrapperContext } from '../types/bootstrapper.js'
import type { ActiveTenantScope } from '../types/scope.js'

/**
 * The half of a tenant door that is the same whoever opened it: connect the tenant, bind the scope,
 * run the bootstrappers.
 *
 * WHY IT IS A MODULE AND NOT TWO COPIES, which is the only reason it exists. Until SCP-05 there was
 * one door, `tenancy.run`, and this code was its body. `session.enterTenant` is a second door: it
 * classifies through the same LIF-02 mint, binds the same `AsyncLocalStorage` store and fires the
 * same host bootstrappers, and differs only in that it checks a grant first, sets
 * `08-scope.md`'s SCP-05 actor and writes an entry row. Copying ten lines into it would have put the
 * connect-then-bind ordering in two places, and that ordering is load bearing in a way a reader does
 * not see from either copy alone: `BootstrapperRegistry.runScoped` unwinds a partial `enter` chain,
 * so a bootstrapper that runs before the connection is registered reaches an adapter that fails
 * closed.
 *
 * IT LIVES IN `src/scope/` BECAUSE THAT DIRECTORY IS OWNED BY NO ENTRY, and that is the layout doing
 * the work rather than a comment asking for it. `.` owns `src` and MFT-07's rule 1 is not recursive,
 * which ABI-08 measured on SCP-05's first commit, so a function here is importable by no host and no
 * satellite. That matters for this one specifically: {@link bindTenantScope} takes an
 * `ActiveTenantScope` and binds it with no check of its own, so it is the one function in the
 * package for which being unpublished IS the control. `tenancy.run` and `tenancy.runForRequest`
 * reach it; a caller reaches them.
 *
 * THE TWO SINGLETONS ARE READ THROUGH `boot/tenancy_seam.ts` AND NOT CACHED HERE. That module is
 * where they live so `__configureTenancyForTests` can assign both without publishing a process-wide
 * mutator from `src/`, and a second cache in this file would be a second answer to "which log
 * context is live" the day a spec injected one.
 */
async function logContext(): Promise<TenantLogContext> {
  if (!tenancyCache.logCtx) tenancyCache.logCtx = await app.container.make(TenantLogContext)
  return tenancyCache.logCtx
}

async function bootstrappers(): Promise<BootstrapperRegistry> {
  if (!tenancyCache.registry) tenancyCache.registry = await app.container.make(BootstrapperRegistry)
  return tenancyCache.registry
}

/**
 * Ensure the active isolation driver has registered this tenant's connection before any model query
 * routes to it. `TenantAdapter` asserts the connection exists and fails closed otherwise, so this is
 * the convenience that makes the background path work without the caller remembering to connect.
 *
 * If no isolation driver is registered yet (an unbooted unit-test context), skip silently: the
 * adapter remains the hard guarantee. A driver that IS registered but whose `connect()` fails (a
 * real backend outage) propagates.
 */
export async function ensureTenantConnected(
  scope: ActiveTenantScope,
  opts: { bypassSoftCap?: boolean }
): Promise<void> {
  let driver
  try {
    driver = await getActiveDriver()
  } catch {
    return
  }
  await driver.connect(scope, opts)
}

/**
 * Bind `scope` to the `AsyncLocalStorage` store and run `fn` inside the bootstrapper lifecycle.
 *
 * Inside `fn`, `tenancy.currentScope()` answers with this scope, which is what lets SCP-01's horizon
 * and SCP-05's actor be read back PER QUERY rather than trusted at entry. All registered
 * `TenantBootstrapper`s have `enter()` invoked in registration order and `leave()` in reverse on the
 * way out; if an `enter()` throws, `runScoped` unwinds the partial chain and the original error
 * propagates.
 */
export async function bindTenantScope<T>(
  scope: ActiveTenantScope,
  ctx: BootstrapperContext,
  fn: () => T | Promise<T>
): Promise<T> {
  const logCtx = await logContext()
  const registry = await bootstrappers()
  // F87'S LEASE IS TAKEN AND GIVEN BACK BY THIS FUNCTION, which is the whole of why it is a lease
  // and not a leak. The ledger row says `connect()` should register it, and the completion of that
  // sentence is a release somebody else has to remember: the `request.tenant()` macro mints a scope,
  // connects, and memoizes it for a guard middleware a route group is allowed not to have, so a
  // lease taken at the connection would have outlived its request by the whole SCP-01 horizon on
  // that host. Here the two halves cannot be separated by any caller, the `finally` runs however
  // `fn` settled, and the scope's horizon bounds even a lease this process somehow fails to return.
  // The name is leased rather than the connection, so it holds whether the body opens the connection
  // before or after this line.
  const leased = await leasedConnectionName(scope)
  if (leased !== undefined) leaseTenantConnection(leased, scope)
  try {
    return await logCtx.run(scope, () => registry.runScoped(ctx, fn))
  } finally {
    if (leased !== undefined) releaseTenantConnectionLease(leased, scope)
  }
}

/**
 * The connection name this scope would be holding, or `undefined` when there is no driver to ask.
 *
 * Asking the driver rather than rebuilding `${prefix}${id}` is the same reason `ReadReplicaService`
 * asks it: `rowscope-pg`'s primary is the shared central connection and the hand-rolled name would
 * name nothing. An unbooted process has no registry, and a scope bound there holds no connection, so
 * there is nothing to lease.
 */
async function leasedConnectionName(scope: ActiveTenantScope): Promise<string | undefined> {
  try {
    const driver = await getActiveDriver()
    return driver.connectionName(scope.tenant.id)
  } catch {
    return undefined
  }
}
