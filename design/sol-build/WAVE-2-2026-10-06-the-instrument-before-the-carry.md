# Wave 2, 2026-10-06: the instrument before the carry

The first five steps of `20-execution.md`'s wave 2 item 12, in its order: the api-extractor pin,
`packages/sol/entry-directories.json`, the gate with `03-abi.md`'s ABI-08 and ABI-09, ABI-01's clause on
the `types` condition, and the release-tag setting, with item 8's two corrected messages. Nothing of the
kernel is carried here. The carry is the next step, and every golden it generates will be written through
the gate this record lands, which is why the gate comes first: the first golden run of nineteen entries is
the specification every later wave diffs against, and a specification written by an instrument nobody had
watched fail would be the inherited leak `03-abi.md` section 6 exists to prevent.

The decision this executes, `DECISION-2026-10-01-cross-entry-class.md`, built its gate as a prototype in a
scratch directory and closed with sixteen findings whose repairs were written into the invariants and run
against nothing. Section B is what those repairs became once they had to run; section C is what building
them found that the text had not said. Section E is this record's own closing round, which raised 42
findings against the gate as first built, two of them one blocking defect, and section C's items 9 to 14
are what the repairs found in themselves. Section F is a second round over the repairs.

## A. What landed

**The pin.** `@microsoft/api-extractor` is `7.59.1` in the root `package.json`, where it read `^7.58.9`.
The installed version was already 7.59.1, so the change moved one line of `package.json` and one line of
`package-lock.json` and nothing else, checked with `git diff --stat` after `npm install --package-lock-only
--ignore-scripts`. ABI-08 reads a doc model only at the version this line names, and the gate refuses a
range there.

**The owner map, `packages/sol/entry-directories.json`.** One row, `./providers/sol_provider` owning
`src/providers`, because sol publishes one entry at `0.0.0` and the map's keys are exactly the exports
keys; it grows with the carry, a row per entry the carry lands. It names its own layout table, by
document and heading, `24-layout.md` section 3, and it carries ABI-09's reach table, `augmentations`,
empty because sol ships no module augmentation yet.

**The gate, in three modules.** `scripts/check-api-report.mjs` is the runner: ABI-02 and the config rules
as carried, the pin, the stamp, the canary, the two passes over api-extractor, the ledger, the
augmentations file and the transactional `--update`. `scripts/abi-judgement.mjs` is ABI-08's judgement by
declaration and ABI-09's scan. `scripts/abi-fixtures.mjs` is the hand-written packages the self-test plants
its defects in and the canary judges before every run, one module so the two cannot drift apart. Both new
modules are `tool` rows in `scripts/guards.register.mjs`, and the stamp digests all three with
`check-api-entry-coverage.mjs` and `design/sol-build/carry-readers.mjs`, the gate's whole relative-import
closure.

**The stamp and its floor.** `scripts/check-api-report.stamp.json`, written only by a full green
`--self-test`: the api-extractor version it ran under, its case count, the closure's digest and the module
list the digest is over. The gate refuses to judge on a stamp whose digest, list, count or version
disagrees with the gate in front of it. The register row now names the stamp and holds its case count
against a floor, and `scripts/check.mjs` reads it, because the gate alone would accept a smaller stamp
written by a self-test that had lost cases.

**ABI-01's rule 7, and after the closing round its closed shape and rule 8.** `check-api-entry-coverage.mjs`
refuses a `types` condition that is not the declaration twin of the key's runtime target, with `.mjs` and
`.cjs` twinned to `.d.mts` and `.d.cts`. The closing round reached the same host failure through five more
spellings, so the shape of an `exports` entry is now closed: a key is `.` or a `./` subpath with no `*`, and
a value is a string, `{ import }` or `{ types, import }` in that order with string values. Rule 8 names a
golden as api-extractor 7.59.1 names it, and both gates read `--package=<dir>` and refuse an argument they
do not know.

**The release-tag setting.** `ae-missing-release-tag` at `logLevel: none` in sol's one config, with
`addToApiReportFile` untouched, under `03-abi.md` section 9's decision 4.

**The two messages.** `disarmed()` says that a `default` override removes nothing the 7.59.1 defaults name
and is refused as a stated intent, and an extraction that fails on warnings alone prints its error and
warning counts and its first three message ids rather than "extraction failed (0 error(s))".

