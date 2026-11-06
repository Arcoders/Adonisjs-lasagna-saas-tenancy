# Closing round over the nine repair commits of 2026-11-06

You are one of four lenses. This is a **behaviour-only** round over a repair pass that closed the
twenty findings of the round of 2026-11-05. The pass is nine commits, none pushed. Your job is to
find a concrete sequence of events in which the system **as built** does something wrong.

Everything below was measured, not assumed. Where a number appears, it came from a command.

## Your worktree

Your worktree is named in your own assignment. It is a detached checkout of `f74a0ad`, which is
`master`'s tip, with `node_modules` junctioned from the real tree and `packages/sol/build` already
built. **Work only inside your own worktree.** Never touch `C:\LASAGNA`, never touch another
lens's worktree, never commit, never push.

Verified before you were started, so you do not have to:

- All five trees (main plus four worktrees) hold **18419 lines over the 44 subject files**, HEAD
  `f74a0ad`, no dirty subject paths.
- `npm exec -- node -e ...` resolves **v24.15.0** in every worktree. This matters: there is a stray
  `node` v24.1.0 in `C:\Users\abdou\node_modules`, Node's resolution walks UP the tree, and 33
  guards here test `import.meta.main`, which does not exist before 24.2.0. A worktree under the home
  makes `npm run check` exit 2 **having examined nothing**. That is why these worktrees are in
  `C:\lasagna-round` and not in the scratchpad. If any guard prints little and exits 0 or 2, ask the
  failing process for `process.execPath` before believing anything.
- `npm run build:all` has already run in your worktree, exit 0, 386 emitted `.js`. `check-api-report`
  judges built declarations, so without a build it is red for the wrong reason. Do not rebuild unless
  you changed source, and if you do, restore the source and rebuild before you finish.

## The subject

Nine commits, `1d4e5f1..dff4ef1`, 44 files, 2228 insertions. Read each commit's message: the message
is the **claim**, and a claim is what you are testing.

| Commit | What it says it fixed |
|---|---|
| `8bbeaaa` | finding 3: the boot's `SELECT name FROM information_schema.tables` raising `42703` on every host; finding 15: the departed-relation gate blind to the only spelling sol's stubs use |
| `08ebc6e` | finding 16: two guard self-tests red since the pass began |
| `ace8d62` | findings 1, 2, 4, one mechanism: `check-stubs-render.mjs` rule 4 now COMPILES what it renders |
| `e8cecf7` | findings 5, 6: the derived connection ceiling and the LRU's shed |
| `c16266f` | findings 7, 9, 10, 14, 17, 18: the per-statement compare, the pivot write, SCP-01's horizon |
| `7987c68` | finding 8: the per-statement install stops being deletable in silence |
| `a69f63f` | findings 12, 13, 19: published config whose implementation departed, plus `check-config-has-reader.mjs` |
| `b68932a` | findings 11, 20: the model registry's root, late model wiring |
| `dff4ef1` | the carry manifest regenerated |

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

## RED ON PURPOSE. Do not report these and do not fix them

- **5 failures in `tests/isolation/unit/isolation_provider_wiring.spec.ts`.** That is the declared
  floor. The suite exits **1 on every run** because of it. Measured baseline at HEAD:
  `sol test harness: 610 tests, 605 passed, 5 failed.` It flickers to 6 under load; if you read
  exactly 6, re-run before concluding anything.
- `check-docs-code` is red by declared debt.
- `check-traceability.mjs` **refuses with exit 2** by design: its source does not exist. Not a bug.
- `npm run check` is exit 0 with 25 guards, one of which is red by declared debt.

## Measured traps. Each of these has already produced a false reading in this repository

1. **An exit code is not a suite.** The suite exits 1 always. A mutant is dead when the failure
   **count rises above the floor**, not when the command fails.
2. **Count failures with `grep "sol test harness"`**, never by counting error blocks. Japa's error
   printer crashes in this tree after four or five blocks and takes its own `Tests N failed` line
   with it: `grep -cE "^> "` once answered 5 on a run with 17, and twelve red tests survived a whole
   cadence.
3. **The harness line goes to stderr.** Put `2>&1` **inside** the command, before any pipe.
4. **To LIST failures**, `AI_AGENT` must be unset or japa picks the `dot` reporter and prints no
   per-test lines: `env -u AI_AGENT -u CLAUDECODE npm test 2>&1 | grep -E "^  × "`. Compare that
   count against the harness line; if they disagree the reporter truncated.
5. **To attribute one failure**, run its group alone: `npx tsx bin/test.ts --groups="..."`.
6. **Never run a mutant campaign** in this round, and never put one behind `timeout`. A killed
   campaign leaves live mutants in the working tree and every gate reads them green.
