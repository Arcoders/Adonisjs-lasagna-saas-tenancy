import { test } from '@japa/runner'
// The I5 guard is a repo-root script (it runs in `npm run check`); import its pure
// auditor to exercise the append-only audit rules: the dedicated AI audit table
// must replicate the full DB-trigger set (incl. the statement-level TRUNCATE) and
// carry EXACTLY the reviewed non-PII column allowlist, and the sinks must never map
// a PII-stem key into a persisted row.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  auditAppendOnlyAudit,
  auditDiscovery,
  auditSinkConstruction,
  classify,
  discoverAuditStubs,
  ALLOWED_COLUMNS,
} from '../../../../../scripts/check-ai-invariant-5.mjs'

const STUB = 'packages/ai/stubs/migrations/0001_create_ai_audit_logs_table.stub'
const SINKS = 'src/gateway/audit_sinks.ts'
const ALTER = 'packages/ai/stubs/migrations/0099_alter_ai_audit_logs.stub'
const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))

const TRIGGERS = `
  CREATE OR REPLACE FUNCTION backoffice.ai_audit_logs_no_mutate() RETURNS TRIGGER AS $$
  BEGIN RAISE EXCEPTION 'append-only'; END; $$ LANGUAGE plpgsql;
  CREATE TRIGGER ai_audit_logs_no_update BEFORE UPDATE ON backoffice.ai_audit_logs FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate();
  CREATE TRIGGER ai_audit_logs_no_delete BEFORE DELETE ON backoffice.ai_audit_logs FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate();
  CREATE TRIGGER ai_audit_logs_no_truncate BEFORE TRUNCATE ON backoffice.ai_audit_logs FOR EACH STATEMENT EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate();
`

function stubSource(columns: readonly string[], triggers = TRIGGERS) {
  const colLines = columns.map((c) => `      table.string('${c}').nullable()`).join('\n')
  return [
    `this.schema.withSchema('backoffice').createTable('ai_audit_logs', (table) => {`,
    colLines,
    `      table.unique(['tenant_id', 'seq'], 'ai_audit_logs_tenant_seq_uq')`,
    `    })`,
    triggers,
  ].join('\n')
}

/** An alter stub for the audit table, carrying whatever builder calls a case needs. */
function alterSource(body: string) {
  return [
    `async up() {`,
    `  this.schema.withSchema('backoffice').alterTable('ai_audit_logs', (table) => {`,
    `    ${body}`,
    `  })`,
    `}`,
    `async down() {}`,
  ].join('\n')
}

test.group('architectural: I5 append-only audit guard', () => {
  test('a stub with all four triggers and the exact allowlist passes', ({ assert }) => {
    const problems = auditAppendOnlyAudit([{ path: STUB, source: stubSource(ALLOWED_COLUMNS) }])
    assert.deepEqual(problems, [])
  })

  test('a missing statement-level TRUNCATE trigger is a violation', ({ assert }) => {
    const noTruncate = TRIGGERS.replace(/CREATE TRIGGER ai_audit_logs_no_truncate[\s\S]*?;\n/, '')
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS, noTruncate) },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /TRUNCATE/)
  })

  test('an unknown column is a violation', ({ assert }) => {
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource([...ALLOWED_COLUMNS, 'extra_col']) },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /reviewed non-PII allowlist/)
  })

  test('a missing allowlisted column is a violation', ({ assert }) => {
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS.filter((c) => c !== 'checksum')) },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /missing from the audit table/)
  })

  test('the one-way hash columns are allowed', ({ assert }) => {
    assert.isTrue(ALLOWED_COLUMNS.includes('principal_hash'))
    assert.isTrue(ALLOWED_COLUMNS.includes('source_hash'))
    const problems = auditAppendOnlyAudit([{ path: STUB, source: stubSource(ALLOWED_COLUMNS) }])
    assert.deepEqual(problems, [])
  })

  test('a sink mapping only non-PII keys passes', ({ assert }) => {
    const source = `const row = { tenant_id: e.tenantId, op: 'chat', outcome: e.outcome, model: e.model, principal_hash: hashAuditPrincipal(e.principal), tokens: e.tokensSettled }`
    const problems = auditAppendOnlyAudit([{ path: SINKS, source }])
    assert.deepEqual(problems, [])
  })

  test('a sink mapping a PII-stem key into a row is a violation', ({ assert }) => {
    const source = `const row = { tenant_id: e.tenantId, content: e.messageText }`
    const problems = auditAppendOnlyAudit([{ path: SINKS, source }])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /PII-stem key/)
  })

  test('a comment naming a PII stem in the sinks is not flagged', ({ assert }) => {
    const source = `// never persist prompt: or response: content, only *_hash and counts\nconst row = { tokens: e.tokens }`
    const problems = auditAppendOnlyAudit([{ path: SINKS, source }])
    assert.deepEqual(problems, [])
  })
})

