import { test } from '@japa/runner'
import AiIdempotencyService, {
  deriveAiIdempotencyMacKey,
  operationMac,
  type AiIdempotencyScope,
  type AiOperationDescriptor,
} from '../../../../src/async/idempotency.js'
import {
  claimsSharedTier,
  clientScopeFor,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * D9-I3 (N3): the MAC preimage is injective, so no value of any segment can shift a segment
 * boundary and make two different scopes address one entry.
 *
 * THIS IS THE PRIMARY GUARD AND `check-ai-entrykey-no-joiner.mjs` IS THE SECONDARY, which the
 * invariant states in those words. The scan stays red for the one spelling the defect had; these
 * cases stay red for any future joiner, including one nobody has thought of, because they assert the
 * property rather than the implementation.
 *
 * WHY THE EXISTING SPEC IS NOT THIS SPEC. `security_idempotency_key_hmac_scoped.spec.ts` already
 * carries an anti-inert case that puts a newline in a scope segment, and it passes with the defect
 * present: it puts the newline in `headerKey`, the LAST segment, whose boundary was never ambiguous
 * because there is nothing after it to shift into. The collision needs a newline in a segment with a
 * neighbour, and the one that matters is `principal`, which is `String(...)` off the host's own
 * `resolvePrincipal` hook and is the segment this package does not own. That spec must not be
 * counted as coverage for this invariant, and this docblock is where that is written down.
 */

function service(): AiIdempotencyService {
  return new AiIdempotencyService({
    store: {
      async get() {
        return undefined
      },
      getShared: noSharedTier,
      setShared: noSharedWrite,
      hasSharedTier: claimsSharedTier,
      async set() {},
    },
    macKey: deriveAiIdempotencyMacKey('app-key-under-test'),
  })
}

const base: AiIdempotencyScope = clientScopeFor({
  tenantId: 'tenant-a',
  principal: 'user-1',
  sessionId: 'session-1',
  headerKey: 'retry-123',
})

/**
 * Every value that can shift a boundary under SOME joiner, not only under the one this rail removes.
 *
 * `\n` is the separator the shipped code used. `"`, `\\` and `[`/`]` are the ones a reader reaches
 * for when they replace that separator with JSON by hand rather than with `JSON.stringify`, and
 * `","` is the exact three characters that joins two elements in JSON output. `\0` is here because
 * this repository has a measured incident about it: a raw control byte makes `grep` call a file
 * binary and print no lines while a count still answers, so a verification pass can read green over
 * a file it never opened. The empty string is here because it is the shortest value that can be
 * absorbed by a neighbour.
 */
const HOSTILE = ['', 'a', '\n', '"', '\\', '\0', '","', '][', ':', 'null'] as const

test.group('D9-I3 the entry-key preimage is injective', () => {
  test('a newline in the principal cannot borrow the session segment', ({ assert }) => {
    // THE ONE-SENTENCE DEFECT. Under `${principal}\n${sessionId}` these two scopes produce the
    // identical preimage `...\norg7\nu42\nS\n...`, so one tenant's two principals address one
    // entry: the first reply this pair caches is replayed to the other. It needs the host's
    // `resolvePrincipal` to return a newline-bearing value, which is a hook this package does not
    // own and does not validate, and which the old docblock described as "a hash".
    const svc = service()
    const split = svc.entryKey({ ...base, principal: 'org7\nu42', sessionId: 'S' }, '0')
    const shifted = svc.entryKey({ ...base, principal: 'org7', sessionId: 'u42\nS' }, '0')
    assert.notEqual(split, shifted, 'a boundary a segment value can move is not a boundary')
  })

  test('no session is not an empty session', ({ assert }) => {
    // FOUND BY WRITING THIS SPEC rather than by the panel, and it is the same class one layer in:
    // the shipped preimage spelled the absent session `${scope.sessionId ?? ''}`, so `null` and `''`
    // were the same five bytes and a principal with no session shared an address with one carrying
    // an empty session id. The encoder keeps them apart because `null` and `""` are different JSON,
    // which is the difference between an absence and a value that this whole repository is named
    // after.
    const svc = service()
    assert.notEqual(
      svc.entryKey({ ...base, sessionId: null }, '0'),
      svc.entryKey({ ...base, sessionId: '' }, '0')
    )
  })

  test('pairwise over a hostile corpus: every distinct scope has a distinct key', ({ assert }) => {
    // The property, not the story. Each of the two adjacent segments a value can cross takes every
    // hostile value, `sessionId` additionally takes the absence, and all of the resulting scopes are
    // distinct by construction, so the keys must be too. Any joiner that lets one segment's value
    // reach into its neighbour collapses at least one pair and the count drops.
    const svc = service()
    const sessions: readonly (string | null)[] = [...HOSTILE, null]
    const keys = new Set<string>()
    let scopes = 0
    for (const principal of HOSTILE) {
      for (const sessionId of sessions) {
        scopes++
        keys.add(svc.entryKey({ ...base, principal, sessionId }, '0'))
      }
    }
    assert.equal(keys.size, scopes, `${scopes} distinct scopes must give ${scopes} distinct keys`)
  })

  test('pairwise over the operation MAC, whose canonical array is the same construct', ({
    assert,
  }) => {
    // `operationMac` already went through `JSON.stringify` before this rail, which is exactly why it
    // is the right thing to route `entryKey` onto rather than the other way round. This case is here
    // so the shared encoder cannot be replaced by a hand-rolled joiner on the OTHER side of the seam
    // without something going red: a nested message array is the segment with the most room, since
    // its own elements are joined too.
    const key = deriveAiIdempotencyMacKey('op-key-under-test')
    const macs = new Set<string>()
    let descriptors = 0
    for (const value of HOSTILE) {
      for (const where of ['model', 'content', 'task'] as const) {
        descriptors++
        macs.add(operationMac(key, descriptorWith(where, value)))
      }
      // The nested array split, the operation MAC's own version of the case above: one message
      // carrying both halves against two messages carrying one each.
      descriptors += 2
      macs.add(
        operationMac(key, {
          ...baseDescriptor,
          messages: [{ role: 'user', content: `a${value}b` }],
        })
      )
      macs.add(
        operationMac(key, {
          ...baseDescriptor,
          messages: [
            { role: 'user', content: 'a' },
            { role: 'user', content: `${value}b` },
          ],
        })
      )
    }
    assert.equal(macs.size, descriptors, 'every distinct descriptor must give a distinct MAC')
  })
})

const baseDescriptor: AiOperationDescriptor = {
  op: 'chat',
  model: 'm',
  maxTokens: 16,
  messages: [{ role: 'user', content: 'hello' }],
  retrieve: undefined,
  schema: undefined,
  images: [],
  task: undefined,
}

function descriptorWith(where: 'model' | 'content' | 'task', value: string): AiOperationDescriptor {
  if (where === 'model') return { ...baseDescriptor, model: value }
  if (where === 'task') return { ...baseDescriptor, task: value }
  return { ...baseDescriptor, messages: [{ role: 'user', content: value }] }
}
