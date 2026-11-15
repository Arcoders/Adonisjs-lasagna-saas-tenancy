import { test } from '@japa/runner'
import {
  AI_PURGE_STORES,
  PURGE_STEP_ORDER,
  type PurgeScope,
  type PurgeStepName,
} from '../../../src/compliance/ai_compliance_service.js'

/**
 * D7-I5's reachability proof: a purge is a TOTAL run over a declared store table.
 *
 * The compiler already holds most of this. `Record<PurgeStepName, PurgeStoreDescriptor>`
 * refuses a missing descriptor, `PurgeStepName` is derived from `PURGE_STEP_ORDER` so a
 * step cannot exist without a position, and `run` is mapped over `PurgeScope` so a
 * fourth scope is a compile error in every descriptor. What no type can answer is
 * whether the declared dependencies are SATISFIABLE, and that is what this file is for:
 * a store that requires a step running after it would skip on every run, for ever,
 * reporting `precondition_failed` while the operator reads it as a transient Redis
 * problem.
 *
 * It lives here rather than in a `scripts/` guard because a plain-node guard cannot
 * import the module; this runs under tsx and reads the table itself rather than a
 * regex over its source.
 */
test.group('D7-I5 the purge plan is total and its preconditions are reachable', () => {
  test('every step in the order has a descriptor, and every descriptor is in the order', ({
    assert,
  }) => {
    const declared = Object.keys(AI_PURGE_STORES).sort()
    const ordered = [...PURGE_STEP_ORDER].sort()
    assert.deepEqual(declared, ordered)
    // Anti-inert: the sets are not empty, so a table that lost every row would fail
    // here rather than pass by agreeing with an empty order.
    assert.isAbove(ordered.length, 0)
  })

  test('a required step always runs strictly earlier in the plan', ({ assert }) => {
    const position = new Map<PurgeStepName, number>(
      PURGE_STEP_ORDER.map((name, index) => [name, index])
    )
    const unsatisfiable: string[] = []
    for (const name of PURGE_STEP_ORDER) {
      const mine = position.get(name)!
      for (const required of AI_PURGE_STORES[name].requires) {
        const theirs = position.get(required)
        if (theirs === undefined || theirs >= mine) {
          unsatisfiable.push(`${name} requires ${required}`)
        }
      }
    }
    assert.deepEqual(
      unsatisfiable,
      [],
      'a precondition that runs at or after its dependant can never be satisfied, so that ' +
        'store would record precondition_failed on every run for ever'
    )
  })

  test('at least one store declares a precondition, so the mechanism is not vacuous', ({
    assert,
  }) => {
    // Without this the previous case passes over a table where nobody requires
    // anything, which is the state the defect would be repaired INTO if someone
    // cleared the column to make a red run green.
    const withRequires = PURGE_STEP_ORDER.filter(
      (name) => AI_PURGE_STORES[name].requires.length > 0
    )
    assert.isAbove(withRequires.length, 0)
  })

  test('every scope has a non-empty plan, and the lifecycle plan still reaches backoffice', ({
    assert,
  }) => {
    const scopes: PurgeScope[] = ['tenant', 'user', 'source']
    for (const scope of scopes) {
      const plan = PURGE_STEP_ORDER.filter((name) => AI_PURGE_STORES[name].run[scope] !== null)
      assert.isAbove(plan.length, 0, `scope ${scope} has an empty plan`)
    }

    // The lifecycle auto-purge drops the tenant-schema stores and nothing else. The
    // two backoffice stores are the point: `backoffice` is shared, so a row keyed by
    // tenant_id there survives the schema drop and the rows are unreachable after it.
    const lifecycle = PURGE_STEP_ORDER.filter(
      (name) =>
        AI_PURGE_STORES[name].run.tenant !== null &&
        AI_PURGE_STORES[name].residency !== 'tenant-schema'
    )
    assert.include(lifecycle, 'feedback')
    assert.include(lifecycle, 'action_ledger')
  })

  test('every store that holds a PERSON’s data has a per-user delete', ({ assert }) => {
    // THE ACTION LEDGER'S OWN HISTORY, turned into a rule so it cannot repeat. That store
    // held the handler's output in `result`, unredacted, from the day it shipped, and had
    // no column to match a person by, so a per-user erasure completed, reported `ok`, and
    // left the row behind. A spec comment recorded the gap AS THE CONTRACT: "neither table
    // has a principal column, so per-user erasure has nothing to target in them. Neither
    // carries a personal identifier either, which is the same fact from the other side."
    // The second sentence was simply false, and the first described a missing mechanism as
    // if it were an absence of subject.
    const missing = PURGE_STEP_ORDER.filter(
      (name) => AI_PURGE_STORES[name].holdsPrincipalData && AI_PURGE_STORES[name].run.user === null
    )
    assert.deepEqual(
      missing,
      [],
      'a store declared as holding a person’s data with no `run.user` cell is a per-user ' +
        'erasure that will complete and report `ok` over rows it never reached'
    )

    // Anti-inert, both ways. Without the first, the case passes over a table where nobody
    // declares `holdsPrincipalData`; without the second, it passes over one where every
    // store declares it and the flag has stopped distinguishing anything.
    const holders = PURGE_STEP_ORDER.filter((name) => AI_PURGE_STORES[name].holdsPrincipalData)
    assert.isAbove(holders.length, 0)
    assert.isBelow(holders.length, PURGE_STEP_ORDER.length)

    // AND THE STORES ARE NAMED, because the rule above is defeated by a wrong
    // DECLARATION and that is the shape the defect shipped in. `holdsPrincipalData` is a
    // judgement nothing can derive, so `false` with a null `run.user` cell passes the
    // filter happily, and `false` with a null cell is exactly what the action ledger was:
    // a store carrying the handler's output under a docblock asserting it held no PII.
    // Naming the three closes that, at the price of a list somebody must edit on purpose,
    // which is the price this bundle prefers paying.
    for (const name of ['memory', 'companion', 'action_ledger'] as const) {
      assert.isTrue(
        AI_PURGE_STORES[name].holdsPrincipalData,
        `${name} holds a person's data: memory and companion sessions are theirs, and the ` +
          "ledger's `result` column is the handler's output handed back to the approver"
      )
      assert.isNotNull(AI_PURGE_STORES[name].run.user)
    }
  })

  test('no backoffice store depends on a Redis-resident step', ({ assert }) => {
    // The finding D7-I5 exists for, stated as a rule over the table rather than as a
    // sequence in four methods. A `backoffice` row outlives the tenant schema, so
    // making its delete wait on the cache epoch means one Redis blip during a tenant
    // deletion abandons it permanently, with the schema gone and no remedy left.
    const offenders: string[] = []
    for (const name of PURGE_STEP_ORDER) {
      const descriptor = AI_PURGE_STORES[name]
      if (descriptor.residency !== 'backoffice') continue
      for (const required of descriptor.requires) {
        if (AI_PURGE_STORES[required].residency === 'redis') {
          offenders.push(`${name} requires ${required}`)
        }
      }
    }
    assert.deepEqual(offenders, [])
  })
})
