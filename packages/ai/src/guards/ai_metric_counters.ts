import type { SatelliteMetricFamily } from '@adonisjs-lasagna/sol/health'
import { snapshotAiGuardCounters } from './ai_guard_audit.js'
import { AI_GUARD_REGISTRY } from './ai_guard_registry.js'
import type { AiGuardId } from './ai_guard_registry.js'
import type { ProviderCircuitSample } from '../egress/provider_circuit.js'
import {
  AI_ANOMALY_METRIC,
  AI_AUDIT_CHAIN_BROKEN_METRIC,
  AI_EMBEDDING_CONTENT_UNDECRYPTABLE_METRIC,
  AI_MEMORY_DEK_UNAVAILABLE_METRIC,
  AI_AUDIT_REPLICATION_LAG_METRIC,
  AI_AUDIT_REPLICATION_MEASURED_METRIC,
  AI_IMAGE_METADATA_STATES,
  aiImageMetadataMetric,
  AI_COMPANION_BUS_OUTCOMES,
  AI_COMPANION_PAYLOAD_OUTCOMES,
  AI_COMPANION_SESSION_OUTCOMES,
  AI_DLP_DETECTORS,
  aiCompanionBusMetric,
  aiCompanionPayloadMetric,
  aiCompanionSessionMetric,
  type AiCompanionSessionOutcome,
  AI_OUTPUT_DLP_METRICS,
  AI_COST_ESTIMATE_CLAMPED_METRIC,
  AI_TOKENS_CLAMPED_METRIC,
  AI_COST_MICROS_METRIC,
  AI_COST_RESERVE_ORPHANED_METRIC,
  AI_COST_SOFT_THRESHOLD_METRIC,
  AI_RESPONSE_UNCACHEABLE_METRIC,
  AI_SEMANTIC_CACHE_HIT_METRIC,
  AI_SEMANTIC_CACHE_MISS_METRIC,
  AI_SEMANTIC_CACHE_NEAR_HIT_METRIC,
  AI_ERRORS_METRIC,
  AI_INJECTION_DETECTED_METRIC,
  AI_INJECTION_DETECTOR_ERROR_METRIC,
  AI_BATCH_ABORTED_METRIC,
  AI_INGESTION_COMPLETED_METRIC,
  AI_BATCH_COMPLETED_METRIC,
  AI_BATCH_FAILED_METRIC,
  AI_BATCH_ITEM_COMPLETED_METRIC,
  AI_BATCH_ITEM_FAILED_METRIC,
  AI_BATCH_ITEM_SKIPPED_METRIC,
  AI_BATCH_SUBMITTED_METRIC,
  AI_INGESTION_FAILED_METRIC,
  AI_INGESTION_SUBMITTED_METRIC,
  AI_INJECTION_STRUCTURAL_METRIC,
  AI_OUTPUT_REDACTED_METRIC,
  AI_PROVIDER_AUTH_REJECTED_METRIC,
  AI_PROVIDER_CIRCUIT_OPEN_METRIC,
  AI_MODEL_SUNSET_ANNOUNCED_METRIC,
  AI_PROVIDER_CIRCUIT_REROUTED_METRIC,
  AI_REQUESTS_METRIC,
  AI_STREAM_DISCONNECTS_METRIC,
  AI_TOKENS_TOTAL_METRIC,
  AI_TOOL_BUDGET_EXHAUSTED_METRIC,
  AI_TOOL_CALLS_METRIC,
  AI_TOOL_DENIALS_METRIC,
  AI_TOOL_ERRORS_METRIC,
} from '../config/constants.js'

/**
 * The AI satellite's process-local Prometheus rail.
 *
 * Every number this package produces was already recorded per tenant, in
 * `backoffice.tenant_custom_metrics`. That is the right home for per-tenant
 * amounts (billing questions, per-customer investigation) and the wrong home for
 * an alert: answering "is the AI gateway healthy right now" meant querying a
 * database, so in practice nobody alerted on it at all.
 *
 * So this module keeps a SECOND, deliberately impoverished copy: the same
 * events, summed across the fleet, with the tenant dimension thrown away on
 * purpose. Labels come from a closed table in this file, never from request
 * input, which is what bounds the cardinality by construction rather than by
 * hoping no host sends a weird value. Per-tenant detail is not exported here and
 * will not be: a scrape must never fan out per tenant.
 *
 * Two of the families are DERIVED at scrape time rather than counted here, from
 * state that already exists: guard rejections come from the Isthmus guard audit,
 * and provider health comes from the circuit's own window. Counting those a
 * second time would give two numbers that disagree after a restart.
 *
 * Bare-safe: the only core import is a type (erased at build), so a unit spec
 * can read the families without booting an app.
 */

/** The satellite name every family here is prefixed with. */
export const AI_METRICS_SATELLITE = 'ai'

/** How a per-tenant metric name maps onto a fleet family and its fixed labels. */
interface FamilyBinding {
  readonly family: string
  readonly labels: Readonly<Record<string, string>>
}

/**
 * The closed name-to-family table. A metric absent from it is simply not
 * exported to Prometheus, which is the safe default: adding a family is a
 * deliberate act with a cardinality question attached, and an unmapped name
 * still reaches `tenant_custom_metrics` exactly as before.
 *
 * `ai_guard_rejections` is deliberately NOT here even though it flows through
 * the same sink: it is derived from the guard audit's own counters below, and
 * binding it in both places would double count it. A spec pins that.
 *
 * Two metrics may share a family ONLY when their label values partition the
 * events. That is a real constraint, not a formality: the spine emits
 * `ai_errors` for EVERY aborted stream and then `ai_stream_disconnects` for the
 * subset that were client hang-ups, so folding the two into one family under a
 * `kind` label would make `sum(rate(ai_errors_total[5m]))` count a disconnect
 * twice and quietly file user hang-ups under "stream failures". Nested signals
 * get their own family, with the subset relationship stated in the help text.
 */
/**
 * The output-DLP bindings, derived from the closed detector vocabulary rather
 * than written out five times. The cardinality question still has a single
 * answer: `AI_DLP_DETECTORS` is a compile-time literal, so `detector` can take
 * exactly five values and adding a sixth means editing the vocabulary, which is
 * the deliberate act the closed table exists to force.
 */
const DLP_BINDINGS: Readonly<Record<string, FamilyBinding>> = Object.fromEntries(
  AI_DLP_DETECTORS.map((detector) => [
    AI_OUTPUT_DLP_METRICS[detector],
    { family: 'ai_output_dlp_total', labels: { detector } },
  ])
)

