import { test } from '@japa/runner'
import type {
  AuditLogDestination,
  AuditLogEntry,
} from '../../../src/audit/audit_log_destination_registry.js'
import type { AuditSinkRejection, AuditSinkReceipt } from '../../../src/audit/audit_sink_receipt.js'
import { AUDIT_SINK_REJECTIONS } from '../../../src/audit/audit_sink_receipt.js'

/**
 * WRM-06's compile-time half: a destination that does not answer cannot be written.
 *
 * EVERY CLAIM HERE IS A `@ts-expect-error`, which is the only form of this test that cannot rot. A
 * directive over a line that compiles is itself an error, so the day a type widens back, the build
 * fails on this file rather than passing over it. That is why the claims live in this tier and not
 * beside the behavioural spec: there is nothing to run, and the assertion is the typecheck.
 *
 * WHAT THE FIRST CLAIM IS AND WHY IT IS THE INVARIANT'S OWN MUTANT. WRM-06's first mutant is
 * "register a destination whose `write` returns `void`: compile error", and the carried signature was
 * `Promise<void> | void`, so before this wave that destination was the ONLY kind that existed. The
 * break is paid against zero consumers in this repository, which the fix order measured and which is
 * why the golden rather than a build is the reader that notices.
 */

/** A valid receipt, so the null arms below are about the thing under test and not about the fixture. */
const ACCEPTED: AuditSinkReceipt = {
  kind: 'accepted',
  through: { chain: { kind: 'platform' }, seq: '1', checksum: 'c'.repeat(64) },
  remote: { id: 'remote-1' },
}

test.group('WRM-06 the destination contract, at compile time', () => {
  test('a sink that answers nothing does not type-check, and one that answers does', ({
    assert,
  }) => {
    const writeOnly = {
      name: 'void-sink',
      // @ts-expect-error WRM-06: `write` returns a receipt, so `Promise<void>` is not assignable
      write: async (_entry: AuditLogEntry): Promise<void> => {},
    } satisfies AuditLogDestination

    const synchronousVoid = {
      name: 'sync-void-sink',
      // @ts-expect-error the carried signature admitted a bare `void`; this one does not
      write: (_entry: AuditLogEntry): void => {},
    } satisfies AuditLogDestination

    // The null arm, which is what keeps the two directives above from passing by breaking something
    // else: a sink that returns a receipt satisfies the contract with no directive at all.
    const answering = {
      name: 'answering-sink',
      write: async (_entry: AuditLogEntry) => ACCEPTED,
    } satisfies AuditLogDestination

    assert.equal(writeOnly.name, 'void-sink')
    assert.equal(synchronousVoid.name, 'sync-void-sink')
    assert.equal(answering.name, 'answering-sink')
  })

  test('a host Record over the rejection vocabulary is closed, and over the alias is not', ({
    assert,
  }) => {
    // Discipline rule 12's point, as a type rather than a sentence. The `Record` keyed on the ARRAY
    // refuses a missing arm; keyed on the exported alias it would too, because the alias is derived
    // from the array, which is the whole reason the array is published beside it. What the array
    // buys is that the key source is a VALUE a host can iterate, so the two can be held against each
    // other at runtime, which `audit_sink_receipt.spec.ts` does.
    const handling: Record<(typeof AUDIT_SINK_REJECTIONS)[number], string> = {
      'unreachable': 'retry',
      'refused-by-remote': 'alert',
      'unauthorized': 'alert',
      'malformed-receipt': 'alert',
    }

    // @ts-expect-error a member missing from the Record is a compile error, which is the mechanism
    const missingOne: Record<AuditSinkRejection, string> = {
      'unreachable': 'retry',
      'refused-by-remote': 'alert',
      'unauthorized': 'alert',
    }

    assert.lengthOf(Object.keys(handling), AUDIT_SINK_REJECTIONS.length)
    assert.lengthOf(Object.keys(missingOne), 3)
  })

  test('an accepted receipt cannot be built without the anchor a checkpoint reads', ({
    assert,
  }) => {
    // @ts-expect-error `through` is required on the one member that means the row is off the box
    const noAnchor: AuditSinkReceipt = { kind: 'accepted', remote: { id: 'remote-1' } }

    // THE DIRECTIVE SITS AGAINST THE PROPERTY AND NOT THE STATEMENT, which is the lesson
    // `active_tenant_scope_types.spec.ts` records in its own header and which this file paid for
    // again: `@ts-expect-error` suppresses the next LINE, so a directive above a multi-line literal
    // reports "unused" while the real error three lines down goes unsuppressed and red.
    const rejectionWithAnchor: AuditSinkReceipt = {
      kind: 'rejected',
      reason: 'unreachable',
      // @ts-expect-error a rejection cannot carry an anchor, so a caller holding a refusal has none
      through: ACCEPTED.kind === 'accepted' ? ACCEPTED.through : undefined,
    }

    assert.equal(noAnchor.kind, 'accepted')
    assert.equal(rejectionWithAnchor.kind, 'rejected')
  })
})
