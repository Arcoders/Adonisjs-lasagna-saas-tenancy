# Briefing: the T10 lens, 2026-11-15

**Provenance.** This is what the lens was given, verbatim, on 2026-11-15, kept because a lens report
cannot be judged without knowing what its lens was forbidden. It was written outside the repository
and moved in on 2026-11-18 from `C:\lasagna-ai\BRIEFING-T10.md`, with the report it produced and the
baseline log it quotes. **The absolute paths below are left as the lens read them** and record where
that run happened; they are not citations a reader today can open. The one file of the three that
changed name is the baseline, which is `baseline-ai.txt` beside this file rather than
`baseline-ai.log`, because `.gitignore` ignores `*.log` and committing it under that name would have
left the repository with a citation and no file, which is the defect this move exists to close.

You are one lens, and you are given a side. Read this whole file before you touch anything.

## What T10 is, and why you exist

`design/ai-rebuild/07-tools-hitl.md` is the tools and human-in-the-loop rail of the AI satellite's
rebuild. Six of its ten invariants are built and committed. **T10 is not built.** It is the next
thing to be written, and it is the only invariant in that rail that no adversarial pass has read.
Its own document says so in section 7, in these words: "T10 is new in the repaired pass and has had
no adversarial review at all", and "Where confidence is lowest: T1's judgement that re-challenging
on argument drift is safe, and T10's that a settled replay should be non-fatal. Both overturn
postures the author wrote down deliberately."

T10's statement, verbatim from section 3 of that document:

> `claimVerdict(claim)` maps every ledger replay state through a total `Record` to proceed,
> already-completed, in-doubt or already-failed. Already-completed returns a package-authored
> tool-result turn holding no tenant content and the loop continues; the other two keep today's fatal
> refusal; the effect never re-runs in any arm.

Mechanically: `CLAIM_REPLAY_STATES = ['claimed', 'settled', 'failed'] as const` keys a
`Record` with no default and no `switch`; `assertClaimUsable` is renamed `claimVerdict` and stops
throwing; `claimed` stays fatal on purpose, being the honest unknown; `settled` stops being fatal and
the stream survives it.

**Your mandate: build the strongest case that landing T10 makes a real host worse off than it is
today.** Not "review T10". Argue the side. A neutral lens defers to the mechanism most recently
written, which is measured in this repository and is why this brief exists at all.

What "worse off" can mean, and all of these count: a host that is broken, a host that is less
secure, a host whose operator is now lied to, a client that is wedged in a new way, a model that is
told something false, an effect that happens a second time, a tenant that learns something about
another tenant, an audit record that becomes unreliable, or a refusal that was load-bearing and
stops being one. You are not limited to that list.

## The code as it stands today, with line numbers measured this morning

The document's own line numbers have drifted. These are real at `8d2c79d`, in `packages/ai`:

- `src/tools/tool_gate.ts:529` is `assertClaimUsable`, the function T10 renames and de-throws. It
  returns on `kind === 'claimed'`, and otherwise emits `guard.ai_tool_confirmation_unmatched` with
  `reason: replay_${claim.state}` and throws `tool_confirmation_invalid` with two distinct messages,
  one for `claimed` and one for the other two.
- `src/tools/tool_executor.ts:439` is its ONE call site.
- `src/tools/tool_executor.ts:340` and `:342` are the `settle` and `fail` arms that write the row the
  replay later reads. `settle(tenant.id, claimedKey, resultTurn.content)` writes the handler's own
  fenced turn content into the ledger's `result` column.
- `src/tools/action_ledger.ts:152` returns `{ kind: 'replay', state, result }`, so the recorded
  result already comes back from the ledger today and the caller discards it.
- `src/tools/action_ledger.ts:174` is `settle`, `:203` is `fail`, `:223` is `purgeTenant`, `:237` is
  `sweepExpired`, and `:219-221` is the docblock claiming these rows hold no PII.
- `src/tools/tool_loop.ts:270-288` is the challenge path: any pending challenge yields its frame and
  `return`s, ending the stream with nothing run that round.
- `src/chat/conversation_memory_service.ts:63` types a stored turn's role as `'user' | 'assistant'`
  and nothing else, and `:255-256` reconstructs exactly one user and one assistant string per
  decoded pair. No tool turn can survive a re-submission.
- `src/tools/tool_gate.ts:340-357` carries the author's written reasoning for the posture T10
  overturns. Read it. It is the thing you are arguing for.

## The stated product reason for T10, which is what you are attacking

Without T10, fixing T1 alone relocates the refusal rather than removing it: the challenge ends the
stream, no tool turn survives in memory, the model re-proposes the settled action on the
re-submission, the still-live token verifies, the ledger says `settled`, and the host gets the same
`tool_confirmation_invalid` one round earlier than before. T10 is the half that makes T1's promise
true. If T10 is wrong, T1 is blocked and the rail's severity revision from medium to low is booked
against a fix that does not deliver it.

