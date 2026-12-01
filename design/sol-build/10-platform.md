# 10 Platform: four layers of containment, and the load-bearing one never runs

Core's plugin platform is designed, versioned, guarded and documented. Its containment story has four
layers, each of which looks correct on its own, and the chain they form has been broken since the day
it was written.

This is the second critical finding of the core inventory. This document restates it as a chain,
because seeing it as one defect is what makes the fix a mechanism rather than four patches.

## 1. What already ships

Substantial and mostly good.

- **`definePlugin`** with a builder surface: `authorizer`, `middleware`, `requestMacro`,
  `permission`, `defineCapability`, `schedule`. Ten packages use it, so the surface is exercised.
- **`LASAGNA_PLUGIN_API_VERSION`** with the asymmetric compatibility rule: an old plugin on a new
  host warns, a new plugin on an old host is rejected at `register()`.
- **`CapabilityRegistry`** with `provide` and `consume`, a contract version, and a trust gate that
  checks a `sensitive` provision against the operator's allowlist.
- **`plugin_env.ts`** reads `TRUSTED_SATELLITES` in exactly one place, mints each entry through a
  brand, and defaults to empty when unset. Its docblock cites the project's own "nada cableado" rule.
  This module is exemplary and nothing here changes it.
- **Four Isthmus guards** on this surface: `guard.plugin_authorizer`, `guard.plugin_core_access`,
  `guard.plugin_capability_trust`, `guard.plugin_extension_identifier`.
- **`eslint.config.js`** enables `no-explicit-any` and `no-non-null-assertion` on this surface, which
  no other part of the repo gets. `00-foundation.md` section 5 measures where that list falls short.
  **In sol it is a glob rather than a hand list, and it is green since 2026-10-31**: wave 1 widened it
  to `packages/*/src/sdk/**` and `packages/*/src/exceptions/**`, the carry landed 30 violations inside
  it, and `WAVE-2-2026-10-31-the-carry.md` records the pass that repaired them as type design, along
  with the measurement that reframes this bullet: the glob is two directories and the published surface
  is a different set, overlapping in three of the 24 `any` sites the nineteen goldens carry.
- **`executeExtension`** with a deadline and an abort signal, which is how every plugin callback is
  actually invoked. **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 28):
  the universality in that sentence is withdrawn. It holds for the authorizer chain at
  `authorizer_registry.ts:147`, which section 2 reads, and for the four seam fills `12-contracts.md`'s
  CTR-05 counts, and the ledger anchors two callback families that never pass through the invoker in
  the package sol replaces. F26: `HookRegistry.run` at `services/hook_registry.ts:113-117` takes a
  phase, an event and a context and nothing else, and `await hook(ctx)` at `:123` runs each lifecycle
  hook with no deadline, no signal and no attribution, so a hanging `before:provision` hook blocks
  provisioning indefinitely and an `after` failure is logged at `:138` with `phase` and `event` and
  never the plugin that registered it. F81: a plugin request macro's `spec.resolve` is called raw at
  `extensions/request.ts:442` and memoised only after the `await`, at `:443`, so two concurrent reads
  in one request both execute it. All four line references were **Observed** in `e861abd`.
  **Corrected by step 0c of the audit, compiled on 2026-09-15**, the measured shape is this:
  `executeExtension` has exactly two call sites in `packages/core/src`, `authorizer_registry.ts:147`,
  which is a plugin seam, and `audit_log_service.ts:87`, which runs the host's audit destinations and
  is no `definePlugin` seam at all. Of the seven sections of `PluginSpec` at `define_plugin.ts:79-97`
  only `authorizers` traverses the invoker. Middleware is adapted bare at `extensions/router.ts:72-74`
  as `(ctx, next) => handle(ctx, next)` and run by the framework's route executor; a request macro
  runs at `extensions/request.ts:436-445` with the memo written after the await; `provisionExtensions`
  registers an `after('provision')` hook at `define_plugin.ts:262` that `HookRegistry.run` invokes raw
  at `hook_registry.ts:123`, one of 25 `hooks.run(` call sites across `commands/`, `jobs/` and
  `services/tenant_healer.ts`, none through the invoker; and an `onDataChange` subscriber runs at
  `services/plugin_data_change.ts:74` under `runInScope`, which is `tenancy.run(tenant, fn)` at `:104`,
  with no deadline and no signal. Routing hooks and macros through the invoker, with a registration
  label on each hook and the in-flight promise memoised, is a stated wave 5 item in
  `20-execution.md`; it closes F26 and the bounded-execution half of F81, and the memoisation half
  lands in the same edit because it is the same function. The F81 row also records that of the four
  request-path seams only the authorizer is bounded, so middleware and capability callbacks are the
  residue this document names and does not yet route.