/**
 * A session outcome and the family it belongs on.
 *
 * The split is the point, and it is not cosmetic. One companion stream emits TWICE
 * into this vocabulary: once when it opens (`opened` or `resumed`) and once when it
 * ends (`delivered`, `expired`, `disconnected` or `unavailable`). Putting all seven on
 * one family would make `sum(rate(ai_companion_sessions_total[5m]))` report twice the
 * session rate, which is the same double count the spine's errors and disconnects are
 * kept apart to avoid. Split, each family's label values genuinely partition its
 * events: an attach either opens, resumes or is refused, and a stream that opened ends
 * exactly one way.
 *
 * A total `Record` over the union rather than two hand-kept arrays, so a member added
 * to the vocabulary is a COMPILE error here instead of a series that quietly lands on
 * whichever family a `map` happened to build.
 */
const SESSION_FAMILY = {
  opened: 'ai_companion_sessions_total',
  resumed: 'ai_companion_sessions_total',
  refused: 'ai_companion_sessions_total',
  delivered: 'ai_companion_session_endings_total',
  expired: 'ai_companion_session_endings_total',
  disconnected: 'ai_companion_session_endings_total',
  unavailable: 'ai_companion_session_endings_total',
  // D2-I3's two, and the compiler is what asked. Both are ENDINGS, so both go on the
  // endings family and the partition the docblock above argues for is preserved: a
  // stream that opened still ends exactly one way, now in six words rather than four.
  // This `satisfies` going red is the whole value of the split being a total `Record`
  // instead of two arrays, and it is the first time it has been collected on.
  revoked: 'ai_companion_session_endings_total',
  unreadable: 'ai_companion_session_endings_total',
} as const satisfies Record<AiCompanionSessionOutcome, string>

/**
 * The companion bindings, derived from the outcome vocabularies the feature already
 * declares rather than written out fourteen times.
 *
 * Each vocabulary is a compile-time literal, so `outcome` can take exactly seven, four
 * and three values, and a fifteenth series can only appear by somebody editing a
 * vocabulary. That is the same cardinality argument the DLP table makes, and it is what
 * lets these carry a label at all: a label whose values come from a closed list in this
 * package is bounded by construction, where one built from request input is a
 * cardinality bomb.
 *
 * Sessions, payloads and the bus stay separate families because they answer different
 * questions and a shared `outcome` label would collide on the word `refused`. A refused
 * SESSION is a desktop that could not open a stream; a refused PAYLOAD is a phone whose
 * upload the gate turned away. Folding them would make one series that means neither.
 */
const COMPANION_BINDINGS: Readonly<Record<string, FamilyBinding>> = Object.fromEntries([
  ...AI_COMPANION_SESSION_OUTCOMES.map((outcome) => [
    aiCompanionSessionMetric(outcome),
    { family: SESSION_FAMILY[outcome], labels: { outcome } },
  ]),
  ...AI_COMPANION_PAYLOAD_OUTCOMES.map((outcome) => [
    aiCompanionPayloadMetric(outcome),
    { family: 'ai_companion_payloads_total', labels: { outcome } },
  ]),
  ...AI_COMPANION_BUS_OUTCOMES.map((outcome) => [
    aiCompanionBusMetric(outcome),
    { family: 'ai_companion_bus_total', labels: { outcome } },
  ]),
])

/**
 * One binding per metadata state, all on one family.
 *
 * K3 (D12-I3). ONE FAMILY WITH THREE LABELS, which is the opposite of the decision R8 took for its
 * three degradation counters and for the same stated reason: a family sum has to be a POPULATION
 * for its ratios to mean anything. These three partition every image this package admits, so
 * `ai_image_metadata_total` sums to the images admitted and `state="present"` over it is a real
 * rate; R8s three shared nothing but a word, which is why they were split.
 */
const METADATA_BINDINGS: Readonly<Record<string, FamilyBinding>> = Object.fromEntries(
  AI_IMAGE_METADATA_STATES.map((state) => [
    aiImageMetadataMetric(state),
    { family: 'ai_image_metadata_total', labels: { state } },
  ])
)

