import { test } from '@japa/runner'
import { aiEndpointCheck } from '../../../../src/services/ai_endpoint_check.js'
import type { AiConfig } from '../../../../src/define_config.js'
import type {
  AIProviderContract,
  AIProviderProbe,
} from '../../../../src/types/ai_provider_contract.js'
import type { DoctorContext } from '@adonisjs-lasagna/saas-tenancy/services'

/**
 * The `ai_model_endpoint` doctor check.
 *
 * Its whole job is telling an operator whose problem it is. A hosted vendor that
 * does not answer is usually the network in between and there is nothing in the
 * config to change; a box the operator DECLARED as their own infrastructure that
 * does not answer is their box, and that is worth failing a doctor run over. The
 * declaration is read through the same origin matcher the transport uses, so the
 * two cannot drift apart over a trailing slash.
 */

/** A run that granted outbound calls, which is what `tenant:doctor` does. */
const ctx = { allowNetworkProbes: true } as DoctorContext

function provider(name: string, probe?: () => Promise<AIProviderProbe>): AIProviderContract {
  const base = {
    name,
    capabilities: { streaming: true },
    async verifyConfig() {},
    async *stream() {},
  } as unknown as AIProviderContract
  return probe ? ({ ...base, probe } as unknown as AIProviderContract) : base
}

function answered(
  reason: AIProviderProbe['reason'],
  status?: number
): () => Promise<AIProviderProbe> {
  return async () => ({
    reachable: reason === 'ok' || reason === 'unauthorized' || reason === 'http_error',
    reason,
    latencyMs: 4,
    ...(status !== undefined ? { status } : {}),
  })
}

async function run(ai: AiConfig | undefined, providers: AIProviderContract[], deadlineMs = 50) {
  const check = aiEndpointCheck({
    getAiConfig: () => ai,
    getProviders: async () => providers,
    deadlineMs,
  })
  return check.run(ctx)
}

const selfHosted: AiConfig = {
  deepseek: { apiKey: 'k', baseUrl: 'http://vllm.internal:8000/v1' },
  selfHosted: { origins: ['http://vllm.internal:8000'] },
} as unknown as AiConfig

const hosted: AiConfig = { deepseek: { apiKey: 'k' } } as unknown as AiConfig

test.group('ai_model_endpoint: whose problem is it', () => {
  test('a declared self-hosted endpoint that does not answer is an error', async ({ assert }) => {
    const issues = await run(selfHosted, [provider('deepseek', answered('unreachable'))])

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_endpoint_unreachable')
    assert.equal(issues[0]!.severity, 'error')
    assert.equal(issues[0]!.meta?.selfHosted, true)
  })

  test('a hosted vendor that does not answer is a warning', async ({ assert }) => {
    // Nothing in the config would fix it, and failing a deploy gate on somebody
    // else's network blip is how a doctor run stops being believed.
    const issues = await run(hosted, [provider('deepseek', answered('unreachable'))])

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_endpoint_unreachable')
    assert.equal(issues[0]!.severity, 'warn')
    assert.isUndefined(issues[0]!.meta?.selfHosted)
  })

  test('the declaration is matched as an origin, not as a string', async ({ assert }) => {
    // The baseUrl carries a path and the declaration does not. Comparing the two as
    // strings would silently downgrade every self-hosted deployment to a warning.
    const written: AiConfig = {
      deepseek: { apiKey: 'k', baseUrl: 'HTTP://VLLM.internal:8000/v1/' },
      selfHosted: { origins: ['http://vllm.internal:8000/'] },
    } as unknown as AiConfig

    const issues = await run(written, [provider('deepseek', answered('timeout'))])
    assert.equal(issues[0]!.severity, 'error')
    assert.equal(issues[0]!.meta?.selfHosted, true)
  })
})

