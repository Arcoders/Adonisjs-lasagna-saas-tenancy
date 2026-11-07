# Closing round over `f19aa7f`, the twenty-one roots of the round of 2026-11-06

You are one of four lenses. This is a **behaviour-only** round over a repair pass that closed the
twenty-one roots of the round of 2026-11-06. The pass is ONE commit, `f19aa7f`, 41 files, 3695
insertions, not pushed. Your job is to find a concrete sequence of events in which the system **as
built** does something wrong.

This is the **fourth** iteration of this loop (4, 5 and 6 November). It only continues because every
round so far has come back dirty: 27 findings, then 20, then 21, and in two of the three the repair
pass had CREATED defects of its own. A clean round ends the loop and lets the record land. Do not
try to come back clean, and do not pad: a retraction is worth as much here as a finding.

Everything below was measured, not assumed. Where a number appears, it came from a command.

## Your worktree

Your worktree is named in your own assignment. It is a detached checkout of `master`'s tip, with
`node_modules` junctioned from the real tree and `packages/sol/build` already built. **Work only
inside your own worktree.** Never touch `C:\LASAGNA`, never touch another lens's worktree, never
commit, never push.

Verified before you were started, so you do not have to:

- All five trees (main plus four worktrees) hold the same line count over the subject files, at the
  same HEAD, with no dirty subject paths. The number is in your assignment.
- `node` resolves **v24.15.0** in every worktree. This matters: there is a stray `node` v24.1.0 in
  `C:\Users\abdou\node_modules`, Node's resolution walks UP the tree, and 33 guards here test
  `import.meta.main`, which does not exist before 24.2.0. A worktree under the home makes
  `npm run check` exit 2 **having examined nothing**. That is why these worktrees are in
  `C:\lasagna-round` and not in the scratchpad or under the home. If any guard prints little and
  exits 0 or 2, ask the failing process for `process.execPath` before believing anything.
- `npm run build:all` has already run in your worktree, exit 0. `check-api-report` judges built
  declarations, so without a build it is red for the wrong reason. Do not rebuild unless you changed
  source, and if you do, restore the source and rebuild before you finish.

## The subject

**Primary: `f19aa7f`, 41 files.** Read the commit message in full: `git show --stat f19aa7f`. The
message is the **claim**, and a claim is what you are testing. It closes twenty-one roots and names
five things the pass got wrong first, which is the list to assume is not exhausted.

**Secondary, and smaller: the test-harness instrument committed just before the round.** Two files,
`packages/sol/tests/helpers/runner_logic.ts` and its spec. It makes the runner print the TITLE of
every failed test, read from japa's `getSummary().failedTestsTitles` in the runner's `.finally`,
past the reporter that crashes. It exists because the floor of this suite flickered from five
failures to six on a clean tree, was measured four times, and could not be identified. It is in the
subject because a pass that reviews only other people's work is the habit this loop exists to break.
Attack it: can the tally line and the names disagree, can a failure reach the process without a name,
and does the count a reader greps still mean one run?

## Behaviour only. These findings are FORBIDDEN

Do not report, and do not spend time on:

- wording, house voice, em dashes, comment density, naming, formatting;
- counts, citations, cross-references, document numbering, invariant-ID spelling;
- whether a design document matches the code **in prose**;
- test naming, test organisation, missing coverage as such, evidence-script style;
- anything under `design/` except where a committed artefact is the **input to a running gate**;
- "this should have a spec" as a finding on its own. A missing witness is reportable **only** when
  you can show the control it would have witnessed is broken or deletable.

One thing only is wanted: **a concrete sequence of events in which the built system does something
incorrect**, with the route named, and reproduced if a reproduction is possible in a process with no
database.

Three invariant bodies are KNOWN to describe behaviour this pass moved: ISO-06's fail posture,
SCP-01's mechanism, and SCP-04's compare. Those three are already owed a correction and are NOT
findings. A fourth such divergence IS a finding, but only if the CODE is wrong, not the prose.

## RED ON PURPOSE. Do not report these and do not fix them

- **5 failures in `packages/sol/tests/@guarantees/isolation/unit/isolation_provider_wiring.spec.ts`.**
  That is the declared floor, and the suite exits **1 on every run** because of it. The five titles
  are now printed by name; your assignment carries the exact baseline line.

  **THE FLOOR NO LONGER FLICKERS, AND THAT IS NEW AS OF THIS ROUND.** Previous briefings in this
  series told you that if you read exactly 6 you should re-run before concluding anything, because a
  sixth failure appeared about one run in four and nobody knew which test it was. It is now known.
  Measured on 2026-11-07 over 10 full runs of `f74a0ad` with the title instrument applied: the five
  floor failures appear in 10 of 10 runs, `finding 10: a statement inside an EXPIRED scope is refused
  on the relation route` appears in exactly 2, and no other title ever appears. That case carried
  `horizonMs: 1` and `f19aa7f` raised it to 50, so the flake was already fixed by the pass you are
  reviewing. At this HEAD the suite has been run clean at five repeatedly and that one group hammered
  on its own.

  **So a SIXTH name is now a real finding, and you should report the name rather than re-running it
  away.** This is the one place where this round is on firmer ground than the three before it: the
  floor is an oracle again, which is what makes a plant that survives mean something.
