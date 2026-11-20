/**
 * Let Node run its rejection bookkeeping, so a spec can assert that nothing was reported.
 *
 * PROMOTED FROM `@integration/fault_injection/client_disconnect_mid_tool_execution.spec.ts` RATHER
 * THAN REWRITTEN, which is D9's fix order and not tidiness. That ordering row reads: "A hand-rolled
 * microtask settle passes with the bug planted, and this repo has the written post-mortem at
 * `resilience_companion_tick_never_escapes.spec.ts`. Writing the spec first means writing the inert
 * version first."
 *
 * WHY THE OBVIOUS VERSION IS INERT. Node emits `unhandledRejection` in its per-tick bookkeeping,
 * AFTER the microtask queue drains. So a witness that awaits a microtask or two and then asserts
 * that no rejection was captured passes whether or not the code under test swallowed anything: the
 * event simply has not been emitted yet. That spec would be green with the defect planted, which is
 * the worst kind of witness, because its name says it is watching for exactly the thing it cannot
 * see. The loop below hands control back five times and then waits a real timer, which is what the
 * one spec in this tree that got it right does.
 *
 * It is not a general-purpose sleep and should not become one: it exists so a case can assert an
 * ABSENCE, and an absence asserted too early is not an absence.
 */
export async function settleRejectionBookkeeping(): Promise<void> {
  for (let i = 0; i < 5; i++) await new Promise<void>((resolve) => setImmediate(resolve))
  await new Promise<void>((resolve) => setTimeout(resolve, 20))
}
