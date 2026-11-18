import { test } from '@japa/runner'
import { evaluateEgress, isInForce } from '../../../../src/compliance/evaluate.js'
import type { DeployPosture, EgressFacts, Obligation } from '../../../../src/compliance/types.js'

/**
 * Effective dating, the feature that makes a regulation changing mid-year into two
 * data entries instead of a deploy.
 *
 * The window is half-open, `[effectiveFrom, effectiveUntil)`, and the boundaries are
 * where this earns its keep: an inclusive upper bound would leave both the old and the
 * new rule in force for one instant, which is precisely the ambiguity an audit trail
 * must not have. So the superseded-mid-year case is tested with both entries present
 * in one profile, which is how a real one is written.
 */

const POSTURE: DeployPosture = {
  auditChain: true,
  outputDlp: { kind: 'off' },
  inputClassifier: false,
  residencyPinned: false,
  embeddingsConfigured: false,
  extractionBodyInspected: false,
}

const FACTS: EgressFacts = {
  egress: 'chat',
  provider: 'claude',
  model: 'model-x',
  endpointIsLoopback: false,
}

function obligation(over: Partial<Obligation> & Pick<Obligation, 'id'>): Obligation {
  return {
    framework: 'test',
    citation: 'a1',
    title: over.id,
    requires: [{ capability: 'audit.chain' }],
    ...over,
  } as Obligation
}

const at = (iso: string) => new Date(iso)

test.group('behavior: obligation effective dates', () => {
  test('an unbounded obligation is always in force', ({ assert }) => {
    const ob = obligation({ id: 'always' })
    assert.isTrue(isInForce(ob, at('1999-01-01T00:00:00.000Z')))
    assert.isTrue(isInForce(ob, at('2099-01-01T00:00:00.000Z')))
  })

  test('effectiveFrom is inclusive to the millisecond', ({ assert }) => {
    const ob = obligation({ id: 'from', effectiveFrom: '2026-08-02T00:00:00.000Z' })
    assert.isFalse(isInForce(ob, at('2026-08-01T23:59:59.999Z')))
    assert.isTrue(isInForce(ob, at('2026-08-02T00:00:00.000Z')))
    assert.isTrue(isInForce(ob, at('2026-08-02T00:00:00.001Z')))
  })

  test('effectiveUntil is exclusive to the millisecond', ({ assert }) => {
    const ob = obligation({ id: 'until', effectiveUntil: '2026-08-02T00:00:00.000Z' })
    assert.isTrue(isInForce(ob, at('2026-08-01T23:59:59.999Z')))
    assert.isFalse(isInForce(ob, at('2026-08-02T00:00:00.000Z')))
  })

  test('a rule superseded mid-year has exactly one entry in force at every instant', ({
    assert,
  }) => {
    const cutover = '2026-08-02T00:00:00.000Z'
    const old = obligation({ id: 'rule.v1', effectiveUntil: cutover })
    const next = obligation({ id: 'rule.v2', effectiveFrom: cutover })
    const profile = [old, next]

    const points = [
      '2026-01-01T00:00:00.000Z',
      '2026-08-01T23:59:59.999Z',
      cutover,
      '2026-08-02T00:00:00.001Z',
      '2027-01-01T00:00:00.000Z',
    ]
    for (const point of points) {
      const decision = evaluateEgress({ facts: FACTS, posture: POSTURE }, profile, at(point))
      assert.lengthOf(
        decision.evaluated,
        1,
        `at ${point} exactly one of the two entries must govern, got ${decision.evaluated.join(', ')}`
      )
    }
    assert.deepEqual(
      evaluateEgress({ facts: FACTS, posture: POSTURE }, profile, at('2026-08-01T23:59:59.999Z'))
        .evaluated,
      ['rule.v1']
    )
    assert.deepEqual(
      evaluateEgress({ facts: FACTS, posture: POSTURE }, profile, at(cutover)).evaluated,
      ['rule.v2']
    )
  })

  test('an out-of-force obligation refuses nothing even when its requirement fails', ({
    assert,
  }) => {
    const future = obligation({
      id: 'future',
      effectiveFrom: '2099-01-01T00:00:00.000Z',
      requires: [{ capability: 'egress.provider.local_only' }],
    })
    const decision = evaluateEgress(
      { facts: FACTS, posture: POSTURE },
      [future],
      at('2026-07-01T00:00:00.000Z')
    )
    assert.isTrue(decision.allowed)
    assert.isEmpty(decision.evaluated)
  })

  test('an unparseable date reads as NOT in force, never as always in force', ({ assert }) => {
    // Boot rejects these, so arriving here means something upstream was bypassed. The
    // safe reading of a date nobody can parse is that the rule has not started, because
    // the alternative silently applies a rule at a time its author never wrote.
    assert.isFalse(
      isInForce(obligation({ id: 'x', effectiveFrom: 'not-a-date' }), at('2026-07-01'))
    )
    assert.isFalse(
      isInForce(obligation({ id: 'y', effectiveUntil: 'not-a-date' }), at('2026-07-01'))
    )
  })

  test('an invalid clock refuses rather than admitting everything', ({ assert }) => {
    assert.isFalse(isInForce(obligation({ id: 'z' }), new Date('nonsense')))
  })
})
