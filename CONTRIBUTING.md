# Contributing

This file documents the gates that block a change here and the rules that are not negotiable,
because both are unusual enough that reading the code first will mislead you.

## The environment, and it is a floor rather than a preference

- **Node >= 24.2.0.** Below it, 33 of this repository's guards exit 0 having examined nothing,
  because they test `import.meta.main`, which begins to exist in 24.2.0. The root `.npmrc` sets
  `engine-strict=true`, there is a `.nvmrc`, and each script refuses with exit 2 rather than passing.
  **If a gate here prints nothing and exits 0, check your Node version first**, and ask the failing
  process for its own binary rather than the shell:
  `npm exec -- node -e "console.log(process.execPath, process.version)"`.
- **PostgreSQL only, and AdonisJS only.** Both are decided, not assumed.
- **Windows is the development machine this repository is maintained on.** Paths, line endings and
  shell quoting are therefore real subjects here, and the rules below about them were each paid for.
- `npm install` is needed for the code gates. The design gates are plain `.mjs` and need nothing.

## The gates, and which ones block

Run the narrow gate per change and the full cadence once per wave. That split is a measured
decision: the gates are serial and always from zero, and a full pass costs tens of minutes.

| Command | What it is |
|---|---|
| `npm run gate -- <pkg>` | Builds that package and typechecks it plus everything the workspace graph says consumes it. The narrow gate. |
| `npm test` | The kernel's suite. **It exits 1 on every run, by design.** |
| `npm run test:satellites` | The four satellites' suites. |
| `npm run test:integration` | 18 specs against a real PostgreSQL. Refuses with exit 2 when no cluster is reachable rather than reporting a tier of zero. |
| `npm run check` | The guard register: every guard in `scripts/`, dispatched by a row that names its wave and its state. |
| `node scripts/check.mjs --guard-self-tests` | Each guard's own `--self-test`. Nothing else runs these. |
| `npm run build:all && npm run typecheck` | The full build. Not per change. |
| `npm run lint` | `eslint packages`. Note that `scripts/` is NOT prettier-owned. |
| `npm run knip:deps` | Unused and undeclared dependencies. |
| `node scripts/check-api-report.mjs` | Regenerates every api-extractor golden and judges the ABI rules. Needs a build. |

**`npm test` EXITS 1 AND THAT IS CORRECT.** The kernel's suite carries a declared floor of five
deliberate failures, printed by name on every run as `sol failing test: <title>`. A script that
reads that exit code as a verdict reports a healthy tree as broken, and a deleted guarantee tier as
green. Read the floor by name: `node scripts/check-sol-test-floor.mjs` is the reader, it holds the
printed names against `packages/sol/test-floor.json` in BOTH directions, and a sixth name is a
finding rather than a shrug. Count runs with `grep "sol test harness"`.

**One guard is red on purpose**, `check-docs-code.mjs`, at state `awaiting-subject`: no
documentation fence imports `@adonisjs-lasagna/*`, so its contract-conformance rule checks nothing,
and a broken extractor reporting green is the shape this repository is named after. Do not repair it
to make a run quiet. `npm run check` exits 0 with it red, by its declared state.

## Rules that are not negotiable

- **Fix the root, never the symptom.** Correcting the value is half a repair; the deliverable is
  what stops it bending again.
- **A guard nobody has watched fail is not a guard.** Plant the defect, watch it go red, restore it,
  watch it go green. Then check the guard is REACHABLE: a control can have a spec, and the spec can
  fail when the control is removed, while nothing in production ever enters the state the control
  reads.
- **Prose is not a control.** A load-bearing claim in a docblock either becomes a type, acquires a
  named spec, or is deleted.
- **A mechanism names what forces it.** "We will validate X" is not a mechanism. A type where the
  bad state has no representation, a total function over a closed vocabulary, a single choke every
  path traverses, a boot-time derivation, or a scan in the check suite: those are. Where a mechanism
  only makes a bug less likely, say so in those words.
- **No gaps left implicit.** If something is not done, it is NAMED, with its reason and the wave that
  picks it up. A declared residue is work; an implicit one is invisible debt.
- **Never create a `.changeset/*.md` file.** Versions are hand-managed in each `package.json`.
  `changeset version` computes from the current base and only bumps upward, so a stray changeset
  hijacks a hand-set release.
- **Byte-level edits go in a script FILE**, never in `node -e` or `python -c` inside shell quotes.
  The shell eats backslashes and substitutes backticks as commands, and this project has paid for
  that four times, once landing a commit message with fourteen command names silently missing.
  Write a `.py` or `.mjs` file, or use the editor.
- **A script that edits a tracked file opens `'rb'` and writes `'wb'`.** On Windows a text-mode
  round trip converts every ending, which `git diff` hides because `.gitattributes` normalises at
  commit time. And a Buffer write is necessary, not sufficient: a script that round-trips through
  `split('\n')` is CRLF-preserving by construction. Measure the bytes.
- **A gate that PLANTS must not overlap an edit of the tree.** `check-ai-mutants.mjs` plants and
  reverts mutants in `packages/ai` while it runs, so a `npm run check` that overlaps an edit comes
  back red over a collision rather than a defect. It is detected, and the message blames the gate's
  own plants, which sends you to the wrong place. Re-run a red from a gate that was running during
  an edit before believing it.
- **House voice.** No em dash and no en dash, in prose or in tables. No arrows in prose. Whole
  sentences, argued rather than listed.

## The design, and reading it before changing anything

`design/sol-build/README.md` is the front door. Invariants are addressed `<FAMILY>-<NN>`, unique
across the whole repository, so `grep -rn ISO-09 design/` gives the block and every citation.
`INVARIANTS.md`, `DEMAND-COVERAGE.md`, `CARRY-MANIFEST.md` and the other generated tables come from
their generators and are **never edited by hand**: editing one produces a file that disagrees with
its own source and passes review because it reads right.

A record that changes an invariant closes with a behaviour-only round. That loop was stopped by the
maintainer's decision of 2026-11-07, and the records written since declare in their own section what
no round has read, which is the shape to copy rather than a licence to skip it.

## Commits

One commit per item: commits are cheap and the gates are not. A commit message here carries what
changed, what it measured, and what it got wrong first, because the third is the part a later reader
needs and the only place it survives.
