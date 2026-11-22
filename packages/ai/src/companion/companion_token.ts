import { createHmac, hkdfSync, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto'
import {
  AI_COMPANION_HANDLE_MAX_LENGTH,
  AI_COMPANION_TOKEN_MAX_LENGTH,
  AI_COMPANION_TOKEN_PREFIX,
} from '../config/constants.js'

/**
 * The two capabilities a companion session hands out, and they are deliberately
 * different shapes because they are handed to different devices for different
 * lengths of time.
 *
 * The PAIRING TOKEN is a write capability for the phone. It authorizes exactly one
 * payload into exactly one session, it is burned at first use by the store, and it
 * dies in two minutes. It reaches the phone inside a URL, because a QR code is a
 * URL, so it is designed to survive being written down somewhere: it carries no
 * claims, names no tenant and no person, and a copy lifted from a log addresses a
 * key that has already been deleted.
 *
 * The SESSION HANDLE is a read capability for the desktop. It is what the desktop
 * re-sends to resume a stream after a reconnect, so it lives as long as the session
 * and cannot be burned. That is precisely why it is not a bare id: it is
 * `<sessionId>.<mac>`, both halves demanded, the MAC bound to the owning principal.
 * The shape is `ConversationMemoryService.mintSession`'s, and it is copied on
 * purpose, because a bare id is a handle anyone who reads one log line can present.
 * The phone never sees it.
 *
 * This module is PURE, on the terms `tool_confirmation.ts` set: no store, no
 * container, no HttpContext, no `/services` value-import. It mints and it verifies.
 * Single use is not expressible here and this module does not pretend otherwise;
 * it is a separate mechanism (one atomic delete in the store), for the same reason
 * a bearer token cannot be burned by the code that checks its signature.
 */

/** Frozen HKDF domain separation: a change means a `:v2:` segment, never an edit. */
const MAC_SALT = Buffer.from('lasagna-ai:companion-session:v1:key')
const MAC_INFO = Buffer.from('companion-mac-key')

/** Visible ASCII only: a token is an opaque server-minted string, not free text. */
const PRINTABLE = /^[\x21-\x7E]+$/

/** Lower-case hex of exactly 32 bytes, the only shape any MAC in this module takes. */
const HEX_32 = /^[0-9a-f]{64}$/

/**
 * Derive the 32-byte companion MAC key from the host's APP_KEY. The fifth HKDF
 * domain in this package, distinct from the tool, extraction, idempotency and
 * conversation-memory keys, so none of the five can ever verify another's token.
 */
export function deriveAiCompanionMacKey(appKey: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(appKey, 'utf8'), MAC_SALT, MAC_INFO, 32))
}

/**
 * The pseudonymous owner of a session: a MAC over the tenant and the principal.
 *
 * Pseudonymous rather than plain, because it is a Redis key segment and a stored
 * field, and a principal is often an email. It is recomputed from the request on
 * every attach and compared, so it is an authorization input rather than a lookup
 * key the client supplies.
 */
export function companionUserMac(macKey: Buffer, tenantId: string, principal: string): string {
  return mac(macKey, ['user', tenantId, principal])
}

/**
 * The identity of ONE STREAM, which is not the identity of a session.
 *
 * ## WHY THE TWO HAD TO COME APART
 *
 * The cap's sorted set used to take `opened.sessionId` as its member, and a session id is a
 * resumable handle: a desktop that reconnects presents the same one, so two concurrent attaches
 * presenting one handle wrote one member and counted as one stream. The cap was therefore a cap on
 * SESSIONS and was published, configured and read as a cap on streams. Worse, the dependency ran
 * the wrong way round: the member only existed after `#openOrResume` had returned, so the
 * admission could not be taken until the session record had already been written, which is the
 * ordering half of `14-companion.md`'s P3 and the reason the identity half comes first.
 *
 * A stream id is minted per attach, never travels to any client, addresses no Redis key of its own
 * and is nothing but a ZSET member. So it carries no MAC: there is no capability to bind, nobody
 * to present it and nothing to verify it against, which is what separates it from the two
 * identities above.
 *
 * ## WHAT THE BRAND BUYS AND WHAT IT CANNOT
 *
 * The brand key is a module-private `unique symbol` this module does not export, so no other
 * module can write the type down and none can build a value of it: passing a session id where a
 * stream id is wanted stops compiling, and the value the limiter now wants is unproducible from a
 * request header. What it does not buy is provenance. A brand forces a derivation's shape and
 * never where the value came from, which is the sentence P1's own honesty bound carries about its
 * fingerprint, and the one cast that escapes it is held by `check-ai-companion-brands.mjs`.
 */
declare const companionStreamIdBrand: unique symbol

/** One stream's ZSET member. See {@link mintCompanionStreamId}. */
export type CompanionStreamId = string & { readonly [companionStreamIdBrand]: true }

/**
 * Mint one stream's identity.
 *
 * `randomUUID` from the CSPRNG, for the reason the session id gives: it is a value that decides
 * whether somebody's slot is taken, so a guessable one would let a caller evict another attach of
 * the same principal by colliding with its member. Nothing is derived from it and nothing is
 * stored under it, so this is the whole mint.
 */
export function mintCompanionStreamId(): CompanionStreamId {
  return randomUUID() as CompanionStreamId
}

