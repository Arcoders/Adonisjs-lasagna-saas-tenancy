# 11 Config and boot: 35 fields, one frozen store, and what boot is allowed to assume

Sol's configuration is the contract between a host and the kernel. This document settles what it
admits, what boot derives rather than accepts, and the ordering the provider lifecycle guarantees.

## 1. What already ships

- **A module-level frozen store.** `setConfig` resolves defaults and `deepFreeze`s the result;
  `getConfig` throws when the provider has not booted. That throw is a real control: a service
  reading config before boot fails loudly instead of reading `undefined`.
- **35 top-level fields.** **Observed** by parsing `MultitenancyConfig`: `backofficeSchemaName`,
  `backofficeConnectionName`, `centralSchemaName`, `centralConnectionName`,
  `tenantConnectionNamePrefix`, `tenantSchemaPrefix`, `resolverStrategy`, `resolverChain`,
  `resolvers`, `resolver`, `authorizeTenantAccess`, `acknowledgeNoMembershipGate`, `tenantHeaderKey`,
  `baseDomain`, `requestData`, `isolation`, `routing`, `impersonation`, `maintenance`,
  `schemaCacheTtl`, `ignorePaths`, `maintenanceSchedule`, `circuitBreaker`, `resilience`, `queue`,
  `cache`, `onboarding`, `hooks`, `plugins`, `softDelete`, `compliance`, `plans`,
  `tenantReadReplicas`, `health`, `doctor`.
- **`assertConfigBounds`** routes every violation through one function that emits
  `guard.config_bounds` before throwing, which is discipline rule 5 already in place.
- **`guard.resolution_safety`** raises configuration risks at boot and throws with every risk
  collected, rather than the first one.
- **`SatelliteConfigRegistry`** with `declare module`, so a satellite types its own config block
  without widening sol's type.
- **The provider's three phases** are separated and each does one thing: `register` binds singletons,
  `boot` calls `setConfig` and wires connections and adapters, `start` installs the request macro.
- **`acknowledgeNoMembershipGate`** is discipline rule 7 already in place: a relaxed fail-closed
  default with a paired acknowledgement flag.

## 2. The gap

**One: three of the 35 fields belong to satellites that are leaving.** `impersonation`, `compliance`
and `plans` become satellite config blocks. `plans` is the sharp one: Conto's design already names it
as "a **hard field** of `MultitenancyConfig` that moves to `SatelliteConfigRegistry`", and it is the
config half of the quota engine's extraction.

**Two: nothing derives what can be derived.** `resolverStrategy`, `resolverChain`, `resolvers` and
`resolver` are four fields expressing one thing, kept for compatibility with an evolution the package
has already completed: `05-identity.md` records that resolution has one authority now. A host can set
`resolverStrategy` and `resolverChain` both, and which wins is a rule nobody has to state because the
chain builder handles it, which means nobody does.

**Three: the bounds check covers what somebody remembered.** `assertConfigBounds` is one function
with a good shape, called on a set of paths chosen by hand. Nothing derives the set of numeric fields
from the type, so a numeric field added to a nested block acquires no bound unless its author adds a
call. This is `01-diagnosis.md`'s condition four again, on the boot path.

**Four: `getConfig`'s throw is the only ordering guarantee.** The provider's phases are separated and
the contract between them is a convention: `register` must not read config, `boot` must not install
macros. A future singleton that reads config in `register` fails at runtime, in an application, not
in CI.

## 3. The invariants

**CFG-01. Every numeric config field has a declared bound, and the set is derived.**

*Statement.* Numeric fields are declared through a helper that carries the default and the maximum,
and the bounds assertion is generated from the declarations rather than written per path.

*Altitude.* Replaces the hand-chosen call list, and it replaces the next author's decision to add a
call, which is the decision that will be skipped.

*Mechanism.* A `bounded(default, max)` declaration read at boot, plus a scan asserting no bare
`number` appears in a config interface. Discipline rule 3 made mechanical.

*Why the pattern becomes inexpressible.* A numeric field without a bound fails the scan, so a
misconfigured `windowSeconds` of zero cannot reach Redis as `EXPIRE key 0`, which is the failure the
rate-limit middleware already guards by hand.

*Fail posture.* CI failure for a missing declaration, boot failure for a violated bound, with
`guard.config_bounds` emitted first.

*Mutant.* Add a numeric field with no bound: the scan goes red. Set a bounded field out of range:
boot throws with the guard event.

*Additive or breaking.* Additive to the config shape, breaking for the internal declarations.

**CFG-02. Configuration that expresses one thing has one field.**

