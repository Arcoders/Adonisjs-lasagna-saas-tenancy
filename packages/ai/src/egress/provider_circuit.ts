import { createHash, createHmac, randomBytes } from 'node:crypto'
import AIException, { type AIErrorCode } from '../runtime/ai_exception.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import {
  AI_PROVIDER_CIRCUIT_OPEN_METRIC,
  DEFAULT_AI_PROVIDER_CIRCUIT_ERROR_RATE,
  DEFAULT_AI_PROVIDER_CIRCUIT_OPEN_MS,
  DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_RATE,
  DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS,
  DEFAULT_AI_PROVIDER_CIRCUIT_VOLUME_THRESHOLD,
  DEFAULT_AI_PROVIDER_CIRCUIT_WINDOW_MS,
  MAX_AI_PROVIDER_CIRCUIT_KEYS,
  MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS,
} from '../config/constants.js'
import type { AIProviderCircuitConfig, RerouteResolver } from '../config/define_config.js'

/**
 * The AI satellite's own circuit breaker over provider egress.
 *
 * Core's `CircuitBreakerService` is not this and never was: its probe is `SELECT 1`
 * against the tenant's Postgres, so it answers "is this tenant's database alive"
 * and cannot observe an LLM at all. It stays exactly where it is, as a legitimate
 * pre-flight. This one is observed from real provider outcomes instead, so a
 * provider that is failing or has slowed to a crawl stops being dialed.
 *
 * Three properties are load-bearing and each is easy to get wrong:
 *
 * It is keyed on the CREDENTIAL, not the tenant. A shared operator key aggregates
 * every tenant's observations, so it reaches the volume threshold quickly and trips
 * while the outage is still happening; a BYOK key gets its own circuit and a tenant
 * with a broken key cannot open anybody else's. Keying per tenant would need
 * `tenants x volumeThreshold` observations and would simply never trip for the small
 * tenants who most need it.
 *
 * The credential never leaves this module. The map key holds the fingerprint, but
 * everything that faces outward (a guard event, a metric label, the doctor check, a
 * snapshot) carries {@link circuitToken}'s opaque `ctok_` tag instead. The reason is
 * blunt: an unauthenticated `/metrics` scrape that listed key fingerprints would be a
 * credential inventory, which is a worse leak than the outage the breaker exists for.
 *
 * The latency arm measures TIME TO FIRST FRAGMENT and trips on a slow-call RATE, not
 * on a percentile. Total stream duration is dominated by how long the answer is, so a
 * threshold on it opens the circuit on a long answer. And at a 20-observation window a
 * "p99" is just the maximum, so one slow reply would open the circuit; a rate over the
 * same window is the property actually wanted and no single outlier can reach it.
 */

export type ProviderCircuitState = 'closed' | 'open' | 'half_open'

/** What identifies a circuit: the provider and the credential it dials with. */
export interface ProviderCircuitKey {
  readonly provider: string
  /** The provider's one-way key fingerprint, or its name when it exposes none. */
  readonly keyFingerprint: string
}

/**
 * One observation of a logical provider call. `ttfbMs` is time to first fragment on a
 * success, and time to the failure on a failure, which is the same clock either way.
 */
export type ProviderOutcome =
  | { readonly kind: 'success'; readonly ttfbMs: number }
  | { readonly kind: 'failure'; readonly ttfbMs: number; readonly code: AIErrorCode }

/** A circuit as an outside reader may see it: no credential, no fingerprint. */
export interface ProviderCircuitSample {
  /** The opaque per-process tag. Stable for a given credential, reversible by nobody. */
  readonly circuitId: string
  readonly provider: string
  readonly state: ProviderCircuitState
  /** Observations retained in the current window. */
  readonly observations: number
  readonly failures: number
  readonly slow: number
  /** Milliseconds until the circuit next admits a probe, or null when it is closed. */
  readonly retryAfterMs: number | null
}

/**
 * The narrow seam every egress path holds, satisfied by {@link ProviderCircuit}.
 *
 * Call sites take it as a REQUIRED dependency, never an optional one. An optional
 * circuit would mean "none wired implies admit everything", which is the silent
 * fail-open this whole wave exists to remove; turning the breaker off is a property of
 * the circuit object (`config.ai.providerCircuit.enabled`) rather than of whether one
 * was passed, so the posture is always visible in config and in the doctor report.
 */
