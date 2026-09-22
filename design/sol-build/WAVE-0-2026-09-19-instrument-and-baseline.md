# Wave 0, 2026-09-19: the instrument here, the baseline off the frozen tree

The first code in this repository. `20-execution.md`'s wave 0, as
`DECISION-2026-09-19-greenfield-execution.md` section C re-pointed it: `03-abi.md`'s ABI-01 and ABI-02
land in this root's `scripts/`, and the baseline they are diffed against is captured read-only from
the kernel sol replaces, frozen at `e861abd`.

Three deliverables, all built and all run. Every measurement in this record has a file in
`_evidence/wave-0-baseline/`, and the frozen tree ends the wave with the same thirteen modified paths
it started with, which is what decision 1 means by frozen.

## A. What landed

1. **`scripts/check-api-entry-coverage.mjs`**, ABI-01, new code because the instrument exists in
   neither tree: the frozen root holds 75 scripts and the only api-extractor one among them is the
   golden differ (`_evidence/greenfield-2026-09-19/g5_instrument_is_a_deliverable.txt`). It reads JSON
   and nothing else, so it runs in a tree with no `node_modules`, which is the tree it is first run in.
2. **`scripts/check-api-report.mjs`**, carried from the frozen root with ABI-02 added and three ways
   of passing without verifying anything removed.
3. **`_evidence/wave-0-baseline/`**, twenty goldens captured from the frozen package through a scratch
   package, with `capture.mjs` beside them so a reader can re-run it and `RESULT.txt` recording what
   it did.

## B. ABI-01 is six rules, not one, and five of them stop the cheap way out

ABI-01 says an entry point without a golden fails. A gate that checks only that is satisfied by
sixteen configs that all pin the main entry and produce sixteen copies of one golden, so the rules are:
an `exports` key with no config; a config with no key; a config whose golden was never committed; a
config whose `mainEntryPointFilePath` is not the declaration twin of what its own key publishes; a
config name the golden gate's enumerator cannot see; and a run that found no package at all, which is
a violation rather than a pass because `README.md` section 4 already records four scripts here that
exit zero over a corpus they never walked.

**The first run is red with exactly sixteen**, which is the number `03-abi.md` section 2 carries, and
the four configs the frozen tree does have pass all six rules including the fourth
(`_evidence/wave-0-baseline/w0-1-abi01-red-run.txt`). Ten self-test cases, one per rule plus two null
mutants.

**One of those rules was inert when it was written and its own self-test caught it.** The fixture for
the enumerator rule used a two-segment subpath, `./models/satellites`, which the name flattener
already handles, so a different rule fired and the rule read as covered while being unreachable. The
shape it can actually see is a subpath containing a dot, and there is now a null mutant beside it so
the rule cannot be tightened into refusing every nested subpath without something noticing.

**The acceptance line it was written from is off by one.** `03-abi.md` line 270 says the gate reports
seventeen entries; the table it is the acceptance for has eighteen rows and `AUDIT-2026-09-14.md` says
"seventeen entry points plus `/commands`". The gate is written against eighteen.

## C. ABI-02's subject is the diagnostic, not the word `Warning:`

ABI-02 says a golden containing a `Warning:` line fails. api-extractor writes the same diagnostic in
two shapes and only one carries that prefix:

```
// Warning: (ae-forgotten-export) The symbol "X" needs to be exported by the entry point
// src/tenancy.ts:147:21 - (ae-forgotten-export) The symbol "run" needs to be exported ...
```

Counted over the frozen goldens, which are clean against `e861abd`: `saas-tenancy.api.md` carries 43
of the first shape and **6 of the second**, and the other three goldens carry 5 more, so the corpus is
54 (`_evidence/wave-0-baseline/w0-2-abi02-real-corpus.txt`).

**So the 49 is exact, and it was never observed until now.** `03-abi.md` section 2 states "49 of them
committed into it as expected content" and marks it **Read from the inventory, not re-observed here**.
43 plus 6 is 49, in the one golden that section names. The number was right and the rule written from
ABI-02's sentence finds 43 of them, leaving six of the forty-nine invisible, which is the failure
ABI-02 exists to end.

The rule's subject is therefore a line carrying an api-extractor message code, which both shapes have
and which is what the tool writes. Nine self-test cases, including the long form, the tsdoc category,
and two null mutants: prose containing the word "warns", and a published symbol named `warningFor`.

