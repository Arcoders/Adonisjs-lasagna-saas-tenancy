# Closure record: the 73 points, and what checking them found

> **Source:** P2 §2 L59–184 · P2 §16 L1278–1311

The design this bundle carries was, in its original form, **not startable**. It ended in an open decision that
decided the schema its own first wave creates; it edited a core file another plan was moving; it assumed a
package capability the satellite does not declare; it never stated the requirement without which there is no
marketplace; and it carried no sizing, no per-wave reversal, and no harness for the one test tier it invented.

A closure pass fixed all of that in seventy-one numbered points across ten families. This record says where
each one landed, it adds the seventy-second the closure pass itself had lost, and it carries a
seventy-third — `U5` — which is not a closure point at all but a **decision taken afterwards**, on
2026-08-27, and is marked as such wherever it appears.

Findings **D1–D10** below are a different register: they are what counting, cross-checking and mechanically
walking this corpus found **in the corpus and in the code**, recorded rather than corrected in silence.

---

## 1. The points

<!-- count:closure-points start -->

| # | Point | Landed in |
|---|---|---|
| B1 | §13's open decision: where level-2 money lives | `03-ledger-and-data.md` §2 — ledger always in `backoffice`, document by `placement` config |
| B2 | `perTenantMigrations` is absent, and the fold is unconditional | `03-ledger-and-data.md` §3 — the mould, the ask to core, and the declared alternative |
| B3 | Wave 3 edits a file core moves | `14-execution-plan.md` §3 — dissolved: the rail consumes public `getUsage()`, zero edits |
| B4 | `requires: ["quotas"]` crosses both plans | `11-migrations.md` §1 — it warns instead of failing; conto declares the edge |
| B5 | A tenant needs **N** provider identities | `03-ledger-and-data.md` §4 — the three-step additive migration, and the checkout no-op |
| M1 | Sizing: zero mentions in 1.652 lines | `14-execution-plan.md` §5 — S/M/L by gate cost, not by hours |
| M2 | Per-wave reversal and point of no return | `14-execution-plan.md` §5 — per wave, with 1b as the hard one |
| M3 | The property tier has no harness | `10-testing.md` §6 — built in-house in `satellite-test-kit`, with `--promote` |
| M4 | `businessModel` has no value, and is a one-way door | `14-execution-plan.md` §5 — explicit and mandatory, with a data-derived refusal message |
| M5 | The two Karimoto legs, one sentence each | `15-maintenance-bombs.md` §3 — leg 1 closes wave 3, leg 2 closes wave 7 |
| N1 | `FATAL_CODES` is a hand-maintained `Set` and it is alive | `01-context-and-defects.md` §4 |
| N2 | The fiscal block, its migration channel and `automaticTax` | `01-context-and-defects.md` §4 — wave 5 repeals it |
| N3 | A unit price is not an amount; `Money` cannot express it | `02-money-and-parties.md` §1 — `UnitRate` and `applyRate` |
| N4 | The usage rail would read a delta that can be `-1` | `01-context-and-defects.md` §4 — cumulative watermark, invariant 74 |
| N5 | "Recording becomes fail-closed" is unreachable at that seam | `01-context-and-defects.md` §4 — at-most-once plus a sweep |
| N6 | Merged coverage floor 86/88/80, never mentioned | `10-testing.md` §5 — a floor, not the gate |
| N7 | Nobody may write the literal `backoffice.` | `03-ledger-and-data.md` §2 — `qualifyBackofficeTable` |
| N8 | The PostgreSQL 14 floor is watched by nobody | `01-context-and-defects.md` §4; the scan is new work |
| N9 | Two of the plan's citations are false | `01-context-and-defects.md` §4 |
| N10 | The chaos tier: the trap is not the database | `05-integrity-gaps.md` §S and `10-testing.md` §2 — give the borrowed table back |
| N11 | Published versus packaged migrations: no upgrade path | `01-context-and-defects.md` §4 — re-running `configure` |
| N12 | The commands are `tenant:billing:*`, not `billing:*` | `01-context-and-defects.md` §4; after the rename, `tenant:conto:*` |
| N13 | The invariant-30 scan would be born red and get weakened | `01-context-and-defects.md` §4 — scoped by module, 25 legitimate `Date.now()` |
| N14 | Invariant 33 is not implementable as written | `03-ledger-and-data.md` §6 — split into 33a, 33b, 33c |
| E1 | Three total `Record`s over `ContoErrorCode`, not two | `09-errors-and-types.md` `E1` |
| E2 | One funnel for configuration refusal | `09-errors-and-types.md` `E2` |
| E3 | Guard registry with the exact shape, and the four-step act | `09-errors-and-types.md` `E3` |
| E4 | Allowlist with an actionable reason; an obsolete entry breaks the spec | `09-errors-and-types.md` `E4` |
| E5 | `check-no-silent-catch` extended to conto, with two hardenings | `09-errors-and-types.md` `E5` |
| E6 | No money function returns `null` to mean "failed" | `09-errors-and-types.md` `E6` |
| E7 | Fail posture per path, and exit codes with a bidirectional spec | `09-errors-and-types.md` `E7` |
| TS1 | `useUnknownInCatchVariables: true`, with its single narrower | `09-errors-and-types.md` `TS1` |
| TS2 | `noImplicitOverride` and `noFallthroughCasesInSwitch` | `09-errors-and-types.md` `TS2` |
| TS3 | `no-explicit-any` and `no-non-null-assertion` by file list | `09-errors-and-types.md` `TS3` |
| TS4 | Zero `as` in money paths, with a lexical backstop spec | `09-errors-and-types.md` `TS4` |
| TS5 | Brands, unions closed inward, `assertNever`, `readonly` | `09-errors-and-types.md` `TS5` |
| X1 | No chaos tier: three edits a guard demands together | `10-testing.md` §2 |
| X2 | The catalogue of 37 catastrophes, each with its seam | `10-testing.md` §3 |
| X3 | Zero isolation and zero performance specs | `10-testing.md` §4 |
| X4 | Every trigger with an injected mutation; every scan with a control fixture | `10-testing.md` §5 |
| U1 | Host adoption contract | `04-extension-and-adoption.md` §3 |
| U2 | Isolation driver neutrality | `04-extension-and-adoption.md` §4 |
| U3 | Host conformance kit, published on `/testing` | `04-extension-and-adoption.md` §5 |
| U4 | The nine rental money facts as a traceability gate | `15-maintenance-bombs.md` §3 — **the point the source's own table had lost** |
| U5 | A tenant uses several payment providers at once; the provider belongs to the identity, not to the installation | `04-extension-and-adoption.md` §6 — **not a closure point: a decision taken after the split**, 2026-08-27 |
| MIG1 | Two channels with the same basename: the second is silently skipped | `11-migrations.md` §4 |
| MIG2 | The order guard is blind between channels, and already is today | `11-migrations.md` §4 |
| MIG3 | Enabling a capability two years later, untested | `11-migrations.md` §4 |
| MIG4 | Enabling in the wrong order | `11-migrations.md` §4 |
| MIG5 | The split of today's stubs into capabilities | `11-migrations.md` §4 — no basename is renamed |
| MIG6 | The host owns the published file and can edit it | `11-migrations.md` §4 — declared, not closed |
| MIG7 | `disableTransactions` plus partial failure equals an orphan object | `11-migrations.md` §4 — written idempotent |
| MIG8 | Two `migration:run` at once | `11-migrations.md` §4 — nothing to change, it gets tested |
| MIG9 | A capability active in config with its channel unpublished, and the reverse | `11-migrations.md` §4 — cross-checked at boot |
| MIG10 | `perTenantMigrations` is a single string per package | `11-migrations.md` §4 — one capability suffices; the limit is declared |
| MIG11 | Rollback: a channel is its own batch, and nobody designed that | `11-migrations.md` §4 — documented and tested |
| SR1 | A money defect is not fixed forward: three classes | `12-system-of-record.md` `SR1` |
| SR2 | Four ad-hoc lists of "money modules" that will diverge | `12-system-of-record.md` `SR2` — `MONEY_CRITICAL_MODULES`, six consumers |
| SR3 | Mass correction is a command, not a console | `12-system-of-record.md` `SR3` |
| SR4 | The point of no return is the host's: the cutover rite | `12-system-of-record.md` `SR4` |
| SR5 | `Experimental` and system of record are incompatible | `12-system-of-record.md` `SR5` |
| SR6 | Consistent and traceable is **not** correct | `12-system-of-record.md` `SR6` |
| RN1 | `isStubPublished` does not recognise the old slug | `13-rename-to-conto.md` §2 — `formerPackageNames` |
| RN2 | `migrationAliases` does not cover `backoffice` — the false exit | `13-rename-to-conto.md` §2 |
| RN3 | The rename goes **before** wave 0 | `13-rename-to-conto.md` §3 |
| RN4 | The boundary: package and vocabulary `conto`, tables `billing_*` | `13-rename-to-conto.md` §1 |
| RN5 | The 9 commands drag a row in a **CORE** gate | `13-rename-to-conto.md` §4 |
| RN6 | The 23 error **values** are not renamed: append-only | `13-rename-to-conto.md` §1 |
| RN7 | `aliases` and `OFFICIAL_SATELLITE_ALIASES`: `--with=billing` must still resolve | `13-rename-to-conto.md` §4 |
| RN8 | npm deprecation if it was ever published — verify before wave 0 | `13-rename-to-conto.md` §4 — **still unverified** |
| RN9 | The rental plan pins `billing` as a day-one tarball | `13-rename-to-conto.md` §4 |
| RN10 | Rename and capability split do not share a commit | `13-rename-to-conto.md` §3 |
| RN11 | The spec that proves it: `published: 0, skipped: 6` | `13-rename-to-conto.md` §5 |

