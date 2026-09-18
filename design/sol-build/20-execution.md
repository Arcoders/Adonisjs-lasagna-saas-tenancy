# 20 Execution: building sol beside core, and deleting core

Read this before writing code. It carries the waves, the orderings that cannot be reversed, the rule
that keeps two kernels from ever running in one process, and the condition under which
`packages/core` is deleted.

## 1. The shape of the build

Sol is a new workspace package, `packages/sol`, published as `@adonisjs-lasagna/sol` at `0.0.0`. Core
stays in the tree, buildable and green, until the last consumer stops importing it.

The user's reason for building fresh rather than repairing was speed, and it buys more than that.
The extraction plan's riskiest wave was wave 5, four batches moving eight features out of core, with
seven Isthmus guards, nine models, fourteen commands and their migrations to relocate, plus a
23-guards-before-equals-23-after counting spec to prove nothing vanished. **Building sol fresh
deletes that wave.** There is no extraction, because the six departing features are simply never put
in. The guard-counting spec still gets written, and it counts across sol plus six satellites rather
than proving a move was lossless.

What building fresh does not delete is the consumer migration, and `04-crosswalk.md` measures it at
157 symbols across 579 sites in thirteen workspaces.

## 2. The rule that matters more than the waves

**Sol and core may never both be loaded in one application.**

Both register a provider that binds container singletons, wires the three base-model connections and
attaches adapters to base classes. Two providers doing that in one process is not a conflict that
throws; it is a race in which the second registration wins for some singletons and the first wins for
others, decided by provider order. The symptoms would be intermittent cross-tenant routing, which is
the single worst failure this platform can have.

*Mechanism.* Sol's provider asserts at `register()` that `@adonisjs-lasagna/saas-tenancy` is not
resolvable, and refuses to boot if it is. Core gets the mirror assertion in the same commit that
creates sol. Both messages name the other package and say to remove it.

*Why this is not paranoia.* During waves 8 through 11 the monorepo contains both, and every demo
application and every satellite migrates one at a time. The window in which a half-migrated app has
both in its dependency tree is weeks long, and the failure is silent.

*Fail posture.* Fail-closed at boot, loudly, with the package name in the message.

*Mutant.* Install both in the fixture app: boot must throw.

## 3. The waves

Each wave is an independent pull request, red first, gated per item by the package's unit suite plus
`npm run gate -- sol` plus `npm run check`, and per wave by `npm run build:all && npm run typecheck`
plus `npm run lint` plus `node scripts/check-docs-code.mjs`.

### Wave 0: the instrument, against core

`03-abi.md`'s ABI-01 and ABI-02, landed on **core**, before `packages/sol` exists.

This is the wave most likely to be skipped and it is the one that must not be. It runs against core
because core is what exists, and because the sixteen missing configs and the 49 committed warnings
are core's, and their first red run is the baseline everything later is diffed against. A gate built
after the surface it measures has no baseline and cannot tell a regression from an inheritance.

Deliverable: `check-api-entry-coverage.mjs` with `--self-test`, the sixteen missing api-extractor
configs, the goldens they produce, and the warning rule. Core's golden set goes from four to twenty.

### Wave 1: the skeleton

`packages/sol` at `0.0.0`, empty of behaviour and complete in machinery. This is the wave that proves
the platform's own onboarding path, which is the extraction plan's argument restated: if creating a
kernel package needs a step nobody wrote down, we find out here rather than in wave 10.

The thirteen boxes from the extraction plan's section 3.3 apply, plus the four places a new workspace
must be registered or CI breaks: a `build:sol` script and its position in the `build:all` chain, the
lockfile via `npm install --package-lock-only --legacy-peer-deps`, `publish.yml`, and
`docs/reference/stability.md`. `scripts/check-lockfile-workspaces.mjs` guards the third of those in
the first CI job.

Sol declares `minMergedCoverage` on day one, measured from its first green run rather than
aspirational, which closes the gap where core is the only published package without one.

### Wave 2: the kernel, moved

Types, the three base models, the isolation drivers, `ConnectionLru`, scope activation, config and
boot, the Isthmus registry, the SDK and the plugin surface. Pure moves with renames, no behaviour
change, following `04-crosswalk.md`'s placement map.

The gate on this wave is unusual and it is the point: **the api-extractor goldens for sol's seventeen
entry points are generated here, and they are the specification.** Every later wave's diff is against
these.

