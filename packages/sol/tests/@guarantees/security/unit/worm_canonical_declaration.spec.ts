import { test } from '@japa/runner'
import {
  CANONICAL_FORMATS,
  CANONICAL_WORM_FIELDS,
  CHECKSUM_DISPOSITION,
  CURRENT_CANONICAL_FORMAT,
  canonicalUnder,
  parseCanonicalFormat,
  stableStringify,
  type CanonicalWormSource,
} from '../../../../src/audit/worm_canonical.js'
import {
  WORM_CHAIN_KINDS,
  chainKeyOf,
  parseChainKey,
  renderChainKey,
  type WormChainKey,
} from '../../../../src/audit/worm_chain_key.js'
import {
  WORM_VERDICT_KINDS,
  type WormAnchor,
  type WormBreak,
  type WormLedgerEntry,
  type WormVerdictKind,
  type WormVerifyResult,
} from '../../../../src/audit/worm_ledger_writer.js'

/**
 * WRM-08's disposition map and WRM-10's chain key, as declarations rather than as behaviour.
 *
 * WHAT THIS FILE CAN AND CANNOT WITNESS, which is the honest half. The forcing in both of these is at
 * COMPILE time: `satisfies Record<keyof WormLedgerEntry, ChecksumDisposition>` is what makes a new
 * column a build failure, the two `Exclude`-to-`never` constants are what hold the array and the map
 * against each other, and `assertNever` is what makes a third chain kind one. None of those is a
 * runtime fact, so none of them is assertable here, and `13-audit-worm.md`'s mutants for them are
 * PLANTS watched against `tsc` rather than tests. What is assertable is everything a reader of the two
 * modules would otherwise have to take on trust: that the map really is total over the entry today,
 * that no `why` is empty, that the sets really do agree, and that the two parsers refuse what they
 * say they refuse.
 *
 * AND ONE THING HERE IS A GUARD AGAINST THE ASSERTION ITSELF. The two compile-time constants were
 * written naked first, `Exclude<A, B> extends never ? true : never`, which inverts: the conditional
 * distributes over a `never` checked type, so the assertion failed exactly when the sets agreed. The
 * runtime set comparison below would have caught that in the direction that matters, and it is kept
 * for that reason rather than as a duplicate of the compile-time rule.
 */

/** A fully populated entry, so a test can read the entry's own keys rather than a list. */
const ENTRY: WormLedgerEntry = {
  id: '11111111-1111-4111-8111-111111111111',
  tenantId: 'tenant-1',
  chain: { kind: 'tenant', tenantId: 'tenant-1' },
  seq: '1',
  format: CURRENT_CANONICAL_FORMAT,
  checksum: 'a'.repeat(64),
  prevChecksum: null,
  action: 'audit:declaration',
  subjectHash: 'b'.repeat(64),
  category: 'marketing',
  reason: 'consent',
  metadata: { k: 1 },
  occurredAt: '2026-07-04T10:00:00.000Z',
}

const SOURCE: CanonicalWormSource = ENTRY

const ANCHOR: WormAnchor = { chain: ENTRY.chain, seq: '1', checksum: 'a'.repeat(64) }
const BREAK: WormBreak = { chain: ENTRY.chain, seq: '1', reason: 'checksum' }

