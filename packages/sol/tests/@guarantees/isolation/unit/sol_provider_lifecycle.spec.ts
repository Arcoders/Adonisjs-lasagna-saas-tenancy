import { test } from '@japa/runner'
import type { ApplicationService } from '@adonisjs/core/types'
import SolProvider from '../../../../src/providers/sol_provider.js'
import { INSTALLERS } from '../../../../src/boot/installers.js'
import { __setBootRefusalTerminatorForTests } from '../../../../src/boot/unpublished/boot_refusal.js'

/**
 * THE PROVIDER'S OWN LIFECYCLE DISPATCH, WHICH NOTHING HELD UNTIL 2026-11-07.
 *
 * ROOT 4 OF THE ROUND. Exactly one spec in this package mentioned `SolProvider` and all six of its
 * tests drove `register()` alone, so nothing anywhere called `boot()`, `start()` or `ready()`. A lens
 * planted `void installer.ready` in the dispatcher and measured the result: `check-rls-probe-choke`
 * still printed "ISO-06's choke holds" at exit 0, the suite sat at its EXACT declared floor, the
 * typecheck was clean, and `npm run check` was exit 0 at 26 guards. The same held for the `boot` and
 * `start` loops and for deleting `isolationWiring` from `INSTALLERS` outright. The choke gate holds
 * the call's NAME and its ARGUMENT inside the wiring module; nothing held that the provider ever
 * calls the wiring. That is finding 8 of the round of 2026-11-05 one layer up, and the move of the
 * choke into `ready` is what made it invisible, because `ready` is a phase where sol does almost
 * nothing else.
 *
 * THE DISPATCH IS WITNESSED BY REPLACING THE INSTALLERS' OWN METHODS rather than by a seam, because
 * `INSTALLERS` is already exported and a seam would be a second mechanism. Each member is an object,
 * so a case can put a recorder on it and take it off again; what is under test is the loop, not the
 * installers, so the recorders deliberately do no wiring.
 */

/** A fake app: `createInstallerContext` only stores it, so nothing here is resolved. */
function fakeApp(): ApplicationService {
  return {
    appRoot: new URL('file:///app/'),
    terminate: async () => {},
    booted: async () => {},
    container: { make: async () => ({}) },
    config: { get: () => ({}) },
  } as unknown as ApplicationService
}

type Phase = 'boot' | 'start' | 'ready'

/**
 * Put a recorder on every installer's `phase` method and hand back the restore. The presence of the
 * original matters: assigning a method to an installer that has none would leave the array
 * permanently different from the one the provider ships against, so absence is restored as absence.
 */
function recordPhase(phase: Phase, behaviour?: (label: string) => void) {
  const called: string[] = []
  const saved = INSTALLERS.map((installer) => ({
    installer,
    had: Object.prototype.hasOwnProperty.call(installer, phase),
    original: (installer as unknown as Record<string, unknown>)[phase],
  }))

  for (const installer of INSTALLERS) {
    const label = installer.constructor?.name ?? 'installer'
    ;(installer as unknown as Record<string, unknown>)[phase] = async () => {
      called.push(label)
      behaviour?.(label)
    }
  }

  const restore = (): void => {
    for (const entry of saved) {
      if (entry.had) (entry.installer as unknown as Record<string, unknown>)[phase] = entry.original
      else delete (entry.installer as unknown as Record<string, unknown>)[phase]
    }
  }
  return { called, restore }
}

test.group('the provider dispatches every lifecycle phase to every installer', (group) => {
  group.each.setup(() => {
    return () => __setBootRefusalTerminatorForTests(undefined)
  })

  for (const phase of ['boot', 'start', 'ready'] as const) {
    test(`${phase}() reaches all ${INSTALLERS.length} installers`, async ({ assert }) => {
      const { called, restore } = recordPhase(phase)
      try {
        const provider = new SolProvider(fakeApp())
        await provider[phase]()
      } finally {
        restore()
      }
      // THE COUNT IS THE PROPERTY. Deleting the loop body, replacing `await` with `void`, or
      // dropping an installer from the array all move this number, and none of them moved anything
      // in this repository before.
      assert.lengthOf(
        called,
        INSTALLERS.length,
        `${phase}() must dispatch to every installer in INSTALLERS`
      )
    })
  }

  test('ROOT 1 OF 2026-11-07: a refusal in ready() closes the server and ends the process', async ({
    assert,
  }) => {
    // `providersManager.ready()` runs AFTER `app.start`'s callback has listened, so a throw here
    // rejects `app.start()` into the starter kit's `process.exitCode = 1` catch, and that does NOT
    // exit while a listening socket holds the loop open. Two lenses reproduced a process that kept
    // answering requests, never ready, with the installers after the refusal never run. So sol stops
    // the process itself now.
    const reported: string[] = []
    const terminated: string[] = []
    const exited: number[] = []
    __setBootRefusalTerminatorForTests({
      report: (message) => reported.push(message),
      terminate: async () => {
        terminated.push('terminate')
      },
      exit: (code) => {
        exited.push(code)
      },
    })

    const boom = new Error('ISO-06 refuses this relation (stand-in)')
    const { restore } = recordPhase('ready', (label) => {
      if (label === INSTALLERS[1]?.constructor?.name) throw boom
    })

    let rethrown: unknown
    try {
      const provider = new SolProvider(fakeApp())
      await provider.ready()
    } catch (error) {
      rethrown = error
    } finally {
      restore()
    }

    assert.strictEqual(rethrown, boom, 'the original error is rethrown unchanged, stack included')
    assert.deepEqual(terminated, ['terminate'], 'the listening socket is closed')
    assert.deepEqual(exited, [1], 'and the process ends, which exitCode alone does not do')
    assert.lengthOf(reported, 1)
    assert.include(reported[0]!, 'must not serve')
    assert.include(reported[0]!, boom.message, 'the operator is told WHY, not just that')
  })

  test('a clean ready() neither terminates nor exits', async ({ assert }) => {
    // The null mutant of the case above: without it, a terminator that fired unconditionally would
    // read as a pass and sol would end every host's process on a clean boot.
    const terminated: string[] = []
    const exited: number[] = []
    __setBootRefusalTerminatorForTests({
      report: () => {},
      terminate: async () => {
        terminated.push('terminate')
      },
      exit: (code) => {
        exited.push(code)
      },
    })

    const { restore } = recordPhase('ready')
    try {
      const provider = new SolProvider(fakeApp())
      await provider.ready()
    } finally {
      restore()
    }

    assert.lengthOf(terminated, 0)
    assert.lengthOf(exited, 0)
  })
})
