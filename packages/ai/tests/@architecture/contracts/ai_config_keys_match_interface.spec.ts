import { test } from '@japa/runner'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { AI_CONFIG_KEYS } from '../../../src/config/validate_config.js'

const SOURCE = new URL('../../../src/config/define_config.ts', import.meta.url)

/** The field names `interface AiConfig` declares, read from the declaration itself. */
function declaredFields(): string[] {
  const text = readFileSync(SOURCE, 'utf8')
  const file = ts.createSourceFile('define_config.ts', text, ts.ScriptTarget.Latest, true)
  let fields: string[] | null = null
  file.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === 'AiConfig') {
      fields = node.members.map((member) => member.name?.getText(file) ?? '')
    }
  })
  if (fields === null)
    throw new Error('interface AiConfig not found in src/config/define_config.ts')
  return fields
}

/**
 * The list that refuses an unknown top-level option is only as good as its being
 * complete, and it is hand-written. Both directions matter and they fail differently:
 * a name missing from the list refuses a config that has always worked, and a field
 * added to the interface without a row here is an option a host can write and never
 * have read. Neither shows up in a test of the validator itself, because the
 * validator agrees with its own list by construction.
 */
test.group('contracts | the top-level key list tracks the interface', () => {
  test('every field AiConfig declares is accepted', ({ assert }) => {
    const missing = declaredFields().filter((field) => !AI_CONFIG_KEYS.includes(field))
    assert.deepEqual(missing, [], `AiConfig fields absent from AI_CONFIG_KEYS: ${missing}`)
  })

  test('every accepted key is a field AiConfig declares', ({ assert }) => {
    const declared = declaredFields()
    const stale = AI_CONFIG_KEYS.filter((key) => !declared.includes(key))
    assert.deepEqual(stale, [], `AI_CONFIG_KEYS names fields AiConfig no longer has: ${stale}`)
  })

  test('the comparison ran over a real interface', ({ assert }) => {
    // Both assertions above pass over two empty lists. AiConfig is the package's
    // largest config surface; if this ever reads as small, the parse broke rather
    // than the interface shrinking.
    assert.isAbove(declaredFields().length, 20)
  })
})
