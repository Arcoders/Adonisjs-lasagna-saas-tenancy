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
import { envelopeRefusal } from '../../../../src/health/unpublished/safe_fix_registry.js'
import {
  applyFix,
  applyHeal,
  applyReconcile,
} from '../../../../src/health/unpublished/apply_fix.js'
import circuitBreakerCheck from '../../../../src/health/unpublished/circuit_breaker_check.js'
import { breaker } from '../../../../src/observability/breaker.js'
import type { CircuitMetrics, TenantBreaker } from '../../../../src/contracts/breaker.js'
import { builtInChecks } from '../../../../src/health/built_in_checks.js'
import { MockTenantRepository } from '../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../src/testing/builders.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { DoctorContext, DiagnosisIssue } from '../../../../src/health/types.js'

/**
 * "The doctor never harms the patient", made into data, and the read that makes it a control.
 *
 * ## WHAT THIS FILE SAID UNTIL 2026-12-23, AND WHY IT IS WORTH KEEPING
 *
 * It measured `safe_fix_registry.ts` as an ORPHAN: nothing under `src` imported it, `apply_fix.ts`
 * never consulted it, and the three machine checks its docblock claimed did not exist. So it wrote
 * the cross-checks it could and closed with "CORRECT and not LOAD-BEARING", on the argument that a
 * bare import would have banked coverage for a table no shipped code read.
 *
 * ## WHAT STANDS ON IT NOW
 *
 * Every envelope asks `envelopeRefusal` before it touches a tenant, and the last group here drives
 * each one with a code it must not act on. C2, that every code a check emits is in one table or the
 * other, is `fix_coverage_completeness.spec.ts`, which reads the source because most of these codes
 * need a server in a bad state. What remains here is the shape of the tables, their tie to the
 * lattice, and the fixable codes that can be produced by running the checks with no database.
 *
 * THE DO-NO-HARM HARNESS STILL DOES NOT EXIST. An effect class says what an envelope was written to
 * honour, and no run in this repository has shown it against a real server.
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
    // axis no lattice function reads. The lattice is still an orphan, which is why this is the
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
    // C1 as a RUN rather than as a reading of the source: the codes are collected by running every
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

test.group('an envelope acts only on a code registered for it', () => {
  /** A repository that fails the case if anything asks it for a tenant. */
  function untouched(reads: string[]): DoctorContext {
    const repo = new MockTenantRepository([buildTestTenant({ id: 't1', status: 'provisioning' })])
    const find = repo.findByIdOrFail.bind(repo)
    repo.findByIdOrFail = (async (id: string, withDeleted?: boolean) => {
      reads.push(id)
      return find(id, withDeleted)
    }) as typeof repo.findByIdOrFail
    return { tenants: [], repo, attemptFix: true }
  }
  const issueOf = (code: string): DiagnosisIssue => ({
    code,
    severity: 'warn',
    message: code,
    tenantId: 't1',
    fixable: true,
  })

  test('the registry answers for each pair of code and envelope, and only its own is admitted', ({
    assert,
  }) => {
    for (const fix of SAFE_FIXES) {
      for (const envelope of ENVELOPES) {
        const refusal = envelopeRefusal(fix.code, envelope)
        if (envelope === fix.envelope) assert.isNull(refusal, fix.code)
        else assert.include(refusal ?? '', `the ${fix.envelope} envelope`, fix.code)
      }
    }
    assert.match(envelopeRefusal('nobody_registered_this', 'heal') ?? '', /no safe fix/)
    // A code the other table lists is refused for the same reason, which is what that table means.
    assert.match(envelopeRefusal('schema_orphan', 'heal') ?? '', /no safe fix/)
  })

  test('NO TENANT IS READ, LET ALONE WRITTEN, for a code the envelope is not registered for', async ({
    assert,
  }) => {
    // Three envelopes and two ways to be wrong: a code nobody registered, and a code registered for
    // a different envelope, which is the one that would run the wrong repair on the right tenant.
    const reads: string[] = []
    const ctx = untouched(reads)
    let mutated = 0
    const status = async (issue: DiagnosisIssue) =>
      applyFix(ctx, issue, async () => void mutated++, { action: 'spec' })
    const heal = async (issue: DiagnosisIssue) => applyHeal(issue)
    const reconcile = async (issue: DiagnosisIssue) =>
      applyReconcile(ctx, issue, {
        from: 'a',
        to: 'b',
        schema: 's',
        source: new Set(),
        aliasMap: new Map(),
        expected: null,
      })
    for (const [run, wrong] of [
      [status, 'schema_missing'],
      [heal, 'provisioning_stalled'],
      [reconcile, 'migration_behind'],
    ] as const) {
      for (const [code, reason] of [
        ['nobody_registered_this', /no safe fix is registered/],
        [wrong, /is registered for the/],
      ] as const) {
        const issue = issueOf(code)
        await run(issue)
        assert.equal(issue.meta?.fixed, false, code)
        assert.match(String(issue.meta?.fixError), reason, code)
      }
    }
    assert.equal(mutated, 0)
    assert.isEmpty(reads)
  })

  test('and a registered code is still applied, so the refusal is not a blanket one', async ({
    assert,
  }) => {
    const reads: string[] = []
    let mutated = 0
    const issue = issueOf('provisioning_stalled')
    await applyFix(untouched(reads), issue, async () => void mutated++, { action: 'spec' })
    assert.equal(mutated, 1)
    assert.deepEqual(reads, ['t1'])
    assert.equal(issue.meta?.fixed, true)
  })
})

