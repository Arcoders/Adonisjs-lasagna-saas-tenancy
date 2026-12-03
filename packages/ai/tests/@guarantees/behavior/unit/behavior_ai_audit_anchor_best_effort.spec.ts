import { storedPrincipalMac } from '../../../../src/audit/audit_seam.js'
import { test } from '@japa/runner'
import AiAuditWriter, {
  type AuditAnchorDestination,
  type AuditAnchorRegistry,
} from '../../../../src/audit/ai_audit_writer.js'
import type { AuditLogEntry } from '@adonisjs-lasagna/sol/audit'
import { fakeAuditEnv, sampleAuditRow } from '../../../helpers/fake_audit_db.js'

import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'
import { completedValue, fakeExtensionRun } from '../../../helpers/extension_run.js'

/**
 * A runExtension double that just runs the body (no real timeout, for unit speed).
 *
 * It takes a run and unwraps a result now, because wave 6 moved the seam: the body receives an
 * `ExtensionRun` and returns `run.complete(value)`. The brand is why the fake run comes from a
 * helper rather than a literal here; `tests/helpers/extension_run.ts` carries the reason.
 */
const runNow: RunExtension = async (fn) =>
  completedValue(await fn(fakeExtensionRun(new AbortController().signal)))

function registryOf(...destinations: AuditAnchorDestination[]): AuditAnchorRegistry {
  return { list: () => destinations }
}

test.group('behavior: AI audit anchoring is best-effort', () => {
  test('a throwing destination is isolated; the canonical append still resolves', async ({
    assert,
  }) => {
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () =>
        registryOf({
          name: 'siem',
          write() {
            throw new Error('siem down')
          },
        }),
      runExtension: runNow,
    })
    const entry = await writer.append(sampleAuditRow())
    assert.equal(entry.seq, 1)
    assert.lengthOf(env.inserts, 1)
  })

  test('a working destination receives the mapped non-PII kernel AuditLogEntry', async ({
    assert,
  }) => {
    const received: AuditLogEntry[] = []
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () =>
        registryOf({
          name: 'siem',
          async write(entry) {
            received.push(entry)
            // WRM-06: a destination ANSWERS now. The receipt is what the kernel's contract requires
            // and what this package's fan-out reads to decide whether the row is off the box, so a
            // fake that returned nothing would no longer be a healthy destination.
            return {
              kind: 'accepted' as const,
              through: { chain: { kind: 'platform' as const }, seq: '1', checksum: 'c'.repeat(64) },
              remote: { id: 'remote-1' },
            }
          },
        }),
      runExtension: runNow,
    })
    await writer.append(sampleAuditRow({ principalHash: storedPrincipalMac('a'.repeat(64)) }))
    assert.lengthOf(received, 1)
    assert.equal(received[0]!.action, 'ai:chat')
    // The AI satellite's own rows anchor as the first-class 'ai' actor,
    // not 'system', so "the assistant did this" stays queryable in the SIEM.
    assert.equal(received[0]!.actorType, 'ai')
    assert.equal(received[0]!.actorId, 'a'.repeat(64))
    assert.isNull(received[0]!.ipAddress)
    assert.equal((received[0]!.metadata as Record<string, unknown>).op, 'chat')
    assert.exists((received[0]!.metadata as Record<string, unknown>).checksum)
    assert.notInclude(JSON.stringify(received[0]), 'user-')
  })

  test('no destinations registered means no fan-out (the default path is free)', async ({
    assert,
  }) => {
    let ran = 0
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () => registryOf(),
      runExtension: async (fn) => {
        ran += 1
        return completedValue(await fn(fakeExtensionRun(new AbortController().signal)))
      },
    })
    await writer.append(sampleAuditRow())
    assert.equal(ran, 0)
  })

  test('a resolution failure never fails the request', async ({ assert }) => {
    const env = fakeAuditEnv()
    const writer = new AiAuditWriter({
      ...env.deps,
      getDestinations: async () => {
        throw new Error('container down')
      },
      runExtension: runNow,
    })
    const entry = await writer.append(sampleAuditRow())
    assert.equal(entry.seq, 1)
  })
})