## 2. The gap: a chain of four, and every link reads as correct

**Link one, observed (`_evidence/MEASUREMENTS.md` item 5).** `pluginScope.run(...)` is the only way to
enter the plugin execution scope. It has **zero call sites in any `src/`** and 21 in test specs. The
place it belongs is visible: `authorizer_registry.ts:147` invokes `entry.authorize(ctx, tenant)`
through `executeExtension`, and enters no scope.

The module's own docblock states the opposite as fact:

> Core enters this scope whenever it invokes a plugin-supplied callback (an authorizer, a route
> middleware, a request macro today [...])

**Link two.** Three production controls read that scope, and all three are live, correct code
evaluating a predicate that is false at every call:

| Control | Site | What it does when armed |
|---|---|---|
| Read-only connection firewall | `tenant_adapter.ts:102` | Routes an untrusted plugin's writes to a read-only connection, enforced by PostgreSQL |
| Sensitive capability gate | `capability_registry.ts:125` | Denies an untrusted plugin a sensitive capability |
| Core access funnel | `plugin_core_access.ts:22` | Denies untrusted plugins access to core singletons |

**Link three, and this is the one that turns an inert control into a chain.**
`sdk/plugin_permissions.ts:10-13`:

> Declaration is DISCLOSURE, not enforcement. The actual containment is layered [...] read-only DB
> connection whether or not it declared `db:write` (Postgres-enforced)

So declared permissions are deliberately not enforced, and the stated reason is the firewall in link
two, which never arms. **The compensating control offered for not enforcing something is the one that
never runs.**

**Link four.** `commands/plugin_doctor.ts:55` reports `readOnlyConfigured: config.plugins?.readOnly
!== undefined`. It answers whether the firewall is **configured**, not whether it is **reachable**. An
operator who configures `plugins.readOnly`, runs the doctor and reads a green line has been told the
truth about a question that does not matter.

### The severity, stated honestly

Every plugin loaded in this repo today is first-party. `definePlugin` has ten consumers and all ten
are packages in this monorepo, so `TRUSTED_SATELLITES` is a question about our own satellites and no
untrusted code is running anywhere.

**This is therefore not a live exploit. It is a trap armed for the first third-party plugin.** The
inventory flagged exactly this uncertainty and left it open. It resolves in the direction that matters
for a design: the platform's entire third-party containment story is a chain whose first link was
never connected, and the day someone loads a third-party plugin, four documents will tell them they
are protected.

Filing it as low severity because nothing is exploitable today would be the same reasoning that
produced it.

### The second defect in the same file

`untrustedActive()` returns `false` when no scope is active, and the docblock calls this "fail-closed
by construction: anything core has not explicitly entered as trusted plugin code is treated as core
(trusted)".

The intent is right. Core's own code is trusted and must not be firewalled. But the **default is
trust**, and the only thing that makes a default of trust safe is that untrusted code always enters a
scope. That is precisely the property that does not hold. A predicate whose safe default depends on
an entry point that does not exist is not fail-closed, and calling it fail-closed in a docblock is
`01-diagnosis.md` section 7's habit at its most expensive.

