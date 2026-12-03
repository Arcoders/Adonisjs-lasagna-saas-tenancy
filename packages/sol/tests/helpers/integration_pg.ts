// The only module in this package that imports `pg`, and the adapter that lets an integration spec
// drive the writers sol PUBLISHES rather than hand-written SQL.
//
// WHY THE NARROW SURFACE IS THE POINT. `worm_ledger_writer.ts` takes its database through
// `WormQueryClient`, two methods wide, for the reason its own docblock gives: it must stay
// constructible in a process that has booted no application. That narrowness is what makes a real
// engine reachable here with no AdonisJS app at all, which is the user's decision of 2026-12-02 in
// one sentence: a thin harness, no app fixture. A `pg.Client` with `rawQuery` and `transaction`
// spelled onto it IS a `WormQueryClient`, so the real writer, the real canonicaliser and the real
// definer functions run against the real engine, and the ONE thing a unit fake cannot do becomes
// possible: w3 of this wave found `42804`, "structure of query does not match function result type",
// on all three appends, because the table columns are `char(64)` and the functions declared their OUT
// columns `text`, and every one of those claims was GREEN against the fake, since a fake has no
// result-type check.
//
// IT CREATES AND DROPS DATABASES AND ROLES. Each spec names its own scratch database and its own two
// roles, and the helper drops them at the start as well as at the end, because a run killed between
// the two leaves them behind and the next run must not inherit a half-built fixture. That is the same
// posture the engine probes take, and the reason the default target is a THROWAWAY cluster rather
// than anybody's 5432.
//
// THE OWNER IS NOT A SUPERUSER AND THAT IS THE WHOLE FIXTURE. WRM-11's claims are about privilege
// and row security, and both are vacuous for a superuser: `FORCE ROW LEVEL SECURITY` does not bind
// one, a revoke does not hold against one, and a probe run as `postgres` would report every claim
// green while measuring nothing. So the fixture creates an owner that is neither superuser nor
// `BYPASSRLS`, a separate runtime role, and asserts both facts out of `pg_roles` before any claim
// runs, which is what `_evidence/hardening-2026-09-17/engine/e2_chain_owner.mjs` established and
// what cases E2-P0 to E2-P13 measured the cost of.
import { Client } from 'pg'
import {
  clusterRefusal,
  clusterTargetFrom,
  describeTarget,
  toPgPlaceholders,
  type ClusterTarget,
} from './integration_policy.js'

/**
 * The shared schema and connection name this tier uses, and NEITHER is the production default.
 *
 * A fixture on `backoffice` proves that a statement which baked the name in lands in the right
 * place, which is the opposite of what ISO-10 asks. The connection name is arbitrary here and
 * named anyway: the writer takes one and this harness hands it a `getDb` that ignores it, so a
 * literal at each construction site would be four spellings of a value nothing reads.
 */
export const INTEGRATION_SHARED_SCHEMA = 'sol_it_shared'

/** The connection name the fixture's writers are constructed with. See the note above it. */
export const INTEGRATION_CONNECTION = 'sol_it_connection'

/** The two methods sol's chain writer asks of a database, which is all this adapter promises. */
export interface IntegrationQueryClient {
  rawQuery(
    sql: string,
    bindings?: readonly unknown[]
  ): Promise<{ rows: Array<Record<string, unknown>> }>
  transaction<T>(callback: (trx: IntegrationQueryClient) => Promise<T>): Promise<T>
}

/** One connected role, with the raw client beside the narrow surface a writer takes. */
export interface IntegrationRole {
  /** The role name, as `session_user` answers it. */
  readonly name: string
  /** The narrow client, which satisfies sol's own `WormQueryClient`. */
  readonly client: IntegrationQueryClient
  /** The outcome of a statement, for a claim that asserts a refusal rather than a value. */
  attempt(sql: string, bindings?: readonly unknown[]): Promise<AttemptOutcome>
}

/**
 * What one statement did, which is a VALUE and not an exception.
 *
 * `rows` and `count` are both here because of the inert-witness shape w4 of this wave paid for three
 * times in one file: a `BEFORE UPDATE FOR EACH ROW` trigger is not consulted about a statement that
 * matches no row, so an `UPDATE` against an empty table SUCCEEDS and reads exactly like a trigger
 * that permitted the write. A claim about a row-level control has to assert what it touched.
 */
