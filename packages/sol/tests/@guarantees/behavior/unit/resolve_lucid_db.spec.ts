import { test } from '@japa/runner'
import type { ApplicationService } from '@adonisjs/core/types'
import { resolveLucidDb } from '../../../../src/sdk/lucid_db.js'

/**
 * The one place the `'lucid.db'` container binding is spelled.
 *
 * WHY A FOURTEEN-LINE MODULE IS WORTH A SPEC. The binding is a STRING that Lucid registers and does
 * not type, so reaching it needs a cast, and a cast is the one construct in this language that
 * makes a wrong answer compile. `container.make('lucid.dba' as never)` typechecks, builds, passes
 * every lint rule and every golden, and fails at runtime inside whichever satellite provider called
 * it, on a host, at boot. The module exists so that there is exactly one occurrence of that string
 * to get wrong, and nothing in the compiler can hold it to the right one.
 *
 * The container is a hand-built fake rather than a booted app because the subject is the ARGUMENT
 * passed to `make` and the identity of what comes back. A real container would prove that Lucid
 * registers something under that key, which is Lucid's own guarantee and not this module's.
 */

/** The slice of the container this helper touches, recording what it was asked for. */
const appWithContainer = (answer: unknown) => {
  const asked: unknown[] = []
  const app = {
    container: {
      make: async (binding: unknown) => {
        asked.push(binding)
        return answer
      },
    },
  } as unknown as ApplicationService
  return { app, asked }
}

test.group('lucid db | the binding name, and nothing else', () => {
  test('IT ASKS THE CONTAINER FOR `lucid.db`, exactly once and exactly that', async ({
    assert,
  }) => {
    // The whole content of the module. A typo here is a `make` that never resolves, and the
    // assertion is on the string rather than on the outcome because a fake that answered anything
    // to any key would make an outcome assertion pass over the wrong binding.
    const db = { connection: () => ({}) }
    const { app, asked } = appWithContainer(db)
    await resolveLucidDb(app)
    assert.deepEqual(asked, ['lucid.db'])
  })

  test('what the container answers is what the caller gets, by identity', async ({ assert }) => {
    // Identity and not shape, because the callers narrow the returned `Database` to the few query
    // methods they use, so a copy, a proxy or a freshly built instance would satisfy a shape
    // assertion and give a satellite provider a database that is not the host's.
    const db = { connection: () => ({}) }
    const { app } = appWithContainer(db)
    assert.strictEqual(await resolveLucidDb(app), db)
  })

  test('A FAILED RESOLUTION PROPAGATES rather than coming back as an absent database', async ({
    assert,
  }) => {
    // The posture that matters at boot. This helper adds no catch, so a container that cannot build
    // the binding rejects at the provider that called it, with the container's own message. Swallowed
    // into an `undefined` return it would be a provider that boots clean and a tenant query that
    // fails later with `cannot read properties of undefined`, which is the absence conflated with a
    // value this package is built to refuse.
    const app = {
      container: {
        make: async () => {
          throw new Error('cannot resolve lucid.db: the provider is not registered')
        },
      },
    } as unknown as ApplicationService
    await assert.rejects(() => resolveLucidDb(app), /cannot resolve lucid\.db/)
  })

  test('it returns the promise rather than awaiting it, so the caller owns the wait', async ({
    assert,
  }) => {
    // A satellite provider calls this in `register`, where the container is not ready to build
    // anything yet, and an `async` wrapper here would start the resolution one microtask earlier
    // and hide which call site actually waited. The observable form of that is simply that a
    // promise comes back, so this asserts the shape of the return and then drains it.
    const db = { connection: () => ({}) }
    const { app } = appWithContainer(db)
    const pending = resolveLucidDb(app)
    assert.instanceOf(pending, Promise)
    assert.strictEqual(await pending, db)
  })
})
