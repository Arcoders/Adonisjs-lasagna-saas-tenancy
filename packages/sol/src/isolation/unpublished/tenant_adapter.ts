import type { Database } from '@adonisjs/lucid/database'
import type { LucidModel, LucidRow, ModelAdapterOptions } from '@adonisjs/lucid/types/model'
import { emitIsthmusEvent } from '../../isthmus/audit.js'
import { getConfig } from '../../config.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import ScopedTransactionMismatchException from '../../exceptions/scoped_transaction_mismatch_exception.js'
import type { ClientScopeRefusal } from '../../exceptions/scoped_transaction_mismatch_exception.js'
import { activePluginCapabilities } from '../../plugin/unpublished/plugin_capabilities.js'
import { assertPlatformSessionOpen } from '../../scope/platform_session.js'
import { scopeOfClient } from '../../scope/scoped_transaction.js'
import { tokenizeTenantId } from '../../sdk/tenant_token.js'
import { tenancy } from '../../tenancy.js'
import { platformSessionOfClient } from './platform_transaction.js'
import { routeTenantPlane } from './tenant_plane_routing.js'
import TenantContextResolver, {
  assertScopeWithinHorizon,
} from '../../identity/tenant_context_resolver.js'
import type IsolationDriverRegistry from '../registry.js'
import type TenantResolverRegistry from '../../identity/registry.js'
import type { Plane } from '../../types/isolation_kind.js'
import { planeOf } from '../../models/plane.js'
import DefaultLucidAdapter from './default_lucid_adapter.js'

/**
 * Routes Lucid model queries to the right per-tenant connection by asking the
 * active `IsolationDriver` for the connection name. The adapter is the thin seam
 * between two owners: tenant-id resolution and the ContextSeal live in
 * {@link TenantContextResolver}; connection ownership (the pool, the read-only
 * firewall clone, and the "is this tenant connection established?" check) lives in
 * the driver. So the routing path is: resolve the id, ask the driver for a client,
 * return it. An explicit `options.client`/`connection` short-circuits both.
 */
export default class TenantAdapter extends DefaultLucidAdapter {
  readonly #context: TenantContextResolver

  constructor(
    db: Database,
    private readonly drivers: IsolationDriverRegistry,
    resolvers?: TenantResolverRegistry
  ) {
    super(db)
    this.#context = new TenantContextResolver(resolvers)
  }

  /**
   * The unified adapter routes by the model's declarative `static plane`, read through ISO-01's
   * total `planeOf`. Backoffice models are schema-qualified at query time; central and tenant models
   * are not. Other ORM operations (insert, update, delete, refresh) inherit the base adapter and
   * route purely by connection, exactly as before.
   *
   * THERE IS NO DEFAULT HERE ANY MORE, and that is ISO-01's whole behaviour change at this file. The
   * read was `resolveIsolationKind`, whose body ended `?? 'tenant'`, so a model that declared
   * nothing was routed into per-tenant storage on its first query with nothing said. `planeOf`
   * throws instead, naming the model, which is the fail posture ISO-01 states: compile failure at the
   * registration site, and one runtime refusal for the two spellings the compiler accepts that leave
   * the value undefined.
   */
  override query(modelConstructor: LucidModel, options?: ModelAdapterOptions): any {
    const client = this.modelConstructorClient(modelConstructor, options)
    // NO PER-STATEMENT WRAPPER HERE ANY MORE, changed 2026-11-05 by findings 7 and 8 of the round of
    // 2026-11-04. SCP-05's check and SCP-04's statement-time compare used to be wrapped onto this
    // one builder, which covered only the builders this method created: a relation's own builder, a
    // `preload`'s second statement and a `clone` reached the engine unchecked. Both now live on
    // Lucid's query-builder PROTOTYPE, installed once from the provider's boot, so every builder
    // including every relation subclass is covered by inheritance. `statement_gate.ts` carries the
    // measurement that chose a prototype over Lucid's own hooks, and the reason the `clone` wrapper
    // this method used to need no longer exists.
    const builder = client.modelQuery(modelConstructor)
    if (planeOf(modelConstructor) === 'backoffice') {
      return builder.withSchema(getConfig().backofficeSchemaName)
    }
    return builder
  }

