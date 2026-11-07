# Closing round over `f19aa7f` — LENS 2

**Focus:** root 2 of the pass. ISO-05 and ISO-06 verified sol's own two chain relations and never a
host's, and the fix moved the choke from provider `boot` to provider `ready`.

**Worktree:** `C:\lasagna-round\lens2`, detached at `e520c5a`. `node` is
`C:\Users\abdou\.nvm\versions\node\v24.15.0\bin\node.exe`, v24.15.0, asked of the process rather than
assumed.

**Baseline, read before and after every plant:** `sol test harness: 617 tests, 612 passed, 5 failed.`
No sixth name appeared on any of the seven full suite runs I made. The five names were the five
`isolation_provider_wiring.spec.ts` titles every time.

**Reproduction scripts** are in `C:\lasagna-round\lens2\.tmp-lens2\` (gitignored by `.tmp-*/`). They
need no database and each is one `node <file>.mjs` from that directory.

**The lifecycle claim the commit rests on is TRUE and I verified it three ways.**
`@adonisjs/application@9.1.0`'s `warmUp()` is `providersManager.start()`, then the `starting` hooks,
then the preload imports (`build/application-TLzZVFOE.js:2587-2601`); `start(callback)` awaits
`warmUp()`, then `callback(this)`, then `providersManager.ready()` (`:2617-2647`). A bare-function
preload is given **every** known environment by `RcFileParser` (`:1072-1081`), so this holds under
`console` too, which I ran end to end. The HTTP listen happens inside the start callback
(`@adonisjs/core`'s `main-B2M1tZ4I.js:284-313`), and `#listen` resolves on the `listening` event with
`server.handle` already bound. So the window is real and `ready` is where the registry first exists.

---

## 1. FINDINGS

### Finding 1 — "the refusal still takes the process down" is FALSE on the shipped host shape: the process keeps listening and serving for ever. BLOCKING

**The claim under test**, from `isolation_wiring.ts:317-324` and from the commit message: "A request
arriving between the listen and this await meets an unverified relation. That window is milliseconds
on a cold process and the refusal still takes the process down, since a throw here rejects
`app.start()`, so an operator meets it in CI and staging exactly as before."

The first half is true and worse than stated (Finding 5). The second half is false, and the reason is
that the rejection arrives **after** a listening socket exists.

**Route, as a sequence of calls a host makes:**

1. `node bin/server.js` → `new Ignitor(...).httpServer().start()`
2. `app.init()`; `app.boot()` → sol's provider `boot()` → `isolationWiring.boot` (no precondition any
   more)
3. `app.start(cb)` → `warmUp()` → `providersManager.start()`, `starting` hooks, preload imports
4. `cb()`: `server.boot()`, `createServer(server.handle)`, `#listen(httpServer)` → **the process is
   now accepting connections and dispatching them through the full router**
5. `cb()` returns → `providersManager.ready()` → `isolationWiring.ready` →
   `assertIsolationPreconditions` → `IsolationConfigException`
6. `app.start()` rejects. The AdonisJS starter kit's `bin/server.ts` ends with
   `.catch((error) => { process.exitCode = 1; prettyPrintError(error) })`
7. `process.exitCode = 1` **does not exit**. The listening socket is an active libuv handle, so the
   event loop never drains. Nothing in AdonisJS closes that socket on a `ready()` rejection:
   `HttpServerProcess.#monitorAppAndServer` closes it from `app.terminating(...)`, and nothing calls
   `app.terminate()` on this path. The process serves traffic indefinitely with ISO-05 and ISO-06
   never having run.

**Files and lines:**
- `packages/sol/src/boot/isolation_wiring.ts:317-324` (the claim), `:326-330` (the stronger shape,
  named and declined), `:344-349` (the derivation and the throwing call)
- `packages/sol/src/providers/sol_provider.ts:63-65` (the dispatch that rejects)
- `node_modules/@adonisjs/application/build/application-TLzZVFOE.js:2636` (`await
  this.#providersManager.ready()` — the line the rejection comes from; `#state` never reaches
  `"ready"`, so `app.isReady` stays `false` for the life of the process)
- `node_modules/@adonisjs/core/build/main-B2M1tZ4I.js:284-313` (listen inside the start callback)

**REPRODUCED**, with the real `@adonisjs/application` lifecycle and a provider that refuses in
`ready()` the way the choke does:

```
cd C:\lasagna-round\lens2\.tmp-lens2 && node repro_window.mjs
```

```
[lifecycle] init done
[provider] boot ran (no isolation precondition here any more)
[lifecycle] boot done (provider boot has run)
[provider] start ran
[lifecycle] LISTENING on 39411 (start callback still running)
[lifecycle] request inside the window answered 200 "served while unverified"
[provider] ready ran -> refusing, the way assertIsolationPreconditions does
[lifecycle] app.start() REJECTED: multitenancy: relation "invoices" declares the shared plane ...
[lifecycle] after the catch: app.isReady=false process.exitCode=1
[lifecycle] post-refusal request #1 answered 200
[lifecycle] post-refusal request #2 answered 200
[lifecycle] post-refusal request #3 answered 200
[lifecycle] server still listening: true
[lifecycle] still alive after 1500ms with exitCode=1: true
[lifecycle] handles keeping the loop open: 3
VERDICT: process did NOT exit; socket served 4 requests, of which 3 AFTER the refusal.
```

**The contrast that pins the cause**, `node repro_no_catch.mjs`: with **no** `.catch` on
`app.start()`, Node's default unhandled-rejection posture does exit the process —
`[exit] process exiting with code 1` before any post-refusal request. So the commit's claim is true
of a host that handles nothing and false of the host shape AdonisJS ships. A host is punished for
having the `.catch`.

**Three things make this worse than a bad exit code, all measured:**

a. **Nothing in the request path consults the app's lifecycle state.** `grep -rn "isReady"` over
   `@adonisjs/http-server/build` returns nothing, and the single hit in `@adonisjs/core` is the ace
   `loading` hook (`main-B2M1tZ4I.js:70`). There is no readiness gate between `listen` and the
   router.

b. **`/readyz` answers 200 throughout.** `multitenancyRoutes()` mounts `/livez`, `/readyz`, `/healthz`
   (`packages/sol/src/health/routes.ts:78-81`). `readyz` is `HealthService.readiness()`
   (`health_service.ts:174-199`), which folds the 15 `builtInChecks`
   (`built_in_checks.ts:38-53`). **None of them reads whether ISO-05/ISO-06 ran**: the only reader of
   `protectedSetReport()` anywhere in `src/` is `health/unpublished/metrics_collector.ts`. So under
   Kubernetes the pod reports ready and is kept in rotation while serving unverified tenant
   relations.

c. **The installers after sol lose their `ready()` entirely.** `sol_provider.ts:63-65` is a
   sequential `for ... await`, and `isolationWiring` is second in `INSTALLERS`
   (`boot/installers.ts:36-48`). A throw there means `resolutionWiring.ready` never runs, so
   `wireResolutionCacheInvalidation` is never armed (`resolution_wiring.ts:79-87`) — the tenant
   resolution cache is never invalidated for the life of a process that is still serving — and
   `schedulerWiring.ready` never starts `TenantSchedulerService` (`scheduler_wiring.ts:27-34`).
   `ProvidersManager.ready` also never reaches its `this.#providers = []`.

**Why BLOCKING:** the state ISO-06 exists to refuse is exactly the state the host ends up serving
traffic in, indefinitely, reporting itself ready, with two other installers half-wired. Before
`f19aa7f` the same throw came out of `app.boot()`, before any socket existed, and the `.catch` then
genuinely ended the process because no handle held the loop open.

---

### Finding 2 — a host cannot run the migration the refusal tells it to run: `node ace migration:run` is refused in provider `ready` for the relation that migration is about to create. BLOCKING

This is the "a control whose scope widened and now refuses something that worked" class the briefing
says has bitten in all three rounds, landing inside root 2.

**Route, as a sequence of calls a host makes:**

1. A `schema-pg` host has the shared-plane backstop applied — which `ISO-09`'s default install makes
   every fresh host do, since `configure.ts` puts `enable_rls_backoffice_isolation` into the plan
   unasked. `armedPlanes` therefore contains `backoffice`.
2. The host adds a per-tenant shared-plane model, `static plane = 'backoffice'`,
   `static scope = 'per-tenant'`, `static table = 'receipts'`, and registers it from
   `start/models.ts`, which `src/models/registry.ts:106` calls "the careful thing to do".
