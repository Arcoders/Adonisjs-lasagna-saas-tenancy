# Traceability: the ledger that proves the split lost nothing

This file is not an index. It is the **coverage claim** for the two source plans this bundle was split from,
and `check-traceability.mjs` measures the claim against the tree and against the sources themselves.

The bundle was assembled by splitting two Spanish plan files, one the continuation of the other, totalling
3.051 lines. Prose promising "nothing was lost" is worth nothing, so the promise is expressed as tables a
script can check — four here, plus one property it reads out of another document:

| # | Table | What it makes checkable |
|---|---|---|
| 1 | **Documents** | every file this bundle claims to have exists |
| 2 | **Source coverage** | every line of both sources is claimed by exactly one target doc — no gap, no overlap |
| 2b | **Derived documents** | a doc that carries no split material declares itself; one that is neither claimed nor declared is an orphan |
| 3 | **Identifier inventory** | every load-bearing id survived the move, and landed where this table says |
| 4 | **Pinned counts** | every number written in prose equals the rows — or the numbering coverage — of the table it counts |
| — | **The capability graph** *(not a table here: read out of `11-migrations.md`)* | the dependency graph is acyclic and single-rooted, every edge names a declared capability, and every documented host profile is transitively closed with a file count equal to its closed set |

The sources are frozen and live outside this repo:

| Key | Path | Lines |
|---|---|---|
| `P1` | `~/.claude/plans/el-satelite-billing-quiero-peppy-lemon.md` | 1652 |
| `P2` | `~/.claude/plans/okay-cerrar-los-puntos-vast-popcorn.md` | 1399 |

Point the checker at them with `--sources=<dir>` or `CONTO_DESIGN_SOURCES`. If it cannot read them it
**fails** rather than skipping: a coverage check that cannot see the source cannot claim coverage. That is the
same failure this corpus denounces in a chaos tier that passes empty through a broken glob.

**What this ledger does NOT prove.** It proves *structural* coverage of the **sources**. It cannot prove an
argument survived translation from Spanish into English — that is what the per-doc `Source:` provenance line
is for, since any reader can open the exact source range behind a doc and diff it by hand. And it has nothing
to say about **material that is not from the sources at all**. `U5` and invariants 78–83 are post-split
decisions: they are covered by the identifier inventory and the pinned counts, and by nothing else. Every doc
carrying such material says so in its own `Source:` line, which is the only mechanism there is for it. The
gate makes the manual check cheap; it does not replace it.

---

## 1. Documents

29 files: 28 markdown and 1 `.mjs`. Eighteen are **split** from the sources and claim a line range below;
eleven claim no range and declare themselves in §2b. The seven secure-rebuild documents, `17` through `23`,
are among the eleven: they were written against the 45 audited findings rather than split from either source
plan, so they claim no range and are **declared derived**, which is what keeps them from failing the gate as
orphans.

<!-- count:documents start -->

