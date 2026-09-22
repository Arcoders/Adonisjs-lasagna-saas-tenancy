# INSTRUMENT 2026-09-21: the carry manifest, and the census that could not be born

`DECISION-2026-09-19-greenfield-execution.md` section E requires a second generated table before
wave 2 starts, one row per source file of the frozen package carrying its destination, its entry
point and one of carried, rewritten or dropped. This is that instrument. It lands with **368 rows
and none of them decided**, because the user's decision of 2026-09-20 is that the manifest arrives
in two commits: the instrument with the unrowed count as a ceiling that only shrinks, and then the
verdicts. Nothing is carried in this commit and no file of the frozen tree is copied here.

What it cost to land was not the table. It was a hole in the fence that repair of 2026-09-20 had
left, a defect in this commit's own scanner that reproduced the failure shape the scanner's docblock
argues against, and five numbers in four committed documents that the measurements refute.

## A. What is here

| Artefact | What it is |
|---|---|
| `_evidence/carry-surface.mjs` | The census scanner. Walks the package frozen at `e861abd` and measures the 368 files a carry has to decide about. |
| `_evidence/carry-surface.json` | Its committed answer, 141657 bytes, re-derivable with `--corpus <dir> --print`. |
| `_evidence/carry-surface.fixture.json` | The smallest corpus it can walk, which rules 9 and 10 of `check-evidence-corpus.mjs` build. |
| `build-carry-manifest.mjs` | The generator. Joins the census to a hand-written placement map and to two other committed artefacts, with 26 self-test cases. |
| `CARRY-MANIFEST.md` | The table. 368 rows, 0 placed. |
| `take-census.mjs` | The one write in the arrangement: it takes a census for the first time. 20 self-test cases. |
| `bundle-files.mjs` | One copy of what this bundle's markdown files ARE, for the two gates that used to carry one each. |

The generator reads three committed artefacts and walks no tree, which is forced rather than chosen:
`check-generators-honour-check.mjs` runs every generator with no arguments in a scratch tree holding
`design/` and `scripts/` and nothing else, so a generator that reached the frozen monorepo would
fail in any environment but this one machine.

## B. The fence had no way in, and the refusal named the wrong cause

The first run of the new scanner, from the repository root, against the tree it measures:

```
> node design/sol-build/_evidence/carry-surface.mjs --corpus C:/multitenancy-package --print
carry-surface.mjs reads _evidence/carry-surface.json, which is not here. Those are artefacts
committed in this bundle, read by a path relative to the repository root, so run it from there.
exit 2
```

**Observed.** The advice was already being followed and the diagnosis was wrong. `decide` folded two
different situations into one check: a scanner run from the wrong directory, which that message
fixes, and a census that has never been taken, which no command anywhere could fix. The two censuses
this bundle holds were committed on 2026-09-08, before the fence existed, so nothing had ever needed
a way in, and an arrangement with no way in is one a person leaves by hand. By hand here means a
throwaway script carrying a `writeFileSync`, which is the exact shape rule 8 of
`check-evidence-corpus.mjs` exists to keep out of that directory.

**The repair does not spend rule 8.** `inspect` applies that rule to `corpus.mjs` by name, on the
argument that if the module holding the choke can write then the whole arrangement is decoration.
That argument is right, so the fence renders the census, hashes it and prints it between markers
with the digest on the line above, and `take-census.mjs` captures those bytes, checks them against
the digest and performs the single write. The fence still imports no writer.

Birth is admitted under the same conditions as a re-derivation plus two of its own: the committed
file must not exist, and the caller must have typed `--emit`. A census is born once. Asking again
over a census that is here is refused by the fence before the scan runs, and **rule 10 of
`check-evidence-corpus.mjs` is what watches that refusal**, because the lesson of 2026-09-20 is that
`--print` was cut into the fence and went unspawned for a day with four defects behind it. The
admission half is driven by `take-census.mjs --self-test`, which plants a scanner with no census and
watches one being born, since no scanner here lacks one.

Three things the tool refuses are states this bundle has already reached once: a scanner named with
a path separator, which is how the gate of 2026-09-20 became a write primitive; a declared output
resolving outside `_evidence/`, checked here rather than inherited from the fence; and a payload
whose digest does not match what was printed, because stdout on a machine with another console
encoding is not a byte channel. Case 9 of its self-test drives the second one over a scanner the
fence deliberately lets through, so the containment is the tool's own and not a copy of somebody
else's.

