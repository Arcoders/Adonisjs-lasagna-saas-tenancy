import { test } from '@japa/runner'
import { DEFAULT_SOFT_DELETE_RETENTION_DAYS } from '@adonisjs-lasagna/sol'
import type { MultitenancyConfig } from '@adonisjs-lasagna/sol/types'
import accessAuthorizationControl from '../../../../src/controls/access_authorization_control.js'
import dataRetentionControl from '../../../../src/controls/data_retention_control.js'
import secretEncryptionControl from '../../../../src/controls/secret_encryption_control.js'
import tenantIsolationControl from '../../../../src/controls/tenant_isolation_control.js'
import type { ComplianceContext } from '../../../../src/types.js'

/**
 * The witness for the three built-in controls wave 10 carried on 2026-12-06, each byte for byte
 * from the frozen kernel apart from one em dash inside a string literal in two of them, which is
 * what `design/sol-build/satellite-carry-ledger.json` records and what rule 1 of
 * `scripts/check-satellite-carried-diff.mjs` holds against the frozen blob.
 *
 * WHY THE ROWS OWE A SPEC, which is wave 10's first row's argument arriving for a second reason.
 * `knip.json` makes `tests/**` an entry of this package, and nothing else in the tree reaches these
 * four modules: their barrel, `src/controls/index.ts`, is a pending row of this wave, and it stays
 * pending because it imports the fifth control, `audit_immutability_control.ts`, which waits for
 * the compliance consumer of WRM-05's reader. So without this file the four modules are reachable
 * from nothing, and the two cheap repairs are both wrong: publishing them from the package barrel
 * is surface with no measured demand, which the user's decision of 2026-09-22 withdraws, and
 * silencing knip hides a control nobody can call.
 *
 * AND THE ASSERTIONS ARE NOT THE FROZEN SUITE'S, UNLIKE THE FIRST ROW'S, BECAUSE THERE WERE NONE.
 * The frozen package carries three compliance specs:
 * `behavior_compliance_report_service.spec.ts`, which drives the registry with doubled controls,
 * `behavior_compliance_commands.spec.ts`, and one integration spec that runs `audit-immutability`
 * against a real PostgreSQL. Not one of them ever called `detect()` on these three. Each shipped
 * with four framework citations and a `satisfied` arm no test had ever entered, which is the R4
 * shape this repository counts 75 instances of in the old core, so the arms below are written here
 * for the first time rather than carried.
 *
 * The two assertions about the em dash are narrower than they look and are honest about it: they
 * hold the voice of the two strings this wave repaired and nothing else. Nothing in `scripts/`
 * scans `packages/` for an em dash, which is a measured gap of this wave and not a thing these
 * two lines close.
 */

/**
 * The character the house voice forbids, built from its code point so this file carries none of its
 * own. Writing it as a literal would put an em dash back in a tracked file in the very test that
 * asserts a string does not carry one.
 */
const EM_DASH = String.fromCodePoint(0x2014)

/**
 * A context double. None of the three controls touches the database handle, and that is the
 * property that makes them testable with no cluster: each reads the resolved config or the process
 * environment. The fourth built-in control, the one that is not here, is the one that queries.
 */
function ctx(config: Partial<MultitenancyConfig>): ComplianceContext {
  return { config: config as MultitenancyConfig, db: {} as ComplianceContext['db'] }
}

test.group('compliance | the access authorization control reads the membership gate', () => {
  test('a wired hook is satisfied and still names what stays the host application job', async ({
    assert,
  }) => {
    const detection = await accessAuthorizationControl.detect(
      ctx({ authorizeTenantAccess: () => true })
    )

    assert.equal(detection.status, 'satisfied')
    assert.match(detection.evidence, /authorizeTenantAccess is wired/)
    // The field that stops a green row from reading as a compliance certificate: the hook covers
    // the guarded routes, and jobs and scopes entered in code are the host's own.
    assert.match(detection.hostResponsibility, /jobs/)
    assert.isUndefined(detection.remediation)
  })

  test('an unset hook the host acknowledged is info rather than action-needed', async ({
    assert,
  }) => {
    const detection = await accessAuthorizationControl.detect(
      ctx({ acknowledgeNoMembershipGate: true })
    )

    assert.equal(detection.status, 'info')
    assert.match(detection.evidence, /acknowledgeNoMembershipGate is true/)
  })

  test('an unset hook nobody acknowledged is action-needed and carries the step', async ({
    assert,
  }) => {
    const detection = await accessAuthorizationControl.detect(ctx({}))

    assert.equal(detection.status, 'action-needed')
    assert.match(detection.evidence, /cross-tenant IDOR/)
    assert.isString(detection.remediation)
  })

  test('the acknowledgement is the literal true, so a truthy value does not acknowledge', async ({
    assert,
  }) => {
    // The control compares with `=== true`, and that comparison is the control. A host writing
    // JavaScript, where the type cannot refuse it, would have acknowledged the IDOR by setting the
    // flag to the string "no" under truthiness. The config type says boolean, so this fixture is a
    // host the compiler never saw.
    const detection = await accessAuthorizationControl.detect(
      ctx({ acknowledgeNoMembershipGate: 'no' } as unknown as Partial<MultitenancyConfig>)
    )

    assert.equal(detection.status, 'action-needed')
  })
})

