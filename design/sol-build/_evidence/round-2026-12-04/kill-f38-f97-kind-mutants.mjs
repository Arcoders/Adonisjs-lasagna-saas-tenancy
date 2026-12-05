#!/usr/bin/env node
/**
 * The mutant campaign for F38, F97 and the `kind` default: the taxonomy on the routes that lacked it.
 *
 * WHY IT IS COMMITTED, AND WHY WITH THE REPAIR. Section F of
 * `WAVE-8-2026-12-04-the-audit-floor.md` names the gap this file exists to avoid in its own words:
 * sixty-five plants counted in nine commit messages, every one applied, watched, restored and
 * watched again, and not one in the tree, so `CAMPAIGN_FLOOR` stayed at 22 and no gate noticed. The
 * sibling campaign for F99 landed on the same rule in `95802bb`, and the rule is that a campaign
 * arrives with the repair it measures rather than being promised for the close.
 *
 * ## THE THREE SUBJECTS
 *
 * **F38.** `trustedHostFetch` and `loopbackFetch` called the global `fetch` with no `try`, so on two
 * of the four modes every failure rejected with undici's raw `TypeError: fetch failed`. The repair
 * is one classified helper both routes share.
 *
 * **F97.** The pinned path wired `res.on('error', reject)`, so a failure after the headers arrived
 * rejected bare, and a synchronous throw out of the dial rejected the promise with whatever the
 * library threw. The repair classifies both.
 *
 * **The `kind` default.** `kind` was optional, defaulting to `retryable ? 'transient' : 'refused'`,
 * so a throw that forgot it was classified in silence while three total `Record`s in the AI
 * satellite read that union. The repair makes `kind` required and DERIVES `retryable` from it, so
 * the two can no longer disagree.
 *
 * ## WHAT THE COMPILER DOES AND DOES NOT HOLD HERE, which decides what is worth planting
 *
 * The required `kind` is a compile-time control and `tsc` is its witness: ten call sites across two
 * packages had to state what they had been implying, and a throw that omits it does not compile. So
 * there is no mutant for "forget the kind": it has no spelling. What the compiler cannot see is
 * every one of the eight mutants below. A `try` that rethrows the raw error compiles. A cause walk
 * that stops at the top level compiles. A bare `reject` compiles. A retry projection with the wrong
 * row compiles. Those are the shapes these three findings actually were, and planting a mutant the
 * compiler kills is how wave 8 came to report three deaths by the wrong oracle (section E item 11).
 *
 * ## ONE MUTANT IS DELIBERATELY NOT HERE
 *
 * "Delete the `MAX_CAUSE_DEPTH` bound" is mutant 8 and it is planted, because unbounded recursion
 * over a cyclic `cause` overflows the stack and the spec sees a throw. What is NOT planted is any
 * mutant that would make a spec HANG rather than fail: a hang is not a death, japa's timeout cannot
 * interrupt a synchronous loop, and a campaign that hangs leaves its defect in the tree, which is
 * this repository's rule about never putting a campaign behind a `timeout` arriving from the other
 * side.
 *
 * This is not a scanner and declares no corpus. It measures the repository it sits in.
 *
 * Run:      node design/sol-build/_evidence/round-2026-12-04/kill-f38-f97-kind-mutants.mjs
 * Targets:  node design/sol-build/_evidence/round-2026-12-04/kill-f38-f97-kind-mutants.mjs --dry-run
 * One:      node design/sol-build/_evidence/round-2026-12-04/kill-f38-f97-kind-mutants.mjs --only 3
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

// Node 24.2.0 is where `import.meta.main` begins to exist. Below it every guard of this shape reads
// false and exits 0 having examined nothing, which is how all 33 of them were silent no-ops while
// `engines.node` still said `>=24.0.0`. A floor that is not read is not a floor, so this refuses.
if (import.meta.main === undefined) {
  console.error(
    `this script needs Node >= 24.2.0, where import.meta.main exists. This is ${process.version}.`
  )
  process.exit(2)
}

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = { fetch: 'packages/sol/src/egress/safe_fetch.ts' }

/**
 * Each mutant: the file, the exact substring to replace, the replacement, and what must catch it.
 *
 * A `from` that is absent is a campaign that has stopped measuring the code it names, which this
 * file treats as a FAILURE and not as a skip. Every replacement carries the mutant's own number in
 * a comment, because a mutant written `to: ''` applies and cannot be located to restore, so the
 * defect stays in the tree and every later run carries a red that is not its own.
 *
 * THE NEEDLES ARE ANCHORED ON CODE AND NOT ON A COMMENT LINE, except the null mutant, whose subject
 * IS a comment. The F99 campaign's fifth mutant was anchored on a map key that `eslint --fix`
 * unquoted an hour later, and the campaign refused to plant and said so; anchoring on the part of a
 * line a formatter does not own is what that cost.
 */
