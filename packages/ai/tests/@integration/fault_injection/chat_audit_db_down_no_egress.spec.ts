import AiAuditReader from '../../../src/audit/ai_audit_reader.js'
import { test } from '@japa/runner'
import db from '@adonisjs/lucid/services/db'
import { randomUUID } from 'node:crypto'
import { getConfig } from '@adonisjs-lasagna/sol'
import AiChatController from '../../../src/chat/ai_chat_controller.js'
import AIProviderRegistry from '../../../src/egress/ai_provider_registry.js'
import TenantLivenessWatcher from '../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, { deriveAiIdempotencyMacKey } from '../../../src/async/idempotency.js'
import AiAuditWriter, {
  AI_AUDIT_FIELDS_VERSION,
  AI_AUDIT_FIELDS_VERSIONS,
  type AuditDb,
} from '../../../src/audit/ai_audit_writer.js'
import { PgChatAuditSink } from '../../../src/audit/audit_sinks.js'
import MockAIProvider from '../../../src/testing/mock_ai_provider.js'
import { makeService, fakeTenant, testCircuit } from '../../helpers/stream_doubles.js'
import { fakeHttpContext } from '../../helpers/fake_http_context.js'
import { setupRealAudit, centralConn, rowsOfResult } from '../../helpers/real_audit_pg.js'
import type { AiConfig } from '../../../src/config/define_config.js'
import { claimsSharedTier, noSharedTier, noSharedWrite } from '../../helpers/idempotency_doubles.js'

/**
 * Fault-injection tier: the AUDIT DB is down when a chat is about to call its
 * provider, against real Postgres and the REAL writer.
 *
 * The unit specs prove the ordering with a fake sink. This proves it end to end
 * through `PgChatAuditSink` → `AiAuditWriter` → real `backoffice.ai_audit_logs`,
 * with a REAL provider call that must be ABSENT afterwards. The fault is injected
 * by pointing the writer at a table that does not exist, which is the closest
 * honest analogue of the backing store being unreachable: the append throws
 * exactly the typed `audit_write_failed` production would.
 *
 * The second half is the other side of the same guarantee, and the one an
 * operator actually reads at 3am: when the settled write dies AFTER the provider
 * answered, the orphan intent row is still on disk and is what tells them a call
 * was made whose outcome nobody recorded.
 */

const SUFFIX = randomUUID().replace(/-/g, '').slice(0, 12)
// `backoffice.ai_audit_logs.tenant_id` is a real uuid column, so the unit
// fixture's short id would be rejected by the driver before the write ever
// exercised the fail-closed path this spec is about.
const TENANT_ID = randomUUID()
const TENANT = { ...fakeTenant, id: TENANT_ID } as typeof fakeTenant
let ready = false
let cleanupAudit: () => Promise<void> = async () => {}

/** A reader over the same schema, since the verify moved there with A2 and A3. */
function readerFor(schemaName: string): AiAuditReader {
  return new AiAuditReader({
    getDb: async () => db as unknown as AuditDb,
    connectionName: centralConn(),
    schemaName,
    activeScopeTenantId: () => undefined,
  })
}

/** A writer over the real central connection, optionally aimed at a missing table. */
function writerFor(schemaName: string): AiAuditWriter {
  return new AiAuditWriter({
    getDb: async () => db as unknown as AuditDb,
    connectionName: centralConn(),
    schemaName,
    activeScopeTenantId: () => undefined,
  })
}

function controllerWith(schemaName: string) {
  const { svc } = makeService()
  const registry = new AIProviderRegistry()
  const calls: string[] = []
  const provider = new MockAIProvider({
    name: 'claude',
    contractVersion: 2,
    fragments: [{ data: 'hola', tokens: 4 }],
  })
  const spied = new Proxy(provider, {
    get(target, prop, receiver) {
      if (prop === 'stream') {
        return (...args: Parameters<typeof target.stream>) => {
          calls.push('stream')
          return target.stream(...args)
        }
      }
      return Reflect.get(target, prop, receiver)
    },
  })
  registry.register(spied as typeof provider, { activate: true })

  const controller = new AiChatController({
    stream: svc,
    registry,
    idempotency: new AiIdempotencyService({
      store: {
        get: async () => undefined,
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        set: async () => {},
      },
      macKey: deriveAiIdempotencyMacKey(`audit-fault-app-key-${SUFFIX}`),
    }),
    liveness: new TenantLivenessWatcher(),
    circuit: testCircuit(),
    config: { allowedProviders: ['claude'], authorizeAIAccess: () => true } as AiConfig,
    audit: new PgChatAuditSink(writerFor(schemaName)),
  })
  return { controller, calls }
}

function request() {
  return fakeHttpContext({
    tenant: TENANT,
    body: { messages: [{ role: 'user', content: 'hola' }] },
    auth: { user: { id: 'u1' } },
  })
}

async function auditRows(): Promise<Array<Record<string, unknown>>> {
  const res = await db
    .connection(centralConn())
    .rawQuery(
      `SELECT seq, outcome, fields_version, model_version, latency_ms FROM backoffice.ai_audit_logs ` +
        `WHERE tenant_id = ? ORDER BY seq ASC`,
      [TENANT_ID]
    )
  return rowsOfResult(res)
}

