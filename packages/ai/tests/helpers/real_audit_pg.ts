import { storedPrincipalMac } from '../../src/audit/audit_seam.js'
import db from '@adonisjs/lucid/services/db'
import { failLoudIfRealPgRequired } from '../../../sol/tests/helpers/real_pg.js'
import { getConfig } from '@adonisjs-lasagna/sol'
import AiAuditReader from '../../src/audit/ai_audit_reader.js'
import AiAuditWriter, {
  auditChecksum,
  AI_AUDIT_FIELDS_VERSION,
  type AiAuditRow,
  type AuditDb,
} from '../../src/audit/ai_audit_writer.js'
import {
  rowsOfResult,
  centralConn,
  backofficeTableColumns,
  restoreBorrowedShape,
} from './borrowed_table.js'

/**
 * Shared real-Postgres setup for the AI audit integration specs. The append-only
 * `backoffice.ai_audit_logs` table lives in the shared backoffice schema (created
 * by the kit bootstrap), but the kit does not run the satellite's migration, so
 * each spec provisions the table + the full trigger set inline in `group.setup`.
 * These specs self-skip when Postgres is unreachable and run in CI. The writer
 * targets the central connection (the backoffice schema lives there and the
 * writer's SQL is schema-qualified `backoffice.ai_audit_logs`).
 *
 * Teardown restores the database to the state it was FOUND in, which is not the
 * same as dropping. CI gives this tier its own database, but a developer's local
 * `.env` usually points it at the same one the demo app uses, and there the table
 * is owned by a migration. An unconditional drop left that migration's ledger row
 * behind claiming a table that no longer existed, so `backoffice:setup` reported
 * success while doing nothing and every AI e2e answered 503 with no way forward
 * short of hand-written DDL. Borrowing a shared table is fine; not giving it back
 * is what broke the next run.
 *
 * That first repair gave back EXISTENCE only, and the same database broke a second
 * way for the same reason: the DDL below tracks the newest stub, so a table borrowed
 * at the ledger's shape came back one column ahead of it, and the migration adding
 * that column then failed with "already exists" on every run. What is handed back now
 * is the shape as well, and both loans are settled separately: the replication table
 * is not the chain table, and one flag for the two left a host owning a table no
 * migration of its own can remove.
 */

export { rowsOfResult, centralConn }

const CREATE_TABLE = `
  CREATE TABLE backoffice.ai_audit_logs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    tenant_id uuid NOT NULL,
    seq bigint NOT NULL,
    checksum char(64) NOT NULL,
    prev_checksum char(64),
    op text NOT NULL,
    outcome text NOT NULL,
    reason text,
    principal_hash char(64),
    -- A7, mirroring 0010_add_ai_audit_hash_version.stub. NOT NULL with a default of 1, because a
    -- row written before that migration IS version 1: the bare unkeyed digest is what the code
    -- computed. The writer's INSERT names it, so a mirror missing it fails every append.
    hash_version smallint NOT NULL DEFAULT 1,
    source_hash char(64),
    provider text,
    model text,
    tokens integer NOT NULL DEFAULT 0,
    fragments integer NOT NULL DEFAULT 0,
    embeddings_count integer NOT NULL DEFAULT 0,
    dimension integer NOT NULL DEFAULT 0,
    match_count integer NOT NULL DEFAULT 0,
    idempotent_replay boolean NOT NULL DEFAULT false,
    occurred_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    -- Canonical-fields v2 (Wave 15). Mirrors 0004_add_ai_audit_v2_columns.stub;
    -- contracts_testkit_ddl_matches_stub pins the two together.
    fields_version smallint NOT NULL DEFAULT 1,
    model_version text,
    latency_ms integer,
    estimated_cost_micros bigint,
    actual_cost_micros bigint,
    policy_digest char(64),
    -- Canonical-fields v3 (Wave D, D.4). Mirrors 0006_add_ai_audit_derivation_column.stub.
    derivation text,
    UNIQUE (tenant_id, seq)
  )`

/**
 * The off-site replication high-water mark (Wave 14). Mirrors
 * `0005_create_ai_audit_replication_checkpoints_table.stub`. Provisioned alongside the
 * chain table because the two are read together: lag is the chain's head minus this
 * mark, and a spec that had one without the other could not assert on lag at all.
 *
 * Deliberately carries NO append-only trigger, matching the stub: a checkpoint is
 * upserted forward, and guarding it with the chain's immutability rules would make the
 * second replication run fail.
 */
