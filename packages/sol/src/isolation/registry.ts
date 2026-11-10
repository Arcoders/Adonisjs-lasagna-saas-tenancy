import ExtensionRegistry from '../sdk/extension_registry.js'
import {
  ISOLATION_CONTRACT_VERSION,
  type IsolationDriver,
  type IsolationDriverName,
} from './driver.js'
import {
  assertDriverProtection,
  assertDriverCatalog,
} from './unpublished/validate_driver_protection.js'

/**
 * Holds the active `IsolationDriver` plus any alternates registered by user
 * code. The provider seeds the active driver from config; tests can swap
 * drivers via {@link IsolationDriverRegistry.use} for hermetic runs.
 */
export default class IsolationDriverRegistry extends ExtensionRegistry<string, IsolationDriver> {
  #activeName: string | undefined

  protected readonly surfaceLabel = 'isolation driver'
  protected override readonly collisionHint = ' Pass { override: true } to replace it.'

  protected override get surfaceContractVersion(): number {
    return ISOLATION_CONTRACT_VERSION
  }

  /**
   * Presence gate for the isolation contract v2 required member `tableLocation`
   * (EXT-2), run UNCONDITIONALLY at registration. `assertContractCompat` only
   * WARNS for a driver declaring an older version (`v1 < v2`) or no version at all,
   * so the `v1 -> v2` bump ALONE would let a driver missing `tableLocation` register
   * and then crash the first time a satellite asks it where a tenant's data lives.
   * The base runs this independent of the version comparison, so v1, unversioned,
   * and too-old-declared drivers are all caught here. Method presence is necessary
   * but not sufficient: a wrong-shaped `tableLocation` still passes, which the
   * per-driver conformance spec (placement.connectionName === connectionName)
   * backstops.
   */
  protected override assertShape(driver: IsolationDriver): void {
    // LIF-02's half of this gate, and it is a REFUSAL rather than the base's warning because the v3
    // bump cannot be proxied by a method presence check the way v2's could. v3 changed four
    // PARAMETERS, from `TenantModelContract` to the branded `ActiveTenantScope`, and added no member,
    // so a v2 driver satisfies every presence test and then reads `scope.id` as `undefined` and builds
    // a connection name out of it. That is a cross-tenant routing fault rather than a crash, which is
    // the one class a warning must not be the answer to. An unversioned driver is refused by the same
    // comparison, which is the honest reading of a driver that never said what it was built against.
    const declared = driver.contractVersion ?? 0
    if (declared < ISOLATION_CONTRACT_VERSION) {
      throw new Error(
        `IsolationDriverRegistry: driver "${driver.name}" declares isolation contract ` +
          `v${declared || 'none'} and this core requires v${ISOLATION_CONTRACT_VERSION}. ` +
          `v4 adds the required \`protection\` record (ISO-05), the driver's answer to what each ` +
          `isolation plane's engine-level backstop is; v3 took an ActiveTenantScope where v2 took a ` +
          `tenant model on connect(), provision(), reset() and migrate(). Answer for all three ` +
          `planes, accept the scope, read the tenant from scope.tenant, and set ` +
          `contractVersion: ${ISOLATION_CONTRACT_VERSION}.`
      )
    }
    // ISO-05's registration-time half, and it is a SEPARATE check from the version comparison above
    // rather than implied by it, which is the lesson the v2 bump recorded in this file's docblock: a
    // version is a claim a driver makes about itself, so a driver declaring v4 with two planes
    // answered out of three satisfies the comparison and still derives a short protected set. The
    // same reasoning that put `tableLocation`'s presence check here unconditionally puts this one
    // here.
    assertDriverProtection(driver)
    // ISO-06's second required member, asked at the same choke and for the same reason v4's was:
    // a driver a host wrote in plain JavaScript never met the type, and its answer decides whether
    // the row-policy probe runs at all.
    assertDriverCatalog(driver)
    if (typeof driver.tableLocation !== 'function') {
      throw new Error(
        `IsolationDriverRegistry: driver "${driver.name}" does not implement tableLocation() ` +
          `(required by isolation contract v${ISOLATION_CONTRACT_VERSION}). Implement it to ` +
          `return the placement variant for your storage shape (schema/database/rowscope/` +
          `connection) and set contractVersion: ${ISOLATION_CONTRACT_VERSION}.`
      )
    }
  }

  register(driver: IsolationDriver, opts: { activate?: boolean; override?: boolean } = {}): this {
    const name = this.assertRegistrable(driver, opts)
    this.entries.set(name, driver)
    if (opts.activate || !this.#activeName) {
      this.#activeName = name
    }
    return this
  }

  /**
   * Switch the active driver to the named one. Throws if not registered.
   *
   * The parameter was `IsolationDriverName | string` until wave 6, and the union added NOTHING: the
   * alias is already `(typeof ISOLATION_DRIVERS)[number] | (string & {})`, so it accepts a host's
   * own driver name either way. What the bare `string` did was collapse the union to `string`, which
   * costs the four built-in names as suggestions at every call site and leaves a typo
   * indistinguishable from a custom registration until the throw below. This is one of the two sites
   * `12-contracts.md`'s CTR-08 observed in the old core at `services/isolation/registry.ts:58` and
   * `:85`, carried into sol unchanged, and found here by `check-closed-record-keys.mjs` on its first
   * real run.
   */
  use(name: IsolationDriverName): this {
    if (!this.entries.has(name)) {
      throw new Error(
        `IsolationDriverRegistry: driver "${name}" is not registered. ` +
          `Available: ${[...this.entries.keys()].join(', ') || '(none)'}`
      )
    }
    this.#activeName = name
    return this
  }

  active(): IsolationDriver {
    if (!this.#activeName) {
      throw new Error(
        'IsolationDriverRegistry: no active driver. ' +
          'Register one in your provider before resolving the active driver.'
      )
    }
    const driver = this.entries.get(this.#activeName)
    if (!driver) {
      throw new Error(
        `IsolationDriverRegistry: active driver "${this.#activeName}" was unregistered.`
      )
    }
    return driver
  }

  /**
   * The second of CTR-08's two carried registry sites. See `use` above for why the union went.
   *
   * The reference is a code span and not an `@link`, because api-extractor resolves a link against
   * the package's EXPORTS and `use` is a method on this class, so the tag reported
   * `ae-unresolved-link` and the golden gate refused the whole entry over it.
   */
  get(name: IsolationDriverName): IsolationDriver | undefined {
    return this.entries.get(name)
  }

  list(): readonly string[] {
    return [...this.entries.keys()]
  }

  override clear(): this {
    super.clear()
    this.#activeName = undefined
    return this
  }
}

export { IsolationDriverRegistry }
