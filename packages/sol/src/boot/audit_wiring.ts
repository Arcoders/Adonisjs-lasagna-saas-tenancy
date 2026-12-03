import { Database } from '@adonisjs/lucid/database'
import AuditLogService from '../audit/audit_log_service.js'
import AuditLogDestinationRegistry from '../audit/audit_log_destination_registry.js'
import {
  checkChainConstraintShape,
  unreadableChainConstraintWarning,
  type ChainCatalogReader,
} from '../audit/unpublished/chain_constraint_read.js'
import {
  checkImmutabilityTriggerShape,
  unknownTriggerWarning,
  weakTriggerWarning,
} from '../audit/unpublished/immutability_trigger_boot.js'
import type { TriggerCatalogReader } from '../audit/immutability_triggers.js'
import { getConfig } from '../config.js'
import type { InstallerContext, ProviderInstaller } from './installer.js'

/**
 * Audit plane: the audit log service and its host-populated destination registry
 * (a Map, so it must be a singleton for a host's registrations to be visible to
 * the writers), plus WRM-09's boot check over the chain's uniqueness. The
 * impersonation service left with its package, which wires itself through the
 * plugin platform.
 *
 * IT WAS REGISTER-ONLY UNTIL 2026-12-02, and the `ready` phase below is why that
 * changed. WRM-09 replaces a withdrawn compile-time claim with a runtime control,
 * so there has to be a production caller: the verdict and its refusal are pure
 * functions and would otherwise have been published, barrelled and read by
 * nothing, which is the R4 shape `01-diagnosis.md` counts 75 of in the old core
 * and which this very wave produced once already, in the commit that landed
 * WRM-02's verdict kinds.
 *
 * `ready` AND NOT `boot`, which is finding 11 of the round of 2026-11-06 applied
 * here rather than re-learned: the isolation preconditions moved to `ready` for
 * the same reason, and a refusal thrown from `ready` reaches
 * `stopServingAfterBootRefusal` in the provider, which is the only path that stops
 * a process whose socket is already listening.
 */
export const auditWiring: ProviderInstaller = {
  name: 'audit',

  register(ctx: InstallerContext): void {
    ctx.app.container.singleton(AuditLogService, () => new AuditLogService())
    ctx.app.container.singleton(
      AuditLogDestinationRegistry,
      () => new AuditLogDestinationRegistry()
    )
  },

  async ready(ctx: InstallerContext): Promise<void> {
    const config = getConfig()
    const db = await ctx.app.container.make(Database)
    const connection = db.connection(
      config.backofficeConnectionName
    ) as unknown as ChainCatalogReader
    const outcome = await checkChainConstraintShape(connection, config.backofficeSchemaName)
    // THE THREE OUTCOMES GET THREE DIFFERENT TREATMENTS AND ONLY ONE OF THEM IS SILENT. A refusal
    // has already been thrown by the check itself; what reaches here is one of the three it does not
    // refuse on. `checked` is the clean case. `no-table` is a host that has not run the migration,
    // which `migration_drift_check` owns and which it would be wrong to warn about twice. And
    // `unreadable` is the one that must not read as a pass: the warning says what it does not know
    // and what that costs, because a check that could not run and said nothing is the shape this
    // repository is named after.
    if (outcome.kind === 'unreadable') {
      const message = unreadableChainConstraintWarning(outcome.why, config.backofficeSchemaName)
      ctx.warnWhenBooted((logger) => logger.warn(message))
    }

    // WRM-05's SHAPE CHECK RUNS AFTER WRM-09's AND THAT ORDER IS NOT ARBITRARY. WRM-09's refusal is
    // about the chain's uniqueness and names a constraint; this one is about whether the engine
    // refuses a mutation at all. A host with both problems should read the constraint refusal first,
    // because its repair is a migration it can run, where this one's repair is a command only the
    // chain owner's credential can run. Both are in `ready` rather than `boot` for finding 11 of the
    // round of 2026-11-06: a refusal thrown from `ready` reaches `stopServingAfterBootRefusal`, which
    // is the only path that stops a process whose socket is already listening.
    //
    // THE FLAG IS READ HERE AND PASSED IN, so the judgement stays a pure function with a witness for
    // both postures. It is an `isolation` block member and not a top-level one, which
    // `11-config-boot.md` adjudicated, so it is not a member of `AcknowledgementFlag` and the refusal
    // names it as a string.
    const shape = await checkImmutabilityTriggerShape(
      connection as unknown as TriggerCatalogReader,
      config.backofficeSchemaName,
      config.isolation?.acknowledgeUnhardenedAuditTriggers === true
    )
    // EVERY ARM BUT `refusing` SAYS SOMETHING, which is the half that makes this check honest: a
    // `weak` host is the one every existing deployment is, and an `unknown` one is a read that did not
    // happen. Reporting neither would leave the refusal looking like the whole control.
    if (shape.kind === 'weak' || shape.kind === 'both') {
      const notes = shape.kind === 'weak' ? shape.notes : shape.weak
      const message = weakTriggerWarning(notes)
      ctx.warnWhenBooted((logger) => logger.warn(message))
    }
    if (shape.kind === 'unknown' || shape.kind === 'both') {
      const notes = shape.kind === 'unknown' ? shape.notes : shape.unknown
      const message = unknownTriggerWarning(notes)
      ctx.warnWhenBooted((logger) => logger.warn(message))
    }
  },
}
