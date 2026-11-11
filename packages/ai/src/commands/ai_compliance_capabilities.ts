import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import {
  AI_CAPABILITY_MANIFEST,
  AI_CAPABILITY_MANIFEST_VERSION,
} from '../compliance/capabilities.js'

/**
 * Dump the capability manifest: every control point this library can enforce and every
 * posture it can attest to, with the parameters each accepts.
 *
 * Discovery is a first-class feature here, not a convenience. "Configure your own
 * regulations" is only real if a compliance team can see what is configurable without
 * reading source, and the honest bound of the whole design (the vocabulary is closed,
 * so an obligation requiring something this pipeline cannot decide has nothing to bind
 * to) is only fair if that vocabulary is one command away.
 *
 * Read-only and config-free: it prints what the installed library publishes, so it
 * answers "what can I write a profile against" before any profile exists. `--json` is
 * the machine-readable form for an authoring tool or a diff in review.
 */
export default class AiComplianceCapabilities extends BaseCommand {
  static readonly commandName = 'tenant:ai:compliance:capabilities'
  static readonly description =
    'Dump the AI capability manifest a regulatory profile may cite (ids, enforce/attest kind, parameters)'
  // No app boot: the manifest is a constant of the installed library, and a command
  // that answers "what can this version do" must work even when the config it is
  // meant to help write does not load yet.
  static readonly options: CommandOptions = { startApp: false }

  @flags.boolean({ flagName: 'json', default: false, description: 'Emit the manifest as JSON' })
  declare json: boolean

  @flags.string({
    flagName: 'kind',
    description: "Show only 'enforce' (gates a request) or 'attest' (reports posture) capabilities",
  })
  declare kind?: string

  async run() {
    if (this.kind !== undefined && this.kind !== 'enforce' && this.kind !== 'attest') {
      this.logger.error(`--kind must be 'enforce' or 'attest' (got "${this.kind}")`)
      this.exitCode = 1
      return
    }
    const entries = AI_CAPABILITY_MANIFEST.filter((d) => !this.kind || d.kind === this.kind)

    if (this.json) {
      this.logger.log(
        JSON.stringify(
          { manifestVersion: AI_CAPABILITY_MANIFEST_VERSION, capabilities: entries },
          null,
          2
        )
      )
      return
    }

    this.logger.log(
      this.colors.bold(`AI capability manifest v${AI_CAPABILITY_MANIFEST_VERSION}`) +
        `  (${entries.length} capabilit${entries.length === 1 ? 'y' : 'ies'})`
    )
    this.logger.log('')
    for (const descriptor of entries) {
      const kind =
        descriptor.kind === 'enforce' ? this.colors.green('enforce') : this.colors.yellow('attest ')
      this.logger.log(`${kind}  ${this.colors.bold(descriptor.id)}`)
      this.logger.log(`          ${descriptor.describe}`)
      if (descriptor.deprecated) {
        this.logger.log(
          this.colors.red(
            `          DEPRECATED since v${descriptor.deprecated.since}; superseded by ` +
              `${descriptor.deprecated.supersededBy} (a profile citing it still resolves through the alias)`
          )
        )
      }
      const params = Object.entries(descriptor.params)
      if (params.length === 0) {
        this.logger.log(this.colors.dim('          params: none'))
      } else {
        for (const [name, spec] of params) {
          this.logger.log(
            this.colors.dim(
              `          params.${name}: ${spec.type}${spec.required ? ' (required)' : ' (optional)'} - ${spec.describe}`
            )
          )
        }
      }
      if (descriptor.hostResponsibility) {
        this.logger.log(this.colors.dim(`          your job: ${descriptor.hostResponsibility}`))
      }
      this.logger.log('')
    }
    this.logger.log(
      this.colors.dim(
        'enforce capabilities refuse an egress that does not satisfy them, before any spend. attest ' +
          'capabilities report posture into `tenant:compliance:report` and never gate, because the fact ' +
          'they depend on is not one this library can decide.'
      )
    )
  }
}
