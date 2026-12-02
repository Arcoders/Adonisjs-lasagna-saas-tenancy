import { isScopeBypassed } from '../scoping.js'
import { currentId, currentScope } from '../tenancy.js'
import type { WormWriteScope } from './worm_write_scope.js'

/**
 * WRM-07's canonical tenancy-scope seam: sol's own answer to "what scope is this append being made
 * in", derived from the live scope rather than supplied by the caller.
 *
 * WHY THE SEAM IS INJECTED AND THIS IS A SEPARATE MODULE. `WormLedgerWriter` is published and a host
 * constructs it, possibly in a process that has booted no application, so the writer cannot import a
 * scope reader and still be constructible there. What the invariant asks for instead is that sol ship
 * the canonical implementation beside the seam, so a host wires sol's answer rather than inventing
 * one, and so the scan and the doctor have a reference to compare against. Measured on 2026-12-02
 * before this module was written: `audit/index.js`, `tenancy.js`, `scoping.js` and
 * `worm_ledger_writer.js` all import cleanly in a bare `node` process from the built package, so the
 * imports below cost `/audit` nothing it had.
 *
 * THE INVARIANT NAMES THE WRONG READER AND THIS TREE DOES NOT HAVE IT. WRM-07 says `solActiveScope`
 * reads "`withTenantScope`'s current id", and `withTenantScope` in this repository is the Lucid model
 * MIXIN at `scoping.ts:139`, which applies the tenant filter and holds no id. The live scope is
 * `tenancy.currentScope()` and `tenancy.currentId()`, which SCP-01 landed with its first reader, so
 * that is what this reads.
 *
 * THE ORDER OF THE FOUR QUESTIONS IS THE WHOLE OF THIS FUNCTION and it is not alphabetical. `bypass`
 * is asked FIRST, because `unscoped(fn)` does not clear the tenancy scope: it disables the model
 * filter inside an `AsyncLocalStorage` frame and leaves `currentId()` answering, so a scope read that
 * asked about the tenant first would report an ordinary `scoped` append for exactly the row whose
 * subject is that the scoping was dropped. That row is the one `02-boundary.md` promises is never
 * invisible, so getting this order wrong would not refuse it, which is worse: it would record it as
 * something it is not. `platform` is asked next, because a platform session enters a tenant through
 * `session.enterTenant`, so inside one BOTH the actor and the tenant id answer, and the session is
 * the more specific fact. `scoped` and then `unscoped` are what remain.
 *
 * A BYPASS WITH NOTHING RELEASED IS `unscoped` AND NOT A FIFTH MEMBER. `unscoped(fn)` called outside
 * any tenancy scope is a cross-tenant frame that dropped nothing, so there is no tenant to attribute
 * the row to and `{ kind: 'bypass' }` has no `released` to carry. Folding it into `unscoped` is the
 * honest answer and it is the fail-closed one too, since `unscoped` is the only member the posture
 * refuses.
 *
 * WHAT THIS CANNOT CLOSE, which WRM-07 states in the same words. The seam takes no argument and puts
 * no provenance constraint on the tenant id it reports, so a host that does not want its cron jobs
 * refused can write `activeScope: () => ({ kind: 'scoped', tenantId: row.tenantId })` and the
 * writer's comparison then compares a value against itself: inert-guard form two, reproducing the
 * carried behaviour behind a seam that looks wired. `check-worm-writer-scope-seam.mjs` forbids that
 * spelling inside sol and the doctor reports whether the seam is this function by reference identity.
 * Both make it conspicuous. Neither makes it impossible, and branding the tenant id is refused in the
 * invariant because the only constructor of such a brand would be sol's own scope reader, which is
 * what the seam exists to avoid requiring.
 */
export function solActiveScope(): WormWriteScope {
  const released = currentId()
  if (isScopeBypassed()) {
    return released === undefined ? { kind: 'unscoped' } : { kind: 'bypass', released }
  }

  const actor = currentScope()?.actor
  if (actor?.kind === 'platform') return { kind: 'platform', session: actor.session.id }

  return released === undefined ? { kind: 'unscoped' } : { kind: 'scoped', tenantId: released }
}

/**
 * Whether a seam is sol's own, by reference identity.
 *
 * IT IS A FUNCTION HERE RATHER THAN A COMPARISON AT THE DOCTOR so there is exactly one place that
 * knows what "canonical" means, and so the answer cannot be reached by a host setting a property:
 * the comparison is `===` against the binding above, which nothing outside this module can produce.
 * A host that wrapped `solActiveScope` in its own closure is correctly reported as not canonical,
 * because the wrapper may return anything, which is the state the doctor line exists to surface.
 */
export function isCanonicalWormSeam(seam: () => WormWriteScope): boolean {
  return seam === solActiveScope
}
