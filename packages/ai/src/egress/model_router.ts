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
import { type AI_ROUTE_CRITERIA } from '../config/model_catalog.js'
import type {
  AiModelCapability,
  AiModelStatus,
  AiRouteCriterion,
  ModelCatalogEntry,
} from '../config/model_catalog.js'
import type { TaskRequirements } from '../async/task_requirements.js'
import type { ProviderCircuitState } from './provider_circuit.js'
// Type-only, and it has to be: `egress -> cost` is not an edge of `AI_MODULE_GRAPH`, and the
// layering walker skips a type-only import by design because it is erased before anything runs.
// The vocabulary stays with the module that owns the price question by I10.
import type { AiPriceVerdict } from '../cost/cost_gate.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { AI_MESSAGE_NAME_MAX_CHARS, MAX_AI_ROUTE_PRICE_PROBES } from '../config/constants.js'
import { clipName } from './model_text.js'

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
  // Q5's member, and the ORDER of the two edits that produced it is the invariant rather than a
  // preference: the reason-detail table below was a `switch` with a `default:` arm, so adding this
  // member first would have been absorbed in silence and answered with the capability sentence,
  // telling an operator that no model can serve their task when what happened is that the price
  // book could not be reached. The table is a total `Record` now, so this member was a compile
  // error in two places until somebody wrote a sentence for it.
  'price_unavailable',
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
  /**
   * The date this model is announced to disappear, when that date has NOT arrived yet.
   *
   * W8 of `05-egress.md`. `effectiveStatus` answers `'active'` for a `sunset` entry dated in
   * the future, which is the entire point of announcing one: the operator gets a window
   * instead of a model disappearing on the morning the vendor turns it off. But nothing read
   * that window, so the masked state was spelled exactly like an ordinary active model and the
   * window passed in silence. Undefined means there is nothing announced, which is the usual
   * case and is not the same fact as "announced for a date that has come", which is
   * {@link deprecated}.
   *
   * It is a VALUE here and a doctor check plus a counter downstream, deliberately NOT a
   * per-request guard: `ai_guard_registry.ts` refused a guard that would cry on every request
   * for as long as the window lasts, and that refusal is right.
   */
  readonly sunsetOn: string | undefined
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
  /**
   * What the price book says about one candidate, as a three-member verdict.
   *
   * Q5 renamed this from `isPriced` and the rename is the mechanism: widening a boolean to a union
   * while the name stays leaves `if (await seams.isPriced(...))` compiling with every member
   * truthy, which switches this filter off in silence. The type is imported rather than redeclared,
   * and type-only on purpose: `egress -> cost` is not an edge of `AI_MODULE_GRAPH`, and the walker
   * skips a type-only import by design because it is erased before anything can run.
   */
  readonly priceVerdict?: ((provider: string, model: string) => Promise<AiPriceVerdict>) | undefined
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
  // ITS OWN NUMBER, AND THE FIRST DRAFT OF THIS ROW GAVE IT 11. The reasoning was that both are
  // the budget filter and a candidate reaching either got equally far, which is true and is not
  // what this table decides. `ai_route_reason_depth.spec.ts` refused it in one line: two reasons on
  // one number means `drop()`'s strict `>` cannot promote between them, so the dominant one is
  // whichever row the host happened to write first in their config file. Two adversarial passes
  // over this module have already found that shape twice, and both times a transient outage came
  // back wearing a permanent refusal's status.
  //
  // So it is deeper, and the direction is the one an operator needs: when one candidate is not
  // covered by the price book and another could not be priced at all, the blocker to report is the
  // price book being unreachable, which is also the one that armed the consent gate.
  price_unavailable: 12,
}

