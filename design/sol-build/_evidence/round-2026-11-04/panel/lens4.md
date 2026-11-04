# Lens 4, the assigned side: waves 3 and 4 left a real paying host worse off

**12 findings, 6 of them blocking.** I ran the build (`npm run build:all`, exit 0), the typecheck (exit 0), the
whole suite (`sol test harness: 541 tests, 536 passed, 5 failed`, the known floor), the full guard
register (`node scripts/check.mjs`, exit 0, 22 guards, the known `check-docs-code` red), and
`check-rls-probe-choke --self-test` (60 cases, 0 failures). Every finding below was reproduced by
running something, except where it says `Not judged, needs an engine`.

Note on `npm run check`: it spawns a different Node (v24.1.0) in this worktree and refuses with exit 2.
`node scripts/check.mjs` directly runs under v24.15.0 and is what I used.

The case I was given is **true**, and the sharpest form of it is not any single refusal. It is that
**three separate refusals in this wave name a repair the host cannot perform, because the repair is a
migration and AdonisJS boots every provider before it builds the migration runner.** The pattern the
briefing asked me to look for is back, in three places.

---

## 1. A brand new host cannot run its first migration, and after it does, no flag lets it boot again

**Claim.** `node ace configure` now publishes `enable_rls_backoffice_isolation` by default. The host's
very first `node ace migration:run` boots the provider, which refuses because that migration is not
applied. If the operator takes the refusal's second option and sets `acknowledgeNoBackofficeBackstop:
true` to get the migration in, the next boot refuses on a different branch that reads **no flag at
all**, and the only repair offered is to roll the migration back, which also needs a boot.

**Kind:** 1, it will not boot.

**The sequence.** A host with the shipped `config/multitenancy.stub` (so `isolation.driver` resolves to
`schema-pg`, `config_defaults.ts:125`), PostgreSQL 17, one database role, no models registered because
`registerModel` is new API.

1. `node ace configure @adonisjs-lasagna/sol`. `deriveDefaultMigrationPlan()` returns
   `["enable_rls_backoffice_isolation","create_platform_session_ledger","create_platform_plane_functions"]`
   with no `--with` asked for (`src/configure.ts:110`, `src/isolation/unpublished/default_migration_plan.ts:73`).
2. `node ace migration:run`. Lucid's command declares `static options = { startApp: true }`
   (`node_modules/@adonisjs/lucid/build/commands/migration/run.js:25`), and the ace loader does
   `await app.boot(); await app.start(...)` before the command runs
   (`node_modules/@adonisjs/core/build/main-B2M1tZ4I.js:70-74`). `SolProvider.boot()` iterates
   `INSTALLERS` with no console or environment escape, and `isolationWiring` is second in that array.
   `assertIsolationPreconditions` refuses: the plane is walled, the migration is not in the ledger.
   **The refusal's first instruction is `node ace migration:run`.**
3. The operator sets `acknowledgeNoBackofficeBackstop: true` and migrates. It works.
4. The operator removes the flag, or leaves it. Either way the next boot refuses with
   `assertRowScopeTablesDeclared`: the plane is armed and the derived set is empty. **That branch never
   reads the configuration**, so the flag does not help. Its own repair line says "roll back the
   migration", which needs a boot.

**Why the derived set is empty, which is the part the code believes is impossible.**
`rls_boot_probe.ts:678-682` argues this branch is unreachable: "WRM-11 keeps sol's own
`tenant_audit_logs` and `worm_ledger` on the shared plane as per-tenant relations, so a fresh host
derives at least two". Both halves are false in this tree. Sol calls `registerModel` nowhere
(`grep -rn "registerModel(" src/` returns two docblock mentions and the definition), so
`registeredModels()` is `[]`; and `TenantAuditLog extends BackofficeBaseModel`
(`src/audit/tenant_audit_log.ts:14`), which declares a plane and no `scope`, so it is not a per-tenant
shared-plane relation and could not be registered if anyone tried (`PlaneDeclaredModel`'s backoffice arm
requires `ScopeDeclared`).

**Reproduction.** `scratchpad/lens4/probe-boot.mjs` and `probe-boot2.mjs` and `probe-fresh.mjs` drive the
real `verifyRowScopeBackstop` from `build/` with a fake Lucid `db`:

```
node ace configure now publishes, with no --with asked for: ["enable_rls_backoffice_isolation","create_platform_session_ledger","create_platform_plane_functions"]
fresh host (first ever `node ace migration:run`): REFUSES TO BOOT
  The "backoffice" isolation plane is walled by row-level security under the active driver, and the
  "enable_rls_backoffice_isolation" migration is not in the applied-migration ledger. ... Run the
  "enable_rls_backoffice_isolation" migration (node ace migration:run), or ... set
  acknowledgeNoBackofficeBackstop: true ...

