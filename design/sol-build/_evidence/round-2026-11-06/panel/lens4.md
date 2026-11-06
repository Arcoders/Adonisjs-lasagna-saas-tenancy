# LENS 4 report, round of 2026-11-06 (lens given a side)

> **Provenance note, written by the round's convener and not by the lens.** This lens was refused
> permission to write its own report file by the harness, so it returned the whole report as text in
> its hand-back. What follows is that text verbatim, transcribed without edit. `REPORT-l1.md` and
> `REPORT-l3.md` were written by their lenses; this file and `REPORT-l2.md` were transcribed. The
> distinction matters for anyone weighing these files as evidence.

# LENS 4, given a side: the case that the nine commits of 2026-11-06 left a real host worse off

Worktree `C:\lasagna-round\l4`, detached at `f74a0ad`, `node` v24.15.0, build untouched (no plant
needed a rebuild; the suite runs through `tsx` and the gates read source, except
`check-stubs-render`, which compiles what it renders).

**Baseline, measured first:** `sol test harness: 610 tests, 605 passed, 5 failed.`

**Every plant was restored with `git checkout --` and the restore was verified by re-reading the
count.** The final run after the last restore is `sol test harness: 610 tests, 605 passed, 5 failed.`,
with the five being the declared `isolation_provider_wiring.spec.ts` floor; `git status --porcelain`
and `git diff --stat` both print nothing; and the four new or changed gates all exit 0 again
(`check-rls-probe-choke`, `check-config-has-reader`, `check-departed-relations`,
`check-stubs-render`).

I was given a side. Where an argument did not survive measurement it is in **RETRACTED**, which is
eleven arguments, including three I built a long way before breaking.

## Compact summary

1. **The repair of finding 5 does not reach a host that used sol's own stub** — `defineConfig` IS
   `resolveConfig`, so `setConfig` is handed an already-resolved config and the declaration seam
   reports "declared" for every isolation field; the boot refusal `e8cecf7` claims to have removed
   still fires. The new witness is green only because `seed()` hands `setConfig` a raw unresolved
   object. **BLOCKING**, reproduced.
2. **SCP-01's horizon now refuses every Lucid statement in the process** — a host's own plane-less
   model and a central-plane read are both refused inside an expired scope, where they worked at
   `1d4e5f1`; the gate's own comment eight lines above states the principle it breaks, and the
   exception's prescribed remedy (re-enter through `tenancy.run`) needs a central-plane read.
   **BLOCKING**, reproduced twice.
3. **`b68932a`'s claim "wired like one that registered before it" is false** — boot's third registry
   read, `deriveScopedRelations` -> `assertIsolationPreconditions` -> `verifyRowScopeBackstop`, is not
   caught up, so on the pass's own measurement ISO-05/ISO-06 verify sol's two chain relations and
   never a host's. **BLOCKING**, reproduced.
4. **`withTenantRls`'s new `connectionName` refusal fires even when a `transactor` is supplied** —
   the combination worked at `1d4e5f1`, and the refusal's own second remedy is unreachable.
   **BLOCKING**, reproduced.
5. **`wireLateModel` throws out of `registerModel` at module-evaluation time**, which its own docblock
   says it never does and names as the harm to avoid; a host that was serving stops booting on
   upgrade. **NON-BLOCKING**, reproduced.
6. **`check-config-has-reader.mjs` goes green over a published block nothing reads** once its name
   appears as a bare string or as a property of any object; 2 of its 36 blocks rest on exactly that
   evidence today. **NON-BLOCKING**, planted and watched stay green.
7. **`check-rls-probe-choke.mjs` rule 9 counts calls, not reachability** — a `return` above the
   install disarms every per-statement control for a host class with the gate green and the suite at
   its floor (measured green for `sqlite-memory`; the suite incidentally caught the production
   drivers). **NON-BLOCKING**.
8. **The ceiling warning's "one shed in progress" has no witness** and can revert to printing "none
   evictable" in silence. **NON-BLOCKING**.

**Retractions: 11.** Ten plants against this pass's new witnesses all died with exactly one named
failure above the floor, so the witness problem here is in the *inputs* a witness chooses (finding 1),
not in its oracles; the knex-level brand, the compare's new order, the pivot gate's breadth, the
departed-relations scanner and the config-stub deletion all survived everything I threw at them.

