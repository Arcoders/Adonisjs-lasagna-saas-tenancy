# Step 0c probe: PLT-01's capability value through `executeExtension`

Claim under test: **"PLT-01 capability value threads through executeExtension"**, the third bullet of
`design/sol-build/10-platform.md` section 6 ("PLT-01 is the largest design claim in this bundle and
it is not compiled"), which `12-contracts.md` section 5 and section 8 decision 5 make the fact that
decides whether CTR-05 and PLT-01 are one commit or two, and which the audit's roadmap step 5 reads
as "CTR-05 with them if step 0c found they are one break".

Verdict: **holds**. The value threads through the old core's `executeExtension` with its signature
unchanged. The one-break question resolves **no by the machinery, yes only by decision**: PLT-01 and
CTR-05 are separable breaks on two different published subpaths that meet in one statement on
different tokens, and they become one break only if `12-contracts.md` section 8 decision 5 is taken
as recommended ("one object"). Even then PLT-01's break is wider than CTR-05's, because three of the
four plugin callback seams never pass through `executeExtension` today.

Everything below was run on 2026-09-14 and 2026-09-15 under `C:/Users/abdou/AppData/Local/Temp/claude/c--LASAGNA/4cc45abc-ca5d-4152-9861-e9e69c454155/scratchpad/tsprobe-plt01/`.
Nothing under `C:/multitenancy-package` or `C:/LASAGNA` was edited.

## 1. Setup, observed

- `ls C:/multitenancy-package/node_modules/@adonisjs | head` lists `ace application assembler auth
  bodyparser config core env eslint-config eslint-plugin`; `@adonisjs/lucid` and `@adonisjs/redis`
  are present too. The old core is `@adonisjs-lasagna/saas-tenancy`, its own TypeScript is 6.0.3
  (`node_modules/typescript/package.json`). No type files were copied.
- `npm install --no-audit --no-fund typescript@5.9.3` in the scratch dir: exit 0, "added 1 package".
  `./node_modules/.bin/tsc --version` prints `Version 5.9.3`.
- `tsconfig.base.json` carries sol's flags (`strict`, `noUncheckedIndexedAccess`,
  `exactOptionalPropertyTypes`, `experimentalDecorators`, `emitDecoratorMetadata`,
  `useUnknownInCatchVariables: false`, target ES2022, module and moduleResolution NodeNext), plus
  `skipLibCheck: true`, `noEmit: true`, `types: []`, and one path mapping,
  `"@old-core/*": ["C:/multitenancy-package/packages/core/src/*"]`. The old core's files then resolve
  their own `@adonisjs/*` imports by walking up from their location to
  `C:/multitenancy-package/node_modules`, so the probe compiles against the real types.
- `tsc -p tsconfig.a.json --listFilesOnly | grep -c multitenancy-package/packages/core/src` prints
  `31`, and the list includes `.../services/extensions/execute_extension.ts` and
  `.../services/authorizer_registry.ts` from the old tree. `grep -rn 'function executeExtension\|const
  executeExtension' src/` in the scratch dir finds nothing: the invoker is only ever imported.
  `git status --porcelain packages/core/src` in `C:/multitenancy-package` prints nothing.

## 2. Commands and exit codes

`./run.sh` runs `node strip_directives.mjs` (copies `src/mutants/*.ts` to `src/mutants_raw/*.ts` with
every `// @ts-expect-error` line removed; 11 lines stripped) and then
`./node_modules/.bin/tsc -p tsconfig.<v>.json` for each variant, writing `tsc-output/<v>.txt` and
`tsc-output/SUMMARY.txt`. Final run:

