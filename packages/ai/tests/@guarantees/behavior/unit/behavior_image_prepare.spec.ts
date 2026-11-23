import { test } from '@japa/runner'
import { readImageDimensions, resolveVisionSettings } from '../../../../src/images/image_gate.js'
import { prepareImage } from '../../../../src/images/image_prepare.js'
import type { ImagePreparer, PreparedImage } from '../../../../src/config/image_preparer.js'

/**
 * Measuring an image, and running somebody else's code to produce one.
 *
 * Both halves exist for the same downstream fact: the cost gate prices an image
 * by area, and answers Infinity when it has no area. So an image nobody measured
 * is an image nobody can pay for, and a preparer that declares a size that is not
 * the size of the bytes it returned is a billing error rather than a cosmetic
 * one.
 */

/** A PNG header, which is all `readImageDimensions` ever reads. */
function png(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(64)
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  bytes.set([0, 0, 0, 13], 8)
  bytes.set([0x49, 0x48, 0x44, 0x52], 12) // 'IHDR'
  writeU32BE(bytes, 16, width)
  writeU32BE(bytes, 20, height)
  return bytes
}

/**
 * A JPEG whose frame header sits behind an optional EXIF block, which is the
 * shape a phone actually writes and the reason there is no fixed offset to read.
 */
function jpeg(width: number, height: number, options: { exif?: boolean } = {}): Uint8Array {
  const out: number[] = [0xff, 0xd8]
  if (options.exif === true) {
    const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x2a, 0x00] // 'Exif\0\0' + filler
    out.push(0xff, 0xe1, ...u16be(payload.length + 2), ...payload)
  }
  const frame = [8, ...u16be(height), ...u16be(width), 1, 1, 0x11, 0]
  out.push(0xff, 0xc0, ...u16be(frame.length + 2), ...frame)
  return Uint8Array.from(out)
}

function gif(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(32)
  bytes.set([0x47, 0x49, 0x46, 0x38, 0x39, 0x61], 0) // 'GIF89a'
  bytes.set([width & 0xff, (width >> 8) & 0xff, height & 0xff, (height >> 8) & 0xff], 6)
  return bytes
}

/** The simple lossy WEBP form, with the start code that guards the size fields. */
function webpLossy(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(40)
  bytes.set([0x52, 0x49, 0x46, 0x46], 0) // 'RIFF'
  bytes.set([0x57, 0x45, 0x42, 0x50], 8) // 'WEBP'
  bytes.set([0x56, 0x50, 0x38, 0x20], 12) // 'VP8 '
  bytes.set([0x9d, 0x01, 0x2a], 23)
  bytes.set([width & 0xff, (width >> 8) & 0x3f], 26)
  bytes.set([height & 0xff, (height >> 8) & 0x3f], 28)
  return bytes
}

/** The extended form, which is what a phone writes once the picture has EXIF. */
function webpExtended(width: number, height: number): Uint8Array {
  const bytes = new Uint8Array(40)
  bytes.set([0x52, 0x49, 0x46, 0x46], 0)
  bytes.set([0x57, 0x45, 0x42, 0x50], 8)
  bytes.set([0x56, 0x50, 0x38, 0x58], 12) // 'VP8X'
  writeU24LE(bytes, 24, width - 1)
  writeU24LE(bytes, 27, height - 1)
  return bytes
}

function u16be(value: number): number[] {
  return [(value >> 8) & 0xff, value & 0xff]
}

function writeU32BE(bytes: Uint8Array, offset: number, value: number): void {
  bytes.set(
    [(value >>> 24) & 0xff, (value >>> 16) & 0xff, (value >>> 8) & 0xff, value & 0xff],
    offset
  )
}

function writeU24LE(bytes: Uint8Array, offset: number, value: number): void {
  bytes.set([value & 0xff, (value >> 8) & 0xff, (value >> 16) & 0xff], offset)
}

