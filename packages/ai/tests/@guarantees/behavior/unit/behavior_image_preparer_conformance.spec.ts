import { test } from '@japa/runner'
import {
  checkImagePreparerBehavior,
  checkImagePreparerConformance,
} from '../../../../src/testing/conformance.js'
import type { ImagePreparer, PreparedImage } from '../../../../src/config/image_preparer.js'

/**
 * The executable half of the image-preparer contract.
 *
 * A contract a host can only READ ages into folklore; one a host can RUN against
 * its own implementation stays true. Every case below is a preparer that looks
 * like it works: it returns an image, it does not throw, and a host would ship
 * it. What the suite catches is the part that damages something downstream and
 * gives no sign of it.
 */

function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(64)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  bytes.set([0, 0, 0, 13], 8)
  bytes.set([0x49, 0x48, 0x44, 0x52], 12)
  bytes.set([(width >>> 24) & 0xff, (width >>> 16) & 0xff, (width >>> 8) & 0xff, width & 0xff], 16)
  bytes.set(
    [(height >>> 24) & 0xff, (height >>> 16) & 0xff, (height >>> 8) & 0xff, height & 0xff],
    20
  )
  return bytes
}

function jpeg(width: number, height: number, options: { exif?: boolean } = {}): Uint8Array {
  const out: number[] = [0xff, 0xd8]
  const u16 = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff]
  if (options.exif === true) {
    const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x2a, 0x00]
    out.push(0xff, 0xe1, ...u16(payload.length + 2), ...payload)
  }
  const frame = [8, ...u16(height), ...u16(width), 1, 1, 0x11, 0]
  out.push(0xff, 0xc0, ...u16(frame.length + 2), ...frame)
  return Uint8Array.from(out)
}

/** The same PNG with an `eXIf` chunk between IHDR and IEND, which is where a camera writes one. */
function pngWithExif(width: number, height: number): Uint8Array {
  const head = png(width, height).slice(0, 33)
  const exif = [0, 0, 0, 2, 0x65, 0x58, 0x49, 0x66, 0x4d, 0x4d, 0, 0, 0, 0]
  const iend = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]
  return Uint8Array.from([...head, ...exif, ...iend])
}

const SAMPLE = { bytes: png(1024, 768), mediaType: 'image/png' }

/**
 * The deployment's own vision block, REQUIRED on every fixture since K1 (D12-I1).
 *
 * `{}` rather than an omission, and the difference is the whole of K1(b): the three production
 * entry points this suite now calls admit against resolved `VisionSettings`, and
 * `resolveVisionSettings(undefined)` reads an absent block as the vision rail being OFF, which is
 * not the same deployment as one running the defaults. A host that tuned anything writes it here
 * and gets judged by its own numbers, which is what "anything it accepts here is accepted there"
 * needs in order to be true.
 */
const VISION = {}

/** A preparer that does everything right: honest size, honest label, honest signal. */
function goodPreparer(): ImagePreparer {
  return {
    contractVersion: 1,
    prepare: async ({ signal }) => {
      if (signal.aborted) throw new Error('aborted')
      return { bytes: png(1024, 768), mediaType: 'image/png', width: 1024, height: 768 }
    },
  }
}

function preparerReturning(
  image: Partial<PreparedImage>,
  options: { honorsAbort?: boolean } = {}
): ImagePreparer {
  return {
    contractVersion: 1,
    prepare: async ({ signal }) => {
      if (options.honorsAbort !== false && signal.aborted) throw new Error('aborted')
      return image as PreparedImage
    },
  }
}

test.group('behavior: the image-preparer shape check', () => {
  test('a conformant preparer reports nothing', ({ assert }) => {
    assert.deepEqual(checkImagePreparerConformance(goodPreparer()), [])
    // An undeclared version is allowed: it registers with a warning, never a refusal.
    assert.deepEqual(checkImagePreparerConformance({ prepare: async () => SAMPLE as never }), [])
  })

  test('a missing prepare() is named', ({ assert }) => {
    const problems = checkImagePreparerConformance({} as ImagePreparer)
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'prepare must be a function')
  })

  test('a contract version NEWER than ours is a problem, not a courtesy warning', ({ assert }) => {
    // It was written against a contract this build has never seen, and the one
    // thing to not do with a seam you do not understand is call it and believe
    // the answer.
    const problems = checkImagePreparerConformance({
      contractVersion: 9,
      prepare: async () => SAMPLE as never,
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'newer than')
  })
})

