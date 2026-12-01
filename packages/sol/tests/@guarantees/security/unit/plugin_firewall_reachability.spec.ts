import { test } from '@japa/runner'
import PluginDoctorService from '../../../../src/plugin/unpublished/plugin_doctor_service.js'
import type { PluginDoctorInput } from '../../../../src/plugin/unpublished/plugin_doctor_service.js'
import {
  FIREWALL_PROBE_PLUGIN,
  FIREWALL_PROBE_LABEL,
  probeTenantPlaneFirewall,
} from '../../../../src/plugin/unpublished/plugin_firewall_probe.js'
import { routeTenantPlane } from '../../../../src/isolation/unpublished/tenant_plane_routing.js'
import {
  declarePluginPermissions,
  resetPluginDeclarationsForTest,
} from '../../../../src/plugin/unpublished/plugin_declarations.js'
import { permission } from '../../../../src/plugin/plugin_permissions.js'
import { pluginName } from '../../../../src/sdk/brands.js'

/**
 * PLT-03's witnesses: the doctor reports reachability, and the report moves when the mint does.
 *
 * WHAT WAS THERE BEFORE THIS FILE: nothing. `PluginDoctorService` had no spec in this package, and
 * neither did the line PLT-03 is named for. That line was
 * `readOnlyConfigured: config.plugins?.readOnly !== undefined` in `commands/plugin_doctor.ts`, with
 * one reader in `#readOnlyPosture`, and it is `10-platform.md` section 2's link four: a check that
 * reads a configuration key to infer a runtime property. Its whole failure mode is that a host
 * produces a green line by setting a key, and no spec anywhere said what the line was supposed to
 * mean.
 *
 * WHY THESE ASSERT ABOUT A ROUTING AND NOT ABOUT `caps.tenantPlane`. Asserting
 * `caps.tenantPlane === 'read-only'` would be an assertion about a VALUE, which is exactly the defect
 * PLT-03 takes its name from, one layer in. What each case below drives is the mint plus the decision
 * the adapter makes on the query path, so the subject is where a query would GO.
 *
 * AND WHAT NONE OF THEM REACHES: Postgres refusing a write. That is the role's half of the firewall,
 * it needs a cluster, and `plugin_firewall_probe.ts` says so in its own docblock rather than leaving
 * it to this comment. `10-platform.md` section 7's third decision keeps both layers deliberately, and
 * these cases are the first one.
 */

function withAllowlist<T>(raw: string, fn: () => T): T {
  const before = process.env.TRUSTED_SATELLITES
  process.env.TRUSTED_SATELLITES = raw
  try {
    return fn()
  } finally {
    if (before === undefined) delete process.env.TRUSTED_SATELLITES
    else process.env.TRUSTED_SATELLITES = before
  }
}

/** A doctor input with one untrusted satellite installed, which the caller then overrides. */
function doctorInput(overrides: Partial<PluginDoctorInput> = {}): PluginDoctorInput {
  return {
    satellites: [{ packageName: '@acme/reporting', name: 'reporting', satelliteApi: 1 }],
    trusted: [],
    firewall: { kind: 'routed', routing: 'read-only' },
    unnamed: { labels: [], overflowed: 0 },
    ...overrides,
  }
}

function codes(input: PluginDoctorInput): string[] {
  return new PluginDoctorService().run(input).issues.map((issue) => issue.code)
}

test.group('PLT-03 the routing decision is one function the adapter and the doctor share', () => {
  test('an invocation outside any plugin is writable, which is core own code', ({ assert }) => {
    assert.equal(
      routeTenantPlane({
        readOnlyConfigured: true,
        activePlane: undefined,
        driverOffersReadOnly: true,
      }),
      'writable'
    )
  })

  test('a granting invocation is writable even with the firewall configured', ({ assert }) => {
    assert.equal(
      routeTenantPlane({
        readOnlyConfigured: true,
        activePlane: 'read-write',
        driverOffersReadOnly: true,
      }),
      'writable'
    )
  })

  test('a contained invocation with a role and a clone routes read-only', ({ assert }) => {
    assert.equal(
      routeTenantPlane({
        readOnlyConfigured: true,
        activePlane: 'read-only',
        driverOffersReadOnly: true,
      }),
      'read-only'
    )
  })

  test('a contained invocation with a role and NO clone refuses rather than falling through', ({
    assert,
  }) => {
    assert.equal(
      routeTenantPlane({
        readOnlyConfigured: true,
        activePlane: 'read-only',
        driverOffersReadOnly: false,
      }),
      'refuse'
    )
  })

  test('a contained invocation with NO role is `unconfigured`, which the frozen `if` never named', ({
    assert,
  }) => {
    // THE OUTCOME THAT WAS INVISIBLE. With no role configured the frozen branch was skipped
    // entirely, so a contained invocation reached the writable connection, and the only thing that
    // said so was a doctor warning produced by reading the same config key the branch read. Folding
    // this into `writable` would be an absence sharing a representation with an answer, in the
    // function written to remove one.
    assert.equal(
      routeTenantPlane({
        readOnlyConfigured: false,
        activePlane: 'read-only',
        driverOffersReadOnly: true,
      }),
      'unconfigured'
    )
  })
})

