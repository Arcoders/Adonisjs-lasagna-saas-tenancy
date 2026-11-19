import type { HttpContext } from '@adonisjs/core/http'
import AIException from '../runtime/ai_exception.js'
import { AI_AUDIT_OPS, AI_AUDIT_OUTCOMES, type AiAuditRow } from './ai_audit_writer.js'
import type { AiAuditQueryFilter } from './ai_audit_reader.js'

/**
 * One parser turns a request into an audit query, and a time bound is a branded value.
 *
 * ## What was wrong, and it is a wrong-answer defect rather than an isolation one
 *
 * The controller read five query parameters with five different shapes of trust.
 * `narrow(raw, allowed, field)` opened with `if (typeof raw !== 'string' || raw.length === 0)
 * return undefined`, which reads as a courtesy and is the defect: `?op[]=chat&op[]=evil` arrives as
 * an ARRAY, every array is "not a string", so the filter was silently dropped and the query ran
 * UNFILTERED. The caller got a 200 carrying every row in the tenant's trail, with a count that
 * looked like an answer. The panel's correction stands and is the reason this is not an isolation
 * finding: the tenant is pinned from the request and re-asserted inside the reader, so no array
 * reaches another tenant's rows. What it reaches is the wrong answer to the question asked.
 *
 * `from` and `to` were worse in a quieter way. They were `string | undefined`, bound straight into
 * `occurred_at >= ?`, and nothing looked at them at all: `?from=nonsense` is a value PostgreSQL
 * refuses with a 22007, which surfaces as a 500 on an admin endpoint, and `?from=now` is a value
 * PostgreSQL ACCEPTS and resolves at query time, so two identical requests return different
 * answers and neither is wrong.
 *
 * ## The mechanism is a sole producer plus a brand, and the brand is not decoration
 *
 * `parseAuditQuery` is the only way to turn a request into an {@link AiAuditQueryFilter}, and it
 * has NO arm that returns `undefined` because it did not recognise a shape: every input either maps
 * to a typed value or throws `AIException('invalid_request')`, which is a 400. Fail-closed on an
 * admin default-deny endpoint: a malformed filter is a refusal, never a widened query.
 *
 * {@link IsoInstant} then carries a module-private `unique symbol`, so a time bound cannot be a
 * `string` that happens to look like one. That matters because the brand follows the TYPE rather
 * than the route, which is why the first scoping of this invariant was wrong: `AiAuditQueryFilter`
 * is also built by `tenant:ai:audit:export` and `tenant:ai:audit:archive` from `@flags.string`
 * values, and those bind into the same `occurred_at >= ?`. A route-level parser would have left
 * both commands exactly as they were.
 *
 * `scripts/check-ai-audit-query-parser.mjs` closes the two residues a type cannot: the
 * `request.input(` call outside this module, and the `as IsoInstant` cast that would forge a bound.
 */

/** The brand. Declared, never exported, and written only by {@link parseIsoInstant}. */
declare const ISO_INSTANT: unique symbol

/**
 * An ISO 8601 instant this package has actually parsed.
 *
 * It is a `string` at runtime and is bound as one, so nothing downstream changes; what changes is
 * that the only way to obtain one is to have been through the parser.
 */
export type IsoInstant = string & { readonly [ISO_INSTANT]: true }

/**
 * The timestamptz literals PostgreSQL resolves at QUERY time, which a filter may never carry.
 *
 * This is the user's decision of 2026-11-18, taken against the panel's reclassification of these
 * from a second defect to contract looseness. The reason it is a refusal: a filter meaning "now"
 * returns different answers to two identical audit queries, and an audit trail whose answer depends
 * on when the question was asked cannot support the one use it exists for. `epoch` and `-infinity`
 * are here for completeness rather than for danger, since a bound of the beginning of time is
 * merely useless; `today`, `yesterday` and `tomorrow` resolve against the SERVER's clock and
 * timezone, which is a second source of disagreement on top of the first.
 *
 * Matched case-insensitively and after trimming, because PostgreSQL accepts them that way.
 */
export const REFUSED_TIME_LITERALS = [
  'now',
  'today',
  'tomorrow',
  'yesterday',
  'infinity',
  '-infinity',
  'epoch',
  'allballs',
] as const