## C. The subject, measured, and wider than the record that specified it

368 files: every file under `src/` (347, of which 346 are TypeScript and one is
`src/commands/commands.json`), the nineteen templates under `stubs/`, and the two at the package
root the published surface reaches, `configure.ts` and `index.ts`. 1582953 bytes and 37793 lines.

**The widening is the user's decision of 2026-09-20 and the hole was found by the record's own
closing round.** Section E says "one row per source file of the frozen `src/` tree"; finding 2 of
the round over that record confirmed that the two artefacts deciding what a host's database becomes
sit outside `src/` and that the record contains no occurrence of `configure` or `stubs`. A manifest
blind to them carries a kernel whose install step and whose migrations were never placed.

Every number the census prints reproduces a figure taken by hand on 2026-09-20 before any of this
was written: 346 TypeScript files at 1476238 bytes and 35447 newlines, 226 of them published by
core's re-export chains and 120 not, 148 published from more than one entry and none from more than
four, 155 reached from `.` alone, 44 reached only through a chain of length two or more, 37 commands
with no static import edge into them, 70 files carrying CRLF against the `* text=auto eol=lf` both
trees declare.

## D. Two reachability questions, a third kind of reach, and the R6 this commit committed

"Which entry publishes this file" and "does anything need this file" are different questions. Core
publishes 227 of the 368 through its re-export chains; 66 more are imported by a published file
without being published themselves. A manifest that asks only the first calls all 141 unpublished
and gives a reader no way to tell an internal implementation file from dead code, so each row
carries both.

**And the first version of this scanner got the third kind wrong, in the shape its own docblock
argues against.** Some files are reached by NAME rather than by an import edge. Thirty-seven
commands are loaded by `await import()` from paths in `src/commands/commands.json`, which the first
version counted. The nineteen templates under `stubs/` are the same shape one level out:
`configure.ts` publishes them into a host application by writing their names, so nothing imports one
and dropping them takes the install step's output with it. The first version called all nineteen
orphans. That is an absence folded into a value, committed by the file arguing against it, and it
was caught by reading the scanner's own output rather than by any gate.

`namedBy` is that reach and its rule is stated so a reader can disagree with it: a command is named
when `commands.json` lists its compiled path, and a template is named when its path or bare name
appears in `configure.ts` as a single-quoted literal. On this corpus it finds 17 of the 19. **The
two it does not find are a finding about the frozen tree rather than a limit of the rule**:
`migrations/create_worm_ledger_table.stub` and
`migrations/widen_tenant_audit_logs_actor_id_to_text.stub` are named by nothing anywhere in the
package that ships them, checked by hand across the whole frozen monorepo. The first has been
published into two host applications by something that is no longer there; the second is named
nowhere at all. The WORM ledger is what `13-audit-worm.md` rests on, so a carry that reads
`configure.ts` for its template list would ship a kernel whose audit chain has no migration.

After the fix: 227 published, 66 internal, 54 reached only by name, and **21 files reached by
nothing at all**, which is the honest orphan count and the one wave 2 has to decide about.

## E. Five numbers in four committed documents, corrected by measurement

**The 477 is not inflated, it is incommensurable.** `DECISION-2026-09-19-greenfield-execution.md`
lines 42 and 190 and `20-execution.md` line 163 say core publishes 634 symbols and the crosswalk has
no row for 477 of them. Re-derived from `_evidence/abi-supply.json` and `CROSSWALK.md`: core
publishes 634 **(entry, symbol) pairs** over 531 distinct **names**, because 94 symbols publish from
more than one entry and account for 103 pairs of the difference. Subtracting the crosswalk's 157
names from 634 pairs subtracts one denominator from another. The figures are 374 names with no row,
or 419 pairs. Neither is 477.

**The entry set is nineteen and three committed documents still said seventeen or eighteen**, in
five places: `20-execution.md` lines 97, 170 and 549, `22-manifest.md` line 650 and
`WAVE-0-2026-09-19-instrument-and-baseline.md` line 130, the last of which was already wrong on the
day it was written. All five are corrected. The repair that matters is not the five edits: the
generator **reads the set out of `03-abi.md` section 3** rather than carrying a copy, with a
declared floor of nineteen so a reworded table is a loud failure rather than a quiet one. A copy
here would have been the sixth place to correct.

