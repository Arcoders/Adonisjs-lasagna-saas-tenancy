import type { HttpContext } from '@adonisjs/core/http'
import type AiAuditReader from './ai_audit_reader.js'
import type { AiConfig } from '../config/define_config.js'
import { resolveRequestTenant, authorizeAuditRead } from '../access/access_gate.js'
import { parseAuditQuery } from './audit_query.js'

/**
 * The HTTP read/query surface for the AI audit trail. Kept in the AI
 * satellite (admin must not hard-depend on AI), admin-gated DEFAULT-DENY through
 * `config.ai.audit.authorizeAudit`, and TENANT-SCOPED: it reads only the request
 * tenant's chain, so the reader's ContextSeal re-assert passes and one tenant can
 * never read another's rows over HTTP. Cross-tenant / all-tenants reads stay CLI-only
 * (the export/archive commands, which run with no bound scope). SELECT-only underneath.
 *
 * Instantiated per request with its deps injected by the route closure, so it never
 * value-imports the eager core barrels.
 *
 * IT READS NO QUERY PARAMETER OF ITS OWN ANY MORE. Every shape of every parameter is `audit_query`'s
 * subject, which is what lets a scan ban `request.input(` outside that one module with no
 * allowlist: the nine sites that used to be here are the reason an allowlist would have been
 * necessary, and they all moved. What this class still owns is the order the two gates run in, and
 * that order is the whole of its security posture.
 */
export interface AiAuditControllerDeps {
  reader: AiAuditReader
  config: AiConfig | undefined
}

export default class AiAuditController {
  constructor(private readonly deps: AiAuditControllerDeps) {}

  async list(ctx: HttpContext): Promise<void> {
    // 1. Tenant + audit-read gate (403s, default-deny), before any query and before any parse.
    //    The ordering is load-bearing in that direction too: a caller who may not read this trail
    //    at all learns that, rather than learning which of their query parameters is malformed.
    const tenant = await resolveRequestTenant(ctx)
    await authorizeAuditRead(ctx, tenant, this.deps.config)

    // 2. The filter, from the ONE parser, scoped to THIS tenant. A parameter that is present and
    //    unusable is a 400 rather than a parameter that quietly does not apply: that was the
    //    defect, where an array-shaped `op` was "not a string" and therefore dropped, and the
    //    answer came back 200 with every row in the trail.
    const result = await this.deps.reader.query(parseAuditQuery(ctx, tenant.id))
    ctx.response.ok({ rows: result.rows, page: result.page, limit: result.limit })
  }
}
