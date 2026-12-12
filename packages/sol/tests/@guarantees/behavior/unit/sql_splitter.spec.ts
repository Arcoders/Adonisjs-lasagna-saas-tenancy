import { test } from '@japa/runner'
import {
  splitSqlStatements,
  splitSqlStatementsTagged,
  type SqlToken,
} from '../../../../src/isolation/sql_splitter.js'

/**
 * The two published splitters of `/isolation`, which had ZERO covered lines until this spec and
 * whose golden has pinned both functions and `SqlToken` since the carry.
 *
 * WHAT IS UNDER TEST IS NOT "DOES IT SPLIT". It is that a semicolon which is not a statement
 * terminator never becomes one. Every statement this module is pointed at is a restore: the one
 * measured consumer of `splitSqlStatementsTagged` is the backup satellite's import service, which
 * feeds the tokens straight to the server. So a wrong split does not produce a parse error and
 * stop. It produces a PREFIX that is valid SQL on its own, and the server runs it. A
 * `CREATE POLICY ... USING (tenant_id = current_setting(...))` cut at the semicolon inside its own
 * body is the shape that matters here, because the half that executes is a policy, just not the one
 * the dump described.
 *
 * So each group below names one construct in which a semicolon must be inert, and asserts the
 * COUNT of statements rather than their text wherever the count is the whole guarantee. The five
 * constructs are the five states of the machine, which is why the list is closed: `single_quote`,
 * `line_comment`, `block_comment`, `dollar_quote`, and the psql meta-command line that belongs to
 * no state at all.
 *
 * WHAT THIS SPEC DELIBERATELY DOES NOT ASSERT is the behaviour of a backslash-escaped quote inside
 * an `E'...'` string. That is a real gap and it was MEASURED rather than reasoned about:
 * `INSERT INTO t VALUES (E'a\';b');` comes back as TWO statements, `INSERT INTO t VALUES (E'a\'`
 * and `b');`, because the machine leaves the quoted state at the escaped quote. Both halves are
 * plausible SQL fragments rather than parse errors, which is the shape described above. The gap is
 * exactly that narrow: a backslash with no quote after it is handled, and a doubled quote inside an
 * `E` string is handled, so only the backslash escape is wrong. It is recorded for the user instead
 * of blessed here, because writing an assertion that reproduces today's answer would be the inert
 * witness this repository punishes: it would go green on the defect and red on the repair.
 */

const sqlTexts = (tokens: SqlToken[]): string[] =>
  tokens.flatMap((t) => (t.kind === 'sql' ? [t.text] : []))

const copies = (tokens: SqlToken[]): Extract<SqlToken, { kind: 'copy' }>[] =>
  tokens.flatMap((t) => (t.kind === 'copy' ? [t] : []))

test.group('splitSqlStatements, a semicolon inside a quoted string is not a terminator', () => {
  test('a semicolon inside a single-quoted literal leaves one statement', ({ assert }) => {
    const out = splitSqlStatements("INSERT INTO t VALUES ('a;b');")
    assert.deepEqual(out, ["INSERT INTO t VALUES ('a;b')"])
  })

  test('a doubled quote does not close the literal, so the semicolon after it stays inert', ({
    assert,
  }) => {
    // `''` is the standard-conforming escape and the only one pg_dump emits with
    // `standard_conforming_strings = on`.
    //
    // WHAT THIS CASE HOLDS AND WHAT IT DOES NOT, measured by a plant rather than argued. It holds
    // the guarantee: the semicolon between the escape and the closing quote is inert. It does NOT
    // hold the dedicated `''` fast path in the machine, and the first version of this comment
    // claimed it did. Disabling that branch leaves this case and all twenty others green, because
    // reading `''` as close-then-open PRESERVES the parity: the machine leaves the literal and
    // re-enters it having consumed the same two characters, so no input distinguishes the two
    // readings in the output. The branch is therefore either redundant or guarding an input nobody
    // has constructed, which is recorded rather than repaired here because this is a carried body.
    //
    // What the case is really watching is the entry into the quoted state at all: the plant that
    // removes it takes this assertion red along with two others.
    const out = splitSqlStatements("INSERT INTO t VALUES ('it''s; fine');")
    assert.deepEqual(out, ["INSERT INTO t VALUES ('it''s; fine')"])
  })

  test('an unterminated literal is carried out whole rather than split at its semicolons', ({
    assert,
  }) => {
    // A truncated dump is the one input where the machine cannot be right, so what it must not do
    // is guess: everything after the opening quote stays in one piece and the caller gets one
    // statement that will fail loudly at the server instead of two that will not.
    const out = splitSqlStatements("SELECT 'a; b")
    assert.lengthOf(out, 1)
  })
})

