# 14 The execution plan: model, waves, ordering, sizing and risks

> **Source:** §0 execution model (from the `plan-execution-model` post-mortem) · P1 §7 L973–1259 · P1 §16 L1597–1617 · P1 §17 L1618–1652 · P2 §3 `B3` L243–280 · P2 §19 L1006–1032 · P2 §20 L1033–1098 · P2 §17 L1312–1376 · P2 §18 L1377–1399

---

## 0. The execution model

The source promised this section in its own diff table and never wrote it. Its content is a measured
post-mortem of a large multi-agent build, and the headline number is why it is here at all: **~80 % of
wall-clock went to agents re-reading the repo and to serialised waiting — not to the work.** The instinct is to
attack the visible ten-minute build gate, which was the *smallest* of the four costs.

Six binding rules:

1. **A context pack before any lane starts.** One file per lane holding the exact `path:from-to` regions that
   lane needs. Implementers read *one* document instead of exploring. Validate it by asking "could I build the
   first four items from this file alone?" — planning already paid for this, because every citation in a good
   plan *is* a region reference.
2. **Cut lanes by file collision, never by phase.** Usually only one lane is a real critical path; the rest
   touch disjoint files and run in worktrees. Collision points are appendix-shaped — here they are
   `package.json`, `scripts/check.mjs`, `eslint.config.js`, `ci.yml`, `docs/.vitepress/config.ts` and
   `configure.ts` — and **the critical lane lands its edits to those first** so the others rebase onto them.
3. **Pipeline, never a barrier.** A barrier is correct only when a stage needs *every* prior result at once.
4. **Review panels run in a worktree pinned to the reviewed commit, backgrounded, while the next item
   proceeds.** Findings return as `fix:` commits. Not deferred to the end either: a root defect found under
   fifteen stacked items is slower.
5. **Tier the gates.** Per item, only sub-30-second checks block the next edit. Per lane seal, the 3–4 minute
   checks run backgrounded and block the *commit*. Per wave, pay the ten-minute build gate two or three times
   total, never per item.
6. **Audit the plan's own file manifests against the tree.** Doing this to another plan in this house found
   two missing specs, which found two real production bugs.

---

## 1. Where to actually start, and why not `X.5`

The dependency graph of the five designs is right and is adopted: `X.5` inside wave 1, `X.1` in 2, `X.2` in 4,
`X.4` in 5, `X.3` in 7. **Starting by writing `X.5` is not**, for two reasons that are not taste.

The first is that **`X.5` cannot be created**. Its schema declares
`party_id uuid NOT NULL REFERENCES billing_parties(id)`, and `billing_parties` does not exist: wave 1 creates
it. The same applies to `X.2` and to `X.1`, which **adds a column** to that table. The foundation of all five
is not the payment method, it is the party and the money.

The second is that **skipping wave 0 contradicts a decision already taken**: rigor first, then features with
their gates from the first commit. Without wave 0 the twenty-two invariants of the five designs land with
nothing holding them up — no guard registry to emit to, no `validate_config.ts`, no api-extractor golden, no
chaos tier for `C13`–`C18`, and no RLS gate, which is exactly what the five new tables need. Its own `B58`
shows why: the proposed scan is `grep -riE "pan|cvv|track[12]?"`, which matches `expand`, `company` and
`panel`, so it is red always and someone will weaken it.

**The first three commits, then:** wave 0's guard registry and api-extractor golden (the golden first of all,
because added at the end it records an already-broken state as the baseline); `money/` and `party/`; and the
ledger. **Then** `X.5`, as the fourth commit, which is where its own graph puts it.

## 2. The waves

Order **R → 0 → 8**. Hard edges: **R before everything**; **0 before everything else**; **1 before anything
that moves money**; **2 before 4**; **3 before 4**; **4 before 5**; **5 before 7**; **8 last, over all of it**.

