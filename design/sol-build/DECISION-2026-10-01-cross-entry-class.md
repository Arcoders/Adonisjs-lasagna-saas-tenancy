# Decision 2026-10-01: the cross-entry class, and the one message id sol judges instead of reading

`24-layout.md` rule 9 and section 10, and `20-execution.md`'s wave 2 item 5, left one class undecided and
said it had to be decided before wave 2's first golden run makes the nineteen goldens the specification.
A published module of one sol entry names, in a signature, a declaration another entry publishes.
api-extractor analyses one entry at a time and writes each such reference into the referring golden as
`ae-forgotten-export`; `03-abi.md`'s ABI-02 fails a golden carrying that line and refuses a config that
removes it; and `22-manifest.md`'s MFT-07 forbids the barrel re-export that would silence it. Which of the
three gives way was the question, and the user took it on 2026-10-01 with the four decisions of
section B.

**ABI-02's reading of one message id gives way, and nothing else does.** `03-abi.md` gains ABI-08: the
golden gate takes `ae-forgotten-export` out of the report in memory and judges, package-wide from
api-extractor's doc model, the property that id approximated, that every declaration a published
signature reaches is exported by an entry that owns the directory declaring it. A reference to another
entry's type becomes a row of a generated ledger, `etc/sol.cross-entry.md`; a type no entry exports is
refused at every depth in one run. ABI-02's body does not move. No carried row, no barrel and no source
byte changes.

The decision was reached over three rounds of agents on 2026-09-30 and 2026-10-01, twenty-one agents in
all, every claim that moved it run against TypeScript 6.0.3, api-extractor 7.59.1 and Node 24 rather than
read. Round 2 recommended a different route on a condition, and round 3 broke the condition; section D
says why that is not an oscillation.

## A. What is here

- **ABI-08** in `03-abi.md` section 4, the judgement, with the four additions round 3 required and ran
  or specified: the no-item clause, the in-run canary, a stamp over the gate's module closure with a
  register floor, and home names read from the checker. Its closing round, section H, scoped it to a
  package that commits an owner map, made it resolve every reference to its declaration with the
  checker, made `--update` write only after every check passes, and let it admit a doc link another
  entry's declaration answers.
- **ABI-09**, a new invariant for module augmentations, which no golden prints and which round 2 and
  round 3 both found shipping unreviewed types. The closing round widened it: an augmentation stays
  reached from every entry that reached it before, its members are typed by names a golden prints, and
  what it targets is a declared dependency.
- **ABI-01 widened**: each `exports` key's `types` condition is the declaration twin of its `import`
  target, because ABI-08 judges the declarations a config names and a host reads the ones that
  condition names.
- **Two new open decisions** in `03-abi.md` section 9, on release tags and on broken doc links, because
  verify mode fails on all nineteen entries of the committed rows today.
- **Counts corrected** in `24-layout.md` rule 9, section 9 and section 10, in MFT-07, in `03-abi.md`
  sections 5 and 8, and in `20-execution.md` wave 2 item 5.
- **Wave 2 gains five items** and item 7 is measured; **wave 9 gains the bare-process finding** EGR-06
  will meet; **wave 10 gains the step** that brings a satellite under ABI-08.

## B. The decisions the user took on 2026-10-01

1. **The cross-entry class is admitted by ABI-08, the route called P3 in the rounds.** Recommended after
   round 3; the alternatives and what killed each are section D.
2. **Release tags: sol publishes `@public` only, and `ae-missing-release-tag` is set to `logLevel: none`.**
   Written as `03-abi.md` section 9's decision 4. Tagging the 403 sites was declined: it turns 93 carried
   rows into rewritten ones and changes nothing a golden says, since every untagged item prints as
   `// @public`.
