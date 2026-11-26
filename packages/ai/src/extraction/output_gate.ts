import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { AI_FRAGMENT_MAX_CHARS, DEFAULT_AI_OUTPUT_OVERLAP_CHARS } from '../config/constants.js'
import type { AIOutputDlpConfig, RedactOutput } from '../config/define_config.js'
import {
  applyPayload,
  type FragmentGate,
  type MeasuredFragment,
} from '../stream/fragment_pipeline.js'
import { fragmentPayloadChars, type FragmentChars } from '../config/fragment_chars.js'
import { outputDlpEngaged, resolveDlpAction } from '../runtime/dlp_action.js'
import { createDlpInspector, type DlpStats } from './output_dlp.js'
import {
  chainOutputInspectors,
  createOutputWindow,
  type OutputInspector,
  type OutputWindowStats,
} from '../stream/output_window.js'

/**
 * The output gate: the one choke point every streamed chat fragment passes
 * through before its bytes reach the socket.
 *
 * Three stages, and the order is the whole design:
 *
 *   bound -> window(detectors -> host redactor) -> bound
 *
 * The mandatory byte bound applies FIRST and LAST, so it holds even against an
 * inspector that expands a chunk past it. Everything between is policy: the
 * built-in decidable detectors, then the host's `redactOutput` hook as
 * defense-in-depth. Neither is the isolation control; the tenant-pure context and
 * the bound are the guarantee, and no redactor can detect a leak that a
 * tenant-pure context already makes impossible.
 *
 * The gate sits UPSTREAM of the recording tee, so whatever it emits is what the
 * client receives, what the idempotency cache replays, and what conversation
 * memory persists. `tokens` is preserved through every stage: the provider
 * generated them and redacting the display does not refund them.
 */

/**
 * The interim output-bound gate: a payload over the byte bound aborts without writing it.
 *
 * It read `fragment.data`, which on a `tool_call` frame is the empty string, so this
 * bound admitted an extraction answer of any size at all. The payload is the
 * measured string now, whichever carrier it travels on.
 *
 * ## C1 (D2-I1): THE NUMBER IS MINTED AND THE COMPARISON IS NOT MINE
 *
 * The size comes from `fragmentPayloadChars`, which is the only producer of a
 * `FragmentChars`, so this bound cannot compute an answer size any other way: a
 * `number` is not assignable to the parameter of `exceedsAnswerBound`, which means
 * neither `measured.payload.length` nor the destructured `data.length` spelling
 * compiles there. What that buys is not this line, which was already right after X1.
 * It is that the NEXT bound somebody writes reads the same number, classified by
 * carrier and by frame name, rather than reaching for whichever field was in scope.
 *
 * ## WHAT IS DELIBERATELY NOT DONE HERE, and it diverges from the invariant
 *
 * C1 prescribes `createBoundedFragmentGate({ maxToolArgsChars })`, bounding
 * `toolCall.arguments` against the resolved tool-argument ceiling instead of against
 * `AI_FRAGMENT_MAX_CHARS`. Measured against the tree, that is the wrong ceiling on the
 * only call site where it would ever apply.
 *
 * The gate measures `toolCall.arguments` in exactly one place, the EXTRACT path, where
 * the forced tool call is the answer; on the chat path the tool loop intercepts
 * tool-call frames and yields a notice, so the carrier never reaches a gate at all.
 * `tools.maxToolArgsChars` bounds a tool's INPUT, on the other rail, and its default is
 * 8,000 against this constant's 16,384. Wiring it here would silently tighten every
 * extraction by more than half, under a knob named for something else, while the
 * ceilings that genuinely own an extraction answer are this one per fragment and
 * `extract.maxOutputChars` in total.
 *
 * And a factory whose single parameter both call sites would fill with the same
 * constant is a knob with no reader, which is the shape this bundle spends its waves
 * deleting. So the signature does not move. What the tool-argument ceiling got instead
 * is a refusal EARLIER, at the loop's retention, where the string is resident and no
 * gate runs: see `tool_loop.ts`.
 */
export function boundedFragmentGate(measured: MeasuredFragment): MeasuredFragment | null {
  // `applyPayload` FIRST, and a shipped spec is what said so. The first version of this
  // line read `measured.fragment`, which is the payload as the provider sent it, so the
  // composer's re-apply after inspection measured the ORIGINAL bytes and an inspector
  // that expanded a chunk past the cap walked straight through: "the mandatory bound
  // applies first AND LAST" is the composer's whole design and this broke the second
  // half. `security_output_dlp_split_fragment.spec.ts` caught it, which is the class
  // this bundle keeps measuring, a repair creating the defect it repairs.
  //
  // `applyPayload` is the identity when nothing rewrote, so the ordinary path allocates
  // nothing, and what the bound holds is what ships.
  return exceedsAnswerBound(fragmentPayloadChars(applyPayload(measured))) ? null : measured
}