- `check-docs-code` is red by declared debt.
- `check-traceability.mjs` **refuses with exit 2** by design: its source does not exist. Not a bug.
- `npm run check` is exit 0 with one guard red by declared debt.

## Measured traps. Each of these has already produced a false reading in this repository

1. **An exit code is not a suite.** The suite exits 1 always. A mutant is dead when the failure
   **count rises above the floor**, not when the command fails.
2. **Count runs with `grep "sol test harness"`**, never by counting error blocks. Japa's error
   printer crashes in this tree after four or five blocks and takes its own `Tests N failed` line
   with it: `grep -cE "^> "` once answered 5 on a run with 17, and twelve red tests survived a whole
   cadence. The harness line is one per run; the per-failure names carry a DIFFERENT marker,
   `sol failing test:`, so grepping the tally still counts runs.
3. **The harness line goes to stderr.** Put `2>&1` **inside** the command, before any pipe.
4. **`AI_AGENT` is set here, so japa picks the `dot` reporter** and prints no per-test lines. You no
   longer need to unset it to list failures: `npm test 2>&1 | grep -E "sol test harness|sol failing test"`
   names every one.
5. **To attribute one failure**, run its group alone: `npx tsx bin/test.ts --groups="..."`. The
   harness **rejects `--files`** on purpose. If you enumerate group names with a regex, do NOT use
   `test\.group\(['"][^'"]+`: it truncates any name containing an apostrophe, and
   `ISO-09's catalog GUC guard, armed` reads as `ISO-09`, so the sweep runs a group that matches
   nothing and reports only the floor. That cost a day. There are **93** `test.group` calls and
   **91** distinct names; a correct sweep sums to the full suite total.
6. **Never run a mutant campaign** in this round, and never put one behind `timeout`. A killed
   campaign leaves live mutants in the working tree and every gate reads them green.
7. **No heredocs and no `node -e` with shell quotes.** The shell's backslash handling here has turned
   such a fix into the exact defect it was fixing, three times now. Write a `.mjs` file and run it.
8. **A deletion note goes in `//`.** A `/** */` block becomes the doc comment of the next
   declaration.
9. **Never read a gate through `| tail` or `| head`.** You get the pipe's exit code.
10. If you plant anything, restore it with `git checkout --` and **verify the restore by re-reading
    the count**, then say in your report that you did.

## Where to look first, and why. This order is not arbitrary

### 1. The class that has bitten in all THREE rounds: a control whose scope widened and now refuses something that worked

Finding 20 of the round of 2026-11-05 was this, and it **recurred inside the repair pass for it**.
It is the single most likely place for a new defect. This pass widened five controls:

1. **SCP-01's horizon now goes per PLANE, with the central plane exempt.** It was unconditional on a
   patch to Lucid's prototype and refused a host's own `Order`. Walk the other direction now: which
   plane does a host model get when it declares none, and is there a read that SHOULD be refused and
   is not?
2. **The per-statement compare now reaches a transaction with NO brand**, through
   `knexTransactionOfBuilder`, because `Model.useTransaction(plainTrx)` escaped it while
   `Model.query({ client: plainTrx })` was refused.
3. **`ConnectionLru` gains a REQUIRED `resource` option**, so its three call sites moved together.
   BullMQ handles own an ioredis connection and no database connection and were being counted
   against PostgreSQL's `max_connections`.
4. **The derived connection ceiling gains a fourth verdict, `unservable`, which installs NOTHING.**
   A ceiling at or below `INFRASTRUCTURE_CONNECTIONS` made `atOrOverCeiling()` true for ever, so a
   node booted clean and refused every tenant connection for the life of the process. On a stock
   PostgreSQL, eleven nodes derive exactly 3.
5. **`uninstall_tenant`'s `deleted` stamp now runs BEFORE `driver.destroy(tenant)`.** The old order
   left an `active` row whose schema was gone.

For each: walk a host that worked before the commit and ask whether it still works. A refusal that is
correct for sol's own models may be wrong for a host model that has nothing to do with tenancy. And
for 4 and 5, ask what the NEW order or the new verdict costs: an answer that installs nothing, and a
stamp written before the work it describes, are each a new state a host can be in.