/**
 * Parse one ISO 8601 instant, or refuse naming the field.
 *
 * `Date.parse` is the admission test and is deliberately not a regular expression: the set of
 * strings PostgreSQL's timestamptz accepts and the set a regular expression describes are different
 * sets, and the one that matters is the set this package can also reason about. A value that
 * `Date.parse` cannot read is refused here rather than sent to the database to be refused there as
 * a 22007, which arrives at the caller as a 500.
 *
 * The parsed value is normalised to `toISOString()`, so a bound is in UTC with a fixed shape and
 * two spellings of the same instant cannot produce two different SQL binds.
 */
export function parseIsoInstant(raw: unknown, field: string): IsoInstant {
  if (typeof raw !== 'string') {
    throw new AIException(
      'invalid_request',
      `${field} must be an ISO 8601 instant, as one value rather than ${describe(raw)}.`
    )
  }
  const trimmed = raw.trim()
  if (trimmed.length === 0) {
    throw new AIException('invalid_request', `${field} must be an ISO 8601 instant, not empty.`)
  }
  if ((REFUSED_TIME_LITERALS as readonly string[]).includes(trimmed.toLowerCase())) {
    throw new AIException(
      'invalid_request',
      `${field} may not be "${trimmed}": PostgreSQL resolves it at query time, so two identical ` +
        `audit queries would return different answers. Send an explicit ISO 8601 instant.`
    )
  }
  const parsed = Date.parse(trimmed)
  if (Number.isNaN(parsed)) {
    throw new AIException(
      'invalid_request',
      `${field} is not an ISO 8601 instant: ${JSON.stringify(trimmed)}.`
    )
  }
  return new Date(parsed).toISOString() as IsoInstant
}

/**
 * The two time bounds of a COMMAND's flags, parsed together, or a refusal an operator can read.
 *
 * It exists because the brand follows the type: `tenant:ai:audit:export --from` and
 * `tenant:ai:audit:archive --to` are `@flags.string` values that bind into the same
 * `occurred_at >= ?` as the HTTP filter, and before this invariant they bound raw. The cheapest
 * escape from the compile error that produces is `as IsoInstant`, which is exactly what
 * `check-ai-audit-query-parser.mjs` bans, so this is the path that is left.
 *
 * It returns the refusal rather than throwing it, because a command's failure is an exit code and a
 * line, not a 400: an `AIException` escaping a command's `run` prints a stack trace at an operator
 * who mistyped a date.
 */
export function parseCommandBounds(flags: {
  from?: string | undefined
  to?: string | undefined
}):
  | { readonly ok: true; readonly bounds: { from?: IsoInstant; to?: IsoInstant } }
  | { readonly ok: false; readonly reason: string } {
  const bounds: { from?: IsoInstant; to?: IsoInstant } = {}
  for (const field of ['from', 'to'] as const) {
    const raw = flags[field]
    if (raw === undefined) continue
    try {
      bounds[field] = parseIsoInstant(raw, `--${field}`)
    } catch (error) {
      return { ok: false, reason: (error as Error).message }
    }
  }
  return { ok: true, bounds }
}

/**
 * Narrow a caller's filter value against a closed vocabulary, or refuse.
 *
 * MOVED HERE FROM THE CONTROLLER AND WITHOUT ITS FIRST LINE. It used to open with
 * `if (typeof raw !== 'string' || raw.length === 0) return undefined`, so an array, an object and a
 * number were all "not asked for" rather than "not a thing you may ask". Absent is still absent,
 * because the caller decides that by not sending the parameter at all, and this function is only
 * reached for a parameter that IS present.
 */
export function narrowToVocabulary<T extends string>(
  raw: unknown,
  allowed: ReadonlySet<T>,
  field: string
): T {
  if (typeof raw !== 'string') {
    throw new AIException(
      'invalid_request',
      `${field} must be one of ${[...allowed].join(', ')}, as one value rather than ${describe(raw)}.`
    )
  }
  if (!allowed.has(raw as T)) {
    throw new AIException('invalid_request', `${field} must be one of ${[...allowed].join(', ')}`)
  }
  return raw as T
}