## B. The judgement as built, against the text it executes

**By declaration, with the checker, and never through the doc model's tokens.** The prototype collected
the first layer from the reference tokens of the doc model's excerpts and found each by name, which is
exactly how the closing round's finding 11 shipped a hidden enum: the token carries no file. The repair
the record wrote was to resolve each token with the checker. What was built goes one step further,
because a token has to be mapped back to a node before the checker can resolve it, and that mapping is a
second name lookup. `analyse` walks every declaration an entry exports, initializers included, resolves
every identifier with the TypeScript checker over the program api-extractor itself built, and keeps the
statement-level declaration it lands in, identified by module and declared name. The doc model is read
for what only it carries: the closure below the first layer, the name a golden prints, which carries the
`_2` rename, and the release tag api-extractor computed. The TypeScript is loaded from beside the
installed api-extractor, 5.9.3 here against the 6.0.3 the workspace compiles with, so the program and the
checker are one module instance and a syntax kind cannot mean two things.

**What each entry exports comes from the checker's export tables**, and the doc model's export items are
held to them by declaration. That clause is new, and it closes the weakness ABI-08's honesty paragraph
named in its own words: a doc model that attaches the right name to the wrong file used to pass.

**The agreement runs in both directions.** Every declaration the `ae-forgotten-export` stream reports must
be one the checker found a published declaration naming, and every declaration the checker found must be
reported, unless every occurrence of it sits inside an initializer, which api-extractor does not analyse.
An initializer-only reference is then judged by the checker alone: a ledger row when another entry exports
its declaration, which is the closing round's finding 13, and a refusal naming the initializer and the
annotation that resolves it when none does.

**The scope is the package that wrote a map.** A package with no owner map keeps `ae-forgotten-export` in
its report and ABI-02 reads it there. A package whose map is present and broken is not judged either, and
the gate then leaves the id in, so its golden diff moves with the refusal: stripping the id from a package
nobody judged would hide every forgotten export it has.

**`--update` is transactional over the whole run.** Pass two runs api-extractor in verify mode always, so
every report lands in the config's temporary folder; the reports are judged by every clause a verify run
applies, ABI-02's scan and both halves of the import-line clause included, and copied into `etc/`,
normalised to the repository's line endings, only when every package and every clause is clean.

**The canary is one fixture carrying the four scenarios**, because four packages cost four programs on
every run of the gate and the four scenarios do not interfere. Its judgement must say exactly the four
sentences the scenarios expect and no other. Section C's item 7 says why the ledger rows are not compared.

**Links are admitted one message at a time.** An `ae-unresolved-link` whose root name the checker resolves,
from the comment's own declaration file, to a declaration another entry exports has its log level set to
`none` in the message callback; every other one is a counted warning and fails the run as before.

**Bare specifiers in a golden resolve as a host resolves them.** The package of the specifier, or its
`@types` twin, must be a dependency or a peer, and `ts.resolveModuleName` from the package's own
directory must land on a declaration file whose package is declared. A Node builtin is accepted without
resolution, and that is the clause's weak point, stated in its docblock: its declarations are ambient in
`@types/node`, which no package declares and every host compiling for Node carries.

## C. What building it found

1. **A member is not a name.** In `Mode.A` the identifier `A` resolves into `Mode` as well, and the first
   version of the walk counted it as a name the golden prints, so a correct initializer reference to
   another entry's enum failed the printed-name check. Found by the first probe; only the identifier whose
   symbol IS the declaration is a name now, and `null-enum-in-initializers` is red on the old reading.
2. **A relative name that resolves to nothing makes api-extractor throw** ("Unable to follow symbol",
   "Unable to analyze the export"), so that form is red before the judgement runs. The form only the
   checker sees is a name a declared package does not have, which api-extractor treats as external and
   prints as written. Both of the gate's refusals of a name resolving to nothing are planted in that form.
3. **Round 3's ambient-module plant entered the program through the tsconfig's `include`.** Planted with a
   triple-slash reference instead, api-extractor throws "Unable to determine module". The fixture plants it
   the way round 3 did, and the golden import-line clause is what refuses it.