| File | What it holds |
|---|---|
| `README.md` | framing, doc table, reading order, status, open decisions |
| `00-foundation.md` | the constitution: D1–D8, the verified baseline, per-wave discipline, the honesty bound |
| `01-context-and-defects.md` | P1 §1 · §2 (C/S/T) · §4 live defects · P2 §4 (N1–N14 less N3, N14) |
| `02-money-and-parties.md` | P1 §5.2 · `UnitRate`/`applyRate` (N3) · `Party`/`partyTenantScope` |
| `03-ledger-and-data.md` | P1 §5.3 · §5.4 · §5.5 · §13 · B1 placement · B2 · B5 · N14 (33a/33b/33c) |
| `04-extension-and-adoption.md` | P1 §5.1 the seven surfaces · §5d.3 collisions · P2 §18 (U1–U3) |
| `05-integrity-gaps.md` | P1 §5b A–T, with the chaos-tier correction from P2 |
| `06-product-parity.md` | P1 §5c: the three Cashier passes and the five audited designs X.1–X.5 |
| `07-public-surface.md` | P1 §5d.1 import closure · §5d.2 sugar and postures |
| `08-invariants.md` | the invariants, with 33 split into 33a/33b/33c and 86–140 added by the secure rebuild |
| `09-errors-and-types.md` | P1 §8 · P2 §21 (E1–E7) · P2 §22 (TS1–TS5) |
| `10-testing.md` | P1 §9 · P2 §23 (X1–X4, the 37 catastrophes) · P2 §9 corrected (property tier, M3) |
| `11-migrations.md` | P2 §24 (MIG1–MIG11, B4) · §25 (the stub inventory) |
| `12-system-of-record.md` | P2 §26 (SR1–SR6): defect taxonomy, cutover rite, graduation |
| `13-rename-to-conto.md` | P2 §27 (RN1–RN11) — item zero, before wave 0 |
| `14-execution-plan.md` | §0 execution model · P1 §7 waves · P2 §19 ordering · §20 sizing · §18 risks |
| `15-maintenance-bombs.md` | P1 §10 bombs · §11 plan self-review · §12 Karimoto · P2 U4 |
| `16-operational-checklist.md` | **derived**: the when/who view, and the six typed literals that single-source it |
| `17-database-trust-model.md` | **derived**: principals, ownership, the single writer, grants, the platform scope, row-level isolation, the `billing_customers` view |
| `18-ledger-chain-and-verification.md` | **derived**: the per-tenant hash chain, its six constraints, the walk, the checkpoint and the verify command |
| `19-exactness-at-the-boundaries.md` | **derived**: one codec, the `conto_minor` domain, the driver parser probe, the AI cost bridge |
| `20-movement-identity-and-the-outbox.md` | **derived**: occurrence identity, the intent row, determinism across the host boundary, webhook seniority, the arbiter rekey |
| `21-outbound-containment.md` | **derived**: the movement classification, the kill switch, the ceiling, the hold, the authorization rail |
| `22-allocation-arithmetic.md` | **derived**: order of operations, the split and its residue, rounding, the overdraft floor and the return bounds |
| `23-the-invariant-ledger.md` | **derived**: `INVARIANT_LEDGER`, the seven bindings `L1`–`L7`, the prose-numeral pass, the engine-binding doctor row |
| `CLOSURE-RECORD.md` | the 73 points, and findings D1–D10 |
| `REMEDIATION.md` | **derived**: each of the 45 audited findings mapped to the document, invariant, mechanism, tier and test that closes it |
| `TRACEABILITY.md` | this file |
| `check-traceability.mjs` | the gate |

<!-- count:documents end -->

---

## 2. Source coverage

Each range starts at a heading in the source and ends the line before the next. Together they must tile
`P1 1–1652` and `P2 1–1399` exactly.

<!-- count:coverage start -->

