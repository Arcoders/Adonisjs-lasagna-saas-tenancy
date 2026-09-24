# DECISION 2026-09-24: the ground the 368 verdicts stand on

`INSTRUMENT-2026-09-21-carry-manifest.md` landed `CARRY-MANIFEST.md` with 368 rows and none of them
decided, and named the verdicts as the commit that follows it. This is not that commit. It is what a
pass at the verdicts found underneath them: a column that cannot be derived from anything committed,
a vocabulary that folds two decisions into one word, an invariant whose two halves decide different
subjects, and a census that was wrong about thirteen files in the direction that deletes live code.

Four adversarial derivations of the decision procedure were run over the same 27-file sample of hard
cases, each audited by a different lens told to argue it produces wrong rows, and the audits agreed
on where the procedure breaks. The user took four decisions on 2026-09-22 and this record executes
three of them; the fourth, sol's `src` layout, is the commit after this one, because it is an
authority in its own right and 368 destinations hang off it.

## A. What is here

- The carry census, repaired at the root and re-derived. Thirteen files it called reached by nothing
  are reached, and one of them is the provider's entire shutdown path.
- `departs`, the fourth verdict, with the seven packages wave 10 builds as its closed destination set.
- MFT-07 extended from `/sdk` to every published entry, with the cost measured in files.
- Five corrections to four committed documents, each measured rather than reasoned.
- Rule 11 of `check-evidence-corpus.mjs`, which is the price of the census repair being honest.

What is NOT here: any of the 368 rows. `UNROWED_CEILING` is still 368 and the ceiling only shrinks.

## B. The four decisions the user took, and what each one cost

**1. The layout of `packages/sol/src` is by subsystem, and it is written down before any row.** Not a
mirror of the frozen tree and not one directory per entry point. The audits established that the
destination column rests on nothing today: three of the four derivations read a layout off
`anchor-debt.json`, whose own header says its rows are anchors "whose file is not there yet, each
named with the wave that fills it", so its 28 paths are files later waves write and not places
carried files land. One derivation built roughly 300 destinations on an illustrative path inside a
closing-round finding whose own fields read `"refuted": true`. The layout lands in the next commit.

**2. `departs` is a fourth verdict.** Section D.

**3. Published surface with no measured demand is withdrawn**, and the first host that asks re-opens a
name. 142 of the 368 rows have nothing forcing an entry, 123 published with no crosswalk row and 19
published only from an entry `03-abi.md` deletes. This is the direction the design already argues:
sol publishes 136 symbols against core's 634, and `/services` accumulated 158 symbols nobody imports
precisely because nothing ever said no. The generator counts and prints every withdrawal, so the
decision is visible per row rather than implied by an absence.

**4. MFT-07 extends to every published entry with no exception.** Section E.

## C. The census called thirteen live files dead, and the readers left the scanner

**Observed**, re-derived read-only against the frozen tree and reproduced in a clone. The census
committed on 2026-09-21 carried 21 files as reached by nothing at all, and thirteen of them are
reached. Three causes, and each is a class rather than a case:

1. The specifier expression was `[^'"\n]*?`, which cannot cross a newline, so a multi-line import
   block was invisible. `src/providers/installers/isolation_wiring.ts:3-7` imports three symbols from
   `services/isolation/rls_boot_probe.js` across five lines, and the probe read as an orphan.
2. No dynamic specifier was read at all. `src/providers/multitenancy_provider.ts:88` and `:91` load
   `./shutdown_handles.js` and `./shutdown_caches.js` with `await import()`, which is the provider's
   whole shutdown path, and both read as orphans.
3. A file reached by NAME was a leaf. The 37 modules `commands.json` names were marked and their own
   imports were never walked, so the support modules of six ace commands read as reached by nothing.

A carry taking verdicts from that column would have dropped the provider's shutdown path, the RLS
boot probe the isolation wiring calls, the read-only connection builder, the plugin sandbox and the
metrics rollup.