4. **A namespace export makes its members nameable under the qualified name only.** The first version
   treated them as nameable from nowhere, which refused a correct `export * as Limits` of an owned module;
   now `Limits.Window` is nameable and a golden printing `Window` bare is still refused.
5. **The frozen tree carries four module augmentations, not two.** Beside the Router and request,
   `src/types/contracts.ts` augments `@adonisjs/core/types` and `src/types/impersonation.ts` augments
   `@adonisjs/core/http`; the second departs with its satellite, so the carry owes the reach table two rows
   after item 7's move, `src/http_augmentations.ts` and `src/types/contracts.ts`. `03-abi.md`'s ABI-09 and
   `20-execution.md`'s wave 2 now say so.
6. **`@types/luxon` cannot be declared before the carry.** Declared in `packages/sol/package.json` today,
   `npm run knip:deps` reports it as an unused dependency, measured and restored. It is declared in the
   commit that carries the first file naming `DateTime`.
7. **Lines no state reached were removed, and lines whose state no case built were given one.** The
   canary compared ledger rows and a `judged` flag beside its sentences, and no tool the self-test can
   build changes a row without saying a sentence first, since rows and sentences come from one judgement;
   the comparisons were removed before the mutation campaign ran. The campaign then found the
   model-to-checker comparison skipping items whose file lies in `node_modules`, while api-extractor 7.59.1
   models no re-exported import at all, its own `TODO` in `ApiModelGenerator.js`; the skip was removed and
   `null-entry-re-exports-a-third-party-type` stays as the sentinel for a version that starts modelling the
   form. Section D names the three lines that were kept, each with the case that now reaches it.
8. **The drive letter, measured rather than assumed.** This machine has paid once for a lower-case drive
   letter, so a case-folding comparison of paths was written into the judgement, and its mutant lived
   through the whole suite. The program api-extractor builds keeps the case of the path it is handed, for
   the package's own files and for `node_modules` alike, and every path the judgement compares derives
   from the one package directory, so the mismatch it guarded against cannot occur; it was removed, and
   `null-augmentations-moved-lower-case-drive` keeps running the gate on a lower-cased path to hold the
   property it was written for.
9. **TypeScript memoizes the working directory on its first read.** The closing round's finding 33 was one
   package given two verdicts from two directories, because api-extractor's TypeScript 5.9.3 parses a
   tsconfig without its file name and so adds every `@types` package reachable from the working directory.
   The first repair pinned the program's `types` to what the package's tsconfig lists and changed the
   process's directory to the package's for the length of its run. The second half moved nothing after the
   first program: TypeScript's node system memoizes `process.cwd()` the first time anything asks, so with
   the canary run first, every later package resolved its `types` from the canary's directory, and a
   package listing a types package it ships beside it was refused by api-extractor inside the gate while it
   passed alone. A probe that ran the canary and one package in one process found it. The directory is now
   set on the TypeScript api-extractor runs, for the run of one package, and the self-test's own golden
   writer, which had the same blindness, goes through the same helpers the gate does.
10. **The checker answers an unresolved type name with a transient symbol of its own, and no
    declaration.** The repair of finding 3 admitted every symbol without a declaration as one the checker
    made, `globalThis` among them, and so passed `http.Missing` and `Macro<NoSuchType>`, two of finding 30's
    spellings, which the first probe of their cases showed. The three names the checker makes and every
    host has are now listed, `globalThis`, `undefined` and `arguments`, through the checker's public
    `isUndefinedSymbol` and `isArgumentsSymbol`, and every other name without a declaration is unresolved.
11. **TypeScript puts a module into a program by its imports and never by an augmentation of it.** The
    repair of finding 8 held each augmenting interface to a declaration of the target and refused the null
    fixture, whose augmentation file imported nothing of its target, so the target was in no program and the
    merge was never made. Sol's own source build fails with TS2664 in that state, which `20-execution.md`'s
    item 7 already says, and a host that has not imported the target merges nothing. So the file that
    augments imports its target, the merge is checked only with the target in the program, and the
    nineteen-entry simulation shows the carry owes one such line, in `src/types/contracts.ts`.
