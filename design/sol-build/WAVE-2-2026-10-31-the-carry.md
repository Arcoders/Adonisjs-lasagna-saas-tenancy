# Wave 2, 2026-10-31: the carry

`20-execution.md`'s wave 2 item 12 from the carry onward, which is everything its order left after
`WAVE-2-2026-10-06-the-instrument-before-the-carry.md` landed the first five steps. The kernel is carried
across from the package frozen at `e861abd`, the seventeen barrels and the nineteen entry points are
written, rule 9's closure is taken to zero with item 11's facade type, and the first golden run through
`--update` commits the nineteen goldens. **Those goldens are the specification every later wave diffs
against**, which is why the gate had to come first and why this record comes after it rather than beside
it.

The carry is `ce7531f`, 364 files, not pushed. The graft files of the working tree, `.claude/`, `.ignore`
and `.mcp.json`, were left out of it on purpose, as they were out of `26a1f21`. This record and the
repairs its closing round forced land in the commit beside it.

**This is the state of the build.** The record below it, of 2026-10-06, says to read it first if you are
about to carry. The carry is done, so read this one, and **read section E before trusting any green in
this repository**, because its first finding is that every guard here was a silent no-op on two Node
versions the engine floor admitted.

## A. What landed

**The carry, 280 landing rows and 279 files.** Every `carried` and `rewritten` row of
`CARRY-MANIFEST.md` lands, which is 190 plus 90. It is 279 files and not 280 because the one
`wave-1-collision` row rewrites `src/providers/sol_provider.ts`, which wave 1 had already committed at
that path. The 62 `departs` rows and the 26 `dropped` rows land nothing, as their verdicts say. The tree
now holds 303 `.ts` modules under `packages/sol/src` and the nineteen templates under `stubs/`, the
difference over the carried bodies being the seventeen barrels, the modules rule 9's remedy split out and
`src/http_augmentations.ts`.

**The instrument, `design/sol-build/carry-apply.mjs`.** The carry is a tool with its own self-test and
not a sequence of copies, which section B is about, and section B now also says where that claim fails.
`carry-ledger.json` is what it writes beside the files, 190 rows, one per `carried` row.

**The seventeen barrels and the nineteen entries.** `--barrels` writes each barrel from the owner table of
`24-layout.md` section 3 rather than from a list, so a barrel and the layout cannot disagree.
`packages/sol/package.json` declares nineteen `exports` keys, `packages/sol/entry-directories.json` has
grown from the one row wave 2's first commit gave it to nineteen, and there are nineteen api-extractor
configs, eighteen named per entry plus `api-extractor.json` for `.`.

**The nineteen goldens, 3327 lines of `etc/*.api.md`.** Written by the first `--update` run, which the gate
admits only when the whole run is clean, so there is no partial specification in the tree. `--update` wrote
21 files, the nineteen goldens and the two ledgers below.

**`etc/sol.cross-entry.md`, 56 rows.** ABI-08's ledger of the class
`DECISION-2026-10-01-cross-entry-class.md` settled. Rule 9's remedy predicted 55 to 57 rows for the state
after it, and the measurement is inside that interval, which is the one prediction of that decision this
commit could falsify and did not. The round recomputed the same 56 independently, section E's finding 17.

**`etc/sol.augmentations.md`, 5 rows, over the two augmentation files.** `src/http_augmentations.ts`
carries `HttpRequest.tenant` and the Router's `central`, `tenant` and `universal`;
`src/types/contracts.ts` carries the `ContainerBindings` row. The owner map's `augmentations` reach table,
empty when it was written, now names both files, which is one of the two obligations the record of
2026-10-06 left in its section G.

**`@types/luxon`, declared.** The other obligation of that section: it waited for the first carried file
naming `DateTime`, because `npm run knip:deps` reports it as unused before one exists. Three carried
modules name it and knip is green.

**Rule 9's closure at zero**, section C's item 3, and **item 11's facade**, its item 4.

**Item 9's doc repairs, 143 warnings to zero with nothing silenced**, section C's item 5.

**Prettier pinned at `3.8.4`** in the root `package.json`, for the reason api-extractor is pinned at
`7.59.1`, section C's item 2.

**`24-layout.md` section 3's own cells, corrected.** `src/sdk` from 19 to 21 and the nested unpublished
class from 83 to 81, with the figures of its section 9 following them. `build-carry-manifest.mjs --check`
refused to let them drift and is how both were found, section C's item 6.

**And, in the commit beside the carry, what the closing round repaired.** The Node floor, which is the
root of its first finding: `engines.node` at `>=24.2.0` in both manifests, `engine-strict=true` in
`.npmrc`, a `.nvmrc`, and a refusal with exit 2 and a reason in each of the 32 scripts whose
`import.meta.main` guard is its own, where an undefined answer used to be read as "no". Five cases in
`carry-apply.mjs`, taking its suite from 16 to 21, with the mutant campaign that watched them fail
committed at `_evidence/round-2026-10-31/kill-carry-apply-mutants.mjs`. Two defects in
`namedExportNeeded`. One suppressed message in `check-api-report.mjs`. A seventeenth reason word,
`published-up`. Two corrected docblock paragraphs in `carry-apply.mjs` and a correction to
`HARDENING-2026-09-27-census-provenance.md`, whose repair is what the first finding measures the cost of.
The censuses were re-adopted rather than replaced, because both still reproduce.

## B. The carry as an instrument, and what holds a `carried` row

**It reads the frozen body with `git show e861abd:packages/core/<path>` and never from a working tree.**
The frozen checkout at `C:\multitenancy-package` carries untracked files, so a tree read cannot tell the
frozen package from whatever was left in it, and a carry whose source is ambiguous makes every later diff
ambiguous with it. The commit id is in the instrument, not in an argument, so a run cannot quietly carry
from somewhere else.

**It makes exactly the two edits a `carried` row admits.** It rewrites each relative specifier to the text
that resolves to the same declaration from the new location, by position rather than by pattern, using
`specifierSites` over a comment-stripped copy of the same length so an offset is valid in both. And it
appends the named export MFT-07 forces beside a default binding, which is the class the user's decision of
2026-09-22 widened to every published entry and `22-manifest.md` measured at 50 modules. Anything beyond
those two edits is what makes a row `rewritten`, which is the reading the user took on 2026-09-25.

