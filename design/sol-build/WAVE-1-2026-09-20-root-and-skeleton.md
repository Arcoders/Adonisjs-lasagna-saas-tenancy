# Wave 1, 2026-09-20: the root, the skeleton, and the fence the plan owed

Wave 1 of `20-execution.md`, re-pointed by `DECISION-2026-09-19-greenfield-execution.md` section D.
It creates the workspace root this repository did not have, lands `packages/sol` at `0.0.0`, and
fences the twelve scanners in `_evidence/` before the commit that creates `packages/` turns the loud
ones quiet.

It also ran five things the plan asserted and found four of them false, which is section E, and its
own closing round then broke both of the mechanisms it had just built, which is section G. Those two
sections are the part worth reading.

## A. What landed

**The root.** `package.json` declaring `packages/*` with the scripts `20-execution.md` section 5's
cadence names, carried from the frozen root at `e861abd` and reduced to one workspace; `tsconfig.json`
carried unchanged; `eslint.config.js`; `knip.json`; and the first `package-lock.json`, 442 packages,
produced by a plain `npm install` with no `--legacy-peer-deps` needed.

**Seven scripts, carried.** `gate.mjs`, `check.mjs`, `check-docs-code.mjs`,
`check-lockfile-workspaces.mjs`, `check-publish-coverage.mjs`, `check-japa-thunk-contract.mjs`,
`check-typecheck-covers-tests.mjs`, plus `read-jsonc.mjs` which two of them import. The record of
2026-09-19 named five; the three beyond it are in section C with the reason each was taken.

**`packages/sol` at `0.0.0`, publishing one entry point.** `./providers/sol_provider`, with its
api-extractor config and its first committed golden. A build, a typecheck, a unit suite of 41 specs
that audits itself before it runs, a coverage floor at the four numbers its measured run gives (100
lines, 100 functions, 94 branches), a `tsdoc.json`, and a README.

**The one piece of behaviour.** `20-execution.md`'s risk R1 lands section 2's boot assertion in wave
1, and section 2 is the rule that document calls more important than the waves: sol and the kernel it
replaces may never both be loaded in one process. `src/boot/single_kernel.ts` is the refusal,
`src/providers/sol_provider.ts` is what runs it, and two specs watch it: one over the fold, and one
that drives a real `register()` both in process and in a child, under each of the two `node_modules`
layouts, because the closing round found the first version fail-open under one of them.

**The fence.** `_evidence/corpus.mjs`, a declaration in each of the twelve scanners, a subject floor
in each of the eight that read a corpus, and `check-evidence-corpus.mjs` to force all of it.

**Three registration places, each created with one row.** `docs/reference/stability.md`,
`.github/workflows/publish.yml`, and the `build:sol` position in a `build:all` chain that has one
entry and is therefore the chain.

**And two things no wave asked for, both because the closing round measured their absence.**
`.github/workflows/ci.yml`, because this repository ran none of its own gates automatically and the
register was a register nothing dispatched; and `.npmrc`, because the carried publish workflow
justified a step by an install-scripts control that did not exist here.

## B. The refusal, and why it is testable

`20-execution.md` section 2 says sol's provider asserts at `register()` that
`@adonisjs-lasagna/saas-tenancy` is not resolvable and refuses to boot if it is. A resolver reached
through a framework object cannot be stubbed, so an assertion written directly against one has a
failing branch no test can enter, and `00-foundation.md`'s discipline is that a guard nobody has
watched fail is not a guard. So the fold takes its resolver as a parameter, the provider builds the
real one, and the wiring between them, which is the part a parameter cannot test, is observed as a
process.

**RESOLVABLE BY WHOM was the question, and the first version answered it wrongly.** It used
`import.meta.resolve`, which resolves from the CALLING module's URL, so it asked whether SOL's own
directory could reach the legacy package rather than whether the APPLICATION could. Under npm's
hoisted layout the two coincide by accident; under pnpm or yarn they do not, and the closing round
reproduced a host that had already imported the legacy kernel in the same process registering sol
clean. The resolver is built from the application root the provider already holds, which is section
G's first finding and the reason the wiring spec now drives both layouts.

