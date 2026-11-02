import { ISOLATION_PLANES, type Plane } from '../../types/isolation_kind.js'
import { PLANE_ROW_SCOPE } from '../plane_row_scope.js'
import { ISOLATION_CONTRACT_VERSION } from '../driver.js'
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

/**
 * The runtime half of ISO-06's `catalog` member, run at registration beside `protection`.
 *
 * WHY HERE AND NOT AT BOOT, which is a strengthening of what ISO-06's fail posture asks for. The
 * invariant says a driver declaring `row-scope` for a plane and `catalog: 'none'` "is refused at
 * boot, naming both halves". Registration happens inside boot, and it is the one choke EVERY driver
 * passes, built-in and host-registered alike, where a boot-time read would only ever see the ACTIVE
 * one. A host that registers a second driver and activates it later would otherwise have had its
 * second driver unchecked.
 *
 * THE PAIR IS UNCONFIGURABLE AND HAS NO ACKNOWLEDGEMENT FLAG, which ISO-06 is explicit about and
 * explicit about why. An earlier version of that block gave this case a paired flag,
 * `acceptNoEngineBackstop`, under `00-foundation.md`'s discipline rule 7. It is deleted, because rule
 * 7 is for a posture a host can actually be in, and no host can be in this one: a driver with no
 * catalog reader declares no row-scope plane, so its derived set is empty by construction and the
 * branch is unreachable outside a fixture that forges the applied-migration ledger. A relaxed posture
 * for a state nothing reaches is a flag whose doctor check reports on nothing. If a future driver
 * genuinely does row filtering without a queryable catalog, the flag arrives with that driver,
 * additively, and with a production path to point at.
 *
 * WHAT IT DOES NOT CHECK, said plainly because discipline rule 2 asks for it: whether the reader
 * WORKS. A driver can declare `{ catalog: 'engine', probe }` whose probe returns an empty array for
 * every relation, and nothing here can tell. What holds that is ISO-06's null mutant, a `schema-pg`
 * fixture whose returned verdict for a relation with its policy in place is asserted present rather
 * than merely not-failing, because a probe that answers not-found for everything fails the green case
 * instead of passing as a boot failure that looks like the red one.
 */
export function assertDriverCatalog(driver: IsolationDriver): void {
  const name = driver.name ?? '<unnamed>'
  const catalog = (driver as { catalog?: unknown }).catalog
  if (catalog === null || typeof catalog !== 'object') {
    throw new Error(
      `IsolationDriverRegistry: driver "${name}" declares no catalog answer ` +
        `(required by isolation contract v${ISOLATION_CONTRACT_VERSION}, ISO-06). Answer either ` +
        `{ catalog: 'engine', probe } with a reader of the engine's catalog, or ` +
        `{ catalog: 'none', reason } saying why there is none. sol reads this to decide whether the ` +
        `row-policy probe can run at all, and a driver that does not answer would have the probe ` +
        `skipped by a condition nobody wrote down, which is the defect ISO-06 replaces.`
    )
  }
  const kind = (catalog as { catalog?: unknown }).catalog
  if (kind === 'engine') {
    if (typeof (catalog as { probe?: unknown }).probe !== 'function') {
      throw new Error(
        `IsolationDriverRegistry: driver "${name}" declares { catalog: 'engine' } with no probe ` +
          `function. An engine that can be questioned needs the reader that questions it; sol ` +
          `publishes \`probeRlsCatalog\` from /isolation for exactly this, so a driver has no reason ` +
          `to write a second one.`
      )
    }
  } else if (kind === 'none') {
    const reason = (catalog as { reason?: unknown }).reason
    if (typeof reason !== 'string' || reason.trim().length === 0) {
      throw new Error(
        `IsolationDriverRegistry: driver "${name}" declares { catalog: 'none' } with no reason. ` +
          `'engine' says what the reader IS; 'none' is the answer that needs a sentence, for the ` +
          `same reason ISO-05 requires one on a plane whose backstop is 'none'.`
      )
    }
  } else {
    throw new Error(
      `IsolationDriverRegistry: driver "${name}" declares catalog ${JSON.stringify(kind)}, which is ` +
        `neither 'engine' nor 'none'. The vocabulary is closed because sol branches on it at boot, ` +
        `and a third word would be a posture no part of sol reads.`
    )
  }

  // THE PAIR, and it is the half neither member can state alone.
  if (kind === 'none') {
    const protection = (driver as { protection?: Record<string, { backstop?: unknown }> })
      .protection
    const walled = ISOLATION_PLANES.filter((plane) => protection?.[plane]?.backstop === 'row-scope')
    if (walled.length > 0) {
      throw new Error(
        `IsolationDriverRegistry: driver "${name}" declares { backstop: 'row-scope' } for the ` +
          `${walled.map((p) => `"${p}"`).join(', ')} plane(s) and { catalog: 'none', reason: ` +
          `${JSON.stringify((catalog as { reason?: unknown }).reason)} }. A plane walled by a row ` +
          `predicate whose engine cannot be questioned is the state this cluster exists to make ` +
          `impossible: sol would have no way to find out whether the policy is there, so the wall ` +
          `reads identically whether it was installed or not. There is no acknowledgement flag for ` +
          `this and ISO-06 says why: no host can be in it, because a driver with no catalog reader ` +
          `declares no row-scope plane. Either give the driver a reader or declare the plane's ` +
          `backstop honestly.`
      )
    }
  }
}
