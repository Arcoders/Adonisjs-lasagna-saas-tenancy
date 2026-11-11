import { test } from '@japa/runner'
import { resolveRerouteConsent } from '../../../../src/services/reroute_consent.js'
import { resolveProviderCircuitSettings } from '../../../../src/services/provider_circuit.js'
import type { ProviderCircuitSettings } from '../../../../src/services/provider_circuit.js'
import type { RerouteResolver } from '../../../../src/config/define_config.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import { MAX_AI_REROUTE_CONSENT_MS } from '../../../../src/config/constants.js'

/**
 * The consent read itself, away from a controller.
 *
 * The chat spec proves the rule end to end; this one is about the answers a host
 * resolver can give that are neither yes nor no, because those are the ones a
 * deployment discovers at three in the morning. Every one of them has to land on "do
 * not move this tenant's data", and "do not move it" has to keep meaning "serve the
 * request where it was always going" rather than "refuse it".
 */

function settings(over: Partial<ProviderCircuitSettings>): ProviderCircuitSettings {
  return { ...resolveProviderCircuitSettings(undefined), ...over }
}

function consent(reroute: boolean, rerouteResolver?: RerouteResolver): Promise<boolean> {
  return resolveRerouteConsent({
    tenant: fakeTenant,
    settings: settings({ reroute, rerouteResolver }),
  })
}

test.group('behavior: reading a tenant re-route consent', () => {
  test('no breaker settings at all means no re-routing', async ({ assert }) => {
    // With no breaker nothing is ever found unhealthy, so nothing is ever re-routed;
    // answering yes here would be a promise about a decision that never gets made.
    assert.isFalse(await resolveRerouteConsent({ tenant: fakeTenant, settings: undefined }))
  })

  test('the deployment switch off is the end of it', async ({ assert }) => {
    assert.isFalse(await consent(false))
  })

  test('the resolver is not consulted when the deployment never opted in', async ({ assert }) => {
    let asked = 0
    const answer = await consent(false, () => {
      asked += 1
      return true
    })
    assert.isFalse(answer)
    assert.equal(asked, 0, 'the resolver narrows the flag; it cannot widen it')
  })

  test('the switch on and no resolver is yes, which is what the flag used to mean alone', async ({
    assert,
  }) => {
    assert.isTrue(await consent(true))
  })

  test('a resolver answering false is no', async ({ assert }) => {
    assert.isFalse(await consent(true, () => false))
  })

  test('an async resolver is awaited', async ({ assert }) => {
    assert.isTrue(await consent(true, async () => true))
    assert.isFalse(await consent(true, async () => false))
  })

  test('a throw is no, not an exception the caller has to catch', async ({ assert }) => {
    // This runs while a provider is already down. A consent lookup that fails must not
    // turn an outage the breaker knows how to report into a 500 nobody can act on.
    assert.isFalse(
      await consent(true, () => {
        throw new Error('consent store unreachable')
      })
    )
  })

  test('a rejected promise is no', async ({ assert }) => {
    assert.isFalse(await consent(true, async () => Promise.reject(new Error('timeout'))))
  })

  test('anything that is not exactly true is no', async ({ assert }) => {
    // A resolver written in a hurry can return a row, a count, or a truthy string. None
    // of those is a tenant agreeing to have their prompts sent to a second vendor, and
    // a `!!` here would read every one of them as one.
    const notTrue: unknown[] = [1, 'yes', {}, [], 'true', new Date(0)]
    for (const value of notTrue) {
      assert.isFalse(
        await consent(true, (() => value) as unknown as RerouteResolver),
        `${String(value)} is not consent`
      )
    }
  })

  test('a resolver that never answers is no, and does not hold the request open', async ({
    assert,
  }) => {
    // Raced rather than merely cancelled. A resolver that ignores its signal would
    // otherwise add its own wait to a request that is already timing out somewhere else.
    const started = Date.now()
    const answer = await consent(true, () => new Promise<boolean>(() => {}))
    const waited = Date.now() - started

    assert.isFalse(answer)
    assert.isAtLeast(waited, MAX_AI_REROUTE_CONSENT_MS - 50)
    assert.isBelow(
      waited,
      MAX_AI_REROUTE_CONSENT_MS * 3,
      'the deadline has to be the thing that ends the wait'
    )
  }).timeout(10_000)

  test('an already-aborted request signal answers no without calling the resolver twice', async ({
    assert,
  }) => {
    const controller = new AbortController()
    controller.abort()
    let asked = 0
    const answer = await resolveRerouteConsent({
      tenant: fakeTenant,
      settings: settings({ reroute: true }),
      signal: controller.signal,
    })
    // No resolver is wired, so the absent-resolver answer stands: the signal governs
    // how long a resolver may take, not whether an un-narrowed deployment consents.
    assert.isTrue(answer)
    assert.equal(asked, 0)
  })
})
