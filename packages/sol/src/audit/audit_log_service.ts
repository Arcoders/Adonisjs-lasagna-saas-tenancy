import TenantAuditLog, { type AuditActorType } from './tenant_audit_log.js'
import AuditLogDestinationRegistry, {
  type AuditLogEntry,
} from './audit_log_destination_registry.js'
import { executeExtension } from '../sdk/execute_extension.js'
import { emitIsthmusEvent } from '../isthmus/audit.js'
import { reportSinkReceipt } from './unpublished/sink_receipt_report.js'
import { getConfig } from '../config.js'
import { withBackofficeRls } from '../isolation/row_scope.js'
import { acrossTenants } from '../models/across_tenants.js'
import AuditChainWriter from './audit_chain_writer.js'
import { solActiveScope } from './sol_active_scope.js'
import type { WormDb } from './worm_ledger_writer.js'
import type { ActiveTenantScope } from '../types/scope.js'
import type { PlatformReadTransaction } from '../types/platform_session.js'

const lazyLogger = () =>
  import('@adonisjs/core/services/logger').then((m) => m.default).catch(() => null)

/** Per-destination fan-out deadline. Kept short so a slow sink never holds the
 *  audited request. The canonical DB write is already done by the time it runs. */
const DESTINATION_TIMEOUT_MS = 2_000

/**
 * Describes the fields accepted by {@link AuditLogService.log} when recording a single
 * audit entry. It carries the optional tenant id, actor type and actor id, the required
 * action string, plus optional structured metadata and an originating IP address, all of
 * which become columns on the persisted `tenant_audit_logs` row before fan-out to any
 * registered destinations.
 */
export interface LogOptions {
  tenantId?: string | null
  actorType?: AuditActorType | undefined
  actorId?: string | null
  action: string
  metadata?: Record<string, unknown> | undefined
  ipAddress?: string | null
}

/**
 * Deprecated alias for {@link LogOptions}, the shape passed to
 * {@link AuditLogService.log} to describe one audit entry through fields such as
 * `tenantId`, `actorType`, `actorId`, the required `action`, optional `metadata`,
 * and `ipAddress`. Prefer importing `LogOptions` directly in new code.
 * @deprecated Use {@link LogOptions}, removed no earlier than 2027-05-04. Renamed because `log()`
 * takes log options and not "action" options, so the old name described a parameter that never
 * existed. The floor is six months from the day ABI-05 acquired its gate, which is the horizon
 * `scripts/check-deprecation-dates.mjs` suggests rather than one this alias earned: it is an alias of
 * a type, it costs a line, and nothing in this repository imports it.
 */
export type LogActionOptions = LogOptions

/**
 * One persisted audit row, as WRM-11's append function returns it.
 *
 * IT IS NOT A `TenantAuditLog` ANY MORE, and the change is a consequence rather than a preference.
 * Until 2026-11-05 `log()` returned the model instance `TenantAuditLog.create()` had hydrated. That
 * route is gone: ISO-02 narrows `create` to `never` on a per-tenant shared-plane model, and WRM-11
 * takes the privilege away underneath it, so there is no insert for a model instance to come back
 * from. What the append function returns is a row, so that is what this type is, and a reader can see
 * at the signature that it holds persisted values rather than a live ORM handle it could query
 * through.
 */
export interface AuditLogRow {
  readonly id: string
  readonly tenantId: string | null
  readonly actorType: AuditActorType
  readonly actorId: string | null
  readonly action: string
  readonly metadata: Record<string, unknown> | null
  readonly ipAddress: string | null
  readonly createdAt: string
}

