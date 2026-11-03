/**
 * The database objects ISO-13's platform policies call, named once so three readers cannot disagree
 * about them.
 *
 * ISO-09's `platformReadClause` names this set, ISO-13's renderer creates exactly these functions,
 * and `guard.rls_guc_name` reads at boot which functions each derived relation's platform policy
 * depends on and refuses a policy that calls one the plane did not create. Three readers of one
 * array, which is what keeps the boot comparison from being a second list somebody maintains beside
 * the renderer's output.
 *
 * IT IS ITS OWN MODULE TO BREAK A CYCLE AND THAT IS THE ONLY REASON. `plane_row_scope.ts` names this
 * set in the record, and `plane_migration.ts` reads the record for each plane's setting while
 * creating these functions, so declaring the names in either of those two makes the pair import each
 * other. A third module both read is the cheapest break and it costs one file.
 */

/**
 * The six functions ISO-13's central-plane migration creates, in the order it creates them.
 *
 * The order is a dependency order and not an alphabet: the claim function is first because every
 * other body calls it, the resolver is second because the four public answers call it, and the four
 * answers follow. A reader changing this array has to keep that, which the renderer's own
 * `CREATE OR REPLACE` sequence depends on.
 */
export const PLATFORM_READ_FUNCTIONS = [
  /**
   * The ONE object whose body names the platform claim, which is section 7's decision 7 in its
   * platform half as the cross-tenant review decided it.
   *
   * Every other function calls this one rather than reading the setting itself, so the claim's name
   * lives in one database body and `guard.rls_guc_name` reads that body at boot. A renamed claim is
   * then a boot refusal rather than a fleet of policies reading a setting nothing sets, which is the
   * silent fail-closed failure ISO-09 exists to end.
   */
  'sol_platform_claim',

  /**
   * The resolver every answer below shares: it validates the claim and returns the session's granted
   * array, or raises `42501` naming which of the eight refusals it met.
   *
   * It is one function rather than a clause repeated in each answer, which diverges from ISO-13's
   * sentence that the designated-connection clause "is carried by all three functions a platform
   * claim reaches". The clause is carried by all three, through this one body, and the reason to
   * write it once is the reason that pass's own closing round found the clause missing from two of
   * the three in the first place: a check spelled three times is a check that can be present twice.
   */
  'sol_platform_session_resolve',

  /** The read answer a relation's platform policy calls, per grant and per relation. */
  'sol_platform_read_allowed',

  /** The answer for a relation whose model declared `platformRead: { denied }`. */
  'sol_platform_read_denied',

  /** The write answer an `unattributed` relation's INSERT and DELETE policies call. */
  'sol_platform_unattributed_write_allowed',

  /**
   * What both mints call before their first read.
   *
   * It exists because a row policy is not evaluated over a relation that yields no row, so without
   * it an expired, closed or undesignated session sweeping an empty relation reads zero rows and
   * raises nothing, which is this bundle's R6 shape arriving as a security answer.
   */
  'sol_platform_session_assert',
] as const

/** One of {@link PLATFORM_READ_FUNCTIONS}, as the type ISO-09's record names. */
export type PlatformReadFunctions = readonly (typeof PLATFORM_READ_FUNCTIONS)[number][]

/**
 * The function whose body carries the claim's name, which the boot guard reads the body of.
 *
 * It is derived from the array rather than written again, so the two cannot disagree, and it is
 * typed as a member of the array so a rename that misses one of them does not compile.
 */
export const PLATFORM_CLAIM_FUNCTION: (typeof PLATFORM_READ_FUNCTIONS)[number] =
  'sol_platform_claim'

/**
 * The two relations the resolver reads, created by `08-scope.md`'s SCP-05 central-plane migration.
 *
 * They are named here beside the functions because the boot guard and the renderer both need them
 * qualified with the central schema, and because the correction that put them there is worth one
 * sentence: SCP-05's own migration created them UNQUALIFIED, so they landed in whatever schema the
 * provisioning connection's `search_path` happened to head with. ISO-13's functions pin their path to
 * `pg_catalog, pg_temp` and qualify every name, which they cannot do against a relation whose schema
 * nobody chose, so this commit qualifies that migration too.
 */
export const PLATFORM_SESSION_RELATIONS = [
  'sol_platform_sessions',
  'sol_platform_session_closures',
] as const

/**
 * The relation the designated set lives in, written only by the provisioning connection.
 *
 * It is ISO-13's clause of 2026-09-18 and it is a relation rather than a configuration field because
 * what it holds is an operational decision a host revisits: `node ace sol:platform:designate` and
 * `--withdraw` are its writers, for the reason section 7's decision 9 gives about revocation, that an
 * act with no interface is performed with hand-written SQL by whoever has the owner's credentials.
 */
export const PLATFORM_DESIGNATED_ROLES = 'sol_platform_designated_roles'
