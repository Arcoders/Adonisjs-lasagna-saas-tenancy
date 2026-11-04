# Behaviour-only closing round over waves 3 and 4 of sol

You are one of four lenses. Read this whole file before you look at any code. Your own scope
arrives in your prompt and names a different part of the subject from the other three.

## The subject

`C:\LASAGNA` is Lasagna, a multitenancy package for AdonisJS built around a kernel called **sol**,
in `packages/sol`. PostgreSQL only, AdonisJS only. The kernel was carried across from a frozen older
monorepo in wave 2 and waves 3 and 4 built the isolation and scope machinery on top of it.

The subject of this round is the 27 commits `42441a6..9052ed9`: 263 files, about 49,000 insertions,
73 new source files under `packages/sol/src`. Those commits are **already committed**. Nothing is in
flight. `git log --oneline 42441a6..HEAD` in your worktree lists them with a sentence each.

Waves 3 and 4 are reviewed together in a single round rather than per commit, deliberately: ISO-17
is a breaking change that touches the same subject as ISO-13 and ISO-15, so a panel before it would
have been panelling a tree about to change in the same place.

## Your worktree, and the tree you must not touch

Your prompt names a worktree path. It is a detached checkout at `9052ed9`, verified to contain the
code, with `node_modules` junctioned in so you can build, typecheck, run the suite and run the gates.

**`C:\LASAGNA` itself is off limits.** Do not read-modify-write anything there, do not run any
command with it as the working directory, and do not run a command that writes anywhere outside your
own worktree and your own scratch files.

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
green. That is different from "this guard could be better tested".

## How to establish a finding

1. **Reproduce it before you write it up.** Run something. Paste the command and its real output.
2. **An empty grep proves nothing until you have shown the search works.** Before concluding "there
   is no check for this", grep a symbol you know exists and show that hit. A whole round once came
   back green and empty because its greps ran against a tree that did not contain the code.
3. **Adjudicate by running, not by reading.** On an earlier round two findings were refuted the
   moment they were measured, and applying them would have added mechanism that was not needed.
4. **An exit code read off a pipe is the pipe's exit code.** Never `node x.mjs | tail`. Redirect to
   a file and read `$?`, or write the code into the log. This has produced a false green here more
   than once, including a background task reporting exit 0 over a run that exited 1.
5. **A failure count in this repository is read with `grep "sol test harness"`** on the suite's
   output, never by counting error blocks. Counting blocks once answered 5 over a run with 17.
6. **Never import a mutant campaign module**, not even to read its list of mutants: the runner is
   top level, so an `import()` starts the whole campaign. Ask it with `--dry-run`.

## What is already known, and is not a finding

These are deliberate. Reporting them as findings costs you credibility on the rest of your report.

- **The suite has a floor of 5 failures**, all in
  `packages/sol/tests/@guarantees/isolation/unit/isolation_provider_wiring.spec.ts`. They are five
  wave-1 specs the repository's owner decided to leave red. The measured count at `9052ed9` is
  `541 tests, 536 passed, 5 failed`. **It flakes to 6** on Windows timing; if you read exactly 6,
  run it again before you conclude anything.
- **`check-docs-code.mjs` is red** and says so out loud: no documentation fence imports
  `@adonisjs-lasagna/*`, so its rule checked nothing, and it reports that rather than going green.
- **`check-traceability.mjs` refuses with exit 2.** The source file it wants does not exist anywhere.
  It refuses rather than failing so that "I could not see the source" stops being the same answer as
  "I saw it and coverage is missing".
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
  `entry-directories.debt.json`, `backoffice-sweeps.ledger.json`, `wave-edits.json`. A row already in
  one of those is declared debt, not a discovery. A subject that **should** be in one and is not is a
  finding.

## Commands that work here

Node is 24.15.0 and the floor is 24.2.0, because 33 guards in this repository test
`import.meta.main`, which does not exist before 24.2.0, and under an older Node every one of them
exited 0 having examined nothing. **If a gate prints nothing and exits 0, check your Node version
before believing it.**

From your worktree root:

    npm run build:all            # tsc; two gates judge the build, so run this before them
    npm run typecheck
    npm test                     # then grep "sol test harness"
    npm run check                # the guard register, 22 guards
    npm run lint
    node scripts/<gate>.mjs      # any one guard
    node scripts/<gate>.mjs --self-test

Every gate takes `--self-test`, which plants each violation against a patched input and asserts the
run goes red. The gates most relevant to this round:

    node scripts/check-mutant-campaigns.mjs      # 15 campaigns, floor in both directions
    node scripts/check-tenant-keys.mjs           # ISO-17; reads the SOURCE, not the build, on purpose
    node scripts/check-abi-foreign-types.mjs     # 23 (module, type) pairs, 16 of them declared debt
    node scripts/check-deprecation-dates.mjs     # ABI-05
    node scripts/check-rls-scope-choke.mjs       # needs the build; run build:all first
    node scripts/check-no-raw-transaction.mjs    # SCP-04's ratchet
    node scripts/check-platform-sessions.mjs     # SCP-05's choke
    node scripts/check-model-declarations.mjs    # ISO-01

The design-level gates need no install and run from the worktree root, for example
`node design/sol-build/check-anchors.mjs`.

The mutant campaigns live under `design/sol-build/_evidence/round-*/kill-*.mjs`. There are 15 with
294 mutants. Running one takes over 20 minutes, so prefer `--dry-run`. If you do run one, never put
it behind `timeout` and never kill it: that leaves live mutants in the tree and everything reads
green. Yours is a disposable worktree, which is the one place it is safe.

## Where the design lives, if you need the intent

`design/sol-build/`. Invariant IDs are `FAMILY-NN` and the bare ID is an address:
`grep -rn ISO-13 design/` gives the block and every citation. `design/sol-build/INVARIANTS.md` maps
every family to a `document:line`. `06-isolation.md`, `08-scope.md` and `07-lifecycle.md` are the
three that matter most here, and they are large: grep them, do not read them whole.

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

Then a section headed **Retracted**, listing every argument you built and then abandoned, with the
measurement that killed it. This section is mandatory and an empty one must say so in those words.
It is not padding: on an earlier round the retracted arguments saved four fixes that were not needed,
including a cost figure that turned out to be cache ordering.

**A round that finds nothing says so in those words.** A round that found nothing and a round nobody
sat are different facts and only one of them is evidence. Do not pad. Four solid reproduced findings
are worth more than twenty read off the source, and a confident wrong finding costs more than
silence, because somebody will act on it.