test.group('ai_model_endpoint: reading the answer', () => {
  test('a reachable endpoint is reported, not passed over in silence', async ({ assert }) => {
    // A check whose green means "I looked at nothing" is the kind this repo keeps
    // getting bitten by, so coverage is stated rather than implied.
    const issues = await run(hosted, [provider('deepseek', answered('ok', 200))])

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_endpoint_reachable')
    assert.equal(issues[0]!.severity, 'info')
  })

  test('a non-2xx that still answered is information, not a failure', async ({ assert }) => {
    const issues = await run(hosted, [provider('deepseek', answered('http_error', 404))])

    assert.equal(issues[0]!.code, 'ai_endpoint_reachable')
    assert.equal(issues[0]!.severity, 'info')
    assert.equal(issues[0]!.meta?.status, 404)
  })

  test('the two ways of not answering read differently to an operator', async ({ assert }) => {
    // The reason type exists to separate these, and rendering both with the same
    // sentence collapses the distinction at exactly the point it is meant to be used.
    // "Nothing is listening" sends somebody to look at the process; "nothing answered
    // in time" sends them to look at load. Different next moves.
    const [refused] = await run(selfHosted, [provider('deepseek', answered('unreachable'))])
    const [timedOut] = await run(selfHosted, [provider('deepseek', answered('timeout'))])

    assert.include(refused!.message, 'refused')
    assert.notInclude(refused!.message, '50ms', 'a refused connection did not run out of time')
    assert.include(timedOut!.message, '50ms')
    assert.notInclude(timedOut!.message, 'refused')
  })

  test('a rejected credential is an error even though the box is up', async ({ assert }) => {
    const issues = await run(hosted, [provider('deepseek', answered('unauthorized', 401))])

    assert.equal(issues[0]!.code, 'ai_endpoint_unauthorized')
    assert.equal(issues[0]!.severity, 'error')
  })

  test('a pin refusal is an error and names the remedy', async ({ assert }) => {
    const issues = await run(hosted, [provider('deepseek', answered('endpoint_blocked'))])

    assert.equal(issues[0]!.code, 'ai_endpoint_blocked')
    assert.equal(issues[0]!.severity, 'error')
    assert.include(issues[0]!.message, 'selfHosted.origins')
  })

  test('a pin refusal on an ALREADY declared endpoint names a different remedy', async ({
    assert,
  }) => {
    // Telling an operator to declare an origin they already declared is how a doctor
    // message stops being read. Declared and still refused means the ADDRESS was
    // judged: the name resolved somewhere public, or somewhere no declaration can
    // exempt.
    const issues = await run(selfHosted, [provider('deepseek', answered('endpoint_blocked'))])

    assert.equal(issues[0]!.code, 'ai_endpoint_blocked')
    assert.equal(issues[0]!.severity, 'error')
    assert.include(issues[0]!.message, 'resolves')
    assert.notInclude(issues[0]!.message, 'has to be declared')
  })

  test('a provider with no probe is reported as unprobed', async ({ assert }) => {
    const issues = await run(hosted, [provider('claude')])

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_endpoint_unprobed')
    assert.equal(issues[0]!.severity, 'info')
  })
})

/**
 * The gateway statuses, and why they get their own rule.
 *
 * "Something answered" is normally the whole question, and for a self-hosted box it
 * is the wrong question exactly three times. A proxy in front of a model server that
 * has crashed, run out of memory, or is still loading answers `502`/`503`/`504` all
 * day; counting that as reachable passes the doctor run in green while every
 * completion returns an outage, which is the single most common way a self-hosted
 * deployment fails.
 *
 * The rule is kept narrow deliberately, and both halves of the narrowness are tested
 * below, because the wide version of it fails runs on deployments that work.
 */
