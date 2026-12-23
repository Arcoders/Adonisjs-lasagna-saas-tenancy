# CLAUDE.md

Guidance for Claude Code working in this repository.

## What this repository is, today

Lasagna: multitenancy for AdonisJS, built around a kernel called **sol**. It replaces
`packages/core` of an older monorepo at `C:\multitenancy-package` rather than repairing it.

**THIS PARAGRAPH HAS NOW BEEN STALE THREE TIMES, which is the one fact about it worth carrying.** It
said there was no code for two commits after there was; it then said sol published ONE entry point and
that `packages/sol/src` held two files, for the eleven days after the kernel landed; and the table
below was itself ten days behind when it was corrected, with `ai` reading 167 files against 192 and
the three minimal satellites reading one entry each against two. Every reading was written in good
faith by somebody who had just finished the work it described, and every one outlived it. Measured on
2026-11-21, at `3b1f4c2`, by `git ls-files` and each `package.json`'s own `exports` keys, which is how
to re-measure it:

| Package | Files under `src` | Published entries |
|---|---|---|
| `sol` | 406 | 19 |
| `ai` | 192 | 7 |
| `metrics` | 5 | 2 |
| `quotas` | 4 | 2 |
| `compliance` | 4 | 2 |

So there is a workspace root with five packages, 32 committed api-extractor goldens, and the kernel is
carried rather than owed. What is still machinery rather than product is the AI satellite's rebuild,
which is what `design/ai-rebuild` is for; its 183 confirmed defects are measured and anchored, and
**22 of them are genuinely still open**, which is the reading of 2026-12-06 and the FOURTH time this
section's own numbers have outlived themselves. It said 131 open and 52 closed, and
`node scripts/check-ai-location-anchors.mjs` now prints **113 closed, 70 open and 48 of those 70
repaired in place** without their anchored line moving, so 70 minus 48 is what is left. Read the
instrument rather than this sentence, and note that the distinction between the three numbers is
carried only by the rows' reasons: a closed count cannot see a repair that leaves its line alone,
which is why the open count is the one that reads high.

The rule this paragraph has always carried survives all three corrections and is the reason to keep
it: do not describe, plan against, or reference code that does not exist here. What changed is the
direction of the error. A path under `packages/` now probably DOES exist, so the cheap mistake is no
longer naming an absent file but trusting a count, a line number or an entry name that a later wave
moved. Check the tree, and prefer a name to a line: 60 of the AI bundle's own 183 locations had
drifted off their code before anybody looked.

**AND THE COUNTS IN THIS FILE ARE NOW A LAGGING INDICATOR BY CONSTRUCTION, so prefer the instrument
to the paragraph.** Every number here is re-measurable in one command, and the commands are better
witnesses than this file will ever be: `npm run check` prints the guard tally, `node
design/sol-build/build-demand-coverage.mjs --check` the demand split, `node
scripts/check-ai-location-anchors.mjs` the anchor split, `node scripts/check-ai-mutants.mjs` the
mutant corpus and its ceiling, and `npm test` plus `npm run test:satellites` the suites. Where a
paragraph below disagrees with one of those, the command is right.

## Where to start

`design/sol-build/README.md` is the front door to the kernel's design. If the task is to execute
rather than to review, read `design/sol-build/DEMAND-COVERAGE.md` first. It used to say that 29 of
the 68 demands were covered by nothing; those were routed in `5a8d6f4`, and it then read 39 closed,
25 partial, 0 open, 4 declined. The audit of 2026-09-14 lowered rows 11 and 43 to partial, and the
decision of 2026-11-01 promoted row 57 once the ABI-03 allowlist question it waited on was answered,
so it then read 38 closed, 26 partial, 0 open, 4 declined. **B3 of the AI rebuild's Fase B promoted
demand 48 on 2026-11-20** when `shared-only` landed in sol's `CACHE_READ_MODES` with a reader for it,
so it now reads **39 closed, 25 partial, 0 open, 4 declined**.

**Read the 25 partial rows before you trust the zero.** A partial row is the one that reads as
covered, and six of them are one commit old: 10, 21, 23, 32, 45 and 68, row 48 having since closed.
Two more, 11 and
43, were `closed` since the first commit on a reading the audit of 2026-09-14 refuted (finding 9), and
row 20 changed its closer in the same pass. The zero means every demand names an invariant that exists
in the bundle. It does not mean the invariant answers the demand, and no gate here can tell the
difference, which `21-demand-coverage.md` section 6 now says in those words. Nobody has reviewed the
21 rows that closed in the routing pass. The gate now reports a row whose every closer lives outside
the document owning its surface; five rows declare one, each with a reason the generated table prints.

`design/core-readiness/HANDOFF.md` is the measured inventory the design rests on: 68 demands on the
kernel and 124 defects in the old core, every row anchored to a file and a line.

**THE STATE OF THE BUILD, 2026-12-10. WAVE 10 IS CLOSED BY THE THREE PACKAGES THAT EXIST, TWO OF
THEM FINISHED, AND `PENDING_CEILING` IS 29.** Read
`design/sol-build/WAVE-10-2026-12-10-the-satellite-boundary.md` first; it is the state of the build.
Twenty-three commits from `755f6ba` to `1e4b964`, of which twelve land rows, plus the record. Of the
62 `departs` rows, **33 landed and 29 pending**: `metrics` 16 of 16, `quotas` 9 of 9, `compliance` 8
of 12. The user's decision of 2026-12-10 declares compliance's remaining FOUR rows **wave 10b**
beside the 25 of the four packages that do not exist, so wave 10b is 29 rows. The reason vocabulary
has ELEVEN words. The paragraphs below are the wave commit by commit and their numbers are each that
commit's; the instrument is `node scripts/check-satellite-carried-diff.mjs`, which prints the split
on every run. Nothing is pushed and this repository has no remote.

**AND THE SET IS NOW READY FOR THE USER TO REVIEW BEFORE PUBLISHING, WHICH IS A DIFFERENT THING FROM
PUBLISHED AND NOTHING HAS BEEN PUBLISHED OR PUSHED.** Three commits of 2026-12-10, `02ad84e`,
`25e8ed3` and `2f711c7`, after three read-only measurements of what the five tarballs actually
contain. **THE SET IS THE FIVE PACKAGES AND THAT IS FORCED**: `ai` value-imports `metrics`,
`compliance` and `quotas` in the provider `configure` registers, so all three load at every boot and
a sol-only or sol-plus-ai release is a FAILED INSTALL, since npm 7+ auto-installs non-optional peers
and the whole `@adonisjs-lasagna` scope answers E404 today. `publish.yml` already ships all five and
`check-publish-coverage.mjs` holds that list against the non-private workspace set in both
directions, so narrowing the release means marking satellites `private`, which is the edit that
guard exists to notice. What the three commits did: the LICENSE carried from the frozen tree to the
root and all five packages, byte-identical to blob `eae09b80` and held against it after writing,
because six manifests declared MIT with no licence text anywhere; the four `0.0.0` versions to
**0.1.0**, by hand and never a changeset, since `publish.yml` tags anything without a `-` as `latest`
and `^0.0.0` is an exact pin for ever; the sourcemaps out of every tarball through `!build/**/*.map`
in `files`, measured by `npm pack --dry-run` rather than read in the docs, which takes sol from 1777
files and 8.70 MB to 898 and 4.04 and ai from 891 and 9.83 to 454 and 4.42, and which stops shipping
the readable TypeScript of 540 files under `build/src/**/unpublished/**`; the `crypto` peer deleted,
because it named a satellite that is 117 files of the frozen monorepo, is carried nowhere and is
published at no version, while two settings aborted the boot telling the operator to install it; ai's
missing `repository`, `homepage`, `bugs` and `keywords`; three READMEs that described another
repository, sol's having an install recipe that boots into a hard refusal because it never mentioned
`node ace configure`; and seven shipped docblocks naming the package sol REPLACES, four of them
inside `declare module` instructions a consumer copies, which merge with nothing and fail silently.
**THIS PASS HAS NO RECORD, BY THE SAME STANDING DECISION OF 2026-11-07 that ended the loop**, and it
changes no invariant: what it changes is manifests, prose and four docblocks.

**AND THE SIXTH COMMIT OF THAT PASS IS `feae758`, THE SUITE FLOOR READ BY NAME, WHICH IS WHY CI
COULD NOT SEE ITS OWN GUARDS.** `scripts/check-sol-test-floor.mjs` is the 144th guard and the second
`CADENCE` row: it holds the `sol failing test:` titles the harness prints against
`packages/sol/test-floor.json` in BOTH directions, and `ci.yml` runs it where it used to run the
suite. The defect: the suite exits 1 on every healthy run over its floor of five, so CI's `code` job
died at that step and the guard register, each guard's own self-test and `knip:deps` BELOW IT never
ran at all, which is worse than a missing gate because it is a gate nobody could see was absent. A
failure the floor does not declare is red, a declared failure that stopped failing is red, which is
the direction a count cannot see, a hook failure is red, c8's own refusal is red, and an exit code it
cannot explain is reported rather than folded into the floor. Twelve self-test cases and THREE
PLANTS against the real tree, because a self-test proves the predicate and only a plant proves the
subject. `feae758` also lands `--provenance`, which the granted `id-token: write` was producing
nothing without; `"./package.json"` in all five `exports`, whose absence sol's own
`src/sdk/configure_kit.ts` documents at length, Yarn Plug'n'Play included; a CHANGELOG per package,
shipped, compliance's saying in its own first paragraph that it is the one package of the five that
is NOT complete; and `.github/SECURITY.md` plus `CONTRIBUTING.md`, which do NOT promote the five
AWAITED rows, because `check-stability-versions.mjs` also wants four `docs/reference` pages and a
badge, and its own row says writing empty ones to make a gate green is the habit this repository
exists to remove.

**AND POINTING THAT READER AT `test:coverage` FOUND A FLOOR NOBODY HAD RUN. `.c8rc.json` DECLARES
100 AND THE TREE MEASURES 69.** `packages/sol/.c8rc.json` sets lines 100, functions 100, statements
100 and branches 94 with `all: true` over `src/**/*.ts`, and c8 reports 69.53 statements, 66.97
functions and 81.96 branches. The thresholds are a wave-1 artefact, set when `src` held almost no
code, and the carry brought 406 files under them; CI was the only caller of that script and CI has
never run, because this repository has no remote, so the gap existed in writing and nowhere else.
**It is not silenced**: the coverage step moved below the register and the self-tests and still takes
the job red, so every instrument runs and the unmet floor is still a failure. Whether the floor drops
to a measured ratchet or the coverage rises is the USER'S decision, and lowering it quietly is the
habit this file is about. **THE USER DECIDED ON 2026-12-11: the coverage RISES and the floor does not
move**, and the split that decision was taken against is measured rather than argued. The global
69.53 hides where the hole is: `commands/` is 34 files and 3919 lines at **1.5%**,
`health/unpublished` 37.3%, `types/` 24.1%, `testing/` 4.8% and `jobs/` 0.0%, while **112 of 440
files are at zero lines covered and carry 11318 of the 18778 uncovered lines**. `unpublished/` is only
25.5% of the gap, so excluding it changes 69.5 to 67.8 and nothing else. And the biggest hole has a
cause this file already names: `commands/` is at 1.5% because **no spec here has ever run an ace
command**, and EGR-06 removed the module-level `booted` throw, so what stands in the way is the
HARNESS and no longer the modules.

**BOTH HALVES OF THAT LAST SENTENCE DIED WITHIN A DAY, which is the SIXTH place in this file where a
sentence outlived its subject.** The pass of 2026-12-11 wrote the ace harness and the 21 missing
command specs, and `tenant:doctor`'s two remaining arms landed on 2026-12-12, so a spec in this tree
has now run an ace command thirty times over and `commands/` reads **88.2% of its lines and 98.1% of
its functions** where this paragraph says 1.5. `tenant_doctor.ts` alone went from 38.6 and 54.5 to
**89.9 and 100**. Three harnesses exist and they are the expensive thing to rediscover:
`tests/helpers/ace_harness.ts` for `runCommand`, `migration_command_harness.ts` for the migration
cluster and `db_command_harness.ts` for the six commands that static-import the db service. Read
`packages/sol/coverage/lcov.info` for a split by directory rather than any number in this section.

**AND 17.7 PER CENT OF THAT FLOOR WAS UNREACHABLE BY CONSTRUCTION, measured and repaired on
2026-12-12.** 2596 of the 14687 uncovered lines sat in **18 modules TypeScript compiles to no
runtime statement at all**: `src/types/config.ts` is 978 source lines and 45 bytes of output, which
is `export {}` and a sourcemap comment. With them in the denominator the ceiling was **95.81
statements and 99.06 functions**, so the floor of 100 the user decided not to move was a gate nobody
could ever satisfy. They are excluded by exact path now and `scripts/check-coverage-denominator.mjs`
is the **146th** guard, holding the list in both directions over every package carrying a
`.c8rc.json`. **Since 2026-12-23 a published entry whose every statement is a re-export leaves
too**, by the user's decision of 2026-12-13 and derived from each package's own `exports` map:
seventeen in sol and two in `ai`. The reading after that repair and the `tenant:doctor` cases is
**80.04 statements, 73.56 functions and 82.72 branches**, every remaining uncovered line reachable.
**A PATH RULE WOULD HAVE BEEN WRONG IN BOTH DIRECTIONS and that is why the subject is derived**:
seven files in `src/types/` DO emit code and six of the modules that emit nothing live outside that
directory. The derivation reads a real PROGRAM, because `ts.transpileModule` per file answered zero,
having no type information with which to elide an import used only as a type. **And deriving the
package set found two defects in the AI satellite**, which is the argument for deriving it:
`packages/ai/.c8rc.json` excluded `src/config/define_config.ts`, a module that emits code, and
excluded the pattern `src/types/**` over a directory the AI rebuild's wave 1 deleted.

**THREE THINGS THAT PASS MEASURED ABOUT THE INSTRUMENTS, and the first is the cadence itself.** An
entry point CI uses that the cadence does not run is a hole, and this is what it cost: the sixth
suite failure of 2026-12-11 was visible only through `test:coverage`, and `ci.yml` had carried
`check-sol-test-floor.mjs --script test:coverage` since `feae758`, so the instrument existed and
nothing ran it, because CI has never run at all. The cadence carries both entries now. Second,
**that reader only ever worked because the suite always fails**: `runner_entries.ts` prints its
summary through `console.error`, and the reader kept stdout alone on its success path, so a zero
exit would have been reported as a run that never reached its end, which is a refusal naming the
wrong cause on a clean tree. Both streams on every exit code now, 16 self-test cases. Third,
**`MIN_WATCH_INTERVAL_MS` is what keeps `tenant:doctor --watch` interruptible**, which no document
says and a plant measured by HANGING: below a second the remaining wait is negative, `#sleep` is
skipped, and a loop of nothing but awaited promises never yields to the macrotask queue, so the timer
carrying the cancellation can never fire.

**AND THE CLOSING CADENCE REFUSED THAT PASS TWICE, which is the fourth thing it measured and the
best argument in this file for running it as one script after the last edit.** Both reds were mine
and neither was reachable by any narrower gate. `packages/ai/.c8rc.json` is a `carried` row whose
single recorded rewrite anchors on the very line the repair deleted, so rule 1 reversed to the wrong
blob and rule 6 reported a replacement the body no longer carries: I had checked whether the SPEC I
was reading was a carried body and never checked the CONFIG I was editing, which is the same mistake
`ai-wave-edits.json`'s own first row records about a README two passes earlier. It is declared there
now and the ledger holds 334 rows. And `check-ai-module-collisions.mjs` went red on
`coverage/lcov-report/src/egress/providers`, because its walk skipped a hand-written `node_modules`,
`build` and `temp` while `coverage` was not on the list: nobody had ever run the AI package's own
`test:coverage`, so the first run of it wrote an html report MIRRORING the source tree and the guard
read generated output as source. Its skip set is derived from git's own ignore answer now, and the
generated tree was still on disk when the repair was watched going green over it.

**AND THE DEFECT THIS PARAGRAPH CARRIED AS OPEN IS CLOSED, 2026-12-23, under a cause it had wrong.**
The AI satellite's `iban-mod97 keeps a running remainder rather than re-folding per candidate`
asserted a ratio between two timings, and this file said it failed through the coverage entry and
never through `npm test`. It failed through both as soon as the machine was loaded: a ratio of two
clocks is still two clocks. It counts folds now, one per character, and the discarded shape has to
break the same bound. Nothing reads that suite's failures by name, since the floor reader wraps sol
alone, and that half is still open.

**AND THE CADENCE NOW RUNS EVERY SELF-TEST, WHICH IS WHERE 2026-12-11'S FINDINGS CAME FROM.** The
sentence "nothing in the cadence runs a guard's own `--self-test`" is closed in both of its halves,
and the second half is a guard rather than a habit: `scripts/check-design-self-tests.mjs` is the
145th guard and the third `CADENCE` row, because `check.mjs --guard-self-tests` walks the guard
register and therefore cannot reach a `design/` bundle's suite at all. Running them found five red
rows in `scripts/`, four of which `67b60af` deliberately left open with their causes named;
`build-carry-manifest.mjs` red at 2 of 139; and EIGHT design modules carrying a `--self-test` that
nothing had ever spawned. **The two repaired cases are both the wave 8 shape and worth reading as a
pair**: one pinned `anchor-debt.json` at a floor of 28 paths while that ledger only SHRINKS, so it
went red BECAUSE the anchor work progressed, and the other held sol's `ABI_RIGOR_SURFACE` equal to
lint globs whose subject is every package, so the AI satellite's `src/runtime/` read as drift. **And
the gate does not spawn a campaign under `_evidence/`, derived from the path rather than named**,
because `mutate-provenance.mjs` plants into the REAL tracked `check-evidence-corpus.mjs`, runs past
420 seconds, and when it was stopped it had left rule 12's own comparison replaced by `if (false)`
with every gate that reads the tree green. That is the rule about a planting gate and an edit not
overlapping, met from the one side nobody had met it from, a campaign spawned BY a gate.

