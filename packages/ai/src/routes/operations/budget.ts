import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
// MTR-05: the capability requirement rather than the engine's class. Importing
// `QuotaService` made the engine's package a hard import of this one, so an absent engine
// was a module that could not be loaded instead of the posture `METERING_CAPABILITY`
// declares, which is `fail-closed` and therefore the same outcome by a route an operator
// can read.
import { requireCapability } from '@adonisjs-lasagna/sol/plugin'
import { METERING_CAPABILITY } from '@adonisjs-lasagna/sol/metering'
import AiBudgetController from '../../gateway/ai_budget_controller.js'
import type { MultitenancyConfigWithAi } from '../../config/define_config.js'

/**
 * `GET /ai/budget`: this tenant's own view of its currency budget.
 *
 * Boot-unsafe BY DESIGN, like every module under `routes/operations/`: reached
 * through the dynamic import in `routes.ts`, never from a unit spec.
 */
export async function budget(ctx: HttpContext): Promise<void> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const controller = new AiBudgetController({
    quota: await requireCapability(METERING_CAPABILITY),
    config: aiConfig,
  })
  return controller.show(ctx)
}
