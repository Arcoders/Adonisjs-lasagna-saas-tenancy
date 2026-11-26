import { test } from '@japa/runner'
import { assertAiConfig } from '../../../../src/config/validate_config.js'
import { EXTRACT_REVIEW_CONTRACT_VERSION } from '../../../../src/config/review_rule.js'
import {
  AI_IDEMPOTENCY_MAX_BYTES,
  AI_HOLD_ENVELOPE_HEADROOM_BYTES,
  AI_HOLD_ENVELOPE_BYTES_PER_CHAR,
  DEFAULT_AI_STREAM_TIMEOUT_MS,
  MAX_AI_MAX_EXTRACT_CHARS,
  MAX_AI_TIMEOUT_MS,
} from '../../../../src/config/constants.js'
import { resolveStreamTimeoutMs } from '../../../../src/config/stream_timeout.js'
import { defineAiConfig, type AiConfig } from '../../../../src/config/define_config.js'

/** A minimal, valid config: only claude allow-listed with its block present. */
function validClaudeOnly(): AiConfig {
  return {
    allowedProviders: ['claude'],
    defaultProvider: 'claude',
    claude: { apiKey: 'sk-test', defaultModel: 'claude-opus-4-8' },
  }
}

test.group('assertAiConfig', () => {
  test('undefined block passes (optional)', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(undefined))
    assert.doesNotThrow(() => assertAiConfig(null as unknown as AiConfig))
  })

  test('a valid single-provider config passes', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(validClaudeOnly()))
  })

  test('a valid multi-provider config with tunables passes', ({ assert }) => {
    const cfg = defineAiConfig({
      allowedProviders: ['claude', 'deepseek', 'kimi'],
      defaultProvider: 'deepseek',
      claude: { apiKey: 'k', defaultModel: 'claude-opus-4-8', apiVersion: '2023-06-01' },
      deepseek: {
        apiKey: 'k',
        defaultModel: 'deepseek-chat',
        baseUrl: 'https://api.deepseek.com',
        allowedModels: ['deepseek-chat'],
      },
      kimi: { apiKey: 'k', defaultModel: 'kimi-latest' },
      heartbeatMs: 15000,
      timeoutMs: 60000,
      maxTokens: 4096,
    })
    assert.doesNotThrow(() => assertAiConfig(cfg))
  })

  test('rejects a non-object block', ({ assert }) => {
    assert.throws(
      () => assertAiConfig('nope' as unknown as AiConfig),
      /config\.ai must be an object/
    )
  })

  test('rejects a missing or empty allow-list (default-deny)', ({ assert }) => {
    assert.throws(
      () => assertAiConfig({} as AiConfig),
      /allowedProviders must be a non-empty array/
    )
    assert.throws(
      () => assertAiConfig({ allowedProviders: [] }),
      /allowedProviders must be a non-empty array/
    )
  })

  test('rejects a non-string allow-list entry', ({ assert }) => {
    assert.throws(
      () => assertAiConfig({ allowedProviders: [123 as unknown as string] }),
      /allowedProviders entries must be non-empty strings/
    )
  })

  test('rejects a default provider outside the allow-list', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['deepseek'],
          defaultProvider: 'claude',
          deepseek: { apiKey: 'k', defaultModel: 'deepseek-chat' },
        }),
      /defaultProvider "claude" is not in allowedProviders/
    )
  })

  test('the effective default (claude) must itself be allow-listed', ({ assert }) => {
    // defaultProvider omitted => 'claude', but only deepseek is allow-listed.
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['deepseek'],
          deepseek: { apiKey: 'k', defaultModel: 'deepseek-chat' },
        }),
      /defaultProvider "claude" is not in allowedProviders/
    )
  })

  test('rejects an allow-listed built-in with a missing block', ({ assert }) => {
    assert.throws(
      () => assertAiConfig({ allowedProviders: ['claude'], defaultProvider: 'claude' }),
      /provider "claude" is allow-listed but config\.ai\.claude is missing/
    )
  })

  test('rejects a provider block missing the apiKey', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['claude'],
          claude: { apiKey: '', defaultModel: 'claude-opus-4-8' },
        }),
      /config\.ai\.claude\.apiKey must be a non-empty string/
    )
  })

  test('rejects a present-but-empty defaultModel, allows an omitted one', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['claude'],
          claude: { apiKey: 'k', defaultModel: '' },
        }),
      /config\.ai\.claude\.defaultModel, when set, must be a non-empty string/
    )
    // Omitted defaultModel is fine: the provider falls back to its built-in default.
    assert.doesNotThrow(() =>
      assertAiConfig({ allowedProviders: ['claude'], claude: { apiKey: 'k' } })
    )
  })

  test('rejects a non-https baseUrl and an unparseable baseUrl', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['deepseek'],
          defaultProvider: 'deepseek',
          deepseek: {
            apiKey: 'k',
            defaultModel: 'deepseek-chat',
            baseUrl: 'http://api.deepseek.com',
          },
        }),
      // Still refused; the refusal now names the fix. An undeclared plain-HTTP
      // endpoint has to be declared in config.ai.selfHosted.origins or served
      // over HTTPS, and the message says which.
      /baseUrl is plain HTTP, so it has to be declared/
    )
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['deepseek'],
          defaultProvider: 'deepseek',
          deepseek: { apiKey: 'k', defaultModel: 'deepseek-chat', baseUrl: 'not a url' },
        }),
      /baseUrl is not a valid URL/
    )
  })

  test('rejects a non-string allowedModels list', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['claude'],
          claude: {
            apiKey: 'k',
            defaultModel: 'claude-opus-4-8',
            allowedModels: [1 as unknown as string],
          },
        }),
      /allowedModels must be an array of strings/
    )
  })

  test('rejects a non-string apiVersion', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig({
          allowedProviders: ['claude'],
          claude: {
            apiKey: 'k',
            defaultModel: 'claude-opus-4-8',
            apiVersion: 1 as unknown as string,
          },
        }),
      /apiVersion must be a string/
    )
  })

  test('rejects non-positive-integer tunables', ({ assert }) => {
    const knobs = [
      'heartbeatMs',
      'timeoutMs',
      'maxTokens',
      'idempotencyTtlMs',
      'maxPromptChars',
    ] as const
    for (const knob of knobs) {
      assert.throws(
        () => assertAiConfig({ ...validClaudeOnly(), [knob]: 0 }),
        new RegExp(`config\\.ai\\.${knob} must be a positive integer`)
      )
      assert.throws(
        () => assertAiConfig({ ...validClaudeOnly(), [knob]: 1.5 }),
        new RegExp(`config\\.ai\\.${knob} must be a positive integer`)
      )
    }
  })

  test('accepts the gateway hooks and gate acknowledgement when well-typed', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig({
        ...validClaudeOnly(),
        authorizeAIAccess: async () => true,
        acknowledgeNoMembershipGate: false,
        resolvePrincipal: () => 'user-1',
        idempotencyTtlMs: 60000,
        maxPromptChars: 32000,
      })
    )
  })

  test('rejects mistyped gateway hooks and acknowledgement', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig({
          ...validClaudeOnly(),
          authorizeAIAccess: true,
        } as unknown as AiConfig),
      /authorizeAIAccess, when set, must be a host seam/
    )
    assert.throws(
      () =>
        assertAiConfig({
          ...validClaudeOnly(),
          acknowledgeNoMembershipGate: 'yes' as unknown as boolean,
        }),
      /acknowledgeNoMembershipGate, when set, must be a boolean/
    )
    assert.throws(
      () =>
        assertAiConfig({
          ...validClaudeOnly(),
          resolvePrincipal: 'user-1',
        } as unknown as AiConfig),
      /resolvePrincipal, when set, must be a function/
    )
  })

  test('a custom (non-built-in) allow-listed provider needs no built-in block', ({ assert }) => {
    // A host-registered BYOK provider is validated by its own registration, not
    // by assertAiConfig, so allow-listing it without a claude/deepseek/kimi block
    // is fine as long as the default resolves.
    assert.doesNotThrow(() =>
      assertAiConfig({
        allowedProviders: ['my-byok', 'claude'],
        defaultProvider: 'my-byok',
        claude: { apiKey: 'k', defaultModel: 'claude-opus-4-8' },
      })
    )
  })
})

