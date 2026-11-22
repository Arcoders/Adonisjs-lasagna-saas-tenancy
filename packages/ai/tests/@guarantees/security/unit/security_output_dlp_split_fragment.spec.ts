import { test } from '@japa/runner'
import {
  applyPayload,
  measure,
  type FragmentGate,
} from '../../../../src/stream/fragment_pipeline.js'
import {
  boundedFragmentGate,
  composeOutputGate,
  type RedactionStats,
} from '../../../../src/extraction/output_gate.js'
import { createDlpStats, type DlpStats } from '../../../../src/extraction/output_dlp.js'
import type { OutputWindowStats } from '../../../../src/stream/output_window.js'
import type { AIOutputDlpConfig, RedactOutput } from '../../../../src/config/define_config.js'
import type { StreamFragment } from '../../../../src/config/ai_provider_contract.js'
import { AI_DLP_MASK } from '../../../../src/config/constants.js'

/**
 * The flagship of the output-inspection wave, written red-first: a card number
 * split across two SSE fragments passed every gate this package had, because the
 * gate ran per fragment and neither half is a card. The sliding window is what
 * closes it.
 *
 * These are pure-function proofs over the composed gate, so the seam is pinned
 * cheaply. The same property end to end (a provider producing the two fragments,
 * the real spine, real SSE frames on a sink, the idempotency cache and memory
 * seeing the same bytes) is next door in
 * `behavior/unit/behavior_output_redaction_flow.spec.ts`, which drives the whole
 * chain with only the Redis backends doubled.
 */

const ctx = {} as any
const tenant = { id: 'tenant-1' } as any
const frag = (data: string, tokens = 1): StreamFragment => ({ data, tokens })

interface Harness {
  gate: (fragment: StreamFragment) => StreamFragment | null
  dlp: DlpStats
  window: OutputWindowStats
  redaction: RedactionStats
}

function harness(
  dlpConfig: AIOutputDlpConfig | undefined,
  redactOutput?: RedactOutput | undefined
): Harness {
  const dlp = createDlpStats()
  const window: OutputWindowStats = { diverged: false }
  const redaction: RedactionStats = { redactions: 0 }
  return {
    gate: through(
      composeOutputGate({
        bound: boundedFragmentGate,
        ctx,
        tenant,
        dlp: dlpConfig,
        redactOutput,
        redactionStats: redaction,
        windowStats: window,
        dlpStats: dlp,
      })
    ),
    dlp,
    window,
    redaction,
  }
}

/**
 * Drive the measured gate with a fragment, exactly as `FragmentPipeline.admit` does.
 *
 * X1 gave the gate a `MeasuredFragment`, so the bound and the DLP window read the
 * PAYLOAD rather than `data`: a `tool_call` frame carries `data: ''` and its payload in
 * `toolCall.arguments`, which on the extract path is the answer, so every detector on
 * that path was inspecting the empty string. These two lines are the pipeline's own, so
 * the harness drives the gate down the path a real fragment takes.
 */
function through(measuredGate: FragmentGate): (fragment: StreamFragment) => StreamFragment | null {
  return (fragment) => {
    const out = measuredGate(measure(fragment))
    return out === null ? null : applyPayload(out)
  }
}

/** Feed fragments in order; returns what each one emitted (null = the stream aborted there). */
function drive(h: Harness, fragments: readonly string[]): Array<string | null> {
  const out: Array<string | null> = []
  for (const text of fragments) {
    const result = h.gate(frag(text))
    out.push(result === null ? null : result.data)
    if (result === null) break
  }
  return out
}

