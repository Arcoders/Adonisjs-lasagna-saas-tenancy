import { test } from '@japa/runner'
import {
  resolveModelCatalog,
  resolveModelCatalogSettings,
} from '../../../../src/egress/model_catalog.js'
import { DEFAULT_AI_MODEL_CATALOG_TIMEOUT_MS } from '../../../../src/config/constants.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type { AIModelsConfig } from '../../../../src/config/define_config.js'

/**
 * The model catalog is host code on the request path, and this is what happens
 * when it misbehaves.
 *
 * The property worth pinning is that a deadline which only CANCELS is not a
 * deadline. A resolver that ignores its `AbortSignal` and never settles would
 * hold the request, and every one of these tests would pass against a wrong
 * implementation if the wait were delegated instead of raced. So the stalling
 * resolver here never settles on purpose: if the race ever became an await, this
 * file stops finishing rather than going red quietly.
 *
 * The second property is that the two failures stay apart. A resolver that is
 * down and a catalog that says nothing usable are different incidents with
 * different operator actions, and collapsing them into one "no models" answer is
 * how "the vendor list is empty" gets mistaken for "our config service is down".
 */

const settings = resolveModelCatalogSettings(undefined)

function block(resolve: AIModelsConfig['catalog']['resolve']): AIModelsConfig {
  return { catalog: { resolve } }
}

const live = new AbortController().signal

test.group('resilience: an unreadable model catalog fails closed', () => {
  test('the folded default is the documented one', ({ assert }) => {
    assert.equal(settings.resolverTimeoutMs, DEFAULT_AI_MODEL_CATALOG_TIMEOUT_MS)
  })

  test('a resolver that never settles loses to its deadline instead of holding the request', async ({
    assert,
  }) => {
    let handedSignal: AbortSignal | undefined
    const outcome = await resolveModelCatalog({
      tenant: fakeTenant,
      models: block(({ signal }) => {
        handedSignal = signal
        return new Promise(() => {})
      }),
      settings: { resolverTimeoutMs: 20 },
      signal: live,
    })

    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false ? outcome.reason : '', 'resolver_timeout')
    // The COMPOSED signal is what the resolver was handed, not the request's. Handing
    // it the parent and racing the composite would silently turn the timeout half off,
    // and nothing else in this file would notice.
    assert.isDefined(handedSignal)
    assert.isTrue(handedSignal!.aborted, 'the resolver was never told to stop')
  })

  test('a resolver that throws is a refusal, not an empty catalog', async ({ assert }) => {
    const outcome = await resolveModelCatalog({
      tenant: fakeTenant,
      models: block(() => {
        throw new Error('the config table is gone')
      }),
      settings,
      signal: live,
    })

    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false ? outcome.reason : '', 'resolver_failed')
    assert.include(outcome.ok === false ? outcome.detail : '', 'the config table is gone')
  })

  test('a resolver that rejects is the same refusal', async ({ assert }) => {
    const outcome = await resolveModelCatalog({
      tenant: fakeTenant,
      models: block(async () => {
        throw new Error('connection reset')
      }),
      settings,
      signal: live,
    })

    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false ? outcome.reason : '', 'resolver_failed')
  })

  test('a disconnected client is not reported as a slow resolver', async ({ assert }) => {
    // Both reach the catch through the identical rejection message, so only the
    // order of the two checks tells them apart. Reverse it and every disconnect is
    // logged against a resolver that was answering fine.
    const client = new AbortController()
    const pending = resolveModelCatalog({
      tenant: fakeTenant,
      models: block(() => new Promise(() => {})),
      settings: { resolverTimeoutMs: 10_000 },
      signal: client.signal,
    })
    client.abort()
    const outcome = await pending

    assert.isFalse(outcome.ok)
    // WAS `'resolver_failed'`, which is this case's own title denied by its own expectation.
    // The reason is what a host switches on and what a counter groups by, so naming
    // the seam there while clearing it in the English named it everywhere that
    // matters, and only the detail ever differed. That is the review's finding about
    // all four of the sites that told the three causes apart by hand.
    assert.equal(outcome.ok === false ? outcome.reason : '', 'request_aborted')
    assert.include(outcome.ok === false ? outcome.detail : '', 'went away')
  })

  test('an empty catalog is its own refusal, never "no model is capable"', async ({ assert }) => {
    const outcome = await resolveModelCatalog({
      tenant: fakeTenant,
      models: block(async () => ({ models: [] })),
      settings,
      signal: live,
    })

    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok === false ? outcome.reason : '', 'catalog_empty')
  })

  test('a well-formed catalog resolves, so none of the above passes vacuously', async ({
    assert,
  }) => {
    const outcome = await resolveModelCatalog({
      tenant: fakeTenant,
      models: block(async () => ({
        models: [{ id: 'm-1', provider: 'claude', capabilities: ['tools'], status: 'active' }],
      })),
      settings,
      signal: live,
    })

    assert.isTrue(outcome.ok)
    assert.deepEqual(outcome.ok ? outcome.models.map((entry) => entry.id) : [], ['m-1'])
  })
})