test.group('assertAiConfig: the embedding block', () => {
  const withEmbedding = (embedding: Record<string, unknown>): AiConfig =>
    ({ ...validClaudeOnly(), embedding }) as unknown as AiConfig

  /**
   * REWRITTEN BY B2 (D10-I2) AND Q3 (D5-I3), AND IT ASSERTED AN EIGHT-FOLD UNDER-RESERVATION AS A
   * VALID CONFIG.
   *
   * It wrote `maxEmbeddingTokens: 256` against the default `maxChunkChars` of 8000 and a divisor
   * of 4, which imply 2000, and asserted the config boots. It does not any more. The case did not
   * merely miss its defect: a token hold below what the character bound implies under-reserves,
   * and because `QuotaService.settle` clamps a settle to its reservation the excess stops being
   * RECORDED rather than being refused, so the budget reads healthy while it is being spent. With
   * the old number in place the repair reads as a regression, which is why `19-execution.md`
   * section 5 wants the move written out rather than folded into a diff.
   *
   * 2000 is the figure the relation derives, so the case now writes the number a host would be
   * told to write, and the one below it is the refusal.
   */
  test('a valid embedding block passes, with a token hold its chunk bound implies', ({
    assert,
  }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withEmbedding({
          apiKey: 'sk-embed',
          baseUrl: 'https://api.openai.com/v1',
          defaultModel: 'text-embedding-3-small',
          dimension: 1536,
          maxEmbeddingTokens: 2000,
        })
      )
    )
  })

  test('a token hold below what the chunk bound implies is refused, with both numbers', ({
    assert,
  }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withEmbedding({
            apiKey: 'sk-embed',
            baseUrl: 'https://api.openai.com/v1',
            maxEmbeddingTokens: 256,
          })
        ),
      /maxEmbeddingTokens resolves to 256 and .* imply 2000/
    )
  })

  test('and the pair is read on RESOLVED values, so a smaller chunk bound admits 256', ({
    assert,
  }) => {
    // The half that says the relation is a relation and not a second ceiling on one field: 256
    // tokens is right for a 1024-character chunk and wrong for an 8000-character one, and the
    // only way to know which is to resolve both.
    assert.doesNotThrow(() =>
      assertAiConfig(
        withEmbedding({
          apiKey: 'sk-embed',
          baseUrl: 'https://api.openai.com/v1',
          maxChunkChars: 1024,
          maxEmbeddingTokens: 256,
        })
      )
    )
  })

  test('an omitted embedding block still passes', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(validClaudeOnly()))
  })

  test('requires an apiKey and a baseUrl', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withEmbedding({ baseUrl: 'https://api.openai.com/v1' })),
      /config\.ai\.embedding\.apiKey must be a non-empty string/
    )
    assert.throws(
      () => assertAiConfig(withEmbedding({ apiKey: 'k' })),
      /config\.ai\.embedding\.baseUrl is required/
    )
  })

  test('rejects a non-https baseUrl', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withEmbedding({ apiKey: 'k', baseUrl: 'http://api.openai.com/v1' })),
      /config\.ai\.embedding\.baseUrl is plain HTTP, so it has to be declared/
    )
  })

  test('rejects a dimension outside pgvector 1..2000', ({ assert }) => {
    for (const dimension of [0, 2001, 1.5]) {
      assert.throws(
        () =>
          assertAiConfig(
            withEmbedding({ apiKey: 'k', baseUrl: 'https://x.example.com', dimension })
          ),
        /dimension must be a positive integer <= 2000/
      )
    }
    assert.doesNotThrow(() =>
      assertAiConfig(
        withEmbedding({ apiKey: 'k', baseUrl: 'https://x.example.com', dimension: 2000 })
      )
    )
  })

  test('rejects a mistyped authorizeIngestion hook', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withEmbedding({
            apiKey: 'k',
            baseUrl: 'https://x.example.com',
            authorizeIngestion: 'yes',
          })
        ),
      /authorizeIngestion, when set, must be a host seam/
    )
  })

  test('accepts the content-at-rest flags when boolean', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withEmbedding({
          apiKey: 'k',
          baseUrl: 'https://x.example.com',
          encryptContent: true,
          encryptMetadata: false,
        })
      )
    )
  })

  test('rejects non-boolean content-at-rest flags', ({ assert }) => {
    assert.throws(
      () =>
        assertAiConfig(
          withEmbedding({ apiKey: 'k', baseUrl: 'https://x.example.com', encryptContent: 'yes' })
        ),
      /config\.ai\.embedding\.encryptContent, when set, must be a boolean/
    )
    assert.throws(
      () =>
        assertAiConfig(
          withEmbedding({ apiKey: 'k', baseUrl: 'https://x.example.com', encryptMetadata: 1 })
        ),
      /config\.ai\.embedding\.encryptMetadata, when set, must be a boolean/
    )
  })
})

test.group('assertAiConfig: the memory block (encryption mode)', () => {
  const withMemory = (memory: Record<string, unknown>): AiConfig =>
    ({ ...validClaudeOnly(), memory }) as unknown as AiConfig

  test('accepts both encryption modes and an omitted one (default app-key)', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withMemory({})))
    assert.doesNotThrow(() => assertAiConfig(withMemory({ encryption: 'app-key' })))
    assert.doesNotThrow(() => assertAiConfig(withMemory({ encryption: 'tenant-dek' })))
  })

  test('rejects an encryption mode outside the validated union', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withMemory({ encryption: 'kms' })),
      /config\.ai\.memory\.encryption, when set, must be one of app-key \| tenant-dek/
    )
  })

  test('still validates the existing memory bounds', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withMemory({ maxTurns: 0 })),
      /config\.ai\.memory\.maxTurns must be a positive integer/
    )
  })
})

