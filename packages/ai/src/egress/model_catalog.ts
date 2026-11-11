/**
 * Reading the host's model catalog, on a leash, and believing none of it until
 * it has been checked.
 *
 * The seam is a contract ({@link ModelCatalogResolver}) because which models a
 * deployment has is not something a library can know and should never be
 * something a library has to release for. What lives here is the half that
 * cannot be handed over: running somebody else's code inside a request without
 * letting it decide how long the request lasts, and refusing to route on a shape
 * this package cannot read.
 *
 * Everything crossing back over the seam is `unknown`. A resolver is host code
 * and host code has bugs, and this one sits upstream of every decision the
 * router makes: which model gets dialed, what it may be asked for, whether a
 * picture may be sent to it. An entry with no `id` would become a request to the
 * empty string; a duplicated id would make the ranking depend on which copy the
 * comparator happened to reach first, which is the same as saying the routing is
 * not deterministic. So the payload is walked and every entry is admitted or the
 * whole catalog is refused.
 *
 * ## Why the whole catalog, and not the good entries
 *
 * A malformed entry is dropped and named, but a malformed CATALOG refuses.
 * Silently routing on the subset that happened to parse would mean a typo in one
 * row quietly changes which model a tenant is served by, at a different price,
 * with a different residency, and nothing anywhere would say so. Dropping one
 * bad row is a decision an operator should make in their own file, not one this
 * package should make on their behalf inside a request.
 *
 * ## Nothing throws here
 *
 * Every outcome is a verdict. The refusal codes belong to the router, which is
 * the thing that knows whether a caller asked for something a catalog could
 * refuse, and keeping the exceptions in one place is what stops the same refusal
 * from being raised two ways with two statuses. This module is the same shape as
 * the image gate before an extraction had a use for it: verdicts now, a thrower
 * when there is one caller who should.
 */
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AIModelsConfig } from '../config/define_config.js'
import type { AiModelStatus, ModelCatalogEntry } from '../config/model_catalog.js'
import { composeDeadlineSignal, raceDeadline } from '../runtime/host_deadline.js'
import {
  DEFAULT_AI_MODEL_CATALOG_TIMEOUT_MS,
  MAX_AI_MODEL_CATALOG_ENTRIES,
  MAX_AI_MODEL_CATALOG_TIMEOUT_MS,
} from '../config/constants.js'

/**
 * Why a catalog could not be read.
 *
 * Published OPEN, like every other refusal vocabulary this package hands a host,
 * so a reason added in a later version reaches an existing default branch rather
 * than a compile error in somebody's dashboard.
 *
 * The split that matters to whoever is paged: `resolver_*` is the host's own
 * rail failing and answers 503, while `catalog_*` and `entry_*` are a catalog
 * that was read fine and says something this package cannot act on. The first is
 * "the database is down", the second is "somebody edited the file". They are
 * different incidents and they are never merged.
 */
export type ModelCatalogRejectReason =
  | 'resolver_timeout'
  | 'resolver_failed'
  | 'resolver_returned_junk'
  | 'catalog_empty'
  | 'catalog_too_large'
  | 'entry_invalid'
  | 'duplicate_model'
  | (string & {})

/** What came of reading the catalog. A union, so a caller cannot read models off a refusal. */
export type ModelCatalogOutcome =
  | { readonly ok: true; readonly models: readonly ModelCatalogEntry[] }
  | {
      readonly ok: false
      readonly reason: ModelCatalogRejectReason
      readonly detail: string
    }

/** The bounds this module runs under, folded once per request from config. */
export interface ModelCatalogSettings {
  readonly resolverTimeoutMs: number
}

/**
 * Fold the configured bounds, clamping toward strictness.
 *
 * Boot validation refuses an out-of-range value first. This is what holds if it
 * ever does not, and it moves in the same direction, which is the rule every
 * other settings fold in this package follows.
 */
export function resolveModelCatalogSettings(
  models: AIModelsConfig | undefined
): ModelCatalogSettings {
  return {
    resolverTimeoutMs: clamp(
      models?.resolverTimeoutMs,
      DEFAULT_AI_MODEL_CATALOG_TIMEOUT_MS,
      MAX_AI_MODEL_CATALOG_TIMEOUT_MS
    ),
  }
}

