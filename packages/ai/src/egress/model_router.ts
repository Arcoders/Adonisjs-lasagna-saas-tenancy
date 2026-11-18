/**
 * Which model this request runs against, decided by rules an operator wrote and
 * can read back afterwards.
 *
 * The input this bundle came from proposed scoring candidates on a weighted sum:
 * 0.4 quality, 0.25 cost, 0.20 latency, 0.15 preference, over a table of
 * benchmark numbers shipped inside the library. Both halves are refused. The
 * weights are business policy wearing the costume of a constant, so a deployment
 * that wanted a different trade-off would be editing our source; and the benchmark
 * numbers are marketing that expires the month after a release, baked into the one
 * decision that picks which vendor receives a tenant's document.
 *
 * So there are no weights here at all. Five filters decide who is eligible,
 * and a comparator the host declares as an ORDERED LIST of criteria decides which
 * of the eligible ones wins. The default list is `['preference']`, which means the
 * default router does exactly what the order of the host's own catalog says and
 * nothing cleverer.
 *
 * ## The five filters, and why they run in this order
 *
 * 1. **Capability.** The task's declared requirements, plus the ones a request
 *    implies on its own: pictures need `vision`, and a model that lists the
 *    formats it takes has to take the ones that arrived.
 * 2. **Permission.** Whether an adapter is registered, whether the deployment
 *    allow-listed the provider at all, whether the provider block narrows to a set
 *    of models, and then the tenant's residency posture and regulatory profile,
 *    judged on the same provider identity the existing gate judges, through the
 *    same code.
 * 3. **Status.** A retired model is not a candidate and a preview model is reachable
 *    only by name.
 * 4. **Health.** A model whose credential circuit is open is out, and the model that
 *    replaces it may be a different model of the SAME provider freely; a different
 *    PROVIDER only where the tenant consented, because that one can mean another
 *    jurisdiction and another price sheet. In practice a circuit is keyed on the
 *    provider and its credential, so when one is open every model behind it goes out
 *    together and this filter has no same-provider move available: every move it can
 *    make is a crossing, and without consent it makes none. The rule is written at
 *    the level it is because the other filters DO have same-provider moves, and they
 *    make them without asking anybody.
 * 5. **Budget.** The host price book, which is the only filter that costs a call
 *    per candidate, which is why it is last rather than third as the plan drafted
 *    it. They are all conjunctions, so the eligible set is identical either way;
 *    what changes is how many host calls are spent on models that a free filter
 *    was about to remove anyway. It is also applied lazily, in rank order, to a
 *    bounded number of probes.
 *
 * The first three run per candidate in one pass. Ranking happens next, and health
 * and budget run over the RANKED list, because both of them need to know which
 * candidate this deployment actually prefers: for budget so the probe order is the
 * preference order, and for health so that moving away from the preferred provider
 * is recognisable as a re-route rather than just another row winning.
 *
 * ## What this module refuses, and what it hands back to somebody else
 *
 * It refuses only what belongs to the catalog and to the deployment's own opt-ins:
 * a model this deployment does not declare, one that cannot do the job, one that is
 * retired, one whose provider was never allow-listed. Those are
 * {@link RouteOutcome} failures and they become `model_not_available` (422),
 * `model_retired` (410) and `provider_not_allowed` (403).
 *
 * The remaining filters DEMOTE rather than refuse. A candidate that passes every
 * one of them is chosen, which is hard filtering and is the whole point. If none
 * does, the candidate that failed the DEEPEST filter is returned anyway and the gate
 * that owns that refusal answers it: the residency gate emits its guard and its 403, the circuit
 * emits its guard and its 503 with a `Retry-After`, the cost gate emits its guard
 * and its 402. Every one of those is a single-emission-site guard, and a router
 * that raised them itself would have made each of them two sites saying the same
 * thing with two different amounts of context.
 *
 * The one guard this module DOES emit is the one nobody else owns:
 * `guard.ai_model_deprecated`, when the model it chose is one the vendor has
 * announced the end of and the date has arrived. It refuses nothing, on purpose. A
 * deprecated model still works, and refusing would break a deployment on a date the
 * vendor picked rather than one the operator did; what the event buys is that the
 * operator finds out before the sunset instead of on the morning of it.
 *
 * That is also what keeps the two failures the plan insisted must never merge
 * apart, for free: "no model here can do this" comes back 422 from this module,
 * and "every model that could is down" comes back 503 from the breaker. Different
 * incidents, different codes, different operator actions, and neither one is this
 * module inventing a status for a condition it only observed second-hand.
 */
