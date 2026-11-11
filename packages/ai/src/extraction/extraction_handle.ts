import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'

/**
 * The handle an extraction answers with, so a correction can later name WHICH
 * extraction it corrects.
 *
 * The problem it solves. Until now `POST /ai/extract` returned `{ schema, value,
 * attempts }` and nothing else: no identifier, no header, and no word about which
 * model answered. A host could therefore not say "a person corrected field X of
 * THAT extraction", which is the whole of the correction loop. Both halves have to
 * grow for that sentence to be sayable, so both are here.
 *
 * WHY IT IS SIGNED RATHER THAN STORED. The obvious design mints a random id and
 * writes it somewhere so a correction can be checked against it. That would mean a
 * row per extraction whether or not anyone ever corrects it, on the request path,
 * for a feature most requests never use. Instead the handle CARRIES its own
 * provenance: the tag is an HMAC over the tenant, the schema and the model that
 * answered, so the feedback service can verify all of it without a lookup and
 * without storing anything.
 *
 * WHAT THE SIGNATURE ACTUALLY BUYS, since a MAC over data the client already has
 * is not confidentiality. It buys INTEGRITY OF ATTRIBUTION, which is the property
 * the hit rate depends on:
 *
 *  - The model fields are covered, so a correction cannot be filed against a model
 *    that did not answer. A host's UI with a stale variable would otherwise make
 *    one model's failures show up on another's record, silently, and a metric
 *    nobody can trust is worse than no metric.
 *  - The tenant is covered, so a handle minted for one tenant cannot be replayed
 *    into another's feedback.
 *  - The schema is covered, so `total` under `invoice` and `total` under
 *    `delivery_note` cannot be conflated.
 *
 * The nonce is what makes each extraction distinct, and it is what a correction is
 * deduplicated on: `(tenant, nonce, path)` is unique in the table, so a form saved
 * twice records one failure rather than two. Without it the same document answered
 * twice would collide, and the denominator would be wrong in the flattering
 * direction.
 *
 * There is no secret in the handle and nothing to keep: it is `nonce.tag`, both
 * base64url, and the response carries the model fields in the clear beside it
 * because the host needs to read them.
 */

/** HKDF salt and label, frozen: changing either invalidates every live handle. */
const KEY_SALT = Buffer.from('lasagna-ai-extraction-handle')
const KEY_INFO = Buffer.from('extraction-handle-mac-key')

/** 16 random bytes: the per-extraction nonce, and the dedup key of a correction. */
const NONCE_BYTES = 16

/**
 * 16 bytes of tag. A truncated HMAC, which is the standard construction, and 128
 * bits is far past what a forgery budget could reach here: a wrong tag is refused
 * and produces no oracle, so an attacker gets one guess per request against a
 * value they cannot observe.
 */
const TAG_BYTES = 16

/**
 * The bound on every field that travels back in. Generous for a model id, and
 * present so a hostile correction body cannot make the MAC input unbounded: the
 * canonical string below is built from client-supplied values on the verify path.
 */
export const MAX_AI_EXTRACTION_HANDLE_FIELD_CHARS = 256

/**
 * What an extraction answered with, beside its value. Additive: every field is
 * new, and `attempts`, `schema` and `value` are untouched.
 */
export interface ExtractionResolution {
  /** `nonce.tag`, opaque to the host, and the thing a correction quotes back. */
  readonly handle: string
  /** The provider that answered. */
  readonly provider: string
  /** The model the ROUTER selected, or null when the provider used its own default. */
  readonly model: string | null
  /** The version the provider reported it ran, when it reported one. */
  readonly modelVersion: string | null
}

/** The identity a handle is bound to. Everything here is covered by the tag. */
export interface ExtractionIdentity {
  readonly tenantId: string
  readonly schemaName: string
  readonly provider: string
  readonly model: string | null
  readonly modelVersion: string | null
}

/**
 * Derive the 32-byte handle MAC key from the host's APP_KEY.
 *
 * Its own HKDF label, like the idempotency and confirmation keys have theirs. One
 * key per purpose is what keeps a value MACed for one thing from being replayable
 * as another; deriving them all from APP_KEY keeps the host's wiring to one input.
 */
export function deriveExtractionHandleMacKey(appKey: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(appKey, 'utf8'), KEY_SALT, KEY_INFO, 32))
}

/**
 * Mint the handle for one answered extraction.
 *
 * Called once per successful extraction, after the model has answered, so the
 * model fields it commits to are the ones that actually ran rather than the ones
 * the router intended.
 */
export function mintExtractionHandle(
  key: Buffer,
  identity: ExtractionIdentity
): ExtractionResolution {
  const nonce = randomBytes(NONCE_BYTES).toString('base64url')
  return {
    handle: `${nonce}.${tag(key, identity, nonce)}`,
    provider: identity.provider,
    model: identity.model,
    modelVersion: identity.modelVersion,
  }
}

/**
 * The nonce a valid handle carries, or null when the resolution does not verify.
 *
 * Null covers every refusal on purpose: a malformed handle, a wrong tag, a field
 * over its bound, a tenant that does not match. A caller cannot tell them apart
 * and does not need to, and keeping them indistinguishable means the refusal
 * cannot be turned into an oracle for which part was wrong.
 */
export function verifyExtractionHandle(
  key: Buffer,
  tenantId: string,
  schemaName: string,
  resolution: ExtractionResolution
): string | null {
  const fields = [
    tenantId,
    schemaName,
    resolution.provider,
    resolution.model ?? '',
    resolution.modelVersion ?? '',
    resolution.handle,
  ]
  if (
    fields.some((f) => typeof f !== 'string' || f.length > MAX_AI_EXTRACTION_HANDLE_FIELD_CHARS)
  ) {
    return null
  }

  const dot = resolution.handle.indexOf('.')
  if (dot <= 0 || dot === resolution.handle.length - 1) return null
  const nonce = resolution.handle.slice(0, dot)
  const presented = resolution.handle.slice(dot + 1)

  const expected = tag(
    key,
    {
      tenantId,
      schemaName,
      provider: resolution.provider,
      model: resolution.model,
      modelVersion: resolution.modelVersion,
    },
    nonce
  )
  return equal(presented, expected) ? nonce : null
}

/**
 * The tag over one identity and nonce.
 *
 * The canonical string is length-prefixed per field rather than joined by a
 * separator. A separator alone is forgeable when a field can contain it: with
 * `a|b` a provider named `x` and model `y|z` MACs identically to a provider named
 * `x|y` and model `z`, so two different answers would share a tag and a correction
 * could be moved between them. The lengths remove the ambiguity outright, which is
 * cheaper than trying to forbid a character in someone else's model id.
 */
function tag(key: Buffer, identity: ExtractionIdentity, nonce: string): string {
  const parts = [
    identity.tenantId,
    identity.schemaName,
    identity.provider,
    identity.model ?? '',
    identity.modelVersion ?? '',
    nonce,
  ]
  const canonical = parts.map((part) => `${part.length}:${part}`).join('')
  return createHmac('sha256', key)
    .update(canonical, 'utf8')
    .digest()
    .subarray(0, TAG_BYTES)
    .toString('base64url')
}

/** Constant-time compare of two base64url tags of the same expected length. */
function equal(presented: string, expected: string): boolean {
  const a = Buffer.from(presented, 'base64url')
  const b = Buffer.from(expected, 'base64url')
  if (a.length !== b.length || a.length === 0) return false
  return timingSafeEqual(a, b)
}
