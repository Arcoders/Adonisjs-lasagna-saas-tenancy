import { test } from '@japa/runner'
import {
  assertRuntimeRoleShape,
  runtimeRoleFindings,
} from '../../../../src/isolation/unpublished/runtime_role_verdict.js'
import {
  AUTH_MEMBER_VERDICTS,
  PINNED_ROLES_17,
  ROLE_ATTRIBUTE_VERDICTS,
} from '../../../../src/isolation/runtime_role_shape.js'
import { TABLE_PRIVILEGE_CANDIDATES } from '../../../../src/isolation/engine_baselines.js'
import { ISO15_CLEAN_LAYER_ONE } from '../../../helpers/iso15_facts.js'
import type {
  AuditChainSubject,
  RuntimeRoleFacts,
} from '../../../../src/isolation/runtime_role_shape.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'

/**
 * ISO-15's verdict, per FACT and per AXIS, which is what the invariant's guard field asks for.
 *
 * WHY THE DECIDER AND NOT THE BOOT. ISO-15's guard field wants "a boot spec per fact and per axis",
 * and `iso15_facts.ts` records the split that makes that possible: the clean host is a fixture, and
 * the refusals are driven here against the decider directly, because it takes its facts as an
 * argument and needs no database at all. A comparison reachable only through a stand-in database
 * would have one spec exercising every axis at once, and then a mutant in one axis would be killed by
 * a case that names another.
 *
 * WHAT ISO-15 IS FOR, in one paragraph, because the facts below read as a list otherwise. Every
 * control in `06-isolation.md` rests on row security actually being evaluated for the role the
 * application serves requests with. A superuser walks through every policy; `BYPASSRLS` means no
 * policy is evaluated at all; `FORCE ROW LEVEL SECURITY` does not bind a MEMBER of the owner, so that
 * membership is the whole backstop gone [K2, K3]; a view owned by a bypassing role reads every
 * tenant's rows through a policy that returns none to the same role reading the table [M12]; and
 * `REPLICATION` streams the write-ahead log, which carries every tenant's rows and which no policy
 * governs. None of those is a weaker posture sol can offer. They are the guarantee absent, which is
 * why some of them carry no flag.
 *
 * THE TWO LAYERS ANSWER DIFFERENT QUESTIONS. Layer one asks what this role CAN DO and refuses. Layer
 * two asks whether sol's own reads still MEAN what they meant when they were recorded: whether the
 * role catalogs still carry the columns the verdicts are keyed on, whether the server still pins the
 * roles the record names, whether a definer function has appeared that this role may execute. Layer
 * two is how an engine upgrade stops being silent, and it refuses in the VANISHED direction too,
 * which is why a stand-in answering no rows is not a clean host but a host with no role catalog.
 */

/** The clean host: no privileged fact, and every axis answering the record's own sets. */
const CLEAN: RuntimeRoleFacts = {
  ...ISO15_CLEAN_LAYER_ONE,
  roleColumns: Object.keys(ROLE_ATTRIBUTE_VERDICTS),
  authMemberColumns: Object.keys(AUTH_MEMBER_VERDICTS),
  memberships: [],
  pinnedRoles: [...PINNED_ROLES_17],
  definerFunctions: [],
  roleSettingNames: [],
  // ISO-16: 170003 is the major every baseline in this tree was derived from, so the clean host is an
  // ADJUDICATED one and the per-major axes above are compared rather than skipped. A case that wants
  // the other posture overrides this, which is what makes the skip visible as a difference.
  serverVersionNum: 170003,
  tablePrivilegesAccepted: [...TABLE_PRIVILEGE_CANDIDATES],
}

const CONFIG = { isolation: { driver: 'schema-pg' } } as unknown as MultitenancyConfig
/**
 * The audit subject, PARTITIONED, and qualified the way the probe qualifies it.
 *
 * TWO THINGS ABOUT THIS FIXTURE CHANGED ON 2026-11-05 AND BOTH WERE DEFECTS IN IT. It was a flat
 * array of two session relations, which could not express the partition at all, and its relation
 * names were BARE while `probeRuntimeRoleShape` qualifies every one of them as `"schema"."relation"`
 * and returns each privilege row as `relation:PRIVILEGE`. The old verdict only ever joined those rows
 * into a sentence, so no test could see the difference and the fixture drifted from the probe with
 * nothing holding it. The partitioned verdict reads the relation half of each row, so the format is
 * load-bearing now and this fixture has to be what the probe really emits; that is also why the
 * `unclassified` case below is worth a test rather than being dismissed as unreachable.
 */