const FAMILY_BINDINGS: Readonly<Record<string, FamilyBinding>> = {
  ...DLP_BINDINGS,
  ...COMPANION_BINDINGS,
  ...METADATA_BINDINGS,
  [AI_REQUESTS_METRIC]: { family: 'ai_requests_total', labels: {} },
  [AI_TOKENS_TOTAL_METRIC]: { family: 'ai_tokens_total', labels: {} },
  [AI_ERRORS_METRIC]: { family: 'ai_errors_total', labels: {} },
  [AI_STREAM_DISCONNECTS_METRIC]: { family: 'ai_stream_disconnects_total', labels: {} },
  [AI_COST_MICROS_METRIC]: { family: 'ai_cost_micros_total', labels: {} },
  [AI_COST_ESTIMATE_CLAMPED_METRIC]: {
    family: 'ai_cost_events_total',
    labels: { event: 'estimate_clamped' },
  },
  // Its own family rather than a fourth `event` on the cost one, because the series over a
  // family are supposed to PARTITION a population and a token clamp is not a cost event: the
  // sum of `ai_cost_events_total` is meant to be cost events and folding a token clamp in
  // would make that sum mean nothing in particular. This also leaves the token rail room for
  // the events wave 7 adds beside it.
  //
  // THE BINDING IS HALF THE COUNTER AND NOT BOOKKEEPING. `countAiMetric` returns silently on
  // an unmapped name, by contract, and nothing in this package holds metric names against this
  // record, so a constant landed without a row here is a counter that is born inert on the
  // fleet rail. That is exactly the state Q9 exists to make impossible for the token clamp,
  // one layer down from where it was written.
  [AI_TOKENS_CLAMPED_METRIC]: {
    family: 'ai_token_events_total',
    labels: { event: 'clamped' },
  },
  [AI_COST_RESERVE_ORPHANED_METRIC]: {
    family: 'ai_cost_events_total',
    labels: { event: 'reserve_orphaned' },
  },
  [AI_COST_SOFT_THRESHOLD_METRIC]: {
    family: 'ai_cost_events_total',
    labels: { event: 'soft_threshold' },
  },
  // Three series over one family because they PARTITION the eligible requests: every
  // shareable request is exactly one of hit, near_hit or miss, so the family's sum is
  // the eligible population and the ratio is a real hit rate. Requests that were never
  // eligible are counted by none of them, deliberately: folding them in would make the
  // rate mostly a measure of how much traffic carries a session.
  //
  // `hit` and `near_hit` are separate series rather than one because they are separate
  // claims about what the customer received. A hit served the answer to this exact ask;
  // a near hit served the answer to a question somebody else worded differently, and
  // watching that series is how an operator finds out their distance ceiling is set too
  // wide before a customer does.
  // R8 (D13-I8). The recording overflow, which was four silent drops and no signal of any kind.
  // A SINGLETON FAMILY ON PURPOSE: the cap is one threshold with one outcome, and there is no
  // second series to partition against, so a label here would be a dimension with one value. What
  // an operator reads off it is whether the 256 KiB ceiling is being hit at all, which is the
  // datum R8's fix order says to gather BEFORE deciding whether the number is right.
  [AI_RESPONSE_UNCACHEABLE_METRIC]: {
    family: 'ai_response_uncacheable_total',
    labels: {},
  },
  [AI_SEMANTIC_CACHE_HIT_METRIC]: {
    family: 'ai_semantic_cache_total',
    labels: { outcome: 'hit' },
  },
  [AI_SEMANTIC_CACHE_NEAR_HIT_METRIC]: {
    family: 'ai_semantic_cache_total',
    labels: { outcome: 'near_hit' },
  },
  [AI_SEMANTIC_CACHE_MISS_METRIC]: {
    family: 'ai_semantic_cache_total',
    labels: { outcome: 'miss' },
  },
  // `attempted`, not `executed`: the executor emits this at the top of `#planOne`,
  // BEFORE the gate chain, so it counts calls the model asked for. The denied and
  // error series below are subsets of it, which the help text states so nobody
  // computes a success rate by dividing by the family's sum.
  [AI_TOOL_CALLS_METRIC]: { family: 'ai_tool_calls_total', labels: { outcome: 'attempted' } },
  [AI_TOOL_ERRORS_METRIC]: { family: 'ai_tool_calls_total', labels: { outcome: 'error' } },
  [AI_TOOL_DENIALS_METRIC]: { family: 'ai_tool_calls_total', labels: { outcome: 'denied' } },
  [AI_TOOL_BUDGET_EXHAUSTED_METRIC]: {
    family: 'ai_tool_calls_total',
    labels: { outcome: 'budget_exhausted' },
  },
  [AI_OUTPUT_REDACTED_METRIC]: { family: 'ai_output_guarded_total', labels: { kind: 'redacted' } },
  [AI_INJECTION_STRUCTURAL_METRIC]: {
    family: 'ai_output_guarded_total',
    labels: { kind: 'injection_structural' },
  },
  [AI_INJECTION_DETECTED_METRIC]: {
    family: 'ai_output_guarded_total',
    labels: { kind: 'injection_detected' },
  },
  [AI_INJECTION_DETECTOR_ERROR_METRIC]: {
    family: 'ai_output_guarded_total',
    labels: { kind: 'injection_detector_error' },
  },
  // ITS OWN FAMILY AND NOT A THIRD `event` ON THE CIRCUIT'S, for the reason this file keeps
  // repeating: the series over a family are supposed to PARTITION a population, and a credential
  // rejection is not a circuit event. Folding it in would make the sum of
  // `ai_provider_circuit_events_total` mean nothing in particular, and the two have different
  // remedies: one is fixed by a key, the other clears on its own.
  [AI_PROVIDER_AUTH_REJECTED_METRIC]: {
    family: 'ai_provider_auth_rejected_total',
    labels: {},
  },
  [AI_PROVIDER_CIRCUIT_OPEN_METRIC]: {
    family: 'ai_provider_circuit_events_total',
    labels: { event: 'refused' },
  },
  [AI_PROVIDER_CIRCUIT_REROUTED_METRIC]: {
    family: 'ai_provider_circuit_events_total',
    labels: { event: 'rerouted' },
  },
  // W8. ITS OWN FAMILY, for the reason this file keeps repeating: the series over a family
  // are supposed to PARTITION a population, and a model announcing its end is not a circuit
  // event or a cost event. It is the LIFECYCLE of a model the host declared, and the family
  // is named for that so the deprecation and the retirement have somewhere to go beside it.
  //
  // The fact it counts is the one `effectiveStatus` hides on purpose: a `sunset` entry dated
  // in the future reads as `active`, which is right for every filter and leaves the window
  // unreadable. It is a counter and a doctor check rather than a guard, because
  // `ai_guard_registry.ts` refused a guard that would cry on every request for as long as
  // the window lasts.
  [AI_MODEL_SUNSET_ANNOUNCED_METRIC]: {
    family: 'ai_model_lifecycle_total',
    labels: { event: 'sunset_announced' },
  },
  // The offload lifecycle, as one family partitioned by outcome. `submitted` counts
  // requests that were queued; `completed` and `failed` count jobs that finished, and
  // they do NOT sum to `submitted` while jobs are in flight, which is the whole
  // reason an operator watches this family: the gap IS the backlog.
  [AI_INGESTION_SUBMITTED_METRIC]: {
    family: 'ai_ingestion_total',
    labels: { outcome: 'submitted' },
  },
  [AI_INGESTION_COMPLETED_METRIC]: {
    family: 'ai_ingestion_total',
    labels: { outcome: 'completed' },
  },
  [AI_INGESTION_FAILED_METRIC]: { family: 'ai_ingestion_total', labels: { outcome: 'failed' } },
  // Batches join the SAME family rather than starting one, because an operator
  // watching ingestion wants one backlog number and not two. The item series are
  // the per-document accounting a batch adds: the three of them partition a
  // finished batch's documents exactly, so they sum to the documents submitted
  // and NOT to `batch_submitted`, which counts batches.
  [AI_BATCH_SUBMITTED_METRIC]: {
    family: 'ai_ingestion_total',
    labels: { outcome: 'batch_submitted' },
  },
  [AI_BATCH_COMPLETED_METRIC]: {
    family: 'ai_ingestion_total',
    labels: { outcome: 'batch_completed' },
  },
  [AI_BATCH_FAILED_METRIC]: { family: 'ai_ingestion_total', labels: { outcome: 'batch_failed' } },
  // D9-I6's third run ending, and it lands in the SAME commit as the emission for the reason this
  // table's own docblock gives one row above: `countAiMetric` returns silently on an unmapped name,
  // so a constant emitted before it is bound here is a counter born inert on the fleet rail while
  // reporting itself as emitted. The three run-level series partition a finished run exactly now,
  // which is what the two of them claimed and could not do: `batch_completed` was emitted for a run
  // that was cancelled before it fetched anything.
  [AI_BATCH_ABORTED_METRIC]: { family: 'ai_ingestion_total', labels: { outcome: 'batch_aborted' } },
  [AI_BATCH_ITEM_COMPLETED_METRIC]: {
    family: 'ai_ingestion_total',
    labels: { outcome: 'batch_item_completed' },
  },
  [AI_BATCH_ITEM_FAILED_METRIC]: {
    family: 'ai_ingestion_total',
    labels: { outcome: 'batch_item_failed' },
  },
  [AI_BATCH_ITEM_SKIPPED_METRIC]: {
    family: 'ai_ingestion_total',
    labels: { outcome: 'batch_item_skipped' },
  },
  [AI_ANOMALY_METRIC]: { family: 'ai_anomaly_total', labels: {} },
  // R8 (D13-I8)'s OWN RAIL FOUND THESE THREE ON ITS FIRST RUN, which is the direction the
  // invariant says nothing in this repository checked: `behavior_ai_metric_families.spec.ts`
  // asserts produced-within-declared and explicitly pins an unmapped name as a supported outcome,
  // so three metrics this package EMITS reached the scrape with no family and no help text, and
  // were missing from every list the docs and the other specs consult.
  //
  // THREE FAMILIES AND NOT ONE `ai_degraded_total` WITH THREE LABELS. A family's sum has to be a
  // population for its ratios to mean anything, and these three share nothing but the word: a
  // broken hash chain is an integrity finding on an append-only trail, an unresolvable DEK is a
  // key-management outage, and an unopenable row is one corrupt or shredded record among many.
  // Folding them would make each rate a function of the other two.
  [AI_AUDIT_CHAIN_BROKEN_METRIC]: { family: 'ai_audit_chain_broken_total', labels: {} },
  [AI_MEMORY_DEK_UNAVAILABLE_METRIC]: { family: 'ai_memory_dek_unavailable_total', labels: {} },
  [AI_EMBEDDING_CONTENT_UNDECRYPTABLE_METRIC]: {
    family: 'ai_embedding_content_undecryptable_total',
    labels: {},
  },
}

