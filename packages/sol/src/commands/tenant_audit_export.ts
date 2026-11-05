import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import app from '@adonisjs/core/services/app'
import { createWriteStream } from 'node:fs'
import { once } from 'node:events'
import type { Writable } from 'node:stream'
import AuditLogService from '../audit/audit_log_service.js'
import { auditRowToRecord, csvHeader, toCsvRow } from '../audit/unpublished/audit_export.js'
import { admitTenantScope } from '../scope/active_tenant_scope.js'
import { resolveTenantRepository } from '../sdk/resolve_tenant_repository.js'
import * as tenancy from '../tenancy.js'
import type TenantAuditLog from '../audit/tenant_audit_log.js'

/**
 * Export the immutable audit trail for auditors / GDPR Art.15 + Art.20. Streams
 * row batches and writes incrementally, so a tenant with millions of rows is
 * never held in memory. When writing to stdout (no `--out`), the data stream is
 * the only thing emitted, so it stays pipe-friendly.
 *
 * `--tenant` IS NO LONGER OPTIONAL IN THE SENSE IT WAS, which is the change of 2026-11-05 and the
 * one thing an operator notices. Until that date omitting it swept every tenant's audit rows, so the
 * most privileged read sol offers was reached by leaving a flag out, and it was reached with no
 * session, no grant and no ledger row. `13-audit-worm.md` section 7's decision 4 separates the two
 * authorities, and this command now asks for one of them explicitly: with `--tenant` it reads that
 * tenant's own chain through ISO-02's `forTenant`, and with `--all-tenants` it opens an SCP-05
 * platform session holding `shared-plane:read` and `audit:read` and reads through ISO-13's platform
 * read transaction. Passing neither is an error rather than a default, because there is no safe
 * guess: one of the two is a tenant's own data and the other is the whole fleet's.
 *
 * WHAT `--all-tenants` NEEDS FROM THE HOST, said here because the refusal is otherwise puzzling at a
 * terminal. A platform session is minted only after `platform.resolveOperator` says who is acting and
 * `platform.authorize` says they may, both of which are host hooks. A host that has configured
 * neither cannot open one, so this flag refuses on such a host and the per-tenant route still works.
 * That is ISO-13's design rather than a gap: a read across every tenant's audit trail is exactly the
 * operation that should be impossible to perform anonymously.
 */
export default class TenantAuditExport extends BaseCommand {
  static readonly commandName = 'tenant:audit:export'
  static readonly description =
    'Export the immutable audit log as JSON or CSV (for auditors / GDPR data access & portability)'
  static readonly options: CommandOptions = { startApp: true }

  @flags.string({
    flagName: 'tenant',
    description: 'Tenant ID whose own audit trail to export.',
  })
  declare tenant?: string

  @flags.boolean({
    flagName: 'all-tenants',
    default: false,
    description:
      'Export every tenant (incl. system rows). Opens a platform session and needs the audit:read grant.',
  })
  declare allTenants: boolean

  @flags.string({
    flagName: 'reason',
    description: 'Why this fleet-wide export is being taken. Required with --all-tenants.',
  })
  declare reason?: string

  @flags.string({ flagName: 'from', description: 'ISO 8601 lower bound on created_at (inclusive)' })
  declare from?: string

  @flags.string({ flagName: 'to', description: 'ISO 8601 upper bound on created_at (inclusive)' })
  declare to?: string

  @flags.string({ flagName: 'format', default: 'json', description: 'Output format: json | csv' })
  declare format: string

  @flags.string({
    flagName: 'out',
    description: 'Write to this file instead of stdout (overwritten if it exists)',
  })
  declare out?: string

