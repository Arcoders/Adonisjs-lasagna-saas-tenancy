import { realReader } from '../../../helpers/real_audit_pg.js'
import { clientScopeFor } from '../../../helpers/idempotency_doubles.js'
import { test } from '@japa/runner'
import { createAiPurgeLeaseSeam } from '../../../../src/compliance/purge_lease.js'
import { tenantIntent } from '../../../helpers/purge_intents.js'
import app from '@adonisjs/core/services/app'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { getConfig } from '@adonisjs-lasagna/sol'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import AiProvider from '../../../../src/boot/ai_provider.js'
import AiComplianceService, {
  PURGE_LOCK_KEY_PREFIX,
} from '../../../../src/compliance/ai_compliance_service.js'
import AiExtractionFeedback from '../../../../src/extraction/extraction_feedback.js'
import AiActionLedger from '../../../../src/tools/action_ledger.js'
import ConversationMemoryService from '../../../../src/chat/conversation_memory_service.js'
import AiCompanionSessionStore from '../../../../src/companion/companion_session.js'
import AiCompanionLimiter from '../../../../src/companion/companion_limiter.js'
import { mintCompanionStreamId } from '../../../../src/companion/companion_token.js'
import type { AiRedisCompanion } from '../../../../src/runtime/redis_seam.js'
import VectorStoreService, {
  type VectorDb,
  type VectorStoreDeps,
} from '../../../../src/retrieval/vector_store_service.js'
import AiIdempotencyService, {
  type AiIdempotencyScope,
  type AiOperationDescriptor,
  type CachedSseResponse,
} from '../../../../src/async/idempotency.js'
import {
  setupRealAudit,
  realWriter,
  auditRow,
  centralConn,
  rowsOfResult,
} from '../../../helpers/real_audit_pg.js'
import { setupRealAiStores } from '../../../helpers/real_ai_stores_pg.js'
import {
  createEmbeddingsTable,
  ensureVectorExtension,
  tenantSearchPath,
} from '../../../helpers/pgvector.js'

/**
 * Purge-completeness on the REAL stores. After
 * `AiComplianceService.purgeTenant`, a scan of every PII store must find ZERO
 * residue (embeddings gone, memory gone, companion sessions gone, the idempotency
 * cache epoch bumped so a pre-purge cached completion is unreachable), while the
 * immutable, non-PII audit chain SURVIVES (erasure of PII must not destroy the
 * tamper-evident record). Validates the purge end to end against pgvector + Redis +
 * Postgres. Self-skips when pgvector/Redis/Postgres are unavailable, runs in CI.
 *
 * Every store this purge touches has to be SEEDED here, not just asserted empty.
 * An empty store that was never filled reads exactly like an erased one, so a
 * store nobody seeded is a store this spec silently stops covering.
 */
const DIM = 4
const suffix = randomUUID().replace(/-/g, '').slice(0, 12)
const schema = `ai_purge_${suffix}`
const conn = `ai_purge_conn_${suffix}`
const tenant = { id: randomUUID() } as unknown as TenantModelContract

let ready = false

function vectorStore(): VectorStoreService {
  const deps: VectorStoreDeps = {
    getDriver: async () => ({
      name: 'schema-pg',
      tableLocation: () => ({ kind: 'schema', schema, connectionName: conn }),
    }),
    getDb: async () => db as unknown as VectorDb,
    activeScopeTenantId: () => tenant.id,
    dimension: DIM,
  }
  return new VectorStoreService(deps)
}

function memoryService(): ConversationMemoryService {
  return new ConversationMemoryService({
    getRedis: () => app.container.make('redis'),
    macKey: Buffer.alloc(32, 5),
    encryptMemory: async (_tenantId, plain) => `e:${plain}`,
    decryptMemory: async (_tenantId, cipher) => {
      if (!cipher.startsWith('e:')) throw new Error('not ciphertext')
      return cipher.slice(2)
    },
    config: { maxTurns: 5, ttlMs: 60_000 },
  })
}