  /**
   * SCP-05's per-statement check on the four write paths, which are this adapter's own async
   * methods and need no builder surgery at all.
   *
   * `insert`, `update`, `delete` and `refresh` bypass `query()` entirely: each builds its query
   * through `queryForInstance` and awaits it HERE, in a method of this class. So the gate is an
   * ordinary `await` before `super`, and the four overrides exist for no other reason. The read
   * path cannot do this, because `query()` hands a builder back and the statement runs later.
   */
  override async insert(instance: LucidRow, attributes: any): Promise<void> {
    await assertPlatformActorStillOpen()
    await super.insert(instance, attributes)
  }

  override async update(instance: LucidRow, dirty: any): Promise<void> {
    await assertPlatformActorStillOpen()
    await super.update(instance, dirty)
  }

  override async delete(instance: LucidRow): Promise<void> {
    await assertPlatformActorStillOpen()
    await super.delete(instance)
  }

  override async refresh(instance: LucidRow): Promise<void> {
    await assertPlatformActorStillOpen()
    await super.refresh(instance)
  }

  /**
   * Schema-qualify a backoffice model's write/refresh query, SYMMETRIC with the
   * read qualification in `query()`. `insert`/`update`/`delete`/`refresh` bypass
   * `query()`, so without this a backoffice ORM write resolves its schema through
   * the `backoffice` connection's search_path, which the package never sets, only
   * the host does. A host that mis- or un-sets it would silently write to the
   * wrong schema while reads (already pinned) still target `backoffice`, so the
   * divergence reads as data loss. Explicit `.withSchema` pins every backoffice
   * write to `backoffice.<table>` independent of search_path, closing the
   * read/write asymmetry. `backoffice.<table>` is what the raw-SQL satellite
   * writers already emit, so this brings the ORM path in line with them.
   */
  protected override queryForInstance(
    instance: LucidRow,
    action: 'insert' | 'update' | 'delete' | 'refresh'
  ): any {
    const modelConstructor = instance.constructor as unknown as LucidModel

    // SCP-04 ON THE INSTANCE ROUTE, which is the other half of finding 8 of the round of
    // 2026-11-04. Lucid builds an instance's query from `instance.$trx` when one is set, and that
    // path never reaches `modelConstructorClient`, so the compare was skipped for every `insert`,
    // `update`, `delete` and `refresh` performed on a model the caller had attached a transaction
    // to. `tenant_a_row.useTransaction(trxFromAnotherScope)` then wrote through that transaction
    // with no refusal, which is the write half of the same F94 shape the read half above describes.
    //
    // It runs BEFORE `super`, because `super.queryForInstance` is what reads `$trx`, and a compare
    // after it would be judging a query that is already attached to the client it should have
    // refused.
    // SCP-01 ON THE INSTANCE WRITE ROUTE, the other half of finding 10. Lucid builds an instance's
    // query from `instance.$trx` when one is set, so this route never reaches
    // `modelConstructorClient` and never compared the horizon: `row.useTransaction(trx)` followed by
    // `row.save()` wrote for the whole life of the transaction with no bound, and that is the
    // spelling `withTenantRls`'s own published docblock recommends. It runs before the compare below
    // for the same reason the compare runs before `super`: a statement past its horizon should not be
    // judged on which tenant it belongs to, it should not run.
    //
    // GATED BY PLANE LIKE ITS TWO SIBLINGS, which is root 8 of the round of 2026-11-07 and the third
    // of three sites that root 3 of the previous round reached only two of. Two lenses measured the
    // same thing independently: a central-plane `row.save()` inside an aged scope was refused
    // `E_TENANT_SCOPE_EXPIRED` while the central-plane READ in the same breath was exempt, so the
    // adapter disagreed with itself about the same plane in the same class, three methods apart.
    // The central plane is exempt for the reason `assertClientBelongsToScope` opens with
    // `if (plane === 'central') return`: it belongs to no tenant, `PLANE_ROW_SCOPE` has no third
    // entry, and `TenantScopeExpiredException` tells a host to recover by re-entering through
    // `tenancy.run`, which re-classifies the tenant by reading the central registry. Refusing that
    // read is the control refusing the remedy it prescribes.
    if (planeOf(modelConstructor) !== 'central') {
      assertScopeWithinHorizon(Date.now())
    }

    const attached = (instance as { $trx?: unknown }).$trx
    if ((attached as { isTransaction?: unknown } | undefined)?.isTransaction === true) {
      assertClientBelongsToScope(
        attached as { connectionName?: string },
        planeOf(modelConstructor),
        () => this.drivers.active()
      )
    }

    const query = super.queryForInstance(instance, action)
    if (planeOf(modelConstructor) === 'backoffice') {
      return query.withSchema(getConfig().backofficeSchemaName)
    }
    return query
  }

