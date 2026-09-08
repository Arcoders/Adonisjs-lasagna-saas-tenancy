# 19 Execution: the order, and why it is the only sane one

This document turns 100 invariants across thirteen rails into a sequence. It exists because the
design pass found **112 ordering constraints**, 19 of them **marked** as crossing rail boundaries,
and in a handful of cases landing the obvious fix first makes the system measurably worse rather
than slightly less good. The mark undercounts, and section 3 says by how much and why.

`FIXORDER.md` carries all 112, generated from the rail documents so the set cannot silently shrink.
This document carries the shape: what goes in which wave, what may never be reordered, and what has
to be measured before anything moves.

## 1. The five orderings that are not preferences

Each was derived from the code and corroborated by the cross-correlation pass. Getting one of these
backwards does not slow the work down. It ships a worse system than the one being repaired.

1. **The quota reservation predicate.** Validate the three missing fields first and the critical gets
   worse, because the inert handle a default unbudgeted deployment produces carries `day: ''` and
   `ttl: 0` and fails a non-empty check a second time. Represent the inert form first.
2. **The audit chain anchor.** Anchor `verify()` to the checkpoint before the mark is monotonic and
   an attacker gets a cheaper two-step erasure than the one being closed: re-archive an old window to
   rewind the mark, then truncate above it, and the chain verifies green against its own anchor.
3. **The anonymous companion route.** Enforce the rate limit before changing the bucket key and you
   ship a guard one header rotation defeats, while simultaneously activating a guard flood that
   exhausts the shared severity dispatch window and silences twenty-nine other AI guards.
4. **The stream byte ceiling.** Add the downstream bound first and it masks four confirmed wire
   defects behind a green spec. The cluster's own phrasing: worse than doing nothing.
5. **The GDPR erasure rail.** Repairing the idempotency store is what turns the auto-purge gate
   fail-closed for the first time, at which point any Redis blip during a tenant deletion abandons two
   PostgreSQL deletes the cache epoch does not protect. **This is the only ordering mistake in the
   bundle that cannot be undone after the fact**, because its failure mode is permanent,
   unrecoverable retention of tool output in a shared schema.

## 2. The waves

### Wave 0: measure, before anything moves

Nothing in this wave changes request-path behaviour **except one named bullet**, and everything after
it depends on it. Skipping it does not save time; it makes every later claim unfalsifiable.

- Vendor the 183 locations (**done**: `round1-locations.json`, gated by `build-coverage.mjs`).
- Freeze the suite census as a golden, harvested from the runners rather than typed.
- **Build the mutant corpus against the current tree.** Every pattern with no guard today is recorded
  as known-uncaught with a ticket. That list is the rebuild's work list, and its length reaching zero
  is the central success criterion measured continuously instead of asserted at the end. Building it
  first also proves the protocol works before it becomes the thing everything else is trusted
  against; a corpus written afterwards can only ever confirm the rebuild. Wave 1 moves the files this
  corpus is anchored to, and re-anchoring it is part of that wave rather than a follow-up.
- Take the untyped-500 census, statically and at runtime.
- Take the refusal-code reachability census. The existing trip matrix is total over 51 guard ids, not
  over 65 error codes, so there is a 14-code gap at minimum and its real shape is unknown.
- Start the recorded-versus-real spend gap over a 30-day window, and pull the provider invoice for
  the same window. Pre-register the expected recorded-cost rise **before the first rebuild commit**.
- Build the guard-to-pattern crosswalk, so "much of this already ships" is a table with a count.
- Establish the mutant runner's read-only proof. Cheap now, unbuildable trust at 150 mutants with an
  uncommitted design directory in the tree, which is the current state.
