import { test } from '@japa/runner'
import {
  DEFAULT_AI_ROUTE_ORDER,
  routeModel,
  type RouteOutcome,
  type RouteSeams,
} from '../../../../src/services/model_router.js'
import type { AiRouteCriterion, ModelCatalogEntry } from '../../../../src/types/model_catalog.js'
import { MAX_AI_ROUTE_PRICE_PROBES } from '../../../../src/constants.js'

/**
 * The router is arithmetic over data, which is what the seam-shaped dependencies
 * buy: every filter it applies is somebody else's decision asked as a question, so
 * a spec can answer those questions directly instead of standing up a residency
 * resolver, a breaker and a price book to make one assertion about ranking.
 */

/** Every seam permissive. Each test turns off exactly the one it is about. */
const OPEN: RouteSeams = {
  isProviderRegistered: () => true,
  allowedModels: () => undefined,
  egressPermitted: () => true,
  circuitState: () => 'closed',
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
        isPriced: async (_provider, model) => {
          asked.push(model)
          return model === 'priced'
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
        isPriced: async () => {
          probes += 1
          return true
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
        isPriced: async () => {
          probes += 1
          return false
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
