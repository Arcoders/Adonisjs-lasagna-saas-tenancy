import { test } from '@japa/runner'
import {
  ADJUDICATED_MAJORS,
  PER_MAJOR_AXES,
  RECORDED_MAJORS,
  TABLE_PRIVILEGE_CANDIDATES,
  adjudicationOf,
  majorOf,
  unadjudicatedEngineMessage,
} from '../../../../src/isolation/engine_baselines.js'
import {
  AUTH_MEMBER_VERDICTS,
  PINNED_ROLES_17,
  ROLE_ATTRIBUTE_VERDICTS,
  RUNTIME_ROLE_SHAPE,
  adjudicatedNames,
} from '../../../../src/isolation/runtime_role_shape.js'
import {
  assertRuntimeRoleShape,
  runtimeRoleFindings,
} from '../../../../src/isolation/unpublished/runtime_role_verdict.js'
import { probeRuntimeRoleShape } from '../../../../src/isolation/rls_boot_probe.js'
import { ISO15_CLEAN_LAYER_ONE, answerIso15 } from '../../../helpers/iso15_facts.js'
import type {
  AuditChainSubject,
  RuntimeRoleFacts,
} from '../../../../src/isolation/runtime_role_shape.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * ISO-16: the engine major is adjudicated, and an unadjudicated one refuses or runs with three axes
 * silent.
 *
 * WHAT THESE CASES CAN AND CANNOT WITNESS, stated first because the division is the honest part. The
 * derivation, the refusal, the flag's third answer and the count comparison are pure functions of a
 * number and two sets, so every one of them is a unit case here with no database. What is NOT here is
 * the engine half: that `has_table_privilege` really raises `22023` on a name PostgreSQL does not know
 * is the fact the whole trial is built on, and it was observed on a live cluster in September
 * (`_evidence/hardening-2026-09-17/engine/`) and cannot be observed in this tree. A stand-in that
 * raised on command would be a test of the stand-in. That gap is ISO-16's `spec` anchor, it is still
 * declared debt in `anchor-debt.json`, and the fault-injection tier is where it closes.
 *
 * THE OTHER HALF THESE CASES PIN IS THE COMPOSITION, which is the thing a reviewer would otherwise have
 * to take on trust: major 17's baseline is not a retyped copy of ISO-15's constants, it REFERENCES
 * them, so the cases below compare the baseline against those constants rather than against literals
 * written here. A second copy of fifteen pinned role names in a spec would agree with a drifted
 * baseline forever.
 */

const CONFIG = { isolation: { driver: 'schema-pg' } } as unknown as MultitenancyConfig
const ADMITTED = {
  isolation: { driver: 'schema-pg', acknowledgeUnadjudicatedEngineVersion: true },
} as unknown as MultitenancyConfig
// These cases are ISO-16's and none of them moves a privilege, so the partition is here only to
// satisfy the signature: both halves carry their real relations so that a case which ever does reach
// layer one's privilege verdict reads the same subject the other spec drives it with.
const AUDIT_SUBJECT: AuditChainSubject = {
  sessionLedger: ['"central"."sol_platform_sessions"', '"central"."sol_platform_session_closures"'],
  chainTables: ['"bo"."tenant_audit_logs"', '"bo"."worm_ledger"'],
}

/** The clean host of the recorded major, which is the null run every case below moves one fact of. */
const CLEAN: RuntimeRoleFacts = {
  ...ISO15_CLEAN_LAYER_ONE,
  roleColumns: adjudicatedNames(ROLE_ATTRIBUTE_VERDICTS),
  authMemberColumns: adjudicatedNames(AUTH_MEMBER_VERDICTS),
  memberships: [],
  pinnedRoles: [...PINNED_ROLES_17],
  definerFunctions: [],
  roleSettingNames: [],
  serverVersionNum: 170003,
  tablePrivilegesAccepted: [...TABLE_PRIVILEGE_CANDIDATES],
}
const facts = (overrides: Partial<RuntimeRoleFacts>): RuntimeRoleFacts => ({
  ...CLEAN,
  ...overrides,
})

