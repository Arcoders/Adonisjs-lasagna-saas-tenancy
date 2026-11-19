import { storedPrincipalMac } from '../../../../src/audit/audit_seam.js'
import { test } from '@japa/runner'
import {
  canonicalizeToolArgs,
  deriveAiExtractConfirmationMacKey,
  deriveAiToolConfirmationMacKey,
  hashToolArgs,
  mintToolConfirmation,
  parseToolConfirmationHeader,
  verifyToolConfirmation,
  type ToolConfirmationBinding,
} from '../../../../src/tools/tool_confirmation.js'
import {
  AI_TOOL_ARGS_CANONICAL_MAX_DEPTH,
  AI_TOOL_CONFIRMATION_TOKEN_MAX_LENGTH,
  MAX_LIVE_TOOL_CONFIRMATIONS,
  TOOL_CONFIRMATION_TTL_MS,
} from '../../../../src/config/constants.js'
import { decideActionConfirmation } from '../../../../src/tools/tool_gate.js'
import type AIException from '../../../../src/runtime/ai_exception.js'
import type { AIToolHostDefinition } from '../../../../src/config/define_config.js'

/**
 * The confirmation token: a bearer capability for exactly one mutation.
 *
 * The property these specs are built around is that the token carries no claims.
 * Verification re-derives every bound field from the request being served and reads
 * only `jti` and `exp` off the wire, so a token for another tenant, principal, tool
 * or set of arguments does not fail a check, it simply is not the same value. Each
 * test below therefore tries to SPEND a token somewhere it should not work, rather
 * than asserting on the token's internals.
 */

const KEY = deriveAiToolConfirmationMacKey('app-key-for-confirmation-specs-0000!')
const OTHER_KEY = deriveAiToolConfirmationMacKey('a-different-app-key-entirely-0000!')

const BINDING: ToolConfirmationBinding = {
  tenantId: 'tenant-a',
  principalHash: storedPrincipalMac('principal-hash-1')!,
  toolName: 'cancel_booking',
  argsHash: hashToolArgs({ bookingId: 'BK-1' })!,
}

const NOW = 1_700_000_000_000

/** The binding with one field swapped, the shape every cross-boundary test needs. */
const withField = (patch: Partial<ToolConfirmationBinding>): ToolConfirmationBinding => ({
  ...BINDING,
  ...patch,
})

