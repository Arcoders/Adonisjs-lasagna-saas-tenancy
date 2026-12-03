import { test } from '@japa/runner'
import {
  IMMUTABILITY_TRIGGER_ROLES,
  REQUIRED_TRIGGER_LEVEL,
  TRIGGER_ENABLEMENTS,
  TRIGGER_OBSERVATION_KINDS,
  parseTriggerEnablement,
  parseTriggerType,
  readImmutabilityTriggers,
  type ImmutabilityTriggerMatrix,
  type ImmutabilityTriggerRole,
  type TriggerCatalogReader,
  type TriggerObservation,
} from '../../../../src/audit/immutability_triggers.js'
import { IMMUTABLE_TABLES } from '../../../../src/audit/immutable_tables.js'
import {
  digestDisagreements,
  matrixVerdicts,
  triggerSlotVerdict,
} from '../../../../src/audit/unpublished/immutability_trigger_verdict.js'

/**
 * WRM-05's reader, its two boundary parsers and the verdict its doctor line gives.
 *
 * WHAT THIS FILE CANNOT WITNESS AND WHAT DOES, said here because the split is the whole honesty of
 * this invariant's verification. The projection itself, the parameter binding and the bitmask decoded
 * against the engine's own numbers are measured in
 * `design/sol-build/_evidence/wave8-2026-12-01/RESULT-w5.txt`, sixteen claims against PostgreSQL
 * 17.3, because a fake has no catalog: a column aliased wrongly, a binding order the driver reads
 * differently or a wrong bit in the decoder would pass every assertion below. That is the lesson w3
 * paid for in this same wave, where `RETURN QUERY` compared `char(64)` against `text` and three
 * appends that could not write a row on any host read green over 980 tests. What THIS file witnesses
 * is the half the engine cannot reach: the totality of the two parsers over values no real catalog
 * produces, the matrix's shape when the read fails, and the verdict a consumer gives, which is the
 * sentence WRM-05 deliberately does not write.
 *
 * THE FAKE'S ROWS CARRY THE COLUMN ALIASES AND THAT IS WHY THE CHOKE SCAN EXCLUDES THIS TREE.
 * `tgenabled`, `tgtype` and `tgqual` are the projection's own aliases, so every fake below names
 * them, and `check-no-trigger-catalog-query-outside-reader.mjs` is scoped to `src` for exactly that
 * reason: a rule over the tests would redden its own witnesses.
 */

/** A fake catalog whose two queries answer from lists, so a spec can hand the reader any state. */
function fakeCatalog(options: {
  relations?: readonly string[]
  triggers?: ReadonlyArray<Record<string, unknown>>
  throws?: Error
}): TriggerCatalogReader {
  return {
    async rawQuery(sql: string, bindings: readonly unknown[] = []) {
      if (options.throws !== undefined) throw options.throws
      // THE BINDINGS ARE ASSERTED RATHER THAN IGNORED, because the one defect a fake can still catch
      // is a query whose placeholder count has drifted from its argument list, which on a real driver
      // is a runtime error and here would be silence.
      const placeholders = (sql.match(/\?/g) ?? []).length
      if (placeholders !== bindings.length) {
        throw new Error(
          `the reader passed ${bindings.length} binding(s) for ${placeholders} placeholder(s)`
        )
      }
      if (sql.includes('relkind')) {
        return { rows: (options.relations ?? []).map((relation) => ({ relation })) }
      }
      return { rows: options.triggers ?? [] }
    },
  }
}

/** One catalog row for a trigger in the shape the stubs create, which is `tgtype` 19, 11 or 34. */
function triggerRow(
  relation: string,
  role: ImmutabilityTriggerRole,
  overrides: Record<string, unknown> = {}
): Record<string, unknown> {
  const tgtype = { update: 19, delete: 11, truncate: 34 }[role]
  return {
    relation,
    tgenabled: 'O',
    tgtype,
    conditional: false,
    body_digest: 'd41d8cd98f00b204e9800998ecf8427e',
    ...overrides,
  }
}

