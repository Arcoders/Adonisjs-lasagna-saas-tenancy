import { test } from '@japa/runner'
import AiRetrieveController from '../../../../src/retrieval/ai_retrieve_controller.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import type RetrievalService from '../../../../src/retrieval/retrieval_service.js'
import {
  auditPrincipalMac,
  type AiRetrievalAuditEvent,
  type AiRetrievalAuditSink,
} from '../../../../src/audit/audit_seam.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * The retrieve choke point's own forward contract: the retrieval audit event field set
 * is pinned EXACTLY (a parallel event to the chat/embed ones), `actorHash` is one-way,
 * and neither the query text nor a returned document ever reaches a serialized event
 * (only a `matchCount`).
 */
const PINNED_FIELDS = [
  'actorHash',
  'latencyMs',
  'matchCount',
  'model',
  'occurredAt',
  'outcome',
  'reason',
  'tenantId',
  'tokens',
]

const SECRET_QUERY = 'the-secret-query-text'
const SECRET_DOC = 'the-secret-retrieved-document'

function capturingSink() {
  const events: AiRetrievalAuditEvent[] = []
  const sink: AiRetrievalAuditSink = { append: (event) => void events.push(event) }
  return { sink, events }
}

function buildController(sink: AiRetrievalAuditSink) {
  const retrieval = {
    providerFingerprint: 'fp',
    async retrieve() {
      // R2. `dialed: true`, and THIS FIXTURE IS WHY THAT IS WORTH A COMMENT. The double is
      // laundered through `as unknown as RetrievalService` below, so the compiler never saw it
      // when `RetrievalResult` gained its discriminant: it enumerated eight fixtures in five
      // files and not this one. What caught it was the case asserting `tokens === 7`, which went
      // red because the controller read `result.dialed` as undefined and wrote the un-dialed
      // values. A cast-laundered double is invisible to a rename effect, which is the honest
      // limit of "the compiler enumerates both readers".
      return {
        dialed: true,
        matches: [{ id: 'm1', content: SECRET_DOC, metadata: {}, distance: 0.1 }],
        model: 'text-embed',
        tokens: 7,
      }
    },
  } as unknown as RetrievalService
  return new AiRetrieveController({
    retrieval,
    liveness: new TenantLivenessWatcher(),
    // This spec pins the audit event fields, not the fail-closed ACL posture, so
    // acknowledge the unscoped default to let a retrieval complete and be audited.
    config: {
      allowedProviders: ['claude'],
      authorizeAIAccess: () => true,
      acknowledgeUnscopedRetrieval: true,
    } as AiConfig,
    audit: sink,
  })
}

test.group('retrieval audit seam non-PII contract', () => {
  test('a completed retrieval lands an intent then a settled event with the pinned field set', async ({
    assert,
  }) => {
    const { sink, events } = capturingSink()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: SECRET_QUERY },
      auth: { user: { id: 'user-1' } },
    })

    await buildController(sink).retrieve(ctx)

    assert.lengthOf(events, 2)
    assert.deepEqual(
      events.map((event) => event.outcome),
      ['intent', 'completed']
    )
    for (const event of events) {
      assert.deepEqual(
        Object.keys(event).sort(),
        PINNED_FIELDS,
        'the retrieval audit event field set is FROZEN; extending it is a reviewed decision'
      )
    }
    assert.equal(events[1]!.tenantId, 't1')
    assert.equal(events[1]!.matchCount, 1)
    assert.equal(events[1]!.tokens, 7)
    assert.equal(events[0]!.tokens, 0, 'nothing is spent yet at intent time')
  })

  test('the actor is one-way hashed and neither the query nor a document leaks', async ({
    assert,
  }) => {
    const { sink, events } = capturingSink()
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { query: SECRET_QUERY },
      auth: { user: { id: 'user-1' } },
    })

    await buildController(sink).retrieve(ctx)

    for (const event of events) {
      assert.equal(event.actorHash, auditPrincipalMac(fakeTenant.id, 'user-1'))
      assert.match(event.actorHash!, /^[0-9a-f]{64}$/)
    }
    const serialized = JSON.stringify(events)
    assert.notInclude(serialized, 'user-1')
    assert.notInclude(serialized, SECRET_QUERY)
    assert.notInclude(serialized, SECRET_DOC)
  })

  test('an anonymous retrieval lands a null actorHash', async ({ assert }) => {
    const { sink, events } = capturingSink()
    const { ctx } = fakeHttpContext({ tenant: fakeTenant, body: { query: SECRET_QUERY } })
    await buildController(sink).retrieve(ctx)
    assert.isNull(events[0]!.actorHash)
  })
})
