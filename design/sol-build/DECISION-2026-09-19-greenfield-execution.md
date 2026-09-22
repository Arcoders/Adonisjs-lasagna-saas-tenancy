# The greenfield re-point, 2026-09-19: an execution plan for a tree that has no core

`20-execution.md` is written to build sol inside the monorepo it replaces. Its first wave lands an
instrument on `packages/core`, its second wave moves the kernel out of that package, its eleventh
migrates thirteen workspaces and its twelfth deletes 35,447 lines. None of those trees is in this
repository, and the note that recorded the move to `C:\LASAGNA` on 2026-09-08 listed re-pointing that
document as work to be done. It was not done, and eleven days of design landed on top of it. The
bundle knows: `12-contracts.md` says at line 981 that whether the waiting satellites share sol's
workspace or consume a published sol is the open greenfield question, and leaves five of its own scans
inert until it is answered.

This record answers it, re-points the wave plan, and is the first thing in this bundle written to be
executed rather than reviewed. It is the last document written before there is code.

**The three decisions the user took on 2026-09-19, which this record does not re-argue.**

1. **`C:\LASAGNA` becomes the new monorepo.** A workspace root lands here and `packages/sol` is its
   first package. The satellites migrate here later, in the waves that are today 10 and 11. The old
   monorepo stays at `C:\multitenancy-package`, frozen at `e861abd`, and is not developed further.
2. **Sol's code is carried across** from that commit with the renames, plus the behaviour changes the
   audit of 2026-09-14 declared. It is not a rewrite from zero, which is what `README.md` section 6
   already said and what `00-foundation.md` section 3's baseline ledger exists to make cheap.
3. **This record lands first**, and waves 0 and 1 land the same day.

## A. The verdict

1. **Wave 0 keeps its baseline, and this corrects the note of 2026-09-08.** That note said the
   instrument survives greenfield and the baseline does not, on the reading that a baseline exists to
   tell an inherited leak from a new one and that nothing is inherited here. That reading missed the
   second argument, which `03-abi.md` gives at line 255 and which only decision 2 makes load bearing:
   the golden diff is the only artefact that can show the surface after the rename is the surface
   intended rather than the surface that happened to compile. Under a carry with no rename tracking
   the baseline is needed more than it was under the monorepo plan, not less. So wave 0 captures it,
   read-only, off the frozen tree.
2. **Wave 1 stops being a registration and becomes a construction.** Every artefact its four
   registration places register into is an artefact this tree does not have. It also carries four
   files out of `satellite-test-kit`, because three rows of the baseline ledger and the per-item
   cadence name files that live in it and not in core, and it may not carry that package itself: the
   package's own manifest depends on the kernel sol replaces, and wave 1's lockfile command dies on it.
3. **Wave 2 stops being a move and becomes a carry, and the carry has no manifest.** `04-crosswalk.md`
   is a consumer map over the 157 symbols a consumer imports. It is not a file map over the 346 source
   files that have to arrive, and 477 published symbols plus every unexported module have no row in it.
   **Corrected 2026-09-21 by the commit that landed `CARRY-MANIFEST.md`**: the figure is 374. See
   section E.
   A second generated table lands before wave 2.
4. **Wave 12 stops being a deletion and becomes a retirement.** Nothing is deleted in this tree,
   because nothing of core is ever in it.
5. **Two guards in this bundle report a finished migration over a tree with no consumer in it**, and
   one of them is the only rule wave 11 has. Both are named in section F with what they measure
   instead.
6. **Wave 4 has no host.** Its acceptance names the example and rental applications, and five
   fault-injection specs against a real cluster with a provisioning role disjoint from the serving
   role. The fixture host becomes an artefact of wave 2 and the role bootstrap a versioned file inside
   it, because ordering 12 puts the bootstrap before sol's first migration on a host and a host
   invented in wave 4 will be invented to pass wave 4.
7. **Three of the thirteen workspaces are named by no decision**, and section J leaves them open rather
   than choosing for the user, because two of the four conditions of wave 12 hang on the answer.

## B. What was measured, and what is assertion

Eight readers over disjoint slices of this bundle and of the frozen root, read-only, each required to
anchor every finding to a line it opened. Eight of eight returned, counted as eight `started` against
eight `result` lines before any result was read. They raised 171 findings, 43 of them blocking, and
83 carry items. The whole return is in `_evidence/greenfield-2026-09-19/inventory.json` and the method
in `_evidence/greenfield-2026-09-19/INVENTORY.md`.

**That is assertion, not fact.** Six claims the record leans on were re-run by hand before it leaned
on them, each with its own file in that directory, because the most expensive lesson of this project's
panels is that a finding two lenses agree on can still be false. Where this record states a number
without such a file, it is a reading.

## C. Wave 0: the instrument here, the baseline off the frozen tree

The instrument does not exist anywhere. `check-api-entry-coverage.mjs` is absent from the frozen
root's `scripts/` as well as from this one, so it is a deliverable and not a carry.

**What lands, and where.** `scripts/check-api-entry-coverage.mjs` with its `--self-test` lands in this
root, before `packages/sol` has an `exports` map to read. `scripts/check-api-report.mjs` is carried
from the frozen root and gains ABI-02's rule in the same commit.

**What is captured, and how nothing is written into the frozen tree.** The baseline is the twenty
goldens of `@adonisjs-lasagna/saas-tenancy` at `e861abd`, with the 49 committed warnings visible in
them. It is executable today: that package declares twenty `exports` keys and carries four
api-extractor configs and four goldens, so sixteen are missing; its `build/` already holds 348 `.d.ts`
files; and `@microsoft/api-extractor` is installed at the frozen root.

