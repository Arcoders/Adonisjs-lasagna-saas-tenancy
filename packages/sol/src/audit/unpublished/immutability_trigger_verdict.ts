import {
  IMMUTABILITY_TRIGGER_ROLES,
  REQUIRED_TRIGGER_LEVEL,
  type ImmutabilityTriggerMatrix,
  type ImmutabilityTriggerRole,
  type TriggerEnablement,
  type TriggerObservation,
} from '../immutability_triggers.js'
import { IMMUTABLE_TABLES, type ImmutableTable } from '../immutable_tables.js'
import { assertNever } from '../../sdk/assert_never.js'

/**
 * What WRM-05's observations MEAN, as one judgement with two consumers.
 *
 * WHY IT IS ONE MODULE AND NOT A FUNCTION IN EACH CONSUMER. The boot's shape refusal and the doctor's
 * line both have to say whether a slot refuses a mutation, and if each decided for itself the two
 * could disagree about `'R'` or about a `WHEN` clause, which would be worse than either answer: an
 * operator whose boot passed and whose doctor reports a finding, or the reverse, has no way to tell
 * which control is wrong. The verdict is shared and the POSTURE is not: the boot refuses on `mutable`
 * and tolerates `weak`, the doctor reports both, and each of those is written where its consumer
 * decides it.
 *
 * THE READER DELIBERATELY PUBLISHES NO VERDICT, which is WRM-05's altitude argument, so this module
 * is where sol's own answer lives. It is `unpublished/` because the compliance satellite writes its
 * OWN in wave 10 and inherits the decisions rather than the code: that is the whole point of
 * publishing closed arrays instead of a status, and a satellite importing this would be sol deciding
 * for it.
 */

/** What one slot means. Four members, because the three failures are three different repairs. */
export type SlotVerdict =
  | { readonly kind: 'refusing' }
  | { readonly kind: 'weak'; readonly why: string }
  | { readonly kind: 'mutable'; readonly why: string }
  | { readonly kind: 'unknown'; readonly why: string }

/**
 * Say what one observation means for one command, which is the sentence WRM-05 refuses to write.
 *
 * IT TAKES THE ROLE BECAUSE THE LEVEL IS PER COMMAND. `REQUIRED_TRIGGER_LEVEL` is an engine fact
 * rather than a preference: `BEFORE TRUNCATE ... FOR EACH ROW` is refused with `0A000` (**observed**,
 * `_evidence/wave8-2026-12-01/RESULT-w4.txt` W4-05), so the uniform `FOR EACH ROW` WRM-05's text asks
 * for is not a state any host can be in. Comparing against the `Record` is what makes a fourth
 * command impossible to add without an answer here.
 */
export function triggerSlotVerdict(
  role: ImmutabilityTriggerRole,
  observation: TriggerObservation
): SlotVerdict {
  switch (observation.kind) {
    case 'no-such-relation':
      return {
        kind: 'unknown',
        why:
          `the relation does not exist on this host, so there is no chain to protect and nothing ` +
          `to read. Run sol's migrations.`,
      }
    case 'no-such-trigger':
      return {
        kind: 'mutable',
        why:
          `the relation exists and NOTHING in the database refuses this command on it. Run ` +
          `\`node ace sol:audit:harden\`.`,
      }
    case 'unreadable':
      return { kind: 'unknown', why: observation.why }
    case 'found': {
      if (observation.timing !== 'before') {
        return {
          kind: 'mutable',
          why:
            `the trigger fires ${observation.timing} the statement rather than BEFORE it, so the ` +
            `row is already written by the time it is consulted.`,
        }
      }
      if (observation.level !== REQUIRED_TRIGGER_LEVEL[role]) {
        return {
          kind: 'mutable',
          why:
            `the trigger is declared FOR EACH ${observation.level.toUpperCase()} where this command ` +
            `needs FOR EACH ${REQUIRED_TRIGGER_LEVEL[role].toUpperCase()}, so it is not consulted ` +
            `for every row it is supposed to refuse.`,
        }
      }
      if (observation.conditional) {
        return {
          kind: 'mutable',
          why:
            `the trigger carries a WHEN clause, so whether it refuses anything depends on a ` +
            `condition sol cannot read. A trigger recreated WHEN (false) is present, enabled always ` +
            `and inert, and every other column about it reads clean.`,
        }
      }
      return enablementVerdict(observation.enablement)
    }
    default:
      return assertNever(observation, 'immutability trigger observation')
  }
}

