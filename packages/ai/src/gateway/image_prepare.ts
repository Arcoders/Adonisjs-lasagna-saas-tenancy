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
 * deadline rather than delegated to it. The abandoned work finishes into nothing;
 * that is the price of not being able to kill a promise, and it is much cheaper
 * than a held reservation.
 *
 * Everything coming back across the seam is `unknown`. A preparer is host code,
 * host code has bugs, and this one is upstream of a bill: a returned object with
 * no dimensions prices at Infinity, and one with bytes above the configured bound
 * would have walked straight through the bound that was checked on the way in.
 * So the return value is re-identified by signature, re-bounded by size, and
 * required to state a geometry, in that order.
 */
import type { ImagePreparer, PreparedImage } from '../types/image_preparer.js'
import type { AIImageRejectReason, VisionSettings } from './image_gate.js'
import { matchImageSignature, readImageDimensions } from './image_gate.js'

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
    }
  | { readonly ok: false; readonly reason: AIImageRejectReason; readonly detail: string }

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
    return { ok: true, image: { bytes, mediaType, ...measured }, preparedByHost: false }
  }

  const { signal: deadline, dispose } = composePrepareSignal(signal, settings.prepareTimeoutMs)
  try {
    const returned: unknown = await raceDeadline(
      () => preparer.prepare({ bytes, mediaType, signal: deadline }),
      deadline
    )
    return admitReturnedImage(returned, settings)
  } catch (error) {
    // The caller's own abort (a disconnected client) is not the preparer's fault,
    // but it reaches this catch through the same rejection. Separating them keeps
    // an operator from chasing a preparer that was working fine.
    if (signal.aborted) {
      return refuse('preparer_failed', 'the request was aborted while the image was being prepared')
    }
    if (deadline.aborted) {
      return refuse(
        'preparer_timeout',
        `the image preparer did not answer within ${settings.prepareTimeoutMs}ms`
      )
    }
    return refuse('preparer_failed', `the image preparer threw: ${describe(error)}`)
  } finally {
    dispose()
  }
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

  const { width, height } = candidate
  if (!isPositiveInteger(width) || !isPositiveInteger(height)) {
    return refuse(
      'dimensions_missing',
      'the image preparer declared no usable width and height; the contract requires them ' +
        'because an image with no area cannot be priced'
    )
  }
  return { ok: true, image: { bytes, mediaType: actual, width, height }, preparedByHost: true }
}

/**
 * Wait for the preparer, but no longer than the signal. The work is not
 * cancellable from here (a promise cannot be killed), so it is abandoned rather
 * than awaited, and the listener is detached on both paths so a fast preparer
 * leaves nothing attached to a signal that outlives it.
 */
function raceDeadline<T>(work: () => Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('image preparer aborted'))
      return
    }
    const onAbort = (): void => reject(new Error('image preparer aborted'))
    signal.addEventListener('abort', onAbort, { once: true })
    Promise.resolve()
      .then(work)
      .then(
        (value) => {
          signal.removeEventListener('abort', onAbort)
          resolve(value)
        },
        (error) => {
          signal.removeEventListener('abort', onAbort)
          reject(error)
        }
      )
  })
}

/**
 * Compose the request's signal with the prepare deadline into one child signal.
 * It fires when the client disconnects, when the request's own deadline passes,
 * or when the preparer has had its time, and the preparer sees a single signal
 * rather than having to reason about which of ours it should watch.
 */
function composePrepareSignal(
  parent: AbortSignal,
  timeoutMs: number
): { signal: AbortSignal; dispose: () => void } {
  const controller = new AbortController()
  if (parent.aborted) {
    controller.abort()
    return { signal: controller.signal, dispose: () => {} }
  }
  const onAbort = (): void => controller.abort()
  parent.addEventListener('abort', onAbort, { once: true })
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  if (typeof timer.unref === 'function') timer.unref()
  return {
    signal: controller.signal,
    dispose: () => {
      clearTimeout(timer)
      parent.removeEventListener('abort', onAbort)
    },
  }
}

function isPositiveInteger(value: number | undefined): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0
}

/** A thrown value, as one short line. Never the stack, which can carry a path. */
function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : 'a non-Error value'
}

function refuse(reason: AIImageRejectReason, detail: string): ImagePrepareOutcome {
  return { ok: false, reason, detail }
}
