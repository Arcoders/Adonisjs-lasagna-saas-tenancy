import { randomUUID } from 'node:crypto'
import { emitIsthmusEvent } from '../../isthmus/audit.js'
import {
  PG_SQLSTATE,
  parsePgError,
  retryOnConstraint,
  type PgConstraintName,
} from '../../isolation/pg_error.js'
import { assertNever } from '../../sdk/assert_never.js'
import {
  WormLedgerScopeError,
  WormLedgerUnscopedError,
  WormLedgerWriteError,
} from '../chain_errors.js'
import { chainKeyOf, parseChainKey, renderChainKey, type WormChainKey } from '../worm_chain_key.js'
import { CURRENT_CANONICAL_FORMAT, chainLink, parseCanonicalFormat } from '../worm_canonical.js'
import { unscopedAppendRefused, type WormWriteScope } from '../worm_write_scope.js'
import type { CanonicalFormat } from '../worm_canonical.js'
import type { ImmutableTable } from '../immutable_tables.js'
import type {
  WormAnchor,
  WormQueryClient,
  WormVerifyBudget,
  WormVerifyResult,
} from '../worm_ledger_writer.js'
import { advisoryLockKey, legacyAdvisoryKey } from '../../sdk/advisory_lock_key.js'
import { takeAdvisoryLock } from '../../isolation/advisory_lock.js'

/**
 * The chain, once, with the relation it is a chain OF as a parameter.
 *
 * WHY THIS MODULE EXISTS, and it is WRM-01's altitude argument turned inward. That invariant exists
 * so "the platform has ONE hash-chain implementation, not a fork per satellite", and WRM-03 adds a
 * SECOND chained relation inside sol itself: `tenant_audit_logs` gains `chain_key`, `seq`, `format`,
 * `checksum` and `prev_checksum`, and `AuditLogService` stops issuing a bare append. Writing the
 * lock, the tail read, the sequence arithmetic, the link, the retry and the verification walk a
 * second time for that relation would be the very fork WRM-01 forbids, committed in the package the
 * invariant is about, so the mechanics are here once and each relation supplies a
 * {@link ChainSubject}.
 *
 * WHAT A SUBJECT SUPPLIES AND WHAT IT CANNOT. It names its relation, its three definer functions,
 * its lock prefix, its unique constraint and its column list, and it renders two things: the
 * canonical text of a row at a position, and the canonical text of a STORED row read back. What it
 * cannot supply is any part of the chain's RULES: the link is `sha256(canonical + '\n' + prev)`
 * wherever it is computed, `seq` is the tail plus one as exact decimal text, a gap is a gap and a
 * broken link is a broken link. A subject that could choose those would be a second implementation
 * wearing a parameter.
 *
 * THE `format` COLUMN IS SCOPED TO ITS RELATION AND THAT HAS TO BE SAID OUT LOUD. WRM-08 publishes
 * `CANONICAL_FORMATS` as the vocabulary of format ids and the subject dispatches the
 * canonicaliser, so `'1'` names the ledger's serialisation on `worm_ledger` and the audit log's on
 * `tenant_audit_logs`, which are different texts over different columns. That is what a per-table
 * column means and it is coherent, but a reader who assumed the id was global would read two rows as
 * comparable when they are not: the column answers "which version of THIS relation's canonicaliser",
 * which is why WRM-08's byte golden is per subject too.
 */

/** The position the chain chose for a row, and the link it must carry. */
export interface ChainPosition {
  readonly id: string
  readonly chain: WormChainKey
  readonly seq: string
  readonly format: CanonicalFormat
  readonly checksum: string
  readonly prevChecksum: string | null
}

/**
 * One chained relation, as the values and the two renderings the mechanics need.
 *
 * IT IS NOT PUBLISHED AND THE TWO WRITERS' DOCBLOCKS NAME IT IN BACKTICKS RATHER THAN LINKING TO IT,
 * which api-extractor is what required: `{@link ChainSubject}` from a published module reports
 * `ae-unresolved-link`, because MFT-07 keeps `unpublished/` out of every entry and the package
 * therefore has no such export. That is the gate working rather than an inconvenience: a published
 * signature or docblock that reaches for a name a host cannot import is ABI-08's subject, and the
 * chain's internals are deliberately not a surface a host builds against.
 */