| Source | Lines | Target doc | What it is |
|---|---|---|---|
| P1 | 1–7 | `README.md` | title and framing |
| P1 | 8–42 | `01-context-and-defects.md` | §1 Contexto |
| P1 | 43–108 | `01-context-and-defects.md` | §2 Audit of the four input documents (C1–C6, S1–S17, T1–T20) |
| P1 | 109–147 | `00-foundation.md` | §3 Governing doctrine D1–D8 |
| P1 | 148–178 | `01-context-and-defects.md` | §4 Live defects verified in the code (9) |
| P1 | 179–206 | `04-extension-and-adoption.md` | §5 header and §5.1 the seven extension surfaces |
| P1 | 207–303 | `02-money-and-parties.md` | §5.2 Fundamental types: Money, Minor, Party, partyTenantScope |
| P1 | 304–337 | `03-ledger-and-data.md` | §5.3 Movement recipes |
| P1 | 338–363 | `03-ledger-and-data.md` | §5.4 The data layer |
| P1 | 364–393 | `03-ledger-and-data.md` | §5.5 AdonisJS integration |
| P1 | 394–563 | `05-integrity-gaps.md` | §5b A–T: what none of the input documents contemplated |
| P1 | 564–800 | `06-product-parity.md` | §5c Product parity: the Cashier lesson, three passes, five designs |
| P1 | 801–806 | `07-public-surface.md` | §5d header |
| P1 | 807–871 | `07-public-surface.md` | §5d.1 import closure and §5d.2 the sugar |
| P1 | 872–889 | `04-extension-and-adoption.md` | §5d.3 composing without collisions |
| P1 | 890–972 | `08-invariants.md` | §6 Invariants 1–70 |
| P1 | 973–1259 | `14-execution-plan.md` | §7 Waves 0–8 |
| P1 | 1260–1293 | `09-errors-and-types.md` | §8 Error handling |
| P1 | 1294–1419 | `10-testing.md` | §9 Test strategy: five tiers, the coverage gate, the hostile suite, the ace matrix |
| P1 | 1420–1489 | `15-maintenance-bombs.md` | §10 Maintenance bombs and the gate that defuses each |
| P1 | 1490–1537 | `15-maintenance-bombs.md` | §11 Vulnerability review of the plan itself |
| P1 | 1538–1557 | `15-maintenance-bombs.md` | §12 Karimoto as acceptance criterion |
| P1 | 1558–1572 | `03-ledger-and-data.md` | §13 The open decision, closed by B1 |
| P1 | 1573–1582 | `00-foundation.md` | §14 Explicitly out of scope |
| P1 | 1583–1596 | `00-foundation.md` | §15 Cross-cutting notes and cadence |
| P1 | 1597–1617 | `14-execution-plan.md` | §16 Verification |
| P1 | 1618–1652 | `14-execution-plan.md` | §17 Critical files |
| P2 | 1–9 | `README.md` | title and framing |
| P2 | 10–58 | `01-context-and-defects.md` | §1 Contexto: the four rigor gaps and the decisions taken |
| P2 | 59–184 | `CLOSURE-RECORD.md` | §2 The seventy-one points in ten families |
| P2 | 185–213 | `03-ledger-and-data.md` | §3 header and B1: placement becomes configuration |
| P2 | 214–242 | `03-ledger-and-data.md` | B2: perTenantMigrations, the mould and the ask to core |
| P2 | 243–280 | `14-execution-plan.md` | B3: the quota_service.ts collision |
| P2 | 281–294 | `11-migrations.md` | B4: requires:["quotas"] warns instead of failing |
| P2 | 295–330 | `03-ledger-and-data.md` | B5: a tenant has N provider identities, each with its role |
| P2 | 331–332 | `01-context-and-defects.md` | §4 header |
| P2 | 333–371 | `02-money-and-parties.md` | N3: a unit price is not an amount |
| P2 | 372–398 | `01-context-and-defects.md` | N4 and N5: the settle delta, and fail-closed being unreachable |
| P2 | 399–409 | `01-context-and-defects.md` | N13: the invariant-30 scan would be born red |
| P2 | 410–425 | `03-ledger-and-data.md` | N14: Invariant 33 is not implementable as written |
| P2 | 426–453 | `01-context-and-defects.md` | N1, N2, N6–N12: the one-line ones |
| P2 | 454–570 | `09-errors-and-types.md` | §21 Error handling, nothing silenced (E1–E7) |
| P2 | 571–649 | `09-errors-and-types.md` | §22 Enterprise-grade TypeScript (TS1–TS5) |
| P2 | 650–788 | `10-testing.md` | §23 Tests: the happy path and the catastrophes (X1–X4) |
| P2 | 789–828 | `04-extension-and-adoption.md` | §18 Universality (U1–U3) |
| P2 | 829–841 | `15-maintenance-bombs.md` | U4: the nine rental money facts as a traceability gate |
| P2 | 842–942 | `11-migrations.md` | §24 Migration channels by capability (MIG1–MIG11) |
| P2 | 943–1005 | `11-migrations.md` | §25 Migration inventory by wave: 39 stubs |
| P2 | 1006–1032 | `14-execution-plan.md` | §19 Ordering against the core plan |
| P2 | 1033–1098 | `14-execution-plan.md` | §20 Sizing, reversal and points of no return |
| P2 | 1099–1184 | `13-rename-to-conto.md` | §27 The rename to @adonisjs-lasagna/conto (RN1–RN11) |
| P2 | 1185–1247 | `12-system-of-record.md` | §26 What changes the day we are the system of record (SR1–SR6) |
| P2 | 1248–1277 | `10-testing.md` | §9 corrected: the property tier, built in-house (M3) |
| P2 | 1278–1311 | `CLOSURE-RECORD.md` | §16 The diff over the billing plan, section by section |
| P2 | 1312–1376 | `14-execution-plan.md` | §17 Verification |
| P2 | 1377–1399 | `14-execution-plan.md` | §18 Risks (R1–R18, R2b) |

