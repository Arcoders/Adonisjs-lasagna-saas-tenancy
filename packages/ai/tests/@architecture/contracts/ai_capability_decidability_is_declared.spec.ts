import { test } from '@japa/runner'
import {
  AI_CAPABILITY_IDS,
  AI_CAPABILITY_MANIFEST,
  type CapabilityDescriptor,
} from '../../../src/compliance/capabilities.js'
import { attestCapability } from '../../../src/compliance/attest.js'
import { CAPABILITY_DECIDERS, DECIDED_CAPABILITIES } from '../../../src/compliance/deciders.js'
import {
  readAuditDestinations,
  readReplicationStanding,
  type DestinationReading,
  type ReplicationReading,
} from '../../../src/compliance/readings.js'
import type { ReplicationPosition } from '../../../src/audit/audit_replication.js'

/**
 * Every published capability declares WHO decides it, and the declaration matches the
 * one table that does the deciding.
 *
 * This is the witness for G3 of `10-compliance-erasure.md`. Before it, three capabilities
 * were decided twice: `audit.chain`, `output.dlp` and `input.classifier` each had an arm
 * in the evaluator's enforcement table and a second arm in `attest.ts`'s report switch.
 * Two judges for one requirement can disagree, and when they do the gate refuses traffic
 * while the generated matrix reports the control satisfied, which gives an operator two
 * documents that cannot both be true.
 *
 * The assertions here are over the SHIPPED data and the SHIPPED table, imported as
 * TypeScript. `check-ai-invariant-12` makes the same claims over the source text, which
 * is not a duplicate: it runs as plain node in `npm run check`, where no typechecker
 * does, and it therefore still sees a cast or a suppression comment that would make this
 * spec compile against a manifest the union forbids.
 */

/**
 * The report-only half, as READINGS, which is the accommodation D7-I1 does cost.
 *
 * G1 claims the brand "ships with zero spec accommodation", measured when the only
 * literal `ReportPosture` tree-wide was one G3 deletes. G3 then landed this spec, which
 * builds five of them, so the measurement aged in the direction the bundle keeps
 * aging. The accommodation is the right shape rather than a concession: a spec that wants
 * to assert "a destination IS registered" has to produce a registry with something in it,
 * and a spec that wants "every row is confirmed off-site" has to produce the marks that
 * say so. Both are two lines, and neither is a cast.
 */
const NOTHING_LOOKED_UP = {
  offsiteReplication: { kind: 'unlooked' as const, detail: 'this spec did not look it up' },
  replication: { kind: 'unlooked' as const, detail: 'this spec measured nothing' },
}

function destinations(count: number): DestinationReading {
  return readAuditDestinations({
    list: () => Array.from({ length: count }, (_unused, index) => ({ name: `sink-${index}` })),
  })
}

function measuredAt(position: ReplicationPosition): Promise<ReplicationReading> {
  return readReplicationStanding({ configured: true, positions: async () => [position] })
}

