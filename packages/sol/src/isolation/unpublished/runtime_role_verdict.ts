import IsolationConfigException from '../../exceptions/unpublished/isolation_config_exception.js'
import type { MultitenancyConfig } from '../../types/config.js'
import {
  ADJUDICATED_ROLE_SETTINGS,
  RUNTIME_ROLE_SHAPE,
  type AuditChainSubject,
  type RuntimeRoleFacts,
} from '../runtime_role_shape.js'
import {
  PER_MAJOR_AXES,
  TABLE_PRIVILEGE_CANDIDATES,
  adjudicationOf,
  unadjudicatedEngineMessage,
  type EngineAdjudication,
} from '../engine_baselines.js'

/**
 * ISO-15's comparison and its refusal: what boot does with the sets `rls_boot_probe.ts` read.
 *
 * It is a pure function of the observed sets and the configuration, which is why it is here rather
 * than inside the probe: the probe's job is to issue the statements and this module's job is to decide,
 * and keeping them apart is what lets every case below be a unit test with no database. ISO-15's own
 * guard field asks for "a boot spec per fact and per axis", and a comparison that could only be
 * exercised against a live cluster would have one spec for all of them.
 *
 * THE COMPARISON IS A DIFFERENCE OF TWO SETS IN BOTH DIRECTIONS AND HAS NO PREDICATE TO FORGET, which
 * is the second of ISO-15's four forcing constructs and the reason layer two exists at all. Layer one
 * asks a list of questions, so a capability whose name is nobody asked about is admitted in silence,
 * and the hardening pass measured three such capabilities in one afternoon. A set difference cannot
 * have that shape: there is no question to leave out, only elements on one side or the other.
 *
 * WHERE THE FLAG REACHES AND WHERE IT DOES NOT is the part of this module worth reading before
 * changing it, and it is a split the pass of 2026-09-17 made and decision 13 re-answered. A fact about
 * the shared plane's POLICIES names that plane's own decline flag, because such a host runs the shared
 * plane on the type, the choke and the scan alone, which is the posture
 * `acknowledgeNoBackofficeBackstop` already declares. A fact about the OWNERSHIP of, or membership in
 * the owner of, the audit chain or SCP-05's ledger names its OWN flag,
 * `acknowledgeServingRoleOwnsAuditChain`, and never the shared plane's: a host that declined its row
 * policies has not thereby declined the integrity of its own audit trail, and a host that cannot split
 * its roles has not thereby declined its row policies. Every layer-two element outside the recorded and
 * declared sets names the axis and the element and refuses with no flag at all.
 */

/** One refusal, or one acknowledged weakening, as the decider produces them. */
export interface RuntimeRoleFinding {
  /** Which half of the invariant found it, carried so a doctor line can group them. */
  readonly layer: 'one' | 'two'
  /** What was found, in a sentence an operator can act on. */
  readonly fact: string
  /**
   * The flag that admits it, or `undefined` when there is none.
   *
   * `undefined` is a real answer here and not an absence folded into one: a layer-two element and a
   * fact about a non-declinable plane are both refusals with nothing to name, and a caller that
   * treated a missing flag as "admitted" would invert the whole invariant. The decider therefore
   * returns findings and the refusal below is what reads this field.
   */
  readonly flag: AcknowledgedBy | undefined
}

/**
 * The two flags layer one can name, as a closed union rather than a string.
 *
 * `AcknowledgementFlag` already ties these names to the configuration's keys at the type level; this
 * narrower union is what ties each FINDING to the right one of the two, which is the split that cost
 * the pass of 2026-09-17 four host classes when it first wrote the refusals with no flag at all.
 */
export type AcknowledgedBy =
  | 'acknowledgeNoBackofficeBackstop'
  | 'acknowledgeServingRoleOwnsAuditChain'

/** What the host declared it knows about, read from `isolation.runtimeRolePermitted`. */
function declaredEntries(config: MultitenancyConfig): readonly string[] {
  const permitted = config.isolation?.runtimeRolePermitted ?? []
  return permitted.map((entry) => entry.entry)
}

/**
 * Layer one's findings, in the order ISO-15's fail-posture field lists them.
 *
 * Each one names the fact, the object and the flag that admits it, and the two flags are assigned by
 * WHAT the fact is about rather than by where it was read. That is the whole content of the split: the
 * ownership of the chain tables and of the session ledger is the audit trail's integrity and nothing
 * to do with row policies, so it names its own flag and a host that set the other one is still
 * refused.
 */