| tsconfig | includes | exit | `error TS` lines | meaning |
|---|---|---|---|---|
| `tsconfig.smoke.json` | `src/smoke` | 0 | 0 | the old core's `execute_extension.ts` and `authorizer_registry.ts` typecheck under 5.9.3 and sol's flags; baseline |
| `tsconfig.a.json` | `src/variant_a` | 0 | 0 | capability minted beside the unmodified `executeExtension`, inside the closure it already takes |
| `tsconfig.b.json` | `src/variant_b` | 0 | 0 | CTR-05's `ExtensionRun` carrying the capability (decision 5 "one object"), delegating the deadline to the old invoker |
| `tsconfig.c.json` | `src/variant_c` | 0 | 0 | a verdict brand minted only by the capability, so a body that never touches caps cannot return |
| `tsconfig.mutants.json` | `src/mutants` | 0 | 0 | every must-not-compile state under `@ts-expect-error`; 0 `TS2578`, so no directive was unused |
| `tsconfig.mutants_raw.json` | `src/mutants_raw` | 2 | 12 | the same states with the directives stripped; the red half |
| `tsconfig.negative.json` | `src/negative` | 0 | 0 | a two-parameter plugin body fills the three-parameter slot: the arity rule, expected green |
| `tsconfig.residue.json` | `src/residue` | 0 | 0 | CTR-05's third residue, a run captured from another invocation, expected green |

The seven green runs produced zero bytes of output. `tsc-output/mutants_raw.txt` verbatim:

```
src/mutants_raw/mutants.ts(24,16): error TS2554: Expected 3 arguments, but got 2.
src/mutants_raw/mutants.ts(28,19): error TS2673: Constructor of class 'PluginCapabilities' is private and only accessible within the class declaration.
src/mutants_raw/mutants.ts(31,14): error TS2741: Property '#brand' is missing in type '{ plugin: PluginName; trust: "trusted"; signal: AbortSignal; db: { mode: "read-write"; select: (sql: string, signal: AbortSignal) => Promise<readonly unknown[]>; insert: (sql: string, signal: AbortSignal) => Promise<void>; }; isMinted: () => true; }' but required in type 'PluginCapabilities'.
src/mutants_raw/mutants.ts(43,19): error TS2339: Property 'insert' does not exist on type 'ReadOnlyDb'.
src/mutants_raw/mutants.ts(48,14): error TS2328: Types of parameters 'fn' and 'fn' are incompatible.
  Type 'Promise<T>' is not assignable to type 'Promise<ExtensionResult<T>>'.
    Type 'T' is not assignable to type 'ExtensionResult<T>'.
src/mutants_raw/mutants.ts(53,17): error TS2322: Type 'Promise<{ allow: boolean; }>' is not assignable to type 'Promise<ExtensionResult<AuthorizerDecision>>'.
  Type '{ allow: boolean; }' is missing the following properties from type 'ExtensionResult<AuthorizerDecision>': #brand, value, isMinted
src/mutants_raw/mutants.ts(59,14): error TS2741: Property '#brand' is missing in type '{ value: number; isMinted: () => true; }' but required in type 'ExtensionResult<number>'.
src/mutants_raw/mutants.ts(62,64): error TS2322: Type 'Promise<{ allow: true; }>' is not assignable to type 'AuthorizerVerdict | Promise<AuthorizerVerdict>'.
  Type 'Promise<{ allow: true; }>' is not assignable to type 'Promise<AuthorizerVerdict>'.
    Type '{ allow: true; }' is missing the following properties from type 'AuthorizerVerdict': #brand, isMinted
src/mutants_raw/mutants.ts(69,14): error TS2322: Type 'RunExtension' is not assignable to type 'OldInvoker'.
  Types of parameters 'fn' and 'fn' are incompatible.
    Types of parameters 'signal' and 'run' are incompatible.
      Type 'ExtensionRun' is missing the following properties from type 'AbortSignal': aborted, onabort, reason, throwIfAborted, and 3 more.
src/mutants_raw/plugin_author_barrel.ts(2,10): error TS2724: '"../shared/plugin_surface.js"' has no exported member named 'mintCapabilities'. Did you mean 'PluginCapabilities'?
src/mutants_raw/plugin_author_new.ts(4,26): error TS2673: Constructor of class 'PluginCapabilities' is private and only accessible within the class declaration.
src/mutants_raw/plugin_author_new.ts(4,30): error TS1361: 'PluginCapabilities' cannot be used as a value because it was imported using 'import type'.
```