/**
 * The half that was missing, and the reason this file was green while the guard
 * audited nothing for several waves.
 *
 * Everything above drives the pure auditor with a stub this file writes itself, so
 * all of it passes whether or not the runner can still find the real stub. It
 * could not: the runner named the pre-ordinal filename, `existsSync` went false,
 * and the stub half was skipped in silence. These tests ask the question the ones
 * above cannot -- does the guard still SEE its subject, and is the shape it sees
 * the shape that ships -- so a rename or an unreviewed column fails here rather
 * than being discovered years later by reading the script.
 */
test.group('architectural: the I5 guard can still find what it audits', () => {
  test('the real stubs directory yields exactly one create stub for the audit table', ({
    assert,
  }) => {
    const { createStubs, alterStubs } = discoverAuditStubs(REPO_ROOT)
    assert.lengthOf(
      createStubs,
      1,
      'the I5 guard found no create stub for ai_audit_logs in the real tree, so it is auditing no trigger and no column'
    )
    assert.isAbove(
      alterStubs.length,
      0,
      'the audit table has shipped alter stubs; finding none means the discovery stopped matching them'
    )
  })

  test('the columns that actually ship are exactly the reviewed allowlist', ({ assert }) => {
    // The check that would have caught the seven columns which reached the table
    // during the blind window. It reads the real stubs, so it fails on the commit
    // that adds a column rather than on the wave that finally looks.
    const { files } = discoverAuditStubs(REPO_ROOT)
    const problems = auditAppendOnlyAudit(files)
    assert.deepEqual(problems, [])
  })

  test('every sink still builds an annotated AiAuditRow literal', ({ assert }) => {
    // The anti-inert check on the structural rule. The `PII_KEY` line scan is a
    // weak third layer (it only sees the `stem:` form); what actually keeps a
    // value out of a row is the excess-property check on an ANNOTATED literal plus
    // the writer's field-by-field mapping into a closed column list. If the sinks
    // were ever rewritten to a different idiom, the rule below would be guarding
    // an idiom nothing uses, so this asserts the idiom is still there.
    const source = readFileSync(
      fileURLToPath(new URL('../../../src/gateway/audit_sinks.ts', import.meta.url)),
      'utf8'
    )
    const annotated = [...source.matchAll(/const\s+\w+\s*:\s*AiAuditRow\s*=\s*\{/g)].length
    assert.isAtLeast(
      annotated,
      6,
      'the audit sinks stopped building annotated AiAuditRow literals; the excess-property check that keeps a value-shaped key out of a row does not apply to a cast or a spread'
    )
    assert.deepEqual(auditSinkConstruction(source), [])
  })

  test('casting to AiAuditRow instead of annotating is a violation', ({ assert }) => {
    const problems = auditSinkConstruction(
      `const row = { tenantId: e.tenantId, prompt: e.text } as AiAuditRow`
    )
    assert.isAbove(problems.length, 0)
    assert.isTrue(problems.some((p: string) => /CAST to AiAuditRow/.test(p)))
  })

  test('spreading the event into a row is a violation', ({ assert }) => {
    // A spread is not excess-property checked, so it is the other way the type
    // stops being the guard.
    const problems = auditSinkConstruction(`const row: AiAuditRow = { ...event, op: 'chat' }`)
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /spreads 'event'/)
  })

  test('a create stub that nobody can find is a violation, never a skip', ({ assert }) => {
    const problems = auditDiscovery({ createStubs: [], sinks: true })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /no create stub/)
  })

  test('two create stubs for one table is a violation', ({ assert }) => {
    const problems = auditDiscovery({ createStubs: [STUB, 'other.stub'], sinks: true })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /exactly one/)
  })

  test('missing audit sinks is a violation, so the PII scan cannot silently not run', ({
    assert,
  }) => {
    const problems = auditDiscovery({ createStubs: [STUB], sinks: false })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /audit sinks were not found/)
  })

  test('a renamed create stub is still audited, because classification reads the source', ({
    assert,
  }) => {
    // The rename that blinded the guard must now be a non-event.
    const problems = auditAppendOnlyAudit([
      { path: 'stubs/migrations/9999_renamed_entirely.stub', source: stubSource(ALLOWED_COLUMNS) },
    ])
    assert.deepEqual(problems, [])
  })

  test('an alter stub that adds a column with a digit in its name is not invisible', ({
    assert,
  }) => {
    // The capture used to be `[a-z_]+`, which does not match `raw_prompt_v2` and,
    // because the whole match is anchored on `table.<method>('`, produced NO match
    // at all rather than a partial one. The column was then absent from both
    // directions of the check: not unreviewed, and not missing. A column literally
    // named for a PII stem shipped with the guard printing OK.
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS) },
      { path: ALTER, source: alterSource("table.text('raw_prompt_v2')") },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /raw_prompt_v2/)
  })

  test('a renameColumn is read as a drop and an add, not as the old name only', ({ assert }) => {
    // `table.renameColumn('reason', 'prompt')` used to record `reason` (allowlisted,
    // so the completeness loop stayed satisfied) and never `prompt`, so the audit
    // table could grow a column named for raw content with nothing to say about it.
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS) },
      { path: ALTER, source: alterSource("table.renameColumn('reason', 'prompt')") },
    ])
    assert.isAbove(problems.length, 0)
    assert.isTrue(
      problems.some((p: string) => /'prompt'/.test(p)),
      'the NEW name must be reported as unreviewed'
    )
    assert.isTrue(
      problems.some((p: string) => /'reason'/.test(p)),
      'the OLD name must be reported as missing, because the table no longer has it'
    )
  })

  test('a column dropped in an up() stops counting as present', ({ assert }) => {
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS) },
      { path: ALTER, source: alterSource("table.dropColumn('derivation')") },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /'derivation' is missing/)
  })

  test('an unrecognised builder method counts as a column needing review', ({ assert }) => {
    // Fail-closed on purpose. An allowlist of column methods goes quiet the day
    // Lucid grows one; this way the unknown call is a loud, cheap failure.
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS) },
      { path: ALTER, source: alterSource("table.tinyint('sneaky')") },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /'sneaky' is not in the reviewed/)
  })

  test('index and constraint builders are not columns', ({ assert }) => {
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS) },
      {
        path: ALTER,
        source: alterSource("table.dropIndex('ai_audit_logs_tenant_created_idx')"),
      },
    ])
    assert.deepEqual(problems, [])
  })

  test('a stub that merely QUOTES the audit table in a comment is not a create stub', ({
    assert,
  }) => {
    // This one failed the whole 63-guard gate on a correct tree: 0003 already says
    // "unlike ai_audit_logs" in prose, and quoting that name made a checkpoints
    // stub register as a second create stub for the audit table.
    const sibling = [
      `protected tableName = 'ai_audit_checkpoints'`,
      `async up() { this.schema.withSchema('backoffice').createTable(this.tableName, (table) => {`,
      `  table.uuid('id')`,
      `}) }`,
      `// Deliberately NOT append-only, unlike 'ai_audit_logs', whose rows are frozen.`,
    ].join('\n')
    assert.equal(classify(sibling), 'other')
  })

  test('raw DDL against the audit table is a violation, not an unread file', ({ assert }) => {
    // The create stub performs its own triggers through `defer(rawQuery(...))`, so
    // raw DDL here is house style rather than a hypothetical. A column added that
    // way is unreadable by every builder-based reader in this guard, so the honest
    // answer is to refuse it rather than to skip the file in silence.
    const raw = [
      `protected tableName = 'ai_audit_logs'`,
      `async up() {`,
      `  this.defer(async (db) => {`,
      `    await db.rawQuery('ALTER TABLE backoffice.ai_audit_logs ADD COLUMN prompt text')`,
      `  })`,
      `}`,
    ].join('\n')
    assert.equal(classify(raw), 'raw')
    const problems = auditDiscovery({
      createStubs: [STUB],
      sinks: true,
      rawStubs: ['0007_raw.stub'],
    })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /raw SQL/)
  })

  test('prose naming the up() half does not empty a stub of its columns', ({ assert }) => {
    // Both shipped alter stubs carry twenty lines of migration prose above `up()`.
    // Splitting on the phrase rather than the declaration handed back the fragment
    // BETWEEN two occurrences, which has no builder calls in it at all.
    const withProse =
      `// ADD COLUMN inside the async up() half is metadata-only on PG 11+.\n` +
      alterSource("table.text('sneaky_v2')")
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(ALLOWED_COLUMNS) },
      { path: ALTER, source: withProse },
    ])
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /sneaky_v2/)
  })

  test("an alter stub's down() does not contribute columns", ({ assert }) => {
    // `table.dropColumn('x')` matches the column regex as well as the call that
    // added it, so counting the down() half would report a column the table lacks.
    const alter = [
      `export default class extends BaseSchema {`,
      `  protected tableName = 'ai_audit_logs'`,
      `  async up() {`,
      `    this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {`,
      `      table.text('derivation').nullable()`,
      `    })`,
      `  }`,
      `  async down() {`,
      `    this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {`,
      `      table.dropColumn('derivation')`,
      `      table.dropColumn('smuggled_in_by_down')`,
      `    })`,
      `  }`,
      `}`,
    ].join('\n')
    const withoutDerivation = ALLOWED_COLUMNS.filter((c: string) => c !== 'derivation')
    const problems = auditAppendOnlyAudit([
      { path: STUB, source: stubSource(withoutDerivation) },
      { path: 'stubs/migrations/0006_alter.stub', source: alter },
    ])
    assert.deepEqual(problems, [])
  })
})
