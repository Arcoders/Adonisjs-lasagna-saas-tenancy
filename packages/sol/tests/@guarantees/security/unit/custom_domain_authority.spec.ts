import { test } from '@japa/runner'
import CustomDomainMiddleware from '../../../../src/middleware/custom_domain_middleware.js'
import TenantResolutionCache from '../../../../src/identity/tenant_resolution_cache.js'
import {
  __setResolutionCacheForTests,
  __resetResolutionCacheRefForTests,
} from '../../../../src/http/request_macros.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type {
  TenantModelContract,
  TenantRepositoryContract,
} from '../../../../src/types/contracts.js'

/**
 * THE VERIFIED DOMAIN IS AUTHORITATIVE, AND THE HEADER IS NOT.
 *
 * `CustomDomainOptions.strict`'s own docblock states the attack it exists to close, in the words of
 * whoever wrote it: "letting a header override it is a tenant-hop vector if your CDN/edge fixes Host
 * but passes through arbitrary headers", and about the opt-out, "any caller able to set the header
 * can then address a different tenant through a verified domain". That is a security posture carried
 * by one `??` and one `!==`, and before this file no spec in `packages/sol/tests` imported
 * `src/middleware/custom_domain_middleware.ts` at all, so the default could have been flipped to
 * `options.strict ?? false` and nothing in this repository would have gone red.
 *
 * WHY `security`. Every case is about which of two signals decides the tenant a request is served
 * as, and about a request being served as a tenant it did not verifiably name.
 *
 * WHAT MAKES IT CHEAP, and it is the shape `rate_limit_middleware.ts` already uses: the repository is
 * a `protected getRepository()` METHOD seam rather than a constructor argument, because the
 * named-middleware factory resolves the class through the container, so a subclass overrides it and
 * no container, app or database is involved. The auto-fill target, `request.request.headers`, is a
 * real requirement rather than a convenience: the middleware writes the resolved id into the raw Node
 * header bag so the downstream resolver chain reads it, and a fake without that nested object would
 * throw instead of asserting.
 *
 * THE ASSERTION ABOUT THE AUTO-FILL IS ON THE BAG AND NOT ON `next` BEING CALLED, which is the one
 * distinction worth stating before the cases. Four different paths in this middleware end in
 * `return next()`, and three of them write no header: "the request was allowed through" is therefore
 * almost no information, and what separates the paths is whether the raw header bag changed and
 * whether the repository was asked at all.
 */

const TENANT_ID = 'b1d4c0de-1111-4222-8333-444455556666'
const OTHER_TENANT_ID = 'c2e5d1ef-9999-4888-8777-666655554444'

function tenantRow(id = TENANT_ID): TenantModelContract {
  return {
    id,
    name: 'Domain Tenant',
    status: 'active',
    isDeleted: false,
  } as unknown as TenantModelContract
}

function configure(
  over: {
    tenantHeaderKey?: string
    expectedHostSuffix?: string | string[]
    resolverCache?: { enabled?: boolean; ttlMs?: number; maxEntries?: number }
  } = {}
): void {
  setConfig({
    centralConnectionName: 'central_conn',
    centralSchemaName: 'central_schema',
    tenantHeaderKey: over.tenantHeaderKey ?? 'x-tenant-id',
    ignorePaths: [],
    isolation: { driver: 'schema-pg' },
    resolver: {
      ...(over.expectedHostSuffix !== undefined
        ? { expectedHostSuffix: over.expectedHostSuffix }
        : {}),
      ...(over.resolverCache !== undefined ? { cache: over.resolverCache } : {}),
    },
  } as unknown as MultitenancyConfig)
}

/** What one drive recorded, plus the raw header bag the auto-fill writes into. */
interface Drive {
  readonly ctx: HttpContext
  readonly rawHeaders: Record<string, string>
  readonly domainLookups: () => readonly string[]
  readonly nextCalls: () => number
  readonly next: NextFn
}

