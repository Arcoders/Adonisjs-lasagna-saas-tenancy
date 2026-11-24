import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AIInjectionConfig, InjectionVerdict } from '../config/define_config.js'
import type { EmitMetric } from '../stream/stream_extension.js'
import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { callHostSeam, hostSeamScopeFor, HostSeamFailure } from '../runtime/host_seam.js'
import {
  AI_INJECTION_DETECTED_METRIC,
  AI_INJECTION_DETECTOR_ERROR_METRIC,
  DEFAULT_AI_INJECTION_CLASSIFIER_TIMEOUT_MS,
} from '../config/constants.js'

/**
 * One classifiable input: a piece of untrusted text and where it came from. The
 * `origin` is passed to the host classifier so it can weight a `user` turn
 * differently from a `retrieved` document or a `tool` result, and it labels the
 * guard/metric metadata (never the text itself).
 */
export interface InjectionInput {
  readonly text: string
  readonly origin: 'user' | 'retrieved' | 'tool'
}

/**
 * What one classifier call produced, as a union a caller cannot read a verdict off a failure of.
 *
 * B4 of `13-config-boot.md` (D10-I4). The invariant asks for three members,
 * `'threw' | 'malformed' | 'timeout'`, and the tree supplies FOUR because `runHostCallback` had
 * already separated two causes the invariant folds into one. `disconnected` is the request or job
 * going away underneath the call and `timeout` is this seam having had its time: they are the same
 * event to the callback and different incidents to whoever reads the logs, which is the correction
 * `host_deadline.ts`'s own docblock records as having sent an operator to look at a database that
 * was fine.
 *
 * `onError` applies to the whole `failed` member rather than being reconstructed from a bare
 * `catch`, which is what the shipped code did: `detectorFailed` was a boolean set in two places and
 * the cause was whatever had fallen out, so the guard payload said `detector_error` for everything
 * and an operator could not tell a hung endpoint from a host returning junk.
 */
export type InjectionClassification =
  | { readonly verdict: InjectionVerdict }
  | { readonly failed: 'threw' | 'malformed' | 'timeout' | 'disconnected' }

/**
 * Run the host {@link AIInjectionConfig.classifier} over each input at the INPUT
 * pre-flight choke point (OWASP LLM01). This is DEFENSE-IN-DEPTH, never the
 * isolation control: the boundary is structural role separation plus tenant isolation, which holds
 * whether or not a classifier is wired, so the fail posture is split deliberately.
 *
 * - A `block` verdict is fail-CLOSED: it trips `guard.ai_injection_detected`, bumps
 *   the dedicated per-tenant `ai_injection_detected` counter, and throws
 *   `AIException('injection_detected')` (400, fatal). The caller rejects before any
 *   reserve, so a blocked request spends nothing and never retries the identical input.
 * - The classifier's OWN failure (a throw, a malformed verdict, a deadline, or the request going
 *   away) is fail-OPEN by default: it bumps `ai_injection_detector_error` and proceeds, because an
 *   input detector is not the boundary and denying on its outage is availability damage for no
 *   security gain. A host that sets `onError: 'closed'` couples availability to the detector
 *   knowingly, and then the same failure trips `guard.ai_injection_detected` and refuses.
 *
 * Absent `classifier` is a no-op: with no semantic policy wired the structural
 * boundary is the only, and correct, default. Content is never logged: the guard and the metric
 * carry the `origin` and the cause, never the text or the classifier's own `reason`.
 *
 * ## THE WAIT IS RACED SINCE B4, AND THE REASON IS THE LINE ABOVE
 *
 * The call was `await classifier(...)` with nothing bounding it, which made this the one host
 * callback in the package with no deadline. The fail-open promise was true of a classifier that
 * threw and FALSE of one that hung: nothing decided it had failed, so the request waited for as
 * long as the host's moderation endpoint would, holding the connection before anything had been
 * reserved or dialled, and the only thing that could end it was the client giving up. A deadline
 * that only cancels is not a deadline either, which is why `callHostSeam` RACES rather than
 * delegating to the signal it also hands over.
 *
 * ## THE MEMO KEY IS THE QUESTION AND NOT THE POSITION
 *
 * `callHostSeam` memoizes per scope, so the key has to identify what was asked. It is the origin
 * and the text, because an index would COLLIDE: this gate is called more than once per chat
 * request, for the user turn and again for the retrieved block, so `input 0` is a different
 * question each time and the second call would have been handed the first call's verdict. An
 * unclassified injection reading as allowed is the one failure this gate must not have, so the key
 * is the question itself. What the memo then buys is the property the residency resolver wanted:
 * one answer per question per request, so the same text classified twice costs one round trip.
 */
