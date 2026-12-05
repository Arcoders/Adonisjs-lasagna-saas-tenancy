import { checkSatelliteApiCompat, SATELLITE_API_VERSION } from '../../sdk/api_version.js'
import { assertNever } from '../../sdk/assert_never.js'
import type { DiagnosisIssue } from '../../health/types.js'
import type { FirewallProbeResult } from './plugin_firewall_probe.js'
import type { HealthStatus } from '../../health/types.js'

/** A satellite as the plugin doctor sees it, the slice of its manifest that matters. */
export interface PluginDoctorSatellite {
  readonly packageName: string
  /** The manifest `name` (the slug the TRUSTED_SATELLITES allowlist matches). */
  readonly name: string
  readonly satelliteApi?: number | undefined
  /** Canonical wire-form permissions the manifest declares. */
  readonly permissions?: readonly string[] | undefined
  readonly nativeAddons?: boolean | undefined
}

/** The deployed posture the doctor diagnoses: installed satellites + trust/firewall config. */
export interface PluginDoctorInput {
  readonly satellites: readonly PluginDoctorSatellite[]
  /** The operator's TRUSTED_SATELLITES allowlist (plugin names). */
  readonly trusted: readonly string[]
  /**
   * Where a synthetic untrusted plugin's queries WOULD be routed, from the probe that minted one.
   *
   * PLT-03 replaced `readOnlyConfigured: boolean` here, and the field is the invariant. The old one
   * was `config.plugins?.readOnly !== undefined`, so the operator's answer to "is untrusted plugin
   * code contained" was produced by setting a config key, which is the defect this invariant is
   * named after. This is the result of running PLT-01's mint and the adapter's own routing decision,
   * so a mint that stopped containing moves this field.
   */
  readonly firewall: FirewallProbeResult
  /**
   * The invocations this process ran with no plugin name, by label, and how many labels overflowed.
   *
   * `12-contracts.md` section 8's fourth decision made the invoker's plugin identity optional and
   * recorded, as the cost, that "a host seam such as the audit fan-out then runs under the untrusted
   * object and is indistinguishable from an anonymous plugin, and the doctor line PLT-03 owns should
   * report every invocation that ran unnamed". This is that line's input. A count would never be zero
   * and would therefore not be worth printing; the LABELS are what let an operator tell sol's own
   * fan-out from a plugin seam sol forgot to name, which is the one failure the arrangement can have.
   */
  readonly unnamed: { readonly labels: readonly string[]; readonly overflowed: number }
  /** Core's Satellite ABI; injectable for tests, defaults to {@link SATELLITE_API_VERSION}. */
  readonly coreSatelliteApi?: number
}

export interface PluginDoctorReport {
  readonly issues: readonly DiagnosisIssue[]
  readonly totals: { readonly info: number; readonly warn: number; readonly error: number }
  /**
   * What the run concluded, over the one vocabulary this surface has.
   *
   * HLT-03. Its command used to derive an exit code from `totals.error > 0` at TWO sites, and the
   * tenant doctor did the same at five, so the number an operator's CI read was a seventh
   * independent answer to a question the services already answer. `unconfigured` is unreachable
   * here and that is worth saying: this doctor has no registry, it runs its own five rules every
   * time, so there is no empty-population state for it to be honest about. `degraded` is
   * unreachable too, because none of its issues carries a tenant.
   */
  readonly status: HealthStatus
}

/**
 * A PARALLEL doctor for the plugin/satellite PLATFORM posture, NOT the tenant-state
 * `DoctorService` (whose per-tenant DB checks are the wrong shape here). Pure and
 * stateless: it maps the installed satellite manifests plus the runtime trust and
 * firewall configuration to actionable diagnoses, with no booted app and no DB. The
 * `plugin:doctor` command gathers the input (discoverSatellites + getConfig +
 * TRUSTED_SATELLITES) and renders the report.
 *
 * It deliberately does NOT introspect plugin SPECS: those are not available at
 * runtime without loading providers, and the manifest↔spec coherence plus the
 * "declared permissions ⊇ seams used" checks are the CI guard's job, which exists as of
 * wave 5 and holds both (`scripts/check-plugin-permissions.mjs`, rules 1 and 2).
 * This doctor is about the DEPLOYED posture an operator can see and act on: ABI drift,
 * native-addon sandbox risk, a stale trust allowlist, whether the read-only firewall
 * would FIRE, which invocations ran unattributed, and which plugins hold declared
 * (consent-gated) permissions.
 *
 * PLT-03 CHANGED ONE INPUT AND THAT INPUT IS THE INVARIANT. `readOnlyConfigured: boolean`
 * is gone, and {@link PluginDoctorInput.firewall} is the result of minting a capability
 * for a synthetic untrusted plugin and asking the adapter's own routing decision where
 * its queries would go. The service stays pure and stateless, which is what makes it
 * testable: the probe runs in the command, and the four outcomes arrive here as data.
 */