**EXCEPT FOR NINE ROWS, WHERE A HAND MADE THE EDIT AND THIS SECTION SAID THE INSTRUMENT HAD.** The round
measured it, section E's finding 6. `mapTo` sends a specifier to the new path of the target FILE, and
where the target row is `rewritten` with `seam-types` or `split` the declaration has left that file, so a
fresh run writes nine modules that do not compile: its `scope/cache_bootstrapper.ts` would import
`BootstrapperContext` from `./bootstrapper_registry.js`, which publishes only a default class. The nine
committed bodies carry a specifier a hand computed, the ledger records the hand's answer, and that answer
reverses to the frozen blob, so the rows are right and their verdicts are true. What is not true is the
word "instrument" applied to the whole of this step. Nine of 280 rows were finished by hand, and a re-run
over a clean tree does not reproduce the commit.

**It refuses rather than overwrites.** A file that exists is skipped and named in the report, so a rewrite
made by hand survives a re-run. A specifier that resolves to nothing that lands is left alone and named,
which is how the 14 specifiers naming a departing file and the 4 naming a dropped barrel with no successor
became hand edits under the reasons `imports-departing` and `barrel-no-successor` rather than silent
breakage. A bare specifier is skipped before any of this, which nothing asserted until the round planted
its removal and watched a package import become a relative path.

**What the ledger holds.** For each of the 190 `carried` rows: the git blob id of the frozen body, the
specifier pairs the committed body carries, and the named export appended. Reverse them on the body in the
tree and the frozen blob id comes back, which the round verified for all 190 with a checker sharing no
code with the writer, reading the frozen id straight from `git rev-parse`. So the rows are **reversible**.
They are not **held**, and this section said they were: nothing in the repository performs that reversal,
which is section E's finding 3 and the largest thing wave 2 still owes.

**What the ledger does not hold.** A `rewritten` row has no entry, because it was carried by the same two
steps and then edited by hand for the reasons its row names; its authority is the reason word and the diff
against the frozen body, not a hash. And the ledger covers the 190 rows alone, so its 272 specifier
rewrites and 28 named exports are not the 520 and 50 of the whole carry, which no committed artefact
holds, section E's finding 14.

**The ledger is not provisional.** It was re-derived by classifying every difference between the body in
the tree and the frozen blob, rather than written from the instrument's own intentions during the run.
A row that did not reconstruct became `rewritten` with a reason, which is where 41 of the 90 came from.

## C. What the carry found that the text had not said

**1. The rows were wrong by 41, in the direction that costs least and hides most.**
`DECISION-2026-09-29-carry-rows.md` took 280 landing rows as 231 `carried` and 49 `rewritten`. The
measurement is 190 and 90. Every one of the 41 was a row the document called `carried` that the carry
found changing beyond the two admitted edits, and **31 of the 41 are a doc comment api-extractor refuses**,
which is item 9's subject reaching files item 9 had not enumerated. The rows were a prediction of a diff
nobody had run; this is the diff. Nothing moved in the other direction, which is the direction that would
have been serious: no row the document called `rewritten` turned out to land unchanged. The round then
compared all 41 bodies with their frozen bodies by token stream and found none changing a code token its
reason does not name, section E's finding 16.

**2. Eleven lint errors were a formatter disagreeing with the tree, and the fix is a pin.** The frozen
bytes were formatted by Prettier 3.8.4 and this repository had installed 3.9.8, which reflows a short
union. So eleven of the 52 lint errors the first run reported were not code at all. Prettier is pinned at
exactly `3.8.4`, on the reasoning that pinned api-extractor at `7.59.1`: a tool whose output a committed
artefact is diffed against is a tool whose version is part of the artefact. Three rows then take a
`formatting` reason honestly, because the move shortened a specifier enough that 3.8.4 itself reflows the
line.

**3. Rule 9's remedy took two shapes, and the text had assumed one.** The gate named 25 declarations in ten
modules, exactly the class the decision of 2026-10-01 measured. Two modules moved up whole,
`src/sdk/brands.ts` and `src/sdk/contract.ts`, the second because item 11 requires it. For the other eight
**only the declarations a published signature names left**, because each of those modules also holds
something no entry may publish: a test seam in `request_macros.ts`, a registry class decision 3 of
2026-09-25 withdraws in the four plugin-platform registries and the scheduler, the reader beside
`IsolationKind`, and the resolver base class. Moving those modules whole would have published what the
rows withdrew, which is the defect the closing round of `DECISION-2026-09-29-carry-rows.md` found three
times. So the remedy is the `seam-types` reason five rows already carried, applied to three more: the
`/plugin` types landed in `src/plugin/authorizer.ts`, `middleware.ts`, `capability_provision.ts`,
`schedule.ts` and `request_macro.ts`, and the resolution vocabulary, `BootstrapperContext` and
`IsolationKind` in `src/types/`. The two that moved up whole now carry the `published-up` reason as well,
section E's finding 19, because no word of the vocabulary named a move that publishes a module.

**4. Item 11's facade is measured rather than assumed.** `definePlugin` returns
`PluginProviderConstructor`, an interface `/plugin` owns, because rule 9 sends
`SatelliteProviderConstructor` up to `/sdk` and a satellite whose provider imports only `/plugin` would
fail declaration emit with TS2883 on a `/sdk` name, where the frozen `/plugin` re-exported the type and
MFT-07 now forbids it. The instance type stays `/sdk`'s, which is one of the 56 cross-entry rows rather
than a fourth copy of the type. The round built the fixture this record owed and the claim holds: the
emitted declaration is `PluginProviderConstructor`, with no TS2883 and no TS2742. The committed fixture is
still owed, because a measurement in a scratch directory is not a gate.

**5. Item 9 repaired 143 warnings to zero and silenced none of them.** The frozen configs set every
category to `logLevel: none`, which is how 49 forgotten-export warnings came to sit committed inside a
golden, and `03-abi.md` section 6 exists because of it. Defining `@property` in `tsdoc.json` to make the
frozen tag legal is the same move one level up: **a tag no tool reads is prose pretending to be
structure**, which is the R4 shape this bundle exists to refuse, and the comparison is to the `logLevel`
settings measured in `WAVE-0-2026-09-19-instrument-and-baseline.md`. So fifteen JSDoc tags became prose,
28 links whose destination no entry exports became code spans, and twelve examples got a fence, because
TSDoc parses inline tags in prose but not inside a fence and a host copies these examples. Three links to
a name another entry exports stay links, which ABI-08 admits and item 9 requires. The round ran raw
api-extractor over all nineteen configs and found zero tsdoc and compiler warnings, and exactly those
three admitted links.

