# 15 Maintenance bombs, the plan's own defects, and Karimoto

> **Source:** P1 §10 L1420–1489 · P1 §11 L1490–1537 · P1 §12 L1538–1557 · P2 §18 `U4` L829–841

Three lists that answer three different questions. **How does this design rot?** (66 bombs, each with the gate
that defuses it.) **What was wrong with the design itself, before anyone typed it?** (31 defects, attacked as
an adversary would.) **How do we know it is finished?** (Karimoto, `M5` and `U4`.)

---

## 1. The bombs

Each row is a way this design decays, and the gate that makes the decay a red build instead of a slow
surprise. A bomb with no gate is a comment.

<!-- count:bombs start -->

| Bomb | Defused by |
|---|---|
| A new `ContoErrorCode` with no documented row (already happened) | bidirectional spec + the three total `Record`s |
| A stub is added to `ledger` and the four capabilities downstream of it keep publishing without it | **cannot happen**: `migrations` holds own stubs only and the transitive list is derived by `resolveCapabilities`. The version of this design where each array carried its prerequisites' stubs is the version where it can, and where the failure is a table that does not exist |
| A provider is added to `configured` and its webhook route is registered, but reconciliation is never extended to it — so it never reconciles and nothing says so | the per-provider reconciliation set is **derived from `configured`**, never from a second list; a configured provider with no reconciliation row is an `error` in the doctor (invariant 83) |
| A high-severity guard with no runbook entry, or a runbook with a dead id | bidirectional spec with named floors |
| A new account type with no declared normal balance | `Record<AccountType, NormalBalance>` |
| A new movement kind with no recipe | `Record<MovementKind, Recipe>` |
| A new rate model with no arithmetic | `Record<RateModel, Applier>` |
| An entitlement combination operation left unimplemented | `Record<CombineOp, Combiner>` |
| A new state with no ledger effect | `Record<State, LedgerEffect>` |
| Application code writing the balance as well as the trigger | invariant 9, single writer |
| A later migration handing `UPDATE` on the balance columns back to the application role, or a host running app and owner as one role | invariant 77, the doctor check that the grant is still revoked |
| A clock or a random value entering an idempotency key | invariant 30 |
| A global idempotency uniqueness creeping back in | invariant 14, with its migration precedent cited |
| A second place that numbers, or an external call inside its transaction | invariant 23, two clauses |
| A country with no price falling back to another currency | the selection refuses; a spec of the refusal, not of the fallback |
| A margin stored as truth, or an allowance decided in two places | invariants 20 and 21 |
| A tax rate, a country or a provider price in source | `check-conto-no-baked-{tax,pricing}` |
| A float touching an amount, or a `number` in a money signature | invariant 16 + the api-extractor golden |
| A fourth copy of the hash chain | scan of the advisory lock outside the allocator |
| A new money table with no `tenant_id` or outside RLS | invariant 33a |
| A SQL function demanding a version above the published floor, **or a shape PostgreSQL does not have** (`UNIQUE … WHERE` as a constraint, which appeared in two separate designs) | scan against the PG 14 floor, extended to nonexistent shapes, and the migrations actually running in the integration tier |
| A percentage or a number of days sharing a column with an amount | invariant 58 |
| A promotion applied twice to one document, or a per-party limit that limits nothing | invariant 60, the same mechanism for both limits |
| A provider secret or an authentication trace persisted in clear | invariant 59 |
| A billing anchor inheriting the deployment date in the backfill | invariant 56, with a spec over pre-existing rows |
| A local rejection ceasing to charge a card the provider does accept | invariant 62 |
| A quote promising one amount and an issue charging another without saying so | invariant 61 |
| A trigger that exists but that no test fires | an injected mutation per trigger |
| The chaos tier passing empty through a broken glob | spec-count floor |
| A new extension surface with no `contractVersion` or documentation | `check-extension-contracts.mjs`, which already exists |
| A new command or event with no documented row | `commands_documented` of CORE + bidirectional spec over `events.md` |
| A contract version bumped without its row in `contract-versions.md` | `check-extension-contracts.mjs` |
| An engine loading in a host that did not declare it | boot spec per `businessModel`, in both directions |
| A `businessModel` change over data written under a narrower engine set | boot refuses the declared model if there is incompatible data |
| A purger deleting idempotency keys inside the retry window | invariant 39, derived from config and not from a literal |
| Checkpoints too far apart, degrading the fold to O(n) with no alarm | declared maximum distance + metric + doctor check |
| A money read routed to a replica | invariant 36 |
| Card data entering and taking the package out of PCI scope | invariant 37 |
| A conto compliance capability living in a second system | it registers in the manifest that already exists; if it does not fit, that manifest is generalised into core |
| A split whose parts do not sum to the total | invariant 34, checked in the constructor and by properties |
| A template edited changing an already-issued invoice | invariant 41, with the spec that edits the template and demands the same byte |
| A new discount with no declared order, or applied on the wrong base | invariant 42, `Record<DiscountKind, Applier>` + three-element spec |
| A `proration_behavior` surviving in a driver while we issue the document | invariant 43, scan of the parameter in the three drivers |
| An escrow released with a method that can still fail days later | invariant 44, available against settled and not against charged |
| A preview that assigns a number or persists, or that diverges from what is issued | invariant 45, two clauses |
| A second credit balance living at the provider | invariant 47, reconciliation check |
| A new field creeping into the sync toward the provider | invariant 48, reviewed allowlist |
| A money row written with a null `party_id` "to resolve later" | invariant 49, `NOT NULL` plus the merge recipe |
| A new account type with no declaration of whether its balance can leave | invariant 50, `Record<AccountType, boolean>` |
| A free-trial path writing to `billing_commitments` | invariant 51 |
| A promotion counter checked outside the transaction | invariant 52, with its concurrency spec |
| A new column in the payment-methods table | invariant 37 extended, allowlist |
| A published scope with no isolation scope | invariant 54, a spec that runs it with two parties |
| The vendor portal folding the ledger per request, or reading it from a replica | `05` §K plus invariant 36 |
| An internal model made substitutable by the host | rejected by design: side table or declared `metadata`, never inheritance over the scopes that hold isolation |
| A static `import` putting the marketplace into a pure-SaaS host's graph | invariant 63, declared closure + guard with a counter + child-process spec |
| A fluent façade moving money on its own, with a second route that diverges | invariant 64 |
| Two plugins registering the same id and letting the config file's order decide | invariant 65, with both origins named |
| A new library id standing on a host's | invariant 66, reserved prefix space |
| A new error code that no test reaches | invariant 67, the gate that cannot be bought with happy paths |
| A `--dry-run` that does write | invariant 68, digest before and after |
| Two operators running the same money command at once | invariant 69, named lock |
| An extension that hangs, throws or returns garbage, and the system stays quiet | invariant 70, hostile suite per surface |
| A command exiting zero after a partial failure | published exit-code table + bidirectional spec |
| A posture hardened within a minor version, breaking a host that changed nothing | written rule + a table-by-table spec of what each posture switches on |
| **A count written in prose desynchronised from the table that counts it** (already happened in this corpus: two sections said 33 scans over a table of 40) | bidirectional spec between the invariant table, the guard registry and every number written next to "invariants", with an anti-inert floor, traced from `ai_doc_counts_documented.spec.ts` |