test.group('contract: a capability declares who decides it', () => {
  test('the decider table and the library-decided descriptors are the same set', ({ assert }) => {
    const library = AI_CAPABILITY_MANIFEST.filter(
      (d: CapabilityDescriptor) => d.decidedBy === 'library'
    ).map((d) => d.id)
    // Both directions, and the directions catch different defects. A descriptor with no
    // decider is a control that reads live in the matrix and judges nothing; a decider
    // with no descriptor is a verdict an operator cannot discover or write a profile
    // against.
    assert.deepEqual([...library].sort(), [...DECIDED_CAPABILITIES].sort())
    assert.deepEqual([...library].sort(), Object.keys(CAPABILITY_DECIDERS).sort())
    assert.isNotEmpty(library, 'a manifest that decides nothing would pass vacuously')
  })

  test('the three arms partition every published id', ({ assert }) => {
    // No id is both decided and host-evidenced, and none is neither. The descriptor union
    // makes this a compile error; asserting it over the data is what catches the cast.
    const decided = new Set<string>(DECIDED_CAPABILITIES)
    const hosted = AI_CAPABILITY_MANIFEST.filter((d) => d.decidedBy === 'host').map((d) => d.id)
    for (const id of hosted) {
      assert.isFalse(decided.has(id), `${id} is filed to the host and also has a decider`)
    }
    assert.lengthOf(
      [...decided, ...hosted],
      AI_CAPABILITY_IDS.length,
      'every published id is decided by exactly one of the library and the host'
    )
    assert.deepEqual([...decided, ...hosted].sort(), [...AI_CAPABILITY_IDS].sort())
  })

  test('a capability that gates traffic is always decided by this library', ({ assert }) => {
    // A gate that refuses traffic on a fact only the operator can establish is a gate
    // that cannot run. The `enforce` arm types `decidedBy` to the literal `'library'`, so
    // the other spelling does not exist; this holds the shipped data to it.
    const enforce = AI_CAPABILITY_MANIFEST.filter((d) => d.kind === 'enforce')
    assert.isNotEmpty(enforce)
    for (const descriptor of enforce) {
      assert.equal(descriptor.decidedBy, 'library', `${descriptor.id} gates traffic`)
    }
  })

  test('a host-evidenced capability names whose job it is, in a sentence', ({ assert }) => {
    // The type requires the field on that arm. What no type can require is that the
    // sentence says anything, and a line item naming no owner is the quiet disappearance
    // the field exists to prevent.
    const hosted = AI_CAPABILITY_MANIFEST.filter((d) => d.decidedBy === 'host')
    assert.isNotEmpty(hosted)
    for (const descriptor of hosted) {
      assert.isString(descriptor.hostResponsibility)
      assert.isAbove(
        (descriptor.hostResponsibility ?? '').trim().length,
        20,
        `${descriptor.id} names no owner`
      )
    }
  })

  test('every decider is callable with no request facts and no report half', ({ assert }) => {
    // Totality where it is cheapest to break: a decider reached from the report path gets
    // `facts: null`, and one reached from the gate gets `report: null`. A decider that
    // dereferences either without checking throws on a path whose entire job is to
    // report or to refuse cleanly, which would surface as a 500.
    const posture = {
      auditChain: true,
      outputDlp: { kind: 'on' as const, detectors: ['pan-luhn'], action: 'block' as const },
      inputClassifier: true,
      residencyPinned: true,
      embeddingsConfigured: true,
      extractionBodyInspected: false,
    }
    for (const id of DECIDED_CAPABILITIES) {
      const decide = CAPABILITY_DECIDERS[id]
      for (const params of [{}, { mode: 'exempt' }, { detectors: [] }, { providers: [] }]) {
        const noRequest = decide(params, posture, null, { ...posture, ...NOTHING_LOOKED_UP })
        assert.oneOf(noRequest.kind, ['holds', 'refused', 'undecidable'], id)
        assert.isString(noRequest.evidence)
        assert.isAbove(noRequest.evidence.length, 0, `${id} answered with an empty sentence`)
        const noReport = decide(
          params,
          posture,
          { egress: 'chat', provider: 'p', model: 'm', endpointIsLoopback: false },
          null
        )
        assert.oneOf(noReport.kind, ['holds', 'refused', 'undecidable'], id)
        assert.isAbove(noReport.evidence.length, 0, `${id} answered with an empty sentence`)
      }
    }
  })

  test('the one decider needing the report-only half says so rather than guessing', async ({
    assert,
  }) => {
    // `audit.replication.offsite` is the only decider of the fourteen that reads
    // `offsiteReplication` and `replication`, which are the two posture fields that
    // need a container lookup and so are absent on the request path. Asserting the
    // specific member matters and `oneOf` would not do: returning `holds` there would
    // claim every committed audit row is confirmed off-site on the strength of nobody
    // having looked, which is the exact conflation `types.ts` splits the two postures to
    // prevent.
    //
    // This arm is UNREACHABLE from production today, because the gate dispatches only
    // `kind: 'enforce'` ids and this one is `attest`, so the report is its only caller
    // and the report always has the half. The honest reading is that this is the witness
    // keeping a correct arm correct for the day a caller appears, not evidence that a
    // live path depends on it.
    const posture = {
      auditChain: true,
      outputDlp: { kind: 'on' as const, detectors: ['pan-luhn'], action: 'block' as const },
      inputClassifier: true,
      residencyPinned: true,
      embeddingsConfigured: true,
      extractionBodyInspected: false,
    }
    const absent = CAPABILITY_DECIDERS['audit.replication.offsite']({}, posture, null, null)
    assert.equal(absent.kind, 'undecidable')
    assert.include(absent.evidence, 'container lookup')

    // And with the half present it decides, so the arm above is not swallowing the work.
    const measured = CAPABILITY_DECIDERS['audit.replication.offsite']({}, posture, null, {
      ...posture,
      offsiteReplication: destinations(1),
      replication: await measuredAt({ tenantId: 't', headSeq: 10, replicatedSeq: 10 }),
    })
    assert.equal(measured.kind, 'holds')

    // AND NEITHER FACT LOOKED UP IS `undecidable` AND NOT A REFUSAL, which is the arm the
    // literal `offsiteReplication: false` made unreachable: the shipped control asserted that
    // no off-site copy was confirmed, on the strength of nobody having resolved the registry.
    const unlooked = CAPABILITY_DECIDERS['audit.replication.offsite']({}, posture, null, {
      ...posture,
      ...NOTHING_LOOKED_UP,
    })
    assert.equal(unlooked.kind, 'undecidable')
    assert.include(unlooked.evidence, 'this spec did not look it up')

    // AND THE THIRD STANDING REFUSES, which `replicationLag: 0` could not express: the clamp in
    // `replicationLag` produced 0 both for "everything is confirmed off-site" and for "rows a
    // receipt claims are off-site are GONE from this database", so the strongest sentence in the
    // matrix was reachable from the state it most needs to refuse.
    const wiped = CAPABILITY_DECIDERS['audit.replication.offsite']({}, posture, null, {
      ...posture,
      offsiteReplication: destinations(1),
      replication: await measuredAt({ tenantId: 't', headSeq: null, replicatedSeq: 40 }),
    })
    assert.equal(wiped.kind, 'refused')
    assert.include(wiped.evidence, 'ABOVE the surviving chain head')
  })

  test('the attester forwards the parameters it was given to the judge', ({ assert }) => {
    // The oracle at the SEAM, independent of any caller. `attestCapability` gaining a
    // `params` argument is worth nothing if it does not pass it on, and the mutant for
    // this pattern is exactly that: `CAPABILITY_DECIDERS[descriptor.id]({}, ...)`. Held
    // here as well as through a generated control so the pattern is falsifiable at the
    // attester itself and not only three modules downstream.
    const posture = {
      auditChain: true,
      outputDlp: { kind: 'on' as const, detectors: ['pan-luhn'], action: 'block' as const },
      inputClassifier: true,
      residencyPinned: true,
      embeddingsConfigured: true,
      extractionBodyInspected: false,
      ...NOTHING_LOOKED_UP,
    }
    const asked = attestCapability('output.dlp', { detectors: ['jwt'] }, posture)
    assert.equal(asked.status, 'action-needed')
    assert.include(asked.evidence, 'jwt')

    // The same posture with nothing asked for is satisfied, which is what makes the
    // assertion above about the parameters rather than about the posture.
    const unasked = attestCapability('output.dlp', {}, posture)
    assert.equal(unasked.status, 'satisfied')
  })

  test('a refused verdict always carries a reason, and the other two never do', ({ assert }) => {
    // The reason is what the gate puts in a `ComplianceRefusal`, so a refusal without one
    // is a denial an auditor cannot reproduce. Keeping it OFF the other two arms is what
    // stops a report rendering an `undecidable` as though something had been decided.
    const posture = {
      auditChain: false,
      outputDlp: { kind: 'off' as const },
      inputClassifier: false,
      residencyPinned: false,
      embeddingsConfigured: false,
      extractionBodyInspected: true,
    }
    for (const id of DECIDED_CAPABILITIES) {
      const verdict = CAPABILITY_DECIDERS[id]({ mode: 'exempt' }, posture, null, null)
      if (verdict.kind === 'refused') {
        assert.isString(verdict.reason)
        assert.isAbove(verdict.reason.length, 0, `${id} refused with no reason`)
      } else {
        assert.notProperty(verdict, 'reason', `${id} carries a reason on a ${verdict.kind} verdict`)
      }
    }
  })
})
