import { test } from '@japa/runner'
import { aiCompanionCheck } from '../../../../src/diagnostics/ai_companion_check.js'
import {
  DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE,
  DEFAULT_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
  DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
  DEFAULT_AI_COMPANION_PAYLOAD_BYTES,
  DEFAULT_AI_COMPANION_STREAMS_PER_USER,
  DEFAULT_AI_COMPANION_TOKEN_TTL_MS,
  MAX_AI_COMPANION_TOKEN_TTL_MS,
} from '../../../../src/config/constants.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { DiagnosisIssue } from '@adonisjs-lasagna/sol/health'

/**
 * The `ai_companion_gate` check reports the bounds a request will actually run under.
 *
 * P5 of `14-companion.md`, location 117. The row was gated on
 * `tokenTtlMs !== undefined || payloadMaxBytes !== undefined` and interpolated
 * `companion.tokenTtlMs ?? 'the default'`, which made it wrong in two ways at once and both of
 * them on the deployment most likely to be reading it. A host that configured nothing got NO row,
 * so the check was silent exactly where an operator has nothing else to read. A host that
 * configured one of the two got a row saying "a payload of up to the default bytes", which is a
 * sentence that answers the question with the name of the answer.
 *
 * The repair is that the check calls the one resolver, so every value in the row is a number and
 * the row is unconditional. What makes that possible is the resolver being a LEAF: this module is
 * permitted to reach `config/` and `runtime/` only, and the function used to live in the
 * controller, which value-imports the gate chain, the token mint, the image gate, the audit seam,
 * the session store and the rate limiter.
 *
 * WHAT THE ROW DELIBERATELY DOES NOT CARRY YET is asserted here too, because it is a decision and
 * not an omission. P5's interpolation list names `handoffPerMinute` and
 * `handoffPerTenantPerMinute`, and both are rate bounds nothing in this package reads: printing
 * them would tell an operator a bound held when nothing enforced it, which is a worse answer than
 * the `'the default'` this row replaces. The last case pins their absence so that whoever makes
 * them real has to come back here, and so that nobody adds them while they are still inert.
 */
const emptyCtx = { tenants: [], repo: {} as any, attemptFix: false } as any

function run(ai: AiConfig | undefined): DiagnosisIssue[] {
  return aiCompanionCheck(() => ai).run(emptyCtx) as DiagnosisIssue[]
}

function boundsRow(ai: AiConfig | undefined): DiagnosisIssue | undefined {
  return run(ai).find((issue) => issue.code === 'ai_companion_bounds')
}

function config(companion: Record<string, unknown>): AiConfig {
  return { companion } as unknown as AiConfig
}

test.group('behavior: the companion doctor check reports resolved bounds', () => {
  test('a deployment that configures NOTHING but enabled still gets the numbers', ({ assert }) => {
    // The case the old gate reported nothing at all for, which is the whole finding.
    const rows = run(config({ enabled: true }))
    const bounds = rows.filter((issue) => issue.code === 'ai_companion_bounds')

    assert.lengthOf(bounds, 1, 'exactly one bounds row, unconditionally')
    assert.equal(bounds[0]!.severity, 'info', 'it reports and gates nothing')
    assert.include(bounds[0]!.message, String(DEFAULT_AI_COMPANION_TOKEN_TTL_MS))
    assert.include(bounds[0]!.message, String(DEFAULT_AI_COMPANION_PAYLOAD_BYTES))
    assert.include(bounds[0]!.message, String(DEFAULT_AI_COMPANION_STREAMS_PER_USER))
  })

  test('the word "the default" appears nowhere in the row', ({ assert }) => {
    // Stated as its own case because it is the sentence the finding is about, and because a
    // reader of the message is the only consumer this row has.
    for (const companion of [
      { enabled: true },
      { enabled: true, tokenTtlMs: 60_000 },
      { enabled: true, payloadMaxBytes: 1024 },
      { enabled: true, tokenTtlMs: 60_000, payloadMaxBytes: 1024, maxStreamsPerUser: 4 },
    ]) {
      const row = boundsRow(config(companion))
      assert.isDefined(row, `a row exists for ${JSON.stringify(companion)}`)
      assert.notInclude(row!.message, 'the default')
    }
  })

  test('a configured value is reported, and reported CLAMPED', ({ assert }) => {
    const row = boundsRow(config({ enabled: true, tokenTtlMs: 60_000, payloadMaxBytes: 2048 }))
    assert.include(row!.message, '60000')
    assert.include(row!.message, '2048')

    // The clamp is the half a reader of the raw config cannot do, and it is why reporting the
    // resolved value rather than the declared one is the property rather than a convenience. Boot
    // validation refuses an out-of-range number, so this state is only reachable at RUN time, and
    // the resolver is what holds if a value ever gets here without having been through it.
    const clamped = boundsRow(
      config({ enabled: true, tokenTtlMs: MAX_AI_COMPANION_TOKEN_TTL_MS * 4 })
    )
    assert.include(clamped!.message, String(MAX_AI_COMPANION_TOKEN_TTL_MS))
    assert.notInclude(clamped!.message, String(MAX_AI_COMPANION_TOKEN_TTL_MS * 4))
  })

  test('a companion that is off, absent, or has no config reports nothing', ({ assert }) => {
    // The gate that stays: a disabled companion has no posture to report, and a row about bounds
    // nothing will apply is the class this whole rail is closing.
    assert.lengthOf(run(undefined), 0)
    assert.lengthOf(run({} as AiConfig), 0)
    assert.lengthOf(run(config({})), 0)
    assert.lengthOf(run(config({ enabled: false, tokenTtlMs: 60_000 })), 0)
  })

  test('the row carries BOTH rate bounds and says which is which', ({ assert }) => {
    // THIS CASE USED TO ASSERT THE OPPOSITE, and rewriting it is the point of having written it.
    // It pinned the ABSENCE of any rate number, because until P1 `handoffPerMinute` was resolved,
    // clamped, boot-validated, published and read by nobody, so a doctor row naming it would have
    // reported a protection that did not exist. P1 made both bounds real buckets, so the row
    // reports them, and the assertion moved with the mechanism rather than being left behind as a
    // stale pin nobody could explain.
    const row = boundsRow(
      config({ enabled: true, handoffPerMinute: 7, handoffPerTenantPerMinute: 700 })
    )
    assert.isDefined(row)
    assert.include(row!.message, '700')
    assert.include(row!.message, '7')

    // Which bound is which is the part an operator debugging a lockout needs, and a message
    // carrying two bare numbers would not give it to them.
    assert.include(row!.message, 'for the whole tenant')
    assert.include(row!.message, 'per presented session')
  })

  test('the defaults are reported when neither rate is configured', ({ assert }) => {
    const row = boundsRow(config({ enabled: true }))
    assert.include(row!.message, String(DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE))
    assert.include(row!.message, String(DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE))
    // P3's rate joins the row for the reason the two above it did: it is read by a real bucket
    // now. It is also the one number here whose refusal lands on a legitimate desktop rather than
    // on a flood, so an operator holding a support ticket about a companion that will not reopen
    // needs to be able to tell "they hold too many" from "they opened too fast".
    assert.include(row!.message, String(DEFAULT_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE))
  })
})
