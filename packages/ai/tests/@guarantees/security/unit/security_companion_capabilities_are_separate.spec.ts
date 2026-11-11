import { test } from '@japa/runner'
import {
  companionTokenMac,
  companionUserMac,
  deriveAiCompanionMacKey,
  mintCompanionSession,
  readCompanionToken,
  verifyCompanionHandle,
} from '../../../../src/companion/companion_token.js'
import {
  AI_COMPANION_HANDLE_MAX_LENGTH,
  AI_COMPANION_TOKEN_MAX_LENGTH,
  AI_COMPANION_TOKEN_PREFIX,
} from '../../../../src/config/constants.js'

/**
 * A companion session hands out TWO capabilities, and the whole security of the
 * feature is that they are different things.
 *
 * The phone gets a WRITE capability: one payload, one session, burned at first use,
 * dead in two minutes, and it travels inside a URL because a QR code is a URL. It is
 * designed to survive being written into a log.
 *
 * The desktop gets a READ capability: it re-sends it to resume a stream, so it lives
 * as long as the session and cannot be burned. That is exactly why it is not a bare
 * session id. A bare id would be a handle anyone who reads one access-log line could
 * present, and `ConversationMemoryService.mintSession` already refuses to be one for
 * the same attack on a lower-value asset.
 *
 * These cases exist to pin that the two never collapse into each other.
 */

const KEY = deriveAiCompanionMacKey('a'.repeat(32))
const OTHER_KEY = deriveAiCompanionMacKey('b'.repeat(32))
const OWNER = companionUserMac(KEY, 't1', 'alice@example.com')