3. **Broken `{@link}` tags and doc comments are repaired, not switched off.** Section 9's decision 5. The
   closing round narrowed it the same day: ten of the seventeen link sites name a type another entry
   publishes, a host's editor follows each of them, and api-extractor reports them only because it analyses
   one entry at a time, so they stay links and ABI-08 admits their messages. The rest are repaired. The
   carried rows the repair touches gain a reason word for a doc-comment repair in the commit that repairs
   them, which is wave 2's. Until then `CARRY-MANIFEST.md` says `carried` for files whose doc comments wave 2
   will change, and the vocabulary of thirteen reasons in `build-carry-manifest.mjs` is not widened by this
   record; wave 2's carried-diff check is what refuses such a file as `carried`, and section I names it.
4. **The Router and request augmentations move with `RouteScopeCallback` into one module `.` owns.**
   Forced by measurement rather than chosen: moving the augmentations alone leaves the callback in an
   unpublished module and a host still fails. It executes wave 2's item 7, which already owed the move.
5. **Sol ships no `declare global`, no triple-slash `path` reference and no `imports` field.** Taken because
   each is a route by which a type reaches a host that no gate reads by declaration,
   and none appears in the frozen package today.

Section 9's decision 1 of `03-abi.md`, whether the 45 unnameable types are fixed in one pass or kept on a
shrinking allowlist, is **not** taken here. On sol's committed rows that class is 25 declarations in rule
9's ten modules, and wave 2's order takes it to zero before the goldens are committed, which answers the
decision for sol's own tree in practice; the record says so and leaves the decision where it is.

## C. The class, measured

**46 (entry, name) pairs over 30 names from 10 of the 19 entries**, with `TenantModelContract` named from
six entries besides its home. The documents said 42 over 26 from 12, `TenantModelContract` from seven,
and that figure came from a reading that applied each row's entry to every declaration of its file and
ignored three things the rows carry: the seams, `configure.ts`'s split and the two crosswalk splits.
Under the rows as committed, four pairs leave and eight arrive, all eight inside the two split files, and
"seven" counted the home. Observed three ways that agree: a TypeScript checker engine over the 348
declaration files tsc 6.0.3 emits for the frozen package, api-extractor 7.59.1 over a nineteen-entry
simulation built from those declarations with the rows' rewrites applied (19 of 19 entries agree: 59
forgotten names, 46 cross-entry and 13 closure), and the P3 gate's own ledger, equal to the engine's 46
by (entry, name).

**Three of the 46 are value positions**, class heritage: `TenantAuditLog extends BackofficeBaseModel`, and
`AuditLogDestinationRegistry` and `IsolationDriverRegistry` extending `ExtensionRegistry`. Two of the 46
exist only because `ExtensionRegistry`, default-only at `src/services/extension_registry.ts:34` of the
frozen tree, gains the named export MFT-07 forces; without it both are closure pairs.

**Rule 9's closure is 13 first-layer pairs**, 17 module edges into 10 unpublished modules, reproduced
exactly, and **25 declarations covering 30 pairs at every depth**. Resolving it as rule 9 is written grows
the cross-entry class to 55 or 57 pairs, because a module that moves up turns its closure pairs into
cross-entry ones.

**The 45 of `design/core-readiness/DEMANDS.md` are the other class**, types no frozen subpath exported at
all, and `24-layout.md` section 10 called them "such types". Over the frozen twenty goldens the 149
diagnostics wave 0 captured are all `ae-forgotten-export`: by declaration, 91 are cross-entry pairs over
62 names, and 47 declarations at the first layer, 52 in the whole closure, are the unnameable class.

**The design adds more on purpose.** `03-abi.md` section 3 publishes `ScopedTransaction` and its siblings
from `/types` while `/isolation`'s `backoffice.table` takes them, so the class is structural and an answer
shaped as a shrinking allowlist would be wrong in kind.

## D. The routes, and what decided between them

