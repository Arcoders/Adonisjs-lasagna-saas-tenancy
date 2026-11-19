import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { getConfig } from '@adonisjs-lasagna/sol'
import AiAuditReader from '../ai_audit_reader.js'
import { emitAiGuardEvent } from '../../guards/ai_guard_audit.js'
import {
  AI_AUDIT_VERDICTS,
  type AiAuditVerdict,
  type AiAuditVerifyResult,
} from '../audit_chain_verify.js'

/**
 * Re-walk the append-only AI audit hash chain, RECONCILE it against the persisted anchors, and
 * report one of three verdicts.
 *
 * ## What changed, and the old answer was the problem
 *
 * It used to print `OK  N audit row(s) verified; the chain is intact.` whenever the fold found no
 * interior tamper, and the fold only ever visits rows that EXIST. Truncate the tail, wipe a tenant,
 * or empty the table, and that was the line an operator got. The DB triggers reject
 * UPDATE/DELETE/TRUNCATE for every role, so reaching those states means a role that can drop the
 * triggers, which is exactly the threat the chain is for.
 *
 * So `intact` now requires a reconciliation against anchors read out of the two checkpoint tables,
 * and the two cases that used to be one are separate words: `unanchored` is a deployment that runs
 * neither archive nor replication and has nothing outside the walked store to walk toward, which is
 * an honest "cannot tell" rather than a clean bill.
 *
 * ## The exit codes, and why `unanchored` is 0 by default
 *
 * `broken` is unconditionally exit 1: an anchor exists and the chain does not reach it, which has no
 * benign reading. `unanchored` is exit 0 unless `config.ai.audit.requireAnchoredVerify` says
 * otherwise, and that default is argued rather than assumed: exit 1 would fire the documented
 * nightly `verify --json || alert` on every deployment that has wired neither rail, and an alert
 * that fires every night is an alert an operator turns off. It is the user's decision of 2026-11-18,
 * and it carries the paired acknowledgement the house rule on relaxed fail-closed defaults requires:
 * the verdict is in the JSON, the guard `guard.ai_audit_unanchored` is emitted either way, and the
 * `ai_audit` doctor check reports the posture.
 */
export default class AiAuditVerify extends BaseCommand {
  static readonly commandName = 'tenant:ai:audit:verify'
  static readonly description =
    'Verify the append-only AI audit hash chain against its persisted anchors and report intact / unanchored / broken'
  static readonly options: CommandOptions = { startApp: true }

  @flags.string({
    flagName: 'tenant',
    description: 'Verify a single tenant (uuid); omit to verify every tenant',
  })
  declare tenant?: string

  @flags.boolean({ flagName: 'json', default: false, description: 'Emit a JSON result' })
  declare json: boolean

  async run() {
    const ai = getConfig().ai
    if (!ai || ai.audit?.enabled === false) {
      this.logger.log('AI audit is disabled (config.ai.audit.enabled = false); nothing to verify.')
      return
    }

    const reader = await this.app.container.make(AiAuditReader)
    const result = await reader.verifyChain(this.tenant)
    const requireAnchored = ai.audit?.requireAnchoredVerify === true

    if (this.json) this.logger.log(JSON.stringify(result, replaceMaps, 2))
    else this.logger.log(VERDICT_REPORT[result.verdict].line(result))

    // The signals are emitted whatever the exit code says, because the posture decides what a cron
    // DOES about `unanchored` and never whether it is true.
    VERDICT_REPORT[result.verdict].signal(result)

    // A CLEAN VERIFY WRITES ITS OWN ANCHOR, which is the user's decision of 2026-11-18 and the
    // third anchor source. It is the weak one and the line below says so: it attests that the
    // chain folded cleanly on a host that could also have rewritten it. What it buys is the
    // deployments that run neither archive nor replication, which otherwise answer `unanchored`
    // for ever and can never notice a truncation at all; one mark means the NEXT run can.
    //
    // The `broken` arm writes nothing, and that is the half worth stating: anchoring a chain that
    // just failed to reconcile would record the tampered state as the point the next verify
    // measures against.
    if (result.verdict !== 'broken') {
      for (const [tenant, head] of result.walked) {
        await reader.anchorCleanVerify(tenant, head)
      }
      if (result.walked.size > 0 && result.verdict === 'unanchored') {
        this.logger.log(
          `This run wrote its own anchor for ${result.walked.size} tenant(s), source "verify". It ` +
            `is the WEAK anchor: it attests that the chain folded cleanly on a host that could ` +
            `also have rewritten it, where an archive or a replication receipt says more. The next ` +
            `verify can notice a truncation, which this one could not.`
        )
      }
    }

    this.exitCode = VERDICT_REPORT[result.verdict].exitCode(requireAnchored)
  }
}

