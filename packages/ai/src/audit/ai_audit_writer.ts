import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'
import { createHash } from 'node:crypto'
import { randomUUID } from 'node:crypto'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import AIException from '../runtime/ai_exception.js'
import {
  AI_AUDIT_ANCHOR_MODE_DEFAULT,
  AI_AUDIT_TABLE,
  AI_AUDIT_LOCK_PREFIX,
  AI_AUDIT_ANCHOR_TIMEOUT_MS,
  type AiAuditAnchorMode,
} from '../config/constants.js'
import {
  AI_PRINCIPAL_HASH_VERSION,
  AI_PRINCIPAL_HASH_VERSIONS,
  storedPrincipalMac,
  storedSourceMac,
  type AiPrincipalHashVersion,
  type PrincipalMac,
  type SourceMac,
} from './audit_seam.js'
import { qualifyBackofficeTable } from '@adonisjs-lasagna/sol/isolation'
import type { AuditLogDestination, AuditLogEntry } from '@adonisjs-lasagna/sol/audit'

/**
 * The append-only AI audit writer. Every chat / embedding /
 * retrieval choke point maps its frozen non-PII event onto an {@link AiAuditRow}
 * and hands it here. The writer serializes a per-tenant hash chain with a
 * transaction-scoped advisory lock, computes `seq`+`checksum` (so tampering that
 * slips past the DB triggers still breaks the chain), and writes the canonical row
 * FAIL-CLOSED: a write that cannot land emits `guard.ai_audit_write_failed` and
 * throws, never a silent success (the fail-closed matrix). The row lives in the
 * shared `backoffice` schema (it survives `tenant:purge-expired`, and the tenant
 * request role cannot DROP it), so this never routes through `tableLocation` and
 * needs no rowscope branch. Stateful only through the injected db, so it is a
 * container singleton (never `new`-ed per request).
 */

/** The minimal Lucid query surface the writer uses (injected, so it never value-imports the eager core barrel). */
export interface AuditQueryClient {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
  transaction<T>(callback: (trx: AuditQueryClient) => Promise<T>): Promise<T>
}

export interface AuditDb {
  connection(name: string): AuditQueryClient
}

/** One host audit destination (the kernel `AuditLogDestination` surface, narrowed). */
/**
 * A host audit destination, which is the KERNEL's contract under this package's name rather than a
 * second declaration of it.
 *
 * IT WAS A COPY UNTIL 2026-12-02 AND THE COPY WAS `13-audit-worm.md`'s WRM-06 FORK. This file
 * declared `{ readonly name: string; write(entry: AuditLogEntry): Promise<void> | void }`, the
 * kernel's v1 destination shape written out again, with its own docblock calling itself a narrowing;
 * `boot/ai_provider.ts` then assigned sol's real `AuditLogDestinationRegistry` into it. So a change
 * to the kernel's contract could not reach this package through a type, and WRM-06's change is
 * exactly that: `write` returns an `AuditSinkReceipt` now, and the structural assignment stopped
 * compiling, which is how the copy was found. An alias tracks the contract instead, so the next
 * change arrives as a compile error here rather than as a shape that silently diverges.
 */
export type AuditAnchorDestination = AuditLogDestination

/**
 * The host audit destination registry, narrowed to the one method this writer calls.
 *
 * THE NARROWING STAYS AND IS NOT THE FORK. What WRM-06 forbids outside sol is a second declaration
 * of the destination CONTRACT, and a read-only view of `list()` is not one: it exists so this module
 * does not value-import the kernel's registry class, which would drag its container binding into a
 * writer that must stay constructible in a bare process. The member type is the kernel's.
 */
export interface AuditAnchorRegistry {
  list(): readonly AuditLogDestination[]
}

export interface AiAuditWriterDeps {
  /** Resolve the Lucid db manager, for the backoffice connection + raw queries. */
  getDb: () => Promise<AuditDb>
  /** The backoffice connection name (the shared audit schema lives there). */
  connectionName: string
  /**
   * The backoffice SCHEMA name (`config.backofficeSchemaName`). The audit table's raw
   * SQL is qualified through {@link qualifyBackofficeTable} with this schema instead of
   * a hardcoded `backoffice.` literal, so a host that renames the schema is honored and
   * the fail-closed writer does not 503 every AI request on a renamed-backoffice host.
   */
  schemaName: string
  /**
   * The active tenancy scope id (the satellite ContextSeal). Raw queries bypass
   * the kernel ContextSeal, so the writer re-asserts the row tenant equals the
   * active scope. Returns undefined when no scope is bound (a background job), in
   * which case the caller-supplied tenant is trusted.
   */
  activeScopeTenantId: () => string | undefined
  /**
   * External anchoring: resolve the host's audit destination
   * registry so each committed row is fanned out to the operator's SIEM/WORM the
   * same way kernel audit is. Optional and injected (kept barrel-free), so a host
   * with no destinations pays nothing. Absent => no anchoring.
   */
  getDestinations?: () => Promise<AuditAnchorRegistry | undefined>
  /**
   * The bounded extension runner (the kernel `executeExtension`), injected so this
   * module never value-imports the eager core barrel. Used to time-bound each
   * destination write. Absent => no anchoring.
   */
  runExtension?: RunExtension
  /**
   * Where the fan-out happens relative to the request. Absent is
   * {@link AI_AUDIT_ANCHOR_MODE_DEFAULT}, which is today's behaviour.
   */
  anchorMode?: AiAuditAnchorMode
}

/**
 * The operations a row can belong to, and the outcomes it can carry, as VALUES.
 *
 * They are arrays rather than a union written inline because the union is not the
 * only thing that needs them: the query surface has to decide whether a caller's
 * `?op=` and `?outcome=` are words this trail uses at all, and a runtime check
 * cannot read a type. Written twice, they drift, and they did: the REST controller
 * carried a hand-written copy of the outcomes that was three long while the writer
 * produced five, so `?outcome=intent` matched nothing in its list, was dropped
 * without a word, and answered with every row in the trail. The caller counting
 * orphaned intent rows got a number that looked like an answer.
 *
 * Declared here rather than beside the query surface because this is where a new
 * outcome is invented. The union below is derived from these, so the value list and
 * the type cannot say different things.
 */
