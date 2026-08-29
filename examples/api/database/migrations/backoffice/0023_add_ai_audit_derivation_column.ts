import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Canonical-fields v3 for the AI audit chain. Mirrors the satellite's
 * `0006_add_ai_audit_derivation_column.stub` (the source of truth) that `configure` copies
 * into a host app; the demo carries it as a real backoffice migration so the AI e2e run
 * against the schema the writer actually expects.
 *
 * Without it every AI request fails closed with `audit_write_failed`, for the reason the
 * v2 migration next door already spells out: the writer's INSERT names every column of
 * `AI_AUDIT_COLUMNS` unconditionally, so one absent column is a 42703 on every append.
 *
 * It went missing for a whole wave, and the way it stayed hidden is worth recording. The
 * AI integration and chaos tiers drop and recreate `backoffice.ai_audit_logs` from
 * `tests/helpers/real_audit_pg.ts`, which DOES carry the column, so any machine that had
 * run those tiers had a correct table and a green e2e suite. The demo's own migration
 * ledger told the truth the whole time: it lists 0018 and 0022 and nothing else.
 */
export default class extends BaseSchema {
  protected tableName = 'ai_audit_logs'

  async up() {
    this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {
      table.text('derivation').nullable()
    })
  }

  async down() {
    this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {
      table.dropColumn('derivation')
    })
  }
}