- Seal the red-team control seeds with someone who will not run the round.
- **Land `D5-I9`, the token clamp counter.** It belongs here rather than in the cost wave, and this is
  the least obvious constraint in the plan: a counter added after the reservation is fixed can never
  demonstrate that it was ever firing, and a permanently silent counter is indistinguishable from an
  inert one. Land it, watch it fire on the real under-reservation, then fix the sizing and watch it
  fall to zero.
  **This is the wave's one exception to the sentence above, and it is named rather than buried.** Per
  `analysis/D5-cost-and-quota-final.md:160-162`, `settleTokens` in `gateway/money.ts` becomes the sole
  token settle and the four settle sites reroute through it: `embedding_ingestion_service.ts:435`,
  `retrieval_service.ts:234`, `stream_extension.ts:789` and `:936`. That is a request-path edit in
  four production files plus a new counter name in the AI metric registry, and it lands here anyway
  because landing it later destroys the evidence it exists to produce. What does **not** land here is
  the enforcement half. The rule that `.settle(` may be called only from `money.ts` and `cost_gate.ts`
  belongs to `scripts/check-ai-reserve-choke.mjs`, which `D5-I2` creates in wave 7, and the rail's own
  order for every scan it owns is fix the sites, then add the rule.

### Wave 1: the move

Four pure-rename commits plus the manifest, per `02-module-map.md`, each green under
`npm run gate -- ai`. `check-rename-only.mjs` proves no logic changed. This is the wave that makes
every later diff readable, since twelve of the sixteen clusters span more than one current directory.

**The mutant corpus is re-anchored inside the same commits, and that is not optional.** Wave 0 builds
the corpus against the current tree, and `18-verification.md` section 4 defines a mutant as a real
file, an anchor and an edit, whose first rule is that the anchor matches its file exactly once and
whose second resolves that file through `trackedFiles()`. This wave moves 165 files. Every mutant
whose `location` sits under `packages/ai/src/` therefore stops resolving, and any anchor quoting an
import specifier stops matching, so a corpus carried across the move untouched is a corpus in which
nothing is plantable, on the same run whose per-wave gate calls the deep mutant job. The re-anchor is
a path rewrite and nothing more, the same class of edit as the 943 hardcoded `src/<dir>/` literals
`02-module-map.md` section 5 already counts as the move's price, and it rides in the commit that moves
the files it names rather than in a follow-up, because between the two the corpus is inert while still
reporting itself as a corpus.

**So wave 1's acceptance is `check-rename-only.mjs` green over each move commit *and* the corpus
census golden unchanged**, at the same planted count with zero unplantable. The census is what makes
the re-anchor checkable rather than assertable: rule 3 refuses a mutation that no longer changes its
file, and the type has no skip verb, so a mutant quietly retired during the move cannot hide behind
one.

### Wave 2: the wire

The byte ceiling in the frame parser, the two adapter accumulators and the body reader, plus
`opts.maxBytes` on core's `safeFetch`, whose buffered path has no cap at all and is the shared root
under both out-of-memory defects. **Prerequisite for waves 3 and 4.** Landing the carrier work first
installs a bound that masks these.

### Wave 3: the carrier

`04-carrier.md` and the extraction half of the same cluster. Fifteen defects including the DLP
critical. Depends on wave 2 in a way that is stated, not implied.

### Wave 4: the vocabularies, from the carrier down

`runHostCallback` returns its total `HostCallOutcome` **first**, because until one call does, "the
deadline fired" and "the seam threw" are already indistinguishable before any refusal union is
consulted, and a union member added earlier is a name nothing can produce. `D3-I2` is the change:
`host_deadline.ts` stops exporting `composeDeadlineSignal` and `raceDeadline` and exports the one
call whose failure arm is a closed `HostCallFailure` every consumer maps through a `Record`. Section 3
records why this wave used to name the deleted symbol as the trigger. Then the abort members across
the image, reference and structured-output vocabularies, and the two published unions opened outward
per `03-public-surface.md`.

Within this wave the tool rail's own ordering holds: the ledger arm lands before the same vocabulary
gap is patched in the image and reference gates, because the tool executor is the only one of the
eight with a mutation behind it.

### Wave 5: erasure, before idempotency

`D7-I5` and `D7-I6`: decouple the backoffice deletes from the Redis epoch, and pass `includeDeleted`
on the recovery command. **This wave exists solely to make wave 6 safe** and must not be merged into
it.

### Wave 6: idempotency

`D9-I1`: widen the existing seam with shared-tier methods returning a three-member verdict, rather
than adding a second store. The read-back on the epoch bump is **deleted** rather than repaired,
because the wired cache exposes no L1-bypassing read and a verification answered by the L1 the same
call populated cannot be made honest.

