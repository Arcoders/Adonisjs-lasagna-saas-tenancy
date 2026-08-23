import { test } from '@japa/runner'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The AI real-Postgres audit helper (`tests/helpers/real_audit_pg.ts`) provisions
 * the append-only `backoffice.ai_audit_logs` table + its trigger set inline (the
 * kit bootstrap does not own it, and the table is append-only so it cannot be
 * truncated between groups. Each spec drops + recreates it). That inline DDL
 * mirrors the shipped migration stub, so this guard pins the two together the same
 * way core's `behavior_bootstrap_ddl_drift` pins the backoffice mirror: every
 * column the stub defines, and the append-only trigger set, must appear in the
 * helper. When it fails, the stub changed and the helper did not, so the audit
 * integration tier would run against a stale shape.
 */

const HELPER = fileURLToPath(new URL('../../helpers/real_audit_pg.ts', import.meta.url))
const STUB = fileURLToPath(
  new URL('../../../stubs/migrations/0001_create_ai_audit_logs_table.stub', import.meta.url)
)
const STUBS_DIR = fileURLToPath(new URL('../../../stubs/migrations/', import.meta.url))

/**
 * Every LATER stub that alters `ai_audit_logs`, DERIVED from the directory rather
 * than listed.
 *
 * The helper creates the table in one statement, so its shape has to be the create
 * plus every alter, and a new alter stub that nobody mirrored is exactly the drift
 * this guard exists for. It was a hand-written list, which meant the one drift it
 * could not see was the one where somebody adds an alter stub and does not add it
 * here: the guard would pass, the helper would be stale, and the audit integration
 * tier would run against a shape that no longer exists. Reading the directory makes
 * a new stub join the guard by existing.
 */
const ALTER_STUBS = readdirSync(STUBS_DIR)
  .filter((name) => name.endsWith('.stub'))
  .map((name) => join(STUBS_DIR, name))
  .filter((path) => {
    const source = readFileSync(path, 'utf8')
    return source.includes("tableName = 'ai_audit_logs'") && source.includes('alterTable(')
  })

const COLUMN_METHODS = [
  'uuid',
  'string',
  'text',
  'boolean',
  'jsonb',
  'integer',
  'bigInteger',
  'smallint',
  'specificType',
  'timestamp',
  'date',
  'datetime',
]
function schemaBuilderColumns(source: string): string[] {
  const up = source.split(/async up\(\)/)[1]?.split(/async down\(\)/)[0] ?? ''
  const col = new RegExp(`table\\.(?:${COLUMN_METHODS.join('|')})\\('([a-z_]+)'`, 'g')
  return [...up.matchAll(col)].map((m) => m[1]!)
}

test.group('AI test-kit DDL stays in sync with the shipped migration stub', () => {
  test('the ai_audit_logs stub table + append-only triggers match the integration helper', ({
    assert,
  }) => {
    const stub = readFileSync(STUB, 'utf8')
    const helper = readFileSync(HELPER, 'utf8')

    const columns = [
      ...schemaBuilderColumns(stub),
      ...ALTER_STUBS.flatMap((path) => schemaBuilderColumns(readFileSync(path, 'utf8'))),
    ]
    assert.includeMembers(
      columns,
      [
        'id',
        'tenant_id',
        'seq',
        'checksum',
        'op',
        'outcome',
        'principal_hash',
        'occurred_at',
        // From 0004: if the alter-stub parse silently returned [], the loop below
        // would pass over the create-stub columns alone and guard nothing new.
        'fields_version',
        'policy_digest',
        // From 0006, and it doubles as the anti-inert check on the derived list: if
        // the directory walk ever returned nothing, this member would go missing and
        // the guard would say so instead of quietly guarding the create stub alone.
        'derivation',
      ],
      'ai_audit_logs stub parse looks wrong: check the schema-builder regex'
    )
    for (const column of columns) {
      assert.match(
        helper,
        new RegExp(`\\b${column}\\b`),
        `the ai_audit_logs stub defines "${column}" but tests/helpers/real_audit_pg.ts does not mirror it`
      )
    }

    const triggerFragments = [
      'ai_audit_logs_no_mutate',
      'ai_audit_logs_no_update',
      'ai_audit_logs_no_delete',
      'ai_audit_logs_no_truncate',
      'ai_audit_logs is append-only',
    ]
    for (const fragment of triggerFragments) {
      assert.include(stub, fragment, `ai_audit_logs stub lost trigger fragment: ${fragment}`)
      assert.include(helper, fragment, `real_audit_pg.ts lost trigger fragment: ${fragment}`)
    }
  })
})
