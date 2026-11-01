import { test } from '@japa/runner'
import { admitTenantScope } from '../../../src/scope/active_tenant_scope.js'
import type { ActiveTenantScope } from '../../../src/types/scope.js'
import type { IsolationDriver, ProvisionableDriver } from '../../../src/isolation/driver.js'
import type { TenantModelContract } from '../../../src/types/contracts.js'

/**
 * LIF-02's compile-time half, planted as mutants that must not compile.
 *
 * Every claim below is an `@ts-expect-error`, which is the only form of this test that cannot rot:
 * the file compiles if and only if the error it names still happens, so the day the brand stops
 * refusing a forged scope, `npm run typecheck` goes red here rather than somewhere a reviewer has to
 * imagine. `_evidence/review-2026-09-16/types/p6_scope_actor.ts` is the probe this is modelled on,
 * and the difference is that this one is inside the package and runs on every build.
 *
 * EVERY MUTANT SITS INSIDE A FUNCTION NOBODY CALLS, and that is not style. The first version of this
 * file wrote them as module-level `const`s over `declare const` stand-ins, which typechecked exactly
 * as intended and then threw `ReferenceError: anyTenant is not defined` the moment japa IMPORTED the
 * file, because a `declare const` has no runtime value at all. The review's probes avoided this by
 * living outside the runner; a spec cannot, so the mutants are never evaluated instead. A reviewer
 * adding a mutant here must keep it inside a function body.
 *
 * TWO DIRECTIVE PLACEMENTS APPEAR BELOW AND THE DIFFERENCE MATTERS. `@ts-expect-error` suppresses the
 * next LINE, so a directive above a multi-line call reports "unused" while the real error three lines
 * down goes unsuppressed and red. Mutants 4 and 5 therefore carry the directive against the offending
 * property, not against the statement.
 */

declare const anyTenant: TenantModelContract
declare const anyDriver: IsolationDriver
declare const anyProvisionable: ProvisionableDriver

test.group('ActiveTenantScope cannot be forged', () => {
  test('the type-level mutants hold, which is proven by this file compiling', ({ assert }) => {
    // The mutants are the directives below. This body exists so the group is a real spec and the
    // suite audit has something to select; the compiler is what does the work.
    assert.isFunction(admitTenantScope)
  })
})

/** Mutant 1: a literal of the right shape, which is what a caller writes when it wants to skip the door. */
export function forgedLiteral(): void {
  // @ts-expect-error the brand property is missing and unwritable outside types/scope.ts
  const forged: ActiveTenantScope = {
    tenant: anyTenant,
    tenantId: 't',
    entry: 'job',
    admitted: { kind: 'serve' },
  }
  void forged
}

/** Mutant 2: the tenant model itself, which is exactly what every pre-LIF-02 call site passed. */
export function connectWithTenant(): void {
  // @ts-expect-error a tenant model is not a classified scope
  void anyDriver.connect(anyTenant)
}

/** Mutant 3: the same for the other three methods the contract moved in v3. */
export function operateWithTenant(): void {
  // @ts-expect-error provision takes the scope since isolation contract v3
  void anyProvisionable.provision(anyTenant)
  // @ts-expect-error reset takes the scope since isolation contract v3
  void anyDriver.reset(anyTenant)
  // @ts-expect-error migrate takes the scope since isolation contract v3
  void anyDriver.migrate(anyTenant, { direction: 'up' })
}

/** Mutant 4: an entry kind outside SCP-03's closed array. */
export function wrongEntry(): void {
  void admitTenantScope({
    tenant: anyTenant,
    // @ts-expect-error 'webhook' is not a ScopeEntryKind
    entry: 'webhook',
    accepts: ['serve'],
  })
}

/** Mutant 5: an admission the classifier cannot answer with. */
export function wrongAdmission(): void {
  void admitTenantScope({
    tenant: anyTenant,
    entry: 'job',
    // @ts-expect-error 'maybe' is not a ScopeAdmission
    accepts: ['maybe'],
  })
}

/** Mutant 6: the door without a declared set, which is the state LIF-03 exists to keep unspellable. */
export function noAccepts(): void {
  // @ts-expect-error accepts is required
  void admitTenantScope({ tenant: anyTenant, entry: 'job' })
}

/** Mutant 7: the door without an entry kind, which would make LIF-04's event lie about which door refused. */
export function noEntry(): void {
  // @ts-expect-error entry is required
  void admitTenantScope({ tenant: anyTenant, accepts: ['serve'] })
}

/**
 * Mutant 8: an empty accepts array, LIF-03's own.
 *
 * This one used to be a runtime mutant in `behavior_lifecycle_door.spec.ts`: plant `accepts: []`,
 * assert the door throws. LIF-03 made the empty array UNCONSTRUCTIBLE, so the runtime assertion
 * can no longer run at all, and the mutant moved here. `07-lifecycle.md`'s own Mutant field
 * predicts this exact shape: "pass an empty array: type error on the non-empty constraint."
 */
export function emptyAccepts(): void {
  // @ts-expect-error accepts must be non-empty; ScopeAdmissionSet is a tuple with a required head
  void admitTenantScope({ tenant: anyTenant, entry: 'job', accepts: [] })
}