test.group('behavior: the image-preparer behavioral suite', () => {
  test('a preparer that does everything right reports nothing', async ({ assert }) => {
    assert.deepEqual(
      await checkImagePreparerBehavior({
        preparer: goodPreparer(),
        config: VISION,
        sample: SAMPLE,
      }),
      []
    )
  })

  test('a declared size that disagrees with the bytes is caught as a billing error', async ({
    assert,
  }) => {
    // The most valuable case, because it is invisible everywhere else: the
    // request is priced on the declared area, so an under-declared image is
    // spend that never appears in a reservation.
    const problems = await checkImagePreparerBehavior({
      preparer: preparerReturning({
        bytes: png(4032, 3024),
        mediaType: 'image/png',
        width: 512,
        height: 384,
      }),
      config: VISION,
      sample: SAMPLE,
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'billing error')
  })

  test('EXIF left in a returned JPEG is caught, by production rather than by this harness', async ({
    assert,
  }) => {
    // K3 (D12-I3). `checkMetadataStripped` was the ONLY EXIF-detecting code in the satellite, so a
    // host that never ran this suite shipped GPS coordinates to a vendor and nothing noticed.
    // `prepareImage` reads the metadata now and refuses, so the sentence is the refusal's.
    const problems = await checkImagePreparerBehavior({
      preparer: preparerReturning({
        bytes: jpeg(1024, 768, { exif: true }),
        mediaType: 'image/jpeg',
        width: 1024,
        height: 768,
      }),
      config: VISION,
      sample: SAMPLE,
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'still carrying its embedded metadata')
  })

  test('a PNG that kept its metadata is caught, not passed', async ({ assert }) => {
    // THE CASE THE DELETED HELPER COULD NOT HAVE WRITTEN. It read `prepared.bytes` and returned
    // early for anything whose signature was not JPEG, so a preparer returning a PNG with an
    // `eXIf` chunk, which is what a converter writes when it transcodes a phone photograph,
    // passed every assertion in this file.
    const problems = await checkImagePreparerBehavior({
      preparer: preparerReturning({
        bytes: pngWithExif(1024, 768),
        mediaType: 'image/png',
        width: 1024,
        height: 768,
      }),
      config: VISION,
      sample: SAMPLE,
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'still carrying its embedded metadata')
  })

  test('a stripped JPEG passes, so the check is not just "JPEG is suspicious"', async ({
    assert,
  }) => {
    assert.deepEqual(
      await checkImagePreparerBehavior({
        preparer: preparerReturning({
          bytes: jpeg(1024, 768),
          mediaType: 'image/jpeg',
          width: 1024,
          height: 768,
        }),
        config: VISION,
        sample: SAMPLE,
      }),
      []
    )
  })

  test('a preparer that ignores an aborted signal is caught', async ({ assert }) => {
    const problems = await checkImagePreparerBehavior({
      preparer: preparerReturning(
        { bytes: png(1024, 768), mediaType: 'image/png', width: 1024, height: 768 },
        { honorsAbort: false }
      ),
      config: VISION,
      sample: SAMPLE,
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'already-aborted signal')
  })

  test('an unapplied EXIF orientation is caught when a rotated sample is supplied', async ({
    assert,
  }) => {
    // The rule that matters most, and the only one that needs a fixture: a
    // sideways document comes back the same shape it went in, and the model
    // reads it confidently and wrongly.
    const problems = await checkImagePreparerBehavior({
      preparer: preparerReturning({
        bytes: png(4032, 3024),
        mediaType: 'image/png',
        width: 4032,
        height: 3024,
      }),
      config: VISION,
      sample: SAMPLE,
      rotated: {
        bytes: jpeg(4032, 3024, { exif: true }),
        mediaType: 'image/jpeg',
        expectWidth: 3024,
        expectHeight: 4032,
      },
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'EXIF orientation was not applied')
  })

  test('a preparer that strips the sample and keeps EXIF on the rotated output is caught', async ({
    assert,
  }) => {
    // THE SHAPE OF THE FILED DEFECT, which K3 names as its second positive mutant and which the
    // deleted helper could only have seen by accident: it read the SAMPLE result and the rotated
    // one through the same check, so a preparer whose stripping worked on the easy path and not on
    // the one that rotates passed whenever the sample came back clean first.
    const problems = await checkImagePreparerBehavior({
      preparer: {
        contractVersion: 1,
        // DISCRIMINATED ON THE MEDIA TYPE AND NOT ON THE BYTE LENGTH, which the sibling case
        // above gets away with and this one cannot: SAMPLE is a 64-byte PNG stub and the rotated
        // JPEG is shorter still, so `bytes.length < 100` is true of both and the first version of
        // this case refused twice and asserted one.
        prepare: async ({ mediaType, signal }) => {
          if (signal.aborted) throw new Error('aborted')
          return mediaType === 'image/jpeg'
            ? {
                bytes: jpeg(3024, 4032, { exif: true }),
                mediaType: 'image/jpeg',
                width: 3024,
                height: 4032,
              }
            : { bytes: png(1024, 768), mediaType: 'image/png', width: 1024, height: 768 }
        },
      },
      config: VISION,
      sample: SAMPLE,
      rotated: {
        bytes: jpeg(4032, 3024, { exif: true }),
        mediaType: 'image/jpeg',
        expectWidth: 3024,
        expectHeight: 4032,
      },
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'still carrying its embedded metadata')
  })

  test('a preparer that applies the orientation passes the rotated check', async ({ assert }) => {
    const problems = await checkImagePreparerBehavior({
      preparer: {
        contractVersion: 1,
        prepare: async ({ bytes, signal }) => {
          if (signal.aborted) throw new Error('aborted')
          // Stands in for a real rotate: the sideways one comes back upright.
          const turned = bytes.length < 100
          return turned
            ? { bytes: png(3024, 4032), mediaType: 'image/png', width: 3024, height: 4032 }
            : { bytes: png(1024, 768), mediaType: 'image/png', width: 1024, height: 768 }
        },
      },
      config: VISION,
      sample: SAMPLE,
      rotated: {
        bytes: jpeg(4032, 3024, { exif: true }),
        mediaType: 'image/jpeg',
        expectWidth: 3024,
        expectHeight: 4032,
      },
    })
    assert.deepEqual(problems, [])
  })

  test('a preparer that rejects the sample outright is reported, not swallowed', async ({
    assert,
  }) => {
    const problems = await checkImagePreparerBehavior({
      preparer: {
        prepare: async () => {
          throw new Error('sharp is not installed')
        },
      },
      config: VISION,
      sample: SAMPLE,
    })
    assert.isAbove(problems.length, 0)
    assert.include(problems[0]!, 'sharp is not installed')
  })

  test('the shape check runs first, so a broken object never reaches an image', async ({
    assert,
  }) => {
    const problems = await checkImagePreparerBehavior({
      preparer: {} as ImagePreparer,
      config: VISION,
      sample: SAMPLE,
    })
    assert.lengthOf(problems, 1)
    assert.include(problems[0]!, 'prepare must be a function')
  })
})
