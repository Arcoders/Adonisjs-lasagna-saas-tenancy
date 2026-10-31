import HealthService from '../health/health_service.js'
import { registerDefaultChecks } from '../health/unpublished/default_checks.js'
import DoctorService from '../health/doctor_service.js'
import { builtInChecks } from '../health/built_in_checks.js'
import type { InstallerContext, ProviderInstaller } from './installer.js'

/**
 * Read/inspect plane: the readiness health service and the preflight doctor. The
 * Doctor factory eagerly registers the built-in checks inside the closure, which
 * runs at first `make()`, not at register(). The compliance reporter left with its
 * package.
 */
export const diagnosticsWiring: ProviderInstaller = {
  name: 'diagnostics',

  register(ctx: InstallerContext): void {
    ctx.app.container.singleton(HealthService, () => new HealthService())
    ctx.app.container.singleton(DoctorService, () => {
      const svc = new DoctorService()
      for (const check of builtInChecks) svc.register(check)
      return svc
    })
  },

  async boot(ctx: InstallerContext): Promise<void> {
    // Default readiness checks live on the singleton from boot onward.
    // Host providers boot after this one, so their addCheck/removeCheck
    // calls override the defaults deterministically, and the controller never
    // re-registers anything at probe time.
    registerDefaultChecks(await ctx.app.container.make(HealthService))
  },
}