export interface ChainSubject<Row, Entry> {
  /** The relation, which is a member of `IMMUTABLE_TABLES` by construction. */
  readonly table: ImmutableTable
  /** The qualified, quoted reference to it, built once by the writer from the configured schema. */
  readonly qualified: string
  /** The advisory lock's prefix, so two chains on one deployment do not serialise against each other. */
  readonly lockPrefix: string
  /**
   * The `UNIQUE (chain_key, seq)` constraint's name, which is the only collision worth retrying.
   *
   * IT IS `PgConstraintName` AND NOT A STRING, which the compiler insisted on when this interface
   * was first written and which is stronger than what was intended: a subject cannot name a
   * constraint WRM-09's `PG_RETRYABLE_CONSTRAINTS` does not declare, so a second chained relation
   * joins that vocabulary in the same diff as its subject rather than passing its own spelling in.
   */
  readonly constraint: PgConstraintName
  /** The persisted column order, which is the verify projection and a fake's readback. */
  readonly columns: readonly string[]
  /** The definer tail read, qualified. */
  readonly tail: string
  /** The definer append, qualified. */
  readonly append: string
  /** The definer chain roster, qualified. See {@link rosterOf}. */
  readonly chains: string
  /** The tenant this row names, or null, which is the ONLY input to the chain key. */
  tenantOf(row: Row): string | null
  /** The canonical text of a row at a position, under the format the caller names. */
  canonical(format: CanonicalFormat, row: Row, chain: WormChainKey, seq: string): string
  /** The canonical text of a STORED row, read back column by column. */
  canonicalFromDb(format: CanonicalFormat, db: Record<string, unknown>, chain: WormChainKey): string
  /** The entry the writer answers with, given the row and the position the chain chose. */
  entryOf(row: Row, position: ChainPosition): Entry
  /** The append function's arguments, positionally, which is the FUNCTION's order and not the column list's. */
  bindings(entry: Entry, chainKey: string): readonly unknown[]
}

/** The scope seam and the acknowledgement, which every chain writer carries for WRM-07. */
export interface ChainScopeDeps {
  activeScope: () => WormWriteScope
  acknowledgeUnscopedAuditAppends: boolean
}

const MAX_APPEND_ATTEMPTS = 3

/** Rows out of whatever shape the driver answered with. */
export function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

/**
 * WRM-07's four situations, each answered once, for whichever chain is being appended to.
 *
 * IT IS A CLOSED `switch` WITH `assertNever` and not a chain of guards, so a fifth member of
 * {@link WormWriteScope} does not compile until this function says what it does. That is the half
 * the carried comparison could not have: one `undefined` meant three things, so there was no fourth
 * case to be missing.
 *
 * IT IS CALLED BEFORE ANY `try` AND THAT IS DELIBERATE. A refusal here is about the CALLER and not
 * about the write, so wrapping it in {@link WormLedgerWriteError} would tell a caller its database
 * failed. The carried body did the same thing and then re-threw the scope error from inside the
 * catch, a defensive arm that could never fire because the throw was already above the `try`.
 *
 * ONLY `unscoped` CONSULTS THE FLAG, and the other three are never refused by construction.
 * `scoped` is compared, because a caller inside tenant A's scope writing a row about tenant B is a
 * bug the comparison exists to catch. `bypass` is admitted with NO comparison, because the row is
 * the record of the scope having been dropped and WRM-10's own acceptance has a bypass row about
 * tenant B written from tenant A's scope joining B's chain. `platform` is admitted for the reason
 * section 8's decision 8 gives: it is the record of an access across tenants, so refusing it would
 * hide the one thing that document keeps visible.
 */
