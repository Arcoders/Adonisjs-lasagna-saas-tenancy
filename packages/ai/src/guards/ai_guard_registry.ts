import type {
  IsthmusEvidence,
  IsthmusFailMode,
  IsthmusPhase,
  IsthmusSeverity,
} from '@adonisjs-lasagna/sol/types'

/**
 * The satellite guard registry: the single source of truth for every named
 * fail-closed guard in the AI package, mirroring the kernel's
 * `ISTHMUS_REGISTRY` discipline (see packages/core/src/isthmus/registry.ts).
 *
 * The kernel registry is closed to satellites by design (its id union derives
 * from its own literal array and its CI gate scans core only), so the satellite
 * keeps its own registry and dispatches the kernel's PUBLIC
 * `IsthmusGuardTripped` event class, whose payload `id`/`event` are plain
 * strings precisely so hosts can subscribe once without knowing every guard.
 * The `ai_` class segment in ids and event names makes collision with kernel
 * entries structurally impossible while staying inside the documented
 * `isthmus:<pillar>:<class>:<outcome>` taxonomy.
 *
 * Thinness discipline, inherited from the kernel: an entry exists only for a
 * guard that exists in source and refuses input, with real evidence. Sites
 * that are deliberately NOT entries:
 *
 * - `byok_endpoint_blocked` (base_provider.ts): a wrapper around the kernel's
 *   SSRF pin. The refusal happens (and emits) inside the kernel's safe_fetch
 *   guard; a satellite entry would double-count one rejection.
 * - `AIProviderRegistry.use()/active()` and the `forTenant`
 *   selected-but-not-registered branch: availability and API-misuse errors,
 *   not refusals of untrusted input.
 * - `assertNever`: a compile-time exhaustiveness backstop, unreachable by
 *   construction.
 */

/** ISO calendar date, e.g. '2026-07-02'. */
type IsoDate = `${number}-${number}-${number}`

/**
 * What a guard's `metadata.reason` may say, declared on the entry.
 *
 * B5 of `13-config-boot.md`. A reason was free-form metadata: nothing enumerated one, nothing
 * compared one against its guard, and the only assertion on a reason anywhere in the suite was a
 * 64-character length bound. So `operation_skiped` was a reason, and so was a reason belonging to
 * a different guard.
 *
 * ## FOUR MEMBERS, AND THE DOCUMENT ASKED FOR A TUPLE
 *
 * B5's statement is that every entry declares a required `reasons` TUPLE and `emitAiGuardEvent`
 * narrows against it. Derived from the tree with the TypeScript checker over all 102
 * `emitAiGuardEvent(` call sites, that is impossible for 47 of the 63 ids, and the three ways it is
 * impossible are what these members are:
 *
 * - **39 ids pass no reason at all.** A tuple for them would be empty, and an empty tuple inside
 *   the `closed` arm would be a vocabulary and an absence wearing one representation, which is the
 *   R6 shape this bundle is named after. {@link AiGuardNoReason} is the absence REGISTERED, and it
 *   is the strongest arm rather than the weakest: it narrows `reason` to `never`, so a guard
 *   declared this way cannot grow a reason without somebody widening this field first.
 * - **6 ids take their words from a type that already owns them**, `ActionRefusalReason`,
 *   `AiUnpricedReason`, `AIImageRejectCode` and three more. Restating those words here would be two
 *   peer tables offered as a free choice, which is R14's own root. {@link AiGuardDerivedReason}
 *   names the owner instead and declines to narrow, which is this field's weak half and is declared
 *   as one.
 * - **3 ids carry prose an operator reads**, not vocabulary: a validator's whole message, an
 *   obligation's own text, and a residency refusal that interpolates a host-authored obligation id
 *   (`policy:${obligationId}:${reason}` at `egress/residency_gate.ts`). A closed tuple there would
 *   be a lie with a type on it.
 *
 * The narrowing therefore bites on 16 ids by their words and 38 by their silence, 54 of 64, and the
 * other ten say in their own row why not. That split is measured, not estimated: re-derive it with
 * the checker over `emitAiGuardEvent(` and ask for each `reason` expression's type, never the
 * object literal's, because `metadata` is contextually typed by
 * `Record<string, string | number | boolean | null>` and asking the object widens every fresh
 * literal to `string`. That reading reported 20 closed vocabularies as open and cost a run.
 */
export type AiGuardReasons =
  | AiGuardClosedReasons
  | AiGuardDerivedReason
  | AiGuardFreeReason
  | AiGuardNoReason

/**
 * This registry is the only enumeration of these words, so it is the one that narrows.
 *
 * Non-empty by construction: `readonly [string, ...string[]]`. An empty list belongs in
 * {@link AiGuardNoReason}, and admitting one here would put a real vocabulary and "there are none"
 * in the same arm.
 */
export interface AiGuardClosedReasons {
  readonly kind: 'closed'
  readonly words: readonly [string, ...string[]]
}

/**
 * Another type owns this vocabulary, and the registry names the owner rather than copying it.
 *
 * `from` is PROSE and this arm does not narrow, which is the honest statement: what it buys is that
 * the owner is written down beside the guard instead of being discoverable only by reading the emit
 * site, and that nobody is invited to maintain a second copy of six closed unions.
 */
export interface AiGuardDerivedReason {
  readonly kind: 'derived'
  /** The type that enumerates the words, by name. */
  readonly from: string
  readonly why: string
}

/** The reason is text somebody reads, not a word something matches. Does not narrow. */
export interface AiGuardFreeReason {
  readonly kind: 'free'
  readonly why: string
}

/** This guard's payload carries no reason. Narrows `reason` to `never`. */
export interface AiGuardNoReason {
  readonly kind: 'none'
}

interface AiGuardRegistryEntryShape {
  /** Stable id, `guard.ai_<name>`. This is what call sites pass to emitAiGuardEvent. */
  readonly id: `guard.ai_${string}`
  /** Every AI guard gates (rejects); the satellite has no seal or audit pillar entries. */
  readonly pillar: 'guard'
  /** Short bug-class tag for dashboards and triage. */
  readonly bugClass: string
  readonly failMode: IsthmusFailMode
  /** 'config' = trips at boot/registration and aborts the deploy; 'runtime' = per request. */
  readonly phase: IsthmusPhase
  /**
   * The isthmus event a trip dispatches.
   *
   * THE VERB IS A TWO-MEMBER UNION AND WAS `rejected` ALONE UNTIL G4. Fifty-three of the
   * fifty-four rows here reject something, which is why the first version of this type
   * asserted it, and the line above still says "every AI guard gates (rejects)" for the
   * `pillar` field because that remains true: every row is a `guard` row. What was not
   * true is the verb. `guard.ai_advisory_would_refuse` RECORDS what an advisory
   * obligation would have refused and denies nothing, and naming its event `:rejected`
   * would have put a false word in an operator's event stream to satisfy a template.
   *
   * The kernel already admits this shape and this package's local narrowing did not:
   * sol types `IsthmusGuardTrippedPayload.event` as a plain `string`, and
   * `IsthmusFailMode`'s own docblock defines `'open'` as a guard that "degrades/records"
   * rather than rejects. So the widening brings this type back in line with the
   * vocabulary it narrows instead of inventing one. A third verb is a decision somebody
   * takes here, which is the point of spelling the union out rather than relaxing it to
   * `${string}`.
   */
  readonly event: `isthmus:guard:ai_${string}:${'rejected' | 'rehearsed'}`
  readonly severity: IsthmusSeverity
  /**
   * How a trip reaches the outside world. Omit it (the default, `'broadcast'`) for a
   * guard that fires rarely and whose event a host may want in real time.
   *
   * Set `'count-only'` for a guard an unauthenticated caller can trip at will. The
   * trip is still fully recorded, because the counters and the per-tenant metric sit
   * ahead of the limiter in the shared emit machinery, but it never broadcasts. That
   * matters because the dispatch budget is shared PER SEVERITY across the whole
   * satellite: without this, somebody hammering one open endpoint would exhaust the
   * high-severity window and silence the other sixteen high guards for every tenant
   * on the pod. The kernel's emit path reads this field already, so classifying a
   * guard here is the whole fix and no call site can forget it.
   */
  readonly dispatchPolicy?: 'broadcast' | 'count-only'
  /**
   * What this guard's `metadata.reason` may say. REQUIRED, so a new entry cannot be added
   * without somebody deciding. See {@link AiGuardReasons} for why it has four members and not
   * the tuple B5 asked for.
   */
  readonly reasons: AiGuardReasons
  /** Required, non-empty: why this guard exists. */
  readonly evidence: IsthmusEvidence
  /** Path of the module containing the throw site(s), relative to packages/ai/. */
  readonly guardFile: string
  readonly reviewed: IsoDate
  /** Drives the 6-month review, matching the kernel registry's cadence. */
  readonly nextReview: IsoDate
}

