import type { HttpContext } from '@adonisjs/core/http'
import type AiAuditReader from '../services/ai_audit_reader.js'
import type { AiAuditQueryFilter } from '../services/ai_audit_reader.js'
import type { AiConfig } from '../config/define_config.js'
import { AI_AUDIT_OPS, AI_AUDIT_OUTCOMES, type AiAuditRow } from '../services/ai_audit_writer.js'
import AIException from '../runtime/ai_exception.js'
import { resolveRequestTenant, authorizeAuditRead } from './access_gate.js'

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
 */
export interface AiAuditControllerDeps {
  reader: AiAuditReader
  config: AiConfig | undefined
}

/**
 * The vocabularies a caller may filter on, taken from the writer rather than
 * written out here.
 *
 * There used to be a hand-kept copy on this line, typed `ReadonlySet<string>`, and
 * it had fallen two values behind: it knew `completed`, `aborted` and
 * `failed_preflight`, while the writer had been producing `intent` and `replayed`
 * for waves. Both of those are load-bearing. `intent` is the pre-flight row whose
 * absence of a settled partner is what a crashed mid-effect looks like, and
 * `replayed` is what keeps a cached answer visible in a spend reconciliation.
 * Neither could be asked for.
 *
 * The type is why it went unnoticed: a `Set<string>` accepts every string, so
 * widening the row union could never make this line fail to compile. It is derived
 * now, so the question cannot be asked of a stale list.
 */
const OPS: ReadonlySet<AiAuditRow['op']> = new Set(AI_AUDIT_OPS)
const OUTCOMES: ReadonlySet<AiAuditRow['outcome']> = new Set(AI_AUDIT_OUTCOMES)

/**
 * Narrow a caller's filter value, or refuse the request.
 *
 * Refuse, rather than the drop this used to do. An unrecognised `outcome` was
 * quietly left out of the filter, so `?outcome=intent` ran an UNFILTERED query and
 * answered 200 with every row in the tenant's trail. Whoever asked it got a page
 * that looked like an answer and a count that was wrong, and nothing anywhere said
 * so. A filter that silently does not apply is worse than one that refuses, and a
 * typo in a query string is a malformed request, which is what 400 is for.
 */
function narrow<T extends string>(
  raw: unknown,
  allowed: ReadonlySet<T>,
  field: string
): T | undefined {
  if (typeof raw !== 'string' || raw.length === 0) return undefined
  if (!allowed.has(raw as T)) {
    throw new AIException('invalid_request', `${field} must be one of ${[...allowed].join(', ')}`)
  }
  return raw as T
}

export default class AiAuditController {
  constructor(private readonly deps: AiAuditControllerDeps) {}

  async list(ctx: HttpContext): Promise<void> {
    // 1. Tenant + audit-read gate (403s, default-deny), before any query.
    const tenant = await resolveRequestTenant(ctx)
    await authorizeAuditRead(ctx, tenant, this.deps.config)

    // 2. Build the filter, scoped to THIS tenant. The reader clamps page/limit and binds
    //    every value, so a hostile principalHash is a bound value, and an `op` or
    //    `outcome` outside the vocabulary is refused here before it reaches the reader
    //    at all.
    const op = narrow(ctx.request.input('op'), OPS, 'op')
    const outcome = narrow(ctx.request.input('outcome'), OUTCOMES, 'outcome')
    const from = ctx.request.input('from')
    const to = ctx.request.input('to')
    const principalHash = ctx.request.input('principalHash')

    const filter: AiAuditQueryFilter = {
      tenantId: tenant.id,
      ...(op !== undefined ? { op } : {}),
      ...(outcome !== undefined ? { outcome } : {}),
      ...(typeof principalHash === 'string' && principalHash.length > 0 ? { principalHash } : {}),
      ...(typeof from === 'string' && from.length > 0 ? { from } : {}),
      ...(typeof to === 'string' && to.length > 0 ? { to } : {}),
      ...(ctx.request.input('page') !== undefined
        ? { page: Number(ctx.request.input('page')) }
        : {}),
      ...(ctx.request.input('limit') !== undefined
        ? { limit: Number(ctx.request.input('limit')) }
        : {}),
    }

    const result = await this.deps.reader.query(filter)
    ctx.response.ok({ rows: result.rows, page: result.page, limit: result.limit })
  }
}