**6. The layout's own cells had drifted, and the generator is what found it.**
`build-carry-manifest.mjs --check` holds `24-layout.md` section 3 against the rows, and rule 9's remedy
moved files into `src/sdk` and out of the nested unpublished class. `src/sdk` went from 19 to 21 and the
nested class from 83 to 81, and the figures of section 9 followed. Neither was visible in any diff of the
carried files; a gate over a hand-written table is what made them visible.

**7. The anchor gate changed its own report the moment a tree existed.**
`check-anchors.mjs` used to say that anchors toward `packages/` were waiting for a tree. It now reads 83
declared anchors, 11 markers resolved, **0 waiting for a tree** and 68 declared debt, and CFG-05's two
production rows read `file carried and marker pending`. That is the gate doing what it was built to do:
the carry did not close CFG-05, and the gate now says so in a different sentence rather than in the same
one. CFG-05's markers are wave 2's, section G.

**8. The reason vocabulary gained four words, each with the authority of a wave item or a layout rule.**
`doc-comment` for item 9, `facade-type` for item 11, `formatting` for the pin of item 2 above, and
`published-up` for rule 9's move, which the round forced. Thirteen words became seventeen, and the
vocabulary stays closed: `build-carry-manifest.mjs` holds four of the seventeen against committed data in
both directions, and the other thirteen are declared and held by the diff, which finding 4 of the round
shows is weaker than it reads.

## D. Measured

Re-measured on 2026-10-31 against the tree as this record and its repairs leave it, and not copied from
the run that wrote the carry.

| Gate | Result |
|---|---|
| the fourteen design gates of this bundle, `design/check-inputs-adjudicated.mjs` and the three of `design/ai-rebuild/` | green |
| `npm run check` | green |
| `npm run gate -- sol` | green |
| `npm run build:all && npm run typecheck` | green |
| `npm run knip:deps` | green |
| `node scripts/check-api-report.mjs --self-test` | green, 198 cases |
| `node design/sol-build/_evidence/round-2026-10-31/kill-carry-apply-mutants.mjs` | green, 3 mutants killed |
| `npm run lint` | **red, 30 errors**, section G |
| `npm test` | **red, 5 specs**, section G |
| every gate above, on Node 24.1.0 | **refuses with exit 2**, where before this commit it exited 0 in silence |

| Quantity | Measured |
|---|---|
| landing rows, and files written | 280, 279 |
| `carried` rows, reversible against the frozen blob | 190 |
| of those, rows the instrument does not reproduce | 9 |
| `rewritten` rows, each with a reason | 90 |
| reason words in the closed vocabulary | 17 |
| specifier rewrites recorded in the ledger | 272 |
| named exports recorded in the ledger | 28 |
| `carried` rows needing neither edit | 57 |
| barrels, entries, api-extractor configs, goldens | 17, 19, 19, 19 |
| lines of golden | 3327 |
| cross-entry rows, against rule 9's 55 to 57 | 56 |
| augmentation rows, over two files | 5 |
| `carry-apply.mjs` self-test cases | 21 |
| scripts whose main guard now refuses below the floor | 32 |

## E. The closing round

**Behaviour-only closing round, 2026-10-31.** Forbidden to its lenses: wording, prose quality, house
voice, naming, citations, counts quoted in prose, documentation, coverage percentages, missing tests taken
as findings in themselves, doubles and mocks. Four lenses over `ce7531f`, each in its own git worktree at
that commit, each writing only in its own scratch directory, and each required to reproduce every claim by
running a command whose output it pasted: one told to argue the nineteen goldens are wrong and that every
later wave inherits it, one told that the specifier reader is wrong in the way this bundle was burned by
on 2026-09-28, one told that the ledger does not hold what it claims and that the 41 re-verdicts hide a
change, and one given the side that a host installing this package is worse off than with the frozen one.
A finding had to be one input on which a mechanism does the wrong thing, a false green, a false red, a
wrong write or an operational failure, and a claim a lens could not reproduce was listed as retracted.
**My own reading, written before any lens returned, was wrong three times out of four.** I expected a
published entry to refuse to load in node on the `export *` precedent, and no entry does; I expected one
or two of the 41 re-verdicts to carry a reason narrower than its diff, and a token comparison refutes it
for all 41 bodies; I expected the specifier reader to be a weaker fourth copy, and its three regexes are
verbatim the tested ones, with the defect in the destination computation I had not considered. What I had
right was that the ledger is read by nothing. **20 numbered findings, eight of them blocking.** Everything
that held is in the second half of this section's items, because a lens that reports only hits is not
worth sitting.

1. **Every guard in this repository was a silent no-op on Node 24.0 and 24.1, versions `engines`
   admitted.** **Confirmed** [blocking] 33 files gate their body on `import.meta.main`, which first
   exists in Node 24.2.0, while `engines.node` said `>=24.0.0` in both manifests with no `engine-strict`
   and no `.nvmrc`. I reproduced it myself with a 24.1.0 binary: `scripts/check-api-report.mjs --package`
   over a path that does not exist printed zero bytes and exited 0, where 24.15.0 refuses, and
   `scripts/check.mjs`, `check-crossrefs.mjs`, `check-evidence-corpus.mjs` and
   `check-record-closing-round.mjs`, the gate that forced this round, all did the same. CI was not
   exposed, since `node-version: '24'` resolves to the latest 24.x; a developer machine was. This is the
   cost of the repair of 2026-09-27 that replaced `process.argv.includes('--self-test')` with
   `import.meta.main`, so a fail-open on an import edge was traded for a wider one on an admitted
   version. Repaired at the root in this commit, in both halves: the floor is raised and declared strict
   so the environment cannot be installed, and each of the 32 scripts whose guard is its own refuses with
   exit 2 and a reason rather than skipping, which is watched going red on 24.1.0 in section D.
   `HARDENING-2026-09-27-census-provenance.md` carries the correction and `00-foundation.md`'s discipline
   rule 8 is extended so no later guard rests its own entry-point test on a feature newer than the floor.
2. **MFT-07's scan does not exist, so a module that publishes nothing is green.** **Confirmed**
   [blocking] `20-execution.md` fixes MFT-07 before the goldens and this commit wrote the goldens without
   it, with no register row for it, so `npm run check` cannot even report it awaiting. Reproduced: a
   default-only event module with a barrel line, built, gives the ABI gate exit 0, zero mentions in any
   golden, zero runtime keys and `check.mjs` reporting OK. Today's content is clean, since all 124 barrel
   lines publish something and no module under an owned directory is unnamed, so what is blocking is the
   ordering and the way later waves add events and exceptions. Owed, section G.