/**
 * A positive integer page or limit, or a refusal.
 *
 * The reader CLAMPS these and will go on clamping them, which is the right posture there: a page
 * past the ceiling is a bounded read rather than a refusal. What it cannot do is tell a caller that
 * `?page=abc` was never a page: `clampInt` defaults a non-integer to 1 and answers page one, so a
 * paging bug reads as "there is nothing after page one". Refusing at the parser and clamping at the
 * reader are not redundant; they answer different questions.
 */
export function parseCount(raw: unknown, field: string): number {
  const value = typeof raw === 'string' || typeof raw === 'number' ? Number(raw) : Number.NaN
  if (!Number.isInteger(value) || value < 1) {
    throw new AIException(
      'invalid_request',
      `${field} must be a positive whole number, not ${describe(raw)}.`
    )
  }
  return value
}

/** A one-line, content-free description of a rejected value, for the refusal message. */
function describe(raw: unknown): string {
  if (Array.isArray(raw)) return `a list of ${raw.length}`
  if (raw === null) return 'null'
  if (raw === undefined) return 'nothing'
  return `a ${typeof raw}`
}

const OPS: ReadonlySet<AiAuditRow['op']> = new Set(AI_AUDIT_OPS)
const OUTCOMES: ReadonlySet<AiAuditRow['outcome']> = new Set(AI_AUDIT_OUTCOMES)

/**
 * The ONE producer of an audit query from a request.
 *
 * `tenantId` is the caller's, pinned by the controller from the resolved request tenant and never
 * read from the query string: an audit read over HTTP is always this tenant's, and the reader
 * re-asserts that against the active scope. Everything else is optional, and a parameter that is
 * PRESENT is parsed rather than tolerated.
 *
 * THE ONLY `request.input(` CALLS IN THIS PACKAGE ARE HERE, held by a scan with no allowlist. That
 * is possible only because all nine sites were in one controller and all nine moved; an allowlist a
 * new controller can be added to is not a reintroduction guard, which is also why `request.body(`
 * is deliberately NOT banned: seven legitimate sites already feed `parse*Body` parsers.
 */
export function parseAuditQuery(ctx: HttpContext, tenantId: string): AiAuditQueryFilter {
  const read = (name: string): unknown => ctx.request.input(name)
  const present = (name: string): boolean => read(name) !== undefined

  return {
    tenantId,
    ...(present('op') ? { op: narrowToVocabulary(read('op'), OPS, 'op') } : {}),
    ...(present('outcome')
      ? { outcome: narrowToVocabulary(read('outcome'), OUTCOMES, 'outcome') }
      : {}),
    ...(present('principalHash')
      ? { principalHash: parsePrincipalHash(read('principalHash')) }
      : {}),
    ...(present('from') ? { from: parseIsoInstant(read('from'), 'from') } : {}),
    ...(present('to') ? { to: parseIsoInstant(read('to'), 'to') } : {}),
    ...(present('page') ? { page: parseCount(read('page'), 'page') } : {}),
    ...(present('limit') ? { limit: parseCount(read('limit'), 'limit') } : {}),
  }
}

/**
 * A principal digest as the trail stores it: 64 lowercase hex characters.
 *
 * It was `typeof principalHash === 'string' && principalHash.length > 0`, which is a bound value in
 * SQL and therefore safe, and which answers zero rows for every input a human would mistype. That
 * is the one answer this filter must not give quietly, because "no rows" is indistinguishable from
 * "this person did nothing". The shape is fixed by `auditPrincipalMac` and by the `char(64)` column,
 * so a value that cannot be one is a malformed request and not an empty result.
 */
export function parsePrincipalHash(raw: unknown): string {
  if (typeof raw !== 'string' || !/^[0-9a-f]{64}$/.test(raw)) {
    throw new AIException(
      'invalid_request',
      `principalHash must be the 64-character hex digest the trail stores, as one value rather ` +
        `than ${describe(raw)}${typeof raw === 'string' ? ` of ${raw.length} character(s)` : ''}. ` +
        `A value that cannot be a digest would match zero rows, which reads exactly like "this ` +
        `principal did nothing".`
    )
  }
  return raw
}