## 3. The invariants

**PLT-01. Plugin code receives its capabilities as a value, and there is no ambient trust predicate.**

*Statement.* A plugin callback is invoked with a capability object minted for that invocation. What
the plugin may do is what the object exposes. `pluginScope.untrustedActive()` and every
`AsyncLocalStorage` read of trust are removed.

*Altitude.* Replaces link one and link two together, and it replaces them permanently. Adding the
missing `pluginScope.run` call at `authorizer_registry.ts:147` would fix today's gap and leave the
same shape in place for the next callback type: the scheduled tick and the data-change subscriber
that the docblock already promises are coming.

*Mechanism.* Capability passing rather than ambient authority. The plugin's `authorize(ctx, tenant)`
becomes `authorize(ctx, tenant, caps)`, where `caps` carries the connection handle the plugin may
use, already read-only when the plugin is untrusted. A plugin that skipped the scope holds nothing
to call, because there is no other way to reach a connection. **Corrected by step 0c of the audit,
compiled on 2026-09-15**, three things the sentences above left implicit. First, the required third
parameter forces the invoker and not the author: calling today's two-parameter entry with three
arguments, which is what the closure at `authorizer_registry.ts:147` comes to do, is TS2554, while a
two-parameter body `(_ctx, _tenant) => ({ allow: true })` is assignable to the three-parameter
`TenantAuthorizer` under TypeScript's arity rule and builds an entry through the real `authorizer()`
builder (**Observed**, it compiles). Second, "no other way to reach a connection" has two halves with
two different enforcers. The compiler refuses `new` on the capability class (TS2673, and TS1361
through a type-only barrel export), a structural forgery of the brand (TS2741, the private `#brand`
field missing) and a barrel import of the minter (TS2724); it does not refuse a deep import past the
barrel inside the monorepo. That half is the package boundary, `package.json#exports` with twenty
subpaths and no wildcard in the old core, plus `03-abi.md`'s goldens, and the compiler is not
credited with it. Third, minting per plugin needs the plugin's name at the minting site, and today it
arrives through the `AsyncLocalStorage` store at `plugin_execution_scope.ts:27-32` (`plugin`,
`trusted`), which this invariant deletes. So every registry's `register(entry)` becomes
`register(entry, pluginName)`, as `CapabilityRegistry` already receives at `define_plugin.ts:221` and
`AuthorizerRegistry` does not at `:207`; without it nothing at `:147` knows which plugin to mint for.

*Why the pattern becomes inexpressible.* "Forgot to enter the scope" has no failure mode, because
there is no scope to enter. The invocation site cannot invoke without minting, since the callback's
signature requires the object. This is `00-foundation.md`'s third and fifth constructs together: a
brand with a private constructor, plus a rename so the old signature fails to resolve. **Corrected by
step 0c of the audit, compiled on 2026-09-15**: "the callback's signature requires the object" binds
the invocation site, which cannot omit the argument, and not the author, whose two-parameter body
still fills the three-parameter slot. An author who ignores `caps` therefore compiles and holds an
object that can do nothing, which is the fail posture and not a compile error. The one spelling that
would bind the author as well, a verdict brand that only `caps.allow()` and `caps.deny()` can mint, is
recorded in section 7 decision 4 as an option not taken.

*Fail posture.* Fail-closed by construction rather than by docblock. Absence of a capability is
absence of the ability, not a predicate defaulting to trust.

*Mutant.* Invoke a plugin callback without minting: the call does not typecheck. Construct a
capability object literal: type error on the brand. Null mutant: mint and invoke, which compiles.
**Added by step 0c of the audit, compiled on 2026-09-15**: the three above were run and behave as
stated, TS2554 for the missing argument, TS2741 for the forged brand, and a green compile for the null
mutant, and a fourth joins them. A plugin body that ignores `caps`, declared with two parameters:
compiles, and the fail posture is that it holds nothing to call, so the corpus keeps this one as the
mutant that documents a green compile rather than a red one.

