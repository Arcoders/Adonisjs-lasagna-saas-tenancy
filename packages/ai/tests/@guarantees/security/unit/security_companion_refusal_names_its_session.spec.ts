import { test } from '@japa/runner'
import {
  companionSessionKey,
  companionSourceHash,
} from '../../../../src/companion/companion_session.js'
import {
  COMPANION_TENANT,
  type CompanionHarness,
  attachContext,
  companionHarness,
  handoffContext,
  openCompanionSession,
  settleTurns,
} from '../../../helpers/companion_doubles.js'

/**
 * A refusal's audit row names the session the refusal was ABOUT.
 *
 * ROUND 1 LOCATION 116. An attach refused for owner mismatch was audited as belonging to no
 * session though the targeted session id was in hand, and the reason was structural rather than
 * an oversight at that line: the subject of a refusal was tracked in an ambient
 * `let sessionId` that the attach filled in after `#openOrResume` RETURNED, while every refusal
 * `#openOrResume` raises happens before it does. So the carrier was correct for one of the eight
 * attach refusal sites, the stream cap, and `sha256('')` for the other seven.
 *
 * The subject rides on the refusal now. That is the witness for mutant (c): restore the ambient
 * `let` and the first case here goes red.
 *
 * AND THE EMPTY HASH IS STILL THE RIGHT ANSWER SOMEWHERE, which is the second case. A handle
 * whose MAC did not verify names a session id that was not minted for this caller, so filing the
 * refusal against it would attribute it to a session the caller has no claim on, and the
 * attribution an auditor would then read is worse than no attribution at all. `{ kind: 'none' }`
 * is a named branch for exactly that, and the three sites that take it carry a written
 * justification past `check-ai-companion-refusals-are-choked.mjs`.
 */

/** Hand a stored session to somebody else, which is what a rotated MAC key looks like. */
function reassignStoredOwner(harness: CompanionHarness, sessionId: string): void {
  const key = companionSessionKey(COMPANION_TENANT.id, sessionId)
  const stored = JSON.parse(harness.redis.values.get(key)!) as Record<string, unknown>
  harness.redis.values.set(key, JSON.stringify({ ...stored, owner: 'somebody-elses-user-mac' }))
}

test.group('security: a companion refusal names the session it was about', () => {
  test('an owner-mismatch attach is audited against the session it targeted', async ({
    assert,
  }) => {
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    reassignStoredOwner(harness, opened.sessionId)
    const before = harness.audit.rows.length

    await harness.controller.attach(attachContext({ handle: opened.handle }).ctx)
    await settleTurns()

    const rows = harness.audit.rows.slice(before)
    assert.lengthOf(rows, 1)
    assert.deepInclude(rows[0]!, {
      outcome: 'failed_preflight',
      reason: 'companion_session_invalid',
    })
    assert.equal(
      rows[0]!.sessionHash,
      companionSourceHash(opened.sessionId),
      'the handle verified, so the id inside it is one this package minted and the record it ' +
        'names is the one an auditor wants on the row'
    )
    assert.notEqual(
      rows[0]!.sessionHash,
      companionSourceHash(''),
      'which is what it used to be, because the carrier was assigned further down the attach ' +
        'than this refusal is raised'
    )
  })

  test('a handle that did not verify is audited against no session, deliberately', async ({
    assert,
  }) => {
    const harness = companionHarness()
    const before = harness.audit.rows.length

    await harness.controller.attach(attachContext({ handle: 'ses-1.deadbeef' }).ctx)
    await settleTurns()

    const rows = harness.audit.rows.slice(before)
    assert.lengthOf(rows, 1)
    assert.equal(
      rows[0]!.sessionHash,
      companionSourceHash(''),
      'the MAC did not verify, so the id presented was not minted for this caller and filing ' +
        'the refusal against it would attribute it to a session they have no claim on'
    )
  })

  test('an expired resume is audited against the session that expired', async ({ assert }) => {
    // The sibling of the first case, and the one that shows the subject is not a special case
    // written for owner mismatch: the handle verified, the record is simply gone, and the row
    // still names which session died.
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    harness.redis.values.delete(companionSessionKey(COMPANION_TENANT.id, opened.sessionId))
    const before = harness.audit.rows.length

    await harness.controller.attach(attachContext({ handle: opened.handle }).ctx)
    await settleTurns()

    const rows = harness.audit.rows.slice(before)
    assert.lengthOf(rows, 1)
    assert.equal(rows[0]!.sessionHash, companionSourceHash(opened.sessionId))
  })

  test('a handoff refusal names the session the phone posted to', async ({ assert }) => {
    // The handoff side, where the subject and the request's own session agree. It is asserted
    // anyway, because the exit reads the subject FIRST and falls back to the request's session
    // only for a collaborator's exception: if the subject were dropped, this route would keep
    // working and the attach would silently go back to `sha256('')`.
    const harness = companionHarness()
    const opened = await openCompanionSession(harness)
    const before = harness.audit.rows.length

    const fake = handoffContext({
      token: 'aicp1.' + 'a'.repeat(64),
      sessionId: opened.sessionId,
      data: 'eA==',
    })
    await harness.controller.handoff(fake.ctx)
    await settleTurns()

    const rows = harness.audit.rows.slice(before).filter((row) => row.stage === 'handoff')
    assert.lengthOf(rows, 1)
    assert.equal(rows[0]!.sessionHash, companionSourceHash(opened.sessionId))
  })
})