test.group('confirmation token', () => {
  test('a token minted for a binding authorizes that exact binding', ({ assert }) => {
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    const found = verifyToolConfirmation(KEY, [minted.token], BINDING, NOW + 1_000)

    assert.isNotNull(found)
    assert.equal(found?.effectKey, minted.effectKey)
    assert.equal(found?.jti, minted.jti)
  })

  test('the token binds the tenant: another tenant cannot spend it', ({ assert }) => {
    // The confused-deputy shape. Not a check that rejects, a MAC that differs.
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    assert.isNull(
      verifyToolConfirmation(KEY, [minted.token], withField({ tenantId: 'tenant-b' }), NOW + 1_000)
    )
  })

  test('the token binds the principal: another user cannot spend it', ({ assert }) => {
    // Why a resolvable principal is mandatory for action tools: a confirmation that
    // bound to nobody would be spendable by any session holding the string.
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    assert.isNull(
      verifyToolConfirmation(
        KEY,
        [minted.token],
        withField({ principalHash: storedPrincipalMac('principal-hash-2')! }),
        NOW + 1_000
      )
    )
  })

  test('the token binds the tool: a confirmation for one action cannot fire another', ({
    assert,
  }) => {
    // The human said yes to cancelling a booking, not to deleting a fleet.
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    assert.isNull(
      verifyToolConfirmation(KEY, [minted.token], withField({ toolName: 'delete_fleet' }), NOW + 1)
    )
  })

  test('the token binds the arguments: the model cannot swap the target after the human agreed', ({
    assert,
  }) => {
    // The propose-A-confirm-B attack, and the reason argsHash is in the MAC at all.
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    assert.isNull(
      verifyToolConfirmation(
        KEY,
        [minted.token],
        withField({ argsHash: hashToolArgs({ bookingId: 'BK-999' })! }),
        NOW + 1_000
      )
    )
  })

  test('a token is dead once its TTL passes', ({ assert }) => {
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    assert.isNotNull(verifyToolConfirmation(KEY, [minted.token], BINDING, NOW + 1))
    // The lifetime IS the revocation: a bearer token cannot be recalled.
    assert.isNull(
      verifyToolConfirmation(KEY, [minted.token], BINDING, NOW + TOOL_CONFIRMATION_TTL_MS + 1)
    )
  })

  test('a token minted under a different APP_KEY never verifies', ({ assert }) => {
    // A forged token, and the APP_KEY rotation case: old capabilities die.
    const forged = mintToolConfirmation(OTHER_KEY, BINDING, NOW)
    assert.isNull(verifyToolConfirmation(KEY, [forged.token], BINDING, NOW + 1_000))
  })

  test('tampering with the expiry to extend a token invalidates it', ({ assert }) => {
    // exp travels in the clear BECAUSE it is a MAC input. Editing it is self-defeating.
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    const [prefix, jti, , mac] = minted.token.split('.')
    const extended = [prefix, jti, String(NOW + 10 * TOOL_CONFIRMATION_TTL_MS), mac].join('.')

    assert.isNull(verifyToolConfirmation(KEY, [extended], BINDING, NOW + 1_000))
  })

  test('every mint is distinct, so one token means one effect', ({ assert }) => {
    // effectKey is the TOKEN's MAC, not the binding's hash. Two deliberate repeats of
    // the same action get different keys, so the ledger cannot swallow the second as
    // a replay. This is the property that keeps at-most-once from becoming at-most-ever.
    const first = mintToolConfirmation(KEY, BINDING, NOW)
    const second = mintToolConfirmation(KEY, BINDING, NOW)

    assert.notEqual(first.jti, second.jti)
    assert.notEqual(
      first.effectKey,
      second.effectKey,
      'the same action twice needs two effect keys'
    )
    assert.isNotNull(verifyToolConfirmation(KEY, [second.token], BINDING, NOW + 1))
  })

  test('the token names nothing: no bound field appears on the wire', ({ assert }) => {
    // A token in an access log must not identify the tenant, the user, or the action.
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    assert.notInclude(minted.token, BINDING.tenantId)
    assert.notInclude(minted.token, BINDING.principalHash)
    assert.notInclude(minted.token, BINDING.toolName)
    assert.notInclude(minted.token, BINDING.argsHash)
  })

  test('the right token is found among stale and malformed ones', ({ assert }) => {
    // Real client behaviour across a multi-step conversation: old tokens linger.
    const minted = mintToolConfirmation(KEY, BINDING, NOW)
    const stale = mintToolConfirmation(KEY, withField({ toolName: 'other_tool' }), NOW)

    const found = verifyToolConfirmation(
      KEY,
      ['not-a-token', stale.token, minted.token],
      BINDING,
      NOW + 1_000
    )
    assert.equal(found?.effectKey, minted.effectKey)
  })

  test('a garbage token is never an exception', ({ assert }) => {
    // This sits on a mutation path, so a malformed input must not become a 500.
    for (const junk of ['', '.', 'aitc1', 'aitc1.a.b.c', 'aitc1..0.mac', 'x'.repeat(5_000)]) {
      assert.isNull(
        verifyToolConfirmation(KEY, [junk], BINDING, NOW),
        `threw or matched on ${junk}`
      )
    }
  })
})

/**
 * REWRITTEN WHOLE WITH T9, and the reason is not only the return shape.
 *
 * Every case here used PLACEHOLDER strings: `'a'`, `'b'`, `'good'`, `'ok'`, `t0..tN`. The old
 * parser accepted them, because all it checked was printability and a length bound, so a
 * structurally invalid token passed the parse and died later at verification. "Drops malformed
 * entries" therefore meant "drops entries with a space in them". T9 makes the word mean what it
 * says: an entry that `parseToken` cannot read is malformed, and an entry whose `exp` has passed
 * is expired, both at parse time. So the fixtures are real minted tokens now, which is the only
 * way these cases can assert anything about a parser that reads the token's shape.
 */
