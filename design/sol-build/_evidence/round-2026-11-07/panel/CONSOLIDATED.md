# Closing round over `f19aa7f` + `e520c5a`: consolidated verdicts

Sat 2026-11-07. Four lenses, four worktrees in `C:\lasagna-round` pinned to `e520c5a`, one lens
given a side. All five trees verified at **19320 lines over 43 subject files** before any lens read
anything; all four worktrees verified pristine afterwards (`git status --short` empty, no plant left
behind, no sixth floor failure on any lens's full runs).

**29 lens items deduplicate to 19 ROOTS. 6 BLOCKING, 1 contested, 12 non-blocking. 49 retractions.**

The round came back DIRTY. This is the FOURTH iteration of this loop (4, 5, 6, 7 November) and the
fourth to come back dirty, so the loop has not closed: the record and the three invariant corrections
do not land, and `check-record-closing-round.mjs` would be red or lied to if one were written now.

Both assigned premises came back TRUE, verified by running: knex's `transacting = true` is present on
a top-level transaction, a nested savepoint, a `transactionProvider()`, a client from another knex
instance and through a `Proxy`, and knex itself closes the fail-open direction
(`builder-interface-augmenter.js:70-79` assigns `client` only when `transacting` is truthy, else it
warns and leaves the builder alone); `AsyncLocalStorage` propagates across every await form tested.
No code rests on the retracted belief. So item 4 of the brief is answered in the negative: there is
no wrong code from either premise.

## The verdict table

| # | Root | Lenses | Verdict | Severity |
|---|---|---|---|---|
| R1 | The `ready` refusal does NOT take the process down: the host serves, never-ready and half-initialised | L2-1, L4-1 | CONFIRMED, two independent reproductions against the real `Application` | **BLOCKING** |
| R2 | `#victim`'s newest-entry exclusion is mis-scoped to the PRE-admission check, so the shed loses its only victim | L1-1, L4-2 | CONFIRMED, reproduced with pre-fix control; I re-derived the arithmetic and the call-site ordering | **BLOCKING** |
| R3 | A host cannot run the migration the refusal tells it to run | L2-2 | CONFIRMED, reproduced three ways; I confirmed the un-deferred call | **BLOCKING** |
| R4 | sol's whole provider lifecycle dispatch is deletable in silence | L2-3 | CONFIRMED by four plants; I confirmed no spec drives `boot`/`start`/`ready` | **BLOCKING** |
| R5 | `useTransaction(trx)`, sol's own documented spelling, now 500s on legitimate routes | L1-3 | CONFIRMED mechanism from the code's own docblock; route count is lens 1's and it declined to call it exhaustive | **BLOCKING** |
| R6 | **The harness instrument cannot see a group-level failure** | L4-5 | CONFIRMED and refined by my own probe | **BLOCKING** |
| R7 | `unservable` on the RETRY path installs nothing and disarms, leaving no bound for the process's life | L1-2, L4-6 | CONFIRMED; the two lenses DISAGREE on severity | **contested** |
| R8 | Root 3's plane gate reached two of three sites: `queryForInstance` still unconditional | L1-4, L4-7 | CONFIRMED by two lenses independently | non-blocking |
| R9 | The new `$n` gate is green over real shipped statements, by three independent routes | L3-3, L3-5, L4-3 | CONFIRMED; I confirmed the case-sensitivity and the lowercase statement | non-blocking |
| R10 | `check-rls-probe-choke`'s `skippable` rule reads only the innermost function / call site | L3-1, L3-2, L4-4 | CONFIRMED; L4-4 is the sharpest (production-only disarm, suite at its exact floor) | non-blocking |
| R11 | The config gate's read universe is 787 names; 20 of 50 plausible block names collide; `NOT_READERS` re-openable by adding a module | L3-7, L3-8 | CONFIRMED with a measured control | non-blocking |
| R12 | The config seam: spread / `structuredClone` / JSON round-trip misreport a declaration, and a second `defineConfig` clears the first | L4-9 | CONFIRMED; the second half is NEW and UNDECLARED, fail-open | non-blocking |
| R13 | **`grep -c "sol test harness"` can answer 2 for one run**, which my own new docblock denies | L4-8 | CONFIRMED | non-blocking |
| R14 | The stamp-before-drop state is invisible to the very check the code names as its mitigation, and the job writes none of `destroy_tenant`'s three outcomes | L1-5 | CONFIRMED by reading four readers | non-blocking |
| R15 | The subject is still incomplete for a lazily imported model: registers after `ready`, never derived | L2-4 | CONFIRMED, reproduced | non-blocking |
| R16 | The window is not "milliseconds": 4+ serial round trips, bounded by knex's 60 s acquire timeout | L2-5 | CONFIRMED by reading; not reproduced end to end (no `pg`) | non-blocking |
| R17 | The new gate's self-test prints a HARDCODED `36 case(s)`, and its register row carries no stamp or floor | L3-10 | CONFIRMED: three cases deleted, line unchanged, exit 0 | non-blocking |
| R18 | `check-departed-relations` never examines a string inside a `${...}` hole, which is undeclared | L3-9 | CONFIRMED; no departed name in a hole today | non-blocking |
| R19 | A `?` inside a template hole counts as a placeholder | L3-6 | CONFIRMED; zero occurrences today | non-blocking |

## The six blockers, in the order they bite a host

**R1.** `app.start(cb)` awaits `warmUp()`, then `cb()` (which binds `server.handle` and listens), and
only then `providersManager.ready()`. When the ISO-05/ISO-06 choke throws in `ready`, the rejection
lands in the starter kit's `.catch(e => { process.exitCode = 1; prettyPrintError(e) })`, and
`process.exitCode` does not exit while a listening socket holds the loop open. Both lenses reproduced
a process that serves requests AFTER the refusal, `isReady: false`, still alive. Three amplifiers,
each measured: nothing in the request path reads `isReady`; `/readyz` answers 200 throughout, so a
k8s pod stays in rotation; and `isolationWiring` is 2nd of 11 in `INSTALLERS`, so nine installers
never get `ready()`, including `resolutionWiring.ready`, whose own docblock says the
tenant-resolution cache invalidation is silently dropped without it. At `f74a0ad` the same check ran
in `boot`, inside `app.boot()`, and opened no socket at all. Bounded honestly: a host that does NOT
catch is killed by Node's default handler, so the host is punished for having the `.catch`.

**R2.** The newest-entry exclusion was measured against `connect()`'s TAIL (after `add`+`touch`,
where the admitted name is newest and must be protected) but was written into `#victim`, which
`atHardCeiling()` also calls at the TOP of `connect()`, before `add`/`touch`, where nothing is being
admitted. Two routes. Route A: ten nodes on a stock PostgreSQL derive `share=8, ceiling=4`
(`unservable` fires only at <=3, so 4 installs), `openConnectionCount()` starts at 3, so one tenant
connection reaches the ceiling and the single entry can never be shed: **the node serves exactly one
tenant for the life of the process and 503s every other, including provisioning and migration**.
Route B needs no tiny ceiling: 5 warm, 4 leased, newest unleased sheds nothing where `f74a0ad` shed
one. This is finding 6 of the round of 2026-11-05 reopened by the sibling repair in the same commit.