/**
 * What each reason DOES: refuse the request here, or demote the candidate and let the gate that
 * owns the refusal answer.
 *
 * `provider_not_allowed` refuses and the neighbouring `model_not_allowed` demotes, which looks
 * inconsistent and is the whole point. A model outside a provider's `allowedModels` is refused
 * again downstream, by the adapter itself (`assertModelAllowed`, on every `stream`), so demoting it
 * hands a live gate a candidate it will refuse. Nothing downstream re-checks `allowedProviders`:
 * past this module the extract path dials whatever the catalog named. Demoting it would mean a
 * provider the operator never opted into gets dialed the moment a catalog row names it, which is
 * precisely what its guard exists to say cannot happen.
 *
 * **IT IS A TOTAL `Record` AND IT USED TO BE A `Set<string>`, WHICH IS THE THIRD TABLE Q5 FOUND.**
 * The set listed the seven reasons that refuse and said nothing about the rest, so a reason added
 * to {@link AI_ROUTE_REJECT_REASONS} was classified BY OMISSION: it demoted, silently, because
 * nobody had written it down. The default happens to be the safe direction here, since demoting
 * sends the candidate to a gate that refuses it with its own code, but a classification made by
 * omission is a decision nobody took. A typo was invisible too, because `Set<string>` accepts any
 * string. Both are closed now: a new reason is a compile error in three places, this table, the
 * depth table and the detail table, and it cannot be any of them by accident.
 */
const AI_ROUTE_REASON_DISPOSITION: Readonly<Record<AiRouteRejectReason, 'refuses' | 'demotes'>> = {
  not_in_catalog: 'refuses',
  missing_capability: 'refuses',
  format_unsupported: 'refuses',
  preview_not_named: 'refuses',
  provider_unregistered: 'refuses',
  provider_not_allowed: 'refuses',
  retired: 'refuses',
  model_not_allowed: 'demotes',
  residency_refused: 'demotes',
  reroute_not_permitted: 'demotes',
  circuit_open: 'demotes',
  unpriced: 'demotes',
  // Q5's member demotes, like the `unpriced` beside it: the cost gate refuses an unmeterable
  // request with its own 402, its own guard and the model it was actually going to dial, which is
  // more than this module knows. The classification is now written rather than inherited from the
  // absence of a row.
  price_unavailable: 'demotes',
}

/** The reasons that are the catalog's own to refuse, derived so the two cannot disagree. */
const HARD_REASONS: ReadonlySet<string> = new Set(
  Object.entries(AI_ROUTE_REASON_DISPOSITION)
    .filter(([, disposition]) => disposition === 'refuses')
    .map(([reason]) => reason)
)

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
    if (seams.priceVerdict === undefined) {
      return { ok: true, choice: choose(candidate.entry, request.tenantId, today, true), rejected }
    }
    if (probes >= MAX_AI_ROUTE_PRICE_PROBES) break
    probes += 1
    const verdict = await seams.priceVerdict(candidate.entry.provider, candidate.entry.id)
    if (verdict === 'priced') {
      return { ok: true, choice: choose(candidate.entry, request.tenantId, today, true), rejected }
    }
    if (verdict === 'unavailable') {
      // The price book could not answer, which is an OUTAGE and not a pricing decision. It arms
      // the consent gate exactly as `circuit_open` does twelve lines above, and for the same
      // reason: the provider this deployment prefers cannot serve this request right now, so a
      // crossing to another one is a decision the tenant has to have opted into. Reading this as
      // `unpriced` left the gate unarmed and told the operator their catalog was unpriced.
      if (!crossing) homeIsDown = true
      drop(candidate.entry, 'price_unavailable')
      continue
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
  return { entry, admitted, deprecated, sunsetOn: announcedSunset(entry, today) }
}

/**
 * The announced end date of a model that has not reached it, or undefined.
 *
 * W8. This is the one fact `effectiveStatus` deliberately hides: it answers `'active'` for a
 * future-dated `sunset`, which is correct for every filter and for the comparator, and leaves
 * the window itself unreadable by anything downstream. A model announced to disappear in three
 * weeks was indistinguishable from one with no end announced at all.
 *
 * Not emitted here. A guard on this path would fire once per request for the whole window,
 * which `ai_guard_registry.ts` refused, so the value travels and a doctor check and a counter
 * are what read it.
 */
