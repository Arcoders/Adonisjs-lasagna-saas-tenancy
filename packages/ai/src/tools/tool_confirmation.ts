import { createHmac, hkdfSync, randomBytes, timingSafeEqual } from 'node:crypto'
import {
  AI_TOOL_ARGS_CANONICAL_MAX_DEPTH,
  AI_TOOL_CONFIRMATION_TOKEN_MAX_LENGTH,
  AI_TOOL_CONFIRMATION_TOKEN_PREFIX,
  MAX_LIVE_TOOL_CONFIRMATIONS,
  TOOL_CONFIRMATION_TTL_MS,
} from '../config/constants.js'
import type { PrincipalMac } from '../audit/audit_seam.js'

/**
 * Human-in-the-loop confirmation for action (mutating) tools.
 *
 * The shape of the whole thing: **the token is the capability, and it carries no
 * claims**. Everything it binds is re-derived from the request being served, and
 * only `jti` and `exp` are ever read off the wire. A claims-style token invites the
 * bug where a field is present but nobody compares it; here there is no field to
 * forget, because a mismatch in tenant, principal, tool name or arguments simply
 * produces a different MAC and nothing verifies.
 *
 * This module is PURE: no store, no container, no HttpContext, no `/services`
 * value-import. It mints and verifies; it does not decide policy and it does not
 * remember anything. At-most-once execution is a separate concern with a separate
 * mechanism (the action ledger) precisely because a bearer token cannot be burned.
 * Statelessness is not replay-safety, and this module does not pretend otherwise.
 *
 * Why stateless at all, given a server-side pending-action record is the obvious
 * alternative: the ledger is needed either way. A stateful design deletes its
 * pending record when it executes (that is what single-use means), so a stream that
 * dies after the effect and before completion leaves no record, the client retries,
 * the model re-proposes, the human re-confirms and the effect fires twice. Once the
 * ledger is there, the pending store buys one saved provider round in exchange for
 * an outage path, a lifetime, a purge target, and downgrading `parseChatBody`'s
 * forge closure from structural to MAC-gated. So: no pending store.
 */

/** Frozen HKDF domain separation (the utils/crypto.ts discipline): a change means a v2 segment, never an edit. */
const MAC_SALT = Buffer.from('lasagna-ai:tool-confirmation:v1:key')
const MAC_INFO = Buffer.from('confirmation-mac-key')

/** The extraction-review domain. Frozen on the same terms as the tool one above. */
const EXTRACT_MAC_SALT = Buffer.from('lasagna-ai:extract-confirmation:v1:key')

/** Visible ASCII only: a token is an opaque server-minted string, not free text. */
const PRINTABLE_TOKEN = /^[\x21-\x7E]+$/

/**
 * Derive the 32-byte confirmation MAC key from the host's APP_KEY. The third HKDF
 * domain in this package, with salt and info distinct from `idempotency.ts` and the
 * conversation-memory key, so the three can never collide and none is a literal.
 */
export function deriveAiToolConfirmationMacKey(appKey: string): Buffer {
  return Buffer.from(hkdfSync('sha256', Buffer.from(appKey, 'utf8'), MAC_SALT, MAC_INFO, 32))
}

/**
 * Derive the 32-byte MAC key for a HELD EXTRACTION's confirmation. The fourth HKDF
 * domain, and it exists because the alternative was a name check.
 *
 * A held extraction is recorded under `extract:<schema>`, which reads well and
 * separates nothing: `checkToolDefinition` requires a tool name to be a non-empty
 * string and nothing more, so a host may legally register an action tool called
 * `extract:invoice`. Under one key, that tool's confirmation and that schema's would
 * be the same value, and a token minted to approve a mutation would release a held
 * document, or the reverse. Under two, neither can verify against the other whatever
 * any name says, and the separation holds without anybody having to remember it.
 */
export function deriveAiExtractConfirmationMacKey(appKey: string): Buffer {
  return Buffer.from(
    hkdfSync('sha256', Buffer.from(appKey, 'utf8'), EXTRACT_MAC_SALT, MAC_INFO, 32)
  )
}

/**
 * What a confirmation is bound to. Every field is re-derived from the request being
 * served, never read from the presented token.
 *
 * `principalHash` is non-null by construction: an action tool with no resolvable
 * principal is refused before a challenge is ever minted, because a confirmation
 * that binds to nobody is a token any session could spend.
 */