const everySlot = (matrix: ImmutabilityTriggerMatrix): TriggerObservation[] =>
  IMMUTABLE_TABLES.flatMap((table) => IMMUTABILITY_TRIGGER_ROLES.map((role) => matrix[table][role]))

test.group('WRM-05 the enablement parser is total', () => {
  test('every member of the published array parses as known', ({ assert }) => {
    for (const member of TRIGGER_ENABLEMENTS) {
      assert.deepEqual(parseTriggerEnablement(member), { kind: 'known', value: member })
    }
  })

  test('a letter the engine does not use is unknown and carries its raw value', ({ assert }) => {
    assert.deepEqual(parseTriggerEnablement('X'), { kind: 'unknown', raw: 'X' })
  })

  test('a lower-case member is unknown, because the catalog stores upper case', ({ assert }) => {
    assert.deepEqual(parseTriggerEnablement('o'), { kind: 'unknown', raw: 'o' })
  })

  test('a non-string is unknown rather than coerced', ({ assert }) => {
    // THIS IS THE CASE THE SIGNATURE EXISTS FOR, and it is WRM-08's format parser's lesson one
    // boundary over: a parser taking `string` would have had the caller coerce, and `String(...)` of
    // a great many things is a string, some of which are members of this vocabulary.
    for (const raw of [undefined, null, 0, {}, ['O'], true]) {
      assert.equal(parseTriggerEnablement(raw).kind, 'unknown')
    }
  })
})

test.group('WRM-05 the tgtype parser is total', () => {
  test('the three bitmasks the stubs produce decode to their own command', ({ assert }) => {
    // 19, 11 and 34 are OBSERVED values and not derived here [W4-03]: ROW=1, BEFORE=2, DELETE=8,
    // UPDATE=16, TRUNCATE=32.
    assert.deepEqual(parseTriggerType(19), {
      kind: 'known',
      timing: 'before',
      level: 'row',
      firesOn: ['update'],
    })
    assert.deepEqual(parseTriggerType(11), {
      kind: 'known',
      timing: 'before',
      level: 'row',
      firesOn: ['delete'],
    })
    assert.deepEqual(parseTriggerType(34), {
      kind: 'known',
      timing: 'before',
      level: 'statement',
      firesOn: ['truncate'],
    })
  })

  test('a trigger firing on two commands decodes to both', ({ assert }) => {
    // BEFORE UPDATE OR DELETE FOR EACH ROW: 1 | 2 | 8 | 16.
    const parsed = parseTriggerType(27)
    assert.equal(parsed.kind, 'known')
    assert.deepEqual(parsed.kind === 'known' ? [...parsed.firesOn].sort() : [], [
      'delete',
      'update',
    ])
  })

  test('an AFTER trigger and an INSTEAD OF trigger are distinguished from BEFORE', ({ assert }) => {
    const after = parseTriggerType(1 | 16)
    const instead = parseTriggerType(1 | 64 | 16)
    assert.equal(after.kind === 'known' ? after.timing : 'unparsed', 'after')
    assert.equal(instead.kind === 'known' ? instead.timing : 'unparsed', 'instead-of')
  })

  test('a trigger firing only on INSERT fires on none of sol three roles', ({ assert }) => {
    // 1 | 2 | 4. The reader files this trigger in no slot at all, which is what keeps a guard against
    // an append from being read as the guard against a truncate [W5-13].
    const parsed = parseTriggerType(7)
    assert.deepEqual(parsed.kind === 'known' ? parsed.firesOn : ['unparsed'], [])
  })

  test('a value that is not a non-negative integer is unknown', ({ assert }) => {
    // THE ARITHMETIC IS WHY THIS ARM EXISTS. `Number(undefined)` is `NaN` and `NaN & 1` is `0`, so a
    // parser that masked whatever it was given would report an AFTER statement trigger that fires on
    // nothing, which is a well-formed answer about a value it never read.
    for (const raw of [undefined, null, 'nineteen', 19.5, -1, {}, Number.NaN]) {
      assert.equal(parseTriggerType(raw).kind, 'unknown')
    }
  })

  test('a numeric string decodes, because a driver may hand int2 back as text', ({ assert }) => {
    assert.deepEqual(parseTriggerType('19'), {
      kind: 'known',
      timing: 'before',
      level: 'row',
      firesOn: ['update'],
    })
  })
})