export interface AttemptOutcome {
  /** `ok`, or the driver's SQLSTATE, or `error` when the driver gave none. */
  readonly outcome: string
  readonly detail: string
  readonly rows: Array<Record<string, unknown>>
  readonly count: number
}

/** The scratch cluster one spec owns, and the roles it may act as. */
export interface ChainFixture {
  readonly schema: string
  readonly database: string
  /** The non-superuser owner of the schema, the tables and the definer functions. */
  readonly owner: IntegrationRole
  /** The role the application would serve with: `SELECT` and `EXECUTE` and nothing else. */
  readonly runtime: IntegrationRole
  /** A superuser connection, for the two things only a superuser can do to a chain table. */
  readonly superuser: IntegrationRole
}

/** The refusal this tier exits 2 on, raised once by the runner before any spec is configured. */
export class IntegrationClusterUnreachable extends Error {
  readonly code = 'E_SOL_INTEGRATION_NO_CLUSTER'
  constructor(message: string) {
    super(message)
    this.name = 'IntegrationClusterUnreachable'
  }
}

function narrow(client: Client): IntegrationQueryClient {
  return {
    // `?` TO `$1` HERE AND NOWHERE ELSE, which is what makes a `pg.Client` a `WormQueryClient`.
    // Sol's raw statements are written for Lucid and Lucid takes `?`; the tier's first run came back
    // `42601` on the writer's own tail read for exactly that reason, and `toPgPlaceholders` carries
    // the measurement and the refusal it makes on a count mismatch.
    async rawQuery(sql, bindings = []) {
      const res = await client.query(toPgPlaceholders(sql, bindings.length), [
        ...bindings,
      ] as unknown[])
      return { rows: (res.rows ?? []) as Array<Record<string, unknown>> }
    },
    // A TRANSACTION AND NOT A SAVEPOINT, and the callback gets THIS client rather than a new one,
    // because `pg` has no transaction object: `BEGIN` and `COMMIT` are statements on the session.
    // That is exactly what sol's writer needs, since its whole append runs on one session and takes
    // a transaction-scoped advisory lock, which a second connection would not share.
    async transaction(callback) {
      await client.query('BEGIN')
      try {
        const out = await callback(narrow(client))
        await client.query('COMMIT')
        return out
      } catch (error) {
        await client.query('ROLLBACK')
        throw error
      }
    },
  }
}

function roleOf(name: string, client: Client): IntegrationRole {
  return {
    name,
    client: narrow(client),
    async attempt(sql, bindings = []) {
      try {
        const res = await client.query(toPgPlaceholders(sql, bindings.length), [
          ...bindings,
        ] as unknown[])
        return {
          outcome: 'ok',
          detail: '',
          rows: (res.rows ?? []) as Array<Record<string, unknown>>,
          count: res.rowCount ?? 0,
        }
      } catch (error) {
        const e = error as { code?: string; message?: string }
        return {
          outcome: e.code ?? 'error',
          detail: String(e.message ?? error)
            .replace(/\s+/g, ' ')
            .trim(),
          rows: [],
          count: 0,
        }
      }
    },
  }
}

/**
 * Connect to the maintenance database, or refuse with the target named.
 *
 * Exported for the runner, which calls it ONCE before configuring japa: a tier whose refusal fired
 * per spec would print it as many times as there are files and would already have been reported as
 * a pass by whatever ran first.
 */
export async function openCluster(
  env: Record<string, string | undefined> = process.env
): Promise<{ target: ClusterTarget; client: Client }> {
  const target = clusterTargetFrom(env)
  if (typeof target === 'string') throw new IntegrationClusterUnreachable(target)
  const client = new Client({
    host: target.host,
    port: target.port,
    user: target.user,
    database: target.database,
    // A SHORT TIMEOUT, because the failure this tier reports most often is "nothing is listening"
    // and the default is long enough that a reader assumes the suite hung.
    connectionTimeoutMillis: 4_000,
  })
  try {
    await client.connect()
  } catch (error) {
    await client.end().catch(() => {})
    throw new IntegrationClusterUnreachable(
      clusterRefusal(target, String((error as { message?: string }).message ?? error))
    )
  }
  return { target, client }
}

/**
 * Build one spec's fixture, run it, and drop everything the fixture created.
 *
 * `slug` names the database and the two roles, so two specs never share one and a leftover from a
 * killed run is dropped rather than adopted. Nothing here is cached between specs on purpose: a
 * shared fixture is a shared chain, and a chain whose contents depend on which spec ran first is a
 * fixture that cannot be reasoned about.
 */