test.group('splitSqlStatements, a semicolon inside a comment is not a terminator', () => {
  test('a line comment holds its semicolons until the newline', ({ assert }) => {
    const out = splitSqlStatements('SELECT 1; -- a; b\nSELECT 2;')
    assert.lengthOf(out, 2)
    assert.equal(out[0], 'SELECT 1')
    // The comment rides on the statement that FOLLOWS it, which is correct for the server and is
    // asserted so that a later reader does not mistake the leading `--` for a stray token.
    assert.equal(out[1], '-- a; b\nSELECT 2')
  })

  test('a block comment holds its semicolons until the closing delimiter', ({ assert }) => {
    const out = splitSqlStatements('SELECT 1; /* a; b */ SELECT 2;')
    assert.lengthOf(out, 2)
    assert.equal(out[1], '/* a; b */ SELECT 2')
  })

  test('an unclosed block comment swallows the rest rather than splitting it', ({ assert }) => {
    const out = splitSqlStatements('SELECT 1; /* a; b')
    assert.lengthOf(out, 2)
  })
})

test.group(
  'splitSqlStatements, a dollar-quoted body is one statement however many semicolons it carries',
  () => {
    test('a function body with three semicolons is a single statement', ({ assert }) => {
      // This is the case the module exists for. Every `CREATE FUNCTION`, every `DO` block and every
      // trigger function in a dump carries semicolons inside `$$`, so a machine that misses this
      // state does not fail on an exotic input: it fails on the ordinary one.
      const sql = [
        'CREATE FUNCTION f() RETURNS void AS $$',
        'BEGIN',
        '  PERFORM 1;',
        '  PERFORM 2;',
        'END;',
        '$$ LANGUAGE plpgsql;',
      ].join('\n')
      const out = splitSqlStatements(sql)
      assert.lengthOf(out, 1)
      assert.include(out[0]!, 'LANGUAGE plpgsql')
    })

    test('a TAGGED dollar quote is closed by its own tag and not by a bare pair', ({ assert }) => {
      // `$body$ ... $$ ... $body$` is the input that tells a tag-aware machine from one that scans
      // for the next `$$`. The latter would close at the inner pair, emit a prefix, and leave the
      // remainder of the body to be parsed as statements.
      const sql = "CREATE FUNCTION f() RETURNS text AS $body$ SELECT '$$'; $body$ LANGUAGE sql;"
      const out = splitSqlStatements(sql)
      assert.lengthOf(out, 1)
      assert.include(out[0]!, 'LANGUAGE sql')
    })

    test('a lone dollar sign that opens no tag is ordinary text', ({ assert }) => {
      // The tag match is anchored and requires the closing `$`, so `$1` is a parameter placeholder
      // and not the start of a quote. Treating it as one would swallow every statement after it.
      const out = splitSqlStatements('SELECT $1; SELECT 2;')
      assert.lengthOf(out, 2)
    })
  }
)

