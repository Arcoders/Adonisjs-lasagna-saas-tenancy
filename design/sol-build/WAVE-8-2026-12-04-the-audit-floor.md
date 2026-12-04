# Wave 8: the audit floor, and the three defects it had already shipped

**State: wave 8 is closed.** Nineteen commits from `c19ca27` to `5081cd3`, between 2026-12-01 and
2026-12-04, plus this record. All eleven invariants of `13-audit-worm.md` have a mechanism: WRM-01's
scan, WRM-02 with a sixth verdict its own list could not have named, WRM-03 in two commits, WRM-04,
WRM-05 in two halves, WRM-06, WRM-07, WRM-08, WRM-09, WRM-10 with its backfill and WRM-11's ledger
half, which wave 4 had declared rather than landed. **WRM-01's DELETION half is not in this wave and
is not deferred by it**: the user routed it to wave 10 on 2026-12-01, because the AI satellite's
chain has since grown eight invariants sol's primitive carries none of, so deleting that fork here
would delete the better implementation in favour of the one this document is still repairing.
Nothing is pushed and this repository has no remote.

**Cadence at the close**, run as one script rather than a command at a time, which is what found the
two reds below. `lint`, `knip:deps`, `build:all` and `typecheck` clean over five packages,
`gate -- sol` clean over all five, `npm run check` at **130 guards** with the one red by declared
debt and exit 0, **37 awaited** the wave that brings their subject and 22 carrying no `--self-test`
of their own, sol's suite at its declared floor of five over **1117 tests** with the same five names
printed, `npm run test:integration` at **12 of 12** against PostgreSQL 17.3,
`npm run test:satellites` at **11 + 14 + 37 + 3201**, the **32 goldens** read and verified, all
**19 design gates**, `check-stubs-render.mjs` over 14 sol stubs and 12 AI ones with its rule 4
compiling what it renders, `check-mutant-campaigns.mjs` at 22 and 22, `check-worktree-eol.mjs` over
2083 tracked files with 2071 judged as text, and `check-carried-diff.mjs` and
`check-ai-carried-diff.mjs` against the frozen monorepo at `e861abd`. `anchor-debt.json` carries
**16 rows**, down from 19 at the wave's opening, `wave-edits.json` 114, SCP-04's ledger 43 rows over
62 call sites, the anchor floor is 34 and `CAMPAIGN_FLOOR` is 22.

**THE CLOSING CADENCE FOUND THREE NUMBERS NOTHING HOLDS, AND ALL THREE ARE IN THIS WAVE'S OWN GUARD
ROWS.** `check-no-audit-forks.mjs` runs 21 self-test cases and its register row said 16 from the day
it was written; `check-no-trigger-catalog-query-outside-reader.mjs` runs 35 and its row said 30,
which went stale in the commit that added its fifth rule; `check-config-has-reader.mjs` runs 28 and
its row said 26. All three are corrected here, and the finding is not the three numbers. It is that a
guard's case count is written in the register by hand beside a number the guard PRINTS on demand, and
nothing compares them, which is the hand-listed-scope shape `00-foundation.md` section 5 measures on
the lint file list and the same class as `README.md`'s four counts before `check-readme-counts.mjs`
existed. **The root repair is named and not taken**: holding each row's count would mean running 130
self-tests inside the cadence, where `check-api-report.mjs`'s own suite alone takes eight minutes
over 198 cases, so the honest
options are a periodic job or a stamp per guard of the kind that gate already keeps, and both are a
decision about the cadence rather than a line in this close.

**AND THE GATE THAT ADMITS THIS RECORD HAD A RED `--self-test`, BROKEN BY THE PREVIOUS CLOSE'S OWN
EXEMPTION ROW.** `check-record-closing-round.mjs --self-test` failed 29 of its 37 cases in `HEAD`,
and the cause is three days old. `validate` defaults its `exempt` argument to the real
`NO_CLOSING_ROUND`, the fixtures carry one record that list named, `AUDIT-2026-09-14.md`, and wave
5's close added a second, so from `76303db` every case in that suite carried the extra violation "the
exemption list names WAVE-5-2026-12-01-the-plugin-platform.md, which this gate did not read". **The
real run stayed green throughout, which is the worse half**: the gate was correct about the tree and
broken about itself, and this wave's row would have taken it to two violations per case. The fixtures
carry their own list now, which is VRF-02's own rule one level up, where a production constant is the
filesystem a planted input must not read, and the real list is judged by a case of its own. Two more
cases land with it, because the list's docblock promises "each with the reason its absence is
admitted" and nothing held that either, so a row with no reason is a violation rather than a
convention somebody follows. The suite is 40 cases and green. **Nothing in the cadence runs a guard's
own `--self-test`**, which this wave had already measured once from the `scripts/` side with
`check-error-codes.mjs`, so this is the second instance in one wave and the first in a design gate.

**AND `lint` WAS RED ON A LINE THE LAST COMMIT WROTE, UNDER A CADENCE LINE THAT SAYS LINT IS CLEAN.**
One prettier error in `audit_chain_writer.ts`, landed by `5081cd3`, repaired here as a reflow with no
behaviour change. What it measures is that a cadence line is a claim about the tree at the moment the
command ran and nothing ties it to the commit it is written into, so a run taken before the last edit
and a run taken after it read identically afterwards. It is the plainer sibling of this repository's
rule about a planting gate overlapping a tree edit, and the practice that catches it is the one this
close used: the whole cadence as one script, after the last edit, with every exit code kept.

