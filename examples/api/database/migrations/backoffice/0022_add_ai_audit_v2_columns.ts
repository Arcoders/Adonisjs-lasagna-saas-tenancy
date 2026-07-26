import { BaseSchema } from '@adonisjs/lucid/schema'

/**
 * Canonical-fields v2 for the AI audit chain. Mirrors the satellite's
 * `0004_add_ai_audit_v2_columns.stub` (the source of truth) that `configure` copies into a
 * host app; the demo carries it as a real backoffice migration so the AI e2e run against
 * the schema the writer actually expects.
 *
 * Without it every AI request fails closed with `audit_write_failed`, because the writer
 * stamps `fields_version` on every row and the column would not exist. The rationale for
 * each column, and for putting the version on the row rather than in a cutover table,
 * lives in the stub.
 */
export default class extends BaseSchema {
  protected tableName = 'ai_audit_logs'

  async up() {
    this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {
      table.smallint('fields_version').notNullable().defaultTo(1)
      table.string('model_version').nullable()
      table.integer('latency_ms').nullable()
      table.bigInteger('estimated_cost_micros').nullable()
      table.bigInteger('actual_cost_micros').nullable()
      table.specificType('policy_digest', 'char(64)').nullable()
    })
  }

  async down() {
    this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {
      table.dropColumn('policy_digest')
      table.dropColumn('actual_cost_micros')
      table.dropColumn('estimated_cost_micros')
      table.dropColumn('latency_ms')
      table.dropColumn('model_version')
      table.dropColumn('fields_version')
    })
  }
}