export const AI_AUDIT_OPS = [
  'chat',
  'embedding',
  'retrieval',
  'extraction',
  'tool',
  // The companion handoff. It reuses the neutral columns exactly as `tool` does, so
  // the positional checksum chain stays byte-identical and no migration is owed: the
  // `op` column is a plain string with no check constraint. It earns a place here
  // because the whole feature lives in Redis under a six-minute TTL, so without a row
  // the question "my scan never arrived" has no answer at all once the state is gone.
  'companion',
] as const

/** See {@link AI_AUDIT_OPS}. `intent` and `replayed` are the two the old copy was missing. */
export const AI_AUDIT_OUTCOMES = [
  'intent',
  'completed',
  'aborted',
  'failed_preflight',
  'replayed',
  // The extraction ran, cost real money and produced a real answer, and then a review
  // rule held it for a person. Neither of the two neighbours would be true: 'completed'
  // says the client got an answer, and 'failed_preflight' says nothing was spent.
  'held_for_review',
  // The semantic cache served an answer computed for a DIFFERENT caller. Distinct from
  // 'replayed', which is a caller's own answer returned to them: the difference is a
  // retry versus a disclosure, and it is the only fact that makes this feature
  // auditable at all. Like 'held_for_review' and the 'companion' op, this is a new
  // VALUE in an existing column, so `canonicalAuditFields` stays byte-identical, the
  // positional checksum chain is unbroken and no migration is owed.
  'shared_replay',
  // The semantic cache served an answer computed for a different caller AND for a
  // different question, admitted by the deployment's distance ceiling. Split off
  // 'shared_replay' on the same argument that split that one off 'replayed': the claim
  // being made about the customer's answer is different, and it is the one somebody
  // will eventually have to defend. New value, existing column, no migration.
  'near_replay',
] as const

/**
 * The non-PII fields a choke point supplies (the union of the four frozen audit
 * events). Principal and source are one-way SHA-256 hashes; no prompt, response,
 * query, document, or tool-argument/result text is ever carried. Fields not
 * applicable to an `op` take a neutral default (0 / false / null). A `tool` row
 * reuses neutral fields rather than adding columns, so the positional
 * checksum chain in {@link canonicalAuditFields} stays byte-identical. See the
 * load-bearing mapping note on `PgToolAuditSink`.
 */
export interface AiAuditRow {
  readonly tenantId: string
  readonly op: (typeof AI_AUDIT_OPS)[number]
  /**
   * `intent` is the durable pre-flight row written BEFORE an effect, and it is the
   * only outcome that is not a result. An `intent` with no later settled row is
   * exactly what a crashed mid-effect looks like, which is the point. `replayed`
   * marks an answer served from the idempotency cache: no egress happened, so
   * there is no intent to pair it with, but the client did receive an answer and
   * that has to be on the record.
   */
  readonly outcome: (typeof AI_AUDIT_OUTCOMES)[number]
  readonly reason: string | null
  readonly principalHash: PrincipalMac | null
  /**
   * THE SECOND DIGEST SLOT, AND IT IS NOT A `SourceMac`, which is a measured divergence from
   * A7 rather than a softening of it. The invariant predicted a single-purpose column and this
   * table has a shared one: `PgEmbeddingAuditSink` fills it with a document source digest,
   * `PgExtractionAuditSink` with the digest of the declared SCHEMA's name, and
   * `PgCompanionAuditSink` with a session digest. Branding it would leave two sinks casting a
   * value that is not a source MAC, or else redefine the brand to mean only "the seam touched
   * it", and a brand that admits anything is the theater this package refuses.
   *
   * So the brand sits where the threat is. `principalHash` is the attribution A7 is about, and
   * `AiEmbeddingAuditEvent.sourceHash` carries `SourceMac` at the one seam where this slot
   * really does hold a document source.
   */
  readonly sourceHash: string | null
  /**
   * WHICH derivation produced this row's two digests, stamped from
   * {@link AI_PRINCIPAL_HASH_VERSION} and never from a literal, which rule 4 of
   * `check-ai-principal-mac.mjs` holds.
   *
   * Required, like `fieldsVersion` beside it and for the same reason: a row constructed without
   * a deliberate version is a compile error rather than a row whose attribution nobody can read
   * later. It is stamped even when both digests are null, because a null attribution under a
   * declared derivation is a fact and `null` under no derivation is a guess.
   */
  readonly hashVersion: AiPrincipalHashVersion
  readonly provider: string | null
  readonly model: string | null
  readonly tokens: number
  readonly fragments: number
  readonly embeddingsCount: number
  readonly dimension: number
  readonly matchCount: number
  readonly idempotentReplay: boolean
  /** ISO event time, normalized into the checksum so it round-trips through timestamptz. */
  readonly occurredAt: string
  /**
   * Which canonical field set this row's checksum covers. Written as the CURRENT
   * {@link AI_AUDIT_FIELDS_VERSION} and read back per row on verify, so historical
   * rows keep verifying under the field set they were written with. Required on
   * purpose: a row constructed without a deliberate version is a compile error.
   */
  readonly fieldsVersion: AiAuditFieldsVersion
  /**
   * The model identifier the PROVIDER reported for this call, when it reported one
   * (`message_start.message.model` on Anthropic, `model` on an OpenAI-compatible
   * chunk). Distinct from `model`, which is what was ASKED for: a vendor silently
   * re-pointing an alias becomes visible after the fact only if both are recorded.
   */
  readonly modelVersion: string | null
  /** Wall-clock milliseconds for the operation. Already measured everywhere, never persisted before. */
  readonly latencyMs: number | null
  /** Populated by the currency cost governor. The gap between the two is the evidence it is calibrated. */
  readonly estimatedCostMicros: number | null
  readonly actualCostMicros: number | null
  /** Populated by the regulatory-profile engine: which obligations were in force for this request. */
  readonly policyDigest: string | null
  /**
   * How an extracted object came to be what it is, as JSON, or null.
   *
   * Only an extraction row carries one today, and the column is deliberately not
   * general-purpose: what may go in it is fixed by `buildDerivationTrace`, which can
   * describe an extraction without being able to quote it. A free-form details column
   * on an append-only trail is how a trail becomes a copy of the documents.
   */
  readonly derivation: string | null
}

