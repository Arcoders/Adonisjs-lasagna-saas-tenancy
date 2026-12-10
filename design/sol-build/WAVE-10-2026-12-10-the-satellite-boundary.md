# Wave 10: the satellite boundary, and the two packages that closed

**State: wave 10 is closed by the three packages that exist, and two of the three are finished.**
Twenty-three commits from `755f6ba` to `1e4b964`, between 2026-12-06 and 2026-12-10, of which
twelve land rows, plus this record. Of the **62** `departs` rows of `CARRY-MANIFEST.md` over seven
packages, **33 have landed and 29 are pending**: `metrics` is **16 of 16**, `quotas` is **9 of 9**,
`compliance` is **8 of 12**, and the four packages that do not exist carry the other 25.
`PENDING_CEILING` is **29**, where the wave opened at 55. The user's decision of 2026-12-10 declares
the remaining four compliance rows **wave 10b** beside those 25, for the reason section D gives: two
of them need a decision about where a host declares its anonymizer and what the compliance barrel
publishes, and two wait for the consumer of WRM-05's reader. Nothing is pushed and this repository
has no remote.

**WHAT THE WAVE WAS FOR, IN ONE LINE, AND IT IS NOT WHAT THE PLAN SAID.** The plan treated 62 rows
as a carry: take a frozen body, rewrite its specifiers, land it. What the wave measured is that
roughly one row in three is a DESIGN DECISION, because the three packages were reimplemented in
November against a kernel that had deleted the things the frozen bodies reach for, and a row whose
frozen body calls a method that no longer exists cannot be carried at any level of care. Twelve rows
needed a decision of the user's. Seven of the 37 had already landed in November and nothing anywhere
recorded that they had.

**Cadence at the close**, run as ONE script after the last edit and re-run for `lint` and the two
satellite suites after the formatting repair it found. `lint`, `knip:deps`, `build:all` and
`typecheck` clean over five packages, `gate -- sol` clean, `npm run check` at **143 guards** with the
one red by declared debt and exit 0, **36 awaited** the wave that brings their subject and 22
carrying no `--self-test` of their own, sol's suite at its declared floor of five over **1253 tests**
with the five printed by name and no sixth, `npm run test:satellites` at **76 + 37 + 70 + 3201**,
`npm run test:integration` at **18 of 18** against PostgreSQL 17.3, the **34 goldens** read and
verified over 107 cross-entry rows, all **19 design gates**, `check-mutant-campaigns.mjs` at **36 and
36**, `check-worktree-eol.mjs` over **2188 tracked files** with 2176 judged as text, and the four
commands that want the frozen monorepo at `e861abd`. The carry gate reports **24 bodies reversed to
their frozen blob and 69 pairs held**, its own self-test at **88 cases** and the apply tool's at 22.

**AND THE ONE NON-ZERO EXIT PAST THE DECLARED FLOOR WAS `lint`, WHICH IS THE SAME FINDING THE WAVE 8
CLOSE MADE AND THE REASON THE CADENCE IS ONE SCRIPT.** Three prettier errors, all three in the two
specs this close had just written, which a cadence run before the last edit would have reported as
clean. `npm run test:integration` also came back exit **2** rather than a failure, which is the
difference that gate exists to carry: the throwaway cluster was not running, so it refused rather
than reporting a tier of zero. It ran 18 of 18 once the cluster was up.

## A. The two rows of 2026-12-10, and why neither was mechanical

### 1. `track_metrics_middleware`, the writer of a keyspace that had a reader and no writer

The three built-in counters, `requests`, `errors` and `bandwidth`, live under `metrics:*`, and
`flushBuiltInCounters` has read that keyspace since 2026-12-08 while nothing in this tree wrote it.
The landed `MetricsService` has one sink, `emitMetric`, and it writes under `custom_metrics:*`, which
the OTHER flush drains into a different relation with different columns. The demand was measured in
November over the frozen consumers, where eight of the nine calls are `emitMetric`, and the two
methods this middleware needs had their only production caller inside this row, so the measurement
was right about the consumers and wrong about the package.

**The user's decision of 2026-12-10 is one method over a closed vocabulary.** `BUILT_IN_METRICS` is a
three-member tuple in `src/types.ts`, the module that already declares this package's vocabulary, and
`emitBuiltIn(tenantId, name, amount)` admits nothing else, so a fourth built-in counter cannot be
emitted until the drain can read it. The two frozen names, `increment` and `trackBandwidth`, were the
alternative and were declined: two published methods for one keyspace, with the third name living in
a method rather than in the vocabulary.

**AND THE AGREEMENT BETWEEN THE SINK AND THE DRAIN IS HELD BY A WITNESS AND NOT BY A TYPE**, which is
the honest half. The drain maps a counter name to a COLUMN by comparing a key segment it parses by
position against three string literals of its own, and deriving those from the tuple would mean
editing `src/flusher.ts`, a landed row whose body rule 1 of the carry gate reverses to its frozen
blob. So the spec writes through the middleware and reads back through the drain, and the row the
flush produces is what ties the prefix, the key shape, the three names and the three columns together
in one assertion.

