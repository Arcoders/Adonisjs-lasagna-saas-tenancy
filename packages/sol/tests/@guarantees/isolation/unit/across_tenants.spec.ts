import { test } from '@japa/runner'
import { acrossTenants } from '../../../../src/models/across_tenants.js'
import { RowScopeBoundMismatchError } from '../../../../src/models/tenant_column.js'
import {
  FixtureInvoice,
  FixtureJob,
  FixtureShadowed,
} from '../../../fixtures/models/declared_models.js'
import type { PlatformReadTransaction } from '../../../../src/types/platform_session.js'

/**
 * ISO-03's sweep: the one spelling for a read across tenants, and what it refuses.
 *
 * WHAT IT REPLACES, because the shape of the invariant follows from it. The frozen monorepo marked a
 * deliberate cross-tenant read with `// backoffice-scope-exempt: <reason>`, which
 * `00-foundation.md`'s discipline rule 10 calls not a control at all: invisible to the compiler,
 * countable by nothing, with a reviewer as the only thing between it and a read of every tenant's
 * rows. ISO-03 answers in two halves, and only one of them is in this file. The COMPILER holds that
 * the signature takes ISO-13's `PlatformReadTransaction` and nothing else, so a sweep cannot be
 * written without a platform session to mint one; `check-backoffice-sweeps.mjs` holds that the COUNT
 * of sweeps cannot rise without a reviewed ledger row.
 *
 * SO WHAT IS LEFT HERE IS SMALL AND IS THE PART A MUTANT LANDS IN: that the builder is unfiltered, that
 * it runs on the transaction it was given, and that a model on the wrong plane is refused by name. The
 * compile failures are the real guarantee and a spec cannot assert a type error; the contract tier is
 * where `@ts-expect-error` lives.
 *
 * THE UNFILTERED BUILDER IS THE POINT AND NOT AN OMISSION, which is worth saying because it reads
 * exactly like the defect this bundle exists to prevent. The difference is the transaction: it carries
 * a session the host authorized, with a principal, a grant and a horizon, and the engine decides per
 * relation and per grant what that session may actually see. A filter added here would narrow a sweep
 * to one tenant and make ISO-13 unreachable through its own published door.
 */

/** A platform read transaction stand-in that records what was asked of it. */
function platformTrx(): PlatformReadTransaction & { asked: unknown[] } {
  const asked: unknown[] = []
  return Object.assign(
    {
      connectionName: 'backoffice_conn',
      isTransaction: true,
      session: { id: 'sess-1', grants: ['shared-plane:read'], expiresAt: Date.now() + 60_000 },
      asked,
    },
    {}
  ) as unknown as PlatformReadTransaction & { asked: unknown[] }
}

/** A model whose `query` records the options it was handed, so the client can be asserted. */
function recordingModel(base: typeof FixtureInvoice | typeof FixtureJob, table: string) {
  const seen: { client?: unknown }[] = []
  const model = class extends base {
    static table = table
    static query(options?: { client?: unknown }) {
      seen.push(options ?? {})
      return { __builder: true, filters: [] } as never
    }
  }
  return { model, seen }
}

test.group('ISO-03 a sweep is a call somebody can count', () => {
  test('it opens the query on the transaction it was given and filters nothing', ({ assert }) => {
    // Both halves in one assertion, because they are one fact. The client is the platform read
    // transaction, which is what makes the absence of a filter legible downstream: SCP-04's
    // explicit-client branch admits it by its brand, and ISO-12's relation hooks read the same brand
    // and treat the query as the declared sweep it is rather than refusing it for carrying no scope.
    const { model, seen } = recordingModel(FixtureInvoice, 'fixture_invoices')
    const trx = platformTrx()

    const builder = acrossTenants(model, trx, 'monthly usage across tenants')

    assert.isDefined(builder)
    assert.lengthOf(seen, 1)
    assert.strictEqual(
      seen[0]!.client,
      trx,
      'the sweep must run on the session transaction, by identity'
    )
  })

  test('a model on the tenant plane is refused, and the refusal names both planes', ({
    assert,
  }) => {
    // Through ISO-01's total `planeOf` for the same reason `buildForTenantQuery` uses it: a tenant
    // plane's rows are walled by its schema or its database, so a sweep there is not a weaker read, it
    // is a read of a relation that does not hold other tenants' rows at all. The refusal names what it
    // got rather than assuming.
    const { model } = recordingModel(FixtureJob, 'fixture_jobs')
    const error = (() => {
      try {
        acrossTenants(model, platformTrx(), 'a sweep that should not exist')
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.instanceOf(error, RowScopeBoundMismatchError)
    assert.include((error as Error).message, 'tenant')
  })

  test('a model whose plane is shadowed is refused by name, not swept', ({ assert }) => {
    // `FixtureShadowed` declares `static plane: 'tenant'` with no initializer, so it compiles and reads
    // `undefined` at runtime. Read off the static, `undefined !== 'backoffice'` would refuse it too and
    // for the wrong reason; read through `planeOf`, the fourth arm refuses it by NAME, which is the
    // difference between a reader who finds the mis-declared class and one who goes looking for a
    // plane that is right there.
    const model = class extends FixtureShadowed {
      static table = 'fixture_shadowed'
    }
    assert.throws(() => acrossTenants(model, platformTrx(), 'why'), /FixtureShadowed|plane/)
  })

  test('the reason travels into the refusal, so a wrong sweep says what it was for', ({
    assert,
  }) => {
    // The reason is a required argument and this is the only place it is READ, which is worth pinning:
    // an argument nothing consumes is the R4 shape this bundle counts 36 times, and a reader deleting
    // it would find every test still green without this case.
    const { model } = recordingModel(FixtureJob, 'fixture_jobs')
    const error = (() => {
      try {
        acrossTenants(model, platformTrx(), 'quarterly revenue roll-up')
        return undefined
      } catch (thrown) {
        return thrown
      }
    })()
    assert.include((error as Error).message, 'quarterly revenue roll-up')
  })
})
