import { test } from '@japa/runner'
import {
  findTenantByIdCached,
  primeResolvedTenant,
  hasDecidedHttpStatus,
  mapTenantConnectError,
  mapTenantQueryError,
  dependencyUnavailable,
  __setResolutionCacheForTests,
  __resetResolutionCacheRefForTests,
} from '../../../../src/http/request_macros.js'
import TenantResolutionCache from '../../../../src/identity/tenant_resolution_cache.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type {
  TenantModelContract,
  TenantRepositoryContract,
} from '../../../../src/types/contracts.js'

/**
 * THE RESOLUTION CACHE'S ONE ASYMMETRY, AND THE FOUR ERROR MAPPINGS BESIDE IT.
 *
 * `findTenantByIdCached`'s docblock makes a claim that no type can carry and that two callers depend
 * on in opposite directions: with the cache OFF the backing fetch honours the caller's
 * `includeDeleted`, "byte-for-byte the legacy behaviour (the guard passes `true`, the universal
 * middleware passes `false`)", and with the cache ON the backing fetch always passes `true`, because
 * "a single entry per tenant is shared across call sites" and that entry has to be the superset.
 * Both halves are load bearing in the direction that leaks: an entry fetched with `false` and then
 * served to the guard would make the guard's own `isDeleted` inspection read a row it was never
 * given, and an entry fetched with `true` and served to the universal middleware is correct only
 * because that middleware re-checks the disposition itself. Nothing in this repository asserted
 * either half, because no spec imported this module's cache functions at all.
 *
 * WHY `behavior`. Nothing here decides whether a tenant is served; it decides which argument reaches
 * a repository and which error shape leaves a mapper. The refusals that use those answers are held
 * under `security` and `isolation` by their own specs.
 *
 * THE SECOND SUBJECT IS THE PAIR OF MAPPERS, and they are in this file rather than their own because
 * the thing worth holding is the DIFFERENCE between them. `mapTenantConnectError` overrides a decided
 * status when the error is an outage and `mapTenantQueryError` does not, and both are total over
 * "outage" and "not an outage". A single shared mapper would pass any case written for one of them.
 *
 * ONE BRANCH IS NOT HELD HERE AND IT IS NAMED RATHER THAN LEFT OUT. `findTenantByIdCached`'s "the
 * cache is configured ON but unavailable" arm, the `if (!cache)` at `request_macros.ts:128`, cannot
 * be reached deterministically from a spec. `__setResolutionCacheForTests(undefined)` only clears the
 * memo, and `getResolutionCache()` then asks the container, which ANSWERS whenever this process has
 * an application: measured by writing the case, watching it pass alone and fail inside the full
 * suite, where an earlier spec had booted one and the container happily constructed a fresh
 * `TenantResolutionCache`. So the arm is real in production, during the window before the provider
 * binds the singleton, and holding it would need either a child process or a seam that can say
 * "absent" rather than "not memoised".
 */

const TENANT_ID = 'aa11bb22-cc33-4dd4-8ee5-ff6677889900'

function tenantRow(): TenantModelContract {
  return {
    id: TENANT_ID,
    name: 'Cached Tenant',
    status: 'active',
    isDeleted: false,
  } as unknown as TenantModelContract
}

function configure(cache?: { enabled?: boolean; ttlMs?: number; maxEntries?: number }): void {
  setConfig({
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    tenantHeaderKey: 'x-tenant-id',
    ignorePaths: [],
    isolation: { driver: 'schema-pg' },
    ...(cache !== undefined ? { resolver: { cache } } : {}),
  } as unknown as MultitenancyConfig)
}

/** A repository recording every `findById` and the `includeDeleted` it was given. */
function recordingRepo(answer: () => TenantModelContract | null): {
  repo: TenantRepositoryContract
  calls: Array<{ id: string; includeDeleted: unknown }>
} {
  const calls: Array<{ id: string; includeDeleted: unknown }> = []
  const repo = {
    async findById(id: string, includeDeleted?: boolean) {
      calls.push({ id, includeDeleted })
      return answer()
    },
  } as unknown as TenantRepositoryContract
  return { repo, calls }
}

