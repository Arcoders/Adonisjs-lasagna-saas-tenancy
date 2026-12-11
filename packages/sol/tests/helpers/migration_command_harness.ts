import { __setActiveDriverRegistryForTests } from '../../src/isolation/unpublished/active_driver_seam.js'
import { TENANT_REPOSITORY } from '../../src/types/contracts.js'
import { MockTenantRepository } from '../../src/testing/mock_repository.js'
import { setConfig } from '../../src/config.js'
import TenantMigrated from '../../src/events/tenant_migrated.js'
import HookRegistry from '../../src/sdk/hook_registry.js'
import type IsolationDriverRegistry from '../../src/isolation/registry.js'
import type { MigrateOptions } from '../../src/isolation/driver.js'
import type { ActiveTenantScope } from '../../src/types/scope.js'
import type { MultitenancyConfig } from '../../src/types/config.js'
import type { TenantMetadata, TenantModelContract } from '../../src/types/contracts.js'

/**
 * The seams the five per-tenant migration commands share, in one place.
 *
 * WHY THIS IS A SHARED HELPER WHEN EVERY OTHER COMMAND SPEC KEEPS ITS DOUBLES LOCAL. The house
 * pattern is a local `seeded` and a local `installDriver` per spec, and it is the right default:
 * a double written beside its cases cannot drift into serving a command it was not read against.
 * These five are the exception because their seam set is identical and large. `tenant:migrate`,
 * `tenant:migrate:rollback`, `tenant:migrate:fresh`, `migration:tenant:run` and
 * `migration:tenant:rollback` each need the repository, an isolation driver answering `connect`,
 * `migrate` and for one of them `reset`, a `HookRegistry` the container constructs, a stand-in for
 * `TenantMigrated.dispatch` and a booted config. Five copies of that would be five places for the
 * driver double to stop resembling the interface, and the whole point of these specs is that the
 * five commands DIFFER, which is only legible when what they share is spelled once.
 *
 * WHAT IT DELIBERATELY DOES NOT DO is assert. Every function here records and returns the record,
 * so each spec decides what its command was supposed to do with it.
 */

/** One call the driver received, with the fields a case actually reads off it. */
export interface DriverCall {
  readonly method: 'connect' | 'migrate' | 'reset' | 'provision' | 'destroy'
  readonly tenantId: string
  readonly direction?: string
  readonly dryRun?: boolean
  readonly disableLocks?: boolean
  readonly extraMigrationPaths?: readonly string[] | undefined
}

export interface MigrationDriverOptions {
  /** Tenant ids whose `migrate` throws, so a case can isolate one failure in a sweep. */
  readonly failMigrateFor?: readonly string[]
  /** Tenant ids whose `connect` throws, which fails earlier than a migration can. */
  readonly failConnectFor?: readonly string[]
  /** Tenant ids whose `reset` throws, which only `tenant:migrate:fresh` reaches. */
  readonly failResetFor?: readonly string[]
  /** Tenant ids whose `provision` throws, which `tenant:reprovision` and the healer reach. */
  readonly failProvisionFor?: readonly string[]
  /** Tenant ids whose `destroy` throws, which only `tenant:purge-expired` reaches. */
  readonly failDestroyFor?: readonly string[]
  /**
   * Leave `provision` OFF the double entirely, so `isProvisionableDriver` answers false.
   *
   * That predicate is a `typeof driver.provision === 'function'` check and nothing else, so the
   * absence of the method IS the non-provisionable driver, which is `rowscope-pg` in production. A
   * case that wants that arm cannot get it by making `provision` throw.
   */
  readonly notProvisionable?: boolean
  /**
   * The driver's `name`, which some consumers branch on rather than asking the driver anything.
   *
   * `isolation/vector_provisioning.ts` compares it against the literal `'sqlite-memory'` to decide
   * that an extension is not applicable at all, so that arm is reachable only by naming the double.
   */
  readonly name?: string
  /** The message a thrown call carries, so a case can assert the operator sees it. */
  readonly message?: string
}

/**
 * Install a driver double and collect what it was asked to do.
 *
 * The registry is injected through the published test mutator, which four isolation specs and
 * `destroy_tenant.spec.ts` already use, and the cache it writes is process wide: a spec that
 * installs one owes `__resetActiveDriverCache()` in its teardown or the NEXT spec's driver is this
 * one.
 */