test.group('AI chat audit DB down: no durable intent, no egress (real Postgres)', (group) => {
  group.setup(async () => {
    const audit = await setupRealAudit()
    ready = audit.ready
    cleanupAudit = audit.cleanup
    return async () => {
      await cleanupAudit()
    }
  })

  test('with the audit table unreachable, the provider is never dialed', async ({ assert }) => {
    // A schema that does not exist stands in for the store being down: the real
    // writer's append throws the same typed audit_write_failed either way.
    const { controller, calls } = controllerWith(`missing_schema_${SUFFIX}`)
    const { ctx, responseFacade } = request()

    await controller.chat(ctx)

    assert.lengthOf(calls, 0, 'no durable intent means no provider call, and no tokens spent')
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'audit_write_failed' })
  }).skip(() => !ready, 'Postgres unavailable')

  test('a healthy path lands an intent then a settled row, chained and v2', async ({ assert }) => {
    const { controller, calls } = controllerWith(getConfig().backofficeSchemaName)
    const { ctx } = request()

    await controller.chat(ctx)

    assert.lengthOf(calls, 1)
    const rows = await auditRows()
    assert.lengthOf(rows, 2, 'one durable intent, one settled result')
    assert.deepEqual(
      rows.map((row) => row.outcome),
      ['intent', 'completed']
    )
    // Both rows are written under the current field set, and the chain over them
    // verifies, which is what makes the pair evidence rather than two log lines.
    //
    // Against the constant rather than a literal. The literal said 2, the writer has
    // been at 3 since the derivation columns landed twenty-five commits ago, and this
    // tier does not run in the gate, so the only thing the number pinned was the date
    // somebody last ran it by hand. What the case is actually about is that a row
    // records the field set it was WRITTEN under and that the reader still accepts it,
    // and both of those survive a version bump; the version's own value is pinned where
    // it is decided, next to the migration that has to accompany it.
    assert.deepEqual(
      rows.map((row) => Number(row.fields_version)),
      [AI_AUDIT_FIELDS_VERSION, AI_AUDIT_FIELDS_VERSION],
      'both rows carry the field set the writer is at'
    )
    for (const row of rows) {
      assert.include(
        AI_AUDIT_FIELDS_VERSIONS as readonly number[],
        Number(row.fields_version),
        'a row this reader cannot read back is an audit row nobody can use'
      )
    }
    // `not broken` rather than `intact`: this fixture writes no checkpoint, so the deployment
    // holds no anchor and the honest verdict is `unanchored`. The interior walk returns `broken`
    // whatever the anchors say, which is what this case is about.
    const verify = await readerFor(getConfig().backofficeSchemaName).verifyChain(TENANT_ID)
    assert.notEqual(verify.verdict, 'broken')
    assert.equal(verify.checked, 2)

    // The intent is written before the clock starts; the settled row is what
    // carries the measurement.
    assert.isNull(rows[0]!.latency_ms)
    assert.isNotNull(rows[1]!.latency_ms)
  }).skip(() => !ready, 'Postgres unavailable')

  test('an orphan intent survives when the settled write dies, and the chain still verifies', async ({
    assert,
  }) => {
    // The crash-mid-effect shape. The intent is durable, the provider answered,
    // and the settled row never lands. What an operator must be able to see
    // afterwards is that a call was made whose outcome nobody recorded.
    const schema = getConfig().backofficeSchemaName
    const before = (await auditRows()).length
    const writer = writerFor(schema)
    const sink = new PgChatAuditSink(writer)
    // The process dies BEFORE the settled write reaches the database, which is the
    // realistic shape: a SIGKILL between the provider answering and the row
    // landing. Writing it and then throwing would prove nothing.
    const dying = {
      append: async (event: Parameters<typeof sink.append>[0]) => {
        if (event.outcome !== 'intent') throw new Error('process died before the settled write')
        await sink.append(event)
      },
    }

    const { svc } = makeService()
    const registry = new AIProviderRegistry()
    registry.register(
      new MockAIProvider({
        name: 'claude',
        contractVersion: 2,
        fragments: [{ data: 'hola', tokens: 4 }],
      }),
      { activate: true }
    )
    const controller = new AiChatController({
      stream: svc,
      registry,
      idempotency: new AiIdempotencyService({
        store: {
          get: async () => undefined,
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          set: async () => {},
        },
        macKey: deriveAiIdempotencyMacKey(`audit-fault-app-key-${SUFFIX}`),
      }),
      liveness: new TenantLivenessWatcher(),
      circuit: testCircuit(),
      config: { allowedProviders: ['claude'], authorizeAIAccess: () => true } as AiConfig,
      audit: dying,
    })

    await controller.chat(request().ctx)

    const rows = await auditRows()
    const added = rows.slice(before)
    assert.lengthOf(added, 1, 'only the intent survived the crash')
    assert.equal(added[0]!.outcome, 'intent')

    // And the chain is intact: a lost settled row is a MISSING follow-up, never a
    // gap. Distinguishing "crashed mid-effect" from "crashed after success" is the
    // operator's reconciliation job, and the runbook says so.
    const verify = await readerFor(getConfig().backofficeSchemaName).verifyChain(TENANT_ID)
    assert.notEqual(verify.verdict, 'broken', 'a lost settled row must not break the hash chain')
  }).skip(() => !ready, 'Postgres unavailable')
})
