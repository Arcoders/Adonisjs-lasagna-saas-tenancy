import { test } from '@japa/runner'
import {
  PG_RETRYABLE_CONSTRAINTS,
  PG_SQLSTATE,
  parsePgError,
  retryOnConstraint,
} from '../../../../src/isolation/pg_error.js'
import {
  CHAIN_CONSTRAINT_COLUMNS,
  chainConstraintVerdict,
  refuseChainConstraintShape,
  type ChainConstraintRow,
} from '../../../../src/audit/chain_constraint.js'
import {
  checkChainConstraintShape,
  unreadableChainConstraintWarning,
} from '../../../../src/audit/unpublished/chain_constraint_read.js'

/**
 * WRM-09: the one parser for a PostgreSQL error, the retry predicate that cannot be asked an
 * undiscriminated question, and the boot check that reads the constraint's columns.
 *
 * WHY THE RETRY'S OWN SPEC IS HERE AND NOT BESIDE THE WRITER. The thing under test is not "does the
 * writer retry"; `worm_ledger_chain.spec.ts` covers the loop. It is that the question "is this a
 * unique violation" is not one sol's code can ask, which is a property of a SIGNATURE, and the four
 * verdicts are four different operator answers. The frozen writer's `isUniqueViolation` returned a
 * boolean, so three of those four collapsed into `false` and the one that matters, "the driver told
 * me nothing about which constraint", looked exactly like "it was not mine".
 */

const pgError = (code: string, constraint?: string): unknown =>
  constraint === undefined ? { code } : { code, constraint }

const CHAIN = PG_RETRYABLE_CONSTRAINTS.wormLedgerChainSeq

test.group('WRM-09, an error is parsed before a SQLSTATE is read', () => {
  test('a driver error parses to its SQLSTATE and its constraint', ({ assert }) => {
    assert.deepEqual(parsePgError(pgError(PG_SQLSTATE.uniqueViolation, CHAIN)), {
      kind: 'pg',
      sqlstate: '23505',
      constraint: CHAIN,
    })
  })

  test('a driver error with no constraint OMITS the key rather than carrying undefined', ({
    assert,
  }) => {
    // `exactOptionalPropertyTypes` is cited on this field and only this field, and this is what it
    // buys: "the driver reported no constraint" cannot be spelled two ways, so a caller comparing
    // `parsed.constraint === undefined` is asking one question and not two.
    const parsed = parsePgError(pgError(PG_SQLSTATE.uniqueViolation))
    assert.deepEqual(parsed, { kind: 'pg', sqlstate: '23505' })
    assert.notProperty(parsed, 'constraint')
  })

  test('anything that is not a PostgreSQL error answers `not-pg`, with no sqlstate to read', ({
    assert,
  }) => {
    // The `not-pg` member having NO `sqlstate` property is the mechanism: a caller cannot reach a
    // SQLSTATE comparison without having discriminated, which a cast would have let it skip.
    for (const value of [null, undefined, 'a string', 7, new Error('plain'), {}, { code: 7 }]) {
      assert.deepEqual(parsePgError(value), { kind: 'not-pg' }, `${String(value)} parsed as pg`)
    }
  })

  test('a code that is not SQLSTATE-shaped is not a SQLSTATE, which is what keeps Node out', ({
    assert,
  }) => {
    // Node puts a `code` on almost every error it throws, and `ERR_MODULE_NOT_FOUND` or
    // `ECONNREFUSED` under `parsed.sqlstate` would make every one of them a database error with a
    // code sol could compare. Five characters of digits and upper-case letters is the engine's own
    // shape, and `ECONN` is five characters of upper-case letters, so the check is not a length one.
    assert.equal(parsePgError({ code: 'ERR_MODULE_NOT_FOUND' }).kind, 'not-pg')
    assert.equal(parsePgError({ code: 'ECONNREFUSED' }).kind, 'not-pg')
    assert.equal(parsePgError({ code: 'ECONN' }).kind, 'pg')
    // THE LAST LINE IS A LIMIT AND NOT AN ENDORSEMENT, recorded where a reader meets it: `ECONN` is
    // not a code any driver sends and is not a SQLSTATE either, and a shape test cannot tell the two
    // apart. What stops it mattering is that the shape only decides whether a COMPARISON against a
    // member of PG_SQLSTATE can be made, and no member of that vocabulary is `ECONN`.
    assert.notInclude(Object.values(PG_SQLSTATE), 'ECONN')
  })
})