### F: rls-backoffice APPLIED, acknowledgeNoBackofficeBackstop=TRUE, zero models
REFUSES: IsolationConfigException: The "backoffice" isolation plane is walled by row-level security
and derives no relation to protect. ...

--- deriveScopedRelations over an EMPTY registry (what every upgrading host has) ---
[]
```

The repository's own spec witnesses step 4 as correct behaviour:
`isolation_backstop_wiring.spec.ts:381`, "an armed plane with an empty derived set stops the boot".
What no spec asks is whether the empty set is the state every real host is in. It is.

**Verdict:** `Confirmed`. **Blocking.**

**Files.** `packages/sol/src/isolation/rls_boot_probe.ts:691` (the flagless refusal),
`packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts:145` and `:242-268`,
`packages/sol/src/boot/isolation_wiring.ts:92-108`, `packages/sol/src/configure.ts:110`.

---

## 2. ISO-17 refuses with no flag, and its repair is three migrations that need a boot

**Claim.** `reference-without-tenant` and `reference-action-writes-tenant` refuse the boot, the branch
reads no configuration field, and the repair the refusal prints is `ADD CONSTRAINT ... NOT VALID`, then
`VALIDATE`, then `DROP CONSTRAINT`. All three are migrations, and `node ace migration:run` boots the
provider that just refused.

**Kind:** 1, it will not boot.

**The sequence.** A real fleet on `schema-pg` that HAS adopted `registerModel` (so it got past finding 1):
per-tenant relations in the shared backoffice schema with ordinary single-column foreign keys between
them, which is what `table.foreign('invoice_id').references('invoices.id')` produces and is the only
shape Lucid's schema builder makes easy. Boot reaches
`verify_row_scope_backstop.ts:299-341`, `probeTenantKeys` returns a `reference-without-tenant` row per
such key, `refused.length > 0`, and the boot throws. There is no `declinable` member, no
`AcknowledgementFlag`, and no `isolation.*` read anywhere in that block. I checked: the only config
reads in the ISO-17 branch are `connectionOfPlane` and `schemaOfPlane`.

The subject is deliberately NOT filtered by the applied backstop migration
(`verify_row_scope_backstop.ts:296-305`), so `acknowledgeNoBackofficeBackstop` does not reach it either.

**Reproduction.** The refusal path, the absence of a flag and the two refusing kinds are read from the
source and confirmed by the gate: `node scripts/check-tenant-keys.mjs` prints
`ISO-17's body carried, 16 finding kind(s), 2 refusing, 0 violation(s)`. Whether a given fleet's catalog
actually yields those rows is **not judged, needs an engine**. The query a reader can run is the carried
`derivationV2` body in `packages/sol/src/isolation/rls_boot_probe.ts` (the module
`TENANT_KEY_STATEMENT_HOME` names), bound with the declared relations, their tenant columns and their
`tenantNull` values as three parallel arrays. On any fleet whose shared-plane foreign keys are
single-column, it returns `reference-without-tenant` for each.

**Why it is worse than "breaking, deliberately so".** `isolation_config.ts:121` says the host "meets a
boot failure naming the relations it had forgotten, which is the point". The point requires the operator
to be able to act on it. The only route I can find is to unregister `SolProvider` from the host's
`adonisrc.ts`, run the three migrations, and register it again, which is a planned outage with the
multitenancy kernel disabled, and which the refusal does not mention.

**Verdict:** `Confirmed` for the flagless refusal and the unreachable repair; `Not judged, needs an
engine` for which fleets trip it. **Blocking.**

