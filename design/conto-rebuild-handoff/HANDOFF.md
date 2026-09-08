# Conto secure rebuild — state, and what a fresh session does next

> **UPDATED 2026-09-02. Sections 2 and 3 below are now history: the serial integration pass they call for has
> been run, and it is finished.** Read [`INTEGRATION.md`](INTEGRATION.md) first. It carries the rulings with
> their executed evidence, what changed per document, and what was deliberately left open. The 25 collisions
> and the 33 repair-introduced defects are closed, all eight integration steps in §3C are done, and
> `node check-traceability.mjs` reads **PASS** with 29/29 files claimed and 16/16 self-test controls behaving.
> What remains is the density pass, doc 23's `Tier` column over the 87 pre-existing invariant rows, the
> em-dash sweep, and the commit.
>
> This file is kept as it was written. The reasoning in §2 and §4 is what made the pass possible, and the
> record of a process is worth more than a tidied version of it.

**Date:** 2026-09-01. **Nothing is committed and nothing is pushed.** The whole
`design/` tree is untracked; the tracked working tree is clean at `e861abd`.

This folder is self-sufficient on purpose. A session that reads only this file plus the
artifacts beside it can continue without reconstructing anything.

---

## 1. What happened, in order

1. **Audit.** 11 auditors over the 21-document corpus in
   `design/conto-universal-monetization/`, 63 raw findings, consolidated to 45, each then
   put through an independent refuter briefed to refute. Result: **23 confirmed, 21
   partially-addressed, 1 refuted**. Full text with the adversarial verdicts:
   [`audit-45-findings.md`](audit-45-findings.md). The verdicts matter: they say which parts
   of a finding are *wrong*, and two of them corrected claims the audit had overstated.

2. **Rebuild.** Seven new documents were written, one per root cause, to close those
   findings with mechanism rather than prose. They are in the corpus as `17-` through `23-`.
   A context pack was built first from the real repository code
   ([`context-packs/`](context-packs/)); it is why the documents consume core's existing
   `worm_ledger_writer`, `probeRlsCatalog` and `withTenantRls` rather than designing
   duplicates.

3. **Adversarial panel, round 1.** Seven reviewers, one per document: **7/7 rework**.
   The verdict was earned, not miscalibration — the reviewers stood up a live PostgreSQL
   and executed their claims. Full reviews: [`panel-round1-reviews.md`](panel-round1-reviews.md)
   and [`reviews-round1/`](reviews-round1/).

4. **Ownership rulings.** The panel exposed that the *partition* was wrong: several
   mechanisms cross root causes, so seven parallel authors specified the same thing two and
   three times. [`shared-decisions.md`](shared-decisions.md) assigns a single owner to every
   shared mechanism and issues four rulings that correct the original corpus. It is binding.

