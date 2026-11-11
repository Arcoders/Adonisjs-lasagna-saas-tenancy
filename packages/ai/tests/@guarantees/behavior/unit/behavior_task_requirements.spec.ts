import { test } from '@japa/runner'
import { resolveTaskRequirements } from '../../../../src/services/task_requirements.js'
import { MAX_AI_TASK_NAME_CHARS } from '../../../../src/config/constants.js'
import type { AIModelsConfig } from '../../../../src/config/define_config.js'

/**
 * What a request is for, and what that means a model has to be able to do.
 *
 * The decision this file pins is that the task is DECLARED rather than guessed.
 * The alternative the third input proposed was a wall of regular expressions over
 * the message, falling back to a small model when unsure, and both halves were
 * refused: being wrong about a task is not a missed classification, it changes
 * which vendor gets the document and what the call costs.
 *
 * The second decision is that a task nobody declared REFUSES rather than falling
 * back to the general default. A request that asked for something specific and
 * quietly got the general answer comes back looking like an answer, and a typo in
 * a client's task name is the likeliest way that happens.
 */

const catalog = { resolve: async () => ({ models: [] }) }

function withTasks(tasks: AIModelsConfig['tasks']): AIModelsConfig {
  return tasks === undefined ? { catalog } : { catalog, tasks }
}

