import { test } from '@japa/runner'
import AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import MockAIProvider from '../../../../src/testing/mock_ai_provider.js'
import { checkAIProviderConformance } from '../../../../src/testing/conformance.js'

test.group('AIProviderRegistry: map operations', () => {
  test('the first registered provider becomes active; activate switches it', ({ assert }) => {
    const registry = new AIProviderRegistry()
    const a = new MockAIProvider({ name: 'a' })
    const b = new MockAIProvider({ name: 'b' })
    registry.register(a)
    registry.register(b, { activate: true })
    assert.strictEqual(registry.active(), b)
    registry.use('a')
    assert.strictEqual(registry.active(), a)
  })

  test('active() throws with no providers; use() throws for an unknown name', ({ assert }) => {
    const registry = new AIProviderRegistry()
    assert.throws(() => registry.active(), /no active provider/)
    assert.throws(() => registry.use('nope'), /is not registered/)
  })

  test('get / has / list / clear', ({ assert }) => {
    const registry = new AIProviderRegistry()
    registry.register(new MockAIProvider({ name: 'claude' }))
    registry.register(new MockAIProvider({ name: 'deepseek' }))
    assert.isTrue(registry.has('claude'))
    assert.isUndefined(registry.get('kimi'))
    assert.deepEqual([...registry.list()], ['claude', 'deepseek'])
    registry.clear()
    assert.deepEqual([...registry.list()], [])
    assert.throws(() => registry.active(), /no active provider/)
  })
})

test.group('checkAIProviderConformance', () => {
  test('a well-formed provider has no problems', ({ assert }) => {
    assert.deepEqual(checkAIProviderConformance(new MockAIProvider()), [])
  })

  test('a non-streaming provider is flagged, in the sentence register() throws', ({ assert }) => {
    // K1 (D12-I1). THE SENTENCE IS PRODUCTIONS NOW. This checker paraphrased the streaming gate
    // ("must be true (the registry presence gate rejects otherwise)"), and a paraphrase is what
    // this rail exists to delete: `admitAIProvider` is the predicate `register()` reads, so a
    // host who fixes what the harness said is fixing what the deploy will say.
    const problems = checkAIProviderConformance(new MockAIProvider({ streaming: false }))
    assert.isAbove(problems.length, 0)
    assert.match(problems.join(' '), /does not declare capabilities\.streaming/)
  })

  test('a malformed provider is flagged on every missing piece', ({ assert }) => {
    const broken = { name: '', capabilities: { streaming: false } } as never
    const problems = checkAIProviderConformance(broken)
    const joined = problems.join(' ')
    assert.match(joined, /name must be a non-empty string/)
    assert.match(joined, /does not declare capabilities\.streaming/)
    assert.match(joined, /verifyConfig must be a function/)
    assert.match(joined, /stream must be a function/)
  })

  test('an unversioned provider CLAIMING tools is refused here as well as at registration', ({
    assert,
  }) => {
    // THE CASE THAT COULD NOT EXIST BEFORE, and it is the gap the first row of K1s table names:
    // `checkContractCompat` WARNS an absent version while `assertContractCompat` throws only on
    // `fail`, so an unversioned tool-carrying provider walked past the version gate and was
    // thrown out by `assertShape` one line later. The harness never asked, so a host passed
    // conformance and failed the deploy, which is the sentence `03-public-surface.md` says a
    // conformance checker exists to prevent.
    const provider = new MockAIProvider({ name: 'acme', tools: true })
    delete (provider as { contractVersion?: number }).contractVersion
    const problems = checkAIProviderConformance(provider)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /declares capabilities\.tools but was built against contract/)
    assert.throws(() => new AIProviderRegistry().register(provider))
  })
})
