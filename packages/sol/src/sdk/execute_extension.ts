import { Exception } from '@adonisjs/core/exceptions'
import { consumeRateLimit } from './rate_limiter.js'
import type { RateLimitRedis } from './rate_limiter.js'
import { composeSignals } from '../egress/signals.js'
import TooManyRequestsException from '../exceptions/unpublished/too_many_requests_exception.js'
import RateLimitUnavailableException from '../exceptions/unpublished/rate_limit_unavailable_exception.js'
import { tracer } from '../observability/tracer.js'
import { OBS_SPAN, OBS_ATTR, EXTENSION_OUTCOME } from '../observability/unpublished/names.js'
import { enterPluginInvocation } from '../plugin/unpublished/plugin_capabilities.js'
import type { PluginName } from './brands.js'
import type { PluginCapabilities } from '../types/plugin_capabilities.js'

const lazyRedis = () => import('@adonisjs/redis/services/main').then((m) => m.default)

/**
 * Raised when an extension overruns its `timeoutMs`. Maps to a
 * `504 Gateway Timeout` over HTTP. The deadline is a RESPONSE deadline for the caller. See
 * the caveat on {@link executeExtension}.
 */
export class ExtensionTimeoutError extends Exception {
  static status = 504
  static code = 'E_EXTENSION_TIMEOUT'
  constructor(
    readonly timeoutMs: number,
    readonly label: string
  ) {
    super(`Extension "${label}" exceeded its ${timeoutMs}ms execution deadline.`)
  }
}

/**
 * CTR-05's seam types. One published spelling for an extension body, and a result only sol can mint.
 *
 * WHAT THE OLD SHAPE LET THROUGH, which is the defect this replaces and which was measured rather
 * than imagined. `executeExtension` took `fn: (signal: AbortSignal) => Promise<T>`, and a satellite
 * that declared its own narrower seam field, whose body is spelt `(fn: () => Promise<T>)` and whose
 * return is `Promise<T>`, could be FILLED with it: the parameter is contravariant and a body that
 * ignores the signal is assignable to one that takes it. A TSDoc code span cannot cross a line, so
 * that spelling is written in two spans rather than wrapped in one, which the golden gate refused on
 * this file's first run. So sol aborted a signal the destination body had never
 * been handed, and `12-contracts.md`'s CTR-05 counts three hand-written spellings across three
 * satellite files with one of them dropping the parameter outright. The fill compiled, so nothing
 * said a word.
 *
 * WHAT CLOSES IT. A body must now return `Promise<ExtensionResult<T>>`, and the only producer of an
 * `ExtensionResult<T>` is `run.complete(value)` on the `ExtensionRun` sol hands it. A seam field
 * whose body returns `Promise<T>` therefore cannot be filled with `executeExtension`: neither
 * direction of the parameter comparison succeeds, and the error lands at the line that fills the
 * field. A body that drops the run cannot produce a result at all, because `complete` is the only
 * way to make one and the run is the only thing that has it.
 *
 * THE BRANDS HAVE NO RUNTIME EXISTENCE and that is the honest bound, the same one
 * `scope/scoped_transaction.ts` and `types/platform_session.ts` state about theirs. Both keys are
 * type-level `unique symbol`s, so there is nothing for a runtime check to look at, and a single
 * assertion such as `({ value: 1 }) as ExtensionResult<number>` compiles, which step 0c of the audit
 * observed on 2026-09-15. That residue is what `scripts/check-seam-redeclaration.mjs`'s second
 * predicate exists for, and the gate sees it only because such an assertion has to NAME
 * `ExtensionResult` in source.
 *
 * WHAT NOTHING HERE REACHES, stated because CTR-05 is explicit about it: a body that keeps the
 * precise annotation, receives its run, ignores it and completes with a run captured from an
 * enclosing invocation. It compiles, it carries no assertion, and the extension is then cancelled by
 * a different invocation's signal. There is no control against it in this design and no mutant for
 * it, because a mutant there would be measuring something this block does not ship.
 */
declare const EXTENSION_RUN: unique symbol
declare const EXTENSION_RESULT: unique symbol

/**
 * The value an extension body returns, which only sol can make.
 *
 * Carries the body's own value plus a brand no caller can spell. `value` is readable, because the
 * invoker has to unwrap it, and that is the whole surface: a result is a receipt that the body ran
 * under a run sol minted, and not a container anyone should build.
 */