**ABI-02's mechanism sentence in `03-abi.md` is corrected in this commit**, together with section 2's
"Read from the inventory, not re-observed here", which this wave observed, and section 7's acceptance
line, which said seventeen entries. The block edit moves an invariant body, so it rides with this
record's closing round and the hash ledger is rewritten once.

## D. The three ways the carried gate could pass without verifying anything

The frozen `check-api-report.mjs` exits zero when no config is found, exits zero when nothing is
built, and reports a partial skip as a pass. In the tree it came from, sixteen of twenty entry points
produced no diff on any change and 49 warnings sat committed inside the goldens, so the gate that was
supposed to catch exactly this could not sound. All three are now violations, and the "nothing built"
message says to build rather than saying the API changed, which is the distinction the frozen
comment was right about.

ABI-02's scan runs first and needs no api-extractor, so the half of this gate that can run in a tree
with no `node_modules` does run. When the import fails, that is a violation too, not a skip.

## E. The baseline, and what it cost to capture honestly

Twenty goldens, 149 api-extractor diagnostics across them. The frozen tree watched four surfaces
carrying 54; the sixteen it never watched carry 95 more.

Four refusals were met on the way, each fixed at its cause rather than worked around, and each is
recorded at the line it governs in `capture.mjs`:

1. A `tsconfig.json` in the scratch package has no inputs, and TypeScript refuses it outright. Each
   config supplies its compilation inline instead, naming the one entry point it analyses.
2. A relative `reportFolder` resolves against `projectFolder`, which is a scratch directory, so every
   run died with one error and no report. Every path is absolute.
3. api-extractor defaults to CRLF on Windows. Three of the frozen tree's four goldens are CRLF and
   the fourth is LF, so that tree is not self-consistent; the capture is LF, which is what this
   repository's `.gitattributes` stores, and `RESULT.txt` reports both the raw and the normalised
   comparison rather than choosing one.
4. **A fix that looked cleaner and silently removed the subject.** Driving api-extractor through
   `ExtractorConfig.prepare` over a config object, to make the package identity explicit, skips
   api-extractor's own bundled defaults and with them the per-message `addToApiReportFile` settings.
   The main golden came back 34,454 bytes instead of 41,656 with **not one `ae-` line in it**: the
   baseline losing the 49 warnings it exists to record, while every count in the run read clean. It
   was reverted and the reason is written at the call site.

**What the capture reproduces.** Three of the four committed goldens come back identical once line
endings are folded. The fourth, the main one, differs by exactly 228 bytes, which is six times the 38
characters of the absolute path prefix api-extractor writes into the long-form warning lines when the
package it resolves is not the one being read. The published surface is identical in all four. That
difference is declared rather than hidden, and `packageJsonFullPath` is not a config-file field, so
closing it needs the programmatic route that section E item 4 measured as worse.

## F. The honesty bound

- **The instrument's own first run here is green over nothing.** Sol has no package yet, so ABI-01's
  only red-first evidence in this repository is its self-test and the frozen measurement. The gate
  becomes load bearing in wave 1.
- **`check-api-report.mjs` has never run its golden diff in this tree**, because no api-extractor is
  installed here. Its ABI-02 half ran against the real corpus; its diff half is carried and unrun.
- **The capture reads a working tree, not a commit.** The frozen tree carries thirteen modified paths
  against `e861abd`; none of them is under `packages/core/etc` or `packages/core/build`, checked.
- **Nothing in this wave proves sol's surface is right**, because sol has no surface. It proves what
  the kernel it replaces published, so that wave 2's seventeen goldens have something to be read
  against. **Corrected 2026-09-21: nineteen.** The count was already eighteen the day this was
  written, under section C of the record this wave executes, and `03-abi.md` gained the nineteenth
  row the next day. `build-carry-manifest.mjs` reads the set out of that document rather than
  carrying a copy, which is why the number now moves with the decision.

## G. The closing round

**Behaviour-only closing round, 2026-09-19.** Forbidden to its lenses: wording, house voice, naming,
formatting, comments, docblocks, documentation, markdown, the shape of this record, counts in prose,
cross references, and anything whose repair is an edit to prose rather than a change to what the code
does. Five lenses over code rather than over a plan. One was told to name, for every self-test case, a
mutation of the gate's source that leaves it green, and to apply it to a copy and run it. One walked
every argument shape an ordinary user would reach by accident. One asked whether the captured baseline
can actually be read against anything. One hunted the places wave 0 reads green over nothing. One was
given a side and told to build the case that wave 0 is worse than not doing it.
They raised 69 numbered findings, each judged by a refutation pass whose default was
`refuted = true` and which returned a verdict for all 69.
**Sixty-three survived and thirteen of those were blocking**, which is a different result in kind from
the pass over the greenfield record the same day, and the reason is that this round had code to run.

