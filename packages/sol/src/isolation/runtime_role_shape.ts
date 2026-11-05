/**
 * ISO-15's layer two: the sets a boot compares the engine against, and the SQL that produces each.
 *
 * `06-isolation.md`'s ISO-15 has two layers and this module is the second. Layer one asks whether any
 * of a list of privileged facts is true, which is a denylist: a capability whose name is not on the
 * list is admitted in silence, and PostgreSQL's list of privileged names is its own to extend. The
 * hardening pass of 2026-09-17 measured that in three places at once, each a live bypass that every
 * layer-one read answered clean about, so layer two compares whole SETS, in BOTH directions, against
 * a set recorded per engine major.
 *
 * BOTH DIRECTIONS IS THE MECHANISM AND NOT A FLOURISH. An element observed and not recorded refuses
 * the boot, which is the obvious half. An element recorded and NOT observed refuses it too, because a
 * record that describes a cluster this is not has stopped being a comparison: that is what a
 * downgrade, a fork or a provider's trimmed catalog looks like, and a one-directional comparison is a
 * denylist with extra steps. Observed on the recorded attribute set with one column removed [E1-1e],
 * with the sets in agreement [E1-1f], and with a recorded column that has vanished [E1-1g].
 *
 * EVERY EXPRESSION HERE WAS RUN AS THE RUNTIME ROLE AGAINST POSTGRESQL 17.3 and is carried verbatim
 * from `_evidence/hardening-2026-09-17/engine/e1_iso15_allowlist.mjs` and
 * `e5_pinned_and_always.mjs`, which is why the SQL is a string in a declaration rather than a query
 * assembled at the call site: what those runs measured is these exact statements, and an edit that
 * reformats one is an edit to the thing the evidence is about. Three readings they paid for are
 * visible in the text and worth naming before anybody changes it. The pinned-role read is by OID and
 * not by the dependency catalog, because PostgreSQL 14 removed the pinned-dependency rows and that
 * read answers the empty set on 17.3 [E5-T1]. The attribute read takes its VALUES from `pg_roles` and
 * its COLUMN LIST from `pg_attribute`, because `pg_attribute` is readable to any role while
 * `pg_authid`'s rows are not [E5-T9]. And `current_user` is never schema-qualified, because
 * `pg_catalog.current_user` parses as a table reference and raises `42P01` [E5-T10]: every read here
 * qualifies its FUNCTIONS and leaves its keywords bare.
 *
 * AXIS 5 IS NOT HERE, and that is the user's decision of 2026-11-03 rather than an omission. Axis 5
 * compares the catalog grants the role holds that `PUBLIC` does not against the ACL state of a
 * freshly initialised cluster, and every managed provider differs from one, so RDS, Cloud SQL, Azure,
 * Neon and Supabase would refuse every boot until a baseline for that provider existed. Section 7's
 * decision 15 asks whose baseline that is and the user took the third option: land the five axes whose
 * recorded set is PostgreSQL's own and leave axis 5 to its own commit, declared in
 * `isolation-axis.debt.json` so the gap is a row somebody has to delete rather than a silence. What
 * that costs is written where a reader meets it, in that file: the third bypass the hardening pass
 * measured, `EXECUTE` on `pg_read_file` granted directly to the runtime role with no membership
 * anywhere, reads a server file while every layer-one read answers clean [E1-3d, E1-3e] and only axis
 * 5 names it [E1-3f].
 */

/**
 * What a recorded role-attribute column means for the runtime role.
 *
 * A CLOSED UNION AND NOT A BOOLEAN, which is the construct ISO-15 calls "a type where the bad state
 * has no representation": the `Record` below is keyed on the recorded column names, so a column that
 * carries no verdict does not compile, while the two-way comparison cannot admit a column that
 * carries no record. Between them there is no spelling for "PostgreSQL added an attribute and nobody
 * decided what it means".
 *
 * `irrelevant` carries a reason rather than being a bare tag, for the same purpose the whole bundle
 * uses written reasons for: the next reader needs to know that `rolinherit` was considered and
 * dismissed, not skipped.
 */
