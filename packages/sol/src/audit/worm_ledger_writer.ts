import { randomUUID } from 'node:crypto'
import { qualifyBackofficeTable } from '../isolation/backoffice_table.js'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import {
  PG_RETRYABLE_CONSTRAINTS,
  PG_SQLSTATE,
  parsePgError,
  retryOnConstraint,
} from '../isolation/pg_error.js'
import { assertNever } from '../sdk/assert_never.js'
import { WORM_LEDGER_TABLE } from './immutable_tables.js'
import { recordWormWriterSeam } from './unpublished/worm_seam_report.js'
import { unscopedAppendRefused, type WormWriteScope } from './worm_write_scope.js'
import { chainKeyOf, parseChainKey, renderChainKey } from './worm_chain_key.js'
import {
  wormAppendFunction,
  wormChainsFunction,
  wormTailFunction,
} from './unpublished/worm_append.js'
import type { WormChainKey } from './worm_chain_key.js'
import {
  CURRENT_CANONICAL_FORMAT,
  parseCanonicalFormat,
  wormChecksum,
  type CanonicalFormat,
  type CanonicalWormSource,
} from './worm_canonical.js'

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

/** A fail-closed write failure: the append could not land, so the caller must not proceed. */
export class WormLedgerWriteError extends Error {
  readonly code = 'E_WORM_LEDGER_WRITE_FAILED'
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options)
    this.name = 'WormLedgerWriteError'
  }
}

/** A raw-SQL append whose tenant does not match the active tenancy scope (the ContextSeal). */
export class WormLedgerScopeError extends Error {
  readonly code = 'E_WORM_LEDGER_SCOPE_MISMATCH'
  constructor(message: string) {
    super(message)
    this.name = 'WormLedgerScopeError'
  }
}

/**
 * WRM-07's fail-closed refusal: an append made with no tenancy scope on a host that has not
 * acknowledged that posture.
 *
 * IT IS A SECOND CLASS AND NOT A SECOND MESSAGE ON THE ONE ABOVE, because the two conditions are
 * different facts and WRM-04 is this document's own record of what folding two into one costs. A
 * mismatch means the caller is inside a scope and wrote a row about another tenant, which is a bug in
 * the caller. This means there is no scope at all, which is ordinary for a cron job and is a POSTURE
 * the host declines with `acknowledgeUnscopedAuditAppends`. A caller that wants to distinguish them,
 * and `AuditLogService` will when WRM-03 routes sol's own rows through this writer, cannot do it from
 * one `code`.
 */
