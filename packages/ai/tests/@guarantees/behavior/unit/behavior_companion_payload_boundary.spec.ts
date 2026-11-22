import { test } from '@japa/runner'
import {
  DEFAULT_AI_COMPANION_PAYLOAD_BYTES,
  MAX_AI_COMPANION_PAYLOAD_BYTES,
} from '../../../../src/config/constants.js'
import { maxBase64CharsFor } from '../../../../src/config/companion_settings.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  PNG_BASE64,
  companionConfig,
  companionHarness,
  handoffContext,
  openCompanionSession,
} from '../../../helpers/companion_doubles.js'

/**
 * The payload bound accepts the payload it promises to accept.
 *
 * P5 of `14-companion.md`, location 115. `config.ai.companion.payloadMaxBytes` is published as
 * "bytes one payload may carry, before base64", default 262144, and a payload of exactly that
 * many bytes was refused 413 as too large. Nothing in the test tree had ever posted a boundary
 * payload: the only `payloadMaxBytes` reference anywhere in it sets the bound to 32 and posts an
 * over-length PNG, which is the other side of the comparison and passes either way.
 *
 * THE DEFECT WAS A SECOND READING OF ONE RELATION, not an off-by-one somebody could have spotted
 * by staring at it. The pre-filter bounded the decode by `Math.ceil((data.length * 3) / 4)`, which
 * is a correct upper bound on the bytes a base64 string of that length can carry, and the bound it
 * was compared against was correct too. Both roundings are defensible and they disagree: 262144
 * bytes encode to 349528 characters, and `ceil(349528 * 3 / 4)` is 262146, which is two more than
 * the ceiling. Deriving the character count FROM the byte count removes the second rounding, and
 * then there is no disagreement to have.
 *
 * WHAT THIS FILE ASSERTS IS THE ARITHMETIC AND THE ROUTE, in that order, because the arithmetic is
 * where the property lives and the route is what proves the arithmetic is the one the request path
 * uses. The slack is deliberately one-sided and the last two cases pin the direction: this filter
 * may admit at most two bytes' worth of characters too many, which the decoded check then refuses,
 * and it may never refuse a payload the bound admits.
 */
test.group('behavior: the companion payload boundary is admitted', () => {
  test('a payload of exactly payloadMaxBytes is accepted', async ({ assert }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)

    // A real PNG prefix padded out to exactly the bound, so the signature match and the decode
    // both behave as they do in production and the only thing under test is the length.
    const exact = exactlyBytes(DEFAULT_AI_COMPANION_PAYLOAD_BYTES)
    const data = exact.toString('base64')

    assert.equal(exact.length, 262144, 'the fixture is exactly the default bound')
    assert.equal(data.length, 349528, 'which is 349528 base64 characters, padding included')

    const fake = handoffContext({ token: opened.token, sessionId: opened.sessionId, data })
    await harness.controller.handoff(fake.ctx)

    assert.equal(
      fake.responseFacade.sentStatus,
      202,
      'the payload the published bound promises to accept is accepted'
    )
  })

  test('one byte over the bound is still refused, and by the decoded length', async ({
    assert,
  }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)

    // 262145 bytes encode to 349532 characters, which is four more than the pre-filter's ceiling,
    // so this one is caught before the decode. The point of the case is that widening the filter
    // to admit the boundary did not widen it past the boundary.
    const over = exactlyBytes(DEFAULT_AI_COMPANION_PAYLOAD_BYTES + 1)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: over.toString('base64'),
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 413)
    assert.deepEqual(fake.responseFacade.sentBody, { error: 'companion_payload_too_large' })
  })

  test('the slack is one-sided: the filter over-admits by at most two bytes and never over-refuses', ({
    assert,
  }) => {
    // The property stated as arithmetic over every bound a host can set, rather than inferred from
    // the three sizes a spec happens to post. `maxBase64CharsFor(n)` is the exact padded length of
    // the largest admissible payload, so a string that long decodes to at most `3 * ceil(n / 3)`
    // bytes: never fewer than `n`, which is what "never over-refuses" means, and at most two more,
    // which the decoded check settles.
    for (const bound of [
      1,
      2,
      3,
      4,
      100,
      262_143,
      262_144,
      262_145,
      MAX_AI_COMPANION_PAYLOAD_BYTES,
    ]) {
      const chars = maxBase64CharsFor(bound)
      assert.equal(chars % 4, 0, `a base64 length is a multiple of four (${bound})`)

      const admittedBytes = (chars / 4) * 3
      assert.isAtLeast(
        admittedBytes,
        bound,
        `the filter must never refuse a payload of exactly ${bound} bytes`
      )
      assert.isAtMost(
        admittedBytes - bound,
        2,
        `the filter may over-admit by at most two bytes at ${bound}`
      )

      // And the encoding agrees with the arithmetic, which is the half a formula alone cannot
      // claim: Node's own encoder is what a client's encoder has to match.
      assert.equal(
        exactlyBytes(bound).toString('base64').length,
        chars,
        `${bound} bytes really do encode to ${chars} characters`
      )
    }
  })

  test('the boundary is the CONFIGURED bound, not the default one', async ({ assert }) => {
    // A bound that is not a multiple of three, so the rounding the defect lived in is exercised
    // rather than assumed away: 1000 bytes encode to 1336 characters, and the old filter computed
    // `ceil(1336 * 3 / 4)` = 1002 > 1000 and refused.
    const harness = companionHarness({
      config: companionConfig({
        companion: { enabled: true, acknowledgeNoCompanionGate: true, payloadMaxBytes: 1000 },
      } as Partial<AiConfig>),
    })
    const opened = await openCompanionSession(harness)
    const data = exactlyBytes(1000).toString('base64')

    assert.equal(data.length, 1336)
    assert.isAbove(Math.ceil((data.length * 3) / 4), 1000, 'the old filter refused this payload')

    const fake = handoffContext({ token: opened.token, sessionId: opened.sessionId, data })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 202)
  })

  test('a payload below the bound is unaffected, which is the null direction', async ({
    assert,
  }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const fake = handoffContext({
      token: opened.token,
      sessionId: opened.sessionId,
      data: PNG_BASE64,
    })
    await harness.controller.handoff(fake.ctx)

    assert.equal(fake.responseFacade.sentStatus, 202)
  })
})

/**
 * Exactly `size` bytes that this package detects as a PNG.
 *
 * The real 1x1 PNG is the prefix so the signature table answers as it does in production, and the
 * remainder is zero padding: the detector reads leading bytes only, so trailing junk changes
 * nothing about the detected type and everything about the length, which is the one variable here.
 */
function exactlyBytes(size: number): Buffer {
  const png = Buffer.from(PNG_BASE64, 'base64')
  if (size <= png.length) return png.subarray(0, size)
  return Buffer.concat([png, Buffer.alloc(size - png.length)])
}
