import { test } from '@japa/runner'
import {
  deriveExtractionHandleMacKey,
  mintExtractionHandle,
  verifyExtractionHandle,
  MAX_AI_EXTRACTION_HANDLE_FIELD_CHARS,
  type ExtractionIdentity,
} from '../../../../src/extraction/extraction_handle.js'

/**
 * The handle exists so a correction can name an extraction. Everything below is
 * one property: a correction cannot be attributed to anything other than the
 * extraction that actually happened.
 *
 * That matters because the whole point of the correction loop is a hit rate per
 * model, and every failure here corrupts it silently rather than loudly. A
 * correction filed against the wrong model does not error; it just makes one
 * model's record worse and another's better, and nobody can tell afterwards.
 */

const KEY = deriveExtractionHandleMacKey('an-app-key-that-is-long-enough-to-be-real')
const OTHER_KEY = deriveExtractionHandleMacKey('a-different-deployments-app-key')

const TENANT = '4c1f0e2a-9f7b-4a1e-9a52-1f4c0d3b7e21'
const IDENTITY: ExtractionIdentity = {
  tenantId: TENANT,
  schemaName: 'invoice',
  provider: 'claude',
  model: 'a-model',
  modelVersion: 'a-model-20260101',
}

/** The resolution as it comes back to a host, for handing to `verify`. */
function mint(identity: ExtractionIdentity = IDENTITY) {
  return mintExtractionHandle(KEY, identity)
}

function verify(
  resolution: ReturnType<typeof mint>,
  tenantId = TENANT,
  schemaName = 'invoice',
  key = KEY
) {
  return verifyExtractionHandle(key, tenantId, schemaName, resolution)
}

test.group('extraction handle: the round trip', () => {
  test('a freshly minted resolution verifies and yields its nonce', ({ assert }) => {
    const resolution = mint()
    const nonce = verify(resolution)
    assert.isNotNull(nonce)
    assert.equal(resolution.handle.split('.')[0], nonce)
  })

  test('the model fields come back in the clear, because the host has to read them', ({
    assert,
  }) => {
    const resolution = mint()
    assert.equal(resolution.provider, 'claude')
    assert.equal(resolution.model, 'a-model')
    assert.equal(resolution.modelVersion, 'a-model-20260101')
  })

  test('every extraction gets a distinct nonce, which is what dedup keys on', ({ assert }) => {
    // Two answers to the same question under the same model must not collide: the
    // nonce is the only thing separating them, and a collision would merge two
    // extractions' corrections into one and undercount the denominator.
    const nonces = new Set(Array.from({ length: 64 }, () => mint().handle.split('.')[0]))
    assert.equal(nonces.size, 64)
  })
})

test.group('extraction handle: attribution cannot be moved', () => {
  const MOVES: Array<{ what: string; change: Partial<ExtractionIdentity> }> = [
    { what: 'the model that answered', change: { model: 'a-cheaper-model' } },
    { what: 'the model version', change: { modelVersion: 'a-model-20991231' } },
    { what: 'the provider', change: { provider: 'deepseek' } },
    { what: 'a null model into a named one', change: { model: null } },
  ]

  for (const move of MOVES) {
    test(`a correction cannot be re-pointed at ${move.what}`, ({ assert }) => {
      const resolution = mint()
      // The exact shape of the real failure: a host UI holding a stale variable
      // sends back a model that did not answer. Nothing about this is malicious,
      // and without the MAC nothing would notice.
      const tampered = { ...resolution, ...move.change }
      assert.isNull(verify(tampered))
    })
  }

  test('a handle minted for one tenant does not verify for another', ({ assert }) => {
    const resolution = mint()
    assert.isNull(verify(resolution, '00000000-0000-4000-8000-000000000000'))
  })

  test('a handle minted under one schema does not verify under another', ({ assert }) => {
    // `total` under `invoice` and `total` under `delivery_note` are different
    // fields with the same name, and conflating them would blame one schema's
    // model for the other's misses.
    const resolution = mint()
    assert.isNull(verify(resolution, TENANT, 'delivery_note'))
  })

  test('a handle from another deployment does not verify here', ({ assert }) => {
    const foreign = mintExtractionHandle(OTHER_KEY, IDENTITY)
    assert.isNull(verify(foreign))
  })
})

