/**
 * Running the host's image preparer, on a leash.
 *
 * The seam itself is a contract ({@link ImagePreparer}) because preparing an
 * image well means `sharp`, and `sharp` means a native dependency this package
 * does not have and is not going to acquire. What lives here is the half that
 * cannot be delegated: executing somebody else's code inside a request without
 * letting it decide how long the request lasts, and refusing to believe what it
 * hands back.
 *
 * Two properties this module exists for, and both are learned rather than
 * obvious:
 *
 * A deadline that only cancels is not a deadline. A preparer that ignores its
 * `AbortSignal` and spins forever would hold the request, the cost reservation
 * and the connection for as long as it liked, so the wait is RACED against the
 * deadline rather than delegated to it (see {@link raceDeadline}, shared with
 * every other host callback this package runs).
 *
 * Everything coming back across the seam is `unknown`. A preparer is host code,
 * host code has bugs, and this one is upstream of a bill: a returned object with
 * no dimensions prices at Infinity, and one with bytes above the configured bound
 * would have walked straight through the bound that was checked on the way in.
 * So the return value is re-identified by signature, re-bounded by size, and
 * required to state a geometry, in that order.
 */
import type { ImagePreparer, PreparedImage } from '../config/image_preparer.js'
import type {
  AIImageRefusal,
  AIImageRejectCode,
  MetadataVerdict,
  VisionSettings,
} from './image_gate.js'
import {
  compareDeclaredGeometry,
  decideMetadata,
  IMAGE_FAULT,
  matchImageSignature,
  readImageDimensions,
  readImageMetadataVerdict,
} from './image_gate.js'
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'

/**
 * What came of preparing one image. A discriminated union rather than a
 * `PreparedImage` with an optional error, so a caller cannot read the bytes of a
 * refusal.
 */
export type ImagePrepareOutcome =
  | {
      readonly ok: true
      readonly image: PreparedImage
      /**
       * Whether a host preparer produced this, or the bytes are the upload as it
       * arrived. It rides along because the audit trail should be able to say
       * that an image was sent unrotated and unstripped, which is the difference
       * between a bad reading being a mystery and being an explanation.
       */
      readonly preparedByHost: boolean
      /**
       * What this image carried, as a verdict only the reader can mint.
       *
       * K3 (D12-I3), and the field is REQUIRED because the mechanism is the carrier. The first
       * draft of that invariant put the verdict inside `admitReturnedImage` and wrote, in its own
       * inexpressibility field, that the check "is inside the one admission every prepared image
       * passes through, including the no-preparer path". It is not: the no-preparer branch returns
       * before that function is reached, which is the review's fatal finding and the whole reason
       * the requirement moved onto the thing that TRAVELS. Both return sites of
       * {@link prepareImage} have to produce one or the function does not compile, including the
       * branch `admitReturnedImage` never crosses, and no call site can forge one because the
       * minting class is not exported.
       *
       * It is CONSUMED and not merely carried, which matters because a brand forces a shape and
       * never a behaviour: {@link admitMetadata} is what both branches route through, and the
       * caller reports the state on a counter.
       */
      readonly metadata: MetadataVerdict
    }
  | ({ readonly ok: false } & AIImageRefusal)

/**
 * Prepare one already-admitted image: hand it to the host's preparer under a
 * deadline, or measure it as it stands when there is no preparer.
 *
 * The no-preparer path is a real path and not a degradation to nothing: the
 * bytes go as uploaded, which works, and the header is read for the geometry the
 * cost gate needs. What it does not do is apply the EXIF orientation, and a
 * phone photograph of a document is routinely stored sideways with a flag saying
 * which way is up. That is the number one cause of "the model cannot read my
 * document" when the model is fine, and it is why the guide recommends a
 * preparer rather than treating one as optional polish.
 */