function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return fallback
  return Math.min(value, ceiling)
}

/**
 * Ask the host which models this tenant has.
 *
 * The composed deadline is what the resolver is handed and what the wait is
 * raced against, both, because handing it one and racing the other silently
 * turns the timeout half off. A resolver that ignores its signal still cannot
 * hold the request: the race resolves without it.
 */
export async function resolveModelCatalog(options: {
  readonly tenant: TenantModelContract
  readonly models: AIModelsConfig
  readonly settings: ModelCatalogSettings
  readonly signal: AbortSignal
}): Promise<ModelCatalogOutcome> {
  const { tenant, models, settings, signal } = options

  const { signal: deadline, dispose } = composeDeadlineSignal(signal, settings.resolverTimeoutMs)
  try {
    const returned: unknown = await raceDeadline(
      () => Promise.resolve(models.catalog.resolve({ tenant, signal: deadline })),
      deadline,
      'model catalog'
    )
    return admitModelCatalog(returned)
  } catch (error) {
    // A disconnected client reaches this catch through the same rejection as a
    // blown deadline, because the race rejects with one message for both. Telling
    // them apart is the only way an operator is not sent after a resolver that was
    // answering fine, so the caller's own abort is checked first.
    if (signal.aborted) {
      return refuse('resolver_failed', 'the request was aborted while the catalog was being read')
    }
    if (deadline.aborted) {
      return refuse(
        'resolver_timeout',
        `the model catalog did not answer within ${settings.resolverTimeoutMs}ms`
      )
    }
    return refuse('resolver_failed', `the model catalog threw: ${describe(error)}`)
  } finally {
    dispose()
  }
}

/** Every status the router knows how to act on. Anything else is an entry this package cannot read. */
const KNOWN_STATUSES: readonly AiModelStatus[] = ['active', 'preview', 'deprecated', 'sunset']

/** `YYYY-MM-DD`, and a real date rather than a plausible-looking one: `2026-02-31` is not a day. */
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/**
 * Believe nothing that crosses back over the seam.
 *
 * The order is shape, then bound, then entries: a catalog of a million rows is
 * refused before a million rows are walked, and an empty one is refused before
 * either, because "the resolver answered with nothing" and "no model is capable"
 * are answers an operator acts on differently and must never collapse into one.
 *
 * Exported so the conformance suite a host runs against its own resolver checks
 * it with THIS function rather than a second copy of these rules. A conformance
 * suite that agrees with a paraphrase of the validator is a suite that will
 * eventually certify something the router then refuses.
 */
export function admitModelCatalog(returned: unknown): ModelCatalogOutcome {
  if (typeof returned !== 'object' || returned === null) {
    return refuse(
      'resolver_returned_junk',
      'the model catalog resolved with something that is not a ModelCatalog'
    )
  }
  const models = (returned as { models?: unknown }).models
  if (!Array.isArray(models)) {
    return refuse('resolver_returned_junk', 'the model catalog resolved without a models array')
  }
  if (models.length === 0) {
    return refuse(
      'catalog_empty',
      'the model catalog declares no models at all, so nothing could be routed to'
    )
  }
  if (models.length > MAX_AI_MODEL_CATALOG_ENTRIES) {
    return refuse(
      'catalog_too_large',
      `the model catalog declares ${models.length} models, past the ` +
        `${MAX_AI_MODEL_CATALOG_ENTRIES} this package will walk on a request path`
    )
  }

  const admitted: ModelCatalogEntry[] = []
  const seen = new Set<string>()
  for (const [index, candidate] of models.entries()) {
    const outcome = admitEntry(candidate, index)
    if (!outcome.ok) return refuse(outcome.reason, outcome.detail)
    const entry = outcome.entry
    if (seen.has(entry.id)) {
      return refuse(
        'duplicate_model',
        `the model catalog declares "${entry.id}" more than once, and two rows for one id ` +
          `would make which one wins depend on the order they were written in`
      )
    }
    seen.add(entry.id)
    admitted.push(entry)
  }
  return { ok: true, models: admitted }
}

