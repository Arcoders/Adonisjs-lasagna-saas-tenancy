import { qualifyBackofficeTable } from '../isolation/backoffice_table.js'
import { PG_RETRYABLE_CONSTRAINTS } from '../isolation/pg_error.js'
import {
  admitChainScope,
  appendFailClosed,
  verifyChain,
  type ChainSubject,
} from './unpublished/chain_core.js'
import {
  auditAppendFunction,
  auditChainsFunction,
  auditTailFunction,
} from './unpublished/audit_append.js'
import {
  canonicalAuditChainFields,
  canonicalAuditChainSourceFromDb,
  type AuditChainEntry,
  type AuditChainRow,
} from './audit_chain_canonical.js'
import { renderChainKey } from './worm_chain_key.js'
import type { WormChainKey } from './worm_chain_key.js'
import type { WormWriteScope } from './worm_write_scope.js'
import type { WormDb, WormVerifyBudget, WormVerifyResult } from './worm_ledger_writer.js'

/**
 * WRM-03's writer: sol's own audit rows, chained, through the one chain implementation.
 *
 * WHY THIS IS A SECOND WRITER AND NOT A SECOND CHAIN. WRM-01's altitude argument is that the
 * platform has "ONE hash-chain implementation, not a fork per satellite", and the relation this
 * writes is not the ledger's: `tenant_audit_logs` carries an actor, an address and a nullable
 * tenant, so its row type, its canonical text, its column order and its three definer functions are
 * its own. Everything else is `unpublished/chain_core.ts`, once, for both: the advisory lock, the
 * definer tail read, the sequence arithmetic, the link, the bounded retry, the roster reconciliation
 * and the verification walk. This class is a `ChainSubject` and two delegations.
 *
 * ITS DEPS ARE THE LEDGER WRITER'S, FIELD FOR FIELD, which is deliberate rather than convenient: a
 * host wiring two chain writers should not have to learn two shapes, and the WRM-07 seam and its
 * acknowledgement are the same question about the same process. Both fields are REQUIRED here for
 * the reason WRM-07 gives there, and the scan holds the construction inside sol to `solActiveScope`.
 *
 * THE TENANT IS NULLABLE AND THAT IS THIS RELATION'S WHOLE DIFFERENCE AT THE CHAIN LEVEL. A row with
 * no tenant is exactly the row this table exists for, a scope bypass, an admin action with no tenant
 * and every platform session's opening, refusal and closing, so `chainKeyOf` answers `platform` for
 * it and WRM-10's key is what makes those rows ONE chain rather than no chain. Under
 * `UNIQUE (tenant_id, seq)` two of them both took `seq` 1 and the engine admitted both, which the
 * cross-tenant review observed and which is why this relation could not be chained before WRM-10.
 */
export interface AuditChainWriterDeps {
  /** Resolve the Lucid db manager, for the backoffice connection and raw queries. */
  getDb: () => Promise<WormDb>
  /** The backoffice connection name, which is where the shared schema lives. */
  connectionName: string
  /** The backoffice SCHEMA name, so a host that renamed it is honoured. ISO-10's rule. */
  schemaName: string
  /** WRM-07's seam, required, as one of four STATEMENTS. See `worm_write_scope.ts`. */
  activeScope: () => WormWriteScope
  /** Whether this host has acknowledged appends made with no tenancy scope. Required. */
  acknowledgeUnscopedAuditAppends: boolean
}

export default class AuditChainWriter {
  readonly #subject: ChainSubject<AuditChainRow, AuditChainEntry>

