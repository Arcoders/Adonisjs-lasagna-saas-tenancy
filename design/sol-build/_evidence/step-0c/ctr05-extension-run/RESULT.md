# Step 0c probe: CTR-05's `ExtensionRun` against the old core's plugin builder surface

Date 2026-09-15. Claim under test: "CTR-05 ExtensionRun holds against the plugin builder surface".
Verdict: **holds**, with one sentence of CTR-05's mechanism field shown to be spelling-dependent, one
count corrected, the reachability sentence finding 28 already withdrew confirmed false with lines, and
the PLT-01 "same break" question answered by compile rather than by reading.

Everything under `Observed` was compiled or run in this directory. Everything under `Read` was read
from source at `C:\multitenancy-package` (git `e861abd`) or from `C:\LASAGNA\design`.

## 1. Setup

- `C:\multitenancy-package\node_modules` exists (706 entries). `typescript` there is **6.0.3**; the
  workspace root pins `"typescript": "~6.0"`. The task asked for 5.9.3, so 5.9.3 was installed
  locally in this directory (`npm install typescript@5.9.3`, `node_modules/typescript/package.json`
  reports `5.9.3`) and 6.0.3 was run as a third pass for the version the code is built with today.
- `tsconfig.json` carries sol's flags (`strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `experimentalDecorators`, `emitDecoratorMetadata`,
  `useUnknownInCatchVariables: false`, ES2022, NodeNext) plus `skipLibCheck: true` and `noEmit`, and
  maps `@core/*` to `C:/multitenancy-package/packages/core/src/*` and `@ai/*` to
  `C:/multitenancy-package/packages/ai/src/*`. `typeRoots` points at the old repo's `@types`. The
  probe therefore compiles against the **real** `executeExtension`, the real `definePlugin`,
  `authorizer`, `requestMacro` builders, the real `TenantAuthorizerEntry`, and the real narrowed
  fields the AI satellite declares, imported rather than retyped. No type file was copied.
- `--listFilesOnly` shows 128 real `.ts` sources pulled in (97 under `packages/core/src`, 31 under
  `packages/ai/src`). All 128 compiled with **zero errors** under 5.9.3 and 6.0.3 with sol's flags,
  so every red below is the probe's own.

Files:

| file | role |
|---|---|
| `src/sol_seam.ts` | CTR-05 as stated: `ExtensionRun` (private constructor, mint captured by a static block into a module binding only the invoker closes over), `ExtensionResult<T>` (module-private `unique symbol` brand, produced only by `run.complete`), `RunExtension`, `runExtension` |
| `src/sol_seam_plt01.ts` | the same with section 7 decision 5 taken: the run carries `caps`; two invokers differ only in whether `options.plugin` is required or optional |
| `src/probe_today.ts` | the measured defect, against the real code; every line must compile |
| `src/probe_ctr05.ts` | direction A (compiles), direction B (`@ts-expect-error` mutants), direction C (what compiles that the block does or does not say) |
| `src/probe_plt01.ts` | the "same break" question |
| `run.mjs` | runs the three passes, strips the directives into `src-stripped/` on the same line numbers, buckets the errors |
| `tsc-output/` | raw outputs and `SUMMARY.txt` |

## 2. Commands and exit codes

```
$ node run.mjs
run 1  tsc Version 5.9.3  tsconfig.json           exit 0  errors 0
run 2  tsc Version 5.9.3  tsconfig.stripped.json  exit 2  errors 14  (directives stripped: 14)
run 3  tsc Version 6.0.3  tsconfig.json           exit 0  errors 0
run 1 errors outside probe files: 0
run 2 errors outside probe files: 0
run 3 errors outside probe files: 0
```

Run 1 green means: every direction A statement compiles, and every one of the 14 `@ts-expect-error`
lines sits on a real error (an unused directive is TS2578 and would have failed the run). Run 2 red
with exactly 14 errors, one per stripped directive, is the planted defect watched going red. Run 3 is
the same reading under the compiler the old workspace pins. Raw outputs:
`tsc-output/1-ts593-with-directives.txt`, `tsc-output/2-ts593-directives-stripped.txt`,
`tsc-output/2-errors-by-file.txt`, `tsc-output/3-ts603-with-directives.txt`.

