import {
  CANONICAL_FORMATS,
  stableStringify,
  type CanonicalFormat,
  type ChecksumDisposition,
} from './worm_canonical.js'
import { assertNever } from '../sdk/assert_never.js'
import { renderChainKey, type WormChainKey } from './worm_chain_key.js'
import type { AuditActorType } from './tenant_audit_log.js'

/**
 * WRM-03's canonical serialisation: what the audit chain's checksum covers, declared rather than
 * written out.
 *
 * IT IS WRM-08's CONSTRUCT APPLIED TO A SECOND KEY SOURCE and not a second statement of it. That
 * invariant's whole argument is that a canonicaliser whose BODY is the field list lets a column
 * reach the table, the writer and the verifier while falling outside the checksum with every
 * behavioural test green, because the writer and the verifier agree with each other whatever they
 * agree on. So the same two declarations are here over `tenant_audit_logs`: a disposition map
 * `satisfies Record<keyof AuditChainEntry, ChecksumDisposition<AuditChainEntry>>`, which makes a new
 * column a compile error until somebody says how it renders or why it is out, and an ordered field
 * array held against the map's `canonical` keys in both directions.
 *
 * THE `format` ID IS SCOPED TO THIS RELATION AND THAT HAS TO BE SAID OUT LOUD. `CANONICAL_FORMATS`
 * is the shared vocabulary of ids and each subject dispatches its own canonicaliser, so `'1'` names
 * the ledger's serialisation on `worm_ledger` and THIS one on `tenant_audit_logs`: different texts
 * over different columns. That is what a per-table column means and it is coherent, since a row is
 * only ever recomputed by the relation it is in, but a reader who assumed the id was global would
 * read two rows as comparable when they are not. The byte golden is per subject for the same reason.
 *
 * `createdAt` IS INSIDE THE CHECKSUM AND THE LEDGER'S `created_at` IS NOT, which is a divergence
 * from the sibling worth the sentence. The ledger carries `occurred_at`, the event's own time, and
 * leaves `created_at` to the database default and outside the chain; this table has ONE time column
 * and the writer supplies it, so the row's time is covered. A column the database fills cannot be in
 * a checksum the writer computes before the insert, and a chain whose time is outside it is a chain
 * a superuser can re-date without breaking: the choice here is to supply the value rather than to
 * accept that.
 */

/** The non-chain fields an audit event supplies, which is the row as a caller writes it. */
export interface AuditChainRow {
  /** The tenant this row is about, or null for a platform row, which is the chain key's only input. */
  readonly tenantId: string | null
  readonly actorType: AuditActorType
  readonly actorId: string | null
  readonly action: string
  readonly metadata: Record<string, unknown> | null
  readonly ipAddress: string | null
  /** ISO time, supplied by the writer so it is inside the checksum. See this module's header. */
  readonly createdAt: string
}

/** A persisted audit row: the input plus the chain fields the chain chose. */
export interface AuditChainEntry extends AuditChainRow {
  readonly id: string
  /** The chain this row joins, derived from {@link AuditChainRow.tenantId} and nothing else. */
  readonly chain: WormChainKey
  /** The row's position in its chain, as exact decimal text, for WRM-08's reason. */
  readonly seq: string
  readonly format: CanonicalFormat
  readonly checksum: string
  readonly prevChecksum: string | null
}

/**
 * Every key of {@link AuditChainEntry}, dispositioned once, in one place.
 *
 * The four exclusions are the ledger's four and carry the same reasons, because they are facts about
 * a CHAIN rather than about either relation: a surrogate id says nothing an auditor can check, the
 * checksum cannot contain itself, the link is covered by being appended, and a flipped `format`
 * already reports `broken` because verification then recomputes under another canonicaliser.
 */
