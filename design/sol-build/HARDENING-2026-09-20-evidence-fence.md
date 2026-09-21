# Hardening, 2026-09-20: the fence was watched on the path where it refuses and never on the path where it lets through

This is the commit before the wave 2 carry manifest, and it exists because that manifest will rest
on the machinery repaired here. `DECISION-2026-09-19-greenfield-execution.md` section E requires a
file-level carry manifest to land before wave 2 starts, and every committed measurement that manifest
will read arrives through `_evidence/corpus.mjs`. Five defects were found in that path, four of them
reproduced by running, and the fifth is the reason the other four were invisible.

Nothing here is a carry and nothing here is wave 2. `CROSSWALK.md`, `DEMAND-COVERAGE.md`,
`INVARIANTS.md` and `BUNDLE-IMPACT.md` are untouched in content, and the two committed censuses of
the frozen monorepo come out of this commit byte-identical, which section F proves by re-deriving
both against the tree they measured.

## A. What was wrong, and the one sentence under all of it

`_evidence/corpus.mjs` is the fence wave 1 built so that a scanner written against the frozen
monorepo refuses here instead of printing a zero. Wave 1's own closing round then opened one door in
it, `--corpus <dir> --print`, on the argument that an artefact nobody can re-derive is protected and
unfalsifiable at the same time. That argument is right and the door is right. What nobody did was
watch it.

`check-evidence-corpus.mjs` had two behavioural rules and both of them watch a scanner being
STOPPED. Rule 6 spawns each scanner with no corpus and requires the fence's refusal. Rule 7 spawns a
CORPUS scanner over a corpus of empty roots and requires its subject floor. Rule 4 asks for a floor,
and it asks CORPUS only. So every instrument the bundle had pointed at the half of the fence that
was already safe, and the half opened that same morning had nothing on it at all. An admission with
no gate is a control resolved, documented and read by nobody, which is the R4 shape this programme
exists to delete, arriving one level up with the fence itself as the control.

Four defects lived on that unwatched path and the fifth is a count.

**One. `abi-partition.mjs` wrote on the `--print` path, and the two scripts that looked correct were
correct by accident.** It carried a bare `writeFileSync`; its siblings carried
`if (corpus.write !== false) writeFileSync(...)`. Reproduced in a copy: a sentinel of 22 bytes in the
output's place came back a full 24999-byte census, exit 0. And the guard the other two carried could
never fire. `decide()` refuses a HISTORICAL run that is not `--print`, and on a `--print` run the
flag is always false, so `corpus.write !== false` is false on every reachable run of either script.
One contract, three implementations, all three unreachable as written, two of them harmlessly. That
is why a reviewer reading two correct-looking files could not see the third: a dead branch reads as a
mechanism.

**Two. No historical census had a subject floor.** Fourteen `assertWalked` call sites across the
eight CORPUS scanners, zero across the four ABI scripts. Pointed with `--print` at a corpus whose
four declared roots exist and are empty, `abi-demand.mjs` exits zero printing a census of zeros,
which is the quiet zero the whole directory exists to refuse, reached through the door the fence
opened.

**Three. A committed artefact read by a bare relative path is read out of the corpus.**
`declareCorpus` moves the process into the corpus, deliberately, so that each scanner's relative
walk resolves against it. `abi-supply.mjs` then read `design/sol-build/_evidence/abi-demand.json` by
a bare string, and `abi-partition.mjs` read the same file the same way. Against any ordinary corpus
that is a raw ENOENT with exit 1, which this bundle reads as a finding rather than as a refusal.
Against the one corpus anybody would ever point these at it is worse than a crash: the frozen tree
carries an untracked copy of this bundle, censuses included, so the re-derivation opened to make a
census falsifiable was reading, in its only real use, a copy of the census it was re-deriving. The
two copies are byte-identical today by luck, and nothing held them so.