<!-- count:bombs end -->

---

## 2. The thirty-one defects of the plan's own design

Beyond the defects corrected in the input documents (`01-context-and-defects.md`), these are the ones in the
design itself, attacked as an adversary would and fixed before writing code.

<!-- count:plan-vulnerabilities start -->

| # | Defect of the first design | Consequence | Fix |
|---|---|---|---|
| 1 | One ledger row per `settle` | Hundreds of serialised locks per AI response | `progress`/`final` phase |
| 2 | Delta derived from `settle`'s return value | `settle` is fail-open: it would stop billing with no signal | Its own watermark; recording is fail-closed |
| 3 | Numbering by `SEQUENCE` | Invisible gaps in aborted transactions | A row with `FOR UPDATE` inside the document's transaction |
| 4 | Tax resolver inside the numbering transaction | A slow call blocks all issuance for that issuer | Price and resolve first; scan of the transaction body |
| 5 | Credit notes sharing a sequence | Numbering stops being dense and the verifier goes blind | One sequence per document type |
| 6 | `effectiveTo` null by default | Every free trial becomes permanent | A date or an explicit `perpetual`, demanded by the type |
| 7 | Payout validated against a balance read before the entry | Two concurrent payouts both pass | The check inside the debit transaction |
| 8 | Balance entries one per provider event | A partial write invents or destroys money | Sealed batch; the fold ignores unsealed batches |
| 9 | A fixed commission in a currency other than the charge's | Netting would need an exchange rate: FX through the back door | The percentage one inherits the currency; a fixed one in another is refused |
| 10 | A usage adjustment for a closed account | Lost silently | A terminal period that does not seal until the account closes, plus a metric |
| 11 | A `user` with a wallet inside a tenant | Money rows per user, isolation unanswered | `partyTenantScope` + a dedicated isolation spec |
| 12 | A limit layer fail-closed down to the base | A blip revokes a paid add-on: an availability incident becomes a revenue one | Last known good within grace; never widens |
| 13 | Nowhere for money in flight | Every provider reconciliation would show permanent drift and nobody would know if it were real | A transit account per provider; reconciliation compares three numbers and is therefore decidable |
| 14 | Provider fees outside the model | The ledger never matches the statement and the difference grows silently | Their own expense account, recorded when the provider reports them, never estimated |
| 15 | Refund as a single unrepeatable operation | Cannot express partials, multiples, or reversing a reversal when a chargeback is won | A refund graph with the sum bounded by the original in the database |
| 16 | Mutable billing timezone | Changing it relabels already-billed facts and unbalances an issued document | Immutable after the first sealing |
| 17 | Nothing forces checkpoints to be sealed | The fold degrades to O(n) with no alarm firing | Declared maximum distance, metric and doctor check |
| 18 | Financial retention versus right to erasure with no posture | Someone eventually deletes rows from a chained ledger, which is irreversible | Legal-obligation basis, pseudonymisation through the path the crypto satellite already has |
| 19 | **Proration left ownerless once "the provider is the system of record" is repealed** | The commonest SaaS event produces wrong lines; and without it, timezone, residue and credit balance never pay off | Wave 4, in the engine that already prices, with edge goldens and a declared immediate-versus-accrued rule |
| 20 | A hold recorded because `authorize` returned | Under SCA the hold may not exist: the ledger invents one and the renter sees a deposit their bank never blocked | A `requires_action` state that is **not** a ledger movement, only an attempt against the transit account |
| 21 | Consolidated invoice with no cycle anchor | Consolidating three commitments with three period ends is impossible: wave 5's promise cannot be kept by the model | A declared cycle anchor, aligned by proration |
| 22 | A local credit balance coexisting with the provider's | A credit applied twice or never, and each side balances against itself, so it is invisible | The provider's is declared unused and a non-zero value is a reconciliation finding |
| 23 | A sealed document re-rendered on demand | Editing template, logo or catalogue changes an already-issued invoice: forgery without intent | A single render at sealing, digest stored, and the spec that changes the template and demands the same byte |
| 24 | **A single wallet type** | Credit the platform gives away ends up leaving as a real payout, and nothing complains because the ledger balances | Withdrawability per account type, checked on the payout path |
| 25 | Freemium modelled as a free commitment | Puts money that does not exist and subscriptions nobody bought into the ledger, contaminating every revenue metric | Trial validity lives on the party, not in `billing_commitments` |
| 26 | Cancellation as a boolean | Either access is cut on day 1 of a period paid to the 15th, or kept after expiry. Both are incidents | `active → cancelling → ended` with a date, and the gate looks at the date |
| 27 | Promotion usage limit checked before the transaction | A "first 100" sells one hundred and forty under concurrency | Conditional decrement inside the same transaction that applies the discount |
| 28 | `LEGAL_SUBSCRIPTION_TRANSITIONS` keeps its "never refuse, only warn" posture | With the ledger as system of record, that is silently accepting a transition our own money declares impossible | The table stays and the posture changes: illegality becomes a paged reconciliation finding, and the docblock is rewritten in the same commit |
| 29 | Preview asserted identical to issue | Either the spec is flaky, or the implementation freezes stale prices. Neither is what a customer needs | A quote with validity and expiry; the issue flags the divergence instead of hiding it |
| 30 | Local expired-card rejection treated as truth | With network card updating, customers who would have paid stop being charged: a revenue regression disguised as prudence | Only the unambiguously expired, and the provider's answer wins |
| 31 | An expired action deadline treated as a terminal failure | If the provider confirms afterwards, local `failed` stands against remote success and nobody looks | Not a final state: a case for the transit account and for reconciliation |

