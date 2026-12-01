import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import AuthorizerRegistry from '../../../../src/plugin/unpublished/authorizer_registry.js'
import CapabilityRegistry from '../../../../src/plugin/unpublished/capability_registry.js'
import { assertCoreAccessAllowed } from '../../../../src/plugin/unpublished/plugin_core_access.js'
import {
  activePluginCapabilities,
  enterPluginInvocation,
  unnamedInvocations,
  resetUnnamedInvocationsForTest,
} from '../../../../src/plugin/unpublished/plugin_capabilities.js'
import {
  declarePluginPermissions,
  declaredPluginPermissions,
  resetPluginDeclarationsForTest,
} from '../../../../src/plugin/unpublished/plugin_declarations.js'
import {
  PLUGIN_PERMISSION_ENFORCEMENT,
  grantOf,
  permissionsGatingSeam,
  undeclaredGrants,
  unmediatedPermissions,
  assertSeamPermitted,
  declaredScope,
} from '../../../../src/plugin/unpublished/plugin_permission_enforcement.js'
import {
  permission,
  PLUGIN_PERMISSION_KINDS,
  type PluginPermission,
} from '../../../../src/plugin/plugin_permissions.js'
import { authorizer, defineCapability } from '../../../../src/plugin/builders.js'
import { capabilityKey, pluginName } from '../../../../src/sdk/brands.js'
import type { PluginCapabilities } from '../../../../src/types/plugin_capabilities.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import CapabilityTrustException from '../../../../src/plugin/capability_trust_exception.js'
import UnauthorizedCoreAccessException from '../../../../src/plugin/unauthorized_core_access_exception.js'

/**
 * PLT-01's witnesses: a plugin callback receives its capabilities as a value, and the three controls
 * that read a predicate false at every call now read that value.
 *
 * THE PLUGIN SUBSYSTEM HAD NO WITNESS AT ALL BEFORE THIS FILE, which is the measurement that matters
 * more than any test in it. `10-platform.md` section 5 asks that "the 21 specs that currently call
 * `pluginScope.run` are rewritten", calls it "the largest single application" of discipline rule 9,
 * and `19-verification.md` treats it as the worked example, because "the scope no longer exists" is
 * the most legitimate-sounding reason to delete a security spec this repo will ever produce. Measured
 * on 2026-11-26: that count is the FROZEN tree's. In this tree `pluginScope.run` appeared twice and
 * both were docblocks, and `find packages/sol/tests -name "*plugin*"` gave zero. So rule 9 applies to
 * nothing, and what that means is the opposite of a reprieve: the containment story `10-platform.md`
 * section 2 calls a chain of four had no spec anywhere, and a wave that deleted its first link could
 * have deleted the other three with every gate green. This file is the floor that was missing, and
 * it is written forward rather than rewritten.
 *
 * WHAT IS HERE AND WHAT IS PLT-03'S. These are the three readers held against the capability, which
 * is what each control actually consults. The firewall's end-to-end route, a query reaching the
 * tenant's SELECT-only clone, is exercised in process by PLT-03's doctor check, which
 * `10-platform.md` section 4 makes PLT-01's acceptance test for exactly this reason: until PLT-01
 * lands, a check that exercises the firewall reports red on every installation, which is correct and
 * useless. Asserting here that `caps.tenantPlane === 'read-only'` would be an assertion about a
 * value, which is the defect PLT-03 is named after.
 */

/** An untrusted and a trusted name, the only two postures the allowlist produces. */
const UNTRUSTED = pluginName('reporting')
const TRUSTED = pluginName('analytics')

/**
 * The label every mint in this file passes, which PLT-02 made a required parameter.
 *
 * It is what PLT-03's doctor reports for an invocation that ran with no plugin name, so it is on the
 * mint rather than on the invoker: a second caller of the mint cannot omit it.
 */
const SPEC_LABEL = 'plugin-capabilities-spec'

/**
 * Run `fn` with `plugin` having declared `permissions`, and nothing declared afterwards.
 *
 * PLT-02's derivation reads the DECLARED set, and the registry it reads lives for the process, so a
 * spec that declared and did not clean up would decide the posture of every later test naming the
 * same slug. `resetPluginDeclarationsForTest` exists for exactly this and is named so it cannot be
 * mistaken for production machinery.
 */
function withDeclaration<T>(
  plugin: ReturnType<typeof pluginName>,
  permissions: readonly PluginPermission[],
  fn: () => T
): T {
  resetPluginDeclarationsForTest()
  declarePluginPermissions(plugin, permissions)
  try {
    return fn()
  } finally {
    resetPluginDeclarationsForTest()
  }
}

