import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import { MAX_AI_SELF_HOSTED_ORIGINS } from '../../../../src/config/constants.js'
import type { AiConfig } from '../../../../src/config/define_config.js'

/**
 * `config.ai.selfHosted.origins`: the boot-time half of the self-hosted endpoint
 * rule. The transport enforces the other half, and both read the same list, which
 * is the point. A deployment that boots on a promise the transport will not keep
 * is worse than one that refuses to boot.
 *
 * The rule in one line: an endpoint must be HTTPS unless the operator declared its
 * origin here. Everything else in this file is about the ways a declaration can
 * look like it says something narrower than it does.
 */

const LOCAL = 'http://vllm.internal:8000'

function cfg(over: Record<string, unknown>): AiConfig {
  return { allowedProviders: ['claude'], claude: { apiKey: 'k' }, ...over } as unknown as AiConfig
}

function claudeAt(baseUrl: string, selfHosted?: unknown): AiConfig {
  return {
    allowedProviders: ['claude'],
    claude: { apiKey: 'k', baseUrl },
    ...(selfHosted === undefined ? {} : { selfHosted }),
  } as unknown as AiConfig
}

test.group('security: declaring a self-hosted endpoint', () => {
  test('with no declaration, a plain-HTTP endpoint still aborts boot', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL)),
      /config\.ai\.claude\.baseUrl is plain HTTP, so it has to be declared/
    )
  })

  test('an HTTPS endpoint on a loopback address also has to be declared', ({ assert }) => {
    // The half that a scheme-only check misses, and it is the expensive half:
    // `https://127.0.0.1:8443` passes "is it https", boots green, and is then
    // refused by the pin on every request forever as a non-retryable 400. Boot is
    // where that is cheap to notice.
    assert.throws(
      () => assertAiConfig(claudeAt('https://127.0.0.1:8443/v1')),
      /is not a public HTTPS endpoint, so it has to be declared/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(claudeAt('https://127.0.0.1:8443/v1', { origins: ['https://127.0.0.1:8443'] }))
    )
  })

  test('an HTTPS endpoint on a private address also has to be declared', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt('https://10.1.2.3:8443/v1')),
      /is not a public HTTPS endpoint, so it has to be declared/
    )
  })

  test('a loopback NAME has to be declared too, not only a loopback literal', ({ assert }) => {
    // Boot used to judge internal-ness only for address literals, so
    // `https://localhost:8443` sailed through and then answered 400 on every
    // request for the life of the process. Boot now asks the kernel's own
    // classifier, which knows `localhost` by name.
    assert.throws(() => assertAiConfig(claudeAt('https://localhost:8443/v1')), /has to be declared/)
    assert.doesNotThrow(() =>
      assertAiConfig(claudeAt('https://localhost:8443/v1', { origins: ['https://localhost:8443'] }))
    )
  })

  test('an address the pin refuses and no declaration can exempt is refused outright', ({
    assert,
  }) => {
    // The difference between the two refusals is the difference between an
    // operator adding one config line and an operator chasing a certificate for
    // an address that can never have one. Boot used to accept all of these and
    // leave the 400 for runtime.
    for (const url of [
      'https://169.254.169.254/v1',
      'https://[fe80::1]:8443/v1',
      'https://100.64.0.1:8443/v1',
      'https://224.0.0.1:8443/v1',
    ]) {
      assert.throws(
        () => assertAiConfig(claudeAt(url)),
        /cannot exempt/,
        `${url} should be refused outright, not merely undeclared`
      )
    }
  })

  test('the refusal names the origin to add and the file to add it to', ({ assert }) => {
    // The operator reading this is looking at a model server that will not start
    // talking. A refusal that only says "must be https" sends them to buy a
    // certificate for an address that cannot have one.
    try {
      assertAiConfig(claudeAt(LOCAL))
      assert.fail('expected a refusal')
    } catch (error) {
      const message = (error as Error).message
      assert.include(message, 'config.ai.selfHosted.origins')
      assert.include(message, '"http://vllm.internal:8000"')
    }
  })

  test('declared, the same plain-HTTP endpoint boots', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(claudeAt(LOCAL, { origins: [LOCAL] })))
  })

  test('declaring one origin does not license another', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt('http://other.internal:8000', { origins: [LOCAL] })),
      /is plain HTTP, so it has to be declared/
    )
  })

  test('declaring something else does not license cleartext to a public vendor', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt('http://api.vendor.example', { origins: [LOCAL] })),
      /is plain HTTP, so it has to be declared/
    )
  })

  test('and declaring the public vendor ITSELF is refused, which is the whole point', ({
    assert,
  }) => {
    // The finding this rule exists for: without it, one config line boots clean
    // and puts `Authorization: Bearer <key>` on a cleartext request across the
    // public internet. An address literal is caught right here at boot; a
    // hostname cannot be judged without DNS, so the transport refuses that one by
    // requiring the resolved address to be loopback or private. Either way a
    // declared public endpoint is unreachable, so declaring one buys nothing.
    try {
      assertAiConfig(claudeAt('http://8.8.8.8:8000/v1', { origins: ['http://8.8.8.8:8000'] }))
      assert.fail('expected a refusal')
    } catch (error) {
      const message = (error as Error).message
      assert.include(message, 'not an address on your own network')
      assert.include(message, 'A public address needs no declaration')
    }
  })

  test('cloud metadata and link-local cannot be declared', ({ assert }) => {
    // Link-local is not public, so a rule phrased as "must not be public" would
    // have handed out 169.254.169.254, which is the address every SSRF exploit is
    // aimed at.
    assert.throws(
      () =>
        assertAiConfig(
          claudeAt('http://169.254.169.254/latest', { origins: ['http://169.254.169.254'] })
        ),
      /not an address on your own network/
    )
  })

  test('an HTTPS endpoint needs no declaration and never did', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(claudeAt('https://api.vendor.example')))
  })

  test('the embedding endpoint obeys the same rule', ({ assert }) => {
    const embedding = { apiKey: 'k', baseUrl: 'http://embed.internal:9000', dimension: 8 }
    assert.throws(
      () => assertAiConfig(cfg({ embedding })),
      /config\.ai\.embedding\.baseUrl is plain HTTP, so it has to be declared/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(cfg({ embedding, selfHosted: { origins: ['http://embed.internal:9000'] } }))
    )
  })
})