/**
 * What a family's ABSENCE from a scrape means, declared per family.
 *
 * K6 (D12-I6). The metric arm of cluster 9's root: the question "is the audit trail replicated
 * off-site?" was never given a carrier, so every reader signalled it by the ABSENCE of a lag
 * number, and absence also meant the read failed. The general half of that is this field, because
 * a help sentence four hundred lines from a reader is not a mechanism: a family added without
 * saying what its absence means does not compile, and NO PHRASE IS PARSED ANYWHERE. The first
 * draft of this invariant keyed on the literal phrase `"ABSENT when"` inside the help text, which
 * a family whose help says "omitted when" or "not emitted if" escapes in silence, and
 * section 4 records it as one of the four mechanisms a rename defeated.
 *
 * FOUR MEMBERS, AND THE FOURTH IS WHAT THE INVARIANT'S THREE COULD NOT SAY about the one family it
 * is about. `12-conformance-and-guards.md` writes
 * `'unwired_only' | 'no_meaning' | 'not_applicable'` and then asks that
 * `ai_audit_replication_lag_seq` be emitted for `'measured'` alone "preserving the documented
 * meaning of its absence". Those two do not fit together: emitted for one of three wired states,
 * the family is absent when nothing is wired AND when a wired destination has no measurement, so
 * its absence is not single-caused and `unwired_only` would be false of it. What makes it decidable
 * is the SIBLING gauge, so that is a member rather than a sentence.
 */
export type MetricAbsenceMeaning =
  /**
   * Absent if and only if the thing reported on is not wired. A reader may alert on absence, and
   * every applicable state emits something.
   */
  | 'unwired_only'
  /**
   * Absence tells a reader nothing. A counter on a path every deployment has starts absent and
   * appears on its first increment, so "no rows" and "nothing has happened yet" are one
   * observation and always were.
   */
  | 'no_meaning'
  /**
   * Absence conflates "the optional block this reports on is not configured" with "configured and
   * idle". Declaring it is what says a reader must read absence as NEITHER.
   */
  | 'not_applicable'
  /**
   * Absence has more than one cause and a sibling family in this same table distinguishes them.
   * The reader is told which sibling in the help text, and nothing parses that: what the member
   * buys is that the author had to choose it over `unwired_only`, which is the claim that would
   * have been false.
   */
  | 'sibling_decides'

/** One family's documentation: the sentence a scrape carries, and what its absence means. */
interface MetricFamilyDoc {
  readonly help: string
  readonly absence: MetricAbsenceMeaning
}

/**
 * Help text and absence meaning per family. A family with no help renders a bare HELP line, which
 * reads as a bug; a family with no `absence` does not compile, which is K6's mechanism.
 *
 * WHAT THIS DOES NOT CLOSE, in the invariant's own words: honest weak mechanism for the general
 * half. The field forces a future family author to WRITE the meaning and does not force their
 * reader's return type to match what they wrote. What it buys is that the two facts are adjacent
 * and typed, so a reviewer compares two declarations rather than a declaration against a prose
 * sentence four hundred lines away. What would close it is a mapped type over this table
 * constraining each family's reader signature by its `absence` member, which is buildable and is
 * not costed here.
 */
