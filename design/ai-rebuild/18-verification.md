# 18 Verification: the mutant corpus and the six criteria, read honestly

This document does two things. It rewrites the rebuild's success criteria so that each one can fail,
and it specifies the mechanism the central criterion depends on.

The house rule governing both: **a promise without a mechanism is an intention.** Four of the six
criteria as originally written are testable. Two are not, and this document either gives them a
mechanism or replaces them. It replaces one outright, because no mechanism can rescue it.

## 1. What already ships to hang this on

Nothing here is a new dependency. Control grep run before claiming absence:
`grep -rn "stryker|mutation-testing|mutmut" package.json packages/*/package.json` is empty against a
control of `"c8"` hitting `package.json:117`; `git ls-files | grep -i mutant` is empty against a
control of 80 files under `tests/@architecture/boundaries`. So no mutation-testing tool is adopted
and no mutant harness exists.

**And none should be adopted.** Stryker-class tools mutate randomly and score a percentage, which is
exactly the "undecidable dressed as a control" the house rules reject. This corpus is the opposite:
named, reviewed, hand-chosen mutants, one per closed defect pattern, each naming the guard that must
catch it.

What exists and is reused:

- **The scanner split.** Every `scripts/check-*.mjs` is split into a pure auditor (`auditOutputBounds`,
  `auditAppendOnlyAudit`, `auditSinkConstruction`, `auditDiscovery`) and a runner that discovers real
  files. The auditors take `{path, source}[]` and return problem strings. **That signature is the
  plant interface.** Hand it a mutated string.
- **The totality trick, proven.** `security_ai_guard_emission_matrix.spec.ts` uses a
  `Record<AiGuardId, Recipe>` so a new registry entry is a compile error until it has a behavioral
  recipe, with a trip case red and a happy case silent. The corpus reuses the shape verbatim.
- **The corpus door.** `scripts/lib/tracked-files.mjs` takes directories rather than globs, and an
  empty corpus **throws** with a named subject.
- **The written precedent for the loudness argument.** `check-corpus-pathspecs.mjs` and
  `check-ai-invariant-5.mjs` already say it: a scan that found nothing and a scan that looked at
  nothing produce the same output, so an empty target set is a violation rather than a skip.
- **The both-directions CI pin.** `scripts/check-optional-tiers-in-ci.mjs` already pins an optional
  tier's root chain against its CI step in both directions. The deep mutant job reuses it rather than
  inventing a second anti-drift device.

## 2. Where mutants live

A fourth architecture tier. `ARCHITECTURE_TIERS` is single-sourced in the test kit and the guarantee
tree rejects any directory under `tests/@architecture/` that is not in it, so adding `'mutants'` is a
**one-constant edit** that every package inherits, materializes as a README-stubbed slot via
`npm run scaffold:tests`, and is pinned per package by the existing three-line tree spec. Crypto's
eleven invariants get the tier for free. A `packages/ai/mutants/` top-level directory would be a
fourth copy of a taxonomy that is already single-sourced.

```
packages/ai/tests/@architecture/mutants/
  closed_patterns.ts            the ledger: the ClosedPatternId union and the 183-location crosswalk
  corpus/<cluster>.mutants.ts   about sixteen files, one per cluster
  ai_mutant_corpus.spec.ts      the driver
```

One cluster per file, so a fix lands next to its mutant in the same diff.

```ts
interface Mutant {
  readonly id: `mut.ai_${string}`
  readonly pattern: ClosedPatternId
  readonly location: string     // repo-relative path of the REAL file
  readonly anchor: string       // must match that file EXACTLY ONCE
  readonly replacement: string  // what the anchor becomes; asserted !== anchor
  readonly caughtBy: GuardRef   // named, never guessed
  readonly why: string          // at least 60 characters, asserted
  readonly severity: 'critical' | 'high' | 'medium' | 'low'
  readonly reviewed: IsoDate
}

type GuardRef =
  | { kind: 'scanner'; script: string; auditor: string }   // mode A
  | { kind: 'type'; project: string }                      // mode B
  | { kind: 'spec'; files: readonly string[] }             // mode C
  | { kind: 'none'; ticket: string }                       // KNOWN-UNCAUGHT
```

