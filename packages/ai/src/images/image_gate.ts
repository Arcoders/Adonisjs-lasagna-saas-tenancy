/**
 * What the satellite checks about a picture before anything expensive happens.
 *
 * The division of labour with the host is deliberate. Resizing, re-encoding and
 * orientation are PROCESSING, they need a native library, and they belong to the
 * host's {@link ImagePreparer}. What lives here are BOUNDS: is this really the
 * format it says it is, is it small enough to hold, are there too many of them,
 * is it large enough to be worth a provider call. Bounds need no dependency and
 * must not be skippable, which is why they are here and not in the seam.
 *
 * Format is decided by the leading bytes and never by the file name.
 * `request.file({ extnames })` reads the name, and a name is whatever the client
 * typed; a `.png` holding a zip is a two-second forgery and there is no version
 * of "we checked the extension" that means anything. The signature table is
 * config-extensible rather than a closed constant, because image formats arrive
 * on the market's schedule (AVIF, JPEG XL, whatever is next) and a host should
 * not need a release of this library to accept one.
 *
 * Every function here is pure and total, and refusals come back as a value rather
 * than a throw. The caller decides the HTTP shape and emits the guard; a pure
 * module that threw would have to reach the Isthmus bus from inside code that
 * unit specs load bare.
 */
import { createHash } from 'node:crypto'
import type { AIVisionConfig, AIImageSignature } from '../config/define_config.js'
import {
  DEFAULT_AI_IMAGE_PREPARE_TIMEOUT_MS,
  DEFAULT_AI_MAX_IMAGES_PER_REQUEST,
  DEFAULT_AI_MAX_IMAGE_BYTES,
  DEFAULT_AI_MAX_IMAGE_BYTES_PER_REQUEST,
  DEFAULT_AI_MIN_IMAGE_LONG_EDGE_PX,
  MAX_AI_IMAGE_PREPARE_TIMEOUT_MS,
  MAX_AI_MAX_IMAGES_PER_REQUEST,
  MAX_AI_MAX_IMAGE_BYTES,
  MAX_AI_MAX_IMAGE_BYTES_PER_REQUEST,
  MAX_AI_MIN_IMAGE_LONG_EDGE_PX,
} from '../config/constants.js'

/**
 * The formats every current vision model reads, as byte signatures. Not a policy
 * about what a host may accept (that is `config.ai.vision.signatures` plus what
 * the model's catalog entry declares), just the table that ships so the common
 * case needs no configuration.
 *
 * WEBP is why a signature is a LIST of clauses rather than one prefix: it is a
 * RIFF container, so recognising it means checking `RIFF` at 0 and `WEBP` at 8,
 * and a table that could only express one prefix would have had to either miss
 * it or accept every RIFF file, including audio.
 */
export const BUILTIN_AI_IMAGE_SIGNATURES: readonly AIImageSignature[] = [
  { mediaType: 'image/png', match: [{ offset: 0, hex: '89504e470d0a1a0a' }] },
  { mediaType: 'image/jpeg', match: [{ offset: 0, hex: 'ffd8ff' }] },
  {
    mediaType: 'image/webp',
    match: [
      { offset: 0, hex: '52494646' },
      { offset: 8, hex: '57454250' },
    ],
  },
  { mediaType: 'image/gif', match: [{ offset: 0, hex: '474946383961' }] },
  { mediaType: 'image/gif', match: [{ offset: 0, hex: '474946383761' }] },
]

/**
 * Why an image was refused. Published OPEN: a host renders these, and a reason
 * added in a later version should reach an existing `default` branch rather than
 * a compile error.
 */
