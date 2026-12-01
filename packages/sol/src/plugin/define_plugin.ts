import type { ApplicationService } from '@adonisjs/core/types'
import type { SatelliteProviderConstructor, SatelliteProviderContract } from '../sdk/contract.js'
import type { TenantAuthorizerEntry } from './authorizer.js'
import type { TenantMiddlewareEntry } from './middleware.js'
import type { CapabilityProvision } from './capability_provision.js'
import type { TenantSchedule } from './schedule.js'
import type { ProvisionExtensionSpec } from '../isolation/vector_provisioning.js'
import type { TenantDataChangeSubscription } from '../events/tenant_data_changed.js'
import type { TenantRequestMacroSpec } from './request_macro.js'
import { pluginName, type PluginName } from '../sdk/brands.js'
import type { PluginPermission } from './plugin_permissions.js'
import { declarePluginPermissions } from './unpublished/plugin_declarations.js'
import {
  assertSeamPermitted,
  type PermissionGatedSeam,
} from './unpublished/plugin_permission_enforcement.js'
import { assertNever } from '../sdk/assert_never.js'
import { assertSatelliteApiCompatAtBoot } from '../sdk/api_version.js'
import { assertPluginApiCompatAtBoot } from './plugin_api_version.js'
import PluginBootException from './plugin_boot_exception.js'

/**
 * The union of every entry a boot-phase section can yield. The `boot()`
 * dispatcher `switch`es over `kind` exhaustively (`default: assertNever`), so
 * ADDING a seam whose entry is not handled is a COMPILE error (the closed-union
 * guarantee). Grows additively per phase (phase A: the four request-path kinds;
 * B adds schedule; C adds data-change).
 */
type PluginBootEntry =
  | TenantAuthorizerEntry
  | TenantMiddlewareEntry
  | TenantRequestMacroSpec
  | CapabilityProvision
  | TenantSchedule

/**
 * A declarative section of a {@link PluginSpec}. ALWAYS a function of the app
 * (never a bare value, since the plan removes the value overload so the type
 * has one shape), so a section can read config or resolve a dependency lazily and
 * stay app.booted-safe until `boot()` actually runs it.
 */
export type PluginSection<T> = (app: ApplicationService) => T | Promise<T>

/**
 * The declarative shape a satellite author passes to {@link definePlugin}. It
 * composes the existing extension seams plus the new ones as typed sections, and
 * collapses the ABI ceremony (the two `assert*CompatAtBoot` calls) that every
 * hand-written provider repeats today.
 *
 * `PluginSpec` grows ADDITIVELY per phase. Phase A ships the request-path fields
 * (`authorizers`, and, as their seams land in this same phase, `middleware` /
 * `requestMacros` / `provides`); B and C add theirs. A field that has no seam yet
 * simply is not on the interface.
 */
export interface PluginSpec {
  /** Short registration slug (safe identifier). Distinct from the npm package name. */
  readonly name: string
  /** Optional human-facing version, purely informational. */
  readonly version?: string
  /** The Satellite ABI this plugin was built against (`package.json#lasagnaSatellite.satelliteApi`). */
  readonly satelliteApi: number
  /** The `definePlugin` facade contract this plugin was built against (independent of `satelliteApi`). */
  readonly pluginApiVersion?: number
  /** npm package name, used only in human-facing ABI messages. Defaults to `name`. */
  readonly packageName?: string

  /**
   * Sensitive capabilities this plugin declares it needs, populated ONLY through
   * the `permission.*` builders. Surfaced at install for operator consent
   * and cross-checked against `package.json#lasagnaSatellite.permissions` by the
   * `check-plugin-permissions` guard.
   *
   * PLT-02: DECLARING ONE IS WHAT GRANTS IT. `db_write` is what lets a trusted
   * plugin's queries reach the writable connection, and `scheduler` and
   * `data_change` are what admit those seams at boot, so an undeclared seam fails
   * the deploy rather than registering. See {@link PluginPermission} for the table
   * and for the one kind sol does not mediate.
   */
  readonly permissions?: readonly PluginPermission[]

  /**
   * Set when the plugin ships native (`.node`) addons. A native addon evades the
   * worker's Node Permission Model, so `boot()` fails closed if this plugin runs
   * in a sandboxed worker (`--permission`) without `--allow-addons`. Keep it
   * in sync with `package.json#lasagnaSatellite.nativeAddons`.
   */
  readonly nativeAddons?: boolean

