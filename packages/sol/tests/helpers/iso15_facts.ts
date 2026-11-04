import { PLANE_ROW_SCOPE } from '../../src/isolation/plane_row_scope.js'
import {
  PLATFORM_CLAIM_FUNCTION,
  PLATFORM_READ_FUNCTIONS,
} from '../../src/isolation/platform_read_functions.js'
import {
  AUTH_MEMBER_VERDICTS,
  PINNED_ROLES_17,
  ROLE_ATTRIBUTE_VERDICTS,
} from '../../src/isolation/runtime_role_shape.js'

/**
 * What ISO-15's boot reads answer on a host built the way ISO-15 requires.
 *
 * It is the fixture the review's own run calls clean, [K1]: layer one answers no fact at all and each
 * axis of layer two answers its recorded set [E1-2a, E1-3c, E1-4a, E1-5a, E5-T7]. Every unit spec that
 * drives `verifyRowScopeBackstop` or `assertIsolationPreconditions` needs it, because ISO-15 now runs
 * behind that choke and a stand-in that does not answer these statements is not a clean host: it is a
 * host whose role catalog has no columns, which layer two refuses in the VANISHED direction and
 * rightly so.
 *
 * IT LIVES IN ONE FILE BECAUSE TWO COPIES WOULD DRIFT IN THE DIRECTION THAT HIDES THINGS. The recorded
 * sets are sol's, so a fixture that answered its own list of role attributes would pass layer two by
 * agreeing with itself rather than with the record, and the day somebody adds a verdict to
 * `ROLE_ATTRIBUTE_VERDICTS` the fixture would silently stop exercising the comparison at all. Reading
 * the record's own keys back is what keeps these answers a HOST and not a second copy of the
 * expectation.
 *
 * WHAT IT DELIBERATELY DOES NOT DO is let a spec drive a dirty host by editing a literal. The
 * refusals are driven in `runtime_role_verdict.spec.ts` against the decider directly, which takes its
 * facts as an argument and needs no database at all; that is the split ISO-15's guard field asks for
 * when it wants "a boot spec per fact and per axis", because a comparison reachable only through a
 * stand-in database would have one spec for every axis at once.
 */

/** The clean layer-one row: no privileged fact, in the shape the statement projects. */
export const ISO15_CLEAN_LAYER_ONE = {
  connectionIsSuperuser: false,
  connectionBypassesRls: false,
  connectionCanReplicate: false,
  relationsOwnedByConnection: [],
  relationsWithBypassingOwner: [],
  viewsWithBypassingOwner: [],
  functionsOwnedByConnectionOrBypassing: [],
  schemasTheConnectionCanCreateIn: [],
  bypassingRolesTheConnectionCanBecome: [],
  ledgerPrivilegesTheConnectionHolds: [],
  osReachingRolesTheConnectionHolds: [],
} as const

/**
 * Answer one of ISO-15's statements, or `undefined` when the SQL is not one of them.
 *
 * `undefined` AND NOT AN EMPTY RESULT, which is the one thing this helper has to get right. A stand-in
 * that answered every unknown statement with no rows would make ISO-15's reads indistinguishable from
 * a read that found nothing, which is precisely the conflation the invariant refuses at boot. So a
 * caller chains this before its own branches and falls through when it answers `undefined`, and a
 * statement neither side recognises stays the caller's problem rather than becoming a silent pass.
 *
 * The matching is on fragments each statement alone carries, in the order a reader should check them:
 * the layer-one projection by its first aliased column, then the three axes whose statements name a
 * catalog nothing else here reads.
 */
