# 06 Isolation: two planes, and the one whose boundary is a regular expression

Tenant data lives in `tenant_<uuid>` schemas and the platform's cross-tenant data lives in one shared
`backoffice` schema. The first boundary is enforced by PostgreSQL. The second is enforced by
remembering to write `.where('tenant_id', ...)`, backed by a source scan that matches one method name.

This document keeps the first and replaces the second. It also carries the engine-level backstop
that sits under both, the row-level security catalog probe core already ships and never runs on its
default topology, which six demands ride on and which section 2b records from the demand ledger's
anchors.

## 1. What already ships

The per-tenant plane is the strongest part of core and none of it changes. **Corrected by the audit of
2026-09-14** (`AUDIT-2026-09-14.md`, findings 2, 4 and 26): three things on this plane do change, each
argued in its own block rather than here. The adapter's explicit-client route is sealed by
`08-scope.md`'s SCP-04 (ledger row F94), the plane is declared by a required static rather than chosen
by inheritance (ISO-01, because Lucid v7's schema classes occupy the inheritance position), and the
adapter's two other routing rows, F31 and F32, are wave 2 work items in `20-execution.md` rather than
inheritances. What does not change is the rest: the drivers, the seals, `ConnectionLru` and the
per-tenant schema itself.

- **Three base classes, three adapters, one decision.** A model extends `TenantBaseModel`,
  `BackofficeBaseModel` or `CentralBaseModel`, and that choice decides which schema its queries reach.
  It is settled at compile time by which class is written, with no ambient state and no runtime
  branch. `BackofficeBaseModel` is eight lines: a connection name and an `isolation` marker.
  **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 4 and the second
  inconsistency of its section F), with the facts settled by the roadmap's step 0c on 2026-09-15. Two
  things in that description were not so. First, the choice was never the class; the marker is the
  choice. Read in the old tree, `models/base/isolation_kind.ts:15` is
  `type IsolationKind = 'tenant' | 'backoffice' | 'central'`, each base class sets `static isolation`
  to one member (`tenant_base_model.ts:6`, `backoffice_base_model.ts:7`, `central_base_model.ts:16`),
  the adapter reads it at `tenant_adapter.ts:67` through `resolveIsolationKind`, and that function's
  last line, `isolation_kind.ts:24`, is `return declared ?? 'tenant'`: a model that declares nothing
  is a tenant model, silently, which is the R6 shape on the one static that decides where rows go.
  The connection decision at `tenant_adapter.ts:78` reads `static connection` and never the marker,
  which the ledger records as F31. Second, "which class a model extends" has no spelling for a model
  written the Lucid 22 way. Lucid 22.4.2 generates one schema class per table into
  `database/schema.ts` after every migration command outside production
  (`commands/migration/run.js:36` and `:66-73`, default on, off only under `--no-schema-generate` or
  `schemaGeneration.enabled: false`); the generated header is the string literal `extends BaseModel`
  (`orm/schema_generator/builder.js:184`, import hardcoded at `:198`, and no configuration field names
  a base); and `make:model` scaffolds `extends CustomerSchema` unconditionally
  (`stubs/make/model/main.stub:11`). A class cannot extend both `CustomerSchema` and
  `TenantBaseModel`. So sol keeps the decision and moves where it is written: every model declares
  `static plane`, one of the three members of `ISOLATION_PLANES`, as a value, and the default
  authoring shape is the mixin over the generated class,
  `class Customer extends compose(CustomerSchema, TenantPlane) {}`, with `compose` from
  `@adonisjs/core/helpers` (`helpers/main.d.ts:40`, re-exported from `@poppinss/utils`).
  `TenantBaseModel`, `BackofficeBaseModel` and `CentralBaseModel` stay as the convenience for a model
  that uses no schema class, and each is now what `isolation_kind.ts:10-13` already called them, a
  thin shim that sets the static. Neither a base class nor a mixin can force a subclass to carry the
  static, because `abstract static` is not a spelling TypeScript has; ISO-01 carries where the force
  lives, at the one choke that receives the class as a value, and what the adapter does with
  `undefined`.
- **`TenantAdapter.modelConstructorClient()`** resolves the request's tenant, validates the UUID and
  computes the connection name. One function, one place.
  **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 2): one place, but not one
  route through it. The function's first branch, `if (options?.client) { return options.client }`
  (`tenant_adapter.ts:74` in the old tree), returns before the context seal, the read-only firewall,
  `markUsed` and `assertConnected` run, so a transaction client obtained under tenant A and handed to
  a tenant-B model reaches A's schema with no seal and no event. The old core's own ledger recorded it
  as F94 (`design/core-readiness/FINDINGS.md`), "the one unsealed route to the wrong schema", and no
  sol document cited that row until now. `08-scope.md`'s SCP-04 closes it: the scope mints the only
  transaction client a tenant-plane or backoffice-plane query accepts, and this branch compares the
  client against the active scope before returning it.
- **The isolation driver seam**, with four config values behind it: `schema-pg`, which is the
  default, `database-pg`, `rowscope-pg` with RLS, and `sqlite-memory`. The first two are concrete
  drivers sharing an abstract `PooledPgDriver` base, which is why `pooled_pg` reads like a third
  implementation in the file listing and is not one. The RLS variant is a second implementation
  rather than a flag on the first, which is why it works, and ISO-05 is where the difference between
  those two stops being an implementation detail: the tenant plane's boundary is a schema under the
  first two and a row predicate under the third, so the backstop is a property of the pair and not
  of the plane.
- **`ConnectionLru` with grace eviction**, bounded pools whose release path survives in-flight work.
- **Four Isthmus seals** on this plane: `seal.connection_identity`, `seal.scope_required`,
  `seal.scope_owner_mismatch` and `seal.tenant_context`, plus `guard.rls_guc_name`. These are the
  runtime backstops behind the compile-time routing.
- **`check-no-hardcoded-backoffice.mjs`** and `qualifyBackofficeTable`, so the shared schema name is
  never a literal.

## 2. The gap

The shared plane has no per-row isolation backstop. The existing guard says so itself, in
`backoffice_models_tenant_scoped.spec.ts`:

> The backoffice schema is shared across all tenants and has NO per-row isolation backstop: a
> `BackofficeBaseModel.query()` that forgets a `tenant_id` filter silently reads or writes across
> tenants.

That sentence is correct and it contains the defect. The problem is stated in terms of `.query()`,
and so is the guard: `scripts/check-backoffice-isolation.mjs:35` builds one regular expression,
`\b(<models>)\.query\(`. The model list is **discovered from source**, which is the good half and
which is why a new model cannot escape. The method list is **one literal**.

**Observed, `_evidence/backoffice-reach.mjs`**, counting every Lucid static that reaches a row:

| Method | Production sites | In the guard's subject |
|---|---|---|
| `query` | 72 | yes |
| `find` | 26 | no |
| `findOrFail` | 9 | no |
| `create` | 7 | no |
| `updateOrCreate` | 3 | no |

117 sites, **45 outside the guard's subject**, of which 28 carry neither a tenant filter nor an
exemption marker. Three of the eighteen backoffice models have no tenant column at all, so eight of
the 28 are on tables where no filter could be demanded. **The reachable figure is 20, and seventeen
of them are in `packages/billing`**, every one a `find` or `findOrFail` by primary key, including
`billing_webhook_controller.ts:55`, which handles untrusted provider input.

**What that does not say.** A `find(id)` is a cross-tenant read only when the id arrives from
somewhere the tenant does not own. This is syntactic reach, not twenty exploits. The finding is that
twenty accesses to a shared table sit outside the subject of the control that exists to watch them,
and that nobody can tell which twenty matter without reading each one.

There is a second gap the count does not show. `TenantWebhookDelivery` has no tenant column and is
scoped through its parent webhook, and nothing in the type system records that. Reading the model
tells you it lacks a column; it does not tell you whether that is a design or an omission. The guard
cannot distinguish "this query forgot its filter" from "this table has no tenant", so it treats
`Tenant.findOrFail(id)`, which is correct by construction, exactly like
`BillingCustomer.find(providerId)`, which is not obviously correct at all.

### 2b. The engine-level backstop, which exists and does not run

Everything above is about the plane's compile-time boundary. Underneath it there is a second control,
and its condition is what ISO-04 records one plane over. Core ships `probeRlsCatalog`,
`assertRowScopeRlsPresent`, `assertRowScopeTablesDeclared` and `RlsCatalogRow` in
`services/isolation/rls_boot_probe.ts`; it reads `relrowsecurity`, `relforcerowsecurity` and a policy
count; and it already fails closed when row-scope RLS is claimed with an empty table list. It is a
good control, written by somebody who understood the problem.

Read from the demand ledger's anchors and from `21-demand-coverage.md` section 2b rather than from
this tree, since the file lives in the package sol replaces: the only importer in that repository is
`providers/installers/isolation_wiring.ts:4-6`, and that caller is gated twice, on
`isolation.driver === 'rowscope-pg'` and on `isolation.rowScopeRls === true`. For a `schema-pg` host,
the package's headline topology, the probe never runs. No satellite can call it either, because none
of the four names leaves the package. That is the shape this bundle exists to stop, at the engine
level: a control with a spec, whose spec goes red when the control is removed, and which production
never reaches. It is also the most expensive duplication in the demand set, because both waiting
bundles reach for the same boot-time catalog read and `demands-conto-01` records Conto as the first
caller of a probe rather than the widener of one.

Four smaller failures ride on the same two files, and it is worth naming them separately because they
are four shapes rather than four instances of one. The probe's `WHERE` clause pins `c.relkind = 'r'`
at `rls_boot_probe.ts:117`, so a partitioned parent, which is `relkind = 'p'` and which is where
`ENABLE` and `FORCE ROW LEVEL SECURITY` actually apply, is missing from the result in exactly the way
an unprotected table is missing. The row type at `:10-22` carries five fields and none of them is
`polroles`, so a policy restricted to one role reads identically to a policy that applies to
everybody. `DEFAULT_RLS_GUC` exists at `rls.ts:29` and its backoffice sibling exists only as a literal
in a migration stub, with nothing anywhere setting it, so applying that bundle makes every backoffice
read return zero rows, fail-closed and silent. And `withTenantRls` at `:135-145` types its callback as
a structural `{ rawQuery }` while handing back a Lucid transaction client, so binding a model to it
needs the cast class `resolveTenantRepository()` was built to kill.

The stub that creates the backoffice policy carries one more, and it is the same defect class as the
guard in section 2 rather than a member of that list:
`stubs/migrations/enable_rls_backoffice_isolation.stub:33` hardcodes `const SCHEMA = 'backoffice'`
while every reader honours `backofficeSchemaName`, and the guard that exists to catch exactly this,
`scripts/check-no-hardcoded-backoffice.mjs:84`, skips the path with `rel.includes('/stubs/')`. A
control that covers the files somebody remembered is this bundle's subject, and here it is a second
time, on the plane whose first control is a regular expression over one method name.

### 2c. The default backstop has no door, nothing says who owns it, and a nullable tenant column has no meaning

Added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`), which validated an
architecture report stored at `design/_inputs/cross-tenant-analytics-y-tres-planos.md` and ran what the
report asserted against a real PostgreSQL 17.3 as a runtime role with neither superuser nor
`BYPASSRLS` (`_evidence/review-2026-09-16/engine/RESULT.txt`).

**Observed, section O of that run:** the backoffice policy the old stub ships, and which ISO-09 installs
by default since 2026-09-15,
`USING ((tenant_id)::text = nullif(current_setting('app.backoffice_tenant_id', true), ''))` with the
same `WITH CHECK` and no other policy (`enable_rls_backoffice_isolation.stub:61-62`), answers a tenant's
own rows inside that tenant's claim and zero rows to everything else. A read with the setting unset sees
nothing, and so does the read the stub's own comment prescribes for sweeps, the setting reset to `''`
(`:20`); the comment then says at `:26-27` that a sweep "needs the GUC UNSET", because "under this
policy it would otherwise return zero rows" (the two quotes are one sentence of the stub, split here at
a dash), and under the policy at `:61-62` both spellings return zero. No spelling available to the
runtime role reads two tenants. So the design as it stood on 2026-09-15 contradicted itself: section 5
asserts that `Model.acrossTenants(reason)` returns both tenants' rows in the fault-injection tier, which
runs against a real PostgreSQL with the default backstop installed, and ISO-12's own mutant asserts that
the same engine returns zero of tenant B's rows to a read that carries no filter. Every legitimate
sweep, a webhook retry drain, an audit export, a report, a provider webhook looking a customer up by the
provider's id, `13-audit-worm.md`'s verify across tenants, is either impossible on a default host or
possible only after the host sets `acknowledgeNoBackofficeBackstop`, which turns the default into the
exception the moment a host has one sweep. ISO-13 gives the plane its one door.

**Observed, section U of the same run and one mutant in its section M, and read from the audit:**
`AUDIT-2026-09-14.md`'s finding 18, rated important, found two Conto tables with a nullable tenant
column and no legal ISO-01 declaration for them, and no document routed it. A nullable tenant column is
two different designs, a row that belongs to no tenant yet and a default every tenant reads, and the
engine enforces them differently: under a single `FOR ALL` policy of the second kind, a tenant deletes
the default every other tenant reads. ISO-14 gives the column a declared meaning and the engine a policy
per command.

**Observed, section K and mutant M12 of the same run, and read from the old tree: nothing says who owns
the backstop.** Every engine control this document relies on, `FORCE ROW LEVEL SECURITY`, a privilege
revoked from the runtime role, a function that runs with its owner's rights, holds only while the role
the application connects as is neither a superuser, nor `BYPASSRLS`, nor a member of the role that owns
the protected relations. The old stub states the first two in a comment, "The app's runtime role must NOT
have BYPASSRLS or SUPERUSER" (`enable_rls_backoffice_isolation.stub:28-29`), and no code in the old tree
reads either attribute for that purpose: the two production files that read `rolsuper` warn about
pgvector and about the AI audit triggers (`services/doctor/checks/pgvector_extension_check.ts:64`,
`packages/ai/src/services/ai_audit_check.ts:85`). The old tree also creates the shared schema, runs its
migrations and creates every tenant schema through the application's own connection
(`commands/setup_backoffice.ts:21`, `services/isolation/schema_pg_driver.ts:78`), so on a host built the
way the old tree builds it the runtime role owns what the policies protect. The run shows what that
costs: a runtime role made a member of the owner role turns `FORCE` off and reads every tenant and the
session ledger with no claim, and a view owned by a superuser reads every tenant through a policy that
answers zero to the same role reading the table. ISO-15 makes the boot read the owners.

**Read from the old tree and observed in section O: one relation on the stub's list cannot carry the
stub's policy.** `tenant_webhook_deliveries` is created with a `webhook_id` and no `tenant_id`
(`create_tenant_webhook_deliveries_table.stub:10-17`), and the stub's hand-written `TABLES` array lists
it (`enable_rls_backoffice_isolation.stub:42`) beside `TENANT_COLUMN = 'tenant_id'` (`:44`). The stub
skips a relation that does not exist and not one that exists without the column, so on a host that
installed the webhooks tables the migration fails at that relation: the run's copy of the loop over a
relation shaped the same way fails with `42703`, undefined column. It is the table section 2 names as
per-tenant through its parent, section 7's first decision is where its scope axis is decided, and until
that decision is taken ISO-01's plane rule does not classify it.

## 3. The invariants

**ISO-01. A model declares its plane, a backoffice model declares its scope axis beside it, and
both declarations are required.**

*Statement.* Every model on the shared plane declares `static scope: 'per-tenant'` with a
`tenantColumn`, or `static scope: 'platform'` with a written reason. There is no default.
**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 4 and the second
inconsistency of section F) and by the roadmap's step 0c of 2026-09-15: the plane was a second
declaration, made by choosing a base class, and Lucid 22's generated schema classes take that
position away, so the two declarations become two required statics on the model, read by one
adapter. Every model, on every plane, declares `static plane`, whose type `Plane` is
`(typeof ISOLATION_PLANES)[number]`, the closed array ISO-05 and ISO-09 already key on and the type
ISO-02 already writes as `RowScopeBound<Plane>`. Every model on the shared plane declares
`static scope` beside it, of type `ScopeAxis`, the closed vocabulary `'per-tenant' | 'platform'`
this block names, and the shared plane is the only plane that owes a scope. Both are written as
values, `static plane = 'tenant' as const` and `static scope = 'per-tenant' as const`, never as a
type annotation without an initializer: `static scope: 'per-tenant'` on its own is emitted as
`static scope;` and reads `undefined` at runtime while the type says `'per-tenant'` (observed by the
step 0c probe for `plane`, whose `scope` twin is the same construct and was not compiled separately).
The three base classes and the three mixins `TenantPlane`, `BackofficePlane` and `CentralPlane` write
the plane, so an author writes it by hand only when using neither; the scope is always the model's
own line, because no shim can know it. There is no default for either static, and the adapter's read
of an undeclared one is a refusal, not `'tenant'`, which is what `isolation_kind.ts:24` in the old
core answers. **Corrected 2026-09-15, by the panel over the audit's step 0b**: "no shim can know it"
contradicted ISO-02, whose `declare static` lines live on a per-tenant form that by definition knows
the scope, and left the eighteen lines to be written by hand on every per-tenant model. Decided
2026-09-15 by the orchestrator under the user's delegation, reversible: a fourth mixin,
`PerTenantBackofficePlane`, and its base-class twin `TenantBackofficeModel` set
`static plane = 'backoffice' as const`, `static scope = 'per-tenant' as const` and ISO-02's `declare
static` lines together, so the scope is the model's own line unless it composes the per-tenant form,
which sets it; `tenantColumn` is always the model's own line, because no shim can know the column. A
platform-scoped backoffice model composes `BackofficePlane` and writes `static scope = 'platform'`
with its reason, as before. The alternative kept visible is the sentence above, every per-tenant
model writing the scope and the eighteen lines by hand with the emit scan as the only thing that
notices a missing one. `03-abi.md`'s `/models` row names both new spellings.

*Altitude.* Replaces reading eighteen models to work out which of them are supposed to carry a
tenant. It also replaces the guard's inability to tell an omission from a design, which is what
makes every later mechanism possible.

*Mechanism.* An abstract static on the base class, so a subclass that declares neither does not
compile. **Corrected 2026-09-15 by the audit roadmap's step 0c** (`AUDIT-2026-09-14.md`, corrections
section): that spelling does not exist. TypeScript 5.9.3 rejects `abstract static plane: Plane` with
"'static' modifier cannot be used with 'abstract' modifier", and the audit's own sentence "an abstract
static already gives ISO-01" in finding 4 is wrong for the same reason. The static side of a class is
checked only where the class is passed as a value, so no base class and no mixin can force a
subclass to carry a static, and a base that writes `static plane: Plane` with no initializer, or
`declare static plane: Plane`, compiles at exit 0 and leaves every silent subclass's `plane` typed
`Plane` and `undefined` at runtime, which is the compiler performing the R6 conflation itself (both
observed by the step 0c probe). The force therefore lives at the one choke every model passes through
as a value, the catalogue's constraint construct applied at registration: `registerModel(Customer)`,
whose parameter is `T extends LucidModel & PlaneDeclaredModel`, where `PlaneDeclaredModel` is the
union of `{ readonly plane: 'tenant' }`, `{ readonly plane: 'central' }` and
`{ readonly plane: 'backoffice' } & ScopeDeclared`, and `ScopeDeclared` is
`{ readonly scope: 'per-tenant'; readonly tenantColumn: string } | { readonly scope: 'platform'; readonly reason: string }`,
so that a tenant model owes a plane and a backoffice model owes a plane, a scope and the field its
scope requires; equivalently, the discovery list written
`export const models = [Customer, Plan] satisfies readonly PlaneDeclaredModel[]`. The probe compiled
the constraint with `{ readonly plane: Plane }` alone, and `registerModel(NoPlane)` failed with
"Property 'plane' is missing in type 'typeof NoPlane'" (observed); the union with `ScopeDeclared` is
the same construct and is the first compile of wave 2. The three base classes and the three mixins,
four of each since 2026-09-15 per the Statement above,
set the statics as values, `static plane = 'tenant' as const`, never `declare static plane`, and a
subclass never re-declares a static a shim set unless it writes `declare`. The adapter reads the plane
through one function, `planeOf(model)`, total over `'tenant' | 'backoffice' | 'central' | undefined`,
which refuses `undefined` with a typed error that names the model; a `switch` with `assertNever` over
the three literals does not see the fourth value, and `?? 'tenant'` is the old core's line at
`isolation_kind.ts:24` and has no place here. The discovery scan, which walks source rather than the
import graph, is the second control and the only one that reaches a model nobody registered or
listed. `platform` takes a `reason: string` that api-extractor carries into the golden, so adding a
platform-scoped table to the shared schema is a reviewable diff rather than a missing line.

*Why the pattern becomes inexpressible.* "I did not think about whether this table is per-tenant" has
no spelling. The three current models with no tenant column each have to say which they are, and one
of them, `TenantWebhookDelivery`, is genuinely per-tenant-through-a-parent, which is a third answer
the current code cannot express and section 7 records as an open question.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 4): "I did not say which
plane this model is on" has no spelling either, at the point where the class is passed as a value.
`registerModel` and the discovery list refuse a class with no `plane`, and refuse a backoffice class
with no `scope`, by one constraint. What keeps a spelling is stated so nobody reads more than is
there: a class that is never registered and never listed compiles, and only the discovery scan and,
on its first query, the adapter's typed refusal see it; and a subclass that re-declares
`static plane: 'tenant'` without `declare` compiles at exit 0 and reads `undefined`, which the emit
scan in the guard field exists for. The compiler alone does not close this invariant. The compiler
at the choke, the scan over emitted JavaScript and the adapter's total read close it together.

*Fail posture.* Compile failure. Never runtime. **Corrected 2026-09-15 by the audit roadmap's step
0c**: compile failure at the registration site rather than at the class, since the class cannot carry
the force; and one runtime posture exists because the compiler accepts two spellings that yield
`undefined` where the type says `Plane`. The adapter's `planeOf` refuses an undeclared plane on the
model's first query with a typed error that names the model, fail-closed, and routes it nowhere.

*Mutant.* Add a backoffice model with no `scope`. Null mutant: add one with `scope: 'platform'` and a
reason, which must compile. **Extended 2026-09-15 by the audit roadmap's step 0c.** The first mutant
goes red at the choke and its message reads "Property 'scope' is missing in type 'typeof Invoice'",
quoted by message and never by diagnostic code, because the code differs under
`exactOptionalPropertyTypes` from the code without it (observed by the probe for `plane`; the `scope`
twin is the same construct and is compiled in wave 2). Second mutant: a model on any plane with no
`plane`, `class NoPlane extends OrderSchema {}`, passed to `registerModel` or listed under
`satisfies`; red with "Property 'plane' is missing in type 'typeof NoPlane'" (observed). Third, the
shadow mutant: `class Customer extends compose(CustomerSchema, TenantPlane) { static plane: 'tenant' }`
compiles at exit 0, emits `static plane;`, and `Customer.plane` reads `undefined` at runtime while
its type is `'tenant'` (observed by the probe); tsc stays green, and the emit scan and the adapter's
refusal are what go red. Fourth: replace `planeOf`'s `undefined` branch with `?? 'tenant'`; the
shadowed fixture then routes to a tenant schema silently and the spec that expects the typed refusal
goes red. Null mutants: the same subclass written `declare static plane: 'tenant'` keeps the value
(observed by the probe), and `class Plan extends compose(PlanSchema, CentralPlane) {}` passes the
choke with `Plan.find(1)` fully typed (observed).

*Guard.* The compiler, plus the existing discovery scan widened to assert every discovered model has
a scope declaration, so a model declared in a satellite is covered by the same rule. **Extended
2026-09-15 by the audit roadmap's step 0c.** The compiler guards only at the choke, so the compiler's
share of the guard is `registerModel`'s constraint and the discovery list's `satisfies`, one of which
every sol and satellite model reaches. The discovery scan asserts three things per discovered model:
that it declares `plane` as a value, that it declares `scope` as a value when its plane is
`backoffice`, and that it reaches the choke. An emit scan over the compiled models directory asserts
that no line matches `^\s*static (plane|scope)\s*;`, which is the only CI guard for the shadow mutant,
narrowed 2026-09-15 from "the only guard" because the `planeOf` refusal two sentences on also reads
the shadow at runtime,
and shares its subject with ISO-02's emit scan over the narrowed statics. One spec per plane on the
fixture models asserts `typeof Model.plane === 'string'` after compilation, and one asserts that
`planeOf` of an undeclared class throws the typed refusal rather than returning `'tenant'`.

*Anchors.*
- `constraint` `packages/sol/src/models/registry.ts` must contain `PlaneDeclaredModel`
- `exhaustive` `packages/sol/src/models/plane.ts` must contain `PlaneUndeclaredError`
- `scan` `scripts/check-model-declarations.mjs` must contain `static (plane|scope)`
- `spec` `packages/sol/tests/@architecture/contracts/model_declarations.spec.ts` must contain `planeOf`

*Additive or breaking.* Breaking for all eighteen models, mechanically. **Extended 2026-09-15**: also
breaking for any host model that set `static isolation` by hand instead of extending a base class,
the path `isolation_kind.ts:10-13` in the old core advertised, which becomes `static plane` with no
default; a model that extends one of the three base classes or composes one of the three mixins, four
of each since 2026-09-15, is
unchanged, because the shim writes the static for it.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`), in two halves.
First, the per-tenant member of `ScopeDeclared` gains two required statics beside `tenantColumn`, and
both are the model's own lines because no shim can know them: `tenantNull`, one of ISO-14's
`TENANT_NULL_MEANINGS`, and `platformRead`, which is `{ grant: PlatformGrant; denied?: never }` or
`{ denied: reason; grant?: never }`, an exclusive union so a declaration carrying both a grant and a
denial has no representation, and which ISO-13 renders into the relation's platform policy. The
per-tenant member is therefore `{ scope: 'per-tenant'; tenantColumn; tenantNull; platformRead }`.
**Observed** by the review's type probe against Lucid 22.4.2 under sol's flags
(`_evidence/review-2026-09-16/types/`): `registerModel` refuses a per-tenant model with no `tenantNull`
("Property 'tenantNull' is missing"), one with no `platformRead`, one whose `platformRead` names a grant
the registry does not carry ("Type '{ readonly grant: "reporting:raed"; }' is not assignable to type
'PlatformRead'"), one whose `platformRead` carries a grant and a denial together, and one whose
`tenantNull` was written without `as const` and widened to `string`, which is the same trap section 3's
paragraph on `static scope` records; a model declaring all four registers. The union was not exclusive in
the first version, and the review's second panel registered a model declaring `{ grant, denied }`, which
a renderer testing the grant first would have turned into a read across tenants of a relation its author
meant to deny; the probe now carries that mutant, and removing the `never` members turns the verifier
red. Second, the rule the report asked this bundle to write, which plane a table without a tenant column
goes to, is written here rather than in `02-boundary.md`, because it is a rule about declarations and
this is the block that owns them. The report's own wording, that a table goes to the central plane if and
only if it has no tenant column, fails on the old tree: three of its eighteen backoffice models carry no
tenant column and still live in the shared schema, as section 2 counts, and they are three different
cases rather than one. `Tenant` is the host's registry, created in that schema
(`create_tenants_table.stub:24`) behind a model that extends `BackofficeBaseModel` in both demo
applications (`examples/api/app/models/backoffice/tenant.ts:43`,
`apps/rental/app/models/backoffice/tenant.ts:40`); `TenantWebhookDelivery` is per-tenant through its
parent webhook; and the third is a spec fixture (`_evidence/MEASUREMENTS.md:132-133`). So the absence of
a tenant column does not decide the plane, and the rule below is two facts the code already holds plus
the two open decisions it must not take silently. It applies to relations outside a tenant's own schema,
since a tenant-plane relation needs no tenant column at all. A shared relation that carries a tenant
column, nullable or not, is on the shared plane and declared per-tenant, and is never central. A shared
relation that carries none and whose rows belong to a tenant through a parent is not platform-scoped:
section 7's first decision, still open, decides its axis, and until it is taken the discovery scan
reports such a relation as undecided and registration, reading the relations the model declares to Lucid,
refuses a `platform` declaration on a model that belongs to a per-tenant model, because a platform-scoped
relation carries no row policy and every tenant's deliveries would be readable by any code on the shared
connection with no claim. That refusal is a boot-time shape check and was not built or run. A shared
relation that carries none and whose rows belong to no tenant is platform-scoped, and its plane is
decided by who owns its migration: the central plane when sol owns it, which is sol's own session ledger,
on the central connection the old tree already gives central models (`central_base_model.ts:13`,
`static connection = 'public'`); and the shared plane, declared `scope: 'platform'` with its reason, when
a satellite owns it. Where the host's `Tenant` lives is section 7's second decision, also still open, and
this rule does not move it: the old tree keeps it in the shared schema, and moving it would be a breaking
migration on every host that the decision has to price first. The discovery scan in the guard field above
gains the three predicates this rule makes checkable: a model in a satellite package never declares
`plane = 'central'`; a model on the shared plane whose table carries the tenant column, read from the
same `declare tenantId` or `columnName` mapping section 6 names, declares the per-tenant scope; and a
model on the shared plane with no tenant column that names a parent relation to a per-tenant model is
reported as undecided rather than accepted as `platform`.

**ISO-02. A per-tenant backoffice model cannot be queried without a scope, by any method.**

*Statement.* `Model.query()`, `Model.find()`, `Model.create()` and the rest are unavailable on a
per-tenant backoffice model. The only entry is `Model.forTenant(scope)`, which returns a builder
already filtered, and `Model.forTenant(scope).find(id)`, which adds the filter to the lookup.
**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 8) **and by the step 0c probe
of 2026-09-15**: "unavailable" means unavailable to a TypeScript call site, and "the rest" is a named
list, the eighteen statics of `@adonisjs/lucid` 22.4.2's `LucidModel` interface that reach a row,
`create`, `createMany`, `find`, `findOrFail`, `findBy`, `findByOrFail`, `findManyBy`, `first`,
`firstOrFail`, `findMany`, `firstOrNew`, `firstOrCreate`, `updateOrCreate`, `fetchOrCreateMany`,
`updateOrCreateMany`, `all`, `query` and `truncate`, each re-declared `never` with the `declare`
modifier so that nothing is emitted for it. The list is closed by a spec rather than by hope, and the
runtime method stays where Lucid put it, which the mechanism and the fail posture explain.

*Altitude.* Replaces the guard's method list entirely, and with it every future method Lucid adds.
This is the point: the current control has to enumerate the ways in, and a type does not.
**Corrected by the step 0c probe of 2026-09-15** (`AUDIT-2026-09-14.md`, finding 8 and roadmap step
0c): the per-name `declare` list is itself an enumeration, eighteen names in a type rather than one
regular expression in a scan, so what this block replaces is not the enumeration but its keeper. The
old list was a literal a person updates; the new one is closed against Lucid's own static surface by a
spec that goes red on a name nobody classified, so a method Lucid adds later is a failing spec rather
than a callable hole.

*Mechanism.* The base class narrows the inherited statics to `never` for per-tenant models, so a
call is a type error rather than a runtime failure, and `forTenant` takes the `ActiveTenantScope`
brand from `07-lifecycle.md`'s LIF-02, so the scope cannot be fabricated. On a plane whose
`PLANE_ROW_SCOPE` entry carries a GUC, `forTenant` takes ISO-09's `RowScopeBound<Plane>` beside it, so
the scope cannot be fabricated and the row-scope precondition cannot be skipped. The two brands
answer different questions, which tenant and which precondition, and ISO-09 owns the second.
**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 8): the narrowing is written
`declare static query: never`, one line per name in the statement's list, and the `declare` modifier
is load-bearing rather than stylistic. Under the compiler flags `00-foundation.md` section 5 lists,
which leave `useDefineForClassFields` at its default (the audit read the root `tsconfig.json` sol
inherits them from and found it unset, `AUDIT-2026-09-14.md` section C), class fields are emitted as
defined properties, so
`static query: never` without `declare` emits `static query;` and assigns `undefined` to the subclass's
own static at class definition, shadowing the inherited function that `forTenant` itself has to reach.
**Observed** in the step 0c probe of 2026-09-15 against the real `BaseModel` of `@adonisjs/lucid`
22.4.2 under TypeScript 5.9.3 and sol's flags: eighteen `declare static <name>: never` lines on a class
extending `BaseModel` compile with exit 0, eight unscoped calls on a subclass are type errors exactly
where planted, the emitted class body is empty, and at runtime `Customer.query === BaseModel.query` is
true; the narrowing survives the mixin form `compose(CustomerSchema, TenantPlane)` that the step 0c
decision on the audit's finding 4 makes the default authoring shape; and a stub
`forTenant(scope).query(Customer)` typechecks
because `never` is assignable to the interface's method type, so the class still satisfies
`LucidModel`. The `never` lines live on whichever class ISO-01 settles on as the mark of a per-tenant
model on the shared plane, the per-tenant base class or the mixin's per-tenant form; a platform-scoped
model keeps its statics, because ISO-01 says it carries no per-tenant rows. ISO-01 settled it on
2026-09-15: the per-tenant base class is `TenantBackofficeModel`, which the anchors below already
named, and the mixin's per-tenant form is `PerTenantBackofficePlane`, both listed in `03-abi.md`'s
`/models` row. The list is closed by a
derivation over Lucid's own surface, which is the catalogue's seventh construct in shape but runs at
spec time rather than at boot, so it observes rather than forces: a spec reads
`Object.getOwnPropertyNames(BaseModel)` at runtime and the keys of `LucidModel` at the type level, and
requires every name to be one of three things, narrowed in this block's list, allowlisted with a
written reason as a static that reaches no row (the `boot`, `before` and `after` registrars, the
`$`-prefixed column and hook helpers, and the table and connection declarations, the exact set read
from the installed interface when the spec is written), or a function intrinsic (`length`, `name`,
`prototype`); a name in none of the three is a red spec. The compiler cannot see a missing `declare`,
so an emit scan, `check-emitted-statics.mjs`, walks sol's compiled models output and is red on any line
matching `^\s*static (query|find|findOrFail|create|all|...)\s*;` over the full list and on
`^\s*static (plane|scope)\s*;`, and walks the source and is red on a `static <name>: never` line for a
listed name that does not begin with `declare`. The scan runs over sol's own output; a host's model
that shadows `plane` is caught by the adapter's total read of `model.plane` under ISO-01, not here.

