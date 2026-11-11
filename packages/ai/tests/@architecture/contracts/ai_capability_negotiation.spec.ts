import { test } from '@japa/runner'
import { assertAiConfig } from '../../../src/config/validate_config.js'
import {
  AI_CAPABILITY_IDS,
  AI_CAPABILITY_MANIFEST,
  AI_CAPABILITY_MANIFEST_VERSION,
  capabilityById,
  resolveCapabilityId,
} from '../../../src/compliance/capabilities.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../src/guards/ai_guard_audit.js'
import type { AiConfig } from '../../../src/config/define_config.js'
import type { RegulatoryProfile } from '../../../src/compliance/types.js'

/**
 * Capability negotiation: the boot-time contract between a profile a compliance team
 * wrote and the library that has to enforce it.
 *
 * It is fail-closed in both directions, and the asymmetry is deliberate. An OLDER
 * profile is accepted, because ids are additive-only and never repurposed, so what it
 * asked for in 2026 still means the same thing. A NEWER profile is refused outright
 * rather than partially enforced, because the alternative is a deployment running most
 * of a policy while reporting all of it.
 *
 * The additive-only rule is asserted here too. It is the promise that lets a profile
 * written today still evaluate in ten years, and it is exactly the kind of promise
 * that erodes through a well-meaning rename unless something fails when it does.
 */

const base = (over: Partial<AiConfig>): AiConfig =>
  ({ allowedProviders: ['claude'], claude: { apiKey: 'k' }, ...over }) as AiConfig

function profile(over: Partial<RegulatoryProfile>): RegulatoryProfile {
  return {
    id: 'p1',
    manifestVersion: 1,
    obligations: [
      {
        id: 'p1.o1',
        framework: 'test',
        citation: 'a1',
        title: 'audit chain',
        requires: [{ capability: 'audit.chain' }],
      },
    ],
    ...over,
  } as RegulatoryProfile
}

function withProfiles(profiles: RegulatoryProfile[]): AiConfig {
  return base({ compliance: { profiles, applicableProfiles: () => [] } })
}

function assertBootFails(config: AiConfig, matcher: RegExp): void {
  let threw: unknown
  try {
    assertAiConfig(config)
  } catch (error) {
    threw = error
  }
  if (!(threw instanceof Error)) throw new Error('expected boot to abort, it did not')
  if (!matcher.test(threw.message)) {
    throw new Error(`expected /${matcher.source}/, got: ${threw.message}`)
  }
}

