import AuditLogService from '../audit_log_service.js'
import type { PlatformAuditOutcome, PlatformAuditPayloads } from '../platform_audit.js'

/**
 * The event name an outcome is written under: `isthmus:audit:platform:<outcome>`.
 *
 * A function rather than a map, because the shape is a template over a closed array and a map would
 * be five strings that could disagree with it. The prefix is `09-isthmus.md`'s and the
 * `audit.platform_session` row it belongs to lands in wave 10, which `platform_audit.ts` explains.
 *
 * IT LIVES HERE AND NOT BESIDE THE VOCABULARY IT READS, because `src/audit/` is published by
 * `/audit` and this function has no reader outside sol. The decision of 2026-09-22 is the rule:
 * published surface with no measured demand is withdrawn, and the old core's own measurement is why
 * it is a rule at all, 460 of its 634 exported symbols imported by nobody. A satellite that one day
 * needs to query platform rows by action has a reason to ask for this, and then it moves one
 * directory up with that reason attached.
 */
export function platformAuditAction(outcome: PlatformAuditOutcome): string {
  return `isthmus:audit:platform:${outcome}`
}

/**
 * How a platform session's rows reach the audit log, and the one place the distinction between an
 * audit row and a ledger row is enforced.
 *
 * THESE WRITES ARE BEST-EFFORT AND THE LEDGER'S ARE NOT. `08-scope.md`'s SCP-05 states a fail posture
 * that reads as a contradiction until the two kinds of row are separated: "a failure to write the
 * session row refuses the session, the opposite of `13-audit-worm.md`'s WRM-03 posture for audit rows
 * and so on purpose". The row that refuses is the LEDGER row in `sol_platform_sessions`, because that
 * is the precondition `06-isolation.md`'s ISO-13 policy reads, and a session that could exist
 * unwritten is one the engine would refuse mid-flight. The rows written HERE are the audit trail, and
 * they keep WRM-03's posture: a failing audit sink must not turn a legitimate operator action into an
 * outage. So this module never throws out of {@link recordPlatformAudit}, and the ledger half, in
 * `scope/platform_session.ts`, throws on every failure.
 *
 * IT LIVES IN `unpublished/` FOR AN ABI REASON AND NOT A STYLISTIC ONE. `03-abi.md` says `/audit`
 * gains `WormChainKey` and `PLATFORM_AUDIT_OUTCOMES`, and that is the whole of what this invariant
 * adds to that entry. A writer and its test seam sitting directly in `src/audit/` would be published
 * by the barrel MFT-07 requires there, so the golden would carry two symbols the design did not name
 * and `check-api-report.mjs` would be right to say so.
 */

/**
 * The audit service, replaceable so the unit tier needs no database.
 *
 * The same arrangement, and the same reasoning, as `scope/scoped_transaction.ts`'s opener seam: a
 * module-level function in a directory no entry publishes is reachable from a spec and from nothing
 * else. An option on the writer would be worse than useless here, since a caller who can supply the
 * sink can supply one that discards, and the whole point of these rows is that they are written when
 * somebody would rather they were not.
 */
export const platformAuditSeam: {
  write:
    | ((row: {
        action: string
        actorType: 'admin' | 'system'
        actorId: string | null
        tenantId: string | null
        metadata: Record<string, unknown>
      }) => Promise<void>)
    | undefined
} = { write: undefined }

/** Test-only: collect rows instead of writing them. */
export function __setPlatformAuditWriterForTests(
  write: NonNullable<typeof platformAuditSeam.write>
): void {
  platformAuditSeam.write = write
}

/** Test-only: forget an injected writer, so the next row reaches the real audit service. */
export function __resetPlatformAuditWriter(): void {
  platformAuditSeam.write = undefined
}

/**
 * Record one outcome of a platform session. Never throws.
 *
 * THE ACTOR COLUMNS ARE DERIVED AND NOT PASSED, which is what stops this trail from carrying an actor
 * the caller chose. `admin` for an operator principal and `system` for a system one, over the
 * `AuditActorType` the audit table already has, with the principal's own identifier in `actorId`. The
 * old tree wrote `actorId: null` for a mutation when no resolver was wired, which is
 * `01-diagnosis.md`'s condition two on the most privileged rows the platform writes (**Observed**,
 * `_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1 and 2); here there is no path that
 * reaches a row with no principal, because the mint refuses before it writes one.
 *
 * `tenantId` IS NULL FOR EVERY OUTCOME BUT ONE. A platform session belongs to no tenant, so its rows
 * belong to no tenant's chain; `tenant-entered` is the exception and names the tenant it entered,
 * which is what puts the entry in that tenant's own trail from wave 8.
 */
export async function recordPlatformAudit<O extends PlatformAuditOutcome>(
  outcome: O,
  payload: PlatformAuditPayloads[O]
): Promise<void> {
  try {
    const row = {
      action: platformAuditAction(outcome),
      ...actorOf(payload),
      tenantId: 'tenantId' in payload ? (payload.tenantId as string) : null,
      metadata: payload as unknown as Record<string, unknown>,
    }

    if (platformAuditSeam.write) {
      await platformAuditSeam.write(row)
      return
    }

    await new AuditLogService().log(row)
  } catch {
    // WRM-03's posture, stated in this module's docblock: the ledger row is what the engine reads and
    // what refuses, and this one is the trail. Swallowing here is what keeps a broken audit sink from
    // turning an authorized cross-tenant read into an incident. The ledger's own failures are loud.
  }
}

/**
 * The two actor columns for a payload, over the one axis every outcome shares.
 *
 * A `swept` row carries no principal of its own, only the session that did the sweeping, so it reads
 * as `system` with the session id: the principal is one join away through the `opened` row, and
 * duplicating it would be a second copy of a fact that can drift.
 */
function actorOf(payload: object): {
  actorType: 'admin' | 'system'
  actorId: string | null
} {
  const principal = (payload as { principal?: { kind: string; id?: string; name?: string } })
    .principal

  if (principal?.kind === 'operator') return { actorType: 'admin', actorId: principal.id ?? null }
  if (principal?.kind === 'system') return { actorType: 'system', actorId: principal.name ?? null }

  const sessionId = (payload as { sessionId?: string }).sessionId
  return { actorType: 'system', actorId: sessionId ?? null }
}