export interface ProviderCircuitSeam {
  /**
   * Throws `provider_circuit_open` when the credential's circuit refuses, and otherwise hands
   * back the admission {@link ProviderCircuitSeam.record} requires.
   */
  admit(key: ProviderCircuitKey, tenantId: string): ProviderAdmission
  /**
   * Total, never throws. Called exactly once per logical call, with the admission THAT call was
   * let through on: an outcome with no admission is an outcome nobody can place in a state.
   */
  record(admission: ProviderAdmission, outcome: ProviderOutcome): void
}

/**
 * The read-only half, for a caller deciding where to route rather than whether to
 * dial. It is deliberately a different seam from {@link ProviderCircuitSeam}: an
 * egress path must hold something that can REFUSE, and a router must hold something
 * that cannot, because a router asks about several credentials per request and
 * `admit` would spend a recovering provider's one half-open probe on a candidate it
 * was only considering.
 */
export interface ProviderHealthReader {
  /** The effective state right now, without claiming the probe. See {@link ProviderCircuit.state}. */
  state(key: ProviderCircuitKey): ProviderCircuitState
}

/** The resolved, bounded settings the circuit runs on. See {@link resolveProviderCircuitSettings}. */
export interface ProviderCircuitSettings {
  readonly enabled: boolean
  readonly windowMs: number
  readonly volumeThreshold: number
  readonly errorRateThreshold: number
  readonly slowTtfbMs: number
  readonly slowRateThreshold: number
  readonly openMs: number
  /** Whether an open circuit may re-route to another allow-listed provider. Read by the gateway. */
  readonly reroute: boolean
  /**
   * The per-tenant consent hook that narrows {@link reroute}, when the host wired one.
   *
   * Resolved onto the settings rather than read out of `config.ai` at the point of
   * use, so the flag and the hook that qualifies it come from ONE object. They were
   * briefly read from two, and the two disagree in every test that builds a circuit
   * with settings directly: the flag said re-routing was on and the consent lookup,
   * reading the raw config, found no `providerCircuit` block at all and answered no.
   */
  readonly rerouteResolver: RerouteResolver | undefined
}

export interface ProviderCircuitDeps {
  readonly settings: ProviderCircuitSettings
  /** Clock seam, so the state machine is testable without waiting in real time. */
  readonly now?: () => number
  /** Per-tenant integer metrics. Best-effort: a failure here can never touch the request. */
  readonly emitMetric?: (tenantId: string, name: string, value: number) => void
}

interface Observation {
  readonly at: number
  readonly ok: boolean
  readonly ttfbMs: number
}

interface CircuitEntry {
  readonly provider: string
  observations: Observation[]
  /** When the circuit opened, or undefined while it is closed. */
  openedAt: number | undefined
  /** When the half-open probe was admitted, so a probe that never reports cannot wedge it. */
  probeStartedAt: number | undefined
  lastTouchedAt: number
}

/**
 * The proof that a call was admitted, and the only thing `record` accepts.
 *
 * ## The defect, and it is one field with one reader
 *
 * `record(key, outcome)` took a KEY, so any outcome could be folded into any state. In
 * `half_open` that is the whole bug: a call admitted BEFORE the window opened, whose verdict
 * predates the open decision, closed the circuit on success exactly as a probe would. The `open`
 * arm already discards such a verdict and says why; the half-open arm could not, because
 * nothing in its argument said whether this caller held the probe.
 *
 * ## Why a brand rather than a field
 *
 * A plain `{ admittedAt, holdsProbe }` interface is constructible by anybody, which the first
 * design did and `00-foundation.md` calls its fourth trap: a double or a later call site writes
 * the object it needs, `holdsProbe: true` included, and the compiler agrees. The brand key is a
 * module-local `unique symbol` exported NOWHERE, so the type has exactly one inhabitant
 * outside this file, which is whatever `admit` or {@link admissionFor} returned.
 */
declare const PROVIDER_ADMISSION: unique symbol

export interface ProviderAdmission {
  readonly [PROVIDER_ADMISSION]: true
  /** The credential this admission is about. `record` reads it instead of taking a key. */
  readonly key: ProviderCircuitKey
  /** When the gate let this call through, for the lease the half-open arm reads. */
  readonly admittedAt: number
  /**
   * True only for the ONE caller the half-open window let through as its probe.
   *
   * Every other admission is false, including one from a closed circuit, and that is not a
   * default: a closed circuit holds no probe, so a verdict arriving after it opened and reached
   * half-open must not be the thing that closes it again.
   */
  readonly holdsProbe: boolean
}