  constructor(private readonly deps: AuditChainWriterDeps) {
    this.#subject = {
      table: 'tenant_audit_logs',
      qualified: qualifyBackofficeTable(deps.schemaName, 'tenant_audit_logs'),
      lockPrefix: AUDIT_CHAIN_LOCK_PREFIX,
      constraint: PG_RETRYABLE_CONSTRAINTS.tenantAuditLogsChainSeq,
      columns: AUDIT_CHAIN_COLUMNS,
      tail: auditTailFunction(deps.schemaName),
      append: auditAppendFunction(deps.schemaName),
      chains: auditChainsFunction(deps.schemaName),
      tenantOf: (row) => row.tenantId,
      canonical: (format, row, chain, seq) =>
        canonicalAuditChainFields(format, { ...row, chain, seq }),
      canonicalFromDb: (format, db, chain) =>
        canonicalAuditChainFields(format, canonicalAuditChainSourceFromDb(db, chain)),
      entryOf: (row, position) => ({ ...row, ...position }),
      // THE ORDER IS THE FUNCTION'S AND NOT THE COLUMN LIST'S, which is the ledger's own arrangement
      // and is here for the same reason: the definer function takes its parameters positionally, and
      // `AUDIT_CHAIN_COLUMNS` exists for the verify projection and for a fake's readback.
      bindings: (entry, chainKey) => [
        entry.id,
        entry.tenantId,
        chainKey,
        entry.seq,
        entry.format,
        entry.checksum,
        entry.prevChecksum,
        entry.actorType,
        entry.actorId,
        entry.action,
        JSON.stringify(entry.metadata ?? null),
        entry.ipAddress,
        entry.createdAt,
      ],
    }
  }

  /**
   * Append one audit row to its chain, fail-closed.
   *
   * WRM-07's admission runs first and outside the fail-closed wrapper, so a refusal about the CALLER
   * is not reported as a database failure. The two refusals a caller can tell apart are
   * `WormLedgerScopeError`, a row about another tenant written inside one tenant's scope, and
   * `WormLedgerUnscopedError`, no scope at all on a host that has not acknowledged that posture:
   * `AuditLogService` is the caller those two classes were split for, which `chain_errors.ts`
   * records.
   */
  async append(row: AuditChainRow): Promise<AuditChainEntry> {
    admitChainScope(this.deps, 'tenant_audit_logs', row.tenantId, row.action)
    return appendFailClosed(
      async () => (await this.deps.getDb()).connection(this.deps.connectionName),
      this.#subject,
      row
    )
  }

  /**
   * Re-walk this chain, or every chain, recomputing each checksum from the stored row.
   *
   * It is the same `verifyChain` the ledger runs, so the two relations cannot come to disagree about
   * what `intact` means, and the roster reconciliation matters MORE here: this relation's tenant is
   * nullable, so a session carrying one tenant's claim sees neither the platform chain nor any other
   * tenant's, and that is the case WRM-02's sixth verdict was found on.
   */
  async verify(options: {
    readonly budget: WormVerifyBudget
    readonly chain?: WormChainKey
  }): Promise<WormVerifyResult> {
    const client = (await this.deps.getDb()).connection(this.deps.connectionName)
    return verifyChain(client, this.#subject, options)
  }

  /** The chain a row with this tenant joins, rendered, so a caller can name one to `verify`. */
  static chainKeyFor(chain: WormChainKey): string {
    return renderChainKey(chain)
  }
}

/**
 * The advisory lock's prefix for this chain, which is NOT the ledger's.
 *
 * Two chains on one deployment must not serialise against each other: a shared prefix would make
 * every audit append wait on every ledger append to the same tenant, which is a correctness-neutral
 * and throughput-destroying accident. The prefix is also what keeps `hashtext` collisions between
 * the two relations' keys from pretending to be one lock.
 */
const AUDIT_CHAIN_LOCK_PREFIX = 'tenant_audit_logs:'

/**
 * The persisted column order: the verify projection and a fake's readback.
 *
 * `created_at` IS IN IT, which is the one difference from `WORM_LEDGER_COLUMNS` worth noticing: the
 * ledger leaves `created_at` to the database default and outside its chain, carrying `occurred_at`
 * instead, and this relation has one time column which the writer supplies so that it is inside the
 * checksum. `audit_chain_canonical.ts`'s header carries the argument.
 */
export const AUDIT_CHAIN_COLUMNS = [
  'id',
  'tenant_id',
  'chain_key',
  'seq',
  'format',
  'checksum',
  'prev_checksum',
  'actor_type',
  'actor_id',
  'action',
  'metadata',
  'ip_address',
  'created_at',
] as const

export { AuditChainWriter }
