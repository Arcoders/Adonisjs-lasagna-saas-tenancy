import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import db from '@adonisjs/lucid/services/db'
import { getConfig } from '../config.js'
import { baselineSecretColumn } from '../secrets/unpublished/baseline_secret_column.js'
import { secretAtRestColumns, writeSecretInContext } from '../secrets/secret_at_rest.js'
import { classifySecretRotation } from '../secrets/unpublished/secrets_rotation.js'

/**
 * Secret migration / rotation tooling. Stored secrets (webhook signing secrets,
 * SSO client secrets) are encrypted at rest, and reads now fail closed and are
 * domain-separated per class. This command brings every stored value to the
 * canonical `(current APP_KEY, per-class context)` form. It covers two axes:
 *
 *   - APP_KEY rotation. Set OLD_APP_KEY to the previous key:
 *       OLD_APP_KEY=<previous key> node ace tenant:secrets:reencrypt
 *     Each value that decrypts under the old key is re-encrypted under the
 *     current key.
 *   - Context migration / encrypt-at-rest. Run with OLD_APP_KEY unset:
 *       node ace tenant:secrets:reencrypt
 *     Values still encrypted under the legacy shared default context, and any
 *     plaintext-era values, are (re-)encrypted under their per-class context.
 *
 * Both axes are handled in one idempotent, resumable pass: a value already at the
 * target is skipped. The old key comes from the environment, never argv, so it
 * stays out of shell history and process listings.
 *
 * Satellite tables are matched by name in the backoffice schema (the work list is
 * single-sourced from SECRET_AT_REST_COLUMNS), so the command covers
 * `tenant_sso_configs` without core importing the sso package; an uninstalled
 * satellite is simply skipped.
 */
export default class TenantSecretsReencrypt extends BaseCommand {
  static readonly commandName = 'tenant:secrets:reencrypt'
  static readonly description =
    'Migrate/rotate stored secrets to the current APP_KEY and per-class context (reads any previous key from OLD_APP_KEY)'
  static readonly options: CommandOptions = { startApp: true }

  @flags.boolean({
    flagName: 'dry-run',
    description: 'Report what would be re-encrypted without writing',
    default: false,
  })
  declare dryRun: boolean