<!-- count:coverage end -->

---

## 2b. Derived documents

A document that claims no source range is legitimate — a cross-cutting view is not split material — but it
has to **say so**. A document that is neither claimed in §2 nor declared here is an **orphan**, and the gate
fails on it. Eleven qualify, and the ledger and the gate are two of them — writing them in beats exempting
them in the script, where the exemption would be invisible. Declaring one that also claims a range is equally an error: it cannot be both.

<!-- count:derived start -->

| Doc | Why it claims no range |
|---|---|
| `16-operational-checklist.md` | assembled across all sixteen split documents plus the typed literals; it reorders the corpus by when-and-who rather than carrying source material of its own |
| `TRACEABILITY.md` | it *is* the coverage claim; a ledger that claimed a range of the thing it measures would be circular |
| `check-traceability.mjs` | the gate, not content |
| `17-database-trust-model.md` | written against audited findings `F7`, `F25`, `F26`, `F29`, `F30`, `F31`, `F35`, not split from a source range |
| `18-ledger-chain-and-verification.md` | written against `F3`, `F5`, `F23`, `F24`, `F43` |
| `19-exactness-at-the-boundaries.md` | written against `F2`, `F15`, `F17`, `F18`, `F19`, `F20` |
| `20-movement-identity-and-the-outbox.md` | written against `F11`, `F12`, `F13`, `F28`, `F39`, `F44`, `F45` |
| `21-outbound-containment.md` | written against `F9`, `F27`, `F32`, `F33`, `F34`, `F42` |
| `22-allocation-arithmetic.md` | written against `F1`, `F16`, `F21`, `F22`, `F36`, `F37`, `F38` |
| `23-the-invariant-ledger.md` | written against `F4`, `F6`, `F8`, `F10`, `F14`, `F40`, `F41` |
| `REMEDIATION.md` | the evidence artifact for all 45; it maps findings to closures and carries no source material |

<!-- count:derived end -->

---

## 3. Identifier inventory

Every id below is matched with `\b<id>\b` against its target doc. The collisions in this corpus are handled
by that word boundary and were checked: `C1`–`C6` against `C13`–`C18`, `T1`–`T20` against `TS1`–`TS5`,
`MIG1` against `MIG11`, `X1`–`X4` against `X.1`–`X.5` (the escaped dot separates them), and `R1`–`R19`
against wave `R`, which never appears as a bare token.

<!-- count:identifiers start -->

