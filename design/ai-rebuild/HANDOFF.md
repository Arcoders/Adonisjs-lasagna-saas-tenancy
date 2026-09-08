# AI satellite rebuild — handoff for the design session

> **SUPERSEDED AS THE ENTRY POINT. Start at `HANDOFF-2.md`.**
>
> This file is the round-1 briefing, written 2026-09-04. Its numbers and its inputs still hold and
> are still worth reading. What is out of date is its section 8, which describes the design session
> as not yet started: that session ran on 2026-09-05, analysed all thirteen rails, and wrote eight
> of the twenty documents. `HANDOFF-2.md` carries the current state, what is left, and where the
> material for the remaining twelve documents lives.

**Read this file second, in full, before writing a line of the plan.** It exists so the design
session starts from measured facts instead of from the proposal that prompted it. Nothing here is
the plan. The plan is what the next session writes, in this directory, following the format of
`design/ai-enterprise-hardening/` (a `00-foundation.md` constitution, numbered topic docs, one
execution doc).

Prepared 2026-09-04, at the close of red team round 1.

---

## 1. What just happened, and why the inputs are trustworthy

A red team read the 119 changed source files of `packages/ai` at commit `e861abd` with three blind
lenses per subsystem, producing 230 raw findings. **None of them had ever been verified.** The run
that was supposed to verify them died against a session limit without a single verification agent
completing, and a scoring bug recorded that as `228 refuted` — a panel that never sat, filed as a
panel that rejected everything.

That has now been corrected end to end:

- The scoring bug is fixed (a verdict has **three** states; fewer than two votes cast is
  `unverified`, never `refuted`), proven red-green, and **validated live** when a session limit
  killed 42 agents mid-vote during this run.
- A coverage hole was closed: `compliance` (8 files) and `image-multimodal` (7) had been read by
  **nobody**, and `gates-and-chain` by two lenses of three. Re-running them produced **50 further
  findings**, including one critical.
- All **280** findings (230 + 50) were then judged by a full three-lens adversarial panel.
  **Zero remain unjudged.**

Four further harness defects were found and fixed along the way. All five were the same bug class —
an absence of data outranking real data — which is worth knowing because it is the same class that
dominates the findings themselves.

**Full narrative report:** <https://claude.ai/code/artifact/b161e831-4331-47b5-9ad1-bc8f427fab4e>

---

## 2. The numbers the plan must be sized from

| | |
|---|---|
| Findings judged | **280** (0 unverified) |
| Statements confirmed | 249 |
| Statements refuted | 31 |
| **Locations with a confirmed defect** | **183** of 203 touched |
| Severity of those 183 | **5 critical, 58 high, 88 medium, 32 low** |
| Defects explained by a shared root | **82**, collapsing into **16 clusters** |

**Size the plan on the 183, not on "230 findings".** The panel judges *statements*, not *sites*:
blind lenses routinely file one defect twice, once anchored on a documented contract and once on a
speculative consequence, and the panel keeps the first and kills the second. The raw count inflates
by ~26%.

Two more properties of the corpus that change how it should be read:

- **Between 76% and 91% of panel votes arrived carrying a written correction** — a narrowed scope, a
  moved severity, a corrected line. Most findings are real *and mis-stated*. Never plan from a
  finding's title; read its `correction` fields in the ledger.
- **Eleven severities move** once a defect is read beside its neighbours, in both directions.

---

## 3. Where every input lives

Everything is outside the repo, in `~/.claude/plans/redteam-r1-artifacts/`:

| File | What it is |
|---|---|
| `round1-ledger.json` | **The primary source.** All 280, each with verdict, votes, and every lens's reasoning and correction. |
| `round1-locations.json` | The 183 confirmed locations, each with its surviving *and* refuted framings. **Start here for scoping.** |
| `clusters.json` | The 16 root-cause clusters with their fix-order constraints. **Start here for sequencing.** |
| `correlations.json` | The raw 29 links, before consolidation. |
| `confirmed-list.md` | The 249 confirmed, one line each. Useful as an agent input. |
| `findings-coverage-hole.json` | The 50 findings from the three unread subsystems. |
| `harness-r1v/` | The reusable verification harness (see §7). |
| `BRIEF.md`, `pack-*.md` | The original briefing with the eight seed classes, and the quoted source of all 14 subsystems. |