  // --- Phase A seams (request-path) ---
  /** Tenant-access authorizers, appended to the fail-closed authorizer chain. */
  readonly authorizers?: PluginSection<readonly TenantAuthorizerEntry[]>
  /** Route middleware stacked onto tenant/central/universal groups. */
  readonly middleware?: PluginSection<readonly TenantMiddlewareEntry[]>
  /** `request.<name>()` macros mirrored on the request. */
  readonly requestMacros?: PluginSection<readonly TenantRequestMacroSpec[]>
  /** Capabilities this plugin provides for optional cross-plugin composition. */
  readonly provides?: PluginSection<readonly CapabilityProvision[]>

  // --- Phase B seams (workers) ---
  /** Periodic ticks that fan out over active tenants. */
  readonly schedules?: PluginSection<readonly TenantSchedule[]>
  /** Postgres extensions installed into each tenant's storage on provision. */
  readonly provisionExtensions?: PluginSection<readonly ProvisionExtensionSpec[]>

  // --- Phase C seam (events) ---
  /** React to committed tenant-model writes, isolated from the write. */
  readonly onDataChange?: PluginSection<readonly TenantDataChangeSubscription[]>

  // --- lifecycle escape hatches (map onto the provider phases) ---
  readonly bind?: (app: ApplicationService) => void | Promise<void>
  readonly boot?: (app: ApplicationService) => void | Promise<void>
  readonly ready?: (app: ApplicationService) => void | Promise<void>
  readonly start?: (app: ApplicationService) => void | Promise<void>
  readonly shutdown?: (app: ApplicationService) => void | Promise<void>
}

/**
 * What `definePlugin` returns: the provider constructor AdonisJS calls, as a declaration `/plugin`
 * owns.
 *
 * It is NOT `SatelliteProviderConstructor`, which `24-layout.md`'s rule 9 sends up to `/sdk`. Every
 * satellite's provider is `export default definePlugin({...})` with its type inferred, so the name
 * tsc writes into the satellite's own declarations has to be one the satellite can reach: a provider
 * importing only `/plugin` fails declaration emit with TS2883 on a `/sdk` name. The instance type
 * stays `/sdk`'s, which is a cross-entry row ABI-08 admits.
 */
export interface PluginProviderConstructor {
  new (app: ApplicationService): SatelliteProviderContract
}

/**
 * Build a satellite provider from a declarative {@link PluginSpec}. Returns a
 * {@link PluginProviderConstructor} so a satellite's provider collapses to
 * `export default definePlugin({ ... })`.
 *
 * The returned class maps the spec onto the AdonisJS provider lifecycle:
 *  - `register()` runs the `bind` hook (bind your own singletons here).
 *  - `boot()` runs the ABI backstops, then wires every declarative section into
 *    its core registry (all present before core consumes them in `start()`),
 *    then the `boot` hook.
 *  - `start()` / `ready()` / `shutdown()` run their hooks.
 *
 * Any section resolver or lifecycle hook that throws is wrapped in a
 * {@link PluginBootException} attributed to `{ plugin, phase }`, fail-closed,
 * aborting the deploy rather than leaving the plugin half-loaded.
 *
 * This module is app.booted-safe (no static import of a booted-touching service);
 * registry classes are pulled in with a lazy `await import(...)` at `boot()` time.
 */