**The resolver's failure is not one thing, and conflating it would be fail-open.** Node throws
`ERR_MODULE_NOT_FOUND` when a package is absent. It throws other codes for other reasons, and
`ERR_PACKAGE_PATH_NOT_EXPORTED` in particular is the OPPOSITE of absence: a package has to be
installed for its own exports map to refuse a subpath. A catch-all would fold "I do not know" into
"it is not installed" and report a clean boot on exactly the host the rule refuses, which is
`01-diagnosis.md`'s R6 with a fail-open ending. Only the absent code returns absent; everything else
is rethrown.

**The battery, in `_evidence/wave-1-root-and-skeleton/w1-1-mutants.txt`.** Seven cases, each planted
in the tree, run, restored and run again.

| | Mutation | Result |
|---|---|---|
| M1 | the provider never calls the assertion: the wiring is deleted and the fold is untouched | RED |
| M2 | the provider resolves from its OWN module url instead of the application root | RED |
| M3 | the resolver catch-all: any failure reads as absence | RED |
| M4 | a package whose exports refuse a subpath is read as absent rather than present | RED |
| M5a | the refusal drops the package name from ONE of the three places it says it | GREEN, and it must be |
| M5b | it drops the name from EVERY place, leaving only the resolved location | RED |
| M6 | the zero-spec guard leaves the unit runner's exit fold | RED |

M5a is a null mutant and it is in the table because of what it cost. The first reading of it planted
exactly that mutation, saw green, and called the spec inert. The spec was not inert; the mutation did
not remove the property, because the message still named the package twice. What M5b then found IS a
defect and it was the spec's: `assert.include(message, LEGACY_KERNEL)` was satisfied by the resolved
LOCATION, since that path ends in `node_modules/@adonisjs-lasagna/saas-tenancy/...`. The assertion
that the refusal names the package could not fail. Both specs now blank every location before
asserting the name, and M5b is red in both. A second battery,
`w1-4-suite-mutants.txt`, plants the six shapes in which the SUITE stopped watching, and a third,
`w1-2-gate-mutants.txt`, plants the two ABI instruments against this package as it ships.

## C. `npm run check` is a register, and three guards came with it

`DECISION-2026-09-19-greenfield-execution.md` section H measured that the frozen `check.mjs`
dispatches a hard-coded array of 66 filenames, each spawned inside a `try` whose `catch` only counts
a failure, and that an executor landing wave 1 gets 61 module-not-found failures with one repair
available on the spot: delete the missing names. Four lenses found that independently.

So a guard leaves the running set only by moving to a row that says why and names the wave that
re-owns it, a file in `scripts/` at any depth with no row fails the run, and a row in the awaited
state whose file has ARRIVED fails too, which is the shape `invariant-debt.json` and
`anchor-debt.json` already established: the list can only shrink. Fourteen self-test cases, every one
of which SPAWNS the runner, because the first version asserted its exported functions and never the
script and both of its non-zero exits could be deleted with all cases green.

**Five states and no sixth, and the shape of them is section G's third finding.** `active` runs and
must pass; `cadence` runs here too and must pass, and is named only because the per-wave line also
runs it; `awaiting-subject` is run and pinned RED, and fails the run if it ever starts passing;
`tool` is not a guard and may not be named like one; `awaited` is not here. The state the first
version had instead, `deferred`, required only that the file exist, so one word and a false sentence
took a guard out of the running set with everything green.

**Five guards run today, and three of them are beyond what the record named**, because each has a
subject this wave creates and a guard whose subject exists and does not run is the hole the 66-name
list had. `check-publish-coverage.mjs` reads the one-row `publish.yml` against the set of non-private
workspaces, in both directions. `check-typecheck-covers-tests.mjs` reads that the package typechecks
its own specs. `check-japa-thunk-contract.mjs` is the canary for the `files: () => URL[]` contract
that the carried `spec_order.ts` depends on, and it passes against the installed `@japa/runner`
rather than against a reading of it.

