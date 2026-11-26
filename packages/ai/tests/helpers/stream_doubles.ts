import { resolveStreamTimeoutMs, type StreamTimeoutMs } from '../../src/config/stream_timeout.js'
import { settledLike } from './quota_holds.js'
import { reservationId } from '@adonisjs-lasagna/sol/metering'
import type { QuotaReservation, SettleOutcome } from '@adonisjs-lasagna/sol/metering'
import { composeSignals } from '@adonisjs-lasagna/sol/egress'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'
import { completedValue, fakeExtensionRun } from './extension_run.js'
import StreamExtensionService, {
  type StreamBreaker,
  type StreamProducer,
  type StreamQuota,
  type StreamTarget,
} from '../../src/stream/stream_extension.js'
import ProviderCircuit, {
  resolveProviderCircuitSettings,
  type ProviderCircuitKey,
  type ProviderCircuitSettings,
} from '../../src/egress/provider_circuit.js'
import type { StreamFragment } from '../../src/config/ai_provider_contract.js'
import { FakeSseSink } from './fake_sse_sink.js'

export const fakeTenant = { id: 't1' } as unknown as TenantModelContract

/** A StreamTarget backed by a fake sink with a controllable disconnect signal. */
export class FakeStreamTarget implements StreamTarget {
  readonly sink = new FakeSseSink()
  flushed = false
  disposedDisconnect = false
  readonly #disconnect = new AbortController()

  flushHeaders(): void {
    this.flushed = true
  }

  disconnect(): { signal: AbortSignal; dispose: () => void } {
    return {
      signal: this.#disconnect.signal,
      dispose: () => {
        this.disposedDisconnect = true
      },
    }
  }

  /** Simulate the client dropping the socket. */
  abortDisconnect(): void {
    this.#disconnect.abort()
  }

  get output(): string {
    return this.sink.output
  }
}

/** A quota seam double: records settles + releases, can inject failures. */
export class FakeQuota implements StreamQuota {
  reserveError: unknown
  settleError: unknown
  releaseError: unknown
  readonly settles: number[] = []
  releases = 0
  /**
   * Reserve attempts, so a spec can assert a refusal cost zero held budget. Named
   * `reserveCalls` rather than `reserves` because `RecordingQuota` already owns
   * `reserves` as the list of worst cases it saw.
   */
  reserveCalls = 0

  readonly reservation: QuotaReservation = {
    kind: 'held',
    id: reservationId('r1'),
    tenantId: 't1',
    quota: 'ai',
    period: '2026-07-01',
    worstCase: 100,
    ttlMs: 60,
    operatorCeiling: false,
  }

  async reserve(): Promise<QuotaReservation> {
    this.reserveCalls += 1
    if (this.reserveError) throw this.reserveError
    return this.reservation
  }

  async settle(reservation: QuotaReservation, cumulativeUsed: number): Promise<SettleOutcome> {
    if (this.settleError) throw this.settleError
    this.settles.push(cumulativeUsed)
    return settledLike(reservation, cumulativeUsed)
  }

  async release(): Promise<number> {
    if (this.releaseError) throw this.releaseError
    this.releases += 1
    return 0
  }
}

/** A breaker seam double. */
export class FakeBreaker implements StreamBreaker {
  open = false
  /**
   * Something OTHER than an open rejection, for C5 (D2-I6)'s second classifier arm.
   *
   * A breaker that cannot decide is a different fact from a breaker that decided no, and
   * until the classifier existed the two were indistinguishable from outside: a bare
   * `catch { return { failed: 'provider_unavailable' } }` answered for both. A double that
   * can only be open is a double no case for the other arm can be written against.
   */
  failWith: unknown

  async run(): Promise<void> {
    if (this.failWith !== undefined) throw this.failWith
    if (this.open) {
      throw Object.assign(new Error('breaker open'), { code: 'EOPENBREAKER' })
    }
  }
}

/** An error carrying a stable core exception code, for the reserve-failure paths. */
export function codedError(code: string): Error {
  return Object.assign(new Error(code), { code })
}

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/** Stands in for core's ExtensionTimeoutError so the unit tests need no core barrel. */
export class FakeTimeoutError extends Error {}
export const isFakeTimeout = (error: unknown): boolean => error instanceof FakeTimeoutError

/**
 * A faithful mimic of core's `executeExtension` for the unit tier: it composes
 * the caller signal with an internal timeout controller on BOTH paths (including
 * the no-timeout fast path, the PR-5 behavior), and rejects with a
 * {@link FakeTimeoutError} when the deadline wins. Uses the real (redis-free)
 * `composeSignals` from `/signals`.
 */