*Guard.* The compiler, plus a source scan that the minting function is called from exactly the set of
invocation sites derived from the builder surface, so a new callback type added to `definePlugin`
without a minting site fails CI. **Corrected by step 0c of the audit, compiled on 2026-09-15**: the
derived set is four sites today, `authorizer_registry.ts:147`, `router.ts:72-74`, `request.ts:442`
and `plugin_data_change.ts:74`, and only the first is an `executeExtension` call. Under
`12-contracts.md` section 8 decision 5 taken as one object the minting function is the invoker itself,
so the scan's predicate reads "every `PluginSpec` section's invocation site is a call to sol's
invoker", which one section of seven satisfies today, and the other three sites must first be routed
through it: the request macro in the wave 5 item `20-execution.md` states, and middleware and the
data-change subscriber as the residue section 1 names, so this scan cannot go green before those two
are routed as well. The design ends with one minting shape, on the run, and not with two, beside it at
three sites and on the run at one.

*Anchors.*
- `brand` `packages/sol/src/types/plugin_capabilities.ts` must contain `PLUGIN_CAPABILITIES`
- `choke` `packages/sol/src/plugin/unpublished/plugin_capabilities.ts` must contain `enterPluginInvocation`
- `scan` `scripts/check-plugin-capability-mint.mjs` must contain `MINT_CALLERS`
- `spec` `packages/sol/tests/@guarantees/security/unit/plugin_capabilities.spec.ts` must contain `activePluginCapabilities`

**Added 2026-12-01** by `WAVE-5-2026-12-01-the-plugin-platform.md`, with the code rather than before
it. This block carried no anchors for the five days between `eff71b8` and the wave's close, which is the state `23-invariant-anchors.md`'s ANC-07
exists to refuse: the mechanism was built and nothing held the document to it.

*Additive or breaking.* Breaking for every plugin callback signature. **Corrected 2026-09-15**, by the
panel over the audit's step 0b, to match section 1: breaking for the authorizer callback and the
registry surface now, and for hooks and macros once `20-execution.md`'s wave 5 routes them through the
invoker. Ten first-party packages, all
in this repo, none published. **Extended by step 0c of the audit, compiled on 2026-09-15:** the break
also reaches the registry surface, because every `register(entry)` becomes `register(entry, pluginName)`
as the mechanism now says, and the `/plugin` subpath, which re-exports `TenantAuthorizer` at
`sdk/plugin.ts:83-87` in the old tree; the invoker's own signature is not broken while the plugin
identity stays optional on its options, which is section 7's fourth decision.

*Answers.* `06-isolation.md`'s ISO-04. The tenant plane's read-only firewall is inert today because
`pluginScope.run` has no call sites, so the predicate it reads is false at every production call. The
capability object is what arms it: an untrusted plugin holds a handle that is already read-only, so
the firewall stops being a check nothing reaches and becomes the shape of the only handle there is.

**PLT-02. Declared permissions are enforced, and the enforcement is the same object.**

*Statement.* `permission('db:write')` decides what the minted capability exposes. Declaration and
enforcement are the same act.

*Altitude.* Replaces link three. Once PLT-01 lands, "declaration is disclosure, not enforcement" has no
reason to be true any more, and leaving it true would mean the capability object exposes something
the plugin did not declare.

*Mechanism.* The minting function reads the plugin's declared permission set and builds the object
from it. `Record<(typeof PLUGIN_PERMISSIONS)[number], (caps) => void>` over the closed permission
array, so a new permission is a compile error until minting knows what it grants.

*Why the pattern becomes inexpressible.* A permission cannot be declared without granting something,
and nothing can be granted that was not declared, because the object is derived from the declaration
rather than checked against it.

