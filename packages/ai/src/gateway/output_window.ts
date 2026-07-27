import { emitAiGuardEvent } from '../isthmus/ai_guard_audit.js'

/**
 * The sliding inspection window over streamed output.
 *
 * The output gate has always run per fragment, which means a pattern split
 * across two fragments is invisible to *any* inspector, host hook or built-in
 * detector. That is a defect in a shipped mechanism, not a missing feature, so
 * the window applies wherever an inspector is configured rather than only when
 * the built-in detectors are turned on.
 *
 * The window keeps a bounded tail of what it already emitted and hands
 * `overlap + fragment` to the inspector, so a match that straddles the seam is
 * visible. The tail lives in process memory for the life of one stream and goes
 * nowhere else: not to the recording tee, not to a log line, not to a span
 * attribute.
 *
 * **The retained overlap is post-redaction emitted text, and that is a real
 * limit rather than an implementation detail.** Once a match is masked, the tail
 * carried forward holds the mask token rather than the original bytes, so a
 * second secret overlapping the masked span is evaluated against altered
 * context. Retaining the pre-redaction text instead would mean holding
 * un-redacted secrets in memory longer than the moment they passed through,
 * which is the worse trade for a package whose whole posture is that sensitive
 * bytes are transient. It is decided deliberately and pinned by a spec so nobody
 * "improves" it later.
 */

/** What an inspector sees: the already-emitted tail, and the newly arrived fragment. */
export interface OutputWindowView {
  /** Bytes already on the wire. Rewriting them is an abort, not a redaction. */
  readonly overlap: string
  /** The bytes about to go out. */
  readonly fragment: string
}

/**
 * Inspect one window. Returns the (possibly rewritten) WHOLE window, i.e. what
 * `overlap + fragment` should become, or `null` to abort the stream. Returning
 * the input unchanged is the pass-through case and costs nothing.
 */
export type OutputInspector = (window: OutputWindowView) => string | null

/** Per-stream window bookkeeping, read once after the stream to emit telemetry. */
export interface OutputWindowStats {
  /** Set when an inspector tried to rewrite bytes that were already on the wire. */
  diverged: boolean
}

export interface OutputWindowOptions {
  /** How many characters of emitted output to carry forward. Zero disables the carry. */
  readonly overlapChars: number
  /** Whose stream this is, for the divergence guard event. */
  readonly tenantId: string
}

/**
 * Build the per-stream window pump. The returned function takes one fragment's
 * text and returns what to emit, or `null` to abort.
 *
 * **The one hard edge, fail-closed.** If the inspector's return does not start
 * with the overlap it was given, it rewrote bytes that are already on the wire
 * and cannot be un-sent. Emitting the remainder would put half a redaction in
 * front of the user: the leading half of the secret already delivered, the
 * trailing half masked, which is worse than either masking it or not. So the
 * stream aborts and `guard.ai_output_window_diverged` says why. In practice this
 * is what a cross-fragment match under `'mask'` does, and it is the honest
 * outcome for that case.
 */
export function createOutputWindow(
  inspect: OutputInspector,
  options: OutputWindowOptions,
  stats: OutputWindowStats
): (fragment: string) => string | null {
  const overlapChars = Math.max(0, Math.trunc(options.overlapChars))
  let overlap = ''

  return (fragment) => {
    const inspected = inspect({ overlap, fragment })
    // A null is a deliberate abort; a non-string is a misbehaving host inspector
    // treated as one, because the alternative is emitting whatever it returned.
    if (inspected === null || typeof inspected !== 'string') return null

    if (!inspected.startsWith(overlap)) {
      stats.diverged = true
      emitAiGuardEvent('guard.ai_output_window_diverged', { tenantId: options.tenantId })
      return null
    }

    const emitted = inspected.slice(overlap.length)
    // The carry is taken from what was actually emitted, so the next window is a
    // faithful view of the wire rather than of what an inspector wished had gone out.
    overlap = overlapChars === 0 ? '' : (overlap + emitted).slice(-overlapChars)
    return emitted
  }
}

/**
 * Run inspectors left to right over one window, each seeing the previous one's
 * rewrite. The split point never moves: a stage that rewrites the overlap short
 * circuits and hands its return straight to the window, whose divergence check
 * is the single place that decision is made. Re-splitting here instead would
 * mean two modules deciding what counts as "already sent", which is one too many.
 */
export function chainOutputInspectors(
  inspectors: readonly OutputInspector[]
): OutputInspector | undefined {
  if (inspectors.length === 0) return undefined
  if (inspectors.length === 1) return inspectors[0]
  return ({ overlap, fragment }) => {
    let current = fragment
    for (const inspect of inspectors) {
      const out = inspect({ overlap, fragment: current })
      if (out === null || typeof out !== 'string') return null
      if (!out.startsWith(overlap)) return out
      current = out.slice(overlap.length)
    }
    return overlap + current
  }
}