export type AIImageRejectReason =
  | 'unknown_format'
  | 'declared_mismatch'
  | 'image_too_large'
  | 'too_many_images'
  | 'request_bytes_exceeded'
  | 'below_min_resolution'
  | 'dimensions_missing'
  | 'dimensions_unreadable'
  // The caller went away while the preparer was running. ITS OWN MEMBER, because
  // `preparer_failed` was the answer for this and a preparer that was working fine
  // then read as the failing one on every counter a host keeps.
  | 'request_aborted'
  | 'preparer_timeout'
  | 'preparer_failed'
  | 'preparer_returned_junk'
  | 'preparer_exceeded_bound'
  | (string & {})

/** The verdict on one image. A discriminated union, never an object with an optional error. */
export type AIImageAdmission =
  | { readonly ok: true; readonly mediaType: string }
  | { readonly ok: false; readonly reason: AIImageRejectReason; readonly detail: string }

/** The resolved, clamped vision bounds. See {@link resolveVisionSettings}. */
export interface VisionSettings {
  readonly enabled: boolean
  readonly maxImageBytes: number
  readonly maxImagesPerRequest: number
  readonly maxImageBytesPerRequest: number
  readonly minImageLongEdgePx: number
  readonly prepareTimeoutMs: number
  readonly signatures: readonly AIImageSignature[]
  /** The model ids the host declared can see. Empty means none, and none is the default. */
  readonly models: ReadonlySet<string>
}

/**
 * Fold `config.ai.vision` into resolved bounds. Absent means the whole rail is
 * off and an image is refused, which is the fail-closed default: a host that has
 * not thought about pictures has not decided how big one may be either.
 *
 * Every bound is clamped toward strictness. Boot validation refuses an
 * out-of-range value first; this is what holds if it ever does not, and the
 * direction is the same in both layers.
 */
export function resolveVisionSettings(vision: AIVisionConfig | undefined): VisionSettings {
  const hostSignatures = vision?.signatures ?? []
  return {
    enabled: vision !== undefined,
    maxImageBytes: clamp(vision?.maxImageBytes, DEFAULT_AI_MAX_IMAGE_BYTES, MAX_AI_MAX_IMAGE_BYTES),
    maxImagesPerRequest: clamp(
      vision?.maxImagesPerRequest,
      DEFAULT_AI_MAX_IMAGES_PER_REQUEST,
      MAX_AI_MAX_IMAGES_PER_REQUEST
    ),
    maxImageBytesPerRequest: clamp(
      vision?.maxImageBytesPerRequest,
      DEFAULT_AI_MAX_IMAGE_BYTES_PER_REQUEST,
      MAX_AI_MAX_IMAGE_BYTES_PER_REQUEST
    ),
    minImageLongEdgePx: clamp(
      vision?.minImageLongEdgePx,
      DEFAULT_AI_MIN_IMAGE_LONG_EDGE_PX,
      MAX_AI_MIN_IMAGE_LONG_EDGE_PX
    ),
    prepareTimeoutMs: clamp(
      vision?.prepareTimeoutMs,
      DEFAULT_AI_IMAGE_PREPARE_TIMEOUT_MS,
      MAX_AI_IMAGE_PREPARE_TIMEOUT_MS
    ),
    // Host signatures come FIRST, so a host can accept a format the built-in
    // table would otherwise not recognise, and can pin its own answer for one it
    // recognises differently. It cannot remove a built-in: the model's catalog
    // entry is what decides which formats are actually allowed through.
    signatures: [...hostSignatures, ...BUILTIN_AI_IMAGE_SIGNATURES],
    models: new Set(vision?.models ?? []),
  }
}

function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return fallback
  return Math.min(value, ceiling)
}

/**
 * Why a request carrying images was refused before a single byte was inspected.
 * Open, like {@link AIImageRejectReason}, so a reason added later reaches a
 * host's `default` branch rather than a compile error.
 */
export type AIVisionRefusal =
  | 'vision_disabled'
  | 'provider_cannot_serialize'
  | 'model_cannot_see'
  | (string & {})

/** The verdict on whether this request may carry pictures at all. */
export type AIVisionAdmission =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: AIVisionRefusal; readonly detail: string }