test.group('the circuit envelope, which lives in its own check', (group) => {
  // The fourth envelope is not a function in `apply_fix.ts`: the check resets the breaker itself, so
  // the read of the registry is a line of its own and it had no case of any kind.
  const reset: string[] = []
  group.each.setup(() => {
    reset.length = 0
    const own = breaker as TenantBreaker & Record<string, unknown>
    const open: CircuitMetrics = {
      tenantId: 't1',
      state: 'OPEN',
      failures: 3,
      successes: 0,
      fallbackCalls: 0,
    }
    // Own properties over the instance, so deleting them gives the class its methods back.
    own.getAllMetrics = () => ({ t1: open, t2: { ...open, tenantId: 't2', state: 'CLOSED' } })
    own.reset = (tenantId: string) => void reset.push(tenantId)
    return () => {
      delete (own as Record<string, unknown>).getAllMetrics
      delete (own as Record<string, unknown>).reset
    }
  })
  const run = async (attemptFix: boolean) => {
    const ctx: DoctorContext = { tenants: [], repo: new MockTenantRepository(), attemptFix }
    return (await circuitBreakerCheck.run(ctx)) as DiagnosisIssue[]
  }

  test('an open circuit is reported without being touched, and reset under --fix', async ({
    assert,
  }) => {
    const [reported, ...rest] = await run(false)
    assert.equal(reported?.code, 'circuit_open')
    assert.isEmpty(rest, 'a closed circuit was reported')
    assert.isEmpty(reset, 'the circuit was reset with no --fix')

    const [fixed] = await run(true)
    assert.deepEqual(reset, ['t1'])
    assert.equal(fixed?.meta?.fixed, true)
  })

  test('and with its descriptor gone it resets nothing and says why', async ({ assert }) => {
    // The registry is what is varied, because the check's code is a constant and the refusal is
    // about the table. The descriptor is put back in `finally`, since the map is module state.
    const index = SAFE_FIX_BY_CODE as Map<string, (typeof SAFE_FIXES)[number]>
    const descriptor = index.get('circuit_open')!
    index.delete('circuit_open')
    try {
      const [issue] = await run(true)
      assert.isEmpty(reset)
      assert.equal(issue?.meta?.fixed, false)
      assert.match(String(issue?.meta?.fixError), /no safe fix is registered for "circuit_open"/)
    } finally {
      index.set('circuit_open', descriptor)
    }
  })
})
