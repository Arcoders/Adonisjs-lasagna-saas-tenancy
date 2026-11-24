import { test } from '@japa/runner'
import { isWholeByteHexClause } from '../../../../src/config/image_signature_shape.js'
import { matchImageSignature } from '../../../../src/images/image_gate.js'

/**
 * B1 (D10-I1)'s non-numeric half: the one predicate that decides whether a host's image-signature
 * clause is usable, and the parity that stops the boot validator and the matcher disagreeing
 * about it again.
 *
 * They did disagree, and the disagreement was admitted at boot. `validate_config.ts` accepted a
 * clause whose `hex` matched `/^[0-9a-fA-F\s]+$/` and had an even number of digits after
 * stripping whitespace, and two spaces satisfy both: the regex because whitespace is in the
 * character class, the length test because zero is even. `matchesClauseAt` then refused the same
 * clause by the one condition the validator lacked. So a host's signature booted clean, read as
 * configured in every report, and identified no file ever.
 *
 * The invariant is not that the test is here. It is that there is no second place it could be
 * missing from, which is why the second group drives the MATCHER and not a copy of the rule.
 */
test.group('behavior: a signature clause is a whole number of bytes', () => {
  test('whitespace is allowed inside a clause, because that is how a person writes one', ({
    assert,
  }) => {
    assert.isTrue(isWholeByteHexClause('89504e47'))
    assert.isTrue(isWholeByteHexClause('89 50 4e 47'))
    assert.isTrue(isWholeByteHexClause('89\t50\n4e 47'))
    assert.isTrue(isWholeByteHexClause('FF'), 'uppercase is hex too')
  })

  test('the three shapes that address no byte are refused', ({ assert }) => {
    // The empty one is the case the two old copies disagreed about, and the only one of the three
    // that was reachable: a clause of two spaces booted clean and matched nothing.
    assert.isFalse(isWholeByteHexClause(''), 'empty')
    assert.isFalse(isWholeByteHexClause('   '), 'whitespace only')
    assert.isFalse(isWholeByteHexClause('fff'), 'an odd number of digits is not whole bytes')
    assert.isFalse(isWholeByteHexClause('zz'), 'outside the hex alphabet')
  })

  test('a non-string is refused rather than coerced', ({ assert }) => {
    // The parameter is `unknown` on purpose: a plain-JS host reaches this with whatever it wrote,
    // and the boot validator calls it before it knows the field is a string.
    for (const value of [undefined, null, 255, {}, ['ff']]) {
      assert.isFalse(isWholeByteHexClause(value), String(value))
    }
  })
})

/**
 * The matcher's side of the parity. These drive `matchImageSignature`, the function that reads
 * a host's signatures against real bytes, so what is asserted is the behaviour the predicate now
 * governs rather than the predicate a second time.
 */
test.group('behavior: the matcher agrees with what boot admits', () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  test('a clause boot admits is one the matcher can match', ({ assert }) => {
    const signatures = [{ mediaType: 'image/png', match: [{ offset: 0, hex: '89 50 4e 47' }] }]
    assert.equal(matchImageSignature(png, signatures), 'image/png')
  })

  test('a clause boot now refuses is one the matcher never could match', ({ assert }) => {
    // This is the pair that says the disagreement was real. Boot used to admit these and the
    // matcher always refused them, so the signature was inert with nothing able to say so.
    for (const hex of ['', '   ', 'fff']) {
      assert.isFalse(isWholeByteHexClause(hex), `boot refuses ${JSON.stringify(hex)} now`)
      assert.isNull(
        matchImageSignature(png, [{ mediaType: 'image/png', match: [{ offset: 0, hex }] }]),
        `and the matcher never matched ${JSON.stringify(hex)}`
      )
    }
  })

  test('an offset past the bytes in hand matches nothing, which the ceiling is about', ({
    assert,
  }) => {
    // The clause offset's new ceiling is the largest image this package admits, on the argument
    // that an offset past it can never be reached. This is that argument at one byte's scale.
    assert.isNull(
      matchImageSignature(png, [
        { mediaType: 'image/png', match: [{ offset: 64, hex: '89504e47' }] },
      ])
    )
  })
})
