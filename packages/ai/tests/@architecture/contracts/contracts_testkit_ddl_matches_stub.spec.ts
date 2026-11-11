import { test } from '@japa/runner'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { columnOps, discoverAuditStubs } from '../../../../../scripts/check-ai-invariant-5.mjs'

/**
 * Every in-repo copy of the `backoffice.ai_audit_logs` DDL has to carry the shape
 * the shipped stubs define.
 *
 * There are two copies and they exist for different reasons. The real-Postgres
 * audit helper (`tests/helpers/real_audit_pg.ts`) provisions the table inline
 * because the kit bootstrap does not own it and the table is append-only, so it
 * cannot be truncated between groups. The demo app carries the stubs as real
 * backoffice migrations so its e2e suite runs against the schema the writer
 * actually expects. Both are mirrors, and a mirror nobody pins goes stale.
 *
 * The demo copy did. Wave D added `derivation` to the stub and to the helper, and
 * not to `examples/api/database/migrations/backoffice/`. The writer's INSERT names
 * every column of `AI_AUDIT_COLUMNS` unconditionally, so on a database provisioned
 * by `backoffice:setup` alone, every audit append is a 42703 and every AI route
 * fails closed. It stayed hidden because the AI integration and chaos tiers drop
 * and recreate the table FROM THE HELPER, which was correct: any machine that had
 * run those tiers had a good table and a green e2e suite, and the demo's own
 * migration ledger was the only thing telling the truth.
 *
 * The column parser is imported from the I5 guard rather than written here for the
 * third time. The two hand-rolled copies both captured `[a-z_]+`, so neither could
 * see a column whose name contains a digit -- a guard blind in exactly the way the
 * thing it guards must not be.
 */

const HELPER = fileURLToPath(new URL('../../helpers/real_audit_pg.ts', import.meta.url))
const STORES_HELPER = fileURLToPath(new URL('../../helpers/real_ai_stores_pg.ts', import.meta.url))
const STUBS_DIR = fileURLToPath(new URL('../../../stubs/migrations/', import.meta.url))
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))
const DEMO_MIGRATIONS = fileURLToPath(
  new URL('../../../../../examples/api/database/migrations/backoffice/', import.meta.url)
)

/**
 * The columns the shipped stubs end up defining: the create folded with every
 * alter, in ordinal order, derived from the directory rather than listed.
 *
 * A stub that nobody added to a hand-written list is exactly the drift a list
 * cannot see. Reading the directory makes a new stub join this guard by existing.
 */
function stubColumns(): string[] {
  const { files } = discoverAuditStubs(REPO_ROOT)
  const present = new Set<string>()
  for (const file of files) {
    for (const op of columnOps(file.source)) {
      if (op.op === 'drop') present.delete(op.name)
      else present.add(op.name)
    }
  }
  return [...present]
}

/** Every demo backoffice migration that touches the audit table, concatenated. */
function demoAuditDdl(): string {
  return readdirSync(DEMO_MIGRATIONS)
    .filter((name) => name.endsWith('.ts'))
    .map((name) => readFileSync(join(DEMO_MIGRATIONS, name), 'utf8'))
    .filter((source) => source.includes('ai_audit_logs'))
    .join('\n')
}

/**
 * THE DEMO MIRROR HAS NO SUBJECT IN THIS REPOSITORY, which is a fact about the repository rather
 * than about this guard. `examples/api` is the demo app of the monorepo sol replaces, and
 * `DECISION-2026-09-19-greenfield-execution.md` re-pointed the waves that would have brought its
 * thirteen workspaces across: none of them is in this tree.
 *
 * So the set is DERIVED from what exists rather than listed, and it carries a FLOOR. A derived
 * subject that shrinks to nothing is a guard that reports success having read nothing, which is the
 * one outcome this file's own docblock is about: the two hand-rolled copies it replaced were blind
 * in exactly the way the thing they guarded must not be. The day the demo app is carried its
 * migrations join this guard by existing, with no edit here.
 */
