# 03 The ledger, the data layer, and where money lives

> **Source:** P1 §5.3 L304–337 · P1 §5.4 L338–363 · P1 §5.5 L364–393 · P1 §13 L1558–1572 · P2 §3 `B1` L185–213, `B2` L214–242, `B5` L295–330 · P2 §4 `N14` L410–425

Wave **1b**, and the hard point of no return for the whole bundle: the first confirmed entry in production is
the moment `git revert` stops being a reversal strategy. Everything here is built so a bug in the service
cannot create money, because Postgres refuses the commit (D3).

---

## 1. Movement recipes: the abstraction that closes idempotency

```ts
// src/ledger/movements.ts
export type MovementKind =
  | 'wallet.topup' | 'wallet.consume' | 'marketplace.purchase' | 'escrow.release'
  | 'commission.charge' | 'payout.request' | 'refund.issue' | 'reversal'
  | 'offline.receipt' | 'chargeback.absorb' | (string & {})

export interface MovementRecipe<I> {
  readonly kind: MovementKind
  readonly contractVersion: number
  /** Derives the key from the BUSINESS INPUTS. Pure: no clock, no randomness. */
  idempotencyKey(input: I): string
  /** Builds the legs. The builder does not permit a single one. */
  legs(input: I, ctx: MovementContext): readonly LedgerLeg[]
  /** Preconditions that are not the engine's (driver capability, KYC state). */
  preflight?(input: I, ctx: MovementContext): Promise<void>
}

export const MOVEMENT_RECIPES: Record<KnownMovementKind, MovementRecipe<never>>
```

Three properties follow, and they are what fixes the most expensive defect (`T-idem`) at the root:

- **The recipe derives the key**, so a caller **has nowhere to put** a `Date.now()` or a `Math.random()`. A
  scan forbids clock and randomness in the module (scoped by module, per `N13`), and a spec calls twice with
  the same inputs and demands the same key.
- **A new movement without a recipe is a compile error**, not a forgotten `if`.
- **What the red team audits is the recipes** — a small closed set — not every caller.

`TransactionBuilder` keeps `addEntry` **private** and `transfer()` as the only constructor of pairs, so a
single-legged transaction stops being possible rather than being detected.

The sign is not a convention repeated at each site. `NORMAL_BALANCE: Record<KnownAccountType, NormalBalance>`
and a single `signedDelta(type, direction, amount)` are the one place direction becomes a signed delta, used
by the trigger (through the same table materialised in SQL) and by reconciliation. That closes `S8` at the
root: today the formula is written twice, which is exactly why the two could disagree and report false drift
on `revenue`, `payable` and `fee`.

`WITHDRAWABLE: Record<KnownAccountType, boolean>` sits beside it: `wallet` is the customer's money and can
leave; `credit` is credit the platform *granted* — a promotion, an apology, a trial extension — and must not.
Without the distinction a promotional credit becomes a real payout and the platform pays out money it never
collected, with nothing complaining because the ledger balances.

---

## 2. `B1` · Where level-2 money lives

This was the plan's open decision, and it blocked wave 1 because it decides the schema wave 1 creates. It is
now decided, and the partition is **configuration**.