test.group('ai_model_endpoint: up is not the same as working', () => {
  for (const status of [502, 503, 504]) {
    test(`a declared endpoint answering ${status} is an error, not a green run`, async ({
      assert,
    }) => {
      const issues = await run(selfHosted, [provider('deepseek', answered('http_error', status))])

      assert.lengthOf(issues, 1)
      assert.equal(issues[0]!.code, 'ai_endpoint_degraded')
      assert.equal(issues[0]!.severity, 'error')
      assert.equal(issues[0]!.meta?.status, status)
      assert.equal(issues[0]!.meta?.selfHosted, true)
    })
  }

  // The set is a DECISION, so it is asserted from both sides. Without these three the
  // one expression that makes the rule safe can be simplified to `status >= 500` and
  // every other test in this file still passes, which is exactly the wide framing an
  // earlier round refuted with execution. The reason each of these is not a gateway
  // status is written next to it, because that is the argument being pinned.
  for (const { status, why } of [
    {
      status: 404,
      why: 'TGI and some vLLM builds do not implement the metadata path at all',
    },
    {
      status: 501,
      why: 'Not Implemented is that same server saying so in the status line',
    },
    {
      status: 500,
      why:
        'a server that took the request and broke on THIS path. The completions path ' +
        'is a different one and may well work, and the check does not guess',
    },
  ]) {
    test(`a declared endpoint answering ${status} is still fine: ${why}`, async ({ assert }) => {
      const issues = await run(selfHosted, [provider('deepseek', answered('http_error', status))])

      assert.equal(issues[0]!.code, 'ai_endpoint_reachable')
      assert.equal(issues[0]!.severity, 'info')
    })
  }

  test('a hosted vendor answering 503 is still fine: their outage, their status page', async ({
    assert,
  }) => {
    // Nothing in this config would change it, and a doctor run that goes red on
    // somebody else's blip is a doctor run that stops being believed.
    const issues = await run(hosted, [provider('deepseek', answered('http_error', 503))])

    assert.equal(issues[0]!.code, 'ai_endpoint_reachable')
    assert.equal(issues[0]!.severity, 'info')
  })

  test('a 200 is not degraded, whatever else is declared', async ({ assert }) => {
    const issues = await run(selfHosted, [provider('deepseek', answered('ok', 200))])
    assert.equal(issues[0]!.code, 'ai_endpoint_reachable')
  })
})

test.group('ai_model_endpoint: a run has to grant the network', () => {
  test('a run that did not grant outbound calls probes nothing', async ({ assert }) => {
    // `GET /health/report` on the admin surface runs every registered check on every
    // request. Without this gate a monitoring system polling that route would turn
    // each poll into one dial per provider, forever, with no breaker in front of it.
    let dialed = 0
    const counting = provider('deepseek', async () => {
      dialed += 1
      return { reachable: true, reason: 'ok' as const, latencyMs: 1, status: 200 }
    })
    const check = aiEndpointCheck({
      getAiConfig: () => hosted,
      getProviders: async () => [counting],
    })

    const issues = await check.run({} as DoctorContext)

    assert.equal(dialed, 0, 'nothing may leave the process without the grant')
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_endpoint_not_probed')
    assert.equal(issues[0]!.severity, 'info')
    // Reported, never silent: a diagnosis that says nothing about an endpoint reads
    // exactly like one that found nothing wrong with it.
    assert.include(issues[0]!.message, '--check=ai_model_endpoint')
  })

  test('the grant is read strictly, so a truthy accident does not open the network', async ({
    assert,
  }) => {
    let dialed = 0
    const counting = provider('deepseek', async () => {
      dialed += 1
      return { reachable: true, reason: 'ok' as const, latencyMs: 1, status: 200 }
    })
    const check = aiEndpointCheck({
      getAiConfig: () => hosted,
      getProviders: async () => [counting],
    })

    for (const granted of ['yes', 1, {}, [], 'false']) {
      const issues = await check.run({ allowNetworkProbes: granted } as unknown as DoctorContext)
      assert.equal(issues[0]!.code, 'ai_endpoint_not_probed', `granted=${String(granted)}`)
    }
    assert.equal(dialed, 0)
  })
})