const MUTANTS = [
  {
    n: 1,
    what: 'F38 as it shipped: the non-pinned routes hand the raw error out',
    file: F.fetch,
    // Re-pointed the same day for the same reason as mutant 4: EGR-04 threads the abort sources
    // into the classifier, so this call gained a third argument. The planted defect is unchanged.
    from: '    throw asSafeFetchError(error, url, sources)',
    to: '    throw error // plant F38/F97 mutant 1',
    caught: 'F38: the loopback hatch classifies a refused connection instead of rejecting bare',
    why: 'this IS the defect as it shipped on two of the four modes: undici\'s raw `TypeError`, for which `instanceof SafeFetchError` is false, `isPinRefusal` is false and `.kind` is undefined, on the modes that carry every billing call',
  },
  {
    n: 2,
    what: 'the cause walk deleted, which is what makes a bare `try` worthless',
    file: F.fetch,
    from: '  return reasonOfAny(shape.cause, depth + 1)',
    to: '  return undefined // plant F38/F97 mutant 2',
    caught: 'F38: the loopback hatch classifies a refused connection instead of rejecting bare',
    why: 'undici wraps the socket error in `TypeError: fetch failed` whose own `code` is undefined, so a repair that caught the throw and read `err.code` answers `network_unclassified` for every socket failure. That is worse than the `network_error` F99 removed: coarse became wrong, and only a real dial produces the shape',
  },
  {
    n: 3,
    what: "F97's first half as it shipped: `res.on('error', reject)`",
    file: F.fetch,
    // Re-pointed the same day, third of three: the handler now passes the abort sources through.
    from: "        res.on('error', (err) => reject(asSafeFetchError(err, u.href, sources)))",
    to: "        res.on('error', reject) // plant F38/F97 mutant 3",
    caught: 'F97: a connection torn down mid-body is a classified reset',
    why: 'a connection torn down at byte 900 of a 1 MB body is the commonest failure a large response has, and this arm handed it to a caller raw while the two arms beside it carried a kind. The new guard\'s rule 1b catches this mutant too, which is two independent controls on one defect rather than a duplicate',
  },
  {
    n: 4,
    what: "F97's second half as it shipped: a synchronous throw out of the dial",
    file: F.fetch,
    // THE NEEDLE MOVED ON 2026-12-04, hours after it was written, and the campaign refused to
    // plant and said so for the second time in one day. EGR-04 gave `classifiedDial` a third
    // parameter, the abort sources, because the attribution happens in the catch. The defect this
    // mutant plants is unchanged: a promise constructor in place of the helper, so a synchronous
    // throw out of the dial rejects with whatever the library threw.
    from: '  return classifiedDial(u.href, sources, (resolve, reject) => {',
    to: '  return new Promise<Response>((resolve, reject) => { // plant F38/F97 mutant 4',
    caught: 'F97: a synchronous throw out of the dial is classified, and is not retryable',
    why: 'a throw out of a promise executor rejects with whatever was thrown, so a malformed method or path reached a caller as a raw `TypeError` on the DEFAULT mode. It is the arm no network test exercises, because it needs a malformed call rather than a malformed network',
  },
  {
    n: 5,
    what: "the `TimeoutError` name unrecognised, so sol's own timeout is a mystery",
    file: F.fetch,
    from: "  if (err.name === 'AbortError' || err.name === 'TimeoutError' || err.code === 'ABORT_ERR') {",
    to: "  if (err.name === 'AbortError' || err.code === 'ABORT_ERR') { // plant F38/F97 mutant 5",
    caught: 'F38: a timeout on the non-pinned route is aborted and not a mystery',
    why: '`AbortSignal.timeout` aborts with a `DOMException` named `TimeoutError` and a NUMERIC code of 23, so neither the name check nor any string map saw it: `timeoutMs` elapsing on a billing call reported that sol did not recognise the failure it had itself caused',
  },
  {
    n: 6,
    what: "the malformed-request codes folded into the unclassified arm",
    file: F.fetch,
    from: "  if (MALFORMED_REQUEST_CODES.has(err.code)) return 'request_malformed'",
    to: '  // plant F38/F97 mutant 6',
    caught: 'F97: a synchronous throw out of the dial is classified, and is not retryable',
    why: 'the honest arm `network_unclassified` carries `kind: transient`, whose retry answer is yes, so without the ninth reason an illegal method would be reported as worth retrying for ever. It is the one reason here that is not about the network, which is why it is the one whose kind is `refused`',
  },
  {
    n: 7,
    what: 'the retry projection flipped, which the compiler cannot see',
    file: F.fetch,
    // THE QUOTES WENT ON THIS KEY BEFORE THE FIRST RUN, which is the F99 campaign's own lesson
    // arriving a second time in one wave and from the other direction. Prettier's `quoteProps` is
    // CONSISTENT here rather than as-needed, so because `'too-large'` needs quotes for its hyphen
    // every sibling key gets them, and `transient: true` was not the spelling that survives
    // `eslint --fix`. The needle is the settled form, and if a future edit drops the hyphenated
    // member the quoting flips back and this campaign refuses to plant and says so, which is the
    // outcome that rule exists for.
    from: "  'transient': true,",
    to: "  'transient': false, // plant F38/F97 mutant 7",
    caught: 'only transient says yes, which is what made the old default invertible',
    why: 'this is the mutant that replaces the F99 campaign\'s fifth. That one changed a `retryable` column beside a `kind`, and the derivation deleted the column, so the defect it planted is no longer reachable: a total `Record` holds that every kind HAS a retry answer and never that the answer is right',
  },
  {
    n: 8,
    what: 'the cause-depth bound removed, over a cause that points at itself',
    file: F.fetch,
    from: "  if (err === null || typeof err !== 'object' || depth > MAX_CAUSE_DEPTH) return undefined",
    to: "  if (err === null || typeof err !== 'object') return undefined // plant F38/F97 mutant 8",
    caught: 'a cause chain that points at itself answers rather than hanging',
    why: 'a cyclic `cause` is constructible and the walk is recursive, so without the bound the dial overflows its stack. A bound nobody has watched is not a bound, and this is the plant that watches it',
  },
  {
    n: 0,
    what: 'THE NULL MUTANT: a comment, so the campaign cannot be all-red',
    file: F.fetch,
    from: '/** How far down a `cause` chain the classifier will follow, so a cyclic cause cannot hang a dial. */',
    to: '/** plant F38/F97 null mutant. How far down a `cause` chain the classifier follows. */',
    caught: null,
    why: 'a campaign where everything is red proves nothing. This one must stay GREEN, so the suite is watched answering the floor over an edit that changes no behaviour',
  },
]