**The thirteen blocking are six defects, each found by more than one lens independently.** All six are
fixed in this commit and every fix was watched failing first.

**One. The "nothing built" refusal was unreachable, and the throw behind it discarded everything already
found.** `ExtractorConfig.loadFileAndPrepare` validates `mainEntryPointFilePath` and throws, so the
`existsSync` guard behind it could never fire, `skipped` was always empty, and the unhandled throw
aborted the loop before the accumulated ABI-02 diagnostics were printed. That refusal is one of the
three this record's section D presents as the carry's contribution, so what shipped was an inert
guard with a paragraph about it. The entry is now checked textually before the loader, both the loader
and the extractor run inside `try`, and the summary prints from a `finally`.
**Two. Neither self-test ever spawned its script**, so the whole run block of both gates, which is where
every exit code lives, was asserted by nothing: eleven of fourteen planted mutations survived,
including deleting the no-subject refusal and deleting the non-zero exit. Every case now runs the real
script as a child process and asserts its exit code and its output.
**Three. The most dangerous of those mutations makes the gate overwrite the golden it is diffing.**
`localBuild: false` to `true` and `check-api-report.mjs` rewrites the committed report, after which
the next run is green forever. It now has a case, and the case took three attempts to become real: the
fixture had no `tsconfig.json`, so every extraction failed, the golden was never rewritten whatever the
flag said, and the mutant survived twice while the assertion read correctly. Measured on a working
fixture, `localBuild: true` leaves `goldenRewritten=true` and `false` leaves it false.
**Four. ABI-01 silently dropped any entry published as a conditional export.** `targetOf` tried the
`types` condition first, so `{ "types": "./build/x.d.ts", "import": "./build/x.js" }`, the standard
shape, resolved to the declaration, failed the code-file filter and was dropped with no note, escaping
rules 1, 3, 4 and 5 inside the gate whose one job is that no surface goes unwatched. The surface is now
a runtime condition, `types` is a declaration hint, and a value this gate cannot reduce is a violation
rather than a `continue`. `capture.mjs` carried the same filter and now refuses rather than skips.
**Five. Two switches disarmed a surface and the alarm itself, and neither gate read either.**
`apiReport.enabled: false` makes `Extractor.invoke` return success and no change unconditionally, so a
surface read as verified while nothing watched it. And the diagnostics reach a golden only because
api-extractor's bundled defaults set `addToApiReportFile: true` on six message ids, a switch
independent of `logLevel`: overriding it empties every golden without touching a byte of source, and
ABI-02 then has nothing to find. Measured: the frozen main entry gives 40,720 bytes with 49
diagnostics honestly and 34,454 with zero when that one override is added. Both are refused now, and
the six ids are derived from the installed api-extractor rather than copied, with the run printing
which of the two it used.
**Six. The capture consumed the baseline before it knew it could replace it.** It wiped `goldens/`
first, so a frozen tree that is present but not built, which is what a fresh clone of it looks like,
left zero goldens and exited zero. Reports are now staged in a temp directory and swapped in only by a
complete run, the run refuses on any partial state, and the reproduction verdict is asserted against a
declared number rather than printed. Watched failing in three states, each keeping the previous
baseline: frozen tree missing, frozen tree unbuilt, api-extractor missing.

What follows is every finding and its verdict, in the order the lenses raised them. Fifty of the
sixty-three survivors are material or minor; they are recorded here and the ones that changed code are
the six above.