**Three of the five ship no `--self-test` of their own**, and each says so in its row with the wave
that writes one. That is the register's honest weak point: it judges a guard by its exit code, so a
guard rewritten to print its failure and exit zero is counted as passing, and what covers that is
the guard's own suite rather than anything here.

**Two more were carried, run, and NOT taken, which is section E's first two findings.**
`check-stability-versions.mjs` and `check-provider-lifecycle.mjs`. The other 62 frozen names are
awaited rows with a wave each, and one of them, `check-bench-paths.mjs`, carries a decision rather
than a wave: whether `benchmarks` comes here at all is section J of the record of 2026-09-19.

## D. The fence, and the hole the fence itself opened

Run in this repository on 2026-09-20, before wave 1 created anything, the twelve scanners in
`_evidence/` behaved like this: six threw `ENOENT`, and six exited **zero**, four of those printing
`paquete: core` or a count of zero over a corpus they had never walked. `README.md` section 4 warns
about exactly that split in prose, and prose is not a control.

The fence is three kinds and no fourth. A scanner reads a source corpus, and then it needs one named
and refuses without it; or it reads only artefacts committed beside it, and runs anywhere; or its
output IS a committed measurement of the frozen tree, and running it again can only destroy the
measurement. The three that write refuse unless they are asked to print without writing, because
`DECISION-2026-09-19-greenfield-execution.md` section F measured what re-pointing them does:
`abi-demand.json` goes from 180 KB to two bytes and `build-crosswalk.mjs` then renders a finished
migration over nothing.

**Eleven now refuse with exit 2 and a reason that names what they wanted; `abi-report.mjs` still
runs, because it reads a committed census.** Pointed at the frozen tree with `--corpus`, all eight
corpus readers produce real measurements again: 335 spec files, 37 commands, 18 backoffice models, 36
real `tenancy.run` calls, 24 files in the frozen eslint rule block. The committed JSON files are
untouched by any of it.

**And the fence reintroduced the hole it was built to close, on its first run against a real corpus.**
Four scanners read a positional argument of their own. `node test-audit.mjs --corpus <dir>` made the
script read `--corpus` as the package name, walk `packages/--corpus/tests`, find nothing and exit
**zero** printing `paquete: --corpus` and `tests: 0`. The flag is consumed now, and the deeper repair
is the subject floor: eight scanners assert the size of the corpus they walked, so a root that exists
and holds nothing is a refusal and not a table of zeroes. With the floor in place a bogus package
name exits 2 and says which directory was empty.

`check-evidence-corpus.mjs` is what forces it, with nine self-test cases. Its sixth is the one that
matters and it took three attempts: a declaration whose CALL never happens passes every source rule,
so the case has to RUN the scanner, and it only reaches a printed zero when the scanner's roots exist
in the tree it is standing in, which is what this repository looks like the moment `packages/`
appears.

> **Corrected 2026-09-20 by `HARDENING-2026-09-20-evidence-fence.md`.** Eleven cases ran, not nine,
> and the script itself printed `OK (12 casos)` from two hard-coded literals, so one file carried
> three different counts of the same list and `CLAUDE.md` repeated the third. The count is derived
> now, and the number is 21. The claim that the sixth rule is the one that matters also did not
> survive: rules 6 and 7 both watch a scanner being STOPPED, and the path on which one is LET
> THROUGH, `--corpus <dir> --print`, was opened by this same round and spawned by nothing. Rule 7
> had no case of its own either, so the mutant it exists for, a floor on a constant, had never been
> watched. Rules 8 and 9 are the repair and rule 7 gained the case.

## E. What the plan said and the run refuted

Five claims were tested by executing them. Four were false.

**One. `@published-for` is not a legal TSDoc tag.** `03-abi.md`'s ABI-04 requires every published
symbol with no importer to carry a `@published-for` tag naming the reason. Wave 1 published the first
such symbol and wrote the first such tag, and api-extractor answered
`tsdoc-characters-after-block-tag`: a hyphen is not legal in a tag name, and the tool's own advice is
to escape the `@`, which turns the tag into prose. The tag is `@publishedFor` now and it is DECLARED,
in `packages/sol/tsdoc.json`, which is what makes it a tag rather than a string somebody greps for.
The diagnostic does not reach the golden, because api-extractor's defaults add only `ae-` codes to a
report, so ABI-02 was never going to catch this; what would have happened instead is a warning on
every extraction forever, which is the habit `01-diagnosis.md` names.