/**
 * One page of a tenant's own audit rows, as `listForTenant` serialises it.
 *
 * IT IS A NAMED TYPE BECAUSE THE INFERRED ONE WAS AN ABI VIOLATION, found by the golden gate on
 * 2026-11-05. `listForTenant` was declared as returning
 * `ReturnType<Awaited<ReturnType<typeof paginateForTenant>>['serialize']>`, which reads as a tidy way
 * to avoid repeating a shape and is in fact a published signature naming a MODULE-PRIVATE function:
 * ABI-08 reported `paginateForTenant` as reachable from `./audit`'s published signatures and nameable
 * from no entry of the exports map. A consumer could not write the type of a value this method
 * returns, and a change to the private helper's return would have been a silent breaking change to
 * the published surface with every gate green.
 *
 * `meta` IS LUCID'S PAGINATION METADATA AND IS TYPED AS A RECORD rather than reproduced field by
 * field. Reproducing it would be a second declaration of a shape this package does not own, which is
 * the failure ABI-03 partitions foreign types to avoid; a record says what it is, carries no promise
 * sol cannot keep across a Lucid minor, and leaves `data` precisely typed, which is the half a caller
 * reads rows out of.
 */
export interface TenantAuditLogPage {
  readonly meta: Record<string, unknown>
  readonly data: Record<string, unknown>[]
}

/** The bounds a read may carry, on `created_at` and inclusive at both ends. */
export interface AuditLogRange {
  from?: Date
  to?: Date
}

/** What a streaming read may narrow, beside the authority it is reached through. */
export interface AuditStreamOptions extends AuditLogRange {
  batchSize?: number
}

/**
 * The one database method the append uses, narrowed so a null binding is spellable.
 *
 * It is the sibling of `WormQueryClient` in `worm_ledger_writer.ts` and exists for the same two
 * reasons: Lucid's `StrictValues` has no `null` member while a null tenant is this relation's
 * ordinary case, and a narrow surface states what the module depends on rather than carrying the
 * whole query client into a signature nothing else here needs.
 */
interface AuditQueryClient {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
}

/**
 * Writes append-only audit log rows to sol's own chain table and fans each persisted row out to any
 * host-registered destinations.
 *
 * EVERY ONE OF THE THREE METHODS CHANGED SHAPE ON 2026-11-05, and the reason is the same for all
 * three: `tenant_audit_logs` became the per-tenant shared-plane relation `13-audit-worm.md`'s
 * decision 11 always said it was. Before that it was declared on the shared plane with no axis,
 * registered nowhere, and read and written with no claim at all. That was not merely undeclared, it
 * was broken in production and nothing said so: the default install's own
 * `enable_rls_backoffice_isolation` migration already named this table and already applied a policy
 * requiring the row-scope setting to equal the row's tenant, the adapter sets that setting on no
 * query, and only `withBackofficeRls` sets it. So on any host that had applied sol's own default
 * migrations, `log()` was refused by `WITH CHECK` for every row, a null tenant included, and both
 * reads answered zero rows. The methods below are what those three operations look like when each one
 * carries the authority it actually needs.
 *
 * THE THREE AUTHORITIES, which is the whole shape of this class. A WRITE is WRM-11's append function
 * and carries no claim, because the chain admits an append whatever claim the writing transaction
 * holds and the runtime role has no privilege to insert any other way. A TENANT'S OWN READ is ISO-02's
 * `forTenant` inside ISO-09's bound, so it is one tenant's rows by construction. A READ ACROSS TENANTS
 * is ISO-03's `acrossTenants` on ISO-13's platform read transaction, which only an open SCP-05 session
 * holding `audit:read` and `shared-plane:read` can mint. Reading one's own audit log is a scope and
 * not a grant, which is `13-audit-worm.md` section 7's decision 4 in those words, and the split
 * between the last two read methods is that sentence made structural.
 */