export interface ExtensionResultSurface<T> {
  readonly value: T
}

/**
 * The branded result: {@link ExtensionResultSurface} plus a key only `run.complete` can write.
 *
 * This is the type a seam field is written with. The split is what makes the mint's annotation
 * load bearing, which the block above the brands measures; the prose about what a result MEANS is on
 * the surface interface, because that is where the members are.
 */
export interface ExtensionResult<T> extends ExtensionResultSurface<T> {
  /** The brand. Unwritable outside `run.complete`, which is what makes a result a receipt. */
  readonly [EXTENSION_RESULT]: 'ExtensionResult'
}

/**
 * The handle sol hands an extension body: its deadline's signal, and the only way to finish.
 *
 * `signal` is the composed signal, the caller's own joined to the deadline controller, which is the
 * same signal the previous parameter carried. `complete` is what makes the seam unfillable with a
 * narrower body, and it is an ordinary method rather than a free function so that a body cannot
 * reach it without holding a run.
 */
export interface ExtensionRunSurface {
  readonly signal: AbortSignal
  /**
   * PLT-01's capability object for this invocation, under `12-contracts.md` section 8's fifth
   * decision taken as ONE OBJECT: the run carries the capability as well as the deadline, because
   * both are minted per invocation by the same invoker and two handles mean two things a body can
   * drop. It is present on every run, so a body never has to ask whether it has one; what it GRANTS
   * is derived from the plugin the caller named, and an unnamed invocation carries the contained
   * posture under decision 4. A host or satellite seam that is no plugin seam at all, such as the
   * audit fan-out, holds it and reads nothing from it, which is the same position `signal` is in
   * for a body that does not thread it.
   */
  readonly caps: PluginCapabilities
  complete<T>(value: T): ExtensionResult<T>
}

/**
 * The branded run: {@link ExtensionRunSurface} plus a key only sol's mint can write.
 *
 * This is the type {@link RunExtension} hands a body, and the one a satellite annotates its own
 * parameter with. The prose about what each member is for is on the surface interface beside the
 * members themselves.
 */
export interface ExtensionRun extends ExtensionRunSurface {
  /** The brand. Unwritable outside `mintRun`, so no caller can forge a run and hand it to a body. */
  readonly [EXTENSION_RUN]: 'ExtensionRun'
}

/**
 * The one spelling a seam that takes an extension body is written with.
 *
 * A host or satellite declaring a field for sol's invoker annotates it with this and nothing else,
 * which is what `scripts/check-seam-redeclaration.mjs`'s first predicate holds. `executeExtension`
 * is checked against it below with `satisfies`, so the published type and the published function
 * cannot drift apart.
 */
export type RunExtension = <T>(
  body: (run: ExtensionRun) => Promise<ExtensionResult<T>>,
  options: ExecuteExtensionOptions
) => Promise<T>

/**
 * The mint, and the only one. Not exported, so no module but this one can make a run, which is what
 * "minted only by sol's invoker" means with a structural type system underneath.
 *
 * The two assertions below are the sanctioned ones on this surface, on the same footing as the
 * single `as` in `sdk/brands.ts`: each brand is a type-level key with no value to assign, so there
 * is nothing to construct and nothing a check could inspect. Each literal is ANNOTATED before it is
 * asserted, which is the rule SCP-04's record established after a required field added to an
 * interface left this package typechecking clean: an assertion does not check the shape it asserts,
 * so the annotation is what makes a field added to either interface a compile error here.
 *
 * THAT LAST SENTENCE WAS FALSE FROM WAVE 6 UNTIL WAVE 5 PLANTED IT, which is worth more than the
 * repair. The annotations were HAND-WRITTEN structural types, `{ readonly value: T }` and a
 * three-member literal type, so adding a required member to `ExtensionResult` or `ExtensionRun` left
 * this package typechecking CLEAN: a source missing a member the branded target requires makes the
 * target assignable to the source, and `as` admits either direction. Measured by planting
 * `readonly plantedMember: string` on `ExtensionResult` and watching `tsc --noEmit` say nothing. The
 * fix is the one PLT-01's own brand uses: each interface now NAMES its unbranded half, and each mint
 * is annotated with that exact name, so a member added beside the brand is a missing-property error
 * at the mint. A compile claim nobody plants is prose, which is what this one was.
 */