**The repair is the move and not the expressions.** The three readers now live in
`design/sol-build/carry-readers.mjs` with 33 self-test cases, three of which are mutants of the three
defects above. Inside `_evidence/carry-surface.mjs` they could not be imported at all, because that
file calls `declareCorpus` at the top and it chdirs or exits, which is why the closing round of
2026-09-21 correctly took the `export` keyword off them. What that repair left standing is worse than
what it removed: three regular expressions deciding the reach column of 368 rows with no way to plant
a defect in one and watch a run go red. `take-census.mjs` is the precedent, and the shape is the same.

**Measured after the repair:** published 227, named 54, internal 74, chained 5, orphan 8. Thirteen
files moved class and none of them is dead. The eight the census now calls unreached are `index.ts`,
`src/commands/commands.json`, `src/commands/index.ts`, three doctor modules read only by specs, and
the two unreferenced stubs of section F.

**A fifth reach word, `chained`.** A file reached only because a module `commands.json` names imports
it was in the same word as a file nothing reaches, which is the conflation one level down from the
one `carry-surface.mjs`'s own docblock argues against. Five files were sitting in the word a carry
reads as dead code. The census gained `namedReach` and `build-carry-manifest.mjs`'s `reachOf` reads
it, so the distinction is a measurement rather than a reviewer's memory.

**And the census now reads a third default form**, `const X = ...` followed by `export default X`,
which is how this corpus writes a doctor check. That closes by measurement the debt section H of the
instrument record left for wave 2 to decide by hand: `pgvectorExtensionCheck` was the one placed
symbol no census row attributed to a file, and zero placed symbols are unattributed now.

**Rule 11 of `check-evidence-corpus.mjs` is what keeps the move honest.** A module a scanner imports
from outside `_evidence/` carries its own `--self-test` and it passes. Without it the repair would
have traded an untestable reader for an unwatched one, because nothing in this bundle enumerates
`design/sol-build/*.mjs` and `check-generators-honour-check.mjs` discovers generators by the name
`build-`. The rule is driven through `inspect` and not through its own function, which is what
finding 6 of the round of 2026-09-21 cost to learn. Rule 8 grew the same reach for the same reason:
it read one file while the arrangement had become two deep, so a writer one import away would have
been reported as a clean scanner.

## D. `departs`, and why three verdicts were an R6

The generated table defined `dropped` as "Nothing lands. The file's absence is the decision", and the
closed set's own comment read "a row naming anything else is a violation, not a fourth verdict". Two
different decisions were inside that word: a file nothing needs any more, and a file that lands in
one of the seven packages wave 10 builds. Roughly sixty rows are the second kind and twenty of them
are decided outright by `CROSSWALK.md`, which already sends their symbols to
`@adonisjs-lasagna/metrics` and its siblings.

That is `01-diagnosis.md`'s R6 shape, an absence conflated with a value, committed inside the
instrument built to keep it out. The cost of leaving it was not tidiness: wave 10 names seven
packages and says nowhere that their code comes from the frozen tree, while wave 11 says in one
clause that it carries each workspace across. With three verdicts, wave 10 re-derives
`02-boundary.md`'s membership test from nothing.

A departing row names a PACKAGE and not a path, because wave 10 has not decided any of those
packages' layouts and a path here would be this table inventing one. `SATELLITES` is the closed set
of seven, written from `20-execution.md`'s wave 10 and `02-boundary.md` section 5, and held against
`CROSSWALK.md` so that a satellite added to the design and not to the constant is a red run. Nine
self-test cases cover the verdict, including the two rules that must NOT fire on it: a package name
is not a path, so six files leaving for one package is the expected shape and not a carry writing two
files to one place.

**And `withdrawn` was three decisions in one number.** It counted every published file whose row said
`unpublished`, which swept in the dropped rows and, once `departs` existed, the departing ones, under
a sentence calling it "a withdrawal of published surface". A file that leaves for a satellite
withdraws nothing from sol: it was never sol's. The two are counted apart now.

## E. MFT-07, and the 36 modules the widening costs

`22-manifest.md`'s MFT-07 said two things. Its Statement scoped the rule to `/sdk`; its Mechanism was
written over "a published entry's directory" and failed a barrel "when a barrel carries a named
export or an `export { x } from`". Both halves are committed, both were green, and nothing reported
the disagreement, because `check-barrel-covers-modules.mjs` does not exist yet and no gate in this
bundle reads MFT-07 at all.