**Files.** `packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts:299-341`,
`packages/sol/src/isolation/tenant_keys.ts:55-66`.

---

## 3. The process ceiling cuts a node's tenant capacity by up to 70 per cent with no config change

**Claim.** `maxTenantConnectionsHardCeiling` used to bound the tenant pool's own size. It now bounds
`3 + every registered pool`, replica connections included. The operator who followed the old docblock
("set the ceiling as generous headroom ABOVE maxTenantConnections") is exactly the one whose node now
serves a fraction of the tenants it served, and the symptom is a 503.

**Kind:** 3, it costs more or serves less.

**The sequence.** A `schema-pg` node with `isolation.maxTenantConnections: 50`,
`isolation.maxTenantConnectionsHardCeiling: 75`, `tenantReadReplicas` configured (shipped default
`maxReplicaConnections: 50`, `config_defaults.ts:76`), `enforceConnectionCap` unset so the soft cap is
off, which is the default.

- At `42441a6`: `ReadReplicaService`'s LRU was built with **no** `hardCeiling` and no `hardCap`
  (`git show 42441a6:packages/sol/src/isolation/read_replica_service.ts:48-61`), and the tenant pool's
  `atHardCeiling()` compared `this.#map.size` to 75. The node served 74 busy tenant connections.
- At `9052ed9`: `ConnectionLru`'s constructor joins `process_connection_budget`
  (`connection_lru.ts:88-94`), `atHardCeiling()` calls `atOrOverCeiling()`, and `openConnectionCount()`
  is `3 + tenantPool + replicaPool`.

**Reproduction.** `scratchpad/lens4/probe-ceiling4.mjs`, driving the real `ConnectionLru` and the real
budget from `build/`:

```
replica connections open =  0 -> this node serves 72 busy tenant connections (configured cap 50; at 42441a6 it served 74)
replica connections open = 10 -> this node serves 62 busy tenant connections
replica connections open = 25 -> this node serves 47 busy tenant connections
replica connections open = 50 -> this node serves 22 busy tenant connections
```

and, at a smaller scale where the whole census fits in one line
(`probe-ceiling2.mjs`, ceiling 20, cap 15, 10 replica connections):

```
tenant connection #8 is REFUSED (503). tenant pool holds 7, its configured cap is 15.
  atHardLimit=false atHardCeiling=true
  process census: {"open":20,"ceiling":20,"pools":[{"label":"TenantPool","open":7},{"label":"ReplicaPool","open":10}]}
```

**Scope, stated honestly.** `maxTenantConnectionsHardCeiling` has no default and the config stub does not
set it, so a host that never set it is unaffected (`connectionCeiling()` returns `undefined` and
`atOrOverCeiling()` is `false`). The harm lands only on the operator who set it, which is the operator
who read the old docblock. The boot warning for the ceiling-below-cap case was rewritten, but there is no
warning at all for this case, where the ceiling is above the cap and the replica pool eats it.

**Verdict:** `Confirmed`. **Blocking** for the host class that set the field: a paying tenant gets a 503
while the pool is at less than half its configured cap.

**Files.** `packages/sol/src/isolation/unpublished/process_connection_budget.ts:46` and `:150-158`,
`packages/sol/src/isolation/unpublished/connection_lru.ts:88-94` and `:200-206`.

---

## 4. SCP-04 refuses the exact spelling sol's own published helper documents, and wave 4 did not pay the row that promised to fix it

**Claim.** `withTenantRls` is published from `/isolation`, its docblock tells the caller to "pass `trx`
to every tenant-scoped query inside `fn`", and `Model.query({ client: trx })` on a tenant-plane or
backoffice-plane model now throws `E_SCOPED_TRANSACTION_MISMATCH` with status 500.

**Kind:** 2, it will not run.

**The sequence.** A `rowscope-pg` host that did what sol told it to. The boot warning deleted in
`4523f21` said: "Ship the `enable_rls_tenant_isolation` migration and route queries through
`withTenantRls()` for SQL-level enforcement" (`git diff 42441a6 9052ed9 -- src/boot/isolation_wiring.ts`,
removed lines). Inside `tenancy.run(tenant, ...)`:

```ts
await withTenantRls(tenant.id, async (trx) => {
  return Post.query({ client: trx }).where('published', true)
})
```

