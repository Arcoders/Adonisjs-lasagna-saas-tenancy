import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { AI_SPAN } from '../../../src/config/constants.js'
import { walkTsFiles } from '../../helpers/walk_ts_files.js'

const SRC = fileURLToPath(new URL('../../../src', import.meta.url))

function sources(): { path: string; code: string }[] {
  return [...walkTsFiles(SRC)].map((path) => ({ path, code: readFileSync(path, 'utf8') }))
}

/** Call sites of the phase, i.e. `AI_SPAN.<key>` used anywhere but its own declaration. */
function emittersOf(key: string): string[] {
  const use = new RegExp(`AI_SPAN\\.${key}\\b`)
  return sources()
    .filter(({ path, code }) => !path.endsWith('constants.ts') && use.test(code))
    .map(({ path }) => path)
}

test.group('architectural: the AI_SPAN taxonomy', () => {
  test('every phase in the taxonomy has an emitter', ({ assert }) => {
    // A taxonomy entry with no emitter is a lie: it documents a phase an operator can
    // look for in a trace, will not find, and will then spend an hour assuming their
    // sampling config is broken.
    const orphans = Object.keys(AI_SPAN).filter((key) => emittersOf(key).length === 0)
    assert.deepEqual(orphans, [], `AI_SPAN phases with no emitter: ${orphans.join(', ')}`)
  })

  test('the root phase is emitted by the chat controller', ({ assert }) => {
    // The root has to open where the REQUEST starts, not where the model call starts.
    // That is the whole reason this taxonomy exists: `ai.stream` began at the dial, so
    // a slow input guard or a slow retrieval was attributed to the provider.
    const emitters = emittersOf('request')
    assert.isTrue(emitters.some((path) => path.endsWith('ai_chat_controller.ts')))
  })

  test('the provider phase is emitted by the streaming spine', ({ assert }) => {
    const emitters = emittersOf('providerCall')
    assert.isTrue(emitters.some((path) => path.endsWith('stream_extension.ts')))
  })

  test('every span name is `ai.`-prefixed and lower snake', ({ assert }) => {
    for (const name of Object.values(AI_SPAN)) {
      assert.match(name, /^ai\.[a-z][a-z_]*$/, `${name} is not a well-formed span name`)
    }
  })

  test('the taxonomy has no duplicate names', ({ assert }) => {
    const names = Object.values(AI_SPAN)
    assert.equal(new Set(names).size, names.length)
  })

  test('no source file spells a span name as a literal', ({ assert }) => {
    // Single-sourced, so renaming a phase is one edit and a dashboard can be written
    // against something that cannot silently fork.
    const offenders = sources()
      .filter(({ path }) => !path.endsWith('constants.ts'))
      .filter(({ code }) =>
        Object.values(AI_SPAN).some(
          (name) => code.includes(`'${name}'`) || code.includes(`"${name}"`)
        )
      )
      .map(({ path }) => path)
    assert.deepEqual(offenders, [])
  })
})