## Findings

### 1. The repair of finding 5 does not reach a host that followed sol's own stub: the boot refusal it removed is still there, and the only thing that moved was the witness. BLOCKING

`e8cecf7`'s message says "a host that configured no connection cap stops being refused over sol's own
default". It does not, on the documented path. The whole repair hangs on one premise, which the
briefing itself asked to be attacked: that `setConfig` is handed the host's own **unresolved** object.
It is not. It is handed the output of `defineConfig`, and `defineConfig` **is** `resolveConfig`.

Route, as a host takes it:

1. `node ace configure` writes `config/multitenancy.ts` from
   `packages/sol/stubs/config/multitenancy.stub`, whose line 8 is `export default defineConfig({`.
2. `packages/sol/src/config.ts:46` — `export function defineConfig(config) { return resolveConfig(config) }`.
3. `packages/sol/src/boot/config_defaults.ts:123-133` — `resolveConfig` always emits
   `isolation: { ...iso, driver: ..., maxTenantConnections: iso?.maxTenantConnections ?? 50, ... }`.
   So the object the host's config file exports already carries `maxTenantConnections: 50`.
4. `packages/sol/src/boot/foundation_wiring.ts:73,76` — the provider does
   `setConfig(ctx.app.config.get('multitenancy'), ...)`, i.e. that resolved object.
5. `packages/sol/src/config.ts:83` — `recordDeclaredIsolationFields(config)`.
6. `packages/sol/src/boot/unpublished/declared_config_seam.ts:38-48` — it records every key of
   `config.isolation` whose value is not `undefined`. All of them are set by then.
7. `packages/sol/src/isolation/unpublished/derive_connection_ceiling.ts:455` — `chosen` is `true`, so
   the pre-repair refusal at `:480` fires exactly as before.

The operator reaches it the same way the round described: the `not-declared` warning at
`derive_connection_ceiling.ts:366-374` tells them to declare `isolation.deploymentNodes` and promises
sol will divide the server; adding that line inside the `defineConfig({...})` call is what makes the
share computable and therefore what makes the refusal fire.

**Reproduced**, no database:

```
$ node .../scratchpad/probe-ceiling.mjs
--- HOST PATH: defineConfig(stub) + isolation.deploymentNodes = 1
    isIsolationFieldDeclared('maxTenantConnections') = true
    resolved maxTenantConnections = 50
    outcome = THREW IsolationConfigException
    connectionCeiling() = undefined
--- HOST PATH (inline spelling): defineConfig({ ..., isolation: { deploymentNodes: 1 } })
    isIsolationFieldDeclared('maxTenantConnections') = true
    outcome = THREW IsolationConfigException
    declared('driver') = true
    declared('maxTenantConnections') = true
    declared('evictionGracePeriodMs') = true
    declared('operationalConnectionBudget') = true
    declared('migrateOnProvision') = true
    declared('deploymentNodes') = true
--- SPEC PATH: raw unresolved object handed to setConfig
    isIsolationFieldDeclared('maxTenantConnections') = false
    outcome = {"kind":"derived","ceiling":43}
    connectionCeiling() = 43
    warn: multitenancy: this node's share of the database is 87 server connection(s) ...
```

The server numbers are the pass's own: `max_connections=100`, `superuser_reserved=3`, one node, knex
pool `{min:2,max:10}` — the same `fakeDb` shape its new case uses, which it asserts boots with a
ceiling of 43.

**And the witness is the reason nobody saw it.**
`packages/sol/tests/@guarantees/isolation/unit/isolation_connection_ceiling.spec.ts:56-69`, the
`seed()` helper every case in that file uses, calls
`setConfig({ ... isolation, ... } as unknown as MultitenancyConfig)` with a **raw, unresolved**
object. That is the third line of the probe above, and it is the only shape under which the new
behaviour exists. This is the same class as findings 17 and 18 of the previous round: the witness
supplies the value that short-circuits the condition under test. The three new cases (`a host that
declared no cap is not refused`, `a cap the host DID declare is still refused`, `writing the cap as
undefined is saying nothing`) are all green and all describe a host that does not exist, and the third
one is the clearest symptom: `{ maxTenantConnections: undefined }` is the only way a real host can
currently land in the "said nothing" branch, and `defineConfig` erases it.

