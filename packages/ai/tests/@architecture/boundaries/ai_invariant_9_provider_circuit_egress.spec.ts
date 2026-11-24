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
const EMBED_DIAL = 'packages/ai/src/retrieval/embed_dial.ts'
const LEDGER = 'packages/ai/src/retrieval/token_ledger.ts'
const COST_GATE = 'packages/ai/src/cost/cost_gate.ts'
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))

/**
 * A `gates` module in the shape the two real ones have after R1 (D13-I1): admit, then
 * reserve, then hand the admission to the dial module. It holds NO dial and records nothing.
 *
 * The role used to be `admits` and did all four things in one file. R1 split the dial out, and
 * the split had to reach this guard, because its prescription, "`embed_dial.ts` with role
 * `admits` while the two services lose it", makes the guard weaker in both directions: the
 * dial module cannot admit its own call without admitting after the reservation, and a module
 * with no role keeps neither the fail-open rule nor the ordering rule, both of which still
 * have a live subject in those two files.
 */
const goodGate = [
  'this.deps.circuit.admit(this.circuitKey, tenant.id)',
  'const reservation = await this.deps.quota.reserve(tenant, q, worstCase)',
  "import { dialEmbedding } from './embed_dial.js'",
  'const embedded = await dialEmbedding(ctx, request, signal, ledger)',
].join('\n')

/** The `observes` module: dial, report, then both arms, and no admission of its own. */
const goodDial = [
  'const embedded = await ctx.provider.embed(request, signal)',
  'ledger.observed(embedded)',
  "ctx.circuit.record(ctx.admission, { kind: 'success', ttfbMs: 1 })",
  "ctx.circuit.record(ctx.admission, { kind: 'failure', ttfbMs: 1, code })",
].join('\n')

