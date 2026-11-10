import { tracer } from './tracer.js'
import { getConfig } from '../config.js'
import { assertNever } from '../sdk/assert_never.js'
import DependencyUnavailableException from '../exceptions/unpublished/dependency_unavailable_exception.js'
import type { FailurePolicy } from '../contracts/failure_policy.js'

const lazyLogger = () =>
  import('@adonisjs/core/services/logger').then((m) => m.default).catch(() => null)

// @sol-invariant CTR-08 exhaustive
// CTR-08's decision. The span is the whole function and not the `default` arm alone, because what
// the invariant asks for is a TOTAL decision: an arm deleted, a case folded into another, or a
// posture answered outside the switch each break it, and only a span over all three arms moves this
// fragment's hash when they do. `assertNever` is the half the compiler enforces; the span is what
// says the shape around it was chosen.
/**
 * What a posture decides, answered in ONE closed switch.
 *
 * CTR-08'S COST FALLS HARDEST HERE, and `12-contracts.md` names this file when it says so. Until
 * wave 6 the whole posture was decided by `if (opts.policy === 'fail-open')` with a throw in the
 * else arm, which was total while the vocabulary had two members and became an R6 defect the moment
 * it had three: a host configuring `fail-open-announced` would have been answered with fail-CLOSED,
 * silently, by a branch that looked correct. So the widening and this switch are one change. A
 * fourth posture is now a compile error on this function rather than a value that falls into
 * whichever arm happens to be last.
 *
 * BOTH ANSWERS COME FROM THE SAME SWITCH on purpose. Deciding recovery here and suppression inside
 * {@link ResilienceService} would be two reads of one value that can disagree, and the second read
 * would have to be an equality test against a literal, which is the shape
 * `check-closed-record-keys.mjs` refuses for exactly this reason.
 */
function postureOf(policy: FailurePolicy): { recovers: boolean; mustAnnounce: boolean } {
  switch (policy) {
    case 'fail-closed':
      return { recovers: false, mustAnnounce: false }
    case 'fail-open':
      return { recovers: true, mustAnnounce: false }
    case 'fail-open-announced':
      return { recovers: true, mustAnnounce: true }
    default:
      return assertNever(policy, 'resilience failure policy')
  }
}
// @sol-invariant-end CTR-08

/**
 * Describes a single guarded dependency call passed to `ResilienceService.run()`.
 * It names the backing dependency and an operation label for telemetry, sets the
 * `FailurePolicy` that decides what happens when the call throws, optionally carries
 * a `tenantId`, and supplies both the `run()` function that performs the actual
 * dependency call and a `fallback()` returning the typed value used when the policy
 * recovers and `run()` fails.
 */
export interface ResilienceRunOptions<T> {
  /** Logical dependency name, like `'redis'`, `'postgres'` or `'stripe'`. */
  dependency: string
  /** Operation label for telemetry, e.g. `'quota.consume'`. */
  operation: string
  /**
   * What to do when `run()` throws. Required, with no default anywhere, which is what makes
   * `resilience.defaultPolicy` unimplementable and is why wave 6 deleted that published field: a
   * caller that has not decided its posture is a caller sol must not guess for.
   */
  policy: FailurePolicy
  tenantId?: string
  /** Value returned when `policy` is one of the two open postures and `run()` throws. */
  fallback: () => T | Promise<T>
  /** The dependency call. Only its infrastructure failures should reach here.
   *  Keep business or domain throws (like QuotaExceeded) outside `run`. */
  run: () => Promise<T>
}

/**
 * One typed, observable contract for what happens when a backing dependency
 * (Redis, Postgres or Stripe) is unavailable. It replaces the ad-hoc handling
 * that used to live in each subsystem, where one place silently returned `0`,
 * another threw a raw driver error, and a third carried its own flag.
 *
 * With either open posture it swallows the failure and returns `fallback()`,
 * favouring availability. With `fail-closed` it throws
 * `DependencyUnavailableException`, which renders a 503 with a Retry-After.
 *
 * Either way it logs, publishes `dependency.degraded` on its diagnostics channel
 * and emits a `DependencyDegraded` event so ops can alarm on a backing-service
 * outage. `config.resilience.observe: false` silences all three, EXCEPT under
 * `fail-open-announced`, where being told is the posture itself. This paragraph
 * said "annotates the active OpenTelemetry span" until wave 6, which was a
 * description of code CTR-02 had already replaced: sol holds no span, and the
 * subscriber does.
 *
 * `MultitenancyProvider` registers it as a container singleton, but it's
 * stateless, so a plain `new ResilienceService()` works just as well.
 */
export default class ResilienceService {
  async run<T>(opts: ResilienceRunOptions<T>): Promise<T> {
    try {
      return await opts.run()
    } catch (err) {
      const posture = postureOf(opts.policy)
      await this.#onDegraded(opts, err, posture.mustAnnounce)
      if (posture.recovers) {
        return await opts.fallback()
      }
      throw new DependencyUnavailableException({
        dependency: opts.dependency,
        operation: opts.operation,
        tenantId: opts.tenantId,
      })
    }
  }

  async #onDegraded<T>(
    opts: ResilienceRunOptions<T>,
    err: unknown,
    mustAnnounce: boolean
  ): Promise<void> {
    let observe = true
    try {
      observe = getConfig().resilience?.observe ?? true
    } catch {
      // Config isn't booted (for example in a unit context), so still log it.
    }
    // `observe: false` silences the ordinary degradation signal, and it does NOT silence the
    // announced posture. Being told is what makes `fail-open-announced` a third posture rather than
    // a softer `fail-open`, so a host able to turn it off would hold a posture whose defining
    // property it had configured away, and the two would be indistinguishable at the one site the
    // widening was supposed to matter at. `mustAnnounce` arrives from `postureOf` rather than being
    // re-derived here, so there is one decision over the vocabulary in this file and not two.
    if (!observe && !mustAnnounce) return

    const errorCode = (err as { code?: string })?.code ?? (err as Error)?.name ?? 'unknown'

    // CTR-02: publish the degradation on its own channel so a host's bridge can attach it to
    // whatever span it is holding. This used to call `trace.getActiveSpan()?.addEvent(...)`, which
    // is one of the two sites that made sol import `@opentelemetry/api`, and an annotation on an
    // active span is not something sol can offer any more: it holds no span and the subscriber
    // does. `dependency.degraded` is a point event and not a call to wrap, which is why it is a
    // member of `SOL_EVENT_CHANNELS` rather than of the tracing array.
    tracer.publishEvent('dependency.degraded', {
      'dependency.name': opts.dependency,
      'dependency.operation': opts.operation,
      'dependency.policy': opts.policy,
    })

    const logger = await lazyLogger()
    logger?.warn(
      {
        dependency: opts.dependency,
        operation: opts.operation,
        tenantId: opts.tenantId,
        policy: opts.policy,
        err: (err as Error)?.message ?? String(err),
      },
      'resilience: dependency degraded'
    )

    // Event emission is best-effort. Never let observability break the call.
    try {
      const { default: DependencyDegraded } =
        await import('../events/unpublished/dependency_degraded.js')
      await DependencyDegraded.dispatch({
        dependency: opts.dependency,
        operation: opts.operation,
        tenantId: opts.tenantId ?? null,
        policy: opts.policy,
        errorCode,
      })
    } catch {
      // Emitter isn't available (unbooted app); the log above still fired.
    }
  }
}

export { ResilienceService }