test.group('WRM-05 the matrix is total in every failure mode', () => {
  test('a read that throws fills every slot with unreadable and the reason', async ({ assert }) => {
    const matrix = await readImmutabilityTriggers(
      fakeCatalog({ throws: new Error('terminating connection due to administrator command') }),
      'backoffice'
    )
    const slots = everySlot(matrix)
    assert.lengthOf(slots, IMMUTABLE_TABLES.length * IMMUTABILITY_TRIGGER_ROLES.length)
    for (const slot of slots) {
      assert.equal(slot.kind, 'unreadable')
      assert.equal(
        slot.kind === 'unreadable' ? slot.why : '',
        'terminating connection due to administrator command'
      )
    }
  })

  test('a relation that is absent is no-such-relation and not no-such-trigger', async ({
    assert,
  }) => {
    // THE TWO ABSENCES ARE TWO REPAIRS, which is why there is a fourth member WRM-05 does not write:
    // `migration:run` against `sol:audit:harden`. Folded into one value a consumer has to go and
    // look, which is the shape this whole document is about.
    const matrix = await readImmutabilityTriggers(
      fakeCatalog({ relations: [IMMUTABLE_TABLES[1]] }),
      'backoffice'
    )
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      assert.equal(matrix[IMMUTABLE_TABLES[0]][role].kind, 'no-such-relation')
      assert.equal(matrix[IMMUTABLE_TABLES[1]][role].kind, 'no-such-trigger')
    }
  })

  test('an undecodable tgtype makes that relation unreadable and not misfiled', async ({
    assert,
  }) => {
    const matrix = await readImmutabilityTriggers(
      fakeCatalog({
        relations: [...IMMUTABLE_TABLES],
        triggers: [triggerRow(IMMUTABLE_TABLES[0], 'update', { tgtype: null })],
      }),
      'backoffice'
    )
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      assert.equal(matrix[IMMUTABLE_TABLES[0]][role].kind, 'unreadable')
    }
  })

  test('an unrecognised tgenabled is unreadable for that slot alone', async ({ assert }) => {
    const matrix = await readImmutabilityTriggers(
      fakeCatalog({
        relations: [...IMMUTABLE_TABLES],
        triggers: [
          triggerRow(IMMUTABLE_TABLES[0], 'update', { tgenabled: 'X' }),
          triggerRow(IMMUTABLE_TABLES[0], 'delete'),
        ],
      }),
      'backoffice'
    )
    assert.equal(matrix[IMMUTABLE_TABLES[0]].update.kind, 'unreadable')
    assert.equal(matrix[IMMUTABLE_TABLES[0]].delete.kind, 'found')
    assert.equal(matrix[IMMUTABLE_TABLES[0]].truncate.kind, 'no-such-trigger')
  })

  test('the matrix is keyed on both published arrays and nothing else', async ({ assert }) => {
    const matrix = await readImmutabilityTriggers(fakeCatalog({}), 'backoffice')
    assert.deepEqual(Object.keys(matrix).sort(), [...IMMUTABLE_TABLES].sort())
    for (const table of IMMUTABLE_TABLES) {
      assert.deepEqual(Object.keys(matrix[table]).sort(), [...IMMUTABILITY_TRIGGER_ROLES].sort())
    }
  })

  test('the observation kinds array names every arm the union carries', ({ assert }) => {
    // A HAND-WRITTEN ARRAY BESIDE A UNION IS TWO PLACES, so this holds the two together in the one
    // direction a type cannot: every member of the array is produced by some state above, and the
    // `switch` in `triggerSlotVerdict` holds the other direction with `assertNever`.
    assert.deepEqual([...TRIGGER_OBSERVATION_KINDS].sort(), [
      'found',
      'no-such-relation',
      'no-such-trigger',
      'unreadable',
    ])
  })
})