test.group('assertAiConfig: the tools block', () => {
  const readTool = (over: Record<string, unknown> = {}) => ({
    name: 'count_bookings',
    description: 'count bookings by status',
    inputSchema: { type: 'object', properties: {} },
    handler: async () => ({ count: 0 }),
    ...over,
  })
  const withTools = (tools: Record<string, unknown>): AiConfig =>
    ({ ...validClaudeOnly(), tools }) as unknown as AiConfig

  test('a valid tools block (registry + hooks + bounds) passes', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withTools({
          registry: [readTool()],
          resolveTools: async () => [readTool({ name: 'other' })],
          authorizeTool: () => ({ kind: 'allow' }),
          acknowledgeUnauthorizedTools: false,
          actionTools: { enabled: false },
          maxRounds: 4,
          toolTimeoutMs: 5000,
          maxConcurrentPerTenant: 8,
          surfaceToolArgs: true,
        })
      )
    )
  })

  test('an omitted tools block passes', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(validClaudeOnly()))
  })

  test('rejects a non-object tools block', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withTools('nope' as unknown as Record<string, unknown>)),
      /config\.ai\.tools, when set, must be an object/
    )
  })

  test('rejects mistyped hooks and flags', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withTools({ resolveTools: 'x' })),
      /resolveTools, when set, must be a function/
    )
    assert.throws(
      () => assertAiConfig(withTools({ authorizeTool: 1 })),
      /authorizeTool, when set, must be a function/
    )
    assert.throws(
      () => assertAiConfig(withTools({ acknowledgeUnauthorizedTools: 'yes' })),
      /acknowledgeUnauthorizedTools, when set, must be a boolean/
    )
    assert.throws(
      () => assertAiConfig(withTools({ surfaceToolArgs: 1 })),
      /surfaceToolArgs, when set, must be a boolean/
    )
    assert.throws(
      () => assertAiConfig(withTools({ actionTools: true })),
      /actionTools, when set, must be an object/
    )
    assert.throws(
      () => assertAiConfig(withTools({ actionTools: { enabled: 'on' } })),
      /actionTools\.enabled, when set, must be a boolean/
    )
  })

  test('rejects a non-array registry and a malformed tool entry', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withTools({ registry: {} })),
      /registry, when set, must be an array/
    )
    assert.throws(
      () => assertAiConfig(withTools({ registry: [readTool({ name: '' })] })),
      /\.name must be a non-empty string/
    )
    assert.throws(
      () => assertAiConfig(withTools({ registry: [readTool({ description: '' })] })),
      /\.description must be a non-empty string/
    )
    assert.throws(
      () => assertAiConfig(withTools({ registry: [readTool({ inputSchema: [] })] })),
      /\.inputSchema must be an object/
    )
    assert.throws(
      () => assertAiConfig(withTools({ registry: [readTool({ handler: 'nope' })] })),
      /\.handler must be a function/
    )
    assert.throws(
      () => assertAiConfig(withTools({ registry: [readTool({ mode: 'write' })] })),
      /\.mode, when set, must be 'read' or 'action'/
    )
    assert.throws(
      () => assertAiConfig(withTools({ registry: [readTool({ parseInput: 3 })] })),
      /\.parseInput, when set, must be a function/
    )
    // New at D4-I2, and neither checker looked at this field before: a non-function
    // summarizeArgs on an action tool was the one malformation that reached the human
    // confirmation path, where the gate then refused per call instead of at boot.
    assert.throws(
      () => assertAiConfig(withTools({ registry: [readTool({ summarizeArgs: 'do it' })] })),
      /\.summarizeArgs, when set, must be a function/
    )
  })

  test('rejects a bound above its ceiling or non-integer', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withTools({ maxRounds: 9 })),
      /tools\.maxRounds must be a positive integer <= 8/
    )
    assert.throws(
      () => assertAiConfig(withTools({ maxToolsPerRound: 9 })),
      /tools\.maxToolsPerRound must be a positive integer <= 8/
    )
    assert.throws(
      () => assertAiConfig(withTools({ maxToolCallsPerRequest: 17 })),
      /tools\.maxToolCallsPerRequest must be a positive integer <= 16/
    )
    assert.throws(
      () => assertAiConfig(withTools({ toolTimeoutMs: 30001 })),
      /tools\.toolTimeoutMs must be a positive integer <= 30000/
    )
    assert.throws(
      () => assertAiConfig(withTools({ maxToolResultChars: 16001 })),
      /tools\.maxToolResultChars must be a positive integer <= 16000/
    )
    assert.throws(
      () => assertAiConfig(withTools({ maxToolArgsChars: 16001 })),
      /tools\.maxToolArgsChars must be a positive integer <= 16000/
    )
    assert.throws(
      () => assertAiConfig(withTools({ maxConcurrentPerTenant: 33 })),
      /tools\.maxConcurrentPerTenant must be a positive integer <= 32/
    )
    assert.throws(
      () => assertAiConfig(withTools({ maxRounds: 2.5 })),
      /tools\.maxRounds must be a positive integer <= 8/
    )
    assert.throws(
      () => assertAiConfig(withTools({ maxRounds: 0 })),
      /tools\.maxRounds must be a positive integer <= 8/
    )
  })
})

test.group('assertAiConfig: the injection block', () => {
  const withInjection = (injection: Record<string, unknown>): AiConfig =>
    ({ ...validClaudeOnly(), injection }) as unknown as AiConfig

  test('an omitted injection block passes (structural boundary is the default)', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(validClaudeOnly()))
  })

  test('a valid injection block (classifier + onError + scanRetrieved) passes', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withInjection({
          classifier: () => ({ action: 'allow' }),
          onError: 'closed',
          scanRetrieved: true,
        })
      )
    )
    // Every field is optional: an empty block is valid too.
    assert.doesNotThrow(() => assertAiConfig(withInjection({})))
  })

  test('rejects a non-object injection block', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withInjection('nope' as unknown as Record<string, unknown>)),
      /config\.ai\.injection, when set, must be an object/
    )
  })

  test('rejects a non-function classifier (boot fail-closed via guard.ai_config_invalid)', ({
    assert,
  }) => {
    assert.throws(
      () => assertAiConfig(withInjection({ classifier: 'a-string' })),
      /config\.ai\.injection\.classifier, when set, must be a function/
    )
  })

  test("rejects an onError outside {'open','closed'}", ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withInjection({ onError: 'maybe' })),
      /config\.ai\.injection\.onError, when set, must be 'open' or 'closed'/
    )
  })

  test('rejects a non-boolean scanRetrieved', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withInjection({ scanRetrieved: 'yes' })),
      /config\.ai\.injection\.scanRetrieved, when set, must be a boolean/
    )
  })

  test('never inspects the classifier RETURN value at boot (that is the request-time gate)', ({
    assert,
  }) => {
    // A classifier that would throw or return garbage at request time is still a
    // well-typed function here, so boot accepts it; the fail posture is enforced by
    // enforceInjectionClassifier at request time, not by config validation.
    assert.doesNotThrow(() =>
      assertAiConfig(
        withInjection({
          classifier: () => {
            throw new Error('would throw at request time')
          },
        })
      )
    )
  })
})

test.group('assertAiConfig: the audit consumption block', () => {
  const withAudit = (audit: Record<string, unknown>): AiConfig =>
    ({ ...validClaudeOnly(), audit }) as unknown as AiConfig

  test('a valid audit block (authorizeAudit + anomaly + onAnomaly + verify) passes', ({
    assert,
  }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withAudit({
          enabled: true,
          authorizeAudit: () => true,
          onAnomaly: () => {},
          anomaly: { windowMs: 30_000, threshold: 50 },
          verify: { schedule: '0 3 * * *' },
        })
      )
    )
  })

  test('rejects a non-function authorizeAudit (boot fail-closed via guard.ai_config_invalid)', ({
    assert,
  }) => {
    assert.throws(
      () => assertAiConfig(withAudit({ authorizeAudit: 'yes' })),
      /config\.ai\.audit\.authorizeAudit, when set, must be a host seam/
    )
  })

  test('rejects a non-function onAnomaly and a non-object anomaly', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withAudit({ onAnomaly: 1 })),
      /config\.ai\.audit\.onAnomaly, when set, must be a function/
    )
    assert.throws(
      () => assertAiConfig(withAudit({ anomaly: 'x' })),
      /config\.ai\.audit\.anomaly, when set, must be an object/
    )
  })

  test('rejects non-positive-integer anomaly bounds', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withAudit({ anomaly: { windowMs: 0 } })),
      /config\.ai\.audit\.anomaly\.windowMs must be a positive integer/
    )
    assert.throws(
      () => assertAiConfig(withAudit({ anomaly: { threshold: -1 } })),
      /config\.ai\.audit\.anomaly\.threshold must be a positive integer/
    )
  })

  test('rejects an empty/non-string verify.schedule (a cron, never a source literal)', ({
    assert,
  }) => {
    assert.throws(
      () => assertAiConfig(withAudit({ verify: { schedule: '' } })),
      /config\.ai\.audit\.verify\.schedule, when set, must be a non-empty cron string/
    )
    assert.throws(
      () => assertAiConfig(withAudit({ verify: 'nope' })),
      /config\.ai\.audit\.verify, when set, must be an object/
    )
  })
})

/** A config carrying a vision block, for the image-input validation below. */
function withVision(vision: unknown): AiConfig {
  return { ...validClaudeOnly(), vision } as AiConfig
}

