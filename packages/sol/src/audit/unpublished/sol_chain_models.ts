import { registeredModels } from '../../models/registry.js'
import { IMMUTABLE_TABLES } from '../immutable_tables.js'
import tenantAuditLog from '../tenant_audit_log.js'
import wormLedgerEntry from './worm_ledger_model.js'

/**
 * The two relations WRM-11 owns, as a VALUE the boot reads rather than an import chain it depends on.
 *
 * WHY THIS MODULE EXISTS AT ALL, which is the only interesting thing about four lines of array. A
 * model joins ISO-05's derivation by calling `registerModel` in its own module body, so it is
 * registered if and only if something imported that module. Sol's own two were registered from
 * 2026-11-05 by exactly one route: `installers.ts` statically imports `audit_wiring.ts`, which
 * statically imports `audit_log_service.ts`, which statically imports `tenant_audit_log.ts`. That
 * chain works, and it works for a reason nobody wrote down and no gate reads, three modules away from
 * the derivation and through a module whose job is dependency injection. Make one of those imports
 * dynamic, which is a change a bundler or a lazy-loading pass makes for its own good reasons, and the
 * derived set is empty again, `assertRowScopeTablesDeclared` refuses every bare install again, and the
 * only symptom is the refusal finding 3 of the round of 2026-11-04 spent a worktree diagnosing.
 *
 * So the dependency is a value the reader reads. `isolation_wiring.ts` imports {@link SOL_CHAIN_MODELS}
 * and calls {@link assertSolChainModelsRegistered} before it derives, which makes the edge impossible
 * to drop by accident: a side-effect import can be removed by a tool that sees no binding used, and an
 * array whose members are compared cannot.
 */
export const SOL_CHAIN_MODELS = [tenantAuditLog, wormLedgerEntry] as const

/**
 * Refuse rather than derive an empty set, naming the model that did not reach the registry.
 *
 * IT IS A BOOT-TIME DERIVATION AND NOT A SPEC, which is the difference between this and the shape it
 * replaces. A spec asserting the two are registered passes in a test runner that imported them and
 * says nothing about a production process whose module graph differs, and the module graph is exactly
 * what varies here. This reads the registry the derivation is about to read, in the same process, at
 * the same instant.
 *
 * It holds the ARRAY against `IMMUTABLE_TABLES` in both directions as well, because the two are the
 * same subject spelled twice and discipline rule 3 is about that: a third chain table added to
 * `13-audit-worm.md`'s array with no model would otherwise arrive as a relation the renderer writes
 * no policy for, which is the failure this whole repair is about, one table further along.
 */
export function assertSolChainModelsRegistered(): void {
  const registered = new Set(registeredModels())
  const missing = SOL_CHAIN_MODELS.filter((model) => !registered.has(model))
  if (missing.length > 0) {
    const names = missing.map((model) => (model as { name?: string }).name ?? '<anonymous>')
    throw new Error(
      `Sol's own chain models did not reach the model registry in this process: ` +
        `${names.join(', ')}. They are registered by their own module bodies, so reaching here means ` +
        `something that used to import them no longer does, and ISO-05's derivation is about to ` +
        `answer with a smaller set than this deployment actually has. The relations ` +
        `13-audit-worm.md's WRM-11 owns are ${IMMUTABLE_TABLES.join(' and ')}, and a shared-plane ` +
        `relation missing from the derivation is one the choke refuses by name and the renderer ` +
        `writes no policy for.`
    )
  }

  // THE OTHER DIRECTION, which is the half a hand-written list never fails in. `IMMUTABLE_TABLES` is
  // the declaration `13-audit-worm.md` builds its trigger matrix and its migration stubs on, so a
  // table added there and not here is a relation sol chains and does not protect.
  const declared = new Set(
    SOL_CHAIN_MODELS.map((model) => (model as unknown as { table: string }).table)
  )
  const unmodelled = IMMUTABLE_TABLES.filter((table) => !declared.has(table))
  if (unmodelled.length > 0) {
    throw new Error(
      `${unmodelled.join(', ')} is in 13-audit-worm.md's IMMUTABLE_TABLES and no model in ` +
        `SOL_CHAIN_MODELS declares it. A table sol chains is a per-tenant shared-plane relation by ` +
        `decision 11 of that document's section 8, so it owes the four statics ISO-05's derivation ` +
        `and ISO-13's renderer read. Add the declaration beside tenant_audit_log.ts and ` +
        `worm_ledger_model.ts rather than widening this check.`
    )
  }
}