**R3.** `deferRefusalsToDoctorIn('console')` is true and exists so that "the migration that repairs it
can run". Five sibling assertions go through `refuseOrDefer`; the probe loop calls
`assertRowScopeRlsPresent` DIRECTLY. So a host that adds a per-tenant shared-plane model, writes the
migration for it, and runs `node ace migration:run` has `ready` derive the not-yet-created relation,
throw, and the command never runs. Unreachable before `f19aa7f`, because before it the derivation ran
in `boot` and saw no host model at all.

**R4.** Planting `void installer.ready` in `sol_provider.ts` leaves `check-rls-probe-choke` printing
"ISO-06's choke holds" at exit 0, the suite at its EXACT floor, the typecheck clean, and
`npm run check` at exit 0 with 26 guards. The same holds for `boot` dispatch, `start` dispatch, and
removing `isolationWiring` from `INSTALLERS` entirely. Cause: exactly one spec mentions `SolProvider`
and all six of its tests drive `register()` only, so nothing anywhere calls the provider's `boot()`,
`start()` or `ready()`. The gate holds the method NAME and its argument; nothing holds that the
method is ever called. This is finding 8 of the round of 2026-11-05 one layer up, and the move to
`ready` is what made it invisible.

**R5.** `brand()` writes the scope as an OWN property of the Lucid transaction and of its knex
client. `makeTxClient` builds every transaction client with
`Object.create(client.constructor.prototype)`, so a nested savepoint's client does not inherit the
parent's own brand. The docblock relies on that distinctness for correctness, and the same
distinctness leaves a savepoint unbranded, which the widened compare now refuses `unbranded-client`.
Note the interaction with the verified premise: knex DOES mark the nested client `transacting = true`,
so the gate correctly sees a transaction and then refuses it for want of sol's brand. Two further
routes reported: `withTenantRls(id, fn, { transactor })` inside a same-tenant scope, where the
`connectionName` refusal three lines up recommends the very thing that now fails; and a
backoffice-plane model in a plain transaction with no scope.