*Why the pattern becomes inexpressible.* There is no unscoped spelling. The 45 blind sites become 45
compile errors, and the twenty reachable ones become twenty places where somebody has to write which
tenant they meant. A method Lucid adds in a future version arrives already unavailable, rather than
arriving outside a regular expression nobody updates.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): "there is no unscoped
spelling" is true of the model statics and of nothing beside them. Lucid and knex offer paths that are
not static calls and that the narrowing to `never` therefore never sees: a raw builder over
`db.from(qualifyBackofficeTable(schema, name))`, a `.withSchema(` call, `.knexQuery`, `rawQuery(`, and a
relationship load through `.preload(`, whose query Lucid builds from the related model class at runtime
inside its own query builder. The audit counted 144 such lines in the old tree's production sources, and
two `.preload(` sites onto backoffice models, at `packages/core/src/services/webhook_service.ts:363` and
`packages/admin/src/controllers/webhooks_controller.ts:182`, were **Observed** again while this
correction was written. So the honest statement of this block's reach is narrower than its sentence:
ISO-02 closes the statics, and until ISO-12 lands the shared plane's boundary beside the statics is a
scan plus, on a host that has installed the backstop, the engine. ISO-12 is the block that gives the raw
and relation paths their choke, and ISO-09's default install is what turns the engine from an option a
host selected into the floor every host stands on unless it declined in writing.

**Corrected by the step 0c probe of 2026-09-15** (`AUDIT-2026-09-14.md`, finding 8 and roadmap step
0c): "a method Lucid adds in a future version arrives already unavailable" is false for a per-name
`declare` list, which is an enumeration in a type. **Observed**: a static the list does not name is
inherited from `BaseModel` and callable on the subclass, and the compiler reports nothing. What closes
the list is the derivation spec in the mechanism, so the true sentence is narrower: a method Lucid adds
in a future version arrives as a red spec naming it, and stays callable until somebody classifies it.
There is a spelling that delivers the original sentence, and it is recorded here rather than taken:
erase the static side, `BaseModel as unknown as` a bare constructor type of `LucidRow`, with the mixin
returning that constructor type intersected with `{ readonly plane: 'backoffice' }`. **Observed** in
the same probe: under that spelling `Customer.query()`, `Customer.find(1)`, `Customer.create()` and a
made-up `Customer.someStaticLucidAddsNextYear()` are all type errors without any name being listed, the
`@column` decorators and the instance row types survive, and the runtime is untouched; its costs are
that the class no longer satisfies `LucidModel`, so `forTenant` carries one cast inside the choke, and
that the generated schema class's `$columns` leaves the type. The per-name list plus the closing spec
is taken because it keeps `LucidModel` compatibility and `$columns`, which every other Lucid-facing
signature in this bundle assumes.

*Fail posture.* Compile failure. **Corrected by the step 0c probe of 2026-09-15**
(`AUDIT-2026-09-14.md`, finding 8): compile failure for a TypeScript call site `tsc` sees, and that is
the whole reach of the narrowing. It is type-level: **Observed**, at runtime
`Customer.query === BaseModel.query`, so a JavaScript caller, an `as any` cast and
`BaseModel.query.call(Customer)` reach the inherited method with nothing in this block in their way.
What stops them is the runtime backstop, which is not this block's mechanism and is named here so
nobody reads "compile failure" as "unreachable": `08-scope.md`'s SCP-04, whose scope-minted
transaction is the only client `forTenant` accepts and whose connection-name check the adapter runs on
the `options.client` path, and the connection-identity seal `seal.connection_identity` that section 1
lists and `09-isthmus.md` registers. The instance path, `save`, `delete`, `refresh` and the relation
queries, is narrowed by no static spelling at all, **Observed**: `await c.save()` and
`await c.delete()` compile on an instance of the narrowed class. Relation queries are covered by
ISO-12's boot-registered hooks; `save`, `delete` and `refresh` on an instance are covered by the engine
backstop ISO-09 installs by default and by nothing else, so on a host that declined the backstop in
writing they are covered by nothing, and this block says so rather than letting its first two words
say otherwise.

*Mutant.* Call `BillingCustomer.find(id)` directly: type error. Null mutant:
`BillingCustomer.forTenant(scope).find(id)` compiles. **Extended by the audit of 2026-09-14**
(`AUDIT-2026-09-14.md`, finding 8) **with the emit mutant, Observed in the step 0c probe of
2026-09-15**: drop `declare` from the eighteen lines and leave everything else as it was. `tsc` exits 0
with the same diagnostics at the same places, so the compiler cannot tell the mutant from the original;
the emitted file carries `static query;`, `static find;`, `static findOrFail;`, `static create;` and
`static all;` as own properties; at runtime `typeof CustomerMutant.query` is `'undefined'`, a direct
call throws `CustomerMutant.query is not a function`, and the sanctioned `forTenant` route throws too,
because the emitted own property shadows the inherited function the route reaches through the class.
The compiler is not the guard for this mutant; `check-emitted-statics.mjs` is, and its `--self-test`
plants exactly this twin and asserts red. Derivation mutant: remove one name from the `never` list, or
hand the spec, which is pure over its inputs per `19-verification.md`'s VRF-02, a `BaseModel` with one
extra function-valued own property; the spec goes red naming the name. Null mutant for both: the
shipped list against the installed `@adonisjs/lucid` is green, and the `declare` form's emitted class
body is empty.

*Guard.* The compiler is the mechanism. The source scan survives as a **second** control with a
changed job: it now reports the count of `acrossTenants` uses, per ISO-03, rather than hunting for
unscoped queries it cannot see. **Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`,
finding 8) **and by the step 0c probe of 2026-09-15**, because the compiler is the mechanism for the
type-level claim and for nothing else here: `check-emitted-statics.mjs`, with a `--self-test` that
plants the `declare`-less twin and the plane shadow and asserts both red; the derivation spec
`lucid_static_surface.spec.ts`, which classifies every own property of `BaseModel` and every key of
`LucidModel` and fails on an unclassified one; and the emit fixture `20-execution.md`'s wave 4 lists
as acceptance, which is the same scan run against the wave's build output rather than against a
fixture. The runtime backstop the fail posture names is guarded where it lives, in SCP-04 and in the
seal's Isthmus row, not here.

*Anchors.*
- `constraint` `packages/sol/src/models/tenant_backoffice_model.ts` must contain `declare static query: never`
- `brand` `packages/sol/src/models/tenant_backoffice_model.ts` must contain `ActiveTenantScope`
- `scan` `scripts/check-emitted-statics.mjs` must contain `declare static`
- `spec` `packages/sol/tests/@guarantees/isolation/unit/lucid_static_surface.spec.ts` must contain `Object.getOwnPropertyNames(BaseModel)`

*Additive or breaking.* Breaking at 117 sites across seven packages and two demo applications. This
is the single largest mechanical change in the bundle and `20-execution.md` sequences it after the
crosswalk, because both touch the same files.

**ISO-03. A cross-tenant sweep is a different call, and it is counted.**

*Statement.* A genuine cross-tenant read uses `Model.acrossTenants(reason)`, which returns the
unfiltered builder. The reason is a required string. **Extended 2026-09-15, by the panel over the
audit's step 0b**, because ISO-12 cited a marker this block never defined: the builder
`acrossTenants` returns carries a module-private marker, a `unique symbol` property minted inside
`acrossTenants` and nowhere else, which is how ISO-12's relation hooks tell a declared sweep from a
query that forgot its scope. **Retired 2026-09-16** by the cross-tenant review, with the reason in the
extension at the end of this block: the platform read transaction `acrossTenants` now takes carries the
same signal as its brand, so the marker, its mechanism sentence, its mutant field's second sentence, the
guard field's clause about the marker's cast spelling and section 5's marker bullet describe a construct
that is not built; ISO-12's statement, which refuses a relation query whose builder lacks the marker,
reads the client's brand instead under ISO-12's extension. The mutant field's first sentence, the ledger
ratchet, stands.

*Altitude.* Replaces `// backoffice-scope-exempt: <reason>`, a comment, which
`00-foundation.md`'s discipline rule 10 says is not a control.

*Mechanism.* A method whose presence is a value in the source rather than a comment in the trivia, so
it is countable, greppable, and visible to the compiler. `check-backoffice-sweeps.mjs` records the
count and fails when it rises without a matching entry in a declared ledger, which is the ratchet
pattern the coverage floors already use. The marker is the catalogue's brand construct on the
builder: minted in one function, read by ISO-12's hooks, fabricable by a cast and by nothing else,
and no scan here reads that cast yet: ISO-11's `check-no-rls-brand-cast.mjs` gains the marker's
fabrication spelling as a subject when the marker lands, the way ISO-09 widened it to its own brand,
and until then the cast is a code-review event, which is the honest weak form.

*Why the pattern becomes inexpressible.* An exemption cannot be added by writing a comment, and it
cannot be added silently because the count moves.

*Fail posture.* CI failure on an unrecorded increase.

*Mutant.* Add an `acrossTenants` call without a ledger entry. Remove the marker from the returned
builder: inside tenant A's open scope with a row of tenant B present, section 5's marker bullet goes
red, because ISO-12's hook then filters the declared sweep to A's rows (added 2026-09-15).

*Guard.* The scan, plus a mutant in the corpus; section 5's marker bullet,
`across_tenants_sweep.spec.ts` in the fault-injection tier; and ISO-11's cast scan once it carries the
marker's spelling.

*Anchors.*
- `constraint` `packages/sol/src/models/across_tenants.ts` must contain `trx: PlatformReadTransaction`
- `spec` `packages/sol/tests/@guarantees/isolation/integration/across_tenants_sweep.spec.ts` must contain `acrossTenants`

*Additive or breaking.* Breaking for the current exemption comments, of which the delivery sweep in
`webhook_service` is the known one, and it leaves with the webhooks satellite anyway.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The
signature becomes `Model.acrossTenants(trx, reason)`, where `trx` is ISO-13's
`PlatformReadTransaction`, minted by an open `08-scope.md` SCP-05 session and by nothing else, and the
reason stays required. The report the review validated asked for exactly this, in its list of what not
to do: no `acrossTenants` without a platform session. Two things change with it. First, the sweep
acquires what it lacked: a principal, a grant and a horizon, which are the session's, and a door
through the engine, which is ISO-13's; before this extension `acrossTenants(reason)` carried a reason
and nothing else, and on a host with ISO-09's default backstop it read zero rows (section 2c).
**Observed** by the review's type probe: `acrossTenants` refuses a raw Lucid transaction, a
`ScopedTransaction`, the unattributed write transaction, the session itself, and a raw transaction with
the session attached at runtime through `Object.assign`, requires the reason, and accepts the platform
read transaction with no cast; a double cast still fabricates the brand and compiles, which ISO-11's
cast scan covers once it carries this brand's spelling. Second, the first bullet of section 5 that
names the marker, and this block's mutant, assumed a sweep that reads both tenants' rows inside tenant
A's open scope. Under the default backstop that assumption was unreachable, since the tenant claim is
the only claim such a read carried; the corrected spelling runs the sweep inside a platform read
transaction, which is its own transaction and never carries a tenant claim.

**The marker is retired, the same day** (panel 1 of the review). Once `acrossTenants` can only be given
a platform read transaction, the transaction's brand says everything the marker said: ISO-12's relation
hooks read the query's client, and a client carrying the platform read brand is a declared sweep by
construction. A marker set beside that brand would say the same thing twice and could only ever
disagree with it, and the mutant above, "remove the marker", could no longer go red, because the hooks
admit the query by its client whatever the builder carries. So `ACROSS_TENANTS_MARKER` is not built,
the mutant is replaced by "hand `acrossTenants` a client without the brand", which the compiler refuses
(observed) and a cast turns into a scan hit, and the anchor that named the marker names the signature
instead. The ratchet, the ledger and the count this block exists for are unchanged, and
`across_tenants_sweep.spec.ts` keeps its subject: a sweep in a platform read transaction reads both
tenants, and the same builder on a scoped client reads one.

Breaking for every `acrossTenants` call, of which the old tree has none because the method is this
bundle's, and for the webhook delivery sweep in the webhooks satellite, which acquires a system session
and a ledger line. The adapter's explicit-client branch, which `08-scope.md`'s SCP-04 seals, admits the
platform read transaction by its brand under that block's extension of the same day, since otherwise
it would refuse every sweep for carrying no tenant scope.

**ISO-04. The tenant plane's read-only firewall is reachable.**

*Statement.* `tenant_adapter.ts:102` refuses a write when an untrusted plugin scope is active. That
control is live, correct, and evaluates a predicate that is false at every production call, because
`pluginScope.run` has zero call sites. Sol arms it.

*Altitude.* Not this document's altitude. It is named here because the control lives on this plane
and a reader of `06` needs to know it is inert, and `10-platform.md` owns the fix.

*Mechanism.* See `10-platform.md`.

*Additive or breaking.* See `10-platform.md`.

**ISO-05. Which relations must carry row-level security is derived from the scope declarations and the
active driver, and is never written a second time.**

*Statement.* A plane is a logical axis, not a physical place. Which schema, which database, or which
shared table a plane's rows land in is the driver's answer, and that is why the engine-level backstop
under a plane cannot be a property of the plane alone. The isolation driver contract therefore
carries a required member `protection: Record<(typeof ISOLATION_PLANES)[number],
PlaneProtectionPolicy>`, where the policy is a discriminated object: `{ backstop: 'schema' }`,
`{ backstop: 'database' }`, `{ backstop: 'row-scope' }` and `{ backstop: 'none', reason }`.
`schema-pg` answers `schema` for the tenant plane, because PostgreSQL enforces that boundary.
`rowscope-pg` answers `row-scope` for the same plane, because under that driver there is no schema
wall at all: `core-06-tenancy-and-connections.md` finding 14 says it in those words, that the tenant
boundary under `rowscope-pg` is a query-shape convention with no structural backstop unless the
operator separately enables RLS. Both answer `row-scope` for the backoffice plane, whose backstop is
the `rls-backoffice` bundle's migration, and `none` for the central plane, which carries platform
rows and no per-tenant rows. That last clause is about the central **plane** and not about the
central **schema**: under `rowscope-pg` the tenant plane's rows physically live in the central
connection and schema, which is what demand 18's anchor means when it says the probe runs against
`config.centralConnectionName` and `centralSchemaName`. The protected set is then derived twice from
the same declarations and the two results are compared: at boot,
`deriveProtectedRelations(registry, driver)` over the models that registered by extending a sol base
class (corrected by the audit's step 0b on 2026-09-15: over the models that registered at ISO-01's
registration choke, whether they extend a sol base class or compose a plane mixin, because a
mixin-composed model never extends a sol base class), filtered to the planes the **active** driver
declares `row-scope` for and whose `installedBy`
migration, from ISO-09's `PLANE_ROW_SCOPE`, the host has actually applied, read from the applied-migration
ledger rather than from configuration; and at CI time, by ISO-01's discovery scan, which walks source
rather than the import graph. Core today takes that list from a configuration array instead, checks
it is non-empty through `assertRowScopeTablesDeclared`, and reads it only when
`isolation.driver === 'rowscope-pg'` and `isolation.rowScopeRls === true`, so the list and the models
are two statements of the same fact that nothing compares.

*Altitude.* Replaces the per-table decision to add a name to a list, which is the decision that gets
skipped for the table added in a hurry. It replaces the second declaration of a model's scope axis:
`21-demand-coverage.md` names this ordering constraint directly, that a declarative RLS list for the
shared plane is the engine-level half of the declaration ISO-01 already requires, and that landing them
apart means declaring the axis twice. And it replaces per-call-site knowledge of which planes a given
driver puts behind a wall, which today is knowledge nobody wrote down and which an earlier version of
this block got wrong by writing the tenant plane's backstop as `schema` for every driver.

*Mechanism.* Boot-time derivation, the catalogue's seventh construct, with the first construct under
it and a source scan beside it. `protection` is a **required** member of the driver contract, so a
driver cannot be admitted without answering for every plane, and its type carries no `undefined`
member, so "I did not decide" has no spelling; that is the catalogue's eighth construct applied to a
required field, and it matters because `FINDINGS.md` F66 records the live consequence of the opposite
choice, where `assertConnected` is optional on the current driver interface and a third-party driver
that omits it silently loses a fail-closed check. Requiredness on the contract is also the only half
that reaches a driver a host registers at runtime through `IsolationDriverRegistry`, which a `Record`
over sol's built-in names structurally cannot; the registry's `assertShape` gains the member as a
registration-time shape check, which is discipline rule 4's boot-time half. The `Record` is keyed on
the closed plane array, so a fourth plane is a compile error in every driver in the same build. The
scan is ISO-01's existing walk over source, widened to derive the same set independently, so the two
subjects are computed from different inputs and can be compared rather than confirming each other.

*Why the pattern becomes inexpressible.* A host cannot list a relation for RLS that no model
declares, because the configuration array is gone rather than reconciled, and a model cannot declare
per-tenant scope on a plane whose backstop the active driver declares and the host has installed
without entering the probe's subject. The two places core lets the two statements disagree, a
configuration array and a driver flag, both stop existing. A driver that answers for two planes and
forgets the third does not compile. What this does not force is completeness of the boot-time half on
its own: a boot derivation sees only the models the application imported, which is why the CI scan
over source is the second half, and why the fixture asserts the two sets are equal rather than
asserting either one alone. That comparison is a property of sol's own build. A published-library
host runs neither scan, and section 6 records it.

*Fail posture.* The derivation is total over the declarations and cannot itself fail. Three states
downstream of it do. A derived relation with no policy is a boot failure through ISO-06. A disagreement
between the boot set and the scan set is a CI failure naming the model that did not register. And a
plane the active driver declares `row-scope` for, whose `installedBy` migration the ledger says is
applied, that derives **zero** relations is a boot failure naming the plane: that is the predicate
`assertRowScopeTablesDeclared` enforces after ISO-05, and it is the reason the function survives the
change rather than being published as a name with no subject. The derived count per plane is also
emitted every boot as `guard.rls_protected_set`, a registered guard under discipline rule 6, so an
empty subject and a fully protected one are two observable states rather than the same silence, and
the doctor reports the planes whose backstop is declared and whose migration is not applied.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1, as a consequence of the
default install): the third state above was written for a world in which a host applied the backoffice
backstop by choice, so an installed plane deriving nothing meant a host that chose a wall and put nothing
behind it. Under ISO-09's default install every fresh `schema-pg` and `database-pg` host applies the
backoffice plane's migration before it has declared a single per-tenant model, because the per-tenant
backoffice relations this bundle names are all satellites' and a host boots sol before it installs one.
An installed backoffice plane deriving zero relations is therefore the state of every host on its first
boot, and failing that boot would fail every install. On the backoffice plane the empty set on an
installed migration is not a boot failure: it is `guard.rls_protected_set` emitting a count of zero and
a doctor line reading the plane as armed with no per-tenant relation declared, which are two observable
states and not a silence. The boot failure keeps its subject where it was always meaningful, the tenant
plane under `rowscope-pg`, whose installed backstop deriving zero relations means a multitenancy host
with no tenant model at all, and that is still the predicate `assertRowScopeTablesDeclared` enforces.
What does become a boot failure under the default is the opposite state: a backoffice plane whose
`installedBy` migration the ledger says is **not** applied, on a host whose configuration does not carry
ISO-09's decline flag, refuses to boot naming the migration id and the flag, so the weaker posture is
chosen in writing or not at all.

**Corrected 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`): "the
per-tenant backoffice relations this bundle names are all satellites'" is false of the old tree, which
creates both of sol's chain tables, `tenant_audit_logs` and `worm_ledger`, in the `backoffice` schema
with a tenant column, the first behind a model that extends `BackofficeBaseModel`
(`_evidence/review-2026-09-16/old-tree/RESULT.md`, section 8). `13-audit-worm.md`'s WRM-11 and its
section 8 decision 11 keep them there as per-tenant shared-plane relations sol owns, so a fresh host's
derived set carries two relations from its first boot and is not empty. The re-scoping above is
therefore unnecessary rather than wrong, which is what section 6's bullet on the default install
predicted.

**Corrected again 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`): the reason the correction above
gave for keeping the re-scoping was that it "covers a host that has not yet run sol's own migrations",
and no such host reaches this branch. The branch's own predicate requires the plane's `installedBy`
migration to be applied, and a host that has not run sol's migrations has not applied it, so that host is
governed by the opposite rule four lines earlier, the one that refuses a boot whose ledger lacks the
migration and whose configuration lacks the flag. `13-audit-worm.md` lands WRM-11 in the same change as
ISO-09's default install and never after it, so an applied backstop implies the chain tables exist and
the derived set is at least two. The re-scoping is therefore kept on a reason that names a host this check
cannot see, which is the reachability question `00-foundation.md`'s discipline rule 8 asks of every guard:
a control can have a spec, and the spec can fail when the control is removed, while nothing ever enters
the state the control reads. So the re-scoping is **withdrawn** and the third fail state stands for the
backoffice plane as it stands for the tenant plane, because after decision 11 the empty set means again
what it originally meant, a wall with nothing behind it. What the audit's correction was right about
survives as the ordering it implies and `20-execution.md` already carries: the chain tables land with the
default install, so no host is ever in the state the audit feared.

**And the withdrawal is honest only if it says what it did not buy, which this pass's own closing round
made it say.** The re-scoping was withdrawn because nothing enters the state it governed. The third fail
state it restores fires on the same predicate, an applied backoffice migration whose derived set is
empty, so by the same argument nothing enters that either: the withdrawal replaced an unreachable report
with an unreachable refusal, one paragraph after citing the reachability rule that condemns both. No host
is harmed in either direction and none is helped. What the branch is kept for is stated rather than
implied: it is a total read over ISO-05's derivation, and its subject is empty today because decision 11
made sol own two per-tenant shared-plane relations. If a later decision moves those relations off the
shared plane, or a driver derives them differently, the branch becomes reachable again on the day that
happens, and a total read that answers nothing is cheaper to keep than to rediscover. Written here as a
defence in depth with an empty subject, which is what it is, rather than as a control anybody relies on.

*Mutant.* Add a per-tenant model on the backoffice plane in a host that has applied the backstop
migration, create no policy for it, and boot: red, naming the relation. Second, on the completeness
half: declare a per-tenant model in a file the fixture application never imports, and the
boot-versus-scan equality goes red naming that model. Third, on the empty-set half: apply the
backstop migration for a plane and declare no per-tenant model on it, and the boot fails naming the
plane rather than passing over nothing. Fourth, on the driver axis, which is the one an earlier
version of this block would have failed: boot the same fixture under `rowscope-pg` with a per-tenant
model on the **tenant** plane and no policy, and the boot must fail; if the tenant plane's backstop
were written as `schema` for every driver, this passes. Null mutant: add a `platform` model on the
backoffice plane, which must not enter the subject and must not fail the boot; and the same
`rowscope-pg` fixture with the tenant policy in place boots green.

**Amended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): the third mutant stays as
written for the tenant plane under `rowscope-pg`, where it still goes red. On the backoffice plane
under the default install it is no longer a mutant, because it describes every host's first boot; the
observation there is a `guard.rls_protected_set` count of zero and the doctor's line, asserted
positively, and the mutant that replaces it is the one the default creates: a `schema-pg` fixture whose
applied-migration ledger lacks the backoffice plane's `installedBy` migration and whose configuration
lacks `acknowledgeNoBackofficeBackstop` must refuse to boot naming both, and the same fixture with the
flag set must boot and must show the flag on the doctor's report.

*Guard.* The compiler for `protection`'s totality over the plane array and for its requiredness on
the contract, the registry's `assertShape` for a driver registered as plain JavaScript, and one
integration fixture carrying the weight: for a three-model fixture the boot-derived set, the
scan-derived set and a hand-written expected list of exactly those three relations are asserted
equal, under both `schema-pg` and `rowscope-pg`, because the two drivers must derive different sets
from the same models and a fixture that runs on one driver cannot see that. The equality is between
two sets computed from different inputs, which is the point; asserting that the derived set contains
the declarations it was derived from is the same statement twice and is not a guard. A derivation
that silently returns nothing makes every assertion downstream of it vacuous, which is the failure
this whole cluster is an instance of, so the fixture asserts the subject positively and the boot
refuses an empty one.

*Additive or breaking.* Breaking for a host that declares the table list by hand. The derived set is
a superset of any correctly maintained list, so the breakage is a boot failure naming relations the
host had forgotten, which is the point. It is also breaking for a third-party driver, which gains a
required contract member and will not compile until it answers.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The report
the review validated asked for three things this block already had in code and nowhere in one place: a
table of what each plane's wall is under each driver, a rule for when a plane may be weak, and a gate on
the pair. The table is the `protection` record's literal content, and the record, being total over two
closed arrays, is what keeps it true; the rendering below is for the reader, and where it and the
record disagree the record wins.

| Driver | Tenant plane | Shared plane | Central plane |
|---|---|---|---|
| `schema-pg` | `schema`, a PostgreSQL schema per tenant | `row-scope`, installed by default under ISO-09, declinable only with `acknowledgeNoBackofficeBackstop` | `none`, no per-tenant rows |
| `database-pg` | `database`, a database per tenant | `row-scope`, as above | `none` |
| `rowscope-pg` | `row-scope`, not declinable, since the predicate is the whole wall | `row-scope`, as above | `none` |
| `sqlite-memory` | `none`, with the reason that it is a test driver with no engine | `none`, same reason | `none` |

Four cells of the report's version of this table describe two layers where there is one, and they are
worth naming so nobody copies them. The shared plane under `schema-pg`, `database-pg` and
`rowscope-pg`, written "Schema + RLS", "Database + RLS" and "Row predicate + RLS", is one schema for
every tenant under every driver, so its wall is the row policy alone. And the tenant plane under
`rowscope-pg`, written "Row predicate + RLS", is one layer, because under that driver the row predicate
is the RLS. Every `row-scope` cell above also holds only for a runtime role ISO-15 admits: a role that
is a superuser, `BYPASSRLS` or a member of the relations' owner passes through all of them. ISO-13
answers one more question per plane, whether a platform session may read the plane across tenants,
and that answer is not a column of this record: it lives in ISO-09's `PLANE_ROW_SCOPE`, as the
`platformReadClause` member that record's extension adds. It is yes on the shared plane, per relation
and under that relation's declared grant; no on the tenant plane under every driver, for the reason
ISO-09's extension writes; and not asked on the central plane, whose entry carries no row scope at
all. The rule for a weak plane is `00-foundation.md`'s discipline rule 7 as it stands, a flag attached
to a refusal in every environment and listed by the doctor, and not the report's "never in
production", which is the environment branch `11-config-boot.md`'s CFG-05 removed because it gave the
deliberate posture and the forgotten one the same running system everywhere tests run; a
`sqlite-memory` host chose its posture by naming the driver, and `16-health-doctor.md`'s HLT-04 now
lists every plane whose protection is `none`, derived from this record. The gate on the pair already
exists in three places: this block's `Record` over the plane array, ISO-09's conditional type that
refuses `row-scope` for a plane with no GUC, compiled by the audit, and ISO-06's boot refusal of
`row-scope` with `catalog: 'none'`.

**ISO-06. The catalog probe is published, and it runs on every boot that has a protected relation and a
driver that can answer.**

*Statement.* `probeRlsCatalog`, `assertRowScopeRlsPresent`, `assertRowScopeTablesDeclared` and
`RlsCatalogRow` are published from `/isolation`. Boot calls them through one entry whenever ISO-05's
derived set is non-empty, and the active driver's own declaration says whether it can answer. The
driver name enters that decision only as the key that selects the driver, never as a literal compared
at a call site, and `isolation.rowScopeRls` enters it nowhere. `ISOLATION_DRIVERS` is
`['schema-pg', 'database-pg', 'rowscope-pg', 'sqlite-memory'] as const` in `types/contracts.ts`, the
values `isolation.driver` accepts, with `schema-pg` the default. `catalog: EngineCatalogReader |
NoCatalog` is a second required member of the driver contract, where `NoCatalog` is
`{ catalog: 'none'; reason: string }`, so `sqlite-memory`, which has no `pg_class`, declares its
absence with a reason rather than being skipped by a condition somebody wrote at the call site, and a
host-registered driver has to answer the same question. `DRIVER_CATALOG` is a
`Record<(typeof ISOLATION_DRIVERS)[number], EngineCatalogReader | NoCatalog>` assembled from the
built-in drivers' own declarations, so a fifth built-in name added to the array with no driver behind
it is a compile error, and the record never becomes a second statement of what a driver already
declares. The pair is unconfigurable: a driver that declares `row-scope` for any plane and `catalog:
'none'` is refused at boot, naming both halves, because a row-scope plane whose engine cannot be
questioned is the state this cluster exists to make impossible. In the package sol replaces, all four
names are module-level exports of `services/isolation/rls_boot_probe.ts` with exactly one importer,
`providers/installers/isolation_wiring.ts`, gated twice, on `isolation.driver === 'rowscope-pg'` and
on `isolation.rowScopeRls === true`. For a `schema-pg` host, the package's headline topology, the
probe never runs, and no satellite can call it because none of the four names leaves the package.

*Altitude.* Replaces each satellite writing its own boot-time catalog read. `demands-conto-01` calls
a second probe the single most expensive duplication in the demand set, and it is right for a reason
worth stating: Conto is not widening a probe, it is the first caller of one. It also replaces the
per-host question of whether the probe applies, which core answers with a driver name and which has
nothing to do with whether a relation carries a policy.

*Mechanism.* Three constructs, one per half. The four names enter `/isolation`'s entry in the exports
map, which already carries a golden under `03-abi.md`'s ABI-01, so the publication is a golden diff
rather than a silent addition, and `03-abi.md`'s ABI-04 requires each name to carry a `@publishedFor`
tag naming its reason: a documented extension point for the three functions, and a type reachable
through a signature for `RlsCatalogRow`. Second, `catalog` is a required member of the driver
contract, the same construct ISO-05 uses on `protection` and for the same reason, with `DRIVER_CATALOG`
as the catalogue's first construct over the closed driver array on top of it, so the question "can
this engine answer a catalog query" is a declaration rather than a comparison against a driver name,
and the row-scope-implies-catalog pair is a boot-time derivation, the seventh construct, that makes
the inconsistent pair unconfigurable rather than acknowledgeable. Third, the call is the catalogue's
sixth construct, a single choke plus a source scan: `assertIsolationPreconditions(protectedRelations)`
appears once, as an unconditional statement at the top level of the provider's `boot`, and
`check-rls-probe-choke.mjs` is an AST scan whose subject is that call expression, its position **and
its sole argument**. The argument must be the identifier bound by `deriveProtectedRelations`'s
result, with no call, conditional, member access or spread between the binding and the argument. The
scan fails when the call is nested inside an `if`, a ternary or a `&&`, when the argument is anything
other than that identifier, when a second production module calls the assertion, or when the call is
absent. The set of entry-point barrels it does not count as callers is derived from the exports map,
not from a path substring, because a substring test on a path is the defect ISO-10 spends its altitude
on.

*Why the pattern becomes inexpressible.* A driver flag cannot switch the probe off, because the
probe's trigger is the derived set and the driver's own declaration. Re-adding the gate at the one
allowed call site is a CI failure rather than a review miss, and so is moving the gate into the
argument, which is the bypass an earlier version of this block left open and declared closed:
`assertIsolationPreconditions(config.isolation.driver === 'rowscope-pg' ? derived : [])` and
`assertIsolationPreconditions(derived.filter(() => config.isolation.rowScopeRls))` both leave the
call unconditional, singular and top-level, and both restore `isolation_wiring.ts:87-100` exactly.
They are red because the argument is in the subject. What the scan still cannot see is a source edit
inside `deriveProtectedRelations` itself, or a driver's own `protection` declaration changed to
`none`. Neither is silent: ISO-05's fixture asserts a positive non-empty subject under two drivers, and
ISO-05's fail posture turns an empty set on an installed backstop into a boot failure, so both edits
surface as a red gate or a red boot rather than as a green run over nothing. What this does not force
is a satellite choosing to call the published probe rather than writing a third one: publication
removes the reason to write it and the choke keeps sol honest about its own path, and neither can
reach into Conto's source. It also does not force a host to install the backstop, which is ISO-09's
`installedBy` and which section 6 states plainly.

*Fail posture.* Fail-closed, with no relaxed posture and no acknowledgement flag. A declared relation
without its policy fails the boot.

**Corrected 2026-11-07** (`WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md`), **twice over
and measured both times.** This paragraph used to continue "before
the provider's `start` phase installs the request macro, so no request reaches an unprotected relation
through a booted application". Neither half is true. The choke moved to provider `ready()` on
2026-11-06, because `@adonisjs/application` imports a host's models in `warmUp()`'s preloads, so
`boot` and `start` both run before any host model is registered and this verification's subject was
sol's own two chain relations and never a host's. There is no phase that both sees the registry and
precedes the listen: `app.start(cb)` awaits `warmUp()`, then `cb()`, which listens, and only then
`providersManager.ready()`, while `app.booted(handler)` runs its handler immediately once booted. So
the refusal lands AFTER the HTTP server is listening, and the window before it is at least four
serial database round trips, each bounded by knex's 60 second acquire timeout: requests can be served
in it, which is the opposite of what the deleted sentence promised.

The second correction is what happens at the END of that window, and it is root 1 of the round of
2026-11-07 (WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md). The move was recorded as "the refusal still takes the process down, since a throw here
rejects `app.start()`". Two lenses reproduced that being false against the real framework: the
rejection lands in the starter kit's `process.exitCode = 1` catch, and setting `exitCode` does not
exit while a listening socket holds the event loop open, so the measured result was a process that
kept answering requests, reported `isReady: false`, answered 200 on `/readyz` throughout, and had run
only the installers up to this one, leaving sol's own resolution-cache invalidation unarmed. The
provider's `ready()` now closes the server through `app.terminate()` and ends the process itself. The
residual cost is honest and named: a request served inside the window meets an unverified relation,
and the shape that closes it is the one `isolation_wiring.ts` carries, arming the derivation and
running it from the first tenant connection.

A driver declaring `catalog:
'none'` while declaring `row-scope` for a plane fails the boot. An earlier version of this block gave
that case a paired acknowledgement, `acceptNoEngineBackstop`, under discipline rule 7. It is deleted,
because rule 7 is for a posture a host can actually be in, and no host can be in this one: a driver
with no catalog reader declares no row-scope plane, so its derived set is empty by construction and
the branch is unreachable outside a fixture that forges the applied-migration ledger. A relaxed
posture for a state nothing reaches is a flag whose doctor check reports on nothing, which is the
shape this bundle exists to stop. If a future driver genuinely does row filtering without a queryable
catalog, the flag arrives with that driver, additively, and with a production path to point at.

*Mutant.* Wrap the call in `if (config.isolation.driver === 'rowscope-pg')`: the choke scan goes red,
naming the position. Pass `derived.filter(...)` instead of the identifier: the choke scan goes red,
naming the argument. Delete the call from `boot` while leaving the import in place: the reachability
spec goes red and the importer count does not move, which is why the scan reads the call. Then the
one that matters, because it is the one core would pass today: configure a `schema-pg` host with a
declared protected relation on the backoffice plane and drop that relation's policy. Boot must fail.
Under core this is green, since the driver gate is false and nothing runs. Null mutant, and it is not
optional here: the same `schema-pg` fixture with the policy in place boots green and the probe's
returned verdict for that relation is asserted `protected`, so a probe that answers not-found for
everything, or that was handed the wrong schema, fails the green case rather than passing as a boot
failure that looks like the red one.

