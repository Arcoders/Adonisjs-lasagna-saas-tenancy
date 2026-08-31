import { test } from '@japa/runner'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

/**
 * The per-vector coverage matrix the ARCHITECTURE demands
 * (packages/ai/ARCHITECTURE.md, "A per-vector matrix ... ships in the test suite
 * so coverage is auditable"). Each of the 28 threat vectors (the "threat model"
 * section of ARCHITECTURE.md, the numbered table) maps to a RED/behavioral covering spec and,
 * where one applies, a chaos/resilience covering spec. Paths are repo-relative and
 * every non-null one must EXIST on disk, so renaming or deleting a covering spec
 * without updating this matrix is a hard CI failure.
 *
 * MAINTENANCE: this matrix is the single auditable source of "which
 * test covers which vector". When you ADD, RENAME, or DELETE a covering spec, you
 * MUST update the matching row here. The fs-existence assertion below turns a stale
 * path into a red gate on purpose; that is the anti-drift, and it needs the
 * discipline of editing this file alongside the spec change. A `chaosSpec` (or, for
 * a genuinely un-attackable vector, a `redSpec`) may be `null` ONLY with a `reason`
 * that states the honest limit.
 */
interface VectorCoverage {
  /** The vector number, 1..28, matching the ARCHITECTURE threat-model table. */
  vector: number
  /** Short name from the table. */
  name: string
  /** The invariant that enforces it, when one does. */
  invariant?: string
  /** Repo-relative path to the RED/behavioral covering spec, or null with a reason. */
  redSpec: string | null
  /**
   * Repo-relative path(s) to the chaos/resilience covering spec(s), or null with a
   * reason. An ARRAY when more than one fault spec covers the vector: the dedicated
   * `@integration/fault_injection` tier can attach several distinct failures (a
   * provider 429, a socket drop, a malformed SSE) to one streaming vector, so a
   * single string is no longer expressive enough. Every listed path must exist on
   * disk; an empty array is treated like `null` (a coverage gap needing a reason).
   */
  chaosSpec: string | readonly string[] | null
  /** REQUIRED whenever redSpec or chaosSpec is null (or an empty array): the honest-limit note. */
  reason?: string
}

/** Normalize a chaosSpec (single path, array, or null) to a flat list of paths. */
function chaosSpecPaths(chaosSpec: VectorCoverage['chaosSpec']): string[] {
  if (chaosSpec === null) return []
  return Array.isArray(chaosSpec) ? [...chaosSpec] : [chaosSpec as string]
}

/** True when the vector declares no chaos coverage at all (null or an empty array). */
function hasNoChaosCoverage(chaosSpec: VectorCoverage['chaosSpec']): boolean {
  return chaosSpec === null || (Array.isArray(chaosSpec) && chaosSpec.length === 0)
}

const AI = 'packages/ai/tests/@guarantees'
const ARCH = 'packages/ai/tests/@architecture'
const E2E = 'examples/api/tests/@integration/e2e/ai'
const FAULT = 'packages/ai/tests/@integration/fault_injection'