**Where the configs live is not a matter of taste, and the first version of this record got it wrong.**
The closing round ran it three ways and api-extractor refused all three. `projectFolder` defaults to
`<lookup>`, which walks up from the CONFIG FILE's own folder looking for a `tsconfig.json`, so a config
held beside this record's evidence walks to the drive root and throws before any analysis. Setting
`projectFolder` explicitly does not save it, because `ExtractorConfig.loadFileAndPrepare` locates
`package.json` by walking up from the config file as well, and then `Extractor.invoke` throws "Unable
to find a package.json file for the project being analyzed". The CLI's `--config` calls the same
loader, so it cannot be pointed at a package elsewhere either. On top of both, the carried
`check-api-report.mjs` discovers configs by reading the package's own directory.

So the capture is a scratch package, not a directory of configs: wave 0 builds a throwaway folder
holding a `package.json` naming the frozen package, a `tsconfig.json`, and the twenty configs, with
`projectFolder` and absolute `reportFolder` and `reportTempFolder` spelled out and the report folder
created before the run, or it drives `Extractor.invoke` programmatically from a small runner. The
scratch folder is not committed. What is committed here are its twenty goldens, with the 49 warnings
visible in them, as a baseline artefact. The frozen tree is read and never written, which is what
decision 1 means by frozen, and the scratch package is what makes that possible rather than a
preference.

**The acceptance line is off by one and wave 0 is written from it.** `03-abi.md` line 270 says the
gate reports seventeen entries. The table it is the acceptance for has eighteen rows, and
`AUDIT-2026-09-14.md` says at line 58 and again at line 1176 "seventeen entry points plus
`/commands`", which reconciles to eighteen. Measured in
`_evidence/greenfield-2026-09-19/g3_entry_count_and_site_column.txt`. The gate is written against
eighteen and the acceptance line is corrected with it.

**What is lost and is declared lost.** The first red run against sixteen missing configs is a run
against core, so it measures core's disease and not sol's. It is captured as a baseline artefact and
it is never a gate in this repository. Sol's own first run is green over a package with one entry
point, which proves the instrument and nothing else, and the instrument's only red-first evidence here
is its `--self-test`.

## D. Wave 1: a construction, and the second package

**The root comes before the package.** A `package.json` declaring `packages/*`, with the scripts the
cadence of `20-execution.md` section 5 names, carried from the frozen root and reduced to one
workspace: `gate`, `check`, `build:all`, `build:sol`, `typecheck`, `lint` and `knip:deps`. Beside it
`scripts/gate.mjs`, `scripts/check.mjs`, `scripts/check-docs-code.mjs`, `scripts/check-api-report.mjs`
and `scripts/check-lockfile-workspaces.mjs`, all carried. `gate.mjs` derives its dependents from the
workspace graph on every run, so it needs no edit to cover one package.

**Wave 1 carries a second package, and this is forced rather than chosen.** Rows 8, 9 and 10 of
`00-foundation.md` section 3 name `assertGuaranteeTree`, `baseline_guard.ts` and `spec_order.ts`, and
the first of the three says sol inherits the guarantee tree on day one. All three files are in
`packages/satellite-test-kit/src/` and none is in `packages/core`, measured in
`_evidence/greenfield-2026-09-19/g2_baseline_ledger_rows_outside_core.txt`. `19-verification.md` needs
the same kit, and the per-item cadence has no suite runner without it.

**And wave 1 may not carry the package, which the closing round killed in one command.** The kit's
manifest declares `"@adonisjs-lasagna/saas-tenancy": "*"` as a dev dependency. In the frozen root that
`*` resolved to the sibling workspace, which is why it has never been a problem and why nobody had
looked at it. Here there is no such workspace and the name is on no registry, so wave 1's own
`npm install --package-lock-only --legacy-peer-deps` dies with `E404`, reproduced by building the
wave-1 shape in a scratch directory and running it. So wave 1 carries the four files the ledger rows
name into a kernel-owned home rather than the package, and `satellite-test-kit` stays on decision 1's
migration list as a later rewiring of its other consumers.

One thing travels with that choice and is the reason it is written here rather than left to the
executor. The kit's integration runner reaches `createResolverStateBaseline` through the old package's
`/internal` subpath inside a bare `catch {}` commented "fixture is not core", and `03-abi.md`'s
acceptance has sol publishing no `/internal`. A re-point that compiles would therefore drop one of the
two baselines the ledger says sol inherits on day one, silently and for good. Wave 1 decides where that
symbol publishes from in sol, `/testing` being the natural home, or turns the catch into a refusal that
names the missing baseline.

**Wave 1 owes a fence, and the fence in the first version of this record was wrong in both halves.**
Ten evidence scripts run in this tree today: six throw `ENOENT` on a missing `packages` directory and
four exit zero reporting `paquete: core` or a count of zero, which is exactly the split `README.md`
section 4 warns about (`_evidence/greenfield-2026-09-19/g4_evidence_scripts_at_wave_one.txt`). The
first half that was wrong: creating `packages/` silences only two of the six, `abi-demand.mjs` and
`backoffice-models.mjs`, whose only unguarded call is on `packages`. The other four keep throwing on
roots this tree has no substitute for, `packages/core/package.json`, a root `eslint.config.js` and
`examples/api`, so an executor working the fence as a checklist finds four still red after doing what
it says and reaches for the nearest silencer. The second half was worse: **re-pointing is the
destructive branch.** `abi-demand.mjs`, `abi-supply.mjs` and `abi-partition.mjs` each end by writing a
committed JSON file under `_evidence/`, and pointing them at this root's workspaces is precisely what
empties the census of the frozen tree.