export async function enforceInjectionClassifier(
  ctx: HttpContext,
  tenant: TenantModelContract,
  injection: AIInjectionConfig | undefined,
  inputs: readonly InjectionInput[],
  emitMetric?: EmitMetric
): Promise<void> {
  const classifier = injection?.classifier
  if (!classifier) return
  const onError = injection?.onError ?? 'open'
  const timeoutMs = injection?.classifierTimeoutMs ?? DEFAULT_AI_INJECTION_CLASSIFIER_TIMEOUT_MS

  for (const input of inputs) {
    const outcome = await classify(ctx, tenant, classifier, input, timeoutMs)

    if ('failed' in outcome) {
      bestEffortMetric(emitMetric, tenant.id, AI_INJECTION_DETECTOR_ERROR_METRIC)
      if (onError === 'closed') {
        emitAiGuardEvent('guard.ai_injection_detected', {
          tenantId: tenant.id,
          metadata: { origin: input.origin, reason: FAILURE_REASON[outcome.failed] },
        })
        throw new AIException(
          'injection_detected',
          'Refusing the request: the injection classifier is unavailable and onError is closed'
        )
      }
      continue
    }

    if (outcome.verdict.action === 'block') {
      emitAiGuardEvent('guard.ai_injection_detected', {
        tenantId: tenant.id,
        metadata: { origin: input.origin, reason: 'blocked' },
      })
      bestEffortMetric(emitMetric, tenant.id, AI_INJECTION_DETECTED_METRIC)
      throw new AIException(
        'injection_detected',
        'Refusing the request: input was flagged as prompt injection'
      )
    }
  }
}

/**
 * The guard reason each failure earns, as a `Record` over the closed union rather than a ternary.
 *
 * BOTH ARMS OF THIS GUARD CARRY A REASON NOW AND ONLY ONE DID BEFORE, which is a defect this rail
 * found rather than one it was sent for. A `block` verdict emitted `{ origin }` and a detector
 * failure emitted `{ origin, cause: 'detector_error' }`, so an operator reading
 * `guard.ai_injection_detected` told a model-flagged injection from a detector outage by noticing
 * that a field was ABSENT. That is absence conflated with a value in the payload of a security
 * guard, and the key was spelled `cause`, which is the one spelling B5's reason narrowing cannot
 * see. Four distinguishable causes stop collapsing into the single word `detector_error` with it.
 */
const FAILURE_REASON = {
  threw: 'detector_threw',
  malformed: 'detector_malformed',
  timeout: 'detector_timeout',
  disconnected: 'detector_disconnected',
} as const satisfies Record<Extract<InjectionClassification, { failed: string }>['failed'], string>

/**
 * One classifier call, raced, classified into {@link InjectionClassification}.
 *
 * The host's own throw arrives as itself, which is `callHostSeam`'s published contract, so
 * `HostSeamFailure` is what separates OUR causes from the host's: `kind: 'deadline'` is the seam
 * having had its time and `kind: 'disconnected'` is the request going away underneath it. Anything
 * else is the host failing on its own and is `threw`.
 */
async function classify(
  ctx: HttpContext,
  tenant: TenantModelContract,
  classifier: NonNullable<AIInjectionConfig['classifier']>,
  input: InjectionInput,
  timeoutMs: number
): Promise<InjectionClassification> {
  try {
    const raw = await callHostSeam({
      scope: hostSeamScopeFor(ctx),
      name: 'injection.classifier',
      timeoutMs,
      seam: classifier,
      args: [ctx, tenant, { text: input.text, origin: input.origin }],
      memoKey: `${input.origin}\u0000${input.text}`,
    })
    return isVerdict(raw) ? { verdict: raw } : { failed: 'malformed' }
  } catch (error) {
    if (error instanceof HostSeamFailure) {
      return { failed: error.kind === 'deadline' ? 'timeout' : 'disconnected' }
    }
    // The classifier threw. It is NOT the boundary, so its own failure defaults to
    // fail-open; nothing about the tenant separation depends on it having run.
    return { failed: 'threw' }
  }
}

/** A well-formed verdict is an object whose `action` is exactly `'allow'` or `'block'`. */
function isVerdict(value: unknown): value is InjectionVerdict {
  if (typeof value !== 'object' || value === null) return false
  const action = (value as { action?: unknown }).action
  return action === 'allow' || action === 'block'
}

/** Best-effort per-tenant metric: a failing sink can never touch the request path. */
function bestEffortMetric(
  emitMetric: EmitMetric | undefined,
  tenantId: string,
  name: string
): void {
  try {
    emitMetric?.(tenantId, name, 1)
  } catch {
    /* metrics are best-effort */
  }
}
