import { getConfig } from '../../config.js'
import {
  determinePgBouncerPosture,
  getDetectedPgBouncerPosture,
} from '../../isolation/unpublished/pgbouncer_probe.js'
import type { DoctorCheck, DiagnosisIssue } from '../types.js'

/**
 * F3 — report the PgBouncer posture. Prefers the posture the boot probe recorded;
 * falls back to deriving it from config (so the check is meaningful even if the
 * probe has not run, e.g. in a diagnostic-only invocation). Purely informational:
 * it never fails a deploy on its own and reflects that detection touches no cap.
 *
 *  - `off` (or unconfigured): nothing to report.
 *  - `transaction` / `session` (declared): an `info` line confirming the mode and
 *    that the tenant routing path is pooler-safe.
 *  - `auto` that could not confirm a mode: a `warn` advising an explicit
 *    declaration (transaction pooling is never assumed).
 */
const pgBouncerCheck: DoctorCheck = {
  name: 'pgbouncer',
  description: 'Reports the detected/declared PgBouncer pooling posture and its pooler-safety.',

  async run(): Promise<DiagnosisIssue[]> {
    const posture =
      getDetectedPgBouncerPosture() ?? determinePgBouncerPosture(getConfig().isolation.pgBouncer)

    if (posture.mode === 'off') return []

    if (posture.mode === 'unknown') {
      return [{ code: 'pgbouncer_mode_unknown', severity: 'warn', message: posture.note }]
    }

    // A STATIC code with the mode carried in meta, never an interpolated/template code
    // string — a dynamic code is invisible to the fix-coverage census and cannot be triaged.
    return [
      {
        code: 'pgbouncer_pooling_mode',
        severity: 'info',
        message: posture.note,
        meta: { mode: posture.mode },
      },
    ]
  },
}

export default pgBouncerCheck