/**
 * Decide whether a request carrying images may be sent to this model.
 *
 * Three declarations have to agree, and they are three because they answer
 * different questions. The rail (`config.ai.vision`) is the operator saying this
 * deployment accepts pictures at all. The provider capability is the ADAPTER's
 * ceiling: whether the code in this package knows how to put an image on that
 * dialect's wire. The model list is the host saying which specific models can
 * read one, which is the only one of the three that changes every time a vendor
 * publishes something.
 *
 * Conflating them is the bug this shape exists to prevent. Vision is not a
 * property of the vendor: Anthropic serves models that see and models that do
 * not, and a self-hosted OpenAI-compatible endpoint serves whatever was loaded
 * onto it. Treating "the adapter can serialize images" as "this model can read
 * them" sends a picture to a text model, which does not fail. It answers, off
 * the words around the picture, and an invented answer that looks like a reading
 * is worse than a refusal.
 *
 * A request with no images is admitted whatever any of the three say, so the
 * text path is byte-for-byte what it was before vision existed.
 *
 * The third declaration has two possible homes and exactly one is in force. A
 * deployment with a model catalog says it there, as a `vision` capability, and the
 * router has already refused every model without one by the time this runs; one
 * without a catalog says it in `config.ai.vision.models`, which is the pre-catalog
 * form of the same sentence. Declaring both aborts the boot, so `modelCanSee` is
 * never a second opinion about the same fact: it is the caller naming which of the
 * two declarations answered.
 */
export function admitVisionRequest(options: {
  readonly imageCount: number
  readonly provider: string
  /** The adapter's declared ceiling (`capabilities.vision`). Absent is a no. */
  readonly providerVision: boolean | undefined
  /** The model that will actually be dialed, resolved default included. */
  readonly model: string
  readonly settings: VisionSettings
  /**
   * Whether this model is declared able to read a picture, when something other
   * than `settings.models` decided it. Absent falls back to that list, which is
   * every caller that has no catalog.
   */
  readonly modelCanSee?: boolean | undefined
}): AIVisionAdmission {
  const { imageCount, provider, providerVision, model, settings } = options
  const modelCanSee = options.modelCanSee ?? settings.models.has(model)
  if (imageCount <= 0) return { ok: true }

  if (!settings.enabled) {
    return {
      ok: false,
      reason: 'vision_disabled',
      detail:
        'this deployment accepts no images: config.ai.vision is not set, so no bound on ' +
        'what a picture may cost has been chosen either',
    }
  }
  if (providerVision !== true) {
    return {
      ok: false,
      reason: 'provider_cannot_serialize',
      detail: `the ${provider} adapter does not declare it can serialize images`,
    }
  }
  if (!modelCanSee) {
    return {
      ok: false,
      reason: 'model_cannot_see',
      detail:
        `${model || '(no model named, and the provider declares no default)'} is not declared ` +
        'able to read an image: give it the `vision` capability in the model catalog, or list ' +
        'it in config.ai.vision.models when this deployment has no catalog',
    }
  }
  return { ok: true }
}

/**
 * The media type these bytes actually are, by signature, or null when no entry
 * in the table matches.
 *
 * Null is a refusal rather than "probably fine". A file the satellite cannot
 * identify is a file whose size it cannot reason about and whose content the
 * provider will interpret however it likes, and the whole reason for reading the
 * leading bytes is that the client's own label carries no weight.
 */
export function matchImageSignature(
  bytes: Uint8Array,
  signatures: readonly AIImageSignature[]
): string | null {
  for (const signature of signatures) {
    if (signature.match.length === 0) continue
    let matched = true
    for (const clause of signature.match) {
      if (!matchesClauseAt(bytes, clause.offset, clause.hex)) {
        matched = false
        break
      }
    }
    if (matched) return signature.mediaType
  }
  return null
}