test.group('assertAiConfig: the image-input block', () => {
  test('an empty vision block is valid and means the documented defaults', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withVision({})))
  })

  test('an UNKNOWN key aborts boot rather than being ignored', ({ assert }) => {
    // The rule that saves the block. `maxImageByte` would silently restore the
    // default bound and `mimImageLongEdgePx` would silently switch the resolution
    // floor off, and neither has a symptom until a bill or a bad reading.
    assert.throws(
      () => assertAiConfig(withVision({ maxImageByte: 1_000 })),
      /config\.ai\.vision\.maxImageByte is not a known option/
    )
    assert.throws(
      () => assertAiConfig(withVision({ mimImageLongEdgePx: 512 })),
      /is not a known option/
    )
  })

  test('a bound outside its range aborts boot rather than being clamped in silence', ({
    assert,
  }) => {
    assert.throws(
      () => assertAiConfig(withVision({ maxImageBytes: 999_999_999 })),
      /config\.ai\.vision\.maxImageBytes must be a positive integer <=/
    )
    assert.throws(
      () => assertAiConfig(withVision({ maxImagesPerRequest: 0 })),
      /config\.ai\.vision\.maxImagesPerRequest must be a positive integer <=/
    )
    assert.throws(
      () => assertAiConfig(withVision({ prepareTimeoutMs: 10 * 60 * 1000 })),
      /config\.ai\.vision\.prepareTimeoutMs must be a positive integer <=/
    )
  })

  test('a preparer without a prepare() method is refused at boot', ({ assert }) => {
    assert.throws(() => assertAiConfig(withVision({ preparer: {} })), /preparer\.prepare must be/)
    assert.throws(
      () => assertAiConfig(withVision({ preparer: 'sharp' })),
      /preparer, when set, must be an object/
    )
  })

  test('a preparer built against a NEWER contract aborts the boot', ({ assert }) => {
    // The same answer capability negotiation gives: better not to start than to
    // start understanding half of a seam. A host on a newer preparer upgrades the
    // satellite; it does not get its calls silently read as version 1.
    assert.throws(
      () =>
        assertAiConfig(
          withVision({ preparer: { contractVersion: 99, prepare: async () => ({}) } })
        ),
      /declares contract version 99, newer than the 1 this satellite implements/
    )
    assert.throws(
      () =>
        assertAiConfig(withVision({ preparer: { contractVersion: 0, prepare: async () => ({}) } })),
      /contractVersion, when set, must be a positive integer/
    )
    // Declaring none is the pre-versioning shape and still boots, exactly as an
    // unversioned provider registers.
    assert.doesNotThrow(() =>
      assertAiConfig(withVision({ preparer: { prepare: async () => ({}) } }))
    )
  })

  test('a valid preparer and signature list pass', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withVision({
          preparer: { contractVersion: 1, prepare: async () => ({}) },
          maxImageBytes: 1_000_000,
          signatures: [
            { mediaType: 'image/avif', match: [{ offset: 4, hex: '66747970 61766966' }] },
          ],
        })
      )
    )
  })

  test('a signature with no clauses is refused: it would match every file', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withVision({ signatures: [{ mediaType: 'image/x', match: [] }] })),
      /must be a non-empty array of \{ offset, hex \}/
    )
  })

  test('a malformed signature clause is refused', ({ assert }) => {
    const bad = (match: unknown) => withVision({ signatures: [{ mediaType: 'image/x', match }] })
    assert.throws(
      () => assertAiConfig(bad([{ offset: -1, hex: 'ff' }])),
      /offset must be an integer between 0 and/
    )
    assert.throws(
      () => assertAiConfig(bad([{ offset: 0, hex: 'zz' }])),
      /hex must be a whole number of bytes/
    )
    assert.throws(
      () => assertAiConfig(bad([{ offset: 0, hex: 'fff' }])),
      /hex must be a whole number of bytes/
    )
  })

  /**
   * B1 (D10-I1): the clause that BOOTS CLEAN TODAY and can never match anything.
   *
   * Two modules decided whether a clause was usable and they disagreed. This validator admitted
   * it with a regex plus an even-length test, and whitespace passes the regex while zero is an
   * even number, so a clause of two spaces was accepted. `matchesClauseAt` then refused it, by
   * the one condition the validator did not have, so the host's signature booted clean, read as
   * configured, and identified no file ever. The predicate has one owner now, in `config/`, and
   * both sides read it.
   *
   * Whitespace INSIDE a real clause stays admitted, which is the half a stricter regex would have
   * broken: `'89 50 4e 47'` is how a person writes a PNG magic number and it has to keep working.
   */
  test('a clause that is whitespace only is refused, and a spaced-out one is not', ({ assert }) => {
    const sig = (match: unknown) => withVision({ signatures: [{ mediaType: 'image/avif', match }] })
    assert.throws(
      () => assertAiConfig(sig([{ offset: 0, hex: '  ' }])),
      /hex must be a whole number of bytes/
    )
    assert.throws(
      () => assertAiConfig(sig([{ offset: 0, hex: '' }])),
      /hex must be a whole number of bytes/
    )
    assert.doesNotThrow(() => assertAiConfig(sig([{ offset: 0, hex: '89 50 4e 47' }])))
  })

  test('the list of models that can see is a list of model ids', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withVision({ models: ['claude-sonnet-4-5'] })))
    assert.doesNotThrow(() => assertAiConfig(withVision({ models: [] })))
    assert.throws(
      () => assertAiConfig(withVision({ models: 'claude-sonnet-4-5' })),
      /config\.ai\.vision\.models, when set, must be an array/
    )
    assert.throws(
      () => assertAiConfig(withVision({ models: ['ok', ''] })),
      /config\.ai\.vision\.models\[1\] must be a non-empty model id/
    )
    assert.throws(
      () => assertAiConfig(withVision({ models: [{ id: 'claude' }] })),
      /config\.ai\.vision\.models\[0\] must be a non-empty model id/
    )
  })

  test('a typo in the model list key aborts boot instead of switching vision off', ({ assert }) => {
    // `visionModels` or `model` would leave the list empty, which fails closed and
    // therefore has one symptom: every picture is refused, with a message pointing
    // at a key the host believes it set.
    assert.throws(
      () => assertAiConfig(withVision({ visionModels: ['claude'] })),
      /is not a known option/
    )
  })
})

/** A config carrying an extract block, for the structured-output validation below. */
function withExtract(extract: unknown): AiConfig {
  return { ...validClaudeOnly(), extract } as AiConfig
}

