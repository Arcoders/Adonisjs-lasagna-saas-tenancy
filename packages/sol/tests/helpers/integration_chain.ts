// The chain tables as a real engine holds them, installed from the renderers sol PUBLISHES.
//
// WHY THERE IS ONE INSTALLER AND NOT ONE PER SPEC. Every claim in this tier about a chain table
// needs the same sequence: the schema, the two relations, ISO-13's policies, WRM-05's triggers and
// WRM-11's append route, in that order, with the owner running all of it. Written per spec that is
// discipline rule 3's axis declared twice, and the failure it produces is the worst available here,
// two specs disagreeing about what a correctly installed host looks like and each one green.
//
// IT INSTALLS WHAT THE RENDERERS EMIT AND NEVER HAND-WRITTEN SQL, which is ISO-13's own guard field
// in its own words: "a mutant of the renderer can only turn red a spec that installs what the
// renderer emits". `renderPoliciesFor`, `renderPlatformPlaneObjects`, `renderImmutabilityTriggers`
// and `renderAuditChainInstall` are published for exactly this.
//
// THE ONE THING IT DOES WRITE BY HAND IS THE `CREATE TABLE`, and that is this tier's declared limit
// rather than a shortcut. Sol has no table renderer: the shape lives in a `.stub` template on the
// host's disk, which is a file this repository renders but never executes, and
// `check-stubs-render.mjs` rule 4 is what compiles it. So the columns below are a COPY of the two
// published stubs and the copy can drift from them. What bounds the drift is that the parts under
// test are rendered, and what would close it is a table renderer, which `13-audit-worm.md` does not
// ask for. w4 of this wave carries the same admission about the trigger text it copied, one layer
// down, and that copy is gone now because WRM-05's hardening half gave the triggers a renderer.
import { setConfig } from '../../src/config.js'
import { __resetConfigForTests } from '../../src/testing/config_reset.js'
import {
  renderPlatformPlaneObjects,
  renderPoliciesFor,
} from '../../src/isolation/plane_migration.js'
import { renderImmutabilityTriggers } from '../../src/audit/immutability_trigger_install.js'
import { renderAuditChainInstall } from '../../src/audit/audit_chain_install.js'
import { IMMUTABLE_TABLES } from '../../src/audit/immutable_tables.js'
import {
  INTEGRATION_CONNECTION,
  type ChainFixture,
  type IntegrationQueryClient,
} from './integration_pg.js'
import type { MultitenancyConfig } from '../../src/types/config.js'

/** The central schema the platform plane's functions go into, which on a default host is `public`. */
export const CENTRAL_SCHEMA = 'public'

/** Two tenants, so a claim about one tenant reading another's rows has two rows to compare. */
export const TENANT_A = '11111111-1111-4111-8111-111111111111'
export const TENANT_B = '22222222-2222-4222-8222-222222222222'

/**
 * The two members of `IMMUTABLE_TABLES` as their models declare them.
 *
 * They disagree on `tenantNull`, which is the whole reason both are here: `worm_ledger` is
 * `not-null` and `tenant_audit_logs` is `unattributed`, so "a row naming no tenant" is a claim only
 * one of them can carry, and `13-audit-worm.md` section 8's decision 11 is where that split is
 * decided. The declarations are passed to `renderPoliciesFor` rather than read off the models,
 * because that entry exists so a spec can render for a relation no model in the process declared,
 * which keeps this helper out of Lucid's import graph.
 */
export const CHAIN_DECLARATIONS = {
  worm_ledger: {
    scope: 'per-tenant',
    relation: 'worm_ledger',
    tenantColumn: 'tenant_id',
    tenantNull: 'not-null',
    platformRead: { grant: 'audit:read' },
    model: 'WormLedgerModel',
  },
  tenant_audit_logs: {
    scope: 'per-tenant',
    relation: 'tenant_audit_logs',
    tenantColumn: 'tenant_id',
    tenantNull: 'unattributed',
    platformRead: { grant: 'audit:read' },
    model: 'TenantAuditLog',
  },
} as const

/**
 * The `CREATE TABLE` for one chain table, copied from its published stub.
 *
 * `worm_ledger` carries WRM-10's `chain_key` with `UNIQUE (chain_key, seq)`, WRM-08's `format`, and
 * `checksum`/`prev_checksum` as `char(64)`, which is not cosmetic: w3 of this wave found `42804`
 * because the definer functions declared those OUT columns `text` and `RETURN QUERY` compares a row
 * type exactly, and a spec whose table used `text` would have made that defect unreachable here as
 * well as in the unit suite.
 */
export function createChainTable(schema: string, table: string): string {
  const ref = `"${schema}"."${table}"`
  if (table === 'worm_ledger') {
    return `CREATE TABLE ${ref} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid NOT NULL,
      chain_key text NOT NULL,
      seq bigint NOT NULL,
      format text NOT NULL DEFAULT '1',
      checksum char(64) NOT NULL,
      prev_checksum char(64),
      action text NOT NULL,
      subject_hash char(64),
      category text,
      reason text,
      metadata jsonb NOT NULL DEFAULT '{}',
      occurred_at timestamptz NOT NULL,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT worm_ledger_chain_seq_uq UNIQUE (chain_key, seq)
    )`
  }
  // WRM-03's FIVE CHAIN COLUMNS ARE HERE AS OF 2026-12-03, copied from the published stub exactly as
  // the ledger's are, including `char(64)` on both checksums: w3 found `42804` because the definer
  // functions declared those OUT columns `text` and `RETURN QUERY` compares a row type exactly, so a
  // fixture using `text` would make that defect unreachable here as well as in the unit suite.
  // `seq` is nullable, which is section 8's decision 3: a host's pre-chain rows carry a `chain_key`
  // and no position, so the column the backfill cannot fill is the column that admits a null.
  return `CREATE TABLE ${ref} (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      tenant_id uuid,
      chain_key text NOT NULL,
      seq bigint,
      format text,
      checksum char(64),
      prev_checksum char(64),
      actor_type text NOT NULL,
      actor_id text,
      action text NOT NULL,
      metadata jsonb,
      ip_address text,
      created_at timestamptz NOT NULL DEFAULT now(),
      CONSTRAINT tenant_audit_logs_chain_seq_uq UNIQUE (chain_key, seq)
    )`
}