test.group('security: the companion read and write capabilities are separate', () => {
  test('the handle verifies for its owner and for nobody else', ({ assert }) => {
    const minted = mintCompanionSession(KEY, { tenantId: 't1', userMac: OWNER })

    assert.deepEqual(
      verifyCompanionHandle(KEY, minted.handle, { tenantId: 't1', userMac: OWNER }),
      {
        sessionId: minted.sessionId,
      }
    )

    // A different principal in the same tenant. This is the attack: an attacker who
    // read the session id out of a log presenting it as themselves.
    const attacker = companionUserMac(KEY, 't1', 'mallory@example.com')
    assert.isNull(
      verifyCompanionHandle(KEY, minted.handle, { tenantId: 't1', userMac: attacker }),
      'another principal must not be able to attach to this session'
    )
    // The same principal in a different tenant.
    assert.isNull(
      verifyCompanionHandle(KEY, minted.handle, { tenantId: 't2', userMac: OWNER }),
      'a tenant is inside the MAC, so the same id in another tenant is a different value'
    )
    // Another deployment's key.
    assert.isNull(
      verifyCompanionHandle(OTHER_KEY, minted.handle, { tenantId: 't1', userMac: OWNER })
    )
  })

  test('a bare session id is not a handle', ({ assert }) => {
    // The finding this case exists for, stated as a test: the design's first shape
    // resumed on a bare `sessionId` with the owner recomputed from the request, so
    // in the posture this repo ships as its own reference — a header-supplied
    // principal and `authorizeAIAccess: () => true` — one leaked id was a read
    // capability on somebody's scanned document.
    const minted = mintCompanionSession(KEY, { tenantId: 't1', userMac: OWNER })
    for (const presented of [
      minted.sessionId,
      `${minted.sessionId}.`,
      `${minted.sessionId}.deadbeef`,
      `.${minted.sessionId}`,
    ]) {
      assert.isNull(
        verifyCompanionHandle(KEY, presented, { tenantId: 't1', userMac: OWNER }),
        `must not verify: ${presented}`
      )
    }
  })

  test('the phone token cannot be turned into a handle, nor the reverse', ({ assert }) => {
    // One key, two purposes, and the purpose leads the MAC input. Without that tag
    // the two families would be computable from each other, and the write capability
    // handed to a phone would be a read capability on the same session.
    const minted = mintCompanionSession(KEY, { tenantId: 't1', userMac: OWNER })
    assert.isNull(
      verifyCompanionHandle(KEY, `${minted.sessionId}.${minted.tokenMac}`, {
        tenantId: 't1',
        userMac: OWNER,
      }),
      'the token MAC must not verify as the attach MAC'
    )
    // And the tag is what does it, which needs the case where everything ELSE is
    // identical. Feeding the token MAC exactly the input the attach MAC takes, the
    // two tuples differ only by their leading purpose: drop the tags and these are
    // the same value, and a token handed to a phone becomes a read handle on the
    // session. The first version of this case compared the two real MACs, which
    // differ anyway because their last element differs, so it passed with the tags
    // collapsed and guarded nothing.
    const handleMac = minted.handle.slice(minted.handle.lastIndexOf('.') + 1)
    assert.notEqual(
      handleMac,
      companionTokenMac(KEY, 't1', minted.sessionId, OWNER),
      'the purpose tag is the only thing separating these two, and it has to'
    )
  })

  test('the token MAC binds the session, so a token cannot be spent elsewhere', ({ assert }) => {
    const a = mintCompanionSession(KEY, { tenantId: 't1', userMac: OWNER })
    const b = mintCompanionSession(KEY, { tenantId: 't1', userMac: OWNER })
    assert.notEqual(
      companionTokenMac(KEY, 't1', b.sessionId, a.token),
      a.tokenMac,
      "session A's token addresses no key under session B"
    )
    assert.notEqual(
      companionTokenMac(KEY, 't2', a.sessionId, a.token),
      a.tokenMac,
      'and none in another tenant'
    )
  })

  test('two mints of the same session binding are never the same', ({ assert }) => {
    // The id is a randomUUID and the secret is 32 CSPRNG bytes. The reference mockup
    // this generalizes used Math.random for the id, and an id that addresses a
    // channel carrying somebody's document is not where to discover that.
    const seen = new Set<string>()
    for (let i = 0; i < 64; i++) {
      const minted = mintCompanionSession(KEY, { tenantId: 't1', userMac: OWNER })
      assert.isFalse(seen.has(minted.sessionId), 'a repeated session id')
      assert.isFalse(seen.has(minted.token), 'a repeated token')
      seen.add(minted.sessionId)
      seen.add(minted.token)
      assert.match(minted.sessionId, /^[0-9a-f-]{36}$/)
    }
  })

  test('reading the header is total and bounded', ({ assert }) => {
    const minted = mintCompanionSession(KEY, { tenantId: 't1', userMac: OWNER })
    assert.equal(readCompanionToken(minted.token), minted.token)
    assert.equal(readCompanionToken(` ${minted.token} `), minted.token, 'trimmed')

    for (const bad of [
      undefined,
      ['a', 'b'] as unknown as string[],
      '',
      '   ',
      'nope',
      `${AI_COMPANION_TOKEN_PREFIX}`,
      `wrong.${'a'.repeat(64)}`,
      `${AI_COMPANION_TOKEN_PREFIX}.${'a'.repeat(AI_COMPANION_TOKEN_MAX_LENGTH)}`,
      `${AI_COMPANION_TOKEN_PREFIX}.with space`,
      `${AI_COMPANION_TOKEN_PREFIX}.with\nnewline`,
    ]) {
      assert.isNull(readCompanionToken(bad as never), `must not read: ${String(bad)}`)
    }
  })

  test('verification never throws, whatever is presented', ({ assert }) => {
    // It runs on a path a client controls. A throw here is a 500 on a request that
    // should simply not be authorized, which is the reading `verifyToolConfirmation`
    // settled and this copies.
    for (const presented of [
      '',
      '.',
      '..',
      'x'.repeat(AI_COMPANION_HANDLE_MAX_LENGTH + 1),
      'id.ZZZZ',
      'id.' + 'f'.repeat(63),
      'id.' + 'f'.repeat(65),
      'id\n.' + 'f'.repeat(64),
      undefined as unknown as string,
      42 as unknown as string,
    ]) {
      assert.doesNotThrow(
        () => verifyCompanionHandle(KEY, presented, { tenantId: 't1', userMac: OWNER }),
        `threw on: ${String(presented)}`
      )
      assert.isNull(verifyCompanionHandle(KEY, presented, { tenantId: 't1', userMac: OWNER }))
    }
  })

  test('the owner MAC is pseudonymous and separates tenant from principal', ({ assert }) => {
    // It is a Redis key segment and a stored field, and a principal is usually an
    // email. Newline-joined rather than concatenated, so two different pairs cannot
    // produce one MAC: without it, ('t1a', 'lice') and ('t1', 'alice') collide.
    assert.notEqual(companionUserMac(KEY, 't1a', 'lice'), companionUserMac(KEY, 't1', 'alice'))
    assert.notEqual(
      companionUserMac(KEY, 't1', 'alice'),
      companionUserMac(OTHER_KEY, 't1', 'alice')
    )
    assert.match(companionUserMac(KEY, 't1', 'alice'), /^[0-9a-f]{64}$/)
    assert.notInclude(companionUserMac(KEY, 't1', 'alice'), 'alice')
  })
})