So the fence is per script and not a count. The three that write refuse to run in this tree, because
their output is a historical measurement and `README.md` section 4 already says so. For
`backoffice-reach.mjs` and `background-floor.mjs`, whose zeroes close acceptance lines in
`06-isolation.md` and `07-lifecycle.md`, the acceptance states the corpus size the scan walked beside
the zero and is red when that size is zero, or those two invariants are closed by a scan with no
subject.

**The four registration places become three, and none is a registration.** There is no `build:all`
chain to take a position in, no lockfile to add a workspace to, no `publish.yml` and no
`docs/reference/stability.md`. Each is created here with one row. The thirteen-box recipe wave 1 cites
is re-derived from the frozen root directly rather than from `design/_inputs/`, because that input
declares itself not adjudicated and this record does not adjudicate it. Two of its boxes are satellite
shapes that do not fit a kernel, and box 1's peer dependency on core is struck, since sol is what core
was.

## E. Wave 2: the carry, and the manifest it does not have

**A carry is not a move, and the difference is the only thing protecting 335 specs.**
`18-testing.md` rests on a changed spec standing out as an anomaly in a diff. A carry from another
repository produces file additions and no renames, so no diff exists in which anything stands out.
The replacement is mechanical and is the condition of the wave: every file is carried byte-identical,
the renames are applied as a separate step, and the wave's commit records a `git diff --no-index`
against the frozen tree with every surviving difference justified by the invariant that authorised it.
A spec that changes without such a line is the quiet retreat R8 names, and it is now visible.

**The placement map is not a carry manifest.** `04-crosswalk.md` maps the 157 symbols a production
consumer imports. Core publishes 634 symbols and holds 346 TypeScript files under `packages/core/src`,
so the map has no row for 477 published symbols and none at all for a module nobody exports.
**The 477 is wrong and it is wrong in a way worth naming, corrected 2026-09-21 by the commit that
landed the manifest.** Core publishes 634 (entry, symbol) PAIRS over 531 distinct NAMES, because 94
symbols publish from more than one entry and account for 103 pairs of the difference, so subtracting
the crosswalk's 157 names from 634 pairs subtracted one denominator from another. The figures are 374
names with no row, or 419 pairs, and neither of them is 477. Re-derived from the committed censuses,
which is what makes this a correction rather than a second guess. Decision
2's phrase "following `04-crosswalk.md`'s placement map" therefore names an artefact that covers a
fifth of the job. A second generated table lands before wave 2, with one row per source file of the
frozen `src/` tree carrying its destination under `packages/sol/src`, its entry point or the word
unpublished, and one of carried, rewritten or dropped, with its unrowed count printed the way
`CROSSWALK.md` prints unplaced. `CROSSWALK.md` stays exactly what it is.

**The subject is wider than `src/`, decided by the user on 2026-09-20, and this record's own closing
round is what found the hole.** Its finding 2 confirmed that the manifest specified here stops at
`src/` while the two artefacts deciding what a host's database becomes are outside it, and this
record contains no occurrence of `configure` or `stubs`. The subject is every file under `src/`,
every template under `stubs/`, and the two at the package root the published surface reaches, which
is 368 rows rather than 346. `CARRY-MANIFEST.md` landed with that subject on 2026-09-21, with the
unrowed count at 368 and the rule that it reaches zero before the first file is carried.

**`22-manifest.md` is landed by no wave.** `20-execution.md` contains no occurrence of that document's
name and none of `MFT-`, while the manifest's own section 4 puts MFT-07 before the goldens wave 2
generates. Wave 2's text gains MFT-07 and MFT-08, and MFT-01 through MFT-06 gain a wave, under the
orderings that document already fixes.

## F. Waves 10, 11 and 12, and the two guards that report a finished migration

**Wave 11 becomes a carry and a re-point in one commit per package**, rather than a re-point of
packages already here. Its blast-radius order is unchanged.

**Its only rule measures nothing.** `20-execution.md` line 397 makes wave 11's rule that
`build-crosswalk.mjs` regenerates after every step and its unplaced count stays zero. Run in this
tree today, with no `packages` directory at all, it prints 157 symbols, 579 sites, 13 packages and
`sin colocar: 0`, because it reads two committed JSON files and never the tree. Measured in
`_evidence/greenfield-2026-09-19/g1_crosswalk_reads_frozen_evidence.txt`. The unplaced count is a
completeness check on a hand-written placement map, which is a real thing to check and is not migration
progress. The rule that measures progress is wave 12's first condition promoted to wave 11's rule: a
scan that walks this root's declared workspaces and reports both the size of the corpus it walked and
the number of import sites in it still resolving to the old package. Both halves are load bearing,
because a corpus of zero files also reports zero sites.

**It is not `abi-demand.mjs` as that script stands, and the closing round proved why by running it.**
That script ends in an unconditional write of `_evidence/abi-demand.json`, the 180 KB census of the
frozen tree, and `abi-partition.mjs` reads that file and writes its own. Run here with `packages/`
present, the walk finds nothing, and the census collapses to `[]` and the partition to an empty
object, after which `build-crosswalk.mjs` renders a table reading zero symbols and zero packages. That
census cannot be rebuilt in this tree, because the thirteen consumers it measured are in the other
repository. So the rule takes its output path as an argument or is a separate instrument, and the
three writing scripts refuse to run here at all, per section D's fence.

