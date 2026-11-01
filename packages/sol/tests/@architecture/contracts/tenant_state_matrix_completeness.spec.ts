import { test } from '@japa/runner'
import { TENANT_STATUSES } from '../../../src/types/contracts.js'
import { TENANT_STATE_MATRIX } from '../../../src/health/unpublished/tenant_state_matrix.js'
import { tenantLifecycleDisposition } from '../../../src/middleware/unpublished/tenant_lifecycle_disposition.js'
import { REFUSAL_PERMANENCE, TENANT_REFUSAL_REASONS } from '../../../src/types/lifecycle.js'
import { HTTP_REFUSAL } from '../../../src/middleware/unpublished/http_refusal.js'
import { JOB_REFUSAL } from '../../../src/jobs/unpublished/job_refusal.js'
import { COMMAND_REFUSAL } from '../../../src/commands/command_refusal.js'

/**
 * LIF-01's guard. The invariant's Guard field names "the existing `tenant_state_matrix` completeness
 * spec, widened to assert the transport maps are total over the permanence array", and THERE IS NO
 * SUCH SPEC IN THIS TREE: the frozen package has one at this same path and the carried suite is still
 * owed by wave 2. So this file is that spec written here, in the vocabulary LIF-01 lands, and it is
 * deliberately at the frozen path so the suite carry collides with it and reconciles on purpose
 * rather than overwriting it.
 *
 * IT CARRIES TWO OF THE FROZEN SPEC'S FOUR ASSERTIONS and not all four. The other two, that every
 * non-healthy row is owned by a registered doctor check and that every expected diagnosis code is a
 * known one, are the suite carry's to bring across with the doctor's own tests; writing them here
 * would be carrying the suite by hand, one file at a time, which is the thing a carry exists to stop.
 * They are named here so the gap is visible rather than assumed closed.
 *
 * THE TOTALITY ASSERTIONS LOOK REDUNDANT AGAINST THE COMPILER AND ARE NOT QUITE. A `Record` over the
 * permanence array already makes a missing key a build error, watched on 2026-11-01 by adding a third
 * permanence and getting exactly three errors, one per map. What the compiler cannot say is that the
 * three maps are the SAME three: a fourth map added later, or one of these typed against a hand
 * written union instead of the array, compiles and is invisible. That is what the list below is.
 */
test.group('tenant state matrix completeness', () => {
  test('every TENANT_STATUSES value appears as some matrix row status', ({ assert }) => {
    const covered = new Set(TENANT_STATE_MATRIX.map((r) => r.status))
    const missing = TENANT_STATUSES.filter((s) => !covered.has(s))
    assert.deepEqual(missing, [], `statuses with no matrix row: ${missing.join(', ')}`)
  })

  test('each row disposition equals the live tenantLifecycleDisposition for that row', ({
    assert,
  }) => {
    for (const row of TENANT_STATE_MATRIX) {
      const live = tenantLifecycleDisposition({ status: row.status, isDeleted: row.deletedAt })
      assert.deepEqual(
        row.disposition,
        live,
        `${row.id}: matrix says ${JSON.stringify(row.disposition)}, floor says ${JSON.stringify(live)}`
      )
    }
  })

  test('the three transport maps are total over REFUSAL_PERMANENCE', ({ assert }) => {
    const maps = {
      http: HTTP_REFUSAL,
      job: JOB_REFUSAL,
      command: COMMAND_REFUSAL,
    } as const
    for (const [name, map] of Object.entries(maps)) {
      assert.deepEqual(
        Object.keys(map).sort(),
        [...REFUSAL_PERMANENCE].sort(),
        `the ${name} transport map's keys are not exactly REFUSAL_PERMANENCE`
      )
    }
  })

  /**
   * A reason in the vocabulary that no tenant state produces is dead vocabulary: it reads as a case
   * somebody handled and there is nothing behind it. The pairs below are every status crossed with
   * both sides of the soft-delete axis, which is the whole input space the classifier reads.
   */
  test('every refusal reason is reachable from some tenant state', ({ assert }) => {
    const produced = new Set<string>()
    for (const status of TENANT_STATUSES) {
      for (const isDeleted of [false, true]) {
        const d = tenantLifecycleDisposition({ status, isDeleted })
        if (d.kind === 'refuse') produced.add(d.reason)
      }
    }
    // `unrecognised-status` is the runtime backstop for a column value outside the tuple, so it is
    // unreachable from TENANT_STATUSES by construction and is asked for separately below.
    const expected = TENANT_REFUSAL_REASONS.filter((r) => r !== 'unrecognised-status')
    const unreachable = expected.filter((r) => !produced.has(r))
    assert.deepEqual(unreachable, [], `reasons no tenant state produces: ${unreachable.join(', ')}`)
  })

  test('an out-of-tuple status is a retryable refusal rather than a throw or a serve', ({
    assert,
  }) => {
    const d = tenantLifecycleDisposition({
      status: 'archived' as never,
      isDeleted: false,
    })
    assert.deepEqual(d, {
      kind: 'refuse',
      permanence: 'retryable',
      reason: 'unrecognised-status',
    })
  })
})