**Two. `check-docs-code.mjs` does not go green over one row.** `20-execution.md` section 5 said it
presumes a `docs/` tree that wave 1 creates one row of and is therefore "green over one row until
there is prose to check". Carried and run, it exits 1: it refuses when no fence imports
`@adonisjs-lasagna/*`, in its own words "a broken extractor, not a clean docs tree", and at `0.0.0`
sol publishes one provider subpath and nothing a fence can import. The refusal is right. Weakening it
would be closing a red gate by pruning its corpus, so the script is carried, registered as deferred,
and enters the per-wave line in wave 2.

**Three. `minMergedCoverage` on day one would have been read by nobody.** `20-execution.md`'s wave 1
said sol declares it, measured rather than aspirational, closing the gap where core is the only
published package without one. The field is read by `check-satellite-coverage.mjs` and
`check-satellite-graduation.mjs`, both of which skip a package with no `lasagnaSatellite` block and
enforce only on a `release candidate` or `stable` label. Sol is the kernel and is `experimental`, so
the field would have been declared and read by nobody: R4, in the commit whose purpose is that R4 has
no room to form. What wave 1 declares is the floor c8 enforces in process on every coverage run, at
the four numbers the first green run measured, and it was watched failing: raised by one point it
exits 1. The merged floor is a two-tier number and wave 1 has one tier, so it lands in wave 2 with
the integration tier and with a reader that reaches a kernel.

**Four. Two carried guards cover nothing here, and one of them looks like it covers the refusal.**
`check-abi-boot-assertion.mjs` guards that every satellite shipping a provider asserts the Satellite
ABI at boot. Its subject is discovered from the satellite manifests, so it does not reach sol's
provider at all, and reading its name as cover for section 2's rule would have left that rule watched
by nothing. `check-provider-lifecycle.mjs` is the same shape and crashed for want of
`lib/discover-satellites.mjs`. Both are awaited rows against wave 10. Sol's own refusal is watched by
its own two specs instead.

**Five, and this one held.** `DECISION-2026-09-19-greenfield-execution.md` section H said sol
publishes no provider subpath, so no host can load the provider that carries section 2's rule. That
was true and it is closed: `03-abi.md`'s designed set gains `/providers/sol_provider` and reads
nineteen entries, and wave 1 publishes that one.

## F. What is left, named, with the wave that takes it

- **`baseline_guard.ts` and `createResolverStateBaseline`**, wave 2. Rows 9 of `00-foundation.md`
  section 3's baseline ledger names an integration-tier control, and wave 1 has no integration tier.
  Carrying it now would land a module with no consumer on the kernel's first day. The record of
  2026-09-19 also requires wave 1 to decide where `createResolverStateBaseline` publishes from, and
  that decision belongs with the runner that reaches it: wave 2, from `/testing`.
- **The integration half of `runner_logic.ts`**, wave 2, with the tier that calls it. Four functions
  and four spec groups were left in the frozen tree rather than carried into a package that cannot
  run them.
- **The merged coverage floor and a reader that reaches the kernel**, wave 2.
- **The documentation tree**, wave 2, and with it nine awaited guards.
  `check-stability-versions.mjs` was carried and run: green on the matrix row wave 1 wrote, red for
  want of `.github/SECURITY.md`, four `docs/reference` pages and a README badge. Writing five empty
  pages to make a gate green is the habit this repository exists to remove.
- **The other eighteen entry points**, wave 2, with the code that fills them.
- **`check-bench-paths.mjs`**, and the workspace it measures, are section J of the record of
  2026-09-19 rather than a wave.

## G. The closing round

