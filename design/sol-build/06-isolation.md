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
- `scan` `packages/sol/scripts/check-model-declarations.mjs` must contain `static (plane|scope)`
- `spec` `packages/sol/tests/@architecture/model_declarations.spec.ts` must contain `planeOf`

*Additive or breaking.* Breaking for all eighteen models, mechanically. **Extended 2026-09-15**: also
breaking for any host model that set `static isolation` by hand instead of extending a base class,
the path `isolation_kind.ts:10-13` in the old core advertised, which becomes `static plane` with no
default; a model that extends one of the three base classes or composes one of the three mixins, four
of each since 2026-09-15, is
unchanged, because the shim writes the static for it.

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
- `scan` `packages/sol/scripts/check-emitted-statics.mjs` must contain `declare static`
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
query that forgot its scope.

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
- `brand` `packages/sol/src/models/across_tenants.ts` must contain `ACROSS_TENANTS_MARKER`
- `spec` `packages/sol/tests/@guarantees/isolation/integration/across_tenants_sweep.spec.ts` must contain `acrossTenants`

*Additive or breaking.* Breaking for the current exemption comments, of which the delivery sweep in
`webhook_service` is the known one, and it leaves with the webhooks satellite anyway.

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
rather than a silent addition, and `03-abi.md`'s ABI-04 requires each name to carry a `@published-for`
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
without its policy fails the boot before the provider's `start` phase installs the request macro, so
no request reaches an unprotected relation through a booted application. A driver declaring `catalog:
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
a path, which is the same shape as the guard in section 2 whose subject is one method name.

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
- `scan` `packages/sol/scripts/check-no-hardcoded-backoffice.mjs` must contain `qualifyBackofficeTable(`
- `derivation` `packages/sol/src/isolation/relation_scope_hooks.ts` must contain `before('fetch'`
- `spec` `packages/sol/tests/@integration/fault_injection/shared_plane_raw_and_relation.spec.ts` must contain `preload`

*Additive or breaking.* Breaking for every raw shared-plane spelling in the old tree's satellites,
starting with `packages/ai`'s ledger, which acquires a declaring model under ISO-01 so that its relation
enters ISO-05's derived set and the choke knows its column, and for the two `.preload(` sites, which
leave with the webhooks satellite and arrive there already filtered. Additive to the published surface,
one namespace object on `/isolation`.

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

## 5. Acceptance

- Red first: a spec that reads a `BillingCustomer` row belonging to tenant B while tenant A's scope
  is active, using `find()`. It passes today. ISO-02 turns it into a compile error, at which point it
  becomes a compile-failure spec in the style the plugin surface already uses.
- `backoffice-reach.mjs`, promoted into `npm run check`, reports zero sites outside the guard's
  subject, because there is no longer a subject to be outside of: every access is `forTenant` or
  `acrossTenants`.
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
- `/isolation`'s golden carries the four published names with their `@published-for` tags,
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
  loud one. Completeness for a host's own models is not closed by anything here.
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

## 7. Open decisions owned by the user

1. **Is there a third scope axis for a table scoped through a parent?** `TenantWebhookDelivery` is
   per-tenant through its webhook and holds no column. Recommended: yes, `scope: 'via-parent'` with
   the parent model named, so `forTenant` can join rather than filter. The alternative, adding a
   `tenant_id` column to the deliveries table, is a migration on a table that can be large and buys
   denormalised correctness. This affects one table today and the answer sets the pattern.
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
