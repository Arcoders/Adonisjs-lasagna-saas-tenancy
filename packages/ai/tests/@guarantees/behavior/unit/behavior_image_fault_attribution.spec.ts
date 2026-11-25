import { test } from '@japa/runner'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  AI_IMAGE_REJECT_CODES,
  IMAGE_FAULT,
  admitImageBytes,
  admitPreparedPart,
  resolveVisionSettings,
  type AIImageRejectCode,
  type ImageFault,
} from '../../../../src/images/image_gate.js'
import { prepareImage } from '../../../../src/images/image_prepare.js'
import { throwImageRefusal } from '../../../../src/extraction/image_refusal.js'
import type { ImagePreparer } from '../../../../src/config/image_preparer.js'
import { admitImageThrough, pngPart } from '../../../helpers/admitted_image.js'

/**
 * M3 of `16-images.md`: whose mistake an image refusal is, and what a client is told about it.
 *
 * `behavior_image_prepare.spec.ts` already asserts the REASON every path answers with, which is
 * what a host switches on. It never asserted the CLASSIFICATION, and the classification is where
 * the defect was: `behavior_image_prepare.spec.ts`'s preparer-without-dimensions case pins the
 * reason and says nothing about the 400 a client got for a picture it sent correctly.
 *
 * ## WHY THE TABLE IS KEYED ON THE CLOSED ARRAY
 *
 * {@link CASES} is a `Record<AIImageRejectCode, Case>`, so a code added to `AI_IMAGE_REJECT_CODES`
 * with no case here does not compile. That is the same mechanism the vocabulary's own fault map
 * uses one layer down, applied to the witness: without it, the next code lands with a fault nobody
 * drove and this file reports success over a vocabulary it has stopped covering.
 *
 * ## WHAT IT DRIVES, AND THE ONE THING IT DOES NOT
 *
 * Each case PRODUCES its refusal from the real minter, `admitImageBytes`,
 * `admitPreparedPart` or `prepareImage`, and hands it to the production converter. So the chain
 * under test is minter to `IMAGE_FAULT` to `CODE_BY_IMAGE_FAULT` to `AIException`, with nothing
 * restated: changing any link reddens this file.
 *
 * What it is NOT is a test of the HTTP response. `16-images.md` section 7 leaves that open as a
 * known-uncaught row, an e2e case posting an oversized-geometry image and a mis-declaring preparer
 * and asserting 400 and 503, and the honest reading of this spec is the one that row gives: it
 * tests the mapping rather than the response.
 *
 * ## THREE CODES HAVE NO PRODUCER YET AND SAY SO
 *
 * `preparer_geometry_mismatch` is in the vocabulary because this rail's fix order puts M3 before
 * M2: born onto the open union with its fault still decided per throw site, it would be billed to
 * the caller by the omission M3 deletes. Its case carries `produce: null` with the reason, and M2
 * fills it in. An unproduced code is still driven through the converter from a refusal minted by
 * `IMAGE_FAULT`, so the fault-to-status half is covered for all seventeen.
 *
 * `above_max_resolution` and `request_pixels_exceeded` WERE in that position and M1 gave them
 * producers, which is the fix order working: the vocabulary decided their fault before either
 * clause existed, and the clauses arrived two commits later into a table that was already total
 * over them.
 */

/** A PNG header, which is all the geometry reader ever looks at. Mirrors the sibling spec's. */
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(64)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  bytes.set([0, 0, 0, 13], 8)
  bytes.set([0x49, 0x48, 0x44, 0x52], 12)
  bytes.set([width >>> 24, (width >>> 16) & 0xff, (width >>> 8) & 0xff, width & 0xff], 16)
  bytes.set([height >>> 24, (height >>> 16) & 0xff, (height >>> 8) & 0xff, height & 0xff], 20)
  return bytes
}

/**
 * The same PNG with an `eXIf` chunk between IHDR and IEND, which is where a camera writes one.
 *
 * Hand-built rather than fixtured, because the only thing the reader looks at is the chunk TYPE:
 * four ASCII bytes behind a big-endian length, which is what makes a chunk walk cheap enough to run
 * on the request path at all.
 */