**Observed** against the committed census and `CROSSWALK.md`: 175 of the 368 files declare a default
export, 135 placed symbols land at a sol entry, and **36 of those 135 are exported only as a default
binding**. `export *` does not re-export a default binding. The 36 include all fourteen placed events,
seven exceptions, `InstallTenant`, `UninstallTenant`, `HookRegistry`, `AuditLogService`,
`WormLedgerWriter`, `TenantAuditLog`, `DoctorService` and `pgvectorExtensionCheck`. The frozen
`/events` barrel writes 20 of its 31 lines as `export { default as X } from` and `/exceptions` writes
18, which is exactly the spelling the scan fails, so those barrels cannot be carried and satisfy the
rule at the same time.

The user took the wide form with no exception. Each of those 36 modules gains a named export in wave
2 and its barrel becomes `export *`. The cheaper option, an exception permitting
`export { default as X } from` for a default binding, was refused because it leaves two barrel forms
in one package and makes the second half of the scan unenforceable, which is the half that stops a
barrel being converted back into a hand list.

The count is 36 and not the 35 the derivation pass reported, and the difference is
`pgvectorExtensionCheck`: it became attributable only when the census learned the third default form
in section C. A number measured against a broken instrument is a number, and this one moved by one.

## F. Five corrections to four committed documents, each measured

**One. `03-abi.md` section 3's `.` row did not carry `configure`.** Read at
`node_modules/@adonisjs/core/build/commands/configure.js:55` and `:119-120` of the frozen monorepo:
the command does `this.app.import(packageName)` and then reads `packageExports.configure`, warning
"the module does not export the configure hook" and publishing nothing when it is absent. There is no
fallback to the `adonisjs.configure` field of `package.json`, which that file never reads. The frozen
package carries the re-export at `src/index.ts:160` with the same reasoning beside it, written after
commit `4dfdae9`, whose message reads "Four defects, none caught by the 46 gates" and whose first is
that the root barrel never exported `configure`. Without this row, sol's first quickstart command is
a silent no-op, which is the defect class the provider subpath already cost this programme once.

**Two. `03-abi.md`'s `/services` sentence named five destinations and the crosswalk uses seven.**
`CROSSWALK.md` sends eight `/services` symbols to `/sdk`, among them `resolveTenantRepository`,
`HookRegistry` and `consumeRateLimit`, and one to `/types`. `src/services/` is 117 of the 368 files,
so that sentence is the main entry rule for a third of the carry manifest. Both artefacts were gated
and both were green, and nothing held the prose against the table. `/internal`'s sentence named three
and the table uses four, the fourth being `mapWithConcurrency` at `/sdk`.

**Three. `20-execution.md` section 6 said wave 2's artefact is seventeen goldens.** The wave's own
body says nineteen, `03-abi.md` section 3 lists nineteen and `build-carry-manifest.mjs`'s
`ENTRY_FLOOR` is 19. The correction of 2026-09-21 reached the body and not the table, and the number
no gate reads is the one that stayed wrong.

**Four. `00-foundation.md` said `SATELLITE_BUNDLES` is the home for six of its seven entries.** The
frozen map at `configure.ts:78-99` has six keys, `audit`, `feature_flags`, `webhooks`, `branding`,
`metrics` and `quotas`, covering nine migration templates, and `02-boundary.md` section 6 spends a
section arguing audit is the one that cannot leave. Five leave with eight templates. Read literally,
the old sentence emptied the map of the bundle that publishes `create_tenant_audit_logs_table.stub`,
which is the migration the audit floor sits on.

**Five. `CARRY-MANIFEST.md` said 282 rows have no guidance of any kind.** The count read only
guidance toward a sol entry and ignored the files whose symbols the crosswalk sends OUT of the
package, which is guidance of the strongest kind: it says the file does not land in sol at all. The
honest split is 87 toward an entry, 20 toward a satellite, one file in both, so 106 guided and 262
undecided.

