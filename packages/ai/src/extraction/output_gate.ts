import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { AI_FRAGMENT_MAX_CHARS, DEFAULT_AI_OUTPUT_OVERLAP_CHARS } from '../config/constants.js'
import type { AIOutputDlpConfig, RedactOutput } from '../config/define_config.js'
import type { FragmentGate, MeasuredFragment } from '../stream/fragment_pipeline.js'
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
 */
export function boundedFragmentGate(measured: MeasuredFragment): MeasuredFragment | null {
  return measured.payload.length > AI_FRAGMENT_MAX_CHARS ? null : measured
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