export type AttributeVerdict =
  | 'must-be-false'
  | 'must-be-true'
  | 'bounded'
  | { readonly irrelevant: string }

/**
 * The role-attribute columns 17.3 declares, each with what it means for a serving connection.
 *
 * Layer one adjudicates three of the seven booleans `pg_authid` declares [E1-1d]; this record
 * adjudicates all of them and everything else, which is the difference between the two layers in one
 * object. The five `must-be-false` entries are the attributes that end this document's guarantees:
 * `rolsuper` and `rolbypassrls` walk through every policy, `rolreplication` streams the write-ahead
 * log and takes base backups which carry every tenant's rows and which no policy governs, and
 * `rolcreaterole` and `rolcreatedb` are what let a role grant itself the first two.
 */
export const ROLE_ATTRIBUTE_VERDICTS = {
  rolsuper: 'must-be-false',
  rolbypassrls: 'must-be-false',
  rolreplication: 'must-be-false',
  rolcreaterole: 'must-be-false',
  rolcreatedb: 'must-be-false',
  rolcanlogin: 'must-be-true',
  rolconnlimit: 'bounded',
  rolvaliduntil: 'bounded',
  oid: { irrelevant: 'the catalog identifier, which says nothing about capability' },
  rolname: {
    irrelevant: 'the name, which ISO-13 reads for the designated set and which confers nothing',
  },
  rolinherit: {
    irrelevant:
      'whether memberships inherit without SET ROLE, which axis 2 reads per membership instead: a ' +
      'grant made WITH INHERIT FALSE still reaches its capability through SET ROLE [E1-2g], so this ' +
      'column is the wrong place to ask the question',
  },
  rolpassword: {
    irrelevant:
      'always null in pg_roles, which is the view this read takes its values from, and a credential ' +
      'is not a capability over tenant rows either way',
  },
  rolconfig: {
    irrelevant:
      'the role-level settings, which axis 6 reads and adjudicates per name: a verdict on the column ' +
      'as a whole could only ever be "it depends on the setting"',
  },
} as const satisfies Record<string, AttributeVerdict>

/**
 * The `pg_auth_members` columns, adjudicated separately because that catalog answers a different
 * question from `pg_authid`.
 *
 * AXIS 1 COMPARES THREE CATALOGS AND NOT ONE, which ISO-15 states and which a single record would
 * have quietly broken: PostgreSQL 16 put capability into THIS catalog's columns, `admin_option`,
 * `inherit_option` and `set_option`, rather than into `pg_authid`'s [E5-T8]. A capability can
 * therefore arrive as a column of a catalog an earlier version had no reason to read, and a record
 * keyed only on `pg_authid`'s names would report all seven of these as unadjudicated on every host,
 * which is a gate that reddens on a correct cluster and therefore a gate somebody silences.
 *
 * The three capability columns are `bounded` rather than `must-be-false`: a membership grant is not
 * wrong in itself, and WHAT it confers is axis 2's question, read per membership with `USAGE` and
 * `SET` beside `MEMBER` so the read says how each is reached.
 */
export const AUTH_MEMBER_VERDICTS = {
  admin_option: 'bounded',
  inherit_option: 'bounded',
  set_option: 'bounded',
  oid: { irrelevant: 'the catalog identifier' },
  roleid: { irrelevant: 'which role is granted, which axis 2 reads by reachability instead' },
  member: { irrelevant: 'who holds the grant, which axis 2 reads by reachability instead' },
  grantor: {
    irrelevant:
      'who made the grant, which is forensic rather than a capability, and which the hardening ' +
      'pass measured mattering for a different reason: on PostgreSQL 16 and later the CREATOR of a ' +
      'role is recorded as a member of it with admin option and the grantor of that automatic grant ' +
      'is the bootstrap superuser, so the serving role cannot revoke it [E2-P2, E2-P3]',
  },
} as const satisfies Record<string, AttributeVerdict>

