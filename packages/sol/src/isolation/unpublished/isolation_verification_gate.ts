import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'

/**
 * The gate that closes the residual `ready` window, which section F of
 * `WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md` named as open and declared debt.
 *
 * WHAT THE WINDOW IS. ISO-05's and ISO-06's verification runs in provider `ready()`, because that is
 * the first phase whose model registry is complete: `app.start(cb)` awaits `warmUp()`, whose preload
 * imports are what register the host's models, then `cb()`, which binds and listens, and only then
 * `providersManager.ready()`. There is therefore no phase that both sees the registry and precedes
 * the listen, which `boot_refusal.ts` measured in the installed framework and which is not a
 * careless arrangement but the only available one. The cost is that a request arriving between the
 * listen and the verification meets a relation nobody has verified, and root 16 of the round of
 * 2026-11-07 measured that window at four serial database round trips or more, each bounded by
 * knex's 60 second acquire timeout and widest on exactly the hosts that reach it.
 *
 * WHAT THIS DOES ABOUT IT, WHICH IS THE SHAPE THE RECORD NAMED AND DID NOT TAKE. The verification is
 * ARMED in the last phase that precedes the listen and SETTLED in the first phase that sees the
 * registry, and every path that resolves a tenant connection waits on it. No tenant data can be read
 * before a tenant connection is resolved, so a request in the window no longer reads an unverified
 * relation: it waits for the verification the boot is already performing, and is refused if that
 * verification refuses. That is the same shape `derive_connection_ceiling.ts` uses for its retry,
 * with one difference that matters and is deliberate: the ceiling's retry is fire and forget, because
 * its answer is for the next caller, and this one is AWAITED, because its answer is about this
 * caller's own read.
 *
 * THE PRICE, IN THE WORDS `00-foundation.md` ASKS FOR. The first tenant connection of a cold process
 * can now wait for those four round trips rather than proceeding. That is a request held for the
 * length of a boot verification instead of a request served against an unverified relation, and
 * ISO-06's fail posture is what chooses between them. A host that was never going to be refused pays
 * the wait only inside the window, because every later call finds the gate open and returns on one
 * comparison.
 *
 * AN UNARMED GATE IS OPEN, AND THAT IS THE WEAK HALF OF THIS MECHANISM, SAID PLAINLY. A process that
 * never installs sol's provider never arms, and `assertIsolationVerified` resolves immediately
 * there. The argument that this is the right default rather than a hole is narrow: the window exists
 * only in a process that listens, and a process that listens has run `app.start()`, which runs
 * provider `start()` before the listen without exception, so in the one configuration the window can
 * occur in the gate is always armed. What it does not cover is a host that drives sol's drivers
 * directly with no provider, which is what this package's own unit tier does, and that host has no
 * window to close because it has no listen.
 *
 * WHY A REFUSAL IS AN `IsolationConfigException`. It is a 500 and deliberately not a 503: the
 * condition is permanent until the deploy or the migration is fixed, and that exception's own
 * docblock records that the `request.tenant()` macro and the universal middleware re-throw it as-is
 * rather than rewriting it into a retry-able 503. A request refused here is not a request that should
 * be retried.
 */
type GateState =
  | {
      readonly kind: 'pending'
      readonly settled: Promise<void>
      readonly open: () => void
      readonly close: (reason: unknown) => void
    }
  | { readonly kind: 'verified' }
  | { readonly kind: 'refused'; readonly reason: unknown }

let state: GateState | undefined

/** What the gate is, for a spec that asserts the state rather than inferring it from behaviour. */
export type IsolationVerificationState = 'unarmed' | 'pending' | 'verified' | 'refused'

/**
 * Arm the gate, from the last lifecycle phase that precedes the listen.
 *
 * Idempotent on purpose: a second `start()` in one process, which a test harness that boots two apps
 * produces, must not replace a pending gate that connections are already waiting on, because the
 * waiters would then be holding a promise nothing settles.
 *
 * THE REJECTION IS HANDLED AT CREATION AND THE REASON IS NOT TIDINESS. The common case is a gate that
 * refuses with NO waiter, since a refusal usually happens with no request in the window at all, and
 * an unhandled rejection in Node takes the process down by default with the wrong error. Attaching a
 * no-op handler here marks the rejection handled without consuming it: a waiter awaiting `settled`
 * still receives it.
 */