**The ledger is always in `backoffice`.** Accounts, entries, holds, checkpoints, reversals, commitments,
grants, usage, rate cards, catalogue, payouts, escrow and reconciliation — with `tenant_id` derived from
`partyTenantScope`, and always reached through `qualifyBackofficeTable`
([backoffice_table.ts:22](packages/core/src/utils/backoffice_table.ts#L22)), never through the literal, which
`check-no-hardcoded-backoffice` already watches (`N7`). The precedent is literal
([worm_ledger_writer.ts:13-15](packages/core/src/services/worm_ledger_writer.ts#L13-L15)): *"Because the row
lives in `backoffice` and is keyed by a `tenant_id` column, this never routes through `tableLocation`, so it
survives `tenant:purge-expired` and the tenant request role cannot DROP it."* Evidence outlives the tenant.

**The document lives where configuration says:** `config.conto.documents.placement: 'backoffice' | 'tenant'`.

- **Why config and not doctrine.** The rental reason — the document belongs to the tenant and is deleted with
  it — is a business policy, not a property of money. A pure-SaaS host wants them in `backoffice`. Hardwiring
  rental's choice into the library is what D1 forbids.
- **Default `'backoffice'`**: the only placement that works under all five isolation drivers.
- **`'tenant'` is validated at boot against the active driver.** If `driver.tableLocation()` does not yield a
  namespace of its own, it is **refused** with `document_placement_unsupported`. There are two precedents for
  refusing by driver: `tenant:backup` under `sqlite-memory`
  ([sqlite_memory_driver.ts:36-38](packages/core/src/services/isolation/sqlite_memory_driver.ts#L36-L38)) and
  the AI vector store refusing `rowscope`.
- **Numbering is never split.** The allocator is central under both placements: it is the only thing that
  guarantees density.
- **Placement is immutable once the first document is sealed.** Trigger, guard and doctor check — the exact
  sibling of invariant 40 (timezone).

## 3. `B2` · `perTenantMigrations`, and the hole to ask core for

The mould is verified: the directory lives at the **package root** (`tenant_migrations/`, **not** under
`stubs/`), with filenames that are real Lucid timestamps because **the filename *is* the key in the
`adonis_schema` ledger**; it compiles to `build/tenant_migrations` via an entry in `tsconfig.build.json`; and
the manifest points there ([packages/ai/package.json:63](packages/ai/package.json#L63)). Only `ai` and
`crypto` declare it. The bodies are **schema-agnostic on purpose**: no `withSchema`, no interpolated
`tenant_<id>`.

And the difference that decides whether this stays clean: **`backoffice` migrations are published to the host
as stubs** (the host owns the file, and the name is re-stamped and namespaced), while **per-tenant migrations
travel compiled inside the package** and are run by `tenant:migrate` / `healTenant`.

**The hole:** the fold is **unconditional**.
[`satelliteMigrationDirs()`](packages/core/src/sdk/configure_kit.ts#L176-L185) filters on
`s.manifest.perTenantMigrations` and nothing else; it never reads configuration. A host with
`placement: 'backoffice'` would receive empty document tables in **every** tenant schema.

The closure, with the ask stated and its alternative declared: **wave 0 item 1** asks core for a declared
selection, so a satellite can condition its per-tenant contribution. It is a small change at a single point
and benefits all eight satellites. **If core says no**, the declared alternative is that both tables always
exist and are only written under `placement: 'tenant'`, with a doctor check reporting the inert tables. It is
**not** solved with a conditional `up()`: a schema ledger that sometimes lies is worse than an empty table.
Runtime `placement` and what is installed are **cross-checked** at boot; a mismatch refuses.

## 4. `B5` · A tenant has N provider identities, each with a role

A company pays us for a SaaS subscription **and** collects rents through the marketplace: **two provider
identities for one tenant**, with different roles (`subscriber`, `vendor`).

What exists today, verified, and why it is not an additive `ALTER`:

- `tenant_id` **is** the PRIMARY KEY (`0001_create_billing_customers_table.stub:20`;
  `billing_customer.ts:13-16`). There is no `id` column. A second row is a PK violation.
- `billing_subscriptions.tenant_id` **references that PK** with `ON DELETE SET NULL`.
- **Seven call sites do `BillingCustomer.find(tenant.id)`** and return "the" identity, with no notion of which.
- `ensureCustomer` returns on the first row and **cannot create a second** (`billing_service.ts:148-150`).
- **And the worst:** the checkout handler **already treats a second identity as an error and does nothing** —
  `billing_event_dispatcher.ts:75-88` logs `billing.checkout.duplicate_customer` and returns
  `{ outcome: 'noop' }`. A vendor-side checkout against an already-subscribed tenant is **discarded**, with an
  error log as the only signal.
- The five `where('providerCustomerId', X).first()` **do not filter by `provider`**.
- `currency` is treated as one fact per tenant: `billing_service.ts:196-206` throws `currency_mismatch`.

The additive migration, in three steps:

1. `billing_provider_identities`: `(id, tenant_id, party_id, provider, role, routing_state, external_id,
   status, currency, created_at, updated_at, deleted_at)`, unique `(provider, external_id)` and a **partial
   unique index** `(tenant_id, provider, role) WHERE deleted_at IS NULL` — a partial index, **not**
   `UNIQUE … WHERE`, which is syntax PostgreSQL does not have and which this corpus already caught in two
   separate designs. Backfill with `role = 'subscriber'` and `routing_state = 'primary'`. Dual write.

   `routing_state` is `'primary' | 'draining'` and it is what makes the plural index above **decidable**: the
   index permits `(t, stripe, vendor)` and `(t, lemonsqueezy, vendor)` to be live at once, and something has
   to say which one the next checkout opens against. Two guarantees, both in the engine (D3):

   - **At most one primary** per `(tenant, role)` — partial unique index
     `(tenant_id, role) WHERE routing_state = 'primary' AND deleted_at IS NULL`, raising `23505` at the
     statement.
   - **Exactly one whenever any live identity exists** — not expressible as an index, so a
     `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` checks it at `COMMIT`, raising `P0001`. Per-row it
     would be unsatisfiable, which is `S1` a second time: swapping the primary is legitimately two writes.

   Why a state and not `is_primary boolean`: `false` cannot distinguish *retired*, *broken* and *halfway
   through a migration*, and those need different operational answers. The runtime that consumes it is
   `04-extension-and-adoption.md` `U5`.
2. Readers migrate, including the checkout no-op, which now resolves **(tenant, role)**. `billing_customers`
   becomes a **view**, with its honest limit declared and its doctor check.
3. The old write is retired. The `down()` **refuses** if any identity exists with a role other than
   `subscriber`.

**A consequence nobody wrote down:** Invariant 3 now resolves **(tenant, role)** — an event from a connected
account and one from the subscription arrive through the same webhook, and today nothing tells them apart.

**Read that sentence precisely, because it is easy to over-generalise and the corpus did.** It is about **one
provider**: Stripe platform against Stripe Connect, which genuinely do share an endpoint, a secret and a
signature scheme. It is *not* a statement about two different providers. Two providers have two endpoints, two
secrets and two schemes, and they never share a webhook. Conflating the two readings is what produced the
question that opened `U5`.

### 4a. The plural schema under a singular runtime, and the key that cannot survive it

The table above is plural: it carries `provider`, and `(provider, external_id)` is unique. **The runtime is
not** — one `driver`, one active registry entry, one webhook controller. That contradiction is decided in
`04-extension-and-adoption.md` `U5`, in favour of plurality; what belongs here is the one piece of **schema**
plurality breaks, which is finding **D9**:

`billing_processed_events` has `event_id` as its **primary key**, and the webhook controller writes
`ON CONFLICT (event_id) DO NOTHING`
([billing_webhook_controller.ts:42-46](packages/billing/src/controllers/billing_webhook_controller.ts#L42-L46);
`0003_create_billing_processed_events_table.stub:23`). `provider` is a plain column, outside the key. Under
one provider that is merely tight. Under two it is **wrong**, because the id spaces are unrelated and only one
of the three is even the provider's:

| Provider | Where `event.id` comes from |
|---|---|
| Stripe | the real `event.id` (`stripe_webhook_mapper.ts:12`) |
| Lemon Squeezy | **synthesised by the driver from a hash of the raw body** — *"LS bodies carry no stable event id"* ([lemon_squeezy_mapper.ts:120-132](packages/billing/src/drivers/lemon_squeezy/lemon_squeezy_mapper.ts#L120-L132)) |
| Paddle | `body.event_id ?? ''` — **the empty string** when absent ([paddle_mapper.ts:149](packages/billing/src/drivers/paddle/paddle_mapper.ts#L149)) |

A collision across that key does not fail loudly: the duplicate branch logs `billing.webhook.duplicate` at
**`debug`** and returns `200`. The provider is told the event was accepted, and the effect never happens. That
is invariant 2 — *"a provider event produces at most one effect"* — silently becoming *at most one effect
across all providers*, which is a different and false statement.

Two corrections, and the second is independent of plurality:

1. **The key becomes `(provider, event_id)`**, additively: composite unique index, backfill, then swap the
   primary key. Invariant 79.
2. **An event with no id is refused, not stored under `''`.** Paddle's `?? ''` gives every id-less delivery the
   same key, so the first one absorbs all the rest — a live defect today, with one provider. An event with no
   id has no idempotency, and pretending otherwise is worse than refusing: `webhook_event_id_missing`, and the
   provider retries.

---

## 5. The tables, and what the engine holds

Tables in `backoffice`, all with `tenant_id` derived from `partyTenantScope`, all on the RLS list:
`billing_accounts` · `billing_transactions` · `billing_ledger_entries` · `billing_account_holds` ·
`billing_balance_checkpoints` · `billing_ledger_reversals` · `billing_commitments` ·
`billing_entitlement_grants` · `billing_usage_ledger` · `billing_usage_rollups` · `billing_rate_cards` ·
`billing_catalog_items` · `billing_documents` and lines · `billing_document_sequences` · `billing_payouts` ·
`billing_escrow_releases` · `billing_reconciliation_checks`.

| Guarantee | Mechanism |
|---|---|
| Double entry per transaction | `CONSTRAINT TRIGGER` **deferred to COMMIT** (per-row is unsatisfiable, `S1`) |
| One currency per transaction | the same deferred trigger |
| An entry's currency is its account's | its own trigger (the one the schema left annotated and unwritten, `S15`) |
| Ledger append-only | all **four** triggers of the `ai_audit_logs` pattern, including the statement-level one for `TRUNCATE` (`S17`) |
| No voluntary overdraft | `CHECK` on the available balance, with externally-caused negatives confined to account types that admit them (`C3`) |
| The balance has exactly one writer | `REVOKE UPDATE (balance, held_balance)` from the application role, and the entry trigger runs `SECURITY DEFINER`. The service gets `42501` even if the scan is bypassed (invariant 77) |
| Held never exceeds balance | `CHECK`, and `held_balance` is maintained by **the same single writer** as the balance (`S12`) |
| Idempotency | unique `(tenant_id, idempotency_key)`, **never global** (`S7`) |
| Webhook idempotency | unique `(provider, event_id)` — **not `event_id` alone**, whose id spaces are unrelated across providers (D9) |
| At most one primary identity per `(tenant, role)` | partial unique index `WHERE routing_state = 'primary' AND deleted_at IS NULL` |
| Exactly one, whenever a live identity exists | `CONSTRAINT TRIGGER` **deferred to COMMIT**: swapping the primary is two writes, so per-row is unsatisfiable (`S1`) |
| Dense numbering | a sequence row with `FOR UPDATE` inside the document's transaction; **not `nextval`**, which advances in an aborted transaction too |
| No PII in the ledger | the column set exactly equals a reviewed allowlist, copied from `check-ai-invariant-5` |

All in **PostgreSQL 14**-compatible syntax, with a scan pinning it against the floor published in the README
and quickstart (`S6`, `N8`).

## 6. `N14` · Invariant 33 is not implementable as written

Three things are true and the invariant as written ignores all of them:

1. **The RLS list is edited by the host.** The stub says *"EDIT `TABLES` to match the satellite tables you
   actually installed"* and contains **only core's eight `tenant_*` tables**. No `billing_*` is there.
2. **Two current tables cannot satisfy the policy.** `billing_processed_events` (PK `event_id`) and
   `billing_subscriptions` (PK `provider_subscription_id`) have **nullable** `tenant_id`, and the predicate is
   `tenant_id::text = nullif(GUC,'')`: NULL matches nothing. Under RLS they would return zero rows — which is
   risk `R7`.
3. **The gate that actually runs is static.** `check-backoffice-isolation.mjs` discovers
   `BackofficeBaseModel` models from the code and requires `tenant_id` near every `.query(`, with
   `// backoffice-scope-exempt` as the only escape. Billing already carries **five** such markers.

So invariant 33 splits in three:

- **33a** — every money table in `backoffice` carries a **non-null** `tenant_id` and appears in the RLS stub
  the package publishes.
- **33b** — every money table in the tenant schema carries **no** `tenant_id`: the schema *is* the scope.
- **33c** — every new `backoffice-scope-exempt` needs a written reason and its row, copied from the guard
  allowlist.

## 7. AdonisJS integration

- **Boot:** extends the existing `definePlugin`. `bind` registers `LedgerService`, `AccountService`, the seven
  extension registries and the engines as **container singletons**, never `new`-ed per request. `boot`
  validates config through `validate_config.ts` and seeds the registries. `start` subscribes events and
  registers jobs. `shutdown` drains the usage aggregator.
- **Configuration:** `defineContoConfig` with `SatelliteConfigRegistry` augmentation, as today. The new blocks
  (`money`, `ledger`, `entitlements`, `usage`, `pricing`, `documents`, `marketplace`, `businessModel`) go
  there, and `Record<keyof ContoConfig, Validator>` makes a new key without a validator fail to compile.
- **Models:** Lucid over `BackofficeBaseModel`, with `selfAssignPrimaryKey` where the PK is a uuid, exactly
  like the five current models.
- **Events:** the twelve, as `BaseEvent` classes, which is how the satellite already dispatches.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Entry write | **closed** | an entry that could not be written is never invented |
| `placement: 'tenant'` under an incompatible driver | **closed** at boot | `document_placement_unsupported`, with two precedents for refusing by driver |
| Placement or installed-capability mismatch at boot | **closed** | a schema ledger that disagrees with configuration is refused, not reconciled silently |
| Payout against available balance | **closed**, checked **inside** the debit transaction | two concurrent payouts must not both pass |
| Externally-caused negative balance | **recorded and flagged** | `C3`: refusing does not prevent the chargeback, it only loses the trace |

## What this does not buy you

The `down()` of wave 1b is not a reversal. It **refuses** if any non-platform account exists, by design. Once
a host has written an entry, the real reversal of a money wave is **to stop writing through that path**, never
to delete rows. A balance corrected by hand over a hash-chained ledger destroys the only evidence of what
happened.

Making `billing_customers` a view breaks a host doing raw `INSERT … ON CONFLICT` — Postgres does not support
it over views. The Lucid model is unaffected, which is the majority case, and it ships with a doctor check
that greps for the table name in the host's `app/`.

## Blast radius

Everything after wave 1b. The tables here carry every later capability's foreign keys, and the four
immutability triggers are what makes the corpus's claims about tamper-evidence true rather than aspirational.
A trigger that exists but that no test has fired is a trigger we do not know exists — which is why every one
of them ships with an injected mutation (`10-testing.md`).

## Honesty bound

RLS in this design lands at **two milestones, not seven** (`11-migrations.md`), so waves 2–6 run without RLS
over their new tables. That is a conscious decision with three mitigations, and it is risk `R11`.

And RLS never defended against an operations session: the stub itself requires the role *"must NOT have
BYPASSRLS or SUPERUSER"*. The real control over a `psql` prompt is the connection role, not the policy.
