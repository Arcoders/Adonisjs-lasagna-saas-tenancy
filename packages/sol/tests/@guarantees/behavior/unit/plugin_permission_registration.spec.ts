import { test } from '@japa/runner'
import type { ApplicationService } from '@adonisjs/core/types'
import {
  definePlugin,
  type PluginProviderConstructor,
} from '../../../../src/plugin/define_plugin.js'
import { schedule } from '../../../../src/plugin/builders.js'
import { resetPluginDeclarationsForTest } from '../../../../src/plugin/unpublished/plugin_declarations.js'
import PluginBootException from '../../../../src/plugin/plugin_boot_exception.js'
import { permission, type PluginPermission } from '../../../../src/plugin/plugin_permissions.js'
import type { TenantDataChangeSubscription } from '../../../../src/events/tenant_data_changed.js'

/**
 * PLT-02's registration witnesses, taken through the REAL `definePlugin` facade.
 *
 * WHY THESE EXIST BESIDE THE UNIT CASES IN `plugin_capabilities.spec.ts`, which is the one lesson
 * F26 paid for in this same wave. Its ninth plant dropped `name` from
 * `registerTenantRequestMacro(entry, name)` in the dispatcher and the entire suite stayed GREEN: the
 * attribution witness called the installer directly and never the facade, and the scan's other rules
 * read the seam's own module and never the dispatcher that feeds it. So the identity could be lost at
 * the one place every registration passes through and nothing would have said a word. The explanation
 * was not the guard; it was the witness. `assertSeamPermitted` has its own cases next door, and these
 * are the ones that fail when the CALL to it is deleted from `define_plugin.ts`.
 *
 * WHAT THESE DRIVE AND WHAT THEY DO NOT. They construct a real provider and run its real `boot()` and
 * `ready()` against a minimal app, which is enough because the choke runs before either seam reaches
 * its registry. The admitted cases assert the refusal is NOT this phase rather than asserting a
 * registration landed: a scheduler registration needs a container and a data-change subscription
 * needs a constructed emitter, and a witness that stubbed both would be asserting about the stubs.
 * What matters here is which side of the choke the boot came out on, and that is what `phase` says.
 */

/**
 * The smallest app a `definePlugin` provider boots against.
 *
 * Every section here is a closure over no app state, so the only member the provider actually reaches
 * on the admitted path is `container.make`, and that is where the admitted cases are allowed to fail.
 */
function appStub(): ApplicationService {
  return {
    container: {
      make: () => {
        throw new Error('container reached')
      },
    },
  } as unknown as ApplicationService
}

/**
 * Run one lifecycle phase of a provider and report the phase a `PluginBootException` attributed.
 *
 * The provider's `boot` and `ready` are OPTIONAL on `SatelliteProviderContract` and return
 * `void | Promise<void>`, so the call is made here once rather than asserted away at nine call sites.
 */
async function bootPhase(
  Plugin: PluginProviderConstructor,
  phase: 'boot' | 'ready'
): Promise<string | null> {
  try {
    await new Plugin(appStub())[phase]?.()
    return 'no error'
  } catch (error) {
    return error instanceof PluginBootException ? (error.phase ?? null) : null
  }
}

/** The whole chain of messages a boot failure carries, since the cause holds the detail. */
async function bootMessage(
  Plugin: PluginProviderConstructor,
  phase: 'boot' | 'ready'
): Promise<string> {
  try {
    await new Plugin(appStub())[phase]?.()
    return '(no error)'
  } catch (error) {
    const parts: string[] = []
    let current: unknown = error
    while (current instanceof Error) {
      parts.push(current.message)
      current = (current as { cause?: unknown }).cause
    }
    return parts.join(' | ')
  }
}

function scheduledPlugin(permissions: readonly PluginPermission[]) {
  return definePlugin({
    name: 'reporting',
    satelliteApi: 1,
    permissions,
    schedules: () => [schedule({ name: 'nightly', job: 'reporting:nightly', cron: '0 3 * * *' })],
  })
}

function subscribingPlugin(
  permissions: readonly PluginPermission[],
  subscription: TenantDataChangeSubscription
) {
  return definePlugin({
    name: 'reporting',
    satelliteApi: 1,
    permissions,
    onDataChange: () => [subscription],
  })
}