test.group('behavior: an image states its own size', () => {
  test('every built-in format is measured from its header', ({ assert }) => {
    assert.deepEqual(readImageDimensions(png(1024, 768), 'image/png'), { width: 1024, height: 768 })
    assert.deepEqual(readImageDimensions(gif(320, 240), 'image/gif'), { width: 320, height: 240 })
    assert.deepEqual(readImageDimensions(webpLossy(800, 600), 'image/webp'), {
      width: 800,
      height: 600,
    })
    assert.deepEqual(readImageDimensions(webpExtended(4032, 3024), 'image/webp'), {
      width: 4032,
      height: 3024,
    })
  })

  test('a JPEG is measured behind whatever metadata the camera wrote', ({ assert }) => {
    // The whole reason the segment chain is walked: a real photograph puts
    // kilobytes of EXIF in front of the frame header, so a fixed offset would
    // read the wrong two numbers rather than fail.
    assert.deepEqual(readImageDimensions(jpeg(4032, 3024), 'image/jpeg'), {
      width: 4032,
      height: 3024,
    })
    assert.deepEqual(readImageDimensions(jpeg(4032, 3024, { exif: true }), 'image/jpeg'), {
      width: 4032,
      height: 3024,
    })
  })

  test('a truncated or hostile file costs a bounds check, never a decoder', ({ assert }) => {
    assert.isNull(readImageDimensions(png(100, 100).subarray(0, 20), 'image/png'))
    assert.isNull(readImageDimensions(new Uint8Array(0), 'image/jpeg'))
    assert.isNull(readImageDimensions(Uint8Array.from([0xff, 0xd8, 0xff]), 'image/jpeg'))
    // A JPEG that reaches the scan without ever stating a size is not measurable,
    // and the walk stops rather than reading entropy-coded data as a header.
    assert.isNull(
      readImageDimensions(Uint8Array.from([0xff, 0xd8, 0xff, 0xda, 0, 2]), 'image/jpeg')
    )
  })

  test('a format outside the table is not measured, and says so', ({ assert }) => {
    // Not a failure: it is a format whose size a preparer has to declare.
    assert.isNull(readImageDimensions(png(10, 10), 'image/avif'))
  })

  test('a zero dimension is refused rather than returned', ({ assert }) => {
    // Zero would price as free, and free is the one estimate that can never be
    // corrected afterwards.
    assert.isNull(readImageDimensions(png(0, 100), 'image/png'))
  })
})

const settings = resolveVisionSettings({})
const fast = resolveVisionSettings({ prepareTimeoutMs: 25 })

function preparerOf(handler: ImagePreparer['prepare']): ImagePreparer {
  return { contractVersion: 1, prepare: handler }
}

async function prepare(options: {
  bytes?: Uint8Array
  mediaType?: string
  preparer?: ImagePreparer | undefined
  settings?: ReturnType<typeof resolveVisionSettings>
  signal?: AbortSignal
}) {
  return prepareImage({
    bytes: options.bytes ?? png(1024, 768),
    mediaType: options.mediaType ?? 'image/png',
    settings: options.settings ?? settings,
    preparer: options.preparer,
    signal: options.signal ?? new AbortController().signal,
  })
}

test.group('behavior: preparing an image without a host preparer', () => {
  test('the upload goes as it arrived, measured from its own header', async ({ assert }) => {
    const outcome = await prepare({})
    assert.isTrue(outcome.ok)
    if (outcome.ok !== true) return
    assert.isFalse(outcome.preparedByHost)
    assert.equal(outcome.image.width, 1024)
    assert.equal(outcome.image.height, 768)
  })

  test('a format nobody can measure is refused rather than priced as a guess', async ({
    assert,
  }) => {
    // A host may declare a signature for a format this package cannot measure.
    // That combination needs a preparer, and saying so beats sending an image
    // whose reservation would be Infinity.
    const outcome = await prepare({ mediaType: 'image/avif' })
    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false && outcome.reason, 'dimensions_unreadable')
  })
})