const FAMILY_HELP: Readonly<Record<string, MetricFamilyDoc>> = {
  ai_requests_total: {
    help: 'AI chat requests that reached the streaming spine.',
    absence: 'no_meaning',
  },
  ai_tokens_total: {
    help: 'Model tokens settled against a reservation.',
    absence: 'no_meaning',
  },
  ai_errors_total: {
    help: 'AI streams that ended abnormally, for any reason.',
    absence: 'no_meaning',
  },
  ai_stream_disconnects_total: {
    help: 'AI streams the client hung up on. A subset of ai_errors_total, not a separate error.',
    absence: 'no_meaning',
  },
  ai_cost_micros_total: {
    help: 'Currency cost settled, in micros.',
    absence: 'not_applicable',
  },
  ai_cost_events_total: {
    help: 'Cost governor events (clamped estimate, orphaned hold, soft threshold).',
    absence: 'not_applicable',
  },
  ai_token_events_total: {
    help: 'Token rail events. Today one: event="clamped", a settle the engine clamped because the reservation was sized under what the model actually used. The excess was not overspent, it stopped being RECORDED, so a rate of these means a budget that reads healthier than it is.',
    absence: 'no_meaning',
  },
  ai_semantic_cache_total: {
    help: 'Shared-answer cache outcomes over the requests that were ELIGIBLE to be shared. outcome="hit" served a different caller an answer to this exact ask; outcome="near_hit" served one written for a question the distance ceiling judged close enough. Exactly one of the three is incremented per request, so the sum is the population and each ratio is a real rate. With the similarity tier on, a request refused between the two lookups (rate limit, provider selection, the concurrency cap) increments none of them: it was never going to be answered, so it is not a miss.',
    absence: 'not_applicable',
  },
  ai_response_uncacheable_total: {
    help: 'Streamed responses whose recorded bytes passed `AI_IDEMPOTENCY_MAX_BYTES` (256 KiB). The cap dropped FOUR things with no signal of any kind: the idempotency save, the shared cache copy, the semantic-index append and the memory turn. Each drop is deliberate, because reconstructing a partial answer into a session history would fabricate an assistant turn, so this counts the degradation rather than reporting an error. A non-zero rate is the datum for deciding whether 256 KiB is the right number; it is not a failure.',
    absence: 'no_meaning',
  },
  ai_tool_calls_total: {
    help: 'Tool calls by outcome. outcome="attempted" is every call the model asked for; denied, error and budget_exhausted are subsets of it.',
    absence: 'not_applicable',
  },
  ai_output_guarded_total: {
    help: 'Output and injection guard actions by kind.',
    absence: 'not_applicable',
  },
  ai_output_dlp_total: {
    help: 'Built-in output detector matches, by detector. Counts matches, not streams: one answer can carry several. The configured onMatch decides whether a match masked, blocked or only counted, so this family is the same number under all three and the block rate is read from ai_guard_rejections_total{guard="guard.ai_output_dlp_blocked"}.',
    absence: 'not_applicable',
  },
  ai_model_lifecycle_total: {
    help: 'Lifecycle events of the models a host declares in its catalog, by event. `sunset_announced` counts routed requests that landed on a model whose end is announced for a date that has NOT arrived yet, which is the state `effectiveStatus` reports as `active` and which no other signal can see: the window is the point of announcing one, and before this nothing read it. The arrived case is a guard, `guard.ai_model_deprecated`.',
    absence: 'not_applicable',
  },
  ai_provider_auth_rejected_total: {
    help: 'Provider credential rejections (401 or 403) that real traffic met, as opposed to the probe.',
    absence: 'no_meaning',
  },
  ai_provider_circuit_events_total: {
    help: 'Provider circuit refusals and re-routes.',
    absence: 'no_meaning',
  },
  ai_ingestion_total: {
    help: 'Async ingestion offload jobs by outcome. submitted counts enqueued ingests; completed and failed count finished jobs, so submitted minus the other two is the in-flight backlog, not a discrepancy. The batch_ series is the same shape one level up: batch_submitted, batch_completed and batch_failed count BATCHES, while batch_item_completed, batch_item_failed and batch_item_skipped count DOCUMENTS and partition a finished batch exactly. batch_failed means the run stopped early on a shared failure, not that every document failed; the item series says which.',
    absence: 'not_applicable',
  },
  ai_anomaly_total: {
    help: 'Guard-trip velocity anomalies detected.',
    absence: 'no_meaning',
  },
  ai_audit_chain_broken_total: {
    help: 'Chain breaks a scheduled or alerting verify found in the append-only AI audit trail. NOT a rate to watch for trends: one is an integrity finding, and the verify job names which sequence. A non-zero value with no operator action is the state the whole WORM rail exists to prevent.',
    absence: 'not_applicable',
  },
  ai_memory_dek_unavailable_total: {
    help: 'Conversation-memory reads whose per-tenant DEK could not be resolved, which is a KMS or KeyProvider outage or a shredded DEK. Deliberately a separate series from the undecryptable blob, so a key-management outage is not read as a botched rotation. The read degrades to empty memory rather than failing, which is the same posture a store outage has, so this counter is the only signal that a tenant is being served without their history.',
    absence: 'not_applicable',
  },
  ai_embedding_content_undecryptable_total: {
    help: 'Vector-search rows whose sealed content or metadata would not open, because the tenant corpus was shredded or one row is corrupt. The row is dropped from the result set rather than failing the search, consistent with the memory read, so a retrieval that quietly returns fewer matches than it found is visible here and nowhere else.',
    absence: 'not_applicable',
  },
  ai_companion_sessions_total: {
    help: 'Companion desktop attaches that STARTED a stream: opened counts a new session, resumed an existing one. refused counts EVERY attach this controller turned away, which since the refusal exits were unified is all eight of its refusal conditions and not only the per-principal live-stream cap: a missing principal, a handle that did not verify, an expired or unreadable session, an owner mismatch, a malformed handle, the stream cap and an absent APP_KEY. Before that it counted the cap alone, so a deployment refusing one hundred per cent of its attaches read as zero traffic here. The guards still fire where they fired, so ai_guard_rejections_total remains the place to read WHY for the three refusals that trip one. Sums to attaches that started plus attaches refused, which is attaches attempted minus the ones the membership gate turned away before this controller saw them.',
    absence: 'not_applicable',
  },
  ai_companion_session_endings_total: {
    help: 'How companion streams that DID open ended. Deliberately a second family rather than more outcomes on ai_companion_sessions_total, because one stream contributes to both and a single family would report twice the session count. expired means a desktop waited out its session and no phone ever posted.',
    absence: 'not_applicable',
  },
  ai_companion_payloads_total: {
    help: 'Phone handoffs by outcome. accepted and refused partition the handoffs, and that became true rather than nearly true when the refusal exits were unified: refused now also counts a rate-limited handoff and one refused because APP_KEY is absent, both of which used to answer the caller and fall into neither bucket. Neither of those writes an audit row, deliberately, so refused climbing with no matching rows is a bounded or misconfigured deployment and not a lost write. Two refusals are still counted nowhere, both raised before a tenant exists and so having no per-tenant counter to move: a malformed header pair, and a request whose tenant does not resolve. unreadable and tombstoned are subsets of refused that name WHY, so do not add the four together. tombstoned means the write arrived after an erasure had already swept its session, which is the mechanism working rather than a fault. unreadable also fires on the desktop read path, where it means a rolling deploy wrote a record this build cannot open.',
    absence: 'not_applicable',
  },
  ai_companion_bus_total: {
    help: 'What the pub/sub bus reported about itself on THIS pod. lost and reconciled climbing together is a pod whose subscriber detached and is now serving companion sessions by polling, which no doctor check can see: tenant:doctor runs in a CLI process whose bus never subscribed to anything.',
    absence: 'not_applicable',
  },
  ai_guard_rejections_total: {
    help: 'AI guard trips by guard id and severity.',
    absence: 'no_meaning',
  },
  ai_provider_circuits: {
    help: 'Tracked provider circuits by state (process-local).',
    absence: 'no_meaning',
  },
  ai_provider_observations: {
    help: 'Calls retained in each provider circuit window, by kind (process-local).',
    absence: 'no_meaning',
  },
  ai_image_metadata_total: {
    help: 'What an image carried when this package admitted it, by state. The three states PARTITION the images admitted, so the sum is that population and each ratio is a real rate. state="stripped" is an image a reader confirmed carries no EXIF, XMP or IPTC block; state="present" is one that does, which on a deployment with no config.ai.vision.preparer is every phone photograph and is shipped rather than refused, because the deployment made no stripping claim and this package cannot strip for it; state="undecidable" is a format this build has no metadata reader for, which includes every media type a host added to config.ai.vision.signatures itself. A host-PREPARED image carrying metadata never reaches this family at all: it is refused as preparer_returned_metadata and counted on ai_guard_rejections_total.',
    absence: 'not_applicable',
  },
  ai_audit_replication_measured: {
    help: 'Whether a wired off-site replication destination has a measurement behind it on this box. 1 means ai_audit_replication_lag_seq carries real figures; 0 means a destination is wired and this box could not produce one, with state="never_read" for a process that has not read yet and state="read_failed" for a read that threw or answered with something that is not a number. The family is ABSENT when no destination is wired at all, which is the one absence here that has a single cause.',
    absence: 'unwired_only',
  },
  ai_audit_replication_lag_seq: {
    help: 'Audit rows committed but not yet confirmed off-site, emitted ONLY when a figure was actually measured. kind="worst" is the highest lag of any tenant, kind="tenants_behind" is how many have anything unconfirmed, kind="tenants_above_head" is how many have rows a receipt claims are off-site and that are gone from this database. Absence has more than one cause and ai_audit_replication_measured decides between them: that gauge absent means no destination is wired, 0 means one is wired and this box has no measurement, 1 means the figures below are real. The sentence this replaces said absence meant "no replication destination is wired", which was one of four causes the reader folded onto one undefined.',
    absence: 'sibling_decides',
  },
}