/**
 * One row per verdict: an operator line, an exit code and a signal.
 *
 * A `Record` over `AI_AUDIT_VERDICTS` and not a `switch`, which is the invariant's own choice and
 * the reason is what does NOT compile: a fourth verdict fails the build here until it has all three,
 * where a `default:` arm would have absorbed it and printed whatever that arm says. On this subject
 * that arm says "the chain is intact", because the shipped code read `result.ok`.
 */
const VERDICT_REPORT: Record<
  AiAuditVerdict,
  {
    readonly line: (result: AiAuditVerifyResult) => string
    readonly exitCode: (requireAnchored: boolean) => number
    readonly signal: (result: AiAuditVerifyResult) => void
  }
> = {
  intact: {
    line: (result) =>
      result.verdict === 'intact'
        ? `OK  ${result.checked} audit row(s) verified and reconciled against ` +
          `${result.reconciliation.anchoredTenants} anchored tenant(s) ` +
          `(${result.reconciliation.sources.join(', ')}); the chain is intact.`
        : '',
    exitCode: () => 0,
    signal: () => {},
  },
  unanchored: {
    line: (result) =>
      `UNANCHORED  ${result.checked} audit row(s) folded cleanly and this deployment holds NO ` +
      `anchor, so a truncated tail or a wiped tenant is indistinguishable from an intact chain. ` +
      `Run tenant:ai:audit:archive, or wire config.ai.audit.replication.sink, or set ` +
      `config.ai.audit.requireAnchoredVerify to make this state exit 1.`,
    // The relaxed arm, and the acknowledgement is paired: the verdict is its own word in the JSON,
    // the guard below fires, and the doctor check reports the posture.
    exitCode: (requireAnchored) => (requireAnchored ? 1 : 0),
    signal: () => {
      emitAiGuardEvent('guard.ai_audit_unanchored', {
        metadata: { reason: 'no_anchor' },
      })
    },
  },
  broken: {
    line: (result) =>
      result.verdict === 'broken'
        ? `BROKEN  tenant ${result.break.tenantId} seq ${result.break.seq}: ${result.break.reason} ` +
          `(verified ${result.checked} row(s) before the break).` +
          (result.break.reason === 'missing_head'
            ? ' A persisted anchor claims a seq this chain does not reach, so rows that were ' +
              'counted are not there: this is the truncation case, and the interior walk cannot ' +
              'see it.'
            : '')
        : '',
    exitCode: () => 1,
    signal: (result) => {
      if (result.verdict !== 'broken') return
      emitAiGuardEvent('guard.ai_audit_chain_broken', {
        tenantId: result.break.tenantId,
        metadata: { seq: result.break.seq, reason: result.break.reason },
      })
    },
  },
}

/**
 * `JSON.stringify` renders a `Map` as `{}`, which would make the reconciliation's own evidence
 * disappear from exactly the output a nightly cron pipes somewhere.
 */
function replaceMaps(_key: string, value: unknown): unknown {
  return value instanceof Map ? Object.fromEntries(value) : value
}

/** The verdicts, re-exported so a host reading the JSON has the vocabulary. */
export { AI_AUDIT_VERDICTS }
