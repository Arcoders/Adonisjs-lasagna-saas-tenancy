import { test } from '@japa/runner'
import {
  admitPreparedPart,
  resolveVisionSettings,
  type AdmittedImagePart,
} from '../../../../src/images/image_gate.js'
import {
  DEFAULT_AI_MAX_IMAGE_BYTES,
  DEFAULT_AI_MAX_IMAGE_PIXELS,
} from '../../../../src/config/constants.js'
import { admitImageThrough, pngPart } from '../../../helpers/admitted_image.js'

/**
 * M1 of `16-images.md`: the request totals are RUNNING, and the POSITION of the refusal is the
 * assertion.
 *
 * ## WHY A SEPARATE FILE AND WHY THE POSITION
 *
 * `security_image_admission.spec.ts` pins both request bounds, and it would stay green with the
 * running half removed: it can only observe THAT a set over budget is refused, which an
 * end-of-loop total answers identically. What distinguishes a running total from one taken after
 * the loop is WHEN: four images of `maxImageBytes` each against a budget of two must be refused at
 * the THIRD, because by the fourth every buffer is already resident and the bound is standing
 * downstream of the accumulation it exists to prevent.
 *
 * That was the shipped defect and it was not a subtle one. `admitImageSet` took a list of byte
 * LENGTHS, so it could only be called once `#prepareImages` had awaited every `prepareImage` and
 * held every returned buffer: peak memory was `maxImagesPerRequest x maxImageBytes`, 16 MiB on
 * defaults and 320 MiB at the ceilings, whatever `maxImageBytesPerRequest` said.
 *
 * ## THE HONEST BOUND, in the invariant's own words
 *
 * A running total does not restore the configured budget either. The crossing image is fully
 * resident when it is measured, so peak becomes `maxImageBytesPerRequest + maxImageBytes`, 12 MiB
 * on defaults. That is a large improvement and it is not the operator's number, and the last case
 * here asserts the arithmetic of that sentence rather than leaving it in prose.
 */

const settings = resolveVisionSettings({})

/** A part of exactly `bytes` bytes, inside every other bound, admitted the real way. */
function sized(bytes: number): AdmittedImagePart {
  return admitImageThrough(pngPart(1_024, 768, new Uint8Array(bytes)))
}

/**
 * Feed `images` through the admission one at a time with the accumulator, exactly as
 * `#prepareImages` does, and report the 1-based position of the first refusal.
 */
function firstRefusalAt(images: readonly { bytes: number; width: number; height: number }[]): {
  at: number
  reason: string
} {
  const sofar: AdmittedImagePart[] = []
  let at = 0
  for (const spec of images) {
    at += 1
    const verdict = admitPreparedPart({
      image: pngPart(spec.width, spec.height, new Uint8Array(spec.bytes)),
      settings,
      sofar,
    })
    if (!verdict.ok) return { at, reason: verdict.reason }
    sofar.push(verdict.part)
  }
  return { at: 0, reason: '' }
}

test.group('security: the prepared set is re-bounded on both dimensions, as it arrives', () => {
  test('four images at the per-image BYTE cap refuse at the THIRD, not after the fourth', ({
    assert,
  }) => {
    // THE POSITION IS THE ASSERTION. The default request budget is two images' worth, so the
    // third is the first one that cannot fit. An end-of-loop total refuses the same REQUEST and
    // would hold four buffers to do it.
    const four = Array.from({ length: 4 }, () => ({
      bytes: DEFAULT_AI_MAX_IMAGE_BYTES,
      width: 1_024,
      height: 768,
    }))
    assert.deepEqual(firstRefusalAt(four), { at: 3, reason: 'request_bytes_exceeded' })
  })

  test('four images at the per-image PIXEL cap refuse at the third too', ({ assert }) => {
    // The same arithmetic on the dimension nobody had bounded at all, and the ratio is the bytes'
    // ratio on purpose: a per-request ceiling of twice the per-image one makes the two bounds
    // behave identically, so an operator reasons about one shape rather than two.
    const edge = 65_536
    assert.equal(edge * edge, DEFAULT_AI_MAX_IMAGE_PIXELS)
    const four = Array.from({ length: 4 }, () => ({ bytes: 64, width: edge, height: edge }))
    assert.deepEqual(firstRefusalAt(four), { at: 3, reason: 'request_pixels_exceeded' })
  })

  test('two images at either cap are admitted, so the refusal is a bound and not a count', ({
    assert,
  }) => {
    // The other direction, so neither case above can be satisfied by refusing the third image of
    // any request.
    const edge = 65_536
    assert.deepEqual(
      firstRefusalAt([
        { bytes: DEFAULT_AI_MAX_IMAGE_BYTES, width: 1_024, height: 768 },
        { bytes: DEFAULT_AI_MAX_IMAGE_BYTES, width: 1_024, height: 768 },
      ]),
      { at: 0, reason: '' }
    )
    assert.deepEqual(
      firstRefusalAt([
        { bytes: 64, width: edge, height: edge },
        { bytes: 64, width: edge, height: edge },
      ]),
      { at: 0, reason: '' }
    )
  })

  test('the total is over what is ADMITTED, so a refused image leaves nothing behind', ({
    assert,
  }) => {
    // `sofar` is the accumulator and a refusal never joins it, which is what makes the bound a
    // statement about the request rather than about the attempts. One oversized image refused, then
    // two legal ones that fit the whole budget between them.
    const sofar: AdmittedImagePart[] = []
    const refused = admitPreparedPart({
      image: pngPart(1_024, 768, new Uint8Array(DEFAULT_AI_MAX_IMAGE_BYTES + 1)),
      settings,
      sofar,
    })
    assert.isFalse(refused.ok)
    assert.lengthOf(sofar, 0)
    sofar.push(sized(DEFAULT_AI_MAX_IMAGE_BYTES))
    assert.isTrue(
      admitPreparedPart({
        image: pngPart(1_024, 768, new Uint8Array(DEFAULT_AI_MAX_IMAGE_BYTES)),
        settings,
        sofar,
      }).ok
    )
  })

  test('THE HONEST BOUND: peak resident bytes are the budget plus one image, not the budget', ({
    assert,
  }) => {
    // The invariant says this in words and this is the arithmetic. The crossing image is resident
    // when it is measured, so the worst case is every admitted byte plus the one being judged.
    const sofar = [sized(DEFAULT_AI_MAX_IMAGE_BYTES), sized(DEFAULT_AI_MAX_IMAGE_BYTES)]
    const admittedBytes = sofar.reduce((sum, part) => sum + part.bytes.length, 0)
    assert.equal(admittedBytes, settings.maxImageBytesPerRequest)

    const crossing = new Uint8Array(DEFAULT_AI_MAX_IMAGE_BYTES)
    const verdict = admitPreparedPart({
      image: pngPart(1_024, 768, crossing),
      settings,
      sofar,
    })
    assert.isFalse(verdict.ok)
    assert.equal(
      admittedBytes + crossing.length,
      settings.maxImageBytesPerRequest + settings.maxImageBytes,
      'peak resident is the budget plus one image, which is the number this invariant states ' +
        'rather than the operator budget it does not reach'
    )
  })
})
