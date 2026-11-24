import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
// B3's guard is a repo-root script (it runs in `npm run check`); import its pure auditors so the
// two rules are exercised from the suite as well as from the guard's own self-test. The family
// convention, stated at `check-ai-invariant-13.mjs:26-28`, is a pure auditor plus a focused unit
// spec; this guard also ships a `--self-test`, because its first rule re-runs a generator and the
// cheapest place to watch that fail is beside the generator.
import {
  VALIDATOR_MODULE,
  checkCeilingsAreNamed,
  checkGeneratedKeysReproduce,
  checkNoInlineNumericPredicate,
  checkNoWeakAdmissionHelper,
  checkValidatorsConsultAList,
  stripForScan,
} from '../../../../../scripts/check-ai-config-bounds.mjs'
import {
  GENERATED,
  packageSources,
  resolveBlocks,
} from '../../../../../scripts/generate-ai-config-keys.mjs'

const repoRoot = join(import.meta.dirname, '../../../../..')

/**
 * The real tree, which is the only honest fixture for these rules.
 *
 * A hand-written miniature of `define_config.ts` would test the generator against itself and say
 * nothing about the file this repository ships, which is the exact shape section 4 of
 * `13-config-boot.md` describes: a diff guard reading green because it diffs a parse against
 * itself. So the clean case IS the package, and every planted case is one edit away from it.
 */
const real = packageSources(repoRoot)

test.group('boundaries | D10-I3: the generated key lists reproduce', () => {
  test('the committed generated file is what the declarations say', ({ assert }) => {
    assert.deepEqual(checkGeneratedKeysReproduce(real), [])
  })

  test('a key removed from the generated file is caught', ({ assert }) => {
    const planted = new Map(real).set(
      GENERATED,
      real.get(GENERATED).replace("      'apiKey',\n", '')
    )
    assert.lengthOf(checkGeneratedKeysReproduce(planted), 1)
  })

  test('the generated file missing from the corpus is a refusal, not a pass', ({ assert }) => {
    const without = new Map(real)
    without.delete(GENERATED)
    const problems = checkGeneratedKeysReproduce(without)
    assert.lengthOf(problems, 1)
    assert.include(problems[0], GENERATED)
  })

  test('every block has either a key list or a recorded reason for being open', ({ assert }) => {
    const { blocks, problems } = resolveBlocks(real)
    assert.deepEqual(problems, [])
    assert.isAbove(blocks.size, 40)
    for (const [path, spec] of blocks) {
      if (spec.kind === 'open') assert.isAbove(spec.reason.length, 0, `${path} has no reason`)
      else assert.isArray(spec.keys, `${path} has no keys array`)
    }
  })
})

test.group('boundaries | D10-I3: a validator over a config block consults a list', () => {
  const validators = readFileSync(join(repoRoot, VALIDATOR_MODULE), 'utf8')

  /** Blank the first `assertKnownKeys` call inside one named function. */
  function withoutWalkIn(fn: string, source = validators): Map<string, string> {
    const at = source.indexOf(`function ${fn}(`)
    const call = source.indexOf('assertKnownKeys(', at)
    const end = source.indexOf('\n', source.indexOf(')', call))
    return new Map(real).set(VALIDATOR_MODULE, source.slice(0, call) + 'void 0' + source.slice(end))
  }

  test('every validator in the shipped file consults one', ({ assert }) => {
    assert.deepEqual(checkValidatorsConsultAList(real), [])
  })

  test('a block whose walk is removed is named, with its file and its block', ({ assert }) => {
    const problems = checkValidatorsConsultAList(withoutWalkIn('assertEmbeddingConfig'))
    assert.lengthOf(problems, 1)
    // Rule 5 of `check-ai-mutants` discards a finding that does not name the file, and four
    // correct guards in this repository have had a finding filtered for exactly that.
    assert.include(problems[0], VALIDATOR_MODULE)
    assert.include(problems[0], 'embedding')
  })

  test('the rule reaches the four validators no `assert*Config(` name rule would', ({ assert }) => {
    // This is the whole reason it keys on the declared type. A name rule reads green over all
    // four, and `assertRateLimit` is the one whose block had no walk at all before B3.
    for (const fn of [
      'assertRateLimit',
      'assertProfile',
      'assertObligation',
      'assertRequirement',
    ]) {
      assert.lengthOf(checkValidatorsConsultAList(withoutWalkIn(fn)), 1, fn)
    }
  })

  test('renaming a validator changes nothing', ({ assert }) => {
    const renamed = validators.split('assertRateLimit').join('assertRateLimitBlock')
    assert.deepEqual(checkValidatorsConsultAList(new Map(real).set(VALIDATOR_MODULE, renamed)), [])
  })

  test('renamed and stripped of its walk still fails', ({ assert }) => {
    const renamed = validators.split('assertRateLimit').join('assertRateLimitBlock')
    assert.lengthOf(checkValidatorsConsultAList(withoutWalkIn('assertRateLimitBlock', renamed)), 1)
  })

  test('ANTI-INERT: a file with no config-typed parameter fails rather than passing', ({
    assert,
  }) => {
    const problems = checkValidatorsConsultAList(
      new Map(real).set(VALIDATOR_MODULE, 'export function nothing(x: number): void { void x }\n')
    )
    assert.lengthOf(problems, 1)
    assert.include(problems[0], 'passed over nothing')
  })
})