function matchesClauseAt(bytes: Uint8Array, offset: number, hex: string): boolean {
  const clean = hex.replace(/\s+/g, '').toLowerCase()
  if (clean.length === 0 || clean.length % 2 !== 0) return false
  const start = Number.isInteger(offset) && offset >= 0 ? offset : 0
  const length = clean.length / 2
  if (bytes.length < start + length) return false
  for (let i = 0; i < length; i++) {
    const expected = Number.parseInt(clean.slice(i * 2, i * 2 + 2), 16)
    if (!Number.isInteger(expected)) return false
    if (bytes[start + i] !== expected) return false
  }
  return true
}

/**
 * Admit one uploaded image: it is small enough, its bytes are a format we can
 * name, and that format is the one the client declared.
 *
 * The declared type is checked against the bytes rather than trusted or ignored.
 * Trusting it lets a client hand a provider something other than it said;
 * ignoring it silently rewrites what the client asked for, and a client whose
 * PNG quietly became a GIF has a bug it can never see.
 */
export function admitImageBytes(options: {
  readonly bytes: Uint8Array
  readonly declaredMediaType: string
  readonly settings: VisionSettings
}): AIImageAdmission {
  const { bytes, declaredMediaType, settings } = options

  if (bytes.length > settings.maxImageBytes) {
    return reject(
      'image_too_large',
      `an image of ${bytes.length} bytes exceeds the ${settings.maxImageBytes}-byte per-image bound`
    )
  }

  const actual = matchImageSignature(bytes, settings.signatures)
  if (actual === null) {
    return reject(
      'unknown_format',
      'the leading bytes match no known image format; the file name is not consulted'
    )
  }
  if (declaredMediaType.length > 0 && declaredMediaType.toLowerCase() !== actual) {
    return reject(
      'declared_mismatch',
      `the bytes are ${actual} but the request declared ${declaredMediaType.toLowerCase()}`
    )
  }
  return { ok: true, mediaType: actual }
}

/**
 * Admit the request's images as a SET: how many, and how many bytes in total.
 *
 * Both, because neither alone is enough. A per-image bound with no count bound
 * admits twenty images each just under it; a count bound with no total admits
 * four of the largest allowed. Checked before any of them is prepared or
 * encoded, so a refusal costs no work.
 */
export function admitImageSet(options: {
  readonly byteLengths: readonly number[]
  readonly settings: VisionSettings
}): AIImageAdmission {
  const { byteLengths, settings } = options
  if (byteLengths.length > settings.maxImagesPerRequest) {
    return reject(
      'too_many_images',
      `${byteLengths.length} images exceeds the per-request limit of ${settings.maxImagesPerRequest}`
    )
  }
  const total = byteLengths.reduce((sum, length) => sum + Math.max(0, length), 0)
  if (total > settings.maxImageBytesPerRequest) {
    return reject(
      'request_bytes_exceeded',
      `${total} image bytes exceeds the per-request budget of ${settings.maxImageBytesPerRequest}`
    )
  }
  return { ok: true, mediaType: '' }
}

/**
 * Admit a PREPARED image's geometry: it declares dimensions, and it is big
 * enough to be worth a call.
 *
 * The resolution floor runs BEFORE the provider is dialed rather than after,
 * which is the whole value of having one. A 200-pixel photo of a document does
 * not contain the text; sending it buys a fluent answer read off nothing, which
 * is worse than an error because it looks like an answer.
 */
export function admitPreparedImage(options: {
  readonly width: number
  readonly height: number
  readonly settings: VisionSettings
}): AIImageAdmission {
  const { width, height, settings } = options
  if (!isPositiveInteger(width) || !isPositiveInteger(height)) {
    return reject(
      'dimensions_missing',
      'the prepared image declared no usable width and height, so it cannot be priced by area'
    )
  }
  const longEdge = Math.max(width, height)
  if (longEdge < settings.minImageLongEdgePx) {
    return reject(
      'below_min_resolution',
      `a long edge of ${longEdge}px is below the ${settings.minImageLongEdgePx}px minimum, ` +
        'so the call would spend money on an image too small to read'
    )
  }
  return { ok: true, mediaType: '' }
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0
}

