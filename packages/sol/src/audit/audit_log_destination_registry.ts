import ExtensionRegistry from '../sdk/extension_registry.js'
import type { AuditActorType } from './tenant_audit_log.js'
import type { AuditSinkReceipt } from './audit_sink_receipt.js'

/**
 * The audit destination contract version: the shape of {@link AuditLogDestination}.
 * Bump as a MAJOR for a backward-incompatible change. INDEPENDENT of
 * `satelliteApi` and the published version.
 *
 * `2` SINCE 2026-12-02, WHICH IS WRM-06, and the number is an authored decision rather than a derived
 * one. `03-abi.md`'s ABI-07 derives that this surface must CARRY a version and fails when it has
 * none; it does not derive which. What the bump pays for is one break and not the second of two: the
 * fix order's original reason was that publishing the sink with the `void` signature and changing it
 * later is two breaks, and the carry published it at `1`, so this is that one break arriving.
 * `register` refuses a destination declaring `1` at runtime, which is the control for a host that is
 * not type-checked, and the compiler refuses a `Promise<void>` for one that is. The invariant
 * credits `assertRegistrable` with that refusal and it does NOT have it: the shared rule warns on an
 * older declared version, which the mutant found by going green, so the refusal is an override on
 * this surface with its argument written where `register` is declared.
 */
export const AUDIT_CONTRACT_VERSION = 2

/**
 * Shape of a single persisted audit row that is handed to every registered audit
 * destination after it has been written to the canonical `tenant_audit_log` table.
 * It carries the row id, the owning tenant id, the actor type and id, the action
 * string, optional structured metadata, the originating IP address, and an ISO 8601
 * creation timestamp describing the database row.
 */
export interface AuditLogEntry {
  id: string
  tenantId: string | null
  actorType: AuditActorType
  actorId: string | null
  action: string
  metadata: Record<string, unknown> | null
  ipAddress: string | null
  /** ISO 8601 creation timestamp of the canonical DB row. */
  createdAt: string
}

/**
 * A host-registered sink that receives every audit entry AFTER it is written to
 * the canonical `tenant_audit_log` table (Datadog, Splunk, an S3 archive, …).
 * Destinations are best-effort: a slow or throwing destination never affects the
 * DB write or the audited operation (see `AuditLogService.log`).
 *
 * WRM-06: `write` RETURNS A RECEIPT, and the change is the one member the carried signature was
 * missing. `Promise<void> | void` meant a sink that wrote nothing, a sink its remote refused and a
 * sink that succeeded were the same value, and the only thing the fan-out could read was whether the
 * promise rejected. `Promise<void>` is not assignable to `Promise<AuditSinkReceipt>`, so a
 * write-only destination now fails to register at COMPILE time on any host that type-checks, and
 * `assertRegistrable`'s version check refuses one declaring contract `1` on a host that does not.
 */
export interface AuditLogDestination {
  readonly name: string
  /** Contract version this destination was built against (see {@link AUDIT_CONTRACT_VERSION}). */
  readonly contractVersion?: number
  write(entry: AuditLogEntry): Promise<AuditSinkReceipt>
}

/**
 * Registry of host audit destinations. Bound as a container singleton by
 * `MultitenancyProvider`; the host registers destinations in its provider
 * `boot()`. Map-backed (stateful): resolve via `container.make`, never `new`.
 *
 * Empty by default. The DB table writer is the only destination and behavior is
 * unchanged.
 */
export default class AuditLogDestinationRegistry extends ExtensionRegistry<
  string,
  AuditLogDestination
> {
  protected readonly surfaceLabel = 'audit destination'

  protected override get surfaceContractVersion(): number {
    return AUDIT_CONTRACT_VERSION
  }

  /**
   * WRM-06's runtime half, for a host that is not type-checked.
   *
   * IT REFUSES AN OLDER DECLARED CONTRACT AND THE SHARED RULE ONLY WARNS, which is a deliberate
   * divergence on this one surface and was found by the invariant's own mutant going green.
   * `assertContractCompat` fails a declared version NEWER than the surface and WARNS on an older
   * one, with the reason in its docblock: "the surface may have changed under it; it still runs,
   * degraded". That is right for additive drift and wrong for this change, because a MAJOR bump is
   * the statement that the signature is incompatible: a destination built against contract `1`
   * returns `void`, so it cannot satisfy `Promise<AuditSinkReceipt>` on any host, and admitting it
   * with a warning means every row it is handed is reported as `malformed-receipt` for the life of
   * the process. Refusing at registration says the same thing once, at the point where a host can
   * fix it.
   *
   * THE SHARED RULE IS NOT CHANGED, and that is the other half of the decision. `compareContractVersion`
   * is published and every other surface learns the one rule `contract_version.ts` documents; a
   * global change would reach the isolation registry and the plugin API for a reason that is this
   * surface's alone. So the refusal lives here, where the MAJOR bump happened.
   *
   * AN UNDECLARED VERSION IS STILL A WARNING, deliberately. `undefined` means a sink that never said,
   * which is a plain-JavaScript host's ordinary state, and refusing it would refuse a sink that
   * returns a perfectly good receipt. What catches that sink if it does NOT is the receipt parser in
   * `audit_sink_receipt.ts`, which is the control the invariant's third mutant is about and the one
   * that holds whatever a sink declares: a destination claiming `2` and returning `undefined`
   * registers here and is reported as `malformed-receipt` on its first write.
   */
  register(destination: AuditLogDestination): this {
    const declared = destination.contractVersion
    if (declared !== undefined && declared < AUDIT_CONTRACT_VERSION) {
      throw new Error(
        `audit destination "${destination.name}" was built against audit contract v${declared} and ` +
          `this surface is v${AUDIT_CONTRACT_VERSION}. That bump is MAJOR: \`write\` returns an ` +
          `AuditSinkReceipt where v1 returned void, so a v${declared} destination cannot answer and ` +
          `every row handed to it would be recorded as a malformed receipt. Return a receipt and ` +
          `declare \`contractVersion: ${AUDIT_CONTRACT_VERSION}\`.`
      )
    }
    const name = this.assertRegistrable(destination)
    this.entries.set(name, destination)
    return this
  }

  /** Registered destinations, in registration order. */
  list(): readonly AuditLogDestination[] {
    return [...this.entries.values()]
  }
}

export { AuditLogDestinationRegistry }
