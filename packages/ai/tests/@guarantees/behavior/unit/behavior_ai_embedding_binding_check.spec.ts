import { test } from '@japa/runner'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  aiEmbeddingBindingCheck,
  type BindingProbeClient,
} from '../../../../src/diagnostics/ai_embedding_binding_check.js'
import { embeddingTenantBinding } from '../../../../src/retrieval/embedding_binding.js'

/**
 * The `ai_embedding_binding` doctor check. A tenant that missed the binding
 * migration, or one whose table belongs to somebody else, is invisible from the
 * application: the first has every embedding call refused with no warning
 * beforehand, and the second reads an empty corpus that looks like an empty
 * corpus. This is where an operator finds out first, so the four states have to
 * stay distinguishable.
 */

const tenant = {
  id: 'tenant-a',
  name: 'Acme',
  status: 'active',
  isDeleted: false,
} as unknown as TenantModelContract

const EMBEDDING_ON = { embedding: { dimension: 4 } } as unknown as AiConfig

/**
 * A probe client answering by query shape, so a spec states what the catalog
 * holds rather than mimicking Postgres.
 */
function probeClient(state: {
  table?: boolean
  column?: boolean
  constraintFor?: string | null
  validated?: boolean
}): BindingProbeClient {
  return {
    async rawQuery(sql: string) {
      if (sql.includes('to_regclass')) {
        return { rows: [{ reg: state.table === false ? null : 'ai_embeddings' }] }
      }
      if (sql.includes('information_schema.columns')) {
        return { rows: state.column === false ? [] : [{ '?column?': 1 }] }
      }
      if (sql.includes('pg_constraint')) {
        if (state.constraintFor === null) return { rows: [] }
        const binding = embeddingTenantBinding(state.constraintFor ?? tenant.id)
        return {
          rows: [
            {
              validated: state.validated ?? true,
              def: `CHECK ((tenant_binding = '${binding}'::bpchar))`,
            },
          ],
        }
      }
      return { rows: [] }
    },
  }
}

function run(state: Parameters<typeof probeClient>[0], tenants = [tenant]) {
  const check = aiEmbeddingBindingCheck({
    getAiConfig: () => EMBEDDING_ON,
    connect: async () => probeClient(state),
  })
  return check.run({ tenants, repo: {} as never, attemptFix: false })
}

test.group('doctor: ai_embedding_binding', () => {
  test('a fully migrated tenant reports nothing', async ({ assert }) => {
    assert.deepEqual(await run({}), [])
  })

  test('a tenant with no embeddings table at all is an error naming tenant:migrate', async ({
    assert,
  }) => {
    const issues = await run({ table: false })
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_embeddings_table_missing')
    assert.equal(issues[0]!.severity, 'error')
    assert.equal(issues[0]!.tenantId, tenant.id)
    assert.include(issues[0]!.message, 'tenant:migrate')
  })

  test('a tenant that predates the binding migration is an error, not a warning', async ({
    assert,
  }) => {
    // Its embedding calls are refused fail-closed, so this is not cosmetic.
    const issues = await run({ column: false })
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_embedding_binding_column_missing')
    assert.equal(issues[0]!.severity, 'error')
  })

  test('a binding column with no CHECK behind it is an error', async ({ assert }) => {
    const issues = await run({ constraintFor: null })
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_embedding_binding_constraint_missing')
  })

  test('an unvalidated CHECK is a warning: new rows are checked, old ones were never proven', async ({
    assert,
  }) => {
    const issues = await run({ validated: false })
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_embedding_binding_not_validated')
    assert.equal(issues[0]!.severity, 'warn')
  })

  test('a table bound to a DIFFERENT tenant is the finding the whole wave exists for', async ({
    assert,
  }) => {
    const issues = await run({ constraintFor: 'someone-else' })
    assert.lengthOf(issues, 1)
    assert.equal(issues[0]!.code, 'ai_embedding_binding_mismatch')
    assert.equal(issues[0]!.severity, 'error')
    // The foreign tenant's binding is a digest of their id; the message must not
    // carry it, and neither must anything else this check emits.
    assert.notInclude(issues[0]!.message, embeddingTenantBinding('someone-else'))
  })

  test('an unreachable tenant degrades to a warning and never aborts the others', async ({
    assert,
  }) => {
    const other = { ...tenant, id: 'tenant-b', name: 'Beta' } as TenantModelContract
    const check = aiEmbeddingBindingCheck({
      getAiConfig: () => EMBEDDING_ON,
      connect: async (t) => {
        if (t.id === tenant.id) throw new Error('pool exhausted')
        return probeClient({ constraintFor: 'someone-else' })
      },
    })
    const issues = await check.run({
      tenants: [tenant, other],
      repo: {} as never,
      attemptFix: false,
    })
    assert.deepEqual(
      issues.map((i) => [i.code, i.tenantId]),
      [
        ['ai_embedding_binding_unreachable', 'tenant-a'],
        ['ai_embedding_binding_mismatch', 'tenant-b'],
      ]
    )
  })

  test('inactive and deleted tenants are skipped: they may legitimately have no placement', async ({
    assert,
  }) => {
    const suspended = { ...tenant, id: 't-s', status: 'suspended' } as TenantModelContract
    const deleted = { ...tenant, id: 't-d', isDeleted: true } as TenantModelContract
    assert.deepEqual(await run({ table: false }, [suspended, deleted]), [])
  })

  test('reports nothing at all when embeddings are not configured', async ({ assert }) => {
    const check = aiEmbeddingBindingCheck({
      getAiConfig: () => ({}) as AiConfig,
      connect: async () => {
        throw new Error('must not connect')
      },
    })
    assert.deepEqual(
      await check.run({ tenants: [tenant], repo: {} as never, attemptFix: false }),
      []
    )
  })
})