3. **Nothing reads `carry-ledger.json`, so a carried security guard can be changed with every gate
   green.** **Confirmed** [blocking] `isSafeIdentifier` in `src/sdk/identifier.ts`, a ledgered `carried`
   row, made to return true for any string: every design gate of this bundle, `npm run check`, `gate sol` with
   build and typecheck, knip and the suite all stayed green, with lint reporting the same 30 pre-existing
   problems and none in the edited file. A `frozenBlob` overwritten with forty zeros is green too. The
   one partial cover is the golden, which does catch a changed published signature, but 131 of the 190
   carried rows are unpublished so no golden exists for them, and for the other 59 the cover is the
   signature and never the body. `carry-apply.mjs` asserted the opposite in the present tense; its
   docblock is corrected in this commit and the gate is owed, section G.
4. **A re-verdict to `rewritten` with a declared reason, plus an unrelated body edit, passes end to
   end.** **Confirmed** [blocking] `src/utils/crypto.ts` re-verdicted with reason `doc-comment` and `||`
   flipped to `&&` in a key-id MAC check, so the comparison stops being constant time: the manifest
   regenerated without complaint and every gate stayed green. `build-carry-manifest.mjs` holds four of
   the seventeen reason words against data and accepts the rest as typed, and nothing holds the ledger's
   keys against the `carried` set, so the stale row for the re-verdicted file is unnoticed. This is the
   2026-09-25 panel's shape with a sharper subject: that panel swapped labels, this one ships a change
   under one.
5. **Deleting a ledgered `carried` file is green.** **Confirmed** [blocking] `commands/tenant_seed.ts`
   removed: every gate green, while `commands.json` still names the command and the build no longer holds
   the file, so `node ace` fails to load it. Nothing checks that a landing row's destination exists. The
   same absence as finding 3 and closed by the same gate.
6. **The instrument does not reproduce 9 of its own 190 `carried` rows.** **Confirmed** [blocking]
   A re-run against a scratch tree writes nine bodies that differ from the committed ones and do not
   compile, because `mapTo` maps a specifier to the target file's new path and a `seam-types` or `split`
   target no longer holds the declaration. I verified one myself: the ledger for
   `scope/cache_bootstrapper.ts` records `../bootstrapper_registry.js` becoming `../types/bootstrapper.js`
   and the tool computes `./bootstrapper_registry.js`, which exports only a default class. The tree is
   correct, all 190 rows reverse, and section B is what was wrong. Repaired in this record rather than in
   the tool, because the committed bodies are right; teaching `mapTo` the declaration homes is owed with
   the gate of finding 3, which is what would hold it.
7. **A mutant that corrupts 111 of the carry's 280 outputs survived the self-test.** **Confirmed**
   [blocking] M6, the multi-edit cursor, because every rewrite case among the 16 applied exactly one
   edit, so the cursor stitching untouched text between edits was never read. Six of twelve mutants
   survived. Repaired: five cases, the suite at 21, and the campaign committed at
   `_evidence/round-2026-10-31/kill-carry-apply-mutants.mjs`, which plants each mutant in a scratch copy,
   requires the null mutant green and prints the corruption.
8. **The bare-specifier guard survived even the four cases added for finding 7.** **Confirmed** Mine,
   found while committing that campaign rather than while reading the lens. With `startsWith('.')`
   deleted, all twenty cases passed; `resolveFrozen` joins the importer's directory with the specifier,
   so a package name colliding with a sibling directory resolves into the tree and an import of a
   dependency is rewritten into a relative path, which the campaign now prints as `c/d.js` becoming
   `./d.js`. Even where it resolves to nothing, every bare import in all 280 files would join the report
   of specifiers owing a hand edit. A twenty-first case closes it.
9. **Two of the sixteen cases could not fail.** **Confirmed** Both comment cases used a line comment,
   which the line-start anchor already excludes before the stripper runs, so deleting
   `stripComments` from the site finder passed the suite. The new case puts an import line at the start of
   a line inside a block comment, which is the input on which stripping decides anything.
10. **Three of the five red specs assert something a crash satisfies, so wave 1's refusal is
    unwitnessed.** **Confirmed** [blocking] Mine, found while checking the lens's correction of this
    record's own text. The `scratchRegister` harness copies the whole of `src` into a `node_modules` path,
    which the carry grew from 2 files to 303, and the child now dies at `node:internal/modules/run_main`
    before `register()` runs, so the assertion `run.status !== 0` is satisfied by a load failure and the
    refusal is never reached. Two of the three would stay green on that assertion with the refusal
    deleted. My section G said all five pinned a provider that bound nothing; that is true of the two
    in-process ones and false of these three. Owed, section G, and it is wave 1's guarantee rather than
    this wave's.
11. **`stripComments` desyncs on a regex literal holding a quote.** **Confirmed** `/"/g` opens a string
    that runs to the next quote, flipping the state for the rest of the file, so comments stay live after
    it; the converse over-strips real code in eleven test files. 13 of 712 frozen files, two of them
    carried landing files, `health/metrics_exporter.ts` and `services/tenant_healer.ts`. No byte changed,
    because neither has an import-like string in a comment after its desync point. **Not repaired here**,
    with the reason named: the module is the one both censuses are pinned to by rule 12 and the one the
    ABI stamp digests, and a fix may change a census rather than move it, which is a deletion and a
    rebirth in its own diff. Owed, section G.
12. **`namedExportNeeded` could write a line that does not parse, or a duplicate one.** **Confirmed**
    `export default class extends Base {}` yielded the name `extends`, and `interface` and `type` were
    missing from the already-exported test so a file declaring `export interface Foo` with
    `export default Foo` was told it needed an export it had. No file of this corpus is of either shape
    and the 50 appended exports all compile. Repaired, with two cases.
13. **The ABI gate is green over a stale `build/`.** **Confirmed** It judges whatever is in `build/` and
    never compares it with `src/`, so a line appended to a published barrel without a rebuild leaves the
    gate at exit 0. CI builds first and the header says the run is after a build, so what this costs is a
    local green describing a surface the source no longer has. Owed, section G.
14. **When one entry's extraction throws, eleven unchanged entries were told their API changed.**
    **Confirmed** The judgement is skipped, so the reports keep the `ae-forgotten-export` lines ABI-08
    takes out in memory, and the comparison with each golden reports a change that is the skipped
    judgement. The run was correctly red and `--update` correctly refuses to write over a violation, so
    what this costs is the real cause being one line in thirteen and the printed remedy being wrong for
    all eleven. Repaired: the per-entry line is suppressed when the judgement was owed and did not run,
    and one line says so instead.