test.group('WRM-08, every column of the entry is dispositioned', () => {
  test('the map is total over the entry and carries nothing the entry does not have', ({
    assert,
  }) => {
    // Both directions. The compiler holds the first through `satisfies`; it does NOT hold the second,
    // because an extra key in a `satisfies Record<K, V>` object is an excess-property error only for
    // a fresh literal and this object is one, so that half is held by the compiler too and asserted
    // here because a reader cannot see which half is which from the source.
    assert.deepEqual(Object.keys(CHECKSUM_DISPOSITION).sort(), Object.keys(ENTRY).sort())
  })

  test('every canonical entry renders a string and every excluded one gives a reason', ({
    assert,
  }) => {
    for (const [key, disposition] of Object.entries(CHECKSUM_DISPOSITION)) {
      if (disposition.kind === 'canonical') {
        assert.isString(disposition.render(ENTRY), `"${key}" rendered a non-string`)
      } else {
        // A `why` nobody wrote is the shape this map exists to prevent one step in: the map forces a
        // DECLARATION and not a correct one, and an empty declaration is not one.
        assert.isAbove(
          disposition.why.trim().length,
          20,
          `"${key}" is excluded from the checksum with no reason a reviewer can read`
        )
      }
    }
  })

  test('the array and the canonical keys of the map are the same set, in both directions', ({
    assert,
  }) => {
    const fromMap = Object.entries(CHECKSUM_DISPOSITION)
      .filter(([, d]) => d.kind === 'canonical')
      .map(([k]) => k)
      .sort()
    assert.deepEqual([...CANONICAL_WORM_FIELDS].sort(), fromMap)
  })

  test('the four excluded columns are the four this invariant names, and `format` is one of them', ({
    assert,
  }) => {
    // Named rather than counted, because the interesting one is `format`: a stored id flipped to
    // another member of CANONICAL_FORMATS already reports `broken`, since verification then
    // recomputes the row under a different canonicaliser, and that IS the correct answer for an
    // edited stored row. Inside the checksum it would make the row broken for a second reason and
    // tell a reader nothing new.
    const excluded = Object.entries(CHECKSUM_DISPOSITION)
      .filter(([, d]) => d.kind === 'excluded')
      .map(([k]) => k)
      .sort()
    assert.deepEqual(excluded, ['checksum', 'format', 'id', 'prevChecksum'])
  })

  test('the canonical text is the rendered fields in the array order and nothing else', ({
    assert,
  }) => {
    // The canonicaliser is derived from the two declarations, so this is the assertion that it is
    // derived and not merely declared beside a literal list that happens to agree.
    const expected = JSON.stringify(
      CANONICAL_WORM_FIELDS.map((field) => {
        const disposition = CHECKSUM_DISPOSITION[field]
        if (disposition.kind !== 'canonical') throw new Error(`"${field}" is not canonical`)
        return disposition.render(ENTRY)
      })
    )
    assert.equal(canonicalUnder(CURRENT_CANONICAL_FORMAT, SOURCE), expected)
  })

  test('a null renders as the four characters `null` and can never collide with a value', ({
    assert,
  }) => {
    // The rule the map's docblock states, asserted rather than trusted. A sentinel like the empty
    // string would fold `subjectHash: null` and `subjectHash: ''` into one checksum, which is R6
    // inside the serialisation this invariant exists to pin.
    const absent = canonicalUnder(CURRENT_CANONICAL_FORMAT, { ...SOURCE, subjectHash: null })
    const empty = canonicalUnder(CURRENT_CANONICAL_FORMAT, { ...SOURCE, subjectHash: '' })
    const literal = canonicalUnder(CURRENT_CANONICAL_FORMAT, { ...SOURCE, subjectHash: 'null' })
    assert.notEqual(absent, empty)
    assert.notEqual(absent, literal)
    assert.include(absent, '"null"')
  })

  test('metadata key order does not reach the canonical text', ({ assert }) => {
    assert.equal(
      canonicalUnder(CURRENT_CANONICAL_FORMAT, { ...SOURCE, metadata: { a: 1, b: 2 } }),
      canonicalUnder(CURRENT_CANONICAL_FORMAT, { ...SOURCE, metadata: { b: 2, a: 1 } })
    )
    assert.equal(stableStringify({ b: 2, a: 1 }), '{"a":1,"b":2}')
  })
})

test.group('WRM-08, the format is parsed at the boundary and dispatched after', () => {
  test('a member of the vocabulary parses and anything else refuses with the raw value', ({
    assert,
  }) => {
    for (const format of CANONICAL_FORMATS) {
      assert.deepEqual(parseCanonicalFormat(format), { kind: 'known', value: format })
    }
    assert.deepEqual(parseCanonicalFormat('2'), { kind: 'unknown', raw: '2' })
    assert.deepEqual(parseCanonicalFormat(''), { kind: 'unknown', raw: '' })
    assert.deepEqual(parseCanonicalFormat(1), { kind: 'unknown', raw: 1 })
    assert.deepEqual(parseCanonicalFormat(null), { kind: 'unknown', raw: null })
    assert.deepEqual(parseCanonicalFormat(undefined), { kind: 'unknown', raw: undefined })
  })

  test('the parser takes `unknown` and never coerces, which is what keeps `1` out of the vocabulary', ({
    assert,
  }) => {
    // `String(1)` is `'1'`, which IS a member, so a parser that coerced would accept a numeric column
    // as the format it is NOT: the column is `text`, so a number coming back out of it means the
    // driver or the row is not what this build thinks, which is exactly the state to refuse.
    assert.equal(parseCanonicalFormat(1).kind, 'unknown')
    assert.equal(parseCanonicalFormat('1').kind, 'known')
  })

  test('the current format is a member of the vocabulary', ({ assert }) => {
    // Cheap, and it is the one way the writer could stamp rows with an id the verifier refuses.
    assert.include(CANONICAL_FORMATS as readonly string[], CURRENT_CANONICAL_FORMAT)
  })
})