Nothing consumes sol yet. It builds, it typechecks, its suite is core's suite moved, and no
application imports it.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 26). "No behaviour change" above
has three named exceptions, the adapter's ledger rows `00-foundation.md` section 3 now lists against
the three-adapter model, and they are fixed in the move rather than carried, so the seventeen goldens
are generated over an adapter that does not carry them. F31: the connection decision reads the plane
marker, so a model that declares the marker without a `static connection` reaches the right driver.
F32: the request carries one authoritative "no tenant for this request" mark that routing honours,
instead of re-resolving the tenant from the raw request after the middleware decided central mode.
F94: the explicit-client path stops returning before the seal and acquires the audit emission its
sibling `unscoped()` already has; finding 2's brand and connection-name check complete it in wave 3.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 4) **and settled by the
roadmap's step 0c on 2026-09-15.** "The three base models" above move with their decision relocated:
the plane is a required `static plane` on every model, typed over `ISOLATION_PLANES`, set as a value
by the three base classes and by the three mixins `TenantPlane`, `BackofficePlane` and
`CentralPlane`, and forced at the registration choke, `registerModel`'s `PlaneDeclaredModel`
constraint or the discovery list's `satisfies`, because `abstract static` is not a spelling the
compiler has and no base class can force a static on a subclass. **Extended 2026-09-15**: a fourth
mixin, `PerTenantBackofficePlane`, and its base-class twin `TenantBackofficeModel`, per
`06-isolation.md` ISO-01's decision of the same date, set `plane`, `scope` and ISO-02's `declare
static` lines together, so this wave builds four of each and `03-abi.md`'s `/models` row lists them.
The adapter's `planeOf` is total
over the three planes and `undefined` and refuses the fourth. This wave's acceptance therefore gains
four items beside the goldens: a fixture model in the fixture app written
`class Customer extends compose(CustomerSchema, TenantPlane) {}` over a schema class that Lucid
22.4.2's `schema:generate` produced, which routes to the tenant schema; a fixture
`class NoPlane extends OrderSchema {}` whose registration fails with "Property 'plane' is missing in
type 'typeof NoPlane'"; the emit scan over the compiled models directory, whose subject is
`^\s*static (plane|scope)\s*;` beside ISO-02's narrowed statics, empty; and the discovery scan
finding both fixtures. One option is recorded here and not decided: `make:model` in Lucid 22.4.2
scaffolds `extends CustomerSchema` from a framework stub (`stubs/make/model/main.stub`), and
`@adonisjs/core` 7.5.0's `eject` command copies such a stub into the application for customisation,
so sol's configure step could eject and patch it to write
`extends compose(CustomerSchema, TenantPlane)` with a chosen plane, making the omission hard to
write. That is a codemod on a template the application then owns, not a Lucid configuration, because
`schemaGeneration` accepts `enabled`, `outputPath`, `rulesPaths` and `excludeTables` and nothing that
names a base class. The decision is the user's and belongs with `06-isolation.md`'s open decisions.

CFG-05's boot refusal lands here too, per `11-config-boot.md` section 4: a fourth declared behaviour
change beside the three routing fixes above, the client-trust resolver with neither a membership hook
nor `acknowledgeNoMembershipGate` refusing to boot in every environment (`AUDIT-2026-09-14.md`,
finding 3), declared in this wave so that it is not carried across as a move. The same wave lands the
rule `11-config-boot.md` section 1 states for the config-bounds choke, that every `throw` in a module
that emits an Isthmus event sits inside the function that emits (`F65`, `AUDIT-2026-09-14.md` finding
30), as one rule in the emission gate `09-isthmus.md` section 1 names, with its acceptance line in
`11-config-boot.md` section 5; added 2026-09-15, because the rule had a sentence and no owner.

### Wave 3: lifecycle

`07-lifecycle.md`, LIF-01 then LIF-02 and LIF-04 together, then LIF-03. The ordering inside is irreversible and
section 4 of that document argues why.

First wave with a behaviour change. Background work starts refusing suspended tenants.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, findings 2 and 5, roadmap step 3):
this wave also lands `08-scope.md`'s SCP-01 and SCP-04, in that order inside the wave. The
`AsyncLocalStorage` store becomes the branded `ActiveTenantScope` in the same commit as LIF-02, because
the brand is what the store holds and minting it twice is the defect `08-scope.md`'s section 4 warns
about. SCP-01's horizon lands with its enforcement point stated and built: the adapter's per-query
routing reads the scope back and compares the horizon there, not at entry. `scope.transaction` lands
with the adapter's explicit-client compare, so the wave's reviewable artefact grows a second half: a
transaction client that cannot cross scopes, beside the job that refuses a suspended tenant.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 26 and section K). The pool's
five ledger rows land in this wave as items, since `ConnectionLru` moved in wave 2 carrying them.
F85: the in-flight check becomes a tri-state, so "could not read the pool" is not "idle". F86: the
primary path consults the same pending-release check the clone path already does. F87: `connect()`
registers a lease the LRU honours, or `markUsed` becomes part of the satellite contract at the
raw-SQL seams, and the choice is written down. F88 and F89: the hard ceiling becomes one budget every
pool in the process shares, replica pool included, and eviction reclaims against whichever threshold
is binding. The ceiling itself stops being a configured number: it is derived at boot from the
server's reported `max_connections`, the configured node count and a reserved headroom, and a
configuration that cannot fit is refused, which is the derivation `11-config-boot.md` already asks
for on every other bound and the one number that decides whether schema-per-tenant scales. BGD-03's
fan-out cap in wave 9 reads the derived number rather than the configured one.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The wave also
lands `08-scope.md`'s SCP-05, after LIF-02, SCP-01 and SCP-04: `tenancy.runAsPlatform`, the session and
request brands, the grant registry, the two host hooks of the `platform` configuration block, sol's
central-plane migration for the session ledger, its closures and the open, close and is-open functions,
run on
the provisioning connection so the ledger is born owned by the role `06-isolation.md`'s ISO-15 checks a
wave later, a wave-3 `pg_has_role` read that the provisioning role is not a role the application serves
requests or jobs with and that no serving role is a member of it, so the ledger is born under a
non-serving owner and the eleventh ordering holds without the wave-4 owner read (panel 3, advocate-6), the
revoke command, `13-audit-worm.md`'s `PLATFORM_AUDIT_OUTCOMES` and its payload record
for the rows the session writes unchained until wave 8, `enterTenant` minting the scope with LIF-02's new
actor member and the adapter's per-statement session check, the request-path widening of
`seal.tenant_context`, `tenant_exec` entering through a ledgered system session, and
`check-platform-sessions.mjs` with its ledger. Corrected the same day after the review's second panel,
which found the first version of this paragraph landing the platform mints' admission and ISO-15's owner
read here, on machinery that lands in wave 4. The validated
report placed its `PlatformScope` in wave 2 in its section 3.5 and in wave 3 in its section 1.9, and
the review settled on wave 3, because the session's actor is a member of the brand this wave
introduces and a wave-2 golden would have frozen a session with nothing to attach to. The wave's
reviewable artefact grows a third half: an operator session refused for want of an authorizer, beside
the job that refuses a suspended tenant and the transaction that cannot cross scopes.

