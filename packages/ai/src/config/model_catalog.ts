/**
 * The host seam that answers "which models does this deployment have, and what
 * can each of them do".
 *
 * It is a contract and not a table because a table shipped in a release is wrong
 * the week after it ships. Vendors publish models continuously, retire them on
 * their own schedule, and price them differently for every negotiated contract
 * and every BYOK deployment. The same argument that keeps the price book in the
 * host keeps this here: adding a model has to be a config change, never a
 * version of this package, or the library becomes the thing standing between an
 * operator and a model that already exists.
 *
 * So the catalog is the host's, this is how it is asked, and a source scan
 * (`check-ai-no-baked-models.mjs`) proves no model name crept into the package
 * to be maintained by us, beyond each provider's own overridable default.
 *
 * ## What an entry has to say, and why each part earns its place
 *
 * Every field here is read by something. A field nobody reads is the same kind
 * of decoration as an error code nobody can receive, and this package refuses
 * both. Capabilities decide whether a model is a candidate for a task at all;
 * the token limits bound what may be asked of it; the accepted formats decide
 * whether a picture may be sent to it; the status and its date decide whether it
 * is still a model anyone should be routed to. Data residency is deliberately
 * NOT here: residency is judged on provider identity by the gate that already
 * exists, and a second region field that nothing consulted would be a claim this
 * package could not keep.
 *
 * ## Fail-closed, in the one direction that matters
 *
 * A resolver that throws, overruns its deadline, or returns a shape this package
 * cannot read leaves nobody knowing what the deployment is allowed to dial. The
 * honest answer to that is a refusal, not a guess and not an empty catalog that
 * would read as "no model is capable". The two are different incidents with
 * different operator actions, and the router keeps them apart.
 */

import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'

/** The contract version this seam is at. A host declares it to opt into the compat check. */
export const MODEL_CATALOG_CONTRACT_VERSION = 1

/**
 * What a model can do, as the host declares it.
 *
 * Published OPEN: the members below are the ones this package can derive from a
 * request on its own (a request carrying pictures needs `vision`, one carrying
 * tools needs `tools`), and everything else is a name the host invents to match
 * its own task declarations. A capability added in a later version therefore
 * reaches a host's default branch rather than a compile error, and a host with a
 * vocabulary of its own never has to wait for us to bless it.
 *
 * The library never interprets these beyond string equality. `reasoning` means
 * whatever this deployment decided it means, consistently, in both halves of its
 * own config.
 */
export type AiModelCapability =
  | 'vision'
  | 'tools'
  | 'jsonMode'
  | 'reasoning'
  | 'longContext'
  | 'embeddings'
  | (string & {})

/**
 * Where a model is in its life.
 *
 * Closed, unlike the capability vocabulary, and the asymmetry is deliberate.
 * Capabilities are the host's own words; these four are decisions this package
 * acts on, and each one has different consequences at the router. A typo in a
 * host's catalog is a compile error here rather than a model that silently stops
 * being a candidate, which is what an open union would have bought.
 *
 * - `active`: routed to normally.
 * - `preview`: reached only when a request names the model itself, because a
 *   preview model changes under you and nobody should land on one by ranking.
 * - `deprecated`: still routed to, and it warns, so the operator learns before
 *   the vendor's date rather than on it.
 * - `sunset`: not a candidate past its date. A request that names one by hand is
 *   told so rather than quietly rerouted, because being moved to a different
 *   model without being told is how a bill and an output both change at once.
 */
export type AiModelStatus = 'active' | 'preview' | 'deprecated' | 'sunset'