/**
 * Which names a verdict record adjudicates, which is its keys and nothing else.
 *
 * An `irrelevant` verdict IS a verdict, so an irrelevant column is adjudicated: somebody looked at it
 * and wrote down why it carries no capability. What this function exists to keep out is the other
 * reading, where "adjudicated" means "carries a verdict other than irrelevant", under which every
 * catalog identifier column would be reported as unadjudicated on every host.
 *
 * It sits beside the records rather than beside the decider because ISO-16's baseline reads it too,
 * and a second copy of `Object.keys` is a second place for those two readings to diverge.
 */
export function adjudicatedNames(record: Record<string, AttributeVerdict>): readonly string[] {
  return Object.keys(record)
}

/**
 * The roles PostgreSQL 17 pins, which is the set a boot compares `oid < 16384` against.
 *
 * Fifteen names and not sixteen, which is the one place this record cannot be a plain comparison: the
 * sixteenth pinned role is the cluster's BOOTSTRAP SUPERUSER, whose name `initdb` chose, so it is
 * `postgres` on most clusters and something else on plenty. A recorded name for it would refuse every
 * cluster that chose differently, so the comparison excludes the role at OID 10 and names it in the
 * refusal instead. ISO-15 counts sixteen because it counted the observed set; this is the recorded
 * half of the same set with the one cluster-chosen member taken out.
 *
 * Eleven of these are outside every predicate layer one issues [E5-T4], which is the measurement that
 * makes axis 3 worth having: a predefined role a future PostgreSQL adds is a ROW and not a column, so
 * axis 1 cannot see it, and joined with axis 2 this read also says whether the runtime role holds it.
 */
export const PINNED_ROLES_17 = [
  'pg_checkpoint',
  'pg_create_subscription',
  'pg_database_owner',
  'pg_execute_server_program',
  'pg_maintain',
  'pg_monitor',
  'pg_read_all_data',
  'pg_read_all_settings',
  'pg_read_all_stats',
  'pg_read_server_files',
  'pg_signal_backend',
  'pg_stat_scan_tables',
  'pg_use_reserved_connections',
  'pg_write_all_data',
  'pg_write_server_files',
] as const

/**
 * The role-level setting names that must be adjudicated explicitly, with what each confers.
 *
 * Axis 6 exists because no read of layer one touches role-level settings at all, and the pass
 * measured why that matters: a non-superuser sets a role-level `search_path` on itself and it shows in
 * `rolconfig` [E1-5c], `session_preload_libraries` is `SUSET` and so a posture a host can be
 * provisioned into [E1-5e], and the PER-DATABASE default is absent from `rolconfig` altogether
 * [E1-5f], settable by a non-superuser on itself [E1-5g], and takes effect on the next session
 * [E1-5h]. So a boot that reads `rolconfig` alone is blind to half the axis, which is why the read
 * below is two statements.
 *
 * The permitted set is normally EMPTY: a serving role with no role-level settings at all is the
 * posture this axis wants, and every name here is one that would have to be declared.
 */
export const ADJUDICATED_ROLE_SETTINGS = {
  row_security: 'turning it off makes every policy in this document inert for this role',
  search_path:
    'it decides which schema an unqualified name resolves to, which is the mutant M7a shape ' +
    'applied to the serving connection rather than to a definer function',
  role: 'it makes every session start as another role, which is SET ROLE performed by configuration',
  session_authorization:
    'it moves session_user, which is the one variable ISO-13 designated-connection clause rests on',
  default_transaction_read_only:
    'it changes what a transaction may do before any sol code runs, so a write path refuses for a ' +
    'reason no sol refusal names',
  session_preload_libraries:
    'it loads code into every session of this role, which is arbitrary execution inside the serving ' +
    'process and is SUSET rather than unreachable [E1-5d, E1-5e]',
} as const

/**
 * One axis of layer two: the statement that produces its observed set and what it is compared with.
 *
 * `sql` IS A MEMBER AND NOT A SIBLING TABLE, which is ISO-15's requirement that "an axis cannot be
 * typed without an expression feeding it". A declaration of six axes and a lookup of six statements
 * somewhere else is the axis declared twice, and the failure it buys is an axis whose comparison runs
 * against a set nothing produced, which reads at boot exactly like an axis that passed.
 */