import type {
  AiModelCapability,
  AiRouteCriterion,
  ModelCatalogEntry,
} from '../config/model_catalog.js'
import type { TaskRequirements } from '../async/task_requirements.js'
import type { ProviderCircuitState } from './provider_circuit.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { MAX_AI_ROUTE_PRICE_PROBES } from '../config/constants.js'

/**
 * The order applied when a host declares none: the catalog's own.
 *
 * A default of `['preference']` alone is the honest one. Any other default would
 * be this package having an opinion about which model a deployment should prefer,
 * which is the opinion the weighted-score design was refused for having.
 */
export const DEFAULT_AI_ROUTE_ORDER: readonly AiRouteCriterion[] = ['preference']

/**
 * Every reason this version of the router knows how to reject a candidate for, in
 * the order the loop applies them.
 *
 * Listed as data rather than only as a union so the depth table below can be a
 * TOTAL `Record` over it: a reason added later without deciding how far the
 * candidate carrying it actually got is a compile error, not a candidate that
 * silently sorts as if it had failed the very first filter.
 */
export const AI_ROUTE_REJECT_REASONS = [
  'not_in_catalog',
  'missing_capability',
  'format_unsupported',
  'provider_unregistered',
  'provider_not_allowed',
  'model_not_allowed',
  'residency_refused',
  'retired',
  'preview_not_named',
  'reroute_not_permitted',
  'circuit_open',
  'unpriced',
] as const

/** One of the reasons this version knows. See {@link AI_ROUTE_REJECT_REASONS}. */
export type AiRouteRejectReason = (typeof AI_ROUTE_REJECT_REASONS)[number]

/**
 * Why one candidate did not win.
 *
 * Open, like every refusal vocabulary here. Seven of them are this module's own and
 * refuse the request; the rest are observations about a gate that owns its own
 * refusal, and they demote a candidate rather than answering for that gate.
 */
export type RouteRejectReason = AiRouteRejectReason | (string & {})

/** One candidate and why it lost. This is the explainable half of "explainable routing". */
export interface RouteRejection {
  /** The catalog entry's id, exactly as the host declared it. */
  readonly model: string
  /** The provider that entry named. */
  readonly provider: string
  /** Which filter removed it. See {@link RouteRejectReason}. */
  readonly reason: RouteRejectReason
}

/** The model this request runs against. */
export interface RouteChoice {
  readonly entry: ModelCatalogEntry
  /**
   * Whether every filter admitted it, or it is the least-bad candidate of a set in
   * which nothing passed. False means a downstream gate is about to refuse this
   * request, and which one is named by {@link RouteOutcome.rejected}.
   */
  readonly admitted: boolean
  /** The vendor has announced this model's end and the date has arrived. */
  readonly deprecated: boolean
}

/** What came of routing. A union, so a caller cannot read a choice off a refusal. */
export type RouteOutcome =
  | {
      readonly ok: true
      readonly choice: RouteChoice
      readonly rejected: readonly RouteRejection[]
    }
  | {
      readonly ok: false
      readonly reason: RouteRejectReason
      readonly detail: string
      /**
       * The provider of the candidate that carried {@link reason}, when one did.
       *
       * Undefined only for `not_in_catalog`, where no candidate was ever examined.
       * It is here because a caller that turns this refusal into a guard event has
       * to name the provider the event is about, and re-deriving it by scanning
       * {@link rejected} for a matching reason would be the caller reimplementing
       * the dominance rule that produced this field.
       */
      readonly provider: string | undefined
      readonly rejected: readonly RouteRejection[]
    }

/**
 * The seams the router judges through, so it never reaches for an app.
 *
 * Every one is somebody else's decision asked as a question. Residency is the
 * residency gate's posture already resolved once for this request; health is the
 * breaker's non-consuming `state()` read, which exists precisely so a caller can
 * ask "should I route elsewhere" without spending the one probe a recovering
 * provider gets; price is the cost gate's price book. Passing them in rather than
 * importing them keeps the ranking testable as arithmetic, which is what it is.
 */
