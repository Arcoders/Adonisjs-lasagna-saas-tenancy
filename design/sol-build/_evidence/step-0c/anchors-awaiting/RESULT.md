# Mutation test of `check-anchors.mjs`'s awaiting outcome

Run on 2026-09-15 from the repository root with `node design/sol-build/_evidence/step-0c/anchors-awaiting/mutate-check-anchors.mjs`,
against the working tree that the step 0b commit of the same day carries, Node.js 24.15.0 on Windows.
This is a historical measurement, not a gate: the script copies the gate into the system temp
directory and never touches the repository file. What it records is that the awaiting outcome the
gate gained on 2026-09-15 is guarded by its `--self-test`, and that one class of mutant is not and
never can be, which is why the gate grew a seam for it.

## Why it exists

The first version of the gate reported an anchor declared into `packages/sol/` as a file the scan
did not reach, which made `00-foundation.md` section 7's "the files and kinds that will carry the
mechanism once there is code" unwritable without a red run. The gate now reports such an anchor as
awaiting its tree and fails on it only once the root exists. Four mutants of that branch were planted
during step 0b and lived in a session scratchpad; the panel over step 0b asked that they live here,
planted a fifth against the same copy, the hardcoded root its mutation lens had found alive, and found
a sixth class that no self-test case can see.

## Output

```
--- self-test mutants, judged by --self-test on a copy ---
RED    awaiting branch removed: an absent root is a violation again  (exit 1, failing cases 3)
RED    awaiting branch too wide: a present root is also treated as awaiting  (exit 1, failing cases 2)
RED    awaiting branch swallows tool roots too  (exit 1, failing cases 1)
RED    awaiting list never filled: the outcome is silent  (exit 1, failing cases 1)
RED    root test hardcoded to packages/: an anchor under src/ is judged by the wrong root  (exit 1, failing cases 2)
GREEN  unmutated copy  (exit 0, ok lines 22)
--- wiring mutant, judged by the real run over a staged tree with an empty packages/ ---
original over the staged tree: exit 1, violations 38, awaiting 0
  anclas declaradas: 50   marcadores resueltos: 8   en espera de arbol: 0   arbol de produccion: packages
mutant over the staged tree:   exit 0, violations 0, awaiting 38
  anclas declaradas: 50   marcadores resueltos: 8   en espera de arbol: 38   arbol de produccion: SIN ARBOL DE FUENTES
RED    original: the empty packages/ tree is the designed-and-never-built failure
GREEN  present roots detection returns nothing: every designed anchor awaits forever  (the escape the self-test cannot see; presentRoots is the seam that pins it)
mutation test: every self-test mutant red, clean copy green, wiring escape reproduced
```

## What each line settles

The first four mutants edit `validate()` and each turns `--self-test` red, so the awaiting branch is
neither removable, nor widenable to a present root, nor widenable to a tool root, nor silently
droppable without a case failing. The fifth, planted after the panel, hardcodes the present-root test
to `packages/`; the two cases added the same day, an anchor under `src/` awaiting its own root while
`packages/` exists and the same anchor failing once `src/` exists, are what turn it red, and before
they existed it was green.

The wiring mutant edits `main()`, replacing the present-root detection with an empty list. Every
self-test case calls `validate()` directly with a fixture, so no case reaches `main()`, and the
mutant's `--self-test` is green with twenty-two `ok` lines. Judged by the real run over a staged tree
that carries a copy of `design/sol-build` and an empty `packages/` directory, the original is red with
38 violations and 0 awaiting anchors, which is the designed-and-never-built failure the gate exists
to report, and the mutant is green with 0 violations and 38 awaiting anchors, which is the permanent
silent pass the gate's docblock forbids. The gate therefore reads its roots through an exported
`presentRoots(exists)` with two self-test assertions of its own, so the detection has a seam that is
pinned; a mutant of the one line in `main()` that calls it remains invisible to `--self-test` by
construction, and this staged run is its record.
