import { test } from '@japa/runner'
import { measure } from '../../../../src/stream/fragment_pipeline.js'
import { attestCapability } from '../../../../src/compliance/attest.js'
import { evaluateEgress } from '../../../../src/compliance/evaluate.js'
import { deployPosture, reportPosture } from '../../../../src/compliance/posture.js'
import { createDlpStats } from '../../../../src/extraction/output_dlp.js'
import {
  boundedFragmentGate,
  composeOutputGate,
  type RedactionStats,
} from '../../../../src/extraction/output_gate.js'
import {
  AI_DLP_ACTIONS,
  AI_DLP_MASK,
  DEFAULT_AI_DLP_ACTION,
  type AiDlpAction,
} from '../../../../src/config/constants.js'
import type { AiConfig, AIOutputDlpConfig } from '../../../../src/config/define_config.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import type { EgressFacts, Obligation } from '../../../../src/compliance/types.js'
import type { OutputWindowStats } from '../../../../src/stream/output_window.js'

/**
 * What a DLP match DOES is a posture a profile can require, and the claim is the same
 * value the gate applies.
 *
 * The defect this is written against is a collapse, not an omission. The posture carried
 * the configured detector NAMES and nothing else, so `onMatch: 'observe'`, which counts
 * every match and ships it to the client, was indistinguishable from `'block'` to every
 * reader: an obligation could require that output be inspected and could not require
 * that a match be stopped, and a deployment that enforced nothing satisfied the
 * strongest requirement expressible. `observe` is the documented rollout mode, so a
 * deployment sits in it legitimately for weeks, which is exactly when a compliance
 * report is read.
 *
 * The last test is the one that keeps the rest from being a tautology. Attesting an
 * action and applying it are two code paths, and a spec that only asked the posture
 * about itself would pass over a package where the gate ignores `onMatch` entirely. So
 * each action is attested AND driven through the composed gate with the same config,
 * and the expectation per action is a `Record` over the vocabulary: a fourth member of
 * `AI_DLP_ACTIONS` cannot be added without saying what it does to a stream.
 */

const FACTS: EgressFacts = {
  egress: 'chat',
  provider: 'claude',
  model: 'model-x',
  endpointIsLoopback: false,
}

const NOW = new Date('2026-08-04T00:00:00.000Z')

/** Luhn-valid, and the one fragment every assertion below is about. */
const PAN = '4111 1111 1111 1111'

const ctx = {} as any
const tenant = { id: 'tenant-1' } as any

function config(dlp: AIOutputDlpConfig | undefined): AiConfig {
  return { outputDlp: dlp } as AiConfig
}

function requiring(params: Readonly<Record<string, unknown>>): Obligation[] {
  return [
    {
      id: 'o1',
      framework: 'test',
      citation: 'a1',
      title: 'output inspection',
      requires: [{ capability: 'output.dlp', params }],
    } as Obligation,
  ]
}

function decide(dlp: AIOutputDlpConfig | undefined, params: Readonly<Record<string, unknown>>) {
  return evaluateEgress(
    { facts: FACTS, posture: deployPosture(config(dlp)) },
    requiring(params),
    NOW
  )
}

function attest(dlp: AIOutputDlpConfig | undefined, params: Readonly<Record<string, unknown>>) {
  return attestCapability(
    'output.dlp',
    params,
    // Neither off-site fact is this capability's subject, so the posture says it did not
    // look at them rather than claiming they are absent. That one word is D7-I1: the
    // literal `false` was a claim about the deployment written by a module that never
    // resolved the registry.
    reportPosture(config(dlp), {
      offsiteReplication: { kind: 'unlooked', detail: 'the off-site facts are not the subject' },
      replication: { kind: 'unlooked', detail: 'the off-site facts are not the subject' },
    })
  )
}

/** Drive one fragment through the real composed gate. `null` means the stream aborted. */
function throughGate(dlp: AIOutputDlpConfig, text: string): string | null {
  const windowStats: OutputWindowStats = { diverged: false }
  const redactionStats: RedactionStats = { redactions: 0 }
  const gate = composeOutputGate({
    bound: boundedFragmentGate,
    ctx,
    tenant,
    dlp,
    redactionStats,
    windowStats,
    dlpStats: createDlpStats(),
  })
  // Through `measure`, which is what the pipeline hands the gate as of X1, so this
  // case reads the PAYLOAD the detectors actually inspected rather than a field
  // that is empty on the carrier an extraction answer travels on.
  const emitted = gate(measure({ data: text, tokens: 1 } satisfies StreamFragment))
  return emitted === null ? null : emitted.payload
}