**The five scans of `12-contracts.md` have an empty subject set until wave 10.** Decision 1 answers
their open question in the affirmative, and the answer does not reach them for ten waves. A scan that
is green because it has nothing to look at is the twelfth form of inert guard, and each of the five
declares a subject floor that reports the count it walked, so zero subjects reads as awaiting rather
than as green.

**Wave 12 is a retirement.** `C:\multitenancy-package` is declared retired at `e861abd` when the four
conditions hold, and nothing is removed in either tree. The commit that records it is the wave's
artefact, with the conditions' evidence beside it.

## G. The fourteen orderings, re-read

None is reversed. Eleven survive with their subject renamed from a sibling workspace to a carried one.
Three change in substance.

| # | What changes |
|---|---|
| 1 | Survives and gets stronger. The instrument lands before `packages/sol` has an `exports` map, and the baseline it is diffed against is the frozen capture of section C rather than a red run in this tree. |
| 7 | **Splits.** For the six satellites written here it survives unchanged. For the nine carried across it is already missed: each was written at `e861abd` against an optional backstop, so its migrations, sweeps and tests are re-read against the default in the commit that carries it. |
| 11, 12, 13, 14 | Survive with the host renamed. Their subject is the fixture host wave 2 carries and every carried satellite's integration tier, all of which connect as one role today. The example and rental applications return to these rows only if section J's first decision brings them here. |
| 2, 3, 4, 5, 6, 8, 9, 10 | Survive with no change of substance. Where they name a consumer, the consumer is carried rather than migrated in place, which moves the work into one read instead of two. |

## H. What this pass found while looking for something else

**MFT-02 would refuse every manifest that exists.** It makes `MANIFEST_FIELDS` the reader's key domain
and says an unknown key is a parse refusal, costing nothing because the key set is exactly that array.
The block names five fields. The interface it describes,
`packages/core/src/sdk/manifest.ts`, declares eighteen, of which `name` is required and is the one the
reader already refuses a manifest for lacking. A key-domain refusal built from the five would refuse
every manifest in the frozen tree, including the fixtures MFT-06's reachability depends on. The array
is the whole key set or the invariant is a fleet-wide outage, and that is a defect in a block, not in
the wave plan.

**The entry table's site column is hand assigned.** It sums to 471 against the 530 that
`_evidence/abi-partition.json` reproduces exactly, and no script re-partitions the old subpaths onto
the new entries. This is not called a defect here, because nobody has measured what the hand mapping
dropped. It is named because the only thing that would catch a lost site is wave 11's acceptance,
which runs last.

**Sol publishes no provider subpath, so no host can register it.** Core's `exports` map carries
`./providers/multitenancy_provider`, and core's configure writes exactly that string into the host's
own `adonisrc.ts`, where it sits in a git-tracked file the host owns. `03-abi.md`'s designed set has
eighteen entries and none of them is a provider. The closing round ran the line a host would run after
renaming the package and got `ERR_PACKAGE_PATH_NOT_EXPORTED`. The consequence reaches section 2 of
`20-execution.md`: the rule that matters more than the waves is an assertion inside a provider that no
host can load. The entry belongs in sol's published set before wave 2's goldens freeze the map, and
the count wave 0's gate is written against moves with it.

**`npm run check` is a dispatcher over a literal list of 66 guard filenames, and wave 1 carries five
of them.** Four lenses found this independently, which is the signal this project treats as real. The
script runs each name as a child process inside a `try` and counts failures, so an executor who lands
wave 1 and runs the per-item gate gets 61 module-not-found failures on the first item of the first
wave. The only repair available on the spot is to delete the missing names, after which the gate
prints that all guards passed over a corpus that has lost the ones whose declared subject is the code
wave 2 is about to carry. So wave 1 rewrites that list as a list a reviewer reads, a guard leaves it
only with a line saying why and the wave that re-owns it, and the script fails on an undeclared
missing guard rather than counting it.

**`check-anchors.mjs` turns red in the commit that creates `packages/`, and stays red for eight
waves.** Its awaiting branch fires only while the anchor's own root is absent, so `mkdir packages/sol`
converts all 66 awaiting anchors into violations naming files no wave has written yet. There is no
declared-debt list for anchors the way `invariant-debt.json` exists for invariant fields, and the
cheapest repair, widening the awaiting branch, would make every unbuilt mechanism permanently awaiting
and kill the gate. Wave 1 lands an anchor-debt list in that shape, declared per anchor with the wave
that fills it, which only shrinks; and the walker's skip list gains `build`, `dist` and `coverage` in
the same commit, before wave 2's first build puts a `.d.ts` copy of every anchored file in its path.

**Two of this bundle's seven generators ignored `--check` entirely, and that is fixed in this commit.**
`build-crosswalk.mjs` contained no occurrence of `argv` at all while `23-invariant-anchors.md` section
5 asserts `build-crosswalk.mjs --check` **Met**, and `build-bundle-impact.mjs` was the same. `CLAUDE.md`
records this exact defect as found and repaired in the two siblings, so what shipped was a repair of a
value and not of a cause. The cause is that nothing checked the checkers, and
`check-generators-honour-check.mjs` is that gate: it copies `design/` to a scratch tree, discovers each
generator's outputs by running it and seeing what it WROTE rather than by reading its source, then
plants drift and asserts `--check` neither repairs it nor passes over it. Its six self-test cases are
six forms a source scan would pass, and it was watched going red against the two real pre-fix
generators restored from `HEAD`, with the repaired sibling beside them as the null mutant
(`_evidence/greenfield-2026-09-19/g6_generators_honour_check.txt`).