function pngWithExif(width: number, height: number): Uint8Array {
  const head = png(width, height).slice(0, 33)
  const exif = [0, 0, 0, 2, 0x65, 0x58, 0x49, 0x66, 0x4d, 0x4d, 0, 0, 0, 0]
  const iend = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]
  return Uint8Array.from([...head, ...exif, ...iend])
}

const settings = resolveVisionSettings({})
const fast = resolveVisionSettings({ prepareTimeoutMs: 25 })

function preparerOf(handler: ImagePreparer['prepare']): ImagePreparer {
  return { contractVersion: 1, prepare: handler }
}

/** A refusal, minted by production code, or `null` for a code whose producer a later rail lands. */
type Produce = (() => Promise<{ reason: string }> | { reason: string }) | null

interface Case {
  readonly fault: ImageFault
  readonly status: number
  readonly retryable: boolean
  /** Why no producer, for the three codes M1 and M2 bring. Empty for the fourteen that have one. */
  readonly unproduced: string
  readonly produce: Produce
}

/** A refusal value, extracted from whichever verdict shape the minter returns. */
async function refusalOf(produce: Exclude<Produce, null>) {
  const verdict = await produce()
  return verdict as { reason: AIImageRejectCode; detail: string; fault: ImageFault }
}

const CASES: Record<AIImageRejectCode, Case> = {
  unknown_format: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: () =>
      admitImageBytes({
        bytes: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]),
        declaredMediaType: 'image/png',
        settings,
      }) as { reason: string },
  },
  declared_mismatch: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: () =>
      admitImageBytes({
        bytes: png(1024, 768),
        declaredMediaType: 'image/gif',
        settings,
      }) as { reason: string },
  },
  image_too_large: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: () =>
      admitImageBytes({
        bytes: new Uint8Array(settings.maxImageBytes + 1),
        declaredMediaType: 'image/png',
        settings,
      }) as { reason: string },
  },
  too_many_images: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: () =>
      admitPreparedPart({
        image: pngPart(1_024, 768),
        settings,
        sofar: Array.from({ length: settings.maxImagesPerRequest }, () =>
          admitImageThrough(pngPart(1_024, 768, new Uint8Array(16)))
        ),
      }) as { reason: string },
  },
  request_bytes_exceeded: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    // TWO parts at the per-image cap and not one at the request budget: the budget is two images'
    // worth, so a single part that size is refused by the PER-IMAGE bound first, and the
    // helper said so by name on the first run.
    produce: () =>
      admitPreparedPart({
        image: pngPart(1_024, 768, new Uint8Array(1_024)),
        settings,
        sofar: [
          admitImageThrough(pngPart(1_024, 768, new Uint8Array(settings.maxImageBytes))),
          admitImageThrough(pngPart(1_024, 768, new Uint8Array(settings.maxImageBytes))),
        ],
      }) as { reason: string },
  },
  request_pixels_exceeded: {
    fault: 'caller',
    status: 400,
    retryable: false,
    // The per-request pixel ceiling is twice the per-image one, so two images AT the per-image
    // ceiling fill it exactly and any third image crosses. 65_536 squared is 2^32, which
    // the sibling spec asserts rather than assumes. The first version used 60_000 and
    // 40_000 squared, which sums to 5.2e9 against a ceiling of 8.6e9 and was admitted.
    unproduced: '',
    produce: () =>
      admitPreparedPart({
        image: pngPart(1_024, 768),
        settings,
        sofar: [
          admitImageThrough(pngPart(65_536, 65_536)),
          admitImageThrough(pngPart(65_536, 65_536)),
        ],
      }) as { reason: string },
  },
  below_min_resolution: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: () =>
      admitPreparedPart({ image: pngPart(10, 10), settings, sofar: [] }) as { reason: string },
  },
  above_max_resolution: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: () =>
      admitPreparedPart({ image: pngPart(182_000, 182_000), settings, sofar: [] }) as {
        reason: string
      },
  },
  dimensions_missing: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: () =>
      admitPreparedPart({ image: pngPart(0, 768), settings, sofar: [] }) as { reason: string },
  },
  dimensions_unreadable: {
    fault: 'caller',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: async () =>
      (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/avif',
        settings,
        signal: new AbortController().signal,
      })) as { reason: string },
  },
  request_aborted: {
    // THE MEMBER THE DISJUNCTION HAD NO ROOM FOR. Not the caller's fault, because on the
    // extraction rail this signal is the tenant-liveness handle and fires on TenantSuspended and
    // TenantDeleted, and not the seam's, because the preparer was working fine.
    fault: 'indeterminate',
    status: 400,
    retryable: false,
    unproduced: '',
    produce: async () => {
      const controller = new AbortController()
      controller.abort()
      return (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        settings,
        preparer: preparerOf(async () => ({
          bytes: png(512, 384),
          mediaType: 'image/png',
          width: 512,
          height: 384,
        })),
        signal: controller.signal,
      })) as { reason: string }
    },
  },
  preparer_timeout: {
    fault: 'host_seam',
    status: 503,
    retryable: true,
    unproduced: '',
    produce: async () =>
      (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        settings: fast,
        preparer: preparerOf(() => new Promise(() => {})),
        signal: new AbortController().signal,
      })) as { reason: string },
  },
  preparer_failed: {
    fault: 'host_seam',
    status: 503,
    retryable: true,
    unproduced: '',
    produce: async () =>
      (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        settings,
        preparer: preparerOf(async () => {
          throw new Error('sharp: unsupported image format')
        }),
        signal: new AbortController().signal,
      })) as { reason: string },
  },
  preparer_returned_junk: {
    fault: 'host_seam',
    status: 503,
    retryable: true,
    unproduced: '',
    produce: async () =>
      (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        settings,
        preparer: preparerOf(async () => 'not a PreparedImage' as never),
        signal: new AbortController().signal,
      })) as { reason: string },
  },
  preparer_exceeded_bound: {
    fault: 'host_seam',
    status: 503,
    retryable: true,
    unproduced: '',
    produce: async () =>
      (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        settings,
        preparer: preparerOf(async () => ({
          bytes: (() => {
            const big = new Uint8Array(settings.maxImageBytes + 1)
            big.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
            return big
          })(),
          mediaType: 'image/png',
          width: 9000,
          height: 9000,
        })),
        signal: new AbortController().signal,
      })) as { reason: string },
  },
  preparer_geometry_mismatch: {
    fault: 'host_seam',
    status: 503,
    retryable: true,
    unproduced:
      "M2's re-measurement of the preparer's declared geometry. The fix order puts M1 before " +
      'M2 and both after M3, so the fault is decided here and the comparison arrives later.',
    produce: null,
  },
  preparer_declared_no_dimensions: {
    // THE RENAME, AND THE ONE CODE THE VOCABULARY HAD TO GROW. `dimensions_missing` served both
    // this and the upload path, so a host that ignored a required field of its own contract was
    // answered with a 400 the client could not have caused.
    fault: 'host_seam',
    status: 503,
    retryable: true,
    unproduced: '',
    produce: async () =>
      (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        settings,
        // The host that violates its own contract, cast at the SEAM because the contract requires
        // width and height: a preparer omitting them does not typecheck, which is the type doing
        // its job, and the refusal exists for the host whose JavaScript ignores it.
        preparer: preparerOf(
          async () => ({ bytes: png(512, 384), mediaType: 'image/png' }) as never
        ),
        signal: new AbortController().signal,
      })) as { reason: string },
  },
  preparer_returned_metadata: {
    // K3 (D12-I3)'s code, and the forcing function worked: adding it to
    // `AI_IMAGE_REJECT_CODES` turned this `Record` into a compile error until this row existed,
    // which is the whole reason the array is the key and the published open union is not.
    //
    // `host_seam` AND NOT `caller`, which is the distinction M3 landed this vocabulary for. A
    // preparer that returns an image still carrying its EXIF has violated the contract it exists
    // to satisfy, and the client who uploaded a perfectly ordinary phone photograph could not have
    // caused it. Billing them a 400 is the shape M3 deleted four codes away.
    fault: 'host_seam',
    status: 503,
    retryable: true,
    unproduced: '',
    produce: async () =>
      (await prepareImage({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        settings,
        // A preparer that returns a PNG with an `eXIf` chunk still in it: the shape of the filed
        // defect, except that nothing in production could see it before this rail.
        preparer: preparerOf(async () => ({
          bytes: pngWithExif(1024, 768),
          mediaType: 'image/png',
          width: 1024,
          height: 768,
        })),
        signal: new AbortController().signal,
      })) as { reason: string },
  },
}