test.group('security: the split-fragment evasion the window closes', () => {
  test('a PAN split across two fragments passed the per-fragment gate', ({ assert }) => {
    // The regression, stated as a fact about the OLD shape rather than as a
    // historical note: with no window, each fragment is inspected alone and
    // neither '4111 1111 ' nor '1111 1111' is a card number.
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'block', overlapChars: 0 })
    const emitted = drive(h, ['4111 1111 ', '1111 1111'])
    assert.deepEqual(emitted, ['4111 1111 ', '1111 1111'], 'no overlap means no cross-seam view')
    assert.equal(h.dlp.matches.size, 0, 'and therefore nothing detected')
  })

  test('the same PAN split the same way is blocked once the window carries the seam', ({
    assert,
  }) => {
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'block' })
    const emitted = drive(h, ['4111 1111 ', '1111 1111'])
    assert.equal(emitted[0], '4111 1111 ', 'the first half is not yet a card, so it goes out')
    assert.isNull(emitted[1], 'the second half completes the card and aborts the stream')
    assert.isTrue(h.dlp.blocked)
    assert.equal(h.dlp.matches.get('pan-luhn'), 1)
  })

  test('a PEM header split at the seam is blocked', ({ assert }) => {
    const h = harness({ detectors: ['private-key-block'], onMatch: 'block' })
    const emitted = drive(h, ['-----BEGIN RSA ', 'PRIVATE KEY-----\nMIIE'])
    assert.equal(emitted[0], '-----BEGIN RSA ')
    assert.isNull(emitted[1])
    assert.equal(h.dlp.matches.get('private-key-block'), 1)
  })

  test('a JWT split at the seam is blocked', ({ assert }) => {
    // {"alg":"HS256","typ":"JWT"} . {"sub":"1234567890"} . <sig>
    const jwt =
      'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJzdWIiOiIxMjM0NTY3ODkwIn0.dBjftJeZ4CVPmB92K27uhbUJU1p1r_wW1gFWFOEjXk'
    const h = harness({ detectors: ['jwt'], onMatch: 'block' })
    const split = Math.floor(jwt.length / 2)
    const emitted = drive(h, [jwt.slice(0, split), jwt.slice(split)])
    assert.equal(emitted[0], jwt.slice(0, split), 'half a token is not a token')
    assert.isNull(emitted[1])
    assert.equal(h.dlp.matches.get('jwt'), 1)
  })

  test('a pattern spread wider than the overlap still evades, and the spec says so', ({
    assert,
  }) => {
    // The honesty bound, pinned rather than written in a doc nobody reads. The
    // window bounds split-evasion AT overlapChars; it does not abolish it.
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'block', overlapChars: 4 })
    const emitted = drive(h, ['4111 1111 ', '1111 1111'])
    assert.deepEqual(emitted, ['4111 1111 ', '1111 1111'])
    assert.equal(h.dlp.matches.size, 0, 'four characters of carry cannot see a 19-character span')
  })
})

test.group('security: output DLP actions', () => {
  test('block: the stream aborts and nothing further is emitted', ({ assert }) => {
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'block' })
    assert.isNull(h.gate(frag('pay with 4111111111111111 today')))
    assert.isTrue(h.dlp.blocked)
  })

  test('mask: the match is replaced in place and the rest of the fragment survives', ({
    assert,
  }) => {
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'mask' })
    const out = h.gate(frag('pay with 4111111111111111 today'))
    assert.isNotNull(out)
    assert.equal(out!.data, `pay with ${AI_DLP_MASK} today`)
    assert.equal(out!.tokens, 1, 'masking does not refund the tokens the provider generated')
    assert.isFalse(h.dlp.blocked)
  })

  test('observe: the bytes go out unchanged and the counter still moves', ({ assert }) => {
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'observe' })
    const out = h.gate(frag('pay with 4111111111111111 today'))
    assert.isNotNull(out)
    assert.equal(out!.data, 'pay with 4111111111111111 today', 'observe enforces nothing')
    assert.equal(h.dlp.matches.get('pan-luhn'), 1, 'but it is the rollout mode, so it counts')
    assert.isFalse(h.dlp.blocked)
  })

  test('block is the default when onMatch is unset', ({ assert }) => {
    const h = harness({ detectors: ['pan-luhn'] })
    assert.isNull(h.gate(frag('4111111111111111')))
  })

  test('observe does not re-count a match it already saw through the overlap', ({ assert }) => {
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'observe' })
    drive(h, ['card 4111111111111111 ', 'and then some more text'])
    assert.equal(
      h.dlp.matches.get('pan-luhn'),
      1,
      'a match wholly inside the already-emitted overlap is not a new match'
    )
  })

  test('a cross-seam match under mask aborts rather than emit half a redaction', ({ assert }) => {
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'mask' })
    const emitted = drive(h, ['4111 1111 ', '1111 1111'])
    assert.equal(emitted[0], '4111 1111 ')
    assert.isNull(emitted[1], 'the leading half is already on the wire and cannot be un-sent')
    assert.isTrue(h.window.diverged, 'and the divergence guard is what says why')
  })
})

