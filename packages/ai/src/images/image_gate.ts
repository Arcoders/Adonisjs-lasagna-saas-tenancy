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
// Type-only, so no runtime edge is added: `AI_MODULE_GRAPH` already gives `images` a `runtime`
// edge, and the layering walker skips `import type` by construction because counting it would
// make the manifest declare every annotation.
import type { AIErrorCode } from '../runtime/ai_exception.js'
import {
  AI_IMAGE_METADATA_MAX_CHUNKS,
  AI_IMAGE_METADATA_SCAN_MAX_BYTES,
  type BUILTIN_AI_IMAGE_MEDIA_TYPES,
  DEFAULT_AI_IMAGE_PREPARE_TIMEOUT_MS,
  DEFAULT_AI_MAX_IMAGES_PER_REQUEST,
  DEFAULT_AI_MAX_IMAGE_BYTES,
  DEFAULT_AI_MAX_IMAGE_BYTES_PER_REQUEST,
  DEFAULT_AI_MAX_IMAGE_PIXELS,
  DEFAULT_AI_MAX_IMAGE_PIXELS_PER_REQUEST,
  DEFAULT_AI_MIN_IMAGE_LONG_EDGE_PX,
  MAX_AI_IMAGE_PREPARE_TIMEOUT_MS,
  MAX_AI_MAX_IMAGES_PER_REQUEST,
  MAX_AI_MAX_IMAGE_BYTES,
  MAX_AI_MAX_IMAGE_BYTES_PER_REQUEST,
  MAX_AI_MAX_IMAGE_PIXELS,
  MAX_AI_MAX_IMAGE_PIXELS_PER_REQUEST,
  MAX_AI_MIN_IMAGE_LONG_EDGE_PX,
} from '../config/constants.js'
import type { AIImagePart } from '../config/ai_provider_contract.js'
import { isWholeByteHexClause } from '../config/image_signature_shape.js'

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
 * Every reason this rail can refuse an image, as a closed array.
 *
 * M3's carrier, and the array rather than the union is the whole mechanism: the two maps below are
 * `Record`s keyed on `(typeof AI_IMAGE_REJECT_CODES)[number]`, so a member added here with no fault
 * does not typecheck. **The key is the closed twin and never the published open union**, which is
 * the trap that broke the first draft of this invariant: indexing a closed `Record` with a value
 * widened by `(string & {})` is an error rather than a lookup, so the published type stays open and
 * the two internal `reason` fields narrow to this.
 *
 * `request_pixels_exceeded` and `above_max_resolution` have no producer until M1 lands, and
 * `preparer_geometry_mismatch` none until M2, which is this rail's fix order rather than an
 * oversight. The order exists for exactly that: born onto the open union with their fault still
 * decided per throw site, two of the three would have been billed to the caller by the omission in
 * the disjunction this change deletes, which is the defect happening again inside the fix for it.
 */
export const AI_IMAGE_REJECT_CODES = [
  'unknown_format',
  'declared_mismatch',
  'image_too_large',
  'too_many_images',
  'request_bytes_exceeded',
  'request_pixels_exceeded',
  'below_min_resolution',
  'above_max_resolution',
  'dimensions_missing',
  'dimensions_unreadable',
  // The caller went away while the preparer was running. ITS OWN MEMBER, because
  // `preparer_failed` was the answer for this and a preparer that was working fine
  // then read as the failing one on every counter a host keeps.
  'request_aborted',
  'preparer_timeout',
  'preparer_failed',
  'preparer_returned_junk',
  'preparer_exceeded_bound',
  'preparer_geometry_mismatch',
  'preparer_declared_no_dimensions',
  // K3 (D12-I3). A host preparer that returned an image still carrying its metadata, which is a
  // preparer violating its own contract: `ImagePreparer`'s whole reason for existing is
  // orientation and stripping, so one that strips nothing has claimed something it did not do.
  'preparer_returned_metadata',
] as const

/** One member of {@link AI_IMAGE_REJECT_CODES}. The key of the fault map, and never the open union. */
export type AIImageRejectCode = (typeof AI_IMAGE_REJECT_CODES)[number]

/**
 * Why an image was refused. Published OPEN: a host renders these, and a reason
 * added in a later version should reach an existing `default` branch rather than
 * a compile error.
 */
