import { test } from '@japa/runner'
import type { Database } from '@adonisjs/lucid/database'
import {
  controlIdFor,
  generateComplianceControls,
} from '../../../src/compliance/generated_controls.js'
import {
  readAuditDestinations,
  type DestinationReading,
  type ReplicationReading,
} from '../../../src/compliance/readings.js'
import type { AIComplianceConfig, RegulatoryProfile } from '../../../src/compliance/types.js'
import type { AiConfig, MultitenancyConfigWithAi } from '../../../src/config/define_config.js'

/**
 * The compliance matrix, generated rather than maintained.
 *
 * A golden test over a fixture profile, because the payoff of this whole wave is a
 * claim that has to be checked rather than asserted in prose: adding a regulation is a
 * profile entry, and `tenant:compliance:report --framework=<anything>` works the day it
 * lands with no library release. The fixture cites a framework this library has never
 * heard of, on purpose. If the generated token came from anywhere but host data, that
 * is where it would show.
 *
 * The other half is that the matrix cannot drift from enforcement, because both read
 * the same profile. So this asserts the citations and the in-force reasoning, and the
 * evaluator specs assert what those same obligations refuse.
 */

const FIXTURE: RegulatoryProfile = {
  id: 'fixture-jurisdiction',
  manifestVersion: 1,
  obligations: [
    {
      id: 'zz.art1.records',
      framework: 'zzlaw',
      citation: 'art1',
      title: 'Records of processing',
      requires: [{ capability: 'audit.chain' }],
    },
    {
      id: 'zz.art2.inspection',
      framework: 'zzlaw',
      citation: 'art2',
      title: 'Output inspection',
      // `jwt` and not `pan-luhn`, so the deployment this fixture is judged against is
      // NOT a superset of what the obligation requires. It used to require `pan-luhn`
      // while every case configured `['pan-luhn', 'jwt']`, which is a strict superset, so
      // a report that ignored `requirement.params` entirely gave the same answer as one
      // that read them and params-blindness could not be exhibited at all.
      requires: [{ capability: 'output.dlp', params: { detectors: ['jwt'] } }],
    },
    {
      id: 'zz.art3.classification',
      framework: 'zzlaw',
      citation: 'art3',
      title: 'Data classification ceiling',
      requires: [{ capability: 'egress.classification.max', params: { level: 'internal' } }],
    },
    {
      id: 'zz.art4.future',
      framework: 'zzlaw',
      citation: 'art4',
      title: 'Not yet in force',
      effectiveFrom: '2099-01-01',
      requires: [{ capability: 'audit.chain' }],
    },
    {
      id: 'zz.art5.advisory',
      framework: 'zzlaw',
      citation: 'art5',
      title: 'Advisory oversight',
      severity: 'advisory',
      requires: [{ capability: 'input.classifier' }],
    },
  ],
}

const NOW = new Date('2026-07-01T00:00:00.000Z')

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

/**
 * The two report-only readings, where this spec used to pass `async () => false`.
 *
 * NINE OCCURRENCES OF THAT THUNK IN THIS FILE ARE WHY D7-I1 IS NOT A RESOLVER TYPE. The
 * first design typed the fact as `() => Promise<boolean>` and called it a forcing
 * function; `async () => false` typechecks against it, and this file is the measurement
 * that it is the house idiom rather than a slip. A reading cannot be written that way:
 * `none` is an assertion about the deployment and only `readAuditDestinations` can make
 * it, which is why the helper below builds a registry instead of a boolean.
 */
function destinations(count: number): DestinationReading {
  return readAuditDestinations({
    list: () => Array.from({ length: count }, (_unused, index) => ({ name: `sink-${index}` })),
  })
}

const NO_DESTINATION: DestinationReading = destinations(0)

const NOT_MEASURED: ReplicationReading = {
  kind: 'unlooked',
  detail: 'this fixture wires no replication sink',
}

