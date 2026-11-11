import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { walkTsFiles } from '../../helpers/walk_ts_files.js'
import { AI_GATE_ORDER } from '../../../src/gateway/gate_chain.js'

/**
 * The gate chain is the only chain: a fifth operation cannot be written by hand.
 *
 * The problem this closes is the one that made `gate_chain.ts` necessary. Three
 * operations each wrote out the same ordered sequence, none of them checked against
 * the others, and the fourth would have been written a fourth time from memory. The
 * order is the security (cost before the reservation, intent before the egress,
 * residency before a model is chosen), and a security ordering that lives in four
 * copies gets made differently in one of them.
 *
 * So the copy is made impossible rather than discouraged, the same way
 * `no_raw_outbound_fetch` makes a second HTTP path impossible in the kernel. The
 * detector is the sequence's own opening move: a module that resolves the tenant AND
 * runs the membership gate is starting the chain, and a module that starts the chain
 * finishes it through the composer or carries a written reason why not.
 *
 * The allowlist is the deliberate half. You can always opt out; you cannot do it by
 * accident, and the reason has to be a property of the design rather than "we did not
 * get to it".
 */

const AI_ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const SRC_ROOT = AI_ROOT + 'src'

/**
 * The two calls that open the chain. A module doing both is running the sequence.
 *
 * Declarations are not calls, so the module that DEFINES these is not an opener; the
 * negative lookbehind is what keeps `access_gate.ts` out of the result without
 * spending an allowlist entry on the detector's own noise.
 */