test.group('contract: AI capability negotiation', (group) => {
  group.each.setup(() => {
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async () => {})
  })
  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('an unknown capability id aborts boot and names the discovery command', ({ assert }) => {
    assertBootFails(
      withProfiles([
        profile({
          obligations: [
            {
              id: 'o',
              framework: 'test',
              citation: 'a1',
              title: 't',
              requires: [{ capability: 'egress.provider.allowlst' as never }],
            },
          ],
        }),
      ]),
      /not published by capability manifest/
    )
    // Naming the command is what makes "configure it yourself" real rather than
    // aspirational: the fix is one command away, not a source read.
    let message = ''
    try {
      assertAiConfig(
        withProfiles([
          profile({
            obligations: [
              {
                id: 'o',
                framework: 'test',
                citation: 'a1',
                title: 't',
                requires: [{ capability: 'nope' as never }],
              },
            ],
          }),
        ])
      )
    } catch (error) {
      message = (error as Error).message
    }
    assert.include(message, 'tenant:ai:compliance:capabilities')
  })

  test('a profile authored against a NEWER manifest is refused', () => {
    // Both versions are read off the manifest rather than written down. Spelling them
    // out made this spec fail the day the manifest advanced, which reads as the guard
    // catching a regression when all that moved was the number it was pinned to.
    assertBootFails(
      withProfiles([profile({ manifestVersion: AI_CAPABILITY_MANIFEST_VERSION + 1 })]),
      new RegExp(
        `authored against capability manifest v${AI_CAPABILITY_MANIFEST_VERSION + 1}, ` +
          `but this library publishes v${AI_CAPABILITY_MANIFEST_VERSION}`
      )
    )
  })

  test('a profile authored against an OLDER manifest is accepted', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertAiConfig(withProfiles([profile({ manifestVersion: AI_CAPABILITY_MANIFEST_VERSION })]))
    )
    if (AI_CAPABILITY_MANIFEST_VERSION > 1) {
      // The real case, and the promise the manifest makes: ids are additive-only, so a
      // profile written against v1 keeps working on every later library.
      assert.doesNotThrow(() => assertAiConfig(withProfiles([profile({ manifestVersion: 1 })])))
    }
  })

  test('a deprecated id resolves through its supersededBy alias', ({ assert }) => {
    const deprecated = AI_CAPABILITY_MANIFEST.filter((d) => d.deprecated)
    for (const descriptor of deprecated) {
      const resolved = resolveCapabilityId(descriptor.id)
      assert.exists(resolved, `${descriptor.id} is deprecated with an unresolvable alias`)
      assert.isTrue(resolved!.viaAlias)
      assert.notEqual(resolved!.id, descriptor.id)
      assert.isUndefined(
        capabilityById(resolved!.id)?.deprecated,
        'an alias must land on a live capability, not on another deprecated one'
      )
      // A profile citing it must still boot: that is the whole point of the alias.
      assert.doesNotThrow(() =>
        assertAiConfig(
          withProfiles([
            profile({
              obligations: [
                {
                  id: 'o',
                  framework: 'test',
                  citation: 'a1',
                  title: 't',
                  requires: [{ capability: descriptor.id }],
                },
              ],
            }),
          ])
        )
      )
    }
    // v1 ships nothing deprecated. Asserted rather than assumed so the loop above is
    // known to be vacuous today and known to start biting the moment it is not.
    assert.lengthOf(deprecated, 0)
  })

  test('the alias walk is bounded, so a cycle cannot hang boot', ({ assert }) => {
    // Every published id resolves in bounded time, which is what the hop limit buys.
    for (const id of AI_CAPABILITY_IDS) {
      assert.exists(resolveCapabilityId(id), `${id} did not resolve`)
    }
    assert.isUndefined(resolveCapabilityId('not-an-id'))
  })

  test('every published id has exactly one descriptor and vice versa', ({ assert }) => {
    const described = AI_CAPABILITY_MANIFEST.map((d) => d.id)
    assert.deepEqual([...described].sort(), [...AI_CAPABILITY_IDS].sort())
    assert.lengthOf(new Set(described), described.length, 'a duplicated descriptor id')
  })

  test('every descriptor names a since version at or below the current manifest', ({ assert }) => {
    for (const descriptor of AI_CAPABILITY_MANIFEST) {
      assert.isAtLeast(descriptor.since, 1)
      assert.isAtMost(
        descriptor.since,
        AI_CAPABILITY_MANIFEST_VERSION,
        `${descriptor.id} claims to exist since a manifest version this library does not publish`
      )
    }
  })

  test('an attest capability the pipeline cannot decide carries a hostResponsibility', ({
    assert,
  }) => {
    // The honest-bound rule made mechanical. An `attest` capability with no named
    // responsibility is an obligation that disappears from the report with nobody's
    // name on it, which is the quiet failure this whole design is built to avoid.
    const undecidable = [
      'egress.classification.max',
      'egress.model.tier',
      'egress.model.capability',
      'egress.industry.restricted',
      'egress.algorithm.registered',
      'retention.max_age',
      'audit.replication.offsite',
      'training.optout',
      'disclosure.ai_interaction',
      'disclosure.watermark',
      'explicability.required',
    ]
    for (const id of undecidable) {
      const descriptor = capabilityById(id)
      assert.exists(descriptor, `${id} is no longer published`)
      assert.equal(descriptor!.kind, 'attest')
      assert.isNotEmpty(
        descriptor!.hostResponsibility ?? '',
        `${id} is attest-only and must name what the operator still has to do`
      )
    }
  })

  test('parameter validation rejects the shapes that silently change what is enforced', () => {
    const requiring = (params: unknown, capability = 'egress.provider.allowlist') =>
      withProfiles([
        profile({
          obligations: [
            {
              id: 'o',
              framework: 'test',
              citation: 'a1',
              title: 't',
              requires: [{ capability: capability as never, params: params as never }],
            },
          ],
        }),
      ])

    assertBootFails(requiring(undefined), /params\.providers is required/)
    assertBootFails(requiring({ providers: 'claude' }), /must be an array of non-empty strings/)
    assertBootFails(requiring({ providers: [] }), /must not be empty/)
    // An unknown key alongside a valid one. A typo in a threshold silently changes what
    // is enforced, so it is named rather than ignored.
    assertBootFails(
      requiring({ providers: ['claude'], provider: ['claude'] }),
      /params\.provider is not a parameter of capability/
    )
    assertBootFails(
      requiring({ days: 0 }, 'retention.max_age'),
      /params\.days must be a positive integer/
    )
  })

  test('structural profile mistakes abort boot rather than degrading silently', () => {
    assertBootFails(withProfiles([profile({ id: '' })]), /\.id must be a non-empty string/)
    assertBootFails(
      withProfiles([profile({}), profile({})]),
      /is declared twice; profile ids must be unique/
    )
    assertBootFails(withProfiles([profile({ obligations: [] })]), /must be a non-empty array/)
    assertBootFails(
      withProfiles([
        profile({
          obligations: [
            {
              id: 'o',
              framework: 'a:b',
              citation: 'c',
              title: 't',
              requires: [{ capability: 'audit.chain' }],
            },
          ],
        }),
      ]),
      /must not contain ':'/
    )
    assertBootFails(
      withProfiles([
        profile({
          obligations: [
            {
              id: 'o',
              framework: 'f',
              citation: 'c',
              title: 't',
              requires: [],
            },
          ],
        }),
      ]),
      /requires must be a non-empty array/
    )
    assertBootFails(
      withProfiles([
        profile({
          obligations: [
            {
              id: 'o',
              framework: 'f',
              citation: 'c',
              title: 't',
              effectiveFrom: '2027-01-01',
              effectiveUntil: '2026-01-01',
              requires: [{ capability: 'audit.chain' }],
            },
          ],
        }),
      ]),
      /would never be in force/
    )
    assertBootFails(
      withProfiles([
        profile({
          obligations: [
            {
              id: 'o',
              framework: 'f',
              citation: 'c',
              title: 't',
              effectiveFrom: 'whenever',
              requires: [{ capability: 'audit.chain' }],
            },
          ],
        }),
      ]),
      /is not a parseable ISO date/
    )
  })

  test('applicableProfiles is required and must be a function', () => {
    assertBootFails(
      base({ compliance: { profiles: [] } as never }),
      /applicableProfiles is required and must be a function/
    )
  })

  test('an absent compliance block is inert and boots', ({ assert }) => {
    assert.doesNotThrow(() => assertAiConfig(base({})))
  })
})