### 2. ISO-05 and ISO-06 moved from provider `boot` to provider `ready`, and the window is DECLARED

`deriveScopedRelations(registeredModels())` ran in `boot`, where no host model has registered yet, so
the two controls verified sol's own two chain relations and never a host's. The choke moved to
`ready`. The price is written in the code: `app.start(cb)` awaits `warmUp()`, then `cb()`, then
`providersManager.ready()`, **so `ready` runs after the HTTP server is listening**. A request
arriving between the listen and this await meets an unverified relation.

**Attack that window.** The commit calls it milliseconds and says the refusal still takes the process
down. Both halves are claims. Can a request be served in it? What does a host see if the refusal
fires after the server has accepted connections? Is there a route that reaches a tenant relation
before `ready` completes? The stronger shape, arming the derivation and running it from the first
tenant connection, was named in the code and NOT taken, days before a publish; if you can show the
window is bigger than milliseconds or reachable on purpose, that decision changes.

### 3. The three new or changed instruments. Each was watched going red against its own plant; break it ANOTHER way

A gate that reports green over a hole is this repository's worst defect class, and TWO gates in this
very pass were found reporting green over their own subject. These three are new or changed here:

- **`scripts/check-sql-placeholders.mjs`**, new, 36 self-test cases, 138 literals measured. It
  refuses a `$n` placeholder in any SQL literal outside a dollar-quoted body and holds a statement's
  `?` count against its caller's bindings array where both resolve to literals in one file.
- **`check-rls-probe-choke.mjs`'s `skippable` rule.** Rules 2, 8 and 9 counted calls and asked
  whether each was nested; ONE early `return` above `installStatementGate(drivers)` left all three
  green with every per-statement control disarmed and the suite at its exact declared floor. A
  preceding statement that can return or throw now makes the call skippable.
- **`check-config-has-reader.mjs`'s per-object reader.** It counted the name of EVERY property
  access and the first dotted segment of EVERY string, so a published block went unreported whenever
  its name collided with something unrelated; an unread block renamed `label` passed.

For each, the question is not whether it passes. It is whether you can **plant the defect it exists
to catch and watch it stay green**. The author already watched each go red against one plant, so
repeating that proves nothing: find the shape the rule does not see. Its own `--self-test` is also a
subject; a self-test that runs on import, or that reads an exit code as a suite, has happened here.

### 4. Two premises that support code and came from reading an installed dependency

If either is false, there is code here that is wrong.

1. **knex marks a transaction client with `transacting = true`**, read at
   `node_modules/knex/lib/execution/transaction.js:348`. `knexTransactionOfBuilder` rests on it. Is
   the mark on every transaction client a host can produce, including a nested one, a
   `transactionProvider()`, and one from a different knex instance or version?
2. **`AsyncLocalStorage` propagates the context across an `await`.** The pivot gate's docblock
   previously explained its own correct ordering with the false reason that a read after an await
   sees the scope a microtask later. The repair asserts the opposite. Check the actual behaviour, and
   check whether any OTHER code in the pass depends on the retracted belief.

### 5. Five of the pass's own fixes or witnesses were wrong, and the author names them

Assume the list is **not exhausted**, and check **how each witness saw its control fail**. The five:
a fabricated "measured at 196" in the new gate's docblock when the reading is 138; a spec asserting
a `RAISE NOTICE` spelling that the repair removed, whose failure the author read as the documented
flake; a `subject` CTE that `check-tenant-keys.mjs` refused because it re-derives the body by
substitution; a config-reader plant that went red for the WRONG reason, which is a plant proving
nothing; and a recommendation to revert `e8cecf7` that was wrong because its arithmetic was correct.

**A plant that SURVIVES is usually the witness's fault, not the fix's.** When you check a witness,
ask what it would do if the control were deleted, and prefer running that to arguing it.

## What your report must contain

Write it to the path your assignment names. Structure:

1. **Findings**, numbered. For each: a title; the route, as a sequence of calls a host makes; the
   file and line; whether you **reproduced** it and with what command and output; and
   **BLOCKING** or **NON-BLOCKING**, where blocking means a real host is broken, insecure, or
   refused, and non-blocking means a mechanism is weaker than it claims but no host is currently
   harmed.
2. **Arguments you RETRACTED.** This section is required and is worth as much as the findings. Say
   what you suspected, what you measured, and why you dropped it. A previous round in this series
   retracted 46 arguments, and four lenses have previously cost this project unnecessary repairs for
   want of this section.
3. **What you could not reach**, in one short list: what you would have tested with a database, a
   second process, or more time.

Do not fix anything. Do not edit any source file except to plant and restore. The decision on every
finding is the user's.