/** A persisted audit row: the input plus the chain fields the writer computed. */
export interface AiAuditEntry extends AiAuditRow {
  readonly id: string
  readonly seq: number
  readonly checksum: string
  readonly prevChecksum: string | null
}

/**
 * The persisted column order (single source of truth for the INSERT binding order
 * and the fake's readback). `created_at` is omitted: it defaults to `now()` at the
 * database and is not part of the chain.
 */
export const AI_AUDIT_COLUMNS = [
  'id',
  'tenant_id',
  'seq',
  'checksum',
  'prev_checksum',
  'op',
  'outcome',
  'reason',
  'principal_hash',
  'source_hash',
  'provider',
  'model',
  'tokens',
  'fragments',
  'embeddings_count',
  'dimension',
  'match_count',
  'idempotent_replay',
  'occurred_at',
  'fields_version',
  'hash_version',
  'model_version',
  'latency_ms',
  'estimated_cost_micros',
  'actual_cost_micros',
  'policy_digest',
  'derivation',
] as const

const MAX_APPEND_ATTEMPTS = 3

/**
 * The `varchar` string columns of `ai_audit_logs`, and the width each migration declares.
 *
 * `derivation` is deliberately absent and that absence is checked rather than assumed: stub
 * `0006` declares it `table.text()`, which Postgres leaves unbounded, so a bound here would
 * truncate a complete account for no reason. Every other string column is `table.string(name)`
 * with no length, which knex renders as `varchar(255)`.
 *
 * TWO FACTS SHARE A NUMERAL AND THEY ARE NOT THE SAME FACT. 255 here is a COLUMN WIDTH. The
 * repo-wide `slice(0, 64)` on guard metadata is a different quantity that happens to collide
 * with `MAX_TOOL_DEFS = 64`, and `07-tools-hitl.md` carries that collision as known-uncaught
 * with the warning that a partial rename across its twenty-seven sites is strictly worse than
 * none. Nothing here is that number.
 */
export const AI_AUDIT_STRING_COLUMNS = [
  'op',
  'outcome',
  'reason',
  'provider',
  'model',
  'model_version',
] as const

export type AiAuditStringColumn = (typeof AI_AUDIT_STRING_COLUMNS)[number]

/** The declared width per column. A column named above with no bound does not compile. */
export const AI_AUDIT_COLUMN_BOUNDS: Record<AiAuditStringColumn, number> = {
  op: 255,
  outcome: 255,
  reason: 255,
  provider: 255,
  model: 255,
  model_version: 255,
}

/**
 * Which row field feeds each column, so the two spellings cannot drift apart.
 *
 * `Record` over the closed column array in one direction and `keyof AiAuditRow` in the other,
 * so a column with no field and a field the row no longer has are both compile errors. The one
 * row that is not an identity is `model_version`, and a hand-written mapping is exactly where a
 * rename would quietly stop bounding a column.
 */
const AI_AUDIT_STRING_FIELDS: Record<AiAuditStringColumn, keyof AiAuditRow> = {
  op: 'op',
  outcome: 'outcome',
  reason: 'reason',
  provider: 'provider',
  model: 'model',
  model_version: 'modelVersion',
}

/**
 * Bound every string column to its declared width, once, at the durable boundary.
 *
 * FAIL-OPEN AND ONLY HERE: it truncates rather than refusing, because the defect being fixed is
 * a row that does not survive. A value longer than its column raises `22001` inside the
 * transaction, the whole append fails, and `append` turns that into a fail-closed
 * `audit_write_failed` 503 on a request that had already done its work. Truncating a `reason`
 * loses the tail of a diagnostic string; refusing loses the row, the chain's next link, and the
 * request.
 *
 * WHY IT RUNS BEFORE THE CHECKSUM AND NOT IN `entryColumns`, which is where it reads more
 * naturally and would be WRONG. `auditChecksum(row, ...)` hashes the row's fields and `verify`
 * recomputes from the STORED row: bound the values after the hash and every truncated row
 * reports as a chain break, so a long `reason` would turn a working deployment's audit verify
 * red. The bound belongs on the row the checksum covers.
 *
 * The residue is honest and the invariant says so: a producer can still hand the sink a value
 * that gets truncated. What this guarantees is that the row survives, not that it is complete.
 */
export function boundAuditStrings(row: AiAuditRow): AiAuditRow {
  // Rebuilt by spreading rather than by casting a bag of unknowns back into the type. The first
  // spelling built a `Record<string, unknown>` and asserted it, which tsc refused outright
  // (TS2352), and that refusal is the right one: an assertion does not check the shape it
  // asserts, so a field renamed on `AiAuditRow` would have passed under it.
  let out = row
  for (const column of AI_AUDIT_STRING_COLUMNS) {
    const field = AI_AUDIT_STRING_FIELDS[column]
    const value = out[field]
    if (typeof value !== 'string') continue
    const bound = AI_AUDIT_COLUMN_BOUNDS[column]
    if (value.length <= bound) continue
    out = { ...out, [field]: value.slice(0, bound) }
  }
  return out
}

/**
 * The canonical field-set versions. Additive only: a published version is never
 * repurposed, so a row written in 2026 still verifies in 2036.
 */
export const AI_AUDIT_FIELDS_VERSIONS = [1, 2, 3, 4] as const
export type AiAuditFieldsVersion = (typeof AI_AUDIT_FIELDS_VERSIONS)[number]