test.group('compliance | the secret encryption control reads APP_KEY', (group) => {
  let saved: string | undefined

  group.each.setup(() => {
    saved = process.env.APP_KEY
    return () => {
      if (saved === undefined) delete process.env.APP_KEY
      else process.env.APP_KEY = saved
    }
  })

  test('a set APP_KEY is satisfied and the evidence is explicit about its scope', async ({
    assert,
  }) => {
    process.env.APP_KEY = 'a'.repeat(32)
    const detection = await secretEncryptionControl.detect(ctx({}))

    assert.equal(detection.status, 'satisfied')
    // The evidence says SECRETS and not data, so nobody reads a green row as "everything is
    // encrypted at rest". That is the sentence this wave rewrote: the frozen body separated its two
    // halves with an em dash the house voice forbids, inside a string literal, which is why the row
    // is still `carried`.
    assert.match(detection.evidence, /This covers SECRETS only, not arbitrary/)
    assert.notInclude(detection.evidence, EM_DASH)
  })

  test('an APP_KEY set to the empty string is action-needed and not satisfied', async ({
    assert,
  }) => {
    // The length test is what separates "set" from "present", and an empty key derives no
    // AES-256-GCM key at all. Reading the variable's presence alone would be the
    // absence-conflated-with-a-value shape one layer down.
    process.env.APP_KEY = ''
    const detection = await secretEncryptionControl.detect(ctx({}))

    assert.equal(detection.status, 'action-needed')
    assert.match(detection.evidence, /APP_KEY is not set/)
  })

  test('an unset APP_KEY is action-needed and carries the step', async ({ assert }) => {
    delete process.env.APP_KEY
    const detection = await secretEncryptionControl.detect(ctx({}))

    assert.equal(detection.status, 'action-needed')
    assert.isString(detection.remediation)
  })
})

test.group('compliance | the tenant isolation control names what each driver buys', () => {
  test('each driver reports its own separation', async ({ assert }) => {
    for (const [driver, expected] of [
      ['schema-pg', /its own PostgreSQL schema/],
      ['database-pg', /its own PostgreSQL database/],
      ['rowscope-pg', /tenant_id predicate/],
      ['sqlite-memory', /in-memory, test-only/],
    ] as const) {
      const detection = await tenantIsolationControl.detect(ctx({ isolation: { driver } }))
      assert.match(detection.evidence, expected)
    }
  })

  test('sqlite-memory is the one driver that is action-needed', async ({ assert }) => {
    for (const driver of ['schema-pg', 'database-pg', 'rowscope-pg'] as const) {
      const detection = await tenantIsolationControl.detect(ctx({ isolation: { driver } }))
      assert.equal(detection.status, 'satisfied')
    }

    const fixture = await tenantIsolationControl.detect(
      ctx({ isolation: { driver: 'sqlite-memory' } })
    )
    assert.equal(fixture.status, 'action-needed')
    assert.isString(fixture.remediation)
  })

  test('no isolation block at all reads as schema-pg, which is the documented default', async ({
    assert,
  }) => {
    const detection = await tenantIsolationControl.detect(ctx({}))

    assert.equal(detection.status, 'satisfied')
    assert.match(detection.evidence, /Driver "schema-pg"/)
  })

  test('a driver the evidence table does not know still answers, naming it', async ({ assert }) => {
    // `noUncheckedIndexedAccess` is on repo-wide, so the lookup is `string | undefined` and the
    // fallback is what the compiler forces a reader to write. Without it the evidence would be the
    // word undefined, which is a posture report saying nothing while reporting satisfied.
    const detection = await tenantIsolationControl.detect(
      ctx({ isolation: { driver: 'postgres-later' } } as unknown as Partial<MultitenancyConfig>)
    )

    assert.equal(detection.evidence, 'Driver "postgres-later".')
    assert.equal(detection.status, 'satisfied')
  })

  test('no driver evidence carries an em dash, which is the second string this wave repaired', async ({
    assert,
  }) => {
    for (const driver of ['schema-pg', 'database-pg', 'rowscope-pg', 'sqlite-memory'] as const) {
      const detection = await tenantIsolationControl.detect(ctx({ isolation: { driver } }))
      assert.notInclude(detection.evidence, EM_DASH)
    }
  })
})