const CREATE_REPLICATION_TABLE = `
  CREATE TABLE backoffice.ai_audit_replication_checkpoints (
    tenant_id uuid PRIMARY KEY,
    last_replicated_seq bigint NOT NULL,
    head_checksum char(64) NOT NULL,
    receipt varchar(512) NOT NULL,
    replicated_at timestamptz NOT NULL DEFAULT now()
  )`

/**
 * The RETENTION checkpoint table (the archive mark), mirroring
 * `0003_create_ai_audit_checkpoints_table.stub`. Provisioned from D6-I4 onward because the
 * monotonic guarantee is a property of BOTH checkpoint tables and a spec cannot assert on a table
 * the harness does not own.
 */
const CREATE_CHECKPOINT_TABLE = `
  CREATE TABLE backoffice.ai_audit_checkpoints (
    tenant_id uuid PRIMARY KEY,
    last_seq bigint NOT NULL,
    last_checksum char(64) NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now()
  )`

/**
 * The no-rewind triggers, mirroring `0008_ai_audit_checkpoints_monotonic.stub`.
 *
 * Kept apart from {@link TRIGGERS} because they are a different claim: those make the chain
 * append-only, these make a mark monotonic. A checkpoint is still UPSERTED, so the chain's own
 * immutability rules would make the second archive run fail, which is why the stubs say in their
 * own words that no immutability trigger guards these tables.
 */
