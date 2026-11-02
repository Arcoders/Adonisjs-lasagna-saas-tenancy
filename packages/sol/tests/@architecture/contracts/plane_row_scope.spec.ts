import { test } from '@japa/runner'
import { readdirSync } from 'node:fs'
import {
  PLANE_ROW_SCOPE,
  rowScopeOf,
  type RowScopePlane,
} from '../../../src/isolation/plane_row_scope.js'
// Declared beside `MultitenancyConfig` rather than beside its reader, which ABI-08 decided: see that
// type's docblock for the two `@adonisjs/core/http` imports the other placement put in
// `/isolation`'s golden.
import type { AcknowledgementFlag } from '../../../src/types/config.js'
import { DEFAULT_BACKOFFICE_RLS_GUC, DEFAULT_RLS_GUC } from '../../../src/isolation/rls.js'
import { ISOLATION_PLANES } from '../../../src/types/isolation_kind.js'
import { SOL_MIGRATIONS, type MigrationId } from '../../../src/types/migration_id.js'
import { OPT_IN_BUNDLES, SATELLITE_BUNDLES } from '../../../src/boot/configure_support.js'
import type { MultitenancyConfig } from '../../../src/types/config.js'

/**
 * ISO-09's record, and the two lists it is held against.
 *
 * WHAT A SPEC CAN AND CANNOT SAY ABOUT THIS INVARIANT. Most of ISO-09's mechanism is the compiler:
 * the record is `as const satisfies Record<Plane, PlaneRowScope>`, so a fourth plane, a missing
 * setter and a plane declared `row-scope` with no setting are all compile errors, and a spec cannot
 * observe a compile error at runtime. Those are watched by the type-level mutants in
 * `_evidence/round-2026-11-02/kill-iso05-mutants.mjs`, which compiles each one and requires `tsc` to
 * refuse it. What is left for this file is the record's CONTENT, which no type can hold: that the
 * tenant and backoffice planes carry the two settings a host's already-applied policies read, that
 * the central plane carries the second member rather than a fabricated setting, that the two
 * published constants are reads of the record rather than third spellings, and that every migration
 * the record names is one sol actually ships.
 *
 * THAT LAST ONE IS THE EXPENSIVE CHECK and the reason `SOL_MIGRATIONS` exists at all. A typo in an
 * `installedBy` would make the applied-migration ledger be asked about a row that can never exist,
 * every host would read as not having applied the backstop, and ISO-09's default install would refuse
 * every boot on a fact that is an artefact of the spelling. The compiler refuses an unknown name
 * because the type is closed, and this file is what keeps the closed list true of the disk.
 */

const STUBS_DIR = new URL('../../../stubs/migrations/', import.meta.url)

/** Every migration stub sol ships, by base name, read off the disk. */
function stubNames(): string[] {
  return readdirSync(STUBS_DIR)
    .filter((name) => name.endsWith('.stub'))
    .map((name) => name.slice(0, -'.stub'.length))
    .sort()
}