export type AIImageRejectReason = AIImageRejectCode | (string & {})

/**
 * Whose mistake a refusal is. Three members, because the rail has three answers and not two.
 *
 * `indeterminate` is the member the hand-rolled disjunction had no room for, and it is why this is
 * a vocabulary rather than a boolean: the request was abandoned, so nobody made a mistake, and
 * both of the other two answers are a false accusation. Folding it into the host seam tells a
 * suspended tenant to back off and retry while naming a preparer that was working fine; folding it
 * into the caller blames a client that is still sitting there.
 */
export type ImageFault = 'caller' | 'host_seam' | 'indeterminate'

/**
 * Whose mistake each refusal is, total over the vocabulary by construction.
 *
 * **Fault is a property of the refusal value, decided here at the vocabulary's owner, and never a
 * decision at a throw site.** It used to be an inline `||` chain of four `preparer_*` codes 674
 * lines away in the extraction controller, which was short by one member in one direction
 * (`dimensions_missing`, reachable from the host preparer and billed to the caller) and over-broad
 * by one in the other (`preparer_failed` absorbing an abandoned request). A per-claim fix produces
 * two patches to the same six lines; this is the one decision underneath both.
 *
 * `dimensions_missing` SPLITS BY ORIGIN and that split is the repair rather than a tidy-up. The
 * upload path keeps it, where an unmeasurable prepared image really is the caller's picture; the
 * preparer path emits `preparer_declared_no_dimensions`, because `PreparedImage`'s own docblock
 * requires width and height and a host that omits them has violated a contract the caller cannot
 * see.
 *
 * This file performs the same pattern `CODE_BY_ABORT` already performs in the extraction
 * controller, so M3 is an application and not an insight. What is new is that the application
 * lands at the OWNER: both maps live beside the vocabulary rather than beside one of its consumers,
 * which is what makes them reachable from the chat rail and from the rail nobody has written yet.
 */
export const IMAGE_FAULT: Record<AIImageRejectCode, ImageFault> = {
  unknown_format: 'caller',
  declared_mismatch: 'caller',
  image_too_large: 'caller',
  too_many_images: 'caller',
  request_bytes_exceeded: 'caller',
  request_pixels_exceeded: 'caller',
  below_min_resolution: 'caller',
  above_max_resolution: 'caller',
  dimensions_missing: 'caller',
  dimensions_unreadable: 'caller',
  request_aborted: 'indeterminate',
  preparer_timeout: 'host_seam',
  preparer_failed: 'host_seam',
  preparer_returned_junk: 'host_seam',
  preparer_exceeded_bound: 'host_seam',
  preparer_geometry_mismatch: 'host_seam',
  preparer_declared_no_dimensions: 'host_seam',
  preparer_returned_metadata: 'host_seam',
}

/**
 * The HTTP-bearing code each fault answers with, total over {@link ImageFault}.
 *
 * `indeterminate` is `request_aborted` AND NOT `tenant_scope_mismatch`, which is what
 * `16-images.md` names and what its own fix order calls D3's decision. **Measured against the
 * tree, D3 decided the opposite and said so by name.** `CODE_BY_REFERENCE_FAILURE`,
 * `CODE_BY_PREDICATE_FAILURE` and `CODE_BY_TERMINAL` all map `caller_aborted` to
 * `request_aborted`, and two of the three carry the argument verbatim: `tenant_scope_mismatch` is a
 * 500 documented as an internal invariant and never a client fault, so answering an abandoned
 * request with it raises an incident about this package. Taking a third answer to a question D3
 * already answered in three places is the second-answer shape the fix order's own dependency on D3
 * exists to prevent.
 *
 * `host_seam` keeps `image_prepare_failed`, a 503 classified retryable, which is correct for the
 * seam and was the whole problem when `indeterminate` shared it.
 */
export const CODE_BY_IMAGE_FAULT: Record<ImageFault, AIErrorCode> = {
  caller: 'invalid_request',
  host_seam: 'image_prepare_failed',
  indeterminate: 'request_aborted',
}

/**
 * A refusal that knows whose mistake it is. **A refusal cannot exist without a fault**, because
 * the two minters in this rail are the only producers and both stamp it from {@link IMAGE_FAULT}.
 */