`AUDIT-2026-09-14.md` is deliberately not edited. It says "seventeen entry points plus `/commands`"
and that is what it said; `03-abi.md` section 7 already records exactly that sentence, its line
numbers and the reconciliation, which is what a record is for.

**Finding 46 of that record's closing round is refuted by measurement.** It reads: "The mechanism
needs at least one source file whose exports land in two different sol entries, and the finding
shows none." There are three. `src/types/config.ts` declares symbols the crosswalk sends to `/types`
and to `/observability`; `src/services/hook_registry.ts` to `/types` and to `/sdk`; and
`src/services/quota_service.ts` to `/metering` and to the departing quota engine, which crosses the
package boundary rather than an entry point. The original verdict was reached by reading the
`/services` barrel. **Its conclusion survives and its argument does not**: a per-file table does
express the split, by placing the file once and letting a second barrel re-export it, and the
generator now refuses a row that contradicts the crosswalk rather than leaving two committed
artefacts to disagree while each reads correctly on its own.

Finding that at all required fixing the census: `export default class X` was recorded as `default`,
which lost the name, and 54 of the crosswalk's 157 placed symbols were declared by no file the
census could see, among them `HookRegistry`, `MetricsService` and eleven lifecycle events. One
placed symbol is still unattributed, `pgvectorExtensionCheck`, and it is a declared limit rather
than a gap somebody will rediscover.

## F. Two gates held one vocabulary in two copies

`check-record-closing-round.mjs` and `design/check-inputs-adjudicated.mjs` each carried its own
character-for-character copy of `NOT_A_RECORD` and `NUMBERED`. They answer the same question for
different reasons: which markdown files of this bundle are records. `CARRY-MANIFEST.md` is the fifth
generated table, and a table added to one copy and not the other is a record to one gate and not to
the other, so it would be asked for a closing round it cannot have while remaining a citable
adjudication it must never be. Both now import `bundle-files.mjs`.

## G. The fourth resolvable form, and the 91 reds the obvious version would have produced

`check-crossrefs.mjs` resolved three forms: a numbered document, a dated record, and an `_evidence/`
path. A generated table's name in a backtick span resolved against nothing, so a misspelt citation
of `CARRY-MANIFEST.md` would have read as a reference forever. That residue was named by
`HARDENING-2026-09-20-evidence-fence.md` and collected here because here is where it is needed.

**The obvious widening was measured before it was written and refused.** Requiring every file-shaped
span to resolve produces 91 violations over this bundle, and almost all of them are correct prose:
sixty name a guard a later wave builds, which is what a design bundle is for, and the rest name
files of the monorepo sol replaces or glob patterns. A rule that has to be silenced sixty times on
the day it lands is a rule nobody keeps.

Rule 4d is narrow for a reason that is a property of this repository rather than a preference: every
ALL-CAPS markdown name here is a generated table or a front door that exists today, and every
`build-<name>.mjs` is a generator that exists today, because a generator with no output fails
`check-generators-honour-check.mjs`. Both sets were green across the whole bundle on the day the rule
was written, which is the point. It cannot see a misspelt `check-<name>.mjs`, deliberately, and it
says so.

Two things the rule got wrong before the self-test caught them. It overlapped the record form,
because a dated record's name matches the ALL-CAPS shape too, and it reported every dated record
twice. The gate caught the second one in this very record, where a deliberately misspelt example
name inside a backtick span was resolved as a real citation and reported, which is the rule
working on the document describing it. And its
root list stopped at each bundle's top level, which reported `_evidence/step-0c/README.md` four
times for saying "a `RESULT.md` describes the day it was measured", a generic reference to four
files one level below it.

## H. What this commit does not do, named with the commit that picks it up

- **No verdict is taken.** All 368 rows are empty and `UNROWED_CEILING` is 368. The next commit is
  the verdicts, and the rule it inherits is that the count reaches zero before the first file is
  carried.
- **The manifest cannot tell whether a placement is right.** It checks that a row names a file that
  exists, an entry that exists, a verdict inside a closed set, a destination inside sol claimed by
  no other file, a wave that does not contradict `anchor-debt.json`, and an entry that does not
  contradict `CROSSWALK.md`. Whether `src/services/tenant_service.ts` belongs where somebody typed
  is what the review of the verdicts commit is for, and no gate here can stand in for it.