*Guard.* The AST choke scan, with `--self-test` carrying five fixtures: the conditional call, the
filtered argument, the second caller, the absent call, and a clean tree. The `/isolation` golden diff
plus `check-abi-demand.mjs` green with the four names and their tags. A spec asserting the probe
actually executed for a `schema-pg` fixture, which is the reachability half: a spec that only asserts
the probe throws on a bad catalog stays green in a build where nothing calls the probe, which is the
state core is in. And a spec that a driver fixture declaring `row-scope` for a plane and `catalog:
'none'` fails the boot naming both halves.

*Additive or breaking.* Breaking, and the generated table should say so. The publication half lands
in `/isolation`, which is one of sol's seventeen entry points and already carries a golden, so the
four names change that golden and are reviewable under ABI-01 and ABI-05 rather than moving nothing. The
sentence in demand 18's ledger row about `/services` and `/internal` carrying no golden is a fact
about the package sol replaces, and `03-abi.md` deletes both entry points. Running the probe is a
behaviour change for a `rowscope-pg` host with `rowScopeRls` false, whose tenant plane is now a
declared row-scope plane with a derived subject, and for every `schema-pg` host that has applied the
backoffice backstop, both of which start being asserted at boot and can start failing there. Breaking
for a third-party driver, which gains a second required contract member.

**ISO-07. The probe answers for every relation it was asked about, and a relation it did not look at is
a different answer from one it looked at and found unprotected.**

*Statement.* `probeRlsCatalog` returns an `RlsCatalogReport` whose only accessor is
`verdictFor(relation): RlsVerdict`, a total function that answers `{ kind: 'not-found' }` by
construction for any relation it holds no row for. `RlsVerdict` is a discriminated object with three
members, `protected`, `unprotected` carrying the row that says why, and `not-found`, never a string
union. The relation kinds the query covers are `PROBED_RELKINDS`, a closed `as const` array with a
host override, bound into the query. Today the query at `rls_boot_probe.ts:117` reads
`WHERE n.nspname = ? AND c.relkind = 'r' AND c.relname = ANY(?)` and the function returns an array of
rows, so a partitioned parent, which is `relkind = 'p'` and which is where `ENABLE ROW LEVEL
SECURITY` and `FORCE ROW LEVEL SECURITY` apply, is absent from the result in exactly the way a table
with no policy is absent. A partitioned money table under a correct policy and one under no policy
are indistinguishable to the caller.

*Altitude.* Replaces the habit of reading an empty result as a pass, at every caller present and
future, and replaces per-caller knowledge of which relation kinds the query happens to cover. That
knowledge is not written down anywhere today, which is why nobody noticed it was `'r'` only.

*Mechanism.* A result object rather than an array, the catalogue's fourth construct, and the claim
has to be stated in the form that is actually true here. The object does **not** make
`if (report.verdictFor(r))` a compile error: TypeScript's always-truthy diagnostic fires on a
function reference or a regular expression literal, not on a call expression whose type is an object
union, and `00-foundation.md` section 5 records that there is no `strict-boolean-expressions` rule
anywhere in the config to catch it. An earlier version of this block asserted that compile error
twice, which is the field carrying the weight stating something false, and it is deleted. What the
object does force is two things a string union does not. A caller cannot write
`verdict === 'protected'`, because an object type and a string literal have no overlap and the
comparison is an error, so the shape of the value cannot be guessed from a habit. And a caller cannot
learn anything without reaching `verdict.kind`, which is consumed through a closed `switch` plus
`assertNever`, the catalogue's second construct, so a fourth verdict breaks every consumer that has
not decided what it means. The totality of `verdictFor` is the rest: there is no collection at the
call site whose emptiness could be read as a pass.

*Why the pattern becomes inexpressible.* There is no empty result to misread, because there is no
result collection at the call site: the report exposes a total function and the array it was built
from is not reachable. A caller that wants to ignore an unexamined relation has to write the
`not-found` branch and sign it. What is a runtime property rather than a compile-time one is that the
report was built over the relations that were actually requested; `verdictFor` cannot return
undefined, but a probe handed the wrong schema answers `not-found` for everything, which is why ISO-06's
null mutant asserts a positive verdict and not only a failure. And a truthiness test on the verdict
compiles, silently always true, which no construct available here forbids; the closed `switch` is
what makes it useless rather than what makes it impossible.

*Fail posture.* Fail-closed. `assertRowScopeRlsPresent` treats not-found as a failure by default,
because a relation that was declared and cannot be found is either a typo or a relation kind the
probe does not cover, and both are reasons to stop.

*Mutant.* The decisive one is the positive case, not the negative one, and an earlier version of this
block had it the wrong way round. Declare a partitioned parent under `FORCE ROW LEVEL SECURITY` and
run the probe: the boot passes and the verdict for that relation is `protected`. Restore
`relkind = 'r'` as a literal in the query and that spec goes red, because the declared relation now
answers `not-found` and not-found is a failure. The negative case, a partitioned parent with no
policy, fails the assertion both before and after the change, since an absent row is already a
not-found failure, so it proves the fix does no harm and proves nothing about the defect. Null
mutant: an unpartitioned table with a policy stays `protected`.

*Guard.* Those specs in the integration tier against a real PostgreSQL, with the positive
partitioned case named as the one whose red-ness is the proof. This has to be said plainly: the
defect cannot be reproduced against `sqlite-memory`, which has no `pg_class`, so a probe spec that
runs only in the unit tier is two paths indistinguishable in the environment where the check runs.
The tier is part of the guard, not an implementation detail of it. `PROBED_RELKINDS` is guarded here
rather than by the mechanism: a named constant with a host override does not stop anybody writing
`relkind = 'r'` into the query a second time, and what catches that is the integration spec above.
The compiler holds the vocabulary; the spec holds the binding.

*Additive or breaking.* Breaking under the recommended default of `['r', 'p']`, for a host whose
partitioned relations are unprotected today and whose boot passes today for that reason. It is
additive only if `PROBED_RELKINDS` stays `['r']`, which preserves the blind spot and is why section 7
recommends against it. The verdict a reader should carry is breaking, since the additive reading
depends on choosing the weaker default.

**ISO-08. The row type and the catalog projection come from one declaration, and the field that
distinguishes a role-restricted policy has a reader inside sol.**

*Statement.* `RLS_CATALOG_COLUMNS` is one declaration in the probe's module,
`services/isolation/rls_boot_probe.ts`, an object keyed by field name whose entries each carry the
SQL expression that produces the field and a type witness for what it produces. Its members are
`relation`, `rowSecurity`, `forceRowSecurity`, `scopeColumnNotNull`, `policyCount`, `policyRoles` and
`policyQuals`. `RlsCatalogRow` is
`{ [K in keyof typeof RLS_CATALOG_COLUMNS]: Value<(typeof RLS_CATALOG_COLUMNS)[K]> }` and has no
hand-written members, and the `SELECT` list is built by a function whose only input is that object,
so there is no second place a projection can be spelled. The projection is per policy rather than per
relation for the policy half, carrying `polname` beside `polroles` and the policy's qualifier
expression from `pg_policy` on the same `FROM` clause, and the relation's row aggregates them,
because a flat list of roles across every policy on a table cannot say which policy carries which
role. `assertRowScopeRlsPresent` reads `policyRoles`: a relation counts as `protected` only when at
least one of its policies grants a role the application's connection actually holds. The roles the
connection holds are a second declared read in the same module, `SELECT rolname FROM pg_roles WHERE
pg_has_role(current_user, oid, 'USAGE')`, issued on the same connection the probe runs on, at the
same boot phase, so the comparison has a named source rather than an implied one. Today the type
carries five hand-written fields at `rls_boot_probe.ts:10-22`, `table`, `rowSecurity`,
`forceRowSecurity`, `policyCount` and `scopeColumnNotNull`, while the query at `:106-119` counts rows
in the `pg_policies` view and never reads `polroles`, so a policy restricted to one role and a policy
that applies to everybody produce the same `policyCount`.

*Altitude.* Replaces adding a field to a type and remembering to add it to the SQL, in two files, for
every field anyone ever adds. That split is not a hypothetical failure mode here: it is where
`policyRoles` was lost.

*Mechanism.* A derivation, the catalogue's seventh construct applied at the type level rather than at
boot, and it is worth naming it correctly because an earlier version of this block called it the
first construct. A mapped type over `keyof typeof RLS_CATALOG_COLUMNS` does not force a member to
exist the way `Record<(typeof CLOSED_ARRAY)[number], V>` does; it derives, and the forcing is
one-directional: the row type cannot gain a member the declaration lacks. The other direction, that
the SQL keeps coming from the declaration, is held by the projection being built by a function whose
only argument is the object, plus the scan below, and not by the type. The mapping of
`polroles = {0}`, the public pseudo-role, onto the public case is part of the declaration rather than
left to each caller, so the two cases are distinguishable in the value. Giving
`assertRowScopeRlsPresent` the role comparison is what puts a production reader behind the field: a
column declared, projected, typed and consumed by nobody is the R4 shape this bundle exists to stop,
and publishing `policyRoles` for a consumer in another repository would have been exactly that.

*Why the pattern becomes inexpressible.* A field on the row that no expression feeds has nowhere to
come from, because the type is generated from the declaration's keys and there is no second place to
write a member. What the mapped type cannot forbid is an intersection written elsewhere,
`type Row = RlsCatalogRow & { policyRoles: readonly string[] }`, which compiles and reintroduces the
split, so the guard's scan covers that spelling rather than the block pretending the type covers it.
And one thing has to be said about the reader, because it is the eleventh form of the inert guard and
the whole reason this block exists: the comparison runs over every relation on every boot, but its
**discriminating** outcome, the one where the verdict changes, needs a relation whose only policy is
restricted to a role the application connection does not hold. A policy created without `TO` is
public, `polroles` is `{0}`, and the branch is satisfied for free. Sol ships no role-restricted
policy, so on a sol-only host the reader is total and never discriminates. The production path that
does enter that state is a satellite's migration, and it is a named one: Conto's invariant 91
compares the policy set against an allowlist of two deliberately role-restricted policies,
`conto_movement_integrity` and `conto_sweep_read`. So the field has a reader inside sol on every
boot, and it has a reason inside sol on a host that installed Conto. Stating it the other way, as
though sol alone exercised the branch, would be the same claim core made about `pluginScope.run`.

*Fail posture.* Compile failure for a consumer reading a field the declaration does not carry.
Fail-closed at boot when the projection cannot produce a declared column, since the query itself
fails and ISO-06's assertion propagates rather than swallowing it. Fail-closed when the roles read
returns nothing, which is treated as "no role held" and therefore no policy grants, rather than as
"every role held".

*Mutant.* Remove `policyRoles` from the declaration: `assertRowScopeRlsPresent`'s role comparison
stops compiling, inside sol, in sol's own build. Second: write the intersection spelling in a
production source and the scan goes red. Third, on the reader rather than on the type: create a
relation whose only policy is `FOR SELECT TO` a role the connection does not hold, and the verdict
must be `unprotected` rather than `protected`; that is the branch, and it needs a fixture that
creates the role, because sol ships none. Null mutant: add an eighth column to the declaration and
observe both the type and the `SELECT` carry it with no other edit.

*Guard.* A spec against a real database with two policies on one relation, one named
`conto_sweep_read` created `FOR SELECT TO <a sweep role>` and one created for everybody, asserting
that the aggregated `policyRoles` name the sweep role for the first and the public form for the
second, and that `policyCount` is two for both. Two paths, two statuses, which is the assertion the
current `policyCount` cannot make. Plus a scan for `RlsCatalogRow &` in production sources, and the
scan for a `SELECT` built anywhere but from the declaration, both over ISO-10's derived file set.

*Additive or breaking.* Breaking, though the type change on its own is additive: `RlsCatalogRow` is a
return value with no third-party constructor today, so gaining fields breaks no caller, but making
`protected` depend on the policy's roles changes the boot verdict for a host whose only policy grants
a role the application connection does not hold, and that host boots green today.

**ISO-09. Each isolation plane's GUC name, its setter and its migration are one declaration, and a
row-scope read cannot be reached without going through the setter.**

*Statement.* `PLANE_ROW_SCOPE` is a `Record<(typeof ISOLATION_PLANES)[number], PlaneRowScope>` where
`PlaneRowScope` is `{ rowScope: true; guc: string; set: GucSetter; installedBy: MigrationId }` or
`{ rowScope: false; reason: string }`. It answers a different question from ISO-05's `protection` and the
two cannot drift, because they are tied by their types rather than by a convention: `protection` is
the **driver's** answer to whether a plane sits behind a wall and of what kind, and `PLANE_ROW_SCOPE`
is the **plane's** answer to which GUC, which setter and which migration, for the planes that can
ever be row-scope at all. A driver's `protection` is typed so that its `row-scope` member is
assignable only for a plane whose `PLANE_ROW_SCOPE` entry is the first member, which is a mapped
conditional type over the same closed array, so a driver cannot put a plane behind an RLS wall that
owns no GUC. The tenant plane carries `app.tenant_id`, the backoffice plane carries
`app.backoffice_tenant_id` with the `rls-backoffice` bundle's migration id, and the central plane
carries the second member with its reason, so totality does not fabricate a GUC for a plane that has
none. Whether the tenant plane's entry is armed on a given host is the driver's answer and not this
record's: under `schema-pg` it is inert, under `rowscope-pg` it is the boundary. `DEFAULT_RLS_GUC`
and `DEFAULT_BACKOFFICE_RLS_GUC` are published names reading from that record. The setter is also the
only mint of `RowScopeBound<Plane>`, a brand with a private constructor minted after the plane's
row-scope precondition has been established, which under a driver that declares `row-scope` for the
plane means after the `SET LOCAL` statement has run and under a driver that declares a schema or
database wall means nothing was required. `forTenant` on a plane whose `PLANE_ROW_SCOPE` entry is the
first member requires that brand. That requirement is a compile-time property of the plane and not of
the host's driver, because a signature cannot vary with a runtime config value, and the honest
consequence is written in the field below. Today `DEFAULT_RLS_GUC` is a const at
`services/isolation/rls.ts:29` carried in the root golden, the backoffice name exists only as a
literal inside a migration stub at `stubs/migrations/enable_rls_backoffice_isolation.stub:45`, there
is no `withBackofficeRls` beside `withTenantRls` at `rls.ts:135`, and nothing in the package sol
replaces ever sets that GUC. Applying the backoffice bundle therefore makes every backoffice read
return zero rows, fail-closed and silent.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): `installedBy` was written
as the id of a migration a host applied if it chose the `rls-backoffice` bundle, which is the old tree's
posture at `configure.ts:114`, where `'rls-backoffice'` sits in `OPT_IN_BUNDLES` behind
`--with=rls-backoffice` and `postPublishRls` fires only for `selectedCore.includes('rls')` at
`configure.ts:612`, all three **Observed**. That posture is inverted: decided 2026-09-15 under the
audit roadmap's step 0b, by the orchestrator under the user's delegation, taking finding 1's
recommendation and reversible, with the opt-in bundle just named as the alternative kept visible. The
backoffice plane's entry gains
a third question beside the GUC and the setter, `declinable: { flag: AcknowledgementFlag } | { declinable:
false; reason: string }`, where `AcknowledgementFlag` is the config type's own keys that begin
`acknowledge`, so the record can only name a flag the configuration carries. The backoffice entry
answers `{ flag: 'acknowledgeNoBackofficeBackstop' }`; the tenant entry answers `declinable: false` with
the reason that under `rowscope-pg` the row predicate is the whole boundary and a host cannot decline
the only wall it has. Sol's own configure step then puts the `installedBy` migration of every plane the
built-in PostgreSQL drivers declare `row-scope` for into the host's migration plan without being asked,
which for the backoffice plane is every `schema-pg`, `database-pg` and `rowscope-pg` host: finding 1's
recommendation named the first two, and the step 0b decision of 2026-09-15 took it for all three
built-in PostgreSQL drivers, since all three answer the same
for the shared plane; ISO-05 spells that answer out for two of them and the third, `database-pg`,
answers it for the same reason, one shared schema on one connection whatever the tenant plane's wall
is. The tenant plane's migration joins the plan for `rowscope-pg` alone, selected at configure time as
the driver is today. At boot, a plane whose entry is the first member, whose active driver declares
`row-scope`, and whose `installedBy` migration the applied-migration ledger does not carry, refuses to
boot naming the migration id and the flag its entry names, unless that flag is set in the
configuration; with the flag set, the plane runs on the type, ISO-12's choke filter and the scan alone,
and `16-health-doctor.md`'s doctor lists the flag. This is not the `acceptNoEngineBackstop` ISO-06
deleted: that flag acknowledged a state no host could reach, and this one acknowledges a state every
host can, which is the difference discipline rule 7 turns on. The plane migration itself carries the
plane's schema name and GUC from the declarations ISO-10 renders and no table list, because the
hand-written `TABLES` array the old stub tells the host to edit at
`enable_rls_backoffice_isolation.stub:31-42`, **Observed**, is the axis declared twice that ISO-05
exists to prevent; its applied-ledger row is the fact the boot's refusal and ISO-05's filter read, and
per-relation `ENABLE` and `FORCE ROW LEVEL SECURITY` and the policy travel with the migration that
creates each relation, which after this change every satellite writes against a backstop it can assume
is present. What else that migration does on a host with no relation yet is section 7's seventh item.

*Altitude.* Replaces one const per plane written wherever somebody happened to need it, and it
replaces the question nobody asked about the second one, which is whether anything sets what the
policy reads. A name and a setter are one fact, and core stores them in two files of different kinds,
one of which is a template. It also replaces the per-call-site discipline of remembering to open a
scoped transaction before touching a row-scope plane.

*Mechanism.* Three constructs. The catalogue's first, `PLANE_ROW_SCOPE` over the closed plane array,
so a plane with a GUC name and no way to set it does not compile and a fourth plane fails the record
in the same build. The catalogue's third, the brand with a private constructor, which is what makes
provenance non-structural: the value's type says the setter ran, and nothing but the setter can
produce it. And the catalogue's sixth, the setter as the single choke, with
`check-rls-scope-choke.mjs` asserting one mint site for each plane's brand and
`check-no-rls-brand-cast.mjs` covering the fabrication spellings, which is ISO-11's scan widened to this
brand rather than a second one.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): a fourth construct, the
catalogue's seventh, at configure time rather than boot time. Which migrations sol's configure step
puts into the host's plan is derived from `PLANE_ROW_SCOPE` and the built-in drivers' `protection`, and
it enters the plan through `22-manifest.md`'s MFT-01 resolver as sol's own entries rather than through
a second publication path, so there is no bundle table in which the backoffice migration could sit on
the opt-in side, which is where `OPT_IN_BUNDLES` keeps it today. The decline is a member of the same
record, so the flag's name is written once and the boot refusal, the doctor line and the config type
are three readers of it; the type `AcknowledgementFlag` ties the record to the config type's keys, so a
flag the record names and the configuration does not carry is a compile error. Both type-level
constructs are standard TypeScript and neither was compiled here; section 6 says so.

*Why the pattern becomes inexpressible.* A GUC name that nothing sets has no spelling, because the
plane that owns the name owns the setter in the same declaration, and a driver cannot arm a plane
that has no entry. The stub that creates the policy renders the name from the same record under ISO-10
rather than repeating it, so the three places core can disagree about `app.backoffice_tenant_id`
become one place that cannot. The unbound read is where the claim has to be weakened, and an earlier
version of this block did not weaken it: it said a read that bypassed the setter "has no spelling",
and two blocks later ISO-11 refuted it about the same brand. A cast fabricates either brand.
`{} as RowScopeBound<'backoffice'>` and `db.transaction() as unknown as RowScopeBound<'tenant'>` both
compile, and a mint-site scan counts constructor calls and sees neither. So the accurate claim is
narrower: the unbound read has no spelling **that survives CI**, because
`check-no-rls-brand-cast.mjs`'s subject is `as RowScopeBound`, `as RlsBoundTransaction` and
`as unknown as` over ISO-10's derived production file set. What none of this forces is the setter's
body: a setter written `async () => {}` satisfies the record, mints the brand, and leaves the policy
reading an unset GUC, which is why the integration spec below is part of the guard rather than a
nicety. It also does not force a host to apply the migration that creates the policy, which is
`installedBy` and section 6's bullet. And on a `schema-pg` host with no backoffice bundle the brand
requirement on the tenant plane is ceremony: the setter establishes nothing because there is nothing
to establish, and the reachable production paths for the brand are a `rowscope-pg` host and any host
that applied the backoffice backstop. Saying that plainly is cheaper than discovering it the way core
discovered `pluginScope.run`.

**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): two sentences above are
now narrower than the mechanism. "It also does not force a host to apply the migration that creates the
policy" stays true of the migration's application, since no type can run `migration:run`, and stops
being true of the posture: a host that has not applied it and has not set the flag does not boot, so the
state "backstop absent and nobody said so" has no spelling that survives boot. And "on a `schema-pg`
host with no backoffice bundle the brand requirement on the tenant plane is ceremony" stays true of the
tenant plane under `schema-pg` and no longer describes the default host, because the default host has
the backoffice backstop installed and the backoffice brand is therefore established by a real `SET
LOCAL` on every such host rather than on the ones that opted in. The reachable production paths for
`RowScopeBound<'backoffice'>` are now every PostgreSQL host that did not decline, which is the
reachability this block asked for and could not previously claim.

*Fail posture.* Compile failure for the pair, for a driver arming a plane with no entry, and for the
unbound read. CI failure for the cast. At runtime the posture is unchanged and fail-closed, since a
policy reading an unset GUC returns no rows; what changes is that the read path cannot be written
without the statement that sets it.

*Mutant.* Add a fourth plane to `ISOLATION_PLANES`: compile errors in `PLANE_ROW_SCOPE` and in every
driver's `protection`. Remove the backoffice entry's setter: compile error. Declare `row-scope` in a
driver's `protection` for the central plane, whose entry is the second member: compile error. Call
`BackofficeModel.forTenant(scope)` outside the setter's callback: type error, no brand. Write
`{} as RowScopeBound<'backoffice'>` in a production source: the cast scan goes red. Replace the
setter's body with a no-op: the compiler stays green and the integration spec goes red, which is the
whole reason that spec exists. Null mutant: change the backoffice GUC name in the declaration and
observe the rendered stub follows with no other edit.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): run sol's configure step
for a fresh `schema-pg` host and resolve its plan: the backoffice plane's `installedBy` migration is in
it with no `--with` asked for, and removing the plane's entry from the derivation's input takes it out
of the plan, which is the positive half. Boot a `schema-pg` fixture whose applied-migration ledger lacks
that migration and whose configuration lacks `acknowledgeNoBackofficeBackstop`: red, naming the
migration id and the flag. Set the flag: green, and the doctor's report carries the flag. Name a flag in
the backoffice entry that `SolConfig` does not carry: compile error. Null mutant: the same fixture with
the migration applied and no flag boots green and the doctor's report carries no flag line.

*Guard.* The compiler, the mint-site scan, the cast scan, and one integration spec against a real
PostgreSQL with the policy active: a row written inside `withBackofficeRls` is read back inside it
and is invisible outside it. A no-op setter turns that spec red in both directions. Plus
`guard.rls_guc_name`, which already exists on this plane, extended to the second GUC and given a
mechanism it does not have today: it reads each policy's qualifier expression from the catalog, which
is `policyQuals` in ISO-08's declaration and therefore comes back on the same boot query, and compares
the GUC named there against `PLANE_ROW_SCOPE`'s name, failing closed on disagreement. That covers two
cases with one control. The first is the host override the direction that nothing is hardwired
requires, where an override names a GUC no policy reads. The second is the more expensive one and the
reason the guard cannot rest on the override alone, since a guard reachable only when a host writes
an override is conditional rather than a floor: on an upgrade that renames the GUC in the
declaration, the already-applied policy still names the old one, the setter now sets the new one, and
every read on that plane returns zero rows, fail-closed and silent, which is precisely the failure
this invariant exists to end.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): three specs join the
guard. A configure-kit spec asserting the resolved plan for a fresh `schema-pg` host contains the
backoffice plane's migration, a boot spec asserting the refusal names both the migration id and the flag
and that the flag alone turns it green, and a doctor spec asserting the flag appears on the report when
set and is absent when not. The compiler covers the `declinable` member and the tie between the record's
flag name and the config type's keys.

*Additive or breaking.* Breaking. The published surface gains one const beside its sibling, which is
additive, but a host that installed a row-scope backstop must obtain its reads through the setter,
and after ISO-02 the only entry to those reads is `forTenant`, so this breaks with the same change ISO-02
already breaks. It also amends ISO-02's own mechanism, which Edit 4 below writes out, because an
implementer reading ISO-02's block alone would build `forTenant` with one brand and leave ISO-09's
inexpressibility claim without a call site to rest on.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): also breaking for every
`schema-pg` and `database-pg` host that boots today with no backoffice bundle, which after this change
either applies the migration sol's configure step now publishes or sets
`acknowledgeNoBackofficeBackstop`, and it fails the boot of a host with a declared per-tenant relation
and no policy, which the audit's roadmap step 4 calls the point.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The record
is written out once here, because the statement and two extensions have each named part of it. Its
first member, for a plane that can be row-scope, carries five questions beside its tag:

```ts
type PlaneRowScope =
  | {
      readonly rowScope: true
      readonly guc: string
      readonly set: GucSetter
      readonly installedBy: MigrationId
      readonly declinable: { readonly flag: AcknowledgementFlag } | { readonly declinable: false; readonly reason: string }
      readonly platformReadClause:
        | { readonly kind: 'admitted'; readonly claim: 'app.platform_session'; readonly functions: PlatformReadFunctions }
        | { readonly kind: 'refused'; readonly reason: string }
    }
  | { readonly rowScope: false; readonly reason: string }
```

The name is `platformReadClause` and not `platformRead`, because `platformRead` is already the static a
per-tenant model declares under ISO-01's extension, and two things under one name is the defect the
review renamed "capabilities" to "grants" to avoid. None of this type was compiled; the member is
design, like `declinable` before it. The shared plane answers `admitted`. The tenant plane, whose entry
is the first member too, answers `refused`, with the reason that a tenant's data is read one tenant
at a time through `08-scope.md`'s SCP-05 `enterTenant`, since a fleet read of tenant rows would exist
under `rowscope-pg` and not under `schema-pg` or `database-pg`, which is a capability that would change
with the driver. The central plane is the second member and is not asked, since it has no row scope.

The functions `PlatformReadFunctions` names are created by ISO-13's central-plane migration in wave 4,
and the two ledger relations they read by SCP-05's in wave 3, both rather than by this plane's
`installedBy` migration, in the central plane's schema and qualified with it, so they exist on every
PostgreSQL host whether or not it declined this plane's backstop, and a satellite's policy can name them
on a declined host as on a default one.

`guard.rls_guc_name` cannot find the claim's name in a policy's qualifier, because a rendered platform
policy names only the check function,
`(SELECT central.sol_platform_read_allowed('<grant>', '<relation>'))`; the review's run printed that
qualifier as `pg_policies` returns it. So the guard reads two more things in the same boot query, both
**Observed** to be readable by the runtime role in section K of that run [K6, K7]: the functions each
derived relation's platform policy depends on, through `pg_depend` from the policy to `pg_proc`, which
must all be members of `PlatformReadFunctions`; and, for each member, `prosecdef`, `proconfig` and the
body, so that the check function is a definer, every member carries `search_path=pg_catalog, pg_temp`,
and the claim function's body names the claim this record names. A renamed claim, a function that lost
its definer flag or its pinned path, and a policy that calls a function the plane did not create each
refuse the boot. That is section 7's decision 7 taken in its platform half, decided 2026-09-16: the
claim's name lives in one database object and the guard reads that object's body. The decision's other
half, moving the tenant GUC itself into a function, stays open, and the tenant policy ISO-14 renders
still names the GUC in its qualifier, where the guard already reads it.

**ISO-10. A file sol ships as a template carries no literal for a name the configuration owns, and the
scan's subject is derived from what the package compiles and ships.**

*Statement.* Migration stubs are rendered from the same declarations their readers use: the shared
schema name from `backofficeSchemaName`, the GUC from ISO-09's record.
`scripts/check-no-hardcoded-backoffice.mjs:84` today exempts a whole directory with
`rel.includes('/stubs/')`, and the file that exemption lets through is
`enable_rls_backoffice_isolation.stub:33`, `const SCHEMA = 'backoffice'`, while
`utils/backoffice_table.ts:22` and `probeRlsCatalog`'s `schema` argument both honour the
configuration. A host that renamed its backoffice schema gets policies created in `backoffice` and
queries issued against the configured name.

*Altitude.* Replaces reading each stub for literals, and, more to the point, replaces maintaining the
exclusion list. The defect is not in the stub. It is in a control whose subject is a substring test on
a path, which is the same shape as `scripts/check-backoffice-isolation.mjs:35`, the section 2 guard
ISO-02 replaces, whose subject is one method name.

*Mechanism.* Two halves, both mechanical. The template is rendered through the one function that
qualifies a shared-plane relation, which is the catalogue's sixth construct applied to the rendering
path. And the scan's subject is derived rather than filtered, which is the seventh construct applied
to the guard's own subject: it is the union of the sources the package compiles, taken from
`tsconfig.json`'s `include`, and the non-compiled assets the package ships, taken from
`package.json`'s `files`, which is where the stubs and templates are, **minus whatever
`tsconfig.json`'s `outDir` resolves to**, read from the same file rather than written as a path
literal. That subtraction is not tidiness. `files` resolves to build output as well as stubs, so
without it every source that legitimately carries the literal, starting with the default value behind
`backofficeSchemaName`, appears twice, once at its source path and once at its compiled twin, and a
declared exclusion keyed on the source path does not match the twin. The scan then goes red on a file
nobody wrote, on any run of `npm run check` that follows a build, and the cheap repair for that is an
exclusion on the build directory, which is a substring test on a path, which is the exact defect this
invariant spends its altitude on. Taking the subject from `files` alone, as an earlier version of this
block said, loses every source the current guard covers, and in a job that runs `npm run check`
before `npm run build` it can resolve to the stubs alone. Every remaining exclusion is a declared
entry with a written reason.

*Why the pattern becomes inexpressible.* What becomes inexpressible is not the literal, which is plain
text in a stub and always will be. It is the uncovered file **in sol**: a file sol ships or compiles
that the scan does not read has no spelling, because the subject is derived from sol's own manifest
rather than filtered by a path test somebody has to remember to update. A stub written tomorrow is
covered on the day it is written. What this does not reach is a satellite, and an earlier version of
this block claimed it did, in the words "the satellites inherit the property rather than the hole".
They do not. The subject is one package's `tsconfig.json` and one package's `package.json`, and a
scan derived from sol's manifest never opens Conto's tree, so `const SCHEMA = 'backoffice'` written
in a satellite's stub is exactly as unspelled after ISO-10 as before it. What sol can offer is the scan
itself, published with its subject-derivation taking the manifest as an argument, so a satellite runs
it over its own two files; making that a condition of the satellite ABI is the manifest surface's
work and this document does not own it. Demand 54's blast radius names the satellite half, and the
map note says so rather than the block implying reach it has not got.

*Fail posture.* CI failure.

*Mutant.* Put `'backoffice'` back into any stub: red. Then the guard's own mutants, which are the ones
this class of defect requires: plant one fixture file under `src/utils/` and one under `stubs/`, each
carrying the literal, and both must be found, because the current guard passes by not looking rather
than by finding nothing. And plant the literal in a compiled twin under `outDir` while its source is a
declared exclusion: it must not be counted, so the subtraction is itself watched rather than assumed.

*Guard.* `check-no-hardcoded-backoffice.mjs` with a derived subject and `--self-test` carrying the
three planted fixtures above, a negative fixture, and a case asserting the derived subject is
non-empty. Coverage rather than non-emptiness is the point: a subject that resolves to the stubs alone
is non-empty and blind, and a subject that resolves to zero files reports the same green as a clean
tree, which is a shape this bundle has already been bitten by once at the level of the probe.

**Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): the same scan carries
ISO-12's two patterns, `qualifyBackofficeTable(` and `.withSchema(`, over the same derived file subject,
with the choke's file and the stub renderer's file as the two declared exclusions carrying a written
reason, and with their own `--self-test` fixtures. The file subject is this block's and the pattern set
is this block's literal plus ISO-12's two spellings, so there is one scan over the shared schema's
spellings and not two, because a second scan over the same files would be the second statement this
block exists to prevent.

**A fifth literal use joined the pattern set on 2026-12-03, and it is here because sharing one scan
with ISO-12 had a cost nobody had measured.** The paragraph above is still the right arrangement and
the thing it got wrong is that two invariants can want two different rules at one SPELLING.
`qualifyBackofficeTable(` is ISO-12's pattern, so a module that legitimately qualifies by hand
carries a declared row for it, and five of sol's own modules do: the choke, the ledger writer and the
three renderers whose DDL a migration runs with no configuration to read. A literal schema handed to
that same call is not ISO-12's defect at all, it is this block's, and it was excused in all five
files by the rows written for the other one. Measured by planting, not derived: both renderers in
`src/audit/unpublished/immutability_trigger_ddl.ts` were given `qualifyBackofficeTable('backoffice',
table)` and the scan exited 0 over 535 files with the same summary line as a clean tree, because
`schema` needs a `:`, an `=` or a `"backoffice".` prefix and `quoted-schema` needs the schema quoted
the way the engine quotes it. So the set gains the name handed to sol's own qualifier as a literal
ARGUMENT, keyed on the first argument alone since the second is legitimately a relation name, and it
carries no exclusion row anywhere, because no legitimate caller in this package passes a literal
schema. The repair M13 of `_evidence/round-2026-11-03/kill-iso10-mutants.mjs` named for this was to
NARROW ISO-12's pattern instead, which would have removed three of those rows; that was declined,
because ISO-12's mechanism names the pattern and what it buys today is the ratchet that makes a sixth
hand-qualifying caller red, and the rows were only worth removing because they were blinding. The
mutant is un-withdrawn and points at the down renderer, whose statements no spec reads, so the scan
is its only oracle. **The same collapse one level out is what the exclusion table was repaired for on
2026-12-01**, an entry covering every pattern in the file it named; scoping an entry cannot separate
what one pattern id has merged, which is the part worth carrying.

*Additive or breaking.* Additive to the published surface. Behavioural for a new install's generated
migration only, since an applied migration is a table state this changes nothing about.

**ISO-11. `withTenantRls` hands back a transaction a Lucid model can bind to, and the type says the GUC
has been set.**

*Statement.* The callback parameter is `RlsBoundTransaction`, the intersection of ISO-09's
`RowScopeBound<'tenant'>` brand with Lucid's `TransactionClientContract`. The brand is sol's own and
carries the provenance; the intersection is what lets a model bind, and it is the half that puts an
`@adonisjs/lucid` type on a published signature. Today `rls.ts:40-42` declares `RlsQueryRunner` with
one method, `rawQuery`, and `:135-145` types the callback with it, while the runtime value is a Lucid
transaction client. A repository that wants `Model.query({ client: trx })` has to cast, which is the
`as any` class `resolveTenantRepository()` was built to kill, and `withContoScope` handing back
repositories already bound to the transaction is the whole structural argument for Conto's invariant
92.