| Wave | Scope |
|---|---|
| **R** | The rename to conto (`13-rename-to-conto.md`). Before wave 0, because wave 0 mints append-only ids |
| **0** | Rigor: the guard registry, `validate_config.ts` with its single `fail()` funnel, the api-extractor golden (`etc/conto.api.md`, which does not exist today), the chaos tier with a spec-count floor and conto in CI's `[chaos]` step, `MockContoDriver` with configurable capabilities, the docs split into `conto-security.md` and `conto-runbook.md`, invariants 1–5 with their scans, the capability subpaths with their declared import closure and gate, the `define*` sugar, the host adoption contract and conformance kit, and the RLS gate. **And the provider-plurality shape** (`U5`): `config.conto.providers` as a registry plus a routing policy, the routing-⊆-configured and role-capability cross-checks in `validate_config.ts`, one webhook route per provider, and the `(provider, event_id)` rekey that repairs invariant 2. Plus the three asks to core |
| **1a** | `money/` (with `UnitRate`), `party/`, `partyTenantScope`, and the identity block `0007`–`0010` — including `routing_state` with its partial unique index and its deferred constraint trigger, because retrofitting it over live identities means deciding retroactively which one was primary (invariant 80) |
| **1b** | The ledger: accounts, entries, the deferred trigger, the four immutability triggers, the single writer (trigger **plus** the column-level `REVOKE`), holds, checkpoints, reversals, reconciliation, payment methods **and the RLS stub `0020`**. Reconciliation is **per provider** from its first row — its checkpoint and its staleness gauge included, so one healthy provider cannot mask another that has not reconciled in a month (invariant 83). The hash chain's second copy is eliminated first: the allocator is generalised once in core and consumed by all three |
| **2** | `Commitment` and entitlements. Additive migration, never a rename. Combination is a property **of the key**, declared by the host. Seats enter here. The dunning grace period and the cycle anchor land here explicitly, or they are lost in the migration. Cancellation as a state machine, the trial without commitment, and the published query scopes |
| **3** | The usage ledger and the core rail. The usage fact carries **no amount and no currency** — the strongest form of invariant 17. Aggregation by sealed checkpoints. On closing, **Karimoto leg 1**: the AI stops being given away |
| **4** | Pricing, markup, overage, country and catalogue. Prices as data with validity; seven arithmetic shapes as a closed algebra plus an open registry. **Proration lives here.** Discounts too, as a priced concept with a declared total order. Price per country is a lookup, never a conversion |
| **5** | The fiscal document and numbering. Acceptance criterion: the consolidated invoice. Numbering with three rules. The tax resolver returns an amount. **The artifact is rendered once.** Preview is the same path with a mark that forbids |
| **6** | Wallet, credits and commitments. And the separation between wallet and granted credit, the best finding of both comparisons |
| **7** | Marketplace: vendors, connected accounts, split and destination charges, escrow as a real account, commissions through the pricing engine, the payout ledger and KYC state. One-off payment as a distinct primitive with `authorize`/`capture`/`void`. **A mandatory offline rail.** `requires_action` as a first-class state, settlement finality per method, guest checkout, the out-of-session notice, and the vendor portal read model. **This is also where a second provider first carries money** — and by then it is a `routing` entry plus credentials, not a rewrite, which is the whole return on `U5` landing in waves 0 and 1a. On closing, **Karimoto leg 2** |
| **8** | Red team, `RT1`–`RT5`, with the `money` lens as the principal one rather than one of five. Every finding goes through a refutation pass **biased to `refuted=true`**, because an invented finding costs more than a missed one, and survivors are closed **at the root**: the deliverable is not correcting the value, it is the gate that stops it bending again. The five rounds and what each hunts are in §2.1 |

Waves 4 and 7 split into sub-waves with their own commit and gate: nine conceptual waves, **fifteen gated
deliveries and on the order of a hundred commits**. Each lands **red first**, closes with its section template,
and **is not considered done until its five-lens adversarial panel passes**.

### 2.1 · The five red-team rounds, and what each one hunts

The rounds carry the prefix `RT` and not `R`, because `R1`–`R19`, plus `R2b`, in §8 are the **risks**. Two vocabularies
sharing one letter inside one document is the collision invariant 66 forbids everywhere else; it is recorded
as finding D6.

