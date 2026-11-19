import { SafeFetchError, type SAFE_FETCH_FAILURE_KINDS } from '@adonisjs-lasagna/sol/egress'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'
import { AI_PROVIDER_AUTH_REJECTED_METRIC } from '../config/constants.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { countAiMetric } from '../guards/ai_metric_counters.js'
import type { AIErrorCode } from '../runtime/ai_exception.js'
import type { AIProbeReason } from '../config/ai_provider_contract.js'

/**
 * The one function in `packages/ai/src` that turns a foreign value into an `AIErrorCode` or an
 * `AIProbeReason`, and the two tables it reads.
 *
 * ## The defect, and it is one habit in seven places
 *
 * Seven locations were seven copies of reading a many-membered foreign domain through a single
 * boolean, two of them the same expression written twice under a comment saying they must not
 * diverge. The sharpest one was the HTTP arm: `res.status === 429 ? 'rate_limited' :
 * 'provider_unavailable'`, which makes every 4xx a PROVIDER-HEALTH code. A vendor 400 or a rejected
 * credential is permanently true and belongs to the caller, and feeding it to the breaker means a
 * retrying client manufactures the failures that open a circuit every tenant on that key streams
 * through. That is the amplifying loop `05-egress.md` says cannot be closed additively: the whole
 * defect is the status the client is given.
 *
 * ## What forces the shape rather than documenting it
 *
 * The HTTP arm is a `Record` over {@link EGRESS_HTTP_CLASSES}, so a new class with no verdict is a
 * compile error. The transport arm is a `Record` over the kernel's own closed
 * `SAFE_FETCH_FAILURE_KINDS`, so the day the kernel adds a sixth kind this package fails to compile
 * rather than folding it into an unreachable arm, which is exactly how `tls` got lost once and how
 * `too-large` got lost again: a switch is ALLOWED to be non-exhaustive, and both times the refusal
 * fell through to a rethrow and reached the gateway with no AI code at all.
 *
 * **Health is DERIVED and never declared.** No row here says "this is a health code": the verdict
 * carries a code and `providerHealthCode` answers that question from the one set that owns it. A
 * second table claiming it is how the two drift.
 *
 * ## What is only a red guard, in those words
 *
 * The ternary reintroduced at a call site is caught by
 * `ai_egress_verdict_is_single_sourced.spec.ts`, not by the compiler, and a determined author can
 * build the code string some other way. What the shape rule buys over the literal ban the review
 * killed is that it fires on the defect and stays silent on every legitimate vendor-vocabulary
 * literal, so it needs no exemption list to hollow it out.
 */
export const EGRESS_HTTP_CLASSES = ['ok', 'timeout', 'rate_limited', 'client', 'server'] as const

export type EgressHttpClass = (typeof EGRESS_HTTP_CLASSES)[number]

/**
 * Which class a status belongs to, and the only place a number becomes a word.
 *
 * 408 is its own class rather than part of `client`, because a request timeout is the one 4xx that
 * says nothing about the request: the server ran out of time, which may clear on the next attempt
 * and is therefore the one 4xx that stays a health code. 429 is its own for the opposite reason: it
 * is the provider telling us the rate, which is health information with a remedy of its own.
 *
 * A status outside 100 to 599 is `server`, which is the fail-closed reading: a transport that hands
 * back 0 or 999 is not something to tell the caller they can fix.
 */
export function egressHttpClassOf(status: number): EgressHttpClass {
  if (status >= 200 && status < 300) return 'ok'
  if (status === 408) return 'timeout'
  if (status === 429) return 'rate_limited'
  if (status >= 400 && status < 500) return 'client'
  return 'server'
}

/** Whatever just failed on the wire, in the four shapes this package can meet. */
export type EgressFailure =
  /** A head came back and it was not 2xx. */
  | { readonly kind: 'http'; readonly status: number }
  /** The transport refused, timed out, aborted, was untrusted or hit the byte ceiling. */
  | { readonly kind: 'transport'; readonly error: SafeFetchError }
  /** A 2xx body that would not decode into what the vendor's contract promises. */
  | { readonly kind: 'decode' }
  /** Anything else thrown out of a dial, which is the arm that must not become a health code. */
  | { readonly kind: 'unknown' }

/**
 * What a failure resolves to, for both of the package's audiences.
 *
 * ONE verdict for the throw and the probe, which is the half of this invariant that is easy to
 * miss: `base_provider.ts` classified a status for the exception and then classified the SAME
 * status again, in another expression a hundred lines down, for the reachability probe. Those two
 * answers had no reason to agree and nothing held them to it.
 */
export interface EgressVerdict {
  /** The code to throw, which `providerHealthCode` then judges as health or not. */
  readonly code: AIErrorCode
  /** What a probe says about the endpoint. */
  readonly probe: AIProbeReason
  /** True when the endpoint ANSWERED, whatever it answered. The probe's own question. */
  readonly reachable: boolean
}