function layerOne(facts: RuntimeRoleFacts, subject: AuditChainSubject): RuntimeRoleFinding[] {
  const out: RuntimeRoleFinding[] = []
  const policyFlag: AcknowledgedBy = 'acknowledgeNoBackofficeBackstop'
  const chainFlag: AcknowledgedBy = 'acknowledgeServingRoleOwnsAuditChain'

  // THE OWNERSHIP HALF READS THE UNION AND THAT IS NOT AN OVERSIGHT. Owning either half is the same
  // defect: a role that owns the session ledger can rewrite the record of who read across tenants,
  // and a role that owns a chain table can disable the trigger that seals it. The PRIVILEGE half
  // below is the only one that has to tell them apart, because it is the only one where the two
  // halves expect different answers.
  const ledger = [...subject.sessionLedger, ...subject.chainTables]

  if (facts.connectionIsSuperuser) {
    out.push({
      layer: 'one',
      fact: 'the serving connection role is a SUPERUSER, which walks through every row policy in this document and can drop any of them',
      flag: policyFlag,
    })
  }
  if (facts.connectionBypassesRls) {
    out.push({
      layer: 'one',
      fact: 'the serving connection role carries BYPASSRLS, so no policy on any plane is evaluated for it',
      flag: policyFlag,
    })
  }
  if (facts.connectionCanReplicate) {
    // NO FLAG, and the reason is that there is no weaker posture to declare: a replication connection
    // streams the write-ahead log and takes base backups, which carry every tenant's rows and which no
    // row policy governs at all. Observed: REPLICATION given to the runtime role opens a connection
    // that was refused before and answers IDENTIFY_SYSTEM [K11].
    out.push({
      layer: 'one',
      fact: 'the serving connection role carries REPLICATION, so it can stream the write-ahead log and take base backups, which carry every tenant rows and which no row policy governs',
      flag: undefined,
    })
  }
  if (facts.osReachingRolesTheConnectionHolds.length > 0) {
    // NO FLAG EITHER. These three grant command execution and server-file access as the database's own
    // operating-system account, which is a total bypass, and they carry no role attribute and no table
    // privilege that any other read would name (panel 3, attack-1). Observed: `COPY ... FROM PROGRAM`
    // runs an operating-system program once `pg_execute_server_program` is granted [K12].
    out.push({
      layer: 'one',
      fact: `the serving connection role holds or can become ${facts.osReachingRolesTheConnectionHolds.join(', ')}, which reach the operating system as the database own account`,
      flag: undefined,
    })
  }
  if (facts.bypassingRolesTheConnectionCanBecome.length > 0) {
    out.push({
      layer: 'one',
      fact: `the serving connection role can become ${facts.bypassingRolesTheConnectionCanBecome.join(', ')}, which bypass row security; SET ROLE reaches a capability a grant made WITHOUT INHERIT still confers [K8]`,
      flag: policyFlag,
    })
  }

  // THE OWNERSHIP FACTS, SPLIT BY SUBJECT. A relation of the audit chain or of SCP-05's ledger names
  // the chain's own flag; everything else on the shared plane names the plane's.
  const chainOwned = facts.relationsOwnedByConnection.filter((rel) => isChainRelation(rel, ledger))
  const planeOwned = facts.relationsOwnedByConnection.filter((rel) => !isChainRelation(rel, ledger))
  if (planeOwned.length > 0) {
    out.push({
      layer: 'one',
      fact: `the serving connection role is a member of the OWNER of ${planeOwned.join(', ')}, and FORCE ROW LEVEL SECURITY does not bind a member of the owner: that membership is the whole backstop gone [K2, K3]`,
      flag: policyFlag,
    })
  }
  if (chainOwned.length > 0) {
    out.push({
      layer: 'one',
      fact: `the serving connection role is a member of the OWNER of ${chainOwned.join(', ')}, which are the audit chain and the platform session ledger: request-path code can therefore disable a trigger or rewrite the record of who read across tenants`,
      flag: chainFlag,
    })
  }
  if (facts.relationsWithBypassingOwner.length > 0) {
    out.push({
      layer: 'one',
      fact: `${facts.relationsWithBypassingOwner.join(', ')} are owned by a role that is a superuser or bypasses row security, so their policies are inert for that owner`,
      flag: policyFlag,
    })
  }
  if (facts.viewsWithBypassingOwner.length > 0) {
    // A view owned by a superuser reads every tenant through a policy that answers zero rows to the
    // same role reading the table [M12], and the read names it [M12b].
    out.push({
      layer: 'one',
      fact: `${facts.viewsWithBypassingOwner.join(', ')} are views owned by a bypassing role, which read every tenant rows through a policy that returns none to the same role reading the table [M12]`,
      flag: policyFlag,
    })
  }
  if (facts.functionsOwnedByConnectionOrBypassing.length > 0) {
    out.push({
      layer: 'one',
      fact: `${facts.functionsOwnedByConnectionOrBypassing.join(', ')} are functions owned by the serving role or by a bypassing role, so a SECURITY DEFINER among them runs with that owner authority`,
      flag: policyFlag,
    })
  }
  if (facts.schemasTheConnectionCanCreateIn.length > 0) {
    out.push({
      layer: 'one',
      fact: `the serving connection role can CREATE in ${facts.schemasTheConnectionCanCreateIn.join(', ')}, so it can plant a relation, a view or an operator that this document reads`,
      flag: policyFlag,
    })
  }
  // THE PRIVILEGE FACTS, PARTITIONED BY WHAT THE SERVING ROLE IS SUPPOSED TO HOLD, corrected
  // 2026-11-05. One flat comparison over both halves of the subject was a contradiction between this
  // invariant and WRM-11, which requires the serving role to hold `SELECT` on the chain tables; the
  // reasoning is in `AuditChainSubject`'s own block and is not repeated here. What matters at this
  // line is that the two halves get two verdicts, and that each verdict's sentence names the half it
  // is about: the old one said "on the platform session ledger" over a subject that also carried
  // `tenant_audit_logs` and `worm_ledger`, so an operator reading it went looking in the wrong table.
  const held = partitionPrivileges(facts.ledgerPrivilegesTheConnectionHolds, subject)
  const sessionHits = held.session
  if (sessionHits.length > 0) {
    // `pg_read_all_data` and `pg_write_all_data` grant these with no GRANT that names the ledger, and
    // a direct INSERT then opens a ten-year session the open function would have capped [K9].
    out.push({
      layer: 'one',
      fact: `the serving connection role holds ${sessionHits.map((row) => row.row).join(', ')} on the platform session ledger, which expects no privilege at all, and an INSERT there IS opening a session, past the horizon cap the open function applies [K9]`,
      flag: chainFlag,
    })
  }

  // `SELECT` IS WHAT WRM-11 ASKS FOR AND IS NOT A FINDING. Everything else is, by set difference over
  // the engine's own privilege vocabulary rather than by a list of the four write names: a fifth name
  // a later major adds would be admitted in silence by a list and is caught by a difference, which is
  // the same reason `TABLE_PRIVILEGE_CANDIDATES` is trialled rather than assumed.
  const chainHits = held.chain.filter(
    (row) => !CHAIN_TABLE_EXPECTED_PRIVILEGES.includes(row.privilege)
  )
  if (chainHits.length > 0) {
    out.push({
      layer: 'one',
      fact: `the serving connection role holds ${chainHits.map((row) => row.row).join(', ')} on the audit chain tables, where WRM-11 requires SELECT and nothing else: a role that can INSERT a chain row directly appends past the one SECURITY DEFINER function allowed to, skipping the sequencing and the checksum it computes [E2-P11, E2-X13]`,
      flag: chainFlag,
    })
  }

  // A ROW BELONGING TO NEITHER HALF IS A REFUSAL WITH NO FLAG, and it is unreachable by construction
  // rather than merely unlikely: the probe cross-joins the privilege names against the very array
  // this partition is assembled from, so every row it returns names one half or the other. It is
  // judged anyway because that construction is a fact about another module, and the one thing this
  // function must not do with a privilege it cannot classify is drop it. Dropping it would be the R6
  // shape exactly: a privilege held on the audit trail, read successfully, and folded into the same
  // answer as a privilege nobody holds. There is no flag because a host cannot acknowledge its way
  // out of sol disagreeing with itself.
  if (held.unclassified.length > 0) {
    out.push({
      layer: 'one',
      fact: `the boot read returned ${held.unclassified.map((row) => row.row).join(', ')}, which names no relation of either half of the audit subject, so the probe's subject and this verdict's partition disagree and the privilege cannot be judged: this is a defect in sol and not a posture of the host`,
      flag: undefined,
    })
  }

  // WHAT THIS DELIBERATELY DOES NOT REPORT is a chain table on which the serving role holds NO
  // `SELECT`. WRM-11 wants that privilege present, so its absence means the application cannot read
  // its own audit log, but that is a function the host has lost and not a boundary it has crossed:
  // the failure is fail-closed, it surfaces as a privilege error on the first audit read, and making
  // it a boot refusal here would be a refusal on a state a real host sits in legitimately, namely one
  // that has not yet run the `create_audit_chain_append` migration. Four refusals of exactly that
  // shape were the six blocking findings of the round of 2026-09-17, and this is the same mistake
  // declined rather than repeated.
  return out
}