test.group('PLT-03 the probe mints rather than reading a key', (group) => {
  group.each.setup(() => resetPluginDeclarationsForTest())
  group.each.teardown(() => resetPluginDeclarationsForTest())

  test('the probe routes read-only, because the name it mints for is not on the allowlist', ({
    assert,
  }) => {
    const result = withAllowlist('reporting analytics', () =>
      probeTenantPlaneFirewall({ readOnlyConfigured: true, driverOffersReadOnly: true })
    )
    assert.deepEqual(result, { kind: 'routed', routing: 'read-only' })
  })

  test('declaring `db_write` for the probe name cannot open its plane, because trust is the gate', ({
    assert,
  }) => {
    // A declaration is a request and never an escalation, so even a plugin that declared everything
    // stays contained while it is off the allowlist. This is the case that says the probe's verdict
    // cannot be forged from the declaration side either.
    declarePluginPermissions(pluginName(FIREWALL_PROBE_PLUGIN), [permission.dbWrite()])
    const result = withAllowlist('', () =>
      probeTenantPlaneFirewall({ readOnlyConfigured: true, driverOffersReadOnly: true })
    )
    assert.deepEqual(result, { kind: 'routed', routing: 'read-only' })
  })

  test('a probe name ON the allowlist refuses to answer instead of answering wrongly', ({
    assert,
  }) => {
    // The one hole in using a real plugin name for a probe, with a refusal in front of it. If an
    // operator trusts this name the probe mints a GRANTING capability, and a `writable` routing
    // would then be read as "the mint is broken" when it is the premise that failed. A probe whose
    // premise failed must not answer the question.
    const result = withAllowlist(FIREWALL_PROBE_PLUGIN, () =>
      probeTenantPlaneFirewall({ readOnlyConfigured: true, driverOffersReadOnly: true })
    )
    assert.deepEqual(result, { kind: 'trustedProbeName', name: FIREWALL_PROBE_PLUGIN })
  })

  test('the probe reports what a host with no read-only role would really do', ({ assert }) => {
    const result = withAllowlist('', () =>
      probeTenantPlaneFirewall({ readOnlyConfigured: false, driverOffersReadOnly: true })
    )
    assert.deepEqual(result, { kind: 'routed', routing: 'unconfigured' })
  })

  test('and what a configured host on a driver with no clone would do', ({ assert }) => {
    const result = withAllowlist('', () =>
      probeTenantPlaneFirewall({ readOnlyConfigured: true, driverOffersReadOnly: false })
    )
    assert.deepEqual(result, { kind: 'routed', routing: 'refuse' })
  })

  test('the probe label is the one the unnamed-invocation report would never show', ({
    assert,
  }) => {
    // The probe invocation is NAMED, so it installs a pin and is not recorded as unnamed. The label
    // exists for the symmetric reason: if somebody ever makes the probe anonymous, its label is what
    // the doctor's own other line would print, and that would be the doctor reporting on itself.
    assert.isString(FIREWALL_PROBE_LABEL)
    assert.notInclude(FIREWALL_PROBE_LABEL, ' ')
  })
})