test.group('security: the DLP action is attested, and it is the one applied', () => {
  test('an obligation requiring a block refuses a deployment that only observes', ({ assert }) => {
    const observing = decide({ detectors: ['pan-luhn'], onMatch: 'observe' }, { action: 'block' })

    assert.isFalse(observing.allowed)
    // Its own reason code, not the detector one. A refusal carries a code and no
    // sentence (`ComplianceRefusal` is three fields), so this is all an operator reading
    // the gate's row gets, and "the detector is missing" would send them to the wrong
    // half of the config. The sentence is in the report, asserted in the next test.
    assert.include(JSON.stringify(observing.refusedBy), 'output_dlp_action_not_taken')

    const blocking = decide({ detectors: ['pan-luhn'], onMatch: 'block' }, { action: 'block' })
    assert.isTrue(blocking.allowed, 'the same obligation holds on a deployment that blocks')
  })

  test('the report says action-needed where it used to say satisfied', ({ assert }) => {
    // The shipped shape of this defect, read from the side an auditor sees. Before the
    // posture carried the action, this attestation was `satisfied`: the detector was
    // enabled, and nothing in the report could see that every match was delivered.
    const asked = attest({ detectors: ['pan-luhn'], onMatch: 'observe' }, { action: 'block' })

    assert.equal(asked.status, 'action-needed')
    assert.include(asked.evidence, 'observe')
    assert.include(asked.evidence, 'DELIVERED')
  })

  test('an obligation naming no action keeps the meaning it had in v2', ({ assert }) => {
    // The parameter is optional and the manifest bump is what lets an older profile keep
    // its reading: inspection is on, so the obligation holds, whatever the action.
    for (const onMatch of AI_DLP_ACTIONS) {
      const only = decide({ detectors: ['pan-luhn'], onMatch }, { detectors: ['pan-luhn'] })
      assert.isTrue(only.allowed, `a v2-shaped obligation must hold under ${onMatch}`)
    }
  })

  test('an absent onMatch is attested as the pinned default', ({ assert }) => {
    // One resolver, so the posture cannot drift from the default the inspector uses.
    // Asserted through the published constant rather than the literal 'block', because
    // the claim is that the two agree and not that either is any particular word.
    const posture = deployPosture(config({ detectors: ['pan-luhn'] }))
    assert.deepEqual(posture.outputDlp, {
      kind: 'on',
      detectors: ['pan-luhn'],
      action: DEFAULT_AI_DLP_ACTION,
    })
    assert.isTrue(decide({ detectors: ['pan-luhn'] }, { action: DEFAULT_AI_DLP_ACTION }).allowed)
  })

  test('a deployment with no detector refuses whatever action is asked for', ({ assert }) => {
    // `kind: 'off'` answers first, and it has to: an action on a deployment that
    // inspects nothing is not a weaker posture, it is no posture at all.
    for (const action of [...AI_DLP_ACTIONS, undefined]) {
      const off = decide({ detectors: [] }, action === undefined ? {} : { action })
      assert.isFalse(off.allowed)
      assert.include(JSON.stringify(off.refusedBy), 'output_dlp_off')
    }
  })

  test('an action the vocabulary does not have refuses rather than passes', ({ assert }) => {
    // Boot validates obligation parameters, so these arrive from a refactor or a fuzz.
    // A requirement the decider cannot read has to refuse: on a path whose job is
    // refusing cleanly, the alternative is a silent allow.
    for (const action of ['encrypt', 'BLOCK', '', 1, null, ['block'], { action: 'block' }]) {
      const refused = decide({ detectors: ['pan-luhn'], onMatch: 'block' }, { action })
      assert.isFalse(refused.allowed, `action ${JSON.stringify(action)} must refuse`)
      assert.include(JSON.stringify(refused.refusedBy), 'malformed_action')
    }
  })

  test('the attested action is the one the gate applies, for every member', ({ assert }) => {
    // The parity half. A `Record` over the vocabulary rather than three cases, so a new
    // action cannot be added without stating what it does to a stream, and the gate is
    // the real one: `composeOutputGate` with the same config the posture was read from.
    const expected: Record<AiDlpAction, (emitted: string | null) => void> = {
      block: (emitted) => assert.isNull(emitted, 'block must abort the stream'),
      mask: (emitted) => {
        assert.isString(emitted)
        assert.notInclude(emitted ?? '', '4111', 'mask must not ship the match')
        assert.include(emitted ?? '', AI_DLP_MASK)
      },
      observe: (emitted) => assert.equal(emitted, PAN, 'observe must deliver the match untouched'),
    }

    for (const onMatch of AI_DLP_ACTIONS) {
      const dlp: AIOutputDlpConfig = { detectors: ['pan-luhn'], onMatch }
      assert.equal(
        attest(dlp, { action: onMatch }).status,
        'satisfied',
        `${onMatch} must attest as satisfied`
      )
      expected[onMatch](throughGate(dlp, PAN))
    }
  })
})
