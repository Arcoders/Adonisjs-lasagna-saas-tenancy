import { test } from '@japa/runner'
import {
  parseActorAttribution,
  parsePurgeIntent,
  readOsActor,
} from '../../../../src/compliance/commands/purge_intent.js'
import type { ActorAttribution } from '../../../../src/compliance/types.js'

/**
 * An erasure never erases more than the flags asked for.
 *
 * THE DEFECT, exactly as shipped. The command derived its scope with a ternary:
 *
 *     const scope = this.principal ? 'user' : this.source ? 'source' : 'tenant'
 *
 * `--principal ''` is present and FALSY, which is what a shell produces from
 * `--principal "$USER_ID"` with the variable unset, so an operator asking to erase one
 * person's data erased the whole tenant's. `--source ''` had the same hole. Nothing threw
 * and nothing warned: the summary reported a successful tenant purge, which is what was
 * actually done.
 *
 * The scope is now decided once, by the sole constructor of a branded type, and an
 * empty-but-present flag is a REFUSAL naming the flag. The widening has no spelling left:
 * there is no `purgeTenant` for a mis-derived scope to call, because the service takes an
 * intent and the intent cannot be made any other way.
 */

const OPERATOR: ActorAttribution = { kind: 'explicit', id: 'ops-1' }

test.group('security: a purge scope never widens past what the flags named', () => {
  test('an empty --principal is refused, not widened to the whole tenant', ({ assert }) => {
    const parsed = parsePurgeIntent({ principal: '' }, OPERATOR)
    assert.isFalse(parsed.ok)
    // The refusal names the FLAG, because that is what the operator has to fix, and it
    // says what it refused to do so the message survives being read in a hurry.
    if (!parsed.ok) {
      assert.include(parsed.reason, '--principal')
      assert.include(parsed.reason, 'FULL TENANT')
    }
  })

  test('a whitespace-only --principal is refused too', ({ assert }) => {
    // `--principal " "` is the same mistake with a space in it, and a truthiness check
    // would have let this one through even after the empty string was fixed.
    const parsed = parsePurgeIntent({ principal: '   ' }, OPERATOR)
    assert.isFalse(parsed.ok)
  })

  test('an empty --source is refused on the same terms', ({ assert }) => {
    const parsed = parsePurgeIntent({ source: '' }, OPERATOR)
    assert.isFalse(parsed.ok)
    if (!parsed.ok) assert.include(parsed.reason, '--source')
  })

  test('both flags at once is refused', ({ assert }) => {
    const parsed = parsePurgeIntent({ principal: 'p', source: 's' }, OPERATOR)
    assert.isFalse(parsed.ok)
    if (!parsed.ok) assert.include(parsed.reason, 'at most one')
  })

  test('the three legitimate scopes mint, and each carries only its own value', ({ assert }) => {
    // The other direction, so the refusals above cannot pass by refusing everything.
    const tenant = parsePurgeIntent({}, OPERATOR)
    assert.isTrue(tenant.ok)
    if (tenant.ok) {
      assert.equal(tenant.intent.scope, 'tenant')
      // A tenant intent has no principal to read, which is the point of the union: there
      // is no field for a store to pick up by mistake.
      assert.notProperty(tenant.intent, 'rawPrincipal')
      assert.notProperty(tenant.intent, 'source')
    }

    const user = parsePurgeIntent({ principal: 'user-7' }, OPERATOR)
    assert.isTrue(user.ok)
    if (user.ok && user.intent.scope === 'user') {
      assert.equal(user.intent.rawPrincipal, 'user-7')
      assert.notProperty(user.intent, 'source')
    }

    const source = parsePurgeIntent({ source: 'doc-9' }, OPERATOR)
    assert.isTrue(source.ok)
    if (source.ok && source.intent.scope === 'source') {
      assert.equal(source.intent.source, 'doc-9')
      assert.notProperty(source.intent, 'rawPrincipal')
    }
  })

  test('an undefined flag is absence and still means the tenant scope', ({ assert }) => {
    // The distinction the whole fix rests on: ABSENT is a tenant purge, PRESENT-BUT-EMPTY
    // is a refusal. Collapsing the two is the defect, in either direction.
    const parsed = parsePurgeIntent({ principal: undefined, source: undefined }, OPERATOR)
    assert.isTrue(parsed.ok)
    if (parsed.ok) assert.equal(parsed.intent.scope, 'tenant')
  })

  test('every intent carries an attribution, and the three kinds stay distinct', ({ assert }) => {
    // `safeOsUser()` returned `string | null`, so an explicit operator, a read OS user
    // and an unreadable one were one nullable string. An audit row for a
    // right-to-erasure has to be able to say which.
    const explicit = parseActorAttribution('alice')
    assert.isTrue(explicit.ok)
    if (explicit.ok) assert.deepEqual(explicit.actor, { kind: 'explicit', id: 'alice' })

    // `--actor ''` is a mistake to report, not a reason to fall back to the OS.
    const empty = parseActorAttribution('')
    assert.isFalse(empty.ok)

    const fallback = parseActorAttribution(undefined)
    assert.isTrue(fallback.ok)
    if (fallback.ok) {
      // In this process the OS user reads, so the fallback is `os-user` and never
      // `explicit`: the provenance is weaker and stays labelled as such.
      assert.oneOf(fallback.actor.kind, ['os-user', 'unavailable'])
      assert.notEqual(fallback.actor.kind, 'explicit')
      assert.deepEqual(fallback.actor, readOsActor())
    }
  })

  test('an unavailable attribution still mints an intent, because the erasure must run', ({
    assert,
  }) => {
    // The user's decision of 2026-11-18: warn and proceed. Refusing a lawful Article 17
    // erasure because a container has no OS username is worse than a row that cannot say
    // who asked, so the parser must NOT treat this as an input error.
    const parsed = parsePurgeIntent(
      { principal: 'user-7' },
      { kind: 'unavailable', code: 'os_user_unreadable' }
    )
    assert.isTrue(parsed.ok)
    if (parsed.ok) assert.equal(parsed.intent.actor.kind, 'unavailable')
  })
})
