import type { DoctorCheck, DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { AiConfig } from '../config/define_config.js'
import { BUILTIN_AI_IMAGE_MEDIA_TYPES } from '../config/constants.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

/**
 * The `ai_image_metadata` doctor check: what this deployment does about the metadata on an image
 * it is about to send a model vendor.
 *
 * ## K3 ASKS FOR A COUNT AND A CLI PROCESS CANNOT HAVE ONE
 *
 * K3 (D12-I3) specifies "a `DoctorCheck` beside `services/ai_audit_check.ts` reports how many
 * images shipped unverified". That check cannot work, and the reason is already written in this
 * package in another family's help text: `tenant:doctor` runs in a CLI process, the counters are
 * PROCESS-LOCAL, and `ai_companion_bus_total`'s own sentence says the equivalent thing about the
 * bus, "which no doctor check can see: tenant:doctor runs in a CLI process whose bus never
 * subscribed to anything". A count read there is zero on every deployment, forever, which is the
 * green-gate shape this bundle exists to refuse, arriving as the remedy for a leak.
 *
 * So the COUNT lives where it can be read, on `ai_image_metadata_total`, scraped from the serving
 * process; and what this check reports is the POSTURE, which is decidable from configuration in
 * any process and is the half an operator can act on before an incident rather than after one.
 *
 * ## THE THREE ROWS
 *
 * Nothing here is an `error`. A deployment with no preparer is a documented, supported posture and
 * failing `/admin/health/report` over it would be this package deciding a host's trade for them;
 * the warn is what makes the trade visible. The `info` row is deliberate too and it is the
 * anti-inert half: a check that returns an empty list on a healthy deployment reports "I looked and
 * found nothing wrong" in exactly the shape W8 (D1-I8) is about, so a deployment that strips says
 * so out loud.
 */
export function aiImageMetadataCheck(deps: {
  /** The live `ai` config, read at run time so the check reports the current posture. */
  readonly getAiConfig: () => AiConfig | undefined
}): AiDoctorCheck {
  return {
    name: 'ai_image_metadata',
    description:
      'Reports what happens to the EXIF, XMP and IPTC blocks on an uploaded image before it ' +
      'reaches a model vendor: whether a preparer strips them, and which declared formats this ' +
      'build cannot read metadata out of.',

    run(): DiagnosisIssue[] {
      const ai = deps.getAiConfig()
      const vision = ai?.vision
      if (vision === undefined) return []

      const issues: DiagnosisIssue[] = []

      if (vision.preparer === undefined) {
        issues.push({
          code: 'ai_image_metadata_unstripped',
          severity: 'warn',
          message:
            'config.ai.vision is on and no config.ai.vision.preparer is configured, so every ' +
            'image goes to the model vendor exactly as it was uploaded: a phone photograph of a ' +
            'document routinely carries the coordinates it was taken at and the device that took ' +
            'it. This package will not strip for you, because stripping well means a native ' +
            'imaging library it has no business acquiring, and it does not refuse either, because ' +
            'refusing would fail every EXIF-bearing upload. Read the rate on ' +
            'ai_image_metadata_total{state="present"} and wire a preparer.',
        })
      } else {
        issues.push({
          code: 'ai_image_metadata_stripped_by_preparer',
          severity: 'info',
          message:
            'config.ai.vision.preparer is configured, so an image reaching a vendor is one the ' +
            'preparer returned, and one that comes back still carrying metadata is REFUSED as ' +
            'preparer_returned_metadata rather than sent. The preparer has claimed to strip, and ' +
            'this is the claim being held.',
        })
      }

      // THE HOST-EXTENSIBLE RESIDUE, which K3 names as a residue and which is the one part of it
      // an operator can see from here. The signature table is config-extensible on purpose, so a
      // host can accept a format this build has no metadata reader for; those images resolve to
      // `undecidable` at run time and ship, and nothing else says which formats those are.
      const declared = (vision.signatures ?? [])
        .map((signature) => signature.mediaType.toLowerCase())
        .filter(
          (mediaType) => !(BUILTIN_AI_IMAGE_MEDIA_TYPES as readonly string[]).includes(mediaType)
        )
      const unreadable = [...new Set(declared)].sort()
      if (unreadable.length > 0) {
        issues.push({
          code: 'ai_image_metadata_unverifiable_format',
          severity: 'warn',
          message:
            `config.ai.vision.signatures declares ${unreadable.length} media type(s) this build ` +
            `cannot read metadata out of (${unreadable.join(', ')}), so an image in one of them ` +
            'ships with its metadata unexamined whatever a preparer claims. The verdict is ' +
            'undecidable rather than stripped, which is the honest answer and is counted on ' +
            'ai_image_metadata_total{state="undecidable"}.',
        })
      }

      return issues
    },
  }
}