## I. The honesty bound

- **Nothing here was built.** No wave was run and no package exists. Every "becomes" in this record is
  a plan, with two exceptions that are code and landed in the same commit: the `--check` branch of
  `build-crosswalk.mjs` and `build-bundle-impact.mjs`, and `check-generators-honour-check.mjs`. The
  six `g*.txt` files in `_evidence/greenfield-2026-09-19/` are the only measurements here that were
  executed rather than read.
- **The inventory is eight readers' assertions.** Six were re-run by hand. The other 165 findings were
  read and adjudicated against the documents they cite, and a finding this record does not mention was
  not taken.
- **The closing round's sixteen survivors are its refuters' verdicts**, and only the ten that changed a
  mechanism were re-run by hand before the change was written. The other six are recorded with their
  verdicts and were not reproduced.
- **The frozen tree was read with thirteen modified paths against `e861abd`.** Every count taken from it
  here is of the working tree at the time of the read, not of the commit.
- **This record does not adjudicate `design/_inputs/el-core-tienes-estas-playful-nest.md`.** It removes
  wave 1's dependency on it instead. That input remains not adjudicated and
  `check-inputs-adjudicated.mjs` remains green over its declaration.
- **The baseline capture of section C has not been rehearsed.** The inputs it needs were verified to
  exist, and api-extractor has not been run against them from this tree.

## J. Open decisions this record does not take

1. **`examples/api`, `apps/rental` and `benchmarks`.** Three of the thirteen workspaces are on no
   migration list. Until they are placed, wave 12's third and fourth conditions name suites that
   cannot be run here, and the rental application's 263-test end-to-end suite is the largest piece of
   evidence the programme has. The options are to carry them, to rebuild one fixture host in their
   place, or to retire them with the old repository.
2. **Whether the six new satellites of wave 10 are written here at all**, or whether the programme
   stops at sol plus the carried nine. Decision 1 implies the former and does not say it.

## K. The closing round

**Behaviour-only closing round, 2026-09-19.** Forbidden to its lenses: wording, house voice, naming,
formatting, tables, file names, counts, cross references, anchors, markdown, the shape or structure of
this record, types, docblocks, comments, documentation, the absence of a test or a spec, test doubles,
fixtures, gates' self-tests, and anything whose repair is an edit to prose rather than a change to what
happens when a person performs this plan. Five lenses. One was given a side and told to build the
strongest case that this re-point leaves the programme worse off than executing `20-execution.md`
unchanged and should be reverted. One walked the plan as the executor who has to type the commands
tomorrow on this machine, and ran the real tools out of the frozen root. One hunted the places where
performing the plan turns a loud failure into a quiet success. One took a real host over five years.
One attacked the carry itself by performing it in a scratch directory.
They raised 47 numbered findings, each judged by a refutation pass whose default was
`refuted = true`. Thirty-one were
refuted and sixteen survived, all of them in the records of this pass at
`_evidence/greenfield-2026-09-19/closing-round.json`. None survived as blocking, and that verdict is
worth less than it reads: **four of the five mechanisms this record wrote that morning were broken by
someone running them**, and the rest of this record is what they were replaced with.

The first reading of this round was wrong about its own size and the correction belongs here rather
than in a footnote. The run joined each finding to its verdict by matching title strings, the
refuters reworded titles, and 33 of the 47 joined to nothing and were reported as unjudged. Counting
verdicts against findings in the run's journal, which is the rule this project already has for a
panel's arithmetic, gave 47 against 47: every finding had been judged and the instrument had lost the
answers. Re-joined by position, the round is sixteen survivors and not six.

**The ten that changed a mechanism** are the configs' home, the second package and its lockfile
failure, the dropped resolver baseline, the fence that was false for four of its six scripts, wave 11's
replacement rule, the two generators that ignored `--check`, the missing provider subpath, the
dispatcher behind `npm run check`, the anchors gate that flips at wave 1, and the manifest that stops
at `src/`. What each of them changed is in sections C to H, where the mechanism lives, rather than
restated here. What follows is every finding and its verdict, in the order the lenses raised them.

