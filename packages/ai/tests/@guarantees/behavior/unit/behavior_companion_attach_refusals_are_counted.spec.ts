import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  aiCompanionPayloadMetric,
  aiCompanionSessionMetric,
} from '../../../../src/config/constants.js'
import { companionSessionKey } from '../../../../src/companion/companion_session.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import {
  COMPANION_TENANT,
  NOT_AN_IMAGE_BASE64,
  PNG_BASE64,
  type CompanionHarness,
  companionConfig,
  companionHarness,
  handoffContext,
  attachContext,
  openCompanionSession,
  settleTurns,
} from '../../../helpers/companion_doubles.js'

/**
 * Every way this controller turns a request away, and whether it is visible.
 *
 * ROUND 1 LOCATION 113 IS WHY THIS FILE EXISTS. `ai_companion_sessions_total{outcome="refused"}`
 * was emitted from exactly one of the attach's refusal sites, the per-principal live-stream cap,
 * so a deployment refusing one hundred per cent of its attaches read as zero traffic on the
 * family named after them. The repair does not add seven emissions: it moves the decision into
 * `COMPANION_REFUSAL_DISPOSITION` and bumps the counter from the one exit, which is why this spec
 * is a TABLE over the refusal sites rather than seven assertions about seven lines.
 *
 * THE TABLE IS HELD TOTAL AGAINST THE SOURCE, and that is the half worth reading. The last case
 * counts `companionRefusal(` call sites in the controller and requires one row per site. A
 * fifteenth refusal added without a row here fails this spec, which is the only thing that stops
 * a table like this from describing the controller as it was on the day it was written. It is
 * `check-ai-companion-refusals-are-choked.mjs` that stops a bare `throw new AIException` from
 * being added instead; the two together are what make "every refusal" mean it.
 *
 * TWO ROWS EXPECT NO COUNTER AND SAY WHY, because `render` is a live zone. A refusal raised
 * before a tenant has been resolved cannot move a PER-TENANT counter or attribute a row, and
 * reaching for a tenant to do so would mean resolving one for a request that has already failed
 * the cheapest check there is. Both were silent before this change too, deliberately: a header of
 * the wrong shape is not "a token that did not resolve", and counting it would let anybody hold
 * the detection signal up for free.
 */

const HERE = dirname(fileURLToPath(import.meta.url))
const CONTROLLER = join(HERE, '../../../../src/companion/ai_companion_controller.ts')

/** A config whose principal resolver answers nothing, which is the attach's own gate. */
const NO_PRINCIPAL = {
  acknowledgeNoMembershipGate: true,
  companion: { enabled: true, acknowledgeNoCompanionGate: true },
} as AiConfig

/** Overwrite a stored session so the store's read answers `null` rather than a record. */
function skewStoredVersion(harness: CompanionHarness, sessionId: string): void {
  const key = companionSessionKey(COMPANION_TENANT.id, sessionId)
  const stored = JSON.parse(harness.redis.values.get(key)!) as Record<string, unknown>
  harness.redis.values.set(key, JSON.stringify({ ...stored, v: 9999 }))
}

/** Hand a stored session to somebody else, which is what a rotated MAC key looks like. */
function reassignStoredOwner(harness: CompanionHarness, sessionId: string): void {
  const key = companionSessionKey(COMPANION_TENANT.id, sessionId)
  const stored = JSON.parse(harness.redis.values.get(key)!) as Record<string, unknown>
  harness.redis.values.set(key, JSON.stringify({ ...stored, owner: 'somebody-elses-user-mac' }))
}

interface RefusalCase {
  /** The refusal, named after the condition rather than after a line. */
  readonly what: string
  /**
   * The function whose body raises it, which is the anchor the last case holds in both
   * directions. A name rather than a line: the AI anchor census paid 60 drifted rows for that
   * lesson, and a line number in a spec would be stale on the next edit above it.
   */
  readonly site: string
  /** The code the surface answers with. */
  readonly code: string
  /** Which family's `refused` the exit bumps, or `null` for the `render` zone. */
  readonly counts: 'sessions' | 'payloads' | null
  /** Only for `counts: null`: why nothing is counted, which is a decision and not an omission. */
  readonly why?: string
  readonly drive: () => Promise<CompanionHarness>
}