/**
 * The canonical serializations the checksum covers, one per version. An array
 * (not an object) so there is no key-order ambiguity, with every value coerced to
 * a stable type so the string is byte-identical whether it is built from an
 * in-memory row (write) or a row read back through timestamptz/bigint columns
 * (verify).
 *
 * Table-driven from the first version bump rather than the third, deliberately. A
 * hand-written `if (version === 1)` branch grows one arm per schema change and
 * eventually one of them is subtly wrong; a `Record` keyed by the version union
 * makes a missing entry a compile error, and a v3 becomes one entry plus one
 * constant rather than a new branch in three call sites.
 *
 * v2 leads with the version marker itself, so flipping a persisted row's
 * `fields_version` breaks its checksum instead of silently re-interpreting it
 * under a field set it was never written with.
 */
export const CANONICAL_FIELD_SETS: Record<
  AiAuditFieldsVersion,
  (row: AiAuditRow, seq: number) => readonly AuditBind[]
> = {
  1: (row, seq) => [
    auditText(row.tenantId),
    auditCount(seq),
    auditText(row.op),
    auditText(row.outcome),
    auditNullableText(row.reason),
    auditNullableText(row.principalHash),
    auditNullableText(row.sourceHash),
    auditNullableText(row.provider),
    auditNullableText(row.model),
    auditCount(row.tokens),
    auditCount(row.fragments),
    auditCount(row.embeddingsCount),
    auditCount(row.dimension),
    auditCount(row.matchCount),
    auditFlag(row.idempotentReplay),
    auditInstant(row.occurredAt),
  ],
  2: (row, seq) => [
    auditCount(2),
    ...CANONICAL_FIELD_SETS[1](row, seq),
    auditNullableText(row.modelVersion),
    auditNullableInt(row.latencyMs),
    auditNullableInt(row.estimatedCostMicros),
    auditNullableInt(row.actualCostMicros),
    auditNullableText(row.policyDigest),
  ],
  // v3 adds the derivation trace, and it is inside the checksum for the same reason
  // every other field is: an account of an extraction that could be edited afterwards
  // without breaking the chain would be an account worth nothing. It leads with its
  // own version marker, exactly as v2 does, so flipping a row's `fields_version`
  // breaks its checksum instead of quietly re-reading it under a set it was never
  // written with.
  3: (row, seq) => [
    auditCount(3),
    ...CANONICAL_FIELD_SETS[2](row, seq),
    auditNullableText(row.derivation),
  ],
  // v4 adds the principal derivation's version, and it is INSIDE the checksum for a sharper
  // reason than the fields before it. The version is what tells a reader which derivation a
  // stored digest came from, so a row whose version could be edited without breaking its
  // checksum is a row whose attribution can be re-labelled: point a v1 digest at v2 and an
  // erasure selector derived under v2 stops matching it, which is the silent fail-open A7's
  // whole fix-order argument is about. It leads with its own version marker like v2 and v3, so
  // flipping a row's `fields_version` breaks its checksum rather than quietly re-reading it
  // under a set it was never written with.
  4: (row, seq) => [
    auditCount(4),
    ...CANONICAL_FIELD_SETS[3](row, seq),
    auditCount(row.hashVersion),
  ],
}

/** The current version every NEW row is written under. */
export const AI_AUDIT_FIELDS_VERSION: AiAuditFieldsVersion = 4

/**
 * A value that went through a coercion minter, which is the only thing that may be bound into the
 * chain table or folded into its checksum.
 *
 * ## The defect, and it is wider than the finding named
 *
 * `auditChecksum` hashes the row and the INSERT binds the row, and the two read the SAME fields
 * through DIFFERENT expressions. Seven columns were coerced on the hash side and bound RAW:
 * `tokens`, `fragments`, `embeddings_count`, `dimension`, `match_count`, `latency_ms` and
 * `occurred_at`. So a producer handing `tokens: "12"` hashed `Number("12") || 0` and bound the
 * STRING, and a producer handing `estimatedCostMicros: 12.5` hashed `Math.trunc(12.5)` and bound
 * `12.5` into a `bigint` column. The row then verifies against a checksum computed from values the
 * database never saw, which reads as tampering on the next walk: the chain reports a break on a
 * deployment nobody touched.
 *
 * The finding named two columns. All 26 are closed here, because the mechanism is not a list: the
 * same minter runs on both sides of every column, so the hashed value and the bound value come from
 * ONE expression rather than two that have to agree.
 *
 * ## Why the brand is on the bound VALUE and not on the row
 *
 * The first design branded `AiAuditRow`, so `canonicalAuditFields` could only be handed a
 * normalized one. The review broke it: `verify` calls `auditChecksum(rowFromDb(dbRow), ...)`, so
 * branding the row makes `rowFromDb` a second minter, and normalizing a row read back from the
 * database would truncate a stored value AT VERIFY TIME and mask the very divergence the chain
 * exists to catch. The brand moved off the row and onto the value, which is why `AiAuditRow`,
 * `rowFromDb`, `auditChecksum` and `canonicalAuditFields` keep their exact signatures and the
 * nine spec files calling `auditChecksum` with hand-built rows keep compiling.
 *
 * ## What it does NOT buy, which the invariant says in its own words
 *
 * It does not force picking the right column's value: `estimated_cost_micros: auditNullableInt(
 * entry.actualCostMicros)` typechecks, and that half stays a spec assertion. And the posture is
 * fail-OPEN on the value and fail-loud on the contract: refusing a non-integer here would turn a
 * host price-book typo into a 503 on every chat and extraction against that model, which is today's
 * behaviour and worse than recording a value one micro smaller.
 */
declare const AUDIT_BIND: unique symbol

export type AuditBind = (string | number | boolean | null) & { readonly [AUDIT_BIND]: true }