/** WRM-11's grant on a chain table, in its own words: `SELECT` and nothing else. */
const CHAIN_TABLE_EXPECTED_PRIVILEGES: readonly string[] = ['SELECT']

/** One row of {@link RuntimeRoleFacts.ledgerPrivilegesTheConnectionHolds}, read apart. */
interface HeldPrivilege {
  /** The row exactly as the probe returned it, which is what a finding quotes. */
  readonly row: string
  /** The qualified relation half, or `''` when the row carried no delimiter. */
  readonly relation: string
  /** The privilege half, or the whole row when it carried no delimiter. */
  readonly privilege: string
}

/**
 * The privileges the serving role holds, split into the two halves of the subject and a third bucket.
 *
 * THE MATCH IS ON A `relation:` PREFIX AND NOT ON SPLITTING AT A COLON, which is the one subtlety
 * here. The probe builds each row as `l.rel || ':' || p.priv`, where the relation half is a qualified
 * and quoted name carrying dots and quotes. Splitting on the last colon and comparing the left side
 * would work today and would break silently the day a relation name contains one, so the relation
 * this row is about is instead found by asking which declared name it begins with. That is also what
 * makes the third bucket possible, because a prefix search can fail and a split cannot: `slice` on a
 * `lastIndexOf` of -1 returns a truncated string that compares equal to nothing and reads as a clean
 * boot, which is how the first draft of this function classified every row of the existing spec's
 * fixture as "not held" and still went green.
 */
