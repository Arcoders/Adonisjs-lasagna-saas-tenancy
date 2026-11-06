# Consolidated behaviour-only closing round over the repair of the twenty blockers

You are one of four lenses. Read this whole file before you look at any code. Your own scope
arrives in your prompt and names a different part of the subject from the other three.

## The subject

`C:\LASAGNA` is Lasagna, a multitenancy package for AdonisJS built around a kernel called **sol**,
in `packages/sol`. PostgreSQL only, AdonisJS only.

On 2026-11-04 a closing round over waves 3 and 4 raised 27 findings, 20 of them blocking. The worst
said that a host installing sol as documented would not boot, and that the two mechanisms doing the
most work could both be deleted with every guard, the typecheck and the suite green. The owner
decided to fix all twenty and run the deadline, with **one consolidated round at the end over the
whole set of repairs** rather than one round per edited invariant body. **This is that round.**

The subject is the nine code commits `43c9aa8..HEAD`:

    783abe0  audit: sol's two chain relations reach the derivation, the default plan's order
    3ab445e  isolation: the derivation's argument list, and ISO-12's registration gets a witness
    7af5682  scope: SCP-04's platform widening, SCP-01's horizon, the expired session
    45785bd  scope: the per-statement checks move to Lucid's query-builder prototype
    73ab9e8  isolation: the absolute ceiling stops granting on a shed that has not happened
    ec1d006  isolation: the derived ceiling counted in sockets, retried when the server was away
    89595c3  models: the default authoring form gets a query surface
    4ecdb93  scope: a healthy tenant refused by a narrow door, and withTenantRls's own spelling
    044cf63  secrets: the satellite boundary, and two dead plan types leave the published surface

90 files, 6,305 insertions, 915 deletions, 37 source files, 18 spec files, 8 scripts, 12 new files,
nothing deleted. Two further commits, `7021e03` and `1d4e5f1`, touch only `CLAUDE.md`.

**All nine are already committed and nothing is pushed.** `git log --oneline 43c9aa8..HEAD` in your
worktree lists them with a sentence each, and each message carries what it changed, what it measured
and what it got wrong first. **Those messages are the only record this pass has**, because the gate
`check-record-closing-round.mjs` refuses a record that does not declare a sat round, so the record
and this round land together or not at all.

**"Closed" is not "reviewed".** Nobody adversarial has read any of it. Read the commit messages for
intent, then go and find out whether the code does what they say.

## Where to look first, in this order

1. **`044cf63` is the one commit whose subject the 4-nov round never saw at all.** It is not a
   blocker's repair: it answers a question the owner asked afterwards. It touches the **published
   ABI** (`PlanDefinition` and `PlansConfig` are deleted from `/types`, seventy lines), adds a gate
   and a ledger that did not exist, and adds a registration seam for satellite-owned encrypted
   columns. It is the least-reviewed thing in the tree.
2. **The instruments are subject, not just the code.** Three probes written during this pass
   **reported green over real holes**, each from a different mistake, and they are listed under
   "What this pass got wrong about its own instruments" below. If a commit message says "I watched it
   fail", go and check **how** it watched.
3. **The class of finding 1 may not be exhausted.** Three of the four new blockers that turned up
   *while* the twenty were being fixed were that same class: the default migration plan did not run,
   in three different ways, and its own spec asserted the dependency backwards.
4. **One of the four new blockers was created by one of the fixes.** Assume there may be a fifth.

## Your worktree, and the tree you must not touch

