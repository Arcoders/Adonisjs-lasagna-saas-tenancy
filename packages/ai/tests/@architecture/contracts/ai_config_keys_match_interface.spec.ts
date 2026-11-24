import { test } from '@japa/runner'
import ts from 'typescript'
import { readFileSync } from 'node:fs'
import { AI_CONFIG_BLOCKS } from '../../../src/config/config_blocks.js'
import { AI_CONFIG_KEY_SPECS } from '../../../src/config/config_keys.generated.js'

const SOURCE = new URL('../../../src/config/define_config.ts', import.meta.url)

/**
 * The field names an interface declares ITSELF, read from the declaration.
 *
 * This is deliberately the shipped reader, `node.members` and nothing more, and it is deliberately
 * NOT what the generator does. Comparing a generated list against a second heritage-resolving
 * reader written here would be an existence check against itself: the two would agree because they
 * implement the same algorithm, which is exactly how the diff guard reads green over an incomplete
 * parse. So this reader stays naive, it is used only on interfaces with no `extends` clause, and
 * the inheritance half is asserted BY NAME in the group below.
 */
function ownFieldsOf(interfaceName: string): string[] {
  const text = readFileSync(SOURCE, 'utf8')
  const file = ts.createSourceFile('define_config.ts', text, ts.ScriptTarget.Latest, true)
  let fields: string[] | null = null
  let heritage = false
  file.forEachChild((node) => {
    if (ts.isInterfaceDeclaration(node) && node.name.text === interfaceName) {
      fields = node.members.map((member) => member.name?.getText(file) ?? '')
      heritage = (node.heritageClauses?.length ?? 0) > 0
    }
  })
  if (fields === null)
    throw new Error(`interface ${interfaceName} not found in src/config/define_config.ts`)
  if (heritage)
    throw new Error(
      `${interfaceName} has a heritage clause, so its OWN members are not its accepted keys. ` +
        'Use the by-name group instead: that is the whole finding this spec was rewritten for.'
    )
  return fields
}

/** A block's accepted keys, refusing to read an open block as an empty one. */
function keysOf(block: (typeof AI_CONFIG_BLOCKS)[number]): readonly string[] {
  const spec = AI_CONFIG_KEY_SPECS[block]
  if (spec.kind === 'open')
    throw new Error(`${block} is an open key domain (${spec.reason}), so it has no key list`)
  return spec.keys
}

/**
 * The list that refuses an unknown top-level option is only as good as its being complete, and
 * both directions fail differently: a name missing from the list refuses a config that has always
 * worked, and a field added to the interface without a row is an option a host can write and never
 * have read. Neither shows up in a test of the validator itself, because the validator agrees with
 * its own list by construction.
 */
test.group('contracts | the top-level key list tracks the interface', () => {
  test('every field AiConfig declares is accepted', ({ assert }) => {
    const missing = ownFieldsOf('AiConfig').filter((field) => !keysOf('root').includes(field))
    assert.deepEqual(missing, [], `AiConfig fields absent from the root key list: ${missing}`)
  })

  test('every accepted key is a field AiConfig declares', ({ assert }) => {
    const declared = ownFieldsOf('AiConfig')
    const stale = keysOf('root').filter((key) => !declared.includes(key))
    assert.deepEqual(stale, [], `the root key list names fields AiConfig no longer has: ${stale}`)
  })

  test('the comparison ran over a real interface', ({ assert }) => {
    // Both assertions above pass over two empty lists. AiConfig is the package's largest config
    // surface; if this ever reads as small, the parse broke rather than the interface shrinking.
    assert.isAbove(ownFieldsOf('AiConfig').length, 20)
  })
})

/**
 * THE ANTI-INCOMPLETE-PARSE GROUP, and it is the reason this file was rewritten.
 *
 * The shipped reader was `node.members`, and `AIEmbeddingConfig extends AIProviderConfig`. A list
 * built that way carries twelve keys and not seventeen, and the five it drops include `apiKey`,
 * which is REQUIRED and read at `assertEmbeddingConfig`. A walk against that list refuses EVERY
 * VALID EMBEDDING CONFIG, on the highest-consequence block in the file, while a guard that diffs
 * the generated file against a fresh run of the same incomplete parse reads green throughout: an
 * existence check that finds the symbol and not the form.
 *
 * So the inherited names are asserted here, one at a time, by name. A reader that stops at
 * `node.members` cannot satisfy this group, and no second implementation of heritage resolution is
 * written anywhere a test can agree with itself.
 */
