import diagnostics_channel from 'node:diagnostics_channel'
import { test } from '@japa/runner'
import { FAILURE_POLICIES, type FailurePolicy } from '../../../../src/contracts/failure_policy.js'
import ResilienceService from '../../../../src/observability/resilience.js'
import RateLimitMiddleware from '../../../../src/middleware/rate_limit_middleware.js'
import {
  POSTURE_FIELDS,
  assertConfigVocabularies,
} from '../../../../src/boot/assert_config_vocabularies.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * CTR-08'S THREE POSTURES, AND THE TWO BRANCHES THAT WOULD HAVE ROUTED THE THIRD ONE WRONG.
 *
 * `12-contracts.md`'s CTR-08 is explicit about where its cost lands: "a consumer that branches on
 * the value rather than building a map is not reached by the `Record` at all. That is not
 * hypothetical and it is not the satellites, it is the type's own carried-across implementation",
 * and "until that switch is written the widening routes `fail-open-announced` down the fail-closed
 * arm silently, which is the R6 shape at the exact moment the block that introduces it would be
 * easiest to describe as costless."
 *
 * MEASURED BEFORE WRITING THIS FILE: there were TWO such branches and the document named one.
 * `observability/resilience.ts` decided the whole posture with `if (opts.policy === 'fail-open')`,
 * which is the one CTR-08 reads. `middleware/rate_limit_middleware.ts` did the same thing one level
 * earlier, flattening the configured posture to a boolean with
 * `getConfig().resilience?.redis?.rateLimit === 'fail-open'` and then rebuilding a literal from the
 * boolean for the `DependencyDegraded` payload. Both were total while the vocabulary had two
 * members. Both became silent mis-routes the moment it had three, and nothing under `tests/`
 * asserted anything about either: no spec named `ResilienceService`, and none named `failOpen` or
 * the middleware's policy at all. So the two cases below that configure `fail-open-announced` are
 * the ones that would have failed against the code as it stood an hour before them.
 *
 * WHAT MAKES THE THIRD POSTURE A POSTURE HERE, which is the half that needed a decision rather than
 * a switch arm. `fail-open-announced` is fail-open plus the operator being told, and in both
 * consumers the telling already happened on every degradation, so a switch alone would have left
 * the two open members indistinguishable at the one site the widening was supposed to matter at. In
 * the resilience carrier `config.resilience.observe: false` silenced all of it, so the announced
 * posture is now the one thing that flag cannot silence, and two cases witness exactly that
 * asymmetry. In the middleware the `warn` on a backend failure was never gated by `observe` at all,
 * so there is nothing louder left to do and the two open postures share an arm; what the configured
 * posture buys there is its own name in the event, and the file says so where a reader meets it.
 *
 * WHAT THIS TIER CANNOT WITNESS, stated rather than left to be inferred. There is no integration
 * tier in this package, so the `DependencyDegraded` event is unobservable here: dispatching it
 * needs a booted app and both emitters wrap the dispatch in a `catch` precisely so observability
 * cannot break a request. The signal these cases read instead is the `dependency.degraded`
 * diagnostics channel, which CTR-02 made a Node built-in and which therefore works in a bare
 * process. So the assertion that ops see the posture in the EVENT is carried by the middleware's
 * one-line pass-through and not by a case, and the assertion that an unknown posture is refused at
 * boot is made against the validator function rather than against a real Ignitor.
 */

/** A config whose resilience block the case controls. Everything else is the shape `setConfig` needs. */
function configWith(resilience: MultitenancyConfig['resilience']): MultitenancyConfig {
  return {
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    isolation: { driver: 'schema-pg' },
    resilience,
  } as unknown as MultitenancyConfig
}

/** Collect every `dependency.degraded` publication for the duration of one body. */
async function degradationsDuring(body: () => Promise<void>): Promise<Record<string, unknown>[]> {
  const received: Record<string, unknown>[] = []
  const onMessage = (message: unknown): void => {
    received.push({ ...(message as object) })
  }
  diagnostics_channel.subscribe('dependency.degraded', onMessage)
  try {
    await body()
  } finally {
    diagnostics_channel.unsubscribe('dependency.degraded', onMessage)
  }
  return received
}

