/**
 * Running a host callback: once per scope, raced against its deadline, on the request's own signal.
 *
 * W4 of `design/ai-rebuild/05-egress.md`. Nine seams in this package already raced a host callback
 * correctly by hand and one memoized correctly by hand, so the reason a tenth was being written was
 * that "wrap it yourself" was the contract. The residency resolver did neither: it was awaited bare
 * at three sites, once per provider candidate on a re-route, with nothing bounding the wait and
 * nothing remembering the answer, so a flaky resolver turned one request into three chances to be
 * refused and a hung one held the request before anything had been chosen.
 *
 * The TYPE half lives in `config/define_config.ts` with the rest of the host-facing vocabulary,
 * because the module graph lets `runtime/` import `config/` and not the other way round. See
 * {@link HostSeam} there for why a host hook is not a callable value.
 *
 * ## The scope is where "once per request" lives
 *
 * {@link HostSeamScope} carries the request's own abort signal and a promise memo. It is branded
 * with a non-exported `unique symbol`, so the only inhabitants are whatever
 * {@link hostSeamScopeFor} and {@link jobHostSeamScope} returned: an object literal with the right
 * shape does not satisfy it, which is the same device `ProviderAdmission` uses one rail over. The
 * memo is keyed on the seam name plus an optional caller key and holds the PROMISE, so two
 * concurrent callers share one host round trip and a resolver that refuses refuses the whole
 * request once rather than once per candidate.
 *
 * **Honestly weak in one direction, in those words.** A caller can still build a job scope around a
 * signal that is already dead or that nothing will ever fire, and no type here reaches that: what a
 * brand buys is that a scope came from a mint, never that the mint was handed a live request.
 *
 * ## A deadline that only cancels is not a deadline
 *
 * `host_deadline.ts` states it and this module is its third consumer. The wait is RACED, because
 * passing an `AbortSignal` asks a callback to stop and a callback that ignores it keeps the request,
 * the connection and whatever is held for as long as it likes. The composed signal is handed to the
 * callback as its last argument AND raced against, and the composition is disposed on every path.
 */
import type { HttpContext } from '@adonisjs/core/http'
import { onRequestDisconnect } from '@adonisjs-lasagna/sol/egress'
import type { HostSeam } from '../config/define_config.js'
import { runHostCallback, type HostCallFailure } from './host_deadline.js'

/**
 * The brand. Not exported, so `{ signal }` is not a scope outside this module and the two mints
 * below are the only producers of one.
 */
declare const hostSeamScopeBrand: unique symbol

/**
 * One request's (or one job's) seam scope: the signal every host callback runs under, and the memo
 * that makes a second ask of the same question free.
 *
 * The memo is deliberately not a member. It lives in a module-private `WeakMap` keyed on the scope,
 * so a caller holding a scope can neither read another seam's answer out of it nor seed one.
 */
export interface HostSeamScope {
  readonly signal: AbortSignal
  readonly [hostSeamScopeBrand]: true
}

/** The promise memo of each live scope. */
const SCOPE_MEMOS = new WeakMap<HostSeamScope, Map<string, Promise<unknown>>>()

/** One scope per request, so "once per request" is a property of the request and not of a caller. */
const REQUEST_SCOPES = new WeakMap<HttpContext, HostSeamScope>()

/** How to detach a request scope's disconnect latch, for each scope that has one. */
const SCOPE_LATCH_RELEASE = new WeakMap<HostSeamScope, () => void>()

/** Mint a scope. Private: the brand is what makes this the only door. */
function mintScope(signal: AbortSignal): HostSeamScope {
  const scope = { signal } as unknown as HostSeamScope
  SCOPE_MEMOS.set(scope, new Map())
  return scope
}

