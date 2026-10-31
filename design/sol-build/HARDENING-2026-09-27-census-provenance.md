# Hardening, 2026-09-27: nothing tied a census to the code that produced it, and the first construct that fixed it had to be withdrawn by its own closing round

This is the commit before the demand census is re-derived, and it exists because that re-derivation had
nowhere to go. The panel of 2026-09-25 over the 368 carry rows took four decisions, and the third is that
`_evidence/abi-demand.mjs`'s matcher is repaired and the census retaken before any withdrawal row is
decided, because `abi-demand.json` feeds `CROSSWALK.md`, the crosswalk decides rule 4 of the carry
manifest, and rule 4 decides 87 destinations. Standing in front of that work, no command could replace a
census, and a larger thing was true that nobody had written down: **nothing in this bundle connected a
scanner to its census at all.**

Nothing here touches an invariant block. This record's own closing round is section G, and it is the
reason the mechanism in sections B and C is not the mechanism this commit started with.

## A. What was wrong, and the smaller half is the one that reads like the whole

`decide` in `_evidence/corpus.mjs` admitted two acts on a HISTORICAL census: a comparison,
`--corpus <dir> --print`, which re-derives and writes nothing, and a birth, `--emit`, admitted only when
the committed file is absent. Asked to replace a census because the SCANNER was repaired, the fence
answered with the refusal built for an overwrite, telling the caller to compare instead. That refusal is
right about the act it names and it answers a different question, which is the third time in five days
this arrangement has had no word for a state the work creates: a census had no way to be BORN on
2026-09-21, `check-anchors.mjs` had no word for a carry on 2026-09-24, and here.

**The larger half was not the missing word.** `abi-demand.mjs` was edited on 2026-09-20 in the fence
repair and no gate then asked whether the census committed on 2026-09-08 still reproduced under it. Run
against the frozen tree it does, and all three censuses do, which is luck rather than a guarantee: the
only thing that would have said otherwise is a `--print` run with the frozen monorepo in hand. The floor
beside it asks whether the census parses and holds an entry, which a stale census does. And the other
direction was worse: a census is a file in a repository, and a hand edit to one was invisible to every
rule here.

## B. The construct that was withdrawn, and why its failure is worth a section

The first version of this commit added a third act, `--rederive`, which replaced a committed census in
place, admitted only when the scanner's sha256 differed from a value recorded in a new ledger. Three
lenses of a behaviour-only round were run over it and it did not survive. The reason is not a bug in it:

**Its precondition had no postcondition.** The write set the ledger row from the scanner it had just
hashed, so after a supersession rule 12 compared a value to itself, and a committed supersession was
indistinguishable from the state the rule exists to forbid. Flipping one hex character of the ledger
admitted the act, replaced the 180187-byte census with **140 bytes**, rewrote the row back to the HEAD
scanner hash, and left `check-evidence-corpus.mjs` exiting 0 printing that three censuses were pinned,
with the scanner byte-identical to HEAD. The adversarial lens put it in one sentence: **the trust root of
the overwrite gate was the one artefact the gate could not check.** The ledger's own first three rows had
necessarily been typed by hand, with a throwaway `writeFileSync`, because no act in the arrangement could
give an already-committed census a row, which is the shape `take-census.mjs`'s docblock condemns and which
that docblock counted three times without counting this one.

**So the destructive act is gone and nothing replaced it.** Replacing a census is `git rm` the census and
then a birth: one deletion and one creation in one diff, reviewed in the place where every other decision
in this bundle is reviewed. No flag, no stray argument and no transient byte in a ledger can reach a
destructive write, because the tool holds none, and `_evidence/corpus.mjs` is byte-identical to HEAD in
this commit rather than rewritten by 96 lines. "A census is born once" is literally true of everything
`take-census.mjs` does.

## C. What is kept, and the one sentence that had to become true

**`census-derivations.json`** pins each census to its instrument and to its own bytes, and **rule 12** of
`check-evidence-corpus.mjs` holds it with no corpus needed. Two assertions, neither implying the other: a
scanner repaired with its census left behind, and a census edited by hand.

**The instrument is a CLOSURE, not a file**, and that is the round's structural finding. Hashing the
scanner's own bytes broke in both directions and both were measured:

- It missed the renderer. Every census reaches `_evidence/corpus.mjs`, whose `publish` serialises the
  value, and that module is excluded from the fence's `scanners()` so no row named it. Changing one
  function's indentation moved all three committed censuses at once, `abi-demand` from 180187 bytes to
  193207, `abi-supply` from 17782 to 19844 and `carry-surface` from 198724 to 224948, while the gate
  exited 0 and reported three pinned.
