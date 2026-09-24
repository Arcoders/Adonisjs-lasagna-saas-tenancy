# DECISION 2026-09-24: sol's layout, written before the first row

`DECISION-2026-09-24-carry-verdicts.md` established that the destination column of
`CARRY-MANIFEST.md` rests on nothing committed, and the user decided that sol's `src` layout is by
subsystem and is written down before any row is taken. This is that commit. It lands `24-layout.md`,
the authority the 368 rows cite, and the two gate repairs the layout could not be honest without.

It takes no verdict. `UNROWED_CEILING` is still 368.

## A. What is here

- `24-layout.md`: twenty-seven top-level directories, nine placement rules applied in order, a
  thirty-three row table for the files no directory map can decide, and the honesty bound.
- `check-anchors.mjs` gains the state a carry creates: the file arrives and its mechanism does not.
- `build-carry-manifest.mjs` stops refusing a destination the anchor ledger gives to a later wave and
  starts refusing one it gives to an earlier wave.
- `02-boundary.md`'s BND-01 gets anchors and a wave, after appearing in no wave at all.
- Three decisions the user took on 2026-09-24, each measured before it was put to them.

## B. How the layout was reached, and why three proposals were not enough

Three layouts were designed from three starting authorities, the committed invariant anchors, the
fifteen numbered subsystem documents, and what MFT-07 forces about publication. Each was then attacked
by a lens told to argue it cannot place the frozen tree, and told to do it by APPLYING the rules over
the 368 files rather than by reading them.

**Both attacks that completed a measurement found the same shape.** The anchors layout placed 221 of
368 and deferred 101 files to a table it named and did not contain. The subsystems layout placed 64 and
handed 262 to the sentence "a file lands in the directory whose owner document owns the file's
subject", which names no procedure. A rule that reads as decisive and defers is the defect the layout
exists to prevent, and it appeared in two of three proposals at the point where the work is hardest.

The attacks also found defects worth keeping. One layout dropped `src/services/doctor/checks/index.ts`
unconditionally, and that file is the only declaration in the frozen package of `builtInChecks`, which
`CROSSWALK.md` publishes at `/health`, so the rule deleted a published symbol and named no carrier. One
cited five rule names in its examples that its own rule list did not define, including the rule placing
`configure.ts`. Both were reported by running the rules, not by reading them.

**The merged layout places all 368 and was checked with the committed gate rather than by assertion.**
Run through `build-carry-manifest.mjs`'s `validate()` against the committed census, entry table,
crosswalk and anchor ledger: zero violations. That proves the rows are well formed, and it says nothing
about whether any one of them is right, which is what section C of `24-layout.md` says in its own
words and what the verdicts commit's review is for.

## C. The three decisions the user took, and the measurement each rested on

**1. The anchor gate is repaired at the root, rather than dodged with two provisional filenames.**

The first draft of the layout renamed two files so that no carried file ever landed on a path
`anchor-debt.json` holds: `safe_fetch.ts` as `egress/fetch.ts`, which wave 9 would have renamed back,
and `backoffice_table.ts` as `qualify_backoffice_table.ts`. It argued that no committed gate changes,
and that was true and it was the wrong trade.

**Observed**, and it refuted the resolution this record's own author had reached an hour earlier from a
committed precedent. `20-execution.md:249` records that the pool's five ledger rows land in wave 3
"since `ConnectionLru` moved in wave 2 carrying them", which reads as licence to move a debt row to
wave 2 and carry on. Running the gate says otherwise: `check-anchors.mjs`'s debt branch sits inside
`if (!files.has(d.path))`, so a debt row stops covering its anchor the moment anything creates the
file, and an anchor into a file that exists without its marker is two violations however clearly the
ledger names its wave. Moving the wave silences the manifest generator and leaves the anchor gate red.

That is not six rows. Wave 2 carries 265 files into a tree waves 3 to 9 harden in place, so on the day
of the carry every anchor into a carried file goes red at once, over work whose own wave is written
beside it. **The gate had no word for the state a carry creates.** It has one now, and the mutant is
what makes it a rule rather than a permission: the same carried file with no debt row is still two
violations, so declaring the wave is what buys the silence and nothing else, and a marked anchor whose
pattern has left still fails whatever the ledger says.

**2. A file whose subject is a departing service departs with it, and one that merely imports one does
not.**

Ten landing files import a file the boundary sends to a satellite. Measured file by file, two of the
ten have the departing service as their own subject: `src/commands/tenant_gdpr_anonymize.ts`, whose
docblock says the erasure logic lives in `config.compliance.anonymize`, and
`src/services/evaluation_strategy_registry.ts`, which is the feature-flag evaluation contract. Both
depart. The other eight keep their subject and lose an import: a REPL that preloaded four satellite
services, a health snapshot that read a quota key, four provider installers, the built-in check list
and the quota service. They become `rewritten` rather than `carried`, and BND-01 is the authority,
because what removed the import is the membership test and nothing else.

Two of the ten could not have departed whatever the principle said: `doctor/checks/index.ts` declares
`builtInChecks` and `quota_service.ts` declares `QuotaReservation`, and `CROSSWALK.md` places both at a
sol entry, so `build-carry-manifest.mjs` refuses a `departs` row for either. A principle applied
without reading each file would have produced two rows the gate rejects.

**3. Wave 2 lands BND-01.**

