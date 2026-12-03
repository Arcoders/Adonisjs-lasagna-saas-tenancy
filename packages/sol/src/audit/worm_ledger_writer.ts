import { qualifyBackofficeTable } from '../isolation/backoffice_table.js'
import { PG_RETRYABLE_CONSTRAINTS } from '../isolation/pg_error.js'
import { WORM_LEDGER_TABLE } from './immutable_tables.js'
import { recordWormWriterSeam } from './unpublished/worm_seam_report.js'
import {
  admitChainScope,
  appendFailClosed,
  verifyChain,
  type ChainSubject,
} from './unpublished/chain_core.js'
import type { WormWriteScope } from './worm_write_scope.js'
import {
  wormAppendFunction,
  wormChainsFunction,
  wormTailFunction,
} from './unpublished/worm_append.js'
import type { WormChainKey } from './worm_chain_key.js'
import {
  canonicalWormFields,
  type CanonicalFormat,
  type CanonicalWormSource,
} from './worm_canonical.js'
// THE THREE REFUSALS MOVED TO `chain_errors.ts` ON 2026-12-03 and are imported here rather than
// re-exported: they are the CHAIN's refusals now, thrown by the mechanics both of sol's chained
// relations run, and a module that both writers call cannot import its errors from one of them.
// `/audit` owns this whole directory, so the barrel publishes them from there under the same three
// names, which is the only half a host can see.
import { WormLedgerWriteError } from './chain_errors.js'

/**
 * The shared append-only WORM ledger writer. A per-tenant sha256 hash chain in the
 * shared `backoffice` schema, keyed by a `tenant_id` column with
 * `UNIQUE(tenant_id, seq)`, generalized from the AI audit writer's proven pattern
 * so the platform has ONE hash-chain implementation, not a fork per satellite.
 *
 * It serializes each tenant's tail-read + insert under a transaction-scoped
 * advisory lock, computes `seq` + `checksum` (so tampering that slips past the DB
 * triggers still breaks the chain), and writes FAIL-CLOSED: a row that cannot land
 * throws, never a silent success. Because the row lives in `backoffice` and is
 * keyed by a `tenant_id` column, this never routes through `tableLocation`, so it
 * survives `tenant:purge-expired` and the tenant request role cannot DROP it.
 *
 * It stores NON-PII only: a one-way `subject_hash`, the governance `category`, the
 * `action`, a `reason`, and a non-PII `metadata` object. Callers that carry a data
 * subject hash it before appending. Stateful only through the injected db, so it
 * is a container singleton (never `new`-ed per request). The DB seam is injected so
 * this module never value-imports the eager `/services` barrel and stays safe in a
 * bare unit runner.
 */

const WORM_LEDGER_LOCK_PREFIX = 'worm_ledger:'
const MAX_APPEND_ATTEMPTS = 3

/**
 * The persisted column order (single source of truth for the INSERT binding order
 * and a fake's readback). `created_at` is omitted: it defaults to `now()` at the
 * database and is not part of the chain.
 *
 * `chain_key` and `format` joined it with WRM-10 and WRM-08. `chain_key` is the column the chain's
 * uniqueness is now keyed on, `UNIQUE (chain_key, seq)` replacing `UNIQUE (tenant_id, seq)`, and
 * `tenant_id` stays because it is what the row policy reads and what a tenant's own query filters on:
 * the two columns answer different questions and the chain key is derived from the tenant rather than
 * replacing it. `format` is the id of the canonicaliser the row's checksum was computed under, which
 * is what lets a build say "I cannot recompute this" instead of "this row was tampered with".
 */
export const WORM_LEDGER_COLUMNS = [
  'id',
  'tenant_id',
  'chain_key',
  'seq',
  'format',
  'checksum',
  'prev_checksum',
  'action',
  'subject_hash',
  'category',
  'reason',
  'metadata',
  'occurred_at',
] as const

