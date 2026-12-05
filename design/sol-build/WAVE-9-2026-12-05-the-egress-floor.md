# Wave 9: the egress floor, and the invariants that were already true

**State: wave 9 is closed.** Fourteen commits from `a100db4` to `2dd23eb`, between 2026-12-04 and
2026-12-05, plus this record. All sixteen invariants of `15-egress.md`, `16-health-doctor.md` and
`17-background.md` have a mechanism, and the five escapes those documents route here are closed:
EGR-03's derived scan, EGR-04, EGR-05, EGR-06 with ZERO exceptions, EGR-07 and EGR-08 in one commit
with the engine assumption under EGR-07 observed, HLT-01 and HLT-03 together, HLT-02, HLT-04,
BGD-01 with BGD-02 and BGD-03 with BGD-04. F38, F97, F99 and F117 are repaired, and so is a fifth
escape no document names, `SafeFetchError`'s `kind` default. **EGR-01's and EGR-02's byte ceiling is
not in this wave because it fell during the AI satellite's phase B**, and what EGR-01 still owes is
one integration spec whose blocker is a certificate authority rather than a tier, which section F
carries as the user's decision. EGR-02's `guard` row stays declared. Nothing is pushed and this
repository has no remote.

**Cadence at the close**, run as ONE script after the last edit, which is the practice wave 8's
close paid for. `lint`, `knip:deps`, `build:all` and `typecheck`
clean over five packages, `gate -- sol` clean, `npm run check` at **142 guards** with the one red by
declared debt and exit 0, **36 awaited** the wave that brings their subject and 22 carrying no
`--self-test` of their own, sol's suite at its declared floor of five over **1250 tests** with the
same five names printed, `npm run test:integration` at **18 of 18** against PostgreSQL 17.3,
`npm run test:satellites` at **11 + 14 + 37 + 3201**, the **32 goldens** read and verified over 107
cross-entry rows, all **19 design gates**, `check-stubs-render.mjs` over 14 sol stubs and 12 AI
ones, `check-mutant-campaigns.mjs` at **35 and 35**, `check-worktree-eol.mjs` over **2130 tracked
files** with 2118 judged as text, and `check-carried-diff.mjs` and `check-ai-carried-diff.mjs`
against the frozen monorepo at `e861abd`. `anchor-debt.json` holds **16 rows**, unchanged from wave
8's close, `wave-edits.json` **125** where that close read 114, the anchor floor is **35** and
`CAMPAIGN_FLOOR` is **35**, up from 22. The declared-gap list is **48**: 39 `guard`, 3 `altitude`, 3
`mutant`, 2 `inexpressible`, 1 `posture`.

**THE INTEGRATION TIER IS 18 WHERE WAVE 8 CLOSED IT AT 12**, and the six are one spec,
`tests/@integration/fault_injection/advisory_lock_spaces.spec.ts`, which observes the engine
assumption EGR-07 rests on rather than asserting it: that `pg_try_advisory_xact_lock`'s two-int
form and its one-bigint form share a key space, so an allocation collision between sol and a host
is a real lock contention and not a theory.

**AND THE ONE NON-ZERO EXIT IN THE WHOLE RUN IS `npm test`, WHICH IS CORRECT AND IS THE REASON A
FLOOR IS READ BY NAME AND NEVER BY EXIT CODE.** The sol suite exits 1 on every run because five of
its failures are deliberate, so a script that took that code as a verdict would report this wave as
red and a kill of the whole guarantee tier as green. That is not hypothetical here: the repair pass
of 2026-11-06 wrote a probe which did exactly that, and it is why `summariseUnitRun` prints the
failing titles past the reporter that crashes. The five printed are the same five, so the sixth name
that this repository's documented flake produces about one run in twelve did not appear in this
one.

## A. What the wave was for, and it is not what the documents predicted

Three documents, sixteen invariants, and the reason to read this record rather than the diff is a
pattern that showed up SIX TIMES in fourteen commits and that no document anticipated once:

**AN INVARIANT OF THIS WAVE IS LIKELY TO HAVE ITS STATEMENT ALREADY SATISFIED AND NO MECHANISM
HOLDING IT THERE.** Not partly satisfied, and not satisfied by the wave's own earlier commits:
satisfied by wave 2's carry, or by a wave-3 invariant that needed the same thing for its own
reasons, and then described in an acceptance line that was false on the day it was written. The six:

1. **EGR-03** was satisfied by the carry, and its acceptance lines were FALSE. That is the commit
   that opened the wave and set the expectation for the rest.
2. **Half of EGR-04** was satisfied the same way.
3. **HLT-02** was two thirds closed before it started, one third by PLT-03 and one third by
   `DoctorContext` carrying no config at all, and the third of it that remained was a shipped
   defect.
4. **BGD-01** had two of its three sinks already carrying the entry kind, because LIF-02 and LIF-04
   needed them in wave 3. The third, the span, had never carried it.
5. **BGD-03's named subject does not exist.** `TenantSchedule` declares nine fields and not one is
   a width; `runTick` is serial and dispatch-only.
6. **BGD-04** is true of the tree and its witness is absent: the spec its mechanism names, as the
   direct assertion, was never carried.

So the working rule for anyone executing a wave after this one is the one `CLAUDE.md`'s opening
section already states and this wave measured six more times: **verify the tree before repairing
anything, and expect the gap to be the mechanism rather than the behaviour.** Writing the repair
first produces a diff that changes nothing and a guard nobody has watched fail.

The second-order finding is sharper and is about the documents rather than the code. An acceptance
line is written by the person specifying the invariant, before the code is read, and nothing in this
repository ever checks one. `build-invariants.mjs` holds that the eight fields EXIST; no gate holds
that a field is true. Six false acceptance lines in sixteen invariants is a 38 per cent error rate in
a class of claim that reads exactly like a measurement, and the honest options are the same two the
wave-8 close reached about guard case counts: a periodic re-reading, or nothing. It is named here and
not taken.

## B. Three shipped defects nothing could notice, all three in the health surface

HLT-02 is the one invariant of this wave whose remaining third was a live defect, and it was three
defects at three layers. A campaign planting at only the first would have been green over the second.

### 1. The doctor answered `ok` with zero totals when every check threw

`DoctorService` caught each check's throw, counted nothing, and produced a verdict from totals that
were all zero, which is `ok`. A host whose every diagnostic was broken got a clean bill. The repair
is a vocabulary rather than a counter: `DoctorOutcome` has `ran`, `could-not-check` and
`not-applicable`, a check returns `DiagnosisIssue[] | DoctorInconclusive`, and the normalisation
choke both routes converge on is the one place that decides. **`isDoctorInconclusive` tests the
FIELD and not `Array.isArray`**, because an empty array and an inconclusive answer are both falsy in
the shape somebody reaches for first.

### 2. `/readyz` reported `read_replicas: pass` on a host with no replicas

And it said so in a comment: `return []` under "No replicas configured, nothing to check; not an
issue". A readiness probe answering `pass` for a subsystem it never looked at is the R6 shape this
whole design is named after, sitting on the endpoint an orchestrator uses to decide whether to send
traffic. It returns `{ outcome: 'not-applicable', why: 'no read replicas are configured on this
host' }` now, and `readReplicasCheck`, the ONE site that runs a doctor check outside
`DoctorService`, maps `not-applicable` to a per-check status that abstains and `could-not-check` to
`fail`.

### 3. The verdict line printed a green `OK` beside an exit code of 1

`unconfigured` is a yellow status with a non-zero exit, and the reporter's word and tone came from a
ternary rather than from a table. An operator reading the last line of `node ace tenant:doctor` saw
`OK` while the command failed. Both now come from `HEALTH_STATUS_LABEL` and `HEALTH_STATUS_TONE`,
`Record`s over the status vocabulary, so a fifth status is a compile error at the reporter. **It was
found in passing by HLT-02's campaign and repaired in that commit**, which is why its sixth mutant
is not HLT-04's subject.

## C. What HLT-04 found: three of seven waivers were outside the type that exists to cover them

`AcknowledgementFlag` reads `Extract<keyof MultitenancyConfig, 'acknowledge${string}'>`, and three
of the seven acknowledgement flags a host can set live in the `isolation` block, so they were outside
the only type that ties a flag name to the configuration. `types/isolation_config.ts` said so about
itself, that the flag "is therefore NOT a member of `AcknowledgementFlag`, which reads top-level
keys", that two siblings are in the same position, and that nothing "ties the name to the field the
way `keyof` ties the four top-level ones".

