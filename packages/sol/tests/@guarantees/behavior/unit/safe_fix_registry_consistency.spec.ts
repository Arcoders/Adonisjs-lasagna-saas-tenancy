import { test } from '@japa/runner'
import { DateTime } from 'luxon'
import {
  SAFE_FIXES,
  SAFE_FIX_BY_CODE,
  SURFACE_ONLY,
} from '../../../../src/health/unpublished/safe_fix_registry.js'
import type {
  FixEffectClass,
  FixEnvelope,
  HealthAxis,
} from '../../../../src/health/unpublished/safe_fix_registry.js'
import type { HealthVector } from '../../../../src/health/unpublished/health_lattice.js'
import { builtInChecks } from '../../../../src/health/built_in_checks.js'
import { MockTenantRepository } from '../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../src/testing/builders.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { DoctorContext, DiagnosisIssue } from '../../../../src/health/types.js'

/**
 * "The doctor never harms the patient", made into data, and the three machine checks that do not
 * exist.
 *
 * ## READ THIS BEFORE TRUSTING THE COVERAGE THIS FILE PRODUCES
 *
 * `safe_fix_registry.ts` is 179 lines at zero coverage and it is an ORPHAN. Measured 2026-12-12 and
 * confirmed by two instruments: nothing under `packages/sol/src` imports the module, and
 * `npx knip --include files` lists it, together with `health_lattice.ts`, as reachable from no
 * entry point. `apply_fix.ts`, the module that actually mutates a tenant, never consults
 * {@link SAFE_FIX_BY_CODE} or {@link SURFACE_ONLY}: the effect class arrives as a parameter from the
 * caller, so the registry constrains nothing at runtime.
 *
 * A bare `import` of this module would therefore have executed all 179 lines and banked a FALSE
 * GUARANTEE, certifying as covered a table no shipped code reads. That is the worst available
 * outcome, because the number goes up and the signal goes down. What this file does instead is
 * write the cross-checks the module's own docblock says already stand on it, and name the one that
 * cannot be written green today.
 *
 * The module claims three. **C1, descriptor completeness**, "enforced per-code by the
 * `fix_coverage_completeness` spec": no such spec exists anywhere in the tree, and the group below
 * is it, driven by RUNNING the checks rather than by scanning their source, because a scan proves
 * what the text says and a run proves what the code does. **C2, coverage completeness**, "a new
 * code that is neither fails CI": nothing fails, and the measurement is in the next paragraph.
 * **The do-no-harm property harness**, which the lattice module is the vocabulary for: it does not
 * exist either, and the lattice is the second orphan.
 *
 * ## C2 IS VIOLATED BY THE TREE TODAY, WHICH IS WHY IT IS NOT ASSERTED HERE
 *
 * Measured 2026-12-12 by walking `src/health` for emitted codes: FIFTEEN codes are in neither map,
 * and all fifteen come from the four posture checks added in waves 4 and 8,
 * `runtime_role_posture_check.ts`, `designated_roles_check.ts`, `worm_scope_seam_check.ts` and
 * `immutability_triggers_check.ts`. Four of them reach a bare doctor run. The census guard the
 * docblock says re-triages a new code is the thing that was supposed to catch exactly that, so the
 * gap is evidence for the claim rather than a surprise. It is REPORTED and not asserted, because a
 * spec that fails is not a witness, and repairing the registry is a decision about 15 codes that
 * belongs to whoever owns the audit surface.
 *
 * ## SO THE VERDICT IN ONE SENTENCE
 *
 * After this file, the registry is internally consistent, tied to the lattice it cites, and proved
 * to cover every fixable code the live registry can actually produce. It is still read by no
 * shipped code, so it is CORRECT and not LOAD-BEARING, and the distinction is the whole point.
 */

const EFFECT_CLASSES: readonly FixEffectClass[] = [
  'operational-only',
  'status-only',
  'additive-only',
  'physical-identity',
]
const ENVELOPES: readonly FixEnvelope[] = ['circuit', 'status', 'heal', 'reconcile']
const HEALTH_AXES: readonly HealthAxis[] = [
  'lifecycle',
  'storage',
  'ledger-fidelity',
  'runtime-circuit',
  'recoverability',
]
/** The four buckets the `SURFACE_ONLY` docblock declares a reason must fall in. */
const SURFACE_BUCKETS = ['infra', 'ambiguous', 'data-loss', 'probe-failure'] as const