/** Counter values keyed by `family` plus its serialized label set. */
const counters = new Map<string, number>()

function labelKey(labels: Readonly<Record<string, string>>): string {
  const entries = Object.entries(labels).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return entries.map(([k, v]) => `${k}=${v}`).join(',')
}

/**
 * Record one per-tenant metric on the fleet counters. Total by contract: an
 * unmapped name, a non-finite value or a negative one is ignored rather than
 * thrown, because this runs on the same line as a per-tenant metric write and a
 * telemetry bookkeeping error must never reach a request.
 */
export function countAiMetric(name: string, value: number): void {
  const binding = FAMILY_BINDINGS[name]
  if (!binding) return
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) return
  const key = `${binding.family}\0${labelKey(binding.labels)}`
  counters.set(key, (counters.get(key) ?? 0) + value)
}

/**
 * The brand that makes an `AiMetricEmitter` unforgeable, and it is NOT exported.
 *
 * N7's mechanism. `AiMetricEmitter` was `(t, n, v) => void`, and in TypeScript `=> void` is not
 * "returns nothing", it is "return value ignored": the ONE signature that makes assigning an async
 * function legal and its rejection silent. So `emitMetric: (t, n, v) => metrics.emitMetric(t, n, v)`
 * typechecked at every wiring site while handing the job a promise nobody would ever attach a catch
 * to, and a thrown job is a RETRIED job, which for a half-finished batch is a money bug.
 *
 * The docblock below used to turn that into a requirement on CALLERS, honoured at exactly one wiring
 * out of twenty-four. A requirement on callers is a control at the consumption site instead of at
 * the seam that owns it, and the brand moves it to the seam once: a plain arrow function is not
 * assignable to a branded function type, so no wiring site can build its own emitter closure and the
 * only route to one is the minter whose body owns the catch. That reaches every site a rename cannot
 * escape, which is why the first design's name-keyed scan was withdrawn: keyed on the literal
 * `metrics.emitMetric(`, a differently named service defeats it textually.
 */
declare const EMITTER_BRAND: unique symbol

/**
 * A metric emitter: synchronous, total, and obtainable only from {@link bridgeAiMetrics}.
 *
 * The brand is a PHANTOM the type carries and nothing assigns, with the single sanctioned `as` in
 * the minter. That is the kernel's own idiom; writing the key into a literal would be a
 * `ReferenceError`, because `declare const` declares a type and no value.
 */
export type AiMetricEmitter = ((tenantId: string, name: string, value: number) => void) & {
  readonly [EMITTER_BRAND]: 'AiMetricEmitter'
}

/**
 * Wrap a per-tenant metric sink so every write also lands on the fleet counters.
 *
 * This is the ONE place the two rails are joined, and since N7 it is also the one place an emitter
 * comes from. Wiring the Prometheus counter at each call site instead would mean every new metric
 * needs remembering twice, and the one that gets forgotten is always the one an operator needed at
 * 3am.
 *
 * **IT COUNTS FIRST AND THEN SWALLOWS THE BACKEND ITSELF**, which is the change. It used to be
 * TRANSPARENT: it counted and then returned whatever the sink returned, promise included, and its
 * docblock argued that callers deliberately write `void Promise.resolve(emit(...)).catch(() => {})`
 * so a metrics-backend failure is swallowed rather than surfacing as an unhandled rejection. That
 * was honoured at one wiring site out of twenty-four. The catch lives here now, so there is no
 * promise at any wiring site to forget, and `<TReturn>` is GONE: the generic is what let a caller
 * receive a promise at all, and keeping it while branding the type would have left the brand
 * describing a function whose return value still mattered.
 *
 * Counting BEFORE the backend call keeps the fleet number correct when the backend is down, which
 * the previous docblock already argued for and which is now a property of this body rather than of
 * each caller's memory.
 *
 * **Fail-open by an explicit policy attached to the seam**, and the load-bearing half is not the
 * request path: a metrics failure must never take a BullMQ worker down, because a thrown job is a
 * retried job and retrying a half-finished batch re-pays for every document that already succeeded.
 *
 * What this does not close: the brand forces a shape and never a behaviour. It forces every site to
 * obtain its emitter here; it does not force this body to keep the `.catch()`, which is what the
 * mutant spec is for.
 */
export function bridgeAiMetrics(
  emit: (tenantId: string, name: string, value: number) => unknown
): AiMetricEmitter {
  const emitter = (tenantId: string, name: string, value: number): void => {
    countAiMetric(name, value)
    try {
      // `void` plus a catch, not an await: this is synchronous by contract and the backend's
      // outcome is nobody's business above this line. A sink that throws synchronously is caught by
      // the try; one that rejects is caught by the `.catch`, and the two are different paths.
      void Promise.resolve(emit(tenantId, name, value)).catch(() => {})
    } catch {
      // Deliberately empty. The alternative is that a metrics backend decides whether a tenant's
      // batch job gets retried.
    }
  }
  return emitter as AiMetricEmitter
}

/** Test seam: forget the fleet counters so a spec asserts absolute values. */
export function __resetAiMetricCounters(): void {
  counters.clear()
}

/** What the families need that this module cannot know on its own. */
export interface AiMetricSources {
  /** The provider circuit's credential-free snapshot. Omitted leaves those families empty. */
  circuits?: () => readonly ProviderCircuitSample[]
  /**
   * Where off-site audit replication STANDS on this box, as a reading rather than as numbers or
   * their absence.
   *
   * K6 (D12-I6). It was `() => AiReplicationLagSample | undefined`, and the `undefined` carried
   * four different facts: no reader was wired, the reader answered nothing, it answered something
   * that was not a number, and it threw. The family's help text assigned absence ONE meaning, so
   * three of the four were reported as the fourth.
   *
   * An omitted reader is `not_configured` and that is deliberate rather than a fallback: the only
   * processes that wire no reader are a CLI and a spec, where nothing is replicating.
   *
   * A SYNCHRONOUS reader on purpose, even though the underlying fact is a database query. A scrape
   * must not wait on Postgres, because a collector that did would make the metrics endpoint fail
   * whenever the thing it reports on is unhealthy, so the provider hands over a cached reading
   * refreshed off the scrape path.
   */
  replication?: () => AiReplicationReading
}