test.group('WRM-09, the retry cannot be asked an undiscriminated question', () => {
  test('my own constraint colliding is the only thing retried', ({ assert }) => {
    assert.deepEqual(retryOnConstraint(pgError('23505', CHAIN), CHAIN), { kind: 'retry' })
  })

  test('another constraint, another SQLSTATE and a non-pg error each surface, by reason', ({
    assert,
  }) => {
    // Four verdicts and not a boolean, because an operator repairs them differently and because the
    // frozen predicate answered `false` to the last three without distinguishing them.
    assert.deepEqual(retryOnConstraint(pgError('23505', 'worm_ledger_pkey'), CHAIN), {
      kind: 'surface',
      why: 'other-constraint',
    })
    assert.deepEqual(retryOnConstraint(pgError('23503', CHAIN), CHAIN), {
      kind: 'surface',
      why: 'other-sqlstate',
    })
    assert.deepEqual(retryOnConstraint(new Error('db down'), CHAIN), {
      kind: 'surface',
      why: 'not-pg',
    })
  })

  test('a 23505 with NO constraint has its own reason, which is the regression to watch', ({
    assert,
  }) => {
    // The one arm that could regress in silence. WRM-09's block says the driver populating
    // `constraint` is "the ledger row's claim, not an observation made here", so if a driver upgrade
    // stopped populating it, every append under contention would stop retrying and start failing.
    // Folded into `other-constraint` there would be nothing to emit on; as its own member the writer
    // emits `guard.worm_retry_unattributed` and an operator sees a count rise.
    assert.deepEqual(retryOnConstraint(pgError('23505'), CHAIN), {
      kind: 'surface',
      why: 'no-constraint',
    })
  })

  test('the frozen predicate would have retried three of these four, which is the whole point', ({
    assert,
  }) => {
    // `isUniqueViolation = (error as { code?: string } | null)?.code === '23505'` answered TRUE for
    // the chain collision, for another constraint's collision and for a 23505 with no constraint
    // reported, so two of the three were retried three times against an append-only chain. This is
    // that predicate written out, held against the one that replaced it, so the difference is a
    // measurement in the suite rather than a sentence in a docblock.
    const frozen = (error: unknown): boolean =>
      (error as { code?: string } | null)?.code === '23505'
    const cases: readonly unknown[] = [
      pgError('23505', CHAIN),
      pgError('23505', 'worm_ledger_pkey'),
      pgError('23505'),
    ]
    assert.deepEqual(
      cases.map(frozen),
      [true, true, true],
      'the frozen predicate retried all three'
    )
    assert.deepEqual(
      cases.map((c) => retryOnConstraint(c, CHAIN).kind),
      ['retry', 'surface', 'surface'],
      'and this one retries the one that is mine'
    )
  })
})

test.group('WRM-09 and WRM-10, the boot check reads the columns and not the name', () => {
  const row = (over: Partial<ChainConstraintRow> = {}): ChainConstraintRow => ({
    name: CHAIN,
    contype: 'u',
    columns: ['chain_key', 'seq'],
    ...over,
  })

  test('a unique constraint over the chain columns under the expected name is ok', ({ assert }) => {
    assert.deepEqual(chainConstraintVerdict([row()]), { kind: 'ok', name: CHAIN })
  })

  test('the columns in the other order are the same key, so the comparison is order-insensitive', ({
    assert,
  }) => {
    // `UNIQUE (seq, chain_key)` refuses the same duplicates; what the order changes is which index
    // prefix the tail read can use, which is a performance fact and not an integrity one. Refusing
    // on it would fail a boot over something this check cannot claim to be about.
    assert.equal(chainConstraintVerdict([row({ columns: ['seq', 'chain_key'] })]).kind, 'ok')
  })

  test('no constraint under that name is `absent`, and it names what it did find', ({ assert }) => {
    const verdict = chainConstraintVerdict([row({ name: 'worm_ledger_tenant_seq_uq' })])
    assert.equal(verdict.kind, 'absent')
    assert.deepEqual(verdict.kind === 'absent' ? verdict.sawNames : [], [
      'worm_ledger_tenant_seq_uq',
    ])
  })

  test('THE RENAMED OLD CONSTRAINT IS CAUGHT BY ITS COLUMNS, which is why the name is not enough', ({
    assert,
  }) => {
    // The host this check is really for, and the cross-tenant review's correction of 2026-09-16. A
    // name-only check passes a table whose old `UNIQUE (tenant_id, seq)` was renamed to the expected
    // name, and that table's chain uniqueness is still keyed on a NULLABLE column: two rows with no
    // tenant both take seq 1 and the engine admits both.
    const verdict = chainConstraintVerdict([row({ columns: ['tenant_id', 'seq'] })])
    assert.equal(verdict.kind, 'wrong-columns')
    assert.deepEqual(verdict.kind === 'wrong-columns' ? verdict.columns : [], ['tenant_id', 'seq'])
  })

  test('the right name on something that is not a unique constraint is its own verdict', ({
    assert,
  }) => {
    assert.deepEqual(chainConstraintVerdict([row({ contype: 'p' })]), {
      kind: 'not-unique',
      contype: 'p',
    })
  })

  test('each failing verdict refuses with a sentence naming what it looked for and found', ({
    assert,
  }) => {
    // The refusal is the product here: an operator handed "the constraint check failed" has to go and
    // read the catalog themselves, which is the state this check exists to spare them. So every
    // message is asserted to carry the expected name, the expected columns and the found state.
    const thrown: string[] = []
    const throwing = (message: string): never => {
      thrown.push(message)
      throw new Error(message)
    }
    for (const verdict of [
      chainConstraintVerdict([]),
      chainConstraintVerdict([row({ contype: 'p' })]),
      chainConstraintVerdict([row({ columns: ['tenant_id', 'seq'] })]),
    ]) {
      assert.throws(() => refuseChainConstraintShape(verdict, 'worm_ledger', throwing))
    }
    assert.lengthOf(thrown, 3)
    for (const message of thrown) assert.include(message, CHAIN)
    assert.include(thrown[1]!, '"p"')
    assert.include(thrown[2]!, CHAIN_CONSTRAINT_COLUMNS.join(', '))
    assert.include(thrown[2]!, 'tenant_id, seq')
  })

  test('an ok verdict refuses nothing, which is the null arm', ({ assert }) => {
    let called = 0
    refuseChainConstraintShape(chainConstraintVerdict([row()]), 'worm_ledger', ((m: string) => {
      called++
      throw new Error(m)
    }) as (message: string) => never)
    assert.equal(called, 0)
  })
})