<!-- count:closure-points end -->

**Seventy-two, not seventy-one — and now seventy-three.** The source declares seventy-one and its table lists
seventy-one, but its body develops `U4` in full while never adding it to the table; that is finding D2 below.
`U5` is the seventy-third and is a different kind of row: the first seventy-two answer defects in the source,
`U5` answers a question the source never asked. It sits in the same table because a reader looking for "where
did X land" should find every X in one place, and it carries its provenance in its own cell so nobody later
reads it as source material.

---

## 2. What the split itself found

Building the traceability ledger meant counting every table in both sources and cross-checking every
identifier. That produced five findings, recorded here rather than corrected in silence.

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| **D1** | The source says "fifty-one defects" and its tables enumerate **40** — 31 with a row of their own plus the nine compressed into the `S9…S17` cell. `T9`, `T17` and `T19` have **zero occurrences** in 1.652 lines; `T20` appears once, as the alias label on `S7`'s row | row count over L60–106, plus `grep -E '\bT(9\|17\|19\|20)\b'` | **Open question.** Either the prose over-counted, or eleven defects exist that never reached a table. The sources cannot tell which |
| **D2** | Seventy-one points declared, seventy-one in the table — and `U4` developed in the body (L829–841) with no row | id `grep` over L59–182 versus §8 | **Corrected.** `U4` is the seventy-second point above, and it is a real requirement (rental's nine money facts), not a duplicate |
| **D3** | The system-of-record section numbers its subsections 13.1–13.6, colliding with the rename section's 13.1–13.5. Two different blocks with the same numbering in one document | heading outline | **Corrected.** Renumbered `SR1`–`SR6` in `12-system-of-record.md`, with the collision noted there |
| **D4** | One line cites `S16` for the "Postgres enums for vocabularies that grow" defect, and positionally that is `S14`. Four independent cross-references — `S12`, `S13`, `S15`, `S17` — fit the linear map `S(8+k)` exactly, so the map holds and the citation is wrong. `S16` (partitioning incompatible with the PK) is never cited anywhere | `grep -nE '\bS(9\|1[0-7])\b'` | **Corrected**, with its evidence. Carrying a citation we know to be false into a new corpus is worse than fixing it with the reasoning beside it |
| **D5** | The closure pass promises a new "§0: execution model" in its own diff table and **never writes it**. It exists only as a table row | outline versus the diff table | **Corrected.** Its content lived outside the corpus, in a measured post-mortem, and now opens `14-execution-plan.md` |

### The consequence of D1 and D4: nine defects that had no id

`S9`–`S17` lived in a single table cell, so none could be cited individually. They are opened into nine named
rows in `01-context-and-defects.md` §2. Four are confirmed by direct citation (`S12`, `S13`, `S15`, `S17`);
five (`S9`, `S10`, `S11`, `S14`, `S16`) rest on the positional fit alone, and that is stated there rather than
assumed.

### The three the validation pass added

Contrasting the corpus against an operational checklist written from it produced three more. The first two
the gate could not see because nothing pinned them; the third **no structural gate can ever see**.

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| **D6** | The five red-team rounds and the nineteen risks both used `R<n>`, **inside one document**. It is the collision invariant 66 forbids everywhere else, and the checker missed it because only the risks were in the identifier inventory | `14-execution-plan.md` carried `R1`–`R5` as rounds and `R1`–`R18` as risks | **Corrected.** The rounds are `RT1`–`RT5`, and they are now in the inventory, with a control fixture asserting `RT3` is not satisfied by `R3` |
| **D7** | The corpus said **60** guards in one document and **63** in another | Verified against `scripts/check.mjs`: 63 unique `check-*.mjs` references. The source plan said 60 | **Corrected to 63**, with the evidence beside it. This is the corpus's own last maintenance bomb — a prose count drifting from the thing it counts — firing on the corpus |
| **D8** | Wave 8 compressed the red-team table to five names and **lost the concrete examples** the source carried (*"two discounts reordered to pay less"*, *"a plan change placed on the period boundary so the proration comes out zero"*) | Source §7 versus the wave-8 row | **Restored** in full as `14-execution-plan.md` §2.1. **Not closeable**: it is neither an id nor a count, so no structural gate could have caught it |

D8 is the honest bound of this whole ledger made concrete. The gate proves every line was *claimed*; it cannot
prove the claim was *honoured*. That is what the per-doc `Source:` line is for, and why reading three
documents against their ranges by hand is part of the verification recipe rather than an optional extra.

### The one the plurality decision added

Deciding `U5` meant reading the webhook path end to end, and that produced a defect in **shipped code** that
neither the split nor the validation pass could have reached, because neither had a reason to look there.

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| **D9** | `billing_processed_events` keys webhook idempotency on `event_id` **alone** — it is the primary key and the controller writes `ON CONFLICT (event_id) DO NOTHING`, with `provider` a plain column outside the key. The three drivers' id spaces are unrelated and only one is the provider's own: Stripe passes the real `event.id`, **Lemon Squeezy has no stable id and the driver synthesises one from a hash of the raw body**, and Paddle maps an absent id to **the empty string**. A collision does not fail loudly — the duplicate branch logs at `debug` and returns `200`, so the provider is told the event was accepted and the effect never happens | [billing_webhook_controller.ts:42-46](packages/billing/src/controllers/billing_webhook_controller.ts#L42-L46) · `0003_create_billing_processed_events_table.stub:23` · [lemon_squeezy_mapper.ts:120-132](packages/billing/src/drivers/lemon_squeezy/lemon_squeezy_mapper.ts#L120-L132) · [paddle_mapper.ts:149](packages/billing/src/drivers/paddle/paddle_mapper.ts#L149) | **Corrected in the design.** The key becomes `(provider, event_id)` (invariant 79, stub `0044`), and an event with no id is refused rather than stored under `''`. **Two halves, and the second is not about plurality at all:** Paddle's `?? ''` gives every id-less delivery the same key today, with one provider, so the first absorbs all the rest. That half is a live defect and it is why the rekey lands in the `subscriptions` capability, where a mirror-mode host gets it |

D9 is worth naming for a second reason. The gate over this corpus proves coverage of the **sources**; it has
nothing to say about the **code** the sources describe. Every finding from D1 to D8 came from reading the two
plans against each other. D9 came from being asked a question the plans did not answer and having to open the
repository to answer it — which is the only method that has ever found this class of defect here.

### The one that came from checking a property the corpus claimed

Asked to confirm that the capability model is a clean DAG with declared dependencies, the graph was walked
mechanically rather than read. **The property holds** — acyclic, single-rooted at `subscriptions`, all four
documented host profiles transitively closed, and the published file counts (7 / 36 / 39 / 44) equal to the
sum over each closed set. What did not hold was the mechanism underneath it.

| # | Finding | Evidence | Disposition |
|---|---|---|---|
| **D10** | Three defects in one place, all in `11-migrations.md` §3. **(a)** `CapabilitySpec.migrations` was annotated *"ordered subset, prerequisites first"* — i.e. the **transitive** list — while §6's inventory lists each capability's **own** stubs. Two representations of one fact, and the hand-maintained one is the transitive one: adding a single stub to `ledger` would mean editing `usage`, `pricing`, `documents` **and** `marketplace`, where forgetting one publishes a capability whose tables do not exist. **(b)** The graph was a markdown table with **nothing checking it is a graph**: no acyclicity check, and a total `Record` cannot substitute for one, since a cycle has every entry present and every type right | §3's annotation against §6's per-capability counts · a topological sort run over the declared edges | **Corrected.** `migrations` is **own-only**; `resolveCapabilities()` derives the closure, the topological order and the deduplicated stub list, and throws `capability_graph_cyclic` when the sort cannot complete. Self-sufficiency becomes a property of the resolver instead of a rule people are asked to remember. Invariants 84 and 85, plus `check-conto-capability-graph.mjs` with an injected-cycle control fixture |
| **D10(c)** | The same §3 table — whose stated purpose is to show that `Record<ContoCapability, CapabilitySpec>` is **total** — was itself **missing `wallet`**, which §6's inventory carries as a row and the prose beside it discusses by name. Seven rows for eight capabilities | the requires table against the inventory table in the same document | **Corrected.** `wallet` requires `ledger` (an account type without accounts is nothing), declares `migrations: []` and entry `/ledger`. It is a leaf, so the graph stays acyclic and no file count moves. The lesson is the one the finding is about: **a total `Record` in code refuses to compile; a table in markdown reads as if it were complete** |

**The cycle is not a hypothetical, and that is why (b) matters.** `ledger` owns
`0009_switch_billing_customers_to_view`, which transforms `billing_customers` — a **`subscriptions`** table.
A reader who notices that and adds `subscriptions.requires = ['ledger']` closes the loop
`ledger → subscriptions → ledger`, and before this correction nothing in the design would have said a word.

**And a third thing fell out of the same reading:** `MIG2`'s closure check ran over a capability's **own**
array. Under own-only arrays that is a false red on `0009` itself, which alters a table its own array does not
create — and the natural way to silence a false red is to add `billing_customers` to the allowlist of
*external* tables, where it does not belong: it is a prerequisite's table, not an outsider's. The check now
runs over the **resolved** set, with `0009` as its negative control.

### Open questions

1. **The eleven-defect gap of D1.** Not resolved, and not resolvable from the sources.
2. **`RN8`**: whether `@adonisjs-lasagna/billing` ever reached npm. Requires network.
3. Both are listed in `README.md` under the decisions the user owns.

`U5` closed the one open question the previous pass left in this file's place — whether the plural schema or
the singular runtime was the design — and it closed it in favour of plurality. What it did **not** close, and
what nobody should read it as closing: whether a real host wants two providers at once. The design now permits
it, defaults to one, and reports an unused one as inert.

---

## 3. How the two sources were merged

The closure pass carried a section-by-section diff over the original design. That diff is **applied in place**
throughout this bundle rather than kept as a visible second layer: the documents read as one closed corpus, and
this file is the only place the two-layer history is recorded.

| Original section | What happened to it |
|---|---|
| Header | Retitled to Conto; the closure record became this file |
| §2 Audit | The two false citations corrected (`N9`), and the origin of `T-idem` stated |
| §4 Live defects | Gained `N1`, `N2`, `N4`, `N5`, `B5`'s checkout no-op, and `TS1`'s `useUnknownInCatchVariables` |
| §5.2 Types | Gained `UnitRate` beside `Money`, `applyRate` as the only bridge, and the bridge to the AI meter |
| §5.4 Data layer | Ledger via `qualifyBackofficeTable`; documents by `placement`; invariant 33 split; `billing_provider_identities` |
| §5.5 Adonis | `perTenantMigrations` with its exact mould and the ask to core; `businessModel` mandatory |
| §5b S | The chaos tier corrected: a restoration contract with a meta-spec, not a private database |
| §6 Invariants | Gained 71–76; invariant 33 split; the invariant-30 scan scoped by module; counts updated. **Later: 77 from the single-writer privilege, and 78–83 from `U5`** |
| §7 Waves | Wave 0 gained the adoption contract, the conformance kit, the chaos tier and the fold verification; wave 3 points at `packages/quotas`; wave 5 gained the fiscal cutover |
| §8 Errors | Rewritten as `09-errors-and-types.md` |
| §9 Tests | The in-house property harness, the 37-catastrophe catalogue, isolation and performance as gates, the coverage floor, the real command prefix |
| §12 Karimoto | The nine money facts as a traceability table, and the two legs with acceptance criteria |
| §13 Open decision | Became a **decision** (`B1`) |
| §16–17 Files | Updated for `packages/quotas`, `unit_rate.ts`, `host_conformance.ts`, the property harness, the chaos binary, `tenant_migrations/`, conto's `tsconfig.json`, eslint, CI and the manifest |
| New sections | Universality, ordering against core, sizing and reversal, error handling, TypeScript, tests, migration channels, migration inventory, the rename, the system of record, and the execution model |
| Whole document | `billing` → `conto` in config, commands, exception, types, contracts, guards and scan names. **Table prefixes and the 23 error values were NOT touched** |

---

## Honesty bound

**This record says where each point landed, not that each point is right.** Seventy-two closure points fixed a
plan that could not start; they did not make the design correct, and nothing here has been executed.

And the five findings above are what a mechanical pass over two documents can see: miscounts, collisions,
broken cross-references, a promised section that was never written. It cannot see a wrong argument that is
internally consistent. The traceability gate has the same limit, and says so.