/**
 * A middleware whose repository answers `byDomain`, counting what it was asked.
 *
 * The subclass IS the seam the source documents, so nothing here reaches around the class: what a
 * case controls is exactly what a host's container would have supplied.
 */
function middlewareWith(byDomain: (host: string) => TenantModelContract | null): {
  middleware: CustomDomainMiddleware
  lookups: string[]
} {
  const lookups: string[] = []
  class Subject extends CustomDomainMiddleware {
    protected override getRepository(): Promise<TenantRepositoryContract> {
      return Promise.resolve({
        async findByDomain(host: string) {
          lookups.push(host)
          return byDomain(host)
        },
      } as unknown as TenantRepositoryContract)
    }
  }
  return { middleware: new Subject(), lookups }
}

function drive(headers: Record<string, string>, lookups: string[]): Drive {
  const rawHeaders: Record<string, string> = { ...headers }
  const counts = { next: 0 }
  const request = {
    header(name: string): string | undefined {
      return rawHeaders[name]
    },
    request: { headers: rawHeaders },
  }
  const next = (async () => {
    counts.next += 1
    return 'handler-ran'
  }) as unknown as NextFn
  return {
    ctx: { request } as unknown as HttpContext,
    rawHeaders,
    domainLookups: () => lookups,
    nextCalls: () => counts.next,
    next,
  }
}

function codeOf(err: unknown): string | undefined {
  return (err as { code?: string } | undefined)?.code
}