test.group('security: the shape of a declaration', () => {
  test('an entry carrying a path is refused rather than quietly widened', ({ assert }) => {
    // This is the one that matters most. Matching is on the origin, so `/v1` does
    // NOT narrow the grant to that path. An operator who wrote it believes they
    // permitted one route and they permitted the host.
    try {
      assertAiConfig(claudeAt(LOCAL, { origins: [`${LOCAL}/v1`] }))
      assert.fail('expected a refusal')
    } catch (error) {
      const message = (error as Error).message
      assert.include(message, 'does not narrow the grant')
      assert.include(message, '"http://vllm.internal:8000"')
    }
  })

  test('a query or a fragment is refused for the same reason', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL, { origins: [`${LOCAL}?token=x`] })),
      /no path, query or fragment/
    )
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL, { origins: [`${LOCAL}#x`] })),
      /no path, query or fragment/
    )
  })

  test('a bare origin with a trailing slash is accepted (it is the same origin)', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(claudeAt(LOCAL, { origins: [`${LOCAL}/`] })))
  })

  test('credentials in the declaration are refused', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL, { origins: ['http://user:pw@vllm.internal:8000'] })),
      /must not carry credentials/
    )
  })

  test('a non-http scheme is refused', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL, { origins: ['file:///etc/passwd'] })),
      /must be http or https/
    )
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL, { origins: ['redis://cache.internal:6379'] })),
      /must be http or https/
    )
  })

  test('a forgotten scheme is refused, and the message shows what it parsed as', ({ assert }) => {
    // `vllm.internal:8000` is the likeliest way to get this wrong, and it is not
    // an unparseable string: Node reads it as the scheme `vllm.internal:` with
    // path `8000`. So it lands on the scheme check rather than the parse check,
    // and the message quoting the scheme back is what makes the mistake visible.
    try {
      assertAiConfig(claudeAt(LOCAL, { origins: ['vllm.internal:8000'] }))
      assert.fail('expected a refusal')
    } catch (error) {
      const message = (error as Error).message
      assert.include(message, 'must be http or https')
      assert.include(message, 'vllm.internal:')
    }
  })

  test('a baseUrl with a forgotten scheme never suggests writing the string "null"', ({
    assert,
  }) => {
    // A non-special scheme has the literal origin "null", and the first version
    // of this refusal quoted `url.origin` straight back, so it told the operator
    // to add "null" to their config. The scheme check has to come first for that
    // reason and not merely for tidiness.
    try {
      assertAiConfig(claudeAt('vllm.internal:8000'))
      assert.fail('expected a refusal')
    } catch (error) {
      const message = (error as Error).message
      assert.include(message, 'must be an http or https URL')
      assert.notInclude(message, '"null"')
    }
  })

  test('something genuinely unparseable is refused as unparseable', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL, { origins: ['not a url at all'] })),
      /not a URL/
    )
  })

  test('a duplicate is refused (it is a typo, not an emphasis)', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(claudeAt(LOCAL, { origins: [LOCAL, `${LOCAL}/`] })),
      /more than once/
    )
  })

  test('an empty list is refused: declare nothing by writing nothing', ({ assert }) => {
    assert.throws(() => assertAiConfig(claudeAt(LOCAL, { origins: [] })), /non-empty array/)
  })

  test('the list is bounded, and the bound is the reviewability argument', ({ assert }) => {
    const many = Array.from(
      { length: MAX_AI_SELF_HOSTED_ORIGINS + 1 },
      (_unused, i) => `http://vllm-${i}.internal:8000`
    )
    assert.throws(() => assertAiConfig(claudeAt(LOCAL, { origins: many })), /more than the/)
  })

  test('exactly at the bound is fine (the cap is a ceiling, not a fence)', ({ assert }) => {
    const many = Array.from(
      { length: MAX_AI_SELF_HOSTED_ORIGINS },
      (_unused, i) => `http://vllm-${i}.internal:8000`
    )
    assert.doesNotThrow(() =>
      assertAiConfig(claudeAt('http://vllm-0.internal:8000', { origins: many }))
    )
  })

  test('a non-object block is refused', ({ assert }) => {
    assert.throws(() => assertAiConfig(claudeAt(LOCAL, 'yes')), /must be an object/)
    assert.throws(() => assertAiConfig(claudeAt(LOCAL, { origins: 'nope' })), /non-empty array/)
  })
})