12. **A second clause for one property says something false sooner or later.** ABI-09 kept its own check
    of an augmentation file's bare imports, older than the judgement's, which now reads every bare
    specifier of every closure file, and its sentence said "does not declare" of a peer the package declares
    optional; and its walk over identifiers judged member types a second time, so a hidden type was said
    twice and neither sentence could be taken away without the other passing the case. The first is gone,
    and the walk reads only what a member's type does not, a computed key, a heritage clause's type
    arguments and a type parameter, with cases that reach each of its branches through computed keys, which
    is how a container binding is keyed.
13. **Two lines no state could tell apart were removed.** `configsOf` and `judgePackage` resolved a directory
    `subjects` had already resolved, so no case could tell either line from its absence. `subjects` is the
    one place a run's directories become absolute, and `relative-package-path` holds it.
14. **A global reaches a host by whatever route loads the file declaring it.** The repair of finding 33's
    remainder admitted a foreign global only through a types directive of the entry, and my own reading
    before the second round named what that refuses: a global a peer's module declares in `declare global`,
    which every host of the entry has as soon as it loads the module the entry imports. The judgement now
    walks what a host loads with an entry, its closure and every file its declarations reach by import,
    export, import type, types directive or path reference, `node_modules` included, and admits a global
    whose declaring file is there; ABI-09 admits one only when every entry reaching the augmentation loads
    it. Five mutants of the walk, one per route and one per admission, each died to its case.

## D. Measured

**The self-test**: 198 cases, every one spawning the gate, 174 of them over hand-written declarations
through api-extractor and no compiler, in about ten minutes on this machine at four cases in flight.
Before the closing round it was 134 cases and five minutes. The decision estimated five to sixteen.

**The gate was mutated, clause by clause.** A campaign planted 95 mutants in a copy of the gate's closure,
each switching off one clause, and ran its intended killers first and the whole suite when they missed.
91 died. The four that lived were each a finding about the suite or the gate, not noise: the
`node_modules` skip of section C's item 7, removed; the canary's expected-sentence check, which no case
isolated until a tool that drops a declaration below the first layer, and says nothing new anywhere, was
built as `canary-misses-what-it-expected`; the refusal to judge over a broken owner map, whose effect no
case observed until the four broken-map cases were made to require that the id stays in the report and no
judgement sentence is said; and the sentence telling an operator that a refused package's goldens were not
verified, now required by `stamp-missing`. A second tanda over the repaired suite killed the three that
were kept and four of the five mutants of the code written since; the fifth was the case-folding key of
section C's item 8, which lived through the whole suite and was removed on measurement. **A third campaign,
after the closing round,** planted 52 mutants, one for each clause the repairs added, in the runner, in
ABI-01 as the runner reads it and in the judgement, and all 52 died to the cases written for them;
none lived, and the five planted over section C's item 14 died as well. And 16 more in ABI-01 alone, under ABI-01's own self-test of 44 cases, all killed, among them
the key-order walk the first repair of finding 7 wrote, which the closed shape's cases kill.

**The nineteen-entry simulation** the closing round of 2026-10-01 left in its scratch directory, 348
declaration files under the committed rows with the frozen package's dependencies and peers declared,
was judged by the gate as built in 18 seconds, and in 27 after the closing round's repairs. ABI-08 said
nothing at all, both times, and its ledger is the prototype's exactly, 66 rows and not one more or fewer,
with four cross-entry links admitted; so the judgement by declaration agrees with the judgement by name
wherever no namesake masks one, and the model-to-checker comparison raised no false refusal over nineteen
real entries. ABI-09 said five things, and each is work the carry already owes, because the simulation
predates item 7's move: the Router augmentation sits in `src/http/router_macros` with nothing importing it,
the request augmentation types its `tenant` member inline, neither it nor `src/types/contracts.ts` has a
reach row, and a leftover of the frozen tree carries the impersonation augmentation no entry reaches. After
the repairs it says a sixth, also owed: `src/types/contracts.ts` augments `@adonisjs/core/types` without
importing it, section C's item 11.

**And sol itself.** `--update` over `packages/sol` rewrote its one golden byte-identical to the committed
one and wrote no ledger and no augmentations file, since it has no row for either, and the verify run
after it is green.

## E. The closing round