/**
 * Mint an admission without going through the gate: the seam a test double needs.
 *
 * It is exported because the alternative is worse. Doubles have to produce the type somehow, and
 * the two ways that do not involve a named function are a cast, which the scan refuses, or making
 * the brand nameable, which removes the invariant. A named mint is a thing a reader can grep for,
 * and `check-ai-invariant-9.mjs` holds that the brand symbol is declared in exactly one file.
 */
export function admissionFor(
  key: ProviderCircuitKey,
  options: { readonly holdsProbe: boolean; readonly admittedAt?: number }
): ProviderAdmission {
  return {
    key,
    admittedAt: options.admittedAt ?? Date.now(),
    holdsProbe: options.holdsProbe,
  } as ProviderAdmission
}
const TOKEN_PREFIX = 'ctok_'
const TOKEN_HEX_CHARS = 12

let cachedTokenKey: Buffer | undefined

/**
 * The tokenizing key, derived from `APP_KEY` when it is set so a fleet agrees on a
 * circuit's tag and an operator can correlate the same circuit across replicas, and a
 * per-process random salt otherwise. Reading the env is not a `getConfig()` read, which
 * matters because a guard may trip before the app exists.
 */
function tokenKey(): Buffer {
  if (cachedTokenKey) return cachedTokenKey
  const appKey = process.env.APP_KEY
  cachedTokenKey = appKey
    ? createHash('sha256').update(`lasagna:ai:provider-circuit-token:v1\0${appKey}`).digest()
    : randomBytes(32)
  return cachedTokenKey
}

/**
 * The outward-facing name of a circuit: `ctok_<hex>`, an HMAC of the provider and its key
 * fingerprint. This is what goes in a guard event, a metric label, a snapshot and the
 * doctor report. The fingerprint itself never appears in any of them, which is the whole
 * point: a scrape of the metrics endpoint must not become a list of the credentials this
 * process holds. Mirrors the kernel's `tokenizeTenantId` discipline.
 */
export function circuitToken(key: ProviderCircuitKey): string {
  const mac = createHmac('sha256', tokenKey())
    .update(`${key.provider}\0${key.keyFingerprint}`)
    .digest('hex')
  return `${TOKEN_PREFIX}${mac.slice(0, TOKEN_HEX_CHARS)}`
}

/** The token prefix, exported so specs and log readers can recognise one. */
export { TOKEN_PREFIX as PROVIDER_CIRCUIT_TOKEN_PREFIX }

/**
 * The error codes that say something about a PROVIDER's health, as opposed to something
 * about the request or about our own configuration.
 *
 * Keeping this narrow is load-bearing, and it is the single list every egress path reads.
 * The circuit is keyed on the credential, so a shared operator key aggregates every
 * tenant's observations: if a model allow-list refusal (`provider_not_allowed`) or a
 * blocked BYOK endpoint counted as a failure, one tenant asking for a model they are not
 * allowed could open the circuit that every other tenant on that key streams through.
 * Those are config faults with their own refusals and their own doctor checks, and they
 * are permanently true rather than transient, which is what makes them wrong for a
 * breaker. A 429 does belong here: a provider rate-limiting us is a health signal, and
 * backing off is the correct response to it.
 */
const PROVIDER_HEALTH_CODES: ReadonlySet<AIErrorCode> = new Set<AIErrorCode>([
  'provider_unavailable',
  'rate_limited',
])

/**
 * The code to record on the circuit for a failed egress, or undefined when the failure
 * was not the provider's to own. See {@link PROVIDER_HEALTH_CODES}.
 */
export function providerHealthCode(code: AIErrorCode): AIErrorCode | undefined {
  return PROVIDER_HEALTH_CODES.has(code) ? code : undefined
}

/** The internal map key. Never leaves the module; {@link circuitToken} is what does. */
function mapKey(key: ProviderCircuitKey): string {
  return `${key.provider}\0${key.keyFingerprint}`
}

/**
 * Fold the host's `config.ai.providerCircuit` into resolved settings. Absent means the
 * defaults, and the defaults have the breaker ON: a breaker that ships off is a breaker
 * that does not exist, and `volumeThreshold` is what makes that safe rather than reckless.
 * Shape validation lives in `validate_config.ts` and aborts boot, so by the time this runs
 * every present value is already known good; the clamps here are the second line.
 */
