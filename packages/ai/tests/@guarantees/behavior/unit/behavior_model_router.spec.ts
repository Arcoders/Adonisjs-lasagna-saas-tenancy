import { test } from '@japa/runner'
import {
  DEFAULT_AI_ROUTE_ORDER,
  routeModel,
  type RouteOutcome,
  type RouteSeams,
} from '../../../../src/egress/model_router.js'
import type { AiRouteCriterion, ModelCatalogEntry } from '../../../../src/config/model_catalog.js'
import { MAX_AI_ROUTE_PRICE_PROBES } from '../../../../src/config/constants.js'

/**
 * The router is arithmetic over data, which is what the seam-shaped dependencies
 * buy: every filter it applies is somebody else's decision asked as a question, so
 * a spec can answer those questions directly instead of standing up a residency
 * resolver, a breaker and a price book to make one assertion about ranking.
 */

/** Every seam permissive. Each test turns off exactly the one it is about. */
const OPEN: RouteSeams = {
  isProviderRegistered: () => true,
  isProviderAllowed: () => true,
  allowedModels: () => undefined,
  egressPermitted: () => true,
  circuitState: () => 'closed',
  rerouteAllowed: () => Promise.resolve(true),
}

/** A fixed clock, so a sunset date is a decision rather than a race with the calendar. */
const TODAY = Date.parse('2026-08-06T12:00:00Z')

function entry(over: Partial<ModelCatalogEntry> & { id: string }): ModelCatalogEntry {
  return { provider: 'claude', capabilities: [], status: 'active', ...over }
}

async function route(options: {
  models: readonly ModelCatalogEntry[]
  requires?: readonly string[]
  named?: string
  images?: readonly string[]
  order?: readonly AiRouteCriterion[]
  seams?: Partial<RouteSeams>
}): Promise<RouteOutcome> {
  return routeModel({
    models: options.models,
    request: {
      tenantId: 'tenant-1',
      requirements: {
        task: 'extract',
        requires: options.requires ?? [],
        declared: options.requires !== undefined,
      },
      named: options.named,
      imageMediaTypes: options.images ?? [],
      order: options.order ?? DEFAULT_AI_ROUTE_ORDER,
    },
    seams: { ...OPEN, now: () => TODAY, ...options.seams },
  })
}

/** The chosen id, or the reason it refused. Keeps the assertions about one thing. */
function chosen(outcome: RouteOutcome): string {
  return outcome.ok ? outcome.choice.entry.id : `refused:${outcome.reason}`
}