test.group('confirmation header parsing', () => {
  /** A token minted `agoMs` before `NOW`, so a positive `agoMs` past the TTL is expired. */
  const mintedAt = (agoMs: number) => mintToolConfirmation(KEY, BINDING, NOW - agoMs).token

  test('reads a comma-separated list and a repeated header alike', ({ assert }) => {
    const one = mintedAt(0)
    const two = mintedAt(1)
    assert.deepEqual(parseToolConfirmationHeader(`${one},${two}`, NOW).live, [one, two])
    assert.deepEqual(parseToolConfirmationHeader([one, two], NOW).live, [one, two])
    assert.deepEqual(parseToolConfirmationHeader(undefined, NOW).live, [])
  })

  test('drops bad entries instead of failing the request, and COUNTS each by reason', ({
    assert,
  }) => {
    // A stale or mangled token beside a good one is a cosmetic client bug. Rejecting
    // the whole request for it would turn that into a dead mutation path; dropping it
    // lands in the same place as never sending it. What T9 adds is that it is not silent.
    const good = mintedAt(0)
    const long = 'x'.repeat(AI_TOOL_CONFIRMATION_TOKEN_MAX_LENGTH + 1)
    const expired = mintedAt(TOOL_CONFIRMATION_TTL_MS + 1)
    const presented = parseToolConfirmationHeader(
      `${good},${long},  ,with space,aitc1.a.b,${expired}`,
      NOW
    )

    assert.deepEqual(presented.live, [good])
    assert.deepEqual(presented.dropped, {
      // `with space` fails the printable test and `aitc1.a.b` has three parts where
      // `parseToken` needs four: two different ways of being unreadable, one word.
      malformed: 2,
      oversized: 1,
      expired: 1,
      over_budget: 0,
    })
    // The empty entry between the commas is NOT a drop: a trailing comma presented
    // nothing, and counting it would page an operator over punctuation.
  })

  test('EXPIRY is checked at parse time, so a dead token cannot occupy a live slot', ({
    assert,
  }) => {
    // The defect the budget took the blame for. A client holding tokens it has collected
    // across a conversation presents them all; before T9 the parser counted the dead ones
    // toward the cap and `break`ed, so the good one could be cut off by its own history.
    const alive = mintedAt(0)
    const dead = Array.from({ length: MAX_LIVE_TOOL_CONFIRMATIONS }, (_, i) =>
      mintedAt(TOOL_CONFIRMATION_TTL_MS + 1 + i)
    )
    const presented = parseToolConfirmationHeader([...dead, alive].join(','), NOW)

    assert.deepEqual(presented.live, [alive])
    assert.equal(presented.dropped.expired, MAX_LIVE_TOOL_CONFIRMATIONS)
    assert.equal(presented.dropped.over_budget, 0)
  })

  test('over budget keeps the NEWEST, by identity', ({ assert }) => {
    // THE PREVIOUS VERSION OF THIS CASE WAS INERT and its title said "accepts at most one
    // round worth of tokens". It asserted `assert.lengthOf(..., CAP)`, which is green under
    // keep-oldest and keep-newest alike, so the one property worth holding was the one it
    // could not see. The oldest entries are precisely the ones most likely to be spent or
    // about to expire, so keeping them is the wrong half to keep.
    const tokens = Array.from({ length: MAX_LIVE_TOOL_CONFIRMATIONS + 5 }, (_, i) => mintedAt(i))
    const presented = parseToolConfirmationHeader(tokens.join(','), NOW)

    assert.deepEqual(presented.live, tokens.slice(5))
    assert.equal(presented.dropped.over_budget, 5)
    // Asserted by IDENTITY and not by count: the five dropped are the five at the front.
    for (const old of tokens.slice(0, 5)) assert.notInclude(presented.live, old)
  })
})