/**
 * The two capability keys, minted rather than written as literals.
 *
 * `consume`'s typed overload keys on `LasagnaCapabilities`, which this kernel augments with
 * `metering`, so a bare `'keys'` is a type error at the call. That is the overload doing its job: a
 * name the compilation has not augmented has to arrive as a branded key, which is the `unknown`
 * arm, and this spec is a consumer of an unaugmented key like any satellite would be.
 */
const KEYS = capabilityKey('keys')
const PDF = capabilityKey('pdf')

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

/** The two arguments the chain takes and neither of which this invariant is about. */
const ctx = { logger: undefined } as unknown as HttpContext
const tenant = { id: 'acme' } as unknown as TenantModelContract

/**
 * Register one authorizer that records the capability it was handed, then run the chain.
 *
 * `register`'s second argument is what PLT-01 added, and passing `undefined` is the fail posture
 * rather than a hole: the invocation still mints, at its most restrictive.
 */
async function capsSeenBy(plugin: ReturnType<typeof pluginName> | undefined): Promise<{
  caps: PluginCapabilities | undefined
  pinned: PluginCapabilities | undefined
}> {
  let caps: PluginCapabilities | undefined
  let pinned: PluginCapabilities | undefined
  const registry = new AuthorizerRegistry()
  registry.register(
    authorizer({
      name: 'records',
      authorize: (_c, _t, handed) => {
        caps = handed
        pinned = activePluginCapabilities()
        return { allow: true }
      },
    }),
    plugin
  )
  await registry.authorizeAll(ctx, tenant)
  return { caps, pinned }
}

// @sol-invariant PLT-01 spec
test.group('PLT-01 a plugin callback receives its capabilities as a value', () => {
  test('an untrusted plugin is handed the contained posture', async ({ assert }) => {
    const { caps } = await withAllowlist('', () => capsSeenBy(UNTRUSTED))
    assert.deepEqual(
      { ...caps },
      {
        plugin: UNTRUSTED,
        tenantPlane: 'read-only',
        hostSingletons: 'denied',
        sensitiveCapabilities: 'denied',
      },
      'the object is spread rather than compared member by member so a FOURTH grant added without a ' +
        'derivation shows up here as an extra key instead of passing three assertions'
    )
  })

  test('a trusted plugin that declared `db_write` is handed the granting posture', async ({
    assert,
  }) => {
    const { caps } = await withDeclaration(TRUSTED, [permission.dbWrite()], () =>
      withAllowlist('analytics', () => capsSeenBy(TRUSTED))
    )
    assert.deepEqual(
      { ...caps },
      {
        plugin: TRUSTED,
        tenantPlane: 'read-write',
        hostSingletons: 'granted',
        sensitiveCapabilities: 'granted',
      }
    )
  })

  test('PLT-02: a trusted plugin that declared NOTHING keeps the read-only plane', async ({
    assert,
  }) => {
    // THE BEHAVIOUR PLT-02 CHANGES, and the assertion that used to read `read-write` here. Before
    // this invariant the allowlist alone decided the plane, which is what made
    // `plugin_permissions.ts`'s "whether or not it declared `db:write`" true. Trust still opens the
    // gate and the declaration now decides what comes through, so an operator who trusts a plugin
    // that never asked to write does not hand it a writable connection.
    const { caps } = await withDeclaration(TRUSTED, [], () =>
      withAllowlist('analytics', () => capsSeenBy(TRUSTED))
    )
    assert.equal(caps?.tenantPlane, 'read-only')
    assert.equal(
      caps?.hostSingletons,
      'granted',
      'and the two grants no permission declares are unchanged, which `undeclaredGrants` counts'
    )
  })

  test('PLT-02: declaring `db_write` does not escalate an UNTRUSTED plugin', async ({ assert }) => {
    // The two gates are not interchangeable and this is the direction that would matter if they
    // were: a declaration is a request, never an escalation, so a plugin off the allowlist that
    // declares every permission in the vocabulary is still contained.
    const { caps } = await withDeclaration(UNTRUSTED, [permission.dbWrite()], () =>
      withAllowlist('', () => capsSeenBy(UNTRUSTED))
    )
    assert.equal(caps?.tenantPlane, 'read-only')
  })

  test('an unnamed registration mints the contained capability rather than nothing', async ({
    assert,
  }) => {
    // `12-contracts.md` section 8's fourth decision, taken 2026-09-15: the identity is optional and
    // its absence mints the contained object, "so no invocation runs unminted". The authorizer holds
    // an object it can do nothing with, which is the fail posture and not a compile error.
    const { caps } = await withAllowlist('analytics', () => capsSeenBy(undefined))
    assert.equal(caps?.plugin, undefined)
    assert.equal(caps?.tenantPlane, 'read-only')
    assert.equal(caps?.hostSingletons, 'denied')
  })

  test('a trusted NAME is not enough: the allowlist is read per invocation', async ({ assert }) => {
    // The posture is derived when the invocation runs, not when the plugin registered, so an
    // operator who removes a name from TRUSTED_SATELLITES and restarts nothing still contains it on
    // the next call. `plugin_env.ts` memoises on the raw env string, which is what makes this cheap.
    const { caps } = await withAllowlist('', () => capsSeenBy(TRUSTED))
    assert.equal(caps?.tenantPlane, 'read-only')
  })
})