| Round | Objective | What it hunts |
|---|---|---|
| `RT1` **Price manipulation** | that a customer pays less, or a vendor collects more, than the rule says | A rate card with overlapping validity · rounding chosen by the caller · an overage tier with an ambiguous edge · a catalogue edited between the reservation and the document · a negotiated commission read after the purchase · **two discounts reordered to pay less** · **a plan change placed on the period boundary so the proration comes out zero** · **a preview promising an amount different from the one issued** |
| `RT2` **Party leakage and crossing** | that one party's money or data reaches another | A borrowed `party_id` in an account id · a wrongly derived `tenant_id` · an unscoped `backoffice` query · an escrow release that drags another party's purchases · **an event verified under one provider resolving to another provider's identity** · **a lookup by `external_id` alone finding the right id under the wrong provider** |
| `RT3` **Duplication and loss** | that a charge is applied twice or disappears | A retry with a non-deterministic key · a webhook redelivery · a crash between ledger and provider · fail-open `settle` · a reversal applied twice · an unsealed batch of balances · **two providers emitting the same event id and one of the two effects disappearing** · **a `(tenant, role)` left with two primaries so the same checkout opens twice** · **a credit applied at once to our credit balance and to the provider's** · **a hold recorded against an authorization left in `requires_action`** |
| `RT4` **Denial and starvation** | that the system breaks or wedges under pressure | A sequence lock held by an external call · a balance fold over an enormous ledger · usage dimensions as a cardinality bomb · a hung host resolver · the chaos tier under sustained load |
| `RT5` **The lost cent** | that the ledger balances against itself and not against the bank | A split residue that does not add up · an unrecorded provider fee · money in flight with no transit account · a refund priced with the current rate instead of the original · a credit balance applied twice · a period boundary by timezone · reconciliation read from a replica · **escrow released with a method that can still fail days later** · **a sealed invoice showing something else because the template changed** |

Reviewers may run throwaway scripts outside the repo to **prove** a claim, which is what separated real
defects from plausible assumptions the two previous times this recipe ran in this house.

## 3. `B3` · The `quota_service.ts` collision

Core lifts it in its **wave 5, batch B** with a **hard cutover and no shim layer**; the shrinking `/services`
*is* the proof of extraction. Conto's wave 3 edits that same file.