## 3. Today, against the real code (`src/probe_today.ts`, all compile)

Observed: core's `executeExtension` (`packages/core/src/services/extensions/execute_extension.ts:69-72`,
`fn: (signal: AbortSignal) => Promise<T>`) is assignable to all three hand-written spellings the AI
satellite declares:

- T1 `packages/ai/src/gateway/stream_extension.ts:78-81`, filled at `packages/ai/providers/ai_provider.ts:366`
- T2 `packages/ai/src/compliance/policy_engine.ts:54-57`, filled at `packages/ai/providers/ai_provider.ts:223`
- T3 `packages/ai/src/services/ai_audit_writer.ts:75`, which drops the signal parameter
  (`<T>(fn: () => Promise<T>, opts: { label: string; timeoutMs: number }) => Promise<T>`), filled at
  `packages/ai/providers/ai_provider.ts:533`; the body at `:623` never receives the signal the
  invoker aborts. T4 in the probe writes that body and it compiles. This is the defect CTR-05 names.
- T5 is `packages/core/src/services/authorizer_registry.ts:147` verbatim: core wraps the plugin's
  `entry.authorize(ctx, tenant)` in a closure it owns, and the closure is what the invoker receives.
  The comment at `:144-146` says so: "the (ctx, tenant) authorizer contract does not thread it".
- T6 is a `definePlugin({ authorizers, requestMacros })` call through `@core/sdk/plugin.js`.

The fourth fill CTR-05 names, `routes/operations/companion.ts:55`, is
`packages/ai/src/routes/operations/companion.ts:55` (`runExtension: executeExtension`) into
`ai_companion_controller.ts:161`, whose type is imported from `stream_extension.ts` (`:6`). A fifth
use, a direct call rather than a fill, is `packages/ai/providers/ai_provider.ts:1075`.

## 4. Direction A: the published spelling accepts the invoker (`src/probe_ctr05.ts` a1 to a6, all compile)

Observed:

- a1, a2, a3: a field `runExtension: RunExtension` and a bare `RunExtension` binding both accept
  `runExtension`, and the invoker is itself exactly the published type (`runExtensionAsPublished`).
- a4: the 147 site rewritten under CTR-05,
  `runExtension(async (run) => run.complete(await entry.authorize(ctx, tenant)), { label, timeoutMs })`,
  compiles with `entry` produced by the REAL `authorizer()` builder and typed as the REAL
  `TenantAuthorizerEntry`. The plugin author's `authorize(ctx, tenant)` is untouched.
- a5: a body reading `run.signal` compiles, which is what the seam exists for.
- a6: the same `definePlugin({...})` as today compiles unchanged. **CTR-05 does not touch the plugin
  builder surface.** Its break is on core's closure and on the fill sites.

## 5. Direction B: a narrowed seam rejects the invoker (11 mutants in `src/probe_ctr05.ts`, all red in run 2)

Observed, quoting run 2 (`src-stripped/probe_ctr05.ts`):