### Wave 7: cost and quota

`08-cost-quota.md`, in its stated internal order: the whole-micros mint before the reserve choke; the
inert-handle arm before the missing-field arm; the rename before the return-type widening; the total
reject-reason record before any new member; the routing before the scan. `D5-I9`'s scan rule arrives
here with the script that carries it, its four settle sites having been routed in wave 0.

### Wave 8: the audit chain

The monotonic checkpoint before the anchored verify. The fold moves to a client-free free function,
which turns an unbounded read from a grep rule into a compile error.

### Wave 9: the anonymous surface

The bucket key and the anonymous dispatch policy land **with** the rate limit, never after. So does
`12-conformance-and-guards.md`'s **K5**, reach declared at the mount, which travels here rather than
with the rest of its rail. Two documents state that ordering independently and agree almost word for
word, K5's fix-order row in `12-conformance-and-guards.md` and `14-companion.md` section 5: K5 lands
first or in the same change as P1 and P2, never after. The reason is the same flood the third ordering
in section 1 prices. Wiring the limit is what makes `guard.ai_rate_limited` start firing from anonymous
traffic, and K5 is a strict reduction in broadcast that is safe to land alone, so landing it with the
wiring costs nothing and landing it after is the reversal. The controller's own numbered sequence at
`ai_companion_controller.ts:294-300` is what makes the split exact: the rate limit is step 3 and the
token burn, the fence, is step 4, so the emission this wave switches on is pre-fence and inside the
scope K5 declares. Section 3 records why this wave list did not receive the constraint.

One adjacency moves with it and is better for the move, so it is stated rather than discovered. K5 adds
`AI_ROUTE_REACH` beside the mount record at `routes.ts:107`, and `13-config-boot.md`'s B5 rewrites that
record's value type in wave 10. In wave 9, K5 lands **before** B5 rather than after, so the shape K5
describes is the shape in the tree on the day it lands, verified as `Record<AiRouteOperation, () => void>`
at `routes.ts:107`. Neither direction is a dependency: the key is `AiRouteOperation` in both records, a
closed seven-member union at `mount_gate.ts:30-36` with no `(string & {})` tail, so both stay total
whichever lands first.

`14-companion.md` prices the alternative and it is not free: with K5 here, P2's callee-graph scan is
redundant on arrival and is never written, and with K5 two waves later the bundle ships a known-uncaught
row it already knows how to close, plus a bridge scan it pays for twice, once to write and once to
delete.

### Wave 10: config, boot and the seams

The unknown-key totality, the per-field consumer classification that makes "validated, clamped,
stored, unread" a compile error, the derived host-seam corpus and the raced-ness scan.

### Wave 11: conformance and the harnesses

Every behavioural checker imports the production admission gate. This is a conformance-strictness
change, which `03-public-surface.md` treats as its own kind of breaking change with its own
announcement.

**Six of `12-conformance-and-guards.md`'s seven invariants land here, K1 through K4, K6 and K7. K5 is
not one of them**: it went in wave 9 with the rate limit it is ordered against, for the reason wave 9
states. This line says so rather than leaving it to inference from the rail's title, which is the whole
of the defect section 3's last bullet records.

### Wave 12: chat, retrieval and the remainder

## 3. The cross-rail reconciliation, and what it cost

The thirteen rails were designed in parallel, reviewed in parallel, and repaired in parallel. That is
efficient and it reproduced, inside this bundle, the exact failure the corpus is made of: **each
piece reviewed as correct in isolation.**

Six constraints name a rail that was being repaired at the same time. Two survived as written, two
survived with their trigger misnamed, one did not survive at all, and one was stated correctly at both
ends and never reached the document that assigns waves:

- **The stream spine depending on the companion bus wiring**: survives, and the companion rail's
  repair strengthens it.
- **Extraction depending on the idempotency seam**: survives, with minor wording drift.
- **Compliance ordering itself before "the L2-authoritative epoch read-back"**: the constraint's
  substance survives, but its trigger is misnamed, because the idempotency rail **deletes** that
  read-back rather than repairing it. The ordering still holds for the reason it always held: the
  compliance gate is safe today only because the epoch step cannot fail, and the repair is what makes
  it able to fail.