/**
 * Why a WIRED replication destination has no measurement on this box.
 *
 * Two members and not four. `never_read` is a process that has not got round to it, which every
 * process is at its first scrape; `read_failed` is a read that threw or answered with something
 * that is not a number, which are two causes and one fact, because neither produced a figure and
 * an operator acts on both the same way. What is no longer folded in is the two states that are
 * NOT failures: nothing wired, and a figure in hand.
 */
export type AiReplicationUnmeasured = 'never_read' | 'read_failed'

/**
 * What this box can say about off-site audit replication, as three states.
 *
 * NOT named after the compliance rail's carrier and not merged with it, which narrows what K6
 * asked for and the reason is in that carrier's own docblock. `ReplicationReading` in
 * `src/compliance/readings.ts` already exists, is already minted rather than written, and already
 * says that folding "no sink is configured" together with "the read failed" onto its `unlooked`
 * member is D7-I2's row at `ai_compliance_controls.ts:149`, which is still OPEN. So "one carrier
 * read by three readers" is not available to this rail: taking it would be closing another rail's
 * filed location from inside this one. What the two DO share is the source and the arithmetic,
 * `worstReplicationStanding`, `tenantsByStanding` and `unprotectedRows`, which is where the
 * duplication would have been.
 */
export type AiReplicationReading =
  /** No destination is wired, so there is nothing to measure and nothing to report. */
  | { readonly state: 'not_configured' }
  /** A destination is wired and this box has no figure for it. */
  | { readonly state: 'unmeasured'; readonly reason: AiReplicationUnmeasured }
  /** A destination is wired and these are the figures. */
  | {
      readonly state: 'measured'
      /** Worst BEHIND figure across tenants, in `seq` units. Above-head tenants contribute 0. */
      readonly worstLag: number
      /** How many tenants have committed rows not confirmed off-site. */
      readonly laggingTenants: number
      /**
       * How many tenants are ABOVE their surviving head: rows a receipt claims are off-site are
       * gone from this database. Its own series because its own alert is a different alert.
       */
      readonly tenantsAboveHead: number
    }

/**
 * Build the AI satellite's families for one scrape. Called by the collector core
 * registered in `AiProvider.boot()`; safe to call from a spec directly.
 */
export function aiMetricFamilies(sources: AiMetricSources = {}): SatelliteMetricFamily[] {
  const families = new Map<
    string,
    { type: 'counter' | 'gauge'; samples: SatelliteMetricSample[] }
  >()

  for (const [key, value] of counters) {
    const [family, labels] = key.split('\0')
    if (!family) continue
    const bucket = families.get(family) ?? { type: 'counter' as const, samples: [] }
    bucket.samples.push({ labels: parseLabelKey(labels ?? ''), value })
    families.set(family, bucket)
  }

  const guards = guardRejectionSamples()
  if (guards.length > 0) {
    families.set('ai_guard_rejections_total', { type: 'counter', samples: guards })
  }

  const circuits = readCircuits(sources.circuits)
  if (circuits) {
    families.set('ai_provider_circuits', { type: 'gauge', samples: circuits.states })
    families.set('ai_provider_observations', { type: 'gauge', samples: circuits.observations })
  }

  return [
    ...[...families].map(([name, bucket]) => ({
      name,
      type: bucket.type,
      help: aiMetricFamilyHelp(name),
      samples: bucket.samples,
    })),
    // SPREAD RATHER THAN SET, which is what moves the switch out of statement position and is the
    // load-bearing half of this change rather than a tidy-up. See `replicationFamilies`.
    ...replicationFamilies(readReplication(sources.replication)),
  ].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
}

/**
 * The replication families for one reading, total over its three states.
 *
 * ## WHY THIS IS A HELPER WITH AN ANNOTATED RETURN AND NOT A SWITCH WHERE THE EMISSION WAS
 *
 * K6's first draft claimed a fourth `AiReplicationReading` member "fails to typecheck" and rated
 * the mechanism exactly as K4's, which imported K4's rating while leaving K4's CONDITION behind.
 * A switch with no `default:` arm forces only while the enclosing declared return type leaves the
 * new arm no fall-through, and at the site this replaces there was no such type: the replication
 * handling was a side-effecting `families.set(...)` statement inside a function that returns
 * later, where the same switch absorbs a fourth member in silence. Five probe files compiled with
 * this repository's own `tsc` separate the cases and section 4 of
 * `12-conformance-and-guards.md` records them: the statement-position switch is clean with no
 * diagnostic, this form is `TS2366`, and `const exhaustive: never = reading` in a fall-through is
 * `TS2322`. The helper is preferred over that third form only because it needs nothing remembered
 * at the call site.
 *
 * `ai_audit_replication_lag_seq` is emitted for `'measured'` alone, which is what gives its
 * absence a sibling to be decided by. No tenant label on anything, by the same rule as every other
 * family here: a scrape must never fan out per tenant, and the per-tenant breakdown is a
 * `tenant:doctor` question the ai_audit check answers there.
 */
function replicationFamilies(reading: AiReplicationReading): readonly SatelliteMetricFamily[] {
  switch (reading.state) {
    case 'not_configured':
      return []
    case 'unmeasured':
      return [measuredGauge(reading.reason, 0)]
    case 'measured':
      return [
        measuredGauge('measured', 1),
        {
          name: AI_AUDIT_REPLICATION_LAG_METRIC,
          type: 'gauge',
          help: aiMetricFamilyHelp(AI_AUDIT_REPLICATION_LAG_METRIC),
          samples: [
            { labels: { kind: 'worst' }, value: reading.worstLag },
            { labels: { kind: 'tenants_behind' }, value: reading.laggingTenants },
            // A SEPARATE SERIES AND NOT A WIDER MEANING FOR `worst`. An operator alerting on
            // `kind="worst"` is asking "how much is unprotected"; this one answers "how much that
            // WAS protected is gone", and an alert on the second is the one that pages somebody.
            { labels: { kind: 'tenants_above_head' }, value: reading.tenantsAboveHead },
          ],
        },
      ]
  }
}

/** The sibling gauge, one sample, labelled with the reading's own word. */
function measuredGauge(
  state: AiReplicationUnmeasured | 'measured',
  value: number
): SatelliteMetricFamily {
  return {
    name: AI_AUDIT_REPLICATION_MEASURED_METRIC,
    type: 'gauge',
    help: aiMetricFamilyHelp(AI_AUDIT_REPLICATION_MEASURED_METRIC),
    samples: [{ labels: { state }, value }],
  }
}

