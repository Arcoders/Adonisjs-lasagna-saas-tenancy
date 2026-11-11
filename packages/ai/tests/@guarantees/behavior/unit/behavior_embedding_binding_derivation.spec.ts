import { test } from '@japa/runner'
import { createHash } from 'node:crypto'
import {
  embeddingBindingRollbackStatements,
  embeddingBindingStatements,
  embeddingTenantBinding,
  isEmbeddingBinding,
  recoverTenantIdFromPlacement,
} from '../../../../src/retrieval/embedding_binding.js'

/**
 * The two pure halves of the embedding binding: what the value is, and how a
 * per-tenant migration works out which tenant it is running for. Both are total
 * functions over plain data, so they are pinned here rather than through a
 * database.
 */

const schemaNamer = (prefix: string) => (id: string) => {
  // The real drivers assert the id is a safe identifier before naming a
  // placement with it, and that throw is load-bearing for the round trip below.
  if (!/^[a-zA-Z0-9_-]{1,63}$/.test(id)) throw new Error(`unsafe tenant id: ${id}`)
  return `${prefix}${id}`
}

test.group('embedding tenant binding: derivation', () => {
  test('is a 64-char hex digest, stable for a tenant and distinct between tenants', ({
    assert,
  }) => {
    const a = embeddingTenantBinding('tenant-a')
    const b = embeddingTenantBinding('tenant-b')

    assert.match(a, /^[0-9a-f]{64}$/)
    assert.isTrue(isEmbeddingBinding(a))
    assert.equal(a, embeddingTenantBinding('tenant-a'))
    assert.notEqual(a, b)
  })

  test('is domain-separated from a bare digest of the same tenant id', ({ assert }) => {
    // This package already hashes tenant ids and principals for other purposes.
    // Without the frozen label, one of those values could be replayed into the
    // binding column, so the separation is a property worth pinning.
    const bare = createHash('sha256').update('tenant-a', 'utf8').digest('hex')
    assert.notEqual(embeddingTenantBinding('tenant-a'), bare)
  })

  test('rejects anything that is not a binding', ({ assert }) => {
    for (const value of ['', 'nope', 'A'.repeat(64), 'f'.repeat(63), 42, null, undefined]) {
      assert.isFalse(isEmbeddingBinding(value), `accepted ${String(value)}`)
    }
  })
})

test.group('embedding tenant binding: migration statements', () => {
  test('adds the column, drops its default, then validates the constraint separately', ({
    assert,
  }) => {
    const binding = embeddingTenantBinding('tenant-a')
    const statements = embeddingBindingStatements(binding)

    const index = (fragment: string) => statements.findIndex((s) => s.includes(fragment))
    assert.isAbove(index('ADD COLUMN'), -1)
    assert.isBelow(index('ADD COLUMN'), index('DROP DEFAULT'))
    assert.isBelow(index('DROP DEFAULT'), index('ADD CONSTRAINT'))
    assert.isBelow(index('ADD CONSTRAINT'), index('VALIDATE CONSTRAINT'))

    // NOT VALID is the whole reason this is cheap: the ACCESS EXCLUSIVE lock is
    // taken for a catalog write, and the scan that follows runs under SHARE
    // UPDATE EXCLUSIVE alongside live reads and writes.
    assert.include(statements[index('ADD CONSTRAINT')]!, 'NOT VALID')
    assert.include(statements[index('ADD CONSTRAINT')]!, `= '${binding}'`)
  })

  test('leaves no default behind, so a row can never assert its own tenancy', ({ assert }) => {
    // A surviving default would let an INSERT that omits the column inherit the
    // binding of whatever table it landed in. That is the local table vouching
    // for itself, which is precisely the check this wave moves out of reach.
    const statements = embeddingBindingStatements(embeddingTenantBinding('t'))
    const dropIndex = statements.findIndex((s) => s.includes('DROP DEFAULT'))
    assert.isAbove(dropIndex, -1)
    assert.isEmpty(
      statements.slice(dropIndex + 1).filter((s) => /SET DEFAULT|ADD COLUMN/.test(s)),
      'nothing may re-establish a default after it is dropped'
    )
  })

  test('every statement is re-runnable, so a half-applied migration can be repeated', ({
    assert,
  }) => {
    const statements = embeddingBindingStatements(embeddingTenantBinding('t'))
    assert.include(statements[0]!, 'ADD COLUMN IF NOT EXISTS')
    assert.isTrue(
      statements.some((s) => s.includes('DROP CONSTRAINT IF EXISTS')),
      'the constraint must be dropped-if-exists before it is added'
    )
    for (const statement of embeddingBindingRollbackStatements()) {
      assert.match(statement, /IF EXISTS/)
    }
  })

  test('refuses to build DDL around anything that is not a binding', ({ assert }) => {
    // The binding is interpolated (a CHECK literal cannot be a bind parameter),
    // so the shape assertion is what keeps that interpolation safe.
    assert.throws(() => embeddingBindingStatements("x' OR '1'='1"), /not a 64-char hex binding/)
  })
})