export function definePlugin(spec: PluginSpec): PluginProviderConstructor {
  // Validate the slug eagerly at definePlugin() call time (module load) so a bad
  // name fails fast at import, not at boot. packageName stays a plain string.
  const name: PluginName = pluginName(spec.name)
  const label = spec.packageName ?? spec.name
  // PLT-02: the declared set is recorded in the same statement that mints the name, so there is no
  // window in which a plugin exists with an identity and no declaration for the mint to read. A
  // conflicting re-declaration under one name throws HERE, at import, for the reason
  // `plugin_declarations.ts` measures: the name is what the capability mint keys on.
  const permissions: readonly PluginPermission[] = spec.permissions ?? []
  declarePluginPermissions(name, permissions)

  return class LasagnaPlugin implements SatelliteProviderContract {
    constructor(protected app: ApplicationService) {}

    async register(): Promise<void> {
      await this.#runHook('register', spec.bind)
    }

    async boot(): Promise<void> {
      // ABI + facade-contract backstops. Fail-closed on a core too old (throws,
      // aborting the deploy before any section wires). configure gates ABI once
      // at install; these are the runtime backstop for a later core downgrade.
      assertSatelliteApiCompatAtBoot({ satelliteApi: spec.satelliteApi }, label)
      assertPluginApiCompatAtBoot(spec.pluginApiVersion, label)

      // A native-addon plugin cannot run in a Permission-Model worker without
      // --allow-addons. Inert in the API process (no --permission); aborts a
      // sandboxed worker deploy. No-op unless the plugin declares native addons.
      if (spec.nativeAddons) {
        const { assertNativeAddonsSandboxable } = await import('./unpublished/worker_sandbox.js')
        assertNativeAddonsSandboxable(name)
      }

      for (const entry of await this.#collectBootEntries()) {
        await this.#registerEntry(entry)
      }

      await this.#registerProvisionExtensions()

      await this.#runHook('boot', spec.boot)
    }

    async start(): Promise<void> {
      await this.#runHook('start', spec.start)
    }

    async ready(): Promise<void> {
      await this.#subscribeDataChange()
      await this.#runHook('ready', spec.ready)
    }

    async shutdown(): Promise<void> {
      await this.#runHook('shutdown', spec.shutdown)
    }

    /** Resolve every present boot-phase section into one flat entry list. */
    async #collectBootEntries(): Promise<PluginBootEntry[]> {
      const entries: PluginBootEntry[] = []
      if (spec.authorizers) {
        entries.push(...(await this.#resolveSection('authorizers', spec.authorizers)))
      }
      if (spec.middleware) {
        entries.push(...(await this.#resolveSection('middleware', spec.middleware)))
      }
      if (spec.requestMacros) {
        entries.push(...(await this.#resolveSection('requestMacros', spec.requestMacros)))
      }
      if (spec.provides) {
        entries.push(...(await this.#resolveSection('provides', spec.provides)))
      }
      if (spec.schedules) {
        entries.push(...(await this.#resolveSection('schedules', spec.schedules)))
      }
      return entries
    }

    /**
     * Route one entry to its seam. The `switch` is CLOSED: `default:
     * assertNever(entry)` makes an unhandled `kind` a compile error, so a new seam
     * cannot silently no-op. Registry classes (and the request-macro installer)
     * are imported lazily so this module stays app.booted-safe.
     */
    async #registerEntry(entry: PluginBootEntry): Promise<void> {
      switch (entry.kind) {
        case 'authorizer': {
          const { default: AuthorizerRegistry } =
            await import('./unpublished/authorizer_registry.js')
          // Thread the plugin's own name so PLT-01's mint at invocation time knows whom it is
          // minting for. This was the one seam of the five that registered without a name, and the
          // identity used to arrive through the execution scope PLT-01 deletes.
          ;(await this.app.container.make(AuthorizerRegistry)).register(entry, name)
          return
        }
        case 'middleware': {
          const { default: TenantMiddlewareRegistry } =
            await import('./unpublished/tenant_middleware_registry.js')
          ;(await this.app.container.make(TenantMiddlewareRegistry)).register(entry)
          return
        }
        case 'capability': {
          const { default: CapabilityRegistry } =
            await import('./unpublished/capability_registry.js')
          // Thread the plugin's own name so the registry can allowlist-gate a
          // `sensitive` provision against TRUSTED_SATELLITES. Ordinary
          // provisions ignore it.
          ;(await this.app.container.make(CapabilityRegistry)).register(entry, name)
          return
        }
        case 'requestMacro': {
          const { registerTenantRequestMacro } = await import('../http/request_macros.js')
          // F81: the name reaches the macro installer so the invocation PLT-01 mints for is
          // attributed, and so a macro's deadline and signal come from sol rather than from the
          // author. This seam was `registerTenantRequestMacro(entry)` with no identity anywhere.
          registerTenantRequestMacro(entry, name)
          return
        }
        case 'schedule': {
          // PLT-02: `scheduler` is a REGISTRATION permission, so the declaration is checked here
          // rather than folded into a capability. A tick runs with no request, so there is no
          // invocation whose posture could carry it, and the act a declaration admits is this one.
          this.#assertSeamPermitted('schedule')
          const { default: TenantSchedulerService } =
            await import('../jobs/unpublished/tenant_scheduler_service.js')
          ;(await this.app.container.make(TenantSchedulerService)).register(entry)
          return
        }
        default:
          return assertNever(entry, 'plugin entry kind')
      }
    }

    /**
     * Register an `after('provision')` hook that installs each declared Postgres
     * extension into a newly-provisioned tenant's storage. Identifiers are
     * validated HERE, at boot, so a typo'd / hostile extension name fails the deploy
     * rather than the first tenant provision. The hook is fail-open by the
     * HookRegistry after-hook contract (a throw is logged, not propagated), so a
     * per-tenant install failure surfaces without aborting the tenant's own
     * provisioning; the throw makes that failure visible in the logs.
     */
    async #registerProvisionExtensions(): Promise<void> {
      if (!spec.provisionExtensions) return
      const specs = await this.#resolveSection('provisionExtensions', spec.provisionExtensions)
      if (specs.length === 0) return
      try {
        const { assertSafeIdentifier } = await import('../sdk/guarded_identifier.js')
        for (const ext of specs) {
          assertSafeIdentifier(ext.name, 'extension name')
          if (ext.schema !== undefined) assertSafeIdentifier(ext.schema, 'extension schema')
        }
        const { provisionExtension } = await import('../isolation/vector_provisioning.js')
        const { default: HookRegistry } = await import('../sdk/hook_registry.js')
        const hooks = await this.app.container.make(HookRegistry)
        // F26: the plugin's own name reaches the registry, so the deadline, the signal and the
        // attribution the invoker now gives every hook are attributed to THIS plugin rather than to
        // the host. This is the one hook sol registers on a plugin's behalf, and before wave 5 an
        // `after('provision')` failure here was logged with the phase and the event and nothing
        // that said which plugin's extension had failed to install.
        hooks.after(
          'provision',
          async (ctx) => {
            for (const ext of specs) {
              const summary = await provisionExtension(ext, { tenantIds: [ctx.tenant.id] })
              if (summary.failed > 0) {
                throw new Error(
                  `plugin "${name}": extension "${ext.name}" failed to provision for tenant ` +
                    `${ctx.tenant.id}`
                )
              }
            }
          },
          name
        )
      } catch (error) {
        throw new PluginBootException(`plugin "${name}" failed to register provisionExtensions`, {
          plugin: name,
          phase: 'provisionExtensions',
          cause: error,
        })
      }
    }

    /**
     * Subscribe the plugin's `onDataChange` handlers to the TenantDataChanged event.
     * Runs in `ready()` (the emitter is fully constructed only then). The
     * subscription wiring (filters + fail-open + per-tenant failure metric) lives
     * in `plugin_data_change.ts` so this no-any surface stays a typed call.
     */
    async #subscribeDataChange(): Promise<void> {
      if (!spec.onDataChange) return
      const subs = await this.#resolveSection('onDataChange', spec.onDataChange)
      // PLT-02: `data_change` is the other REGISTRATION permission, and the only one whose PAYLOAD is
      // part of what it discloses. `permission.dataChange('users')` consents to writes on one model;
      // a subscription with `models` omitted observes every model's writes, so each subscription is
      // held against the declared model set and an unscoped one is refused rather than widened.
      for (const sub of subs) this.#assertSeamPermitted('dataChange', sub.models)
      const { subscribeDataChange } = await import('./unpublished/plugin_data_change.js')
      await subscribeDataChange(this.app, name, subs)
    }

    /**
     * PLT-02's registration choke, wrapped so a refusal is attributed like every other boot failure.
     *
     * Discipline rule 5 wants one failure function rather than a bare throw, and the one this class
     * already has is {@link PluginBootException} with a phase. `permissions` is the phase, because
     * what failed is the declaration and not the seam: the seam is well formed and the plugin never
     * said it would register one.
     */
    // @sol-invariant PLT-02 choke
    #assertSeamPermitted(seam: PermissionGatedSeam, scope?: readonly string[] | undefined): void {
      try {
        assertSeamPermitted(seam, name, permissions, scope)
      } catch (error) {
        throw new PluginBootException(
          `plugin "${name}" registers a "${seam}" seam it did not declare a permission for`,
          { plugin: name, phase: 'permissions', cause: error }
        )
      }
    }
    // @sol-invariant-end PLT-02

    /** Run a declarative section's factory, wrapping any throw as a boot failure. */
    async #resolveSection<T>(phase: string, section: PluginSection<T>): Promise<T> {
      try {
        return await section(this.app)
      } catch (error) {
        throw new PluginBootException(`plugin "${name}" section "${phase}" failed to resolve`, {
          plugin: name,
          phase,
          cause: error,
        })
      }
    }

    /** Run a lifecycle hook, wrapping any throw as an attributed boot failure. */
    async #runHook(
      phase: string,
      hook?: (app: ApplicationService) => void | Promise<void>
    ): Promise<void> {
      if (!hook) return
      try {
        await hook(this.app)
      } catch (error) {
        throw new PluginBootException(`plugin "${name}" ${phase}() hook failed`, {
          plugin: name,
          phase,
          cause: error,
        })
      }
    }
  }
}