export interface AIImageRefusal {
  readonly reason: AIImageRejectCode
  readonly detail: string
  readonly fault: ImageFault
}

/** The verdict on one image. A discriminated union, never an object with an optional error. */
export type AIImageAdmission =
  | { readonly ok: true; readonly mediaType: string }
  | ({ readonly ok: false } & AIImageRefusal)

/**
 * What this package can say about an image's embedded metadata.
 *
 * THREE STATES AND NOT A BOOLEAN, which is `conformance.ts:451` stated exactly: the shipped check
 * returned an empty problem list both for an image it had verified as clean and for one whose
 * format it could not read, so "I did not look" and "I looked and it was clean" were one value.
 * `'undecidable'` is the member that separates them.
 */
export type MetadataState = 'stripped' | 'present' | 'undecidable'

/**
 * A metadata verdict, which only {@link readImageMetadataVerdict} can produce.
 *
 * NOMINAL BY A PRIVATE FIELD rather than by a `declare const` symbol, which is what the rest of
 * this file uses for `ADMITTED_IMAGE` and is the wrong answer here. A symbol brand needs a CAST at
 * the mint, and a mint that writes the key instead throws `ReferenceError` behind a clean
 * typecheck, which has happened twice in this package. A class with a `#private` field gets the
 * same nominality with no cast at all, which is the conclusion `token_ledger.ts` reached for R1.
 *
 * The point of it is the arrangement one module over: `metadata: { state: 'stripped' }` written by
 * hand at the extract controller does not typecheck, so an image cannot arrive at the admission
 * carrying a verdict nobody took.
 */
class MintedMetadataVerdict {
  readonly #state: MetadataState

  constructor(state: MetadataState) {
    this.#state = state
  }

  /** What the reader found. */
  get state(): MetadataState {
    return this.#state
  }
}

/** A metadata verdict. See {@link readImageMetadataVerdict}, which is the sole mint. */
export type MetadataVerdict = MintedMetadataVerdict

/** One format's metadata reader. Total over {@link BUILTIN_AI_IMAGE_MEDIA_TYPES}. */
type MetadataReader = (bytes: Uint8Array) => MetadataState

/**
 * Per format, and a format added to the closed array above with no reader does not compile.
 *
 * GIF IS `'undecidable'` ON PURPOSE AND NOT BY OMISSION. Its comment extensions can carry whatever
 * an encoder wrote, there is no standard block to look for, and a reader that answered
 * `'stripped'` because it recognised the signature would be the worst of the three answers: a
 * claim this package cannot support about an upload it is about to send to a vendor.
 */
const METADATA_READERS: Record<(typeof BUILTIN_AI_IMAGE_MEDIA_TYPES)[number], MetadataReader> = {
  'image/jpeg': jpegMetadata,
  'image/png': pngMetadata,
  'image/webp': webpMetadata,
  'image/gif': () => 'undecidable',
}

/**
 * Read what metadata an image carries, bounded twice.
 *
 * The media type is the one the SIGNATURE proved, never the one a client or a preparer declared,
 * because the declaration is checked against the leading bytes two functions up and a reader
 * dispatched on a declared string would read a PNG as a JPEG for anybody who asked it to.
 *
 * TWO BOUNDS AND NOT ONE, which is the half worth stating: a chunk walk over hostile bytes needs a
 * COUNT ceiling as well as an offset ceiling, because a file of ten thousand zero-length chunks
 * spins happily under the byte ceiling alone. Both are named constants.
 */
export function readImageMetadataVerdict(bytes: Uint8Array, mediaType: string): MetadataVerdict {
  const key = mediaType.toLowerCase()
  const reader = Object.hasOwn(METADATA_READERS, key)
    ? METADATA_READERS[key as (typeof BUILTIN_AI_IMAGE_MEDIA_TYPES)[number]]
    : undefined
  return new MintedMetadataVerdict(reader === undefined ? 'undecidable' : reader(bytes))
}