`kind: 'none'` is deliberate and load-bearing. It is not a skip. The mutant is still
applicability-checked on every run and still counted in the census, and its presence is what turns
today's debt into a **number that must reach zero** rather than a promise. It is the only honest way
for the corpus to exist before the guards do.

The 60-character floor on `why` copies the floor the no-silent-guard allowlist already imposes on its
reasons.

## 3. Planting and reverting, with no new dependency

**Mode A, in memory, no filesystem write at all.** This is the bulk and it is the reason to prefer
closing a pattern with a scanner. Read the real file, apply the anchor-to-replacement edit to a
string, call the already-exported pure auditor with that string, require at least one problem naming
the location. Microseconds, and nothing to revert because nothing was written.

**Mode B, typecheck mutants**, for patterns closed by a type: closed unions, `Record` totality,
`assertNever`, branded ids. Copy the tracked package into a temp shadow via `git ls-files`, write the
one mutated file, run `tsc --noEmit`, and require a non-zero exit **with a diagnostic in the mutated
file**. Exit code alone is not enough, because a shadow that fails to resolve its dependencies also
exits non-zero and would score every mutant as caught. **Never `--incremental`**: a stale build info
can report an error that is no longer there, which scores an uncaught mutant as caught, and that is
the one direction of staleness that produces a false pass. This mirrors `gate.mjs`'s own stated
reason for refusing to cache.

**Mode C, behavioral mutants**, only where the pattern cannot be seen statically: ordering between
two gates, a fail-open default, an emission that must precede a throw. Same shadow tree plus a build
and the named specs. **Keep this arm small on purpose.** The existing guard emission matrix is
already a permanent live mutant-detector in both directions, so a Mode C mutant is justified only
where the matrix cannot express the shape.

**The worktree is never written to, and that is checkable.** The runner asserts `git status
--porcelain` is byte-identical before and after, and `scripts/check-mutant-runner-is-read-only.mjs`
scans the runner source for `checkout`, `restore`, `stash` and `clean`, and for any write whose path
is not under the temp directory. This project has already destroyed uncommitted work once with a
stray checkout. The rule belongs on the door, not in a comment.

## 4. Detecting a mutant that has stopped being plantable

This is the half that makes the corpus honest, and the existing tree contains the exact failure it
prevents. `ai_invariant_8_output_bound.spec.ts` writes synthetic negatives and synthetic nulls, and
its well-formed source is **hand-typed with no tie to `output_gate.ts`**. Rewrite `output_gate.ts`
into a shape the auditor cannot read and that spec stays green forever: the auditor still flags the
synthetic negative, and the real file is scanned by a runner nobody re-read. That is a silently inert
mutant already in the tree.

So **a mutant is not a source string. It is a (real file, anchor, edit) triple applied at test time**,
with five rules, all running in the cheap pass for every mutant regardless of mode. You do not need
to build to know whether a mutant is still plantable, only whether its anchor still matches.

1. **Exactly-once anchoring.** Zero matches fails, naming the mutant id, the pattern, the file and
   the anchor text: the code moved and this mutant now proves nothing. Two or more also fails,
   because a mutation applied to an arbitrary one of several sites tests something nobody chose.
2. **Targets resolve through `trackedFiles()`, never `existsSync`.** An untracked or deleted location
   hits the empty-corpus throw with the mutant id as its subject. `check-ai-invariant-5` went blind
   for months on exactly this: an existence check went false, a conditional skipped the half that
   mattered, and the run still printed a success line asserting the two things it had stopped
   checking.
3. **The mutation must change the file**, asserted. A replacement quietly edited to equal its anchor
   is how a failing mutant gets "fixed" into a no-op that passes nothing.
4. **There is no skip verb, because the type has no field for one.** No `skip`, no `pending`, no
   `todo`, no `only`. Retiring a mutant is a deletion, and deleting the last mutant of a pattern is a
   compile error against `Record<ClosedPatternId, Mutant[]>`, with a per-severity floor requiring at
   least two mutants from different call sites for critical and high patterns. A silently skipped
   mutant is the exact inert guard this corpus exists to prevent, so the ability to express one is
   removed rather than policed.