test.group('ISO-16 the derivation', () => {
  test('the major is the engine integer divided, over both version schemes', ({ assert }) => {
    assert.equal(majorOf(170003), 17)
    assert.equal(majorOf(170000), 17)
    assert.equal(majorOf(180001), 18)
    assert.equal(majorOf(160008), 16)
    // Before PostgreSQL 10 the integer carried three components and the major was the first NUMBER,
    // so this divides to 9 rather than to 9.6. That is the right answer here: 9 is a major sol records
    // nothing for and is refused by name, which is what a host on it needs to be told.
    assert.equal(majorOf(90603), 9)
  })

  test('the recorded major adjudicates and carries its baseline', ({ assert }) => {
    const found = adjudicationOf(170003)
    assert.isTrue(found.adjudicated)
    if (!found.adjudicated) return
    assert.equal(found.major, 17)
    assert.equal(found.serverVersionNum, 170003)
    assert.equal(found.baseline, ADJUDICATED_MAJORS[17])
  })

  test('an unrecorded major does not, and carries no baseline to read', ({ assert }) => {
    const found = adjudicationOf(160008)
    assert.isFalse(found.adjudicated)
    if (found.adjudicated) return
    assert.equal(found.major, 16)
    assert.equal(found.serverVersionNum, 160008)
    assert.deepEqual([...found.recorded], [...RECORDED_MAJORS])
    // THE ARM CARRIES NO BASELINE AT ALL, which is the type's own half of the invariant: a
    // `baseline | null` would make "unadjudicated" and "adjudicated with nothing recorded" one value,
    // and this is the answer that decides whether three comparisons run.
    assert.notProperty(found, 'baseline')
  })

  test('the recorded majors and the record agree in both directions', ({ assert }) => {
    assert.deepEqual(
      [...RECORDED_MAJORS].sort((a, b) => a - b),
      Object.keys(ADJUDICATED_MAJORS)
        .map(Number)
        .sort((a, b) => a - b)
    )
    for (const major of RECORDED_MAJORS) {
      assert.isTrue(adjudicationOf(major * 10000 + 1).adjudicated, `major ${major} adjudicates`)
    }
  })
})

test.group('ISO-16 the baseline is composed and not retyped', () => {
  test("major 17's sets ARE ISO-15's own constants", ({ assert }) => {
    const baseline = ADJUDICATED_MAJORS[17]
    assert.deepEqual([...baseline.roleColumns], [...adjudicatedNames(ROLE_ATTRIBUTE_VERDICTS)])
    assert.deepEqual([...baseline.authMemberColumns], [...adjudicatedNames(AUTH_MEMBER_VERDICTS)])
    assert.deepEqual([...baseline.pinnedRoles], [...PINNED_ROLES_17])
  })

  test('and it says where it came from, which is what a reviewer opens', ({ assert }) => {
    assert.include(ADJUDICATED_MAJORS[17].derivedFrom, '_evidence/hardening-2026-09-17')
    assert.include(ADJUDICATED_MAJORS[17].derivedFrom, '17.3')
  })

  test('the per-major axes are axes of the declaration and not names', ({ assert }) => {
    assert.isAbove(PER_MAJOR_AXES.length, 0)
    for (const axis of PER_MAJOR_AXES) {
      assert.property(RUNTIME_ROLE_SHAPE, axis)
    }
    // Axis 5 is the third per-major axis and is owed, so it is NOT here: `isolation-axis.debt.json`
    // carries the row. A list that named it would be a loop over an axis nothing reads.
    assert.notInclude([...PER_MAJOR_AXES], 'axis5' as never)
  })

  test('the privilege candidates are the trial input, with the one 17 added', ({ assert }) => {
    assert.lengthOf(TABLE_PRIVILEGE_CANDIDATES, 8)
    assert.include([...TABLE_PRIVILEGE_CANDIDATES], 'MAINTAIN')
    // The recorded count is a count of THIS list on a stock cluster of that major, so the two agreeing
    // for 17 is what makes a difference on 17 mean something.
    assert.equal(ADJUDICATED_MAJORS[17].tablePrivileges, TABLE_PRIVILEGE_CANDIDATES.length)
  })
})

