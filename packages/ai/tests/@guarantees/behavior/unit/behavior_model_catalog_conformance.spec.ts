import { test } from '@japa/runner'
import {
  checkModelCatalogBehavior,
  checkModelCatalogConformance,
} from '../../../../src/testing/conformance.js'
import { MODEL_CATALOG_CONTRACT_VERSION } from '../../../../src/config/model_catalog.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type {
  ModelCatalogEntry,
  ModelCatalogResolver,
} from '../../../../src/config/model_catalog.js'

/**
 * The executable contract a host runs against its own catalog resolver.
 *
 * A contract somebody can run is worth more than one they can read, and this is
 * the spec that proves the suite actually catches the four things it claims to.
 * Each test here is a resolver that looks correct and is not: one that ignores
 * the tenant it was handed, one whose rows the router would refuse, one that
 * answers differently twice in a row, and one that keeps working for a request
 * that has already gone.
 *
 * The last test is the anti-inert half. A conformance suite that returned an
 * empty problem list for everything would pass every test above it, so a
 * genuinely correct resolver has to come back clean.
 */

const ENTRY: ModelCatalogEntry = {
  id: 'm-1',
  provider: 'claude',
  capabilities: ['tools'],
  status: 'active',
}

/**
 * A resolver that honours its signal, so each test below isolates ONE failure.
 * The one deliberate exception is the abort test, which uses {@link ignoringAbort}.
 */
function resolverOf(resolve: ModelCatalogResolver['resolve']): ModelCatalogResolver {
  return {
    contractVersion: MODEL_CATALOG_CONTRACT_VERSION,
    resolve: (request) => {
      if (request.signal.aborted) throw new Error('aborted')
      return resolve(request)
    },
  }
}

function ignoringAbort(resolve: ModelCatalogResolver['resolve']): ModelCatalogResolver {
  return { contractVersion: MODEL_CATALOG_CONTRACT_VERSION, resolve }
}

const sound = resolverOf(async () => ({ models: [ENTRY] }))

test.group('behavior: the model catalog conformance suite', () => {
  test('the shape half refuses something that is not a seam', ({ assert }) => {
    assert.deepEqual(checkModelCatalogConformance(null as never), [
      'catalog must be an object with a resolve() method',
    ])
    assert.deepEqual(checkModelCatalogConformance({} as never), [
      'catalog.resolve must be a function ({ tenant, signal }) => Promise<ModelCatalog>',
    ])
  })

  test('the shape half refuses a version newer than the package implements', ({ assert }) => {
    const problems = checkModelCatalogConformance({
      ...sound,
      contractVersion: MODEL_CATALOG_CONTRACT_VERSION + 1,
    })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /newer than this package's/)
  })

  test('the shape half accepts an unversioned resolver', ({ assert }) => {
    assert.deepEqual(checkModelCatalogConformance({ resolve: sound.resolve }), [])
  })

  test('a resolver that throws is reported rather than read as an empty catalog', async ({
    assert,
  }) => {
    const problems = await checkModelCatalogBehavior({
      catalog: resolverOf(async () => {
        throw new Error('no table')
      }),
      tenant: fakeTenant,
      expectModel: 'm-1',
    })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /threw instead of answering: no table/)
  })

  test('a catalog the router would refuse is refused here, on the host machine', async ({
    assert,
  }) => {
    const problems = await checkModelCatalogBehavior({
      catalog: resolverOf(async () => ({ models: [{ ...ENTRY, status: 'retired' }] }) as never),
      tenant: fakeTenant,
      expectModel: 'm-1',
    })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /would be refused at request time/)
  })

  test('a resolver that ignores the tenant it was handed is caught by expectModel', async ({
    assert,
  }) => {
    // The whole point of the required fixture: this resolver is well formed, its
    // rows all validate, and it answers the same thing for everybody. Without a
    // model to look for, nothing above would have noticed.
    const problems = await checkModelCatalogBehavior({
      catalog: resolverOf(async () => ({ models: [{ ...ENTRY, id: 'somebody-elses-model' }] })),
      tenant: fakeTenant,
      expectModel: 'm-1',
    })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /declares no model "m-1" for this tenant/)
  })

  test('a catalog that answers differently twice is caught: routing has to be reproducible', async ({
    assert,
  }) => {
    let calls = 0
    const problems = await checkModelCatalogBehavior({
      catalog: resolverOf(async () => {
        calls += 1
        return { models: calls === 1 ? [ENTRY] : [{ ...ENTRY, id: 'm-2' }] }
      }),
      tenant: fakeTenant,
      expectModel: 'm-1',
    })
    assert.isAbove(calls, 1, 'the suite never asked a second time')
    assert.include(problems.join(' '), 'two consecutive calls returned different models')
  })

  test('a resolver that answers on an aborted signal is caught', async ({ assert }) => {
    const problems = await checkModelCatalogBehavior({
      catalog: ignoringAbort(async () => ({ models: [ENTRY] })),
      tenant: fakeTenant,
      expectModel: 'm-1',
    })
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /answered on an already-aborted signal/)
  })

  test('a sound resolver comes back clean, so none of the above is a suite that always complains', async ({
    assert,
  }) => {
    assert.deepEqual(
      await checkModelCatalogBehavior({
        catalog: sound,
        tenant: fakeTenant,
        expectModel: 'm-1',
      }),
      []
    )
  })
})