3. The host writes the migration that creates `receipts` **and its RLS policy**, which is what the
   refusal text itself prescribes.
4. `node ace migration:run`. `migration:run` declares `options.startApp: true`
   (`@adonisjs/lucid/build/commands/commands.json`), so `AceProcess`'s `kernel.loading` hook runs
   `await app.boot(); await app.start(() => {})`
   (`@adonisjs/core/build/main-B2M1tZ4I.js:69-73`).
5. `warmUp()` imports the preloads, so `Receipt` is in `registeredModels()` by `ready`.
6. `isolationWiring.ready` derives it, the catalog probe cannot find `receipts` because the migration
   that creates it is the one being run, and `assertRowScopeRlsPresent` throws `not-found`.
7. `kernel.loading` rejects out of `Kernel.find()`
   (`@adonisjs/ace/build/index.js:2598`), `#execMain` catches it, sets `exitCode = 1` and renders the
   error (`:2313-2316`). **The command's `run()` never executes. The migration never runs.**

The operator's only way out is to comment the model out of `start/models.ts`, migrate, and put it
back.

**The refusal is NOT covered by the `console` deferral, and that is the defect.**
`deferRefusalsToDoctorIn` returns `true` for `console` and its own docblock says a console process
does not refuse because that "is the only way the migration that repairs it can run"
(`verify_row_scope_backstop.ts:108-110`, `:154-166`). The sibling assertion one block up, at `:202`, **is** routed
through it:

```ts
try { assertRowScopeTablesDeclared(relations, armedPlanes) }
catch (error) { if (!deferring || !(error instanceof IsolationConfigException)) throw error
                refuseOrDefer(error.message) }
```

and the probe loop below it, `:239-256`, is not:

```ts
for (const group of groups.values()) {
  const report = await catalog.probe(...)
  assertRowScopeRlsPresent(report, group.rows)   // raw throw, no refuseOrDefer, no try/catch
}
```

**Files and lines:**
- `packages/sol/src/isolation/unpublished/verify_row_scope_backstop.ts:239-256` (the undeferred throw; `assertRowScopeRlsPresent` at `:255`)
- `packages/sol/src/isolation/rls_boot_probe.ts:627-650` (`assertRowScopeRlsPresent`; the `not-found`
  arm throws at `:636`)
- `packages/sol/src/isolation/rls_boot_probe.ts:510-514` (`not-found` "answered by construction")
- `packages/sol/src/boot/isolation_wiring.ts:297` (`async ready`), `:344-349` (the choke now in `ready`)

**REPRODUCED in three parts, no database.**

(a) The subject differential, `node repro_migration_deadlock.mjs`:

```
provider boot (pre-f19aa7f subject): derived 2 -> tenant_audit_logs, worm_ledger
provider ready (f19aa7f subject): derived 3 -> tenant_audit_logs, worm_ledger, receipts
armed, boot subject : tenant_audit_logs, worm_ledger
armed, ready subject: tenant_audit_logs, worm_ledger, receipts
provider boot (pre-f19aa7f): PASSED, the command would run
provider ready (f19aa7f): REFUSED -> IsolationConfigException
    Relation "receipts" is derived as per-tenant on the "backoffice" plane by model Receipt,
    and the RLS catalog probe did not find it. ...
```

(b) The deferral does not cover it, `node repro_console_deferral_hole.mjs`, driving the real
`verifyRowScopeBackstop` with a ledger that says the backstop is applied:

```
deferRefusalsToDoctorIn('console') = true
deferRefusalsToDoctorIn('web')     = false
--- environment: console ---
RESULT: THREW IsolationConfigException
   Relation "receipts" is derived as per-tenant on the "backoffice" plane ... did not find it...
  warnings emitted before the throw: 0
--- environment: web ---
RESULT: THREW IsolationConfigException
```

Identical in both environments. Zero warnings. The deferral that exists so the repair can run does
not reach the refusal that blocks the repair.

**One more detail, which says the author was thinking about this case and stopped one block short.**
The comment immediately above the probe loop, at `verify_row_scope_backstop.ts:234-238`, reads: "It is
reachable now in an `ace` command, where there is nothing to probe with and nothing to report, so the
deferred warning is the whole of what that process can say." That sentence is about the
`catalog === 'none'` arm, which **is** deferred. The `else` branch it introduces, one line below, is
the one an `ace` command on a PostgreSQL host actually takes, and that one is not.