7. **No heredocs and no `node -e` with shell quotes.** The shell's backslash handling here has turned
   such a fix into the exact defect it was fixing, twice. Write a `.mjs` file and run it.
8. **A deletion note goes in `//`.** A `/** */` block becomes the doc comment of the next
   declaration.
9. **Never read a gate through `| tail` or `| head`.** You get the pipe's exit code.
10. If you plant anything, restore it with `git checkout --` and **verify the restore by re-reading
    the count**, then say in your report that you did.

## Where to look first, and why

### The class that has already bitten TWICE: a control whose scope widened and now refuses something that worked

This is finding 20 of the previous round, and it **recurred inside the repair pass for it**. It is
the single most likely place for a new defect. The pass widened five controls:

1. the per-statement compare now reads **knex's** brand first, then the builder's client;
2. the pivot insert gate gained SCP-04's tenant compare;
3. **SCP-01's horizon now runs on two new routes**, including every `execQuery` in the process;
4. `registerModel` now **wires** the model;
5. `withTenantRls` now **refuses** a `connectionName` it used to drop.

For each: walk a host that worked before the commit and ask whether it still works. A refusal that
is correct for sol's own models may be wrong for a host model that is nothing to do with tenancy.

### Five of the pass's own fixes or witnesses were WRONG, and a plant caught every one

Not one was found by reading. Assume the list is **not exhausted**, and check **how each witness saw
its control fail**:

1. preferring `builder.client` over knex's brand (a fix creating the defect it repairs);
2. the pivot compare left behind an `await`, so it read the scope a microtask late;
3. a cast scan caught a second assertion in the mint file;
4. finding 18's witness committed finding 17's defect: it passed a `transactor`, which
   short-circuits the condition, so it passed with the fix removed;
5. finding 20's witness was **empty**: it used `extends TenantBackofficeModel`, which inherits
   `$adapter` and `connection` through the prototype chain, so both plants survived. It only bites
   with `compose(BaseModel, PerTenantBackofficePlane)`.

**A plant that SURVIVES is usually the witness's fault, not the fix's.** When you check a witness,
ask what it would do if the control were deleted, and prefer running that to arguing it.

### The four new or changed gates are subject

A gate that reports green over a hole is this repository's worst defect class, and three probes
written by the previous pass did exactly that. These four are new or changed here:

- `check-stubs-render.mjs` **rule 4**, which compiles every rendered migration;
- `check-rls-probe-choke.mjs` **rule 9**, SCP-04's and SCP-05's per-statement install;
- `check-config-has-reader.mjs`, which holds every published config block against a reader and is
  supposed to know that VALIDATING a block is not reading it;
- `check-departed-relations.mjs`, whose reader became a scanner because the first one matched a
  quote on both sides and was blind to `'schema.relation'` and to the interpolated form every
  migration stub uses.

For each, the question is not whether it passes. It is whether you can **plant the defect it exists
to catch and watch it stay green**. Its own `--self-test` is also a subject: a self-test that runs on
import, or that reads an exit code as a suite, has happened here.

### Two decisions of 2026-11-06 that deserve an attack

1. **The ceiling is DERIVED when the host declared nothing.** `CONFIG_DEFAULTS` folded an absent
   `isolation.maxTenantConnections` into the constant 50, so nothing afterwards could tell "I chose
   50" from "I said nothing". A new seam, `src/boot/unpublished/declared_config_seam.ts`, records the
   declaration from `setConfig`'s argument **before** resolution. Attack the premise: is `setConfig`
   really always handed the host's own unresolved object?
2. **Three config blocks are declared as debt** in `packages/sol/config-readers.ledger.json`
   (`schemaCacheTtl`, `maintenanceSchedule`, `onboarding`) rather than deleted, because two are
   REQUIRED and written by `multitenancy.stub` into every host's config file.

## What your report must contain

Write it to the path your assignment names. Structure:

1. **Findings**, numbered. For each: a title; the route, as a sequence of calls a host makes; the
   file and line; whether you **reproduced** it and with what command and output; and
   **BLOCKING** or **NON-BLOCKING**, where blocking means a real host is broken, insecure, or
   refused, and non-blocking means a mechanism is weaker than it claims but no host is currently
   harmed.
2. **Arguments you RETRACTED.** This section is required and is worth as much as the findings. Say
   what you suspected, what you measured, and why you dropped it. Four lenses have previously cost
   this project unnecessary repairs for want of it, and a previous round retracted 30 arguments.
3. **What you could not reach**, in one short list: what you would have tested with a database, a
   second process, or more time.

Do not fix anything. Do not edit any source file except to plant and restore. The decision on every
finding is the user's.