const MIRRORS = [
  { label: 'packages/ai/tests/helpers/real_audit_pg.ts', read: () => readFileSync(HELPER, 'utf8') },
  ...(existsSync(DEMO_MIGRATIONS)
    ? [{ label: 'examples/api/database/migrations/backoffice/', read: demoAuditDdl }]
    : []),
]

/** At least this many mirrors, or every assertion below is a loop over an empty list. */
const MIRROR_FLOOR = 1

test.group('AI audit DDL stays in sync across every in-repo copy', () => {
  test('the derived stub column set is real, not an empty list', ({ assert }) => {
    // The anti-inert check. Every assertion below is a loop over this list, so a
    // parse that silently returned nothing would make the whole guard vacuous.
    const columns = stubColumns()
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
        // From 0004 and 0006: if the alter stubs stopped being discovered, the
        // create-stub columns alone would still satisfy the loops below and guard
        // nothing new. These two members are what makes that show up here.
        'fields_version',
        'derivation',
      ],
      'ai_audit_logs stub parse looks wrong: check discoverAuditStubs / columnOps'
    )
  })

  test('every stub column appears in every in-repo mirror', ({ assert }) => {
    const columns = stubColumns()
    assert.isAtLeast(
      MIRRORS.length,
      MIRROR_FLOOR,
      'every in-repo mirror of the ai_audit_logs DDL has gone, so this guard would pass over nothing'
    )
    for (const mirror of MIRRORS) {
      const source = mirror.read()
      assert.isNotEmpty(
        source,
        `${mirror.label}: no DDL for ai_audit_logs was found, so this mirror is being checked against nothing`
      )
      for (const column of columns) {
        assert.match(
          source,
          new RegExp(`\\b${column}\\b`),
          `the ai_audit_logs stubs define "${column}" and ${mirror.label} does not mirror it; the writer's INSERT names every column, so one missing column fails every audit append closed`
        )
      }
    }
  })

  test('the append-only trigger set survives in the stub and in the helper', ({ assert }) => {
    // Only the helper: the demo gets its triggers by running the stub's own DDL
    // through its 0018 migration, and the trigger text is asserted there by the
    // same fragments.
    const stub = readFileSync(
      fileURLToPath(
        new URL('../../../stubs/migrations/0001_create_ai_audit_logs_table.stub', import.meta.url)
      ),
      'utf8'
    )
    const helper = readFileSync(HELPER, 'utf8')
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

/**
 * The other two backoffice-resident AI tables the integration tier provisions.
 *
 * They are mirrors for the same reason the chain table is: `configure` publishes the
 * stubs into a HOST app and the kit bootstrap owns only core's tables, so a tier that
 * wants to exercise these stores writes the DDL a second time. The chain table taught
 * what an unpinned mirror costs; these two arrived later and get the pin on the way in
 * rather than after the incident.
 */
const STORE_MIRRORS = [
  { stub: '0002_create_ai_action_ledger_table.stub', table: 'ai_action_ledger' },
  { stub: '0007_create_ai_extraction_feedback_table.stub', table: 'ai_extraction_feedback' },
]

test.group('the backoffice AI store helpers mirror their stubs', () => {
  for (const mirror of STORE_MIRRORS) {
    test(`${mirror.table}: every stub column is in real_ai_stores_pg.ts`, ({ assert }) => {
      const stub = readFileSync(join(STUBS_DIR, mirror.stub), 'utf8')
      const columns = [...new Set(columnOps(stub).map((op) => op.name))]

      // The anti-inert check, the same shape as the audit one above: the assertion
      // below is a loop over this list, so a parse returning nothing would pin nothing.
      assert.includeMembers(
        columns,
        ['id', 'tenant_id'],
        `${mirror.stub} column parse looks wrong: check columnOps`
      )

      const helper = readFileSync(STORES_HELPER, 'utf8')
      for (const column of columns) {
        assert.match(
          helper,
          new RegExp(`\\b${column}\\b`),
          `${mirror.stub} defines "${column}" and the tier helper does not mirror it, so the ` +
            `purge is proven against a table shaped unlike the one every host actually has`
        )
      }
    })
  }
})
