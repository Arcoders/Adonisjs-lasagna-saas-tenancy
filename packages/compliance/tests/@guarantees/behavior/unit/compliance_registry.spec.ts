import { test } from '@japa/runner'
import {
  ComplianceReportService,
  NO_CONTEXT_MESSAGE,
} from '../../../../src/compliance_report_service.js'
import type {
  ComplianceContext,
  ComplianceControl,
  ControlDetection,
} from '../../../../src/types.js'

/** A context double. No control in this file reads it, so the shape is all that is needed. */
const ctx = {} as ComplianceContext

function control(
  id: string,
  frameworks: string[],
  detection: ControlDetection | (() => never)
): ComplianceControl {
  return {
    id,
    title: `control ${id}`,
    frameworks,
    detect: () => (typeof detection === 'function' ? detection() : detection),
  }
}

const satisfied: ControlDetection = {
  status: 'satisfied',
  evidence: 'the posture is in place',
  hostResponsibility: 'keep it in place',
}

const actionNeeded: ControlDetection = {
  status: 'action-needed',
  evidence: 'the posture is not in place',
  hostResponsibility: 'put it in place',
  remediation: 'do the thing',
}

const info: ControlDetection = {
  status: 'info',
  evidence: 'here is a fact',
  hostResponsibility: 'read it',
}

test.group('compliance | the registry is keyed by control id', () => {
  test('registering the same id twice replaces rather than duplicating', async ({ assert }) => {
    // A report listing one control twice would double-count it in the tally, so the tally
    // would say two things need fixing when one does.
    const service = new ComplianceReportService()
    service.register(control('ai:residency', ['gdpr:art30'], satisfied))
    service.register(control('ai:residency', ['gdpr:art30'], actionNeeded))

    assert.lengthOf(service.list(), 1)
    const report = await service.run({}, ctx)
    assert.deepEqual(report.totals, { satisfied: 0, actionNeeded: 1, info: 0 })
  })

  test('has and unregister answer about the id', ({ assert }) => {
    const service = new ComplianceReportService()
    service.register(control('a', [], satisfied))

    assert.isTrue(service.has('a'))
    service.unregister('a')
    assert.isFalse(service.has('a'))
    assert.lengthOf(service.list(), 0)
  })
})

test.group('compliance | a run selects controls and tallies them', () => {
  test('the framework filter matches the token prefix and not the whole token', async ({
    assert,
  }) => {
    const service = new ComplianceReportService()
    service.register(control('a', ['gdpr:art30'], satisfied))
    service.register(control('b', ['soc2:CC7.2'], satisfied))
    service.register(control('c', ['gdpr:art17', 'soc2:CC6.1'], satisfied))

    const gdpr = await service.run({ framework: 'gdpr' }, ctx)
    assert.deepEqual(
      gdpr.controls.map((r) => r.id),
      ['a', 'c']
    )

    // One control maps to several frameworks at once, which is the reason the tokens are
    // namespaced rather than a single enum: `c` answers both runs without duplicated logic.
    const soc2 = await service.run({ framework: 'soc2' }, ctx)
    assert.deepEqual(
      soc2.controls.map((r) => r.id),
      ['b', 'c']
    )
  })

  test('an absent framework means all, and so does the word all', async ({ assert }) => {
    const service = new ComplianceReportService()
    service.register(control('a', ['gdpr:art30'], satisfied))
    service.register(control('b', [], satisfied))

    assert.lengthOf((await service.run({}, ctx)).controls, 2)
    assert.lengthOf((await service.run({ framework: 'ALL' }, ctx)).controls, 2)
  })

  test('naming control ids overrides the framework filter', async ({ assert }) => {
    const service = new ComplianceReportService()
    service.register(control('a', ['gdpr:art30'], satisfied))
    service.register(control('b', ['soc2:CC7.2'], satisfied))

    const report = await service.run({ framework: 'gdpr', controls: ['b'] }, ctx)
    assert.deepEqual(
      report.controls.map((r) => r.id),
      ['b']
    )
  })

  test('the tally counts each status and every result carries its own identity', async ({
    assert,
  }) => {
    const service = new ComplianceReportService()
    service.register(control('a', ['gdpr:art30'], satisfied))
    service.register(control('b', ['gdpr:art17'], actionNeeded))
    service.register(control('c', ['gdpr:art32'], info))

    const report = await service.run({}, ctx)

    assert.deepEqual(report.totals, { satisfied: 1, actionNeeded: 1, info: 1 })
    assert.deepEqual(report.controls[1], {
      id: 'b',
      title: 'control b',
      frameworks: ['gdpr:art17'],
      ...actionNeeded,
    })
  })
})

test.group('compliance | a control that cannot run is not a control that passed', () => {
  test('a throwing control becomes action-needed and stays in the report', async ({ assert }) => {
    // Dropping it would make a broken posture check look like one fewer thing to fix, and the
    // tally would be indistinguishable from a host that had fixed it.
    const service = new ComplianceReportService()
    service.register(
      control('a', ['gdpr:art30'], () => {
        throw new Error('the probe could not reach the store')
      })
    )

    const report = await service.run({}, ctx)

    assert.lengthOf(report.controls, 1)
    assert.equal(report.controls[0]!.status, 'action-needed')
    assert.include(report.controls[0]!.evidence, 'the probe could not reach the store')
    assert.deepEqual(report.totals, { satisfied: 0, actionNeeded: 1, info: 0 })
  })

  test('a control that throws a non-Error is still reported', async ({ assert }) => {
    const service = new ComplianceReportService()
    service.register(
      control('a', [], () => {
        throw 'a bare string'
      })
    )

    const report = await service.run({}, ctx)
    assert.include(report.controls[0]!.evidence, 'a bare string')
  })
})

test.group('compliance | a run with no context refuses', () => {
  test('no seam and no override throws rather than returning an empty report', async ({
    assert,
  }) => {
    // AN EMPTY REPORT HAS actionNeeded ZERO, which reads exactly like a fully compliant host.
    // That is the absence-as-a-value shape, so the run refuses instead.
    const service = new ComplianceReportService()
    service.register(control('a', [], satisfied))

    await assert.rejects(() => service.run(), NO_CONTEXT_MESSAGE)
  })

  test('the seam is used when no override is passed', async ({ assert }) => {
    let calls = 0
    const resolved = { config: {}, db: {} } as unknown as ComplianceContext
    const service = new ComplianceReportService({
      resolveContext: async () => {
        calls += 1
        return resolved
      },
    })

    let seen: ComplianceContext | undefined
    service.register({
      id: 'a',
      title: 'a',
      frameworks: [],
      detect: (given) => {
        seen = given
        return satisfied
      },
    })

    await service.run()

    assert.equal(calls, 1)
    assert.strictEqual(seen, resolved)
  })

  test('an override wins over the seam, and the seam is never called', async ({ assert }) => {
    let calls = 0
    const service = new ComplianceReportService({
      resolveContext: async () => {
        calls += 1
        return ctx
      },
    })
    service.register(control('a', [], satisfied))

    await service.run({}, ctx)

    assert.equal(calls, 0)
  })
})