**Behaviour-only closing round, 2026-10-06.** Forbidden to its lenses: wording, counts, citations, prose
quality, naming, the self-test's cases or coverage, evidence scripts, doubles. Four lenses over a frozen
snapshot of this change, a second worktree with the uncommitted tree copied in and nothing committed, each
writing only in its own scratch directory and each required to reproduce every finding by running the frozen
gate over a package it wrote: one told to break ABI-08, one told to break ABI-09, one given a strict host's
side, which installed what the gate passed into host projects and compiled against it, and one given the
side that the change made sol, the carry or a gate worse off. A finding was one input on which the gate did
the wrong thing, a false green, a false red, a wrong write or an operational failure, and a claim a lens
could not reproduce was listed as retracted. My own reading, written before any lens returned, expected the
member rule of ABI-09 and the container bindings to be the false reds and found neither: the lenses compiled
the property rewrite as call-equivalent and a published `unique symbol` key green. Every finding below was
read in the lens's own log, with the script that reproduced it, before its repair was written; each repair
names the case of the gate's self-test that now holds it, and each such case was watched failing with its
clause switched off, section D's third campaign. They raised 42 numbered findings, eleven of them a defect
another lens also found, and two blocking findings that are one defect.

1. `--update`, the one writer of a golden, wrote to files api-extractor never compares: an extension-less
   `reportFileName`, which api-extractor's own schema recommends, a second report variant, and a token in
   the name each put the writer and ABI-01 on another file, so verify stayed red after every update, ABI-01
   turned green over a golden that did not exist, and the token form crashed mid-batch with the goldens and
   the ledger out of step. **Confirmed**, major, by the worse-off lens. ABI-01's rule 8 names a golden as
   api-extractor 7.59.1 names it and refuses what it cannot mirror, and the gate takes each destination from
   api-extractor's prepared config and refuses a mismatch before it writes; `report-name-without-an-extension`,
   `report-name-with-the-unscoped-token`, `report-name-with-another-token` and `report-with-a-second-variant`.
2. A relative `--package` failed every config, where the committed gate worked, because the new runner
   handed api-extractor a relative config path. **Confirmed**, minor, operational. `subjects` resolves every
   directory a run names; `relative-package-path`.
3. `typeof globalThis` was refused as a name resolving to nothing, while a host types it exactly.
   **Confirmed**, minor, a false red. Three names without a declaration are the checker's own and admitted,
   `globalThis`, `undefined` and `arguments`, and every other one is unresolved; `null-type-query-of-globalThis`.
   The first repair admitted every symbol without a declaration and passed `http.Missing`, finding 30's
   spelling, which section C's item 10 records.
4. `--package=<dir>` was read as no package at all, so `--update` wrote goldens into every package under
   `packages/`, the read-side misreading wave 0's finding 21 had recorded now carrying a write.
   **Confirmed**, minor. Both forms are read and an argument a run does not know is refused, in both
   gates; `package-equals-form-names-one` in each self-test and `unknown-argument-is-refused` in each.
5. The gate judged through the package's own module resolution, so a `paths` alias, a module suffix and an
   extension-less specifier under `Bundler` each gave a host `any`, TS2305 or TS2339 with every gate green.
   **Confirmed**, major, latent, by the host lens. Every module edge of every closure is resolved again as a
   NodeNext host resolves it from the shipped file and held to the program's file and to the disk's case;
   `defect-paths-alias-a-host-cannot-resolve`, `defect-module-suffix-a-host-does-not-take`,
   `defect-extensionless-specifier`.
6. ABI-09's refusal of `declare global` was passed by the same globals in a script declaration file.
   **Confirmed**, major, latent. A script in a published closure is refused; `abi09-script-declaration-file`.
7. ABI-01 read an `exports` value by a fixed precedence and only the literal `types` key, so a `types@`
   range and a `node` or `default` condition ahead of `import` sent a host to declarations no golden
   describes. **Confirmed**, minor, latent. The shape of an `exports` entry is closed; ABI-01's
   `shape-refuses-*` cases, and `exports-key-outside-the-shape-is-not-judged` in the gate.
