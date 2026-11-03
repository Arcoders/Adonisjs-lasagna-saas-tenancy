import { test } from '@japa/runner'
import type { TransactionClientContract } from '@adonisjs/lucid/types/database'
import {
  __resetPlatformTransactionOpener,
  __setPlatformTransactionOpenerForTests,
  openPlatformRead,
  openUnattributedWrite,
  platformSessionOfClient,
} from '../../../../src/isolation/unpublished/platform_transaction.js'
import SchemaPgDriver from '../../../../src/isolation/unpublished/schema_pg_driver.js'
import SqliteMemoryDriver from '../../../../src/isolation/unpublished/sqlite_memory_driver.js'
import {
  __resetActiveDriverCache,
  __setActiveDriverRegistryForTests,
} from '../../../../src/isolation/unpublished/active_driver_seam.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type IsolationDriverRegistry from '../../../../src/isolation/registry.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { PlatformSession } from '../../../../src/types/platform_session.js'

/**
 * ISO-13's two mints, in the half that needs no engine: what statements they issue, in what order,
 * and what they refuse to issue.
 *
 * WHAT THIS FILE CAN AND CANNOT WITNESS, said first because the distinction is the whole reason the
 * fault-injection tier exists. Everything ISO-13 says about the ENGINE is a property of PostgreSQL:
 * that a claim carried out of its transaction is refused for its stamp, that a session closed from
 * another connection stops the next statement at read committed, that a policy evaluated over an
 * empty relation yields no refusal without the mint's assert. None of that can be driven here, and
 * `platform_read_engine.spec.ts` in the fault-injection tier is where it belongs: that tier does not
 * exist in this tree, which this package's own debt records.
 *
 * What IS witnessable here is everything the mint decides before the engine sees anything, and it is
 * not a small list: the mode statement and that it comes first, the claim statement and its
 * transaction-local flag, the assert and that it comes last, the ONE set site both mints share, the
 * brand the caller receives, and the sqlite arm issuing none of it. Each of those is a line somebody
 * could delete, and each has a case below.
 *
 * THE ORDER OF THE THREE STATEMENTS IS THE PROPERTY MOST WORTH PINNING, because getting it wrong is
 * silent in both directions. A claim set before the mode would spend one statement as a read-write
 * transaction carrying a platform claim. An assert before the claim would always refuse. And an
 * assert that never ran would leave an expired or closed session reading zero rows from an empty
 * relation with no error, which is the R6 shape this bundle is named after.
 */

const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_schema',
  backofficeConnectionName: 'backoffice_conn',
  backofficeSchemaName: 'backoffice_schema',
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

/** A session as the mints read it: three members and nothing the mint needs to call. */
const SESSION = {
  id: 'ses_01',
  grants: ['shared-plane:read'],
  expiresAt: Date.now() + 60_000,
} as unknown as PlatformSession

/** The statements one mint issued, in order, with their bindings. */
function recorder() {
  const statements: { sql: string; bindings: unknown[] }[] = []
  const trx = {
    async rawQuery(sql: string, bindings: unknown[] = []) {
      statements.push({ sql, bindings })
      return { rows: [] }
    },
  } as unknown as TransactionClientContract
  const opener = {
    async transaction<T>(callback: (client: TransactionClientContract) => Promise<T>): Promise<T> {
      return callback(trx)
    },
  }
  return { statements, opener, trx }
}

function useDriver(driver: SchemaPgDriver | SqliteMemoryDriver): void {
  __setActiveDriverRegistryForTests({
    active: () => driver,
  } as unknown as IsolationDriverRegistry)
}

