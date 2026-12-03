import { test } from '@japa/runner'
import {
  IMMUTABILITY_TRIGGER_ROLES,
  REQUIRED_TRIGGER_LEVEL,
  type ImmutabilityTriggerMatrix,
  type ImmutabilityTriggerRole,
  type TriggerObservation,
} from '../../../../src/audit/immutability_triggers.js'
import { IMMUTABLE_TABLES } from '../../../../src/audit/immutable_tables.js'
import {
  immutabilityFunctionName,
  immutabilityTriggerName,
  immutabilityTriggerStatements,
  dropImmutabilityTriggerStatements,
} from '../../../../src/audit/unpublished/immutability_trigger_ddl.js'
import {
  refuseUnhardenedTriggers,
  unknownTriggerWarning,
  weakTriggerWarning,
} from '../../../../src/audit/unpublished/immutability_trigger_boot.js'
import { digestDisagreements } from '../../../../src/audit/unpublished/immutability_trigger_verdict.js'

/**
 * WRM-05's hardening half: what the renderer emits, and what the boot does about what it reads.
 *
 * WHAT THIS FILE CANNOT WITNESS AND WHAT DOES. That the emitted statements RUN, that they produce
 * `tgenabled = 'A'` at the level each command needs, that running them twice is a no-op, and that the
 * rendered triggers actually refuse the replica session the carried stubs did not, are all measured in
 * `design/sol-build/_evidence/wave8-2026-12-01/RESULT-w6.txt`, fourteen claims against PostgreSQL
 * 17.3 driving the BUILT renderer. None of that is assertable here: a spec can read the text of a
 * `CREATE TRIGGER` and cannot know whether the engine accepts it, which is exactly what w6's sibling
 * w3 paid for in this wave when `RETURN QUERY` compared `char(64)` against `text`. What THIS file
 * witnesses is the part the engine cannot reach: that the statements are derived from the arrays
 * rather than listed, and every arm of a boot verdict over matrices no real catalog would produce.
 */

const SCHEMA = 'backoffice'

/** A matrix builder, so a verdict case states only the slots it is about. */
function matrixOf(
  fill: TriggerObservation,
  overrides: Partial<Record<string, TriggerObservation>> = {}
): ImmutabilityTriggerMatrix {
  const matrix = {} as ImmutabilityTriggerMatrix
  for (const table of IMMUTABLE_TABLES) {
    const perRole = {} as Record<ImmutabilityTriggerRole, TriggerObservation>
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      perRole[role] = overrides[`${table}.${role}`] ?? fill
    }
    matrix[table] = perRole
  }
  return matrix
}

/**
 * The `found` arm alone, and NOT `TriggerObservation`, which the compiler insisted on.
 *
 * Typed as the whole union, every `{ ...refusing(role), enablement: 'D' }` below widened to the union
 * and then failed, because `enablement` is not a property of the `no-such-trigger` arm. Extracting the
 * arm is what makes a spread of it still an arm, and it is the right narrowing anyway: every fixture
 * here that overrides a field is about a trigger that WAS found.
 */
type FoundTrigger = Extract<TriggerObservation, { kind: 'found' }>

const refusing = (role: ImmutabilityTriggerRole): FoundTrigger => ({
  kind: 'found',
  enablement: 'A',
  timing: 'before',
  level: REQUIRED_TRIGGER_LEVEL[role],
  conditional: false,
  bodyDigest: 'same',
})

/** A matrix where every slot refuses, which is the only clean state. */
function cleanMatrix(digest = 'same'): ImmutabilityTriggerMatrix {
  const matrix = {} as ImmutabilityTriggerMatrix
  for (const table of IMMUTABLE_TABLES) {
    const perRole = {} as Record<ImmutabilityTriggerRole, TriggerObservation>
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      perRole[role] = { ...refusing(role), bodyDigest: digest }
    }
    matrix[table] = perRole
  }
  return matrix
}