**Four. Rule 7 had never been watched.** It exists because rule 4 counts `assertWalked(` as a token
and never reads its argument, so `assertWalked(1, ...)` satisfies rule 4 in one edit. The self-test's
case 4 deletes the floor's LINE, which rule 4 catches from source. No case ever planted the constant,
so the only rule that can tell a real floor from a token had no mutant of its own.

**Five. The self-test counted itself wrong, in three places with three different values.** Eleven
`say` calls ran; two hard-coded literals printed twelve; `CLAUDE.md` repeated twelve;
`WAVE-1-2026-09-20-root-and-skeleton.md` said nine.

## B. The repair, and why the write is absent rather than guarded

The fence takes the write. `decide()` no longer returns `write` and no script carries a guard: a
census hands its value to `publish`, which serialises, hashes, compares against the committed file
and reports. There is no branch in it that writes, for any kind. The scripts import no writer from
`node:fs` at all, and rule 8 is what holds that in source.

A committed artefact is reachable only through `artefact(rel)`, which resolves against `REPO_ROOT`,
captured when the module loads and therefore before any chdir, and which refuses a path the scanner
did not declare. The set of files a scanner can read out of this bundle is now the set it wrote down,
and a corpus cannot redirect one.

`--print` gains a fourth exit code, `DIVERGED`, 4. A re-derivation either reproduces the committed
census or it does not, and folding the second outcome into 1 would have put it in the same bucket as
an uncaught throw. The first draft of rule 9 did exactly that and its violation message told a future
reviewer that exit 1 meant a chdir'd read, which is a docblock making a diagnosis its code cannot
make. With four codes the rule states what it expected and never guesses what happened.

Both historical censuses gained a subject floor, and `abi-demand.mjs` has exactly one on purpose. A
second floor on the files its walk visited would fire FIRST over the empty corpus rule 7 builds, and
rule 7 is the only thing that ever plants a constant into the subject floor. A floor masked by
another floor is a floor nobody has watched, which is defect four in a new place.

## C. The finding that changed the shape of the commit: `abi-partition.mjs` was never a measurement

The straightforward repair is to take the write away from all three scripts. Applied to
`abi-partition.mjs` it closes a door with nothing behind it.

That script walks no tree. It reads the committed demand census and applies an owner map written by
hand, whose rows are the boundary decisions of `02-boundary.md`, and `build-crosswalk.mjs` reads its
output to render `CROSSWALK.md`. Take its write away and the first boundary decision that moves a row
leaves a generated 25 KB JSON with nothing able to rewrite it, and the only way back to green is
editing a generated file by hand, which is the one thing this repository forbids outright.

So it stops being a measurement. It is `build-abi-partition.mjs`, a generator of this bundle, found
by `check-generators-honour-check.mjs` by name, whose `--check` renders and compares and never
writes, and whose output is discovered by that gate running it and seeing what it wrote. It
reproduces the committed `abi-partition.json` byte for byte in this repository with no corpus and no
frozen tree, which is section F's fifth run and is the fact the move rests on.

What this makes into a rule, rather than a habit, is that **the input decides the kind**. A
HISTORICAL scanner that names no corpus root is now a violation with a reason: a historical census is
the record of a measurement, so it reads a tree, and one that reads only committed artefacts is a
derivation and belongs with the generators, where a `--check` can judge it.

## D. The defect inside the file that moved, which no lens was looking for

`abi-partition.mjs`'s docblock said, for three months and in these words, that "a symbol with no row
fails the run rather than defaulting to sol. Defaulting to sol is how core's boundary was built." The
line eight lines below it was `const owner = OWNER[e.symbol] ?? 'sol'`, followed by a counter that
printed and refused nothing. Of the 158 symbols it partitions, **130 have no row** and are assumed to
be sol's by exactly the default the sentence indicts. The file that names the failure mode commits
it, and says so in prose within a screen of the code.