- It missed a sibling that had already cost this bundle a census. `carry-surface.mjs` reaches three
  readers in `../carry-readers.mjs`, moved out of the scanner on 2026-09-24 because the census they
  produced was wrong about thirteen files. Repairing one really does move the census, by 1593 bytes
  measured, and under a file-level hash the gate stayed green while the tool refused the repair saying
  "the instrument has not moved". That sentence was false and it refused the one act that would have
  recorded the repair.

`instrumentOf` walks the scanner's static relative imports transitively, after stripping comments, and
the digest is over the sorted list of module paths and hashes. It is **weaker than its name and says so**:
a digest of source bytes moves for a comment, and it answers "is this the same source that produced these
bytes", never "does this instrument still ask the same question". Only a run against the corpus answers
the second. The first version claimed the stronger reading in a docblock, and three lenses spent their
time proving the claim rather than the mechanism.

**Adoption is the second act, and it is what removes the hand-written ledger.** `--adopt` writes one
ledger row and never a census: there is no census write on that path. It is admitted only when the
committed census still reproduces under the instrument being recorded, which the scanner's own `--print`
run must report as IDENTICO. It also re-records a **moved** instrument, and that is what makes rule 12's
red clearable by an act rather than by a hand, because the state is ordinary: a docblock repair, a reflow,
or the `import.meta.main` guard this very commit adds. What keeps it from being a rubber stamp is that the
reproduction check has already run, so the only way to clear a moved instrument is to demonstrate the
measurement still holds. An instrument that changed the ANSWER cannot be recorded at all, and its refusal
names the deletion and the birth instead.

**Rule 13** watches `take-census.mjs`'s own self-test, because the adversarial lens went looking for what
enforced the rule authorising every write here and found nothing: the writer is not a scanner, so
`scanners()` skips it; no scanner imports it, so rule 11 never reaches it; and
`check-generators-honour-check.mjs` discovers generators by the `build-` prefix. Its self-test was the
whole enforcement and no register ran it.

**`PINNED_FLOOR` is a declared 3** rather than a test for zero, because rewriting one scanner's
declaration from HISTORICAL to COMMITTED dropped rule 12's subject from three censuses to two, green,
with a 180 KB measurement held by nothing.

**The corpus a row records is true rather than convenient.** The frozen monorepo is dirty today: thirteen
entries, three of them untracked `.ts` migrations under `apps/rental/database/migrations/backoffice/`, and
`apps/rental` is a declared read root of `abi-demand.mjs`, which scans `.ts`. The first version recorded
`e861abd` about a walk over a tree that is not `e861abd`. Rows now record `{"ref":"e861abd","dirty":13}`.
Those three files import nothing from core, so the census still reproduces and the defect was latent, but
the one committed record of WHICH tree a measurement describes could be wrong.

## D. Two defects in already-committed code, found by this work

**`carry-readers.mjs` ran its self-test on IMPORT**, guarded by `process.argv.includes('--self-test')` and
nothing else, and called `process.exit`. The moment `take-census.mjs` imported its comment stripper, and
the fence gate imported `take-census.mjs`, `check-evidence-corpus.mjs --self-test` printed that module's
35 lines and **exited 0 having run none of its own 59 cases**. A gate reporting success over a suite it
never ran, latent in the tree until an import edge exposed it. The guard is now `import.meta.main && ...`.
`check-generators-honour-check.mjs`'s rule 2 asserts that importing a module prints nothing and writes
nothing, and it passed over this file only because its own argv carries no such flag.

**Corrected 2026-10-31** by `WAVE-2-2026-10-31-the-carry.md`, whose closing round measured what this
repair cost. `import.meta.main` first exists in Node 24.2.0, and `engines.node` said `>=24.0.0` in both
manifests with no `engine-strict` and no `.nvmrc`, so on a 24.0 or 24.1 machine the global is `undefined`,
the guard reads false, and **all 33 scripts that carry it skipped their own body and exited 0 over any
subject**, `scripts/check.mjs` and `check-record-closing-round.mjs` among them. Reproduced with a real
24.1.0 binary: the ABI gate over a package that does not exist printed zero bytes and exited 0 where
24.15.0 refuses. So this repair closed a fail-open on an import edge and opened a wider one on a version
the floor admitted, which is the shape of swapping one representation of "I do not know" for another. The
floor is now `>=24.2.0` in both manifests with `engine-strict=true` and a `.nvmrc`, and every one of the
32 scripts whose guard is its own refuses with exit 2 and a reason when the global is `undefined`, rather
than skipping. Do not reinstate a main test whose truth depends on a feature newer than the declared
engine floor.