function partitionPrivileges(
  rows: readonly string[],
  subject: AuditChainSubject
): {
  readonly session: readonly HeldPrivilege[]
  readonly chain: readonly HeldPrivilege[]
  readonly unclassified: readonly HeldPrivilege[]
} {
  const session: HeldPrivilege[] = []
  const chain: HeldPrivilege[] = []
  const unclassified: HeldPrivilege[] = []

  const read = (row: string, relations: readonly string[]): HeldPrivilege | undefined => {
    const relation = relations.find((name) => row.startsWith(`${name}:`))
    return relation === undefined
      ? undefined
      : { row, relation, privilege: row.slice(relation.length + 1) }
  }

  for (const row of rows) {
    const asSession = read(row, subject.sessionLedger)
    if (asSession) {
      session.push(asSession)
      continue
    }
    const asChain = read(row, subject.chainTables)
    if (asChain) {
      chain.push(asChain)
      continue
    }
    unclassified.push({ row, relation: '', privilege: row })
  }

  return { session, chain, unclassified }
}

/**
 * Whether this relation is one whose ownership names the audit chain's flag rather than the plane's.
 *
 * It takes the ledger relations as an argument rather than importing them, so the caller passes the
 * same qualified names it probed with: the comparison is on the string the catalog returned, and a
 * second spelling assembled here would be the axis declared twice.
 */
function isChainRelation(relation: string, ledger: readonly string[]): boolean {
  const bare = relation.includes('.') ? relation.slice(relation.lastIndexOf('.') + 1) : relation
  if (ledger.some((name) => name === relation || name.endsWith(`.${bare}`))) return true
  return bare === 'tenant_audit_logs' || bare === 'worm_ledger'
}

/** The difference of two sets, in both directions, with the declared entries admitted. */
function compare(
  observed: readonly string[],
  recorded: readonly string[],
  declared: readonly string[]
): { unadjudicated: string[]; vanished: string[] } {
  const rec = new Set(recorded)
  const dec = new Set(declared)
  const obs = new Set(observed)
  return {
    unadjudicated: observed.filter((item) => !rec.has(item) && !dec.has(item)),
    vanished: recorded.filter((item) => !obs.has(item)),
  }
}