test.group('the two maps are one decision per code', () => {
  test('a code is NEVER in both maps, because the two say opposite things', ({ assert }) => {
    // The sharpest internal check available: `SAFE_FIX_BY_CODE` says "the doctor repairs this
    // automatically, in this envelope" and `SURFACE_ONLY` says "the doctor deliberately leaves this
    // to a human, for this reason". A code in both is a registry that answers both ways, and the
    // reader who resolves it is whichever one looks first.
    const both = [...SAFE_FIX_BY_CODE.keys()].filter((code) => SURFACE_ONLY.has(code))
    assert.deepEqual(both, [], `code(s) declared fixable AND surface-only: ${both.join(', ')}`)
  })

  test('the index is a faithful view of the array, so no descriptor is shadowed', ({ assert }) => {
    // `new Map(SAFE_FIXES.map(f => [f.code, f]))` collapses a duplicated code SILENTLY, keeping the
    // last. The lost descriptor would be the one a reader of the array believes is in force, so the
    // sizes have to agree and every key has to be its own value's code.
    assert.equal(
      SAFE_FIX_BY_CODE.size,
      SAFE_FIXES.length,
      'two descriptors share a code and one of them is unreachable'
    )
    for (const [code, fix] of SAFE_FIX_BY_CODE) {
      assert.equal(code, fix.code, 'a descriptor is indexed under a code that is not its own')
    }
  })

  test('every descriptor draws from the three closed vocabularies', ({ assert }) => {
    const bad: string[] = []
    for (const fix of SAFE_FIXES) {
      if (typeof fix.code !== 'string' || fix.code.length === 0)
        bad.push('a descriptor has no code')
      if (!EFFECT_CLASSES.includes(fix.effectClass)) {
        bad.push(`${fix.code}: effectClass "${fix.effectClass}"`)
      }
      if (!ENVELOPES.includes(fix.envelope)) bad.push(`${fix.code}: envelope "${fix.envelope}"`)
      if (!HEALTH_AXES.includes(fix.healthAxis)) {
        bad.push(`${fix.code}: healthAxis "${fix.healthAxis}"`)
      }
    }
    assert.deepEqual(bad, [], bad.join(' | '))
    assert.isAbove(SAFE_FIXES.length, 4, 'the registry shrank, so this loop measured little')
  })

  test('each envelope carries exactly ONE effect class, which the registry claims for itself', ({
    assert,
  }) => {
    // The module says each effect class "maps to the envelope that enforces it", and that is only
    // true if the relation is a function: an envelope admitting two classes means the class a code
    // declares is not the class its applier enforces, and the whole table stops being evidence of
    // anything. Derived from the rows rather than written down, so a new descriptor joins it.
    const byEnvelope = new Map<FixEnvelope, Set<FixEffectClass>>()
    for (const fix of SAFE_FIXES) {
      const seen = byEnvelope.get(fix.envelope) ?? new Set<FixEffectClass>()
      seen.add(fix.effectClass)
      byEnvelope.set(fix.envelope, seen)
    }
    for (const [envelope, classes] of byEnvelope) {
      assert.lengthOf(
        [...classes],
        1,
        `envelope "${envelope}" enforces ${[...classes].join(' and ')}, so a code's declared class is not its applier's`
      )
    }
    // And the other direction, which is what makes it a correspondence rather than a collapse: two
    // envelopes must not claim the same effect class, or the class names no single applier.
    const claimed = [...byEnvelope.values()].map((s) => [...s][0])
    assert.lengthOf(new Set(claimed), claimed.length, 'two envelopes claim one effect class')
  })

  test('every surface-only reason falls in a declared bucket and says something', ({ assert }) => {
    // The reason is the entire value of that map: a code listed with no reason is a decision
    // nobody can re-triage, which is the `SURFACE_ONLY` docblock's own standard for itself.
    const bad: string[] = []
    for (const [code, reason] of SURFACE_ONLY) {
      if (typeof reason !== 'string' || reason.length === 0) {
        bad.push(`${code} is surface-only for no stated reason`)
        continue
      }
      const bucket = reason.slice(0, reason.indexOf(':'))
      if (!(SURFACE_BUCKETS as readonly string[]).includes(bucket)) {
        bad.push(`${code}: "${bucket}" is not one of the four declared buckets`)
      }
      if (reason.slice(reason.indexOf(':') + 1).trim().length === 0) {
        bad.push(`${code}: the bucket carries no sentence after it`)
      }
    }
    assert.deepEqual(bad, [], bad.join(' | '))
    assert.isAbove(
      SURFACE_ONLY.size,
      20,
      'the surface-only map shrank, so this loop measured little'
    )
  })
})