/** One admitted row, or why it was not. Its own union: an entry is not a catalog. */
type EntryOutcome =
  | { readonly ok: true; readonly entry: ModelCatalogEntry }
  | { readonly ok: false; readonly reason: ModelCatalogRejectReason; readonly detail: string }

/** One row, admitted whole or refused whole. Named by index, because a bad row may have no id to name it by. */
function admitEntry(candidate: unknown, index: number): EntryOutcome {
  const at = `the model catalog entry at index ${index}`
  if (typeof candidate !== 'object' || candidate === null) {
    return badEntry(`${at} is not an object`)
  }
  const row = candidate as Partial<ModelCatalogEntry>

  if (!isNonEmptyString(row.id)) {
    return badEntry(`${at} declares no model id`)
  }
  if (!isNonEmptyString(row.provider)) {
    return badEntry(`${at} ("${row.id}") declares no provider`)
  }
  if (!Array.isArray(row.capabilities) || !row.capabilities.every(isNonEmptyString)) {
    return badEntry(
      `${at} ("${row.id}") declares no capabilities array; a model that claims nothing ` +
        `can be routed to for nothing, so an empty list is written [] rather than left out`
    )
  }
  if (typeof row.status !== 'string' || !KNOWN_STATUSES.includes(row.status as AiModelStatus)) {
    return badEntry(
      `${at} ("${row.id}") declares status ${JSON.stringify(row.status)}, which is none of ` +
        `${KNOWN_STATUSES.join(', ')}`
    )
  }
  if (row.statusOn !== undefined && !isCalendarDate(row.statusOn)) {
    return badEntry(
      `${at} ("${row.id}") declares statusOn ${JSON.stringify(row.statusOn)}, which is not a ` +
        `YYYY-MM-DD date`
    )
  }
  for (const key of ['maxInputTokens', 'maxOutputTokens'] as const) {
    const value = row[key]
    if (value !== undefined && (!Number.isInteger(value) || value < 1)) {
      return badEntry(
        `${at} ("${row.id}") declares ${key} ${JSON.stringify(value)}, which is not a positive integer`
      )
    }
  }
  if (
    row.acceptedFormats !== undefined &&
    (!Array.isArray(row.acceptedFormats) || !row.acceptedFormats.every(isNonEmptyString))
  ) {
    return badEntry(
      `${at} ("${row.id}") declares acceptedFormats that are not a list of media types`
    )
  }

  // Rebuilt field by field rather than passed through, so a host object carrying
  // extra keys, a getter or a prototype cannot ride into the router on the back of
  // a row that validated. What the router ranks is what was checked here.
  return {
    ok: true,
    entry: {
      id: row.id,
      provider: row.provider,
      capabilities: [...row.capabilities],
      status: row.status as AiModelStatus,
      ...(row.statusOn !== undefined ? { statusOn: row.statusOn } : {}),
      ...(row.maxInputTokens !== undefined ? { maxInputTokens: row.maxInputTokens } : {}),
      ...(row.maxOutputTokens !== undefined ? { maxOutputTokens: row.maxOutputTokens } : {}),
      ...(row.acceptedFormats !== undefined
        ? { acceptedFormats: row.acceptedFormats.map((format) => format.toLowerCase()) }
        : {}),
    },
  }
}

function badEntry(detail: string): EntryOutcome {
  return { ok: false, reason: 'entry_invalid', detail }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.length > 0
}

/** A date that exists, not merely one shaped like a date. `2026-02-31` parses and is not a day. */
function isCalendarDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return false
  const parsed = new Date(`${value}T00:00:00Z`)
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value
}

/** A thrown value, as one short line. Never the stack, which can carry a path. */
function describe(error: unknown): string {
  if (error instanceof Error) return error.message
  return typeof error === 'string' ? error : 'a non-Error value'
}

function refuse(reason: ModelCatalogRejectReason, detail: string): ModelCatalogOutcome {
  return { ok: false, reason, detail }
}