**Rule 12 proved itself on that very fix.** The guard moved `carry-readers.mjs`, the carry census's
instrument digest moved with it, and the gate went red. That is the guarantee the round said was missing,
firing on its first real occasion. Adoption then re-recorded the row after proving the census still
reproduced, and the census file was never touched, which `git status` confirms.

## E. The defects this commit's own plants found in mechanisms it had just written

Sixteen mutants are planted one at a time in
`_evidence/hardening-2026-09-27/mutate-provenance.mjs`, each restored, with a null run before and after.
Three did not go red on the first pass and all three were real:

1. **A refusal masked by an earlier refusal.** `decide` tested `!emit && !born` before `rederive && !born`,
   so the caller asking to replace a census was told to take one for the first time, and removing the new
   branch changed nothing because nothing reached it. This is the shape `abi-demand.mjs`'s subject floor
   was repaired for on 2026-09-21, one level up. Withdrawn with the act it belonged to.
2. **A gate rule wired where no cheap case reaches it.** Rule 12 was written beside the census floor,
   which sits after `inspect`'s `continue` for `run: false`, and every case planting a rule 12 defect uses
   `run: false`. All four reported green. It reads two files and spawns nothing, so it moved up with the
   source rules. This is finding 6 of the round of 2026-09-21 arriving by a different door.
3. **An inert case in this commit's own suite.** Case 19d exercises the instrument walk with a stub
   containing no comments, so nothing tested the comment stripping: the stripper was removed and the whole
   suite stayed green. Case 19e covers it now, with a commented-out import block, which is the form whose
   inner line really begins at column zero and really does match the anchored expression. A docblock line
   prefixed with an asterisk never could.

Two further results were my own predictions being wrong rather than defects, and both are recorded in the
mutation script beside the mutant: a shared exit code is caught by case 22b and not 22, and a broken
writer is caught by 13, 13b and 12z and not 13c, because 13c tests the absent-writer branch that mutant
leaves intact.

## F. The runs

All three censuses were watched reproducing before anything was touched, which is what makes the ledger's
rows true rather than convenient:

```
node design/sol-build/_evidence/abi-demand.mjs    --corpus C:\multitenancy-package --print   IDENTICO
node design/sol-build/_evidence/abi-supply.mjs    --corpus C:\multitenancy-package --print   IDENTICO
node design/sol-build/_evidence/carry-surface.mjs --corpus C:\multitenancy-package --print   IDENTICO
```

Every row in `census-derivations.json` was then written by `take-census.mjs --adopt`, each admitted only
after that run. No row in this commit was typed.

```
node design/sol-build/take-census.mjs --self-test              OK (50 casos, suelo exacto)
node design/sol-build/check-evidence-corpus.mjs --self-test    OK (59 casos)
node design/sol-build/check-evidence-corpus.mjs               OK (censos fijados: 3, escritor probado: si)
node design/sol-build/carry-readers.mjs --self-test            OK (33 casos)
node design/sol-build/_evidence/hardening-2026-09-27/mutate-provenance.mjs   16 mutantes, todos muertos
```

Thirteen of the fourteen design gates are green. `build-carry-manifest.mjs --check` is red and was red
before this commit: the layout rule landed in the working tree on 2026-09-25 is red by design until the
368 rows are taken, which is the commit after next.

`take-census.mjs`'s case floor is now EXACT rather than a margin. At HEAD it was 20 against 20 calls; the
withdrawn version set 36 against 39 and the round disabled three cases in silence, which is the slack
`check-evidence-corpus.mjs`'s own case 24 docblock records as the defect it was written for.

## G. The closing round

**Behaviour-only closing round, 2026-09-26.** Forbidden to its lenses: wording, counts, citations, specs,
evidence scripts. Three lenses sat over the construct of that morning, one of them given a side and told
to argue the change left a real operator worse off; it returned that verdict. A fourth, blast radius, did
not return before its session ended, and the three that did cover most of its subject between them, which
is said here rather than left to a reader to notice. A second round of six lenses over the reworked
arrangement, each in its own private copy and with every finding put to two adversarial verifiers, is
recorded in section I. They raised 20 numbered findings.

1. The precondition of `--rederive` left no postcondition in the tree, because the write reset the ledger
   row from the instrument it had just hashed, so a committed overwrite was indistinguishable from the
   state rule 12 forbids. One hex character flipped in the ledger replaced 180187 bytes with 140 and left
   every gate green with the scanner byte-identical to HEAD. **Confirmed**, and the act is withdrawn.
2. The instrument was hashed as ONE FILE and missed the renderer: reformatting `publish` in
   `_evidence/corpus.mjs` moved all three censuses while the gate reported three pinned. **Confirmed**,
   and the digest is now a closure.
