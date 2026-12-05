import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { getConfig } from '../config.js'
import { discoverSatellites } from '../sdk/configure_kit.js'
import { trustedSatellites } from '../plugin/unpublished/plugin_env.js'
import PluginDoctorService from '../plugin/unpublished/plugin_doctor_service.js'
import { probeTenantPlaneFirewall } from '../plugin/unpublished/plugin_firewall_probe.js'
import { unnamedInvocations } from '../plugin/unpublished/plugin_capabilities.js'
import { getActiveDriver } from '../isolation/active_driver.js'
import type { DiagnosisSeverity } from '../health/types.js'
import { HEALTH_EXIT_CODE } from '../health/types.js'

const SEVERITY_COLOR: Record<DiagnosisSeverity, 'cyan' | 'yellow' | 'red'> = {
  info: 'cyan',
  warn: 'yellow',
  error: 'red',
}

/**
 * `plugin:doctor` diagnoses the installed plugin/satellite PLATFORM posture.
 * It reads the discovered satellite manifests plus the runtime trust configuration,
 * EXERCISES the read-only firewall, and reports ABI drift, native-addon sandbox risk,
 * a stale `TRUSTED_SATELLITES` allowlist, whether the firewall would fire, which
 * extension labels ran with no plugin identity, and which plugins hold declared
 * (consent-gated) permissions. The checking logic is the pure `PluginDoctorService`;
 * this command is the thin shell that gathers the input and renders the report.
 *
 * PLT-03: THE FIREWALL LINE IS A PROBE AND NOT A CONFIG READ. This command used to pass
 * `readOnlyConfigured: config.plugins?.readOnly !== undefined`, so a host produced a green
 * line by setting a key. It now mints a capability for a synthetic untrusted plugin and
 * asks the adapter's own routing decision where its queries would go, which is
 * `10-platform.md` section 2's link four replaced rather than patched. What a probe cannot
 * see is Postgres refusing the write: that is the role's half and it needs a cluster.
 *
 * It does NOT re-check whether the manifest and spec agree. That is the
 * `check-plugin-permissions` CI guard's job (the specs are not available at runtime), and
 * as of wave 5 that guard exists and holds it in both directions.
 * Exit code 1 on any error.
 */
export default class PluginDoctor extends BaseCommand {
  static readonly commandName = 'plugin:doctor'
  static readonly description =
    'Diagnose the installed plugin/satellite platform posture — ABI compatibility, ' +
    'native-addon sandbox risk, the TRUSTED_SATELLITES allowlist, and the read-only firewall'
  static readonly options: CommandOptions = { startApp: true }

  @flags.boolean({
    flagName: 'json',
    default: false,
    description: 'Emit a JSON report on stdout instead of the table',
  })
  declare json: boolean

  async run() {
    const root = this.app.makePath()
    const discovered = await discoverSatellites(root, (m) => this.logger.warning(m))
    const config = getConfig()

    // PLT-03: the firewall is EXERCISED rather than inferred. The line this replaces was
    // `readOnlyConfigured: config.plugins?.readOnly !== undefined`, so the operator's answer to "is
    // untrusted plugin code contained" was produced by setting a config key, which is
    // `10-platform.md` section 2's link four. `probeTenantPlaneFirewall` mints a capability for a
    // synthetic untrusted plugin and asks the adapter's own routing decision where its queries would
    // go, so a mint that stopped containing moves this report and no configuration can forge it. The
    // two facts the probe cannot read for itself are gathered here, where the app is.
    const driver = await getActiveDriver()
    const report = new PluginDoctorService().run({
      satellites: discovered.map((s) => ({
        packageName: s.packageName,
        name: s.manifest.name,
        satelliteApi: s.manifest.satelliteApi,
        permissions: s.manifest.permissions,
        nativeAddons: s.manifest.nativeAddons,
      })),
      trusted: trustedSatellites(),
      firewall: probeTenantPlaneFirewall({
        readOnlyConfigured: config.plugins?.readOnly !== undefined,
        driverOffersReadOnly: typeof driver.ensureReadOnlyClient === 'function',
      }),
      unnamed: unnamedInvocations(),
    })

    if (this.json) {
      this.logger.log(JSON.stringify(report, null, 2))
      this.exitCode = HEALTH_EXIT_CODE[report.status]
      return
    }

    this.logger.info(`${discovered.length} installed satellite(s) discovered`)
    for (const issue of report.issues) {
      const tag = this.colors[SEVERITY_COLOR[issue.severity]](`[${issue.severity.toUpperCase()}]`)
      this.logger.log(`  ${tag} ${issue.message}`)
    }
    this.logger.log('')
    this.logger.log(
      this.colors.bold('Summary  ') +
        `info: ${report.totals.info}  ` +
        this.colors.yellow(`warn: ${report.totals.warn}`) +
        '  ' +
        this.colors.red(`error: ${report.totals.error}`)
    )
    this.exitCode = HEALTH_EXIT_CODE[report.status]
  }
}