test.group('PLT-01 the mint and the entry are one act', () => {
  test('a named invocation pins its capability for the duration and nothing after', async ({
    assert,
  }) => {
    const { pinned } = await withAllowlist('', () => capsSeenBy(UNTRUSTED))
    assert.isDefined(
      pinned,
      'the three readers consult the pin, so a named invocation must install one'
    )
    assert.equal(pinned?.plugin, UNTRUSTED)
    assert.isUndefined(
      activePluginCapabilities(),
      "the store must be empty once the invocation returns, or one plugin's posture leaks into the next"
    )
  })

  test('an UNNAMED invocation installs no pin, which is what keeps the audit fan-out writable', async ({
    assert,
  }) => {
    // THE SHARPEST TEST IN THIS FILE, and it pins a correction rather than a design. Decision 4 says
    // an absent identity "mints the untrusted capability object", and recorded the cost as an
    // attribution problem: a host seam becomes indistinguishable from an anonymous plugin. It is
    // worse than that. `audit/audit_log_service.ts` runs every host audit destination through the
    // invoker with no plugin name, so installing the contained object as the ambient pin would route
    // the host's own audit writes to a SELECT-only connection and break the fan-out. So the object
    // and the pin are two acts: the body gets the object, an unnamed invocation gets no pin.
    const { caps, pinned } = await withAllowlist('', () => capsSeenBy(undefined))
    assert.isDefined(caps, 'the body still receives a capability, which is decision 4')
    assert.isUndefined(
      pinned,
      "and the ambient pin is not installed, which is this wave's correction"
    )
  })

  test('the pin nests, and an inner invocation shadows an outer one', ({ assert }) => {
    const seen: Array<string | undefined> = []
    withDeclaration(TRUSTED, [permission.dbWrite()], () => {
      withAllowlist('analytics', () => {
        enterPluginInvocation(TRUSTED, SPEC_LABEL, () => {
          seen.push(activePluginCapabilities()?.tenantPlane)
          enterPluginInvocation(UNTRUSTED, SPEC_LABEL, () => {
            seen.push(activePluginCapabilities()?.tenantPlane)
          })
          seen.push(activePluginCapabilities()?.tenantPlane)
        })
      })
    })
    assert.deepEqual(seen, ['read-write', 'read-only', 'read-write'])
  })
})
// @sol-invariant-end PLT-01