test.group('embedding tenant binding: recovering the tenant from the placement', () => {
  test('schema-pg: the tenant schema round-trips through the driver naming', ({ assert }) => {
    const recovered = recoverTenantIdFromPlacement(
      { database: 'lasagna', schema: 'tenant_ab-12' },
      { driverName: 'schema-pg', nameFor: schemaNamer('tenant_') }
    )
    assert.equal(recovered, 'ab-12')
  })

  test('database-pg: the tenant database round-trips, and the schema is public', ({ assert }) => {
    const recovered = recoverTenantIdFromPlacement(
      { database: 'tenant_ab-12', schema: 'public' },
      { driverName: 'database-pg', nameFor: schemaNamer('tenant_') }
    )
    assert.equal(recovered, 'ab-12')
  })

  test('a custom placement prefix is recovered from the driver, never assumed', ({ assert }) => {
    // `database-pg` takes its own `databasePrefix`, which no config key exposes.
    // Probing the namer is what makes the inversion exact instead of a guess at
    // `tenantSchemaPrefix`.
    const recovered = recoverTenantIdFromPlacement(
      { database: 'customer_db_ab-12', schema: 'public' },
      { driverName: 'database-pg', nameFor: schemaNamer('customer_db_') }
    )
    assert.equal(recovered, 'ab-12')
  })

  test('a placement that is not a tenant placement recovers nothing', ({ assert }) => {
    // Running the migration somewhere unexpected must fail loudly rather than
    // pin a constraint to a literal nobody will ever compute again.
    assert.isNull(
      recoverTenantIdFromPlacement(
        { database: 'lasagna', schema: 'public' },
        { driverName: 'schema-pg', nameFor: schemaNamer('tenant_') }
      )
    )
  })

  test('a near miss is refused rather than accepted', ({ assert }) => {
    // The prefix matches but the remainder is not an id the driver would ever
    // produce, so the round trip fails and the caller aborts.
    assert.isNull(
      recoverTenantIdFromPlacement(
        { database: 'lasagna', schema: 'tenant_' },
        { driverName: 'schema-pg', nameFor: schemaNamer('tenant_') }
      )
    )
    assert.isNull(
      recoverTenantIdFromPlacement(
        { database: 'lasagna', schema: 'tenant_bad id' },
        { driverName: 'schema-pg', nameFor: schemaNamer('tenant_') }
      )
    )
  })

  test('a driver that cannot name a placement recovers nothing', ({ assert }) => {
    assert.isNull(
      recoverTenantIdFromPlacement(
        { database: 'lasagna', schema: 'tenant_ab' },
        {
          driverName: 'custom',
          nameFor: () => {
            throw new Error('this driver does not name placements')
          },
        }
      )
    )
  })
})