## G. What this commit does not do, named with the commit that picks it up

- **The layout of `packages/sol/src` is not written.** It is the next commit, and no verdict row can
  be taken before it, because the destination column has no authority until then.
- **The 368 rows are untouched** and `UNROWED_CEILING` is still 368.
- **`packages/sol/package.json` cannot ship what any carry lands.** It declares `files: ["build"]`, a
  build of `tsc` alone, one `exports` key and no `adonisjs` block, against the frozen package's
  `files: ["build","stubs"]`, twenty keys, `adonisjs.configure` and an explicit copy of
  `commands.json` into `build/`. As things stand a stub landed under `packages/sol/stubs/` reaches no
  host and `commands.json` never reaches `build/`, so all 37 ace commands fail at first use. This is
  wave 2's to fix and it is named here so that it is a work item rather than a discovery.
- **`02-boundary.md` is landed by no wave.** `BND-` appears zero times in `20-execution.md` and zero
  times in `anchor-debt.json`, so BND-01, the one rule that would refuse a satellite module sitting
  inside sol, can never go red. That is the R4 shape this bundle exists to delete, reached from the
  design side, and it is the reason neither answer to the `departs` question had a gate on it. It
  needs a wave and an anchor, and the decision is the user's.
- **Six anchor collisions stand.** `anchor-debt.json` gives `packages/sol/src/isolation/tenant_adapter.ts`
  to wave 3, `rls_boot_probe.ts` and `backoffice_table.ts` to wave 4, `observability/resilience.ts` to
  wave 6, `metering/types.ts` to wave 7 and `egress/safe_fetch.ts` to wave 9, while wave 2 carries or
  rewrites the frozen files those paths name, and MTR-07 is landed in wave 2 by name while its two
  ledger rows say wave 7. The generator refuses such a row outright, so each is a red row the layout
  commit has to resolve: either the ledger's wave means the wave that creates the file, or the carry
  lands elsewhere.
- **The two unreferenced stubs are still undecided**, and the measurement is now sharper than the
  instrument record's. `create_worm_ledger_table.stub` is named by nothing in the whole of
  `packages/core`, including specs and documentation, while `src/services/worm_ledger_writer.ts:26`
  declares `WORM_LEDGER_TABLE = 'worm_ledger'`, the writer publishes through `/internal` and
  `packages/crypto` consumes it. The one application that needed the table wrote the migration by
  hand, at `apps/rental/database/migrations/backoffice/0020_create_worm_ledger_table.ts`. So it is a
  live defect in the frozen tree and not a retirement. `widen_tenant_audit_logs_actor_id_to_text.stub`
  is a different thing: `create_tenant_audit_logs_table.stub:20` already ships
  `table.string('actor_id')`, so a fresh install never needs it and only a host installed before that
  change does, and nothing publishes it or mentions it. The verdicts commit owes both a row.

## H. The closing round

**Behaviour-only closing round, 2026-09-24.** Forbidden to its lenses: wording, counts, citations,
specs, evidence scripts. Every finding below was reached by running something, and the fixes were
written after the finding was reproduced.

**9 numbered findings, three of them blocking, and every blocking one is in a mechanism this commit
wrote.**

1. **The self-test's own fixture stopped being faithful the moment a scanner grew a sibling**
   [mutant] **Confirmed**, blocking, reproduced. `check-evidence-corpus.mjs`'s `make` copied
   `_evidence/` alone into a scratch tree, so every spawn in its self-test died on
   `ERR_MODULE_NOT_FOUND` the moment `carry-surface.mjs` imported `../carry-readers.mjs`, and the
   null mutant, whose whole job is to prove that every red below it is the rule and not the copy,
   went red for a reason that was the copy's. Fixed by deriving the set of files to copy from the
   scanners' own imports rather than listing them, which is the shape `check-anchors.mjs` and
   `check-peer-ranges.mjs` both already use: derive the expected set from the source of truth, then
   fail on divergence.

