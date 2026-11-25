import { test } from '@japa/runner'
import { prepareImage } from '../../../../src/images/image_prepare.js'
import {
  readImageMetadataVerdict,
  resolveVisionSettings,
} from '../../../../src/images/image_gate.js'
import type { ImagePreparer } from '../../../../src/config/image_preparer.js'

/**
 * What happens to the metadata on an image before it reaches a model vendor.
 *
 * K3 (D12-I3) of `design/ai-rebuild/12-conformance-and-guards.md`, and the reason this file is in
 * the security tier rather than beside the behavioural suites is the consequence: a document scan
 * routinely carries the coordinates it was taken at and the device that took it, so stripping is
 * the difference between sending a vendor a document and sending them a document plus where the
 * tenant's customer lives.
 *
 * ## THE TWO HALVES ARE BOTH THE ACCEPTANCE AND NEITHER ALONE IS
 *
 * Section 6 of that document says so in those words, and the second half is the one that matters
 * more because it is the one a uniform posture would break. A host-PREPARED image carrying
 * metadata is a preparer violating the contract it exists to satisfy and is refused. A NO-PREPARER
 * image is recorded and shipped, because the deployment made no stripping claim and this package
 * cannot strip for it: refusing there would fail every EXIF-bearing phone JPEG, which is the exact
 * upload the no-preparer path exists to serve. That break was in K3's first-draft mechanism and
 * not in its open decisions, and the material to avoid it was already in the tree, because
 * `preparedByHost` exists precisely to record that an image was sent unrotated and unstripped.
 *
 * So the anti-over-fire case goes red the day somebody makes the posture uniform, which is the
 * only mechanism there can be against a change that would read as a security improvement.
 *
 * ## WHAT NONE OF IT CLOSES, in the invariant's own words
 *
 * **This makes the silence impossible, not the leak.** A no-preparer deployment still ships
 * whatever the phone wrote; what changes is that a counter climbs and `tenant:doctor` says so. And
 * the reader can be wrong: a brand does not force `readImageMetadataVerdict` to have parsed
 * correctly, which is why the format cases below read real chunk layouts rather than trusting it.
 */

/** A minimal PNG: signature, IHDR, and whatever chunks a case appends. */
function png(width: number, height: number, chunks: readonly number[] = []): Uint8Array {
  const head = new Uint8Array(33)
  head.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0)
  head.set([0, 0, 0, 13], 8)
  head.set([0x49, 0x48, 0x44, 0x52], 12)
  head.set([width >>> 24, (width >>> 16) & 0xff, (width >>> 8) & 0xff, width & 0xff], 16)
  head.set([height >>> 24, (height >>> 16) & 0xff, (height >>> 8) & 0xff, height & 0xff], 20)
  const iend = [0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0, 0, 0, 0]
  return Uint8Array.from([...head, ...chunks, ...iend])
}

/** A two-byte `eXIf` chunk, which is all the reader looks at: the four type bytes. */
const EXIF_CHUNK = [0, 0, 0, 2, 0x65, 0x58, 0x49, 0x66, 0x4d, 0x4d, 0, 0, 0, 0]

/** An `iTXt` chunk, which is where a converter writes an XMP packet. */
const ITXT_CHUNK = [0, 0, 0, 1, 0x69, 0x54, 0x58, 0x74, 0x00, 0, 0, 0, 0]

/** The shape a phone writes: a JPEG whose frame header sits behind an APP1 segment. */
function jpeg(width: number, height: number, options: { exif?: boolean } = {}): Uint8Array {
  const u16 = (v: number): number[] => [(v >> 8) & 0xff, v & 0xff]
  const out: number[] = [0xff, 0xd8]
  if (options.exif === true) {
    const payload = [0x45, 0x78, 0x69, 0x66, 0x00, 0x00, 0x2a, 0x00]
    out.push(0xff, 0xe1, ...u16(payload.length + 2), ...payload)
  }
  const frame = [8, ...u16(height), ...u16(width), 1, 1, 0x11, 0]
  out.push(0xff, 0xc0, ...u16(frame.length + 2), ...frame)
  // The start of scan, which is what says every segment a camera writes is behind us.
  out.push(0xff, 0xda, ...u16(2))
  return Uint8Array.from(out)
}

const settings = resolveVisionSettings({})

function preparerOf(prepare: ImagePreparer['prepare']): ImagePreparer {
  return { contractVersion: 1, prepare }
}

