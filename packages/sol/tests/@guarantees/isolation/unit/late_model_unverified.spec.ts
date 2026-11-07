import { test } from '@japa/runner'
import {
  __resetLateModelWiringForTests,
  __resetLateUnverifiedRelationsForTests,
  armLateModelWiring,
  lateUnverifiedRelations,
  wireLateModel,
} from '../../../../src/models/unpublished/late_model_wiring_seam.js'

/**
 * ROOT 15 OF THE ROUND OF 2026-11-07: which relations ISO-05 and ISO-06 never verified.
 *
 * Root 2 of the round of 2026-11-06 moved the backstop's choke to provider `ready`, the first phase
 * whose model registry is complete for a host that imports its models from a preload. It is NOT
 * complete for a model imported lazily by a controller, which is the AdonisJS 6 default: that model
 * registers after `ready`, this seam gives it its routing and ISO-12's filters, and nothing re-runs
 * the catalog probe. So the two host shapes are mutually exclusive and each had a gap, the eager one
 * root 3's migration deadlock and the lazy one this.
 *
 * It is a RECORD and not a refusal because `wireLateModel` runs during module evaluation of a host's
 * own model file and promises never to throw, which finding 9 of the round of 2026-11-06 established
 * by breaking it. A catalog probe is also a database round trip, which a module body cannot make.
 */
test.group('ROOT 15: the relations that registered after the backstop verification', (group) => {
  group.each.setup(() => {
    __resetLateModelWiringForTests()
    __resetLateUnverifiedRelationsForTests()
    return () => {
      __resetLateModelWiringForTests()
      __resetLateUnverifiedRelationsForTests()
    }
  })

  const modelFor = (table: string) => ({ table }) as never

  test('a model registered BEFORE boot armed the wiring is not recorded', ({ assert }) => {
    // THE LOAD-BEARING HALF, and the reason the arming condition is the mechanism rather than
    // decoration: boot arms this at the END of its loops, so a model arriving while it is unarmed is
    // one those loops saw and one the verification after them covered. Recording it would make this
    // set mean "every model", which is a set no operator can act on.
    wireLateModel(modelFor('invoices'))
    assert.deepEqual(lateUnverifiedRelations(), [])
  })

  test('a model registered AFTER it is recorded by its table', ({ assert }) => {
    const wired: string[] = []
    armLateModelWiring((model) => {
      wired.push((model as unknown as { table: string }).table)
    })

    wireLateModel(modelFor('invoices'))

    assert.deepEqual(
      wired,
      ['invoices'],
      'it is still wired, which is the half that already worked'
    )
    assert.deepEqual(
      lateUnverifiedRelations(),
      ['invoices'],
      'and the relation the verification never saw is now answerable'
    )
  })

  test('it names the relations and not a count, because a count says nothing to migrate', ({
    assert,
  }) => {
    armLateModelWiring(() => {})
    wireLateModel(modelFor('invoices'))
    wireLateModel(modelFor('receipts'))
    wireLateModel(modelFor('invoices'))

    // A set, so the same relation twice is one entry, and in registration order.
    assert.deepEqual(lateUnverifiedRelations(), ['invoices', 'receipts'])
  })

  test('a model with no table is not recorded as an empty relation', ({ assert }) => {
    // R6 in miniature: an absent table name and a relation called "" are different facts, and a
    // doctor line naming "" is worse than one naming nothing.
    armLateModelWiring(() => {})
    wireLateModel({} as never)
    wireLateModel(modelFor(''))
    assert.deepEqual(lateUnverifiedRelations(), [])
  })
})