  async run() {
    const format = this.format.toLowerCase()
    if (format !== 'json' && format !== 'csv') {
      this.logger.error(`Unknown --format "${this.format}". Use "json" or "csv".`)
      this.exitCode = 1
      return
    }

    // THE TWO AUTHORITIES ARE EXCLUSIVE AND NEITHER IS A DEFAULT. Both flags together is an error
    // rather than a precedence rule, because a precedence rule means one of the two was silently
    // ignored and the operator cannot tell which read they got.
    const oneTenant = typeof this.tenant === 'string' && this.tenant.length > 0
    if (oneTenant && this.allTenants) {
      this.logger.error(
        '--tenant and --all-tenants are two different authorities: one tenant reading its own ' +
          'chain, and a platform session reading every tenant. Pass exactly one.'
      )
      this.exitCode = 1
      return
    }
    if (!oneTenant && !this.allTenants) {
      this.logger.error(
        'Pass --tenant <id> to export one tenant own audit trail, or --all-tenants to export ' +
          'every tenant. There is no default: the second reads the whole fleet and needs a ' +
          'platform session holding the audit:read grant.'
      )
      this.exitCode = 1
      return
    }
    if (this.allTenants && !(typeof this.reason === 'string' && this.reason.trim().length > 0)) {
      this.logger.error(
        '--all-tenants needs --reason: ISO-03 requires a sentence per sweep, which is what a ' +
          'reviewer reads beside the session row this export writes to the platform audit ledger.'
      )
      this.exitCode = 1
      return
    }

    const from = this.#parseDate(this.from, 'from')
    if (from === INVALID) return
    const to = this.#parseDate(this.to, 'to')
    if (to === INVALID) return

    const audit = await app.container.make(AuditLogService)
    const toFile = typeof this.out === 'string' && this.out.length > 0

    // One destination opened once (a file stream, or stdout), never reopened
    // per row. `write` honors backpressure so a slow consumer can't make us
    // buffer the whole export in memory.
    const stream: Writable = toFile ? createWriteStream(this.out!) : process.stdout
    let streamError: Error | undefined
    stream.on('error', (err: Error) => {
      streamError = err
    })
    const write = async (chunk: string) => {
      if (streamError) throw streamError
      if (!stream.write(chunk)) await once(stream, 'drain')
    }

    const range = {
      ...(from !== undefined ? { from } : {}),
      ...(to !== undefined ? { to } : {}),
      batchSize: 500,
    }

    try {
      await write(format === 'json' ? '[' : `${csvHeader()}\n`)

      let count = 0
      const emit = async (batch: TenantAuditLog[]) => {
        for (const row of batch) {
          const record = auditRowToRecord(row)
          if (format === 'json') {
            await write(`${count === 0 ? '\n' : ',\n'}${JSON.stringify(record)}`)
          } else {
            await write(`${toCsvRow(record)}\n`)
          }
          count++
        }
      }

      if (oneTenant) {
        for await (const batch of audit.exportStreamForTenant(
          await this.#scopeFor(this.tenant!),
          range
        )) {
          await emit(batch)
        }
      } else {
        await this.#sweep(audit, this.reason!.trim(), range, emit)
      }

      if (format === 'json') await write(count === 0 ? ']\n' : '\n]\n')

      if (toFile) {
        stream.end()
        await new Promise<void>((resolve, reject) => {
          stream.on('finish', () => resolve())
          stream.on('error', reject)
        })
        // Only speak when stdout is free (writing to a file); otherwise the data
        // stream must be the sole stdout content for piping.
        this.logger.success(`Exported ${count} audit row(s) to ${this.out} (${format}).`)
      }
    } catch (error: any) {
      if (toFile) stream.destroy()
      this.logger.error(`Audit export failed: ${error?.message ?? 'unknown'}`)
      this.exitCode = 1
    }
  }

  /**
   * The scope for one tenant's own export, admitted on the widest set this command can justify.
   *
   * `accepts` NAMES SIX STATES AND THE REASON IS THE REGULATION. LIF-03 requires the set to be
   * written out at every door, and an audit export is the one operational path where a refused tenant
   * is the normal case: a data subject exercising GDPR Article 15 against a suspended account, or an
   * auditor reading the trail of a tenant that failed provisioning, are exactly the reads this
   * command exists for. `unrecognised-status` is NOT in the set, because that is sol failing to
   * understand the tenant row rather than the tenant being in a state somebody chose, and exporting
   * on a status nothing recognises would be a read whose subject nobody can describe.
   */
  async #scopeFor(tenantId: string) {
    const repo = await resolveTenantRepository()
    const tenant = await repo.findById(tenantId, true)
    if (!tenant) {
      throw new Error(
        `No tenant "${tenantId}" in the tenant registry, so there is no scope to read its audit ` +
          `trail through. An audit row whose tenant was deleted from the registry is reachable with ` +
          `--all-tenants, which reads across tenants under a platform session.`
      )
    }
    return admitTenantScope({
      tenant,
      entry: 'command',
      accepts: ['serve', 'suspended', 'soft-deleted', 'deleted-status', 'provisioning', 'failed'],
    })
  }

  /**
   * The fleet-wide export, inside one platform session and one read transaction.
   *
   * The session is opened for the whole sweep rather than per batch, so the ledger carries ONE row
   * for one operator decision instead of a row per page, and every batch is read on the transaction
   * whose session the engine policy is checking.
   */
  async #sweep(
    audit: AuditLogService,
    reason: string,
    range: { from?: Date; to?: Date; batchSize?: number },
    emit: (batch: TenantAuditLog[]) => Promise<void>
  ): Promise<void> {
    await tenancy.runAsPlatform(
      { system: { entry: 'command', name: 'tenant-audit-export' } },
      { grants: ['shared-plane:read', 'audit:read'], reason },
      async (session) =>
        session.readTransaction(async (trx) => {
          for await (const batch of audit.exportStreamAcrossTenants(trx, reason, range)) {
            await emit(batch)
          }
        })
    )
  }

  #parseDate(value: string | undefined, flag: 'from' | 'to'): Date | undefined | typeof INVALID {
    if (!value) return undefined
    const date = new Date(value)
    if (Number.isNaN(date.getTime())) {
      this.logger.error(`--${flag} "${value}" is not a valid ISO 8601 date.`)
      this.exitCode = 1
      return INVALID
    }
    return date
  }
}

const INVALID = Symbol('invalid-date')