**AND ONE ANCHOR ROW CLOSED THAT THIS WAVE COULD HAVE CLOSED TWO DAYS AGO.** WRM-10's `exhaustive`
anchor names `packages/sol/src/audit/worm_chain_key.ts`, `d02c037` wrote that file on 2026-12-02,
and the marker was never placed, so the row sat in `anchor-debt.json` reading "file carried and
marker pending" under a reason that says in its own words "`audit/worm_chain_key.ts` is a file this
wave writes". The marker is placed in this commit and the row is deleted. **It is the same lesson
that row's own neighbour paid for on 2026-12-01, arriving from the other side**: a declared-debt row
cannot tell a path waiting for a step from a path waiting for a marker nobody placed, and the thing
that made both findable was reading the ledger rather than running it, because a row in that file is
green by construction until somebody disagrees with it in prose.

## A. What the wave was for, in one paragraph

The audit floor was mostly built. Two chain tables exist, both carry immutability triggers, one of
them carries a hash chain, and a verifier walks it. What wave 8 measured is that three of those
pieces were held in place by text no engine in this repository executed. The owner-scoped `INSERT`
policy WRM-11's statement requires was emitted by no renderer, so under `FORCE ROW LEVEL SECURITY`
on a default host every append to either chain table was refused by row security, the one
`sol_audit_append` performs as the table's own owner included. Neither published migration stub ever
emitted `ENABLE ALWAYS`, which WRM-05's extension of 2026-09-17 asks for, so on every host that took
either migration a session with `session_replication_role = replica` rewrote or deleted a chained row
with no trigger in the way and the catalog read exactly as it had before. And `verify` read its chain
with a direct `SELECT` against a relation ISO-13 gives a per-tenant policy, so a walk on the
connection a host serves with, outside any claim, saw no row and answered `empty`, the verdict that
means the chain has none. None of the three is a design gap that this document had not thought about.
All three are defects the package shipped, and each one stood behind a control that agreed with it.

## B. The three defects, and what hid each one

### 1. The owner-scoped `INSERT` policy, which the renderer never emitted

Derived at the wave's opening in `c19ca27`, **observed** against PostgreSQL 17.3 in `f909848` with an
owner that is neither superuser nor `BYPASSRLS`, and repaired in `0e078b1`.
`_evidence/wave8-2026-12-01/RESULT.txt` is the first run, four claims red of fifteen, and
`RESULT-w2.txt` is the thirteen that hold after the repair.

**What hid it is the half worth keeping, because the repair does not reach it.** The renderer's spec
asserted the absence as CORRECT: a member of `IMMUTABLE_TABLES` gets `ENABLE` and `FORCE`, a tenant
policy `FOR SELECT`, the owner read and ISO-13's platform read, and the spec pinned exactly that set
over rendered text that no engine in this tree runs. So the control and the defect agreed with each
other and a reader of either would have found nothing. The same spec now asserts the policy's
PRESENCE over the same unexecuted text, and what holds the two together is a dated probe somebody has
to choose to run, with `README.txt` beside it as the only thing that says so.

**The measurement made the finding wider than the fix order stated it.** The `!immutable` conjunct
costs a member TWO insert routes and not one, because the same declaration on a non-member renders a
tenant policy `FOR ALL` whose `WITH CHECK` is itself applicable to an insert, plus `platformInsert`
[W1-05], so the branch narrows one policy and skips another.

Three things about the repair are decisions rather than code. `WITH CHECK (true)` is **not** a
placeholder: WRM-11 admits exactly three appends, a row of tenant A written outside any claim, a row
with no tenant, and a row about tenant B written inside tenant A's claim, so any predicate over the
tenant column refuses one of the three. It is `FOR INSERT` and **not** `FOR ALL`, which W2-11 is the
claim for: written `FOR ALL` it passes every append claim identically and hands the migration role
the chain to rewrite, which is W2-11's own subject. And the acceptance line said the direct `UPDATE`
and `DELETE` are "refused", which is true of the `INSERT` alone: row security raises `42501` when a
`WITH CHECK` fails and makes rows INVISIBLE to an `UPDATE` or a `DELETE`, so the command succeeds and
affects no row. Asserting `42501` there would have been an assertion that can never hold, read by the
next person as a finding, so W2-10 and W2-11 assert the EFFECT, zero rows changed and zero removed
with the privileges granted, for the runtime role and for the owner.

**The probe that found the hole is the one that measures it closed, read backwards, and both runs are
kept.** W1-03 and W1-04 assert that no rendered policy applies to an `INSERT`, which is the hole
itself, so the repair falsifies them: re-run after it, w1 gives two reds with its four original
findings green. That is recorded in a `README.txt` beside the two runs rather than by editing those
two claims to their post-repair expectation, which would have left the tree with nothing that says
the hole existed.

### 2. `ENABLE ALWAYS`, which neither published stub ever emitted

