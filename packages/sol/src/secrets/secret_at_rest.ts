import { encrypt, decryptStrict } from './crypto.js'
import { registeredColumns } from './unpublished/secret_columns_seam.js'

/**
 * The single canonical seam for reading and writing tenant secrets at rest.
 *
 * Two properties every secret-bearing column gets for free by routing through
 * here, instead of each call site choosing for itself:
 *
 *  - FAIL CLOSED. Reads always use {@link decryptStrict}, so a value that is not
 *    `enc_v1`/`enc_v2` ciphertext (plaintext, corruption, tampering) throws
 *    rather than being silently treated as a usable secret. The lenient
 *    `decrypt` of `./crypto.js` is reserved for the bounded migration
 *    commands only.
 *  - DOMAIN SEPARATED. Each secret class encrypts under its own crypto context,
 *    so the HKDF-derived data keys never overlap. A ciphertext written for one
 *    class cannot be decrypted as another (confused-deputy resistance), and a
 *    future secret class is isolated from every existing one.
 *
 * Adding a secret is a two-line change: a `SECRET_CLASS` entry (its context) and,
 * if it lives in a backoffice column the rotation tool should cover, a
 * `SECRET_AT_REST_COLUMNS` entry. The anti-drift guard
 * (`@architecture/boundaries/no_lenient_decrypt_on_secrets.spec.ts`) keeps every
 * other module from calling `encrypt`/`decrypt` on a secret directly.
 */
export const SECRET_CLASS = {
  ssoClientSecret: 'sso:client_secret:v2',
  webhookSecret: 'webhook:secret:v2',
  // AI conversation memory keeps its own encryption context, so the HKDF data key
  // never overlaps another secret class. Deliberately NOT in SECRET_AT_REST_COLUMNS:
  // memory lives in Redis under a TTL, not a backoffice column, so it rotates via
  // the enc_v2 keyId dual-key read (OLD_APP_KEY grace window), never the column walker.
  aiConversationMemory: 'ai:conversation-memory:v1',
} as const

export type SecretClass = keyof typeof SECRET_CLASS

/**
 * The backoffice columns that hold an at-rest secret, each tagged with its class.
 * `tenant:secrets:reencrypt` derives its work list from this, so a new secret
 * column is covered by the rotation/migration tool the moment it is added here.
 */
export const SECRET_AT_REST_COLUMNS: ReadonlyArray<{
  table: string
  column: string
  cls: SecretClass
}> = [
  { table: 'tenant_webhooks', column: 'secret', cls: 'webhookSecret' },
  { table: 'tenant_sso_configs', column: 'client_secret', cls: 'ssoClientSecret' },
]

/** One column the rotation tool covers, with the context its ciphertext is separated under. */
export interface SecretAtRestColumn {
  /** The relation, unqualified: the rotation tool resolves it against the backoffice schema. */
  readonly table: string
  /** The column holding the ciphertext. One row per column, not per table. */
  readonly column: string
  /**
   * The HKDF context. A CONTEXT and not a {@link SecretClass}, which is the whole point of the
   * registration seam: `SecretClass` is a closed map sol owns, so a satellite's secret could never
   * be a member of it, and asking a satellite to add one would mean editing sol to ship a satellite.
   */
  readonly context: string
}

// The map lives in `unpublished/secret_columns_seam.ts` with the test-only mutator that clears it,
// because this module is public at `/secrets` and a reset exported from here would be published API.
// `src/config.ts` carries the same correction for the config singleton, and the golden gate made the
// point concretely: written here, the reset landed on sol's ABI on the next run.

/**
 * Declare a secret-bearing column this package does not own, so the rotation tool covers it.
 *
 * WHY THIS EXISTS, and it is a structural defect rather than a stale value. The two rows of
 * {@link SECRET_AT_REST_COLUMNS} name `tenant_webhooks` and `tenant_sso_configs`, both of which
 * LEFT with their satellite packages, and `tenant:secrets:reencrypt` derives its work list from that
 * array. Skipping an uninstalled satellite is correct, which is why those rows are a judgement and
 * not a debt and why `departed-relations.ledger.json` records them as one: an absent table holds no
 * secrets to re-encrypt, unlike an absent table in the RLS stub, which meant a policy nobody
 * applied. What was wrong is that a satellite COULD NOT DECLARE ITS OWN COLUMN. A satellite adding a
 * secret needed an edit to sol and a sol release, so the registry was a hand-written list in one
 * package describing another's tables, which is the class `check-departed-relations.mjs` exists for.
 *
 * ISO-05 settled this shape already: a model calls `registerModel` in its own module body and the
 * derivation reads the registry rather than a list somebody maintains. This is that, for secrets.
 *
 * IT REFUSES A CONTRADICTION AND IS OTHERWISE IDEMPOTENT. Registering the same column twice with the
 * same context is one row, because a satellite loaded twice in one process has not made a mistake.
 * Registering it with a DIFFERENT context is refused: two contexts for one column means one of them
 * cannot decrypt what the other wrote, and the rotation tool would re-encrypt the column under
 * whichever row it read last, which is how a secret becomes unreadable rather than merely rotated.
 */