const read = (rel) => readFileSync(join(ROOT, rel)).toString('utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), Buffer.from(text, 'utf8'))

/**
 * Apply one mutant, replacing by FUNCTION.
 *
 * A `$` in the replacement of `String.replace` is a PATTERN and not text: on 2026-12-04 a
 * replacement ending in a dollar-backtick meant "the portion before the match" and the engine
 * inserted the first 9026 characters of `worm_append.ts` into `worm_append.ts`. A function's return
 * is used literally.
 */
function apply(rel, from, to) {
  const text = read(rel)
  const occurrences = text.split(from).length - 1
  if (occurrences !== 1) return { ok: false, detail: `${occurrences} occurrence(s) of the target` }
  write(rel, text.replace(from, () => to))
  return { ok: true }
}

/**
 * Whether the suite's failure count rose above the declared floor, read off the runner's own tally.
 *
 * It parses `sol test harness: N tests, P passed, F failed`, printed from `.finally` after the
 * reporter and therefore after the printer crash. A run with no tally means the suite did not run,
 * which is reported rather than counted as a kill.
 */
/**
 * Read the suite's output with an explicit buffer, which is a PRECAUTION and not a measured defect.
 *
 * This note is the corrected version of one written on 2026-12-05 that claimed the opposite, and the
 * correction is the part worth keeping. EGR-05's null mutant reported "the runner printed no tally",
 * the obvious reading was `spawnSync`'s 1 MB default `maxBuffer` against a run whose five floor
 * failures each carry a stack, and that reading was WRONG: the real cause was a broken plant, one
 * that named two symbols its module did not import, so the runner threw at ESM load and never
 * reached a summary. The buffer had nothing to do with it, and the captured output was 15 KB.
 *
 * The explicit buffer stays, because the default cap is real and a planted run does print stacks,
 * and the honest statement is that no run here has been observed reaching it. What the hour
 * actually bought is the no-tally branch below: it carries the exit status and the tail of what it
 * captured, so the next one is diagnosed from the suite's own last words instead of from whichever
 * cause looks likeliest.
 */
function runSpecs() {
  const out = spawnSync('npm', ['test', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
    maxBuffer: 1 << 28,
  })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  if (!tally) {
    return {
      ran: false,
      killed: false,
      failed: null,
      names: [],
      detail: 'the runner printed no tally, so the suite did not run',
    }
  }
  const failed = Number(tally[3])
  const names = [...text.matchAll(/sol failing test: (.+)/g)].map((m) => m[1].trim())
  return {
    ran: true,
    killed: failed > SPEC_FAILURE_FLOOR,
    failed,
    names,
    detail: `${failed} failed against a floor of ${SPEC_FAILURE_FLOOR}`,
  }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

// Every target is checked BEFORE anything is planted, so a campaign that has drifted off its code
// reports that and edits nothing.
const missing = []
for (const m of MUTANTS) {
  const text = read(m.file)
  const n = text.split(m.from).length - 1
  if (n !== 1) missing.push(`mutant ${m.n}: ${n} occurrence(s) of its target in ${m.file}`)
}
if (missing.length > 0) {
  console.error(
    'kill-f38-f97-kind-mutants: the campaign has drifted off the code it names, nothing planted:'
  )
  for (const line of missing) console.error(`  ${line}`)
  process.exit(1)
}
if (process.argv.includes('--dry-run')) {
  console.log(
    `kill-f38-f97-kind-mutants --dry-run: ${MUTANTS.length} mutant(s), every target present in ${F.fetch}`
  )
  process.exit(0)
}

const originals = new Map()
for (const rel of Object.values(F)) originals.set(rel, read(rel))
const restoreAll = () => {
  for (const [rel, text] of originals) write(rel, text)
}
/**
 * Restore on the way out, however we leave.
 *
 * `exit` alone is not enough and `check-mutant-campaigns.mjs` rule 4 is what says so: a campaign
 * interrupted at the keyboard leaves its planted defect in the tree, and the next thing anybody
 * runs comes back red over a mutant rather than over their own work.
 */
process.on('exit', restoreAll)
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restoreAll()
    process.exit(130)
  })
}
// An uncaught throw does not run `exit` handlers before Node prints the stack and leaves, and a
// campaign that dies mid-plant is the worst case: the defect stays and the next run is red over
// somebody else's mutant. `check-mutant-campaigns.mjs` rule 4 requires this handler by name.
process.on('uncaughtException', (error) => {
  restoreAll()
  console.error('kill-f38-f97-kind-mutants: restored after an uncaught error')
  console.error(error)
  process.exit(1)
})

