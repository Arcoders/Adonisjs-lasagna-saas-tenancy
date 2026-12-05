import { test } from '@japa/runner'
import { readReplicasCheck } from '../../../../src/health/unpublished/default_checks.js'
import replicaLagCheck from '../../../../src/health/unpublished/replica_lag_check.js'
import { isDoctorInconclusive } from '../../../../src/health/types.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * HLT-02 at the one consumer that runs a doctor check OUTSIDE the doctor.
 *
 * ## THE DEFECT, OBSERVED AND ADMITTED IN A COMMENT
 *
 * **Measured 2026-12-05.** `replica_lag_check.ts` carried this, above a `return []`:
 *
 * > No replicas configured, nothing to check; not an issue.
 *
 * True as a sentence and wrong as a representation. An empty issue list is how that check reports
 * that it looked at every replica and found them all healthy, so a host with NO replicas was
 * spelled identically to a host whose replication is fine. `readReplicasCheck` then turned that
 * into `read_replicas: pass`, and `/readyz` published a measurement of a thing that does not
 * exist. Nobody had to be fooled for this to be wrong: the fold was in the type, and the comment
 * is the author noticing it and having nowhere to put the fact.
 *
 * ## WHY THIS SPEC IS SEPARATE FROM THE AGGREGATION ONE
 *
 * `health_readiness_status.spec.ts` holds what `readiness()` does with a `not-applicable` result.
 * This holds that the two real modules PRODUCE one, which is the half a hand-written fake cannot
 * witness: the arithmetic can be correct over a status no check in the package ever returns.
 */

/** The shape `setConfig` needs, with the replica block the case controls. */
function configWith(tenantReadReplicas: unknown): MultitenancyConfig {
  return {
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    isolation: { driver: 'schema-pg' },
    tenantReadReplicas,
  } as unknown as MultitenancyConfig
}

test.group('HLT-02: the replica check abstains instead of passing', (group) => {
  group.each.setup(() => {
    return () => __resetConfigForTests()
  })

  test('with no replicas configured it RETURNS not-applicable, not an empty list', async ({
    assert,
  }) => {
    setConfig(configWith(undefined))
    const returned = await replicaLagCheck.run({} as never)
    assert.isTrue(
      isDoctorInconclusive(returned),
      'the check answered with issues; an empty list here is the fold this invariant removes'
    )
    assert.equal(isDoctorInconclusive(returned) ? returned.outcome : undefined, 'not-applicable')
  })

  test('an empty hosts array is the same absence, which is how a host spells it in YAML', async ({
    assert,
  }) => {
    setConfig(configWith({ hosts: [] }))
    const returned = await replicaLagCheck.run({} as never)
    assert.isTrue(isDoctorInconclusive(returned))
  })

  test('the readiness bridge carries it across rather than flattening it to pass', async ({
    assert,
  }) => {
    // THE DEFECT'S OWN CASE. This returned `{ status: 'pass', meta: { warnings: 0 } }` before, so
    // `/readyz` reported a healthy read-replica tier on a host that has none.
    setConfig(configWith(undefined))
    const result = await readReplicasCheck()
    assert.notEqual(result.status, 'pass')
    assert.equal(result.status, 'not-applicable')
  })

  test('and it is not reported as a FAILURE either, which would 503 every single-node host', async ({
    assert,
  }) => {
    // The other direction, and the one that would have been caught in a day: refusing readiness
    // because a host does not use an optional dependency takes the whole deployment down.
    setConfig(configWith(undefined))
    const result = await readReplicasCheck()
    assert.notEqual(result.status, 'fail')
  })
})