/**
 * The five minters, and the count is the vocabulary rather than a tally.
 *
 * Each one is a coercion the canonical fold ALREADY performed on the hash side, lifted so the bind
 * side can use the same expression. A 27th column cannot be added to either side without one,
 * which is the growth case the deleted key-set guard could not reach: it compared two lists of
 * names and said nothing about the values under them.
 */
function mintBind(value: string | number | boolean | null): AuditBind {
  return value as AuditBind
}

/** A required text column, as the fold reads it: a string, never undefined. */
export function auditText(value: string): AuditBind {
  return mintBind(String(value))
}

/** A nullable text column. `null` stays null, which is not the empty string. */
export function auditNullableText(value: string | null | undefined): AuditBind {
  return mintBind(value ?? null)
}

/**
 * A counted column, coerced the way the fold coerces it: `Number(x) || 0`.
 *
 * The `|| 0` is the fold's own expression and is kept rather than tightened, because tightening it
 * here would make the bound value disagree with the hashed one for exactly the inputs the fold
 * admits, which is the defect this invariant closes rather than a second one to open.
 */
export function auditCount(value: number): AuditBind {
  return mintBind(Number(value) || 0)
}

/** A boolean column. */
export function auditFlag(value: boolean): AuditBind {
  return mintBind(Boolean(value))
}

/**
 * A nullable numeric column, truncated to a whole value.
 *
 * This is today's `nullableInt`, which the canonical fold already called on four columns and the
 * bind side called on none. `null` stays `null` (absent is not zero: an unpriced request and a free
 * one must not hash alike), and anything non-finite collapses to `null` rather than `NaN`, which
 * `JSON.stringify` would render as `null` on one side and the driver might not on the other.
 */
export function auditNullableInt(value: number | null | undefined): AuditBind {
  if (value === null || value === undefined) return mintBind(null)
  const n = Number(value)
  return mintBind(Number.isFinite(n) ? Math.trunc(n) : null)
}

/** An ISO instant column, normalized so it round-trips through timestamptz. */
export function auditInstant(value: string): AuditBind {
  return mintBind(new Date(value).toISOString())
}

/**
 * The raw reading of a minted value, for the one place that needs the unbranded one: the canonical
 * serialization, which is JSON and cannot carry a brand.
 */
export function bindValue(bound: AuditBind): string | number | boolean | null {
  return bound as string | number | boolean | null
}

/** The canonical serialization for a row, under the version the row carries. */
export function canonicalAuditFields(row: AiAuditRow, seq: number): string {
  // The one place a minted value is unwrapped, and it has to be: the canonical string is JSON and
  // JSON cannot carry a brand. The signature is untouched, which is the review's correction about
  // where the brand may NOT go: `verify` recomputes from a row read back out of the database, so
  // a brand on the ROW would make `rowFromDb` a second minter and normalize a stored value at
  // verify time, masking the divergence the chain exists to catch.
  return JSON.stringify(CANONICAL_FIELD_SETS[row.fieldsVersion](row, seq).map(bindValue))
}

/** The chain checksum: sha256 over the canonical fields linked to the previous checksum. */
export function auditChecksum(row: AiAuditRow, seq: number, prevChecksum: string | null): string {
  return createHash('sha256')
    .update(canonicalAuditFields(row, seq) + '\n' + (prevChecksum ?? ''), 'utf8')
    .digest('hex')
}

/**
 * A signed-off point in a tenant's chain the incremental verify
 * folds FROM instead of restarting at `seq = 0`. Persisted by `tenant:ai:audit:archive`
 * into the `ai_audit_checkpoints` table; the seed here is that stored `{ seq, checksum }`.
 */
export interface AiAuditCheckpoint {
  readonly seq: number
  readonly checksum: string
}

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '23505'
}

/**
 * Whether a rejection was the bounded runner's DEADLINE rather than a destination saying no.
 *
 * Read by NAME and not by `instanceof`, for the reason every other narrow reader in this file is:
 * importing the kernel's error class would value-import the eager core barrel into a module the
 * request path loads. The kernel rethrows a distinguishable `ExtensionTimeoutError`, which is what
 * makes this split derivable at all rather than a guess, and a contracts-tier spec pins the double
 * this package tests with against the real `executeExtension`, without which the `timedOut`
 * assertion would be self-referential.
 */
export function isTimeoutRejection(error: unknown): boolean {
  const name = (error as { name?: unknown } | null)?.name
  return typeof name === 'string' && name.includes('Timeout')
}

/**
 * Read a persisted `fields_version` back as a known version. A row predating the
 * column reads NULL and is v1 by definition; an unrecognized value is ALSO
 * treated as v1 rather than trusted, so a tampered version cannot make a row
 * verify under a field set nobody wrote it with (it fails the checksum instead).
 */
/**
 * Which principal derivation this stored row was written under. NULL is version 1, because a row
 * written before the column existed carries the bare unkeyed digest by definition.
 */
function hashVersionFromDb(raw: unknown): AiPrincipalHashVersion {
  const n = Number(raw ?? 1)
  return (AI_PRINCIPAL_HASH_VERSIONS as readonly number[]).includes(n)
    ? (n as AiPrincipalHashVersion)
    : 1
}

function fieldsVersionFromDb(raw: unknown): AiAuditFieldsVersion {
  const n = Number(raw ?? 1)
  return (AI_AUDIT_FIELDS_VERSIONS as readonly number[]).includes(n)
    ? (n as AiAuditFieldsVersion)
    : 1
}

/** A nullable numeric column read back through the driver (bigint arrives as a string). */
function numberFromDb(raw: unknown): number | null {
  if (raw === null || raw === undefined) return null
  const n = Number(raw)
  return Number.isFinite(n) ? n : null
}

/**
 * Map a database row (snake_case, driver-typed) back to an {@link AiAuditRow}.
 *
 * EXPORTED SINCE A3 MOVED THE FOLD OUT, and its signature is untouched, which is the review's own
 * correction: branding the audit row would have made this function a second minter, and normalizing
 * a row read back from the database would truncate a stored value at verify time and MASK the very
 * divergence the chain exists to catch. The brand moved off the row and onto the bound value.
 */