function reject(reason: AIImageRejectReason, detail: string): AIImageAdmission {
  return { ok: false, reason, detail }
}

/** The width and height of an image, in pixels. */
export interface ImageDimensions {
  readonly width: number
  readonly height: number
}

/**
 * The dimensions an image declares in its own header, or null for one this table
 * cannot measure.
 *
 * This is what makes the no-preparer path work at all. The cost gate prices an
 * image by area and answers Infinity when it has no area, so an image nobody
 * measured is an image nobody can pay for, and a host that has not installed
 * `sharp` would otherwise be unable to send a picture at all. A registered
 * preparer declares its own dimensions and those win, because a re-encode is free
 * to change them.
 *
 * Reading a header is not decoding. Every branch below reads a fixed handful of
 * bytes at a known offset and answers null the moment the buffer is shorter than
 * the field it wants, so a truncated or hostile file costs a bounds check rather
 * than a decoder. A format outside this table is not a failure here: it is a
 * format whose dimensions a preparer has to declare.
 */
export function readImageDimensions(bytes: Uint8Array, mediaType: string): ImageDimensions | null {
  switch (mediaType.toLowerCase()) {
    case 'image/png':
      return pngDimensions(bytes)
    case 'image/jpeg':
      return jpegDimensions(bytes)
    case 'image/gif':
      return gifDimensions(bytes)
    case 'image/webp':
      return webpDimensions(bytes)
    default:
      return null
  }
}

/** PNG puts IHDR first by specification, so width and height are at fixed offsets. */
function pngDimensions(bytes: Uint8Array): ImageDimensions | null {
  if (readAscii(bytes, 12, 4) !== 'IHDR') return null
  return dimensionsOf(readU32BE(bytes, 16), readU32BE(bytes, 20))
}

/** GIF carries the logical screen size right after the signature, little-endian. */
function gifDimensions(bytes: Uint8Array): ImageDimensions | null {
  return dimensionsOf(readU16LE(bytes, 6), readU16LE(bytes, 8))
}

/**
 * JPEG has no fixed offset: the frame header sits behind however much EXIF, ICC
 * and thumbnail the camera wrote, which for a phone photograph is routinely
 * several kilobytes. So the segment chain is walked to the first frame header,
 * which is the only place the size is stated.
 */
function jpegDimensions(bytes: Uint8Array): ImageDimensions | null {
  let offset = 2
  while (offset + 1 < bytes.length) {
    if (bytes[offset] !== 0xff) return null
    // A padded stream repeats 0xff ahead of the marker byte, so skip the run.
    let marker = bytes[offset + 1]
    while (marker === 0xff && offset + 2 < bytes.length) {
      offset += 1
      marker = bytes[offset + 1]
    }
    if (marker === undefined) return null
    // Standalone markers carry no length: restart intervals, the start of image,
    // the end of it, and the temporary marker.
    if ((marker >= 0xd0 && marker <= 0xd9) || marker === 0x01) {
      offset += 2
      continue
    }
    // The scan starts the entropy-coded data, and the size was stated before it
    // or it is not going to be.
    if (marker === 0xda) return null
    const length = readU16BE(bytes, offset + 2)
    if (length === null || length < 2) return null
    if (isStartOfFrame(marker)) {
      // length(2), sample precision(1), then height and width, in that order.
      return dimensionsOf(readU16BE(bytes, offset + 7), readU16BE(bytes, offset + 5))
    }
    offset += 2 + length
  }
  return null
}

/** SOF0 through SOF15, minus the three markers that share the range and are not frames. */
function isStartOfFrame(marker: number): boolean {
  if (marker < 0xc0 || marker > 0xcf) return false
  return marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc
}