test.group('security: the window around the host redactOutput hook', () => {
  test('the hook receives the overlap in front of the new fragment', ({ assert }) => {
    const seen: string[] = []
    const h = harness(undefined, (_c, _t, chunk) => {
      seen.push(chunk)
      return chunk
    })
    drive(h, ['hello ', 'world'])
    assert.deepEqual(seen, ['hello ', 'hello world'], 'the hook can see across the seam now')
  })

  test('a hook rewriting already-emitted bytes aborts the stream', ({ assert }) => {
    // A hook written against the OLD contract, where `chunk` was always a fresh
    // fragment and treating it positionally was safe. Under the window it rewrites
    // the overlap on every call, so the second fragment is where it is caught.
    const h = harness(undefined, (_c, _t, chunk) => chunk.slice(1))
    const emitted = drive(h, ['hello ', 'world'])
    assert.equal(emitted[0], 'ello ')
    assert.isNull(emitted[1], 'the overlap it rewrote is already on the wire')
    assert.isTrue(h.window.diverged)
  })

  test('a hook that only ever transforms in place is unaffected by the window', ({ assert }) => {
    // The other half of the migration story: case-folding, masking and any other
    // per-character rewrite is idempotent over its own output, so it passes.
    const h = harness(undefined, (_c, _t, chunk) => chunk.toUpperCase())
    assert.deepEqual(drive(h, ['hello ', 'world']), ['HELLO ', 'WORLD'])
    assert.isFalse(h.window.diverged)
  })

  test('an idempotent hook never reaches the divergence edge', ({ assert }) => {
    // What any real redactor does: leave already-masked text alone.
    const h = harness(undefined, (_c, _t, chunk) => chunk.replace(/SECRET/g, '[x]'))
    const emitted = drive(h, ['a SECRET here ', 'and a SECRET there'])
    assert.deepEqual(emitted, ['a [x] here ', 'and a [x] there'])
    assert.isFalse(h.window.diverged)
    assert.equal(h.redaction.redactions, 2)
  })

  test('detectors run before the host hook, so the hook sees the masked text', ({ assert }) => {
    const seen: string[] = []
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'mask' }, (_c, _t, chunk) => {
      seen.push(chunk)
      return chunk
    })
    h.gate(frag('card 4111111111111111'))
    assert.deepEqual(seen, [`card ${AI_DLP_MASK}`])
  })

  test('a blocking detector aborts before the host hook is consulted at all', ({ assert }) => {
    let called = false
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'block' }, (_c, _t, chunk) => {
      called = true
      return chunk
    })
    assert.isNull(h.gate(frag('card 4111111111111111')))
    assert.isFalse(called, 'no bytes ship, so there is nothing for the host to redact')
  })
})

test.group('security: the window is bounded state', () => {
  test('the retained tail never exceeds overlapChars across 10k fragments', ({ assert }) => {
    const seen: number[] = []
    const h = harness(undefined, (_c, _t, chunk) => {
      seen.push(chunk.length)
      return chunk
    })
    const fragment = 'x'.repeat(64)
    for (let i = 0; i < 10_000; i += 1) h.gate(frag(fragment))
    const widest = Math.max(...seen)
    assert.equal(
      widest,
      256 + 64,
      'the inspected window is the default 256-character carry plus one fragment, forever'
    )
    assert.equal(seen.length, 10_000, 'and every fragment was inspected')
  })

  test('overlapChars: 0 keeps no state at all', ({ assert }) => {
    const seen: number[] = []
    const h = harness({ detectors: [], overlapChars: 0 }, (_c, _t, chunk) => {
      seen.push(chunk.length)
      return chunk
    })
    for (let i = 0; i < 100; i += 1) h.gate(frag('x'.repeat(32)))
    assert.deepEqual([...new Set(seen)], [32])
  })
})

test.group('security: the gate with nothing configured', () => {
  test('no detectors and no hook is the bare bound, by reference', ({ assert }) => {
    const h = harness(undefined, undefined)
    const f = frag('anything at all')
    assert.strictEqual(h.gate(f), f, 'the same fragment object passes through untouched')
  })

  test('an empty detector list is still the bare bound when no hook is wired', ({ assert }) => {
    const h = harness({ detectors: [] }, undefined)
    const f = frag('anything at all')
    assert.strictEqual(h.gate(f), f)
  })

  test('the mandatory bound still applies first, over a configured detector', ({ assert }) => {
    const h = harness({ detectors: ['pan-luhn'], onMatch: 'observe' })
    assert.isNull(h.gate(frag('x'.repeat(16_385))))
    assert.equal(h.dlp.matches.size, 0, 'an over-bound chunk never reaches an inspector')
  })

  test('the mandatory bound applies LAST, over an inspector that expands the chunk', ({
    assert,
  }) => {
    const h = harness(undefined, () => 'y'.repeat(16_385))
    assert.isNull(h.gate(frag('small')), 'an expanding hook cannot bypass the byte cap')
  })
})
