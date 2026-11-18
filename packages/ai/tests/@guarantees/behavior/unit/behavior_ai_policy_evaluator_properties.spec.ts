import { test } from '@japa/runner'
import { evaluateEgress } from '../../../../src/compliance/evaluate.js'
import { AI_CAPABILITY_IDS } from '../../../../src/compliance/capabilities.js'
import type { DeployPosture, EgressFacts, Obligation } from '../../../../src/compliance/types.js'

/**
 * The evaluator's three structural properties: DETERMINISM, TOTALITY and
 * ORDER-INDEPENDENCE.
 *
 * These carry the wave, because a pure function over typed data is the only reason an
 * auditor can reproduce a decision from the row that recorded it. Determinism is what
 * makes that reproduction meaningful; order-independence is what stops two audits of
 * the same request from disagreeing because a host built its profile array differently;
 * totality is what stops a policy engine from 500ing on a path whose entire job is to
 * refuse cleanly.
 *
 * Totality is fuzzed rather than case-tested. Boot validates obligation parameters, so
 * every hand-written case would exercise a shape that boot already rejected, and the
 * inputs worth worrying about are exactly the ones nobody thought to write down.
 */

const POSTURE: DeployPosture = {
  auditChain: true,
  outputDlp: { kind: 'on', detectors: ['pan-luhn'], action: 'block' },
  inputClassifier: false,
  residencyPinned: true,
  embeddingsConfigured: true,
  extractionBodyInspected: false,
}

const FACTS: EgressFacts = {
  egress: 'chat',
  provider: 'claude',
  model: 'model-x',
  endpointIsLoopback: false,
}

const NOW = new Date('2026-07-01T00:00:00.000Z')

function obligation(
  id: string,
  requires: Obligation['requires'],
  over: Partial<Obligation> = {}
): Obligation {
  return { id, framework: 'test', citation: 'a1', title: id, requires, ...over } as Obligation
}

const SAMPLE: Obligation[] = [
  obligation('a', [{ capability: 'egress.provider.allowlist', params: { providers: ['claude'] } }]),
  obligation('b', [{ capability: 'egress.provider.local_only' }]),
  obligation('c', [{ capability: 'audit.chain' }, { capability: 'input.classifier' }]),
  obligation('d', [{ capability: 'output.dlp', params: { detectors: ['pan-luhn'] } }]),
  obligation('e', [{ capability: 'disclosure.watermark' }]),
  obligation('f', [{ capability: 'egress.model.pinned', params: { models: ['model-y'] } }]),
]

/** A deterministic shuffle, so a failure reproduces. Math.random would make one unreplayable. */
function shuffle<T>(items: readonly T[], seed: number): T[] {
  const out = items.slice()
  let state = seed
  for (let i = out.length - 1; i > 0; i--) {
    state = (state * 1103515245 + 12345) & 0x7fffffff
    const j = state % (i + 1)
    const a = out[i]!
    const b = out[j]!
    out[i] = b
    out[j] = a
  }
  return out
}

test.group('behavior: policy evaluator properties', () => {
  test('the same input yields the same decision', ({ assert }) => {
    const first = evaluateEgress({ facts: FACTS, posture: POSTURE }, SAMPLE, NOW)
    for (let i = 0; i < 20; i++) {
      const again = evaluateEgress({ facts: FACTS, posture: POSTURE }, SAMPLE, NOW)
      assert.deepEqual(again, first)
    }
  })

  test('the decision does not depend on the obligation array order', ({ assert }) => {
    const baseline = evaluateEgress({ facts: FACTS, posture: POSTURE }, SAMPLE, NOW)
    for (let seed = 1; seed <= 50; seed++) {
      const permuted = evaluateEgress(
        { facts: FACTS, posture: POSTURE },
        shuffle(SAMPLE, seed),
        NOW
      )
      assert.deepEqual(permuted, baseline, `permutation seed ${seed} produced a different decision`)
    }
  })

  test('a duplicated obligation does not appear twice in the evaluated list', ({ assert }) => {
    const decision = evaluateEgress({ facts: FACTS, posture: POSTURE }, [...SAMPLE, ...SAMPLE], NOW)
    assert.deepEqual(decision.evaluated, [...new Set(decision.evaluated)])
  })

  test('no input throws, including shapes boot would have rejected', ({ assert }) => {
    const junkParams: unknown[] = [
      undefined,
      {},
      { providers: 'claude' },
      { providers: [1, 2] },
      { providers: [] },
      { models: null },
      { detectors: {} },
      { detectors: ['nope'] },
      { unexpected: Symbol('x') },
    ]
    const junkFacts: EgressFacts[] = [
      FACTS,
      { ...FACTS, model: null },
      { ...FACTS, provider: '' },
      { egress: 'embedding', provider: '', model: null, endpointIsLoopback: true },
    ]
    let evaluated = 0
    for (const capability of AI_CAPABILITY_IDS) {
      for (const params of junkParams) {
        for (const facts of junkFacts) {
          // Spread rather than assign: under exactOptionalPropertyTypes an explicit
          // `undefined` is not the same as an absent key, and "absent" is one of the
          // shapes being fuzzed.
          const ob = obligation('fuzz', [
            params === undefined
              ? { capability }
              : { capability, params: params as Record<string, unknown> },
          ])
          const decision = evaluateEgress({ facts, posture: POSTURE }, [ob], NOW)
          assert.isBoolean(decision.allowed)
          evaluated++
        }
      }
    }
    assert.isAbove(evaluated, 500)
  })

  test('an unknown capability refuses rather than passing', ({ assert }) => {
    const ob = obligation('unknown', [{ capability: 'egress.nonexistent.thing' as never }])
    const decision = evaluateEgress({ facts: FACTS, posture: POSTURE }, [ob], NOW)
    assert.isFalse(decision.allowed)
    assert.equal(decision.refusedBy[0]?.reason, 'unknown_capability')
  })

  test('an attest capability is evaluated but never refuses', ({ assert }) => {
    const ob = obligation('attest', [
      { capability: 'egress.classification.max', params: { level: 'restricted' } },
    ])
    const decision = evaluateEgress({ facts: FACTS, posture: POSTURE }, [ob], NOW)
    assert.isTrue(decision.allowed)
    assert.deepEqual(decision.evaluated, ['attest'])
  })

  test('composition is deny-biased intersection, not union', ({ assert }) => {
    const permits = obligation('permits', [
      { capability: 'egress.provider.allowlist', params: { providers: ['claude'] } },
    ])
    const refuses = obligation('refuses', [{ capability: 'egress.provider.local_only' }])
    assert.isTrue(evaluateEgress({ facts: FACTS, posture: POSTURE }, [permits], NOW).allowed)
    assert.isFalse(
      evaluateEgress({ facts: FACTS, posture: POSTURE }, [permits, refuses], NOW).allowed,
      'one refusing obligation alongside a permitting one must refuse'
    )
  })

  test('an embedding egress carrying no model refuses a model-pinning obligation', ({ assert }) => {
    const pinned = obligation('pinned', [
      { capability: 'egress.model.pinned', params: { models: ['model-x'] } },
    ])
    const decision = evaluateEgress(
      {
        facts: {
          egress: 'embedding',
          provider: 'openai-compatible',
          model: null,
          endpointIsLoopback: false,
        },
        posture: POSTURE,
      },
      [pinned],
      NOW
    )
    assert.isFalse(decision.allowed)
    assert.equal(decision.refusedBy[0]?.reason, 'model_unknown')
  })
})