**What the tools do, observed.** api-extractor 7.59.1 decides that a module is external from TypeScript's
`isExternalLibraryImport`, not from the specifier (`ExportAnalyzer.js`, `#isExternalModulePath`), so an
import of the package's own name is local and changes nothing: rewriting 112 bindings of the frozen
declarations to self-name specifiers left all twenty goldens byte-identical. Taking the id out of a
config's report disarms the control as well, because a type no entry exports then leaves the golden
exactly as a cross-entry one does. And api-extractor exits 0 on a forgotten export in verify mode as well
as in `--local`: only ABI-02's golden scan sees one.

- **Self-name imports in source (P1)** rewrite 33 carried rows, and routing value imports through another
  entry's barrel made `.`, `/testing` and the provider throw `booted` in a bare process. Not taken.
- **Derived re-exports (P2)** publish 111 to 139 pairs where 46 are needed, grow the goldens by 43 per
  cent, and make the editor offer `.` or `/testing` as a type's import path, a path that can then leave
  without a date. Rejected by the host lens in round 1.
- **The declaration rewrite (option 4)**, found independently by all three judges of round 1, rewrites
  only the emitted `.d.ts` so a cross-entry reference names its home entry's subpath, and routes
  api-extractor through a `paths` mapping over the workspace link, which it treats as external. It gives
  the best goldens and removes satellites' TS2883. Round 2 recommended it on one condition, that its
  keystone rule L1 (a relative specifier in an owned declaration file may not reach a file no entry owns)
  survive attack. Round 3 broke L1 twice, observed: a `package.json` `imports` specifier is invisible to
  it and brings back the api-extractor abort that names the wrong symbol, and a triple-slash reference to
  an unowned module carrying `declare global` ships a type no entry exports with every rule green. It also
  found option 4's correctness living in its release path, where this repository's `.npmrc` sets
  `ignore-scripts=true`, so the `prepack` it relied on never runs, and a satellite that compiled against
  one release fails with TS2883 on the next. The route rests on undocumented api-extractor behaviour and
  on three TypeScript installations. Not taken.
- **The pre-rewrite hybrid** dominates option 4 as first built but not option 4 with its fixes, and its
  toolchain exposure is the union of both. Not taken.
- **P3, taken.** Round 3's worst finding against it was one line that skipped a first-layer name the doc
  model carried no item for, which a same-version api-extractor trimming `@internal` turned into an
  unexported type shipping green. The replacement clause was run: it refuses that plant and round 2's
  trim hole, the null stays green, and the self-test passes 62 of 62 in 305 seconds.

**Why this is not an oscillation.** Round 2's recommendation was provisional on a named condition, and it
named the tiebreaker if the condition failed: satellite friction against toolchain upkeep. The condition
failed on real tsc output, and on the tiebreaker P3 already led. Three rounds ran, which is the ceiling
this repository keeps, so no fourth panel follows; the closing round below is the record's own.

**What P3 costs, said plainly.** A satellite whose inferred export names a sol type must annotate it and
import the type from its home entry, and TypeScript's message points it at the wrong entry; that is
permanent. One golden does not say a bare name belongs to another entry, and only the ledger does. The
stamp can be typed. The gate grows to about 1670 lines and its self-test takes five to sixteen minutes.

## E. Findings that hold whatever was chosen

1. **Named exports: 50, not 37.** MFT-07's mechanism governs every module in an entry's directory, and
   37 counted placed symbols. The thirteen more are `configure`, `HealthService`, `ExtensionRegistry` and
   the ten modules of the `PluginException` family; 34 of the 50 export nothing else; 45 are `carried`.
2. **Verify mode fails on all nineteen entries** of the committed rows: 405 `ae-missing-release-tag`,
   26 `ae-unresolved-link`, 113 to 129 `tsdoc-*`. Nothing in wave 2 anticipated it. Section B items 2
   and 3.
3. **The api-extractor pin is a range**, `^7.58.9`, while ABI-08 reads a doc model only at the exact
   version the root `package.json` pins. Pinning moves one lockfile line.