test.group('ISO-09 the plane row-scope record', () => {
  test('it answers for every plane and only for the planes that exist', ({ assert }) => {
    assert.deepEqual(Object.keys(PLANE_ROW_SCOPE).sort(), [...ISOLATION_PLANES].sort())
  })

  test('the two row-scope planes carry the settings a host already has applied', ({ assert }) => {
    // THESE TWO STRINGS ARE NOT FREE TO CHANGE and that is the whole point of asserting them
    // literally rather than deriving them. A host that applied the `rls-backoffice` bundle has a
    // policy reading `app.backoffice_tenant_id`, created by a migration that ran once; renaming the
    // setting here would leave that policy reading a name nothing sets, which makes
    // `nullif(current_setting(..., true), '')` NULL, which matches no rows. Every backoffice read
    // would return zero rows, fail-closed and silent, which is the exact failure ISO-09's catalog
    // guard exists to end and which ISO-08 gives that guard its projection for.
    assert.equal(rowScopeOf('tenant')?.guc, 'app.tenant_id')
    assert.equal(rowScopeOf('backoffice')?.guc, 'app.backoffice_tenant_id')
  })

  test('the central plane carries a reason instead of a fabricated setting', ({ assert }) => {
    // Totality without fabrication, which is the second member's reason for existing. A `Record` over
    // three planes that had to invent a setting for the one carrying no per-tenant rows would be the
    // conflation this bundle is named after, and `rowScopeOf` returning `undefined` here is the
    // honest negative answer rather than a refusal: asking the central plane for its setting is a
    // question with a real answer, unlike asking a model for its plane.
    const entry = PLANE_ROW_SCOPE.central
    assert.isFalse(entry.rowScope)
    assert.isAbove(entry.rowScope ? 0 : entry.reason.length, 40)
    assert.isUndefined(rowScopeOf('central'))
  })

  test('RowScopePlane is derived from the record and not written beside it', ({ assert }) => {
    // The type is what `driver.ts` keys `PlaneProtectionPolicy` on, so this asserts the VALUE-level
    // twin of it: the planes whose entry is the first member. If the two ever disagreed, a driver
    // could declare `row-scope` for a plane the derivation then refuses to arm, and discipline rule
    // 3 is what forbids the hand-written union that would let them.
    const derived = ISOLATION_PLANES.filter((plane) => PLANE_ROW_SCOPE[plane].rowScope)
    assert.deepEqual([...derived], ['tenant', 'backoffice'])
    const planes: RowScopePlane[] = ['tenant', 'backoffice']
    assert.deepEqual(planes, [...derived])
  })

  test('the two published constants read from the record', ({ assert }) => {
    // `rls.ts` carried a docblock promising this from the commit that landed ISO-02: "the day the
    // record lands these two lines read from it rather than declaring it". A third spelling of
    // either setting anywhere in the package is what ISO-10's stub scan and `guard.rls_guc_name`
    // exist to refuse, and this is the assertion that the first two are not already three.
    assert.equal(DEFAULT_RLS_GUC, PLANE_ROW_SCOPE.tenant.guc)
    assert.equal(DEFAULT_BACKOFFICE_RLS_GUC, PLANE_ROW_SCOPE.backoffice.guc)
  })

  test('each row-scope plane names a setter and a migration', ({ assert }) => {
    for (const plane of ['tenant', 'backoffice'] as const) {
      const entry = rowScopeOf(plane)
      // Narrowed before it is read rather than reached through `?.`, which would make both
      // assertions below pass over an absent entry: `isFunction(undefined?.set)` is the vacuous
      // green and `include(list, undefined)` is a type error that was hiding behind it.
      assert.isDefined(entry, `the ${plane} plane must carry a row-scope entry`)
      assert.isFunction(
        entry!.set,
        `the ${plane} plane must name the function that sets its setting`
      )
      assert.include([...SOL_MIGRATIONS], entry!.installedBy)
    }
  })

  test('the decline is a flag on the shared plane and refused on the tenant plane', ({
    assert,
  }) => {
    // ISO-09's extension of the audit of 2026-09-14, as content rather than as effect. NOTHING READS
    // `declinable` IN THIS TREE: the boot refusal that does lands with the default install later in
    // this wave, which the user decided on 2026-11-02 after being shown the alternative. So this
    // asserts what the record SAYS, and the commit that writes the refusal is the one that can assert
    // what it does.
    const backoffice = rowScopeOf('backoffice')!.declinable
    assert.deepEqual(backoffice, { flag: 'acknowledgeNoBackofficeBackstop' })

    const tenant = rowScopeOf('tenant')!.declinable
    assert.isTrue('declinable' in tenant && tenant.declinable === false)
    // The reason is the load-bearing half: under `rowscope-pg` the row predicate is the whole tenant
    // boundary, so there is no weaker posture to acknowledge.
    assert.include('declinable' in tenant ? tenant.reason : '', 'rowscope-pg')
  })

  test('the flag the record names is a key the configuration carries', ({ assert }) => {
    // `AcknowledgementFlag` is `Extract<keyof MultitenancyConfig, 'acknowledge${string}'>`, so this
    // is the compiler's assertion and these lines are what make it fail when it should. The first
    // compiles because the config carries the key; the second does not, which is ISO-09's extension
    // in its own words, "so a flag the record names and the configuration does not carry is a
    // compile error".
    const real: AcknowledgementFlag = 'acknowledgeNoBackofficeBackstop'
    // @ts-expect-error a flag the configuration does not carry is not an AcknowledgementFlag
    const bogus: AcknowledgementFlag = 'acknowledgeSomethingNobodyConfigured'
    void bogus
    // Written as a literal key rather than a computed one: `Partial<MultitenancyConfig>` with a
    // computed key of union type widens the value side to `Partial<unknown>`, which is tsc being
    // right rather than awkward. What the line is for is that the name the record carries is the name
    // the configuration answers to, and a literal says that more directly anyway.
    const config: Partial<MultitenancyConfig> = { acknowledgeNoBackofficeBackstop: true }
    assert.isTrue(config[real])
    // The other flag in the vocabulary, so this test fails if the type ever narrows to one member and
    // stops being derived from the configuration at all.
    const sibling: AcknowledgementFlag = 'acknowledgeNoMembershipGate'
    assert.notEqual(sibling, real)
  })
})

test.group('the migrations sol ships', () => {
  test('the closed list is exactly the stubs on disk, in both directions', ({ assert }) => {
    // Both directions, which is the mechanism rather than a nicety: the first catches the stub added
    // with no entry here, so a later `installedBy` could not name it, and the second catches the
    // entry that outlived its stub, which is the direction a hand-written list never fails in. It is
    // the same shape `SOL_BASE_MODELS` and `base_models.spec.ts` landed with one commit earlier, and
    // for the same measured reason: a list written in one file and consumed in another is a list the
    // next entry does not join.
    assert.deepEqual([...SOL_MIGRATIONS].sort(), stubNames())
  })

  test('every migration a configure bundle publishes is one this list names', ({ assert }) => {
    // ONE DIRECTION ONLY, and the reason is in `migration_id.ts`: two stubs are published by no
    // bundle yet. `create_worm_ledger_table` is WRM-11's and `create_platform_session_ledger` is
    // SCP-05's, and each joins a plan when its invariant lands. Asserting both directions would
    // either be red today or would force a bundle to exist before the invariant that needs it.
    const bundled = [
      ...Object.values(SATELLITE_BUNDLES).flat(),
      ...Object.values(OPT_IN_BUNDLES).flat(),
    ]
    for (const name of bundled) {
      assert.include([...SOL_MIGRATIONS], name as MigrationId)
    }
  })

  test('the two backstop migrations are the ones the record points at', ({ assert }) => {
    // The pair that ties ISO-09's record to the configure step: the names in the record have to be
    // the names the bundles publish, or a host runs `--with=rls-backoffice`, gets a policy, and the
    // ledger read still says the plane is unarmed.
    assert.deepEqual(OPT_IN_BUNDLES['rls'], [PLANE_ROW_SCOPE.tenant.installedBy])
    assert.deepEqual(OPT_IN_BUNDLES['rls-backoffice'], [PLANE_ROW_SCOPE.backoffice.installedBy])
  })
})