*Fail posture.* An undeclared permission is an absent method, which is a type error at the plugin's
own call site.

*Mutant.* Add a member to `PLUGIN_PERMISSIONS` with no minting entry: compile error.

*Guard.* The compiler, plus `check-plugin-permissions.mjs` rewritten to assert the derivation rather
than the disclosure.

*Anchors.*
- `record` `packages/sol/src/plugin/unpublished/plugin_permission_enforcement.ts` must contain `PLUGIN_PERMISSION_ENFORCEMENT`
- `exhaustive` `packages/sol/src/plugin/plugin_permissions.ts` must contain `_everyPermissionKindIsListed`
- `choke` `packages/sol/src/plugin/define_plugin.ts` must contain `#assertSeamPermitted`
- `scan` `scripts/check-plugin-permissions.mjs` must contain `UNMEDIATED_CEILING`
- `spec` `packages/sol/tests/@guarantees/behavior/unit/plugin_permission_registration.spec.ts` must contain `permission.scheduler()`

**Added 2026-12-01** by `WAVE-5-2026-12-01-the-plugin-platform.md`, with the code. The `exhaustive`
anchor is the one that was not in the plan: the
array this invariant's `Record` is keyed on is held against the union by a completeness assertion,
because `satisfies ReadonlyArray<PluginPermission['kind']>` is a subset check and the only thing that
refused a fifth union member with four in the array was the argument type of `Array.prototype.includes`
inside the choke.

*Additive or breaking.* Breaking. `plugin_permissions.ts`'s docblock is deleted rather than corrected,
per discipline rule 10.

**PLT-03. The doctor reports reachability, not configuration.**

*Statement.* `plugin_doctor` answers whether the firewall would fire, by exercising it, not whether a
config key is set.

*Altitude.* Replaces link four, and generalises: every doctor check that reads a config key to infer a
runtime property is the same defect. `16-health-doctor.md` sweeps the rest.

*Mechanism.* The check mints a capability for a synthetic untrusted plugin and asserts the connection
it receives is read-only, in process, at doctor time. An assertion about behaviour rather than about
a value.

*Why the pattern becomes inexpressible.* A green line cannot be produced by setting a config key,
because the check does not read one.

*Fail posture.* The doctor reports; it never blocks boot.

*Mutant.* Set `plugins.readOnly` and break the minting so the connection is writable: the check goes
red where today it goes green.

*Guard.* The check is itself the guard, and it gets a mutant in the corpus per discipline rule 8.

*Anchors.*
- `derivation` `packages/sol/src/isolation/unpublished/tenant_plane_routing.ts` must contain `routeTenantPlane`
- `choke` `packages/sol/src/plugin/unpublished/plugin_firewall_probe.ts` must contain `probeTenantPlaneFirewall`
- `spec` `packages/sol/tests/@guarantees/security/unit/plugin_firewall_reachability.spec.ts` must contain `plugin_firewall_mint_broken`

**Added 2026-12-01** by `WAVE-5-2026-12-01-the-plugin-platform.md`, with the code. The `derivation`
is the one worth reading, because PLT-03 turned
out to be less a new check than the routing DECISION leaving the adapter: the thing the doctor asks and
the thing every query obeys are one function now, and a doctor that reimplemented those four
conditions would have been reporting on itself.

**AND THE `mutant` ANCHOR THIS BLOCK WANTED CANNOT EXIST, which is a fact about the two instruments
and not about this invariant.** PLT-03's Guard field says the check "gets a mutant in the corpus per
discipline rule 8", and it has one, the thirty-sixth mutant of
`design/sol-build/_evidence/round-2026-11-26/kill-plt-mutants.mjs`. An anchor cannot name it:
`check-anchors.mjs`'s walk skips any directory whose name starts with `_evidence`, so every path under
one is outside the only file set that gate reads, and the anchor was reported as a path the scan did
not reach. There are two homes for a mutant in this repository and only one of them is anchorable,
which is why CFG-05's corpus sits at `packages/sol/tests/@architecture/mutants/`. What holds this
campaign instead is `check-mutant-campaigns.mjs` rule 1, whose `CAMPAIGN_FLOOR` is a count held in
BOTH directions, so the file cannot be deleted quietly; what no instrument holds is the link between
this invariant and that mutant, and this paragraph is it.