**R6, and this one is mine.** The instrument I committed today reads `aggregates.failed` and
`failedTestsTitles`, and japa maintains BOTH only in `#markTestAsFailed`. `#onGroupEnd` and
`#onSuiteEnd` push to `failureTree` and increment nothing. Measured in my own probe:

| channel | tally | named | suite exit |
|---|---|---|---|
| ordinary test failure | counted | yes | 1 |
| `group.each.setup` throw | counted | yes | 1 |
| timeout | counted | yes | 1 |
| **`group.setup` throw** | **total silently DROPS** | no | 1 |
| **`group.teardown` throw** | **`0 failed`** | no | 1 |

The exit code does carry it, but **the full suite exits 1 on every run because of the five-failure
floor**, so in a real run a `group.teardown` failure is byte-identical to a clean baseline. By this
round's own oracle such a plant reads ALIVE. `summary.hasError` is true in that case and the
instrument does not print it, so the repair is cheap; what matters is that the instrument carries the
same defect class it was built to close, and I reported it as making the floor reliable before this
was known. R13 is the same file: my new docblock claims `sol test harness:` is the tally's alone, and
`decideUnitExit`'s two reasons plus `bin/test.ts`'s audit line also carry it.

## R7, where the lenses disagree

Lens 1 calls it blocking; lens 4 calls it non-blocking after measuring that at `f74a0ad` the same
host already hit the unfittable refusal, so the BOOT half is not a regression. Both agree on the
mechanism: an unreadable server at boot arms the retry and installs no bound; the retry later answers
`unservable`, installs nothing, and disarms, so `connectionCeiling()` stays `undefined` for the life
of the process on exactly the host the derivation exists for. That is the state findings 13 and 14's
own docblock condemns. Lens 4 adds that the disarm's stated reason, "asking the same server again
cannot change that", is false for "raise `max_connections`", which needs a PostgreSQL restart but not
a sol restart.

## What the round could not reach

No database and no second process in any lens. So: the real wall-clock width of the `ready` window
(R1, R16); R3 against a real PostgreSQL rather than a by-construction `not-found` report; R2 against
a real `max_connections`; whether the rewritten `subject` CTE changes when `::regclass[]` is
evaluated; and the `unservable` disarm across a real restart that raises `max_connections`. Lens 3
used the harness instrument as an oracle rather than attacking it, which is why R6 came from lens 4
alone.