export interface RouteSeams {
  /** Whether an adapter for this provider is registered at all. */
  readonly isProviderRegistered: (provider: string) => boolean
  /**
   * Whether this deployment's `allowedProviders` opted into this provider.
   *
   * Separate from registration on purpose, because the two answer different
   * questions and only one of them is a decision. The built-in providers are
   * registered FROM the allow-list, so for them the two agree by construction and
   * this seam looks redundant; a host that registers a custom or BYOK adapter of
   * its own registers it directly, and for that one they do not agree at all.
   */
  readonly isProviderAllowed: (provider: string) => boolean
  /** The provider block's `allowedModels`, or undefined when it narrows nothing. */
  readonly allowedModels: (provider: string) => readonly string[] | undefined
  /** Whether this tenant's posture and profile permit an egress to this provider. */
  readonly egressPermitted: (provider: string, model: string) => boolean
  readonly circuitState: (provider: string) => ProviderCircuitState
  /**
   * Whether this tenant consented to being moved to a DIFFERENT provider when the
   * one this deployment prefers is unhealthy.
   *
   * Asked ONLY when the preferred provider has already been dropped for health.
   * Routing across providers for any other reason (the price book covers one of
   * them, the catalog ranks one higher) is the deployment's own configuration doing
   * what it was written to do on a day when nothing is wrong, and it is not this
   * tenant's to veto: residency already judged that provider on the way in.
   *
   * A thunk rather than a boolean because the answer is host code and the question
   * only arises during an outage: resolving it eagerly would put a lookup into
   * somebody's database on the hot path of every request in order to answer a
   * question nobody asked. The router calls it AT MOST ONCE and caches the answer
   * for the rest of the decision, so two candidates in one request can never be
   * judged against two answers, which is the property that made a plain boolean
   * tempting in the first place.
   */
  readonly rerouteAllowed: () => Promise<boolean>
  /**
   * Whether the price book covers this model for this tenant. Absent leaves the
   * budget filter inert, which is what an unconfigured cost governor means.
   */
  readonly isPriced?: ((provider: string, model: string) => Promise<boolean>) | undefined
  /** Clock seam, so a sunset date is testable without waiting for one. */
  readonly now?: (() => number) | undefined
}

/** What the request itself demands, on top of what its task declared. */
export interface RouteRequest {
  /** Who this is for. Rides the deprecation guard, so the event names a tenant like every other. */
  readonly tenantId: string
  readonly requirements: TaskRequirements
  /** The model the request named, or undefined to let the router choose. */
  readonly named: string | undefined
  /** The media types of the pictures riding this request, already proved by their bytes. */
  readonly imageMediaTypes: readonly string[]
  /** The host's declared tie-break order. */
  readonly order: readonly AiRouteCriterion[]
}

/**
 * How far a candidate carrying this reason actually got, one distinct number per
 * checkpoint, in the order the loop below runs them.
 *
 * The first version of this bucketed several reasons into one "stage", which read
 * naturally and was wrong in a way that only shows up when you run it. Two reasons
 * sharing a number meant the dominant one was decided by whichever candidate the
 * host happened to write first in the catalog, and the two reasons sharing a
 * number were never equivalent:
 *
 * `provider_unregistered` and `residency_refused` shared one. A catalog listing an
 * unregistered provider before a residency-refused one answered 422
 * `model_not_available` with a detail sentence that was false, and
 * `guard.ai_residency_denied` never fired at all, because the router refused in
 * `select` and the chain never reached the residency stage. Swapping the two rows,
 * on identical state, produced the designed 403 and the guard.
 *
 * `retired` and `circuit_open` shared another. A sunset row listed before a healthy
 * model on an open breaker answered 410 Gone, which is FATAL, for a provider outage
 * that would have cleared on its own. That is precisely the merge this module's own
 * docblock promises does not happen, and the published guide promises it too.
 *
 * So every checkpoint gets its own number and the comparison stays a strict `>`.
 * "The candidate that got furthest" is then literally true, ties cannot exist
 * between two different conditions, and the answer no longer depends on the order
 * somebody wrote their config file in.
 *
 * `missing_capability` and `format_unsupported` were the last pair still sharing a
 * number, on the reasoning that they come out of one function and one `continue`.
 * They are two checkpoints inside it, they write two different refusal sentences,
 * and a catalog holding one of each was picking which sentence the operator read by
 * row order. They are numbered apart for the same reason as everything else.
 */
