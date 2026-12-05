import { getConfig } from '../config.js'
import type {
  AnyAcknowledgementFlag,
  AcknowledgementFlag,
  IsolationAcknowledgementFlag,
} from '../types/config.js'

/**
 * HLT-04's acknowledgement lines: every flag the host has SET, named rather than assumed.
 *
 * ## WHAT THIS IS FOR
 *
 * `00-foundation.md`'s discipline rule 7 lets a host acknowledge a posture sol would otherwise
 * refuse to boot in. Each flag is a deliberate waiver of a guarantee, and the audit of 2026-09-14
 * asked for the doctor to list them, for a reason the flags themselves cannot carry: a waiver set
 * once during an incident outlives the incident, and nothing on a running host says it is still
 * set. An operator who inherits a deployment has no other way to learn which walls are down.
 *
 * ## WHY THE KEY SET IS DERIVED AND NOT LISTED
 *
 * Because the list went stale while the flags grew, which is measurable rather than hypothetical.
 * `AcknowledgementFlag` reads `keyof MultitenancyConfig`, so it has never covered the three flags
 * that live in the `isolation` block, and `types/isolation_config.ts` says so about itself: that
 * `acknowledgeUnhardenedAuditTriggers` "is therefore NOT a member of `AcknowledgementFlag`, which
 * reads top-level keys", that two siblings are in the same position, and that the cost "is worth
 * stating: the refusal names this key as a string, so nothing ties the name to the field the way
 * `keyof` ties the four top-level ones". Three of the seven waivers a host can set were outside the
 * one type that holds a flag name against the configuration, because
 * `11-config-boot.md` adjudicated their PLACEMENT against a field budget. A budget that decides
 * where a flag lives should not also decide whether it is checkable, which is the 2026-09-17
 * extension's own argument.
 *
 * So {@link ACKNOWLEDGEMENT_LINE} is total over `AnyAcknowledgementFlag`, the union of both
 * derivations: a flag added to EITHER interface and not to this table does not compile.
 *
 * ## AND A FLAG SET FOR A POSTURE THE HOST IS NOT IN IS REPORTED, NOT DROPPED
 *
 * HLT-04 is explicit about it: "a flag set for a posture the host is not in, such as the backstop
 * flag on a host whose migration is applied, is reported as set and inert rather than dropped,
 * because a flag nobody needs is a line an operator should see". Dropping it is the fold this
 * design is built against, since "this waiver is not doing anything" and "this waiver is not set"
 * are different facts, and only the second one means the guarantee is intact. Whether a flag is
 * inert is NOT decided here: that answer belongs to the subsystem that refuses, and a reader of
 * this module would be guessing.
 */

/** What an operator is told for each flag, and what it costs them. */
export interface AcknowledgementLine {
  /** The flag's key, as the host writes it in config. */
  readonly flag: AnyAcknowledgementFlag
  /** `root` for a top-level key, `isolation` for one in that block. Where the host sets it. */
  readonly level: 'root' | 'isolation'
  /** The guarantee this waiver gives up, in one sentence an operator can act on. */
  readonly waives: string
}

/** The flags declared at the top level of the config, derived so the table stays keyed on them. */
const ROOT_LEVEL: Record<AcknowledgementFlag, true> = {
  acknowledgeNoMembershipGate: true,
  acknowledgeNoBackofficeBackstop: true,
  acknowledgeServingRoleOwnsAuditChain: true,
  acknowledgeUnscopedAuditAppends: true,
}

/** The flags declared in the `isolation` block, which `AcknowledgementFlag` cannot reach. */
const ISOLATION_LEVEL: Record<IsolationAcknowledgementFlag, true> = {
  acknowledgeUnadjudicatedEngineVersion: true,
  acknowledgeUnkeyedTenantReferences: true,
  acknowledgeUnhardenedAuditTriggers: true,
}

/**
 * What each acknowledgement flag waives, total over both levels.
 *
 * HLT-04's Guard field. A flag added to `MultitenancyConfig` or to its `isolation` block is a
 * compile error here until somebody writes what it gives up, which is the sentence an operator
 * reads. The alternative, measured above, is a hand-written list that three flags were already
 * outside of.
 */
export const ACKNOWLEDGEMENT_LINE: Record<AnyAcknowledgementFlag, string> = {
  acknowledgeNoMembershipGate:
    'requests are not checked for tenant membership, so any authenticated principal reaches any tenant this host can resolve',
  acknowledgeNoBackofficeBackstop:
    'the backoffice plane runs without its row-security backstop, so a query that carries no tenant claim is not refused by the engine',
  acknowledgeServingRoleOwnsAuditChain:
    'the role the application serves with owns the audit chain, so request-path code can disable the immutability triggers and rewrite history',
  acknowledgeUnscopedAuditAppends:
    'audit appends are accepted without a tenant scope, so a chain row cannot be attributed to the tenant it describes',
  acknowledgeUnadjudicatedEngineVersion:
    'the PostgreSQL major in use has no adjudicated capability baseline, so three of the six isolation axes were not compared and their result is unknown rather than clean',
  acknowledgeUnkeyedTenantReferences:
    'shared-plane foreign keys are not required to carry the tenant column, so a reference can pin or destroy a row across the tenant boundary',
  acknowledgeUnhardenedAuditTriggers:
    'the audit chain is booted with its immutability triggers in whatever shape they were published in, which may not include ENABLE ALWAYS, so a replica session can rewrite a chained row',
}

/**
 * Every acknowledgement flag the host has set, at either level, with what it waives.
 *
 * Reads the resolved config, so it reports what the process is actually running under rather than
 * what a file says. The two levels are walked separately and each is INDEXED with its own key
 * type, which is what keeps this function free of casts: a single loop over the table's keys would
 * have to widen the config to an index signature to read either level, and that widening is
 * exactly the step that would stop the compiler noticing a flag whose field moved.
 *
 * The order is root flags then isolation flags, in table order within each, which is stable across
 * runs: an operator diffing two doctor reports should see a line appear or disappear, not move.
 */
export function acknowledgementLines(): AcknowledgementLine[] {
  const config = getConfig()
  const lines: AcknowledgementLine[] = []
  // `=== true` and not a truthiness test, because an absent flag and a flag set to `false` are the
  // same posture and neither is a waiver, while a flag set to a non-boolean is a configuration
  // mistake this report must not launder into a waiver it then explains away.
  for (const flag of Object.keys(ROOT_LEVEL) as AcknowledgementFlag[]) {
    if (config[flag] === true) {
      lines.push({ flag, level: 'root', waives: ACKNOWLEDGEMENT_LINE[flag] })
    }
  }
  for (const flag of Object.keys(ISOLATION_LEVEL) as IsolationAcknowledgementFlag[]) {
    if (config.isolation?.[flag] === true) {
      lines.push({ flag, level: 'isolation', waives: ACKNOWLEDGEMENT_LINE[flag] })
    }
  }
  return lines
}
