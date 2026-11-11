import { test } from '@japa/runner'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import ts from 'typescript'

/**
 * CTR-07's acceptance criterion, and the one three earlier docblocks claimed with nothing behind it.
 *
 * `12-contracts.md`'s CTR-07 says `SOL_ERROR_CODES` lives "in a module that imports nothing", so that
 * "the module's transitive import graph stays empty", and it names an "acceptance spec about an empty
 * import graph" as what keeps that true. MEASURED ON 2026-11-11 BEFORE WRITING THIS FILE: no such
 * spec existed and no gate held the property either, while SIX modules asserted it in prose.
 * `src/contracts/tracer.ts` opens with "it imports NOTHING" and `src/contracts/failure_policy.ts`
 * with the same, both landed earlier in this wave, and the three other contract modules say it too.
 * That is a load-bearing claim with no control, which `CLAUDE.md`'s first convention says must become
 * a type, acquire a named spec, or be deleted. It cannot be a type, so this is the named spec, and it
 * covers the five modules that made the claim before CTR-07 as well as CTR-07's own.
 *
 * WHY THE PROPERTY IS LOAD-BEARING AND NOT TIDINESS. The whole argument for a separate vocabulary
 * module is that a satellite matching on a code, or building a total map over a posture, can import
 * the vocabulary WITHOUT dragging a class, its base class and that base's module graph in behind it.
 * CTR-07 puts it as the reason demand 6's objection to importing the class does not apply. One
 * `import` here, even a type-only one of a sibling, and that argument is gone: the satellite's bundle
 * grows and the vocabulary stops being free to take.
 *
 * WHY IT IS A SPEC AND NOT ONLY A GATE, which is the same split CTR-01 made deliberately in the file
 * beside this one. A developer who adds an import and runs `npm test` finds out without reaching for
 * the guard register, and this suite runs in a bare process with no database, which is exactly the
 * environment the claim is about.
 *
 * THE LIST IS HELD IN BOTH DIRECTIONS. Every module under `src/contracts/` must be in it, so a sixth
 * contract cannot join the directory and quietly carry imports, and every module named in it must
 * exist, so a rename cannot leave a case passing over nothing. `src/exceptions/error_codes.ts` is in
 * the list by name because it sits in a directory whose other members are classes that import
 * plenty.
 *
 * WHAT IT DOES NOT DO: it reads each named module's own import list and not the closure beneath it,
 * because with an empty list there is no closure to walk. The moment a module here acquires one
 * legitimate import, this spec stops being sufficient and the case that replaces it has to resolve
 * the graph.
 */

const SRC = fileURLToPath(new URL('../../../src/', import.meta.url))

/** The directory whose every module must be import-free, by `24-layout.md`'s purpose for it. */
const CONTRACTS = 'contracts'

/**
 * Every module that promises an empty import graph.
 *
 * The five under `contracts/` are there because the directory exists for exactly this property;
 * `exceptions/error_codes.ts` is named individually because its neighbours are exception classes
 * that import a framework base class.
 */
const ZERO_IMPORT_MODULES = [
  'contracts/breaker.ts',
  'contracts/cache.ts',
  'contracts/failure_policy.ts',
  'contracts/queue.ts',
  'contracts/tracer.ts',
  'exceptions/error_codes.ts',
]

/**
 * Every module specifier a source names, off the parse tree.
 *
 * Static imports, re-exports and dynamic `import()` all count, and a type-only import counts too:
 * `import type` emits nothing at runtime but it still ties this module's declarations to another
 * file, so a satellite reading the vocabulary's types pulls that file into its own typecheck. The
 * parse tree and not a grep, because every one of these modules explains in prose why it imports
 * nothing, and a text rule would report the explanation.
 */
function specifiersOf(source: string, path: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS)
  const found: string[] = []
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      found.push(node.moduleSpecifier.text)
    }
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      // Bound before the guard rather than indexed twice: under `noUncheckedIndexedAccess` an
      // element read is possibly undefined, and the `.mjs` gates never meet that because they are
      // not typechecked at all.
      const first = node.arguments[0]
      if (first !== undefined && ts.isStringLiteral(first)) found.push(first.text)
    }
    if (ts.isImportEqualsDeclaration(node)) found.push(node.name.text)
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return found
}

test.group('CTR-07: the vocabularies import nothing', () => {
  for (const rel of ZERO_IMPORT_MODULES) {
    test(`${rel} names no module specifier at all`, ({ assert }) => {
      const source = readFileSync(join(SRC, rel), 'utf8')
      assert.deepEqual(
        specifiersOf(source, rel),
        [],
        'a vocabulary a satellite imports must not drag a module graph in behind it, which is the whole reason it is a separate module'
      )
    })
  }

  test('every module under src/contracts/ is in the list', ({ assert }) => {
    // The reverse direction. Without it a sixth contract joins the directory carrying imports and
    // every case above still passes, which is the shape of a guard that reports on a subject it no
    // longer covers.
    const onDisk = readdirSync(join(SRC, CONTRACTS), { withFileTypes: true })
      .filter((e) => e.isFile() && e.name.endsWith('.ts'))
      .map((e) => `${CONTRACTS}/${e.name}`)
      .sort()
    const listed = ZERO_IMPORT_MODULES.filter((m) => m.startsWith(`${CONTRACTS}/`)).sort()
    assert.deepEqual(
      onDisk,
      listed,
      'src/contracts/ exists for modules with an empty import graph, so a module in it that this spec does not name is either a mistake in the list or a module in the wrong directory'
    )
  })
})
