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

const FAMILY_BINDINGS: Readonly<Record<string, FamilyBinding>> = {
  ...DLP_BINDINGS,
  ...COMPANION_BINDINGS,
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

/** Help text per family. A family with no help renders a bare HELP line, which reads as a bug. */
const FAMILY_HELP: Readonly<Record<string, string>> = {
  ai_requests_total: 'AI chat requests that reached the streaming spine.',
  ai_tokens_total: 'Model tokens settled against a reservation.',
  ai_errors_total: 'AI streams that ended abnormally, for any reason.',
  ai_stream_disconnects_total:
    'AI streams the client hung up on. A subset of ai_errors_total, not a separate error.',
  ai_cost_micros_total: 'Currency cost settled, in micros.',
  ai_cost_events_total: 'Cost governor events (clamped estimate, orphaned hold, soft threshold).',
  ai_token_events_total:
    'Token rail events. Today one: event="clamped", a settle the engine clamped because the reservation was sized under what the model actually used. The excess was not overspent, it stopped being RECORDED, so a rate of these means a budget that reads healthier than it is.',
  ai_semantic_cache_total:
    'Shared-answer cache outcomes over the requests that were ELIGIBLE to be shared. outcome="hit" served a different caller an answer to this exact ask; outcome="near_hit" served one written for a question the distance ceiling judged close enough. Exactly one of the three is incremented per request, so the sum is the population and each ratio is a real rate. With the similarity tier on, a request refused between the two lookups (rate limit, provider selection, the concurrency cap) increments none of them: it was never going to be answered, so it is not a miss.',
  ai_response_uncacheable_total:
    'Streamed responses whose recorded bytes passed `AI_IDEMPOTENCY_MAX_BYTES` (256 KiB). The cap dropped FOUR things with no signal of any kind: the idempotency save, the shared cache copy, the semantic-index append and the memory turn. Each drop is deliberate, because reconstructing a partial answer into a session history would fabricate an assistant turn, so this counts the degradation rather than reporting an error. A non-zero rate is the datum for deciding whether 256 KiB is the right number; it is not a failure.',
  ai_tool_calls_total:
    'Tool calls by outcome. outcome="attempted" is every call the model asked for; denied, error and budget_exhausted are subsets of it.',
  ai_output_guarded_total: 'Output and injection guard actions by kind.',
  ai_output_dlp_total:
    'Built-in output detector matches, by detector. Counts matches, not streams: one answer can carry several. The configured onMatch decides whether a match masked, blocked or only counted, so this family is the same number under all three and the block rate is read from ai_guard_rejections_total{guard="guard.ai_output_dlp_blocked"}.',
  ai_model_lifecycle_total:
    'Lifecycle events of the models a host declares in its catalog, by event. `sunset_announced` counts routed requests that landed on a model whose end is announced for a date that has NOT arrived yet, which is the state `effectiveStatus` reports as `active` and which no other signal can see: the window is the point of announcing one, and before this nothing read it. The arrived case is a guard, `guard.ai_model_deprecated`.',
  ai_provider_auth_rejected_total:
    'Provider credential rejections (401 or 403) that real traffic met, as opposed to the probe.',
  ai_provider_circuit_events_total: 'Provider circuit refusals and re-routes.',
  ai_ingestion_total:
    'Async ingestion offload jobs by outcome. submitted counts enqueued ingests; completed and failed count finished jobs, so submitted minus the other two is the in-flight backlog, not a discrepancy. The batch_ series is the same shape one level up: batch_submitted, batch_completed and batch_failed count BATCHES, while batch_item_completed, batch_item_failed and batch_item_skipped count DOCUMENTS and partition a finished batch exactly. batch_failed means the run stopped early on a shared failure, not that every document failed; the item series says which.',
  ai_anomaly_total: 'Guard-trip velocity anomalies detected.',
  ai_audit_chain_broken_total:
    'Chain breaks a scheduled or alerting verify found in the append-only AI audit trail. NOT a rate to watch for trends: one is an integrity finding, and the verify job names which sequence. A non-zero value with no operator action is the state the whole WORM rail exists to prevent.',
  ai_memory_dek_unavailable_total:
    'Conversation-memory reads whose per-tenant DEK could not be resolved, which is a KMS or KeyProvider outage or a shredded DEK. Deliberately a separate series from the undecryptable blob, so a key-management outage is not read as a botched rotation. The read degrades to empty memory rather than failing, which is the same posture a store outage has, so this counter is the only signal that a tenant is being served without their history.',
  ai_embedding_content_undecryptable_total:
    'Vector-search rows whose sealed content or metadata would not open, because the tenant corpus was shredded or one row is corrupt. The row is dropped from the result set rather than failing the search, consistent with the memory read, so a retrieval that quietly returns fewer matches than it found is visible here and nowhere else.',
  ai_companion_sessions_total:
    'Companion desktop attaches that STARTED a stream: opened counts a new session, resumed an existing one. refused counts EVERY attach this controller turned away, which since the refusal exits were unified is all eight of its refusal conditions and not only the per-principal live-stream cap: a missing principal, a handle that did not verify, an expired or unreadable session, an owner mismatch, a malformed handle, the stream cap and an absent APP_KEY. Before that it counted the cap alone, so a deployment refusing one hundred per cent of its attaches read as zero traffic here. The guards still fire where they fired, so ai_guard_rejections_total remains the place to read WHY for the three refusals that trip one. Sums to attaches that started plus attaches refused, which is attaches attempted minus the ones the membership gate turned away before this controller saw them.',
  ai_companion_session_endings_total:
    'How companion streams that DID open ended. Deliberately a second family rather than more outcomes on ai_companion_sessions_total, because one stream contributes to both and a single family would report twice the session count. expired means a desktop waited out its session and no phone ever posted.',
  ai_companion_payloads_total:
    'Phone handoffs by outcome. accepted and refused partition the handoffs, and that became true rather than nearly true when the refusal exits were unified: refused now also counts a rate-limited handoff and one refused because APP_KEY is absent, both of which used to answer the caller and fall into neither bucket. Neither of those writes an audit row, deliberately, so refused climbing with no matching rows is a bounded or misconfigured deployment and not a lost write. Two refusals are still counted nowhere, both raised before a tenant exists and so having no per-tenant counter to move: a malformed header pair, and a request whose tenant does not resolve. unreadable and tombstoned are subsets of refused that name WHY, so do not add the four together. tombstoned means the write arrived after an erasure had already swept its session, which is the mechanism working rather than a fault. unreadable also fires on the desktop read path, where it means a rolling deploy wrote a record this build cannot open.',
  ai_companion_bus_total:
    'What the pub/sub bus reported about itself on THIS pod. lost and reconciled climbing together is a pod whose subscriber detached and is now serving companion sessions by polling, which no doctor check can see: tenant:doctor runs in a CLI process whose bus never subscribed to anything.',
  ai_guard_rejections_total: 'AI guard trips by guard id and severity.',
  ai_provider_circuits: 'Tracked provider circuits by state (process-local).',
  ai_provider_observations:
    'Calls retained in each provider circuit window, by kind (process-local).',
  ai_audit_replication_lag_seq:
    'Audit rows committed but not yet confirmed off-site. kind="worst" is the highest lag of any tenant, kind="tenants_behind" is how many have anything unconfirmed. The family is ABSENT when no replication destination is wired, because a zero there would read as "nothing is behind" when nothing is replicated at all.',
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
   * The off-site audit replication lag, already reduced to fleet numbers by the caller.
   * Omitted leaves the family absent, which is the right reading for a deployment that
   * wired no destination: a gauge reading 0 would say "nothing is behind" when the
   * truth is "nothing is replicated at all".
   *
   * A SYNCHRONOUS reader on purpose, even though the underlying fact is a database
   * query. A scrape must not wait on Postgres — a collector that did would make the
   * metrics endpoint fail whenever the thing it is meant to report on is unhealthy — so
   * the provider hands over a cached value refreshed off the scrape path.
   */
  replication?: () => AiReplicationLagSample | undefined
}

/**
 * The fleet-level replication position, with the tenant dimension already discarded.
 *
 * IT CARRIES THREE NUMBERS NOW AND NOT TWO, which is A8 reaching the one consumer that has to be
 * numbers. A gauge cannot carry a union, so the honest shape is one number per FACT rather than one
 * number that tried to carry two: `worstLag` counts committed rows not yet confirmed off-site, which
 * is the ordinary state of any deployment between cron runs, and `tenantsAboveHead` counts tenants
 * whose replication mark is above their surviving chain head, which is either a tamper or an
 * undeclared retention path. Folding the second into the first is what `Math.max(0, ...)` did, and
 * it reported the worse fact as zero.
 */
export interface AiReplicationLagSample {
  /** Worst BEHIND figure across tenants, in `seq` units. Above-head tenants contribute 0 here. */
  readonly worstLag: number
  /** How many tenants have committed rows not confirmed off-site. */
  readonly laggingTenants: number
  /**
   * How many tenants are ABOVE their surviving head: rows a receipt claims are off-site are gone
   * from this database. Its own series because its own alert is a different alert.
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

  const replication = readReplication(sources.replication)
  if (replication) {
    // No tenant label, by the same rule as everything else here: a scrape must never fan
    // out per tenant. The alert an operator wants is "is anything falling behind", which
    // the worst lag answers exactly; the per-tenant breakdown is a `tenant:doctor`
    // question and the ai_audit check answers it there.
    families.set(AI_AUDIT_REPLICATION_LAG_METRIC, {
      type: 'gauge',
      samples: [
        { labels: { kind: 'worst' }, value: replication.worstLag },
        { labels: { kind: 'tenants_behind' }, value: replication.laggingTenants },
        // A SEPARATE SERIES AND NOT A WIDER MEANING FOR `worst`. An operator alerting on
        // `kind="worst"` is asking "how much is unprotected"; this one answers "how much that WAS
        // protected is gone", and an alert on the second is the one that pages somebody.
        { labels: { kind: 'tenants_above_head' }, value: replication.tenantsAboveHead },
      ],
    })
  }

  return [...families]
    .map(([name, bucket]) => ({
      name,
      type: bucket.type,
      help: FAMILY_HELP[name] ?? '',
      samples: bucket.samples,
    }))
    .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))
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
 * The replication position, defended the same way every other source here is: a reader
 * that throws costs its family, never the scrape. A metrics endpoint that fails because
 * one gauge could not be computed takes down the operator's view of everything else at
 * exactly the moment they need it.
 */
function readReplication(read: AiMetricSources['replication']): AiReplicationLagSample | undefined {
  if (!read) return undefined
  try {
    const sample = read()
    if (!sample) return undefined
    return Number.isFinite(sample.worstLag) &&
      Number.isFinite(sample.laggingTenants) &&
      Number.isFinite(sample.tenantsAboveHead)
      ? sample
      : undefined
  } catch {
    return undefined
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
 * Derived families (guard rejections, provider circuits, replication lag) are not in
 * the binding table at all, so they are not here either. They are declared directly in
 * `aiMetricFamilies`, and the help table is where they get their text.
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
  return FAMILY_HELP[name] ?? ''
}
