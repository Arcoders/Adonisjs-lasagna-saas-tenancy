import {
  admitPreparedPart,
  resolveVisionSettings,
  type AdmittedImageGeometry,
  type AdmittedImagePart,
  type VisionSettings,
} from '../../src/images/image_gate.js'
import type { AIImagePart } from '../../src/config/ai_provider_contract.js'

/**
 * Minting an {@link AdmittedImagePart} in a spec, two ways, and the difference matters.
 *
 * M1 of `16-images.md` makes `admitPreparedPart` the SOLE minter: the brand's key is a
 * module-private `unique symbol`, so the only route to a value of that type outside
 * `image_gate.ts` is an `as` cast, and `check-ai-image-single-admission.mjs` forbids one anywhere
 * under `packages/ai/src`. Its subject is deliberately the source tree and not this one, which is
 * the same scoping `check-ai-answer-minted.mjs` takes and for the same reason: a spec has to be
 * able to hand the estimator a geometry without standing up a preparer, and some of them have to
 * hand it a geometry the admission would REFUSE.
 *
 * SO THE CAST LIVES HERE, ONCE, AND IT IS NAMED FOR WHAT IT IS. {@link admittedGeometryForTests}
 * is a stand-in: it asserts the brand onto two numbers that passed no bound, which is exactly the
 * lie the brand exists to prevent, and it is safe only where the subject is the pricing arithmetic
 * rather than the geometry's provenance. The cost specs are that case by construction, because
 * `estimateImageTokens`'s own docblock calls its zero-dimension arm "the backstop for a caller that
 * reaches the arithmetic without passing" the admission, and a spec for a backstop cannot go
 * through the thing it backs up.
 *
 * {@link admitImageThrough} is the other one, and it is the one that proves anything about
 * provenance: it runs a real part through the real admission and hands back what the admission
 * minted. Any spec whose subject IS the minting uses that.
 */

/** The resolved defaults, so a caller that does not care about bounds does not have to say so. */
export const testVisionSettings: VisionSettings = resolveVisionSettings({})

/**
 * A geometry that passed nothing, for a spec whose subject is downstream of the mint.
 *
 * The only `as AdmittedImageGeometry` in this package. If a second one appears, the thing to ask is
 * whether that spec is about the arithmetic or about the admission, because the second kind wants
 * {@link admitImageThrough}.
 */
export function admittedGeometryForTests(width: number, height: number): AdmittedImageGeometry {
  return { width, height } as AdmittedImageGeometry
}

/** A whole part that passed nothing, for the same reason and with the same warning. */
export function admittedPartForTests(part: AIImagePart): AdmittedImagePart {
  return part as AdmittedImagePart
}

/**
 * A part minted the real way: through `admitPreparedPart`, which is what production calls.
 *
 * Throws on a refusal rather than returning a union, because a spec that wanted the refusal should
 * be calling the admission itself and asserting it. `sofar` defaults to empty, so the simple case
 * is the first image of a request.
 */
export function admitImageThrough(
  image: AIImagePart,
  options: { settings?: VisionSettings; sofar?: readonly AdmittedImagePart[] } = {}
): AdmittedImagePart {
  const verdict = admitPreparedPart({
    image,
    settings: options.settings ?? testVisionSettings,
    sofar: options.sofar ?? [],
  })
  if (!verdict.ok) {
    throw new Error(
      `admitImageThrough: the admission refused with ${verdict.reason} (${verdict.detail}). ` +
        'A spec that wants a refusal should call admitPreparedPart and assert it.'
    )
  }
  return verdict.part
}

/**
 * A part with the geometry and byte length a case wants.
 *
 * The admission reads `width` and `height` off the PART and never the header, so the bytes' content
 * is irrelevant to it; the header is written anyway so a case can hand the same value to something
 * that does read one. IT IS WRITTEN ONLY WHEN IT FITS, which the first run earned: a case wanting a
 * one-byte image got `RangeError` from `set` writing eight bytes at offset 0, and five cases failed
 * for a reason that had nothing to do with their subject.
 */
export function pngPart(width: number, height: number, bytes?: Uint8Array): AIImagePart {
  const header = bytes ?? new Uint8Array(64)
  if (header.length >= 16) {
    header.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
    header.set([0x49, 0x48, 0x44, 0x52], 12)
  }
  return {
    kind: 'image',
    mediaType: 'image/png',
    bytes: header,
    width,
    height,
    digest: `sha256:${'0'.repeat(64)}`,
  }
}