  override modelConstructorClient(modelConstructor: LucidModel, options?: ModelAdapterOptions) {
    if (options?.client) {
      // SCP-04'S CHOKE. This branch is the single place an explicit client enters per-query routing,
      // and until this line it returned before any seal ran, which is the route the old core's own
      // ledger row F94 calls "the one unsealed route to the wrong schema". The compare below is the
      // same string compare `seal.connection_identity` already performs at connect time, moved to
      // the one place it was skipped.
      const plane = planeOf(modelConstructor)
      assertClientBelongsToScope(options.client, plane, () => this.drivers.active())
      // SCP-01'S HORIZON, ON THIS ROUTE TOO, added 2026-11-05 as finding 10 of the round of
      // 2026-11-04. The comparison lives in `currentId({ seal: true })` below, and this branch
      // returns above it, so every query inside a `scope.transaction` written the idiomatic way ran
      // unbounded for the transaction's whole life: the brand even carries `expiresAt` and nothing
      // read it. SCP-01's own statement is that the horizon is compared PER QUERY and not per entry,
      // which is what `AUDIT-2026-09-14.md`'s finding 5 settled, and a route that skips the
      // comparison is a route where "per query" is false.
      //
      // It is the resolver's own method and not a second comparison written here, so the two routes
      // cannot disagree about what expired means, and it answers nothing when no scope is active,
      // which is the platform case admitted just above.
      //
      // THE CENTRAL PLANE IS EXEMPT HERE FOR THE REASON THE LINE ABOVE IT ALREADY CARRIES, which is
      // finding 3 of the round of 2026-11-06. `assertClientBelongsToScope` opens with
      // `if (plane === 'central') return`, because the central plane belongs to no tenant and has no
      // scope for a client to belong to; a horizon bounds a scope's authority over one tenant's data
      // and the central plane carries none, so this call refused a registry read that needs no scope
      // in the first place. That read is what `TenantScopeExpiredException` tells a host to perform
      // to recover, so the two controls disagreed about the same plane in the same function.
      if (plane !== 'central') {
        this.#context.assertWithinHorizon()
      }
      return options.client
    }

    const explicit = options?.connection || modelConstructor?.connection
    if (explicit) {
      return this.db.connection(explicit)
    }

    const tenantId = this.#context.currentId({ seal: true })
    const driver = this.drivers.active()
    // Refresh the in-use grace window so a request that runs longer than the
    // eviction grace period isn't picked as a victim mid-query, then fail closed if
    // this tenant's connection was never established (a typed error instead of
    // Lucid's opaque one). Both are no-ops on a driver without a per-tenant pool.
    driver.markUsed?.(tenantId)
    driver.assertConnected?.(tenantId, this.db)

    // Read-only routing for an invocation whose capability denies the tenant plane (the
    // Postgres-enforced firewall): when the active plugin invocation holds `tenantPlane:
    // 'read-only'` and a read-only role is configured, route
    // this query to the tenant's SELECT-only clone so a write is denied by Postgres,
    // not a JS proxy. The DRIVER owns that clone (it builds, pools, and releases it);
    // the adapter only asks for it, synchronously, and fails CLOSED: contained code
    // MUST route to the SELECT-only clone or be denied, never fall through to the
    // writable primary. A driver with no per-tenant PG pool (rowscope-pg,
    // sqlite-memory) offers no firewall, so the query is denied rather than routed to
    // a shared/writable connection.
    //
    // PLT-01 CHANGED WHAT THIS ASKS AND NOT WHERE IT ASKS IT. The frozen branch read
    // `pluginScope.untrustedActive()`, a boolean the adapter had to interpret, whose scope nothing
    // in any `src/` ever entered and whose absence meant "allow the write". It now reads a posture
    // the invocation carries, derived from what the plugin declared, and the adapter interprets
    // nothing. THIS IS THE ONE AMBIENT READ PLT-01 ASKED TO DELETE AND IT SURVIVES ON PURPOSE:
    // Lucid's `query(modelConstructor, options)` has no parameter a capability could travel in, so a
    // plugin that imports a host model reaches this line and nothing else, and deleting the read
    // would delete the firewall for the path every query takes. The divergence and its three halves
    // are in PLT-01's block and in `plugin/unpublished/plugin_capabilities.ts`.
    // PLT-03 MOVED THE DECISION OUT AND LEFT THE ROUTING HERE. The four conditions used to be this
    // one `if`, reachable only by resolving a model against a live tenant connection, so a doctor
    // that wanted to report whether the firewall would fire had no way to ask and read a config key
    // instead. `routeTenantPlane` is now the only place the decision is made and
    // `plugin/unpublished/plugin_firewall_probe.ts` asks it the same question at doctor time, so what
    // the doctor reports is what this line will do. The fourth outcome, `unconfigured`, is the
    // fall-through the frozen `if` never named: with no role configured a contained invocation
    // reaches the writable connection, which the doctor used to warn about by reading the same key.
    const readOnly = getConfig().plugins?.readOnly
    const routing = routeTenantPlane({
      readOnlyConfigured: readOnly !== undefined,
      activePlane: activePluginCapabilities()?.tenantPlane,
      driverOffersReadOnly: typeof driver.ensureReadOnlyClient === 'function',
    })
    if (routing === 'refuse') {
      throw new IsolationConfigException(
        `Contained plugin code requires the read-only connection firewall for tenant ` +
          `${tenantId}, but the active isolation driver "${driver.name}" does not provide one. ` +
          `Refusing to route contained code to a writable connection (fail-closed).`
      )
    }
    if (routing === 'read-only') {
      // The driver owns the clone and `routeTenantPlane` already asked whether it offers one, so a
      // `undefined` here is a driver that answered one way and behaved another, which is still
      // refused rather than fallen through: the posture of this seam is that contained code routes
      // to the SELECT-only clone or is denied, never to the writable primary.
      const roClient =
        readOnly === undefined
          ? undefined
          : driver.ensureReadOnlyClient?.(tenantId, this.db, readOnly)
      if (!roClient) {
        throw new IsolationConfigException(
          `Contained plugin code requires the read-only connection firewall for tenant ` +
            `${tenantId}, but the active isolation driver "${driver.name}" offered no SELECT-only ` +
            `client for it. Refusing to route contained code to a writable connection (fail-closed).`
        )
      }
      driver.enforce?.(roClient, tenantId)
      return roClient
    }

    // Give the driver its OPTIONAL synchronous per-query hook on the resolved
    // client. Omitted by every shipped driver (the connection or the withTenantScope
    // mixin is the boundary), so this is a no-op unless a custom driver implements it.
    const client = this.db.connection(driver.connectionName(tenantId))
    driver.enforce?.(client, tenantId)
    return client
  }
}