### Wave 4: the shared-plane boundary

`06-isolation.md`, ISO-01 then ISO-02 then ISO-03. Touches 117 call sites across seven packages, which is why it
lands before the consumer migration rather than during it: doing both to the same file in two
different waves means reading it twice and merging twice.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1 and roadmap step 4). The wave
also lands ISO-09's default install and ISO-12: sol's configure step puts the backoffice plane's
row-level-security migration into the plan of every host on a built-in PostgreSQL driver, `schema-pg`,
`database-pg` and `rowscope-pg`, without being asked,
a host that neither applied it nor set `acknowledgeNoBackofficeBackstop` refuses to boot naming both,
and `backoffice.table(trx, name)` becomes the one raw spelling for a shared-plane relation with the
relation hook covering `preload`. The choke was first planned as `backoffice.table(scope, name)`;
reconciled with `08-scope.md`'s SCP-04 on 2026-09-15, it takes the `ScopedTransaction` that
`scope.transaction(fn)` mints, which exposes its scope as `trx.scope`, so a raw read outside a
scope-minted transaction has no spelling at compile time. The raw-builder and preload specs
`18-testing.md` section 6 names are this wave's acceptance beside `06-isolation.md` section 5. The
default fails boots that pass today for a host with a declared per-tenant relation and no policy, which
is the point, and it lands here rather than later because wave 10's satellites write their first
backoffice migration against whatever posture this wave leaves.

**Added 2026-09-18 by the decision-10 panel** (`DECISION-2026-09-18-mint-and-read.md`). ISO-13's
central-plane migration, named below, also creates `sol_platform_designated_roles` and **seeds it, in
that same migration, with the role the configuration names for the application**, which section 4's
ordering 13 requires and which is the whole of the upgrade path: shipped empty the relation refuses
every cross-tenant read on every host with no flag to set, and seeded it reproduces the posture of the
boot before it. The relation is owned by the owner ISO-15 requires and granted to the provisioning
connection alone, so neither the runtime role nor a designated role can read it, widen it or empty it.

**Added 2026-09-18 by the referential-integrity pass** (`DECISION-2026-09-18-referential-integrity.md`).
The wave also lands ISO-17, whose boot read runs on the connection the application serves with and
needs no migration of sol's own: what it needs is to run before a satellite writes its first per-tenant
reference, which section 4's ordering 14 carries. It lands beside ISO-15 rather than after it because
both read the same catalog on the same connection at the same boot phase, and because ISO-15's own
subject grows in this pass by the definer functions a relation carries rather than declares, which is
one more column of a read it already issues. On a host whose per-tenant relations are all `unattributed`
or `shared-default` this wave lands ISO-17 with nothing to refuse, which is its verdict rather than a
surprise.
No configuration field lands with it in wave 3 or anywhere: the field this pass
first wrote was withdrawn by its own closing round, because SCP-04 refuses a platform brand whose client
is not on the backoffice connection. The renderer that grants the shared plane to the runtime role
grants it to every designated role in the same pass, since a designated role without the plane fails
with the same `42501` the clause raises.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The default
backstop lands with its one door, in the same change: `06-isolation.md`'s ISO-13, the platform read and
unattributed write policies rendered per relation from each model's `platformRead` and `tenantNull`
declarations, with a `FOR SELECT` tenant policy on the two chain tables, leaf policies on every partition
with grants on the parent only, ISO-13's own central-plane migration creating the check functions, the
two platform transaction mints at read committed with their brands and SCP-04's extension admitting them,
`acrossTenants` taking the platform read transaction under ISO-03's extension with the marker retired,
the second overload of `backoffice.table` looking names up in ISO-01's registry, the four new subjects of
`check-rls-scope-choke.mjs`, and `guard.rls_guc_name` comparing each relation's policies, its leaves and
the plane functions with the renderer's output. ISO-14 lands with ISO-01's extension, before the renderer
that is a `Record` over its meanings, and ISO-15's owner read lands with its flag and
`backstop_owner.spec.ts`, reading every serving connection. The review measured why the door cannot wait:
under the default policy alone, every read that carries no single tenant's claim returns zero rows, so a
host with one sweep would decline the backstop on its first boot
(`_evidence/review-2026-09-16/engine/RESULT.txt`, section O). The same change lands the engine half of
`13-audit-worm.md`'s WRM-11, with `IMMUTABLE_TABLES` moved ahead of WRM-05's reader: the runtime role's
write privileges on the two chain tables revoked explicitly, their append functions, the ledger writer's
definer tail read and chained append, since that writer already chains, their role-scoped insert policies,
the owner-scoped `FOR SELECT` policy the definer tail read needs so `FORCE` does not blind it (panel 3,
advocate-1), and the
boot check on privileges, because the default policy otherwise refuses every audit row written outside
its own tenant's claim from the first boot (section A of the same run). The wave's acceptance gains the
five fault-injection specs `18-testing.md` section 6 places here: `backstop_owner.spec.ts`,
`platform_read_engine.spec.ts`, `nullable_tenant_column.spec.ts`, `audit_append_engine.spec.ts` and
`platform_session_engine.spec.ts`.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 8 and roadmap steps 2 and 4) **and
by the step 0c probe of 2026-09-15.** Two more items are this wave's acceptance beside `06-isolation.md`
section 5. The emit fixture: the class that marks a per-tenant backoffice model is compiled under sol's
exact `compilerOptions`, and the emitted JavaScript for it and for a model extending it carries none of
ISO-02's eighteen narrowed names as an own static, which `check-emitted-statics.mjs` asserts over the
wave's build output and which its `--self-test` shows going red on the `declare`-less twin; the reason
is ISO-02's emit mutant, **Observed** in step 0c, where dropping `declare` leaves `tsc` green and makes
every query through the model throw, the sanctioned route included. The derivation spec:
`lucid_static_surface.spec.ts` classifies every own property of the installed `BaseModel` and every key
of `LucidModel` as narrowed, allowlisted with a reason, or a function intrinsic, and is red on a name in
none of the three, so a static a later Lucid adds is a failing spec in this wave's suite rather than a
callable hole. Roadmap step 2 names the same emit fixture for wave 2, where the base classes move; it is
one file, green there trivially until this wave writes the first `declare static` line, which is when
it starts measuring anything.