`BND-` appeared zero times in `20-execution.md` and zero times in `anchor-debt.json`. The one rule that
would refuse a satellite module sitting inside sol was landed by no wave, declared no anchor, and
therefore could never go red, which is `01-diagnosis.md`'s R4 shape reached from the design side rather
than from the code. It matters here rather than in the abstract: `24-layout.md` section 5 leans on it
to keep `src/health/unpublished/` at 24 files from becoming the next `/services`. It lands in wave 2
because that is the wave that creates the directories, so the register can be born with a row for each
rather than in pieces. Its two anchors are declared debt for that wave.

## D. What the layout costs, measured over the 368

286 files land, 60 depart to the seven packages wave 10 builds, and 22 are dropped, every one of them a
barrel or the deleted `/internal`. 195 of the 286 change their relative path and 91 keep it. Of 770
resolvable local import edges among landing files, 674 change specifier text and 201 files need at
least one specifier rewritten, which is the mechanical bulk of wave 2. Nine files are renamed on
landing, and `20-execution.md`'s wave 2 already requires renames to be a separate step from the
byte-identical carry, so a reviewer sees nine lines rather than nine moves.

On the surface: 101 of the 286 landing rows publish from a sol entry and 185 do not. Seventy files core
publishes today land unpublished and thirty-seven more depart, so a consumer loses twenty-one of the
twenty-six typed failures, thirteen of the sixteen doctor checks and six of the twenty-one events. That
is the user's decision of 2026-09-22 doing what it says, and `03-abi.md`'s ABI-04 tag is what a host
re-opens a name through.

Sixteen directories are judgement and the document says which, thirty-three files are placed by a hand
table, and the three largest `unpublished/` directories are named as the ones to watch.

## E. What this commit does not do, named with the commit that picks it up

- **No verdict is taken.** The next commit is the 368 rows, and the ceiling reaches zero before the
  first file is carried.
- **The type closure is not computed.** `24-layout.md`'s rule 9 makes the published set a floor, and
  wave 2's first api-extractor run under ABI-02 is the oracle. The ceiling is measured at 52.
- **`packages/sol/package.json` still cannot ship what the layout lands.** `files: ["build"]`, one
  `exports` key, no `adonisjs` block and no copy of `commands.json` into `build/`. Wave 2's.
- **Two anchors move down one level in waves 3 and 4**, for `rls_boot_probe.ts` and `tenant_adapter.ts`,
  because neither carries a placed symbol and decision 3 lands both in `src/isolation/unpublished/`.
- **Four rows of the thirty-three are decided by a file's importers** rather than by a document that
  owns its subject, and `24-layout.md` section 10 names all four.

## F. The closing round

**Behaviour-only closing round, 2026-09-24.** Forbidden to its lenses: wording, counts, citations,
specs, evidence scripts. Every finding was reached by running something.

**6 numbered findings, two of them blocking.**

1. **The resolution this record's author reached from a committed precedent was wrong, and running the
   gate is what showed it** [executor] **Refuted**, and it is the finding the section is built on.
   `20-execution.md:249`'s `ConnectionLru` sentence reads as licence to move a debt row to wave 2, and
   the layout's own measurement refuted it: `check-anchors.mjs` keys debt on the file being absent, so
   the row stops covering its anchor the moment the carry creates the file. Reproduced with a fixture
   whose file exists without its marker: three violations before the repair, one declared debt line
   after, and the same fixture with no debt row still two violations.

2. **The repair had to reach two gates or it reached none** [mutant] **Confirmed**, blocking.
   Repairing `check-anchors.mjs` alone leaves `build-carry-manifest.mjs` refusing every carried row
   that lands on a later wave's anchored path, so the carry would still have needed the provisional
   names the user refused. Both changed, and the decided placement was re-run through `validate()`
   afterwards: zero violations, with `egress/safe_fetch.ts` and `isolation/backoffice_table.ts` landing
   on the anchored paths that were refused an hour earlier.

3. **Applying decision 2 as a principle would have produced two rows the gate rejects** [executor]
   **Confirmed**, blocking. `doctor/checks/index.ts` and `quota_service.ts` each declare a symbol
   `CROSSWALK.md` places at a sol entry, and a `departs` row forces the entry to `unpublished`, which
   `validate()` refuses against the crosswalk. The ten were read one at a time and two departed.

4. **The anchor ledger was rewritten sorted and the diff went from two lines to eighty-three**
   [gate] **Confirmed.** The same defect the previous commit's ninth finding closed for
   `invariant-bodies.hash.json`, committed again by hand in the same session, on the ledger beside it.
   A ledger that hides its own change is a ledger nobody reads. Restored and rewritten in place, and
   the diff is the header plus two rows.

5. **`*Anchors.*` is not the last field of an invariant block and the parser reads what follows**
   [executor] **Confirmed.** The two anchors added to BND-01 were followed immediately by
   `*Additive or breaking.*`, which `check-anchors.mjs` reported as an anchor line that does not parse.
   A blank line ends the list. Recorded because the shape is not written down anywhere and the next
   person to add an anchor field will meet it.

6. **The layout's own `unpublished/` directories are the shape it exists to prevent** [assigned side]
   **Confirmed** as a cost and **Refuted** as an objection. The lens argued that
   `src/health/unpublished/` at 24 files and two more at 21 are `/services` under a new name. What
   makes them different is measured rather than asserted: the name answers in two parts, the subsystem
   saying which and the segment saying not published, where `/services` answered neither, and Node
   refuses a deep import into them because the exports map carries no key. What survives of the
   objection is that neither difference is a gate, which is why BND-01 lands in wave 2 in this same
   commit rather than later.

**What the round could not test.** Whether any of the thirty-three hand-placed rows is right, whether
the 101 published rows are the surface a host wants, and whether rule 9's type closure moves modules up
out of `unpublished/`, which needs a compiled tree and lands in wave 2.