| line | mutant | error |
|---|---|---|
| 82 | B1, the ledger's spelling retyped character for character, filled with `runExtension` | TS2328 `Types of parameters 'body' and 'fn' are incompatible. Type 'Promise<T>' is not assignable to type 'Promise<ExtensionResult<T>>'.` |
| 88 | B1b, same field with the invoker's own `RunOptions`, so the red is the body parameter alone | TS2328, same chain |
| 92 | B2, the REAL `AiAuditWriterDeps['runExtension']` imported from `ai_audit_writer.ts:75` | TS2328, same chain |
| 96 | B3, the REAL `RunExtension` from `stream_extension.ts:78` | TS2322 ... `Types of parameters 'signal' and 'run' are incompatible. Type 'ExtensionRun' is missing the following properties from type 'AbortSignal': aborted, onabort, reason, throwIfAborted, and 3 more.` |
| 100 | B4, the REAL `RunExtension` from `policy_engine.ts:54` | TS2322, same chain |
| 112 | B5, **the subtype narrowing the task names**: `fn: (run: ExtensionRun & { failOpen: boolean }) => Promise<ExtensionResult<T>>` (the shape the audit's line 999 reports Conto's registries want) | TS2322 ... `Type 'ExtensionRun' is not assignable to type 'NarrowRun'. Property 'failOpen' is missing in type 'ExtensionRun'` |
| 117 | B6, the reverse: core's `executeExtension` into sol's `RunExtension` | TS2322 ... `Type 'AbortSignal' is missing the following properties from type 'ExtensionRun': signal, label, complete` |
| 122 | B7, a body returning a bare `{ allow: true }` | TS2322 `Type '{ allow: boolean; }' is missing the following properties from type 'ExtensionResult<AuthorizerDecision>': value, [RESULT_BRAND]` |
| 129 | B8, a migrated 147 closure that forgets `complete` | TS2322, same shape |

So the two directions the statement claims hold, for the ledger's spelling, for the real satellite
fields, and for a callback whose parameter type is a proper subtype of `ExtensionRun`. CTR-05's own
mutant and null mutant behave exactly as its `*Mutant.*` field says. The red on B1, B1b and B2 is
TS2328 on `'body' and 'fn'`, which is the parameter comparison the mechanism field describes, and it is
the same red with identical options, so nothing about `opts` carries it.

## 6. Direction C: what compiles

Observed:

- **C1, the third residue compiles**, as the block says: a body that receives its run, ignores it,
  and completes with a run captured from an enclosing invocation (`c1`). Nothing in the block catches
  it, and nothing in this probe does.
- **C2, a single cast is enough.** `({ value: 1 }) as ExtensionResult<number>` compiles because the
  types overlap (an `ExtensionResult<number>` is assignable to `{ value: number }`). The block names
  the residue as the double cast `undefined as unknown as ExtensionResult<T>`. The scan predicate it
  states, "a type assertion whose target type is `ExtensionResult`", catches both; the prose should
  not imply the double cast is needed.
- **C3, the forcing site is spelling-dependent.** A field `fn: () => Promise<ExtensionResult<T>>`
  (drops the run, keeps the branded return) **accepts the invoker at the fill** (`c3` compiles, since
  fewer parameters are always assignable). The refusal moves to the body: run 2 line 168, TS2322,
  because nothing in scope produces an `ExtensionResult`. **C4** is the mirror with a supertype
  parameter `fn: (run: { signal: AbortSignal }) => Promise<ExtensionResult<T>>`: `c4` compiles at the
  fill, and the body fails at run 2 line 181, TS2339 `Property 'complete' does not exist on type
  '{ readonly signal: AbortSignal; }'`. CTR-05's mechanism field says "The forcing site is not the
  satellite's declaration and not its body: it is the assignment where sol's invoker fills the seam
  field." That is true of the ledger's spelling (body returns `Promise<T>`) and of the subtype
  narrowing (B5), and not of a spelling that keeps `ExtensionResult<T>` as the return while dropping
  or widening the run. The invariant still holds in those spellings, because no honest body can be
  written, but the red lands in the module that declared the field rather than in wiring code, which
  inverts the block's sentence about where the failure lands and why that matters (application code
  no workspace typecheck sees).

## 7. Finding 28: do the seam fills go through one invoker today?

Read, with lines. `executeExtension` has **exactly two call sites** in `packages/core/src`:

- `packages/core/src/services/authorizer_registry.ts:147`, the authorizer chain. A plugin seam.
- `packages/core/src/services/audit_log_service.ts:87`, the audit destination fan-out. A HOST seam
  (destinations the operator registers), not a plugin callback.