export function armIsolationVerification(): void {
  if (state !== undefined) return

  let open: (() => void) | undefined
  let close: ((reason: unknown) => void) | undefined
  const settled = new Promise<void>((resolve, reject) => {
    open = resolve
    close = reject
  })
  void settled.catch(() => {})

  state = {
    kind: 'pending',
    settled,
    // The executor of a `new Promise` runs synchronously, so both are assigned by now. The
    // assertions are what carry that fact to the compiler rather than a cast over the whole object.
    open: open!,
    close: close!,
  }
}

/**
 * Open the gate: the verification ran and did not refuse.
 *
 * Called from the choke's own phase, immediately after the choke returns. It is a statement AFTER the
 * choke's call and never around it, because `check-rls-probe-choke.mjs`'s rule 2 requires that call
 * to sit at the top level of its host method inside no try, loop or conditional.
 */
export function recordIsolationVerified(): void {
  const current = state
  state = { kind: 'verified' }
  if (current?.kind === 'pending') current.open()
}

/**
 * Close the gate: this process must not serve a tenant connection.
 *
 * It is called for ANY boot refusal and not only for an isolation one, which is wider than the window
 * it was written for and is the honest posture: a process whose boot refused is going down, and a
 * tenant connection handed out on the way down is served by a host that verified nothing. It is also
 * called when the app terminates with the gate still pending, so a process that neither verified nor
 * refused cannot leave a waiter holding a promise nothing settles.
 *
 * A gate that is already verified STAYS verified. A refusal arriving after a clean verification is
 * the ordinary shutdown of a healthy process, and closing the gate there would refuse the connections
 * a graceful teardown is still finishing.
 */
export function refuseIsolationVerification(reason: unknown): void {
  const current = state
  if (current?.kind === 'verified') return
  state = { kind: 'refused', reason }
  if (current?.kind === 'pending') current.close(reason)
}

/**
 * Wait for the verification before a tenant connection is resolved, and refuse if it refused.
 *
 * ONE AWAITED CALL AT THE HEAD OF EVERY DRIVER'S `connect`, which is what rule 10 of
 * `check-rls-probe-choke.mjs` holds. It is at the head and not after the admission tiers because
 * `connect` returns early for a connection the manager already has, and a gate below that return
 * would be open for every tenant whose pool entry survived from an earlier request. That is root 2 of
 * the round of 2026-11-07 in the other direction, and it is the reason this one statement is first.
 */
export async function assertIsolationVerified(): Promise<void> {
  const current = state
  if (current === undefined || current.kind === 'verified') return
  if (current.kind === 'refused') throw refusalOf(current.reason)
  try {
    await current.settled
  } catch (reason) {
    throw refusalOf(reason)
  }
}

/**
 * The refusal a caller sees, carrying the boot refusal's own text as its cause.
 *
 * The original is not thrown as-is because its message is written for an operator reading a boot
 * refusal, and a request path that re-threw it would report a boot problem as if the request had
 * caused it. The cause is attached rather than summarised, so nothing is lost.
 */
function refusalOf(reason: unknown): IsolationConfigException {
  const detail = reason instanceof Error ? reason.message : String(reason)
  return new IsolationConfigException(
    `multitenancy: this process refused its tenant-isolation verification, so sol will not resolve ` +
      `a tenant connection. The refusal was: ${detail}`,
    { cause: reason }
  )
}

/** What the gate is. A spec asserts this rather than inferring the state from a timing. */
export function isolationVerificationState(): IsolationVerificationState {
  return state === undefined ? 'unarmed' : state.kind
}

/** Test-only: forget the gate, so one spec's refused process is not another's. */
export function __resetIsolationVerificationForTests(): void {
  state = undefined
}
