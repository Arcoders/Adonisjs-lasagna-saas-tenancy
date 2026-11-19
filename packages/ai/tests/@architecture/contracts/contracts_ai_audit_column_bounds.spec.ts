import { test } from '@japa/runner'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import AiAuditReader from '../../../src/audit/ai_audit_reader.js'
import AiAuditWriter, {
  AI_AUDIT_COLUMN_BOUNDS,
  AI_AUDIT_STRING_COLUMNS,
  auditChecksum,
  boundAuditStrings,
} from '../../../src/audit/ai_audit_writer.js'
import { PgToolAuditSink } from '../../../src/audit/audit_sinks.js'
import { fakeAuditEnv, sampleAuditRow } from '../../helpers/fake_audit_db.js'

const STUBS = fileURLToPath(new URL('../../../stubs/migrations', import.meta.url))

/** The table every stub in `stubs/migrations/` declares, by file. */
function stubsForTable(table: string): { file: string; source: string }[] {
  const out: { file: string; source: string }[] = []
  for (const file of readdirSync(STUBS)) {
    if (!file.endsWith('.stub')) continue
    const source = readFileSync(join(STUBS, file), 'utf8')
    if (new RegExp(`tableName\\s*=\\s*'${table}'`).test(source)) out.push({ file, source })
  }
  return out
}

/**
 * `table.<kind>('name')` declarations, with the explicit length where one is given.
 *
 * Reads a CREATE body and an ALTER body identically, which is the whole correction the
 * adversarial review made: every column of `ai_audit_logs` since the first arrives by ALTER, so
 * a guard reading only the create stub is inert against exactly the recurrence it claims to
 * prevent. `dropColumn` is excluded by shape, since the `down()` halves name every column too.
 */
function declaredColumns(source: string): { name: string; kind: string; length: number | null }[] {
  const out: { name: string; kind: string; length: number | null }[] = []
  const pattern = /table\.(\w+)\(\s*'([^']+)'\s*(?:,\s*(\d+)\s*)?\)/g
  for (const hit of source.matchAll(pattern)) {
    const [, kind, name, length] = hit
    if (kind === 'dropColumn' || kind === 'unique' || kind === 'index' || kind === 'primary') {
      continue
    }
    out.push({
      name: name ?? '',
      kind: kind ?? '',
      length: length === undefined ? null : Number(length),
    })
  }
  return out
}

/** knex renders `string(name)` with no length as this. */
const KNEX_DEFAULT_STRING = 255

/**
 * The widths the MIGRATIONS declare, per column, read out of the stubs.
 *
 * Non-circular on purpose: handing the fake `AI_AUDIT_COLUMN_BOUNDS` would make it enforce
 * exactly what the code applies, so the end-to-end row would pass by construction.
 */
function widthsFromStubs(): Record<string, number> {
  const out: Record<string, number> = {}
  for (const stub of stubsForTable('ai_audit_logs')) {
    for (const column of declaredColumns(stub.source)) {
      if (column.kind !== 'string') continue
      out[column.name] = column.length ?? KNEX_DEFAULT_STRING
    }
  }
  return out
}

/**
 * A durable column's width and the bound applied before writing it are one fact.
 *
 * THE ANTI-RECURRENCE HALF IS A RED SPEC AND NOT A COMPILE ERROR, and the invariant says so in
 * those words: no type can read a migration. What the compiler does hold is the other half,
 * `AI_AUDIT_COLUMN_BOUNDS` being a `Record` over a closed column array and the field map being
 * keyed on `keyof AiAuditRow`, so a column with no bound, a bound with no column and a renamed
 * row field are each a compile error. Both directions were watched.
 *
 * WHY THE STUBS AND NOT THE CREATE STUB. `ai_audit_logs` is declared across THREE stubs: `0001`
 * creates it, `0004` adds `model_version` by ALTER, `0006` adds `derivation` by ALTER. A guard
 * reading the create stub alone would pass over `model_version` for ever, which is the newest
 * bounded column and therefore the likeliest to be forgotten. That is the review's correction
 * and it is what this spec is shaped around.
 */