export interface RuntimeRoleAxis {
  /** What this axis is about, in one line, carried into the refusal. */
  readonly reads: string
  /** The statement that produces the observed set, run as the serving role. */
  readonly sql: string
  /** Why the recorded set is what it is, which is the sentence a refusal sends a reader to. */
  readonly why: string
}

// @sol-invariant ISO-15 record
// ISO-15's record: the five axes and their SQL, copied verbatim from the evidence of 2026-09-17.
// The sixth axis and the verdicts keyed on these names are what read it.
/**
 * ISO-15's layer two, as a record over the axes that land in this commit.
 *
 * THE KEYS ARE THE AXIS NUMBERS ISO-15 USES, so a reader moves between the invariant and this file
 * without a translation table, and the gap at `5` is visible rather than inferred. A mapped type over
 * these keys is what `RuntimeRoleShape` below is, so the verdict carries one answer per axis and an
 * axis added here with no verdict does not compile.
 */
export const RUNTIME_ROLE_SHAPE = {
  axis1: {
    reads: 'the role-attribute column set, read as a column list and not as columns',
    // The VALUES come from pg_roles and the COLUMN LIST from pg_attribute, because pg_attribute is
    // readable to any role while pg_authid's rows are not [E5-T9]. This is the axis that answers the
    // question directly: a role attribute IS a column of pg_authid, so a boot can notice that
    // PostgreSQL added one.
    sql: `SELECT a.attname::text AS column_name, t.typname::text AS type_name
FROM pg_catalog.pg_attribute a
JOIN pg_catalog.pg_type t ON t.oid = a.atttypid
WHERE a.attrelid = $1::pg_catalog.regclass
  AND a.attnum > 0
  AND NOT a.attisdropped
ORDER BY a.attname`,
    why:
      'a capability can arrive as a COLUMN of a role catalog, which is how PostgreSQL has added ' +
      'every attribute it has ever added. The same comparison runs over pg_auth_members, because ' +
      'PostgreSQL 16 put capability into THAT catalog columns, admin_option, inherit_option and ' +
      'set_option, rather than into pg_authid [E5-T8]',
  },

  axis2: {
    reads: 'every role the serving role is a member of, transitively, SET ROLE included',
    // The filter is REACHABILITY ITSELF and not a property of the target, which is the defect in the
    // form layer one uses: that one selects candidates on `rolsuper OR rolbypassrls`, so a role
    // carrying any other capability is outside it. Nothing can hide from this read. `MEMBER` is the
    // widest of the three spellings because it holds for a grant made WITH INHERIT FALSE, SET FALSE
    // whose holder can still grant itself SET through its admin option.
    sql: `SELECT r.rolname::text AS role_name,
       pg_catalog.pg_has_role(current_user, r.oid, 'USAGE') AS inherits_now,
       pg_catalog.pg_has_role(current_user, r.oid, 'SET') AS can_set_role,
       r.rolsuper, r.rolbypassrls, r.rolreplication
FROM pg_catalog.pg_roles r
WHERE r.rolname <> current_user
  AND pg_catalog.pg_has_role(current_user, r.oid, 'MEMBER')
ORDER BY 1`,
    why:
      'a predefined role a future PostgreSQL adds is a ROW and not a column, so axis 1 cannot stand ' +
      'in for this one. A role created for the purpose, carrying a real capability, is reached by ' +
      'the runtime role [E1-2b] while every read of layer one answers clean [E1-2c]. Its honest cost ' +
      'is measured too: a grant made WITH INHERIT FALSE, SET FALSE reaches no capability at all and ' +
      'is named anyway [E1-2f], so this axis over-reports rather than under-reports',
  },

  axis3: {
    reads: 'the set of roles the server itself pins',
    // BY OID AND NOT BY THE DEPENDENCY CATALOG. The semantic read, `pg_shdepend` where
    // `deptype = 'p'`, needs no constant and was refuted by running it: PostgreSQL 14 removed the
    // pinned-dependency rows, so on 17.3 there is not one such row in either pg_shdepend or pg_depend
    // and that read answers the empty set [E5-T1]. The threshold is a C constant with no projection
    // of its own [E5-T3], which is the case ISO-16 exists for and the reason ISO-16 is an invariant
    // rather than a sentence here.
    sql: `SELECT r.rolname::text AS role_name
  FROM pg_catalog.pg_roles r
 WHERE r.oid < 16384
   AND r.oid <> 10
 ORDER BY 1`,
    why:
      'compared against the recorded set for the major, a predefined role PostgreSQL ADDS refuses ' +
      'the boot before anyone asks whether the runtime role holds it, and joined with axis 2 the ' +
      'read also says whether it is held. Eleven of the sixteen roles 17.3 pins are outside every ' +
      'predicate layer one issues [E5-T4]. The role at OID 10 is excluded because it is the ' +
      'cluster bootstrap superuser, whose name initdb chose',
  },

  axis4: {
    reads: 'the SECURITY DEFINER functions the serving role may execute, in every schema',
    // IN EVERY SCHEMA, which is the widening of 2026-09-17 and was a live bypass rather than a
    // theoretical one: a definer function owned by a BYPASSRLS role, in a schema neither ISO-06 reads,
    // executable by the runtime role because PostgreSQL grants EXECUTE on a new function to PUBLIC
    // with no GRANT anybody writes, reads every tenant's rows past FORCE while every other read of
    // layer one answers clean [E1-4b, E1-4c, E1-4d].
    sql: `SELECT p.oid::pg_catalog.regprocedure::text AS signature,
       n.nspname::text AS schema_name,
       o.rolname::text AS owner_name,
       o.rolsuper AS owner_is_superuser,
       o.rolbypassrls AS owner_bypasses_rls,
       pg_catalog.pg_has_role(current_user, p.proowner, 'MEMBER') AS runtime_is_member_of_owner,
       p.proconfig::text AS proconfig
FROM pg_catalog.pg_proc p
JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
JOIN pg_catalog.pg_roles o ON o.oid = p.proowner
WHERE p.prosecdef
  AND pg_catalog.has_function_privilege(current_user, p.oid, 'EXECUTE')
  AND n.nspname NOT IN ('pg_catalog', 'information_schema')
ORDER BY 1`,
    why:
      'it is an allowlist of SIGNATURES and not a predicate over owners, and that is measured: the ' +
      'same construct owned by the relations own unprivileged owner reads zero rows, because FORCE ' +
      'binds that owner too, so no filter over the owner attributes separates the bypass from the ' +
      'safe helper and both appear in the read side by side [E1-4e, E1-4f]. What a declared ' +
      'function is tested by is the ATTRIBUTE half of the role test applied to pg_proc.proowner and ' +
      'not the whole of it, which is section 7 decision 16 answered by refusing its own ' +
      'recommendation: the ownership clause would refuse WRM-11 append functions, which are owned ' +
      'by the chain tables owner by design',
  },

  axis6: {
    reads: 'the role-level settings, which no read of layer one touches',
    // TWO STATEMENTS AND NOT ONE, because pg_roles.rolconfig projects pg_db_role_setting rows for
    // `setdatabase = 0` only, so the per-database settings are invisible to it [E1-5f]. They are
    // settable by a non-superuser on itself [E1-5g] and take effect on the next session [E1-5h].
    sql: `SELECT COALESCE(d.datname, '(all databases)') AS scope, s.setconfig
FROM pg_catalog.pg_db_role_setting s
LEFT JOIN pg_catalog.pg_database d ON d.oid = s.setdatabase
WHERE s.setrole = (SELECT r.oid FROM pg_catalog.pg_roles r WHERE r.rolname = current_user)
ORDER BY 1`,
    why:
      'every name=value pair is split and each name carries a verdict in ' +
      'ADJUDICATED_ROLE_SETTINGS; the permitted set is normally empty. A boot that read rolconfig ' +
      'alone would be blind to the per-database default, which is the half this statement exists for',
  },
} as const satisfies Record<string, RuntimeRoleAxis>