export function admitChainScope(
  deps: ChainScopeDeps,
  table: ImmutableTable,
  tenantId: string | null,
  action: string
): void {
  const scope = deps.activeScope()
  switch (scope.kind) {
    case 'scoped':
      if (scope.tenantId !== tenantId) {
        throw new WormLedgerScopeError(
          `Refusing an append to ${table}: the row names tenant ${tenantId} and the active ` +
            `tenancy scope is tenant ${scope.tenantId}. A row about another tenant written from ` +
            `inside one tenant's scope is a caller bug, not a posture, so there is no flag for it.`
        )
      }
      return
    case 'unscoped': {
      if (!unscopedAppendRefused(scope, deps.acknowledgeUnscopedAuditAppends)) return
      emitIsthmusEvent('guard.worm_unscoped_append_refused', {
        metadata: { table, tenant: tenantId, action },
      })
      throw new WormLedgerUnscopedError(
        `Refusing an append to ${table} made with no tenancy scope. Every scheduled job, CLI ` +
          `command and migration that writes an audit row is in this state, so this is a posture ` +
          `and not a bug: pass a scope, or set \`acknowledgeUnscopedAuditAppends\` in sol's ` +
          `configuration, which the doctor then lists. The row named tenant ${tenantId}.`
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
 * The advisory-locked, hash-chained append through the subject's definer functions, with a bounded
 * retry on a collision at its own position.
 *
 * Every comment the ledger's own version carried is kept, because every one of them is about the
 * CHAIN rather than about the ledger.
 */
export async function appendToChain<Row, Entry>(
  client: WormQueryClient,
  subject: ChainSubject<Row, Entry>,
  row: Row
): Promise<Entry> {
  let lastError: unknown
  for (let attempt = 1; attempt <= MAX_APPEND_ATTEMPTS; attempt++) {
    try {
      return await client.transaction(async (trx) => {
        // THE LOCK IS KEYED ON THE CHAIN AND NOT ON THE TENANT, which is WRM-10's own sentence and
        // is what makes the serialisation match the uniqueness: `UNIQUE (chain_key, seq)` is what
        // the engine refuses on, so a lock keyed on anything else serialises the wrong set. Keyed
        // on the tenant, as it was, every platform row in the deployment carried the SAME key, the
        // empty one, which happened to serialise them correctly by accident and would have stopped
        // doing so the moment a tenant's id was the empty string.
        const chain = chainKeyOf(subject.tenantOf(row))
        const chainKey = renderChainKey(chain)
        // EGR-07's ALLOCATOR, which is what the paragraph above used to promise for wave 9: the key
        // is minted from an allocated owner, so it is in the two-key space under `audit_chain`'s
        // class and cannot collide with any other owner's scopes whatever `hashtext` does. The
        // `legacy` argument is the transition and it is REQUIRED: a changed advisory key is
        // invisible to the compiler and fatal across a rolling deploy, because a node on the old
        // key and a node on the new one do not exclude each other while both believe they hold the
        // section. For one release both are taken, the old one first, and the table that makes the
        // old spelling spellable is deleted with the argument in the release after.
        const lock = await takeAdvisoryLock(trx, advisoryLockKey('audit_chain', chainKey), {
          contention: 'wait',
          legacy: {
            kind: 'key',
            value: legacyAdvisoryKey('auditChainSingleKey', `${subject.lockPrefix}${chainKey}`),
          },
        })
        if (lock.status !== 'acquired') {
          // A `wait` acquisition answers two members and this is the other one. It is not
          // contention, which a blocking call cannot report: it is the lock statement itself
          // failing, and appending without the serialisation it names would be the collision
          // `UNIQUE (chain_key, seq)` exists to refuse, arriving as a constraint violation on a
          // row somebody else already wrote.
          throw new Error(
            `audit chain append: could not take the chain lock for ${chainKey} (${lock.status})`
          )
        }
        // THE TAIL READ GOES THROUGH WRM-11's DEFINER FUNCTION AND NOT THROUGH A DIRECT `SELECT`,
        // which is the ledger half wave 4 declared and did not land. A direct read is a read the
        // ROW POLICY sees, so under the default install it returns the tail only when the writing
        // transaction already carries that chain's claim: a platform row, a bypass row about
        // another tenant and every row a job writes outside any claim would each have read NO tail,
        // computed `seq` 1 and collided at the second append. That is the collision the owner-scoped
        // read policy exists to prevent one layer down and the reason this call is a function.
        // safe-sql: the function name is schema-qualified through qualifyBackofficeTable; chain_key is a ? bind.
        const tailRes = await trx.rawQuery(`SELECT seq, checksum FROM ${subject.tail}(?)`, [
          chainKey,
        ])
        const tail = rowsOf(tailRes)[0]
        // `BigInt` OF THE COLUMN'S TEXT AND NEVER `Number`. The column is `bigint` and the driver
        // hands it back as a string, so this is exact where the old `Number(tail?.seq ?? 0) + 1`
        // stopped being exact at 2^53 and silently stopped advancing the chain at all.
        const seq = String(BigInt((tail?.seq as string | number | undefined) ?? 0) + 1n)
        const prevChecksum = (tail?.checksum ?? null) as string | null
        const format = CURRENT_CANONICAL_FORMAT
        const checksum = chainLink(subject.canonical(format, row, chain, seq), prevChecksum)
        const entry = subject.entryOf(row, {
          id: randomUUID(),
          chain,
          seq,
          format,
          checksum,
          prevChecksum,
        })

        // AND THE APPEND GOES THROUGH THE DEFINER FUNCTION TOO, so the runtime role holds `SELECT`
        // on this table and nothing else. The function re-reads the tail and refuses with
        // `40001` if it moved between the read above and this call, which the advisory lock makes
        // near-unreachable and which is a correctness backstop rather than a hot path: a row whose
        // `prev_checksum` names something that is no longer its predecessor verifies as a
        // `prev_link` break for ever and is indistinguishable from tampering, so refusing to write
        // it is strictly better than writing it and reporting the chain broken later.
        //
        // The argument ORDER is the function's and not the column list's, which is why the subject
        // renders it: a mismatch is a type error at the call, not a row with its fields swapped.
        // safe-sql: the function name is schema-qualified through qualifyBackofficeTable; every value is a ? bind (metadata cast ::jsonb).
        const args = subject.bindings(entry, chainKey)
        await trx.rawQuery(`SELECT * FROM ${subject.append}(${placeholdersFor(args)})`, args)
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
      const verdict = retryOnConstraint(error, subject.constraint)
      if (verdict.kind === 'retry' && attempt < MAX_APPEND_ATTEMPTS) continue
      if (verdict.kind === 'surface' && verdict.why === 'no-constraint') {
        emitIsthmusEvent('guard.worm_retry_unattributed', {
          metadata: {
            table: subject.table,
            expected: subject.constraint,
            attempt: String(attempt),
          },
        })
      }
      throw error
    }
  }
  throw lastError
}

/**
 * The append wrapped fail-closed, which is what a writer's own `append` is.
 *
 * The scope admission runs OUTSIDE the `try` for the reason {@link admitChainScope} gives, and the
 * database failure is wrapped, so a caller can tell "I may not write this" from "the write failed".
 */
export async function appendFailClosed<Row, Entry>(
  getClient: () => Promise<WormQueryClient>,
  subject: ChainSubject<Row, Entry>,
  row: Row
): Promise<Entry> {
  try {
    const client = await getClient()
    return await appendToChain(client, subject, row)
  } catch (error) {
    // THE WORDING KEEPS "could not be written" AND GAINS THE TABLE, which is not cosmetic: the
    // ledger's suite matches that phrase, so a message that merely meant the same thing would have
    // been a behaviour change smuggled inside a refactor whose whole claim is that nothing changed.
    // What it has to add is WHICH chain refused, because there are two now.
    throw new WormLedgerWriteError(`The row could not be written to ${subject.table}.`, {
      cause: error,
    })
  }
}

/** `?, ?, ?` for a binding list, so the placeholder count cannot drift from the argument count. */
function placeholdersFor(args: readonly unknown[]): string {
  return args.map(() => '?').join(', ')
}

/**
 * Every chain the roster function names, with each one's tail, or the absence of the route.
 *
 * IT IS A DEFINER READ AND THAT IS THE ONLY REASON A WALK CAN BE HONEST. The direct `SELECT` a walk
 * makes is seen by the row policy, so it cannot distinguish an empty chain from one it may not read;
 * this function is owned by the chain's owner and the runtime role holds `EXECUTE` on it, so what
 * comes back is what EXISTS rather than what this session may see.
 *
 * `42883` IS A VERDICT AND NOT A CRASH. A host whose install predates the roster function has no
 * route for this read, and the honest answer there is that the walk cannot tell the two states
 * apart. Reading the SQLSTATE is WRM-09's own posture, and `undefined_function` is a documented
 * engine answer rather than a message somebody parsed.
 */
export async function rosterOf(
  client: WormQueryClient,
  chainsFunction: string
): Promise<
  { readonly kind: 'known'; readonly tails: Map<string, string> } | { readonly kind: 'absent' }
> {
  try {
    // safe-sql: the function name is schema-qualified through qualifyBackofficeTable and the call
    // takes no argument at all.
    const res = await client.rawQuery(`SELECT chain, tail_seq FROM ${chainsFunction}()`)
    const tails = new Map<string, string>()
    for (const row of rowsOf(res)) tails.set(String(row.chain), String(row.tail_seq))
    return { kind: 'known', tails }
  } catch (error) {
    // NARROWED AND NOT READ OFF THE UNION: `parsePgError` answers `{ kind: 'not-pg' }` for anything
    // that is not a PostgreSQL error, so a read of `.sqlstate` without this branch would compare
    // `undefined` against a code and quietly re-throw a driver failure as if it were a known one.
    const parsed = parsePgError(error)
    if (parsed.kind === 'pg' && parsed.sqlstate === PG_SQLSTATE.undefinedFunction) {
      return { kind: 'absent' }
    }
    throw error
  }
}

/**
 * Re-walk a chain, or every chain, recomputing each checksum from the stored row.
 *
 * This is WRM-02's verdict produced once for both subjects. Every argument about which verdict a
 * state deserves lives here, including the roster reconciliation the integration tier's first run
 * forced on 2026-12-03, so the two chains cannot come to disagree about what `intact` means.
 */
export async function verifyChain<Row, Entry>(
  client: WormQueryClient,
  subject: ChainSubject<Row, Entry>,
  options: { readonly budget: WormVerifyBudget; readonly chain?: WormChainKey }
): Promise<WormVerifyResult> {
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

  // THE ROSTER IS READ BEFORE THE ROWS, so every answer below is compared against what EXISTS
  // rather than against what this session happened to be shown. See `rosterOf`.
  const roster = await rosterOf(client, subject.chains)
  if (roster.kind === 'absent') {
    return { kind: 'unreadable', checked: 0, reason: 'no-chain-route', chains: [] }
  }
  const expected = new Map(
    chain ? [...roster.tails].filter(([key]) => key === renderChainKey(chain)) : [...roster.tails]
  )

  const where = chain ? 'WHERE chain_key = ?' : ''
  const bindings = chain ? [renderChainKey(chain)] : []
  // safe-sql: the column list is the subject's own constant; the relation is qualified through
  // qualifyBackofficeTable, which validates the schema; the chain filter is a ? bind.
  const res = await client.rawQuery(
    `SELECT ${subject.columns.join(', ')} FROM ${subject.qualified} ${where} ORDER BY chain_key ASC, seq ASC`,
    bindings
  )
  const rows = rowsOf(res)
  if (rows.length === 0) {
    // `empty` IS A PROVEN ANSWER AND NOT A DEFAULT. It means the roster named no chain, which only
    // the definer read can establish; the same zero rows with a non-empty roster is the state the
    // sixth verdict exists for, and it was what this line reported until 2026-12-03.
    if (expected.size === 0) return { kind: 'empty' }
    return { kind: 'unreadable', checked: 0, reason: 'row-security', chains: [...expected.keys()] }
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
    if (checked >= budget.rows)
      return { kind: 'incomplete', checked, through, reason: 'row-budget' }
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
    const recomputed = chainLink(
      subject.canonicalFromDb(parsedFormat.value, dbRow, parsedChain.value),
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
  // compiler is willing to make.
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
  // tenant's chain and no other, so a walk that read it end to end and returned `intact` was making
  // a claim about the whole ledger from one chain of however many exist. That is a green tick an
  // auditor reads as "the ledger verifies", reached without anything going wrong, and no verdict in
  // the original five could say otherwise. A chain the roster names and the walk did not reach the
  // END of is the same finding from the other side, since a policy can hide a suffix as well as a
  // whole chain.
  const unseen = [...expected]
    .filter(([key, tail]) => reached.get(key) !== tail)
    .map(([key]) => key)
  if (unseen.length > 0) {
    return { kind: 'unreadable', checked, reason: 'row-security', chains: unseen }
  }
  return { kind: 'intact', checked, through }
}