test.group('WRM-05 the renderer is derived from the arrays', () => {
  test('it emits one function and three statements per trigger, for each role', ({ assert }) => {
    const statements = immutabilityTriggerStatements(SCHEMA, IMMUTABLE_TABLES[0])
    // 1 function + 3 per role (drop, create, enable always).
    assert.lengthOf(statements, 1 + IMMUTABILITY_TRIGGER_ROLES.length * 3)
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      const trigger = immutabilityTriggerName(IMMUTABLE_TABLES[0], role)
      assert.isTrue(
        statements.some((s) => s.startsWith(`DROP TRIGGER IF EXISTS "${trigger}"`)),
        `no DROP for ${trigger}`
      )
      assert.isTrue(
        statements.some((s) => s.includes(`CREATE TRIGGER "${trigger}"`)),
        `no CREATE for ${trigger}`
      )
      assert.isTrue(
        statements.some((s) => s.includes(`ENABLE ALWAYS TRIGGER "${trigger}"`)),
        `no ENABLE ALWAYS for ${trigger}`
      )
    }
  })

  test('ENABLE ALWAYS is emitted for every trigger, which is the whole repair', ({ assert }) => {
    // THE CARRIED STUBS NEVER EMITTED IT, so this is the assertion that the defect cannot come back:
    // a trigger created the ordinary way reads `'O'` and does not fire in a replica session.
    const statements = immutabilityTriggerStatements(SCHEMA, IMMUTABLE_TABLES[1])
    assert.lengthOf(
      statements.filter((s) => s.includes('ENABLE ALWAYS TRIGGER')),
      IMMUTABILITY_TRIGGER_ROLES.length
    )
  })

  test('the level is per command and the truncate guard is statement-level', ({ assert }) => {
    // THE ENGINE REFUSES A PER-ROW TRUNCATE TRIGGER WITH 0A000, which is why WRM-05's own uniform
    // `FOR EACH ROW` is not a state any host can be in.
    const statements = immutabilityTriggerStatements(SCHEMA, IMMUTABLE_TABLES[0])
    const create = (role: ImmutabilityTriggerRole) =>
      statements.find((s) =>
        s.includes(`CREATE TRIGGER "${immutabilityTriggerName(IMMUTABLE_TABLES[0], role)}"`)
      ) ?? ''
    assert.include(create('update'), 'FOR EACH ROW')
    assert.include(create('delete'), 'FOR EACH ROW')
    assert.include(create('truncate'), 'FOR EACH STATEMENT')
    assert.notInclude(create('truncate'), 'FOR EACH ROW')
  })

  test('every statement names the configured schema and never a literal', ({ assert }) => {
    // ISO-10's rule. A renderer that baked `backoffice` in would install the function and its
    // triggers somewhere nothing reads on a host that renamed its shared schema.
    for (const statement of immutabilityTriggerStatements('renamed_plane', IMMUTABLE_TABLES[0])) {
      assert.include(statement, '"renamed_plane"')
      assert.notInclude(statement, '"backoffice"')
    }
  })

  test('each table gets its OWN function, which the design says twice that they share', ({
    assert,
  }) => {
    const first = immutabilityFunctionName(IMMUTABLE_TABLES[0])
    const second = immutabilityFunctionName(IMMUTABLE_TABLES[1])
    assert.notEqual(first, second)
    assert.include(immutabilityTriggerStatements(SCHEMA, IMMUTABLE_TABLES[0]).join('\n'), first)
    assert.notInclude(immutabilityTriggerStatements(SCHEMA, IMMUTABLE_TABLES[0]).join('\n'), second)
  })

  test('the names are the carried ones, so an existing host is repaired and not duplicated', ({
    assert,
  }) => {
    // A NEW NAMING SCHEME WOULD LEAVE TWO SETS OF TRIGGERS ON ONE TABLE, the old ones still `'O'`,
    // and `CREATE OR REPLACE FUNCTION` would no longer reach the function the old ones point at.
    assert.equal(
      immutabilityTriggerName('tenant_audit_logs', 'update'),
      'tenant_audit_logs_no_update'
    )
    assert.equal(immutabilityTriggerName('worm_ledger', 'truncate'), 'worm_ledger_no_truncate')
    assert.equal(immutabilityFunctionName('worm_ledger'), 'worm_ledger_no_mutate')
  })

  test('the drop statements remove the three triggers and the function and nothing else', ({
    assert,
  }) => {
    const statements = dropImmutabilityTriggerStatements(SCHEMA, IMMUTABLE_TABLES[0])
    assert.lengthOf(statements, IMMUTABILITY_TRIGGER_ROLES.length + 1)
    // NO `GRANT` COMES BACK, which is WRM-11's asymmetry and this renderer grants nothing anyway.
    assert.isFalse(statements.some((s) => s.includes('GRANT')))
  })
})