/** The minimal Lucid query surface the writer uses (injected, barrel-free). */
export interface WormQueryClient {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
  transaction<T>(callback: (trx: WormQueryClient) => Promise<T>): Promise<T>
}

export interface WormDb {
  connection(name: string): WormQueryClient
}

/** The non-PII fields an event supplies. `subjectHash` is a one-way digest, never a raw subject. */
export interface WormLedgerRow {
  readonly tenantId: string
  /** The event kind, namespaced, e.g. 'crypto:shred:pending' | 'governance:consent:grant'. */
  readonly action: string
  /** A one-way hash of the data subject (non-PII), or null for a tenant-level event. */
  readonly subjectHash: string | null
  /** The governance category this event concerns, or null. */
  readonly category: string | null
  /** The legal basis / reason, for the audit trail, or null. */
  readonly reason: string | null
  /** Non-PII structured extras (counts, references). Canonicalized (sorted keys) in the checksum. */
  readonly metadata: Record<string, unknown>
  /** ISO event time, normalized into the checksum so it round-trips through timestamptz. */
  readonly occurredAt: string
}

/**
 * A persisted ledger row: the input plus the chain fields the writer computed.
 *
 * `seq` IS A DECIMAL STRING AND NOT A NUMBER, which is WRM-08's second breaking half and is not
 * fastidiousness. The column is `bigint`, the driver hands it back as a string, and the old code
 * called `Number(seq)` on the way into the checksum and `Number(dbRow.seq)` on the way out, so two
 * positions of a chain past `Number.MAX_SAFE_INTEGER` collapsed onto one value and therefore onto
 * one checksum. `tests/fixtures/worm/canonical-golden.txt` carried that collision as two records
 * rendering identical bytes; they differ now, which is the null arm of WRM-08's second mutant.
 */
export interface WormLedgerEntry extends WormLedgerRow {
  readonly id: string
  /** The chain this row joins, derived from {@link WormLedgerRow.tenantId} and nothing else. */
  readonly chain: WormChainKey
  /** The row's position in its chain, as exact decimal text. */
  readonly seq: string
  /** The canonicaliser this row's checksum was computed under. */
  readonly format: CanonicalFormat
  readonly checksum: string
  readonly prevChecksum: string | null
}

/** Where a chain first fails a verification walk. */
export interface WormBreak {
  readonly chain: WormChainKey
  readonly seq: string
  readonly reason: 'gap' | 'prev_link' | 'checksum'
}

/**
 * The position a verification walk reached, so the next run can resume from it.
 *
 * It exists because WRM-02's `incomplete` would otherwise be a verdict an operator can do nothing
 * with: "I stopped" is only actionable beside "and here is where".
 */
export interface WormAnchor {
  readonly chain: WormChainKey
  readonly seq: string
  readonly checksum: string
}

/** What a verification walk may spend. Both members are required and neither has a default. */
export interface WormVerifyBudget {
  /** The most rows the walk may read. */
  readonly rows: number
  /** The most wall-clock milliseconds the walk may spend. */
  readonly ms: number
}

/**
 * WRM-02's verdict, with a member for "I did not finish" and one for "I cannot recompute this".
 *
 * WHAT THIS REPLACES IS `{ ok: boolean; checked: number; break?: WormVerifyBreak }`, and with it
 * three situations collapsed into one reassuring answer. `ok: true` was returned by a walk that found
 * nothing wrong, by a walk over an empty table, and, once a budget existed, by a walk that stopped
 * early: the return type had no room for "I could not measure", so the value that means "intact"
 * stood in for it. That is `01-diagnosis.md`'s condition two on the audit surface, and the audit
 * surface is where it costs the most, because the reader of a green tick is an auditor.
 *
 * `unverifiable` IS WRM-08's FIFTH MEMBER and is not a failure either. A row whose stored `format` is
 * not a member of `CANONICAL_FORMATS` cannot be recomputed by this build at all, and reporting it
 * `broken` would be a false accusation of tampering, which is the failure an operator is least
 * equipped to unpick and the worst outcome this invariant has available.
 */
