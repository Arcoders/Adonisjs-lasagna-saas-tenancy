# 06 Isolation: two planes, and the one whose boundary is a regular expression

Tenant data lives in `tenant_<uuid>` schemas and the platform's cross-tenant data lives in one shared
`backoffice` schema. The first boundary is enforced by PostgreSQL. The second is enforced by
remembering to write `.where('tenant_id', ...)`, backed by a source scan that matches one method name.

This document keeps the first and replaces the second.

## 1. What already ships

The per-tenant plane is the strongest part of core and none of it changes.

- **Three base classes, three adapters, one decision.** A model extends `TenantBaseModel`,
  `BackofficeBaseModel` or `CentralBaseModel`, and that choice decides which schema its queries reach.
  It is settled at compile time by which class is written, with no ambient state and no runtime
  branch. `BackofficeBaseModel` is eight lines: a connection name and an `isolation` marker.
- **`TenantAdapter.modelConstructorClient()`** resolves the request's tenant, validates the UUID and
  computes the connection name. One function, one place.
- **The isolation driver seam**, with three real implementations: `pooled_pg`, `rowscope-pg` with RLS,
  and `sqlite_memory`. The RLS variant is a second implementation rather than a flag on the first,
  which is why it works.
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

## 3. The invariants

**I1. A backoffice model declares its scope axis, and the declaration is required.**

*Statement.* Every model on the shared plane declares `static scope: 'per-tenant'` with a
`tenantColumn`, or `static scope: 'platform'` with a written reason. There is no default.

*Altitude.* Replaces reading eighteen models to work out which of them are supposed to carry a
tenant. It also replaces the guard's inability to tell an omission from a design, which is what
makes every later mechanism possible.

*Mechanism.* An abstract static on the base class, so a subclass that declares neither does not
compile. `platform` takes a `reason: string` that api-extractor carries into the golden, so adding a
platform-scoped table to the shared schema is a reviewable diff rather than a missing line.

*Why the pattern becomes inexpressible.* "I did not think about whether this table is per-tenant" has
no spelling. The three current models with no tenant column each have to say which they are, and one
of them, `TenantWebhookDelivery`, is genuinely per-tenant-through-a-parent, which is a third answer
the current code cannot express and section 7 records as an open question.

*Fail posture.* Compile failure. Never runtime.

*Mutant.* Add a backoffice model with no `scope`. Null mutant: add one with `scope: 'platform'` and a
reason, which must compile.

*Guard.* The compiler, plus the existing discovery scan widened to assert every discovered model has
a scope declaration, so a model declared in a satellite is covered by the same rule.

*Additive or breaking.* Breaking for all eighteen models, mechanically.

**I2. A per-tenant backoffice model cannot be queried without a scope, by any method.**

*Statement.* `Model.query()`, `Model.find()`, `Model.create()` and the rest are unavailable on a
per-tenant backoffice model. The only entry is `Model.forTenant(scope)`, which returns a builder
already filtered, and `Model.forTenant(scope).find(id)`, which adds the filter to the lookup.

*Altitude.* Replaces the guard's method list entirely, and with it every future method Lucid adds.
This is the point: the current control has to enumerate the ways in, and a type does not.

*Mechanism.* The base class narrows the inherited statics to `never` for per-tenant models, so a
call is a type error rather than a runtime failure, and `forTenant` takes the `ActiveTenantScope`
brand from `07-lifecycle.md`'s L2, so the scope cannot be fabricated.

*Why the pattern becomes inexpressible.* There is no unscoped spelling. The 45 blind sites become 45
compile errors, and the twenty reachable ones become twenty places where somebody has to write which
tenant they meant. A method Lucid adds in a future version arrives already unavailable, rather than
arriving outside a regular expression nobody updates.

*Fail posture.* Compile failure.

*Mutant.* Call `BillingCustomer.find(id)` directly: type error. Null mutant:
`BillingCustomer.forTenant(scope).find(id)` compiles.

*Guard.* The compiler is the mechanism. The source scan survives as a **second** control with a
changed job: it now reports the count of `acrossTenants` uses, per I3, rather than hunting for
unscoped queries it cannot see.

*Additive or breaking.* Breaking at 117 sites across seven packages and two demo applications. This
is the single largest mechanical change in the bundle and `20-execution.md` sequences it after the
crosswalk, because both touch the same files.

**I3. A cross-tenant sweep is a different call, and it is counted.**

*Statement.* A genuine cross-tenant read uses `Model.acrossTenants(reason)`, which returns the
unfiltered builder. The reason is a required string.

*Altitude.* Replaces `// backoffice-scope-exempt: <reason>`, a comment, which
`00-foundation.md`'s discipline rule 10 says is not a control.