export const AI_GUARD_REGISTRY = [
  {
    id: 'guard.ai_provider_allowlist',
    pillar: 'guard',
    bugClass: 'capability-exposure',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_provider:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'G12 default-deny: a provider resolved outside the tenant allow-list is config drift or a capability probe; adding a provider must never auto-expose it',
    },
    guardFile: 'src/egress/tenant_provider_selection.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_model_allowlist',
    pillar: 'guard',
    bugClass: 'capability-exposure',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_model:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'G12 model scope: a request naming a model outside the per-provider allow-list is the same default-deny class as the provider gate, one level down',
    },
    guardFile: 'src/egress/providers/model_allowlist.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_route_mount',
    pillar: 'guard',
    bugClass: 'unguarded-mount',
    failMode: 'closed',
    phase: 'config',
    event: 'isthmus:guard:ai_route_mount:rejected',
    severity: 'high',
    reasons: {
      kind: 'closed',
      words: [
        'middleware_missing',
        'middleware_invalid',
        'config_missing',
        'no_membership_gate',
        'review_without_audit',
        'review_without_app_key',
        'companion_middleware_missing',
        'companion_middleware_invalid',
        'companion_no_gate',
        'operations_not_a_list',
        'operations_empty',
        'operations_unknown',
        'operations_none_registered',
      ],
    },
    evidence: {
      kind: 'invariant',
      ref: 'G4: an AI mount without a middleware chain or membership gate exposes tenant-scoped, cost-bearing routes; the kernel gate only warns, which is too weak for AI, so the mount is default-deny',
    },
    guardFile: 'src/boot/mount_gate.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_route_mount_incomplete',
    pillar: 'guard',
    bugClass: 'unguarded-mount',
    // ITS OWN ENTRY AND NOT A REASON ON `guard.ai_route_mount`, which is B5's argument and holds:
    // that guard is `failMode: 'closed'` at `severity: 'high'`, which is the right posture for a
    // mount that refuses and the wrong one for a notice. An operator paging on a high closed
    // route-mount trip would be paged for a deliberately switched-off feature.
    failMode: 'open',
    phase: 'config',
    // `:rejected` UNDER `failMode: 'open'`, which is this registry's established pair rather than
    // a third verb. Eight entries already read that way, `guard.ai_tool_confirmation_dropped` and
    // `guard.ai_derivation_trace_dropped` among them, and it is the same shape: something specific
    // was refused and the flow DEGRADED rather than stopped. What was rejected here is the
    // operation's registration, which the host asked for and did not get. `rehearsed` is the other
    // open verb and it means "what WOULD have happened", which is false of a skip that did.
    event: 'isthmus:guard:ai_route_mount_incomplete:rejected',
    // `warn` AND NOT THE `medium` B5 SPECIFIES, because `IsthmusSeverity` is the kernel's closed
    // four, `critical | high | warn | info`, and `medium` is not a word in it. The compiler said
    // so; it is the same correction `guard.ai_advisory_would_refuse` made when `low` turned out
    // not to exist either. `warn` is what B5's argument asks for: the deployment comes up and
    // serves everything else, so the harm is a pile of 404s on one operation rather than an
    // exposure, and it is not `info` because somebody wrote that operation down and is not
    // getting it.
    severity: 'warn',
    reasons: { kind: 'closed', words: ['operation_skipped'] },
    evidence: {
      kind: 'invariant',
      ref: "B5 of 13-config-boot.md: `multitenancyAiRoutes` registered a group with zero routes, in silence, when the only named operation was condition-gated off, and the reason there was no diagnostic is not an omitted logger.warn. The mount table was `Record<AiRouteOperation, () => void>`, so a closure that registered nothing could not report it, and `resolveAiRouteOperations` returned a bare Set, so the walk could not tell an operation the host NAMED from one it got by default. Both halves had to become values before a warning could be honest: the diagnostic fires only for an operation in `named`, because warning on a defaulted skip would fire at every deployment that never passed `operations` about a feature it never asked for, which is B5's own null mutant. The zero-route end state is the other half and it REFUSES rather than warning, on `guard.ai_route_mount`, matching the refusal resolveAiRouteOperations already writes for an empty list",
    },
    guardFile: 'src/boot/mount_gate.ts',
    reviewed: '2026-11-24',
    nextReview: '2027-05-24',
  },
  {
    id: 'guard.ai_access',
    pillar: 'guard',
    bugClass: 'missing-authorization',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_access:rejected',
    severity: 'warn',
    reasons: {
      kind: 'closed',
      words: [
        'no_tenant',
        'no_gate',
        'hook_error',
        'denied',
        'audit_no_gate',
        'audit_hook_error',
        'audit_denied',
      ],
    },
    evidence: {
      kind: 'invariant',
      ref: 'the gateway sequence authorizes FIRST so a denied caller spends nothing (G4); severity warn because membership denials are normal operations, not presumptive intrusion',
    },
    guardFile: 'src/access/access_gate.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_idempotency_key',
    pillar: 'guard',
    bugClass: 'cache-poisoning-surface',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_idempotency:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: 'the Idempotency-Key header is the only client-supplied input to the replay-cache key derivation (G7); an unbounded or non-printable key must be a 400, never MAC input',
    },
    guardFile: 'src/async/idempotency.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_idempotency_conflict',
    pillar: 'guard',
    bugClass: 'silent-wrong-answer',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_idempotency_conflict:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'Wave 6 request integrity: one Idempotency-Key presented for two different operations. Before this guard the entry key MACed only the scope, so key reuse with a changed prompt silently replayed the first answer with no error, no metric and nothing to alert on, which is indistinguishable from working. Refusing 422 makes the violation observable; folding the operation into the KEY instead would have dissolved it into a cache miss. Severity warn because a client whose retry layer reuses one key across different asks trips this in ordinary operation and it is watched by rate',
    },
    guardFile: 'src/async/idempotency.ts',
    reviewed: '2026-07-25',
    nextReview: '2027-01-25',
  },
  {
    id: 'guard.ai_provider_credential_rejected',
    pillar: 'guard',
    bugClass: 'silent-degradation',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_provider_credential:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref:
        "05-egress.md's W2: a provider answered 401 or 403, so the endpoint is there and the " +
        'credential is not accepted. It is emitted from `classifyEgressFailure`, which is the ' +
        'only function that turns a status into a code, so a classification cannot happen ' +
        'without the signal: the alternative was an emission at each of ten consumers, which is ' +
        'a list, and the one that gets forgotten is the one an operator needed. HIGH because a ' +
        'rejected credential is permanently true until somebody fixes it, every request against ' +
        'that key fails, and before W2 the client was told 503 and the breaker was told the ' +
        'provider was unhealthy, so the one signal that named the real cause did not exist. The ' +
        'metadata carries the STATUS and nothing else: never the key, never its fingerprint, ' +
        'never the endpoint.',
    },
    guardFile: 'src/egress/egress_outcome.ts',
    reviewed: '2026-11-19',
    nextReview: '2027-05-19',
  },
  {
    id: 'guard.ai_provider_circuit_open',
    pillar: 'guard',
    bugClass: 'dependency-outage',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_provider_circuit:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "Wave 7 provider health: the satellite's own breaker over LLM and embedding egress refused a call because the credential's circuit is open. The breaker exists because core's CircuitBreakerService probes the tenant's Postgres and cannot observe a provider at all, so before this a failing or stalled provider was dialed on every request, burning a reservation and a rate-limit hit each time. Refusing 503 with a Retry-After costs nothing and stops the spend. Severity warn rather than high because an open circuit is the mechanism working, and it is the RATE of these that an operator alerts on. The event metadata carries the opaque circuit token, never the key fingerprint",
    },
    guardFile: 'src/egress/provider_circuit.ts',
    reviewed: '2026-07-26',
    nextReview: '2027-01-26',
  },
  {
    id: 'guard.ai_streaming_capability',
    pillar: 'guard',
    bugClass: 'silent-degradation',
    failMode: 'closed',
    phase: 'config',
    event: 'isthmus:guard:ai_streaming:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'the registration presence gate (the one divergence from billing): a non-streaming provider admitted at boot would buffer whole responses and break mid-stream cost control at runtime',
    },
    guardFile: 'src/egress/ai_provider_registry.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_config_invalid',
    pillar: 'guard',
    bugClass: 'config-drift',
    failMode: 'closed',
    phase: 'config',
    event: 'isthmus:guard:ai_config:rejected',
    severity: 'warn',
    reasons: {
      kind: 'free',
      why: 'Three sites and two shapes, both genuinely open. The validator passes its WHOLE message, which is the sentence naming the field and the bound it broke, and the two budget doctor checks pass a posture code assembled from the deployment own numbers. A tuple here would have to enumerate every refusal `validate_config.ts` can write, which is the file B1 and B3 exist to keep total by other means.',
    },
    evidence: {
      kind: 'invariant',
      ref: 'eager boot validation (the assertConfigBounds pattern): a malformed ai block must abort the deploy, not surface as the first tenant stream failing',
    },
    guardFile: 'src/config/validate_config.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_rate_limited',
    pillar: 'guard',
    bugClass: 'denial-of-wallet',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_rate_limit:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: 'the per-key request rate limit (threat #4, BYOK exploitation / denial of wallet): a tenant flooding a shared or BYOK provider key is throttled before the reserve; severity warn because rate limits trip in normal operation and are monitored by rate, not per event',
    },
    guardFile: 'src/cost/ai_rate_limiter.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_rowscope_refused',
    pillar: 'guard',
    bugClass: 'weak-isolation-placement',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_rowscope:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'I1: an embedding can be inverted to its source text, so logical (rowscope) isolation is the weakest placement; the vector store refuses it rather than ship a shared-table RLS path, which the ARCHITECTURE marks spike-gated, not a default',
    },
    guardFile: 'src/retrieval/vector_store_service.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_scope_mismatch',
    pillar: 'guard',
    bugClass: 'cross-tenant-leak',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_scope_mismatch:rejected',
    severity: 'critical',
    reasons: { kind: 'closed', words: ['embedding_binding', 'embedding_binding_write'] },
    evidence: {
      kind: 'invariant',
      ref: 'I1, and it now covers two distinct failures. First, the vector store runs raw SQL, which bypasses the kernel ContextSeal (it fires only inside the model adapter), so the store re-asserts the request tenant equals the active tenancy scope before any query and a mis-wired call cannot read another tenant embeddings. Second, that re-assert lives in the same application layer a MISROUTED CONNECTION lives in and cannot see one, so every embeddings statement also carries a tenant binding the database checks: a misrouted read matches nothing and trips this guard from the probe that follows an empty read, and a misrouted write is refused by the CHECK constraint and trips it from the write path',
    },
    guardFile: 'src/retrieval/vector_store_service.ts',
    reviewed: '2026-07-28',
    nextReview: '2027-01-28',
  },
  {
    id: 'guard.ai_dimension_mismatch',
    pillar: 'guard',
    bugClass: 'index-corruption',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_dimension:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'the embedding vector length must equal the migrated vector(N) dimension; a mismatched or non-finite vector is rejected before the INSERT so a model swap corrupts nothing (it would otherwise mis-rank retrieval silently)',
    },
    guardFile: 'src/retrieval/vector_store_service.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_embedding_quota_exhausted',
    pillar: 'guard',
    bugClass: 'resource-exhaustion',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_embedding_quota:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: 'threat #18: a tenant indexing unbounded embeddings exhausts shared storage; the per-plan embeddingCount cap is enforced atomically (advisory-locked count + insert) and trips before the write; severity warn because hitting a plan cap is normal',
    },
    guardFile: 'src/retrieval/vector_store_service.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_embedding_metadata_scope_conflict',
    pillar: 'guard',
    bugClass: 'silent-wrong-answer',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_embedding_metadata_scope_conflict:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'Wave 5 data-at-rest: with encryptMetadata on, the metadata column holds enc_v2 ciphertext, so a metadata-containment (metadata @> ?::jsonb) retrieval scope cannot run; the store refuses it fail-closed rather than silently return zero rows, which would read as an empty corpus instead of the misconfiguration it is',
    },
    guardFile: 'src/retrieval/vector_store_service.ts',
    reviewed: '2026-07-19',
    nextReview: '2027-01-19',
  },
  {
    id: 'guard.ai_ingestion_denied',
    pillar: 'guard',
    bugClass: 'missing-authorization',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_ingestion:rejected',
    severity: 'warn',
    reasons: { kind: 'closed', words: ['hook_error', 'denied'] },
    evidence: {
      kind: 'invariant',
      ref: 'the ingestion write gate (distinct from the access gate): writing to the vector index is authorized before any reservation or embed, so a low-privilege caller cannot poison a tenant index; severity warn because ingestion denials are normal operations',
    },
    guardFile: 'src/access/access_gate.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_retrieval_denied',
    pillar: 'guard',
    bugClass: 'missing-authorization',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_retrieval:rejected',
    severity: 'warn',
    reasons: { kind: 'closed', words: ['hook_error', 'invalid_scope', 'unscoped_unacknowledged'] },
    evidence: {
      kind: 'invariant',
      ref: 'G2: tenant isolation is not user authorization; the retrievalFilter document ACL is resolved before any query embed or search, so a hook that throws or returns an invalid scope fails closed (nothing retrieved) rather than falling back to the whole tenant corpus; severity warn because retrieval denials are normal operations',
    },
    guardFile: 'src/access/access_gate.ts',
    reviewed: '2026-07-02',
    nextReview: '2027-01-02',
  },
  {
    id: 'guard.ai_audit_write_failed',
    pillar: 'guard',
    bugClass: 'audit-integrity',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_audit_write_failed:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'I5 fail-closed matrix: an attributable action whose append-only audit row cannot be written is a failure, not a silent success; the writer emits before it rethrows so an audit outage is observable, and a post-stream chat failure leaves a detectable seq gap',
    },
    guardFile: 'src/audit/ai_audit_writer.ts',
    reviewed: '2026-07-03',
    nextReview: '2027-01-03',
  },
  {
    id: 'guard.ai_memory_session_invalid',
    pillar: 'guard',
    bugClass: 'memory-hijack',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_memory_session:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'I2 / G6: conversation-memory sessions are server-minted and HMAC-bound to the (tenant, principal) pair; a supplied sessionId whose MAC does not verify against the CURRENT principal is a hijack or pre-seed attempt on another principal memory, refused with a 400 before any load or persist',
    },
    guardFile: 'src/chat/conversation_memory_service.ts',
    reviewed: '2026-07-03',
    nextReview: '2027-01-03',
  },
  {
    id: 'guard.ai_residency_denied',
    pillar: 'guard',
    bugClass: 'data-residency-egress',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_residency:rejected',
    severity: 'high',
    reasons: {
      kind: 'free',
      why: 'MEASURED OPEN RATHER THAN ASSUMED, and it is the row that settles the shape of this field. Most of its reasons are words, and `judgePolicy` ends with `policy:${first.obligationId}:${first.reason}`, where the obligation id is host data from a compliance profile. So the vocabulary is unbounded by construction and no enumeration written here could ever be complete.',
    },
    evidence: {
      kind: 'invariant',
      ref: '#7/#15: a tenant residency posture pins where its prompts/documents may egress; a provider or embedding backend outside the tenant allow-list (or any remote host under local-only) is refused before the reserve, at BOTH chat provider selection and the embedding egress (embed/retrieve) that has no other choke point. The SAME guard now also carries the regulation-as-data policy engine, which evaluates host-authored effective-dated obligations at the same two choke points: no new error code, because a per-axis code would tell a caller which policy refused them, and the refusing obligation id travels here in the metadata instead. Neither engine can widen the other (final = residency AND policy, never OR), which holds structurally because residency runs first and a refusal throws',
    },
    guardFile: 'src/egress/residency_gate.ts',
    reviewed: '2026-07-27',
    nextReview: '2027-01-27',
  },
  {
    id: 'guard.ai_purge_unattributed',
    pillar: 'guard',
    bugClass: 'compliance-erasure-attribution',
    // FAIL-OPEN, and it is a decision rather than a default. The erasure proceeds with no
    // operator name, because refusing a lawful Article 17 request because a container has
    // no passwd entry is worse than a row that cannot say who asked. The user took this
    // on 2026-11-18 against the first recommendation, which was to demand `--actor`.
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_purge_attribution:rehearsed',
    severity: 'warn',
    reasons: {
      kind: 'derived',
      from: 'ActorAttribution["code"]',
      why: "D7's attribution owns the two ways an operating-system user is unreadable, and the purge passes `intent.actor.code` rather than deciding anything, so this registry would be describing a decision it does not take.",
    },
    evidence: {
      kind: 'invariant',
      ref: "G6 of 10-compliance-erasure.md, with the vocabulary from G2: an erasure is attributed to --actor or to the OS user, and when neither can be read the attribution is the `unavailable` member of ActorAttribution rather than a null. The shipped `safeOsUser()` returned `string | null` out of an empty catch, so 'the operator named themselves', 'nobody did and the OS says alice' and 'nobody did and nothing can be read' were one nullable string, which is the R6 shape sitting in the provenance of a right-to-erasure. This guard is what makes the third case visible: it fires on every unattributed purge, the warning is silenced only by config.ai.acknowledgeUnattributedPurge, and the counter is the half an operator can alert on. It cannot refuse, by design",
    },
    guardFile: 'src/compliance/ai_compliance_service.ts',
    reviewed: '2026-11-18',
    nextReview: '2027-05-18',
  },
  {
    id: 'guard.ai_advisory_would_refuse',
    pillar: 'guard',
    bugClass: 'data-residency-egress',
    // FAIL-OPEN BY CONSTRUCTION AND BY DESIGN, which is rare enough here to say why. An
    // advisory obligation must never refuse: that is what the severity MEANS, so the
    // relaxation is the definition rather than a default somebody chose. `allowed` is
    // computed from `refusedBy` alone and this event is emitted off `wouldRefuseBy`, so
    // nothing on the path from this guard to a request can refuse one.
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_advisory_policy:rehearsed',
    // `info` and not `high`: nothing is denied and no egress changes. What it carries is
    // the one thing an operator could not previously learn about a rule before it started
    // biting, so it is worth a dashboard and not worth a page. `low` was the first
    // spelling and `IsthmusSeverity` is the kernel's closed four, which is the same
    // correction sol's own registry records against LIF-04 asking for `medium`.
    severity: 'info',
    reasons: {
      kind: 'free',
      why: 'An advisory obligation rehearsal carries the obligation own refusal text, which is host-authored and in the host own words. It is bounded to 64 characters and it is not a vocabulary.',
    },
    evidence: {
      kind: 'invariant',
      ref: "G4 of 10-compliance-erasure.md: an advisory obligation is EVALUATED and what it would have refused reaches an operator. Until this guard existed the evaluator skipped advisory obligations before running a single decider, so a rule with a future date was 'rehearsed' only in the sense that its id appeared in the evaluated list, and the one fact the severity exists to produce, what the rule would do to real traffic, was the one fact nothing computed. One event per would-be refusal, carrying the obligation, the capability and the reason in bounded metadata exactly as guard.ai_residency_denied does for a real one. It is emitted on the ENFORCEMENT path only and never from judgeChatEgress, because the router asks that function about every candidate in a catalog and emitting there would turn one request into a dozen events, which is the same reasoning that split the judge from the gate in the first place",
    },
    guardFile: 'src/egress/residency_gate.ts',
    reviewed: '2026-11-18',
    nextReview: '2027-05-18',
  },
  {
    id: 'guard.ai_auto_purge_failed',
    pillar: 'guard',
    bugClass: 'compliance-erasure-failure',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_auto_purge:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'WS-AI-9 E6: the tenant-lifecycle auto-purge (on TenantDeleted / TenantAnonymized) must not throw into the already-committed core command, but a swallowed failure would be an erasure that reported success and deleted nothing; the listener emits this guard + a metric so a failed auto-erasure is observable and alertable',
    },
    guardFile: 'src/compliance/ai_compliance_service.ts',
    reviewed: '2026-07-03',
    nextReview: '2027-01-03',
  },
  {
    id: 'guard.ai_tool_unknown',
    pillar: 'guard',
    bugClass: 'capability-exposure',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_unknown:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'WS-AI-11 default-deny: a model naming a tool outside the tenant registry is refused before any execution; registering a tool never auto-exposes it, the provider allow-list one level down',
    },
    guardFile: 'src/tools/tool_gate.ts',
    reviewed: '2026-07-16',
    nextReview: '2027-01-16',
  },
  {
    id: 'guard.ai_tool_denied',
    pillar: 'guard',
    bugClass: 'missing-authorization',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_denied:rejected',
    severity: 'warn',
    reasons: {
      kind: 'closed',
      words: [
        'malformed_definition',
        'resolver_error',
        'registry_over_cap',
        'action_requires_principal',
        'action_requires_authorizer',
        'unauthorized_unacknowledged',
        'hook_error',
        'invalid_scope',
        'denied',
      ],
    },
    evidence: {
      kind: 'invariant',
      ref: 'WS-AI-11 I7: the per-tool authorizeTool hook resolves before execution; an absent hook, a throw, or a deny/invalid scope fails closed (never a 500) so a tool cannot run unauthorized; severity warn because tool denials are normal operations',
    },
    guardFile: 'src/tools/tool_gate.ts',
    reviewed: '2026-07-16',
    nextReview: '2027-01-16',
  },
  {
    id: 'guard.ai_tool_input_invalid',
    pillar: 'guard',
    bugClass: 'untrusted-input-schema',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_input_invalid:rejected',
    severity: 'warn',
    reasons: { kind: 'closed', words: ['args_not_canonicalizable'] },
    evidence: {
      kind: 'inherent-risk',
      ref: 'WS-AI-11 #12: tool arguments are model-generated untrusted input; they are bounded, JSON-parsed, prototype-safe reconstructed and schema-checked before execution, so an oversized payload, a __proto__ pollution attempt or a schema mismatch is rejected before the handler runs',
    },
    guardFile: 'src/tools/tool_input.ts',
    reviewed: '2026-07-16',
    nextReview: '2027-01-16',
  },
  {
    id: 'guard.ai_tool_scope_mismatch',
    pillar: 'guard',
    bugClass: 'cross-tenant-leak',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_scope_mismatch:rejected',
    severity: 'critical',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'WS-AI-11 I7 / #12 confused deputy: before the executor binds tenancy.run(tenant), assertActiveToolScope re-asserts that any ambient tenancy scope already active equals the request tenant (read BEFORE the bind, mirroring the vector-store #target / audit-writer append re-assert), so a confused-deputy call running inside another tenant scope cannot reach this tenant handler; the kernel ContextSeal backstops each query',
    },
    guardFile: 'src/tools/tool_gate.ts',
    reviewed: '2026-07-16',
    nextReview: '2027-01-16',
  },
  {
    id: 'guard.ai_tool_budget_exhausted',
    pillar: 'guard',
    bugClass: 'denial-of-wallet',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_budget_exhausted:rejected',
    severity: 'warn',
    reasons: { kind: 'closed', words: ['max_rounds', 'max_calls'] },
    evidence: {
      kind: 'inherent-risk',
      ref: 'WS-AI-11 #12/#13: the tool loop caps rounds and total tool calls under one aggregate token reservation; hitting a ceiling stops the loop in-band rather than letting the model drive an unbounded, wallet-draining call chain; severity warn because a loop ceiling is a bounded, monitored condition',
    },
    guardFile: 'src/tools/tool_loop.ts',
    reviewed: '2026-07-16',
    nextReview: '2027-01-16',
  },
  {
    id: 'guard.ai_tool_action_disabled',
    pillar: 'guard',
    bugClass: 'unguarded-mutation',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_action_disabled:rejected',
    severity: 'high',
    reasons: {
      kind: 'derived',
      from: 'ActionRefusalReason',
      why: '`ACTION_REFUSAL_REASONS` in `tools/tool_gate.ts` is already a closed array with a `Record` keyed on it rendering one message per word, so a second copy here would be the peer-table shape with the messages as the tie-breaker nobody reads.',
    },
    evidence: {
      kind: 'invariant',
      ref: 'WS-AI-11 LLM06: a mode:action (mutating) tool is off by default and refused at execution unless explicitly enabled and human-confirmed (Phase 3a), so an indirect prompt injection can propose a write but never perform one',
    },
    guardFile: 'src/tools/tool_gate.ts',
    reviewed: '2026-07-16',
    nextReview: '2027-01-16',
  },
  {
    id: 'guard.ai_too_many_concurrent',
    pillar: 'guard',
    bugClass: 'denial-of-wallet',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_too_many_concurrent:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: 'WS-AI-11 Phase 2a: the per-tenant admission cap on concurrent in-flight streams, the anti-flood half of the denial-of-wallet rail. A tenant already at its cap is refused a NEW tool loop before the reserve rather than starting one. Severity warn for the same reason as its sibling ai_rate_limited: an admission cap trips in normal operation under load and is monitored by rate, not per event. Honest limit (the acquire docstring says the same): this bounds TOTAL in-flight streams, not tool loops exactly, and is per-process',
    },
    guardFile: 'src/access/tenant_liveness_watcher.ts',
    reviewed: '2026-07-17',
    nextReview: '2027-01-17',
  },
  {
    id: 'guard.ai_tool_confirmation_unmatched',
    pillar: 'guard',
    bugClass: 'unguarded-mutation',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_confirmation_unmatched:rejected',
    severity: 'warn',
    reasons: {
      kind: 'derived',
      from: '`replay_${ClaimReplayState}`',
      why: 'The one row whose words are a TEMPLATE over somebody else closed union: `claimRefusal` emits `replay_${state}` over the three `CLAIM_REPLAY_STATES`. The value set is finite and a template literal type would express it, and it is still derived rather than closed because the three states are owned by the replay table and adding a fourth there must not need an edit here to keep compiling.',
    },
    evidence: {
      kind: 'inherent-risk',
      ref: 'WS-AI-11 Phase 3a: a confirmation token was presented for an action and none authorized the call, or it authorized one that already fired. Severity warn, the ai_rate_limited posture, because this fires in ordinary operation: the model re-proposing different arguments after a human confirmed the first version lands here, and so does an ordinary client retry of a spent token. It is watched by rate rather than per event. Silence would be worse than noise here: without this signal a redaction layer eating every token and a model rephrasing a number are indistinguishable, and both read as the feature quietly not working',
    },
    guardFile: 'src/tools/tool_gate.ts',
    reviewed: '2026-07-17',
    nextReview: '2027-01-17',
  },
  {
    id: 'guard.ai_tool_confirmation_replayed',
    pillar: 'guard',
    bugClass: 'unguarded-mutation',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_confirmation_replayed:rejected',
    severity: 'info',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "D4-I10 (T10): a spent confirmation whose effect the ledger recorded as SETTLED was presented again, so the action went back to the human with a fresh token and the recorded result in front of them instead of being refused. It is a separate id from guard.ai_tool_confirmation_unmatched on the measurement an adversarial lens took on 2026-11-15, and the measurement is the whole reason this row exists: with the settled arm emitting `unmatched`, twenty benign replays inside sixty seconds (one client retry loop) page an operator through wireAiAuditAnomalyWatcher, because that id carries a tenantId and reaches the watcher. Those twenty events are correct alarms TODAY, when each is a refused mutation, and would be false ones after T10, when each is a round that completed. Dropping the emission instead was the other option and it is worse: the unmatched row argues at length that this signal is what distinguishes 'our redaction ate the token' from 'the model rephrased a number', and that argument survives for the claimed and failed arms. So the signal is kept and moved, at severity info, because a re-challenge is the design working rather than a posture being violated",
    },
    guardFile: 'src/tools/tool_gate.ts',
    reviewed: '2026-11-15',
    nextReview: '2027-05-15',
  },
  {
    id: 'guard.ai_tool_confirmation_dropped',
    pillar: 'guard',
    bugClass: 'unguarded-mutation',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_tool_confirmation_dropped:rejected',
    severity: 'info',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "D4-I9 (T9): the confirmation header dropped entries SILENTLY, and that silence is what let the budget take the blame for a defect that was not the budget's. Malformed and oversized entries were skipped by a bare `continue`, the cap was a `break` that kept the OLDEST, and expiry was never checked at all, so a client holding nine dead tokens and one good one could be cut off from the one that worked with nothing anywhere saying so. Fail-OPEN on the parse, deliberately and unchanged: a dropped entry authorizes nothing, which is the same outcome as not sending it, and failing the whole request over a cosmetic client bug would turn it into a dead mutation path. What T9 adds is that the drop is loud. Severity info rather than warn, because with expiry now checked at parse time the common case is a client correctly presenting tokens that have aged out, which is the design working; the payload carries a count per reason and the live total, never a token or a fragment of one, so an operator watching by rate can tell an expiry sweep from a client spraying malformed values at the MAC",
    },
    guardFile: 'src/tools/tool_gate.ts',
    reviewed: '2026-11-15',
    nextReview: '2027-05-15',
  },
  {
    id: 'guard.ai_action_ledger_unavailable',
    pillar: 'guard',
    bugClass: 'unguarded-mutation',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_action_ledger_unavailable:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'WS-AI-11 Phase 3a: the at-most-once fence for a confirmed action tool could not be written, so the effect is refused. A mutation whose exactly-one-execution cannot be recorded must not be executed: the alternative is a stream that dies after the effect and before completion, whose retry mutates a second time. Severity high because it means action tools are DOWN for this tenant, which is correct but is an availability event an operator must see',
    },
    guardFile: 'src/tools/action_ledger.ts',
    reviewed: '2026-07-17',
    nextReview: '2027-01-17',
  },
  {
    id: 'guard.ai_extraction_feedback_unavailable',
    pillar: 'guard',
    bugClass: 'silent-data-loss',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_extraction_feedback_unavailable:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'Wave F correction loop: a human corrected a field the model filled and the record of that failure could not be written, so the submission is refused rather than dropped. Refusing is the right direction even though the correction itself already landed in the host database: a hit rate that silently loses failures drifts toward reporting that the model is fine, which is the one way this metric becomes actively misleading. Severity warn rather than high because no request path and no mutation depends on it — what is down is measurement, not service',
    },
    guardFile: 'src/extraction/extraction_feedback.ts',
    reviewed: '2026-08-30',
    nextReview: '2027-02-28',
  },
  {
    id: 'guard.ai_ingestion_queue_unavailable',
    pillar: 'guard',
    bugClass: 'unavailable-dependency',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_ingestion_queue_unavailable:rejected',
    severity: 'high',
    reasons: { kind: 'closed', words: ['not_wired', 'payload_too_large', 'dispatch_failed'] },
    evidence: {
      kind: 'invariant',
      ref: 'Wave 13 async ingestion: the tenant queue would not take an offloaded ingest, so the submit is refused 503 rather than quietly running the ingest inline. Falling back inline would re-impose the request-path deadline the offload exists to remove, at the exact moment the infrastructure is least healthy, and would break the contract a 202 with a job id already made to the client. Correct behavior, but an availability event an operator must see, so severity high, on the guard.ai_action_ledger_unavailable precedent',
    },
    guardFile: 'src/async/ingestion_queue.ts',
    reviewed: '2026-07-28',
    nextReview: '2027-01-28',
  },
  {
    id: 'guard.ai_audit_replication_failed',
    pillar: 'guard',
    bugClass: 'unavailable-dependency',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_audit_replication_failed:rejected',
    severity: 'high',
    reasons: { kind: 'closed', words: ['batch_unconfirmed'] },
    evidence: {
      kind: 'invariant',
      ref: 'Wave 14 off-site audit replication: a batch did not land off-box (the sink threw, ran past its deadline, or returned an unusable receipt), so the replication checkpoint was NOT advanced and the next run resumes from the same seq. Fail-closed and correct, but an operator must see it: the whole value of replication is the sentence "rows up to seq N exist somewhere a superuser on this box cannot reach", and every run that fails silently makes that sentence older than the operator believes it is. A duplicate off-site batch is harmless; a gap is not, which is why the checkpoint never moves on an unconfirmed batch',
    },
    guardFile: 'src/audit/ai_audit_replicator.ts',
    reviewed: '2026-07-28',
    nextReview: '2027-01-28',
  },
  {
    id: 'guard.ai_injection_structural',
    pillar: 'guard',
    bugClass: 'prompt-injection-structural',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_injection_structural:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'LLM01 Wave 3: the retrieved-doc / tool-result fence neutralization + role separation already CLOSES a delimiter forgery; this guard is the one deliberate NEUTRALIZE-AND-OBSERVE divergence from the reject-semantics registry, and it emits when a token forgery is neutralized (never blocks), so an operator can see a corpus probing for a fence breakout. failMode closed because the breakout is structurally closed regardless of the signal; severity warn like ai_rate_limited because forgeries appear in ordinary operation and are watched by rate',
    },
    guardFile: 'src/retrieval/context_builder.ts',
    reviewed: '2026-07-19',
    nextReview: '2027-01-19',
  },
  {
    id: 'guard.ai_injection_detected',
    pillar: 'guard',
    bugClass: 'prompt-injection-semantic',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_injection_detected:rejected',
    severity: 'high',
    reasons: {
      kind: 'closed',
      // B4 of `13-config-boot.md`. It was `kind: 'none'` one commit ago and that was an
      // accurate reading of a defect: the block arm passed no reason and the failure arm
      // passed its cause under the key `cause`, so this guard's two quite different trips
      // were told apart by a field being ABSENT. Both arms carry a reason now and the four
      // detector causes stop collapsing into one word.
      words: [
        'blocked',
        'detector_threw',
        'detector_malformed',
        'detector_timeout',
        'detector_disconnected',
      ],
    },
    evidence: {
      kind: 'invariant',
      ref: 'LLM01 Wave 3: an optional host InjectionClassifier (defense-in-depth, NEVER the boundary) returned a block verdict on an input turn, refused before the reserve with a 400 injection_detected and zero spend. The classifier is not the isolation control (structural role separation plus I4 is), so its own error is fail-open by default; only a block verdict, or an onError:closed detector outage, trips this',
    },
    guardFile: 'src/access/injection_gate.ts',
    reviewed: '2026-07-19',
    nextReview: '2027-01-19',
  },
  {
    id: 'guard.ai_cost_price_unknown',
    pillar: 'guard',
    bugClass: 'unmetered-spend',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_cost_price_unknown:rejected',
    severity: 'high',
    reasons: {
      kind: 'derived',
      from: 'AiUnpricedReason',
      why: 'Nine members on `cost/cost_gate.ts`, and the reason this arm exists rather than a tuple: `denyUnpriced` took the closed union and then wrote `reason.slice(0, 64)` into the payload, so a defensive bound over identifiers that are never longer than 24 characters was the only thing that widened the type to `string`. The slice is gone and the union reaches the metadata, which is why this row can name an owner at all.',
    },
    evidence: {
      kind: 'invariant',
      ref: 'I10 Wave 8 cost governance: the host price book returned null, threw, or returned a malformed shape for the selected (provider, model), so this egress cannot be priced. Refused 402 cost_price_unknown BEFORE any reservation, because admitting an unpriced call would put unbounded invisible spend outside the very budget the governor is. High severity: in steady state a price book covers the models the allow-list permits, so a trip means the two drifted apart and every request on that model is now failing',
    },
    guardFile: 'src/cost/cost_gate.ts',
    reviewed: '2026-07-26',
    nextReview: '2027-01-26',
  },
  {
    id: 'guard.ai_cost_cap_exceeded',
    pillar: 'guard',
    bugClass: 'denial-of-wallet',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_cost_cap_exceeded:rejected',
    severity: 'warn',
    reasons: { kind: 'closed', words: ['over_request_cap'] },
    evidence: {
      kind: 'invariant',
      ref: "I10 Wave 8 cost governance: the worst-case estimate for one request exceeded config.ai.cost.maxRequestMicros, refused 402 cost_cap_exceeded before any reservation. This bounds a single runaway request, which the per-day currency budget cannot: one request asking for an enormous maxTokens would otherwise spend a whole day's budget legitimately. severity warn like ai_rate_limited, because a client asking for more than it may have is ordinary operation watched by RATE, not an incident",
    },
    guardFile: 'src/cost/cost_gate.ts',
    reviewed: '2026-07-26',
    nextReview: '2027-01-26',
  },
  {
    id: 'guard.ai_output_window_diverged',
    pillar: 'guard',
    bugClass: 'partial-redaction',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_output_window_diverged:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'Wave 10 output inspection: an inspector (a built-in detector under mask, or the host redactOutput hook) rewrote the part of the sliding window that had already been written to the socket. Those bytes cannot be un-sent, so emitting the remainder would deliver the leading half of a secret followed by a mask of its trailing half, which is worse than either masking it or not. The stream aborts instead. High severity because it means an output policy is producing a result it cannot deliver: under mask it is the honest outcome of a cross-fragment match, and for a host hook it means the hook is not idempotent over already-masked text, which is a bug an operator has to see rather than a rate to watch',
    },
    guardFile: 'src/stream/output_window.ts',
    reviewed: '2026-07-27',
    nextReview: '2027-01-27',
  },
  {
    id: 'guard.ai_output_dlp_blocked',
    pillar: 'guard',
    bugClass: 'sensitive-output-egress',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_output_dlp:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "Wave 10 output inspection: a built-in decidable detector (pan-luhn, iban-mod97, private-key-block, jwt, aws-access-key-id) matched the model's output under onMatch:'block', so the stream was aborted rather than delivered. Only a BLOCK trips this: mask and observe change or count bytes without refusing anything, and a guard that fires without a refusal is how a reject counter stops meaning rejections. Severity warn, the ai_rate_limited posture, because a corpus that legitimately contains card numbers trips this in ordinary operation and it is watched by RATE; the per-detector ai_output_dlp_total counters are where the false-positive question is actually answered, which is why 'observe' exists as a rollout mode",
    },
    guardFile: 'src/extraction/output_dlp.ts',
    reviewed: '2026-07-27',
    nextReview: '2027-01-27',
  },
  {
    id: 'guard.ai_output_schema_invalid',
    pillar: 'guard',
    bugClass: 'unvalidated-model-output',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_output_schema:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "I13: a structured answer is validated against its schema before it leaves the gateway, and this trips on each answer that is not. Three reasons share the guard because they are one class of event (the model's answer was not usable) and are told apart by the `rejection` metadata: no forced tool call, a value that does not match the schema, and a field marked exact that arrived as a JSON number. The last one is why this is fail-closed rather than a warning at the foot of an answer: JSON.parse turns 1234.10 into a float before any validator can look, so a cent is already gone and a half-built object would look like an answer. Severity warn, the ai_tool_input_invalid posture, because a model writing the wrong shape happens in ordinary operation and is watched by RATE; the re-ask absorbs the single occurrence and the counter is where a schema the model cannot satisfy shows up",
    },
    guardFile: 'src/extraction/structured_output.ts',
    reviewed: '2026-08-03',
    nextReview: '2027-02-03',
  },
  {
    id: 'guard.ai_extract_schema_unusable',
    pillar: 'guard',
    bugClass: 'config-drift',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_extract_schema:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: "X3: the host's own extraction schema declares something this checker cannot enforce, or the checker itself raised something it does not throw, so no answer can be judged against it. Its own id rather than a fourth `rejection` under ai_output_schema_invalid, whose entry scopes itself in its own words to \"one class of event (the model's answer was not usable)\": this is the other class, a declaration in one of the operator's own files, and the two were byte-identical before this rail. That identity is what cost money rather than clarity. The catch classified every non-exactness failure as the re-askable verdict, so a schema fault was bought `1 + maxRepairAttempts` times per request, up to four whole priced provider calls that could not succeed, and the operator reading the counter saw a model that would not comply. Severity high and not the warn its neighbour carries, because the rate an operator should expect is zero: a model writing the wrong shape is ordinary operation, and a schema that cannot be enforced is a deployment that needs editing. It is fail-closed and non-re-askable by construction, through `CODE_BY_TERMINAL`",
    },
    guardFile: 'src/extraction/structured_output.ts',
    reviewed: '2026-11-22',
    nextReview: '2027-05-22',
  },
  {
    id: 'guard.ai_reference_unresolved',
    pillar: 'guard',
    bugClass: 'unverified-model-claim',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_reference:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "D.1: a field marked `x-ref` names something the host cannot find, so the extraction was refused instead of shipping an answer whose identifiers belong to nobody. Two reasons share the guard, told apart by the `rejection` metadata, on the same argument that puts three under ai_output_schema_invalid: both say the ANSWER is unusable, and both refuse it whole. `unresolved` is a lookup that came back false; `over_budget` is an answer carrying more references than this deployment will check, which is refused rather than truncated because resolving a prefix would report that everything resolved. A resolver that threw or ran past the deadline is deliberately NOT here: that is the host's own rail failing, it surfaces as reference_check_unavailable (503), and counting it as a model problem is how an operator ends up reading their own outage as a vendor one. Severity warn, the ai_output_schema_invalid posture, because a document that names a purchase order somebody already closed is ordinary operation and is watched by RATE; the counter is where a schema marked against the wrong repository shows up",
    },
    guardFile: 'src/extraction/reference_gate.ts',
    reviewed: '2026-08-17',
    nextReview: '2027-02-17',
  },
  {
    id: 'guard.ai_predicate_failed',
    pillar: 'guard',
    bugClass: 'inconsistent-model-output',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_predicate:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "D.2: a host rule over the whole extracted object said the answer is not internally consistent, and the rule declared `onFail: 'block'`, so the extraction was refused. This is the check a schema cannot make and a human doing the job makes first: the lines add up to the total, the VAT matches the rate. It is what catches a model that read a 3 as an 8, because the SHAPE survives that misreading and only the arithmetic does not. Only a BLOCK trips this, the same line the output DLP guard draws: a rule declared `warn` refuses nothing and is recorded on the audit note instead, because a guard that fires without a refusal is how a reject counter stops meaning rejections. A rule that threw or ran past the deadline is deliberately NOT here either: that is predicate_check_unavailable (503), the deployment's own code failing rather than the model's answer. The metadata carries the rule NAMES, which are host vocabulary, and never a field value. Severity warn, the ai_output_schema_invalid posture: a supplier invoice that genuinely does not balance trips this in ordinary operation and is watched by RATE",
    },
    guardFile: 'src/extraction/field_predicates.ts',
    reviewed: '2026-08-17',
    nextReview: '2027-02-17',
  },
  {
    id: 'guard.ai_derivation_trace_dropped',
    pillar: 'guard',
    bugClass: 'audit-integrity',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_derivation_trace_dropped:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: "X6: the derivation trace crossed its character cap and was discarded, so the audit row for this extraction says nothing about how the answer came to be. The DROP is deliberate and stays: an audit row has to exist, and refusing a request whose answer was computed and paid for is worse than losing its explanation, which is the fail-open posture `#saveDurable`'s own docblock argues. What was wrong was never the direction, it was the SILENCE: the one row somebody needed an explanation for was the one with none, and nothing in the package could say it had happened. Boot refuses the configuration this is CERTAIN to happen on, through the `derivation-trace` row of AI_DERIVED_BOUND_RELATIONS, because a schema's leaf paths and a host's rule names are bounded at boot; this is the arm for the one where it merely can, since the number of references an answer carries is not. Severity warn and not high, which is the opposite of its sibling: a document that genuinely carries a hundred identifiers trips this in ordinary operation and the rate is what an operator reads, while a deployment whose EVERY answer loses its trace is refused at boot instead. The metadata is four counts and two caps and never a path or a name",
    },
    guardFile: 'src/extraction/derivation_trace.ts',
    reviewed: '2026-11-22',
    nextReview: '2027-05-22',
  },
  {
    id: 'guard.ai_idempotency_entry_oversized',
    pillar: 'guard',
    bugClass: 'denial-of-wallet',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_idempotency_entry_oversized:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: "X6: a cached answer crossed the idempotency store's byte cap and the entry was DROPPED, so the retry a client was told it could make pays for the whole operation a second time. bugClass denial-of-wallet rather than config-drift, because that is where the cost lands: an Idempotency-Key is a promise that a retry is free, and a silently absent entry turns it into a promise the deployment cannot keep, at full provider price, on exactly the largest answers. The drop stays fail-OPEN by contract, since `save` must never fail a request that already succeeded, and the silence is what X6 removes. Boot refuses the configuration where this is certain, through the `answer-cache` row of AI_DERIVED_BOUND_RELATIONS, whose `bytesPerChar` covers multi-byte text and NOT the double JSON escaping an entry performs, measured at 7.01 bytes for a control character against the 3 the relation admits; so the relation is necessary and this event is the other half rather than garnish. Severity warn because the rate is the signal: one oversized answer is a document, a rising rate is a bound somebody has to raise or an answer shape somebody has to change",
    },
    guardFile: 'src/async/idempotency.ts',
    reviewed: '2026-11-22',
    nextReview: '2027-05-22',
  },
  {
    id: 'guard.ai_predicate_no_answer',
    pillar: 'guard',
    bugClass: 'config-drift',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_predicate_no_answer:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: "X2: a host cross-field rule returned something that is not a boolean, so it has not said the answer is consistent and has not said it is inconsistent either. Its own id and not a `rejection` under ai_predicate_failed, whose entry scopes itself to the model's answer being inconsistent: this is the deployment's own rule not working, and the two were the same record before this rail. The shipped reading was `(await check(...)) === true`, so every non-answer became `held: false`, and the ordinary way to get there is a JavaScript branch that lost its `return`: the rule's author then read their comparison as having run and come out false, in an append-only derivation trace, when it had not run. On a `block` rule the answer is still refused, which is the posture being preserved rather than changed; this fires for the rules that did not refuse anything, which is exactly the case nothing could see. failMode OPEN and that is the one entry here where open is right: refusing on a warn rule that did not answer would make `warn` a second spelling of `block`, and the option a lie. Severity high because the rate an operator should expect is zero: a rule either answers or it is broken",
    },
    guardFile: 'src/extraction/field_predicates.ts',
    reviewed: '2026-11-22',
    nextReview: '2027-05-22',
  },
  {
    id: 'guard.ai_extraction_review_required',
    pillar: 'guard',
    bugClass: 'unreviewed-consequential-output',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_extraction_review:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: "D.3: a host review rule decided this extraction needs a person before it ships, so the answer was HELD rather than returned. It is the one guard here that does not mean something is wrong: the answer passed its schema, its cross-field rules and its references, and what stopped it is the deployment's own appetite, which no validation can ever speak to. It is still fail-closed and still a guard, because a request that was refused an answer must leave a trace, and because the rate is the number an operator actually wants: a review threshold set too low shows up as a queue of held documents and a person doing nothing but approving, and a threshold set too high shows up as a flat zero on a counter somebody expected to move. The metadata carries the rule NAMES that fired, which are host vocabulary, plus how many fired out of how many ran; it never carries the summary, because that sentence is written for one person about one document and a guard event goes somewhere with a different audience and a much longer memory. A rule that threw or ran past its deadline is deliberately NOT here: that is review_check_unavailable (503), the deployment's own code failing rather than a decision being made. Severity warn, the ai_predicate_failed posture, because holding an invoice over an approval limit is ordinary operation and is watched by RATE",
    },
    guardFile: 'src/extraction/review_gate.ts',
    reviewed: '2026-08-23',
    nextReview: '2027-02-23',
  },
  {
    id: 'guard.ai_model_stop_unexpected',
    pillar: 'guard',
    bugClass: 'unattributed-model-refusal',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_model_stop:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: "A.6: the model declined to answer, or stopped for a reason this package has never classified, and the spine refused the call rather than recording it as a completed answer. Before this existed the stop reason was consulted for exactly one value (tool_use) and every other value fell through the clean-end path, so a refusal was audited as `completed` — a trail that states something untrue about what the model did, which is the one thing an audit trail may never do. Only the two FATAL dispositions trip it: a truncation at the output cap and a paused turn are ordinary operation, recorded on the row and handed to the caller without a guard event, because a guard that fires on the common case is a counter nobody reads. The vendor's own word rides the metadata, and that is the whole value of the `unknown` arm: the day a provider adds a reason, someone can classify it in an afternoon instead of wondering why answers went missing. Severity warn, the ai_tool_input_invalid posture: a model declining a prompt happens in ordinary operation and is watched by RATE",
    },
    guardFile: 'src/stream/stream_extension.ts',
    reviewed: '2026-08-04',
    nextReview: '2027-02-04',
  },
  {
    id: 'guard.ai_model_deprecated',
    pillar: 'guard',
    bugClass: 'capability-exposure',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_model_deprecated:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'C.3: the router chose a model whose catalog entry says `deprecated` and whose date has arrived. It is the only guard here that refuses nothing, and that is the entire design: a deprecated model still works, so refusing would break a deployment on a date the vendor chose rather than one the operator did. What it buys is that the operator learns BEFORE the sunset instead of on the morning of it, which is the difference between a scheduled config change and an outage. `sunset` past its date is the other half and needs no guard, because it is a refusal (`model_retired`, 410) that speaks for itself. Fail-mode open on purpose: a warning whose failure could break the request it warns about would be a worse trade than the warning is worth. Severity warn, the ai_model_stop_unexpected posture, for the same reason: this fires in ordinary operation and is watched by RATE',
    },
    guardFile: 'src/egress/model_router.ts',
    reviewed: '2026-08-06',
    nextReview: '2027-02-06',
  },
  {
    id: 'guard.ai_audit_chain_broken',
    pillar: 'guard',
    bugClass: 'audit-integrity',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_audit_chain_broken:rejected',
    severity: 'critical',
    reasons: {
      kind: 'derived',
      from: 'AiChainBreak["reason"]',
      why: 'The chain verifier owns its five break kinds and both emit sites pass one straight through. Copying them here would put the words that decide whether an audit trail is intact in two places, which is the one vocabulary in this package that must not drift.',
    },
    evidence: {
      kind: 'invariant',
      ref: 'Wave 4 audit consumption (3.5): a scheduled / alerting verify found a chain break (checksum / seq gap / prev-link), tampering that slipped past the append-only triggers. A SIGNAL guard (emits, does not throw: the verify already reported the break and exits 1), raised to critical so a broken audit chain pages an operator instead of scrolling past. failMode closed because the chain itself is the fail-closed control; the emission is alerting on an already-detected break',
    },
    guardFile: 'src/audit/ai_audit_anomaly_watcher.ts',
    reviewed: '2026-07-19',
    nextReview: '2027-01-19',
  },
  {
    id: 'guard.ai_audit_anchor_failed',
    pillar: 'guard',
    bugClass: 'audit-integrity',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_audit_anchor_failed:rejected',
    severity: 'warn',
    reasons: { kind: 'closed', words: ['registry_unreadable', 'destination_failed'] },
    evidence: {
      kind: 'invariant',
      ref: "09-audit-chain.md's A6, AND THE INVARIANT CALLS ITSELF AN HONEST WEAK MECHANISM IN THOSE WORDS. The external fan-out to the host's audit destinations had an EMPTY catch and an `allSettled` whose result was discarded, so three failures were indistinguishable from success: a destination that rejects, a destination that hangs past the deadline, and `getDestinations()` or `registry.list()` throwing, which escapes the kernel's own telemetry span entirely. On a default deployment with no OTel SDK a permanently broken SIEM destination was INVISIBLE: every AI request fanned out to nothing and said nothing. This guard makes it observable and does not make it impossible to ignore, which is the whole claim. failMode OPEN and unchanged: the canonical row is already durable by the time anything is fanned out, so failing the request buys no integrity, and now that posture is explicit rather than a property of where an `await` sits. Severity warn rather than high because a destination blip is ordinary operation and what matters is the RATE: `attempted`, `failed` and `timedOut` ride in the metadata, and `attempted: 0` with `reason: registry_unreadable` is the resolution failure, which is a different fact from a host that configured no destinations",
    },
    guardFile: 'src/audit/ai_audit_writer.ts',
    reviewed: '2026-11-19',
    nextReview: '2027-05-19',
  },
  {
    id: 'guard.ai_audit_unanchored',
    pillar: 'guard',
    bugClass: 'audit-integrity',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_audit_unanchored:rejected',
    severity: 'warn',
    reasons: { kind: 'closed', words: ['no_anchor'] },
    evidence: {
      kind: 'invariant',
      ref: "09-audit-chain.md's A2: a verify folded the chain cleanly and this deployment holds NO anchor, so a truncated tail, a wiped tenant and an empty table are all indistinguishable from an intact chain. It is the state the shipped code reported as `ok: true`, and the verdict exists because saying so is an improvement in truthfulness rather than a new detection. A SIGNAL guard (emits, does not throw) and failMode OPEN by the user's decision of 2026-11-18, with the acknowledgement the house rule on relaxed fail-closed defaults requires paired to it: the verdict is its own word in the command's JSON, this guard fires on every unanchored run whatever the exit code, `config.ai.audit.requireAnchoredVerify` turns it into exit 1, and the `ai_audit` doctor check reports the posture. Exit 1 by default would fire the documented nightly `verify --json || alert` on every deployment that has wired neither rail, and an alert that fires every night is an alert an operator turns off. Severity warn rather than high for the same reason: this is the ordinary state of a deployment that never archived, and it is watched by POSTURE rather than by rate",
    },
    guardFile: 'src/audit/commands/ai_audit_verify.ts',
    reviewed: '2026-11-19',
    nextReview: '2027-05-19',
  },
  {
    id: 'guard.ai_anomaly',
    pillar: 'guard',
    bugClass: 'abnormal-guard-velocity',
    failMode: 'open',
    phase: 'runtime',
    event: 'isthmus:guard:ai_anomaly:rejected',
    severity: 'high',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'inherent-risk',
      ref: 'Wave 4 audit consumption (3.6): guard-trip VELOCITY per (tenant, principal, guard) crossed the sliding-window threshold, a single principal driving a burst of scope-mismatch / rate-limit / injection trips. failMode OPEN because the watcher is an observer of already-dispatched events, off the request path (the guard it counts already did its fail-closed job): a velocity heuristic and alerting convenience layered on the real controls, never a control itself',
    },
    guardFile: 'src/audit/ai_audit_anomaly_watcher.ts',
    reviewed: '2026-07-19',
    nextReview: '2027-01-19',
  },
  {
    id: 'guard.ai_companion_token_invalid',
    pillar: 'guard',
    bugClass: 'capability-replay',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_companion_token_invalid:rejected',
    severity: 'high',
    dispatchPolicy: 'count-only',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'E: a pairing token was presented that does not resolve to a live key, which is the one signal that says a token leaked and somebody tried to spend it again. The whole argument for letting a live credential ride a QR code URL is that reuse is LOUD rather than silent, so this counter is the control that argument rests on. It is count-only because the endpoint behind it is the only one in this package reachable without a principal: an attacker who could broadcast from it would exhaust the shared high-severity dispatch window and silence every other high guard on the pod for every tenant, which is the same flood that would bury the real replay. The trip is still counted and still bridged to the per-tenant metric, so alert on the COUNTER. The rate limit in front of the route is what keeps that counter a signal rather than a volume knob an anonymous caller holds down',
    },
    guardFile: 'src/companion/ai_companion_controller.ts',
    reviewed: '2026-08-28',
    nextReview: '2027-02-28',
  },
  {
    id: 'guard.ai_companion_session_invalid',
    pillar: 'guard',
    bugClass: 'missing-authorization',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_companion_session_invalid:rejected',
    severity: 'high',
    reasons: { kind: 'closed', words: ['handle_unverified', 'owner_mismatch'] },
    evidence: {
      kind: 'invariant',
      ref: 'E: a desktop presented a session handle whose MAC does not verify against the tenant and principal making the request. A companion session holds a document somebody photographed, so a handle that does not verify is somebody trying to read a scan that is not theirs, not a client bug: the handle is server-minted and its two halves are never separated in any client this package documents. Distinct from the token guard next door because this one fires on an AUTHENTICATED route behind the host middleware chain, so a burst of it names a principal and is worth broadcasting rather than merely counting. An expired session is NOT this guard: expiry is ordinary and answers companion_session_invalid with no trip',
    },
    guardFile: 'src/companion/ai_companion_controller.ts',
    reviewed: '2026-08-28',
    nextReview: '2027-02-28',
  },
  {
    id: 'guard.ai_companion_stream_cap',
    pillar: 'guard',
    bugClass: 'resource-exhaustion',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_companion_stream_cap:rejected',
    severity: 'warn',
    reasons: { kind: 'none' },
    evidence: {
      kind: 'invariant',
      ref: 'E: one principal asked for more concurrent companion streams than the deployment allows. Each live stream is a held socket, a Redis subscription and a lease, so the cap is what stops one account from turning open tabs into pod capacity. Severity warn, the ai_access posture: a person with four tabs open is ordinary operation and this is watched by RATE rather than by a page. The count is a Redis lease set rather than a process-local number, so the refusal means the same thing on a four-replica deployment as on one, and it can over-refuse under a cross-replica race at exactly the cap but never over-admit',
    },
    guardFile: 'src/companion/ai_companion_controller.ts',
    reviewed: '2026-08-28',
    nextReview: '2027-02-28',
  },
  {
    id: 'guard.ai_companion_payload_rejected',
    pillar: 'guard',
    bugClass: 'untrusted-input',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_companion_payload_rejected:rejected',
    severity: 'warn',
    dispatchPolicy: 'count-only',
    reasons: {
      kind: 'closed',
      words: [
        'no_data',
        'declared_length',
        'not_base64',
        'decoded_length',
        'unknown_format',
        'declared_mismatch',
        'not_accepted',
        'hook_error',
        'hook_denied',
      ],
    },
    evidence: {
      kind: 'invariant',
      ref: "E: a payload was refused on its size, on what its leading bytes turned out to be, or by the host's own classifyPayload hook. The bytes decide the media type and the declared content type is never believed, so this is the guard that fires when a request claims image/jpeg and carries something else. Severity warn because a phone sending an unexpected format is ordinary, and because the refusal is already visible to the person holding the phone: the value here is the RATE, which is what tells an operator that a legitimate format is being turned away rather than that somebody is probing. COUNT-ONLY SINCE P2, and the case is not the one its sibling at ai_companion_token_invalid makes. This guard trips PAST the token burn, so K5's anonymous-reach scope has already ended and an attacker cannot reach it without spending a credential this package minted: K5's own rebuttal argues, correctly, that a post-fence guard is not anonymously floodable and should broadcast. What that argument is silent about is the case this rail found, which needs no attacker at all. A deployment whose authorizeHandoff hook denies broadly, or whose acceptedMediaTypes misses the format its fleet of phones actually sends, emits one broadcast warn per LEGITIMATE handoff, and the warn window is shared per severity by thirty AI guards: the flood is the deployment's own traffic, and what it buries is ai_output_dlp_blocked, ai_tool_denied and ai_rowscope_refused for every tenant on the pod. So the registry entry is the only mechanism for this one, and it is why P2's row in the fix order says both halves survive K5. The trip is still counted and still bridged to the per-tenant metric, which is what the RATE sentence above tells an operator to read",
    },
    guardFile: 'src/companion/ai_companion_controller.ts',
    reviewed: '2026-08-28',
    nextReview: '2027-02-28',
  },
  {
    id: 'guard.ai_image_refused',
    pillar: 'guard',
    bugClass: 'untrusted-input',
    failMode: 'closed',
    phase: 'runtime',
    event: 'isthmus:guard:ai_image_refused:rejected',
    severity: 'warn',
    dispatchPolicy: 'count-only',
    reasons: {
      kind: 'derived',
      from: 'AIImageRejectCode',
      why: 'M3 of `16-images.md` made the refusal own its code and `AI_IMAGE_REJECT_CODES` is the array behind it, the identical pair to `AI_ERROR_CODES`/`AIErrorCode`. Seventeen words, one owner, published from two entries already.',
    },
    evidence: {
      kind: 'invariant',
      ref: "M4 of 16-images.md: an image was refused, by its bytes, its format, its geometry, the set's totals or the host preparer, and until this row NO image refusal was counted anywhere. Control grep at the time: emitAiGuardEvent( returned 87 hits in src and 0 in image_gate.ts, image_prepare.ts or the extract image path, while ai_exception.ts's own comment told the reader that a preparer returning junk shows up as a guard nobody can miss rather than as a fatal code. On this rail that sentence was false, and this row is what makes it true. The payload carries the FAULT, so the one question an operator cannot answer from a 400 count is answerable: a burst attributed to the caller is somebody probing with forged headers or a bound set below a real camera, and a burst attributed to the host seam is the deployment's own preparer. WHY IT IS THE PRECONDITION FOR THE CEILINGS and not a nicety: M1 adds three caller-reachable 400s on a rail that had no counter at all, so a ceiling shipped without this is a ceiling nobody can tune, and the user's decision of 2026-11-23 is to ship the counter at an effectively infinite bound and choose the real number off the observed p99. COUNT-ONLY, and the case is M1's rather than an anonymous route's: those three refusals are reachable by any authenticated caller on /ai/extract, the dispatch budget is shared PER SEVERITY across the whole satellite (ai_guard_registry.ts documents it beside dispatchPolicy), so the default broadcast would hand any tenant user a volume knob on the warn window for every tenant on the pod. The trip is still counted and still bridged to the per-tenant metric, so alert on the COUNTER, and the route's rate limiter is what keeps that counter a signal",
    },
    guardFile: 'src/extraction/image_refusal.ts',
    reviewed: '2026-11-23',
    nextReview: '2027-05-23',
  },
] as const satisfies readonly AiGuardRegistryEntryShape[]