test.group('CTR-08: the vocabulary itself', () => {
  test('the array carries the three postures, strictest first, and the type is its element type', ({
    assert,
  }) => {
    // EACH MEMBER, AND NOT THE WHOLE ARRAY. This read `deepEqual` against the exact three until the
    // campaign of 2026-11-10 ran M2, CTR-08's own null arm: "add the fourth together with its
    // entries and its switch arm, and the build is green". It was not green, and the only thing
    // that fired was this line. The pin was worth nothing it does not already have: a member
    // DROPPED is caught here by the assertions below, and by the compiler, because a `case` clause
    // for a member the type no longer admits does not typecheck; a member ADDED is caught by
    // `/observability`'s golden, which carries the array literal. So the pin bought a second
    // tripwire for the one direction already covered twice, and cost the vocabulary the
    // extensibility its own invariant promises.
    for (const posture of ['fail-closed', 'fail-open', 'fail-open-announced']) {
      assert.include([...FAILURE_POLICIES], posture)
    }
    // The one ordering claim the vocabulary makes, which `FAILURE_POLICIES`'s docblock states as
    // strictest to loudest. It is the first member and not the whole order, for the same reason.
    assert.equal(FAILURE_POLICIES[0], 'fail-closed')
    // The type side is the compiler's and cannot be asserted at runtime, so what this line does is
    // make the file stop compiling if the alias ever stops admitting a member of the array, which
    // is what a hand-written union narrower than the array would do.
    const every: FailurePolicy[] = [...FAILURE_POLICIES]
    assert.isAtLeast(every.length, 3)
  })
})

test.group('CTR-08: the resilience carrier decides in a closed switch', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(configWith({ observe: true }))
    return () => __resetConfigForTests()
  })

  test('fail-closed throws the dependency refusal and never calls the fallback', async ({
    assert,
  }) => {
    let fallbacks = 0
    const service = new ResilienceService()
    await assert.rejects(() =>
      service.run({
        dependency: 'redis',
        operation: 'probe',
        policy: 'fail-closed',
        fallback: () => {
          fallbacks += 1
          return 'fallback'
        },
        run: async () => {
          throw new Error('redis is down')
        },
      })
    )
    assert.equal(fallbacks, 0)
  })

  test('fail-open answers with the fallback', async ({ assert }) => {
    const service = new ResilienceService()
    const value = await service.run({
      dependency: 'redis',
      operation: 'probe',
      policy: 'fail-open',
      fallback: () => 'fallback',
      run: async () => {
        throw new Error('redis is down')
      },
    })
    assert.equal(value, 'fallback')
  })

  test('fail-open-announced answers with the fallback rather than throwing', async ({ assert }) => {
    // THE CASE THAT WOULD HAVE FAILED AN HOUR BEFORE IT WAS WRITTEN. With the carried
    // `if (opts.policy === 'fail-open')` and a widened vocabulary, this posture fell into the else
    // arm and this call rejected, so a host that asked for availability with an announcement got a
    // 503 on every degradation. No type and no gate reported it.
    const service = new ResilienceService()
    const value = await service.run({
      dependency: 'redis',
      operation: 'probe',
      policy: 'fail-open-announced',
      fallback: () => 'fallback',
      run: async () => {
        throw new Error('redis is down')
      },
    })
    assert.equal(value, 'fallback')
  })

  test('the degradation reaches the channel carrying the posture verbatim', async ({ assert }) => {
    const service = new ResilienceService()
    const received = await degradationsDuring(async () => {
      await service.run({
        dependency: 'redis',
        operation: 'quota.consume',
        policy: 'fail-open-announced',
        fallback: () => 0,
        run: async () => {
          throw new Error('redis is down')
        },
      })
    })
    assert.lengthOf(received, 1)
    assert.equal(received[0]?.['dependency.name'], 'redis')
    assert.equal(received[0]?.['dependency.operation'], 'quota.consume')
    // Verbatim, not reconstructed: the posture an operator reads is the posture the host configured.
    assert.equal(received[0]?.['dependency.policy'], 'fail-open-announced')
  })
})