- **The 335 specs are outside this subject**, by the same decision that fixed the subject at 368.
  They are protected by section E's other rule, the cross-repository diff wave 2's commit records,
  and a manifest row would add nothing to it. Named here so it is a decision rather than an
  oversight.
- **`pgvectorExtensionCheck`** is the one placed symbol no census row attributes to a file. Wave 2
  decides it by hand.
- **The two unreferenced templates** are a verdict wave 2 owes: either `configure.ts` is missing a
  row, which is a defect in the frozen tree that the carry inherits, or they are dropped.

## I. The closing round

**Behaviour-only closing round, 2026-09-21.** Forbidden to its lenses: reading a docblock as
evidence, accepting a self-test as proof that a rule is WIRED, and closing a red run by editing the
thing being measured. Four lenses and every one of them ran rather than read: a mutant sweep that
plants a defect in each mechanism this commit writes and requires the gate holding it to go red, an
executor lens that types what a person would type from where they would type it, an R4 and R6 lens
over every new export and every new zero, and one lens given a side and told to argue that this
change leaves a maintainer worse off.

**14 numbered findings, six of them blocking, and every blocking one is in a mechanism written that
same morning.** Two are the defect the very files carrying them cite themselves as having removed.

1. **The census scanner's subject floor could be replaced by a constant with every gate green**
   [mutant] **Confirmed**, blocking, reproduced. `assertWalked(subject.length, ...)` rewritten to
   `assertWalked(1, ...)` left `check-evidence-corpus.mjs` green. Rule 4 of that gate counts
   `assertWalked(` as a token and rule 7 reads only the exit code, so two floors in one scanner are
   indistinguishable to the one rule that drives them: over an empty corpus the second floor
   answered with the same code and the real one was never tested. This file carried a comment
   arguing that ordering the two kept them from masking each other. It does not. That is the defect
   `abi-supply.mjs` documents having removed on 2026-09-20, committed again by the file citing it.
   Fixed at the root: one floor, and `packages/core/package.json` becomes a declared root the fence
   resolves before the scan runs, so the second condition is a refusal naming the file rather than a
   floor inside the script.

2. **Rules 7 and 9 of `check-evidence-corpus.mjs` built a declared root two different ways**
   [mutant] **Confirmed**, blocking. Rule 7 knew that a declared root can be a FILE and created an
   empty one; rule 9 called `mkdirSync` on every root. Finding 1's repair makes `carry-surface.mjs`
   the first scanner to declare a file root, so rule 9 would have created a directory where the
   fixture then writes a file, died on EISDIR and reported nothing about anybody. Found one commit
   before it would have fired. Fixed: one `makeRoot`, used by both.

3. **`take-census.mjs`'s own command line reported the wrong cause** [executor] **Confirmed**,
   blocking, reproduced. `node design/sol-build/take-census.mjs carry-surface.mjs` answered "no
   scanner was named". The index to skip is the corpus VALUE, and with no `--corpus` there is no
   such index; written as `i !== flag + 1` it was `i !== 0`, so the scanner named first was skipped.
   A refusal naming the wrong cause is exactly what section B is about, committed inside the tool
   written to repair it. Fixed at the root: the parse comes OUT of `import.meta.main`, where no test
   reaches, and is three self-test cases. The arithmetic was the symptom and the unreachable code
   was the cause.

4. **`--print` and `--emit` were accepted and ignored by every scanner that is not HISTORICAL**
   [executor] **Confirmed**, blocking, reproduced. `node design/sol-build/_evidence/test-audit.mjs
   --corpus <dir> --print --emit` ran an ordinary scan and exited 0, so a CI job could believe it
   had taken a census and have taken nothing. That is an absence folded into a value with the flag
   as the value. Fixed: the fence refuses a flag the kind cannot honour, with two cases and a null
   mutant.

5. **An emptied or reshaped `CROSSWALK.md` makes the new cross-check silently inert** [R6]
   **Confirmed**, blocking. `destinationsFor` would return nothing for every file, no row could
   contradict anything, and the run would be green over a rule that checked nothing. Fixed:
   `CROSSWALK_FLOOR`, the discipline `ENTRY_FLOOR` already uses, which moves in the commit that
   moves the table.