/** Compile-time union of all registered AI guard ids. */
export type AiGuardId = (typeof AI_GUARD_REGISTRY)[number]['id']

/** A single registry entry, literal-narrowed. */
export type AiGuardRegistryEntry = (typeof AI_GUARD_REGISTRY)[number]

/**
 * What `metadata.reason` may be for one guard id, resolved off that guard's own entry.
 *
 * B5 of `13-config-boot.md`. `never` for a `'none'` guard is the arm that does the most work:
 * `reason` is optional in the metadata, so a `never` makes passing one a compile error while
 * leaving the 38 silent guards emitting exactly what they emit today.
 *
 * `'derived'` and `'free'` resolve to `string`, which is this mechanism's weak half stated as a
 * type rather than hidden: ten of the sixty-four ids are unnarrowed, each for a reason its own row
 * carries, and {@link AiGuardReasons} argues why copying six foreign unions in here would be worse.
 */
export type AiGuardReasonOf<Id extends AiGuardId> = Extract<
  AiGuardRegistryEntry,
  { id: Id }
>['reasons'] extends infer Reasons
  ? Reasons extends { kind: 'closed'; words: readonly (infer Word)[] }
    ? Word
    : Reasons extends { kind: 'none' }
      ? never
      : string
  : never

// O(1) id lookup, mirroring the kernel's `BY_ID` (packages/core/src/isthmus/
// registry.ts) exactly. Built once at module load from the literal, so
// `aiGuardEntry` on the emit hot path is a Map.get, not an O(n) scan.
const BY_ID = new Map<AiGuardId, AiGuardRegistryEntry>(
  AI_GUARD_REGISTRY.map((entry) => [entry.id, entry])
)