test.group('contracts | every varchar audit column has a bound, and no bound exceeds it', () => {
  test('the stub set is the four the invariant names', ({ assert }) => {
    // Anti-inert, first: every assertion below passes over an empty stub list, and the regex
    // reading `tableName = '...'` is exactly the kind that silently matches nothing after a
    // reformat.
    const stubs = stubsForTable('ai_audit_logs')
    assert.deepEqual(
      stubs.map((stub) => stub.file).sort(),
      [
        '0001_create_ai_audit_logs_table.stub',
        '0004_add_ai_audit_v2_columns.stub',
        '0006_add_ai_audit_derivation_column.stub',
        '0010_add_ai_audit_hash_version.stub',
      ],
      'the stubs declaring ai_audit_logs moved; this spec and AI_AUDIT_STRING_COLUMNS both need re-reading'
    )
  })

  test('every string column declared in any stub carries a bound', ({ assert }) => {
    const declared = stubsForTable('ai_audit_logs').flatMap((stub) => declaredColumns(stub.source))
    const strings = declared.filter((column) => column.kind === 'string')
    assert.isAbove(strings.length, 0, 'no string column was read; the regex matched nothing')

    const unbounded = strings
      .map((column) => column.name)
      .filter((name) => !(AI_AUDIT_STRING_COLUMNS as readonly string[]).includes(name))
    assert.deepEqual(
      unbounded,
      [],
      `varchar column(s) with no row in AI_AUDIT_COLUMN_BOUNDS: ${unbounded.join(', ')}`
    )
  })

  test('no bound exceeds the width its migration declares', ({ assert }) => {
    const declared = stubsForTable('ai_audit_logs').flatMap((stub) => declaredColumns(stub.source))
    for (const column of AI_AUDIT_STRING_COLUMNS) {
      const found = declared.find((entry) => entry.name === column)
      assert.isDefined(found, `${column} is bounded here but declared by no stub`)
      assert.equal(
        found?.kind,
        'string',
        `${column} is bounded as a varchar but declared otherwise`
      )
      const width = found?.length ?? KNEX_DEFAULT_STRING
      assert.isAtMost(
        AI_AUDIT_COLUMN_BOUNDS[column],
        width,
        `${column}'s bound is above the ${width} its migration declares, so the write still fails`
      )
    }
  })

  test('derivation is text and is deliberately NOT bounded', ({ assert }) => {
    // The absence is checked rather than assumed. If a later migration narrows `derivation` to
    // a varchar, this row goes red and the bound has to be added, which is the only way an
    // absence stays correct.
    const declared = stubsForTable('ai_audit_logs').flatMap((stub) => declaredColumns(stub.source))
    const derivation = declared.find((entry) => entry.name === 'derivation')
    assert.isDefined(derivation)
    assert.equal(derivation?.kind, 'text', 'derivation stopped being unbounded text')
    assert.notInclude([...AI_AUDIT_STRING_COLUMNS] as string[], 'derivation')
  })

  test('a reason past its column is truncated and the chain still VERIFIES', async ({ assert }) => {
    // THE ROW THAT MATTERS MOST, because the obvious place to apply the bound is where the row
    // becomes columns, and that is wrong. `auditChecksum` hashes the ROW and `verify` recomputes
    // from the STORED row, so a bound applied after the hash makes every truncated row report as
    // a chain break: a long diagnostic string would turn a working deployment's audit verify red.
    const { deps } = fakeAuditEnv()
    const writer = new AiAuditWriter(deps)
    const long = 'x'.repeat(AI_AUDIT_COLUMN_BOUNDS.reason + 500)
    const entry = await writer.append(sampleAuditRow({ tenantId: 't1', reason: long }))

    assert.lengthOf(entry.reason ?? '', AI_AUDIT_COLUMN_BOUNDS.reason, 'the reason is bounded')
    // `not broken` rather than `intact`, and that is the honest assertion: this fixture writes no
    // checkpoint, so the deployment holds no anchor and the verdict is `unanchored`. What this
    // case is about is the INTERIOR walk, which returns `broken` whatever the anchors say.
    const verdict = await new AiAuditReader(deps).verifyChain('t1')
    assert.notEqual(
      verdict.verdict,
      'broken',
      `the chain must verify over the stored row: ${JSON.stringify(verdict)}`
    )
    // And the checksum is the one the TRUNCATED row produces, which is the property above
    // stated without reading `verify`.
    assert.equal(
      entry.checksum,
      auditChecksum(boundAuditStrings(sampleAuditRow({ tenantId: 't1', reason: long })), 1, null)
    )
  })

  test('finding 211 end to end: a long model-authored tool name leaves a row', async ({
    assert,
  }) => {
    // The defect as it was FILED, through the path it travelled. `PgToolAuditSink` maps
    // `toolName -> model`, a checksum-preserving reuse it documents at length, so a
    // model-authored name longer than the column reached `varchar(255)` untruncated, the insert
    // raised 22001, `#auditToolSafe` swallowed it by design, and a long-name probe left NO
    // audit row at all. The bound at the boundary is what makes the row survive, and that is
    // the whole of the guarantee: the name is truncated, not preserved.
    // The fake raises `22001` past the width the STUB declares, which is what makes this row a
    // witness rather than a sentence: without it the fake accepts any length and "a row landed"
    // is true with the bound removed. Measured: the first version of this row WAS inert, and
    // planting the bound out left it green while only the chain row reddened.
    const { deps } = fakeAuditEnv({ varcharWidths: widthsFromStubs() })
    const writer = new AiAuditWriter(deps)
    const sink = new PgToolAuditSink(writer)
    const probe = 'p'.repeat(AI_AUDIT_COLUMN_BOUNDS.model + 300)

    await sink.append({
      tenantId: 't1',
      principalHash: null,
      toolName: probe,
      mode: 'read',
      outcome: 'denied',
      reason: 'tool_unknown',
      round: 1,
      tokens: 0,
      occurredAt: new Date().toISOString(),
      latencyMs: 3,
    })

    // `not broken` rather than `intact`, and that is the honest assertion: this fixture writes no
    // checkpoint, so the deployment holds no anchor and the verdict is `unanchored`. What this
    // case is about is the INTERIOR walk, which returns `broken` whatever the anchors say.
    const verdict = await new AiAuditReader(deps).verifyChain('t1')
    assert.notEqual(verdict.verdict, 'broken', 'the row must land and the chain must verify')
    assert.equal(verdict.checked, 1, 'exactly one row, where before there were none')
  })

  test('a value inside its bound is handed through untouched, same object', ({ assert }) => {
    // Anti-inert for the bound itself: a function truncating everything passes the row above.
    const row = sampleAuditRow({ tenantId: 't1', reason: 'short enough' })
    assert.strictEqual(boundAuditStrings(row), row)
  })
})