6. **Rule 10 was wired by nothing that anybody checks** [mutant] **Confirmed**, blocking, and the
   first repair of it was not one. Deleting the call to `emitIsRefused` from `inspect` left every
   gate green, because the self-test drives that function DIRECTLY: it proves the rule works and
   says nothing about the rule being reached. Giving it its own counter changed a summary line and
   caught nothing, and the sweep said so by surviving a second time. Fixed: rule 10 gains the floor
   rule 9 already had, so a run that exercised no scanner on the `--emit` path is a violation.

7. **A generator died on a raw `node:fs` stack when its committed input was absent** [executor]
   **Confirmed.** Exit 1 with a Node trace, which this bundle reads as a finding rather than as a
   missing file, and the census is precisely the file a person restoring a checkout is most likely
   not to have. `build-abi-partition.mjs` carried the same shape. Both refuse now, naming the file
   and the command that makes it.

8. **Three functions exported from a module nothing can import** [R4] **Confirmed.**
   `carry-surface.mjs` calls `declareCorpus` at the top of its body, which chdirs or exits, so it
   cannot be imported at all. An export from there is a surface that reads as tested and is reached
   by nobody. The keyword comes off.

9. **`frozenAt: 'e861abd'` was a literal the scan cannot verify** [assigned side] **Confirmed.**
   Pointed at another tree, the census claimed to be from `e861abd` anyway. It now takes the
   bundle's `FROZEN_AT`, so there is one constant rather than a claim per scanner, and the record
   says what actually makes the label falsifiable: `--print` against any other tree reports DIFIERE
   in one command, reproduced against a synthetic corpus.

10. **`check-crossrefs.mjs` rule 4d reported a misspelt name inside this record** [gate]
    **Confirmed**, and it is the rule working on the document describing it. Section G carried a
    deliberately misspelt example record name in a backtick span and the gate resolved it as a
    citation. Rewritten without the span.

11. **Rule 4d overlapped the record form and double-reported every dated record** [gate]
    **Confirmed.** A dated record's name matches the ALL-CAPS shape too, and rule 4's existing
    resolution already handles it against the right roots. Caught by an existing self-test case for
    a record cited from a README, which went from three violations to five.

12. **`check-record-closing-round.mjs` demanded this section** [gate] **Confirmed.** The record was
    written with a placeholder and the gate refused it, which is the one thing that gate can force.

13. **The assigned side: three arguments, one refuted and two confirmed** [assigned side]
    **Refuted** in its main claim and **Confirmed** in two costs it named. Its main claim, that
    birth re-opens the write the fence had just removed, does not survive being run: the write lives
    outside `_evidence/`, the fence still imports no writer, a second birth is refused before the
    scan runs with rule 10 watching that refusal over all three historical scanners, the tool's
    containment is its own rather than inherited, and the path that writes reproduces the committed
    bytes exactly, which was measured by deleting the census in a clone and re-taking it:
    byte-identical. The two costs stand. Rule 10 makes the cadence slower, measured at 0.63 seconds
    of 6.9, nine per cent, for the only rule watching the second admission path, and it is kept.
    Rule 4d will redden on a legitimate citation of a table a later wave creates, which is loud and
    one commit to fix, and is the trade the narrow shape was chosen for: the wide version measured
    91 reds on the day it would have landed, sixty of them correct prose about guards later waves
    build.

14. **The design gates are not faithful in a tree holding only `design/` and `scripts/`**
    [observation] **Confirmed.** Rule 4d resolves `CLAUDE.md` against the repository root, so the
    round's own mutant harness reddened on a defect that was the copy's rather than the gate's.
    Recorded because `check-generators-honour-check.mjs` builds exactly such a tree, and the next
    rule that resolves outside `design/` will meet this.

**The sweep after the repairs: 30 mutants, 30 red, 0 survivors, and the null run green.** Every rule
this commit writes was watched failing against a planted defect and watched passing without one. The
evidence is in `_evidence/instrument-2026-09-21/`.

**What the round could not test.** Whether any of the 368 rows will be placed correctly, because
none is placed. Whether the two unreferenced templates are a defect in the frozen tree or a
deliberate retirement, which is a verdict wave 2 owes. And whether `namedBy`'s rule for templates
misses a name assembled from parts that are not the name: that was checked by hand across the frozen
monorepo for the two it does not find, and it is a stated limit rather than a measured absence.