test.group('PLT-02 declaring a permission is what grants it', () => {
  test('every permission kind has an enforcement row, and the array is the whole union', ({
    assert,
  }) => {
    // The compiler already holds this: the table `satisfies Record<PluginPermissionKind, ...>` and
    // `plugin_permissions.ts` carries the completeness assertion for the other direction. The spec
    // is here because the table is read at RUNTIME by three derivations, so a row whose shape the
    // compiler accepts and whose `at` nothing matches would leave a permission enforcing nothing.
    assert.deepEqual(
      Object.keys(PLUGIN_PERMISSION_ENFORCEMENT).sort(),
      [...PLUGIN_PERMISSION_KINDS].sort()
    )
    for (const kind of PLUGIN_PERMISSION_KINDS) {
      assert.oneOf(PLUGIN_PERMISSION_ENFORCEMENT[kind].at, [
        'invocation',
        'registration',
        'unmediated',
      ])
    }
  })

  test('the two residues are counted, and `network_external` is the unmediated one', ({
    assert,
  }) => {
    // THE ARM THAT DECIDES WHETHER THE CONSTRUCT IS HONEST. A permission that grants nothing is not
    // a defect; a permission that grants nothing and says so nowhere is. Both counts are ratcheted
    // by `check-plugin-permissions.mjs` in both directions, so mediating egress without lowering the
    // ceiling is as red as adding a fifth unmediated kind.
    const unmediated = unmediatedPermissions()
    assert.deepEqual(
      unmediated.map((row) => row.kind),
      ['network_external']
    )
    assert.isAbove(unmediated[0]!.why.length, 80, 'the row carries its reason, not a flag')
    assert.deepEqual(
      [...undeclaredGrants()],
      ['hostSingletons', 'sensitiveCapabilities'],
      'and the residue the other way: two of the three grants no permission names, so trust alone ' +
        'opens them, which PLT-02\'s own "nothing can be granted that was not declared" does not admit'
    )
  })

  test('`grantOf` is the derivation: trust opens the gate, the declaration decides', ({
    assert,
  }) => {
    assert.equal(grantOf('tenantPlane', false, [permission.dbWrite()]), 'read-only')
    assert.equal(grantOf('tenantPlane', true, []), 'read-only')
    assert.equal(grantOf('tenantPlane', true, [permission.dbWrite()]), 'read-write')
    assert.equal(grantOf('tenantPlane', true, [permission.scheduler()]), 'read-only')
    // An undeclared grant opens on trust alone, which is the third branch and the one the ratchet
    // counts. Requiring a permission here would deny host singletons to every trusted satellite.
    assert.equal(grantOf('hostSingletons', true, []), 'granted')
    assert.equal(grantOf('hostSingletons', false, []), 'denied')
  })

  test('`declaredScope` is total over the union and only `data_change` carries one', ({
    assert,
  }) => {
    assert.deepEqual(declaredScope(permission.dataChange('users', 'orders')), ['users', 'orders'])
    assert.isNull(declaredScope(permission.scheduler()))
    assert.isNull(declaredScope(permission.networkExternal()))
    assert.isNull(declaredScope(permission.dbWrite()))
  })

  test('the registration choke refuses an undeclared seam, and names what to declare', ({
    assert,
  }) => {
    assert.deepEqual([...permissionsGatingSeam('schedule')], ['scheduler'])
    assert.deepEqual([...permissionsGatingSeam('dataChange')], ['data_change'])
    assert.throws(
      () => assertSeamPermitted('schedule', 'reporting', []),
      /registers a "schedule" seam without declaring `permission.scheduler`/
    )
    assert.doesNotThrow(() =>
      assertSeamPermitted('schedule', 'reporting', [permission.scheduler()])
    )
    assert.throws(
      () => assertSeamPermitted('schedule', 'reporting', [permission.dbWrite()]),
      /without declaring `permission.scheduler`/,
      'a declaration of the wrong kind is not a declaration of this one'
    )
  })

  test('a `data_change` payload is enforced, so an unscoped subscription is refused', ({
    assert,
  }) => {
    const declared = [permission.dataChange('users')]
    assert.doesNotThrow(() => assertSeamPermitted('dataChange', 'reporting', declared, ['users']))
    assert.throws(
      () => assertSeamPermitted('dataChange', 'reporting', declared, ['users', 'orders']),
      /reaching orders, which its `data_change` permission does not declare/
    )
    assert.throws(
      () => assertSeamPermitted('dataChange', 'reporting', declared, undefined),
      /with no scope while its `data_change` permission declares users/,
      'an omitted `models` observes every model, which is wider than what the operator consented to'
    )
  })

  test('a declaration is recorded by name, and a conflicting one under the same name is refused', ({
    assert,
  }) => {
    resetPluginDeclarationsForTest()
    try {
      assert.deepEqual(
        [...declaredPluginPermissions(UNTRUSTED)],
        [],
        'an unrecorded name reads as the empty set, which is the contained posture: this is the ' +
          'read that must not fold "I have no record" into a grant'
      )
      declarePluginPermissions(UNTRUSTED, [permission.dbWrite()])
      assert.doesNotThrow(
        () => declarePluginPermissions(UNTRUSTED, [permission.dbWrite()]),
        'an identical re-declaration is a module evaluated twice, not a conflict anybody wrote'
      )
      assert.throws(
        () => declarePluginPermissions(UNTRUSTED, [permission.scheduler()]),
        /two plugins are registered as "reporting" with different `permissions` sections/
      )
    } finally {
      resetPluginDeclarationsForTest()
    }
  })
})

