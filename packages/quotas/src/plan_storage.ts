import type { ActiveTenantScope, TenantModelContract } from '@adonisjs-lasagna/sol/types'

/**
 * Which claim the assignment read runs under, as a total function over the two things that can be
 * wrong, so both refusals are witnessed by a spec with no booted app.
 *
 * IT IS A FUNCTION AND NOT TWO `if`s INSIDE THE READ because of what `tenancy.run` costs a test:
 * minting a real scope reaches `app.container.make(BootstrapperRegistry)`, so a unit process cannot
 * produce one, and a guard nobody has watched fail is not a guard. The IO stays in
 * {@link readAssignedPlan} and the decision is here.
 *
 * THE MISMATCH IS THE ONE THAT MATTERS. `forTenant` filters by the SCOPE's tenant and not by the
 * tenant it is handed, so resolving tenant B's plan inside tenant A's claim would answer with A's
 * row, and the caller would enforce A's limits on B with nothing failing anywhere. The absent claim
 * is the cheaper half: it cannot read at all, and reading it as "no assignment" would hand the host
 * its default plan for a reason that has nothing to do with the host.
 */
export function claimForAssignment(
  tenant: TenantModelContract,
  scope: ActiveTenantScope | undefined
): ActiveTenantScope {
  if (!scope) {
    throw new Error(
      `@adonisjs-lasagna/quotas: resolving a plan for tenant ${tenant.id} read the assignment ` +
        `table outside any tenant claim, and that read is admitted under a claim or not at all. ` +
        `Either resolve plans inside tenancy.run(), or declare a config.plans.getPlan so the ` +
        `table is never consulted.`
    )
  }
  if (tenant.id !== scope.tenantId) {
    throw new Error(
      `@adonisjs-lasagna/quotas: a plan was resolved for tenant ${tenant.id} inside the claim of ` +
        `tenant ${scope.tenantId}, and the assignment table is read under the claim. Resolve the ` +
        `plan inside that tenant own claim.`
    )
  }
  return scope
}

/**
 * Read the tenant's assigned plan name out of `tenant_plans`, which is what wave 10's
 * `src/services/quota/plan_storage.ts` row became: the frozen module answered a `storage` MODE and
 * the mode is gone, so what is left is this read and the place it is wired.
 *
 * THE ROUTE IS THE ONLY ONE ISO-02 LEAVES OPEN and that is why this is a module of its own wired
 * through a seam rather than a branch inside the engine. `TenantPlan.find` and `TenantPlan.query`
 * are two of the twenty-two statics narrowed to `never`, so the read is `forTenant(scope, bound)`
 * inside `withBackofficeRls`, which needs an active scope and a transaction on the backoffice
 * connection. The engine takes the answer as a function instead, so every spec of this package
 * resolves plans with no database and the one module that needs the kernel's claim machinery is
 * this one.
 *
 * IT IS NOT PUBLISHED, on the footing `src/keys.ts` already states in the barrel: no consumer
 * outside this package calls it, the provider wires it, and the specs reach it by relative path.
 * What a host chooses is whether to declare a `config.plans.getPlan`, which is the only decision
 * there is: with one, this read never happens, and the `storage` field the frozen block used to
 * carry stays deleted.
 *
 * A TENANT WITH NO ROW IS `undefined` AND NOT THE DEFAULT PLAN, which is the distinction the
 * engine's `??` chain needs: absent here means "this table has nothing to say about that tenant",
 * and what to do about it is the engine's decision, which is to fall through to the host's declared
 * default. Collapsing the two here would be this module answering a question it was not asked.
 *
 * It reads inside the CALLER's claim: a plan is resolved while serving that tenant, so the scope is
 * already open and `currentScope()` is it. A caller outside any claim is refused rather than quietly
 * read as unassigned, because the only way to answer that read is a cross-tenant one and ISO-13 is
 * where a cross-tenant read is decided, not here.
 */
export async function readAssignedPlan(tenant: TenantModelContract): Promise<string | undefined> {
  const [{ currentScope }, { withBackofficeRls }, { default: TenantPlan }] = await Promise.all([
    import('@adonisjs-lasagna/sol'),
    import('@adonisjs-lasagna/sol/isolation'),
    import('../src/models/tenant_plan.js'),
  ])

  const scope = claimForAssignment(tenant, currentScope())

  return withBackofficeRls(scope, async (bound) => {
    // No `where` on the tenant column: `forTenant` returns the builder ALREADY filtered, which is
    // ISO-02's own statement, and the relation has one row per tenant because the tenant id is its
    // primary key. A second predicate here would be the axis written twice, which is the shape
    // ISO-05 exists to prevent.
    const row = await TenantPlan.forTenant(scope, bound).first()
    return (row as { planName?: string } | null)?.planName
  })
}
// Imported for its side effect on the type graph and for nothing else: `src/types.ts` augments
// sol's `SatelliteConfigRegistry` with the `plans` block, and that augmentation is what makes
// `getConfig().plans` below typecheck. Without this import the augmentation would be a `declare
// module` nothing applied, which is a control resolved and read by nobody.
import type {} from '../src/types.js'

/**
 * The quotas satellite's provider.
 *
 * It binds the engine as a singleton, and the Redis handle is resolved INSIDE the per-call seam
 * rather than once at construction, so a process that boots before Redis is reachable still
 * gets a service, and the first call is the one that fails under its declared posture. Resolving
 * once at bind time would turn a transient startup outage into a permanently broken binding,
 * which is the shape findings 13 and 14 of the round of 2026-11-05 measured on the connection
 * ceiling: a read awaited once with nothing looking again.
 *
 * Nothing in this module's body imports a service that touches `app.booted`. Both halves of the
 * wiring, the Redis client and sol's `ResilienceService`, are reached with a lazy `import()`
 * inside the factory.
 */