export function answerIso15(
  sql: string,
  bindings: readonly unknown[]
): { rows: Array<Record<string, unknown>> } | undefined {
  // Layer one, recognised by an alias no other statement in this package projects.
  if (sql.includes('"connectionIsSuperuser"')) {
    return { rows: [{ ...ISO15_CLEAN_LAYER_ONE }] }
  }

  // ISO-17's reference derivation, answered as a host whose keys are correct: NO findings at all.
  //
  // THE FRAGMENT IS THE BINDING THIS STATEMENT ALONE CARRIES, which is the lesson this file already
  // records twice, about axis 4 and the plane-function read and then about the privilege trial and
  // layer one. A fragment like `pg_constraint` or `reference-without-tenant` would match more than one
  // statement or match this module's own prose; `AS sol_declared(...)` is the substitution sol makes
  // to the carried body and exists nowhere else.
  //
  // AN EMPTY ANSWER IS A REAL ANSWER HERE and not a stand-in shrug: ISO-17 is a total read whose
  // subject on a correct host produces nothing, which is what its own `Additive or breaking` field
  // measured about the only corpus this design has. A fixture that answered findings would make every
  // spec in this package boot through a refusal, and a spec that WANTS a finding drives
  // `deriveReferenceFindings` directly, where the kind is the input rather than a row to parse.
  if (sql.includes('AS sol_declared(relname, tenant_col, tenant_null)')) {
    return { rows: [] }
  }

  // ISO-16's version read. 170003 and not a round 170000, because the fixture should look like a
  // cluster somebody actually runs and because the refusal quotes the number it read: a spec asserting
  // on that sentence then pins the digits the engine would have given rather than a placeholder.
  if (sql.includes('server_version_num')) {
    return { rows: [{ server_version_num: '170003' }] }
  }

  // ISO-16's privilege trial, one candidate per call. The fixture ACCEPTS every candidate, which makes
  // it a stock 17 cluster: the real trial learns the vocabulary by having the engine RAISE on a name it
  // does not know, and a stand-in cannot raise `22023` on behalf of a cluster it is not. So what this
  // branch stands in for is the accepting half only, and the rejecting half has no witness here. The
  // count comparison in the decider is what a unit spec drives directly, by handing it a shorter
  // accepted list, and that is the honest division between what a double can show and what cannot.
  if (sql.includes('has_table_privilege(current_user')) {
    return { rows: [{ held: true }] }
  }

  // Axis 1: the column list of whichever role catalog was asked about. The answer is the record's own
  // keys, so the comparison is against sol's record and not against a second list written here.
  if (sql.includes('pg_catalog.pg_attribute')) {
    const relation = String(bindings[0] ?? '')
    const names = relation.includes('pg_auth_members')
      ? Object.keys(AUTH_MEMBER_VERDICTS)
      : Object.keys(ROLE_ATTRIBUTE_VERDICTS)
    return { rows: names.map((column_name) => ({ column_name, type_name: 'bool' })) }
  }

  // Axis 3: the roles the server pins. The recorded set, because this fixture IS a stock cluster of
  // the recorded major; a spec that wants the refusal drives the decider directly.
  if (sql.includes('r.oid < 16384')) {
    return { rows: PINNED_ROLES_17.map((role_name) => ({ role_name })) }
  }

  // Axis 2: no membership, which is the permitted set on a correct host.
  if (sql.includes("'MEMBER')") && sql.includes('inherits_now')) {
    return { rows: [] }
  }

  // Axis 4: no definer function this role may execute outside the system schemas.
  //
  // THE FRAGMENT IS `has_function_privilege` AND NOT `p.prosecdef`, which ISO-09's plane-function
  // guard forced and which cost one red run to find. Both statements name `p.prosecdef`: axis 4 in
  // its WHERE clause and the plane-function read as an aliased column. Matched on the shared
  // fragment, this branch answered the plane-function read with no rows, and the guard then refused
  // every spec for functions that were "absent" on a fixture meant to have them. `has_function_
  // privilege` is axis 4's alone, because it is the question axis 4 asks.
  if (sql.includes('has_function_privilege')) {
    return { rows: [] }
  }

  // Axis 6, both halves: no role-level setting at all.
  if (sql.includes('r.rolconfig FROM pg_catalog.pg_roles')) {
    return { rows: [{ rolconfig: null }] }
  }
  if (sql.includes('pg_catalog.pg_db_role_setting')) {
    return { rows: [] }
  }

  // ISO-09's plane-function guard, answered as a host that ran the central-plane migration: all six
  // functions present, every one a definer with the pinned path, and the claim function's body
  // naming the claim the record declares. The claim is read OFF THE RECORD rather than typed, so a
  // rename moves this fixture with it and the comparison stays a comparison.
  if (sql.includes('p.prosecdef AS is_definer')) {
    const entry = PLANE_ROW_SCOPE.backoffice
    const claim =
      entry.rowScope && entry.platformReadClause.kind === 'admitted'
        ? entry.platformReadClause.claim
        : ''
    return {
      rows: PLATFORM_READ_FUNCTIONS.map((name) => ({
        name,
        is_definer: true,
        config: 'search_path=pg_catalog, pg_temp',
        body:
          name === PLATFORM_CLAIM_FUNCTION
            ? `SELECT NULLIF(current_setting('${claim}', true), '')`
            : 'BEGIN END',
      })),
    }
  }

  // The dependency read: no policy on this fixture's relations calls a function outside the plane's
  // own set. An empty answer is the right one here and not a silence, because the refusal it would
  // otherwise hide is about a function that IS there and is foreign, which is driven directly in
  // `plane_function_guard.spec.ts`.
  if (sql.includes('pg_catalog.pg_policy')) {
    return { rows: [] }
  }

  return undefined
}
