import { test } from '@japa/runner'
import { policyDigest } from '../../../../src/compliance/profile_digest.js'
import {
  AI_AUDIT_FIELDS_VERSION,
  auditChecksum,
  canonicalAuditFields,
  type AiAuditRow,
} from '../../../../src/audit/ai_audit_writer.js'
import type { Obligation } from '../../../../src/compliance/types.js'

/**
 * The policy digest on the audit chain: what it must prove, and the one shortcut that
 * would make it lie.
 *
 * Hashing obligation IDS alone is the tempting version and it is wrong. Two profiles
 * sharing ids but differing in parameters, thresholds or effective windows would
 * produce an identical digest, and the audit trail would then claim the same policy
 * was in force when it was not. A digest that can lie is worse than no digest, because
 * it is believed. So every field is covered, and this spec pins each axis separately
 * rather than asserting one blob, so a regression names which axis stopped counting.
 *
 * The chain half matters just as much: `policy_digest` arrived with canonical-fields
 * v2, so a v1 row written before any of this existed still has to verify byte for
 * byte, forever.
 */

function obligation(over: Partial<Obligation> & Pick<Obligation, 'id'>): Obligation {
  return {
    framework: 'test',
    citation: 'a1',
    title: 'title',
    requires: [{ capability: 'audit.chain' }],
    ...over,
  } as Obligation
}

test.group('security: policy digest', () => {
  test('an empty obligation set is null, not the hash of nothing', ({ assert }) => {
    // Null says "ungoverned"; a hex string would say "governed by something". A reader
    // must never have to guess which of the two a row means.
    assert.isNull(policyDigest([]))
  })

  test('it is stable under reordering', ({ assert }) => {
    const a = obligation({ id: 'a' })
    const b = obligation({ id: 'b' })
    const c = obligation({ id: 'c' })
    assert.equal(policyDigest([a, b, c]), policyDigest([c, a, b]))
    assert.equal(policyDigest([a, b, c]), policyDigest([b, c, a]))
  })

  test('it is stable under requirement reordering and parameter key order', ({ assert }) => {
    const first = obligation({
      id: 'x',
      requires: [
        { capability: 'audit.chain' },
        { capability: 'output.dlp', params: { detectors: ['pan-luhn', 'jwt'] } },
      ],
    })
    const second = obligation({
      id: 'x',
      requires: [
        { capability: 'output.dlp', params: { detectors: ['pan-luhn', 'jwt'] } },
        { capability: 'audit.chain' },
      ],
    })
    assert.equal(policyDigest([first]), policyDigest([second]))
  })

  test('it changes when a PARAMETER changes, ids held identical', ({ assert }) => {
    const lenient = obligation({
      id: 'same-id',
      requires: [{ capability: 'output.dlp', params: { detectors: ['pan-luhn'] } }],
    })
    const strict = obligation({
      id: 'same-id',
      requires: [{ capability: 'output.dlp', params: { detectors: ['pan-luhn', 'jwt'] } }],
    })
    assert.notEqual(
      policyDigest([lenient]),
      policyDigest([strict]),
      'hashing ids alone would have made these collide and the audit trail would claim ' +
        'the same policy was in force'
    )
  })

  test('it changes on every other axis that changes what is enforced', ({ assert }) => {
    const base = obligation({ id: 'o' })
    const axes: Obligation[] = [
      obligation({ id: 'o', framework: 'other' }),
      obligation({ id: 'o', citation: 'a2' }),
      obligation({ id: 'o', title: 'different' }),
      obligation({ id: 'o', effectiveFrom: '2026-01-01' }),
      obligation({ id: 'o', effectiveUntil: '2027-01-01' }),
      obligation({ id: 'o', severity: 'advisory' }),
      obligation({ id: 'o', requires: [{ capability: 'input.classifier' }] }),
    ]
    const baseline = policyDigest([base])
    for (const variant of axes) {
      assert.notEqual(policyDigest([variant]), baseline, `axis did not change the digest`)
    }
  })

  test('an explicit mandatory severity hashes as the default does', ({ assert }) => {
    assert.equal(
      policyDigest([obligation({ id: 'o', severity: 'mandatory' })]),
      policyDigest([obligation({ id: 'o' })])
    )
  })

  test('it is non-PII: a fixed-length hex hash, never the content', ({ assert }) => {
    const digest = policyDigest([
      obligation({ id: 'contains.nothing.identifying', title: 'a plain title' }),
    ])
    assert.match(digest!, /^[0-9a-f]{64}$/)
  })

  test('the digest column is covered by every canonical field set from v2 on', ({ assert }) => {
    const row = (
      policyDigest_: string | null,
      fieldsVersion: AiAuditRow['fieldsVersion'] = 2
    ): AiAuditRow => ({
      tenantId: 't1',
      hashVersion: 1,
      op: 'chat',
      outcome: 'completed',
      reason: null,
      principalHash: null,
      sourceHash: null,
      provider: 'claude',
      model: 'm',
      tokens: 1,
      fragments: 1,
      embeddingsCount: 0,
      dimension: 0,
      matchCount: 0,
      idempotentReplay: false,
      occurredAt: '2026-07-01T00:00:00.000Z',
      fieldsVersion,
      modelVersion: null,
      latencyMs: 1,
      estimatedCostMicros: null,
      actualCostMicros: null,
      policyDigest: policyDigest_,
      derivation: null,
    })
    const a = auditChecksum(row('a'.repeat(64)), 1, null)
    const b = auditChecksum(row('b'.repeat(64)), 1, null)
    const none = auditChecksum(row(null), 1, null)
    assert.notEqual(a, b, 'swapping the recorded policy must break the checksum')
    assert.notEqual(a, none)

    // And under whatever set rows are written with TODAY, not only under the one this
    // test was written against. Pinning the number here would have meant every future
    // bump editing an assertion about the digest, which is how a coverage test quietly
    // stops covering the version anybody is actually using.
    const current = AI_AUDIT_FIELDS_VERSION
    assert.notEqual(
      auditChecksum(row('a'.repeat(64), current), 1, null),
      auditChecksum(row('b'.repeat(64), current), 1, null),
      `canonical fields v${current} must still cover the policy digest`
    )
  })

  test('a v1 row still verifies after the v2 cutover', ({ assert }) => {
    // The v1 field set predates the digest entirely, so a historical row must hash the
    // same whatever the (unwritten) digest column holds. Verified by hashing a v1 row
    // twice with different digests and asserting the canonical string is identical.
    const v1 = (digest: string | null): AiAuditRow => ({
      tenantId: 't1',
      hashVersion: 1,
      op: 'chat',
      outcome: 'completed',
      reason: null,
      principalHash: null,
      sourceHash: null,
      provider: 'claude',
      model: 'm',
      tokens: 1,
      fragments: 1,
      embeddingsCount: 0,
      dimension: 0,
      matchCount: 0,
      idempotentReplay: false,
      occurredAt: '2026-07-01T00:00:00.000Z',
      fieldsVersion: 1,
      modelVersion: null,
      latencyMs: null,
      estimatedCostMicros: null,
      actualCostMicros: null,
      policyDigest: digest,
      derivation: null,
    })
    assert.equal(canonicalAuditFields(v1(null), 7), canonicalAuditFields(v1('f'.repeat(64)), 7))
    assert.equal(auditChecksum(v1(null), 7, 'prev'), auditChecksum(v1('f'.repeat(64)), 7, 'prev'))
  })
})
