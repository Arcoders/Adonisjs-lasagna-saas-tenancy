import { test } from '@japa/runner'
import {
  classifyTransportFailure,
  TRANSPORT_FAILURE_REASONS,
  type TransportFailureReason,
} from '../../../../src/egress/safe_fetch.js'

/**
 * F99: EVERY SOCKET-LEVEL CODE USED TO COLLAPSE INTO ONE WORD, AND THE WORD WAS REASSURING.
 *
 * `15-egress.md` section 1 names four escapes from the failure taxonomy that the ledger anchors and
 * the document itself handles none of. This file is the witness for the third. **Observed** at
 * `safe_fetch.ts:362` before this change: `return { code: 'network_error', retryable: true, kind:
 * 'transient' }` was the only arm left after abort and TLS, so a dead port, a resolver that could
 * not answer and a connection torn down at byte 900 of a 1 MB body reached an operator as one
 * incident with one message. The remedies are three different things and the diagnosis named none
 * of them.
 *
 * ## WHY `kind` IS NOT WHAT THIS FILE ASSERTS, which is the part worth reading
 *
 * All five of these failures answer "is another attempt worth making" the same way, so `kind` stays
 * `transient` for every one and `retryable` stays `true`. That is not a weakness of the repair, it
 * IS the repair's argument, and it is this surface's own argument one level down: the four-member
 * `kind` union exists because `retryable` is a boolean and a pin refusal and a TLS rejection answer
 * it identically while needing opposite remedies. F99 is that same sentence about `kind`, which
 * cannot express the difference between the reasons a dial did not complete. So the subject here is
 * the `code`, and the cases that matter are the ones asserting two reasons are NOT EQUAL. A spec
 * that only asserted `kind` would have been green against the defect.
 *
 * ## The one case that would have been green against the shipped defect
 *
 * `every reason F99 names is distinct from every other` is the case the collapse fails. Under the
 * old arm all three of `ECONNREFUSED`, `ENOTFOUND` and `ECONNRESET` returned `network_error`, so a
 * per-code assertion of `kind` passed, a per-code assertion of `retryable` passed, and only a
 * pairwise comparison of the codes goes red. It is written as a pairwise comparison rather than as
 * three equality assertions for exactly that reason: three assertions against a hard-coded
 * expectation can be satisfied by three rows of a map that all happen to be right, while the
 * pairwise form fails the moment any two share a value.
 *
 * ## And the aggregate arm, which the first version of this repair got wrong
 *
 * Node's Happy-Eyeballs dial rejects with an `AggregateError` whose own `code` is `undefined` and
 * whose `errors` carry the real codes, so reading `err.code` alone reported `network_unclassified`
 * on the commonest multi-address failure there is: every dual-stack host. The inner reasons are
 * therefore read, and used only when they AGREE, because an aggregate of a refusal and a timeout is
 * neither of those and picking the first would make the answer depend on resolution order.
 */