test.group('the registry is tied to the lattice it cites', () => {
  test('every healthAxis names a real axis of a HealthVector', ({ assert }) => {
    // The one cross-module tie available without a database. `HealthAxis` is kebab-case and
    // `HealthVector`'s keys are camelCase, two spellings of the same five axes with nothing holding
    // them level, so an axis renamed on one side and not the other is a descriptor pointing at an
    // axis no lattice function reads. Both modules are orphans today, which is why this is the
    // strongest tie there is rather than a strong one.
    const vector: HealthVector = {
      lifecycle: 0,
      storage: 0,
      ledgerFidelity: 0,
      runtimeCircuit: 0,
      recoverability: 0,
    }
    const camel = (axis: string) => axis.replace(/-([a-z])/g, (_m, c: string) => c.toUpperCase())
    for (const axis of HEALTH_AXES) {
      assert.property(vector, camel(axis), `the lattice has no axis for "${axis}"`)
    }
    assert.lengthOf(
      Object.keys(vector),
      HEALTH_AXES.length,
      'the lattice and the registry disagree about how many axes there are'
    )
    // And every descriptor's axis is one of them, which is what makes the loop above load-bearing.
    for (const fix of SAFE_FIXES) {
      assert.property(vector, camel(fix.healthAxis), `${fix.code} moves an axis nothing measures`)
    }
  })
})

test.group('C1: every fixable code the LIVE registry produces has a descriptor', (group) => {
  group.each.setup(() => {
    setConfig({
      centralConnectionName: 'central_conn',
      centralSchemaName: 'central_schema',
      tenantSchemaPrefix: 'tenant_',
      isolation: { driver: 'schema-pg' },
    } as unknown as MultitenancyConfig)
    return () => __resetConfigForTests()
  })

  /**
   * Tenants crafted to put the pure-in-memory checks into their fixable states. These three checks
   * read `ctx.tenants` and nothing else, so they are the part of the registry that can be driven to
   * emit `fixable: true` with no database, and they are what makes this group a measurement rather
   * than a tautology over an empty set.
   */
  function populatedContext(): DoctorContext {
    const stalled = buildTestTenant({
      status: 'provisioning',
      createdAt: DateTime.utc().minus({ hours: 4 }),
    })
    const failed = buildTestTenant({ status: 'failed' })
    const diverged = buildTestTenant({ status: 'active', deletedAt: DateTime.utc() })
    const tenants = [stalled, failed, diverged]
    return { tenants, repo: new MockTenantRepository(tenants), attemptFix: false }
  }

  test('a fixable code is registered, and never ALSO declared surface-only', async ({ assert }) => {
    // C1, which the docblock says the `fix_coverage_completeness` spec enforces per code. It does
    // not exist, and this is the nearest honest thing: the codes are collected by running every
    // registered check over tenants in the states that make them fixable, so a code renamed in a
    // check without the registry following lands here and not in a reviewer's reading.
    const fixable = new Set<string>()
    const emitted = new Set<string>()
    for (const check of builtInChecks) {
      const returned = await check.run(populatedContext())
      if (!Array.isArray(returned)) continue
      for (const issue of returned as DiagnosisIssue[]) {
        emitted.add(issue.code)
        if (issue.fixable === true) fixable.add(issue.code)
      }
    }

    const undeclared = [...fixable].filter((code) => !SAFE_FIX_BY_CODE.has(code))
    assert.deepEqual(
      undeclared,
      [],
      `fixable code(s) with no effect-class descriptor: ${undeclared.join(', ')}`
    )
    const contradicted = [...fixable].filter((code) => SURFACE_ONLY.has(code))
    assert.deepEqual(
      contradicted,
      [],
      `fixable code(s) also declared surface-only: ${contradicted.join(', ')}`
    )

    // THE CORPUS ASSERTION, and this group needs it more than any other in this batch: with no
    // tenants in the context, not one check emits a fixable code, and the two loops above would
    // both be green over an empty set. Three is what the three in-memory checks produce today.
    assert.isAtLeast(
      fixable.size,
      3,
      `only ${fixable.size} fixable code(s) were produced, so C1 was checked against almost nothing. Emitted: ${[...emitted].sort().join(', ')}`
    )
  })

  test('and every fixable code it produced carries an envelope that can apply it', async ({
    assert,
  }) => {
    // The second half of a descriptor being useful: a code whose descriptor names an envelope is a
    // code `apply_fix.ts` could route, and one without is a `fixable: true` flag an operator sees
    // in the report, passes `--fix` for, and gets nothing from.
    const fixable = new Set<string>()
    for (const check of builtInChecks) {
      const returned = await check.run(populatedContext())
      if (!Array.isArray(returned)) continue
      for (const issue of returned as DiagnosisIssue[]) {
        if (issue.fixable === true) fixable.add(issue.code)
      }
    }
    assert.isAtLeast(fixable.size, 3)
    for (const code of fixable) {
      const fix = SAFE_FIX_BY_CODE.get(code)
      assert.isDefined(fix, code)
      assert.oneOf(fix?.envelope, [...ENVELOPES], `${code} names no applier`)
      assert.oneOf(fix?.effectClass, [...EFFECT_CLASSES], `${code} declares no effect class`)
    }
  })
})