Refusing today would be a red gate with 130 undecided boundary calls behind it, and making 130
boundary decisions is design work, not a repair. So the number is a declared ceiling in the
generator's own source, in the discipline `invariant-debt.json` already uses: the run fails when it
rises AND when it falls without the ceiling falling with it, so the list can only shrink and every
step is a diff a reviewer reads. The docblock now says what the code does.

The same line carried a second, latent defect. `OWNER[e.symbol] ?? 'sol'` on a symbol named
`toString` reads a function off `Object.prototype`, the `??` does not fire, and `e.symbol in OWNER`
is true, so it never reaches the unowned set either. No symbol in today's census is named after a
prototype member, which makes it latent rather than live. The lookup is `Object.hasOwn` and the
self-test plants `toString` directly.

## E. What is left, named, with the wave that takes it

- **The 130 boundary decisions themselves**, and they are design rather than repair. The ceiling
  holds the count and cannot tell a right decision from a missing one.
- **A prose reference to a bundle-level `build-*.mjs` resolves to nothing.** `check-crossrefs.mjs`
  resolves three shapes: a numbered document, a dated record, and an `_evidence/` path. Moving this
  instrument out of `_evidence/` therefore cost it a checked citation, which the gate proved by going
  red on the old path and staying silent on the new one. The fourth shape belongs with the carry
  manifest's commit, which raises the same question for its own generated table, and is named here so
  it is not discovered there.
- **The `--print` path of `abi-report.mjs` and the eight CORPUS scanners** is unchanged and
  unexercised by rule 9, whose subject is HISTORICAL scanners. They do not publish a census, so there
  is no choke on them to watch.
- **`DECISION-2026-09-19-greenfield-execution.md` lines 159 and 220** describe three scripts that each
  end by writing a census. That was true of the tree on that date and is corrected here by name
  rather than rewritten there, because a record states what a pass measured when it ran.

## F. The runs

`_evidence/fence-2026-09-20/RUNS.md` carries all eight with their commands and their output, and
`_evidence/fence-2026-09-20/reproduce-the-write.mjs` is re-runnable. It is kept in the state it
reached rather than the state it started in, because its first version compared content hashes,
saw none move, and reported that the run had not written. It had written: it wrote the same bytes
back. A content hash cannot see an idempotent overwrite and neither can a size, which is why the
gate's own `fingerprint` could not have caught this defect either and now carries a modification time
beside the hash, the shape `check-generators-honour-check.mjs`'s `snapshot` reached first and argues
for in its own docblock.

The two load-bearing lines, reproducible by anyone holding the frozen monorepo at `e861abd`:

```
censo _evidence/abi-demand.json: 180187 bytes sha256:7eee755f...  IDENTICO
censo _evidence/abi-supply.json:  17782 bytes sha256:e273e50b...  IDENTICO
```

That is the claim `WAVE-1-2026-09-20-root-and-skeleton.md` made for three files without producing it
for any, while its own finding 44 recorded that it had re-derived one of the three. Both corrections
are noted in that record beside the sentences they correct.

## G. The closing round

**Behaviour-only closing round, 2026-09-20.** Forbidden to its lenses: wording, house voice, naming,
formatting, comments, docblocks, documentation, markdown, the shape of this record, counts in prose,
cross references, and anything whose repair is an edit to prose rather than a change to what happens
when code runs.

Five lenses over what the code does when it runs. One mutated every rule the commit adds and asked
which mutation stays green. One walked the commit as a person who had just pulled it, from a copy
holding `design/` and `scripts/` alone. One hunted every place it reports success over an absent
subject. One attacked the two mechanisms the commit built. One was given the side and told to argue
that landing it leaves the repository worse off.

**They raised 24 numbered findings, 10 of them blocking**, and 23 of the 24 were reproduced by
running. The count is not the result. The result is that **three of the ten blocking findings are
mechanisms this commit wrote that morning and presented as forcing something they did not force**,
which is the shape the commit exists to remove, committed by the commit that removes it. Rule 8's
docblock said rule 9 covered the import forms it could not see; that was true for two of the eleven
scanners. The choke's two branches were asserted on one side only. Both refusals installed for the
chdir'd read were unreachable from every test, so the sentence that a committed artefact is
reachable only by a declared name was enforced by nothing.