test.group('argument canonicalization', () => {
  test('key order does not change the hash', ({ assert }) => {
    // The load-bearing one. The model re-proposes on the confirming turn and JSON key
    // order does not survive that round trip, so an order-sensitive hash would make
    // confirmation fail at random and the feature would read as broken.
    assert.equal(hashToolArgs({ a: 1, b: 2 }), hashToolArgs({ b: 2, a: 1 }))
    assert.equal(
      hashToolArgs({ outer: { x: 1, y: 2 }, z: 3 }),
      hashToolArgs({ z: 3, outer: { y: 2, x: 1 } })
    )
  })

  test('array order DOES change the hash, because order is meaning', ({ assert }) => {
    assert.notEqual(hashToolArgs({ ids: ['a', 'b'] }), hashToolArgs({ ids: ['b', 'a'] }))
  })

  test('different values hash differently', ({ assert }) => {
    assert.notEqual(hashToolArgs({ id: 'BK-1' }), hashToolArgs({ id: 'BK-2' }))
    // A type change must not collide with its string form.
    assert.notEqual(hashToolArgs({ n: 1 }), hashToolArgs({ n: '1' }))
    // Nor may a value bleed across a key boundary.
    assert.notEqual(hashToolArgs({ a: 'x', b: 'y' }), hashToolArgs({ a: 'xy', b: '' }))
  })

  test('a cyclic or absurdly deep object is refused, not truncated and not a hang', ({
    assert,
  }) => {
    // This runs inside the single pump, so a hostile shape must not be what stops the
    // process. It used to be bounded by SUBSTITUTION, which terminated but handed back
    // a hash that stood for every shape below the bound. Bounded by REFUSAL still
    // terminates and stands for nothing.
    const cyclic: Record<string, unknown> = { name: 'loop' }
    cyclic.self = cyclic
    assert.isNull(canonicalizeToolArgs(cyclic))

    let deep: Record<string, unknown> = { end: true }
    for (let i = 0; i < 50; i++) deep = { nest: deep }
    assert.isNull(canonicalizeToolArgs(deep))
  })

  test('two argument sets differing only below the depth bound cannot both be bound', ({
    assert,
  }) => {
    // The bypass this refusal exists for. Identical down to the bound, different
    // below it: under the old sentinel both canonicalized to the same text, so one
    // human approval authorized the other call and nothing said so.
    const nest = (leaf: unknown, levels: number): Record<string, unknown> => {
      let node: unknown = leaf
      for (let i = 0; i < levels; i++) node = { nest: node }
      return node as Record<string, unknown>
    }
    const approved = nest({ amount: '100.00' }, AI_TOOL_ARGS_CANONICAL_MAX_DEPTH + 2)
    const swapped = nest({ amount: '1000000.00' }, AI_TOOL_ARGS_CANONICAL_MAX_DEPTH + 2)

    assert.isNull(hashToolArgs(approved))
    assert.isNull(hashToolArgs(swapped))
  })

  test('a difference ABOVE the bound is still bound, so the refusal is not blanket', ({
    assert,
  }) => {
    // The anti-inert half: if the bound refused everything nested at all, the test
    // above would pass with the feature switched off.
    const shallow = (amount: string): Record<string, unknown> => ({
      order: { line: { amount } },
    })
    assert.isString(hashToolArgs(shallow('100.00')))
    assert.notEqual(hashToolArgs(shallow('100.00')), hashToolArgs(shallow('1000000.00')))
  })

  test('no sentinel survives, so an ordinary argument cannot collide with an unrepresentable one', ({
    assert,
  }) => {
    // Both sentinels were values a model could simply send. `"__depth__"` was the
    // reachable one: any string argument equal to it shared a hash with every subtree
    // past the bound.
    let deep: Record<string, unknown> = { end: true }
    for (let i = 0; i < 50; i++) deep = { nest: deep }

    assert.isString(hashToolArgs({ a: '__depth__' }))
    assert.isString(hashToolArgs({ a: '__unsupported__' }))
    assert.isNull(hashToolArgs({ a: deep }))
    assert.isNull(hashToolArgs({ a: () => 'not data' }))
  })

  test('a non-finite number is refused rather than written as null', ({ assert }) => {
    // Only reachable through a host parseInput, and exactly the kind of value that
    // must not quietly share a binding with a real null.
    assert.isNull(hashToolArgs({ n: Number.NaN }))
    assert.isNull(hashToolArgs({ n: Number.POSITIVE_INFINITY }))
    assert.isString(hashToolArgs({ n: null }))
  })

  test('an undefined property is dropped exactly as JSON.stringify drops it', ({ assert }) => {
    // An equivalence rather than a collision: a handler reading `args.b` cannot tell
    // these apart, so refusing the first would refuse ordinary JavaScript.
    assert.equal(hashToolArgs({ a: 1, b: undefined }), hashToolArgs({ a: 1 }))
    // But an explicit null is a value somebody wrote, and it stays distinct.
    assert.notEqual(hashToolArgs({ a: 1, b: null }), hashToolArgs({ a: 1 }))
  })
})