/**
 * B1 (D10-I1)'s three scan rules, over the same real-tree fixture.
 *
 * The invariant's own words for what this half is: totality over the file is a SCAN and not a
 * type, because nothing in TypeScript stops an author writing `if (!Number.isInteger(x) || x <= 0)
 * fail(...)` inline. The compile-forced half is the deletion of `assertPositiveInteger`, which is
 * what made all twenty-four of its call sites name a ceiling, and these three are what keep the
 * inline form a red build rather than a review question.
 */
test.group('boundaries | D10-I1: one admission helper, and a named ceiling', () => {
  const validators = readFileSync(join(repoRoot, VALIDATOR_MODULE), 'utf8')
  const planted = (source: string) => new Map(real).set(VALIDATOR_MODULE, source)

  /**
   * A plant that asserts its own anchor.
   *
   * `String.replace` returns the string unchanged when it matches nothing, so a plant whose
   * anchor has drifted hands the rule the CLEAN file and the case then says whatever the clean
   * file says. Here that happens to read red, because every plant case expects a finding; the
   * next person to write one expecting silence would get green over nothing. It is already not
   * hypothetical: prettier reflowed the `volumeThreshold` call the first time this file was
   * formatted and two anchors spanning that line break stopped matching.
   */
  const at = (needle: string, replacement: string) => {
    if (!validators.includes(needle)) {
      throw new Error(`the plant's own anchor matched nothing: ${needle}`)
    }
    return planted(validators.replace(needle, replacement))
  }

  test('the shipped file writes no numeric predicate outside the helpers', ({ assert }) => {
    assert.deepEqual(checkNoInlineNumericPredicate(real), [])
  })

  test('an admission written inline is caught, and the finding names the file', ({ assert }) => {
    const problems = checkNoInlineNumericPredicate(
      at(
        "  assertBoundedInteger('memory.maxTurns', memory.maxTurns, MAX_AI_MEMORY_MAX_TURNS)",
        '  if (!Number.isInteger(memory.maxTurns)) fail(`nope`)'
      )
    )
    assert.lengthOf(problems, 1)
    assert.include(problems[0], VALIDATOR_MODULE)
  })

  test('the strip preserves length, which is what lets a hit be placed in a body', ({ assert }) => {
    // The bug this case exists for: the first version deleted line comments instead of blanking
    // them, so every offset after one shifted and the rule reported four of the five helper
    // bodies it exempts as violations. The exemption was right and the arithmetic was not.
    const source = 'const a = 1 // Number.isInteger(\nconst b = `x`\n'
    assert.equal(stripForScan(source).length, source.length)
    assert.notInclude(stripForScan(source), 'Number.isInteger(')
  })

  test('every bound in the shipped file is a named ceiling', ({ assert }) => {
    assert.deepEqual(checkCeilingsAreNamed(real), [])
  })

  test('a literal ceiling is caught and quoted back', ({ assert }) => {
    // Anchored on the identifier's own LINE and not on the call, because prettier reflowed that
    // call and an anchor spanning a line break is an anchor a formatter owns.
    const problems = checkCeilingsAreNamed(
      at('    MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS\n  )', '    512\n  )')
    )
    assert.lengthOf(problems, 1)
    assert.include(problems[0], '512')
  })

  test('a floor of 0 or 1 is admitted and any other floor is not', ({ assert }) => {
    // The narrowing this rule declares: a floor of zero or one is a structural fact about the
    // quantity rather than a bound somebody chose, and those are the only two the file uses.
    assert.deepEqual(checkCeilingsAreNamed(real), [])
    const problems = checkCeilingsAreNamed(
      at('    dlp.overlapChars,\n    0,', '    dlp.overlapChars,\n    7,')
    )
    assert.isTrue(problems.some((problem: string) => problem.includes('`7`')))
  })

  test('the deleted helper coming back is caught by name', ({ assert }) => {
    const problems = checkNoWeakAdmissionHelper(
      planted(
        `${validators}\nfunction assertPositiveInteger(label: string, value: unknown): void {\n  if (!Number.isInteger(value)) fail(label)\n}\n`
      )
    )
    assert.lengthOf(problems, 1)
    assert.include(problems[0], 'assertPositiveInteger')
  })

  test('and a new one under another name is caught by shape', ({ assert }) => {
    // One function restores the free choice at every call site at once, so the name is not what
    // the rule can afford to rest on.
    const problems = checkNoWeakAdmissionHelper(
      planted(
        `${validators}\nfunction assertCount(label: string, value: unknown): void {\n  if (!Number.isInteger(value) || value <= 0) fail(label)\n}\n`
      )
    )
    assert.isTrue(problems.some((problem: string) => problem.includes('assertCount')))
  })

  test('a two-parameter helper with a bound is exactly what B1 wants', ({ assert }) => {
    assert.deepEqual(
      checkNoWeakAdmissionHelper(
        planted(
          `${validators}\nfunction assertCount(label: string, value: unknown, max: number): void {\n  if (!Number.isInteger(value) || value > max) fail(label)\n}\n`
        )
      ),
      []
    )
  })
})