function announcedSunset(entry: ModelCatalogEntry, today: string): string | undefined {
  if (entry.status !== 'sunset') return undefined
  if (entry.statusOn === undefined || entry.statusOn <= today) return undefined
  return entry.statusOn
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
 * The window an entry declares, or `undefined` when it declares none.
 *
 * IT USED TO ANSWER `-Infinity`, AND THAT IS WHERE THE NaN CAME FROM. The reasoning behind
 * the sentinel was right and is kept: everything undeclared compares equal to everything else
 * undeclared and below everything declared, which is the property a comparator has to have and
 * the older "return 0 if either is missing" did not. What was wrong is the ARITHMETIC that
 * followed, `contextKey(b) - contextKey(a)`, because two entries that both declare no window
 * give `-Infinity - -Infinity`, which is NaN, and `compare` returned it as a verdict. NaN is not
 * 0, so the loop stopped there and EVERY CRITERION AFTER `context` WAS SKIPPED. The engine then
 * coerced NaN to +0 and the sort is stable, so the two tied and nothing looked wrong: an order
 * of `['context', 'status']` over two windowless entries ranked by catalog position and the
 * operator never learned that status had not been consulted.
 *
 * The absence is a value now and {@link descending} is total over it, so there is no
 * subtraction left to produce a NaN and no sentinel to subtract from itself.
 */
function contextKey(entry: ModelCatalogEntry): number | undefined {
  return entry.maxInputTokens
}

/** `YYYY-MM-DD` in UTC, which is the same alphabet the catalog's `statusOn` is written in. */
function isoDay(epochMs: number): string {
  return new Date(epochMs).toISOString().slice(0, 10)
}

/** How the criteria rank two eligible entries. Catalog order is always the last word. */
function compare(
  a: Ranked,
  b: Ranked,
  order: readonly AiRouteCriterion[],
  today: string
): Ordering {
  for (const criterion of order) {
    const verdict = criterionVerdict(criterion, a, b, today)
    if (verdict !== 0) return verdict
  }
  // Appended unconditionally, whatever the host declared. Without it two entries
  // that tie on every declared criterion would sort by whatever the engine's sort
  // happens to do, and "deterministic routing" would be a claim that held until a
  // Node release changed its mind.
  return ascending(a.index, b.index)
}

/**
 * Where a `deprecated` model sorts against an `active` one. `preview` is only ever reached by
 * name.
 *
 * Keyed on {@link AiModelStatus} rather than on `string`, so the `?? 9` the two lookups carried is
 * gone: a fifth status is a compile error here instead of a silent rank nobody chose.
 */
const STATUS_RANK: Readonly<Record<AiModelStatus, number>> = {
  active: 0,
  preview: 1,
  deprecated: 2,
  sunset: 3,
}

/**
 * What a ranking criterion may answer. Three values, and a subtraction is not one of them.
 *
 * W6 of `05-egress.md`. The criteria used to return `number`, so every one of them was a
 * subtraction, and a subtraction can answer NaN. `return contextKey(b) - contextKey(a)` does not
 * compile against this type, which is what makes the repair hold rather than the comment above
 * the line that used to carry it.
 */
export type Ordering = -1 | 0 | 1

/** Two entries being ranked, with where each sat in the catalog the host wrote. */
interface Ranked {
  readonly entry: ModelCatalogEntry
  readonly index: number
}

/**
 * Smaller first, total over `number | undefined`.
 *
 * The combinators are the only producers of an {@link Ordering} from numbers, which is how the
 * NaN becomes unwritable rather than merely absent: there is no arithmetic left at a call site
 * to get wrong.
 */
function ascending(a: number | undefined, b: number | undefined): Ordering {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  return a < b ? -1 : 1
}

/**
 * Larger first, total over `number | undefined`, with an undeclared value sorting LAST.
 *
 * Undefined ties with undefined and loses to every declared number, in both directions, which
 * is a strict weak ordering. Calling an undeclared window "neutral" is not: with an 8k entry,
 * an undeclared one and a 200k one, the first two tie, the last two tie, the outer pair does
 * not, and `Array.prototype.sort` is entitled to produce anything from that. What it produced
 * was the 8k model outranking the 200k one.
 */
function descending(a: number | undefined, b: number | undefined): Ordering {
  if (a === b) return 0
  if (a === undefined) return 1
  if (b === undefined) return -1
  return a > b ? -1 : 1
}

/** One criterion: how it ranks, and the sentence a host reads about it. */
interface RouteCriterion {
  /**
   * The published description, which is DATA here and prose on {@link AiRouteCriterion}.
   *
   * `contracts_ai_route_criteria_documented.spec.ts` holds the two against each other in both
   * directions, because the sentence a host reads is the only account they get of what their
   * configured order will do.
   */
  readonly description: string
  readonly rank: (a: Ranked, b: Ranked, today: string) => Ordering
}

/** The criteria this version implements, keyed on the closed tuple. */
export type RouteCriterionName = (typeof AI_ROUTE_CRITERIA)[number]

/**
 * Every criterion the router can evaluate, total over the closed tuple.
 *
 * KEYED ON THE TUPLE AND NOT ON {@link AiRouteCriterion}, which is the whole construct. That
 * type carries `(string & {})` so a host’s default branch stays reachable, and a `Record` over it
 * degenerates to an index signature: every key would be admitted, the totality would be
 * vacuous, and adding a criterion to the tuple would compile with no comparator and no
 * description. Keyed on the tuple, that addition is a compile error here, which is the
 * foundation’s second trap answered in one line.
 */
export const ROUTE_CRITERIA: Readonly<Record<RouteCriterionName, RouteCriterion>> = {
  preference: {
    description:
      'the order the entries appear in, which is always applied last as well, whatever the host ' +
      'declared, so the result is a total order rather than whatever the engine\u2019s sort happens ' +
      'to do with a tie',
    rank: (a, b) => ascending(a.index, b.index),
  },
  status: {
    description: 'active before deprecated, on the EFFECTIVE status rather than the declared one',
    // The EFFECTIVE status, the same one every filter judges. Reading the raw declaration here
    // made the comparator disagree with the filters that had just admitted these entries: a
    // model declared `deprecated` from a date next year is active today by every other rule in
    // this file, and this line was still ranking it behind a genuinely active one on the
    // strength of a word that has not taken effect.
    rank: (a, b, today) =>
      ascending(
        STATUS_RANK[effectiveStatus(a.entry, today)],
        STATUS_RANK[effectiveStatus(b.entry, today)]
      ),
  },
  context: {
    description:
      'larger declared context window first, and an entry declaring none sorts LAST rather than ' +
      'neutral, because neutral is not a transitive ordering',
    rank: (a, b) => descending(contextKey(a.entry), contextKey(b.entry)),
  },
  capabilities: {
    description:
      'fewer declared capabilities first, which is the least capable model that still cleared ' +
      'every filter: the only price-shaped preference available without asking the price book, ' +
      'and opt-in, which is the difference between a criterion and a weight',
    rank: (a, b) => ascending(a.entry.capabilities.length, b.entry.capabilities.length),
  },
}

/**
 * How one criterion ranks two entries, or 0 when this version cannot evaluate it.
 *
 * THE LOOKUP MISS SURVIVES, which is the old `default:` arm and is deliberate. The key comes
 * from host config, boot refuses a name outside the tuple, so reaching the miss means somebody
 * bypassed validation, and a silent no-op beats a `TypeError` on the request path. What changed
 * is that the four arms are no longer a switch a fifth criterion can fall out of: they are a
 * table the compiler holds total against the tuple.
 */
function criterionVerdict(
  criterion: AiRouteCriterion,
  a: Ranked,
  b: Ranked,
  today: string
): Ordering {
  const known: RouteCriterion | undefined = Object.hasOwn(ROUTE_CRITERIA, criterion)
    ? ROUTE_CRITERIA[criterion as RouteCriterionName]
    : undefined
  return known === undefined ? 0 : known.rank(a, b, today)
}

/** What a detail sentence may read. Nothing else is in scope, so a sentence cannot invent a fact. */
interface RouteDetailContext {
  /** Whether the request NAMED one model, which decides singular or fleet-wide phrasing. */
  readonly one: boolean
  /** The named model, already clipped and quoted, or the empty string. */
  readonly model: string
  readonly requirements: TaskRequirements
}

/** The capability sentence, which four reasons share and which used to be a `default:` arm. */
function cannotServeTheTask({ one, model, requirements }: RouteDetailContext): string {
  const demand =
    requirements.requires.length > 0
      ? `, which requires ${requirements.requires.map(clip).join(', ')}`
      : ''
  return one
    ? `the model ${model} cannot serve the task "${clip(requirements.task)}"${demand}`
    : `no model in this deployment's catalog can serve the task ` +
        `"${clip(requirements.task)}"${demand}`
}

/**
 * One operator sentence per reason, as a TOTAL `Record` rather than a `switch`.
 *
 * ## WHY THIS IS A TABLE AND NOT A SWITCH, WHICH IS Q5'S SECOND HALF
 *
 * The `switch` this replaces had a `default:` arm, so a reason added to
 * {@link AI_ROUTE_REJECT_REASONS} was absorbed silently and answered with the capability sentence.
 * That is not a small cosmetic: Q5 adds `price_unavailable`, a price-book OUTAGE, and the arm would
 * have told the operator that no model in their catalog can serve the task. An outage wearing a
 * capability decision's name is the same fold the boolean had, one layer down.
 *
 * Each sentence writes BOTH phrasings rather than gluing a predicate onto a shared scope phrase.
 * The shared version was written that way and read correctly for three of the five reasons, which
 * is exactly how it stayed wrong: "no model in this deployment's catalog is retired" states the
 * opposite of what happened, and an operator who read it would go looking for the wrong thing.
 *
 * ## FOUR ROWS SHARE THE CAPABILITY SENTENCE AND THEY ARE NAMED RATHER THAN DEFAULTED
 *
 * `not_in_catalog`, `missing_capability`, `model_not_allowed` and `residency_refused` each resolve
 * to {@link cannotServeTheTask}, which is what the `default:` arm did for them. Writing them out is
 * the point: it is now visible that two of the four are describing something other than capability,
 * and a later pass can give them their own sentence without first discovering that they were
 * sharing one. Three rows are unreachable as the DOMINANT reason because the chain hands their
 * candidate to the gate that failed it, and each says so where it sits.
 */
const AI_ROUTE_REASON_DETAIL: Readonly<
  Record<AiRouteRejectReason, (context: RouteDetailContext) => string>
> = {
  not_in_catalog: cannotServeTheTask,
  missing_capability: cannotServeTheTask,
  // Both of these describe an ALLOWED set rather than a capability, and both reached the capability
  // sentence through the old `default:` arm. They keep it for now, and saying so here is the
  // difference between a shared sentence and an unexamined one.
  model_not_allowed: cannotServeTheTask,
  residency_refused: cannotServeTheTask,
  format_unsupported: ({ one, model }) =>
    one
      ? `the model ${model} does not accept the image formats this request carries`
      : `no model in this deployment's catalog accepts the image formats this request carries`,
  provider_unregistered: ({ one, model }) =>
    one
      ? `the model ${model} is served by a provider this deployment has not registered`
      : `every model that could serve this is served by a provider this deployment has not registered`,
  provider_not_allowed: ({ one, model }) =>
    (one
      ? `the model ${model} is served by a provider that is not in this deployment's ` +
        `\`allowedProviders\``
      : `every model that could serve this is served by a provider that is not in this ` +
        `deployment's \`allowedProviders\``) +
    `. Declaring a model in the catalog does not opt its provider in: allow-listing it is a ` +
    `separate sentence somebody has to write`,
  retired: ({ one, model }) =>
    (one
      ? `the model ${model} is retired: the catalog declares it sunset and the date has passed`
      : `every model in this deployment's catalog that could serve this is retired`) +
    `. A retired model is not rerouted silently, because being moved to another one ` +
    `changes the answer and the bill at once`,
  preview_not_named: () =>
    `the only models this deployment declares for this are preview, and a preview model ` +
    `is reached only by naming it: nobody lands on one that changes under them by ranking`,
  // Unreachable as the dominant reason by construction, and written anyway: a refusal detail that
  // says "no model available" for a re-route somebody declined to consent to would send an operator
  // looking at their catalog.
  reroute_not_permitted: () =>
    `the provider this deployment prefers for this cannot serve it right now, and this ` +
    `tenant has not opted into being re-routed to a different provider`,
  // Unreachable as dominant too: the chain hands a circuit-dropped candidate to the health gate,
  // which answers with its own code and its own Retry-After.
  circuit_open: () =>
    `the provider this deployment prefers for this is not accepting calls right now, and no ` +
    `other provider in the catalog could serve this request instead`,
  // Also unreachable as dominant, for the same reason: the cost gate refuses an unpriceable
  // request with its own 402 and its own guard, naming the model it was going to dial.
  unpriced: ({ one, model }) =>
    one
      ? `the model ${model} is not covered by this deployment's price book, so what it would ` +
        `spend cannot be metered`
      : `no model this deployment could use for this is covered by its price book, so what any ` +
        `of them would spend cannot be metered`,
  // Q5's member. It must not read as a pricing decision: the book was asked and could not answer,
  // which is an outage, and the sentence an operator needs points at the price book rather than at
  // their catalog.
  price_unavailable: () =>
    `this deployment's price book could not be reached for any model that could serve this, so ` +
    `no call can be metered and none was made`,
}

/**
 * Whether a reason is one this version knows, which is what makes the table indexable.
 *
 * **THE `default:` ARM CANNOT DISAPPEAR ENTIRELY AND Q5'S WORDING SAYS IT DOES.** `RouteRejection`
 * carries `RouteRejectReason`, which is `AiRouteRejectReason | (string & {})`, deliberately OPEN
 * because most of these reasons are observations about a gate that owns its own refusal and such a
 * gate may carry a word this version has never heard. `drop` only accepts the closed type, so every
 * reason this module PRODUCES is in the array; a reason that arrives any other way is not.
 *
 * So there are two different subjects wearing one `default:`. A member of the closed array with no
 * sentence is the defect Q5 is about, and the table removes it: `price_unavailable` was a compile
 * error in two places until somebody wrote its sentence. A reason from outside the array is a
 * different thing, it has no sentence by construction, and it gets the capability sentence exactly
 * as the old arm gave it. Collapsing the two is what let an outage wear a capability decision's
 * name.
 */
function isKnownReason(reason: RouteRejectReason): reason is AiRouteRejectReason {
  return (AI_ROUTE_REJECT_REASONS as readonly string[]).includes(reason)
}

function refusalDetail(
  dominant: RouteRejection | undefined,
  requirements: TaskRequirements,
  named: string | undefined
): string {
  const one = named !== undefined
  const context: RouteDetailContext = {
    one,
    model: one ? `"${clip(named)}"` : '',
    requirements,
  }
  // No rejection at all means nothing was even a candidate, which is what the old `default:` arm
  // answered for `undefined` and what `not_in_catalog` says in the table.
  if (dominant === undefined) return cannotServeTheTask(context)
  if (!isKnownReason(dominant.reason)) return cannotServeTheTask(context)
  return AI_ROUTE_REASON_DETAIL[dominant.reason](context)
}

/**
 * The bound on a catalog- or caller-supplied name before it reaches a message somebody reads.
 *
 * NOT `AI_GUARD_METADATA_MAX_CHARS`, and the equal value is a coincidence this constant exists to
 * keep visible. That one bounds what a guard payload carries; this one bounds a sentence, and the
 * day a message gets wider there is no reason for an event payload to follow.
 */
/** A catalog- or caller-supplied name, bounded before it reaches a message somebody reads. */
function clip(value: string): string {
  return clipName(value, AI_MESSAGE_NAME_MAX_CHARS)
}