test.group('WRM-05 the boot refuses a mutable chain table', () => {
  test('a clean matrix is refusing and says nothing', ({ assert }) => {
    assert.deepEqual(refuseUnhardenedTriggers(cleanMatrix(), SCHEMA, false), {
      kind: 'refusing',
    })
  })

  test('a missing trigger refuses, naming the table, the command and the repair', ({ assert }) => {
    const matrix = matrixOf(refusing('update'), {
      [`${IMMUTABLE_TABLES[0]}.delete`]: { kind: 'no-such-trigger' },
    })
    // The `update` fill is at the row level, which is wrong for `truncate`, so the fixture is built
    // per role below instead; here only the one override is the subject.
    const clean = cleanMatrix()
    clean[IMMUTABLE_TABLES[0]].delete = { kind: 'no-such-trigger' }
    void matrix
    assert.throws(
      () => refuseUnhardenedTriggers(clean, SCHEMA, false),
      /NOTHING in the database refuses/
    )
    assert.throws(() => refuseUnhardenedTriggers(clean, SCHEMA, false), /on DELETE/)
    assert.throws(() => refuseUnhardenedTriggers(clean, SCHEMA, false), /sol:audit:harden/)
  })

  test('a disabled trigger refuses and a replica-only one refuses', ({ assert }) => {
    for (const enablement of ['D', 'R'] as const) {
      const clean = cleanMatrix()
      clean[IMMUTABLE_TABLES[1]].update = { ...refusing('update'), enablement }
      assert.throws(() => refuseUnhardenedTriggers(clean, SCHEMA, false), /WRM-05/)
    }
  })

  test('a WHEN clause refuses, which no read of tgenabled alone can see', ({ assert }) => {
    const clean = cleanMatrix()
    clean[IMMUTABLE_TABLES[0]].update = { ...refusing('update'), conditional: true }
    assert.throws(() => refuseUnhardenedTriggers(clean, SCHEMA, false), /WHEN clause/)
  })

  test("the carried 'O' does NOT refuse, which is every existing host", ({ assert }) => {
    // THE ARM THAT KEEPS THIS FROM BEING AN OUTAGE. Refusing `'O'` would fail the boot of every host
    // that took either chain-table stub, over a state only the table's owner can change.
    const carried = cleanMatrix()
    for (const table of IMMUTABLE_TABLES) {
      for (const role of IMMUTABILITY_TRIGGER_ROLES) {
        carried[table][role] = { ...refusing(role), enablement: 'O' }
      }
    }
    const outcome = refuseUnhardenedTriggers(carried, SCHEMA, false)
    assert.equal(outcome.kind, 'weak')
    assert.lengthOf(
      outcome.kind === 'weak' ? outcome.notes : [],
      IMMUTABLE_TABLES.length * IMMUTABILITY_TRIGGER_ROLES.length
    )
  })

  test('an absent relation does not refuse, so a fresh host boots before its migrations', ({
    assert,
  }) => {
    const outcome = refuseUnhardenedTriggers(matrixOf({ kind: 'no-such-relation' }), SCHEMA, false)
    assert.equal(outcome.kind, 'unknown')
  })

  test('an unreadable catalog does not refuse and is not a pass either', ({ assert }) => {
    const outcome = refuseUnhardenedTriggers(
      matrixOf({ kind: 'unreadable', why: 'connection terminated' }),
      SCHEMA,
      false
    )
    assert.equal(outcome.kind, 'unknown')
    assert.include(
      unknownTriggerWarning(outcome.kind === 'unknown' ? outcome.notes : []),
      'It is also not a pass'
    )
  })

  test('the acknowledgement admits the boot and still REPORTS every mutable slot', ({ assert }) => {
    // A FLAG ADMITS A BOOT AND NEVER MAKES A STATE CLEAN, which is the property that keeps it from
    // being the quiet way around this control.
    const clean = cleanMatrix()
    clean[IMMUTABLE_TABLES[0]].update = { ...refusing('update'), enablement: 'D' }
    const outcome = refuseUnhardenedTriggers(clean, SCHEMA, true)
    assert.equal(outcome.kind, 'weak')
    assert.include((outcome.kind === 'weak' ? outcome.notes : []).join(' '), 'DISABLED')
  })

  test('a host with both a weak slot and an unreadable one gets both reports', ({ assert }) => {
    // `both` IS A MEMBER RATHER THAN A PRIORITY, because reporting only the first would hide a read
    // that did not happen behind a posture the host chose.
    const clean = cleanMatrix()
    clean[IMMUTABLE_TABLES[0]].update = { ...refusing('update'), enablement: 'O' }
    clean[IMMUTABLE_TABLES[1]].delete = { kind: 'unreadable', why: 'no connection' }
    const outcome = refuseUnhardenedTriggers(clean, SCHEMA, false)
    assert.equal(outcome.kind, 'both')
    if (outcome.kind === 'both') {
      assert.lengthOf(outcome.weak, 1)
      assert.lengthOf(outcome.unknown, 1)
      assert.include(weakTriggerWarning(outcome.weak), 'sol:audit:harden')
    }
  })
})