test.group('CustomDomainMiddleware: the verified domain decides', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    __resetResolutionCacheRefForTests()
    return () => {
      __setResolutionCacheForTests(undefined)
      __resetResolutionCacheRefForTests()
      __resetConfigForTests()
    }
  })

  test('STRICT IS THE DEFAULT: a header naming another tenant through a verified domain is refused', async ({
    assert,
  }) => {
    // The whole posture in one case, and it is driven with NO options object at all, because the
    // default is the thing being held. A middleware whose default flipped would serve this request as
    // the header's tenant, which is the tenant-hop the option's docblock describes.
    configure()
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ 'host': 'acme.example.com', 'x-tenant-id': OTHER_TENANT_ID }, lookups)
    const err = await middleware.handle(d.ctx, d.next).then(
      () => undefined,
      (e: unknown) => e
    )
    assert.equal(codeOf(err), 'E_TENANT_HEADER_DOMAIN_MISMATCH')
    assert.equal((err as { status?: number }).status, 400)
    assert.equal(d.nextCalls(), 0)
    // And the refusal happens without the header winning in the bag either, so a handler reached by
    // another route cannot read a laundered value off the request.
    assert.equal(d.rawHeaders['x-tenant-id'], OTHER_TENANT_ID)
  })

  test('an ABSENT strict and an explicitly undefined strict are both strict', async ({
    assert,
  }) => {
    // `options.strict ?? true` means four spellings have to agree. A reader written as
    // `'strict' in options ? options.strict : true` would read the third spelling as a false, which
    // IS the opt-out, silently.
    //
    // THE THIRD SPELLING IS A COMPILE ERROR FOR A TYPED CALLER AND THE CAST IS WHY THE CASE IS STILL
    // WORTH HAVING. `exactOptionalPropertyTypes` is on, so `{ strict: undefined }` does not satisfy
    // `CustomDomainOptions`, measured by writing it without the cast and watching `tsc` refuse it.
    // But this middleware's arguments arrive from a host's `router.use([middleware.customDomain({
    // ... })])` and from `adonisrc`-shaped configuration, so a present-and-undefined key is what a
    // spread of a parsed object produces. The compiler holds the typed half; this holds the rest.
    configure()
    const spellings: Array<[string, unknown]> = [
      ['no options object', undefined],
      ['an empty options object', {}],
      ['an explicitly undefined key', { strict: undefined }],
      ['an explicit true', { strict: true }],
    ]
    for (const [label, options] of spellings) {
      const { middleware, lookups } = middlewareWith(() => tenantRow())
      const d = drive({ 'host': 'acme.example.com', 'x-tenant-id': OTHER_TENANT_ID }, lookups)
      const err = await middleware
        .handle(d.ctx, d.next, ...(options === undefined ? [] : [options as { strict?: boolean }]))
        .then(
          () => undefined,
          (e: unknown) => e
        )
      assert.equal(
        codeOf(err),
        'E_TENANT_HEADER_DOMAIN_MISMATCH',
        `${label} was treated as the opt-out`
      )
    }
  })

  test('the OPT-OUT lets the header win, and it skips the domain lookup entirely', async ({
    assert,
  }) => {
    // The documented legacy behaviour, asserted so the opt-out is a real branch rather than a field
    // nobody reads. The sharp half is `domainLookups`: the opt-out is supposed to short-circuit
    // BEFORE `findByDomain`, so a host under the allowlist with a header present costs no backoffice
    // round trip, and the header is left exactly as the caller sent it.
    configure()
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ 'host': 'acme.example.com', 'x-tenant-id': OTHER_TENANT_ID }, lookups)
    assert.equal(await middleware.handle(d.ctx, d.next, { strict: false }), 'handler-ran')
    assert.lengthOf(d.domainLookups(), 0)
    assert.equal(d.rawHeaders['x-tenant-id'], OTHER_TENANT_ID)
  })

  test('a header that AGREES with the domain passes through in strict mode', async ({ assert }) => {
    // The anti-inert half of the refusal case. A middleware that refused whenever both signals were
    // present would pass every assertion about the mismatch and would break every CDN that forwards
    // both, so the agreeing case has to be here beside it.
    configure()
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ 'host': 'acme.example.com', 'x-tenant-id': TENANT_ID }, lookups)
    assert.equal(await middleware.handle(d.ctx, d.next), 'handler-ran')
    assert.deepEqual([...d.domainLookups()], ['acme.example.com'])
    assert.equal(d.rawHeaders['x-tenant-id'], TENANT_ID)
  })

  test('with no header at all the verified domain is written into the raw header bag', async ({
    assert,
  }) => {
    configure()
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ host: 'acme.example.com' }, lookups)
    assert.equal(await middleware.handle(d.ctx, d.next), 'handler-ran')
    // The auto-fill is the whole product of this middleware: without it the downstream resolver
    // chain sees no tenant and the request serves as central. Asserting `next` ran says nothing
    // about that, because three other paths also end in `next()` writing nothing.
    assert.equal(d.rawHeaders['x-tenant-id'], TENANT_ID)
  })

  test('the auto-fill uses the CONFIGURED header key, lower-cased, and not a fixed one', async ({
    assert,
  }) => {
    // Raw Node headers are lower-cased, so the key the middleware writes has to be the configured
    // one folded down; a fixed `'x-tenant-id'` would write a key the host's own resolver never reads,
    // and the request would serve as central with every gate green.
    configure({ tenantHeaderKey: 'X-Acme-Tenant' })
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ host: 'acme.example.com' }, lookups)
    await middleware.handle(d.ctx, d.next)
    assert.equal(d.rawHeaders['x-acme-tenant'], TENANT_ID)
    assert.isUndefined(d.rawHeaders['x-tenant-id'])
  })

  test('a Host outside the configured allowlist is not resolved at all', async ({ assert }) => {
    // The allowlist is what stops a spoofed Host from naming a tenant. The claim is not that the
    // request is refused, because an unmanaged host is a legitimate request, but that `findByDomain`
    // is never asked and nothing is written: an attacker-controlled Host must not become a lookup
    // key, let alone an auto-filled tenant id.
    configure({ expectedHostSuffix: 'example.com' })
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ host: 'acme.example.com.evil.io' }, lookups)
    assert.equal(await middleware.handle(d.ctx, d.next), 'handler-ran')
    assert.lengthOf(d.domainLookups(), 0)
    assert.isUndefined(d.rawHeaders['x-tenant-id'])

    // And a host genuinely under the suffix still resolves, so the allowlist is a filter rather than
    // a switch that turned the middleware off.
    const inside = middlewareWith(() => tenantRow())
    const ok = drive({ host: 'acme.example.com' }, inside.lookups)
    await inside.middleware.handle(ok.ctx, ok.next)
    assert.deepEqual([...ok.domainLookups()], ['acme.example.com'])
    assert.equal(ok.rawHeaders['x-tenant-id'], TENANT_ID)
  })

  test('the port is stripped before the Host becomes a lookup key', async ({ assert }) => {
    // A dev server answers `localhost:3333` and a tenant row stores `localhost`, so the lookup key is
    // the hostname. Pinned because the strip is one `split(':')[0]` and its absence makes every
    // custom domain fail to resolve on any non-default port, including the whole local-development
    // path.
    configure()
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ host: 'acme.example.com:8443' }, lookups)
    await middleware.handle(d.ctx, d.next)
    assert.deepEqual([...d.domainLookups()], ['acme.example.com'])
  })

  test('no Host header means no lookup and no auto-fill', async ({ assert }) => {
    configure()
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({}, lookups)
    assert.equal(await middleware.handle(d.ctx, d.next), 'handler-ran')
    assert.lengthOf(d.domainLookups(), 0)
    assert.isUndefined(d.rawHeaders['x-tenant-id'])
  })

  test('a Host no tenant claims leaves an existing header untouched rather than refusing it', async ({
    assert,
  }) => {
    // The one case where strict mode deliberately does NOT refuse, and the source says why: "a
    // request without a domain claim cannot mismatch a domain". So header-based routing keeps working
    // for hosts the package does not manage, and the header is passed through unchanged rather than
    // being cleared, which would break it.
    configure()
    const { middleware, lookups } = middlewareWith(() => null)
    const d = drive({ 'host': 'unclaimed.example.com', 'x-tenant-id': OTHER_TENANT_ID }, lookups)
    assert.equal(await middleware.handle(d.ctx, d.next), 'handler-ran')
    assert.deepEqual([...d.domainLookups()], ['unclaimed.example.com'])
    assert.equal(d.rawHeaders['x-tenant-id'], OTHER_TENANT_ID)
  })

  test('the tenant it loaded by domain is primed into the by-id cache, so the guard does not load it again', async ({
    assert,
  }) => {
    // `primeResolvedTenant` is the reason this middleware costs one backoffice round trip instead of
    // two: it already has the row, and the guard's next read is by id. Asserted through the real
    // cache object, injected by the seam the kernel publishes for it, because the claim is that the
    // ENTRY exists under the tenant's id and not that some function was called.
    configure({ resolverCache: { enabled: true, ttlMs: 60_000, maxEntries: 10 } })
    const cache = new TenantResolutionCache()
    __setResolutionCacheForTests(cache)
    const row = tenantRow()
    const { middleware, lookups } = middlewareWith(() => row)
    const d = drive({ host: 'acme.example.com' }, lookups)
    assert.isUndefined(cache.get(TENANT_ID))
    await middleware.handle(d.ctx, d.next)
    assert.strictEqual(cache.get(TENANT_ID), row)
  })

  test('with the cache switched off nothing is primed, and that is an absence rather than an empty entry', async ({
    assert,
  }) => {
    // The opt-in half. `resolver.cache` is only resolved when the host wrote the block, so an
    // unconfigured host must reach `primeResolvedTenant`'s early return and leave the cache empty.
    // The failure this rules out is a prime that runs anyway and holds a tenant model for a TTL the
    // host never chose, which is the shape where "no cache configured" becomes "a cache with
    // defaults nobody asked for".
    configure()
    const cache = new TenantResolutionCache()
    __setResolutionCacheForTests(cache)
    const { middleware, lookups } = middlewareWith(() => tenantRow())
    const d = drive({ host: 'acme.example.com' }, lookups)
    await middleware.handle(d.ctx, d.next)
    assert.equal(d.rawHeaders['x-tenant-id'], TENANT_ID)
    assert.isUndefined(cache.get(TENANT_ID))
  })
})