test.group('behavior: the model router', () => {
  test('with no criteria declared it does what the catalog order says', async ({ assert }) => {
    // The whole default. Any other one would be this package having an opinion about
    // which model a deployment should prefer, which is what the weighted-score design
    // was refused for having.
    const outcome = await route({
      models: [entry({ id: 'first' }), entry({ id: 'second' })],
    })
    assert.equal(chosen(outcome), 'first')
    assert.isTrue(outcome.ok && outcome.choice.admitted)
  })

  test('a model that cannot do the job is not a candidate', async ({ assert }) => {
    const outcome = await route({
      models: [entry({ id: 'plain' }), entry({ id: 'thinker', capabilities: ['reasoning'] })],
      requires: ['reasoning'],
    })
    assert.equal(chosen(outcome), 'thinker')
  })

  test('a request carrying pictures requires vision without being told', async ({ assert }) => {
    // The answer C.1 promised the catalog would give instead of a flat list of ids in
    // the vision block. The task declared nothing; the images did.
    const outcome = await route({
      models: [entry({ id: 'text-only' }), entry({ id: 'seer', capabilities: ['vision'] })],
      images: ['image/png'],
    })
    assert.equal(chosen(outcome), 'seer')
  })

  test('a model that lists its formats has to accept the ones that arrived', async ({ assert }) => {
    const models = [
      entry({ id: 'png-only', capabilities: ['vision'], acceptedFormats: ['image/png'] }),
      entry({ id: 'anything', capabilities: ['vision'] }),
    ]
    assert.equal(chosen(await route({ models, images: ['image/webp'] })), 'anything')
    // And one that lists nothing takes whatever the image gate admitted, which is the
    // pre-catalog behaviour and stays the default.
    assert.equal(chosen(await route({ models, images: ['image/png'] })), 'png-only')
  })

  test('naming a model the catalog does not declare is refused', async ({ assert }) => {
    const outcome = await route({ models: [entry({ id: 'known' })], named: 'invented' })
    assert.equal(chosen(outcome), 'refused:not_in_catalog')
  })

  test('a retired model is refused rather than quietly rerouted', async ({ assert }) => {
    // The reason it is not rerouted is the whole point: being moved to another model
    // changes the answer and the bill at once, and the caller would see neither happen.
    const outcome = await route({
      models: [
        entry({ id: 'gone', status: 'sunset', statusOn: '2026-01-01' }),
        entry({ id: 'alive' }),
      ],
      named: 'gone',
    })
    assert.equal(chosen(outcome), 'refused:retired')
  })

  test('a sunset dated in the future is still a candidate', async ({ assert }) => {
    // Which is the entire point of announcing one: the operator gets a window, rather
    // than a model disappearing on the morning the vendor turns it off.
    const outcome = await route({
      models: [entry({ id: 'going', status: 'sunset', statusOn: '2099-01-01' })],
    })
    assert.equal(chosen(outcome), 'going')
  })

  test('a preview model is reached only by naming it', async ({ assert }) => {
    const models = [entry({ id: 'beta', status: 'preview' }), entry({ id: 'stable' })]
    assert.equal(chosen(await route({ models })), 'stable')
    assert.equal(chosen(await route({ models, named: 'beta' })), 'beta')
  })

  test('a deprecated model still runs, and says so', async ({ assert }) => {
    const outcome = await route({
      models: [entry({ id: 'old', status: 'deprecated', statusOn: '2026-01-01' })],
    })
    assert.isTrue(outcome.ok && outcome.choice.deprecated)
    assert.equal(chosen(outcome), 'old')
  })

  test('a deprecation dated in the future has not started', async ({ assert }) => {
    // An announcement is not a deprecation. Flagging it would warn every request for
    // as long as the window the announcement exists to give.
    const outcome = await route({
      models: [entry({ id: 'old', status: 'deprecated', statusOn: '2099-01-01' })],
    })
    assert.isFalse(outcome.ok && outcome.choice.deprecated)
  })

  test('an open circuit takes a model out of the running', async ({ assert }) => {
    const outcome = await route({
      models: [entry({ id: 'sick', provider: 'claude' }), entry({ id: 'well', provider: 'kimi' })],
      seams: { circuitState: (name) => (name === 'claude' ? 'open' : 'closed') },
    })
    assert.equal(chosen(outcome), 'well')
  })

  test('every circuit open is answered by the breaker, not by the router', async ({ assert }) => {
    // The distinction the plan insisted must never collapse. "Every model that could
    // serve this is down" and "no model here is capable" are different incidents with
    // different fixes, so the router hands the request to the gate that owns the first
    // one rather than answering 422 for both.
    const outcome = await route({
      models: [entry({ id: 'a' }), entry({ id: 'b' })],
      seams: { circuitState: () => 'open' },
    })
    assert.isTrue(outcome.ok, 'the breaker refuses this, so the router must not')
    assert.isFalse(outcome.ok && outcome.choice.admitted)
    assert.deepEqual(
      outcome.rejected.map((r) => r.reason),
      ['circuit_open', 'circuit_open']
    )
  })

  test('a residency refusal is answered by the residency gate, not by the router', async ({
    assert,
  }) => {
    const outcome = await route({
      models: [entry({ id: 'a' })],
      seams: { egressPermitted: () => false },
    })
    assert.isTrue(outcome.ok)
    assert.isFalse(outcome.ok && outcome.choice.admitted)
  })

  test("nothing capable is the router's own refusal, even when a soft filter also fired", async ({
    assert,
  }) => {
    // The deepest-filter rule. One candidate lost at capability and never reached the
    // breaker; the other reached it and lost there. The blocker is the breaker, so the
    // request goes to it.
    const outcome = await route({
      models: [entry({ id: 'incapable' }), entry({ id: 'down', capabilities: ['reasoning'] })],
      requires: ['reasoning'],
      seams: { circuitState: () => 'open' },
    })
    assert.isTrue(outcome.ok)

    // With no candidate reaching that far, it is the router's refusal after all.
    const nothing = await route({
      models: [entry({ id: 'incapable' })],
      requires: ['reasoning'],
      seams: { circuitState: () => 'open' },
    })
    assert.equal(chosen(nothing), 'refused:missing_capability')
  })

  test('an unregistered provider is never handed back, even as a fallback', async ({ assert }) => {
    // It could refuse nothing downstream: the registry would answer "not registered",
    // which names the wrong fault.
    const outcome = await route({
      models: [entry({ id: 'ghost', provider: 'nowhere' })],
      seams: { isProviderRegistered: () => false, egressPermitted: () => false },
    })
    assert.equal(chosen(outcome), 'refused:provider_unregistered')
  })

  test("a provider's own allowedModels still narrows the catalog", async ({ assert }) => {
    const outcome = await route({
      models: [entry({ id: 'blocked' }), entry({ id: 'permitted' })],
      seams: { allowedModels: () => ['permitted'] },
    })
    assert.equal(chosen(outcome), 'permitted')
  })

  test('the budget filter falls to a model the price book covers', async ({ assert }) => {
    const asked: string[] = []
    const outcome = await route({
      models: [entry({ id: 'unpriced' }), entry({ id: 'priced' })],
      seams: {
        priceVerdict: async (_provider, model) => {
          asked.push(model)
          return model === 'priced' ? 'priced' : 'unpriced'
        },
      },
    })
    assert.equal(chosen(outcome), 'priced')
    assert.deepEqual(asked, ['unpriced', 'priced'], 'probed in rank order, stopping at the first')
  })

  test('a fully priced catalog costs exactly one probe', async ({ assert }) => {
    let probes = 0
    await route({
      models: [entry({ id: 'a' }), entry({ id: 'b' }), entry({ id: 'c' })],
      seams: {
        priceVerdict: async () => {
          probes += 1
          return 'priced'
        },
      },
    })
    assert.equal(probes, 1)
  })

  test('nothing priced is answered by the cost gate, and the probes are bounded', async ({
    assert,
  }) => {
    let probes = 0
    const models = Array.from({ length: MAX_AI_ROUTE_PRICE_PROBES + 4 }, (_, i) =>
      entry({ id: `m${i}` })
    )
    const outcome = await route({
      models,
      seams: {
        priceVerdict: async () => {
          probes += 1
          return 'unpriced'
        },
      },
    })
    assert.equal(probes, MAX_AI_ROUTE_PRICE_PROBES, 'the price book is not an amplifier')
    assert.equal(chosen(outcome), 'm0', 'the top-ranked candidate goes on to be refused there')
  })

  test('status ranks active before deprecated', async ({ assert }) => {
    const outcome = await route({
      models: [
        entry({ id: 'old', status: 'deprecated', statusOn: '2026-01-01' }),
        entry({ id: 'current' }),
      ],
      order: ['status'],
    })
    assert.equal(chosen(outcome), 'current')
  })

  test('context ranks the larger window first, and an undeclared one last', async ({ assert }) => {
    assert.equal(
      chosen(
        await route({
          models: [
            entry({ id: 'small', maxInputTokens: 8_000 }),
            entry({ id: 'big', maxInputTokens: 200_000 }),
          ],
          order: ['context'],
        })
      ),
      'big'
    )
    assert.equal(
      chosen(
        await route({
          models: [entry({ id: 'unstated' }), entry({ id: 'big', maxInputTokens: 200_000 })],
          order: ['context'],
        })
      ),
      'big',
      'a model that states no window cannot win a comparison about window size'
    )
  })

  test('context stays a comparator when a window is undeclared', async ({ assert }) => {
    // The property the first version of this criterion did not have, and the reason
    // it shipped wrong. Calling an undeclared window "neutral" and returning 0 read
    // as principled and is not a strict weak ordering: small ties with unstated,
    // unstated ties with big, and small loses to big. `Array.prototype.sort` is
    // entitled to produce anything from that, and what it produced was the 8k model
    // outranking the 200k one.
    //
    // Two entries can never expose it. Three can, in any order, which is why this
    // walks all six.
    const rows = {
      small: entry({ id: 'small', maxInputTokens: 8_000 }),
      unstated: entry({ id: 'unstated' }),
      big: entry({ id: 'big', maxInputTokens: 200_000 }),
    }
    const permutations: (keyof typeof rows)[][] = [
      ['small', 'unstated', 'big'],
      ['small', 'big', 'unstated'],
      ['unstated', 'small', 'big'],
      ['unstated', 'big', 'small'],
      ['big', 'small', 'unstated'],
      ['big', 'unstated', 'small'],
    ]
    for (const order of permutations) {
      const outcome = await route({
        models: order.map((key) => rows[key]),
        order: ['context'],
      })
      assert.equal(
        chosen(outcome),
        'big',
        `the largest declared window must win whatever order the host wrote: ${order.join(', ')}`
      )
    }
  })

  test('a criterion after context still runs when neither entry declares a window', async ({
    assert,
  }) => {
    // W6. THE DEFECT WAS A NaN AND IT WAS INVISIBLE. `contextKey` answered `-Infinity` for an
    // undeclared window and the criterion was `contextKey(b) - contextKey(a)`, so two entries
    // that both declared none gave `-Infinity - -Infinity`, which is NaN. `compare` tested
    // `verdict !== 0`, NaN is not 0, so it RETURNED the NaN and every criterion after `context`
    // was skipped. Nothing looked wrong afterwards: the engine coerces NaN to +0 and the sort is
    // stable, so the pair tied and ranked by catalog position, which is a plausible answer and
    // the wrong one.
    //
    // Here `plain` is written SECOND and must still win, because `status` is consulted: a
    // deprecation in effect ranks behind an active model. Under the shipped arithmetic the answer
    // was `retiring`, on catalog order, with the operator’s second criterion never read.
    const outcome = await route({
      models: [
        entry({ id: 'retiring', status: 'deprecated', statusOn: '2020-01-01' }),
        entry({ id: 'plain' }),
      ],
      order: ['context', 'status'],
    })
    assert.equal(chosen(outcome), 'plain', 'status was consulted after context tied')
  })

  test('a tie on context is a tie and not a verdict, in both directions', async ({ assert }) => {
    // The same property from the other side: with two windowless entries and NO second
    // criterion, catalog order is the last word and the first-written entry wins. That answer is
    // the same one the defect produced, which is exactly why the case above is the witness and
    // this one is the guard against over-correcting: `descending(undefined, undefined)` has to be
    // 0, not a preference.
    const outcome = await route({
      models: [entry({ id: 'first' }), entry({ id: 'second' })],
      order: ['context'],
    })
    assert.equal(chosen(outcome), 'first')
  })

  test('status ranks on the status in EFFECT, not the word in the file', async ({ assert }) => {
    // Every filter judges the effective status, so the comparator has to as well. A
    // model declared deprecated from a date next year is active today by every other
    // rule in this file, and ranking it behind a genuinely active one on the strength
    // of a word that has not taken effect made the comparator disagree with the
    // filters that had just admitted both.
    const outcome = await route({
      models: [
        entry({ id: 'announced', status: 'deprecated', statusOn: '2099-01-01' }),
        entry({ id: 'plain' }),
      ],
      order: ['status'],
    })
    assert.equal(chosen(outcome), 'announced', 'a deprecation that has not started is not one')
  })

  test('capabilities ranks the least capable model that still qualifies', async ({ assert }) => {
    const outcome = await route({
      models: [
        entry({ id: 'flagship', capabilities: ['reasoning', 'vision', 'tools', 'longContext'] }),
        entry({ id: 'workhorse', capabilities: ['reasoning'] }),
      ],
      requires: ['reasoning'],
      order: ['capabilities'],
    })
    assert.equal(chosen(outcome), 'workhorse')
  })

  test('catalog order is the last word whatever was declared', async ({ assert }) => {
    // Without it, two entries that tie on every declared criterion sort by whatever the
    // engine's sort happens to do, and "deterministic routing" holds until a Node
    // release changes its mind.
    const models = [entry({ id: 'written-first' }), entry({ id: 'written-second' })]
    for (const order of [['status'], ['context'], ['capabilities']] as AiRouteCriterion[][]) {
      assert.equal(chosen(await route({ models, order })), 'written-first', order.join())
    }
  })

  test('which refusal a caller gets never depends on catalog row order', async ({ assert }) => {
    // The defect an adversarial review found, and the reason every checkpoint now has
    // its own ordinal instead of sharing a "stage" with another.
    //
    // Two reasons that shared a number meant the dominant one was whichever candidate
    // the host happened to write first. A sunset row listed before a healthy model on
    // an open breaker answered 410 Gone, which is FATAL, for a provider outage that
    // clears on its own; listed after it, the same state answered the breaker's
    // retryable 503. That is exactly the merge this module's docblock and the
    // published guide both promise cannot happen.
    const retired = entry({ id: 'old', status: 'sunset', statusOn: '2026-01-01' })
    const healthy = entry({ id: 'new' })
    for (const models of [
      [retired, healthy],
      [healthy, retired],
    ]) {
      const outcome = await route({ models, seams: { circuitState: () => 'open' } })
      assert.isTrue(
        outcome.ok,
        'the breaker owns this refusal, so the router hands it a candidate either way'
      )
      assert.equal(chosen(outcome), 'new')
    }

    // Same shape one stage up: an unregistered provider is the router's own refusal,
    // a residency denial is the residency gate's. Whichever row came first, the
    // request has to reach the gate that actually blocked it, or its guard never
    // fires and the caller is told the wrong thing.
    const ghost = entry({ id: 'a', provider: 'ghost' })
    const refused = entry({ id: 'b', provider: 'claude' })
    for (const models of [
      [ghost, refused],
      [refused, ghost],
    ]) {
      const outcome = await route({
        models,
        seams: {
          isProviderRegistered: (name) => name === 'claude',
          egressPermitted: () => false,
        },
      })
      assert.isTrue(outcome.ok, 'the residency gate owns this refusal, not the router')
      assert.equal(chosen(outcome), 'b')
      assert.isFalse(outcome.ok && outcome.choice.admitted)
    }
  })

  test('a refusal says what happened, in both the named and the unnamed case', async ({
    assert,
  }) => {
    // The message is the whole product of an explainable router, and it is easy to
    // write one that reads correctly for the case it was drafted against and inverts
    // for the other. "No model in this catalog is retired" states the opposite of
    // what happened, and an operator who read it would go looking for the wrong thing.
    const models = [entry({ id: 'gone', status: 'sunset', statusOn: '2026-01-01' })]

    const named = await route({ models, named: 'gone' })
    assert.match(named.ok ? '' : named.detail, /the model "gone" is retired/)

    const unnamed = await route({ models })
    assert.match(unnamed.ok ? '' : unnamed.detail, /every model .* is retired/)
    assert.notMatch(
      unnamed.ok ? '' : unnamed.detail,
      /no model .* is retired/,
      'the unnamed refusal must not say the opposite of what happened'
    )
  })

  test('an empty catalog with a task nothing satisfies names the requirement', async ({
    assert,
  }) => {
    const outcome = await route({
      models: [entry({ id: 'plain' })],
      requires: ['reasoning', 'longContext'],
    })
    assert.isFalse(outcome.ok)
    assert.match(
      outcome.ok ? '' : outcome.detail,
      /requires reasoning, longContext/,
      'the refusal has to say what was missing, or an operator has to guess'
    )
  })
})