test.group('ISO-13 the two platform mints', (group) => {
  group.each.setup(() => {
    setConfig(CONFIG)
    useDriver(new SchemaPgDriver())
    return () => {
      __resetPlatformTransactionOpener()
      __resetActiveDriverCache()
      __resetConfigForTests()
    }
  })

  test('the read mint issues the mode, the claim and the assert, in that order', async ({
    assert,
  }) => {
    const { statements, opener } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    await openPlatformRead({ session: SESSION, secret: 'a'.repeat(64) }, async () => 'done')

    assert.lengthOf(statements, 3)
    // THE MODE FIRST. PostgreSQL admits `SET TRANSACTION` only before the transaction's first query,
    // so this statement cannot be reordered without failing; what the assertion adds is that nobody
    // can reorder it in the SOURCE and discover that later.
    assert.include(statements[0]!.sql, 'read committed read only')
    // THE CLAIM SECOND, and the name is the one the record declares.
    assert.include(statements[1]!.sql, 'app.platform_session')
    assert.include(statements[1]!.sql, 'set_config')
    // THE ASSERT LAST, because it is the thing that has to see the claim.
    assert.include(statements[2]!.sql, 'sol_platform_session_assert')
  })

  test('the write mint differs in the mode and in nothing else', async ({ assert }) => {
    const { statements, opener } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    await openUnattributedWrite({ session: SESSION, secret: 'b'.repeat(64) }, async () => 'done')

    assert.lengthOf(statements, 3)
    assert.include(statements[0]!.sql, 'read committed')
    // NOT read only, which is the one difference: the engine admits a null-tenant row of an
    // `unattributed` relation from this transaction and nothing else, and it decides that with a
    // policy rather than with the transaction's mode.
    assert.notInclude(statements[0]!.sql, 'read only')
    assert.include(statements[1]!.sql, 'app.platform_session')
    assert.include(statements[2]!.sql, 'sol_platform_session_assert')
  })

  test('the claim is transaction-local by a LITERAL true and not by a binding', async ({
    assert,
  }) => {
    const { statements, opener } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    await openPlatformRead({ session: SESSION, secret: 'c'.repeat(64) }, async () => 'done')

    const claim = statements[1]!
    // THE THIRD ARGUMENT IS THE LITERAL AND THE GATE READS IT TOO. Transaction-local is the whole
    // mechanism: `false` would leave the claim on the connection for whatever code borrows it next.
    // The frozen monorepo's setter bound that flag as a parameter, `set_config(?, ?, ?)`, which is a
    // shape in which the wrong value is one caller away.
    assert.include(claim.sql, ', true)')
    // And the SECRET is a binding, so nothing about the statement's shape depends on its content.
    assert.deepEqual(claim.bindings, ['c'.repeat(64)])
    assert.notInclude(claim.sql, 'c'.repeat(64))
  })

  test('the stamp is computed by the ENGINE and never by this process', async ({ assert }) => {
    const { statements, opener } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    await openPlatformRead({ session: SESSION, secret: 'd'.repeat(64) }, async () => 'done')

    const claim = statements[1]!
    // Computed in JavaScript the stamp would be this process's clock, which is not the value the
    // check function compares against: it refuses a claim whose stamp is not the READING
    // transaction's own. Built from `pg_catalog.now()` inside the statement it is the transaction's
    // start time by construction, so a claim surviving a COMMIT on a pooled connection is refused by
    // the next transaction for carrying the previous one's stamp.
    assert.include(claim.sql, 'pg_catalog.now()')
    assert.include(claim.sql, 'extract(epoch from')
    // Nothing numeric from this process reached the statement.
    assert.deepEqual(claim.bindings, ['d'.repeat(64)])
  })

  test('every function and the setter are qualified to pg_catalog', async ({ assert }) => {
    const { statements, opener } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    await openPlatformRead({ session: SESSION, secret: 'e'.repeat(64) }, async () => 'done')

    // The reason ISO-13 gives about its own functions applies to the mint's own SQL: a schema earlier
    // in this connection's search_path can hold a `set_config` or a `now` of its own, and the runtime
    // role may well be able to create one.
    assert.include(statements[1]!.sql, 'pg_catalog.set_config')
    assert.include(statements[1]!.sql, 'pg_catalog.now')
    // The assert is qualified with the CENTRAL schema the configuration owns, read at call time,
    // which is ISO-10's rule: a rename moves it with no edit here.
    assert.include(statements[2]!.sql, '"central_schema"')
  })

  test('the caller is handed the transaction, carrying the session', async ({ assert }) => {
    const { opener, trx } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    let seen: unknown
    const result = await openPlatformRead(
      { session: SESSION, secret: 'f'.repeat(64) },
      (client) => {
        seen = client
        return 'value'
      }
    )

    assert.equal(result, 'value')
    // IDENTITY AND NOT A WRAPPER, which is the direction SCP-04's brand already took: a proxy or a
    // spread would hand `fn` something that is not the object Lucid will commit, and every Lucid
    // builder taking a client takes it by identity.
    assert.strictEqual(seen, trx)
    assert.equal(platformSessionOfClient(seen)?.id, 'ses_01')
  })

  test('the client reader returns a PROJECTION and not the branded session', async ({ assert }) => {
    const { opener } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    let seen: unknown
    await openPlatformRead({ session: SESSION, secret: 'g'.repeat(64) }, (client) => {
      seen = client
      return 0
    })

    const read = platformSessionOfClient(seen)
    // THIS IS THE CORRECTION `active_tenant_scope_mint.spec.ts` FORCED on this commit. The first
    // version of the reader returned `PlatformSession`, which meant casting an unbranded object to
    // the branded interface: a second manufacture of a brand whose provenance is supposed to be one
    // mint. The projection carries what its three readers actually need and nothing they do not.
    assert.deepEqual(Object.keys(read ?? {}).sort(), ['expiresAt', 'grants', 'id'])
  })

  test('a client no mint opened reads as undefined, and so does a shapeless one', async ({
    assert,
  }) => {
    assert.isUndefined(platformSessionOfClient(undefined))
    assert.isUndefined(platformSessionOfClient(null))
    assert.isUndefined(platformSessionOfClient({}))
    assert.isUndefined(platformSessionOfClient({ session: null }))
    assert.isUndefined(platformSessionOfClient({ session: { id: 'x' } }))
    // The residual this reader states about itself: a hand-built object of the right shape answers
    // yes, because the brand keys are type-level symbols with no runtime existence. What stops that
    // being a hole is the engine, which admits no claim such a client never set.
    assert.isNotNull(platformSessionOfClient({ session: { id: 'x', grants: [], expiresAt: 1 } }))
  })

  test('under a driver with no engine the mints issue NOTHING and still brand', async ({
    assert,
  }) => {
    useDriver(new SqliteMemoryDriver())
    const { statements, opener, trx } = recorder()
    __setPlatformTransactionOpenerForTests(async () => opener)

    let seen: unknown
    await openPlatformRead({ session: SESSION, secret: 'h'.repeat(64) }, (client) => {
      seen = client
      return 0
    })

    // `sqlite-memory` has neither row security nor settings nor a catalog, so there is no setting to
    // set and no function to call. The condition is the DRIVER'S OWN `protection` for the shared
    // plane and never its name, which is ISO-06's rule at this call site: asking anyway would fail the
    // mint on the one driver whose whole purpose is to run with no engine behind it.
    assert.lengthOf(statements, 0)
    // And the brand is still handed out, so a unit suite can exercise a sweep's SHAPE with no engine.
    assert.strictEqual(seen, trx)
    assert.equal(platformSessionOfClient(seen)?.id, 'ses_01')
  })

  test('the mints open on the SHARED plane connection and not the central one', async ({
    assert,
  }) => {
    const { opener } = recorder()
    const asked: string[] = []
    __setPlatformTransactionOpenerForTests(async (connectionName) => {
      asked.push(connectionName)
      return opener
    })

    await openPlatformRead({ session: SESSION, secret: 'i'.repeat(64) }, async () => 0)
    await openUnattributedWrite({ session: SESSION, secret: 'i'.repeat(64) }, async () => 0)

    // The relations a sweep reads are the shared plane's, which lives on the connection a host
    // configures as `backofficeConnectionName`. The plane FUNCTIONS live in the central schema and
    // are reached by qualification rather than by a second connection, which is why there is one
    // connection here and two schemas in the SQL.
    assert.deepEqual(asked, ['backoffice_conn', 'backoffice_conn'])
  })
})