/** One family's sample list, in the shape core's registry validates. */
type SatelliteMetricSample = SatelliteMetricFamily['samples'][number]

function parseLabelKey(key: string): Record<string, string> {
  if (key === '') return {}
  const labels: Record<string, string> = {}
  for (const pair of key.split(',')) {
    const at = pair.indexOf('=')
    if (at > 0) labels[pair.slice(0, at)] = pair.slice(at + 1)
  }
  return labels
}

/**
 * Guard trips, read from the Isthmus guard audit rather than counted again.
 * Cardinality is bounded by the registry: a guard id that is not registered
 * cannot appear, and the registry is a compile-time constant.
 */
function guardRejectionSamples(): SatelliteMetricSample[] {
  const samples: SatelliteMetricSample[] = []
  try {
    for (const row of snapshotAiGuardCounters().rejected) {
      if (row.value <= 0) continue
      samples.push({
        labels: { guard: row.id, pillar: row.pillar, severity: row.severity },
        value: row.value,
      })
    }
  } catch {
    // A snapshot failure costs this family, never the scrape.
  }
  return samples
}

/**
 * Provider health, aggregated PER PROVIDER, never per credential.
 *
 * The circuit is keyed on the credential and holds up to
 * `MAX_AI_PROVIDER_CIRCUIT_KEYS` of them, so a BYOK fleet has roughly one
 * circuit per tenant. Exporting a sample each would be the tenant fan-out this
 * whole seam exists to prevent, wearing an opaque token as a disguise. The
 * per-credential view lives where it costs nothing: `tenant:doctor` reports each
 * OPEN or half-open circuit by its `ctok_` tag. A closed-but-degrading credential
 * shows up only in the per-provider `slow` count here, which is the honest limit
 * of the trade.
 */
/**
 * The replication reading, defended the same way every other source here is, and the one line K6
 * is filed against.
 *
 * `if (!sample) return undefined` was the whole defect: this function collapsed FOUR facts onto
 * one `undefined`, a reader that was never wired, a reader that answered nothing, one that
 * answered a non-finite number and one that threw, while the family's help text said absence meant
 * a destination was not wired. Each of them is a named state now, chosen at one switch.
 *
 * THE FAIL-OPEN POSTURE IS UNCHANGED AND DELIBERATE, already pinned by
 * `behavior_ai_metric_families.spec.ts`: a throwing reader costs only its own families and never
 * the endpoint, because a metrics endpoint that fails when one gauge could not be computed takes
 * down the operator's view of everything else at the moment they need it. What changes is that the
 * failure has a NAME on the wire instead of being silence.
 *
 * A non-finite figure answers `read_failed` rather than a fourth reason: it is a read that did not
 * produce a number, which is the same fact a throw reports and the same thing an operator does
 * about it.
 */
function readReplication(read: AiMetricSources['replication']): AiReplicationReading {
  if (!read) return { state: 'not_configured' }
  try {
    const reading = read()
    if (reading.state !== 'measured') return reading
    return Number.isFinite(reading.worstLag) &&
      Number.isFinite(reading.laggingTenants) &&
      Number.isFinite(reading.tenantsAboveHead)
      ? reading
      : { state: 'unmeasured', reason: 'read_failed' }
  } catch {
    return { state: 'unmeasured', reason: 'read_failed' }
  }
}

function readCircuits(
  read: AiMetricSources['circuits']
): { states: SatelliteMetricSample[]; observations: SatelliteMetricSample[] } | undefined {
  if (!read) return undefined
  let snapshot: readonly ProviderCircuitSample[]
  try {
    snapshot = read()
  } catch {
    return undefined
  }

  const byState = new Map<string, number>()
  const byKind = new Map<string, number>()
  for (const sample of snapshot) {
    const provider = sample.provider
    bump(byState, `${provider}\0${sample.state}`, 1)
    bump(byKind, `${provider}\0observed`, sample.observations)
    bump(byKind, `${provider}\0failed`, sample.failures)
    bump(byKind, `${provider}\0slow`, sample.slow)
  }

  return {
    states: [...byState].map(([key, value]) => {
      const [provider, state] = key.split('\0')
      return { labels: { provider: provider ?? '', state: state ?? '' }, value }
    }),
    observations: [...byKind].map(([key, value]) => {
      const [provider, kind] = key.split('\0')
      return { labels: { provider: provider ?? '', kind: kind ?? '' }, value }
    }),
  }
}

function bump(map: Map<string, number>, key: string, by: number): void {
  if (!Number.isFinite(by)) return
  map.set(key, (map.get(key) ?? 0) + by)
}

/**
 * Every guard id the registry knows, exported so a spec can assert the derived
 * family covers the registry rather than a hand-kept subset of it.
 */
export function aiGuardIds(): AiGuardId[] {
  return AI_GUARD_REGISTRY.map((entry) => entry.id as AiGuardId)
}

/** Whether a per-tenant metric name reaches Prometheus. Used by specs and the I11 guard. */
export function isBridgedAiMetric(name: string): boolean {
  return Object.prototype.hasOwnProperty.call(FAMILY_BINDINGS, name)
}

/** The families this satellite can ever export, for the docs and the anti-drift spec. */
export function aiMetricFamilyNames(): string[] {
  return Object.keys(FAMILY_HELP).sort()
}

/**
 * The families the BINDING table can produce, which is a different question.
 *
 * `aiMetricFamilyNames` reads the help table, so asking it whether every family has
 * help is circular: a name is on that list precisely because somebody wrote help for
 * it. The drift worth catching runs the other way, a family bound with no help entry,
 * and only the bindings can see it. That family is exported on the next scrape with a
 * bare HELP line and is missing from every list the docs and the specs consult.
 *
 * Derived families (guard rejections, provider circuits, and the two replication ones) are not in
 * the binding table at all, so they are not here either. They are declared directly in
 * `aiMetricFamilies` and in `replicationFamilies`, and the help table is where they get their
 * text.
 */
export function aiBoundFamilyNames(): string[] {
  return [...new Set(Object.values(FAMILY_BINDINGS).map((binding) => binding.family))].sort()
}

/**
 * The help text of one declared family, or `''` for a name that is not one.
 *
 * A reader rather than the table, so a spec can walk every DECLARED family and check
 * it has help. The check inside `aiMetricFamilies` cannot do that: it only sees the
 * families a caller happened to produce, so a family bound with no help renders a bare
 * HELP line in the scrape and no test ever meets it.
 */
export function aiMetricFamilyHelp(name: string): string {
  return FAMILY_HELP[name]?.help ?? ''
}