/**
 * One answer per axis, as the mapped type ISO-15 asks for.
 *
 * Keyed on {@link RUNTIME_ROLE_SHAPE}'s own keys, so an axis added to the declaration with no answer
 * in the verdict does not compile, and an answer for an axis the declaration does not carry does not
 * either. That is the half of the mechanism a comparison cannot provide for itself.
 */
export type RuntimeRoleShape = {
  readonly [Axis in keyof typeof RUNTIME_ROLE_SHAPE]: RuntimeRoleAxisVerdict
}

/**
 * What one axis answered, as a union whose arms cannot be confused for one another.
 *
 * ISO-16 ADDED THE SECOND ARM AND THE REASON IS THE WHOLE POINT OF IT. Axes 1, 3 and 5 compare against
 * a set recorded per engine major, so on a major sol records no baseline for they do not run. Written
 * as two empty arrays, "did not compare" and "compared and agreed" are the same value, which is
 * `01-diagnosis.md`'s R6 shape sitting in the answer a host reads to decide whether its backstop was
 * checked. Here the `notCompared` arm carries no difference at all, so no reader can take silence for
 * agreement, and it carries the major it has no set for because that is the number an operator acts on.
 *
 * WHAT READS THIS TYPE TODAY, stated rather than implied: the type system, and nothing else. The
 * findings and the lines `assertRuntimeRoleShape` returns are what the boot emits and the doctor
 * prints, and this projection was already declared and unread before ISO-16 touched it. That is an R4
 * shape in this very file and ISO-16 narrows it rather than closing it: the arm makes the bad state
 * unrepresentable for the reader this projection eventually gets, and the mechanism a host depends on
 * today is `engineAdjudicationLines`, which is read.
 */