export default class PluginDoctorService {
  run(input: PluginDoctorInput): PluginDoctorReport {
    const issues: DiagnosisIssue[] = [
      ...this.#abi(input),
      ...this.#nativeAddons(input),
      ...this.#trustList(input),
      ...this.#firewallReachability(input),
      ...this.#unnamedInvocations(input),
      ...this.#declaredPermissions(input),
    ]
    if (issues.length === 0) {
      issues.push({
        code: 'plugin_platform_ok',
        severity: 'info',
        message: `${input.satellites.length} installed satellite(s); no plugin-platform posture issue found.`,
      })
    }
    const errors = issues.filter((i) => i.severity === 'error').length
    return {
      issues,
      totals: {
        info: issues.filter((i) => i.severity === 'info').length,
        warn: issues.filter((i) => i.severity === 'warn').length,
        error: errors,
      },
      // HLT-03. The verdict is the service's rather than the command's, so the exit code can be
      // read off the one table instead of re-derived from a count. Every issue here is
      // platform-scoped, because none of them carries a tenant, so an error is `fail` and there is
      // no `degraded` arm to write: an arm no caller can reach is how a vocabulary rots.
      status: errors > 0 ? 'fail' : 'ok',
    }
  }

  /** Each satellite's declared Satellite ABI against this core's. A fail is an error. */
  #abi(input: PluginDoctorInput): DiagnosisIssue[] {
    const core = input.coreSatelliteApi ?? SATELLITE_API_VERSION
    const out: DiagnosisIssue[] = []
    for (const sat of input.satellites) {
      const compat = checkSatelliteApiCompat(
        sat.satelliteApi !== undefined ? { satelliteApi: sat.satelliteApi } : {},
        sat.packageName,
        core
      )
      if (compat.level === 'fail') {
        out.push({
          code: 'plugin_abi_incompatible',
          severity: 'error',
          message: compat.message,
          meta: { package: sat.packageName },
        })
      } else if (compat.level === 'warn') {
        out.push({
          code: 'plugin_abi_unverified',
          severity: 'warn',
          message: compat.message,
          meta: { package: sat.packageName },
        })
      }
    }
    return out
  }

  /** A native-addon satellite cannot be sandboxed by the worker Permission Model. */
  #nativeAddons(input: PluginDoctorInput): DiagnosisIssue[] {
    return input.satellites
      .filter((s) => s.nativeAddons === true)
      .map((s) => ({
        code: 'plugin_native_addons',
        severity: 'warn' as const,
        message:
          `${s.packageName} ships native addons — it cannot be sandboxed by the worker ` +
          `Permission Model and runs with full privilege regardless of the trust list. Contain ` +
          `it via the read-only role, the container network policy, and manual review.`,
        meta: { package: s.packageName },
      }))
  }

  /** A TRUSTED_SATELLITES entry matching no installed satellite name is dead/typo'd. */
  #trustList(input: PluginDoctorInput): DiagnosisIssue[] {
    const names = new Set(input.satellites.map((s) => s.name))
    return input.trusted
      .filter((t) => !names.has(t))
      .map((t) => ({
        code: 'plugin_trust_dead_entry',
        severity: 'warn' as const,
        message:
          `TRUSTED_SATELLITES lists "${t}", which matches no installed satellite name — a typo ` +
          `or a stale entry grants trust to nothing (or silently drops it after a rename).`,
        meta: { name: t },
      }))
  }

  /**
   * PLT-03: where a synthetic untrusted plugin's queries WOULD go, from a probe that minted one.
   *
   * THE FOUR OUTCOMES ARE FOUR DIFFERENT FACTS and the frozen check could tell only two of them
   * apart. `plugin_read_only_unconfigured` is kept, with its code and its wording, because that
   * diagnosis was right and only its evidence was wrong: it is now what the probe FOUND rather than
   * what a config key said. `plugin_firewall_unreachable` is the outcome it could not see, a host
   * that configured a role on a driver that offers no clone, where contained code is denied every
   * query rather than contained. And `plugin_firewall_mint_broken` is the one PLT-03's own mutant
   * asks for: the probe minted for a name the allowlist does not carry and got a writable plane
   * back, which means PLT-01's mint or PLT-02's derivation stopped containing, and no configuration
   * can produce that line.
   *
   * It reports and never blocks, which is PLT-03's fail posture verbatim.
   */
  #firewallReachability(input: PluginDoctorInput): DiagnosisIssue[] {
    const untrusted = input.satellites.filter((s) => !input.trusted.includes(s.name))
    if (input.firewall.kind === 'trustedProbeName') {
      return [
        {
          code: 'plugin_firewall_probe_trusted',
          severity: 'warn',
          message:
            `TRUSTED_SATELLITES lists "${input.firewall.name}", which is the name this doctor mints ` +
            `its firewall probe for, so the probe would run as TRUSTED and its answer would say ` +
            `nothing about untrusted code. Remove that entry to get a firewall verdict.`,
          meta: { name: input.firewall.name },
        },
      ]
    }
    const routing = input.firewall.routing
    if (routing === 'writable') {
      return [
        {
          code: 'plugin_firewall_mint_broken',
          severity: 'error',
          message:
            `The capability minted for an untrusted plugin grants the WRITABLE tenant plane. This ` +
            `is not a configuration problem: sol's own mint or its permission derivation is not ` +
            `containing untrusted plugin code, and every untrusted satellite installed here runs ` +
            `with the app's write role regardless of plugins.readOnly.`,
          meta: { routing },
        },
      ]
    }
    if (routing === 'unconfigured') {
      // The diagnosis the frozen check made, kept verbatim apart from its evidence. It is reported
      // only when something is actually uncontained, which is why it still asks about the installed
      // set: on a host with no untrusted satellite there is nothing for the firewall to contain.
      if (untrusted.length === 0) return []
      return [
        {
          code: 'plugin_read_only_unconfigured',
          severity: 'warn',
          message:
            `${untrusted.length} installed satellite(s) are not on TRUSTED_SATELLITES, but ` +
            `plugins.readOnly is not configured — untrusted plugin code shares the app DB role ` +
            `(in-process friction only). Configure the read-only role for the Postgres-enforced ` +
            `firewall (S3).`,
          meta: { untrusted: untrusted.map((s) => s.name), routing },
        },
      ]
    }
    if (routing === 'refuse') {
      return [
        {
          code: 'plugin_firewall_unreachable',
          severity: 'error',
          message:
            `plugins.readOnly names a role, but the active isolation driver offers no per-tenant ` +
            `SELECT-only clone, so a contained plugin's every query is DENIED rather than routed. ` +
            `That is fail-closed and it is not a working firewall: either run a driver that ` +
            `provides one, or unset plugins.readOnly and contain plugin code another way.`,
          meta: { routing },
        },
      ]
    }
    if (routing === 'read-only') {
      return [
        {
          code: 'plugin_firewall_reachable',
          severity: 'info',
          message:
            `The read-only firewall would fire: a capability minted for an untrusted plugin routes ` +
            `to the tenant's SELECT-only connection. Verified by minting one and asking the ` +
            `adapter's own routing decision, not by reading a config key. What this does NOT ` +
            `verify is Postgres refusing the write, which is the role's half and needs a cluster.`,
          meta: { routing },
        },
      ]
    }
    return assertNever(routing, 'tenant plane routing')
  }

  /**
   * PLT-03's other line: the invocations that ran with no plugin name, which decision 4 asked for.
   *
   * `info` and not `warn`, because sol's own seams are unnamed by design and the audit fan-out is one
   * of them: a warning that fires on every host is a warning nobody reads. The labels are the point.
   * An operator who sees a label that belongs to a plugin seam has found the one failure
   * `12-contracts.md` section 8's fourth decision left open, and `check-plugin-capability-mint.mjs`
   * rule 6 is the static half of the same question.
   */
  #unnamedInvocations(input: PluginDoctorInput): DiagnosisIssue[] {
    if (input.unnamed.labels.length === 0 && input.unnamed.overflowed === 0) return []
    const overflow =
      input.unnamed.overflowed > 0
        ? ` A further ${input.unnamed.overflowed} distinct label(s) were not recorded, because the ` +
          `set is bounded.`
        : ''
    return [
      {
        code: 'plugin_unnamed_invocations',
        severity: 'info',
        message:
          `${input.unnamed.labels.length} extension label(s) ran with no plugin identity this ` +
          `process, so each held the contained capability and installed no ambient pin: ` +
          `${input.unnamed.labels.join(', ')}. Sol's own seams are unnamed by design; a label here ` +
          `that belongs to a PLUGIN seam is a seam that was never attributed.${overflow}`,
        meta: { labels: [...input.unnamed.labels], overflowed: input.unnamed.overflowed },
      },
    ]
  }

  /**
   * Standing disclosure of the declared permissions the installed satellites hold.
   * Every permission kind in the model (`scheduler`, `data_change:<Model>`,
   * `network:external`, `db:write`) is a sensitive, consent-gated capability, so ALL
   * of them are surfaced. Narrowing to a subset would let a plugin holding, say,
   * `data_change:User` (observe every write to the tenant's User model) read as clean.
   */
  #declaredPermissions(input: PluginDoctorInput): DiagnosisIssue[] {
    const out: DiagnosisIssue[] = []
    for (const sat of input.satellites) {
      const declared = sat.permissions ?? []
      if (declared.length > 0) {
        out.push({
          code: 'plugin_declared_permissions',
          severity: 'info',
          message: `${sat.packageName} holds declared permission(s): ${declared.join(', ')} (consented at install).`,
          meta: { package: sat.packageName, permissions: [...declared] },
        })
      }
    }
    return out
  }
}