5. **Repair round.** Seven repairers, each against its own review plus the rulings.
   **All 130 must-fix items landed, zero outstanding**, with **126 claims executed against a
   live PostgreSQL** (16.14, and 14.24 — the corpus's declared floor). 20 review items were
   refuted with evidence rather than cargo-culted.

6. **Confirmation.** Seven confirmers: **7/7 integrate-with-noted-residuals**. They also
   found that the repair **introduced 33 new defects** and that **25 collisions remain**.
   Those two lists are the work that is left:
   [`panel-round2-confirmations.md`](panel-round2-confirmations.md), plus what the repairers
   themselves could not close in [`repair-residuals.md`](repair-residuals.md).

7. **One corruption fixed by hand.** `20-movement-identity-and-the-outbox.md` line 138 held a
   raw `0x00` byte inside the idempotency key's `.join()`.
   A NUL separator is the *correct* choice there (it is the only byte that cannot occur inside
   the joined components, so `["a|b","c"]` and `["a","b|c"]` cannot collide) — but it must be
   written as an escape.

   **Resolved 2026-09-02.** The document now reads `.join('\u0000')`, the escape, and holds zero raw NUL
   bytes. The separator was the intent and the escape is what expresses it. **And this file had the same
   byte**: the sentence above, describing the corruption, carried a literal `0x00` of its own, which made
   ripgrep classify `HANDOFF.md` as binary and skip it — so the note warning that a grep-based guard goes
   inert on doc 20 was itself invisible to one. Both are now escapes.

---

## 2. The rule this process proved, and the reason not to repeat it

Round 1 produced seven rework verdicts. Round 2 closed every item and produced 33 new
defects and left 25 collisions. **Parallel authors editing an interdependent corpus generate
collisions faster than reviewers close them.** The remaining work is not design — it is
naming, cross-references, ordinals and counts. Do it **serially, with one editor**. Do not
launch another fleet over these seven files.

---

## 3. What is left, in dependency order

**A. Resolve the 25 collisions.** Enumerated per document in
`panel-round2-confirmations.md`. The heavy ones:

- The boot cross-check has two names: doc 21 keeps `assertMovementClassificationInSync`,
  doc 22 names `assertMovementFacets`, and each deletes the other's. Owner is 21.
- `DbGuaranteeProof`'s discriminator: 21 asks for `constraintName`, 23 granted `object` as a
  tagged union and refuses the other name. Owner is 23; 21 and 18 must adopt `object`.
- `MovementFacets` (21, plural, fields `direction`/`overdraftClass`/`returnContributes`) vs
  `MovementFacet` (22, fields `overdraft`/`returns`). Owner is 21.
- `billing_accounts`'s held bound is named twice, and 21 quotes 22's **superseded** predicate
  under pre-rename column names.
- Doc 22 §4.2 adds a third materialised column (`overdraft_floor`) to the table doc 17 owns
  the trust model for, and 17 does not know about it.
- **Three documents restate doc 17's topology ruling backwards.** 21, 22 and 23 all say
  "under 17 §1's *default single-role* host"; 17 §1.2 sets the default to `two-role`. This
  one is load-bearing: every fail posture that depends on it is currently wrong in three files.
- The `tgenabled` predicate exists in three incompatible forms; 23 refuted `'R'` as enforcing
  **live on PG 14.24**, which settles it.

**B. Triage the 33 repair-introduced defects.** Also enumerated per document. The ones that
are money-real rather than editorial:

- Doc 19 §1.3 routes `ModelPrice` components through the exact codec, but they are JS
  `number`s — as written it refuses every correct price book.
- Doc 20 §4.3's upsert has no backing unique index and its column list omits `NOT NULL`
  columns, so it cannot create the row it exists to create.
- Doc 20 §5.3 wraps `DROP INDEX CONCURRENTLY` in a `DO` block; executed on 16.14, that errors.
- Doc 21 §2.6's ramp `GREATEST(...)` silently imposes a ceiling on a host that opted out, and
  is inert for the platform scope — the only scope a money incident halts.
- Doc 22 §4.5 uses `kind_is_return(kind)` inside a normative `CHECK` and never defines it.
- Doc 23 admits `tgenabled = 'R'` as enforcing; refuted live on the floor version.

**C. Then the integration proper, which nobody has started:**

1. Assign final invariant numbers **from 86**, append-only. Documents carry
   `NEW-<doc>-<letter>` placeholders precisely so this can be done once, centrally.
2. Assign every migration ordinal centrally. **Never rename an existing basename** —
   `MIG5`: `isStubPublished` matches by basename, so a rename makes a live host re-create a
   table it already has.
3. Patch the shared literals in the existing documents: `08` (invariants), `09` (error codes
   and their three `Record` rows), `10` (catastrophes), `11` (stub inventory and the
   capability table), `12` (single-source `MONEY_CRITICAL_MODULES` per ruling), `14` (risks),
   `16` (`DB_GUARANTEE_PROOFS`, `DOCTOR_CHECKS`, `GATE_IDS`, `WAVE_GATES`, checklist items).
4. Update `TRACEABILITY.md`: add the seven documents to §1, **declare each one derived in
   §2b** (they claim no source range; a document that is neither claimed nor declared fails
   the gate as an orphan), add any new identifier families to §3, and move the pinned counts
   in §4.
5. Fix the three stale prose counts the audit found and the checker reproduced: "all eight
   `DB_GUARANTEE_PROOFS`" over a twelve-row table (twice), "the sixty-four bombs" over a table
   pinned at 66, and "`R1`–`R18` are the risks" over a table running to `R19` plus `R2b`.
6. Recompute the capability graph. `check-traceability.mjs` derives each profile's file count
   as `baseline + Σ(own stubs of the transitive closure)`, with `baseline` scraped from the
   phrase "on top of today's 6". Today's published 7 / 36 / 39 / 44 verify. Adding one RLS
   stub each to `commitments`, `usage`, `pricing` and `documents` moves them to 7 / 39 / 43 /
   48 and `migration-stubs` from 40 to 44 — **re-derive from what the documents actually add
   rather than trusting that arithmetic.**
7. Write `REMEDIATION.md`: each of the 45 findings → the document that closes it → its
   invariant → its mechanism and tier → its test. This is the evidence artifact; without it
   the claim that the findings are closed is exactly the prose the whole rebuild rejects.
8. Run `node check-traceability.mjs --self-test`, then the real run with `--sources=<dir>`
   (or `CONTO_DESIGN_SOURCES`); it fails rather than skips when it cannot read the two frozen
   source plans.

---

## 4. Two judgement calls that are the human's, not mine

1. **Density.** The seven documents are 855–1129 lines each (~656 KB total) against a corpus
   whose largest existing document is 30 KB. Some of that growth is real: the house
   obligations that were missing (`exports` **and** `typesVersions`, the api-extractor golden,
   `COMMAND_GATES` entries, a control fixture per scan, live-verification notes) are bulky.
   Some may be over-specification. A document nobody reads to the end is the other face of the
   theatre this rebuild set out to remove. **A density pass was flagged and deliberately not
   performed**, because cutting without the author's intent risks removing the mechanism and
   keeping the prose.

2. **The default topology.** Doc 17 sets `topology` to `two-role` by default. That is the
   safer default and it makes several guarantees real, but it is a **breaking demand on every
   existing host**, and three sibling documents currently assume the opposite. Whoever
   integrates must settle it deliberately, not by whichever file is edited last.

---

## 5. A live defect in shipped code, found on the way

`packages/core/.../audit_immutability_control.ts` selects `tgname` and never `tgenabled`, so
**a disabled immutability trigger reads green today**. This is a production defect in existing
code, not a design gap, and it deserves its own item rather than a parenthesis in a design
document. Doc 23 refuted `'R'` as an enforcing state live on PG 14.24, so the correct
predicate is `tgenabled = 'O'` (plus `'A'`), not `tgenabled <> 'D'`.

---

## 6. Standing constraints

- Commits as `arcoders`, no `Co-Authored-By` trailer. **Nothing is pushed without the user's
  word.**
- Identifiers are append-only under `D7`: added, never renumbered, never reused.
- PostgreSQL **14** is the declared floor. `security_invoker` is 15 and is therefore not
  available; anything that needs it must either raise the floor with a written reason or use
  the `FORCE ROW LEVEL SECURITY` path.
- Verify SQL on a live server before writing it as fact. That discipline is what made both
  panels credible, and it is why several confident-sounding claims in the first draft were
  wrong.
- The user's brief, in their words: no theatre, no slop, no duplication, nothing hardwired,
  enterprise grade, robust for production and real traffic, and invariants are not a game.
