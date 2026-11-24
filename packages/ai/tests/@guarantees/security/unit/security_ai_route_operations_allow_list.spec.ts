import { test } from '@japa/runner'
import type { IsthmusGuardTrippedPayload } from '@adonisjs-lasagna/sol/types'
import {
  AI_ROUTE_OPERATIONS,
  resolveAiRouteOperations,
  type AiRouteOperation,
} from '../../../../src/boot/mount_gate.js'
import {
  __resetAiGuardCounters,
  __resetAiGuardRateLimit,
  __setAiGuardDispatcherForTests,
} from '../../../../src/guards/ai_guard_audit.js'

/**
 * What a host gets when it names the operations it wants, and what it gets when it
 * names them wrong.
 *
 * The allow-list is a surface control, which is why it lives here rather than under
 * behavior. Its whole value is the property in the last test: a host that wrote a
 * list once must not silently gain an endpoint the day it upgrades this package.
 * Every other option in this repo that widens surface on upgrade has eventually been
 * a security finding, so this one is pinned before it ships rather than after.
 *
 * Pure gate, so no router and no Ignitor: `routes.ts` only adds the router calls.
 */

const settle = () => new Promise<void>((resolve) => setImmediate(resolve))

test.group('AI route operations allow-list', (group) => {
  let captured: IsthmusGuardTrippedPayload[] = []

  group.each.setup(() => {
    captured = []
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
    __setAiGuardDispatcherForTests(async (payload) => {
      captured.push(payload)
    })
  })

  group.each.teardown(() => {
    __setAiGuardDispatcherForTests(undefined)
    __resetAiGuardCounters()
    __resetAiGuardRateLimit()
  })

  test('omitting the option mounts everything, which is what hosts already had', ({ assert }) => {
    // The compatibility half. A host upgrading into this option must see no change at
    // all until it decides to write a list.
    assert.deepEqual(
      [...resolveAiRouteOperations(undefined).mounted].sort(),
      [...AI_ROUTE_OPERATIONS].sort()
    )
  })

  test('a list mounts what it names and nothing else', ({ assert }) => {
    assert.deepEqual([...resolveAiRouteOperations(['budget']).mounted], ['budget'])
    assert.deepEqual([...resolveAiRouteOperations(['chat', 'audit']).mounted].sort(), [
      'audit',
      'chat',
    ])
    // Duplicates are a host's problem to write, not ours to refuse: the set collapses
    // them and the mount walk visits each operation once regardless.
    assert.deepEqual([...resolveAiRouteOperations(['chat', 'chat']).mounted], ['chat'])
  })

  test('an empty list refuses to mount rather than mounting nothing', async ({ assert }) => {
    // The shape that would otherwise be silent. `operations: []` is what a list built
    // from a filter or an env var looks like when it goes wrong, and mounting zero
    // routes turns it into 404s at every AI call with nothing anywhere to explain them.
    assert.throws(
      () => resolveAiRouteOperations([]),
      /Refusing to mount AI routes with an empty `operations` list/
    )
    await settle()
    assert.equal(captured[0]?.id, 'guard.ai_route_mount')
    assert.equal(captured[0]?.metadata.reason, 'operations_empty')
  })

  test('a misspelled operation refuses, naming the vocabulary', async ({ assert }) => {
    // A typo must never read as an operation deliberately left out. Silently dropping
    // `retreive` would hand the host a working mount that is missing a route it asked
    // for, and the first sign of it would be a client 404 in production.
    assert.throws(
      () => resolveAiRouteOperations(['chat', 'retreive' as AiRouteOperation]),
      /Unknown operation\(s\) in `operations`: retreive/
    )
    await settle()
    assert.equal(captured[0]?.metadata.reason, 'operations_unknown')
  })

  test('a value that is not a list refuses instead of iterating characters', async ({ assert }) => {
    // TypeScript stops this for a TS host; a JS one, or a value that came out of JSON,
    // reaches here. `'chat'` is iterable, so without the check it resolves to the
    // operations named c, h, a and t, every one of them unknown, and the error would
    // describe a problem the host does not have.
    assert.throws(
      () => resolveAiRouteOperations('chat' as unknown as readonly AiRouteOperation[]),
      /`operations` must be an array of operation names/
    )
    await settle()
    assert.equal(captured[0]?.metadata.reason, 'operations_not_a_list')
  })

  test('a host that named its operations does not gain one when this package grows', ({
    assert,
  }) => {
    // The property the option exists for, asserted the only way it can be asserted
    // before the seventh operation is written: resolution reads the host's list and
    // nothing else, so whatever the catalogue gains, an explicit list is unmoved.
    const asked: readonly AiRouteOperation[] = ['chat', 'budget']
    const resolved = resolveAiRouteOperations(asked)

    assert.deepEqual([...resolved.mounted].sort(), ['budget', 'chat'])
    const notAsked = AI_ROUTE_OPERATIONS.filter((operation) => !asked.includes(operation))
    assert.isAbove(notAsked.length, 0, 'the catalogue must hold more than this list asks for')
    for (const operation of notAsked) {
      assert.isFalse(
        resolved.mounted.has(operation),
        `${operation} was never asked for and must not be mounted, today or after an upgrade`
      )
    }
  })
})