test.group('PLT-03 the unnamed invocation record the doctor reports', () => {
  test('an unnamed invocation is recorded by its label and a named one is not', ({ assert }) => {
    resetUnnamedInvocationsForTest()
    try {
      withAllowlist('', () => {
        enterPluginInvocation(undefined, 'audit-destination', () => undefined)
        enterPluginInvocation(UNTRUSTED, 'reporting-authorizer', () => undefined)
      })
      const seen = unnamedInvocations()
      assert.deepEqual([...seen.labels], ['audit-destination'])
      assert.equal(seen.overflowed, 0)
    } finally {
      resetUnnamedInvocationsForTest()
    }
  })

  test('the label set is bounded and the overflow is counted rather than dropped', ({ assert }) => {
    resetUnnamedInvocationsForTest()
    try {
      withAllowlist('', () => {
        for (let n = 0; n < 70; n += 1) {
          enterPluginInvocation(undefined, `label-${n}`, () => undefined)
        }
      })
      const seen = unnamedInvocations()
      assert.equal(seen.labels.length, 64, 'a label is caller-supplied, so the set has a ceiling')
      assert.equal(
        seen.overflowed,
        6,
        'and what the ceiling cost is counted, so a report can say so'
      )
    } finally {
      resetUnnamedInvocationsForTest()
    }
  })
})

test.group('PLT-01 the three controls read the object', () => {
  test('the core-access funnel refuses an invocation whose capability denies host singletons', ({
    assert,
  }) => {
    withAllowlist('', () => {
      enterPluginInvocation(UNTRUSTED, SPEC_LABEL, () => {
        assert.throws(
          () => assertCoreAccessAllowed('tenant-repository'),
          /refusing untrusted plugin "reporting" access to core "tenant-repository"/
        )
      })
    })
  })

  test('the funnel is a no-op for a granted invocation and outside any invocation', ({
    assert,
  }) => {
    withAllowlist('analytics', () => {
      enterPluginInvocation(TRUSTED, SPEC_LABEL, () => {
        assert.doesNotThrow(() => assertCoreAccessAllowed('tenant-repository'))
      })
    })
    // Outside any invocation is core's own code, which holds no capability. PLT-01 does NOT close
    // the direction of that default and says so: this test records the behaviour rather than
    // claiming it is contained.
    assert.doesNotThrow(() => assertCoreAccessAllowed('tenant-repository'))
  })

  test('the funnel throws the typed exception and attributes the plugin', ({ assert }) => {
    withAllowlist('', () => {
      enterPluginInvocation(UNTRUSTED, SPEC_LABEL, () => {
        try {
          assertCoreAccessAllowed('tenant-repository')
          assert.fail('expected a refusal')
        } catch (error) {
          assert.instanceOf(error, UnauthorizedCoreAccessException)
          assert.equal((error as UnauthorizedCoreAccessException).plugin, UNTRUSTED)
        }
      })
    })
  })

  test('a sensitive capability is refused to an invocation whose capability denies them', ({
    assert,
  }) => {
    const registry = new CapabilityRegistry()
    withAllowlist('analytics', () => {
      registry.register(defineCapability({ name: 'keys', api: {}, sensitive: true }), TRUSTED)
    })
    withAllowlist('', () => {
      enterPluginInvocation(UNTRUSTED, SPEC_LABEL, () => {
        assert.throws(
          () => registry.consume(KEYS),
          /refusing to let untrusted plugin "reporting" consume sensitive capability "keys"/
        )
        try {
          registry.consume(KEYS)
        } catch (error) {
          assert.instanceOf(error, CapabilityTrustException)
        }
      })
    })
  })

  test('a sensitive capability is served to a granted invocation, and to core', ({ assert }) => {
    const api = { sign: () => 'x' }
    const registry = new CapabilityRegistry()
    withAllowlist('analytics', () => {
      registry.register(defineCapability({ name: 'keys', api, sensitive: true }), TRUSTED)
      enterPluginInvocation(TRUSTED, SPEC_LABEL, () => {
        assert.strictEqual(registry.consume(KEYS), api)
      })
    })
    assert.strictEqual(registry.consume(KEYS), api)
  })

  test('a NON-sensitive capability is served to a contained invocation, which is the degradable half', ({
    assert,
  }) => {
    // The trust gate is scoped to `sensitive` provisions and widening it would turn optional,
    // degradable composition into a trust surface. `capability_requirement.spec.ts` owns the
    // absence postures; this is the one line of overlap and it is here because the reader changed.
    const api = { render: () => 'x' }
    const registry = new CapabilityRegistry()
    registry.register(defineCapability({ name: 'pdf', api }))
    withAllowlist('', () => {
      enterPluginInvocation(UNTRUSTED, SPEC_LABEL, () => {
        assert.strictEqual(registry.consume(PDF), api)
      })
    })
  })
})