*Altitude.* Replaces one cast per repository per call site. It also replaces something the casts hide:
today a repository bound to a transaction that never set the GUC is indistinguishable, at the type
level and at the call site, from one bound to a transaction that did.

*Mechanism.* The catalogue's third construct, a branded type with a private constructor, laid over the
real nominal type rather than beside it. A repository method that requires row scope takes
`RlsBoundTransaction`, and the only value of that type is the one the setter passes to its callback.
The intersection is what makes the model binding compile; the brand is what makes the provenance
non-structural.

*Why this is honestly weak.* A cast can still fabricate one. `as RlsBoundTransaction` compiles, and
nothing in the type system stops it, so this construct removes the reason to cast rather than the
ability. Naming the lint rules as the backstop, as an earlier version of this block did, was wrong:
`db.transaction() as RlsBoundTransaction` contains no `any` and no non-null assertion, the target is a
subtype of the source, and neither `no-explicit-any` nor `no-non-null-assertion` has anything to
match. What can see it is a scan, `check-no-rls-brand-cast.mjs`, over ISO-10's derived production file
set, looking for `as RlsBoundTransaction`, `as RowScopeBound` and `as unknown as`, which turns the
fabrication into a CI failure rather than a review miss and which is the same scan ISO-09 leans on. Put
the other way: this invariant makes the correct call the easy one and makes the incorrect one a red
gate, and it does not make the incorrect one unrepresentable. The second honest thing is
reachability, which the demand's own status makes worth stating: the production paths that construct
an `RlsBoundTransaction` are a `rowscope-pg` host, where the tenant plane is a row-scope plane, and
any host that applied a row-scope backstop and reaches it through the setter. On a `schema-pg` host
with no such bundle, `withTenantRls` has no caller and this type is inert, which is a fact about the
deployment rather than about the mechanism, and it is why the invariant does not have to land in this
wave.

*Fail posture.* Compile failure at the repository boundary, CI failure for the cast.

*Mutant.* Pass `await db.transaction()` to a repository method that requires row scope: type error.
Write `db.transaction() as RlsBoundTransaction` in a production source: the scan goes red. Null
mutant: the same call inside the setter's callback compiles with no cast. The first and third are
compile assertions, in the style the plugin surface already uses.

*Guard.* The compiler, the cast scan with its own `--self-test`, and an entry in `03-abi.md`'s ABI-03
allowlist, which is where this invariant's real cost sits and which section 7 puts to the user rather
than assuming, on a reading of ABI-03 that section 7 states is contested rather than settled.

*Additive or breaking.* Additive under `strictFunctionTypes`, since existing callbacks read only
`rawQuery` and stay assignable. Breaking for anything constructing an `RlsQueryRunner` by hand, which
in the package sol replaces is nothing.

**ISO-12. A raw read or write of a shared-plane relation, and a relationship load onto one, go through
one choke that binds them to the active scope, and a spelling that goes around it is a CI failure.**

*Statement.* `backoffice.table(trx, name)`, published from `/isolation`, is the only way sol offers to
reach a shared-plane relation without a model. It takes the `ScopedTransaction` that `08-scope.md`'s
SCP-04 hands to `scope.transaction(fn)`'s callback, a client branded to the scope it was minted from and
exposing that scope as `trx.scope`, the tenant id and the horizon, together with its connection name,
and a relation name; it looks the name up in ISO-05's derived set, and returns a query builder that
already carries `where(tenantColumn, trx.scope.tenantId)` for a per-tenant relation and is already
attached to that transaction client, inside which ISO-09's setter has run, so the builder cannot reach
the engine before `SET LOCAL` did. The scope brand travels inside the transaction rather than beside
it, which is the shape decided on 2026-09-15 when this block was reconciled with SCP-04: a bare
`07-lifecycle.md` `ActiveTenantScope` is not a client and has no spelling at the choke. A name the
derived set does not carry is a typed refusal before any statement is issued, because a relation nobody
declared has no tenant column to filter on; a builder outside a scope-minted transaction would have no
GUC to be read by, and it cannot be asked for, because the call does not compile. A platform-scoped
relation returns an unfiltered builder on the same client, since ISO-01 says it carries no per-tenant
rows. For the relation path, every model that registered as per-tenant on the shared plane, from
ISO-05's registry, receives a `before:find`, `before:fetch` and `before:paginate` hook at boot, which
reads the active scope and adds the same filter, and refuses with a typed error when no scope is active
and the builder does not carry the private marker ISO-03's `acrossTenants` sets on the builder it
returns; registering the hook from the registry rather than from a base class means the three base
classes, four since 2026-09-15 with `TenantBackofficeModel`, and the mixin form the audit's finding 4
introduces are covered by one registration rather than
by each spelling. In the old tree: the audit counted 144 raw-spelling lines, and **Observed** here,
`qualifyBackofficeTable(` appears in seven production files; `.withSchema(` appears at
`models/adapters/tenant_adapter.ts:44` and `:68`, `services/metrics/flusher.ts:98` and `:155` and
`testing/factory.ts:48`; `.preload('webhook')` onto a backoffice model appears at
`services/webhook_service.ts:363` and `packages/admin/src/controllers/webhooks_controller.ts:182`; and
`packages/ai/src/services/action_ledger.ts:95` reads its ledger through
`qualifyBackofficeTable(deps.schemaName, AI_ACTION_LEDGER_TABLE)` into raw SQL at `:121` and `:178`,
which is the shape the compiler has nothing to say about.

*Altitude.* Replaces the per-call-site decision to add `.where('tenant_id', ...)` to a raw builder,
which is the decision section 2 measured being skipped 45 times on the statics before ISO-02 closed
them, and replaces the reviewer who is expected to notice that a `preload` from a platform-scoped parent
onto a per-tenant child returns every tenant's rows. It also replaces `qualifyBackofficeTable` as the
spelling a satellite reaches for, since the choke calls it and nothing else needs to.

*Mechanism.* The catalogue's sixth construct twice, with a scan beside each. The raw half is a single
choke: `backoffice.table` is the one function that turns a relation name into a builder on the shared
plane, it takes SCP-04's `ScopedTransaction`, whose brand carries the scope's tenant id and horizon so
the scope cannot be fabricated, and its only client parameter is that branded `ScopedTransaction`, so
there is no argument through which an unbound client could arrive. The relation half is a choke in
Lucid's own machinery rather than sol's: in Lucid 22.4.2, read in the installed build and not run
(**Corrected 2026-09-15**, by the panel over the audit's step 0b: this field said Observed while the
honesty bound in section 6 said read, and the bound was right),
`ModelQueryBuilder` runs the model's `before:find` runner at `orm/query_builder/index.js:361`,
`before:fetch` at `:625` and `before:paginate` then `before:fetch` at `:655-656`; the relationship
builders extend it, `class BaseQueryBuilder extends ModelQueryBuilder` at
`orm/relations/base/query_builder.js:13`; and their `exec()` at `:145-160` reaches `super.exec()` on
the eager-load branch and on the plain one, so a `preload` query and a `Model.forTenant(scope)` query
run the same hook on the same model. The adapter's `query()` override, which is where the old tree adds
`.withSchema` at `tenant_adapter.ts:44`, is **not** that choke: `HasManyQueryClient` builds its builder
from `client.knexQuery()` directly at `orm/relations/has_many/query_client.js:29`, `:37` and `:46` and
never calls `adapter.query`, which is why the audit's phrase is "relation query hooks" and why a filter
placed in the adapter alone would pass the static case and miss the relation case. The hooks are
registered at boot by a derivation over ISO-05's registry, the catalogue's seventh construct, so a
per-tenant model that registered and has no hook has no spelling. The scan is ISO-10's
`check-no-hardcoded-backoffice.mjs` with two patterns added to its literal, `qualifyBackofficeTable(`
and `.withSchema(`, over ISO-10's derived file subject, with the choke's own file and ISO-10's stub
renderer as the two declared exclusions carrying a written reason.

*Why this is honestly weak.* The choke makes the correct raw call the only published one; it does not
make the incorrect one unrepresentable, because `db.from('billing_customers').withSchema(schema)` and
`db.rawQuery(...)` remain knex and Lucid methods sol cannot remove. The scan turns the two spellings the
old tree actually uses into a CI failure, and the engine backstop ISO-09 now installs by default is what
answers the spellings the scan cannot see: a name assembled by concatenation,
`` `${getConfig().backofficeSchemaName}.tenant_plans` `` at `services/quota/plan_storage.ts:49` in the
old tree, **Observed**, matches neither pattern and would be caught by nothing but the policy, which is
the audit's argument that the default install is what makes this block a convenience rather than a
boundary. On a host that declined the backstop under ISO-09's flag, those spellings are unfiltered
reads, and that is the posture the flag acknowledges in writing. The hook is registered code on a model,
and Lucid lets a caller obtain a bare knex builder from a model query with `.knexQuery`, which runs no
hook; that spelling is one of the four the audit counted and the scan's literal pattern sees it only
when the table name is a literal. Whether a `preload` builder's `model` is the related class, which is
what makes the hook read the right declaration, was not read in Lucid's source beyond the class
relationship quoted above and is a reading to confirm in the wave.

*Fail posture.* Typed refusal at the call site for an undeclared relation; compile failure for a raw
read outside a scope-minted transaction, because a bare scope has no spelling at the choke; typed
refusal at execution for a relation query with no active scope; CI failure for the two spellings
outside the choke. With the default backstop installed the engine returns no rows to a builder that
reached it unbound, which is fail-closed and, after ISO-09's `guard.rls_guc_name`, no longer silent.

*Mutant.* Write `db.from(qualifyBackofficeTable(schema, 'billing_customers'))` in a satellite source: the
scan goes red naming the file and the pattern. Write `.withSchema(` outside the two declared files: red.
Inside tenant A's scope, with the default backstop installed and a row of tenant B's present, read
through `db.from` with no filter: zero of B's rows, in the fault-injection tier against a real
PostgreSQL. `preload` a per-tenant child from a platform-scoped parent inside tenant A's scope: only A's
rows, and removing the hook turns that spec red while the compiler stays green, which is the whole
reason the spec exists. Call `backoffice.table(trx, 'a_table_no_model_declares')` inside
`scope.transaction`: typed refusal. Call `backoffice.table(scope, 'billing_customers')` with the bare
scope, or hand it `await db.transaction()`: type error, since neither is a `ScopedTransaction`. Null
mutant: `backoffice.table(trx, 'billing_customers')` inside `scope.transaction`, with the `trx` the
callback received, returns A's rows and compiles with no cast.

*Guard.* The scan with `--self-test` carrying the two planted spellings and a negative fixture, the two
fault-injection specs `18-testing.md` section 6 names, the hook-removal mutant in the corpus under
`19-verification.md`'s VRF-02, and the `/isolation` golden, which carries `backoffice.table` under
`03-abi.md`'s ABI-01 so the choke's signature is a reviewed diff.

*Anchors.*
- `choke` `packages/sol/src/isolation/backoffice_table.ts` must contain `export const backoffice`
- `scan` `scripts/check-no-hardcoded-backoffice.mjs` must contain `qualifyBackofficeTable(`
- `derivation` `packages/sol/src/isolation/relation_scope_hooks.ts` must contain `before('fetch'`
- `spec` `packages/sol/tests/@integration/fault_injection/shared_plane_raw_and_relation.spec.ts` must contain `preload`

*Additive or breaking.* Breaking for every raw shared-plane spelling in the old tree's satellites,
starting with `packages/ai`'s ledger, which acquires a declaring model under ISO-01 so that its relation
enters ISO-05's derived set and the choke knows its column, and for the two `.preload(` sites, which
leave with the webhooks satellite and arrive there already filtered. Additive to the published surface,
one namespace object on `/isolation`.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The choke
gains a second overload, `backoffice.table(trx: PlatformReadTransaction, name)`, which looks the name up
in the same set as the first, refuses an undeclared relation the same way, and returns an unfiltered
builder attached to the platform read transaction, whose engine admits the rows under ISO-13 and whose
mint opened it read-only. **Observed** by the review's type probe: the overload is chosen by the
client, so a `ScopedTransaction` gets the filtered builder and has no spelling for the unfiltered one.
The relation hooks treat a query whose client carries the platform read brand as a declared sweep,
which is the signal ISO-03's retired marker was meant to carry, so a `preload` inside a platform read is
not refused for lacking a tenant scope. This is the spelling `packages/reporting` moves to from its raw
`db.connection(backofficeConnectionName)` (`_evidence/review-2026-09-16/old-tree/RESULT.md`, section 7).

**Corrected 2026-09-16 by the same review**, on two sentences of 2026-09-15 the review's panel found
while reading this block. "It looks the name up in ISO-05's derived set" names the wrong set: ISO-05's
derived set is filtered to the planes the active driver arms and whose `installedBy` migration the host
applied, so it is empty on a host that declined the backstop and on a host whose migration has not run,
and the choke would refuse every relation exactly where ISO-09 says the plane "runs on the type, ISO-12's
choke filter and the scan alone". It also holds per-tenant relations only, so "a platform-scoped
relation returns an unfiltered builder" named a case the set never contains. The choke looks a name up
in ISO-01's registry of shared-plane declarations, per-tenant and platform-scoped alike, before any
filter by driver or migration; the filter stays what it was, the answer to which relations must carry a
policy. The same reading applies to this block's two other phrases: "from ISO-05's registry" in the
statement means the registry of declarations, so a hook is registered on a declined host too, and a
model that "enters ISO-05's derived set" in the additive-or-breaking field enters that registry, and the
derived set only on a host that armed the plane.

**ISO-13. The shared plane's engine backstop admits a read across tenants only inside a recorded,
unexpired, unclosed and granted platform session, on a connection the host designated, at read
committed, and admits no write to a tenant's row from one.**

*Statement.* Every per-tenant shared-plane relation carries, beside its tenant policy, platform policies
rendered from its model's `platformRead` and `tenantNull` declarations (ISO-01's extension), naming every
function with the central plane's schema, written `<central>` here: for `{ grant }`,
`FOR SELECT USING ((SELECT <central>.sol_platform_read_allowed('<grant>', '<relation>')))`; for
`{ denied }`, `FOR SELECT USING ((SELECT <central>.sol_platform_read_denied('<relation>')))`, the two
members being exclusive under ISO-01's extension; and for a relation whose `tenantNull` is `unattributed`
under ISO-14, an `INSERT` and a `DELETE` policy admitting a null row only, under
`sol_platform_unattributed_write_allowed('<grant>', '<relation>')`, unless the relation is a member of
`13-audit-worm.md`'s `IMMUTABLE_TABLES`, whose writes WRM-11 owns and which the renderer reads for that
reason: for a member of that array the renderer emits no platform write policy, and its tenant policy is
`FOR SELECT` only, never the old stub's `FOR ALL`, since a tenant half that admits writes lets a tenant
append its own row past WRM-11's function the moment the insert privilege comes back [M8b, M16]; and for a
member of that array the renderer also emits one `FOR SELECT TO <owner> USING (true)` policy, so WRM-11's
owner-defined append can read the chain's tail, which runs as the owner and which `FORCE` would otherwise
return nothing (**observed**, `_evidence/review-2026-09-16/engine/RESULT.txt`, A10, A11 and mutant M17;
panel 3, advocate-1), and one `FOR INSERT TO <owner> WITH CHECK (true)` policy, so that same function can
WRITE the row it just numbered, which is WRM-11's "the table's only `INSERT` policy is scoped `TO` the
owner" and which this renderer did not emit until 2026-12-01: with the three `FOR SELECT` policies and
nothing else, `FORCE` binding the owner and the engine admitting an `INSERT` only under a policy
applicable to `INSERT`, every append to either chain table was refused `42501` on a default host,
`sol_audit_append`'s own included (**observed**, `_evidence/wave8-2026-12-01/RESULT.txt`, W1-08 to W1-10
and W1-11b; repaired and re-measured in `_evidence/wave8-2026-12-01/RESULT-w2.txt`, where W2-05 to W2-07
are the three appends WRM-11 admits, W2-09 is the runtime role still refused with both privileges in hand,
W2-11 is why the policy is `FOR INSERT` and not `FOR ALL`, and W2-12 drops it and watches the refusal come
back). The predicate is `(true)` because WRM-11 admits a row for another tenant and a row for no tenant,
so any predicate over the tenant column would refuse one of the three appends its statement names; the
role list is the whole control, and ISO-15 is what keeps the runtime role out of it. A
partitioned relation is granted to the runtime role on its parent only, and the renderer emits `ENABLE`
and `FORCE ROW LEVEL SECURITY` and the tenant policy on every partition it creates.

The two relations the check reads, `sol_platform_sessions` and `sol_platform_session_closures`, and the
functions that open and close a session, are created by `08-scope.md`'s SCP-05 central-plane migration
in wave 3; the check functions the policies call are created by a second central-plane migration, which
this block's renderer emits in wave 4. Both run on the provisioning connection of every PostgreSQL host,
whatever it decided about ISO-09's backstop, so their objects are owned by the role ISO-15 requires, and
every function is created with `SET search_path = pg_catalog, pg_temp` and every name in its body
qualified. The ledger is reached only through `SECURITY DEFINER` functions: one opens a session from a
secret, a principal, grants, a reason and a horizon the function caps; one closes a session given its
secret; and the check reads it. The runtime role holds no privilege on either relation, and both refuse
an update, a delete and a truncate by trigger, the owner included.

The platform claim is the setting `app.platform_session`, and its value is `<secret>.<stamp>`. The
secret is 64 hexadecimal characters the mint draws from a cryptographic source for the session and
keeps inside the `PlatformSession` object; the ledger stores only its SHA-256, and the session id that
audit rows carry is a different value. The stamp is the transaction's `now()` in epoch microseconds,
written by the mint in the same statement that sets the claim. Exactly two mints set the claim, both
on SCP-05's `PlatformSession`, and both set it with `set_config(name, value, true)`, so it is
transaction-local. `session.readTransaction(fn)` opens `BEGIN TRANSACTION ISOLATION LEVEL READ COMMITTED
READ ONLY`, sets the claim, runs `sol_platform_session_assert()` before its first read, and hands `fn`
a `PlatformReadTransaction`, a Lucid `TransactionClientContract` carrying a brand and the session.
`session.unattributedTransaction(fn)` does the same at read committed in a read-write transaction and
hands out an `UnattributedWriteTransaction`, whose only write the engine admits is a null-tenant row of
an `unattributed` relation under `shared-plane:write-unattributed` and that relation's own grant.
ISO-03's `acrossTenants` and ISO-12's `backoffice.table` take the read transaction, and SCP-04's
explicit-client branch admits both brands on the shared plane under that block's extension.

`sol_platform_read_allowed` answers false when no claim is present, which is every tenant-path
statement. When a claim is present it raises with SQLSTATE `42501`, each with its own message, when the
claim is malformed, when its stamp is not this transaction's, when the transaction is not at read
committed, when no session holds its secret, when the session expired by the wall clock, when it was
closed, and when it lacks `shared-plane:read` or the relation's grant; so a claimed session never reads
zero rows in silence where a row policy runs. On `sqlite-memory`, which has neither row security nor
settings, the mints open a plain transaction, set nothing and hand out the same brands, and ISO-05's
record already lists that driver's planes as `none`.

**Extended 2026-09-18 by the decision-10 panel** (`DECISION-2026-09-18-mint-and-read.md`):
`sol_platform_read_allowed` carries an eighth refusal, raised before it reads the ledger, and it is the
one that binds a claim to a connection rather than to a secret alone. A read across tenants is admitted
only when `session_user` names a row of `sol_platform_designated_roles`, a central-plane relation the
provisioning connection alone writes, owned by the owner of the ledger, on which neither the runtime
role nor a designated role holds any privilege (**observed**,
`_evidence/decision-10-2026-09-18/engine/f2_designated_set.txt`, F2-V1 and F2-V2) while the definer
check reads it [F2-V3]. `session_user` and not `current_user`, because inside a definer function
`current_user` is the owner while `session_user` is the caller [F1-D0, F1-D0b], `SET SESSION
AUTHORIZATION` is refused to a non-superuser [F1-D2], and `SET ROLE` moves `current_user` and leaves
`session_user` untouched, so a member who reaches the mint is still refused the read [F1-D3, F1-D3c].
The clause is carried by **all three** functions a platform claim
reaches and not by the read alone, which is that pass's own closing round: `sol_platform_read_allowed`,
`sol_platform_unattributed_write_allowed`, and `sol_platform_session_assert()`, which the mints call
before their first read. The write function needs it because an `INSERT` requires no visibility, so an
undesignated connection injects null-tenant rows into an `unattributed` relation while every read of it
is refused (**observed**, `_evidence/decision-10-2026-09-18/engine/f6_round_findings.txt`, F6-Q2, and
refused once the clause is on both, F6-Q3). Its `DELETE` half needed nothing, and that is measured
rather than assumed: a `DELETE ... WHERE` must see the rows it deletes, so the read clause already
refuses it [F6-Q1]. The assert needs it because a policy is not evaluated over a relation that yields no
row, so without it an undesignated sweep over an empty relation reports zero rows and no error, which is
`01-diagnosis.md`'s R6 shape and the thing the assert exists to prevent.

**The seeding reads the engine and does not read a name.** The migration opens each connection the
application serves with and asks it `SELECT session_user`, seeding what the backend answers, one row per
distinct answer. A first version of this invariant seeded "the role the configuration names for the
application", and its closing round refuted that in one run: an application that authenticates through a
connection string, a `PGUSER`, a pooler that rewrites the server-side user, or simply a second
credential for its jobs, is seeded with a name that matches no backend, boots clean, serves tenants
normally, and refuses every cross-tenant read at its first sweep [F6-N1, F6-N2, F6-N3]; seeded from the
observed `session_user` the upgrade is the no-op it was claimed to be [F6-N4]. This is the rule
`11-config-boot.md` already states for `provisionConnectionName`, that the boot does not trust the name
and reads what the name produced, applied here because the round found this pass breaking it.

The relation is **append-only**: a withdrawal is a row with `withdrawn_at` and `withdrawn_by` set, never
a `DELETE`, under a unique index over the live rows alone, so "who designated this role, who withdrew
it and when" survives the withdrawal and the set cannot say two things about one role at once [F6-R1,
F6-R2, F6-R3]. Its migration writes the no-privilege end state as an explicit `REVOKE ALL ... FROM
PUBLIC` and from the configured runtime role, for the reason `08-scope.md`'s SCP-05 gives about its own
ledger and not by analogy: `ALTER DEFAULT PRIVILEGES` on the schema grants DML on a relation created
after it, and a host that set one would otherwise leave request-path code able to designate itself.
`node ace sol:platform:designate <role> --reason` and `--withdraw` are the writers, on the provisioning
connection, the shape decision 9 already gave revocation, because an act with no interface is performed
with hand-written SQL by whoever has the owner's credentials. The renderer that grants the shared plane
to the runtime role grants it to every live designated role in the same pass, since being designated is
not being granted and a sweep on a role without the plane fails with the same `42501` the clause itself
raises [F6-P2, F6-P3, F6-P4]. The set stores a role NAME, so a rename or a rotation orphans a row and a
reused name silently designates a new role; `16-health-doctor.md`'s HLT-04 reports a designated role
that no longer exists for that reason. On `sqlite-memory` none of this exists, as none of this
document's engine half does.

So this clause refuses no boot and adds no acknowledgement flag. What it is worth on a host that has not
narrowed the set is nothing, which weak place 8 states, and what it is worth anywhere is bounded by the
correction that pass measured: the mint was never how request-path code reaches a second tenant.

Added 2026-09-16 by the cross-tenant review
(`REVIEW-2026-09-16-cross-tenant.md`), and rewritten the same day after its panel: the first version let
any code holding the runtime role read a live session's id from the ledger and use it as a claim, ran at
whatever isolation the host defaulted to, and said nothing about partitions or owners.

*Altitude.* Replaces the contradiction section 2c records, in which the default backstop left every
legitimate sweep a choice between reading nothing and declining the backstop, and it replaces the
per-satellite decision about how a sweep reads the shared plane, which the old tree answered with a raw
connection in the reporting satellite and with a comment that prescribes a spelling returning zero
rows in the stub.