test.group('findTenantByIdCached: which argument reaches the repository', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    __resetResolutionCacheRefForTests()
    return () => {
      __setResolutionCacheForTests(undefined)
      __resetResolutionCacheRefForTests()
      __resetConfigForTests()
    }
  })

  test('with the cache off the caller OWNS includeDeleted, in both directions', async ({
    assert,
  }) => {
    // Both values, because one of them alone proves nothing: a function that ignored the parameter
    // and always passed `true` would satisfy the guard's case, and one that always passed `false`
    // would satisfy the universal middleware's. The pair is what pins the pass-through.
    configure()
    const { repo, calls } = recordingRepo(() => tenantRow())
    await findTenantByIdCached(repo, TENANT_ID, true)
    await findTenantByIdCached(repo, TENANT_ID, false)
    assert.deepEqual(calls, [
      { id: TENANT_ID, includeDeleted: true },
      { id: TENANT_ID, includeDeleted: false },
    ])
  })

  test('with the cache off the default is the deleted-INCLUSIVE superset, which is the guard posture', async ({
    assert,
  }) => {
    // The parameter's own default, asserted separately from the two explicit values. `request.tenant()`
    // calls this with two arguments and relies on the default being `true`, and a default flipped to
    // `false` would make the macro's own lifecycle floor stop seeing a soft-deleted tenant at all.
    configure()
    const { repo, calls } = recordingRepo(() => tenantRow())
    await findTenantByIdCached(repo, TENANT_ID)
    assert.deepEqual(calls, [{ id: TENANT_ID, includeDeleted: true }])
  })

  test('with the cache ON the backing fetch always asks for the superset, whatever the caller asked', async ({
    assert,
  }) => {
    // THE ASYMMETRY. The caller passes `false` and the fetch still passes `true`, because the entry
    // is shared with a caller that needs the deleted row. This is the one line that makes the shared
    // entry safe, and it is written as a constant rather than derived, so the only thing that can
    // hold it is a case.
    configure({ enabled: true, ttlMs: 60_000, maxEntries: 10 })
    __setResolutionCacheForTests(new TenantResolutionCache())
    const { repo, calls } = recordingRepo(() => tenantRow())
    await findTenantByIdCached(repo, TENANT_ID, false)
    assert.deepEqual(calls, [{ id: TENANT_ID, includeDeleted: true }])
  })

  test('a warm hit costs the backoffice nothing', async ({ assert }) => {
    configure({ enabled: true, ttlMs: 60_000, maxEntries: 10 })
    __setResolutionCacheForTests(new TenantResolutionCache())
    const row = tenantRow()
    const { repo, calls } = recordingRepo(() => row)
    assert.strictEqual(await findTenantByIdCached(repo, TENANT_ID, false), row)
    assert.strictEqual(await findTenantByIdCached(repo, TENANT_ID, false), row)
    assert.strictEqual(await findTenantByIdCached(repo, TENANT_ID, true), row)
    // ONE call for three reads, and the SAME instance each time, which is the documented contract a
    // caller must not mutate. A cache that re-fetched and answered an equal-but-distinct row would
    // pass a `deepEqual` and would lose the whole point.
    assert.lengthOf(calls, 1)
  })

  test('an entry past its TTL is a MISS and not a stale answer', async ({ assert }) => {
    configure({ enabled: true, ttlMs: 1_000, maxEntries: 10 })
    const cache = new TenantResolutionCache()
    let now = 1_000_000
    cache.__setClockForTests(() => now)
    __setResolutionCacheForTests(cache)
    const { repo, calls } = recordingRepo(() => tenantRow())
    await findTenantByIdCached(repo, TENANT_ID, false)
    assert.lengthOf(calls, 1)
    // Exactly at the deadline, because `get` compares with `>=`: an entry whose expiry equals the
    // clock is expired, and the TTL is the bound on how long a status change made on another pod can
    // stay invisible here. The clock is a seam rather than a sleep, so this costs nothing.
    now += 1_000
    await findTenantByIdCached(repo, TENANT_ID, false)
    assert.lengthOf(calls, 2)
  })

  test('a tenant that is not there is NOT cached, so creating it later resolves', async ({
    assert,
  }) => {
    // The absence-is-not-a-value case for this module. Caching a `null` under the tenant's id would
    // make a freshly provisioned tenant unresolvable for a whole TTL on every pod that had been asked
    // about it first, and the shape would read as a working cache.
    //
    // THE ENTRY ASSERTION IS THE ONE THAT CARRIES THIS, AND A PLANT IS WHAT TAUGHT IT. The three
    // behavioural assertions below, two repository calls and a later success, SURVIVED a plant that
    // replaced `findThenCache`'s `if (tenant)` with `if (true)`, because `findTenantByIdCached` reads
    // its hit as `if (hit) return hit` and a cached `null` is falsy, so the READ drops it even when
    // the WRITE has stopped. Two layers can each make those assertions true, which is exactly the
    // witness-holding-another-layer's-control shape. `cache.get` answers `undefined` for no entry and
    // the stored value for an entry, so the line below is the only one that can tell a cache holding
    // a null from a cache holding nothing, and it is what kills that plant.
    configure({ enabled: true, ttlMs: 60_000, maxEntries: 10 })
    const cache = new TenantResolutionCache()
    __setResolutionCacheForTests(cache)
    let exists = false
    const { repo, calls } = recordingRepo(() => (exists ? tenantRow() : null))
    assert.isNull(await findTenantByIdCached(repo, TENANT_ID, false))
    assert.isUndefined(cache.get(TENANT_ID), 'an absent tenant was written into the cache')
    assert.isNull(await findTenantByIdCached(repo, TENANT_ID, false))
    assert.lengthOf(calls, 2)
    exists = true
    assert.isNotNull(await findTenantByIdCached(repo, TENANT_ID, false))
  })

  test('a config block with no `enabled` is the cache being OFF, not a cache with defaults', async ({
    assert,
  }) => {
    // `resolver.cache` carries resolved `ttlMs` and `maxEntries` the moment a host writes the block
    // at all, so the only thing that distinguishes "configured" from "on" is `enabled`. A reader
    // written as `if (cacheCfg)` would switch the cache on for any host that wrote a TTL and meant to
    // leave it off.
    configure({ ttlMs: 60_000, maxEntries: 10 })
    const cache = new TenantResolutionCache()
    __setResolutionCacheForTests(cache)
    const { repo, calls } = recordingRepo(() => tenantRow())
    await findTenantByIdCached(repo, TENANT_ID, false)
    await findTenantByIdCached(repo, TENANT_ID, false)
    assert.lengthOf(calls, 2)
    assert.isUndefined(cache.get(TENANT_ID))
  })

  test('an unreadable config falls through to the repository rather than refusing the request', async ({
    assert,
  }) => {
    // `getConfig()` THROWS before the provider has run, and this function is on the request path, so
    // the catch is a fail-soft that has to keep the caller's `includeDeleted`. Pinned because the
    // cheap repair for a throw is to return null, which would turn an early-boot request into a
    // tenant-not-found instead of a slower but correct lookup.
    __resetConfigForTests()
    const { repo, calls } = recordingRepo(() => tenantRow())
    assert.isNotNull(await findTenantByIdCached(repo, TENANT_ID, false))
    assert.deepEqual(calls, [{ id: TENANT_ID, includeDeleted: false }])
  })

  test('a cache the container will answer for is used, which is the half of that branch a spec CAN see', async ({
    assert,
  }) => {
    // The companion of the gap named in this file's docblock. `__setResolutionCacheForTests(undefined)`
    // clears the memo and the next read asks the container, so what a spec can hold is the direction
    // that does not depend on whether this process has one: a cache the module can get hold of is
    // USED, which is what makes the memo a memo rather than a one-shot. The opposite direction, the
    // `if (!cache)` fall-through, needs a process with no container and is not held here.
    configure({ enabled: true, ttlMs: 60_000, maxEntries: 10 })
    const cache = new TenantResolutionCache()
    __setResolutionCacheForTests(cache)
    const { repo, calls } = recordingRepo(() => tenantRow())
    await findTenantByIdCached(repo, TENANT_ID, false)
    await findTenantByIdCached(repo, TENANT_ID, false)
    assert.lengthOf(calls, 1)
    assert.isDefined(cache.get(TENANT_ID))
  })
})

