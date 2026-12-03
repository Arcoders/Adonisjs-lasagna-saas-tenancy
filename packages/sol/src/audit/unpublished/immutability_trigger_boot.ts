import { readImmutabilityTriggers, type TriggerCatalogReader } from '../immutability_triggers.js'
import type { ImmutabilityTriggerMatrix } from '../immutability_triggers.js'
import { matrixVerdicts, slotAddress } from './immutability_trigger_verdict.js'
import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'

/**
 * WRM-05's boot check: a chain table that admits a mutation refuses the boot, unless the host says it
 * knows.
 *
 * WHY IT READS THE MATRIX AND ISSUES NO QUERY OF ITS OWN. WRM-05's choke admits exactly one module in
 * sol naming `pg_trigger`, and `check-no-trigger-catalog-query-outside-reader.mjs` holds it, so a
 * second projection here would need a second home for the identifier the scan exists to confine. The
 * reader's `found` arm carries the shape for this reason, which is a divergence from the invariant's
 * three-field observation recorded in its own block: one query answers the boot's refusal, the
 * doctor's line and the wave-10 consumer, and the three cannot disagree about what they read.
 *
 * AND THE VERDICT IS THE DOCTOR'S, which is the other half of the same argument.
 * `immutability_trigger_verdict.ts` decides what a slot means and this module decides only what to DO
 * about it, so a host whose boot passed and whose doctor reports a finding is not a state this design
 * can reach.
 *
 * WHAT IT REFUSES ON AND WHAT IT DOES NOT, which is the whole of its posture. `mutable` refuses: no
 * trigger for a mutating command, a disabled one, a replica-only one, a conditional one, or the wrong
 * timing or level. `weak`, which is the `'O'` that `CREATE TRIGGER` gives and therefore the state of
 * every host that took either carried stub, is REPORTED and never refused on, because a refusal there
 * would brick every existing host over something only the table's owner can change; the warning names
 * `sol:audit:harden`. `unknown` is reported too and for the reason WRM-09's sibling read gives in its
 * own body: "I could not ask the catalog" is not one of the states this refuses on, and refusing on it
 * would turn an unreachable database into a refusal that names a trigger, while passing silently would
 * be the R6 fold this document is named after. A relation that does not exist is `unknown`, so a fresh
 * host boots before its own migrations have run, which is the order every host does it in and which
 * `migration_drift_check` owns telling it about.
 */

/** What the boot found, so the caller reports rather than guesses. */
export type TriggerShapeOutcome =
  | { readonly kind: 'refusing' }
  | { readonly kind: 'weak'; readonly notes: readonly string[] }
  | { readonly kind: 'unknown'; readonly notes: readonly string[] }
  | { readonly kind: 'both'; readonly weak: readonly string[]; readonly unknown: readonly string[] }

/**
 * Judge a matrix, as a pure function, so every arm has a witness with no database.
 *
 * IT THROWS RATHER THAN RETURNING THE REFUSAL, which is the shape `refuseChainConstraintShape` has one
 * invariant over, and the reason is the same: the thing a refusal is for is that an operator reads a
 * sentence, and a verdict handed back as a value is one a caller can drop. The acknowledgement is a
 * parameter rather than a `getConfig()` read so a spec can drive both postures.
 */
export function refuseUnhardenedTriggers(
  matrix: ImmutabilityTriggerMatrix,
  schema: string,
  acknowledged: boolean
): TriggerShapeOutcome {
  const mutable: string[] = []
  const weak: string[] = []
  const unknown: string[] = []
  for (const { table, role, verdict } of matrixVerdicts(matrix)) {
    const where = slotAddress(schema, table, role)
    if (verdict.kind === 'mutable') mutable.push(`  - ${where}: ${verdict.why}`)
    else if (verdict.kind === 'weak') weak.push(`${where}: ${verdict.why}`)
    else if (verdict.kind === 'unknown') unknown.push(`${where}: ${verdict.why}`)
  }

  if (mutable.length > 0 && !acknowledged) {
    throw new IsolationConfigException(
      `WRM-05: ${mutable.length} of this host's chain-table trigger slots do NOT refuse the command ` +
        `they exist to refuse, so the rows this package promises are append-only can be rewritten or ` +
        `removed and the only remaining detection is WRM-03's checksum chain.\n` +
        `${mutable.join('\n')}\n` +
        `Run \`node ace sol:audit:harden\` on the provisioning connection, which renders and runs the ` +
        `shape install for every chain table and is idempotent. If this host cannot run it yet, set ` +
        `isolation.acknowledgeUnhardenedAuditTriggers to boot with these slots as they are; the doctor ` +
        `lists them either way.`
    )
  }

  // THE ACKNOWLEDGED MUTABLE SLOTS JOIN THE WEAK ONES RATHER THAN DISAPPEARING, because a flag admits
  // a boot and never makes a state clean: a host that set it still gets the sentences, in the warning
  // instead of in the refusal, which is what `acknowledgeUnadjudicatedEngineVersion` does one
  // invariant over.
  const reported = [...mutable.map((line) => line.replace(/^ {2}- /, '')), ...weak]
  if (reported.length > 0 && unknown.length > 0) {
    return { kind: 'both', weak: reported, unknown }
  }
  if (reported.length > 0) return { kind: 'weak', notes: reported }
  if (unknown.length > 0) return { kind: 'unknown', notes: unknown }
  return { kind: 'refusing' }
}

/** The sentence an operator reads for a slot that refuses an ordinary write and not a replica one. */
export function weakTriggerWarning(notes: readonly string[]): string {
  return (
    `WRM-05: ${notes.length} of this host's chain-table trigger slots refuse an ordinary write and ` +
    `are bypassed by a session whose session_replication_role is 'replica', which is what pg_restore ` +
    `and several migration tools set. That is not a refusal, because it is the state every host that ` +
    `took sol's chain-table migrations is in and only the table's owner can change it. Run ` +
    `\`node ace sol:audit:harden\`. ${notes.join(' ')}`
  )
}

/** The sentence an operator reads when the catalog could not be asked. */
export function unknownTriggerWarning(notes: readonly string[]): string {
  return (
    `WRM-05: sol could not determine the state of ${notes.length} of this host's chain-table trigger ` +
    `slots, so it does not know whether the audit trail is append-only. The boot is NOT refused, ` +
    `because "I could not ask" is none of the states this check refuses on and refusing on it would ` +
    `name a trigger over a database that did not answer. It is also not a pass. ${notes.join(' ')}`
  )
}

/**
 * Read the catalog and refuse the boot when a chain table admits a mutation.
 *
 * The read itself cannot fail into a throw, because {@link readImmutabilityTriggers} fills every slot
 * with `unreadable` rather than rejecting, which is what makes this function's own failure mode one of
 * its declared outcomes instead of an exception a caller has to catch.
 */
export async function checkImmutabilityTriggerShape(
  db: TriggerCatalogReader,
  schema: string,
  acknowledged: boolean
): Promise<TriggerShapeOutcome> {
  return refuseUnhardenedTriggers(await readImmutabilityTriggers(db, schema), schema, acknowledged)
}