export const AUDIT_CHECKSUM_DISPOSITION = {
  tenantId: { kind: 'canonical', render: (e) => JSON.stringify(e.tenantId) },
  seq: { kind: 'canonical', render: (e) => e.seq },
  actorType: { kind: 'canonical', render: (e) => e.actorType },
  actorId: { kind: 'canonical', render: (e) => JSON.stringify(e.actorId) },
  action: { kind: 'canonical', render: (e) => e.action },
  metadata: { kind: 'canonical', render: (e) => stableStringify(e.metadata) },
  ipAddress: { kind: 'canonical', render: (e) => JSON.stringify(e.ipAddress) },
  createdAt: { kind: 'canonical', render: (e) => new Date(e.createdAt).toISOString() },
  chain: { kind: 'canonical', render: (e) => renderChainKey(e.chain) },
  id: {
    kind: 'excluded',
    why: 'a surrogate the writer mints per row, which carries no fact about the event and would make two otherwise identical rows differ for a reason no auditor can check',
  },
  checksum: {
    kind: 'excluded',
    why: 'the output of this very serialisation, so including it is not a choice but a circularity',
  },
  prevChecksum: {
    kind: 'excluded',
    why: 'the link is covered by being APPENDED to the canonical text rather than rendered inside it, which is what makes the chain a chain; rendering it here as well would hash the previous checksum twice and say nothing more',
  },
  format: {
    kind: 'excluded',
    why: 'a stored id flipped to another member of CANONICAL_FORMATS already reports `broken`, because verification then recomputes the row under a different canonicaliser, and that is the correct answer for an edited stored row',
  },
} as const satisfies Record<keyof AuditChainEntry, ChecksumDisposition<AuditChainEntry>>

/**
 * The canonical fields IN ORDER, which is the half the type system cannot hold.
 *
 * `tenantId` RENDERS THROUGH `JSON.stringify` AND THE LEDGER'S DOES NOT, which is the one rendering
 * difference between the two subjects and it is forced: `worm_ledger.tenant_id` is `NOT NULL` so its
 * value is always a string, and this column is nullable because a row with no tenant is exactly the
 * row this table exists for. A bare render would fold `null` and the empty string into one checksum,
 * which is `01-diagnosis.md`'s R6 inside the serialisation WRM-08 exists to pin. The three other
 * nullable fields render the same way for the same reason.
 *
 * `chain` IS APPENDED LAST, matching the ledger's own ordering decision, so a reader comparing the
 * two field lists sees the same shape: the row's own columns in the table's order, then the chain.
 */
export const AUDIT_CHAIN_FIELDS = [
  'tenantId',
  'seq',
  'actorType',
  'actorId',
  'action',
  'metadata',
  'ipAddress',
  'createdAt',
  'chain',
] as const satisfies readonly (keyof AuditChainEntry)[]

/** One of {@link AUDIT_CHAIN_FIELDS}. */
export type AuditChainField = (typeof AUDIT_CHAIN_FIELDS)[number]

/** The keys {@link AUDIT_CHECKSUM_DISPOSITION} calls `canonical`, derived rather than listed. */
type DispositionedCanonical = {
  [K in keyof typeof AUDIT_CHECKSUM_DISPOSITION]: (typeof AUDIT_CHECKSUM_DISPOSITION)[K] extends {
    kind: 'canonical'
  }
    ? K
    : never
}[keyof typeof AUDIT_CHECKSUM_DISPOSITION]

/**
 * The array and the map's `canonical` keys are the same set, held in BOTH directions.
 *
 * Without this the array is closed against deletion and open against addition: a new audit column
 * given a `canonical` disposition and a renderer, with the array left alone, falls outside the
 * checksum while the golden stays green, because the golden's fixture rows do not carry it. The two
 * directions need DIFFERENT plants, which is what WRM-08's own pair measured: a name in the array
 * the map calls `excluded` fires the first, and a `canonical` disposition the array lacks fires the
 * second. The `[X] extends [never]` wrappers are defensive rather than load-bearing, which
 * `worm_canonical.ts` records having measured in all three states.
 */
const _arrayFieldsAreAllDispositionedCanonical: [
  Exclude<AuditChainField, DispositionedCanonical>,
] extends [never]
  ? true
  : never = true
const _dispositionedCanonicalAreAllInTheArray: [
  Exclude<DispositionedCanonical, AuditChainField>,
] extends [never]
  ? true
  : never = true
void _arrayFieldsAreAllDispositionedCanonical
void _dispositionedCanonicalAreAllInTheArray

/** The fields of an entry this canonicaliser reads, which is every canonical field and nothing else. */
export type CanonicalAuditSource = Pick<AuditChainEntry, AuditChainField>

/**
 * The canonical text of one audit row under format `1`.
 *
 * An array and not an object, so there is no key-order ambiguity, built from
 * {@link AUDIT_CHAIN_FIELDS} and the map's renderers rather than from a literal list, which is the
 * point of the two declarations above.
 */