test.group('behavior: the structured-output block', () => {
  test('an absent or empty block is valid and means the documented defaults', ({ assert }) => {
    // There is nothing here to switch validation ON, because validation is not
    // optional. The block only carries who validates and how many times we ask.
    assert.doesNotThrow(() => assertAiConfig(validClaudeOnly()))
    assert.doesNotThrow(() => assertAiConfig(withExtract({})))
  })

  test('an unknown key aborts boot rather than switching a validator off', ({ assert }) => {
    // `parseOutputs` would leave the host's own validator unused while the shipped
    // subset checker quietly took over, which looks like working configuration and
    // only shows up as documents that validate when the host believes they should not.
    assert.throws(
      () => assertAiConfig(withExtract({ parseOutputs: { parse: () => undefined } })),
      /config\.ai\.extract\.parseOutputs is not a known option/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ maxRepairAttempt: 2 })),
      /config\.ai\.extract\.maxRepairAttempt is not a known option/
    )
  })

  test('every bound is refused out of range rather than quietly clamped', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ maxRepairAttempts: 99 })),
      /config\.ai\.extract\.maxRepairAttempts must be an integer between 0 and 3/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ maxRepairAttempts: -1 })),
      /config\.ai\.extract\.maxRepairAttempts must be an integer between 0 and 3/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ parseTimeoutMs: 10_000_000 })),
      /config\.ai\.extract\.parseTimeoutMs must be a positive integer <=/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ maxOutputChars: 0 })),
      /config\.ai\.extract\.maxOutputChars must be a positive integer <=/
    )
  })

  test('zero re-asks is a real posture, not an out-of-range value', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(withExtract({ maxRepairAttempts: 0 })))
  })

  test('the host writes its own preamble turns, roles included', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(
        withExtract({
          prompt: [
            { role: 'system', content: 'You read Moroccan supplier invoices.' },
            { role: 'user', content: 'Amounts are in MAD unless the document says otherwise.' },
          ],
        })
      )
    )
  })

  test('a preamble computed per request aborts boot, by name and with the reason', ({ assert }) => {
    // The I4 edge, and the one worth failing loudly: a function here is a system
    // prompt that varies with the request, so one tenant's document could reach the
    // next tenant's instructions. The type says so; a host's config file is exactly
    // where TypeScript is happy to have inferred that away.
    assert.throws(
      () => assertAiConfig(withExtract({ prompt: () => [{ role: 'system', content: 'x' }] })),
      /config\.ai\.extract\.prompt must be a static array of turns, never a function/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ prompt: { role: 'system', content: 'x' } })),
      /config\.ai\.extract\.prompt, when set, must be an array/
    )
  })

  test('an empty preamble is a mistake, not the same as omitting it', ({ assert }) => {
    // An empty array reads as "I configured this"; it does exactly what no option at
    // all does, which is the kind of setting an operator later swears was on.
    assert.throws(() => assertAiConfig(withExtract({ prompt: [] })), /must carry at least one turn/)
  })

  test('an assistant turn in a standing preamble is refused', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ prompt: [{ role: 'assistant', content: 'Sure.' }] })),
      /config\.ai\.extract\.prompt\[0\]\.role must be one of system, user/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ prompt: [{ role: 'system', content: '' }] })),
      /config\.ai\.extract\.prompt\[0\]\.content must be a non-empty string/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ prompt: ['just a string'] })),
      /config\.ai\.extract\.prompt\[0\] must be a \{ role, content \} object/
    )
  })

  test('the preamble is bounded in turns and in characters', ({ assert }) => {
    const turn = { role: 'system', content: 'x' }
    assert.throws(
      () => assertAiConfig(withExtract({ prompt: Array.from({ length: 9 }, () => turn) })),
      /carries 9 turns, over the 8 bound/
    )
    assert.throws(
      () =>
        assertAiConfig(withExtract({ prompt: [{ role: 'system', content: 'x'.repeat(16_385) }] })),
      /is 16385 characters, over the 16384 bound/
    )
  })

  test('a parseOutput without a parse() method is named at boot', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ parseOutput: {} })),
      /config\.ai\.extract\.parseOutput\.parse must be a function/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ parseOutput: 'vine' })),
      /config\.ai\.extract\.parseOutput, when set, must be an object/
    )
  })

  test('a parser declaring a newer contract version aborts the boot', ({ assert }) => {
    // The same answer the image preparer and the capability manifest give: better
    // not to start than to start reading half of a seam.
    assert.throws(
      () =>
        assertAiConfig(
          withExtract({ parseOutput: { contractVersion: 99, parse: () => undefined } })
        ),
      /newer than the 1 this satellite implements/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ parseOutput: { contractVersion: 1, parse: () => undefined } }))
    )
    // Declaring none is the pre-versioning shape and stays allowed.
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ parseOutput: { parse: () => undefined } }))
    )
  })

  test('a reference resolver that is not callable aborts the boot', ({ assert }) => {
    // The one option in this block whose ABSENCE is meaningful rather than a
    // default: it is what turns `x-ref` marks from annotation into a check.
    // Something that is not callable is neither, and a deployment that believes it
    // verifies references while calling nothing is the worst of the three states.
    assert.throws(
      () => assertAiConfig(withExtract({ resolveReference: 'purchaseOrders.exists' })),
      /config\.ai\.extract\.resolveReference, when set, must be a function/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ resolveReference: true })),
      /config\.ai\.extract\.resolveReference, when set, must be a function/
    )
    assert.doesNotThrow(() => assertAiConfig(withExtract({ resolveReference: () => true })))
    // Absent is the documented fail-open default and must stay a valid config.
    assert.doesNotThrow(() => assertAiConfig(withExtract({})))
  })

  test('a resolver declaring a newer contract version aborts the boot', ({ assert }) => {
    // The seam is a bare function, so the version rides as a property on it. The
    // answer is the parser's, the preparer's and the catalog's: better not to start
    // than to start reading half of a seam.
    const versioned = (version: unknown) => {
      const resolver = () => true
      return Object.assign(resolver, { contractVersion: version })
    }

    assert.throws(
      () => assertAiConfig(withExtract({ resolveReference: versioned(99) })),
      /newer than the 1 this satellite implements/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ resolveReference: versioned(0) })),
      /resolveReference\.contractVersion, when set, must be a positive integer/
    )
    assert.doesNotThrow(() => assertAiConfig(withExtract({ resolveReference: versioned(1) })))
    // Declaring none is the pre-versioning shape and stays allowed.
    assert.doesNotThrow(() => assertAiConfig(withExtract({ resolveReference: () => true })))
  })

  test('the reference bounds are refused out of range rather than quietly clamped', ({
    assert,
  }) => {
    // The gate clamps too, and the two are not redundant. An operator who wrote 500
    // meant 500, and running 64 for the life of the deployment without saying so is
    // how a budget stops being the number anybody believes.
    assert.throws(
      () => assertAiConfig(withExtract({ maxReferences: 500 })),
      /config\.ai\.extract\.maxReferences must be a positive integer <= 64/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ maxReferences: 0 })),
      /config\.ai\.extract\.maxReferences must be a positive integer <= 64/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ referenceConcurrency: 64 })),
      /config\.ai\.extract\.referenceConcurrency must be a positive integer <= 16/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ referenceTimeoutMs: 600_000 })),
      /config\.ai\.extract\.referenceTimeoutMs must be a positive integer <= 30000/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(
        withExtract({ maxReferences: 64, referenceConcurrency: 16, referenceTimeoutMs: 30_000 })
      )
    )
  })

  test('a cross-field rule without onFail is refused rather than defaulted', ({ assert }) => {
    // Both defaults are wrong to assume: 'warn' ships a rule its author believed was
    // enforced, and 'block' turns a rule added to observe into an outage.
    assert.throws(
      () => assertAiConfig(withExtract({ predicates: [{ name: 'r', check: () => true }] })),
      /predicates\[0\]\.onFail must be 'block' or 'warn'/
    )
    assert.throws(
      () =>
        assertAiConfig(
          withExtract({ predicates: [{ name: 'r', onFail: 'refuse', check: () => true }] })
        ),
      /predicates\[0\]\.onFail must be 'block' or 'warn'/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(
        withExtract({ predicates: [{ name: 'r', onFail: 'warn', check: () => true }] })
      )
    )
  })

  test('a rule needs a name that can be reported, and no two share one', ({ assert }) => {
    const named = (name: unknown) => ({ name, onFail: 'block' as const, check: () => true })

    assert.throws(
      () => assertAiConfig(withExtract({ predicates: [named('')] })),
      /predicates\[0\]\.name must be a non-empty string/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ predicates: [named('n'.repeat(65))] })),
      /predicates\[0\]\.name is longer than 64 characters/
    )
    // The name is a rule's identity in the refusal, the guard metadata and the audit
    // note, so two rules sharing one makes a report nobody can read.
    assert.throws(
      () => assertAiConfig(withExtract({ predicates: [named('same'), named('same')] })),
      /predicates\[1\]\.name "same" is declared twice/
    )
  })

  test('a rule without a callable check aborts the boot', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ predicates: [{ name: 'r', onFail: 'block' }] })),
      /predicates\[0\]\.check must be a function/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ predicates: 'lines-sum-to-total' })),
      /config\.ai\.extract\.predicates, when set, must be an array/
    )
  })

  test('a rule pointed at a schema this deployment does not declare aborts the boot', ({
    assert,
  }) => {
    // It would never run and it would never say so, which is the failure this whole
    // file exists to stop: configuration that looks like it is working.
    const declared = {
      schemas: {
        invoice: {
          name: 'invoice',
          schema: { type: 'object', properties: { a: { type: 'string' } } },
        },
      },
    }
    assert.throws(
      () =>
        assertAiConfig(
          withExtract({
            ...declared,
            predicates: [
              { name: 'r', onFail: 'block', schemas: ['delivery_note'], check: () => true },
            ],
          })
        ),
      /names "delivery_note", which is not declared in config\.ai\.extract\.schemas/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(
        withExtract({
          ...declared,
          predicates: [{ name: 'r', onFail: 'block', schemas: ['invoice'], check: () => true }],
        })
      )
    )
    // An empty array would mean "no schemas", which is a rule that cannot run.
    assert.throws(
      () =>
        assertAiConfig(
          withExtract({
            ...declared,
            predicates: [{ name: 'r', onFail: 'block', schemas: [], check: () => true }],
          })
        ),
      /must be a non-empty array of schema names/
    )
  })

  test('the rule list and its deadline are bounded', ({ assert }) => {
    const many = Array.from({ length: 33 }, (_, i) => ({
      name: `r${i}`,
      onFail: 'warn' as const,
      check: () => true,
    }))
    assert.throws(
      () => assertAiConfig(withExtract({ predicates: many })),
      /declares 33 rules, over the 32 ceiling/
    )
    assert.doesNotThrow(() => assertAiConfig(withExtract({ predicates: many.slice(0, 32) })))
    assert.throws(
      () => assertAiConfig(withExtract({ predicateTimeoutMs: 600_000 })),
      /config\.ai\.extract\.predicateTimeoutMs must be a positive integer <= 30000/
    )
  })

  test('a rule declaring a newer contract version aborts the boot', ({ assert }) => {
    const at = (version: unknown) => ({
      name: 'r',
      onFail: 'block' as const,
      check: () => true,
      contractVersion: version,
    })
    assert.throws(
      () => assertAiConfig(withExtract({ predicates: [at(99)] })),
      /newer than the 1 this satellite implements/
    )
    assert.doesNotThrow(() => assertAiConfig(withExtract({ predicates: [at(1)] })))
  })

  test('a misspelled reference option is a typo, not an extension', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ resolveReferences: () => true })),
      /config\.ai\.extract\.resolveReferences is not a known option/
    )
    assert.throws(
      () => assertAiConfig(withExtract({ maxReference: 8 })),
      /config\.ai\.extract\.maxReference is not a known option/
    )
  })
})