test.group('behavior: the router and the provider allow-list', () => {
  test('a catalog row whose provider is not allow-listed is refused, not routed', async ({
    assert,
  }) => {
    // The defect this closes. `registerBuiltinProviders` registers the built-ins FROM
    // the allow-list, so for those the two questions agree by accident and this seam
    // looks redundant. A host that registers a custom or BYOK adapter registers it
    // directly, and before this filter existed a catalog row naming that provider was
    // the whole of what it took to have a tenant's document sent to it.
    const outcome = await route({
      models: [entry({ id: 'byok-1', provider: 'acme' })],
      seams: { isProviderAllowed: (name) => name !== 'acme' },
    })

    assert.isFalse(outcome.ok)
    assert.equal(outcome.ok ? '' : outcome.reason, 'provider_not_allowed')
    assert.equal(
      outcome.ok ? '' : outcome.provider,
      'acme',
      'the refusal has to name the provider, or the one deny site cannot say what it refused'
    )
  })

  test('being registered is not being allowed', async ({ assert }) => {
    // Both seams answer about the same provider and they answer differently. The point
    // is that the router asks BOTH: the version before this one asked only the first
    // and treated wiring as permission.
    const outcome = await route({
      models: [entry({ id: 'byok-1', provider: 'acme' })],
      seams: { isProviderRegistered: () => true, isProviderAllowed: () => false },
    })
    assert.equal(chosen(outcome), 'refused:provider_not_allowed')
  })

  test('an allow-listed row further down the catalog still wins', async ({ assert }) => {
    const outcome = await route({
      models: [entry({ id: 'byok-1', provider: 'acme' }), entry({ id: 'ok-1' })],
      seams: { isProviderAllowed: (name) => name === 'claude' },
    })
    assert.equal(chosen(outcome), 'ok-1')
  })

  test('the refusal points at the allow-list, not at the catalog', async ({ assert }) => {
    // Two different operator actions: one adds a catalog row, the other adds a name to
    // `allowedProviders`. A message that conflates them sends somebody to the wrong file.
    const outcome = await route({
      models: [entry({ id: 'byok-1', provider: 'acme' })],
      named: 'byok-1',
      seams: { isProviderAllowed: () => false },
    })
    assert.match(outcome.ok ? '' : outcome.detail, /allowedProviders/)
  })
})