test.group('WRM-05 the verdict is the consumer and not the reader', () => {
  const found = (overrides: Record<string, unknown> = {}): TriggerObservation =>
    ({
      kind: 'found',
      enablement: 'A',
      timing: 'before',
      level: 'row',
      conditional: false,
      bodyDigest: 'x',
      ...overrides,
    }) as TriggerObservation

  test('ENABLE ALWAYS with the right shape is the only refusing state', ({ assert }) => {
    assert.equal(triggerSlotVerdict('update', found()).kind, 'refusing')
    assert.equal(triggerSlotVerdict('truncate', found({ level: 'statement' })).kind, 'refusing')
  })

  test('origin-only is weak and not an error, because it is every existing host', ({ assert }) => {
    // REPORTING `'O'` AS AN ERROR WOULD FAIL THE DOCTOR REPORT OF EVERY HOST THAT TOOK EITHER STUB,
    // over a state only the table's owner can leave, which is the mistake the hardening pass of
    // 2026-09-17 made four times before its closing round found it.
    assert.equal(triggerSlotVerdict('update', found({ enablement: 'O' })).kind, 'weak')
  })

  test('replica-only is mutable, which is section 8 decision 6 taken as recommended', ({
    assert,
  }) => {
    assert.equal(triggerSlotVerdict('update', found({ enablement: 'R' })).kind, 'mutable')
  })

  test('disabled is mutable', ({ assert }) => {
    assert.equal(triggerSlotVerdict('update', found({ enablement: 'D' })).kind, 'mutable')
  })

  test('a WHEN clause is mutable however the enablement reads', ({ assert }) => {
    // THE INERT TRIGGER: present, enabled always, correctly digested, and it permits the write
    // [W4-16, W4-18]. A verdict read off the enablement alone calls this one refusing.
    assert.equal(triggerSlotVerdict('update', found({ conditional: true })).kind, 'mutable')
  })

  test('the wrong level for the command is mutable, per command', ({ assert }) => {
    // AND THIS IS THE ENGINE FACT WRM-05's TEXT GETS WRONG. The invariant asks for every trigger to
    // be `FOR EACH ROW`; `BEFORE TRUNCATE ... FOR EACH ROW` is refused with `0A000` [W4-05], so a
    // uniform requirement is a state no host can be in and the level is keyed per command.
    assert.equal(triggerSlotVerdict('update', found({ level: 'statement' })).kind, 'mutable')
    assert.equal(triggerSlotVerdict('truncate', found({ level: 'row' })).kind, 'mutable')
    assert.equal(REQUIRED_TRIGGER_LEVEL.truncate, 'statement')
  })

  test('an AFTER trigger is mutable, because the row is already written', ({ assert }) => {
    assert.equal(triggerSlotVerdict('update', found({ timing: 'after' })).kind, 'mutable')
  })

  test('an absent trigger is mutable and an absent relation is unknown', ({ assert }) => {
    assert.equal(triggerSlotVerdict('update', { kind: 'no-such-trigger' }).kind, 'mutable')
    assert.equal(triggerSlotVerdict('update', { kind: 'no-such-relation' }).kind, 'unknown')
  })

  test('an unreadable slot is unknown and never refusing', ({ assert }) => {
    // FAIL-CLOSED ON ABSENCE OF INFORMATION, which is WRM-05's fail posture and HLT-02's requirement
    // of any check: "I could not look" maps to a finding and never to a pass.
    const verdict = triggerSlotVerdict('update', { kind: 'unreadable', why: 'no connection' })
    assert.equal(verdict.kind, 'unknown')
    assert.equal(verdict.kind === 'unknown' ? verdict.why : '', 'no connection')
  })

  test('every enablement in the published array has a verdict', ({ assert }) => {
    // THE CLOSED `switch` WITH `assertNever` IS THE MECHANISM and this is the witness that it is
    // total today: a fifth member added to the array stops the file compiling, and this assertion
    // says the four that exist each reach an answer rather than a throw.
    for (const enablement of TRIGGER_ENABLEMENTS) {
      const verdict = triggerSlotVerdict('update', found({ enablement }))
      assert.oneOf(verdict.kind, ['refusing', 'weak', 'mutable'])
    }
  })
})
