import { test } from '@japa/runner'
import {
  dataEqual,
  dataPreserves,
  healthEq,
  healthGe,
  healthGt,
  lifecycleLevel,
} from '../../../../src/health/unpublished/health_lattice.js'
import type {
  DataFingerprint,
  HealthVector,
} from '../../../../src/health/unpublished/health_lattice.js'

/**
 * The health lattice's ordering algebra, which its own docblock says is already pinned here.
 *
 * ## THE DOCBLOCK WAS FALSE AND THAT IS WHY THIS FILE EXISTS
 *
 * `health_lattice.ts` ends its module docblock with "The unit test here pins the lattice's ordering
 * algebra." Measured 2026-12-12: there was no such test, the module read 96 uncovered lines at zero
 * coverage, and `knip --include files` lists the module as reachable from no entry point at all.
 * That is the R4 shape this package exists to remove, a control resolved, documented and read by
 * nobody, and the documentation is the part that made it invisible: a reader meeting that sentence
 * has no reason to look.
 *
 * ## SO WHAT THIS SPEC IS AND IS NOT
 *
 * It pins the algebra and it makes the module no more load-bearing than it was. Nothing under
 * `packages/sol/src` imports it, so the six functions below are reached by this file and by nothing
 * else, and `tests/**` is a knip ENTRY, which means importing them here REMOVES the module from
 * knip's unused-file list. That is a real cost and it is recorded rather than paid silently: after
 * this spec lands, the instrument that was telling the truth about the module stops telling it, and
 * this paragraph is what is left. The lattice is the vocabulary a do-no-harm property harness would
 * be written against, and that harness is `safe_fix_registry.ts`'s third claimed machine check,
 * which also does not exist.
 *
 * ## WHAT IS ACTUALLY WORTH ASSERTING ABOUT IT
 *
 * A product order is the kind of thing that reads obviously right and is easy to get wrong in one
 * direction: the mistake is writing `healthGe` as a comparison of sums, or of one axis, which makes
 * it TOTAL. A product order is partial, and the partiality is the whole value: two states that
 * trade one axis against another are INCOMPARABLE, and a fix that moves one axis down to move
 * another up must not read as an improvement. So the first group holds the partiality, which is the
 * property a plausible rewrite destroys while every ordering case still passes.
 *
 * The other asymmetry is between `dataPreserves` and `dataEqual`. Additive-only fixes need the
 * first and physical-identity fixes need the second, and the registry's own effect classes name
 * both, so a spec that only exercised one would leave the stricter class unpinned.
 */

/** A vector with every axis at `n`, so a case can move exactly one of them. */
function flat(n: number): HealthVector {
  return { lifecycle: n, storage: n, ledgerFidelity: n, runtimeCircuit: n, recoverability: n }
}

/** The five axes by name, so the per-axis loops are total rather than a sample. */
const AXES = ['lifecycle', 'storage', 'ledgerFidelity', 'runtimeCircuit', 'recoverability'] as const

function fingerprint(rows: Record<string, { count: number; columns: string[] }>): DataFingerprint {
  return new Map(Object.entries(rows))
}

test.group('the lifecycle ordinal: an accurate row outranks a lying one', () => {
  test('a status and its deletedAt agreeing is the TOP of the axis', ({ assert }) => {
    assert.equal(lifecycleLevel('active', false), 4)
    assert.equal(lifecycleLevel('deleted', true), 4)
  })

  test('a status and its deletedAt disagreeing is the BOTTOM, because the row serves a lie', ({
    assert,
  }) => {
    // The Invariant-A violation, and it ranks below `provisioning`, which is merely stuck. The
    // argument is in the module: accurate and actionable outranks stuck and lying, because an
    // operator can act on a stuck tenant and cannot act on a row that misreports itself.
    assert.equal(lifecycleLevel('active', true), 0)
    assert.equal(lifecycleLevel('deleted', false), 0)
    assert.isBelow(lifecycleLevel('active', true), lifecycleLevel('provisioning', false))
  })

  test('failed outranks provisioning, because failed is heal-recoverable', ({ assert }) => {
    assert.isAbove(lifecycleLevel('failed', false), lifecycleLevel('provisioning', false))
    assert.isAbove(lifecycleLevel('suspended', false), lifecycleLevel('failed', false))
  })

  test('an unknown status is the BOTTOM and not an exception', ({ assert }) => {
    // The function is total over `string` by construction, which is the right shape for a lattice
    // read from a database column: a status nobody declared is the least healthy thing the axis can
    // express, never a throw inside a diagnostic and never a default that reads as healthy.
    assert.equal(lifecycleLevel('', false), 0)
    assert.equal(lifecycleLevel('decommissioning', false), 0)
    assert.equal(lifecycleLevel('ACTIVE', false), 0, 'the comparison is case sensitive on purpose')
  })
})

