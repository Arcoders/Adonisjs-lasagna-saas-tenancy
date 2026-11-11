import { definePlugin } from '@adonisjs-lasagna/sol/plugin'
import { ComplianceReportService } from '../src/compliance_report_service.js'
import type { ComplianceContext } from '../src/types.js'

/**
 * The compliance satellite's provider.
 *
 * It binds the registry as a singleton, which is the whole of its job and is load-bearing:
 * `register()` and `run()` have to see the same map, so two routes to two instances would
 * mean a satellite registering a control into one object and the report reading another.
 * This is the same reasoning that withdrew the breaker's container registration in wave 6,
 * applied in the opposite direction, because here there is no published `const` competing
 * with the binding.
 *
 * The context resolver is the seam the service refuses without. It is resolved INSIDE the
 * factory and both of its halves are reached with a lazy `import()`, so this module's body
 * imports nothing that touches `app.booted` and can be read by a bare process.
 */
export default definePlugin({
  name: 'compliance',
  satelliteApi: 1,
  pluginApiVersion: 1,
  packageName: '@adonisjs-lasagna/compliance',

  bind: (app) => {
    app.container.singleton(ComplianceReportService, async () => {
      const resolveContext = async (): Promise<ComplianceContext> => {
        const [{ getConfig }, { Database }] = await Promise.all([
          import('@adonisjs-lasagna/sol'),
          import('@adonisjs/lucid/database'),
        ])
        return { config: getConfig(), db: await app.container.make(Database) }
      }

      return new ComplianceReportService({ resolveContext })
    })
  },
})
