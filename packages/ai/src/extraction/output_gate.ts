import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import { AI_FRAGMENT_MAX_CHARS, DEFAULT_AI_OUTPUT_OVERLAP_CHARS } from '../config/constants.js'
import type { AIOutputDlpConfig, RedactOutput } from '../config/define_config.js'
import type { StreamFragment } from '../config/ai_provider_contract.js'
import { resolveDlpAction } from '../runtime/dlp_action.js'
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

/** The interim output-bound gate: a fragment over the byte bound aborts without writing it. */
export function boundedFragmentGate(fragment: StreamFragment): StreamFragment | null {
  return fragment.data.length > AI_FRAGMENT_MAX_CHARS ? null : fragment
}

/** A mutable per-stream redaction counter the host stage bumps; read once to emit the metric. */
export interface RedactionStats {
  redactions: number
}

export interface OutputGateOptions {
  /** The mandatory byte bound, applied first and last. */
  readonly bound: (fragment: StreamFragment) => StreamFragment | null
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
export function composeOutputGate(
  options: OutputGateOptions
): (fragment: StreamFragment) => StreamFragment | null {
  const { bound } = options
  const inspectors: OutputInspector[] = []

  const detectors = options.dlp?.detectors ?? []
  if (detectors.length > 0) {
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

  return (fragment) => {
    const bounded = bound(fragment)
    if (bounded === null) return null
    const inspected = window(bounded.data)
    if (inspected === null) return null
    if (inspected === bounded.data) return bounded
    // Re-apply the mandatory bound to the rewritten text, so it holds even if an
    // inspector expanded the chunk. Keep tokens: provider cost is unchanged.
    return bound({ ...bounded, data: inspected })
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