export interface ToolConfirmationBinding {
  readonly tenantId: string
  readonly principalHash: PrincipalMac
  readonly toolName: string
  /** sha256 over the canonicalized VALIDATED arguments (never the raw wire text). */
  readonly argsHash: string
}

/** A freshly minted challenge. */
export interface MintedConfirmation {
  /** The opaque token handed to the client in the confirmation frame. */
  readonly token: string
  /** This mint's nonce. Makes every mint distinct, so one token means one effect. */
  readonly jti: string
  /** Absolute expiry, ms since epoch. */
  readonly expiresAt: number
  /**
   * The token's own MAC, hex. This is the action ledger key AND the idempotency key
   * an action handler receives.
   *
   * It is the TOKEN's MAC and not the binding's hash on purpose. Keying the ledger
   * by `(tenant, principal, tool, args)` would make a LEGITIMATE repeat of the same
   * action (booking the same car again, deliberately) look identical to a replay,
   * and the second one would be silently swallowed. Because every mint carries a
   * fresh `jti`, one token maps to exactly one effect: a conflict on this key can
   * only mean this very token already fired.
   */
  readonly effectKey: string
}

/**
 * Mint a challenge for one proposed action. `now` is injectable so specs pin expiry
 * without sleeping.
 *
 * Wire format: `aitc1.<jti>.<expiresAt>.<mac>`. The `jti` and `exp` travel in the
 * clear because they are inputs to the MAC, so tampering with either changes the
 * expected MAC and the token stops verifying. Nothing else is on the wire: no tenant
 * id, no principal, no tool name, no arguments. A captured token names nothing.
 */
export function mintToolConfirmation(
  macKey: Buffer,
  binding: ToolConfirmationBinding,
  now: number = Date.now()
): MintedConfirmation {
  const jti = randomBytes(16).toString('hex')
  const expiresAt = now + TOOL_CONFIRMATION_TTL_MS
  const mac = computeMac(macKey, binding, jti, expiresAt)
  return {
    token: `${AI_TOOL_CONFIRMATION_TOKEN_PREFIX}.${jti}.${expiresAt}.${mac}`,
    jti,
    expiresAt,
    effectKey: mac,
  }
}

/**
 * Find the presented token that authorizes THIS binding, or null.
 *
 * Recomputes the MAC from the current request's tenant, principal, tool and argument
 * hash, and compares in constant time. A token for another tenant, another
 * principal, another tool, or other arguments does not match, not because a check
 * rejects it but because it is a different value. Expired tokens do not match.
 * Never throws: a caller distinguishes "no confirmation" from "a bad one" by the
 * count of tokens presented, not by an exception, so a malformed token cannot become
 * a 500 on a mutation path.
 */
export function verifyToolConfirmation(
  macKey: Buffer,
  presented: readonly string[],
  binding: ToolConfirmationBinding,
  now: number = Date.now()
): MintedConfirmation | null {
  for (const token of presented) {
    const parsed = parseToken(token)
    if (!parsed) continue
    if (parsed.expiresAt <= now) continue
    const expected = computeMac(macKey, binding, parsed.jti, parsed.expiresAt)
    if (!macEquals(expected, parsed.mac)) continue
    return {
      token,
      jti: parsed.jti,
      expiresAt: parsed.expiresAt,
      effectKey: parsed.mac,
    }
  }
  return null
}

/**
 * Read the confirmation header into a bounded list of candidate tokens. Malformed or
 * oversized entries are DROPPED rather than rejected: presenting a stale token beside
 * a good one is normal client behaviour across a multi-step conversation, and failing
 * the whole request for it would turn a cosmetic client bug into a dead mutation path.
 * A token that is dropped simply does not authorize anything, which is the same
 * outcome as not sending it.
 */
export const CONFIRMATION_DROP_REASONS = [
  'malformed',
  'oversized',
  'expired',
  'over_budget',
] as const

export type ConfirmationDropReason = (typeof CONFIRMATION_DROP_REASONS)[number]

/**
 * What a request actually presented: the entries that could still authorize something, and
 * a count per reason for the ones that could not.
 *
 * A `Record` over {@link CONFIRMATION_DROP_REASONS} and not a number or a boolean, so a new
 * reason without a counter is a compile error. The RETURN SHAPE is also the mechanism: this
 * used to be a `string[]`, and `.length` on it was what every caller reached for, so T1's
 * count could be re-read at any call site. An object has no `.length`, which is what makes
 * the change immune to the boolean-widening trap rather than a victim of it: every call site
 * had to be revisited rather than silently recompiling against a changed meaning.
 */