A one-line reading of the whole seam on the documented path: it reports **declared** for every
isolation field of every host, so it distinguishes nothing. The R6 shape
`declared_config_seam.ts`'s docblock says it closes is still closed in the one place the derivation
does not look.

Note that the deeper argument the comment at `:445-452` makes — that `maxTenantConnections` is an LRU
warm-pool cap and not a reservation, so reading it as a peak appetite is wrong — applies to the value
the host wrote **and** to the value sol invented, and on the documented path sol cannot tell them
apart anyway. Whatever the user decides about the posture, the mechanism as built does not implement
either half of it.

### 2. SCP-01's horizon now refuses every Lucid statement in the process, including a host model that has nothing to do with tenancy and a central-plane read. BLOCKING

`c16266f` moves the horizon comparison to `ModelQueryBuilder.prototype.execQuery`
(`packages/sol/src/isolation/unpublished/statement_gate.ts:145`) and to the adapter's instance route
(`packages/sol/src/isolation/unpublished/tenant_adapter.ts:138`). The prototype is reached by
inheritance by **every** Lucid model in the process, sol's and the host's.

Nine lines above the new call, the same function states the principle it breaks
(`statement_gate.ts:127-128`): SCP-04's compare is read through `declaredPlane` and not `planeOf`
because "a model with no plane belongs to the host and not to sol, and refusing it here would break
every non-sol Lucid model in the process". `assertScopeWithinHorizon` carries no such skip: it asks
only whether a scope is current and expired.

At `1d4e5f1` the comparison lived in two places only: the `options.client` branch of
`modelConstructorClient` (`tenant_adapter.ts:177` at HEAD) and, for the per-tenant route, inside
`currentId({ seal: true })`. A model carrying a `connection` — which boot assigns to **every**
backoffice- and central-plane model — took the early return at `tenant_adapter.ts:181-183` with no
horizon read at all, and a host model that sol never routes never entered the adapter.

Routes a host takes, all of which worked at `1d4e5f1`:

- sol's guard opens `tenancy.run(tenant)` for the request; the default horizon is 300_000 ms
  (`src/scope/horizon.ts:32`); the request outlives it (a slow upstream, a large upload, a report);
  the host's exception handler then writes to or reads from **its own** `ErrorLog`/`Setting`/`Country`
  model, on its own connection, with no `static plane` and no tenant column. Refused.
- a queue job with `entry: 'job'` runs longer than the horizon and touches the host's own bookkeeping
  tables. Refused.
- anything reads the **central** plane inside the expired scope. Refused. This is the sharp one,
  because `TenantScopeExpiredException`'s own message says "Long work must re-enter through
  `tenancy.run`", and re-entering needs the tenant row, which is a central-plane model read. Sol's
  prescribed remedy is refused on the same route as the thing it is a remedy for, unless the host
  first leaves the scope.

**Reproduced**, no database, twice:

```
$ node .../scratchpad/probe-horizon-breadth.mjs
RESULT: the host's own query was REFUSED
    TenantScopeExpiredException: The tenant scope for "1111...1111" opened from a request outlived
    its validity horizon by 1ms and obtains no further connection. ...
reached the engine 0 time(s)
declared plane of the host model: undefined

$ node .../scratchpad/probe-horizon-central.mjs
SCP-04 on the central plane returns without comparing: true
--- central-plane read inside an expired scope: TenantScopeExpiredException
    reached the engine 0 time(s)
--- backoffice-plane read inside an expired scope: TenantScopeExpiredException
    reached the engine 0 time(s)
```

Both probes drive the real `installStatementGate` with a counting `execQuery` underneath, so "reached
the engine 0 times" is observed and not inferred. The baseline half is a reading rather than a run:
`git show 1d4e5f1:packages/sol/src/isolation/unpublished/statement_gate.ts | grep -c Horizon` is `0`,
and the patched body at that commit (lines 86-109) takes no branch at all for a client-less builder
whose model declares no plane.

The invariant's own text is what makes this a defect rather than a trade: SCP-01 is about a **tenant
scope's** validity, and the central plane "belongs to no tenant" by SCP-04's own words
(`tenant_adapter.ts:255-259`). Refusing a central-plane read, or a host model sol does not route,
because a tenant scope elsewhere on the stack has aged is a refusal with no invariant behind it.

