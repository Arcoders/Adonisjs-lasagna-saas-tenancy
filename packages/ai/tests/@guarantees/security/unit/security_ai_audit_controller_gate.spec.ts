import { test } from '@japa/runner'
import { TenantAccessForbiddenException } from '@adonisjs-lasagna/sol/exceptions'
import type { HttpContext } from '@adonisjs/core/http'
import { seamReadableCtx } from '../../../helpers/host_seam_scope.js'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import AiAuditController from '../../../../src/audit/ai_audit_controller.js'
import type AiAuditReader from '../../../../src/audit/ai_audit_reader.js'
import type { AiAuditQueryFilter } from '../../../../src/audit/ai_audit_reader.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import { AI_AUDIT_OUTCOMES } from '../../../../src/audit/ai_audit_writer.js'

/**
 * The audit read route is default-deny and tenant-scoped. With no `authorizeAudit`
 * hook it 403s; a throwing or denying hook 403s; an allowing hook returns rows scoped
 * to the request tenant (never a foreign tenant's).
 */

const tenant = { id: 'tenant-A' } as unknown as TenantModelContract

/** A fake reader that records the filter it was queried with. */
function fakeReader() {
  const calls: AiAuditQueryFilter[] = []
  const reader = {
    async query(filter: AiAuditQueryFilter) {
      calls.push(filter)
      return { rows: [{ id: 'row-1' }], page: filter.page ?? 1, limit: filter.limit ?? 50 }
    },
  } as unknown as AiAuditReader
  return { reader, calls }
}

/**
 * A minimal HttpContext with the input()/response surface the controller uses, plus the raw
 * request and response W4's seam scope reads the client disconnect off, because the audit read
 * gate is one of the three authorizers that now runs under it.
 */
function fakeCtx(query: Record<string, unknown> = {}) {
  let sentStatus: number | undefined
  let sentBody: unknown
  const ctx = seamReadableCtx({
    request: {
      tenant: async () => tenant,
      input: (name: string) => query[name],
    },
    response: {
      ok(body: unknown) {
        sentStatus = 200
        sentBody = body
      },
    },
  })
  return { ctx, sent: () => ({ sentStatus, sentBody }) }
}

function controllerWith(audit: AiConfig['audit'], readerParts = fakeReader()) {
  const config = { allowedProviders: ['claude'], audit } as AiConfig
  return {
    controller: new AiAuditController({ reader: readerParts.reader, config }),
    ...readerParts,
  }
}