export async function prepareImage(options: {
  readonly bytes: Uint8Array
  readonly mediaType: string
  readonly settings: VisionSettings
  readonly preparer?: ImagePreparer | undefined
  readonly signal: AbortSignal
}): Promise<ImagePrepareOutcome> {
  const { bytes, mediaType, settings, preparer, signal } = options

  if (preparer === undefined) {
    const measured = readImageDimensions(bytes, mediaType)
    if (measured === null) {
      return refuse(
        'dimensions_unreadable',
        `the header of a ${mediaType} declares no readable size and no image preparer is ` +
          `configured to declare one, so this image cannot be priced by area`
      )
    }
    // K3. THE RETURN SITE THE FIRST DRAFT'S MECHANISM NEVER REACHED. It goes through the same
    // gate the prepared branch does, with `preparedByHost: false`, which is where the asymmetry
    // lives: the posture record answers `admit` for every state on this path, because the
    // deployment made no stripping claim and this package cannot strip for it.
    const admitted = admitMetadata(bytes, mediaType, false)
    if (!admitted.ok) return admitted
    return {
      ok: true,
      image: { bytes, mediaType, ...measured },
      preparedByHost: false,
      metadata: admitted.metadata,
    }
  }

  const call = await runHostCallback({
    parent: signal,
    timeoutMs: settings.prepareTimeoutMs,
    label: 'the image preparer',
    work: (deadline) => preparer.prepare({ bytes, mediaType, signal: deadline }),
  })
  if (!call.ok) return refuse(IMAGE_REASON_BY_CAUSE[call.cause], call.detail)
  return admitReturnedImage(call.value, settings)
}

/**
 * Why an image was refused, per cause, total over {@link HostCallFailure}.
 *
 * THIS SITE WAS ONE OF THE FOUR THAT ALREADY TOLD THE THREE CASES APART, and it is
 * the one that shows what the careful version was still missing. It read
 * `signal.aborted` and `deadline.aborted` in its own `catch`, and the comment above
 * them said separating the cases "keeps an operator from chasing a preparer that
 * was working fine". It did not: the abort arm and the throw arm both answered
 * `preparer_failed`, so only the English differed and every counter, dashboard and
 * `switch` a host wrote saw one reason. The review's sentence for this is that the
 * four careful sites separated the DETAIL MESSAGE and not the code.
 *
 * `request_aborted` is a new member of an OPEN published union, so it reaches a
 * host's existing `default` branch rather than breaking their build, which is what
 * that union is documented to be open for.
 */
const IMAGE_REASON_BY_CAUSE: Record<HostCallFailure, AIImageRejectCode> = {
  caller_aborted: 'request_aborted',
  seam_deadline: 'preparer_timeout',
  seam_threw: 'preparer_failed',
}

/**
 * Believe nothing that crosses back over the seam.
 *
 * The order is deliberate: size before signature before geometry, cheapest and
 * most load-bearing first. A preparer that returns twelve megabytes has defeated
 * the per-image bound, and finding that out after decoding a header would be
 * finding it out too late to matter.
 */
function admitReturnedImage(returned: unknown, settings: VisionSettings): ImagePrepareOutcome {
  if (typeof returned !== 'object' || returned === null) {
    return refuse(
      'preparer_returned_junk',
      'the image preparer resolved with something that is not a PreparedImage'
    )
  }
  const candidate = returned as Partial<PreparedImage>
  const bytes = candidate.bytes
  if (!(bytes instanceof Uint8Array) || bytes.length === 0) {
    return refuse('preparer_returned_junk', 'the image preparer returned no bytes')
  }
  if (bytes.length > settings.maxImageBytes) {
    return refuse(
      'preparer_exceeded_bound',
      `the image preparer returned ${bytes.length} bytes, past the ${settings.maxImageBytes}-byte ` +
        `per-image bound the upload was already held to`
    )
  }

  const actual = matchImageSignature(bytes, settings.signatures)
  if (actual === null) {
    return refuse(
      'preparer_returned_junk',
      'the bytes the image preparer returned match no known image format'
    )
  }
  const declared = typeof candidate.mediaType === 'string' ? candidate.mediaType.toLowerCase() : ''
  if (declared.length > 0 && declared !== actual) {
    return refuse(
      'preparer_returned_junk',
      `the image preparer returned ${actual} bytes while declaring ${declared}`
    )
  }

  // M2. BETWEEN THE SIGNATURE CHECK AND THE GEOMETRY-PRESENCE CHECK, which is where the comparison
  // belongs and where it was missing: this function reproduced four of `checkPreparedShape`'s
  // checks and dropped precisely this one, so two implementations of image admission existed and
  // the complete one was the one production never ran. A declared size is what the request is
  // PRICED on, so a declaration that contradicts its own bytes is a billing error rather than a
  // cosmetic one, and the fault is the host seam's because a client cannot influence it.
  //
  // It runs on the declaration only when there IS one, which is why it sits above the presence
  // check reading the same two fields rather than below it: a preparer that declared nothing has
  // nothing to compare, and `preparer_declared_no_dimensions` is the honest answer to that.
  if (isPositiveInteger(candidate.width) && isPositiveInteger(candidate.height)) {
    const geometry = compareDeclaredGeometry({
      bytes,
      declared: { width: candidate.width, height: candidate.height },
      signatures: settings.signatures,
    })
    if (geometry === 'mismatch') {
      return refuse(
        'preparer_geometry_mismatch',
        `the image preparer declared ${candidate.width}x${candidate.height} but the bytes it ` +
          'returned say otherwise; the declared size is what the request is priced on, so the ' +
          'two disagreeing is a billing error and not a cosmetic one'
      )
    }
  }

  // K3. The same gate, with the claim made. See {@link admitMetadata}.
  const admitted = admitMetadata(bytes, actual, true)
  if (!admitted.ok) return admitted

  const { width, height } = candidate
  if (!isPositiveInteger(width) || !isPositiveInteger(height)) {
    // M3. `preparer_declared_no_dimensions` AND NOT `dimensions_missing`, which is the one place
    // the vocabulary had to grow a member rather than re-map one. The upload path's
    // `dimensions_missing` is a picture the caller sent that nobody can measure, and this is a
    // host that ignored a required field of its own contract: same sentence in English, opposite
    // fault, and one code for both billed a 400 to a client who could not have caused it.
    return refuse(
      'preparer_declared_no_dimensions',
      'the image preparer declared no usable width and height; the contract requires them ' +
        'because an image with no area cannot be priced'
    )
  }
  return {
    ok: true,
    image: { bytes, mediaType: actual, width, height },
    preparedByHost: true,
    metadata: admitted.metadata,
  }
}

