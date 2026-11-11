import { test } from '@japa/runner'
// H2 anti-drift guard: a provider prompt-cache directive may be written in exactly
// one seam, over a prefix branded tenant-free, and the brand may not be forged
// anywhere. Exercise the pure auditors that the repo-root `npm run check` runs
// against the real files.
import {
  auditPrefixBrandForgery,
  auditProviderPromptCache,
  PROMPT_CACHE_SEAM,
} from '../../../../../scripts/check-ai-no-provider-prompt-cache.mjs'

const SERIALIZER = 'packages/ai/src/egress/providers/claude_provider.ts'
const GATEWAY = 'packages/ai/src/extraction/ai_extract_controller.ts'

/** A seam written the way the guard demands: the brand, and a boundary marked over it. */
const WELL_FORMED_SEAM = [
  'export type TenantFreePrefix = readonly Block[] & { readonly __brand: unique symbol }',
  'export function markCacheBoundary(prefix: TenantFreePrefix): Block[] {',
  '  return [...prefix.slice(0, -1), { ...last(prefix), cache_control: { type: "ephemeral" } }]',
  '}',
].join('\n')

test.group('architectural: H2 provider prompt-cache shape', () => {
  test('a plain request body with no cache directive passes', ({ assert }) => {
    const clean = [
      'return { model: this.deps.model, max_tokens: max, messages, stream: true }',
      'const headers = { authorization: `Bearer ${this.deps.apiKey}` }',
    ].join('\n')
    assert.deepEqual(auditProviderPromptCache([{ path: SERIALIZER, source: clean }]), [])
  })

  test('a serializer marking its own cache boundary is still a violation', ({ assert }) => {
    // The strictness that does NOT relax. A serializer holds the whole request, so
    // whatever it marks is whatever it was looking at, and a cached prefix carrying
    // one tenant's document is served to the next.
    const bad = 'messages: [{ role: "user", content, cache_control: { type: "ephemeral" } }]'
    const problems = auditProviderPromptCache([{ path: SERIALIZER, source: bad }])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /may only be written in/)
  })

  test('an OpenAI prompt_cache_key in a serializer is a violation', ({ assert }) => {
    const problems = auditProviderPromptCache([
      { path: SERIALIZER, source: 'body.prompt_cache_key = fingerprint' },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /prompt_cache_key/)
  })

  test('a comment mentioning cache_control is ignored', ({ assert }) => {
    const problems = auditProviderPromptCache([
      {
        path: SERIALIZER,
        source: '// we never send cache_control; an un-salted cache would leak across tenants',
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('the seam may mark a boundary over a branded prefix', ({ assert }) => {
    assert.deepEqual(
      auditProviderPromptCache([{ path: PROMPT_CACHE_SEAM, source: WELL_FORMED_SEAM }]),
      []
    )
  })

  test('the seam marking without the brand is the old un-namespaced cache, relocated', ({
    assert,
  }) => {
    const noBrand =
      'export function mark(blocks) { blocks[0].cache_control = { type: "ephemeral" } }'
    const problems = auditProviderPromptCache([{ path: PROMPT_CACHE_SEAM, source: noBrand }])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /without declaring the TenantFreePrefix brand/)
  })

  test('a seam that declares the brand and marks nothing is refused as decoration', ({
    assert,
  }) => {
    // The anti-inert half. A control that can be present and do nothing is worse than
    // no control: an operator reads the module name and believes something is live.
    const inert =
      'export type TenantFreePrefix = readonly Block[] & { readonly __brand: unique symbol }'
    const problems = auditProviderPromptCache([{ path: PROMPT_CACHE_SEAM, source: inert }])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /marks no cache boundary/)
  })

  test('the empty state passes, which is where the package is today', ({ assert }) => {
    // The guard is law before the saving is wired, which is the whole point of
    // landing the shape first: nothing to migrate on the day the cache arrives.
    assert.deepEqual(auditProviderPromptCache([{ path: SERIALIZER, source: 'const x = 1' }]), [])
  })
})

test.group('architectural: H2 the tenant-free brand cannot be forged', () => {
  test('a cast to the brand outside the seam is a violation, wherever it is written', ({
    assert,
  }) => {
    // The attack the whole shape exists to stop, and it does not need a serializer:
    // a gateway module can mint the value and hand it down already branded.
    const problems = auditPrefixBrandForgery([
      { path: GATEWAY, source: 'return markCacheBoundary(body.document as TenantFreePrefix)' },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /forges the one fact the prompt cache rests on/)
  })

  test('the seam itself may mint the brand', ({ assert }) => {
    assert.deepEqual(
      auditPrefixBrandForgery([
        {
          path: PROMPT_CACHE_SEAM,
          source: 'return blocksFrom(config.ai.extract.prompt) as TenantFreePrefix',
        },
      ]),
      []
    )
  })

  test('naming the brand in a type position is not forging it', ({ assert }) => {
    assert.deepEqual(
      auditPrefixBrandForgery([
        { path: GATEWAY, source: 'function send(prefix: TenantFreePrefix): void {}' },
      ]),
      []
    )
  })

  test('a comment describing the forbidden cast is ignored', ({ assert }) => {
    assert.deepEqual(
      auditPrefixBrandForgery([
        { path: GATEWAY, source: '// never write `document as TenantFreePrefix` here' },
      ]),
      []
    )
  })
})