- **Wave 4 ordering itself before "`raceDeadline` returns a discriminated outcome"**: the same shape,
  found in this document, which is what makes it worth recording rather than quietly fixing. The
  repaired `D3-I2` gives no discriminated return to `raceDeadline`. It stops exporting `raceDeadline`
  and `composeDeadlineSignal` altogether and moves the outcome to `runHostCallback`, which four
  documents and the generated table agree on: `06-extraction.md` X2, `11-host-seams.md` S4,
  `12-conformance-and-guards.md`'s fix-order row, and the `CROSS` rows under D11 and D12 in
  `FIXORDER.md`. The substance holds for the reason it always held, and only the trigger's name was
  wrong. Wave 4 now names the total `HostCallOutcome`, and the wave order does not move.
- **Config asserting that the companion rail "has no repaired design"**: **wrong.** It was written
  while the companion rail was being repaired in the next process over. The companion repair makes
  the limiter dependency a required constructor field, removing the exact optional-fallback the
  config rail's rebuttal rested on. The reviewer was right and the rebuttal is withdrawn. The
  affected rows in `13-config-boot.md` are corrected there.
- **The conformance rail's `K5` ordering itself before the companion rail's rate limit**: correct at
  both ends, and **this document is the end that never received it**. `12-conformance-and-guards.md`'s
  K5 row and `14-companion.md` section 5 both say K5 lands first or in the same change as P1 and P2 and
  never after, and both are right on the mechanism. What did not reconcile is the **wave label**: this
  document put the companion rail in wave 9 and the conformance rail in wave 11, and its wave 11 line
  named no invariants, so whether K5 sat inside it was left to a reader's inference from a rail's title.
  `14-companion.md` files the collision in plain words and names no target, correctly, because a rail
  document labels itself and this is the document that schedules. Wave 9 now names K5 and wave 11 the six
  that stayed. Neither sibling row was edited and neither should be: they agree with each other, with
  the controller's numbered sequence, and with the flood cost in section 1. Only the wave label was
  wrong, which is `14-companion.md`'s own conclusion.

The lesson is not that parallel design was wrong. It is that a parallel pass needs a reconciliation
step, and that the reconciliation must be a mechanism rather than a reading. `build-fixorder.mjs`
marks a cross-rail constraint so the set can be re-checked whenever a rail's design moves.

**And the mark's bound has to be published next to the mark, or the mark becomes the next absence
that outranks a datum.** The test is a D-number heuristic: a `D<n>-I<n>` match over the row's first
two cells, with at least one D-number differing from the row's own domain. A cross-rail row whose
cells name **findings** rather than invariants is therefore not marked. The known instance is D9's
first row, which is the fifth of the five orderings in section 1: its cells read `#1007` and `#1008`
rather than `D7-I5` and `D7-I6`, so `FIXORDER.md` marks two `CROSS` rows for D9 while
`15-async-idempotency.md`'s own preamble counts three. **15 is right on substance and must not be
edited down to two.** The same class hides D4's ledger-arm row, which is in the set only because the
D11 end happened to name it, D5's `ai_chat_controller.ts:1368` hand-off row, which is marked at
neither end, and **the K5 row under D12**, whose *before* cell reads `#118`, `#132` and `#119` where
the companion rail's invariant id belongs and whose *must land first* cell is its own domain, so no
D-number differs and nothing marks it, while D8's own table carries no row from the other end either.
That last one is the cheapest proof available that an unmarked row is not a bookkeeping blemish: it is
the constraint the bullet above is about, and being unmarked at both ends is how it stayed out of the
wave list while two rail documents stated it correctly.

So the 19 in this document's preamble, in `README.md` section 4 and in `HANDOFF-2.md` is the **marked**
count. Two of the four rows named here, D5's hand-off and D12's K5, are marked at neither end and are
therefore certainly outside the 19, which puts the true count at **21 or more**; the exact figure is a
census only once both ends of every row have been read, which is the one thing the heuristic cannot do.
The upstream repair is to give the first fix-order row in `analysis/D9-idempotency-queue-final.md` the
`D7-I5` and `D7-I6` names and the D12 row the companion rail's invariant id in place of its three
finding numbers, regenerate, and move all three published counts in the same commit. Until that is
done, the number is read as what the heuristic caught rather than as a census.