At `42441a6` `modelConstructorClient` returned `options.client` on the first line. At `9052ed9` it calls
`assertClientBelongsToScope` first (`tenant_adapter.ts:127`), `scopeOfClient(client)` is `undefined`
because `withTenantRls` opens a raw `transactor.transaction(...)` and mints nothing, and the refusal is
`unbranded-client`.

**Reproduction.** `scratchpad/lens4/probe-scp04.mjs`, real `TenantAdapter` and real
`admitTenantScope` from `build/`:

```
REFUSED: ScopedTransactionMismatchException / code=E_SCOPED_TRANSACTION_MISMATCH status=500
  Refusing a tenant-plane query: the explicit transaction client was not minted by the active tenant
  scope (unbranded-client). ... Open transactions with scope.transaction(plane, fn) ...
```

**The ledger row says wave 4 would fix this, and wave 4 closed without it.**
`raw-transaction.debt.json`'s `src/isolation/rls.ts` row carries `"wave": 4` and the words "this is one
of the two sites the invariant calls breaking ... ISO-11 mints its `RlsBoundTransaction` inside a
`ScopedTransaction` ... and that lands in wave 4." `grep -rn "RlsBoundTransaction" src/` returns nothing
and `grep -rn "ISO-11" src/` returns only docblock references. So at the end of wave 4, sol publishes a
helper whose documented usage its own adapter refuses, and the migration path for the host is to rewrite
every such call site against `scope.transaction`, which has a different signature and a different GUC
story. The raw call site is declared debt; **this behavioural consequence for host code is in no ledger.**

**Verdict:** `Confirmed`. **Blocking**: a 500 on a request path, on code sol's own documentation asked for.

**Files.** `packages/sol/src/isolation/unpublished/tenant_adapter.ts:127` and `:295-371`,
`packages/sol/src/isolation/rls.ts:140-152`, `packages/sol/raw-transaction.debt.json`
(`src/isolation/rls.ts`).

---

## 5. ISO-06's choke gate, the whole guard register and the whole suite are green over the exact bypass ISO-06 names

**Claim.** I planted the condition ISO-06 exists to remove, one call to the left of where its gate looks.
`check-rls-probe-choke.mjs` passes, its own 60-case self-test passes, all 22 guards pass, the typecheck
passes, and the suite returns the unchanged floor.

**Kind:** the briefing's one instrument exception, a guard passing while the thing it exists to catch is
present.

**What I planted**, in `packages/sol/src/boot/isolation_wiring.ts:93`, byte-faithfully (my first attempt
rewrote the file to CRLF and that is what reddened a campaign; see Retracted):

```
-      registeredModels(),
+      choice === 'rowscope-pg' ? registeredModels() : [],
```

`isolation_preconditions.ts:60-66` names two bypasses it says the gate closes, the first being
`assertIsolationPreconditions(config.isolation.driver === 'rowscope-pg' ? derived : [])`. The gate reads
the sole argument of `assertIsolationPreconditions` and requires it to be the identifier bound to
`deriveScopedRelations`'s result. It is. The conditional moved into `deriveScopedRelations`'s own first
argument, which nothing reads.

**What the mutant does to a host.** On `schema-pg` and `database-pg`, `scoped` is `[]`, so the ISO-17
derivation at `verify_row_scope_backstop.ts:299` iterates no planes and **never runs at all** on the two
headline drivers. That is precisely what ISO-17's own docblock forbids: "a host that declined the row
policies under `acknowledgeNoBackofficeBackstop` declined POLICIES and did not thereby decline
referential integrity."

**Reproduction.**

```
=== choke gate ===
EXIT=0
=== full register ===
REGISTER_EXIT=0
check: OK - 22 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada.

check-rls-probe-choke --self-test: 60 case(s), 0 failure(s)

sol test harness: 541 tests, 536 passed, 5 failed.      <- the unchanged baseline
```

The mutation is no longer in the tree: I restored from a copy and `git status --porcelain` is empty.

**Verdict:** `Confirmed`. **Blocking**: the gate is the whole mechanism behind ISO-06's "unconfigurable"
claim, and it is one token's displacement wide.