The reason has nothing to do with the guarantees: `11-config-boot.md` adjudicated those flags'
PLACEMENT against a top-level field budget. **A budget that decides where a flag lives should not
also decide whether it is checkable**, which is the extension's own argument, and the derivation is
now a union of two `Extract`s rather than one widened `keyof`, because the two levels are two
interfaces. `scripts/check-acknowledgement-derivation.mjs` holds that BOTH halves stay derived, since
rewriting either as a literal union of today's names typechecks cleanly, keeps every current row and
silently stops covering the next flag.

**HLT-04 also declined the framework-registry extension, by measurement.** Adopting
`HealthChecks`'s own registry would lose the per-check catch and the per-check bound, which is what
`critical` and `timeoutMs` buy, and the user's decision of 2026-12-04 keeps them as a sol layer over
the framework. HLT-02's own verdict fields were inverted the same way: it read additive, and it is
additive for 42 implementations and BREAKING for 2 callers.

## D. EGR-06 closed with zero exceptions, which is what made it the hard one

Every published entry must import in a process with no application. Three modules awaited
`app.booted` at their own top level through `@adonisjs/core/services/logger`, and the `/commands`
exception the document allowed was DELETED by the user's decision of 2026-12-04: the entry closes
with no exceptions at all. The logger is acquired per method now, one line each, so every call site
below reads as it did.

It is the invariant the rest of the wave kept running into, because a module that throws `booted` in
a bare process is why no spec in this repository has ever run an ace command, which is the subject
section F hands to the user.

## E. What the instruments measured about themselves

This is the section worth the reader's time, and it is longer than the defects above because twelve
of the fifteen items are mistakes in MY OWN instruments, each found by a plant or by a gate and not
one of them by reading.

### 1. The cadence found four reds in `HEAD`, two of them not this wave's

Run as one script, as wave 8's close prescribes. `check-invariant-ids` and
`check-satellite-contract-debt` were red in `HEAD` before this wave touched them, and two more were
of my own making earlier in the wave. **That is the second wave in a row where running the cadence
as one script after the last edit found a red nobody had seen**, and it is now the single cheapest
practice in this repository.

### 2. The AI satellite typechecks against sol's BUILT `.d.ts`, so `typecheck` is blind until `build:all` runs

A kernel signature change is invisible to `npm run typecheck` until the build has regenerated the
declaration files. So the cadence's ORDER is load-bearing and not alphabetical: `build:all` before
`typecheck`, every time, or a satellite's break is reported one run late. This is the ordering the
cadence script above encodes.

### 3. Prettier invalidated a mutant anchor THREE times, and then reformatted 161 lines nobody asked for

`quoteProps: as-needed` rewrites a quoted object key the moment it stops needing quotes, which
invalidated mutant 5's needle in one campaign, a guard fixture anchored on a quoted key, and the
original lint pass. Each was re-anchored on the part of the line a formatter does not own. **The
campaign REFUSED to plant and named the mutant**, which is the posture a drifted needle should have
and which cost one run rather than a diagnosis.

Then, at BGD-02's commit, `prettier --write` on two tracked guard files reformatted 161 lines of
committed code, because **`scripts/` is not prettier-owned in this repository**: every file in it is
prettier-red at `HEAD`, `check.mjs` included, and `npm run lint` is `eslint packages`. That is the
shape `CLAUDE.md` names about a ledger hiding an invariant's edit inside a 396-line reformat, and it
was caught by reading the diff. Both files were restored to their `HEAD` bytes and the three content
edits re-applied, so the committed diff is 79 insertions and one deletion.

### 4. An intersection does not narrow a method, and fourteen specs stayed red over a type that compiled

`AiDoctorCheck` was written as `DoctorCheck & { run(...) }` to narrow the kernel's widened `run`.
**An intersection's overloads resolve in declaration order, so the kernel's wide signature won and
the intersection did nothing**, while typechecking perfectly. `Omit<DoctorCheck, 'run'> & { run }`
is the spelling that narrows. The symptom was fourteen specs failing against a type that looked
right, which is the worst possible presentation: the compiler agreed with the code and disagreed
with nothing.