export interface PresentedConfirmations {
  readonly live: readonly string[]
  readonly dropped: Record<ConfirmationDropReason, number>
}

/**
 * Read the confirmation header into the entries that are still LIVE, counting what was
 * discarded and why.
 *
 * Malformed or oversized entries are DROPPED rather than rejected: presenting a stale token
 * beside a good one is normal client behaviour across a multi-step conversation, and failing
 * the whole request for it would turn a cosmetic client bug into a dead mutation path. A
 * token that is dropped simply does not authorize anything, which is the same outcome as not
 * sending it. What changes with T9 is that the outcome is no longer SILENT.
 *
 * **EXPIRY IS CHECKED HERE NOW**, which it was not, and it is checkable for free because
 * `parseToken` already yields `exp`. Without it an expired token occupied a slot in the
 * budget: a client holding nine dead tokens and one good one could be cut off from the one
 * that worked, which is the defect the budget was blamed for.
 *
 * **THE OVER-BUDGET ARM KEEPS THE NEWEST.** It kept the oldest, by `break`ing out of the
 * loop at the cap, and the oldest are precisely the ones most likely to be spent or about to
 * expire. A client that accumulates tokens would therefore be refused on the strength of its
 * own history. The surplus is counted, not hidden.
 *
 * Fail-open on the parse, fail-loud on the observability: see
 * {@link noteDroppedConfirmations}, which the caller runs once it knows the tenant.
 */
export function parseToolConfirmationHeader(
  raw: string | string[] | undefined,
  now: number = Date.now()
): PresentedConfirmations {
  const dropped: Record<ConfirmationDropReason, number> = {
    malformed: 0,
    oversized: 0,
    expired: 0,
    over_budget: 0,
  }
  if (raw === undefined) return { live: [], dropped }

  const parts = (Array.isArray(raw) ? raw : [raw]).flatMap((value) => value.split(','))
  const kept: string[] = []
  for (const part of parts) {
    const token = part.trim()
    // An empty entry is not a drop: a trailing comma presented nothing, and counting it
    // would page an operator over punctuation.
    if (token.length === 0) continue
    if (!PRINTABLE_TOKEN.test(token)) {
      dropped.malformed += 1
      continue
    }
    if (token.length > AI_TOOL_CONFIRMATION_TOKEN_MAX_LENGTH) {
      dropped.oversized += 1
      continue
    }
    const parsed = parseToken(token)
    if (parsed === null) {
      dropped.malformed += 1
      continue
    }
    if (parsed.expiresAt <= now) {
      dropped.expired += 1
      continue
    }
    kept.push(token)
  }

  if (kept.length > MAX_LIVE_TOOL_CONFIRMATIONS) {
    dropped.over_budget = kept.length - MAX_LIVE_TOOL_CONFIRMATIONS
    return { live: kept.slice(kept.length - MAX_LIVE_TOOL_CONFIRMATIONS), dropped }
  }
  return { live: kept, dropped }
}

/**
 * A stable string for a validated argument object, or `null` when this argument set
 * cannot be written down faithfully.
 *
 * This is load-bearing, not housekeeping. The model re-proposes the action on the
 * confirming turn, and JSON key order is not guaranteed to survive that round trip.
 * If `{a:1,b:2}` and `{b:2,a:1}` hashed differently, confirmation would fail at
 * random and the feature would read as broken. So object keys are sorted; arrays keep
 * their order, since order is meaning there.
 *
 * The `null` is the other half, and it is a security property rather than a
 * convenience. What comes out of here becomes the `argsHash` inside a confirmation
 * MAC, so two argument sets that canonicalize to the same text are two calls that one
 * human approval authorizes. This used to substitute a sentinel for anything it could
 * not represent: `"__depth__"` past the depth bound, `"__unsupported__"` for an exotic
 * type, `null` for a non-finite number. Every one of those is a value an ordinary
 * argument can also produce, so a model sending the literal string `__depth__` shared
 * a hash with every subtree below the bound, and the arguments a human agreed to were
 * not the arguments a token stood behind. A canonical form used as a binding has to be
 * injective over what it accepts and refuse everything else, so the unrepresentable
 * cases come back `null` and the caller refuses the call.
 *
 * Depth is still bounded, and the bound is still what keeps a cyclic or hostile shape
 * from hanging the single pump. What changed at the bound is the answer: a refusal
 * rather than a substitution.
 */
