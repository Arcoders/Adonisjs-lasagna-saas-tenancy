import { test } from '@japa/runner'
import { aiImageMetadataCheck } from '../../../../src/diagnostics/ai_image_metadata_check.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { ImagePreparer } from '../../../../src/config/image_preparer.js'

/**
 * The `ai_image_metadata` doctor check, which is K3 (D12-I3)'s operator-visible half.
 *
 * ## WHY IT REPORTS A POSTURE AND NOT A COUNT, which is this file's reason for existing
 *
 * K3 specifies a check reporting "how many images shipped unverified". That check cannot work, and
 * nothing in a type would have said so: `tenant:doctor` runs in a CLI process whose metric
 * counters are fresh, so a count read there is zero on every deployment forever, which is a green
 * gate over an unread file arriving as the remedy for a leak. `ai_companion_bus_total`'s help text
 * already records the same fact about the bus one family over. The count lives on
 * `ai_image_metadata_total`, scraped from the serving process; what this check reports is decidable
 * from configuration in any process.
 *
 * The `info` row is the anti-inert half rather than noise: a check that returns an empty list on a
 * healthy deployment reports "I looked and found nothing wrong" in exactly the shape W8 (D1-I8) is
 * about, so a deployment whose preparer strips says so out loud.
 */

const preparer: ImagePreparer = {
  contractVersion: 1,
  prepare: async ({ bytes, mediaType }) => ({ bytes, mediaType, width: 1, height: 1 }),
}

/** One reported issue, as much of it as these cases read. */
interface Reported {
  readonly code: string
  readonly severity: string
  readonly message: string
}

/**
 * Drive the check over a config fragment.
 *
 * `as unknown as AiConfig` and not `as AiConfig`, which the typechecker insisted on and is right
 * about: `allowedProviders` is required, these cases are about `vision` alone, and a direct
 * assertion between two types with no overlap is the one the compiler refuses.
 */
function run(ai: Partial<AiConfig> | undefined): readonly Reported[] {
  const check = aiImageMetadataCheck({ getAiConfig: () => ai as AiConfig | undefined })
  // `run` is declared async-or-not on `DoctorCheck`; this one is synchronous on purpose, because
  // every fact it reports is in the config it was handed.
  return check.run(undefined as never) as unknown as readonly Reported[]
}

function codes(ai: Partial<AiConfig> | undefined): string[] {
  return run(ai)
    .map((issue) => issue.code)
    .sort()
}

test.group('behavior: the AI image-metadata doctor check', () => {
  test('it says nothing when vision is off, because there is no image to have an opinion about', ({
    assert,
  }) => {
    assert.deepEqual(codes(undefined), [])
    assert.deepEqual(codes({}), [])
  })

  test('vision on with no preparer WARNS, naming what the deployment is doing', ({ assert }) => {
    const issues = run({ vision: {} })
    assert.deepEqual(
      issues.map((issue) => issue.code),
      ['ai_image_metadata_unstripped']
    )
    assert.equal(issues[0]!.severity, 'warn')
    // It names the family an operator reads the rate on, because a warning that does not say
    // where to look next is a line somebody scrolls past.
    assert.include(issues[0]!.message, 'ai_image_metadata_total')
  })

  test('a configured preparer reports INFO rather than nothing, which is the anti-inert half', ({
    assert,
  }) => {
    const issues = run({ vision: { preparer } })
    assert.deepEqual(
      issues.map((issue) => issue.code),
      ['ai_image_metadata_stripped_by_preparer']
    )
    assert.equal(issues[0]!.severity, 'info')
  })

  test('a host-declared format this build cannot read metadata for is named', ({ assert }) => {
    // The residue K3 states and the one part of it an operator can see from here: the signature
    // table is config-extensible on purpose, so an image in a host-declared format ships with its
    // metadata unexamined whatever a preparer claims, and nothing else says which formats those
    // are.
    const issues = run({
      vision: {
        preparer,
        signatures: [
          { mediaType: 'image/avif', match: [{ offset: 4, hex: '66747970' }] },
          { mediaType: 'image/jxl', match: [{ offset: 0, hex: 'ff0a' }] },
        ],
      },
    })
    const unverifiable = issues.find(
      (issue) => issue.code === 'ai_image_metadata_unverifiable_format'
    )
    assert.isDefined(unverifiable)
    assert.include(unverifiable!.message, 'image/avif')
    assert.include(unverifiable!.message, 'image/jxl')
  })

  test('a host re-declaring a BUILTIN media type is not reported as unverifiable', ({ assert }) => {
    // THE ANTI-OVER-FIRE HALF. A host may pin its own signature for a format this build already
    // reads, which `resolveVisionSettings` admits by putting host signatures FIRST, and reporting
    // that as unverifiable would warn every deployment that tuned a signature.
    assert.deepEqual(
      codes({
        vision: {
          preparer,
          signatures: [{ mediaType: 'image/PNG', match: [{ offset: 0, hex: '89504e47' }] }],
        },
      }),
      ['ai_image_metadata_stripped_by_preparer']
    )
  })
})