test.group('F99: a transport failure says which failure it was', () => {
  /**
   * The map as an operator reads it. Each row is a code Node produces and the reason sol answers.
   * A table rather than one assertion per code, per `00-foundation.md`'s preference for a form a
   * reader can scan against the production map.
   */
  const CODE_REASONS: ReadonlyArray<readonly [string, TransportFailureReason]> = [
    ['ECONNREFUSED', 'connection_refused'],
    ['ENOTFOUND', 'dns_failure'],
    ['EAI_AGAIN', 'dns_failure'],
    ['ECONNRESET', 'connection_reset'],
    ['EPIPE', 'connection_reset'],
    ['ETIMEDOUT', 'connect_timeout'],
    ['EHOSTUNREACH', 'host_unreachable'],
    ['ENETUNREACH', 'host_unreachable'],
    ['DEPTH_ZERO_SELF_SIGNED_CERT', 'tls_error'],
    ['CERT_HAS_EXPIRED', 'tls_error'],
    ['ABORT_ERR', 'request_aborted'],
  ]

  const err = (code: string | undefined, extra: Record<string, unknown> = {}) =>
    Object.assign(new Error('boom'), code === undefined ? {} : { code }, extra) as Error & {
      code?: string
      name?: string
      errors?: unknown
    }

  test('each socket code names its own reason', ({ assert }) => {
    for (const [code, reason] of CODE_REASONS) {
      assert.equal(
        classifyTransportFailure(err(code)).code,
        reason,
        `${code} should classify as ${reason}`
      )
    }
  })

  // THE CASE THE COLLAPSE FAILS. Pairwise, so it cannot be satisfied by three rows that are each
  // right against a hard-coded expectation while two of them share a value.
  test('every reason F99 names is distinct from every other', ({ assert }) => {
    const subjects = ['ECONNREFUSED', 'ENOTFOUND', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH']
    const seen = new Map<string, string>()
    for (const code of subjects) {
      const reason = classifyTransportFailure(err(code)).code
      const already = seen.get(reason)
      assert.isUndefined(
        already,
        `${code} and ${already} both classify as ${reason}: a dead port, broken DNS and a reset are one incident again, which is the shipped defect F99 names`
      )
      seen.set(reason, code)
    }
    assert.equal(seen.size, subjects.length)
  })

  // R6: an absence must not be reported as a measurement.
  test('a code sol does not recognise is network_unclassified and not a guess', ({ assert }) => {
    const verdict = classifyTransportFailure(err('EWHATEVER_NEW_IN_NODE_26'))
    assert.equal(verdict.code, 'network_unclassified')
    assert.notEqual(verdict.code, 'connection_refused')
    assert.notEqual(verdict.code, 'dns_failure')
  })

  test('an error with no code at all is network_unclassified rather than any recognised reason', ({
    assert,
  }) => {
    assert.equal(classifyTransportFailure(err(undefined)).code, 'network_unclassified')
  })

  test('the raw code still travels, so the unclassified arm is diagnosable', ({ assert }) => {
    // `connectionFailureReason` is what carries it into the message; what this asserts is that the
    // classifier does not swallow the original error, which is the half that makes the honest arm
    // usable rather than merely honest.
    const original = err('EWHATEVER_NEW_IN_NODE_26')
    assert.equal(original.code, 'EWHATEVER_NEW_IN_NODE_26')
    assert.equal(classifyTransportFailure(original).code, 'network_unclassified')
  })

  // The two arms that already worked, pinned so the repair is watched not to have moved them.
  test('an abort is still aborted and still not retryable', ({ assert }) => {
    const byName = classifyTransportFailure(err(undefined, { name: 'AbortError' }))
    assert.deepEqual(
      { code: byName.code, kind: byName.kind, retryable: byName.retryable },
      { code: 'request_aborted', kind: 'aborted', retryable: false }
    )
    const byCode = classifyTransportFailure(err('ABORT_ERR'))
    assert.equal(byCode.kind, 'aborted')
    assert.isFalse(byCode.retryable)
  })

  test('a TLS rejection is still tls and still not retryable, because the box IS up', ({
    assert,
  }) => {
    const verdict = classifyTransportFailure(err('DEPTH_ZERO_SELF_SIGNED_CERT'))
    assert.equal(verdict.kind, 'tls')
    assert.isFalse(verdict.retryable)
  })

  // NOT A BEHAVIOUR CHANGE, asserted so the repair cannot smuggle one in. Every reason that used to
  // reach the collapsed `network_error` keeps the retry answer it had.
  test('every reason that used to collapse keeps kind transient and retryable true', ({
    assert,
  }) => {
    for (const code of [
      'ECONNREFUSED',
      'ENOTFOUND',
      'ECONNRESET',
      'ETIMEDOUT',
      'EHOSTUNREACH',
      'EWHATEVER_NEW_IN_NODE_26',
    ]) {
      const verdict = classifyTransportFailure(err(code))
      assert.equal(verdict.kind, 'transient', `${code} should stay transient`)
      assert.isTrue(verdict.retryable, `${code} should stay retryable`)
    }
  })

  // Totality from the outside: whatever goes in, the code that comes out is a member.
  test('the code is always a member of the published reason array', ({ assert }) => {
    const inputs = [
      err('ECONNREFUSED'),
      err(undefined),
      err('EWHATEVER'),
      err(undefined, { name: 'AbortError' }),
      err('EPROTO'),
    ]
    for (const one of inputs) {
      assert.include(
        TRANSPORT_FAILURE_REASONS as readonly string[],
        classifyTransportFailure(one).code
      )
    }
  })

  test('network_unclassified is a member, so the honest arm is in the vocabulary', ({ assert }) => {
    assert.include(TRANSPORT_FAILURE_REASONS as readonly string[], 'network_unclassified')
  })

  // The aggregate arm: the commonest multi-address failure on any dual-stack host.
  test('an aggregate whose inner errors agree takes their reason', ({ assert }) => {
    const aggregate = err(undefined, {
      errors: [err('ECONNREFUSED'), err('ECONNREFUSED'), err('ECONNREFUSED')],
    })
    assert.equal(classifyTransportFailure(aggregate).code, 'connection_refused')
  })

  test('an aggregate whose inner errors disagree is unclassified, not the first one', ({
    assert,
  }) => {
    const aggregate = err(undefined, { errors: [err('ECONNREFUSED'), err('ETIMEDOUT')] })
    const verdict = classifyTransportFailure(aggregate)
    assert.equal(
      verdict.code,
      'network_unclassified',
      'an aggregate of two different facts is neither of them, and picking the first makes the answer depend on resolution order'
    )
  })

  test('an aggregate with no recognisable inner code is unclassified', ({ assert }) => {
    const aggregate = err(undefined, { errors: [err(undefined), err('EWHATEVER')] })
    assert.equal(classifyTransportFailure(aggregate).code, 'network_unclassified')
  })

  test('a top-level code wins over the inner ones, since it is the more specific fact', ({
    assert,
  }) => {
    const aggregate = err('ECONNRESET', { errors: [err('ECONNREFUSED')] })
    assert.equal(classifyTransportFailure(aggregate).code, 'connection_reset')
  })

  test('an aggregate that is not an array is not read, and does not throw', ({ assert }) => {
    const aggregate = err(undefined, { errors: 'not an array' })
    assert.equal(classifyTransportFailure(aggregate).code, 'network_unclassified')
  })

  test('an aggregate carrying a null entry does not throw', ({ assert }) => {
    const aggregate = err(undefined, { errors: [null, err('ECONNREFUSED')] })
    assert.equal(classifyTransportFailure(aggregate).code, 'connection_refused')
  })
})