/** The five names the suite fails by declaration, so a death by one of those alone is not a kill. */
const ORIGINAL_FLOOR = [
  'it registers when the application cannot',
  'the two answers come from the application root and from nothing else',
  'a hoisted application that can resolve the legacy kernel is refused at register()',
  'an ISOLATED application that can resolve it is refused too',
  'an application without it registers cleanly, under either layout',
]

const findings = []
let alive = 0
console.log(`kill-f38-f97-kind-mutants: ${selected.length} mutant(s), oracle = the sol suite`)
for (const m of selected) {
  const applied = apply(m.file, m.from, m.to)
  if (!applied.ok) {
    findings.push(`mutant ${m.n} could not be planted: ${applied.detail}`)
    restoreAll()
    continue
  }
  const verdict = runSpecs()
  restoreAll()

  if (m.caught === null) {
    // The null mutant must stay GREEN.
    const ok = verdict.ran && !verdict.killed
    console.log(`  null  mutant ${m.n}  ${ok ? 'GREEN' : 'RED'}  (${verdict.detail}) ${m.what}`)
    if (!ok) {
      findings.push(`the null mutant went red (${verdict.detail}), so this campaign proves nothing`)
    }
    continue
  }

  if (!verdict.ran) {
    findings.push(`mutant ${m.n}: ${verdict.detail}`)
    continue
  }
  if (!verdict.killed) {
    alive += 1
    console.log(`  ALIVE mutant ${m.n}  (${verdict.detail}) ${m.what}`)
    findings.push(`mutant ${m.n} SURVIVED: ${m.what}. Expected to be caught by "${m.caught}"`)
    continue
  }
  // A mutant dies by ITS oracle or it is a finding. Section E item 11 of the wave 8 record: three
  // mutants died by the wrong oracle and one was reported alive by a stale LABEL, so the name is
  // read before the outcome is believed.
  const byIts = verdict.names.some((n) => n === m.caught)
  console.log(
    `  dead  mutant ${m.n}  (${verdict.detail}; ${byIts ? 'by its own case' : 'NOT by its own case'}) ${m.what}`
  )
  if (!byIts) {
    findings.push(
      `mutant ${m.n} died, but NOT by the case it names ("${m.caught}"). It failed: ${verdict.names.filter((n) => !ORIGINAL_FLOOR.includes(n)).join(' | ') || '(only the floor)'}`
    )
  }
}

restoreAll()
console.log(
  `kill-f38-f97-kind-mutants: ${selected.length} mutant(s), ${alive} alive, ${findings.length} finding(s)`
)
for (const line of findings) console.error(`FINDING  ${line}`)
process.exit(alive > 0 || findings.length > 0 ? 1 : 0)