(c) The model really is registered by `ready` under `console`, which is the one link I could have got
wrong. `node repro_console_registry.mjs`, with the real `Application` in the `console` environment and
a bare-function preload standing in for `start/models.ts`:

```
environment = console
[provider boot ] registeredModels() = <none>
[provider start] registeredModels() = <none>
[preload] start/models.ts imported, Receipt registered
[provider ready] registeredModels() = Receipt
state after start = ready
```

**Why BLOCKING:** the ordinary day-2 workflow of this package's headline topology — add a per-tenant
shared-plane model, write its migration, run it — is refused, and the refusal's own text names the
command it has just made impossible. The same applies to `tenant:migrate`, `migration:fresh`,
`db:seed` and every other `startApp: true` command. This was unreachable before `f19aa7f`, because
`boot`'s subject was sol's own two relations and the backstop migration creates both of them together
with its ledger row.

---

### Finding 3 — sol's whole provider lifecycle dispatch is deletable in silence: the choke gate stays green, the suite stays at its exact declared floor, `npm run check` exits 0 at 26 guards, and the typecheck is clean. BLOCKING

This is the class the pass itself names twice ("TWO GATES REPORTED GREEN OVER THEIR OWN SUBJECT",
"one early `return` above `installStatementGate(drivers)` left all three green with every
per-statement control disarmed and the suite at its exact declared floor"). The pass closed it at the
call-site level inside `isolation_wiring.ts` with the `skippable` rule. One level up, in the file that
is the only caller of the method the choke was just moved into, it is wide open.

**Route:** a later wave edits `packages/sol/src/providers/sol_provider.ts:63-65` and the ready-phase
dispatch stops dispatching. ISO-05 and ISO-06 never run on any entry point.

**Plant:**

```ts
  async ready() {
    // PLANT: the ready-phase dispatch is disarmed, so ISO-05 and ISO-06 never run.
    for (const installer of INSTALLERS) void installer.ready
  }
```

**REPRODUCED. Measured with the plant in place:**

| command | result |
|---|---|
| `node scripts/check-rls-probe-choke.mjs` | `check-rls-probe-choke: ISO-06's choke holds over 1 package(s)`, exit **0** |
| `npm test` (from `packages/sol`) | `sol test harness: 617 tests, 612 passed, 5 failed.` — the exact floor, the same five names |
| `npx tsc --noEmit` | exit **0** |
| `node scripts/check-carried-diff.mjs` | FAIL (1), rule 6: "the body ... is not the one wave 2 landed and no wave declares the change" |
| `npm run check` | `check: OK - 26 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada`, exit **0** |

The one red is a **byte ledger noticing the file changed**, not a control reading behaviour, and the
gate's own message tells you how to clear it. I cleared it: I added the row the gate asked for to
`design/sol-build/wave-edits.json` — which is what every legitimate edit does, and what this very
pass did for two files — and re-ran:

```
rule 6  landed state: 204 landing row(s) are the body wave 2 landed at 42441a6,
        and 76 declare a later wave's edit, held both ways
CARRIED_EXIT=0
```

With the edit declared, the whole cadence is green and ISO-05 and ISO-06 do not run.

**It is not confined to `ready`, and it is not confined to the dispatch.** I planted the same disarm
on the other two phases and on the installer array itself, reading the harness line each time:

| plant | harness line |
|---|---|
| `boot` dispatch disarmed (`void installer.boot`) | `617 tests, 612 passed, 5 failed.` |
| `start` dispatch disarmed (`void installer.start`) | `617 tests, 612 passed, 5 failed.` |
| `isolationWiring` removed from `INSTALLERS` entirely | `617 tests, 612 passed, 5 failed.` |

The last one removes the model-to-connection assignment, the unified adapter wiring,
`installStatementGate`, `registerRelationScopeHooksFromRegistry`, `armLateModelWiring`, the derived
connection ceiling **and** the ISO-05/ISO-06 choke, and `check-rls-probe-choke` still printed
`ISO-06's choke holds over 1 package(s)` at exit 0.

**Why nothing sees it:** `grep -rln "sol_provider\|SolProvider" tests/` returns exactly one file,
`tests/@guarantees/isolation/unit/isolation_provider_wiring.spec.ts`, and all six of its tests drive
`register()` for `assertSingleKernel` (lines 138, 149, 159, 182, 194, 207). **No spec anywhere calls
the provider's `boot()`, `start()` or `ready()`.** Rules 2, 8 and 9 of `check-rls-probe-choke.mjs`
read `isolation_wiring.ts` and nothing else, so they verify the choke's position inside a method whose
name they pin and whose invocation nobody checks.

**What the gate DOES hold, so the report is fair.** Renaming `isolationWiring.ready` to `bootLate` is
caught cleanly:

```
ISO-06 rule 2: src/boot/isolation_wiring.ts:349 calls assertIsolationPreconditions inside
bootLate and not inside ready. It has to run in the phase that can SEE the host's models...
check-rls-probe-choke: 1 violation(s) over 1 package(s)
```

So rule 2 holds the method NAME and the argument. What no control holds is that the method is ever
called.

**Why BLOCKING:** `00-foundation.md`'s own rule is that a guard nobody has watched fail is not a
guard, and the pass's own finding-6 repair text says "the thing nobody watched was not the filter but
the fact that anything installs it". That is still true of the dispatch, and the move to `ready` is
what makes it invisible: `ready` is a phase in which sol does only this one verification plus two
`void`ed warm-ups, so disarming it has no other observable effect at all.

**All four plants were restored with `git checkout --`, `git status --short` is empty, `git diff
--stat` is empty, `npm test` re-reads `617 tests, 612 passed, 5 failed.` with the same five names, and
`check-rls-probe-choke` and `check-carried-diff` both print OK at exit 0.** I ran that verification
after every individual restore and once more at the end.

---

### Finding 4 — the verification's subject is still incomplete for the host shape AdonisJS itself recommends: a model imported lazily by a controller registers after `ready` and is never verified. NON-BLOCKING

The move to `ready` makes the choke's subject the models imported **by the end of warmUp**. A model
imported lazily — `router.get('/x', [() => import('#controllers/invoices_controller')])`, which is
AdonisJS's own recommended route shape and which the pass's own seam docblock calls "the AdonisJS 6
default" (`late_model_wiring_seam.ts:9-13`) — registers long after `ready`, and nothing re-runs the
derivation.

`armLateModelWiring` covers such a model for routing and for ISO-12's filters
(`late_model_wiring_seam.ts:56-68`, `isolation_wiring.ts:250-284`) and **not** for ISO-05/ISO-06.
There is no second call of `assertIsolationPreconditions` anywhere —
`check-rls-probe-choke.mjs` reports "1 call(s) of assertIsolationPreconditions over 386 module(s)",
by design.

**REPRODUCED**, same script, after the `ready` line above:

```
[provider ready] registeredModels() = Receipt
state after start = ready
[lazy controller] Invoice registered, long after ready
[after ready, lazy import] registeredModels() = Receipt, Invoice
```

`Receipt` was verified. `Invoice` was not, and the boot that passed says ISO-06 verified the host.
That is the same sentence the commit message uses about what it fixed, surviving for the other import
shape.

**NON-BLOCKING** because no host is newly harmed: this is the pre-existing hole narrowed rather than
closed. It matters because the two shapes are mutually exclusive and each gets one of the two
defects: a host that imports eagerly from `start/models.ts` gets Finding 2, and a host that imports
lazily gets this. The stronger shape the commit names and declines — arm the derivation and run it
from the first tenant connection — closes both, since a lazily imported model cannot be queried
before the path that resolves a tenant connection has run.

---

### Finding 5 — the window is not "milliseconds": it is four or more serial database round trips, bounded above by knex's 60-second default acquire timeout, and it is widest exactly when the refusal is likeliest. NON-BLOCKING on its own, and it is what sets Finding 1's exposure

`isolation_wiring.ts:317-324` calls the window "milliseconds on a cold process". Counting the serial
`rawQuery` calls between the listen and the first point at which the choke can refuse:

1. `readAppliedMigrations` — **2** round trips, the `information_schema.tables` existence read and the
   `adonis_schema` select (`derive_protected_relations.ts:300-325`). On a cold process the first of
   these is also where the pool establishes its first PostgreSQL connection: TCP, TLS, startup and
   auth.
2. `probeRlsCatalog` per group — **2** more, `CATALOG_SQL` then `HELD_ROLES_SQL`
   (`rls_boot_probe.ts:739`, `:745`).

So four serial round trips plus a cold connection before `assertRowScopeRlsPresent` can fire, and
after it `probePlaneFunctions` (`:1411`), `probeTenantKeys` (`:1057`) and
`probeRuntimeRoleShape` (`:882`) each add one or more per plane.

The upper bound is the part that matters. `readAppliedMigrations` deliberately lets a failed read
throw rather than returning an empty set, and knex's acquire timeout defaults to
**`DEFAULT_ACQUIRE_TIMEOUT = 60000`** (`node_modules/knex/lib/client.js:253`), with nothing in sol's
`config/multitenancy.stub` or in its `stubs/config/` lowering it. On a host whose database is down,
restarting, or saturated at the moment the process starts, the sequence is: listen, serve traffic for
up to a minute, then throw, then — per Finding 1 — keep serving for ever. Before `f19aa7f` the same
wait happened in `boot`, where it delayed the listen and no request was served.

`applyDerivedConnectionCeiling` is still in `boot` and only **warns** when its read fails, so a down
database does not stop `boot` and the window is reached on exactly the hosts where it is widest.

I did not reproduce the 60-second bound: `pg` is not installed in this tree, so there is no real
driver to drive. The round-trip count and the timeout constant are both read from source.

---

## 2. ARGUMENTS I RETRACTED

1. **"ISO-05's warnings are silently dropped now that the choke runs in `ready`."** My reasoning was
   that `warnWhenBooted` goes through `app.booted(handler)` (`boot/installer.ts:70-82`), which adds to
   the `"booted"` hook list — and `boot()` runs *and clears* that list (`application-TLzZVFOE.js:2528-2532`)
   long before `ready`. So the handler would be added to a dead list. **Measured false.**
   `app.booted` is `if (this.isBooted) await handler(this); else this.#hooks.add(...)` (`:2548`), and
   `isBooted` is `#state !== "created" && #state !== "initiated"` (`:2057-2059`), which is true at
   `warmed`. The warning is emitted inline. Dropped. The same reading also means the two
   `void ctx.app.booted(...)` calls at the end of `ready` now run inline rather than deferred, which
   is harmless because both are `void`ed and both swallow their own errors.

2. **"`node ace codegen` loses the control, which is a control silently lost on an entry point."**
   `codegen` is the one AdonisJS entry point that genuinely never reaches `ready`: it does
   `app.setMode("warmup"); await app.boot(); await app.warmUp()`
   (`@adonisjs/core/build/commands/codegen.js:66-70`), and `app.start()` throws outright in that mode
   (`application-TLzZVFOE.js:2618`). So ISO-05/ISO-06 ran there before `f19aa7f` and do not now.
   **Dropped as a finding**: `codegen` emits route types, serves nothing and touches no tenant data,
   and the change strictly *helps* it, since the old arrangement made a type-generation step depend on
   a reachable PostgreSQL. I record it because I was told to hunt for this shape and this is the
   honest answer.

3. **"Some `startApp: false` command loses the check."** I enumerated every command sol ships
   (`src/commands/commands.json`) and every command in `@adonisjs/lucid` and `@adonisjs/queue`. Every
   one that could touch a tenant relation declares `startApp: true`, including `queue:work`
   (`startApp: true, staysAlive: true`) and `tenant:repl`. A command without `startApp` never reaches
   `app.boot()` either, so it never had the check. Nothing is lost on this route. Dropped.

4. **"The queue worker and `tenant:exec` are a hole this commit opened."** `AceProcess` creates the app
   with `createApp("console")` and only switches to `repl` for `commandName === "repl"`
   (`main-B2M1tZ4I.js:56,70-71`), so `queue:work` and `tenant:exec` run under `console`, where
   `deferRefusalsToDoctorIn` turns the plane-level refusals into warnings. I confirmed with
   `node repro_console_unarmed.mjs` that `web` refuses at the unarmed plane and `console` proceeds past
   it. So a long-running worker and an arbitrary-code-execution command boot on a posture the web
   process refuses, and neither is the repair tool the deferral was written for. **Retracted as a
   finding of this pass**, because `verify_row_scope_backstop.ts` is not in `f19aa7f`'s 41 files and
   the deferral predates it. It is worth the user's attention only as the thing this commit *widened*:
   the deferral used to let through refusals about sol's own two relations and now lets through
   refusals about the host's whole shared-plane registry.

5. **"Moving the choke back to `boot` keeps the gate green, so the pin is decorative."** Measured
   false. Renaming the host method makes rule 2 go red with a precise message naming the line, the
   wrong host and the reason. The pin is real; what it does not cover is invocation (Finding 3).

6. **"`check-carried-diff` catches the disarmed dispatch, so Finding 3 is not a hole."** I believed
   this for one run. Measured false: I added the row the gate's own message asks for to
   `wave-edits.json` and the gate went to `CARRIED_EXIT=0` with the control still disarmed. A byte
   ledger that any declared edit clears is not a behavioural control.

7. **"AdonisJS closes the HTTP server when `app.start()` rejects."** I expected
   `HttpServerProcess` to have a failure path. It does not: the only close is from
   `app.terminating(...)` inside `#monitorAppAndServer`, and nothing on the rejection path calls
   `app.terminate()`. Confirmed by reading and by the reproduction, where `httpServer.listening` is
   still `true` and `process._getActiveHandles().length` is 3 after the refusal.

8. **"`/readyz` will fail during the window, so a load balancer protects the host."** False in both
   directions. `HealthService.readiness()` returns `'ok'` when `total === 0` and otherwise folds 15
   checks, none of which reads the protected-set report; the only reader of `protectedSetReport()` in
   `src/` is the Prometheus collector. `/readyz` answers 200 during the window and after the refusal.

9. **"The sixth floor failure will show up and I should hunt it."** It did not. Seven full suite runs
   in this worktree, every one `617 tests, 612 passed, 5 failed.` with the same five
   `isolation_provider_wiring.spec.ts` titles. I report no sixth name.

10. **"A model might not register under `console`, so Finding 2 cannot happen."** This was the link
    most likely to kill Finding 2. Measured false: `RcFileParser` gives a bare-function preload
    `this.#knownEnvironments()`, i.e. every environment (`application-TLzZVFOE.js:1072-1081`), and I
    ran the real `Application` in the `console` environment and watched `registeredModels()` go from
    `<none>` at `boot` and `start` to `Receipt` at `ready`.

---

## 3. WHAT I COULD NOT REACH

- **The 60-second bound of Finding 5, end to end.** `pg` is not installed in this tree
  (`node_modules/pg` does not exist), so there is no real driver to point at a dead socket. I have the
  serial round-trip count from source and `DEFAULT_ACQUIRE_TIMEOUT = 60000` from knex's own source,
  but not a wall-clock measurement of a host serving traffic for a minute before the refusal.
- **Finding 2 against a real PostgreSQL.** I drove `verifyRowScopeBackstop` and
  `assertRowScopeRlsPresent` with the real code and a stubbed catalog whose `not-found` answer is
  `buildReport`'s own ("answered by construction", `rls_boot_probe.ts:510-514`). What I could not
  confirm is that `probeRlsCatalog`'s `CATALOG_SQL` really returns no row for a relation that does not
  exist — it reads `pg_class`, so it must, but I did not run it. A database would also let me check
  whether a partitioned or foreign relation outside `PROBED_RELKINDS` produces the same deadlock on a
  host whose table *does* exist.
- **A second process for the Kubernetes half of Finding 1.** I showed `/readyz` has no check that
  reads the protected set, and that the process keeps serving. I did not stand up a real sol host with
  `multitenancyRoutes()` mounted and curl `/readyz` after a refusal.
- **Whether a host provider listed BEFORE sol in `adonisrc.ts` can widen the window arbitrarily.**
  `ProvidersManager.ready()` is a sequential `for ... await` over providers in rcFile order, so any
  earlier provider's slow `ready()` is added to the window before sol's refusal can fire. I read the
  loop but did not measure a host with such a provider.
- **The `register` dispatch.** I planted `boot`, `start` and `ready` and the installer array. I did
  not plant the `register` loop, which is the one phase with a real witness, so I expect it to be
  caught; I did not confirm it.
- **`npm run build:all` after my plants.** I never rebuilt: the two reproduction scripts that import
  from `build/` read the build that was already there, and all four plants were in source and restored
  before I finished. `git status --short` and `git diff --stat` are both empty and the suite re-reads
  the floor, so the tree and the build are the ones I was given.