| Family | Ids | Target doc |
|---|---|---|
| Structural corrections (P1 §2) | `C1` `C2` `C3` `C4` `C5` `C6` | `01-context-and-defects.md` |
| Schema defects (P1 §2) | `S1` `S2` `S3` `S4` `S5` `S6` `S7` `S8` `S9` `S10` `S11` `S12` `S13` `S14` `S15` `S16` `S17` | `01-context-and-defects.md` |
| TypeScript defects (P1 §2) | `T1` `T2` `T3` `T4` `T5` `T6` `T7` `T8` `T10` `T11` `T12` `T13` `T14` `T15` `T16` `T18` `T20` `T-idem` | `01-context-and-defects.md` |
| Code facts the plan got wrong (P2 §4) | `N1` `N2` `N4` `N5` `N6` `N7` `N8` `N9` `N10` `N11` `N12` `N13` | `01-context-and-defects.md` |
| Unit price (P2 §4) | `N3` | `02-money-and-parties.md` |
| Blockers on data placement and identity | `B1` `B2` `B5` `N14` | `03-ledger-and-data.md` |
| Universality (P2 §18), plus `U5` — the post-split plurality decision | `U1` `U2` `U3` `U5` | `04-extension-and-adoption.md` |
| The five audited designs (P1 §5c) | `X.1` `X.2` `X.3` `X.4` `X.5` | `06-product-parity.md` |
| Error handling (P2 §21) | `E1` `E2` `E3` `E4` `E5` `E6` `E7` | `09-errors-and-types.md` |
| TypeScript rigor (P2 §22) | `TS1` `TS2` `TS3` `TS4` `TS5` | `09-errors-and-types.md` |
| Tests (P2 §23) and the property tier | `X1` `X2` `X3` `X4` `M3` | `10-testing.md` |
| Migration channels (P2 §24) | `B4` `MIG1` `MIG2` `MIG3` `MIG4` `MIG5` `MIG6` `MIG7` `MIG8` `MIG9` `MIG10` `MIG11` | `11-migrations.md` |
| System of record (P2 §26) | `SR1` `SR2` `SR3` `SR4` `SR5` `SR6` | `12-system-of-record.md` |
| The rename (P2 §27) | `RN1` `RN2` `RN3` `RN4` `RN5` `RN6` `RN7` `RN8` `RN9` `RN10` `RN11` | `13-rename-to-conto.md` |
| Plan apparatus and ordering | `B3` `M1` `M2` `M4` | `14-execution-plan.md` |
| Risks (P2 §18) | `R1` `R2` `R2b` `R3` `R4` `R5` `R6` `R7` `R8` `R9` `R10` `R11` `R12` `R13` `R14` `R15` `R16` `R17` `R18` `R19` | `14-execution-plan.md` |
| Red-team rounds (P1 §7) — `RT`, not `R`, because the risks own that letter | `RT1` `RT2` `RT3` `RT4` `RT5` | `14-execution-plan.md` |
| Karimoto traceability | `M5` `U4` | `15-maintenance-bombs.md` |
| Audited findings the secure rebuild closes | `F1`–`F45` | `REMEDIATION.md` |
| The invariant ledger's bindings | `L1` `L2` `L3` `L4` `L5` `L6` `L7` | `23-the-invariant-ledger.md` |

<!-- count:identifiers end -->

### `S9`–`S17`: nine defects that had no id of their own

P1 compresses nine schema defects into a **single table cell** (`S9…S17`), so none of them can be cited
individually. This bundle opens them into nine named rows. The mapping is positional, and four independent
cross-references in P1 confirm it — they fit the linear map `S(8+k)` exactly:

| Id | Defect | Confirmed elsewhere in P1? |
|---|---|---|
| `S9` | Difference typed against a non-negative domain | positional only |
| `S10` | Credit note not representable | positional only |
| `S11` | `CHECK (amount = quantity * unit_price)` blocks discounts | positional only |
| `S12` | `held_balance` that nothing maintains | **yes** — §5.4 L356 |
| `S13` | No `tenant_id`, no RLS | **yes** — §5.2 L274 |
| `S14` | Postgres enums for vocabularies that grow | **yes, but miscited** — L1095 calls it `S16` (finding D4) |
| `S15` | No currency validation between entry and account | **yes** — §5.4 L353 |
| `S16` | Partitioning incompatible with the primary key | never cited |
| `S17` | Immutability that does not cover `TRUNCATE` | **yes** — §5.4 L354 |

Five of the nine (`S9`, `S10`, `S11`, `S14`, `S16`) rest on the positional fit alone. That is stated here
rather than assumed, because a deduction presented as a source fact is how a corpus acquires a claim nobody
can trace.

