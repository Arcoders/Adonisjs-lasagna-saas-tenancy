import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import AiActionLedger from '../action_ledger.js'

/**
 * Reclaim the expired rows of the action ledger, and the reason this command exists is
 * the reason it did not before.
 *
 * `AiActionLedger.sweepExpired` shipped with NO CALLER anywhere under `src/`, `commands/`
 * or `providers/`. That was survivable while the rows were only a spent-token fence:
 * an expired row is dead for correctness, its effect key can never recur, and the claim
 * takes a stale row over rather than conflicting with it, so nothing broke. What changed
 * on 2026-11-12 is the replay hand-back. A settled row's `result` holds the handler's own
 * output and that output is now SHOWN to the principal who approved the action, so the
 * rows are a person's data for as long as they exist and retention stopped being
 * cosmetic. A reclaimer that nothing runs is retention nobody performs.
 *
 * IT IS DELIBERATELY NOT THE ANSWER TO PER-USER ERASURE, and the ordering `07-tools-hitl.md`
 * states is why: the sweep is TIME-based and an erasure request is PERSON-based, so wiring
 * this first would have made retention look solved, rows disappearing after fifteen
 * minutes, while a per-user erasure completed over a row holding that user's data and
 * reported `ok`. `purgeUser` reaching the ledger landed first, in the same rail, and this
 * is the second half: the rows nobody asked about still go away.
 *
 * Exits 0 and prints what it removed, so it slots into a cron the way the audit verify
 * does: `node ace tenant:ai:actions:sweep --json`.
 */
export default class AiActionsSweep extends BaseCommand {
  static readonly commandName = 'tenant:ai:actions:sweep'
  static readonly description =
    'Delete expired rows from the AI action ledger (the at-most-once fence) and report the count'
  static readonly options: CommandOptions = { startApp: true }

  @flags.boolean({ flagName: 'json', default: false, description: 'Emit a JSON result' })
  declare json: boolean

  async run() {
    const ledger = await this.app.container.make(AiActionLedger)
    const removed = await ledger.sweepExpired()

    if (this.json) {
      this.logger.log(JSON.stringify({ removed }, null, 2))
      return
    }
    this.logger.log(
      this.colors.green(
        `OK  ${removed} expired action-ledger row(s) removed. Expired rows hold no ` +
          'correctness value, their effect keys can never recur, and since the replay ' +
          "hand-back they carry a person's data until they are gone."
      )
    )
  }
}
