import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

/**
 * The boot wiring for `config.ai.selfHosted.origins`, guarded by reading the
 * source, because nothing can execute it.
 *
 * `registerBuiltinProviders` is a module-private function inside the plugin file
 * and it takes an `ApplicationService`, so there is no unit test that can call
 * it and no double that would prove anything if there were. An adversarial pass
 * exploited exactly that: changing `aiProviderDeps(ai.selfHosted?.origins)` to
 * `aiProviderDeps(undefined)` left every one of the package's unit tests, the
 * repo guards and the api goldens green, while every self-hosted deployment
 * silently went back to being refused by the SSRF pin at boot-configured
 * endpoints it had correctly declared.
 *
 * A source scan is the house answer to a call site nothing can drive, and this
 * one is narrow: it asserts that the deployment's declaration is what reaches the
 * provider deps, not merely that the symbol appears somewhere in the file.
 */

const PROVIDER_FILE = fileURLToPath(new URL('../../../providers/ai_provider.ts', import.meta.url))

const source = readFileSync(PROVIDER_FILE, 'utf8')

test.group('Architectural: the self-hosted declaration is wired at boot', () => {
  test('the built-in provider deps are built FROM config.ai.selfHosted', ({ assert }) => {
    // Whitespace-tolerant so a formatter cannot break the guard, but it does
    // require the config path: `aiProviderDeps(undefined)` and
    // `aiProviderDeps([])` both fail this.
    //
    // It also requires the result to land in `deps`, the binding everything
    // downstream is handed. Matching the call alone left one mutation green:
    // keep the call, bind it to something nothing reads, and point `deps` at
    // `defaultAiProviderDeps`. There is no no-unused-vars rule in this repo's
    // eslint config, so the dead binding survives lint as well as typecheck.
    const wired = /const deps[^=]*=\s*aiProviderDeps\(\s*ai\.selfHosted\s*\?\.\s*origins\s*\)/
    assert.match(
      source.replace(/\s+/g, ' '),
      wired,
      'providers/ai_provider.ts must build the built-in provider deps from ' +
        'ai.selfHosted?.origins, and `deps` must BE that value. Passing anything ' +
        'else (or nothing) leaves every declared self-hosted endpoint refused by ' +
        'the pin, and no test in this package can observe that.'
    )
  })

  test('the deps are built once and handed to every built-in provider', ({ assert }) => {
    // The failure this prevents is subtler than "forgot to wire it": building the
    // deps per provider, or for some providers and not others, gives a deployment
    // where chat reaches the local model and embeddings do not.
    const constructions = source.match(/aiProviderDeps\(/g) ?? []
    assert.lengthOf(
      constructions,
      1,
      'ai_provider.ts should construct the provider deps exactly once and share ' +
        'them, so every built-in provider dials on the same terms.'
    )
    assert.match(
      source.replace(/\s+/g, ' '),
      /buildBuiltinProvider\(\s*name\s*,\s*ai\s*,\s*deps\s*\)/,
      'the shared deps must be handed to buildBuiltinProvider'
    )
  })

  test('and every provider the builder constructs actually receives them', ({ assert }) => {
    // Asserting the call site alone was not enough, and the hole was the single
    // most likely refactor: leave `buildBuiltinProvider(name, ai, deps)` exactly
    // as it is and drop the argument inside, so the builder returns
    // `new ClaudeProvider(ai.claude)`. The parameter goes unused, nothing fails,
    // and every declared self-hosted endpoint is refused again.
    const builder = /function buildBuiltinProvider\([\s\S]*?\n}/.exec(source)?.[0] ?? ''
    assert.isNotEmpty(builder, 'buildBuiltinProvider must still exist and be findable')
    assert.isAbove(
      (builder.match(/new \w+Provider\(/g) ?? []).length,
      0,
      'the builder must construct at least one provider'
    )

    // Scoped to the whole FILE rather than to the builder, because scoping it to
    // the builder left the obvious escape open: register a fourth built-in next
    // to the builder call instead of inside it. Ollama is exactly the provider
    // that would arrive that way, and exactly the one that only ever listens on
    // http://127.0.0.1:11434.
    const flat = source.replace(/\s+/g, ' ')
    const constructed = flat.match(/new \w+Provider\(/g) ?? []
    const wired = flat.match(/new \w+Provider\(\s*[\w.?]+\s*,\s*deps\s*\)/g) ?? []

    assert.lengthOf(
      wired,
      constructed.length,
      `every provider constructed in this file must be handed the shared deps. ` +
        `Found ${constructed.length} construction(s) and ${wired.length} carrying deps. ` +
        `A provider constructed without them dials through defaultAiProviderDeps and is ` +
        `refused by the pin at an endpoint the operator correctly declared.`
    )
  })

  test('and both embedding bindings resolve WITH the declaration', ({ assert }) => {
    // The wiring lives at three unreachable call sites in this file, not one, and
    // an adversarial pass unwired the other two with every gate in the repo green:
    // replacing `resolve(embedding, aiCfg?.selfHosted?.origins)` at the
    // EmbeddingIngestionService and RetrievalService bindings left all of the
    // assertions above passing. The deployment it produces is the hardest shape
    // to diagnose there is: chat reaches the declared model server and every
    // ingest and retrieve dies `byok_endpoint_blocked`.
    const flat = source.replace(/\s+/g, ' ')
    const resolves = flat.match(/make\(EmbeddingProviderRegistry\)\)\.resolve\([^)]*\)/g) ?? []

    assert.isAtLeast(
      resolves.length,
      2,
      'expected the ingestion and retrieval bindings to both resolve an embedding ' +
        'provider; if a binding moved, move this guard with it'
    )

    const unwired = resolves.filter((call) => !/selfHosted\s*\?\.\s*origins/.test(call))
    assert.deepEqual(
      unwired,
      [],
      'every embedding provider resolved at boot must be given the deployment’s ' +
        'self-hosted declaration. Without it the RAG paths take the public pinned ' +
        `path and refuse a declared endpoint. Offending call(s): ${unwired.join(', ')}`
    )
  })

  test('the ingestion document fetch is NOT given the declaration', ({ assert }) => {
    // The one place the list must never reach: that URL comes off a request, so
    // it is the attacker-influenced destination the pin exists for. The comment
    // saying so has to stay next to the code that does it.
    assert.match(
      source.replace(/\s+/g, ' '),
      /fetch: safeFetch,/,
      'the ingestion service must receive the bare pinned safeFetch'
    )
    assert.notMatch(
      source.replace(/\s+/g, ' '),
      /fetch: safeFetch, [^}]*allowedOrigins/,
      'the ingestion document fetch must never carry the self-hosted origins'
    )
  })

  test('the guard is not inert: it is reading the file it thinks it is', ({ assert }) => {
    // Every scan in this repo carries one of these, because a guard pointed at a
    // moved or renamed file reports green forever.
    assert.isAbove(source.length, 1000, 'ai_provider.ts should not be nearly empty')
    assert.include(source, 'registerBuiltinProviders', 'the scanned file must still be the plugin')
  })
})
