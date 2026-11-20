import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'

/**
 * Source lines with comments dropped, copied from `ai_confirmation_lifetime_relations.spec.ts`
 * rather than shared, and the duplication is deliberate for the reason that file states about
 * itself: both scans match on a code pattern that the file they read also TALKS about. This one is
 * the sharper case, because this file's own header names `provider_unavailable` four times while
 * arguing why it is gone. Promoting it to a helper is work for whichever rail next needs a third
 * copy; two copies with the same four-line body are cheaper to read than an import nobody opens.
 */
function codeLines(source: string): string[] {
  return source.split('\n').filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
}

/**
 * EVERY AI CODE THIS MODULE CONSTRUCTS IS IN A WRITTEN LITERAL, WITH A REASON PER MEMBER.
 *
 * N2's second half, and the reason it is a spec rather than a type is that `AIErrorCode` is the
 * package's whole code space: nothing in TypeScript says WHICH of those codes the idempotency module
 * may name, so the module could reach for any of them and did.
 *
 * THE DEFECT, AND IT WAS CLOSED BY A CLOSING ROUND RATHER THAN BY THIS RAIL, which is worth knowing
 * before reading the list as an achievement. `bumpEpoch` constructed `provider_unavailable` when its
 * epoch read-back disagreed: a Redis fault reported under the name of the MODEL VENDOR. So an
 * operator chasing a failed erasure step was sent to the provider rail, `AiComplianceService`
 * recorded the step with a code from a vocabulary that has nothing to do with the store, and
 * `PROVIDER_HEALTH_CODES` contains that code, so the only reason no breaker behaviour moved is that
 * `providerHealthCode` is consulted on egress paths and `bumpEpoch` never runs through the circuit.
 * The round of 2026-11-20 rewrote that comparison for an unrelated reason and the code went with it.
 * What this file adds is that the SET is now a rule: a sixth code, or a return of the fifth under a
 * different spelling, is a red run rather than something a reader has to notice.
 *
 * `tool_action_unavailable` IS DECLARED AND NOT BLESSED, which is the one member that needs an
 * argument. It belongs to the tool-action rail, and it is in this module because
 * `remainingLifetimeMs` throws it: that function runs ONLY on the review-hold path, whose sole
 * production producer of a `{notAfter}` lifetime is the extract controller's 428 mint, so neither of
 * its throws is a store outage and neither reaches a caller that is not already holding a
 * confirmation. **That reason is a measurement, and a measurement with no mechanism goes stale**,
 * which is why `check-ai-notafter-single-producer` holds it: one deadline mint and one production
 * caller of the thrower, both in both directions. If either count moves, that guard goes red before
 * this reason becomes false.
 *
 * WHAT THIS CANNOT DO. It reads one file, so it constrains this module and nothing else, and a code
 * naming the wrong rail constructed anywhere else is out of its reach. That is an honest weak
 * mechanism in `00-foundation.md`'s words, and what it buys is that this file's failure vocabulary
 * stops being a habit, in the same shape `ai_operation_descriptor_total.spec.ts` already has.
 */

/**
 * The codes `async/idempotency.ts` may construct, each with the reason it is here.
 *
 * A member is admitted because a path in this module genuinely fails that way, and the reason is
 * what a reader checks when the set has to grow.
 */
const ADMITTED: Readonly<Record<string, string>> = {
  invalid_request:
    'the client supplied a malformed Idempotency-Key header: empty, oversized or not printable ' +
    'ASCII, which is a 400 about the request rather than about any rail',
  idempotency_key_reused:
    'the same key was presented for a different ask, which is a decision this module makes rather ' +
    'than a rail failing, and it must keep its own code all the way out',
  idempotency_store_unavailable:
    'the store rail: a read that could not answer, a fail-closed write the shared tier did not ' +
    'take, or a rotation that cannot be shown to have moved. Deliberately not merged with ' +
    'tool_action_unavailable so an operator chasing a dead Redis is not sent to the action ledger',
  held_answer_too_large:
    'the answer a gate parked exceeds the entry byte cap, which is a refusal about the VALUE and ' +
    'not about the store, so a caller must not retry it as an outage',
  tool_action_unavailable:
    'declared, not blessed: remainingLifetimeMs throws it, and that function runs only on the ' +
    'review-hold path whose sole production producer of a {notAfter} lifetime is the extract ' +
    "controller's 428 mint, so neither of its throws is a store outage. Held by " +
    'check-ai-notafter-single-producer in both directions',
}