**WHAT IS MEASURED AND STILL OPEN ON THE PUBLISH PATH, none of it a blocker and all of it named:**
the coverage floor above; CI never runs the ai suite's 3201 tests, nor the satellites, nor prettier,
and has no PostgreSQL service for the integration tier; sol's `adonisjs` block is dead metadata under
core 7, measured against the installed 7.5.0, which reads the main entry's named `configure` export
instead; `@types/luxon` is a required non-optional peer, so a plain-JS consumer installs types; and
five guards stay AWAITED for want of four `docs/reference` pages and a README stability badge, while
`check-docs-code.mjs` stays red at `awaiting-subject` because no documentation fence imports
`@adonisjs-lasagna/*`: its reason had expired, the surface has existed since the carry, and what is
missing is the fence.

**WHAT THE WAVE MEASURED THAT THE PLAN DID NOT PREDICT, AND IT IS THE ONE THING TO CARRY INTO 10b**:
a satellite row is not a carry row. The kernel's carry moved 279 files whose consumers moved with
them; these 62 move into packages that were REIMPLEMENTED first, against a kernel that had deleted
what the frozen bodies reach for, so a frozen body is evidence of what the behaviour was and not a
body that can simply land. Twelve of the 33 needed a decision of the user's. The apply tool refuses
the ones it cannot derive and, measured on the last row of all, PLANS one as `carried` that would not
compile: it reads specifiers and cannot read whether a method still exists.

**THE FIRST COMMIT IS AN INSTRUMENT RATHER
THAN A ROW, BECAUSE SEVEN OF ITS 62 ROWS HAD ALREADY MOVED AND NOTHING RECORDED IT.** Read
`design/sol-build/satellite-carry-ledger.json` and `scripts/check-satellite-carried-diff.mjs`. Wave
10 is the satellite boundary arriving: **62** `departs` rows of `CARRY-MANIFEST.md` over seven
packages, of which three exist (`metrics` 16, `compliance` 12, `quotas` 9, which is 37 rows) and four
do not (`webhooks` 8, `feature-flags` 8, `impersonation` 5, `branding` 4). The user's decision of
2026-12-06 is to open it by the **three that exist**, which validates the recipe against packages that
already have entries, goldens and an owner map before paying for four new ones.

**AND ITS SECOND COMMIT IS THE LAYOUT, WHICH WAS THE BLOCKING ITEM AND IS NOW A RULE RATHER THAN A
PARAGRAPH.** Read `design/sol-build/DECISION-2026-12-06-satellite-layout.md` before touching a row.
It decides where all **62** rows land INSIDE their package as **five placement rules**, under the
user's three decisions of 2026-12-06: kind directories for the four kinds a FRAMEWORK addresses
(`commands`, `events`, `middleware`, `models`) with everything else flat, `./commands` as the only new
published entry and no `./middleware` because `PluginSpec.middleware` wires it by declaration, and a
`configure.ts` plus `stubs/` per satellite because all four stub rows are backoffice-plane tables. The
split by rule is 8, 20, 8, 6 and 20. **What makes it a control is rule 9 of the gate**, which DERIVES
each destination and never reads it off the row: rule 3 asked only that the path exist inside the
right package, so until that rule a compliance control could have landed anywhere under
`packages/compliance/src/` with every gate green, which mutant 9 of the campaign now measures. The
price was one landed row moving, `compliance/src/tenant_anonymized.ts` into `src/events/`, and the one
divergence no rule over a path can derive is declared on its row: `metrics_validation.ts` was ABSORBED
into `metrics_service.ts`. The gap named rather than left is that `check-model-declarations.mjs`
judges `packages/sol` alone, so the commit landing the first satellite model widens ISO-01's subject.

**AND ITS THIRD COMMIT IS THE APPLY TOOL PLUS THE FIRST ROW, AND WHAT THE ROW BOUGHT IS HALF OF WHAT
IT WAS EXPECTED TO BUY.** `design/sol-build/satellite-carry-apply.mjs` is the third apply tool in this
repository and it owns no layout: it IMPORTS `expectedDestination` and `readDeparts` from the gate, so
the tool that writes a file and the rule that judges where it went cannot disagree, which is the round
of 2026-09-28's finding about a second weaker reader beside a tested one. It has no `--all` and
refuses with exit 2 without `--row`, because a batch of 62 rows is a diff nobody reads and this
repository has paid for that ordering twice. `src/rollup.ts` landed at
`packages/metrics/src/rollup.ts` BYTE-IDENTICAL, blob `db260abb`, the tree's first `carried` row, so
the ceiling is **54**. **RULE 1 NOW HAS A SUBJECT AND RULE 6 STILL DOES NOT**, and that is the
correction worth carrying: a byte-identical row records ZERO pairs, so rule 6's loop never runs over
it, and a row with no pairs is the strongest subject rule 1 can have and none at all for the rule
beside it. The gate's closing line COUNTS both now instead of asserting them, because the sentence it
replaced went false inside one commit. Rule 6 becomes live on the first row whose specifier actually
moves, and that is rarer than it reads: flattening a group leaves many sibling specifiers already
correct, so `src/services/quota/plan_storage.ts` reaches `./keys.js` frozen and `./keys.js` landed.

**FOUR THINGS THAT COMMIT MEASURED AND THAT A LATER ROW SHOULD NOT RE-DISCOVER.** The gate's verdict
table promised that `carried` admits **the named export MFT-07 forces beside a default binding** and
its rule 4 never admitted it, since `carried` is decided by `specifierOnly` and an appended export is
not a change inside a string literal; **43 of the 62 frozen bodies carry a default binding**, a number
this file, that gate and the apply tool all carried as 51 until three predicates were run over the
frozen tree on 2026-12-06 and agreed on 43 of the 54 rows that are TypeScript at all, and
the decision falls due in the commit that first lets a satellite BARREL publish one, because
`check-barrel-covers-modules.mjs` skips a package with no `entry-directories.json` and sol's is the
only owner map in the tree. **The house voice makes `carried` unreachable for ten of the 62**, which
carry an em dash, an en dash or an arrow in their prose and therefore need `docblock-rewrite`; none of the 62
carries a CRLF ending or a NUL byte, so no latin-1 round trip is needed here and the bytes go from
git to disk as a Buffer. **The tool REFUSES rather than guessing** where a specifier has to become a
call on one of sol's published entries, because which entry is a decision per declaration and that is
the `kernel-api` reason, a hand's. And **the reversal's dangerous direction is the NEW text and not
the old**: `reverse` replaces every occurrence of a pair's replacement, so a frozen path already
written as the LANDED specifier breaks it while one written as the frozen specifier is harmless. The
self-test case for that was written the wrong way round first and passed. What catches it in any case
is that the tool runs the gate's own `reverse` over what it just wrote and demands `frozenBlob` back
before recording anything, so a bad pair is a refusal at apply time rather than a false row at review
time. **The row also needed a WITNESS**, in
`packages/metrics/tests/@guarantees/behavior/unit/rollup.spec.ts`: both of its real consumers are
rows this wave has not landed, so without a spec the module is reachable from nothing and knip reports
it, and the two cheap repairs are both wrong, publishing surface with no measured demand or silencing
a module nobody can call. It brings `luxon` and `@types/luxon` as `metrics`'s first dependency line
past the kernel.

**ITS FOURTH AND FIFTH COMMITS ARE `93c14a2` AND `0cda983`**, and one line each is enough here because
`project_sol_wave10_census_and_roots` carries them: rule 7 of the carry gate filtered the name
`default` out of the frozen declarations, so three services had DROPPED their default binding under a
census reading `dropped: []`, which is the only name every frozen consumer of them imports; and sol
publishes `resolveTenantId` and `DEFAULT_SOFT_DELETE_RETENTION_DAYS` from the root entry, the fifth
and sixth roots found inside a satellite wave, one of them making a docblock TRUE that had asserted
the publication for weeks. The twelve `kernel-api` decisions behind thirteen rows are answered there.

**AND ITS SIXTH COMMIT IS `./commands`, WHICH ANSWERS THE MFT-07 QUESTION BY DISSOLVING IT AND THEN
FINDS A HOLE IN THE GATE'S OWN RULE 6.** The entry the compliance satellite now publishes is a MODULE
entry and not a barrel: its target is `src/commands/main.ts`, ace's loader, byte-identical to sol's
and the AI's, which reads `commands.json` and imports the row's `filePath` for its default binding.
Rule 5 of `check-barrel-covers-modules.mjs` is the only rule that runs over such an entry and its
whole content is that the directory carries no `index.ts`, so **the eleven command rows of the 62 owe
MFT-07 nothing** and `etc/sol.commands.api.md` proves it in fourteen lines that name two functions and
no command class. What DOES owe the append is a row landing in a directory a BARREL entry owns, and
the user's decision of 2026-12-06 is that **rule 4 gains the clause rather than the vocabulary gaining
a word**, in the kernel's shape, a `namedExport` held as the exact tail, which is the reading
`CARRY-MANIFEST.md` has carried since the user's decision of 2026-09-25. It is decided and NOT
implemented, because the class is still empty.

**THE HOLE IS WORTH MORE THAN THE ENTRY.** `src/commands/tenant_compliance_report.ts` is the first row
with pairs that MOVE, so it finally gave rule 6 a subject, and writing its mutant found that a pair
whose replacement is nowhere in the landed body passed every rule: reversing an absent replacement is
a no-op, the body is then CLOSER to frozen so rule 1 reaches the blob, and the em dash that pair
claims to have repaired is back in a tracked file with nothing in `scripts/` scanning `packages/` for
one. The kernel's `check-carried-diff.mjs` never had the hole, because it consumes pairs in site order
and reports the first it cannot find. The clause and mutant 17 landed together, and the campaign is
**21** mutants with 0 alive as of 2026-12-07, the gate's self-test **86** cases and the ceiling
**41**. Five commits of 2026-12-06 and 2026-12-07 landed TWELVE rows, `ce0a0e0` to `bbd1796`, and
the three worth carrying are these. The fourth compliance control was applied, measured and
REVERTED: `immutability_triggers.ts`, WRM-05's reader, names that exact file by path as what it
replaces, so the row waits for the consumer the user routed to wave 10b rather than landing a body
that reports `satisfied` from a trigger's presence. A `kernel-api` repair whose only change is a
specifier is `carried` and NOT `rewritten`, because rule 4 refuses the cautious word for free, so
`kernel-api` is the reason for a row whose SHAPE moves. And `65f7d94` published `./commands` with
no `lasagnaSatellite.commands` key, so nothing told a host to register it: that gap is two rules in
`check-satellite-migrations.mjs` now, with mutants 18 to 21, and the three `configure.ts` hooks the
layout record predicted are NOT owed, because sol's own configure publishes a satellite's migrations
and writes its provider and commands into `adonisrc.ts` from the manifest.
**AND THE OWNER MAP IS NOT DUE WITH THIS COMMIT**, measured rather than assumed: a package with no
`entry-directories.json` is not judged for ABI-08 or ABI-09, what makes one due is a cross-entry
reference in a golden and the loader's golden has none. Given one, MFT-07's scan returns **three**
violations over the three packages and none is about a default binding, which
`DECISION-2026-12-06-satellite-layout.md` section G now names row by row. **That reading is
2026-12-06's and the number is SIX since 2026-12-08**, re-measured the same way with the four rows
of that day: two flat modules a barrel does not name, `metrics/src/flusher.ts` and
`quotas/src/plan_storage.ts`, and one barrel line reaching a directory `.` does not own. The fourth
row added nothing, because the layout flattened it to a directory the entry already owns, which is
the cheapest evidence there is that these two controls pull the same way.

**AND ITS FIFTEENTH AND SIXTEENTH COMMITS ARE `f19b744` AND `3e558b1`, FOUR ROWS AND THREE DECISIONS
OF THE USER, AND THE CEILING IS 33.** Read `project_sol_wave10_four_rows` first. The three decisions
of 2026-12-08 were all taken with their costs measured and all three cost no root in sol: the
metrics `flusher` writes ONE TENANT AT A TIME through `tenancy.run` plus `withBackofficeRls`, at four
round trips per tenant per run where the frozen body paid one statement per five hundred rows;
`plan_storage` is `reimplemented` by ABSORPTION, its three frozen names dropped, because its whole
subject was a `storage` mode and the mode is what sol deleted, so what lands is the read the mode
gated behind a `QuotaServiceSeams.assignments` seam and no config field; and
`metrics_freshness_check` reads inside `runAsPlatform({ system })` with `shared-plane:read`, which a
default host admits because a system source asks no host hook anything. The first middleware row of
the carry, `enforce_rate_limit_middleware`, needed no decision at all: `packages/quotas/src/types.ts`
and `packages/sol/src/types/config.ts` had both written down what it would need.