<!-- count:plan-vulnerabilities end -->

**Accepted and declared:** the library does not know whether a host's tax rate is correct, only that it is
declared and in force; reconciliation against the provider detects the discrepancy but does not decide who is
right; the ledger records what reached the sink and does not invent what never arrived; and numbering is serial
per sequence and period, with no performance promise beyond what its spec demonstrates.

---

## 3. `M5` and `U4` · Karimoto as the acceptance criterion

The plan gave the two Karimoto legs one sentence each (`M5`). They are acceptance criteria, and they are what
stops this corpus being a design with no consumer (risk `R6`).

<!-- count:karimoto-facts start -->

| What the demo did by hand | Where it fits |
|---|---|
| `INV-YYYY-NNNN` per company | Wave 5, a sequence scoped to the issuer |
| 20 % Moroccan VAT | Wave 5, the host's resolver, correctly **outside** the library |
| Lines with quantity and unit price | Wave 5, the consolidated invoice |
| Refunds | Wave 5, credit note plus entries |
| `depositHeld` on the card | Wave 7, `authorize`/`capture`/`void` |
| Cash or transfer as a payment method | Wave 7, the offline rail |
| Rate per day and vehicle category | Wave 4, the versioned tenant catalogue |
| The AI assistant, given away today | Waves 3 and 4, metering and markup |
| Money in a 32-bit integer (cap 21.4 M MAD) | Wave 7, to `bigint` under invariant 16 |

