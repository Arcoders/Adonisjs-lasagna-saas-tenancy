import { test } from '@japa/runner'
import { requiredRun } from '../../../../src/required_run.js'
import { realPgRequired, failLoudIfRealPgRequired } from '../../../../src/real_pg.js'
import { faultInfraRequired, failLoudIfFaultInfraRequired } from '../../../../src/fault_infra.js'
import { evalSetRequired, failLoudIfEvalSetRequired } from '../../../../src/eval_set.js'

/**
 * `REQUIRE_REAL_PG`, `REQUIRE_FAULT_INFRA` and `REQUIRE_EVAL_SET` are now three
 * instances of one factory instead of three copies of the same twelve lines. Two
 * things have to stay true for that to be an improvement rather than a rename:
 *
 *  - The env reading is exact. `required()` must answer to `1` and `true` and to
 *    nothing else, because the failure mode of a loose read is a gate that reports
 *    itself armed on `REQUIRE_EVAL_SET=0` and a gate that stays silent on a typo.
 *  - The three messages stay DISTINCT. Folding shared machinery is where copy
 *    drifts to whichever instance was written first, and a chaos run that fails
 *    with "a real-Postgres proof cannot run" sends the reader to the wrong tier.
 *    So the wording is asserted per instance, not just its presence.
 */

/** The error a call threw, so the message can be asserted on. `assert.throws`
 *  returns void, so a cast off it is a lie the typechecker rightly refuses. */
function caught(fn: () => unknown): Error {
  try {
    fn()
  } catch (error) {
    return error as Error
  }
  throw new Error('expected a throw, and nothing was thrown')
}

/** Run `fn` with `name` set to `value` (or deleted), restoring the prior value. */
function withEnv(name: string, value: string | undefined, fn: () => void): void {
  const previous = process.env[name]
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
  try {
    fn()
  } finally {
    if (previous === undefined) delete process.env[name]
    else process.env[name] = previous
  }
}

const POLICIES = [
  {
    envVar: 'REQUIRE_REAL_PG',
    required: realPgRequired,
    failLoud: failLoudIfRealPgRequired,
    proof: 'a real-Postgres proof cannot run',
  },
  {
    envVar: 'REQUIRE_FAULT_INFRA',
    required: faultInfraRequired,
    failLoud: failLoudIfFaultInfraRequired,
    proof: 'a fault-injection proof cannot run',
  },
  {
    envVar: 'REQUIRE_EVAL_SET',
    required: evalSetRequired,
    failLoud: failLoudIfEvalSetRequired,
    proof: 'a model-evaluation run cannot run',
  },
] as const

test.group('requiredRun: the env reading', () => {
  test('answers only to 1 and true', ({ assert }) => {
    const policy = requiredRun('LASAGNA_TEST_REQUIRED_RUN', { proof: 'p', because: 'B.' })
    for (const value of ['1', 'true']) {
      withEnv('LASAGNA_TEST_REQUIRED_RUN', value, () => assert.isTrue(policy.required()))
    }
    for (const value of [undefined, '', '0', 'false', 'TRUE', 'yes', 'on', ' 1']) {
      withEnv('LASAGNA_TEST_REQUIRED_RUN', value, () => assert.isFalse(policy.required()))
    }
  })

  test('reads the environment on every call, never at construction', ({ assert }) => {
    // The factory runs at module load, which for the three real policies is before
    // a runner has had a chance to set anything. A value captured in the closure
    // would make every gate read whatever the environment happened to be at import.
    const policy = requiredRun('LASAGNA_TEST_LATE_SET', { proof: 'p', because: 'B.' })
    assert.isFalse(policy.required())
    withEnv('LASAGNA_TEST_LATE_SET', '1', () => assert.isTrue(policy.required()))
  })

  test('failLoudIfRequired is a no-op while the gate is unset', ({ assert }) => {
    const policy = requiredRun('LASAGNA_TEST_UNSET', { proof: 'p', because: 'B.' })
    withEnv('LASAGNA_TEST_UNSET', undefined, () => {
      assert.doesNotThrow(() => policy.failLoudIfRequired('nothing is here'))
    })
  })

  test('the thrown message names the gate, the detail and the shared refusal', ({ assert }) => {
    const policy = requiredRun('LASAGNA_TEST_ARMED', {
      proof: 'widget proof',
      because: 'A required widget run must not self-skip.',
    })
    withEnv('LASAGNA_TEST_ARMED', '1', () => {
      const message = caught(() => policy.failLoudIfRequired('no widget on this host')).message
      assert.include(message, 'LASAGNA_TEST_ARMED is set')
      assert.include(message, 'a widget proof cannot run: no widget on this host.')
      assert.include(message, 'A required widget run must not self-skip.')
      assert.include(message, 'Refusing to pass by skipping.')
    })
  })
})

test.group('the three shipped policies', () => {
  test('each reads its own env var and no other', ({ assert }) => {
    for (const policy of POLICIES) {
      withEnv(policy.envVar, '1', () => {
        assert.isTrue(policy.required(), `${policy.envVar} should be armed`)
        for (const other of POLICIES) {
          if (other.envVar === policy.envVar) continue
          // Not merely "the other is false": the failure this catches is two
          // instances sharing one closed-over env name, which would arm all three.
          withEnv(other.envVar, undefined, () =>
            assert.isFalse(other.required(), `${other.envVar} armed by ${policy.envVar}`)
          )
        }
      })
    }
  })

  test('each fails loud with wording that names its own tier', ({ assert }) => {
    const messages: string[] = []
    for (const policy of POLICIES) {
      withEnv(policy.envVar, '1', () => {
        const message = caught(() => policy.failLoud('the dependency is absent')).message
        assert.include(message, policy.envVar)
        assert.include(message, policy.proof)
        assert.include(message, 'Refusing to pass by skipping.')
        messages.push(message)
      })
    }
    // Anti-drift: three gates, three distinct explanations. If a future edit points
    // two of them at the same copy, this is what notices.
    assert.lengthOf(new Set(messages), POLICIES.length)
  })
})
