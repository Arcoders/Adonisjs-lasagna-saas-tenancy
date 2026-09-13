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
- **`executeExtension`** with a deadline and an abort signal, which is how every plugin callback is
  actually invoked.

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
to call, because there is no other way to reach a connection.

*Why the pattern becomes inexpressible.* "Forgot to enter the scope" has no failure mode, because
there is no scope to enter. The invocation site cannot invoke without minting, since the callback's
signature requires the object. This is `00-foundation.md`'s third and fifth constructs together: a
brand with a private constructor, plus a rename so the old signature fails to resolve.

*Fail posture.* Fail-closed by construction rather than by docblock. Absence of a capability is
absence of the ability, not a predicate defaulting to trust.

*Mutant.* Invoke a plugin callback without minting: the call does not typecheck. Construct a
capability object literal: type error on the brand. Null mutant: mint and invoke, which compiles.

*Guard.* The compiler, plus a source scan that the minting function is called from exactly the set of
invocation sites derived from the builder surface, so a new callback type added to `definePlugin`
without a minting site fails CI.

*Additive or breaking.* Breaking for every plugin callback signature. Ten first-party packages, all
in this repo, none published.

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
  would move this from a wave to a wave plus a crosswalk row.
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