test.group('compliance | the data retention control reports the window sol purges on', () => {
  test('a configured window is satisfied and the evidence carries the number', async ({
    assert,
  }) => {
    const detection = await dataRetentionControl.detect(ctx({ softDelete: { retentionDays: 90 } }))

    assert.equal(detection.status, 'satisfied')
    assert.match(detection.evidence, /softDelete\.retentionDays = 90/)
  })

  test('an unset window is info rather than action-needed, because the default works', async ({
    assert,
  }) => {
    // The one control of the four whose absence arm is advisory: a host that set nothing still gets
    // a retention window, so reporting action-needed would ask for work that changes no behaviour.
    const detection = await dataRetentionControl.detect(ctx({}))

    assert.equal(detection.status, 'info')
    assert.isUndefined(detection.remediation)
  })

  test('the default it reports is the one sol purges on and never a copy', async ({ assert }) => {
    // THIS IS THE WITNESS FOR THE SECOND ROOT OF `0cda983`, and it is why that commit published
    // the constant from sol's root entry rather than letting this package carry its own. Two
    // packages inform a host about one number: the control states the posture and
    // `tenant:purge-expired` acts on it. A hard-coded 30 here would pass every other assertion in
    // this file and start lying the day sol's default moved, which is the
    // absence-conflated-with-a-value shape with the copy standing in for the value.
    //
    // AND THIS ASSERTION IS THE WEAKER HALF, SAID IN THOSE WORDS. It cannot see a copy that is
    // CURRENTLY RIGHT: with sol's default at 30, a literal 30 here passes. What refuses that today
    // is rule 1 of `scripts/check-satellite-carried-diff.mjs`, because this row is `carried` and
    // its body is held against the frozen blob with one recorded specifier pair, so any edit to it
    // is a red run. The two together are a floor and a ratchet: the gate holds the import, this
    // holds the number a host reads.
    const detection = await dataRetentionControl.detect(ctx({}))

    assert.include(detection.evidence, String(DEFAULT_SOFT_DELETE_RETENTION_DAYS))
    assert.match(detection.evidence, /tenant:purge-expired/)
  })

  test('a window of zero days is explicit and not absent', async ({ assert }) => {
    // `typeof configured === 'number'` is what separates them, and zero is a real posture: purge on
    // the next run. Read by truthiness it would report the default while the host purges at once,
    // which is the one direction a reader of the report cannot check.
    const detection = await dataRetentionControl.detect(ctx({ softDelete: { retentionDays: 0 } }))

    assert.equal(detection.status, 'satisfied')
    assert.match(detection.evidence, /softDelete\.retentionDays = 0/)
  })
})

test.group('compliance | every framework token is one a run can filter by', () => {
  const controls = [
    accessAuthorizationControl,
    secretEncryptionControl,
    tenantIsolationControl,
    dataRetentionControl,
  ]

  test('each token is a framework prefix and a reference, which is what a run splits on', ({
    assert,
  }) => {
    // `ComplianceReportService.run({ framework })` compares `token.split(':')[0]`, so a token
    // written without its colon is a control that silently never matches a filter and is reported
    // only by a run that asked for every framework. Nothing else in this package holds that shape.
    for (const control of controls) {
      assert.isNotEmpty(control.frameworks)
      for (const token of control.frameworks) {
        const [framework, ...rest] = token.split(':')
        assert.isNotEmpty(framework, `${control.id} carries the token ${token}`)
        assert.isNotEmpty(rest.join(':'), `${control.id} carries the token ${token}`)
      }
    }
  })

  test('the three ids are distinct, because the registry replaces by id', ({ assert }) => {
    const ids = controls.map((control) => control.id)

    assert.deepEqual(ids, [
      'access-authorization',
      'secret-encryption',
      'tenant-isolation',
      'data-retention',
    ])
    assert.lengthOf(new Set(ids), ids.length)
  })
})
