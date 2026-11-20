import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import {
  AI_MAX_RESIDUAL_TTL_MS,
  AI_REVIEW_HOLD_TTL_MARGIN_MS,
  AI_REVIEW_HOLD_TTL_MS,
  TOOL_ACTION_LEDGER_TTL_MS,
  TOOL_CONFIRMATION_TTL_MS,
} from '../../../src/config/constants.js'
import { MAX_IDEMPOTENCY_TTL_MS } from '../../../src/config/validate_config.js'

/**
 * Everything a confirmation token points at has to outlive the token.
 *
 * A confirmation is a bearer capability with a fixed life, and two other things are
 * addressed by it: the ledger record that remembers it already fired, and the answer
 * held for it. If either dies first the control fails in a way nobody notices until a
 * person is standing in front of it — a late replay finds no record and fires an
 * effect twice, or an approval lands on an answer that has been reaped and the human
 * is told to start over.
 *
 * These are exactly the constraints that rot when somebody tunes one number, so they
 * are pinned here rather than trusted to the docblocks that state them. That is not a
 * hypothetical either: `TOOL_ACTION_LEDGER_TTL_MS` has claimed in writing since it was
 * introduced that "an architectural spec pins the relationship", and until this file
 * existed no such spec did. A promise with no mechanism behind it is the failure mode
 * this package keeps rediscovering; this is the mechanism.
 */
test.group('architectural: what a confirmation points at outlives the confirmation', () => {
  test('the action ledger record outlives the token that could re-present it', ({ assert }) => {
    assert.isAtLeast(
      TOOL_ACTION_LEDGER_TTL_MS,
      TOOL_CONFIRMATION_TTL_MS,
      'a replay arriving after the ledger forgot finds no record and fires the effect twice'
    )
  })

  test('the held answer outlives the token minted for it', ({ assert }) => {
    assert.isAtLeast(
      AI_REVIEW_HOLD_TTL_MS,
      TOOL_CONFIRMATION_TTL_MS,
      'an approval that lands after the hold expired burns the approval and the extraction'
    )
  })

  test('the hold keeps real slack, not bare parity', ({ assert }) => {
    // ANTI-INERT. `isAtLeast` above is satisfied by equality, and equality is only
    // safe by an accident of ordering (the write happens after the mint). Pin the
    // margin so a future edit that collapses it has to say so out loud.
    assert.isAbove(AI_REVIEW_HOLD_TTL_MS, TOOL_CONFIRMATION_TTL_MS)
    assert.isAbove(AI_REVIEW_HOLD_TTL_MARGIN_MS, 0)
  })

  test('the hold lifetime is DERIVED from the token lifetime, not written down beside it', ({
    assert,
  }) => {
    // The strongest form of the constraint: there are not two numbers to drift apart.
    // Replacing the derivation with a literal turns this red even if the literal
    // happens to be correct today, which is the point — it would be correct until the
    // next time somebody edits the token's TTL and not this one.
    assert.equal(AI_REVIEW_HOLD_TTL_MS, TOOL_CONFIRMATION_TTL_MS + AI_REVIEW_HOLD_TTL_MARGIN_MS)
  })
})

/**
 * The other direction, which the group above did not cover and which cost a finding.
 *
 * Everything up there says a lifetime must be LONG ENOUGH. Nothing said any of them
 * must be short enough, and the review hold quietly became the longest-lived thing the
 * package writes: 360 seconds, past the 300-second ceiling the config validator
 * refuses to let a host exceed and whose written purpose is bounding exactly this
 * window. A purge makes cached bytes unreachable; only a TTL reaps them. So the number
 * a DPO was given was smaller than the number the package actually kept, and the knob
 * they could turn did not reach the most content-dense entry of the lot.
 */
/**
 * Source lines with comments dropped, because both scans below match on a code pattern
 * and both of those patterns are things the file also TALKS about. Writing down why a
 * writer is exempt made the count of writers wrong, which is a fair warning about how
 * far a line-oriented scan can be trusted: it reads text, and a docblock is text.
 */
function codeLines(source: string): string[] {
  return source.split('\n').filter((line) => !/^\s*(\/\/|\/?\*)/.test(line))
}

