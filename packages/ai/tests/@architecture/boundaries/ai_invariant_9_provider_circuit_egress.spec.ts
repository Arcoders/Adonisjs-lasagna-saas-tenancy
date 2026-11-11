import { test } from '@japa/runner'
import { execSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
// The I9 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the rule that every LLM and embedding egress is admitted by the
// provider-health circuit and reports exactly one outcome to it.
import {
  auditEgressAdmission,
  auditedCorpus,
  selectAuditedPaths,
} from '../../../../../scripts/check-ai-invariant-9.mjs'

const CIRCUIT = 'packages/ai/src/egress/provider_circuit.ts'
const SPINE = 'packages/ai/src/stream/stream_extension.ts'
const CHAT = 'packages/ai/src/chat/ai_chat_controller.ts'
const EXTRACT = 'packages/ai/src/extraction/ai_extract_controller.ts'
const TOOL_LOOP = 'packages/ai/src/tools/tool_loop.ts'
const RETRIEVAL = 'packages/ai/src/retrieval/retrieval_service.ts'
const INGESTION = 'packages/ai/src/retrieval/embedding_ingestion_service.ts'
const ENDPOINT_CHECK = 'packages/ai/src/diagnostics/ai_endpoint_check.ts'
const PLUGIN = 'packages/ai/src/boot/ai_provider.ts'
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))

/** An `admits` module in the shape the real ones have: gate, then dial, then both arms. */
const goodAdmitter = [
  'this.deps.circuit.admit(this.circuitKey, tenant.id)',
  'const reservation = await this.deps.quota.reserve(tenant, q, worstCase)',
  'const embedded = await this.deps.provider.embed(request, signal)',
  "this.deps.circuit.record(this.circuitKey, { kind: 'success', ttfbMs: 1 })",
  "this.deps.circuit.record(this.circuitKey, { kind: 'failure', ttfbMs: 1, code })",
].join('\n')

/**
 * The `diagnostic` shape: dials the probe, is bounded by a raced deadline, and neither
 * admits nor reserves. The absences are the rule, so they are what the fixture proves.
 */
const goodProbe = [
  'if (ctx?.allowNetworkProbes !== true) return [notProbed]',
  'const probe = provider.probe',
  "return await raceDeadline(async () => probe.call(provider, signal), signal, 'ai probe')",
].join('\n')

/** Every pinned file, so a fixture only exercises the rule it is about. */
function corpus(overrides: Record<string, string> = {}) {
  const base: Record<string, string> = {
    [CIRCUIT]: 'export default class ProviderCircuit {}',
    [SPINE]: [
      'this.#circuit.admit(options.circuitKey, options.tenant.id)',
      'await this.#quota.reserve(options.tenant, options.quota, options.worstCase)',
      "this.#circuit.record(key, { kind: 'success', ttfbMs: 1 })",
    ].join('\n'),
    [CHAT]: 'const circuitKey = circuitKeyFor(provider)\nprovider.stream(request, signal)',
    // A second delegating module, so the circuitKey rule is exercised as the rule it
    // is (every delegate) rather than as a check on one named file.
    [EXTRACT]: 'circuitKey: { provider: p.name }\nselection.provider.stream(request, signal)',
    [TOOL_LOOP]: 'for await (const f of deps.provider.stream(request, signal)) {}',
    [RETRIEVAL]: goodAdmitter,
    [INGESTION]: goodAdmitter,
    [ENDPOINT_CHECK]: goodProbe,
    // Not an egress module. It is here because it is where a boot-time probe would go,
    // and for most of this guard's life the corpus could not see it at all.
    [PLUGIN]: 'doctor.register(aiEndpointCheck({ getAiConfig, getProviders }))',
  }
  return Object.entries({ ...base, ...overrides }).map(([path, source]) => ({ path, source }))
}