5. **Controls per mechanism, which is the empty-grep rule turned on the protocol itself.** For each
   guard kind the corpus carries a **positive control**, a mutant known to be caught, so a run that
   catches nothing is distinguishable from a mechanism that is switched off; and a **null mutant**, a
   semantically irrelevant edit (rename a local, reflow whitespace, add a comment naming the
   forbidden symbol) that the guard must **not** flag. Without the null, the entire corpus passes
   against a guard that returns a problem for every input.

**The census is pinned, not printed.** `mutants: OK, 148 planted, 148 caught, 4 known-uncaught,
6 controls red, 6 nulls silent, 0 unplantable`, with those numbers in a golden file the way
`check-readme-counts.mjs` already pins its own. A corpus that shrinks is a diff someone signs.
Reporting the count only on stdout is how a corpus goes from 148 to 3 without a single failing run.

**Coverage of the 183, asserted in both directions.** Every location id in the vendored
`design/ai-rebuild/round1-locations.json` is claimed by exactly one closed pattern. Unclaimed fails.
Claimed twice fails, because a location counted under two patterns inflates closure the same way the
raw finding count inflated 183 into "230". And every pattern claims at least one location, so a
pattern invented to look productive is equally loud.

That file is vendored into the repo for this reason. Without it the coverage assertion has no
subject, and criterion 2 silently degrades from "none of the 183" into "none of the ones we
remembered".

## 5. CI, without slowing the gate

- `scripts/check-ai-mutants.mjs` joins `npm run check` (66 guards becomes 67). It runs applicability
  for **all** mutants plus plant-and-verify for every Mode A mutant. It re-reads files the check run
  already reads and the plants are string operations, so the budget is under two seconds, inside the
  existing source-scan CI step and inside the per-item `npm run check` the cadence already pays for.
  No new CI step on the critical path.
- Modes B and C go in one new job, `mutant-corpus-deep`, running in parallel with the test job and
  required for merge. It reuses the shadow tree across mutants, so the cost is one copy plus N
  typechecks rather than N copies. Its root chain is pinned against its CI step in both directions by
  the existing optional-tiers guard, the same device that already stops the fault and eval tiers from
  drifting out of CI.
- `npm run gate -- ai` is unchanged.

## 6. The six criteria, rewritten

### 1. "The 2000+ existing tests pass." Needs a mechanism, and splits in two.

The count is measurable. The trap is not, and the trap is the real risk: a rebuild that changes
behaviour needs specs updated, and "updated to reflect new behaviour" is exactly how a suite quietly
stops testing the old guarantee. At least five specs in this package currently **pin a defect as the
contract**, so this is not hypothetical.

**(a) The census becomes a golden, harvested from the runners rather than typed.** At `e861abd`:
295 spec files (91 security, 104 behavior, 49 architecture, 23 resilience, 13 integration,
10 isolation, 5 performance), 2556 unit tests, 75 integration, 263 of 263 demo e2e, 66 guards,
51 guard-registry entries, 65 error codes. A suite that shrinks is a diff someone signs, never a
quieter run.

**(b) The trap gets its own red and green.** A spec may be rewritten freely. What may not change is
that the mutant for the pattern that spec closes still makes it go red. Any pull request touching a
spec named in a mutant's `caughtBy` re-runs that pattern's mutants, and a mutant that stops failing
its own rewritten spec fails the build naming both. **The guarantee is pinned to the planted defect,
not to the assertion text**, which is the only formulation that survives a legitimate behaviour
change.

### 2. "None of the 183 is reproducible, because the pattern can no longer be expressed." Testable, and it is the spine.

Keep the formulation. Sharpen the subject from defect to **pattern**, and pin both totality
directions so it cannot degrade into "none of the ones we remembered":

> Every one of the 183 confirmed locations is claimed by exactly one entry in the closed-pattern
> ledger; every ledger entry carries at least one reviewed mutant that, planted into the real file,
> makes a named guard go red; and at least one null mutant per guard mechanism leaves that guard
> silent.

The null-mutant half is not decoration. Without it, a guard that flags every input passes the whole
corpus, which is the same class of inert guard this package is made of.

### 3. "A new red team finds 0 instances." Must be dropped.

