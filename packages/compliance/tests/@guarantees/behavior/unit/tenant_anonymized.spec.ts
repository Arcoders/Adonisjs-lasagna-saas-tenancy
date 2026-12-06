import { test } from '@japa/runner'
import { buildTestTenant } from '@adonisjs-lasagna/sol/testing'
import TenantAnonymized, {
  TenantAnonymized as Named,
} from '../../../../src/events/tenant_anonymized.js'

test.group('compliance | the anonymization event', () => {
  test('carries the tenant and the details a listener fans out on', ({ assert }) => {
    const tenant = buildTestTenant({ id: 'acme' })
    const event = new TenantAnonymized(tenant, { reason: 'subject request', affected: 1203 })

    assert.strictEqual(event.tenant, tenant)
    assert.equal(event.details.reason, 'subject request')
    assert.equal(event.details.affected, 1203)
  })

  test('the named export and the default are the same class', ({ assert }) => {
    // `export *` does not re-export a default binding, so the barrel publishes the named one.
    // A listener subscribing with `emitter.on(TenantAnonymized, ...)` matches by identity, so
    // two different class objects under one name would silently never fire.
    assert.strictEqual(Named, TenantAnonymized)
  })

  test('details may be empty, because an anonymizer need not report a count', ({ assert }) => {
    const event = new TenantAnonymized(buildTestTenant({ id: 'acme' }), {})

    assert.isUndefined(event.details.affected)
    assert.isUndefined(event.details.reason)
  })
})