// @sol-invariant PLT-03 spec
test.group('PLT-03 the doctor line is the probe answer and not a config key', () => {
  test('a reachable firewall is reported as reachable, with what it does not verify', ({
    assert,
  }) => {
    const report = new PluginDoctorService().run(doctorInput())
    const issue = report.issues.find((i) => i.code === 'plugin_firewall_reachable')
    assert.isDefined(issue)
    assert.equal(issue?.severity, 'info')
    assert.match(
      issue?.message ?? '',
      /not by reading a config key/,
      'the line says how it knows, because that is the whole difference PLT-03 makes'
    )
    assert.match(issue?.message ?? '', /does NOT verify is Postgres refusing the write/)
  })

  test('A WRITABLE PLANE FOR AN UNTRUSTED PLUGIN IS AN ERROR, which is PLT-03 own mutant', ({
    assert,
  }) => {
    // `10-platform.md`'s PLT-03 names this mutant verbatim: "set `plugins.readOnly` and break the
    // minting so the connection is writable: the check goes red where today it goes green". There is
    // no configuration that produces this line, which is the property the whole invariant is for.
    const report = new PluginDoctorService().run(
      doctorInput({ firewall: { kind: 'routed', routing: 'writable' } })
    )
    const issue = report.issues.find((i) => i.code === 'plugin_firewall_mint_broken')
    assert.isDefined(issue)
    assert.equal(issue?.severity, 'error')
    assert.isAbove(report.totals.error, 0, 'and it sets the command exit code')
  })

  test('a configured host whose driver offers no clone is an error, not a green line', ({
    assert,
  }) => {
    const report = new PluginDoctorService().run(
      doctorInput({ firewall: { kind: 'routed', routing: 'refuse' } })
    )
    assert.include(
      report.issues.map((i) => i.code),
      'plugin_firewall_unreachable'
    )
    assert.equal(report.totals.error, 1)
  })

  test('the frozen diagnosis survives with its code, and now rests on the probe', ({ assert }) => {
    // `plugin_read_only_unconfigured` was RIGHT and only its evidence was wrong, so the code and the
    // wording stay: an operator with a dashboard keyed on it loses nothing.
    const report = new PluginDoctorService().run(
      doctorInput({ firewall: { kind: 'routed', routing: 'unconfigured' } })
    )
    const issue = report.issues.find((i) => i.code === 'plugin_read_only_unconfigured')
    assert.isDefined(issue)
    assert.equal(issue?.severity, 'warn')
    assert.equal(
      (issue?.meta as { routing?: string } | undefined)?.routing,
      'unconfigured',
      'and the routing it rests on rides the metadata, so the evidence is in the report'
    )
  })

  test('an unconfigured host with nothing untrusted installed has nothing to warn about', ({
    assert,
  }) => {
    const report = new PluginDoctorService().run(
      doctorInput({
        trusted: ['reporting'],
        firewall: { kind: 'routed', routing: 'unconfigured' },
      })
    )
    assert.notInclude(
      report.issues.map((i) => i.code),
      'plugin_read_only_unconfigured'
    )
  })

  test('a trusted probe name is reported as a probe problem rather than a firewall verdict', ({
    assert,
  }) => {
    const report = new PluginDoctorService().run(
      doctorInput({ firewall: { kind: 'trustedProbeName', name: FIREWALL_PROBE_PLUGIN } })
    )
    const reported = report.issues.map((i) => i.code)
    assert.include(reported, 'plugin_firewall_probe_trusted')
    assert.notInclude(reported, 'plugin_firewall_reachable')
    assert.notInclude(reported, 'plugin_firewall_mint_broken')
  })

  test('the unnamed invocations are reported by label, which is decision 4 mitigation', ({
    assert,
  }) => {
    const report = new PluginDoctorService().run(
      doctorInput({ unnamed: { labels: ['audit-destination', 'tenant-hook'], overflowed: 0 } })
    )
    const issue = report.issues.find((i) => i.code === 'plugin_unnamed_invocations')
    assert.isDefined(issue)
    assert.equal(issue?.severity, 'info')
    assert.match(issue?.message ?? '', /audit-destination, tenant-hook/)
  })

  test('an overflowed label set says it is partial rather than reading as complete', ({
    assert,
  }) => {
    const report = new PluginDoctorService().run(
      doctorInput({ unnamed: { labels: ['audit-destination'], overflowed: 7 } })
    )
    const issue = report.issues.find((i) => i.code === 'plugin_unnamed_invocations')
    assert.match(issue?.message ?? '', /A further 7 distinct label\(s\) were not recorded/)
  })

  test('no unnamed invocation prints no line at all', ({ assert }) => {
    assert.notInclude(codes(doctorInput()), 'plugin_unnamed_invocations')
  })
})
// @sol-invariant-end PLT-03
