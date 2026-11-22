import { test } from '@japa/runner'
import { applyPayload, measure } from '../../../../src/stream/fragment_pipeline.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import AiExtractController from '../../../../src/extraction/ai_extract_controller.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService from '../../../../src/async/idempotency.js'
import {
  auditLabelDigest,
  auditPrincipalMac,
  type AiExtractionAuditEvent,
  type AiExtractionAuditSink,
} from '../../../../src/audit/audit_seam.js'
import { PgExtractionAuditSink } from '../../../../src/audit/audit_sinks.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type StreamExtensionService from '../../../../src/stream/stream_extension.js'
import type AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import type AiAuditWriter from '../../../../src/audit/ai_audit_writer.js'
import type { AiAuditRow } from '../../../../src/audit/ai_audit_writer.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type {
  AIProviderContract,
  StreamFragment,
} from '../../../../src/config/ai_provider_contract.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The extraction choke point's forward contract, and the one that carries the most
 * weight in the whole satellite.
 *
 * An extraction is the one operation whose ANSWER is not redacted, because a tenant
 * declared the schema and masking the field it asked for costs a call and returns
 * nothing usable. What is given back for that is this row: it says which of the
 * declared fields were answered and it must be structurally unable to say what any
 * of them said. That is a property of the field set, so the field set is pinned
 * exactly here, and a field added to it is a reviewed decision rather than an
 * afternoon's convenience.
 */
const PINNED_FIELDS = [
  'actualCostMicros',
  'attempts',
  // v3 (D.4): how this object came to be what it is. It is on the pinned list rather
  // than exempt from it because the freeze is the review: which fields were filled,
  // which rules ran and which identifiers were checked, and structurally nothing a
  // document could contribute a character to. The value-free property has its own
  // spec next door.
  'derivation',
  'estimatedCostMicros',
  'fieldsAnswered',
  'fieldsDeclared',
  'idempotentReplay',
  'latencyMs',
  'model',
  'modelVersion',
  'occurredAt',
  'outcome',
  'principalHash',
  'provider',
  'reason',
  'schemaHash',
  'tenantId',
  'tokens',
]

/** Everything a document could leak, in one string each, so a sweep names the source. */
const SECRET_DOCUMENT = 'the-secret-invoice-body-text'
const SECRET_VALUE = 'F-SECRET-2026-118'
const SECRET_TOTAL = '98765.43'

const INVOICE = {
  name: 'invoice',
  schema: {
    type: 'object',
    properties: { number: { type: 'string' }, total: { 'type': 'string', 'x-exact': true } },
    required: ['number', 'total'],
  },
}

function config(): AiConfig {
  return {
    allowedProviders: ['claude'],
    authorizeAIAccess: () => true,
    extract: { schemas: { invoice: INVOICE } },
  } as unknown as AiConfig
}

function provider(): AIProviderContract {
  return {
    name: 'claude',
    defaultModel: 'claude-test',
    capabilities: { streaming: true, tools: true, vision: true },
    async verifyConfig() {},
    async *stream(): AsyncIterable<StreamFragment> {
      yield {
        data: '',
        tokens: 0,
        event: 'tool_call',
        toolCall: {
          id: 'call_1',
          name: 'invoice',
          arguments: JSON.stringify({ number: SECRET_VALUE, total: SECRET_TOTAL }),
        },
      }
      yield { data: '', tokens: 11, event: 'usage' }
    },
  } as unknown as AIProviderContract
}

function spine(): StreamExtensionService {
  return {
    async stream(
      _target: unknown,
      produce: (signal: AbortSignal) => AsyncIterable<StreamFragment>,
      // THE REAL OPTION TYPE, not a shape written out by hand. X1 changed the gate to
      // take a `MeasuredFragment`, and this double kept compiling against a signature
      // that no longer exists until it failed at RUNTIME on `measured.payload`: a
      // double that re-declares what it doubles cannot be told that it changed, which
      // is the complaint the extract controller's own spec already carries about its
      // spine double. Second instance, found by this rail.
      options: Pick<StreamExtensionOptions, 'validateFragment'>
    ) {
      let tokens = 0
      for await (const fragment of produce(new AbortController().signal)) {
        const measured = options.validateFragment(measure(fragment))
        const admitted = measured === null ? null : applyPayload(measured)
        if (admitted !== null) tokens += admitted.tokens
      }
      return {
        outcome: 'completed' as const,
        tokensSettled: tokens,
        fragments: 0,
        lastEventId: undefined,
        modelVersion: 'claude-test-1',
      }
    },
  } as unknown as StreamExtensionService
}

function capturingSink() {
  const events: AiExtractionAuditEvent[] = []
  const sink: AiExtractionAuditSink = { append: (event) => void events.push(event) }
  return { sink, events }
}