export default class AuditLogService {
  /**
   * Append one row to the chain, through the one function WRM-11 admits a row by.
   *
   * It carries NO tenant claim and that is the invariant rather than a shortcut. WRM-11 states that
   * "the engine admits the append whatever claim the writing transaction carries", because an audit
   * row has to be writable from the paths that have no tenant in hand: a platform session's own
   * outcome, a scope bypass recorded outside any scope, a CLI lifecycle command. The integrity that
   * replaces the claim is that the function is the ONLY route, owned by a role the runtime role is not
   * a member of, with the runtime role holding no `INSERT` on the table at all. That half is the
   * migration's and it is measured in `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt`,
   * cases E2-P9 through E2-P11 for the privilege shape and E2-X18 for what stays open: the runtime
   * role can append a row attributed to any tenant it names, and cannot then change or remove it.
   */
  async log(options: LogOptions): Promise<AuditLogRow> {
    const row = await this.#appendReported(options)
    await this.#fanOut(row)
    return row
  }

  /**
   * The append with section 8's decision 1 taken, which is the posture a CHAINED append forces.
   *
   * THE DECISION AND THE DIVERGENCE, both stated because the second is real. `13-audit-worm.md`
   * section 8's decision 1 recommends "best-effort preserved, with the failure emitted as a
   * high-severity Isthmus event", on the argument that an audit write which fails its own request
   * converts an observability control into an availability risk, and the recommendation is taken in
   * the half sol can take: the failure is never SILENT. What sol cannot do is swallow it here. This
   * method answers `Promise<AuditLogRow>`, so a failed append has no row to return, and the two
   * shapes that would let it pretend otherwise are both worse than a throw: a nullable return makes
   * every caller handle an absence nobody checks, and a fabricated row is evidence that does not
   * exist. So the event fires and the error propagates, and whether the audited REQUEST fails is the
   * call site's, which is where it belongs: sol's own two callers are
   * `unpublished/platform_audit_writer.ts`, where a session's outcome row failing should fail the
   * session, and `unpublished/scope_bypass_audit.ts`, which is WRM-04 and catches deliberately so a
   * legitimate `unscoped()` is never broken by auditing.
   *
   * THE EVENT IS `audit.sink_write_failed` AND NOT A NEW ROW, because WRM-04 already declared that
   * row for exactly this condition one caller down, and a second id for "the audit write failed"
   * would be two names for one fact in `isthmus/registry.ts`. What this adds is that the emission is
   * no longer one caller's: every audit append in the package reports its own failure.
   */
  async #appendReported(options: LogOptions): Promise<AuditLogRow> {
    try {
      return await this.#append(options)
    } catch (error) {
      // NO `severity` IN THE CALL, which the compiler settled: `GuardEmitOptions` carries no such
      // field, because the severity is the REGISTRY ROW's and not the emitter's. `audit.sink_write_failed`
      // is declared `critical` at `isthmus/registry.ts` once, so two emitters of one id cannot
      // disagree about how loud it is, which is the same arrangement WRM-04's own emission has.
      emitIsthmusEvent('audit.sink_write_failed', {
        metadata: {
          action: options.action,
          tenant: options.tenantId ?? null,
          reason: error instanceof Error ? error.name : 'unknown',
        },
      })
      throw error
    }
  }

  /**
   * The append itself, as one statement against one function.
   *
   * THE CONNECTION IS RESOLVED HERE AND THE ROW NEVER GOES THROUGH THE ORM, which is why this is a
   * declared row in `raw-transaction.debt.json` rather than a query. There is no scope to mint a
   * transaction from, by the paragraph above; the statement is a single function call, so it needs no
   * transaction of its own; and the model this row belongs to narrows every static that could issue
   * an insert. The database service is imported lazily for the reason the logger above it is: this
   * module must stay loadable in a bare unit runner that never booted an application.
   */
  /**
   * The append itself, through WRM-03's writer rather than through a statement of its own.
   *
   * THIS METHOD USED TO ISSUE THE CALL AND THAT IS THE INVARIANT'S WHOLE SUBJECT. WRM-03's mechanism
   * is composition, "`AuditLogService` takes the writer as a dependency rather than calling
   * `Model.create`", and in this tree the model route was already gone, closed by ISO-02 narrowing
   * every static that could insert: what was left was this service calling the definer function with
   * six arguments and a row that joined no chain. The chain writer is the dependency now, so the
   * lock, the tail read, the position, the link and the retry are the same code the ledger runs.
   *
   * THE WRITER IS BUILT PER CALL AND NOT HELD, which is a divergence from "takes the writer as a
   * dependency" worth naming where a reader meets it. Nothing registers this service with a
   * container binding that could carry a writer, the deps are three configuration reads and a lazy
   * import, and the object holds no state between appends: the chain's state is in the database and
   * the lock is per transaction. What the per-call build costs is one object; what holding it would
   * cost is a service whose configuration is whatever it was at construction, which is the defect
   * ISO-10 exists for one layer over.
   *
   * IT IS ALSO THE FIRST CONSTRUCTION OF A CHAIN WRITER INSIDE SOL, which gives rule 1 of
   * `check-worm-writer-scope-seam.mjs` the subject that guard has declared absent since it landed:
   * the seam must be `solActiveScope` by identity and nothing else, and a construction here passing
   * an echo of the row's own tenant is what that rule exists to make red.
   */
  async #append(options: LogOptions): Promise<AuditLogRow> {
    const config = getConfig()
    const writer = new AuditChainWriter({
      // The database service is imported lazily for the reason the logger above it is: this module
      // must stay loadable in a bare unit runner that never booted an application.
      getDb: async () => (await import('@adonisjs/lucid/services/db')).default as unknown as WormDb,
      connectionName: config.backofficeConnectionName,
      schemaName: config.backofficeSchemaName,
      activeScope: solActiveScope,
      acknowledgeUnscopedAuditAppends: config.acknowledgeUnscopedAuditAppends === true,
    })

    const entry = await writer.append({
      tenantId: options.tenantId ?? null,
      actorType: options.actorType ?? 'system',
      actorId: options.actorId ?? null,
      action: options.action,
      metadata: options.metadata ?? null,
      ipAddress: options.ipAddress ?? null,
      // THE TIME IS SUPPLIED HERE AND NOT LEFT TO THE DATABASE, which is what puts it inside the
      // checksum. A column the database fills cannot be covered by a checksum the writer computes
      // before the insert, and a chain whose time is outside it is one a superuser can re-date
      // without breaking: `audit_chain_canonical.ts` carries the argument.
      createdAt: new Date().toISOString(),
    })

    return {
      id: entry.id,
      tenantId: entry.tenantId,
      actorType: entry.actorType,
      actorId: entry.actorId,
      action: entry.action,
      metadata: entry.metadata,
      ipAddress: entry.ipAddress,
      createdAt: entry.createdAt,
    }
  }

  /**
   * Fan the persisted row out to every registered destination, isolated
   * (`allSettled`) and bounded (`executeExtension` timeout). With no destinations
   * registered it returns immediately, so the default path adds nothing.
   */
  async #fanOut(row: AuditLogRow): Promise<void> {
    const registry = await this.#destinationRegistry()
    if (!registry || registry.list().length === 0) return

    const entry: AuditLogEntry = {
      id: row.id,
      tenantId: row.tenantId,
      actorType: row.actorType,
      actorId: row.actorId,
      action: row.action,
      metadata: row.metadata,
      ipAddress: row.ipAddress,
      createdAt: row.createdAt,
    }

    const destinations = registry.list()
    const results = await Promise.allSettled(
      destinations.map((destination) =>
        executeExtension(async (run) => run.complete(await destination.write(entry)), {
          label: `audit:${destination.name}`,
          timeoutMs: DESTINATION_TIMEOUT_MS,
        })
      )
    )

    let rejected = 0
    let deferred = 0
    let malformed = 0
    for (const [index, result] of results.entries()) {
      const destination = destinations[index]
      if (destination === undefined || result.status === 'rejected') continue
      const receipt = reportSinkReceipt(destination.name, row, result.value)
      if (receipt.kind === 'deferred') deferred += 1
      else if (receipt.kind === 'rejected') {
        rejected += 1
        if (receipt.reason === 'malformed-receipt') malformed += 1
      }
    }

    const failed = results.filter((r) => r.status === 'rejected').length
    if (failed > 0 || rejected > 0 || deferred > 0) {
      const logger = await lazyLogger()
      logger?.warn(
        { action: row.action, failed, rejected, deferred, malformed, total: results.length },
        'audit.log: some destinations did not accept the row (the canonical DB row is unaffected)'
      )
    }
  }

  /** Resolve the host destination registry from the container, best-effort. */
  async #destinationRegistry(): Promise<AuditLogDestinationRegistry | undefined> {
    try {
      const app = (await import('@adonisjs/core/services/app')).default
      return await app.container.make(AuditLogDestinationRegistry)
    } catch {
      return undefined
    }
  }

  /**
   * One tenant reading its own audit trail, paginated.
   *
   * IT TAKES THE SCOPE AND NOT A TENANT ID, which is the signature change a host notices. A string is
   * a value any caller can write and a scope is not, which is LIF-02's subject, and the old signature
   * made "whose audit log is this" an argument a controller could get wrong. It cannot be got wrong
   * now: the filter is built from the tenant the scope was minted for, and the bound is opened here so
   * the row-scope setting the policy reads is set on the very transaction the query runs on.
   */
  async listForTenant(
    scope: ActiveTenantScope,
    page = 1,
    limit = 50,
    range: AuditLogRange = {}
  ): Promise<TenantAuditLogPage> {
    return withBackofficeRls(scope, async (bound) => {
      const paginator = await paginateForTenant(scope, bound, page, limit, range)
      return paginator.serialize() as TenantAuditLogPage
    })
  }

  /**
   * Stream one tenant's audit rows for export, batch by batch, oldest first.
   *
   * Unlike {@link AuditLogService.listForTenant} (capped at 200 per page for the REST API) this is
   * uncapped and
   * yields page-sized batches, so a tenant with a very deep history is never materialized in memory
   * at once. Ordering is `(created_at, id)` ascending for a deterministic, resumable sweep.
   *
   * THE WHOLE STREAM RUNS INSIDE ONE BOUND, which is a property rather than an implementation detail:
   * every batch is read on the one transaction the row-scope setting was set on, so a long export
   * cannot have a later page answered by a pooled connection that never carried the claim. The cost
   * is stated rather than hidden: the batches are collected before the first one is yielded, because
   * a generator that yielded from inside the bound would hand control to a consumer while a
   * transaction was open and let that consumer hold it for as long as it liked.
   */
  async *exportStreamForTenant(
    scope: ActiveTenantScope,
    options: AuditStreamOptions = {}
  ): AsyncGenerator<TenantAuditLog[]> {
    const batchSize = Math.max(1, options.batchSize ?? 500)
    const batches = await withBackofficeRls(scope, async (bound) => {
      const out: TenantAuditLog[][] = []
      let page = 1
      for (;;) {
        const rows = await pageForTenant(scope, bound, page, batchSize, options)
        if (rows.length === 0) break
        out.push(rows)
        if (rows.length < batchSize) break
        page++
      }
      return out
    })
    for (const batch of batches) yield batch
  }

  /**
   * Stream EVERY tenant's audit rows, which is a read across tenants and needs a session to be one.
   *
   * `trx` is ISO-13's platform read transaction, which only an open SCP-05 session mints, and the
   * session has to hold `audit:read` beside `shared-plane:read` because WRM-11 puts this chain behind
   * its own grant. `reason` is the per-sweep sentence `check-backoffice-sweeps.mjs` demands a row for
   * in `backoffice-sweeps.ledger.json`.
   *
   * IT IS A SEPARATE METHOD AND NOT A NULLABLE ARGUMENT, which is the correction worth stating. The
   * old `exportStream` took `tenantId?: string` and swept the fleet when it was absent, so the most
   * privileged read sol offers was the DEFAULT, reached by leaving an argument out. Decision 4 of
   * `13-audit-worm.md` section 7 separates the two authorities, and an optional field cannot express
   * that: one of these takes a scope and the other takes a session's transaction, and no caller
   * reaches the second by forgetting something.
   */
  async *exportStreamAcrossTenants(
    trx: PlatformReadTransaction,
    reason: string,
    options: AuditStreamOptions = {}
  ): AsyncGenerator<TenantAuditLog[]> {
    const batchSize = Math.max(1, options.batchSize ?? 500)
    let page = 1
    for (;;) {
      const q = acrossTenants<TenantAuditLog>(TenantAuditLog, trx, reason)
        .orderBy('created_at', 'asc')
        .orderBy('id', 'asc')
      applyRange(q, options)
      const rows = await q.forPage(page, batchSize)
      if (rows.length === 0) break
      yield rows
      if (rows.length < batchSize) break
      page++
    }
  }
}