WRM-05's extension of 2026-09-17 asks the renderer to emit `ENABLE ALWAYS`. Both published stubs
wrote their function and their three `CREATE TRIGGER` statements by hand, which is the axis declared
twice that discipline rule 3 refuses, and `CREATE TRIGGER` gives `tgenabled = 'O'`. So this is not a
generator that was owed; it is the repair of a defect that shipped. Observed in W4-08 to W4-10 and
closed in W6-09, with the generator derived from `IMMUTABLE_TABLES` landing in `e630338`.

**Two engine facts that extension did not have**, both measured on this cluster. The replica route
needs a SUPERUSER session, because `session_replication_role` is `SUSET` and the chain table's own
non-superuser owner is refused it [W4-07, W4-21]. And a host can hand that route to ordinary
request-path code with `GRANT SET ON PARAMETER session_replication_role`, which exists from
PostgreSQL 15, which nothing in sol can see, and which `ENABLE ALWAYS` is then the only thing in the
way of [W4-22, W4-23].

**A third route is what makes the reader's shape read necessary rather than thorough.** A trigger
recreated `WHEN (false)` reads `'A'`, carries an unchanged function digest, and permits the write
[W4-16 to W4-18]. So enablement and a digest together say nothing about whether a trigger fires,
which is why the reader projects `tgtype` and `tgqual` and never a name, and why the boot refusal
names the TABLE and the COMMAND rather than the trigger: the name belongs to the generator.

**And one engine fact cost a run and is worth carrying out of this document.**
`ENABLE ALWAYS TRIGGER USER` is a SYNTAX ERROR, while `ENABLE TRIGGER USER` is legal and leaves every
trigger at `'O'`. So the only statement that returns a table to the state sol installs is the one sol
renders, which is why the fault-injection spec restores through `renderImmutabilityTriggers` and not
through a hand-written `ALTER TABLE`.

### 3. `verify` had no route to the rows, and said `empty` rather than saying so

Found by the integration tier's FIRST run on 2026-12-03 and repaired the same day in `744d743`.
`verify` reads its chain with a direct `SELECT`, and a member of `IMMUTABLE_TABLES` is reachable by
the runtime role only through ISO-13's tenant policy, which wants that chain's claim set on the
reading session. The same two rows, written by the same writer, verify `intact` with `checked: 2`
through the owner's session and `empty` through the runtime role's, whose own `count(*)` answers 0
while the owner's answers 2.

**It is WRM-02's own argument one layer out.** That invariant replaced `{ ok: true }` because the
value meaning intact was standing in for "I could not measure"; `empty` was then standing in for "I
could not see", in the same function, with a bigger vocabulary. Nothing in `packages/sol/src` calls
`verify`, so the defect lived in the published surface a host reaches and not in a path sol runs,
which is why no gate and no unit claim could see it: every unit claim runs against a fake, and a fake
hands back what it was given whatever claim the session carries.

**The empty table was not the worse half, and that is why the detection is a ROSTER rather than a
flag on the empty arm.** A session carrying ONE tenant's claim reads that chain end to end and
returns `intact` over one chain of however many exist: a green tick an auditor reads as "the ledger
verifies", reached with nothing going wrong and no budget spent, and none of the five verdicts could
contradict it. `sol_worm_chains` is `sol_worm_tail` enumerated, a definer read that names every chain
and its tail, so `empty` is now PROVEN by an empty roster, and the walk reconciles the tail it
reached in each chain against the tail that exists, because a policy can hide a SUFFIX and a prefix
verifies perfectly. The sixth verdict is `unreadable`, carrying the CHAIN KEYS and not an anchor,
since a chain it could not see has no row to name, and `42883` is read as `no-chain-route` because a
host whose install predates the function cannot distinguish the two states from the inside.

**What the repair does not reach** is a host that never runs the migration again: the roster function
arrives with `renderAuditChainInstall`, so a host that took WRM-11's migration before 2026-12-03 and
never re-runs it gets `no-chain-route` on every walk, which is the honest answer and not a working
one. The leak the roster buys is W3-09's and no wider, measured rather than argued: the runtime role
can learn how many chains exist and how long each is, and W3-11 is the bound, since the function
returns `seq` and a checksum and never the content of a row.

### And a fourth that had not shipped yet, because wave 8 would have shipped it

`CREATE OR REPLACE FUNCTION` with a different argument list does not replace anything. PostgreSQL
overloads on the argument types, so a host that took wave 4's six-argument `sol_audit_append` and
then WRM-03's migration would hold TWO functions of that name, and the old six-argument call would
resolve to the one that writes a row with no chain columns: an unchained row in a chained table,
written by the published service, with every gate green and `verify` reporting nothing, because the
row it would report is the one that looks fine. The install drops the legacy signature BEFORE
creating the chained one and the down statements drop both. **That line of section 6 exists because a
PLANT asked for it**: mutant 5 removed the drop and nothing went red.

## C. The integration tier, and what a fake cannot be made to do

`c744f34` builds the tier three acceptance lines had been naming since the document was written, as
the user's decision of 2026-12-02 states it: a thin harness, no application fixture, refusing rather
than skipping. What makes an application unnecessary is a seam sol already had. The writer takes its
database through `WormQueryClient`, two methods, so a `pg.Client` with `rawQuery` and `transaction`
spelled onto it IS a `WormQueryClient` and the REAL writer runs against the REAL engine with nothing
booted.

