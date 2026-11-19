import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { getConfig } from '@adonisjs-lasagna/sol'
import { resolveTenantRepository } from '@adonisjs-lasagna/sol/sdk'
import { tenancy } from '@adonisjs-lasagna/sol'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { principalMacSelectors } from '../../audit/audit_seam.js'
import { parseActorAttribution, parsePurgeIntent, type PurgeIntent } from './purge_intent.js'
import AiComplianceService, { type PurgeSummary } from '../ai_compliance_service.js'
import VectorStoreService from '../../retrieval/vector_store_service.js'

/**
 * Operator-privileged erasure of a tenant's AI data: the response-cache epoch,
 * conversation memory, companion device sessions and embeddings. Composes the existing
 * purge seams through `AiComplianceService`, records the admin action in the audit log
 * (best-effort), and reports an HONEST per-step summary. Scopes:
 *
 *   tenant:ai:purge --tenant <uuid> --force              # everything for a tenant
 *   tenant:ai:purge --tenant <uuid> --principal <id>     # one user (GDPR Art.17)
 *   tenant:ai:purge --tenant <uuid> --source <key>       # one document
 *
 * `--dry-run` previews the counts and writes nothing (no delete, no epoch bump).
 * A full-tenant purge requires `--force`; per-user and per-source erasures do not
 * (they are the routine DSAR path). The immutable AI audit chain is non-PII and
 * intentionally survives.
 */
export default class TenantAiPurge extends BaseCommand {
  static readonly commandName = 'tenant:ai:purge'
  static readonly description =
    'Erase a tenant, principal, or document AI data (memory + response cache + companion sessions + embeddings) for GDPR'
  static readonly options: CommandOptions = { startApp: true }

  @flags.string({ flagName: 'tenant', description: 'Tenant id (uuid) to purge (required)' })
  declare tenant?: string

  @flags.string({
    flagName: 'principal',
    description:
      'Purge only this principal (per-user GDPR erasure: memory, companion sessions and their embeddings)',
  })
  declare principal?: string

  @flags.string({ flagName: 'source', description: 'Purge only this document source key' })
  declare source?: string

  @flags.boolean({
    flagName: 'dry-run',
    default: false,
    description: 'Preview the counts and write nothing (no delete, no epoch bump)',
  })
  declare dryRun: boolean

  @flags.boolean({
    flagName: 'force',
    alias: 'y',
    default: false,
    description: 'Required for a full-tenant purge (skips the confirmation)',
  })
  declare force: boolean

  @flags.boolean({
    flagName: 'verify-chain',
    default: false,
    description: 'Also re-walk the full AI audit chain and record the result (O(n))',
  })
  declare verifyChain: boolean

  @flags.string({
    flagName: 'actor',
    description: 'Operator identity recorded in the audit row (defaults to the OS user)',
  })
  declare actor?: string

  async run() {
    const ai = getConfig().ai
    if (!ai) {
      this.logger.error('config.ai is not configured; there is no AI data to purge.')
      this.exitCode = 1
      return
    }
    if (!this.tenant) {
      this.logger.error('--tenant <uuid> is required.')
      this.exitCode = 1
      return
    }

    // THE INPUTS ARE PARSED ONCE, HERE, and every refusal names the flag to fix. The
    // ternary this replaces read `this.principal ? 'user' : this.source ? 'source' :
    // 'tenant'`, so an empty `--principal` was present and falsy and widened a per-user
    // erasure into a FULL TENANT purge.
    const attribution = parseActorAttribution(this.actor)
    if (!attribution.ok) {
      this.logger.error(attribution.reason)
      this.exitCode = 1
      return
    }
    const parsed = parsePurgeIntent(
      { principal: this.principal, source: this.source },
      attribution.actor
    )
    if (!parsed.ok) {
      this.logger.error(parsed.reason)
      this.exitCode = 1
      return
    }
    const intent = parsed.intent

    // WARN AND PROCEED, by the user's decision of 2026-11-18 and against the first
    // recommendation. Refusing a lawful Article 17 erasure because a container has no OS
    // username is worse than recording one with no name, so the guard fires either way,
    // the warning prints unless the deployment has acknowledged the posture, and the
    // erasure runs.
    // The GUARD is emitted by the service, where the attribution reaches the audit row
    // and where a spec can reach it without booting ace. What belongs here is the
    // operator-facing half: the advice, which needs the logger and the config.
    if (intent.actor.kind === 'unavailable') {
      if (ai.acknowledgeUnattributedPurge !== true) {
        this.logger.warning(
          `Recording this erasure with NO operator attribution (${intent.actor.code}). ` +
            'Pass --actor <id> to name yourself, or set config.ai.acknowledgeUnattributedPurge ' +
            'to true if this deployment has no OS user and you accept unattributed rows.'
        )
      }
    }

    const target = await this.#resolveErasureTarget(this.tenant)
    if (target.kind === 'absent') {
      this.logger.error(`Tenant not found: ${this.tenant}`)
      this.exitCode = 1
      return
    }
    // A SOFT-DELETED TARGET PROCEEDS, and the report says which it was. The population
    // this command serves is by construction already deleted or suspended: an erasure
    // request arrives after the account is gone far more often than before it. Saying
    // which one it found is what keeps that from being a silent assumption.
    if (target.kind === 'soft-deleted') {
      this.logger.info(`Tenant ${this.tenant} is soft-deleted; proceeding with the erasure.`)
    }
    const tenant = target.tenant

    if (this.dryRun) {
      await this.#preview(tenant, intent, ai.embedding !== undefined)
      return
    }

    // A full-tenant erasure is the destructive one; per-user / per-source are the
    // routine DSAR path and do not require --force.
    if (intent.scope === 'tenant' && !this.force) {
      const ok = await this.prompt.confirm(
        `Purge ALL AI data (memory + cache + companion sessions + embeddings) for tenant ${tenant.id}? ` +
          `This cannot be undone.`
      )
      if (!ok) {
        this.logger.info('Aborted.')
        return
      }
    }

    const compliance = await this.app.container.make(AiComplianceService)
    const summary = await compliance.purge(tenant, intent, { verifyChain: this.verifyChain })

    this.#report(summary)
    this.exitCode = summary.ok ? 0 : 1
  }