export function installMigrationDriver(options: MigrationDriverOptions = {}): DriverCall[] {
  const calls: DriverCall[] = []
  const boom = (id: string, list: readonly string[] | undefined) => {
    if (list?.includes(id) === true) {
      throw new Error(options.message ?? 'driver refused')
    }
  }

  __setActiveDriverRegistryForTests({
    active: () => ({
      name: options.name ?? 'schema-pg',
      connect: async (scope: ActiveTenantScope) => {
        calls.push({ method: 'connect', tenantId: scope.tenantId })
        boom(scope.tenantId, options.failConnectFor)
      },
      migrate: async (scope: ActiveTenantScope, opts: MigrateOptions) => {
        calls.push({
          method: 'migrate',
          tenantId: scope.tenantId,
          direction: String((opts as { direction?: unknown }).direction),
          dryRun: Boolean((opts as { dryRun?: unknown }).dryRun),
          disableLocks: Boolean((opts as { disableLocks?: unknown }).disableLocks),
          extraMigrationPaths: opts.extraMigrationPaths,
        })
        boom(scope.tenantId, options.failMigrateFor)
      },
      reset: async (scope: ActiveTenantScope) => {
        calls.push({ method: 'reset', tenantId: scope.tenantId })
        boom(scope.tenantId, options.failResetFor)
      },
      // `destroy` takes the TENANT and not a scope, which is the one asymmetry in this interface
      // and the reason this double cannot read `scope.tenantId` uniformly.
      destroy: async (tenant: { id: string }) => {
        calls.push({ method: 'destroy', tenantId: tenant.id })
        boom(tenant.id, options.failDestroyFor)
      },
      ...(options.notProvisionable === true
        ? {}
        : {
            provision: async (scope: ActiveTenantScope) => {
              calls.push({ method: 'provision', tenantId: scope.tenantId })
              boom(scope.tenantId, options.failProvisionFor)
            },
          }),
    }),
  } as unknown as IsolationDriverRegistry)

  return calls
}

/** The calls of one method, in the order the driver received them. */
export const callsTo = (calls: readonly DriverCall[], method: DriverCall['method']) =>
  calls.filter((call) => call.method === method)

/** The tenant ids a method was called for, in order. */
export const tenantsOf = (calls: readonly DriverCall[], method: DriverCall['method']) =>
  callsTo(calls, method).map((call) => call.tenantId)

/**
 * The container binding every one of the five needs.
 *
 * The tenant array is TYPED rather than inferred from the builder, because
 * `ReturnType<typeof buildTestTenant>` instantiates that generic with its constraint instead of its
 * default and yields `TenantModelContract<object>`, which the repository contract this binding
 * declares does not accept.
 */
export const wiredTenants = (
  seeded: TenantModelContract<TenantMetadata>[],
  hooks?: HookRegistry
) => ({
  bind: (kernel: { app: { container: { bindValue(key: never, value: unknown): void } } }) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY as never, new MockTenantRepository(seeded))
    // These commands reach the registry through the GLOBAL `app` service rather than `this.app`,
    // and the two are the same container under an Ignitor-created application, which is what lets a
    // binding made here be the one `app.container.make(HookRegistry)` answers with. Without a
    // binding the container CONSTRUCTS a registry, which is a real registry holding no hooks, so a
    // case that wants to watch a hook fire has to supply one.
    if (hooks !== undefined) kernel.app.container.bindValue(HookRegistry as never, hooks)
  },
})

/** A registry recording which phase and event each hook saw, for the hook-ordering cases. */
export function recordingHooks(): {
  readonly registry: HookRegistry
  readonly fired: { phase: 'before' | 'after'; tenantId: string; direction: unknown }[]
} {
  const fired: { phase: 'before' | 'after'; tenantId: string; direction: unknown }[] = []
  const registry = new HookRegistry()
  registry.before('migrate', (async (ctx: { tenant: { id: string }; direction: unknown }) => {
    fired.push({ phase: 'before', tenantId: ctx.tenant.id, direction: ctx.direction })
  }) as never)
  registry.after('migrate', (async (ctx: { tenant: { id: string }; direction: unknown }) => {
    fired.push({ phase: 'after', tenantId: ctx.tenant.id, direction: ctx.direction })
  }) as never)
  return { registry, fired }
}

/**
 * Replace `TenantMigrated.dispatch` and collect what was dispatched.
 *
 * The same arrangement `create_tenant.spec.ts` uses for its own job, and for the same reason it
 * states: there is no queue in this tier, the dispatch is a static on the event class, and leaving
 * it replaced makes the NEXT spec's dispatch this one's. The returned function restores it and
 * belongs in a teardown.
 */
export function stubMigratedEvent(): {
  readonly dispatched: { tenantId: string; direction: string }[]
  readonly restore: () => void
} {
  const dispatched: { tenantId: string; direction: string }[] = []
  const original = TenantMigrated.dispatch
  Object.assign(TenantMigrated, {
    dispatch: async (tenant: { id: string }, direction: string) => {
      dispatched.push({ tenantId: tenant.id, direction })
    },
  })
  return { dispatched, restore: () => Object.assign(TenantMigrated, { dispatch: original }) }
}

/**
 * The config these commands read, which is the minimum that lets a tenant's `schemaName` getter
 * answer and `tenant:migrate:fresh` build a seeder connection name.
 */
export function bootedMigrationConfig(): void {
  setConfig(
    {
      centralConnectionName: 'central',
      backofficeConnectionName: 'backoffice',
      backofficeSchemaName: 'backoffice',
      tenantSchemaPrefix: 'tenant_',
      tenantConnectionNamePrefix: 'tenant_',
    } as MultitenancyConfig,
    { inProduction: false }
  )
}