const SUBJECT: AuditChainSubject = {
  sessionLedger: ['"central"."sol_platform_sessions"', '"central"."sol_platform_session_closures"'],
  chainTables: ['"bo"."tenant_audit_logs"', '"bo"."worm_ledger"'],
}

const facts = (overrides: Partial<RuntimeRoleFacts>): RuntimeRoleFacts => ({
  ...CLEAN,
  ...overrides,
})
const findings = (overrides: Partial<RuntimeRoleFacts> = {}) =>
  runtimeRoleFindings(facts(overrides), CONFIG, SUBJECT)
const layerOneOf = (overrides: Partial<RuntimeRoleFacts>) =>
  findings(overrides).filter((f) => f.layer === 'one')
const layerTwoOf = (overrides: Partial<RuntimeRoleFacts>) =>
  findings(overrides).filter((f) => f.layer === 'two')

test.group('ISO-15 the clean host is clean, which is the null run', () => {
  test('a correct role and an intact catalog answer no finding at all', ({ assert }) => {
    // The fixture is the review's own clean run [K1]: layer one answers no fact and each axis of layer
    // two answers its recorded set. If this case ever goes red the fixture has drifted from the
    // record, and every refusal below would then be asserting against a host that was never clean.
    assert.deepEqual([...findings()], [])
  })

  test('and it boots, returning no acknowledged finding', ({ assert }) => {
    assert.deepEqual([...assertRuntimeRoleShape(CLEAN, CONFIG, SUBJECT)], [])
  })
})