// @sol-invariant PLT-02 spec
test.group('PLT-02 a seam the plugin never declared fails the boot', (group) => {
  // The declaration registry is keyed on the name and lives for the process, and every plugin here
  // is called `reporting` on purpose, because reusing the slug is what proves the refusal in
  // `plugin_declarations.ts` does not fire for an identical set and does for a different one.
  group.each.setup(() => resetPluginDeclarationsForTest())
  group.each.teardown(() => resetPluginDeclarationsForTest())

  test('a `schedules` section with no `scheduler` permission aborts the deploy', async ({
    assert,
  }) => {
    const Plugin = scheduledPlugin([])
    const phase = await bootPhase(Plugin, 'boot')
    assert.equal(
      phase,
      'permissions',
      'the refusal is attributed to the declaration and not to the seam: the seam is well formed ' +
        'and the plugin never said it would register one'
    )
  })

  test('the refusal names the seam and the builder to declare', async ({ assert }) => {
    const Plugin = scheduledPlugin([])
    const message = await bootMessage(Plugin, 'boot')
    assert.match(message, /registers a "schedule" seam/)
    assert.match(message, /`permission\.scheduler`/)
    assert.match(
      message,
      /package\.json#lasagnaSatellite\.permissions/,
      'and it names BOTH places the declaration has to live, because declaring it in one is what ' +
        '`check-plugin-permissions.mjs` rule 1 exists to catch'
    )
  })

  test('declaring `scheduler` admits the registration', async ({ assert }) => {
    const Plugin = scheduledPlugin([permission.scheduler()])
    const phase = await bootPhase(Plugin, 'boot')
    assert.notEqual(
      phase,
      'permissions',
      'the choke is past; what fails now is the app stub this spec deliberately does not build'
    )
  })

  test('a permission of the wrong kind is not a declaration of this one', async ({ assert }) => {
    const Plugin = scheduledPlugin([permission.dbWrite(), permission.networkExternal()])
    const phase = await bootPhase(Plugin, 'boot')
    assert.equal(phase, 'permissions')
  })

  test('an `onDataChange` section with no `data_change` permission aborts the ready phase', async ({
    assert,
  }) => {
    const Plugin = subscribingPlugin([], { models: ['users'], handle: () => {} })
    const phase = await bootPhase(Plugin, 'ready')
    assert.equal(phase, 'permissions')
  })

  test('a subscription reaching a model the declaration does not name is refused', async ({
    assert,
  }) => {
    const Plugin = subscribingPlugin([permission.dataChange('users')], {
      models: ['users', 'orders'],
      handle: () => {},
    })
    const message = await bootMessage(Plugin, 'ready')
    assert.match(message, /reaching orders, which its `data_change` permission does not declare/)
  })

  test('a subscription with `models` OMITTED is refused rather than widened', async ({
    assert,
  }) => {
    // The sharpest case in this file. `TenantDataChangeSubscription.models` is documented "Omit for
    // all", and `permission.dataChange` cannot disclose "all": `parsePluginPermission` rejects
    // `data_change` with no models as meaningless. So an omitted filter observes every write to
    // every tenant model under a declaration naming one, which is the disclosure gap PLT-02 closes
    // reappearing inside the declaration itself. It is BREAKING for a plugin that subscribed to
    // everything, and that is the right direction to break in.
    const Plugin = subscribingPlugin([permission.dataChange('users')], { handle: () => {} })
    const message = await bootMessage(Plugin, 'ready')
    assert.match(message, /with no scope while its `data_change` permission declares users/)
  })

  test('a subscription inside the declared model set is admitted', async ({ assert }) => {
    const Plugin = subscribingPlugin([permission.dataChange('users', 'orders')], {
      models: ['orders'],
      handle: () => {},
    })
    const phase = await bootPhase(Plugin, 'ready')
    assert.notEqual(phase, 'permissions')
  })

  test('a plugin that declares neither section boots past the choke untouched', async ({
    assert,
  }) => {
    // PLT-02 is additive for every plugin that uses no gated seam, which is three of the four
    // satellites in this workspace, and this is the case that says so.
    const Plugin = definePlugin({ name: 'quiet', satelliteApi: 1 })
    const phase = await bootPhase(Plugin, 'boot')
    assert.equal(phase, 'no error')
  })
})
// @sol-invariant-end PLT-02
