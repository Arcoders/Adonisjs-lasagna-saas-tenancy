import { test } from '@japa/runner'
import { evaluateEgress } from '../../../../src/compliance/evaluate.js'
import { deployPosture } from '../../../../src/compliance/posture.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { DeployPosture, EgressFacts, Obligation } from '../../../../src/compliance/types.js'

/**
 * `extraction.body.dlp`: the capability that makes the extraction DLP exemption a
 * choice a regulator can be shown, rather than a default nobody can see.
 *
 * The library exempts an extraction body from output redaction, because masking the
 * fields a tenant's own schema asked for returns nothing usable. That is a defensible
 * posture and it is still a posture, so it is published as a capability whose
 * parameter names the direction: an obligation can demand `'exempt'` or demand
 * `'inspected'`, and a deployment running the other one is refused.
 */

const FACTS: EgressFacts = {
  egress: 'chat',
  provider: 'claude',
  model: 'model-x',
  endpointIsLoopback: false,
}

const NOW = new Date('2026-08-04T00:00:00.000Z')

function posture(over: Partial<DeployPosture> = {}): DeployPosture {
  return {
    auditChain: true,
    outputDlp: { kind: 'on', detectors: ['pan-luhn'], action: 'block' },
    inputClassifier: true,
    residencyPinned: true,
    embeddingsConfigured: true,
    extractionBodyInspected: false,
    ...over,
  }
}

function demanding(mode: unknown): Obligation[] {
  return [
    {
      id: 'o1',
      framework: 'test',
      citation: 'a1',
      title: 'extraction body inspection',
      requires: [{ capability: 'extraction.body.dlp', params: { mode } }],
    } as Obligation,
  ]
}

function decide(mode: unknown, over: Partial<DeployPosture> = {}) {
  return evaluateEgress({ facts: FACTS, posture: posture(over) }, demanding(mode), NOW)
}

test.group('behavior: the extraction DLP posture is a capability, not a default', () => {
  test('a profile can demand the exemption, and the default deployment satisfies it', ({
    assert,
  }) => {
    assert.isTrue(decide('exempt').allowed)
    assert.isFalse(decide('exempt', { extractionBodyInspected: true }).allowed)
  })

  test('a profile can forbid the exemption by demanding inspection', ({ assert }) => {
    assert.isFalse(decide('inspected').allowed)
    assert.isTrue(decide('inspected', { extractionBodyInspected: true }).allowed)
  })

  test('the refusal names which way round it failed', ({ assert }) => {
    // Two directions, two reasons. One shared "policy_denied" would leave an operator
    // reading the row unable to tell whether to change the config or the profile.
    const notInspected = decide('inspected')
    const notExempt = decide('exempt', { extractionBodyInspected: true })

    assert.include(JSON.stringify(notInspected), 'extraction_body_not_inspected')
    assert.include(JSON.stringify(notExempt), 'extraction_body_inspected')
  })

  test('a posture the profile forbids refuses EVERY egress, not only extractions', ({ assert }) => {
    // The `audit.chain` shape, and for the same reason: the fact is a property of the
    // deployment, so it is non-compliant while it is up rather than while it happens
    // to be extracting. An embedding egress carries no extraction and is still refused.
    const embedding: EgressFacts = { ...FACTS, egress: 'embedding', model: null }
    const decision = evaluateEgress(
      { facts: embedding, posture: posture() },
      demanding('inspected'),
      NOW
    )

    assert.isFalse(decision.allowed)
  })

  test('a mode the evaluator cannot make sense of refuses rather than passes', ({ assert }) => {
    // Boot validates obligation parameters, so these arrive only from a refactor or a
    // fuzz. The evaluator's contract is that it refuses what it cannot read, because
    // the alternative on a path whose whole job is refusing cleanly is a silent allow.
    for (const mode of [undefined, null, 'INSPECTED', 'off', 1, ['exempt'], { mode: 'exempt' }]) {
      assert.isFalse(decide(mode).allowed, `mode ${JSON.stringify(mode)} must refuse`)
    }
  })

  test('the posture reports what INSPECTS, not what the host asked for', ({ assert }) => {
    // THIS TEST ASSERTED THE DEFECT AS THE CONTRACT and went red as part of D7-I1, which
    // is what the fix order means by the parity spec being inert. It read
    // `read({ inspectBody: true })` as `true` with no detector configured anywhere, which
    // is exactly the deployment the capability misreports: the host turns the flag on,
    // configures no detector, `composeOutputGate` composes no inspector, and the report
    // told a regulator that extraction bodies are inspected. `01-diagnosis.md` family C
    // calls that the variant that converts an inert control into a false statement.
    //
    // The honest value is the conjunction, so the matrix below is two-dimensional. Both
    // halves can be the missing one and the evidence sentence names both.
    const read = (extract: unknown, outputDlp?: unknown) =>
      deployPosture({ extract, outputDlp } as AiConfig).extractionBodyInspected

    const inspecting = { detectors: ['pan-luhn'] }

    // The flag off: nothing is inspected whatever the detectors do.
    assert.isFalse(deployPosture(undefined).extractionBodyInspected)
    assert.isFalse(read(undefined))
    assert.isFalse(read({}))
    assert.isFalse(read({ inspectBody: false }))
    assert.isFalse(read({ inspectBody: false }, inspecting))

    // The flag on and NO inspector: the case this test used to report as inspected.
    assert.isFalse(read({ inspectBody: true }))
    assert.isFalse(read({ inspectBody: true }, { detectors: [] }))
    assert.isFalse(read({ inspectBody: true }, { onMatch: 'block' }))

    // Both halves present, which is the only configuration that inspects anything.
    assert.isTrue(read({ inspectBody: true }, inspecting))
  })

  test('the posture agrees with the gate about whether anything inspects', ({ assert }) => {
    // THE BEHAVIOURAL ORACLE, and the reason the engagement predicate has one owner. The
    // posture's own `outputDlp` arm and the gate's decision to compose an inspector are
    // the same call now (`runtime/dlp_action.ts`'s `outputDlpEngaged`), so this asserts
    // the property that used to be a sentence in a docblock: the deployment the report
    // describes as inspecting is the deployment that inspects.
    const policies: unknown[] = [
      undefined,
      { detectors: [] },
      { detectors: ['pan-luhn'] },
      { detectors: ['pan-luhn', 'jwt'], onMatch: 'observe' },
    ]
    for (const outputDlp of policies) {
      const read = deployPosture({
        extract: { inspectBody: true },
        outputDlp,
      } as AiConfig)
      assert.equal(
        read.extractionBodyInspected,
        read.outputDlp.kind === 'on',
        `an extraction body is inspected exactly when output inspection runs: ${JSON.stringify(outputDlp)}`
      )
    }
  })
})