function buildController(sink: AiExtractionAuditSink) {
  return new AiExtractController({
    stream: spine(),
    registry: { forTenant: () => provider() } as unknown as AIProviderRegistry,
    idempotency: new AiIdempotencyService({
      store: {
        get: async () => undefined,
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        set: async () => {},
      },
      macKey: Buffer.alloc(32, 9),
    }),
    liveness: new TenantLivenessWatcher(),
    audit: sink,
    config: config(),
  })
}

async function runExtraction(
  sink: AiExtractionAuditSink,
  auth: { user?: { id?: unknown } } = { user: { id: 'user-1' } }
) {
  const { ctx } = fakeHttpContext({
    tenant: fakeTenant,
    body: { schema: 'invoice', text: SECRET_DOCUMENT },
    auth,
  })
  await buildController(sink).extract(ctx)
}

test.group('extraction audit seam non-PII contract', () => {
  test('a completed extraction lands an intent then a settled event with the pinned field set', async ({
    assert,
  }) => {
    const { sink, events } = capturingSink()
    await runExtraction(sink)

    assert.lengthOf(events, 2)
    assert.deepEqual(
      events.map((event) => event.outcome),
      ['intent', 'completed']
    )
    for (const event of events) {
      assert.deepEqual(
        Object.keys(event).sort(),
        PINNED_FIELDS,
        'the extraction audit event field set is FROZEN; extending it is a reviewed decision'
      )
    }
    assert.equal(events[1]!.fieldsDeclared, 2)
    assert.equal(events[1]!.fieldsAnswered, 2)
    assert.equal(events[1]!.attempts, 1)
    assert.equal(events[0]!.tokens, 0, 'nothing is spent yet at intent time')
  })

  test('neither the document, an extracted value, nor the principal reaches an event', async ({
    assert,
  }) => {
    const { sink, events } = capturingSink()
    await runExtraction(sink)

    const serialized = JSON.stringify(events)
    assert.notInclude(serialized, SECRET_DOCUMENT, 'the document text leaked')
    assert.notInclude(serialized, SECRET_VALUE, 'an extracted value leaked')
    assert.notInclude(serialized, SECRET_TOTAL, 'an extracted amount leaked')
    assert.notInclude(serialized, 'user-1', 'the raw principal leaked')
    for (const event of events) {
      assert.equal(event.principalHash, auditPrincipalMac(fakeTenant.id, 'user-1'))
      assert.match(event.principalHash!, /^[0-9a-f]{64}$/)
      // The schema NAME is host vocabulary rather than tenant content, hashed anyway
      // so every hashed column of the shared row means the same thing.
      assert.equal(event.schemaHash, auditLabelDigest('invoice'))
    }
  })

  test('an anonymous extraction lands a null principalHash', async ({ assert }) => {
    const { sink, events } = capturingSink()
    await runExtraction(sink, {})
    assert.isNull(events[0]!.principalHash)
  })

  test('the persisted row reuses three counters and says so through op alone', async ({
    assert,
  }) => {
    const rows: AiAuditRow[] = []
    const writer = {
      append: async (row: AiAuditRow) => void rows.push(row),
    } as unknown as AiAuditWriter
    const pg = new PgExtractionAuditSink(writer, () => 'digest-1')

    await pg.append({
      tenantId: 't1',
      principalHash: null,
      provider: 'claude',
      model: 'claude-test',
      schemaHash: auditLabelDigest('invoice'),
      outcome: 'completed',
      reason: null,
      tokens: 11,
      attempts: 2,
      fieldsDeclared: 5,
      fieldsAnswered: 3,
      idempotentReplay: false,
      occurredAt: new Date(0).toISOString(),
      modelVersion: 'claude-test-1',
      latencyMs: 42,
      estimatedCostMicros: 100,
      actualCostMicros: 60,
      derivation: '{"v":1,"fields":[],"rules":[],"references":[],"review":["r"]}',
    })

    const row = rows[0]!
    assert.equal(row.op, 'extraction')
    // The checksum-preserving reuse. `canonicalAuditFields` is positional, so an
    // extraction row borrows counters no extraction otherwise needs rather than
    // adding a column and rebreaking every historical row's chain.
    assert.equal(row.embeddingsCount, 5, 'fieldsDeclared rides embeddingsCount')
    assert.equal(row.dimension, 3, 'fieldsAnswered rides dimension')
    assert.equal(row.matchCount, 2, 'attempts rides matchCount')
    assert.equal(row.fragments, 0, 'a one-shot answer has no fragments')
    assert.equal(row.sourceHash, auditLabelDigest('invoice'))
    assert.equal(row.policyDigest, 'digest-1')
    // The one field this sink carries that the other four have nothing to put in. A
    // mapping that dropped it would leave every extraction with no account of itself
    // and nothing would say so, because the row would still be well-formed.
    assert.equal(
      row.derivation,
      '{"v":1,"fields":[],"rules":[],"references":[],"review":["r"]}',
      'the derivation trace must survive the mapping onto the row'
    )
  })
})