Eleven directives, twelve errors: the type-only `new` reports both the private constructor and the
type-only import on one line. Four codes differed from what the first draft of the comments
predicted (TS2741 rather than TS2322 for both `#brand` forgeries, TS2328 for the fill, TS2724 for the
barrel import); `fix_directive_comments.mjs` corrected the comment text to the observed codes and the
rerun was identical.

## 3. What the shape is

`src/shared/capabilities.ts` is PLT-01 as `10-platform.md` states it: `class PluginCapabilities` with
an ES private field `#brand` (so the class is nominal and a literal cannot satisfy it), a `private
constructor`, and a module-level `mintCapabilities` fed from a class `static {}` block, which is the
only place a private constructor can be called. Trust decides what the object exposes: an untrusted
plugin's `db` is a `ReadOnlyDb` that has no `insert` member at all (mutant M4, TS2339). The mint takes
the deadline's `AbortSignal` so a cooperative plugin can thread it into its queries.

`src/shared/authorizer_v2.ts` is the callback break: `TenantAuthorizerV2 = (ctx, tenant, caps:
PluginCapabilities) => AuthorizerDecision | Promise<AuthorizerDecision>`, with `ctx` and `tenant` taken
from the old core's own `TenantAuthorizer` at `authorizer_registry.ts:41-44` through `Parameters<>`.
`src/shared/plugin_surface.ts` models the `/plugin` barrel (`sdk/plugin.ts`): it exports the class as
a type only and does not export the minter. `src/shared/services_internal.ts` models `/services`.

## 4. The one-break question, with the lines that decide it

**Does threading the value require changing `executeExtension`'s public signature? No. Observed.**
Variant A (`src/variant_a/registry_a.ts`) compiles with exit 0 against the old core's
`execute_extension.ts:69-72`,

```ts
export async function executeExtension<T>(
  fn: (signal: AbortSignal) => Promise<T>,
  options: ExecuteExtensionOptions
): Promise<T>
```

unchanged, imported from the old tree and pinned by a witness constant of exactly that type. The line
that mirrors `authorizer_registry.ts:147` becomes

```ts
decision = await executeExtension(
  (signal) => Promise.resolve(entry.authorize(ctx, tenant, mintCapabilities({ plugin: owner, trust, signal, handle }))),
  { label: `authorizer:${entry.name}`, timeoutMs: deadlineMs }
)
```

The reason is structural and visible at `execute_extension.ts:107-108`: the invoker composes the
signal and calls `fn(signal)`; the closure is opaque to it, so anything the invocation site closes
over rides through, including a value minted after the signal exists. The "existing deadline and abort
machinery" the honesty bound worried about constrains nothing here.

**Is it the same break CTR-05 requires? Not by necessity.** The compiler separates them:

- PLT-01 changes `TenantAuthorizer` at `authorizer_registry.ts:41-44` (published on `/plugin` by
  `sdk/plugin.ts:83-87`) and adds a third argument to `entry.authorize(ctx, tenant)` inside the closure
  at `:147`. It leaves `execute_extension.ts:70` untouched (variant A's witness compiles).
- CTR-05 changes `execute_extension.ts:70`, the `fn` parameter, to `(run: ExtensionRun) =>
  Promise<ExtensionResult<T>>` (published on `/services` by `services/index.ts:78`) and changes the
  registry's closure `() => Promise.resolve(...)` at `:147`. It leaves `TenantAuthorizer` untouched.
  Mutant M9 pins this: CTR-05's `RunExtension` is not assignable to the old signature (TS2322,
  `ExtensionRun` is not an `AbortSignal`), while variant A's invoker is that signature.