/** What one installed fixture answers, beside the roles the caller already holds. */
export interface InstalledChain {
  /** The GUC the rendered tenant policy reads, taken out of the rendered text and never written. */
  readonly rowScopeGuc: string
  /** Every statement the install ran, in order, so a claim can be about the OUTPUT. */
  readonly statements: readonly string[]
}

/**
 * Install the two chain tables the way a default host has them, and answer what was installed.
 *
 * THE GUC IS READ OUT OF THE RENDERED POLICY, which is w1's arrangement kept: a spec that wrote the
 * setting name itself could not notice a renderer that changed it, and ISO-09's whole point is that
 * the name lives in one record. The regex reads the text the renderer produced, so the two cannot
 * drift.
 */
export async function installChainTables(fixture: ChainFixture): Promise<InstalledChain> {
  // The same partial-with-a-cast shape `worm_ledger_chain.spec.ts` uses, and for the same reason:
  // `setConfig` takes the whole `MultitenancyConfig`, the readers reached here touch two names of
  // it, and writing a full fixture would be a second declaration of a shape this package already
  // has one fixture for. Outside production a second `setConfig` is permitted precisely so a suite
  // can re-seed per case, which is why each spec in this tier may call the installer.
  __resetConfigForTests()
  setConfig({
    centralConnectionName: 'central',
    centralSchemaName: CENTRAL_SCHEMA,
    backofficeConnectionName: INTEGRATION_CONNECTION,
    backofficeSchemaName: fixture.schema,
    isolation: { driver: 'schema-pg' },
  } as unknown as MultitenancyConfig)

  const statements: string[] = []
  const run = async (sql: string): Promise<void> => {
    statements.push(sql)
    await fixture.owner.client.rawQuery(sql)
  }

  // The platform plane's functions first, because ISO-13's platform read policy calls them and a
  // policy naming a function that does not exist is refused at CREATE time.
  await fixture.superuser.client.rawQuery(
    `GRANT CREATE ON SCHEMA "${CENTRAL_SCHEMA}" TO "${fixture.owner.name}"`
  )
  await fixture.superuser.client.rawQuery(
    `GRANT USAGE ON SCHEMA "${CENTRAL_SCHEMA}" TO "${fixture.runtime.name}"`
  )
  for (const sql of renderPlatformPlaneObjects(CENTRAL_SCHEMA)) await run(sql)

  for (const table of IMMUTABLE_TABLES) {
    await run(createChainTable(fixture.schema, table))
  }
  const rendered: string[] = []
  for (const table of IMMUTABLE_TABLES) {
    const declaration = CHAIN_DECLARATIONS[table]
    for (const sql of renderPoliciesFor(declaration, fixture.schema, CENTRAL_SCHEMA)) {
      rendered.push(sql)
      await run(sql)
    }
    for (const sql of renderImmutabilityTriggers(table)) await run(sql)
  }
  for (const sql of renderAuditChainInstall([fixture.runtime.name])) await run(sql)

  const guc = /current_setting\(\s*'([^']+)'/.exec(rendered.join('\n'))?.[1]
  if (guc === undefined) {
    throw new Error(
      'the rendered tenant policies name no `current_setting` call, so this helper cannot learn the ' +
        'row-scope setting from the renderer and a spec that wrote the name itself could not ' +
        'notice the renderer changing it. Read ISO-09 PLANE_ROW_SCOPE before writing one here.'
    )
  }
  return { rowScopeGuc: guc, statements }
}

/**
 * Run `fn` inside one tenant's claim, on a transaction, the way ISO-09's setter does on a request.
 *
 * IT IS A TRANSACTION BECAUSE THE CHOKE SCAN REFUSED THE SESSION-LEVEL FORM, and the refusal was
 * right. The first version was `SELECT set_config($1, $2, false)` on the session, copied from w2 of
 * this wave, and `check-rls-scope-choke.mjs` rule 3 went red on it: ISO-13 asks for the literal
 * `true`, because a claim written `false` outlives its transaction on a pooled connection, and the
 * frozen monorepo spelled exactly that at `services/isolation/rls.ts:91`. A probe under `_evidence/`
 * is outside that scan's subject and a helper in `tests/` is not, which is the scan reaching a file
 * the probes never had to satisfy.
 *
 * What it buys is more than a green gate: the claim is now scoped the way production scopes it, so a
 * claim this tier sets cannot leak into the next statement on the same client, which is precisely
 * the hazard ISO-09's `SET LOCAL` posture exists for. The narrow client's `transaction` hands the
 * callback the same session, because `pg` has no transaction object and `BEGIN` is a statement, so
 * `set_config(..., true)` and the statements after it are on one transaction by construction.
 */
export async function withClaim<T>(
  role: { client: IntegrationQueryClient },
  guc: string,
  tenantId: string | null,
  fn: (trx: IntegrationQueryClient) => Promise<T>
): Promise<T> {
  return role.client.transaction(async (trx) => {
    await trx.rawQuery('SELECT set_config($1, $2, true)', [guc, tenantId ?? ''])
    return fn(trx)
  })
}