test.group('extraction handle: the canonical string is unambiguous', () => {
  /**
   * Pairs of (provider, model) that a NAIVE encoding would MAC identically. Each
   * row collides under one plausible shortcut: concatenation with no separator at
   * all, or a join on whichever character somebody picked as a delimiter.
   *
   * The first version of this test used only the `.` pair, which meant a mutant
   * that joined on `|` still passed it: the two fields did not collide under that
   * separator, so the assertion proved nothing about the encoding it was written
   * to defend. The property is "no two distinct tuples share a tag", so the test
   * has to cover the encodings, not one of them.
   */
  const AMBIGUOUS: Array<[string, string]> = [
    ['ab', 'c'],
    ['a', 'bc'],
    ['x|y', 'z'],
    ['x', 'y|z'],
    ['x:y', 'z'],
    ['x', 'y:z'],
    ['x.y', 'z'],
    ['x', 'y.z'],
    ['x\ny', 'z'],
    ['x', 'y\nz'],
  ]

  test('no two distinct field tuples can share a tag, under any naive encoding', ({ assert }) => {
    // A shared tag is a correction that can be moved between two different answers
    // without touching a byte of the handle. The length prefixes are what make the
    // canonical string injective; without them one of these pairs collides.
    const tags = AMBIGUOUS.map(([provider, model]) => {
      const resolution = mintExtractionHandle(KEY, { ...IDENTITY, provider, model })
      return resolution.handle.slice(resolution.handle.indexOf('.') + 1)
    })
    assert.equal(new Set(tags).size, AMBIGUOUS.length)
  })

  test('a tag lifted onto a neighbouring tuple does not verify', ({ assert }) => {
    // The same property from the attacker's side rather than the counter's.
    for (let i = 0; i < AMBIGUOUS.length; i += 2) {
      const [pa, ma] = AMBIGUOUS[i]!
      const [pb, mb] = AMBIGUOUS[i + 1]!
      const left = mintExtractionHandle(KEY, { ...IDENTITY, provider: pa, model: ma })
      const lifted = { ...left, provider: pb, model: mb }
      assert.isNull(
        verifyExtractionHandle(KEY, TENANT, 'invoice', lifted),
        `tag from (${pa}, ${ma}) verified for (${pb}, ${mb})`
      )
    }
  })

  test('an empty model and an absent one are the same thing, and stay bound', ({ assert }) => {
    const resolution = mintExtractionHandle(KEY, { ...IDENTITY, model: null })
    assert.isNotNull(verifyExtractionHandle(KEY, TENANT, 'invoice', resolution))
    assert.isNull(
      verifyExtractionHandle(KEY, TENANT, 'invoice', { ...resolution, model: 'something' })
    )
  })
})

test.group('extraction handle: malformed input is refused, never thrown on', () => {
  const MALFORMED = [
    '',
    '.',
    'nonce.',
    '.tag',
    'no-separator-at-all',
    'nonce.tag.extra',
    'nonce.!!!not-base64url!!!',
  ]

  for (const handle of MALFORMED) {
    test(`refuses ${JSON.stringify(handle)} without throwing`, ({ assert }) => {
      // A verify that throws on a hostile string is a 500 on a public route, and
      // the shape of the string is exactly what a caller controls.
      const resolution = { ...mint(), handle }
      assert.doesNotThrow(() => verify(resolution))
      assert.isNull(verify(resolution))
    })
  }

  test('a field past its bound is refused rather than MACed', ({ assert }) => {
    // The canonical string is built from client-supplied values on this path, so
    // without a bound a hostile body decides how much hashing the server does.
    const resolution = { ...mint(), model: 'm'.repeat(MAX_AI_EXTRACTION_HANDLE_FIELD_CHARS + 1) }
    assert.isNull(verify(resolution))
  })

  test('a tag of the wrong length is refused rather than compared', ({ assert }) => {
    // timingSafeEqual THROWS on a length mismatch, so a short tag would be a 500
    // rather than a refusal if the length were not checked first.
    const resolution = mint()
    const nonce = resolution.handle.split('.')[0]
    assert.doesNotThrow(() => verify({ ...resolution, handle: `${nonce}.AAAA` }))
    assert.isNull(verify({ ...resolution, handle: `${nonce}.AAAA` }))
  })
})