### 5. The first witness for BGD-01's span was INERT, and would have read as covered

It asserted the span by calling `tracer.withSpan` with the attributes written out in the test, which
asserts that the tracer publishes what it is handed and would have stayed green with the attribute
deleted from the real call site. Driving the real site needs `runWithTenant`, which opens a tenant
connection and needs a booted application, so the span is held statically by the gate and the spec
holds the refusal event. **Which half holds which is written into the `Guard` field** rather than
left to imply that a spec covers all three sinks.

Two more corrections landed in the same spec. The dispatcher seam is a MICROTASK, so reading the
published events synchronously after the body found them empty and all three cases failed against
correct code. And `emit` drops a trip past its severity's window, so the four-kind loop arrived short
until the rate limit was reset per body.

### 6. A null arm went red on the documented floor flake, for the first time in a campaign here

HLT-02's campaign. The arm NAMES the sixth failure now instead of reporting a bare red, so the next
occurrence is a finding rather than a shrug. The flake is the one `project_sol_floor_flake_identified`
measures at about one run in twelve.

### 7. `check-queue-stays-lazy` keyed on a STRING where the rule is about a specifier

The real package refuted it on the first run: `observability/queue.ts` imports
`'../adapters/queue_bullmq.js'`, sol's own module, whose FILENAME contains the library's name, so the
one legitimate consumer of the adapter was reported as a second importer of an optional peer. The
subject is the bare specifier now, where the quotes make it exact. It is the
spelling-instead-of-a-rule class the AI rebuild's tools rail measured in two guards, arriving from
the direction where the spelling is a path.

### 8. `check-tick-fanout-derived` rule 3 was INERT, and its own campaign is what found it

**Mutant 6 SURVIVED.** It adds a fifth consumer of the operational budget in a NEW module, which is
precisely that rule's subject, and the gate reported clean because its real corpus was a list of
seven named files it never opened. **The self-test case for that exact violation passed the whole
time**, because a self-test hands `validate` whatever corpus it likes while the real run assembles
its own. The corpus is the whole of `packages/sol/src` now, and the two cases added assert the
SUBJECT rather than a violation, since a case about the violation is what failed to notice.

This is the third time this repository has measured the difference between a rule being correct and
a rule being reachable, and the first where the inert half was the corpus rather than the predicate.

### 9. A floor set from the document rather than from the tree had slack in it

`check-one-permanence-vocabulary`'s transport rule asked for at least the two transports the design
NAMES while the tree has three, so the plant that widens `JOB_REFUSAL`'s key to `string` left two
and passed over exactly the loss the rule exists to see. `TRANSPORT_FLOOR` is 3 and held in both
directions.

### 10. A guard of mine took a directory listing as its subject

`check-ai-module-collisions` rule 2 read the `diagnostics/` directory listing, so adding a type-only
module to it made the gate red over a file with no runtime export. The subject is derived through
`hasRuntimeExport` now rather than from a listing, and the suite went from 10 cases to 18.

### 11. Five invented `ai-wave-edits.json` rows, caught by rule 8

The AI checks I re-pointed were written by the rebuild's rails and have no carry row, so a
declaration naming a landed body that does not exist is a fabrication the gate can see. Removed.

### 12. A mechanical spec transform left files half-edited

`wrap_ai_specs.py` handled six of roughly twenty-five sites. Reverted with `git checkout --
packages/ai/tests/`, which **also reverted a legitimate rename** that had to be redone, which is this
repository's own rule about restoring a plant with the inverse edit rather than with `git checkout`
arriving from the direction where the uncommitted work is a repair.

### 13. One number in `a100db4`'s own message is wrong, and this is the correction

It says `invariant-debt.json`'s list "shrinks from 44 to 43" when EGR-03's `guard` row closed.
Measured from the ledger at `b2fac85` and at `a100db4`, the `guard` list went **45 to 44**. The
total declared-gap count went 55 to 54, so the sentence matches neither reading. It is a number in a
commit message, which nothing holds, and the reason it is corrected here rather than left is that
this record is the only place a reader would find it.

### 14. Two self-test assertions looked for a message the guard does not print

