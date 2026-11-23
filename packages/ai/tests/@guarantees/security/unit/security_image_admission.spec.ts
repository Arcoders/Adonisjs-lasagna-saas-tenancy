import { test } from '@japa/runner'
import {
  admitImageBytes,
  admitPreparedPart,
  imageDigest,
  matchImageSignature,
  resolveVisionSettings,
  BUILTIN_AI_IMAGE_SIGNATURES,
  type AdmittedImagePart,
} from '../../../../src/images/image_gate.js'
import {
  DEFAULT_AI_MAX_IMAGE_BYTES,
  DEFAULT_AI_MAX_IMAGE_PIXELS,
  DEFAULT_AI_MIN_IMAGE_LONG_EDGE_PX,
  MAX_AI_MAX_IMAGE_BYTES,
} from '../../../../src/config/constants.js'
import { admitImageThrough, pngPart } from '../../../helpers/admitted_image.js'

/**
 * A picture is admitted on its BYTES, never on its name.
 *
 * `request.file({ extnames })` inspects the file name, and a file name is
 * whatever the client typed. Every check here exists because the cheap version of
 * it can be defeated in a second: a zip renamed to .png, a twenty-megabyte
 * upload, twenty uploads just under the single-image bound, a thumbnail sent to a
 * model that will confidently read text off nothing.
 */

/** Real leading bytes, then filler. The filler is never inspected. */
function fileOf(hexPrefix: string, totalBytes = 64): Uint8Array {
  const prefix = Uint8Array.from(Buffer.from(hexPrefix, 'hex'))
  const bytes = new Uint8Array(Math.max(totalBytes, prefix.length))
  bytes.set(prefix, 0)
  return bytes
}

const PNG = fileOf('89504e470d0a1a0a')
const JPEG = fileOf('ffd8ffe0')
const GIF = fileOf('474946383961')
const settings = resolveVisionSettings({})

test.group('security: an image is identified by its bytes', () => {
  test('the built-in table recognises the formats every vision model reads', ({ assert }) => {
    assert.equal(matchImageSignature(PNG, BUILTIN_AI_IMAGE_SIGNATURES), 'image/png')
    assert.equal(matchImageSignature(JPEG, BUILTIN_AI_IMAGE_SIGNATURES), 'image/jpeg')
    assert.equal(matchImageSignature(GIF, BUILTIN_AI_IMAGE_SIGNATURES), 'image/gif')
  })

  test('WEBP needs BOTH clauses, so a RIFF audio file is not an image', ({ assert }) => {
    // 'RIFF' + 4 size bytes + 'WEBP'
    const webp = fileOf('52494646000000005745425000')
    assert.equal(matchImageSignature(webp, BUILTIN_AI_IMAGE_SIGNATURES), 'image/webp')
    // 'RIFF' + 4 size bytes + 'WAVE': the first clause matches and the second does not.
    const wave = fileOf('52494646000000005741564500')
    assert.isNull(matchImageSignature(wave, BUILTIN_AI_IMAGE_SIGNATURES))
  })

  test('a file too short to hold the signature does not match by accident', ({ assert }) => {
    assert.isNull(matchImageSignature(Uint8Array.from([0x89, 0x50]), BUILTIN_AI_IMAGE_SIGNATURES))
    assert.isNull(matchImageSignature(new Uint8Array(0), BUILTIN_AI_IMAGE_SIGNATURES))
  })

  test('a zip renamed to .png is refused: the name is never consulted', ({ assert }) => {
    const zip = fileOf('504b0304')
    const verdict = admitImageBytes({ bytes: zip, declaredMediaType: 'image/png', settings })
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok === false && verdict.reason, 'unknown_format')
  })

  test('a real image whose DECLARED type is wrong is refused, not silently corrected', ({
    assert,
  }) => {
    // Rewriting the label would leave a client whose PNG became a GIF with a bug
    // it can never see; trusting it would let a client hand the provider
    // something other than it said.
    const verdict = admitImageBytes({ bytes: PNG, declaredMediaType: 'image/gif', settings })
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok === false && verdict.reason, 'declared_mismatch')
  })

  test('a matching declaration is admitted, case-insensitively', ({ assert }) => {
    const verdict = admitImageBytes({ bytes: PNG, declaredMediaType: 'IMAGE/PNG', settings })
    assert.isTrue(verdict.ok)
    assert.equal(verdict.ok === true && verdict.mediaType, 'image/png')
  })

  test('no declaration at all is admitted on the bytes alone', ({ assert }) => {
    const verdict = admitImageBytes({ bytes: PNG, declaredMediaType: '', settings })
    assert.isTrue(verdict.ok)
  })

  test('a host signature can add a format the built-in table never heard of', ({ assert }) => {
    // The point of the table being config: a format that arrives on the market's
    // schedule must not need a release of this library.
    const custom = resolveVisionSettings({
      signatures: [{ mediaType: 'image/avif', match: [{ offset: 4, hex: '6674797061766966' }] }],
    })
    const avif = fileOf('000000206674797061766966')
    const verdict = admitImageBytes({
      bytes: avif,
      declaredMediaType: 'image/avif',
      settings: custom,
    })
    assert.isTrue(verdict.ok)
    // And it is still refused by a host that did not declare it.
    assert.isFalse(admitImageBytes({ bytes: avif, declaredMediaType: '', settings }).ok)
  })
})