## 4. Cadence

Per item: the package's unit suite, `npm run gate -- ai`, `npm run check`, plus the api-extractor
golden when public surface moved.

Per wave: `npm run build:all && npm run typecheck`, `npm run lint`, `node scripts/check-docs-code.mjs`,
and the deep mutant job.

Every wave is an independent PR, red first: a failing spec that states the gap, then the fix. Commit
as `arcoders`, no Co-Authored-By trailer. Nothing is pushed without the user's word.

**And the fifth step of the guard act applies from wave 0 onward**: a guard without a mutant naming
it is not finished. `18-verification.md` specifies the corpus.

## 5. Specs that must be rewritten, visibly

At least five shipped specs **pin a defect as the contract**. One asserts a replay hand-back no
production caller performs. One asserts the 403 that is the bug. One asserts a bucket is keyed on a
value "the caller does not pick" when it is a raw request header. A demo end-to-end spec attributes
its 429 to a setting that is not what bites.

These will go red for the right reason, and each rewrite is called out in its own PR description
rather than folded silently into a diff. A spec rewrite that is not announced is how a suite quietly
stops testing the old guarantee, and the mutant rule in `18-verification.md` is what makes that
enforceable rather than a matter of reviewer attention.

## 6. What this plan does not do

It does not fix all 183 locations by patching them. 88 rows are recorded as **known-uncaught** across
the thirteen rails: patterns where no mechanism available today closes the hole, each with what would.
That number is a deliverable, not an embarrassment, and its trajectory toward zero is the measurable
form of the central criterion.

It does not claim the mechanisms work. Roughly 70 of the invariants' mechanisms are labelled honest
weak mechanisms in the rails' own words, meaning they make the bug less likely rather than unwritable.
The bundle says which, every time.

**It does not rest on any observed test run.** Every "this guard goes red" and "this spec stays green"
claim in every rail document was read from spec source during the design pass. None was verified by
planting the mutant and watching. That is wave 0's first work item, and until it is done, the
mechanism half of this bundle is a set of hypotheses with file and line numbers attached.

## 7. Open decisions owned by the user

1. **Does wave 1 land before or after the current 113 unpushed commits are pushed?** Recommended
   after, so the rename is not entangled with a push that still needs `knip:deps`.
2. **Is the discriminated `StreamFragment` taken now or recorded?** `03-public-surface.md` argues the
   accessor suffices and that the union is preferable-not-required. The bill only rises after
   publication.
3. **Does the `QuotaReservation` export and its parser land in core** as part of this bundle, or does
   the AI package keep a parser pinned to core's shape by a contract-parity spec?
4. **Is the external security audit booked**, and against which rubric? Criterion 4 is unfalsifiable
   until a firm, a surface and a scoring scale exist.
5. **Is the duration form of MTTR wanted at all?** Recommended no; the two structural criteria that
   replace it are package invariants and are measurable today.

## 8. What the adversarial review changed

Four bundle-wide lenses read this document against the other twenty: one adjudicating collisions
between rails written in parallel, one on cross-reference integrity, one on wave consistency against
`FIXORDER.md`, and one on mechanism honesty. Four findings landed here, and a later adjudication pass
over the whole bundle added a fifth. **All five were accepted and none was rebutted**, and four of them
are this document, the one that records the reconciliation, carrying the exact defect it was written to
record.

**Wave 4 named a symbol the repair deletes.** It read "`raceDeadline` returns a discriminated outcome
first". The repaired `D3-I2` gives `raceDeadline` no return at all: it and `composeDeadlineSignal`
stop being exported and `runHostCallback` carries the outcome. The argument was never about that
symbol, only about one call answering with a total outcome before any refusal union is consulted, so
the trigger was renamed and the ordering left where it was. This is the same correction section 3
already paid for `10-compliance-erasure.md`, one rail over, which is precisely why its absence here
was the finding: a reconciliation record that itself carries an unreconciled name is the failure
mode, not a typo.