export const fakeRunExtension: RunExtension = async (fn, options) => {
  const controller = new AbortController()
  const signal = composeSignals([controller.signal, options.signal]) ?? controller.signal
  const run = fakeExtensionRun(signal)
  if (!options.timeoutMs) return completedValue(await fn(run))
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => {
      controller.abort()
      reject(new FakeTimeoutError(`timed out after ${options.timeoutMs}ms`))
    }, options.timeoutMs)
  })
  try {
    return completedValue(await Promise.race([fn(run), timeout]))
  } finally {
    if (timer) clearTimeout(timer)
  }
}

/**
 * The deadline a spec streams under, minted through the one mint.
 *
 * C4 (D2-I4) made `StreamExtensionOptions.timeoutMs` required and branded, so no spec can
 * supply a bare number and none can leave it out. The default here is the package ceiling,
 * which is what a host that configures nothing now gets; a spec that wants the deadline to
 * actually fire passes a small one, and the floor of `MIN_AI_STREAM_TIMEOUT_MS` being ONE is
 * what keeps that reachable from a unit tier.
 *
 * It goes through `resolveStreamTimeoutMs` rather than a cast on purpose. A cast here would be
 * the forged brand `check-ai-stream-timeout-mint.mjs` exists to refuse, and a helper that
 * forges what production mints is a harness agreeing with a paraphrase of the thing under
 * test, which is the shape K1 measured in the conformance suite.
 */
export function testStreamTimeout(ms?: number): StreamTimeoutMs {
  return resolveStreamTimeoutMs(ms)
}

/** The circuit key every spec streams under unless it is specifically testing key scoping. */
export const testCircuitKey: ProviderCircuitKey = {
  provider: 'test-provider',
  keyFingerprint: 'test-key-fingerprint',
}

/**
 * A REAL {@link ProviderCircuit} on a deterministic clock, so a spec that does not care
 * about the breaker gets one that never refuses, and a spec that does care can drive it
 * by hand. It is the production class rather than a stub on purpose: a stub would let the
 * plug points drift away from the state machine they are supposed to be talking to.
 */
export function testCircuit(
  overrides: Partial<ProviderCircuitSettings> = {},
  now: () => number = () => Date.now()
): ProviderCircuit {
  return new ProviderCircuit({
    settings: { ...resolveProviderCircuitSettings(undefined), ...overrides },
    now,
  })
}

/** Build a StreamExtensionService wired with the fake runner + timeout classifier. */
export function makeService(
  quota: FakeQuota = new FakeQuota(),
  breaker: FakeBreaker = new FakeBreaker(),
  circuit: ProviderCircuit = testCircuit()
): {
  svc: StreamExtensionService
  quota: FakeQuota
  breaker: FakeBreaker
  circuit: ProviderCircuit
} {
  const svc = new StreamExtensionService({
    quota,
    breaker,
    circuit,
    runExtension: fakeRunExtension,
    isTimeoutError: isFakeTimeout,
  })
  return { svc, quota, breaker, circuit }
}

/** Recorded telemetry, for asserting the observability contract. */
export interface ObservabilityCapture {
  metrics: { tenantId: string; name: string; value: number }[]
  spans: { name: string; attrs: Record<string, string | number | boolean> }[]
}

/** A service wired with capturing telemetry doubles. */
export function makeObservableService(
  quota: FakeQuota = new FakeQuota(),
  breaker: FakeBreaker = new FakeBreaker(),
  circuit: ProviderCircuit = testCircuit()
): { svc: StreamExtensionService; quota: FakeQuota; capture: ObservabilityCapture } {
  const capture: ObservabilityCapture = { metrics: [], spans: [] }
  const svc = new StreamExtensionService({
    quota,
    breaker,
    circuit,
    runExtension: fakeRunExtension,
    isTimeoutError: isFakeTimeout,
    emitMetric: (tenantId, name, value) => {
      capture.metrics.push({ tenantId, name, value })
    },
    withSpan: (name, attrs, fn) => {
      capture.spans.push({ name, attrs })
      return fn()
    },
  })
  return { svc, quota, capture }
}

/** A producer that yields the given fragments, honoring the abort signal. */
export function fragmentsProducer(fragments: StreamFragment[]): StreamProducer {
  return async function* (signal: AbortSignal) {
    for (const fragment of fragments) {
      if (signal.aborted) return
      yield fragment
    }
  }
}

/**
 * A producer that yields fragments and runs `afterFirst` right after the first
 * yield (so a test can trip a liveness / disconnect abort mid-stream), then
 * honors the signal on the next pull.
 */
export function hookedProducer(
  fragments: StreamFragment[],
  afterFirst: () => void
): StreamProducer {
  return async function* (signal: AbortSignal) {
    let i = 0
    for (const fragment of fragments) {
      if (signal.aborted) return
      yield fragment
      if (i === 0) afterFirst()
      i += 1
    }
  }
}