/**
 * What to do about an image carrying what it carries.
 *
 * TWO MEMBERS WHERE K3 IMPLIES THREE, and the third would have had no reader. The invariant
 * describes "refused", "counted and shipped" and "ships", and the counting turned out to be
 * unconditional: `ai_image_metadata_total` has to PARTITION the images this package admits for its
 * ratios to mean anything, so every state is counted and the caller drives the counter off the
 * STATE rather than off this. A `count_and_ship` member distinct from `ship` would be a
 * distinction nothing reads, which is the shape this bundle is named after.
 */
export type MetadataDecision = 'admit' | 'refuse'

/**
 * The posture, total over {@link MetadataState}, and ASYMMETRIC by the user's decision.
 *
 * FAIL-CLOSED ONLY WHERE A CLAIM WAS MADE. A host-prepared image carrying metadata is a preparer
 * violating its own contract and is refused. A no-preparer image is recorded and shipped, because
 * the deployment made no stripping claim and this package cannot strip for it: refusing there would
 * fail every EXIF-bearing phone JPEG, which is the exact upload `image_prepare.ts` documents the
 * no-preparer path as existing to serve. That break was in K3's first draft mechanism and not in
 * its open decisions, and the material to avoid it was already in the tree: `preparedByHost` exists
 * precisely to record that an image was sent unrotated and unstripped.
 *
 * `'undecidable'` is counted and shipped in BOTH populations, because a format this package cannot
 * read is not a preparer's fault.
 */
const METADATA_POSTURE: Record<MetadataState, (preparedByHost: boolean) => MetadataDecision> = {
  stripped: () => 'admit',
  present: (preparedByHost) => (preparedByHost ? 'refuse' : 'admit'),
  undecidable: () => 'admit',
}

/**
 * Apply the posture. The verdict is CONSUMED here rather than merely carried, which matters
 * because a brand forces a shape and never a behaviour.
 */
export function decideMetadata(
  verdict: MetadataVerdict,
  preparedByHost: boolean
): MetadataDecision {
  return METADATA_POSTURE[verdict.state](preparedByHost)
}