The export is `packages/core/src/services/index.ts:78` (the `/services` barrel); `/sdk`
(`packages/core/src/sdk/index.ts`) does not export it, which matches `CROSSWALK.md`'s row moving it.

Of the seven sections `PluginSpec` offers (`packages/core/src/sdk/define_plugin.ts:79-97`:
`authorizers`, `middleware`, `requestMacros`, `provides`, `schedules`, `provisionExtensions`,
`onDataChange`), the invoker sits on **one**:

| section | how the callback is invoked | invoker |
|---|---|---|
| `authorizers` | `authorizer_registry.ts:147` | yes |
| `middleware` | `packages/core/src/extensions/router.ts:72-74`: `toRouteMiddleware` adapts to `(ctx, next) => handle(ctx, next)`; the framework's route executor calls it | no |
| `requestMacros` | `packages/core/src/extensions/request.ts:436-445`: `await spec.resolve(this)` raw at `:442`, memo written at `:443` after the await, memo read at `:440` (F81's double execution) | no |
| `provides` | `capability_registry.ts`: an `api` object handed to `consume`; core invokes nothing | n/a |
| `schedules` | `packages/core/src/services/tenant_scheduler_service.ts:237,254`: enqueues `schedule.job` by name | n/a |
| `provisionExtensions` | `define_plugin.ts:262` registers `hooks.after('provision', ...)`, run by `HookRegistry.run` | no |
| `onDataChange` | `packages/core/src/services/plugin_data_change.ts:74`: `runInScope(change.tenantId, () => sub.handle(change))`, which is `tenancy.run(tenant, fn)` at `:104`; no deadline, no signal | no |

`HookRegistry.run` (`packages/core/src/services/hook_registry.ts:113-129`) invokes each hook raw at
`:123` (`await hook(ctx)`), rethrows for `before` and logs for `after` (`:125-126`), and has **25**
`hooks.run(` call sites: `jobs/install_tenant.ts:44,74,106`, `jobs/uninstall_tenant.ts:36,51`,
`commands/destroy_tenant.ts:50,89`, `commands/tenant_purge_expired.ts:95,97`,
`commands/tenant_reprovision.ts:75,92`, `commands/run_tenant_migrations.ts:86,97`,
`commands/rollback_tenant_migrations.ts:62,73`, `commands/tenant_migrate.ts:70,82`,
`commands/tenant_migrate_rollback.ts:69,81`, `commands/tenant_migrate_fresh.ts:112,118`,
`services/tenant_healer.ts:244,253,266,281`. None goes through `executeExtension`. F26 and F81 in
`design/core-readiness/FINDINGS.md:83,138` anchor the same lines.

So `10-platform.md:27-28` ("`executeExtension` with a deadline and an abort signal, which is how
every plugin callback is actually invoked") and CTR-05's guard field sentence resting on it are
false of the package sol inherits, as finding 28 says. What is true: the invoker sits on the one
plugin seam that is a security decision (the authorizer chain) and on the host audit fan-out, and
CTR-05 forces something at the four satellite fills regardless.

## 8. Is CTR-05 the same break as PLT-01, from the invoker's signature? (`src/probe_plt01.ts`)

Observed, with `sol_seam_plt01.ts` where the run carries `caps` (section 7 decision 5 as recommended):

- **P1a, identity required on options.** A field typed on CTR-05's published `RunExtension` refuses
  the PLT-01 invoker: run 2 line 35, TS2322 `Types of parameters 'options' and 'options' are
  incompatible. ... Property 'plugin' is missing in type 'RunOptions' but required in type
  '{ plugin: PluginName; }'`. That is a **second break on the same signature**, on the options
  parameter, and it lands at every fill site CTR-05 already broke once.
- **P1b, identity optional (absence mints the untrusted object, which is PLT-01's fail posture).**
  The same field accepts the PLT-01 invoker; `p1b` compiles. PLT-01 is then **additive** on the
  invoker's signature: the body already receives the run under CTR-05 and finds `caps` on it.
- **P2a**, today's two-parameter `authorize` is assignable to a three-parameter
  `(ctx, tenant, caps)` type; an author who ignores caps keeps compiling. **P2b**, calling today's
  entry with three arguments is refused: run 2 line 64, TS2554 `Expected 2 arguments, but got 3`.
  PLT-01's break is therefore on the **caller** of the plugin callback, which is the same closure at
  `authorizer_registry.ts:147` that CTR-05 rewrites, and not on every plugin author. **P2c**, the 147
  site with both landed, one closure reading `run.caps`, compiles.
- **P3**, minting caps needs the identity of the plugin whose callback runs, and today's
  `TenantAuthorizerEntry` does not carry it: run 2 line 87, TS2339 `Property 'plugin' does not exist
  on type 'TenantAuthorizerEntry'`. `define_plugin.ts:207` calls `AuthorizerRegistry.register(entry)`
  with no plugin while `:221` calls `CapabilityRegistry.register(entry, name)` with it. So PLT-01
  also changes the **registry surface** (identity recorded per entry at registration), which CTR-05
  never touches. P3b shows the wrong shortcut compiles: re-minting the authorizer's own slug as a
  `PluginName`.

Answer. From the point of view of `executeExtension`'s signature, CTR-05 and PLT-01 touch **different
parameters**: CTR-05 replaces the body parameter's type; PLT-01, with decision 5 taken, adds nothing
to the body parameter (caps rides on the run) and touches the options parameter **only if** the
plugin identity is required there. So:

- landed together: one break at the fill sites, one rewrite of the 147 closure;
- landed apart with identity optional: one break (CTR-05) plus an additive change (PLT-01) on the
  invoker, and the fill sites break once;
- landed apart with identity required: two breaks at the same fill sites.

They are **not** the same break at the plugin-facing callback (`TenantAuthorizer` gains a third
parameter; two-parameter authors stay assignable) or at the registries (identity per entry), both of
which are PLT-01's alone. `10-platform.md`'s honesty bound ("if the object cannot be threaded without
changing `executeExtension`'s published signature") resolves to: it can, under CTR-05's signature,
provided the identity is optional on options; whether it should be optional is a decision the design
has to write, because optional identity means core's own host seams (the audit fan-out at
`audit_log_service.ts:87`) run under the untrusted object by default, which is fail-closed and also
means those seams cannot be told apart from an anonymous plugin.

## 9. Corrections to the bundle's counts and names

Read:

- CTR-05 says "the ledger records four re-declarations across three satellite files". Observed
  three hand-written spellings in three files: `stream_extension.ts:78`, `policy_engine.ts:54`,
  `ai_audit_writer.ts:75`. `ai_companion_controller.ts:161` **imports** `RunExtension` from
  `stream_extension.ts` (`:6`) rather than re-declaring it. If the fourth counts the import, the
  sentence should say so; if it names something else, this probe did not find it under
  `packages/*/src`.
- The AI satellite already exports a type named **`RunExtension`** at two sites, the exact name sol
  publishes under CTR-05. The crosswalk needs a row deleting the satellite's local type, because
  after the move a satellite file importing its own `RunExtension` compiles clean against the wrong
  spelling (it is the first scan predicate's case, a hand-written function type in a seam position,
  so `check-seam-redeclaration.mjs` should see it; the crosswalk should still say it).
- The four fill sites CTR-05 names resolve to `packages/ai/providers/ai_provider.ts:223,366,533`
  (note `providers/`, outside `src/`) and `packages/ai/src/routes/operations/companion.ts:55`. All
  four are first-party wiring, as the block says.

## 10. What this probe did not do

- It did not compile against Conto's seven registries (the audit's line 999 `failOpen` remark); B5
  models that shape as a subtype of the run, which is the shape the task asked for.
- It did not run anything: `noEmit`, types only. The deadline and abort plumbing in `sol_seam.ts`
  is elided on purpose.
- It did not measure the 21 `pluginScope.run` specs or anything about ISO-02 or Lucid; those are the
  other two step 0c items.
