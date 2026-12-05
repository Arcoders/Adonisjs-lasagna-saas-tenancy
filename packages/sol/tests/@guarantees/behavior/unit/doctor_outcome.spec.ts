import { test } from '@japa/runner'
import DoctorService from '../../../../src/health/doctor_service.js'
import {
  DOCTOR_OUTCOMES,
  DOCTOR_OUTCOME_LABEL,
  DoctorCheckInconclusive,
  type DoctorCheck,
} from '../../../../src/health/types.js'

/**
 * HLT-02: a doctor check reports what it exercised, and says when it could not.
 *
 * ## THE DEFECT, OBSERVED RATHER THAN ARGUED
 *
 * **Measured 2026-12-05 against the shipped code**: a run with one registered check that THREW
 * returned `status: 'ok'` with every total at zero, and the only trace was an `error` string on the
 * per-check report that no aggregate read. So a doctor that could not reach the database at all
 * reported that nothing was wrong with it, and `tenant:doctor` exited 0. That is this document's
 * own sentence about `could-not-check`, "a doctor run that could not check nine things does not look
 * like a clean bill", true of the code in the worst direction.
 *
 * ## WHAT THE CASES ARE FOR
 *
 * The first group is the defect and the two states that had no representation. The second is the
 * verdict, which is where the repair has to land to matter: an outcome nothing aggregates is a line
 * in a report, and a line is what the shipped code already had.
 */

const check = (name: string, run: () => unknown) =>
  ({ name, description: name, run }) as unknown as DoctorCheck

const emptyRepo = { async each() {} } as unknown as Parameters<DoctorService['run']>[1]

test.group('HLT-02: what the check did', () => {
  test('a check that THREW is could-not-check, with the throw as the reason', async ({
    assert,
  }) => {
    const svc = new DoctorService()
    svc.register(
      check('db', () => {
        throw new Error('cannot reach the database')
      })
    )
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.reports[0]?.outcome, 'could-not-check')
    assert.equal(result.reports[0]?.why, 'cannot reach the database')
    assert.equal(result.totals.couldNotCheck, 1)
  })

  test('a check that completes is ran, which is the only default that cannot lie', async ({
    assert,
  }) => {
    const svc = new DoctorService()
    svc.register(check('quiet', () => []))
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.reports[0]?.outcome, 'ran')
    assert.isUndefined(result.reports[0]?.why)
    assert.equal(result.totals.couldNotCheck, 0)
  })

  test('a check can RETURN its abstention, which is the route that makes it discoverable', async ({
    assert,
  }) => {
    // The half the signature carries. A check author reading `Promise<DiagnosisIssue[]>` had no way
    // to learn that not looking is a thing one reports, and a state nobody can find is a state
    // nobody reports.
    const svc = new DoctorService()
    svc.register(
      check('pgvector', () => ({
        outcome: 'not-applicable' as const,
        why: 'this host has no vector extension',
      }))
    )
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.reports[0]?.outcome, 'not-applicable')
    assert.equal(result.reports[0]?.why, 'this host has no vector extension')
    assert.equal(result.totals.notApplicable, 1)
    assert.lengthOf(result.reports[0]?.issues ?? ['unset'], 0)
  })

  test('the RETURNED and THROWN routes are indistinguishable downstream', async ({ assert }) => {
    // What makes two routes for one fact payable: they normalise at one choke, so nothing past
    // `doctor_service` can tell which one a check took. If this ever diverges, the second route has
    // stopped being a convenience and become a second vocabulary.
    const returned = new DoctorService()
    returned.register(
      check('r', () => ({ outcome: 'could-not-check' as const, why: 'the port is closed' }))
    )
    const thrown = new DoctorService()
    thrown.register(
      check('r', () => {
        throw new DoctorCheckInconclusive('could-not-check', 'the port is closed')
      })
    )
    const a = await returned.run({}, emptyRepo)
    const b = await thrown.run({}, emptyRepo)
    assert.equal(a.reports[0]?.outcome, b.reports[0]?.outcome)
    assert.equal(a.reports[0]?.why, b.reports[0]?.why)
    assert.equal(a.status, b.status)
    assert.deepEqual(a.totals, b.totals)
  })

  test('a check that falls off the end is could-not-check and NOT a deliberate report', async ({
    assert,
  }) => {
    const svc = new DoctorService()
    svc.register(check('sloppy', () => undefined))
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.reports[0]?.outcome, 'could-not-check')
    assert.equal(result.totals.couldNotCheck, 1)
    assert.notEqual(result.status, 'ok')
  })

  test('a check that returns ONE issue instead of an array is a mistake, not an abstention', async ({
    assert,
  }) => {
    // WHY `isDoctorInconclusive` TESTS THE FIELD AND NOT `Array.isArray`. This is the input that
    // separates the two judgements, and it is an ordinary slip rather than a contrivance. Judged by
    // shape, a bare issue object is "not an array, therefore an abstention": it would be filed as
    // `not-applicable` carrying no outcome and no reason, the real finding would be DISCARDED, and
    // the run would read `ok`. Judged by the field it is not an abstention at all, the list is not
    // iterable, and the choke reports a check it could not read.
    const svc = new DoctorService()
    svc.register(
      check('sloppy', () => ({
        code: 'real_problem',
        severity: 'error',
        message: 'something is actually wrong',
        scope: 'platform',
      }))
    )
    const result = await svc.run({}, emptyRepo)
    assert.notEqual(result.status, 'ok')
    assert.equal(result.reports[0]?.outcome, 'could-not-check')
    assert.equal(result.totals.notApplicable, 0)
  })

  test('a check can say its subject is NOT APPLICABLE, which is not a fault', async ({
    assert,
  }) => {
    // The state a pgvector check on a host with no vector extension is in: nothing to say, and
    // saying nothing is correct. Before this it was spelled the same way as a clean pass.
    const svc = new DoctorService()
    svc.register(
      check('pgvector', () => {
        throw new DoctorCheckInconclusive('not-applicable', 'this host has no vector extension')
      })
    )
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.reports[0]?.outcome, 'not-applicable')
    assert.equal(result.reports[0]?.why, 'this host has no vector extension')
    assert.equal(result.totals.notApplicable, 1)
    assert.equal(result.totals.couldNotCheck, 0)
  })

  test('a check can say it COULD NOT look, which is a different fact', async ({ assert }) => {
    const svc = new DoctorService()
    svc.register(
      check('replica', () => {
        throw new DoctorCheckInconclusive('could-not-check', 'no replica connection configured')
      })
    )
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.reports[0]?.outcome, 'could-not-check')
    assert.equal(result.totals.couldNotCheck, 1)
    assert.equal(result.totals.notApplicable, 0)
  })

  test('the two are NOT folded together, because an operator acts on them differently', async ({
    assert,
  }) => {
    // "there is nothing here to check" and "I could not read what is here" are two facts. One is
    // the end of the matter and the other is a thing to go and fix.
    const svc = new DoctorService()
    svc.register(
      check('a', () => {
        throw new DoctorCheckInconclusive('not-applicable', 'absent')
      })
    )
    svc.register(
      check('b', () => {
        throw new DoctorCheckInconclusive('could-not-check', 'unreadable')
      })
    )
    const result = await svc.run({}, emptyRepo)
    assert.equal(result.totals.notApplicable, 1)
    assert.equal(result.totals.couldNotCheck, 1)
    assert.notEqual(result.reports[0]?.outcome, result.reports[1]?.outcome)
  })
})