**Behaviour-only closing round, 2026-09-20.** Forbidden to its lenses: wording, house voice, naming,
formatting, comments, docblocks, documentation, markdown, the shape of this record, counts in prose,
cross references, and anything whose repair is an edit to prose rather than a change to what happens
when code runs. Five lenses over code. One named, for every guard and spec the wave added, a
mutation of its subject that leaves it green, and applied it. One walked the wave as a person typing
the commands the documents name, from a fresh clone. One hunted the places the wave reports green
over nothing. One attacked the two mechanisms the wave built, the evidence fence and the guard
register. One was given a side and told to build the case that wave 1 leaves the programme worse off
than not doing it.

**They raised 44 numbered findings, 23 of them blocking**, and the count is not the result. The result is
that both mechanisms this wave was proudest of were broken by the lens assigned to break them, the
rule the wave exists to land was fail-open in the layout a reader cannot see from the source, and
the suite that watched all of it pinned that something ran and never what ran. Every one is fixed in
this commit, and every fix was watched failing first.

**One. The refusal did not fire under pnpm or yarn, which is the layout a reader cannot see.**
`import.meta.resolve` resolves from the CALLING module's URL, so the first version asked whether
SOL's own directory could reach the legacy package. Under npm's hoisted layout sol sits inside the
application's `node_modules` and the walk arrives by accident; under an isolated layout sol lives in
a store outside the application and it never does. Reproduced: a host that had already IMPORTED the
legacy kernel in the same process registered sol clean, exit 0, both kernels live, which is the
condition `20-execution.md` section 2 calls the single worst failure this platform can have. The
resolver is built from the application root the provider already holds, the same reproduction now
refuses, and `isolation_provider_wiring.spec.ts` drives both layouts so the case cannot come back.
The wave's own specs had passed because they planted the legacy package only in the layout where the
check happened to work.

**Two. The suite pinned that something ran and never what ran.** Deleting
`tests/@guarantees/isolation/`, the two specs that watch section 2's rule, left `npm test` printing
"PASSED, 31 passed" and `npm run check` exiting 0. The unit runner's floor is `total === 0`, so it
fires only when the suite matches nothing at all. The same shape switched the architecture tier off
at the call site with a green run, and a spec planted one directory above a `unit/` leaf was
evaluated by nobody while containing a failing assertion. `tests/helpers/suite.ts` is the answer:
the run's options are single-sourced, the guarantees this package covers are a declared list, and
`bin/test.ts` audits both plus "every spec file under `tests/` is selected" before the suite starts.
All six shapes are planted in `_evidence/wave-1-root-and-skeleton/w1-4-suite-mutants.txt` and all six
are red.

**Three. The guard register let a guard leave the running set with one word.** `deferred` required
only that the file exist, so moving a row out of `active` with a false reason made its failure stop
mattering, and both the run and the register's own self-test stayed green. `tool` was the same hole
with a different name. And the register's self-test asserted `lint()` and `dispatch()` as functions
and never spawned the script, so both of its non-zero exits could be deleted with every case green,
which is verbatim the defect wave 0's closing round removed from the two instruments this register
dispatches. `deferred` is gone: `cadence` runs here too and must pass, `awaiting-subject` is run and
pinned RED and fails the run if it ever starts passing, a `tool` may not be named like a guard, and
every one of the fourteen cases spawns.

**Four. A floor whose argument nothing reads is not a floor.** The fence's gate counted
`assertWalked(` textually, so `assertWalked(1, ...)` satisfied it in one token and the quiet zero
was back with the gate and its self-test green. A source rule cannot fix a source rule: rule 7 now
builds a corpus holding every root a scanner declares and nothing else, and requires the scanner to
answer with the floor's exit code. It found a second defect on its first run, in
`lint-scope-drift.mjs`, which died on a TypeError rather than refusing. The two refusals also have
distinct exit codes now, because a scanner that reaches its floor on a run where nobody named a
corpus has walked past its own fence, and with one code for both that was indistinguishable from the
fence working.

