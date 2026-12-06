import { test } from '@japa/runner'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import QuotaTracked from '../../../../src/events/quota_tracked.js'
import TenantQuotaExceeded from '../../../../src/events/tenant_quota_exceeded.js'

/**
 * The witness for wave 10's two quotas event rows, landed on 2026-12-06 as `rewritten` rows: each
 * reaches sol's published `/types` for `TenantModelContract`, which is a specifier a hand decided,
 * and each frozen docblock named a dispatcher, a config flag or a subscriber this tree does not
 * have. Rule 1 of `scripts/check-satellite-carried-diff.mjs` holds the bodies by reversing both
 * pairs of each row and demanding the frozen blob back.
 *
 * WHAT NO SPEC HERE CAN WITNESS, said plainly because it is the state the rows are in. Neither
 * event is dispatched by anything: the landed rail refuses a breach by throwing sol's
 * `QuotaExceededException` and reports usage by returning it, and `emitTracked`, the flag the
 * frozen prose named as the switch for `QuotaTracked`, is deliberately absent from
 * `src/types.ts` for as long as no dispatcher reads it. So what these assertions reach is the
 * carrier and the identity a listener subscribes by, and the day a dispatch is wired is the day
 * the other half becomes testable.
 *
 * The rows also owe a spec mechanically: `knip.json` makes `tests/**` an entry of this package,
 * neither event is published from the barrel, and publishing them is the decision the user
 * reserved on 2026-12-06, since `export *` carries no default binding.
 */
test.group('quotas | the tracked event carries one quota movement', () => {
  test('the four positional members are carried in the frozen order', ({ assert }) => {
    const tenant = buildTestTenant({ id: 'acme' })
    const event = new QuotaTracked(tenant, 'ai_tokens', 120, 4320)

    // Positional and not a payload object, which is the frozen shape: a listener destructures by
    // position, so the order is the contract and swapping `amount` with `newTotal` would report a
    // tenant's whole usage as one increment.
    assert.strictEqual(event.tenant, tenant)
    assert.equal(event.quota, 'ai_tokens')
    assert.equal(event.amount, 120)
    assert.equal(event.newTotal, 4320)
  })

  test('an amount of zero is carried as zero, because a settle can clamp to nothing', ({
    assert,
  }) => {
    // The rail's `settle` can resolve to no movement at all, and a listener reporting usage has to
    // tell "nothing moved" from "nobody said". Folding them is the shape this kernel refuses.
    const event = new QuotaTracked(buildTestTenant({ id: 'acme' }), 'ai_tokens', 0, 4320)

    assert.strictEqual(event.amount, 0)
  })
})

test.group('quotas | the exceeded event carries the breach a listener reports', () => {
  test('the limit, the usage before the attempt and the attempt are three members', ({
    assert,
  }) => {
    // Three numbers and not one: `limit` is what the plan allows, `current` is what was already
    // used and `attempted` is what asked for room. A listener that only had the limit and the
    // attempt could not tell a tenant who was already over from one whose single call was too big.
    const event = new TenantQuotaExceeded(
      buildTestTenant({ id: 'acme' }),
      'ai_tokens',
      1000,
      980,
      50
    )

    assert.equal(event.quota, 'ai_tokens')
    assert.equal(event.limit, 1000)
    assert.equal(event.current, 980)
    assert.equal(event.attempted, 50)
  })

  test('the tenant is the model and not an id, which is what a listener fans out on', ({
    assert,
  }) => {
    // `TenantModelContract` is sol's published contract and the reason this row needed a hand: the
    // frozen body reached `../types/contracts.js` inside the kernel. A listener needs the model to
    // reach the tenant's own fields without a second lookup.
    const tenant = buildTestTenant({ id: 'acme' })
    const event = new TenantQuotaExceeded(tenant, 'ai_tokens', 1, 1, 1)

    assert.strictEqual(event.tenant, tenant)
    assert.equal(event.tenant.id, 'acme')
  })
})

test.group('quotas | a listener subscribes by class identity', () => {
  test('the two events are distinct classes with their frozen names', ({ assert }) => {
    // `emitter.on(Class, handler)` matches by identity, so two events that compared equal would
    // fire the wrong handler. The names are asserted because they are what a host writes in its
    // own subscription and what a later dispatch has to import.
    assert.notStrictEqual(QuotaTracked, TenantQuotaExceeded)
    assert.equal(QuotaTracked.name, 'QuotaTracked')
    assert.equal(TenantQuotaExceeded.name, 'TenantQuotaExceeded')
  })
})