15. **`discoverSatellites` cannot see a satellite whose `exports` has the shape sol itself publishes.**
    **Confirmed** `configure_kit.ts` resolves through `resolve(dep + '/package.json')` and then
    `resolve(dep)`, and neither reaches a `{ "types", "import" }` conditional map, which is the shape
    `03-abi.md` permits and sol uses. Three fake satellites differing only in their `exports`: the string
    and `{types, default}` are discovered, `{types, import}` is omitted from `--list-satellites` with no
    warning, so `--with=<it>` would never publish its migrations. No satellite exists in this repository
    yet, and this becomes blocking for the first one packaged as sol is, which the publication plan has
    in it. Owed, section G.
16. **The 41 re-verdicts hide nothing, which was the lens's own assignment to refute.** **Confirmed** as
    a clean result. The set derived from the manifests at `26a1f21` and `ce7531f` is exactly 41, and each
    tree body compared with its frozen body by TypeScript token stream, comments ignored and specifiers
    target-mapped, changes no code token its reason does not name: 16 are code-identical, 17 differ only
    by the appended export, one by an `export` keyword, one by a trailing comma an import reflow dropped,
    five replace a declaration with an `import type` whose declaration is verbatim at the new module, and
    one is item 11's facade.
17. **The goldens are right, and so is the cross-entry ledger.** **Confirmed** as a clean result. About
    25 planted defect shapes were each caught with a specific message, among them a hidden type through a
    plain parameter, a `typeof`, a heritage clause, a namespace import, a type-parameter default, a mapped
    type, a merged interface, an owned-directory type no barrel exports, a relative-module augmentation, a
    DOM-only global and an undeclared package. An independent recomputation of the first layer produced
    57 references of which 56 are the committed rows exactly, the 57th being an unexported `unique symbol`
    used only as a computed key, which api-extractor itself exempts. Zero declarations sit in a directory
    their entry does not own and none is published twice. The self-test genuinely ran its 198 cases in
    558 seconds with the stamp unchanged.
18. **A host is not worse off, and on load it is better off.** **Confirmed** as a clean result. Installed
    from a tarball and resolved by package name, 19 of 19 entries load in a booted application and 16 in a
    bare process, with no `SyntaxError` and no conflicting export on any of the 303 modules, which is the
    `export *` beside `export { default as X }` shape this repository has been burned by and which is
    absent. EGR-06's red set is exactly the three the decision of 2026-10-01 predicted, `/health`,
    `/observability` and `/jobs`, traced to five modules importing the router or logger service at module
    top; the frozen package was worse, with four. 446 declared names match runtime exports exactly in
    both directions. The single-kernel refusal fires in a real host with the legacy kernel planted, item
    6's `configure --with=audit` works against the built package and is idempotent, and item 11's fixture
    emits with no TS2883.
19. **One re-verdicted row's reason was narrower than its change.** **Confirmed** `src/sdk/contract.ts`
    took `doc-comment` while its destination moved out of `sdk/unpublished/` and its entry from
    unpublished to `/sdk`, which is a publication, and its sibling `src/sdk/brands.ts` took
    `forced-export` for the same move. The bodies hide nothing and the goldens show both publications, so
    what was wrong is that no word named the move. Repaired: a seventeenth word, `published-up`, with
    rule 9 of `24-layout.md` as its authority, on both rows.
20. **Two disclosures that are not defects of this commit.** **Confirmed** The frozen `typesVersions`
    fallback is gone, so a host on `moduleResolution: node10` resolves no subpath, which `bundler` and
    `NodeNext` both do and which the TypeScript this repository pins deprecates. And `/jobs` fails to
    load without `@adonisjs/queue`, an optional peer, which is inherited from the frozen package, accepted
    in the owner map's own comment, and caught with a warning by the installer. Neither is repaired and
    both are written here so a later reader does not meet them as a surprise.

## F. What the round changed in this record

Four things this record asserted before the round are corrected above rather than quietly edited, because
a record whose corrections are invisible is the defect its own gates exist to make visible.

**Section B claimed the instrument made both edits on every `carried` row.** Nine rows were finished by
hand, and a re-run does not reproduce the commit. Finding 6.

**Section B claimed the 190 rows were held.** They are reversible and nothing reverses them. The word was
doing work no mechanism does, which is the conventions' first line. Finding 3.

**Section G diagnosed all five failing specs as pinning a provider that bound nothing.** True of two,
false of three, and the three are worse than stale: their primary assertion is satisfied by the child
crashing. Finding 10.

**Section G listed item 6 and item 11's fixture as owed without saying what was unknown about them.** Both
claims are now measured and both hold. What remains owed is their committed form, which is a different
and smaller debt than the record implied. Findings 18 and 4 of section C.

The round's own reproductions ran in four worktree scratch directories and only one is committed, the
mutant campaign of findings 7, 8 and 9. The other reproductions are recipes in this record rather than
scripts in the tree, which is weaker than the precedent of `_evidence/decision-10-2026-09-18/` and is
named in section G rather than glossed.

## G. What is left, named

**Red, and both are a decision rather than a defect.**

- **`npm run lint`, 30 errors**, all `@typescript-eslint/no-explicit-any` (17) and
  `no-non-null-assertion` (13), inside the glob wave 1 widened to `packages/*/src/sdk/**` and
  `src/exceptions/**` writing that it starts enforcing in the commit that creates the first file under
  it. **This is that commit.** The sites are the satellite ABI's own type design, `sdk/manifest.ts` 8,
  `sdk/unpublished/dependencies.ts` 8, `sdk/hook_registry.ts` 5 and `sdk/resolve_tenant_repository.ts` 3
  among them. Either those 30 sites lose the escape hatch or the glob narrows with named debt, and
  **whether a carry may change the shape of a published ABI to satisfy a lint rule is not a carry's
  call**. The user has it. **Answered on 2026-10-31: the sites lose the escape, as type design rather
  than as cleanup**, and the pass is below under its own heading.
- **Five specs of `tests/@guarantees/isolation/unit/isolation_provider_wiring.spec.ts`**, wave 1's, in two
  classes the round separated. Two run in process and fail because the provider now orchestrates the
  installers while their fake application has no container. The other three run a child process that no
  longer reaches `register()` at all, so **wave 1's refusal is unwitnessed and two of them would stay
  green with it deleted**. The harness copying the whole of `src` into a `node_modules` path is what
  stopped scaling at 303 files. Finding 10.

