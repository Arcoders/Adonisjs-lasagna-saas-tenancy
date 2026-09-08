# Conto: Universal Monetization — Design Bundle

> **Source:** P1 L1–7 · P2 L1–9

**STATUS: this is DESIGN, and it is neither approved nor executed.** Nothing here is implemented; no
behaviour in `C:\multitenancy-package` changes because these documents exist. The satellite is still
`@adonisjs-lasagna/billing` on disk — the rename to `@adonisjs-lasagna/conto` is item zero of the plan, not a
thing that has happened. Read `13-rename-to-conto.md` before assuming any `conto` name exists.

This bundle turns `packages/billing` from a **mirror of provider subscription state** into a **system of
record for money**: a double-entry ledger, priced usage, sealed fiscal documents, wallets and a marketplace,
each landing with the gates that hold it up. That transition is **one-way** — once we issue the document, we
cannot go back to reflecting the provider's without losing fiscal traceability — which is why so much of this
corpus is about what must be true *before* the first host crosses it.

## The framing principle

**A money system earns trust from mechanism, never from intention.** Every claim in these documents is
attached to the thing that enforces it: a total `Record` that fails compilation, a Postgres constraint or
trigger that refuses the commit, a source scan with a control fixture, or a spec that injects the real
failure. Where a control cannot be enforced, the doc says so in its honesty bound rather than implying
coverage it does not have.

Two corollaries the whole corpus leans on. **The database is the last line of defence** (D3): a bug in the
service must not be able to create money, because Postgres refuses. And **a gate that cannot say how much it
looked at cannot say it looked** (D2): every scan reports its count, because a green run over an empty glob
is indistinguishable from a clean one otherwise.

## The documents

Read in this order. It is also, deliberately, close to the build order — `foundation → defects → money →
ledger` — with the rename sitting before everything as item zero.

| # | Doc | One line |
|---|---|---|
| 0 | [`00-foundation.md`](./00-foundation.md) | The constitution: doctrine D1–D8, the baseline verified against the code (including the rigor apparatus that does **not** exist), the `conto`/`billing` naming boundary, per-wave discipline, the honesty bound, and the section template. Where a topic doc disagrees with it, this file is right. |
| 1 | [`01-context-and-defects.md`](./01-context-and-defects.md) | Why the package cannot express a marketplace, the audited defects of the input documents (C1–C6, S1–S17, T1–T20, T-idem), the nine defects live in shipped code, and the fourteen facts the plan assumed and got wrong (N1–N14). The nine `S9`–`S17` defects are opened out of the single table cell that used to hold them. |
| 2 | [`02-money-and-parties.md`](./02-money-and-parties.md) | `Money`, `Minor`, `MoneyBag`, and `UnitRate` — the multiplicand, because a price of €0.000003 per token rounds to zero in cents (N3). `Party` and `partyTenantScope`, which is what turns isolation from "remember to filter" into a column the database can protect. |
| 3 | [`03-ledger-and-data.md`](./03-ledger-and-data.md) | Named movement recipes (which is what makes idempotency keys derivable rather than generated), the tables and the guarantees the engine holds, where level-2 money lives (B1: ledger always in `backoffice`, documents by config), and a tenant's N provider identities (B5). |
| 4 | [`04-extension-and-adoption.md`](./04-extension-and-adoption.md) | The seven extension surfaces with their contract versions, the three rules that stop two plugins fighting over one id, what a host must supply for the package to boot (U1–U3), and **provider plurality** — a tenant holding identities on several payment providers at once, with the provider belonging to the identity rather than to the installation (U5). |
| 5 | [`05-integrity-gaps.md`](./05-integrity-gaps.md) | The twenty things (A–T) that decide whether the ledger balances against the **bank** rather than only against itself: money in transit, provider fees, rounding residue, the refund graph, frozen timezones, versioned canonical fields, and the rest. |
| 6 | [`06-product-parity.md`](./06-product-parity.md) | The Cashier comparison, reframed: Cashier is cheap because it owns almost nothing. Everything it gets free from Stripe becomes ours to build the day we issue the document. Plus the five complete designs X.1–X.5, audited. |
| 7 | [`07-public-surface.md`](./07-public-surface.md) | How a host that sells nothing avoids loading the marketplace engine — capability subpaths, lazy binding, and a declared import closure with a gate that walks the real module graph. Plus the sugar, and the line it does not cross: sugar builds inputs, never moves money. |
| 8 | [`08-invariants.md`](./08-invariants.md) | Every invariant, each with the mechanism that holds it. Invariant 33 is split into 33a/33b/33c because, as written, it was not implementable. |
| 9 | [`09-errors-and-types.md`](./09-errors-and-types.md) | Nothing silenced (E1–E7): three total `Record`s over `ContoErrorCode`, one config-refusal funnel, the guard registry and its four-step act, and the hardened `.catch()` scan. Plus the TypeScript a money package needs (TS1–TS5), starting with `useUnknownInCatchVariables`. |
| 10 | [`10-testing.md`](./10-testing.md) | Five tiers, the catalogue of 37 catastrophes with the seam each is injected at, the chaos tier billing does not have, and the in-house property harness. Plus the two gates that stop a green being bought with happy paths. |
| 11 | [`11-migrations.md`](./11-migrations.md) | Migration channels by capability (MIG1–MIG11), why the obvious shortcut introduces three silent defects, and the stub-by-stub inventory: 40 new files, and the uncomfortable number that only appears once you count. Also the **capability DAG** — acyclic, single-rooted, with `usage` and `pricing` as siblings rather than a chain — and the resolver that derives the published stub list from it. |
| 12 | [`12-system-of-record.md`](./12-system-of-record.md) | What changes the day we are the system of record (SR1–SR6): a money defect is not fixed forward, the mass-correction command built before it is needed, the per-host cutover rite, and graduation out of `Experimental`. |
| 13 | [`13-rename-to-conto.md`](./13-rename-to-conto.md) | Item zero (RN1–RN11). What the rename breaks in the migration publisher, why `migrationAliases` is the false exit, and the one-line spec that proves it worked. |
| 14 | [`14-execution-plan.md`](./14-execution-plan.md) | The execution model, waves 0–8, the ordering against the core plan, sizing and reversibility with each wave's point of no return, the verification recipe, and the 20 risks. |
| 15 | [`15-maintenance-bombs.md`](./15-maintenance-bombs.md) | The 66 ways this design rots, each with the gate that defuses it; the 31 defects found in the plan's own design before any code; and Karimoto as the acceptance criterion. |
| 16 | [`16-operational-checklist.md`](./16-operational-checklist.md) | The orthogonal view: what to do, when, and who runs it. The 80 operational items in the order they apply, and the six typed literals that single-source them — `PgErrorCode`, `DB_GUARANTEE_PROOFS`, `DOCTOR_CHECKS`, `COMMAND_GATES`, `GATE_IDS`, `WAVE_GATES` — so a forgotten item is a compile error rather than a hole in a table. |
| — | [`CLOSURE-RECORD.md`](./CLOSURE-RECORD.md) | The 73 points and where each landed, plus findings D1–D10 raised while splitting, validating, deciding plurality, and walking the capability graph. |
| — | [`TRACEABILITY.md`](./TRACEABILITY.md) | The coverage claim, and the five tables `check-traceability.mjs` measures. |