/**
 * The registry read as its SHAPE rather than as its literals.
 *
 * `as const satisfies` gives every entry a literal type carrying only the keys that
 * entry actually wrote, which is what makes the id union exact. The cost is that an
 * OPTIONAL field is not on the union at all unless every entry declares it, so a
 * reader asking "what is this guard's dispatch policy" cannot ask the union without
 * a cast. One widened view, assigned once, keeps that reader honest.
 */
const SHAPED: readonly AiGuardRegistryEntryShape[] = AI_GUARD_REGISTRY

/**
 * How this guard's trip reaches the outside world, with the default spelled out.
 *
 * Omitting the field means `'broadcast'`, and that default lives here rather than at
 * each reader, because a reader that guessed differently would decide that a guard
 * classified attacker-reachable may broadcast after all.
 */
export function aiGuardDispatchPolicy(id: AiGuardId): 'broadcast' | 'count-only' {
  return SHAPED.find((entry) => entry.id === id)?.dispatchPolicy ?? 'broadcast'
}

/** Look up a registry entry by id. Ids are compile-checked, so a miss is a programming error. */
export function aiGuardEntry(id: AiGuardId): AiGuardRegistryEntry {
  const entry = BY_ID.get(id)
  if (!entry) {
    throw new Error(`[ai] unknown AI guard id: ${id}`)
  }
  return entry
}