test.group('behavior: crossing to another provider is opt-in, another model is not', () => {
  /** Home is `claude`; `kimi` is the second vendor. */
  const twoProviders = [entry({ id: 'a-1' }), entry({ id: 'k-1', provider: 'kimi' })]
  const claudeIsDown = (name: string): 'open' | 'closed' => (name === 'claude' ? 'open' : 'closed')

  test('another model of the SAME provider needs no consent at all', async ({ assert }) => {
    // Same vendor, same contract, same jurisdiction, same price sheet. Asking anybody
    // for permission to move between two of them would be ceremony, and the consent
    // seam is never even called, which is the assertion that says so.
    //
    // Demonstrated on the price filter rather than the health one, and the reason is
    // worth knowing: a circuit is keyed on the PROVIDER (and its credential), so when
    // one is open every model behind it is out together. The health filter therefore
    // has no same-provider move available to it at all, and every move it can make is
    // a crossing. That is what makes the consent rule the whole of the health filter's
    // behaviour rather than a special case inside it.
    let asked = 0
    const outcome = await route({
      models: [entry({ id: 'a-1' }), entry({ id: 'a-2' })],
      seams: {
        priceVerdict: (_name, model) =>
          Promise.resolve(model === 'a-2' ? ('priced' as const) : ('unpriced' as const)),
        rerouteAllowed: () => {
          asked += 1
          return Promise.resolve(false)
        },
      },
    })

    assert.equal(chosen(outcome), 'a-2')
    assert.equal(asked, 0, 'moving within one provider is routing, and routing asks nobody')
  })

  test('a price-driven crossing on a healthy day asks nobody and is not blocked', async ({
    assert,
  }) => {
    // The regression an adversarial pass caught by executing this, after every gate in
    // the repo had gone green over it. The consent gate was written above the whole
    // walk and keyed only on "is this candidate a different provider", so a deployment
    // whose catalog names two providers and whose price book covers only the second
    // one stopped falling to the second one: `unpriced` on the home row dominated,
    // the priced row was dropped `reroute_not_permitted`, and the request came back
    // 402 `cost_price_unknown` for a model the deployment would never have run.
    //
    // Nothing is down here. Crossing because the price book says so is the operator's
    // own configuration doing its job, and residency judged that provider on the way
    // in; consent is about being moved because something BROKE.
    let asked = 0
    const outcome = await route({
      models: twoProviders,
      seams: {
        priceVerdict: (name) =>
          Promise.resolve(name === 'kimi' ? ('priced' as const) : ('unpriced' as const)),
        rerouteAllowed: () => {
          asked += 1
          return Promise.resolve(false)
        },
      },
    })

    assert.equal(chosen(outcome), 'k-1')
    assert.isTrue(outcome.ok && outcome.choice.admitted)
    assert.equal(asked, 0, 'nothing was down, so there was nothing to consent to')
  })

  test('a price book that CANNOT ANSWER for home arms the consent gate', async ({ assert }) => {
    // Q5's mutant spec, and the defect it reproduces is a fold rather than a bug. `isModelPriced`
    // returned a boolean over three outcomes, so "the price book could not be asked" arrived here
    // as "the price book said no". Two things followed from that one bit being lost: the candidate
    // was reported `unpriced`, which tells an operator their catalog is not priced when the truth
    // is that their price book is down, and the consent gate was never armed, because as far as
    // the router could see nothing had broken. A tenant was then moved to another vendor, admitted,
    // on nobody's authority, during an outage.
    let asked = 0
    const outcome = await route({
      models: twoProviders,
      seams: {
        // `'unavailable'` and NOT a throw, which is the layer this case is about. The seam's
        // contract is to ANSWER, and mapping a price book that throws onto this member is
        // `resolveModelPriceVerdict`'s job, tested where it lives: a seam that throws would make
        // this case pass on an exception propagating rather than on the member being read.
        priceVerdict: (name) =>
          Promise.resolve(name === 'claude' ? ('unavailable' as const) : ('priced' as const)),
        rerouteAllowed: () => {
          asked += 1
          return Promise.resolve(false)
        },
      },
    })

    assert.equal(asked, 1, 'home could not be priced, so the crossing needed consent')
    assert.isTrue(
      outcome.ok === false ||
        (outcome.ok && outcome.choice.entry.provider === 'claude' && !outcome.choice.admitted),
      'without consent the crossing does not win on nobody\u2019s authority'
    )
    const reasons = (outcome.ok ? outcome.rejected : outcome.rejected).map((row) => row.reason)
    assert.include(reasons, 'price_unavailable', 'the drop names the outage, not a decision')
    assert.notInclude(
      reasons,
      'unpriced',
      'a book that could not answer has not said this model is uncovered'
    )
  })

  test('a price book that answers NO for home does not arm the gate', async ({ assert }) => {
    // The other side of the line Q5 draws, so neither member can absorb the other. Same catalog,
    // same crossing, and the only difference is that the book ANSWERED: this model is not covered.
    // Nothing is down, so the crossing is the operator's own configuration doing its job and there
    // is nothing to consent to. This case is what makes the one above about the third member
    // rather than about throwing.
    let asked = 0
    const outcome = await route({
      models: twoProviders,
      seams: {
        priceVerdict: (name) =>
          Promise.resolve(name === 'kimi' ? ('priced' as const) : ('unpriced' as const)),
        rerouteAllowed: () => {
          asked += 1
          return Promise.resolve(false)
        },
      },
    })

    assert.equal(asked, 0)
    assert.equal(chosen(outcome), 'k-1')
    assert.isTrue(outcome.ok && outcome.choice.admitted)
  })

  test('a catalog nothing can be priced for DEMOTES, so the cost gate answers', async ({
    assert,
  }) => {
    // THE WITNESS A PLANT ASKED FOR. Setting `price_unavailable` to `refuses` in the disposition
    // table survived the whole suite, which means nothing held the classification this rail chose.
    // It matters: a price-book outage must come back as the cost gate's 402 `cost_price_unknown`,
    // from the one emission site, naming the model that was actually going to be dialled, rather
    // than as this module refusing with a sentence about a catalog that is perfectly fine. So the
    // walk hands the deepest candidate downstream, un-admitted, exactly as `unpriced` does.
    const outcome = await route({
      models: [entry({ id: 'a-1' }), entry({ id: 'a-2' })],
      seams: { priceVerdict: () => Promise.resolve('unavailable' as const) },
    })

    assert.isTrue(outcome.ok, 'the router does not own this refusal')
    assert.isFalse(outcome.ok ? outcome.choice.admitted : true, 'and it does not admit it either')
    assert.equal(
      outcome.ok ? outcome.choice.entry.id : '',
      'a-1',
      'the top-ranked candidate goes on'
    )
    assert.include(
      outcome.rejected.map((row) => row.reason),
      'price_unavailable'
    )
  })

  test('with consent given, an unavailable home still crosses', async ({ assert }) => {
    // The release valve, so the case above is about CONSENT and not about refusing every outage.
    const outcome = await route({
      models: twoProviders,
      seams: {
        priceVerdict: (name) =>
          Promise.resolve(name === 'claude' ? ('unavailable' as const) : ('priced' as const)),
        rerouteAllowed: () => Promise.resolve(true),
      },
    })

    assert.equal(chosen(outcome), 'k-1')
    assert.isTrue(outcome.ok && outcome.choice.admitted)
  })

  test('the same crossing IS gated once the preferred provider is the one that is down', async ({
    assert,
  }) => {
    // The other side of the same line, so neither can be widened without the other
    // failing. Identical catalog and identical price book; the only difference is that
    // home is now unhealthy, which is precisely the condition consent is about.
    const outcome = await route({
      models: twoProviders,
      seams: {
        circuitState: claudeIsDown,
        priceVerdict: (name) =>
          Promise.resolve(name === 'kimi' ? ('priced' as const) : ('unpriced' as const)),
        rerouteAllowed: () => Promise.resolve(false),
      },
    })

    assert.isTrue(outcome.ok)
    assert.equal(outcome.ok ? outcome.choice.entry.provider : '', 'claude')
    assert.isFalse(outcome.ok ? outcome.choice.admitted : true)
  })

  test('without consent, a healthy second PROVIDER is not chosen', async ({ assert }) => {
    // The defect, reproduced. Before this, the health filter simply dropped the
    // unhealthy row and the second vendor won, admitted, on nobody's authority.
    const outcome = await route({
      models: twoProviders,
      seams: { circuitState: claudeIsDown, rerouteAllowed: () => Promise.resolve(false) },
    })

    assert.isTrue(outcome.ok)
    assert.equal(
      outcome.ok ? outcome.choice.entry.id : '',
      'a-1',
      'it hands back the provider that is actually down, so the breaker answers about that'
    )
    assert.isFalse(
      outcome.ok ? outcome.choice.admitted : true,
      'admitted:false is what tells the caller a downstream gate is about to refuse'
    )
    assert.deepEqual(
      [...outcome.rejected.map((r) => r.reason)].sort(),
      ['circuit_open', 'reroute_not_permitted'],
      'the audit says both what was down and what was declined, or the decision cannot be read back'
    )
  })

  test('with consent, the healthy second provider serves it', async ({ assert }) => {
    const outcome = await route({
      models: twoProviders,
      seams: { circuitState: claudeIsDown, rerouteAllowed: () => Promise.resolve(true) },
    })
    assert.equal(chosen(outcome), 'k-1')
    assert.isTrue(outcome.ok && outcome.choice.admitted)
  })

  test('consent is asked at most once, however many candidates there are', async ({ assert }) => {
    // It is host code, asked on the path of an outage. Asking per candidate would fan
    // one request out across somebody's database at the worst possible moment, and
    // would let two candidates in one request be judged against two answers.
    let asked = 0
    await route({
      models: [
        entry({ id: 'a-1' }),
        entry({ id: 'k-1', provider: 'kimi' }),
        entry({ id: 'k-2', provider: 'kimi' }),
        entry({ id: 'd-1', provider: 'deepseek' }),
      ],
      seams: {
        circuitState: () => 'open',
        rerouteAllowed: () => {
          asked += 1
          return Promise.resolve(false)
        },
      },
    })
    assert.equal(asked, 1)
  })

  test('a healthy request never asks for consent', async ({ assert }) => {
    let asked = 0
    const outcome = await route({
      models: twoProviders,
      seams: {
        rerouteAllowed: () => {
          asked += 1
          return Promise.resolve(true)
        },
      },
    })
    assert.equal(chosen(outcome), 'a-1')
    assert.equal(asked, 0, 'a normal day must not cost a lookup in the host database')
  })

  test('a declined re-route never becomes the dominant reason', async ({ assert }) => {
    // Load-bearing. `reroute_not_permitted` demotes rather than refuses, so if it could
    // dominate, the hand-back would be the candidate carrying it: the very provider
    // consent was withheld for, passed to a chain that would go on to dial it.
    const outcome = await route({
      models: twoProviders,
      seams: { circuitState: claudeIsDown, rerouteAllowed: () => Promise.resolve(false) },
    })
    assert.notEqual(outcome.ok ? '' : outcome.reason, 'reroute_not_permitted')
    assert.equal(
      outcome.ok ? outcome.choice.entry.provider : '',
      'claude',
      'the hand-back must never be a provider the tenant declined to cross to'
    )
  })

  test('the answer does not depend on which provider the host listed first', async ({ assert }) => {
    // The spec the adversarial panel said all five of its findings would have had to
    // survive, applied to the new filter: the same state written in both row orders.
    const forward = await route({
      models: twoProviders,
      seams: { circuitState: claudeIsDown, rerouteAllowed: () => Promise.resolve(false) },
    })
    const reverse = await route({
      models: [...twoProviders].reverse(),
      seams: {
        // Home is kimi now, because it ranks first. Kimi down and claude healthy is the
        // mirror image, and the answer has to be the mirror image rather than a third thing.
        circuitState: (name) => (name === 'kimi' ? 'open' : 'closed'),
        rerouteAllowed: () => Promise.resolve(false),
      },
    })

    assert.equal(forward.ok ? forward.choice.entry.provider : '', 'claude')
    assert.equal(reverse.ok ? reverse.choice.entry.provider : '', 'kimi')
    assert.isFalse(forward.ok ? forward.choice.admitted : true)
    assert.isFalse(reverse.ok ? reverse.choice.admitted : true)
  })
})

