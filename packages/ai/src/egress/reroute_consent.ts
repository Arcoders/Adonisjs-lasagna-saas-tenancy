/**
 * Whether this tenant agreed to be moved to a different provider when the one this
 * deployment prefers is unhealthy.
 *
 * The distinction this module exists to serve is the one C.4 turns on. Falling to
 * another model of the SAME provider because the preferred one is unhealthy is
 * routing: same vendor, same jurisdiction, same price sheet, same contract, and
 * nobody has to be asked. Crossing to a DIFFERENT provider is re-routing, and it can
 * mean the tenant's prompt leaves the country it was promised to stay in and gets
 * billed against a price sheet nobody quoted. That is a compliance event wearing a
 * resilience costume, and it happens only where somebody said yes.
 *
 * ## Two switches, and only one of them can say yes
 *
 * `config.ai.providerCircuit.reroute` is the DEPLOYMENT switch and stays exactly
 * what it was: off by default, and the only thing that can turn re-routing on at
 * all. `config.ai.providerCircuit.rerouteResolver` is the per-tenant one, and it can
 * only NARROW: it is asked whether THIS tenant may be re-routed, and an absent
 * resolver answers yes. Both reach this module through
 * {@link ProviderCircuitSettings}, which is where that config block lands once it has
 * been validated and defaulted, so a caller cannot hold one and look up the other.
 *
 * So a deployment that has the flag on today keeps behaving
 * exactly as it does now, and one that wants the compliance answer per tenant writes
 * the resolver. A resolver can never widen a deployment that never opted in, which
 * is why the flag is read first and the resolver is not even called when it is off.
 *
 * ## Fail-closed means "do not re-route"
 *
 * A resolver that throws, times out, or answers with something that is not a boolean
 * resolves to NO. That is the safe direction here, and it is worth being precise
 * about why, because "fail-closed" usually means refusing a request. It does not
 * mean that here: declining to re-route is not declining to serve. The request goes
 * on to the provider it was always going to use, and if that provider really is down
 * the breaker refuses it with a 503 and a `Retry-After`, which is an honest answer to
 * an outage. The alternative reading of a broken consent check, "assume yes and
 * move their data", is the one thing this module is here to prevent.
 *
 * It is raced rather than merely cancelled, like every other host callback on this
 * path, because a resolver that ignores its signal would otherwise hold the request
 * open at exactly the moment a provider is already timing out.
 */
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { ProviderCircuitSettings } from './provider_circuit.js'
import { runHostCallback, type HostCallFailure } from '../runtime/host_deadline.js'
import { MAX_AI_REROUTE_CONSENT_MS } from '../config/constants.js'

/**
 * Resolve whether this tenant may be re-routed across providers. Never throws.
 *
 * Both switches are read off the breaker's RESOLVED settings rather than off
 * `config.ai`, so the flag and the hook that narrows it can never come from two
 * different places and disagree. Absent settings mean there is no breaker, and with
 * no breaker nothing is ever found unhealthy, so nothing is ever re-routed.
 *
 * `signal` is the request's, when the caller has one. Chat asks this before it has a
 * liveness handle, so it may pass none; the seam's own deadline still bounds it,
 * which is the bound that matters.
 */
export async function resolveRerouteConsent(options: {
  readonly tenant: TenantModelContract
  readonly settings: ProviderCircuitSettings | undefined
  readonly signal?: AbortSignal | undefined
}): Promise<boolean> {
  const { tenant, settings, signal } = options

  // The deployment switch first, and the resolver is not called at all when it is
  // off. Not an optimisation: it is what makes "the resolver can only narrow" true
  // by construction rather than by everyone remembering to write the `&&`.
  if (settings?.reroute !== true) return false

  const resolver = settings.rerouteResolver
  if (resolver === undefined) return true

  const call = await runHostCallback({
    parent: signal ?? new AbortController().signal,
    timeoutMs: MAX_AI_REROUTE_CONSENT_MS,
    label: 'the reroute consent resolver',
    work: () => Promise.resolve(resolver(tenant)),
  })
  if (!call.ok) return CONSENT_BY_CAUSE[call.cause]
  // An explicit `=== true`, so a resolver that answers with a truthy string, a
  // number, or an object reads as no rather than as consent. A host that meant yes
  // can say so exactly.
  return call.value === true
}

/**
 * What a failed consent read means, per cause, total over {@link HostCallFailure}.
 *
 * ALL THREE ARE `false` AND THAT COLLAPSE IS DELIBERATE, which is the point of
 * writing it out rather than leaving it as a bare `catch`. Consent is the one
 * question here where the three causes really do have one answer: a resolver that
 * threw, one that ran out of time and a caller that went away have all failed to
 * say yes, and rerouting a tenant's traffic to a second region on anything short of
 * an explicit yes is the decision this function exists to refuse. The honest bound
 * of this whole mechanism, in the design's own words, is that nothing forbids
 * mapping all three causes to one answer; what changes is that the collapse is a
 * line a reviewer can object to instead of an implication of a `catch`.
 */
const CONSENT_BY_CAUSE: Record<HostCallFailure, boolean> = {
  caller_aborted: false,
  seam_deadline: false,
  seam_threw: false,
}