*Mechanism.* Engine constructs first, because they are what holds against code that does not hold the
runtime connection, and every one of them was run against PostgreSQL 17.3 as a runtime role and a table
owner that are neither superuser nor `BYPASSRLS` (**Observed**,
`_evidence/review-2026-09-16/engine/RESULT.txt`; the identifiers in brackets are that run's assertions
and mutants). **Corrected 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`): the first version of
this sentence read "they are what holds against code sol does not see", which is the wrong boundary and
overstates the construct by exactly the distance weak place 1 below measures. All request-path and
job-path code holds the runtime connection, so what these constructs hold against is code that reaches
the database by another route, a satellite's raw query, a console session, a second application on the
same cluster, and not code running inside sol's own processes. A claim about a mechanism's reach belongs
in the mechanism field with the reach it has.

- **Commands.** Permissive policies are chosen per command, and the platform policy is `FOR SELECT`,
  which is what keeps a claim from writing: even in a read-write transaction a claimed session reads
  every row of the fixture and updates and deletes none, and an insert for another tenant violates the
  tenant policy [N4, N4b]. Written `FOR ALL`, the same policy lets a claim update tenant B's row [M1].
- **The read mint's transaction.** It refuses a write with `25006` [N3], and neither its read-only mode
  nor its isolation level can be changed after its first statement, each attempt failing with `25001`
  [N12].
- **Read committed, checked.** The check refuses a claim in a repeatable-read transaction [N12b].
  Without that check, a session closed from another connection keeps reading inside a repeatable-read
  transaction, because the snapshot hides the closure row [M10]; at read committed the next statement is
  refused [N13b].
- **A secret, not an id.** An unknown secret is refused [N8]; neither the session id audit rows carry
  nor the hash the ledger stores is a claim [N9b]; the runtime role cannot select, insert, update or
  delete either ledger relation [N16]; the owner is refused updates, deletes and truncates on both by
  trigger [N16b]; closing needs the secret, so an id read from an audit row closes nothing [N21b];
  closing twice is not an error [N21]; and a ten-hour horizon is capped at one hour by the open function
  itself [N20].
- **A stamp, not only a local setting.** The claim is transaction-local and does not survive `COMMIT`
  on a pooled connection [N11]. A claim set for the session does survive it, and the next transaction
  refuses it because its stamp is not that transaction's [N11b]; so does a claim given as a connection
  startup option [N11c]. Without the stamp check, the session-level claim reads every tenant in the
  next transaction [M2].
- **The wall clock.** The expiry is compared with `clock_timestamp()`, so a session that expires during
  a long transaction is refused at its next statement [N13]; compared with `now()`, the transaction's
  start, it keeps reading [M3].
- **Closure and grants.** A closed session is refused [N6] and, without the closure check, reads again
  [M4]; a session without the relation's grant is refused for that reason [N7]; a relation declared
  `denied` refuses any claim for that reason and still serves its tenant [N14, N14b]; and a malformed
  claim is refused rather than cast [N9].
- **Once per statement.** The check is wrapped in a scalar subquery with literal arguments, which
  PostgreSQL plans as an `InitPlan` evaluated once for the statement: over 20,003 rows the wrapped form
  called the function twice, once for the mint's assert and once for the statement, and the same policy
  written as a bare call, or as a wrap whose argument reads the row, called it 20,004 times [P1]. The
  call counts are asserted; the times the run prints moved between runs and are not. That is why the
  wrapping, and the literal arguments, are part of the mechanism and not a style.
- **The mint's assert.** A row policy is not evaluated when a relation yields no row: an expired claim
  over an empty relation reads zero rows and raises nothing without the assert [N18], and is refused
  before any read with it [N18b].
- **Pinned path, qualified names.** PostgreSQL searches the temporary schema first for a relation name
  unless the search path places it, and resolves an operator through the caller's path in a function
  that pins none. With every name qualified, a temporary table shadowing the ledger forges nothing
  [N19]; written unqualified under a path that places the temporary schema after `pg_catalog`, the same
  table forges a session, the fleet is read, and the real ledger holds no row for it [M7a]. With the path
  pinned, an operator the runtime role defines in a schema it owns cannot answer the grant check [N19b];
  with no `SET` clause, it does, and a session without the relation's grant reads the fleet [M7b].
- **Partitions.** With privileges on the parent only, the parent serves the tenant and the claim, a
  routed insert goes through, and a direct read or delete of a leaf is a privilege refusal [N22]; a leaf
  privilege granted by mistake still meets the leaf's own policy [N22b]; the leaf's row security off
  alone leaves the missing privilege refusing [M11a]; with a privilege granted on the leaf and the leaf's
  row security removed, tenant B's leaf is read and emptied with no claim [M11]. The catalog a boot reads
  shows every leaf's row-security flags and owner [N22c].
- **Owners.** `FORCE` binds a table owner that is not a superuser [O0b], so a view that owner owns reads
  zero rows with no claim [N23], while the same view owned by a superuser reads every tenant [M12].
  ISO-15 is the boot read that keeps the owner so.

Compile-level: the two transactions are type aliases carrying a unique-symbol brand, not classes, so no
value built outside the mints' module can name the property and only a cast spells the type.
**Observed** by the review's type probe: the sweep refuses a raw transaction, a `ScopedTransaction`, the
unattributed write transaction, the session itself and a raw transaction with the session attached
through `Object.assign`; the choke hands a `ScopedTransaction` its filtered builder, which has no
unfiltered member, and refuses the other four with "No overload matches this call"; a double cast
compiles, and ISO-11's cast scan is what reaches it.

Scan-level: `check-rls-scope-choke.mjs`, which ISO-09 already charges with one mint site per plane
brand, gains four subjects over ISO-10's derived file set, read through the TypeScript syntax tree and
not as text. First, the claim's name in any spelling that sets a setting, outside the mints' module:
`set_config(`, `SET`, `SET LOCAL`, `RESET`, a connection `options` string, `ALTER ROLE ... SET` and
`ALTER DATABASE ... SET`; inside that module, exactly two set sites; and no exported binding whose value
is the name. Second, `set_config(` whose third argument is anything other than the literal `true`,
anywhere in sol, which means the old tree's setter spelling, `set_config(?, ?, ?)` with the flag bound
as a parameter (`services/isolation/rls.ts:91`), is not carried across. Third, over the migration
renderer's output, a platform policy whose command is not `SELECT`, `INSERT` or `DELETE`, or whose check
is not a scalar subquery calling a plane function with literal arguments only. Fourth, over the same
output, a plane function without `SET search_path = pg_catalog, pg_temp`, without `SECURITY DEFINER`
where the renderer declares one, or with an unqualified relation, function or operator name in its body.

Boot-level: `guard.rls_guc_name` compares every policy of each derived relation with the renderer's
output for its declaration, field by field as `pg_policies` returns them, the command, the
permissiveness, the qualifier and the check; the run shows the runtime connection reading those four
fields, the command changing when a policy is written `FOR ALL`, and the qualifier as the renderer
spells it [K6, M1b]. It reads the plane functions as ISO-09's extension describes, and the run shows the
dependency, the definer flag, the pinned path and the claim's name in the body, and the path missing
when a function drops it [K7, M7c]. ISO-07's probe, with `PROBED_RELKINDS` reading the partitioned
parent, also reads each of its partitions, and a leaf without row security, without the tenant policy,
or with any privilege held by the runtime role refuses the boot naming the leaf, including a partition a
host attached after sol's migration.

*Why this is honestly weak, in twelve places.* What becomes inexpressible is a read across tenants on a
default host that no recorded, unexpired, unclosed and granted session admits, a claim forged from a
stored value, a claim carried out of the transaction that set it, and a write to a tenant's row from a
platform claim. Twelve things stay expressible, each named with where it is caught, if anywhere.

1. **Opening is open to the runtime role, and until 2026-09-18 this paragraph called it the largest
   thing in this document that no mechanism closes. It is not, and what is larger is below.** The mint runs as that role, so any code holding it can call the open function
   with any principal and any grants it names, set the claim, and read [N17]. The engine admits the
   read, and what is left is a ledger row naming the principal and reason that code chose, which is
   attribution and not a defence. The scan catches the spelling in sol only. **Measured 2026-09-17**
   (`HARDENING-2026-09-17-review-debt.md`, `_evidence/hardening-2026-09-17/engine/e3_open_attenuation.txt`),
   and it is worse in two ways this paragraph did not say. The principal argument is unconstrained, so
   the row can name a principal that exists nowhere [E3-R1b], and the grant argument is unconstrained
   at the engine, so `'invented:grant'` is stored and would satisfy a policy that later asks for it
   [E3-R1c]: the closed grant vocabulary `08-scope.md` describes is a TypeScript control and the SQL
   function does not carry it. And nothing in the engine can tell the honest mint from the forger,
   because `session_user` is the same runtime role for both and the function has no input that differs
   [E3-R3]. Three things follow, and they are recorded here so the next pass starts from measurement
   rather than from this paragraph. What was taken on 2026-09-17 is the cheap half: the open function
   stamps `session_user`, `pg_backend_pid()`, `inet_client_addr()` and
   `clock_timestamp()` into ledger columns the caller cannot supply, four and not the six a first
   version of this sentence listed, since `current_user` inside a definer function is the owner and is
   therefore one constant for every caller forever and `application_name` is caller-forged free text,
   which `08-scope.md`'s SCP-05 and `13-audit-worm.md` have both recorded since 2026-09-17 and this
   paragraph went on publishing until 2026-09-18, and refuses a principal absent
   from a roster the provisioning connection writes and the runtime role cannot, so a forged row
   becomes detectable rather than affirmatively misleading; `08-scope.md`'s SCP-05 carries it. What was
   measured and **refuted** is the reading that a roster closes the hole: the reachable rows are
   unchanged, because any legitimately provisioned principal can read the fleet and that is the whole
   purpose of the session [E3-D4], so what the roster buys is a closed principal and grant vocabulary
   and nothing about confidentiality. Also refuted, in five steps, is a secret the mint must present:
   the comparison can only be against a digest, so the plaintext lives in the serving process, and once
   it does any code there presents a byte-identical call [E3-S6, E3-S7], while `current_setting` hands
   the plaintext back inside the mint's own transaction [E3-S5]. **Decided 2026-09-18** (`DECISION-2026-09-18-mint-and-read.md`), and the
   paragraph above it is corrected by the same measurement. `08-scope.md` section 7's decision 10, which
   would have moved `EXECUTE` on the open and close functions to a third role held only in designated
   processes, is declined: it moves the mint and not the read, since the same secret presented on the
   runtime connection reads every tenant [F1-C2], and it refuses the mint in the process decision 8
   requires it in. What is taken is the clause this block's statement now carries, which binds the read
   to a connection instead. **And the size of this weak place is corrected downward in the one direction
   that matters, by measuring it from the other end**: opening is not how request-path code reaches a
   second tenant. With no session in existence, one loop over the tenant registry setting the tenant GUC
   reads every tenant, writing no ledger row and meeting no refusal (**observed**,
   `_evidence/decision-10-2026-09-18/engine/f4_guc_enumeration.txt`, F4-G4, F4-G5, F4-G6), because the
   GUC is not a secret and the registry is a relation the application reads to resolve tenants at all.
   So what this document's engine backstop governs, and all it has ever governed, is the read that
   carries no tenant claim: one statement instead of N, needing no tenant id, reaching rows no registry
   enumerates [F4-H3]. The clause narrows that read to a designated connection. Nothing here narrows
   enumeration, and no construct inside the database can, since the value an attacker needs is one the
   application must be able to set.
2. **A satellite's own function.** A satellite that writes its own policy function instead of calling
   the plane's can leave a name unqualified or its path open, which reopens M7a or M7b for its
   relations. The scan reads sol's renderer output only; the boot comparison refuses a policy whose
   qualifier differs from the renderer's, which covers every relation whose model declares
   `platformRead`, and not a relation no model declares.
3. **Two claims combine.** Permissive policies combine with `OR`, so a transaction carrying both a tenant
   claim and a platform claim reads every tenant [N15]; the two mints never share a transaction, and the
   scan is what keeps it so.
4. **An empty relation after expiry.** A session that expires in the middle of a transaction and then
   reads an empty relation gets zero rows and no error [N18c], which is a true answer and a missed
   refusal.
5. **Rows already read, and the unit is a PORTAL and not a statement.** Revocation stops the next
   statement at read committed and does not recall rows already returned to the application.
   **Measured 2026-09-18 by this pass's closing round** (`DECISION-2026-09-18-mint-and-read.md`), which
   found the sentence above true of a statement and false of a cursor: the policy's `(SELECT ...)` is an
   `InitPlan` evaluated once per portal, so a cursor declared inside a platform read keeps fetching
   across both a closure and a withdrawal from the designated set, returning every tenant, while an
   ordinary statement on the same connection in the same transaction is refused. The 2026-09-18 clause
   inherits that lag exactly, which is why it is written here rather than left to be discovered. A
   `WITH HOLD` cursor is worse and its bound is new: it survives the commit, the closure and the
   withdrawal, and of the resets a connection pool performs between borrowers only `DISCARD ALL` and
   `CLOSE ALL` clear it, so the rows are fetchable by whatever code next borrows that connection and not
   only by the code that opened it. A platform mint therefore owes `DISCARD ALL`, or a refusal of
   `DECLARE ... WITH HOLD`, on the way out; neither is written yet and the choice is open.
6. **Who connects.** A superuser, a `BYPASSRLS` role or a member of the owner passes through every
   policy here, the owner itself can disable a trigger or drop a policy, and ISO-15 is what refuses such
   a runtime role at boot; the owner is trusted, as migrations are.
7. **Where it was run.** PostgreSQL 17.3 only, on one machine, with SQL written for the review; the
   functions use nothing a supported PostgreSQL lacks, which is a reading, and the cost of a platform
   policy on a partitioned relation under a real plan was not measured. `sqlite-memory` has no engine,
   so none of this runs there.
8. **The designated set is seeded with the serving role, so on a fresh host this clause admits every
   connection the host has.** Added 2026-09-18 (`DECISION-2026-09-18-mint-and-read.md`), and it is the
   price of the seeding rather than an oversight in it: the alternative was an empty set, which refuses
   every cross-tenant read on every host with nothing to set [F2-U1], and this document would rather
   ship a posture a host improves than a refusal a host cannot satisfy. So the guarantee arrives when a
   host runs its sweeps as a role its request path does not hold, and not before.
   `16-health-doctor.md`'s HLT-04 reports which of the two postures a host is in, because from outside
   the database they are indistinguishable and the seeded one is the weaker. Nothing here forces the
   narrowing and nothing can: which processes exist is the host's, not sol's. **Three bounds on the
   narrowed posture, found by this pass's closing round and stated rather than fixed.** A host narrows by
   running its cross-tenant work as a role its request path does not hold, so the separation it buys is
   exactly the separation between its processes: a host that serves `packages/admin` from the process
   that serves tenant traffic designates that process, and in-process code execution there reaches the
   fleet as before. Since SCP-05 mints an operator session only from a context sol's HTTP middleware
   dispatched, every operator session is opened in a process that serves HTTP, so this is the common case
   and not the corner. A host that already set `acknowledgeServingRoleOwnsAuditChain`, because it cannot
   perform `20-execution.md`'s ordering 12 bootstrap, cannot narrow either: creating the designated role
   with the only credential it has makes its serving role a transitive member of it, which is a fact
   layer two's second axis reads. And what a connection pooler does to `session_user` when it multiplexes
   backends across processes was **not judged** by this pass; the design names no pooler and nothing here
   was run against one.

9. **The set is a set of NAMES, and a role's lifecycle moves the boundary with no provisioning write.**
   Added 2026-09-18 (`DECISION-2026-09-18-mint-and-read.md`), measured. `ALTER ROLE ... RENAME` silently
   undesignates, fail closed, leaving a row that names nothing; `DROP ROLE` succeeds and says nothing
   about the set; and a role later created with a name the set still carries is designated on arrival,
   with nobody having written to the relation. So "written only through the provisioning connection" is
   true of the relation and false of the membership, which is string equality against `session_user`.
   `16-health-doctor.md`'s HLT-04 reports a designated name that matches no role, which makes the first
   two visible and not the third.
10. **One ordinary migration on the designated relation stalls every cross-tenant read in the fleet.**
   A cross-tenant read leaves an `AccessShareLock` on it for the length of its transaction, so an
   `ALTER TABLE` waits behind a sweep and every other sweep then fails `55P03` behind the `ALTER`. It
   clears when the sweep ends, so it is a stall and not a deadlock, and its bound was measured beside
   it: a tenant-path statement takes no lock there because the claim check returns before the relation
   is read, provisioning's own inserts and deletes neither block nor are blocked, and the runtime role
   cannot reach `TRUNCATE`, `ALTER TABLE` or `LOCK TABLE` at all. It is a single point of lock
   contention this document did not have before 2026-09-18 and it is reachable by an operator rather
   than by an attacker.
11. **The mint is not rate limited, so the trace it leaves can be buried in it.** Three thousand
   sessions opened from an undesignated runtime connection in four seconds, none refused, none
   redeemable for a read, and nothing in the ledger's columns separating them from a real one. On a
   narrowed host HLT-04's `opened_by` line marks every one of them, so the flood is itself the signal;
   on a host that has not narrowed, `opened_by` is the same role for the honest mint and the forger and
   the flood is invisible. `08-scope.md` section 7's decision 10 leaves the mint reachable partly
   because the row it writes is a trace, and this is the honest size of that trace.
12. **The engine's own referential integrity crosses the boundary with no claim, and it is not this
   block's subject.** A unique index, an exclusion constraint and a foreign-key check run with row
   security bypassed, so a caller inside one tenant's claim separates another tenant's namespace one
   `23505` at a time, writes a reference to a row it cannot read, pins that row against its owner's
   delete and, under `ON DELETE CASCADE`, has its own row destroyed when the owner deletes
   (**observed**, `_evidence/decision-17-2026-09-18/engine/g1_ri_crosses.txt`). None of it uses the
   platform session, the designated set or the tenant GUC. ISO-17 takes the half that is expressible,
   a reference between two `not-null` per-tenant relations, and section 7's decision 18 carries the
   half it declined. What weak place 1 says about enumeration stands and this is a second route past
   it, reached without a mint.
*Fail posture.* Fail-closed and loud at the engine: `42501` whenever a claim is present and not
admitted, with a message per reason, the designated-connection refusal included, which names the
`session_user` it was presented on so an operator reading it learns which process asked, `25006` for a
write in a read transaction, and `25001` for an attempt to change the transaction's mode after the
mint. Zero rows only when no claim is present, which
is the tenant path and the path of code that forgot to open a session. Boot failure when a derived
relation's policies, a plane function or a leaf disagree with the renderer. CI failure for the
spellings.

*Mutant.* The eight planted in the review's run, each observed breaking the property it names: the
platform policy written `FOR ALL` [M1], the stamp check removed [M2], the expiry compared with `now()`
[M3], the closure check removed [M4], the ledger named without its schema under a path that places the
temporary schema after `pg_catalog` [M7a], the functions created with no `SET` clause [M7b], the
isolation check removed [M10], and a privilege granted on a leaf with the leaf's row security removed
[M11], with the leaf's single-layer control beside it [M11a]. Three more the run observed as variants
rather than as planted mutants: the mint's assert skipped [N18], and the check written as a bare call or
as a wrap whose argument reads the row [P1]. Two more for the designated clause, added 2026-09-18
(`DECISION-2026-09-18-mint-and-read.md`) and both observed in
`_evidence/decision-10-2026-09-18/engine/`. Remove the clause and present a session's secret on a
connection that is not designated: it reads every tenant and the whole relation [F1-C2, F1-C2b];
restore it and the same read is refused `42501` naming the connection [F1-D1] while the designated one
still reads every tenant [F1-D1b]. Ship the designated relation empty, which is the mutant of the
seeding rather than of the clause: every cross-tenant read on every connection refuses, the designated
one included [F2-U1], which is the state ordering 13 exists to prevent. Null mutant: a live, granted
session in a read-only, read-committed transaction on a designated connection reads every tenant [N2,
F1-D1b], the tenant path is unchanged [N10, F1-D1c], and a serving process that is not designated still
mints, still writes its ledger row and still does its own per-tenant work [F3-Y1, F3-Y2, F3-Y3].

*Guard.* `platform_read_engine.spec.ts` in the fault-injection tier, which is the review's sections N and
P promoted, against a real PostgreSQL under a runtime role and an owner the spec first proves are
neither superuser nor `BYPASSRLS`, the way the old tree's `isolation_rowscope_rls.spec.ts` proves its
role; the spec installs the functions and policies from the renderer's output rather than from
hand-written SQL, since a mutant of the renderer can only turn red a spec that installs what the
renderer emits. The scan's four new subjects with their own `--self-test` fixtures; the
`guard.rls_guc_name` comparison with a boot spec per declaration kind and one per leaf fault; the
compile-failure specs for the two brands; and corpus entries for the eight mutants, the leaf's
single-layer control and the three variants.

**Closed 2026-11-03** (`WAVE-4-2026-11-03-the-engine-backstop.md`), with ISO-09's default install,
ISO-12, ISO-15 and ISO-03 in one commit, which section 4 requires. Two anchors below moved with the
code and a third changed what it matches: the mints' module is `unpublished/`, because the golden
measured that in `src/isolation/` the two mints, their arguments and the test seam were published API;
and the `choke` anchor asked for `READ COMMITTED READ ONLY` in upper case, which appears in that module
only inside a docblock explaining what this block writes, so it would have resolved against a comment
rather than against the statement. The record carries the five divergences from what this block
predicted, the three defects the commit found already in the tree, and a closing round whose first
finding is that the scan this block names was judging a third of the body it was given.

*Anchors.*
- `derivation` `packages/sol/src/isolation/plane_migration.ts` must contain `sol_platform_read_allowed`
- `brand` `packages/sol/src/isolation/unpublished/platform_transaction.ts` must contain `PlatformReadTransaction`
- `choke` `packages/sol/src/isolation/unpublished/platform_transaction.ts` must contain `isolation level read committed read only`
- `scan` `scripts/check-rls-scope-choke.mjs` must contain `app.platform_session`
- `spec` `packages/sol/tests/@integration/fault_injection/platform_read_engine.spec.ts` must contain `not set in this transaction`

*Additive or breaking.* Breaking. Every per-tenant shared-plane relation's migration carries platform
policies, so every satellite writes them through the renderer; every partitioned relation loses its
leaf grants; every sweep changes its spelling to take a platform read transaction; and every host runs
the functions' migration under the owner ISO-15 requires. It is additive in effect for the one thing
that had no spelling before on a default host, a read across tenants, which is the reason the invariant
exists.

**ISO-14. A shared-plane relation says what a null tenant means, the engine enforces the answer per
command, and boot refuses a declaration its column contradicts.**

*Statement.* `TENANT_NULL_MEANINGS = ['not-null', 'unattributed', 'shared-default'] as const`, and every
per-tenant shared-plane model declares `static tenantNull`, one member, as a value (ISO-01's extension).
`not-null`: the column is `NOT NULL`, and the tenant policy of the old stub is the whole tenant half,
except on a member of `13-audit-worm.md`'s `IMMUTABLE_TABLES`, whose tenant policy is `FOR SELECT` only
under every meaning, as ISO-13's statement says. `unattributed`: a null row belongs to no tenant yet; a
tenant neither reads nor writes one; a platform session reads it under the relation's grant, and inserts
or deletes it only through ISO-13's unattributed write transaction, under a session holding
`shared-plane:read`, `shared-plane:write-unattributed` and the relation's own grant, except on a member
of `13-audit-worm.md`'s `IMMUTABLE_TABLES`, which WRM-11 writes through its own append function and which
nothing deletes; no tenant row is written that way; and attributing a row to a tenant is a new row
written inside that tenant's scope, never an update of the null row, because no policy admits one.
`shared-default`: a null row is a default every tenant reads and no tenant changes, so `SELECT` admits
`tenant_id IS NULL` or the tenant's own rows, and `INSERT`, `UPDATE` and `DELETE` each admit the tenant's
own rows only, as three separate policies whose write checks never admit a null tenant, so a tenant can
neither plant a default nor turn its own row into one. `forTenant(scope)` filters on the tenant for
`not-null` and `unattributed` and on the tenant or null for `shared-default`. At boot, ISO-05's
derivation compares each declaration with the column's `scopeColumnNotNull`, which ISO-08's projection
already reads: `not-null` over a nullable column, or a nullable meaning over a `NOT NULL` column, refuses
the boot naming the relation. Closes `AUDIT-2026-09-14.md`'s finding 18, which found Conto's
`billing_processed_events` and `billing_subscriptions` with a nullable tenant column and no legal
declaration; which meaning each carries is Conto's to declare, in Conto's own execution plan and against
the declaration sol ships in wave 4, since Conto is not one of sol's waves. Added 2026-09-16 by the
cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`), whose validated report asked for exactly this
rule, a nullable tenant column declaring whether its null means "no tenant" or "every tenant", and whose
engine run showed that the second meaning written carelessly is a cross-tenant write in three different
ways.

*Altitude.* Replaces the per-table decision about what a null tenant means, taken today in the
satellite that writes the table and visible nowhere a reviewer of the shared plane looks, and it
replaces the per-policy decision about which commands may touch a null row, which is the decision the
obvious policy gets wrong.

*Mechanism.* The catalogue's first construct over `TENANT_NULL_MEANINGS`: the policy renderer is a
`Record` over the array, so a fourth meaning does not compile until it renders. ISO-01's registration
constraint, **Observed** by the review's type probe refusing a model with no `tenantNull` and one whose
literal widened to `string`. The boot comparison, which is discipline rule 4's boot-time shape check
between a declaration and the catalog. And the engine policies per command, **Observed** in the
review's run (`_evidence/review-2026-09-16/engine/RESULT.txt`, the identifiers in brackets):

- under `unattributed`, a tenant sees its own row and not the null one [U1] and cannot insert a null
  row [U3]; a platform session reads all three rows [U2], inserts and deletes a null row, deletes no
  tenant row and updates nothing [U4], and is refused an insert for a tenant [U5], a write without the
  write grant [U6] and a write without the relation's grant [U7], each for its own reason;
- under `shared-default`, a tenant reads the default and its own row [D1], deletes and updates no
  default and deletes its own row [D2], and cannot insert a null row or update its own row to null
  [D3].

*Why this is honestly weak.* The meaning is the author's judgement, and the engine enforces the meaning
declared rather than the meaning intended; a table declared `shared-default` that should have been
`unattributed` shows every tenant a row that was meant for nobody, and no construct here can tell. What
becomes inexpressible is the undeclared nullable column and the declaration its column contradicts.

*Fail posture.* Compile failure at registration for a missing or widened declaration, boot failure for
a contradiction with the column, and `42501` at the engine for a write the meaning forbids.

*Mutant.* Five policy mutants, each observed breaking the property it names. The shared-default
policy written as one `FOR ALL` policy: a tenant deletes the default every tenant reads [M5]. The
shared-default insert check admitting null: a tenant plants a default another tenant reads, while the
update check still holds [M13]. The shared-default update check admitting null: a tenant turns its own
row into a default another tenant reads, while the insert check still holds [M14]. The unattributed
insert policy removed: the platform ingest raises [M6]. The relation's own grant dropped from the
unattributed write check: a session without that grant writes a null row [M15]. Beside them, a model
registered without `tenantNull` fails to compile (observed), and `not-null` declared over a nullable
column refuses the boot naming the relation. Null mutant: the three meanings, each over the column shape
it declares, boot and serve as stated.

*Guard.* The compiler at the registration choke; a boot spec per contradiction;
`nullable_tenant_column.spec.ts` in the fault-injection tier, which is the review's sections U and D
promoted and installs the renderer's output; and corpus entries for the five policy mutants.

*Anchors.*
- `record` `packages/sol/src/isolation/plane_migration.ts` must contain `TENANT_NULL_MEANINGS`
- `constraint` `packages/sol/src/models/registry.ts` must contain `tenantNull`
- `spec` `packages/sol/tests/@integration/fault_injection/nullable_tenant_column.spec.ts` must contain `shared-default`

*Additive or breaking.* Breaking for every per-tenant shared-plane model, which gains a required static,
and for the two Conto tables finding 18 names, which cannot register until Conto declares their
meaning.

**Extended 2026-09-18 by the referential-integrity pass**
(`DECISION-2026-09-18-referential-integrity.md`), because ISO-17 stops at this block's door and a reader
of either one needs to know why. A nullable tenant column and a tenant-carrying foreign key do not
compose, and the reason is the engine rather than this design: a composite key containing a null is not
checked at all under `MATCH SIMPLE`, so an `unattributed` child may name a parent that exists for nobody
and its parent may be deleted from under it, both of which a single-column key refused (**observed**,
`_evidence/decision-17-2026-09-18/engine/g7_panel_findings.txt`, G7-V1 to G7-V4); and `MATCH FULL` is
not the repair, because it admits a key null in every column and refuses one mixing a null with a value,
so it forbids an unattributed child from referencing its own parent [G3-J3, G3-J4]. So a relation under
`unattributed` or `shared-default` keeps single-column references, and what its tenant cannot reach
through them is what ISO-13's policies already say: a tenant cannot write a null tenant column under
either meaning [G3-J5], so the branch the engine stops checking is the platform's own ingest and not one
tenant's isolation from another. Two more facts belong here rather than in ISO-17. Under
`shared-default` a composite reference to the default row is refused, because a foreign key cannot
express "my tenant or null" [G3-K1], so a relation whose tenants reference defaults keeps a
single-column key or its defaults move to a platform-scoped relation, where a plain reference leaks
nothing the caller could not already read [G3-K2, G3-K3]. And a referential action that nulls the tenant
column of a `shared-default` relation publishes that row to every tenant, which is the one ISO-17
refuses [G7-X2, G7-X3].

**ISO-15. The role the application connects as cannot bypass or own the engine backstop, and boot
proves it by comparing whole sets against a record rather than by asking a list of questions.**

*Statement.* At boot, on every connection the application serves requests and jobs with, the central and
the shared plane's when they are two, and in the same catalog query ISO-06 already issues, sol reads the
facts every engine control of this document rests on. The read has two layers, and the second exists
because the first cannot be complete.

**Layer one, the privileged facts.** Whether the connection's role is a superuser, `BYPASSRLS` or
`REPLICATION`, the last because a replication connection streams the write-ahead log and takes base
backups, which carry every tenant's rows and which no row policy governs; whether it is a member, by
`pg_has_role(current_user, owner, 'MEMBER')`, of the owner of any relation in the subject; whether any
relation in the subject is owned by a role that is a superuser or `BYPASSRLS`; whether any view or
materialized view in the shared or central schema is owned by such a role; whether any `SECURITY
DEFINER` function the connection's role may execute, **in any schema of the database and not only the
two ISO-06 reads**, is owned by the connection's role, by a role the connection's role is a member of,
or by a bypassing role; whether the connection's role can create objects in either schema; whether it
can become, by `SET ROLE`, any other role that is a superuser or `BYPASSRLS`, which
`pg_has_role(current_user, role, 'MEMBER')` answers whether or not the membership inherits; which
privileges it holds on the two ledger relations, by `has_table_privilege`, since a predefined role such
as `pg_write_all_data` grants them with no `GRANT` that names the ledger; and whether it is a member of,
or can `SET ROLE` to, any of the predefined roles that reach the operating system,
`pg_execute_server_program`, `pg_read_server_files` and `pg_write_server_files`, which grant command
execution and server-file access as the database's own OS account, a total bypass, and which carry no
role attribute and no table privilege that any read above would name (panel 3, attack-1).

The function read covered the shared and the central schema until 2026-09-17, and the widening is that
day's, made because the narrow form was a live bypass rather than a theoretical one: a `SECURITY
DEFINER` function owned by a `BYPASSRLS` role, in a schema neither ISO-06 reads, executable by the
runtime role because PostgreSQL grants `EXECUTE` on a new function to `PUBLIC` with no `GRANT` anybody
writes, reads every tenant's rows past `FORCE` while every other read of this layer answers clean
(**observed**, `_evidence/hardening-2026-09-17/engine/e1_iso15_allowlist.txt`, E1-4b and E1-4c, with
E1-4d the read that names it).

**Layer two, the permitted sets.** Layer one asks whether any of a list of privileged facts is true, so a
capability whose name is not on the list is admitted in silence, and PostgreSQL's list of privileged
names is its own to extend. Layer two therefore compares whole sets, in both directions, against a set
sol records per engine major: an element observed and not recorded refuses the boot, and an element
recorded and not observed refuses it too, because a record that describes a cluster this is not has
stopped being a comparison. A one-directional comparison is a denylist with extra steps. Six axes, each
with the total read that produces its observed set, every identifier qualified to `pg_catalog` and the
probe connection's `search_path` set to the empty string for the duration, so no object in a temporary
schema shadows an operator or a function the reads use. The SQL of all six is in
`_evidence/hardening-2026-09-17/engine/e1_iso15_allowlist.txt` and
`_evidence/hardening-2026-09-17/engine/e5_pinned_and_always.txt`, verbatim, and the bracketed
identifiers are those runs' assertions.

1. **Role attributes, read as a column list and not as columns.** The observed set is the column set of
   `pg_catalog.pg_authid` and of `pg_catalog.pg_roles`, from `pg_attribute`, and the value row comes from
   `pg_roles`, because `pg_attribute` is readable to any role while `pg_authid`'s rows are not [E5-T9].
   Each recorded column carries a verdict in a closed union, `must-be-false` for `rolsuper`,
   `rolbypassrls`, `rolreplication`, `rolcreaterole` and `rolcreatedb`, `must-be-true` for `rolcanlogin`,
   `bounded` for `rolconnlimit` and `rolvaliduntil`, and `irrelevant` with a reason for the rest, so a
   `Record` over the recorded names cannot be built with a column that carries no verdict while the
   two-way comparison cannot admit a column that carries no record. **This is the axis that answers the
   question directly: a role attribute is a column of `pg_authid`, so a boot can notice that PostgreSQL
   added one.** Observed: the comparison against a recorded set with one column removed names that column
   as unadjudicated [E1-1e], names nothing when the sets agree [E1-1f], and reports a recorded column
   that has vanished, which is what a downgrade or a fork looks like [E1-1g]. Measured beside it: layer
   one adjudicates three of the seven boolean attributes `pg_authid` declares on 17.3 [E1-1d]. The same
   comparison runs over `pg_catalog.pg_auth_members`, because PostgreSQL 16 put capability into that
   catalog's columns, `admin_option`, `inherit_option` and `set_option`, rather than into `pg_authid`'s,
   so a capability can arrive as a column of a catalog an earlier version had no reason to read [E5-T8].
2. **Memberships, transitive, including the ones only `SET ROLE` reaches.** The observed set is every role
   the connection's role is a member of, by asking the reachability predicate of every row of `pg_roles`
   rather than by filtering candidates on an attribute, with `USAGE` and `SET` beside `MEMBER` so the read
   says how each is reached. The permitted set is normally empty. Nothing can hide from this read,
   because the filter is reachability itself and not a property of the target, which is the defect in the
   form layer one uses: that one selects candidates on `rolsuper OR rolbypassrls`, so a role carrying any
   other capability is outside it. **This is the axis that answers the second half of the question, and
   the first axis cannot stand in for it: a predefined role a future PostgreSQL adds is a row and not a
   column.** Observed: a role created for the purpose, carrying a real capability, is reached by the
   runtime role [E1-2b] while every read of layer one answers clean [E1-2c] and this read names it
   [E1-2d]. Its honest cost is measured too: a grant made `WITH INHERIT FALSE, SET FALSE` reaches no
   capability at all and is named anyway [E1-2f], so the axis over-reports rather than under-reports, and
   a grant made `WITH INHERIT FALSE` still reaches the capability through `SET ROLE` and is named with
   `inherits_now` false [E1-2g].
3. **The set of roles the server itself pins.** The observed set is `pg_roles` where `oid` is below
   PostgreSQL's `FirstNormalObjectId`, 16384. Compared against the recorded set for the major, a
   predefined role PostgreSQL adds refuses the boot before anyone asks whether the runtime role holds it,
   and joined with axis 2 the read also says whether it is held. Observed: the comparison against a
   recorded set missing one member names it [E5-T6], names nothing when the sets agree [E5-T7], and a
   freshly created role is outside the set [E5-T5]. **A first version of this axis read the dependency
   catalog for `deptype = 'p'`, which is the semantic read and needs no constant, and it was refuted by
   running it: PostgreSQL 14 removed the pinned-dependency rows, so on 17.3 there is not one such row in
   either `pg_shdepend` or `pg_depend` and that read answers the empty set** [E5-T1]. The threshold is a
   C constant with no projection of its own [E5-T3], which is the case ISO-16 exists for, and it is the
   reason ISO-16 is an invariant rather than a sentence here. Measured beside it: eleven of the sixteen
   roles 17.3 pins are outside every predicate layer one issues [E5-T4].
4. **The `SECURITY DEFINER` functions the connection's role may execute, in every schema.** The observed
   set is the signature, the schema, the owner, the owner's privileged attributes and the connection
   role's membership in the owner, for every definer function it holds `EXECUTE` on, directly, through
   `PUBLIC`, or through a role it can become. The permitted set is a recorded allowlist of signatures, and
   each entry records the `regprocedure` text, the owner, the function's `proconfig` and a digest of its
   definition, because `CREATE OR REPLACE FUNCTION` keeps the name, the owner and the signature and
   changes the body, so an entry keyed on a name alone permits a function that no longer is the one that
   was permitted. **Why this axis is an allowlist of signatures and not a predicate over owners:** the
   same construct owned by the relations' own unprivileged owner reads zero rows, because `FORCE` binds
   that owner too, so no filter over the owner's attributes separates the bypass from the safe helper, and
   both appear in the read side by side [E1-4e, E1-4f].
5. **The catalog grants the connection's role holds that `PUBLIC` does not.** The observed set is every
   function in `pg_catalog` the role may execute that `PUBLIC` may not, and the same over `pg_class` for
   `SELECT`, each row resolved against the role by `pg_has_role`, with the `PUBLIC` grantee of OID zero
   special-cased before that call. The permitted set is the ACL state of a freshly initialised cluster of
   that major, which is a derived artefact and not a hand-written list. **This axis is the third bypass of
   the pass, and neither the honesty bound of the version before it nor any panel had named it:**
   `EXECUTE` on `pg_read_file` granted directly to the runtime role, with no role membership anywhere,
   reads a server file [E1-3d] while every read of layer one answers clean, the membership read on the
   three operating-system roles included [E1-3e], and this read names it [E1-3f]. Its cost is measured
   rather than assumed: one sequential scan of `pg_proc`, 3330 rows on a stock 17.3 cluster, 5.1
   milliseconds in `EXPLAIN ANALYZE` and 6.6 on average over five runs [E1-3g].
6. **The role-level settings, which no read of layer one touches.** The observed set is `rolconfig` from
   `pg_roles` and, because that view projects `pg_db_role_setting` rows for `setdatabase = 0` only, the
   per-database settings it cannot see, read from `pg_db_role_setting` directly. Every `name=value` pair
   is split and each name carries a verdict in a recorded `Record`; the permitted set is normally empty,
   and the names that must be adjudicated explicitly are `row_security`, `search_path`, `role`,
   `session_authorization`, `default_transaction_read_only` and `session_preload_libraries`. Observed: a
   non-superuser sets a role-level `search_path` on itself and it shows in `rolconfig` [E1-5c];
   `session_preload_libraries` is `SUSET` and refused to a non-superuser [E1-5d] and reachable to a
   superuser, so it is a posture a host can be provisioned into [E1-5e]; and the per-database default is
   absent from `rolconfig` altogether [E1-5f], settable by a non-superuser on itself [E1-5g], and takes
   effect on the next session [E1-5h], so a boot that reads `rolconfig` alone is blind to it.

**The host's declared exceptions, which are what keep this from refusing every real host.**
`isolation.runtimeRolePermitted`, under the `isolation` block, so no top-level field is added and
`11-config-boot.md`'s bound of 32 is untouched by the same argument `provisionConnectionName` already
uses. Each entry is a role name, a definer function identity or a catalog grant, with a required reason
string. The host's word admits the entry into the comparison and it does not admit the capability: for
every declared role the boot runs axes 1, 4 and 5 over that role, and then asks the one question that
matters about it, **what it confers on the subject**. A declared role passes when it holds no privilege
on any relation in ISO-05's derived subject, on `13-audit-worm.md`'s `IMMUTABLE_TABLES`, on SCP-05's
ledger or on its closures, by `has_table_privilege` over the derived set; owns none of them; carries no
privileged attribute; and cannot become a role that does. An entry whose own subject fails its own check
refuses the boot naming the entry and the fact, on the same fail-closed path ISO-07's `unprotected`
verdict already carries.

**A role the server pins is declarable, and an earlier version of this paragraph made it the one thing
that was not.** That version refused any declared entry naming a role below `FirstNormalObjectId`, on
the reasoning that a predefined role is PostgreSQL's and not the host's to vouch for. This pass's own
closing round showed where that lands: a platform team adds an agent that needs `pg_stat_activity` and
the DBA runs `GRANT pg_read_all_stats TO app`, which is what PostgreSQL's own documentation says to do
and which confers nothing over any tenant row. Axis 2 then observes a non-empty membership set and
refuses; the declaration that would admit it was refused for naming a pinned role; and there was no
flag, so as pods cycled the fleet drained, with the only repair being to give up the monitoring. The
same held for `pg_monitor`, `pg_read_all_settings`, `pg_stat_scan_tables`, `pg_use_reserved_connections`,
`pg_checkpoint` and `pg_signal_backend`, the last of which a host grants so an application can cancel
its own runaway queries. So the test is what the role confers and not where its OID sits:
`pg_read_all_stats` holds no privilege on the subject and passes with its reason recorded,
`pg_read_all_data` holds `SELECT` on every relation in it and is refused, and the three
operating-system roles are refused by layer one before any declaration is read. That the observed set
under such a grant is `{pg_read_all_stats}` while every layer-one read answers clean is **observed**
(the closing round's own reproduction, recorded in `HARDENING-2026-09-17-review-debt.md` section I).

**Where the flag reaches, and where it does not.** A fact about the shared plane's *policies*, the
connection's role being a superuser, `BYPASSRLS` or a member of the owner of a per-tenant shared-plane
relation, names that plane's decline flag from ISO-09's `PLANE_ROW_SCOPE`, and with the flag set the boot
proceeds and the doctor lists the flag with the fact beside it: such a host runs the shared plane on the
type, the choke and the scan alone, which is the posture `acknowledgeNoBackofficeBackstop` declares. A
fact about the *ownership* of, or membership in the owner of, a member of `13-audit-worm.md`'s
`IMMUTABLE_TABLES`, of `08-scope.md`'s SCP-05 session ledger, or of its closures names **its own flag**,
`isolation.acknowledgeServingRoleOwnsAuditChain`, and never the shared plane's, so a host that declined
its row policies has not thereby declined the integrity of its own audit trail and a host that cannot
split its roles has not thereby declined its row policies. With that flag set the boot proceeds and the
doctor's line reads that the audit trail has `no guard`, in those words. That split is the pass of
2026-09-17's and it is decision 13 re-answered; section 7's decision 13 carries the argument, including
why the flag exists after the same pass first wrote the refusal without one, and
`13-audit-worm.md`'s WRM-11 carries the consequence. A plane whose entry is not declinable refuses
with no flag either way. The subject of both layers is ISO-05's derived set on every armed plane, with
each partition of a partitioned member, both members of `IMMUTABLE_TABLES`, and the SCP-05 ledger and its
closures.

**Why the membership read answers true on a host that has just done the right thing, and what that
costs.** The read is `pg_has_role(current_user, owner, 'MEMBER')`, which is transitive, and it is
deliberately the widest of the three spellings because `MEMBER` holds for a grant made `WITH INHERIT
FALSE, SET FALSE` whose holder can still grant itself `SET` through its admin option. One consequence
was measured by this pass's own closing round, after the pass had written the refusal with no flag, and
it is why the flag came back. On a host built the way the old tree builds one there is one role and it
is the serving role, so it is the only credential that can create the provisioning role. On PostgreSQL
16 and later the creator of a role is recorded as a member of it with admin option, and the grantor of
that automatic grant is the cluster's bootstrap superuser, so the serving role becomes a member of the
provisioning role, which is a member of the owner, and the transitive read answers **true** on a host
that has just performed exactly the split `20-execution.md`'s ordering 12 asks for. The serving role
cannot undo it either: revoking its own grant leaves the automatic one, and revoking that one requires
`GRANTED BY` the bootstrap superuser, which it is refused with `42501` (**observed**, the grant's shape
at `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt` E2-P2 and E2-P3, and the transitive answer
and the refused revoke by the closing round's own reproduction, recorded in
`HARDENING-2026-09-17-review-debt.md` section I). So the split's first step is not one a host can
perform with the credential it has, and the requirement is stated where a host meets it, in ordering 12:
**one bootstrap action by a role that is not the serving role**, creating both roles and leaving the
serving role a member of neither. Sol cannot make a host arrange that, which this invariant's weak field
already says of two roles in general, and a host that cannot arrange it sets the flag and is listed
rather than not booting at all.

sol's own migrations, the ledger, the plane functions, the chain tables and the renderer's policies run on
the connection the configuration names for provisioning, `isolation.provisionConnectionName`, which the
old tree already carries for one purpose and defaults to the central connection
(`services/isolation/vector_provisioning.ts:114-116`); the boot does not trust the name, it reads the
owners. That provisioning connection is registered only when the application environment is `console`,
never in a web or worker process, and a serving boot in which an owner-capable provisioning connection is
configured is refused, since ISO-15's guarantee that request and job code cannot act as the owner rests on
the owner's credentials being absent from the serving process; the old tree instead exports the
provisioning name and opens it from in-app code (`services/index.ts:118`,
`services/isolation/vector_provisioning.ts:154`), which is the posture this refuses (panel 3, advocate-5).

Added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`), found while correcting
the review's own mechanism after its panel, since every privilege that mechanism revokes is void for a
runtime role that owns the relation. **Extended 2026-09-17 by the review's third panel**: the
operating-system predefined roles, the console-only provisioning connection and the refusal of a serving
boot that carries it are that panel's. **Restated 2026-09-17 in the permitted form**
(`HARDENING-2026-09-17-review-debt.md`): layer two, the widening of the function read to every schema, the
host's declared exceptions and the flag's split are that pass's, and the three capabilities layer one
admits in silence were observed rather than argued.