**File.** `packages/sol/scripts/check-rls-probe-choke.mjs`, against
`packages/sol/src/boot/isolation_wiring.ts:92-96`.

---

## 6. ISO-12's relation hooks can be removed from boot with every gate and the entire suite green

**Claim.** Deleting the `registerRelationScopeHooks(registeredModels())` call from the provider's boot
leaves 22 guards green, the typecheck green, and the suite at its exact floor.

**Kind:** the same instrument exception.

**What I planted**, `isolation_wiring.ts`:

```
-    registerRelationScopeHooks(registeredModels())
+    void registerRelationScopeHooks
```

**What that does to a host.** Every per-tenant shared-plane model loses its `before:find`,
`before:fetch` and `before:paginate` filters. `relation_scope_hooks.ts:16-26` states what that costs:
`HasManyQueryClient` builds its builder from `client.knexQuery()` and never calls `adapter.query`, so a
`preload` onto a per-tenant child returns **every tenant's rows**, and `paginate`'s count query counts
across the fleet.

**Reproduction.**

```
REGISTER_EXIT=0        (22 guards)
TSC_EXIT=0
sol test harness: 541 tests, 536 passed, 5 failed.
```

The function has a spec. The call site has no witness of any kind. Restored; tree clean.

**Verdict:** `Confirmed`. **Blocking**, on the same ground as finding 5: ISO-12 is the only filter the
`preload` path ever meets, and nothing in this repository notices its absence.

**File.** `packages/sol/src/boot/isolation_wiring.ts:107`.

---

## 7. Every PostgreSQL major except 17 refuses the boot

**Claim.** `RECORDED_MAJORS` is `[17]`. A clean cluster with a clean serving role on PostgreSQL 14, 15,
16 or 18 refuses the boot unless the host sets a configuration field that did not exist at `42441a6`.

**Kind:** 1, it will not boot.

**Reproduction.** `scratchpad/lens4/probe-iso16.mjs`, real `assertRuntimeRoleShape` over facts that are
clean on every axis:

```
RECORDED_MAJORS = [17]
PG 14.11 ack=false: REFUSES -> ... sol records a baseline for 17 only
PG 15.6  ack=false: REFUSES
PG 16.4  ack=false: REFUSES
PG 17.3  ack=false: BOOTS (0 line(s))
PG 18.0  ack=false: REFUSES
<every one of them boots with acknowledgeUnadjudicatedEngineVersion: true>
```

PostgreSQL 16 and 15 are the two most widely deployed majors; RDS and Aurora default new instances to 16
or 17. So the common case is a refusal, on a host that is entirely correct, over a number.

**Verdict:** `Confirmed`. **Not blocking**: the flag is reachable, named in the refusal, and the posture
is deliberate. It belongs in the upgrade cost, not in the defect list. I report it because the host that
hits findings 1, 2 and 7 in sequence meets three refusals before it learns the fourth is unflaggable.

**File.** `packages/sol/src/isolation/engine_baselines.ts:105`,
`packages/sol/src/isolation/unpublished/runtime_role_verdict.ts:417-424`.

---

## 8. A database briefly unreachable at boot now refuses the boot, defeating the posture the same boot states two statements later

**Claim.** `derive_connection_ceiling.ts:29-37` takes a decision in writing: a read that fails must not
stop a boot, because "a database that is briefly down at boot into a host that will not start" is what
the hardening round of 2026-09-17 counted four host classes against. In the same `boot()` function,
`readAppliedMigrations` runs **first** and is allowed to throw.

**Kind:** 1, it will not boot.

**The sequence.** `schema-pg` host, database restarting or a network blip at the moment a pod boots. At
`42441a6` `isolationWiring.boot()` read the database only for `rowscope-pg` with `rowScopeRls: true`, so
a `schema-pg` host booted with the database down and connected lazily on the first request. At `9052ed9`
`assertIsolationPreconditions` is unconditional, and inside it `readAppliedMigrations`
(`derive_protected_relations.ts:293-299`) lets the read throw on purpose. Boot order in
`isolation_wiring.ts`: `assertIsolationPreconditions` at line 108, `applyDerivedConnectionCeiling` at
line 131. The careful posture is written below the statement that already killed the process.