Unobtainable as written. A search returning nothing is the empty-grep rule, and a round that finds
nothing is indistinguishable from a round that looked at nothing. This is the exact error that nearly
poisoned the round producing this corpus, where a panel that never sat was recorded as a panel that
refuted 228 findings.

Replace with two claims, both applying the house rule (prove the search works by searching for
something you know is there) to a red team instead of a grep:

**(a) A seeded-defect control, and this is the headline.** Before the round, K = 5 mutants drawn from
five different clusters are planted into the tree the round reads, chosen and sealed by someone who
does not participate. The round's zero is worth exactly its seeded recall. "Found 0 real, 4 of 5
seeded" is a result. "Found 0 real, 0 of 5 seeded" is a round that proved nothing and is re-run.
Floor: recall at least 4 of 5, reported alongside every finding count this project ever quotes again.

**(b) Findings become mutants, not a tally.** Each finding either maps to a pattern that already has
a mutant, in which case the round **confirms** the corpus, or it does not, and then the round's
deliverable is the new pattern, its guard and its mutant. The round is not closed until `npm run
check` is green with the round's new mutants in the ledger. This fails loudly the day a finding has
no mutant, and it cannot be satisfied by an empty search.

The person who plants and seals the seeds never participates in the round. A round scored by the
person who planted the seeds is not a control.

### 4. "Passes an external security audit with no critical or high findings." Needs a mechanism.

The criterion is fine. The words "critical", "high" and "audit" are undefined, so nothing about it is
falsifiable until three artifacts exist **before** the rebuild ships:

- **A signed statement of work naming the surface**: the seven subpath exports, the 51 registered
  guards, the tenant-isolation boundary, the BYOK egress path and its SSRF pin, the append-only audit
  chain, the tool confirmation MAC, and the companion pairing token.
- **A named rubric.** CVSS v4 base, with "critical or high" defined as base at or above 7.0.
  Otherwise "no high findings" means whatever the firm's house scale says that quarter.
- **A re-test clause**, so a fix is verified by the same firm rather than asserted by us.

Plus an **entry gate**, so the firm is not paid to find what a guard would have caught: 67 of 67
checks green, production audit clean, mutant corpus green with zero known-uncaught entries. And the
same closure rule as the red team: every finding becomes a pattern and a mutant, so the audit is a
ratchet rather than a snapshot that ages out in six months.

### 5. "MTTR down 80%." Must be dropped.

There is no incident record for AI-related failures, so the 80 per cent has no denominator and cannot
be falsified. Replace with two structural criteria this tree is already most of the way to, and make
the duration form optional and honestly labelled.

**(a) A total refusal taxonomy and zero untyped 500s.** Every failure leaving an AI route carries one
of the 65 error codes with a status the package chose. Pinned in both directions: no untyped failure
path (a scanner over the catch-and-respond sites plus a runtime assertion in the e2e tier that no AI
route answers 500 with a foreign code), **and** no unreachable code, via a `Record<AIErrorCode, Recipe>`
producer matrix. A code no spec can produce is a runbook entry that never fires. The gap is real and
measurable today: 51 registered guards against 65 codes.

**(b) Every code has a distinct remediation.** Extend the existing runbook-covers-guards spec from
guards to codes, and reject two codes whose runbook entry is the same text. MTTR's actual mechanism
is that the operator knows what to do, and that is coverage, not a duration.

**(c) Optional duration, if a number is still wanted.** Define it as the time from the first to the
last guard event of an incident class within a window, computed off guard events that already exist,
and run it for 90 days **before** the rebuild starts. That is a synthetic but defined clock, and it
must be labelled as one. Do not ship it as the headline.

### 6. "Infrastructure costs stay stable." Needs a mechanism, and it fires backwards.

The confirmed defects say spend is **under-recorded** today, so an exact-reservation rebuild makes
recorded cost **rise** while real cost stays flat. State that in the criterion or the first honest
measurement reads as a regression and gets "fixed".

- **(i) Real cost flat.** The provider invoice, normalized per 1,000 requests, stays within a
  pre-registered band of the 30-day pre-rebuild mean. This is the only arm that means "costs stable",
  and the package cannot see it. Whoever holds the provider account owns it.
