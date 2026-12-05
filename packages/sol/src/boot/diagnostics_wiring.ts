import HealthService from '../health/health_service.js'
import { registerDefaultChecks } from '../health/unpublished/default_checks.js'
import DoctorService from '../health/doctor_service.js'
import { builtInChecks } from '../health/built_in_checks.js'
import { setHealthRouter } from '../health/unpublished/router_seam.js'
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

    // EGR-06. `multitenancyRoutes()` is synchronous and a host calls it at the top level of its
    // routes file, so it cannot await a container binding and it must not import
    // `@adonisjs/core/services/router`, whose own top level awaits `app.booted` and therefore
    // breaks the `/health` entry in a bare process. The service is pushed into the seam HERE,
    // during boot, which runs before any preloaded routes file: that ordering is the framework's
    // and it is the same one `registerDefaultChecks` above already relies on.
    setHealthRouter(await ctx.app.container.make('router'))
  },
}