test.group('ISO-16 the refusal', () => {
  test('an unadjudicated major with no flag refuses the boot', ({ assert }) => {
    assert.throws(
      () => assertRuntimeRoleShape(facts({ serverVersionNum: 160008 }), CONFIG, AUDIT_SUBJECT),
      /Refusing to boot/
    )
  })

  test('and the refusal names the version READ, the major, and the recorded majors', ({
    assert,
  }) => {
    try {
      assertRuntimeRoleShape(facts({ serverVersionNum: 160008 }), CONFIG, AUDIT_SUBJECT)
      assert.fail('expected a refusal')
    } catch (error) {
      const said = String((error as Error).message)
      // The number the engine gave and not the major sol derived, because an operator compares it
      // against `SELECT version()`.
      assert.include(said, '160008')
      assert.include(said, 'major 16')
      assert.include(said, 'isolation.acknowledgeUnadjudicatedEngineVersion')
      for (const axis of PER_MAJOR_AXES) assert.include(said, axis)
    }
  })

  test('the message does not claim the serving role bypasses anything', ({ assert }) => {
    // ISO-16's refusal is its OWN and not layer one's. A host on PostgreSQL 16 has an engine sol has
    // not adjudicated, which is a different thing, and telling it that its role can "bypass or own the
    // engine backstop" would send an operator to look at roles for a version problem.
    const said = unadjudicatedEngineMessage(adjudicationOf(160008))
    assert.notInclude(said, 'bypass')
    assert.notInclude(said, 'superuser')
  })

  test('the recorded major boots with no line at all', ({ assert }) => {
    assert.deepEqual([...assertRuntimeRoleShape(CLEAN, CONFIG, AUDIT_SUBJECT)], [])
  })
})

test.group('ISO-16 the third answer: the flag admits and the axes go silent', () => {
  test('the flag admits the boot', ({ assert }) => {
    assert.doesNotThrow(() =>
      assertRuntimeRoleShape(facts({ serverVersionNum: 160008 }), ADMITTED, AUDIT_SUBJECT)
    )
  })

  test('and the report carries one line per axis that did not compare, plus the flag line', ({
    assert,
  }) => {
    const lines = assertRuntimeRoleShape(
      facts({ serverVersionNum: 160008 }),
      ADMITTED,
      AUDIT_SUBJECT
    )
    assert.lengthOf(lines, PER_MAJOR_AXES.length + 1)
    for (const axis of PER_MAJOR_AXES) {
      assert.isTrue(
        lines.some((line) => line.includes(axis) && line.includes('did not compare')),
        `a line for ${axis}: ${JSON.stringify(lines)}`
      )
    }
    assert.isTrue(
      lines.some((line) => line.includes('acknowledgeUnadjudicatedEngineVersion')),
      JSON.stringify(lines)
    )
  })

  test('NOT COMPARING IS THE ANSWER: a per-major axis stays silent even when it would disagree', ({
    assert,
  }) => {
    // This is the case the invariant exists for. On an unadjudicated major, a pinned-role set that
    // differs from 17's is EXPECTED, because 16 does not have the roles 17 added. Comparing anyway
    // reports every one of them and refuses under layer two's posture, which names no flag, so the
    // version flag would have admitted the read and handed the host to an unflaggable refusal.
    const divergent = facts({
      serverVersionNum: 160008,
      pinnedRoles: PINNED_ROLES_17.filter((role) => role !== 'pg_maintain'),
    })
    const two = runtimeRoleFindings(divergent, ADMITTED, AUDIT_SUBJECT).filter(
      (f) => f.layer === 'two'
    )
    assert.isFalse(
      two.some((f) => f.fact.includes('axis3')),
      JSON.stringify(two.map((f) => f.fact))
    )
  })

  test('and on the RECORDED major the same divergence does refuse, so the silence means something', ({
    assert,
  }) => {
    // The null case for the one above. Without it, a skip that silenced axis 3 on every major would
    // pass that case and this invariant would have removed a comparison rather than conditioned it.
    const divergent = facts({
      serverVersionNum: 170003,
      pinnedRoles: PINNED_ROLES_17.filter((role) => role !== 'pg_maintain'),
    })
    const two = runtimeRoleFindings(divergent, CONFIG, AUDIT_SUBJECT).filter(
      (f) => f.layer === 'two'
    )
    assert.isTrue(
      two.some((f) => f.fact.includes('axis3') && f.fact.includes('pg_maintain')),
      JSON.stringify(two.map((f) => f.fact))
    )
  })

  test('the axes that are not per-major still run on an unadjudicated major', ({ assert }) => {
    // The posture is WEAKER and not absent, which is the sentence the flag's docblock rests on. Axis 2
    // compares against a set that is not per-major, so a membership on a host running 16 is still
    // found, and a flag that had silenced the whole of layer two would turn this red.
    const withMembership = facts({
      serverVersionNum: 160008,
      memberships: [{ roleName: 'pg_read_all_data', canSetRole: false }],
    })
    const two = runtimeRoleFindings(withMembership, ADMITTED, AUDIT_SUBJECT).filter(
      (f) => f.layer === 'two'
    )
    assert.isTrue(
      two.some((f) => f.fact.includes('axis2') && f.fact.includes('pg_read_all_data')),
      JSON.stringify(two.map((f) => f.fact))
    )
  })
})