And one finding is worse than an overclaim. Rules 7 and 9 built their fixtures by joining strings a
scanner declared onto a temporary directory with no containment check, so a declared corpus root or
a fixture key that climbs out made the gate itself truncate an arbitrary file on the drive and
report nothing, because all three of its fingerprints look only inside the corpus, the bundle and
the tree the children run in. A gate that builds a fixture out of untrusted strings is a write
primitive, and a person runs this one with a single command.

Findings 9, 12 and 22 are one defect reached independently by three lenses, and they are numbered as
the lenses raised them.

1. Nine of the eleven scanners have no write tripwire: rule 8 reads one import form and the
   top-level fingerprint covers the bundle alone. **Confirmed**, blocking, applied. The writer scan
   reads five forms across both specifiers and both quote styles, and reports a namespace or default
   binding as a writer by construction, there being no read-only way to bind the whole of the
   filesystem module. The main entry fingerprints the whole scratch root, so a write into
   `packages/` by a COMMITTED scanner, which takes no chdir, is seen. Cases 19 and 19b.
2. The choke's equality branch is asserted by nothing, and rule 9 is built so it cannot be.
   **Confirmed**, blocking, applied. The comparison could be replaced by a constant false with every
   gate and all twenty-one cases green, turning every future re-derivation into a divergence that is
   not one. Cases 22 and 22b drive both branches on the real committed census, with the process exit
   code saved and restored.
3. Both refusals added for the chdir'd read are unreachable from every test. **Confirmed**,
   blocking, applied. The artefact resolver splits into a pure half and a wrapper that exits, and
   this gate now imports the fence's pure functions, which it had never imported although their
   docblock has said since wave 1 that they exist so the gate can plant every branch. Cases 23 and
   23b.
4. The second subject floor in `abi-supply.mjs` is masked by the first, so rule 7 can never reach
   it. **Confirmed**, blocking, applied. One floor now, reached by both emptiness conditions. This
   is the masked-floor defect section B of this record describes avoiding in `abi-demand.mjs`,
   committed one file away in the same commit.
5. The owner map's closed set of destinations is checked only on rows the census reaches, and five
   of the thirty-two rows are not among them. **Confirmed**, applied. The validator walks the whole
   map. Two cases in the generator, one of them a null mutant.
6. The gate's subject is one file extension, so renaming a census producer removes it from every
   rule while the printed count goes quietly down by one. **Confirmed**, applied. Three extensions,
   plus a declared floor on the scanner count.
7. Deriving the self-test case count removed the disagreement and installed no floor. **Confirmed**,
   applied. A declared case floor here and another in the generator. Case 24.
8. The modification-time half of the fingerprint can be beaten by an idempotent rewrite that shares
   a tick with the sample. **Refuted**, not reproduced at the timings a process spawn produces.
   Recorded because it would matter to a future rule that fingerprints either side of something
   faster than a spawn.
9. `build-invariants.mjs --check` is red, and it is the first command of CI's first step.
   **Confirmed**, blocking, applied. `INVARIANTS.md` regenerated: nine lines, all of them line
   numbers moved by this commit's edit to `03-abi.md`.
10. Run from anywhere but the repository root, the re-derivation reports a divergence that is not
    one instead of refusing. **Confirmed**, applied. The fence checks the committed output is
    reachable on the print branch, beside the artefacts check.
11. The gate is three to four times slower, and the cost is the content hash rather than the extra
    children. **Confirmed**, applied in part. Rule 9 fingerprints two trees rather than three, the
    bundle being a subtree of the tree the children run in, so it was hashing the same files twice
    for a violation that cannot fire alone. The content hash stays and is paid on purpose: without
    it the fingerprint cannot see the same-size overwrite that is the whole defect.
