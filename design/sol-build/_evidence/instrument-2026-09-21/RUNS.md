# The runs behind `INSTRUMENT-2026-09-21-carry-manifest.md`

Every number that record states about a defect or a measurement came from one of the runs below,
taken on 2026-09-21 against `C:\LASAGNA` at `ed15a2b` with the frozen monorepo at
`C:\multitenancy-package`, `e861abd`, `packages/core` clean. Each one is re-runnable from the
repository root, and every mutation happens in a scratch copy of `design/` and `scripts/`, so the
committed tree is never the subject of an experiment.

## `round-mutants.mjs`, captured as `mutant-sweep.txt`

The closing round's first lens. It plants one defect at a time in each mechanism this commit writes
and requires the gate that claims to hold it to go red, then runs eight gates unpatched and requires
every one of them green. Thirty mutants, thirty red, no survivors.

It is kept because two of its mutants were survivors first, and both times the survival was the
finding rather than the harness. `assertWalked(subject.length, ...)` rewritten to `assertWalked(1,
...)` stayed green, which is finding 1: two floors in one scanner are indistinguishable to the rule
that drives them. And deleting the call to `emitIsRefused` from `inspect` stayed green even after
that rule was given its own counter, which is finding 6: a self-test that drives a rule DIRECTLY
proves the rule works and says nothing about the rule being wired, so the repair had to be a floor
in the main entry rather than a number in a summary line.

The harness itself carries a correction. Its scratch tree first held `design/` and `scripts/` only,
and the null run reddened on `check-crossrefs.mjs`, because rule 4d resolves `CLAUDE.md` against the
repository root. That was the copy's defect and not the gate's, and it is finding 14.

## `round-executor.mjs`, captured as `executor-lens.txt`

The second lens. It types what a person would type, from the repository root and from a
subdirectory, with arguments missing, in the wrong order, against a corpus that is not the frozen
tree, and in a clone whose census has been deleted. It asserts nothing: it prints an exit code and
the first line of what came back, because the subject is whether a refusal names the right cause.

Three findings came out of reading it. Section 4 shows `take-census.mjs carry-surface.mjs` answering
"no scanner was named" to a command line that named one, which is finding 3. Section 5 shows a
CORPUS scanner accepting `--print --emit` and running an ordinary scan, which is finding 4. Section
8 shows `build-carry-manifest.mjs --check` dying on `node:fs:441` rather than refusing, which is
finding 7, and it also shows the strongest evidence this arrangement works: with the census deleted,
`take-census.mjs` re-takes it and the bytes are identical to the committed file.

## `probe-477.mjs`, captured as `published-without-a-row.txt`

The re-derivation that corrects the 477 in `DECISION-2026-09-19-greenfield-execution.md` and
`20-execution.md`. It reads the two committed artefacts, `_evidence/abi-supply.json` and
`CROSSWALK.md`, and counts both denominators: 634 (entry, symbol) pairs over 531 distinct names, 157
placed, 374 names with no row and 419 pairs with no row, and 94 symbols publishing from more than
one entry which account for 103 of the difference. The figure 477 is 634 minus 157, which subtracts
a count of names from a count of pairs.

## `probe-split.mjs`, captured as `files-that-split.txt`

The measurement that refutes finding 46 of that record's closing round. It joins the committed file
census to the committed crosswalk and reports every file declaring symbols the table sends to two
different places. There are three. The probe reads `CROSSWALK.md` rather than the generator that
writes it, because that generator's map sits inside `if (import.meta.main)` and cannot be imported,
and a probe that parses another script's source goes quiet the day somebody reformats it.

It counts three where `build-carry-manifest.mjs` prints two, and the difference is not a
disagreement: the generator separates a sol entry point from a satellite package, so
`src/services/quota_service.ts` is reported on its own line as a file that splits out of the package
rather than between two entries.

## What none of these can tell

Whether any of the 368 placements to come is correct. Nothing here places a file.