test.group('WRM-05 the digest line needs no stored baseline', () => {
  test('one digest across a table is silent', ({ assert }) => {
    assert.deepEqual(digestDisagreements(cleanMatrix('one')), [])
  })

  test('two digests on one table is reported, with the table named', ({ assert }) => {
    // A TABLE'S THREE TRIGGERS POINT AT ITS SINGLE FUNCTION, so two digests is somebody having
    // repointed one. That is the one form of this report that needs nothing sol does not have.
    const clean = cleanMatrix('one')
    clean[IMMUTABLE_TABLES[1]].truncate = { ...refusing('truncate'), bodyDigest: 'other' }
    const found = digestDisagreements(clean)
    assert.lengthOf(found, 1)
    assert.equal(found[0]?.table, IMMUTABLE_TABLES[1])
    assert.deepEqual([...(found[0]?.digests ?? [])].sort(), ['one', 'other'])
  })

  test('the two tables differing from each other is NOT a finding', ({ assert }) => {
    // EACH TABLE HAS ITS OWN FUNCTION, so two tables with two digests is the normal state and
    // reporting it would make this line fire on every host.
    const matrix = cleanMatrix('a')
    for (const role of IMMUTABILITY_TRIGGER_ROLES) {
      matrix[IMMUTABLE_TABLES[1]][role] = { ...refusing(role), bodyDigest: 'b' }
    }
    assert.deepEqual(digestDisagreements(matrix), [])
  })

  test('a slot that was not found contributes no digest', ({ assert }) => {
    const clean = cleanMatrix('one')
    clean[IMMUTABLE_TABLES[0]].delete = { kind: 'unreadable', why: 'x' }
    assert.deepEqual(digestDisagreements(clean), [])
  })
})