class SolExtensionRun {
  constructor(
    readonly signal: AbortSignal,
    readonly caps: PluginCapabilities
  ) {}

  complete<T>(value: T): ExtensionResult<T> {
    const result: ExtensionResultSurface<T> = { value }
    return result as ExtensionResult<T>
  }
}

function mintRun(signal: AbortSignal, caps: PluginCapabilities): ExtensionRun {
  const run: ExtensionRunSurface = new SolExtensionRun(signal, caps)
  return run as ExtensionRun
}

export interface ExecuteExtensionOptions {
  /** Names the extension; used in the timeout error and the rate-limit bucket. */
  label: string
  timeoutMs?: number
  rateLimit?: { limit: number; windowSeconds: number }
  /**
   * Rate-limit bucket key. Callers own attribution: HTTP routes pass
   * `ext:<surface>:<name>:<tenantId>:<ip>`; CLI/programmatic callers (no ip)
   * pass `ext:<surface>:<name>:<tenantId>`. Defaults to `ext:<label>`.
   */
  rateLimitKey?: string
  /**
   * Redis accessor seam; defaults to the app's redis service. Typed by the pipeline the
   * rate-limit counter actually drives, so a caller passing a stub is told what the stub owes
   * instead of reading `any`, and the default below is held against the same shape.
   */
  getRedis?: () => Promise<RateLimitRedis>
  /**
   * On a rate-limit *backend outage* (Redis down): `true` lets the call
   * through, `false` rejects with 503. Defaults to `false` (fail-closed),
   * matching the rate-limit middleware. Only relevant when `rateLimit` is set.
   */
  failOpen?: boolean
  /**
   * Caller-facing abort signal, composed with the internal timeout controller on
   * BOTH paths, including the no-timeout fast path. An external abort (budget
   * exhaustion, tenant suspension, client disconnect) then trips `fn`'s signal
   * even when `timeoutMs` is unset. Defaults to none, byte-identical to the
   * previous behavior for callers that pass no signal.
   */
  signal?: AbortSignal
  /**
   * The plugin whose code this invocation runs, for PLT-01's capability derivation.
   *
   * OPTIONAL, which is `12-contracts.md` section 8's fourth decision taken on 2026-09-15 and the
   * reason PLT-01 is additive on this signature rather than a second break at every seam fill.
   * Absence mints the CONTAINED capability, so no invocation runs unminted, and it installs no
   * ambient pin: `plugin/unpublished/plugin_capabilities.ts` measures why those two are different
   * acts, on the audit fan-out two files away, which passes no name and must still be able to write.
   * A plugin seam that omits this is the one failure this arrangement can have, which is what
   * `scripts/check-plugin-capability-mint.mjs` rule 3 refuses.
   */
  plugin?: PluginName
}

/**
 * Run host-supplied extension code under two optional guards: a rate limit and
 * an execution timeout. Both are off unless configured, so an unguarded surface
 * behaves exactly as before.
 *
 * TIMEOUT IS A DEADLINE, NOT CANCELLATION. `Promise.race` resolves the race but
 * cannot stop the underlying work. A timed-out extension keeps running and, if
 * it holds a tenant DB connection, keeps holding it past the deadline. To let
 * cooperative extensions actually stop, we pass an `AbortSignal` to `fn` and
 * abort it when the timer fires; extensions that thread the signal into their
 * `fetch`/queries will unwind. Non-cooperative ones continue in the background.
 * Mind the connection budget (see docs/guides/scaling-limits.md).
 */