## How this bundle proves it lost nothing

It was split out of two Spanish plan files totalling 3.051 lines, and translated into English. Translation is
where nuance dies, so the claim is mechanical rather than verbal:

```bash
node check-traceability.mjs --self-test   # the control fixture: every planted defect MUST be caught
node check-traceability.mjs --coverage    # the real run
```

The gate asserts that the documents' claimed line ranges **tile both sources exactly** (no gap, no overlap),
that every document is either claimed by a range or declared derived — never neither and never both, so a
cross-cutting view cannot slip in unmeasured — that every load-bearing identifier survived into the doc
assigned to it, and that every number written in prose equals the rows, or the numbering coverage, of the
table it counts. It prints how much it walked.

**And one thing that is not about the split at all:** it walks the **capability graph** of
`11-migrations.md` — every edge names a declared capability, the topological sort completes, there is exactly
one root, every documented host profile is transitively closed, and every published file count equals the sum
over its closed set. A DAG asserted in a markdown table is a sentence; walked, it is a property. Its three
control fixtures plant a cycle, an unclosed profile and a wrong file count.

**What it does not prove** is that an argument survived translation. That is what the `Source:` line at the
top of every doc is for: open the exact range in the source file and diff it by hand. The gate makes that
check cheap; it does not replace it. The rule that made translation affordable is in `TRACEABILITY.md`:
identifiers, code symbols, `file:line` citations, verbatim code quotes and every count travel byte for byte;
only connective prose is rendered in English.

## Open decisions owned by the user

Everything else in this corpus is closed. These are not.

1. **Whether this folder is committed.** It is currently untracked, like `design/data-protection-satellites/`.
2. **Whether the closure plan is approved.** The design is complete and executable; approving it to *run* is
   a separate act. Nothing starts until item zero (the rename) is authorised.
3. **Three asks of core**, travelling in one PR: a declared selection for the per-tenant migration fold (B2),
   `migrationCapabilities` on the satellite manifest (`11-migrations.md`), and `formerPackageNames` so the
   publisher recognises stubs published under the old slug (RN1). Each has a declared alternative if core
   says no; none of the three blocks the rename.
4. **Whether `@adonisjs-lasagna/billing` was ever published to npm.** If it was, the rename needs an
   `npm deprecate` pointing at the new name. Requires network; unverified (RN8).
5. **The open questions in `CLOSURE-RECORD.md`** raised by findings D1–D5 — whether `T9`/`T17`/`T19` ever
   existed, and whether `U4` is the seventy-second point.

## Relationship to the other design bundles

This bundle borrows its shape from [`../ai-enterprise-hardening/`](../ai-enterprise-hardening/) and its
mechanisms from that satellite's shipped code: the guard registry and its four-step act, the emission matrix,
the anti-inert floor, the capability manifest, and the counts spec that exists because an invariant table
drifted for a whole wave with no gate able to see it. Where a control already exists next door, this bundle
consumes it rather than building a second one — a second compliance system, a second hash chain or a second
anonymization engine is exactly what the doctrine forbids.