4. **MFT-07's scan reads barrels only**, so a module inside an entry's directory can re-export from
   outside it. Without the `re-exports` rewrite of `built_in_checks`, thirteen doctor checks decision 3
   of 2026-09-25 withdrew publish through `/health`. ABI-08's ownership clause is what refuses it, and
   MFT-07's body does not move for it.
5. **ABI-01 did not tie a key's `types` condition to its runtime target**, so a golden could describe a
   file hosts do not read.
6. **An unresolved relative specifier, and a bare specifier to an ambient module the package declares,
   print in a golden with no diagnostic**, and a host reads the type as `any`. ABI-08's golden import-line
   rule refuses both.
7. **The Router and request augmentations reach no shipped declaration** under the committed rows: a host
   importing only `.` gets five TS2339. Section B item 4 and ABI-09.
8. **Four carried modules throw `booted` in a bare Node process**, `install_tenant`, `uninstall_tenant`,
   `tenant_logger` and `health/routes`, so EGR-06 is red on `/jobs`, `/observability` and `/health` the
   day it lands in wave 9, and EGR-06 appeared in `20-execution.md` under no name. Named in wave 9.
9. **Two messages of the committed gate are wrong.** `disarmed()` says a `default` override empties every
   golden, which it does not under 7.59.1, and a verify failure caused only by warnings prints
   "extraction failed (0 error(s))".
10. **A tool that rewrites api-extractor's `messages` in memory must spread the merged object and never
    delete it**: `loadFile` merges the bundled defaults, and deleting the block dropped seven forgotten
    exports to none. ABI-08's mechanism says so.
11. **A split can strand an importer**: in the simulation `events/unpublished/dependency_degraded` kept
    importing `FailurePolicy` from its old home after the `types/config` split. On real source tsc reports
    it; the carry has to re-point such importers.
12. **A plugin satellite's provider, `export default definePlugin({...})` importing only `/plugin`, fails
    declaration emit with TS2883** once rule 9 sends `SatelliteProviderConstructor` up to `/sdk`, where the
    frozen `/plugin` re-exported it and MFT-07 now forbids that. Wave 2's item 11.
13. **`luxon` ships no declarations, and `@types/luxon` was never a dependency of the package**, so a host
    without it reads every `DateTime` in `TenantModelContract` as `any`, in the frozen tree as in sol.
    Wave 2's item 8 declares it, and ABI-08's import-line clause resolves a bare specifier's declarations.

## F. The documents corrected

- `03-abi.md`: ABI-01's Mechanism and Mutant; ABI-08 and ABI-09, new; section 5's third bullet; section
  7's second bullet and two new lines; section 8's third bullet; section 9's decisions 4 and 5, new.
- `22-manifest.md`: MFT-07's count sentence, after the 2026-09-22 measurement, which stays as it was.
- `24-layout.md`: rule 9's last paragraph, section 9's named-export sentence, section 10's second
  paragraph.
- `20-execution.md`: wave 2's item 5 rewritten, item 7 measured, items 8 to 12 new; wave 9's EGR-06
  paragraph and wave 10's owner-map paragraph, new.
- `invariant-bodies.hash.json`, through `--record`, for ABI-01, ABI-08, ABI-09 and MFT-07. ABI-02 does
  not move.
- `check-invariant-ids.mjs`, two exemptions with their reasons, for the TypeScript diagnostic codes
  `03-abi.md` and `20-execution.md` now quote.

## G. Evidence

The three rounds ran in the session scratchpad and are **not** committed as a census; every figure above
is observed by a script there, and none is held by a gate here. The measurement engine, the nineteen-entry
simulation, the P3 gate with the no-item clause and its 62-case self-test, the option 4 harness and every
attack's plants and logs are there, with a verdict for each round. Whether the engine and the pair list
should be committed under `_evidence/` with a scanner's provenance, which the fence would then hold, is
named in section H rather than done here.

## H. The closing round