test.group('contracts | the generated lists resolve what an interface inherits', () => {
  for (const inherited of ['apiKey', 'baseUrl', 'defaultModel', 'allowedModels', 'apiVersion']) {
    test(`the embedding list carries ${inherited}, which AIProviderConfig declares`, ({
      assert,
    }) => {
      assert.include(
        keysOf('embedding'),
        inherited,
        `embedding is missing the inherited \`${inherited}\`. A walk against this list refuses ` +
          'every valid embedding config, and `apiKey` is required.'
      )
    })
  }

  for (const inherited of ['name', 'description', 'inputSchema', 'mode']) {
    test(`the tools.registry[] list carries ${inherited}, which AIToolDefinition declares`, ({
      assert,
    }) => {
      // The second inheritance instance, `AIToolHostDefinition extends AIToolDefinition`, and its
      // base is declared in a DIFFERENT module, which is why the generator follows imports rather
      // than stopping at `define_config.ts`.
      assert.include(keysOf('tools.registry[]'), inherited)
    })
  }

  test('the four provider paths each get their own list from the one interface', ({ assert }) => {
    // A field added to `AIProviderConfig` has to appear in all FOUR at once, which is why a block
    // is named by its config path and not by its type, and why `embedding` is in this loop with a
    // subset assertion rather than an equality one: it inherits those fields and declares twelve
    // more. `AIProviderConfig` has no heritage clause of its own, so the naive reader is sound on
    // it, which is the one place in this file it is allowed to be used against a list.
    const base = ownFieldsOf('AIProviderConfig')
    for (const block of ['claude', 'deepseek', 'kimi'] as const) {
      assert.deepEqual(
        [...keysOf(block)].sort(),
        [...base].sort(),
        `${block} does not carry exactly what AIProviderConfig declares`
      )
    }
    const missing = base.filter((field) => !keysOf('embedding').includes(field))
    assert.deepEqual(
      missing,
      [],
      `embedding inherits AIProviderConfig and is missing ${missing}. A field added to the base ` +
        'interface without regenerating is what this case exists to catch, in all four blocks.'
    )
  })
})

/**
 * The same two directions for the companion's nested list, which until P1 was held by nothing.
 *
 * The nested lists had no spec at all, so each agreed with itself by construction: the validator
 * refused an unknown key against a hand-written list, and the list was compared to nothing. P1
 * walked straight into it. Adding `handoffPerTenantPerMinute` to `AICompanionConfig` and
 * forgetting the list would have refused the boot of every host that set the new field, with the
 * message "is not a known option", and the only thing that could have noticed is a host.
 *
 * B3 is what makes that unspellable for all fifty-four blocks rather than checked for one, and
 * this group stays because it is the one block whose history says what the failure costs.
 */
test.group('contracts | the companion key list tracks its interface', () => {
  test('every field AICompanionConfig declares is accepted', ({ assert }) => {
    const missing = ownFieldsOf('AICompanionConfig').filter(
      (field) => !keysOf('companion').includes(field)
    )
    assert.deepEqual(
      missing,
      [],
      `AICompanionConfig fields absent from the companion key list: ${missing}. A host that sets ` +
        'one of these is refused at boot with "is not a known option" on a field this package ' +
        'publishes.'
    )
  })

  test('every accepted companion key is a field the interface declares', ({ assert }) => {
    const declared = ownFieldsOf('AICompanionConfig')
    const stale = keysOf('companion').filter((key) => !declared.includes(key))
    assert.deepEqual(
      stale,
      [],
      `the companion key list names fields AICompanionConfig no longer has: ${stale}. An accepted ` +
        'key with no field is an option a host can write and nothing will ever read.'
    )
  })

  test('both of P1 rate fields are in the list, which is what this group was added for', ({
    assert,
  }) => {
    assert.include(keysOf('companion'), 'handoffPerMinute')
    assert.include(keysOf('companion'), 'handoffPerTenantPerMinute')
  })
})

/**
 * The closed array and the generated table are total over each other.
 *
 * The compiler already holds this, in both directions, which is what makes a new nested block a
 * build failure rather than a review question. The reason it is ALSO a case here is that the
 * compiler holds it over the array as written and this reads the array at runtime: a `Record` whose
 * key union came from a const assertion is checked once, at the generated file, and nothing else in
 * the package ever looks at `AI_CONFIG_BLOCKS`. An array nothing reads is an array a later
 * simplification deletes.
 */
test.group('contracts | the block array and the generated specs agree', () => {
  test('every declared block has a spec and every spec has a declared block', ({ assert }) => {
    assert.deepEqual([...Object.keys(AI_CONFIG_KEY_SPECS)].sort(), [...AI_CONFIG_BLOCKS].sort())
  })

  test('an open block records WHY it is open rather than carrying an empty list', ({ assert }) => {
    const open = AI_CONFIG_BLOCKS.filter((block) => AI_CONFIG_KEY_SPECS[block].kind === 'open')
    assert.isAbove(open.length, 0, 'this config has open key domains; none were recorded')
    for (const block of open) {
      const spec = AI_CONFIG_KEY_SPECS[block]
      assert.isTrue(spec.kind === 'open' && spec.reason.length > 0, `${block} has no reason`)
    }
  })

  test('models.tasks is open and the declaration behind it is not', ({ assert }) => {
    // The pair that says the two kinds are distinguishable: the Record is open, and the value it
    // holds has exactly one accepted key, which is what the task-declaration walk refuses against.
    assert.equal(AI_CONFIG_KEY_SPECS['models.tasks'].kind, 'open')
    assert.deepEqual(keysOf('models.tasks.*'), ['requires'])
  })
})