/**
 * One tie-break a host may declare, in the order it wants them applied.
 *
 * The router runs four hard filters and then ranks whatever survived. This is the
 * whole ranking vocabulary, and the thing it deliberately does not contain is a
 * weight. The design this was written against scored candidates 0.4 quality, 0.25
 * cost, 0.20 latency, 0.15 preference: those numbers are business policy in the
 * costume of a constant, and a deployment wanting a different trade-off would have
 * been editing library source to get one.
 *
 * Every criterion is free, in the sense that it reads a field the host already
 * wrote and calls nothing. That is why `cost` is not one of them: ranking by price
 * would ask the price book about every candidate on every request, and the answer
 * is one the host already holds, since it wrote both the price book and the order
 * of this catalog.
 *
 * Each bullet below is the published account of what a configured order will do, and it is
 * the SAME STRING the router carries as data: `ROUTE_CRITERIA[name].description`, held against
 * this prose in both directions by `contracts_ai_route_criteria_documented.spec.ts`. A sentence
 * here that no criterion carries is red, and a criterion whose sentence is not here is red too.
 *
 * - `preference`: the order the entries appear in, which is always applied last as well,
 *   whatever the host declared, so the result is a total order rather than whatever the
 *   engine’s sort happens to do with a tie.
 * - `status`: active before deprecated, on the EFFECTIVE status rather than the declared one.
 * - `context`: larger declared context window first, and an entry declaring none sorts LAST
 *   rather than neutral, because neutral is not a transitive ordering.
 * - `capabilities`: fewer declared capabilities first, which is the least capable model that
 *   still cleared every filter: the only price-shaped preference available without asking the
 *   price book, and opt-in, which is the difference between a criterion and a weight.
 *
 * THE `context` BULLET SAID THE OPPOSITE OF WHAT THE CODE DOES, from the day the implementation
 * was repaired until W6. It promised a host that an undeclared window is "neutral, never last",
 * while the router had already been changed to sort undeclared last and its own docblock argued,
 * at length, that neutral is intransitive and had produced an 8k model outranking a 200k one.
 * So the one criterion whose behaviour had been fixed was the one the published prose was wrong
 * about, in the direction a host would plan around. That is why the descriptions are data now:
 * prose and code cannot drift when there is one string.
 *
 * Open, so a criterion added in a later version reaches a host’s default branch. {@link
 * AI_ROUTE_CRITERIA} is the closed twin, and it is what the router’s table is keyed on: a
 * `Record` over this type would degenerate to an index signature and make its own totality
 * vacuous.
 */
export type AiRouteCriterion = 'preference' | 'status' | 'context' | 'capabilities' | (string & {})

/**
 * Every numeric bound a catalog row may declare.
 *
 * W7 of `05-egress.md`. The defect this closes is one of the two R shapes this whole rebuild
 * is named after: `maxOutputTokens` was documented, validated at admission as a positive
 * integer, carried on the admitted row, and then read by nobody on the way to the wire. "A
 * request asking for more is bounded to it" was a sentence in a docblock with no code behind
 * it, so a tenant routed to a 4k model under a 32k ask reserved and dialled for 32k.
 *
 * A CLOSED TUPLE, so {@link BOUND_CONSUMERS} can be a total `Record` over it, and
 * `check-ai-catalog-bound-consumers.mjs` holds the tuple against the optional NUMERIC fields of
 * {@link ModelCatalogEntry} in both directions. A bound added to the row type is therefore a
 * red build until somebody says where it is applied.
 *
 * **THIS IS AN HONEST WEAK MECHANISM AND W7 WILL NOT PRETEND OTHERWISE.** A future field can
 * still be validated and never read: what the table buys is that the DETECTION corpus is
 * generated rather than hand-kept, which is strictly better than the withdrawn version that
 * parsed TSDoc prose for a phrase and would have missed a bound documented in other words.
 */
export const CATALOG_DECLARED_BOUNDS = ['maxInputTokens', 'maxOutputTokens'] as const

/** One bound of {@link CATALOG_DECLARED_BOUNDS}. */
export type CatalogDeclaredBound = (typeof CATALOG_DECLARED_BOUNDS)[number]

/**
 * Where each declared bound is applied, and what applies it.
 *
 * The file and the symbol are both named because a file is not an answer: `model_router.ts`
 * applies plenty of things. A spec asserts each named file contains its named symbol, so a
 * rename that moves the consumer without moving the row is red.
 *
 * `maxInputTokens` is applied by the router’s `context` criterion, which is a RANKING and not a
 * filter, and that is the honest statement of it: the field’s own docblock promises only that
 * an ABSENT window is not filtered on, so nothing here claims a request is refused for
 * exceeding a declared one. W6 carries that half in the criterion’s published description.
 */
export const BOUND_CONSUMERS: Readonly<
  Record<CatalogDeclaredBound, { readonly file: string; readonly symbol: string }>
> = Object.freeze({
  maxInputTokens: {
    file: 'packages/ai/src/egress/model_router.ts',
    symbol: 'contextKey',
  },
  maxOutputTokens: {
    file: 'packages/ai/src/config/model_catalog.ts',
    symbol: 'clampToModelBound',
  },
})