test.group('behavior: preparing an image through the host seam', () => {
  test('a well-behaved preparer wins over the header', async ({ assert }) => {
    // The preparer resized, so its numbers are the true ones and the original
    // header is stale. That is why a declared size beats a measured one.
    const outcome = await prepare({
      preparer: preparerOf(async () => ({
        bytes: png(512, 384),
        mediaType: 'image/png',
        width: 512,
        height: 384,
      })),
    })
    assert.isTrue(outcome.ok)
    if (outcome.ok !== true) return
    assert.isTrue(outcome.preparedByHost)
    assert.equal(outcome.image.width, 512)
  })

  test('A DECLARATION THAT CONTRADICTS ITS OWN BYTES IS REFUSED, which nothing used to check', async ({
    assert,
  }) => {
    // M2. The case above is this rail's regression guard rather than an incidental neighbour: it
    // declares 512 by 384 against a 512 by 384 fixture, so it is structurally incapable of
    // exhibiting this defect while its TITLE asserts the trust that was the bug. Both must hold,
    // and they do: a declared size beats a measured one, and a declared size that the bytes
    // contradict is not a size at all.
    //
    // THE COMPARISON ALREADY EXISTED AND WAS IN THE WRONG BUILDING. `checkPreparedShape` in
    // `testing/conformance.ts` has compared declared against measured all along, and
    // `admitReturnedImage` reproduced four of its five checks and dropped precisely this one, so
    // production ran the incomplete implementation. One exported comparator now serves both.
    const outcome = await prepare({
      preparer: preparerOf(async () => ({
        bytes: png(512, 384),
        mediaType: 'image/png',
        width: 100_000,
        height: 100_000,
      })),
    })
    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_geometry_mismatch')
    assert.equal(outcome.ok === false && outcome.fault, 'host_seam')
  })

  test('AND IT STILL REFUSES WITH A HOST SIGNATURE REGISTERED OVER THE PNG MAGIC', async ({
    assert,
  }) => {
    // The disarm the first design had no answer to, and it is reachable rather than theoretical:
    // `resolveVisionSettings` consults host signatures FIRST, deliberately, so a host can accept a
    // format this library has not heard of. The same mechanism lets a host claim the PNG magic for
    // a media type nothing can measure, which would make every comparison answer `unmeasurable`
    // and leave every declaration standing.
    //
    // The second pass measures against the BUILT-IN table alone, which the host cannot reach, so
    // the refusal survives. That is what makes M2's fail posture true rather than aspirational:
    // the defence is against a buggy or HOSTILE preparer, and the hostile half needs a table the
    // host does not control.
    const disarmed = resolveVisionSettings({
      signatures: [
        { mediaType: 'image/x-anything', match: [{ offset: 0, hex: '89504e470d0a1a0a' }] },
      ],
    })
    const outcome = await prepare({
      settings: disarmed,
      preparer: preparerOf(async () => ({
        bytes: png(512, 384),
        mediaType: 'image/x-anything',
        width: 100_000,
        height: 100_000,
      })),
    })
    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_geometry_mismatch')
  })

  test('a format outside the built-in table stays UNMEASURABLE and its declaration stands', async ({
    assert,
  }) => {
    // The residue M2 declares rather than hides, and the direction that keeps the two cases above
    // from being satisfied by refusing everything. A host that registered a signature for a real
    // format this library cannot measure still gets its AVIF through, because nothing here decodes
    // an image and nothing should: a hand-rolled decoder over untrusted bytes is a worse defect
    // than the one it closes. That residue is bounded by M1's ceilings and not by this invariant.
    const avif = resolveVisionSettings({
      signatures: [{ mediaType: 'image/avif', match: [{ offset: 0, hex: '0000001c' }] }],
    })
    const bytes = new Uint8Array(64)
    bytes.set([0x00, 0x00, 0x00, 0x1c], 0)
    const outcome = await prepare({
      settings: avif,
      preparer: preparerOf(async () => ({
        bytes,
        mediaType: 'image/avif',
        width: 4_000,
        height: 3_000,
      })),
    })
    assert.isTrue(outcome.ok)
    assert.equal(outcome.ok === true && outcome.image.width, 4_000)
  })

  test('a preparer that hangs is cut off at the deadline, even ignoring its signal', async ({
    assert,
  }) => {
    // The property this module exists for. A deadline that only cancels is not a
    // deadline: a preparer that never looks at the signal would otherwise hold
    // the request, the cost reservation and the connection for as long as it
    // liked, so the wait is RACED rather than delegated.
    const outcome = await prepare({
      settings: fast,
      preparer: preparerOf(() => new Promise<PreparedImage>(() => {})),
    })
    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_timeout')
  })

  test('a preparer that throws is reported as a failed seam, not a bad image', async ({
    assert,
  }) => {
    const outcome = await prepare({
      preparer: preparerOf(async () => {
        throw new Error('sharp: input buffer contains unsupported image format')
      }),
    })
    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_failed')
    assert.include(outcome.ok === false ? outcome.detail : '', 'unsupported image format')
  })

  test("the caller's own abort is not blamed on the preparer", async ({ assert }) => {
    // Same rejection, different incident. An operator chasing a preparer that was
    // working fine is an hour nobody gets back.
    const controller = new AbortController()
    controller.abort()
    const outcome = await prepare({
      signal: controller.signal,
      preparer: preparerOf(async () => ({
        bytes: png(512, 384),
        mediaType: 'image/png',
        width: 512,
        height: 384,
      })),
    })
    assert.isFalse(outcome.ok)
    // THIS ASSERTION USED TO READ `'preparer_failed'`, which is this case's own
    // title denied by its own expectation: the reason is what a host switches on
    // and what a counter groups by, so blaming the preparer in the reason while
    // clearing it in the English blames it everywhere that matters. The detail was
    // the only thing that differed, which is the review's finding about all four of
    // the sites that told the causes apart by hand.
    assert.equal(outcome.ok === false && outcome.reason, 'request_aborted')
    assert.include(outcome.ok === false ? outcome.detail : '', 'went away')
  })
})