export function canonicalizeToolArgs(value: unknown, depth: number = 0): string | null {
  if (depth > AI_TOOL_ARGS_CANONICAL_MAX_DEPTH) return null
  if (value === null) return 'null'
  if (typeof value === 'number') {
    // NaN and Infinity cannot survive JSON.parse, so this is reachable only from a
    // host parseInput. Both used to be written as `null`, which is the same text a
    // real null produces, and an approval must not carry across that difference.
    return Number.isFinite(value) ? JSON.stringify(value) : null
  }
  if (typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) {
    const items: string[] = []
    for (const item of value) {
      // A hole or an explicit undefined IS JSON's null in an array position, and it is
      // what every handler downstream reads, so treating the two alike is an
      // equivalence between identical arguments rather than a collision between
      // different ones.
      const encoded = item === undefined ? 'null' : canonicalizeToolArgs(item, depth + 1)
      if (encoded === null) return null
      items.push(encoded)
    }
    return `[${items.join(',')}]`
  }
  if (typeof value === 'object') {
    const source = value as Record<string, unknown>
    const entries: string[] = []
    for (const key of Object.keys(source).sort()) {
      const raw = source[key]
      // An undefined property is dropped rather than written, exactly as
      // JSON.stringify drops it: a handler reading `args.b` cannot tell `{b: undefined}`
      // from `{}`, so these are one argument set and not two.
      if (raw === undefined) continue
      const encoded = canonicalizeToolArgs(raw, depth + 1)
      if (encoded === null) return null
      entries.push(`${JSON.stringify(key)}:${encoded}`)
    }
    return `{${entries.join(',')}}`
  }
  // A function, symbol or bigint cannot come out of validateToolInput, and a host
  // parseInput that returns one has handed over something no MAC can stand behind.
  return null
}

/**
 * sha256 of the canonicalized arguments, hex, or `null` when they cannot be
 * canonicalized. A null here is not an error to log and carry on from: it means this
 * call has no binding, so it has no confirmation, and the caller refuses it.
 */
export function hashToolArgs(args: Record<string, unknown>): string | null {
  const canonical = canonicalizeToolArgs(args)
  if (canonical === null) return null
  return createHmac('sha256', EMPTY_KEY).update(canonical).digest('hex')
}

/**
 * A keyless HMAC is just a hash with extra steps, but reusing `createHmac` keeps this
 * module to one primitive. The value is never a secret: it is an equality tag over
 * arguments that the MAC then binds under the real key.
 */
const EMPTY_KEY = Buffer.alloc(32)

/** `aitc1.<jti>.<exp>.<mac>` split into its parts, or null when it is not that. */
function parseToken(token: string): { jti: string; expiresAt: number; mac: string } | null {
  if (token.length > AI_TOOL_CONFIRMATION_TOKEN_MAX_LENGTH) return null
  const parts = token.split('.')
  if (parts.length !== 4) return null
  const [prefix, jti, exp, mac] = parts as [string, string, string, string]
  if (prefix !== AI_TOOL_CONFIRMATION_TOKEN_PREFIX) return null
  if (jti.length === 0 || mac.length === 0) return null
  if (!/^\d+$/.test(exp)) return null
  const expiresAt = Number(exp)
  if (!Number.isSafeInteger(expiresAt)) return null
  return { jti, expiresAt, mac }
}

/** The MAC over everything the confirmation binds. Newline-separated: no field can run into the next. */
function computeMac(
  macKey: Buffer,
  binding: ToolConfirmationBinding,
  jti: string,
  expiresAt: number
): string {
  return createHmac('sha256', macKey)
    .update(
      `${binding.tenantId}\n${binding.principalHash}\n${binding.toolName}\n${binding.argsHash}\n${jti}\n${expiresAt}`
    )
    .digest('hex')
}

/** Constant-time hex compare that cannot throw on a length mismatch. */
function macEquals(expected: string, presented: string): boolean {
  const a = Buffer.from(expected, 'utf8')
  const b = Buffer.from(presented, 'utf8')
  if (a.length !== b.length) return false
  return timingSafeEqual(a, b)
}