test.group('ISO-16 the privilege trial is counted', () => {
  test('a vocabulary shorter than the record is a finding naming both numbers', ({ assert }) => {
    const shrunk = facts({
      tablePrivilegesAccepted: TABLE_PRIVILEGE_CANDIDATES.filter((p) => p !== 'MAINTAIN'),
    })
    const two = runtimeRoleFindings(shrunk, CONFIG, AUDIT_SUBJECT).filter((f) => f.layer === 'two')
    const said = two.map((f) => f.fact).join('\n')
    assert.include(said, 'accepted 7')
    assert.include(said, 'records 8')
  })

  test('a vocabulary matching the record is no finding', ({ assert }) => {
    assert.deepEqual([...runtimeRoleFindings(CLEAN, CONFIG, AUDIT_SUBJECT)], [])
  })

  test('and the count is not compared at all on an unadjudicated major', ({ assert }) => {
    // Because there is no recorded count to compare with, and comparing against another major's would
    // report the privilege that major added, which is the same mistake as comparing its role set.
    const shrunk = facts({
      serverVersionNum: 160008,
      tablePrivilegesAccepted: TABLE_PRIVILEGE_CANDIDATES.filter((p) => p !== 'MAINTAIN'),
    })
    const two = runtimeRoleFindings(shrunk, ADMITTED, AUDIT_SUBJECT).filter(
      (f) => f.layer === 'two'
    )
    assert.isFalse(
      two.some((f) => f.fact.includes('table privilege')),
      JSON.stringify(two.map((f) => f.fact))
    )
  })
})

/**
 * The boot read itself, which had no direct witness at all before this group.
 *
 * WHY IT IS HERE AND WHAT IT COST. The campaign of 2026-11-03 left three mutants alive and two of
 * them were in `probeRuntimeRoleShape`: the version read HARDCODED to an adjudicated major, and the
 * refusal on an unreadable version removed. Neither fired a single case, because nothing in this
 * package called that function directly: it was exercised only through `assertIsolationPreconditions`
 * against a fixture that always answers correctly, so a fact the probe dropped or fabricated was
 * invisible. A read with no witness is the half of ISO-16 that decides what the other half
 * adjudicates, and these cases are the campaign's findings closed rather than noted.
 */