/**
 * SCP-05's per-statement check: a scope whose actor is a platform session is held against the
 * ledger before every statement, so a revoke reaches an operator's tenant scope.
 *
 * WHY IT IS HERE RATHER THAN IN ISO-13'S POLICIES, which is SCP-05's own sentence: "because ISO-13's
 * engine half does not reach the tenant plane, the adapter checks a scope whose actor is a platform
 * session against the ledger before each statement". The engine clause governs reads that carry no
 * tenant claim; an operator inside one tenant's data is routed to that tenant's connection like any
 * other work, so there is no claim for a policy to read and the check has to be sol's.
 *
 * IT COSTS NOTHING FOR ORDINARY TENANT WORK. The actor is a two-member union and the `tenant` member
 * returns on the first line, so the round trip SCP-05's sixth honest limit prices is paid only in an
 * operator's tenant scope, which is what that limit says in those words.
 *
 * A SCOPE WITH NO ACTOR IS NOT POSSIBLE AND A SCOPE WITH NO SCOPE IS NOT THIS FUNCTION'S PROBLEM.
 * `actor` is required on the brand and written by the one mint, so the only way past this check is
 * to hold no scope at all, and a tenant-plane query with no scope is refused by
 * `TenantContextResolver` before any client is resolved.
 */
export async function assertPlatformActorStillOpen(): Promise<void> {
  const scope = tenancy.currentScope()
  if (scope?.actor.kind !== 'platform') return
  await assertPlatformSessionOpen(scope.actor.session, scope.tenantId)
}