test.group('the two confirmation families cannot be spent on each other', () => {
  // The separation is a KEY, not a name check, and this is the test that says so. The
  // binding below is byte-identical in every field the MAC covers: same tenant, same
  // principal, same name, same arguments. Only the HKDF domain differs. If the two
  // salts were ever collapsed, both tokens would verify against both keys and this
  // goes red, which is the whole point: a name check would pass this test while a host
  // that legally registered a tool called `extract:invoice` had its mutation
  // confirmations spendable on held documents.
  const APP_KEY = 'one-app-key-behind-both-domains!'
  const TOOL_KEY = deriveAiToolConfirmationMacKey(APP_KEY)
  const EXTRACT_KEY = deriveAiExtractConfirmationMacKey(APP_KEY)
  const SHARED: ToolConfirmationBinding = {
    tenantId: 'tenant-a',
    principalHash: storedPrincipalMac('principal-hash-1')!,
    toolName: 'extract:invoice',
    argsHash: hashToolArgs({ op: 'the-same-request' })!,
  }

  test('the two derived keys are different values', ({ assert }) => {
    assert.notEqual(TOOL_KEY.toString('hex'), EXTRACT_KEY.toString('hex'))
  })

  test('a tool confirmation does not release a held extraction', ({ assert }) => {
    const toolToken = mintToolConfirmation(TOOL_KEY, SHARED, NOW).token
    assert.isNull(verifyToolConfirmation(EXTRACT_KEY, [toolToken], SHARED, NOW))
  })

  test('an extraction confirmation does not authorize a mutation', ({ assert }) => {
    const extractToken = mintToolConfirmation(EXTRACT_KEY, SHARED, NOW).token
    assert.isNull(verifyToolConfirmation(TOOL_KEY, [extractToken], SHARED, NOW))
  })

  test('each still verifies under its own key, so the test is not vacuous', ({ assert }) => {
    // Without this, deriving both keys from a constant would pass the three above.
    assert.isNotNull(
      verifyToolConfirmation(
        TOOL_KEY,
        [mintToolConfirmation(TOOL_KEY, SHARED, NOW).token],
        SHARED,
        NOW
      )
    )
    assert.isNotNull(
      verifyToolConfirmation(
        EXTRACT_KEY,
        [mintToolConfirmation(EXTRACT_KEY, SHARED, NOW).token],
        SHARED,
        NOW
      )
    )
  })
})

test.group('an unbindable argument set is refused, never minted', () => {
  const TOOL = {
    name: 'cancel_booking',
    description: 'cancel a booking',
    inputSchema: {},
    mode: 'action',
    handler: async () => ({}),
    summarizeArgs: () => 'cancel a booking',
  } as unknown as AIToolHostDefinition

  test('an unbindable attempt throws tool_input_invalid rather than handing back a token', ({
    assert,
  }) => {
    // The end-to-end property. If the canonicalizer ever goes back to substituting,
    // this call mints instead of throwing and the test goes red.
    try {
      decideActionConfirmation(
        TOOL,
        'tenant-a',
        { kind: 'unbindable_args' },
        () => null,
        KEY,
        true,
        NOW
      )
      assert.fail('an unbindable argument set must not produce a confirmation')
    } catch (error) {
      assert.equal((error as AIException).aiCode, 'tool_input_invalid')
    }
  })

  test('the two ways of having no binding stay different refusals', ({ assert }) => {
    // Collapsing them would send an operator to look at authentication while the real
    // answer is that no MAC could stand behind the call.
    try {
      decideActionConfirmation(
        TOOL,
        'tenant-a',
        { kind: 'no_principal' },
        () => null,
        KEY,
        true,
        NOW
      )
      assert.fail('a principal-less action must not produce a confirmation')
    } catch (error) {
      assert.equal((error as AIException).aiCode, 'tool_denied')
    }
  })
})