**Reproduction.** `scratchpad/lens4/probe-boot.mjs`, scenario B:

```
### B: schema-pg host, database unreachable at boot
REFUSES TO BOOT: Error
  connect ECONNREFUSED 127.0.0.1:5432
```

**Verdict:** `Confirmed`. **Blocking** for a host whose orchestrator restarts pods faster than its
database recovers: at `42441a6` it rode out the blip, at `9052ed9` it crash-loops. The reasoning behind
the throw is sound in isolation ("I could not ask" is not "nothing is applied"); what is not sound is
that one module takes a decision the module beside it documents as unacceptable, and runs first.

**Files.** `packages/sol/src/isolation/unpublished/derive_protected_relations.ts:300`,
`packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:29-37`,
`packages/sol/src/boot/isolation_wiring.ts:108` vs `:131`.

---

## 9. A host or satellite with its own isolation driver stops booting

**Claim.** `ISOLATION_CONTRACT_VERSION` went 2 to 5 and the registry throws rather than warns on a lower
declared version, with no flag.

**Kind:** 1, it will not boot.

**The sequence.** A host that registered a custom `IsolationDriver` through `IsolationDriverRegistry`,
which is published from `/isolation` and whose pre-registered case the boot wiring explicitly supports
("whether this provider registered it or a host pre-registered its own"). `assertShape` now throws on
`declared < 5`, and even a v5 claim is then held against `assertDriverProtection` (three planes answered)
and `assertDriverCatalog`. Rewriting means four signature changes (`TenantModelContract` to
`ActiveTenantScope` on `connect`, `provision`, `reset`, `migrate`), a new `protection` record and a new
`catalog` member.

**Reproduction.** Read from `src/isolation/registry.ts:40-55` and
`src/isolation/unpublished/validate_driver_protection.ts:34-48`; the throw has no configuration read in
scope. I did not reproduce it with a synthetic driver because it requires a container, and the branch is
three lines with no condition.

**Verdict:** `Confirmed`. **Not blocking**: narrower host class, and the refusal is correct on its own
terms (a v2 driver would read `scope.id` as `undefined` and build a connection name from it).

**File.** `packages/sol/src/isolation/registry.ts:40-55`.

---

## 10. A host that DOES adopt `registerModel` gets a 500 on every existing unscoped backoffice read

**Claim.** The two sides of the upgrade are both bad. Finding 1 is what happens if you do not adopt
`registerModel`. This is what happens if you do: every existing backoffice read of a per-tenant
shared-plane relation outside `tenancy.run` throws.

**Kind:** 2, it will not run.

**The sequence.** A backoffice admin console page that lists invoices across tenants, which at `42441a6`
was an ordinary unfiltered read of the shared schema. The host registers `Invoice` to satisfy finding 1.
Boot calls `registerRelationScopeHooks`, which attaches `before:fetch`. The page calls `Invoice.all()`
or `Invoice.query().paginate(...)` with no tenant scope, and `applyTenantFilter` throws
`E_SHARED_PLANE_RELATION`, status 500.

**Reproduction.** `scratchpad/lens4/probe-iso12.mjs`, real `registerRelationScopeHooks`:

```
registered hooks on 1 model(s); events = ["find","fetch","paginate"]
fetch hook REFUSED: SharedPlaneRelationException code=E_SHARED_PLANE_RELATION status=500
  Refusing a shared-plane read of "invoices" (no-scope). ... Run the work inside tenancy.run(tenant, fn),
  or, if this is a deliberate read across tenants, open a platform session with tenancy.runAsPlatform ...
```

The escape named is real (`session.readTransaction` landed in `036983a`), but reaching it means
implementing `platform.resolveOperator` and `platform.authorize`, running two more migrations, designating
roles, and rewriting each call site as `acrossTenants(Model, trx, reason)` inside `runAsPlatform`. That is
a correct design and a large, undocumented migration for an upgrading host.

**Verdict:** `Confirmed`. **Not blocking**: the refusal is the invariant working as designed and the door
exists. It is here because it completes the pincer: the host that avoids finding 1 by registering its
models buys finding 10, and the design documents neither as a migration step.

