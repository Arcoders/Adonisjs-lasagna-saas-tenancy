# LENS 2 report, round of 2026-11-06

> **Provenance note, written by the round's convener and not by the lens.** This lens was refused
> permission to write its own report file by the harness ("Subagents should return findings as text,
> not write report files"), so it returned the whole report as text in its hand-back. What follows is
> that text verbatim, transcribed without edit. Its sibling `REPORT-l3.md` was written by the lens
> itself. The distinction matters for anyone weighing this file as evidence.

Subject: `e8cecf7` (findings 5 and 6) and `a69f63f` (findings 12, 13, 19 plus the gate). Worktree
`C:\lasagna-round\l2`, detached at `f74a0ad`. Node `v24.15.0`.

Baseline before and after every plant: `sol test harness: 610 tests, 605 passed, 5 failed.`
`npm run check`: `OK - 25 guarda(s) ejecutada(s), 1 de ellas rojas por deuda declarada`, exit 0.
`git status --porcelain` empty at the end.

| # | Finding | Verdict |
|---|---|---|
| 1 | The seam's premise is false on the shape sol scaffolds: `defineConfig` resolves, so `maxTenantConnections` records as DECLARED and the refusal `e8cecf7` removes still fires. Reproduced. | **BLOCKING** |
| 2 | On the shape the repair does reach, the installed derived ceiling can be <= the 3 infrastructure connections, so the node boots and 503s every tenant for the process's life, un-sheddable. From 11 nodes on a stock server. Reproduced. | **BLOCKING** |
| 3 | `#victim(true)` can pick the connection `connect()` is about to return; the shed runs inside the same synchronous call, after `touch`, before any lease can exist. Reproduced, with a plant/restore showing the regression. | **BLOCKING** |
| 4 | `ignoreGrace` is driven by a process-wide PostgreSQL condition while `evictIfNeeded` is shared by three registries: `TenantQueueService` now closes the BullMQ handle the same call created, with a release that cannot decline. Reproduced. | **BLOCKING** |
| 5 | `tenant:secrets:reencrypt` now tells the operator a backup will not help in the one case where it is the recovery, and refuses a migration it holds the answer to (`classifySecretRotation` never tries the baseline context). | **BLOCKING** (argument stated; the mirror was judged non-blocking) |
| 6 | `check-config-has-reader.mjs`'s reader half is a name grep: planted `MultitenancyConfig.redis`, unread, stays GREEN. Two of today's 36 green rows are green by string-literal coincidence while their real reads are dynamic. | NON-BLOCKING |
| 7 | The gate's top-level limit leaves >= 4 more instances of its own class, two REQUIRED and stub-written (`cache.ttl`, `queue.defaultConcurrency`), plus `resilience.defaultPolicy` and `pgBouncer.autoTuneCaps`. None in the ledger. | NON-BLOCKING |
| 8 | Finding 6's repair is still a no-op in two states the same file names (declined release; sibling pool holds the connections). "The next admission should find room" is still a prediction. Reproduced. | NON-BLOCKING |
| 9 | `__resetDeclaredConfigForTests` has no caller anywhere and `__resetConfigForTests` does not clear the seam, so the declaration seam is the one mutable module state here with no reachable reset. | NON-BLOCKING |

**Retractions: 12.** The sharpest: I had a reproduced TS2345 for "the stub omits the required `cache`
block" and it was my own transcription of the stub that was wrong (the stub has it at line 88);
measuring it through the real stubs manager also settled that `check-stubs-render` rule 4 **does**
compile the config stub.

Probe files live in the session scratchpad. The only files ever written inside the worktree were
`packages/sol/probe-stub-typecheck.ts` and `probe10-stub-gate.mjs`, both deleted, both confirmed
absent at the end.

## FINDING 1. The declaration seam records sol's OWN default as a host declaration on the host shape sol itself scaffolds, so the refusal `e8cecf7` exists to remove still fires. BLOCKING

**The route, as a host makes it.**

1. `node ace configure @adonisjs-lasagna/sol` runs `configure.ts:81`,
   `await codemods.makeUsingStub(stubsRoot, 'config/multitenancy.stub', {})`.
2. The published file is `packages/sol/stubs/config/multitenancy.stub:8`,
   `export default defineConfig({ ... })`, with no `isolation` block at all.
3. `defineConfig` is `packages/sol/src/config.ts:46`, whose body is `return resolveConfig(config)`.
   `resolveConfig` at `packages/sol/src/boot/config_defaults.ts:123` sets `isolation:`
   **unconditionally**, materialising `driver`, `maxTenantConnections: 50`, `evictionGracePeriodMs`,
   `operationalConnectionBudget` and `migrateOnProvision`.
4. AdonisJS evaluates the config module, so `app.config.get('multitenancy')` yields that **resolved**
   object. `packages/sol/src/boot/foundation_wiring.ts:73-76` reads it and hands it to `setConfig`.
5. `setConfig` calls `recordDeclaredIsolationFields(config)` at `packages/sol/src/config.ts:86`,
   whose docblock (`declared_config_seam.ts:31`) says it is handed "the host's own object, before
   resolution folds its absences". It is not. It is handed the object resolution already produced.
6. `derive_connection_ceiling.ts:455`, `const chosen = isIsolationFieldDeclared('maxTenantConnections')`,
   is therefore `true`, and `:471-498` throws.

**Reproduced.** `probe1-declared-seam.mjs` drives the real built `defineConfig` and the real built
`setConfig` with the stub's own key set:

```
--- A  host config file = defineConfig({ ...no isolation block... })
    isolation block the host module exported: {"driver":"schema-pg","maxTenantConnections":50,"evictionGracePeriodMs":30000,"operationalConnectionBudget":4,"migrateOnProvision":false}
    isIsolationFieldDeclared('maxTenantConnections') = true
    isIsolationFieldDeclared('evictionGracePeriodMs') = true
    isIsolationFieldDeclared('operationalConnectionBudget') = true
    isIsolationFieldDeclared('migrateOnProvision') = true
    isIsolationFieldDeclared('driver') = true
--- B  host config file = a bare object literal (no defineConfig)
    isolation block the host module exported: ABSENT
    isIsolationFieldDeclared('maxTenantConnections') = false
```

And the whole boot, through the real derivation on a stock PostgreSQL (`max_connections` 100,
`superuser_reserved_connections` 3), with the host declaring only the `deploymentNodes` that sol's
own "deploymentNodes is not set" warning tells it to declare: `probe2-boot-refusal.mjs`

```
=== 1  defineConfig({ ... isolation: { deploymentNodes: 1 } })   <- the stub route
    declared(maxTenantConnections) = true
    THREW: IsolationConfigException
    MESSAGE: multitenancy: this node's share of the database cannot hold what it is configured to want. The server reports max_connections=100 with superuser_reserved_connections=3; isolation.reservedConnectionHeadroom leaves 10 for everyone else; isolation.deploymentNodes=1 processes share what is left, so this node's share is 87 server connection(s). It wants 530 at peak, because each registered connection is a knex pool of up to 10 (min 2): 50 for the tenant pool (isolation.maxTenantConnections), 0 for the read replicas, and 3 for the template, central and backoffice connections. Lower isolation.maxTenantConnections, raise the server's max_connections, or correct isolation.deploymentNodes.

=== 2  bare object literal, isolation: { deploymentNodes: 1 }    <- no defineConfig
    declared(maxTenantConnections) = false
    OUTCOME: {"kind":"derived","ceiling":43}
    WARN: multitenancy: this node's share of the database is 87 server connection(s), which cannot hold the 530 ... You configured no value, so this is not a refusal: the derived ceiling of 43 registration(s) is installed ...

=== 3  bare object literal, isolation: { deploymentNodes: 1, maxTenantConnections: 50 }
    declared(maxTenantConnections) = true
    THREW: IsolationConfigException
```

Case 1 is the documented install. Case 2 is the shape the repair was measured on and the shape the
five new witnesses use: `isolation_connection_ceiling.spec.ts`'s `seed()` at line 110 calls
`setConfig({...})` with a bare object literal and never goes through `defineConfig`. So the witness
could not see this, and the commit's "measured through the real `setConfig`" is true and
insufficient: what matters is what `setConfig` is handed, and on the documented host that is
`defineConfig`'s output.

**The compounding half.** The refusal's remedy line reads "Lower `isolation.maxTenantConnections`,
raise the server's `max_connections`, or correct `isolation.deploymentNodes`." On a `defineConfig`
host there is no value of that field, including deleting it, that reaches the undeclared path,
because resolution re-adds it. So the posture the user decided on 2026-11-06 is unreachable on the
shape sol scaffolds, and the only escape is a low hand-computed number, which is the state of
affairs the commit set out to end.

**Severity.** BLOCKING. A host that configured nothing but the node count is refused the boot on
every PostgreSQL whose share cannot hold 530 sockets, which is what finding 5 of the previous round
was.

## FINDING 2. On the host the repair DOES reach, the derived share is installed as a runtime ceiling that can be at or below the three connections the process holds before any tenant, so the node boots and answers 503 to every tenant request for the life of the process. BLOCKING

**The route.** A host that writes its config as a bare object literal (which `setConfig`'s own
docblock at `config.ts:43` admits: "an app that writes an untyped config object without calling this
still gets a resolved `getConfig()`") takes the undeclared path at
`derive_connection_ceiling.ts:456-470`. That path warns and then falls through to `:507`,
`setDerivedConnectionCeiling(derivation.ceiling)`, where `ceiling = floor(share / max(1, pool.min))`.

`atOrOverCeiling()` at `process_connection_budget.ts:126-130` compares `openConnectionCount()`, which
starts at `INFRASTRUCTURE_CONNECTIONS = 3` before any tenant pool exists, against that ceiling. So a
ceiling of 3 or less means `atHardCeiling()` is true with an empty pool, every `connect()` throws
`TenantConnectionLimitException`, and the shed can never help because there is nothing to shed.

**Reproduced.** `probe4-ceiling-too-low.ts`, using the real `deriveCeiling` and the real
`ConnectionLru`:

```
nodes | share | derived ceiling | tenant slots (ceiling - 3) | boot verdict BEFORE e8cecf7
    1 |    87 |              43 |                         40 | REFUSED
    2 |    43 |              21 |                         18 | REFUSED
    4 |    21 |              10 |                          7 | REFUSED
    8 |    10 |               5 |                          2 | REFUSED
   10 |     8 |               4 |                          1 | REFUSED
   11 |     7 |               3 |                          0 | REFUSED
   16 |     5 |               2 |                         -1 | REFUSED
   20 |     4 |               2 |                         -1 | REFUSED
   50 |     1 |               0 |                         -3 | REFUSED

=== Drive the real pool at a derived ceiling of 2 (nodes=20 on a stock server)
  installed ceiling = 2  open = 3
  connect(tenant_a) -> 503 TenantConnectionLimitException
  connect(tenant_b) -> 503 TenantConnectionLimitException
  connect(tenant_c) -> 503 TenantConnectionLimitException
  pool size = 0  released = []
```

From **eleven nodes** on a stock PostgreSQL, a host that configured no cap now boots and serves zero
tenants. Before `e8cecf7` the same host was refused at boot with every number in the sum named, which
stops a deploy; now the deploy succeeds and a rolling release replaces healthy nodes with nodes that
answer 503 to everything.

The warning does print the number ("the derived ceiling of 2 registration(s) is installed and is what
bounds this process") and does not say that three is already more than two, so nothing in the message
tells the operator that no tenant will ever be admitted.

The commit's algebra holds for the **declared** branch, and I checked it: a declared configuration
that passes has `share >= registrations * pool.max`, hence `ceiling >= registrations > 3`. The
undeclared branch is exactly the complement, `share < appetite`, which is where a ceiling of 3 or
less lives. So the one branch the commit added is the one branch whose installed bound is not held
against anything.

## FINDING 3. The ceiling shed can close the connection `connect()` is about to return, because the shed runs inside the same synchronous `connect()` call, after the entry is admitted and before any lease can exist. BLOCKING

`pooled_pg_driver.ts:276-296` is:

```
if (this.#lru.atHardCeiling()) throw new TenantConnectionLimitException()
if (!opts.bypassSoftCap && this.#lru.atHardLimit()) throw ...
db.manager.add(name, this.buildTenantConfig(template, tenant))
this.#lru.touch(name)
this.#lru.evictIfNeeded()
return db.connection(name)
```

`touch(name)` raises `openConnectionCount()` by one, so a `connect()` admitted while the process was
one below the ceiling reaches `evictIfNeeded()` with `overCeiling === true`. Since `e8cecf7`,
`connection_lru.ts:335` passes that into `#victim(overCeiling)`, and `#victim(true)` at `:193-202`
skips the grace check. The just-admitted name is unleased: `pooled_pg_driver.ts:255-265` says F87's
lease is taken by `bindTenantScope`, not by `connect()`, so **no lease can exist yet by
construction**. If every older entry is leased, the only candidate `#victim(true)` can return is the
name this call just admitted.

**Reproduced.** `probe3-lru-shed.ts`, replaying that sequence on the real `ConnectionLru` with sol's
resolved defaults (`graceMs: () => 30_000`, not the suite's `() => 0`):

```
=== CASE A: every OLDER connection is leased, the new one is not yet
  connect(tenant_a) -> admitted
  open = 4  atOrOverCeiling = false
  connect(tenant_b) -> admitted
  open = 5  atOrOverCeiling = true
  released = ["tenant_b"]
  lru.has(tenant_b) = false
  lru.hasPendingRelease(tenant_b) = true
```

`connect()` returns `db.connection('tenant_b')` while `release('tenant_b')` is already draining it.

**Watched failing, then restored.** Planting the pre-commit reader:

```
$ sed -i 's/const victim = this\.#victim(overCeiling)/const victim = this.#victim()/' packages/sol/src/isolation/unpublished/connection_lru.ts
335:    const victim = this.#victim()
=== PLANTED (pre-commit behaviour restored) ===
  connect(tenant_b) -> admitted
  released = []
  lru.has(tenant_b) = true
  lru.hasPendingRelease(tenant_b) = false
```

Restored and verified by re-reading the count:

```
$ git checkout -- packages/sol/src/isolation/unpublished/connection_lru.ts
335:    const victim = this.#victim(overCeiling)
$ grep -c "this.#victim(overCeiling)" ...connection_lru.ts
1
$ git status --porcelain      (empty)
```

**Case B** of the same probe is intended by the commit's own words, but is worth naming: with nothing
leased and three entries touched within 3ms, `tenant_a` is closed. `pooled_pg_driver.ts:263-265`
names a class of connection protected by "the grace window and the in-flight check alone" (the
migration commands that mint a scope without entering, and the warm pool). For those, this commit
removed one of the two protections and left only `releaseWhenIdle`, which answers idle between two
statements of a multi-statement sequence.

## FINDING 4. `ignoreGrace` is driven by a process-wide PostgreSQL condition while `evictIfNeeded` is shared by three registries, so `TenantQueueService` now closes a BullMQ handle the same call just created, with a release that has no in-flight check and cannot decline. BLOCKING

`ConnectionLru`'s constructor joins the process connection budget unconditionally
(`connection_lru.ts:93`), and `TenantQueueService` builds one at
`observability/unpublished/tenant_queue_service.ts:56-70` for **queue handles**, keyed by bare tenant
id, with `cap: () => getConfig().queue.maxOpenQueues`,
`graceMs: () => getConfig().queue.queueIdleGraceMs`, no `hardCap`, and a release that is:

```
const queue = this.queues.get(tenantId)
if (!queue) return
this.queues.delete(tenantId)
await queue.close()
```

No `releaseWhenIdle`, no way to decline. `getOrCreate` at `:131-136` does `this.queues.set(...)`,
`touch`, `evictIfNeeded()`, `return queue`.

Since `e8cecf7`, `evictIfNeeded`'s `overCeiling` is `atOrOverCeiling()`, which is about **PostgreSQL
connections**. When the derived connection ceiling binds, the queue LRU sheds ignoring
`queueIdleGraceMs`, and because a queue entry can never be leased (`connectionIsLeased` is keyed by
connection name, not tenant id) the only candidate is the oldest entry, which when the map holds one
entry is the handle just created.

**Reproduced.** `probe8-queue-lru-shed.ts`, with a tenant pool holding 40 connections and a derived
ceiling of 43, which is exactly what probe 4 shows a stock one-node host installs:

```
  tenant pool open = 40
  openConnectionCount() = 43  atOrOverCeiling = true
  getOrCreate(t1): queue handles = 0, closed = ["t1"]
  getOrCreate(t2): queue handles = 0, closed = ["t1","t2"]
  getOrCreate(t3): queue handles = 0, closed = ["t1","t2","t3"]
```

The queue LRU is at zero of a cap of one hundred. `getOrCreate` returns a `Queue` whose entry the
service has already deleted and whose connection `close()` is draining, so the `add()` that follows
is against a closing BullMQ queue. Every tenant dispatch on such a node is affected, not one in many.

**Watched failing, then restored.** Same one-line plant as finding 3:

```
=== PLANTED (pre-commit reader) ===
  getOrCreate(t1): queue handles = 1, closed = []
  getOrCreate(t2): queue handles = 2, closed = []
  getOrCreate(t3): queue handles = 3, closed = []
=== RESTORED ===
$ grep -c "this.#victim(overCeiling)" ...connection_lru.ts
1
$ git status --porcelain      (empty)
```

`ReadReplicaService` (`isolation/read_replica_service.ts:200-201`) is in the same position for the
same reason, with the mitigation that its release does go through `releaseWhenIdle`; a replica
connection just added has nothing in flight, so it answers idle. Replica names are never leased
either, which `process_connection_budget.ts:165-169` says in writing.

## FINDING 5. `tenant:secrets:reencrypt` now tells the operator that restoring a backup will not help, in the one case where restoring is the recovery, and refuses a migration it holds the information to perform. BLOCKING

`commands/tenant_secrets_reencrypt.ts:108-109`:

```
const baseline = baselineSecretColumn(table, column)
const reContexted = baseline !== undefined && baseline.context !== targetContext
```

`reContexted` is a property of the **column**, not of the row. `targetContext` comes from the merged
`secretAtRestColumns()` row at `:75`, so on any host where a satellite re-declared one of sol's two
baseline columns, `reContexted` is true for **every** failing row of that column, whatever made it
fail. The per-row message then asserts "no key generation will open it. This is a context change and
not a lost key", and the summary at `:134-142` asserts "re-entering secrets or restoring a backup
will not help, because the key is intact and the separation changed."

**(a) The inverse mis-diagnosis.** A host on which the satellite's context is already in force, and
whose old APP_KEY generation is genuinely lost, is told the key is intact and that a backup will not
help. The one action that recovers those secrets is the one sol now advises against. The previous
round's finding 19 was the mirror of this and was judged non-blocking because no data is lost (the
tool refuses rather than rewriting). That reasoning does not carry over: this direction destroys the
recovery rather than wasting an operator's time.

**(b) The migration the tool refuses while holding the answer.**
`secrets/unpublished/secrets_rotation.ts:43-57` tries exactly four combinations:
`(currentKey, targetContext)`, `(currentKey, DEFAULT_CONTEXT)`, `(oldKey, targetContext)`,
`(oldKey, DEFAULT_CONTEXT)`. Sol's baseline contexts are `SECRET_CLASS` values,
`'webhook:secret:v2'` and `'sso:client_secret:v2'` (`secrets/secret_at_rest.ts:26-34`), neither of
which is `DEFAULT_CONTEXT`. So a row written under sol's baseline context on a re-contexted column
fails all four attempts and is classified `failed`, even though `(currentKey, baseline.context)`
opens it. `baselineSecretColumn(table, column)` is computed one line above the message and used only
to word it.

Not a corner: `SECRET_AT_REST_COLUMNS` names `tenant_webhooks` and `tenant_sso_configs`, both of
which departed with their satellites, and the command skips an uninstalled table at `:82-86`. So the
only hosts on which these two baseline rows hold data are hosts with those satellites installed,
which is the same population that can register an overriding context.

**Not reproduced end to end**: it needs a backoffice database and an installed satellite. The claim
is a read of three files, every line cited.

## FINDING 6. `check-config-has-reader.mjs`'s reader half is a bare name match, so a published block nothing reads stays green whenever its name appears as a property anywhere, and two of today's 36 green rows are green for the wrong reason. NON-BLOCKING

`readNamesOf` (`scripts/check-config-has-reader.mjs:125-145`) adds, from every non-excluded source:
every `PropertyAccessExpression` **name**, the first dot-segment of **every string literal**, every
element access with a literal, and every binding-pattern key. Nothing ties the access to a config
object. The subject reader is precise; the reader reader is a grep with an AST in front of it.

**Planted the defect it exists to catch, three ways, keeping `SUBJECT_FLOOR` at 36 by renaming one
existing block rather than adding one.**

Plant 1, a published top-level block nothing reads:

```
$ sed -i '451s/acknowledgeNoMembershipGate?: boolean/zzzUnreadBlock?: boolean/' packages/sol/src/types/config.ts
$ node scripts/check-config-has-reader.mjs
VIOLATION  MultitenancyConfig.zzzUnreadBlock is published and nothing in this package reads it. ...
EXIT=1
```

Plant 2, **the same unread block named after a nested property that is read on an unrelated object**:

```
$ sed -i '451s/zzzUnreadBlock?: boolean/redis?: boolean/' packages/sol/src/types/config.ts
$ node scripts/check-config-has-reader.mjs
packages/sol: 36 top-level config block(s), 365 reader file(s) walked, 3 declared with no reader
check-config-has-reader: every published config block is read, or says why not
EXIT=0
```

A published `MultitenancyConfig.redis` that no line in `packages/sol` reads is GREEN, because `redis`
occurs as a property access in `src/health/unpublished/default_checks.ts`. The same holds for
`cache`, `driver`, `hosts`, `limits`, `secret` and `observe`, measured by `probe5-gate-subject.mjs`.
The three blocks this commit deleted happened to have names nothing else used.

Plant 3, the rule the commit calls its sharpest, confirming it does hold:

```
$ sed -i '451s/redis?: boolean/zzzBoundsOnly?: { limit?: number }/' packages/sol/src/types/config.ts
$ sed -i "86i\  { path: 'zzzBoundsOnly.limit', enforce: true, min: 1 }," packages/sol/src/boot/numeric_config_fields.ts
$ node scripts/check-config-has-reader.mjs
VIOLATION  MultitenancyConfig.zzzBoundsOnly is published and nothing in this package reads it. ...
EXIT=1
```

Restored and verified by re-reading the counts:

```
$ git checkout -- packages/sol/src/types/config.ts packages/sol/src/boot/numeric_config_fields.ts
$ sed -n '451p' packages/sol/src/types/config.ts
  acknowledgeNoMembershipGate?: boolean
$ grep -c "zzzBoundsOnly\|zzzUnreadBlock" (both files)   ->  0, 0
$ node scripts/check-config-has-reader.mjs  ->  36 blocks, 3 declared, EXIT=0
$ git status --porcelain      (empty)
```

**The same mechanism is also a false positive waiting to happen, on two rows green today.**
`probe7-genuine-reads.mjs` asks, per block, whether any property access, element access or binding
whose object expression mentions config names it:

```
BLOCKS WITH NO CONFIG-SHAPED READ AT ALL (the gate is green on a name match only):
  acknowledgeNoBackofficeBackstop
      matched by: src/isolation/plane_row_scope.ts:187 string literal "acknowledgeNoBackofficeBackstop"
  acknowledgeServingRoleOwnsAuditChain
      matched by: src/isolation/unpublished/runtime_role_verdict.ts:70 string literal "acknowledgeServingRoleOwnsAuditChain"
  schemaCacheTtl        matched by: NOTHING (gate would be red)
  maintenanceSchedule   matched by: NOTHING (gate would be red)
  onboarding            matched by: NOTHING (gate would be red)
```

Both flags **are** read, dynamically: `runtime_role_verdict.ts:547` and `:550` use
`config[finding.flag]`, `verify_row_scope_backstop.ts:297` uses `config[flag]`. The gate's
element-access rule requires a string-literal argument, so it matches none of those; what makes those
two rows green is the `AcknowledgedBy` union's own string literals. Hoisting those literals into
`src/types/` (a plausible tidy-up, and `types/` is a declared non-reader) turns two correctly-read
blocks red, and a block read only through a dynamic index with no literal nearby reads as unread.

**The self-test is sound and was checked.** `--self-test` prints 21 named cases and
`21 case(s), 0 failure(s)`, exit 0; the suite is behind `import.meta.main`, the module refuses with
exit 2 below Node 24.2, and its last four cases judge the real package including the floor equality.
An exit code is not standing in for a suite here.

## FINDING 7. The gate's declared top-level limit leaves at least four more instances of exactly the class it was written for, two of them REQUIRED fields `multitenancy.stub` writes into every host, and the ledger records none. NON-BLOCKING

`probe6-nested-dead-fields.mjs` applies the commit's own key-by-key measurement to the whole surface:
every property name declared under `src/types/config.ts` and `src/types/isolation_config.ts`, held
against a word-boundary scan of every non-type, non-config-bounds source in `packages/sol/src`, plus
`tests/` and `stubs/`. Thirteen names occur nowhere; six are the three ledgered blocks and their
leaves. The rest:

| field | status | measured |
|---|---|---|
| `MultitenancyConfig.cache.ttl` | **REQUIRED**, stub writes `ttl: 300` | only mention outside `types/` is the bounds row `numeric_config_fields.ts:129`. `observability/cache.ts:55` is `buildCacheStack({ connection: getConfig().cache.redis })`; no TTL reaches BentoCache |
| `MultitenancyConfig.queue.defaultConcurrency` | **REQUIRED**, stub writes `defaultConcurrency: 1` | only mention outside `types/` is the bounds row `numeric_config_fields.ts:85`. The queue's concurrency is `DEFAULT_STATS_CONCURRENCY` at `tenant_queue_service.ts:184` |
| `ResilienceConfig.defaultPolicy` | published, documented "Default for any (dependency, operation) not overridden below" | `grep -rn "defaultPolicy" src stubs tests` returns exactly one line, its own declaration at `types/config.ts:279` |
| `PgBouncerConfig.autoTuneCaps` | published, documented "may apply a conservative auto-tune" | zero occurrences anywhere. `pgBouncer.mode` is read (`isolation_wiring.ts:298`, `pgbouncer_probe.ts:91`); `autoTuneCaps` is not |
| `BackupRetentionConfig`, `BackupRetentionTier` | published interfaces | reachable from no member of `MultitenancyConfig`; `numeric_config_fields.ts:203` says in those words they are "backup satellite config ... not a core `MultitenancyConfig` tunable" |

`resilience.defaultPolicy` matters most: it is the **sibling** of the three keys this commit measured
key by key, in the same block, carrying the same harm the commit writes about them.
`rate_limit_middleware.ts:81` reads only `resilience?.redis?.rateLimit` and defaults fail-closed, so
`defaultPolicy: 'fail-open'` changes nothing and the host's chosen posture is silently the opposite.

`cache.ttl` and `queue.defaultConcurrency` are the same shape as `schemaCacheTtl` and
`maintenanceSchedule`, which the user decided to declare rather than delete **because they are
required and stub-written**. These two are required and stub-written and are not in the ledger.

The thirteen are a **lower bound**: the probe matches bare names, so a dead leaf whose name is used
anywhere for anything else is invisible to it. `cache.ttl` only surfaced because I chased it by hand.

**The ledger is honest where it speaks.** Each `why` checks out against the tree, including the
`onboarding` row's claim about `events/tenant_created.ts:9`. And both directions are enforced,
watched rather than argued:

```
$ printf '\nexport function __probeReader(): unknown {\n  return getStore().current?.schemaCacheTtl\n}\n' >> packages/sol/src/testing/config_reset.ts
$ node scripts/check-config-has-reader.mjs
VIOLATION  MultitenancyConfig.schemaCacheTtl is declared in packages/sol/config-readers.ledger.json as having no reader, and it has one. ...
EXIT=1
$ git checkout -- packages/sol/src/testing/config_reset.ts
$ grep -c "__probeReader" ...  ->  0
$ node scripts/check-config-has-reader.mjs  ->  EXIT=0
$ git status --porcelain      (empty)
```

## FINDING 8. Finding 6's repair is still a no-op in the two states the same file names, and `atHardCeiling`'s "the next admission should find room" is still a prediction. NON-BLOCKING

`connection_lru.ts:263-272` says the promise "holds" now. `probe9-warn-vs-shed.mts`:

```
=== CASE 1: the release DECLINES
  open = 5  size = 2
  atHardCeiling() -> true
  release attempted on: ["tenant_a"]
  pool size after the shed: 2
  the NEXT admission: atHardCeiling() -> true
  release attempted on: ["tenant_a","tenant_b"]

=== CASE 2: the pool asked is empty, a sibling pool holds everything
  census = {"open":5,"ceiling":5,"pools":[{"label":"ReadReplicaService","open":2},{"label":"SchemaPgDriver","open":0}]}
  poolB.atHardCeiling() -> true
  poolA closed: [] (poolA holds the two idle entries)
  poolB.atHardCeiling() -> true (and it stays true for ever)
  poolA closed: []
```

Case 1 is `releaseWhenIdle` answering false, which `atHardCeiling`'s own earlier block says it does
for `busy` and for `unreadable`. `#warnAtCeiling(this.#victim(true) !== undefined)` is true, so the
message says "one shed in progress, so the next admission should find room", and the pool stays at 2
for as long as the release keeps declining. The original harm, "the node never returned under its
bound and the only way out was a restart", survives whole in that state.

Case 2 is the multi-pool shape. `evictIfNeeded`'s docblock says "the process being at the ceiling is
a reason to shed in every pool". It is a reason to shed in the pool that happens to be **asked**:
only `atHardCeiling()` kicks a shed, only on the pool whose admission was refused, so a process whose
replica pool holds the connections refuses tenant connections for ever while two idle, evictable
replica entries sit there. Pre-existing to F88/F89, but the commit states the promise as repaired.

On the narrow question asked: `#victim(true)` in `atHardCeiling` and `#victim(overCeiling)` in
`evictIfNeeded` do **always** ask the same question (same tick, early return unless
`atOrOverCeiling()`). The divergence is between the question and the **outcome** the message asserts.

## FINDING 9. The declaration seam is the one piece of mutable module state in this package with no reachable reset, and the reset written for it has no caller. NON-BLOCKING

```
$ grep -rn "__resetDeclaredConfigForTests" . --include=*.ts --include=*.mjs --include=*.json | grep -v "/build/"
./packages/sol/src/boot/unpublished/declared_config_seam.ts:64:export function __resetDeclaredConfigForTests(): void {
```

Not a spec, not `src/testing/index.ts`, not a helper. And `__resetConfigForTests`
(`src/testing/config_reset.ts`) clears `getStore().current` only, so resetting the config does not
reset the declarations. Every spec re-seeding through `setConfig` is fine, because
`recordDeclaredIsolationFields` clears first; a spec that resets the config and then drives
`applyDerivedConnectionCeiling` with a hand-built `ResolvedMultitenancyConfig` reads the previous
spec's declarations and gets the opposite verdict. Nothing does that today, which is why this is
non-blocking: a loaded gun pointed at the next witness for this mechanism, with the safety written
for it wired to nothing.

Related, measured rather than asserted: the seam is plain module state, while `config_store.ts` keeps
the config on a `Symbol.for` key on `globalThis` precisely because this package's `src` and `build`
copies coexist. I looked for a route giving the seam two instances in a host and did not find one
(see retraction 3).

## ARGUMENTS I RETRACTED

1. **"`multitenancy.stub` omits the REQUIRED top-level `cache` block, so every configured host's
   `config/multitenancy.ts` fails to typecheck."** I had the TS2345 in hand from a hand-transcribed
   copy of the stub's first eighty lines, and my transcription was what was wrong. The stub has
   `cache: { ttl, redis }` at line 88. Measured by rendering the stub through the real
   `@adonisjs/application` stubs manager and running `check-stubs-render.mjs`'s own exported
   `typeDiagnostics` over the output: `has cache key : true`, `gate's typeDiagnostics ... count = 0`,
   and the only unfiltered diagnostic is `TS2307: Cannot find module '#start/env'`, that rule's one
   declared limit. The probe also settles a second suspicion: rule 4 **does** compile the config
   stub, not only the migrations (`destination : <host>/config/multitenancy.ts`).
2. **"`MultitenancyConfig.cache` is published and unread, and the gate is green on the
   coincidence."** False. `observability/cache.ts:55` is
   `buildCacheStack({ connection: getConfig().cache.redis })`. Only the nested `cache.ttl` is dead,
   which is finding 7.
3. **"The seam should be on the `globalThis` store like the config singleton, and the dual-instance
   hazard `config_store.ts` documents applies to it."** Could not reach it.
   `grep -rn "@adonisjs-lasagna/sol" packages/sol/src` finds no module importing the package by its
   own name, so nothing in a host creates the second copy that docblock is about.
4. **"There is a route where `applyDerivedConnectionCeiling` runs before `setConfig`, so the seam is
   empty and the refusal silently disappears."** Unreachable. `foundationWiring` is first in
   `INSTALLERS` (`boot/installers.ts:38-50`), and `isolation_wiring.ts:212-216` passes `getConfig()`,
   which throws if the store is unset. If it ever did run first, `isIsolationFieldDeclared` would
   answer `false` and the boot would take the undeclared path, installing the derived share with a
   warning and never refusing.
5. **"The declared refusal's arithmetic or its message is wrong."** It is right. Probe 2 case 3
   prints `max_connections=100`, reserved 3, headroom 10, nodes 1, share 87, appetite 530 from
   `(50 + 0 + 3) * 10`, and `deriveCeiling` reproduces every number. The only thing wrong with the
   message is what it omits, which is finding 1's compounding half.
6. **"`atHardCeiling`'s warning reader and the shed's reader can disagree."** They cannot: same tick,
   same `atOrOverCeiling()`, so `#victim(true)` both times. What survives is finding 8, about the
   outcome rather than the reader.
7. **"The `config-readers.ledger.json` rows are not honest."** They are, on every claim I could
   check. What the ledger is missing is outside the gate's subject, which is finding 7.
8. **"The ledger is a list rather than a ratchet."** It is a ratchet in both directions, watched
   going red for a declared block that acquires a reader and for a row naming a block the interface
   does not publish.
9. **"`check-config-has-reader.mjs --self-test` could be reporting success over nothing."** It is
   not: 21 named cases, `0 failure(s)`, behind `import.meta.main`, exit 2 below Node 24.2,
   `SUBJECT_FLOOR` held as an equality in both directions, last four cases judging the real package.
10. **"Something still reaches a surface `a69f63f` removed."** Nothing does.
    `grep -rn "TenantAnonymizer"` over `packages/sol` minus `build/` returns only the two deletion
    notes; `impersonation` and `compliance` survive only in comments and one stale prose list at
    `types/config.ts:739` (forbidden ground); `resilience.redis` is read only at
    `rate_limit_middleware.ts:81` for `rateLimit`. Suite at its floor of 5 over 610, `npm run check`
    exit 0 at 25 guards.
11. **"`resilience.defaultPolicy` is read through a dynamic index somewhere, like the two
    acknowledgement flags."** It is not.
    `grep -rn "defaultPolicy" packages/sol/src packages/sol/stubs packages/sol/tests` returns exactly
    one line: its own declaration.
12. **"The 13 names probe 6 reports are the dead set."** A floor, not a census. The probe matches
    bare names and under-reports; `cache.ttl` is the proof.

## WHAT I COULD NOT REACH

- **Finding 5 end to end.** Needs a backoffice PostgreSQL, a satellite calling `registerSecretColumn`
  with a context contradicting a sol baseline row, and two APP_KEY generations.
- **The derived ceiling against a real server.** `readServerConnectionLimits` was driven with a
  double. A live PostgreSQL would settle whether
  `current_setting('superuser_reserved_connections')` is readable by sol's runtime role, which the
  warning at `:393-395` suspects and nothing here verifies.
- **The ceiling retry under a real outage.** `retryDerivedConnectionCeiling` reaches
  `applyDerivedConnectionCeiling` with `onUnfittable: 'warn'`. With finding 1 in play, the retry on a
  `defineConfig` host takes the DECLARED branch and so warns and installs the bound rather than
  refusing, which is a third posture nobody chose. Not reproducible without a database that goes away
  and comes back.
- **Whether `queue.close()` on a BullMQ handle with an `add()` in flight loses the job or throws.**
  Finding 4 stops where sol hands back a handle it has already deleted and is closing.
- **A second process.** Nothing here tests two AdonisJS apps in one process, which is what would make
  finding 9's seam duplication reachable, and which `config_store.ts` declares unsupported anyway.
- **The 36 blocks' NESTED surfaces in full.** A real census needs a type-resolving reader over the
  nineteen entries, which the gate's own docblock says is a different instrument.
