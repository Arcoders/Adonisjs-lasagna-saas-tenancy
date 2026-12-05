import { test } from '@japa/runner'
import {
  __resetRuntimeRoleReportForTests,
  acknowledgedRoleFindings,
  recordAcknowledgedRoleFindings,
} from '../../../../src/isolation/unpublished/runtime_role_report.js'
import runtimeRolePostureCheck from '../../../../src/health/unpublished/runtime_role_posture_check.js'
import type {
  DiagnosisIssue,
  DoctorContext,
  DoctorInconclusive,
} from '../../../../src/health/types.js'
import { isDoctorInconclusive } from '../../../../src/health/types.js'

/**
 * HLT-02 widened `DoctorCheck.run` to admit an inconclusive answer, so a spec reading the issues has
 * to say what it does with one. It REFUSES, and that is the point rather than a formality: reading
 * an abstention as an empty issue list is the fold the invariant exists to remove, and a spec that
 * did it silently would assert this check is clean on a run where it never looked.
 */
function issuesOf(returned: DiagnosisIssue[] | DoctorInconclusive): DiagnosisIssue[] {
  if (isDoctorInconclusive(returned)) {
    throw new Error(
      `the check abstained (${returned.outcome}: ${returned.why}); this spec asserts on its issues`
    )
  }
  return returned
}

/**
 * ISO-15's posture, as the doctor reads it: three states, and none of them folded into another.
 *
 * WHY THREE AND NOT TWO. "Nothing booted sol in this process" and "a boot looked and acknowledged
 * nothing" are different facts about a host, and the second is the clean one. Folded together, a bare
 * script reports the same thing as a correct serving host, and whichever way the fold goes it is wrong
 * in one direction: reported as clean, a process that never read the serving role's shape publishes a
 * measurement nobody made; reported as unknown, a correct host gets a warning on every sweep, which is
 * how an operator learns to stop reading the report.
 *
 * THE CLOSING ROUND OF 2026-11-03 FOUND THE SECOND ONE LIVE. `recordAcknowledgedRoleFindings` was
 * called only inside `verify_row_scope_backstop.ts`'s `catalog === 'engine'` block, so a
 * `sqlite-memory` host booted, read nothing because there is nothing to read, and recorded nothing at
 * all: indistinguishable from a process that never booted, and warned about. The call now happens
 * before that condition and the engine block overwrites it, which is what these cases hold.
 */

const ctx = {} as unknown as DoctorContext

test.group('ISO-15 the recorded posture keeps three states apart', (group) => {
  group.each.setup(() => {
    __resetRuntimeRoleReportForTests()
    return () => __resetRuntimeRoleReportForTests()
  })

  test('before any boot the answer is undefined and NOT an empty list', ({ assert }) => {
    assert.isUndefined(acknowledgedRoleFindings())
  })

  test('a boot that acknowledged nothing records an EMPTY list, which is an answer', ({
    assert,
  }) => {
    recordAcknowledgedRoleFindings([])
    assert.deepEqual([...(acknowledgedRoleFindings() ?? ['absent'])], [])
  })

  test('a boot that acknowledged something records the lines', ({ assert }) => {
    recordAcknowledgedRoleFindings([
      'the serving connection role carries BYPASSRLS (connection "pg")',
    ])
    assert.lengthOf(acknowledgedRoleFindings() ?? [], 1)
  })

  test('the recorded list is a copy, so a later mutation of the caller array does not reach it', ({
    assert,
  }) => {
    // The caller builds its list in a loop over connections and is free to reuse it. Stored by
    // reference, a report read later would answer about whatever that array became.
    const lines = ['one']
    recordAcknowledgedRoleFindings(lines)
    lines.push('two')
    assert.lengthOf(acknowledgedRoleFindings() ?? [], 1)
  })
})

test.group('ISO-15 the doctor line reports each of the three states as itself', (group) => {
  group.each.setup(() => {
    __resetRuntimeRoleReportForTests()
    return () => __resetRuntimeRoleReportForTests()
  })

  test('nothing booted is a warning that says sol did not look', async ({ assert }) => {
    const issues = issuesOf(await runtimeRolePostureCheck.run(ctx))
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'runtime_role_posture_unknown')
    assert.equal(issues[0]!.severity, 'warn')
  })

  test('a clean boot reports NOTHING, which is the case the round found warning', async ({
    assert,
  }) => {
    // THE CASE THE CLOSING ROUND FOUND. A `sqlite-memory` host has no roles, no row security and no
    // definer functions, so ISO-15 has nothing to read and the correct report is silence. Before the
    // fix this host recorded nothing and therefore warned, which is a false red on a host that is
    // entirely right.
    recordAcknowledgedRoleFindings([])
    assert.lengthOf(issuesOf(await runtimeRolePostureCheck.run(ctx)), 0)
  })

  test('each acknowledged finding is its own warning, naming the fact', async ({ assert }) => {
    // A flag admits and must not silence: the findings are returned by `assertRuntimeRoleShape` so the
    // provider can warn and this check can list them. One issue per fact, because an operator deciding
    // what to fix needs them separable.
    recordAcknowledgedRoleFindings([
      'the serving connection role carries BYPASSRLS (connection "pg")',
      'the serving connection role is a member of the OWNER of bo.invoices (connection "pg")',
    ])
    const issues = issuesOf(await runtimeRolePostureCheck.run(ctx))
    assert.lengthOf(issues, 2)
    assert.isTrue(issues.every((i) => i.code === 'runtime_role_acknowledged'))
    assert.isTrue(issues.every((i) => i.severity === 'warn'))
    assert.include(issues[0]!.message, 'BYPASSRLS')
    assert.include(issues[1]!.message, 'member of the OWNER')
  })

  test('the severity is warn and never error, so a chosen posture does not fail the report', async ({
    assert,
  }) => {
    // An error fails the whole run through `totals.platformError`, and this host CHOSE this posture
    // with a named flag. Failing its health check would make a deliberate decision indistinguishable
    // from a regression, and an operator who cannot get a green report stops reading it. What makes
    // the finding useful is that it is present and names the fact, not that it is loud.
    recordAcknowledgedRoleFindings(['the serving connection role is a SUPERUSER (connection "pg")'])
    const issues = issuesOf(await runtimeRolePostureCheck.run(ctx))
    assert.isTrue(issues.every((i) => i.severity !== 'error'))
  })
})