2. **Rule 8 read one file while the arrangement had become two deep** [assigned side] **Confirmed**,
   blocking. The lens argued that moving the readers out of `_evidence/` reopens the write the fence
   spent two commits removing, and the argument survives in one half: a writer imported by
   `carry-readers.mjs` is a writer the scanner reaches, and a source rule reading only the scanner
   would have reported it clean. Rule 8 follows a scanner's relative imports one level now, with
   four cases and a null mutant. The other half does not survive being run: rule 9 fingerprints the
   corpus and the tree around every spawn, so a write that actually happens on the `--print` path is
   caught whatever module holds it.

3. **The repair would have left the readers outside every gate in the bundle** [R4] **Confirmed**,
   blocking. Nothing enumerates `design/sol-build/*.mjs`, and `check-generators-honour-check.mjs`
   discovers generators by the name `build-`, so `carry-readers.mjs --self-test` would have been a
   test nobody runs. That is the same shape as the export the closing round of 2026-09-21 removed
   from this very scanner, inverted: untestable became unwatched. Rule 11 is the fix, and it is
   driven through `inspect` rather than through its own function, because finding 6 of that round
   measured that a self-test calling a rule proves the rule works and says nothing about the rule
   being reached. Watched red with a defect planted in the readers, restored, watched green.

4. **The first assertion about `stripComments` was wrong and the code was right** [executor]
   **Refuted**, and worth keeping. Two self-test cases asserted literal output for a stripped line
   comment and failed, and the property they were reaching for is that every offset survives, which
   the walker already guaranteed. Rewritten as length and line-count preservation, which is what a
   later expression actually depends on. A test written against a literal is a test that breaks when
   the implementation is right.

5. **`--print` cannot re-derive a census that already exists, so the repair needed a rebirth**
   [executor] **Confirmed.** `carry-surface.mjs --corpus <dir> --print` compares and reports DIFIERE;
   it prints no payload, because the payload path is the birth path. Re-deriving after a scanner
   repair means deleting the committed census and running `take-census.mjs`, which is the sanctioned
   path and leaves the whole change in one reviewable diff. Recorded because the refusal is correct
   and its message does not mention this case.

6. **The number 35 was measured against the broken instrument** [R6] **Confirmed.** The derivation
   pass reported 35 default-only placed symbols. Re-measured after the census learned the third
   default form, it is 36, and the extra one is `pgvectorExtensionCheck`. Nothing in the pass was
   wrong except its input, which is the argument for repairing the census before taking any row.

7. **`withdrawn` counted three decisions in one number** [R6] **Confirmed.** It swept dropped rows
   into a count whose sentence calls it a withdrawal of published surface, and `departs` would have
   made it four. Split, and both halves print.

8. **The record's own citation form did not resolve** [gate] **Confirmed.**
   `check-record-closing-round.mjs` reads provenance as one of ten verbs followed by a date, and
   MFT-07's edit opened with "Widened from `/sdk` on 2026-09-22", which is not one of them, so the
   gate reported an invariant change naming no record. Rewritten as `Extended 2026-09-24`. The gate
   working on the document describing it.

9. **The ledger that exists to make an invariant's edit visible hid it in a 396-line reformat**
   [gate] **Confirmed**, and it fired on the first rewrite this commit needed.
   `check-record-closing-round.mjs --record` wrote `JSON.stringify(next, null, 2)` over a file
   committed at one space, so rewriting the ledger after MFT-07 moved produced 198 insertions and
   198 deletions with the single changed hash buried inside them. That file's own header says an
   invariant's edit is "a diff a reviewer sees outside the document", and a whole-file reformat is
   the one thing that makes such a diff unreadable, so the mechanism defeated its own stated purpose
   on the day it was first exercised after the drift. Fixed by rendering the ledger in the shape the
   committed file has, and the rewrite is one line now. The root fix is the case beside it: the
   self-test round-trips the committed ledger through the writer and fails on the next drift, rather
   than trusting the next author to notice a large diff.

**What the round could not test.** Whether any of the 368 rows will be right, because none is taken.
Whether the layout the next commit writes will place the frozen tree, which is that commit's own
round to run. And whether `namedReach` is complete, since a specifier assembled from parts is still
invisible to every reader here, which `carry-readers.mjs` states as a limit rather than measuring as
an absence.