test.group('splitSqlStatements, a psql meta-command line belongs to no statement', () => {
  test('a meta-command at the start of input is dropped and does not prefix the next statement', ({
    assert,
  }) => {
    const out = splitSqlStatements('\\connect mydb\nSELECT 1;')
    assert.deepEqual(out, ['SELECT 1'])
  })

  test('a meta-command between statements is dropped from both sides', ({ assert }) => {
    const out = splitSqlStatements('SELECT 1;\n\\connect other\nSELECT 2;')
    assert.lengthOf(out, 2)
    assert.notInclude(out[1]!, 'connect')
  })

  test('a backslash that is not at the start of a line is kept as text', ({ assert }) => {
    // The line-start condition is the whole rule: a backslash inside a statement is data, and
    // dropping to the end of the line there would silently truncate it.
    const out = splitSqlStatements('SELECT a\\b;')
    assert.deepEqual(out, ['SELECT a\\b'])
  })
})

test.group('splitSqlStatements, an empty statement is not a statement', () => {
  test('a run of bare semicolons yields nothing at all', ({ assert }) => {
    assert.deepEqual(splitSqlStatements(';;;\n;'), [])
  })

  test('whitespace and newlines alone yield nothing', ({ assert }) => {
    assert.deepEqual(splitSqlStatements('  \n\n  '), [])
  })

  test('a trailing statement with no terminator is still emitted', ({ assert }) => {
    // pg_dump terminates everything, but the frozen consumer also feeds hand-written fragments,
    // and dropping the tail would lose the last statement with no error anywhere.
    assert.deepEqual(splitSqlStatements('SELECT 1'), ['SELECT 1'])
  })
})

test.group('splitSqlStatementsTagged, a COPY row is data and never a statement', () => {
  const DUMP = [
    'SELECT 0;',
    'COPY public.t (a, b) FROM stdin;',
    '1\tx;y',
    '2\tz',
    '\\.',
    'SELECT 1;',
  ].join('\n')

  test('a COPY block becomes exactly one token carrying its header and its rows', ({ assert }) => {
    const found = copies(splitSqlStatementsTagged(DUMP))
    assert.lengthOf(found, 1)
    assert.equal(found[0]!.header, 'COPY public.t (a, b) FROM stdin')
    assert.deepEqual(found[0]!.rows, ['1\tx;y', '2\tz'])
  })

  test('a semicolon inside a COPY row does not become a statement', ({ assert }) => {
    // This is the guarantee the tagged splitter adds over the plain one. The data section of a dump
    // is arbitrary text, so any row may contain a semicolon, a quote or a `--`. Handing those rows
    // to the statement machine turns one tenant's data into executable SQL, which is why the rows
    // leave here as a `copy` token and never as `sql`.
    const texts = sqlTexts(splitSqlStatementsTagged(DUMP))
    assert.deepEqual(texts, ['SELECT 0', 'SELECT 1'])
    for (const text of texts) assert.notInclude(text, 'x;y')
  })

  test('the terminator is consumed and is not one of the rows', ({ assert }) => {
    const found = copies(splitSqlStatementsTagged(DUMP))
    assert.notInclude(found[0]!.rows, '\\.')
  })

  test('SQL before a COPY block is emitted BEFORE it, not flushed at the end', ({ assert }) => {
    // Order is the half of this that a count cannot see. The buffered statements are flushed when
    // the COPY header is met, and without that flush the whole dump's SQL would arrive after every
    // COPY token, so a restore would load rows into tables its own DDL had not created yet.
    const kinds = splitSqlStatementsTagged(DUMP).map((t) => t.kind)
    assert.deepEqual(kinds, ['sql', 'copy', 'sql'])
  })

  test('a COPY block that runs to the end of input still closes', ({ assert }) => {
    const found = copies(splitSqlStatementsTagged('COPY t FROM stdin;\n1\n2'))
    assert.lengthOf(found, 1)
    assert.deepEqual(found[0]!.rows, ['1', '2'])
  })

  test('a dump with no COPY block is split exactly as the plain splitter splits it', ({
    assert,
  }) => {
    // The two functions must not disagree, because the caller picks one by whether it needs the
    // data section and not by what the SQL looks like.
    const sql = "SELECT 'a;b'; -- c; d\nSELECT 2;"
    assert.deepEqual(sqlTexts(splitSqlStatementsTagged(sql)), splitSqlStatements(sql))
  })
})