test.group('security: the size bounds are checked before anything expensive', () => {
  test('an image over the per-image bound is refused', ({ assert }) => {
    const huge = new Uint8Array(DEFAULT_AI_MAX_IMAGE_BYTES + 1)
    huge.set(Uint8Array.from(Buffer.from('89504e470d0a1a0a', 'hex')), 0)
    const verdict = admitImageBytes({ bytes: huge, declaredMediaType: 'image/png', settings })
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok === false && verdict.reason, 'image_too_large')
  })

  test('the size check runs BEFORE the signature check', ({ assert }) => {
    // A twenty-megabyte file that is not an image at all should be refused for
    // being twenty megabytes, because that is the check that costs nothing.
    const huge = new Uint8Array(DEFAULT_AI_MAX_IMAGE_BYTES + 1)
    const verdict = admitImageBytes({ bytes: huge, declaredMediaType: '', settings })
    assert.equal(verdict.ok === false && verdict.reason, 'image_too_large')
  })

  // M1. `admitImageSet` IS GONE and these four cases go through `admitPreparedPart`, which is
  // the whole repair rather than a mechanical re-point. The old function took a list of byte
  // LENGTHS, which it could only be handed after every buffer was resident, so the bound it
  // enforced sat downstream of the accumulation it existed to prevent. One admission per image,
  // with the accumulator, means the crossing image is refused as it arrives.
  //
  // `sizedPart` builds a part whose byte length is what a case wants and whose geometry is inside
  // every other bound, so each case below moves exactly one number.
  const sizedPart = (bytes: number, width = 1_024, height = 768): AdmittedImagePart =>
    admitImageThrough(pngPart(width, height, new Uint8Array(bytes)))

  test('too many images is refused even when each one is small', ({ assert }) => {
    const sofar = [sizedPart(1), sizedPart(1), sizedPart(1), sizedPart(1)]
    const verdict = admitPreparedPart({ image: pngPart(1_024, 768), settings, sofar })
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok === false && verdict.reason, 'too_many_images')
  })

  test('a legal count of legal images can still blow the request budget', ({ assert }) => {
    // Neither bound alone catches this: three images each at the per-image cap are inside the
    // count limit and half again over the request budget.
    const sofar = [sizedPart(DEFAULT_AI_MAX_IMAGE_BYTES), sizedPart(DEFAULT_AI_MAX_IMAGE_BYTES)]
    const verdict = admitPreparedPart({
      image: pngPart(1_024, 768, new Uint8Array(DEFAULT_AI_MAX_IMAGE_BYTES)),
      settings,
      sofar,
    })
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok === false && verdict.reason, 'request_bytes_exceeded')
  })

  test('a total exactly AT the request budget is admitted, not refused', ({ assert }) => {
    // Off-by-one on a bound only ever surfaces as a support ticket, so the boundary is pinned
    // rather than assumed. Two images at the per-image cap is exactly the default request budget.
    const verdict = admitPreparedPart({
      image: pngPart(1_024, 768, new Uint8Array(DEFAULT_AI_MAX_IMAGE_BYTES)),
      settings,
      sofar: [sizedPart(DEFAULT_AI_MAX_IMAGE_BYTES)],
    })
    assert.isTrue(verdict.ok)
  })

  test('a request inside both bounds is admitted', ({ assert }) => {
    assert.isTrue(
      admitPreparedPart({ image: pngPart(1_024, 768), settings, sofar: [sizedPart(1_000)] }).ok
    )
    assert.isTrue(admitPreparedPart({ image: pngPart(1_024, 768), settings, sofar: [] }).ok)
  })
})