- **(ii) Recorded cost is expected to rise, by a pre-registered amount.** Today an embedding chunk is
  bounded at 8,000 characters while the reservation clamps at 512 tokens; at the package's own most
  conservative characters-per-token constant, an 8,000-character chunk is at least 2,000 tokens
  against a 512-token reservation, so at least 3.9x under-recorded on that path, with the true factor
  set by the tokenizer. The interval is computed from the **measured** pre-rebuild gap, not from the
  constants, and registered before the first rebuild commit. A rise inside the interval is the
  criterion **passing**.
- **(iii) The gap metric is the real criterion**, because it is the only one the package owns end to
  end: the absolute difference between actual and estimated cost over actual, per operation, using
  two columns that already exist on the audit table. Before: unknown but large on the embedding path.
  After: bounded by a named constant, asserted at boot with `assertBoundedInteger` like every other
  bound. That converts an invoice claim into a package invariant that cannot drift.

## 7. What must be instrumented before the rebuild starts

An interval registered after the fact is a rationalization. These are prerequisites, not follow-ups.

1. **Vendor the 183 into the repo.** Done: `design/ai-rebuild/round1-locations.json`.
2. **Freeze the suite census as a golden**, harvested from the runners.
3. **Build the mutant corpus against the current tree first**, before any rebuild code moves. Every
   mutant must go red today where a guard exists; every pattern with no guard today is recorded as
   `caughtBy: {kind:'none'}`. **That list is the rebuild's work list**, and its length reaching zero
   is criterion 2 measured continuously instead of asserted at the end. Doing it first also proves the
   protocol works before it becomes the thing everything else is trusted against. A corpus written
   after the rebuild can only ever confirm the rebuild.
4. **Take the untyped-500 census now**, statically and at runtime, because "we never saw one" is the
   empty-grep rule again.
5. **Take the refusal-code reachability census.** The existing trip matrix is total over the 51 guard
   ids, not over the 65 codes, so there is a 14-code gap at minimum and its real shape is unknown.
6. **Start the recorded-versus-real spend gap over a 30-day pre-rebuild window**, and pull the
   provider invoice for the same window.
7. **Build the guard-to-pattern crosswalk**, mapping today's 51 guards onto the ledger, so "a lot
   already exists and must not be rebuilt" becomes a table with a count instead of a claim.
8. **Establish the runner's read-only proof before the corpus grows.** Cheap with one mutant,
   unbuildable trust with 150 and a tree carrying uncommitted design work, which this one does.
9. **Seal the red-team control set now.** Choose the five seeds, drawn from patterns expected to
   survive, and seal them with someone who will not run the post-rebuild round.
10. **If the duration form of MTTR is kept at all, start its 90-day clock before the rebuild.**

## 8. Honesty bound

The corpus proves a named pattern is caught by a named guard. It does not prove the absence of
unknown patterns, and no mechanism in this document claims to.

Mode A mutants prove the **auditor** rejects mutated source. They do not prove the runner feeds the
auditor the right files. Rule 2 of section 4 is the mitigation and it is a mitigation, not a proof.

The seeded-recall control measures a round's sensitivity to **the kinds of defect we already know
how to plant**. A round with 5 of 5 recall can still be blind to a class nobody has thought of. It
converts an unfalsifiable zero into a zero with a stated sensitivity, which is strictly better and is
not the same as coverage.

Every "this spec stays green with the defect planted" claim in this bundle was read from spec source
during the design pass. **None was verified by planting.** Item 3 of section 7 exists to convert
those readings into observations, and until it is done, every such claim in every topic doc is a
hypothesis.

## 9. Open decisions owned by the user

1. **Is the external audit booked?** Criterion 4 is unfalsifiable until a firm, a surface and a rubric
   exist. Recommended: scope the statement of work during the first wave, book after the corpus
   reaches zero known-uncaught.
2. **Is the duration form of MTTR wanted at all?** Recommended: no. Take (a) and (b), which are
   package invariants, and skip the synthetic clock.
3. **Who seals the red-team seeds?** It cannot be whoever runs the round, and it cannot be whoever
   wrote the mutants they are drawn from.
