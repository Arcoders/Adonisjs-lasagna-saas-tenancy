## Your worktree, and the rules that are not negotiable

- Your worktree: `WORKTREE`. **Work only there.** Never touch `C:\LASAGNA`, never touch another
  lens's worktree (`C:\lasagna-round\lens1..4`), never `git commit`, never `git push`, never
  `git worktree remove`.
- Read the shared briefing FIRST: `C:\lasagna-round\BRIEFING.md`. It carries the subject, the
  forbidden finding classes, the red-on-purpose list and ten measured traps. Everything in it
  applies to you.
- Write your report to `REPORT`. That exact path.
- `node_modules` and `packages/sol/node_modules` are JUNCTIONS into the real tree. Never delete them
  recursively and never run anything that would: a recursive delete follows the junction and destroys
  the real `node_modules`. You have no reason to remove them at all.
- `npm run build:all` has already run in your worktree. Rebuild only if you changed source, and
  restore the source and rebuild before you finish.
- Baseline, measured in your worktree before you were started:
  `sol test harness: 617 tests, 612 passed, 5 failed.`
  The five names are `isolation_provider_wiring.spec.ts`'s declared debt. A SIXTH name is a finding.

## How to run things here

- Full suite, with every failure named:
  `npm test 2>&1 | grep -E "sol test harness|sol failing test"`
  Run it from `packages/sol`. The `2>&1` goes INSIDE, before the pipe: the harness line is on stderr.
- One group: `npx tsx bin/test.ts --groups="<exact group name>"` from `packages/sol`. The harness
  **rejects `--files`** deliberately. Quote the whole group name; several contain an apostrophe or a
  comma.
- The suite exits **1 on every run** because the floor is five deliberate failures. **The exit code
  is not a signal.** A plant is dead when the failure COUNT RISES ABOVE FIVE, or when a sixth name
  appears. Read the harness line, never the exit code, and never count error blocks: japa's printer
  crashes in this tree part-way through and takes its own summary line with it.
- A gate: `node scripts/<name>.mjs` and `node scripts/<name>.mjs --self-test`, from the repo root of
  your worktree. **Never pipe a gate through `head` or `tail`**: you get the pipe's exit code.
- No heredocs, and no `node -e` with shell quotes. Write a `.mjs` file in your worktree's
  own temp area and run it. The shell's backslash handling here has turned a fix into the exact
  defect it was fixing, three times.

## What a finding is, and what it is not

A finding is **a concrete sequence of events in which the built system does something incorrect**,
with the route named as a sequence of calls a host makes, the file and line, and a reproduction if
one is possible in a process with no database.

Mark each **BLOCKING** (a real host is broken, insecure, or refused) or **NON-BLOCKING** (a mechanism
is weaker than it claims but no host is currently harmed).

Your report must have three sections:

1. **Findings**, numbered, in the shape above.
2. **Arguments you RETRACTED.** Mandatory, and worth as much as the findings. What you suspected,
   what you measured, why you dropped it. The previous round in this series retracted 46 arguments
   across four lenses; a lens that retracts nothing has usually not tested anything.
3. **What you could not reach**: what you would have tested with a database, a second process, or
   more time.

Do not fix anything. Do not edit any file except to plant and restore, and when you restore, verify
it with `git status --short` and by re-reading the failure count, then say in your report that you
did. The decision on every finding is the user's, not yours.

If you find nothing in your focus area, say so plainly and spend your remaining effort ranging over
the rest of the subject. A clean report that says what it tested is worth more than a padded one.
Do not invent a finding to look productive, and do not report prose, naming, formatting, counts,
citations or missing tests as such.
