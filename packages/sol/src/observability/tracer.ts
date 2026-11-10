import { diagnosticsChannelTracer } from '../adapters/tracer_diagnostics_channel.js'
import type { TenantTracer } from '../contracts/tracer.js'

/**
 * The tracer a host imports, and the only published binding of CTR-02's contract.
 *
 * WHY IT IS A LINE IN THIS DIRECTORY AND NOT THE ADAPTER'S OWN EXPORT. `24-layout.md` section 3
 * gives `src/adapters/` no owning entry, and ABI-08 judges, package-wide from api-extractor's doc
 * model, that every declaration reachable from a published signature is exported by an entry owning
 * its directory. `/observability` owns `src/observability/` and `src/contracts/` and not
 * `src/adapters/`, so this const is the declaration a host reaches and the adapter's is not
 * nameable from outside the package. The annotation is what makes that true rather than hopeful: it
 * is `TenantTracer` and not `typeof diagnosticsChannelTracer`, so the published type is the
 * contract's interface and the implementation does not travel with it. `PlatformSession` has the
 * same arrangement and `scope/platform_session.ts` carries the same argument.
 *
 * IT IS ALSO THE RENAME `04-crosswalk.md` RECORDED. The old core published `TelemetryService` from
 * `/services`, a class of statics, and the crosswalk marks it as one of the three symbols that move
 * AND rename: a consumer changes the path, the name and the call shape in one edit. The call shape
 * is `tracer.withSpan(channel, attributes, fn)` where `fn` receives an annotation handle carrying
 * one method, in place of an OpenTelemetry `Span` carrying that library's whole API.
 */
export const tracer: TenantTracer = diagnosticsChannelTracer
