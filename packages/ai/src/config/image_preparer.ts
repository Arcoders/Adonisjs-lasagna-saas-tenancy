/**
 * The host seam that turns a picture a user uploaded into a picture a model can
 * read: resize, re-encode, apply EXIF orientation, strip metadata.
 *
 * It is a contract and not an implementation because doing this well means
 * `sharp`, and `sharp` means a native dependency. This package has none and is
 * keeping it that way, the same way the crypto satellite consumes a sealer by
 * contract rather than by import. The host installs the library it already has
 * an opinion about, and the satellite keeps the parts that are bounds rather than
 * processing: is this really the format it claims to be, is it small enough, is
 * it big enough to be worth a call.
 *
 * Two rules the implementation has to get right, in this order, and they are
 * written here because getting them backwards is the number one cause of "the
 * OCR is bad" when the OCR is fine:
 *
 * 1. APPLY the EXIF orientation, then strip the metadata. A phone photo is
 *    routinely stored sideways with a flag saying which way is up, and a model
 *    that gets the pixels without the flag reads a rotated document.
 * 2. Strip the rest. Location, device, timestamps: a document scan carries a
 *    surprising amount that has nothing to do with the document, and the model
 *    has no use for any of it.
 *
 * The satellite requires the preparer to declare the dimensions of what it
 * returns, because the cost gate prices an image by area and cannot price one
 * whose area is a guess.
 */

/** The contract version this seam is at. A host declares it to opt into the compat check. */
export const IMAGE_PREPARER_CONTRACT_VERSION = 1

/** What the preparer is asked to do. A named-options object, so a field can be added later. */
export interface ImagePrepareRequest {
  /** The raw uploaded bytes, already inside the configured per-image byte bound. */
  readonly bytes: Uint8Array
  /** The media type the bytes were VERIFIED to be, by signature and not by file name. */
  readonly mediaType: string
  /**
   * The composed abort. It fires on the prepare deadline and when the request's
   * TENANT stops being servable, and the implementation must stop work and
   * release when it does: an image pipeline that keeps decoding after the
   * request is gone is how a box runs out of memory under a retry storm.
   *
   * M3 of `16-images.md`. This said "on client disconnect" and that was a
   * promise with no mechanism: `#prepareImages` runs in the `cost` stage of the
   * gate chain, so its parent is `liveness.signal`, and `TenantLivenessWatcher`
   * aborts on `TenantSuspended` and `TenantDeleted` and on nothing else. A
   * client hanging up does not reach this signal on the extraction rail, which
   * is also why the abort arm's refusal is `indeterminate` rather than the
   * caller's fault: the request was revoked, not abandoned.
   */
  readonly signal: AbortSignal
}

/** What the preparer hands back. Dimensions are required: an image with no area cannot be priced. */
export interface PreparedImage {
  readonly bytes: Uint8Array
  /** The media type of the RETURNED bytes, which a re-encode is free to change. */
  readonly mediaType: string
  readonly width: number
  readonly height: number
}

/**
 * The seam itself. Versioned and run with a deadline, like every host callback
 * this package executes, so a preparer that hangs fails the request rather than
 * holding a reservation open for the length of its TTL.
 */
export interface ImagePreparer {
  /**
   * The contract version this preparer was built against. Absent registers with
   * a one-time "unversioned" warning, never a failure.
   */
  readonly contractVersion?: number | undefined
  prepare(request: ImagePrepareRequest): Promise<PreparedImage>
}