*Additive or breaking.* Additive as a check, breaking in the sense that it will report red on a
configuration the current doctor reports green.

**PLT-04. The capability registry gets its first first-party provider.**

*Statement.* `LasagnaCapabilities` is declared empty and has no first-party provider.
`02-boundary.md` section 4 assigns metering that role, so the registry is exercised by a contract sol
publishes and does not implement.

*Altitude.* Not a fix; a scheduling decision recorded here because this is the surface it tests. The
extraction plan originally gave the job to audit and scheduled audit third to mitigate the risk.
Audit no longer leaves, so metering inherits it.

*Mechanism.* See `14-metering.md`.

*Fail posture.* See `14-metering.md`.

*Additive or breaking.* Additive.

## 4. Fix order

PLT-01 before PLT-02, and the reason is not convenience. PLT-02 derives the capability object from the declared
permissions, so it needs the object to exist. Landing PLT-02 first means enforcing permissions against
the ambient predicate, which is the inert one, so the enforcement would be inert too and would test
green, which is the worst available outcome: a second control that appears to close the first.

PLT-03 last, and deliberately so. Until PLT-01 lands, a doctor check that exercises the firewall would report
red on every installation, which is correct and useless. It lands with PLT-01 and it is the acceptance
test for PLT-01 rather than a separate item.

PLT-04 is not in this wave. It is in `14-metering.md`'s and `20-execution.md` places it after two
satellite extractions have validated the recipe.

## 5. Acceptance

- Red first: a spec that registers an untrusted plugin, invokes its authorizer, and asserts the
  connection it receives is writable. It passes today, which is the gap. PLT-01 turns it red, and it is
  then rewritten to assert read-only.
- `pluginScope` does not exist in sol. Verified by its absence, and by a scan asserting no
  `AsyncLocalStorage` in sol carries a trust flag.
- Every callback type in the `definePlugin` builder surface has a minting site, derived from the
  builder surface rather than listed.
- `plugin_doctor` exercises the firewall and reports red when minting is broken. Verified by breaking
  it.
- The 21 specs that currently call `pluginScope.run` are rewritten, and per discipline rule 9, each
  one's mutant still goes red. This is the largest single application of that rule in the bundle and
  `19-verification.md` treats it as the worked example, because "the scope no longer exists" is the
  most legitimate-sounding reason to delete a security spec that this repo will ever produce.

## 6. The honesty bound

- **Link one is observed.** Links two, three and four are read from source: the three reader sites,
  the `plugin_permissions.ts` docblock, and the doctor's `readOnlyConfigured` line. None was verified
  by planting a mutant and watching a control fail to fire.
- **The severity judgement is mine.** That every plugin today is first-party is observed by reading
  the ten `definePlugin` consumers, all of which are packages in this repo. Whether that makes the
  finding a trap rather than a hole depends on facts about deployment that this pass cannot see.