test.group('behavior: an image refusal carries whose mistake it is', () => {
  test('the vocabulary and the case table are the same set', ({ assert }) => {
    // THE ANTI-INERT COUNTER. The `Record` key makes a missing case a compile error, which is the
    // real mechanism, and this asserts the other direction plus the fact that the array is not
    // empty: a vocabulary the generator emptied would satisfy a total record over nothing.
    assert.isAbove(AI_IMAGE_REJECT_CODES.length, 15)
    assert.deepEqual(
      [...AI_IMAGE_REJECT_CODES].sort(),
      Object.keys(CASES).sort(),
      'every code in the closed array has a driven case and no case names a code that is gone'
    )
  })

  for (const code of AI_IMAGE_REJECT_CODES) {
    const expected = CASES[code]

    test(`${code} is the ${expected.fault}'s and answers ${expected.status}`, async ({
      assert,
    }) => {
      // The vocabulary's own answer, which is what both minters stamp.
      assert.equal(IMAGE_FAULT[code], expected.fault, `${code}: IMAGE_FAULT disagrees`)

      // And the converter's, driven for every code including the three with no producer yet, so
      // the fault-to-status half is covered across the whole vocabulary from the day it lands.
      let threw: unknown
      try {
        throwImageRefusal({
          refusal: {
            reason: code,
            detail: 'driven by the fault attribution spec',
            fault: expected.fault,
          },
          tenantId: 'ten-attribution',
        })
      } catch (error) {
        threw = error
      }
      assert.instanceOf(threw, AIException, `${code}: the converter did not throw`)
      const refusal = threw as AIException
      assert.equal(refusal.httpStatus, expected.status, `${code}: wrong status`)
      assert.equal(refusal.isRetryable(), expected.retryable, `${code}: wrong retryability`)
    })

    const produce = expected.produce
    if (produce === null) {
      test(`${code} has no producer yet, and the reason is written down`, ({ assert }) => {
        // Not a skip. A code in the vocabulary that nothing can produce is a real state of this
        // rail mid-fix-order, and the floor is that somebody wrote why: 80 characters, which is
        // the same posture `AI_NO_SILENT_GUARD_ALLOWLIST` takes on its own entries.
        assert.isAbove(expected.unproduced.length, 80, `${code}: declare why it has no producer`)
      })
      continue
    }

    test(`${code} is minted with that fault by production code`, async ({ assert }) => {
      // END TO END from the minter, which is the half the table alone cannot give: the chain is
      // minter to IMAGE_FAULT to CODE_BY_IMAGE_FAULT to AIException with nothing restated.
      const refusal = await refusalOf(produce)
      assert.equal(refusal.reason, code, `${code}: the producer answered a different reason`)
      assert.equal(refusal.fault, expected.fault, `${code}: minted with the wrong fault`)
      assert.equal(expected.unproduced, '', `${code}: has a producer, so it declares no absence`)

      let threw: unknown
      try {
        throwImageRefusal({ refusal, tenantId: 'ten-attribution' })
      } catch (error) {
        threw = error
      }
      const thrown = threw as AIException
      assert.equal(thrown.httpStatus, expected.status, `${code}: wrong status from a real refusal`)
      assert.include(thrown.message, refusal.detail, `${code}: the detail did not travel`)
    })
  }

  test('the position label travels and is the only thing the seam adds', ({ assert }) => {
    // The body parser refuses per entry, and `images[2]` is the difference between a client fixing
    // one picture and a client guessing. It is the seam's formatting rather than four call sites'
    // because the four this replaced formatted the detail four ways.
    let threw: unknown
    try {
      throwImageRefusal({
        refusal: {
          reason: 'unknown_format',
          detail: 'the leading bytes match no known format',
          fault: 'caller',
        },
        tenantId: 'ten-attribution',
        at: 'images[2]',
      })
    } catch (error) {
      threw = error
    }
    const thrown = threw as AIException
    assert.equal(thrown.message, 'images[2]: the leading bytes match no known format')
    assert.equal(thrown.aiCode, 'invalid_request')
  })
})