export class WormLedgerUnscopedError extends Error {
  readonly code = 'E_WORM_LEDGER_UNSCOPED_REFUSED'
  constructor(message: string) {
    super(message)
    this.name = 'WormLedgerUnscopedError'
  }
}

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

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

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
  /** The `"schema"."worm_ledger"` reference, derived once from the configured schema. */
  readonly #table: string
  /** WRM-11's definer tail read, qualified once from the same schema. */
  readonly #tail: string
  /** WRM-11's definer append, qualified once from the same schema. */
  readonly #append: string
  /** The roster read `verify` reconciles against, qualified once from the same schema. */
  readonly #chains: string

  constructor(private readonly deps: WormLedgerWriterDeps) {
    this.#table = qualifyBackofficeTable(deps.schemaName, WORM_LEDGER_TABLE)
    this.#tail = wormTailFunction(deps.schemaName)
    this.#append = wormAppendFunction(deps.schemaName)
    this.#chains = wormChainsFunction(deps.schemaName)
    // WRM-07's doctor line needs a subject and nothing registers a writer with sol, so the writer
    // reports what it was handed. The report module imports nothing: judging the seam means naming
    // `solActiveScope`, which reads the live scope, and importing that here would put the scope
    // reader back inside the graph of the one module that must stay constructible without an app.
    recordWormWriterSeam(deps.activeScope)
  }

  /**
   * Append one row to the tenant's chain, fail-closed. Resolves to the persisted
   * entry (with the computed `seq`/`checksum`). Throws {@link WormLedgerWriteError}
   * on any write failure; the caller treats the throw as fail-closed.
   */
  async append(row: WormLedgerRow): Promise<WormLedgerEntry> {
    this.#admitScope(row)

    try {
      const db = await this.deps.getDb()
      const client = db.connection(this.deps.connectionName)
      return await this.#appendChained(client, row)
    } catch (error) {
      throw new WormLedgerWriteError('The WORM ledger row could not be written.', { cause: error })
    }
  }

  /**
   * WRM-07's four situations, each answered once.
   *
   * IT IS A CLOSED `switch` WITH `assertNever` and not a chain of guards, so a fifth member of
   * {@link WormWriteScope} does not compile until this function says what it does. That is the half
   * the carried comparison could not have: one `undefined` meant three things, so there was no
   * fourth case to be missing.
   *
   * IT RUNS BEFORE THE `try` AND THAT IS DELIBERATE. A refusal here is about the CALLER and not about
   * the write, so wrapping it in {@link WormLedgerWriteError} would tell a caller its database
   * failed. The carried body did the same thing and then re-threw the scope error from inside the
   * catch, a defensive arm that could never fire because the throw was already above the `try`; it is
   * gone rather than kept, since a guard for an impossible state is a line a reader has to disprove.
   *
   * ONLY `unscoped` CONSULTS THE FLAG, and the other three are never refused by construction.
   * `scoped` is compared, because a caller inside tenant A's scope writing a row about tenant B is a
   * bug the comparison exists to catch. `bypass` is admitted with NO comparison, because the row is
   * the record of the scope having been dropped and WRM-10's own acceptance has a bypass row about
   * tenant B written from tenant A's scope joining B's chain. `platform` is admitted for the reason
   * section 8's decision 8 gives: it is the record of an access across tenants, so refusing it would
   * hide the one thing this document keeps visible.
   */
  #admitScope(row: WormLedgerRow): void {
    const scope = this.deps.activeScope()
    switch (scope.kind) {
      case 'scoped':
        if (scope.tenantId !== row.tenantId) {
          throw new WormLedgerScopeError(
            `Refusing a WORM ledger append: the row names tenant ${row.tenantId} and the active ` +
              `tenancy scope is tenant ${scope.tenantId}. A row about another tenant written from ` +
              `inside one tenant's scope is a caller bug, not a posture, so there is no flag for it.`
          )
        }
        return
      case 'unscoped': {
        if (!unscopedAppendRefused(scope, this.deps.acknowledgeUnscopedAuditAppends)) return
        emitIsthmusEvent('guard.worm_unscoped_append_refused', {
          metadata: { table: WORM_LEDGER_TABLE, tenant: row.tenantId, action: row.action },
        })
        throw new WormLedgerUnscopedError(
          `Refusing a WORM ledger append made with no tenancy scope. Every scheduled job, CLI ` +
            `command and migration that writes an audit row is in this state, so this is a posture ` +
            `and not a bug: pass a scope, or set \`acknowledgeUnscopedAuditAppends\` in sol's ` +
            `configuration, which the doctor then lists. The row named tenant ${row.tenantId}.`
        )
      }
      case 'bypass':
      case 'platform':
        return
      default:
        return assertNever(scope, 'WORM write scope')
    }
  }

  /**
   * Every chain the roster function names, with each one's tail, or the absence of the route.
   *
   * IT IS A DEFINER READ AND THAT IS THE ONLY REASON `verify` CAN BE HONEST. The direct `SELECT`
   * `verify` makes is seen by the row policy, so it cannot distinguish an empty chain from one it
   * may not read; this function is owned by the chain's owner and the runtime role holds `EXECUTE`
   * on it, so what comes back is what EXISTS rather than what this session may see.
   *
   * `42883` IS A VERDICT AND NOT A CRASH. A host whose install predates the roster function has no
   * route for this read, and the honest answer there is that `verify` cannot tell the two states
   * apart, which is what `no-chain-route` says. Reading the SQLSTATE is WRM-09's own posture, and
   * `undefined_function` is a documented engine answer rather than a message somebody parsed.
   */
  async #rosterOf(
    client: WormQueryClient
  ): Promise<
    { readonly kind: 'known'; readonly tails: Map<string, string> } | { readonly kind: 'absent' }
  > {
    try {
      // safe-sql: the function name is schema-qualified through qualifyBackofficeTable and the call
      // takes no argument at all.
      const res = await client.rawQuery(`SELECT chain, tail_seq FROM ${this.#chains}()`)
      const tails = new Map<string, string>()
      for (const row of rowsOf(res)) {
        tails.set(String(row.chain), String(row.tail_seq))
      }
      return { kind: 'known', tails }
    } catch (error) {
      // NARROWED AND NOT READ OFF THE UNION, which the compiler insisted on and is right to:
      // `parsePgError` answers `{ kind: 'not-pg' }` for anything that is not a PostgreSQL error, so
      // a read of `.sqlstate` without this branch would have compared `undefined` against a code
      // and quietly re-thrown a driver failure as if it were a known one.
      const parsed = parsePgError(error)
      if (parsed.kind === 'pg' && parsed.sqlstate === PG_SQLSTATE.undefinedFunction) {
        return { kind: 'absent' }
      }
      throw error
    }
  }

  /**
   * Re-walk the chain (per tenant when `tenantId` is given, else all tenants),
   * recomputing each checksum from the stored row and confirming the seq is
   * contiguous and the prev-link is intact. Returns the first break, if any. This
   * catches tampering that disabled the triggers, rewrote a row, and re-enabled them.
   */
  async verify(options: {
    readonly budget: WormVerifyBudget
    readonly chain?: WormChainKey
  }): Promise<WormVerifyResult> {
    const { budget, chain } = options
    // A BUDGET THAT CAN VERIFY NOTHING IS A CALLER'S BUG AND NOT A STATE OF THE CHAIN, so it is a
    // throw and not a verdict. Admitted, it would make `incomplete` with `checked: 0` mean two
    // different things, "the walk ran out of time" and "the walk was never allowed to start", which
    // is the collapse this verdict exists to undo one level up.
    if (!Number.isFinite(budget.rows) || budget.rows < 1) {
      throw new RangeError(
        `WRM-02: verify() needs a row budget of at least 1 and was given ${budget.rows}. A budget ` +
          `that admits no row cannot report a position it reached, so there is no honest verdict ` +
          `for it.`
      )
    }
    if (!Number.isFinite(budget.ms) || budget.ms < 1) {
      throw new RangeError(
        `WRM-02: verify() needs a time budget of at least 1ms and was given ${budget.ms}. See the ` +
          `row budget's refusal above it for why this is a throw rather than a verdict.`
      )
    }
    const db = await this.deps.getDb()
    const client = db.connection(this.deps.connectionName)

    // THE ROSTER IS READ BEFORE THE ROWS, so every answer below can be compared against what
    // EXISTS rather than against what this session happened to be shown. See `#rosterOf`.
    const roster = await this.#rosterOf(client)
    if (roster.kind === 'absent') {
      return { kind: 'unreadable', checked: 0, reason: 'no-chain-route', chains: [] }
    }
    const expected = new Map(
      chain ? [...roster.tails].filter(([key]) => key === renderChainKey(chain)) : [...roster.tails]
    )

    const where = chain ? 'WHERE chain_key = ?' : ''
    const bindings = chain ? [renderChainKey(chain)] : []
    // safe-sql: column list is a module constant; #table is qualified via qualifyBackofficeTable (validates the schema); the chain filter is a ? bind.
    const res = await client.rawQuery(
      `SELECT ${WORM_LEDGER_COLUMNS.join(', ')} FROM ${this.#table} ${where} ORDER BY chain_key ASC, seq ASC`,
      bindings
    )
    const rows = rowsOf(res)
    if (rows.length === 0) {
      // `empty` IS NOW A PROVEN ANSWER AND NOT A DEFAULT. It means the roster named no chain, which
      // only the definer read can establish; the same zero rows with a non-empty roster is the
      // state the sixth verdict exists for, and it was what this line reported until 2026-12-03.
      if (expected.size === 0) return { kind: 'empty' }
      return {
        kind: 'unreadable',
        checked: 0,
        reason: 'row-security',
        chains: [...expected.keys()],
      }
    }

    const startedAt = Date.now()
    let prevChainKey: string | undefined
    let prevSeq = 0n
    let prevChecksum: string | null = null
    let checked = 0
    let through: WormAnchor | null = null
    /** The last `seq` the walk verified in each chain, for the reconciliation at the end. */
    const reached = new Map<string, string>()
    for (const dbRow of rows) {
      // THE BUDGET IS CHECKED BEFORE THE ROW AND NOT AFTER IT, so `through` is a position the walk
      // actually verified. Checked after, the anchor would name a row the budget stopped it from
      // reading, and a resume from it would skip one.
      if (checked >= budget.rows) {
        return { kind: 'incomplete', checked, through, reason: 'row-budget' }
      }
      if (Date.now() - startedAt >= budget.ms) {
        return { kind: 'incomplete', checked, through, reason: 'time-budget' }
      }

      const storedChainKey = String(dbRow.chain_key)
      const seqText = String(dbRow.seq)
      const position = { chainKey: storedChainKey, seq: seqText }
      if (storedChainKey !== prevChainKey) {
        prevChainKey = storedChainKey
        prevSeq = 0n
        prevChecksum = null
      }
      // A chain key this build cannot read is the same CLASS of answer as a format it cannot render,
      // so it gets the same verdict rather than `broken`: the row may be perfectly intact and what is
      // wrong is that nothing here can say so.
      const parsedChain = parseChainKey(dbRow.chain_key)
      if (parsedChain.kind === 'unknown') {
        return {
          kind: 'unverifiable',
          checked,
          at: position,
          reason: 'unknown-chain-key',
          stored: parsedChain.raw,
        }
      }

      if (BigInt(seqText) !== prevSeq + 1n) {
        return {
          kind: 'broken',
          checked,
          at: { chain: parsedChain.value, seq: seqText, reason: 'gap' },
        }
      }
      const storedPrev = (dbRow.prev_checksum ?? null) as string | null
      if (storedPrev !== prevChecksum) {
        return {
          kind: 'broken',
          checked,
          at: { chain: parsedChain.value, seq: seqText, reason: 'prev_link' },
        }
      }

      const parsedFormat = parseCanonicalFormat(dbRow.format)
      if (parsedFormat.kind === 'unknown') {
        return {
          kind: 'unverifiable',
          checked,
          at: position,
          reason: 'unknown-canonical-format',
          stored: parsedFormat.raw,
        }
      }
      const recomputed = wormChecksum(
        parsedFormat.value,
        canonicalSourceFromDb(dbRow, parsedChain.value),
        storedPrev
      )
      if (recomputed !== String(dbRow.checksum)) {
        return {
          kind: 'broken',
          checked,
          at: { chain: parsedChain.value, seq: seqText, reason: 'checksum' },
        }
      }

      prevSeq = BigInt(seqText)
      prevChecksum = String(dbRow.checksum)
      through = { chain: parsedChain.value, seq: seqText, checksum: prevChecksum }
      reached.set(storedChainKey, seqText)
      checked++
    }
    // `intact` IS ONLY CONSTRUCTIBLE HERE, which is WRM-02's own sentence: it carries the anchor the
    // walk reached, and the walk only reaches the end of the rows by not having returned above. The
    // refusal rather than a `!` is the house rule about a cast standing in front of a check the
    // compiler is willing to make: the invariant is that a non-empty row set which returned no
    // verdict verified at least one row, and if that is ever false this says so instead of handing
    // an auditor an `intact` whose anchor is missing.
    if (through === null) {
      throw new Error(
        `WRM-02: the verification walk read ${rows.length} row(s), returned no verdict and ` +
          `verified none of them, so there is no anchor to report \`intact\` through. The empty ` +
          `table answers \`empty\` before the loop and every other path returns inside it, so ` +
          `reaching this means one of those paths stopped setting the anchor.`
      )
    }

    // `intact` IS RECONCILED AGAINST THE ROSTER BEFORE IT IS RETURNED, and this is the half that
    // matters more than the empty arm above. A session carrying ONE tenant's claim is shown that
    // tenant's chain and no other, so a walk that read it end to end and returned `intact` was
    // making a claim about the whole ledger from one chain of however many exist. That is a green
    // tick an auditor reads as "the ledger verifies", reached without anything going wrong, and no
    // verdict in the original five could say otherwise. A chain the roster names and the walk did
    // not reach the END of is the same finding from the other side, since a policy can hide a
    // suffix as well as a whole chain.
    const unseen = [...expected]
      .filter(([key, tail]) => reached.get(key) !== tail)
      .map(([key]) => key)
    if (unseen.length > 0) {
      return { kind: 'unreadable', checked, reason: 'row-security', chains: unseen }
    }
    return { kind: 'intact', checked, through }
  }

  /** The advisory-locked, hash-chained INSERT, with a bounded retry on a seq unique-violation. */
  async #appendChained(client: WormQueryClient, row: WormLedgerRow): Promise<WormLedgerEntry> {
    let lastError: unknown
    for (let attempt = 1; attempt <= MAX_APPEND_ATTEMPTS; attempt++) {
      try {
        return await client.transaction(async (trx) => {
          // THE LOCK IS KEYED ON THE CHAIN AND NOT ON THE TENANT, which is WRM-10's own sentence and
          // is what makes the serialisation match the uniqueness: `UNIQUE (chain_key, seq)` is what
          // the engine refuses on, so a lock keyed on anything else serialises the wrong set. Keyed
          // on the tenant, as it was, every platform row in the deployment carried the SAME key, the
          // empty one, which happened to serialise them correctly by accident and would have stopped
          // doing so the moment a tenant's id was the empty string. The single-key spelling is the
          // old writer's own, kept until `15-egress.md`'s EGR-07 allocator lands in wave 9, which is
          // where every advisory lock in this package goes through one derivation.
          const chain = chainKeyOf(row.tenantId)
          const chainKey = renderChainKey(chain)
          await trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?))', [
            `${WORM_LEDGER_LOCK_PREFIX}${chainKey}`,
          ])
          // THE TAIL READ GOES THROUGH WRM-11's DEFINER FUNCTION AND NOT THROUGH A DIRECT `SELECT`,
          // which is the ledger half wave 4 declared and did not land. A direct read is a read the
          // ROW POLICY sees, so under the default install it returns the tail only when the writing
          // transaction already carries that chain's claim: a platform row, a bypass row about
          // another tenant and every row a job writes outside any claim would each have read NO tail,
          // computed `seq` 1 and collided at the second append. That is the collision the owner-scoped
          // read policy exists to prevent one layer down and the reason this call is a function.
          // safe-sql: the function name is schema-qualified through qualifyBackofficeTable; chain_key is a ? bind.
          const tailRes = await trx.rawQuery(`SELECT seq, checksum FROM ${this.#tail}(?)`, [
            chainKey,
          ])
          const tail = rowsOf(tailRes)[0]
          // `BigInt` OF THE COLUMN'S TEXT AND NEVER `Number`. The column is `bigint` and the driver
          // hands it back as a string, so this is exact where the old `Number(tail?.seq ?? 0) + 1`
          // stopped being exact at 2^53 and silently stopped advancing the chain at all.
          const seq = String(BigInt((tail?.seq as string | number | undefined) ?? 0) + 1n)
          const prevChecksum = (tail?.checksum ?? null) as string | null
          const format = CURRENT_CANONICAL_FORMAT
          const source: CanonicalWormSource = { ...row, chain, seq }
          const checksum = wormChecksum(format, source, prevChecksum)
          const entry: WormLedgerEntry = {
            ...row,
            id: randomUUID(),
            chain,
            seq,
            format,
            checksum,
            prevChecksum,
          }

          // AND THE APPEND GOES THROUGH THE DEFINER FUNCTION TOO, so the runtime role holds `SELECT`
          // on this table and nothing else. The function re-reads the tail and refuses with
          // `40001` if it moved between the read above and this call, which the advisory lock makes
          // near-unreachable and which is a correctness backstop rather than a hot path: a row whose
          // `prev_checksum` names something that is no longer its predecessor verifies as a
          // `prev_link` break for ever and is indistinguishable from tampering, so refusing to write
          // it is strictly better than writing it and reporting the chain broken later.
          //
          // The argument ORDER is the function's and not the column list's, because the function
          // takes its parameters positionally and `WORM_LEDGER_COLUMNS` exists for the readback and
          // the fake. Writing them out here is the one place in this module that spells the order
          // twice, and what holds the two together is the engine: a mismatch is a type error at the
          // call, not a row with its fields swapped.
          // safe-sql: the function name is schema-qualified through qualifyBackofficeTable; every value is a ? bind (metadata cast ::jsonb).
          await trx.rawQuery(
            `SELECT * FROM ${this.#append}(?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::jsonb, ?)`,
            [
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
            ]
          )
          return entry
        })
      } catch (error) {
        lastError = error
        // A collision on THIS chain's position means the advisory lock was bypassed (a replica, a
        // missed lock): re-read the tail and re-link rather than fail. The lock makes this
        // effectively unreachable; the retry keeps the chain gap-free.
        //
        // FAIL-CLOSED ON EVERY OTHER SHAPE, which is WRM-09's posture and has a named cost. A 23505
        // from another constraint is surfaced, and so is a 23505 the driver reported with NO
        // constraint at all: retrying an unrelated collision three times spends the budget the real
        // one needs. The second of those is the regression to watch, because if a driver upgrade
        // stopped populating `constraint` every append under contention would stop retrying and
        // start failing, so the verdict is reported rather than collapsed into a boolean and the
        // event carries which of the four reasons it was.
        const verdict = retryOnConstraint(error, PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq)
        if (verdict.kind === 'retry' && attempt < MAX_APPEND_ATTEMPTS) continue
        if (verdict.kind === 'surface' && verdict.why === 'no-constraint') {
          emitIsthmusEvent('guard.worm_retry_unattributed', {
            metadata: {
              table: WORM_LEDGER_TABLE,
              expected: PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq,
              attempt: String(attempt),
            },
          })
        }
        throw error
      }
    }
    throw lastError
  }
}

/** The persisted values keyed by column name, in a shape the INSERT binds by column order. */
function entryColumns(
  entry: WormLedgerEntry
): Record<(typeof WORM_LEDGER_COLUMNS)[number], unknown> {
  return {
    id: entry.id,
    tenant_id: entry.tenantId,
    chain_key: renderChainKey(entry.chain),
    seq: entry.seq,
    format: entry.format,
    checksum: entry.checksum,
    prev_checksum: entry.prevChecksum,
    action: entry.action,
    subject_hash: entry.subjectHash,
    category: entry.category,
    reason: entry.reason,
    metadata: JSON.stringify(entry.metadata ?? {}),
    occurred_at: entry.occurredAt,
  }
}

export { WormLedgerWriter }