export type WormVerifyResult =
  | { readonly kind: 'intact'; readonly checked: number; readonly through: WormAnchor }
  | { readonly kind: 'empty' }
  | { readonly kind: 'broken'; readonly checked: number; readonly at: WormBreak }
  | {
      readonly kind: 'incomplete'
      readonly checked: number
      /**
       * Where to resume, or `null` when the budget was spent before the first row was verified.
       *
       * DIVERGENCE FROM WRM-02's WRITTEN SHAPE, which declares this required, named here because the
       * block says a divergence belongs where a reader meets it. A time budget can expire between
       * the query returning and the first row being checked, and a required anchor would then have
       * to be INVENTED: the walk would report a position it never reached, which a resume would
       * start after and would therefore skip. `null` is the explicit representation of "no position
       * reached", which is the opposite of folding it into one, and `checked: 0` says the same thing
       * from the other side. A budget that can verify nothing BY CONSTRUCTION is refused at the
       * boundary instead, so this arm is reachable only by a walk that ran out of time.
       */
      readonly through: WormAnchor | null
      readonly reason: 'row-budget' | 'time-budget'
    }
  | {
      readonly kind: 'unverifiable'
      readonly checked: number
      /**
       * The row's position as the COLUMNS carry it, which is text in both columns.
       *
       * DIVERGENCE FROM WRM-08's WRITTEN SHAPE, which declares a {@link WormBreak} here. A
       * `WormBreak` carries a parsed {@link WormChainKey}, and one of the two reasons below is that
       * the chain key is the thing this build cannot read, so constructing one would mean inventing
       * the very value the verdict exists to report as unreadable.
       */
      readonly at: { readonly chainKey: string; readonly seq: string }
      /**
       * `unknown-chain-key` is not in WRM-08's list and could not have been: WRM-10's `chain_key` is
       * a `text` column read back as a `string` exactly as `format` is, so it has the same
       * unreadable state and the same correct answer, and that column did not exist when WRM-08 was
       * written.
       */
      readonly reason: 'unknown-canonical-format' | 'unknown-chain-key'
      /** The value that could not be read, so an operator can see what is in the column. */
      readonly stored: unknown
    }
  | {
      /**
       * The walk could not SEE the chain, which is a different thing from the chain being empty and
       * a different thing again from a row it could not recompute.
       *
       * OBSERVED 2026-12-03 IN THE INTEGRATION TIER'S FIRST RUN, which is the only reason this
       * member exists and is why it is the sixth rather than one of the original five. `verify`
       * reads the table with a direct `SELECT`, and a member of `IMMUTABLE_TABLES` is reachable by
       * the runtime role only through ISO-13's tenant policy, so a walk made on the connection a
       * host SERVES with, outside any claim, saw no row and returned `empty`: the verdict that means
       * the chain has no rows was standing in for "I could not see", which is `{ ok: true }`
       * standing in for "I could not measure" one layer out and in the same function.
       *
       * THE WORSE HALF WAS NOT THE EMPTY TABLE AND IS WHY THE DETECTION IS A ROSTER. A session
       * carrying ONE tenant's claim sees that tenant's chain and no other, so a fleet-wide walk
       * reported `intact` over one chain of however many exist, which is a green tick an auditor
       * reads as "the whole ledger verifies". `sol_worm_chains` is a definer read that names every
       * chain and its tail, so both states are now provable: `empty` means the roster is empty and
       * this means the roster named chains the walk did not reach the end of.
       */
      readonly kind: 'unreadable'
      readonly checked: number
      /**
       * `row-security` is the observed case: the roster names a chain the direct read did not
       * return whole. `no-chain-route` is the host whose install predates the roster function, where
       * `verify` cannot distinguish the two states at all and says so rather than guessing: a build
       * that reported `empty` there would be making exactly the claim this member exists to refuse.
       */
      readonly reason: 'row-security' | 'no-chain-route'
      /** The chains the roster named and the walk did not see whole. Empty for `no-chain-route`. */
      readonly chains: readonly string[]
    }