/**
 * Layer two's findings, one axis at a time, each comparing in both directions.
 *
 * AXIS 5 IS ABSENT AND THE ABSENCE IS DECLARED, not inferred: `RUNTIME_ROLE_SHAPE` carries five axes
 * and `isolation-axis.debt.json` carries the row that says the sixth is owed. A loop over the
 * declaration therefore cannot silently skip it, because there is nothing here to skip: the gap is in
 * a file somebody has to delete a row from.
 *
 * ISO-16 DECIDES WHETHER THREE OF THESE AXES RUN AT ALL, and the third answer is the one to read
 * before changing this function. Axes 1 and 3 compare against a set recorded per engine major, so on
 * a major sol records no baseline for there is no set to compare with. Comparing against another
 * major's set reports every element that major added or dropped and refuses under layer two's own
 * posture, which names no flag, so the version flag would have admitted the read and handed the host
 * straight to an unflaggable refusal: a host on PostgreSQL 16 would be told that `pg_maintain` has
 * vanished, a role 17 introduced. Skipping them in silence would be three of six comparisons
 * answering nothing while the boot reads clean. So the per-major axes DO NOT RUN, not running is a
 * value, and `assertRuntimeRoleShape` is where the host is told which axes are silent and why.
 */
function layerTwo(
  facts: RuntimeRoleFacts,
  config: MultitenancyConfig,
  adjudication: EngineAdjudication
): RuntimeRoleFinding[] {
  const declared = declaredEntries(config)
  const out: RuntimeRoleFinding[] = []
  const skipped: readonly string[] = adjudication.adjudicated ? [] : PER_MAJOR_AXES

  const say = (axis: keyof typeof RUNTIME_ROLE_SHAPE, result: ReturnType<typeof compare>): void => {
    // An axis ISO-16 took out does not produce findings, because an empty difference and a comparison
    // that never ran are the same value here and must not be. The caller reports the silence.
    if (skipped.includes(axis)) return
    for (const item of result.unadjudicated) {
      out.push({
        layer: 'two',
        fact: `${axis} (${RUNTIME_ROLE_SHAPE[axis].reads}) observed "${item}", which neither sol record nor isolation.runtimeRolePermitted adjudicates. ${RUNTIME_ROLE_SHAPE[axis].why}`,
        flag: undefined,
      })
    }
    for (const item of result.vanished) {
      // THE DIRECTION A ONE-WAY COMPARISON NEVER FAILS IN, and it is a refusal rather than a shrug: a
      // record that describes a cluster this is not has stopped being a comparison, which is what a
      // downgrade, a fork or a provider trimmed catalog looks like [E1-1g].
      out.push({
        layer: 'two',
        fact: `${axis} (${RUNTIME_ROLE_SHAPE[axis].reads}) records "${item}" and this cluster does not have it, so the recorded set describes a cluster this is not and has stopped being a comparison`,
        flag: undefined,
      })
    }
  }

  // THE PER-MAJOR AXES RUN INSIDE THIS BRANCH AND NOWHERE ELSE, which is ISO-16's whole subject:
  // `PINNED_ROLES_17` was compared against on every major, so a cluster that is not 17 was measured
  // against 17's answer, and the one place that could notice was the name of the constant. On an
  // adjudicated major the baseline's sets ARE those constants, so nothing about the comparison changes
  // on 17. On any other major there is no baseline to read and no comparison happens.
  //
  // THE BRANCH IS THE LIVE CONTROL AND `skipped` IS UNREACHABLE TODAY, which is a correction the
  // mutant campaign of 2026-11-03 forced on this comment rather than a nuance of it. This block first
  // claimed two controls of which "neither alone is enough"; M3 removed the `skipped` guard and
  // NOTHING fired, because the only axes that guard names are the only axes whose comparisons live in
  // here, so the branch already prevents every call it would have stopped. The claim was false and the
  // campaign is what said so.
  //
  // The guard stays, and what it is for is stated honestly: it is reachable only by a future edit that
  // writes a per-major axis's comparison OUTSIDE this branch, which is the one way ISO-16's defect
  // comes back, and on that edit the guard is the whole of what catches it. So it is a belt against a
  // shape this file does not have yet and not a second live control, and M3 is withdrawn as an
  // equivalent mutant with that reason recorded beside it.
  if (adjudication.adjudicated) {
    const baseline = adjudication.baseline
    say('axis1', compare(facts.roleColumns, baseline.roleColumns, declared))
    say('axis1', compare(facts.authMemberColumns, baseline.authMemberColumns, declared))
    say('axis3', compare(facts.pinnedRoles, baseline.pinnedRoles, declared))

    // ISO-16's second half: the privilege vocabulary is a TRIAL and the count is what is recorded. A
    // recorded vocabulary errors rather than reporting, because `has_table_privilege` raises `22023`
    // on a name the engine does not know, so a set recorded for 17 and evaluated on 16 aborts the read
    // on `MAINTAIN`. The trial is self-adjudicating on every major; the count is what makes its answer
    // falsifiable, so a major that adds or drops a privilege is a difference and not a silence.
    if (facts.tablePrivilegesAccepted.length !== baseline.tablePrivileges) {
      out.push({
        layer: 'two',
        fact:
          `the engine accepted ${facts.tablePrivilegesAccepted.length} of the ` +
          `${TABLE_PRIVILEGE_CANDIDATES.length} table privilege names sol tries ` +
          `(${facts.tablePrivilegesAccepted.join(', ')}), and major ${adjudication.major} records ` +
          `${baseline.tablePrivileges}. A privilege this cluster knows and sol does not try is one ` +
          `layer one cannot see the serving role holding, because a privilege PostgreSQL adds has no ` +
          `catalog row and no catalog column to be found in, which is why ISO-16 records the count`,
        flag: undefined,
      })
    }
  }
  // Axis 2's permitted set is normally EMPTY, so every legitimate membership a host grants is a
  // refusal until it is declared. That is the expensive case ISO-15 is honest about: a DBA running
  // `GRANT pg_read_all_stats TO app` to solve a monitoring problem arrives with no deploy and drains a
  // fleet pod by pod, so the entry is declarable on WHAT IT CONFERS rather than refused for naming a
  // role the server pins.
  say(
    'axis2',
    compare(
      facts.memberships.map((m) => m.roleName),
      [],
      declared
    )
  )
  say(
    'axis4',
    compare(
      facts.definerFunctions.map((f) => f.signature),
      [],
      declared
    )
  )
  say('axis6', compare(facts.roleSettingNames, [], declared))

  // AXIS 6'S NAMED SETTINGS CARRY WHAT THEY CONFER, because a reader meeting `search_path` in a
  // refusal needs to know what it does and not only that nobody declared it. The six names in
  // `ADJUDICATED_ROLE_SETTINGS` are the ones ISO-15 requires be adjudicated explicitly, so a finding
  // about one of them is widened here rather than left as a bare name.
  return out.map((finding) => {
    if (finding.layer !== 'two') return finding
    const named = Object.entries(ADJUDICATED_ROLE_SETTINGS).find(([name]) =>
      finding.fact.includes(`observed "${name}"`)
    )
    return named
      ? { ...finding, fact: `${finding.fact} This setting matters because ${named[1]}` }
      : finding
  })
}