export const AI_ROUTE_REASON_DEPTH: Readonly<Record<AiRouteRejectReason, number>> = {
  not_in_catalog: 0,
  missing_capability: 1,
  format_unsupported: 2,
  provider_unregistered: 3,
  provider_not_allowed: 4,
  model_not_allowed: 5,
  residency_refused: 6,
  retired: 7,
  preview_not_named: 8,
  reroute_not_permitted: 9,
  circuit_open: 10,
  unpriced: 11,
}

/**
 * The reasons that are the catalog's own to refuse. Everything else demotes.
 *
 * `provider_not_allowed` is on this list and the neighbouring `model_not_allowed`
 * is not, which looks inconsistent and is the whole point. A model outside a
 * provider's `allowedModels` is refused again downstream, by the adapter itself
 * (`assertModelAllowed`, on every `stream`), so demoting it hands a live gate a
 * candidate it will refuse. Nothing downstream re-checks `allowedProviders`: past
 * this module the extract path dials whatever the catalog named. Demoting it would
 * mean a provider the operator never opted into gets dialed the moment a catalog
 * row names it, which is precisely what its guard exists to say cannot happen.
 */
const HARD_REASONS: ReadonlySet<string> = new Set([
  'not_in_catalog',
  'missing_capability',
  'format_unsupported',
  'preview_not_named',
  'provider_unregistered',
  'provider_not_allowed',
  'retired',
])

/**
 * Choose the model.
 *
 * The catalog has already been read and admitted; this decides among rows that are
 * known to be well-formed. Nothing here throws: the outcome is a verdict, the same
 * shape the catalog reader, the task resolver and the image gate all hand back, so
 * the one place that turns a refusal into a status stays the one place.
 */
