import { test } from '@japa/runner'
// The I11 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the rule that telemetry carries ids, counts and outcomes, never
// prompt, completion, retrieved-document or tool-argument text.
import { auditContentFreeTelemetry } from '../../../../../scripts/check-ai-invariant-11.mjs'

const CONSTANTS = 'packages/ai/src/config/constants.ts'
const COUNTERS = 'packages/ai/src/guards/ai_metric_counters.ts'
const SPINE = 'packages/ai/src/gateway/stream_extension.ts'
const CHAT = 'packages/ai/src/gateway/ai_chat_controller.ts'

/** Every pinned file, so a fixture only exercises the rule it is about. */
function corpus(overrides: Record<string, string> = {}) {
  const base: Record<string, string> = {
    [CONSTANTS]: "export const AI_SPAN = { request: 'ai.request' } as const",
    [COUNTERS]: "const BINDINGS = { ai_requests: { family: 'ai_requests_total', labels: {} } }",
    [SPINE]: [
      "const attrs: Record<string, string> = { 'tenant.id': options.tenant.id }",
      'attrs.provider = options.provider',
      'const result = await this.#withSpan(AI_SPAN.providerCall, attrs, () => this.#run())',
    ].join('\n'),
    [CHAT]: [
      "return this.#span(AI_SPAN.request, { op: 'chat' }, () => this.#chat(ctx))",
      'await this.#span(AI_SPAN.costGate, { provider: provider.name }, () => gate())',
    ].join('\n'),
  }
  return Object.entries({ ...base, ...overrides }).map(([path, source]) => ({ path, source }))
}

test.group('architectural: I11 content-free telemetry guard', () => {
  test('the real shape passes', ({ assert }) => {
    assert.deepEqual(auditContentFreeTelemetry(corpus()), [])
  })

  test('an attribute outside the vocabulary is a violation', ({ assert }) => {
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: 'await this.#span(AI_SPAN.request, { userEmail: principal }, () => run())',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /"userEmail" is not in the I11 vocabulary/)
  })

  test('an allow-listed key holding request content is still a violation', ({ assert }) => {
    // The subtle one, and the reason values are checked as well as keys: `model` is a
    // perfectly good attribute name, and this attaches the user's prompt to it.
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]:
          'await this.#span(AI_SPAN.request, { model: body.messages[0].content }, () => run())',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /built from request or response content/)
  })

  test('a derived count of the same content is fine', ({ assert }) => {
    // `promptChars` and `fragments` are what the invariant WANTS: the shape of the
    // content without the content.
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: 'await this.#span(AI_SPAN.request, { fragments: promptChars }, () => run())',
      })
    )
    assert.deepEqual(problems, [])
  })

  test('a bag built up before the call is checked too', ({ assert }) => {
    // The spine builds its attrs first (it only has provider/model sometimes), so a
    // guard that only read object literals would have a hole exactly there.
    const problems = auditContentFreeTelemetry(
      corpus({
        [SPINE]: [
          "const attrs: Record<string, string> = { 'tenant.id': options.tenant.id }",
          'attrs.model = request.messages[0].content',
          'await this.#withSpan(AI_SPAN.providerCall, attrs, () => this.#run())',
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /built from request or response content/)
  })

  test('a computed attribute key is a violation', ({ assert }) => {
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: 'await this.#span(AI_SPAN.request, { [key]: 1 }, () => run())',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /\[computed\]/)
  })

  test('a hardcoded span name is a violation', ({ assert }) => {
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: "await this.#span('ai.request', { op: 'chat' }, () => run())",
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /hardcoded span name/)
  })

  test('an interpolated metric name is a violation', ({ assert }) => {
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: 'this.deps.emitMetric?.(tenant.id, `ai_tool_${name}`, 1)',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /interpolates one of its arguments/)
  })

  test('minting Prometheus labels outside the counters module is a violation', ({ assert }) => {
    const problems = auditContentFreeTelemetry(
      corpus({
        [SPINE]:
          "families.push({ name: 'ai_x_total', samples: [{ labels: { op: op }, value: 1 }] })",
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /mints Prometheus labels outside/)
  })

  test('a MULTI-LINE bag is read, not skipped', ({ assert }) => {
    // The hole an adversarial review found in the first version of this guard: the
    // initializer regex was line-bounded, so writing the same object across two lines
    // made the bag unreadable, and an unreadable bag was silently skipped. Every span
    // rule was off for that call, and the guard still reported OK.
    const problems = auditContentFreeTelemetry(
      corpus({
        [SPINE]: [
          'const attrs: Record<string, string> = {',
          "  'tenant.id': options.tenant.id,",
          '  model: request.messages[0].content,',
          '}',
          'await this.#withSpan(AI_SPAN.providerCall, attrs, () => this.#run())',
        ].join('\n'),
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /built from request or response content/)
  })

  test('a bag this guard cannot read at all is a violation, not a pass', ({ assert }) => {
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: 'await this.#span(AI_SPAN.request, buildAttrs(ctx, body), () => run())',
      })
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /cannot read/)
  })

  test('a forwarding adapter is exempt, and only a forwarding adapter', ({ assert }) => {
    // The route's `(name, attrs, fn) => TelemetryService.withSpan(name, attrs, fn)` and
    // the controller's own `#span` helper forward a bag they never built.
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: [
          'withSpan: (name, attrs, fn) => TelemetryService.withSpan(name, attrs, fn),',
          'return withSpan(name, attrs, fn)',
        ].join('\n'),
      })
    )
    assert.deepEqual(problems, [])
  })

  test('a template-literal span name is a violation', ({ assert }) => {
    const problems = auditContentFreeTelemetry(
      corpus({
        [CHAT]: 'await this.#span(`ai.${phase}`, { op: "chat" }, () => run())',
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /hardcoded span name/)
  })

  test('a span EVENT carries the same rules as a span attribute', ({ assert }) => {
    // A span event has exactly the disclosure surface of an attribute, so watching one
    // door and not the other would be theatre.
    const problems = auditContentFreeTelemetry(
      corpus({
        [SPINE]: 'TelemetryService.addEventOnActive("fragment", { text: fragment.data })',
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems.join('\n'), /"text" is not in the I11 vocabulary/)
  })

  test('a pinned file going missing is a violation', ({ assert }) => {
    const files = corpus().filter((file) => file.path !== COUNTERS)
    const problems = auditContentFreeTelemetry(files)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /missing\. I11 is enforced here/)
  })
})