/** Every finding, layer one first, which is the order ISO-15's fail posture lists them in. */
export function runtimeRoleFindings(
  facts: RuntimeRoleFacts,
  config: MultitenancyConfig,
  subject: AuditChainSubject
): readonly RuntimeRoleFinding[] {
  const adjudication = adjudicationOf(facts.serverVersionNum)
  return [...layerOne(facts, subject), ...layerTwo(facts, config, adjudication)]
}

/**
 * ISO-16's lines: which axes did not compare, and why, as the doctor prints them.
 *
 * ONE LINE PER AXIS AND ONE FOR THE FLAG, which is ISO-16's own sentence. The per-axis lines are the
 * half that matters, because "this axis did not compare" is the value the projection has to carry
 * instead of an empty difference: a host reading a clean report on an unadjudicated major would
 * otherwise have been told that three of layer two's six comparisons agreed, when they did not run.
 * The flag's line exists so the report names the decision rather than only its consequence.
 */
export function engineAdjudicationLines(adjudication: EngineAdjudication): readonly string[] {
  if (adjudication.adjudicated) return []
  return [
    ...PER_MAJOR_AXES.map(
      (axis) =>
        `  - [ISO-16] ${axis} (${RUNTIME_ROLE_SHAPE[axis].reads}) did not compare, because sol ` +
        `records no baseline for PostgreSQL major ${adjudication.major}. Not comparing is this ` +
        `axis's answer here and not an agreement.`
    ),
    `  - [ISO-16] isolation.acknowledgeUnadjudicatedEngineVersion is set, which is why those ` +
      `${PER_MAJOR_AXES.length} axes are silent on this host. sol read server_version_num ` +
      `${adjudication.serverVersionNum}. The other axes of ISO-15's layer two compare against sets ` +
      `that are not per-major and ran normally.`,
  ]
}