/** The members of {@link WormVerifyResult}, so a consumer can build a `Record` over them. */
export const WORM_VERDICT_KINDS = [
  'intact',
  'empty',
  'broken',
  'incomplete',
  'unverifiable',
  'unreadable',
] as const

/** One of {@link WORM_VERDICT_KINDS}. */
export type WormVerdictKind = (typeof WORM_VERDICT_KINDS)[number]

// `WormLedgerWriteError`, `WormLedgerScopeError` and `WormLedgerUnscopedError` are declared in
// `chain_errors.ts` as of 2026-12-03, with the reason in that file's own header and the
// published names unchanged. The link above this comment is the only thing that moved.

export interface WormLedgerWriterDeps {
  /** Resolve the Lucid db manager, for the backoffice connection + raw queries. */
  getDb: () => Promise<WormDb>
  /** The backoffice connection name (the shared ledger schema lives there). */
  connectionName: string
  /**
   * The backoffice SCHEMA name (`config.backofficeSchemaName`). The ledger's raw SQL
   * is qualified through `qualifyBackofficeTable` with this schema instead of a
   * hardcoded `backoffice.` literal, so a host that renames the schema is honored and
   * the fail-closed writer does not 503 on a renamed-backoffice deployment.
   */
  schemaName: string
  /**
   * WRM-07's seam: what scope this append is being made in, as one of four STATEMENTS.
   *
   * IT IS REQUIRED, AND THAT IS THE INVARIANT. The carried field was
   * `activeScopeTenantId?: () => string | undefined`, consumed by a comparison whose docblock said
   * that an absent answer "trusts the caller-supplied tenant": a host that never wired the seam, a
   * cron job with no scope, and a caller that dropped the scope on purpose all arrived as the same
   * `undefined` and all three got the most trusting of the three treatments. Required under `strict`,
   * the field can be neither omitted nor satisfied with an explicit `undefined`, and
   * {@link WormWriteScope} has no member meaning "I have no answer", so the unwired seam has no
   * representation left rather than a default.
   *
   * SOL SHIPS THE ANSWER IT WANTS WIRED, `solActiveScope`, and does not import it here: this module
   * is published and constructible in a process that has booted no application, and the scope reader
   * is not. `check-worm-writer-scope-seam.mjs` forbids any construction inside sol from passing
   * anything else, and the doctor reports by reference identity which seam a host wired.
   */
  activeScope: () => WormWriteScope
  /**
   * Whether this host has acknowledged appends made with no tenancy scope, which is
   * `MultitenancyConfig.acknowledgeUnscopedAuditAppends` and the only posture the four members
   * above admit a flag for.
   *
   * IT IS A REQUIRED BOOLEAN AND NOT AN OPTIONAL ONE, for the same reason as the seam: an omitted
   * acknowledgement and a declined one are the same state, and this invariant exists because the two
   * were reached by omitting a field. `false` is the fail-closed posture WRITTEN DOWN, which is what
   * section 8's decision 4 asks for, and the cost of that default is real rather than theoretical:
   * every scheduled job, CLI command and migration that writes an audit row is in the `unscoped`
   * state, so a host either passes a scope or says in its configuration that it will not.
   */
  acknowledgeUnscopedAuditAppends: boolean
}

// `stableStringify`, `canonicalWormFields` and `wormChecksum` moved to `worm_canonical.ts` with
// WRM-08. They were here, and the canonicaliser's BODY was the field list: the set of columns inside
// the checksum was eight arguments to `JSON.stringify` and nothing held it against the columns the
// table has, so a column could reach the writer, the table and the verifier while falling outside the
// checksum with every behavioural test green. They are still published from `/audit`, through the same
// barrel, because the entry owns the whole directory.

