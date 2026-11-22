import { test } from '@japa/runner'
import ts from 'typescript'
import { readFileSync } from 'node:fs'

const SOURCE = new URL('../../../src/companion/ai_companion_controller.ts', import.meta.url)

/**
 * `AiCompanionControllerDeps.rateLimiter` is a required member, asserted from the declaration.
 *
 * P1 of `14-companion.md` (D8-I1) names this spec in its own text as the oracle for the half the
 * compiler does not hold, and the distinction is exact. The compiler enforces the required field at
 * every CONSTRUCTION site: omit the dep and the object literal does not typecheck, which is what
 * deleted the `?? DISABLED_AI_RATE_LIMITER` fallback the anonymous handoff used to reach. What
 * nothing in the type system notices is a future author re-marking the member optional and
 * restoring the `??`, because that change makes every call site compile again and the suite go
 * green: the fallback limiter answers `{ count: 0 }` for every key, so no spec that asserts a
 * refusal would even be reached. The declaration itself is therefore the subject, and a question
 * token is the whole finding.
 *
 * WHY THE TYPESCRIPT COMPILER API AND NOT ts-morph, which P1 specifies. ts-morph is present in this
 * repository only as a transitive dependency of api-extractor, so a spec importing it would rest on
 * a package nothing here declares; `typescript` is a direct dependency and
 * `ai_config_keys_match_interface.spec.ts` already reads a declaration this way, so this follows the
 * shipped pattern rather than introducing a second one. `questionToken` is a property of the
 * `PropertySignature` node, which is all either library would be asked for.
 *
 * It is in `@architecture/contracts` because it is a statement about a declaration rather than about
 * behaviour: nothing runs, and a failure here is a design regression rather than a broken request.
 */

/** Blank comments, preserving length, so a mention in prose is never a reference. */
function stripComments(text: string): string {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (hit) => ' '.repeat(hit.length))
}

/** Every member of an interface in the controller, with whether it is optional. */
function membersOf(interfaceName: string): { name: string; optional: boolean }[] {
  const text = readFileSync(SOURCE, 'utf8')
  const file = ts.createSourceFile(
    'ai_companion_controller.ts',
    text,
    ts.ScriptTarget.Latest,
    /* setParentNodes */ true
  )
  let members: { name: string; optional: boolean }[] | null = null
  file.forEachChild((node) => {
    if (!ts.isInterfaceDeclaration(node)) return
    if (node.name.text !== interfaceName) return
    members = node.members.map((member) => ({
      name: member.name?.getText(file) ?? '',
      optional: member.questionToken !== undefined,
    }))
  })
  if (members === null) {
    throw new Error(
      `interface ${interfaceName} not found in src/companion/ai_companion_controller.ts`
    )
  }
  return members
}

test.group('contracts | the companion controller cannot be built without a limiter', () => {
  test('rateLimiter is declared with no question token', ({ assert }) => {
    const member = membersOf('AiCompanionControllerDeps').find((row) => row.name === 'rateLimiter')

    assert.isDefined(
      member,
      'AiCompanionControllerDeps declares no rateLimiter at all, so the route has no bound to pass'
    )
    assert.isFalse(
      member!.optional,
      'rateLimiter must stay required: marked optional, the `?? DISABLED_AI_RATE_LIMITER` fallback ' +
        'compiles again and the one route an anonymous caller reaches falls back to the one ' +
        'limiter in this package built to have no policy and a `{ count: 0 }` consumer'
    )
  })

  test('and the fallback it replaced is not reachable from the controller', ({ assert }) => {
    // The second half of the same property, read off the source rather than the declaration: the
    // required field is what makes the fallback unnecessary, and this says nobody put it back
    // beside the required field, where it would compile and sit dead until the field moved.
    //
    // COMMENTS ARE STRIPPED FIRST, and the first version of this case did not strip them and
    // failed. Two docblocks in that file name `DISABLED_AI_RATE_LIMITER` as the thing P1 and P4
    // removed, which is the explanation a reader needs and exactly what a bare `notInclude` reads
    // as the defect: a grep reporting its own explanation, which this corpus names as its own
    // class. The sanction is on the reference, not on the word.
    const code = stripComments(readFileSync(SOURCE, 'utf8'))
    assert.notInclude(
      code,
      'DISABLED_AI_RATE_LIMITER',
      'the companion controller must not reference the disabled limiter in any code position'
    )
  })

  test('the interface still has optional members, so the assertion is not vacuous', ({
    assert,
  }) => {
    // Without this, a refactor that made every dep required would leave the case above passing for
    // a reason that has nothing to do with P1, and a later author relaxing `rateLimiter` alone
    // would be the only thing the spec could still see. Four deps are legitimately optional and
    // each says why in its own docblock.
    const optional = membersOf('AiCompanionControllerDeps').filter((row) => row.optional)
    assert.isAtLeast(
      optional.length,
      1,
      'the reader is working: it finds optional members where the interface has them'
    )
  })
})
