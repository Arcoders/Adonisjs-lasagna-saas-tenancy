import { DEFAULT_AI_DLP_ACTION, type AiDlpAction } from '../config/constants.js'

/**
 * The action a detector match takes, resolved from what the host wrote: `undefined`
 * in, the pinned default out.
 *
 * ## WHY IT LIVES IN `runtime/` AND NOT BESIDE THE INSPECTOR
 *
 * It was in `extraction/output_dlp.ts`, beside the only caller it had. D7-I2 gives it a
 * second one in `compliance/posture.ts`, and the module ratchet refused that import:
 * `AI_MODULE_GRAPH` declares `config -> compliance` and not the reverse, so reading
 * {@link DEFAULT_AI_DLP_ACTION} as a VALUE from `compliance/` closes a cycle in a
 * runtime graph wave 1 deliberately left acyclic, and `compliance -> extraction` is not
 * an edge either. `runtime/wire_accumulator.ts` met the same refusal and its docblock
 * carries the answer: of the two ways out the layering spec offers, move the code or
 * declare the edge, the edge is the wrong one. `runtime -> config` IS declared, and
 * every module that needs this answer may import `runtime/`. Moving the VOCABULARY here
 * instead was measured and refused: `config/validate_config.ts:632` reads the
 * `AI_DLP_ACTIONS` array as a value to validate a host's block, and `config -> runtime`
 * is not an edge, so that trade swaps one red run for another.
 *
 * ## WHY ONE RESOLVER AND NOT TWO READS OF THE SAME DEFAULT
 *
 * What this feeds on the compliance side is the posture an attestation CLAIMS, and what
 * it feeds in `extraction/output_gate.ts` is what the deployment DOES. Spelling
 * `onMatch ?? DEFAULT_AI_DLP_ACTION` in both places would make the claim true by
 * coincidence: nothing holds the two readings equal, so the day one of them learns about
 * a second source for the action the other keeps attesting the old answer, and an
 * attestation that is right by accident is the shape this rail exists to close. One
 * resolver makes the attested action the applied action by construction.
 *
 * That both callers are reading the same input is measured rather than assumed: the two
 * sites composing the gate (`chat/ai_chat_controller.ts:730` and
 * `extraction/ai_extract_controller.ts:1186`) pass `ai?.outputDlp` straight from
 * `config.ai`, with no per-request override anywhere, which is what makes a posture
 * derived from config alone an honest statement about every request.
 */
export function resolveDlpAction(onMatch: AiDlpAction | undefined): AiDlpAction {
  return onMatch ?? DEFAULT_AI_DLP_ACTION
}