export function resolveProviderCircuitSettings(
  config: AIProviderCircuitConfig | undefined
): ProviderCircuitSettings {
  return {
    enabled: config?.enabled !== false,
    windowMs: config?.windowMs ?? DEFAULT_AI_PROVIDER_CIRCUIT_WINDOW_MS,
    volumeThreshold: config?.volumeThreshold ?? DEFAULT_AI_PROVIDER_CIRCUIT_VOLUME_THRESHOLD,
    errorRateThreshold: config?.errorRateThreshold ?? DEFAULT_AI_PROVIDER_CIRCUIT_ERROR_RATE,
    slowTtfbMs: config?.slowTtfbMs ?? DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_TTFB_MS,
    slowRateThreshold: config?.slowRateThreshold ?? DEFAULT_AI_PROVIDER_CIRCUIT_SLOW_RATE,
    openMs: config?.openMs ?? DEFAULT_AI_PROVIDER_CIRCUIT_OPEN_MS,
    reroute: config?.reroute === true,
    rerouteResolver: config?.rerouteResolver,
  }
}

/**
 * The circuit registry: one state machine per (provider, credential), bounded.
 *
 * Stateful and Map-backed, so it is a container singleton resolved through
 * `container.make` and never `new`-ed per request (the platform rule the architectural
 * specs enforce for this class of service).
 */
export default class ProviderCircuit {
  readonly #settings: ProviderCircuitSettings
  readonly #now: () => number
  readonly #emitMetric: (tenantId: string, name: string, value: number) => void
  readonly #circuits = new Map<string, CircuitEntry>()
  /** How many circuits were evicted at the key cap. Observability for a pathological fleet. */
  #evictions = 0

  constructor(deps: ProviderCircuitDeps) {
    this.#settings = deps.settings
    this.#now = deps.now ?? (() => Date.now())
    this.#emitMetric = deps.emitMetric ?? (() => {})
  }

  get settings(): ProviderCircuitSettings {
    return this.#settings
  }

  get evictions(): number {
    return this.#evictions
  }