test.group('security: geometry is checked before a call is spent', () => {
  const geometry = (width: number, height: number) =>
    admitPreparedPart({ image: pngPart(width, height), settings, sofar: [] })

  test('a thumbnail is refused rather than sent', ({ assert }) => {
    const verdict = geometry(200, 150)
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok === false && verdict.reason, 'below_min_resolution')
  })

  test('the LONG edge decides, so a tall narrow scan passes', ({ assert }) => {
    assert.isTrue(geometry(100, DEFAULT_AI_MIN_IMAGE_LONG_EDGE_PX).ok)
  })

  test('a prepared image with no usable dimensions is refused, never priced as zero', ({
    assert,
  }) => {
    for (const dims of [
      { width: 0, height: 1_000 },
      { width: 1_000, height: Number.NaN },
      { width: -5, height: 1_000 },
      { width: 1.5, height: 1_000 },
    ]) {
      const verdict = geometry(dims.width, dims.height)
      assert.equal(verdict.ok === false && verdict.reason, 'dimensions_missing')
    }
  })

  test('AN IMAGE TOO BIG IS REFUSED, which nothing in this package used to ask', ({ assert }) => {
    // M1's red-first case, and the one the document opens its acceptance with. Before this, a
    // header declaring 182,000 by 182,000 returned `ok` and nothing objected: there was a floor
    // and no ceiling, and the price is summed over exactly the dimension that was free. 3.3e10
    // pixels against a per-image ceiling of 2^32.
    const verdict = geometry(182_000, 182_000)
    assert.isFalse(verdict.ok)
    assert.equal(verdict.ok === false && verdict.reason, 'above_max_resolution')
  })

  test('the per-image pixel boundary is pinned on both sides', ({ assert }) => {
    // Off-by-one on a bound only ever surfaces as a support ticket. A square at exactly the
    // ceiling is admitted; one pixel of width past it is not. 65_536 squared is 2^32 exactly.
    const edge = 65_536
    assert.equal(edge * edge, DEFAULT_AI_MAX_IMAGE_PIXELS)
    assert.isTrue(geometry(edge, edge).ok)
    const over = geometry(edge + 1, edge)
    assert.equal(over.ok === false && over.reason, 'above_max_resolution')
  })

  test('the pixel ceiling is read from the SETTINGS and not from the constant', ({ assert }) => {
    // The clamp lets a host tighten, which is the only direction that needs no release, and this
    // is what says the clause reads the resolved value rather than the default it came from.
    const tight = resolveVisionSettings({ maxImagePixels: 1_000_000 })
    const verdict = admitPreparedPart({ image: pngPart(2_000, 2_000), settings: tight, sofar: [] })
    assert.equal(verdict.ok === false && verdict.reason, 'above_max_resolution')
    assert.isTrue(
      admitPreparedPart({ image: pngPart(1_000, 1_000), settings: tight, sofar: [] }).ok
    )
  })
})

test.group('behavior: the resolved vision bounds', () => {
  test('absent config means the whole rail is off', ({ assert }) => {
    assert.isFalse(resolveVisionSettings(undefined).enabled)
    assert.isTrue(resolveVisionSettings({}).enabled)
  })

  test('a host bound above the ceiling is clamped down', ({ assert }) => {
    const resolved = resolveVisionSettings({ maxImageBytes: MAX_AI_MAX_IMAGE_BYTES * 10 })
    assert.equal(resolved.maxImageBytes, MAX_AI_MAX_IMAGE_BYTES)
  })

  test('a nonsense bound falls back to the default rather than to zero', ({ assert }) => {
    // Zero would refuse every image, which is a different decision from the one
    // a malformed number expresses, and boot validation has already refused it.
    const resolved = resolveVisionSettings({ maxImageBytes: -1, minImageLongEdgePx: 0 })
    assert.equal(resolved.maxImageBytes, DEFAULT_AI_MAX_IMAGE_BYTES)
    assert.equal(resolved.minImageLongEdgePx, DEFAULT_AI_MIN_IMAGE_LONG_EDGE_PX)
  })

  test('host signatures are consulted before the built-in table', ({ assert }) => {
    const resolved = resolveVisionSettings({
      signatures: [{ mediaType: 'image/x-host', match: [{ offset: 0, hex: '89504e470d0a1a0a' }] }],
    })
    assert.equal(matchImageSignature(PNG, resolved.signatures), 'image/x-host')
  })
})

test.group('behavior: the image digest', () => {
  test('is stable, prefixed, and depends on every byte', ({ assert }) => {
    assert.match(imageDigest(PNG), /^sha256:[0-9a-f]{64}$/)
    assert.equal(imageDigest(PNG), imageDigest(fileOf('89504e470d0a1a0a')))
    assert.notEqual(imageDigest(PNG), imageDigest(JPEG))
  })
})