// `rowsOf` MOVED TO `unpublished/chain_core.ts` with the mechanics that call it. It is not
// re-exported here: this module has no reader for it any more, and a second export of one
// function through two modules of one entry is the ESM conflict `02-boundary.md` measures.

// `isUniqueViolation` was here and it is gone, which is WRM-09. It read
// `(error as { code?: string } | null)?.code === '23505'` and answered a question nobody asked, "was
// something unique violated", where the loop needs "did MY OWN sequence collide": a 23505 from any
// other constraint was retried three times against an append-only chain, spending the budget the real
// collision needs and able to mask it. `retryOnConstraint` in `isolation/pg_error.ts` takes the
// constraint as a REQUIRED argument, so the undiscriminated question is not one sol's own code can
// ask any more, and WRM-10's rename of that constraint is exactly the kind of change the old
// predicate could not have noticed.

/**
 * Map a database row (snake_case, driver-typed) back to the fields a canonicaliser reads.
 *
 * `seq` IS TAKEN AS TEXT AND NEVER THROUGH `Number`. The column is `bigint` and the driver hands it
 * back as a string, so `String(db.seq)` is exact where `Number(db.seq)` was lossy past 2^53, and that
 * lossiness was on BOTH sides of the comparison this function feeds: the write coerced and the verify
 * coerced identically, so the chain verified and two different positions shared a checksum.
 *
 * THE CHAIN IS TAKEN FROM `chain_key` AND NOT RE-DERIVED FROM `tenant_id`, which is the half that
 * makes verification mean anything. Re-deriving it would recompute the key the writer SHOULD have
 * written and hash that, so a row whose stored `chain_key` says `platform` while its `tenant_id`
 * names a tenant would verify clean: the one disagreement the column exists to make visible. The
 * caller gets the parse's refusal and decides, because a chain key this build cannot read is the
 * same class of answer as a format it cannot render.
 */
function canonicalSourceFromDb(
  db: Record<string, unknown>,
  chain: WormChainKey
): CanonicalWormSource {
  const rawMeta = db.metadata
  const metadata =
    rawMeta && typeof rawMeta === 'object'
      ? (rawMeta as Record<string, unknown>)
      : typeof rawMeta === 'string'
        ? (JSON.parse(rawMeta) as Record<string, unknown>)
        : {}
  return {
    tenantId: String(db.tenant_id),
    chain,
    seq: String(db.seq),
    action: String(db.action),
    subjectHash: (db.subject_hash ?? null) as string | null,
    category: (db.category ?? null) as string | null,
    reason: (db.reason ?? null) as string | null,
    metadata,
    occurredAt:
      db.occurred_at instanceof Date ? db.occurred_at.toISOString() : String(db.occurred_at),
  }
}

export default class WormLedgerWriter {
  /**
   * The ledger as a {@link ChainSubject}, which is what makes this class a HOLDER rather than a
   * second chain implementation.
   *
   * WRM-01's altitude argument is that the platform has "ONE hash-chain implementation, not a fork
   * per satellite", and WRM-03 gives sol a second chained relation of its own, `tenant_audit_logs`.
   * The lock, the definer tail read, the sequence arithmetic, the link, the bounded retry, the
   * roster reconciliation and the verification walk are therefore in `unpublished/chain_core.ts`
   * ONCE, and this object is everything about them that is the LEDGER's: its relation, its three
   * definer functions, its constraint, its column order and the two renderings of its canonical
   * text. Nothing here can choose a RULE, which is the property that keeps two subjects from
   * becoming two implementations wearing a parameter.
   *
   * THE PUBLISHED SURFACE DOES NOT MOVE. `append`, `verify`, the deps and every type this module
   * exports read exactly as they did; what changed is where the body lives, which
   * `etc/sol.audit.api.md` is the committed proof of.
   */
  readonly #subject: ChainSubject<WormLedgerRow, WormLedgerEntry>