export type RuntimeRoleAxisVerdict =
  | {
      readonly notCompared: false
      /** Observed and not recorded or declared: the boot refuses naming each. */
      readonly unadjudicated: readonly string[]
      /** Recorded and not observed: the boot refuses too, because the record describes another cluster. */
      readonly vanished: readonly string[]
    }
  | {
      readonly notCompared: true
      /** The major sol records no baseline for, which is why this axis has no answer. */
      readonly major: number
    }

/** The axis ids, so a refusal and a doctor line iterate the declaration rather than a second list. */
export const RUNTIME_ROLE_AXES = Object.keys(
  RUNTIME_ROLE_SHAPE
) as readonly (keyof typeof RUNTIME_ROLE_SHAPE)[]

/**
 * What ISO-15's two layers read, as the probe returns it and the decider takes it.
 *
 * IT IS DECLARED HERE AND NOT BESIDE THE DECIDER, which ABI-08 forced on this change's first golden
 * run: `probeRuntimeRoleShape` is published from `/isolation`, and a published signature naming a
 * declaration no entry publishes is what that gate refuses. It belongs beside the axes anyway, for
 * the reason the axes themselves are a record rather than six functions: this interface is the SHAPE
 * of what the declaration above produces, so a reader meets the statements and what they answer in
 * one file, and the decider in `unpublished/` is the only part that is a judgement rather than a
 * reading.
 */
/**
 * The audit subject, PARTITIONED BY WHAT PRIVILEGE THE SERVING ROLE IS SUPPOSED TO HOLD.
 *
 * This type exists because treating those two sets as one was a CONTRADICTION between two invariants
 * of this bundle, found on 2026-11-05 and not by a gate. Layer one read all eight names of
 * `TABLE_PRIVILEGE_CANDIDATES` against one flat `ledger` array and turned any hit at all into a
 * finding demanding `acknowledgeServingRoleOwnsAuditChain`. But `13-audit-worm.md`'s WRM-11 REQUIRES
 * the serving role to hold `SELECT` on the chain tables: that is how the application reads its own
 * audit log through the read-only tenant policy, and case E2-P11 of
 * `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt` calls it the boot read WRM-11 describes.
 * So a host that had done exactly what WRM-11 asks, and split the chain owner off, was met at boot by
 * a finding about the posture it had just built, and the only way past it was to declare the WEAK
 * posture with a flag that says the serving role owns the chain. A refusal that pushes a correct host
 * into declaring an incorrect fact about itself is worse than no refusal, because the flag it sets
 * then admits the real defect for ever.
 *
 * THE TWO HALVES EXPECT DIFFERENT THINGS, so they cannot share a verdict:
 *   `sessionLedger`  SCP-05's session ledger and its closures. The serving role expects NO privilege
 *                    on these at all. An `INSERT` here IS opening a platform session, past the
 *                    horizon the open function caps [K9], so every name held is a finding.
 *   `chainTables`    WRM-11's append-only chain tables. The serving role expects `SELECT` AND NOTHING
 *                    ELSE, in WRM-11's own words, with `INSERT`, `UPDATE`, `DELETE` and `TRUNCATE`
 *                    explicitly revoked. `SELECT` held is the invariant being satisfied; any other
 *                    name held is the finding.
 *
 * IT IS A DECLARATION AND NOT A DERIVATION, which is the footing `06-isolation.md`'s ledger rows took
 * for the plane a row claims. The two sets are built once, where the subject is assembled, from
 * `PLATFORM_SESSION_RELATIONS` and `IMMUTABLE_TABLES`; the verdict is handed the partition rather
 * than re-deriving it from the relation names it was given, because a second reader that matched on
 * `tenant_audit_logs` by name would be the axis spelt twice and would silently misjudge the day a
 * satellite adds a third chain table.
 */