/**
 * SCP-04's compare: refuse a tenant-plane or backoffice-plane query whose explicit client was not
 * minted by the scope the query is running in.
 *
 * THE CENTRAL PLANE RETURNS AS TODAY and that is the invariant's own words rather than an exemption
 * carved for convenience. A central-plane model reaches the tenants registry, which belongs to no
 * tenant, so there is no scope for a client to belong to and `db.transaction()` keeps its spelling
 * there. It is also why the driver is passed as a THUNK: a central-plane query must not newly resolve
 * the driver registry on every routing, which would change the hot path of a model this invariant has
 * nothing to say about.
 *
 * WHAT IT READS, AND FROM WHERE. Every fact comes off the client alone, which is what
 * `06-isolation.md`'s ISO-12 needs from this value when it lands: `trx.scope` is the projection the
 * mint attached, and `trx.connectionName` is Lucid's own readonly field, which for a scope-minted
 * transaction IS the name the driver derived, because the mint opened it on
 * `db.connection(driver.connectionName(tenantId))`. So both sides of the connection compare come
 * from one function called twice.
 *
 * TWO LIMITS, IN THE WORDS `00-foundation.md` ASKS FOR, and neither is repairable here. First, the
 * read is structural: the brand key is a type-level `unique symbol` with no runtime existence, so a
 * hand-built object carrying the three fields passes, and what refuses a fabricated brand is the cast
 * scan in `active_tenant_scope_mint.spec.ts` rather than this function. Second, the connection
 * compare discriminates between tenants only where the driver gives each tenant its own connection,
 * which is `schema-pg` and `database-pg`; under `rowscope-pg` every tenant's rows live on the central
 * connection, so the compare passes for any tenant and the brand's tenant id is the only
 * discriminating fact, with ISO-11's GUC as the engine's backstop.
 *
 * ONE CLASS IS REFUSED HERE THAT WAVE 4 WILL ADMIT, and it is written down because a reader meeting
 * the refusal should not have to guess. A backoffice-plane query with NO tenant scope is refused
 * today. SCP-05's `PlatformSession` mints two transactions that are scoped to no tenant, and
 * `08-scope.md`'s extension of 2026-09-16 widens this branch to admit either of them, identified by
 * its brand, for a backoffice-plane model when no tenant scope is active and the client's connection
 * is the backoffice one. Those mints land in wave 4 with ISO-13, so until then nothing in this
 * package can produce the value the widening would admit, and admitting it early would mean writing
 * a branch whose condition no code can reach.
 */