  constructor(private readonly deps: WormLedgerWriterDeps) {
    this.#subject = {
      table: WORM_LEDGER_TABLE,
      qualified: qualifyBackofficeTable(deps.schemaName, WORM_LEDGER_TABLE),
      lockPrefix: WORM_LEDGER_LOCK_PREFIX,
      constraint: PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq,
      columns: WORM_LEDGER_COLUMNS,
      tail: wormTailFunction(deps.schemaName),
      append: wormAppendFunction(deps.schemaName),
      chains: wormChainsFunction(deps.schemaName),
      tenantOf: (row) => row.tenantId,
      canonical: (format, row, chain, seq) => canonicalWormFields(format, { ...row, chain, seq }),
      canonicalFromDb: (format, db, chain) =>
        canonicalWormFields(format, canonicalSourceFromDb(db, chain)),
      entryOf: (row, position) => ({ ...row, ...position }),
      // THE ORDER IS THE FUNCTION'S AND NOT THE COLUMN LIST'S, which is why it is written out here
      // rather than derived from `WORM_LEDGER_COLUMNS`: the definer function takes its parameters
      // positionally, and that list exists for the verify projection and for a fake's readback. A
      // mismatch is a type error at this literal rather than a row with its fields swapped.
      bindings: (entry, chainKey) => [
        entry.id,
        entry.tenantId,
        chainKey,
        entry.seq,
        entry.format,
        entry.checksum,
        entry.prevChecksum,
        entry.action,
        entry.subjectHash,
        entry.category,
        entry.reason,
        JSON.stringify(entry.metadata ?? {}),
        entry.occurredAt,
      ],
    }
    // WRM-07's doctor line needs a subject and nothing registers a writer with sol, so the writer
    // reports what it was handed. The report module imports nothing: judging the seam means naming
    // `solActiveScope`, which reads the live scope, and importing that here would put the scope
    // reader back inside the graph of the one module that must stay constructible without an app.
    recordWormWriterSeam(deps.activeScope)
  }

  /**
   * Append one row to the tenant's chain, fail-closed. Resolves to the persisted entry, with the
   * `seq` and `checksum` the chain chose. Throws {@link WormLedgerWriteError} on any write failure;
   * the caller treats the throw as fail-closed.
   *
   * WRM-07's admission runs BEFORE the fail-closed wrapper and outside it, which is the arrangement
   * `admitChainScope` carries the reason for: a refusal there is about the CALLER, so wrapping it
   * would tell a caller its database failed.
   */
  async append(row: WormLedgerRow): Promise<WormLedgerEntry> {
    admitChainScope(this.deps, WORM_LEDGER_TABLE, row.tenantId, row.action)
    return appendFailClosed(
      async () => (await this.deps.getDb()).connection(this.deps.connectionName),
      this.#subject,
      row
    )
  }

  /**
   * Re-walk the chain (one chain when `chain` is given, else every chain), recomputing each checksum
   * from the stored row and confirming the seq is contiguous and the prev-link intact.
   *
   * It catches tampering that disabled the triggers, rewrote a row and re-enabled them, and since
   * 2026-12-03 it also reconciles what the walk could SEE against the definer roster, so a session
   * shown one chain of many cannot report `intact` about the ledger. Every argument about which
   * verdict a state deserves is in `verifyChain`, once, for both of sol's chained relations.
   */
  async verify(options: {
    readonly budget: WormVerifyBudget
    readonly chain?: WormChainKey
  }): Promise<WormVerifyResult> {
    const client = (await this.deps.getDb()).connection(this.deps.connectionName)
    return verifyChain(client, this.#subject, options)
  }
}

export { WormLedgerWriter }
