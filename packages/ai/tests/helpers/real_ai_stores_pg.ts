import db from '@adonisjs/lucid/services/db'
import { failLoudIfRealPgRequired } from '../../../sol/tests/helpers/real_pg.js'
import { centralConn, backofficeTableColumns, restoreBorrowedShape } from './borrowed_table.js'

/**
 * The two backoffice-resident AI stores that are neither the audit chain nor tenant
 * data: the extraction corrections and the at-most-once action ledger.
 *
 * They need provisioning here for the same reason `real_audit_pg.ts` provisions the
 * chain table: the kit bootstrap does not own them, and `configure` publishes their
 * stubs into a HOST app rather than into this suite's database. Nothing had, so the
 * purge spec passed the real services in and both of their steps failed on a missing
 * relation, which the purge reports honestly as a failed step and nobody had read.
 *
 * Both are borrowed, not owned — see `borrowed_table.ts` for what that costs and why
 * the shape, not just the existence, is what has to be handed back.
 */

type Client = ReturnType<typeof db.connection>

/**
 * Mirrors `0007_create_ai_extraction_feedback_table.stub`. Knex `table.string()` is
 * varchar(255) and `table.decimal(5, 4)` is numeric(5,4); the shapes are pinned against
 * the stub by `contracts_testkit_ddl_matches_stub`.
 */
const CREATE_FEEDBACK = `
  CREATE TABLE backoffice.ai_extraction_feedback (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    extraction_nonce varchar(255) NOT NULL,
    schema_name varchar(255) NOT NULL,
    provider varchar(255) NOT NULL,
    model varchar(255),
    model_version varchar(255),
    field_path varchar(255) NOT NULL,
    confidence numeric(5, 4),
    created_at timestamptz NOT NULL DEFAULT now(),
    CONSTRAINT ai_extraction_feedback_field_uq UNIQUE (tenant_id, extraction_nonce, field_path)
  )`

/**
 * Insert-only against REWRITES, and deliberately NOT against deletion: this table joins
 * the GDPR purge, so a trigger blocking DELETE would make `tenant:ai:purge` unable to
 * finish. That difference from the audit chain is the stub's point, so it is mirrored
 * here rather than simplified away — a helper that forbade DELETE would prove the purge
 * works on a table shaped unlike the one every host actually has.
 */
const FEEDBACK_TRIGGERS = [
  `CREATE OR REPLACE FUNCTION backoffice.ai_extraction_feedback_immutable()
   RETURNS TRIGGER AS $$
   BEGIN
     RAISE EXCEPTION 'ai_extraction_feedback is insert-only; UPDATE/TRUNCATE is forbidden';
   END;
   $$ LANGUAGE plpgsql`,
  `CREATE TRIGGER ai_extraction_feedback_no_update
     BEFORE UPDATE ON backoffice.ai_extraction_feedback
     FOR EACH ROW EXECUTE FUNCTION backoffice.ai_extraction_feedback_immutable()`,
  `CREATE TRIGGER ai_extraction_feedback_no_truncate
     BEFORE TRUNCATE ON backoffice.ai_extraction_feedback
     FOR EACH STATEMENT EXECUTE FUNCTION backoffice.ai_extraction_feedback_immutable()`,
]

/**
 * Mirrors `0002_create_ai_action_ledger_table.stub`. No triggers, on purpose: a claimed
 * row is UPDATEd once when the effect settles, so the audit chain's immutability rules
 * would break the fence they were copied onto.
 */
const CREATE_ACTION_LEDGER = `
  CREATE TABLE backoffice.ai_action_ledger (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    effect_key char(64) NOT NULL,
    state varchar(255) NOT NULL,
    tool_name varchar(255) NOT NULL,
    principal_hash char(64) NOT NULL,
    hash_version smallint NOT NULL DEFAULT 1,
    result text,
    expires_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    settled_at timestamptz,
    CONSTRAINT ai_action_ledger_effect_key_uq UNIQUE (effect_key)
  )`

const FEEDBACK = 'ai_extraction_feedback'
const LEDGER = 'ai_action_ledger'

export async function dropAiStoresTables(client: Client): Promise<void> {
  await client.rawQuery(`DROP TABLE IF EXISTS backoffice.${FEEDBACK} CASCADE`).catch(() => {})
  await client
    .rawQuery(`DROP FUNCTION IF EXISTS backoffice.ai_extraction_feedback_immutable() CASCADE`)
    .catch(() => {})
  await client.rawQuery(`DROP TABLE IF EXISTS backoffice.${LEDGER} CASCADE`).catch(() => {})
}

export async function createAiStoresTables(client: Client): Promise<void> {
  await dropAiStoresTables(client)
  await client.rawQuery(CREATE_FEEDBACK)
  for (const sql of FEEDBACK_TRIGGERS) await client.rawQuery(sql)
  await client.rawQuery(CREATE_ACTION_LEDGER)
}

/** What the two tables looked like before the tier touched them. */
export type AiStoresSnapshot = {
  feedback: string[] | null
  ledger: string[] | null
}

export async function snapshotAiStores(client: Client): Promise<AiStoresSnapshot> {
  return {
    feedback: await backofficeTableColumns(client, FEEDBACK),
    ledger: await backofficeTableColumns(client, LEDGER),
  }
}

/**
 * Hand both back the way they were found. Two tables, two independent answers: a host
 * that opted into HITL action tools and not into extraction feedback owns one of them
 * and not the other, and one flag for the pair would leave it a table its own migrations
 * can never drop.
 */
export async function restoreAiStores(client: Client, snapshot: AiStoresSnapshot): Promise<void> {
  await createAiStoresTables(client)

  if (snapshot.feedback === null) {
    await client.rawQuery(`DROP TABLE IF EXISTS backoffice.${FEEDBACK} CASCADE`)
    await client.rawQuery(
      `DROP FUNCTION IF EXISTS backoffice.ai_extraction_feedback_immutable() CASCADE`
    )
  } else {
    await restoreBorrowedShape(client, FEEDBACK, snapshot.feedback)
  }

  if (snapshot.ledger === null) {
    await client.rawQuery(`DROP TABLE IF EXISTS backoffice.${LEDGER} CASCADE`)
  } else {
    await restoreBorrowedShape(client, LEDGER, snapshot.ledger)
  }
}

/**
 * Provision both stores and report readiness, mirroring `setupRealAudit`'s contract so a
 * spec can hold one and the other the same way. Self-skips when Postgres is unreachable,
 * hard-fails under REQUIRE_REAL_PG so a hardened runner cannot ship these green by
 * skipping them.
 */
export async function setupRealAiStores(): Promise<{
  ready: boolean
  cleanup: () => Promise<void>
}> {
  const client = db.connection(centralConn())
  let snapshot: AiStoresSnapshot = { feedback: null, ledger: null }
  try {
    await client.rawQuery('SELECT 1')
    snapshot = await snapshotAiStores(client)
    await createAiStoresTables(client)
  } catch (error) {
    failLoudIfRealPgRequired(
      `the AI backoffice stores could not be provisioned on the "${centralConn()}" connection ` +
        `(${(error as Error)?.message ?? String(error)})`
    )
    return { ready: false, cleanup: async () => {} }
  }
  return {
    ready: true,
    cleanup: async () => {
      await restoreAiStores(client, snapshot)
    },
  }
}