*Mechanism.* A method whose presence is a value in the source rather than a comment in the trivia, so
it is countable, greppable, and visible to the compiler. `check-backoffice-sweeps.mjs` records the
count and fails when it rises without a matching entry in a declared ledger, which is the ratchet
pattern the coverage floors already use.

*Why the pattern becomes inexpressible.* An exemption cannot be added by writing a comment, and it
cannot be added silently because the count moves.

*Fail posture.* CI failure on an unrecorded increase.

*Mutant.* Add an `acrossTenants` call without a ledger entry.

*Guard.* The scan, plus a mutant in the corpus.

*Additive or breaking.* Breaking for the current exemption comments, of which the delivery sweep in
`webhook_service` is the known one, and it leaves with the webhooks satellite anyway.

**I4. The tenant plane's read-only firewall is reachable.**

*Statement.* `tenant_adapter.ts:102` refuses a write when an untrusted plugin scope is active. That
control is live, correct, and evaluates a predicate that is false at every production call, because
`pluginScope.run` has zero call sites. Sol arms it.

*Altitude.* Not this document's altitude. It is named here because the control lives on this plane
and a reader of `06` needs to know it is inert, and `10-platform.md` owns the fix.

*Mechanism.* See `10-platform.md`.

*Additive or breaking.* See `10-platform.md`.

## 4. Fix order

I1 before I2, without exception. I2's `forTenant` needs to know the tenant column, and it needs to
know which models are exempt. Landing I2 first means guessing per model, eighteen times, in the same
commit that breaks 117 call sites.

I3 with I2 or after, never before. `acrossTenants` on a model whose statics are still public is a
second way to do what `query()` already does, which is a route nobody deletes.

The migration of the 117 sites is ordered by `04-crosswalk.md`'s rule, `packages/admin` first, and
`packages/billing` is the heaviest single package at seventeen of the twenty reachable sites. It goes
late, and it goes with a person reading each `find` to decide where its id came from, because that is
the question the type cannot answer and the only one that matters for whether any of them was a live
bug.

## 5. Acceptance

- Red first: a spec that reads a `BillingCustomer` row belonging to tenant B while tenant A's scope
  is active, using `find()`. It passes today. I2 turns it into a compile error, at which point it
  becomes a compile-failure spec in the style the plugin surface already uses.
- `backoffice-reach.mjs`, promoted into `npm run check`, reports zero sites outside the guard's
  subject, because there is no longer a subject to be outside of: every access is `forTenant` or
  `acrossTenants`.
- Every backoffice model in every package declares a scope. Asserted by the discovery scan, which
  already walks every package.
- `acrossTenants` appears in the ledger exactly as many times as it appears in source.
- In the fault-injection tier, with `rowscope-pg` active, an `acrossTenants` sweep still respects RLS,
  so the two controls compose rather than one silently overriding the other.

## 6. The honesty bound

- **117, 45, 28 and 20 are observed.** The classification of the 20 as reachable rests on the model
  having a tenant column, which is read from `declare tenantId` or a `columnName` mapping. A model
  declaring its column another way is miscounted.
- **No claim is made that any of the twenty is a live cross-tenant read.** Establishing that means
  tracing the provenance of each id, which was not done. Three of the seventeen billing sites take
  their id from provider webhook input and are the ones to read first.
- **I2's mechanism is a design, not a verified construct.** Narrowing an inherited static to `never`
  on a subclass is standard TypeScript, and whether it survives Lucid's decorator-heavy model
  machinery under `experimentalDecorators` was **not compiled**. This is the one invariant in this
  document most likely to need a different mechanism, and `19-verification.md` makes compiling a
  scratch model against sol's exact `compilerOptions` the first thing that happens in this wave.
- The per-tenant plane is described as strong on the basis of reading it. Nothing here re-tested the
  driver seals or `ConnectionLru`.

## 7. Open decisions owned by the user

1. **Is there a third scope axis for a table scoped through a parent?** `TenantWebhookDelivery` is
   per-tenant through its webhook and holds no column. Recommended: yes, `scope: 'via-parent'` with
   the parent model named, so `forTenant` can join rather than filter. The alternative, adding a
   `tenant_id` column to the deliveries table, is a migration on a table that can be large and buys
   denormalised correctness. This affects one table today and the answer sets the pattern.
2. **Does `Tenant` itself live on this plane?** It is the host's model, it has no tenant column, and
   it is `platform` by any reading. Recommended: sol declares the expectation in
   `TenantRepositoryContract` rather than in a base class, since sol never imports the host's model.
3. **How hard is the ratchet in I3?** Recommended: the ledger requires a pull-request reference per
   entry, not just a reason string. A reason is written once by the author; a reference is checkable
   later by someone else.
