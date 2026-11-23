import { test } from '@japa/runner'
import { aiAuditReplicationControl } from '../../../../src/compliance/ai_compliance_controls.js'
import {
  readAuditDestinations,
  readReplicationStanding,
  type DestinationReading,
  type ReplicationReading,
} from '../../../../src/compliance/readings.js'
import type { ReplicationPosition } from '../../../../src/audit/audit_replication.js'

/**
 * The off-site replication control, which had NO spec importing it before D7-I1.
 *
 * G1 of `10-compliance-erasure.md`, location `ai_compliance_controls.ts:141`. The control
 * built its own report posture and wrote `offsiteReplication: false` into it as a
 * LITERAL, a few lines of wiring from a registry that knows the answer. So the decider's
 * strongest arm was unreachable on every deployment that has ever run this code: a host
 * with three audit destinations registered was attested as having none, and every
 * attestation read "no confirmed off-site copy" whatever the deployment did.
 *
 * What makes the repair checkable rather than merely tidier is the brand. The value this
 * control now passes can only have come from `readAuditDestinations`, so the assertions
 * below drive the control through the same minters production does, with the registry and
 * the replication marks as fakes. A spec that wanted to claim a destination exists has to
 * produce one, which is the asymmetry `readings.ts` is built around: asserting needs the
 * mint, and saying "I did not look" is one line.
 *
 * THE DECISION THIS PINS IS THE USER'S, decision 4 of section 8: a truthful
 * `{ kind: 'registered' }` is promoted to `satisfied` rather than staying `info`. The
 * `info` it replaces was written for a value that could only ever be false.
 */

const ctx = (ai: unknown) => ({ config: { ai } as never, db: {} as never })

function destinations(count: number): DestinationReading {
  return readAuditDestinations({
    list: () => Array.from({ length: count }, (_unused, index) => ({ name: `sink-${index}` })),
  })
}

function measuredAt(...positions: ReplicationPosition[]): Promise<ReplicationReading> {
  return readReplicationStanding({ configured: true, positions: async () => positions })
}

const NO_SINK: ReplicationReading = {
  kind: 'unlooked',
  detail: 'no replication sink is configured in this deployment',
}

function control(deps: {
  readonly readDestinations: () => Promise<DestinationReading>
  readonly readReplication: () => Promise<ReplicationReading>
}) {
  return aiAuditReplicationControl(deps).detect(ctx({ audit: { enabled: true } }))
}

test.group('behaviour: the off-site replication control reports what it looked up', () => {
  test('A REGISTERED DESTINATION IS SATISFIED, which the literal false made unreachable', async ({
    assert,
  }) => {
    const detected = await control({
      readDestinations: async () => destinations(2),
      readReplication: async () => NO_SINK,
    })

    assert.equal(detected.status, 'satisfied')
    // The count is in the sentence, and it is the thing a reading cannot invent without
    // having called `list()`.
    assert.include(detected.evidence, '2 audit destination(s) are registered')
    // And the claim stays honest about what a best-effort fan-out can show.
    assert.include(detected.evidence, 'unreceipted')
  })

  test('no destination and no sink is info, because nobody turned the feature on', async ({
    assert,
  }) => {
    const detected = await control({
      readDestinations: async () => destinations(0),
      readReplication: async () => NO_SINK,
    })

    // Softened from action-needed, which is this control's own rule and unchanged: an
    // unmet optional posture is information, and a wired sink that is behind is work.
    assert.equal(detected.status, 'info')
    assert.include(detected.evidence, 'No audit destination is registered')
  })

  test('a configured sink that is behind stays action-needed', async ({ assert }) => {
    const detected = await control({
      readDestinations: async () => destinations(0),
      readReplication: async () => measuredAt({ tenantId: 't', headSeq: 90, replicatedSeq: 40 }),
    })

    assert.equal(detected.status, 'action-needed')
    assert.include(detected.evidence, '50 row(s) are not')
  })

  test('a mark ABOVE the surviving head refuses, and is not softened', async ({ assert }) => {
    // A8's state, reached through this control: rows a stored receipt claims are off-site
    // are gone from this database. It is measured, so the softening does not apply.
    const detected = await control({
      readDestinations: async () => destinations(1),
      readReplication: async () => measuredAt({ tenantId: 't', headSeq: null, replicatedSeq: 12 }),
    })

    assert.equal(detected.status, 'action-needed')
    assert.include(detected.evidence, 'ABOVE the surviving chain head')
  })

  test('every committed row confirmed off-site is satisfied', async ({ assert }) => {
    const detected = await control({
      readDestinations: async () => destinations(1),
      readReplication: async () => measuredAt({ tenantId: 't', headSeq: 10, replicatedSeq: 10 }),
    })

    assert.equal(detected.status, 'satisfied')
    assert.include(detected.evidence, 'no mark sits above its chain head')
  })

  test('A FAILED LOOKUP SAYS SO, and never that nothing is off-site', async ({ assert }) => {
    // The fail posture, in G1's words: fail-closed on the claim. Both lookups throw, so
    // neither fact is asserted and the report prints the sentences the control wrote for
    // exactly this case. The shipped code could not reach this state for the destination
    // half, because it never looked.
    const detected = await control({
      readDestinations: async () => {
        throw new Error('container is gone')
      },
      readReplication: async () => {
        throw new Error('database is gone')
      },
    })

    assert.equal(detected.status, 'info')
    assert.include(detected.evidence, 'audit destination registry could not be read')
    assert.include(detected.evidence, 'replication marks could not be read')
    assert.notInclude(detected.evidence, 'No audit destination is registered')
  })

  test('the control carries no framework token of its own', async ({ assert }) => {
    // The same assertion its three siblings carry: a citation this library invented on an
    // operator's behalf is what the regulation-as-data engine exists to delete.
    assert.deepEqual(
      aiAuditReplicationControl({
        readDestinations: async () => destinations(1),
        readReplication: async () => NO_SINK,
      }).frameworks,
      []
    )
  })
})