### Wave 5: the platform

`10-platform.md`, PLT-01 then PLT-02, with PLT-03 as PLT-01's acceptance test. Rewrites the 21 specs that call
`pluginScope.run`, and discipline rule 9 applies to every one of them.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 28). Lifecycle hooks and request
macros route through sol's invoker in this wave, which is what turns `10-platform.md` section 1's
withdrawn sentence about every plugin callback back into a true one. `HookRegistry.run` invokes each
hook through the invoker with a deadline, a signal and the registration label of the plugin that
supplied it, closing F26. A request macro's `spec.resolve` runs through the invoker, and the
in-flight promise is memoised before the `await` rather than the value after it, closing the
bounded-execution half of F81 and, in the same function, its double-execution half. CTR-05's seam
type is then on the path those two families take, which is the reachability its guard field rests on
after the correction. Middleware and capability callbacks, the two other seams the F81 row names as
unbounded, are not routed here and stay named as residue.

### Wave 6: the dependency contracts

`12-contracts.md`. Tracer, cache, queue and breaker behind sol's own interfaces, `dependencies: {}`,
and `luxon` as a required peer with the permanent argument recorded beside the declaration.

Lands after wave 2 because it changes what the goldens contain, and the goldens have to exist first
for that change to be visible. Lands before wave 10 because the six satellites are written against
whatever sol publishes.

The tracer decision from the audit's step 0b (`AUDIT-2026-09-14.md`, finding 10; `12-contracts.md`
CTR-02) applies in this wave: `TenantTracer` publishes on `node:diagnostics_channel` through a closed
`SOL_TRACE_CHANNELS` array, no file in sol imports `@opentelemetry/api`, the golden this wave
regenerates is checked for that identifier's absence, the bare-boot test runs with no OpenTelemetry
package installed at all, and the span-reaches-exporter spec installs the subscriber that bridges the
channels to the exporter, because `@adonisjs/otel` is announced to consume the channels and does not
yet. Section 6's row for this wave already reads "a golden containing no third-party identifier" and
needs no change.

### Wave 7: metering

`14-metering.md`, MTR-01 and MTR-03 together, then MTR-02, then MTR-04. MTR-06 lands **early, in wave 2**, out of order,
because every quota name minted before it is a name that silently means unlimited when misspelled,
and two satellites are about to mint several.

MTR-07 lands with MTR-06, in that same early wave 2 landing and for the same kind of reason, added by the audit
of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 24): `getUsage`'s return type is a member of the `/metering`
golden wave 2 generates, and a golden generated against `Promise<number>` freezes the ledger's one untouched
critical row as sol's specification. Finding 25 of the same audit splits MTR-06 between two owners. What lands
here is sol's half, the union with its `unknown-quota` member. The boot-time derivation of the valid quota names
from the plan definitions, and the scan that checks every name a consumer mints against them, are the quotas
satellite's work item, because `11-config-boot.md`'s CFG-03 leaves sol with no plan definitions to derive from.
That satellite has no design in this repository, so the work item is inherited by wave 10 with the satellite,
and it is named here so it is not lost between the two.

### Wave 8: audit and the chain

`13-audit-worm.md`. The audit floor stays in sol per `02-boundary.md` section 6, so this wave has no
extraction in it, and the `WormVerifyResult` change is breaking for `packages/crypto`, which already
consumes the writer.