test.group('AiAuditController: default-deny gate', () => {
  test('no authorizeAudit hook is a 403 (default-deny, distinct from authorizeAIAccess)', async ({
    assert,
  }) => {
    const { controller } = controllerWith({ enabled: true })
    const { ctx } = fakeCtx()
    await assert.rejects(() => controller.list(ctx), TenantAccessForbiddenException.message)
  })

  test('a throwing authorizeAudit hook fails closed (403, never a 500)', async ({ assert }) => {
    const { controller } = controllerWith({
      enabled: true,
      authorizeAudit: () => {
        throw new Error('authz backend down')
      },
    })
    const { ctx } = fakeCtx()
    let threw: unknown
    try {
      await controller.list(ctx)
    } catch (err) {
      threw = err
    }
    assert.instanceOf(threw, TenantAccessForbiddenException)
  })

  test('a denying hook is a 403', async ({ assert }) => {
    const { controller } = controllerWith({ enabled: true, authorizeAudit: () => false })
    const { ctx } = fakeCtx()
    await assert.rejects(() => controller.list(ctx), TenantAccessForbiddenException.message)
  })

  test('an allowing hook returns rows SCOPED to the request tenant', async ({ assert }) => {
    const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
    // `'p'` until A1, which the parser now refuses: a value that cannot be the digest the trail
    // stores would match zero rows, and zero rows reads exactly like "this principal did nothing".
    const digest = 'a'.repeat(64)
    const { ctx, sent } = fakeCtx({ op: 'chat', principalHash: digest, page: '2', limit: '10' })
    await controller.list(ctx)

    assert.equal(sent().sentStatus, 200)
    assert.lengthOf(calls, 1)
    // The filter is pinned to the request tenant, so a client cannot read another tenant.
    assert.equal(calls[0]!.tenantId, 'tenant-A')
    assert.equal(calls[0]!.op, 'chat')
    assert.equal(calls[0]!.principalHash, digest)
    assert.equal(calls[0]!.page, 2)
    assert.equal(calls[0]!.limit, 10)
  })

  test('a malformed op query param never reaches the reader', async ({ assert }) => {
    // The property this has always been about: a hostile `op` must never be
    // concatenated into SQL. It still holds, and it holds harder, because the
    // request does not run at all.
    //
    // What changed is the mechanism. This used to assert the value was DROPPED and
    // the query ran unfiltered, which satisfied the injection concern and created a
    // quieter one: `?outcome=intent` was a value the controller's stale vocabulary
    // did not recognise, so it was dropped too, and the caller got a 200 carrying
    // every row in the trail. A filter that silently does not apply hands back a
    // page that looks like an answer and a count that is wrong.
    const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
    const { ctx } = fakeCtx({ op: 'evil', outcome: 'nonsense' })

    await assert.rejects(() => controller.list(ctx), /op must be one of/)
    assert.lengthOf(calls, 0, 'the reader is never called with a value it would have to drop')
  })

  test('every outcome the writer can produce can be asked for', async ({ assert }) => {
    // The regression this closes. `intent` and `replayed` were unaskable for waves:
    // the pre-flight row whose missing partner IS a crashed mid-effect, and the row
    // that keeps a replayed answer visible in a spend reconciliation. Derived from
    // the writer's own list, so a sixth outcome cannot quietly become unaskable.
    for (const outcome of AI_AUDIT_OUTCOMES) {
      const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
      const { ctx } = fakeCtx({ outcome })
      await controller.list(ctx)
      assert.equal(calls[0]!.outcome, outcome, `?outcome=${outcome} must reach the reader`)
    }
  })

  test('AN ARRAY-SHAPED FILTER IS A 400 AND REACHES THE READER NEVER', async ({ assert }) => {
    // A1'S MUTANT, AND THE CASE THE EXISTING GUARD COULD NOT MAKE. The refusal above drives a
    // plain string, `?op=evil`, which the shipped `narrow()` refused correctly; what it could not
    // see is `?op[]=chat&op[]=evil`, which arrives as an ARRAY. Every array is "not a string", so
    // the old first line returned undefined, the filter was DROPPED, and the query ran unfiltered:
    // a 200 carrying every row in the tenant's trail, with a count that looked like an answer.
    // Planting that early return back is what this case kills, and `calls.length === 0` is the
    // assertion that distinguishes a refusal from a silently widened query.
    for (const query of [
      { outcome: ['completed', 'intent'] },
      { op: ['chat'] },
      { principalHash: ['a'.repeat(64)] },
      { from: ['2026-01-01T00:00:00.000Z'] },
    ]) {
      const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
      const { ctx } = fakeCtx(query)
      await assert.rejects(() => controller.list(ctx), /as one value rather than a list of/)
      assert.lengthOf(calls, 0, `${Object.keys(query)[0]} as a list must not widen the query`)
    }
  })

  test('a time bound that is not an instant is a 400, never a 500 from the database', async ({
    assert,
  }) => {
    // `occurred_at >= ?` with an unparseable value is a 22007 at PostgreSQL, which arrives at the
    // caller as a 500 on an admin endpoint. Nothing looked at these two fields at all.
    for (const from of ['2026-13-45', 'nonsense', '']) {
      const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
      const { ctx } = fakeCtx({ from })
      await assert.rejects(() => controller.list(ctx), /from/)
      assert.lengthOf(calls, 0)
    }
  })

  test('a bound meaning "now" is refused, which is the user decision of 2026-11-18', async ({
    assert,
  }) => {
    // PostgreSQL ACCEPTS these and resolves them at query time, so two identical audit queries
    // return different answers and neither is wrong. The panel reclassified them from a second
    // defect to contract looseness; the decision was to refuse them.
    for (const literal of ['now', 'NOW', ' infinity ', 'yesterday', 'epoch']) {
      const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
      const { ctx } = fakeCtx({ to: literal })
      await assert.rejects(() => controller.list(ctx), /resolves it at query time/)
      assert.lengthOf(calls, 0)
    }
  })

  test('a valid bound is normalised to UTC, so two spellings bind one value', async ({
    assert,
  }) => {
    const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
    const { ctx } = fakeCtx({ from: '2026-01-01T01:00:00+01:00' })
    await controller.list(ctx)
    assert.equal(calls[0]!.from, '2026-01-01T00:00:00.000Z')
  })

  test('a page that is not a whole number is a 400, where the reader would clamp it to 1', async ({
    assert,
  }) => {
    // The reader goes on clamping, which is right THERE: a page past the ceiling is a bounded read
    // rather than a refusal. What it cannot do is tell a caller that `?page=abc` was never a page,
    // because `clampInt` defaults it to 1 and answers page one, so a paging bug reads as "there is
    // nothing after page one".
    for (const page of ['abc', '0', '-3', '1.5']) {
      const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
      const { ctx } = fakeCtx({ page })
      await assert.rejects(() => controller.list(ctx), /page must be a positive whole number/)
      assert.lengthOf(calls, 0)
    }
  })

  test('an absent parameter is still absent, so nothing becomes mandatory', async ({ assert }) => {
    const { controller, calls } = controllerWith({ enabled: true, authorizeAudit: () => true })
    const { ctx } = fakeCtx({})
    await controller.list(ctx)
    assert.deepEqual(calls, [{ tenantId: 'tenant-A' }])
  })
})