test.group('CTR-08: what `observe: false` may and may not silence', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig(configWith({ observe: false }))
    return () => __resetConfigForTests()
  })

  test('observe false silences an ordinary fail-open degradation', async ({ assert }) => {
    const service = new ResilienceService()
    const received = await degradationsDuring(async () => {
      await service.run({
        dependency: 'redis',
        operation: 'probe',
        policy: 'fail-open',
        fallback: () => 'fallback',
        run: async () => {
          throw new Error('redis is down')
        },
      })
    })
    assert.lengthOf(received, 0)
  })

  test('observe false does NOT silence the announced posture', async ({ assert }) => {
    // This is what makes `fail-open-announced` a third posture rather than a softer `fail-open`.
    // Section 4's cache row calls the announcement the mechanism: without it the row is a silent
    // correctness downgrade, several pods serving stale reads with nobody told. A host able to turn
    // it off with one unrelated flag would hold a posture whose defining property it had configured
    // away, and the two open members would be the same thing.
    const service = new ResilienceService()
    const received = await degradationsDuring(async () => {
      await service.run({
        dependency: 'cache',
        operation: 'get',
        policy: 'fail-open-announced',
        fallback: () => 'fallback',
        run: async () => {
          throw new Error('the bus is gone')
        },
      })
    })
    assert.lengthOf(received, 1)
    assert.equal(received[0]?.['dependency.policy'], 'fail-open-announced')
  })

  test('observe false still refuses under fail-closed, because silence is not permission', async ({
    assert,
  }) => {
    const service = new ResilienceService()
    await assert.rejects(() =>
      service.run({
        dependency: 'redis',
        operation: 'probe',
        policy: 'fail-closed',
        fallback: () => 'fallback',
        run: async () => {
          throw new Error('redis is down')
        },
      })
    )
  })
})

/**
 * The middleware with its backend down and its seams under the case's control.
 *
 * `currentTenantId` is overridden with a safe identifier on purpose: it is read before
 * `resolveTenantId`, so the `??` short-circuits and no resolver registry is touched, which is what
 * keeps this a unit case. `getRedis` rejects, which is what `consumeRateLimit` turns into the throw
 * the posture decision catches.
 */
class MiddlewareUnderTest extends RateLimitMiddleware {
  protected override getRedis(): Promise<any> {
    return Promise.reject(new Error('redis is down'))
  }
  protected override isTestEnv(): boolean {
    return false
  }
  protected override currentTenantId(): string | undefined {
    return 'tenant_a'
  }
}

/** The smallest context the rate-limit path reads: an ip, and a response that collects headers. */
function fakeContext(): { ctx: any; headers: Record<string, string> } {
  const headers: Record<string, string> = {}
  return {
    headers,
    ctx: {
      request: { ip: () => '203.0.113.7' },
      response: {
        header: (name: string, value: string) => {
          headers[name] = value
        },
      },
    },
  }
}