export async function routeModel(options: {
  readonly models: readonly ModelCatalogEntry[]
  readonly request: RouteRequest
  readonly seams: RouteSeams
}): Promise<RouteOutcome> {
  const { models, request, seams } = options
  const { named, requirements } = request
  const today = isoDay(seams.now ? seams.now() : Date.now())

  const candidates = named === undefined ? models : models.filter((entry) => entry.id === named)
  if (candidates.length === 0) {
    return {
      ok: false,
      reason: 'not_in_catalog',
      detail:
        `this deployment's model catalog declares no model "${clip(named ?? '')}"; ` +
        `name one it declares, or leave the field out and let the router choose`,
      provider: undefined,
      rejected: [],
    }
  }

  const rejected: RouteRejection[] = []
  const survivors: { readonly entry: ModelCatalogEntry; readonly index: number }[] = []
  // The deepest filter any candidate reached before failing. It is what tells "no
  // model here can do this" apart from "every model that could is down": the
  // candidate that got furthest names the condition actually standing in the way,
  // and the shallower failures were never the blocker.
  let deepest = -1
  let dominant: RouteRejection | undefined
  // The entry that carried the dominant reason, kept alongside it so the hand-back
  // below can be that exact candidate rather than a second, independent search for
  // "some candidate a downstream gate could refuse". See the tail of this function.
  let blocked: ModelCatalogEntry | undefined

  const drop = (entry: ModelCatalogEntry, reason: AiRouteRejectReason): void => {
    const rejection: RouteRejection = { model: entry.id, provider: entry.provider, reason }
    rejected.push(rejection)
    if (AI_ROUTE_REASON_DEPTH[reason] > deepest) {
      deepest = AI_ROUTE_REASON_DEPTH[reason]
      dominant = rejection
      blocked = entry
    }
  }

  for (const [index, entry] of candidates.entries()) {
    const missing = missingCapability(entry, requirements.requires, request.imageMediaTypes)
    if (missing !== undefined) {
      drop(entry, missing)
      continue
    }

    if (!seams.isProviderRegistered(entry.provider)) {
      drop(entry, 'provider_unregistered')
      continue
    }
    // Default-deny, here as well as at the tenant selection that chat goes through.
    // Registering an adapter is wiring; allow-listing it is the operator saying it
    // may carry a tenant's prompt, and a catalog row is not that sentence.
    if (!seams.isProviderAllowed(entry.provider)) {
      drop(entry, 'provider_not_allowed')
      continue
    }
    const allowed = seams.allowedModels(entry.provider)
    if (allowed !== undefined && !allowed.includes(entry.id)) {
      drop(entry, 'model_not_allowed')
      continue
    }
    if (!seams.egressPermitted(entry.provider, entry.id)) {
      drop(entry, 'residency_refused')
      continue
    }

    const status = effectiveStatus(entry, today)
    if (status === 'sunset') {
      drop(entry, 'retired')
      continue
    }
    // A preview model changes under whoever is on it, so nobody lands on one by
    // ranking. Naming it is the deployment's own operator saying they accept that.
    if (status === 'preview' && named === undefined) {
      drop(entry, 'preview_not_named')
      continue
    }

    survivors.push({ entry, index })
  }

  // Ranked BEFORE health, which is a change of order and not only of code. Health
  // is not a tie-break, it is a fact about right now, and "which provider does this
  // deployment prefer" has to be answered while everything is still standing. It is
  // the answer that makes moving away from it recognisable as a re-route at all.
  const ranked = [...survivors].sort((a, b) => compare(a, b, request.order, today))

  // The provider this deployment would have run against if nothing were down: the
  // top of its own declared order. Undefined only when nothing survived the filters.
  const home = ranked[0]?.entry.provider

  // The health and budget walk, in rank order, stopping at the first candidate that
  // is both reachable and priced.
  //
  // Two different moves happen inside this loop and the distinction is the whole of
  // C.4. Falling to another model OF THE SAME PROVIDER because the preferred one is
  // unhealthy is routing: same vendor, same jurisdiction, same price sheet, same
  // contract, and nobody has to be asked. Crossing to a DIFFERENT provider is
  // re-routing, and that can mean another country and another bill, so it happens
  // only where this tenant consented to it. Before this, the health filter did the
  // second one silently: a catalog naming two providers with the first one's circuit
  // open simply answered from the second, admitted, with no opt-in anywhere.
  //
  // Budget stays last for the reason the header gives: it is the only filter that
  // costs a host call per candidate, and probing in rank order means a deployment
  // whose price book covers everything spends exactly one.
  //
  // WHICH crossings need consent is the part that is easy to get one notch too wide,
  // and one notch too wide is a regression rather than extra safety. Consent is about
  // being moved BECAUSE SOMETHING BROKE. A deployment whose catalog names two
  // providers and whose price book only covers the second one is not failing over
  // when it routes there: it is doing exactly what its operator configured, on a day
  // when nothing is wrong, and the tenant's own residency posture has already judged
  // that provider on the way in. Gating that on an outage flag would answer 402
  // `cost_price_unknown` for a request another declared model was there to serve, and
  // it would put a lookup in the host's database on the hot path of a healthy day.
  //
  // So the question is asked only once a candidate of the preferred provider has
  // actually been dropped for health, which is what `homeIsDown` records.
  let homeIsDown = false
  // Asked at most once, the first time an outage-driven crossing is actually on the
  // table, and remembered for the rest of the decision. Both halves matter: a healthy
  // request never asks at all, and a request that does ask cannot get two answers.
  let consent: boolean | undefined
  const mayCrossProviders = async (): Promise<boolean> => {
    if (consent === undefined) consent = await seams.rerouteAllowed()
    return consent
  }

  let probes = 0
  for (const candidate of ranked) {
    const crossing = candidate.entry.provider !== home
    if (crossing && homeIsDown && !(await mayCrossProviders())) {
      drop(candidate.entry, 'reroute_not_permitted')
      continue
    }
    if (seams.circuitState(candidate.entry.provider) !== 'closed') {
      // Recorded before the drop, so the very next crossing candidate is judged
      // against it. `ranked[0]` IS the home provider by construction, so a home
      // candidate is always walked before any crossing one and this can never be
      // read stale.
      if (!crossing) homeIsDown = true
      drop(candidate.entry, 'circuit_open')
      continue
    }
    if (seams.isPriced === undefined) {
      return { ok: true, choice: choose(candidate.entry, request.tenantId, today, true), rejected }
    }
    if (probes >= MAX_AI_ROUTE_PRICE_PROBES) break
    probes += 1
    if (await seams.isPriced(candidate.entry.provider, candidate.entry.id)) {
      return { ok: true, choice: choose(candidate.entry, request.tenantId, today, true), rejected }
    }
    drop(candidate.entry, 'unpriced')
  }

  // Nothing was both eligible and reachable. If the deepest failure belongs to a
  // gate further down the chain, hand that gate THE CANDIDATE THAT FAILED IT and let
  // it answer with its own code, its own guard and its own Retry-After.
  //
  // "The candidate that failed it" rather than "the first candidate that cleared the
  // hard filters", which is what this used to search for separately. The two are the
  // same row often enough to look equivalent and are not: with one row refused by
  // residency and a later one whose circuit is open, the dominance rule says the
  // outage is the blocker and 503 is the answer, while the separate search handed
  // back the residency row and the client got a 403 about a posture that was never
  // the reason the request could not be served. Carrying the entry alongside the
  // reason makes the two agree by construction and deletes the second search.
  //
  // Every soft reason is reached only after the hard filters passed, so the entry
  // handed back is always one this module already agreed was serviceable.
  //
  // The consent check is repeated on the hand-back, and repeating it is deliberate.
  // Handing a soft refusal downstream hands over a candidate the chain may well go
  // on to DIAL, so handing back a provider this tenant did not consent to crossing
  // to would be the re-route happening through the back door, on the one path where
  // nobody is looking. The depth numbers already make `reroute_not_permitted`
  // unreachable as the dominant reason (a candidate can only be skipped for it after
  // a home candidate was dropped deeper, for health or for price), so this line
  // should never be what refuses. That is exactly why it is written down: a safety
  // property that holds because of an ordinal in a table sixty lines up is one
  // renumbering away from not holding, and this states it where it applies.
  // Only an outage-driven crossing was ever gated, so only one is checked here. A
  // candidate of another provider reached on a healthy day was never anybody's to
  // consent to; one reached after the preferred provider went down was, and `consent`
  // is read rather than re-asked because the walk cannot have gone there without
  // asking first.
  const handBackIsPermitted =
    blocked !== undefined &&
    (blocked.provider === home || home === undefined || !homeIsDown || consent === true)

  if (
    dominant !== undefined &&
    blocked !== undefined &&
    handBackIsPermitted &&
    !HARD_REASONS.has(dominant.reason)
  ) {
    // Through `choose`, not hand-built. The hand-built version hardcoded
    // `deprecated: false`, which was almost true and not quite: a HALF-OPEN circuit
    // reads as not-closed here and is dropped, but the breaker admits one probe
    // through it, so a fallback candidate really can go on to serve the request.
    // When that candidate was deprecated, the one guard this module owns stayed
    // silent on a call that succeeded.
    return { ok: true, choice: choose(blocked, request.tenantId, today, false), rejected }
  }
  return {
    ok: false,
    reason: dominant?.reason ?? 'missing_capability',
    detail: refusalDetail(dominant, requirements, named),
    provider: dominant?.provider,
    rejected,
  }
}