A proportionate repair is available without weakening SCP-01: read `declaredPlane(builder.model)` for
the horizon as well, and compare only where the plane is `tenant` or `backoffice` — which is exactly
the asymmetry the gate already applies to SCP-04 eight lines earlier.

### 3. `b68932a`'s own claim is false, and the half it leaves out is ISO-05/ISO-06's RLS verification, which on the pass's own measurement is therefore empty on every host. BLOCKING

The commit says "a model that registers after boot is wired like one that registered before it", and
`packages/sol/src/models/unpublished/late_model_wiring_seam.ts:19-27` enumerates what a late model
loses as the routing plus ISO-12's relation filters. Boot reads the registry a **third** time, and
that read is not caught up:

- `packages/sol/src/boot/isolation_wiring.ts:132-136` — `deriveScopedRelations(registeredModels(), ...)`.
- `:182` — `await assertIsolationPreconditions(protectedRelations)`, which is ISO-06's choke and the
  only caller of `verifyRowScopeBackstop`. `check-rls-probe-choke.mjs` prints the count itself:
  `1 call(s) of assertIsolationPreconditions over 386 module(s)`.
- `:268-278` — `armLateModelWiring(...)` sets `connection`, `$adapter` and the relation hooks, and
  re-derives nothing.

The pass measured that there is **no import order a host can choose** that puts its models in the
registry before boot's loops (`late_model_wiring_seam.ts:14-18`, from
`application-TLzZVFOE.js:2617-2627` and `main-B2M1tZ4I.js:69-73`). Take that measurement at face value
and the consequence is that `protectedRelations` is **always** sol's own two chain relations and never
a host's, so the boot probe ISO-05 exists for asks the database about nothing a host declared, and
ISO-06's fail-closed refusal ("a plane declared and not applied is a refusal now",
`verify_row_scope_backstop.ts:260-268`) is a refusal over an empty subject.

Route: a host declares `invoices` on the shared plane per `06-isolation.md` section 6, as
`compose(BaseModel, PerTenantBackofficePlane)` with `tenantColumn`, `tenantNull` and `platformRead`;
it is imported from `start/models.ts`, which is the careful thing to do; boot derives two relations
and verifies two; the host's `invoices` has no `ENABLE ROW LEVEL SECURITY`, no `FORCE`, no tenant
policy, and nothing says so. ISO-12's hook is now installed (that is the repair, and it works), so the
only thing between tenant A and tenant B's invoices is a JavaScript `before:fetch` filter, which is
precisely the posture ISO-05 exists to stop a host from being in silently.

**Reproduced**, no database:

```
$ node .../scratchpad/probe-late-model-rls.mjs
schema-pg backoffice backstop = row-scope
boot derived 2 protected relation(s): ["tenant_audit_logs","worm_ledger"]
late wiring ran 1 time(s); $adapter = SOL_ADAPTER
a derivation run NOW yields 3: ["tenant_audit_logs","worm_ledger","invoices"]
boot's set contains "invoices": false
```

The protection table is read off the real `SchemaPgDriver`, and sol's two chain models are imported
exactly as `assertSolChainModelsRegistered()` requires, so the "2" is the real boot's number.

I grade this BLOCKING on the "insecure" limb rather than the "worse off" limb: the hole predates the
pass. What the pass did is make the code read as if the class were closed, with an enumeration in a
docblock that stops one reader short of the security control, next to a witness
(`base_models.spec.ts:385-392`) that registers a per-tenant shared-plane model after boot and asserts
`$adapter` and `connection` and nothing about the derivation. `b68932a` also lands the honest half of
this for the migration side (`registeredRelationPolicyCoverage()` plus a `RAISE NOTICE`), which makes
the asymmetry harder to defend: the migration now says what it covered and the boot still does not.

### 4. `withTenantRls`'s new refusal fires even when the caller supplies the `transactor` its own message tells them to supply. BLOCKING

`packages/sol/src/isolation/rls.ts:203-214` throws whenever
`sameTenantScope && options.connectionName !== undefined`. That test sits **above** `:215`, where
`options.transactor` is first consulted. Two consequences:

- A host that passed both options worked at `1d4e5f1`: the pair fell through to
  `const transactor = options.transactor ?? (await defaultTransactor(options.connectionName))`, the
  host's transactor was used and `connectionName` was simply unused. At HEAD the call throws a bare
  `Error` before any of that. The combination is not exotic: the published docblock for `transactor`
  (`rls.ts:102-107`) describes the two as one knob — "Defaults to the Lucid `db` service: the named
  connection, or the default one when `connectionName` is omitted".
- The refusal's own second remedy is unreachable. Its last sentence is "Drop connectionName to use the
  scope, or **pass your own transactor opened on that connection** if you mean to leave the scope's."
  A caller who does the second thing and keeps `connectionName` gets the identical refusal, for ever.

**Reproduced**, no database:

```
$ node .../scratchpad/probe-rls-transactor.mjs
--- transactor + connectionName (the refusal own remedy): REFUSED
    Error: @adonisjs-lasagna/sol: withTenantRls was given connectionName "reporting_replica" while a
    scope for tenant 1111...1111 is active. ...
    transactor used 0 time(s)
--- transactor alone: RAN, transactor used 1 time(s)
```

The witness (`scoped_transaction.spec.ts`, `finding 14: a named connection inside a same-tenant scope
is refused, not silently dropped`) passes no transactor, so it cannot see this. The repair is one
line: move the test inside `options.transactor === undefined`, which is also what the message means.

### 5. `wireLateModel` throws out of `registerModel` during module evaluation of the host's own model file, which is the exact harm its docblock says it avoids, and a host that was serving stops booting. NON-BLOCKING

`packages/sol/src/models/unpublished/late_model_wiring_seam.ts:70-73`:

> "It never throws. `registerModel` is called during module evaluation of a host's model file, so a
> throw here would surface as an import failure of the host's own model with sol's stack in it, and
> the states this could refuse are states boot's refusals already own".

The wiring boot arms (`isolation_wiring.ts:268-278`) calls `planeOf` and
`registerRelationScopeHooks([model])`; the latter calls `relationOf`
(`derive_protected_relations.ts:82-101`) and `tenantColumnOf` (`:111-122`). All three refuse by
throwing. And the states are **not** already owned by a boot refusal, for the reason this pass itself
measured: the host's model is registered after boot, so boot's loops never see it.

The two spellings that reach it are both ones this package's own docblocks record as compiling while
reading `undefined` (`plane.ts:24-30`, `derive_protected_relations.ts:129-134`).

**Reproduced**, no database, arming the seam with boot's own lambda:

```
$ node .../scratchpad/probe-registermodel-throws.mjs
--- a fully declared per-tenant shared-plane model: registerModel RETURNED
    booted=true $adapter={"marker":"SOL_ADAPTER"}
--- tenantColumn declared with no initializer (compiles, reads undefined): registerModel THREW out of the host's module evaluation
    Error: Model "Invoice2" declares `scope = 'per-tenant'` on the shared plane and no `tenantColumn`, read back as undefined. ...
--- plane declared with no initializer (compiles, reads undefined): registerModel THREW out of the host's module evaluation
    PlaneUndeclaredError: Model "Loose" declares no isolation plane, ...
```