1. **`npm run check` is carried as a name; 61 of its 66 guards are not, and it is the per-item gate of every wave** [carry] **Confirmed.** Checked and it holds. `C:\multitenancy-package\scripts\check.mjs` is a literal array: I parsed it, 66 entries, each run as `execFileSync(process.execPath, [join(HERE, guard)])` inside a bare try/catch, and all 66 files exist in the frozen `scripts/` (0 missing).
2. **The carry manifest and the recorded diff both stop at `src/`, and the two artefacts that decide what a host's database becomes are outside it** [carry] **Confirmed.** Checked and the hole is where the finding says. Record section E fixes the manifest's subject as "one row per source file of the frozen `src/` tree", and the record contains no occurrence of `configure` or `stubs` (grepped).
3. **"Byte-identical" is unachievable against `e861abd` on this machine, and the recorded diff is blind to the difference in both directions** [carry] **Refuted.** The measurements reproduce and the defect does not. I walked the frozen package with node: 752 files outside `node_modules`/`build`/`coverage`/`temp`, 93 containing CRLF, 70 of them under `src/`, against `.gitattributes`'s `* text=auto eol=lf` in both trees.
4. **The diff's one rule is violated by the wave's own legitimate work, and once it is read loosely a lost file reads exactly like a dropped one** [carry] **Refuted.** Both halves rest on readings the documents refute.
5. **The file-level carry manifest, as specified, cannot read either of the two trees it is about** [carry] **Refuted.** The premise is false on both trees.
6. **Wave 11's replacement rule can only ever print zero, and running it destroys the only census of the migration** [quiet green] **Confirmed.** Two halves, and they part company.
7. **Wave 1's own acceptance, "npm run check passes", is unreachable as written, and the reachable version is a green run of one guard that then gates every later wave** [quiet green] **Confirmed.** Reproduced. C:\multitenancy-package\scripts\check.mjs carries a hard-coded GUARDS array of 66 filenames run as execFileSync(node, [join(HERE, guard)]) against the root scripts/ directory; with only check-lockfile-workspaces.mjs beside it, `node scripts/check.mjs` exits 1 with "check: FAIL - 65 guard(s) failed".
8. **The per-wave api gate reports passed over entries it skipped, and wave 0's coverage instrument is built to miss exactly that** [quiet green] **Refuted.** The script behaves as described (check-api-report.mjs skips an entry whose mainEntryPointFilePath is absent and exits 0 with "passed (N verified, M skipped)"), but the state the finding needs does not exist in this plan.
9. **Wave 0's captured baseline is compared with nothing, and the rename it exists to protect is checked by nothing** [quiet green] **Refuted.** The finding's central factual claim is false, and the sentence that falsifies it is in the document the record re-points.
10. **The three suite instruments and TST-01's floor measure `core` in a tree that will never have a core, straight through wave 2's carry of 335 specs** [quiet green] **Refuted.** The fence's subject is all ten, not six: section D opens "Ten evidence scripts run in this tree today: six throw ENOENT ... and four exit zero reporting `paquete: core` or a count of zero", and its remedy sentence is "Wave 1 either re-points each script's roots ...
11. **build-crosswalk.mjs ignores --check and rewrites the table it is asked to verify** [quiet green] **Confirmed.** The fact holds: `grep -n 'argv' design/sol-build/build-crosswalk.mjs` returns nothing and line 295 is an unconditional writeFileSync, so the flag is inert, and 23-invariant-anchors.md:442 names "`build-crosswalk.mjs --check`" among three gates asserted **Met**.
12. **check-anchors flips from 66 awaiting to 66 violations in the commit that creates packages/, and gains two more per anchored file after every build** [quiet green] **Confirmed.** Reproduced twice in a scratchpad copy. Before: "en espera de arbol: 66 ... SIN ARBOL DE FUENTES", exit 0.
13. **The wave-1 fence rests on a premise that is false for four of the six scripts, and its re-point branch is the destructive one** [quiet green] **Confirmed.** The count reproduces: in a clean copy with packages/sol and packages/billing present, abi-demand and backoffice-models exit 0 while abi-supply (packages/core/package.json, abi-supply.mjs:17-18), lint-scope-drift (eslint.config.js, :17), backoffice-reach (examples/api, :103) and background-floor (examples/api, :30) still throw.
14. **check-isthmus-pillar keeps reporting all three planes written while the registry the plan lands in code carries the pre-rename spelling** [quiet green] **Refuted.** The finding asks the gate to do the thing its own docblock declines, with a measurement attached. check-isthmus-pillar.mjs's header says its subject is the design tree and "It does NOT scan a source tree. An earlier draft did, and the rules were unreachable ...
15. **Two of the three commands in the per-item and per-wave cadence exit zero having done nothing on a one-package root** [quiet green] **Refuted.** gate.mjs already prints the number the finding asks for, out loud, and says why: scripts/gate.mjs:116-123 prints "Building 1, typechecking 0 of 1 workspaces" above a comment reading "Said out loud, because a narrow gate that quietly narrowed further than the reader thinks is worse than no narrow gate." The finding's own proof sh
16. **The five scans' subject floor stops saying awaiting one wave before two of its subjects arrive** [quiet green] **Refuted.** The record's prescription is a SUBJECT floor, not a file floor: section F says each scan "declares a subject floor that reports the count it walked, so zero subjects reads as awaiting rather than as green", and for check-tenant-cache-reads the subject is the cache-read call sites 12-contracts.md:977-978 names in `ai` and `report
17. **Wave 1's second package carries a dependency on the old kernel, and wave 1's own lockfile command dies on it** [host] **Confirmed.** Reproduced from scratch in my own temp dir, not reusing the host lens's directory (its `wave1/` was already in the shared scratchpad with a stale lockfile from 16:52, which is where its 'writes no lockfile' reading came from).
18. **The carried runner needs two entry points sol deletes, so the rename step cannot repair it and the wave-2 suite has no way to configure itself** [host] **Refuted.** The two call sites are real (`run_integration_suite.ts:142` imports `/config` unguarded, `helpers.ts:3` statically), but the mechanism rests on an invented rename step. The finding assumes 'the rename step ... rewrites @adonisjs-lasagna/saas-tenancy to @adonisjs-lasagna/sol and leaves the subpath alone'. No document says that.
19. **Sol publishes no provider subpath, so no host can register it and the rule that matters more than the waves sits in code that never loads** [host] **Confirmed.** Checked both sides. Core's `exports` has twenty keys and `./providers/multitenancy_provider` is one of them; `configure.ts:321` writes exactly that specifier into the host's `adonisrc.ts`; and `grep -n 'export default' packages/core/src/index.ts` prints nothing, so the root entry cannot stand in for a provider module.
20. **Wave 11's rule and wave 12's first condition go green over sixteen live dynamic-import sites that still name the old package, five of them on an SSO login's request path** [host] **Refuted.** The census is accurate -- I reproduced the sixteen sites outside core (sso 5, billing 4, ai 4, backup 1, kit 2) and `abi-demand.mjs:48` does require a `from` clause, so a dynamic `import()` cannot match. But the harm needs those sites to survive the wave that carries them, and they cannot.
21. **The one-sided assertion refuses boots where the race cannot happen, and is silent in the install order where it can** [host] **Refuted.** The nine peer blocks are there, all `>=0.3.0 <1.0.0`, and npm does auto-install an unmet peer.
22. **Ordering 12's role bootstrap is created only as a fixture file, so every real host's first boot ends at the flag and the fleet's default posture becomes an unguarded audit trail** [host] **Refuted.** I read verdict 6 and `06-isolation.md`'s decision 13 in full. Verdict 6's subject is wave 4's missing acceptance host ('a host invented in wave 4 will be invented to pass wave 4'); it does not claim the fixture's copy is how a host receives the bootstrap, and nothing in it forbids a stub or a command.
23. **The first boot of a host that upgrades to a carried satellite answers 200 with an empty report, and the plan's mechanism for eight of the nine is a human reading** [host] **Refuted.** `reporting_service.ts:259` is exactly as quoted and I found two more raw shared-plane sites the finding did not name (`billing/src/controllers/billing_webhook_controller.ts:41` and `jobs/process_billing_event_job.ts:147`, both `db.connection(getConfig().backofficeConnectionName).rawQuery`).
24. **Wave 0's baseline cannot be captured where the record places the configs, and capturing it at all writes into the tree decision 1 calls frozen** [host] **Refuted.** All three sub-facts check out (core's four configs omit `projectFolder` and set `reportTempFolder` to `<projectFolder>/temp/`; `C:\LASAGNA` has no package.json or tsconfig.json at any depth; `check-api-report.mjs` lines 29 to 50 build their list only from `packages/<pkg>/api-extractor*.json` and exit 0 on an empty list), and non
25. **The retirement reaches no host, and a host that never migrates gets no signal from either side** [host] **Refuted.** I ran both lookups: `npm view @adonisjs-lasagna/saas-tenancy version` and `npm view @adonisjs-lasagna/sol version` are each E404 on the public registry.
26. **Wave 0 has no runtime: the first command a person can type is wave 1's, not wave 0's** [executor] **Refuted.** Checked ABI-01's mechanism in C:\LASAGNA\design\sol-build\03-abi.md line 132: check-api-entry-coverage.mjs 'reads package.json's exports keys and the api-extractor.*.json set' and ships --self-test.
27. **The sixteen configs cannot live in `wave-0-baseline/configs`: api-extractor refuses to load them, and the carried gate cannot see them** [executor] **Confirmed.** Verified both refusals myself against the frozen root's api-extractor 7.58.9. (1) ExtractorConfig.js lines 446-473: projectFolder '<lookup>' walks up from the config folder for a tsconfig.json and throws when none is found; I confirmed C:\LASAGNA holds no tsconfig.json (find -maxdepth 3) and neither does C:\.
28. **Wave 1's lockfile command fails outright, because the second package it is forced to carry depends on the package that is being retired** [executor] **Confirmed.** The lockfile half is weak and the compile half is real.
29. **Re-pointing the carried kit silently drops one of the two baselines the ledger says sol inherits on day one** [executor] **Confirmed.** Read the code. run_integration_suite.ts lines 158 to 167 wrap 'await import("@adonisjs-lasagna/saas-tenancy/internal")' in a try whose catch is bare, commented 'Fixture is not core / does not expose the resolver baseline; skip it'.
30. **`npm run check` is red from the moment it is carried, and wave 1's stated artefact is that it passes** [executor] **Confirmed.** Read the frozen scripts/check.mjs: GUARDS is a hard-coded array, counted 66 entries, each spawned as execFileSync(node, join(HERE, guard)) with any non-zero exit counted a failure.
31. **The commit that creates `packages/` turns `check-anchors.mjs` red, and it is one of the gates required to stay green** [executor] **Confirmed.** Ran it in both states. In C:\LASAGNA today: 'anclas declaradas: 81 marcadores resueltos: 11 en espera de arbol: 66 arbol de produccion: SIN ARBOL DE FUENTES', exit 0.
32. **`npm run lint` exits 2 on wave 1 because the carried script names two directories this tree does not have** [executor] **Refuted.** The premise is right (frozen root package.json: "lint": "eslint packages examples benchmarks", and ESLint errors on a pattern matching nothing) but the record already directs the reduction the finding asks for.
33. **Wave 2's cross-repository diff gives a different verdict depending on the executor's git configuration, and 70 files are in the gap** [executor] **Refuted.** The measurements reproduce but the harm does not, because the finding never opened the frozen tree's .gitattributes.
34. **The only input wave 0 has is an untracked build directory that cannot be regenerated under the plan's own rules** [executor] **Refuted.** The facts check out: .gitignore line 2 is 'build/', git ls-files packages/core/build returns 0, and 348 .d.ts files sit there from a run at 2026-08-31 19:52.
35. **The wave-0 capture and the wave-2 goldens have no common shape, so the baseline it exists for cannot be diffed** [executor] **Refuted.** The arithmetic is right (I intersected core's twenty exports keys at e861abd against 03-abi.md section 3's eighteen rows: eleven shared, nine core-only, seven sol-only), but the record never promises a per-entry mechanical diff.
36. **The carry manifest that must land before wave 2 has no input inside this repository** [executor] **Refuted.** The finding's dilemma misreads the record it cites. Section F does not say that reading a committed JSON is wrong; it says build-crosswalk.mjs's 'sin colocar: 0' is 'a completeness check on a hand-written placement map, which is a real thing to check and is not migration progress'.
37. **The rename step rewrites a third of the suite, so the guard that replaces the anomaly diff is class-justified on the wave it was written for** [executor] **Refuted.** Confirmed the count (106 of 361 .ts files under packages/core/tests name the package), but the mechanism the finding describes needs the first half of the record's condition to not exist.
38. **Wave 1's fence and wave 11's new rule both overwrite the design's own committed censuses, and the crosswalk gate then reports green over the wreckage** [assigned side] **Confirmed.** Checked and reproduced. `_evidence/abi-demand.mjs:83` writes back to the committed `abi-demand.json`, which is `build-crosswalk.mjs:19`'s only demand input, and `build-crosswalk.mjs` has no `--check` branch (writeFileSync at :295, no argv read anywhere).
39. **Wave 0 cannot be executed before wave 1: its two scripts and its capture all need a root manifest that wave 1 creates** [assigned side] **Refuted.** The re-pointed `20-execution.md` section 3, part of this same change, says in the line the finding's mechanism needs: 'every one of those scripts is built or carried by wave 1, so no wave before wave 1 is gated by any of them, and wave 0 is gated by its own `--self-test` alone.' So the cadence command the finding runs in wave 0 
40. **Wave 1's second package makes the lockfile unproducible, and re-pointing it silently disarms the one baseline guard it was carried for** [assigned side] **Refuted.** Checked the frozen kit: `packages/satellite-test-kit/package.json` does declare `"@adonisjs-lasagna/saas-tenancy": "*"`, and `run_integration_suite.ts:157-164` does swallow a failed `import('@adonisjs-lasagna/saas-tenancy/internal')` in a bare catch.
41. **Wave 2's goldens cannot pass ABI-02, and the re-point removes the wave-0 red run that was the forcing function to repair it** [assigned side] **Refuted.** The mechanism refutes itself. ABI-02 rides on `check-api-report.mjs`, whose subject is `packages/*/etc` goldens (readdirSync at :30-37), so the finding's own chain has it going red in wave 2 on sol's regenerated goldens.
42. **The replacement wave-11 rule reads its terminal value from wave 1, so the programme's retirement is reachable with no kernel behaviour ever exercised** [assigned side] **Refuted.** Settled by the diff of the change under review. `20-execution.md` wave 12 condition 1 is a `+` line in this commit and reads: '`abi-demand.mjs`, with its roots re-pointed at this root's declared workspaces, reports a non-empty corpus and zero import sites in it resolving to `@adonisjs-lasagna/saas-tenancy`.
43. **The baseline capture, written the way section C describes it, writes into the frozen tree** [assigned side] **Refuted.** The mechanism needs a step the record forbids twice in the same paragraph: 'the twenty goldens they produce are committed **here**, in `wave-0-baseline`' and 'The frozen tree is read and never written, which is what decision 1 means by frozen.' Reaching the frozen `etc/` needs reportFolder left at its default, which contradicts 
44. **npm run check, the per-item cadence command, is red from wave 1 to wave 10, and the only way to make it green is a green over nothing** [assigned side] **Confirmed.** Ran it.
45. **The baseline the record keeps wave 0 for has no diff target for 279 of core's 634 published symbols** [assigned side] **Refuted.** The arithmetic holds: summing `_evidence/abi-supply.json` gives 634 across 20 subpaths, and the nine with no sol counterpart hold 279, of which `./services` is 207. What does not hold is that this is a defect the record hid.
46. **Wave 2's rename step is called mechanical but has no per-symbol map for 477 of 634 symbols, and the file-level table the record proposes cannot express the split** [assigned side] **Refuted, and the refutation was wrong in its second half.** The mechanism needs at least one source file whose exports land in two different sol entries, and the finding shows none; it shows 36 to 40 files scattering across entries, which a per-file table expresses exactly. **Corrected 2026-09-21, measured rather than read.** There are three such files, not none: `src/types/config.ts` declares symbols `CROSSWALK.md` sends to `/types` and to `/observability`, `src/services/hook_registry.ts` to `/types` and to `/sdk`, and `src/services/quota_service.ts` to `/metering` and to the departing quota engine, which crosses the package boundary rather than an entry point. The original verdict was reached by reading the `/services` barrel; the correction comes from `build-carry-manifest.mjs`, which joins the committed file census to the committed crosswalk and prints the disagreement. The conclusion survives and its argument does not: a per-file table does express the split, by placing the file once and letting a second barrel re-export it, and the manifest now refuses a row that contradicts the crosswalk rather than leaving the two artefacts to disagree quietly. The first half's 477 is also wrong; see section E.
47. **Promoting the fixture host to wave 2 deletes the only instance of the host class ordering 12 exists for, and carries a self-skip precedent into the wave-4 privilege proofs** [assigned side] **Refuted.** Contradicted by the text it rests on. Section G's row for orderings 11 to 14 reads 'Their subject is the fixture host wave 2 **carries** and every carried satellite's integration tier, **all of which connect as one role today**', and the re-pointed `20-execution.md` section 4 note says the same in the same words.

The lens given a side raised ten and two survived, neither of them its central case. It argued that
carrying code from a frozen repository imports the habits the project exists to escape; that case was
refuted on the ground that decision 2 is the user's and that `00-foundation.md` section 3 is a measured
ledger of controls that work rather than a plea to keep everything. It is recorded here because a side
that loses is evidence and an unsat panel is not.