// @sol-invariant SCP-04 choke
export function assertClientBelongsToScope(
  client: { connectionName?: string },
  plane: Plane,
  driver: () => { connectionName: (tenantId: string) => string }
): void {
  if (plane === 'central') return

  // ISO-13'S TWO BRANDS, ADMITTED HERE, which is SCP-04's extension of 2026-09-16 and the one branch
  // without which every declared sweep would be refused. A platform transaction carries no tenant
  // scope by construction: `session.readTransaction` opens it against the shared plane scoped to no
  // tenant, which is the whole point, so every compare below would refuse it and the invariant that
  // exists to make a cross-tenant read possible would have made it unreachable.
  //
  // IT IS THE FIRST TEST AND NOT THE LAST. A sweep legitimately runs with no tenant scope active, so
  // the `no-scope` refusal three lines down would fire before any brand was read. The order is the
  // mechanism, the same way it is in ISO-12's relation hooks, which test the same brand first for the
  // same reason.
  //
  // WHAT IT ADMITS IS A CLIENT A MINT OPENED AND NOT A CLAIM A CALLER MADE. The reader is structural,
  // which is the limit SCP-04 already states about its own brand: the keys are type-level symbols
  // with no runtime existence, so a cast reaches here. What the engine then does with such a client
  // is the answer that matters, and it is ISO-13's: a forged brand carries no platform claim, so the
  // platform policy answers false and the read returns nothing.
  // THE WIDENING IS CONDITIONAL, corrected 2026-11-05, and it was a bare early return until then.
  // `08-scope.md`'s extension of 2026-09-16 states three conditions and a tenant-plane refusal, and
  // none of them was implemented: one plain `session` property of the right shape on any Lucid client
  // turned this whole function off. `platformSessionOfClient` reads STRUCTURALLY on purpose, which is
  // the limit ISO-13 states for itself, so what follows is not an attempt to authenticate the brand.
  // It is the set of facts the design says must hold even for a real mint, each of which a FORGED
  // brand also has to satisfy to get anywhere: a forged brand on the tenant plane is refused, inside
  // a tenant scope is refused, on the wrong connection is refused, and what remains is a shared-plane
  // read on the shared connection with no tenant claim, which is precisely the read ISO-13 hands to
  // the engine and which the platform policy answers false for without a real session behind it.
  const platform = platformSessionOfClient(client)
  if (platform) {
    // A PLATFORM PRINCIPAL REACHES TENANT DATA THROUGH `enterTenant` AND NOT THROUGH THIS BRAND.
    // The tenant plane's rows are per-tenant by construction and a platform transaction is scoped to
    // no tenant, so admitting one here would hand a tenant-plane model a client carrying no claim at
    // all, under a policy that reads the tenant setting this transaction never set.
    if (plane !== 'backoffice') {
      refuse(
        plane,
        'platform-on-tenant-plane',
        undefined,
        `A platform transaction was handed to a model on the ${plane} plane. SCP-05's two mints open ` +
          `transactions against the shared plane only; a platform principal reaches one tenant's own ` +
          `data through session.enterTenant, which mints a tenant scope that this compare then holds.`
      )
    }

    // A TENANT SCOPE AND A PLATFORM CLAIM IN ONE UNIT OF WORK is the combination ISO-13's honesty
    // field names, under which the engine admits every tenant's rows: the transaction carries the
    // platform claim and the surrounding scope carries the tenant setting, so both policies pass and
    // the read is unbounded. Refused rather than preferred one way or the other.
    const active = tenancy.currentScope()
    if (active) {
      refuse(
        plane,
        'platform-inside-tenant-scope',
        active.tenantId,
        `A platform transaction was used while a tenant scope is active. A tenant claim and a ` +
          `platform claim in one unit of work is the combination under which the engine admits every ` +
          `tenant's rows, so the two are kept apart rather than ordered.`
      )
    }

    // The connection half of the design's three, which is the same string compare the other route
    // ends with, asked of the one plane a platform transaction may be on.
    const expectedForPlatform = getConfig().backofficeConnectionName
    if (client.connectionName !== expectedForPlatform) {
      refuse(
        plane,
        'connection-mismatch',
        undefined,
        `A platform transaction is on connection "${client.connectionName}" and the shared plane ` +
          `routes to "${expectedForPlatform}".`
      )
    }

    if (platform.expiresAt <= Date.now()) {
      refuse(
        plane,
        'platform-session-expired',
        undefined,
        `Platform session "${platform.id}" expired at ${new Date(platform.expiresAt).toISOString()}, ` +
          `so the engine has stopped admitting its reads and this query would return nothing rather ` +
          `than failing.`
      )
    }
    return
  }

  const scope = tenancy.currentScope()
  if (!scope) {
    refuse(
      plane,
      'no-scope',
      undefined,
      'No tenant scope is active, so no client can belong to one.'
    )
  }

  const carried = scopeOfClient(client)
  if (!carried) {
    refuse(
      plane,
      'unbranded-client',
      scope.tenantId,
      'The client carries no minting scope, so it was opened outside scope.transaction.'
    )
  }

  if (carried.tenantId !== scope.tenantId) {
    refuse(
      plane,
      'tenant-mismatch',
      scope.tenantId,
      `The client was minted for another tenant from a ${carried.entry}.`,
      carried.tenantId
    )
  }

  if (carried.plane !== plane) {
    // ISO-02's refusal, and it is a DIFFERENT confusion from the two above. Both planes belong to the
    // same tenant and both transactions are on that tenant's own horizon, so neither the tenant
    // compare nor the connection compare separates them: what a backoffice client handed to a
    // tenant-plane model reaches is the shared schema, under the predicate of a setting the tenant
    // plane's policy does not read. The pair is minted by two calls and only this compare ties them.
    refuse(
      plane,
      'plane-mismatch',
      scope.tenantId,
      `The client was minted against the ${carried.plane} plane and this model is on the ${plane} plane.`
    )
  }

  const expected = expectedConnection(plane, scope.tenantId, driver)
  if (client.connectionName !== expected) {
    refuse(
      plane,
      'connection-mismatch',
      scope.tenantId,
      `The client is on connection "${client.connectionName}" and the ${plane} plane routes to "${expected}".`
    )
  }
}