test.group('HLT-02: it reaches the verdict, which is where it has to matter', () => {
  test('a run where the only check could not look is NOT ok', async ({ assert }) => {
    // THE DEFECT'S OWN CASE. This returned `ok` before, with exit code 0.
    const svc = new DoctorService()
    svc.register(
      check('db', () => {
        throw new Error('cannot reach the database')
      })
    )
    const result = await svc.run({}, emptyRepo)
    assert.notEqual(result.status, 'ok')
    assert.equal(result.status, 'degraded')
  })

  test('it DEGRADES rather than failing, because an absence is not a platform fault', async ({
    assert,
  }) => {
    // The distinction this surface already makes: a platform error is a fact about the platform
    // being broken, while a check that could not read its subject is an absence of information,
    // which must not borrow that severity. What it must not be is `ok`.
    const soft = new DoctorService()
    soft.register(
      check('db', () => {
        throw new DoctorCheckInconclusive('could-not-check', 'unreadable')
      })
    )
    assert.equal((await soft.run({}, emptyRepo)).status, 'degraded')

    const hard = new DoctorService()
    hard.register(
      check('broken', () => [{ code: 'x', severity: 'error', message: 'm', scope: 'platform' }])
    )
    assert.equal((await hard.run({}, emptyRepo)).status, 'fail')
  })

  test('NOT APPLICABLE does not degrade a run, which is the null arm', async ({ assert }) => {
    // Without this the repair would read as "anything unusual is a degradation", and a host with no
    // vector extension would see a degraded doctor for ever over a check that correctly had
    // nothing to say.
    const svc = new DoctorService()
    svc.register(check('ran', () => []))
    svc.register(
      check('absent', () => {
        throw new DoctorCheckInconclusive('not-applicable', 'absent')
      })
    )
    assert.equal((await svc.run({}, emptyRepo)).status, 'ok')
  })
})

test.group('HLT-02: the reporter cannot forget a state', () => {
  test('every outcome has a label, which is the Guard field', ({ assert }) => {
    // An outcome added to the array does not compile until somebody decides what a reader is told,
    // which is the half a reporter cannot be trusted to remember: the arm that gets forgotten in an
    // `if` chain is the one that prints nothing, and a check whose line is missing reads as a pass.
    for (const outcome of DOCTOR_OUTCOMES) {
      assert.isString(DOCTOR_OUTCOME_LABEL[outcome], `${outcome} has no label`)
    }
    assert.deepEqual(Object.keys(DOCTOR_OUTCOME_LABEL).sort(), [...DOCTOR_OUTCOMES].sort())
  })

  test('the two states that are not `ran` announce themselves', ({ assert }) => {
    assert.isAbove(DOCTOR_OUTCOME_LABEL['could-not-check'].length, 0)
    assert.isAbove(DOCTOR_OUTCOME_LABEL['not-applicable'].length, 0)
    // `ran` is deliberately empty: its line is the issues the check found, and a label there would
    // be a word printed on every clean line.
    assert.equal(DOCTOR_OUTCOME_LABEL.ran, '')
  })

  test('the reason is required on the class, so "I did not look" cannot be bare', ({ assert }) => {
    const inconclusive = new DoctorCheckInconclusive('could-not-check', 'the port is closed')
    assert.equal(inconclusive.why, 'the port is closed')
    assert.include(inconclusive.message, 'the port is closed')
    assert.instanceOf(inconclusive, Error)
  })
})
