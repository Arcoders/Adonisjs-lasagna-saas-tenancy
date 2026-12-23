import { test } from '@japa/runner'
import { Database } from '@adonisjs/lucid/database'
import DoctorService from '../../../../src/health/doctor_service.js'
import longRunningQueriesCheck from '../../../../src/health/unpublished/long_running_queries_check.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import { disposeAceKernels, makeAceKernel } from '../../../helpers/ace_harness.js'
import { bindDb, callsOn, resetDbDouble } from '../../../helpers/db_command_harness.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * F72: a doctor check that could not look, and what it must not say.
 *
 * `FINDINGS.md` files two checks under that row and the other one left for the metrics satellite,
 * where it is repaired. This one answered `[]` when `db.connection(name)` threw, and an empty list is
 * how a check says it looked and found nothing, so a host with a misspelled `centralConnectionName`
 * read a clean line about queries nobody had listed. A refused read of `pg_stat_activity` was the same
 * fold one severity up: an `info` issue leaves the run at `ok` and the command at exit 0.
 *
 * EVERY CASE GOES THROUGH `DoctorService`, because the verdict is what an operator and a pipeline act
 * on. A check that returned the right word into a run that still said `ok` would have repaired nothing.
 *
 * The database is the command harness's facade, bound before the check first asks for it, so what is
 * not witnessed here is a server refusing the read. One case does ask the real Lucid what it does
 * with a name nobody registered, since that is the state the row is about and a double cannot vouch
 * for itself.
 */

const emptyRepo = { async each() {} } as unknown as Parameters<DoctorService['run']>[1]

async function runCheck() {
  await makeAceKernel({ bind: bindDb })
  const service = new DoctorService()
  service.register(longRunningQueriesCheck)
  const result = await service.run({}, emptyRepo)
  return { status: result.status, totals: result.totals, report: result.reports[0]! }
}

test.group('F72: long_running_queries when it cannot look', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    setConfig({
      centralConnectionName: 'central',
      centralSchemaName: 'central_plane',
      tenantSchemaPrefix: 'tenant_',
      isolation: { driver: 'schema-pg' },
    } as unknown as MultitenancyConfig)
    resetDbDouble()
    return () => {
      resetDbDouble()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('Lucid throws for a name nobody registered, which is the state the row is about', ({
    assert,
  }) => {
    const db = new Database(
      { connection: 'central', connections: {} } as never,
      { trace() {}, debug() {}, info() {}, warn() {}, error() {} } as never,
      { emit() {}, hasListeners: () => false } as never
    )
    let code: unknown
    try {
      db.connection('no-such-connection')
    } catch (error) {
      code = (error as { code?: unknown }).code
    }
    assert.equal(code, 'E_UNMANAGED_DB_CONNECTION')
  })

  test('A CONNECTION THAT CANNOT BE OPENED IS could-not-check AND THE RUN IS NOT ok', async ({
    assert,
  }) => {
    resetDbDouble({
      refuses: Object.assign(new Error('Cannot connect to unregistered connection central'), {
        code: 'E_UNMANAGED_DB_CONNECTION',
      }),
    })
    const { status, totals, report } = await runCheck()
    assert.equal(report.outcome, 'could-not-check')
    assert.equal(totals.couldNotCheck, 1)
    assert.equal(status, 'degraded')
    // The two things an operator needs to act: which connection, and what refused it.
    assert.include(report.why ?? '', '"central"')
    assert.include(report.why ?? '', 'E_UNMANAGED_DB_CONNECTION')
  })

  test('a refused read of pg_stat_activity is the same answer, and its text never reaches the report', async ({
    assert,
  }) => {
    // The old arm put the driver's message on the report, which `--json` and `/health/report` carry
    // out of the process. The refusal is planted with a credential in it so that the assertion is
    // about the leak and not about a wording.
    resetDbDouble({
      raises: Object.assign(new Error('connect failed for postgres://app:hunter2@db/central'), {
        code: '42501',
      }),
    })
    const { status, totals, report } = await runCheck()
    assert.equal(report.outcome, 'could-not-check')
    assert.equal(totals.couldNotCheck, 1)
    assert.equal(status, 'degraded')
    assert.include(report.why ?? '', '42501')
    assert.notInclude(JSON.stringify(report), 'hunter2')
  })

  test('an error with no code says so rather than quoting itself', async ({ assert }) => {
    resetDbDouble({ raises: new Error('hunter2') })
    const { report } = await runCheck()
    assert.equal(report.outcome, 'could-not-check')
    assert.include(report.why ?? '', 'code: unknown')
    assert.notInclude(JSON.stringify(report), 'hunter2')
  })

  test('A DATABASE WITH NOTHING SLOW IS STILL A CLEAN RUN, so the repair did not blanket it', async ({
    assert,
  }) => {
    resetDbDouble({ answer: () => ({ rows: [] }) })
    const { status, totals, report } = await runCheck()
    assert.equal(report.outcome, 'ran')
    assert.isEmpty(report.issues)
    assert.equal(totals.couldNotCheck, 0)
    assert.equal(status, 'ok')
    // And it did look: one statement, on the connection the config names.
    assert.lengthOf(callsOn('central'), 1)
    assert.include(callsOn('central')[0]!.sql, 'pg_stat_activity')
  })

  test('a slow backend is reported by severity, with its text reduced to a fingerprint', async ({
    assert,
  }) => {
    const row = (pid: number, seconds: number) => ({
      pid,
      datname: 'app',
      usename: 'app',
      application_name: 'web',
      duration_seconds: seconds,
      query: "select * from patients where name = 'hunter2'",
    })
    resetDbDouble({ answer: () => ({ rows: [row(1, 45), row(2, 300)] }) })
    const { report } = await runCheck()
    assert.equal(report.outcome, 'ran')
    assert.deepEqual(
      report.issues.map((issue) => [issue.code, issue.severity]),
      [
        ['long_running_query', 'warn'],
        ['long_running_query_critical', 'error'],
      ]
    )
    assert.notInclude(JSON.stringify(report), 'hunter2')
  })
})
