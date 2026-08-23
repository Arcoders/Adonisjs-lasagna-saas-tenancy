import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import { QuotaService } from '@adonisjs-lasagna/saas-tenancy/services'
import AiBudgetController from '../../gateway/ai_budget_controller.js'
import type { MultitenancyConfigWithAi } from '../../define_config.js'

/**
 * `GET /ai/budget`: this tenant's own view of its currency budget.
 *
 * Boot-unsafe BY DESIGN, like every module under `routes/operations/`: reached
 * through the dynamic import in `routes.ts`, never from a unit spec.
 */
export async function budget(ctx: HttpContext): Promise<void> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  const controller = new AiBudgetController({
    quota: await app.container.make(QuotaService),
    config: aiConfig,
  })
  return controller.show(ctx)
}