test.group('ISO-13 the mints are the only set site', () => {
  test('the module sets the claim in exactly one place, reached by exactly two mints', async ({
    assert,
  }) => {
    const { readFileSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const source = readFileSync(
      fileURLToPath(
        new URL('../../../../src/isolation/unpublished/platform_transaction.ts', import.meta.url)
      ),
      'utf8'
    )

    // THIS IS THE DIVERGENCE FROM ISO-13'S COUNT, HELD AS A PROPERTY RATHER THAN LEFT AS PROSE. The
    // invariant asks for "exactly two set sites" inside the mints' module, reading the two mints as
    // the two sites. Written that way the `set_config` call, the claim's name and the stamp
    // expression are spelled twice in one file, and the failure that buys is a rename applied to one
    // of them: the two mints would then present claims under two names, each refused by a policy
    // reading the other, and nothing in the package could see it. So there is ONE set site and the
    // property the count exists for is held the other way round, which is what these two assertions
    // are.
    const setSites = source.match(/set_config\(/g) ?? []
    const inProse = source.match(/^\s*\*.*set_config\(/gm) ?? []
    assert.lengthOf(
      setSites.filter((_, index) => index >= inProse.length),
      1,
      'exactly one statement in this module sets the claim'
    )

    // And exactly two functions reach it, so a third mint is as red as a set site elsewhere.
    const callers = source.match(/await setPlatformClaim\(/g) ?? []
    assert.lengthOf(callers, 1, 'the shared body is the one caller')
    const mints =
      source.match(/^export async function open(PlatformRead|UnattributedWrite)</gm) ?? []
    assert.lengthOf(mints, 2, 'two published mints and no more')
  })

  test('the claim name is not an exported binding anywhere in the package', async ({ assert }) => {
    const { readFileSync, readdirSync, statSync } = await import('node:fs')
    const { fileURLToPath } = await import('node:url')
    const { join } = await import('node:path')
    const src = fileURLToPath(new URL('../../../../src', import.meta.url))

    const offenders: string[] = []
    const walk = (dir: string): void => {
      for (const entry of readdirSync(dir)) {
        const full = join(dir, entry)
        if (statSync(full).isDirectory()) walk(full)
        else if (entry.endsWith('.ts')) {
          const text = readFileSync(full, 'utf8')
          // An EXPORTED binding whose value is the claim, which is how the next satellite sets the
          // claim itself with every gate green. The record's `platformReadClause` carries the name as
          // DATA for the boot guard to compare against, which is a different thing from a constant a
          // caller can hand to `set_config`, and the difference is that nothing can issue a statement
          // with a record field without writing the statement.
          if (/export\s+const\s+\w+\s*=\s*['"]app\.platform_session['"]/.test(text)) {
            offenders.push(full)
          }
        }
      }
    }
    walk(src)
    assert.deepEqual(offenders, [])
  })
})