const CHECKPOINT_TRIGGERS = [
  `CREATE OR REPLACE FUNCTION backoffice.ai_audit_checkpoint_no_rewind()
   RETURNS TRIGGER AS $$
   BEGIN
     IF NEW.last_seq < OLD.last_seq THEN
       RAISE EXCEPTION 'ai_audit_checkpoints.last_seq may only move forward (% -> %)',
         OLD.last_seq, NEW.last_seq
         USING ERRCODE = 'check_violation';
     END IF;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,
  `CREATE TRIGGER ai_audit_checkpoints_no_rewind BEFORE UPDATE ON backoffice.ai_audit_checkpoints
   FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_checkpoint_no_rewind()`,
  `CREATE OR REPLACE FUNCTION backoffice.ai_audit_replication_no_rewind()
   RETURNS TRIGGER AS $$
   BEGIN
     IF NEW.last_replicated_seq < OLD.last_replicated_seq THEN
       RAISE EXCEPTION 'ai_audit_replication_checkpoints.last_replicated_seq may only move forward (% -> %)',
         OLD.last_replicated_seq, NEW.last_replicated_seq
         USING ERRCODE = 'check_violation';
     END IF;
     RETURN NEW;
   END;
   $$ LANGUAGE plpgsql`,
  `CREATE TRIGGER ai_audit_replication_no_rewind
   BEFORE UPDATE ON backoffice.ai_audit_replication_checkpoints
   FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_replication_no_rewind()`,
]

const TRIGGERS = [
  `CREATE OR REPLACE FUNCTION backoffice.ai_audit_logs_no_mutate()
   RETURNS TRIGGER AS $$
   BEGIN
     RAISE EXCEPTION 'ai_audit_logs is append-only; UPDATE/DELETE is forbidden'
       USING ERRCODE = 'insufficient_privilege';
   END;
   $$ LANGUAGE plpgsql`,
  `CREATE TRIGGER ai_audit_logs_no_update BEFORE UPDATE ON backoffice.ai_audit_logs
   FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate()`,
  `CREATE TRIGGER ai_audit_logs_no_delete BEFORE DELETE ON backoffice.ai_audit_logs
   FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate()`,
  `CREATE TRIGGER ai_audit_logs_no_truncate BEFORE TRUNCATE ON backoffice.ai_audit_logs
   FOR EACH STATEMENT EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate()`,
]

type Client = ReturnType<typeof db.connection>

export async function dropAiAuditTable(client: Client): Promise<void> {
  await client.rawQuery('DROP TABLE IF EXISTS backoffice.ai_audit_logs CASCADE').catch(() => {})
  await client
    .rawQuery('DROP TABLE IF EXISTS backoffice.ai_audit_replication_checkpoints CASCADE')
    .catch(() => {})
  await client
    .rawQuery('DROP TABLE IF EXISTS backoffice.ai_audit_checkpoints CASCADE')
    .catch(() => {})
  await client
    .rawQuery('DROP FUNCTION IF EXISTS backoffice.ai_audit_logs_no_mutate() CASCADE')
    .catch(() => {})
  await client
    .rawQuery('DROP FUNCTION IF EXISTS backoffice.ai_audit_checkpoint_no_rewind() CASCADE')
    .catch(() => {})
  await client
    .rawQuery('DROP FUNCTION IF EXISTS backoffice.ai_audit_replication_no_rewind() CASCADE')
    .catch(() => {})
}

export async function createAiAuditTable(client: Client): Promise<void> {
  await dropAiAuditTable(client)
  await client.rawQuery(CREATE_TABLE)
  await client.rawQuery(CREATE_REPLICATION_TABLE)
  await client.rawQuery(CREATE_CHECKPOINT_TABLE)
  for (const sql of TRIGGERS) await client.rawQuery(sql)
  for (const sql of CHECKPOINT_TRIGGERS) await client.rawQuery(sql)
}

/** Whether the chain table is there right now. `to_regclass` is null when it is not. */
export async function aiAuditTableExists(client: Client): Promise<boolean> {
  const res = await client.rawQuery(`SELECT to_regclass('backoffice.ai_audit_logs') AS tbl`)
  return rowsOfResult(res)[0]?.tbl != null
}

/** Whether the replication high-water table is there right now. */
export async function aiAuditReplicationTableExists(client: Client): Promise<boolean> {
  const res = await client.rawQuery(
    `SELECT to_regclass('backoffice.ai_audit_replication_checkpoints') AS tbl`
  )
  return rowsOfResult(res)[0]?.tbl != null
}

/** Whether the RETENTION checkpoint table is there right now. */
export async function aiAuditCheckpointTableExists(client: Client): Promise<boolean> {
  const res = await client.rawQuery(`SELECT to_regclass('backoffice.ai_audit_checkpoints') AS tbl`)
  return rowsOfResult(res)[0]?.tbl != null
}

/** The chain table's column names right now, or null when the table is not there. */
export async function aiAuditColumns(client: Client): Promise<string[] | null> {
  return backofficeTableColumns(client, 'ai_audit_logs')
}

/**
 * What the database looked like before the harness touched it. The two tables are two
 * separate loans, so each carries its own answer: a host can own the chain table from a
 * migration and have no replication table at all, which is what the demo app is.
 */
export type AiAuditSnapshot = {
  /** The chain table's columns, or null when the host owns no chain table. */
  columns: string[] | null
  /** Whether the host owned the replication high-water table. */
  replication: boolean
  /** Whether the host owned the retention checkpoint table. A third, separate loan. */
  checkpoints: boolean
}

export async function snapshotAiAudit(client: Client): Promise<AiAuditSnapshot> {
  return {
    columns: await aiAuditColumns(client),
    replication: await aiAuditReplicationTableExists(client),
    checkpoints: await aiAuditCheckpointTableExists(client),
  }
}

/**
 * Put the database back the way `snapshotAiAudit` found it: existence AND shape.
 *
 * Shape is the half that took a second incident to see. `CREATE_TABLE` above tracks the
 * newest stub, so re-creating a borrowed table hands the host a table NEWER than its own
 * migration ledger knows about, and the migration that adds the missing column then fails
 * with "already exists" on every subsequent run. That is worse than the drop this
 * replaced: the ledger cannot converge on its own, and `backoffice:setup` exits 1 forever
 * with no way forward short of hand-written DDL.
 *
 * Rows are not restored and cannot be: the append-only triggers forbid DELETE and
 * TRUNCATE, so a clean chain per run costs a drop.
 */
export async function restoreAiAudit(client: Client, snapshot: AiAuditSnapshot): Promise<void> {
  if (snapshot.columns === null) await dropAiAuditTable(client)
  else {
    await createAiAuditTable(client)
    await restoreBorrowedShape(client, 'ai_audit_logs', snapshot.columns)
  }

  // Both branches above touch the replication table, so its loan is settled on its own.
  if (snapshot.replication) {
    if (!(await aiAuditReplicationTableExists(client))) {
      await client.rawQuery(CREATE_REPLICATION_TABLE)
    }
  } else {
    await client.rawQuery('DROP TABLE IF EXISTS backoffice.ai_audit_replication_checkpoints')
  }

  // And the retention mark, which is its own loan for the same reason: a host can own the chain
  // table from a migration and have never archived anything.
  if (snapshot.checkpoints) {
    if (!(await aiAuditCheckpointTableExists(client))) {
      await client.rawQuery(CREATE_CHECKPOINT_TABLE)
    }
  } else {
    await client.rawQuery('DROP TABLE IF EXISTS backoffice.ai_audit_checkpoints')
  }
}

/**
 * Provision the audit table and report readiness. Returns false (self-skip) when
 * Postgres or the backoffice schema is unavailable, true after the table + triggers
 * are created.
 *
 * The cleanup thunk hands the database back the way `snapshotAiAudit` found it, both
 * tables and the borrowed one's column shape. Rows cannot be preserved either way,
 * because the append-only triggers forbid DELETE and TRUNCATE, so a clean chain per run
 * costs a drop; the schema surviving as it was is what keeps a co-tenant migration ledger
 * able to converge. See `restoreAiAudit` and the note at the top.
 */
export async function setupRealAudit(): Promise<{ ready: boolean; cleanup: () => Promise<void> }> {
  const client = db.connection(centralConn())
  let snapshot: AiAuditSnapshot = { columns: null, replication: false, checkpoints: false }
  try {
    await client.rawQuery('SELECT 1')
    snapshot = await snapshotAiAudit(client)
    await createAiAuditTable(client)
  } catch (error) {
    // Self-skip locally; hard-fail under REQUIRE_REAL_PG so a hardened runner
    // cannot ship the AI audit real-PG proofs green by skipping them.
    failLoudIfRealPgRequired(
      `the AI audit table could not be provisioned on the "${centralConn()}" connection ` +
        `(${(error as Error)?.message ?? String(error)})`
    )
    return { ready: false, cleanup: async () => {} }
  }
  return {
    ready: true,
    cleanup: async () => {
      await restoreAiAudit(client, snapshot)
    },
  }
}

/** A real writer over the central connection, optionally scoped for the ContextSeal. */
export function realWriter(activeScope?: string): AiAuditWriter {
  return new AiAuditWriter({
    getDb: async () => db as unknown as AuditDb,
    connectionName: centralConn(),
    schemaName: getConfig().backofficeSchemaName,
    activeScopeTenantId: () => activeScope,
  })
}

/**
 * A real READER over the central connection, beside the writer.
 *
 * It exists because A2 and A3 moved the verify here: the writer owns the append path and has no
 * `verify` method any more, since the fold lives in a module with no database client and the
 * `intact` verdict can only be minted from anchors this class reads. Every integration spec that
 * verified a chain it had just written goes through this.
 */
export function realReader(activeScope?: string): AiAuditReader {
  return new AiAuditReader({
    getDb: async () => db as unknown as AuditDb,
    connectionName: centralConn(),
    schemaName: getConfig().backofficeSchemaName,
    activeScopeTenantId: () => activeScope,
  })
}

/** A sample non-PII row for a tenant. */
export function auditRow(tenantId: string, over: Partial<AiAuditRow> = {}): AiAuditRow {
  return {
    tenantId,
    op: 'chat',
    outcome: 'completed',
    reason: null,
    principalHash: storedPrincipalMac('a'.repeat(64)),
    hashVersion: 1,
    sourceHash: null,
    provider: 'claude',
    model: 'claude-opus-4-8',
    tokens: 10,
    fragments: 2,
    embeddingsCount: 0,
    dimension: 0,
    matchCount: 0,
    idempotentReplay: false,
    occurredAt: '2026-07-03T12:00:00.000Z',
    fieldsVersion: AI_AUDIT_FIELDS_VERSION,
    modelVersion: null,
    latencyMs: null,
    estimatedCostMicros: null,
    actualCostMicros: null,
    policyDigest: null,
    derivation: null,
    ...over,
  }
}

export { auditChecksum }