8. ABI-09 never checked that an augmentation merges into anything: a target the peer does not publish, and
   an interface spelt for another major of the framework. **Confirmed**, minor. The target resolves, the
   file imports it and every interface merges into a declaration the target has;
   `abi09-target-that-does-not-resolve`, `abi09-interface-that-merges-into-nothing`,
   `abi09-augmentation-without-importing-its-target`, and section C's item 11 for what that cost.
9. A peer the package marks optional counted as declared, so a host without it read `any`, which goes live
   for `/jobs` with `@adonisjs/queue`. **Confirmed**, minor. An optional peer is a package a host may not
   have, in the import-line clause, the closure clause and ABI-09's targets;
   `defect-bare-specifier-optional-peer`, `abi09-target-is-an-optional-peer`.
10. A cross-entry reference through another entry's namespace export, `Limits.Window`, was refused in the
    form ABI-08 calls the name. **Confirmed**, minor, a false red. A namespace export is nameable by its own
    identity; `null-cross-entry-namespace-export`.
11. An augmentation's `extends` clause added members no golden prints. **Confirmed**, minor. A heritage
    clause in an augmentation is refused; `abi09-heritage-of-a-third-party-type`.
12. A link to a member another entry's type does not have was admitted. **Confirmed**, minor. A link is
    admitted only when every segment of its name resolves; `defect-link-to-a-missing-member`,
    `null-link-to-a-member`.
13. A class its home exports as a type only was ledgered as published, and its golden printed it as a
    value a host cannot construct or extend. **Confirmed**, minor. Refused;
    `defect-home-exports-a-class-as-a-type`.
14. A relative specifier in the wrong case passed on this machine, with a verdict that depended on which
    config was analysed first. **Confirmed**, minor, operational. Every local edge is compared with the
    disk; `defect-specifier-in-the-wrong-case`.
15. Augmentation members could be renamed, made optional or deleted with every golden byte-identical, so
    the invariant's own sentence, that a golden prints the member's signature, was false. **Confirmed**,
    blocking, by the ABI-09 lens. Every member is a row of `etc/<package>.augmentations.md`, generated and
    diffed like the ledger; `augmentation-member-renamed-is-a-diff`,
    `augmentation-member-made-optional-is-a-diff`, `augmentation-interface-deleted-is-a-diff`.
16. An interface declared inside an augmentation block shipped into the target module, published by no
    entry. **Confirmed**, major. Refused, since it merges into nothing the target declares;
    `abi09-new-interface-shipped-into-the-target`.
17. An unexported declaration reached every host through `typeof import(...)` in a heritage clause.
    **Confirmed**, major. An import type inside an augmentation is refused, bare or relative;
    `abi09-import-type-in-a-heritage-clause`.
18. Member types escaped the published-name rule through a heritage clause and through a published
    generic's type arguments, which changed with every golden byte-identical. **Confirmed**, major. Heritage
    refused, and type arguments held to the same rule, recursively; `abi09-heritage-clause-of-a-lib-type`,
    `abi09-inline-type-argument`.
19. The same defect as 8 from the ABI-09 lens, over the real `HttpRequest` spelling. **Confirmed**, major,
    the same repair.
20. A reach row naming fewer entries than reach the file was accepted, so `/plugin` could lose the
    augmentation silently later. **Confirmed**, major. A row names every entry that reaches the file and no
    other; `abi09-row-omits-an-entry-that-reaches-it`.
21. The same defect as 5, from the ABI-09 and ABI-08 sides of one `paths` alias. **Confirmed**, major, the
    same repair; `abi09-reach-through-a-paths-alias`.
22. The same defect as 7, for `/plugin`'s reach. **Confirmed**, major, the same repair.
23. A declaration file that is not a module passed, globals in one form and an ambient module replacing
    the framework's in another, under `moduleDetection: legacy`. **Confirmed**, minor, the same repair as 6.
24. An augmentation's target may have been a regular dependency, whose augmentation lands on the package's
    private copy. **Confirmed**, minor. A target is a required peer or a Node builtin;
    `abi09-target-is-a-dependency`.
25. Members typed by `@beta` and `@internal` declarations passed. **Confirmed**, minor. Release tags are
    held at every depth of a member's type; `abi09-member-typed-by-a-beta-type`.
