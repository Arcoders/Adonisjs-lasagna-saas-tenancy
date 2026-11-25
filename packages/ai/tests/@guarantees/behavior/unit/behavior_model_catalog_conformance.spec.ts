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
    // K1 (D12-I1). THE SENTENCE IS PRODUCTION'S NOW, which is the whole of this rail at this
    // seam: the harness reports what a boot or a request path reports rather than its own
    // paraphrase of it. Rewritten in place with the reason rather than quietly relaxed, under
    // discipline rule 9: what may not change is that the mutant for the pattern this case
    // closes still makes it go red.
    // `admitSeamContract` is what a boot calls, and its sentence names the version this
    // build implements. One of the four hand-rolls this case used to pin.
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /newer than the 1 this satellite implements/)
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
    // K1 (D12-I1). THE SENTENCE IS PRODUCTION'S NOW, which is the whole of this rail at this
    // seam: the harness reports what a boot or a request path reports rather than its own
    // paraphrase of it. Rewritten in place with the reason rather than quietly relaxed, under
    // discipline rule 9: what may not change is that the mutant for the pattern this case
    // closes still makes it go red.
    // `resolveModelCatalog` runs the resolver through `runHostCallback`, so a throw is
    // `resolver_failed` and the detail names the seam and quotes the host's message, bounded.
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /the model catalog failed: no table/)
  })

  test('a catalog the router would refuse is refused here, on the host machine', async ({
    assert,
  }) => {
    const problems = await checkModelCatalogBehavior({
      catalog: resolverOf(async () => ({ models: [{ ...ENTRY, status: 'retired' }] }) as never),
      tenant: fakeTenant,
      expectModel: 'm-1',
    })
    // K1 (D12-I1). THE SENTENCE IS PRODUCTION'S NOW, which is the whole of this rail at this
    // seam: the harness reports what a boot or a request path reports rather than its own
    // paraphrase of it. Rewritten in place with the reason rather than quietly relaxed, under
    // discipline rule 9: what may not change is that the mutant for the pattern this case
    // closes still makes it go red.
    // The harness no longer wraps production's refusal in a sentence of its own: it IS the
    // refusal, which is what "the real validator, not a paraphrase of it" finally means.
    assert.lengthOf(problems, 1)
    assert.match(problems[0]!, /declares status .retired./)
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

  test('an admissible catalog followed by an inadmissible one is reported, naming the second call', async ({
    assert,
  }) => {
    // K2 (D12-I2)'s SECOND mutant, and this case exists because the plant for it SURVIVED. The
    // defect at `conformance.ts:726` is an outcome whose failing arm was dropped: the second read
    // came back inadmissible, `if (secondAdmitted.ok)` was false, and the determinism comparison
    // vanished rather than reporting. `foldOutcome` makes the arm a compile error, so the repair
    // landed; what did not exist was anything that would notice if somebody passed the fold a
    // throwaway accumulator. The document names this mutant and the suite had no witness for it,
    // which is the inverse of the shape D13 measured twice: there the plant was wrong, here the
    // plant is right and the witness was missing.
    let calls = 0
    const problems = await checkModelCatalogBehavior({
      catalog: resolverOf(async () => {
        calls += 1
        return calls === 1
          ? { models: [ENTRY] }
          : ({ models: [{ ...ENTRY, status: 'retired' }] } as never)
      }),
      tenant: fakeTenant,
      expectModel: 'm-1',
    })
    assert.isAbove(calls, 1, 'the suite never asked a second time')
    // The LABEL is what makes it the second call rather than the first, which is the whole of what
    // `foldOutcome`'s first parameter buys: the same production entry is called twice and the two
    // reports have to be told apart.
    assert.include(problems.join(' '), 'the catalog, asked again')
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