**WHAT THOSE FOUR MEASURED THAT A LATER ROW SHOULD NOT RE-DISCOVER.** The reason clause of decision 2
of the layout record is FALSE and landing a row under it is what found that: `PluginSpec.middleware`
takes a middleware and a plane scope out of `'tenant' | 'central' | 'universal'`, so it stacks one
over a whole plane's routes and cannot carry a per-route argument, while `enforceRateLimit({
windowSeconds: 300 })` is a factory the HOST imports. The decision stands on the other reason and
section G carries the correction. **A docblock of sol is false and it was measured**:
`@adonisjs/core/services/app` imports CLEANLY in a process with no app, where
`src/audit/unpublished/scope_bypass_audit.ts:151` says in writing that it throws; what throws is a
service whose own top level awaits `app.booted`, which is what wave 9's gate saw in `/health` and
`/jobs`. It is not repaired here because editing a carried kernel body owes a `wave-edits.json` row.
And **a plant damaged the tree and the HARNESS was what was wrong**: its replacement text already
existed elsewhere in the file, `String.replace` with a string needle takes the first occurrence, and
the inverse edit rewrote the wrong site. A plant's RESTORE needle has to be unique too, checked
against the planted body before the suite runs, which is `9f535c1`'s ambiguous anchor arriving from
the other side.

**AND ITS SEVENTEENTH AND EIGHTEENTH COMMITS ARE `9e0d84c` AND THE METRICS `./commands` ENTRY, TWO
ROWS AND THE ELEVENTH REASON WORD, AND THE CEILING IS 31.** The three packages have SIX rows left,
compliance 4, metrics 1 and quotas 1. The first of the two lands no row at all and is the piece the
two command rows waited on: `MetricsService.recomputeMonthlyRollup` and `src/rollup_runner.ts`, the
executor `src/rollup.ts` has described since it landed byte-identical with no caller. It is a
COMPOSITION of the two decisions of 2026-12-08 rather than a third one, and the split is forced
rather than chosen: the discovery read is cross-tenant, because a claim is opened FOR a tenant and
ISO-13's policy shows a claim one tenant's rows, so it goes through `runAsPlatform({ system })` with
`shared-plane:read` like the freshness check; the write is a claim per tenant, because a platform
session may read across tenants and never write to a tenant's row. One session per run, so a monthly
command costs one audit row a month, where `repo.each` would have opened a claim for every tenant in
the fleet whether or not it has a metric.

**THREE THINGS THOSE TWO MEASURED.** The frozen rollup statement is CORRECT PER TENANT with no byte
moved, which is why this row was cheap where the flush was not: `INSERT INTO monthly SELECT ... GROUP
BY tenant_id` under one claim has its SELECT filtered to one tenant, so the aggregate yields one group
and the `WITH CHECK` admits it, where the flush's frozen statement carried many tenants' rows in one
INSERT. **A guard's subject was one directory too narrow and rule 5 is what made it loud**:
`check-platform-sessions.mjs` read a package's `src/` alone, and sol is the only package here whose
provider lives inside it, so the first session a satellite provider opened was invisible to rules 3
and 5 at once and the run reported the new ledger row as a declaration nobody holds, which is a
message that sends a reader to DELETE the row. Its subject is `src/` plus `providers/` now, at 65
self-test cases. And **the eleventh reason word is `satellite-api`**, `kernel-api`'s mirror rather
than a third widening of that gloss, which is deliberate because the gloss is the one open question
the user reserved about this vocabulary: both frozen command bodies say `new MetricsService()`, the
landed service takes a seam record its provider wires, and three of the rows still owed call a service
a `reimplemented` row reshaped the same way. The hypothetical-owner-map measurement is **SEVEN** now
and the interesting half is what added nothing: the two command modules add no MFT-07 violation,
because a module entry is exempt from rules 1 to 4, while `rollup_runner.ts` adds one as another flat
module `.` owns and no `export *` names.

**AND ITS LAST ROW COMMIT IS `1e4b964`, THE TWO MIDDLEWARE ROWS, WHICH CLOSES METRICS AND QUOTAS AND
TAKES THE CEILING FROM 31 TO 29.** The sentence above it that read "SIX rows left" is spent: the four
that remain are all compliance's and all four are wave 10b. Both rows carry `satellite-api`, so that
word's corpus is four rows rather than two, and the two things worth not re-discovering are these.
**A PLANT SURVIVED and found the witness holding another layer's control**: the metrics middleware's
`guardedSafeIdentifier` was replaced with an absence check and every assertion stayed green, because
`emitBuiltIn` drops an unsafe id too, so "no counter was written" is true whichever layer dropped it.
The two controls differ in what they BUY, a warning against an audited `guard.tenant_identifier`
trip, and sol publishes that counter from no entry, so what the spec can assert is that the sink is
never even resolved. **And a reason word is MEASURED**: `doc-comment` on the quotas row was proved by
unfencing the frozen `@example` and watching api-extractor refuse it twice over the `{ amount: 1 }`
inside it, because a false reason in that ledger is a shape its own gate cannot catch.

**AND THE MEASUREMENT THAT CHANGED THE WAVE'S FIRST COMMIT IS SECTION A OF WAVE 9 ARRIVING WHERE ITS
SECTION G SAID IT WOULD.** The three minimal satellites of 2026-11-11 already answer **seven** of the
37, and until 2026-12-06 nothing anywhere recorded that: `CARRY-MANIFEST.md` reads `departs` for all
62 and its verdicts never move again by design, so a row that had moved read exactly like a row that
had not. The honest census of those seven, measured with `declaredNames` rather than by grepping text,
is that **four keep most of the frozen body** (`compliance/types.ts` 31 code lines of 32,
`quota/keys.ts` 150 of 167, `events/tenant_anonymized.ts` 9 of 10, `compliance_report_service.ts` 51
of 69) and **three are independent** (`metrics_service.ts` 24 of 125, `quota_service.ts` 177 of 455,
`metrics_validation.ts` absorbed into another module). All seven are `reimplemented` anyway, which is
the ledger's fourth verdict and neither other carry needed it: a `carried` or `rewritten` row records
what an APPLY TOOL did to a frozen body, and hand-typed pairs would make the gate's rule 1 "prove only
that a hand had been consistent with itself", which is `ai-carry-apply.mjs`'s own sentence about the
three rows it refused to put in its ledger.

**A FIRST-RUN WARNING THAT COST A DEFECT AND IS THE REASON THAT GATE HAS A CAMPAIGN.** Its rule 5 built
its corpus from `git ls-files`, so a name the ledger says was DROPPED could come back in an untracked
file and the gate printed that seven censuses had been held. Mutant 3 of
`_evidence/round-2026-12-06/kill-satellite-carry-mutants.mjs` SURVIVED and found it. The mutant was
written to tell a tree walk from a hard-coded list, which is wave 9's finding about
`check-tick-fanout-derived.mjs`, and it found a third reading underneath both: **the git index is not
the tree either.** The clause this paragraph carried about that gate's **rules 1 and 6 having no
subject** is half false since the first row landed, and the campaign is **thirteen** mutants now:
mutant 12 is rule 1's, a DOCBLOCK word changed in the one carried body, chosen because nothing else
here can see it, no spec reads a comment and `declaredNames` strips them; mutant 13 is rule 6's, an
invented pair equal on both sides, over which every other rule stays green. Read 12 beside null
mutant 8, which makes the same kind of edit to `metrics_service.ts` and must stay GREEN because that
row is `reimplemented` and has no frozen body to hold. That pair is what the two verdict words
actually mean.

**THE STATE OF THE BUILD, 2026-12-05. SOL'S WAVE 9 IS CLOSED AND THE EGRESS FLOOR IS THE WORK IT
DID.** Nothing is pushed and this repository has no remote. Read
`design/sol-build/WAVE-9-2026-12-05-the-egress-floor.md` first; it is the state of the build.
Fourteen commits from `a100db4` to `2dd23eb` close all sixteen invariants of `15-egress.md`,
`16-health-doctor.md` and `17-background.md`, plus five escapes, F38, F97, F99, F117 and a fifth no
document names, `SafeFetchError`'s `kind` default. **WHAT WAVE 9 WAS FOR, IN ONE LINE, AND IT IS THE
ONE THING TO CARRY INTO WAVE 10**: six of its sixteen invariants had their statement ALREADY
SATISFIED, by wave 2's carry or by a wave-3 invariant that needed the same thing for its own
reasons, under an acceptance line that was FALSE on the day it was written. So the gap was the
mechanism and not the behaviour, and writing the repair first produces a diff that changes nothing
and a guard nobody has watched fail. Three shipped defects were found anyway, all three in the
health surface: the doctor answered `ok` with zero totals when every check threw, `/readyz` reported
`read_replicas: pass` on a host with no replicas and said so in a comment, and the verdict line
printed a green `OK` beside an exit code of 1. **WHAT IS NEXT IS WAVE 10**, 62 `departs` rows over
seven packages plus WRM-01's deletion and the compliance consumer of WRM-05's reader; waves 11 and 12
cannot be done in this tree.

**CADENCE AT THE WAVE 9 CLOSE**, measured 2026-12-05 and run as ONE script after the last edit:
`lint`, `knip:deps`, `build:all` and `typecheck` clean over five packages, `gate -- sol` clean,
`npm run check` at **142 guards** with the one red by declared debt and exit 0, **36** awaited and 22
with no `--self-test` of their own, sol at its declared floor of five over **1250** tests with the
five printed by name, `npm run test:integration` at **18 of 18** against PostgreSQL 17.3,
`npm run test:satellites` at **11 + 14 + 37 + 3201**, the **32 goldens**, all **19** design gates,
`check-stubs-render.mjs` over 14 sol stubs and 12 AI ones, `check-mutant-campaigns.mjs` at **35 and
35**, `check-worktree-eol.mjs` over **2130** tracked files, and both carry gates against the frozen
monorepo at `e861abd`. `anchor-debt.json` holds **16** rows, `wave-edits.json` **125**, the anchor
floor is **35** and `CAMPAIGN_FLOOR` is **35**. The declared-gap list is **48**, of which 39 are
`guard`.

**AND THE ONE NON-ZERO EXIT IN THAT RUN IS `npm test`, WHICH IS CORRECT AND IS WHY A FLOOR IS READ
BY NAME AND NEVER BY EXIT CODE.** The suite exits 1 on every run because five of its failures are
deliberate, so a script reading that code as a verdict reports a clean wave as red and a deleted
guarantee tier as green, which is a probe this repository actually wrote in November. Wave 9 also
committed **thirteen campaigns** where wave 8 committed none, which was the explicit ask of wave 8's
section F, and two of them are findings rather than confirmations: a mutant SURVIVED and proved its
own gate inert, because the gate's real corpus was a list of files it never opened while the
self-test for that exact violation passed throughout.

**THE WAVE 8 PARAGRAPHS BELOW ARE KEPT FOR THEIR ARGUMENTS.** Read
`design/sol-build/WAVE-8-2026-12-04-the-audit-floor.md` second; it was the state of the build until
2026-12-05.
Nineteen commits from `c19ca27` to `5081cd3` land all eleven invariants of `13-audit-worm.md`, the
integration tier, six new guards and WRM-10's backfill, and the close on 2026-12-04 lands the record.
**WRM-01's DELETION half is not in this wave and is not deferred by it**: the user routed it to wave
10 on 2026-12-01, because the AI satellite's chain has since grown eight invariants sol's primitive
carries none of.

**WHAT WAVE 8 WAS FOR, IN ONE LINE, BECAUSE IT IS NOT WHAT THE DOCUMENT PREDICTED**: three pieces of
the audit floor were held in place by text no engine in this repository executed, and all three were
defects the package had SHIPPED. No renderer emitted the owner-scoped `INSERT` policy, so on a
default host row security refused every append to either chain table, `sol_audit_append`'s own
included. Neither published stub ever emitted `ENABLE ALWAYS`, so a `replica` session rewrote a
chained row with no trigger in the way. And `verify` answered `empty` over a chain it could not see
and `intact` over one chain of however many exist.

**CADENCE AT THE WAVE 8 CLOSE**, measured 2026-12-04 and run as ONE script after the last edit:
`lint`, `knip:deps`, `build:all` and `typecheck` clean over five packages, `gate -- sol` clean over
all five, `npm run check` at **130 guards** with the one red by declared debt and exit 0, **37**
awaited and 22 with no `--self-test` of their own, sol at its declared floor of five over **1117**
tests with the five printed by name, `npm run test:integration` at **12 of 12** against PostgreSQL
17.3, `npm run test:satellites` at **11 + 14 + 37 + 3201**, the **32 goldens**, all **19** design
gates, `check-stubs-render.mjs` over 14 sol stubs and 12 AI ones, `check-mutant-campaigns.mjs` at 22
and 22, `check-worktree-eol.mjs` over 2083 tracked files, and both carry gates against the frozen
monorepo at `e861abd`. `anchor-debt.json` is down to **16** rows, `wave-edits.json` carries **114**,
the anchor floor is **34** and `CAMPAIGN_FLOOR` is **22**.

**AND RUNNING THAT CADENCE AS ONE SCRIPT IS WHAT FOUND TWO REDS IN `HEAD`, which is the argument for
doing it that way.** `lint` was red on a line `5081cd3` wrote under a cadence line that says lint is
clean, because a cadence line is a claim about the tree at the moment the command ran and nothing
ties it to the commit it is written into. And `check-record-closing-round.mjs --self-test` had been
failing **29 of its 37 cases since wave 5's own close**, because its fixtures default to the real
`NO_CLOSING_ROUND` list and that close added a row naming a record the fixtures cannot see, while the
REAL run stayed green the whole time. **Nothing in the cadence runs a guard's own `--self-test`**, and
that is now measured twice in one wave, once in `scripts/` and once in a design gate.

**THIS PARAGRAPH WAS WAVE 8's VIEW OF WAVE 9 AND IS KEPT BECAUSE OF WHAT IT GOT RIGHT AND WRONG.**
It read: wave 9 is sixteen invariants over three documents, eight EGR, four HLT and four BGD, less
the byte ceiling of EGR-01 and EGR-02 that fell during the AI satellite's phase B; EGR-06 is the one
wave 8 kept running into, since a module that throws `booted` in a bare process is why no spec here
has ever run an ace command. The count and the layering were exact. **What it could not see is that
six of those sixteen were already satisfied**, which is the finding at the top of this file, and that
EGR-06 would close with ZERO exceptions, the `/commands` hatch deleted by the user's decision of
2026-12-04. Its last clause is still live and is now a decision rather than an obstacle: EGR-06
removed the module-level `booted` throw, so what stands between this repository and a spec that runs
an ace command is the HARNESS and no longer the modules, and three of wave 9's mutants answer to a
gate for exactly that reason. Wave 10 is 62 `departs` rows over
seven packages plus WRM-01's deletion and the compliance consumer of WRM-05's reader. Waves 11 and 12
cannot be done in this tree. Nothing should be pushed without the user's word.

**AND A RULE THE WAVE 5 CLOSE PAID FOR: A PLANTING GATE AND A TREE EDIT MUST NOT OVERLAP.**
`check-ai-mutants.mjs` plants and reverts mutants in `packages/ai` while it runs, so a `npm run check`
that overlaps an edit can come back red over a collision rather than a defect, which is exactly what
happened and cost a diagnosis. It is the sibling of the rule about never putting a campaign behind a
`timeout`, nothing PREVENTS it and nothing can, and the practice is to re-run a red from a gate that
was running during an edit before believing it.

**AND IT WAS PAID AGAIN ON 2026-12-06, WHICH IS WHAT CORRECTS THE SENTENCE ABOVE: SOMETHING DOES
DETECT IT, AND WHAT IT SAYS SENDS YOU TO THE WRONG PLACE.** Tracked files were edited while
`check-ai-mutants.mjs` ran in the background, and the run came back with one problem, **rule 8**, the
worktree not byte-identical after the run. So the overlap is detected rather than silent, and the
correction is in the other direction: the message reads "a plant here is a string operation over a
source already in memory and must never reach the disk, so something wrote where it had no business
writing", which blames the GATE'S OWN PLANTS and is the sentence you would act on. Nothing in it can
tell a leaked plant from an unrelated edit, because rule 8 compares two hashes and a hash has no
author. The tell is that the files you touched are not under `packages/ai`: re-run it with the tree
still, and in that re-run the gate printed **173 mutants over 95 patterns, 72 caught by a named
guard, 10 null arms silent and 3 patterns still owing one**, clean.

**EVERYTHING BELOW THIS LINE IS HISTORY KEPT FOR ITS ARGUMENTS, and the paragraphs about the AI rails
are the ones most worth reading and least worth trusting as counts.**

**SIX OF THE THIRTEEN RAILS ARE CLOSED OR ALL BUT CLOSED** was true on 2026-11-21 and is false now:
all FOURTEEN of Fase C's rails over thirteen documents are closed, D2 last, on 2026-11-26. The
authority was never this list anyway, and still is not: `packages/ai/mutant-coverage.debt.json` names
every pattern still owing a mutant and only shrinks, and `node scripts/check-ai-mutants.mjs` printed
173 mutants over 95 patterns with three still owing one on 2026-12-01. The table below is the
2026-11-21 reading:

| Rail | Document | State |
|---|---|---|
| D1 | `05-egress.md` | closed, all eight |
| D4 | `07-tools-hitl.md` | closed, all ten, plus D7's root |
| D5 | `08-cost-quota.md` | all but **Q3 (D5-I3)**, critical, blocked until wave 10 |
| D6 | `09-audit-chain.md` | closed, all eight |
| D7 | `10-compliance-erasure.md` | all but **D7-I1**, high |
| D9 | `15-async-idempotency.md` | closed, all eight, plus CTR-10 in sol |

**D2, D3, D8, D10, D11, D12 and D13 have not started.** D9 closing is what unblocks **L3 (D2, D3,
D10)** and with it **L4 (D7, D11, D12)**; **D8 is ready and needs no sol edit**; D13 stays blocked
behind Q3. Read `project_ai_d9_complete` first, then
`design/ai-rebuild/PLAN-2026-11-11-dag-parallel-execution.md` for the layering, remembering that the
plan's real width is four branches and not thirteen.

**FOUR SOL ROOTS WERE FOUND AND LANDED DURING FASE C, none of them in any plan**, which is the pattern
to expect from the remaining rails rather than a run of bad luck: MTR-01 to MTR-07 and the `/egress`
byte ceiling (the two the DAG plan named), then `shared-only` in `CACHE_READ_MODES` with a reader
(CTR-09, B3), then the write tier and shared-tier predicate (CTR-10, D9-I1). The plan said there were
two. Assume a rail may need a fifth.

**THREE THINGS ARE OPEN AND ARE THE USER'S DECISION, not debt to close in passing**: the
`ai.acknowledgeSinglePodIdempotency` hatch with its doctor check; that the AI purge now REFUSES on a
host without the `bentocache` peer; and that **B3 and the D9 rails have no round** (no lens has read
them), which is the same debt section F of the wave-4 record carries and is recorded the same way.

Five things landed after wave 4 and none of them is in the paragraphs below, which are kept
because what they measured is still the best argument in this file for how to work here:

1. **Three minimal satellites**, `metrics`, `quotas` and `compliance`, so five of the kernel's guards
   now judge every package rather than only sol.
2. **The AI satellite is CARRIED** (`a8c19bd` to `70cd53a`), 522 files with a carry gate of its own,
   477 `carried`, 38 `rewritten` and 7 `regenerated`. The subject turned out to be four surfaces where
   the plan modelled one, and the first of its six findings was sol's: the `/observability` entry could
   not be imported in a process with no app.
3. **The two sol roots the AI rebuild waited on** (`c90ced5` to `daf3c5e`): MTR-01 to MTR-07 in
   `/metering` and the byte ceiling of EGR-01 and EGR-02 in `/egress`. Ten of the AI's thirteen rails
   were behind those two edits.
4. **Wave 0 of the AI bundle is done to the extent it CAN be**, in `7e8bfcb` to `bc03576`. It opened
   by refuting its own first item, two more of its items refuted the document that specified them, and
   two cannot be done in this repository at all. See below.
5. **WAVE 1, THE MOVE, IS FINISHED** (`89a5144` to `c680201`), six commits rather than section 5's
   four: 165 files into nineteen modules, 154 renames, 452 re-pointed files, and
   `scripts/check-rename-only.mjs` PROVING that every change outside a rename sits inside a string
   literal or the reflow one forces. Its range is closed at `bc03576..d9fb2ca` and never grows.
   Read `project_ai_wave1_move_done` before touching a path: the sharpest thing it measured is that
   **a literal `packages/ai/src/x/` is AMBIGUOUS**, because sol has `src/isthmus/`, `src/exceptions/`
   and `src/sdk/` of its own, and a first scan charged 303 rows of the kernel's own frozen carry
   census to the AI move.

**CADENCE AT `3b1f4c2`, 2026-11-21**: `build:all` and `typecheck` clean, sol's suite at its declared
floor of five over **809** tests with the five printed by name, `npm run test:satellites` at
**11 + 14 + 37 + 2800**, `npm run check` at **86 guards** with one red by declared debt, `lint`,
`knip:deps`, `gate -- sol` and `gate -- ai`, **32 goldens**, all **19** design gates, and the three
commands that need the frozen corpus (**234** rows declare a later edit). Anchors **131 open, 18 of
them repaired in place, 52 closed, 63 by hand**; mutants **81 over 45 patterns, 30 caught by a named
guard, four null arms silent, ceiling 52**. The suite spans **336** spec files over ten tiers.

**THE ONE RED IS `check-docs-code.mjs` AND IT IS RED ON PURPOSE**, state `awaiting-subject`: no docs
fence imports `@adonisjs-lasagna/*`, so its contract-conformance rule checked nothing, and a broken
extractor reporting green is the shape this repository is named after. Do not repair it to make the
run quiet. Every other number above is one command away, and the commands are listed at the top of
this file.

**ALL TEN OF D4 ARE LANDED, and so is D7's root.** The four that were held by your hand-back decision
are done, in ten commits of 2026-11-15 from `dc8f26f` to `a32770b`, each rail in the two commits the
`closedBy` rule forces. Read `project_ai_d4_rail_complete` first. The order was the fix order's and
not a preference: **D7-I5** (the purge is a total run over a declared store table, the root the
principal column sits on), then **T10**, **T1**, **T9** and **T7**.

**THE LENS YOU ASKED FOR BROKE T10, AND THAT IS THE SINGLE MOST USEFUL THING IN THE PASS.** Section
8's decision 4 recommended a third opinion on T10 before it landed, being the one invariant in the
rail no adversarial pass had read. You took it, and its first finding rewrote the invariant: T10 as
written COMPLETED the round on a settled replay, and that silently swallows a DELIBERATE REPEAT. The
model re-proposes identical arguments, so the binding and therefore the token are the same value,
`verifyToolConfirmation` consults no ledger so the token verifies for its whole 300 seconds, and the
round hands the model the FIRST attempt's receipt as this round's answer: the human is never asked,
the second effect never happens, and a success that did not occur is reported. That is the swallowing
`MintedConfirmation.effectKey`'s own docblock says the MAC keying exists to prevent, one layer up, and
it was true of the package-authored variant too. **The settled arm RE-CHALLENGES now**, with what the
first attempt recorded in front of the human. The report was written outside the repository and was
moved in on 2026-11-18, with its briefing and its baseline log, to
`design/ai-rebuild/rounds/t10-2026-11-15/REPORT.md`: seven findings, three blocking, seven arguments
retracted. **No gate resolves that citation**, because `check-crossrefs.mjs` is scoped to
`design/sol-build` by construction and says so in its own rule 2, so what the move buys is a file
that cannot vanish and not a reference anybody checks.

**AND IT FOUND A HOLE WHILE TRYING TO BREAK T10 RATHER THAN BY LOOKING FOR IT.** The replay refusal
was thrown from `run`, so a round proposing two actions could run the first and die refusing the
second, half-applied, which is precisely what `tool_loop.ts`'s whole-round scan exists to prevent and
documents. The decision moved into the plan phase behind a READ, `AiActionLedger.peek`, so the scan
stays free of effects. The lens reported that as an argument FOR T10.

**THE HAND-BACK IS IMPLEMENTED AND T7'S STATEMENT IS REVERSED IN PLACE.** It never added retention:
the `result` column always stored unredacted handler output and the docblock denying it was false from
the day it was written. What the hand-back supplies is the READER, which turned a false-and-harmless
docblock into a false-and-load-bearing one. So `ai_action_ledger` carries `principal_hash NOT NULL`
and `hash_version`, `claim` requires the hash so a row that cannot be erased cannot be written,
`AI_PURGE_STORES.action_ledger.run.user` reaches it, and `tenant:ai:actions:sweep` is the production
caller `sweepExpired` never had. **NO ANCHOR CLOSED FOR T7 and that is not an omission**:
`tool_executor.ts:346` and `:351` are unchanged, because the repair makes the claim they sit under
true instead of moving them. It is this file's floor-in-both-directions met from the direction nobody
had hit, a repair that leaves its line quiet, and only the rows' reasons record it.

**FOUR DEFECTS FOUND IN PASSING, none of them the rail's.** Every ace command this package publishes
failed to load: `filePath` is resolved against `src/boot/` and all six rows carried a bare filename
while the modules live two directories away, so each resolved to a file that does not exist. Nothing
could notice, because the manifest is hand-maintained data no spec opened. The other three are
instruments and are in the commit messages: a guard parser of mine that read a comment and reported OK
over the exact defect it exists to catch, a fatal-arm message chosen by a ternary that lied about a
settled row, and an oracle of mine that the shipped shape of its own defect walked straight past.

**WHAT D4 MEASURED ABOUT THE INSTRUMENTS, which is most of what it is worth reading for.** Four
findings, none of them about tools:

1. **TWO GUARDS PINNED A SPELLING RATHER THAN A RULE.** `check-ai-invariant-7.mjs` rule 3 required the
   literal `if (!toolsConfig) return []`, and went RED over a refactor while the invariant it names
   stayed true. It holds where the tools come from now, which is strictly stronger. And
   `check-ai-invariant-18.mjs` rule 2 COUNTED `slice(0, MAX_TOOL_DEFS)` sites without locating them,
   so the plant reproducing the shipped defect kept the count at one and left the gate green while
   the parity spec went red. **A counter is not a locator.**
2. **TWO WITNESSES WERE RED OR GREEN FOR THE WRONG REASON.** D4-I2's first mutant went red by
   CRASHING rather than by assertion, because it reproduced the shipped predicate without the
   `typeof tool !== 'object'` guard the shipped one had; believing that red would have committed a
   mutant that tests nothing. D4-I6's end-to-end witness was INERT, asserting that a row landed on a
   fake that accepts any length, and the plant left it green.
3. **RULE 6 OF THE MUTANT CORPUS REFUSED THREE LEGITIMATE MUTANTS IN ONE RAIL.** A mutant's location
   must be a file the anchor census names: twice a repair extracted a control into a file the census
   can never name, and once the defect's second site was never filed by the round. Each absence is
   recorded with the plant made and watched anyway.
4. **THE CLOSED COUNT IS A FLOOR TWICE OVER.** It cannot see a repair that leaves its line alone
   (`tool_input.ts:71`, `tool_executor.ts:232`, `:332`), and it can be MOVED by a repair that leaves
   its defect alone (`:346` and `:351`, which D4-I5 re-anchored and left open because they are
   D4-I7's). Only the rows' reasons tell those apart and they are read, not checked.

**AND THE FLOOR STILL FLICKERS, which corrects the paragraph further down this file.** Measured at
`99535c4` over twelve runs with no sol file touched by any of D4's commits: **eleven gave five
failures and one gave six**, and the sixth name was `the entered scope's horizon is no later than the
session's expiry`, the same test as before. `f19aa7f` reduced the rate from three-in-twelve to about
one-in-twelve; it did not eliminate it. Read "THE FLOOR NO LONGER FLICKERS" below as the measurement
of 2026-11-08 and not as today's behaviour.

**THE FIRST RAIL OF FASE C IS LANDED: D1-I1, the wire bound, in `1616dcf` and `18d6539`.** It is the
invariant ten of the thirteen rails hang from, so it was the right one to open with. Read
`project_ai_d1i1_wire_bound_done` before the next rail, because three of the things it measured are
about the instruments rather than about D1: the carry gate's rule 6 reported TRUE pairs as inventions
for any row a later node declares, a declaration row now pins its own `landedCommit` because one name
cannot serve declarations made at different times, and **the bundle's rule that a rail writes its
pattern's mutant IN the repairing commit is unachievable as written**, because `closedBy` names a
commit and a commit cannot name itself. The anchor work list read 176 open and 7 closed at that
commit, and the mutant ceiling fell from 95 to 94 for the first time; both numbers are that rail's and
the headline at the top of this file carries today's. Two stale numbers were found in passing
and neither was this rail's: `wave0-census.json` had been stale since wave 1 moved six files it
anchors by path, and the mutants register row said 39 self-test cases over a suite of 47.

**READ `design/ai-rebuild/PLAN-2026-11-11-dag-parallel-execution.md` BEFORE PLANNING AI WORK, AND KNOW
WHAT IT LEAVES OUT.** It layers the thirteen rails into four and measures that four concurrent branches
is the ceiling the dependencies allow rather than thirteen. What it does not mention is that the bundle
puts TWO waves before every rail, and **both have now landed**: wave 0, the measurement wave, and
wave 1, the move, which restructured all 165 AI source files into nineteen modules and which
`02-module-map.md` opens by arguing must come first. The user's decision of 2026-11-11 was the order
**wave 0, then wave 1, then the rails**, so what the plan describes is now the next thing to do rather
than the third. What it still leaves out is that **the move could not make section 3's boundary rules
true**: a rename relabels nodes and cannot delete an edge, so five of the nine are false of this tree
and live in `src/module_graph.ts`'s `TARGET_RULES` as eight rows, each naming the rail that closes it.
A rail deletes its row in the commit that repairs it, which is the same ordering the mutant corpus
already has.

**THE MUTANT CORPUS CANNOT BE FULLY BUILT BEFORE THE REBUILD, which is the sharpest thing wave 0
measured and it contradicts its own section 7 item 3.** That item asks for the whole corpus in wave 0
"before any rebuild code moves", and two of the protocol's five rules make that impossible for an open
defect: rule 1 wants an anchor that matches the real file today and rule 3 wants the edit to change
the file, so at a site that still HOLDS the defect an edit is either the same code spelled differently,
which is a null mutant wearing a mutant's name, or a guess at the repair, which matches nothing. **179
of the 183 locations are open**, so the honest corpus today is FOUR mutants over two patterns, on the
four sites the anchor census found closed. The other 95 patterns are a ceiling in
`packages/ai/mutant-coverage.debt.json` that only shrinks, under the rule that **a rail writes its
pattern's mutant IN the commit that repairs the pattern**, which is the ordering wave 1 already states
for itself. One mutant has a real guard rather than a ticket, and it was verified by PLANTING rather
than by reading, which is what section 8's honesty bound asks for and what no claim in that bundle had
yet received.

**THE NUMBERS IN THAT PARAGRAPH ARE WAVE 0's AND THE ARGUMENT IS WHAT SURVIVES, AND THE NUMBERS IN
THIS ONE ARE `3b1f4c2`'s, WHICH A READER SCANNING FOR THE CEILING KEPT TAKING AS TODAY'S.** The
ceiling is not 52 and has not been for weeks: `node scripts/check-ai-mutants.mjs` is the authority and
the reading this file already carries higher up, from 2026-12-01, is **173 mutants over 95 patterns
with three still owing one**. Re-run it rather than reading either number here, and give it room,
because it plants all 173 in `packages/ai` and takes longer than any other gate in the repository.
What follows is the measurement at `3b1f4c2` and it is kept for the argument it makes, not for its
figures: the corpus was **81 mutants over 45 patterns**, 30 of them caught by a named guard, with
**52 patterns still owing one** and four null arms held silent. So the ceiling has fallen from 95 to
52 and then to 3 exactly as the rule predicts, one rail at a time, and the paragraph's claim is confirmed rather
than dated: every one of those 43 patterns got its mutant from the rail that repaired it, in the
commit after the repair, because **`closedBy` names a commit and a commit cannot name itself**, which
is the one thing the rule as written cannot ask for, measured by D1-I1 and true of every rail since.

**WAVE 0'S FIRST ITEM SAID `done` IN THREE DOCUMENTS AND WAS NOT, which is the finding to carry out of
`7e8bfcb`.** The 183 confirmed locations are vendored in `design/ai-rebuild/round1-locations.json` and
`build-coverage.mjs` holds every one of them against an invariant that claims it. Nothing held whether a
row still named the code it was measured on, and **60 of the 183 did not**, four of the five criticals
among them, because the carry rewrote 38 files, `ai-wave-edits.json` declares 31 later edits and the
metering re-point touched 16 AI sites. They are anchored by CODE TEXT now, born once from the frozen
tree by `design/ai-rebuild/build-location-anchors.mjs` and held on every run by
`scripts/check-ai-location-anchors.mjs`. **The work list reads 179 open and 4 closed**, and the four
were closed by the sol roots above rather than by any rail. The reason this had to land before the
mutant corpus is worth the sentence: exactly-once anchoring only fires against an anchor somebody
wrote, and an anchor taken from today's line at a drifted location is a unique match on the wrong
construct, which is correct by construction and wrong in fact.

**WAVE 4 IS FINISHED AND THE ROUND-AND-RECORD LOOP IS CLOSED, BY THE USER'S DECISION OF 2026-11-07.**
HEAD was `7568ccf` when this paragraph was written, nothing is pushed and this repository has no
remote. Read
`design/sol-build/WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md` FIRST: it is the state
of the build. Four behaviour-only rounds were sat on four consecutive days and all four came back
dirty, twice finding that the previous repair pass had created defects of the class it was closing.
The fourth raised 29 lens items deduplicating to **19 roots, 6 blocking**, with 49 retractions; all
nineteen are closed in `7568ccf` together with the record and the three invariant bodies the pass of
2026-11-06 had moved (ISO-06's fail posture, SCP-01's mechanism, SCP-04's compare). The user then
ended the loop in these words: "arreglamos todas y nos movemos, no mas rondas".

**THE DEBT THAT DECISION CREATES IS IN THE RECORD'S SECTION F, and it is the first thing to read after
the headline.** This pass has no round of its own, so its nineteen repairs rest on a witness each,
watched failing against a plant, and not on a lens having read them. Root 15 is a RECORD
(`lateUnverifiedRelations()`) rather than a refusal, for the same reason.

**TWO OF SECTION F'S ITEMS ARE CLOSED AS OF 2026-11-08 AND THE SECTION SAYS SO IN PLACE.** The
`ready` window is shut: `isolation/unpublished/isolation_verification_gate.ts` is armed in provider
`start`, the last phase before the listen, opened when ISO-06's choke returns, closed by any boot
refusal BEFORE the socket shuts, and awaited at the head of every driver's `connect`. The price is
that the first tenant connection of a cold process can wait for four serial round trips rather than
read an unverified relation. **An UNARMED gate is OPEN and that is declared rather than hidden**: a
process with no provider is unprotected and has no window either, and a driver a host writes in its
own package is reached by no rule here. Rules 10 to 12 of `check-rls-probe-choke.mjs` hold the four
call sites, and root 14's diagnostic moved to a module that imports NOTHING,
`isolation/unpublished/orphaned_schema_report.ts`, which is what finally made it testable: the reason
it had no witness was never a missing harness but that `jobs/uninstall_tenant.ts` imports
`@adonisjs/core/services/logger` in its module body and cannot be imported in a process that has not
booted an app, which is EGR-06's subject in wave 9. **This pass has no round either, by the same
decision**, and its sixteen repairs rest on sixteen mutants each killed by a named oracle, one of them
by the gate alone.

**CADENCE AFTER THE SECTION F PASS OF 2026-11-08** (superseded by the cadence at `7e8bfcb` in the
headline above; the numbers here are that date's and are kept for the paragraph that follows them):
typecheck and `build:all` clean, the suite at its
declared floor of five over **651** tests, `npm run check` at **26 guards** with the one red by
declared debt, lint, `knip:deps`, `gate -- sol`, **16 campaigns**, the 19 goldens and all 18 design
gates. `check-carried-diff.mjs` was also run with `--corpus C:\multitenancy-package`, so its rule 4
git root and its rule 5 ran against the frozen repository rather than printing `NOT RUN`. **The five floor
failures are printed BY NAME on every run now**, which is new: `summariseUnitRun` reads japa's
`failedTestsTitles` from the runner's `.finally`, past the reporter that crashes, so a sixth name is a
finding rather than a shrug. Count runs with `grep "sol test harness"` and read names with
`grep "sol failing test"`; the other emitters say `sol harness note:` so the tally marker is unique.

**THE FLOOR NO LONGER FLICKERS AND THE REASON IS WORTH THE PARAGRAPH.** This file and the record of
2026-11-06 both said a second, unidentified flake reproduced at `f74a0ad` once in four runs. There
was only ever ONE: the `horizonMs: 1` case that `f19aa7f` had already fixed. Measured by checking
`f74a0ad` out, applying only the two instrument files, and running the full suite twelve times: three
runs gave six failures, nine gave five, and the sixth name was the same test every time with no other
title ever appearing. The claim of a second flake rested on a measurement taken on a tree that still
contained the first, which could not tell them apart.

**WHAT IS NEXT: the seven AI rails that have not started, and sol's own waves 5 to 12 of
`20-execution.md`.** The headline at the top of this file carries which rails are closed and which are
not; this paragraph carries the LAYERING, which has not changed. The rails are capped L1
D1/D4/D5/D6, L2 D8/D9/D13, L3 D2/D3/D10, L4 D7/D11/D12, at a real width of four branches, with D7
outside the parallel because it is the only ordering whose error does not undo. L1 and L2 are done
apart from Q3 and D8, so **the next thing to open is D8, which needs no sol edit, or L3 now that D9
has unblocked it**. This paragraph said for eleven days that the AI
satellite carry "has not started" and that "`packages/` holds only `sol/`", and both halves were false
from `4904248` onward; it is the second place in this file that a finished piece of work outlived its
own description, which is why the opening section now carries that as its subject. Two of wave 0's ten
items cannot be closed in this repository at all and say so where they are listed: the recorded-versus-
real spend gap needs the provider account, and sealing the red team's five control seeds needs a second
person who will not run the round. Nothing should be pushed without the user's word.

**The four rounds themselves are history now, and the paragraphs below are kept because what they
measured is still the best argument in this file for how to work here.**

**WAVE 4'S CODE IS ALL LANDED AND ITS ROUND HAS NOW BEEN SAT, AND THE ROUND IS THE THING TO READ.**
`design/sol-build/WAVE-4-2026-11-04-the-close-and-the-round.md` records ISO-16, ISO-17, ABI-05 and
ABI-03, and carries the one behaviour-only round the deadline allows, taken over waves 3 and 4
together by four lenses in four worktrees with one lens given a side. It raised 27 findings, 20 of
them blocking, and all twenty were fixed in nine commits of 2026-11-05 from `783abe0` to `044cf63`.

**THE CONSOLIDATED ROUND OVER THOSE NINE IS NOW SAT, AND IT CAME BACK DIRTY: 20 FINDINGS, 13
BLOCKING.** `design/sol-build/_evidence/round-2026-11-05/panel/` holds the briefing and the four lens
reports verbatim. **All twenty of ITS findings are now repaired too**, in nine commits of 2026-11-06
from `8bbeaaa` to `dff4ef1`, none pushed. The cadence numbers that used to sit here, 610 tests and 25
guards, are superseded: the headline paragraph carries the current ones.
`git log --oneline 1d4e5f1..HEAD` carries the commit-by-commit map, and each message records what it
changed, what it measured and what it got wrong first.

**What that round found is the reason to distrust a repair pass that has not been read.** Five of the
twenty were defects the repair of 2026-11-05 CREATED, two of the twenty repairs had not taken, and
three measurements came back worse than the round stated: finding 7's information is not on the
builder at all, so no change of property could have fixed it; the derived connection ceiling was
unreachable by ALGEBRA rather than rarely; and the model-registry snapshot affects every host model
rather than lazily imported ones, because `app.start()` always calls `warmUp()` after `app.boot()`.

**AND THE PASS OF 2026-11-06 GOT FIVE OF ITS OWN FIXES OR WITNESSES WRONG, each caught by a plant or
by an existing guard and none by reading.** One recreated finding 20's class, a repair creating the
defect it repairs. One witness committed finding 17's exact defect inside the commit repairing it.
The cast-count scan caught a third. If you take one habit from this file, take that one: plant it,
and when a plant SURVIVES suspect the witness before the fix.

**THE RECORD THAT PARAGRAPH SAID WAS OWED HAS LANDED, in `7568ccf`, with the round of 2026-11-07 that
licensed it.** What the paragraph described is the loop itself: the round covers the commits it was
given and never the ones that repair its findings, so each repair owes a round, by design and without
end. It ran four times before the user stopped it. The structural point survives the decision and is
the reason section F of the record exists: a repair pass nobody has read is exactly as trustworthy as
the witnesses it carries, and no more.

**THE NINTH COMMIT IS THE SATELLITE BOUNDARY and it answers a question the user asked rather than a
finding.** The old core carried functionality that belongs in satellites, and `departs` is the fourth
carry verdict for exactly that: 62 rows across seven packages. What `044cf63` closes is the residue,
measured at two code instances and twelve prose mentions, plus one published type pair with no reader
anywhere. `PlanDefinition` and `PlansConfig` are DELETED from `/types`, because `plans.storage`
offered a `'auto'` mode documented as a boot probe for a `tenant_plans` table that departs to the
quotas satellite with its probe, so a host could set it, typecheck clean, boot clean and get nothing.
`registerSecretColumn` is ISO-05's registration shape applied to secrets, so a satellite declares its
own encrypted column instead of sol carrying a list of another package's tables, and
`check-departed-relations.mjs` derives the departed set from `CARRY-MANIFEST.md` rather than listing
it. **Its blind spot is in the ledger and not hidden**: billing and SSO left before the carry was
taken, so no manifest row names them and `tenant_sso_configs` is a literal that gate cannot see.

**THE REPAIR PASS OWES ITS RECORD AND THE RECORD CANNOT LAND WITHOUT THE ROUND**, which is worth
knowing before anybody tries to write one. `check-record-closing-round.mjs` requires every record in
the bundle to declare a behaviour-only round with a date, what its lenses were forbidden, a finding
count and a verdict per numbered item, and its only exemption is the historical one for
`AUDIT-2026-09-14.md`. So a record written with its round unsat is either red or a fabrication the
gate cannot detect, which is exactly what that gate's own docblock says about itself. The record and
the round are one artefact here and land together, which is what they did on 2026-11-07: the record
cites the round of that date, with its 19 numbered items and a verdict on each, and declares in
section F that the pass CLOSING those items has no round of its own. **If you write a record here,
that is the shape to copy**: name the round you actually sat, and declare what no round has read.
Four of the verbs in `PROVENANCE_DATE` are the only ones that open a provenance sentence the gate can
see, and the record's name has to sit in a backtick span within 400 characters of the date; "Widened"
is not one of those verbs, which cost a run.

**FOUR BLOCKERS THE ROUND DID NOT FIND turned up while the twenty were being fixed**, and three are
finding 1's own class, which is the reason to assume that class is not exhausted. The default
migration plan did not run: its order put the shared plane's policies before the functions they name
and before the two chain tables they are applied to, and its own spec asserted that dependency in the
wrong direction. Both chain tables were in no plan at all while that migration rendered policies for
them. And two default-plan stubs granted to an invented `app_runtime` role, which PostgreSQL refuses
at `42704`, so `migration:run` failed on every host that had not happened to use that name. The
fourth was created BY the repair: finding 8's compare reached `useTransaction`, which is the spelling
`withTenantRls`'s published docblock recommends, so sol's own advice started returning a 500 where it
had previously worked by accident because the control never ran there.

**AND THREE PROBES WRITTEN BY THAT PASS REPORTED GREEN OVER REAL HOLES**, each from a different
mistake, so treat the instruments in those commits as suspect and not only the code. A probe read the
suite's exit code as a kill signal, and the suite exits 1 on every run because its floor is five
deliberate failures. A plant anchored on a string that appears twice in its own function and changed
the wrong one. A plant removed half a mechanism, leaving a cast that still produced the right type,
which is how that cast was found to be unnecessary and to be standing in front of a check the
compiler was willing to make. Wave 3 still owes a narrative record of its own.

**ISO-01 IS WAVE 4'S FIRST COMMIT**, which `06-isolation.md` section 4 puts before
everything else in the wave without exception, because ISO-02's `forTenant` needs to know the tenant
column and which models are exempt. Every model declares `static plane` as a VALUE and a shared-plane
model declares `static scope` beside it, with **no default anywhere**: `planeOf` is total over the
three planes and `undefined`, and its fourth arm throws naming the model, which is where the old
core's `declared ?? 'tenant'` went. **The compiler guards only at `registerModel`**, because
`abstract static` is not a spelling TypeScript has, so the invariant has three controls and none of
them closes it alone: the constraint at the choke, `check-model-declarations.mjs` for the model nobody
registered, and the refusal at the first query for the two spellings that compile while reading
`undefined`. **Three things diverge from what the design predicted and each is in a docblock**: the
constraint cannot name `LucidModel`, because no `BaseModel` subclass is assignable to it under
`exactOptionalPropertyTypes` (the invariant's own probe compiled the constraint without that half); a
mixin cannot take an abstract construct signature, TS2797; and the compile failure is always at the
registration line rather than at the class. `SCOPE_AXES` and `PlatformRead` publish from `/types`
without an ABI row having predicted them, and `IsolationKind` is gone rather than deprecated while
`src/types/isolation_kind.ts` keeps its name, since rule 3 of `check-carried-diff.mjs` refuses a
deleted landing destination. **ISO-01 also closed a hole in that gate**: a declaration home that is
not a landing row was judged against the working tree, so renaming a vocabulary the carry moved
reported the tree's state as a fact about the carry.

**THE POOL ITEM IS THE LAST TWO COMMITS OF WAVE 3, the ninth and tenth**, and
they close that wave: F85 to F89, the five ledger rows `00-foundation.md` section 3 carries
as the debt `ConnectionLru` and the pool around it rode into sol on the baseline row, and the derived
connection ceiling that `AUDIT-2026-09-14.md`'s section K calls the one item in it that becomes an
incident. **The in-flight check is a five-member vocabulary now and `unreadable` DECLINES a release**,
so "I could not read the pool" stops meaning "nobody is using it", and what pins the accessor is the
TYPECHECK rather than a spec, because the reader walks Lucid's own `node.connection.pool` instead of
three levels into knex through an `any`. **The ceiling is the PROCESS's**, in
`process_connection_budget.ts`, which every pool joins in its constructor rather than by being passed
one, because the replica pool was written without a ceiling at all; eviction reclaims against whichever
threshold binds, so a ceiling below the cap is now coherent rather than unenforced. **F87's lease is
taken by `bindTenantScope` and not by `connect()` as its row's wording says**, and that divergence is a
lens on this very change rather than a prediction: `request.tenant()` mints a scope that no door
unwinds, so a lease taken at the connection would have outlived its request by the whole SCP-01 horizon
on a host whose route group carries no guard middleware. **The ceiling's three postures are the user's
decisions of 2026-11-01** and each is written where a reader meets it: a read that fails warns and
leaves the configured ceiling alone, a configuration that cannot fit refuses the boot naming every
number in the sum, and the configured field stays and can only tighten the derived share.
`isolation.deploymentNodes` has no default on purpose, because one is a good value and a terrible
default. Two published names in all, both in `/types`.

**THE FIRST OF THOSE THREE POSTURES CHANGED ON 2026-11-05 and the sentence above is the 1-nov
decision rather than the current behaviour.** A read that fails still warns and still does not block
the boot, which is the half the decision was about, and it no longer leaves the process with no bound
for ever: findings 13 and 14 of the round measured that on a host which set `deploymentNodes`, and
therefore never hand-computed a ceiling, an unreadable server meant NO absolute bound for the life of
the process, on exactly the host the derivation exists for, because the read was awaited once and
nothing looked again. The derivation is now armed when the read fails and retried from the path that
proves the database is back, a tenant connection, throttled and disarmed by the first success; a
retry that finds a configuration which cannot fit WARNS and installs the bound rather than throwing,
because post-boot a throw refuses nothing and the fire-and-forget caller would swallow it. **And the
ceiling is counted in two units on purpose**, by the user's decision of the same day: `pool.max` for
the refusal, because a registered connection is a knex pool and the appetite was being compared in
registrations against a share counted in server sockets, and `pool.min` for the runtime ceiling,
because `openConnectionCount()` counts registrations. The two numbers were also read from
`centralConnectionName` while the pool they bound is cloned from `templateConnectionName`, which on a
split-cluster host is a different server.

**SCP-05 is the seventh and eighth commits of wave 3**, and its first half is the commit
that gives "who read across tenants, under what authority, and until when" one answer instead of four.
`tenancy.runAsPlatform(source, { grants, reason, horizonMs }, fn)` is the only way to obtain a
platform session: sol asks the host who is acting through `platform.resolveOperator`, asks
`platform.authorize` whether they may, carries the INTERSECTION of what was asked and what was
returned, writes a ledger row before `fn`'s first statement, and closes it however `fn` settles. The
central-plane migration, the revoke command, the roster command, `PLATFORM_AUDIT_OUTCOMES` and
`check-platform-sessions.mjs` land with it. **SCP-05 lands in TWO commits and this is the first**: the
session EXISTS here, and `enterTenant`, `ActiveTenantScope`'s `actor` member, the adapter's
per-statement session check, the `seal.tenant_context` widening and `tenant_exec`'s system session are
the second, which is where `actor` lands with the code that reads it rather than a wave early.

**The two platform MINTS LANDED on 2026-11-03 in `036983a`, and this paragraph said they were absent
for a day after they arrived.** `session.readTransaction` is at `src/scope/platform_session.ts:360`
and `session.unattributedTransaction` at `:374`, and `/types` publishes both on the interface. They
were wave 4's ISO-13 item, which is why four documents place them outside wave 3, and the sentence
below is what one lens of the round of 2026-11-04 built an argument on before having to retract it,
which is the measured cost of a stale line in the file every session reads first. What was true when
it was written and is false now: the two RECORDED LIMIT tests in `scoped_transaction.spec.ts` were
green while nothing in the engine read a session. Check the tree before trusting either half.

Five things about it diverge from what a document predicted, and each is named where a reader meets it
rather than in a record. **`/types` publishes `PlatformSession` as an INTERFACE** while the class with
the private constructor sits in `src/scope/`, which is the same arrangement `ActiveTenantScope`
already has and is stronger rather than weaker, since outside the package the name resolves to nothing
constructible. **`runAsPlatform` and `operatorRequestOf` are DECLARED in `tenancy.ts` and delegate**,
because ABI-08 found the bare re-export on this commit's first run: `.` owns `src` and MFT-07's rule 1
is non-recursive, so a re-export from `src/scope/` is a side door, and the alternative was publishing
the mint. **The session horizon is `platform.sessionHorizonMs`** and not the `scope` block field
SCP-01's docblock predicted. **`/audit` publishes two vocabularies past `03-abi.md`'s table**, the
refusals and the close causes, because the payload record cannot be written without them; the one name
with no outside reader, `platformAuditAction`, went to `unpublished/` instead. And **the scan's rule 5
asks whether a row does WORK and not whether its file exists**, which the gate's own first run over the
real package refuted: two of its five relation rows name modules wave 2 carried, whose
relation-naming code is wave 4's.

**The largest thing SCP-05 does not close is written in the mint's own docblock**: the ledger's open
function runs for any caller holding the runtime role, and nothing inside it can tell sol's mint from
any other code in the same process. The roster buys two things and measurably nothing against reading
tenant data, and the premise that once ranked this first is itself wrong, which
`DECISION-2026-09-18-mint-and-read.md` measured.

**SCP-04's code is the sixth commit of wave 3**, executing the decision below it.
`scope.transaction(fn)` is now the only way to open a transaction against the tenant plane or the
backoffice plane, the adapter's `options.client` branch compares the client's brand and connection
against the active scope instead of returning before any seal runs, and `check-no-raw-transaction.mjs`
holds both subjects against `packages/sol/raw-transaction.debt.json`. Three things about it are worth
knowing before touching that code. **The mint is a METHOD on the scope and that cost the clone
property**: `ActiveTenantScope` no longer survives `structuredClone`, taken on the measurement that
nothing in `packages/sol` clones it, and named in the interface's own docblock on the footing LIF-02's
three divergences have. **The plane a ledger row claims is a WORD and not a derivation**, except
`seam`, whose file the gate requires to sit under `src/isolation/`; ISO-10 replaces the trust in wave
4. And **the mint's literal is annotated before the one cast now**, which closes the hole SCP-01's
record named: a required field added to the interface used to leave this package typechecking clean,
because an assertion does not check the shape it asserts, and mutant N of the campaign is that going
red. One half of the guard still has no witness and the invariant says so: the compile failure at
`forTenant` is ISO-02's, in wave 4.

`design/sol-build/DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md` is the record below it, and
it is a design record rather than the state of the build: wave 3's four code commits before it wrote
none. It lands before SCP-04's code and
answers the three questions that blocked it, all three by the user. **An anchor now has to name a place
this repository admits**, which is `23-invariant-anchors.md`'s new ANC-08 and rule 6 of
`check-anchors.mjs`: twenty of the eighty-three anchors did not, eleven naming a `packages/sol/scripts/`
that no register row and no gate reaches and nine naming a tests directory the layout guard refuses, and
all twenty read as ordinary declared debt before the rule existed. Nineteen were re-pointed and the
twentieth, CFG-05's mutant corpus, did not move, because `19-verification.md` owns that directory and
the taxonomy was what had to admit it. **SCP-04's scan gains `db.connection(` as a second subject**,
answering `06-isolation.md` section 7's decision 9, with the price measured first and taken: 35 call
sites against 3 for `.transaction(`, so the ledger is nearly all declaration and what it buys is that a
NEW raw site is red. **ABI-03's allowlist is partitioned and takes `TransactionClientContract`**,
answering decision 6, measured on the fact that ten of the nineteen goldens already name a Lucid type
with no array holding them; demand 57 is promoted and the split is now 38 closed, 26 partial. Its
closing round raised 8 findings, four blocking, and the fourth is in a gate rather than in this change:
**a moved invariant body that cited any record, however old, needed nothing but a hash rewrite**, which
is the class `invariant-bodies.hash.json` exists to close surviving inside it, so a ledger row now
carries the provenance date it accounted for and VRF-06 records the correction.

`design/sol-build/WAVE-2-2026-10-31-the-carry.md` is the record below it and **it is the state of the build:
read it first**. The kernel is carried: 280 landing rows, 279 files from the package frozen at `e861abd`,
the seventeen barrels, the nineteen entries and **the nineteen goldens, which are now the specification
every later wave diffs against**. The rows the carry measured are **186 `carried` and 94 `rewritten`**,
where the decision of 2026-09-29 predicted 231 and 49, and 31 of the 41 it re-verdicted were a doc comment
api-extractor refuses. The carry itself measured 190 and 90, and nine rows moved on 2026-10-31 when the
thirty lint errors were repaired: four from `carried`, and the vocabulary gained an **eighteenth word,
`abi-rigor`**. Rule 5's mechanical set fell from 42 rows to 39 in the same pass, which is a real loss of
machine judgement over three bodies and is why that count is in two docblocks. Its closing round raised **20 findings, eight blocking**, and the first is not
wave 2's at all: **every guard in this repository was a silent no-op on Node 24.0 and 24.1**, because 33
of them test `import.meta.main`, which begins to exist in 24.2.0, while `engines.node` admitted `>=24.0.0`.
That is now `>=24.2.0` with `engine-strict=true`, a `.nvmrc` and a refusal with exit 2 in each script, so
**if a gate here prints nothing and exits 0, check your Node version first**. Three more of the eight say
the same thing from three sides: nothing in the repository reads `carry-ledger.json`, so a carried
security guard was rewritten with every gate green, a re-verdict with a false reason shipped a change to a
MAC comparison with every gate green, and deleting a carried file is green too. **Those three are closed
by `scripts/check-carried-diff.mjs`**, which three committed documents described in the present tense
before it existed: it reverses every ledger row and demands `frozenBlob` back, holds the ledger's keys
against the `carried` set in both directions, demands every landing destination, holds `frozenBlob`
against the carry census always and against `git ls-tree e861abd` where the frozen tree is reachable, and
judges the mechanical reason words by TypeScript token stream rather than accepting them. Two of its rules
widen only with `--corpus`, so **a bare run prints `NOT RUN` for them and still exits 0**, and what holds
`frozenBlob` there is a second committed artefact rather than a root of trust. **It gained a sixth rule on
2026-11-01, and read it before the first wave-3 commit**: the gate read the working tree as the landed
state, because until wave 3 those were the same thing, so an edit to any of the 186 `carried` bodies
turned rule 1 red, and 23 of them are in the subject set of waves 3 and 4. A later wave now declares its
edit in `design/sol-build/wave-edits.json`, rule 1 reverses the body the carry LANDED rather than the
tree's, and rule 6 holds the tree against the landed state in both directions over all 280 landing rows,
so an undeclared edit is red and a declaration left behind by a reverted one is red too. **The carry's
verdicts therefore never move again**: `CARRY-MANIFEST.md` reads 186 and 94 for good, and the new
`Changed by` column is what says a later wave touched a row. That file carries the two answers the user
refused on the same day and why, and the cheap one is the one to understand, because rule 2 deletes a
re-verdicted row's ledger entry and those 23 files would have lost their frozen anchor for good.
**Finding 2 is closed by
`scripts/check-barrel-covers-modules.mjs`**, MFT-07's scan, which four committed documents named before
it existed and two of them in the present tense: six rules over the source, where a module in a
published entry's directory with no `export *` line, a barrel carrying anything but those lines, a line
reaching a directory its entry does not own, and a module a line names that publishes nothing through a
star were all green before it. That last one is the finding: `export *` does not re-export a default
binding. **Its rule 6 is a declaration rather than a rule of MFT-07**: an owned directory the disk does
not have is declared in `packages/sol/entry-directories.debt.json`, one row today, `src/contracts/`,
whose files arrive in wave 6. The content was clean when it landed, 124 lines over 17 barrel entries, so
what the late landing cost is the ordering and not this tree. Two reds are decisions rather than defects and they are the user's: 30 lint errors inside
the glob wave 1 widened on purpose, and five wave-1 specs of which three no longer witness the
single-kernel refusal at all. Read its section G before planning anything, and note that two of its
owed items changed shape when the scan landed: ABI-03's scan had no name in any document, which the
decision of 2026-11-01 answered by naming it `check-abi-foreign-types.mjs` in the block while leaving
it unwritten and unscheduled, so **it still owes a wave before a register row can exist**, and **ABI-05's subject is already here and already violated**, since
`src/audit/audit_log_service.ts:35` carries `@deprecated` with no removal date and the audit golden
prints it.

`design/sol-build/WAVE-2-2026-10-06-the-instrument-before-the-carry.md` is the record below it, and it was
the one to read first before the carry. It lands the first five steps of
`20-execution.md`'s wave 2 item 12: `@microsoft/api-extractor` pinned at exactly `7.59.1`,
`packages/sol/entry-directories.json`, the gate with ABI-08 and ABI-09, ABI-01's rule 7 on the `types`
condition, and the release-tag setting. The gate is three modules, `scripts/check-api-report.mjs`,
`abi-judgement.mjs` and `abi-fixtures.mjs`; it judges by declaration with the TypeScript checker that sits beside
the installed api-extractor, holds the doc model's export items to the checker's export tables, writes nothing
through `--update` unless the whole run is clean, judges a canary fixture with the installed tool before any
package, and refuses to judge on a stamp its own full self-test did not write over its current module closure.
**Its self-test runs 198 cases in about eight minutes, and a change to any module of the closure, `carry-readers.mjs` included, is
red until it has run again.** A campaign of 95 mutants over the gate killed 91, and each of the four that lived
changed the suite or the gate; over the nineteen-entry simulation of 2026-10-01 the judgement reproduced the
prototype's 66 ledger rows exactly. The carry is the next step, and two things it owes are named there: the
owner map's reach table needs a row for `src/types/contracts.ts`, a third augmentation nothing had named, and
`@types/luxon` waits for the first carried file naming `DateTime`, because knip refuses it until then.

`design/sol-build/DECISION-2026-10-01-cross-entry-class.md` is the record below it, and it was the one to read
first before the gate existed. It settles the class `24-layout.md` rule 9 left open, a published signature
of one entry naming a type another entry publishes, which api-extractor reports as `ae-forgotten-export`, ABI-02
fails and MFT-07 forbids re-exporting. **The class is 46 (entry, name) pairs over 30 names from 10 entries, not
the 42 the documents carried.** `03-abi.md` gains ABI-08: the golden gate takes that one id out of the report in
memory and judges, package-wide from api-extractor's doc model, that every reachable declaration is exported by an
entry owning its directory, writing cross-entry references to `etc/sol.cross-entry.md`; ABI-02's body does not
move and no carried row changes. It took three rounds: round 2 recommended rewriting the shipped declarations on
the condition that its rule L1 survive, and round 3 broke L1 twice and found its publish guard disabled by this
repository's own `ignore-scripts=true`. It also adds ABI-09 for module augmentations, widens ABI-01 to tie each
`types` condition to its runtime twin, corrects the named-export count from 37 to 50, and names two things wave 2
did not know: verify mode fails on all nineteen entries over 405 missing release tags, and EGR-06 will be red on
`/jobs`, `/observability` and `/health` because four carried modules throw `booted` in a bare process.

`design/sol-build/DECISION-2026-09-29-carry-rows.md` is the record below it. It takes the 368 rows of `CARRY-MANIFEST.md`, 280 landing (231 `carried`, 49
`rewritten`), 62 departing and 26 dropped, against a `24-layout.md` it had to correct first from section 3
to section 10. **Every `rewritten` row names why**, from a closed vocabulary of thirteen, and six of the
reasons are held against committed data in both directions, because the panel of 2026-09-25 swapped every
`carried` and `rewritten` label and the generator reported nothing; the carry census records import edges
for that, re-born through `take-census.mjs`. A row's entry is derived from its destination, which nothing
checked. It executes five decisions the user took that day: the driver registry publishes from `/isolation`,
the three symbols the crosswalk renames land unpublished until wave 6, two helpers nothing reads are dropped
with their specs, F42's `PluginException` family publishes from `/plugin`, and `TenantJob` is carried
unpublished for wave 9. **Its closing round raised 21 findings, eight blocking**, among them three files
three invariants publish that the rows withdrew, a published module whose re-exports node refuses to load,
and a generator that read the working tree. It also corrects
three invariant bodies whose premises the panel measured false, MFT-07's among them, which would have
deleted the selector `node ace configure --with=audit` publishes the audit table through.

`design/sol-build/HARDENING-2026-09-29-crosswalk-destinations.md` is the record below it. The re-derived
demand census had placed two symbols at `/internal`, an entry `03-abi.md` deletes, with every gate green,
because a crosswalk destination beginning with `/` was trusted as an entry on its first character. **The
rule written to refuse it read every table in `03-abi.md`**, and its own closing round put `/internal` back
through a table of deleted entries; the reader is scoped to section 3 and the entry and crosswalk counts
bind in both directions.

`design/sol-build/DECISION-2026-09-24-carry-verdicts.md` is below the census records of 2026-09-27 and
2026-09-28, and it was the one to read first until the rows were taken. It is not the verdicts commit: it is what a pass at the 368
verdicts found underneath them. Four adversarial derivations of the decision procedure were run over
the same 27 hard cases, each audited by a lens told to argue it produces wrong rows, and they agreed
that **the destination column rests on nothing committed**: sol's `src` layout is written nowhere, and
three of the four read one off `anchor-debt.json`, whose own header says its rows are files LATER
waves write. So the layout is written first, as its own commit, and no row is taken before it. The
user took four decisions on 2026-09-22: the layout is by subsystem and written before any row;
`departs` becomes a **fourth verdict**, because three folded "nothing lands anywhere" into "lands in a
package wave 10 builds", which is the R6 shape inside the instrument built to keep it out; published
surface with no measured demand is withdrawn; and MFT-07 extends from `/sdk` to every published entry
with no exception, which costs **36 modules a named export**, because `export *` does not re-export a
default binding and 36 of the 135 placed symbols are default-only. **The census was wrong about
thirteen files** in the direction that deletes live code: its specifier regex could not cross a
newline, it read no `await import()`, and a file reached by name was a leaf, so the provider's whole
shutdown path and the RLS boot probe read as orphans. The three readers moved to
`design/sol-build/carry-readers.mjs` where a mutant can break one, the fence gained rule 11 so a
module a scanner imports is tested rather than merely testable, and the repair closed by measurement
the `pgvectorExtensionCheck` debt the instrument left for wave 2 to decide by hand. Its own closing
round raised nine findings, three blocking, all three in mechanisms the same commit wrote, and the
ninth is the ledger that exists to make an invariant's edit visible hiding it in a 396-line reformat.

`design/sol-build/INSTRUMENT-2026-09-21-carry-manifest.md` is the record below it. It lands `CARRY-MANIFEST.md`, the table wave 2's carry
is taken against: 368 rows, one per file of the frozen package that a carry has to decide about, and
**none of them decided**. The unrowed count is a ceiling that only shrinks and reaches zero before
the first file is carried. Its subject is wider than the record that specified it, by the user's
decision of 2026-09-20: `configure.ts` and the nineteen templates under `stubs/` decide what a
host's database becomes and sit outside `src/`. Landing it cost a hole in the fence: **a census had
no way to be BORN**, because `decide` refused every historical run whose committed output was absent
and told the caller to run it from the repository root, which is where they already were. That is
what `take-census.mjs` is, and it holds the only write in the arrangement, outside `_evidence/` so
rule 8 stays worth something. **Its own closing round raised fourteen findings, six blocking, and
two of them are the defect the very files carrying them cite as having removed**: a subject floor
that a second floor masked from the one rule that drives it, and a refusal naming the wrong cause,
committed inside the tool written because the fence did that. It also corrects five numbers in four
committed documents, among them the 477, which is not inflated but incommensurable: 634 is a count
of pairs and 157 a count of names, and the answer is 374 or 419.

`design/sol-build/WAVE-1-2026-09-20-root-and-skeleton.md` is the record below it, and **it is the
state of the build** rather than a plan for it. Wave 1 created the workspace root, landed `packages/sol` at `0.0.0` publishing one entry point,
rewrote `npm run check` from a hard-coded list of 66 guard filenames into a register where a guard
leaves only with a row naming its wave, and fenced the twelve scanners in `_evidence/` behind a
declaration of what each reads. It also ran five things `20-execution.md` asserted and found four of
them false, which is its section E: `@published-for` is not a legal TSDoc tag and the first one
written produced a diagnostic; `check-docs-code.mjs` refuses rather than going green over one docs
row; `minMergedCoverage` on day one would have been read by nobody, which is R4 in the commit whose
purpose is that R4 cannot form; and two carried guards that look like they cover sol's provider cover
nothing here. **Its own closing round raised 44 findings, 23 blocking, and broke BOTH mechanisms the
wave had just built** plus the rule the wave exists to land: the refusal was fail-open under pnpm and
yarn, and the suite pinned that something ran and never what ran, so deleting a whole guarantee tier
left every gate green. Its section G carries the forty-four with their verdicts.

`design/sol-build/WAVE-0-2026-09-19-instrument-and-baseline.md` is the record below it: the two ABI
instruments and the twenty goldens of the frozen kernel, captured as a baseline. Its closing round
raised 69 findings, 63 survivors and 13 blocking, which were six root defects, and its section C
carries the correction of ABI-02 that made the rule find 49 diagnostics rather than 43.

`design/sol-build/DECISION-2026-09-19-greenfield-execution.md` is the record below THAT, and it is
the plan waves 0 and 1 execute. `20-execution.md` was written to build sol inside the
monorepo it replaces, and it was never re-pointed: its wave 0 lands an instrument on `packages/core`,
its wave 2 moves the kernel out of that package, its wave 11 migrates thirteen workspaces and its wave
12 deletes 35,447 lines, and none of those trees is here. That record re-points waves 0, 1, 2, 11 and
12 under three decisions the user took the same day (this repository becomes the new monorepo with the
satellites arriving later; sol's code is carried across from `e861abd` rather than rewritten; the
re-point lands before any code). It also names two guards in this bundle that report a finished
migration over a tree with no consumer in it, one of them wave 11's only rule; measures that
`npm run check` is a dispatcher over 66 guard filenames of which wave 1 carries five; and finds that
sol publishes no provider subpath, so no host can load the provider that carries the rule
`20-execution.md` calls more important than the waves. **Its own closing round raised 47 findings and
broke four of the five mechanisms the record had written that morning**, including two that had been
run in a scratch directory and failed: api-extractor cannot load a config from outside the package, and
wave 1's lockfile command dies `E404` on the second package the record told it to carry.

`design/sol-build/DECISION-2026-09-18-referential-integrity.md` is the record before it. It is the panel the record below it asked for over `06-isolation.md` section 7's decisions
16 and 17, and it is a record of a construct **half taken and half declined**, which is the part worth
carrying. The engine applies a unique index, an exclusion constraint and a foreign-key check with row
security bypassed, so request-path code inside one tenant's claim, with no platform session in existence,
separates another tenant's namespace one `23505` at a time, writes a reference to a row it cannot read,
pins that row against its owner's delete and, under `ON DELETE CASCADE`, has its own row destroyed when
the owner deletes. What is taken is **ISO-17**: on a per-tenant shared-plane relation whose tenant column
is `NOT NULL`, a foreign key to another such relation carries the tenant column on both sides at the same
position, and no referential action on such a key writes that column, because the composite key is itself
what lets `ON DELETE SET NULL` and `SET DEFAULT` rewrite the tenant and publish a row to the fleet. What
is **declined** is the other half, that every unique key carry the tenant column, and it was declined
because three of the pass's five lenses broke it independently: it reports sol's own audit chain on every
host, where `13-audit-worm.md`'s WRM-10 requires `UNIQUE (chain_key, seq)` and WRM-09's boot check
requires exactly those columns; widening a key over a nullable tenant column REMOVES a uniqueness a host
holds today; and on the only corpus this design measures against every fleet-wide key is deliberate, one
of them an idempotency key whose per-tenant version would process a provider's webhook once per tenant.
It is now section 7's decision 18, with the measurements attached. **Decision 16 is answered by refusing
the recommendation it carried**: testing a declared definer function by the whole of ISO-15's role test
would refuse WRM-11's own append functions, so the test is the attribute half applied to the owner, and
the subject widens to the definer functions a relation carries rather than declares, because a trigger
function owned by a `BYPASSRLS` role returns another tenant's data from an ordinary insert. Two facts
this record measured change how the defect above should be read: the engine **redacts** the key value
from the error wherever row security applies, so the oracle leaks one bit and not a value; and the row
the cascade destroys always belongs to whoever planted the reference, so what one tenant durably does to
another is the pin. And one is worse than anything the pass set out to find: where a per-tenant
relation's surrogate primary key is guessable, `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE` reads
another tenant's VALUES, which no key shape reaches. 157 assertions across seven probes sit in
`_evidence/decision-17-2026-09-18/`.

`design/sol-build/DECISION-2026-09-18-mint-and-read.md` is the record before it, and it corrects the one
below it in the place that record called its own largest finding.
`08-scope.md` section 7's decision 10, left open on 2026-09-17 for a panel, is **declined**: the
construct it proposed moved the session mint and not the read, so the same secret presented on the
serving connection still read every tenant; it refused the mint in the process decision 8 four
paragraphs above it requires it in; and its boot refusal had no non-circular fact to read. **And the
premise that ranked it first is wrong in a way that matters more than the decision.** In-process code
execution on a serving host is a whole-fleet read, and it is one with NO platform session in existence:
the tenant GUC is not a secret and the tenant registry is a relation the application reads to resolve
tenants at all, so one loop over it reaches every tenant with no ledger row and no refusal. The mint was
never the route. What is taken instead is one clause, no configuration field and no flag:
`06-isolation.md`'s ISO-13 admits a cross-tenant read only on a connection whose `session_user` the host
designated, the set is a relation the provisioning connection alone writes, and its migration seeds it
by asking each serving connection `SELECT session_user`, so no host is refused a boot. **Its own closing
round then raised 25 findings and the first withdrew a construct the same record had written that
morning**, a `platform.connectionName` that SCP-04 would have refused, making the posture it existed for
unreachable. 105 assertions across six probes sit in `_evidence/decision-10-2026-09-18/`. Two things it
found are larger than itself and are left open on purpose as `06-isolation.md` section 7's decisions 16
and 17, the second being that the engine's referential-integrity checks cross the tenant boundary with
no claim at all, reaching a cross-tenant write.

`design/sol-build/HARDENING-2026-09-17-review-debt.md` is the record before it, and read it before the
review below, because it corrects the review in seven invariants and re-answers one of its decisions
twice. It took four concerns the user raised about that review, confirmed all four, and then found two
things larger than any of them. The first: a platform session's mint opens a session for its own caller,
so in-process code execution on any serving host is a whole-fleet read with an attribution the attacker
chooses, and the reason it ranks above everything the user named is that it falsifies the sentence
ISO-13's own mechanism opened with, "they are what holds against code sol does not see", when all
request-path code holds the runtime connection. **The conclusion of that sentence survives and its
attribution to the mint does not**, which the record of 2026-09-18 measured: the same read is available
with no session in existence, so the mint was never the route and the hole is larger than that record
said. The second: `09-isthmus.md`'s GRD-05 carried a dual event
emission whose only stated reason its own block refuted eleven lines below it. ISO-15 is restated in a
permitted form after three capabilities were made real against a live cluster with all eleven of its
reads clean, ISO-16 pins the engine major, and 186 assertions across five probes sit in
`_evidence/hardening-2026-09-17/`. **Its own closing round then raised 23 findings, six blocking, and
four of those were one mistake in four places**: the pass wrote boot refusals with no flag on states a
real host cannot leave, which would have bricked four host classes. All 23 are applied and section I
records them, so a claim in that record with no correction beside it is one three lenses did not break.

`design/sol-build/REVIEW-2026-09-16-cross-tenant.md` is the record before it and it changed the design in a
place a reader of the audit would not expect. It validated an architecture report on cross-tenant
analytics (kept verbatim in `design/_inputs/`) claim by claim and **ran** what it could: the backoffice
backstop the audit made the default on 2026-09-15 turned out to have **no door**, since its policy
returns zero rows to every read that does not carry one tenant's claim, so a legitimate sweep could not
exist on a default host. `08-scope.md`'s SCP-05 (a platform session the host attributes and authorizes)
and `06-isolation.md`'s ISO-13 (the engine admits a read across tenants only inside such a session, at
read committed, and never a write to a tenant's row from one) are the answer, and `06-isolation.md`'s
ISO-15 is the precondition nobody had written down: the role the application connects as must not be a
superuser, `BYPASSRLS` or `REPLICATION`, nor able to become one, nor a member of the role that owns what
the policies protect, nor a member of the predefined roles that reach the operating system, and boot
reads it. The engine half was observed against a real PostgreSQL (107 assertions, seventeen planted
mutants) and the type half compiled as stand-ins, in `design/sol-build/_evidence/review-2026-09-16/`; the
host hooks, the mints, the boot reads and the scans are design. It was rewritten after three adversarial
panels over two days: the first found that the first version let any code read a live session id and use
it as a claim, and the third, a behaviour-only closing round, found that the WORM chain as written breaks
after its first append and fixed it. The report's query-scope option, fourth plane and new analytics
satellite were refuted with evidence; read the record's section C before re-proposing any of them.

## The design gates, and the rule about them

Four bundles ship their own generators and gates. They run from the repository root and they are
expected to stay green:

```bash
node design/ai-rebuild/build-coverage.mjs --check
node design/ai-rebuild/build-fixorder.mjs --check
node design/ai-rebuild/build-crosswalk.mjs --check
node design/ai-rebuild/build-wave0-census.mjs --check
node design/sol-build/build-invariants.mjs --check
node design/sol-build/build-demand-coverage.mjs --check
node design/sol-build/build-crosswalk.mjs --check
node design/sol-build/build-bundle-impact.mjs --check
node design/sol-build/build-abi-partition.mjs --check
node design/sol-build/build-carry-manifest.mjs --check
node design/sol-build/check-generators-honour-check.mjs
node design/sol-build/check-crossrefs.mjs
node design/sol-build/check-invariant-ids.mjs
node design/sol-build/check-anchors.mjs
node design/sol-build/check-readme-counts.mjs
node design/sol-build/check-isthmus-pillar.mjs
node design/sol-build/check-record-closing-round.mjs
node design/sol-build/check-evidence-corpus.mjs
node design/check-inputs-adjudicated.mjs
node design/conto-universal-monetization/check-traceability.mjs --sources=<dir>
```

**Four** more want the frozen monorepo and therefore run beside the carry gates rather than in the
list above, with the quotes, because bash eats the backslash and the gate refuses with exit 2. This
line said "two" over three commands from the day the AI carry gate was added, which is the cheapest
instance in this file of the staleness its opening section is about, and it said "three" over four
from 2026-12-06:

```bash
node design/ai-rebuild/build-location-anchors.mjs --check --corpus 'C:\multitenancy-package'
node scripts/check-carried-diff.mjs --corpus 'C:\multitenancy-package'
node scripts/check-ai-carried-diff.mjs --corpus 'C:\multitenancy-package'
node scripts/check-satellite-carried-diff.mjs --corpus 'C:\multitenancy-package'
```

**The fourth one is in `npm run check` as well, and the difference is worth the sentence.** The first
three refuse or report nothing without the corpus, so a bare run of them buys nothing. The satellites'
carry gate exits 0 without it and holds six of its eight rules anyway, because the expensive one, the
name census of a `reimplemented` row, reads the destination package's own tree and needs no baseline.
What `--corpus` adds is rule 7's two halves, every `frozenBlob` against `git ls-tree e861abd` and every
census held COMPLETE against the frozen file's declarations, and without it the gate prints NOT RUN for
both rather than reporting green. The first version of that gate had rule 5 undivided and therefore
inert under `npm run check`, which passes no corpus, so its one live rule checked nothing on the one
run anybody makes.

Since wave 1 the repository also has the code gates, which need `npm install` first and are run
through the cadence of `20-execution.md` section 5 rather than one by one: `npm run check` (the guard
register), `npm run gate -- sol`, `npm test`, `npm run build:all && npm run typecheck`,
`npm run lint`, `npm run knip:deps`.

Every sol gate also takes `--self-test`, and that is the half worth running. **THIS PARAGRAPH SAID
"NOTHING IN THE CADENCE RUNS ONE" AND BOTH HALVES OF THAT ARE NOW CLOSED, measured 2026-12-11, which
makes it the fifth place in this file where a sentence outlived its subject.** `scripts/check.mjs
--guard-self-tests` runs every row of the guard register that declares one, and
`scripts/check-design-self-tests.mjs` is the 145th guard and the THIRD `CADENCE` row, which runs the
twenty four suites the `design/` bundles ship. The second was needed because the first cannot reach
them: `--guard-self-tests` walks `guards.register.mjs`, whose rows are files in `scripts/`, so until
that guard landed no command here spawned a design bundle's suite at all. **What running them found
is the argument for both**: five rows of the register were red, four of them deliberately left so
with their causes named in `67b60af`; `build-carry-manifest.mjs` was red at 2 of 139 on two cases
that read real committed data and asserted a number a later wave had moved; and EIGHT of the twenty
five design modules that read the flag had never been spawned by anything, seven of which passed,
which is the good outcome and not the point. It is still how `check-record-closing-round` came to be
red for three days over wave 5's own exemption row while its real run stayed green, measured at the
wave 8 close. A suite plants each violation against a patched input and asserts the run goes red.
**THE COUNTS BELOW ARE HAND-WRITTEN AND `check-design-self-tests.mjs` NOW HOLDS THE MEASURED ONES
AS FLOORS, so read that register for a number and this line for the argument**: three of the numbers
here were wrong when it landed. `check-crossrefs` has 29 cases,
`check-invariant-ids` 13, `build-invariants` 12, `check-anchors` 46, `build-demand-coverage` 20,
`check-readme-counts` 15, `check-isthmus-pillar` 18, `check-record-closing-round` 40, which this line
carried as 32 while the suite was 37,
`check-inputs-adjudicated` 24, `check-evidence-corpus` 59, `build-abi-partition` 11,
`build-carry-manifest` **139**, a number this line carried as 43 from the day that generator landed
while the rows, the panel and three rounds grew its suite, and then as 138,
and `take-census` **66**, which this line carried as 61. `carry-readers.mjs` has **40** and
`demand-readers.mjs`
34, and neither is a gate: they are the readers the two censuses are built on, kept outside
`_evidence/` because a module that calls `declareCorpus` at the top cannot be imported, so a matcher
living inside a scanner is one no test can reach. `carry-readers.mjs` was moved out on 2026-09-24
after the census it produced was found wrong about thirteen files, and `demand-readers.mjs` on
2026-09-28 for the same reason with the demand census. Rule 11 of `check-evidence-corpus.mjs` runs
them, so a module a scanner imports from outside `_evidence/` is tested or the fence is red, and
**rule 13 does the same for `take-census.mjs`**, which is neither a scanner nor imported by one: its
self-test was the whole enforcement of the rule authorising every write in `_evidence/`, and until
2026-09-27 no register ran it.

**THE ENUMERATION BELOW NAMES 28 OF THE 146 GUARDS IN `scripts/`, AND IT IS NOT GOING TO CATCH UP.**
Measured on 2026-12-12: `npm run check` runs 146, where this line said 145 on 2026-12-11, 144 on 2026-12-10, 143 on 2026-12-06, 142 on 2026-12-05, 130 on
2026-12-04, 124 on 2026-12-01 and 86 on 2026-11-21, which is the gap widening by exactly the amount
the file's opening section predicts. The number is `RUN_STATES` of `check.mjs`, which is `active`
plus `cadence` plus `awaiting-subject`, so it is FOUR more than the active rows alone, three
`cadence` and one `awaiting-subject`, where that clause read three while there were two of the
first, and reading
the register's active count instead is how this line has been off by one. The **146th** is
`check-coverage-denominator.mjs`, whose lesson is in the coverage section above and is that a glob
would have been wrong in both directions where the compiler's own emit is not. The 143rd is wave 10's
`check-satellite-carried-diff.mjs`, whose own lesson is that **its rule 9 had a real subject the hour
it was written and went RED on two of the seven landed rows**, which is the opposite of its rules 1
and 6 and the reason the layout is a rule there rather than a paragraph in a record. The twelve
before it are wave 9's and their lessons are in
`WAVE-9-2026-12-05-the-egress-floor.md` section E; the four worth naming here are
`check-entry-kind-reaches-sinks.mjs`, `check-one-permanence-vocabulary.mjs`,
`check-tick-fanout-derived.mjs` and `check-queue-stays-lazy.mjs`, because two of them were WRONG
FIRST in ways that read as covered: one keyed on the string `bullmq` where the rule is about a
specifier, so `observability/queue.ts` importing sol's own `queue_bullmq.js` was reported as a second
importer of an optional peer, and the other's rule 3 was INERT because its real corpus was a list of
seven named files it never opened, which its own campaign found by a mutant SURVIVING while the
self-test case for that exact violation passed throughout. Before wave 9, the
six newest were wave 8's, `check-no-bare-sqlstate.mjs`, `check-no-audit-forks.mjs`,
`check-no-trigger-catalog-query-outside-reader.mjs`, `check-worm-writer-scope-seam.mjs`,
`check-audit-append-single-route.mjs` and `check-worktree-eol.mjs`, and each one's lesson is in
`WAVE-8-2026-12-04-the-audit-floor.md` section E rather than here. **AND `scripts/` IS NOT
PRETTIER-OWNED, which wave 9 measured by breaking it**: all 142 files there are prettier-red at
`HEAD`, `check.mjs` included, and `npm run lint` is `eslint packages`, so a `prettier --write` on a
tracked guard reformats committed code nobody asked about. It buried two content edits in 161 lines
of churn, and the repair was restoring both files to their `HEAD` bytes and re-applying the edits. Three of the ones named below are
wave 5's; the rest is the AI rebuild's rails, which land a scan or two each. **AND A ROW'S OWN
`N self-test cases` IS A HAND-WRITTEN NUMBER BESIDE ONE THE GUARD PRINTS**, which nothing compares:
three were wrong at the wave 8 close and were corrected there, so read the row for the argument and
run the guard for the count. `scripts/guards.register.mjs` is the authority
and always was, because a guard cannot leave it without a row naming its wave and `npm run check`
refuses a file in `scripts/` that has no row at all, which is how a guard parked there mid-rail gets
noticed within one run. Read the register for the inventory; read what follows for the LESSONS, which
is the only reason these particular ones are named. To find a guard's own account of itself, read its
header: every one carries what it holds, what it cannot, and what went wrong first.

In `scripts/`, `check.mjs` has 19, every one of which spawns the
runner, `check-api-entry-coverage.mjs` 44, `check-carried-diff.mjs` 105, over which a committed campaign
of 44 mutants leaves none alive, `check-barrel-covers-modules.mjs` 62, with a campaign of 29 at
`_evidence/round-2026-10-31/kill-barrel-mutants.mjs`, `check-no-raw-transaction.mjs` 61, over which a campaign
of 16 leaves none alive, `check-departed-relations.mjs` 26, whose departed set is DERIVED from
`CARRY-MANIFEST.md`'s departing rows rather than listed and whose reader became a scanner on
2026-11-06 because the first one matched a quote on both sides and was therefore blind to
`'schema.relation'` and to the interpolated form every migration stub uses,
`check-platform-sessions.mjs` 62, whose LAST case is the real package and is
the one that found three things on its first run, `check-rls-probe-choke.mjs` **113**, whose rule 9 is
SCP-04's and SCP-05's per-statement install, which was deletable in silence until 2026-11-06, and
whose **rules 10 to 12, added 2026-11-08, hold the verification gate that closes the residual `ready`
window**: one awaited wait per driver `connect` found by walking `src/isolation/unpublished/` rather
than by a list, the arming in `start` and the opening in `ready`, and the close before the socket,
`check-stubs-render.mjs` 24, whose rule 4 COMPILES every rendered migration and found three shipped
defects on its first run because nothing here had ever compiled a stub,
`check-config-has-reader.mjs` 21, which holds every published config block against a reader and
knows that VALIDATING a block is not reading it, `check-ai-mutants.mjs` **52**, the AI rebuild's
mutant corpus, `check-rename-only.mjs` **27**, which proves wave 1's move commits carry no logic change and whose
range is closed at `bc03576..d9fb2ca`, `check-ai-invariant-15.mjs` **18**, D4-I1's residue, a
sole-constructor rule over `verifyToolConfirmation` held in BOTH directions plus a written census of
the two places `tool_confirmation_invalid` may be thrown, each anchored on the TEXT its admitted throw
carries rather than on its file, because a path allowlist was its first version and the plant the
invariant names walked straight through it, `check-ai-invariant-16.mjs` **15**, D4-I9's, which holds
that the live-confirmation budget is a numeric LITERAL and that nothing in another domain derives from
it, and which reads `constants.ts` through `readFileSync` because that file carries NULs and a shell
grep calls it binary, `check-ai-module-collisions.mjs` **22**, whose second rule is the ONE thing no module graph can
answer, that `boot/` imports every doctor check, because that is the ABSENCE of an edge, `check-ai-location-anchors.mjs` **29**, which holds
the AI rebuild's 183-location work list against the tree by CODE TEXT with comments stripped and makes
the closed count a ratchet in its own source, and `check-api-report.mjs` 198, whose count the register
holds against a floor through the stamp the gate's self-test writes.

**WAVE 5'S THREE ARE NAMED FOR ONE LESSON EACH, and all three lessons are about what a rule's SUBJECT
is rather than about its predicate.** `check-plugin-permissions.mjs` **51** is PLT-02's, and its rule 4
is the one the compiler cannot help with: the capability mint's literal is annotated, so a MISSING
grant is a compile error, while a grant written as the literal `'read-write'` has the same property
count and the same compile result and is exactly the posture PLT-02 deleted. Its two ratchets are held
in BOTH directions, so mediating a permission sol does not mediate has to lower a ceiling in the same
diff. `check-plugin-keys.mjs` **34** strips COMMENTS and keeps STRINGS, which is the opposite of every
other scan here and is forced by the subject, because the literals it counts ARE strings while the
home module's docblock names both of them in prose; its rule 2 is the half rule 1 cannot see, since a
tick job named `lasagna.TenantSchedulerTick2` passes rule 1 cleanly and leaves the schedule pointing
at a job no worker registered. And **`check-no-silent-catch.mjs` **33** DERIVES its subject by importing
`seamTable` from `check-plugin-capability-mint.mjs`** rather than parsing the same dispatcher twice, so
a new seam's module joins its subject with no edit; its awaited row asked for a BAN and a ban would
have been reverted in a week, because seven catches on those seams do not answer and all seven are the
correct posture, so a catch either answers or carries a row with its reason. Its third shape of an
answer is the one a vocabulary of callee names cannot see: `capability_requirement.ts` returns
`{ kind: 'absent', because: ... }`, an absence that CARRIES its reason, which is the opposite of the R6
habit and which a cruder rule would have punished.

**TWO OF D9's GUARDS ARE NAMED HERE FOR ONE LESSON EACH, and both lessons are about the guard rather
than its subject.** `check-ai-no-count-cast.mjs` **13** holds `as ReportedCount` to its one mint, and
its subject deliberately includes `packages/ai/tests` because a fixture can launder a count as well as
a reader can. That is what broke it: the mutant corpus lives there and a mutant is a defect written
out as TEXT, so the D9-I8 row's `replacement` quotes the forbidden spelling and the guard went red
over the row that exists to prove it works. The repair is neither an exemption for that directory,
which is a hole a real cast could hide in, nor a rule about the corpus: **a cast inside a string
literal is not a cast anywhere**, since the compiler reads six words of text, so the strip blanks the
three quote forms as well as comments, with no admitted-file list. `check-ai-entrykey-no-joiner.mjs`
**14** holds that what feeds `entryKey`'s MAC is a `macPreimage(` call, and its first version **would
have gone red over the repair it exists to protect**, because it read the whole body for a backtick
while that function legitimately ends in a template composing the key from its prefix, the epoch and
the digest. Pinning a spelling rather than a rule is what D4 measured in two guards here; widening a
subject until the repair is a violation is the same mistake from the other side, and its clean fixture
now carries that template on purpose so it cannot regress quietly.

`design/ai-rebuild/build-location-anchors.mjs` has **32**, and it is not in the list of 19 because it
is the only generator here whose subject is a tree outside this repository: it REFUSES with exit 2
without `--corpus`, since a drift measurement with no baseline reports every row as clean. That posture
is declared in `check-generators-honour-check.mjs`'s `REFUSES_WITHOUT_CORPUS` and held in both
directions, so it is judged by its refusal rather than by a write, and a declared generator that writes
anyway or exits anything but 2 is a violation.

`design/ai-rebuild/build-wave0-census.mjs` has **25** and is the nineteenth design gate. It takes wave
0's three measurable censuses, the suite's shape, the 65 refusal codes' reachability and the failure
responses whose code is not one of the 65, and it holds all three against the tree in both directions.
**Two of the three corrected the document that specified them**, which is in its docblock: the
"14-code gap at minimum" is 65 minus 51 and subtracts guard ids from error codes, two vocabularies
neither of which contains the other, and the real gap is five codes no spec names; and item 4's subject
is not a 500, of which `packages/ai/src` has none, but any failure leaving a route with a code the
package never declared, of which there are **six**. There is deliberately no `scripts/check-*` beside
it: a guard holding what the generator already holds is the redundant device this bundle punishes.

**An exit code is not a suite, and a floor is what makes the difference visible.** Rules 11 and 13
took "the source contains the string `--self-test`" plus "the child exited 0" as proof a suite had
run, and a closing round on 2026-09-28 deleted a module's whole `if (import.meta.main)` block and
watched every gate stay green while the gate printed that the writer was tested. Each module now
prints its case count, the rule holds that count against `SIBLING_FLOORS`, and the same rule imports
the module as a DEPENDENCY with `--self-test` in argv and requires silence, which is the class the
guard below closes in one file tested rather than assumed.

**A self-test that runs on IMPORT is a gate that reports success over nothing**, and that was measured
here on 2026-09-27. `carry-readers.mjs` guarded its suite with `process.argv.includes('--self-test')`
and nothing else, so the moment `take-census.mjs` imported its comment stripper, and the fence gate
imported `take-census.mjs`, `check-evidence-corpus.mjs --self-test` printed that module's 35 lines and
exited 0 having run none of its own 59 cases. The guard is now `import.meta.main && ...`. Before adding
an import edge between two modules of this bundle, check what the importee does with `process.argv`.

`check-record-closing-round.mjs` also takes `--record`, which rewrites `invariant-bodies.hash.json`.
That ledger pins every invariant block's body, and a block whose hash has moved either names a record,
which then owes a behaviour-only closing round, or carries an entry in the ledger's `editorial` list
with a reason. Run `--record` in the same commit as the edit; the rewrite is a diff a reviewer reads
beside the document that changed.

**`--check` now means it, and the first time it was said here it was true of two generators out of
four.** `build-invariants.mjs` and `build-demand-coverage.mjs` used to call `writeFileSync`
unconditionally and never read the flag, so the two commands documented above as read-only gates
regenerated the very files they were meant to verify and could not fail on drift. Both were repaired.
**On 2026-09-19 the closing round of `DECISION-2026-09-19-greenfield-execution.md` found the other
two**: `build-crosswalk.mjs` contained no occurrence of `argv` at all, while `23-invariant-anchors.md`
section 5 asserts `build-crosswalk.mjs --check` **Met**, and `build-bundle-impact.mjs` was the same.
So the first repair fixed a value and not a cause, and the cause was that nothing checked the
checkers. All four now render, compare and report without writing, and
`check-generators-honour-check.mjs` is the gate: it copies `design/` to a scratch tree, discovers each
generator's outputs **by running it and seeing what it wrote** rather than by reading its source, then
plants drift and asserts `--check` neither repairs it nor passes over it. Six self-test cases, each a
form a source scan would pass, and it was watched going red against the two real pre-fix generators
restored from `HEAD` with the repaired sibling beside them as the null mutant.

**`check-isthmus-pillar.mjs` was RED from the commit that wrote it until 2026-09-15, and that was its
designed first state**, on the same footing as `GRD-02`'s first run. Its third rule asks that every
plane the sol bundle names in an id has at least one row somewhere writing its triple out, and until
that date no `isthmus:seal` or `isthmus:audit` event was written on any row anywhere while seven ids
on those two planes were named in prose. It went green on 2026-09-15 by copying the four seal rows and
the audit row from the old registry (`packages/core/src/isthmus/registry.ts` lines 368 to 447 at
`e861abd`) into `09-isthmus.md` section 1a, under the recorded decision that `scope:bypass`, the one
real event outside the taxonomy, is renamed `isthmus:audit:scope:bypass` with a dated deprecation and a
one-release dual emission; `09-isthmus.md`'s `GRD-05` carries the reasoning, its guard field the
closing run, and section 7's decision 5 the choice. **The dual emission is withdrawn as of 2026-09-17**
(`HARDENING-2026-09-17-review-debt.md`): the rename stands, and the carry it was given does not, because
GRD-05's own block observed eleven lines below the mechanism that no production file ever dispatched the
legacy spelling, so there was no subscriber to carry and the alias would have made sol emit the legacy
name as a new emission for one release. The rule stands: do not silence it, and do not
close a future red by inventing plausible rows, because the gate cannot tell a real row from a
fabricated one, which its own docblock says out loud, and the only thing that made this close honest
is that the rows were copied and a reader can diff them against the lines named. **Three gates are now
in that position and all three say so**: `check-isthmus-pillar.mjs` cannot tell a copied row from an
invented one, `check-record-closing-round.mjs` cannot tell a sat panel from a typed one, and
`check-inputs-adjudicated.mjs` cannot tell a real adjudication from a pointer somebody wrote.

**A record that changes an invariant closes with a behaviour-only round, and the round is not optional.**
`00-foundation.md`'s discipline rules 14 and 15, `19-verification.md`'s VRF-06 and
`check-record-closing-round.mjs` are that rule with a subject. The measured reason: the third panel over
`REVIEW-2026-09-16-cross-tenant.md` found a blocking defect the review had planted itself, a definer
function written "of the same shape" as one the same run had observed, and two earlier panels read past it
because the sentence sat inside a paragraph carrying real `**Observed**` markers. The rule then paid for
itself immediately: the round over `HARDENING-2026-09-17-review-debt.md` raised 23 findings, six
blocking, four of which were the same mistake in four places, a boot refusal written with no flag on a
state a real host cannot leave. **The gate forces a shape and never a round**, which its own docblock
says, and its rule 4 over-reports on prose that imports nothing: do not close a red run there by writing
the section, and do not discharge an analogy by sprinkling an evidence marker into a sentence that has
nothing to disclose. One lens of a closing round is given a side and told to argue the change made a real
host worse off, because a neutral lens defers to the mechanism most recently written.

`check-inputs-adjudicated.mjs` is the design-level half: every file under `design/_inputs/` declares
either `> **Adjudicated.** See <record>` or `> **Not adjudicated.** <reason>` in its first twelve lines,
the pointer must be a record of `design/sol-build/` and not a numbered document, and the record must name
the input's own path back. It exists because the cross-tenant report sat in that directory for a day
saying "requiere aprobación antes de wave 2" while a record had already refuted eighteen of its
ninety-seven claims, and no gate under `design/` opened a file there.

`check-readme-counts.mjs` is the cheapest gate here and it exists because the four hand-written counts
in `design/sol-build/README.md` describe files that generators own, and nothing checked them. It
caught its first real drift the hour it was written, when adding two invariants moved `INVARIANTS.md`
from 121 to 123 and the README still said 121.

`check-traceability.mjs` **does not go green and it REFUSES rather than failing, which is exit 2 since
2026-11-03**, for a reason worth keeping: it will not claim coverage it cannot see. This paragraph said
the source it wants, `~/.claude/plans/el-satelite-billing-quiero-peppy-lemon.md`, existed under a
`.SUPERSEDED.md` name and that deciding which file is canonical was the user's call. **A search of the
whole of `~/.claude` on 2026-11-03 found neither name**, so there is no canonical file to choose and
that question had no answer. What was wrong with the gate was the exit code: "I could not see the
source" came back as exit 1, the same code as "I saw the sources and coverage is missing", so a gate
that never ran was indistinguishable from one that found something, which is the R6 shape this bundle
is named after. Conto and billing are deferred by the decision of 2026-10-31, so this subject is
outside the publish scope. **Do not make it green by writing a stand-in plan**: the way back is a
source somebody can read, on the same footing `check-isthmus-pillar.mjs` states about copied rows.

`check-crossrefs.mjs` is the newest and it closes the one hole in `build-invariants.mjs`. That gate
reads invariant blocks rather than document names, but it lets a block satisfy its mechanism field
with `*Mechanism.* See `10-platform.md``, and it never opens the file. So a deferral survived its
target being renumbered, renamed, or rewritten into something that no longer carries the mechanism.
The new gate resolves every reference, requires a deferral to stay inside this bundle, and requires
the target to answer it back with an `*Answers.* `<doc>`'s `<ID>`` line. Six deferrals were
unanswered when it was written. Since 2026-09-16 its rule 4 also resolves every record-shaped name
inside a backtick span (`AUDIT-2026-09-14.md`, `REVIEW-2026-09-16-cross-tenant.md`, with a path, an
anchor or no extension), and every `_evidence/` path, in every markdown file of the bundle, not only the
numbered documents: before it, the 105 references the numbered documents carried to the audit were
checked by nothing, and a misspelt record name read as a citation. Its first version read the numbered
documents only and let three gate mutants live; its seventeen planted mutants, and the three null runs
that stay green, are in `design/sol-build/_evidence/review-2026-09-16/mutate-check-crossrefs.mjs`.

**Generated tables are never edited by hand.** `COVERAGE.md`, `FIXORDER.md`, `CROSSWALK.md`,
`INVARIANTS.md`, `DEMAND-COVERAGE.md`, `BUNDLE-IMPACT.md` and `CARRY-MANIFEST.md` come from their
generators. Editing one
by hand produces a file that disagrees with its own source and passes review because it reads right.

## Invariant IDs

An invariant ID is `<FAMILY>-<NN>`: `ISO-09`, `LIF-02`, `MFT-08`. The family is three letters, claimed
once in `design/invariant-families.json`, and unique across the whole repository, so the bare ID is an
address. `grep -rn ISO-09 design/` gives the block and every citation; `grep -rl ISO- design/` gives
the domain. `INVARIANTS.md` maps every family to its document and gives each invariant a
`document:line`.

Read `design/sol-build/23-invariant-anchors.md` before writing a new invariant. It carries the scheme,
the anchor syntax that ties an invariant to the code that will enforce it, and the measured reason
both exist. The short version: the old scheme was one or two letters plus a digit assigned per
document, six IDs meant two things each, 35 of 706 citations were undecidable, and one citation named
an invariant that had never existed.

**An invariant carries eight fields, and the gate checks all eight.** `INVARIANTS.md` reports the
gaps by ID rather than by count, and `invariant-debt.json` is the declared list: an undeclared gap
fails the run, and a declared gap that has since been filled fails it too, so the list only shrinks.
57 gaps across 5 fields were measured when the tests were sharpened; none of them was new.

**All eleven of the kernel bundle's evidence scripts under `design/sol-build/_evidence/` measure the
old monorepo, not this tree, and since wave 1 they say so themselves instead of leaving it to this
paragraph.** It used to read "four of them", and the measurement is worse: run here before wave 1,
six threw `ENOENT` and six exited zero, four of those printing `paquete: core` or a count of zero
over a corpus they had never walked. Each now declares what it reads. Eleven refuse with exit 2 and
a reason; `abi-report.mjs` runs anywhere because it reads a committed census. To re-derive a
measurement, point one at the frozen tree: `node design/sol-build/_evidence/test-audit.mjs --corpus
C:\multitenancy-package`. **The two whose output IS a committed census, `abi-demand.mjs` and
`abi-supply.mjs`, do not refuse everywhere and always, and this paragraph said they did from the day
wave 1 gave them the one way they run.** They refuse every run but `--corpus <dir> --print`, which
re-derives the census and writes nothing, because the argument that protects a census also makes it
unfalsifiable. A bare run is what turns a 180 KB census into two bytes and makes
`build-crosswalk.mjs` render a finished migration over nothing. There were three of them until
2026-09-20, and `abi-partition.mjs` was never one: it measures no tree, it is a pure function of the
demand census and a hand-written owner map, and it is now `build-abi-partition.mjs` with a `--check`
like any other generator. `check-evidence-corpus.mjs` is what holds all of it, and its **sixth,
seventh, ninth and tenth rules RUN each scanner**, because a declaration whose call is disarmed
passes every source rule and changes nothing. The ninth is the one to read: rules 6 and 7 watch a
scanner being STOPPED, and until 2026-09-20 nothing at all spawned `--print`, the one path on which
one is let through, which is where all four defects that pass found lived. The tenth is the same
lesson applied the moment a second door was cut: on 2026-09-21 the fence gained `--emit`, because a
census had no way to be born, and rule 10 spawns it and requires the refusal in the same commit.
**A census is born once**, by `take-census.mjs`, which is the only write in the arrangement and
lives outside `_evidence/` so that `corpus.mjs` still imports no writer. There are twelve scanners
now: `carry-surface.mjs` measures the 368 carriable files of the frozen package, and its committed
answer is what `build-carry-manifest.mjs` reads.

**Since 2026-09-27 every census is also PINNED to the instrument that produced it**, in
`census-derivations.json`, and rule 12 of `check-evidence-corpus.mjs` is what holds it. The instrument
is a **closure**, not a file: the scanner plus every module it reaches by a relative import,
transitively, which for these three is the scanner plus `_evidence/corpus.mjs`, plus
`../carry-readers.mjs` and `../demand-readers.mjs` where they apply. Hashing the scanner alone was
tried and broke in both directions: it missed the renderer, so reformatting one function in
`corpus.mjs` moved all three censuses with the gate green, and it missed the sibling readers, so the
one census whose readers had already been found wrong was the one the rule could not hold. The ledger
has a second half worth as much: a census EDITED BY HAND is red, which nothing here could see before.

**The closure reader is `allSpecifiers` from `carry-readers.mjs` and NOT an expression of its own**,
which is the worst finding of the round of 2026-09-28: a second, weaker reader had been written beside
a tested one this bundle already shipped. It missed a bare side-effect import, `import './x.mjs'`,
whose module can install a renderer over the very serialisation `publish` calls, and a relative dynamic
import, which the docblock DISCLAIMED in prose while leaving open. Both were reproduced end to end with
the gate exiting 0 over a census that no longer reproduced. **A specifier that resolves to nothing is
not a module and does not block**: a template literal whose next line begins with `import` yields a
phantom, and refusing over one made a census unpinnable by every command including the repair the gate
printed, whose first step deletes the census. `carry-readers.mjs`'s own fixtures produce two such
phantoms today.

**What rule 12 cannot tell is that a digest was recorded rather than typed.** The ledger is a file in
the repository, so recomputing a digest by hand clears its red with no scanner run, and on a machine
without the frozen monorepo that is the only route from red to green. The cost is raised, since a row
carries its whole module list and rule 12 recomputes the digest from it, and what makes the edit
answerable is that it is a diff a reviewer reads. That is the same footing `invariant-bodies.hash.json`
and `check-isthmus-pillar.mjs` stand on, and all three now say so.

**`take-census.mjs` has two acts and neither can overwrite a census.** A birth writes a census that is
absent. An **adoption** (`--adopt`) writes a ledger row and never a census, and is admitted only when
the committed census still reproduces, which the scanner's own `--print` run must say. So the only way
to clear a moved instrument is to demonstrate the measurement still holds. **Replacing a census is
`git rm` and then a birth**, which is one deletion and one creation in one diff. A third act that
overwrote a census in place was written on 2026-09-26 and **withdrawn** on 2026-09-27 by its own closing
round: its write reset the ledger row from the instrument it had just hashed, so its precondition left
no postcondition in the tree and a committed overwrite was indistinguishable from the state rule 12
forbids. Flipping one hex character of the ledger replaced a 180187-byte census with 140 bytes and left
every gate green. Do not reinstate it; see
`design/sol-build/HARDENING-2026-09-27-census-provenance.md`.

## What the design is for, in one paragraph

The old core was audited end to end and the result was not a bug list. Of 124 defects, 75 are one of
two shapes: a control that is resolved, validated, documented and then read by nobody, called R4; or
an absence conflated with a value, where "I do not know" is folded into the same representation as a
real answer, called R6. Sixty per cent is a habit rather than a backlog. The old core publishes 634
symbols and 460 are imported by nothing, and its public-surface tool gates 4 of its 20 entry points
while its own warnings sit committed inside the golden it diffs against. Sol exists so those shapes
have no room to form, which is cheap on a first commit and expensive on a thousandth.

## Conventions

- **Prose is not a control.** A load-bearing claim in a docblock either becomes a type, acquires a
  named spec, or is deleted.
- **A mechanism names what forces it.** "We will validate X" is not a mechanism. A type where the bad
  state has no representation, a total function over a closed vocabulary, a single choke every path
  traverses, a boot-time derivation, or a scan in the check suite: those are. Where a mechanism only
  makes a bug less likely, say so in those words. An honest weak mechanism is usable; a dishonest
  strong one is how the old corpus got here.
- **A guard nobody has watched fail is not a guard.** Plant the defect, watch it go red, restore it,
  watch it go green. Then also check the guard is REACHABLE: a control can have a spec, and the spec
  can fail when the control is removed, while nothing in production ever enters the state the control
  reads. That happened in the old core to three security controls at once.
- **House voice.** No em dash and no en dash, in prose or in tables. No arrows in prose; a TypeScript
  arrow function inside backticks is code and is fine. Whole sentences, argued rather than listed.
- **Commit as `arcoders`.** Nothing is pushed without the user's word.
- **Byte-level edits go in a script file**, never in `node -e` or `python -c` inside shell quotes.
  The shell's backslash collapsing has turned such a fix into the exact defect it was fixing, and on
  2026-11-07 **backticks inside a `python -c` string were substituted as commands twice**, landing a
  guard-register entry and a code comment with words silently missing. That is the third pass in a row
  bitten by it. Write a `.py` or `.mjs` file, or use the editor.
  **AND IT WAS PAID A FOURTH TIME ON 2026-12-09, in a `node -e` rather than a `python -c` and with the
  damage landing where NO GATE READS.** The string was a commit message's cadence paragraph, the shell
  substituted all fourteen backtick spans as commands, and the message reached `git commit` with every
  command name silently missing while the tree it describes was correct. So the rule is about the
  SHELL and not about a language, and the reason to follow it even for throwaway text is that a commit
  message, a memory file and anything else outside the worktree has no `check-worktree-eol` and no
  reviewer's diff behind it. The repair is `git commit --amend -F <file>` with the message written by
  the editor, which is the same answer the rule already gives.
- **A SCRIPT THAT EDITS A TRACKED FILE OPENS `'rb'` AND WRITES `'wb'`.** On 2026-12-02 two ledger
  edits went through `open(p, 'w', encoding='utf-8')`, which on Windows translates on the way out
  after the read translated on the way in: a file that was LF came back CRLF ENTIRE. `git diff`
  showed nothing but the intended insertions, because `.gitattributes` normalises at commit time, so
  the committed state was always right and the diff always looked right. What broke was
  `check-mutant-campaigns.mjs`, which anchors mutants on multi-line text containing `\n` and reads
  the WORKING TREE: four live mutants reported MISSING over code that was present and unchanged. The
  repair was 48 files short of the problem, and `check-worktree-eol.mjs` is what holds it now.
- **AND "USE A SCRIPT" IS NOT THE WHOLE RULE, measured on 2026-12-06 on a file outside this
  repository.** The editor converted a 114-line file's endings WHOLESALE, 113 of 114 lines, and then
  two scripts written to repair something else in it preserved the damage without a sign, because
  `readFileSync(p, 'utf8')` followed by `split('\n')` leaves a `\r` at the end of every line and
  `join('\n')` puts it straight back. So a Buffer write is necessary and not sufficient: a script
  that round-trips a file through `split('\n')` is CRLF-preserving by construction, which reads as
  faithful. Measure the bytes rather than trusting the method, and never with a shell quoting dance,
  because `grep -c $'\r'` reported every line as CRLF on a file that had none. The cheap probe is
  `for (let i = 1; i < b.length; i++) if (b[i] === 10 && b[i - 1] === 13) crlf++` over a Buffer. The
  file in question was `~/.claude`'s memory index, where there is no `.gitattributes` to normalise it
  at commit time and therefore nothing downstream to catch it either.
- **A `$` IN THE REPLACEMENT OF `String.replace` IS A PATTERN AND NOT TEXT.** On 2026-12-04 a plant's
  replacement ended in ``$` ``, which means "the portion before the match", and the engine inserted
  the first 9026 characters of `worm_append.ts` into `worm_append.ts`. The round trip caught it and
  caught it AFTER the damage, because the damage happens DURING the round trip. Replace by FUNCTION,
  `text.replace(from, () => to)`, whose return is used literally.
- **A DELETION MUTANT'S REPLACEMENT HAS TO BE LOCATABLE, AND A MUTANT'S DEATH HAS TO BE ITS OWN.** A
  plant written `to: ''` applies and cannot be restored, because an empty needle has no position, so
  the defect stays in the tree and every later run in the campaign carries a red that is not its own.
  Put the mutant's number in a comment. And when a mutant dies, check it died by ITS oracle: in wave
  8 three died by `tsc` or by a spec that reads imports while the mutant changed a call, and one was
  reported ALIVE because the test its label named had been renamed. Read the label before the oracle.
- **Restore a PLANT with the inverse edit, not with `git checkout --`**, whenever the repair it sits
  on is itself uncommitted. A panel lens is told to use `git checkout --` because every change of a
  lens is a plant; a repair pass's changes are not, and on 2026-11-07 that command reverted a finished
  repair along with its plant and the work had to be done twice.
- **`grep -c` counts even in a file grep calls binary.** One raw control byte makes grep print
  `Binary file X matches` and no lines while the count still answers, so a whole verification pass can
  read green over a file it never opened. Seven files in the old core carry such bytes.

## Environment

Windows. ES modules. **Node.js >= 24.2.0 and the floor is not decoration**: 33 guards test
`import.meta.main`, which begins to exist in 24.2.0, so below it they exit 0 having examined nothing.
`engines.node` says `>=24.2.0` with `engine-strict=true`, there is a `.nvmrc`, and each script refuses
with exit 2 rather than passing. If a gate here prints nothing and exits 0, check your Node version
first, and ask the failing process for its own binary rather than the shell:
`npm exec -- node -e "console.log(process.execPath, process.version)"`.

The design gates are plain `.mjs` and still need no install. **There IS a `package.json` at the root**,
with `workspaces: ["packages/*"]`, and this paragraph said there was none deliberately "because its
shape is one of the things the design decides" for the whole time since wave 1 decided it. The code
gates need `npm install`.

**No worktree goes under `C:\Users\abdou`, and that includes the session scratchpad.** A Node 24.1.0
shim lives at `C:\Users\abdou\node_modules\node\bin\node.exe`, resolution walks up, and npm puts it on
the PATH ahead of nvm's, so `npm run check` exits 2 having examined nothing while `node --version` in
the same shell says 24.15.0. The round of 2026-11-04 was run that way by four lenses. Worktrees go in
`C:\lasagna-round` or `C:\lasagna-ai\<node>`. Unlink any junction BEFORE deleting a worktree, or a
recursive delete that follows it takes the real `node_modules` with it, and prefer
`git worktree remove` to a manual delete: on 2026-11-11 two orphan worktrees were still registered,
one inside `.claude/worktrees/` where it duplicated every `find` and `grep` hit in the repository.
