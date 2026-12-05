#!/usr/bin/env node
/**
 * HLT-03's scan: a command's exit code is a literal or it comes from the one table.
 *
 * ## WHY A SCAN AND NOT THE COMPILER
 *
 * HLT-03's mechanism is "one derivation, two consumers", and `HEALTH_EXIT_CODE[status]` is that
 * derivation: a status with no row does not compile. What the compiler cannot see is a site that
 * stops reading the table at all. The seven sites this invariant unified were each
 * `totals.error > 0 ? 1 : 0`, which compiles perfectly and is what somebody will write again, and
 * it is NOT reachable from any spec in this repository: an ace command resolves its services from
 * the container, so driving one needs a booted application and this tier has none. The campaign for
 * HLT-03 declares that mutant NOT PLANTED for exactly that reason, and this gate is what stands in
 * its place.
 *
 * ## THE RULE IS A SHAPE AND IT ADMITS THE LITERAL
 *
 * Most commands in this package answer `this.exitCode = 1` on their own failure, which is not a
 * health verdict and has nothing to do with the table. So an assignment is admitted when it is a
 * numeric literal, and admitted when its value comes from `HEALTH_EXIT_CODE`. What is refused is an
 * assignment DERIVED from anything else: a ternary, a comparison, a count. That is the shape the
 * unification deleted, and the shape a reviewer reads past because it looks like arithmetic.
 *
 * ## WHAT IT CANNOT TELL
 *
 * A command could compute a status by hand and index the table with it, which passes. The rule is
 * about where the NUMBER comes from, not about whether the status is right, and the status is held
 * by the services that derive it and by their own cases.
 *
 * Run:   node scripts/check-health-exit-codes.mjs
 * Suite: node scripts/check-health-exit-codes.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')

/** Where an ace command's exit code is assigned. */
export const SUBJECT_DIR = 'packages/sol/src/commands/'

/** The one table a derived exit code may come from. */
export const TABLE = 'HEALTH_EXIT_CODE'

/** Judge one module's `this.exitCode = ...` assignments. Pure, so fixtures can drive it. */
export function judgeModule(path, source) {
  const violations = []
  const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  let assignments = 0

  const visit = (node) => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isPropertyAccessExpression(node.left) &&
      node.left.name.text === 'exitCode'
    ) {
      assignments += 1
      const value = node.right
      const literal =
        ts.isNumericLiteral(value) ||
        (ts.isPrefixUnaryExpression(value) && ts.isNumericLiteral(value.operand))
      const fromTable = value.getText().includes(TABLE)
      if (!literal && !fromTable) {
        const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1
        violations.push(
          `${path}:${line} derives an exit code from \`${value.getText().slice(0, 56)}\`. A ` +
            `command answers a literal on its own failure or reads \`${TABLE}\`; anything else is ` +
            `a second mapping from a health verdict to a number, which is what HLT-03 deleted at ` +
            `seven sites.`
        )
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return { violations, assignments }
}

export function judge(files) {
  const violations = []
  let assignments = 0
  for (const file of files) {
    const result = judgeModule(file.path, file.code)
    violations.push(...result.violations)
    assignments += result.assignments
  }
  // ANTI-INERT, both halves: no files and no assignments each leave the rule judging nothing, and
  // the second is the one that would happen quietly, through a rename of `exitCode` or a move of
  // the commands directory.
  if (files.length === 0) violations.push('the corpus is empty, so this gate judged nothing.')
  if (assignments === 0) {
    violations.push(
      'no `this.exitCode =` assignment was found in any command, so this gate judged nothing. The ' +
        'commands moved, or the framework stopped spelling it that way.'
    )
  }
  return { violations, assignments }
}

export function realFiles() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((p) => p.startsWith(SUBJECT_DIR) && p.endsWith('.ts'))
  return tracked.map((path) => ({ path, code: readFileSync(join(ROOT, path), 'utf8') }))
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${name}`)
    }
  }

  const file = (code) => [{ path: `${SUBJECT_DIR}x.ts`, code }]
  const red = (code, needle) => judge(file(code)).violations.some((v) => v.includes(needle))
  const green = (code) => judge(file(code)).violations.length === 0

  say('a literal is admitted, which is what most commands answer', green('this.exitCode = 1'))
  say('zero is a literal too', green('this.exitCode = 0'))
  say('the table is admitted', green('this.exitCode = HEALTH_EXIT_CODE[result.status]'))
  say(
    'the table with a computed key is admitted, because the rule is about the NUMBER',
    green("this.exitCode = HEALTH_EXIT_CODE[residual > 0 ? 'degraded' : 'ok']")
  )
  // THE SHAPE HLT-03 DELETED, which is the whole subject.
  say(
    'the ternary over a count is red',
    red('this.exitCode = result.totals.error > 0 ? 1 : 0', 'second mapping')
  )
  say(
    'a comparison is red',
    red('this.exitCode = Number(failed > 0)', 'second mapping')
  )
  say(
    'reading a count straight is red',
    red('this.exitCode = result.totals.error', 'second mapping')
  )
  say(
    'the message names the line',
    judge(file('\n\nthis.exitCode = a ? 1 : 0')).violations.some((v) => v.includes('x.ts:3'))
  )
  say('an empty corpus is red', judge([]).violations.some((v) => v.includes('corpus is empty')))
  say(
    'a corpus with no assignment at all is red',
    judge(file('export const nothing = 1')).violations.some((v) => v.includes('judged nothing'))
  )
  say(
    'an assignment to something else is not the subject',
    // It carries a real assignment beside it on purpose: a fixture with none is red by the
    // anti-inert rule, which is how this case failed on its first run and is the rule working.
    green('other.exitCode2 = a ? 1 : 0\nthis.exitCode = 1')
  )

  // THE LAST CASES ARE THE REAL PACKAGE.
  const files = realFiles()
  const real = judge(files)
  say(
    `the real commands are clean (${real.violations.join(' | ') || 'no violations'})`,
    real.violations.length === 0
  )
  say(
    `the real corpus carries assignments (${files.length} file(s), ${real.assignments} assignment(s))`,
    files.length > 5 && real.assignments > 5
  )

  console.log(`check-health-exit-codes --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-health-exit-codes: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }
  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const files = realFiles()
  const { violations, assignments } = judge(files)
  console.log(
    `check-health-exit-codes: ${files.length} command module(s), ${assignments} exit-code assignment(s)`
  )
  for (const violation of violations) console.error(`VIOLATION  ${violation}`)
  if (violations.length > 0) {
    console.error(`check-health-exit-codes: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-health-exit-codes: every exit code is a literal or comes from the one table'
  )
}