export function registerSecretColumn(row: SecretAtRestColumn): void {
  const key = `${row.table}.${row.column}`
  const already = registeredColumns.get(key)
  if (already !== undefined && already.context !== row.context) {
    throw new Error(
      `Refusing to register ${key} under context "${row.context}": it is already registered under ` +
        `"${already.context}". Two contexts for one column means ciphertext written under one cannot ` +
        `be read under the other, and the rotation tool would re-encrypt the column under whichever ` +
        `row it read last. Pick one context and register it once.`
    )
  }
  registeredColumns.set(key, row)
}

// `baselineSecretColumn` lives in `unpublished/baseline_secret_column.ts` and not here. `/secrets`
// publishes every module in this directory, and its only reader is sol's own rotation command, so
// publishing it would be surface with no outside demand, which the decision of 2026-09-22 withdraws.
// The golden caught that on its first regeneration of this commit.

/**
 * Every secret-bearing column the rotation tool should cover: sol's own, plus what satellites
 * registered.
 *
 * Sol's baseline is mapped from its `cls` to that class's context here, so both halves of the
 * answer are the same shape and the caller has one thing to read. A registered row wins over a
 * baseline row for the same column, because the package that owns the table is the one that knows
 * what its ciphertext is separated under; that is also the path by which the two baseline rows
 * eventually leave, which is the condition their ledger row names.
 *
 * WHAT THAT OVERRIDE COSTS, AND WHERE IT IS NOW SAID, from finding 19 of the consolidated round of
 * 2026-11-05. `registerSecretColumn` compares a new row only against other REGISTERED rows, so the
 * one contradiction it cannot see is the one across this boundary: a satellite declaring a different
 * context for a column sol already declares is accepted and wins here. The override is deliberate
 * and `secret_columns_registry.spec.ts` pins it, so it stays; what was wrong is that nothing told
 * anybody. A column whose declared context has changed holds ciphertext none of the rotation tool's
 * attempts can decrypt, and the tool reported that as the key being lost and told the operator to
 * have the tenant re-enter the secret or restore from backup. There is no data loss: the tool
 * refuses rather than re-encrypting. The cost was the diagnosis, and
 * `tenant_secrets_reencrypt.ts` now names the context change where it used to name the key.
 */
export function secretAtRestColumns(): readonly SecretAtRestColumn[] {
  const merged = new Map<string, SecretAtRestColumn>()
  for (const { table, column, cls } of SECRET_AT_REST_COLUMNS) {
    merged.set(`${table}.${column}`, { table, column, context: SECRET_CLASS[cls] })
  }
  for (const [key, row] of registeredColumns) merged.set(key, row)
  return [...merged.values()]
}

/** Encrypt a plaintext secret for storage under its class context. */
export function writeSecret(plain: string, cls: SecretClass): string {
  return writeSecretInContext(plain, SECRET_CLASS[cls])
}

/**
 * Encrypt under a context directly, for a column whose class sol does not own.
 *
 * It exists because {@link registerSecretColumn} admits a context rather than a `SecretClass`, so
 * the rotation tool has to be able to write a registered column, and `encrypt` is not callable from
 * anywhere else: the anti-drift spec in `@architecture/boundaries` keeps every other module off it,
 * and that is worth keeping. So this module stays the one choke and gains the one form a satellite's
 * column needs, rather than the choke being widened for every caller.
 */
export function writeSecretInContext(plain: string, context: string): string {
  return encrypt(plain, context)
}

/**
 * Decrypt a stored secret. Throws if the value is not ciphertext for this class
 * (plaintext, corruption, tampering, or a different secret class). Callers treat
 * the throw as a fail-closed read.
 */
export function readSecret(value: string, cls: SecretClass): string {
  return decryptStrict(value, SECRET_CLASS[cls])
}