test.group('architectural: I9 provider-circuit egress guard', () => {
  test('the real shape passes', ({ assert }) => {
    assert.deepEqual(auditEgressAdmission(corpus()), [])
  })

  test('a NEW module that dials a provider is an I9 violation', ({ assert }) => {
    // The whole point of the closed set: someone adds a second retrieval path next year
    // and the breaker silently stops covering all egress.
    const problems = auditEgressAdmission([
      ...corpus(),
      {
        path: 'packages/ai/src/services/summariser.ts',
        source: 'const out = await this.deps.provider.stream(request, signal)',
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /outside the closed egress set/)
  })

  test('an admission AFTER the dial is a violation', ({ assert }) => {
    const problems = auditEgressAdmission(
      corpus({
        [RETRIEVAL]: [
          'const embedded = await this.deps.provider.embed(request, signal)',
          'this.deps.circuit.admit(this.circuitKey, tenant.id)',
          "this.deps.circuit.record(k, { kind: 'success', ttfbMs: 1 })",
          "this.deps.circuit.record(k, { kind: 'failure', ttfbMs: 1, code })",
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /admits AFTER the provider dial/)
  })

  test('an admission AFTER the reservation is a violation', ({ assert }) => {
    // A refused call must cost zero reserved budget, which is the only reason the gate
    // sits where it does rather than next to the dial.
    const problems = auditEgressAdmission(
      corpus({
        [INGESTION]: [
          'const reservation = await this.deps.quota.reserve(tenant, q, worstCase)',
          'this.deps.circuit.admit(this.circuitKey, tenant.id)',
          'const embedded = await this.deps.provider.embed(request, signal)',
          "this.deps.circuit.record(k, { kind: 'success', ttfbMs: 1 })",
          "this.deps.circuit.record(k, { kind: 'failure', ttfbMs: 1, code })",
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /admits AFTER quota\.reserve/)
  })

  test('a missing failure arm is a violation, because the breaker could never trip', ({
    assert,
  }) => {
    const problems = auditEgressAdmission(
      corpus({
        [RETRIEVAL]: [
          'this.deps.circuit.admit(this.circuitKey, tenant.id)',
          'const embedded = await this.deps.provider.embed(request, signal)',
          "this.deps.circuit.record(k, { kind: 'success', ttfbMs: 1 })",
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /records no failure outcome/)
  })

  test('an optional circuit is a violation, because absence would mean permission', ({
    assert,
  }) => {
    const problems = auditEgressAdmission(
      corpus({
        [SPINE]: [
          'if (this.#circuit) {',
          '  this.#circuit.admit(options.circuitKey, options.tenant.id)',
          '}',
          'await this.#quota.reserve(t, q, w)',
          "this.#circuit.record(key, { kind: 'success', ttfbMs: 1 })",
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /admitted conditionally/)
  })

  test('the tool loop recording its own rounds is a violation', ({ assert }) => {
    // One observation per LOGICAL call. A five-round loop that recorded per round would
    // multiply one request's verdict by its round count.
    const problems = auditEgressAdmission(
      corpus({
        [TOOL_LOOP]: [
          'for await (const f of deps.provider.stream(request, signal)) {}',
          "deps.circuit.record(key, { kind: 'success', ttfbMs: 1 })",
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /must not.*admit or record/s)
  })

  test('a credential fingerprint on a telemetry line is a violation', ({ assert }) => {
    const problems = auditEgressAdmission(
      corpus({
        [CIRCUIT]: 'emitAiGuardEvent(id, { metadata: { key: key.keyFingerprint } })',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /credential fingerprint on a telemetry line/)
  })

  test('a comment describing a dial does not count as one', ({ assert }) => {
    const problems = auditEgressAdmission([
      ...corpus(),
      {
        path: 'packages/ai/src/services/notes.ts',
        source: '// this module explains how provider.stream(request, signal) is reached',
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a reachability probe in a REAL request-path module is a violation', ({ assert }) => {
    // The fixture is the chat controller on purpose. An earlier version of this test
    // used an invented path, which has no role, and the rule it was proving only
    // fired BECAUSE the path had no role: every module that actually holds a
    // provider was exempt, which is every module somebody would add a probe to.
    const problems = auditEgressAdmission(
      corpus({
        [CHAT]: [
          'const circuitKey = circuitKeyFor(provider)',
          'const up = await provider.probe(signal)',
          'provider.stream(request, signal)',
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /reachability probe outside the closed egress set/)
  })

  test('and the receiver does not have to be called `provider`', ({ assert }) => {
    // The shape a refactor produces: resolve it from the registry into a local.
    const problems = auditEgressAdmission(
      corpus({
        [RETRIEVAL]: [
          goodAdmitter,
          'const candidate = registry.get(name)',
          'await candidate.probe(signal)',
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /reachability probe outside the closed egress set/)
  })

  test('a probe in a module with no role at all is a violation too', ({ assert }) => {
    // A probe generates no token, which is what makes it tempting on a request path.
    // There it is one unmetered, un-breakered dial at the vendor per inbound request.
    const problems = auditEgressAdmission([
      ...corpus(),
      {
        path: 'packages/ai/src/gateway/ai_chat_controller_v2.ts',
        source: 'const up = await provider.probe(signal)',
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /reachability probe outside the closed egress set/)
  })

  test('a diagnostic probe that admits through the circuit is a violation', ({ assert }) => {
    // The inversion worth naming: an open circuit would suppress the report that
    // explains why it is open.
    const problems = auditEgressAdmission(
      corpus({
        [ENDPOINT_CHECK]: [
          'if (ctx?.allowNetworkProbes !== true) return [notProbed]',
          'this.deps.circuit.admit(key, tenant.id)',
          'const probe = provider.probe',
          "await raceDeadline(async () => probe.call(provider, signal), signal, 'p')",
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /must not be admitted by the circuit/)
  })

  test('a diagnostic probe that reserves quota is a violation', ({ assert }) => {
    const problems = auditEgressAdmission(
      corpus({
        [ENDPOINT_CHECK]: [
          'if (ctx?.allowNetworkProbes !== true) return [notProbed]',
          'await this.deps.quota.reserve(tenant, q, worstCase)',
          'const probe = provider.probe',
          "await raceDeadline(async () => probe.call(provider, signal), signal, 'p')",
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /must not reserve quota/)
  })

  test('a diagnostic probe that does not consult the run grant is a violation', ({ assert }) => {
    // The check registry is also an HTTP surface: `GET /health/report` runs every
    // registered check on every request. Without the grant, one poll from a
    // monitoring system becomes one dial per provider, forever, and the breaker is
    // deliberately not in front of a probe.
    const problems = auditEgressAdmission(
      corpus({
        [ENDPOINT_CHECK]: [
          'const probe = provider.probe',
          "await raceDeadline(async () => probe.call(provider, signal), signal, 'p')",
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /must consult ctx\.allowNetworkProbes/)
  })

  test('a diagnostic probe with no raced deadline is a violation', ({ assert }) => {
    // Handing a provider an AbortSignal asks it to stop. A host provider that ignores
    // it would hold the doctor open for as long as it liked.
    const problems = auditEgressAdmission(
      corpus({
        [ENDPOINT_CHECK]: [
          'if (ctx?.allowNetworkProbes !== true) return [notProbed]',
          'const probe = provider.probe',
          'await probe.call(provider, signal)',
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /must be bounded by raceDeadline/)
  })

  test('a moved egress module fails loudly rather than silently passing', ({ assert }) => {
    // A scan that finds nothing and reports OK is worse than no scan at all.
    const problems = auditEgressAdmission(corpus().filter((file) => file.path !== RETRIEVAL))
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /missing/)
  })

  test('a boot-time probe in the plugin file is a violation', ({ assert }) => {
    // The shape this rule exists for, and the one the corpus used to be blind to: a
    // probe at boot takes the application down for as long as a model server takes to
    // come back, which for a box loading weights is minutes. It is also the most
    // natural-looking place to put one.
    const problems = auditEgressAdmission(
      corpus({
        [PLUGIN]: 'const health = await registry.get(name).probe(signal)',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /reachability probe outside the closed egress set/)
  })
})

/**
 * The corpus, which is the half of this guard a pure auditor cannot see.
 *
 * Every rule above has been green for as long as it has existed, and twice that meant
 * nothing: the first glob dropped every file directly under `src/`, and the fix for that
 * still named `src` and so could not see the plugin's own boot hook. Both times the rules
 * were right and were reading the wrong files. So the file selection is its own function
 * with its own tests.
 */
test.group('architectural: I9 reads what the package ships', () => {
  test('the plugin boot hook is in the corpus, though it lives outside src/', ({ assert }) => {
    assert.include(selectAuditedPaths(['packages/ai/src/boot/ai_provider.ts']), PLUGIN)
  })

  test('so is every file directly under src/, which the original glob dropped', ({ assert }) => {
    // `packages/ai/src/**\/*.ts` needs depth >= 2. routes.ts is where a warmup route
    // would go and validate_config.ts is where a boot-time probe would go.
    assert.deepEqual(
      selectAuditedPaths([
        'packages/ai/src/boot/routes.ts',
        'packages/ai/src/config/validate_config.ts',
        'packages/ai/src/tools/tool_loop.ts',
      ]),
      [
        'packages/ai/src/boot/routes.ts',
        'packages/ai/src/config/validate_config.ts',
        'packages/ai/src/tools/tool_loop.ts',
      ]
    )
  })

  test('and anything else the package ships, including a directory added later', ({ assert }) => {
    assert.deepEqual(
      selectAuditedPaths(['packages/ai/configure.ts', 'packages/ai/something_new/warmup.ts']),
      ['packages/ai/configure.ts', 'packages/ai/something_new/warmup.ts']
    )
  })

  test('the REAL corpus reaches the files the historical bugs dropped', ({ assert }) => {
    // The half that matters and that the tests above cannot see: the pathspec handed
    // to git. Both historical bugs lived THERE, not in the filter, so driving the
    // filter with hand-written arrays would have passed on both occasions. Narrowing
    // the pathspec back to `packages/ai/src/**\/*.ts`, or to `src` plus the plugin
    // file, has to fail something, and this is the something.
    const scanned = new Set(auditedCorpus())

    for (const expected of [
      'packages/ai/src/boot/routes.ts', // depth 1 under src: the first bug dropped it
      'packages/ai/src/config/validate_config.ts', // where a boot-time probe would go
      'packages/ai/src/boot/ai_provider.ts', // outside src: the second bug dropped it
      'packages/ai/configure.ts', // outside src and outside providers
    ]) {
      assert.isTrue(scanned.has(expected), `${expected} is missing from the scanned corpus`)
    }
  })

  test('and the real corpus is the whole shipped package, not a subset of it', ({ assert }) => {
    // A count, so a narrowing that happens to keep the four files above still fails.
    // Derived from git rather than hardcoded: a hardcoded number would go stale on
    // the next file and get "fixed" by lowering it.
    const shipped = execSync('git ls-files packages/ai', { cwd: REPO_ROOT })
      .toString('utf8')
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.endsWith('.ts'))
      .filter((line) => !line.startsWith('packages/ai/tests/'))
      .filter((line) => !line.startsWith('packages/ai/bin/'))

    assert.equal(auditedCorpus().length, shipped.length)
    assert.isAtLeast(shipped.length, 100, 'the derivation itself must not be reading nothing')
  })

  test('the harness directories are the only exceptions, and non-TS is not code', ({ assert }) => {
    assert.deepEqual(
      selectAuditedPaths([
        'packages/ai/tests/@guarantees/behavior/unit/behavior_probe.spec.ts',
        'packages/ai/bin/test.ts',
        'packages/ai/README.md',
        'packages/ai/package.json',
        '',
      ]),
      []
    )
  })
})