/**
 * The seam scope of a request, built once and remembered on the request itself.
 *
 * The signal is the real client disconnect, through the kernel's `onRequestDisconnect`, which is
 * what makes a seam's documented "it fires on client disconnect" true rather than aspirational:
 * before this, `ModelCatalogRequest.signal`'s own contract promised it and the one call site passed
 * a signal minted from a fresh controller that could never fire.
 *
 * Memoized on the `HttpContext` rather than threaded through twenty method signatures, which is
 * stronger and not weaker: a scope cannot be built around the wrong request, because the only thing
 * it can be built around is the request it is asked for.
 *
 * THE LATCH IS LAZY AND IT IS RELEASED, and a spec is what insisted on both.
 * `resilience_chat_client_disconnect_mid_stream.spec.ts` pins that no raw-socket `close` listener
 * survives a request, which the first version of this function broke: it attached one per request
 * whether or not a seam ever ran, and detached none. So the kernel's latch is created on the first
 * read of `signal`, which means a request that calls no host callback attaches nothing at all, and
 * {@link disposeHostSeamScope} releases it where the request ends.
 */
export function hostSeamScopeFor(ctx: HttpContext): HostSeamScope {
  const already = REQUEST_SCOPES.get(ctx)
  if (already !== undefined) return already
  let latch: { signal: AbortSignal; dispose: () => void } | undefined
  const scope = {
    get signal(): AbortSignal {
      latch ??= onRequestDisconnect(ctx)
      return latch.signal
    },
  } as unknown as HostSeamScope
  SCOPE_MEMOS.set(scope, new Map())
  SCOPE_LATCH_RELEASE.set(scope, () => {
    latch?.dispose()
    latch = undefined
  })
  REQUEST_SCOPES.set(ctx, scope)
  return scope
}

/**
 * Release a request's disconnect latch. Idempotent, and safe for a request that never had one.
 *
 * Called from the two places that own a request's whole lifetime, `runAiGateChain`'s `finally` and
 * the chat controller's entry point, which between them cover every mounted route. The memo is
 * deliberately left in place: it dies with the context, and clearing it would turn a seam asked
 * late by a straggler into a thrown "scope this module did not mint" instead of a bounded call.
 */
export function disposeHostSeamScope(ctx: HttpContext): void {
  const scope = REQUEST_SCOPES.get(ctx)
  if (scope === undefined) return
  SCOPE_LATCH_RELEASE.get(scope)?.()
}

/**
 * The seam scope of a job, built from the job's own abort.
 *
 * A job has no request to disconnect from, so the signal is whatever the runner holds. This is the
 * mint the honesty bound above names: nothing here can tell a live job abort from a signal that
 * will never fire, and the two jobs that use it pass the controller they already cancel on.
 */
export function jobHostSeamScope(signal: AbortSignal): HostSeamScope {
  return mintScope(signal)
}

/** Why a seam call failed, when it failed for a reason that is ours rather than the host's. */
export const HOST_SEAM_FAILURES = ['deadline', 'disconnected'] as const

/** One of {@link HOST_SEAM_FAILURES}. */
export type HostSeamFailureKind = (typeof HOST_SEAM_FAILURES)[number]

/**
 * A seam call that did not reach an answer of the host's.
 *
 * Two kinds and not one, because they are different incidents to whoever reads the logs and the
 * same event to the callback: `deadline` means this seam had its time, `disconnected` means the
 * request or the job went away underneath it. A host callback that throws on its own is NOT wrapped
 * in this. It is re-thrown exactly as it came, so every fail-closed `catch` this package already
 * has keeps seeing what it saw.
 */
export class HostSeamFailure extends Error {
  constructor(
    readonly seam: string,
    readonly kind: HostSeamFailureKind,
    readonly timeoutMs: number,
    options?: { cause?: unknown }
  ) {
    super(
      kind === 'deadline'
        ? `host seam ${seam} exceeded ${timeoutMs}ms`
        : `host seam ${seam} was abandoned: the request or job it ran under went away`,
      options
    )
    this.name = 'HostSeamFailure'
  }
}

