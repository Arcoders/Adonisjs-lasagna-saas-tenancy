import { test } from '@japa/runner'
import {
  ORPHAN_RECLAIM_COMMAND,
  orphanedSchemaReport,
} from '../../../../src/isolation/unpublished/orphaned_schema_report.js'

/**
 * ROOT 14 OF THE ROUND OF 2026-11-07, WHICH SECTION F DECLARED AS HAVING NO BEHAVIOURAL WITNESS.
 *
 * The state is a tenant whose row is stamped `deleted` and whose schema is still on disk, which is
 * what the ordering chosen by finding 2 of the round of 2026-11-06 fails into on purpose. That choice
 * rests on the state being REPORTED, and the round measured that it was not: the doctor check named
 * as the mitigation records every deleted tenant's schema as expected and continues, and the job
 * wrote nothing but "Failed to uninstall tenant".
 *
 * WHAT IS WITNESSED HERE AND WHAT IS NOT, said plainly rather than left to be discovered. These cases
 * drive the diagnostic's CONTENT: the flag an operator filters on, the identifier, the underlying
 * error and the command that reclaims the schema. They do not drive the job, because
 * `jobs/uninstall_tenant.ts` imports `@adonisjs/core/services/logger` in its module body and
 * therefore cannot be imported at all in a process that has not booted an application, which is the
 * state `DECISION-2026-10-01-cross-entry-class.md` measured and which `15-egress.md`'s EGR-06
 * repairs in wave 9. So "the catch fires" is still owed and now has a named owner and a wave, rather
 * than being a gap with no address.
 *
 * It covers BOTH callers, which is the second thing root 14's own repair got wrong: the command had
 * carried these three outcomes since before the reorder, the repair gave the job a second
 * hand-written copy, and no case anywhere read either of them.
 */
test.group('root 14: the orphaned-schema outcome is named rather than generic', () => {
  test('the structured half carries the flag an operator filters on', ({ assert }) => {
    const report = orphanedSchemaReport(
      { id: 'tenant-7', name: 'Acme' },
      new Error('permission denied for schema tenant_acme')
    )
    // `orphanSchema: true` is the whole difference between this state and a generic uninstall
    // failure, and it is a literal `true` in the type rather than a boolean, so a caller cannot log
    // `orphanSchema: false` through this shape and call it reported.
    assert.deepEqual(report.log, {
      tenantId: 'tenant-7',
      error: 'permission denied for schema tenant_acme',
      orphanSchema: true,
    })
  })

  test('the prose half names the tenant, the cause and the way back', ({ assert }) => {
    const report = orphanedSchemaReport(
      { id: 'tenant-7', name: 'Acme' },
      new Error('permission denied for schema tenant_acme')
    )
    assert.include(report.message, '"Acme"')
    assert.include(report.message, 'permission denied for schema tenant_acme')
    // The actionable half. A diagnostic that reports a state nobody can act on is a line in a log
    // file, and the retention window is exactly what this command exists to let an operator skip.
    assert.include(report.message, ORPHAN_RECLAIM_COMMAND)
    assert.include(report.message, '--include-orphans')
    // And it says which KIND of event this is, because the ordering was chosen on the difference:
    // this failure is a cleanup task, and the other order's failure is an outage.
    assert.include(report.message, 'cleanup task and not an')
  })

  test('a thrown non-error is reported rather than swallowed', ({ assert }) => {
    // Lucid and knex both reject with values that are not always `Error`, and a driver is free to
    // throw anything at all. `String(dropError)` is what keeps the report honest for those: the
    // alternative, reading `.message` off whatever arrived, reports `undefined` as the cause of a
    // state the operator has to act on.
    const report = orphanedSchemaReport({ id: 'tenant-7', name: 'Acme' }, 'ECONNRESET')
    assert.equal(report.log.error, 'ECONNRESET')
    assert.include(report.message, 'ECONNRESET')
    assert.isTrue(report.log.orphanSchema)
  })
})