/**
 * The range clause, written once for the three reads that carry it.
 *
 * It takes the builder as `{ where }` rather than a Lucid type, because the two builders it is called
 * with are a `ScopedModelQuery` and Lucid's own `ModelQueryBuilderContract` and the clause is the same
 * two statements on either. ISO-02's narrowing is on the STATIC side, so nothing here widens it.
 */
function applyRange(
  q: { where(column: string, operator: string, value: Date): unknown },
  range: AuditLogRange
): void {
  if (range.from) q.where('created_at', '>=', range.from)
  if (range.to) q.where('created_at', '<=', range.to)
}

/** One page of a tenant's own rows, through ISO-02's only entry. */
async function pageForTenant(
  scope: ActiveTenantScope,
  bound: Parameters<Parameters<typeof withBackofficeRls>[1]>[0],
  page: number,
  batchSize: number,
  range: AuditLogRange
): Promise<TenantAuditLog[]> {
  const q = TenantAuditLog.forTenant(scope, bound).orderBy('created_at', 'asc').orderBy('id', 'asc')
  applyRange(q, range)
  return (await q.forPage(page, batchSize)) as TenantAuditLog[]
}

/** One paginated page of a tenant's own rows, newest first, through ISO-02's only entry. */
async function paginateForTenant(
  scope: ActiveTenantScope,
  bound: Parameters<Parameters<typeof withBackofficeRls>[1]>[0],
  page: number,
  limit: number,
  range: AuditLogRange
) {
  const q = TenantAuditLog.forTenant(scope, bound).orderBy('created_at', 'desc')
  applyRange(q, range)
  return q.paginate(page, Math.min(limit, 200))
}

/**
 * One row of the append function's result, read column by column.
 *
 * Every field is converted rather than cast, because the driver answers `tenant_id` as a string, a
 * `null` or a `Buffer` depending on the column type the host's migration chose, and `created_at` as a
 * `Date` on `pg` and a string through a proxy. A cast would have asserted a shape nobody checked,
 * which is what `06-isolation.md` means about an assertion not checking the shape it asserts.
 */
function rowOf(written: Record<string, unknown>): AuditLogRow {
  const text = (value: unknown): string | null => (value === null ? null : String(value))
  return {
    id: String(written['id']),
    tenantId: text(written['tenant_id']),
    actorType: written['actor_type'] as AuditActorType,
    actorId: text(written['actor_id']),
    action: String(written['action']),
    metadata: (written['metadata'] ?? null) as Record<string, unknown> | null,
    ipAddress: text(written['ip_address']),
    createdAt:
      written['created_at'] instanceof Date
        ? written['created_at'].toISOString()
        : String(written['created_at']),
  }
}

export { AuditLogService }