The `scope:bypass` rename lands here, under `09-isthmus.md`'s section 7
decision 5 of 2026-09-15: `audit.scope_bypass`'s event becomes `isthmus:audit:scope:bypass`, spelled
as a literal until wave 10 derives it, and the stored `action` follows the event under that document's
decision 6. It lands in this wave rather than in wave 10 because WRM-04 rewrites `recordScopeBypass`
here, and the name it writes should be written once. **Corrected 2026-09-17**
(`HARDENING-2026-09-17-review-debt.md`): this item used to carry a one-release dual emission, a dated
alias entry and the deletion of that entry in the following release, and all three are withdrawn. The
legacy spelling had no dispatch site in the old tree, so there was nothing to carry, and the alias
would have made sol emit the legacy name as a new emission for one release.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`).
`13-audit-worm.md`'s WRM-10 lands inside WRM-02's part of this wave, beside WRM-08's breaking halves and
before WRM-03, since WRM-03 chains a table whose tenant is nullable, with its lock on the old writer's
single-key spelling until EGR-07 lands in wave 9 and `worm_chain_key.spec.ts` beside it; WRM-07's
platform member lands in WRM-07's own step, after WRM-01 and before WRM-03, the outcome array having
landed in wave 3; the audit log's half of WRM-11's writer, its definer tail read and chained append,
lands with WRM-03, the ledger's having landed in wave 4; and WRM-04's rewrite of `recordScopeBypass`
carries the dropped count its limiter used to swallow. SCP-05's audit rows, written since wave 3 through
the audit service, are chained from this wave on, and their chain starts at the migration like every
other, under `13-audit-worm.md` section 8's decision 3; the session ledger itself is not an audit table
and is not chained.

### Wave 9: egress, health, background

`15-egress.md`, `16-health-doctor.md`, `17-background.md`. Three documents, one wave, because they
share no files and each is small.

`maxBytes` on the fetch options and the fifth failure kind land here, and both are additive to a
union two satellite rails compile total `Record`s against, so they are additive in form and breaking
in effect. This is the wave where the AI bundle's `05-egress.md` becomes buildable, since
`isLoopbackUrl` acquires a public home.

The health decision from the audit's step 0b (`16-health-doctor.md` section 7, decision 4) applies in
this wave: the check registry and runner are the framework's `HealthChecks` from `@adonisjs/core/health`,
sol keeps the readiness derivation whose closed status array carries `unconfigured`, HLT-01's spec
deletion lands in its own commit as before, and the two losses that decision names, per-check
criticality and per-check timeouts, are decided here against the golden rather than in the design.
The secrets decision (`15-egress.md` section 7, decision 8) needs no work in this wave: the envelope
stays and its review date is 2027-03-15.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 27). The ceiling lands in the
transport's data loop, not at the caller: `maxBytes` is required on the options and is counted where
the pinned transport reads its chunks, destroying the socket past the ceiling, with `readBounded` and
its scan as the second layer, as EGR-01 now states. So "additive in form" above is no longer true of
`maxBytes`; a required option breaks every caller, and EGR-01's verdict says so. The wave also carries
the four escapes from the failure taxonomy that the ledger anchors and `15-egress.md` section 1 names
open, F38, F97, F99 and F117, as items rather than inheritances. Whether F117's "the server answered
and said no" becomes a member of the union is decided before EGR-02's fifth member lands, because a
member added after the two total records compile turns them red a second time.

### Wave 10: the six satellites

`metrics`, `webhooks`, `branding`, `feature-flags`, `impersonation`, `compliance`, plus the `quotas`
engine as a seventh package.

Ordered by containment, following the extraction plan's own batching, which was right: metrics,
feature flags and branding first because they are self-contained and validate the recipe including
the first guard migration; webhooks and quotas next, with `billing.requires: ["quotas"]` resolved
against an external package and a spec that installs billing without quotas and checks the message;
impersonation and compliance last.

Audit is not in this list, and `02-boundary.md` section 6 says why.

### Wave 11: the consumer migration

`04-crosswalk.md`'s ordering: `admin` first, then `benchmarks` and `satellite-template`, then
`crypto`, then the six satellites' own consumers, then `ai` and the two demo applications.

The rule is that `build-crosswalk.mjs` regenerates after every step and its unplaced count stays
zero.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). Two consumers
change shape here and not only imports. `admin` opens an operator session for its reads and its
mutations, its `resolveAdminActor` becomes sol's `platform.resolveOperator`, and a mutation stops being
recorded with a null actor. `reporting`, one of the nine satellites that declare a `lasagnaSatellite`
block (`_evidence/MEASUREMENTS.md:190`) and the existing home of cross-tenant analytics, reads through a
session's platform read transaction instead of `db.connection(backofficeConnectionName)`, declares
`reporting:read` by augmentation, and carries the four requirements `02-boundary.md` section 12's
decision 4 records, one of which, seconds-scale freshness, is new work rather than a migration. The
validated report proposed an eighth satellite and a wave of its own for analytics; neither is needed,
since the satellite exists.

### Wave 12: the deletion

`packages/core` is deleted when, and only when, all four hold:

1. `abi-demand.mjs` reports zero import sites resolving to `@adonisjs-lasagna/saas-tenancy` anywhere
   in the workspace.
2. `build-bundle-impact.mjs` reports zero non-ambiguous mentions in the three design bundles, and the
   six ambiguous names have been read by a person.
3. The demo applications' end-to-end suites pass against sol, including the 263-test rental suite.
4. `test:fault` runs green against sol.

The deletion is one commit, and it removes the `build` script, the `build:all` entry, the
`publish.yml` row and the workspace directory together.

## 4. The orderings that may not be reversed

Eight, each argued in its own document and collected here because a wave plan is where they get lost.
**Extended 2026-09-16** by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`): eleven, rows 9
to 11 below. **Twelve since 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`), **thirteen since
2026-09-18** (`DECISION-2026-09-18-mint-and-read.md`) and **fourteen the same day**
(`DECISION-2026-09-18-referential-integrity.md`). That the count read "eleven" over a table of
twelve rows for a day is the second half of this note and the reason it now names every pass: row 12 was
added without its count, no gate reaches a number in a numbered document, and the drift was found by
grepping the old count rather than by a run.

| # | Ordering | Why reversing it is worse than slow |
|---|---|---|
| 1 | The instrument before any surface it measures | Wave 2 generates seventeen goldens. Without wave 0, there is no baseline and no way to tell an inherited leak from a new one. Two independent passes reached this ordering separately. |
| 2 | LIF-01 before LIF-02 | LIF-02 forces ten background sites to invent a transport mapping in one commit, under exactly the pressure that produced the gap. |
| 3 | ISO-01 before ISO-02 | `forTenant` needs the tenant column and the exempt set. Without ISO-01 that is eighteen guesses in the commit that breaks 117 sites. |
| 4 | PLT-01 before PLT-02 | Enforcing permissions against the inert predicate produces an inert enforcement that tests green, which is worse than the current state because it looks closed. |
| 5 | MTR-01 with MTR-03 | They touch the same nine sites. Split, the migration happens twice, and the intermediate state is the exact shape being removed. |
| 6 | MTR-06 before any new quota name | A misspelled name silently means unlimited. Two satellites are about to add names, and every one added before MTR-06 is a permanent trap. |
| 7 | The RLS default before the six satellites write their first backoffice migration | A satellite written against an optional backstop will assume it is absent, and write its policies, its sweeps and its tests on that assumption; once six of them have, the default is a breaking change to six packages instead of a wave item in one. `06-isolation.md`'s ISO-09 carries the default and section 4 of that document the argument. |
| 8 | The scope brand before `forTenant` and before `scope.transaction` | Both take it. Landing either first means inventing the brand in the wrong module and migrating it later, which `08-scope.md`'s section 4 already forbids for SCP-01, and a `forTenant` that accepts an unbranded client for one wave is the explicit-client route reopened under a new name. Added by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, section O). |
| 9 | The platform read clause in the same change as the default backstop, never after it | Under the default policy alone every read that carries no single tenant's claim returns zero rows, observed; a host with one legitimate sweep meets that on its first boot and sets `acknowledgeNoBackofficeBackstop` to get the sweep back, and once hosts have, the default is the exception and re-enabling it is a breaking change to each of them. `06-isolation.md`'s ISO-13 carries the door and its section 4 the argument. Added 2026-09-16 by the cross-tenant review. |
| 10 | The session ledger before the platform read clause | ISO-13's check functions read the relations `08-scope.md`'s SCP-05 migration creates; a check function shipped first reads a relation that does not exist, and every platform read fails at the engine for a reason nobody designed. Added 2026-09-16 by the cross-tenant review, and corrected the same day, twice, as the functions' home settled on ISO-13's own migration. |
| 11 | The provisioning connection before sol's first migration on a host, and the owner read with the default backstop | Once sol's migrations have run as the role the application connects as, that role owns the ledger, the functions and the chain tables, and every privilege `06-isolation.md`'s ISO-15 and `13-audit-worm.md`'s WRM-11 revoke is void; moving ownership afterwards is a reassignment per object on every host, done by hand. So wave 3's migration already runs on the provisioning connection, and the read that refuses a runtime role owning or bypassing the backstop lands with the backstop in wave 4, where the flag it names ships. ISO-15 carries the read and its section 4 the argument. Added 2026-09-16 by the cross-tenant review, and corrected the same day after its second panel. **Extended 2026-09-17 by the third panel**: wave 3 also reads, with `pg_has_role`, that the provisioning role is disjoint from every serving role, so on a default host the ledger is born under a non-serving owner rather than the runtime role, which the full owner read cannot correct until wave 4; a host whose reference apps connect as one superuser role, such as the example and rental apps, is refused at wave 4 until it splits the provisioning role from the serving one, and that split is the wave-4 work the migration path names (panel 3, advocate-6). |
| 12 | The chain owner split before the chain tables exist on a host, and no flag after | Since 2026-09-17 `13-audit-worm.md`'s WRM-11 and `06-isolation.md`'s ISO-15 refuse a boot whose serving role owns a member of `IMMUTABLE_TABLES`, the SCP-05 ledger or its closures, with no flag to name, so the split is not a posture a host can decline and not one it can postpone. The order matters because the split is cheap before the tables exist and is a per-object reassignment afterwards: a provisioning role that is not a superuser, carrying `CREATEROLE` and `CREATE` on the database, creates the owner, creates the tables and the definer functions under it, grants the runtime role `EXECUTE` and `SELECT` and revokes its DML, all of it observed with no superuser at any step (`_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt`, E2-P1 to E2-P13). **Corrected the same day by that pass's closing round, and the correction is the whole of the ordering.** The measurement above provisioned from scratch, with the provisioning role created by the run's superuser, so it never exercised the path an already-deployed host takes, and on that path the split's first step is not the host's to perform. On PostgreSQL 16 and later the creator of a role becomes a member of it with admin option, and the grantor of that automatic grant is the cluster's bootstrap superuser: so a host whose only credential is its serving role, which is every host built the way the old tree builds one, becomes transitively a member of the chain owner by creating the provisioning role, ISO-15's transitive membership read then names it, and the serving role cannot revoke the automatic grant because revoking it needs `GRANTED BY` that superuser. Reassignment is refused for the same reason: `ALTER TABLE ... OWNER TO` requires the ability to act as both the old owner and the new one, and the provisioning role is a member of the new one only. So the ordering is: **one bootstrap action by a role that is not the serving role**, before sol's first migration on a new host and before the upgrade on an existing one, which creates the provisioning role and the chain owner, leaves the serving role a member of neither, and on an existing host reassigns every object sol already owns. A host that cannot arrange that sets `isolation.acknowledgeServingRoleOwnsAuditChain` and is listed by the doctor rather than not booting, which is `06-isolation.md`'s decision 13 as it now stands. The example and rental applications, which connect as one role, need that bootstrap before wave 4. Beside it, and in the same ordering because it has the same shape, `sol:audit:harden` runs before WRM-05's trigger-shape refusal lands: the refusal is on a state only the chain owner can change, and a host that already published the chain-table stubs never receives a regenerated one, so the command is the artefact that makes the refusal reachable and `isolation.acknowledgeUnhardenedAuditTriggers` is what a host sets until it has run it. Added 2026-09-17 by the hardening pass (`HARDENING-2026-09-17-review-debt.md`). |
| 13 | The designated set seeded before `06-isolation.md`'s ISO-13 clause reads it | Since 2026-09-18 ISO-13 admits a read across tenants only on a connection whose `session_user` the host designated, and the set it reads is a relation. Shipped empty, that clause refuses every cross-tenant read on every host, with no flag to set and nothing a host can do but downgrade: observed, with the relation empty, on both the serving and the designated connection (`_evidence/decision-10-2026-09-18/engine/f2_designated_set.txt`, F2-U1). The migration that creates the relation seeds it in the same migration and not in a later one, by opening each connection the application serves with and asking the engine `SELECT session_user`, one row per distinct answer, so the boot after the upgrade reproduces the posture of the boot before it (F2-U2). Seeding from the name the configuration carries instead was refuted by this pass's own closing round: an application authenticating through a connection string, a `PGUSER`, a pooler or a second credential for its jobs is seeded with a name matching no backend, boots clean and refuses every cross-tenant read at its first sweep (`_evidence/decision-10-2026-09-18/engine/f6_round_findings.txt`, F6-N1 to F6-N4). Narrowing afterwards is five steps and not two, and the order matters: create the designated role through ordering 12's bootstrap, grant it the shared plane, designate it, deploy the process that connects as it, and only then withdraw the old row, because a withdrawal takes effect at the next statement of a connection already open (F2-U4) and one performed before the deploy takes every cross-tenant read down in between. Reversing this is the shape that produced four of the six blocking findings of the closing round of 2026-09-17, a refusal on a state a real host cannot leave. Added 2026-09-18 by the decision-10 panel (`DECISION-2026-09-18-mint-and-read.md`). |
| 14 | `06-isolation.md`'s ISO-17 before a satellite's first per-tenant reference, and its repair staged before its refusal | A reference that names a parent by id alone is one line to write and a data question to repair: the constraint cannot be added at all while a row already crosses, `23503`, and the engine's own staged form is what makes the refusal reachable, `NOT VALID` to add it over the same data, still refusing the next crossing row, then `VALIDATE` after the host has repaired (observed, `_evidence/decision-17-2026-09-18/engine/g3_edges_and_staging.txt`, G3-L2 to G3-L7). So the order is: the derivation lands in wave 4, a satellite's per-tenant relations are written with the tenant column in their references from that wave on, and an existing host stages the constraint before the boot read refuses it. The staged migration is three steps and not two, which this pass's closing round measured: build the parent's unique index, add the composite reference `NOT VALID`, and DROP the old single-column reference, which the derivation keeps refusing until it is gone and which takes `ACCESS EXCLUSIVE` on both relations. A plain unique index is enough for a reference to name, so `CREATE UNIQUE INDEX CONCURRENTLY` needs no `ADD CONSTRAINT ... USING INDEX` after it; a cancelled concurrent build leaves an invalid index whose retry fails `42P07` and whose repair is a `DROP INDEX`; and the migration sets `lock_timeout` and retries, because one long reader in front of a three-millisecond exclusive step holds every statement behind it. The `NOT VALID` step is not the free one either: it takes a `ShareRowExclusiveLock` on the PARENT as well as on the relation being altered, so tenants writing the parent meet `55P03` for its duration, which is a second live relation the migration does not name (observed, `_evidence/decision-17-2026-09-18/engine/g8_closing_round.txt`, G8-II3 and G8-II4). The parent's `UNIQUE (tenant_column, id)` is the part that costs most: built inside `ALTER TABLE` it holds `ACCESS EXCLUSIVE` for the whole build, and a host that cannot take that outage builds it with `CREATE UNIQUE INDEX CONCURRENTLY` and attaches it with `ADD CONSTRAINT ... USING INDEX`, which needs a migration that does not run inside a transaction and is the reason this ordering names the migration's shape and not only its place. Reversing it, refusing before the staged path is documented, is the shape that produced four of the six blocking findings of the closing round of 2026-09-17. Added 2026-09-18 by the referential-integrity pass (`DECISION-2026-09-18-referential-integrity.md`). |

## 5. Cadence, and what to run when

Per item: the package's unit suite, `npm run gate -- sol`, `npm run check`, and the api-extractor
golden when the public surface moved.

Per wave: `npm run build:all && npm run typecheck`, `npm run lint`,
`node scripts/check-docs-code.mjs`, `node scripts/check-api-report.mjs`, `npm run knip:deps`.

Per wave with a behaviour change (3, 4, 5, 7, 8, 9, and since the audit of 2026-09-14 also 2, which
carries the three adapter routing fixes and CFG-05's refusal as declared exceptions to "no behaviour
change"): `npm run test:integration`, then
`cd examples/api && npx tsx ace.ts backoffice:setup && npx tsx ace.ts test e2e`.

Before wave 12: `npm run test:fault`.

**Environment notes, all previously paid for.** The `check` scans read lines, so run them after the
formatter. `git commit -m` with a PowerShell here-string does not commit; use `-F`. Run core's and a
satellite's suites in separate commands on Windows. The AI package's integration and chaos tiers drop
`backoffice` tables from the shared demo database, so re-run `backoffice:setup` after any table churn
or every route answers 503. Port 3333 is held by another project on this machine and AdonisJS falls
back to a random port silently, so read the banner.

## 6. What each wave leaves reviewable

Every wave ends with the repo green and something a person can look at.

| Wave | The artefact |
|---|---|
| 0 | Core's golden count goes from 4 to 20, and the first diff shows what sixteen entry points were publishing unwatched. |
| 1 | `packages/sol` builds, its suite runs, and `npm run check` passes with a package that does nothing. |
| 2 | Seventeen goldens. This is sol's specification and the largest single reviewable artefact in the programme. |
| 3 | A job refusing a suspended tenant, with the Isthmus event. Extended 2026-09-16 by the cross-tenant review: an operator session refused for want of an authorizer. |
| 4 | 117 call sites carrying an explicit tenant, and a compile error where one is missing. Extended by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, findings 1 and 8) on 2026-09-15: the backoffice backstop installed by default on a fresh host, a boot refusal on the host that declined it without the flag, and `check-emitted-statics.mjs` green over the wave's build output with its `--self-test` red on the `declare`-less twin. Extended 2026-09-16 by the cross-tenant review: a sweep reading every tenant inside a platform session and zero rows outside one, against a real PostgreSQL, an audit row with no tenant written through its append function on the same default host, and a boot refused because the application connects as the role that owns the session ledger. |
| 5 | The plugin doctor reporting red on a configuration it reports green on today. |
| 6 | `dependencies: {}` and a golden containing no third-party identifier. |
| 7 | `settle` returning a verdict, and the AI package's hand-rolled validator deleted. |
| 8 | One hash chain with a bounded verdict, consumed by crypto and audit. Extended 2026-09-16 by the cross-tenant review: a platform row and a tenant row each at `seq` 1 of their own chains, where the old constraint admitted two rows at one position. |
| 9 | The AI bundle's `05-egress.md` fix compiling for the first time. |
| 10 | Six satellites, and a `/services` entry point that no longer exists to shrink. |
| 11 | `abi-demand.mjs` reporting zero legacy imports. Extended 2026-09-16 by the cross-tenant review: every admin read and every report run leaving a platform session row, and no raw `db.connection` to the shared plane left in `reporting`. |
| 12 | The commit that deletes 35,447 lines. |

## 7. Risks

| # | Risk | Likelihood | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Sol and core both load in one app during waves 8 to 11 | medium | **critical** | Section 2's mutual boot assertion, landed in wave 1 |
| R2 | ISO-02's mechanism does not survive Lucid's decorator machinery | medium | high | `19-verification.md`'s first item compiles a scratch model under sol's exact `compilerOptions` before wave 4 is planned. **Performed by the roadmap's step 0c on 2026-09-15**: eighteen `declare static <name>: never` on a class extending the real `BaseModel` of `@adonisjs/lucid` 22.4.2 compile under sol's flags, emit nothing and leave the runtime untouched, so the mechanism survives. Two amendments are recorded in `06-isolation.md`'s ISO-02 from the same run: the narrowing is type-level, with the adapter's seals as the runtime backstop for callers `tsc` never sees, and the per-name list is closed by a spec rather than by the compiler, because the twin without `declare` compiles identically and throws on every query, which is why wave 4 carries the emit scan |
| R3 | PLT-01 cannot thread a capability through `executeExtension` without changing its published signature | medium | high | Read it before wave 5 is planned; if it breaks, it becomes a crosswalk row rather than a surprise. **Resolved by the roadmap's step 0c on 2026-09-15**, by compile rather than by reading: a variant that mints the capability inside the closure the invoker already takes compiles with zero errors against the old core's `execute_extension.ts:69-72` imported unchanged, so no signature change is needed and no crosswalk row is forced by the machinery. PLT-01 and CTR-05 are two tokens in one statement at `authorizer_registry.ts:147` on two exports subpaths, `./plugin` and `./services`, so they are one break only if `12-contracts.md` section 8 decision 5 is taken as one object, which `10-platform.md` section 6 now records |
| R4 | Wave 4 and wave 11 collide on the same files | high | medium | Wave 4 lands first, deliberately, and wave 11 rebases onto it |
| R5 | A guard disappears in wave 10 and nobody notices | medium | high | The counting spec, 23 before and 23 after, distributed across sol and six satellites |
| R6 | The two waiting bundles are executed against a surface that moved | medium | high | `04-crosswalk.md`'s XWK-03 gate, and the ordering in its section 9 item 1 |
| R7 | Coverage falls because the best-covered code left | high | medium | The aggregate lcov floor never moves; each package meets its own measured floor; no threshold is lowered in the whole programme |
| R8 | Sol's suite is core's suite moved, so it tests the old guarantees | high | medium | Discipline rule 9 on every rewritten spec, and `19-verification.md`'s corpus |
| R9 | The demo database loses backoffice tables during wave 10 | high | low | Re-run `backoffice:setup` after each batch |

R8 deserves a note rather than a row. Wave 2 moves 335 specs, and every one of them can be adjusted
with the sentence "updated to reflect sol's behaviour". That sentence is available on every spec in
the programme and it is true often enough to be plausible. The mutant corpus is the only mechanism
that distinguishes a legitimate rewrite from a quiet retreat, which is why `19-verification.md` is
not optional and why discipline rule 8 makes a mutant the fifth step of adding a guard.

## 8. The honesty bound

- **The wave count is a plan, not an estimate.** No duration is given anywhere in this document,
  because none was measured and a fabricated one would be `feedback_plan_depth_expectations`'s
  "numbers that look measured".
- **Waves 5, 8 and 9 are planned against documents not yet written.** `12`, `13`, `15`, `16` and `17`
  are pending, so their internal orderings may add a seventh irreversible constraint. **Stale since
  the bundle completed, corrected 2026-09-15:** all five documents exist, and the audit's step 0b
  added the seventh and eighth orderings to section 4 from `06-isolation.md` and `08-scope.md` rather
  than from those five; the bullet is kept because it was the honest bound of the day it was written.
- **The claim that building fresh deletes the extraction wave is a judgement**, not a measurement. It
  assumes the six departing features can be written into satellites without first existing in sol,
  which is true for their code and not obviously true for their migrations: a host that already ran
  core's `create_tenant_metrics_table` needs the metrics satellite to recognise the legacy
  un-namespaced ledger name. `filterAlreadyPublished` already handles exactly that, which is why this
  is a judgement rather than a gap, and it is the first thing to check in wave 10.
- **Nothing here was run.** No wave was rehearsed, no gate was executed, and the four deletion
  conditions in section 3 are conditions rather than observations.
