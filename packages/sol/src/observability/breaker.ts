import { createBreaker } from '../adapters/breaker_opossum.js'
import type { TenantBreaker } from '../contracts/breaker.js'

/**
 * The breaker a host imports, and the only published binding of CTR-02's breaker contract.
 *
 * WHY IT IS A LINE IN THIS DIRECTORY AND NOT THE ADAPTER'S OWN EXPORT. `24-layout.md` section 3
 * gives `src/adapters/` no owning entry, and ABI-08 judges, package-wide from api-extractor's doc
 * model, that every declaration reachable from a published signature is exported by an entry owning
 * its directory. `/observability` owns `src/observability/` and `src/contracts/` and not
 * `src/adapters/`, so this const is the declaration a host reaches and the adapter's factory is not
 * nameable from outside the package. The annotation is what makes that true rather than hopeful: it
 * is `TenantBreaker` and not `ReturnType<typeof createBreaker>`, so the published type is the
 * contract's interface and no opossum type travels with it. `tracer` and `PlatformSession` have the
 * same arrangement and carry the same argument.
 *
 * IT IS ALSO THE RENAME `04-crosswalk.md` RECORDED. The old core published nothing here at all: the
 * breaker was `CircuitBreakerService`, a class resolved from the container by six call sites inside
 * sol, and the crosswalk marks it as one of the three symbols that move AND rename, so a consumer
 * changes the import path, the symbol and the call shape in one edit. The call shape is
 * `breaker.run(tenantId)` on a value, in place of
 * `(await app.container.make(CircuitBreakerService)).run(tenantId)`.
 *
 * WHY A MODULE CONST AND NOT A CONTAINER SINGLETON, which is the one thing this file decides that the
 * design documents left open. The carried service was registered with
 * `container.singleton(CircuitBreakerService, ...)` and resolved with `container.make` at six sites.
 * A published `const` plus that registration would be two routes to two DIFFERENT objects, and since
 * the breaker's whole state is a pair of in-memory maps, two objects means two marker maps and a
 * tenant that fails fast on one path and not on the other. So the registration goes and this is the
 * one instance. What it costs is the container's swap seam, which nothing used: no spec in this
 * repository resolved that class, measured before the change. What replaces it for a case is
 * `createBreaker(seams)`, which injects the clock, Redis, the probe and the library loader, and
 * reaches the degraded mode that a container swap never could. Sol already assumes one app per
 * process everywhere it matters, because `getConfig()` is module state that this very breaker reads
 * on each transition.
 */
export const breaker: TenantBreaker = createBreaker()