const CASES: readonly RefusalCase[] = [
  {
    what: 'attach: the request carries no principal to own the session',
    site: '#identify',
    code: 'companion_denied',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness({ config: NO_PRINCIPAL })
      await harness.controller.attach(attachContext().ctx)
      return harness
    },
  },
  {
    what: 'attach: the handle presented does not verify for this principal',
    site: '#openOrResume',
    code: 'companion_session_invalid',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness()
      await harness.controller.attach(attachContext({ handle: 'ses-1.deadbeef' }).ctx)
      return harness
    },
  },
  {
    what: 'attach: the handle verifies and the session it names has gone',
    site: '#openOrResume',
    code: 'companion_session_invalid',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      harness.redis.values.delete(companionSessionKey(COMPANION_TENANT.id, opened.sessionId))
      await harness.controller.attach(attachContext({ handle: opened.handle }).ctx)
      return harness
    },
  },
  {
    what: 'attach: the session was written by a build this one cannot read',
    site: '#openOrResume',
    code: 'companion_payload_unreadable',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      skewStoredVersion(harness, opened.sessionId)
      await harness.controller.attach(attachContext({ handle: opened.handle }).ctx)
      return harness
    },
  },
  {
    what: 'attach: the session the handle names belongs to a different principal',
    site: '#openOrResume',
    code: 'companion_session_invalid',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      reassignStoredOwner(harness, opened.sessionId)
      await harness.controller.attach(attachContext({ handle: opened.handle }).ctx)
      return harness
    },
  },
  {
    what: 'attach: this principal already holds the maximum number of streams',
    site: 'attach',
    code: 'companion_too_many_streams',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness({
        config: companionConfig({
          companion: { enabled: true, acknowledgeNoCompanionGate: true, maxStreamsPerUser: 1 },
        } as Partial<AiConfig>),
      })
      await openCompanionSession(harness, { holdLease: true })
      await harness.controller.attach(attachContext().ctx)
      return harness
    },
  },
  {
    what: 'attach: the body carries a handle that is not a string this service minted',
    site: 'parseAttachBody',
    code: 'companion_session_invalid',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness()
      await harness.controller.attach(attachContext({ handle: '' }).ctx)
      return harness
    },
  },
  {
    what: 'attach: APP_KEY is absent, so no session can be bound to a principal',
    site: '#macKey',
    code: 'config_missing',
    counts: 'sessions',
    drive: async () => {
      const harness = companionHarness({ appKey: undefined })
      await harness.controller.attach(attachContext().ctx)
      return harness
    },
  },
  {
    what: 'handoff: the companion headers are not the shape this service mints',
    site: 'handoff',
    code: 'companion_token_invalid',
    counts: null,
    why:
      'raised before a tenant is resolved, so there is no per-tenant counter to move. It is also ' +
      'deliberately not a guard trip: a header of the wrong SHAPE is not a token that failed to ' +
      'resolve, and counting it would hand an anonymous caller the detection signal for free',
    drive: async () => {
      const harness = companionHarness()
      await harness.controller.handoff(handoffContext({ token: 'nope', sessionId: 'ses' }).ctx)
      return harness
    },
  },
  {
    what: 'handoff: no tenant could be resolved for the request',
    site: 'resolveHandoffTenant',
    code: 'companion_session_invalid',
    counts: null,
    why:
      'the tenant resolution is what the counter would be keyed on, so a refusal of it has ' +
      'nothing to count against and no row to attribute. Before this change it escaped to the ' +
      "framework's renderer instead, answering in a shape no other refusal on the route uses",
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
        tenant: null,
      })
      await harness.controller.handoff(fake.ctx)
      return harness
    },
  },
  {
    what: 'handoff: the pairing token does not claim',
    site: 'handoff',
    code: 'companion_token_invalid',
    counts: 'payloads',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      const fake = handoffContext({
        token: 'aicp1.' + 'a'.repeat(64),
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      return harness
    },
  },
  {
    what: 'handoff: the token claimed and the session record has gone',
    site: 'handoff',
    code: 'companion_session_invalid',
    counts: 'payloads',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      harness.redis.values.delete(companionSessionKey(COMPANION_TENANT.id, opened.sessionId))
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      return harness
    },
  },
  {
    what: 'handoff: the session was written by a build this one cannot read',
    site: 'handoff',
    code: 'companion_payload_unreadable',
    counts: 'payloads',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      skewStoredVersion(harness, opened.sessionId)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      return harness
    },
  },
  {
    what: 'handoff: the leading bytes are not a format this deployment accepts',
    site: '#refusePayload',
    code: 'companion_payload_unsupported',
    counts: 'payloads',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: NOT_AN_IMAGE_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      return harness
    },
  },
  {
    what: 'handoff: the write landed on a session that is no longer open',
    site: 'handoff',
    code: 'companion_session_invalid',
    counts: 'payloads',
    drive: async () => {
      // The record is read, the bytes are admitted, and the session is swept between
      // the read and the write. That is the `attachPayload` outcome branch, which is a
      // different refusal from the record read above it and files a different reason.
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      const key = companionSessionKey(COMPANION_TENANT.id, opened.sessionId)
      const stored = harness.redis.values.get(key)!
      const original = harness.redis.set.bind(harness.redis)
      harness.redis.set = async (k, v, ...args) => {
        if (k === key) harness.redis.values.delete(key)
        return original(k, v, ...args)
      }
      harness.redis.values.set(key, stored)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      return harness
    },
  },
  {
    what: 'handoff: APP_KEY is absent, so the presented token cannot be MACed',
    site: '#macKey',
    code: 'config_missing',
    counts: 'payloads',
    drive: async () => {
      const harness = companionHarness()
      const opened = await openCompanionSession(harness)
      const keyless = companionHarness({ appKey: undefined, redis: harness.redis })
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await keyless.controller.handoff(fake.ctx)
      return keyless
    },
  },
  {
    what: 'handoff: the deployment’s own authorizeHandoff hook declined it',
    site: '#refusePayload',
    code: 'companion_denied',
    counts: 'payloads',
    drive: async () => {
      const harness = companionHarness({
        config: companionConfig({
          companion: {
            enabled: true,
            acknowledgeNoCompanionGate: true,
            authorizeHandoff: () => false,
          },
        } as Partial<AiConfig>),
      })
      const opened = await openCompanionSession(harness)
      const fake = handoffContext({
        token: opened.token,
        sessionId: opened.sessionId,
        data: PNG_BASE64,
      })
      await harness.controller.handoff(fake.ctx)
      return harness
    },
  },
]