  async run() {
    const currentKey = process.env.APP_KEY
    if (!currentKey) {
      this.logger.error('APP_KEY is not set; cannot re-encrypt secrets.')
      this.exitCode = 1
      return
    }

    const rawOldKey = process.env.OLD_APP_KEY
    // OLD_APP_KEY is optional. Unset (or equal to the current key) means a
    // context-only migration: there is no separate key to recover from, so the
    // classifier uses the current key for the old-key attempts.
    const oldKey = rawOldKey && rawOldKey !== currentKey ? rawOldKey : currentKey
    const mode =
      oldKey === currentKey ? 'context migration' : 'APP_KEY rotation + context migration'
    this.logger.info(`Mode: ${mode}.`)

    const { backofficeConnectionName, backofficeSchemaName } = getConfig()
    const conn = db.connection(backofficeConnectionName)

    let rotated = 0
    let current = 0
    let failed = 0

    // THE REGISTRY AND NOT THE ARRAY, since 2026-11-05. The work list is sol's own two columns plus
    // whatever satellites registered through `registerSecretColumn`, so a satellite that adds an
    // encrypted column is covered by this tool without an edit to sol. Before the seam the array was
    // a hand-written list in one package naming another's tables, which is the class
    // `check-departed-relations.mjs` exists for.
    for (const { table, column, context: targetContext } of secretAtRestColumns()) {
      const exists = await conn.rawQuery(
        `SELECT 1 FROM information_schema.tables WHERE table_schema = ? AND table_name = ?`,
        [backofficeSchemaName, table]
      )
      if ((exists.rows ?? []).length === 0) {
        this.logger.info(`${table}: not installed, skipped`)
        continue
      }

      const rows: Array<{ id: string; value: string }> = await conn
        .query()
        .from(table)
        .select('id', `${column} as value`)
        .whereNotNull(column)

      for (const row of rows) {
        const decision = classifySecretRotation(row.value, oldKey, currentKey, targetContext)
        if (decision.action === 'current') {
          current++ // already at (current key, target context): idempotent skip
          continue
        }
        if (decision.action === 'failed') {
          failed++
          // THE CONTEXT IS NAMED BEFORE THE KEY IS BLAMED, which is finding 19 of the consolidated
          // round of 2026-11-05. A column whose declared context differs from the one its ciphertext
          // was written under fails every attempt this classifier makes, exactly as a lost key does,
          // and the message said the key. That is the wrong thing to tell an operator on the one
          // command they run when secrets look wrong: the key is intact, the owner of the column
          // changed what its ciphertext is separated under, and no amount of re-entering secrets
          // addresses it. `registerSecretColumn` lets a satellite override sol's own declaration for
          // a column, deliberately, so this is reachable on any host that installs one.
          // AND IT NAMES WHAT IT KNOWS RATHER THAN CHOOSING A CAUSE, which is finding 21 of the
          // round of 2026-11-06 and a correction to the repair above in both of its branches.
          //
          // The classifier knows exactly one thing about a failed row: no attempt it made opened the
          // ciphertext. It cannot know WHY, because a context change and a lost key are
          // indistinguishable from a failed decryption, and both branches claimed otherwise. The
          // re-contexted branch asserted "no key generation will open it" and "This is a context
          // change and not a lost key", which is unknowable: a column whose declared context moved
          // can ALSO have been written under a key that is gone, and that row is then told its key is
          // intact. The other branch is the same error in the more dangerous direction: with no
          // baseline, which is every column a satellite declares that sol never did, `reContexted` is
          // false and the row was reported as a key problem, so the misdiagnosis survived for exactly
          // the population the repair's own comment says makes it reachable.
          //
          // So the shape is: say the context differs where that is a fact, say that sol has no
          // baseline where it has none, and never fold "I cannot tell" into either answer. That last
          // move is this bundle's R6, and here it costs an operator a re-entry of every tenant's
          // secrets on a host where nothing was lost.
          const baseline = baselineSecretColumn(table, column)
          const reContexted = baseline !== undefined && baseline.context !== targetContext
          this.logger.error(
            reContexted
              ? `${table}.${column} id=${row.id}: did not decrypt under context ` +
                  `"${targetContext}". Sol declares this column under "${baseline.context}", so a ` +
                  `satellite has re-declared it, and ciphertext written under the other context ` +
                  `cannot be opened under this one by any key. That is the FIRST thing to check, ` +
                  `and it is not a verdict: this row may also have been written under a key ` +
                  `generation that is gone, which looks identical from here. Reconcile the ` +
                  `declaration before re-entering anything.`
              : baseline === undefined
                ? `${table}.${column} id=${row.id}: did not decrypt under context ` +
                  `"${targetContext}", and sol declares no baseline for this column, so it is one a ` +
                  `satellite owns. Sol cannot tell a context change from a lost key here, because ` +
                  `it has nothing to compare the declaration against: ask the package that declared ` +
                  `this column whether its context moved BEFORE treating this as a key loss.`
                : `${table}.${column} id=${row.id}: not recoverable under the current or old ` +
                  `APP_KEY, and its context matches sol's own declaration, so a context change is ` +
                  `ruled out for this row.`
          )
          continue
        }

        if (!this.dryRun) {
          await conn
            .query()
            .from(table)
            .where('id', row.id)
            .update({ [column]: writeSecretInContext(decision.plaintext, targetContext) })
        }
        rotated++
      }
      this.logger.info(`${table}.${column}: processed ${rows.length} row(s)`)
    }

    const verb = this.dryRun ? 'would re-encrypt' : 're-encrypted'
    this.logger.info(`Summary: ${verb} ${rotated}, already current ${current}, failed ${failed}`)
    if (failed > 0) {
      this.logger.error(
        'Some secrets did not decrypt, and this command cannot tell you why: a context change and ' +
          'a key generation that is gone are indistinguishable from a failed decryption. Read the ' +
          'per-row errors, which say which of the three things sol can actually establish. A row ' +
          'naming a context sol declares differently is a declaration to reconcile first, and ' +
          'reconciling it costs nothing if the key turns out to be the problem after all. A row on ' +
          'a column sol declares no baseline for is one only its owning satellite can answer about. ' +
          "A row whose context matches sol's own declaration is the one case where a key " +
          'generation is the remaining explanation, and that is the only row to re-enter or restore ' +
          'from backup. Nothing has been written: re-running after a reconciliation is safe, and ' +
          '--dry-run reports the same classification without touching a row.'
      )
      this.exitCode = 1
      return
    }
    this.logger.success(this.dryRun ? 'Dry run complete' : 'Secrets migrated')
  }
}