/** The resolved, clamped vision bounds. See {@link resolveVisionSettings}. */
export interface VisionSettings {
  readonly enabled: boolean
  readonly maxImageBytes: number
  readonly maxImagesPerRequest: number
  readonly maxImageBytesPerRequest: number
  /** M1's per-image pixel ceiling. The dimension nothing in this package used to ask about. */
  readonly maxImagePixels: number
  /** M1's per-request pixel ceiling, which is the dimension the price is summed over. */
  readonly maxImagePixelsPerRequest: number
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
    maxImagePixels: clamp(
      vision?.maxImagePixels,
      DEFAULT_AI_MAX_IMAGE_PIXELS,
      MAX_AI_MAX_IMAGE_PIXELS
    ),
    maxImagePixelsPerRequest: clamp(
      vision?.maxImagePixelsPerRequest,
      DEFAULT_AI_MAX_IMAGE_PIXELS_PER_REQUEST,
      MAX_AI_MAX_IMAGE_PIXELS_PER_REQUEST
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
  // B1: the admission question has ONE decider now, in `config/image_signature_shape.ts`, because
  // this function and the boot validator were each answering it and disagreed. `hex: '  '` passed
  // the validator's regex, survived its even-length test because zero is even, and was refused
  // here, so a host's signature booted clean and could never fire.
  if (!isWholeByteHexClause(hex)) return false
  const clean = hex.replace(/\s+/g, '').toLowerCase()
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
 * The brand. A `unique symbol` this module declares and does NOT export, so no other module can
 * write the type's key down and therefore none can build a value of it with an object literal.
 * {@link admitPreparedPart} is the sole mint.
 *
 * Same arrangement as `FenceCrossed` in `guards/ai_guard_audit.ts` and `AiIdempotencyScope` in the
 * async rail, and the one hole all three have is identical: a cast. That is what
 * `check-ai-image-single-admission.mjs` is for.
 */
declare const ADMITTED_IMAGE: unique symbol

/**
 * An image's billable geometry, provably admitted.
 *
 * TWO TYPES RATHER THAN ONE, AND THIS IS THE SMALLER, which is a divergence from M1 as written and
 * the reason is `cost_gate.ts`'s own. M1 says `CostImage` is deleted and the cost inputs become
 * `readonly AdmittedImagePart[]`. `CostImage`'s docblock says it is "deliberately not an
 * `AIContentPart`: the estimator needs two numbers and must never be able to reach the bytes", and
 * `16-images.md`'s own honesty bound cites that rule as what blocks a different row. Handing the
 * estimator a part would have deleted a documented property to satisfy a sentence about the brand,
 * so the brand is split: the ESTIMATOR takes this, two numbers that only the admission can
 * produce, and an {@link AdmittedImagePart} is assignable to it structurally. Both halves of M1's
 * title hold, "a provider payload or a price only as a value the admission minted", and the
 * estimator still cannot reach a byte.
 */
export interface AdmittedImageGeometry {
  readonly width: number
  readonly height: number
  readonly [ADMITTED_IMAGE]: 'admitted'
}

/**
 * An image part that passed the admission, on both dimensions and at both levels.
 *
 * **THE CARRIER IS THE PART, SO THE BOUND GOES ON THE PART**, which is the review's correction to
 * the first draft and the reason this reaches a rail nobody has named. That draft branded the cost
 * gate's INPUT, on a control grep that reported one consumer where the tree has two, so the bound
 * reached the rail that was seen and not `ai_chat_controller.ts`'s, which calls
 * `requestImageParts` and no admission at all. The reviewer's own repair, making
 * `CostGateInput.images` non-optional, does not close it either: `images: []` is assignable to any
 * readonly array, so the compile error is discharged by an empty literal rather than a deleted
 * line, and requiring the field forces that literal onto four text-only callers.
 *
 * What travels is an image part, so the brand hangs off `aiMessage()`, the constructor this package
 * already made sole and already scans with `check-ai-invariant-14.mjs`.
 */
export interface AdmittedImagePart extends AIImagePart, AdmittedImageGeometry {}

/** What {@link admitPreparedPart} answers: the branded part, or a refusal that knows its fault. */
export type AdmittedPartVerdict =
  | { readonly ok: true; readonly part: AdmittedImagePart }
  | ({ readonly ok: false } & AIImageRefusal)

/**
 * Admit one prepared image as a message part: both dimensions, at both levels, in one pass.
 *
 * ONE DECISION AND SEVEN CLAUSES, replacing `admitImageSet` and `admitPreparedImage` and the two
 * siblings nobody had filed. It checks per-image bytes, per-image pixels, the long-edge floor, the
 * dimensions-present arm, the running byte total, the running pixel total and the count, and it
 * returns the only value in this package that can become a provider payload or a price.
 *
 * `sofar` is what THIS REQUEST has already admitted, so the two totals are RUNNING rather than
 * taken after the loop. That position is the whole point and it is what the byte bound did not
 * have: `admitImageSet` could only execute once every buffer was already resident, so peak memory
 * was the count bound times the per-image bound whatever the per-request budget said. Now the
 * crossing image is refused as it arrives, and peak resident bytes become
 * `maxImageBytesPerRequest + maxImageBytes`. **That is a large improvement and it is not the
 * operator's number**, because the image that crosses is fully resident when it is measured, and
 * saying so is this invariant's own honesty bound rather than a footnote.
 *
 * **WHAT IS NOT CLOSED, in the document's words: a brand forces a shape, never a behaviour.** It
 * forces the part to have come from here. It does not force these ceilings to be sensible numbers,
 * which is why M4's counter ships first, nor the arithmetic to be right, nor anything downstream to
 * re-check. And `sofar` is an ordinary array parameter, so a literal `[]` every iteration defeats
 * the running total: the scan forbids an array literal in that position, an aliased
 * `const none: AdmittedImagePart[] = []` defeats the scan, and the branded tally that would close
 * it is more ceremony than a four-line loop earns.
 *
 * NO DOWNSCALING ON PURPOSE. Silently shrinking a document scan is how a fluent invention replaces
 * an answer, and the whole reason the resolution FLOOR exists is that an image too small to read
 * buys a confident reading of nothing.
 */
export function admitPreparedPart(options: {
  readonly image: AIImagePart
  readonly settings: VisionSettings
  /** What this request already admitted. Never a literal: see the scan. */
  readonly sofar: readonly AdmittedImagePart[]
}): AdmittedPartVerdict {
  const { image, settings, sofar } = options

  if (sofar.length + 1 > settings.maxImagesPerRequest) {
    return partRefusal(
      'too_many_images',
      `${sofar.length + 1} images exceeds the per-request limit of ${settings.maxImagesPerRequest}`
    )
  }

  if (image.bytes.length > settings.maxImageBytes) {
    return partRefusal(
      'image_too_large',
      `an image of ${image.bytes.length} bytes exceeds the ${settings.maxImageBytes}-byte ` +
        'per-image bound'
    )
  }

  if (!isPositiveInteger(image.width) || !isPositiveInteger(image.height)) {
    return partRefusal(
      'dimensions_missing',
      'the prepared image declared no usable width and height, so it cannot be priced by area'
    )
  }

  const longEdge = Math.max(image.width, image.height)
  if (longEdge < settings.minImageLongEdgePx) {
    return partRefusal(
      'below_min_resolution',
      `a long edge of ${longEdge}px is below the ${settings.minImageLongEdgePx}px minimum, ` +
        'so the call would spend money on an image too small to read'
    )
  }

  const pixels = image.width * image.height
  if (pixels > settings.maxImagePixels) {
    return partRefusal(
      'above_max_resolution',
      `an image of ${image.width}x${image.height} is ${pixels} pixels, past the ` +
        `${settings.maxImagePixels}-pixel per-image ceiling`
    )
  }

  const bytesSoFar = sofar.reduce((sum, part) => sum + part.bytes.length, 0)
  if (bytesSoFar + image.bytes.length > settings.maxImageBytesPerRequest) {
    return partRefusal(
      'request_bytes_exceeded',
      `${bytesSoFar + image.bytes.length} image bytes exceeds the per-request budget of ` +
        `${settings.maxImageBytesPerRequest}`
    )
  }

  const pixelsSoFar = sofar.reduce((sum, part) => sum + part.width * part.height, 0)
  if (pixelsSoFar + pixels > settings.maxImagePixelsPerRequest) {
    return partRefusal(
      'request_pixels_exceeded',
      `${pixelsSoFar + pixels} image pixels exceeds the per-request ceiling of ` +
        `${settings.maxImagePixelsPerRequest}`
    )
  }

  // THE ONE CAST IN THE ARRANGEMENT, AND IT IS THE MINT, which is the same shape `crossFence` uses
  // for `FenceCrossed` and `one_shot.ts` for `AdmittedPayload`. `declare const` gives the symbol no
  // runtime value on purpose, so the brand costs nothing at run time and nothing can write the key:
  // the FIRST version of this line was `{ ...image, [ADMITTED_IMAGE]: 'admitted' }`, which
  // typechecks and throws `ReferenceError: ADMITTED_IMAGE is not defined` on the first request.
  // Five cases of `security_prepared_set_rebounds_both_dimensions.spec.ts` said so, which is why a
  // brand lands with a behavioural witness rather than with a typecheck.
  //
  // `check-ai-image-single-admission.mjs` is what makes this the only one: a cast is a claim the
  // compiler accepts from whoever asserts it, so `x as AdmittedImagePart` written at a call site
  // would mint an unadmitted part with the type's blessing.
  return { ok: true, part: image as AdmittedImagePart }
}

function partRefusal(reason: AIImageRejectCode, detail: string): AdmittedPartVerdict {
  return { ok: false, reason, detail, fault: IMAGE_FAULT[reason] }
}

function isPositiveInteger(value: number): boolean {
  return Number.isInteger(value) && value > 0
}

/**
 * One of the rail's two refusal minters, and the fault is READ rather than passed.
 *
 * The parameter is the closed code, so a caller cannot refuse with a spelling the fault map has no
 * entry for, and the fault comes out of {@link IMAGE_FAULT} rather than out of an argument. That
 * is what makes "a refusal cannot exist without a fault" a type property instead of a convention:
 * there is no overload that takes one and no site that could choose one.
 */
function reject(reason: AIImageRejectCode, detail: string): AIImageAdmission {
  return { ok: false, reason, detail, fault: IMAGE_FAULT[reason] }
}

/** What {@link compareDeclaredGeometry} answers. Three members, because the domain has three. */
export type DeclaredGeometryVerdict = 'match' | 'mismatch' | 'unmeasurable'

/**
 * Does what a preparer DECLARED about an image agree with what its bytes say?
 *
 * M2 of `16-images.md`, and the finding it answers is not "write a new check": **this comparison
 * already existed, in the conditional form all three lenses asked for, and it was in the wrong
 * building.** `checkPreparedShape` in `testing/conformance.ts` compared declared against measured
 * and `admitReturnedImage` reproduced four of its five checks and dropped precisely this one, so
 * there were two implementations of image admission and the complete one was the one production
 * never ran. What this buys over a review note is three things: a second implementation is a red
 * build, the harness and production share one verdict function by construction, and the built-in
 * fallback below removes a config-level disarm the first design had no answer to.
 *
 * ## WHY THREE MEMBERS AND NEVER A BOOLEAN
 *
 * The domain is genuinely three-valued, and per the foundation's first trap **widening a boolean
 * into a truthy union forces nothing**, which is why this never returns one to be widened. A format
 * outside the built-in table is a real format nobody here can measure, which is not the same answer
 * as a declaration that contradicts its bytes.
 *
 * ## THE SECOND PASS IS THE HOSTILE HALF, AND IT IS REACHABLE
 *
 * `resolveVisionSettings` puts host signatures FIRST, deliberately, so a host can accept a format
 * this library has not heard of. That also means a host can register
 * `{ mediaType: 'image/x-anything', match: [{ offset: 0, hex: '89504e470d0a1a0a' }] }` over the PNG
 * magic, which makes every PNG resolve to a media type `readImageDimensions` cannot measure and
 * every comparison answer `unmeasurable`. So when the first pass cannot measure, this measures
 * again against {@link BUILTIN_AI_IMAGE_SIGNATURES} ALONE, which the host cannot reach. That is
 * what makes the fail posture true rather than aspirational: the defence is against a buggy or
 * hostile preparer, and the hostile half needs a table the host does not control.
 *
 * ## WHAT IS NOT CLOSED
 *
 * Nothing in TypeScript stops a future author deleting the call from `admitReturnedImage` again:
 * the scan sees a call site, not a missing call, and the defence against deletion is one
 * behavioural mutant. **An honest weak mechanism, in those words.** And a format genuinely outside
 * the built-in table stays `unmeasurable`, which leaves the declaration standing; that residue is
 * bounded by M1's ceilings and not by this invariant.
 */
export function compareDeclaredGeometry(options: {
  readonly bytes: Uint8Array
  readonly declared: ImageDimensions
  readonly signatures: readonly AIImageSignature[]
}): DeclaredGeometryVerdict {
  const { bytes, declared, signatures } = options
  const measured =
    measureThrough(bytes, signatures) ?? measureThrough(bytes, BUILTIN_AI_IMAGE_SIGNATURES)
  if (measured === null) return 'unmeasurable'
  return measured.width === declared.width && measured.height === declared.height
    ? 'match'
    : 'mismatch'
}

/** Resolve the media type through one table and read the header, or null for either failing. */
function measureThrough(
  bytes: Uint8Array,
  signatures: readonly AIImageSignature[]
): ImageDimensions | null {
  const mediaType = matchImageSignature(bytes, signatures)
  return mediaType === null ? null : readImageDimensions(bytes, mediaType)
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

/**
 * JPEG: walk the segment chain to an APP1 segment carrying the `Exif\0\0` identifier.
 *
 * THE MARKER-CHAIN WALK IS REUSED FROM {@link jpegDimensions} RATHER THAN RAW-SCANNING 64 KiB,
 * which is both stronger and cheaper than the shipped check: a raw scan for the six marker bytes
 * finds them inside compressed scan data by coincidence, and it misses an EXIF block written past
 * whatever offset the scan stopped at. The walk reads a length and jumps, so it is bounded by the
 * number of segments rather than by the file.
 *
 * XMP RIDES IN AN APP1 SEGMENT TOO, under a different identifier, and is read as metadata for the
 * same reason: a preparer that stripped EXIF and left an XMP packet holding the GPS tags has
 * stripped nothing that matters.
 */
function jpegMetadata(bytes: Uint8Array): MetadataState {
  let offset = 2
  let chunks = 0
  const limit = Math.min(bytes.length, AI_IMAGE_METADATA_SCAN_MAX_BYTES)
  while (offset + 3 < limit) {
    if (chunks++ > AI_IMAGE_METADATA_MAX_CHUNKS) return 'undecidable'
    if (bytes[offset] !== 0xff) return 'undecidable'
    let marker = bytes[offset + 1]
    while (marker === 0xff && offset + 2 < limit) {
      offset += 1
      marker = bytes[offset + 1]
    }
    if (marker === undefined) return 'undecidable'
    if ((marker >= 0xd0 && marker <= 0xd9) || marker === 0x01) {
      offset += 2
      continue
    }
    // The scan starts the entropy-coded data. Everything a camera writes about the picture is
    // ahead of it, so reaching this is the one place this reader can say `stripped`.
    if (marker === 0xda) return 'stripped'
    const length = readU16BE(bytes, offset + 2)
    if (length === null || length < 2) return 'undecidable'
    // APP1 is where both EXIF and XMP live. APP13 carries Photoshop IRB, which holds IPTC.
    if (marker === 0xe1 || marker === 0xed) return 'present'
    offset += 2 + length
  }
  // Ran out of admitted bytes before the scan header: nothing was found and nothing is proved.
  return 'undecidable'
}

/**
 * PNG: walk the chunk list for the four chunks that carry metadata.
 *
 * NEW CODE, AND K3 SAYS SO RATHER THAN CLAIMING A REUSE: `pngDimensions` reads IHDR at a fixed
 * offset and `webpDimensions` reads one fourcc at offset 12, so there was no walker here to build
 * on. `eXIf` is the EXIF chunk; `tEXt`, `zTXt` and `iTXt` are the textual ones, and `iTXt` is where
 * a converter writes an XMP packet.
 */
function pngMetadata(bytes: Uint8Array): MetadataState {
  let offset = 8
  let chunks = 0
  const limit = Math.min(bytes.length, AI_IMAGE_METADATA_SCAN_MAX_BYTES)
  while (offset + 8 <= limit) {
    if (chunks++ > AI_IMAGE_METADATA_MAX_CHUNKS) return 'undecidable'
    const length = readU32BE(bytes, offset)
    const type = readAscii(bytes, offset + 4, 4)
    if (length === null || type === null) return 'undecidable'
    if (type === 'eXIf' || type === 'tEXt' || type === 'zTXt' || type === 'iTXt') return 'present'
    if (type === 'IEND') return 'stripped'
    // length + the 4-byte type + the 4-byte length field + the 4-byte CRC.
    offset += length + 12
  }
  return 'undecidable'
}

/**
 * WEBP: walk the RIFF chunk list for the EXIF and XMP chunks.
 *
 * ALSO NEW CODE. The extended form, `VP8X`, is the one a phone writes when the picture has EXIF,
 * and it is the only form that can carry either chunk.
 *
 * `'stripped'` IS ONLY ANSWERED ON A WALK THAT LANDED EXACTLY ON THE RIFF SIZE, which is the
 * correction the test fixtures forced: the chunk list of a truncated or hand-built file wanders
 * through whatever bytes are there and ends when it runs out, and answering `'stripped'` because
 * the loop finished would be a claim about an image this reader did not actually parse. The RIFF
 * header carries the payload size at offset 4, so landing on `8 + size` is what says the list was
 * well formed and that every chunk in it was read.
 */
function webpMetadata(bytes: Uint8Array): MetadataState {
  const riffSize = readU32LE(bytes, 4)
  if (riffSize === null) return 'undecidable'
  const end = 8 + riffSize
  let offset = 12
  let chunks = 0
  const limit = Math.min(bytes.length, AI_IMAGE_METADATA_SCAN_MAX_BYTES)
  while (offset + 8 <= limit) {
    if (chunks++ > AI_IMAGE_METADATA_MAX_CHUNKS) return 'undecidable'
    const type = readAscii(bytes, offset, 4)
    const length = readU32LE(bytes, offset + 4)
    if (type === null || length === null) return 'undecidable'
    if (type === 'EXIF' || type === 'XMP ') return 'present'
    // RIFF pads every odd-length chunk to an even boundary.
    offset += 8 + length + (length % 2)
    if (offset === end) return 'stripped'
  }
  return 'undecidable'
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