test.group('behavior: the review rules that hold an answer for a person', () => {
  const rule = (over: Record<string, unknown> = {}) => ({
    name: 'total-over-approval-limit',
    when: () => true,
    summarize: () => 'needs approval',
    ...over,
  })
  const schemas = {
    invoice: {
      name: 'invoice',
      schema: { type: 'object', properties: { total: { type: 'string' } }, required: ['total'] },
    },
  }

  test('a well-formed rule is accepted, and an absent block means nothing is ever held', ({
    assert,
  }) => {
    assert.doesNotThrow(() => assertAiConfig(withExtract({ schemas })))
    assert.doesNotThrow(() => assertAiConfig(withExtract({ schemas, review: [rule()] })))
  })

  test('summarize is REQUIRED, because there is no honest default for it', ({ assert }) => {
    // The satellite cannot describe a document it is deliberately unable to
    // understand, and an approval given against a blank is not an approval. So this is
    // refused at boot rather than on the ninth invoice of the morning.
    assert.throws(
      () => assertAiConfig(withExtract({ schemas, review: [rule({ summarize: undefined })] })),
      /summarize must be a function/
    )
  })

  test('when is required and must be a function', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ schemas, review: [rule({ when: 'yes' })] })),
      /when must be a function/
    )
  })

  test('a rule pointed at a schema nobody declared is refused', ({ assert }) => {
    // Worse here than next door: what silently stops happening is human review.
    assert.throws(
      () => assertAiConfig(withExtract({ schemas, review: [rule({ schemas: ['receipt'] })] })),
      /never runs, so nothing is ever held and nobody is ever asked/
    )
  })

  test('two rules cannot share a name, since the name is what the challenge reports', ({
    assert,
  }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ schemas, review: [rule(), rule()] })),
      /is declared twice/
    )
  })

  test('a rule written against a NEWER contract aborts the boot', ({ assert }) => {
    // The check that makes EXTRACT_REVIEW_CONTRACT_VERSION load-bearing rather than a
    // number in a docblock. Without it the constant would be a promise nothing keeps,
    // which is exactly how the reference-resolver version shipped and had to be fixed.
    assert.throws(
      () =>
        assertAiConfig(
          withExtract({
            schemas,
            review: [rule({ contractVersion: EXTRACT_REVIEW_CONTRACT_VERSION + 1 })],
          })
        ),
      /newer than the/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(
        withExtract({
          schemas,
          review: [rule({ contractVersion: EXTRACT_REVIEW_CONTRACT_VERSION })],
        })
      )
    )
  })

  test('the deadline is its own bound, separate from the cross-field one', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(withExtract({ schemas, review: [rule()], reviewTimeoutMs: 0 })),
      /reviewTimeoutMs/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ schemas, review: [rule()], reviewTimeoutMs: 5_000 }))
    )
  })

  // The boundary as a LITERAL. The first version of these cases computed it from the
  // same constants the validator uses — `MAX_BYTES - HEADROOM + 1` — which made every
  // assertion true for any value of those constants: setting the headroom to 1 restored
  // the whole defect with the suite green. A guard that moves with the thing it guards
  // is not a guard. If this number has to change, that is a decision someone makes here,
  // in the open, and weighs against the docs.
  const HOLDABLE_CHARS = 86_016

  // The cache relation's own figure, pinned as a literal for the reason the one above
  // is: a spec that reads the constant cannot tell anybody the published ceiling moved,
  // and this one moved by a third. `(262144 - 1024) / 3`.
  const CACHEABLE_CHARS = 87_040

  test('the holdable ceiling is the number this package has decided on', ({ assert }) => {
    // Pinned against the arithmetic so the two cannot drift apart silently, and pinned
    // as a literal so the arithmetic cannot be changed without saying so here.
    assert.equal(
      HOLDABLE_CHARS,
      Math.floor(
        (AI_IDEMPOTENCY_MAX_BYTES - AI_HOLD_ENVELOPE_HEADROOM_BYTES) /
          AI_HOLD_ENVELOPE_BYTES_PER_CHAR
      )
    )
    // And the shape of the bound, which is the part that was wrong: dividing, not
    // subtracting. The answer is embedded in the envelope as a JSON string, so escaping
    // is per character rather than a flat allowance, and a purely subtractive bound
    // blessed configurations that failed on every document.
    assert.isAbove(AI_HOLD_ENVELOPE_BYTES_PER_CHAR, 1, 'a factor of one is a flat bound again')
    // And the size of it, which is derived and not chosen. `maxOutputChars` counts
    // UTF-16 code units and the most UTF-8 bytes one of those can cost is three, so
    // anything smaller leaves a whole script out. Two left out CJK — three bytes per
    // character, exactly — and blessed a ceiling that produced `held_answer_too_large`
    // on every Japanese or Chinese document, fatally, after paying the provider.
    assert.isAtLeast(
      AI_HOLD_ENVELOPE_BYTES_PER_CHAR,
      3,
      'a CJK character is three bytes, so a factor of two refuses every CJK document'
    )
  })

  test('a CJK answer at the blessed ceiling actually fits the store', ({ assert }) => {
    // The property the constant exists for, checked against the serializer instead of
    // against the constant. A boot check that blesses a configuration is worth exactly
    // what the worst document it blesses is worth, and the previous factor blessed one
    // that could not be written: this builds the envelope at the ceiling out of
    // three-byte characters and weighs it.
    //
    // Two anti-inert halves. The factor's own arithmetic is not consulted, so raising
    // the ceiling without raising the factor fails here; and the ASCII case is measured
    // too, so a factor inflated until nothing fits would show up as a ceiling far below
    // what the store could hold.
    // `{"v":"…"}` is eight characters of frame, so this lands EXACTLY on the ceiling.
    // It used to be twelve, making the answer `HOLDABLE_CHARS - 4` and the assertion
    // below `X - 4 <= X`: unfalsifiable for any value of the ceiling, which is the same
    // self-measuring shape the constant above it was rewritten to get rid of.
    const answer = JSON.stringify({ v: '本'.repeat(HOLDABLE_CHARS - 8) })
    assert.equal(answer.length, HOLDABLE_CHARS, 'measured AT the ceiling, not below it')

    const envelope = JSON.stringify({
      v: 5,
      kind: 'json',
      op: 'a'.repeat(64),
      status: 200,
      body: answer,
      result: { tokensSettled: 1, fragments: 0 },
    })
    assert.isAtMost(
      Buffer.byteLength(envelope, 'utf8'),
      AI_IDEMPOTENCY_MAX_BYTES,
      'a document the validator accepted must be one the store can actually take'
    )

    // THE OTHER HALF, which the comment above this case used to claim and the file did
    // not contain. Fitting is only half of right: a factor inflated until almost
    // nothing fits also fits, and it costs every host with review rules a ceiling far
    // below what the store can hold. Raising the factor to six and the literal to
    // 43_008 — the joint edit anyone re-tuning this makes, since the two are pinned
    // against each other — left every assertion in this file green while silently
    // halving what a host may extract.
    //
    // So the OTHER direction is stated as a property of the outcome: a ceiling the
    // package blesses has to use most of what the store can actually take. Refusing a
    // document the store would have accepted costs the host real capability, and it is
    // invisible — nothing fails, the limit is just quietly lower than it needed to be.
    //
    // At a factor of three the worst realistic document fills 98% of the cap, which is
    // what a bound tuned to the data looks like. At six it fills 49%, at four 74%: both
    // "fit", and both throw away room the assertion above can never notice.
    const used = Buffer.byteLength(envelope, 'utf8') / AI_IDEMPOTENCY_MAX_BYTES
    assert.isAtLeast(
      used,
      0.75,
      'a blessed ceiling that leaves a quarter of the store unused is refusing documents for nothing'
    )
  })

  test('an output ceiling too large to ever be held is refused at boot', ({ assert }) => {
    // Two ceilings that have to relate were written independently and were both
    // 262_144: an answer at the documented maximum could not fit the store that holds
    // it, so every review on such a host was paid for and then refused. Boot is the
    // only honest place to say so, because the runtime discovers it after the money.
    assert.throws(
      () =>
        assertAiConfig(
          withExtract({ schemas, review: [rule()], maxOutputChars: HOLDABLE_CHARS + 1 })
        ),
      /maxOutputChars is \d+, but with review rules configured/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ schemas, review: [rule()], maxOutputChars: HOLDABLE_CHARS }))
    )
  })

  test('an output ceiling too large to ever be CACHED is refused with no review rules', ({
    assert,
  }) => {
    // THE SECOND RELATION, and what makes it a different one is the absent condition:
    // the case above only fires with review rules configured, because only a HELD
    // answer goes through the store for a person. Every 200 answer goes through it
    // for an `Idempotency-Key`, whether or not anybody ever looks at it, and an entry
    // over the cap is DROPPED, so the retry a client was told was free pays for the
    // whole extraction again. That pair was checked nowhere.
    //
    // THE REFUSAL IS THE ORDINARY BOUND CHECK'S and that is the point rather than a
    // compromise. The cache relation does not get a check of its own, because
    // `MAX_AI_MAX_EXTRACT_CHARS` is DERIVED from it, so `assertExtractBound` already
    // refuses every value the cache cannot hold, at the same number. A second check
    // beside it would be unreachable by construction, which is a control nobody
    // could watch fail. No review rules here, which is what separates this case from
    // the one above: the ceiling binds a host who declared none.
    assert.throws(
      () => assertAiConfig(withExtract({ schemas, maxOutputChars: CACHEABLE_CHARS + 1 })),
      /maxOutputChars/
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ schemas, maxOutputChars: CACHEABLE_CHARS }))
    )
  })

  test('the published ceiling IS the cacheable one, not an independent literal', ({ assert }) => {
    // The documentation break, asserted where somebody reads it. `MAX_AI_MAX_EXTRACT_CHARS`
    // was 262_144 and so was the store's cap, so the advertised maximum filled the
    // whole store with answer characters before the envelope was written and nothing
    // said so. The two are one number now, which is what makes the boot refusal above
    // and the clamp a host actually gets the same decision.
    assert.equal(MAX_AI_MAX_EXTRACT_CHARS, CACHEABLE_CHARS)
    assert.equal(CACHEABLE_CHARS, 87_040)
    // And it is BELOW the hold figure, which is the ordering that has to hold: a cache
    // entry carries the answer plus the operation MAC, the settled token counts and a
    // status, so it has less room for the answer than a hold does. Reusing the hold's
    // envelope for the cache was the first design's actual error, and this is the
    // assertion that would have caught it.
    assert.isBelow(CACHEABLE_CHARS, HOLDABLE_CHARS + 1_025)
    assert.isAbove(CACHEABLE_CHARS, HOLDABLE_CHARS)
  })

  test('the recommended value in the error message is one the validator accepts', ({ assert }) => {
    // The message tells an operator what to use. It quoted a number that the bound
    // itself refused to honour in practice, which is how the first version of this
    // guard could be green while the config it recommended failed on every document.
    let message = ''
    try {
      assertAiConfig(withExtract({ schemas, review: [rule()], maxOutputChars: HOLDABLE_CHARS + 1 }))
    } catch (error) {
      message = String((error as Error).message)
    }
    const recommended = Number(/leaves (\d+) characters/.exec(message)?.[1])
    assert.isFinite(recommended)
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ schemas, review: [rule()], maxOutputChars: recommended }))
    )
  })

  test('config.ai.documents is REFUSED, because nothing in this package consumes it', ({
    assert,
  }) => {
    // X7(a)'S WITNESS, and the user's decision of 2026-11-23. `assertDocumentsConfig`
    // validated this block in full, five keys and four money bounds, over a rail
    // `extraction/document_paginate.ts` that no module in the package imports: measured by
    // walking the import graph from all seven published entries and all seven ace commands.
    // A host could write a paginator, declare page and character bounds, boot clean, and
    // send a multi-page document that was never paginated.
    //
    // AND NOTHING DROVE THAT VALIDATION EITHER, which is sharper than the design said. The
    // whole per-key walk had no spec anywhere in the suite: the only two cases over
    // `assertAiConfig` and the whole `documents` block live in the integration tier, which
    // this runner does not run. So the block was validated carefully, consumed nowhere, and
    // observed by nobody, and the care was the only thing persuading a reader it worked.
    assert.throws(
      () => assertAiConfig({ ...validClaudeOnly(), documents: { maxPages: 4 } } as AiConfig),
      /config\.ai\.documents is declared and this satellite consumes it NOWHERE/
    )
    // The refusal is about the block being PRESENT, not about its contents, so an empty
    // object refuses too. A host whose block has nothing in it still believes the rail runs.
    assert.throws(
      () => assertAiConfig({ ...validClaudeOnly(), documents: {} } as AiConfig),
      /consumes it NOWHERE/
    )
    // And the other direction, which is most of this package's hosts: absent is fine.
    assert.doesNotThrow(() => assertAiConfig(validClaudeOnly()))
  })

  test('the same ceiling is fine with no review rules, because nothing is held', ({ assert }) => {
    // The bound belongs to the hold, not to extraction. A host that never holds an
    // answer has no reason to shrink its output for a control it does not use, and a
    // validator that punished it anyway would be inventing a limit.
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ schemas, maxOutputChars: HOLDABLE_CHARS + 1 }))
    )
    assert.doesNotThrow(() =>
      assertAiConfig(withExtract({ schemas, review: [], maxOutputChars: HOLDABLE_CHARS + 1 }))
    )
  })
})