test.group('ai_model_endpoint: bounds', () => {
  test('a probe that ignores its signal does not hold the doctor open', async ({ assert }) => {
    // Handing a provider an AbortSignal asks it to stop. This one never does, and it
    // is host-supplied code, so the deadline is raced rather than delegated.
    const never = provider('deepseek', () => new Promise<AIProviderProbe>(() => {}))
    const startedAt = Date.now()
    const issues = await run(selfHosted, [never], 30)
    const elapsed = Date.now() - startedAt

    // Under Japa's own 2s timeout, so a regression that waits on the ignored signal
    // fails this assertion instead of failing the runner with no explanation.
    assert.isBelow(elapsed, 1_000, 'the check must not wait on an ignored signal')
    assert.equal(issues[0]!.code, 'ai_endpoint_unreachable')
    assert.equal(issues[0]!.meta?.reason, 'timeout')
    // And it did wait for the deadline rather than giving up instantly, which is the
    // other way this breaks: a probe reported as timed out that was never awaited.
    assert.isAtLeast(issues[0]!.meta?.latencyMs as number, 20)
  })

  test('a probe that throws is unreachable, not a timeout', async ({ assert }) => {
    // Two different noes. The deadline firing means something may be there and not
    // answering; a probe that threw never got that far. Told apart on the signal, the
    // same fact the transport decides on, rather than on what an error was called.
    const boom = provider('deepseek', async () => {
      throw new Error('probe blew up')
    })
    const issues = await run(hosted, [boom])

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_endpoint_unreachable')
    assert.equal(issues[0]!.meta?.reason, 'unreachable')
  })

  test('every configured provider is probed, not just the first', async ({ assert }) => {
    const issues = await run(hosted, [
      provider('deepseek', answered('ok', 200)),
      provider('kimi', answered('unreachable')),
      provider('claude'),
    ])

    assert.deepEqual(
      issues.map((i) => i.code),
      ['ai_endpoint_reachable', 'ai_endpoint_unreachable', 'ai_endpoint_unprobed']
    )
  })

  test('no ai config means nothing to check', async ({ assert }) => {
    assert.deepEqual(await run(undefined, [provider('deepseek', answered('unreachable'))]), [])
  })

  test('a registry that cannot be resolved is reported rather than thrown', async ({ assert }) => {
    const check = aiEndpointCheck({
      getAiConfig: () => hosted,
      getProviders: async () => {
        throw new Error('container is not booted')
      },
    })
    const issues = await check.run(ctx)

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_providers_unavailable')
    assert.equal(issues[0]!.severity, 'error')
  })
})

test.group('the doctor tells a bad certificate apart from a dead port', () => {
  test('a rejected TLS handshake reports the server as UP and blames the certificate', async ({
    assert,
  }) => {
    // The regression this whole branch exists to prevent: a live model server behind
    // a private CA reported with the same words as a closed port, which sends the
    // on-call operator to restart something that is running fine.
    const issues = await run(selfHosted, [provider('deepseek', answered('tls_untrusted'))])

    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_endpoint_tls_untrusted')
    assert.equal(issues[0]!.severity, 'error')
    assert.include(
      issues[0]!.message.toLowerCase(),
      'do not restart',
      'the remedy is the certificate, and the message has to say so out loud'
    )
    assert.notInclude(
      issues[0]!.message.toLowerCase(),
      'nothing is listening',
      'something IS listening; that sentence belongs to the dead-port verdict'
    )
  })

  test('ANTI-INERT: a dead port still reports unreachable, and the two never match', async ({
    assert,
  }) => {
    // Without this the assertion above would pass on a check that had collapsed every
    // verdict into the TLS one, which is the same bug pointing the other way.
    const [tls] = await run(selfHosted, [provider('deepseek', answered('tls_untrusted'))])
    const [dead] = await run(selfHosted, [provider('deepseek', answered('unreachable'))])

    assert.equal(dead!.code, 'ai_endpoint_unreachable')
    assert.notEqual(tls!.code, dead!.code)
    assert.notEqual(tls!.message, dead!.message)
  })
})