test.group('the health order is PARTIAL, which is the property a rewrite loses', () => {
  test('a vector is greater or equal to itself and to a lower one on every axis', ({ assert }) => {
    assert.isTrue(healthGe(flat(2), flat(2)))
    assert.isTrue(healthGe(flat(3), flat(2)))
    assert.isFalse(healthGe(flat(2), flat(3)))
  })

  test('ONE axis dropping is enough to break the order, for every axis', ({ assert }) => {
    // Total over the five axes rather than a sample of one, because the defect this refuses is an
    // implementation that forgot an axis: with four of five compared, a fix that destroys storage
    // while raising lifecycle reads as do-no-harm, and nothing else in the package would notice.
    for (const axis of AXES) {
      const worse: HealthVector = { ...flat(2), [axis]: 1 }
      assert.isFalse(healthGe(worse, flat(2)), `${axis} is not compared by healthGe`)
      assert.isTrue(healthGe(flat(2), worse), `${axis} broke the order in both directions`)
    }
  })

  test('two states that TRADE axes are incomparable in both directions', ({ assert }) => {
    // THE PARTIALITY, and the reason it matters: a fix that buys lifecycle by giving up storage is
    // not an improvement, and under a total order, a sum or a single-axis read, it would be one.
    // Every other case in this group passes under a sum of the axes; this one does not.
    const tradeUp: HealthVector = { ...flat(2), lifecycle: 4, storage: 1 }
    const tradeDown: HealthVector = { ...flat(2), lifecycle: 1, storage: 4 }
    assert.isFalse(healthGe(tradeUp, tradeDown))
    assert.isFalse(healthGe(tradeDown, tradeUp))
    assert.isFalse(healthGt(tradeUp, tradeDown))
    assert.isFalse(healthEq(tradeUp, tradeDown))
    // And the sums are equal, which is what a careless implementation would compare.
    const sum = (v: HealthVector) => AXES.reduce((t, a) => t + v[a], 0)
    assert.equal(sum(tradeUp), sum(tradeDown))
  })

  test('equality is the two-way order and nothing else', ({ assert }) => {
    assert.isTrue(healthEq(flat(2), flat(2)))
    assert.isTrue(healthEq({ ...flat(2) }, flat(2)), 'equality reads the axes, not the reference')
    assert.isFalse(healthEq(flat(2), flat(3)))
  })

  test('strictly healthier means greater or equal everywhere and strictly greater somewhere', ({
    assert,
  }) => {
    assert.isTrue(healthGt(flat(3), flat(2)))
    assert.isFalse(healthGt(flat(2), flat(2)), 'an idempotent fix is not an improvement')
    assert.isFalse(healthGt(flat(2), flat(3)))
    // One axis up and the rest level is the ordinary shape of a real fix.
    assert.isTrue(healthGt({ ...flat(2), storage: 3 }, flat(2)))
  })
})

test.group('the data order is additive-only, and identity is the stricter class', () => {
  test('a fingerprint with every row the other had preserves it', ({ assert }) => {
    const before = fingerprint({ users: { count: 10, columns: ['id', 'email'] } })
    const after = fingerprint({ users: { count: 12, columns: ['id', 'email', 'nickname'] } })
    assert.isTrue(dataPreserves(after, before), 'added rows and a added column is additive')
    assert.isFalse(dataPreserves(before, after), 'and the reverse is a loss')
  })

  test('a dropped table, a lost row or a dropped column all break preservation', ({ assert }) => {
    const before = fingerprint({ users: { count: 10, columns: ['id', 'email'] } })
    assert.isFalse(dataPreserves(fingerprint({}), before), 'a dropped table read as preserving')
    assert.isFalse(
      dataPreserves(fingerprint({ users: { count: 9, columns: ['id', 'email'] } }), before),
      'a lost row read as preserving'
    )
    assert.isFalse(
      dataPreserves(fingerprint({ users: { count: 10, columns: ['id'] } }), before),
      'a dropped column read as preserving'
    )
  })

  test('an EXTRA table is still additive, which is what provisioning does', ({ assert }) => {
    // The direction a heal takes: it creates objects that were not there. The order has to admit
    // that or no additive-only fix could ever satisfy it.
    const before = fingerprint({ users: { count: 1, columns: ['id'] } })
    const after = fingerprint({
      users: { count: 1, columns: ['id'] },
      posts: { count: 0, columns: ['id'] },
    })
    assert.isTrue(dataPreserves(after, before))
    assert.isFalse(dataEqual(after, before), 'and identity must refuse it, which is the asymmetry')
  })

  test('identity refuses what preservation admits, which is the whole point of two orders', ({
    assert,
  }) => {
    // A physical-identity fix rewrites one metadata row with zero DDL, so its postcondition is that
    // the fingerprint is UNCHANGED. If `dataEqual` were an alias for `dataPreserves`, the ledger
    // reconcile's gate would admit a rewrite that added rows, which is the one thing that class
    // promises it does not do.
    const before = fingerprint({ users: { count: 10, columns: ['id', 'email'] } })
    const grown = fingerprint({ users: { count: 11, columns: ['id', 'email'] } })
    assert.isTrue(dataPreserves(grown, before))
    assert.isFalse(dataEqual(grown, before))
    assert.isTrue(
      dataEqual(before, fingerprint({ users: { count: 10, columns: ['id', 'email'] } }))
    )
  })

  test('identity reads column ORDER, where preservation reads membership', ({ assert }) => {
    // Not a pedantry: the fingerprint is taken from the catalog, so a reordered column list means
    // the table was rebuilt, which is precisely the DDL a physical-identity fix swears it did not
    // do. Preservation reads membership because an added column is additive wherever it lands.
    const before = fingerprint({ users: { count: 1, columns: ['id', 'email'] } })
    const reordered = fingerprint({ users: { count: 1, columns: ['email', 'id'] } })
    assert.isFalse(dataEqual(reordered, before))
    assert.isTrue(dataPreserves(reordered, before))
  })

  test('an empty fingerprint is preserved by anything, and that is vacuously correct', ({
    assert,
  }) => {
    // The null arm, written down because it looks like a bug and is not: a fix applied to a tenant
    // with no tables cannot destroy data. What would be a bug is the same answer from `dataEqual`,
    // which compares sizes first.
    assert.isTrue(dataPreserves(fingerprint({}), fingerprint({})))
    assert.isTrue(dataPreserves(fingerprint({ t: { count: 1, columns: [] } }), fingerprint({})))
    assert.isFalse(dataEqual(fingerprint({ t: { count: 1, columns: [] } }), fingerprint({})))
  })
})
