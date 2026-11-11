/**
 * What a companion session looks like at rest, and the one function allowed to
 * decide that a stored string is one.
 *
 * The rule this module exists to hold is the package's storage-version rule, and it
 * is the one a rolling deploy makes real: a version this build does not understand
 * is a clean refusal, never a partial interpretation, because two builds are
 * serving at once and the newer one may have added a field the older one would
 * silently drop.
 *
 * It differs from the idempotency store's single-literal form in exactly one way,
 * and the difference is argued rather than inherited. There, an entry lives sixty
 * seconds and a version miss costs a replay nobody notices. Here a person is
 * holding a phone for minutes while a rollout moves underneath them, so a single
 * literal would tell them the document they just photographed does not exist. So
 * this build declares TWO things: the version it WRITES, and the set it can READ.
 * A version enters the readable set one deploy before it becomes the write version,
 * which is the same dual-address-read-before-write route the idempotency store's
 * own docblock prescribes, made structural instead of remembered.
 */

/** What this build writes. One literal, changed only with a migration note. */
export const COMPANION_ENVELOPE_VERSION = 1

/**
 * What this build accepts. A superset of the write version during a rollout, never
 * a subset: shrinking it makes existing sessions unreadable, which is data loss
 * dressed as a version check.
 */
export const COMPANION_READABLE_ENVELOPE_VERSIONS: ReadonlySet<number> = new Set([1])

/**
 * The payload a phone contributed. Exactly one per session.
 *
 * `mediaType` is what the BYTES were found to be, never what the request declared.
 * The module that owns that rule says a declared type is whatever the client typed,
 * so this field is the output of an inspection rather than a copy of a header.
 */
export interface CompanionPayload {
  /** The detected media type, from the leading bytes. */
  readonly mediaType: string
  /** Base64 of the payload. Bounded before it was ever decoded. */
  readonly data: string
  /** Decoded byte length, so a reader bounds before it decodes. */
  readonly byteLength: number
  /** When the phone's write landed, ms since epoch. */
  readonly receivedAt: number
}

/**
 * One companion session at rest.
 *
 * Keyed by session id alone, with the owner INSIDE the record rather than in the
 * key, because the phone knows the session id and can never know the owner MAC. The
 * cost is that a user-scoped erasure has to read records to match them, which is
 * one SCAN and one MGET over a family that is small and short-lived by construction.
 */
export interface CompanionSessionRecord {
  /** The storage version this record was written under. */
  readonly v: number
  /** MAC of (tenant, principal): who may attach to this session. */
  readonly owner: string
  /** One-way hash of the principal, for the audit trail. Never the principal. */
  readonly principalHash: string | null
  /** When the desktop opened it, ms since epoch. Compared against an erasure tombstone. */
  readonly openedAt: number
  /** Absolute death, ms since epoch. A deadline, never a duration. */
  readonly expiresAt: number
  /**
   * Bumped when a payload lands. The client de-duplicates on it, which is what lets
   * every ambiguous case re-emit rather than reasoning about what was delivered.
   */
  readonly rev: number
  /** The contributed payload, or null while the session is still waiting for one. */
  readonly payload: CompanionPayload | null
}

/**
 * Parse a stored session record. TOTAL: every violation is a plain null.
 *
 * Null means "this build cannot read that", and every caller treats it the same
 * way: it does not deliver a partial frame, it does not consume the record, and it
 * does not delete it. A reconnect landing on a pod running the other build reads it
 * fine, and the record expires on its own TTL either way, so a version skew is a
 * delay rather than a loss.
 */
export function parseCompanionSession(raw: string | null): CompanionSessionRecord | null {
  if (typeof raw !== 'string' || raw.length === 0) return null
  let value: unknown
  try {
    value = JSON.parse(raw)
  } catch {
    return null
  }
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null
  const record = value as Record<string, unknown>

  if (!isReadableVersion(record.v)) return null
  if (!isNonEmptyString(record.owner)) return null
  if (record.principalHash !== null && !isNonEmptyString(record.principalHash)) return null
  if (!isEpoch(record.openedAt) || !isEpoch(record.expiresAt)) return null
  if (!Number.isInteger(record.rev) || (record.rev as number) < 0) return null

  const payload = parsePayload(record.payload)
  if (payload === undefined) return null

  return {
    v: record.v as number,
    owner: record.owner as string,
    principalHash: record.principalHash as string | null,
    openedAt: record.openedAt as number,
    expiresAt: record.expiresAt as number,
    rev: record.rev as number,
    payload,
  }
}

/**
 * Serialize a record for the store. The only writer, so `v` cannot be forgotten.
 *
 * The version is written AFTER the spread, not before. Before, a caller that
 * somehow carried a `v` of its own would win, which is the whole property this
 * function exists to hold; the type forbids it and the order is what makes the
 * claim true at runtime as well.
 */
export function serializeCompanionSession(record: Omit<CompanionSessionRecord, 'v'>): string {
  return JSON.stringify({ ...record, v: COMPANION_ENVELOPE_VERSION })
}

/**
 * Parse the payload arm. Returns `undefined` for "this record is unreadable" and
 * `null` for "there is legitimately no payload yet", which are different answers
 * and were worth two return values rather than one and a boolean.
 */
function parsePayload(value: unknown): CompanionPayload | null | undefined {
  if (value === null || value === undefined) return null
  if (typeof value !== 'object' || Array.isArray(value)) return undefined
  const payload = value as Record<string, unknown>
  if (!isNonEmptyString(payload.mediaType)) return undefined
  if (!isNonEmptyString(payload.data)) return undefined
  if (!Number.isInteger(payload.byteLength) || (payload.byteLength as number) < 0) return undefined
  if (!isEpoch(payload.receivedAt)) return undefined
  return {
    mediaType: payload.mediaType as string,
    data: payload.data as string,
    byteLength: payload.byteLength as number,
    receivedAt: payload.receivedAt as number,
  }
}

function isReadableVersion(value: unknown): boolean {
  return typeof value === 'number' && COMPANION_READABLE_ENVELOPE_VERSIONS.has(value)
}

function isNonEmptyString(value: unknown): boolean {
  return typeof value === 'string' && value.length > 0
}

/** A millisecond epoch: a safe positive integer. Rejects NaN, Infinity and 1e21. */
function isEpoch(value: unknown): boolean {
  return typeof value === 'number' && Number.isSafeInteger(value) && value > 0
}