26. The same defect as 2. **Confirmed**, minor, the same repair.
27. Reach through `/// <reference types="@fx/sol/augmentations" />` was refused with a sentence its host
    refuted. **Confirmed**, minor, a false red. A types directive naming the package itself is followed
    through its exports map, as a host follows it, and one naming a subpath the map does not publish is
    refused; `null-augmentation-reached-by-a-types-directive`,
    `defect-types-directive-to-an-unpublished-subpath`.
28. The same defect as 15, from the ABI-08 lens. **Confirmed**, blocking, the same repair.
29. The same defect as 7, in five shapes, two of which the first repair, a key-order walk, still passed:
    an object-valued and an array-valued `types`. **Confirmed**, major. The shape is closed rather than
    modelled, which is what makes 7, 22 and this one a single repair.
30. A name nothing answers passed in four spellings, `http.Missing`, `import("x").Missing`, a member of a
    namespace export and a type argument inside an augmentation. **Confirmed**, major. Each is refused;
    `defect-qualified-name-with-no-declaration`, `defect-import-type-with-no-declaration`,
    `defect-namespace-member-with-no-declaration`, `abi09-type-argument-with-no-declaration`.
31. An initializer naming a package the package does not declare passed, because api-extractor prints no
    import line for it. **Confirmed**, major. Every bare specifier of every closure file is held to the
    package's declarations; `defect-initializer-names-an-undeclared-package`.
32. A messages block inherited through `extends` was invisible to ABI-02's config rule, on a judged package
    and on one without a map. **Confirmed**, major. Configs are read as api-extractor loads them;
    `config-extends-a-disarm-judged`, `config-extends-a-disarm-unjudged`.
33. The verdict on one package depended on the working directory, because api-extractor's TypeScript 5.9.3
    added every `@types` package reachable from it. **Confirmed**, major, operational. The program carries
    the `types` its tsconfig lists, or none, and is built as from the package's directory, which took two
    attempts, section C's item 9; `verdict-does-not-depend-on-the-working-directory`. What the repair left
    is a global from a types package the tsconfig lists, which a host without that list reads as `any`, and
    the judgement refuses it unless a host that loads the entry loads the file declaring it, section C's
    item 14; `defect-global-a-types-package-declares`, `null-global-loaded-by-a-declared-directive`,
    `null-global-loaded-by-a-subpath-directive`, `null-global-of-a-module-the-closure-imports`,
    `null-node-global-listed-in-types`.
34. The same defect as 5. **Confirmed**, minor, the same repair.
35. A types directive to a package the package does not declare passed. **Confirmed**, minor. Every types
    directive of a closure is held to the declarations; `defect-types-directive-undeclared`.
36. The same defect as 11, over `PromiseLike`. **Confirmed**, minor, the same repair.
37. The same defect as 12. **Confirmed**, minor, the same repair.
38. An unexported `unique symbol` named in `typeof` passed, because its exemption covered every position
    and not only a computed key. **Confirmed**, minor. `defect-unique-symbol-in-a-type-query`.
39. The same defect as 10. **Confirmed**, minor, the same repair.
40. A config switching on api-extractor's own `includeForgottenExports` was refused with sentences that
    were false. **Confirmed**, minor, a false red. Such a config is refused for what it says, and the gate's
    own run switches both off, so the judgement's sentences stay true; `config-includes-forgotten-exports`,
    `config-doc-model-includes-forgotten-exports`.
41. Anonymous default exports were refused as names the judgement could not read. **Confirmed**, minor, a
    false red. Read as `default`; `null-anonymous-default-exports`.
42. `--update` left a golden no config names, and the ledger of a package no longer judged, in `etc/`.
    **Confirmed**, minor, a wrong write. A verify run refuses both and `--update` removes them, and a ledger
    exists exactly when it has a row; `stale-golden-is-refused-and-removed`,
    `stale-ledger-of-an-unjudged-package`, `ledger-emptied-is-removed`.

The lens with an assigned side judged every regression it found to sit in the runner wrapped around the
judgement and none in the judgement by declaration, which raised no false refusal on a nineteen-entry
package built by tsc 6.0.3 against the real framework types, nor on a copy of `packages/sol`. The host
lens found no wrong write: every refused `--update` left `etc/` as it was. 31 arguments were retracted
across the four reports, each with the reason it fell, among them the false red my own reading expected
from the member rule.