/**
 * Settle on an entry, and say so when its end has been announced.
 *
 * The emission lives here rather than at the call site because this is the only
 * place that knows a model was CHOSEN while deprecated. A caller could re-derive it
 * from the returned flag, and then the guard would have as many emission sites as
 * there are operations that route.
 */
function choose(
  entry: ModelCatalogEntry,
  tenantId: string,
  today: string,
  admitted: boolean
): RouteChoice {
  const deprecated = effectiveStatus(entry, today) === 'deprecated'
  if (deprecated) {
    emitAiGuardEvent('guard.ai_model_deprecated', {
      tenantId,
      metadata: { model: clip(entry.id), provider: clip(entry.provider) },
    })
  }
  return { entry, admitted, deprecated }
}

/**
 * What this entry cannot do, or undefined when it can do all of it.
 *
 * Two sources, and they are not the same kind of claim. The task's requirements
 * are the host's own words matched by string equality, because the vocabulary is
 * the host's on both sides. `vision` is the one requirement this package derives
 * without being told, because it can see the pictures on the request, and it is
 * the answer C.1 promised the catalog would give instead of a flat list of model
 * ids in the vision block.
 */
function missingCapability(
  entry: ModelCatalogEntry,
  requires: readonly AiModelCapability[],
  imageMediaTypes: readonly string[]
): 'missing_capability' | 'format_unsupported' | undefined {
  const declared = new Set(entry.capabilities)
  for (const capability of requires) {
    if (!declared.has(capability)) return 'missing_capability'
  }
  if (imageMediaTypes.length > 0) {
    if (!declared.has('vision')) return 'missing_capability'
    // A model that lists what it accepts has to accept what arrived. One that
    // lists nothing takes whatever the image gate's own signature table admitted,
    // which is the pre-catalog behaviour and stays the default.
    if (entry.acceptedFormats !== undefined) {
      const accepted = new Set(entry.acceptedFormats)
      for (const mediaType of imageMediaTypes) {
        if (!accepted.has(mediaType.toLowerCase())) return 'format_unsupported'
      }
    }
  }
  return undefined
}