**Landed after this record, and it was the first of the owed items below.**

**`scripts/check-carried-diff.mjs`, with 75 self-test cases and an `active` register row**, closes
findings 3, 4 and 5 and carries finding 6 with it. Rules 1, 2 and 3 are the reversal, the ledger's keys
against the `carried` set in both directions, and the existence of every landing destination; they need
nothing but this repository and they report 190 of 190, 190 against 190, and 280 of 280. Rule 4 is the one
the owed text got wrong in an instructive direction: it asked for `git rev-parse` where the frozen tree is
reachable, and a second root of trust was available all along without it, since the committed census
`_evidence/carry-surface.json` carries a sha256 of every frozen body with CRLF folded to LF and rule 12 of
`check-evidence-corpus.mjs` pins that census to the instrument that measured it. So the census half runs
everywhere and holds all 190, the `git ls-tree` half runs with `--corpus` and holds all 190, and what a
bare run cannot do is named in its own output rather than left to this page: a body, its `frozenBlob` and
its census row can still be rewritten together, with `census-derivations.json` after them, which is four
coordinated edits in three artefacts and the footing `invariant-bodies.hash.json` already stands on.

Rule 5 judges the 42 rows whose every reason is mechanical, `doc-comment`, `formatting`, `forced-export`
or `published-up`, and all 42 are explained: 8 by an inserted `export` keyword, one by the trailing comma
this record left unexplained, which is `src/commands/tenant_doctor.ts` and which `formatting` names
exactly, and the rest by nothing at all beyond their comments. Two measurements correct the text that
owed it. **The predicate is a parse and not a scanner loop**, because driving `ts.createScanner` directly loses
the file after a template substitution: it read the `}` of a `${...}` as a close brace, met the next
backtick and swallowed everything to the one after it, which put real code and whole doc comments inside
single tokens and made 27 of the 42 rows read as differing. And **`forced-export` admits keywords rather
than a keyword**, since `src/utils/cache.ts` needs three. Finding 6's declaration homes are written down
as eight entries over four frozen targets, held in both directions, and held again by re-deriving all 272
specifier edits of the 184 TypeScript rows from them, which is the measurement that closes it; the fourth
target is `rewritten` for `wave-2-anchor` rather than for `seam-types` or `split`, so the sentence that
owed this named three of the four. **`carry-apply.mjs`'s own `mapTo` is unchanged**, so a re-run of the
writer over a clean tree still writes those nine modules the way it did: what is closed is that the
committed bodies follow from something written down and held rather than from a hand, and teaching the
writer is a separate diff over a tool this repository forbids re-running.

A campaign of 40 mutants over the gate is committed at
`_evidence/round-2026-10-31/kill-carried-diff-mutants.mjs` and leaves none alive. Its first run, over the 34 mutants it carried then, left five, and all five were cases that could not
fail rather than rules the gate lacked: a tree id read as a blob where the assertion looked only at the
blob, an export clause test the two equal streams
satisfied anyway, a row that is not TypeScript with no fixture of that shape, the `import` guard in
`boundNames` no case reached, and a corpus check whose refusal the git failure produced as well. The
named export MFT-07 appends is held as a recorded edit and NOT as an owed one, which is MFT-07's scan and
the item below.

**`scripts/check-barrel-covers-modules.mjs`, with 62 self-test cases and an `active` register row**,
closes finding 2. The name is the one `22-manifest.md`, `24-layout.md` and the carry-verdicts record
wrote for it, two of them in the present tense, and the file did not exist. It judges six rules.
MFT-07's Statement is rule 1, every `.ts` module sitting directly in a directory a barrel entry owns
appears in exactly one `export *` line of that entry's barrel, and its Mechanism's second half is rule
2, a barrel carries those lines and nothing else, with `export { default as X } from` refused by name
because that is the spelling 38 lines of the frozen `/events` and `/exceptions` barrels used.
`24-layout.md` section 1's added rule is rule 3, a line reaches only a directory its own entry owns,
which is what keeps `src/<entry>/unpublished/` meaning something. **Rule 4 is finding 2's own
measurement**: a module a line names declares at least one named export, because the reproduction was a
default-only module publishing nothing with every gate green. Section 2's reading that a module entry
has no barrel is rule 5, so an `index.ts` appearing in `src/commands/` is red rather than a door nothing
reads. Rule 6 is the one no owed text asked for and the tree needed: an owned directory the disk does
not have is declared in `packages/sol/entry-directories.debt.json` with its reason, held in both
directions so the list only shrinks, because without it a typo in a directory list takes a whole
directory out of rule 1 in silence. **The one declaration today is `src/contracts/`**, which section 3's
table gives `/observability` with a file count of zero and whose interfaces arrive with wave 6; the
declaration is a file of its own rather than a field of the owner map, because `readOwnerMap` refuses an
owner map carrying a field it does not read and one of the ABI gate's 198 cases plants exactly that.

**What it measured when it landed: the content is clean.** 124 lines over 17 barrel entries, 124 modules
covered, every line publishing something, both module entries without a barrel. So the late landing cost
this tree nothing and the ordering everything after it. Both halves were watched going red on the real
package and restored: a default-only `src/events/ghost_event.ts` with a barrel line, which is finding
2's reproduction and which rule 4 names, and the same module with its line removed, which rule 1 names.
A campaign of 29 mutants over the gate is committed at
`_evidence/round-2026-10-31/kill-barrel-mutants.mjs`. **Two readers here are a parse rather than
`carry-readers.mjs`'s `declaredNames`**, and the reason is not the regex: that reader answers which
names a file declares, so it returns a default-only class's own name and the word `default`, and
`export *` re-exports neither.

**The thirty lint sites, repaired as type design.** The user's answer of 2026-10-31 to the first red
above was that the sites lose the escape and that the work is type and mechanism design rather than
cleanup, since an `any` on the surface a satellite compiles against is a hole in somebody else's
package. `npm run lint` is green over `packages/` with no debt file and no narrowed glob.

