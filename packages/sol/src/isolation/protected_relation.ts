import type { RowScopePlane } from './plane_row_scope.js'

/**
 * One relation ISO-05 derived as having to carry a row policy, as the element of the set boot
 * computes and the probe is asked about.
 *
 * It is a record rather than a bare relation name, and each member is here because a refusal or a
 * query needs it. `20-execution.md`'s own habit of naming the subject in a refusal is the reason
 * `model` is carried: the configuration array this derivation replaces could only ever name a table,
 * so a boot failure over it said "table X has no policy" and left the operator to find which model
 * put it there. The derived set knows, so the refusal says.
 *
 * `plane` is narrowed to {@link RowScopePlane} by construction: a relation enters this set only
 * because its plane's wall is a row predicate, so there is no arm of this type for a relation behind
 * a schema. That narrowing is what lets a caller read the plane's setting out of `PLANE_ROW_SCOPE`
 * without handling an absent one.
 *
 * `relation` is the BARE relation name and never schema-qualified, which is the one thing to know
 * before passing it anywhere. Lucid's `Model.table` is bare and the adapter qualifies it per plane at
 * query time, so the schema a relation lives in is a property of its plane and of the host's
 * configuration rather than of this row: `backofficeSchemaName` for the shared plane and
 * `centralSchemaName` for the tenant plane under `rowscope-pg`. `probeRlsCatalog` takes the schema
 * and the relation names as two arguments for exactly that reason, and a qualified name here would
 * be matched against `pg_class.relname`, which is also bare, and find nothing.
 */
export interface ProtectedRelation {
  /** The plane whose wall is a row predicate, so whose setting this relation's policy reads. */
  readonly plane: RowScopePlane
  /** The bare relation name, as `Model.table` reports it. */
  readonly relation: string
  /**
   * The column holding the tenant, from the model's own `static tenantColumn`.
   *
   * It is the DATABASE column and not a property name: Lucid's naming strategy maps one to the other,
   * ISO-05's derivation and ISO-13's policies both render SQL from it, and `06-isolation.md` section 6
   * names the `declare tenantId` to `columnName` mapping the discovery scan reads to check the pair
   * agree.
   */
  readonly tenantColumn: string
  /** The model that declared it, so a refusal names the line an operator has to go and read. */
  readonly model: string
}