**Five. The gate was itself the way to destroy the census it protects.** Rule 6 spawns every scanner
in `_evidence/`, and `COMMITTED` was the kind that promised nothing about writing: a planted scanner
declaring it took `abi-demand.json` from 180 KB to two bytes, and the tripwire, which covered one
directory level, missed the same plant one level down. The run happens in a copy now, the
fingerprint is recursive, and `COMMITTED` declares the artefacts it reads.

**Six. Three carried guards reported OK over the empty set**, and a fourth could not see an absence.
`check-lockfile-workspaces`, `check-typecheck-covers-tests` and `check-publish-coverage` each passed
over zero workspaces, zero packages with tests and zero publishable packages; all three have a floor
now. And `check-typecheck-covers-tests` read `include` as an array, so DELETING the key passed the
rule while `extends` handed the build the typecheck config's includes: the build then held eight
compiled spec files inside the directory `package.json` publishes.

**Seven. The coverage floor could not see the one file sol publishes.** `register()` ran only in a
child process from a copied path that `src/**/*.ts` never matches, so `sol_provider.ts` read 0/0/0
and deleting its only spec moved no number at all. Three in-process cases drive the provider through
two application roots in one process, which is also the null mutant for the fix, and the measured
floor moved from 73 to 100 lines, 100 functions and 94 branches.

**Eight. Nothing automated ran any of it.** The repository had one workflow, the manual publish
fallback, which installs, typechecks, builds and publishes. No suite, no coverage floor, no
`npm run check`, and none of the sixteen design gates. `ci.yml` runs all of them, in two jobs split
by whether they need an install, because the design gates' ability to run with no `node_modules` is
the property that let wave 0 land an instrument before there was a package.

**What was declined, and why.** The assigned side's second charge is that the refusal is fail-closed
with no acknowledgement flag, that `06-isolation.md` gives every sibling refusal in this bundle one,
and that under a hoisted layout one workspace still depending on the old kernel refuses sol in every
workspace, which makes a thirteen-workspace migration atomic. The flag is refused, and the reason is
the distinction that passage itself turns on. `06-isolation.md`'s refusals carry a flag because the
state they refuse is one a host may be unable to leave: the repair needs a privilege the host may
not hold, and the refusal fires inside `migration:run`, the command that would apply it. Neither
holds here. The repair is `npm uninstall`, it needs nothing but the host's own package manifest, and
no migration performs it, so the refusal never blocks its own repair. What the charge is right about
is the atomicity, and that is `20-execution.md` section 2's decision rather than this wave's: it says
in terms that the failure is silent either way and chooses to fail closed. The third charge, that
`npm run check` is now green over five guards where the frozen tree ran 66, is answered by the
register rather than by a flag: the 62 that are not here are rows naming the wave that brings each
back, and a wave-2 reader is the one who has to disagree with a specific row.

**And one charge was taken that the round did not have to make.** The same lens observed that
refusing the three historical scanners even when pointed at the exact tree they measured leaves
three load-bearing numbers re-derivable by no command at all, so the argument that protects the
census also makes it unfalsifiable. `--corpus <dir> --print` now runs the scan and skips the write.
Run against the frozen tree it prints 174 symbols across 930 sites, which is the number `03-abi.md`
section 1 carries, and the three committed files come back byte-identical.

> **Corrected 2026-09-20 by `HARDENING-2026-09-20-evidence-fence.md`.** The last clause of the
> paragraph above is false, and the round half knew it: finding 44 below records that it re-derived
> one of the three and not all three. The third, `abi-partition.mjs`, did not come back
> byte-identical because it WROTE: it carried no write guard, and a sentinel of 22 bytes planted in
> its output came back a full 24999-byte census. It also read its input census out of the corpus the
> fence had chdir'd into rather than out of this repository, which went unnoticed because the frozen
> tree carries an untracked copy of this bundle. And the guard the other two carried could not fire
> on any reachable run, so all three implementations of one contract were wrong and two of them
> harmlessly. The write now belongs to the fence, `abi-partition.mjs` is a generator rather than a
> measurement, and the two remaining censuses print their own `IDENTICO` line with a sha256 a reader
> can reproduce.