**`pg` is a NEW devDependency and its absence is the measurement.** Every probe under `_evidence/`
borrowed the module from the frozen monorepo through `PG_MODULE_FROM`, so until 2026-12-03 this
repository could not connect to PostgreSQL at all, and the acceptance lines that needed an engine had
no harness to be red in. The runner REFUSES with exit 2 when it cannot reach a cluster and fails a
run in which anything was SKIPPED, with no environment variable for either, which inverts the carried
arrangement `real_pg.ts` and `fault_infra.ts` describe and whose cost their own headers state in the
words "green is not the same as verified".

**Its first run found two things no unit spec could.** Sol writes its raw statements for Lucid, which
binds with `?`, so `pg` answered `42601` on the writer's own tail read; `toPgPlaceholders` translates,
skips quoted literals, refuses when the counts disagree, and admits an already written `$1`, because
its first version rejected every spec in the tier. And `verify` answered `empty`, which is section B
item 3.

**Three of my own claims were wrong and the engine said so.** A seed that was never asserted, which
is w4's lesson arriving for a fourth time: a `BEFORE UPDATE FOR EACH ROW` trigger is not consulted
about a statement that matches no row, so an `UPDATE` that changed nothing reads exactly like one the
trigger permitted. The owner's `UPDATE` is `ok` affecting zero rows and not `42501`, because `FORCE`
binds the owner and the renderer emits no policy applicable to an `UPDATE`, so no row is visible and
the trigger is never reached, while the runtime role's IS `42501`, and the difference is the
mechanism: the privilege is checked before row security. And `ENABLE ALWAYS TRIGGER USER` does not
parse, which is section B item 2's last paragraph.

**Two guards held the tier rather than the other way round, and both repairs leave it stronger.**
ISO-10's ledger read `const schema = 'backoffice'` in the fixture as a hardcoded name, so the schema
is `sol_it_shared` now and the connection name is declared once, which means every statement in the
tier has to honour a configured name it could not guess. And `check-rls-scope-choke.mjs` rule 3
refused `set_config($1, $2, false)`, copied from w2, because ISO-13 wants the literal `true`, so
`withClaim` opens a transaction and sets the claim LOCAL. A probe under `_evidence/` is outside that
scan's subject and a helper under `tests/` is not, which is the whole difference between the two
homes.

**What the tier still does not reach is an ace command.** Every command in this package
value-imports `@adonisjs/lucid/services/db`, which runs `await app.booted(...)` at module scope, so
nothing in this repository has ever EXECUTED an ace command, `sol:audit:harden` included. It is held
by the renderer's own engine measurements and by a spec over its manifest row. That is EGR-06's class
and it is wave 9's, and it is the strongest argument this wave produced for the tier it has not
finished.

**And the tier is what closed two anchor rows that had been declared debt since the invariants were
written**, WRM-10's and WRM-11's `spec` anchors, which is `anchor-debt.json` going from 19 rows to 17
and then, with the marker above, to 16. Ten of the sixteen name that same directory, so they are
writable one at a time now rather than blocked.

## D. One chain implementation with two subjects

`db19473` and `5081cd3` are WRM-03 in two commits, and the split is the invariant's own altitude
argument applied inside the package it is about. WRM-03 adds a SECOND chained relation inside sol, so
writing the lock, the definer tail read, the sequence arithmetic, the link, the bounded retry, the
roster reconciliation and the verification walk a second time would be exactly the fork WRM-01
exists to forbid. The mechanics landed once, with the ledger as the only subject and a claim that
NOTHING CHANGED, and the second commit added `tenant_audit_logs` as the second subject.

**The claim that nothing changed had three oracles**, which is what made it worth its own landing:
the nine hundred lines of behavioural claims carried from the frozen monorepo at the wave's opening,
green at the floor; WRM-08's byte golden, byte-identical and untouched, which is the one control that
sees a serialisation change; and the tier at 11 of 11 against the engine. The published surface moved
by three lines of `etc/sol.audit.api.md` and they are an addition, `chainLink`.

**What a subject may supply and what it may not is the whole of whether this is one implementation or
two wearing a parameter.** A subject names its relation, its three definer functions, its lock
prefix, its unique constraint and its column order, and it renders two things, the canonical text of
a row at a position and the canonical text of a stored row read back. It may not supply any part of
the chain's RULES: the link is `sha256(canonical + '\n' + prev)` wherever it is computed, `seq` is the
tail plus one as exact decimal text, a gap is a gap, and which verdict a state deserves is decided in
one place for both relations.

**And the link rule was going to be written twice.** `wormChecksum` takes a `CanonicalWormSource`,
which is the ledger's row and nothing else, so the first cut of the shared core restated
`sha256(text + '\n' + prev)` for itself. That is discipline rule 3's axis declared twice, in the
DEFINITION of the chain, and it was found by reading the diff rather than by a gate. `chainLink` is a
function of its own now and `wormChecksum` is the ledger's named entry into it.

**The compiler made the subject stronger than it was written.** `constraint` was declared `string`
while `retryOnConstraint` takes `PgConstraintName`, WRM-09's closed vocabulary, so it did not
compile: a second chained relation has to join that vocabulary in the same diff as its subject rather
than passing its own spelling in. That is a better rule than the one intended and it cost nothing.

