import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { walkTsFiles } from '../../helpers/walk_ts_files.js'

/**
 * `package.json` tells the world this package is free of module-level side effects.
 * This is what keeps that from becoming a lie.
 *
 * The claim is worth making: without it no consumer can drop a single unused module
 * of ours, because a bundler has to assume that importing anything might have done
 * something. With it, a host that uses the gateway and not the jobs entry point, or
 * the tools helpers and not the commands, keeps only what it named.
 *
 * The claim is also cheap to break by accident. One `registerSomething()` at the top
 * of a module, one bare `import './wiring.js'` written for its effect, and every
 * consumer's build starts silently deleting work that had to happen. Nothing else in
 * the repo would notice: the declaration is a string in a JSON file and no test has
 * ever read it.
 *
 * So both halves are asserted here. The field says false, and the source agrees with
 * it. The rule is syntactic on purpose, because the two shapes below are the only
 * ways a module does work at import time, and a rule you can check by reading one
 * statement is a rule that survives the people who come after it.
 *
 * Files only (no Ignitor, no DB), so it belongs in the architectural tier.
 */

const PKG_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const PACKAGE_JSON = `${PKG_ROOT}package.json`

/** Everything `tsconfig.build.json` emits, which is everything the package publishes. */
// `providers/` is gone: wave 1 moved the AdonisJS service provider into `src/boot/`, which is
// what finishes section 4's two-meanings-of-providers collision. `readdirSync` threw ENOENT here
// rather than quietly walking one tree fewer, which is the right way for this to be found.
const SHIPPED_TREES = ['src', 'tenant_migrations'] as const

/**
 * A `void x` / `void x.y` statement is not an effect: it reads a binding already
 * computed and throws the value away. The package uses it to pin an exhaustiveness
 * check that has no runtime job, and forbidding it would push that pin out of the
 * source rather than out of the build. `void doSomething()` is NOT this shape and is
 * caught like anything else.
 */
function isTypeLevelPin(statement: ts.ExpressionStatement): boolean {
  const expression = statement.expression
  if (!ts.isVoidExpression(expression)) return false
  const operand = expression.expression
  return ts.isIdentifier(operand) || ts.isPropertyAccessExpression(operand)
}

/** One place a module does work merely by being imported. */
interface Effect {
  readonly file: string
  readonly line: number
  readonly text: string
}

function effectsIn(file: string): Effect[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ESNext, true)
  const found: Effect[] = []
  const at = (node: ts.Node) => ({
    file: relative(PKG_ROOT, file).replace(/\\/g, '/'),
    line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
    text: node.getText().slice(0, 90).replace(/\s+/g, ' '),
  })

  for (const statement of source.statements) {
    // Work done at module scope, full stop. Everything else at the top level of these
    // files is a declaration, and a declaration nobody imports is free to disappear.
    if (ts.isExpressionStatement(statement) && !isTypeLevelPin(statement)) {
      found.push(at(statement))
      continue
    }
    // `import './x.js'` with no bindings: an import written for what it DOES, which is
    // the one import shape `sideEffects: false` authorises a bundler to delete.
    if (ts.isImportDeclaration(statement) && !statement.importClause) {
      found.push(at(statement))
    }
  }
  return found
}

test.group('boundaries: the package is as side-effect-free as it says it is', () => {
  test('package.json declares sideEffects: false', ({ assert }) => {
    const pkg = JSON.parse(readFileSync(PACKAGE_JSON, 'utf8')) as { sideEffects?: unknown }
    assert.isTrue(
      Object.hasOwn(pkg, 'sideEffects'),
      'without the field, a consumer must assume every module of ours might do something ' +
        'on import, and none of them can be dropped'
    )
    assert.strictEqual(
      pkg.sideEffects,
      false,
      'the declaration must stay `false`. If a module ever genuinely needs an import-time ' +
        'effect, the field becomes an array naming it and the scan below needs the same ' +
        'exception, written down with its reason'
    )
  })

  test('and no shipped module does work at import time', ({ assert }) => {
    const files: string[] = []
    for (const tree of SHIPPED_TREES) files.push(...walkTsFiles(PKG_ROOT + tree))
    files.push(`${PKG_ROOT}configure.ts`)

    // The anti-inerte counter: a scan that walked the wrong directory would report zero
    // effects over zero files and read exactly like a clean package.
    assert.isAbove(
      files.length,
      100,
      `the scan found ${files.length} shipped modules, which is far too few. It is walking ` +
        'the wrong tree and would pass over anything'
    )

    const effects = files.flatMap(effectsIn)
    assert.deepEqual(
      effects.map((effect) => `${effect.file}:${effect.line} ${effect.text}`),
      [],
      'these run when the module is imported, which contradicts the `sideEffects: false` in ' +
        'package.json. A consumer bundler is entitled to delete them, and it will'
    )
  })
})