3. The same blindness missed `../carry-readers.mjs`, so the one census whose readers had already been
   found wrong was the one the rule could not hold, and the tool refused the real repair with a sentence
   that was false. **Confirmed**.
4. Two states admitted neither act, so no command could leave them, and each refusal named the other act
   as its remedy. **Confirmed**; a birth now replaces the stale row of an absent census, and adoption
   writes the row of a census that has none.
5. An unparseable ledger was treated as an empty one, so a birth over it destroyed every other row and the
   header, exited 0, and committed the tool's internal `unreadable` flag as data. **Confirmed**;
   `readLedger` now returns a failure with no `censuses` key to walk.
6. A missing or wrongly typed `scanner_sha256` compared unequal to everything and so read as a moved
   instrument, admitting the write it existed to refuse, and a null row threw out of both the tool and the
   gate. **Confirmed**; `rowOf` checks the shape once.
7. Run from any tree carrying a copy of the bundle, both writes landed in THAT tree and the run reported
   success; the frozen corpus is such a tree. **Confirmed**; the tool compares its own directory with the
   one it would write into.
8. The recorded corpus provenance could be false, because the frozen monorepo is dirty and only its ref
   was recorded. **Confirmed**; rows record the ref and the count of dirty entries.
9. No rule spawned the third door, although this bundle's own rule 10 exists because a door went unwatched
   for a day. **Confirmed**; dissolved by the withdrawal, since there is no third door.
10. The rule authorising every write here was enforced by a self-test that no register ran. **Confirmed**;
    rule 13 runs it.
11. `parseBirth`'s docblock claimed the header word and the exit code were two assertions covering a state
    no single check sees, and `publish` derived both from one boolean, so the word was inert. **Confirmed**;
    withdrawn with the act it belonged to.
12. `targetOf`'s supersede-absent refusal was unreachable, because the fence answered first, and its case
    manufactured the state with a stub. **Confirmed**; withdrawn.
13. The suite's case floor lost the exactness it had at HEAD, leaving three cases deletable in silence.
    **Confirmed**; the floor is exact again.
14. Rule 12 was wired after `inspect`'s `continue`, so all four cases planting its defects reported green.
    **Confirmed**; it moved up with the source rules.
15. A new refusal in `decide` was masked by an earlier branch matching the same state and answering with a
    different cause. **Confirmed**; withdrawn with the act, and the masking shape is recorded in section E.
16. This commit's own case for the instrument walk used a stub with no comment in it, so nothing tested the
    comment stripping and removing the stripper left the suite green. **Confirmed**; case 19e covers it.
17. `carry-readers.mjs` ran its self-test on import whenever `--self-test` sat in argv and called
    `process.exit`, so one new import edge made the fence's suite exit 0 having run none of its 59 cases.
    **Confirmed**; guarded by `import.meta.main`.
18. A lens wrote a corrupted regular expression into `carry-readers.mjs`, a tracked file, its backslashes
    collapsed by a shell, because the lenses shared one scratch directory. **Confirmed**; reverted, and the
    second round gave each lens its own named directory. A read-only instruction to a lens is not a
    mechanism; the worktree the house cadence calls for is.
19. My own prediction that a shared exit code would be caught by case 22 was wrong: 22 is correct in both
    worlds and 22b is what catches it. **Refuted**.
20. My own prediction that a broken writer would be caught by case 13c was wrong: 13c tests the
    absent-writer branch, which that mutant leaves intact, and 13, 13b and 12z catch it. **Refuted**.

## H. What is left, named

- The demand census is **not** re-derived here. This commit is the provenance arrangement the
  re-derivation needs; the matcher repair is the next one and the panel's part 6 is its subject. Its
  measurements are already taken: the repaired reader finds 21 symbols the committed census cannot see and
  loses none, which `_evidence/hardening-2026-09-27/proto-demand-reader.mjs` re-derives.
- A machine without the frozen monorepo can read rule 12's red and cannot clear it, because adoption needs
  a `--print` run. That is honest rather than comfortable: what clears the red is evidence, and evidence
  needs the tree. It is declared here because this repository has shipped refusals on states a real host
  cannot leave and recorded that as a mistake in four places at once.
- `census-derivations.json` has a row per census and none for a generated table. `abi-partition.json`
  stopped being a census on 2026-09-20 and is a generator output with a `--check`, so
  `check-generators-honour-check.mjs` holds it and it needs no row.
- The instrument closure does not follow a relative DYNAMIC import, because anchoring at statement
  position is what makes a fixture string invisible and a dynamic import sits mid-expression where no
  anchor reaches. No scanner or sibling has one today.