**Four things about the second subject are this tree's and not the statement's**, and each is in the
code where a reader meets it. The `format` id is scoped to its RELATION, so `'1'` names two different
texts over two different column sets and the byte golden is per subject. `created_at` is INSIDE this
checksum and outside the ledger's, because this relation has one time column and the writer supplies
it: a column the database fills cannot be covered by a checksum computed before the insert, and a
chain whose time is outside it is one a superuser can re-date without breaking a link. Every nullable
field renders through `JSON.stringify`, because a bare render folds a null into the same bytes as an
actor id whose value is the four characters `null`, which a host's `resolveAdminActor` can return.
And the chain columns are nullable while the writer never produces one, which is decision 3 taken as
recommended: the chain starts at the migration, the backfill fills `chain_key` because the key is
DERIVED and therefore a fact, and one anchor row per chain records how many rows precede it.

**Decision 1 is taken in the half sol can take, and the divergence is real.** The recommendation is
best-effort with a high-severity event. What sol cannot do is swallow the failure inside `log()`,
which answers a row and so has none to return: a nullable return makes every caller handle an absence
nobody checks, and a fabricated row is evidence that does not exist. So `audit.sink_write_failed`
fires on EVERY audit append's failure rather than on one caller's, which is WRM-04's own emission
generalised, and whether the audited REQUEST fails stays the call site's, where it belongs.

**Two things the move found in the carried body.** `entryColumns` was declared and called nowhere,
which is R4 in the module this wave spent four commits inside: it built the binding record for the
direct `INSERT` the definer function replaced, and it outlived its caller. And a failure message had
been changed by accident, from "could not be written" to "could not be appended to", which four cases
match: a message that merely MEANS the same thing is a behaviour change smuggled inside a refactor
whose whole claim is that nothing changed.

## E. What the instruments measured about themselves

This is the half of the wave worth re-reading, and every item is a control that was weaker than its
own description.

1. **WRM-07's SEAM GUARD WAS KEPT GREEN BY A PATH TEST, and the file it skipped was the only one that
   could have violated it.** Rule 1 reads the value written in an `activeScope:` property position
   and cannot tell a type DECLARATION from a construction, since both match the same pattern, so it
   skipped `worm_ledger_writer.ts` entirely, which is where `WormLedgerWriterDeps` declares the
   field. The one file that could hold a construction beside its own declaration was the one file the
   rule did not read. It was found by declaring the same field a second time, in `ChainScopeDeps`,
   which the path test did not cover. The repair is a SHAPE and not a second path: `() => WormWriteScope`
   in a value position is an arrow returning a type and does not compile, so admitting exactly that
   text lets the exclusion go and rule 1 judges every file in `src`, the writer's included.
2. **`check-no-audit-forks.mjs` HAD TWO DEFECTS AND ITS SELF-TEST CAUGHT NEITHER.** Clause 1
   recognised `Array<T>`, `Record<K, T>` and the other generic spellings and NOT `T[]`, which is the
   commoner form in this corpus and the one the real fork used, so it reported nothing over 664 files
   and read as "no satellite forks this contract". Worse, the ledger was keyed by FILE while its rows
   carry a `clause` field, so the one row, admitted for clause 2 on `ai_audit_writer.ts`, silently
   excused clause 1 in the same file, which is the file clause 1's violation was sitting in. The
   exemption is per (file, clause) now, which is the correction ISO-10's ledger took on 2026-12-01 in
   the same words, and a row with no `clause` admits nothing.
3. **THE FORK THE FIX ORDER SAID DID NOT EXIST WAS FOUND BY `build:all`.**
   `packages/ai/src/audit/ai_audit_writer.ts` declared `AuditAnchorDestination` as
   `{ name, write(entry: AuditLogEntry): Promise<void> | void }`, the kernel's v1 contract written out
   again, exposed as `list()` under a docblock calling itself "the kernel
   `AuditLogDestinationRegistry`, narrowed", while `boot/ai_provider.ts:657` assigned the kernel's REAL
   registry into it. The re-point had scanned for the writer, the checksum, the verdict and the
   relation name, four names, and this is a fifth. What found it is the AI package failing to build
   the moment the kernel's return type changed, which is WRM-06's whole altitude argument arriving as
   a build error: a structural copy cannot track a contract, so a change either breaks it loudly or
   diverges from it quietly. **And the satellite's fan-out was counting a refusal as a successful
   anchor**, which was correct while `write` returned `void` and would have thrown away the control
   the kernel had just added, one package over.
4. **A GUARD WRITTEN TO CATCH A MUTANT SHIPPED THAT MUTANT'S OWN DEFECT.** Deleting the call to
   `checkImmutabilityTriggerShape` from `boot/audit_wiring.ts` left the entire suite green, because
   every verdict arm is a pure function with a witness of its own, so a host would boot with a mutable
   audit chain and nothing would say so. The rule written for it was `source.includes('checkImmutabilityTriggerShape')`,
   which PASSED over that mutant, because the import line at the top of the file still carried the
   identifier. A grep that finds the symbol proves it EXISTS and not that it is USED. It looks for the
   name followed by `(` with imports stripped now, and `callsBootCheck` is a function with four cases.