**File.** `packages/sol/src/isolation/relation_scope_hooks.ts:146-158`.

---

## 11. SCP-04's "single place an explicit client enters per-query routing" is not single

**Claim.** `tenant_adapter.ts:121` says the `options.client` branch "is the single place an explicit
client enters per-query routing". Lucid's instance path reaches a client without touching it.

**Kind:** 4, in the false-assurance sense rather than the opened-hole sense.

**The sequence.** `Adapter.modelClient(instance)` returns `instance.$trx` directly when it is set
(`node_modules/@adonisjs/lucid/build/src/orm/adapter/index.js:41-45`, and sol's own port at
`default_lucid_adapter.ts:45-49`), and `insert`, `update`, `delete` and `refresh` all go through it. So
`row.useTransaction(trx); await row.save()` reaches the tenant's connection with no brand compare, no
plane compare and no connection compare. That is the spelling `withTenantRls`'s docblock recommends
**first**.

**Reproduction.** `scratchpad/lens4/probe-scp04.mjs`:

```
--- does the instance path reach SCP-04 compare at all? ---
adapter.modelClient(instance with $trx) returned the RAW trx: true
```

**Verdict:** `Confirmed` as a false claim in a load-bearing docblock. **Not blocking** for safety: the
same path was unchecked at `42441a6`, so no host is less safe than it was. It matters because the
asymmetry is exactly backwards for an upgrade: the spelling that is checked breaks (finding 4), and the
spelling that is not checked keeps working, so the cheapest way for a host to make finding 4 go away is
to rewrite every `{ client: trx }` into `useTransaction`, which lands it on the unchecked path.

**Files.** `packages/sol/src/isolation/unpublished/tenant_adapter.ts:121`,
`packages/sol/src/isolation/unpublished/default_lucid_adapter.ts:45-49`.

---

## 12. The whole-fleet read that the decision of 2026-09-18 measured is untouched, and the new machinery points away from it

**Claim.** `tenancy.run` is published from the root entry, mints a scope, and writes no ledger row. In-process
code reads every tenant's shared-plane rows by looping the tenant registry, one `tenancy.run` at a time,
through ISO-12's filter, with SCP-05's ledger empty and no refusal anywhere.

**Kind:** 4, as false assurance.

**The sequence.**

```ts
for (const t of await Tenant.all()) {
  await tenancy.run(t, () => Invoice.query())   // the hook applies where tenant_id = t.id; it is happy
}
```

`src/tenancy.ts:212-218` exports `run` beside `runAsPlatform`, and `src/index.ts:5` publishes the module.
`run` mints through `admitTenantScope` (`tenancy.ts:85`) and writes nothing to `platform_audit_log`.
Meanwhile `relation_scope_hooks.ts:152-156` tells the reader that a deliberate read across tenants means
`runAsPlatform` plus `session.readTransaction`, "the spelling that carries a principal, a grant and a
horizon", and `check-platform-sessions.mjs`, the roster command, the revoke command and the ledger
migration all exist to make that spelling trustworthy. None of them sees the loop above.

**Verdict:** `Confirmed` that it is not closed and `Refuted` as "worse off". The same read was available at
`42441a6` and `DECISION-2026-09-18-mint-and-read.md` already measured that the mint was never the route.
Waves 3 and 4 built around it rather than closing it, which the design says, and what is new is only that
a reader of the refusal message is now told that a recorded door is the way across tenants while a
cheaper unrecorded one sits in the published surface beside it. **Not blocking.**

**Files.** `packages/sol/src/tenancy.ts:212-218`, `packages/sol/src/isolation/relation_scope_hooks.ts:152-156`.

---

# Retracted

Five arguments I built and then killed by measuring them, plus one false catch of my own making.

1. **"`isolation.deploymentNodes` has no default, so every existing host is in the unset state and will
   be refused or mis-derived."** Refuted. `applyDerivedConnectionCeiling` returns `{ kind: 'not-declared' }`
   and only warns when the field is `undefined`
   (`derive_connection_ceiling.ts:189-204`), and `probe-boot.mjs` shows no refusal on that path. The absence
   is handled exactly as the docblock claims. The real ceiling harm is finding 3, which has nothing to do
   with this field.