/**
 * The HTTP verdicts, total over the class vocabulary.
 *
 * `client` is the row the whole invariant is about: a non-429, non-408 4xx is `invalid_request`,
 * which is not in `PROVIDER_HEALTH_CODES`, so it cannot reach the breaker and the client is told
 * the truth, which is that retrying will not help.
 */
const HTTP_VERDICTS: Record<EgressHttpClass, EgressVerdict> = {
  // Not a failure at all. Present because the class vocabulary is total and the probe asks the
  // same question of a 200 as of a 500, and absent it, a caller would need a branch of its own.
  ok: { code: 'provider_unavailable', probe: 'ok', reachable: true },
  timeout: { code: 'provider_unavailable', probe: 'http_error', reachable: true },
  rate_limited: { code: 'rate_limited', probe: 'http_error', reachable: true },
  client: { code: 'invalid_request', probe: 'http_error', reachable: true },
  server: { code: 'provider_unavailable', probe: 'http_error', reachable: true },
}

/**
 * The transport verdicts, total over the KERNEL's vocabulary rather than this package's.
 *
 * Each row is the incident it names rather than a severity: a pin refusal is a config fault that
 * will never succeed, a TLS rejection means the box IS up and telling an operator otherwise sends
 * them to restart a healthy model server, an abort is nobody failing at all, and the byte ceiling
 * is the transport destroying a socket we asked it to destroy.
 */
const TRANSPORT_VERDICTS: Record<(typeof SAFE_FETCH_FAILURE_KINDS)[number], EgressVerdict> = {
  'refused': { code: 'byok_endpoint_blocked', probe: 'endpoint_blocked', reachable: false },
  'tls': { code: 'byok_endpoint_untrusted', probe: 'tls_untrusted', reachable: false },
  'aborted': { code: 'request_aborted', probe: 'timeout', reachable: false },
  'transient': { code: 'provider_unavailable', probe: 'unreachable', reachable: false },
  'too-large': { code: 'provider_wire_overflow', probe: 'http_error', reachable: true },
}

/**
 * Turn a foreign value into a verdict. The only function here that may.
 *
 * ## The one side effect, and why it lives in the classifier
 *
 * A 401 or 403 emits `guard.ai_provider_credential_rejected` and counts
 * {@link AI_PROVIDER_AUTH_REJECTED_METRIC}. It is emitted HERE rather than at the throw because
 * there are ten classification consumers and an emission at each of them is a list: the one that
 * gets forgotten is the one an operator needed. A dead operator credential is already reported by
 * `ai_endpoint_check.ts`, and that is an active probe somebody has to run; this is the passive
 * detector, which is narrower and truer than claiming the doctor covers it.
 *
 * Both sinks are module-level, so this stays a function of its argument as far as every caller is
 * concerned: no seam to wire, nothing to forget, and a classification cannot happen without the
 * signal.
 */
export function classifyEgressFailure(failure: EgressFailure): EgressVerdict {
  switch (failure.kind) {
    case 'http': {
      const status = failure.status
      if (status === 401 || status === 403) {
        emitAiGuardEvent('guard.ai_provider_credential_rejected', {
          metadata: { status },
        })
        countAiMetric(AI_PROVIDER_AUTH_REJECTED_METRIC, 1)
        return { code: 'invalid_request', probe: 'unauthorized', reachable: true }
      }
      return HTTP_VERDICTS[egressHttpClassOf(status)]
    }
    case 'transport':
      return TRANSPORT_VERDICTS[failure.error.kind]
    // A 2xx whose body would not decode. `provider_unavailable` is the code
    // `parseOpenAiEmbeddings` was written to raise, and it is a health code on purpose: a vendor
    // answering 200 with something this package cannot read is the vendor failing.
    case 'decode':
      return { code: 'provider_unavailable', probe: 'http_error', reachable: true }
    // Anything else out of a dial. `provider_unavailable` for the code, because the call did not
    // complete, and `unreachable` for the probe, because nothing answered that we can describe.
    case 'unknown':
      return { code: 'provider_unavailable', probe: 'unreachable', reachable: false }
    default:
      return assertNever(failure, 'egress failure kind')
  }
}

/**
 * The verdict for whatever was thrown out of a dial, which is the shape every consumer actually
 * holds: a `catch (error)` with an `unknown` in it.
 *
 * It exists so no call site has to ask `instanceof SafeFetchError` for itself. That question was
 * asked in six places and two of them asked a weaker one, `isPinRefusal(error)`, which folded a TLS
 * rejection and an abort into "outage" and fed both to the breaker.
 */
export function classifyThrownEgressFailure(error: unknown): EgressVerdict {
  return classifyEgressFailure(
    error instanceof SafeFetchError ? { kind: 'transport', error } : { kind: 'unknown' }
  )
}