/**
 * Whether a minted answer size crosses the per-fragment ceiling.
 *
 * Its parameter is the brand, which is the whole of C1 at this file: there is no way to
 * call it with a length somebody read off a field.
 */
function exceedsAnswerBound(chars: FragmentChars): boolean {
  return chars > AI_FRAGMENT_MAX_CHARS
}

/** A mutable per-stream redaction counter the host stage bumps; read once to emit the metric. */
export interface RedactionStats {
  redactions: number
}

export interface OutputGateOptions {
  /** The mandatory byte bound, applied first and last. */
  readonly bound: FragmentGate
  readonly ctx: HttpContext
  readonly tenant: TenantModelContract
  /** The built-in detector policy, when the host opted into one. */
  readonly dlp?: AIOutputDlpConfig | undefined
  /** The host's own redaction hook, when wired. */
  readonly redactOutput?: RedactOutput | undefined
  readonly redactionStats: RedactionStats
  readonly windowStats: OutputWindowStats
  readonly dlpStats: DlpStats
}

/**
 * Compose the gate for one stream. With neither detectors nor a host hook there
 * is nothing to inspect, so the bound is returned unwrapped and the path is
 * byte-for-byte what it was: no window, no retained tail, no allocation per
 * fragment.
 */
export function composeOutputGate(options: OutputGateOptions): FragmentGate {
  const { bound } = options
  const inspectors: OutputInspector[] = []

  const detectors = options.dlp?.detectors ?? []
  // The engagement test is `runtime/dlp_action.ts`'s and not this file's, for the reason
  // `resolveDlpAction` already lives there: `compliance/posture.ts` reports whether output
  // inspection runs, and a posture that decided it from a second copy of this condition
  // would be true by coincidence. The local above is the VALUE the inspector takes; the
  // call below is the shared DECISION.
  if (outputDlpEngaged(options.dlp)) {
    inspectors.push(
      createDlpInspector(
        { detectors, onMatch: resolveDlpAction(options.dlp?.onMatch) },
        options.tenant.id,
        options.dlpStats
      )
    )
  }
  if (options.redactOutput) {
    inspectors.push(
      hostRedactionInspector(
        options.redactOutput,
        options.ctx,
        options.tenant,
        options.redactionStats
      )
    )
  }

  const inspect = chainOutputInspectors(inspectors)
  if (!inspect) return bound

  const window = createOutputWindow(
    inspect,
    {
      overlapChars: options.dlp?.overlapChars ?? DEFAULT_AI_OUTPUT_OVERLAP_CHARS,
      tenantId: options.tenant.id,
    },
    options.windowStats
  )

  return (measured) => {
    const bounded = bound(measured)
    if (bounded === null) return null
    // THE PAYLOAD, which is the whole of X1 at this line. It was `bounded.data`, so
    // on the extract path the window inspected the empty string and a detector
    // configured against the answer saw nothing, while the host's `redactOutput`
    // hook was handed nothing to mask. A stage that returned `null` refused the
    // answer and a stage that REWROTE it changed nothing at all.
    const inspected = window(bounded.payload)
    if (inspected === null) return null
    if (inspected === bounded.payload) return bounded
    // Re-apply the mandatory bound to the rewritten text, so it holds even if an
    // inspector expanded the chunk. The fragment is untouched: `applyPayload` is
    // what writes the rewrite back onto its carrier, once, at the pipeline.
    return bound({ fragment: bounded.fragment, payload: inspected })
  }
}

/**
 * The host `redactOutput` stage.
 *
 * Fail-closed, exactly as before this wave: a hook that throws, or returns
 * something that is not a string, aborts the stream rather than letting
 * unredacted bytes out. A `null` return is a deliberate host abort. The counter
 * bumps on every fragment the hook changed or aborted, which is what makes an
 * over-eager host policy visible as a rate rather than as silence.
 *
 * The hook now receives `overlap + fragment` as its `chunk`, which is the point
 * of the window and also the one behaviour change a host can notice: a hook that
 * rewrites the overlap region has rewritten bytes already on the wire, and the
 * window aborts rather than emit half a redaction. An idempotent redactor (one
 * that leaves already-masked text alone, which is what any real one does) never
 * reaches that edge.
 */
function hostRedactionInspector(
  redactOutput: RedactOutput,
  ctx: HttpContext,
  tenant: TenantModelContract,
  stats: RedactionStats
): OutputInspector {
  return ({ overlap, fragment }) => {
    const chunk = overlap + fragment
    let out: string | null
    try {
      out = redactOutput(ctx, tenant, chunk)
    } catch {
      stats.redactions += 1
      return null
    }
    if (out === null || typeof out !== 'string') {
      stats.redactions += 1
      return null
    }
    if (out !== chunk) stats.redactions += 1
    return out
  }
}