At `1d4e5f1` both hosts started and served (unsafely: the model kept Lucid's adapter and no filter).
At HEAD the host's `app/models/invoice.ts` fails to import, so `warmUp()` or the first controller
import takes the process down, on a sol upgrade, with no release note and against a written promise.

I grade it NON-BLOCKING because the refusals are correct in content and recoverable by one
declaration, and because an earlier refusal is arguably the better posture. What is reportable is that
the posture was taken by accident: the docblock says the opposite, so nobody chose it, and the
one-line fix the docblock implies (`try { wiring?.(model) } catch { }`, or a deferred refusal) is not
obviously right either. This is a decision, and it is the user's.

### 6. `check-config-has-reader.mjs` goes green over a published config block that nothing reads, as soon as the block's name appears anywhere in `src` as a bare string or as a property of any object. NON-BLOCKING

`scripts/check-config-has-reader.mjs:125-145`. `readNamesOf` adds the name of **every** property
access expression, the head of **every** string literal, and **every** destructured key, in every
`.ts` under `src` outside five `NOT_READERS` files. "Block X has a reader" therefore means "the
identifier X occurs as a property name, a bare string, or a destructuring key somewhere in the
package", on any object at all.

**Planted the defect it exists to catch and watched it stay green.** Two plants, each one file plus the
floor bump the real commit would carry:

```
# plant: a published, optional block nothing reads, plus SUBJECT_FLOOR 36 -> 37
packages/sol/src/types/config.ts:576  +  wizardPalette?: { accent: string }
$ node scripts/check-config-has-reader.mjs ; echo exit=$?
packages/sol: 37 top-level config block(s), 365 reader file(s) walked, 3 declared with no reader
VIOLATION  MultitenancyConfig.wizardPalette is published and nothing in this package reads it. ...
exit=1

# plant A: add ONLY the bare name as a string, the shape `declinable: { flag: 'acknowledgeNoBackofficeBackstop' }`
# already has in this very file
packages/sol/src/isolation/plane_row_scope.ts  +  export const PLANTED_FIELD_NAMES = ['wizardPalette'] as const
$ node scripts/check-config-has-reader.mjs ; echo exit=$?
packages/sol: 37 top-level config block(s), 365 reader file(s) walked, 3 declared with no reader
check-config-has-reader: every published config block is read, or says why not
exit=0

# plant B: instead, a same-named property of an UNRELATED object
packages/sol/src/isolation/plane_row_scope.ts  +  const plantedUnrelated = { wizardPalette: 1 }
                                               +  export const PLANTED_READ = plantedUnrelated.wizardPalette
$ node scripts/check-config-has-reader.mjs ; echo exit=$?
check-config-has-reader: every published config block is read, or says why not
exit=0
```

This is not hypothetical. Of the 36 subject blocks, **two** are judged "read" today on exactly the
weak evidence of plant A and on nothing else: `acknowledgeNoBackofficeBackstop` and
`acknowledgeServingRoleOwnsAuditChain`. I enumerated every match per block with its kind
(`.../scratchpad/probe-config-reader-strength.mjs`):

```
== acknowledgeNoBackofficeBackstop: 3 match(es), kinds=string-literal, none looks like a config read
     src/isolation/plane_row_scope.ts:187 [string-literal] acknowledgeNoBackofficeBackstop
     src/isolation/unpublished/runtime_role_verdict.ts:69 [string-literal]
     src/isolation/unpublished/runtime_role_verdict.ts:89 [string-literal]
== acknowledgeServingRoleOwnsAuditChain: 2 match(es), kinds=string-literal
== baseDomain: 2 match(es), kinds=destructure
```

Those two **are** really read, at `runtime_role_verdict.ts:547,550` and
`verify_row_scope_backstop.ts:297`, by `config[finding.flag]` and `config[flag]` — element accesses
whose argument is not a string literal, which `readNamesOf` cannot see at all. So the gate's verdict
is right by coincidence and its stated guarantee is already resting on nothing for 2 of 36 blocks. The
gate's own docblock says the hard part is knowing that *validating* a block is not *reading* it; the
larger hole is that *naming* a block is counted as reading it.

No host is harmed today, hence NON-BLOCKING. What it costs is the gate's purpose: the next published
R4 block ships green if its name appears in any vocabulary, diagnostic or unrelated object — and this
package names config fields in closed unions as a matter of style.

### 7. `check-rls-probe-choke.mjs` rule 9 counts calls, not reachability, so the control it was written for can be disarmed for a host class by a `return` above it. NON-BLOCKING

Rule 9 (`scripts/check-rls-probe-choke.mjs:706-736`) asks for exactly one top-level, un-nested,
one-argument call of `installStatementGate` in the module that calls the choke. It is reachable and it
works: deleting the call is red (measured, `rule 9: ... calls installStatementGate 0 time(s)`, exit 1),
and the suite catches it too (the `base_models.spec.ts` assertion added by this pass goes red, 6
failures over the floor).

What neither sees is an early `return` placed above it, which disarms, in one line and for the host
class the condition names, ISO-06's precondition choke, ISO-12's relation hooks, SCP-04's and SCP-05's
per-statement install, the ceiling derivation, both adapter loops and the late-wiring seam:

```
packages/sol/src/boot/isolation_wiring.ts:180  +  if (config.isolation?.driver === 'sqlite-memory') return
$ node scripts/check-rls-probe-choke.mjs          -> exit 0, "ISO-06's choke holds over 1 package(s)"
$ npm test                                        -> sol test harness: 610 tests, 605 passed, 5 failed.
```

Gate green, suite at its exact floor. I tried the same with the production drivers and the suite
caught both, which is the honest limit of this finding: `if (choice === 'schema-pg') return` gives 7
failures, and `if (choice === 'database-pg' || choice === 'rowscope-pg') return` gives 6. So the one
instance that is invisible to everything is `sqlite-memory`, which is a development topology.

Reportable because this is finding 8 of the previous round one spelling along: the rule closes "delete
the call" and leaves "make the call unreachable", and the suite's coverage of the remaining spellings
is incidental (for `database-pg`/`rowscope-pg` what went red was `finding 10: a statement inside an
EXPIRED scope...`, a test about something else entirely). Rules 7 and 8 have the same shape and the
same hole.

### 8. The ceiling warning's claim that a shed is in progress can revert to a lie in silence. NON-BLOCKING

`packages/sol/src/isolation/unpublished/connection_lru.ts:279` now asks `#victim(true)` so that the
message's "one shed in progress, so the next admission should find room" matches what `evictIfNeeded`
will actually do; its own comment says this makes it "a fact rather than a guess". Nothing witnesses
it: `grep -rn "one shed in progress\|none evictable" packages/sol/tests/ scripts/` returns nothing,
and the new warm-pool case asserts `closed.length` and `warm.size` only. Reverting `:279` to
`#victim()` restores the pre-repair diagnostic — "none evictable" printed while a shed is closing a
connection — with no gate and no test red. Operator-facing text only, hence NON-BLOCKING; reported
because it is a one-character regression away and the commit calls it a fact.

## Arguments I RETRACTED

1. **"The three debt-declared config blocks harm a host."** I set out to argue that `schemaCacheTtl`
   and `maintenanceSchedule`, required and written into every host by the stub, are worse than
   deleted. I could not get there. Nothing reads them, nothing validates them except two bounds rows,
   and `config-readers.ledger.json` carries both `why` and `removedWhen` for each. The measurable harm
   is an operator tuning a number that does nothing — real, but it is the R4 the ledger declares, not
   a new one, and deleting a required field at the end of a repair pass would break the config file
   sol itself wrote. The user's decision of 2026-11-06 is the better of the two available answers and
   I cannot build a host that is injured by it.
2. **"Deleting `impersonation` and `compliance` breaks a host whose config still names them, and
   nothing in the repository would catch sol's own stub naming a deleted key."** Half wrong and the
   important half is wrong. I planted both keys back into `stubs/config/multitenancy.stub` and
   `check-stubs-render.mjs` rule 4 caught it with the exact message a host would get: `renders a file
   the host cannot compile. Line 29, TS2353: Object literal may only specify known properties, and
   'impersonation' does not exist in type 'MultitenancyConfig'` (exit 1). The gate compiles the
   **config** stub too, not only migrations. And at runtime an extra key is inert, since nothing reads
   or validates it any more. This is the deletion done properly.
3. **"The audit chain cannot be written once a scope passes its horizon, so sol loses the record of
   the incident."** I built this for a while on finding 2. It is false:
   `audit_log_service.ts:184` writes through `client.rawQuery(...)`, not a `ModelQueryBuilder`, so the
   new `execQuery` patch does not touch the append. The audit **reads** are affected, which is a
   nuisance and not a loss of record.
4. **"`registerModel` now forces `Model.boot()` at module-evaluation time, so a column added to a
   shared base model afterwards is lost from the child's snapshot."** The forced boot is real
   (`relationOf` calls `model.boot()`; a probe shows `before registerModel: booted=undefined` /
   `after registerModel: booted=true`). The consequence is not: applying a single `@column` boots the
   model at class-definition time, so every real Lucid model is already booted long before
   `registerModel` is reached, and my A/B probe measured the same answer for both orders (`child knows
   auditedAt = false` in each). Only a model with no decorators at all is affected, and it has nothing
   to lose.
5. **"Branding `trx.knexClient.client` marks the base connection's client, so one tenant's scope
   stamps every query on that connection."** This was my best shot at the knex-level brand and the
   dependency refutes it. `knex/lib/execution/transaction.js:342-343` is
   `const trxClient = Object.create(client.constructor.prototype)`, a distinct object per transaction;
   `builder-interface-augmenter.js:76` is `this.client = transaction.client`; and `@adonisjs/lucid`
   `orm/query_builder/index.js:615-617` is
   `useTransaction(t) { this.knexQuery.transacting(t.knexClient) }`. Every link the repair claims is
   there in knex 3.3.0 and Lucid 22.4.2, measured in the installed tree.
6. **"The per-statement compare's new knex-first order reintroduces the hole in a narrower shape."**
   Planted it (preferred `direct` over `retargeted`) and the suite killed it: `a transaction attached
   by the REAL useTransaction route is refused`, 6 failures.
7. **"The pivot insert gate now refuses a host's own `db.insertQuery()`."** It does not: the compare
   runs only when the client is a transaction **and** `scopeOfClient` reads a brand, so an unbranded
   host transaction and a plain connection are both skipped, exactly as the docblock says.
8. **"The ceiling's new grace-ignoring shed can close a connection under an unleased in-flight
   statement."** I believe this is a real new failure mode — `#victim(true)` honours leases but not
   the grace window, and `leaseTenantConnection` is taken only by the scope door, so a tenant
   migration or a warm-pool action holds no lease — but I could not reproduce it without a database
   and a second process, and at `1d4e5f1` the same host got a permanent wall instead. On the measured
   evidence the repair is a net gain, so I withdraw it as a finding and leave it below as something I
   could not reach.
9. **"`check-departed-relations.mjs`'s new scanner is still blind to the spelling the stubs use."**
   Planted `ALTER TABLE <schema>.tenant_plans` into `enable_rls_backoffice_isolation.stub` and it went
   red by line and by name: `stubs/migrations/enable_rls_backoffice_isolation.stub:46 names
   "tenant_plans", which left with @adonisjs-lasagna/quotas` (exit 1). The reader does what it says.
10. **"The four other new witnesses do not witness."** Planted each control one at a time and every
    one died with exactly one new failure above the floor, which I attributed by name: horizon in the
    gate -> `finding 10: a statement inside an EXPIRED scope...`; horizon in `queryForInstance` ->
    `finding 10: an instance WRITE past the horizon...`; the knex brand -> `a transaction attached by
    the REAL useTransaction route is refused`; the pivot compare -> `finding 9: a pivot insert on a
    FOREIGN branded transaction is refused`; the `connectionName` refusal -> `finding 14: ...`;
    finding 18's `active !== undefined` -> `finding 18: ...`; `wireLateModel(model)` -> `a model
    registered before boot comes back already hooked` (7 failures); the ceiling's `chosen` gate ->
    two ceiling cases (7 failures); the LRU's `#victim(overCeiling)` -> `a WARM pool at the ceiling
    still sheds...`. Ten plants, ten dead. The witness problem in this pass is narrower than the
    briefing's prior suggests and is concentrated in the **inputs** a witness chooses (finding 1)
    rather than in its oracles.
11. **"`check-stubs-render.mjs` prints a violation and exits 0."** My own trap-9 error: I read the
    gate through `| tail -8` and reported the pipe's status. Re-run without a pipe, it is exit 1.
    Noted because the briefing lists it and I still did it.

## What I could not reach

- The grace-ignoring shed at the ceiling closing a connection under an unleased in-flight statement (a
  `tenant:migrate` or a warm-pool action holds no lease). Needs a real pool and a second process.
- Whether `node ace migration:run`, `node ace configure` and a seeder boot far enough to arm the
  late-wiring seam, and in what order relative to the host's model imports. I read the framework for
  `app.start()`/`warmUp()` but not the ace command paths.
- The real end-to-end consequence of finding 2 on a booted AdonisJS app with sol's guard middleware,
  rather than the gate driven directly.
- Whether a relation hook installed by `registerModel` during module evaluation of a model with no
  `@column` at all can land on an inherited `$hooks` instance. My probe showed `NoDecorators` had no
  own `$hooks` before and did after, because `relationOf` boots it first, so the dangerous window
  closes by luck rather than by design; I could not construct a model that reaches `before()`
  unbooted.
- `npm run check` in full and the 15 campaigns: I ran only the four gates under attack plus the suite,
  to keep the plant/restore cycle honest.