test.group('security: nothing that crosses back over the seam is believed', () => {
  test('a preparer cannot return more bytes than the bound the upload was held to', async ({
    assert,
  }) => {
    const outcome = await prepare({
      preparer: preparerOf(async () => ({
        bytes: oversized(),
        mediaType: 'image/png',
        width: 9000,
        height: 9000,
      })),
    })
    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_exceeded_bound')
  })

  test('bytes that are not an image at all are refused', async ({ assert }) => {
    const outcome = await prepare({
      preparer: preparerOf(async () => ({
        bytes: Uint8Array.from([0x50, 0x4b, 0x03, 0x04, 0, 0, 0, 0]),
        mediaType: 'image/png',
        width: 100,
        height: 100,
      })),
    })
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_returned_junk')
  })

  test('a preparer that mislabels what it returned is refused', async ({ assert }) => {
    const outcome = await prepare({
      preparer: preparerOf(async () => ({
        bytes: jpeg(600, 800),
        mediaType: 'image/png',
        width: 600,
        height: 800,
      })),
    })
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_returned_junk')
  })

  test('a resolved value that is not a PreparedImage at all is refused', async ({ assert }) => {
    for (const junk of [null, 'ok', 42, undefined]) {
      const outcome = await prepare({
        preparer: preparerOf(async () => junk as unknown as PreparedImage),
      })
      assert.equal(outcome.ok === false && outcome.reason, 'preparer_returned_junk')
    }
  })

  test('a preparer that declares no dimensions is refused, never priced as zero', async ({
    assert,
  }) => {
    const outcome = await prepare({
      preparer: preparerOf(
        async () => ({ bytes: png(512, 384), mediaType: 'image/png' }) as PreparedImage
      ),
    })
    // M3. THIS READ `'dimensions_missing'`, and the case is not wrong so much as blind to the
    // half that mattered: the title is about being refused, which was always true, and the
    // CLASSIFICATION was never asserted here at all. One code served this and the upload path, so
    // a host ignoring a required field of its own contract was answered with a 400 the client
    // could not have caused. `behavior_image_fault_attribution.spec.ts` is where the status and
    // the fault are now driven, over the whole closed vocabulary.
    assert.equal(outcome.ok === false && outcome.reason, 'preparer_declared_no_dimensions')
  })
})

/** Bytes past the per-image bound, with a real PNG header so size is what refuses it. */
function oversized(): Uint8Array {
  const bytes = new Uint8Array(settings.maxImageBytes + 1)
  bytes.set(png(9000, 9000).subarray(0, 24), 0)
  return bytes
}