/**
 * Section 8's decision 6 and its three siblings, closed over the published array.
 *
 * `'O'` IS WEAK AND NOT MUTABLE, AND THAT DISTINCTION IS WHY THERE ARE FOUR MEMBERS RATHER THAN
 * THREE. It is what `CREATE TRIGGER` gives, so it is the state of every host that took either carried
 * stub, and it DOES refuse an ordinary write: what it does not do is fire in a session whose
 * `session_replication_role` is `replica`, which is what a restore sets and which needs a superuser
 * session to reach (**observed**, W4-07, W4-08, W4-21). Folding it into `mutable` would make the boot
 * refuse every existing host over a state only the table's owner can leave, which is the mistake the
 * hardening pass of 2026-09-17 made four times before its closing round found it; folding it into
 * `refusing` would make `sol:audit:harden` an artefact nothing asks for.
 */
function enablementVerdict(enablement: TriggerEnablement): SlotVerdict {
  switch (enablement) {
    case 'A':
      return { kind: 'refusing' }
    case 'O':
      return {
        kind: 'weak',
        why:
          `the trigger is enabled for origin sessions only, which is what CREATE TRIGGER gives. It ` +
          `refuses an ordinary write and does NOT fire in a session whose session_replication_role ` +
          `is 'replica', which is what pg_restore and several migration tools set. Run ` +
          `\`node ace sol:audit:harden\` to move it to ENABLE ALWAYS.`,
      }
    case 'R':
      return {
        kind: 'mutable',
        why:
          `the trigger is enabled for REPLICA sessions only, so on a primary it does not fire at ` +
          `all while still being present and still not being disabled. That is section 8's decision ` +
          `6 of 13-audit-worm.md: 'R' is not satisfied.`,
      }
    case 'D':
      return { kind: 'mutable', why: `the trigger is DISABLED.` }
    default:
      return assertNever(enablement, 'trigger enablement')
  }
}

/** One slot's address, so a refusal and a report name the same thing in the same words. */
export function slotAddress(
  schema: string,
  table: ImmutableTable,
  role: ImmutabilityTriggerRole
): string {
  return `${schema}.${table} on ${role.toUpperCase()}`
}

/** Every slot of the matrix with its verdict, in array order, so no consumer writes the loop twice. */
export function matrixVerdicts(matrix: ImmutabilityTriggerMatrix): ReadonlyArray<{
  readonly table: ImmutableTable
  readonly role: ImmutabilityTriggerRole
  readonly observation: TriggerObservation
  readonly verdict: SlotVerdict
}> {
  const out: Array<{
    table: ImmutableTable
    role: ImmutabilityTriggerRole
    observation: TriggerObservation
    verdict: SlotVerdict
  }> = []
  for (const table of IMMUTABLE_TABLES) {
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      const observation = matrix[table][role]
      out.push({ table, role, observation, verdict: triggerSlotVerdict(role, observation) })
    }
  }
  return out
}

/**
 * The tables whose `found` slots disagree about their function's body digest.
 *
 * THIS IS THE DIGEST LINE WRM-05 ASKS FOR, IN THE ONE FORM THAT NEEDS NO STORED BASELINE. The
 * invariant wants the trigger function's definition reported when it "differs from the one sol
 * rendered, or from what the same host read at its last boot", and neither of those is available: the
 * chain-table stubs were published into a host's own migrations directory and sol never republishes
 * one, which WRM-05's own verdict field says, so a digest sol rendered can never match a function
 * whose text is the host's; and sol stores nothing between boots. What IS available is the
 * relationship the stubs themselves create: a table's three triggers all point at that table's single
 * `_no_mutate` function, so three `found` slots on one table must report one digest. Two digests on
 * one table is somebody having repointed a trigger at a different function, which is the route whose
 * other half, replacing the body in place, leaves every column reading clean (**observed**, W4-19 and
 * W4-20).
 *
 * IT IS A REPORT AND NEVER A REFUSAL, for the reason the invariant gives in those words: a boot
 * refusal on a state no artefact sol publishes can reach is not a control, it is an outage.
 */
export function digestDisagreements(
  matrix: ImmutabilityTriggerMatrix
): ReadonlyArray<{ readonly table: ImmutableTable; readonly digests: readonly string[] }> {
  const out: Array<{ table: ImmutableTable; digests: readonly string[] }> = []
  for (const table of IMMUTABLE_TABLES) {
    const digests = new Set<string>()
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      const observation = matrix[table][role]
      if (observation.kind === 'found') digests.add(observation.bodyDigest)
    }
    if (digests.size > 1) out.push({ table, digests: [...digests] })
  }
  return out
}