  /**
   * The effective state right now, without touching anything. An open circuit whose
   * window has elapsed reads `half_open` here, and only {@link admit} actually claims
   * the probe, so a caller can ask "should I re-route" without consuming the one probe
   * a recovering provider gets.
   */
  state(key: ProviderCircuitKey): ProviderCircuitState {
    if (!this.#settings.enabled) return 'closed'
    const entry = this.#circuits.get(mapKey(key))
    if (!entry) return 'closed'
    return this.#stateOf(entry, this.#now())
  }

  /**
   * How long until this circuit next admits, in whole seconds, or undefined when it is
   * not open. Feeds the `Retry-After` on the refusal, so a client backs off for about as
   * long as the breaker will actually hold rather than guessing.
   */
  retryAfterSeconds(key: ProviderCircuitKey): number | undefined {
    const ms = this.#nextAdmitAtMs(this.#circuits.get(mapKey(key)), this.#now())
    return ms === null ? undefined : Math.max(1, Math.ceil(ms / 1000))
  }

  /**
   * The gate. Returns cleanly when the call may proceed, and throws
   * `provider_circuit_open` (503, retryable) when it may not.
   *
   * It runs BEFORE the quota reservation on every path, so a refused request costs zero
   * reserved budget. Half-open admits exactly one probe: the second concurrent caller is
   * refused, because letting a herd through on the first hint of recovery is how a
   * recovering provider gets knocked over again. The probe carries a lease of one open
   * window, so a probe whose process died mid-call cannot wedge the circuit forever.
   */
  admit(key: ProviderCircuitKey, tenantId: string): ProviderAdmission {
    const now = this.#now()
    // A DISABLED CIRCUIT STILL HANDS BACK AN ADMISSION, and `holdsProbe` is false: there is no
    // window, so nothing holds a probe. Returning something unbranded here, or nothing at all,
    // would make every call site that records carry a branch for a posture the config owns.
    if (!this.#settings.enabled) return admissionFor(key, { holdsProbe: false, admittedAt: now })
    const entry = this.#circuits.get(mapKey(key))
    if (!entry) return admissionFor(key, { holdsProbe: false, admittedAt: now })

    const state = this.#stateOf(entry, now)
    if (state === 'closed') return admissionFor(key, { holdsProbe: false, admittedAt: now })

    if (state === 'half_open') {
      const probeFree =
        entry.probeStartedAt === undefined || now - entry.probeStartedAt >= this.#settings.openMs
      if (probeFree) {
        entry.probeStartedAt = now
        entry.lastTouchedAt = now
        // THE ONE ADMISSION THAT HOLDS THE PROBE. Its verdict is the only one the half-open arm
        // may fold in, which is what makes "exactly one probe" a property of the recording side
        // too and not just of the gate.
        return admissionFor(key, { holdsProbe: true, admittedAt: now })
      }
    }

    this.#refuse(key, entry, tenantId, now)
  }

  /**
   * Record the outcome of one LOGICAL call. Total: it never throws, because a breaker
   * that can break the path it protects is worse than no breaker.
   *
   * "Logical" is the subtle part. If an adapter retries internally, or a tool loop makes
   * five provider round trips inside one request, that is still ONE observation. Recording
   * per attempt would let a single flaky call multiply the failure count by the retry
   * factor, and the breaker would then be tripping on its own retry policy rather than on
   * the provider's health. The plug points enforce this structurally by recording once per
   * `stream()` / `embed()` call rather than inside the loops.
   */
  record(admission: ProviderAdmission, outcome: ProviderOutcome): void {
    if (!this.#settings.enabled) return
    try {
      const now = this.#now()
      const key = admission.key
      const entry = this.#ensure(key, now)
      const state = this.#stateOf(entry, now)

      if (state === 'open') {
        // The call was admitted before the circuit opened. Its verdict predates the open
        // decision, so folding it in would either extend or cut short a window that was
        // already decided. The half-open probe is the one sanctioned way back.
        entry.lastTouchedAt = now
        return
      }

      if (state === 'half_open') {
        // THE FIELD WITH ONE READER, AND THIS IS IT. A verdict from a call that does not hold
        // the probe predates the open decision exactly as the `open` arm above says, and
        // folding it in closed the circuit on a success that proved nothing about recovery.
        // Discarded here the same way, with the lease in `admit` stopping a wedge.
        if (!admission.holdsProbe) {
          entry.lastTouchedAt = now
          return
        }
        if (outcome.kind === 'success') {
          entry.openedAt = undefined
          entry.probeStartedAt = undefined
          entry.observations = []
        } else {
          entry.openedAt = now
          entry.probeStartedAt = undefined
          entry.observations = []
        }
        entry.lastTouchedAt = now
        return
      }

      entry.observations.push({
        at: now,
        ok: outcome.kind === 'success',
        ttfbMs: outcome.ttfbMs,
      })
      entry.lastTouchedAt = now
      this.#prune(entry, now)
      this.#evaluate(entry, now)
    } catch {
      // Total by contract. There is no failure mode here worth surfacing into a request.
    }
  }

  /** Every tracked circuit, credential-free, for the doctor check and the metrics seam. */
  snapshot(): readonly ProviderCircuitSample[] {
    const now = this.#now()
    const samples: ProviderCircuitSample[] = []
    for (const [key, entry] of this.#circuits) {
      const parts = key.split('\0')
      const circuitKey: ProviderCircuitKey = {
        provider: parts[0] ?? entry.provider,
        keyFingerprint: parts[1] ?? '',
      }
      this.#prune(entry, now)
      samples.push({
        circuitId: circuitToken(circuitKey),
        provider: entry.provider,
        state: this.#stateOf(entry, now),
        observations: entry.observations.length,
        failures: entry.observations.filter((o) => !o.ok).length,
        slow: entry.observations.filter((o) => o.ttfbMs > this.#settings.slowTtfbMs).length,
        retryAfterMs: this.#nextAdmitAtMs(entry, now),
      })
    }
    return samples
  }

  /** Test seam: forget every circuit so a spec starts from a clean process. */
  reset(): void {
    this.#circuits.clear()
    this.#evictions = 0
  }

  #refuse(key: ProviderCircuitKey, entry: CircuitEntry, tenantId: string, now: number): never {
    // No `??` here, and the deletion is the point: the fallback fired only for an entry with no
    // `openedAt`, which is a CLOSED circuit, and nothing refuses from one. The arm was
    // unreachable and its value was a whole window regardless of where the real one stood.
    const retryAfterMs = this.#nextAdmitAtMs(entry, now) ?? 0
    const retryAfterSeconds = Math.max(1, Math.ceil(retryAfterMs / 1000))
    emitAiGuardEvent('guard.ai_provider_circuit_open', {
      tenantId,
      metadata: {
        provider: key.provider.slice(0, AI_GUARD_METADATA_MAX_CHARS),
        circuit: circuitToken(key),
      },
    })
    try {
      this.#emitMetric(tenantId, AI_PROVIDER_CIRCUIT_OPEN_METRIC, 1)
    } catch {
      /* metrics are best-effort */
    }
    throw new AIException(
      'provider_circuit_open',
      `Refusing to dial ${key.provider}: its health circuit is open`,
      { retryAfterSeconds }
    )
  }

  #ensure(key: ProviderCircuitKey, now: number): CircuitEntry {
    const id = mapKey(key)
    const existing = this.#circuits.get(id)
    if (existing) return existing
    if (this.#circuits.size >= MAX_AI_PROVIDER_CIRCUIT_KEYS) this.#evict(now)
    const entry: CircuitEntry = {
      provider: key.provider,
      observations: [],
      openedAt: undefined,
      probeStartedAt: undefined,
      lastTouchedAt: now,
    }
    this.#circuits.set(id, entry)
    return entry
  }

  /**
   * Make room at the key cap. Closed circuits go first: evicting an OPEN one would
   * silently re-admit traffic to a provider we already know is down, which is the exact
   * failure the breaker exists to prevent. Only when every tracked circuit is open (a
   * fleet-wide outage across a thousand credentials) does the oldest one go, and the
   * eviction count is what makes that visible rather than mysterious.
   */
  #evict(now: number): void {
    let victim: string | undefined
    let victimTouched = Number.POSITIVE_INFINITY
    let fallback: string | undefined
    let fallbackTouched = Number.POSITIVE_INFINITY
    for (const [id, entry] of this.#circuits) {
      if (entry.lastTouchedAt < fallbackTouched) {
        fallbackTouched = entry.lastTouchedAt
        fallback = id
      }
      if (this.#stateOf(entry, now) === 'closed' && entry.lastTouchedAt < victimTouched) {
        victimTouched = entry.lastTouchedAt
        victim = id
      }
    }
    const doomed = victim ?? fallback
    if (doomed !== undefined) {
      this.#circuits.delete(doomed)
      this.#evictions += 1
    }
  }

  #stateOf(entry: CircuitEntry, now: number): ProviderCircuitState {
    if (entry.openedAt === undefined) return 'closed'
    return now - entry.openedAt < this.#settings.openMs ? 'open' : 'half_open'
  }

  /**
   * When this circuit next admits, in milliseconds from `now`, or null when it already does.
   *
   * ONE READER FOR ONE QUANTITY, which is the second half of W3. Three places answered this
   * question: `#refuse` computed it and then widened it with `?? this.#settings.openMs`,
   * `retryAfterSeconds` computed it, and `snapshot` computed it. The `??` is the one worth
   * naming: it fired exactly when the entry had no `openedAt`, which means the circuit is CLOSED,
   * so a refusal that could not say when it would clear told the client to wait a whole open
   * window. Nothing refuses from a closed circuit, so that arm was unreachable and its value was
   * wrong anyway.
   *
   * The honest residue, in W3's own words: a second computation of the same quantity is still
   * writable. `ai_circuit_admission_is_single_sourced.spec.ts` permits `openedAt +` only inside
   * this function and no `??` inside `#refuse`, and an author writing `entry.openedAt` on one
   * line and `+ openMs` on the next is not seen.
   */
  #nextAdmitAtMs(entry: CircuitEntry | undefined, now: number): number | null {
    if (!entry || entry.openedAt === undefined) return null
    const remaining = entry.openedAt + this.#settings.openMs - now
    return remaining > 0 ? remaining : 0
  }