### 2. `enforce_quota_middleware`, a change of protocol and not of spelling

The frozen body called `consume`, one atomic check-and-increment, or `track` for its soft-warn
branch. The landed engine has neither, because it commits usage only through a `settle` on a
reservation `reserve` placed, which is MTR-01 to MTR-07's rail. **The apply tool is what said so
first**: it would have landed that body BYTE-IDENTICAL as `carried` with one specifier pair, and it
would not have compiled.

**The user's two decisions of 2026-12-10.** The hold and the settle BOTH happen before `next()`,
which reproduces the frozen semantics exactly: the request is refused before the handler runs and
charged whether or not the handler then succeeds, which is what a per-request counter means and what
a plan's limits were sized against. Holding the reservation across the handler and releasing it on
failure was measured and declined, because what counts as a failure is an invariant nobody here has
measured and a refund policy invented in passing is worse than no refund; the price is two EVALs on
the request path where the frozen body paid one, and it is the rail's price rather than this row's.
And `enforce: false` STAYS, as a catch of `QuotaExceededException` and nothing else, because the
refusal is already recorded: `reserve` announces it through its `onRefused` seam before it throws,
which is the `tenant_quota_exceeded` event this wave landed.

**THREE BEHAVIOURS CHANGE UNDER A HOST'S FEET AND ALL THREE ARE THE RAIL'S**, so the row names them
in the factory's own docblock where a host meets them rather than here. A quota name no plan and no
operator ceiling defines now REFUSES, where the frozen `getLimit` answered `Infinity` and bought
unlimited spend, and it is not a `QuotaExceededException`, so soft-warn does not swallow it. A quota
with no limit and no ceiling is `inert` and touches no store, so an unlimited plan records nothing
where the frozen `track` counted it. And a `settle` the store cannot reach answers `unavailable` and
leaves the HOLD standing, so the charge degrades to a hold the TTL reclaims rather than a commit.

## B. What went wrong first, measured rather than remembered

### 1. A plant SURVIVED, and found the witness holding another layer's control

The fifth plant on the metrics row replaced `guardedSafeIdentifier(tenantId, 'metric tenant id')`
with an absence check, so a colon-carrying tenant id runs the whole recording path, and **every
assertion stayed green**. `MetricsService.emitBuiltIn` drops an unsafe id too, so "no counter was
written" is true whichever layer dropped it, and a witness asserting only that holds the SERVICE's
control while reading like the middleware's.

The two are not the same control. The service warns; the middleware's call AUDITS a present-but-unsafe
id by tripping `guard.tenant_identifier`. The repair is not the audit, because sol publishes
`snapshotIsthmusCounters` from no entry and a satellite spec cannot read it, and publishing a counter
reader from the kernel for a test's benefit would be a seventh root found inside a satellite wave.
What a satellite CAN see is that the sink is never even resolved, so the harness counts how many
times it was asked for, and that is what moved under the plant. It is the sibling of this
repository's rule that a guard must be REACHABLE: a witness can be green because another layer holds
the property, and only a plant tells you which layer you were testing.

### 2. My own harness conflated an absence with a value, one layer above what it was testing

`roundTrip`'s third parameter carried `'tenant-a'` as a default, and the two cases whose whole
subject is that no scope was entered passed `undefined` explicitly, which in JavaScript reaches the
default. Both read `tenant-a`, both failed, and the resolver leg was never exercised at all. It is
the R6 shape of `01-diagnosis.md` inside the witness written to hold exactly that distinction one
layer down, and the repair is that the parameter has no default.

### 3. A reason word was claimed before it was measured, and the measurement confirmed it

The quotas row's `why` carries `doc-comment`, which asserts that api-extractor refuses a doc comment
the row repairs where it is written. The `@example` had been fenced preemptively, so nothing proved
the word. Unfencing it, rebuilding and running the gate reported **two** warnings,
`tsdoc-escape-right-brace` and `tsdoc-malformed-inline-tag`, both from the `{ amount: 1 }` inside the
example. A false reason word in that ledger is the shape the carry gate cannot catch, which is the
class the carry's own history records twice, so the measurement is worth the two minutes rather than
the inference. The metrics row's `doc-comment` was measured the same way and from the other
direction: api-extractor reported `tsdoc-escape-greater-than` over the frozen prose's `>=`, and the
repair rewords rather than escaping, because a backslash in a published golden is noise.

### 4. ABI-02 named a type the frozen body kept local, and `--update` is what refused

`__setQuotaServiceResolverForTests` is published by the barrel, so `QuotaServiceResolver` and
`QuotaConsumer` are named by a published signature while the frozen module declares both without
`export`. api-extractor reported `ae-forgotten-export` and `--update` wrote nothing, because a golden
carrying a diagnostic is a surface nothing watches. The row gains `forced-export`, the same word the
rate-limit row of 2026-12-08 carries for the same reason one file over.

## C. What the instruments measured about themselves

**RULE 1 AND RULE 6 BOTH HAVE SUBJECTS, AND THE NUMBERS ARE THE POINT.** The gate reports 24 bodies
reversed to their frozen blob and 69 pairs held, where the wave's first row recorded ZERO pairs and
left rule 6 with no subject at all. The closing line counts both instead of asserting them, which is
what the wave's third commit changed after the sentence it replaced went false inside one commit.

