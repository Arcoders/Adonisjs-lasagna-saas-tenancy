import { test } from '@japa/runner'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { AI_CONFIG_KEYS, COMPANION_KEYS } from '../../../src/config/validate_config.js'

const SOURCE = new URL('../../../src/config/define_config.ts', import.meta.url)

/** The field names an interface declares, read from the declaration itself. */
function fieldsOf(interfaceName: string): string[] {
  const text = readFileSync(SOURCE, 'utf8')
  const file = ts.createSourceFile('define_config.ts', text, ts.ScriptTarget.Latest, true)
  let fields: string[] | null = null
  file.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === interfaceName) {
      fields = node.members.map((member) => member.name?.getText(file) ?? '')
    }
  })
  if (fields === null)
    throw new Error(`interface ${interfaceName} not found in src/config/define_config.ts`)
  return fields
}

/** The field names `interface AiConfig` declares. */
function declaredFields(): string[] {
  return fieldsOf('AiConfig')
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

/**
 * The same two directions for the companion's nested list, which until P1 was held by nothing.
 *
 * `AI_CONFIG_KEYS` has had the group above since it was written and the NESTED lists had no spec at
 * all, so each of them agreed with itself by construction: the validator refuses an unknown key
 * against a hand-written list, and the list was compared to nothing. P1 walked straight into it.
 * Adding `handoffPerTenantPerMinute` to `AICompanionConfig` and forgetting this list would have
 * refused the boot of every host that set the new field, with the message "is not a known option",
 * and the only thing that could have noticed is a host.
 *
 * The companion block is the one that got the spec because it is the one P1 extends. The other
 * nested lists are in the same position and this group is the shape to copy for them, which is
 * worth more than a sweep written now over blocks nobody is touching.
 */
test.group('contracts | the companion key list tracks its interface', () => {
  test('every field AICompanionConfig declares is accepted', ({ assert }) => {
    const missing = fieldsOf('AICompanionConfig').filter((field) => !COMPANION_KEYS.includes(field))
    assert.deepEqual(
      missing,
      [],
      `AICompanionConfig fields absent from COMPANION_KEYS: ${missing}. A host that sets one of ` +
        'these is refused at boot with "is not a known option" on a field this package publishes.'
    )
  })

  test('every accepted companion key is a field the interface declares', ({ assert }) => {
    const declared = fieldsOf('AICompanionConfig')
    const stale = COMPANION_KEYS.filter((key) => !declared.includes(key))
    assert.deepEqual(
      stale,
      [],
      `COMPANION_KEYS names fields AICompanionConfig no longer has: ${stale}. An accepted key with ` +
        'no field is an option a host can write and nothing will ever read.'
    )
  })

  test('both of P1 rate fields are in the list, which is what this group was added for', ({
    assert,
  }) => {
    assert.include(COMPANION_KEYS, 'handoffPerMinute')
    assert.include(COMPANION_KEYS, 'handoffPerTenantPerMinute')
  })

  test('the comparison ran over a real interface', ({ assert }) => {
    assert.isAbove(fieldsOf('AICompanionConfig').length, 5)
  })
})