/**
 * The status in effect today.
 *
 * A `sunset` entry dated in the future is still `active`, which is the entire
 * point of announcing one: the operator gets a window and a guard counts down
 * through it, rather than a model disappearing on the morning the vendor turns it
 * off. A `deprecated` one dated in the future has not started deprecating yet, so
 * it warns nobody, for the same reason. `preview` carries no date semantics: a
 * preview is a preview until the entry says otherwise.
 */
function effectiveStatus(entry: ModelCatalogEntry, today: string): ModelCatalogEntry['status'] {
  if (entry.status === 'active' || entry.status === 'preview') return entry.status
  if (entry.statusOn !== undefined && entry.statusOn > today) return 'active'
  return entry.status
}

/**
 * The window an entry declares, or `-Infinity` when it declares none.
 *
 * A single total key rather than a branch, because the branch is what made the
 * `context` criterion intransitive. Everything undeclared compares equal to
 * everything else undeclared and below everything declared, which is the property
 * a comparator has to have and the old "return 0 if either is missing" did not.
 */
function contextKey(entry: ModelCatalogEntry): number {
  return entry.maxInputTokens ?? Number.NEGATIVE_INFINITY
}

/** `YYYY-MM-DD` in UTC, which is the same alphabet the catalog's `statusOn` is written in. */
function isoDay(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10)
}

/** How the criteria rank two eligible entries. Catalog order is always the last word. */
function compare(
  a: { readonly entry: ModelCatalogEntry; readonly index: number },
  b: { readonly entry: ModelCatalogEntry; readonly index: number },
  order: readonly AiRouteCriterion[],
  today: string
): number {
  for (const criterion of order) {
    const verdict = criterionVerdict(criterion, a.entry, b.entry, a.index, b.index, today)
    if (verdict !== 0) return verdict
  }
  // Appended unconditionally, whatever the host declared. Without it two entries
  // that tie on every declared criterion would sort by whatever the engine's sort
  // happens to do, and "deterministic routing" would be a claim that held until a
  // Node release changed its mind.
  return a.index - b.index
}

/** Where a `deprecated` model sorts against an `active` one. `preview` is only ever reached by name. */
const STATUS_RANK: Readonly<Record<string, number>> = {
  active: 0,
  preview: 1,
  deprecated: 2,
  sunset: 3,
}

function criterionVerdict(
  criterion: AiRouteCriterion,
  a: ModelCatalogEntry,
  b: ModelCatalogEntry,
  aIndex: number,
  bIndex: number,
  today: string
): number {
  switch (criterion) {
    case 'preference':
      return aIndex - bIndex
    case 'status':
      // The EFFECTIVE status, the same one every filter judges. Reading the raw
      // declaration here made the comparator disagree with the filters that had just
      // admitted these entries: a model declared `deprecated` from a date next year
      // is active today by every other rule in this file, and this line was still
      // ranking it behind a genuinely active one on the strength of a word that has
      // not taken effect.
      return (
        (STATUS_RANK[effectiveStatus(a, today)] ?? 9) -
        (STATUS_RANK[effectiveStatus(b, today)] ?? 9)
      )
    case 'context':
      // Bigger window first, and an entry that declares none sorts LAST.
      //
      // The first version called an undeclared window neutral and returned 0, on the
      // reasoning that a bound nobody stated is not a bound this package invents.
      // The reasoning was fine and the implementation was not a comparator: with an
      // 8k model, an undeclared one and a 200k one, the first two tie, the last two
      // tie, and the outer pair does not, which is not a strict weak ordering.
      // `Array.prototype.sort` is entitled to produce anything from that, and what
      // it produced was the 8k model outranking the 200k one.
      //
      // Sorting undeclared last invents no number. It says only that a model which
      // states no window cannot win a comparison about window size, which is the
      // honest reading, and it is transitive.
      return contextKey(b) - contextKey(a)
    case 'capabilities':
      // Fewer first: the least capable model that still cleared every filter. It is
      // the only price-shaped preference available without asking the price book,
      // and it is opt-in, which is the difference between a criterion and a weight.
      return a.capabilities.length - b.capabilities.length
    default:
      // A criterion this version cannot evaluate contributes nothing. Boot refuses
      // an unknown name, so reaching here means a host bypassed validation, and a
      // silent no-op beats reordering on a word we cannot read.
      return 0
  }
}