test.group('behavior: the hand-back is the candidate that actually failed', () => {
  test('a residency refusal before an outage hands back the OUTAGE, not the posture', async ({
    assert,
  }) => {
    // The dominance rule says the candidate that got furthest names the blocker, and
    // the circuit is deeper than residency. The hand-back used to be a separate search
    // for "the first candidate that cleared the hard filters", which returned the
    // residency row, so the client got a 403 about a posture that was never what stood
    // between this request and an answer.
    const outcome = await route({
      models: [entry({ id: 'refused-1' }), entry({ id: 'down-1', provider: 'kimi' })],
      seams: {
        egressPermitted: (_name, model) => model !== 'refused-1',
        circuitState: () => 'open',
        rerouteAllowed: () => Promise.resolve(true),
      },
    })

    assert.isTrue(outcome.ok)
    assert.equal(outcome.ok ? outcome.choice.entry.id : '', 'down-1')
    assert.isFalse(outcome.ok ? outcome.choice.admitted : true)
  })

  test('and it still hands back the posture when the posture IS the deepest', async ({
    assert,
  }) => {
    const outcome = await route({
      models: [entry({ id: 'refused-1' })],
      seams: { egressPermitted: () => false },
    })
    assert.isTrue(outcome.ok)
    assert.equal(outcome.ok ? outcome.choice.entry.id : '', 'refused-1')
    assert.isFalse(outcome.ok ? outcome.choice.admitted : true)
  })

  test('a candidate nothing could price comes back unadmitted, not admitted', async ({
    assert,
  }) => {
    // It used to fall through to `ranked[0]` with `admitted: true`, which is a claim
    // that every filter admitted it and was false. The cost gate refused it either way
    // so nothing visible broke; the flag is read now by chat's re-route, where
    // "admitted" is what decides whether there is anywhere better to be.
    const outcome = await route({
      models: [entry({ id: 'a-1' }), entry({ id: 'a-2' })],
      seams: { priceVerdict: () => Promise.resolve('unpriced' as const) },
    })

    assert.isTrue(outcome.ok)
    assert.equal(outcome.ok ? outcome.choice.entry.id : '', 'a-1')
    assert.isFalse(outcome.ok ? outcome.choice.admitted : true)
  })
})