---

## 4. Pinned counts

The checker reads the block between `<!-- count:<id> start -->` and `<!-- count:<id> end -->` in the target
doc and counts matches of the pattern. This is the mechanism of
`packages/ai/tests/@architecture/docs/ai_doc_counts_documented.spec.ts`, which exists in this repo because an
invariant table drifted for a whole wave and no gate could see it — the same defect the last row of P1 §10
names.

Each row names a **kind**, not a regex. The regexes live in the script, in one place, behind its
`--self-test`. Putting them in this table was tried and rejected: inside a markdown cell a `|` must be written
`\|`, and `\|` is also regex for a literal pipe, so `^\|` means both "row starts with a pipe" and "start-of-line
or 33abc" depending on who unescapes first. A pattern that means two things is not a gate.

Four kinds, and `table-row` covers eleven of the fifteen:

- **`table-row`** — data rows of every markdown table in the block: lines starting with `|`, minus the
  separator lines, minus the header line above each separator. Works unchanged when a block holds several
  sub-tables, which is why the 37 catastrophes count correctly across their six sub-tables A–F.
- **`heading`** — lines matching `^### `.
- **`stub-name`** — occurrences of a migration filename, `` `NNNN_snake_case` `` or `` `<ts>_snake_case` ``.
- **`item-range`** — **numbering coverage**, not rows. Each row's first cell carries one item (`14`) or a
  range (`14–21`), and the union must be exactly `1…N` with no gap. This is what lets the checklist
  *reference* the 37 catastrophes enumerated in `10-testing.md` instead of duplicating them into a second
  table that would drift — which is the defect `SR2` exists to prevent. A sub-item (`11b`) folds onto its
  number.

<!-- count:counts start -->

| Id | What it counts | Expected | Doc | Kind |
|---|---|---|---|---|
| `invariants` | invariant rows — 140 invariants, but 33 occupies three rows (33a, 33b, 33c) | 142 | `08-invariants.md` | `table-row` |
| `integrity-gaps` | §5b sections A–T | 20 | `05-integrity-gaps.md` | `heading` |
| `bombs` | maintenance bombs | 66 | `15-maintenance-bombs.md` | `table-row` |
| `plan-vulnerabilities` | defects found in the plan's own design | 31 | `15-maintenance-bombs.md` | `table-row` |
| `karimoto-facts` | things the demo did by hand | 9 | `15-maintenance-bombs.md` | `table-row` |
| `closure-points` | the closure points, plus `U5` which is a post-split decision rather than a closure point | 73 | `CLOSURE-RECORD.md` | `table-row` |
| `catastrophes` | injected failures in the chaos catalogue | 37 | `10-testing.md` | `table-row` |
| `mig-traps` | publication traps | 11 | `11-migrations.md` | `table-row` |
| `migration-stubs` | new migration files | 48 | `11-migrations.md` | `stub-name` |
| `risks` | risk rows | 20 | `14-execution-plan.md` | `table-row` |
| `checklist-items` | numbering coverage of the operational items | 80 | `16-operational-checklist.md` | `item-range` |
| `db-guarantee-proofs` | database guarantees proven with raw SQL | 44 | `16-operational-checklist.md` | `table-row` |
| `doctor-checks` | what `tenant:conto:doctor` reports | 40 | `16-operational-checklist.md` | `table-row` |
| `gate-ids` | gates that cannot be bought with happy paths | 10 | `16-operational-checklist.md` | `table-row` |
| `wave-gates` | waves with a merge gate (R, 0, 1a, 1b, 2–8) | 11 | `16-operational-checklist.md` | `table-row` |

<!-- count:counts end -->

Fifteen counts are pinned, not every number in the corpus. A count is pinned when its rule is unambiguous; a
fragile rule is worse than none, because the first person it inconveniences will weaken it — which is exactly
what P1 predicts for its own `grep -riE "pan|cvv"` scan that matches `panel` and `company`.