The audited tree is checked out read-only at `.claude/redteam-r1-pinned` (pinned at `e861abd`,
contains `packages/`, verified). Grep that, never the live working tree.

---

## 4. The 16 clusters, and the five that constrain order

`clusters.json` has the detail. What the design session must not lose:

**The largest cluster reframes the biggest item in the proposal.** `StreamFragment` carries model
output in *two* places — `data: string` and `toolCall?: AIToolCall` — and every bound, inspector and
meter in the package was written against `data` alone. **Fifteen defects, including the critical DLP
one, are consequences of that single contract decision.** It is one contract change, not fifteen
patches.

**Five clusters where landing the obvious fix first makes the system worse.** These are not
preferences; each was derived from the code and corroborated:

1. **Quota reservation predicate** — "validate the three missing fields" re-rejects the inert handle
   a default unbudgeted deployment produces, which is the critical. Represent the inert form first.
2. **Audit chain anchor** — anchoring `verify()` to the checkpoint before making the mark monotonic
   hands an attacker a two-step erasure that verifies green against its own anchor.
3. **Anonymous companion route** — enforcing the rate limit before changing the bucket key ships a
   guard one header rotation defeats, *and* activates a guard flood that silences every other
   warn-severity guard on the pod.
4. **Stream byte ceiling** — adding the downstream bound first masks four confirmed wire defects and
   leaves them untested behind a green spec.
5. **GDPR erasure rail** — repairing the epoch detector before scoping the gate converts a silent
   compliance failure into permanent, unrecoverable retention of tool output.

---

## 5. What already ships — do not rebuild it

`design/ai-enterprise-hardening/00-foundation.md` already establishes this discipline and the new
foundation doc must carry it forward. Measured, not assumed:

- **The chaos tier is not a false green.** `failLoudIfFaultInfraRequired()` precedes every self-skip,
  CI sets `REQUIRE_FAULT_INFRA=1`, and `scripts/check-optional-tiers-in-ci.mjs` pins the root chain
  against its CI step in both directions. The proposal's §6 asks for this to be built; it exists.
- **Host-seam deadlines are 9/12 done.** `gateway/host_deadline.ts` exists and nine seams already use
  `composeDeadlineSignal`; core's `executeExtension` composes a caller signal with a timeout. Exactly
  three seams skipped it. That is a completion, not a new mechanism.
- **The audit checkpoint table exists and is written.** `ai_audit_archive.ts` writes it. The two
  reader methods are dead code. Wiring, not construction.
- **The guarantee-oriented test tree, the anti-inert zero-spec guard, the baseline guards and the
  deterministic spec order** all exist in `@adonisjs-lasagna/satellite-test-kit`.

---

## 6. The success criteria, read honestly

The criteria as written are the right ambition. Four are testable as stated; **two are not, and the
design must give them a mechanism or drop them** — the house rule is that a promise without a
mechanism is an intention.

- ✅ **"The 2000+ existing tests pass."** Measurable. Current: **295 spec files** in `packages/ai`
  (91 security, 104 behavior, 49 architecture, 23 resilience, 13 integration, 10 isolation, 5
  performance); the unit suite last measured at **2556 tests**, integration 75, demo e2e 263/263,
  `npm run check` 66. Note the trap: a rebuild that changes behaviour will need specs updated, and
  "updated to reflect new behaviour" is exactly how a suite quietly stops testing the old guarantee.
  Every updated spec needs its mutant re-run.
- ✅ **"None of the 183 is reproducible, because the pattern can no longer be expressed."** This is
  the right formulation and it is testable — but only via the mutant: for each closed pattern, plant
  the defect and watch the guard go red. A guard never seen failing is not a guard.