1. **Change 3 of the carry is unreachable code, and any config that will not load erases every violation already found** [surviving-mutant] **Confirmed.** [blocking] RAN it. Built an e2e root (frozen node_modules junctioned) with a two-surface package. Control, everything built: 3 VIOLACION lines (2 ABI-02 diagnostics found before the loop + 1 diff failure), EXIT=1.
2. **ABI-01 silently drops any exports entry written as a conditional object, which is the shape that declares `types`** [surviving-mutant] **Confirmed.** [material] RAN it. A package exporting {'.': string, './sdk': {types: './build/src/sdk/index.d.ts', import: '...js'}} with only the base config and only the main golden: entries=1 configs=1 violations=0, clean.
3. **Both self-tests exit before the run block, so every refusal, every exit code and the whole golden diff are unguarded** [surviving-mutant] **Confirmed.** [blocking] RAN it. selfTest() ends in process.exit (check-api-entry-coverage.mjs:321, check-api-report.mjs:143), so import.meta.main never runs under --self-test.
4. **capture.mjs deletes the twenty committed goldens before it loads the one dependency that lives outside this repository, and leaves RESULT.txt reading green over the empty directory** [surviving-mutant] **Confirmed.** [material] RAN it.
5. **parseJsonc's string awareness is untested and the fixture's own inline claim about it is false; removing it refuses the real corpus** [surviving-mutant] **Confirmed.** [material] RAN it. Deleting lines 76-82 (the whole inString branch) leaves both self-tests green: casos 10 fallos 0. The same mutant over the real package collapses it: 'entradas publicadas: 0 configs: 0' plus a parse error at position 401, where the shipped gate reads 20 entries and 4 configs.
6. **isConfig has no self-test case at all, so ABI-02's discovery of surfaces is unguarded and can drift from rule 5's premise** [surviving-mutant] **Confirmed.** [material] RAN it.
7. **Rule 4 stops two configs sharing one ENTRY and nothing stops two configs sharing one GOLDEN, which is the same defect it was written for** [surviving-mutant] **Confirmed.** [material] RAN it, both halves. A package publishing .
8. **configNameFor is not injective and `expected` is a Map keyed on its output, so one exports key can silently erase another** [surviving-mutant] **Confirmed.** [material] RAN it. configNameFor('./models/satellites') and configNameFor('./models-satellites') both return api-extractor.models-satellites.json, and the Map built at line 153 is keyed on that output, so the first key is overwritten before any rule runs.
9. **Golden inheritance is claimed by both gates and tested by neither, because every fixture base sets reportFolder to the value the default already supplies** [surviving-mutant] **Confirmed.** [material] RAN it. The fixture base sets reportFolder to '<projectFolder>/etc/', which is exactly goldenOf's default, so inheritance, precedence and the default are one indistinguishable answer.
10. **ABI-02's tsdoc alternative is satisfied by the Warning: alternative in its own fixture, and the corpus contains no tsdoc line to catch the difference** [surviving-mutant] **Confirmed.** [material] RAN it, with byte-exact mutations after the shell ate my backslashes on the first attempt. Dropping the tsdoc alternative from DIAGNOSTIC leaves the ABI-02 self-test green (casos 9 fallos 0), because the tsdoc-category fixture is '// Warning: (tsdoc-...)' and is matched by the FIRST alternative.
11. **DIAGNOSTIC's (^|\s) boundary is untested and its null mutant tests the wrong thing, so the regex can be loosened into failing on a correct API** [surviving-mutant] **Confirmed.** [minor] RAN it. Removing the (^|\s) boundary leaves the ABI-02 self-test green: the a-symbol-named-warning fixture is 'warningFor', lowercase and with no colon, so it cannot distinguish /(^|\s)Warning:/ from /Warning:/.
12. **Every warningsIn fixture puts its diagnostic on line 2 or 3, so truncating the scan is invisible while the real goldens carry diagnostics at line 1155** [surviving-mutant] **Confirmed.** [material] RAN it. Bounding warningsIn's loop to the first 4 lines leaves both self-tests green, because all eight fixture bodies put their diagnostic on line 2 or 3.
13. **An .mjs or .cjs surface is accepted as a surface and then refused by rule 4, so the gate blocks a correct package** [surviving-mutant] **Confirmed.** [material] RAN it. A package whose only surface is './build/src/index.mjs', with api-extractor.json correctly pinning build/src/index.d.ts and the golden committed, is refused: 'api-extractor.json pins <projectFolder>/build/src/index.d.ts but exports key .
14. **capture.mjs re-inlines ABI-02's diagnostic regex instead of importing it, so the baseline's diagnostic count can drift from what the gate refuses** [surviving-mutant] **Confirmed.** [minor] CHECKED, and true as stated, but small. capture.mjs carries the diagnostic regex as its own literal at lines 186 and 223 while importing configNameFor and targetOf from the ABI-01 gate at line 37; DIAGNOSTIC is exported at check-api-report.mjs:61 and imported by nothing anywhere in the repository.
15. **capture.mjs resolves its output against process.cwd(), so running it from anywhere but the repository root produces a fresh green baseline somewhere else and leaves the committed one stale** [surviving-mutant] **Confirmed.** [material] RAN it. Copied the tree to a scratch root, left ONE golden in the canonical copy, and ran `node ../design/sol-build/_evidence/wave-0-baseline/capture.mjs` from a sibling subdirectory.
16. **A config that cannot be parsed is reported by ABI-01 and can be silently skipped by ABI-02, and no case covers either gate's handling of the base config itself** [surviving-mutant] **Confirmed.** [minor] RAN all four mutants plus the extends case. B-configsOf-parse-error-swallowed (line 91's `return {error}` turned into `continue`), A-rule1-exempts-base-config, A-rule2-exempts-base-config and A-surfaces-empty-is-ok all keep both self-tests green.
17. **The "entry not built" violation is dead code: an unbuilt entry kills the gate with a stack trace and discards every violation it had already found** [executor] **Confirmed.** [blocking] Reproduced twice on a faithful replica of the frozen monorepo (root tsconfig.json + packages/core + junctioned node_modules) so the extractor half actually runs. Control run: `paquetes: 1 configs: 4 goldens leidos: 4 verificados: 4` with 54 VIOLACION lines.
18. **ABI-01 passes a package whose entry point is declared types-first, which is the standard modern exports shape** [executor] **Confirmed.** [material] The headline is real and I ran it.
19. **The capture deletes the baseline before it knows it can produce a replacement, and exits 0 after writing nothing** [executor] **Confirmed.** [blocking] Reproduced in a sandbox holding twenty stand-in goldens and a RESULT.txt marked STALE, with only the FROZEN/EXTRACTOR constants patched.
20. **The capture writes its output at the caller's working directory, so a run from anywhere else produces a phantom baseline and reports success** [executor] **Confirmed.** [material] Ran verbatim. HERE is the relative string at line 41 and both OUT (line 46) and the RESULT.txt write (line 231) resolve it against process.cwd().
21. **--package=<dir> is silently ignored, so a run over a subject the caller never named exits 0** [executor] **Confirmed.** [material] Ran verbatim. subjects() at line 214 matches only the separate-token form, so the equals form never enters `named`.
22. **ABI-02's scanner survives a mutation that makes it find 0 of the 54 diagnostics on the corpus it was written for** [executor] **Confirmed.** [material] Both mutants built with a script file (not shell quoting) and run. Truncating warningsIn's loop to `Math.min(lines.length, 10)`: self-test `casos: 9 fallos: 0`, and on the frozen corpus it finds 0 diagnostics where the real gate finds 54.
23. **ABI-01's self-test stays green under four separate mutations of its own mechanisms** [executor] **Confirmed.** [material] All four mutants built and run; all four leave the self-test at `casos: 10 fallos: 0`. (1) Disabling the line-145 code-surface filter: green, and byte-identical output on the frozen corpus.
24. **The golden-diff half writes into the package under test, which for the documented frozen-tree command means writing into the frozen tree** [executor] **Confirmed.** [minor] Confirmed on a replica.
25. **Both gates resolve <projectFolder> as the package directory, while api-extractor resolves it by walking up to the nearest tsconfig.json** [executor] **Confirmed.** [minor] Ran the exact case. Built a root carrying a tsconfig.json with packages/broken beneath it holding no tsconfig.json of its own, a config reading `<projectFolder>/build/src/index.d.ts`, a built build/src/index.d.ts and a clean golden.
26. **The no-argument subject list is a hard-coded packages/, and a partial subject is a pass** [executor] **Confirmed.** [minor] Ran it.
27. **The capture is bound to one machine's paths: the source location is hard-coded and is baked into the baseline's content** [executor] **Refuted.** Refuted as a defect. I reproduced the measurement exactly - committed(LF)=40492, captured=40720, delta=+228, 1165 vs 1165 lines, 6 differing lines each differing only by the 38-character prefix 'C:/multitenancy-package/packages/core/' - and that is precisely what the record already declares.
28. **ABI-01's subject silently excludes any entry point published as a conditional export, and refuses the ones that are** [baseline-usable] **Confirmed.** [blocking] Reproduced exactly against the real `inspect`. `targetOf({types:'./build/src/audit/index.d.ts', import:'./build/src/audit/index.js'})` returns the `.d.ts`, line 145's `/\.(js|mjs|cjs)$/` test fails, and the bare `continue` drops the key with no violation.
29. **ABI-02's alarm is switched off by one line in the config neither gate reads** [baseline-usable] **Confirmed.** [blocking] The defect is real and I made it happen end to end, but the finding's NAMED override is wrong and its proof was incomplete, so read the correction.
30. **The capture's only check that it reproduced the frozen tree is printed and never asserted, and the run overwrites the baseline before it knows** [baseline-usable] **Confirmed.** [blocking] Confirmed by reading and by running. `identical` and `identicalNormalised` are computed at :200-219, pushed into `log`, and never read again; the only exit is :234 `if (failed) process.exit(1)`, and `failed` increments only on an `Extractor.invoke` throw (:174) or a missing report (:180).
31. **Nothing pins the baseline's inputs, and the honesty bound's check cannot fail for the one that matters** [baseline-usable] **Confirmed.** [material] Every sub-fact checks out on the frozen tree.
32. **The capture deletes the baseline before it can replace it, so an abort leaves a truncated baseline beside a RESULT.txt that still describes the whole one** [baseline-usable] **Confirmed.** [material] Confirmed deterministically. `rmSync(OUT)` at :70 runs before any extraction, `ExtractorConfig.loadFileAndPrepare` at :169 sits OUTSIDE the try/catch that wraps `Extractor.invoke`, and `RESULT.txt` is written only at :231 after the loop.
33. **The capture's output directory is derived from the current working directory, so re-running it beside the goldens writes a phantom baseline and reports success** [baseline-usable] **Confirmed.** [material] Confirmed by arithmetic and by running. `HERE` at :41 is a repo-relative string and `resolve` at :46 anchors on `process.cwd()`, not on the module, even though the script already uses a module-relative specifier for its import of the gate.
34. **Two exports keys can flatten onto one config name, and the second silently erases the first from the gate's subject** [baseline-usable] **Confirmed.** [minor] Confirmed on the real `inspect` and `configNameFor`.
35. **No artefact joins a baseline symbol to its destination signature, so the golden diff cannot show the mistake section 6 says it is the only thing that can show** [baseline-usable] **Confirmed.** [material] Every particular checks out. `grep -rn wave-0-baseline --include=*.mjs .` returns only `capture.mjs`, so no gate reads the twenty goldens.
36. **The baseline holds a golden for a published surface that sol's entry table has no destination for, and nothing checks that** [baseline-usable] **Refuted.** The counting is right and the conclusion is wrong.
37. **Five of eight mutants survive the two self-tests, and two of the surviving five sit on rules the fixtures claim to cover** [baseline-usable] **Confirmed.** [minor] Reproduced, with the same bottom line and the same named survivors.
38. **A conditional exports entry that carries a `types` condition is dropped, and ABI-01 goes green over the entry point it is supposed to watch** [quiet-green] **Confirmed.** [blocking] Reproduced independently with my own fixtures spawning the shipped gate (judge/jp1.mjs). F1a: exports {".": "./build/src/index.js", "./sdk": {types, import}} with only api-extractor.json and its golden -> 'paquetes: 1 entradas publicadas: 1 configs: 1', exit 0, zero violations.
39. **Eleven of fourteen source mutations leave both `--self-test` runs green, and every refusal the record presents as its contribution is one of them** [quiet-green] **Confirmed.** [blocking] Verified with my own mutation harness (judge/jmut.mjs), which copies both scripts into scratch per mutant and never writes C:\LASAGNA: 16 mutants applied, 11 survived their own --self-test at exit 0.
40. **`capture.mjs` deletes the twenty-golden baseline before it knows it can rebuild it, and leaves RESULT.txt still claiming twenty** [quiet-green] **Confirmed.** [material] Reproduced on a COPY of the baseline, never on the real one.
41. **Rule 3 is satisfied by an empty file and by a directory, so a config that has never run can be green, and ABI-02 then crashes on the directory** [quiet-green] **Confirmed.** [material] Both halves reproduced with my own fixtures (judge/jp1.mjs). F4a, a zero-byte etc/thing.sdk.api.md: ABI-01 exit 0, 'entradas publicadas: 2 configs: 2', no violation, and ABI-02's scan reads it ('goldens leidos: 2') and finds nothing.
42. **`parseJsonc`'s string tracking is load-bearing on every real api-extractor config and the fixture that claims to guard it contains no string with `//` in it** [quiet-green] **Confirmed.** [material] Both halves verified. M3 (deleting `inString = true` at line 82) survived the shipped self-test at exit 0 in my own harness.
43. **Two `exports` keys that flatten to the same config name silently collapse, and one published surface disappears from the gate's subject while the run stays green** [quiet-green] **Confirmed.** [material] Reproduced (judge/jp1.mjs F6). A package publishing '.', './models/satellites' and './models-satellites' with api-extractor.json and api-extractor.models-satellites.json and both goldens: 'paquetes: 1 entradas publicadas: 3 configs: 2', exit 0, zero violations.
44. **`.mjs` and `.cjs` entry points are admitted as code surfaces and then made unsatisfiable by rule 4** [quiet-green] **Confirmed.** [minor] Both halves reproduced, including live against api-extractor 7.58.9 from the frozen node_modules. Gate half (judge/jp1.mjs F7): a package publishing './build/src/index.mjs' whose config pins '<projectFolder>/build/src/index.d.mts' -> exit 1, 'pins ... index.d.mts but exports key .
45. **The `extends` field is never read, so a config inherits a base it does not extend and does not inherit the base it does** [quiet-green] **Confirmed.** [material] Both faces reproduced, the false green live against real api-extractor (judge/jp5.mjs). False red (judge/jp1.mjs F8): api-extractor.sdk.json with NO extends, base setting reportFolder to docs/ -> 'names golden docs/thing.sdk.api.md, which does not exist' while etc/thing.sdk.api.md is on disk.
46. **Two legal `exports` shapes are refused with messages that state the opposite of what is true** [quiet-green] **Confirmed.** [minor] All three shapes reproduced (judge/jp1.mjs). F9a, the legal single-entry form "exports": "./build/src/index.js" with its config and golden present -> exit 1, 'declares no exports map, so this gate has no subject in it', which states the opposite of what is true.
47. **`--self-test` combined with `--package` runs only the self-test and exits 0 without judging the package** [quiet-green] **Confirmed.** [minor] Reproduced on both scripts. `node scripts/check-api-entry-coverage.mjs --self-test --package C:/does/not/exist` prints ten ok lines and exits 0; the same argv without --self-test exits 1 with 'C:/does/not/exist: has no package.json'. check-api-report.mjs behaves identically (exit 0).
48. **Both self-tests and the capture write to fixed OS-temp paths and destroy each other when two runs overlap** [quiet-green] **Confirmed.** [minor] Reproduced with my own concurrency harness (judge/jrace.mjs), six rounds of two concurrent --self-test runs each.
49. **In ABI-02, a package with no api-extractor config at all is invisible whenever any other package has one** [quiet-green] **Refuted.** The behaviour reproduces but the finding's own conclusion reduces to a docblock claim, which this round forbids.
50. **The baseline records the capturing machine's absolute path in six lines, and RESULT.txt reports the raw byte delta while the record's verification number is the normalised one** [quiet-green] **Refuted.** Every number reproduces and every one of them is already declared by the record, so this restates a stated bound rather than finding a defect.
51. **`<unscopedPackageName>` in `reportFileName`, which is api-extractor's own default value, makes rule 3 look for a file that cannot exist on Windows** [quiet-green] **Confirmed.** [minor] Reproduced (judge/jp1.mjs F14): a config whose reportFileName is '<unscopedPackageName>.sdk.api.md' -> exit 1, 'names golden etc/<unscopedPackageName>.sdk.api.md, which does not exist', a path Windows cannot hold.
52. **Rule 2 refuses a shared api-extractor fragment that is not itself an entry point** [quiet-green] **Refuted.** The refusal reproduces but the finding's load-bearing claim, 'refused by both halves with no way to express it', is false and I ran the counter-example.
53. **A config file whose content is the JSON literal `null` crashes both gates with a TypeError instead of producing a violation** [quiet-green] **Confirmed.** [minor] The main claim reproduces on both gates (judge/jp1.mjs).
54. **The capture counts a surface as captured on `existsSync` alone and never reads `result.succeeded` or `result.errorCount`, while silencing the diagnostics that would say the declarations did not resolve** [quiet-green] **Confirmed.** [minor] The mechanism reproduces live against api-extractor 7.58.9 (judge/jp2.mjs).
55. **ABI-02's diagnostic pattern covers two of api-extractor's three message categories, and misses the long form of the third** [quiet-green] **Confirmed.** [minor] Confirmed live, not by reading.
56. **The capture deletes the twenty goldens, writes none back, and exits zero when the source tree is present but unbuilt, which is what a fresh clone is** [assigned-side] **Confirmed.** [blocking] Reproduced exactly in a replica (scratchpad/rep1) built from the real scripts/ and the real wave-0-baseline/ with all twenty goldens, repointing ONLY the FROZEN constant at a directory holding the frozen package.json and no build/: the run printed 'captured: 0 not built: 20 failed: 0', 'goldens on d
57. **One word in a config disarms a surface and both gates stay green while the run reports it as verified** [assigned-side] **Confirmed.** [blocking] Ran end to end on a two-surface fixture (lab/fx/pkgE) whose goldens api-extractor itself generated.
58. **The nothing-built refusal, the change the carry is built around, is unreachable, and the crash that happens instead discards every ABI-02 violation already found** [assigned-side] **Confirmed.** [blocking] Reproduced on lab/fx/pkgG (main entry's build/index.d.ts removed, sdk built with a stale golden, a `// Warning: (ae-forgotten-export) ...` line appended to etc/thing.sdk.api.md).
59. **ABI-01 refuses every package that declares its exports in the standard conditional form, and silently drops such entries when they are mixed with plain ones** [assigned-side] **Confirmed.** [blocking] Ran the real exported `inspect` on three fixtures. All keys conditional with `types` first: RED, 'exports map publishes no code surface', entradas=0 configs=0, although both configs and both goldens were correct.
60. **Neither gate's runner is executed by its self-test, so the line that turns findings into a CI failure can be deleted with both suites green** [assigned-side] **Confirmed.** [material] Built three mutants and ran each against both self-tests and a real violating corpus.
61. **The two gates hold separate copies of the enumerator regex, so rule 5 checks its own constant rather than the gate it names, and a drift is invisible to both suites** [assigned-side] **Confirmed.** [minor] The duplication is a fact in the files: check-api-entry-coverage.mjs:42 exports ENUMERATOR, its own line 152 uses a third, broader literal `/^api-extractor(\..+)?\.json$/`, and check-api-report.mjs:39 writes its own copy while its import line 36 takes only parseJsonc, goldenOf and subjects.
62. **Two entry points writing to one golden satisfies all six rules, and the repair the diff gate prints has no fixed point** [assigned-side] **Confirmed.** [material] Reproduced both halves.
63. **ABI-02 fails a golden that api-extractor itself just wrote, on a doc comment the author is entitled to write, and the only repair is to reword the comment** [assigned-side] **Confirmed.** [material] Generated the golden with the frozen api-extractor 7.58.9 from a .d.ts declaring `export type ClaimKind = /** Warning: this branch bypasses the resolver cache and is irreversible. */ 'direct' | ...`.
64. **The capture resolves its output against the current directory, so running it from the directory it lives in writes a shadow tree and reports success** [assigned-side] **Confirmed.** [material] Reproduced in a replica (scratchpad/rep3): `cd design/sol-build/_evidence/wave-0-baseline && node capture.mjs` printed 'captured: 20 not built: 0 failed: 0' and 'committed goldens reproduced: 1/4 raw, 3/4 line-ending normalised' and exited 0, while `find` showed the twenty reports and RESULT.txt wri
65. **The machine-specific path baked into the baseline is closeable at root, and the reason given for leaving it open measures a different route** [assigned-side] **Confirmed.** [material] Verified, and the result is stronger than the finding claims.
66. **A subpath pattern export makes rule 1 demand a config filename that cannot exist on Windows** [assigned-side] **Refuted.** The mechanism is real and I ran it: configNameFor('./*') returns 'api-extractor.*.json', configNameFor('./internal/*') returns 'api-extractor.internal-*.json', a package declaring `./*` goes RED with 'exports key ./* has no api-extractor config (expected api-extractor.*.json)', and `./package.json` 
67. **Two exports keys can flatten to one config name, and the second one is dropped with no violation** [assigned-side] **Confirmed.** [minor] The finding's own fixture does not reproduce as described, and I had to correct it before the defect appeared.
68. **The JSON-with-comments reader silently edits string values** [assigned-side] **Confirmed.** [minor] Reproduced against the real exported parseJsonc. For `{ "mainEntryPointFilePath": "x", "note": "entries: a, } b" }` the gate parses note as 'entries: a } b' while JSON.parse gives 'entries: a, } b'; for `{ "bundledPackages": ["x, ]"] }` the gate gives ['x ]'] against ['x, ]'].
69. **The baseline this wave just captured refutes ABI-05's stated mechanism: api-extractor does not write the deprecation message into the golden** [assigned-side] **Confirmed.** [minor] Confirmed twice.