/** One execution of one seam. */
export interface HostSeamCall<A extends readonly unknown[], R> {
  /** The request's or job's scope. Carries the signal and owns the memo. */
  readonly scope: HostSeamScope
  /** Names the seam in the rejection and keys the memo. */
  readonly name: string
  /** This seam's deadline, which a boot-validated config field supplies. */
  readonly timeoutMs: number
  /** The host's callback, in either of its two shapes. */
  readonly seam: HostSeam<A, R>
  /** What the caller supplies. The composed signal is appended here, not by the caller. */
  readonly args: A
  /**
   * A second half of the memo key, for a seam whose answer depends on more than the scope.
   *
   * Absent means one answer per scope, which is what the residency resolver wants: a posture is the
   * tenant's and a scope is one request for one tenant.
   */
  readonly memoKey?: string | undefined
}

/**
 * The ONE place a host callback is invoked.
 *
 * Both arms, in one expression, so the union is total at runtime for any host that authored either
 * shape, including one whose config never came through `defineAiConfig`.
 */
function invokeSeam<A extends readonly unknown[], R>(
  seam: HostSeam<A, R>,
  args: [...A, AbortSignal]
): R | Promise<R> {
  return typeof seam === 'function' ? seam(...args) : seam.run(...args)
}

/**
 * How each cause the seam runner can be handed becomes this module's own verdict.
 *
 * Total over {@link HostCallFailure} by construction, so a fourth cause is a compile error here.
 * `seam_threw` is `null` and that is the published behaviour rather than an omission: this
 * module's docblock promises that "a host callback that throws on its own is NOT wrapped in this.
 * It is re-thrown exactly as it came, so every fail-closed `catch` this package already has keeps
 * seeing what it saw." The `null` is that sentence as a value.
 */
const SEAM_FAILURE_BY_CAUSE: Record<HostCallFailure, HostSeamFailureKind | null> = {
  caller_aborted: 'disconnected',
  seam_deadline: 'deadline',
  seam_threw: null,
}

/**
 * Run the seam once, raced, with the composition disposed on every path.
 *
 * THE THREE-WAY DISCRIMINATION USED TO BE WRITTEN OUT HERE and it was the only one of the eleven
 * host-callback sites in this package that got it right in full. That is exactly why it moved:
 * one correct copy and ten that were not is the shape `host_deadline.ts`'s own docblock warns
 * about, where the weaker copy is the one holding a reservation at three in the morning. The
 * ordering argument that used to sit in this `catch` is now in `runHostCallback`, once, and this
 * function is a map over the answer.
 */
async function runSeamOnce<A extends readonly unknown[], R>(call: HostSeamCall<A, R>): Promise<R> {
  const outcome = await runHostCallback({
    parent: call.scope.signal,
    timeoutMs: call.timeoutMs,
    label: call.name,
    work: (signal) => invokeSeam(call.seam, [...call.args, signal]),
  })
  if (outcome.ok) return outcome.value
  const kind = SEAM_FAILURE_BY_CAUSE[outcome.cause]
  // The host's own failure, untouched, which is this module's published contract.
  if (kind === null) throw outcome.error
  throw new HostSeamFailure(call.name, kind, call.timeoutMs, { cause: outcome.error })
}

/**
 * Execute a host seam: once per scope, raced against its deadline, on the request's own signal.
 *
 * The memo holds the promise rather than the settled value, so two callers that ask at the same
 * time share one round trip and one refusal. A rejection is memoized too, which is the fail-closed
 * reading: a resolver that could not answer has not answered for this request, and asking again
 * inside the same request is how one request comes to be judged against two postures.
 */
export function callHostSeam<A extends readonly unknown[], R>(
  call: HostSeamCall<A, R>
): Promise<R> {
  const key = call.memoKey === undefined ? call.name : `${call.name}#${call.memoKey}`
  const memo = SCOPE_MEMOS.get(call.scope)
  if (memo === undefined) {
    // Unreachable through either mint, both of which seed the map. A scope with no memo would
    // quietly become a seam called once per ask, which is half of what this module closes, so it
    // refuses rather than running unmemoized.
    throw new Error(`host seam ${call.name} was handed a scope this module did not mint`)
  }
  const already = memo.get(key)
  if (already !== undefined) return already as Promise<R>
  const pending = runSeamOnce(call)
  memo.set(key, pending)
  return pending
}