const idemOperation: AiOperationDescriptor = {
  op: 'chat',
  model: 'm',
  maxTokens: 256,
  messages: [{ role: 'user', content: 'real' }],
  retrieve: undefined,
  schema: undefined,
  images: [],
  task: undefined,
}
/** Filled in once the container-made service (and its APP_KEY-derived MAC) exists. */
let cached: CachedSseResponse
const idemScope: AiIdempotencyScope = clientScopeFor({
  tenantId: tenant.id,
  principal: 'user-1',
  sessionId: 's1',
  headerKey: 'retry-1e',
})

/** A stand-in owner MAC: this spec exercises the sweep, not the key schedule. */
const COMPANION_OWNER = 'c'.repeat(64)
const companionSessionId = randomUUID()

/** Every companion key of this tenant, read straight off Redis rather than through the store. */
async function companionKeys(): Promise<string[]> {
  const redis: Pick<AiRedisCompanion, 'scan'> = await app.container.make('redis')
  const found: string[] = []
  for (const family of ['s', 't', 'l', 'tomb']) {
    let cursor = '0'
    do {
      const [next, keys] = await redis.scan(
        cursor,
        'MATCH',
        `ai:cmp:${family}:${tenant.id}*`,
        'COUNT',
        500
      )
      cursor = next
      found.push(...keys)
    } while (cursor !== '0')
  }
  // The tombstone is armed BY the purge and has to survive it, so it is excluded
  // from the residue check rather than from the scan: a scan that never looked at
  // it could not tell a surviving tombstone from a missing one.
  return found.filter((key) => !key.startsWith('ai:cmp:tomb:')).sort()
}

/**
 * How many rows of a backoffice table belong to the tenant under test. The default of
 * -1 rather than 0 is deliberate: a count that failed to parse must fail the assertion
 * it feeds, not read as a successfully erased store.
 */
async function backofficeRows(table: string): Promise<number> {
  const res = await db
    .connection(centralConn())
    // safe-sql: `table` is a literal from this spec, never input.
    .rawQuery(`SELECT count(*)::int AS n FROM backoffice.${table} WHERE tenant_id = ?`, [tenant.id])
  return Number(rowsOfResult(res)[0]?.n ?? -1)
}

