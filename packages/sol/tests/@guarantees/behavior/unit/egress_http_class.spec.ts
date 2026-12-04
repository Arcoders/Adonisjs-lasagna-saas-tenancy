import { test } from '@japa/runner'
import {
  EGRESS_HTTP_CLASSES,
  egressHttpClassOf,
  type EgressHttpClass,
} from '../../../../src/egress/http_class.js'

/**
 * F117: what a destination ANSWERED, as a word.
 *
 * The other three escapes `15-egress.md` section 1 names are about a dial that did not complete,
 * and `SafeFetchFailureKind` is their vocabulary. This one is the opposite case and had no
 * vocabulary at all: `safeFetch` resolves a non-2xx response on purpose, so every caller decided
 * for itself what a 404, a 429 and a 302 meant, while the transport's own docblock claimed that
 * "every caller treats a 3xx as a terminal failure".
 *
 * ## IT IS A TABLE AND NOT ONE ASSERTION PER CLASS, for the reason this bundle gives elsewhere
 *
 * Five assertions against five expected words can be satisfied by five arms that are each right
 * while a BOUNDARY is wrong, and every defect this function can have is at a boundary: 299 against
 * 300, 399 against 400, 499 against 500. So the subject is the edges, and the table is written as
 * the status and the word an operator would expect, in a form a reader can scan against the arms.
 *
 * ## WHAT THE LAST CASE IS FOR
 *
 * The totality case is not decoration here. `egressHttpClassOf` has a final `return 'server'` that
 * takes everything the earlier arms did not, so a vocabulary member with no arm is unreachable and
 * nothing in the type system says so. `scripts/check-egress-http-class.mjs`'s rule 2 holds that
 * from the outside; this case holds the half a spec can see, which is that every status in the
 * table resolves to a declared member.
 */
test.group('F117: a status becomes a word, once', () => {
  const TABLE: ReadonlyArray<readonly [number, EgressHttpClass]> = [
    // The 2xx band, at both edges.
    [200, 'ok'],
    [204, 'ok'],
    [299, 'ok'],
    // THE 3xx, AND THIS ROW IS THE ONE WORTH READING. A redirect is `server`, because it is
    // neither 2xx nor 4xx and the last arm takes everything else. On this surface a 3xx means the
    // pinned transport refused to follow a redirect, which is a terminal fact about the
    // destination's configuration and not a server fault, so the word is the safe one and not the
    // true one. It is asserted rather than left implicit precisely because it is a known
    // imprecision: a sixth class is what would fix it and the decision of 2026-12-04 forbids one,
    // so this row is where the next reader meets the trade.
    [301, 'server'],
    [302, 'server'],
    [304, 'server'],
    // The two statuses that are classes of their own, and the 4xx edges around them.
    [400, 'client'],
    [401, 'client'],
    [403, 'client'],
    [404, 'client'],
    [408, 'timeout'],
    [409, 'client'],
    [428, 'client'],
    [429, 'rate_limited'],
    [430, 'client'],
    [499, 'client'],
    // The 5xx band.
    [500, 'server'],
    [502, 'server'],
    [503, 'server'],
    [599, 'server'],
    // Outside 100 to 599 at all, which is the fail-closed reading.
    [0, 'server'],
    [99, 'server'],
    [999, 'server'],
  ]

  test('every status in the table gets the word its band names', ({ assert }) => {
    for (const [status, expected] of TABLE) {
      assert.equal(egressHttpClassOf(status), expected, `${status} should be ${expected}`)
    }
  })

  test('the 2xx boundary is 300 and not 299, which is where an off-by-one lives', ({ assert }) => {
    assert.equal(egressHttpClassOf(299), 'ok')
    assert.notEqual(egressHttpClassOf(300), 'ok')
  })

  test('408 and 429 are separated from the rest of the 4xx band', ({ assert }) => {
    // The two single-status classes, and the reason they exist: a 408 says nothing about the
    // request and a 429 carries a remedy of its own, while every other 4xx says the request was
    // wrong. A table that folded them into `client` would compile, pass a per-band assertion and
    // send an operator to fix a request the provider was rate limiting.
    assert.notEqual(egressHttpClassOf(408), egressHttpClassOf(400))
    assert.notEqual(egressHttpClassOf(429), egressHttpClassOf(400))
    assert.notEqual(egressHttpClassOf(408), egressHttpClassOf(429))
  })

  test('every word the function answers is a member of the published array', ({ assert }) => {
    for (const [status] of TABLE) {
      assert.include(EGRESS_HTTP_CLASSES as readonly string[], egressHttpClassOf(status))
    }
  })

  test('the vocabulary is five words and the array is the type', ({ assert }) => {
    // The array IS the type, per discipline rule 12, so this asserts the publication shape a
    // consumer's total `Record` rests on rather than the count for its own sake: a member added to
    // the array and not to a consumer's map is a compile error over there, and that property is
    // what makes the array worth publishing beside the type.
    assert.deepEqual(
      [...EGRESS_HTTP_CLASSES],
      ['ok', 'timeout', 'rate_limited', 'client', 'server']
    )
  })
})