5. **TWO OF A GUARD'S FOUR CLAUSES ARE NARROWER THAN THE DOCUMENT, AND THE NARROWING IS A
   MEASUREMENT.** Written over "`code`, `sqlstate` or `constraint`" as `13-audit-worm.md` writes them,
   `check-no-bare-sqlstate.mjs` reported ELEVEN violations of which TEN were not PostgreSQL at all,
   because `code` is Node's universal error property. Declaring ten rows on a rule's first run is the
   allowlist-on-day-one shape this bundle punishes, so the subject is `sqlstate` and `constraint`,
   plus `.code` where the COMPARISON says the value is a SQLSTATE. Clause 1 is about READING a
   SQLSTATE and not about throwing one, because sol writes `USING ERRCODE = '42501'` twenty times in
   the DDL it renders and an `=` inside a template literal is not a comparison. The eleventh violation
   was real and is repaired rather than declared.
6. **AND THE SAME LESSON FROM THE OTHER SIDE: A RULE CAN BE RED ON CORRECT CODE.** WRM-05's choke scan
   written as a ban on any chain-table trigger NAME reported four violations over
   `sol_platform_designated_no_delete`, which is SCP-05's append-only guard on a relation that is not
   a chain table, and it could not have told the hardening half's generator from a consumer either.
   Rule 4 holds the enablement vocabulary against being written as a literal union instead, which is
   the one spelling that would make WRM-05's own discipline-rule-12 argument true. **Its rule 3 is an
   acceptance line turned into a rule**: a subject that is narrow only because nobody has widened it
   is held by nothing, so the gate asserts that WRM-09's catalog read reads one of the five relations
   it does not own AND that this gate reports nothing against it, which makes a widening to
   `pg_constraint` red in the same run and makes deleting WRM-09's read red too.
7. **FOUR INERT WITNESSES IN MY OWN SPECS, EVERY ONE FOUND BY A PLANT AND NONE BY READING.** Deleting
   the emission of `guard.worm_retry_unattributed` left the whole suite at its floor of five: the one
   arm of the fail posture that can degrade in silence had NO witness at all, which is the second R4
   this wave produced inside its own work after `WORM_VERDICT_KINDS`. Four tests read that counter
   now, through `snapshotIsthmusCounters().rejected`. Deleting the boot check's call is item 4. The
   nullable-render mutant left the suite at its floor because the case compared two whole canonical
   TEXTS and one field's fold was masked by the others, so **a whole-text comparison cannot ATTRIBUTE
   a fold to a field**; the case asserts per field and per renderer now, against null, the empty
   string AND the text `null`, which is the pair `String` cannot separate. And the lock-prefix mutant
   left it at the floor because the case read the SQL while the key is a `?` BINDING, so the statement
   is identical whatever the prefix is; the fake records the keys now.
8. **A FAKE THAT REACHES A GUARD CAN BE WRONG IN THE DIRECTION NOBODY LOOKS.** The fake written to
   reach the retry arm wrapped `rawQuery` and handed the transaction callback the UNWRAPPED client, so
   the writer, which does everything inside `client.transaction(...)`, was not intercepted at the one
   junction under test. It came back as four reds rather than four greens, which is the lucky
   direction.
9. **THE SEVENTH PATTERN OF ISO-10 IS A SPLIT AND NOT THE NARROWING THAT WAS PROPOSED, and the
   argument is about the granularity of an exemption.** `qualifyBackofficeTable(` carried TWO defects
   under one id: a call that goes around ISO-12's choke, which five modules do legitimately and
   declare, and a LITERAL schema passed to that call, which is ISO-10's and was excused in all five by
   the rows written for the other. Measured by planting: the two renderers of
   `immutability_trigger_ddl.ts` with the literal, and the gate reported 0 over 535 files. Narrowing
   the pattern, which a withdrawn mutant's own note had proposed, would have deleted ISO-12's subject,
   whose value today is a RATCHET. **The granularity of an exemption cannot be finer than the
   granularity of its subject**, which is the 2026-12-01 finding about a ledger entry covering every
   pattern, one layer in. **ISO-10 was paid twice in this wave and the sixth pattern is the cheaper
   half**: the discriminator for a hardcoded backoffice schema is the quoting of the SCHEMA and not of
   the table, because the qualifier interpolates both parts, so `"backoffice"."` is wrong whatever
   follows and `"${anything}"."` is right whatever follows. The trailing quote in that pattern is
   load-bearing and a false positive paid for it, on a spec where the dot was a regex metacharacter.
10. **A `hashes` ROW CAN GO STALE BEHIND AN `editorial` DECLARATION AND NOTHING GOES RED.**
    `moveVerdict` answers `editorial` as soon as a declaration pins the body's CURRENT hash, before it
    compares the ledger row, so a `hashes` row can fall behind while a declaration stands in front of
    it. WRM-05's row was stale in `HEAD` with every gate green and `--record` corrected it. The
    practice that catches it is the one the gate's own docblock asks for, running `--record` in the
    same commit as the edit and watching exactly one hash move.