test.group('AI purge-completeness across real stores', (group) => {
  let store: VectorStoreService
  let memory: ConversationMemoryService
  let companion: AiCompanionSessionStore
  let idempotency: AiIdempotencyService
  let compliance: AiComplianceService
  let feedback: AiExtractionFeedback
  let actionLedger: AiActionLedger
  let memKey: string

  group.setup(async () => {
    const primary = getConfig().centralConnectionName
    const client = db.connection(primary)
    const template = db.manager.get(primary)?.config
    try {
      await client.rawQuery('SELECT 1')
      await ensureVectorExtension(client)
      await app.container.make('redis').then((r) => (r as { ping: () => Promise<unknown> }).ping())
      // Register the tenant connection (extensions schema appended) and create the
      // table ON it so the bare `vector(N)` resolves exactly like the migration.
      db.manager.add(conn, { ...template, searchPath: tenantSearchPath(schema) } as never)
      await client.rawQuery(`CREATE SCHEMA IF NOT EXISTS "${schema}"`)
      await createEmbeddingsTable(db.connection(conn), {
        schema,
        dimension: DIM,
        tenantId: tenant.id,
      })
    } catch {
      ready = false
      return async () => {}
    }
    const audit = await setupRealAudit()
    ready = audit.ready
    if (!ready) return async () => {}

    // The two backoffice-resident stores the purge deletes by name. Nothing provisions
    // them — `configure` publishes their stubs into a HOST app, and the kit bootstrap
    // owns only core's tables — so both purge steps failed on a missing relation and
    // the summary said so honestly while this spec asserted only `ok` and read nothing.
    const stores = await setupRealAiStores()
    ready = stores.ready
    if (!ready) {
      await audit.cleanup()
      return async () => {}
    }

    new AiProvider(app).register?.()
    feedback = await app.container.make(AiExtractionFeedback)
    actionLedger = await app.container.make(AiActionLedger)
    idempotency = await app.container.make(AiIdempotencyService)
    cached = {
      v: 5,
      kind: 'sse',
      op: idempotency.operationMac(idemOperation),
      frames: ['id: 1\nevent: token\ndata: real\n\n'],
      lastEventId: '1',
      result: { tokensSettled: 3, fragments: 1 },
    }
    store = vectorStore()
    memory = memoryService()
    companion = new AiCompanionSessionStore({ redis: () => app.container.make('redis') })
    compliance = new AiComplianceService({
      memory,
      vectorStore: store,
      idempotency,
      // The owner MAC is a fixed buffer here rather than a derivation, because what
      // this spec is checking is the sweep, not the key schedule.
      companion: {
        purgeTenant: (tenantId) => companion.purgeTenant({ tenantId }),
        purgeUser: (tenantId) =>
          companion.purgeUser({ tenantId, owner: COMPANION_OWNER, principalHash: null }),
      },
      // The REAL services, not stubs. `backoffice` is shared and survives the
      // tenant schema drop, so these two are the stores most able to leave residue
      // behind, and a fake here would prove only that the step was called.
      feedback,
      actionLedger,
      runScoped: (_t, fn) => fn(),
      embeddingsEnabled: true,
      getRedis: () => app.container.make('redis'),
      // The REAL lease against the real Redis, because this spec is the one that runs
      // against live stores and a double here would prove only that the seam was called.
      purgeLease: createAiPurgeLeaseSeam({
        getRedis: () => app.container.make('redis'),
        keyPrefix: PURGE_LOCK_KEY_PREFIX,
        ttlMs: 60_000,
        renewIntervalMs: 30_000,
      }),
    })

    return async () => {
      const cleanup = db.connection(primary)
      await cleanup.rawQuery(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`).catch(() => {})
      if (db.manager.has(conn)) await db.manager.release(conn)
      await stores.cleanup()
      await audit.cleanup()
    }
  })

  test('after purgeTenant every PII store is empty and the non-PII audit chain survives', async ({
    assert,
  }) => {
    // Seed all three PII stores + the immutable audit chain.
    await store.insert(tenant, 'kb-1', [
      {
        content: 'secret',
        contentHash: 'h'.repeat(64),
        metadata: {},
        model: 'm',
        actor: null,
        embedding: [1, 0, 0, 0],
      },
    ])
    const { storageKey } = memory.mintSession(tenant.id, 'user-1')
    memKey = storageKey
    await memory.append(tenant.id, memKey, { user: 'q', assistant: 'a' })
    await idempotency.save(idemScope, cached)
    // A real admission over the same Redis, because `open` takes a `CompanionLease`: P3 of
    // `14-companion.md` makes the session write unreachable until the stream cap has admitted the
    // attach, and the brand means this spec cannot type one out instead.
    const admission = await new AiCompanionLimiter({
      redis: () => app.container.make('redis'),
    }).acquire({
      tenantId: tenant.id,
      userMac: COMPANION_OWNER,
      streamId: mintCompanionStreamId(),
      cap: 8,
      leaseTtlMs: 60_000,
    })
    assert.isTrue(admission.ok, 'the cap refused a lease at eight on an empty set')
    if (!admission.ok) return
    await companion.open({
      tenantId: tenant.id,
      sessionId: companionSessionId,
      tokenMac: 'a'.repeat(64),
      owner: COMPANION_OWNER,
      principalHash: null,
      sessionTtlMs: 60_000,
      tokenTtlMs: 60_000,
      lease: admission.lease,
    })

    // The two backoffice-resident stores. Seeded, not just asserted empty afterwards:
    // an empty store that nobody filled reads exactly like an erased one, so these two
    // steps proved nothing at all while their tables did not even exist.
    assert.equal(
      await feedback.record(
        tenant.id,
        {
          nonce: 'n'.repeat(32),
          schemaName: 'invoice',
          provider: 'mock',
          model: 'mock-small',
          modelVersion: null,
        },
        [{ path: 'lines[].amount', confidence: 0.5 }]
      ),
      1,
      'the correction is recorded before the purge'
    )
    assert.deepEqual(
      await actionLedger.claim(tenant.id, 'e'.repeat(64), 'cancel_booking', 'f'.repeat(64)),
      { kind: 'claimed' },
      'the action fence holds a row before the purge'
    )

    const writer = realWriter(tenant.id)
    await writer.append(auditRow(tenant.id))
    await writer.append(auditRow(tenant.id))

    // Pre-conditions: everything present.
    assert.equal(await store.count(tenant), 1)
    assert.lengthOf(await memory.load(tenant.id, memKey), 2)
    assert.isDefined(
      await companion.read({ tenantId: tenant.id, sessionId: companionSessionId }),
      'the companion session is present before the purge'
    )
    assert.isNotEmpty(await companionKeys(), 'the companion key families are present')
    assert.deepEqual(
      await idempotency.lookup(idemScope, cached.op, { op: 'chat', kind: 'sse' }),
      cached
    )
    // `not broken` rather than `intact`: this fixture writes no checkpoint, so the deployment
    // holds no anchor and the honest verdict is `unanchored`. The interior walk returns `broken`
    // whatever the anchors say, which is what this case is about.
    const before = await realReader(tenant.id).verifyChain(tenant.id)
    assert.notEqual(before.verdict, 'broken')
    assert.equal(before.checked, 2)

    // Erase.
    const summary = await compliance.purge(tenant, tenantIntent())
    assert.isTrue(summary.ok, 'no purge step failed')

    // Completeness: every PII store is empty.
    assert.equal(await store.count(tenant), 0, 'embeddings erased')
    assert.lengthOf(await memory.load(tenant.id, memKey), 0, 'conversation memory erased')
    assert.isUndefined(
      await companion.read({ tenantId: tenant.id, sessionId: companionSessionId }),
      'the companion session record erased'
    )
    // The record read above only covers the session family. This scans the keyspace
    // itself, so a pairing token or a lease left behind fails here rather than
    // waiting out its TTL unnoticed.
    assert.deepEqual(
      await companionKeys(),
      [],
      'no companion key of any family survives a tenant purge'
    )
    assert.isNull(
      await idempotency.lookup(idemScope, cached.op, { op: 'chat', kind: 'sse' }),
      'the epoch bump makes the pre-purge cached completion unreachable (no GDPR resurrection)'
    )
    // The backoffice pair. They survive the tenant schema drop, so if the purge does not
    // name them nothing else ever will: this is the only place they are erased.
    assert.equal(
      await backofficeRows('ai_extraction_feedback'),
      0,
      'the extraction corrections are erased with the tenant'
    )
    assert.equal(
      await backofficeRows('ai_action_ledger'),
      0,
      'the action ledger is erased with the tenant'
    )

    // The immutable, non-PII audit chain SURVIVES the purge and still verifies.
    const after = await realReader(tenant.id).verifyChain(tenant.id)
    assert.notEqual(after.verdict, 'broken', 'the audit chain still verifies after erasure')
    assert.equal(
      after.checked,
      2,
      'audit rows survive a PII purge (non-PII, tamper-evident record)'
    )
    const client = db.connection(centralConn())
    const res = await client.rawQuery(
      'SELECT count(*) AS c FROM backoffice.ai_audit_logs WHERE tenant_id = ?',
      [tenant.id]
    )
    assert.equal(Number(rowsOfResult(res)[0]!.c), 2)
  }).skip(() => !ready, 'pgvector/redis/postgres not available; runs in CI')
})