/**
 * WEBP is a RIFF container with three encodings, and each states its size
 * differently. The extended form is the one a phone writes when the picture has
 * EXIF, so all three matter rather than just the simple one.
 */
function webpDimensions(bytes: Uint8Array): ImageDimensions | null {
  switch (readAscii(bytes, 12, 4)) {
    case 'VP8 ': {
      // The 3-byte start code guards against reading a frame tag as a size.
      if (readU24BE(bytes, 23) !== 0x9d012a) return null
      const width = readU16LE(bytes, 26)
      const height = readU16LE(bytes, 28)
      if (width === null || height === null) return null
      return dimensionsOf(width & 0x3fff, height & 0x3fff)
    }
    case 'VP8L': {
      if (bytes[20] !== 0x2f) return null
      const packed = readU32LE(bytes, 21)
      if (packed === null) return null
      // Both sizes are stored one less than they are, in 14 bits each.
      return dimensionsOf((packed & 0x3fff) + 1, ((packed >>> 14) & 0x3fff) + 1)
    }
    case 'VP8X': {
      const width = readU24LE(bytes, 24)
      const height = readU24LE(bytes, 27)
      if (width === null || height === null) return null
      return dimensionsOf(width + 1, height + 1)
    }
    default:
      return null
  }
}

function dimensionsOf(width: number | null, height: number | null): ImageDimensions | null {
  if (width === null || height === null) return null
  if (!isPositiveInteger(width) || !isPositiveInteger(height)) return null
  return { width, height }
}

function readAscii(bytes: Uint8Array, offset: number, length: number): string | null {
  if (bytes.length < offset + length) return null
  let out = ''
  for (let i = 0; i < length; i++) out += String.fromCharCode(bytes[offset + i]!)
  return out
}

function readBytes(bytes: Uint8Array, offset: number, length: number): number[] | null {
  if (offset < 0 || bytes.length < offset + length) return null
  const out: number[] = []
  for (let i = 0; i < length; i++) out.push(bytes[offset + i]!)
  return out
}

function readU16BE(bytes: Uint8Array, offset: number): number | null {
  const b = readBytes(bytes, offset, 2)
  return b === null ? null : (b[0]! << 8) | b[1]!
}

function readU16LE(bytes: Uint8Array, offset: number): number | null {
  const b = readBytes(bytes, offset, 2)
  return b === null ? null : (b[1]! << 8) | b[0]!
}

function readU24BE(bytes: Uint8Array, offset: number): number | null {
  const b = readBytes(bytes, offset, 3)
  return b === null ? null : (b[0]! << 16) | (b[1]! << 8) | b[2]!
}

function readU24LE(bytes: Uint8Array, offset: number): number | null {
  const b = readBytes(bytes, offset, 3)
  return b === null ? null : (b[2]! << 16) | (b[1]! << 8) | b[0]!
}

function readU32BE(bytes: Uint8Array, offset: number): number | null {
  const b = readBytes(bytes, offset, 4)
  // Unsigned: a PNG width with the high bit set would read negative shifted.
  return b === null ? null : b[0]! * 0x1000000 + ((b[1]! << 16) | (b[2]! << 8) | b[3]!)
}

function readU32LE(bytes: Uint8Array, offset: number): number | null {
  const b = readBytes(bytes, offset, 4)
  return b === null ? null : b[3]! * 0x1000000 + ((b[2]! << 16) | (b[1]! << 8) | b[0]!)
}

/**
 * A content hash of the prepared bytes, for dedup and for the audit trail. The
 * digest is what the trail records about an image, together with its media type
 * and dimensions, so an auditor can say the same picture came back twice without
 * the audit chain becoming a place tenant documents are stored.
 */
export function imageDigest(bytes: Uint8Array): string {
  return `sha256:${createHash('sha256').update(bytes).digest('hex')}`
}