export function rowFromDb(db: Record<string, unknown>): AiAuditRow {
  return {
    tenantId: String(db.tenant_id),
    op: db.op as AiAuditRow['op'],
    outcome: db.outcome as AiAuditRow['outcome'],
    reason: (db.reason ?? null) as string | null,
    principalHash: storedPrincipalMac((db.principal_hash ?? null) as string | null),
    sourceHash: (db.source_hash ?? null) as string | null,
    provider: (db.provider ?? null) as string | null,
    model: (db.model ?? null) as string | null,
    tokens: Number(db.tokens ?? 0),
    fragments: Number(db.fragments ?? 0),
    embeddingsCount: Number(db.embeddings_count ?? 0),
    dimension: Number(db.dimension ?? 0),
    matchCount: Number(db.match_count ?? 0),
    idempotentReplay: db.idempotent_replay === true || db.idempotent_replay === 't',
    occurredAt:
      db.occurred_at instanceof Date ? db.occurred_at.toISOString() : String(db.occurred_at),
    fieldsVersion: fieldsVersionFromDb(db.fields_version),
    hashVersion: hashVersionFromDb(db.hash_version),
    modelVersion: (db.model_version ?? null) as string | null,
    latencyMs: numberFromDb(db.latency_ms),
    estimatedCostMicros: numberFromDb(db.estimated_cost_micros),
    actualCostMicros: numberFromDb(db.actual_cost_micros),
    policyDigest: (db.policy_digest ?? null) as string | null,
    derivation: (db.derivation ?? null) as string | null,
  }
}

/**
 * What one fan-out did, counted rather than discarded.
 *
 * ## The defect, and it is an absence of information rather than a wrong answer
 *
 * `#anchorSafe` had an EMPTY catch and `#anchor` returned `void` after an `allSettled` whose
 * result was thrown away. So three different failures were indistinguishable from success: a
 * destination that rejects, a destination that hangs past the deadline, and
 * `getDestinations()` or `registry.list()` throwing, which escapes the kernel's own telemetry
 * span entirely. On a default deployment with no OTel SDK a permanently broken SIEM destination was
 * INVISIBLE: every AI request fanned out to nothing and said nothing.
 *
 * ## This is an honest weak mechanism, in those words
 *
 * It makes the failure observable and makes an empty catch on this file a `npm run check` failure.
 * It does NOT make it impossible for an operator to ignore the counter, and it does not make a
 * broken destination impossible. What it buys is that a permanently broken destination stops being
 * invisible, which is a smaller claim than the rest of this rail makes and is the whole of it.
 *
 * The fail-OPEN posture on the fan-out is unchanged and now explicit: the canonical row is already
 * durable by the time anything is fanned out, so failing the request buys no integrity.
 */
export interface AnchorOutcome {
  /** How many destinations were dialled. Zero means the registry never answered. */
  readonly attempted: number
  /** How many rejected or timed out. The guard fires on this being non-zero. */
  readonly failed: number
  /**
   * How many of the failures were DEADLINES rather than rejections.
   *
   * Split out because the kernel's `executeExtension` rethrows a distinguishable
   * `ExtensionTimeoutError`, which makes this derivable rather than invented, and because the two
   * mean different things to an operator: a rejection is a destination saying no, a deadline is a
   * destination saying nothing.
   */
  readonly timedOut: number
}

export default class AiAuditWriter {
  /** The `"schema"."ai_audit_logs"` reference, derived once from the configured schema. */
  readonly #table: string

  constructor(private readonly deps: AiAuditWriterDeps) {
    this.#table = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)
  }