test.group('security: a preparer that kept the metadata is refused', () => {
  test('a host-prepared image still carrying EXIF is refused, not shipped', async ({ assert }) => {
    const outcome = await prepareImage({
      bytes: png(1024, 768),
      mediaType: 'image/png',
      settings,
      preparer: preparerOf(async () => ({
        bytes: png(1024, 768, EXIF_CHUNK),
        mediaType: 'image/png',
        width: 1024,
        height: 768,
      })),
      signal: new AbortController().signal,
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) {
      assert.equal(outcome.reason, 'preparer_returned_metadata')
      // THE FAULT IS THE SEAM'S AND NOT THE CALLER'S, which is the distinction M3 landed the
      // vocabulary for: the client uploaded an ordinary picture and the host's preparer broke its
      // own contract, so billing them a 400 would be the shape M3 deleted.
      assert.equal(outcome.fault, 'host_seam')
    }
  })

  test('and so is one carrying an XMP packet rather than EXIF', async ({ assert }) => {
    // The four type bytes are the whole subject, so a textual chunk is the same finding: a
    // preparer that stripped EXIF and left the XMP holding the same GPS tags stripped nothing
    // that matters.
    const outcome = await prepareImage({
      bytes: png(1024, 768),
      mediaType: 'image/png',
      settings,
      preparer: preparerOf(async () => ({
        bytes: png(1024, 768, ITXT_CHUNK),
        mediaType: 'image/png',
        width: 1024,
        height: 768,
      })),
      signal: new AbortController().signal,
    })
    assert.isFalse(outcome.ok)
    if (!outcome.ok) assert.equal(outcome.reason, 'preparer_returned_metadata')
  })

  test('a preparer that actually stripped is admitted and says so', async ({ assert }) => {
    // THE ANTI-INERT HALF OF THE REFUSING SIDE: without it, a reader that answered `present` for
    // every PNG would pass the two cases above and refuse every well-behaved preparer in
    // production, which is the worse failure of the two.
    const outcome = await prepareImage({
      bytes: png(1024, 768),
      mediaType: 'image/png',
      settings,
      preparer: preparerOf(async () => ({
        bytes: png(1024, 768),
        mediaType: 'image/png',
        width: 1024,
        height: 768,
      })),
      signal: new AbortController().signal,
    })
    assert.isTrue(outcome.ok)
    if (outcome.ok) {
      assert.equal(outcome.metadata.state, 'stripped')
      assert.isTrue(outcome.preparedByHost)
    }
  })
})

test.group('security: a no-preparer deployment records rather than refuses', () => {
  test('an EXIF-bearing phone JPEG with no preparer is admitted and reported present', async ({
    assert,
  }) => {
    // THE CASE THAT GOES RED THE DAY SOMEBODY MAKES THE POSTURE UNIFORM, which is the only
    // mechanism available against a change that reads as a security improvement. A uniform
    // fail-closed posture refuses every photograph taken on a phone, which is the exact upload
    // this path exists to serve.
    const outcome = await prepareImage({
      bytes: jpeg(4032, 3024, { exif: true }),
      mediaType: 'image/jpeg',
      settings,
      signal: new AbortController().signal,
    })
    assert.isTrue(outcome.ok)
    if (outcome.ok) {
      assert.equal(outcome.metadata.state, 'present')
      assert.isFalse(outcome.preparedByHost)
    }
  })

  test('and a stripped one with no preparer reads stripped rather than unverified', async ({
    assert,
  }) => {
    const outcome = await prepareImage({
      bytes: jpeg(4032, 3024),
      mediaType: 'image/jpeg',
      settings,
      signal: new AbortController().signal,
    })
    assert.isTrue(outcome.ok)
    if (outcome.ok) assert.equal(outcome.metadata.state, 'stripped')
  })
})

test.group('security: I did not look is not the same value as I looked and it was clean', () => {
  test('a format with no reader is undecidable, which is what the three states are for', ({
    assert,
  }) => {
    // `conformance.ts:451` stated exactly: the deleted helper returned an empty problem list both
    // for an image it had verified and for one whose format it could not read, so a host-declared
    // AVIF certified as clean and a stripped JPEG were one answer.
    assert.equal(readImageMetadataVerdict(png(16, 16), 'image/avif').state, 'undecidable')
    // GIF has a reader and the reader's answer IS undecidable, which is a different fact with the
    // same value and is the honest one: its comment extensions can carry anything and there is no
    // standard block to look for, so answering `stripped` because the signature was recognised
    // would be a claim this package cannot support.
    assert.equal(readImageMetadataVerdict(png(16, 16), 'image/gif').state, 'undecidable')
  })

  test('a truncated chunk list is undecidable rather than stripped', ({ assert }) => {
    // The correction the fixtures forced on the WebP reader and the reason the PNG one answers
    // `stripped` only at IEND: a walk that ran out of bytes has not parsed the image, and
    // answering `stripped` because the loop finished would be a claim about what it never read.
    const truncated = png(1024, 768).slice(0, 20)
    assert.equal(readImageMetadataVerdict(truncated, 'image/png').state, 'undecidable')
  })
})
