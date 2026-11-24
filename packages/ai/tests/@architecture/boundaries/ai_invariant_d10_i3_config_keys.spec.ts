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
  checkGeneratedKeysReproduce,
  checkValidatorsConsultAList,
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