  /**
   * Append one attributed row to the tenant's chain, fail-closed. Resolves to the
   * persisted entry (with the computed `seq`/`checksum`) so a caller can anchor or
   * inspect it. Throws `AIException('audit_write_failed')` (503) on any write
   * failure, after emitting `guard.ai_audit_write_failed`.
   */
  async append(unbounded: AiAuditRow): Promise<AiAuditEntry> {
    // THE DURABLE BOUNDARY, and the bound lives here once rather than at every producer. It
    // runs before anything reads the row, which includes the checksum: see
    // {@link boundAuditStrings} for why `entryColumns` would be the wrong place.
    const row = boundAuditStrings(unbounded)
    const active = this.deps.activeScopeTenantId()
    if (active !== undefined && active !== row.tenantId) {
      emitAiGuardEvent('guard.ai_scope_mismatch', {
        tenantId: row.tenantId,
        metadata: { op: row.op },
      })
      throw new AIException(
        'tenant_scope_mismatch',
        'Refusing an AI audit write: the row tenant does not match the active tenancy scope.'
      )
    }

    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)
    let entry: AiAuditEntry
    try {
      entry = await this.#appendChained(client, row)
    } catch (error) {
      if (error instanceof AIException) throw error
      emitAiGuardEvent('guard.ai_audit_write_failed', {
        tenantId: row.tenantId,
        metadata: { op: row.op },
      })
      throw new AIException(
        'audit_write_failed',
        'Refusing to complete the request: the AI audit row could not be written.',
        { cause: error }
      )
    }
    // The canonical row is committed. External anchoring is best-effort and MUST NOT fail the
    // request or re-trip the fail-closed guard, because the row is durable either way.
    //
    // WHERE THIS HAPPENS IS A DECLARED POSTURE NOW. `inline` awaits, which is what shipped and what
    // the kernel does at `audit_log_service.ts:61`; the panel refuted the framing that an inline
    // await violates a design principle, since the kernel awaits identically. `detached` starts the
    // fan-out and does not wait, which is the posture a host with slow destinations wants and which
    // no reading of the old code could express, because it was a property of where an `await` sat.
    const mode = this.deps.anchorMode ?? AI_AUDIT_ANCHOR_MODE_DEFAULT
    if (mode === 'inline') await this.#anchorSafe(entry)
    else void this.#anchorSafe(entry)
    return entry
  }

  /** The advisory-locked, hash-chained INSERT, with a bounded retry on a seq unique-violation. */
  async #appendChained(client: AuditQueryClient, row: AiAuditRow): Promise<AiAuditEntry> {
    let lastError: unknown
    for (let attempt = 1; attempt <= MAX_APPEND_ATTEMPTS; attempt++) {
      try {
        return await client.transaction(async (trx) => {
          // Serialize only this tenant's tail-read + insert; released at commit.
          await trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?))', [
            `${AI_AUDIT_LOCK_PREFIX}${row.tenantId}`,
          ])
          // chain-read: point (the tail, one row by tenant in seq order, under the advisory lock)
          // safe-sql: the schema-qualified table is validated by qualifyBackofficeTable; tenant_id is a ? bind.
          const tailRes = await trx.rawQuery(
            `SELECT seq, checksum FROM ${this.#table} WHERE tenant_id = ? ORDER BY seq DESC LIMIT 1`,
            [row.tenantId]
          )
          const tail = rowsOf(tailRes)[0]
          const seq = Number(tail?.seq ?? 0) + 1
          const prevChecksum = (tail?.checksum ?? null) as string | null
          const checksum = auditChecksum(row, seq, prevChecksum)
          const entry: AiAuditEntry = { ...row, id: randomUUID(), seq, checksum, prevChecksum }

          const values = entryColumns(entry)
          const placeholders = AI_AUDIT_COLUMNS.map(() => '?').join(', ')
          // chain-read: write (the append, which is the only write this package makes to the chain)
          // safe-sql: column list is a module constant; #table is qualified via qualifyBackofficeTable (validates the schema); every value is a ? bind.
          await trx.rawQuery(
            `INSERT INTO ${this.#table} (${AI_AUDIT_COLUMNS.join(', ')}) VALUES (${placeholders})`,
            AI_AUDIT_COLUMNS.map((col) => values[col])
          )
          return entry
        })
      } catch (error) {
        lastError = error
        // A seq collision means the advisory lock was bypassed (a replica, a
        // missed lock): re-read the tail and re-link rather than fail. The lock
        // makes this effectively unreachable; the retry keeps the chain gap-free.
        if (isUniqueViolation(error) && attempt < MAX_APPEND_ATTEMPTS) continue
        throw error
      }
    }
    throw lastError
  }

  /**
   * Anchor a committed row, never letting a broken destination touch the request, and never
   * letting a broken destination go unsaid either.
   *
   * THE CATCH IS NOT EMPTY ANY MORE, which is the half of A6 a scan can hold. It used to carry a
   * comment explaining that anchoring is best-effort, and the comment was true and the silence was
   * the defect: the two throws that reach HERE rather than the per-destination runner are
   * `getDestinations()` and `registry.list()`, both of which escape the kernel's telemetry span,
   * so a resolution failure was invisible on any deployment without an OTel SDK.
   *
   * `attempted: 0` is what that case reports, and it is a different fact from "no destinations are
   * configured", which also dials nothing: one is a host that wired none and the other is a host
   * whose registry would not answer.
   */
  async #anchorSafe(entry: AiAuditEntry): Promise<void> {
    let outcome: AnchorOutcome
    try {
      outcome = await this.#anchor(entry)
    } catch {
      // The error is NOT bound, and that is deliberate rather than lazy: a bound name this body
      // never reads is the shipped defect with a parameter attached, which is what rule 6 of
      // `check-ai-chain-verify.mjs` refuses. What an operator needs from here is that the registry
      // would not answer, and the message of a container resolution failure is not something a
      // guard event may carry.
      emitAiGuardEvent('guard.ai_audit_anchor_failed', {
        tenantId: entry.tenantId,
        metadata: {
          op: entry.op,
          attempted: 0,
          failed: 0,
          timedOut: 0,
          reason: 'registry_unreadable',
        },
      })
      return
    }
    if (outcome.failed > 0) {
      emitAiGuardEvent('guard.ai_audit_anchor_failed', {
        tenantId: entry.tenantId,
        metadata: {
          op: entry.op,
          attempted: outcome.attempted,
          failed: outcome.failed,
          timedOut: outcome.timedOut,
          reason: 'destination_failed',
        },
      })
    }
  }

  /**
   * Fan the committed row out to every host audit destination,
   * mapped onto the kernel `AuditLogEntry` shape so AI audit and kernel audit share
   * one SIEM/WORM stream. Each write is time-bounded and isolated (`allSettled`),
   * so a slow or throwing destination is contained. No destinations, or no
   * anchoring deps, costs nothing.
   */
  async #anchor(entry: AiAuditEntry): Promise<AnchorOutcome> {
    const getDestinations = this.deps.getDestinations
    const run = this.deps.runExtension
    const none: AnchorOutcome = { attempted: 0, failed: 0, timedOut: 0 }
    if (!getDestinations || !run) return none
    const registry = await getDestinations()
    if (!registry) return none
    const destinations = registry.list()
    if (destinations.length === 0) return none

    const logEntry = toAuditLogEntry(entry)
    const settled = await Promise.allSettled(
      destinations.map((dest) =>
        run(async (extension) => extension.complete(await dest.write(logEntry)), {
          label: `ai-audit:${dest.name}`,
          timeoutMs: AI_AUDIT_ANCHOR_TIMEOUT_MS,
        })
      )
    )
    // THE SETTLE IS READ NOW, where it used to be discarded. `allSettled` is still the right call,
    // because one rejecting destination must not stop the others; what was wrong was throwing its
    // answer away, which made a fleet of dead destinations indistinguishable from a healthy one.
    let failed = 0
    let timedOut = 0
    for (const result of settled) {
      if (result.status === 'rejected') {
        failed += 1
        // The DEADLINE split is derivable rather than invented: the kernel's `executeExtension`
        // rethrows a distinguishable `ExtensionTimeoutError`, and a name match is what this module
        // can read without value-importing the eager core barrel.
        if (isTimeoutRejection(result.reason)) timedOut += 1
        continue
      }
      // A DESTINATION THAT ANSWERED AND DID NOT ACCEPT THE ROW HAS NOT ANCHORED IT, which is the
      // next layer of the defect the comment above records. Counting a fulfilled promise as a
      // success was correct while `write` returned `void`, because there was nothing else to read;
      // `13-audit-worm.md`'s WRM-06 gives it a receipt, so a remote that REFUSED the row and one
      // that stored it are different values and folding them together here would throw away the
      // control the kernel just added, one package over. `deferred` counts as failed too, for this
      // function's own purpose: it reports whether the row is off the box, and a row waiting for a
      // retry is not.
      if (receiptAccepted(result.value)) continue
      failed += 1
    }
    return { attempted: destinations.length, failed, timedOut }
  }
}