export async function executeExtension<T>(
  fn: (run: ExtensionRun) => Promise<ExtensionResult<T>>,
  options: ExecuteExtensionOptions
): Promise<T> {
  const { label, timeoutMs, rateLimit, failOpen = false } = options

  // Once-per-call: a trace carrying the label and a classified outcome. It wraps the whole body
  // (rate limit + execution) so every terminal state (completed, timeout, aborted, rate_limited,
  // error) is observable in one place. CTR-02: the transport is a `node:diagnostics_channel`
  // publication, so with nothing subscribed this costs a property read and a branch, and the
  // outcome is written on the annotation handle rather than set as an attribute on an OpenTelemetry
  // span sol no longer holds.
  return tracer.withSpan(
    OBS_SPAN.extensionExecute,
    { [OBS_ATTR.extension]: label },
    async (trace) => {
      let signal: AbortSignal | undefined
      try {
        if (rateLimit) {
          const key = options.rateLimitKey ?? `ext:${label}`
          try {
            const { count } = await consumeRateLimit({
              getRedis: options.getRedis ?? lazyRedis,
              key,
              windowSeconds: rateLimit.windowSeconds,
            })
            if (count > rateLimit.limit) throw new TooManyRequestsException()
          } catch (error) {
            // A real 429 must surface; only a backend OUTAGE is subject to failOpen.
            if (error instanceof TooManyRequestsException) throw error
            if (!failOpen) throw new RateLimitUnavailableException()
          }
        }

        const controller = new AbortController()
        // Compose the caller's signal with the internal timeout controller BEFORE the
        // fast-path branch, so an external abort reaches `fn` even when there is no
        // timeout. controller.signal is always present, so the result is never undefined.
        // Bound to a `const` as well as to the outer `let`, because the outer one is what the catch
        // arm classifies against and a closure capture of it loses the narrowing the cast gives.
        const composed = composeSignals([controller.signal, options.signal]) as AbortSignal
        signal = composed
        // CTR-05: the body receives a RUN rather than a bare signal, and has to hand back a result
        // only `run.complete` can make. The signal inside it is the same composed signal the
        // parameter used to be, so nothing about cancellation changed; what changed is that a seam
        // field whose body returns `Promise<T>` can no longer be filled with this function.
        //
        // PLT-01: the capability is derived and installed HERE, around the call, so the mint and the
        // entry are one act and there is no scope for a seam to forget to enter. `fn` is invoked
        // inside the store, so every async continuation it starts sees the pin, and the invoker's own
        // `await` below is outside it because the invoker needs no capability of its own. The
        // deadline is unchanged and still belongs to this function: `enterPluginInvocation` derives a
        // posture and runs a callback, and knows nothing about timers.
        const body = enterPluginInvocation(options.plugin, label, (caps) =>
          fn(mintRun(composed, caps))
        )
        if (!timeoutMs) {
          const out = await body
          trace.set(OBS_ATTR.outcome, EXTENSION_OUTCOME.completed)
          return out.value
        }

        let timer: ReturnType<typeof setTimeout> | undefined
        const deadline = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            // Reject with the deadline FIRST so it deterministically wins the race:
            // the timeout is the authoritative reason the caller sees. Aborting after
            // is best-effort cleanup. A cooperative fn that rejects on abort settles
            // after the race already resolved, so its error is consumed, not surfaced.
            reject(new ExtensionTimeoutError(timeoutMs, label))
            controller.abort()
          }, timeoutMs)
        })
        try {
          const out = await Promise.race([body, deadline])
          trace.set(OBS_ATTR.outcome, EXTENSION_OUTCOME.completed)
          return out.value
        } finally {
          if (timer) clearTimeout(timer)
        }
      } catch (error) {
        trace.set(OBS_ATTR.outcome, classifyExtensionOutcome(error, signal))
        throw error
      }
    }
  )
}

/**
 * The published function and the published type cannot drift, held by the compiler.
 *
 * `satisfies` rather than an annotation on the declaration, because it checks the shape without
 * widening what callers see: `executeExtension` keeps its own generic signature in the golden and a
 * host calling it directly loses no inference. A change to either side that breaks the other is a
 * compile error on this line.
 */
const _runExtensionConformance: RunExtension = executeExtension
void _runExtensionConformance

/** Map a terminal error to its `extension.execute` outcome attribute value. */
function classifyExtensionOutcome(error: unknown, signal?: AbortSignal): string {
  if (error instanceof ExtensionTimeoutError) return EXTENSION_OUTCOME.timeout
  if (error instanceof TooManyRequestsException) return EXTENSION_OUTCOME.rateLimited
  if (error instanceof RateLimitUnavailableException) return EXTENSION_OUTCOME.rateLimitUnavailable
  if (signal?.aborted || (error as { name?: string })?.name === 'AbortError') {
    return EXTENSION_OUTCOME.aborted
  }
  return EXTENSION_OUTCOME.error
}