/**
 * B2 (D10-I2): the post-block relations, which are the only place a pair can be judged.
 *
 * Two of the three cross blocks that never see each other, `assertEmbeddingConfig` running before
 * `assertCostConfig` and neither receiving the other's block, and all three are about numbers a
 * host did not necessarily write: a resolved default is a value, and `{ maxLimit: 5 }` with
 * `defaultLimit` unset is the pair that breaks. That is why the pass runs after every block and on
 * RESOLVED values, which is the discipline `assertCompanionConfig` already states for its own two
 * cross-field rules, applied to a table instead of to two `if`s.
 *
 * THESE CASES ARE THE ORACLE FOR TWO MUTANTS THAT NAME NO SCANNER, and they exist because the
 * first version of those corpus rows named a case in this file that was not here: the ticket was
 * written from the invariant's own mutant list rather than from a spec, the arm was planted, and
 * it SURVIVED. Which is the honesty bound's whole subject, met inside the commit that was
 * supposed to be honouring it.
 */
test.group('behavior: the derived bound relations, on resolved values', () => {
  const config = (block: Record<string, unknown>): AiConfig =>
    ({ ...validClaudeOnly(), ...block }) as unknown as AiConfig

  test('a maxLimit below the RESOLVED default is refused, naming both numbers', ({ assert }) => {
    // The pair the whole relation exists for. Neither number is wrong on its own and the
    // deployment is broken from the moment it boots: every request that names no limit asks for
    // eight rows against a cap of five.
    assert.throws(
      () => assertAiConfig(config({ retrieval: { maxLimit: 5 } })),
      /defaultLimit resolves to 8 and .*maxLimit to 5/
    )
  })

  test('the boundary is <=, so equal numbers boot', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(config({ retrieval: { defaultLimit: 8, maxLimit: 8 } }))
    )
  })

  test('a configured default below a configured cap boots', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(config({ retrieval: { defaultLimit: 4, maxLimit: 50 } }))
    )
  })

  test('an absent retrieval block boots, because the shipped pair is ordered', ({ assert }) => {
    // The arm that says the relation reads RESOLVED values rather than written ones: with no
    // block at all there are still two numbers, and they still have to be ordered.
    assert.doesNotThrow(() => assertAiConfig(config({})))
  })
})

