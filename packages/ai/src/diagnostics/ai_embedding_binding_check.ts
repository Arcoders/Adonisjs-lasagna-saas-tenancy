import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import type { AiConfig } from '../config/define_config.js'
import {
  AI_EMBEDDINGS_TABLE,
  AI_EMBEDDING_BINDING_COLUMN,
  AI_EMBEDDING_BINDING_CONSTRAINT,
} from '../config/constants.js'
import { embeddingTenantBinding } from '../retrieval/embedding_binding.js'
import type { AiDoctorCheck } from './ai_doctor_check.js'

/** The minimal raw-query surface the probe needs. */
export interface BindingProbeClient {
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
}

export interface AiEmbeddingBindingCheckDeps {
  /** The live `ai` config, read at run time so the check reflects the current posture. */
  getAiConfig: () => AiConfig | undefined
  /**
   * A client routed to where this tenant's embeddings live. Injected rather than
   * resolved here so the check unit-tests without a driver, a pool or a database.
   */
  connect: (tenant: TenantModelContract) => Promise<BindingProbeClient>
}

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

/**
 * The `ai_embedding_binding` doctor check: is each tenant's embeddings table
 * actually bound to that tenant?
 *
 * The binding is the layer that turns a misrouted connection into zero rows and a
 * refused write, and it is invisible from the application: a tenant whose
 * `tenant:migrate` never ran, or whose validation step was interrupted, looks
 * exactly like a healthy one right up until it does not. Nothing else in the
 * system reports it, which is what makes it a doctor check rather than a comment.
 *
 * Four things it distinguishes, because the fixes differ:
 *
 *   1. No table at all. The tenant never ran the AI migrations.
 *   2. Table but no binding column. The tenant predates this migration.
 *   3. Constraint present but `NOT VALID`. The validation scan was interrupted;
 *      new rows are checked, old rows were never proven. Re-running the migration
 *      finishes it.
 *   4. Constraint present and validated, but pinning a DIFFERENT tenant. The
 *      table in this tenant's placement belongs to somebody else. That is the
 *      failure the whole wave exists for, found before a request finds it.
 *
 * Returns nothing when embeddings are not configured. Never auto-fixes: the fix
 * is a migration, and a doctor that silently runs DDL is a worse problem than the
 * one it solves.
 */
export function aiEmbeddingBindingCheck(deps: AiEmbeddingBindingCheckDeps): AiDoctorCheck {
  return {
    name: 'ai_embedding_binding',
    description:
      'Verifies each tenant embeddings table carries the tenant-binding column and a validated ' +
      'CHECK pinning it to that tenant, so a misrouted connection fails at the database.',

    async run(ctx): Promise<DiagnosisIssue[]> {
      if (!deps.getAiConfig()?.embedding) return []

      // W8 OF `05-egress.md`, FOUND BY ITS OWN SCAN. This loop over zero tenants returned
      // `[]`, and in a doctor report `[]` is the shape of "I looked and found nothing wrong".
      // A `--tenant` filter that matches nothing produces exactly that, which is when an
      // operator is least able to tell the two apart.
      if (ctx.tenants.length === 0) {
        return [
          {
            code: 'ai_embedding_binding_unread',
            severity: 'info',
            message:
              'No tenant was in scope, so no embeddings binding was probed. This is not a ' +
              'clean result: run `node ace tenant:doctor --check=ai_embedding_binding` ' +
              'without a tenant filter.',
            scope: 'platform',
          },
        ]
      }

      const issues: DiagnosisIssue[] = []
      for (const tenant of ctx.tenants) {
        // Only a live tenant has a placement to probe; a suspended, failed or
        // deleted one may legitimately have none. A probe failure is recorded
        // per tenant and never aborts the check for the others.
        if (tenant.isDeleted || tenant.status !== 'active') continue
        try {
          issues.push(...(await probe(tenant, await deps.connect(tenant))))
        } catch (error) {
          issues.push({
            code: 'ai_embedding_binding_unreachable',
            severity: 'warn',
            tenantId: tenant.id,
            message: `could not probe tenant "${tenant.name}" embeddings binding: ${(error as Error).message}`,
          })
        }
      }
      return issues
    },
  }
}

async function probe(
  tenant: TenantModelContract,
  client: BindingProbeClient
): Promise<DiagnosisIssue[]> {
  const expected = embeddingTenantBinding(tenant.id)

  const regclass = rowsOf(
    await client.rawQuery('SELECT to_regclass(?) AS reg', [AI_EMBEDDINGS_TABLE])
  )
  if (!regclass[0]?.reg) {
    return [
      {
        code: 'ai_embeddings_table_missing',
        severity: 'error',
        tenantId: tenant.id,
        message:
          `tenant "${tenant.name}" has no ${AI_EMBEDDINGS_TABLE} table where its embeddings ` +
          'should live. Run `node ace tenant:migrate` (the AI satellite contributes the ' +
          'per-tenant migrations).',
      },
    ]
  }

  const columns = rowsOf(
    await client.rawQuery(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = current_schema() AND table_name = ? AND column_name = ?`,
      [AI_EMBEDDINGS_TABLE, AI_EMBEDDING_BINDING_COLUMN]
    )
  )
  if (columns.length === 0) {
    return [
      {
        code: 'ai_embedding_binding_column_missing',
        severity: 'error',
        tenantId: tenant.id,
        message:
          `tenant "${tenant.name}" embeddings table has no ${AI_EMBEDDING_BINDING_COLUMN} column, ` +
          'so every AI embedding read and write for it is refused until it is migrated. Run ' +
          '`node ace tenant:migrate`.',
      },
    ]
  }

  const constraints = rowsOf(
    await client.rawQuery(
      `SELECT c.convalidated AS validated, pg_get_constraintdef(c.oid) AS def
       FROM pg_constraint c
       JOIN pg_class t ON t.oid = c.conrelid
       JOIN pg_namespace n ON n.oid = t.relnamespace
       WHERE c.conname = ? AND t.relname = ? AND n.nspname = current_schema()`,
      [AI_EMBEDDING_BINDING_CONSTRAINT, AI_EMBEDDINGS_TABLE]
    )
  )
  const constraint = constraints[0]
  if (!constraint) {
    return [
      {
        code: 'ai_embedding_binding_constraint_missing',
        severity: 'error',
        tenantId: tenant.id,
        message:
          `tenant "${tenant.name}" embeddings table carries the binding column but not the ` +
          `${AI_EMBEDDING_BINDING_CONSTRAINT} CHECK, so a misrouted write would be accepted. ` +
          'Re-run `node ace tenant:migrate` for this tenant.',
      },
    ]
  }

  const issues: DiagnosisIssue[] = []
  const definition = String(constraint.def ?? '')
  if (!definition.includes(expected)) {
    issues.push({
      code: 'ai_embedding_binding_mismatch',
      severity: 'error',
      tenantId: tenant.id,
      message:
        `tenant "${tenant.name}" is routed to an ${AI_EMBEDDINGS_TABLE} table bound to a ` +
        'DIFFERENT tenant. Reads for this tenant return nothing and writes are refused. Check ' +
        'the isolation driver configuration and this tenant placement before anything else.',
    })
  }
  if (constraint.validated === false) {
    issues.push({
      code: 'ai_embedding_binding_not_validated',
      severity: 'warn',
      tenantId: tenant.id,
      message:
        `tenant "${tenant.name}" binding CHECK exists but was never validated, so rows written ` +
        'before it was added were not proven to belong to this tenant (new rows are checked). ' +
        'Re-run `node ace tenant:migrate` to finish the validation scan.',
    })
  }
  return issues
}