export async function withChainFixture<T>(
  slug: string,
  run: (fixture: ChainFixture) => Promise<T>,
  env: Record<string, string | undefined> = process.env
): Promise<T> {
  const safe = /^[a-z][a-z0-9_]{2,30}$/.test(slug)
  if (!safe) {
    throw new Error(
      `withChainFixture needs a slug matching /^[a-z][a-z0-9_]{2,30}$/ and was given ` +
        `${JSON.stringify(slug)}. It becomes a database name and two role names in DDL that admits ` +
        `no binding for an identifier, so it is checked here rather than quoted and hoped for.`
    )
  }
  const database = `sol_it_${slug}`
  const ownerRole = `sol_it_${slug}_owner`
  const runtimeRole = `sol_it_${slug}_rt`
  // THE SHARED SCHEMA IS DELIBERATELY NOT `backoffice`, which is the same decision
  // `worm_ledger_chain.spec.ts` carries and states in its own header: a fixture on the production
  // default cannot catch the hazard it sits on, because a statement that baked the name in would
  // land in the right place by luck. ISO-10's scan is what made this a repair rather than a
  // preference, since it read the literal here as a baked name and was right to.
  const schema = INTEGRATION_SHARED_SCHEMA

  const { target, client: admin } = await openCluster(env)
  const clients: Client[] = []
  try {
    await drop(admin, database, [ownerRole, runtimeRole])
    // NOT a superuser and NOT `BYPASSRLS`, which is the fixture rather than a detail: see this
    // module's header. `LOGIN` with no password works because the cluster is trust-auth.
    await admin.query(`CREATE ROLE "${ownerRole}" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB`)
    await admin.query(`CREATE ROLE "${runtimeRole}" LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB`)
    await admin.query(`CREATE DATABASE "${database}" OWNER "${ownerRole}"`)

    const connect = async (user: string): Promise<Client> => {
      const c = new Client({
        host: target.host,
        port: target.port,
        user,
        database,
        connectionTimeoutMillis: 4_000,
      })
      await c.connect()
      clients.push(c)
      return c
    }

    const ownerClient = await connect(ownerRole)
    await ownerClient.query(`CREATE SCHEMA "${schema}" AUTHORIZATION "${ownerRole}"`)
    await ownerClient.query(`GRANT USAGE ON SCHEMA "${schema}" TO "${runtimeRole}"`)
    const runtimeClient = await connect(runtimeRole)
    const superClient = await connect(target.user)

    // THE TWO FACTS THE WHOLE FIXTURE RESTS ON, ASSERTED HERE AND NOT IN A SPEC. A privilege claim
    // against a superuser owner is vacuously green, so if this ever stops holding every spec in the
    // tier is measuring nothing and the right place to find out is before the first one runs.
    for (const role of [ownerRole, runtimeRole]) {
      const res = await admin.query(
        'SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = $1',
        [role]
      )
      const row = res.rows[0] as { rolsuper?: boolean; rolbypassrls?: boolean } | undefined
      if (row === undefined || row.rolsuper === true || row.rolbypassrls === true) {
        throw new Error(
          `the fixture role ${role} is a superuser or carries BYPASSRLS, so every privilege and ` +
            `row-security claim in this tier would be vacuously green. Target was ` +
            `${describeTarget(target)}.`
        )
      }
    }

    return await run({
      schema,
      database,
      owner: roleOf(ownerRole, ownerClient),
      runtime: roleOf(runtimeRole, runtimeClient),
      superuser: roleOf(target.user, superClient),
    })
  } finally {
    // EVERY CLIENT IS CLOSED HERE, which is why the exit fold has no teardown-race branch to
    // excuse. A connection left open is a defect in this function, not a class of benign noise.
    for (const c of clients) await c.end().catch(() => {})
    await drop(admin, database, [ownerRole, runtimeRole]).catch(() => {})
    await admin.end().catch(() => {})
  }
}

/** Drop a scratch database and its roles, in the only order PostgreSQL admits. */
async function drop(admin: Client, database: string, roles: readonly string[]): Promise<void> {
  // WITH (FORCE) terminates whatever is still connected, which a killed previous run leaves behind
  // and which otherwise makes the drop fail with "database is being accessed by other users".
  await admin.query(`DROP DATABASE IF EXISTS "${database}" WITH (FORCE)`)
  for (const role of roles) await admin.query(`DROP ROLE IF EXISTS "${role}"`)
}