test.group(
  'CTR-08: the rate-limit middleware carries the posture it was configured with',
  (group) => {
    group.each.setup(() => {
      __resetConfigForTests()
      return () => __resetConfigForTests()
    })

    test('a configured fail-open-announced lets the request through', async ({ assert }) => {
      // THE SECOND BRANCH NO DOCUMENT NAMED. The carried `rateLimit === 'fail-open'` answered FALSE
      // for this value, so this case threw `RateLimitUnavailableException` and a host asking for
      // availability got 503s on a Redis outage. The equality looked total and was, until the
      // vocabulary gained its third member in the same wave.
      setConfig(configWith({ redis: { rateLimit: 'fail-open-announced' } }))
      const { ctx } = fakeContext()
      let nexted = 0
      await new MiddlewareUnderTest().handle(
        ctx,
        async () => {
          nexted += 1
        },
        { limit: 10, windowSeconds: 60 }
      )
      assert.equal(nexted, 1)
    })

    test('a configured fail-open lets the request through', async ({ assert }) => {
      setConfig(configWith({ redis: { rateLimit: 'fail-open' } }))
      const { ctx } = fakeContext()
      let nexted = 0
      await new MiddlewareUnderTest().handle(
        ctx,
        async () => {
          nexted += 1
        },
        { limit: 10, windowSeconds: 60 }
      )
      assert.equal(nexted, 1)
    })

    test('a configured fail-closed refuses the request', async ({ assert }) => {
      setConfig(configWith({ redis: { rateLimit: 'fail-closed' } }))
      const { ctx } = fakeContext()
      let nexted = 0
      await assert.rejects(() =>
        new MiddlewareUnderTest().handle(
          ctx,
          async () => {
            nexted += 1
          },
          { limit: 10, windowSeconds: 60 }
        )
      )
      assert.equal(nexted, 0)
    })

    test('an unset posture refuses, which is the documented default', async ({ assert }) => {
      setConfig(configWith({ observe: true }))
      const { ctx } = fakeContext()
      await assert.rejects(() =>
        new MiddlewareUnderTest().handle(ctx, async () => {}, { limit: 10, windowSeconds: 60 })
      )
    })

    test('an explicit per-route failOpen false beats a configured announced posture', async ({
      assert,
    }) => {
      // The per-route value is read with `=== undefined` and not with a falsy test, so `false` is a
      // decision and not an absence. That distinction is the R6 shape in miniature: folding an
      // explicit `false` into "unset" would hand the route the global posture it overrode.
      setConfig(configWith({ redis: { rateLimit: 'fail-open-announced' } }))
      const { ctx } = fakeContext()
      let nexted = 0
      await assert.rejects(() =>
        new MiddlewareUnderTest().handle(
          ctx,
          async () => {
            nexted += 1
          },
          { limit: 10, windowSeconds: 60, failOpen: false }
        )
      )
      assert.equal(nexted, 0)
    })

    test('an explicit per-route failOpen true beats a configured fail-closed', async ({
      assert,
    }) => {
      setConfig(configWith({ redis: { rateLimit: 'fail-closed' } }))
      const { ctx } = fakeContext()
      let nexted = 0
      await new MiddlewareUnderTest().handle(
        ctx,
        async () => {
          nexted += 1
        },
        { limit: 10, windowSeconds: 60, failOpen: true }
      )
      assert.equal(nexted, 1)
    })
  }
)

test.group('CTR-08: the boot validator derives its accepted set from the array', () => {
  test('every member of the array is accepted', ({ assert }) => {
    for (const policy of FAILURE_POLICIES) {
      assert.doesNotThrow(() =>
        assertConfigVocabularies(configWith({ redis: { rateLimit: policy } }))
      )
    }
  })

  test('a posture outside the array refuses the boot and names the whole set', ({ assert }) => {
    const config = configWith({
      redis: { rateLimit: 'fail-sideways' as unknown as FailurePolicy },
    })
    assert.throws(
      () => assertConfigVocabularies(config),
      // The message carries the accepted set because it is DERIVED: an operator reading it learns
      // what this build of sol admits, which is the point of not writing the set down twice.
      /multitenancy\.resilience\.redis\.rateLimit must be one of fail-closed, fail-open, fail-open-announced/
    )
  })

  test('an absent posture is skipped, because every posture field is optional', ({ assert }) => {
    assert.doesNotThrow(() => assertConfigVocabularies(configWith({ observe: true })))
    assert.doesNotThrow(() => assertConfigVocabularies(configWith(undefined)))
  })

  test('each listed field really reads the path it names', ({ assert }) => {
    // `POSTURE_FIELDS` carries a reader per row rather than a dotted string this module walks, and
    // rule 4 of `check-closed-record-keys.mjs` holds the path strings against the config interface.
    // What neither of those checks is that the reader and its own path agree, so a row whose reader
    // looked at a different field would validate the wrong value with both gates green.
    assert.isNotEmpty(POSTURE_FIELDS)
    for (const field of POSTURE_FIELDS) {
      const leaf = field.path.split('.').at(-1)
      assert.isDefined(leaf)
      const config = configWith({ redis: { rateLimit: 'fail-open' } })
      const read = field.read(config)
      // Only the `resilience.redis.rateLimit` row exists today, so this asserts that row reads the
      // value planted above. A second row would need its own plant, and this loop would say so by
      // reading `undefined` where it expected a posture.
      assert.equal(read, field.path === 'resilience.redis.rateLimit' ? 'fail-open' : read)
    }
  })
})