*Altitude.* Replaces a sentence in a migration stub's comment, "The app's runtime role must NOT have
BYPASSRLS or SUPERUSER" (`enable_rls_backoffice_isolation.stub:28-29`), which nothing reads, and it
replaces the per-host assumption, never written, that the role that runs the migrations and the role
that serves requests are different. The old tree makes them the same role by construction: it creates
the shared schema, runs its migrations and creates tenant schemas through the application's own
connection (`commands/setup_backoffice.ts:21`, `services/isolation/schema_pg_driver.ts:78`). Layer two
additionally replaces the reading, held by the version of this invariant committed on 2026-09-16, that an
enumeration of PostgreSQL's privileged names is a statement about capability.

*Mechanism.* A boot-time shape check, discipline rule 4, reading the catalog through ISO-08's
declaration, whose projection gains the owner facts beside `policyRoles` and, for layer two, one entry per
axis carrying the SQL that produces its observed set and the type of its recorded set, so `RuntimeRoleShape`
is a mapped type over the declaration's keys and an axis cannot be typed without an expression feeding it.
ISO-07's verdict then answers `unprotected` for a relation whose owner the connection is a member of or
whose owner bypasses row security, with that reason, so the existing fail-closed path carries the refusal
rather than a second one. The forcing constructs are four. A type where the bad state has no
representation, for the per-axis verdict record, which cannot be built with a recorded element that
carries no adjudication. A total function over a closed vocabulary, for the comparison itself, which is a
difference of two sets in both directions and therefore has no predicate to forget. A boot-time
derivation, for every axis's vocabulary, which is a query result rather than a list, and for the permitted
baselines, which are generated from a freshly initialised cluster per supported major rather than typed.
And a single choke, ISO-08's declaration and ISO-07's existing verdict. Every read of layer one, and every
read of layer two, was run as the runtime role against PostgreSQL 17.3 and returns what the check needs
(**Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt` for layer one and
`_evidence/hardening-2026-09-17/engine/` for layer two; the identifiers in brackets are those runs'
assertions). On the fixture as this document requires it, layer one answers no fact at all [K1] and each
axis of layer two answers its recorded set [E1-2a, E1-3c, E1-4a, E1-5a, E5-T7]. With the runtime role
made a member of the owner role, layer one names every relation in the subject, the plane functions and
both schemas [K2], and that membership is the whole backstop gone: the member turns `FORCE` off and reads
every tenant and the session ledger with no claim [K3]. Revoked, the read is clean again and the sweep
reads zero rows [K4]. A superuser connection answers true and can create in both schemas [K5]. The same
query shape reads the policies and the functions ISO-13's boot comparison needs [K6, K7]. A `BYPASSRLS`
role granted to the runtime role without inheritance is named, and `SET ROLE` to it reads every tenant
with no claim [K8]. The predefined `pg_read_all_data` and `pg_write_all_data` granted to the runtime role
give it every ledger privilege but `TRUNCATE`, which the read lists, and a direct insert then opens a
ten-year session the open function would have capped, which reads every tenant [K9]; revoked, the read is
clean [K10]. `REPLICATION` given to the runtime role is reported, and a replication-protocol connection
that was refused before, with "permission denied to start WAL sender", opens and answers
`IDENTIFY_SYSTEM` [K11]; that the stream then carries every tenant's rows is PostgreSQL's documented
behaviour and was not replayed here. `pg_execute_server_program` granted to the runtime role, which no
attribute above names, is reported by the read, and a `COPY ... FROM PROGRAM` that was refused before then
runs an operating-system program, the read clean again once the role is revoked [K12]. A view owned by a
superuser, which reads every tenant through a policy that answers zero to the same role reading the table
[M12], is named by the read [M12b].

*Why this is honestly weak.* Three bounds, and the first is the one that matters.

**Against a party that can write the catalog, this invariant proves nothing, and nothing in sol can.** Sol
runs inside the cluster it is reading. A superuser, or any role that can grant, can grant the runtime role
anything after the read, replace a definer function the record permits, set
`session_preload_libraries` on the runtime role to load code into the serving session, or read every
tenant's rows itself without involving sol at all. The subject of this check is therefore exactly one
thing, the host's own configuration as seen on the serving connection at the instant of the boot read. What
makes that a bound rather than a hedge is that it names who is not bound, anyone who can write the catalog;
what is still bound, the host's configuration at boot; and where the residual window is, from the read to
the next boot with the doctor as its only report. All three are falsifiable.

**The window between boots is irreducible by any boot read**, and layer two does not shrink it. A role
granted membership in the owner, or a bypassing role, after boot passes until the next boot. It cannot be
closed by transaction isolation either, because PostgreSQL's catalog scans do not honour the transaction
snapshot, so the role read and the relation read cannot be made atomic inside one repeatable-read
transaction. The option this pass did not take, and it is recorded here rather than implied away, is a
per-statement or per-connection re-read, whose cost nobody has priced. What this pass did take is the
cheaper half: the same query re-issued on a schedule and on every doctor run, emitting its result as a
registered guard beside `guard.rls_protected_set`, so a host that drifts into the weak posture emits a
dated fact rather than being silent until the next deploy. That emission is a report and not a refusal,
and whether the re-read should instead end the process is section 7's decision 14, left to the user,
because a process that exits when a DBA grants a role is an availability property the operator may not
want.

**Two axes make a bypass less likely rather than impossible, in the words this bundle requires.** Axis 4
identifies a permitted definer function by a digest of its definition, so a replacement is detected at the
next boot and not when it happens; the digest differs for a replaced body and returns to its value when
the body is restored, which is tamper evidence and not prevention (**observed**, `_evidence/hardening-2026-09-17/engine/e5_pinned_and_always.txt`, E5-G9).
And axis 5's permitted set is the ACL state of a fresh cluster, which every managed provider differs from,
so on RDS, Cloud SQL, Azure, Neon and Supabase that axis refuses every host until a baseline for that
provider exists. Whether those baselines are sol's to carry is section 7's decision 15: if they are, sol
ships a table about other people's clusters and owes a derivation for each, and if they are not, a host's
first boot on a new provider is a refusal it clears by recording its own baseline, which is self-signed
and worth the host's honesty. The same cost falls on `CREATE EXTENSION`, which adds `pg_proc` rows and
grants, so a routine extension install refuses the next boot until it is declared. **The expensive case
is neither of those, and this paragraph named the wrong one until the closing round over this pass
corrected it.** It is a membership grant a DBA makes to solve a monitoring problem. That one arrives
with no deploy, takes effect on the next pod to be rescheduled rather than at a moment anybody is
watching, and drains a fleet pod by pod; and because axis 2's permitted set is empty on a correct host,
every legitimate membership a host ever grants is a boot refusal until it is declared. That is the
action operators actually perform, and it is the one to be honest about, because a gate that reddens
after routine work is a gate somebody silences. Two things keep it survivable and both are this pass's:
such a role is declarable on what it confers rather than refused for being one the server pins, and the
doctor's re-read reports the drift before the next boot meets it.

**Why the first pass enumerated, which the version committed on 2026-09-16 did not say.** The denylist was
reachable in one query against one cluster on one afternoon, and layer two needs a derived baseline per
major, a harness that initialises a throwaway cluster to derive it, and a configuration surface for the
host's exceptions, none of which could be observed in that pass. That is a cost and reversibility reason of
the same kind section 7's decision 13 gives, and writing it is what makes the earlier choice an honest weak
mechanism rather than an unexamined one.

*Fail posture.* Fail-closed at boot. A layer-one fact about the shared plane's policies names the fact, the
object and that plane's decline flag, with the flag as the only way through and the doctor as its report,
per discipline rule 7. A fact about the ownership of `IMMUTABLE_TABLES`, the ledger or its closures, and
any layer-two element outside the recorded and declared sets, names the axis and the element and refuses
with no flag to name. No relaxed posture in development or test, per `11-config-boot.md`'s CFG-05. The
whole invariant is conditioned on the three built-in PostgreSQL drivers: under `sqlite-memory` every plane
answers `none`, there are no roles, no row security and no definer functions, so both layers derive an
empty subject and the boot passes with no flag, which section 5's acceptance line requires.

*Mutant.* Grant the owner role to the runtime role in a fixture: the boot refuses naming every relation
[K2], and the same fixture with the refusal disabled reads every tenant [K3]. Connect as a superuser: the
boot refuses naming the fact [K5]; set `acknowledgeNoBackofficeBackstop`: it boots and the doctor lists
the flag beside the fact. Grant the runtime role a `BYPASSRLS` role without inheritance: the boot refuses
naming that role [K8]. Grant it `pg_write_all_data`: the boot refuses naming the ledger privileges [K9].
Give it `REPLICATION`: the boot refuses naming the attribute [K11]. Grant it
`pg_execute_server_program`: the boot refuses naming the role [K12]. Create a superuser-owned view in the
shared schema: the boot refuses naming the view [M12b]. Under `rowscope-pg`, connect as a `BYPASSRLS`
role with every flag set: the boot still refuses, naming the tenant plane. Make the runtime role the owner
of a member of `IMMUTABLE_TABLES` with every flag set: the boot still refuses, naming the table and the
ownership. For layer two, one mutant per axis, each planted and observed: grant the runtime role a role
that is on no list [E1-2d]; grant it `EXECUTE` on `pg_read_file` [E1-3f]; create a definer function owned
by a bypassing role in a third schema [E1-4d]; set a per-database `search_path` on the runtime role
[E1-5f]; remove one member from the recorded attribute set [E1-1e] and from the recorded pinned set
[E5-T6]. Null mutant: the fixture as required boots with no fact and every axis silent [K1, E1-1f, E5-T7].

*Guard.* `backstop_owner.spec.ts` in the fault-injection tier, which is section K of the review's run
promoted together with the five probes of `_evidence/hardening-2026-09-17/engine/`, with a boot spec per
fact and per axis; the doctor spec for the flag's line and for the scheduled re-read's guard emission; and
corpus entries for the membership, becoming, data-role, superuser, replication, operating-system-role and
view mutants of layer one, the last of which is the review run's planted M12, and for the five axis mutants
of layer two.

*Anchors.*
- `derivation` `packages/sol/src/isolation/rls_boot_probe.ts` must contain `pg_has_role(current_user, c.relowner`
- `record` `packages/sol/src/isolation/runtime_role_shape.ts` must contain `RUNTIME_ROLE_SHAPE`
- `spec` `packages/sol/tests/@integration/fault_injection/backstop_owner.spec.ts` must contain `rolbypassrls`

*Additive or breaking.* Breaking for every host whose application connects as the role that ran its
migrations, which is every host built the way the old tree builds one: such a host either provisions a
second role and runs sol's migrations under it, or sets the shared plane's decline flag and is listed
by the doctor, and after 2026-09-17 the flag no longer covers the ownership of the chain tables or the
ledger, so that host must split the role before sol's first migration rather than declare its way past it.
Breaking a second time for every host on a managed provider or with an extension installed, until axis 5
carries a baseline for it or the host declares the difference. Additive to the published surface.

**Extended 2026-09-18 by the referential-integrity pass**
(`DECISION-2026-09-18-referential-integrity.md`), which answers section 7's decision 16 and widens this
invariant's subject by one read. What a declared `SECURITY DEFINER` function confers on the connection
is what its OWNER's ATTRIBUTES confer, and ownership of the relations is not part of it: measured inside
a tenant's claim, a definer function owned by a `BYPASSRLS` role hands its caller every tenant's rows,
the same body owned by an ordinary role hands back exactly what the caller already had, and owned by the
relations' own owner it hands back the same, because `FORCE` binds the owner (**observed**,
`_evidence/decision-17-2026-09-18/engine/g4_definer_subjects.txt`, G4-O0 to G4-O3). So the test for a
declared function is the attribute half of the role test above, applied to `pg_proc.proowner`, and
**not** the whole of it: the ownership clause would refuse `13-audit-worm.md`'s WRM-11 append functions,
which are owned by the chain tables' owner by design, which is the shape a host declares to keep a real
job alive and the shape a third chained table will write. The recommendation section 7's decision 16
carried, that the entry be tested by "the role test ISO-15 already spells", is therefore refused in the
same pass that answers it, and this paragraph is the answer.

The subject widens because the declared functions are not the only ones. A `SECURITY DEFINER` **trigger**
function owned by a `BYPASSRLS` role returns another tenant's data from an ordinary insert by
request-path code, and nothing declares it anywhere: it is attached to a relation rather than listed
(**observed**, `_evidence/decision-17-2026-09-18/engine/g7_panel_findings.txt`, G7-AA1). The read that
sees it is the join this invariant already makes, pointed at `pg_trigger.tgfoid` and at the functions a
`CHECK` constraint names [G7-AA2], so that read gains the definer functions attached to a relation
ISO-01 declares per-tenant, tested by the same attribute half. **Two things about it are the closing
round's, and both narrow it.** Its subject is ISO-01's declarations and not ISO-05's set filtered by the
applied backstop migration, for the reason ISO-17 gives: a host that declined the row policies did not
decline this, and the same pass writing the two subjects differently was an inconsistency a lens found
by reading them side by side. And it **reports** rather than refusing: the trigger function a host
already has was created by whoever ran the migration, so its owner is commonly a superuser, layer two's
two-way comparison would refuse that host's boot, and the only exit is
`ALTER FUNCTION ... OWNER TO`, which for a definer function is often a redesign of the reason it is
definer at all. A refusal there is one on a state a real host cannot leave with the credential it has,
which is the failure the pass of 2026-09-17 made four times, so this lands as a doctor line and a
registered guard beside the layer-two re-read, and the refusal is left to the day a host asks for it. Two honest bounds come with it.
The test reads one function's owner and a body is a call graph: a definer function owned by an ordinary
role whose body calls one owned by a `BYPASSRLS` role hands its caller the fleet, and the owner join
answers the ordinary role [G4-O4b]. And the owner is one `ALTER FUNCTION` away at any moment [G4-O5],
which is section 7's decision 14's window and not a new one, so the doctor's re-read is what carries this
fact rather than the boot alone.

**ISO-16. The engine major is adjudicated, and a vocabulary with no catalog projection refuses an
unadjudicated one.**

*Statement.* At the same boot phase and on the same connection, sol reads `server_version_num` and
compares its major against the majors it carries a recorded baseline for. An unadjudicated major refuses
the boot, naming the version it read and the majors sol records, under its own acknowledgement flag,
`isolation.acknowledgeUnadjudicatedEngineVersion`, which is not the shared plane's decline flag because a
host upgrading PostgreSQL has not declined its backstop and must not be made to say that it did.

**What the flag admits, which the first version of this invariant did not say and which made the flag
worthless.** Three of ISO-15's layer-two axes compare against a set recorded per major: the role
attributes of axis 1, the pinned roles of axis 3 and the catalog grants of axis 5. On an unadjudicated
major there is no such set, and the version written earlier on 2026-09-17 left the branch unwritten,
which is two wrong answers and no right one. Comparing against another major's set reports every element
that major added or dropped, and refuses under layer two's own posture, which named no flag, so the
version flag admitted the read and handed the host straight to an unflaggable refusal: a host on
PostgreSQL 16 would be told that `pg_maintain` has vanished, a role 17 introduced. Skipping the axes
silently would be three of six comparisons answering nothing while the boot reads clean, which is the
absence folded into a value this bundle exists to remove. So the branch is written and it is the third
answer: **on a major this flag admits, the three per-major axes do not run, and not running is a
value.** The boot emits, and the doctor prints, one line per axis that did not compare, naming the major
it has no set for; the flag's own line says which axes are silent because of it; and the projection
carries `notCompared` per axis rather than an empty difference, so a reader and a `Record` over the axes
can both tell "compared and agreed" from "did not compare". The other three axes, the transitive
memberships of axis 2, the definer functions of axis 4 and the role-level settings of axis 6, compare
against sets that are not per-major, run unchanged on any major, and are most of what layer two is for.

**And one recorded vocabulary is replaced by a trial, because a recorded one errors rather than
reporting.** An earlier version of this invariant carried a privilege vocabulary per major, and
`has_table_privilege` raises `22023` on a privilege name the engine does not know, so a set recorded for
17 and evaluated on 16 aborts the read rather than naming a difference. The vocabulary is therefore
derived on the live cluster by trying each name and keeping the ones the engine accepts, which is
self-adjudicating on every major and needs no record; what stays recorded is the count sol expects to
survive the trial, so a major that adds a privilege is a difference this invariant reports rather than a
silence.

This invariant exists for one reason, and the reason is measured rather than argued: ISO-15's layer two is total over
every vocabulary the catalog projects, and at least two vocabularies it depends on have no projection at
all. The boundary between a role the server pins and a role a host created is
PostgreSQL's `FirstNormalObjectId`, a C constant, and nothing in the catalog says what it is
(**observed**, `_evidence/hardening-2026-09-17/engine/e5_pinned_and_always.txt`, E5-T3, with E5-T1 the
dependency read that used to carry this and answers the empty set from PostgreSQL 14 onward). Privilege
names are the second: `has_table_privilege` raises on a name it does not know, so a recorded privilege
vocabulary can be shown not to have shrunk by trial, and a privilege PostgreSQL adds has no catalog row
and no catalog column to be found in. The trial finds eight table privileges on PostgreSQL 17,
`SELECT`, `INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`, `REFERENCES`, `TRIGGER` and `MAINTAIN`, against the
five ISO-15's layer one enumerates, and `MAINTAIN` is the one 17 added, which is why a vocabulary
recorded on 17 and evaluated on 16 raises rather than reports.

Added 2026-09-17 by the hardening pass (`HARDENING-2026-09-17-review-debt.md`), and corrected the same
day by that pass's own behaviour-only closing round, which found that the flag as first written admitted
the version read and handed the host to a refusal no flag could discharge.

*Altitude.* Replaces nothing, because nothing here read the engine's version. It is what keeps ISO-15's
layer two from claiming a completeness it cannot hold: layer two is complete over the vocabularies the
catalog projects, and this invariant is the refusal for the vocabularies it does not.

*Mechanism.* A boot-time derivation of one number and a total `Record` keyed on the majors sol records,
whose values are the per-major baselines axes 1, 3 and 5 of ISO-15 compare against, so a baseline cannot
be added without a major and a major cannot be adjudicated without a baseline. The baselines are generated
by initialising a throwaway cluster per major and reading the same six axes, which is the construct
`_evidence/hardening-2026-09-17/engine/` already uses for one major, and the generator is what a reviewer
diffs rather than a table a reviewer trusts.

*Why this is honestly weak.* It refuses an unadjudicated major and it cannot tell whether an adjudicated
one is adjudicated correctly: a baseline derived on a vanilla cluster of major N is a statement about that
cluster and not about the host's. It also refuses a minor upgrade of an adjudicated major on no evidence at
all, because the comparison is per major and PostgreSQL has changed catalog contents inside a major before;
that is a deliberate coarseness and the finer form, a baseline per minor, was not taken because the
baseline count would then follow the release cadence rather than the vocabulary.

*Fail posture.* Fail-closed at boot, naming the version and the recorded majors, with
`isolation.acknowledgeUnadjudicatedEngineVersion` the only way through and the doctor listing it with the
version beside it, per discipline rule 7. Under `sqlite-memory` the read does not run, since there is no
engine major to adjudicate.

*Mutant.* Record majors 16 and 17 and boot against 17.3: green. Remove 17 from the recorded set: the boot
refuses naming 170003 and the recorded majors. Set the flag: it boots and the doctor lists the version.
Remove a privilege name from the recorded vocabulary and re-run ISO-15's axis 5: the comparison names the
recorded name that no longer appears.

*Guard.* `engine_version_pin.spec.ts` in the fault-injection tier, beside `backstop_owner.spec.ts`, with a
corpus entry for the unrecorded major and one for the shrunk privilege vocabulary.

*Anchors.*
- `record` `packages/sol/src/isolation/engine_baselines.ts` must contain `ADJUDICATED_MAJORS`
- `spec` `packages/sol/tests/@integration/fault_injection/engine_version_pin.spec.ts` must contain `server_version_num`

*Additive or breaking.* Additive to the published surface. Breaking for a host on a major sol does not
record, which on the day this lands is every major but 17, since 17.3 is the only one any baseline here
was derived from; such a host sets this invariant's flag, boots with layer two's three per-major axes
declared as not compared, and appears in the doctor's report saying so, which is a weaker posture the
host chose and not a refusal. The generator that produces a baseline is what turns that host into a
compared one, and until it has been run on a second major this invariant's own honest reach is one.

**ISO-17. A reference between two per-tenant relations carries the tenant claim, because the engine's
referential integrity reads no policy, and boot derives every reference that does not.**

*Statement.* Added 2026-09-18 by the referential-integrity pass
(`DECISION-2026-09-18-referential-integrity.md`), which is also where the half of it this invariant
does NOT take is argued. PostgreSQL applies a unique index, an exclusion constraint and a
referential-integrity check with row security bypassed, so nothing in this document is consulted on any
of those paths.
**Observed** from zero (`_evidence/decision-17-2026-09-18/engine/g1_ri_crosses.txt`), as an ordinary
runtime role that is not a superuser, not `BYPASSRLS` and owns nothing the policies protect, inside one
tenant's claim, with no platform session in existence and no role designated [G1-A1, G1-A2, G1-A4]: a
reference from tenant A's row to a row of B's that A cannot read is accepted [G1-C1, G1-C2], while the
same reference to an id that exists for nobody is refused `23503` [G1-C3], which is an existence oracle
over another tenant's primary keys; after it exists B cannot delete its own row even having deleted
every referencing row B can see [G1-D0, G1-D1]; and under `ON DELETE CASCADE` B's delete of its own row
destroys A's [G1-D3, G1-D4]. So, on a per-tenant shared-plane relation whose tenant column is
`NOT NULL`: **every foreign key whose referenced relation is another such relation carries the tenant
column on both sides and at the same position**, `FOREIGN KEY (tenant_column, parent_id) REFERENCES
parent (tenant_column, id)`, which the parent answers with `UNIQUE (tenant_column, id)`; **and no
referential action on such a key writes the tenant column**. The two halves are one invariant. The
composite key closes the oracle, the pin and the cascade [G2-F2 to G2-F5b] and it is itself what lets
`ON DELETE SET NULL` and `ON DELETE SET DEFAULT` rewrite the tenant column, which a single-column key
cannot do [G7-X1, G7-X2]: under the first a tenant's own delete publishes its row to every tenant
[G7-X3, G7-X4] and under the second it hands the row to the tenant the column default names [G7-X5],
so a rule that stopped at the columns would open what it closed. The engine's own column list is the
repair, `ON DELETE SET NULL (parent_id)`, from PostgreSQL 15 [G7-X6].

**The two clauses have different subjects, and saying so is the first thing this pass's own closing
round made it write down.** The first clause, the key that carries the tenant column, applies where the
tenant column is `NOT NULL` on both relations and neither is partitioned. The second, the referential
action, applies to **any** key that carries the tenant column at all, whatever the column's nullability,
because the action writes that column and the nullability is what makes the write possible rather than
what makes it harmless. A single restriction covering both was the shape the round broke: it left the
action clause reachable only on the population the first clause excludes.

**A nullable tenant column is out of the FIRST clause**, because there the composite key is not a
tighter check but no check: `MATCH SIMPLE` skips a key with any null in it, so an unattributed child
may name a parent that exists for nobody, and that parent may then be deleted out from under it, both
of which the single-column key refused [G7-V1 to G7-V4]; `MATCH FULL` is not the repair, since it
refuses the legitimate pair, an unattributed child under an unattributed parent, for the same reason
[G3-J3, G3-J4]. **A partitioned relation is out of it on either end**, because a unique constraint on a
partitioned table must contain every partition column, so `UNIQUE (tenant_column, id)` is refused
`0A000` on a partitioned parent and the child's reference is then refused `42830` [G7-W1 to G7-W3];
and on a partitioned CHILD the engine refuses `ADD CONSTRAINT ... NOT VALID` outright, `42809`, even
over clean data [G8-FF1], so the staged repair does not exist there at all and a refusal would be one
with no exit. Both are reported and neither is refused, which is `00-foundation.md`'s discipline rule 8
applied to this block rather than cited by it. **And uniqueness is not part of this invariant**, which
is the largest thing this pass declined: section 7's decision 18 carries the three measurements that
took it out and what is done instead.

**What the second clause costs to write correctly**, because the engine is asymmetric here and the
first version of this block was wrong about it. `ON DELETE SET NULL` and `ON DELETE SET DEFAULT` take
a column list, so a host names the reference column and leaves the tenant column alone. `ON UPDATE`
takes no column list at all: PostgreSQL refuses one with `0A000` [G8-BB2], so an update action of
either kind writes every referencing column including the tenant's, and the only repair is to drop the
action. A derivation reading the delete path's list as though it governed both answers nothing for
`ON DELETE SET NULL (parent_id) ON UPDATE SET NULL`, which is what a host writes when it applies this
block's own recommended repair, and that constraint then publishes a tenant's row to the fleet on an
ordinary key rewrite [G8-BB3, G8-BB4]. `ON UPDATE CASCADE` writes the tenant column too, and it is
reported rather than refused, because it moves a subtree consistently rather than across a boundary and
because no tenant can reach it: rewriting a parent's tenant column is refused by the policy [G8-EE1],
while the provisioning connection doing it carries the children with it [G8-EE2, G8-EE3].

*Altitude.* Replaces the per-reference decision to notice that `REFERENCES parent (id)` on a shared
table names every tenant's rows, which is a decision nobody writes down and which reads correct in
review because it is exactly what a single-tenant schema says. It also replaces the reading of the
cascade this design carried for a day: the row the engine destroys belongs to whoever planted the
crossing reference, and a third tenant is untouched [G7-Z1], while a tenant cannot aim it elsewhere
because it cannot write a row carrying another tenant [G7-Z2]. What one tenant durably does to another
is the pin, a refused `DELETE`, and this block says that rather than letting the words "cross-tenant
write" carry a severity the measurement does not support.

*Mechanism.* A boot-time derivation over one catalog query, with no new declaration, no new
configuration field and no flag. Its subject is every per-tenant relation of every plane the active driver walls
with `row-scope`, closed over `pg_inherits` so a partition or an inheritance child carries its parent's
declaration. **That is two sources and not one, which this pass's closing round measured the hard way.**
On the shared plane the tenant column is ISO-01's declaration. On the tenant plane under `rowscope-pg`
there is no such declaration, because ISO-01 says the shared plane is the only plane that owes a scope,
and the column is the one the driver is configured with: a subject read from ISO-01 alone omits every
tenant-plane relation on the one driver where the row predicate is the whole wall, and the crossing
write and the existence oracle are live there with the derivation producing neither a refusal nor a
line. What the subject is deliberately **not** is ISO-05's set filtered by the applied backstop
migration: a host that declined the row policies under `acknowledgeNoBackofficeBackstop` declined
policies and did not thereby decline referential integrity, and one boolean waiving a second guarantee
is the conflation section 7's decision 13 spent a pass undoing. The query reads the runtime role's own
privileges, so a key no caller can collide with is not in the report at all, which is what keeps
`13-audit-worm.md`'s chain tables out of it without naming them: the runtime role holds `SELECT` on a
member of `IMMUTABLE_TABLES` and nothing else, and granting it `INSERT` brings the line back
[G6-S3, G6-S4]. Two findings refuse a boot, a reference that does not carry and pair the tenant column
and a referential action that writes it; every other finding is a line the doctor prints, which
`16-health-doctor.md`'s HLT-04 carries. The derivation and its two versions are in
`_evidence/decision-17-2026-09-18/engine/derivation.mjs`; one boot read over two hundred relations, 799
constraints and 600 indexes costs of the order of a tenth of a second on one warm machine
[G5-T1 to G5-T3], beside ISO-06's probe and ISO-15's six axes, and the design quotes the order and not
the figure.

Four clauses of that query exist because this pass's closing round measured a host getting worse
without them, and they are listed rather than implied. It reads a constraint once, at
`conparentid = 0`, because a partition inherits its parent's constraint as a row of its own and the
first version judged the partitioned case as a plain one and named it once per partition. It resolves
a declared relation's name **schema-qualified** and never through `search_path`, because ISO-15 empties
that setting for the duration of its own axes and an unqualified read there resolves every declared
name to nothing, which is this whole invariant answering silently green on a host that has the defect
[G8-GG1, G8-GG2]. A declared column the relation does not carry is its own finding rather than a NULL
that downgrades a refusal to a report [G8-HH4]. And the surrogate exemption counts a partitioned
relation's partition columns as part of its primary key rather than against it, because PostgreSQL
requires them there, and requiring one column outright printed a line per partition, one more every day
on a daily-partitioned relation [G8-HH1].

The repair is always available and it is staged, which is what makes the refusal reachable. A host
whose rows already cross cannot add the constraint at all, `23503` [G3-L2]; `NOT VALID` adds it over
the same data [G3-L3], still refuses the next row that would cross [G3-L4], and the catalog says it is
unvalidated so the doctor can read it [G3-L5]; `VALIDATE` refuses until the host repairs [G3-L6] and
passes after [G3-L7]. **What that path costs is measured and not free.** The `NOT VALID` step takes a
`ShareRowExclusiveLock` on the PARENT as well as on the relation being altered, so a tenant writing
that parent meanwhile is refused `55P03` [G8-II3, G8-II4], which is a second live relation the
migration does not name. The parent's `UNIQUE (tenant_column, id)` is one index build, and a host that
cannot take the lock builds it with `CREATE UNIQUE INDEX CONCURRENTLY`, which needs a migration that
does not run inside a transaction: a plain unique INDEX is enough for the reference to name, so the
`ADD CONSTRAINT ... USING INDEX` the first version of this paragraph prescribed is not needed and its
second exclusive lock is not paid [G8-JJ6]. Two steps this paragraph did not name and now does. The
in-place index build stops the CHILD's writes too, because every child insert locks the parent for its
own check. And the OLD single-column reference has to be dropped, or this derivation keeps refusing it
[G8-JJ3]; that drop takes `ACCESS EXCLUSIVE` on both relations [G8-JJ4] and is the widest lock of the
path, so the staged migration is three steps and its last one is the one to schedule. A cancelled
concurrent build leaves an index behind that is unique, live and not valid, the retry then fails
`42P07`, and the repair is a `DROP INDEX` this design would not otherwise have mentioned. Every
duration here is a lower bound, because one long reader in front of a three-millisecond exclusive step
holds every later statement behind it, which is why the migration sets `lock_timeout` and retries
rather than waiting. And the index is permanent: on 100,000 rows it cost 42 and 49 per cent of the parent's write path in the
two orders the measurement was run in, and 33 per cent of the relation's total size [G8-II1, G8-II2].
That is the price of this invariant on every per-tenant relation that is the parent of a reference, it
is paid forever rather than at the migration, and nothing here makes it smaller.

*Why this is honestly weak, in eleven places.* What becomes inexpressible is a reference between two
`not-null` per-tenant relations that the engine will resolve across the tenant boundary, on a host
whose boot reads this. Eleven things stay expressible, and the last four were added by this pass's own
closing round.

1. **The surrogate primary key is exempt, and it is not a one-bit oracle.** A caller that can name
   another tenant's primary key reads that row's VALUES, not its existence:
   `INSERT ... ON CONFLICT (id) DO UPDATE ... WHERE <predicate over the conflicting row>` evaluates the
   predicate over the invisible row and answers `42501` or nothing, and a binary search over the same
   statement recovered a nine-character secret of another tenant's (**observed**, G7-Y1 to G7-Y4). No
   key shape reaches it, because a composite primary key breaks every reference that names the parent
   by id alone and sol declares no id type. What stands there instead is that the id be unguessable,
   and the doctor reports a per-tenant relation whose surrogate key is sequential rather than random,
   which is the one fact that decides whether this paragraph is reachable at all.
2. **Volume, twice.** `pg_class.reltuples` hands the runtime role the fleet-wide row count [G1-E1],
   and the sequence behind a surrogate key is fleet-wide, so a tenant's own two consecutive ids count
   every other tenant's inserts in between [G1-E2, G2-H2]. Neither is closed by any key shape and
   neither is closed here.
3. **A partitioned relation.** Out of scope above, and the workaround is worse than it looks: with the
   partition key in the unique key a tenant holds two rows with the same natural key in different
   partitions, and a derivation that tests containment sees the tenant column in the key and accepts it
   [G7-W4]. So a key containing the tenant column is not by itself evidence that it separates anything.
4. **A relation nobody declared.** The derivation reports one, and reporting is all it can do: its
   rows belong to a tenant through a parent and no column says so, which is section 7's decision 1.
   The only cascade sol itself ships that crosses tenants is exactly that shape, and it is live on
   every host that ran `create_tenant_webhook_deliveries_table`.
5. **The declared column and the policy's column are compared by nobody here.** A key that carries the
   declared tenant column while the relation's policy reads a different one separates nothing, and the
   derivation stays silent by design [G6-R2a, G6-R2b], because that disagreement is ISO-13's boot
   comparison between a relation's policies and the renderer, and a second reader for one fact is how
   two answers start disagreeing.
6. **Definer functions attached rather than declared.** A `SECURITY DEFINER` trigger function owned by
   a `BYPASSRLS` role returns another tenant's data from an ordinary insert [G7-AA1]; ISO-15's
   extension below is where that lands, and it is named here because a reader of this block will ask
   what else bypasses the boundary without a key.
7. **One machine, one major.** PostgreSQL 17.3, on a cluster created for this pass and discarded
   after it, with SQL written for this pass. `ON DELETE SET NULL` with a column list is PostgreSQL 15
   and later, and a host on an older major has the vector of the statement above and not the repair.
   Beside the major, one thing this rule does not read is how the two sides COMPARE: a nondeterministic
   collation on one side and not the other makes the reference resolve between two tenant strings that
   differ, and the derivation sees a correct composite key. The reason it is a limit here and not a
   defect is that the relation's policy reads the same column, so the two tenants are already one
   tenant at the engine before any key is consulted, and what breaks first is not this.
8. **The privilege read that keeps a key out of the inventory is a noise filter and not a control.**
   The inventory asks whether the runtime role holds `INSERT` or `UPDATE` on the relation, and
   request-path code reaches a key three ways that read does not see: a `SECURITY DEFINER` function,
   which is the shape `13-audit-worm.md`'s WRM-11 mandates; an auto-updatable view; and a definer
   trigger on a relation the role may write. Measured on a relation the runtime role may only read,
   holding a fleet-wide natural key: the inventory says nothing, and the caller collides with that key
   through the function and through the view, one bit per probe [G8-CC1 to G8-CC5]. This costs nothing
   in refusals, because the inventory refuses nothing, and it costs a reader of a quiet report the
   belief that there was no key to reach.
9. **The doctor's lines on a healthy host, and what a host can do about them.** A relation nobody
   declared, a reference into or out of one, and a reference whose parent is partitioned are each a
   line that a host may not be able to clear at all: the first is section 7's decision 1, and the
   third has no form of the shape this block asks for. Two of the permanent ones were removed by the
   closing round rather than argued away, a partitioned relation's primary key and the corpus's own
   deliberate detach under `unattributed` [G8-HH1, G8-HH2], and what is left is stated here so nobody
   reads a quiet report as an all-clear or a noisy one as a defect. On the corpus this design measures
   against, the first report of a stock install is four kinds over seven objects and not one of them
   names anything the host wrote: two are sol's own relation and sol's own cascade, frozen until
   section 7's decision 1 is answered; one is a satellite's deliberate nullability; and four are the
   provider ids and idempotency keys decision 18 calls deliberate.
10. **A reference that leaves the shared plane's schema is invisible in both directions.** The
   undeclared findings are bounded by the schema this read walks, so a satellite referencing a relation
   in the central schema or in `public` produces no line at all, and a host reading a clean report
   cannot tell "no such reference" from "the reference leaves the schema I look at".
11. **On a host that owns its own audit chain, the report is written by its subject.** Under
   `isolation.acknowledgeServingRoleOwnsAuditChain` the serving role owns `13-audit-worm.md`'s chain
   tables, so it holds the write privilege this block's inventory reads and both chain keys appear in
   it; the only repair a reader would infer from that line, widening `UNIQUE (chain_key, seq)`, is
   refused by WRM-09's boot check, which is the loop decision 18 was declined to avoid. And the same
   role can revoke its own write privilege in one statement to clear the line while remaining the owner
   and able to grant it back. Both halves are properties of that host class rather than of this
   derivation, and they are named here because that class is the one with the weakest audit posture
   this design admits.

*Fail posture.* Boot failure, before the first request, naming each constraint and the staged migration
that repairs it, on the two refusing findings only. Everything else is a doctor line and never a
refusal, because the states it names are ones a real host cannot always leave. Never at runtime: the
derivation reads the catalog and not a request. On a driver with no engine, `sqlite-memory`, there is
no catalog to read and ISO-05's `protection` record is where that is already said.

**Two things about that refusal are this pass's own closing round, and without them it is a deadlock.**
First, it is **not raised in a process that does not serve**. AdonisJS boots the application before it
constructs the migration runner, because `migration:run` declares `startApp: true` and the kernel runs
`app.boot()` for exactly that flag, both read in the framework this bundle targets. A boot-phase
refusal therefore fires inside the command that applies its own repair, and the host cannot boot and
cannot migrate: the only exits are a hand-written psql session this design never mentions, or rolling
sol back. So the refusal's subject is a serving process, which is the `console` environment ISO-15
already reads for its provisioning connection, and every `ace` command boots regardless of what the
derivation found. The doctor prints the findings there, so the operator sees them in the process that
can act on them. Second, it carries `isolation.acknowledgeUnkeyedTenantReferences`, attached to the
refusal and never to a warning, which is `00-foundation.md`'s discipline rule 7 and what every sibling
refusal in this bundle already has: ISO-09's default install has `acknowledgeNoBackofficeBackstop` and
ISO-16 has `isolation.acknowledgeUnadjudicatedEngineVersion`. A host that cannot repair today declares
that in writing and is listed by HLT-04, rather than choosing between an outage and a rollback. That
flag is a posture and not the per-constraint exception list this pass wrote and its panel withdrew: it
declares that this host's references are unkeyed, it admits no entries, and sol derives nothing from
it.

*Mutant.* Take a correct composite reference and write it back as `FOREIGN KEY (parent_id) REFERENCES
parent (id)`: the derivation names it [G6-P0 against the shipped fixture]. Transpose the two column
lists of a correct one, `(parent_id, tenant_id) REFERENCES parent (tenant_id, id)`, which is a name
test's blind spot: the engine resolves a child of A's onto a row of B's [G6-M5a, G6-M5b]
and the derivation names it [G6-M5d]. Add `ON DELETE SET NULL` to a correct composite key on a
`shared-default` relation: a tenant's own delete publishes its row [G6-M12a, G6-M12b] and the
derivation names it [G6-M12d]. Declare a relation that no longer exists: the first version of this
derivation took the whole read down with `42P01` [G6-M14a] and this one names it [G6-M14b]. Null
mutants, which must stay silent: a correct pair produces nothing [G6-P0]; a unique key written
`(email, tenant_id)` rather than `(tenant_id, email)` separates namespaces and is not a finding
[G6-M13a, G6-M13c]; and a chain table under WRM-10's `(chain_key, seq)` produces nothing while the
runtime role cannot write it [G6-S3].

*Guard.* The boot derivation is one half and it cannot be watched going red in CI, so the other half
is a scan in the check suite over the same query with the fourteen shapes of
`_evidence/decision-17-2026-09-18/engine/g6_mutants.mjs` as its planted cases, each asserting the
finding kind by name, plus the three null mutants above. One integration fixture boots a two-relation
application with a crossing reference and asserts the refusal names the constraint; one asserts that
the same fixture with the composite key boots. The doctor's lines are HLT-04's and carry its guard.

*Anchors.*
- `derivation` `packages/sol/src/isolation/tenant_keys.ts` must contain `deriveReferenceFindings`
- `exhaustive` `packages/sol/src/isolation/tenant_keys.ts` must contain `REFERENCE_FINDING_KINDS`
- `scan` `scripts/check-tenant-keys.mjs` must contain `reference-without-tenant`
- `spec` `packages/sol/tests/@integration/fault_injection/tenant_keys.spec.ts` must contain `reference-action-writes-tenant`

*Additive or breaking.* Breaking for a host holding a reference between two `not-null` per-tenant
relations that does not carry the tenant column, which is a boot failure naming the constraint, and
breaking for one whose composite reference carries `ON DELETE SET NULL` or `SET DEFAULT` over the
tenant column. Additive for every other host, and on the corpus this design measures against it is
additive for all of them: the old tree holds two foreign keys, one whose referencing column is the
tenant column itself and one on a relation with no tenant column at all, so this invariant refuses
nothing there today. That is a total read with an empty subject on the only corpus measured, and it is
written here rather than discovered later. **And the sentence above is a measurement of one driver, so
it says what driver.** The old tree is `schema-pg`, where a tenant's own relations live in a schema of
their own and carry no tenant column, so on that driver the shared plane is the whole subject and the
two references it holds are out of it. Under `rowscope-pg` every business relation is a per-tenant
relation on the tenant plane and every reference between two of them is in scope, which is a schema
rather than a pair, so the cost there is one index build per referenced parent and one staged
constraint per reference, over the host's own application. Both belong here, because a reader who
meets only the first prices this invariant at nothing, and the pass's own closing round first
overstated the second by assuming those relations are ISO-01 declarations, which they are not: they
reach the subject through the driver's plane and its configured column, which is why the mechanism
above reads two sources.

## 4. Fix order

ISO-01 before ISO-02, without exception. ISO-02's `forTenant` needs to know the tenant column, and it needs to
know which models are exempt. Landing ISO-02 first means guessing per model, eighteen times, in the same
commit that breaks 117 call sites.

ISO-03 with ISO-02 or after, never before. `acrossTenants` on a model whose statics are still public is a
second way to do what `query()` already does, which is a route nobody deletes.

The migration of the 117 sites is ordered by `04-crosswalk.md`'s rule, `packages/admin` first, and
`packages/billing` is the heaviest single package at seventeen of the twenty reachable sites. It goes
late, and it goes with a person reading each `find` to decide where its id came from, because that is
the question the type cannot answer and the only one that matters for whether any of them was a live
bug.

ISO-01 before ISO-05, for the reason `21-demand-coverage.md` gives: ISO-05's derivation reads the scope axis ISO-01
declares, so landing ISO-05 first means writing the protected set by hand and then deriving it again a
wave later, which is the axis declared twice that this cluster exists to prevent. ISO-09's
`PLANE_ROW_SCOPE` lands with ISO-05 rather than after it, because ISO-05 filters on that record's
`installedBy` and because the type that ties a driver's `protection` to it cannot be written half.
ISO-05 before ISO-06, because the choke needs a subject. A probe that runs on every boot over an empty set is
green for the wrong reason, and that is exactly the state the current probe is in, which is why ISO-06's
null mutant asserts a positive verdict rather than only asserting the red case.

ISO-09's setter, brand and GUC guard land with ISO-02 rather than after it, because the brand is what
`forTenant` requires on a row-scope plane and landing them apart means `forTenant` exists for a wave
with no way to say the precondition was established. ISO-09 before ISO-10, since the stub renders the GUC
from ISO-09's record. ISO-10 before any satellite generates a migration, because the exemption a satellite's
stubs inherit today is inherited at the moment they are written, and because ISO-10 reaches sol only:
the satellite half is a published scan a satellite has to run, which the manifest surface owns.

ISO-07 and ISO-08 are independent of the other five, but not of each other: ISO-09's `guard.rls_guc_name` reads
the policy qualifier that ISO-08's declaration adds to the projection, so ISO-08 lands before that guard is
armed or the guard reads a column the query does not return. ISO-11 is the only one of the seven that
does not have to land in this wave at all: it is a type on a callback with one consumer waiting, its
brand half is ISO-09's and lands with ISO-09 either way, and section 7 records the decision its intersection
half depends on. That is also why the demand it answers is routed partial rather than closed.

**Added by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1). ISO-12 after ISO-02 and with
ISO-09's default install, never before either: its choke filters on the tenant column ISO-01 declares
and binds to the client `08-scope.md`'s SCP-04 mints inside ISO-09's setter, so landing it earlier means
a choke with nothing to bind to. ISO-09's default install before wave 10, without exception, because a
satellite's first backoffice migration is written either against a backstop it can assume or against
one it must not, and the second assumption is permanent once written; `20-execution.md` section 4
carries it as the seventh ordering.

**Added 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). ISO-13 lands in
the same wave and the same change as ISO-09's default install, never after it: a default backstop with no
door returns zero rows to every sweep, and a host that meets that on its first boot declines the backstop
to get its sweep back, after which the default is the exception; `20-execution.md` section 4 carries it
as the ninth ordering. ISO-13 lands after `08-scope.md`'s SCP-05, whose wave-3 central-plane migration
creates the relations ISO-13's check functions read; ISO-13's own central-plane migration, which its
renderer emits, creates those functions in wave 4, with the two platform mints, their brands and SCP-04's
extension admitting them. ISO-14 lands with ISO-01's extension and before ISO-13's renderer, because the
renderer is a `Record` over its meanings. ISO-03's new signature lands with ISO-13, since the transaction
it takes is ISO-13's. ISO-15 lands in wave 4, in the same change as ISO-09's default install and ISO-13,
because every fact it reads voids an engine control that exists only from that wave, it reads through
ISO-06, ISO-07 and ISO-08, which land there, and its refusal names the decline flag that ships there.
What cannot wait for wave 4 is the provisioning connection: SCP-05's migration in wave 3 already runs on
it, so the ledger is born owned by the role ISO-15 later checks, and a host never has to reassign it.
`20-execution.md` section 4 carries the pair as the eleventh ordering, and section 7's decision 13
records the flag it reuses. Corrected the same day after the review's second panel, which found the first
placement, wave 3, reading machinery that lands a wave later. The fault-injection specs
`backstop_owner.spec.ts`, `platform_read_engine.spec.ts` and `nullable_tenant_column.spec.ts` land in
wave 4.

ISO-17 lands in wave 4 beside ISO-13 and ISO-15, and its ordering against the satellites is the one that
matters: its derivation must run before any satellite's first per-tenant migration on a host, because a
reference written without the tenant column is cheap to write and expensive to repair, and the repair is
a data question rather than a schema one. It reads ISO-01's declarations rather than ISO-05's filtered
set, so it does not wait for the backstop migration and is not declined with it. Its own restriction
means it lands with nothing to refuse on a host whose per-tenant relations are all `unattributed` or
`shared-default`, which is stated in its verdict rather than discovered.

## 5. Acceptance

- Red first: a spec that reads a `BillingCustomer` row belonging to tenant B while tenant A's scope
  is active, using `find()`. It passes today. ISO-02 turns it into a compile error, at which point it
  becomes a compile-failure spec in the style the plugin surface already uses.
- `backoffice-reach.mjs`, promoted into `npm run check`, reports zero sites outside the guard's
  subject, because there is no longer a subject to be outside of: every access is `forTenant` or
  `acrossTenants`, **beside the number of backoffice models it discovered**, and the line is not met
  when that number is zero. **Added 2026-09-20 by wave 1** (`WAVE-1-2026-09-20-root-and-skeleton.md`):
  a zero with no corpus size beside it is indistinguishable from a scan that walked nothing, and the
  scan walked nothing in this repository from its first commit until that wave. The scanner now
  refuses rather than printing that zero, which is the mechanism this line reads.
- Every backoffice model in every package declares a scope, and every model declares a plane (added
  by the audit of 2026-09-14, finding 4). Asserted by the discovery scan, which already walks every
  package.
- `acrossTenants` appears in the ledger exactly as many times as it appears in source.
- In the fault-injection tier, with `rowscope-pg` active, an `acrossTenants` sweep still respects RLS,
  so the two controls compose rather than one silently overriding the other.
- Red first for ISO-03's marker, in the fault-injection tier: inside tenant A's open scope with a row
  of tenant B present, `Model.acrossTenants(reason)` on a per-tenant backoffice model returns both
  tenants' rows; remove `ACROSS_TENANTS_MARKER` from the builder it returns and the same spec goes red,
  because ISO-12's hook then filters the declared sweep to A while the build stays green (added
  2026-09-15, `across_tenants_sweep.spec.ts`).
- Red first for the second half: a `schema-pg` fixture with a declared protected relation on the
  backoffice plane whose policy has been dropped boots successfully. It passes today, because the
  probe's caller is gated on the driver. ISO-06 turns it into a boot failure.
- Green case for the same fixture with the policy in place: the boot succeeds and the probe's verdict
  for that relation is asserted `protected`, so a probe that answers not-found for everything fails
  here rather than passing as a boot failure that looks like the red case.
- The same two cases under `rowscope-pg` for a relation on the **tenant** plane, which is the pair
  that proves the backstop is derived from the driver's declaration rather than from the plane: the
  derived set for that fixture is non-empty, and it is empty for the same models under `schema-pg`.
- The derived protected set for a three-model fixture equals the set the CI scan derives from source
  and equals a hand-written list of exactly those three relations, so a derivation that returns
  nothing cannot report clean, and `guard.rls_protected_set` emits the per-plane count on both boots.
- A plane whose backstop the active driver declares and whose `installedBy` migration the ledger says
  is applied, deriving zero relations, fails the boot naming the plane. That is
  `assertRowScopeTablesDeclared`'s subject after ISO-05, and without it the function is a published name
  with nothing left to refuse.
  **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): that bullet is now the
  tenant plane under `rowscope-pg`. On the backoffice plane under the default install the same fixture
  is every host's first boot, and the acceptance is the opposite shape: it boots, the
  `guard.rls_protected_set` count for the plane is zero, and the doctor's line reads the plane as armed
  with no per-tenant relation declared.
- A driver fixture declaring `row-scope` for a plane and `catalog: 'none'` fails the boot naming both
  halves, and a `sqlite-memory` boot, whose planes are all `none`, derives an empty set and passes
  with no acknowledgement flag anywhere in the path.
- `probeRlsCatalog` answers a verdict for every relation it was asked about, including one that does
  not exist, and the integration tier proves the partitioned case by its positive half: a partitioned
  parent under `FORCE ROW LEVEL SECURITY` is `protected`, and that assertion goes red the moment
  `relkind = 'r'` is restored.
- Against a real PostgreSQL, a relation carrying a policy named `conto_sweep_read` created
  `FOR SELECT TO` a sweep role and a policy created for everybody yields `policyRoles` naming the
  sweep role for the first and the public form for the second, with `policyCount` two for both; and a
  relation whose only policy is restricted to a role the connection does not hold reads
  `unprotected`.
- A row written inside `withBackofficeRls` is readable inside it and invisible outside it, against a
  real PostgreSQL with the shared-plane policy active. A no-op setter body turns this red while the
  build stays green. Renaming the GUC in the declaration against an already-applied policy fails the
  boot through `guard.rls_guc_name` rather than returning zero rows.
- `check-no-hardcoded-backoffice.mjs` runs with a derived subject, its `--self-test` finds a planted
  literal under `src/` and one under `stubs/` and does **not** count one planted in a compiled twin
  under `outDir`, and no stub in sol contains a schema or GUC literal.
- `/isolation`'s golden carries the four published names with their `@publishedFor` tags,
  `check-abi-demand.mjs` is green over them, and `check-rls-probe-choke.mjs` reports exactly one
  unconditional call of the boot assertion, goes red when that call is wrapped in a condition, and
  goes red when its argument is anything but the identifier the derivation bound.
- Sol's configure step, run for a fresh `schema-pg` host with no `--with` argument, resolves a plan
  that contains the backoffice plane's `installedBy` migration, and the same for `database-pg` and for
  `rowscope-pg`, whose plan carries the tenant plane's migration beside it; a `sqlite-memory` host's
  plan contains no row-scope migration at all.
- A `schema-pg` fixture whose applied-migration ledger lacks that migration and whose configuration
  lacks `acknowledgeNoBackofficeBackstop` refuses to boot naming the migration id and the flag; with
  the flag set it boots and the doctor's report carries the flag; with the migration applied and no
  flag it boots and the report carries no flag line.
- In the fault-injection tier, against a real PostgreSQL with the default backstop installed and
  tenant B's row present, a raw `db.from` read of a per-tenant backoffice table inside tenant A's scope
  returns zero of B's rows, and the same read through `backoffice.table(trx, name)` inside the same
  `scope.transaction` returns A's.
- In the same tier, a `preload` from a platform-scoped parent onto a per-tenant child inside tenant
  A's scope returns only A's rows, and removing the relation hook turns that spec red while the build
  stays green.
- `check-no-hardcoded-backoffice.mjs --self-test` finds a planted `qualifyBackofficeTable(` and a
  planted `.withSchema(` outside the two declared files, and does not count either inside them.
- `backoffice.table(trx, name)` refuses a name ISO-05's derived set does not carry before any statement
  reaches the engine, and a call that hands it a bare scope or a `db.transaction()` client is a
  compile-failure spec in the style the plugin surface already uses, since neither is a
  `ScopedTransaction`.
- **Corrected 2026-09-16** by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`): the
  marker bullet above that reads both tenants' rows inside tenant A's open scope cannot hold on a host
  with the default backstop, whose policy answers only A's claim there; it holds as ISO-03's extension
  restates it, with the sweep inside a platform read transaction whose brand is the signal the retired
  marker was meant to carry, and the "respects RLS" bullet above means exactly ISO-13's policy. The
  bullet before this one looks the name up in ISO-01's registry of shared-plane declarations, not in
  ISO-05's derived set, per ISO-12's correction of the same day.
- Red first for ISO-13, which holds against the old stub today (`_evidence/review-2026-09-16/engine/`,
  section O): with the backoffice policy installed, a read with the claim unset and a read with the
  claim reset to `''` both return zero rows, no spelling available to the runtime role reads two
  tenants, and the stub's loop fails with `42703` on a relation that has no tenant column.
- After ISO-13, in the fault-injection tier, with the renderer's output installed, under a runtime role
  and an owner the spec proves are neither superuser nor `BYPASSRLS`: a live, granted session in the
  read mint reads every tenant; the mint refuses a write with `25006` and a change of mode or isolation
  with `25001`; a claimed session in a read-write transaction updates and deletes nothing and is refused
  an insert for a tenant; an expired, closed, ungranted, unknown or malformed claim, a claim carrying
  another transaction's stamp, a claim set for the session or at connection start, a claim in a
  repeatable-read transaction, a session id and the stored hash each raise `42501` with their own
  message; a session that expires mid-transaction, or is closed from another connection, is refused at
  the next statement; a relation declared `denied` raises for a claimed session and serves its tenant;
  the runtime role holds no privilege on the ledger and the owner cannot update, delete or truncate it;
  closing takes the secret and a ten-hour horizon is capped; the wrapped check runs once per statement;
  a temporary table named like the ledger and an operator the runtime role defines both forge nothing;
  a partitioned relation serves through its parent and refuses its leaves; and a view the owner owns
  reads nothing without a claim. Each of the eight planted mutants turns its assertion red, and the
  leaf's single-layer control stays refused.
- After ISO-14, in the same tier: the `unattributed` assertions of the review's section U, the
  `shared-default` assertions of its section D, including the refused null insert and null update, a
  boot refusal for `not-null` declared over a nullable column, and each of the five policy mutants red.
- After ISO-15, in the same tier from wave 4: the owner read answers no fact on the fixture as required,
  on each serving connection; a runtime role granted the owner role, one that can become a bypassing role,
  one holding the predefined data roles, one with `REPLICATION`, a superuser connection and a
  superuser-owned view each refuse the boot naming the fact and the object; the shared plane's flag lets
  each of them through with a doctor line naming the fact; and under `rowscope-pg` a `BYPASSRLS` runtime
  role is refused whatever flags are set.
- `check-rls-scope-choke.mjs --self-test` plants, and goes red on each: the claim's name in a
  `set_config(` outside the mints' module, in a `SET LOCAL`, in a `RESET`, in a connection `options`
  string and in an `ALTER ROLE ... SET`; an exported binding holding the name; a third set site inside
  the module; a `set_config(` whose third argument is `false` or a bound parameter; a bare-call platform
  policy; a wrapped policy whose argument reads the row; a `FOR ALL` platform policy; and a plane
  function with an unqualified relation, an unqualified operator, no pinned search path, or no
  `SECURITY DEFINER` where the renderer declares one.
- After ISO-17, in the same tier from wave 4: a fixture holding a reference between two `not-null`
  per-tenant relations that names the parent by id alone refuses the boot naming the constraint; the
  same fixture with the composite key boots; a composite key carrying `ON DELETE SET NULL` over the
  tenant column refuses the boot, and the same key with the engine's column list boots; a nullable
  tenant column, a partitioned parent, an unvalidated constraint, an invalid unique index, a relation
  nobody declared and a reference from one each produce a doctor line and no refusal.
  `check-tenant-keys.mjs --self-test` plants the fourteen shapes of
  `_evidence/decision-17-2026-09-18/engine/g6_mutants.mjs` and asserts each finding kind by name, with
  the three null mutants green: a correct pair, a unique key written `(email, tenant_id)`, and a chain
  table under `13-audit-worm.md`'s WRM-10 shape while the runtime role cannot write it.

## 6. The honesty bound

- **117, 45, 28 and 20 are observed.** The classification of the 20 as reachable rests on the model
  having a tenant column, which is read from `declare tenantId` or a `columnName` mapping. A model
  declaring its column another way is miscounted.
- **No claim is made that any of the twenty is a live cross-tenant read.** Establishing that means
  tracing the provenance of each id, which was not done. Three of the seventeen billing sites take
  their id from provider webhook input and are the ones to read first.
- **ISO-02's mechanism is a design, not a verified construct.** Narrowing an inherited static to `never`
  on a subclass is standard TypeScript, and whether it survives Lucid's decorator-heavy model
  machinery under `experimentalDecorators` was **not compiled**. This is the one invariant in this
  document most likely to need a different mechanism, and `19-verification.md` makes compiling a
  scratch model against sol's exact `compilerOptions` the first thing that happens in this wave.
  **Corrected by the step 0c probe of 2026-09-15** (`AUDIT-2026-09-14.md`, roadmap step 0c): it was
  compiled, against the installed `@adonisjs/lucid` 22.4.2 under TypeScript 5.9.3 and sol's flags, and
  it survives, with `@column` decorators, with `compose(CustomerSchema, TenantPlane)`, and against the
  real `BaseModel`; what the compile also showed is that the mechanism needs the `declare` modifier to
  be a mechanism at all, that its reach is type-level, and that the per-name list is closed by a spec
  and not by the type, all of which ISO-02's block now says. The scratch compile `19-verification.md`
  asks for is done; the wave re-runs it as the emit fixture rather than as a question.
- The per-tenant plane is described as strong on the basis of reading it. Nothing here re-tested the
  driver seals or `ConnectionLru`.
- **Six demands were routed into this document after it was first written**, rows 18, 53, 54, 55, 56
  and 57 of `design/core-readiness/DEMANDS.md`. Five are now routed closed and row 57 partial, in
  `demand-coverage.map.json`, with `absentCeiling` lowered by six in the same change. Before ISO-05
  through ISO-11 this document covered none of them and did not say so, which is the failure
  `21-demand-coverage.md` exists to make visible one level up.
- **Nothing in section 2b or in ISO-05 through ISO-11 was read from source**, and the provenance is two
  sources rather than one. The file lives in the package sol replaces and not in this repository, so
  every line number, every quoted literal, and the claim that `isolation_wiring.ts` is the only
  importer, come from the demand ledger's anchors. The catalog columns the probe already reads and its
  empty-list fail-closed posture come from `21-demand-coverage.md` section 2b, which is itself a
  reading. That the current table list comes from configuration is an inference from the two gating
  conditions, in those words, and the field's name was not established.
- **The driver vocabulary was established from four documents and is still short one member.**
  `schema-pg`, `database-pg` and `rowscope-pg` come from
  `design/conto-rebuild-handoff/context-packs/db.md:124` and
  `design/conto-universal-monetization/19-exactness-at-the-boundaries.md:481-482`, with `schema-pg`
  named as the default at `isolation_wiring.ts:55`; `sqlite-memory` comes from
  `design/conto-universal-monetization/03-ledger-and-data.md:80`, and the same document's line 77
  says "all five isolation drivers". The fifth value was not established and `ISOLATION_DRIVERS` is
  declared with four. The spelling of the sqlite member is also uncertain: the module is
  `sqlite_memory_driver.ts` and the only config-shaped citation reads `sqlite-memory`. Both are
  cheap to settle against `isolation_wiring.ts` and neither was settled here. Section 1 of this
  document and `00-foundation.md`'s baseline table both listed `pooled_pg` as an implementation
  alongside the other two, which `FINDINGS.md` F108 records as an abstract base; Edit 2 corrects this
  document and `00-foundation.md`'s row is left to its owner.
- **The PostgreSQL claims behind ISO-07 and ISO-08 are readings too.** That `ENABLE` and `FORCE ROW LEVEL
  SECURITY` apply to a partitioned parent, that `polroles` distinguishes a role-restricted policy from
  a public one, and that `pg_has_role(current_user, oid, 'USAGE')` is the right question to ask about
  the connection's roles, come from the demand ledger and from the shape of the catalog, not from a
  session against a database. All three are checkable in an afternoon and none was checked.
- **Two type-level constructs in this cluster were not compiled.** The conditional mapped type in ISO-09
  that makes a driver's `row-scope` member assignable only for a plane with a GUC entry, and ISO-08's
  mapped type over `keyof typeof RLS_CATALOG_COLUMNS` with a per-entry type witness, are both standard
  TypeScript and neither was put through sol's exact `compilerOptions`. `19-verification.md` compiles
  a scratch model in this wave and these belong in the same scratch file.
- **ISO-05's two-subject comparison is a property of sol's own build, not of a host's boot.** The CI scan
  walks sol's sources and its in-repo satellites; a published-library host runs neither it nor sol's
  check suite, so at that host's boot the derivation runs alone and sees only the models the
  application imported. The one control a host does get is the empty-set boot failure and the
  `guard.rls_protected_set` emission, which turn a derivation that silently returns nothing into a
  loud one. Completeness for a host's own models is not closed by anything here. **Corrected
  2026-09-17** (`HARDENING-2026-09-17-review-debt.md`): between the audit of 2026-09-14 and that date
  this sentence credited a control the audit had re-scoped away for the backoffice plane, so for two
  commits the one control it named did not exist on the plane it matters most on. The re-scoping is now
  withdrawn in ISO-05 and the sentence is true again as written. It stays weak for the reason that has
  not changed: the empty set is loud, and a host's own model that the boot never imported leaves the
  set non-empty and the relation unprotected, which is the state nothing here sees.
- **ISO-09 makes the pair exist and makes the read path go through it; it cannot make a host apply the
  migration.** `postPublishRls` fires only for `selectedCore.includes('rls')` at `configure.ts:612`, a
  configure-kit rule on the manifest surface, which `10-platform.md` owns and has no section for, and
  which `21-demand-coverage.md` section 2b names as the bundle's largest open cluster at eight
  demands. A host that never applies the backoffice bundle has no policy for the GUC to feed; its
  derived set for that plane is empty, which the boot allows because the `installedBy` migration is
  not applied, and the doctor reports the plane as declared and not installed. Nothing here changes
  the underlying gap.
  **Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 1): the gap moves rather
  than closes. Sol's configure step now publishes the migration by default and the boot refuses a host
  that neither applied it nor set `acknowledgeNoBackofficeBackstop`, so a host cannot be in the weaker
  posture silently; it can still be in it, in writing, and on that host the shared plane's boundary
  beside the statics is ISO-12's choke and scan alone, which is what the doctor's flag line says.
- **ISO-09's setter body is guarded by a spec, not by a type.** The record forces the pair and the brand
  forces the provenance; a setter that mints the brand without issuing the statement compiles, and only
  the integration spec against a real PostgreSQL sees it.
- **Two brands in this cluster are fabricable by a cast**, `RowScopeBound<Plane>` and
  `RlsBoundTransaction`, and one scan covers both. A cast is a CI failure and not a compile error, so
  the honest claim for both is "no spelling that survives CI" rather than "no spelling".
- **ISO-08's role comparison discriminates only where a role-restricted policy exists.** Sol ships none,
  so on a sol-only host the reader is total and its verdict never turns on the field. The state it
  reads is reached by a satellite's migration, and Conto's invariant 91 names the two policies.
- **ISO-06 cannot stop a satellite writing its own probe.** It removes the reason and it constrains sol's
  own path. Whether Conto calls the published probe is Conto's edit, in Conto's bundle.
- **ISO-10 reaches sol's own package and no further.** Its subject is sol's `tsconfig.json` and sol's
  `package.json`, so a satellite's stub is outside it. The satellite half is the published scan run
  over a satellite's own manifest as a condition of the ABI, which the manifest surface owns and this
  document does not.
- **ISO-10's derived subject needs a `package.json` that does not exist yet.** The `exports` map is
  `03-abi.md`'s subject and `dependencies` is `12-contracts.md`'s, but the `files` array and `outDir`,
  which are two thirds of ISO-10's subject arithmetic, have no owning invariant anywhere in this bundle.
  Until they do, ISO-10's scan covers what `tsconfig.json` compiles plus whatever `files` happens to
  list, minus whatever `outDir` happens to say.
- **ISO-11 is weak on purpose and says so in its own field.** It also rests on a decision this document
  cannot take, in section 7 item 6, and the demand behind it, row 57, is the one the ledger marks
  unanchored: its own lens states plainly that neither satellite document asks for it. That is why it
  is routed partial and not closed.
- **The default install rests on a reading of the design, not of code.** That sol owns no per-tenant
  backoffice relation of its own, which is why ISO-05's empty-set boot failure had to be re-scoped, is
  **Observed** only as a grep for `backoffice` over `02-boundary.md`, `13-audit-worm.md`,
  `14-metering.md` and `17-background.md` returning nothing that names one; the nearest candidate is
  `13-audit-worm.md`'s `worm_ledger`, which the old core's writer qualified through
  `qualifyBackofficeTable` and whose plane `08-scope.md`'s SCP-04 records as that document's to
  decide. If a later document gives sol such a relation, the fresh-host derived set stops being empty
  and the re-scoping becomes unnecessary rather than wrong.
  **Corrected 2026-09-16** by the cross-tenant review: the grep read the design and not the tree. The
  old tree creates `tenant_audit_logs` and `worm_ledger` in the `backoffice` schema, and
  `13-audit-worm.md`'s section 8 decision 11 now places both on the shared plane as sol's own per-tenant
  relations, so the case this bullet anticipated is the case that holds.
- **ISO-12's relation half is read from Lucid's build, not run.** The hook runners at
  `orm/query_builder/index.js:361`, `:625` and `:655-656`, the class relationship at
  `orm/relations/base/query_builder.js:13`, the `exec()` at `:145-160` and the `client.knexQuery()`
  construction at `orm/relations/has_many/query_client.js:29`, `:37` and `:46` were read in the old
  tree's installed `@adonisjs/lucid` 22.4.2. That the relationship builder's `model` is the related
  class was not read, and no hook was registered and observed firing on a `preload`.
  `19-verification.md` compiles a scratch model in this wave and this belongs in the same scratch.
  **Corrected 2026-09-15**, by the panel over the audit's step 0b: the first gap was then read,
  `super(builder, relation.relatedModel(), client, dbCallback)` at
  `orm/relations/base/query_builder.js:35`, so the builder's model is the related class; what remains
  unrun is the hook firing on a `preload`, and the scratch compile is still where that is settled.
- **Two more type-level constructs were not compiled.** ISO-09's `declinable` member on
  `PlaneRowScope` and the `AcknowledgementFlag` extraction of the config type's `acknowledge` keys are
  standard TypeScript and neither was put through sol's exact `compilerOptions`.
- **ISO-12's scan sees two spellings and the engine sees the rest.** A concatenated name,
  `` `${getConfig().backofficeSchemaName}.tenant_plans` `` at `services/quota/plan_storage.ts:49` in the
  old tree, **Observed**, matches neither `qualifyBackofficeTable(` nor `.withSchema(` nor the schema
  literal, and on a host that declined the backstop it is an unfiltered read nothing here catches.
- **The old tree's 144 raw-spelling lines are the audit's count, not this document's.** They were not
  recounted here; what was re-observed is the seven production files calling `qualifyBackofficeTable(`,
  the five `.withSchema(` lines, the two `.preload(` sites and the AI ledger's raw path named in ISO-12.
- **ISO-13, ISO-14 and ISO-15 are observed at the engine and read everywhere else.** Added 2026-09-16
  by the cross-tenant review, and rewritten the same day after its panel. The policies, the functions,
  the session ledger, the partitions and the owner read were run as SQL written for the review against
  PostgreSQL 17.3 only, 107 assertions from an empty database, twice, with identical output apart from
  timings; the brands and the registration constraint were compiled as stand-ins under sol's flags.
  The migration renderer, the two mints, the boot comparisons, the four new scan subjects, the relation
  hooks' treatment of a platform read transaction and the registration refusal of an undecided
  through-parent relation are readings, and the cost of a platform policy on a partitioned relation
  under a real plan was not measured.
- **The measurement of where the check runs is one run on one machine.** Twenty thousand rows, one
  sequential scan, a wrapped check called twice, and a bare call and a wrap whose argument reads the row
  each called 20,004 times. It settles the shape and says nothing about a plan with joins or an index
  scan, where the planner may place the check differently. The times it printed moved from one run to
  the next, which is why only the call counts are asserted.
- **Both search-path attacks were planted, each against the construct that stops it.** A temporary table
  shadowing the ledger forges a session when names are unqualified under a path that places the
  temporary schema after `pg_catalog`, and forges nothing when they are qualified; an operator the
  runtime role defines for `text[]` in a schema it owns, with that schema on its search path, answers the
  grant check of a function with no `SET` clause, and not of one with the path pinned. The first run of
  the review planted only the first and credited the pinned path with stopping it, which the panel
  showed was the qualification's work.
- **A platform claim is still a setting, and the mint still runs as the runtime role.** Since the panel,
  a claim cannot be copied from anything the database stores, cannot be carried out of the transaction
  that set it, and cannot close another principal's session. What stays true is that any code holding
  the runtime role can call the open function with the principal and grants it chooses and read what
  those grants admit; the engine then holds a ledger row naming what that code chose, which is the
  attribution record and not a defence, and nothing in this bundle makes the open function refuse its
  own caller.
- **The engine's key checks read no policy, and ISO-17 takes one half of that.** What it takes is a
  reference between two `not-null` per-tenant relations, and it takes it on a corpus where that has no
  instance: the old tree holds two foreign keys and neither is in the subject, so on the only tree this
  design measures against the invariant refuses nothing today. What it does not take is uniqueness, for
  three measured reasons section 7's decision 18 carries, and the effect is that a per-tenant relation
  may hold a fleet-wide natural key with nothing in this bundle refusing it. Beside both, three channels
  stay open and no key shape reaches any of them: `pg_class.reltuples`, the fleet-wide sequence behind a
  surrogate key, and the surrogate key itself, over which `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE`
  reads another tenant's VALUES rather than their existence (**observed**,
  `_evidence/decision-17-2026-09-18/engine/g7_panel_findings.txt`, G7-Y4). The last of those is the one
  a reader should carry away, because it is the residue that decides whether the rest matters: where a
  per-tenant relation's surrogate key is guessable, the oracle this document narrows elsewhere is open
  by arithmetic, and all the doctor does is say so.

## 7. Open decisions owned by the user

1. **Is there a third scope axis for a table scoped through a parent?** `TenantWebhookDelivery` is
   per-tenant through its webhook and holds no column. Recommended: yes, `scope: 'via-parent'` with
   the parent model named, so `forTenant` can join rather than filter. The alternative, adding a
   `tenant_id` column to the deliveries table, is a migration on a table that can be large and buys
   denormalised correctness. This affects one table today and the answer sets the pattern.
   **Sharpened 2026-09-18 by the referential-integrity pass** (`DECISION-2026-09-18-referential-integrity.md`),
   which found that this open decision is what blocks the only measured instance of ISO-17's defect.
   `tenant_webhook_deliveries` carries `webhook_id uuid REFERENCES backoffice.tenant_webhooks (id) ON
   DELETE CASCADE` in sol's own stub, so on every host that ran it a tenant writes a delivery row
   referencing another tenant's webhook, reads every delivery row in the fleet because a relation with
   no tenant column carries no policy, and the owner's delete destroys the writer's row. ISO-17 cannot
   reach it, because the relation declares no tenant column and is in nobody's per-tenant set: its
   derivation reports the relation and the reference as undeclared and refuses neither. So this
   decision is no longer only about a scope axis and a join; it is the repair for a live crossing, and
   the pass that answers it owns that migration.
2. **Does `Tenant` itself live on this plane?** It is the host's model, it has no tenant column, and
   it is `platform` by any reading. Recommended: sol declares the expectation in
   `TenantRepositoryContract` rather than in a base class, since sol never imports the host's model.
3. **How hard is the ratchet in ISO-03?** Recommended: the ledger requires a pull-request reference per
   entry, not just a reason string. A reason is written once by the author; a reference is checkable
   later by someone else.
4. **Does `PROBED_RELKINDS` default to `['r']` or to `['r', 'p']`?** Recommended: `['r', 'p']`.
   Defaulting to `['r']` keeps the demand's additive framing and keeps the blind spot, which means
   the first partitioned money table anybody creates is unprotected and passing. `['r', 'p']` is
   breaking in the honest sense: it fails a boot that is green today, and it fails it because the
   system is wrong rather than because the check changed its mind. The host override exists for the
   case where somebody has a reason.
5. **Do the published names keep the `rowScope` prefix?** After ISO-05 the probe's trigger is a
   declaration rather than a driver, so `assertRowScopeRlsPresent` and `assertRowScopeTablesDeclared`
   name a driver that no longer decides anything, and the second one has a different subject than it
   had: not "the configured list is non-empty" but "a plane whose backstop is installed derives at
   least one relation". Recommended: keep the names for now, because both waiting bundles reference
   them by name and `04-crosswalk.md` is the machinery for renaming them once, later, with the dated
   deprecation XWK-02 requires. A rename in this wave costs two bundles a re-point for a word.
6. **Does `TransactionClientContract` enter `03-abi.md`'s ABI-03 allowlist, and would that be growth?**
   ABI-03's mechanism says the allowlist covers "AdonisJS and Lucid types sol deliberately re-exposes",
   which reads as though a Lucid entry is the array's declared content; ABI-03's next sentence says the
   array only shrinks, and `12-contracts.md` says it starts at the current five leaks and empties
   them, and those five are `opossum`, `bentocache`, `@opentelemetry/api`, `bullmq` and `luxon`,
   which are third-party runtime libraries and not framework types. Whether ISO-11's entry is the first
   growth of the array or an instance of what the array was declared to hold therefore depends on
   which of ABI-03's two sentences governs, and this pass did not resolve it: if the allowlist already
   carries a Lucid entry for the three base classes, whose types reach the published surface today,
   nothing grows and the question is smaller than it looks. Recommended: yes, as a named entry with
   the reason written beside it, and settle the reading against `03-abi.md` in the same change rather
   than adding an entry under an argument the source contradicts. The alternative is that sol keeps a
   structural runner type and Conto keeps its cast, which is the state the demand exists to end. This
   is the user's call because it is a choice between an unanchored demand, which row 57's own lens
   says neither document asks for, and a growth two documents may or may not have promised never to
   allow. Until it is answered, demand 57 stays routed partial.
   **Decided 2026-11-01 by the user**, taking the recommendation
   (`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`), and the measurement made the question
   smaller than this item feared, exactly where it suspected: the nineteen committed goldens already
   carry twenty distinct (module, type) pairs from outside sol's module graph, Lucid's
   `QueryClientContract` naming a type in ten of them, so the published surface has re-exposed
   framework types since the carry with no array and no scan to hold them against. ABI-03 now
   partitions the allowlist, third-party runtime libraries in the class that only shrinks and
   framework types sol's own mechanism hands a consumer in a class that may grow, and a class-two
   entry must name the invariant whose mechanism does the handing, so convenience buys nothing. The
   entry is `TransactionClientContract`, named by this document's ISO-11 and by `08-scope.md`'s
   SCP-04. What the answer does NOT buy is a run that reads any of it: ABI-03 has no scan, the name
   `check-abi-foreign-types.mjs` is written in that block because section G of
   `WAVE-2-2026-10-31-the-carry.md` measured that it had none, and the array lands with the scan
   rather than now, because an array with no reader is the R4 shape this bundle exists to refuse.
7. **What does the backoffice plane's default migration do on a host with no per-tenant relation?**
   Added 2026-09-15, on the audit of 2026-09-14's finding 1. Under ISO-09's default install the migration runs on
   every PostgreSQL host before any satellite has created a table, and the design needs only its
   applied-ledger row, since that row is what the boot's refusal and ISO-05's filter read; per-relation
   `ENABLE`, `FORCE ROW LEVEL SECURITY` and the policy travel with each relation's own migration. The
   old stub instead loops over a hand-written `TABLES` array the host is told to edit at
   `enable_rls_backoffice_isolation.stub:31-42`, skipping tables it does not find, which is the axis
   declared twice. Recommended: the plane migration creates one SQL function per plane that reads the
   plane's GUC, so the GUC name lives in one database object and every satellite's policy calls the
   function rather than repeating `current_setting`; ISO-09's `guard.rls_guc_name` then reads that
   function's body instead of each policy's qualifier. The alternative is a migration whose only effect
   is its ledger row, which is honest and thin and leaves the GUC name repeated in every policy.
   **Decided 2026-09-16 in its platform half** by the cross-tenant review
   (`REVIEW-2026-09-16-cross-tenant.md`), under the user's instruction to confirm and apply the report
   it validated: the platform claim's name lives in the body of one function, created by ISO-13's
   central-plane migration rather than by this plane's, every platform policy calls a function and
   never reads the setting, and `guard.rls_guc_name` reads that function's body, its definer flag and its
   pinned path (ISO-09's extension). The tenant half, the backoffice GUC moved into a function, stays
   open as written, and the policy ISO-14 renders still names that GUC in its qualifier.
8. **Does sol's configure step eject and patch Lucid's `make/model/main.stub` so `make:model` writes
   `extends compose(XSchema, <Plane>)`?** Added on the audit of 2026-09-14, finding 4, and the
   roadmap's step 0c of 2026-09-15. Lucid 22.4.2's `make:model` scaffolds `extends {{ modelSchemaName }}`
   from the framework's own stub (`stubs/make/model/main.stub:11`), `@adonisjs/core` 7.5.0's `eject`
   command copies such a stub into the application for customisation (`commands/eject.js:21` and
   `:25`), and the schema generator's configuration names no base class, since
   `orm/schema_generator/builder.js:184` hardcodes `extends BaseModel`, so the patch is a codemod on a
   template the application then owns and not a Lucid configuration. Recommended: yes, with the plane
   chosen by a prompt or a flag, because the scaffold is where the omission is easiest to write and the
   eject path is the framework's own override mechanism. The alternative is to leave the stub alone and
   let ISO-01's registration choke and discovery scan catch the omission one step later, at registration
   rather than at scaffold time, which is honest and puts the first error where the author has stopped
   looking.
9. **Who closes the raw `db.connection(name)` route?** Added 2026-09-15, by the panel over the audit's
   step 0b, because `08-scope.md`'s SCP-01 said ISO-12 would and ISO-12 does not: its choke and its
   scan reach a shared-plane relation touched without a model, through `qualifyBackofficeTable(` and
   `.withSchema(`, and a tenant connection obtained by name is neither. The audit counted 60 such
   lines in the old tree (`AUDIT-2026-09-14.md`, finding 1), and today a job holding one keeps writing
   past SCP-01's horizon with nothing to refuse it. Recommended: SCP-04's `check-no-raw-transaction.mjs`
   gains `db.connection(` as a second subject on tenant-plane and backoffice-plane files, with the
   same declared central-plane ledger, in wave 3 beside SCP-04, so the route is a scan hit where it is
   not a choke. The alternative is a `scope.connection()` choke of the same shape as
   `scope.transaction(fn)`, which is stronger and is a second brand the adapter would have to compare,
   so it waits for the first measured need rather than being designed against none.
   **Decided 2026-11-01 by the user**, taking the recommendation
   (`DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`), with the price measured first and
   accepted: `.connection(` has thirty-five call sites in sol's 312 production modules, judged by the
   TypeScript token stream, of which ten are the driver seam and the two adapters that implement the
   choke and ten more are the doctor's checks on the central connection, so the ledger admitting them
   is nearly all declaration and a red run means less than SCP-04's first subject does. What the
   decision buys is the one thing nobody could answer before, that a NEW raw site is red rather than
   invisible, and the user chose that over leaving the route unwatched until wave 4. Two
   consequences are recorded rather than implied. A declared site still outlives SCP-01's horizon,
   because a ledger row is not a choke and this decision does not pretend to be one. And the scan's
   file set is every production module rather than ISO-10's derived one until ISO-10 lands, so the
   plane in a ledger row is a word somebody wrote, which is the weakness wave 4 repairs by deriving
   it.

Items 10 to 13 were added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`),
each decided that day by the orchestrator under the user's instruction to confirm and apply the
validated report, taking the recommendation below; each is reversible, and the alternative is kept
visible beside it.

10. **Does sol model a hierarchy of tenants, an agency over its clients or a group of tenants?**
    Decided: no, and the decision is written so it is not rediscovered. A row belongs to exactly one
    tenant, and a sub-tenant is a tenant. An agency is a customer, not the platform, so an agency user
    reading its clients' data is delegation between tenants, which is a different trust model from an
    operator's, and routing it through `08-scope.md`'s platform session would turn the session into the
    superuser the validated report itself warns against. A grouping relation, which tenants belong to
    which agency, is a platform-scoped relation its owner declares under ISO-01's rule. The alternative
    kept visible is the report's option B, a root tenant column with a sub-scope column, which needs a
    new axis on every per-tenant declaration, a second claim in every policy and a delegation grant
    model; the decision reopens on the first measured consumer that needs a tenant principal, not an
    operator, to read another tenant's rows.
11. **Where do analytics aggregates live, and is there a fourth plane for them?** Decided: on the shared
    plane, as per-tenant relations of the satellite that computes them, each declaring its
    `tenantNull` and its `platformRead` grant, with no fourth plane and no second shared schema. The
    satellite exists: the old tree's `@adonisjs-lasagna/reporting` calls itself "Cross-tenant analytics
    & reporting", reads `tenant_metrics` (`reporting_service.ts:47`) and, when a host enables it, a
    monthly rollup, and is one of the nine satellites that declare a `lasagnaSatellite` block
    (`_evidence/MEASUREMENTS.md:190`). An aggregate that carries no tenant column, a fleet total, is a
    platform-scoped relation under ISO-01's rule and has no row policy, so any code on the shared
    connection reads it with no session; a satellite that wants such a total behind a grant stores it
    per tenant, or keeps it off the shared plane. The alternatives kept visible are the report's
    `analytics` plane, which would
    add a member to `ISOLATION_PLANES` that every driver's `protection` and `PLANE_ROW_SCOPE` must
    answer for a satellite's convenience, and its `analytics.*` schema, which would sit outside ISO-05's
    derivation, ISO-10's subject and ISO-12's choke, all of which read one `backofficeSchemaName`. The
    report's reasons for a separate schema are answered where they belong: a different retention is
    the satellite's own pruning, and a different access is ISO-13's per-relation grant, which lets a
    platform session read aggregates without reading `billing_customers`.
12. **Does a relation that holds secrets declare `platformRead: { denied }`, and who decides?**
    Decided: the satellite that owns the relation decides, and a relation carrying credentials or key
    material declares `denied`, the SSO configuration first, because no report needs a client secret and
    an engine that refuses a claimed read of one costs nothing. The alternative kept visible is a grant
    per sensitive relation, which puts the secret behind an operator's authorization instead of behind
    no route at all.
13. **Does a runtime role that passes through the backstop get a flag of its own?** Added and decided
    on 2026-09-16 with ISO-15, decided again twice on 2026-09-17, and the third answer is the one that
    stands. **Decided: a flag of its own, and the separate owner as the default, the ordering and the
    only posture that carries a guarantee. The chain tables and the session ledger get a separate owner,
    the shared plane's decline flag does not reach their ownership, and a host whose serving role owns
    them boots only under `isolation.acknowledgeServingRoleOwnsAuditChain`, whose doctor line says the
    audit trail has no guard.** The second answer of the day removed the flag entirely, and this pass's
    own behaviour-only closing round refuted that: the split's first step needs a credential the host
    class this decision names does not have, so a refusal with no flag leaves that host with no bootable
    posture at all, where before the pass it booted by setting one boolean. The reasoning is in ISO-15's
    paragraph on the transitive membership read and in `20-execution.md`'s ordering 12; in one sentence,
    the serving role is the only credential such a host has, it is the only role that can create the
    provisioning role, PostgreSQL 16 and later record the creator as a member of what it creates, and
    that automatic grant is the bootstrap superuser's to revoke and not the serving role's. What
    separates this answer from the one of 2026-09-16 is therefore not the existence of a flag but three
    things: the flag is the audit trail's own rather than the row policies', so one boolean no longer
    waives two unrelated guarantees and a third; the separate owner is the default and an ordering rather
    than an option nobody takes; and the bootstrap a host must arrange is written down where the host
    meets it instead of being discovered at a failed deploy. The shared plane's *policies* keep the flag they had: a
    host may run them on the type, the choke and the scan alone, and say so, which is what
    `acknowledgeNoBackofficeBackstop` declares. The *ownership* of a member of `13-audit-worm.md`'s
    `IMMUTABLE_TABLES`, of `08-scope.md`'s SCP-05 ledger or of its closures is outside that
    declaration, because a host that declines row policies has not thereby declined the integrity of
    its own audit trail, and one boolean was waiving both.

    The first version of this decision answered "no flag" on three reasons. The first, that a
    privileged runtime role is the same posture the flag already declares, was refuted by the review's
    own third panel: a runtime role that does not own the chain tables is refused every tamper by
    privilege while one that owns them succeeds at all of them, so the two hosts the one flag
    conflates have measurably different audit integrity. The decision was then kept on the second and
    third reasons, and both are now answered. The second, that a second flag would push
    `11-config-boot.md`'s configuration past its bound of 32 top-level fields, was true of a flag and
    argues nothing about the posture this decision now takes: **a separate owner costs no
    configuration field at all.** It is a migration and a boot read, and the read is one column of a
    query ISO-15 already issues. Using a saturated field budget to decide an audit-integrity posture
    was the defect in the reasoning, and it is worth naming because the budget is an unargued
    acceptance bullet with no invariant, no generator and no gate behind it, while the integrity of a
    host's audit trail is a property of a running system. The third, cost and reversibility, was the
    honest reason and it is now measured rather than estimated: the split needs a provisioning role
    that is not a superuser, carrying `CREATEROLE` and `CREATE` on the database, and that role creates
    the owner, creates the tables and the definer append function under it, grants the runtime role
    `EXECUTE` and `SELECT`, and revokes its DML, with no superuser at any step (**observed**,
    `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt`, E2-P1 to E2-P13). Under the split the
    chain still numbers 1 then 2 through the owner-scoped tail read, the runtime role still reads only
    its own tenant and reads nothing with no claim [E2-C1, E2-C2, E2-C3], and fifteen attempts to
    tamper from the runtime role are each refused [E2-X1 to E2-X16]. **Corrected the same day by the
    closing round, and this is the correction that put the flag back.** That measurement provisioned
    from scratch, with the provisioning role created by the run's superuser, so it never exercised the
    path every already-deployed host must take, and two things are true on that path that are not true
    on the measured one. Reassigning a table the serving role currently owns is refused to the
    provisioning role with `42501`, because `ALTER TABLE ... OWNER TO` requires the ability to act as
    both the old owner and the new one, and the provisioning role is a member of the new owner only.
    And the serving role creating the provisioning role makes itself transitively a member of the
    owner, which ISO-15's own read then names, with the automatic grant beyond its power to revoke.
    So the honest price is not two bootstrap statements: it is **one bootstrap action by a role that is
    not the serving role**, creating both roles and reassigning every object sol already owns on that
    host, and on a managed provider whose bootstrap role belongs to the provider it is a support
    request of unmeasured outcome. That is the cost the flag exists to let a host decline.

    Three further facts settled it, each observed on the same run. A migration that revokes DML from
    the owner is not a control, because the owner revokes from itself and grants it straight back
    [E2-H9]. The tamper is not a one-off: with the posture restored the owner re-runs the whole
    sequence at will [E2-H10]. And the carve-out was wider than `13-audit-worm.md` described it: on
    that host the owner-scoped `FOR SELECT` policy the third panel added so the append function can
    read its chain's tail is the *runtime role's own* policy, so inside one tenant's claim the runtime
    role reads every tenant's chain rows and the platform's as well [E2-H0c]. The carve-out paragraph
    said the trail had no integrity guarantee; it did not say the trail also lost its confidentiality
    boundary. Deleting the carve-out removes both on every host that splits, and it is why the
    owner-scoped read policy is safe there: it is safe exactly because the runtime role is not the
    owner. On a host that sets the flag, both losses stand together, and WRM-11 now says so in one
    sentence rather than claiming only the integrity half.

    The alternative kept visible is the posture of 2026-09-16, one flag for the row policies and the
    audit trail together, and it is what this replaces: it conflated two hosts with measurably
    different audit integrity and it waived a third guarantee, SCP-05's ledger, that nobody named. The
    reading this pass tried and withdrew, no flag at all, is recorded here rather than in a footnote,
    because withdrawing it is the more interesting fact: a refusal with no flag is stronger than a flag
    only where the posture it demands is reachable, and for the host class this decision names the
    posture needs a credential that host does not have. A control whose only remaining choice is "do
    not run" is not a stronger control, it is an unreachable one, which is the reachability test
    `00-foundation.md`'s discipline rule 8 asks of every guard and which this pass failed for one
    commit. The cost of the decision as it now stands, stated plainly: every host built the way the old
    tree builds one, and both reference applications, needs one bootstrap action by a role that is not
    the serving role before sol's first migration, and a host that cannot arrange one runs with its
    audit trail declared unguarded rather than not running. `20-execution.md`'s twelfth ordering carries
    the bootstrap and section 5's acceptance line carries both boots.
14. **When ISO-15's facts change after boot, does the re-read refuse or report?** Added 2026-09-17
    with ISO-15's layer two. The boot read is a snapshot, and a membership or a grant made after it
    passes until the next boot, which is the window ISO-15's honesty bound names and which no
    boot-time read can close. This pass took the reporting half, a scheduled re-read of the same query
    on every doctor run emitting a registered guard, and left the refusing half open because it is an
    availability property rather than a design one: a process that exits when a DBA grants a role
    during an incident is a posture an operator may refuse, and nobody here has asked one. The
    recommended default is to report, with the guard's severity high enough to page, and to revisit on
    the first host that asks for the refusal. The alternative kept visible is the engine half, a
    predicate inside `sol_platform_read_allowed`, which already runs once per statement as an
    `InitPlan`, asserting that `current_user` is not a member of the relations' owner and raising
    `42501` naming the fact; that converts a post-boot grant into a loud refusal on the platform read
    path alone, and its cost is one catalog lookup per statement there, which this bundle has measured
    for one plan shape on one machine and nowhere else.
15. **Whose job is the per-major, per-provider baseline ISO-15's fifth axis compares against?** Added
    2026-09-17. Axis 5 compares the runtime role's catalog grants against the state of a freshly
    initialised cluster, and every managed provider differs from one, so on RDS, Cloud SQL, Azure, Neon
    and Supabase that axis refuses every host until a baseline for that provider exists. Either sol
    carries the baselines, and then sol ships a table describing other people's clusters and owes a
    derivation for each one it claims, or a host records its own on first boot, which is a self-signed
    baseline worth exactly the host's honesty. The recommended default is the second, with the host's
    baseline written by a sol command that reads the six axes and prints them, so what the host signs
    is a derivation's output rather than a hand-typed list, and with the doctor reporting that the
    baseline is the host's own rather than sol's. This decision blocks nothing before wave 4 and it
    must be answered in wave 4, because the axis refuses a managed host until it is.

16. **What is the subject test for a declared DEFINER FUNCTION, as opposed to a declared role?** Added
    2026-09-18 by the decision-10 panel (`DECISION-2026-09-18-mint-and-read.md`) and **left open**,
    which is a smaller thing than it looks and is recorded because the pass found it rather than
    because it blocks anything. `isolation.runtimeRolePermitted` admits three kinds of entry, a role
    name, a definer function identity and a catalog grant, and ISO-15 spells the question it asks of a
    declared **role** in full: what does it confer on the subject, answered by privilege on ISO-05's
    derived set, on `13-audit-worm.md`'s `IMMUTABLE_TABLES`, on SCP-05's ledger and its closures, plus
    ownership and attributes and what it can become. For a declared **function** it spells nothing, and
    a function is the entry a host writes to keep a real job alive. The case that made it concrete was
    measured: `dblink_connect_u`, granted to a reporting role, opens a backend whose `session_user` is
    any role the server admits, which is the one variable ISO-13's designated clause rests on
    (**observed**, `_evidence/decision-10-2026-09-18/engine/f5_axis5_gap.txt`, F5-A7, F5-A8 and F5-A9,
    with F5-A10 showing the restricted `dblink` refused `2F003` for want of a password, so the finding
    is not an artefact of a cluster with trust authentication). **A panel lens reported that no axis
    names that capability and this pass refuted it rather than acting on it**: `dblink_connect_u` is
    itself `SECURITY DEFINER`, so axis 4, which has read every schema since 2026-09-17, names it and
    the boot refuses [F5-A3]. So the boot is not blind; what is missing is the sentence that tells a
    host what it is vouching for when it declares such a function, and the recommendation is that a
    declared function is tested by what its OWNER confers, by the role test ISO-15 already spells,
    since a definer function runs as its owner. It is not taken here because no host has written such
    an entry yet and a test invented before its cases are known is the hardwiring
    `00-foundation.md` forbids.

    **Decided 2026-09-18** (`DECISION-2026-09-18-referential-integrity.md`), and the recommendation
    above is refused in the same pass that answers the question. **The test is the ATTRIBUTE half of
    ISO-15's role test applied to `pg_proc.proowner`, and not the whole of it**, because the whole of
    it refuses the legitimate shape: `13-audit-worm.md`'s WRM-11 requires every append function to be
    owned by the chain table's owner, and that owner owns relations in ISO-05's derived subject, so a
    test asking "owns none of them" refuses the entry a host writes to keep a real job alive. What the
    attribute half separates is what actually differs: inside a tenant's claim, a definer function
    owned by a `BYPASSRLS` role hands its caller every tenant's rows, while the same body owned by an
    ordinary role, or by the relations' own owner under `FORCE`, hands back exactly what the caller
    already had (**observed**, `_evidence/decision-17-2026-09-18/engine/g4_definer_subjects.txt`, G4-O0
    to G4-O3). The reason the earlier reading held, that the test would be invented before its cases,
    is answered by the measurement and by a case the pass did not expect: **the subject was too narrow,
    not the test**. A `SECURITY DEFINER` trigger function owned by a `BYPASSRLS` role returns another
    tenant's data from an ordinary insert, and nothing declares it anywhere, because it is attached to
    a relation rather than listed [G7-AA1]; the read that sees it is the join ISO-15 already makes,
    pointed at `pg_trigger.tgfoid` [G7-AA2]. So ISO-15's read gains the definer functions
    attached to a relation ISO-01 declares per-tenant, and the declared entry is tested by the same
    half. **The closing round then narrowed that twice**: the widened read REPORTS rather than
    refusing, because the trigger function a host already has was created by whoever ran the migration
    and its owner is commonly a superuser, so a refusal would be one on a state the host cannot leave
    without redesigning why the function is definer at all; and its subject is ISO-01's declarations
    rather than ISO-05's filtered set, because the same pass had written the two subjects differently
    and a host that declined the row policies has not declined this. Two bounds
    are written beside it rather than implied: the owner join reads one function and a body is a call
    graph, so an ordinary owner whose function calls a bypassing one confers the fleet and the join
    says otherwise [G4-O4b]; and the owner is one `ALTER FUNCTION` away at any time [G4-O5], which is
    decision 14's window, so the doctor's re-read carries this fact and not the boot alone. **And this
    pass's own probe had to be corrected before any of it counted**: the first version of G4-O2 and
    G4-O3 asserted a zero with no claim set, where the policy denies everything and every function
    answers zero, including one that bypasses everything. The panel's bypass lens caught it, the
    assertions now set the claim, and the answer changed from "reads nothing" to "reads what the
    caller would".

17. **Do the engine's referential-integrity checks cross the tenant boundary, and whose subject is
    that?** Added 2026-09-18 by the decision-10 panel's closing round
    (`DECISION-2026-09-18-mint-and-read.md`) and **left open, which is a decision and not an omission**,
    because it is larger than the pass that found it and it is not ISO-13's subject. PostgreSQL applies a
    unique index and a foreign-key check with row security bypassed, which its own documentation states
    and which the round measured on shared-plane relations carrying this document's tenant policy and
    `FORCE ROW LEVEL SECURITY`, acting only inside one tenant's claim, with no platform session in
    existence and the designated set empty. A caller confined to tenant A reads none of tenant B by
    `SELECT`, and then: an insert carrying a natural key that belongs to B is refused `23505`, which
    separates the whole namespace one probe at a time; a foreign key from A's row to a workspace of B's
    that A cannot see is **accepted**, while the same key to an id that exists for nobody is refused
    `23503`, which is an existence oracle over another tenant's primary keys; B can then no longer
    delete its own workspace, `23503`, with the message naming A's relation back at it; and under
    `ON DELETE CASCADE` B deleting its own row silently destroys A's. Separately and lesser,
    `pg_class.reltuples` hands an undesignated runtime role the fleet-wide row count of a shared-plane
    relation. None of this uses the tenant GUC, so it is a second route past the argument that no
    construct inside the database can close enumeration, and unlike that one it reaches a cross-tenant
    **write**. The shape of an answer is visible and this pass deliberately does not take it, because
    inventing a mechanism of that size inside a closing round is exactly what discipline rule 14 forbids
    and what this pass declined decision 10 for: a natural key on a per-tenant shared-plane relation is
    unique per tenant and not globally, and a foreign key between two per-tenant relations carries the
    tenant column into the reference, both of which are ISO-01's declaration and ISO-05's derived
    subject rather than ISO-13's policy. It affects only a relation carrying a unique natural key or a
    foreign key, which is why it is a decision and not a refusal: the measurement is in
    `_evidence/decision-10-2026-09-18/` and the panel that answers it owns the migration.

    **Decided 2026-09-18 in one half and declined in the other**
    (`DECISION-2026-09-18-referential-integrity.md`). The reference half is taken and is ISO-17: on a
    per-tenant shared-plane relation whose tenant column is `NOT NULL`, a foreign key to another such
    relation carries the tenant column on both sides at the same position, and no referential action on
    such a key writes that column. The second clause is not decoration: the composite key is itself what
    lets `ON DELETE SET NULL` and `SET DEFAULT` rewrite the tenant column, which a single-column key
    cannot do, so a rule stopping at the columns would open a publication vector while closing an oracle
    (**observed**, `_evidence/decision-17-2026-09-18/engine/g7_panel_findings.txt`, G7-X1 to G7-X5).
    Three restrictions are part of the decision and each is a measurement: a nullable tenant column is
    out, because there the composite key is not checked at all and the single-column key it replaces
    was [G7-V1 to G7-V4]; a partitioned parent is out, because the unique constraint the reference needs
    cannot exist there [G7-W1 to G7-W3]; and the uniqueness half is out, which decision 18 carries.
    What it costs and what it does not reach are in ISO-17's own fields, including that on the corpus
    this design measures against it refuses nothing today. **Its own closing round then added the two
    things that make the refusal survivable**, after measuring that without them it is a deadlock: it
    is not raised in a process that does not serve, because AdonisJS boots the application before it
    runs a migration and the refusal would otherwise fire inside the command that repairs it; and it
    carries `isolation.acknowledgeUnkeyedTenantReferences`, which is discipline rule 7 and what every
    sibling refusal in this bundle already had.

    The alternatives kept visible. **Doing nothing**, which is what stood until this pass, leaves a
    cross-tenant reference writable by request-path code with no session and no claim, and the argument
    for it is that the row the cascade destroys belongs to whoever planted the reference and no third
    party is reached [G7-Z1, G7-Z2], so what one tenant durably does to another is the pin, a refused
    `DELETE`. **Composite primary keys**, which would close the surrogate oracle as well, are refused
    because they break every reference that names a parent by id alone and sol declares no id type.
    **And a declared exception list**, of the shape `isolation.runtimeRolePermitted` has, was written by
    this pass and withdrawn by its own panel: for a role ISO-15 derives the verdict for the subject, and
    for a key there is no second derivation sol can run, so the reason string would be the whole control,
    which is `01-diagnosis.md`'s R4 shape wearing the name of a construct that refuses it.

18. **Does a per-tenant relation's UNIQUENESS carry the tenant column, and what could force it?** Added
    2026-09-18 by the referential-integrity pass (`DECISION-2026-09-18-referential-integrity.md`) and
    **left open, which is a decline and not an omission**: the pass proposed the rule, its panel broke
    it in three independent places, and it is written here with the measurements rather than softened
    into ISO-17. The rule proposed was that every uniqueness constraint on a per-tenant shared-plane
    relation carries the tenant column. What broke it. **First, sol's own audit chain.**
    `13-audit-worm.md`'s WRM-10 requires the uniqueness on both chain tables to be
    `UNIQUE (chain_key, seq)` and WRM-09's boot check finds the constraint by exactly those columns, so
    the rule reports sol's own relations on every host from its first boot, and the repair it points at
    is refused by the other boot check (**observed**,
    `_evidence/decision-17-2026-09-18/engine/g6_mutants.txt`, G6-S1, G6-S2). **Second, a nullable tenant
    column.** Widening a fleet-wide key to carry a nullable tenant column REMOVES a uniqueness the host
    holds today, because a btree treats nulls as distinct, and every tenant then reads two rows where
    the product guaranteed one [G7-U1 to G7-U3]. **Third, the corpus.** On the only tree this design
    measures against, every per-tenant natural key already carries the tenant and every fleet-wide key
    is deliberate: a provider's customer id, a provider's subscription id, a webhook event id that is
    an idempotency key, where per-tenant uniqueness would process one provider event once per tenant.
    No catalog read can tell a deliberate fleet-wide key from a forgotten one, which is the honest
    reason and the one that stands on its own.

    What the pass took instead, and it is one line rather than a rule: the derivation reports, as an
    inventory the doctor prints and never as a refusal, every unique key on a per-tenant relation that
    a caller can collide with and that does not carry the tenant column, read through the runtime
    role's own privileges so that a relation the role may only read is not in it [G6-S3, G6-S4].
    Recommended, for the pass that answers this: the fact belongs on the model rather than in the
    host's configuration, as a fifth member of ISO-01's per-tenant `ScopeDeclared` form beside
    `tenantNull` and `platformRead`, because a key that is fleet-wide on purpose is a fact about the
    migration a satellite wrote and not about the host's cluster, which is section 7's decision 12's own
    reasoning; the boot then compares the declaration with the catalog and a relation whose key
    contradicts its declaration refuses the boot, which is a comparison sol can actually run. The cost
    is a required static on every per-tenant model and a line in every satellite, and the alternative
    kept visible is the inventory alone, which is what ships until this is answered. It blocks nothing
    before wave 4 and it should be answered with ISO-01's extension rather than after it, because
    adding a required static to a registration choke twice is the breakage that annoys a host for no
    reason.