**Wave 0 claimed a purity one of its own bullets breaks.** "Nothing in this wave changes production
behaviour" sat above `D5-I9`, which reroutes four production settle sites through `settleTokens` and
emits a new counter. The opening was qualified rather than the bullet moved, because section 2's
placement argument is right and `08-cost-quota.md`'s acceptance depends on it: the counter must be
emitting a non-zero value before the sizing fix lands and zero after. What the finding's alternative
split buys is real but smaller, and it is now stated in the bullet: the scan rule belongs to a script
`D5-I2` creates in wave 7, so only the mint and its four routings are in wave 0.

**Wave 1 moved 165 files out from under the corpus wave 0 had just built.** No document named a
re-anchoring step, and the corpus's own first rule is that a mutant whose anchor stopped matching
proves nothing. Wave 1's own per-wave gate calls the deep mutant job, so the omission would have
surfaced as a corpus that was unplantable end to end on the first gate after the move. The step is
named here rather than by softening `18-verification.md` rule 1, which exists to catch exactly this,
or by extending `02-module-map.md`'s cost list, which is an inventory rather than a schedule.

**Section 3 called a heuristic a census.** "`build-fixorder.mjs` marks every cross-rail constraint"
overstates a D-number match over two cells. A row naming findings rather than invariants is not
marked, and D9's first row, which is the fifth of the five load-bearing orderings, is exactly that.
The mark's bound is now published beside the mark, along with the upstream repair that would retire
it. `15-async-idempotency.md`'s count of three cross-rail constraints is right on substance and was
not touched.

**The wave list never received a constraint two rails state correctly, and it was the only document
that could act on it.** `12-conformance-and-guards.md`'s K5 row and `14-companion.md` section 5 both
say K5 lands first or in the same change as the companion rail's P1 and P2 and never after.
`14-companion.md` writes the resulting wave collision down and files it at no target, which was right in
substance: `12-conformance-and-guards.md` labels its whole rail "Wave 11" at `:3` and carves out
nothing, so there is no row there to correct, and the document that actually schedules the work is this
one. Here, wave 9 named the bucket key, the anonymous dispatch policy and the rate limit, and
wave 11 named no invariants at all, so K5's membership was left to inference from a rail's title and
the constraint fell into the gap between three documents. Wave 9 now names K5 and wave 11 names the six
invariants that stayed. The mechanism half is section 3's own published bound arriving a second time:
`FIXORDER.md` carries the row under D12 with cluster 2's finding numbers where the companion rail's
invariant id belongs, so the D-number heuristic never marked it, D8's table has no row from the other
end, and a constraint marked at neither end is a constraint the document that schedules the work is
never told about. Nothing was changed in either sibling row, because both are right, and section 1's
five sequences were not reopened to insert K5, which is neither where the defect was nor something
`HANDOFF-2.md` section 9 permits.

**Four sibling files carry claims this repair corrects, and none of them is this file's to edit.**
`03-public-surface.md` states the same wave-4 ordering as "`raceDeadline()` must return a
discriminated outcome first" at `:151`, with the same phrasing behind it at `:110`. `README.md`
section 8 repeats "Wave 0 changes no production behaviour". `12-conformance-and-guards.md` declares
"Wave 11" at `:3` as a flat property of all seven of its invariants, which is now true of six, and its
K5 row credits section 1 of this document with listing K5 third among the five orderings, where section
1 names the bucket key and the rate limit and never names K5; the ordering that row states is right and
must not be weakened, only its wave header and its citation need the correction. And the preamble
`build-fixorder.mjs` generates, which `FIXORDER.md` carries at `:10`, says this document "records the
four that had to be reconciled by hand and the two that were wrong"; section 3 now records six, of
which two had a misnamed trigger, one was withdrawn outright and one never arrived, so that sentence
belongs to the generator's next edit rather than to a hand fix in the generated table. `HANDOFF-2.md`
section 7 likewise says both of its two corrections are recorded in section 3, where there are now
four, under a count of six rather than its four.
