import { test } from '@japa/runner'
// The I1 guard is a repo-root script (it runs in `npm run check`); import its
// pure auditor to exercise the placement rules that keep embeddings physically
// tenant-scoped (never a global public.embeddings, never a hardcoded tenant_<id>).
import { auditVectorPlacement } from '../../../../../scripts/check-ai-invariant-1.mjs'

test.group('architectural: I1 vector placement guard', () => {
  test('clean, driver-placed SQL passes', ({ assert }) => {
    const problems = auditVectorPlacement([
      {
        path: 'src/retrieval/vector_store_service.ts',
        source:
          'const table = AI_EMBEDDINGS_TABLE\n' +
          'await client.rawQuery(`SELECT count(*) FROM ${table} WHERE tenant_binding = ?`, [b])',
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a global public.embeddings table is an I1 violation', ({ assert }) => {
    const problems = auditVectorPlacement([
      { path: 'src/x.ts', source: 'await db.rawQuery(`SELECT * FROM public.embeddings`)' },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0], /global embeddings table/)
  })

  test('a hardcoded tenant_${id} schema is an I1 violation', ({ assert }) => {
    const problems = auditVectorPlacement([
      { path: 'src/x.ts', source: 'const t = `tenant_${tenantId}.embeddings`' },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0], /hardcoded tenant_<id> schema/)
  })

  test("a 'tenant_' + id concatenation is an I1 violation", ({ assert }) => {
    const problems = auditVectorPlacement([
      { path: 'src/x.ts', source: "const schema = 'tenant_' + tenantId" },
    ])
    assert.lengthOf(problems, 1)
  })

  test('a comment naming the forbidden patterns is not flagged', ({ assert }) => {
    const problems = auditVectorPlacement([
      {
        path: 'src/x.ts',
        source: '// never a global public.embeddings, never a tenant_${id} schema',
      },
    ])
    assert.deepEqual(problems, [])
  })
})

test.group('architectural: I1 embeddings binding predicate', () => {
  test('a read that forgets the tenant binding is a violation', ({ assert }) => {
    // Without the predicate the query is back to trusting placement resolution,
    // which is the layer a misrouting bug lives in. The whole point of the scan
    // is that dropping it cannot be silent.
    const problems = auditVectorPlacement([
      {
        path: 'src/retrieval/vector_store_service.ts',
        source: 'await this.#exec(client, `SELECT count(*) FROM ${table} WHERE actor = ?`, [a])',
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0], /no tenant_binding predicate/)
  })

  test('the predicate satisfies it, wrapped across lines like the real queries', ({ assert }) => {
    const problems = auditVectorPlacement([
      {
        path: 'src/retrieval/vector_store_service.ts',
        source: [
          'const res = await this.#exec(',
          '  client,',
          '  `SELECT id FROM ${table} ` +',
          '    `WHERE ${AI_EMBEDDING_BINDING_COLUMN} = ? AND model = ?`,',
          '  [binding, model]',
          ')',
        ].join('\n'),
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('the misroute probe is exempt: it must read the table own binding', ({ assert }) => {
    const problems = auditVectorPlacement([
      {
        path: 'src/retrieval/vector_store_service.ts',
        source:
          'const res = await client.rawQuery(`SELECT ${AI_EMBEDDING_BINDING_COLUMN} FROM ${table} LIMIT 1`)',
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a queue job that never re-asserts the tenancy scope is a violation', ({ assert }) => {
    // A worker inherits no request, so it inherits no scope. A job that reached the
    // store without re-establishing one from its own payload would write into
    // whatever scope the worker was left holding, which is the placement bug
    // arriving from the one direction the SQL rules above cannot see.
    const problems = auditVectorPlacement([
      {
        path: 'packages/ai/src/async/ai_ingestion_job.ts',
        source: 'export async function run(deps, raw) {\n  return deps.ingestion.runOffloaded()\n}',
      },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0], /re-establishes the tenancy scope/)
  })

  test('the injected runScoped seam satisfies the job scan, and so does tenancy.run', ({
    assert,
  }) => {
    const problems = auditVectorPlacement([
      {
        path: 'packages/ai/src/async/ai_ingestion_job.ts',
        source: 'return deps.runScoped(tenant, async () => store.insert())',
      },
      {
        path: 'packages/ai/src/async/other_job.ts',
        source: 'return tenancy.run(tenant, async () => store.insert())',
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a job that only NAMES the scope in a comment is still a violation', ({ assert }) => {
    // The control that keeps the scan from being satisfied by documentation. A
    // comment describing the re-assert is exactly what a regression would leave
    // behind after someone deleted the call.
    const problems = auditVectorPlacement([
      {
        path: 'packages/ai/src/async/ai_ingestion_job.ts',
        source: '// re-established via runScoped( before any storage call\nawait store.insert()',
      },
    ])
    assert.lengthOf(problems, 1)
  })

  test('migration DDL is exempt: it is what creates the binding', ({ assert }) => {
    const problems = auditVectorPlacement([
      {
        path: 'tenant_migrations/x.ts',
        source: 'this.schema.raw(`ALTER TABLE ai_embeddings ADD COLUMN tenant_binding char(64)`)',
      },
      {
        path: 'tenant_migrations/y.ts',
        source: 'this.schema.raw(`CREATE INDEX ai_embeddings_actor ON ai_embeddings (actor)`)',
      },
    ])
    assert.deepEqual(problems, [])
  })
})