2. **"'The configured ceiling can only tighten the derived share' is false."** Refuted. `connectionCeiling()`
   is literally `Math.min(derived, configured)` with each `undefined` falling through to the other
   (`process_connection_budget.ts:150-158`). The statement is true as written. What is false is the
   impression it leaves, that nothing about the configured field changed: the number is the same and the
   thing it is compared against is not. I rewrote the argument as finding 3 rather than attacking the
   sentence.

3. **"`withTenantRls` is fully broken, so every host following sol's own guidance is down."** Half retracted.
   `Model.query({ client: trx })` is refused (finding 4), and `row.useTransaction(trx); row.save()` is not,
   because Lucid's `modelClient` short-circuits on `$trx` and never reaches SCP-04's compare. Measured in
   `probe-scp04.mjs`. A host whose `withTenantRls` callbacks use only the instance spelling or only raw
   `trx.from(...)` builders is unaffected.

4. **"SCP-05 made the host less safe by creating an attributed audit trail an attacker controls."**
   Refuted. The forgeable half is real: `sol_platform_session_open` is `SECURITY DEFINER` with
   `GRANT EXECUTE ... TO "<runtime role>"` (`stubs/migrations/create_platform_session_ledger.stub:160, :349`),
   so any in-process caller can open a session naming any operator, which the mint's docblock admits. But an
   adversary who can run in-process code already reads the whole fleet with no session at all (finding 12),
   so the forged row buys them nothing they did not have, while the trail is real against every lesser
   adversary, including the legitimate operator the ledger is actually about. The host is not worse off. I
   would have recommended a fix here and it was not needed.

5. **"The relation hook's refusal names a mint that does not exist in this tree."** Refuted. I believed this
   from `CLAUDE.md`'s paragraph that the two platform mints "are not here and four documents say so". They
   landed in `036983a`: `PlatformSession.readTransaction` at `src/scope/platform_session.ts:360` and
   `unattributedTransaction` at `:374`. `CLAUDE.md` is stale on that point; the code is right and the escape
   the refusal names is reachable.

6. **A false catch of my own.** My first two mutant plants reddened `check-mutant-campaigns.mjs` with
   `kill-iso02-mutants.mjs: 1 target(s) absent`, and I nearly wrote that up as the campaign gate catching the
   bypass. It did not. My Python heredoc wrote the file in text mode and converted the whole of
   `isolation_wiring.ts` from LF to CRLF; `file` confirmed it, and the "missing" target was a line my edit
   never touched. Replanted byte-for-byte with a script that reads and writes `rb`/`wb`, the register is
   green (findings 5 and 6). This is exactly the `sed`-and-control-byte class `CLAUDE.md` warns about, and it
   would have produced a confident wrong finding in the direction that says the repository is safer than it
   is.

---

# What I planted, and the state of the worktree

Three mutations, all in `packages/sol/src/boot/isolation_wiring.ts`, all restored from a byte copy taken
before the first one. `git status --porcelain` in the worktree is **empty** and `git diff --stat` is empty.

1. `registeredModels(),` to `choice === 'rowscope-pg' ? registeredModels() : [],` (finding 5).
2. `registeredModels(),` to `registeredModels().slice(1),` (abandoned; the CRLF artefact above).
3. `registerRelationScopeHooks(registeredModels())` to `void registerRelationScopeHooks` (finding 6).

My scripts are in `scratchpad/lens4/`: `probe-boot.mjs`, `probe-boot2.mjs`, `probe-fresh.mjs`,
`probe-scp04.mjs`, `probe-iso12.mjs`, `probe-iso15.mjs`, `probe-iso16.mjs`, `probe-ceiling.mjs`,
`probe-ceiling2.mjs`, `probe-ceiling4.mjs`, and `/tmp/plant.py`. Each imports from the worktree's `build/`
and writes nothing.

# The one sentence

Waves 3 and 4 are right about what a multitenant host should assert and wrong about how a host gets from
where it is to there: **a fresh install cannot run its first migration, an upgraded install cannot boot
after it runs it, ISO-17's refusal has no flag and no reachable repair, and the two mechanisms doing the
most work, ISO-06's choke and ISO-12's hooks, can both be removed with every gate and the entire suite
green.**