12. `build-invariants.mjs --check` is red on this working tree. **Confirmed**, blocking, applied.
    The same defect as 9, reached by a second lens.
13. Rule 8 passes a scanner that writes during the gate's own run, and the coverage its docblock
    hands to rule 9 does not exist. **Confirmed**, blocking, applied. The same repair as 1, and the
    docblock now says which half each rule holds.
14. `abi-supply.json`, one of the censuses the fence exists to protect, emptied to two bytes leaves
    every gate green. **Confirmed**, applied in part, and the rest is named in section E. Every
    HISTORICAL scanner's committed answer is refused when it parses to nothing. The digest ledger
    is NOT taken: what pins those bytes is that they are committed, and a census that moves shows in
    the diff. The floor closes the collapse to zero, which is the failure the fence exists for, and
    it cannot tell a right census from a wrong one.
15. With every case disarmed the self-test prints a pass over zero cases and exits 0. **Confirmed**,
    applied. The same repair as 7.
16. A malformed fixture kills the gate with an uncaught error, abandoning every other rule mid-run.
    **Confirmed**, applied. The read and the parse are a named violation. Case 21.
17. Declared fixture and output paths are resolved by basename, so a path that escapes the evidence
    directory is silently answered by a different file. **Confirmed**, applied. A declared path must
    be a plain name inside that directory. Case 25.
18. Rule 9 writes the scanner's fixture into the corpus with an unvalidated key, so a fixture entry
    makes the gate overwrite any file on the drive, outside every fingerprint. **Confirmed**,
    blocking, applied. A containment check before anything is built. Case 20b.
19. The same missing containment in rule 7, through a declared corpus root that traverses upward,
    truncating an arbitrary file with no violation returned. **Confirmed**, blocking, applied. One
    helper at both call sites, because repairing one leaves the gate writing through the other.
    Case 20.
20. Rule 9's only catch of the chdir'd read is conditional on the fixture, and the fixture is the
    scanner's own declaration. **Confirmed**, blocking, applied. A fixture may not plant this
    bundle's shape inside a corpus, which kills the class: a bundle-shaped path in a corpus is a
    corpus copy of this bundle by definition. Case 20c.
21. Rule 9 goes red against an untouched scanner when the re-derivation reproduces the committed
    census, the outcome its own message calls legitimate. **Confirmed**, blocking, applied. The rule
    accepts both doors of the choke and reads the exit code against the census line rather than
    instead of it, and its message reports what it saw, because a run can print that line and still
    end on another code, which is what a scanner does when it publishes and then crashes on an
    artefact the chdir moved under it.
22. The commit turns `build-invariants.mjs --check` red, and that one red hides five further CI
    commands including the two this commit adds. **Confirmed**, blocking, applied. Both design steps
    collect failures and report every gate.
23. `check-evidence-corpus.mjs`, the gate this commit exists to build, does not run in CI on this
    commit. **Confirmed**, applied. The same repair as 22, and it is finding 31 of wave 1's round
    arriving again by another route.
24. Rule 9 makes the gate 2.6 times slower, and a third of its fingerprint work walks the same files
    twice for a violation that can never fire alone. **Confirmed**, applied. The same repair as 11.

**What the lens with a side could not support.** Four of its five handed lines did not survive being
run, and they are recorded because a side that only finds what it was given is not a lens. Moving
the partition instrument out of the evidence directory does not remove it from a gate that ran it:
discovery is by name pattern, so the move needed no edit, the generator gate went from seven
generators to eight, and it does not merely diff the output, it discovers the output by running the
generator. The other three it tested and reported unsupported.

**What is true after the round.** Both mechanisms this commit built were broken by the lens assigned
to break them, and the repair of each is a case that was watched going red first. Every number in
sections A to F came from a command in `_evidence/fence-2026-09-20/RUNS.md`. This gate's self-test
count is 33, derived, with a declared floor of 30 beneath it.