- `12-contracts.md` section 5 is right that at `:147` "those are two different functions": the
  statement `executeExtension(() => Promise.resolve(entry.authorize(ctx, tenant)), {...})` holds the
  registry's closure (CTR-05's body) and the plugin's callback (PLT-01's) as two tokens. Each break
  edits its own token. `package.json#exports` lists `./plugin` and `./services` as distinct subpaths,
  so they are two crosswalk rows, not one.

**They become one break only by decision.** Variant B (`src/variant_b/run_extension.ts`) takes
`12-contracts.md` section 8 decision 5 as recommended: `ExtensionRun` carries `signal` and `caps`,
`run.complete(value)` is the only producer of `ExtensionResult<T>`, and `runExtension` delegates the
deadline to the old `executeExtension` unchanged. It compiles (exit 0), and under it PLT-01's value
cannot reach the plugin without CTR-05's parameter type, so the two land together. That is a
consequence of the decision, not of the machinery, and the audit's step 5 conditional should say so.

**And PLT-01's break is wider than CTR-05's either way.** `10-platform.md` section 1 line 27-28 says
`executeExtension` "is how every plugin callback is actually invoked", and CTR-05's `*Guard.*` field
repeats it. Read against the source it is one of four:

- authorizer: `authorizer_registry.ts:147`, through `executeExtension`;
- middleware: `extensions/router.ts:72-74`, `toRouteMiddleware` adapts it as `(ctx, next) =>
  handle(ctx, next)`, no invoker;
- request macro: `extensions/request.ts:442`, `const value = await spec.resolve(this)`, no invoker;
- data-change subscriber: `services/plugin_data_change.ts:74`, `await runInScope(change.tenantId, ()
  => sub.handle(change))`, no invoker.

`grep -rn executeExtension packages/core/src` finds exactly two call sites, `:147` and
`audit_log_service.ts:87`, and the second is a host audit destination, not a `definePlugin` seam. The
schedule seam carries a BullMQ job name, not a callback. So under "one object", three seams must first
be routed through the invoker before PLT-01 can reach them, which is a larger edit than CTR-05
describes; under "caps beside", PLT-01 mints at four sites of which one is an `executeExtension` call.

**One more thing the source forces.** `define_plugin.ts:207` registers an authorizer entry as
`register(entry)` with no plugin name; only the capability registry receives one, at
`define_plugin.ts:221` (`register(entry, name)`). Today the plugin's identity travels in the
`AsyncLocalStorage` store, `plugin_execution_scope.ts:27-32` (`plugin: PluginName; trusted:
boolean`). PLT-01 deletes that store, so nothing at `:147` knows which plugin to mint for unless the
name arrives at registration. Variant A models `register(entry, owner)` with an owner map; the design
must say this for every registry, not only the authorizer's.

## 5. What the mutants establish, one by one

- M1 (TS2554): the invoker cannot call the plugin callback without a capability. This is PLT-01's
  "Invoke a plugin callback without minting: the call does not typecheck". It forces the invocation
  site, which is the design's claim.
- M2 (TS2673), `plugin_author_new.ts` (TS2673 and TS1361): `new` is refused from outside the class,
  and through the type-only barrel export the class is not even a value.
- M3, M7 (TS2741): an object literal with the same public shape is not the brand; the message names
  `#brand`. "Construct a capability object literal: type error on the brand" holds.
- M4 (TS2339): an untrusted plugin's `db` has no `insert`. Absence of the ability is the posture.
- `plugin_author_barrel.ts` (TS2724): the plugin barrel does not export the minter.
- M5 (TS2328) and `ctr05_today.ts` (compiles): CTR-05's measured defect and its fix, against the real
  invoker. The ledger's narrow field `<T>(fn: () => Promise<T>, opts) => Promise<T>` accepts the old
  `executeExtension` today and refuses `runExtension`.
