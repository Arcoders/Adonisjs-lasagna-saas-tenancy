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
 *
 * ## THE FILE'S NAME IS NARROWER THAN ITS SUBJECT SINCE D7-I1
 *
 * It holds one resolver and one predicate now, which are the two answers the gate and the
 * report must not reach separately. `check-ai-companion-brands.mjs` carries the same note
 * about itself; renaming a module every rail reaches is a worse trade than a sentence
 * here.
 */
export function resolveDlpAction(onMatch: AiDlpAction | undefined): AiDlpAction {
  return onMatch ?? DEFAULT_AI_DLP_ACTION
}

/**
 * Whether output inspection RUNS: the one predicate that decides it, for every reader.
 *
 * ## Why this is a function and was a sentence
 *
 * `extraction/output_gate.ts` composed no inspector when `detectors.length > 0` was
 * false, `compliance/posture.ts` reported `kind: 'off'` when `detectors.length === 0`, and
 * the posture's own docblock asserted in prose that "`kind: 'off'` here and an uninspected
 * stream there are the same condition rather than two readings of it". That is a
 * load-bearing claim in a comment, which `00-foundation.md` says has to become a type, a
 * named spec or nothing. It is one call now, so the claim is checked by the compiler
 * resolving one name.
 *
 * It is also what makes `DeployPosture.extractionBodyInspected` honest rather than
 * flattering. That field read `config.ai.extract.inspectBody === true`, the host's REQUEST
 * for inspection, so a deployment that turned the flag on and configured no detector
 * attested to a regulator that an extraction body is inspected while the gate composed
 * nothing. The honest answer is the conjunction, and the second half of it is this
 * predicate.
 *
 * ## The limit, in the words `10-compliance-erasure.md` G1 uses
 *
 * This is an honest weak mechanism. A brand forces a value's shape and never its
 * derivation, so nothing here stops a future author spelling the test again somewhere
 * else; what it buys is one owner, a scan that makes a second spelling a red run
 * (`scripts/check-ai-posture-reading-minted.mjs` rules 3 and 4), and a behavioural oracle
 * where the parity spec used to assert the flag.
 *
 * The parameter is the structural slice rather than `AIOutputDlpConfig`, because the gate
 * holds its policy as an optional option and the posture reads it off config: both pass
 * `undefined` for "the host configured no block at all", and an absent block and an empty
 * list are the same answer here on purpose.
 */
export function outputDlpEngaged(
  dlp: { readonly detectors?: readonly string[] } | undefined
): boolean {
  return (dlp?.detectors?.length ?? 0) > 0
}