/**
 * The chosen model's own output ceiling, applied to a worst case the deployment already clamped.
 *
 * W7 names this function in {@link BOUND_CONSUMERS}, which is what ties a declared bound to the
 * code that applies it: a spec asserts the named file contains the named symbol, so moving this
 * without moving the row is red. It lives HERE, beside the tuple that declares the bound, rather
 * than in either controller that calls it, because `AI_MODULE_GRAPH` admits no edge between the
 * chat rail and the extraction rail and both of them import `config/`. Declaration and
 * application in one file is also the arrangement that makes the row readable.
 *
 * It can only LOWER. An absent bound is a row that declared none, or a selection that came from
 * the provider registry rather than a catalog row, and in both cases there is nothing to apply: a
 * bound nobody stated is not one this package invents, which is the same rule the router's
 * `context` criterion follows about the input window.
 */
export function clampToModelBound(worstCase: number, declared: number | undefined): number {
  return declared === undefined ? worstCase : Math.min(worstCase, declared)
}

/** The criteria this version implements. Boot validates a declared order against it. */
export const AI_ROUTE_CRITERIA = ['preference', 'status', 'context', 'capabilities'] as const

/** One model, as this deployment declares it. */
export interface ModelCatalogEntry {
  /** The model id exactly as it goes on the wire. This is the string a request names. */
  readonly id: string
  /** Which registered provider dials it. Matched against the provider allow-list. */
  readonly provider: string
  /**
   * What this model can do. A task's requirements are satisfied by string
   * equality against this list and nothing else, so a host's two halves have to
   * agree with each other rather than with us.
   */
  readonly capabilities: readonly AiModelCapability[]
  /**
   * The context window, in tokens. Absent means the host is not declaring one,
   * and the router will not filter on it: a bound nobody stated is not a bound
   * this package gets to invent.
   */
  readonly maxInputTokens?: number
  /** The most output tokens this model will produce. A request asking for more is bounded to it. */
  readonly maxOutputTokens?: number
  /**
   * The media types this model accepts as image input, as the host read them off
   * the vendor's page. This is the answer §5H moved out of the library: which
   * formats exist grows with the market, and a table of them in a release is a
   * table that is wrong later. A model with no list accepts whatever the image
   * gate's own signature table admits.
   */
  readonly acceptedFormats?: readonly string[]
  /** Where this model is in its life. See {@link AiModelStatus}. */
  readonly status: AiModelStatus
  /**
   * The date the declared status takes effect, as `YYYY-MM-DD`.
   *
   * A `sunset` entry dated in the future is still a candidate until that date,
   * which is the whole point of announcing one: an operator gets a window, and a
   * guard counts down through it, instead of a model disappearing on the morning
   * the vendor turns it off. Absent means the status is in effect now.
   */
  readonly statusOn?: string
}

/**
 * What the resolver hands back.
 *
 * An object rather than a bare array so the payload can grow a field in five
 * years without every host rewriting a return statement, the same reason every
 * request in this package is a named-options bag.
 */
export interface ModelCatalog {
  readonly models: readonly ModelCatalogEntry[]
}

/** What the resolver is asked. A named-options object, so a field can be added later. */
export interface ModelCatalogRequest {
  /**
   * Who the catalog is for. It is per tenant on purpose: a deployment may serve
   * one tenant's models from a constant and another's from a table that tenant
   * edits, and neither of those is this package's business.
   */
  readonly tenant: TenantModelContract
  /**
   * The composed abort. It fires on the resolver deadline and on client
   * disconnect, and an implementation that queries a database must pass it down:
   * a catalog lookup still running after the request is gone is a connection
   * held for nobody.
   */
  readonly signal: AbortSignal
}

/**
 * The seam itself. Versioned and run with a deadline, like every host callback
 * this package executes, so a catalog that hangs fails the request rather than
 * holding it open for as long as the host's own database will wait.
 */
export interface ModelCatalogResolver {
  /**
   * The contract version this resolver was built against. Absent registers with
   * a one-time "unversioned" warning, never a failure; a version newer than the
   * satellite implements aborts the boot, because starting while reading half a
   * seam is worse than not starting.
   */
  readonly contractVersion?: number | undefined
  resolve(request: ModelCatalogRequest): Promise<ModelCatalog> | ModelCatalog
}