const MATRIX: VectorCoverage[] = [
  {
    vector: 1,
    name: 'Memory injection / persistent contamination',
    invariant: 'I2',
    redSpec: `${AI}/security/unit/security_memory_session_isolation.spec.ts`,
    chaosSpec: [
      `${AI}/isolation/integration/isolation_ai_cross_tenant_fuzz.spec.ts`,
      // The memory read fails open through the real kernel ResilienceService on a Redis outage.
      `${FAULT}/redis_down_request_path_reads_fail_open.spec.ts`,
    ],
  },
  {
    vector: 2,
    name: 'Prompt-size denial of service',
    redSpec: `${AI}/behavior/unit/behavior_chat_controller_preflight_statuses.spec.ts`,
    chaosSpec: `${AI}/resilience/unit/resilience_stream_extension.spec.ts`,
  },
  {
    vector: 3,
    name: 'Embedding injection / index contamination (poisoning)',
    invariant: 'I1',
    redSpec: `${AI}/security/unit/security_vector_store.spec.ts`,
    chaosSpec: `${E2E}/ai_poisoned_rag_no_cross_tenant.spec.ts`,
  },
  {
    vector: 4,
    name: 'BYOK key exploitation',
    invariant: 'I6',
    redSpec: `${AI}/security/unit/security_rate_limit_byok_per_key.spec.ts`,
    chaosSpec: `${AI}/resilience/integration/resilience_rate_limiter_outage_fail_closed.spec.ts`,
  },
  {
    vector: 5,
    name: 'Token / response replay',
    invariant: 'I3',
    redSpec: `${AI}/security/unit/security_idempotency_key_hmac_scoped.spec.ts`,
    chaosSpec: [
      `${AI}/security/integration/security_idempotency_cache_real_redis.spec.ts`,
      // The idempotency lookup fails open to no-replay through the real ResilienceService on a Redis outage.
      `${FAULT}/redis_down_request_path_reads_fail_open.spec.ts`,
    ],
  },
  {
    vector: 6,
    name: 'Audit tampering',
    invariant: 'I5',
    redSpec: `${AI}/security/unit/security_ai_audit_chain_checksum.spec.ts`,
    chaosSpec: `${AI}/security/integration/security_ai_audit_immutability_real_pg.spec.ts`,
  },
  {
    vector: 7,
    name: 'Cross-provider context poisoning',
    invariant: 'I4',
    redSpec: `${AI}/security/unit/security_residency_gate.spec.ts`,
    chaosSpec: `${AI}/resilience/unit/resilience_providers.spec.ts`,
  },
  {
    vector: 8,
    name: 'Streaming exfiltration',
    invariant: 'I4',
    redSpec: `${ARCH}/boundaries/ai_invariant_8_output_bound.spec.ts`,
    chaosSpec: `${AI}/resilience/unit/resilience_chat_client_disconnect_mid_stream.spec.ts`,
  },
  {
    vector: 9,
    name: 'Hallucination "exfiltration"',
    redSpec: `${AI}/security/unit/security_chat_rag_context_integrity.spec.ts`,
    chaosSpec: null,
    reason:
      'Quality control, not isolation. Cross-tenant leakage is 0 by construction (foreign data is never in context, I4); the residual is the model inventing content, which is not a chaos-testable isolation property.',
  },
  {
    vector: 10,
    name: 'Indirect prompt injection via RAG / tool content',
    invariant: 'I4',
    redSpec: `${AI}/security/unit/security_chat_rag_context_integrity.spec.ts`,
    chaosSpec: `${E2E}/ai_poisoned_rag_no_cross_tenant.spec.ts`,
  },
  {
    vector: 11,
    name: 'SSRF via AI-initiated fetch or BYOK endpoint',
    redSpec: `${AI}/behavior/unit/behavior_embedding_ingestion.spec.ts`,
    chaosSpec: `${AI}/behavior/unit/behavior_embedding_ingestion.spec.ts`,
  },
  {
    vector: 12,
    name: 'Tool / agent confused-deputy',
    invariant: 'I7',
    // Tool calling shipped, so this row is no longer a forward contract. The red spec is
    // the gate itself (default-deny registry, per-tool authorization, and the I7
    // re-assert of the AMBIENT scope before `tenancy.run` binds, which is the actual
    // confused-deputy check). The chaos slot is the executor's fault behaviors: a
    // handler that ignores its abort signal, one that throws, and a failing audit
    // sink each degrade without breaking the pump or the scope.
    redSpec: `${AI}/behavior/unit/behavior_tool_gate.spec.ts`,
    chaosSpec: `${AI}/behavior/unit/behavior_tool_executor.spec.ts`,
  },
  {
    vector: 13,
    name: 'Cost amplification / denial-of-wallet',
    invariant: 'I3',
    redSpec: `${AI}/behavior/unit/behavior_ai_budget_posture.spec.ts`,
    chaosSpec: `${AI}/security/integration/security_cost_governor_bites_real_redis.spec.ts`,
  },
  {
    vector: 14,
    name: 'Audit log as a sensitive-data store',
    invariant: 'I5',
    redSpec: `${AI}/security/unit/security_ai_audit_persisted_row_non_pii.spec.ts`,
    chaosSpec: `${AI}/security/integration/security_ai_purge_completeness_real_stores.spec.ts`,
  },
  {
    vector: 15,
    name: 'PII to provider / training',
    redSpec: `${AI}/security/unit/security_residency_gate.spec.ts`,
    chaosSpec: `${ARCH}/boundaries/ai_no_prompt_logging.spec.ts`,
  },
  {
    vector: 16,
    name: 'Embedding sensitivity / inversion',
    invariant: 'I1',
    redSpec: `${AI}/isolation/integration/isolation_vector_store_two_tenant_no_leak.spec.ts`,
    chaosSpec: `${AI}/security/integration/security_ai_purge_completeness_real_stores.spec.ts`,
  },
  {
    vector: 17,
    name: 'Cross-tenant existence disclosure / side channel',
    redSpec: `${AI}/security/unit/security_ai_uniform_error_no_existence_disclosure.spec.ts`,
    chaosSpec: null,
    reason:
      'A uniform 403 across a non-existent vs an unauthorized tenant is a deterministic property (asserted by the red spec, T5), not a fault to inject; timingSafeEqual guards the security-sensitive comparisons.',
  },
  {
    vector: 18,
    name: 'Vector-store resource exhaustion',
    invariant: 'I1',
    redSpec: `${AI}/security/unit/security_embedding_reserve_failclosed.spec.ts`,
    chaosSpec: `${AI}/security/unit/security_vector_store.spec.ts`,
  },
  {
    vector: 19,
    name: 'Spend burned into a dead or stalled provider',
    invariant: 'I9',
    redSpec: `${AI}/security/unit/security_provider_circuit_no_fallback.spec.ts`,
    chaosSpec: `${FAULT}/provider_brownout_trips_circuit.spec.ts`,
  },
  {
    vector: 20,
    name: 'Misrouted connection reaching another tenant embeddings',
    invariant: 'I1',
    redSpec: `${AI}/security/unit/security_embedding_binding_misroute.spec.ts`,
    chaosSpec: `${FAULT}/embedding_connection_misroute.spec.ts`,
  },
  {
    vector: 21,
    name: 'Queued ingestion as a data store and an SSRF bypass',
    invariant: 'I1',
    // The red spec is the closed payload field set, because both halves of this
    // vector are properties of it: no document text (so the queue is not a copy of
    // every ingested document) and no resolved address (so the pin is evaluated when
    // the worker dials, never inherited from submit).
    redSpec: `${AI}/security/unit/security_ingestion_payload_no_document_text.spec.ts`,
    chaosSpec: `${FAULT}/ai_ingestion_queue_down.spec.ts`,
  },
  {
    vector: 22,
    name: 'Audit evidence dies with the box that holds it',
    invariant: 'I5',
    // The red spec is the CHECKPOINT, not the bytes. Replication only means anything
    // while the high-water mark is true, and the way it becomes false is advancing past
    // a batch the sink never confirmed: the next run resumes from that number, so the
    // unsent rows are never looked at again and the gap is invisible to the mechanism
    // that exists to catch gaps.
    redSpec: `${AI}/security/unit/security_audit_replication_failclosed.spec.ts`,
    chaosSpec: `${FAULT}/ai_audit_replication_sink_down.spec.ts`,
  },
  {
    vector: 23,
    name: 'Adversarial instruction printed inside an image',
    invariant: 'I4, I13',
    // Vision admission is the red spec because it is the half that decides whether the
    // picture is looked at by a model at all. The other half, deciding the media type
    // from the leading bytes rather than the file name, is pinned by
    // security_image_admission.spec.ts and is cited from the published table; both are
    // linked there, and this field takes one.
    redSpec: `${AI}/security/unit/security_vision_admission.spec.ts`,
    chaosSpec: null,
    reason:
      'An instruction printed in a picture is a property of content, not a fault. ' +
      'There is no dependency whose failure changes the verdict: nothing in this ' +
      'package reads the pixels, and the control is that obeying the instruction can ' +
      'only produce content (I4), never cross a tenant boundary.',
  },
  {
    vector: 24,
    name: 'An extraction body no detector ever reads',
    invariant: 'I8, I5',
    // The red spec is the CAPABILITY, not the detectors. The exemption is deliberate,
    // so the thing that can silently go wrong is not "the detectors did not run" but
    // "the deployment could not find out which way it was set".
    redSpec: `${AI}/behavior/unit/behavior_extraction_dlp_posture_capability.spec.ts`,
    chaosSpec: null,
    reason:
      'The exemption is a configured posture, not a failure mode. Taking a dependency ' +
      'down does not change which bytes an extraction returns; the mandatory I8 bound ' +
      'runs either way, and it is the bound that has fault coverage.',
  },
  {
    vector: 25,
    name: 'Re-routing after a provider fails, as a residency leak',
    invariant: 'I4, I9',
    redSpec: `${AI}/security/unit/security_provider_circuit_reroute_regated.spec.ts`,
    // The brownout is the precondition, not a detail: a circuit nobody opened never
    // re-routes anything, so the fault that makes this vector reachable is the one
    // that trips the circuit for real.
    chaosSpec: `${FAULT}/provider_brownout_trips_circuit.spec.ts`,
  },
  {
    vector: 26,
    name: 'The reference resolver as an amplifier pointed at the host',
    invariant: 'I13',
    redSpec: `${AI}/behavior/unit/behavior_reference_gate.spec.ts`,
    chaosSpec: null,
    reason:
      'The fault worth injecting here is a host resolver that hangs or throws, and it ' +
      "is the deployment's own function rather than an external service, so it is " +
      'injected inside the red spec. That is also the only place the raced TOTAL ' +
      'deadline is observable: a fault tier that killed a container would prove a ' +
      'timeout fired without proving which one.',
  },
  {
    vector: 27,
    name: "An anonymous write into somebody else's open session",
    invariant: 'I5',
    // The red spec is the ORDER, not the checks. Every check here also exists in a
    // design where it runs too late to matter: a rate limit after the token judgement
    // leaves an alarm an anonymous caller can hold down permanently, and a host hook
    // that runs before the burn hands that same caller a lookup into a database it
    // presented no capability to reach.
    redSpec: `${AI}/security/unit/security_companion_handoff_is_bounded.spec.ts`,
    chaosSpec: [
      // The subscriber leak is the way this feature takes a Redis down, and it is
      // invisible from one request: the count only drifts across many streams.
      `${AI}/resilience/unit/resilience_companion_bus_returns_to_baseline.spec.ts`,
      // A teardown that drops one resource is the same outage arriving slowly.
      `${AI}/resilience/unit/resilience_companion_stream_releases_everything.spec.ts`,
      // The same baseline against the REAL binding, where PUBLISH answering with a
      // receiver count is the server's opinion rather than the bus's own.
      `${AI}/resilience/integration/resilience_companion_bus_real_redis.spec.ts`,
      // And the outage itself: what an unauthenticated caller is told, and whether
      // the pairing token survived to be spent once the backend came back.
      `${FAULT}/companion_redis_down_mid_session.spec.ts`,
    ],
  },
  {
    vector: 28,
    name: "Poisoning the answer a colleague's near-identical question receives",
    // The red spec is the BOUNDS, not a single exploit, because the attack is the
    // feature working as designed: nothing is malformed and no gate is bypassed. What
    // stands between a tenant and it is that every axis of the widening is bounded by
    // the host's own number or by a structural fact, so those are what get asserted.
    redSpec: `${AI}/security/unit/security_semantic_similarity_is_bounded.spec.ts`,
    chaosSpec: `${AI}/resilience/unit/resilience_semantic_index_degrades_to_no_hit.spec.ts`,
  },
]

