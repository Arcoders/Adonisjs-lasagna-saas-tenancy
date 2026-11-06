import { SECRET_AT_REST_COLUMNS, SECRET_CLASS, type SecretAtRestColumn } from '../secret_at_rest.js'
/**
 * Sol's own declaration for a secret column, in the shape a registration carries.
 *
 * WHY IT EXISTS. `SECRET_AT_REST_COLUMNS` keys its rows by `SecretClass` and a registration keys
 * its rows by CONTEXT, so nothing could hold the two halves against each other without mapping one
 * into the other. That is exactly why an override across that boundary was invisible, which is
 * finding 19 of the consolidated round of 2026-11-05: `registerSecretColumn` compares a new row only
 * against other registered rows, so a satellite declaring a different context for a column sol
 * already declares is accepted and wins the merge in `secretAtRestColumns`.
 *
 * The override stays, because it is deliberate and `secret_columns_registry.spec.ts` pins it: the
 * package that owns a table is the one that knows what its ciphertext is separated under, and that
 * is the path by which sol's two baseline rows eventually leave. What was wrong is that nothing told
 * anybody. A column whose declared context has changed holds ciphertext that none of the rotation
 * tool's four attempts can decrypt, and the tool reported that as the KEY being lost and told the
 * operator to have the tenant re-enter the secret or restore from backup. There is no data loss,
 * because the tool refuses rather than re-encrypting; the cost was the diagnosis, on the one command
 * an operator runs when secrets look wrong. This is what lets `tenant_secrets_reencrypt.ts` name the
 * context change instead.
 *
 * IT IS UNPUBLISHED, and that is the decision of 2026-09-22 rather than a preference. `/secrets`
 * publishes every module in `src/secrets/`, and this function's only reader is sol's own rotation
 * command, so declaring it there would be published surface with no measured outside demand. The
 * api-extractor golden is what caught it: the first regeneration of this commit added it to
 * `sol.secrets.api.md`.
 */
export function baselineSecretColumn(
  table: string,
  column: string
): SecretAtRestColumn | undefined {
  for (const row of SECRET_AT_REST_COLUMNS) {
    if (row.table === table && row.column === column) {
      return { table: row.table, column: row.column, context: SECRET_CLASS[row.cls] }
    }
  }
  return undefined
}