test.group('architectural: nothing outlives the published retention bound', () => {
  // TWO of the four cases here used to be tautologies and are gone rather than
  // reworded. `AI_MAX_RESIDUAL_TTL_MS` is DEFINED as `AI_REVIEW_HOLD_TTL_MS`, so
  // `isAtLeast(bound, hold)` was `X >= X` and `equal(bound, hold)` was `X === X`:
  // neither could fail for any change to the package, and both survived raising the
  // hold's margin to an hour. A comparison between a constant and itself is not an
  // assertion, and leaving it in place named after the property it does not check is
  // worse than having nothing, because the docblock then cites it as the mechanism.
  //
  // What is left are the two facts that live in files which never meet, plus the
  // published number. The enforcement itself is not here at all — it is
  // `assertResidualBound`, driven through a real write in the durable-hold spec, which
  // is the only place a bound can actually be observed to bind.

  test('the host knob cannot be configured past the bound', ({ assert }) => {
    // `MAX_IDEMPOTENCY_TTL_MS` is the validator's ceiling on `ai.idempotencyTtlMs`, in
    // validate_config.ts; the bound is in constants.ts. Two independently written
    // numbers that have to stay in one order, which is the shape of thing this tier is
    // for. Reversing them means a host can configure retention past what the package
    // will let itself write, and the write would then throw at runtime.
    assert.isAtLeast(AI_MAX_RESIDUAL_TTL_MS, MAX_IDEMPOTENCY_TTL_MS)
  })

  test('the documented number is the one the code enforces', ({ assert }) => {
    // The bound only means something if it is the number published to operators.
    // docs/reference/configuration.md states six minutes; this pins the value that page
    // has to agree with, so raising the constant without revisiting the page fails here.
    assert.equal(AI_MAX_RESIDUAL_TTL_MS, 360_000)
  })

  test('the bound governs CONTENT, and the one longer-lived key carries none', ({ assert }) => {
    // The epoch key is written with a 24-hour lifetime, far past the bound, and it does
    // not go through `assertResidualBound`. That is deliberate and it is the reason the
    // bound is worded as it is: the epoch is a pointer, a random hex string that is the
    // purge seam itself, and reaping it early would make every pre-purge entry
    // reachable again — the exact opposite of what the bound exists for.
    //
    // So the property is not "no key lives longer" but "nothing that CARRIES REQUEST OR
    // RESPONSE BYTES lives longer", and this pins the one exemption by name so a second
    // long-lived key cannot quietly join it.
    const source = readFileSync(
      new URL('../../../src/async/idempotency.ts', import.meta.url),
      'utf8'
    )
    // The lifetime is the last argument of each write INTO the store, read per line rather
    // than by one regex, because `entryKey(scope, epoch)` sits inside the argument list
    // and any pattern that tries to span it silently matches nothing — which would make
    // this whole case pass by finding no writers at all.
    //
    // THE SUBJECT MOVED ON 2026-11-20 AND THIS CASE IS WHAT CAUGHT IT, which is the best
    // argument for the floor below being a floor rather than a filter. D9-I1 split the
    // write in two: a fail-open writer still reaches `set` and a fail-closed one reaches
    // `setShared`, selected out of a `Record<FailurePolicy, StoreWrite>`, so `#store.set(`
    // stopped appearing in `#writeEntry` at all and this scan found ZERO writers where it
    // reasons about two. A `lengthOf` is the only reason that was a red run instead of a
    // vacuous green one. The subject is now the three spellings a write can take, and the
    // `store.` prefix is what keeps a `data.set(` or a `map.set(` out.
    const lifetimes = codeLines(source)
      .filter((line) => /(?:#store|store)\.set(?:Shared)?\(/.test(line))
      .map((line) => line.slice(0, line.lastIndexOf(')')).split(',').at(-1)!.trim())

    // THREE NOW, AND THE EPOCH IS NOT ONE OF THEM, which is N2 landing. There were four: the
    // three arms of the writer `Record` and `bumpEpoch`'s own `setShared`, which wrote BESIDE the
    // single writer with an inline `Math.max(24 * 60 * 60 * 1000, this.#ttlMs * 10)`. That write
    // goes through `#writeEntry` with a `{kind: 'epoch'}` subject, so there is no fourth writer
    // and no inline duration: the epoch's lifetime is derived inside the writer from two named
    // constants, and the exemption from the published bound is a member of a union rather than a
    // call nobody made.
    assert.lengthOf(lifetimes, 3, 'the writers this case reasons about, so a new one is visible')
    assert.deepEqual(
      lifetimes.filter((ttl) => ttl !== 'ttlMs'),
      [],
      'a new writer with its own lifetime has to be considered against the published bound'
    )
    // And the epoch's exemption is now READABLE as a subject rather than as an absence: the one
    // arm that derives a duration instead of bounding one names the two constants it derives from.
    const derived = codeLines(source).filter((line) => line.includes('AI_IDEMPOTENCY_EPOCH_TTL_'))
    assert.isTrue(
      derived.some((line) => line.includes('FLOOR_MS')) &&
        derived.some((line) => line.includes('MULTIPLE')),
      'the epoch lifetime is derived from two named constants, not from an inline pair'
    )
    // AND THE BOUND ITSELF MOVED ONE FRAME UP, which this assertion is what notices. Three of
    // those four writers are arms of `#writerFor`, whose last argument is the PARAMETER
    // `ttlMs`, so reading them alone no longer shows a bounded value reaching the store: it
    // shows whatever the one caller passed. That caller is `#writeEntry`, it passes
    // `bounded`, and there is exactly one of it, which is what carries the property the three
    // arms used to carry each. Without this line the case above would have gone on reading as
    // proof of something it had stopped being able to see.
    // Matched on the NAME and not on the argument list, which the closing round of 2026-11-20
    // taught this line: the dispatch grew a second argument, the out-of-band refusal slot, and a
    // filter keyed on `#writerFor(policy)(` then found zero dispatches and failed over a repair.
    // That is the same class as pinning a spelling rather than a rule, in a case written to catch it.
    const dispatches = codeLines(source).filter((line) => line.includes('this.#writerFor('))
    assert.lengthOf(dispatches, 1, 'one dispatch, so one place decides what lifetime is written')
    assert.isTrue(
      dispatches[0]!.includes('bounded'),
      "and it passes the bounded lifetime rather than the caller's own number"
    )
    assert.isTrue(
      codeLines(source).some((line) => line.includes("EPOCH_KEY, epoch, { kind: 'epoch' }")),
      'and the exemption is the epoch pointer, named as a subject at the one write that has it'
    )
  })

  test('the bound has ONE call site, so no writer can be quietly excused from it', ({ assert }) => {
    // What this case is worth, and what the one above is not.
    //
    // Reading the last argument of `#store.set(` cannot see whether that argument was
    // bounded. It is spelled `ttlMs` whether or not an assertion produced it, so
    // deleting `assertResidualBound` from the best-effort writer — which is exactly
    // what happened, and where a caller was added afterwards — left this file green.
    // The scan measured the name of a variable, not the property the group is named
    // for.
    //
    // The property is now structural: there is one writer of a value into this
    // keyspace, it applies the bound itself, and the public writes are policy arguments
    // to it. So the assertion to make is that the call site count is ONE. Two means
    // somebody added a second write path, and the bound became a convention again.
    //
    // This has already caught one: the similarity index arrived as its own `#store.set`
    // with its own `assertResidualBound` beside it, which reads as careful and is the
    // precise shape of the regression above. It writes through the one writer now.
    const source = readFileSync(
      new URL('../../../src/async/idempotency.ts', import.meta.url),
      'utf8'
    )
    const calls = codeLines(source).filter(
      (line) => line.includes('assertResidualBound(') && !line.includes('function ')
    )

    assert.lengthOf(calls, 1, 'the bound belongs to the single entry writer, and to nothing else')
    // And it wraps the RESOLUTION, not a number the caller already reduced. A lifetime
    // may arrive as a deadline, and a deadline resolved outside this call would be
    // bounded before the resolution rather than after it — the bound would then be
    // measuring something the store never receives.
    // N2 MOVED WHAT IT WRAPS AND MADE THE STATEMENT STRONGER, which this line now pins. The
    // argument used to be a bare `lifetime` parameter, so the bound measured whatever any caller
    // passed; it is `subject.lifetime` now, and `subject` is a discriminated union whose other
    // member, the epoch, carries NO lifetime field at all. So the exemption that used to be a
    // second writer not calling this is a member of a union the compiler holds, and the bound is
    // applied to every subject that HAS a lifetime by construction rather than by remembering.
    assert.include(calls[0]!, 'assertResidualBound(resolveEntryLifetimeMs(subject.lifetime))')
    // And it is the value that reaches the store, not a second one computed beside it.
    // Read from `codeLines`, not the raw file: a docblock is free to quote this line,
    // and a scan that counts what the prose says is the defect this tier exists to stop.
    assert.isTrue(codeLines(source).some((line) => line.includes('payload, bounded)')))
  })
})