test.group('primeResolvedTenant: the by-domain caller hands its row forward', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    __resetResolutionCacheRefForTests()
    return () => {
      __setResolutionCacheForTests(undefined)
      __resetResolutionCacheRefForTests()
      __resetConfigForTests()
    }
  })

  test('it writes the row under the tenant id with the configured TTL', async ({ assert }) => {
    configure({ enabled: true, ttlMs: 5_000, maxEntries: 10 })
    const cache = new TenantResolutionCache()
    let now = 500_000
    cache.__setClockForTests(() => now)
    __setResolutionCacheForTests(cache)
    const row = tenantRow()
    await primeResolvedTenant(row)
    assert.strictEqual(cache.get(TENANT_ID), row)
    // The TTL that reaches the entry is the CONFIGURED one and not the cache's own default, which is
    // the only observable difference between threading the config through and ignoring it.
    now += 5_000
    assert.isUndefined(cache.get(TENANT_ID))
  })

  test('it is a no-op when the cache is off and when the config cannot be read', async ({
    assert,
  }) => {
    // Two different reasons to do nothing, in one case, because they are the same observable and the
    // function has a separate branch for each. The second is the harder one: `primeResolvedTenant` is
    // called from a middleware, so a throw here would refuse a request over a cache nobody asked for.
    const cache = new TenantResolutionCache()
    __setResolutionCacheForTests(cache)

    configure()
    await primeResolvedTenant(tenantRow())
    assert.isUndefined(cache.get(TENANT_ID))

    __resetConfigForTests()
    await primeResolvedTenant(tenantRow())
    assert.isUndefined(cache.get(TENANT_ID))
  })
})

