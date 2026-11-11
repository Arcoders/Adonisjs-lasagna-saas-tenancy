import { test } from '@japa/runner'
import {
  cosineDistance,
  decodeQueryVector,
  encodeQueryVector,
  resolveSemanticIndexEntries,
} from '../../../../src/gateway/semantic_cache.js'
import { DEFAULT_AI_SEMANTIC_INDEX_ENTRIES } from '../../../../src/config/constants.js'

/**
 * The arithmetic the similarity tier decides on, pinned at the values a host calibrates
 * against.
 *
 * This matters more than a numeric helper usually would, because the number this
 * produces is the number an operator reads out of `/ai/retrieve` when choosing their
 * ceiling. If the two ever stopped being the same quantity, every ceiling in every
 * deployment would silently start meaning something else, with no error anywhere and
 * only a hit rate to notice it by.
 */

test.group('behavior | cosine distance is the quantity retrieval reports', () => {
  test('the three reference angles are 0, 1 and 2', ({ assert }) => {
    const east = new Float32Array([1, 0])
    assert.equal(cosineDistance(east, new Float32Array([1, 0])), 0, 'same direction')
    assert.equal(cosineDistance(east, new Float32Array([0, 1])), 1, 'orthogonal')
    assert.equal(cosineDistance(east, new Float32Array([-1, 0])), 2, 'opposite')
  })

  test('magnitude is irrelevant, direction is everything', ({ assert }) => {
    // Cosine, not euclidean: a longer version of the same vector is the same question.
    // An embedding backend that stopped normalising would otherwise move every distance
    // at once.
    // `closeTo`, not `equal`: the two magnitudes divide out to 1 in exact arithmetic and
    // to 1 plus a rounding error in float32, so demanding a literal zero here would be
    // asserting something about the FPU rather than about the geometry.
    assert.closeTo(
      cosineDistance(new Float32Array([1, 1]), new Float32Array([50, 50]))!,
      0,
      1e-6,
      'a scaled copy is the same direction'
    )
  })

  test('a comparison that would not mean anything returns null, never a distance', ({ assert }) => {
    // Null is "do not compare these", and the caller treats it as an entry that is not
    // there. Returning 2 instead would read as "very far", which is a claim about two
    // things that were never comparable.
    assert.isNull(
      cosineDistance(new Float32Array([1, 0]), new Float32Array([1, 0, 0])),
      'different dimensions'
    )
    assert.isNull(cosineDistance(new Float32Array([]), new Float32Array([])), 'no coordinates')
    assert.isNull(
      cosineDistance(new Float32Array([0, 0]), new Float32Array([1, 0])),
      'a zero vector has no angle to measure'
    )
  })

  test('the interval is closed even when floating point disagrees', ({ assert }) => {
    // Identical vectors land a hair either side of zero in float arithmetic, and a
    // negative distance would compare as "closer than identical" against any ceiling.
    const noisy = new Float32Array([0.1, 0.2, 0.3, 0.4])
    const distance = cosineDistance(noisy, noisy)
    assert.isNotNull(distance)
    assert.isAtLeast(distance!, 0)
    assert.isAtMost(distance!, 2)
  })
})

test.group('behavior | the stored vector survives the round trip', () => {
  test('what goes in comes back, at float32 precision', ({ assert }) => {
    const original = [0.5, -0.25, 0.125, 0]
    const decoded = decodeQueryVector(encodeQueryVector(original))
    assert.isNotNull(decoded)
    assert.deepEqual([...decoded!], original, 'these values are exact in binary')
  })

  test('the encoding is little-endian, not the platform order', ({ assert }) => {
    // Pinned as BYTES rather than as a round trip. A round trip passes on any consistent
    // ordering, including one that changes with the host, and these bytes are written by
    // one process and read by another. `1` as float32 LE is 00 00 80 3F.
    assert.equal(Buffer.from(encodeQueryVector([1]), 'base64').toString('hex'), '0000803f')
  })

  test('a payload that is not a whole number of floats is refused', ({ assert }) => {
    // The shape of a truncated write. Half a vector has a perfectly computable distance
    // to anything, which is exactly why decoding one must not be possible.
    assert.isNull(decodeQueryVector(Buffer.from([1, 2, 3]).toString('base64')))
    assert.isNull(decodeQueryVector(''), 'and an empty payload is not a zero-dimension vector')
  })

  test('a long vector keeps its length and its coordinates', ({ assert }) => {
    const original = Array.from({ length: 1536 }, (_, i) => (i % 7) / 8)
    const decoded = decodeQueryVector(encodeQueryVector(original))
    assert.lengthOf(decoded!, 1536)
    assert.deepEqual([...decoded!], original)
  })
})

test.group('behavior | the ring size is the host figure or the documented default', () => {
  test('absent config falls through to the default', ({ assert }) => {
    assert.equal(resolveSemanticIndexEntries(undefined), DEFAULT_AI_SEMANTIC_INDEX_ENTRIES)
    assert.equal(resolveSemanticIndexEntries({ enabled: true }), DEFAULT_AI_SEMANTIC_INDEX_ENTRIES)
    assert.equal(resolveSemanticIndexEntries({ enabled: true, maxIndexEntries: 4 }), 4)
  })

  test('the default is the number the guide publishes', ({ assert }) => {
    // The page tells a host the ring holds 24 recent questions, and the boot arithmetic
    // in validate_config is written against that number fitting at dimension 1536.
    assert.equal(DEFAULT_AI_SEMANTIC_INDEX_ENTRIES, 24)
  })
})