/** The two declared callers of the currency settle, which rule 7 holds in both directions. */
const goodLedger = 'await this.deps.cost?.settleAndRelease(observed ?? 0)'
const goodCostGate = 'async settleAndRelease(actualInputTokens: number) {}'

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
    [RETRIEVAL]: goodGate,
    [INGESTION]: goodGate,
    [EMBED_DIAL]: goodDial,
    [LEDGER]: goodLedger,
    [COST_GATE]: goodCostGate,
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

  test('R1: a GATING module that grows a dial of its own is a violation', ({ assert }) => {
    // The case that used to be "an admission after the dial", rewritten for the split. The
    // ordering within one file stops being expressible once the dial lives elsewhere, and what
    // replaces it is stronger: a gate holding a dial at all is the violation, whatever order it
    // sits in, because the frame that knows the provider answered is the frame that reports it.
    const problems = auditEgressAdmission(
      corpus({
        [RETRIEVAL]: [
          'this.deps.circuit.admit(this.circuitKey, tenant.id)',
          'const reservation = await this.deps.quota.reserve(tenant, q, worstCase)',
          "import { dialEmbedding } from './embed_dial.js'",
          'const embedded = await this.deps.provider.embed(request, signal)',
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((p) => /a gating module holds a provider dial/.test(p)))
  })

  test('R1: a gate that cannot REACH the dial module is a violation', ({ assert }) => {
    // The direction that forbids nothing. Every rule above is silent on a gate that admits,
    // reserves and then dials nothing: the whole ceremony is paid for and no embed happens.
    const problems = auditEgressAdmission(
      corpus({
        [INGESTION]: [
          'this.deps.circuit.admit(this.circuitKey, tenant.id)',
          'const reservation = await this.deps.quota.reserve(tenant, q, worstCase)',
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((p) => /never reaches/.test(p) && /embed_dial/.test(p)))
  })

  test('R1: the DIAL module admitting its own call is a violation', ({ assert }) => {
    // Which is exactly what the invariant's own prescription would have required of it, and the
    // reason the role is `observes` and not `admits`: an admission taken here is one taken after
    // the caller already held the budget.
    const problems = auditEgressAdmission(
      corpus({
        [EMBED_DIAL]: [
          'ctx.circuit.admit(key, tenantId)',
          'const embedded = await ctx.provider.embed(request, signal)',
          'ledger.observed(embedded)',
          "ctx.circuit.record(ctx.admission, { kind: 'success', ttfbMs: 1 })",
          "ctx.circuit.record(ctx.admission, { kind: 'failure', ttfbMs: 1, code })",
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((p) => /the dial module admits its own call/.test(p)))
  })

  test('R1: a statement between the dial and the report is a violation', ({ assert }) => {
    // THE SHIPPED DEFECT, one layer up: the token count travelled from the dial's scope to its
    // caller's by convention, and the caller's `finally` read it on paths that never reached the
    // assignment. The adjacency rule is an honest weak mechanism and the guard says so; what it
    // buys is that the one movable line cannot move quietly.
    const problems = auditEgressAdmission(
      corpus({
        [EMBED_DIAL]: [
          'const embedded = await ctx.provider.embed(request, signal)',
          "ctx.circuit.record(ctx.admission, { kind: 'success', ttfbMs: 1 })",
          'ledger.observed(embedded)',
          "ctx.circuit.record(ctx.admission, { kind: 'failure', ttfbMs: 1, code })",
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((p) => /has to be/.test(p) && /ledger\.observed/.test(p)))
  })

  test('R1: the dial module losing its dial is a violation, not a silent pass', ({ assert }) => {
    const problems = auditEgressAdmission(
      corpus({
        [EMBED_DIAL]: [
          "ctx.circuit.record(ctx.admission, { kind: 'success', ttfbMs: 1 })",
          "ctx.circuit.record(ctx.admission, { kind: 'failure', ttfbMs: 1, code })",
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((p) => /holds no provider dial/.test(p)))
  })

  test('R1: a FOURTH caller of the currency settle is a violation', ({ assert }) => {
    // Rule 7. `cost?.settleAndRelease(embeddedTokens)` was written in three `finally` blocks,
    // each reading a local the dial had not written yet on the paths that mattered.
    const problems = auditEgressAdmission([
      ...corpus(),
      {
        path: 'packages/ai/src/retrieval/embedding_offload.ts',
        source: 'await cost?.settleAndRelease(embeddedTokens)',
      },
    ])
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((p) => /outside the declared set/.test(p)))
  })

  test('R1: a declared settle caller that stops calling it is a violation too', ({ assert }) => {
    const problems = auditEgressAdmission(corpus({ [LEDGER]: 'export function open() {}' }))
    assert.isAtLeast(problems.length, 1)
    assert.isTrue(problems.some((p) => /no longer calls settleAndRelease/.test(p)))
  })

  test('R1: the spine PRIVATE method of the same name is not a caller', ({ assert }) => {
    // The correction rule 7's first draft needed: `stream_extension.ts` carries its own
    // `#settleAndRelease`, which settles its hold through `money.ts`. Counting it as a caller
    // would have admitted a module that does not do this, and the reverse direction said so.
    const problems = auditEgressAdmission(
      corpus({
        [SPINE]: [
          'this.#circuit.admit(options.circuitKey, options.tenant.id)',
          'await this.#quota.reserve(options.tenant, options.quota, options.worstCase)',
          "this.#circuit.record(key, { kind: 'success', ttfbMs: 1 })",
          'await this.#settleAndRelease(run)',
        ].join('\n'),
      })
    )
    assert.deepEqual(problems, [])
  })

  test('an admission AFTER the reservation is a violation', ({ assert }) => {
    // A refused call must cost zero reserved budget, which is the only reason the gate
    // sits where it does rather than next to the dial.
    const problems = auditEgressAdmission(
      corpus({
        [INGESTION]: [
          'const reservation = await this.deps.quota.reserve(tenant, q, worstCase)',
          'this.deps.circuit.admit(this.circuitKey, tenant.id)',
          "import { dialEmbedding } from './embed_dial.js'",
        ].join('\n'),
      })
    )
    assert.isAtLeast(problems.length, 1)
    assert.match(problems[0]!, /admits AFTER quota\.reserve/)
  })

  test('a missing failure arm is a violation, because the breaker could never trip', ({
    assert,
  }) => {
    // R1 MOVED THIS CASE'S SUBJECT from the service to the dial module, which is where the
    // two arms now live. The property is unchanged: a breaker that only hears one arm either
    // never trips or never recovers.
    const problems = auditEgressAdmission(
      corpus({
        [EMBED_DIAL]: [
          'const embedded = await ctx.provider.embed(request, signal)',
          'ledger.observed(embedded)',
          "ctx.circuit.record(ctx.admission, { kind: 'success', ttfbMs: 1 })",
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
          goodGate,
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
