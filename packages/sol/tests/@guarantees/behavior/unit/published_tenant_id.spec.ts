import { test } from '@japa/runner'
import type { HttpRequest } from '@adonisjs/core/http'
import { resolveTenantId } from '../../../../src/tenancy.js'
import {
  __resetResolverRegistryCacheForTests,
  resolveTenantId as syncImplementation,
  setResolverRegistry,
} from '../../../../src/http/request_macros.js'
import type TenantResolverRegistry from '../../../../src/identity/registry.js'

/**
 * The root entry's `resolveTenantId`, which is a DECLARATION that delegates rather than a re-export.
 *
 * Why it needs a case of its own rather than resting on the implementation's: what the compiler holds
 * is the SIGNATURE, so a delegate wired to the wrong function of the same shape typechecks clean.
 * `request_macros.ts` exports three functions that take a request and answer `string | undefined`,
 * and `memoizedTenantId` is one of them: wiring the published helper to it compiles, passes every
 * other case in this suite, and answers `undefined` on the first request of every process, which is
 * exactly the attribution the publication exists to serve. Watched failing against that plant.
 */
test.group('the published resolveTenantId delegates to the synchronous resolver', (group) => {
  group.each.setup(() => {
    setResolverRegistry(undefined)
    __resetResolverRegistryCacheForTests()
    return () => {
      setResolverRegistry(undefined)
      __resetResolverRegistryCacheForTests()
    }
  })

  /** A registry whose synchronous chain answers `resolves`, or answers with no tenant at all. */
  function seedRegistry(resolves: string | undefined): void {
    setResolverRegistry({
      resolveSync: () => (resolves === undefined ? undefined : { type: 'id', tenantId: resolves }),
    } as unknown as TenantResolverRegistry)
  }

  const anyRequest = {} as HttpRequest

  test('it answers the id the synchronous chain resolved', ({ assert }) => {
    seedRegistry('tenant_a')
    assert.equal(resolveTenantId(anyRequest), 'tenant_a')
  })

  test('it answers undefined when the chain resolves no tenant, rather than throwing', ({
    assert,
  }) => {
    seedRegistry(undefined)
    assert.isUndefined(resolveTenantId(anyRequest))
  })

  test('it is the same answer the implementation gives, which is what a delegate claims', ({
    assert,
  }) => {
    seedRegistry('tenant_b')
    assert.equal(resolveTenantId(anyRequest), syncImplementation(anyRequest))
  })
})