<!-- count:karimoto-facts end -->

**`M5` · The two legs.** Leg 1 closes wave 3: the AI stops being given away, which is the first time metering
produces a rateable fact. Leg 2 closes wave 7: the deposit, the offline rail and the money moved to `bigint`.
Each is a gated delivery with its own acceptance, not a follow-up.

**`U4` · The nine money facts, as a traceability gate.** Rental's nine facts enter as a traceability table —
fact → `MovementKind` → wave → spec — with a bidirectional spec: **a fact with no recipe is red**. It is the
gate rental was going to run afterwards, moved upstream.

| Money fact | Enters as |
|---|---|
| Booking charge | `marketplace.purchase` |
| Commission | `commission.charge` |
| Settlement to the owner | `escrow.release` |
| Deposit held | `authorize`, an attempt against the transit account — **not** a ledger movement |
| Partial capture for damages | `capture` with a declared amount |
| Deposit release | `void` or the remainder of the capture |
| Extra charge | a one-off payment |
| Cash taken at the counter | `offline.receipt`, with operator attribution |
| Cancellation refund | `refund.issue`, citing the original transaction |

**Honest limit:** the **guest checkout** (invariant 49) **is not a rental requirement** — its saga validates the
customer's account at step 1. It is kept because a B2C marketplace needs it, and it is labelled a **capability
with no first consumer**, which is what this repo already earned itself with `LasagnaCapabilities`.

**And the single declared limit of the whole Karimoto criterion:** the library owns the **storage** of the
catalogue, not its business semantics. If moving the demo surfaces something the design does not express, it is
reported as a design gap and fixed there, never worked around in the app.

---

## Fail postures

Every row of §1 is a build-time posture: the bomb is defused by a gate that turns the decay into a red build.
The three that are **not** build-time, and therefore need a human, are worth separating:

| Bomb | Why it cannot be a build gate |
|---|---|
| Checkpoints too far apart | it is a runtime property; a declared maximum distance, a metric, and a doctor check |
| A second credit balance at the provider | it lives in someone else's system; a reconciliation finding |
| A host editing a published migration (`MIG6`) | undetectable by design; a runbook entry |

## What this does not buy you

A gate per bomb makes decay noisy, not impossible. Roughly a third of these rows are scans, and a scan is only
as good as its control fixture — which is why every one ships with a fixture it *must* catch.

And §2 is a record of defects **already fixed in the design**. It is kept because the reasoning is the valuable
part: the same defect shape reappears, and someone reading row 24 will recognise it the next time two things
end up measuring the same thing.

## Blast radius

The last bomb in §1 is the one that made this whole corpus's gate necessary: a count written in prose drifting
from the table it counts. It already happened here twice — two sections claiming 33 scans over a table of 40,
and this bundle's own file count saying 19 when it was 20. The gate that catches it is
`check-traceability.mjs`, and the fact that it caught its own author is the best evidence it works.

## Honesty bound

Sixty-six bombs is not the complete set of ways this design can rot; it is the set that was foreseen. The
list is append-only, like everything else under D7, and the honest expectation is that waves 4 through 7 each
add rows to it as they discover decay paths nobody predicted from here.