function auditFormat1(source: CanonicalAuditSource): string {
  return JSON.stringify(
    AUDIT_CHAIN_FIELDS.map((field) => {
      const disposition = AUDIT_CHECKSUM_DISPOSITION[field]
      // The narrowing is the set-equality assertion made local: every member of the array is
      // `canonical` in the map, which is what the two constants above hold, so this branch is the
      // only reachable one and the throw is here because a reader cannot see that from this line.
      if (disposition.kind !== 'canonical') {
        throw new Error(
          `WRM-03: "${field}" is in AUDIT_CHAIN_FIELDS and is not \`canonical\` in ` +
            `AUDIT_CHECKSUM_DISPOSITION. The two are held against each other at compile time in ` +
            `both directions, so reaching this means one of them was edited without the other and ` +
            `the assertion that holds them was removed with it.`
        )
      }
      return disposition.render(source as AuditChainEntry)
    })
  )
}

/**
 * The canonicaliser a stored format names, total over {@link CanonicalFormat}.
 *
 * IT IS `canonicalAuditChainFields` AND NOT `canonicalAuditFields`, which a guard decided rather
 * than a preference: the AI satellite's own chain declares a function of that second name in
 * `packages/ai/src/audit/ai_audit_writer.ts`, and `check-satellite-contract-debt.mjs` reported sol
 * publishing a name a satellite already owns the moment this module landed. Two different chains
 * answering to one spelling is the collision that guard exists for, and the cheaper of the two
 * repairs is this one, since sol's name was a commit old and no host depends on it: the alternative
 * was a declared debt row recording a clash nobody needed. `...ChainSourceFromDb` is renamed with it
 * for symmetry, although it collides with nothing, because a matched pair is what a reader expects.
 *
 * A `switch` with `assertNever` rather than a `Record` lookup, for the reason WRM-08 gives about its
 * own: `CANONICALISERS[stored] ?? current` is one line away, `noUncheckedIndexedAccess` adds no
 * `undefined` to a mapped type with literal keys, and that line recomputes an unknown-format row
 * under today's canonicaliser and reports it `broken`, which is a false accusation of tampering.
 */
export function canonicalAuditChainFields(
  format: CanonicalFormat,
  source: CanonicalAuditSource
): string {
  switch (format) {
    case '1':
      return auditFormat1(source)
    default:
      return assertNever(format, 'audit canonical format')
  }
}

/**
 * The stored row mapped back to the fields the canonicaliser reads.
 *
 * `seq` IS TAKEN AS TEXT AND NEVER THROUGH `Number`, for WRM-08's measured reason: the column is
 * `bigint`, the driver hands it back as a string, and `Number` was lossy past 2^53 on BOTH sides of
 * the comparison, so the chain verified while two positions shared a checksum.
 *
 * THE CHAIN IS TAKEN FROM `chain_key` AND NOT RE-DERIVED FROM `tenant_id`, which is what makes
 * verification mean anything: re-deriving it would recompute the key the writer SHOULD have written
 * and hash that, so a row whose stored `chain_key` says `platform` while its `tenant_id` names a
 * tenant would verify clean, which is the one disagreement the column exists to make visible.
 */
export function canonicalAuditChainSourceFromDb(
  db: Record<string, unknown>,
  chain: WormChainKey
): CanonicalAuditSource {
  const rawMeta = db.metadata
  const metadata =
    rawMeta === null || rawMeta === undefined
      ? null
      : typeof rawMeta === 'object'
        ? (rawMeta as Record<string, unknown>)
        : typeof rawMeta === 'string'
          ? (JSON.parse(rawMeta) as Record<string, unknown>)
          : null
  const text = (value: unknown): string | null =>
    value === null || value === undefined ? null : String(value)
  return {
    tenantId: text(db.tenant_id),
    chain,
    seq: String(db.seq),
    actorType: String(db.actor_type) as AuditActorType,
    actorId: text(db.actor_id),
    action: String(db.action),
    metadata,
    ipAddress: text(db.ip_address),
    createdAt: db.created_at instanceof Date ? db.created_at.toISOString() : String(db.created_at),
  }
}

/** The formats this build can render for this relation, which is WRM-08's shared vocabulary. */
export const AUDIT_CANONICAL_FORMATS = CANONICAL_FORMATS