/** A freshly opened session's identifiers. */
export interface MintedCompanionSession {
  /**
   * The session id. PUBLIC: it travels to the phone beside the pairing token and it
   * is a `crypto.randomUUID`, never a `Math.random` string, because it addresses a
   * Redis key and a pub/sub channel.
   */
  readonly sessionId: string
  /**
   * What the DESKTOP keeps and re-sends to resume: `<sessionId>.<mac>`. Never
   * given to the phone, never put in a URL, and worthless without the principal it
   * was minted for.
   */
  readonly handle: string
  /** The pairing token the phone spends, once. */
  readonly token: string
  /**
   * The token's own MAC, hex. This is the STORE KEY segment the burn deletes, and
   * it is what makes the burn a compare-and-swap rather than a comparison: a token
   * that has been spent addresses nothing.
   */
  readonly tokenMac: string
}

/**
 * Open a session: one id, one handle for the desktop, one token for the phone.
 *
 * `randomUUID` for the id and 32 random bytes for the token, both from the CSPRNG.
 * The reference mockup this feature generalizes used `Math.random()` for the id,
 * which is guessable, and an id that addresses a channel carrying somebody's
 * document is not a place to find that out.
 */
export function mintCompanionSession(
  macKey: Buffer,
  binding: { readonly tenantId: string; readonly userMac: string }
): MintedCompanionSession {
  const sessionId = randomUUID()
  const secret = randomBytes(32).toString('hex')
  const token = `${AI_COMPANION_TOKEN_PREFIX}.${secret}`
  return {
    sessionId,
    handle: `${sessionId}.${attachMac(macKey, binding.tenantId, sessionId, binding.userMac)}`,
    token,
    tokenMac: companionTokenMac(macKey, binding.tenantId, sessionId, token),
  }
}

/**
 * The store-key segment for a pairing token.
 *
 * A keyed MAC rather than a bare hash, because the phone holds the preimage: a hash
 * would let anyone who reads a Redis dump recompute the key for a token they saw in
 * a log. Tenant and session id are inside the MAC as well as in the key, so a token
 * minted for one session cannot be spent on another whatever the caller claims.
 */
export function companionTokenMac(
  macKey: Buffer,
  tenantId: string,
  sessionId: string,
  token: string
): string {
  return mac(macKey, ['token', tenantId, sessionId, token])
}

/** A session handle that verified, split into the parts a caller needs. */
export interface ResolvedCompanionHandle {
  readonly sessionId: string
}

/**
 * Verify a presented session handle against the CURRENT request's tenant and
 * principal, or return null.
 *
 * Total and never throws, on the terms `verifyToolConfirmation` set: a caller
 * distinguishes "no handle" from "a bad one" by whether it presented anything, and
 * a malformed string must never become a 500 on a path a client controls. Bounded
 * before any work, exact segment count, and a constant-time compare on two strings
 * of pinned length.
 */
export function verifyCompanionHandle(
  macKey: Buffer,
  presented: string,
  binding: { readonly tenantId: string; readonly userMac: string }
): ResolvedCompanionHandle | null {
  if (typeof presented !== 'string') return null
  if (presented.length === 0 || presented.length > AI_COMPANION_HANDLE_MAX_LENGTH) return null
  if (!PRINTABLE.test(presented)) return null
  const dot = presented.lastIndexOf('.')
  if (dot <= 0) return null
  const sessionId = presented.slice(0, dot)
  const claimed = presented.slice(dot + 1)
  if (!HEX_32.test(claimed)) return null
  const expected = attachMac(macKey, binding.tenantId, sessionId, binding.userMac)
  if (!macEquals(expected, claimed)) return null
  return { sessionId }
}

/**
 * Read the companion header into one candidate token, or null.
 *
 * One, not a list, and that is the difference from the confirmation header next
 * door. A confirmation is presented alongside possibly-stale siblings across a
 * multi-step conversation, so dropping the bad ones is right there. A phone posts
 * once with the one token it was handed; a request carrying several is not a client
 * being tidy, so the shape that would let one be picked out of a spray is not
 * offered.
 */
export function readCompanionToken(raw: string | string[] | undefined): string | null {
  if (typeof raw !== 'string') return null
  const token = raw.trim()
  if (token.length === 0 || token.length > AI_COMPANION_TOKEN_MAX_LENGTH) return null
  if (!PRINTABLE.test(token)) return null
  if (!token.startsWith(`${AI_COMPANION_TOKEN_PREFIX}.`)) return null
  return token
}

/**
 * The MAC binding a session handle to its owner. Separated from the token MAC by a
 * leading purpose tag inside the MAC input, so the two families cannot collide even
 * though they share a key: the read capability and the write capability for one
 * session must never be computable from each other.
 */
function attachMac(macKey: Buffer, tenantId: string, sessionId: string, userMac: string): string {
  return mac(macKey, ['attach', tenantId, sessionId, userMac])
}

/**
 * HMAC over newline-joined parts, with the PURPOSE first.
 *
 * Newline-joined rather than concatenated because concatenation is ambiguous: two
 * different tuples can produce one string, and the purpose tag leading the input is
 * what the whole domain separation rests on.
 */
function mac(macKey: Buffer, parts: readonly string[]): string {
  return createHmac('sha256', macKey).update(parts.join('\n')).digest('hex')
}

/** Constant-time compare of two hex MACs, length-guarded so `timingSafeEqual` cannot throw. */
function macEquals(expected: string, presented: string): boolean {
  const a = Buffer.from(expected, 'hex')
  const b = Buffer.from(presented, 'hex')
  if (a.length !== b.length || a.length === 0) return false
  return timingSafeEqual(a, b)
}