**THE NAMED EXPORT AT THE TAIL ARRIVED AND DID NOT MAKE ITS CLAUSE DUE**, which is a measured
non-event rather than a deferral. `TrackMetricsMiddleware` is a default binding the barrel publishes
with `export *`, which carries no default, so the row appends `export { TrackMetricsMiddleware }` in
the shape sol's own three middleware classes carry. The user's decision of 2026-12-06 was that rule 4
gains a `namedExport` clause so that a row whose ONLY change is that tail stays `carried`; this row
moves its imports, its service acquisition and three call sites, so it is `rewritten` three times
over before the tail is read, and a `rewritten` row admits any pair. The clause falls due on the
first row whose whole diff is that export.

**THE APPLY TOOL REFUSED ONE ROW AND MIS-VERDICTED THE OTHER, and both are the tool working.** It
refused the metrics row by name, printing the three frozen reaches it cannot derive, which is its
`kernel-api` posture. It PLANNED the quotas row as `carried` with one specifier pair, which would not
have compiled: the tool reads specifiers and cannot read whether a method still exists, and it says
so in its own header. What catches that is the typecheck, and what makes the row honest is that its
body is still a function of the frozen bytes and a pair list, applied by a script that runs the
gate's own `reverse` and demands the frozen blob back before writing anything.

## D. What no round has read, and what belongs to the user

**This wave has no round, by the user's standing decision of 2026-11-07 that ended the
round-and-record loop: "arreglamos todas y nos movemos, no mas rondas".** So everything above rests
on its witnesses and a plant each, and not on a lens having read it. This record is admitted by the
FIFTH row of `check-record-closing-round.mjs`'s `NO_CLOSING_ROUND` list rather than by a round it
could cite.

**THE SUBSTITUTE, AND WHERE IT IS WEAKER THAN WAVE 9'S.** Wave 9 committed thirteen mutant campaigns
and took `CAMPAIGN_FLOOR` from 22 to 35, so every plant in its record is one a reader can re-run with
`--only N`. This wave commits none, because no guard gained a RULE: what the rows gained are
witnesses, and the eleven plants over the two middleware rows were driven from a harness in a scratch
directory that is not committed. A reader who wants them re-run has the plant list in each spec's
docblock and the bodies to apply them to, which is wave 8's position and not wave 9's. What the
plants did buy is recorded above: one of the eleven survived, and it is the only reason this record
can say which layer the metrics witness was testing.

### The user's open items, which are decisions and not debt to close in passing

1. **The `Co-Authored-By` trailer.** Every commit of this wave carries it, because every commit
   before it in this repository does; the decision of whether it stays is reserved.
2. **The gloss of `kernel-api` against `satellite-api`.** The eleventh word was taken on 2026-12-09
   as `kernel-api`'s MIRROR rather than a third widening of that gloss, and whether the gloss widens
   instead is the question the user reserved. Both rows of 2026-12-10 use `satellite-api`, so the
   corpus for that decision is now four rows rather than two.
3. **The publication of the four events.**
4. **`entry-directories.json` per package.** The hypothetical measurement was SEVEN MFT-07 violations
   on 2026-12-09, and these two rows add to it: both middleware modules are reached by a barrel line
   whose directory `.` does not own, and the metrics module is the second such line in that package.
   Every one of those violations is the same class, a module a star does not name in a directory the
   entry does not own, and none is about a default binding.
5. **Compliance's four rows, now wave 10b.** `tenant_gdpr_anonymize` needs the host's anonymizer
   declaration decided; `compliance/index.ts` carries the publication question the user reserved; and
   `audit_immutability_control` with `controls/index.ts` wait for the consumer of WRM-05's reader,
   which the user routed to 10b on 2026-12-06 when the fourth control was applied, measured and
   reverted.

## E. What wave 10 leaves, and what reads it next

**Wave 10b is 29 rows**: compliance's four and the 25 of `webhooks`, `feature-flags`,
`impersonation` and `branding`, four packages that do not exist. Creating one is several files before
a row can land, and the recipe is now written down twice over, by the `./commands` entries of
`65f7d94` and `b13be2f`, each of which carries the full list: the `exports` key, the extractor
config, the golden, `main.ts` with `commands.json`, the build's copy step, the
`lasagnaSatellite.commands` key a host reaches it through, and the knip row.

**WRM-01's deletion half and the compliance consumer of WRM-05's reader are still owed**, and neither
is in this wave. Waves 11 and 12 cannot be done in this tree.

What this wave leaves behind that a later one should not have to rediscover is in section A: a
satellite row is not a carry row. The kernel's carry moved 279 files whose consumers moved with them,
and these 62 move into packages that were reimplemented first, so the frozen body is evidence of what
the behaviour WAS and never a body that can simply land. Twelve of the 33 needed the user, and the
three that cost the most thought, the metrics flush, the quota protocol and the built-in sink, were
each a case where the kernel had deleted the thing the frozen body reached for and the reimplementation
had measured a demand that the row then widened.
