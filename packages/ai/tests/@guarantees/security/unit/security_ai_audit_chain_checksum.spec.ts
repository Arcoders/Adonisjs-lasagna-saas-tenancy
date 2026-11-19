import { storedPrincipalMac } from '../../../../src/audit/audit_seam.js'
import { test } from '@japa/runner'
import {
  auditChecksum,
  canonicalAuditFields,
  type AiAuditRow,
} from '../../../../src/audit/ai_audit_writer.js'
import AiAuditWriter from '../../../../src/audit/ai_audit_writer.js'
import { fakeAuditEnv, sampleAuditRow } from '../../../helpers/fake_audit_db.js'

test.group('security: AI audit chain checksum', () => {
  test('is a deterministic 64-hex digest', ({ assert }) => {
    const row = sampleAuditRow()
    assert.equal(auditChecksum(row, 1, null), auditChecksum(row, 1, null))
    assert.match(auditChecksum(row, 1, null), /^[0-9a-f]{64}$/)
  })

  test('the canonical form is array-shaped (no object-key-order ambiguity)', ({ assert }) => {
    assert.isTrue(canonicalAuditFields(sampleAuditRow(), 1).startsWith('['))
  })

  test('mutating any attributed field changes the checksum', ({ assert }) => {
    const base = auditChecksum(sampleAuditRow(), 1, null)
    const overrides: Partial<AiAuditRow>[] = [
      { op: 'embedding' },
      { outcome: 'aborted' },
      { reason: 'x' },
      { tokens: 43 },
      { model: 'other' },
      { provider: 'deepseek' },
      { matchCount: 1 },
      { fragments: 4 },
      { embeddingsCount: 2 },
      { dimension: 1536 },
      { idempotentReplay: true },
      { principalHash: storedPrincipalMac('b'.repeat(64)) },
      { sourceHash: 'c'.repeat(64) },
      { occurredAt: '2026-07-03T12:00:01.000Z' },
    ]
    for (const over of overrides) {
      assert.notEqual(
        auditChecksum(sampleAuditRow(over), 1, null),
        base,
        `mutating ${JSON.stringify(over)} must change the checksum`
      )
    }
  })

  test('seq and prev-link are part of the digest (chain linkage)', ({ assert }) => {
    const row = sampleAuditRow()
    assert.notEqual(auditChecksum(row, 1, null), auditChecksum(row, 2, null))
    assert.notEqual(auditChecksum(row, 2, 'a'.repeat(64)), auditChecksum(row, 2, 'b'.repeat(64)))
  })

  test('occurred_at is normalized so equivalent instants hash equally (verify round-trip)', ({
    assert,
  }) => {
    assert.equal(
      auditChecksum(sampleAuditRow({ occurredAt: '2026-07-03T12:00:00.000Z' }), 1, null),
      auditChecksum(sampleAuditRow({ occurredAt: '2026-07-03T12:00:00Z' }), 1, null)
    )
  })

  test('THE CANONICAL STRING OF A v3 ROW IS UNCHANGED, which is the property that had to hold', ({
    assert,
  }) => {
    // The minters reproduce the fold's own expressions exactly, and that is not tidiness: a change
    // to the canonical string would recompute every stored row's checksum differently, so every
    // row ever written would report as tampered on the next walk. The literal below is what v3 of
    // the field set produced before the brand existed.
    //
    // `fieldsVersion` IS PINNED IN THE FIXTURE NOW, and that is A7 rather than a workaround. The
    // sample row stamps whatever version is current, so this assertion silently became a test of
    // v4 the moment the principal derivation's version joined the fold, and what it exists to
    // prove is that a row written under v3 still folds to the same bytes. The v4 string gets its
    // own pin below.
    const row = sampleAuditRow({
      tenantId: 't1',
      occurredAt: '2026-07-03T12:00:00.000Z',
      fieldsVersion: 3,
    })
    assert.equal(
      canonicalAuditFields(row, 1),
      JSON.stringify([
        3,
        2,
        't1',
        1,
        'chat',
        'completed',
        null,
        'a'.repeat(64),
        null,
        'claude',
        'claude-opus-4-8',
        42,
        3,
        0,
        0,
        0,
        false,
        '2026-07-03T12:00:00.000Z',
        null,
        null,
        null,
        null,
        null,
        null,
      ])
    )
  })

  test('A7: the v4 string is the v3 one with its marker and the derivation version around it', ({
    assert,
  }) => {
    // What v4 adds and where. It LEADS with its own marker like v2 and v3, so flipping a row's
    // `fields_version` breaks its checksum instead of re-reading it under a set it was never
    // written with, and it ENDS with `hashVersion`, so a stored digest cannot be re-labelled as
    // another derivation's without breaking the row. The middle is byte-identical to v3, which is
    // what makes this a version rather than an edit.
    const over = { tenantId: 't1', occurredAt: '2026-07-03T12:00:00.000Z' } as const
    const v3 = JSON.parse(
      canonicalAuditFields(sampleAuditRow({ ...over, fieldsVersion: 3 }), 1)
    ) as unknown[]
    const v4 = JSON.parse(
      canonicalAuditFields(sampleAuditRow({ ...over, fieldsVersion: 4, hashVersion: 1 }), 1)
    ) as unknown[]

    assert.deepEqual(v4, [4, ...v3, 1])
    // THE OTHER HALF, which the commit before this one could not write: `hashVersion: 2` did not
    // typecheck while the vocabulary had one member, and the comment here said so rather than
    // asserting something weaker. A row whose version could be re-labelled without breaking its
    // checksum is a row whose attribution can be moved to another derivation, and an erasure
    // selector derived under the claimed version then matches nothing.
    assert.notEqual(
      canonicalAuditFields(sampleAuditRow({ ...over, fieldsVersion: 4, hashVersion: 1 }), 1),
      canonicalAuditFields(sampleAuditRow({ ...over, fieldsVersion: 4, hashVersion: 2 }), 1),
      'a re-labelled derivation must break the row'
    )
  })

  test('A5: a fractional cost is TRUNCATED on both sides, where it used to be bound raw', async ({
    assert,
  }) => {
    // The finding, through the path it travelled. `estimated_cost_micros` is a `bigint` column: the
    // fold hashed `Math.trunc(12.5)` and the INSERT bound `12.5`, so the stored row carried a value
    // the checksum was not computed from. The same minter runs on both sides now, so there is one
    // expression rather than two that have to agree.
    const env = fakeAuditEnv()
    const entry = await new AiAuditWriter(env.deps).append(
      sampleAuditRow({ tenantId: 't1', estimatedCostMicros: 12.5 })
    )
    assert.equal(env.inserts[0]!.estimated_cost_micros, 12)
    assert.equal(
      entry.checksum,
      auditChecksum(sampleAuditRow({ tenantId: 't1', estimatedCostMicros: 12.5 }), 1, null),
      'and the checksum is the one the truncated value produces'
    )
  })

  test('A5: a counted column handed a STRING is bound as the number the fold hashed', async ({
    assert,
  }) => {
    // The other six columns the finding did not name. A producer handing `tokens: "12"` hashed
    // `Number("12") || 0` and bound the STRING, so the row verified against a value the database
    // never saw. There is no way to express that now: the bind side calls the same `auditCount`.
    const env = fakeAuditEnv()
    await new AiAuditWriter(env.deps).append(
      sampleAuditRow({ tenantId: 't1', tokens: '12' as unknown as number })
    )
    assert.strictEqual(env.inserts[0]!.tokens, 12)
  })

  test('A5 does NOT force picking the right column, and that half is this assertion', ({
    assert,
  }) => {
    // The invariant says so in its own words: `estimated_cost_micros: auditNullableInt(
    // entry.actualCostMicros)` typechecks, because both are nullable integers. A type cannot tell
    // two values of one shape apart, so what holds this is a case that notices the two columns are
    // different values.
    const row = sampleAuditRow({ estimatedCostMicros: 100, actualCostMicros: 250 })
    const swapped = sampleAuditRow({ estimatedCostMicros: 250, actualCostMicros: 100 })
    assert.notEqual(auditChecksum(row, 1, null), auditChecksum(swapped, 1, null))
  })
})