## F. The second round, and what it left unwatched

**Behaviour-only, 2026-10-06, over a frozen snapshot of the repairs.** Three lenses under the same rules as
section E: one told to break the repaired runner, ABI-01 and ABI-08, one told to break ABI-09 as repaired
and to build the shapes the carry will ship against the real AdonisJS 7.5 types, and one given the side
that the first round's repairs made sol, the carry or a satellite worse off. They raised 30 findings,
which are 24 defects, one of them blocking: the augmentations file recorded a member's type and key as
spelt, so re-pointing one import alias changed what a host received, `request.tenant()` going from a clean
compile to TS2322 and TS2554, with every golden and the file byte-identical. Four more were wrong writes or
false reds that matter for the carry: a report folder two packages share let one package's `--update`
delete the other's goldens; a golden whose name differed from its config only in case was deleted on
Windows; the first round's rule that an optional peer counts as absent refused `/jobs`, which the design
publishes over `@adonisjs/queue` as an optional peer; and a Node builtin could not be augmented at all.

**Every one of the 24 is repaired in the code this record commits**, among them: names in the
augmentations file rendered by what they resolve to rather than as written; a golden refused outside its
package directory; removals before writes, with a golden in another case refused rather than deleted; the
owner map's `optionalPeers`, which admits an optional peer only in the closure of an entry it names, never
`.`, held in both directions; builtin targets read through the checker's module symbol; `export type *`
refused in a closure file; a types directive resolved as a host resolves it and its package held to the
declarations; a member read through an indexed access held to the entries that load its augmentation; a
merged property with a second declaration refused; a relative specifier that resolves to nothing judged;
DOM-only globals refused; verify comparing the report exactly.

**What this round did not do, said plainly, because the deadline the user set on 2026-10-31 took the
rest.** 23 of the 24 repairs are held by no self-test case, and the 24th, the optional-peer admission, is
held only on its refusal side. Eight fixtures were written for the ABI-09 lens's findings and no case runs
them. No repair was watched failing with its clause switched off and no mutant campaign ran over them, so
by this repository's own convention they are code, not guards. Three repairs of the first round's cases
were needed to bring the suite back to 198 green: two cases had fallen behind the new rules, the
optional-peer sentence and a `fetch` the DOM rule now refuses, and one was a regression the round-2 edit
introduced, a nameless `export default class` read with no name because the repaired reader looked at two
tokens; it reads the whole excerpt now. And `03-abi.md`'s ABI-01, ABI-08 and ABI-09 do not yet state what
the repairs changed in them: `optionalPeers`, the golden inside its package, `export type *` and the
config-name collision.

## G. What is left, named

- **The second round's repairs, unwatched**, section F: a case per repair seen failing with its clause
  off, the eight unused fixtures given their cases, a mutant pass over the repairs, and `03-abi.md`
  carrying what they changed.

- **The carry**, `20-execution.md`'s wave 2 from item 1 on, and the rest of item 12's order after it: ABI-01
  over the nineteen entries, the first golden run through `--update`, rule 9's remedy to zero with item
  11's facade type, and the goldens, the ledger and the augmentations file committed. The owner map gains a
  row per entry and the reach table its two rows in the commit that carries each, and
  `src/types/contracts.ts` imports `@adonisjs/core/types`, section C's item 11.
- **`@types/luxon`**, with the first carried file naming `DateTime`, section C's item 6.
- **A Node builtin in a golden import line, and a global `@types/node` declares, are accepted without
  resolution or directive**, section B's last paragraph and section E's finding 33, on the footing that a
  host compiling for Node carries `@types/node`.
- **The closed `exports` shape refuses legal shapes sol does not write**, a nested condition, a `require`
  condition and a subpath pattern among them. A package that needs one owes ABI-01 a reading of it measured
  against hosts, not a widening of the shape.
- **`03-abi.md` section 9's decision 1** stays open, as the decision of 2026-10-01 left it.
- **Nothing here has judged a carried tree.** The simulation is the nearest corpus, and the carry's first
  golden run is the oracle for the rest.
