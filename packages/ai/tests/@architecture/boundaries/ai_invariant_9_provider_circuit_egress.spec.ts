import { test } from '@japa/runner'
// The I9 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the rule that every LLM and embedding egress is admitted by the
// provider-health circuit and reports exactly one outcome to it.
import { auditEgressAdmission } from '../../../../../scripts/check-ai-invariant-9.mjs'

const CIRCUIT = 'packages/ai/src/services/provider_circuit.ts'
const SPINE = 'packages/ai/src/gateway/stream_extension.ts'
const CHAT = 'packages/ai/src/gateway/ai_chat_controller.ts'
const EXTRACT = 'packages/ai/src/gateway/ai_extract_controller.ts'
const TOOL_LOOP = 'packages/ai/src/gateway/tool_loop.ts'
const RETRIEVAL = 'packages/ai/src/services/retrieval_service.ts'
const INGESTION = 'packages/ai/src/services/embedding_ingestion_service.ts'

/** An `admits` module in the shape the real ones have: gate, then dial, then both arms. */
const goodAdmitter = [
  'this.deps.circuit.admit(this.circuitKey, tenant.id)',
  'const reservation = await this.deps.quota.reserve(tenant, q, worstCase)',
  'const embedded = await this.deps.provider.embed(request, signal)',
  "this.deps.circuit.record(this.circuitKey, { kind: 'success', ttfbMs: 1 })",
  "this.deps.circuit.record(this.circuitKey, { kind: 'failure', ttfbMs: 1, code })",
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

  test('a moved egress module fails loudly rather than silently passing', ({ assert }) => {
    // A scan that finds nothing and reports OK is worse than no scan at all.
    const problems = auditEgressAdmission(corpus().filter((file) => file.path !== RETRIEVAL))
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /missing/)
  })
})