test.group('ISO-15 layer one, one case per privileged fact', () => {
  // EACH CASE IS ONE FACT ON AN OTHERWISE CLEAN HOST, which is what makes them independent: a mutant
  // that drops one branch turns exactly one of these red, and a reader of a failure knows which fact
  // stopped being read rather than that "layer one broke".
  const cases: {
    readonly what: string
    readonly overrides: Partial<RuntimeRoleFacts>
    readonly says: RegExp
    readonly flag: string | undefined
  }[] = [
    {
      what: 'a SUPERUSER connection',
      overrides: { connectionIsSuperuser: true },
      says: /SUPERUSER/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'a BYPASSRLS connection',
      overrides: { connectionBypassesRls: true },
      says: /BYPASSRLS/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'a REPLICATION connection, which no flag admits',
      overrides: { connectionCanReplicate: true },
      says: /REPLICATION/,
      flag: undefined,
    },
    {
      what: 'a role reaching the operating system, which no flag admits',
      overrides: { osReachingRolesTheConnectionHolds: ['pg_execute_server_program'] },
      says: /operating system/,
      flag: undefined,
    },
    {
      what: 'a role that can SET ROLE to a bypassing role [K8]',
      overrides: { bypassingRolesTheConnectionCanBecome: ['admin_role'] },
      says: /bypass row security/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'membership in the owner of a protected relation [K2, K3]',
      overrides: { relationsOwnedByConnection: ['bo.invoices'] },
      says: /FORCE ROW LEVEL SECURITY does not bind a member/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'a relation owned by a bypassing role',
      overrides: { relationsWithBypassingOwner: ['bo.invoices'] },
      says: /policies are inert for that owner/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'a view owned by a bypassing role [M12]',
      overrides: { viewsWithBypassingOwner: ['bo.all_invoices'] },
      says: /views owned by a bypassing role/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'a function owned by the serving role or a bypassing one',
      overrides: { functionsOwnedByConnectionOrBypassing: ['bo.helper()'] },
      says: /SECURITY DEFINER among them/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'CREATE on a schema this document reads',
      overrides: { schemasTheConnectionCanCreateIn: ['bo'] },
      says: /plant a relation, a view or an operator/,
      flag: 'acknowledgeNoBackofficeBackstop',
    },
    {
      what: 'a ledger privilege, where an INSERT IS opening a session [K9]',
      overrides: {
        ledgerPrivilegesTheConnectionHolds: ['"central"."sol_platform_sessions":SELECT'],
      },
      says: /on the platform session ledger, which expects no privilege at all/,
      flag: 'acknowledgeServingRoleOwnsAuditChain',
    },
    {
      // THE OTHER HALF OF THE PARTITION. `SELECT` on this same table is the posture WRM-11 asks for
      // and is asserted clean in its own group below; `INSERT` is the privilege whose absence is what
      // makes the append function a boundary rather than a convention.
      what: 'an INSERT on a chain table, which appends past WRM-11 own function',
      overrides: {
        ledgerPrivilegesTheConnectionHolds: ['"bo"."worm_ledger":INSERT'],
      },
      says: /where WRM-11 requires SELECT and nothing else/,
      flag: 'acknowledgeServingRoleOwnsAuditChain',
    },
    {
      // Unreachable while the probe and this partition are assembled from the same two constants,
      // which is exactly why it is tested: the day they stop being, this is the case that says so,
      // and the alternative was a privilege on the audit trail silently dropped.
      what: 'a privilege row naming neither half, which is sol disagreeing with itself',
      overrides: {
        ledgerPrivilegesTheConnectionHolds: ['"bo"."somebody_elses_table":UPDATE'],
      },
      says: /the probe's subject and this verdict's partition disagree/,
      flag: undefined,
    },
  ]

  for (const { what, overrides, says, flag } of cases) {
    test(`${what} is one finding, named`, ({ assert }) => {
      const found = layerOneOf(overrides)
      assert.lengthOf(found, 1, JSON.stringify(found.map((f) => f.fact)))
      assert.match(found[0]!.fact, says)
      assert.equal(found[0]!.flag, flag)
    })

    test(`${what} REFUSES the boot`, ({ assert }) => {
      // Fail-closed, which is ISO-15's posture and the half a flag does not change: a fact with no
      // flag cannot be acknowledged at all, and a fact with one still refuses until the host sets it.
      assert.throws(
        () => assertRuntimeRoleShape(facts(overrides), CONFIG, SUBJECT),
        /Refusing to boot/
      )
    })

    if (flag !== undefined) {
      test(`${what} boots with its flag, and comes back as acknowledged`, ({ assert }) => {
        // The flag admits and does not silence: the finding is RETURNED so the provider can warn and
        // the doctor can list it. A flag that made the fact disappear would be a host that declined a
        // guarantee with nothing left saying so, which is the shape `11-config-boot.md`'s CFG-05
        // refuses.
        const flagged = { ...CONFIG, [flag]: true } as unknown as MultitenancyConfig
        const acknowledged = assertRuntimeRoleShape(facts(overrides), flagged, SUBJECT)
        assert.lengthOf(acknowledged, 1)
        assert.match(acknowledged[0]!, says)
      })

      test(`${what} is NOT admitted by the other flag`, ({ assert }) => {
        // The two flags are not interchangeable and this is what holds that. `06-isolation.md` gives
        // the policy flag the backstop's own postures and gives the chain flag the audit chain and the
        // session ledger, which are different decisions by different people: a host that accepted one
        // has not accepted the other.
        const other =
          flag === 'acknowledgeNoBackofficeBackstop'
            ? 'acknowledgeServingRoleOwnsAuditChain'
            : 'acknowledgeNoBackofficeBackstop'
        const wrong = { ...CONFIG, [other]: true } as unknown as MultitenancyConfig
        assert.throws(
          () => assertRuntimeRoleShape(facts(overrides), wrong, SUBJECT),
          /Refusing to boot/
        )
      })
    } else {
      test(`${what} has NO flag, so no configuration admits it`, ({ assert }) => {
        // Said in the refusal's own words, because a reader who went looking for a flag should be told
        // there is none rather than conclude they missed it: it is not a weaker posture sol can offer,
        // it is the guarantee absent.
        const both = {
          ...CONFIG,
          acknowledgeNoBackofficeBackstop: true,
          acknowledgeServingRoleOwnsAuditChain: true,
        } as unknown as MultitenancyConfig
        assert.throws(
          () => assertRuntimeRoleShape(facts(overrides), both, SUBJECT),
          /Refusing to boot/
        )
        assert.match(layerOneOf(overrides)[0]!.fact, says)
      })
    }
  }

  test('SELECT on the chain tables is WRM-11 SATISFIED and is not a finding at all', ({
    assert,
  }) => {
    // THIS IS THE CASE THE CONTRADICTION OF 2026-11-05 GOT BACKWARDS, and it is the reason the
    // partition exists. `13-audit-worm.md`'s WRM-11 REQUIRES the serving role to hold `SELECT` on the
    // chain tables: that is how the application reads its own audit log through the read-only tenant
    // policy, and case E2-P11 of `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt` calls it
    // the boot read WRM-11 describes. Layer one used to compare all eight privilege names against one
    // flat subject and turn any hit into a finding, so a host that had done exactly what WRM-11 asks,
    // and gone to the trouble of a separate provisioning credential to do it, was met at boot by a
    // refusal about the posture it had just built. The only way past that refusal was to set
    // `acknowledgeServingRoleOwnsAuditChain`, declaring a fact about itself that was FALSE, and that
    // flag then admits the real defect for ever. A refusal that pushes a correct host into lying
    // about itself is worse than no refusal, which is why this test asserts an empty list and not a
    // kinder message.
    const correct = {
      ledgerPrivilegesTheConnectionHolds: [
        '"bo"."tenant_audit_logs":SELECT',
        '"bo"."worm_ledger":SELECT',
      ],
    }
    assert.deepEqual([...layerOneOf(correct)], [])
    assert.deepEqual([...assertRuntimeRoleShape(facts(correct), CONFIG, SUBJECT)], [])
  })

  test('the two halves are judged apart, so one host can be right about one and wrong about the other', ({
    assert,
  }) => {
    // The partition is only worth having if it SEPARATES, and a single fixture holding both halves is
    // what shows it does: the chain tables carry exactly what WRM-11 asks and the session ledger
    // carries a privilege it should not, so precisely one finding comes back and it is the session
    // one. Before the split this host produced one finding naming "the platform session ledger" over
    // a subject that also held the chain tables, so an operator read the right sentence about the
    // wrong object and went looking in a table that was correctly configured.
    const mixed = layerOneOf({
      ledgerPrivilegesTheConnectionHolds: [
        '"bo"."tenant_audit_logs":SELECT',
        '"bo"."worm_ledger":SELECT',
        '"central"."sol_platform_session_closures":DELETE',
      ],
    })
    assert.lengthOf(mixed, 1, JSON.stringify(mixed.map((f) => f.fact)))
    assert.match(mixed[0]!.fact, /on the platform session ledger/)
    assert.include(mixed[0]!.fact, '"central"."sol_platform_session_closures":DELETE')
    // The sentence names the session ledger and NOTHING about the chain tables, which is the half the
    // old message got wrong even when its verdict happened to be right.
    assert.notInclude(mixed[0]!.fact, 'tenant_audit_logs')
    assert.notInclude(mixed[0]!.fact, 'worm_ledger')
  })

  test('a chain table write and a session privilege are TWO findings, not one', ({ assert }) => {
    // Two halves, two sentences, so an operator with both problems fixes both: the chain table needs
    // its write revoked and the session ledger needs its grant removed, and those are different
    // commands against different objects owned by potentially different roles.
    const both = layerOneOf({
      ledgerPrivilegesTheConnectionHolds: [
        '"bo"."tenant_audit_logs":UPDATE',
        '"central"."sol_platform_sessions":INSERT',
      ],
    })
    assert.lengthOf(both, 2, JSON.stringify(both.map((f) => f.fact)))
    assert.isTrue(both.every((f) => f.flag === 'acknowledgeServingRoleOwnsAuditChain'))
  })

  test('every privilege name but SELECT is a chain finding, by difference and not by a list', ({
    assert,
  }) => {
    // THE SET DIFFERENCE IS THE MECHANISM AND THIS IS WHAT HOLDS IT. WRM-11 names four writes
    // explicitly, so a verdict written as a list of four would admit `REFERENCES`, `TRIGGER` and
    // `MAINTAIN` in silence, and would admit a ninth name the day a major adds one. Driving every
    // member of the engine's own privilege vocabulary through it is the only way to see that the rule
    // is "SELECT and nothing else" rather than "not these four", and `TRIGGER` is the one that makes
    // the difference matter: a trigger on a chain table intercepts the append the function computes.
    for (const privilege of TABLE_PRIVILEGE_CANDIDATES) {
      const found = layerOneOf({
        ledgerPrivilegesTheConnectionHolds: [`"bo"."worm_ledger":${privilege}`],
      })
      if (privilege === 'SELECT') {
        assert.lengthOf(found, 0, `SELECT is what WRM-11 asks for: ${JSON.stringify(found)}`)
      } else {
        assert.lengthOf(found, 1, `${privilege} must be a finding: ${JSON.stringify(found)}`)
        assert.match(found[0]!.fact, /where WRM-11 requires SELECT and nothing else/)
        assert.include(found[0]!.fact, privilege)
      }
    }
  })

  test('two facts are two findings, and the refusal names both', ({ assert }) => {
    // The decider collects rather than returning at the first, which matters for the operator: a host
    // with three problems should learn all three from one boot rather than three boots.
    const both = layerOneOf({ connectionIsSuperuser: true, connectionCanReplicate: true })
    assert.lengthOf(both, 2)
    const error = (() => {
      try {
        assertRuntimeRoleShape(
          facts({ connectionIsSuperuser: true, connectionCanReplicate: true }),
          CONFIG,
          SUBJECT
        )
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.match((error as Error).message, /SUPERUSER/)
    assert.match((error as Error).message, /REPLICATION/)
  })
})

test.group('ISO-15 layer two, one case per axis', () => {
  test('axis 1: a role catalog column that VANISHED is a finding', ({ assert }) => {
    // This is the direction an engine upgrade breaks things in, and the reason layer two exists at
    // all. `ROLE_ATTRIBUTE_VERDICTS` is keyed on column names; if PostgreSQL removes or renames one,
    // sol's read stops asking the question it was recorded as asking and answers false for it,
    // silently. So a missing column refuses rather than reads as "no such attribute".
    const short = Object.keys(ROLE_ATTRIBUTE_VERDICTS).slice(1)
    const found = layerTwoOf({ roleColumns: short })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /pg_authid|pg_roles|column/i)
  })

  test('axis 1: an UNKNOWN role catalog column is a finding too', ({ assert }) => {
    // Both directions, because a new attribute is a new capability nobody adjudicated. A role
    // attribute PostgreSQL adds in a future major could confer exactly what ISO-15 is about, and a
    // comparison that only noticed removals would pass that upgrade in silence.
    const extra = [...Object.keys(ROLE_ATTRIBUTE_VERDICTS), 'rolsomethingnew']
    const found = layerTwoOf({ roleColumns: extra })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /rolsomethingnew/)
  })

  test('axis 1: the auth member catalog is its own comparison', ({ assert }) => {
    // Two catalogs and two records, because `pg_auth_members` gained columns in PostgreSQL 16 that
    // changed what a membership CONFERS, which is axis 2's whole subject.
    const found = layerTwoOf({
      authMemberColumns: [...Object.keys(AUTH_MEMBER_VERDICTS), 'newcol'],
    })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /newcol/)
  })

  test('axis 2: a membership is a finding, and it says how it was reached', ({ assert }) => {
    // Membership is layer two's and not layer one's unless the role is bypassing or owns something,
    // because what a membership confers depends on the catalog columns axis 1 just checked.
    const found = layerTwoOf({ memberships: [{ roleName: 'reporting_role', canSetRole: true }] })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /reporting_role/)
  })

  test('axis 3: a pinned role the record does not carry is a finding', ({ assert }) => {
    // The predefined roles are the ones that reach the operating system and read all data, and the set
    // grows between majors. A role the server pins that sol's record has never adjudicated is exactly
    // the upgrade ISO-16 pins the major for.
    const found = layerTwoOf({ pinnedRoles: [...PINNED_ROLES_17, 'pg_something_new'] })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /pg_something_new/)
  })

  test('axis 3: a pinned role that vanished is a finding', ({ assert }) => {
    const found = layerTwoOf({ pinnedRoles: PINNED_ROLES_17.slice(1) })
    assert.isAbove(found.length, 0)
  })

  test('axis 4: a definer function this role may execute is a finding', ({ assert }) => {
    // A definer function runs with its OWNER's authority, so one this role can call is a hole whatever
    // its own privileges are. This is the axis the decision of 2026-09-18 narrowed: the subject is the
    // definer functions a relation CARRIES rather than declares, because a trigger function owned by a
    // bypassing role returns another tenant's data from an ordinary insert.
    const found = layerTwoOf({
      definerFunctions: [{ signature: 'app.helper(text)', proconfig: '' }],
    })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /app\.helper/)
  })

  test('axis 6: a role-level setting is a finding, and a named one says what it confers', ({
    assert,
  }) => {
    // `ALTER ROLE ... SET` outlives every transaction, so a setting on the serving role is a standing
    // change to how its statements resolve. A finding about one of the adjudicated names is widened
    // with what that setting DOES, because a reader meeting `search_path` in a refusal needs to know
    // why it matters and not only that nobody declared it.
    const found = layerTwoOf({ roleSettingNames: ['search_path'] })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /search_path/)
    assert.match(found[0]!.fact, /This setting matters because/)
  })

  test('axis 6: an unadjudicated setting is still a finding, without the widening', ({
    assert,
  }) => {
    const found = layerTwoOf({ roleSettingNames: ['some.custom_setting'] })
    assert.isAbove(found.length, 0)
    assert.match(found[0]!.fact, /some\.custom_setting/)
    assert.notMatch(found[0]!.fact, /This setting matters because/)
  })

  test('every layer-two finding is reported AFTER layer one', ({ assert }) => {
    // The order is ISO-15's fail posture: what the role can do comes before whether sol's reads still
    // mean what they meant, because an operator reading a refusal should meet the actionable fact
    // first.
    const mixed = findings({ connectionIsSuperuser: true, roleSettingNames: ['search_path'] })
    assert.lengthOf(mixed, 2)
    assert.equal(mixed[0]!.layer, 'one')
    assert.equal(mixed[1]!.layer, 'two')
  })
})