test.group('ISO-16 the boot read carries what the engine said', () => {
  const SUBJECT = { relations: [], schemas: [], ledger: [] }

  /** A connection answering ISO-15's and ISO-16's reads, with one statement overridable per case. */
  const dbAnswering = (
    override?: (sql: string) => { rows: Array<Record<string, unknown>> } | undefined
  ) => ({
    connection: () => ({
      rawQuery: async (sql: string, bindings?: unknown[]) => {
        const chosen = override?.(sql)
        if (chosen !== undefined) return chosen
        const answer = answerIso15(sql, bindings ?? [])
        if (answer === undefined) {
          throw new Error(`the fixture has no answer for: ${sql.slice(0, 90)}`)
        }
        return answer
      },
    }),
  })

  test('the version the engine reports is the version the facts carry', async ({ assert }) => {
    // The mutant this closes replaced the read's answer with the literal 170003, which every fixture
    // in this package also answers, so the whole suite stayed green while the refusal became
    // unreachable on every host in the world. The number here is deliberately NOT 170003.
    const read = await probeRuntimeRoleShape(
      dbAnswering((sql) =>
        sql.includes('server_version_num')
          ? { rows: [{ server_version_num: '160008' }] }
          : undefined
      ) as never,
      'primary',
      SUBJECT
    )
    assert.equal(read.serverVersionNum, 160008)
    assert.isFalse(adjudicationOf(read.serverVersionNum).adjudicated)
  })

  test('and the trial the engine answered is the vocabulary the facts carry', async ({
    assert,
  }) => {
    const read = await probeRuntimeRoleShape(dbAnswering() as never, 'primary', SUBJECT)
    assert.deepEqual([...read.tablePrivilegesAccepted], [...TABLE_PRIVILEGE_CANDIDATES])
  })

  test('a privilege name the engine raises on is dropped from the vocabulary', async ({
    assert,
  }) => {
    // The one half of the trial a double CAN show: the rejecting branch is driven by the stand-in
    // throwing. That the engine really raises on an unknown privilege name is the fact observed in
    // September and is ISO-16's `spec` anchor.
    //
    // AND IT CARRIES `code` NOW, which is finding 1 of the round of 2026-11-06. This stand-in threw a
    // bare `Error` whose MESSAGE contained the SQLSTATE, and the probe caught everything, so the
    // stub's shape never mattered. It matters now: the probe narrowed its catch to `code === '22023'`
    // precisely so that a statement which never reached the engine stops being recorded as an engine
    // that answered, and a double that misreports the error's shape is how a narrowed catch gets
    // written against a fiction. node-postgres puts the SQLSTATE on `code`, which is why that is what
    // the probe reads and what this stub now sets.
    const pgRefusal = Object.assign(
      new Error('ERROR: 22023: unrecognized privilege type "MAINTAIN"'),
      { code: '22023' }
    )
    const read = await probeRuntimeRoleShape(
      dbAnswering((sql) => {
        // THE FRAGMENT IS THE TRIAL'S OWN RELATION AND NOT `has_table_privilege`, which cost this
        // case one red run to find. Layer one's statement also calls that function, on the ledger
        // relations, so the wider fragment threw for the layer-one read too and the probe does not
        // catch there. It is the same mistake `iso15_facts.ts` records about axis 4 and the
        // plane-function read, in the same file, two months apart.
        if (!sql.includes("'pg_catalog.pg_class'::regclass")) return undefined
        throw pgRefusal
      }) as never,
      'primary',
      SUBJECT
    )
    assert.deepEqual([...read.tablePrivilegesAccepted], [])
  })

  test('a trial that never reached the engine REFUSES rather than emptying the vocabulary', async ({
    assert,
  }) => {
    // The other side of the narrowed catch, and the state finding 1 of the round of 2026-11-06
    // actually measured: the trial's statement carried a `$1` knex has never substituted, so every
    // candidate threw a JS `Error` with no SQLSTATE before a socket was touched, the loop recorded
    // the vocabulary as EMPTY, and the verdict then adjudicated an engine nobody had asked anything.
    // An error with no `code` is not an engine answer and must not be read as one.
    await assert.rejects(
      () =>
        probeRuntimeRoleShape(
          dbAnswering((sql) => {
            if (!sql.includes("'pg_catalog.pg_class'::regclass")) return undefined
            throw new Error('Expected 1 bindings, saw 0')
          }) as never,
          'primary',
          SUBJECT
        ),
      'Expected 1 bindings, saw 0'
    )
  })

  test('a version read that will not answer REFUSES rather than reading as unadjudicated', async ({
    assert,
  }) => {
    // The distinction the mutant erased. With no refusal the number is `NaN`, the major is `NaN`, the
    // record lookup misses and the host is told its major is unadjudicated and offered the flag: a
    // connection problem wearing the costume of a version problem, and the flag then silences three
    // axes for a reason that was never true.
    await assert.rejects(
      () =>
        probeRuntimeRoleShape(
          dbAnswering((sql) =>
            sql.includes('server_version_num') ? { rows: [] } : undefined
          ) as never,
          'primary',
          SUBJECT
        ),
      /server_version_num/
    )
  })

  test('and a version that is not a number refuses too', async ({ assert }) => {
    await assert.rejects(
      () =>
        probeRuntimeRoleShape(
          dbAnswering((sql) =>
            sql.includes('server_version_num')
              ? { rows: [{ server_version_num: 'seventeen' }] }
              : undefined
          ) as never,
          'primary',
          SUBJECT
        ),
      /read that did not happen/
    )
  })
})