So the stakes of your side are real: if you break T10, four invariants stop and the user is told.

## A second thing that just changed, and you should fold it in

The user took the **replay hand-back** on 2026-11-12, against the document's recommendation. So T7's
statement, "the action ledger holds no tenant content, by type", is being REVERSED: the `result`
column stays, becomes live, and a settled replay will hand the recorded result back. T10 as written
returns "a package-authored tool-result turn holding no tenant content". With the hand-back it
returns the stored handler output instead. **Argue against the version that is actually going to be
built**, which is T10 with the hand-back, and say clearly which of your findings apply to the
no-content version too.

## Forbidden finding classes, by writing

You will not report, and effort spent on these is wasted:

- Prose, wording, naming, house voice, formatting.
- Counts, citations, cross-references, stale line numbers in documents.
- Missing tests, test naming, spec organisation, coverage.
- Evidence scripts, generators, gates, guard registers, goldens, api-extractor.
- Anything whose remedy is a document edit.

One thing only: **a concrete sequence of events in which the built system does something
incorrect**, with the route named as a sequence of calls a host makes, the file and line, and a
reproduction where one is possible in a process with no database.

Mark each finding **BLOCKING** (a real host is broken, insecure, or refused) or **NON-BLOCKING** (a
mechanism is weaker than it claims but no host is currently harmed).

## Your worktree, and the rules that are not negotiable

- Your worktree is `C:\lasagna-ai\t10-lens`, detached at `8d2c79d`. **Work only there.** Never touch
  `C:\LASAGNA`. Never `git commit`, never `git push`, never `git worktree remove`, never
  `git checkout` a branch.
- `node_modules` at the root of your worktree is a **JUNCTION** into the real tree. Never delete it
  recursively and never run anything that would: a recursive delete follows the junction and destroys
  the real `node_modules`. You have no reason to remove it.
- Write your report to `C:\lasagna-ai\REPORT-T10-lens.md`. That exact path.
- **You may plant.** Every change of a lens is a plant, so restore each one before you finish, with
  the inverse edit or `git checkout --` on that path, and verify with `git status --short` that your
  worktree is clean when you are done. Say in your report that you did. A plant that stays is a
  finding you have destroyed.
- `npm run build:all` has NOT been run in your worktree. The build is absent on purpose: goldens are
  a forbidden class. If you need the build for something behavioural, run `npm run build:ai` and say
  why.

## How to run things here

- The AI suite, from `C:\lasagna-ai\t10-lens\packages\ai`: `npm test`. It runs under `tsx` on source,
  so no build is needed. Its baseline was measured in your worktree before you were started, and the
  full log is at `C:\lasagna-ai\baseline-ai.log`:

      sol test harness: 2531 tests, 2531 passed, 0 failed.    exit=0

  **This suite has no deliberate floor**, unlike sol's, which fails five on purpose. Here 2531 of
  2531 pass and the run exits 0, so any failure you see is yours or is your finding, and the exit
  code IS a signal. The harness line still says "sol test harness" because the harness is carried;
  that is not a defect and not a finding. Read the harness line, not the count of error blocks:
  japa's printer crashes part-way through in this tree and takes its own summary with it.
- `tsx` does **not** typecheck. A suite can go green over live type errors. Use
  `npm run typecheck` from `packages/ai` when a claim is about types.
- The harness **rejects `--files`** and filtering by it is not reliable. Run the whole suite.
- **Never pipe a command through `head` or `tail` when you need its exit code**: you get the pipe's.
- No heredocs, and no `node -e` or `python -c` with shell quotes. The shell here eats backslashes and
  has turned a fix into the exact defect it was fixing, repeatedly. Write a `.mjs` or `.py` file in
  your worktree and run it by path.
- `src/config/constants.ts` and `tests/@guarantees/security/unit/security_tool_args_fuzz.spec.ts`
  contain a NUL byte and grep calls them **binary**: `grep -c` answers while printing no lines, so a
  verification pass can read green over a file it never opened. Read them with a byte-aware script.

## Your report has three sections, all mandatory

1. **Findings**, numbered, in the shape above, each marked BLOCKING or NON-BLOCKING.
2. **Arguments you RETRACTED.** What you suspected, what you measured, why you dropped it. A previous
   round in this series retracted 46 arguments across four lenses. **A lens that retracts nothing has
   usually not tested anything**, and two findings of a previous round were refuted by measuring them
   after the fact, which would have bought mechanism nobody needed.
3. **What you could not reach**: what you would have tested with a database, a second process, or
   more time.

Adjudicate your own findings by **running** them, not by reading. Three of the seven breaks the most
valuable lens in this series' history found were not arguable from the text at all. Do not fix
anything; the decision on every finding is the user's, not yours. If you find nothing, say so
plainly and spend the rest of your effort ranging over the subject. A clean report that says what it
tested is worth more than a padded one.