Your prompt names a worktree path under `C:\lasagna-round\`. It is a detached checkout at
`1d4e5f1`, **verified by line count** before you were started: 90 subject files totalling 33,276
lines and 384 source files totalling 48,437, identical to the reference tree, with both
`node_modules` trees junctioned in and `npm run build:all` already run for you.

**`C:\LASAGNA` itself is off limits.** Do not read-modify-write anything there, do not run any
command with it as the working directory, and do not run a command that writes anywhere outside your
own worktree and your own scratch files.

**Do not create worktrees of your own, and in particular never under `C:\Users\abdou`.**
`C:\Users\abdou\node_modules\node\bin\node.exe` is a stray `node` package at **v24.1.0**, and Node
resolution walks up, so npm running a script from anywhere beneath the home directory puts that
binary on PATH. Every guard here tests `import.meta.main`, which does not exist below 24.2.0, so
`npm run check` there exits 2 having examined nothing. That is why these worktrees sit on
`C:\lasagna-round` instead. Measured today; it is not a finding about the nine commits, and the
reference tree at the same commit is unaffected because `C:\LASAGNA` is not under the home directory.

**Forbidden outright, in any form, anywhere:** `git checkout`, `git restore`, `git stash`,
`git reset`, `git clean`. Not with a path, not without one, and most of all not with `.` or `-A`.
This is not a style rule. On 2026-08-29 a panel agent on this repository ran `git checkout -- .`
believing it was in a scratch directory and destroyed eight unstaged files that had never been
indexed, so there was no blob to recover and no transcript that had read them. They are still gone.
If you believe you need one of those commands, stop and say so in your report instead.

You may freely create and delete files **inside your own worktree** and inside your scratch
directory. If you plant a mutation to test whether a witness bites, plant it in your worktree, and
you do not need to restore it afterwards, because the worktree is disposable. Say in your report
what you planted.

## What a finding is, and what it is not

**Behaviour-only.** Your single job is to produce **a concrete sequence of events in which the
system as built does something incorrect**. A host of a named shape, a request or a command, a
sequence of calls, a state the host is really in, and the wrong outcome.

**Forbidden to you, by writing, and a report containing these is a worse report:** wording, prose
quality, house voice, em dashes, naming, citations, counts quoted in prose, documentation,
comments, docblocks, coverage percentages, type-level tidiness, "there is no test for X" taken as a
finding in itself, doubles and mocks, the design documents' own accuracy, and the evidence scripts.

"There is no test for X" is not a finding. Go and find out whether X is actually broken. If it is,
the finding is X, and the absent test is one sentence of context inside it.

The one exception to "no instruments": if you find that **a guard or a witness in this tree passes
while the thing it exists to catch is present**, that is behaviour, and it is one of the most
valuable findings you can bring. Demonstrate it by planting the defect and showing the guard still
green. That is different from "this guard could be better tested". Given item 2 above, this is a
first-class target in this round rather than a footnote.

## How to establish a finding

1. **Reproduce it before you write it up.** Run something. Paste the command and its real output.
2. **An empty grep proves nothing until you have shown the search works.** Before concluding "there
   is no check for this", grep a symbol you know exists and show that hit. A whole round once came
   back green and empty because its greps ran against a tree that did not contain the code.
3. **Adjudicate by running, not by reading.** On the 4-nov round three findings changed the moment
   they were measured, and 22 arguments died on contact with a measurement.
4. **An exit code read off a pipe is the pipe's exit code.** Never `node x.mjs | tail`. Redirect to
   a file, read `$?` on the next line, then read the file. This has produced a false green here more
   than once.
5. **A failure count in this repository is read with `grep "sol test harness"`** on the suite's
   output, never by counting error blocks and never from the exit code. Counting blocks once
   answered 5 over a run with 17.
6. **The harness line goes to STDERR.** If you capture the suite from a script, put `2>&1` *inside*
   the command or you will read "there is no harness line" and conclude nothing ran.
7. **Never import a mutant campaign module**, not even to read its list of mutants: the runner is
   top level, so an `import()` starts the whole campaign. Ask it with `--dry-run`.
8. **No heredocs and no `node -e` with shell quotes.** The shell's backslash collapsing has turned
   such a fix into the exact defect it was fixing, and a `grep -c` written that way answered 383
   where Node measured 24. Write a `.mjs` or a script file instead. Forward slashes in any path that
   goes through the shell.
9. **Do not touch the tree while a campaign, a generator or a `git diff` is running.** That produced
   a file-locking error here on 2026-11-04. The rule is not "do not edit the file under test", it is
   "do not touch the tree".

## What is already known, and is not a finding

These are deliberate. Reporting them as findings costs you credibility on the rest of your report.

- **The suite has a floor of 5 failures**, all in
  `packages/sol/tests/@guarantees/isolation/unit/isolation_provider_wiring.spec.ts`. They are five
  wave-1 specs the repository's owner decided to leave red. The measured count at `1d4e5f1` is
  **`597 tests, 592 passed, 5 failed`**, and the suite **exits 1 on every run** because of them.
  **A mutant is dead when the COUNT RISES above the floor, never because the exit code was nonzero.**
  That trap caught this pass's own probe: it read `exit !== 0` as "something saw it" and printed that
  three confirmed holes were all caught when none of them was. It **flakes to 6** on Windows timing;
  if you read exactly 6, run it again before you conclude anything.
- **`check-docs-code.mjs` is red** and says so out loud: no documentation fence imports
  `@adonisjs-lasagna/*`, so its rule checked nothing, and it reports that rather than going green.
  This is the one red in `npm run check`'s "24 guards, 1 red by declared debt".
- **`check-traceability.mjs` refuses with exit 2.** The source file it wants does not exist anywhere
  on this machine. It refuses rather than failing so that "I could not see the source" stops being
  the same answer as "I saw it and coverage is missing". Conto and billing are deferred.
- **Run `npm run build:all` before `npm run check`.** It has been run for you, but if you rebuild or
  edit, note that `check-api-report.mjs` judges built declarations and is red for want of a build.
  Measured today: without a build `npm run check` exits 1 naming that guard; with one it exits 0 at
  24 guards. That red is an artefact of build order, not a defect.
- **The fault-injection tier does not exist**, and seven `spec` anchors are declared debt in
  `design/sol-build/anchor-debt.json` waiting for it. Everything it would witness is a property of
  PostgreSQL. **There is no PostgreSQL in this environment and you cannot start one.** So: where
  your claim depends on what the engine really does, say exactly that, mark it *not judged*, and give
  the query a reader could run. Do not dress a reasoned claim up as an observed one. A design
  document in this bundle once wrote a definer function "of the same shape" as one that had really
  been observed, and two panels read past the defect because the sentence sat among real observation
  markers.
- Eight ledgers carry declared debt that only shrinks: `anchor-debt.json`, `invariant-debt.json`,
  `raw-transaction.debt.json`, `abi-foreign-types.json`, `isolation-axis.debt.json`,
  `entry-directories.debt.json`, `backoffice-sweeps.ledger.json`, `wave-edits.json`, and this pass
  added `departed-relations` debt in `scripts/`'s own ledger. A row already in one of those is
  declared debt, not a discovery. A subject that **should** be in one and is not is a finding.
- **Four items of debt this pass named out loud**, in its commit messages, and which are therefore
  not discoveries: ISO-12's call-site control has no anchor naming it; `--with=audit` publishes a
  migration the default plan already publishes, harmless because `filterAlreadyPublished` skips it;
  a seen-and-unfixed flake in `a connection a live scope holds survives cap pressure`, whose fixture
  seeds `evictionGracePeriodMs: 0` against a real clock; and the append route covers one chain table
  while `worm_ledger` has its own writer declared in `AUDIT_APPEND_COVERS`. If you can show one of
  these is **worse** than its description says, that is a finding.

## What this pass got wrong about its own instruments

Read this before you trust any witness in these nine commits. Each was a different mistake.

1. **The floor read as a kill signal.** A probe took `exit !== 0` as proof a plant had been seen.
   The suite exits 1 always. It printed that three real holes were caught when none was.
2. **A plant on a non-unique anchor.** `reason: admission,` occurs twice in the same function, in
   the isthmus event and in the exception; `String.replace` took the first, so the plant changed the
   event and left the exception correct, and the witness stayed green for a good reason.
3. **A plant that disarmed half a mechanism.** It removed a mixin's return annotation but left the
   cast, and TypeScript inferred the return from the cast, so nothing changed. That is how the cast
   was found to be unnecessary and to be standing in front of a check the compiler was willing to
   make.
4. **A test-only reset landed in the published ABI.** `__resetSecretColumnsForTests` was written
   beside the public functions and the golden published it from `/secrets` on the next run. The
   convention is that state moves with its mutator into an `unpublished/*_seam.ts`.
5. **A `/** */` deletion note became another declaration's doc comment.** The note explaining the two
   deleted plan types sat directly above `export type ReadReplicaStrategy`, so api-extractor read it
   as that type's documentation and published a paragraph about two dead types as the doc of a replica
   strategy. **The golden showed it only as a lost `(undocumented)` marker**, which is how close it
   came to passing.
6. **A probe read "no harness line" as a baseline of zero.** See rule 6 above.

A model fixture placed in `tests/fixtures/models/` also moved an expected set instantly, because
ISO-05's source scan walks that directory. **That directory is a subject, not a scratch pad.**

## Commands that work here

Node is 24.15.0 and the floor is 24.2.0. **If a gate prints nothing and exits 0, check your Node
version before believing it.**

From your worktree root:

    npm run build:all            # already run for you; two gates judge the build
    npm run typecheck
    npm test                     # then grep "sol test harness" on the captured output
    npm run check                # the guard register, 24 guards, 1 red by declared debt
    npm run lint
    npm run knip:deps
    node scripts/<gate>.mjs      # any one guard, and this works regardless of build order
    node scripts/<gate>.mjs --self-test

Every gate takes `--self-test`, which plants each violation against a patched input and asserts the
run goes red. The gates most relevant to this round:

    node scripts/check-departed-relations.mjs    # NEW in 044cf63, 19 cases, derived subject
    node scripts/check-no-raw-transaction.mjs    # SCP-04's ratchet, both subjects
    node scripts/check-platform-sessions.mjs     # SCP-05's choke
    node scripts/check-rls-scope-choke.mjs       # ISO-06's funnel; rules 7 and 8 are new
    node scripts/check-model-declarations.mjs    # ISO-01
    node scripts/check-stubs-render.mjs          # the stub harness this pass added
    node scripts/check-mutant-campaigns.mjs      # 15 campaigns, floor in both directions
    node scripts/check-api-report.mjs            # the 19 goldens; needs the build
    node scripts/check-tenant-keys.mjs           # ISO-17; reads the SOURCE, not the build
    node scripts/check-abi-foreign-types.mjs

The design-level gates need no install and run from the worktree root, for example
`node design/sol-build/check-anchors.mjs`. There are 15 of them.

The mutant campaigns live under `design/sol-build/_evidence/round-*/kill-*.mjs`. There are 15.
Running one takes over 20 minutes, so prefer `--dry-run`. If you do run one, **never put it behind
`timeout` and never kill it**: that leaves live mutants in the tree and everything reads green.
Yours is a disposable worktree, which is the one place it is safe.

## Where the design lives, if you need the intent

`design/sol-build/`. Invariant IDs are `FAMILY-NN` and the bare ID is an address:
`grep -rn ISO-13 design/` gives the block and every citation. `design/sol-build/INVARIANTS.md` maps
every family to a `document:line`. `06-isolation.md`, `08-scope.md` and `07-lifecycle.md` matter
most here, and they are large: **grep them, do not read them whole.**

The 4-nov round's own record and its four raw reports are in
`design/sol-build/WAVE-4-2026-11-04-the-close-and-the-round.md` and
`design/sol-build/_evidence/round-2026-11-04/panel/`. Read the findings in your scope there, because
your job includes judging whether the repair actually closed them. **Its "Retracted" sections are
worth your time**: 22 arguments were built and died on measurement, and rebuilding one of them is
wasted effort.

Use the design to learn what a mechanism was **meant** to do, so you can judge whether the code does
it. Do not report a disagreement between a document and the code as a documentation defect; report
the behaviour that disagreement allows, if any.

## Your report

Write it to the path your prompt names, and also end your final message with it.

Open with one line: how many findings, how many you judge blocking, and whether you ran the suite,
the gates and the build.

Then **numbered findings**, each with:

- **A one-line claim.** What the system does wrong.
- **The sequence.** The host's shape, the state, the calls, in order, concretely.
- **The reproduction.** The command you ran and its real output, or, where the claim needs
  PostgreSQL, the exact query and the words "not judged, needs an engine".
- **A verdict in these words:** `Confirmed` (you reproduced it), `Refuted` (you tried to and the
  system was right), or `Not judged` (you could not decide, and why).
- **Blocking or not**, where blocking means a real host is wrong or unsafe in production, as opposed
  to a narrower or theoretical case.
- **The file and line** of the code at fault.
- **Whether it is a repair of one of the twenty that did not take**, where you can tell, naming the
  4-nov finding number. That distinction drives what happens next.

Then a section headed **Retracted**, listing every argument you built and then abandoned, with the
measurement that killed it. This section is mandatory and an empty one must say so in those words.
It is not padding: on the 4-nov round the retracted arguments saved four fixes that were not needed.

**A round that finds nothing says so in those words.** A round that found nothing and a round nobody
sat are different facts and only one of them is evidence. Do not pad. Four solid reproduced findings
are worth more than twenty read off the source, and a confident wrong finding costs more than
silence, because somebody will act on it.