const RESOLVES_TENANT = /(?<!function\s)\bresolveRequestTenant\s*\(/
const RUNS_ACCESS_GATE = /(?<!function\s)\bauthorizeAiAccess\s*\(/
/** The composer, by name. A file that calls it is on the chain by construction. */
const RUNS_THE_CHAIN = /\brunAiGateChain\s*[<(]/

/**
 * Modules allowed to open the sequence without finishing it through the composer.
 * One entry per path, each with a reason a reviewer can act on. A stale entry (the
 * path is gone, or the file no longer opens the sequence) fails this spec, so an
 * excuse cannot outlive what it excuses.
 *
 * The audit read surface is deliberately absent: it runs a DIFFERENT gate
 * (`authorizeAuditRead`, default-deny with no acknowledge escape, because "may this
 * caller use AI" is not "may this caller read everyone's audit trail"), so it never
 * opens this chain and needs no exemption from it.
 */
const ALLOWLIST: ReadonlyArray<{ path: string; why: string }> = [
  {
    path: 'src/gateway/gate_chain.ts',
    why: 'IS the composer: it owns the two opening calls, and every other operation reaches them through it.',
  },
  {
    path: 'src/gateway/ai_chat_controller.ts',
    why: "Chat's gates are interleaved with the streaming spine rather than sequenced ahead of it: the reservation, the fragment gate, memory replay and the tool loop all live BETWEEN its gates. Migrating it would mean rewriting the spine and the chain at once, and a refactor you cannot test one half of at a time is a bet rather than a refactor. Chat's sequence is where the composer's order was read from, and the two are kept aligned by review. This is the one operation whose copy is deliberate, and it is the last one: a NEW operation has no such excuse.",
  },
  {
    path: 'src/gateway/ai_budget_controller.ts',
    why: 'Reads the tenant own budget position. A free, side-effect-free read: nothing to price, hold, replay or attribute, so the chain would be twelve stages of null around one query.',
  },
  {
    path: 'src/gateway/ai_feedback_controller.ts',
    why: 'Records that a person corrected a field. No model call, so nothing to route, price, hold, reserve, replay or attribute to an egress; the chain would be twelve stages of null around one insert. It is a WRITE rather than a read, which is the one thing that would normally argue for the rate-limit stage, but the write is bounded STRUCTURALLY instead: the handle must carry a valid MAC (so the caller made a real extraction), every path must be a declared leaf of that schema, and (tenant, nonce, path) is unique. The ceiling is therefore the tenant own extractions times their own declared fields, which no rate limit would tighten.',
  },
]

const ALLOWED = new Set(ALLOWLIST.map((entry) => entry.path))

/** Every module under src that opens the chain, by repo-relative path. */
function chainOpeners(): string[] {
  const openers: string[] = []
  for (const file of walkTsFiles(SRC_ROOT)) {
    const source = readFileSync(file, 'utf8')
    if (!RESOLVES_TENANT.test(source) || !RUNS_ACCESS_GATE.test(source)) continue
    openers.push(relative(AI_ROOT, file).replace(/\\/g, '/'))
  }
  return openers
}

test.group('Architectural: the gate chain is the only chain', () => {
  test('every operation that opens the chain finishes it through the composer', ({ assert }) => {
    const openers = chainOpeners()
    // Anti-inert: a walk that found nothing would pass the check below over an empty
    // set, and this spec would guard the thing it exists for by guarding nothing.
    assert.isAtLeast(
      openers.length,
      ALLOWLIST.length,
      'the walk should have found at least the allowlisted openers; did the detector stop matching?'
    )

    const violations = openers.filter((path) => {
      if (ALLOWED.has(path)) return false
      return !RUNS_THE_CHAIN.test(readFileSync(AI_ROOT + path, 'utf8'))
    })

    assert.deepEqual(
      violations,
      [],
      'These modules resolve the tenant and run the membership gate by hand without finishing ' +
        'through runAiGateChain, which means a second copy of the ordered gate sequence. Either ' +
        'declare the operation stages and let the composer run them, or add the file to the ' +
        `allowlist in this spec with a reason: ${violations.join(', ')}`
    )
  })

  test('at least one real operation runs on the composer', ({ assert }) => {
    // The other half of anti-inert. Everything above stays green if every operation
    // ends up allowlisted, which would leave the composer a module nobody calls.
    const onTheChain = [...walkTsFiles(SRC_ROOT)].filter((file) =>
      RUNS_THE_CHAIN.test(readFileSync(file, 'utf8'))
    )
    // The composer's own module plus the operations that declare stages on it.
    assert.isAtLeast(
      onTheChain.length,
      4,
      'the composer, and the operations that were migrated onto it, should all reference it'
    )
  })

  test('every allowlist entry names a real file that really opens the chain', ({ assert }) => {
    const openers = new Set(chainOpeners())
    const stale = ALLOWLIST.filter((entry) => !openers.has(entry.path)).map((entry) => entry.path)
    assert.deepEqual(
      stale,
      [],
      'These allowlist entries no longer describe anything: the file is gone, or it stopped ' +
        'opening the chain. A stale excuse hides the day a NEW file of the same name appears: ' +
        `${stale.join(', ')}`
    )
  })

  test('every allowlist entry carries a written reason', ({ assert }) => {
    for (const entry of ALLOWLIST) {
      assert.isAbove(
        entry.why.length,
        60,
        `the exemption of "${entry.path}" needs a reason a reviewer can act on, not a placeholder`
      )
    }
  })

  test('the published order is what an operation is held to', ({ assert }) => {
    // The link between this boundary and the order it protects. Without it the spec
    // would enforce "call the composer" while the composer's own sequence could be
    // reordered, which is the mistake it exists to prevent, one level up.
    assert.includeMembers(
      [...AI_GATE_ORDER],
      ['tenant', 'access', 'validate', 'residency', 'rateLimit', 'cost', 'intent', 'perform'],
      'the chain must still run the gates this boundary assumes it does'
    )
    assert.isBelow(
      AI_GATE_ORDER.indexOf('cost'),
      AI_GATE_ORDER.indexOf('perform'),
      'the call must be priced before it is made'
    )
    assert.isBelow(
      AI_GATE_ORDER.indexOf('intent'),
      AI_GATE_ORDER.indexOf('perform'),
      'no intent on disk, no egress'
    )
    assert.isBelow(
      AI_GATE_ORDER.indexOf('access'),
      AI_GATE_ORDER.indexOf('validate'),
      'a denied caller must not even have their body parsed'
    )
    assert.isBelow(
      AI_GATE_ORDER.indexOf('residency'),
      AI_GATE_ORDER.indexOf('rateLimit'),
      'a refused egress must not burn a rate-limit hit'
    )
  })
})