**Behaviour-only closing round, 2026-10-01.** Forbidden to its lenses: wording, counts, citations, prose
quality, naming, specs and tests, evidence scripts, doubles. Four lenses over a frozen snapshot of this
change, a second worktree with the record's patch applied and nothing committed, each writing only in its
own scratch directory: one told to break ABI-08 as written, with the round-3 prototype gate and the
nineteen-entry simulation; one given a satellite author's side; one given a strict host's side; and one
given the side that the record made sol, wave 2 or a gate worse off. Two findings were re-run here before
their repair, 2 and 14, and every other one was read in the lens's own log before its repair was written.
They raised 16 numbered findings, three of them one defect, which three lenses found independently.

1. ABI-08 judged every package, but its owner map and the layout table it is held against are sol's, so
   every satellite package is refused permanently and no golden is ever written for it, whatever map it
   carries; and the obvious repair, skipping the judgement while still stripping the id, would let a
   satellite ship a type no entry exports. **Confirmed**, blocking, observed by the satellite lens over a
   flat and a frozen-shaped satellite. ABI-08 now judges a package only when it commits an owner map held
   against its own layout table, and a package without one keeps `ae-forgotten-export` in its report under
   ABI-02; wave 10 names the step.
2. The canonical plugin provider, `export default definePlugin({...})` importing only `/plugin`, fails
   declaration emit with TS2883 where the frozen tree compiles it, because `SatelliteProviderConstructor`
   moves up to `/sdk` and MFT-07 forbids the re-export the frozen `/plugin` carried. **Confirmed**, major,
   re-run here with tsc 6.0.3: the frozen provider exits 0, sol's exits 1 with TS2883, and the annotated
   one exits 0. Wave 2's item 11 gives the facade a return type `/plugin` owns, with a satellite fixture,
   and section 7 of `03-abi.md` gains the acceptance.
3. Decision 5's code-span repair turns cross-entry links that navigate in a satellite author's editor into
   inert text. **Confirmed**, minor, observed with the TypeScript language service. Decision 5 is narrowed
   and ABI-08 admits a link the checker resolves to another entry's declaration.
4. The same defect as 1, from the lens with the worse-off side, over a satellite built three ways, among
   them crypto's real barrel shape. **Confirmed**, blocking, the same repair.
5. The same as 3, from the same lens, observed over a two-entry package installed into a host.
   **Confirmed**, minor, the same repair.
6. ABI-08's stamp digests a closure read with `carry-readers.mjs`, which lives in the design bundle, so a
   design commit that repairs that reader turns the code cadence red until the gate's self-test runs again.
   **Refuted** as a defect. The behaviour is real and intended: the reader decides the stamp's subject, a
   change to it owes the re-proof, which is the lesson of rule 12 that an instrument is a closure, and the
   gate reads the design bundle already, since it holds the owner map against `24-layout.md` section 3.
   Its cost, a red cadence for one self-test run, is stated here.
7. Moving the Router and request augmentations into a module `.` owns takes `request.tenant()` away from
   every program that imports `/plugin` without `.`, which typechecked in the frozen tree and under the
   committed rows, with every gate green afterwards. **Confirmed**, major, observed by the host lens entry by
   entry. The module declaring `TenantRequestMacroSpec` imports the moved file with no clause, ABI-09 holds
   an augmentation reached from every entry that reached it before, and a second acceptance host imports
   only `/plugin`.
8. The same as 3, from the host lens, over the frozen package and the simulation. **Confirmed**, minor,
   the same repair.
9. The moved Router augmentation still targets `@adonisjs/http-server`, which sol does not declare, so an
   isolated install gets TS2307 inside sol's declarations and loses `router.tenant()`, as the frozen tree
   does. **Confirmed**, minor, not a regression, observed over a strict layout. Item 7 spells it against
   `@adonisjs/core/http`, observed with zero errors, and ABI-09 requires a declared dependency.