/**
 * A catalog that answers the read's two queries, so the four outcomes have witnesses with no
 * database. The check that could only be exercised against a real PostgreSQL would have had none in
 * this tree, which is what the honesty bound records about WRM-05's and WRM-09's mutant pairs.
 */
class FakeCatalog {
  constructor(
    private readonly options: {
      readonly tableExists?: boolean
      readonly rows?: readonly Record<string, unknown>[]
      readonly throwOn?: 'exists' | 'constraints'
    } = {}
  ) {}

  async rawQuery(sql: string): Promise<unknown> {
    const isExists = sql.includes('relkind')
    if (this.options.throwOn === (isExists ? 'exists' : 'constraints')) {
      throw new Error('terminating connection due to administrator command')
    }
    if (isExists) return { rows: (this.options.tableExists ?? true) ? [{ 1: 1 }] : [] }
    return { rows: this.options.rows ?? [] }
  }
}

test.group('WRM-09, the boot check reports what it managed to do', () => {
  const catalogRow = (over: Record<string, unknown> = {}) => ({
    name: CHAIN,
    contype: 'u',
    columns: ['chain_key', 'seq'],
    ...over,
  })

  test('a correct table answers `checked`', async ({ assert }) => {
    const outcome = await checkChainConstraintShape(new FakeCatalog({ rows: [catalogRow()] }), 'bo')
    assert.deepEqual(outcome, { kind: 'checked' })
  })

  test('a table that does not exist answers `no-table` and refuses nothing', async ({ assert }) => {
    // A host that has not run the migration has no chain to protect, and refusing here would make
    // sol unbootable on a fresh install BEFORE its own migrations ran, which is the order every host
    // does it in.
    const outcome = await checkChainConstraintShape(new FakeCatalog({ tableExists: false }), 'bo')
    assert.deepEqual(outcome, { kind: 'no-table' })
  })

  test("a read that fails answers `unreadable` with the driver's own words, and does not throw", async ({
    assert,
  }) => {
    // The posture decision: "I could not ask the catalog" is none of the three states this check
    // refuses on, so refusing would name a constraint over a database that did not answer. It is
    // also not a pass, which is what the warning's own sentence is for.
    const outcome = await checkChainConstraintShape(
      new FakeCatalog({ throwOn: 'constraints' }),
      'bo'
    )
    assert.equal(outcome.kind, 'unreadable')
    assert.include(
      unreadableChainConstraintWarning(outcome.kind === 'unreadable' ? outcome.why : '', 'bo'),
      'administrator command'
    )
  })

  test('a failure on the FIRST query is unreadable too, not a missing table', async ({
    assert,
  }) => {
    // The two are a sentence apart and mean opposite things: a table that is absent is a host that
    // has not migrated, and a query that threw is a database that did not answer. Reading the first
    // query's failure as "no table" would turn an unreachable database into a silent pass, which is
    // the exact fold this outcome type exists to prevent.
    const outcome = await checkChainConstraintShape(new FakeCatalog({ throwOn: 'exists' }), 'bo')
    assert.equal(outcome.kind, 'unreadable')
  })

  test('a wrong-shaped constraint throws out of the read, naming the table', async ({ assert }) => {
    await assert.rejects(
      () =>
        checkChainConstraintShape(
          new FakeCatalog({ rows: [catalogRow({ columns: ['tenant_id', 'seq'] })] }),
          'bo'
        ),
      /bo\.worm_ledger/
    )
  })

  test('a constraint whose columns the catalog did not resolve is not read as the right ones', async ({
    assert,
  }) => {
    // `conkey` is attribute NUMBERS, so the column names come from a join, and a join that returned
    // nothing hands this code a null. Reading that as an empty list and comparing it against the two
    // expected columns is what makes it a `wrong-columns` refusal rather than a pass: the one answer
    // it must not produce is `ok`.
    await assert.rejects(
      () =>
        checkChainConstraintShape(new FakeCatalog({ rows: [catalogRow({ columns: null })] }), 'bo'),
      /over \(\) rather than/
    )
  })
})