function refusalDetail(
  dominant: RouteRejection | undefined,
  requirements: TaskRequirements,
  named: string | undefined
): string {
  // Each case writes BOTH sentences rather than gluing a predicate onto a shared
  // scope phrase. The shared version was written that way and read correctly for
  // three of the five reasons, which is exactly how it stayed wrong: "no model in
  // this deployment's catalog is retired" states the opposite of what happened, and
  // an operator who read it would go looking for the wrong thing.
  const one = named !== undefined
  const model = one ? `"${clip(named)}"` : ''
  switch (dominant?.reason) {
    case 'retired':
      return (
        (one
          ? `the model ${model} is retired: the catalog declares it sunset and the date has passed`
          : `every model in this deployment's catalog that could serve this is retired`) +
        `. A retired model is not rerouted silently, because being moved to another one ` +
        `changes the answer and the bill at once`
      )
    case 'preview_not_named':
      return (
        `the only models this deployment declares for this are preview, and a preview model ` +
        `is reached only by naming it: nobody lands on one that changes under them by ranking`
      )
    case 'provider_unregistered':
      return one
        ? `the model ${model} is served by a provider this deployment has not registered`
        : `every model that could serve this is served by a provider this deployment has not registered`
    case 'provider_not_allowed':
      return (
        (one
          ? `the model ${model} is served by a provider that is not in this deployment's ` +
            `\`allowedProviders\``
          : `every model that could serve this is served by a provider that is not in this ` +
            `deployment's \`allowedProviders\``) +
        `. Declaring a model in the catalog does not opt its provider in: allow-listing it is a ` +
        `separate sentence somebody has to write`
      )
    case 'reroute_not_permitted':
      // Unreachable as the dominant reason by construction, and written anyway: a
      // refusal detail that says "no model available" for a re-route somebody
      // declined to consent to would send an operator looking at their catalog.
      return (
        `the provider this deployment prefers for this cannot serve it right now, and this ` +
        `tenant has not opted into being re-routed to a different provider`
      )
    case 'format_unsupported':
      return one
        ? `the model ${model} does not accept the image formats this request carries`
        : `no model in this deployment's catalog accepts the image formats this request carries`
    default: {
      const demand =
        requirements.requires.length > 0
          ? `, which requires ${requirements.requires.map(clip).join(', ')}`
          : ''
      return one
        ? `the model ${model} cannot serve the task "${clip(requirements.task)}"${demand}`
        : `no model in this deployment's catalog can serve the task ` +
            `"${clip(requirements.task)}"${demand}`
    }
  }
}

/**
 * The bound on a catalog- or caller-supplied name before it reaches a message somebody reads.
 *
 * NOT `AI_GUARD_METADATA_MAX_CHARS`, and the equal value is a coincidence this constant exists to
 * keep visible. That one bounds what a guard payload carries; this one bounds a sentence, and the
 * day a message gets wider there is no reason for an event payload to follow.
 */
const MESSAGE_NAME_MAX_CHARS = 64

/** A catalog- or caller-supplied name, bounded before it reaches a message somebody reads. */
function clip(value: string): string {
  return value.length > MESSAGE_NAME_MAX_CHARS
    ? `${value.slice(0, MESSAGE_NAME_MAX_CHARS)}…`
    : value
}