*Statement.* `resolverStrategy`, `resolverChain`, `resolvers` and `resolver` collapse into one
`resolution` field whose value is the ordered chain. A single strategy is a chain of one.

*Altitude.* Replaces four fields and the unwritten precedence rule between them.

*Mechanism.* One field, and the old names are removed rather than deprecated, since sol is `0.0.0`
and `04-crosswalk.md`'s XWK-02 gives them a dated deprecation in core for the migration.

*Why the pattern becomes inexpressible.* Two fields cannot disagree when there is one field.

*Fail posture.* Boot failure on an unknown resolver name, listing the known ones.

*Mutant.* Configure the old field name: it is not in the type.

*Additive or breaking.* Breaking, and it touches every application's config file. The demo
applications and the fixture app are the migration.

**CFG-03. A satellite's config block cannot be a field of sol's type.**

*Statement.* `impersonation`, `compliance` and `plans` leave `MultitenancyConfig` for
`SatelliteConfigRegistry`. A scan asserts no field of sol's config type names a package sol does not
contain.

*Altitude.* Replaces the case-by-case decision that produced three satellite blocks inside the
kernel's type.

*Mechanism.* The scan, keyed on `sol.membership.json` from `02-boundary.md`'s BND-01, so the config
boundary and the module boundary are derived from one source.

*Why the pattern becomes inexpressible.* Adding a satellite's config to sol's type fails CI, because
the satellite is not a sol module.

*Fail posture.* CI failure.

*Mutant.* Add a `webhooks` block to sol's config type.

*Additive or breaking.* Breaking for hosts configuring those three blocks, which is a documented
migration in each satellite's own page.

**CFG-04. The provider phases have a checked contract.**

*Statement.* What each phase may do is asserted, not conventional. `register` may not call
`getConfig`. `boot` may not install request macros. `start` may not bind singletons.

*Altitude.* Replaces a convention documented in a docblock, which discipline rule 10 says is not a
control.

*Mechanism.* A source scan over the provider's three methods, checking the forbidden call per phase.
`check-provider-lifecycle.mjs` already exists and this extends its subject.

*Why this is honestly weak.* A scan sees direct calls and not calls through a helper. It catches the
shape and it is not a proof. Stated per `00-foundation.md`'s rule.

*Fail posture.* CI failure.

*Mutant.* Call `getConfig()` from `register`.

*Additive or breaking.* Additive.

## 4. Fix order

CFG-03 before wave 10, since the three blocks move with their satellites.

CFG-02 early, because every later document's acceptance criteria involve configuring something, and doing
that against four fields that are about to become one means writing every fixture twice.

CFG-01 before the numeric fields of the surfaces that land later, which is most of them.

CFG-04 any time.

## 5. Acceptance

- Red first: a spec configuring both `resolverStrategy` and a conflicting `resolverChain`, asserting
  no error. It passes today.
- Every numeric field in sol's config reaches `assertConfigBounds` through the derived set, asserted
  by the scan with `--self-test`.
- Sol's config type has 32 top-level fields or fewer, none naming a satellite.
- `getConfig()` in `register` fails CI.
- The fixture app and both demo applications boot on the new config shape.

## 6. The honesty bound

- **The 35 fields are observed** by parsing the interface. The classification of three as satellite
  blocks follows `02-boundary.md`.
- **The claim that `assertConfigBounds`'s call set is hand-chosen is read**, not measured. The
  function emits and throws in one place, which is good; how its callers were chosen was not traced.
- **CFG-02 assumes the four resolution fields are genuinely redundant.** `05-identity.md` observed that
  the chain is the single authority, and whether all four fields remain reachable was not tested.
  This is the claim to check before the wave.
- **CFG-04's scan is weak** and section 3 says so.
- Nothing here was verified by planting a mutant.

## 7. Open decisions owned by the user

1. **Does `MultitenancyConfig` keep its name in sol?** Recommended: `SolConfig`, per
   `00-foundation.md`'s fifth construct, so a host's config file fails to typecheck rather than
   silently accepting a shape that moved. It is imported at 10 sites.
2. **Do the removed resolution fields get a boot-time error naming the replacement?** Sol is `0.0.0`
   so nothing is owed. Recommended: yes anyway, as an excess-property check with a message, because
   the migration is a config file a person edits by hand and a good error is cheaper than a
   documentation page.
3. **Is `plans` the quotas satellite's config, or does the metering contract own a slice of it?**
   Recommended: entirely the satellite's. The contract in `14-metering.md` describes a rail, not a
   pricing model, and putting plan definitions in sol would reintroduce exactly what
   `02-boundary.md` removed.