  /**
   * Read-only preview: report the embedding count that would be erased, writing nothing.
   *
   * Takes the SAME intent the real run does, so a dry run cannot report a different scope
   * from the thing it previews. It used to take a `scope` the caller had re-derived.
   */
  async #preview(
    tenant: TenantModelContract,
    intent: PurgeIntent,
    embeddingsEnabled: boolean
  ): Promise<void> {
    let embeddings = 0
    if (embeddingsEnabled) {
      const store = await this.app.container.make(VectorStoreService)
      embeddings = await tenancy.run(
        tenant as never,
        // The command half of the purge seam, so `command` rather than the provider's `job`, and the
        // same operational set: an ace purge is run ON a tenant that is suspended or already
        // soft-deleted more often than not.
        {
          entry: 'command',
          accepts: [
            'serve',
            'suspended',
            'soft-deleted',
            'deleted-status',
            'provisioning',
            'failed',
            'unrecognised-status',
          ],
        },
        async () => {
          // No assertions: each arm reads the value its own scope carries, which is what
          // the union bought. `this.principal!` and `this.source!` are gone.
          if (intent.scope === 'user')
            return store.countByActor(
              tenant as never,
              // The same selector LIST the real delete is given, so the preview counts the rows
              // the erasure would actually reach rather than the ones today's derivation names.
              principalMacSelectors(tenant.id, intent.rawPrincipal)
            )
          if (intent.scope === 'source') return store.countBySource(tenant as never, intent.source)
          return store.count(tenant as never)
        }
      )
    }
    this.logger.info(
      `[dry-run] scope=${intent.scope} tenant=${tenant.id}: would delete ${embeddings} embedding(s); ` +
        `conversation memory, companion device sessions and the response cache would also be ` +
        `cleared (Redis-resident, not counted here: a preview must not SCAN the keyspace). ` +
        `No changes were made.`
    )
  }

  /**
   * Resolve the tenant an erasure names, INCLUDING one already soft-deleted.
   *
   * One home for the resolution, three members, consumed by a caller with no `default`.
   * The shipped code called `repo.findByIdOrFail(this.tenant)` in a `try/catch` that
   * printed `error.message`, which conflates "no such tenant" with any other repository
   * failure and, more to the point, passes no `includeDeleted`, so an erasure for an
   * account that had already been deleted failed to find its target.
   *
   * **Honest weak mechanism, in those words:** core's
   * `findByIdOrFail(id, includeDeleted?)` leaves the argument optional and the type
   * belongs to core, so nothing types this call site into passing `true`. What the clause
   * buys is one home for the resolution, a three-member return a caller must branch on,
   * and a scan that makes a bare `findByIdOrFail` in this file a red build.
   * `includeDeleted` appears zero times in `packages/ai/{src,providers}` before this
   * change and once after.
   */
  async #resolveErasureTarget(
    id: string
  ): Promise<
    | { readonly kind: 'live'; readonly tenant: TenantModelContract }
    | { readonly kind: 'soft-deleted'; readonly tenant: TenantModelContract }
    | { readonly kind: 'absent' }
  > {
    const repo = await resolveTenantRepository()
    try {
      const tenant = await repo.findByIdOrFail(id, true)
      const deletedAt = (tenant as { deletedAt?: unknown }).deletedAt
      return deletedAt === null || deletedAt === undefined
        ? { kind: 'live', tenant }
        : { kind: 'soft-deleted', tenant }
    } catch {
      return { kind: 'absent' }
    }
  }

  /** Print the honest per-step summary; a `failed` step means a non-zero exit and a retry. */
  #report(summary: PurgeSummary): void {
    for (const step of summary.steps) {
      const count = step.count !== undefined ? ` (${step.count})` : ''
      const code = step.code ? ` [${step.code}]` : ''
      const line = `  ${step.step}: ${step.status}${count}${code}`
      if (step.status === 'failed') this.logger.log(this.colors.red(line))
      else if (step.status === 'skipped') this.logger.log(this.colors.dim(line))
      else this.logger.log(this.colors.green(line))
    }
    const head = `${summary.scope} purge for ${summary.tenantId}: ${summary.ok ? 'OK' : 'INCOMPLETE (retry)'}`
    this.logger.log(summary.ok ? this.colors.green(head) : this.colors.red(head))
  }
}