test.group('behavior: the task a request declares', () => {
  test('a request that says nothing runs the operation default and requires nothing', ({
    assert,
  }) => {
    const resolved = resolveTaskRequirements({
      declared: undefined,
      op: 'chat',
      models: withTasks(undefined),
    })
    assert.isTrue(resolved.ok)
    assert.deepEqual(resolved.ok ? resolved.requirements : null, {
      task: 'chat',
      requires: [],
      declared: false,
    })
  })

  test('no models block at all behaves exactly as before tasks existed', ({ assert }) => {
    const resolved = resolveTaskRequirements({
      declared: undefined,
      op: 'extract',
      models: undefined,
    })
    assert.isTrue(resolved.ok)
    assert.equal(resolved.ok ? resolved.requirements.task : '', 'extract')
    assert.deepEqual(resolved.ok ? resolved.requirements.requires : null, [])
  })

  test('a task named after the operation is how a host constrains every request of that kind', ({
    assert,
  }) => {
    const resolved = resolveTaskRequirements({
      declared: undefined,
      op: 'chat',
      models: withTasks({ chat: { requires: ['tools'] } }),
    })
    assert.isTrue(resolved.ok)
    assert.deepEqual(resolved.ok ? resolved.requirements.requires : null, ['tools'])
    // `declared` says a human wrote rules for this request rather than it running
    // under none, which is a different thing to read in an audit row.
    assert.isTrue(resolved.ok ? resolved.requirements.declared : false)
  })

  test('a declared task carries its own requirements', ({ assert }) => {
    const resolved = resolveTaskRequirements({
      declared: 'contract_review',
      op: 'chat',
      models: withTasks({ contract_review: { requires: ['reasoning', 'longContext'] } }),
    })
    assert.isTrue(resolved.ok)
    assert.deepEqual(resolved.ok ? resolved.requirements : null, {
      task: 'contract_review',
      requires: ['reasoning', 'longContext'],
      declared: true,
    })
  })

  test('a declared task that requires nothing is a real declaration: the name is the point', ({
    assert,
  }) => {
    const resolved = resolveTaskRequirements({
      declared: 'triage',
      op: 'chat',
      models: withTasks({ triage: {} }),
    })
    assert.isTrue(resolved.ok)
    assert.deepEqual(resolved.ok ? resolved.requirements.requires : null, [])
    assert.isTrue(resolved.ok ? resolved.requirements.declared : false)
  })

  test('an undeclared task is refused rather than run as the general default', ({ assert }) => {
    const resolved = resolveTaskRequirements({
      declared: 'contract_reviewww',
      op: 'chat',
      models: withTasks({ contract_review: { requires: ['reasoning'] } }),
    })
    assert.isFalse(resolved.ok)
    assert.equal(resolved.ok === false ? resolved.reason : '', 'unknown_task')
    assert.include(resolved.ok === false ? resolved.detail : '', 'contract_reviewww')
  })

  test('naming the operation itself is refused when the host declared no such task', ({
    assert,
  }) => {
    // The default is DERIVED, not nameable. Accepting `task: 'chat'` because it
    // happens to match the operation would make the vocabulary half the library's,
    // and a host would have no way to say a name is not on offer.
    const resolved = resolveTaskRequirements({
      declared: 'chat',
      op: 'chat',
      models: withTasks(undefined),
    })
    assert.isFalse(resolved.ok)
    assert.equal(resolved.ok === false ? resolved.reason : '', 'unknown_task')
  })

  test('a task declared for another purpose is still just a name: nothing is inferred', ({
    assert,
  }) => {
    const models = withTasks({ invoice_extraction: { requires: ['vision'] } })
    const onChat = resolveTaskRequirements({ declared: 'invoice_extraction', op: 'chat', models })
    // The library does not decide that an extraction task belongs to the extract
    // operation. What a name means is the host's, all the way down.
    assert.isTrue(onChat.ok)
    assert.deepEqual(onChat.ok ? onChat.requirements.requires : null, ['vision'])
  })

  test('an inherited name is not a declared task: the lookup reads own properties only', ({
    assert,
  }) => {
    // The vocabulary is a plain object and the name is a caller's string, so an
    // index lookup answers for the whole prototype chain. Every one of these came
    // back defined, and the promise that an undeclared name refuses would have had
    // a handful of exceptions nobody wrote down. `__proto__` is the sharp one: it
    // answers with an object, so its `requires` reads as a clean empty list.
    for (const declared of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__']) {
      const resolved = resolveTaskRequirements({
        declared,
        op: 'chat',
        models: withTasks({ contract_review: {} }),
      })
      assert.isFalse(resolved.ok, declared)
      assert.equal(resolved.ok === false ? resolved.reason : '', 'unknown_task', declared)
    }
  })

  test('a task that is not a string is malformed, not unknown', ({ assert }) => {
    for (const declared of [42, {}, [], true, '']) {
      const resolved = resolveTaskRequirements({
        declared,
        op: 'chat',
        models: withTasks({ chat: {} }),
      })
      assert.isFalse(resolved.ok, JSON.stringify(declared))
      assert.equal(resolved.ok === false ? resolved.reason : '', 'malformed_task')
    }
  })

  test('an over-long name is refused before it is matched against anything', ({ assert }) => {
    const resolved = resolveTaskRequirements({
      declared: 'x'.repeat(MAX_AI_TASK_NAME_CHARS + 1),
      op: 'chat',
      models: withTasks({ chat: {} }),
    })
    assert.isFalse(resolved.ok)
    assert.equal(resolved.ok === false ? resolved.reason : '', 'malformed_task')
    // The refusal text carries the caller's string, so it is bounded before it is
    // written anywhere an operator reads.
    assert.isBelow((resolved.ok === false ? resolved.detail : '').length, 400)
  })

  test('null is the same as absent: a client that sends an empty field gets the default', ({
    assert,
  }) => {
    const resolved = resolveTaskRequirements({
      declared: null,
      op: 'retrieval',
      models: withTasks(undefined),
    })
    assert.isTrue(resolved.ok)
    assert.equal(resolved.ok ? resolved.requirements.task : '', 'retrieval')
  })

  test('what the router filters on is a copy, not the host config array', ({ assert }) => {
    const requires = ['vision']
    const resolved = resolveTaskRequirements({
      declared: 'ocr',
      op: 'extract',
      models: withTasks({ ocr: { requires } }),
    })
    assert.isTrue(resolved.ok)
    requires.push('tools')
    assert.deepEqual(resolved.ok ? resolved.requirements.requires : null, ['vision'])
  })
})