- ⚠️ **"A new red team finds 0 instances."** Not obtainable. A search returning nothing is not proof
  of absence — that is the empty-grep rule, and it is the exact error that nearly poisoned this
  round. Replace with the mutant criterion above, which is falsifiable.
- ✅ **"Passes an external security audit with no critical or high findings."** Testable, though it
  needs the audit scoped and booked to mean anything.
- ⚠️ **"MTTR down 80%."** No baseline exists. Today there is no incident record for AI-related
  failures to measure against, so the number is unfalsifiable. Either establish the baseline first
  (and say how), or replace it with something structural: e.g. every refusal path carries a distinct
  code, and no failure surfaces as an untyped 500.
- ⚠️ **"Infrastructure costs stay stable."** Directionally right and currently unmeasurable for the
  same reason. The confirmed defects say spend is *under*-recorded today (the 512-token clamp), so an
  exact-reservation rebuild should make recorded cost **go up** while real cost stays flat. State
  that expectation explicitly or the criterion will read as a regression when it fires.

---

## 7. The reusable harness

`~/.claude/plans/redteam-r1-artifacts/harness-r1v/` runs against any commit:

- `verify.js` — the three-lens adversarial panel. Batches **6 findings per agent** (one agent reads
  the tree once and judges six), 3 lenses per batch. That is what makes it survivable: 129 verifiers
  in tandas instead of 691 at once, which is what killed the earlier session.
- `find-missing.js` — the three finder lenses over a subsystem pack.
- `correlate.js` — the cross-correlation pass. **This one is structurally necessary**: the panel
  judges each finding alone and cannot see links between findings. Every fix-order constraint in §4
  came from here and from nowhere else.
- `merge.mjs` — rebuilds the ledger, asserts the scorer invariant on real data, applies hand
  tiebreaks from `tiebreaks.json`, and rolls up per location.
- `score_test.mjs`, `supersede_test.mjs` — the red-green tests for the two scoring fixes.

Hard-won operating rules, all of them paid for:

- **Never `isolation: 'worktree'`** for read-only panels; it pinned agents to a pre-monorepo commit
  with no `packages/` directory and every corroborating grep came back empty.
- **The empty-grep rule**, in every prompt: a grep proves absence only after you have proved the
  search works by grepping a symbol you know exists.
- **Hand adjudications are an input** (`tiebreaks.json`), never an edit of the merge's output — the
  merge rebuilds from scratch and silently erases anything typed into its result.
- **Persist every batch as it lands.** The scratchpad dies with its session.

---

## 8. What the design session is actually being asked for

A complete construction and design plan in `C:\multitenancy-package\design\ai-rebuild\`, security-by-
design, covering both what the satellite has today and the 183 confirmed defects, at a standard that
holds for 5–10 years without accruing debt.

The user's read is that the defect volume smells like a badly designed satellite. **The evidence
supports that, and is more specific than "badly designed":** the package has 295 spec files, green
gates and a lint-clean tree, so this is not absent rigor. It is rigor applied at the wrong altitude —
guards written per call-site instead of per invariant, vocabularies closed over what a seam did
rather than over the domain, and bounds attached to one carrier of a two-carrier type. **82 defects
from 16 decisions is the signature of design-level causes, and it is the strongest single argument
for a rebuild rather than a patch campaign.**

Open questions for the design session to settle, not for this handoff:

- Whether the folder restructure (`src/gateway` 50 files, `src/services` 49 — core-shaped, not
  domain-shaped) lands as its own move before the rebuild, or as part of it. Doing both at once
  destroys the ability to read the diff.
- Whether the rebuild is additive behind the existing public surface or takes a breaking version.
- What the baselines are for the two unfalsifiable criteria in §6.

---

## 9. State of the tree

Branch `LASAGNA-140726/recover-crypto`, HEAD `e861abd`, **113 commits unpushed**, tracked tree clean.
The usual untracked files stay (`design/` work, three `apps/rental` migrations deliberately
uncommitted, two stackdumps).

Outside this work, still outstanding: the push (needs `knip:deps`) and **reverting the temporary
branch trigger on line 6 of `ci.yml`** before merging to master.