- M6 (TS2322): a CTR-05 body that returns a bare value rather than `run.complete(value)` is refused.
- M8 (TS2322): under variant C a plugin body that never touches its capability cannot return.
- M9 (TS2322): CTR-05's invoker is not the old signature; variant A's is.

## 6. Two things the probe found that the design does not say

**The arity rule.** `src/negative/arity.ts` compiles: `(_ctx, _tenant) => ({ allow: true })` is
assignable to `TenantAuthorizerV2`, and `authorizerV2({ authorize: async (_ctx, tenant) => ... })` with
two parameters builds an entry. TypeScript lets a callback with fewer parameters fill a slot declaring
more. So PLT-01's sentence "the callback's signature requires the object" forces the invoker to mint
and does not force the author to receive. The fail posture survives (a body that ignores `caps` holds
nothing to call), but the phrase "a callback with no capability parameter does not type" is false for
the plugin author under PLT-01 alone. The only way TypeScript can refuse such a body is to make its
return a value only the capability produces, which is variant C (`AuthorizerVerdict` minted by
`caps.allow()` and `caps.deny(reason)`, M8 red): CTR-05's fourth construct applied at the plugin
callback rather than at the registry closure, and a further break on `/plugin` because
`AuthorizerDecision` stops being a plain object.

**Decision 5 widens CTR-05's third residue.** `src/residue/captured_run.ts` compiles: an inner body
receives its run, ignores it, and completes with a run captured from an outer invocation. CTR-05's
block already names this residue for the signal and says nothing catches it. With `caps` on the same
object, the captured run now carries a trusted plugin's capability into an untrusted invocation, so
the residue leaks trust as well as cancellation. The recommendation can stand, but the block must
record the widened residue rather than inherit the narrower sentence.

## 7. The module-scope guarantee, stated at its true scope

The type system gives three things: no `new` (TS2673, and TS1361 through a type-only export), no
structural forgery (TS2741 on `#brand`), and a barrel that does not export the minter (TS2724). It
does not stop a file inside the same monorepo from deep-importing the internal module; that line is
drawn by `package.json#exports`, which in the old core lists twenty subpaths and no wildcard, and by
the ABI goldens `03-abi.md` places on each subpath. PLT-01's "cannot obtain capabilities from module
scope" should name that mechanism and that scope rather than credit the compiler with it.

## 8. What this probe did not do

No code ran; every observation is a compile. `WriteHandle` is a stand-in for the connection type,
which in sol is Lucid's; the narrowing-by-trust argument does not depend on its shape. PLT-01's scan
(the minting function called from exactly the derived set of invocation sites) was not written. The
old core's `execute_extension.ts` and `authorizer_registry.ts` and their 29 transitive files typecheck
under 5.9.3 in this program, which says nothing about the whole package under that version. HttpContext
and tenant types were taken from the old core's `TenantAuthorizer` rather than named directly, which
sidesteps resolving `@adonisjs/core/http` from the scratch dir; they are the same types.

## 9. Files

- `tsconfig.base.json`, `tsconfig.{smoke,a,b,c,mutants,mutants_raw,negative,residue}.json`
- `src/shared/{capabilities,authorizer_v2,builders_v2,plugin_surface,services_internal}.ts`
- `src/variant_a/{registry_a,plugin_a}.ts`
- `src/variant_b/{run_extension,registry_b,ctr05_today}.ts`
- `src/variant_c/{verdict,registry_c}.ts`
- `src/mutants/{mutants,plugin_author_barrel,plugin_author_new}.ts` and the stripped copies under `src/mutants_raw/`
- `src/negative/arity.ts`, `src/residue/captured_run.ts`, `src/smoke/smoke.ts`
- `run.sh`, `strip_directives.mjs`, `fix_directive_comments.mjs`
- `tsc-output/SUMMARY.txt` and one `tsc-output/<variant>.txt` per run