**The forty-four, with their verdicts.** The mutation lens raised 1 to 8, the executor lens 9 to 16,
the quiet-green lens 17 to 27, the lens over the two mechanisms 28 to 40, and the lens with a side 41
to 44. A **Confirmed** row is fixed in this commit; a **Refuted** one is not a defect and the reason
is with it.

1. The fence's gate counts `assertWalked(` and never reads its argument, so a constant is a floor. **Confirmed.** Rule 7 builds an empty corpus and requires the floor's own exit code.
2. The zero-spec floor is `total === 0`, so a whole guarantee tier can leave the run and it reports PASSED. **Confirmed.** The suite audit.
3. `bin/test.ts` drops the architecture tier silently when its option flips. **Confirmed.** The options are single-sourced and asserted.
4. `spec_order.ts`'s `files.sort()` cannot be observed by the spec written for it, because that spec passes one glob. **Confirmed.** The spec passes two now, and the sort inverts their order.
5. The `uncaughtException` half of the handler pair is watched by nothing. **Confirmed.** A case that throws off the stack.
6. `check-typecheck-covers-tests` reads `include` as an array, so DELETING the key ships the test tree to npm. **Confirmed.** An absent include is a violation.
7. A spec one directory above a `unit/` leaf runs nowhere and no guard notices. **Confirmed.** The audit's unselected-spec rule.
8. Nothing runs `npm run test:coverage`, which is the only thing that would catch 2, 3 and 7. **Confirmed.** `ci.yml`.
9. `npm run lint` is red, and CI runs it. **Confirmed.** Formatted, and a `format` script exists now.
10. `check-record-closing-round.mjs` is red: five invariant bodies drifted and the ledger was never rewritten. **Confirmed.** Rewritten in this commit with the four citation blocks declared editorial.
11. `docs/reference/stability.md` claims a gate that does not run. **Confirmed.** The page says what is true instead.
12. The cadence says to run the scans after the formatter and the root publishes no formatter script. **Confirmed.** `format` and `format:check`.
13. `npm run gate` with no argument tells you to run a command that throws. **Confirmed.** The example is derived from the workspace graph.
14. The root publishes `test:docs-code`, a script that cannot pass today. **Confirmed.** Removed; the guard it wraps is the register's pinned-red row.
15. The committed golden is produced by a TypeScript one major behind the one that builds the package. **Confirmed.** Not repairable here, and it is in this record's honesty bound.
16. `publish.yml` names an `.npmrc` control that does not exist in the tree. **Confirmed.** The control exists now, and the step it justified was measured unnecessary and removed.
17. `check.mjs`'s self-test asserts nothing about the script: both non-zero exits can be deleted and it does not move. **Confirmed.** Every case spawns.
18. The coverage floor is structurally blind to the only file sol publishes. **Confirmed.** Three in-process cases.
19. The floor's percentage is a function of comment volume in files no test executes. **Confirmed.** Every source file is executed now, so the denominator and the numerator move together.
20. Nothing automated runs the coverage floor, the test suite, or `npm run check`. **Confirmed.** `ci.yml`.
21. `check-lockfile-workspaces.mjs` reports success over zero workspaces. **Confirmed.** A floor.
22. `check-typecheck-covers-tests.mjs` reports success over zero packages. **Confirmed.** A floor.
23. `check-publish-coverage.mjs` reports OK over zero publishable packages. **Confirmed.** A floor.
24. The eslint block carrying the two strictest rules matches zero files and nothing asserts it ever will. **Refuted.** It is a glob and not a hand list, which is the defect `lint-scope-drift.mjs` measured in the tree this replaces; it matches nothing because `src/sdk/` is wave 2's, it starts enforcing with no edit, and the block says so in its own comment.
25. One of the four drift assertions in the architecture spec runs over an empty set. **Refuted.** `assertGuaranteeTree` is presence-guarded by design and its docblock says so; `@integration/` is wave 2's tier and the assertion is over the names a directory may have, not over its existence.
26. `guarantees.ts` carries four exports and four glob branches whose only consumer is their own spec, while the same rule was applied to `runner_logic.ts` in the same carry. **Confirmed.** Reduced to the branch wave 1 reads.
27. `lint-scope-drift.mjs` floors a SUM, so either half can be zero. **Confirmed.** One floor per declared root.
28. `backoffice-models.mjs` still prints a zero it never measured, because its floor is on the walk and its subject is the rows. **Confirmed.** The floor moved onto the subject.
29. Closing 28 destroys the gate's only behavioural rule, because its case 6 depended on that floor being wrong. **Confirmed.** Case 6 uses a corpus that satisfies the scanner's subject, and the two refusals have distinct exit codes so the case does not need one.
30. `COMMITTED` is an unconstrained kind and the gate is the execution vector for it; the tripwire covers one directory level and fires after the damage. **Confirmed.** The run happens in a copy, the fingerprint is recursive, and the kind declares its artefacts.
31. Nothing runs `check-evidence-corpus.mjs`. **Confirmed.** `ci.yml` and `CLAUDE.md`'s gate list.
32. `SOL_EVIDENCE_CORPUS` in the environment redirects the gate's own rule 6. **Confirmed.** The child's environment has it removed.
33. `--corpus` twice leaves the second pair in argv. **Confirmed.** Every occurrence is consumed.
34. The floor is `count > 0`, so a corpus holding one file is a corpus. **Refuted.** Every scanner prints the size of what it walked beside its result, which is what the acceptance lines in `06-isolation.md` and `07-lifecycle.md` now require; a floor that guessed a minimum would be a number nobody measured.
35. `abi-report.mjs` dies on an unhandled ENOENT from any cwd but the repository root. **Confirmed.** The kind declares its artefacts and refuses by name.
36. A guard leaves the running set with a one-word state change plus a sentence, and both the run and the self-test stay green. **Confirmed.** `deferred` is gone.
37. `dispatch` judges a guard by its exit code alone, so a guard that prints its failure and exits 0, or one truncated to nothing, is counted as passed. **Confirmed** as a limit rather than as a repair: the register says so in its docblock, and what covers it is each guard's own `--self-test`, which `--guard-self-tests` runs and whose absence is a declared row.
38. `filesIn` sees only `.mjs` directly in `scripts/`. **Confirmed.** It walks.
39. `dispatch` passes no cwd and no timeout, and no active guard carries a subject floor. **Confirmed** for the floors, which 21 to 23 add. The cwd is the repository root because that is where `npm run check` runs, and a timeout is not added: a guard that hangs is a guard to fix, and a timeout would convert it into a pass on a slow machine.
40. Neither of the wave's two new mechanisms has a planted-mutant run beside it; the only evidence for either is its own `--self-test`. **Confirmed.** `w1-4-suite-mutants.txt` and the two batteries beside it.
41. The refusal is fail-open in an isolated `node_modules` layout, with both kernels live in one process. **Confirmed**, and it is the worst finding of the round.
42. The refusal is fail-closed with no acknowledgement flag, and it makes a thirteen-workspace migration atomic. **Refuted**, on the distinction the cited passage turns on and which the paragraph above sets out: the state is one the host leaves with `npm uninstall`, and no migration performs the repair, so the refusal never blocks it.
43. `npm run check` exits 0 while a guard sitting in `scripts/` exits 1, and the register is what excuses it. **Confirmed.** That guard is run on every pass now, pinned red, and its row fails the run if it ever passes.
44. The three historical censuses are re-derivable by no command at all, including against the tree they measured. **Confirmed.** `--corpus <dir> --print`.

**The honesty bound of this round.** The lenses ran against a tree that was moving, because the
fixes for the first findings landed while the last lenses were still working; two of them say so in
their own reports, and three findings they raised were already repaired when they wrote them up.
One watched the register's self-test recurse without bound and take the shell down with it, which is
recorded here because it is the kind of thing a round is for. Every finding above was re-run by hand
against the tree as it ships. What this round did not do: it never booted an AdonisJS application,
so the provider is proven by a real `register()` in a real process and not by a framework boot; it
never ran against PostgreSQL, because wave 1 has no migration; and it re-derived one of the three
historical censuses with `--print`, not all three.