/**
 * Whether a destination's answer says the row reached the remote.
 *
 * IT READS THE VALUE STRUCTURALLY AND DOES NOT IMPORT THE KERNEL'S PARSER, which is a deliberate
 * narrowness rather than a duplicate: `parseAuditSinkReceipt` decides WHICH non-acceptance a
 * malformed answer is, and this function needs one bit, did it land. A host on plain JavaScript can
 * still return anything, so the test is positive rather than negative: only an object whose `kind`
 * is exactly `accepted` counts, and `undefined` or a string or a missing kind all read as not
 * anchored, which is the fail-closed direction for a counter an operator alerts on.
 */
function receiptAccepted(value: unknown): boolean {
  return (
    value !== null && typeof value === 'object' && (value as { kind?: unknown }).kind === 'accepted'
  )
}

/**
 * Map a persisted AI audit entry onto the kernel `AuditLogEntry` a destination
 * receives. The action namespaces the op (`ai:chat` / `ai:embedding` /
 * `ai:retrieval`); the AI-typed non-PII fields ride in `metadata`; `actorId` is
 * the one-way principal hash; `ipAddress` is null. No prompt/response/query/doc
 * content is ever present (it is not on the entry).
 */
function toAuditLogEntry(entry: AiAuditEntry): AuditLogEntry {
  return {
    id: entry.id,
    tenantId: entry.tenantId,
    // The first-class 'ai' actor (core AuditActorType), not 'system': core added it
    // precisely so "the assistant did this" stays queryable and exportable rather
    // than buried among framework/system rows. A SIEM rule keyed on 'system' must be
    // updated to include 'ai' for the AI satellite's own anchored rows.
    actorType: 'ai',
    actorId: entry.principalHash,
    action: `ai:${entry.op}`,
    metadata: {
      op: entry.op,
      outcome: entry.outcome,
      reason: entry.reason,
      provider: entry.provider,
      model: entry.model,
      tokens: entry.tokens,
      fragments: entry.fragments,
      embeddingsCount: entry.embeddingsCount,
      dimension: entry.dimension,
      matchCount: entry.matchCount,
      idempotentReplay: entry.idempotentReplay,
      sourceHash: entry.sourceHash,
      seq: entry.seq,
      checksum: entry.checksum,
      fieldsVersion: entry.fieldsVersion,
      modelVersion: entry.modelVersion,
      latencyMs: entry.latencyMs,
      estimatedCostMicros: entry.estimatedCostMicros,
      actualCostMicros: entry.actualCostMicros,
      policyDigest: entry.policyDigest,
    },
    ipAddress: null,
    createdAt: entry.occurredAt,
  }
}

/**
 * The persisted values keyed by column name, in a shape the INSERT binds by column order.
 *
 * EVERY VALUE IS MINTED, AND THE SAME MINTER RUNS ON THE HASH SIDE. That is A5: the hashed value
 * and the bound value come from ONE expression rather than two that have to agree, and seven
 * columns disagreed. `tokens: entry.tokens` stops compiling because a bare `number` is not an
 * `AuditBind`, and so does `Number(row.tokens) || 0` inside a field set, which is the same
 * coercion written a second time.
 *
 * The growth case is closed by the compiler rather than by a list: a 27th column cannot be added to
 * either side without a minter, where the deleted key-set guard compared two lists of NAMES and
 * said nothing about the values under them. What is NOT closed is picking the right column's value,
 * since `estimated_cost_micros: auditNullableInt(entry.actualCostMicros)` typechecks, and that half
 * is a spec assertion in `security_ai_audit_chain_checksum.spec.ts`.
 */
function entryColumns(entry: AiAuditEntry): Record<(typeof AI_AUDIT_COLUMNS)[number], AuditBind> {
  return {
    id: auditText(entry.id),
    tenant_id: auditText(entry.tenantId),
    seq: auditCount(entry.seq),
    checksum: auditText(entry.checksum),
    prev_checksum: auditNullableText(entry.prevChecksum),
    op: auditText(entry.op),
    outcome: auditText(entry.outcome),
    reason: auditNullableText(entry.reason),
    principal_hash: auditNullableText(entry.principalHash),
    source_hash: auditNullableText(entry.sourceHash),
    provider: auditNullableText(entry.provider),
    model: auditNullableText(entry.model),
    tokens: auditCount(entry.tokens),
    fragments: auditCount(entry.fragments),
    embeddings_count: auditCount(entry.embeddingsCount),
    dimension: auditCount(entry.dimension),
    match_count: auditCount(entry.matchCount),
    idempotent_replay: auditFlag(entry.idempotentReplay),
    occurred_at: auditInstant(entry.occurredAt),
    fields_version: auditCount(entry.fieldsVersion),
    hash_version: auditCount(entry.hashVersion),
    model_version: auditNullableText(entry.modelVersion),
    latency_ms: auditNullableInt(entry.latencyMs),
    estimated_cost_micros: auditNullableInt(entry.estimatedCostMicros),
    actual_cost_micros: auditNullableInt(entry.actualCostMicros),
    policy_digest: auditNullableText(entry.policyDigest),
    derivation: auditNullableText(entry.derivation),
  }
}