10. A change to the signature of `router.tenant()` or `request.tenant()` leaves every golden byte-identical,
    so ABI-05 never sees it and a host's routes stop compiling across a minor. **Confirmed**, minor,
    observed: `.`'s golden was byte-identical after the move. ABI-09 requires each member to be typed by a
    name some entry publishes, which a golden prints.
11. An unexported enum named only in a const initializer ships green when the entry also names a namesake
    another entry publishes, because api-extractor analyses no initializer and the doc model's reference
    token carries no file, so a comparison by declaration resolved through the model agrees with itself.
    **Confirmed**, major, observed green after `--update`, with a host getting TS2339 and TS2345; the
    committed rows carry no enum. ABI-08 now resolves every first-layer reference to its declaration with
    the checker and compares file and name.
12. The same defect as 1, from the lens told to break ABI-08, over a crypto-shaped and a flat satellite, 23
    violations each. **Confirmed**, blocking, the same repair.
13. A correct cross-entry reference to an enum in a const or property initializer is refused by the no-item
    clause with a message that names no cause. **Confirmed**, minor, observed. The checker resolution
    ledgers it, and the message names the initializer and the annotation that resolves it.
14. A bare specifier to `luxon` passes the import-line clause, and a host without `@types/luxon` reads every
    `DateTime` in sol's signatures as `any`. **Confirmed**, minor, re-run here: the host without it exits 0
    over a deliberate wrong member, the control exits 2. The clause now resolves a bare specifier's
    declarations as a host does, and wave 2's item 8 declares `@types/luxon`.
15. `--update` wrote goldens before the import-line clause, ABI-02's scan and the agreement refused them,
    leaving `etc/` and the ledger out of step in the working tree. **Confirmed**, minor, observed. Reports
    go to api-extractor's temporary folder and reach `etc/` only when every check passes.
16. A namespace's `export import` alias publishes an unowned directory's type through an owned entry with
    the gate green, because api-extractor models no import-equals declaration. **Confirmed**, minor,
    observed. ABI-09 refuses an `import ... =` declaration in a shipped declaration.

The lenses with an assigned side judged the record as first written worse off for every package after
sol, on finding 1, and for a plugin satellite on finding 2; the host lens judged a full AdonisJS host no
worse off than the frozen tree and better off than the committed rows. The lens told to break ABI-08 found
no false positive on the carried tree: the green simulation stays green with 66 ledger rows once rule 9's
remedy is applied. **The repairs above are written into the invariants and wave 2 and were not run against
the prototype gate**: each is a mutant ABI-08's or ABI-09's block lists, and wave 2's gate plants it.

## I. What is left, named

- **The repairs of the closing round, planted.** Section H's repairs are design text until wave 2 builds
  the gate, and each has a mutant in the block that wave 2's self-test must watch go red.
- **The behaviour-only closing round's own finding 6**, refuted as a defect, leaves its cost: a design
  commit that repairs `carry-readers.mjs` turns the code cadence red until the gate's self-test runs.
- **`03-abi.md` section 9's decision 1**, which stays open.
- **The carried rows the doc-comment repair turns `rewritten`**, with the reason word it adds, in the
  wave 2 commit that repairs them; wave 2's carried-diff check refuses them as `carried` until then.
- **The wave 2 code**: the pin, `packages/sol/entry-directories.json`, the gate with ABI-08 and ABI-09,
  ABI-01's clause, the two messages, the release-tag settings, the fifty named exports, the doc-comment
  repairs, the Router move with `RouteScopeCallback`'s row in `03-abi.md` section 3 and its ABI-04 reason.
- **EGR-06's four bare-process modules**, wave 9's choice.
- **The evidence**: whether the measurement engine and the 46-pair list are committed under `_evidence/`.
- **Nothing here has run on a carried tree.** The claims rest on a nineteen-entry declaration simulation
  and on small real-source packages, and wave 2's first golden run is the oracle for the rest.