/**
 * ISO-15's refusal: fail-closed at boot, naming the fact, the object and the flag if there is one.
 *
 * It returns the findings a flag admitted, so the caller can warn about them and the doctor can list
 * them. That split is `11-config-boot.md`'s and ISO-06's between them: the refusal belongs here and
 * the emission belongs to the provider, because `assertIsolationPreconditions` takes the derived set
 * as its sole argument and no logger can travel into it.
 *
 * NO RELAXED POSTURE IN DEVELOPMENT OR TEST, per `11-config-boot.md`'s CFG-05, and the whole invariant
 * is conditioned on the three built-in PostgreSQL drivers: under `sqlite-memory` every plane answers
 * `none`, there are no roles, no row security and no definer functions, so both layers derive an empty
 * subject and the boot passes with no flag, which section 5's acceptance line requires. That condition
 * is the caller's, in `verify_row_scope_backstop.ts`, where the driver's own `protection` is already
 * being read.
 */
export function assertRuntimeRoleShape(
  facts: RuntimeRoleFacts,
  config: MultitenancyConfig,
  subject: AuditChainSubject
): readonly string[] {
  // ISO-16'S REFUSAL IS ITS OWN AND COMES FIRST, which is deliberate on both counts. Its own, because
  // routing it through the loop below would give it that refusal's opening sentence, and a host on
  // PostgreSQL 16 has not got a serving role that bypasses anything: it has an engine sol has not
  // adjudicated, which is a different thing and is why the invariant gives it a separate flag rather
  // than the shared plane's decline flag. First, because the comparisons underneath it are the ones
  // that cannot run, so judging them and then explaining why three of them said nothing is the wrong
  // order to meet this in.
  const adjudication = adjudicationOf(facts.serverVersionNum)
  if (
    !adjudication.adjudicated &&
    config.isolation?.acknowledgeUnadjudicatedEngineVersion !== true
  ) {
    throw new IsolationConfigException(
      `Refusing to boot: ${unadjudicatedEngineMessage(adjudication)}.`
    )
  }

  const findings = runtimeRoleFindings(facts, config, subject)
  const refused = findings.filter(
    (finding) => finding.flag === undefined || config[finding.flag] !== true
  )
  const acknowledged = findings.filter(
    (finding) => finding.flag !== undefined && config[finding.flag] === true
  )

  if (refused.length > 0) {
    const lines = refused.map((finding) => {
      const flag = finding.flag
        ? ` Set ${finding.flag}: true in config/multitenancy.ts to boot with this acknowledged.`
        : ' There is no flag for this: it is not a weaker posture sol can offer, it is the guarantee absent.'
      return `  - [layer ${finding.layer}] ${finding.fact}.${flag}`
    })
    throw new IsolationConfigException(
      `Refusing to boot: the role this application serves requests and jobs with can bypass or own ` +
        `the engine backstop every control in 06-isolation.md rests on.\n${lines.join('\n')}\n` +
        `What sol reads is the host own configuration as seen on the serving connection at this ` +
        `instant, which is the bound ISO-15 states for itself: against a party that can write the ` +
        `catalog this proves nothing, and nothing inside the cluster can. Split the serving role ` +
        `from the role that owns the relations, which is 20-execution.md eleventh ordering, or ` +
        `declare what you know about with isolation.runtimeRolePermitted, where each entry carries ` +
        `a required reason and is tested on what it confers over this deployment own relations.`
    )
  }

  return [
    ...engineAdjudicationLines(adjudication),
    ...acknowledged.map(
      (finding) =>
        `multitenancy: ${finding.fact}. The configuration sets ${String(finding.flag)}, so sol is ` +
        `booting with this acknowledged. node ace doctor reports it, and the re-read on the doctor ` +
        `schedule is what notices if the posture changes before the next boot.`
    ),
  ]
}