// The repo root, five levels up from tests/@architecture/docs/.
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const SECURITY_DOC = join(REPO_ROOT, 'docs/guides/satellites/ai-security.md')

function resolveOnDisk(repoRelative: string): boolean {
  return existsSync(join(REPO_ROOT, repoRelative))
}

test.group('architectural docs: AI threat-vector coverage matrix', () => {
  test('the matrix has exactly 28 entries, one per vector 1..28', ({ assert }) => {
    assert.lengthOf(MATRIX, 28)
    const numbers = MATRIX.map((row) => row.vector).sort((a, b) => a - b)
    assert.deepEqual(
      numbers,
      Array.from({ length: 28 }, (_, i) => i + 1),
      'every vector 1..28 must be mapped exactly once'
    )
  })

  test('every mapped covering spec exists on disk', ({ assert }) => {
    const missing: string[] = []
    for (const row of MATRIX) {
      for (const path of [row.redSpec, ...chaosSpecPaths(row.chaosSpec)]) {
        if (path !== null && !resolveOnDisk(path)) {
          missing.push(`vector ${row.vector} (${row.name}) -> ${path}`)
        }
      }
    }
    assert.deepEqual(
      missing,
      [],
      `a mapped covering spec was renamed/deleted without updating the matrix:\n${missing.join('\n')}`
    )
  })

  test('the published table lists exactly the vectors this matrix maps', ({ assert }) => {
    // The link this spec was missing. It pinned the matrix against the specs on
    // disk and never against the page a reader actually gets, so the security
    // guide could (and did) go on citing a count from two waves earlier while
    // every gate stayed green. With this, code and table move together; the prose
    // that quotes the table is held to it by ai_doc_counts_documented.
    const section = readFileSync(SECURITY_DOC, 'utf8').split('\n## The threat model')[1] ?? ''
    const published = [...section.split('\n## ')[0]!.matchAll(/^\| *(\d+) *\|/gm)].map((m) =>
      Number(m[1])
    )
    assert.deepEqual(
      published,
      MATRIX.map((row) => row.vector),
      'the vector table in ai-security.md drifted from the coverage matrix'
    )
  })

  test('a null redSpec or chaosSpec always carries an honest-limit reason', ({ assert }) => {
    const unexplained = MATRIX.filter(
      (row) => (row.redSpec === null || hasNoChaosCoverage(row.chaosSpec)) && !row.reason
    ).map((row) => `vector ${row.vector} (${row.name})`)
    assert.deepEqual(
      unexplained,
      [],
      `a null coverage slot must state why (honest limit):\n${unexplained.join('\n')}`
    )
  })
})