export interface AuditChainSubject {
  /** SCP-05's session ledger and closures, qualified as the catalog returns them. */
  readonly sessionLedger: readonly string[]
  /** WRM-11's append-only chain tables, qualified as the catalog returns them. */
  readonly chainTables: readonly string[]
}

export interface RuntimeRoleFacts {
  /** Layer one: the privileged facts, each either false or naming what carries it. */
  readonly connectionIsSuperuser: boolean
  readonly connectionBypassesRls: boolean
  readonly connectionCanReplicate: boolean
  readonly relationsOwnedByConnection: readonly string[]
  readonly relationsWithBypassingOwner: readonly string[]
  readonly viewsWithBypassingOwner: readonly string[]
  readonly functionsOwnedByConnectionOrBypassing: readonly string[]
  readonly schemasTheConnectionCanCreateIn: readonly string[]
  readonly bypassingRolesTheConnectionCanBecome: readonly string[]
  readonly ledgerPrivilegesTheConnectionHolds: readonly string[]
  readonly osReachingRolesTheConnectionHolds: readonly string[]

  /** Layer two, axis 1: the column sets of the three role catalogs. */
  readonly roleColumns: readonly string[]
  readonly authMemberColumns: readonly string[]
  /** Layer two, axis 2: every role the serving role can reach, with how. */
  readonly memberships: readonly { readonly roleName: string; readonly canSetRole: boolean }[]
  /** Layer two, axis 3: the roles the server pins, excluding the bootstrap superuser. */
  readonly pinnedRoles: readonly string[]
  /** Layer two, axis 4: the definer functions this role may execute, by signature. */
  readonly definerFunctions: readonly { readonly signature: string; readonly proconfig: string }[]
  /** Layer two, axis 6: every role-level setting name, from both reads. */
  readonly roleSettingNames: readonly string[]

  /**
   * ISO-16: `server_version_num` as the engine reports it, read on this same connection.
   *
   * The engine's own integer and not a parsed `version()` string, because the string carries the
   * build triplet and the distribution's patch suffix and is not a number anybody should be deriving
   * a major from. It is required rather than optional: every caller of this interface reads it from a
   * live PostgreSQL connection inside `verify_row_scope_backstop.ts`'s `catalog === 'engine'` branch,
   * and under `sqlite-memory` neither layer runs at all, so an optional field would be an absence
   * nobody can reach standing in for a number every reader has.
   */
  readonly serverVersionNum: number
  /**
   * ISO-16: which of `TABLE_PRIVILEGE_CANDIDATES` this engine accepted, derived by trial.
   *
   * A derived set and not a recorded one, because `has_table_privilege` raises `22023` on a name the
   * engine does not know, so a vocabulary recorded for one major aborts the read on another instead of
   * reporting a difference. What is recorded is the COUNT this major should accept.
   */
  readonly tablePrivilegesAccepted: readonly string[]
}
// @sol-invariant-end ISO-15