11. **THE PLANT SCRIPTS CARRIED FOUR DEFECTS OF THEIR OWN, AND THE ROUND TRIP IS WHAT FOUND THEM
    ALL.** A mutant written `to: ''` applied and could not be restored, because an empty needle cannot
    be located, so the defect stayed in the tree for the next three mutants and each of their runs
    carried a red that was not theirs: **a deletion mutant's replacement has to be locatable**, which
    is a comment carrying the mutant's own number. Two mutants shared a replacement the file already
    contained, so their restores were ambiguous, which the `roundtrip` action caught before any suite
    ran. A mutant was reported ALIVE by a stale LABEL rather than by a missing oracle, because the
    test it named had been renamed after the plant was written, so **when a mutant is reported alive,
    read the label before the oracle**. And three mutants died by the wrong oracle, two producing
    TypeScript that does not compile and one naming a spec that reads import statements while the
    mutant changed a call: **when a mutant dies, check that it dies by ITS oracle.**
12. **A `$` IN THE REPLACEMENT OF `String.replace` IS A PATTERN AND NOT TEXT, and it destroyed a file
    before anything was measured.** The replacement ended in ``$` ``, which means "the portion before
    the match", so the engine inserted the first 9026 characters of `worm_append.ts` into
    `worm_append.ts`. The round trip caught it, which is what it is for, and it caught it AFTER the
    damage because the damage happens DURING the round trip. A plant replaces by FUNCTION now, whose
    return is used literally. It is the sibling of this repository's rules about a backslash in a
    heredoc and a backtick inside `python -c`.
13. **FIFTY TRACKED FILES DISAGREED WITH THEIR OWN BLOBS AND THE ONLY THING THAT NOTICED WAS A MUTANT
    CAMPAIGN.** A script that edited a ledger through `open(p, 'w', encoding='utf-8')` turned an LF
    file CRLF entire, and `git diff` showed nothing but the intended insertions, because
    `.gitattributes` normalises at commit time, so the committed state was always right and the diff
    always looked right. What broke is `check-mutant-campaigns.mjs`, which anchors four mutants on
    multi-line text containing `\n` and reads the WORKING TREE: four live mutants reported MISSING
    over code that was present and unchanged. The repair was 48 files short of the problem, so
    `check-worktree-eol.mjs` holds `git ls-files --eol` over the whole tree, with `-text` admitted by
    NAME and not by a path list, and the rule that **a script editing a tracked file opens `'rb'` and
    writes `'wb'`** is written where the next person meets it.
14. **A GUARD'S OWN `--self-test` WAS RED IN `HEAD` TWICE IN ONE WAVE, AND NOTHING IN THE CADENCE
    RUNS ONE.** `check-error-codes.mjs` pinned "it carries 39 codes" against an array of 41, derived
    twice; the number was never the property, and it is a named `VOCABULARY_FLOOR` of 30 now with
    rule 2 holding the other direction. The second instance is in a design gate and is at the head of
    this record: `check-record-closing-round.mjs` had been failing 29 of 37 cases since wave 5's own
    close added an exemption row its fixtures could not see. **The two have one cause and it is
    structural**, which is why the second was not found by having learned from the first: the cadence
    runs each guard and never each guard's suite, so a guard that is right about the tree and wrong
    about itself reads exactly like a guard that is right. The three register counts this close
    corrected are the same gap read from the register's side.

## F. What no round has read

**This wave has no round, by the user's standing decision of 2026-11-07 that ended the
round-and-record loop: "arreglamos todas y nos movemos, no mas rondas".** So everything in sections B
through E rests on its witnesses, its engine probes and a dead mutant each, and not on a lens having
read it. This record is therefore admitted by a row in `check-record-closing-round.mjs`'s
`NO_CLOSING_ROUND` list rather than by a round it could cite. It is the SECOND row that list carries
for a reason other than predating the rule, after `WAVE-5-2026-12-01-the-plugin-platform.md`, and the
alternative was the same one weighed there: a declaration naming a date nobody sat, which that gate
says in its own docblock it is powerless to detect.

**AND THIS WAVE'S SUBSTITUTE IS WEAKER THAN WAVE 5'S IN ONE WAY THAT A READER SHOULD KNOW: NO
CAMPAIGN IS COMMITTED.** Sixty-five plants are counted in the messages of nine of the nineteen
commits and five more commits plant without giving a total, every one of them applied, watched,
restored and watched again, and NONE of them is in the tree. `CAMPAIGN_FLOOR` is unchanged at 22
because wave 8 added no `kill-*.mjs`, which is why no gate noticed. What a reader can re-run is the
suites, the six engine probes under `_evidence/wave8-2026-12-01/` and the integration tier; what a
reader cannot re-run is any plant in this wave, so for sixty-five of the measurements in this record
the evidence is a commit message. That is a worse footing than wave 5's committed campaign and a
better one than nothing, and it is stated rather than left to be discovered. The reason it happened
is ordinary and is not a defence: a plant was cheapest to write beside the repair it tested and
nothing asked for it afterwards.

**The 38 pending anchor reviews are left pending, including WRM-10's `exhaustive` which this commit
adds.** `--accept-review` accepts every pending review and not only the caller's, so running it
would clear signals belonging to other waves. "Has never been reviewed" is the true statement about
these, and recording them as reviewed would be the same fabrication one instrument over.

**Discipline rule 8's fifth step has no corpus to land in.** Adding an Isthmus guard asks for a
mutant in the corpus naming it, and this wave added two guard ids,
`guard.worm_unscoped_append_refused` and `guard.worm_retry_unattributed`. VRF-01's corpus at
`packages/sol/tests/@architecture/mutants/` does not exist: it is CFG-05's declared anchor debt from
wave 2 and four rows of `anchor-debt.json`. So both ids rest on their registry rows and on the four
tests that read their counters, which is what item 7 of section E is about, and the fifth step is
owed by the wave that builds the corpus rather than by this one.

**Seven things are open and are the user's, not debt to close in passing.**

1. **The PLACEMENT of section 8's decision 7, whose premise is false.** That decision chooses between
   opt-in and opt-out for the immutability doctor check on the premise that `builtInChecks` is
   opt-in, and `boot/diagnostics_wiring.ts` registers every member of it unconditionally in the
   container factory on every host that boots the provider. So there is no opt-in register for a
   check to go in, and the nearest thing to it is leaving the check outside the list, which is not
   opt-in but NO CONSUMER, which is the R4 the second panel called fatal against the first draft of
   that invariant. The check is IN the list. The placement is reversible by the user; the premise is
   not. **`16-health-doctor.md`'s own decision 2 rests on the same false premise and is wave 9's to
   correct.**
2. **`audit.sink_unavailable` has no registry row.** `02-boundary.md` asks for a new entry at high
   severity, and this wave used `audit.sink_write_failed` instead, with the reason written at
   `audit_log_service.ts:183`: WRM-04 had already declared that row and a second id for the same
   condition is two places to be wrong. Whether that document accepts the substitution or wants its
   own row is its decision and not this wave's.
3. **`bypassStorage.run(` has no guard and no spec.** Its altitude is a scan in `scripts/` with a
   register row, and nothing in this wave wrote one.
4. **`wave-edits.json` carries one `wave` per file**, so wave 8's edit to `isthmus/registry.ts` lives
   in the PROSE of a wave 3 row rather than in a field. The ledger's shape is what would have to
   change.
5. **Two carried modules still have no witness**, `scope_bypass_audit.ts` and `bypassStorage`. The
   third, the WORM writer, got its spec in `ef8d232` by carrying the one the frozen monorepo has.
   `CARRY-MANIFEST.md` has no row for any test file, because wave 2's carry subject was `src`,
   `configure.ts` and `stubs/`, so **nothing in this repository can say which other modules arrived
   bare.**
6. **A SIXTH FLOOR NAME APPEARED ONCE AND IS REPORTED WITHOUT ATTRIBUTION.**
   `a body past the ceiling is refused with kind too-large`, from `safe_fetch_ceiling.spec.ts`, went
   red during the run of a mutant whose subject is a `case 'R':` arm of a doctor check with no
   relation to `safeFetch`. Once in twelve planted runs, zero in six clean ones. That is not
   attribution and is not claimed as one: that spec opens a real server on an ephemeral port and
   writes past a ceiling. It is a DIFFERENT name from the one known flake, and it is written down so
   the next sixth name is a measurement rather than a shrug.
7. **The AI rebuild's D13 decision 1 is still open and no rail will carry it.**
   `ai_chat_controller.ts:1368` wires the reroute permission to `true`, three documents point at that
   line, and it is not one of the 183 anchored locations, so no rail ever covered it.

## G. What wave 8 leaves, and what reads it next

**WRM-01's deletion half is wave 10's**, with the AI satellite's chain carried as the declared row in
`packages/sol/audit-forks.debt.json` until then, so a NEW fork is red while the existing one is named
with its owner. The honest unification is sol's primitive growing what that rail proved necessary and
the satellite then composing it, which is a wave of its own.

**WRM-05's compliance consumer is wave 10's too**, which is why demand row 10 is routed `partial` and
not closed: sol can publish the reader that makes the control able to be right and cannot make the
control use it. Between now and that wave the reader's only guaranteed consumer is sol's own doctor
check, which every host that boots the provider registers and which only a host that RUNS the doctor
reaches.

**Three things WRM-03's landing does not reach**, and all three are stated in the invariant rather
than here: a host that never runs the backfill keeps a table with no chain columns, where the append
fails at the database naming a column that does not exist, which is loud and not working; the
pre-chain rows of a host that DOES run it are unchained by decision 3, so the chain's guarantee
begins at the anchor row and the prefix is protected by the triggers alone; and the chain says
nothing about a row nobody tried to write.

**Ten of the sixteen remaining `anchor-debt.json` rows name
`packages/sol/tests/@integration/fault_injection/`**, which `c744f34` created, so each is now a spec
somebody can write rather than a tier somebody has to build. Two of them carried a reason saying the
tier does not exist, which was true when it was written and false from 2026-12-03; both reasons are
repaired in this commit, and the lesson is the one the WRM-10 marker pays for at the top of this
record: a ledger's prose is the part no gate reads.

**What is next is sol's own wave 9**, which `20-execution.md` sizes at sixteen invariants over three
documents, eight EGR, four HLT and four BGD, less the byte ceiling of EGR-01 and EGR-02 that fell
during the AI satellite's phase B. EGR-06 is the one wave 8 kept running into: a module that throws
`booted` in a bare process is why no spec here has ever run an ace command. After it, wave 10 is 62
`departs` rows over seven packages plus the two items above. Waves 11 and 12 cannot be done in this
tree. Nothing should be pushed without the user's word.