`'does not name the entry kind'` against a message that says `'do not name the entry kind'`. Cheap,
and worth the line because a self-test case that asserts the wrong string is a case that passes for
the wrong reason as soon as somebody reworders the message in the other direction.

### 15. A deletion mutant with no comment, and a needle that occurred 25 times

Both refused before running. Mutant 5 of `kill-bgd03-bgd04-mutants.mjs` anchored on `/**`, which
occurs 25 times in the contract module, and the campaign named itself rather than planting into the
wrong one. Re-anchored on the module's own first sentence.

## F. What no round has read, and what belongs to the user

**This wave has no round, by the user's standing decision of 2026-11-07 that ended the
round-and-record loop: "arreglamos todas y nos movemos, no mas rondas".** So everything above rests
on its witnesses and a dead mutant each, not on a lens having read it. This record is admitted by a
row in `check-record-closing-round.mjs`'s `NO_CLOSING_ROUND` list rather than by a round it could
cite, and it is the THIRD row there for a reason other than predating the rule.

**THE SUBSTITUTE IS STRONGER THAN WAVE 8'S IN THE ONE WAY THAT WAVE'S RECORD SAID IT WAS WEAK.**
Wave 8 committed NO campaign and counted sixty-five plants in commit messages. Wave 9 commits
THIRTEEN campaigns and `CAMPAIGN_FLOOR` goes from 22 to 35, so every plant in this record is one a
reader can re-run with `--only N`. That was the explicit lesson of wave 8's section F and it is the
one thing in this close that was done because the previous record asked for it.

### The user's open items, which are decisions and not debt to close in passing

1. **EGR-01's trusted-host integration spec, and its blocker is a certificate authority rather than
   a tier.** The ceiling IS witnessed against a real loopback listener. The TRUSTED-HOST route needs
   a listener holding a certificate for a hostname in `TRUSTED_FETCH_HOSTS`, which are real
   third-party API hosts, and all three ways there are refused: a certificate for `api.paddle.com`
   cannot be issued; a self-signed one needs `NODE_EXTRA_CA_CERTS` in a child process while the suite
   runs in this one; and resolving the hostname to `127.0.0.1` needs a hosts-file entry, because that
   mode is deliberately NOT pinned and therefore uses the system resolver, which is its whole
   security posture. The two honest options are a spec that spawns a child with its own trust store,
   a shape no other spec here has, or amending EGR-01's acceptance to say the trusted-host ceiling
   rides on the same `boundedBody` call the loopback hatch does. `anchor-debt.json` carries the row
   and points here.
2. **Decision 2 of `16-health-doctor.md`, whose premise is false.** Left for the user rather than
   answered on a premise that does not hold.
3. **The testability of ace commands, which is new and is this wave's doing.** No spec in this
   repository has ever run an ace command, because a command resolves its services from the
   container and needs a booted application. EGR-06 removed the module-level `booted` throw, so the
   obstacle is now the harness rather than the modules, and three of this wave's mutants are judged
   by a gate for exactly this reason. Whether to build that harness is a decision about the suite's
   shape.
4. **`check-docs-code.mjs` is still red by declared debt**, state `awaiting-subject`, and must not be
   repaired to make the run quiet.
5. **The seven items of wave 8's section F are untouched by this wave**, including WRM-01's deletion
   half routed to wave 10 and the 38 pending anchor reviews that `--accept-review` cannot clear
   selectively.

## G. What wave 9 leaves, and what reads it next

**Wave 10 is next and it is the satellite boundary arriving.** 62 `departs` rows over seven packages,
plus WRM-01's DELETION half, which the user routed there on 2026-12-01 because the AI satellite's
chain has since grown eight invariants sol's primitive carries none of, plus the compliance consumer
of WRM-05's reader. Waves 11 and 12 cannot be done in this tree.

What this wave leaves behind that a later one should not have to rediscover: the pattern in section
A, because wave 10's rows were written at the same altitude as these acceptance lines and by the same
method; the ordering in section E item 2, because wave 10 touches seven packages and will be the
first to pay for a stale `.d.ts` at scale; and the ownership question in section E item 3, because
`scripts/` holding 142 prettier-red files is a decision nobody has taken, only inherited.