**What was measured before anything was edited, because three of the thirty were not what they looked
like.** Removing all thirteen non-null assertions at once and typechecking said that **twelve are
load-bearing and one is a no-op**: `contract_version.ts:96` asserted `result.message` on a value a
discriminated union had already narrowed, so `no-non-null-assertion` was flagging an assertion that
asserted nothing. The two published seams typed `() => Promise<any>` were measured by compiling the
real `@adonisjs/redis` service against a minimal interface of the four commands and the `exec` the
counter actually drives, and it satisfies it; the published container resolver was measured the same
way against three candidate shapes, and `make(key: symbol): Promise<unknown>` is satisfied by both
`app.container` and an HTTP context's request-scoped resolver. That last one **removes a cast rather
than moving one**: `resolve_tenant_repository.ts`'s docblock called `TENANT_REPOSITORY as any` the one
unavoidable cast in the package, and it was only unavoidable because the parameter was typed `any`.

**Twelve assertions and seventeen `any`s, by what replaced them.** A shared iterator in
`concurrency.ts`, where a bounds check would have been worse than the assertion rather than better,
because `T` may include `undefined` and a worker that skipped such an item would drop work silently;
the pull is `next()` and not `for...of`, because a `for...of` body that throws closes the iterator for
every other worker and the module's Failure isolation paragraph is written over the opposite.
`Capitalize<E>` and `charAt(0)` for the declarative key in `hook_registry.ts`, whose store becomes
`TenantLifecycleHook<never>[]`: a hook of any context is assignable to it, so three of that file's
four `any`s disappear with no cast at all and the fourth, the read in `run`, is one cast where the key
proves the context. `error: unknown` with the message read once, which also repairs a latent defect:
`error?.message` off an `any` is `undefined` for everything a hook can throw that is not an `Error`. A
`isRecord` predicate in `manifest.ts`, which is MFT-08's own parser, replacing eight `(entry as
any).pkg` reads and the module's three hand-written copies of the same narrowing, so the file now
carries no cast at all. Pairs that travel together in `configure_kit.ts`, where the name and the file
were separated and the file looked up again. And one record per node in
`sdk/unpublished/dependencies.ts`, replacing three parallel maps whose parallelism was the entire
truth of five assertions: the queue and the ready list hold nodes, so every read comes off something
already in hand, and the loops pull with their own condition instead of asserting a non-empty queue.

**What it cost in mechanism, which is the half a reviewer should check.** Nine carry rows changed, so
the manifest reads **186 `carried` and 94 `rewritten`** where the carry measured 190 and 90. Four rows
left `carried`, and their four ledger rows left with them, which is what rule 2 of
`check-carried-diff.mjs` demands in both directions; that gate caught all four files three ways
before the ledger was touched, by rules 1, 2 and 4, on the first real change after it landed. The
vocabulary gained an **eighteenth word**, `abi-rigor`, and it is the fifth held against committed
data rather than declared: a row claiming it must land inside the surface `eslint.config.js` enables
the two rules on, `ABI_RIGOR_SURFACE` is held against that file's globs in both directions by a
self-test case, and what holds the other direction is `npm run lint` itself, which is red while one
escape survives inside those globs. **Rule 5's mechanical set fell from 42 rows to 39**: three rows
that were `doc-comment` alone now carry a hand-made type change, which is not predictable, so they
left the set the gate can judge by token stream. That is a real loss and the count is the only trace
of it, which is why it is in two docblocks and here.

**Five planted states, and three of them is the honest count.** The type-level form of watching a
guard fail is planting what the `any` used to accept and seeing the compiler refuse it. A Redis stub
with no `pipeline`, one whose pipeline is missing the `zcard` the reading depends on, and the same hole
passed through `ExecuteExtensionOptions` are all refused now and all compiled before. The other two are
not refusals and are recorded as such rather than counted: a `make` taking no parameters is assignable
to `make(key: symbol)`, because a function of fewer parameters is assignable to one of more, so what
the resolver's change buys is the published key kind and the cast it deleted and not a caller it turns
away; and a hook registered for `provision` was already refused a restore context by `before<E>`'s own
signature, so the store's `any` was an internal hole, which is what its docblock claims and no more.

**And the golden moved, which is the review artefact.** Only `etc/sol.sdk.api.md`: three `any` sites
replaced, and two new published interfaces, `RateLimitPipeline` and `RateLimitRedis`, which are sol's
own types rather than an import and are therefore what ABI-03 asks of a published signature. 186 rows
hold against `git ls-tree e861abd` with the frozen repository given, 36 of 41 specs pass as before with
the same five wave-1 failures, and the committed campaign of 40 mutants over the carried-diff gate
still leaves none alive over the new row set.

**Finding 15 repaired, and the fixture it is held by.** `resolvePackageRoot` had two routes and both
resolve a module specifier, so a package whose `exports` map is the conditional form ABI-01 closes
sol's own map to answered neither: it exports no `./package.json`, so the first route is refused, and
it offers no `require` condition, so the second is refused too. Reproduced before anything was
edited, with three fake satellites differing only in that map: the bare string form and
`{ "types", "default" }` were discovered and `{ "types", "import" }` was not, with no warning.
`packages/sol/tests/fixtures/satellite_exports/` is those three, committed, and
`behavior_satellite_discovery.spec.ts` is the seven cases over them. The repair is a third route that
resolves no module at all: it walks the host's own `node_modules` chain, nearest first and then each
parent's, which is how node finds a package DIRECTORY, so no map and no condition is consulted.

**The order of the three routes is the part a reviewer should check, because the cheap route first
would have made a working host worse off.** Under pnpm `node_modules/<dep>` is a link and the two
resolving routes return the realpath behind it, measured here as
`node_modules/.pnpm/<dep>@1.0.0/node_modules/<dep>`, while the walk returns the link.
`satelliteMigrationDirs` turns whichever root it is handed into the relative path Lucid records as
`adonis_schema.name`, so a satellite moved from one to the other has every migration it has ever run
renamed underneath it and run again. The walk is therefore last, where it fires only for a package the
first two routes answered with nothing, and a case builds a linked store and pins that: it is the one
case of the seven that the walk-put-first mutant fails, and the only reason it exists.

**Four mutants, each killed by a different case.** The two frozen routes alone, which is the defect
itself, fails three of the seven, the discovery case, the migration case and the aliased install. The
walk put first fails the linked-store case alone. The walk refusing to look in a parent fails the two
cases whose fixtures npm hoisted. And the walk comparing the name it finds inside with the name the
host asked for fails the aliased install, which is the claim that mutant exists to hold: under
`"sat": "npm:other@1"` the directory is the host's name for the package and the manifest inside
carries the real one, so comparing them would turn an alias install into an undiscoverable satellite.
The campaign is a recipe rather than a committed script, because it patches a kernel module in the
working tree rather than a gate in `scripts/`.

**What it cost in mechanism.** The vocabulary gains a **nineteenth word**, `exports-shape`, on
`src/sdk/configure_kit.ts` alone, whose row now reads `old-name, abi-rigor, exports-shape`. It is
declared and not held, which is the honest half: the row was already `rewritten`, so no ledger row
moved, `186` and `94` do not move, rule 5's mechanical set stays at 39 because none of the three words
is mechanical, and nothing in this repository compares a `rewritten` body with its frozen one. What
makes this row answerable is the spec and this paragraph. The goldens did not move, and the one thing
that did go red on the way is worth keeping: the ABI gate refused a `{@link resolvePackageRoot}` the
new docblock wrote, because api-extractor will not resolve a link to a declaration no entry exports,
which is the `doc-comment` class the carry already knows, caught this time before it was committed.

**Three disclosures, none of them repaired here.** A pnpm host's migration ledger name carries the
satellite's version, since the realpath does, so a version bump renames what Lucid has recorded. A
satellite npm hoisted above the host root gets a ledger name beginning `../`, which resolves and
escapes the application root. Both are inherited whole from the frozen package, both are what routes
1 and 2 already did for every satellite they answered, and repairing either is a decision about the
migration ledger rather than about discovery. And `{ "import": <js> }` alone, ABI-01's second admitted
shape, is in the same class as the third and covered by the same route, so it has no fixture of its
own: it could not fail independently of the one that has.

**What no route covers**, written here rather than left for a reader to discover: a Plug'n'Play host
installing a satellite that does not export `./package.json`. There is no `node_modules` chain to
walk and the map refuses both resolving routes. That is a narrower hole than the one this closes, and
it is a hole and not a covered case.

**Owed by this wave, and the first is the largest.**

- **ABI-03's scan has no name**, which the item this list used to carry did not know. Its Mechanism in
  `03-abi.md` names a scan over every golden for identifiers resolving outside sol's own module graph
  and names no file, in any document of the bundle, so the register cannot carry a row without
  inventing a filename the design never wrote. Naming it is an edit to an invariant body and therefore
  a record with a behaviour-only closing round. The register says so where a row would be, and names
  what is covered meanwhile: a type from a package sol does NOT declare is already refused by ABI-01's
  rule over the import lines of the shipped declarations, and the uncovered half is a type from one of
  the five sol does declare, which is ABI-03's own allowlist. **ABI-04's and ABI-05's rows landed**, by
  the names `03-abi.md` writes, `check-abi-demand.mjs` at wave 11 and `check-deprecation-dates.mjs` at
  wave 2, and the awaited count `npm run check` prints moved from 62 to 64.
- **ABI-05's subject is already here and already violated**, which is the first thing writing those rows
  measured. `src/audit/audit_log_service.ts:35` carries `@deprecated Renamed to {@link LogOptions}` with
  no removal date, and `etc/sol.audit.api.md` prints the tag on `LogActionOptions`, while ABI-05 requires
  the form `removed no earlier than <ISO date>`. It is a carried alias rather than anything this wave
  wrote. Closing it is a date, which is the user's to choose, or the scanner that refuses its absence.
- **The carried suite**, 335 specs and about 44,000 lines, which is item 1's other half. Nine spec files
  exist in the tree today, all wave 1's.
- **`stripComments` and regex literals**, finding 11, in its own diff, because the module is pinned by
  rule 12 and digested by the ABI stamp and the fix may change a census rather than move it.
- **CFG-05's two markers**, `CFG-05 choke` in `src/boot/assert_membership_gate.ts` and `optionality` in
  `src/identity/resolver_contract.ts`, with the spec and mutant `anchor-debt.json` names for wave 2 and
  `11-config-boot.md` beside them. The gate reports all four as declared debt and the first two as
  `file carried and marker pending`.
- **BND-01's register, `sol.membership.json`**, which had no wave at all until the layout of 2026-09-24
  gave it this one.
- **The metering contract, MTR-01 and MTR-02**, which finding 20's neighbour measured from a host:
  `QuotaReservation` is absent from `/metering` while six rows of `CROSSWALK.md` route it there, and the
  other 137 sol-bound rows compile.
- **Item 11's satellite fixture and item 6's configure run, as committed fixtures** rather than as
  measurements in a scratch directory.
- **`discoverSatellites` and the conditional exports map**, finding 15, before the first satellite is
  packaged. **Landed 2026-10-31**, above, with three committed fixtures and the nineteenth reason word.
- **The source-versus-build check**, finding 13, so a local green cannot describe a surface the source no
  longer has.
- **The round's reproductions**, section F's last paragraph: one campaign is committed and the rest are
  recipes.
- **The published surface carries 24 `any` and the ABI rigor glob reaches 3 of them**, which is the
  measurement the lint pass below made and the reason it is owed rather than done. The 24 are in nine
  of the nineteen goldens: `/observability` 6, `/isolation` 4, `/middleware` 4, `/commands` 2,
  `/health` 2, `/sdk` 3 before the pass and 0 after it, and one each in `.`, `/audit` and `/models`.
  **So the rule's subject is two directories and the thing it is for is the published surface**, and
  the two overlap in three sites. The mechanism that would have the right subject reads the goldens
  rather than the source, needs a declared debt list that only shrinks for the 21 that remain, and is
  a new invariant rather than an extension of ABI-03, whose subject is a third party's type and not
  the absence of one. Named here rather than built, because a new invariant is a record with a
  behaviour-only round.
- **`useUnknownInCatchVariables` is `false` in the root tsconfig**, so every `catch (error)` in the
  package binds an implicit `any` that no lint rule can see, and the rigor block bans the explicit
  spelling of exactly that type. Measured while repairing `hook_registry.ts`, whose `#logAfterFailure`
  took `error: any` and read `error?.message` off it, which is `undefined` for everything a hook can
  throw that is not an `Error`. Turning the flag on is a repo-wide change with its own blast radius
  and it is not this pass's.

**Carried forward from the record of 2026-10-06, still open.**

- **The second round's repairs are unwatched**, its section F: a case per repair seen failing with its
  clause off, the eight unused fixtures given cases, and a mutant pass over the repairs.
- **A Node builtin in a golden import line, and a global `@types/node` declares, are accepted without
  resolution or directive**, on the footing that a host compiling for Node carries `@types/node`.
- **The closed `exports` shape refuses legal shapes sol does not write.** A package needing one owes
  ABI-01 a reading measured against hosts rather than a widening.
- **`03-abi.md` section 9's decision 1** stays open, as `DECISION-2026-10-01-cross-entry-class.md` left it.
