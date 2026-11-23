import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import { generateComplianceControls } from '../../../../src/compliance/generated_controls.js'
import { readAuditDestinations } from '../../../../src/compliance/readings.js'
import type { AIComplianceConfig, RegulatoryProfile } from '../../../../src/compliance/types.js'
import type { AiConfig, MultitenancyConfigWithAi } from '../../../../src/config/define_config.js'

/**
 * A generated compliance control reports on the parameters its obligation actually
 * asked for.
 *
 * WHY THIS SPEC IS HERE AND NOT IN THE GOLDEN. `10-compliance-erasure.md` G3 specifies
 * this witness as an amendment to `ai_generated_matrix_golden.spec.ts`, whose fixture it
 * says should stop being a strict superset of the requirement "so params-blindness is
 * exhibitable at all". That amendment is made and it is correct, and it does not run:
 * that spec sits in the `docs` architecture tier, and `bin/test.ts` passes
 * `architectureTiers: ['boundaries', 'contracts']` because the documentation tree this
 * package's docs specs read has not been carried yet, which is the same declared debt
 * that keeps `check-docs-code.mjs` red in the guard register. A witness in a tier
 * nothing executes is exhibitable rather than exhibited. The plant proved it: dropping
 * the params from the call site left the whole suite green.
 *
 * So the live witness is here, in a tier that runs, and the golden keeps its amendment
 * for the day the docs tree lands.
 *
 * THE DEFECT. The report could not see `requirement.params` at all: `attestCapability`
 * took `(id, posture)`, so the arm for `output.dlp` checked that SOME detector was
 * enabled and never which. A deployment running `pan-luhn` against an obligation
 * requiring `jwt` was reported `satisfied` while the gate refused every request for that
 * exact obligation, which hands an operator two documents that cannot both be true. No
 * additive change fixes it, which is why the signature moved.
 */

const NOW = new Date('2026-06-01T00:00:00.000Z')

/** One obligation requiring a detector the deployment under test will not have. */
const FIXTURE: RegulatoryProfile = {
  id: 'fixture-jurisdiction',
  manifestVersion: 1,
  obligations: [
    {
      id: 'zz.art2.inspection',
      framework: 'zzlaw',
      citation: 'art2',
      title: 'Output inspection',
      requires: [{ capability: 'output.dlp', params: { detectors: ['jwt'] } }],
    },
  ],
}

function complianceOf(profiles: RegulatoryProfile[]): AIComplianceConfig {
  return { profiles, applicableProfiles: () => [], now: () => NOW }
}

/** The `ComplianceContext` a control's `detect()` receives; only `config` is read. */
function contextFor(ai: Partial<AiConfig>) {
  const config = {
    ai: { allowedProviders: ['claude'], ...ai },
  } as unknown as MultitenancyConfigWithAi
  return { config, db: {} as Database } as Parameters<
    ReturnType<typeof generateComplianceControls>[number]['detect']
  >[0]
}

function controlsFor(profile: RegulatoryProfile) {
  return generateComplianceControls({
    compliance: complianceOf([profile]),
    // Both readings are REQUIRED since D7-I1, and neither is a boolean: this fixture cites
    // no obligation about off-site replication, so it says it looked and found no
    // destination rather than asserting one does not exist by writing `false`.
    offsiteReplication: async () => readAuditDestinations({ list: () => [] }),
    replication: async () => ({ kind: 'unlooked', detail: 'this fixture wires no sink' }),
  })
}

test.group('behaviour: a generated control reads the obligation it was generated from', () => {
  test('a detector the obligation requires and the deployment lacks is action-needed', async ({
    assert,
  }) => {
    const control = controlsFor(FIXTURE).find((c) => c.id === 'ai-policy:zz.art2.inspection')!
    const detected = await control.detect(contextFor({ outputDlp: { detectors: ['pan-luhn'] } }))
    assert.equal(detected.status, 'action-needed')
    // The sentence names what is MISSING and not only what is enabled, because an
    // operator reading the matrix has to know which detector to turn on.
    assert.include(detected.evidence, 'jwt')
  })

  test('the same obligation is satisfied once the detector it names is enabled', async ({
    assert,
  }) => {
    // The other direction, so the spec above cannot pass by reporting action-needed for
    // everything, which is the cheapest way for this witness to be worthless.
    const control = controlsFor(FIXTURE).find((c) => c.id === 'ai-policy:zz.art2.inspection')!
    const detected = await control.detect(
      contextFor({ outputDlp: { detectors: ['pan-luhn', 'jwt'] } })
    )
    assert.equal(detected.status, 'satisfied')
    assert.include(detected.evidence, 'jwt')
  })

  test('an obligation citing an id this library does not publish is a finding', async ({
    assert,
  }) => {
    // Boot refuses a profile carrying an unknown capability id, so reaching the report
    // with one means boot was bypassed. It used to render as `info` carrying "nothing is
    // attested for it", in the same voice the report uses for a capability deliberately
    // left to the operator. Those are different facts: one is a division of labour, the
    // other is a profile citing something that does not exist.
    const control = controlsFor({
      ...FIXTURE,
      obligations: [
        {
          ...FIXTURE.obligations[0]!,
          // The cast is the bypass itself: this is the state a skipped boot leaves, and
          // the type is what normally makes it unreachable.
          requires: [{ capability: 'egress.provider.allowlistt' as 'output.dlp' }],
        },
      ],
    }).find((c) => c.id === 'ai-policy:zz.art2.inspection')!
    const detected = await control.detect(contextFor({ outputDlp: { detectors: ['jwt'] } }))
    assert.equal(detected.status, 'action-needed')
    assert.include(detected.evidence, 'egress.provider.allowlistt')
    assert.include(detected.evidence, 'does not')
  })
})
