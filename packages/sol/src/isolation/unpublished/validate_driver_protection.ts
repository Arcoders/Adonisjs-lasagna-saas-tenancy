import { ISOLATION_PLANES, type Plane } from '../../types/isolation_kind.js'
import { PLANE_ROW_SCOPE } from '../plane_row_scope.js'
import type { IsolationDriver } from '../driver.js'

/**
 * The runtime half of ISO-05's `protection` member, run at registration.
 *
 * WHY THE COMPILER IS NOT ENOUGH HERE, which is the same answer the isolation contract gave when v2
 * added `tableLocation`. `IsolationDriverRegistry.register` takes a driver a HOST wrote, and a host
 * may write it in plain JavaScript, in which case no part of `DriverProtection` was ever checked. The
 * version comparison in `assertShape` catches a driver that declares an older contract, and it
 * catches an unversioned one, but it says nothing about a driver that declares `contractVersion: 4`
 * and answers for two planes out of three. ISO-05 names this gap and the mechanism for it in one
 * sentence: requiredness on the contract "is also the only half that reaches a driver a host
 * registers at runtime through `IsolationDriverRegistry`, which a `Record` over sol's built-in names
 * structurally cannot; the registry's `assertShape` gains the member as a registration-time shape
 * check, which is discipline rule 4's boot-time half".
 *
 * IT REFUSES RATHER THAN WARNS, and the reason is what the omission costs. A driver whose
 * `protection` is absent or partial makes `deriveProtectedRelations` derive an empty or short set, and
 * every assertion downstream of that derivation is then vacuous: the probe runs over nothing, the
 * boot reports protected, and the relations that needed a policy never entered the subject. That is
 * the shape `19-verification.md` calls a guard that is green for the wrong reason, and it is also
 * exactly what `FINDINGS.md` F66 measured when `assertConnected` was optional. A warning would leave
 * the host booted and unprotected.
 *
 * WHAT IT DOES NOT CHECK is whether the answers are TRUE. A driver can declare `schema` for the
 * tenant plane and route every tenant to one shared connection, and nothing here can tell. What
 * holds that is the per-driver conformance spec, which asserts `tableLocation(tenant).connectionName`
 * equals `connectionName(tenant.id)`, the same way v2's presence check was backstopped. Said plainly
 * because discipline rule 2 asks for it: this check makes a malformed declaration impossible and a
 * dishonest one no harder.
 */
export function assertDriverProtection(driver: IsolationDriver): void {
  const name = driver.name ?? '<unnamed>'
  const protection = (driver as { protection?: unknown }).protection
  if (protection === null || typeof protection !== 'object') {
    throw new Error(
      `IsolationDriverRegistry: driver "${name}" declares no protection record ` +
        `(required by isolation contract v4, ISO-05). Answer for every isolation plane ` +
        `(${ISOLATION_PLANES.join(', ')}) with one of { backstop: 'schema' }, ` +
        `{ backstop: 'database' }, { backstop: 'row-scope' } or ` +
        `{ backstop: 'none', reason }. sol reads this to decide which relations must carry a row ` +
        `policy, so a driver that does not answer derives an empty protected set and every check ` +
        `downstream of it passes over nothing.`
    )
  }

  const entries = protection as Record<string, unknown>
  for (const plane of ISOLATION_PLANES) {
    const entry = entries[plane]
    if (entry === null || typeof entry !== 'object') {
      throw new Error(
        `IsolationDriverRegistry: driver "${name}" does not answer for the "${plane}" plane in its ` +
          `protection record (required by isolation contract v4, ISO-05). A driver that answers for ` +
          `some planes and not others leaves the unanswered ones out of the derived protected set, ` +
          `which reads at boot exactly like a plane with nothing to protect.`
      )
    }
    const backstop = (entry as { backstop?: unknown }).backstop
    if (backstop === 'schema' || backstop === 'database') continue
    if (backstop === 'none') {
      const reason = (entry as { reason?: unknown }).reason
      if (typeof reason !== 'string' || reason.trim().length === 0) {
        throw new Error(
          `IsolationDriverRegistry: driver "${name}" declares the "${plane}" plane as ` +
            `{ backstop: 'none' } with no reason. The other three answers say what the wall IS; ` +
            `'none' is the one that needs a sentence, because 16-health-doctor.md's HLT-04 lists ` +
            `every unprotected plane and reads that reason out to the operator.`
        )
      }
      continue
    }
    if (backstop === 'row-scope') {
      // The runtime half of the type tie. `PlaneProtectionPolicy` refuses this at compile time for a
      // plane whose `PLANE_ROW_SCOPE` entry owns no setting, and a JavaScript driver never met that
      // type, so the pairing is asked again here. A wall whose policy has no setting to read and no
      // setter to run is a wall with nothing behind it.
      if (!PLANE_ROW_SCOPE[plane as Plane].rowScope) {
        throw new Error(
          `IsolationDriverRegistry: driver "${name}" declares { backstop: 'row-scope' } for the ` +
            `"${plane}" plane, and that plane owns no row-scope setting in ISO-09's PLANE_ROW_SCOPE. ` +
            `There would be no setting for its policy to read and no setter to run, so the wall ` +
            `would return zero rows to every query. Declare 'schema', 'database', or 'none' with a ` +
            `reason.`
        )
      }
      continue
    }
    throw new Error(
      `IsolationDriverRegistry: driver "${name}" declares backstop ` +
        `${JSON.stringify(backstop)} for the "${plane}" plane, which is not one of 'schema', ` +
        `'database', 'row-scope' or 'none'. The vocabulary is closed because ISO-06 refuses a ` +
        `row-scope plane on a driver whose engine cannot be questioned, and a fifth word would be a ` +
        `posture no part of sol reads.`
    )
  }
}