const SOURCE = readFileSync(new URL('../../../src/async/idempotency.ts', import.meta.url), 'utf8')

/**
 * Every code the module constructs, read from code lines rather than from the raw file.
 *
 * Comments and docblocks are stripped first, which is not fussiness: this file's own header names
 * `provider_unavailable` four times while arguing why it is gone, and a scan over the raw text would
 * report the module as still constructing it. That is the exact shape of a guard reading its own
 * prose as its subject, which this repository has caught in a guard parser before.
 */
function constructedCodes(): string[] {
  const found = new Set<string>()
  for (const line of codeLines(SOURCE)) {
    for (const hit of line.matchAll(/new AIException\(\s*'([a-z_]+)'/g)) found.add(hit[1]!)
  }
  // A multi-line construction puts the code on the line after `new AIException(`, which the pattern
  // above cannot see. Read those by looking at what follows an opener with nothing after it.
  const lines = codeLines(SOURCE)
  for (const [index, line] of lines.entries()) {
    if (!/new AIException\(\s*$/.test(line)) continue
    const next = lines[index + 1] ?? ''
    const code = /^\s*'([a-z_]+)'/.exec(next)
    if (code !== null) found.add(code[1]!)
  }
  return [...found].sort()
}

test.group('architectural: the idempotency module has a closed code space', () => {
  test('EVERY CODE IT CONSTRUCTS IS ADMITTED BY NAME, with a reason', ({ assert }) => {
    const constructed = constructedCodes()

    // Anti-inert first, and it is not decoration: a regex that stopped matching would make this
    // whole file a green run over an empty set, which is the shape the mutant corpus calls a null
    // mutant wearing a mutant's name.
    assert.isAbove(
      constructed.length,
      3,
      'the scan found almost no constructions, so it is reading the file wrongly rather than ' +
        'reporting a module that stopped failing'
    )

    assert.deepEqual(
      constructed.filter((code) => !(code in ADMITTED)),
      [],
      'a code this module constructs and does not admit by name. Either the path belongs to ' +
        'another rail, which is the defect this file exists for, or it is genuinely this rail and ' +
        'the literal grows with a reason a reader can check'
    )
  })

  test('AND EVERY ADMITTED CODE IS ACTUALLY CONSTRUCTED, which is the direction that rots', ({
    assert,
  }) => {
    // Held both ways, because a literal that only forbids goes green the moment its subject leaves:
    // an admitted code no path produces is a reason nobody will re-read, and the next author takes
    // the list as evidence that each member was considered recently.
    const constructed = new Set(constructedCodes())
    assert.deepEqual(
      Object.keys(ADMITTED).filter((code) => !constructed.has(code)),
      [],
      'an admitted code nothing constructs. Delete it: the reason beside it describes a path that ' +
        'no longer exists'
    )
  })

  test('`provider_unavailable` IS GONE, which is the one member this rail removed', ({
    assert,
  }) => {
    // Pinned by name rather than left to the set above, because this is the defect and the set
    // would also be satisfied by somebody adding it to `ADMITTED` with a plausible sentence. The
    // code names the model vendor; the fault it was reporting was a Redis one.
    assert.notInclude(constructedCodes(), 'provider_unavailable')
    assert.notProperty(ADMITTED, 'provider_unavailable')
  })

  test('and `bumpEpoch` carries no numeric duration literal, which is where the pair used to live', ({
    assert,
  }) => {
    // N2's third clause. The epoch's lifetime was an inline `Math.max(24 * 60 * 60 * 1000,
    // this.#ttlMs * 10)` at this one site: a floor and a multiplier nobody could find, on the seam a
    // GDPR purge hangs off. Both are named constants now and the derivation moved into the writer.
    const lines = codeLines(SOURCE)
    const start = lines.findIndex((line) => line.includes('async bumpEpoch('))
    assert.isAbove(start, 0, 'bumpEpoch was not found, so this case is reading nothing')
    const end = lines.findIndex((line, i) => i > start && /^ {2}\S/.test(line))
    const body = lines.slice(start, end === -1 ? lines.length : end)

    for (const line of body) {
      assert.notMatch(
        line,
        /\b\d{3,}\b|\b\d+ \* \d+\b/,
        `bumpEpoch carries a numeric duration literal: ${line.trim()}`
      )
    }
  })
})
