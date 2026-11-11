import { test } from '@japa/runner'
import { createServer, type Server } from 'node:http'
import { type AddressInfo } from 'node:net'
import EmbeddingProviderRegistry from '../../../../src/services/embedding_provider_registry.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import type { AIEmbeddingConfig } from '../../../../src/config/define_config.js'

/**
 * The wire between the operator's declaration and the socket, driven end to end
 * against a real listener.
 *
 * Everything in between had unit coverage and the wire had none, which is not a
 * pedantic gap: an adversarial pass deleted one argument at a time along this
 * path and the entire 1861-test suite stayed green while a self-hosted deployment
 * silently went back to being refused by the pin. A double would have proved the
 * argument was passed. Only a socket proves the endpoint is reachable.
 *
 * The negative case is the same call with the declaration removed, in the same
 * process against the same server, so a green pair cannot be explained by
 * anything except the declaration.
 */

let server: Server
let origin: string

test.group('security: a declared origin survives the whole path to the socket', (group) => {
  group.setup(async () => {
    server = createServer((_req, res) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ data: [{ embedding: [0.1, 0.2, 0.3] }] }))
    })
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
    const { port } = server.address() as AddressInfo
    origin = `http://127.0.0.1:${port}`
  })

  group.teardown(async () => {
    await new Promise<void>((resolve, reject) =>
      server.close((err) => (err ? reject(err) : resolve()))
    )
  })

  function embeddingConfig(): AIEmbeddingConfig {
    return { apiKey: 'k', baseUrl: origin, dimension: 3 } as unknown as AIEmbeddingConfig
  }

  test('the embedding registry carries the origins all the way to the endpoint', async ({
    assert,
  }) => {
    const provider = new EmbeddingProviderRegistry().resolve(embeddingConfig(), [origin])
    const result = await provider.embed(
      { input: ['hello'], model: 'm' },
      new AbortController().signal
    )
    assert.lengthOf(result.embeddings, 1)
    assert.deepEqual([...result.embeddings[0]!], [0.1, 0.2, 0.3])
  })

  test('and without the declaration the same call is refused by the pin', async ({ assert }) => {
    const provider = new EmbeddingProviderRegistry().resolve(embeddingConfig())
    try {
      await provider.embed({ input: ['hello'], model: 'm' }, new AbortController().signal)
      assert.fail('an undeclared plain-HTTP loopback endpoint must not be reachable')
    } catch (error) {
      assert.instanceOf(error, AIException)
      assert.equal((error as AIException).aiCode, 'byok_endpoint_blocked')
    }
  })

  test('an empty declaration is the same as none', async ({ assert }) => {
    const provider = new EmbeddingProviderRegistry().resolve(embeddingConfig(), [])
    try {
      await provider.embed({ input: ['hello'], model: 'm' }, new AbortController().signal)
      assert.fail('an empty origins list must not exempt anything')
    } catch (error) {
      assert.equal((error as AIException).aiCode, 'byok_endpoint_blocked')
    }
  })

  test('a host override never inherits the deployment declaration', async ({ assert }) => {
    // Correct rather than an omission: an override is somebody else's provider
    // object, already holding whatever transport it chose. This pins the
    // intent so nobody "fixes" it later.
    const registry = new EmbeddingProviderRegistry()
    const marker = { name: 'host-override' } as never
    registry.register(marker)
    assert.strictEqual(registry.resolve(embeddingConfig(), [origin]), marker)
  })
})