Three edges neither plan names: the container binding is **keyed by class identity**
([resilience_wiring.ts:21](packages/core/src/providers/installers/resilience_wiring.ts#L21)) with no string
token, so conto must import the class from the new package or `container.make` fails silently;
`plans?: PlansConfig` is a **hard field** of `MultitenancyConfig`
([types/config.ts:627](packages/core/src/types/config.ts#L627)) and moves to `SatelliteConfigRegistry`; and
`__resetPlanStorageProbe` is re-exported from
[quota_service.ts:33-36](packages/core/src/services/quota_service.ts#L33-L36) **for a conto spec** that imports
it by deep path, so it moves to `quotas`'s `/testing` surface.

**And the coupling is smaller than the plan believed, which sinks `R2` without needing a shim.** The meter is
already watermark-native: `settle` is **monotonic-cumulative** (the caller passes the total used and the delta
is derived, clamped to `[0, worst]`), a reaped hold returns `{-1}` as a *"benign no-op, since a crashed stream
is never charged"*, there is a **snapshot key with no TTL** (`quota:<tenant>:snap:<quota>`), and **`getUsage()`
is public API** reading the rolling counter and falling back to the snapshot. `ROLLING_TTL_SECONDS` is **48 h**,
*"long enough for the previous UTC day's key to survive"*
([quota/keys.ts:10-11,56](packages/core/src/services/quota/keys.ts#L10-L11)).

So **the usage rail consumes the public API and persists its own per-period watermarks: zero edits to
`quota_service.ts`.** What remains of `B3` is a class `import`, and that is solved by the pattern AI's 13 calls
already use — a **structural interface of its own**, documented at
[stream_extension.ts:45-48](packages/ai/src/gateway/stream_extension.ts#L45-L48) as *"structurally satisfied by
core's QuotaService"*, with container resolution at **one** wiring point. After core 5B the change is one line.

A temporary shim is rejected for two reasons: it contradicts the core plan's own decision (*"no shim layer"*)
and it is a second route that has to be deleted and never is. **The honest price of the alternative, declared:**
the usage sweep must run at a cadence **under 48 h** or it loses a day of counter, and that is an invariant with
its metric — the age of the oldest unreconciled period — and its doctor check. That is `R2b`.

## 4. Ordering against the core plan

| Edge | Why |
|---|---|
| core wave 1 **before** conto's subpath expansion | it creates `check-api-entry-coverage.mjs`; conto goes from **3 to 10** public entries and has **no** golden today |
| core wave 5 **batch B** before conto wave 2 | it moves `quota_service.ts`, migrates `plans` to `SatelliteConfigRegistry`, and fixes `requires` — without which conto publishes without `tenant_plans` on a mere warning |
| conto waves 0 and 1 **in parallel** with core waves 0–4 | disjoint files: rigor, `money/`, `party/`, ledger |

```
core       0 ─ 1 ─ 2 ─ 3 ─ 4 ─ 5A ─ 5B ─ 5C ─ 5D
core PR      ▪ (3 asks: per-tenant fold · migrationCapabilities · formerPackageNames)
conto    R ─ 0 ─ 1a ─ 1b ─────────────┘   2 ─ 3 ─ 4 ─ 5 ─ 6 ─ 7 ─ 8
         ▲                              ▲
    the rename              quota_service.ts · requires:[quotas] · config.plans
```

**`R` is the rename**, and it is not an item of wave 0: it goes **before**, because wave 0 mints guard ids and
error codes that are append-only. The three asks to core travel in one PR and do not block `R` — the only two
hosts that exist are the demo app and the `examples/api` fixture — but they do block the capability split and
wave 5's per-tenant channel.

## 5. `M1`, `M2`, `M4` · Sizing, reversibility and points of no return

**Size, defined by what it costs and not by hours.** The cost measured in this house is not typing: it is
exploring blind, waiting at barriers, and paying ten-minute gates per item.

- **S** — ≤3 source files, no migration, no new public surface.
- **M** — ≤8 files, ≤1 migration, no new public surface.
- **L** — >8 files, **or** ≥2 migrations, **or** one new public entry (golden + import closure +
  child-process spec: three gates at once).

The plan said "on the order of thirteen real deliveries"; those are the **gated deliveries**, not the commits:
**fifteen gated deliveries and on the order of a hundred commits**.

| Wave | Items (S/M/L) | Gated deliveries | Reversibility | Point of no return |
|---|---|---|---|---|
| 0 rigor | ~15 (5/7/3) | 1 | **Soft** | — |
| **1a** identity and money | ~7 (2/4/1) | 1 | Soft **with a caveat** | switching `billing_customers` to a view |
| **1b** ledger | ~9 (1/4/4) | 1 | **Hard** | the first confirmed entry in production |
| 2 commitments | ~10 (2/6/2) | 1 | Soft → Hard | the first commitment with money |
| 3 usage | ~7 (2/4/1) | 1 | **Soft** | — (additive: you stop reading it) |
| 4 pricing | ~15 (4/8/3) | 3 | **Soft** | — (prices are data with validity) |
| 5 documents | ~12 (2/6/4) | 2 | **Hard** | the first number issued |
| 6 wallet | ~7 (2/4/1) | 1 | **Hard** | the first customer balance |
| 7 marketplace | ~14 (3/7/4) | 3 | **Hard** | the first payout |
| 8 red team | ~5 (5/0/0) | 1 | **Soft** | — |

**Why wave 1 splits, and exactly where.** Unsplit it is half the bundle's complexity in one delivery: fourteen
stubs, the whole ledger, the triggers, payment methods and RLS. The cut is `1a` (money, party, identity block)
and `1b` (accounts, entries, triggers, single writer, holds, checkpoints, reversals, reconciliation, payment
methods and the RLS stub `0020`).

**And RLS cannot go in 1a, however tempting**: the stub wraps each table in
`IF to_regclass(…) IS NOT NULL`, so placed before the tables exist it **protects exactly nothing and comes out
green**. That is the quietest possible way to believe you have RLS.

**1a is not entirely Soft, and it says so:** turning `billing_customers` into a view breaks a host doing raw
`INSERT … ON CONFLICT`. The Lucid model is unaffected, which is the majority case, and it ships with the doctor
check that greps for the table name in the host's `app/`. The **hard** point of no return is still 1b.

**Reversal, said in full:** every item is a revertible commit and every wave a revertible range **while there
is no data**. The moment a production host writes an entry, reversal stops being `git revert`: the ledger is
append-only by trigger and `down()` refuses if there are non-platform accounts. The real reversal of a money
wave is **to stop writing through that path**, never to delete rows.

**`M4` · `businessModel` is a one-way door:** an **explicit and mandatory** value (`'saas'`, `'marketplace'`,
`'hybrid'`; rental is `'hybrid'`), with no default. Narrowing it with incompatible data **refuses boot** naming
the data that prevents it.

**The real radius of that break, said so as neither to exaggerate nor hide it:** the string `businessModel` has
**zero occurrences in the repo**, and `stability.md` declares the package *"none has ever been installed by
anyone"*. The "existing hosts" are the demo app and the `examples/api` fixture. That is precisely what makes it
affordable to be strict and not ship a compatibility layer.

**And the refusal does not leave the operator guessing: it computes the recommendation from their own data.**
The message counts identities by role and tables present, and states the value — *"N `subscriber` identities, 0
`vendor`, no payout tables → `businessModel: 'saas'`"*. It is done with the message and a
`tenant:conto:doctor` check, not with a config-migration command: a command is code that can drift from the
boot check, and here the two must always say the same thing.

## 6. Verification

**Per item, per wave, and against the real stack:**

```bash
# Per item
cd packages/conto && npx tsx bin/test.ts
npm run gate -- conto
npm run check                     # 63 guards + one scan per invariant that asks for it + no-baked + RLS + the PG floor + import closure
npx api-extractor run --local --config packages/conto/api-extractor.json

# Per wave
npm run test:integration:run --workspace @adonisjs-lasagna/conto   # real Postgres
cd packages/conto && npm run test:fault:run                        # chaos, with its spec-count floor
npm run build:all && npm run typecheck
npm run lint                                                       # --max-old-space-size=6144

# E2E against the real stack
cd examples/api && npx tsx ace.ts test e2e                         # mock driver, deterministic
STRIPE_TEST_API_KEY=sk_test_… npm run test:integration:run --workspace @adonisjs-lasagna/conto
cd apps/rental && npx tsx ace.ts test e2e
```

**And the verification of the plan itself, which is a different thing.** Every new claim is re-checked against
the code before it is written — the source carries the exact command list for `B5`, `B2`, `B4`, `B1`/`N7`/`N14`,
`E5`/`TS1`/`TS3`, `X1`, `MIG1`/`MIG2`/`MIG5`, `MIG7`, `RN1`/`RN2`/`RN4`, `N4` and `N13`. Two questions decide
whether the plan is executable: *could someone build the first three commits reading only this?* and the
**manifest audit** — contrasting the critical-files list against the tree after editing it. Doing that with
another plan in this house found two missing specs, which found two real bugs.

## 7. Critical files

**Rigor:** `packages/conto/src/isthmus/{conto_guard_registry,conto_guard_audit,conto_metric_counters,no_silent_conto_guard_allowlist}.ts` ·
`src/validate_config.ts` · `api-extractor.json` + `etc/conto.api.md` · `bin/test.fault.ts` +
`tests/@integration/fault_injection/` · a `scripts/check-conto-invariant-N.mjs` **per invariant that asks for a
scan** (not all do: many are held by a trigger or a total type, and writing a range in prose is the drift the
last bomb closes) + `check-conto-no-baked-{tax,pricing}.mjs` + the RLS gate + the PostgreSQL version floor ·
`docs/guides/satellites/conto-security.md` + `conto-runbook.md` · `design/conto-universal-monetization/`.

**Function:** `src/money/` (`money.ts`, `unit_rate.ts`, rounding, currencies) · `src/ledger/` (party, account,
entries, `transaction_builder.ts`, `movements.ts`, checkpoints, reconciliation) · `src/entitlements/` ·
`src/usage/` · `src/pricing/` (engine, markup, country, **`proration.ts`**) · `src/discounts/` ·
`src/catalog/` · `src/documents/` (allocator, credit notes, **`render/`** with the host seam and the artifact
digest, **`preview.ts`**) · `src/marketplace/` · `src/payment_methods/` · `src/models/with_conto.ts` ·
`src/entries/` (one barrel per capability) + `src/entries/closures.ts` · `src/sugar/` ·
`src/testing/host_conformance.ts` · `tenant_migrations/` + its `tsconfig.build.json` entry ·
`packages/satellite-test-kit/src/property/`.

**Touched:** `src/services/billing_service.ts` (live defect 1, and the `LEGAL_SUBSCRIPTION_TRANSITIONS`
posture with its docblock) · `src/testing/mock_billing_driver.ts` (configurable capabilities, before anything
else) · `src/contracts/{types,billing_provider_contract}.ts` (**a declared break**: `Invoice.amountPaid`,
`amountDue` and the three fiscal-snapshot fields are `number` today, and invariant 16 forbids it) ·
`src/define_config.ts` · `src/constants.ts` · `providers/billing_provider.ts` · `package.json` (`exports`
**and** `typesVersions`) · conto's own `tsconfig.json` · `packages/quotas/…` (the rail, after core 5B) ·
`packages/core/src/services/worm_ledger_writer.ts` (generalising the allocator) ·
`scripts/check{,-extension-contracts,-positioning}.mjs` · `eslint.config.js` · `ci.yml` · `configure.ts` ·
the manifest · `docs/guides/satellites/billing.md` ·
`docs/reference/{configuration,exceptions,commands,events,contract-versions,services}.md` ·
`docs/guides/extensibility.md` · `apps/rental/**` (the two legs).

## 8. Risks

<!-- count:risks start -->

| # | Risk | Prob. | Impact | Mitigation |
|---|---|---|---|---|
| R1 | Core does not accept conditioning the per-tenant fold, and conto creates two empty tables in every schema | medium | medium | Wave 0 item 1 decides it **before** wave 5; the alternative is declared and carries a doctor check |
| R2 | The hard quotas cutover breaks conto between core 5B and conto 2 | medium | **low** *(was high)* | The rail **does not edit** `quota_service.ts`: it consumes public `getUsage()` behind a structural interface of its own. What remains is one `import` at one wiring point. **No shim**, which would contradict core's own decision and be a second route nobody deletes |
| R2b | The usage sweep does not run within 48 h and loses a day of counter | medium | medium | The declared price of not editing the meter: `ROLLING_TTL_SECONDS` is 48 h. A cadence invariant + the oldest-unreconciled-period gauge + a doctor check |
| R3 | `UnitRate` arrives late and wave 3 bills in `Money` | low | **high** | It enters in wave 1 with `money/`, not in wave 4 |
| R4 | The 86/88/80 floor turns every wave into a test bottleneck | high | medium | The S/M/L split per item is what says how much test fits in a wave |
| R5 | The in-house property shrinker falls short and a real red is undiagnosable | medium | medium | Honest limit declared + the seed always printed; with evidence, the decision reopens |
| R6 | Closing the plan with no real consumer freezes a wrong design | medium | medium | Cost already accepted; offset by `U4`, which puts rental's nine money facts **inside** conto |
| R7 | Putting the five current tables under RLS leaves them at zero rows | low | **high** | `N14`: two have nullable `tenant_id`; 33a demands **non-null** |
| R8 | `useUnknownInCatchVariables: true` turns conto's existing `catch`es red | **high** | low | That is the objective: each is narrowed with `isPgError` or rethrown. It lands in wave 0, before there is money code to fix |
| R9 | The hardened `.catch()` scan flags legitimate best-effort calls | medium | low | The `// silent-catch-ok: <reason ≥20>` annotation already exists in core's detector and is inherited |
| R10 | Core rejects `migrationCapabilities` and conto is left with a single channel | medium | **high** | It is asked for in **wave 0**, alongside the per-tenant fold, not in wave 7. Declared alternative: the fiscal block's manifest clone **plus** the three guards of MIG1/MIG2/MIG4, which is what makes the worse model tolerable |
| R11 | Waves 2–6 run without RLS over their new tables (RLS in two milestones, not seven) | high | medium | A conscious decision. Three mitigations and a framing correction: `check-backoffice-isolation` is static and **does** cover every table from day one; the `TABLES` list **belongs to the host**, so whoever wants RLS in wave 3 adds it that day; and `tenant:conto:doctor` **lists money tables outside the policy**, which is checkable rather than rememberable. **The correction:** RLS never defended against an operations session — the stub itself says the role *"must NOT have BYPASSRLS or SUPERUSER"*. That risk is role management, and it goes as a runbook entry, not as RLS |
| R12 | Someone renames a stub basename during the capability split | low | **high** | `MIG5`: an existing host would re-create the table. Hard rule + an "old host reconfigures and publishes zero" spec |
| R13 | A host issues its first own document without the cutover rite | medium | **high** | `SR4`: it becomes a system of record by accident and nobody knows since when. The number allocator **refuses** to issue with no cutover recorded in the WORM ledger |
| R14 | An accounting incident is "fixed" with an `UPDATE` or a redeploy | medium | **critical** | `SR1` + `SR3`: the taxonomy in the runbook, the mass-correction command built **before** it is needed, and trigger immutability that stops the `UPDATE` even reaching the table |
| R15 | The rename happens **after** wave 0 | low | **high** | `RN3`: it would force renumbering append-only guard ids and error codes. Hence item zero, not a wave-0 item |
| R16 | Someone tries to solve `RN1` with `migrationAliases` | medium | medium | `RN2`: it is limited to per-tenant by construction and warns as it discards them. Written into the corpus so nobody loses an afternoon |
| R17 | The nine commands are renamed without their nine documentation rows | medium | low | `RN5`: it breaks `commands_documented.spec.ts`, a **CORE** gate. Noisy and immediate, which is the good way to fail |
| R18 | The rename and the capability split share a commit | medium | medium | `RN10`: if it breaks, nobody knows which half. Fixed order: rename with its spec, split after |
| R19 | A host enables a second provider because it can, and pays two secrets, two rate limits, two status pages and two reconciliations for revenue it does not have | medium | medium | `U5`: single-provider stays the normalised default and `driver:` keeps working; `routing` is total and explicit, so plurality is a decision someone writes down; and the doctor reports a configured provider with **zero live identities** as inert — attack surface and audit surface with nothing behind it |

<!-- count:risks end -->

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| A wave without its five-lens adversarial panel | **not considered done** | the panel runs backgrounded in a worktree, so it costs zero critical path (§0 rule 4) |
| RLS placed before its tables exist | **green and protecting nothing** — which is why it is forbidden | the stub's `IF to_regclass(…) IS NOT NULL` makes the failure silent |
| `businessModel` absent from config | **boot refuses** | `M4`: a default crosses a one-way door silently |
| Reverting a money wave after production data | **impossible as `git revert`** | reversal is to stop writing through that path, never to delete rows |

## What this does not buy you

The S/M/L sizing measures **gate cost and file radius**, not difficulty. An `S` item in `src/money/` can be
harder than an `L` in the vendor portal; what the table predicts is how long the machinery around the change
takes, which is the part that was 80 % of the clock.

And the wave ordering guarantees dependency correctness, not schedule. Nothing here estimates hours, on
purpose.

## Blast radius

The two edges against core (`B3` and the three asks) are the only places this plan depends on another plan
landing. `B3`'s radius collapsed from high to low once the rail stopped editing `quota_service.ts` — which is
the single most valuable finding of the closure pass, because it removed a hard cross-plan barrier for the cost
of one declared cadence invariant (`R2b`).

## Honesty bound

**Nothing here is scheduled and nothing here is approved.** The wave order is a dependency order; the sizes are
relative; the item counts are estimates marked with `~`. The only numbers in this document that are measured
rather than estimated are the ones taken from the code — 48 h, 86/88/80, 63 guards, 3 public entries, zero
occurrences of `businessModel`.