/** The metadata verdict, and the posture applied to it. */
type MetadataAdmission =
  | { readonly ok: true; readonly metadata: MetadataVerdict }
  | ({ readonly ok: false } & AIImageRefusal)

/**
 * Read what an image carries and apply the posture, for BOTH of {@link prepareImage}'s return
 * sites.
 *
 * ## WHY IT IS ONE FUNCTION AND NOT A CHECK AT EACH SITE
 *
 * K3's first draft put this at `admitReturnedImage` and said so in its own inexpressibility field,
 * and the no-preparer branch returns at a line that function never reaches. Writing the check
 * twice would be the second copy of an admission rule, which is K1's subject one directory over.
 * Writing it once and calling it twice means each site either produces a verdict or returns a
 * refusal, and neither can forget: the ok arm of `ImagePrepareOutcome` requires the field.
 *
 * ## AND THE REFUSING ARM IS NOT WRITTEN TWICE EITHER, which is the shape that matters
 *
 * The no-preparer call can never take the refusing path, because the posture refuses only
 * `'present'` on a host-prepared image. That site handles the union TOTALLY rather than carrying a
 * refusal of its own with a message nothing can produce: an arm written for a state its caller
 * cannot reach is the unreachable-arm-inside-the-repair this bundle keeps measuring, and
 * `if (!admitted.ok) return admitted` is the ordinary total handling of a union instead.
 *
 * ## THE DECISION HAS TWO MEMBERS WHERE K3 IMPLIES THREE
 *
 * The invariant describes three outcomes, refused, "counted and shipped", and ships. The counting
 * turned out to be unconditional: the metric family has to PARTITION the images this package
 * admits for its ratios to mean anything, so every state is counted and the caller drives the
 * counter off the STATE. That leaves the decision with exactly two members, and a third would have
 * been a distinction with no reader.
 */
function admitMetadata(
  bytes: Uint8Array,
  mediaType: string,
  preparedByHost: boolean
): MetadataAdmission {
  const metadata = readImageMetadataVerdict(bytes, mediaType)
  if (decideMetadata(metadata, preparedByHost) === 'refuse') {
    return refuse(
      'preparer_returned_metadata',
      `the image preparer returned a ${mediaType} still carrying its embedded metadata; apply ` +
        'the orientation, then strip it, or the tenant ships location and device data to the ' +
        'model vendor on every upload'
    )
  }
  return { ok: true, metadata }
}

function isPositiveInteger(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

/** The rail's second refusal minter. Reads its fault, for the reason `reject` gives beside itself. */
function refuse(reason: AIImageRejectCode, detail: string): ImagePrepareOutcome {
  return { ok: false, reason, detail, fault: IMAGE_FAULT[reason] }
}
