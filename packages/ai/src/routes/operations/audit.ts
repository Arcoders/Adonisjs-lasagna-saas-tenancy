import app from '@adonisjs/core/services/app'
import type { HttpContext } from '@adonisjs/core/http'
import AiAuditController from '../../gateway/ai_audit_controller.js'
import AiAuditReader from '../../services/ai_audit_reader.js'
import type { MultitenancyConfigWithAi } from '../../config/define_config.js'

/**
 * `GET /ai/audit`: the audit read/query surface, admin-gated (default-deny via
 * `config.ai.audit.authorizeAudit`), tenant-scoped and SELECT-only.
 *
 * Boot-unsafe BY DESIGN, like every module under `routes/operations/`: reached
 * through the dynamic import in `routes.ts`, never from a unit spec.
 */
export async function audit(ctx: HttpContext): Promise<void> {
  const aiConfig = app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai
  // Audit disabled ⇒ there is no chain to read; the reader is not even registered.
  if (aiConfig?.audit?.enabled === false) {
    ctx.response.notFound({ error: 'ai_audit_disabled' })
    return
  }
  const controller = new AiAuditController({
    reader: await app.container.make(AiAuditReader),
    config: aiConfig,
  })
  return controller.list(ctx)
}
