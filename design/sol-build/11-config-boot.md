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
  `guard.config_bounds` before throwing, which is discipline rule 5 already in place. **Corrected by
  the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 30): "every violation" is the choke's own
  comment, and its own file contradicts it. **Observed** in `providers/assert_config_bounds.ts` of the
  package sol replaces: the choke is the `fail` closure at `:34`, emitting at `:36` and throwing at
  `:37`; the resolution-safety refusal at `:121` throws directly, 84 lines below, without passing
  through `fail`, and carries its own inline emit of a different event, `guard.resolution_safety`, at
  `:118`. That is F65, a chokepoint whose universality is a comment. Sol keeps the choke and widens
  its contract so that both refusals pass through it, with the event as a parameter, and states the
  choke's scope as the one module it covers rather than as "every violation". The forcing half is one
  rule in `check-isthmus.mjs`, which already opens every module a registry row names as `guardFile`
  to find its `emitIsthmusEvent(` call: the added rule asserts that every `throw` statement in such a
  module sits inside the one function that also contains the emit, so a second throw site is a second
  emit or a red gate. Planted as F65's own shape, a bare `throw` beside the choke, it goes red. A scan
  of that kind sees the shape and is not a proof, which CFG-04 already says of its own scan, and it
  applies here in the same words.
- **`guard.resolution_safety`** raises configuration risks at boot and throws with every risk
  collected, rather than the first one.
- **`SatelliteConfigRegistry`** with `declare module`, so a satellite types its own config block
  without widening sol's type.
- **The provider's three phases** are separated and each does one thing: `register` binds singletons,
  `boot` calls `setConfig` and wires connections and adapters, `start` installs the request macro.
