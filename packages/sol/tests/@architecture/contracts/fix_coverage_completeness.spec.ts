import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import fastGlob from 'fast-glob'
import ts from 'typescript'
import {
  SAFE_FIX_BY_CODE,
  SURFACE_ONLY,
} from '../../../src/health/unpublished/safe_fix_registry.js'

/**
 * Every code a doctor check can emit is a decision somebody wrote down, in one table or the other.
 *
 * `safe_fix_registry.ts` named this spec by its file name and the spec was not in the tree: it was
 * lost in the carry, and what it was supposed to catch had already happened. Measured on 2026-12-23,
 * seventeen codes under `src/health` were in neither table, from checks added after the table was
 * written, and one entry named a code whose check had left for another package.
 *
 * WHY IT READS THE SOURCE AND THE RUNTIME CASE STAYS BESIDE IT. `safe_fix_registry_consistency.spec.ts`
 * runs the checks and collects what comes back, which proves what the code does and can only reach
 * the states a unit tier can build. Most of these codes need a real server in a bad state. The syntax
 * tree reaches all of them and proves only what is written, so the two are not the same measurement.
 *
 * WHAT COUNTS AS EMITTING is an object literal carrying both `code` and `severity`, with the code read
 * through a conditional. A code this reader cannot resolve to a literal is itself a failure, since a
 * reader that skipped what it did not understand would report completeness over the part it did.
 */

const SRC = join(import.meta.dirname, '..', '..', '..', 'src')

interface Emission {
  readonly code: string
  readonly where: string
  readonly fixable: boolean
}

function literalsOf(node: ts.Expression): string[] | null {
  if (ts.isStringLiteralLike(node)) return [node.text]
  if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node)) {
    return literalsOf(node.expression)
  }
  if (ts.isConditionalExpression(node)) {
    const whenTrue = literalsOf(node.whenTrue)
    const whenFalse = literalsOf(node.whenFalse)
    return whenTrue && whenFalse ? [...whenTrue, ...whenFalse] : null
  }
  return null
}

function emissionsIn(name: string, text: string): { found: Emission[]; unread: string[] } {
  const file = ts.createSourceFile(name, text, ts.ScriptTarget.Latest, true)
  const found: Emission[] = []
  const unread: string[] = []
  const visit = (node: ts.Node): void => {
    if (ts.isObjectLiteralExpression(node)) {
      const property = (key: string) =>
        node.properties.find((p) => p.name !== undefined && p.name.getText(file) === key)
      const code = property('code')
      if (code !== undefined && property('severity') !== undefined) {
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1
        const where = `${name}:${line}`
        const codes = ts.isPropertyAssignment(code) ? literalsOf(code.initializer) : null
        if (codes === null) unread.push(where)
        else for (const c of codes) found.push({ code: c, where, fixable: !!property('fixable') })
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(file)
  return { found, unread }
}

async function emissionsUnder(patterns: string[]) {
  const names = await fastGlob(patterns, { cwd: SRC, onlyFiles: true })
  const all = names.map((name) => emissionsIn(name, readFileSync(join(SRC, name), 'utf8')))
  return { found: all.flatMap((e) => e.found), unread: all.flatMap((e) => e.unread) }
}

test.group('C2: every doctor issue code is a decision, in both directions', () => {
  test('the reader sees a literal, both arms of a conditional, and says when it cannot read one', ({
    assert,
  }) => {
    // The predicate over planted source, because the three cases below are green over a reader that
    // finds nothing only if somebody asks how much it found.
    const { found, unread } = emissionsIn(
      'planted.ts',
      `const a = { code: 'plain', severity: 'warn' }
       const b = { code: bad ? 'worse' : ('better' as const), severity: 'error', fixable: true }
       const c = { code: computed(), severity: 'info' }
       const d = { code, severity }
       const e = { code: 'E_NOT_AN_ISSUE' }`
    )
    assert.deepEqual(
      found.map((e) => [e.code, e.fixable]),
      [
        ['plain', false],
        ['worse', true],
        ['better', true],
      ]
    )
    assert.deepEqual(unread, ['planted.ts:3', 'planted.ts:4'])
  })

  test('a code a check emits is registered as a fix or declared surface-only', async ({
    assert,
  }) => {
    const { found, unread } = await emissionsUnder(['health/**/*.ts'])
    assert.isEmpty(unread, 'an issue whose code this reader could not resolve')
    assert.isAbove(new Set(found.map((e) => e.code)).size, 40, 'the corpus is trivial')

    const undeclared = found
      .filter((e) => !SAFE_FIX_BY_CODE.has(e.code) && !SURFACE_ONLY.has(e.code))
      .map((e) => `${e.code} at ${e.where}`)
    assert.isEmpty(undeclared, `nobody decided about: ${undeclared.join(', ')}`)
  })

  test('a code either table declares is still emitted by something', async ({ assert }) => {
    // The direction that keeps the tables from becoming a history of checks that have left.
    const { found } = await emissionsUnder(['health/**/*.ts'])
    const emitted = new Set(found.map((e) => e.code))
    const stale = [...SAFE_FIX_BY_CODE.keys(), ...SURFACE_ONLY.keys()].filter(
      (c) => !emitted.has(c)
    )
    assert.isEmpty(stale, `declared and emitted by nothing: ${stale.join(', ')}`)
  })

  test('an issue says fixable exactly when a fix is registered for it, anywhere in the package', async ({
    assert,
  }) => {
    // The whole package and not `src/health`, because this is the direction that would let a check
    // written somewhere else promise an operator a repair that no envelope would apply.
    const { found } = await emissionsUnder(['**/*.ts'])
    const wrong = found
      .filter((e) => e.fixable !== SAFE_FIX_BY_CODE.has(e.code))
      .map((e) => `${e.code} at ${e.where}`)
    assert.isEmpty(wrong, wrong.join(', '))
    assert.isAtLeast(found.filter((e) => e.fixable).length, SAFE_FIX_BY_CODE.size)
  })
})
