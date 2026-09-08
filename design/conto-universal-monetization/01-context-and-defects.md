# 01 Context, and every defect this bundle inherited

> **Source:** P1 §1 L8–42 · P1 §2 L43–108 · P1 §4 L148–178 · P2 §1 L10–58 · P2 §4 L331–332, L372–409, L426–453

This is the audit record. It holds why the package cannot express a marketplace, the defects corrected in the
documents this design was assembled from, the defects **live in shipped code today**, and the facts about the
codebase the plan asserted and got wrong. Nothing here is a proposal; every row is a thing that is broken, or
was.

---

## 1. Why the absences are one absence

`packages/billing` works well for exactly **one** money flow: the platform charges the tenant. Its own code
says so in a line: *"Plays platform-mode only (one provider account, tenants are subscribers)"*
([define_config.ts:16](packages/billing/src/define_config.ts#L16)).

A B2B/B2C marketplace, AI metering and hybrids are a **different** flow: the tenant charges *its* customers
and the platform takes a commission. That sentence explains every absence at once, which is why it is the
root and not a symptom:

| Absence observed | Why it is missing |
|---|---|
| No seats and no `quantity` anywhere | the tenant *is* the subscription; it does not buy units |
| `billing_customers.tenant_id` is PRIMARY KEY | the tenant is the only possible customer |
| Zero marketplace primitives | there is no second party to pay |
| **Zero isolation specs** in the whole satellite | no billing data ever lived in a tenant schema |
| The tenant's plan is decided by the last webhook | a tenant has a plan because it has a subscription |
| AI spend is unbillable | usage is not a rateable fact with a party and a dimension |

The demo proves it: Karimoto reimplemented by hand VAT invoices, `INV-YYYY-NNNN` numbering, deposits and
three payment methods in `apps/rental/app/models/tenant_scoped/` because the satellite expressed none of it.

And the satellite sits **two levels below** `packages/ai` in rigor: 0 invariants against 14, no guard
registry, no `validate_config.ts`, no api-extractor golden, no chaos tier, 1 architectural spec against 38,
and 2 of the 63 `npm run check` guards are its own — both watching names, not behaviour. (The source
document says 60; verified against `scripts/check.mjs` it is 63. Finding D7.)

**Decisions already taken, not re-asked:** a complete invoicing engine (repealing the published doctrine
"billing is not a fiscal system of record"); marketplace **inside** conto; rigor wave 0 first, and every later
wave with its gates from the first commit; and Karimoto as the test bench, with AI metered and the tenant's
money moved onto the new primitives.

### The four rigor gaps, verified

The brief adds that the package must serve this project and the ones after it, and be enterprise-grade in the
three places a money system actually falls over — how it handles errors, how it types them, and what
catastrophes it has proven it survives. The doctrine covers all three (D2, D4, the chaos tier) and **none of
the three was closed against the code**:

- **`check-no-silent-catch` does not look at billing.** It is a closed list of eleven core files, and its
  detector **deliberately excludes promise `.catch(`** — which in a money package is precisely the hole.
- **`useUnknownInCatchVariables` is `false` repo-wide**, so `catch (e)` gives `any`. Defect **T10** is
  literally *catching the `23505` violation*, and `e.code === '23505'` compiles even when `e` is a string.
- **`no-explicit-any` and `no-non-null-assertion` cover twenty-three core files and none in billing.**
- **Billing has no chaos tier**: no `bin/test.fault.ts`, not in the `test:fault` chain, not in CI's `[chaos]`
  step, and **zero isolation specs and zero performance specs**.

---

## 2. The audit of the four input documents

The spine is adopted whole. What follows are the corrections, all verified against the repo.

### Adopted as the skeleton

**Double-entry ledger** as the foundation (without it, marketplace and prepaid are unauditable) ·
**`Party` separated from `Account`** · **`Commitment`** generalising the subscription, which brings seats ·
**escrow as a real account** with held funds · **prepaid wallet with auto-recharge** · **`businessModel`** so a
pure-SaaS host does not carry the marketplace engine · **grandfathering** · **the database as the last line
of defence** · **`TransactionBuilder`** with `transfer()` writing both legs at once · the twelve chaos specs,
the twelve events, the six ace commands, and milestones `BU-A` through `BU-H8` including the red-team round.

### Structural corrections

| # | What was proposed | Why it does not hold | What replaces it |
|---|---|---|---|
| `C1` | `Account.balance` as a mutable column plus a reconciliation job | It is a second source of truth, which is why the design itself needed a `ledger_drift` code: that code is the patch for the defect | Materialised balance with a **single writer** (the trigger, never the code) **plus a digest-sealed checkpoint**. Reconciling detects; sealing prevents |
| `C2` | `Account.version` optimistic locking | This repo already evaluated and rejected it **with a test**: `resilience_upgrade_vs_webhook_race.spec.ts:27-28` says *"no optimistic-locking `version` column is introduced… that only lands if a race test actually fails"*. And with an atomic `UPDATE` there is no read-modify-write to lock: the proposal's own pseudocode never uses it | Out until a race test fails, with its evidence |
| `C3` | `availableBalance >= 0` **always** | A chargeback arrives after the payout and leaves the balance negative. Refusing to record it does not prevent it, it only loses the trace | Split in two: no **voluntary** debit goes below zero (`CHECK` in the database), and an externally-caused negative is always recorded, with a guard and a doctor check |
| `C4` | `Entitlement.usage` as a stored counter | A third counter beside the quotas and the usage ledger: the *two things measuring the same thing* pattern this repo's adversarial panels have already caught twice | The entitlement declares **the limit**; consumption is read from where it is already measured |
| `C5` | A global `commissionRate` on `BillingPolicy` | Contradicts `BU-D` ("commissions per category/vendor") and ignores `platformFeeType`: `'fixed'` and `'hybrid'` become dead configuration | A commission **is a price**: computed by the same pricing engine, with rules as data |
| `C6` | `billing_subscriptions` → `billing_commitments` as a rename | It is a table holding live money state | Additive migration in three steps, each independently deployable |

### Defects that prevent boot or compilation

| # | Defect | Consequence |
|---|---|---|
| `S1` | `trg_validate_double_entry` is `AFTER INSERT … FOR EACH ROW` | A balanced transaction inserts the debit first; when that row finishes, debit 100 and credit 0, and the trigger raises. **No transaction can ever be written.** It ships as `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` |
| `S2` | The balance is applied **twice** | The service does `SET balance = balance - ?` and then inserts the `credit` entry, and the trigger subtracts again |
| `S3` | `party_id uuid NOT NULL` with `CHECK ((kind='platform') = (party_id IS NULL))` | The platform account can never be created |
| `S4` | `COUNT(DISTINCT currency) INTO v_currency char(3)` then `IF v_currency > 1` | Puts an integer into a text variable |
| `S5` | `validate_invoice_totals` is `FOR EACH STATEMENT` and uses `NEW` | In plpgsql a statement-level trigger has no `NEW` |
| `S6` | `UNIQUE NULLS NOT DISTINCT` | Requires **PostgreSQL 15**, and the repo publishes **PostgreSQL 14+** in three places (`README.md:118`, the quickstart, `why.md`), with `check-positioning.mjs` watching the positioning. It ships as a partial unique index `WHERE deleted_at IS NULL` |
| `T1` | `new BillingException('code', 400, 'msg')` | The real signature is `(billingCode, message, opts?)` ([billing_exception.ts:94-97](packages/billing/src/exceptions/billing_exception.ts#L94-L97)). **Every** call passes the status as the message |
| `T2` | `topupWallet` credits the revenue account | Under the document's own convention `credit` subtracts: a top-up **reduces** revenue, and against a new account at 0 the `CHECK` rejects it. **The first top-up in history fails** |
| `T3` | `micros(n: number)` does `Math.round(n * 1_000_000)` | The entry point for money **takes a float**, directly under the type that promises there are none, and loses precision above `MAX_SAFE_INTEGER` |
| `T4` | `fromMicros()` returns `number` | Reintroduces the float on the way out |
| `T5` | `MarketplaceEngine.requestPayout` uses `db` without importing it | Does not compile |
| `T6` | `difference as MonetaryAmount` | The type carries a non-negative brand and the SQL domain a `CHECK (VALUE >= 0)`: a signed difference violates it by definition |

### Defects that would cost money

| # | Defect | Consequence |
|---|---|---|
| `T-idem` | Keys built as `` `…${Date.now()}` `` and `` `…${Math.random()}` `` | **The most expensive defect in the four documents.** The whole idempotency apparatus is built — the type, the constraint, the check, principle P7 written down — and then switched off: every retry charges again, with the ledger balancing. The system swears everything is fine |
| `S7` / `T20` | `idempotency_key UNIQUE` **globally** | This repo **already shipped that bug and migrated to remove it**: `0005_fix_billing_usage_events_unique_per_tenant.stub` explains that *"one tenant's usage report collide with a different tenant's row, silently losing the second billable event"* |
| `S8` | `debit` always adds, `credit` always subtracts | The sign depends on the **account type**: `revenue`, `payable` and `fee` come out inverted, and reconciliation repeats the formula, so it would report false drift on all of them |
| `T7` | `releaseEscrow` reads `const totalAmount = escrow.balance` | The escrow account is per `(vendor, currency)` and aggregates **all** their purchases: releasing one `commitment` pays out the vendor's entire escrow |
| `T8` | The commission is recomputed at release time with the policy in force | Contradicts its own `BU-CHAOS-03` |
| `T10` | Idempotency checked by reading before inserting | Two concurrent callers both insert and the `23505` violation **is not caught**: it surfaces as a raw Postgres error |
| `T11` | The existing transaction is returned without inspecting its state | An orphaned `pending` from a crashed process is returned as success |
| `T12` | `.forUpdate()` **and** an optimistic version at once | Pays the pessimistic cost and the retry cost, and the collision branch is dead code |
| `T13` | `extractPartyId` returns `null` in two services | Every account would be created with `party_id = null`: **every tenant would share one wallet** |
| `T14` | `hydrateParty` for `'user'` assigns `tenantId: row.party_id` | Puts the user id where the tenant id goes: money crossed between tenants |
| `T15` | `hydrateAccount` does `as Party` | The `as` annuls the discriminated union |
| `T16` | `holdFunds` writes the increment and the hold row **without a transaction**, and `billing_account_holds` is not in the schema | A crash leaves a held amount with no record |
| `T18` | The commission truncates toward zero by integer division | Systematically favours the vendor; it has to be a **declared** rounding decision |

### The nine schema defects that had no id of their own

`S9`–`S17` arrived compressed into **a single table cell**, so none of them could be cited individually. They
are opened here. The mapping is positional and four independent cross-references in the source confirm it;
the five marked *positional only* rest on the fit alone, which is said rather than assumed.

| # | Defect | Where it is closed | Confirmed in the source? |
|---|---|---|---|
| `S9` | A difference typed against a non-negative domain | invariant 16, `SignedMinor` | positional only |
| `S10` | A credit note is not representable | invariant 38, the refund graph | positional only |
| `S11` | `CHECK (amount = quantity * unit_price)` blocks discounts | invariant 42, discounts move declared bases | positional only |
| `S12` | `held_balance` that nothing maintains | invariant 9, the same single writer as the balance | **yes** — §5.4 |
| `S13` | No `tenant_id`, no RLS | invariant 33a, `partyTenantScope` | **yes** — §5.2 |
| `S14` | Postgres enums for vocabularies that grow | wave 2, cancellation reason as data, never `CHECK IN` | **yes, but miscited as `S16`** |
| `S15` | No currency validation between entry and account | invariant 15, its own trigger | **yes** — §5.4 |
| `S16` | Partitioning incompatible with the primary key | the data layer | never cited |
| `S17` | Immutability that does not cover `TRUNCATE` | invariant 8, the fourth statement-level trigger | **yes** — §5.4 |

**And the count does not add up.** The source says "fifty-one defects" and its tables enumerate **40**: 31
with a row of their own, plus the nine above compressed into one. `T9`, `T17` and `T19` have **zero
occurrences** in 1.652 lines, and `T20` appears exactly once, as the alias label on `S7`'s row — so it is an
alias, not a defect of its own. Recorded in `CLOSURE-RECORD.md` as finding D1 rather than silently corrected,
because the missing eleven may be real defects that never made it into a table.

---

## 3. Defects live in shipped code, verified

These are not in a document. They are in the package, today.

1. **A tenant's plan is decided by whichever webhook arrived last.** Seniority is checked **per subscription
   row** ([billing_service.ts:384](packages/billing/src/services/billing_service.ts#L384)) while `assignPlan`
   is called **per tenant** ([:484](packages/billing/src/services/billing_service.ts#L484)), with
   `tenant_plans.tenant_id` as PRIMARY KEY. No spec covers it.
2. **AI spend is structurally invisible.** `QuotaTracked` is emitted only from `track()`
   ([quota_service.ts:317](packages/core/src/services/quota_service.ts#L317)) and from the allowed branch of
   `consume()` (`:443`). All 13 AI calls are `reserve`/`settle`. Core's own docblock
   ([config.ts:262](packages/core/src/types/config.ts#L262)) announces exactly that bridge.
3. **Karimoto writes a plan nobody reads.** Its `getPlan` is total
   ([multitenancy.ts:182](apps/rental/config/multitenancy.ts#L182)), so the `if (!resolved)` branch of
   `getPlanFor` ([quota_service.ts:157](packages/core/src/services/quota_service.ts#L157)) never runs.
4. **Documentation drift, consummated.** 23 `BillingErrorCode` members, 22 rows in the published table;
   `currency_mismatch` exists only in prose (`billing.md:728`).
5. **The demo's numbering breaks on its own.** `COUNT(*) + 1` with no lock and no transaction
   ([invoicing_service.ts:52-59](apps/rental/app/services/invoicing_service.ts#L52-L59)).
6. **Two implementations of the same hash chain.** `worm_ledger_writer.ts` says *"so the platform has ONE
   hash-chain implementation, not a fork per satellite"*, and the AI satellite holds its copy at
   [ai_audit_writer.ts:512](packages/ai/src/services/ai_audit_writer.ts#L512).
7. **The current metering is Stripe-only and lossy by design**, admitted in its docblock: *"the worst-case
   loss on a process crash is one bucket's worth (~10s) of usage data"*
   ([usage_auto_bridge_listener.ts:24-29](packages/billing/src/listeners/usage_auto_bridge_listener.ts#L24-L29)).
8. **`MockBillingDriver.supports()` returns `true` to everything**
   ([mock_billing_driver.ts:52-54](packages/billing/src/testing/mock_billing_driver.ts#L52-L54)): today no
   capability refusal can be tested at all.
9. **No `billing_*` table appears in `backoffice`'s RLS stub**
   ([enable_rls_backoffice_isolation.stub:34-43](packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub#L34-L43)).

---

## 4. Facts the plan assumed and got wrong

`N3` is in `02-money-and-parties.md` and `N14` in `03-ledger-and-data.md`, where each is closed.

- **`N1` — `FATAL_CODES` is a hand-maintained `Set` and it is alive**
  ([billing_exception.ts:56-73](packages/billing/src/exceptions/billing_exception.ts#L56-L73)), covering 16
  of the 23 codes. The same defect the AI bundle killed in its own wave 0. The plan promised the total
  `Record`s without citing that the defect exists today or that there is an exact precedent to copy.
- **`N2` — the fiscal block is alive.** `config.billing.fiscal` with `enabled` and `automaticTax`
  ([define_config.ts:147-161](packages/billing/src/define_config.ts#L147-L161)), a separate migration channel
  (`stubs/migrations-fiscal/`, by prompt or `LASAGNA_BILLING_FISCAL=1`), the `billing_invoice_snapshot` model,
  and an invoice controller that is a `302` to the provider's PDF. Wave 5 repeals all of it and the plan never
  said how. **`fiscal.automaticTax` is the fiscal twin of `proration_behavior`**, and invariant 25's scan
  covers it the way invariant 43's covers proration across the three drivers.
- **`N4` — the usage rail cannot read the delta from `settle`.** `QuotaTracked` comes only from `track` and
  `consume` ([quota_service.ts:315-318](packages/core/src/services/quota_service.ts#L315-L318) and
  [:441-444](packages/core/src/services/quota_service.ts#L441-L444)); the `reserve`/`settle` rail — where the
  13 AI calls live — emits no domain event, only a span. And that delta is not trustworthy: the Lua returns
  `{-1, 0, 0}` when the hold is missing or malformed
  ([quota/keys.ts:231-233](packages/core/src/services/quota/keys.ts#L231-L233)) and the TypeScript only checks
  `Array.isArray(res)`. **A reaped hold emits `delta: -1`**, and a rail that summed deltas would bill
  negative. Closed by recording the **cumulative watermark** per `(tenant, quota, period)`, with the usage
  fact being the difference between successive marks: a swallowed `settle` loses nothing, because the next
  `cumulativeUsed` is absolute.
- **`N5` — "recording becomes fail-closed" is unreachable at that seam.** `settle` is fail-open in core via
  `ResilienceService` **and the caller swallows it again** — `stream_extension.ts:756-763` wraps it in a bare
  `catch {}`, and the teardown (`:904-915`) documents that *"every step swallows"*. The honest closure: the
  gate stays fail-open, **recording is at-most-once at the seam** and says so in its honesty bound, and the
  hole is closed by a sweep, `tenant:conto:usage:reconcile`, watched by the age of the oldest unreconciled
  period.
- **`N6` — the merged coverage floor is 86/88/80**, the second highest in the repo (AI is at 60/60/60), and
  CI enforces it per package. It was not mentioned once. It becomes a per-wave gate.
- **`N7` — nobody may write the literal `backoffice.`** Everything goes through `qualifyBackofficeTable`
  ([backoffice_table.ts:22](packages/core/src/utils/backoffice_table.ts#L22)); `check-no-hardcoded-backoffice`
  is already in `npm run check`.
- **`N8` — the PostgreSQL 14 floor is watched by nobody.** `README.md:118` publishes it and
  `check-positioning.mjs` only watches "PostgreSQL-only" versus MySQL. The `S6` scan is new work.
- **`N9` — two of the plan's citations are false.** `BillingErrorCode` lives in
  `exceptions/billing_exception.ts:8-31` (23 members, an **alias union with no runtime representation**,
  which matters for invariant 67), not in `contracts/types.ts`; and `Math.random()` has **zero** occurrences
  in `packages/billing/src`, so `T-idem` is a defect of the documents being audited, not of shipped code.
- **`N10` — the chaos tier trap is not the shared database.** CI gives chaos the same `multitenancy_test` as
  integration. The trap is *not giving back the borrowed table*.
- **`N11` — new tables arrive by re-running `configure`**, which is idempotent and skips what is already
  published; `tenant:conto:doctor` reports which stubs are missing.
- **`N12` — the nine existing commands are `tenant:billing:*`**, not `billing:*`. The plan used the short
  prefix nine times. After the rename they are `tenant:conto:*`.
- **`N13` — the invariant-30 scan would be born red and someone would weaken it.** `Math.random()` has zero
  occurrences, but `Date.now()` has **twenty-five**, across nine files, and **all are legitimate**: latency
  (`billing_health_check.ts:41,52`, `process_billing_event_job.ts:82,93`), signature skew
  (`paddle_driver.ts:275`), minute buckets (`report_usage_batch_job.ts:105`), fixtures and test doubles. A
  package-wide "no clock, no randomness" scan is red on day one, and then it gets weakened — which is the
  exact failure the plan itself predicts for its `grep -riE "pan|cvv"` that matches `panel` and `company`. The
  scan is **scoped by module** (`src/ledger/movements.ts` and everything deriving keys), with a control
  fixture, a count of files walked, and the module list as data.

---

## Fail postures

Nothing in this document has a runtime posture: it is a record. The postures its defects imply are in
`09-errors-and-types.md` (E7), and the two that matter most here are that a `23505` in an idempotency race is
**caught and resolved by reading the winning row** (`T10`), never surfaced raw, and that an externally-caused
negative balance is **recorded and flagged**, never refused (`C3`).

## What this does not buy you

Correcting a document is not correcting code. Of the four sections above, only §3 describes the shipped
package; §2 and §4 describe defects in *plans*, and their value is that they were caught before anyone typed
them. Nothing here is fixed until the wave that owns it lands.

## Blast radius

If §3 is wrong, a wave rebuilds something that already works or assumes an apparatus that is not there — the
class of error that made this section necessary. If the `S9`–`S17` mapping is wrong, five defects get closed
under the wrong invariant; that is why the four confirmations and the five positional-only rows are marked
separately.

## Honesty bound

The eleven-defect gap between the stated "fifty-one" and the enumerated 40 is **not resolved**. Either the
prose over-counted, or eleven defects exist that never reached a table — and this document cannot tell which
from the sources alone. It is recorded as an open question, not closed by picking the convenient answer.