test.group('docs: the compliance matrix is generated from host profiles', () => {
  test('one control per obligation, plus the digest control', ({ assert }) => {
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    assert.deepEqual(
      controls.map((c) => c.id),
      [
        'ai-policy:zz.art1.records',
        'ai-policy:zz.art2.inspection',
        'ai-policy:zz.art3.classification',
        'ai-policy:zz.art4.future',
        'ai-policy:zz.art5.advisory',
        'ai-policy-digest',
      ]
    )
    assert.equal(controlIdFor(FIXTURE.obligations[0]!), 'ai-policy:zz.art1.records')
  })

  test('the framework token comes from host data, for a framework the library never heard of', ({
    assert,
  }) => {
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    const tokens = controls.flatMap((c) => c.frameworks)
    assert.deepEqual(tokens, ['zzlaw:art1', 'zzlaw:art2', 'zzlaw:art3', 'zzlaw:art4', 'zzlaw:art5'])
    // The kernel filters on the token prefix, so `--framework=zzlaw` selects exactly
    // these and nothing else. That is the "works the day the profile lands" claim.
    const prefix = (t: string) => t.split(':')[0]
    assert.deepEqual([...new Set(tokens.map(prefix))], ['zzlaw'])
    // The digest control carries no token on purpose: it identifies the policy the
    // citations came from, so it belongs in every report and in no filter.
    assert.isEmpty(controls.find((c) => c.id === 'ai-policy-digest')!.frameworks)
  })

  test('a satisfied posture, an unmet one, and one only the operator can answer', async ({
    assert,
  }) => {
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    const byId = new Map(controls.map((c) => [c.id, c]))
    const ctx = contextFor({ outputDlp: { detectors: [] } })

    const records = await byId.get('ai-policy:zz.art1.records')!.detect(ctx)
    assert.equal(records.status, 'satisfied')
    assert.include(records.evidence, 'In force')

    const inspection = await byId.get('ai-policy:zz.art2.inspection')!.detect(ctx)
    assert.equal(inspection.status, 'action-needed')
    assert.isNotEmpty(inspection.hostResponsibility)

    // The honest one: this library cannot classify the request payload, so the control
    // says so and names whose job it is instead of claiming credit.
    const classification = await byId.get('ai-policy:zz.art3.classification')!.detect(ctx)
    assert.equal(classification.status, 'info')
    assert.include(classification.hostResponsibility, 'never sees a classification')
  })

  test('a satisfied requirement flips with the posture that backs it', async ({ assert }) => {
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    const inspection = controls.find((c) => c.id === 'ai-policy:zz.art2.inspection')!
    const detected = await inspection.detect(
      contextFor({ outputDlp: { detectors: ['pan-luhn', 'jwt'] } })
    )
    assert.equal(detected.status, 'satisfied')
    assert.include(detected.evidence, 'pan-luhn')
  })

  test('a report reads the detectors an obligation actually asked for', async ({ assert }) => {
    // The defect this exhibits: the report used to check that SOME detector was enabled
    // and never which. A deployment running `pan-luhn` against an obligation requiring
    // `jwt` was reported satisfied, so the matrix claimed a control that the gate itself
    // refuses on every request. The report physically could not see `requirement.params`
    // before, which is why no additive change could have fixed it.
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    const inspection = controls.find((c) => c.id === 'ai-policy:zz.art2.inspection')!
    const detected = await inspection.detect(contextFor({ outputDlp: { detectors: ['pan-luhn'] } }))
    assert.equal(detected.status, 'action-needed')
    // The sentence names what is missing rather than only what is on, because an
    // operator reading the matrix has to know which detector to turn on.
    assert.include(detected.evidence, 'jwt')
  })

  test('an obligation not yet in force reports info, and enforces nothing', async ({ assert }) => {
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    const future = await controls
      .find((c) => c.id === 'ai-policy:zz.art4.future')!
      .detect(contextFor({}))
    assert.equal(future.status, 'info')
    assert.include(future.evidence, 'Not in force')
    assert.include(future.evidence, '2099-01-01')
  })

  test('an advisory obligation never reports as action-needed', async ({ assert }) => {
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    // input.classifier is unwired, so a mandatory obligation would be action-needed.
    const advisory = await controls
      .find((c) => c.id === 'ai-policy:zz.art5.advisory')!
      .detect(contextFor({}))
    assert.equal(advisory.status, 'info')
  })

  test('the digest control names the profiles and the policy in force', async ({ assert }) => {
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    const digest = await controls.find((c) => c.id === 'ai-policy-digest')!.detect(contextFor({}))
    assert.equal(digest.status, 'info')
    assert.include(digest.evidence, 'fixture-jurisdiction')
    // Four of the five obligations are in force at the fixture clock.
    assert.include(digest.evidence, '4 obligation(s) in force')
    assert.match(digest.evidence, /policy digest [0-9a-f]{64}/)
  })

  test('an obligation id shared by two profiles yields one control, not two findings', ({
    assert,
  }) => {
    const twin: RegulatoryProfile = { ...FIXTURE, id: 'second-jurisdiction' }
    const controls = generateComplianceControls({
      compliance: complianceOf([FIXTURE, twin]),
      offsiteReplication: async () => NO_DESTINATION,
      replication: async () => NOT_MEASURED,
    })
    const ids = controls.map((c) => c.id)
    assert.lengthOf(new Set(ids), ids.length)
  })

  test('offsite replication is resolved per report, not captured at boot', async ({ assert }) => {
    let registered = false
    const profile: RegulatoryProfile = {
      id: 'p',
      manifestVersion: 1,
      obligations: [
        {
          id: 'p.offsite',
          framework: 'zzlaw',
          citation: 'art9',
          title: 'Offsite replication',
          requires: [{ capability: 'audit.replication.offsite' }],
        },
      ],
    }
    const control = generateComplianceControls({
      compliance: complianceOf([profile]),
      offsiteReplication: async () => (registered ? destinations(1) : NO_DESTINATION),
      replication: async () => NOT_MEASURED,
    }).find((c) => c.id === 'ai-policy:p.offsite')!

    assert.equal((await control.detect(contextFor({}))).status, 'action-needed')
    registered = true
    assert.equal(
      (await control.detect(contextFor({}))).status,
      'satisfied',
      'a host that registers a destination in its own ready() must be seen by the next report'
    )
  })
})