test.group('C4: the streamed deadline is a minted positive number', () => {
  test('an unset deadline resolves to the package default rather than to nothing', ({ assert }) => {
    // The defect this closes is not an arithmetic one. `ai.timeoutMs` was relayed
    // straight into `StreamExtensionOptions`, which spread it in only when it was
    // defined, so a host that configured nothing streamed with NO deadline: a provider
    // that opened a socket and said nothing held a token reservation and a currency
    // hold until their TTLs expired, on every request it did it to.
    assert.equal(resolveStreamTimeoutMs(undefined), DEFAULT_AI_STREAM_TIMEOUT_MS)
  })

  test('0 and NaN resolve to the default, which is what requiredness alone cannot buy', ({
    assert,
  }) => {
    // THE WHOLE REASON THE TYPE IS BRANDED AND NOT MERELY REQUIRED. Core's
    // `execute_extension.ts` reads `if (!timeoutMs)` and takes the IDENTICAL untimed
    // path for both of these, so a required `number` leaves the defect reachable with
    // two values: a host writing `timeoutMs: 0`, and any arithmetic over a missing
    // figure. Neither is obtainable from the mint.
    assert.equal(resolveStreamTimeoutMs(0), DEFAULT_AI_STREAM_TIMEOUT_MS)
    assert.equal(resolveStreamTimeoutMs(Number.NaN), DEFAULT_AI_STREAM_TIMEOUT_MS)
    assert.equal(resolveStreamTimeoutMs(-1), DEFAULT_AI_STREAM_TIMEOUT_MS)
    assert.equal(resolveStreamTimeoutMs(1.5), DEFAULT_AI_STREAM_TIMEOUT_MS)
  })

  test('a configured deadline is kept, and one over the ceiling is clamped to it', ({ assert }) => {
    assert.equal(resolveStreamTimeoutMs(30_000), 30_000)
    assert.equal(resolveStreamTimeoutMs(MAX_AI_TIMEOUT_MS + 1), MAX_AI_TIMEOUT_MS)
    // The floor is ONE, so the admitted configuration range and the mint's range are
    // the same set: `assertBoundedInteger` already refuses `<= 0` at boot, and the
    // clamp can only ever matter for a value boot never saw. A larger floor would
    // silently raise a number a host wrote, which is the leniency direction every
    // other clamp in this package refuses.
    assert.equal(resolveStreamTimeoutMs(1), 1)
  })

  test('boot still refuses a deadline outside the admitted range', ({ assert }) => {
    assert.throws(
      () => assertAiConfig({ ...validClaudeOnly(), timeoutMs: 0 }),
      /timeoutMs must be a positive integer/
    )
    assert.throws(
      () => assertAiConfig({ ...validClaudeOnly(), timeoutMs: MAX_AI_TIMEOUT_MS + 1 }),
      /timeoutMs must be a positive integer/
    )
    // And the default is reachable by saying nothing, which is the configuration every
    // deployment that has never thought about this field is running.
    assert.doesNotThrow(() => assertAiConfig(validClaudeOnly()))
  })
})

test.group('C2: the tool-call triple has to be coherent', () => {
  const tools = (block: Record<string, unknown>): AiConfig =>
    ({ ...validClaudeOnly(), tools: { registry: [], ...block } }) as unknown as AiConfig

  test('a declared total above what the rounds can reach is refused', ({ assert }) => {
    // The direction the document's clause does not look at. A host writing 16 against
    // three rounds of four can never get past 12, and a number validated, clamped,
    // stored and reachable by nothing is this corpus's commonest defect shape.
    assert.throws(
      () =>
        assertAiConfig(tools({ maxRounds: 3, maxToolsPerRound: 4, maxToolCallsPerRequest: 16 })),
      /can only reach 12/
    )
  })

  test('a declared total that is not a whole number of rounds is refused', ({ assert }) => {
    assert.throws(
      () => assertAiConfig(tools({ maxRounds: 4, maxToolsPerRound: 4, maxToolCallsPerRequest: 6 })),
      /not a multiple of maxToolsPerRound \(4\)/
    )
  })

  test('ONE ROUND’S WORTH BOOTS, which the document’s own clause would have refused', ({
    assert,
  }) => {
    // `04-carrier.md` asks for a multiple of `maxRounds x maxToolsPerRound`, which is 16
    // here, so it would refuse this. Four is exactly one full round and is a perfectly
    // coherent thing for a host to say: rounds are spent one at a time, so what must
    // divide the total is the PER-ROUND cap and not the product.
    assert.doesNotThrow(() =>
      assertAiConfig(tools({ maxRounds: 4, maxToolsPerRound: 4, maxToolCallsPerRequest: 4 }))
    )
  })

  test('a host that declares no total boots whatever the other two say', ({ assert }) => {
    // The scope correction. `maxToolCallsPerRequest` defaults to the package hard cap, so
    // judging the RESOLVED value would refuse every host that set `maxRounds: 3` and
    // never thought about the total: 16 is a multiple of nothing three fours produce. A
    // relation is between two things somebody said.
    assert.doesNotThrow(() => assertAiConfig(tools({ maxRounds: 3, maxToolsPerRound: 4 })))
    assert.doesNotThrow(() => assertAiConfig(tools({ maxToolsPerRound: 3 })))
    assert.doesNotThrow(() => assertAiConfig(tools({})))
  })

  test('the shipped defaults boot, which is the floor any relation here has to clear', ({
    assert,
  }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(tools({ maxRounds: 4, maxToolsPerRound: 4, maxToolCallsPerRequest: 16 }))
    )
  })
})