/**
 * Which connection a client for this plane has to be on, which ISO-02 is why this function exists.
 *
 * SCP-04'S COMPARE WAS RIGHT FOR ONE PLANE AND WRONG FOR THE OTHER, and the error ran in the safe
 * direction, which is why nothing had reported it: `driver().connectionName(scope.tenantId)` is the
 * tenant's own connection, and a shared-plane relation is never on it, so every correctly minted
 * backoffice client was refused with `connection-mismatch` and only a client on the tenant's
 * connection could pass, where the relation does not exist. Nothing in the tree could reach the
 * branch, because the shared plane's entry is ISO-02's and lands in this change, and a refusal
 * nothing can reach is the shape `00-foundation.md` calls a guard nobody has watched fail.
 *
 * The backoffice answer is the host's configured name and not a literal, which is the same read
 * `query()`'s schema qualification and `isolation_wiring.ts`'s boot assignment already perform; the
 * tenant answer stays the driver's, because that is the one the driver derives per tenant and the one
 * `seal.connection_identity` compares at connect time.
 */
function expectedConnection(
  plane: Plane,
  tenantId: string,
  driver: () => { connectionName: (tenantId: string) => string }
): string {
  if (plane === 'backoffice') return getConfig().backofficeConnectionName
  return driver().connectionName(tenantId)
}
// @sol-invariant-end SCP-04

/**
 * Emit and throw, in that order, so the observability lands whether or not the caller catches.
 *
 * IT EMITS UNDER `seal.tenant_context` AND NOT UNDER A ROW OF ITS OWN, which is SCP-04's Fail posture
 * in those words: the bug class is context confusion and this is a second site of the same seal. The
 * registry row's `guardFile` therefore names `identity/tenant_context_resolver.ts` and not this file,
 * and that divergence is deliberate rather than overlooked: `09-isthmus.md`'s GRD-01 owns the field's
 * shape, SCP-04 makes whether a second site is a widened field or a second row a wave 10 question,
 * and inventing a two-path spelling here would be this file answering it.
 *
 * The foreign tenant id is TOKENISED, the way the other site of this seal already tokenises the id it
 * did not expect: an Isthmus event fans out to every subscribed plugin, so the precise id stays in
 * the exception the host catches.
 *
 * It returns `never` so the four call sites above read as guards and the compiler narrows past them;
 * that is also why `scope` is still non-null after the first one.
 */
function refuse(
  plane: Plane,
  refusal: ClientScopeRefusal,
  tenantId: string | undefined,
  detail: string,
  foreignTenantId?: string
): never {
  emitIsthmusEvent('seal.tenant_context', {
    ...(tenantId === undefined ? {} : { tenantId }),
    metadata: {
      plane,
      refusal,
      ...(foreignTenantId === undefined
        ? {}
        : { clientResolvedId: tokenizeTenantId(foreignTenantId) }),
    },
  })
  throw new ScopedTransactionMismatchException({
    refusal,
    plane,
    ...(tenantId === undefined ? {} : { tenantId }),
    detail,
  })
}