test.group('behavior: every companion refusal is visible, or says why it is not', () => {
  for (const row of CASES) {
    test(row.what, async ({ assert }) => {
      const harness = await row.drive()
      await settleTurns()
      const names = harness.metrics.map((metric) => metric.name)

      if (row.counts === null) {
        assert.notInclude(
          names,
          aiCompanionPayloadMetric('refused'),
          `this refusal is in the render zone: ${row.why}`
        )
        assert.notInclude(names, aiCompanionSessionMetric('refused'))
        // Filtered to the handoff stage, because a row driving this case may have opened a
        // real session first and a successful attach writes a `delivery` row of its own.
        assert.lengthOf(
          harness.audit.rows.filter((audited) => audited.stage === 'handoff'),
          0,
          'and it writes no audit row, for the same reason it moves no counter'
        )
        return
      }

      const expected =
        row.counts === 'sessions'
          ? aiCompanionSessionMetric('refused')
          : aiCompanionPayloadMetric('refused')
      assert.include(
        names,
        expected,
        `a refusal nothing counts is a deployment that reads as zero traffic while refusing ` +
          `everything, which is round 1 location 113. Emitted: ${names.join(', ') || '(nothing)'}`
      )
    })
  }

  test('the table is total over the functions that refuse, in both directions', ({ assert }) => {
    // A LOCATOR AND NOT A TALLY, which is the thing D4 paid for twice: a count of refusal sites
    // is satisfied by driving the same site twice, and `#refusePayload` is one site reachable by
    // six conditions while `#macKey` is one site reachable from both surfaces, so a count can
    // never line up with a table of conditions. What lines up is the SET of functions that
    // refuse, and both directions of it: a function that starts refusing with no row here fails,
    // and a row naming a function that has stopped refusing fails too, because a rule that only
    // forbids goes green the moment its subject leaves.
    const lines = readFileSync(CONTROLLER, 'utf8').split('\n')
    const declaration =
      /^(?:export )?(?:async )?function ([A-Za-z_][A-Za-z0-9_]*)\(|^ {2}(?:async )?(#?[A-Za-z_][A-Za-z0-9_]*)\(/
    const refusing = new Set<string>()
    let enclosing = '(module scope)'
    for (const line of lines) {
      // A line-level comment strip, which is all this case needs: the only `companionRefusal(`
      // in prose sits in a docblock, whose lines begin with `*`. The precise reading, over
      // comments and string literals both, belongs to
      // `check-ai-companion-refusals-are-choked.mjs` and is not duplicated here.
      const code = line.trimStart().startsWith('*') ? '' : line
      const declared = declaration.exec(code)
      if (declared) enclosing = declared[1] ?? declared[2]!
      if (!/(?<![A-Za-z0-9_$])companionRefusal\(/.test(code)) continue
      if (enclosing === 'companionRefusal') continue
      refusing.add(enclosing)
    }

    const driven = new Set(CASES.map((row) => row.site))
    assert.deepEqual(
      [...refusing].sort(),
      [...driven].sort(),
      'every function that raises a companion refusal is driven by at least one case here, and ' +
        'every case names a function that still raises one'
    )
  })
})
