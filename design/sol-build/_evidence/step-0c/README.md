# Step 0c: the compile probes behind the audit and its corrections

This directory is the record of every type claim that the pre-implementation audit
(`../../AUDIT-2026-09-14.md`) and its step 0b amendments state as **observed** rather than read. Like
the scripts beside it in `_evidence/`, these are historical measurements: they were run on
2026-09-14 and 2026-09-15 against TypeScript 5.9.3 under sol's compiler flags, against
`@adonisjs/lucid` 22.4.2 and `@adonisjs/core` 7.5.0 as installed on those days, and against the old
monorepo at `C:\multitenancy-package` at commit `e861abd`. They are not gates. Nothing here runs in
`npm run check`, and a number quoted from a `RESULT.md` describes the day it was measured.

Three of the four probe directories carry a `RESULT.md` with the exact commands, exit codes, emitted
JavaScript lines and runtime observations, plus the probe sources and the `tsconfig` files that
produced them; `audit-type-claims/` carries its sources and its `tsconfig` and is recorded in
`AUDIT-2026-09-14.md` section C, which was written from its run. The `package.json` files declare the
ranges that were installed, not exact pins, and each `RESULT.md` section 0 records the exact resolved
versions, which a reproduction compares before trusting a difference; the lock files and
`node_modules` were left out, so a reproduction runs `npm install` in a copy of the subdirectory. The
`iso02-lucid-22/out/` directory holds the per-probe `tsc` output, exit codes and runtime output its
`RESULT.md` cites. A fifth directory, `anchors-awaiting/`, is not a compile probe: it is the mutation
test of `check-anchors.mjs`'s awaiting outcome, recorded here on 2026-09-15 after the panel over step
0b found its four mutants living only in a session scratchpad.

| Directory | What it compiled | Where the design cites it |
|---|---|---|
| `audit-type-claims/` | The nine constructs the bundle had marked "not compiled": ISO-02's narrowing, ISO-05 and ISO-09's records and brands, LIF-07, MFT-02, MFT-03, WRM-08 with its mutant, CTR-05's residue, GRD-05's template id, ISO-07, and discipline rule 12 for both open-union spellings | `AUDIT-2026-09-14.md` section C |
| `iso02-lucid-22/` | ISO-02's `declare static X: never` against the real `BaseModel`, the mutant without `declare` and its emitted `static query;`, the erased-static-side alternative, the schema-class generator's base class, `compose(CustomerSchema, TenantPlane)`, the spellings that do and do not force a plane, and `abstract static` | `06-isolation.md` section 1, ISO-01, ISO-02; `03-abi.md` `/models`; `AUDIT-2026-09-14.md` section R |
| `plt01-execute-extension/` | PLT-01's capability value threaded through the old core's `executeExtension` unchanged, the arity rule that lets a two-parameter author compile, the verdict-brand variant, and the one-break question against CTR-05 | `10-platform.md` PLT-01 and section 7 decision 4; `12-contracts.md` section 5 |
| `ctr05-extension-run/` | CTR-05's `ExtensionRun` in both directions against the real `definePlugin`, authorizer and request-macro builders and the real `TenantAuthorizerEntry`, the fill sites in the AI satellite, and the callback seams that bypass the invoker | `12-contracts.md` CTR-05; `10-platform.md` section 1 |

What these probes settled, in one paragraph each, is written where the design uses it, in the
bundle's habit of leaving the corrected sentence visible next to the correction. The short list:
`abstract static` is `TS1243`, so a base class cannot force a static and the plane is forced at the
registration choke; Lucid's generator writes `extends BaseModel` as a string literal and runs by
default, so the mixin is the default authoring shape; `declare static X: never` compiles and emits
nothing while its mutant compiles identically and breaks the runtime, so the compiler is not the guard
for that mutant; PLT-01's threading needs no change to `executeExtension`'s signature; and one of the
seven plugin seams goes through the invoker today.
