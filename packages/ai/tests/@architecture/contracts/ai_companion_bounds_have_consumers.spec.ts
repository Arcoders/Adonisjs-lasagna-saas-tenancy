import { test } from '@japa/runner'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import {
  COMPANION_BOUND_CONSUMERS,
  resolveCompanionSettings,
} from '../../../src/config/companion_settings.js'

const PACKAGE_ROOT = new URL('../../../', import.meta.url)

/**
 * Every resolved companion bound names code that applies it, and the named code contains it.
 *
 * P5 of `14-companion.md` (D8-I5) specifies `COMPANION_BOUND_CONSUMERS` and the compiler holds half
 * of it for free: the record is `Record<keyof CompanionSettings, ...>`, so adding a resolved bound
 * without an entry does not compile. What the compiler cannot see is whether an entry is TRUE, and
 * an entry that names a file with no such symbol is a row that reads right and proves nothing,
 * which is this corpus's own class.
 *
 * THE DEFECT THE TABLE EXISTS FOR IS THIS RAIL'S OWN. `companion.handoffPerMinute` was resolved,
 * clamped, boot-validated, published in `define_config.ts` (P1 also names
 * `docs/reference/configuration.md`, a page this repository does not have yet: the documentation
 * tree is wave 2's and `bin/test.ts` names the `docs` tier out for it), reported by the doctor
 * check, and read by NOBODY: the grep for a consumer answered zero for the life of the feature.
 * The table could not be born until P1 gave
 * that field a real reader, because the record is total and has no entry meaning "nothing applies
 * this", so writing it earlier would have meant either a build that does not compile or a
 * fabricated row leaving every gate green over the exact defect. It landed with P1 and its first
 * act was to go red on P1's own new field until that row was written.
 *
 * WHAT IT DOES NOT PROVE, in P5's own words: that the named consumer is the ONLY one. It proves a
 * field has a named applier and that the applier names it. A fifth reader appearing elsewhere is
 * invisible to it, and `check-ai-single-resolver.mjs` is the rule that narrows that from the other
 * side by forbidding a second fold of a default.
 *
 * The cross-record half of this spec, pinning `COMPANION_BOUND_CONSUMERS` against
 * `13-config-boot.md`'s `config_consumers.ts`, is acceptance for WAVE 10 and not for this one,
 * because that second record does not exist until B7 lands. The last case here states that in the
 * suite rather than leaving it to a checklist, so a reader of this rail alone does not close the
 * wave believing the pin shipped with it.
 */
function resolvePath(relative: string): string {
  return fileURLToPath(new URL(relative, PACKAGE_ROOT))
}

/** Every key the resolver actually answers, read from a resolved value rather than from the type. */
function resolvedKeys(): string[] {
  return Object.keys(resolveCompanionSettings(undefined)).sort()
}

test.group('contracts | every companion bound names the code that applies it', () => {
  test('the table covers exactly the fields the resolver answers', ({ assert }) => {
    // The compiler holds this through `keyof CompanionSettings`, and the case is here for the one
    // direction it cannot: a field declared on the interface but never resolved would satisfy the
    // record and be absent from every request. Read off a resolved value, so the subject is what
    // the function returns rather than what the type promises.
    assert.deepEqual(Object.keys(COMPANION_BOUND_CONSUMERS).sort(), resolvedKeys())
  })

  test('every entry names a file that exists and contains its symbol', ({ assert }) => {
    for (const [field, consumer] of Object.entries(COMPANION_BOUND_CONSUMERS)) {
      const path = resolvePath(consumer.file)
      assert.isTrue(
        existsSync(path),
        `COMPANION_BOUND_CONSUMERS.${field} names ${consumer.file}, which does not exist`
      )
      assert.include(
        readFileSync(path, 'utf8'),
        consumer.symbol,
        `COMPANION_BOUND_CONSUMERS.${field} names \`${consumer.symbol}\` in ${consumer.file}, ` +
          'and that file does not contain it. An entry that reads right and names nothing is the ' +
          'shape this table exists to replace.'
      )
    }
  })

  test('the two rate bounds name the limiter, which is the repair P1 made', ({ assert }) => {
    // Named explicitly rather than left to the loop above, because these two are the reason the
    // table exists. `handoffPerMinute` is round 1's locations 118 and 132, and before P1 there was
    // no file in this package that could honestly appear on the right of this row.
    for (const field of ['handoffPerMinute', 'handoffPerTenantPerMinute'] as const) {
      assert.equal(
        COMPANION_BOUND_CONSUMERS[field].file,
        'src/cost/ai_rate_limiter.ts',
        `${field} is applied by the rate limiter`
      )
      assert.equal(COMPANION_BOUND_CONSUMERS[field].symbol, 'resolveAiRateLimitPolicies')
    }
  })

  test('the entries are package-relative, so the comparison cannot be defeated by a prefix', ({
    assert,
  }) => {
    // P5 asks for both sides of the wave-10 pin to be normalised before comparing, "so a leading
    // `src/` cannot defeat the assertion". This is that normalisation stated as a property of this
    // side now, rather than arranged on the day the other side arrives.
    for (const [field, consumer] of Object.entries(COMPANION_BOUND_CONSUMERS)) {
      assert.isTrue(
        consumer.file.startsWith('src/'),
        `COMPANION_BOUND_CONSUMERS.${field} must be package-relative and start with src/`
      )
      assert.notInclude(consumer.file, '\\', 'paths are posix, so a Windows separator is a finding')
    }
  })

  test('the cross-record pin against config_consumers.ts is WAVE 10 and is not asserted here', ({
    assert,
  }) => {
    // Not a gap: `13-config-boot.md`'s B7 generates `AI_CONFIG_FIELDS` and declares
    // `config_consumers.ts`, and until it lands there is no second record to disagree with. P5 and
    // `13-config-boot.md`'s open decision 4 both put the pin in that wave. This case exists so the
    // absence is a statement in the suite rather than something a reader has to notice, and it is
    // the one that has to be replaced when B7 arrives.
    assert.isFalse(
      existsSync(resolvePath('src/config/config_consumers.ts')),
      'config_consumers.ts exists now, so B7 has landed and this case owes its replacement: the ' +
        'pin walks both sides, requiring every shared `companion.<k>` path to be `{ kind: read }` ' +
        'with a module matching COMPANION_BOUND_CONSUMERS[k].file, and a one-sided key to be one ' +
        'of the three named exemptions'
    )
  })
})