- **PLT-01 is the largest design claim in this bundle and it is not compiled.** Capability passing
  through `executeExtension`'s existing deadline and abort machinery is a real constraint that was
  read, not tested. If the object cannot be threaded without changing `executeExtension`'s published
  signature, that is a break in a surface `03-abi.md` places in `/sdk` with three consumers, and it
  would move this from a wave to a wave plus a crosswalk row. **Corrected by step 0c of the audit,
  compiled on 2026-09-15**: it can be threaded. A variant that mints the capability inside the closure
  the invoker already takes compiles with zero errors against `execute_extension.ts:69-72` imported
  unchanged from the old tree, whose `fn` is `(signal: AbortSignal) => Promise<T>`, so the closure at
  `authorizer_registry.ts:147` carries the minted value and the deadline's `AbortSignal` while the
  published signature stays where it is. The crosswalk row this bullet feared is therefore not forced
  by the machinery; it is forced by decision, and only if `12-contracts.md` section 8 decision 5 is
  taken as one object, in which case PLT-01 rides CTR-05's signature change and the two land together.
  One more correction from the same compile: the invoker is exported at `services/index.ts:78`, which
  is the `./services` subpath and not `/sdk`, and `03-abi.md` names `executeExtension` under no
  subpath, so the placement in the sentence above reads `/services`.
- **Nothing here addresses native addons**, which `plugin_doctor` already names as a sandbox risk and
  which no capability object contains. A plugin that loads a native addon is outside every mechanism
  in this document, and the honest containment for that is a process boundary, which sol does not
  provide.

## 7. Open decisions owned by the user

1. **Does sol keep `TRUSTED_SATELLITES` as an operator allowlist at all?** Under PLT-01, trust decides
   what the minted object exposes rather than whether a predicate is true, so the allowlist still has
   a job. Recommended: keep it, unchanged, since `plugin_env.ts` is the best-built module on this
   surface and the change is what reads it.
2. **Is a first-party satellite trusted implicitly?** Today it is not: `TRUSTED_SATELLITES` defaults
   to empty, so our own satellites are untrusted unless the operator says otherwise, and nothing
   breaks because the predicate is inert. Under PLT-01 that default becomes real and every first-party
   satellite would run read-only. Recommended: first-party packages carry a signed manifest field
   that grants trust by default, with the operator able to revoke. This is the decision most likely
   to be discovered late and painfully, because it does nothing today and changes everything on the
   day PLT-01 lands.
3. **Does the read-only firewall stay a PostgreSQL-enforced connection, or become a capability that
   simply exposes no write methods?** Recommended: both. The type prevents the call, the connection
   prevents the write, and the second one is the layer that survives a mistake in the first.
4. **Is the plugin's identity required or optional on the invoker's options?** Surfaced by step 0c of
   the audit, compiled on 2026-09-15, and **taken on 2026-09-15** by the orchestrator on the lane's
   recommendation, under the user's delegation of this pass's decisions and reversible: optional.
   Absence mints the untrusted capability object, which is PLT-01's fail posture, so no invocation
   runs unminted. Compiled either way against CTR-05's `RunExtension`: with the identity optional a
   field of that type accepts sol's PLT-01 invoker, so PLT-01 is additive on the invoker's signature
   and CTR-05 can land first with its fill sites breaking once; with the identity required the same
   field refuses it (TS2322, `plugin` missing in the options type), a second break at every fill site.
   The registry change is required under either answer: `define_plugin.ts:207` registers an
   authorizer with no plugin name while `:221` registers a capability with one, and once the
   `AsyncLocalStorage` store at `plugin_execution_scope.ts:27-32` is gone the name has to arrive at
   registration for the closure at `authorizer_registry.ts:147` to know whom it mints for. Recorded as
   an option not taken: a verdict brand, an `AuthorizerDecision` that only `caps.allow()` and
   `caps.deny()` can mint, which is the one spelling that forces the author to receive the object
   (compiled, and its mutant goes red) and which is a further break on `/plugin`, where
   `sdk/plugin.ts:83-87` re-exports `TenantAuthorizer`, with an `AUTHORIZER_CONTRACT_VERSION` bump. Not
   taken because an author who ignores `caps` holds an object that can do nothing, so the untrusted
   posture already holds without it. The cost recorded with the decision: a host seam such as the
   audit fan-out at `audit_log_service.ts:87` then runs under the untrusted object and is
   indistinguishable from an anonymous plugin, and the doctor line PLT-03 owns should report every
   invocation that ran unnamed.