  /** Drop observations that fell out of the window, then off the front at the retention cap. */
  #prune(entry: CircuitEntry, now: number): void {
    const cutoff = now - this.#settings.windowMs
    let first = 0
    while (first < entry.observations.length && entry.observations[first]!.at <= cutoff) first += 1
    if (first > 0) entry.observations = entry.observations.slice(first)
    const overflow = entry.observations.length - MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS
    if (overflow > 0) entry.observations = entry.observations.slice(overflow)
  }

  /**
   * Both arms, gated on volume. Below `volumeThreshold` nothing can open the circuit, no
   * matter how bad the sample reads, because two failures out of two is not evidence about
   * a provider, it is evidence about two requests.
   */
  #evaluate(entry: CircuitEntry, now: number): void {
    const total = entry.observations.length
    if (total < this.#settings.volumeThreshold) return

    let failures = 0
    let slow = 0
    for (const observation of entry.observations) {
      if (!observation.ok) failures += 1
      if (observation.ttfbMs > this.#settings.slowTtfbMs) slow += 1
    }

    const failing = failures / total > this.#settings.errorRateThreshold
    const stalling = slow / total > this.#settings.slowRateThreshold
    if (failing || stalling) {
      entry.openedAt = now
      entry.probeStartedAt = undefined
      entry.observations = []
    }
  }
}