test.group('the two error mappers differ, and the difference is the claim', () => {
  /** An error carrying a signature `isDependencyOutageError` recognises, plus a decided status. */
  function outageWithStatus(status: number): Error & { code: string; status: number } {
    const err = new Error('connection terminated unexpectedly') as Error & {
      code: string
      status: number
    }
    err.code = 'ECONNRESET'
    err.status = status
    return err
  }

  test('hasDecidedHttpStatus reads `status` and is not fooled by `statusCode`', ({ assert }) => {
    // The typo the function's own docblock says it exists to stop drifting across four call sites.
    // `statusCode` is what `http.ServerResponse` calls the field, so it is the spelling a reader
    // reaches for, and an error carrying only that one has NOT decided anything here.
    assert.isTrue(hasDecidedHttpStatus({ status: 404 }))
    assert.isFalse(hasDecidedHttpStatus({ statusCode: 404 }))
    // And a non-numeric `status` is not a decision either, which is the absence-versus-value shape:
    // a string `'404'` is a value that looks like an answer.
    assert.isFalse(hasDecidedHttpStatus({ status: '404' }))
    assert.isFalse(hasDecidedHttpStatus(null))
    assert.isFalse(hasDecidedHttpStatus(undefined))
    assert.isFalse(hasDecidedHttpStatus('a bare string'))
  })

  test('the CONNECT mapper overrides even a decided status when the error is an outage', ({
    assert,
  }) => {
    // The documented asymmetry, and the reason it exists is named in the source: Lucid tags
    // `E_UNMANAGED_DB_CONNECTION` with a 500, which reads as permanent, while it means a pool that
    // was never established. So an outage wins over the status the thrower chose.
    const mapped = mapTenantConnectError('tenant.connect', outageWithStatus(500), TENANT_ID)
    assert.equal((mapped as { code?: string }).code, 'E_DEPENDENCY_UNAVAILABLE')
    assert.equal((mapped as { status?: number }).status, 503)
    assert.match(String((mapped as Error).message), /tenant\.connect/)
  })

  test('the CONNECT mapper respects a decided status that is not an outage, and defaults to 503', ({
    assert,
  }) => {
    const decided = new Error('a genuinely permanent misconfiguration') as Error & {
      status: number
    }
    decided.status = 500
    // Passed through BY IDENTITY, not merely with an equal status: re-wrapping would lose the
    // original type the host's exception handler branches on.
    assert.strictEqual(mapTenantConnectError('tenant.lookup', decided), decided)

    const undecided = new Error('something nobody classified')
    const mapped = mapTenantConnectError('tenant.lookup', undecided, TENANT_ID)
    assert.notStrictEqual(mapped, undecided)
    assert.equal((mapped as { status?: number }).status, 503)
    // The original travels as `cause`, which is what keeps the log actionable after the status was
    // replaced.
    assert.strictEqual((mapped as { cause?: unknown }).cause, undecided)
  })

  test('the QUERY mapper passes everything but an outage straight through', ({ assert }) => {
    // The other half of the pair. A constraint violation mid-handler is the host's to answer, and a
    // mapper that wrapped it as a 503 would tell a client to retry a request that will never
    // succeed. One shared mapper for both phases would fail exactly here.
    const constraintViolation = new Error('duplicate key value violates unique constraint')
    assert.strictEqual(mapTenantQueryError(constraintViolation, TENANT_ID), constraintViolation)

    const deliberate4xx = new Error('the handler refused') as Error & { status: number }
    deliberate4xx.status = 422
    assert.strictEqual(mapTenantQueryError(deliberate4xx), deliberate4xx)

    const severed = outageWithStatus(500)
    const mapped = mapTenantQueryError(severed, TENANT_ID)
    assert.notStrictEqual(mapped, severed)
    assert.equal((mapped as { status?: number }).status, 503)
    assert.match(String((mapped as Error).message), /tenant\.query/)
  })

  test('the 503 names the dependency, the operation and the tenant, so a log is actionable', ({
    assert,
  }) => {
    const cause = new Error('the socket went away')
    const exc = dependencyUnavailable('tenant.lookup', cause, TENANT_ID)
    assert.equal(exc.code, 'E_DEPENDENCY_UNAVAILABLE')
    assert.equal(exc.status, 503)
    assert.match(exc.message, /postgres/)
    assert.match(exc.message, /tenant\.lookup/)
    assert.strictEqual((exc as { cause?: unknown }).cause, cause)
  })
})
