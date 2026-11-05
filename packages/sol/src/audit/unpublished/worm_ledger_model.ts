import { registerModel } from '../../models/registry.js'
import { __declareSolOwnedModel } from '../../models/unpublished/model_registry_seam.js'
import { TenantBackofficeModel } from '../../models/tenant_backoffice_model.js'
import { WORM_LEDGER_TABLE } from '../worm_ledger_writer.js'

/**
 * Sol's WORM ledger as a DECLARATION, which is the second relation `13-audit-worm.md`'s WRM-11 owns
 * and the half of it that had no carrier at all until 2026-11-05.
 *
 * WHY A MODEL FOR A RELATION NOTHING QUERIES THROUGH A MODEL. `worm_ledger` is written by
 * `worm_ledger_writer.ts` in raw SQL over an injected client, because the writer predates every
 * construct in this directory and because its append has to serialise a tail read against an insert
 * under an advisory lock, which is not a thing a Lucid static expresses. So this class issues no
 * query and is not meant to: what it carries is the four statics ISO-05's derivation and ISO-13's
 * renderer read, and `registerModel` is what puts them where those two look. Before this file the
 * relation was a table name and a writer, declared nowhere, so the derivation could not see it and
 * the renderer wrote no policy for it. Decision 11 of `13-audit-worm.md` section 8 names it a
 * per-tenant shared-plane relation sol owns in the same sentence as `tenant_audit_logs`, and a
 * relation that no declaration reaches is one the derivation leaves out of a set the choke then
 * refuses by name.
 *
 * THE NARROWING IS THE FEATURE HERE AND NOT A COST, which is the one way this class differs from its
 * sibling. Extending `TenantBackofficeModel` makes all twenty-two Lucid statics `never`, so there is
 * no spelling in which a caller reaches this relation through the ORM at all: not `query()`, not
 * `create()`, and `forTenant` only with a scope and a bound it would have nothing to do with. That is
 * exactly WRM-11's statement about this table, that a row reaches it through one append function and
 * the runtime role holds no write privilege, expressed in the type system for the half of the world
 * that is TypeScript. The engine half is the migration's.
 *
 * `tenantNull` IS `not-null` AND ITS SIBLING'S IS NOT, which is the only axis on which the two
 * members of `IMMUTABLE_TABLES` disagree. Decision 11 assigns them separately and the reason is in
 * the stubs: `create_worm_ledger_table` writes a `NOT NULL` tenant and `create_tenant_audit_logs_table`
 * writes a nullable one, because an audit row can be a platform action belonging to no tenant while a
 * WORM entry is always somebody's chain. ISO-05's boot comparison reads the column's real nullability
 * against this declaration and refuses a contradiction, so a migration that loosened the column would
 * be named rather than silently reinterpreted.
 *
 * The table name is read from {@link WORM_LEDGER_TABLE} rather than written again, which is discipline
 * rule 3 and the same tie `immutable_tables.ts` explains about its own two literals.
 */
export default class WormLedgerEntryModel extends TenantBackofficeModel {
  static readonly table = WORM_LEDGER_TABLE

  /** ISO-01's column, the one `UNIQUE(tenant_id, seq)` chains per tenant. */
  static tenantColumn = 'tenant_id'
  /** ISO-14's meaning: every entry belongs to a tenant, which the migration writes as `NOT NULL`. */
  static tenantNull = 'not-null' as const
  /** ISO-13's reader, the same grant decision 11 puts both chain tables behind. */
  static platformRead = { grant: 'audit:read' } as const
}

/** ISO-01's choke, as a statement for the reason `tenant_audit_log.ts` records at its own call. */
__declareSolOwnedModel(registerModel(WormLedgerEntryModel))

export { WormLedgerEntryModel }