test.group('WRM-02, the verdict kinds are a closed vocabulary', () => {
  test('the array and the union carry the same SIX kinds, in both directions', ({ assert }) => {
    // WRM-02's guard field asks for "a `Record` over the closed kind array at every consumer", and
    // sol has no consumer yet: the doctor line that reads a verdict is WRM-03's. So the array was
    // PUBLISHED AND READ BY NOTHING, which is the R4 shape this bundle is named after, found in this
    // pass's own work rather than in the carried code. This is the reader, and it is the one that
    // makes the array worth having: the `Record` below is total over it, so a NEW verdict kind
    // fails to compile here, and the second loop holds the array against the union's own members, so
    // a kind removed from the array while the union keeps it fails too. THE SIXTH ARRIVED ON
    // 2026-12-03 AND THIS IS WHERE IT WAS NOTICED: `unreadable` was added to the union and the
    // array, and the `Record` here is the one place in the package that stopped compiling, which is
    // this case doing the job its own comment claims for it rather than a prediction about one. The
    // array cannot be checked against the union by the compiler alone, because a union's members
    // are not enumerable.
    const everyKind: Record<WormVerdictKind, WormVerifyResult> = {
      intact: { kind: 'intact', checked: 1, through: ANCHOR },
      empty: { kind: 'empty' },
      broken: { kind: 'broken', checked: 1, at: BREAK },
      incomplete: { kind: 'incomplete', checked: 1, through: ANCHOR, reason: 'row-budget' },
      unverifiable: {
        kind: 'unverifiable',
        checked: 1,
        at: { chainKey: 'tenant:tenant-1', seq: '1' },
        reason: 'unknown-canonical-format',
        stored: '99',
      },
      unreadable: {
        kind: 'unreadable',
        checked: 0,
        reason: 'row-security',
        chains: ['tenant:tenant-1'],
      },
    }
    assert.deepEqual([...WORM_VERDICT_KINDS].sort(), Object.keys(everyKind).sort())
    for (const kind of WORM_VERDICT_KINDS) assert.equal(everyKind[kind].kind, kind)
  })

  test('only `intact` and `incomplete` carry a resume point, and only `empty` carries nothing', ({
    assert,
  }) => {
    // The arms differ in what they can SAY, which is the whole reason this is a union rather than a
    // boolean with optional fields beside it: a consumer cannot read an anchor off `empty` or a break
    // off `intact` by accident, and `{ ok, checked, break? }` admitted both.
    const withAnchor: WormVerdictKind[] = ['intact', 'incomplete']
    const withPosition: WormVerdictKind[] = ['broken', 'unverifiable']
    // THE THIRD GROUP ARRIVED ON 2026-12-03 AND THIS CASE IS WHAT ASKED FOR IT. `unreadable` carries
    // neither an anchor nor a position: a chain it could not see has no row to name, so what it
    // reports is the CHAIN KEYS the roster named and the walk did not reach the end of. The case
    // went red on the addition with its own message, "a new verdict arrived and nobody said what it
    // can report", which is the rule working rather than a prediction that it would.
    const withChains: WormVerdictKind[] = ['unreadable']
    assert.lengthOf(
      [...withAnchor, ...withPosition, ...withChains, 'empty' as const],
      WORM_VERDICT_KINDS.length
    )
    for (const kind of WORM_VERDICT_KINDS) {
      assert.isTrue(
        withAnchor.includes(kind) ||
          withPosition.includes(kind) ||
          withChains.includes(kind) ||
          kind === 'empty',
        `"${kind}" is in the vocabulary and in neither group, so a new verdict arrived and nobody said what it can report`
      )
    }
  })
})

test.group('WRM-10, the chain key is a closed value', () => {
  test('the derivation reads the tenant and nothing else', ({ assert }) => {
    assert.deepEqual(chainKeyOf('A'), { kind: 'tenant', tenantId: 'A' })
    assert.deepEqual(chainKeyOf(null), { kind: 'platform' })
    assert.deepEqual(chainKeyOf(undefined), { kind: 'platform' })
  })

  test('both kinds render, and the prefix is what keeps the two spaces apart', ({ assert }) => {
    assert.equal(renderChainKey({ kind: 'platform' }), 'platform')
    assert.equal(renderChainKey({ kind: 'tenant', tenantId: 'A' }), 'tenant:A')
    // A tenant whose id is the literal text `platform` is a cross-chain collision reachable by
    // naming a tenant, and the id is a host-supplied string.
    assert.notEqual(
      renderChainKey({ kind: 'tenant', tenantId: 'platform' }),
      renderChainKey({ kind: 'platform' })
    )
  })

  test('the vocabulary has exactly the two kinds the union has', ({ assert }) => {
    assert.deepEqual([...WORM_CHAIN_KINDS], ['tenant', 'platform'])
    const everyKind: Record<(typeof WORM_CHAIN_KINDS)[number], WormChainKey> = {
      tenant: { kind: 'tenant', tenantId: 'A' },
      platform: { kind: 'platform' },
    }
    for (const kind of WORM_CHAIN_KINDS) assert.equal(everyKind[kind].kind, kind)
  })

  test('reading a stored key round-trips and refuses the shapes the renderer cannot produce', ({
    assert,
  }) => {
    for (const chain of [
      { kind: 'platform' } as const,
      { kind: 'tenant', tenantId: 'A' } as const,
      { kind: 'tenant', tenantId: 'platform' } as const,
      { kind: 'tenant', tenantId: 'a:b:c' } as const,
    ]) {
      assert.deepEqual(parseChainKey(renderChainKey(chain)), { kind: 'known', value: chain })
    }
    // Each of these is a value a hand-edited column can hold and the renderer cannot write. A reader
    // that split on the colon and trusted the halves would call the first a tenant whose id is the
    // empty string and the second the platform chain.
    for (const raw of ['tenant:', 'platform:x', 'cohort:7', '', 'TENANT:A', null, 7]) {
      assert.equal(parseChainKey(raw).kind, 'unknown', `"${String(raw)}" was read as a chain`)
    }
  })
})