- **`acknowledgeNoMembershipGate`** is discipline rule 7 already in place: a relaxed fail-closed
  default with a paired acknowledgement flag. **Corrected by the audit of 2026-09-14**
  (`AUDIT-2026-09-14.md`, finding 3), and the correction itself narrowed on verification. The flag
  is attached to a refusal in production and to a warning in development and test. **Observed**,
  `providers/assert_config_bounds.ts:114-121`: outside a recognised dev or test environment, boot
  emits `guard.resolution_safety` and throws with every finding, which is what the
  `guard.resolution_safety` bullet above records. **Observed**,
  `providers/installers/foundation_wiring.ts:75` and `providers/installers/resolution_wiring.ts:55-59`:
  when `app.inDev || app.inTest`, the same configuration, a client-trust resolver with neither
  `authorizeTenantAccess` nor the flag, is logged through `logger.warn` and served. **Observed**,
  `services/doctor/checks/membership_gate_check.ts:18-25` with `services/membership_gate.ts:47`: the
  doctor check reports the unacknowledged risk and says nothing once the flag is set, so the "doctor
  check" half of rule 7 reports the forgotten posture and not the chosen one. In the environments
  where the suite runs, the deliberate posture and the forgotten one therefore produce the same
  running system, which is what the flag existed to prevent. CFG-05 below attaches the flag to the
  refusal in every environment, and `16-health-doctor.md` owns the doctor's listing of every
  acknowledgement flag set.
  **Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): sol carries a second
  flag of the same shape, `acknowledgeNoBackofficeBackstop`, which does not ship today and is named
  here because this bullet is where a reader looks for rule 7's flags. It is the only way a host on
  a built-in PostgreSQL driver, `schema-pg`, `database-pg` or `rowscope-pg`, runs without the
  backoffice plane's row-level-security backstop,
  which `06-isolation.md`'s ISO-09 now installs by default: a host whose applied-migration ledger lacks
  the backstop's migration and whose configuration lacks the flag refuses to boot naming both. The flag
  is named once, in ISO-09's `PLANE_ROW_SCOPE` entry, and the config type carries it as a key beginning
  `acknowledge`, which is the shape `16-health-doctor.md`'s HLT-04 derives the doctor's list of set
  flags from, so a third flag cannot be added to the type without reaching the doctor.
  **Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`): sol's
  configuration gains one top-level block, `platform`, carrying the two host hooks `08-scope.md`'s
  SCP-05 reads, `resolveOperator(ctx)`, called with the context sol's middleware dispatched, and
  `authorize({ principal, grants, reason })`, and the `DEFAULT_PLATFORM_SESSION_HORIZON_MS` override
  bounded by its `MAX_*` pair. Both hooks are optional in the type and neither has a flag: without them
  an operator session is refused, which is the only posture there is, and a system session needs
  neither. Discipline rule 4 applies to both, a boot-time check that a present hook is a function and a
  request-time consumer that fails closed. The block is the kernel's to own, like
  `authorizeTenantAccess`, because the session passes the correctness floor in `02-boundary.md`'s
  membership table; it is not a satellite block, so CFG-03's scan does not refuse it. The field count
  in section 5's acceptance line stays within its bound of 32: the three satellite blocks and three of
  the four resolution fields leave 29, `platform` makes 30, and the two new acknowledgement flags,
  `acknowledgeNoBackofficeBackstop` and `13-audit-worm.md`'s `acknowledgeUnscopedAuditAppends`, make
  32, which is why `06-isolation.md`'s ISO-15 names the first of them rather than adding a third, and
  why `16-health-doctor.md`'s `acknowledgeNoReadinessChecks`, if its decision lands, needs a field to
  leave first. `isolation.provisionConnectionName`, which the old tree already carries inside
  `isolation` for vector provisioning (`services/isolation/vector_provisioning.ts:114-116`), becomes the
  connection sol's own migrations run on, and ISO-15 reads the owners it produced rather than trusting
  the name; it adds no top-level field. **Extended 2026-09-17 by the review's third panel**: that
  connection is registered only when the application environment is `console`, so a web or worker process
  never holds owner credentials, and ISO-15 refuses a serving boot in which it is configured; the old
  tree instead exports the name and opens it from in-app code (`services/index.ts:118`,
  `services/isolation/vector_provisioning.ts:154`), which is the posture ISO-15 refuses (panel 3,
  advocate-5).
  **Extended 2026-09-18 by the decision-10 panel** (`DECISION-2026-09-18-mint-and-read.md`), and the
  extension is that **the configuration gains nothing, at either level**, which is worth a bullet
  because the pass first thought otherwise. `06-isolation.md`'s ISO-13 admits a read across tenants
  only on a connection whose `session_user` the host designated, and the designated set is a relation
  the provisioning connection writes, not a field. A `platform.connectionName` was written that morning
  and withdrawn by the same pass's closing round: `08-scope.md`'s SCP-04 admits a platform brand only
  when the client's connection name is the backoffice connection's, so the field made the posture it
  existed for unreachable, and a serving process holding the connection it named reached the fleet
  anyway. No flag is added either, because ISO-13's migration seeds the set and refuses no boot. The
  pass considered widening `16-health-doctor.md`'s HLT-04 derivation to every block of the
  configuration type so that a flag could live under `platform`, and declined it: no flag lands, and a
  mechanism built for a case with no instance is the hardwiring `00-foundation.md` forbids.
  **Extended 2026-09-17 by the hardening pass** (`HARDENING-2026-09-17-review-debt.md`): the `isolation`
  block gains two members and the top level gains none. `isolation.runtimeRolePermitted` is the recorded
  set ISO-15's layer two compares against, each entry a role name, a definer function identity or a
  catalog grant with a required reason string, and `isolation.acknowledgeUnadjudicatedEngineVersion` is
  ISO-16's flag, which is not the shared plane's decline flag because a host upgrading PostgreSQL has not
  declined its backstop. Two things about the bound follow, and the second is a correction of this
  bullet's own reasoning. A flag inside `isolation` reaches
  `16-health-doctor.md`'s HLT-04 only because that invariant's derivation was widened the same day to
  every `acknowledge` key of the configuration type **and of its `isolation` block**, so the flag lives
  beside its subject without leaving the report; a flag that lived beside its subject and outside the
  report would be worse than a thirty-third field. And the sentence above, that the count "is why
  `06-isolation.md`'s ISO-15 names the first of them rather than adding a third", was a reason this
  bundle then used to decline an audit-integrity posture in `06-isolation.md`'s decision 13. The bound is
  a ratchet against configuration sprawl, stated in section 5's acceptance line with no invariant, no
  generator and no gate behind it, and it is worth keeping for what it is. It is not an argument about
  whether a guarantee exists, and decision 13 is re-answered on 2026-09-17 in a form that costs no field
  at all.
  **Extended the same day by that pass's closing round**, which added two more `isolation` members and
  still no top-level field. `isolation.acknowledgeServingRoleOwnsAuditChain` is the audit chain's own
  decline flag, separate from the shared plane's, for a host whose serving role owns
  `13-audit-worm.md`'s `IMMUTABLE_TABLES` or `08-scope.md`'s ledger and cannot arrange the bootstrap
  that splits them; `06-isolation.md`'s section 7 decision 13 carries why it exists after the same pass
  first removed it, and its doctor line reads that the audit trail has `no guard`.
  `isolation.acknowledgeUnhardenedAuditTriggers` is WRM-05's, for a host whose chain-table triggers
  predate the shape that invariant now requires and which has not yet run `sol:audit:harden`. Both live
  in the `isolation` block rather than at the top level for the reason this bullet gives above, and both
  reach `16-health-doctor.md`'s HLT-04 because that invariant's derivation was widened to the block in
  the same pass. That is four `acknowledge` keys the design names, two at the top level and two inside
  `isolation`, and the honest reading of the bound is that it counts fields and says nothing about how
  many postures a host may decline.
  **Extended 2026-09-18 by the referential-integrity pass**
  (`DECISION-2026-09-18-referential-integrity.md`): `06-isolation.md`'s ISO-17 adds nothing at either
  level, and the interesting part is what it declined to add. The `isolation` block gains one member and the top
  level gains none: `isolation.acknowledgeUnkeyedTenantReferences`, ISO-17's decline flag, added by that
  record's own closing round after it measured the refusal to be a deadlock without one, since AdonisJS
  boots the application before it runs a migration and the refusal would fire inside the command that
  repairs it. It is a posture and not a list, which is the distinction the same round enforced twice:
  the pass first wrote an
  `isolation.tenantKeyExceptions`, one entry per relation and constraint with a reason, of the
  shape `isolation.runtimeRolePermitted` has, and its own panel withdrew it: that list is testable
  because sol derives the verdict for an entry's subject, and for a key there is no second derivation
  sol can run, so the reason string would be the whole control. It is the second construct in two days
  this bundle has written and withdrawn for the same class of reason, after the `platform.connectionName`
  of 2026-09-18, and both are recorded here rather than deleted, because a bullet that lists only what
  the block contains teaches nobody what it refuses.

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

**CFG-05. A client-trust resolver without a membership hook and without the acknowledgement flag does
not boot.**

*Statement.* When the resolver chain contains at least one resolver whose declared `trust` is
`'client'` and the configuration carries neither an `authorizeTenantAccess` function nor
`acknowledgeNoMembershipGate: true`, boot refuses, in every environment, with one message naming both
the hook and the flag. A chain whose every resolver declares `trust: 'host'` does not trigger the
refusal: the tenant is not client-controlled there, and a spoofed host is the host allowlist's
problem rather than the membership gate's. The flag keeps its job, which is to choose the weaker
posture visibly; `16-health-doctor.md` owns the doctor's listing of every acknowledgement flag set,
so the chosen posture is reported and not only the forgotten one. Decided 2026-09-15 under the audit
roadmap's step 0b, by the orchestrator under the user's delegation, taking finding 3's recommendation
as section R of the audit narrowed it, and reversible; the alternative kept visible is the
environment branch the Altitude names.

*Altitude.* Replaces the environment branch of the old core, where the same configuration threw
outside dev and test and warned inside them (**Observed**, `providers/assert_config_bounds.ts:114-121`
and `providers/installers/resolution_wiring.ts:55-59` of the old tree), so a test suite and a
developer's machine never met the refusal a production boot would meet. Per call site, it replaces the
reviewer who is expected to notice that a host added a header resolver and no hook.

*Mechanism.* A boot-phase assertion that reads the resolver chain's declared `trust` values and the
two config fields, and routes its refusal through the one failure function of discipline rule 5 after
emitting `guard.resolution_safety`. This is a derivation from a declaration, `00-foundation.md`'s
boot-time derivation construct: the assertion never inspects a resolver's name or its prose, only the
`trust` member each resolver carries, which `05-identity.md` section 1 records as `'client'` for
header, path and request-data and `'host'` for subdomain and domain-or-subdomain. `trust` is a
required member of sol's resolver contract, so a host-supplied resolver that omits it does not compile
rather than being classified by a fallback; the old core classified an undeclared trust as `'client'`
(read, `services/membership_gate.ts:11-13`), which was the right posture for an optional field and is
unnecessary once the field is required. There is no environment read on this path, and that absence
is the whole of the change. **Corrected 2026-09-15, by the panel over the audit's step 0b**: two things
above were wrong. Calling the assertion a derivation named the wrong construct, since nothing is
computed from anything; the constructs at work are the optionality construct on `trust` and the
rule-5 choke the refusal goes through. And `trust === 'client'` as the whole test folds an absent
`trust` into the host posture at runtime, which the compiler never sees for a resolver written in
JavaScript or registered through a cast, the absence-as-value fold this bundle is named after. The
assertion therefore reads each resolver through `trustOf(resolver)`, total over `'client'`, `'host'`
and `undefined`, and `undefined` refuses naming the resolver's id, the same shape as ISO-01's
`planeOf`; the anchor below names that function rather than the literal compare.

*Why the pattern becomes inexpressible.* A running process with a client-trust resolver, no hook and
no flag has no boot sequence that produces it: the assertion runs in `boot`, before `start` installs
the request macro, and the only two edits that get past it are wiring the hook or setting the flag,
both of which are the deliberate posture. The forgotten posture is a boot failure with a message, not a
line in a log nobody reads.

*Fail posture.* Boot failure. The message names `authorizeTenantAccess` and
`acknowledgeNoMembershipGate` and says which resolver declared `trust: 'client'` or, since 2026-09-15,
which resolver declared no `trust` at all.

*Mutant.* Configure a header resolver with no hook and no flag under the test environment: the boot
refuses, and the message contains both names. Set the flag: the boot succeeds and the doctor reports
the posture. Wire the hook and leave the flag unset: the boot succeeds with no diagnostic. Null mutant:
configure only a subdomain resolver with no hook and no flag, and the boot succeeds. Then reintroduce
an `inDevOrTest` branch around the assertion: the first case goes green in the test environment, which
is the red the corpus asserts, and it is the mutant the old core passes today. Fifth case, added
2026-09-15: register a resolver from a JavaScript fixture object that carries no `trust`, with no hook
and no flag; the boot refuses naming that resolver, and with the `undefined` arm of `trustOf` removed
it boots silently, which is the red this case asserts.

*Guard.* `membership_gate_refusal.spec.ts` for the five cases above, and the corpus entry for the
reintroduced environment branch.

*Anchors.*
- `choke` `packages/sol/src/boot/assert_membership_gate.ts` must contain `trustOf(`
- `optionality` `packages/sol/src/identity/resolver_contract.ts` must contain `readonly trust: ResolverTrust`
- `spec` `packages/sol/tests/@guarantees/behavior/unit/membership_gate_refusal.spec.ts` must contain `acknowledgeNoMembershipGate`
- `mutant` `packages/sol/tests/@architecture/mutants/CFG-05.mjs` must contain `inDevOrTest`

*Additive or breaking.* Breaking for a host that boots today in a dev or test environment with a
client-trust resolver, no hook and no flag: that configuration stops booting until the host wires the
hook or sets the flag, and the message says which. Sol is `0.0.0`, so nothing is owed, and the pinned
spec that documented the old boundary is retitled under `18-testing.md`'s TST-04 with the flag as its
reason.

## 4. Fix order

CFG-03 before wave 10, since the three blocks move with their satellites.

CFG-02 early, because every later document's acceptance criteria involve configuring something, and doing
that against four fields that are about to become one means writing every fixture twice.

CFG-01 before the numeric fields of the surfaces that land later, which is most of them.

CFG-04 any time.

CFG-05 in wave 2, with config and boot, because the pinned spec in `18-testing.md` section 2c cannot be
retitled with the flag as its reason until the configuration it describes refuses to boot without it,
and wave 2's goldens are the specification every later wave diffs against. It is a declared behaviour
change inside a wave otherwise described as pure moves, and it is declared here so it is not carried
across as a move.

## 5. Acceptance

- Red first: a spec configuring both `resolverStrategy` and a conflicting `resolverChain`, asserting
  no error. It passes today.
- Every numeric field in sol's config reaches `assertConfigBounds` through the derived set, asserted
  by the scan with `--self-test`.
- Sol's config type has 32 top-level fields or fewer, none naming a satellite.
- `getConfig()` in `register` fails CI.
- The fixture app and both demo applications boot on the new config shape.
- Boot with a header resolver, no hook and no flag, in the test environment: refuses, and the message
  names `authorizeTenantAccess` and `acknowledgeNoMembershipGate`. With the flag: boots, and the
  doctor reports the posture. With the hook: boots with no diagnostic. With only a subdomain resolver
  and neither: boots. With a JavaScript resolver that declares no `trust`, no hook and no flag:
  refuses naming that resolver (added 2026-09-15).
- The Isthmus emission gate goes red on a bare `throw` planted beside the config-bounds choke in
  `assert_config_bounds.ts`, the rule section 1 states for `F65`, and green once the throw goes through
  the choke; added 2026-09-15 so the rule has an acceptance line and not only a sentence, with
  `09-isthmus.md` section 1 naming the gate that carries it and `20-execution.md`'s wave 2 the wave.

## 6. The honesty bound

- **The 35 fields are observed** by parsing the interface. The classification of three as satellite
  blocks follows `02-boundary.md`.
- **The claim that `assertConfigBounds`'s call set is hand-chosen is read**, not measured. The
  function emits and throws in one place, which is good; how its callers were chosen was not traced.
  **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 30): "in one place" was
  itself a reading. The function's own file throws outside that place, at the resolution-safety
  refusal 84 lines below the closure, reaching no emit through the choke, which the section 1 bullet
  now records with its lines and the ledger's row.
- **CFG-02 assumes the four resolution fields are genuinely redundant.** `05-identity.md` observed that
  the chain is the single authority, and whether all four fields remain reachable was not tested.
  This is the claim to check before the wave.
- **CFG-04's scan is weak** and section 3 says so.
- **CFG-05's environment branch is observed**, at `assert_config_bounds.ts:114-121` and
  `resolution_wiring.ts:55-59` of the old tree. That the suite runs with `app.inTest` true, and so
  meets the warning rather than the refusal, is read from `foundation_wiring.ts:75` and the existence
  of the pinned spec, and was not traced through the test runner.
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
