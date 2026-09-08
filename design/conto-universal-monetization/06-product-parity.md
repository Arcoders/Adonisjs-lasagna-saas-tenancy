# 06 Product parity: the Cashier lesson, and the five audited designs

> **Source:** P1 §5c L564–800

The comparison against Laravel Cashier v13 is right in its verdict and needs one reframing.

**Cashier is cheap to adopt because it owns almost nothing.** PDFs, promotion codes, proration, taxes and
credit balance are **Stripe** features exposed through a thin API; its explicit doctrine is "the provider is
the system of record and we mirror it". That is exactly the doctrine this bundle repeals. So every row the
comparison marks "add" is not a feature we lack: it is **something that is free today and stops being free
the day we issue the document ourselves**. Writing it is part of the bundle's honest cost, and none of the
input documents paid it.

---

## 1. Three credits the comparison gave us that the plan had not earned

| Row | What the table claims we have | What is actually there |
|---|---|---|
| Coupons | "discounts as movement recipes" | **Nothing.** The package's only discount support is `allowPromotionCodes?: boolean` ([types.ts:234](packages/billing/src/contracts/types.ts#L234)), which hands the entire concept to the provider. The plan never mentions them |
| Grace periods | "modelled as `Commitment`" | The **package** has them and they work (`dunning.gracePeriodDays` → `sub.dunningDowngradeAt`, [billing_event_dispatcher.ts:286-322](packages/billing/src/services/billing/billing_event_dispatcher.ts#L286-L322)). The **plan** never says where they land once `Commitment` arrives. Not a feature gap: live behaviour with no home in the new model, which is how things get lost in a migration |
| Subscriptions / `swap()` | "`Commitment` is more general" | `swap()` is not a state change, it is **arithmetic**. And today the proration is **computed by the provider**: [stripe_driver.ts:234](packages/billing/src/drivers/stripe/stripe_driver.ts#L234) sends `proration_behavior: 'create_prorations'` and [paddle_driver.ts:203](packages/billing/src/drivers/paddle/paddle_driver.ts#L203) `proration_billing_mode: 'prorated_immediately'` |

## 2. The ten Cashier features, as the money defect each one really is

All ten are adopted. None enters as "a product feature": each enters through the invariant that holds it,
because a money feature without an invariant is a money feature that bends.

| # | What Cashier has | What it actually is | Where it enters |
|---|---|---|---|
| 1 | PDF invoice | A sealed document **re-rendered on demand** changes by itself. Edit the template, the logo or the catalogue and an already-issued invoice shows something else — forgery, even unintended. Cashier cannot have this bug because Stripe stores the PDF; we get it the day we store it. Render **once at sealing**, store the artifact with its digest, always serve that | Wave 5, invariant 41 |
| 2 | Multiple discounts | **Discount application is not commutative**: 10 % then €5 is not €5 then 10 %. And a discount is not a loose negative line: it moves the taxable base, the commission base and revenue recognition at once. A priced concept with a **declared total order** and the residue rule of `05` §C | Wave 4, invariant 42 |
| 3 | Sync the customer to the provider | This is **egress**: pushing a tenant's PII to a third party, with its residency and legal basis. What leaves the building is a reviewed field allowlist, not "the metadata" | Wave 0, invariant 48 |
| 4 | Preview the next invoice | **A preview that can diverge from what is issued is worse than none**: it turns an avoidable dispute into a dispute with written evidence against you. Same code path, with a flag that **forbids** assigning a number or persisting, and a spec demanding preview and issue agree on identical inputs. It is also what makes proration auditable *before* the customer clicks | Wave 5, invariant 45 |
| 5 | SEPA and other methods | The point is not "support SEPA", it is that **not all methods settle at the same time**: a SEPA debit can fail days after reporting success. A marketplace releasing escrow on "payment ok" for a deferred method **is giving money away**. The capability needed is **settlement finality per method**, and escrow and payout open against finality, not against success. Hooks straight into the transit account of `05` §A | Wave 7, invariant 44 |
| 6 | Currency locale | Already there: `format(m, locale?)`. Only add that a sealed document's formatted string freezes with it, which falls out of row 1 | Wave 5, covered |
| 7 | Log channel for errors | Already there, and better: a guard registry with severity, evidence and runbook. A loose channel would be a second system | Wave 0, covered |
| 8 | Tax IDs | The point is not storing them: it is the **reverse charge**. A valid intra-EU VAT number changes **whether there is tax at all**, so fiscal identity is an **input** to the resolver, not an ornament on the document. And because validity changes over time, it **freezes into the document at sealing**, alongside the decision it produced | Wave 5, invariants 46 and 25 |
| 9 | Checkout metadata | The feature is accepted and **the trust model is rejected**: provider metadata is editable from their dashboard, i.e. an untrusted channel, and invariant 3 already says the tenant comes from the provider identity and never from the input. The authoritative link is the local intent row; the metadata is a correlation hint. The package already has the right pattern in `clientReferenceId` ([types.ts:235-236](packages/billing/src/contracts/types.ts#L235-L236)) and the work is to extend it | Wave 7, invariant 3 |
| 10 | Events per webhook type | Already there: the twelve events as `BaseEvent` classes | Wave 0, covered |

## 3. What the analysis does not see

**1 · Proration is left ownerless, and it is the commonest event in SaaS.** Today it is delegated wholly to
the provider. The moment we issue the document, a mid-cycle plan change has to produce **our** lines, and
nobody wrote who computes them. It is also where three items of `05` converge: it is arithmetic on a **period
boundary**, so it inherits the frozen timezone (§E); it produces **residue**, so it inherits the split rule
(§C); and a mid-cycle downgrade generates **credit balance**, so it inherits the carry-forward (§G). Without
proration of our own, those three never get to pay off. Wave 4, in the same engine that prices, with edge
goldens and a declared rule for immediate versus accrued.

**2 · `requires_action`: money the system thinks it has and does not.** Under European SCA an authorization
can come back asking for customer intervention, and then **the hold does not exist**. The package already
handles this world at subscription level, with `incomplete` and `incomplete_expired` mapped fail-closed
([stripe_mapper.ts:45-53](packages/billing/src/drivers/stripe/stripe_mapper.ts#L45-L53)), but wave 7 adds
`authorize`/`capture` for Karimoto's deposit and there is nothing there. If the ledger records the hold
because `authorize` returned, it **invents a hold that does not exist** and the renter sees a deposit their
bank never blocked. An explicit state, and **not a ledger movement**: an attempt against the transit account
until it confirms.

**3 · Billing cycle anchor.** Wave 5 promises a consolidated invoice, and consolidating lines from three
commitments with three different period ends **cannot be done**. The anchor is the precondition nobody stated:
either the periods align, or consolidation is a promise the model cannot keep. And aligning is, again,
prorating.

**4 · Two credit balances that will diverge.** Providers keep their own customer balance (Stripe
`customer_balance`), and `05` §G adds ours. With both alive, a credit is applied twice or never, and the drift
is invisible because each side balances against itself. Written posture: **the provider's balance is declared
unused**, and a non-zero balance there is a **reconciliation finding**, not a feature.

**5 · The live contract already violates invariant 16.** `Invoice.amountPaid` and `amountDue` are `number`,
and so are the three fields of the fiscal snapshot
([types.ts:145-161](packages/billing/src/contracts/types.ts#L145-L161)). It is the public surface of an
`Experimental` package, so wave 1 breaks it to `bigint` deliberately, with its row in the api-extractor golden
and its migration note.

## 4. The second pass, and the one item that was wrong

**A guest cannot be a null `party_id`.** The proposal is "create the transaction with `party_id = null` and
resolve it later by claim". That is literally `T13`, the defect that made **every tenant share one wallet**,
and it collides head-on with invariant 33a. A null in the column isolation hangs from is not a placeholder: it
is isolation switched off during the window in which money is being written. And email as the identity puts
PII inside the ledger, against invariant 13. The correct form costs the same, and is in
`02-money-and-parties.md`.

What the second pass adds that the plan did not have:

| Gap | What it really is | Where |
|---|---|---|
| **Granted credit versus wallet** | The best finding of both comparisons. `wallet` is the customer's money and **leaves**; credit the platform gives away **cannot**. Without the distinction a promotional credit becomes a real payout. Not a column: a `Record<AccountType, boolean>` of withdrawability, with the payout path checking it | Wave 6, invariant 50 |
| **Guest checkout** | A purchase with no account, the majority in B2C. A real party with a scope, never a null | Wave 7, invariant 49 |
| **Generic trial without commitment** | Modelling freemium as a free `Commitment` **pollutes the ledger** with money that does not exist and a subscription nobody bought. Trial validity lives on the party, and the host gate consults it before commitments | Wave 2, invariant 51 |
| **Grace period as a state machine** | Cancelling on the 1st with a period to the 15th is the norm, and "cancelled" with live access is a boolean that lies. `active → cancelling → ended` with its date | Wave 2; lands the live `dunning.gracePeriodDays` behaviour |
| **Payment method lifecycle** | Rejecting an expired card **before** touching the provider, and knowing which SEPA mandate backs a debit. With the trap the comparison misses: storing payment methods brushes PCI scope, which invariant 37 declares an asset. So the table is born with a **column allowlist** (type, brand, last four, expiry, provider token, status) and not one more | Wave 1, invariant 37 extended |
| **Promotions with usage limits** | A "first 100 customers" is a counter under concurrency, i.e. the classic oversell. It is decremented **in the same transaction** that applies the discount, or you sell 140 | Wave 4, invariant 52 |
| **Async tax-ID verification** | Verifying a VAT number is asynchronous, so a window exists in which a document is sealed on an unconfirmed premise. Sealing is not forbidden: **the state it was decided under is recorded**, and a jurisdiction requiring verified makes the resolver refuse | Wave 5, invariant 53 |
| **Query scopes** | Presented as ergonomics, it is **security**: if the host writes its own `where` over our schema, sooner or later it writes one without the scope | Wave 2, invariant 54 |
| **Self-service portal** | A vendor needs to see earnings and pending payouts. The trap is how they are computed: folding the ledger per request is the O(n) degradation of `05` §K, and reading from a replica violates invariant 36. It is a **read model** from sealed checkpoints, not an endpoint | Wave 7 |
| **Trial extension and immediate-invoice change** | Both are proration seen from another angle: extending an already-charged trial issues a credit, and an immediate plan change issues the cycle adjustment | Wave 4, on proration |
| **Out-of-session action required** | A recurring charge that asks for 3DS with the customer absent fails silently if nobody tells them. A domain event, and the host picks the channel | Wave 7, alongside `requires_action` |

## 5. Three architectural lessons: two adopted, one rejected

**Adopted, and the house already speaks the idiom.** Cashier's `trait Billable` is real ergonomics: forcing
the host to resolve the party by hand everywhere is how unscoped `where`s creep in. The AdonisJS form is not a
trait, it is a **Lucid mixin**, and it does not need inventing:
`withEncryptedFields` ([with_encrypted_fields.ts:71](packages/crypto/src/models/with_encrypted_fields.ts#L71))
already composes that way in this repo. A `withConto` gives `party()`, `walletBalance()` and `documents()` over
the host's model. Sugar over container services, never a second API that moves money on its own.

**Adopted.** Catalogue seeding for the smokes against real Stripe. Today they are blocking and depend on
someone having created the prices by hand in the dashboard.

**Rejected: host-substitutable models** (`Cashier::useSubscriptionModel`). In a package where isolation lives
in scopes and in `tenant_id`, letting the host swap the model class is letting them override the scopes that
hold isolation up, and it destabilises the api-extractor golden that buys the ten years. The real need — "I
want my own fields" — is met with a **host side table** keyed to ours, or a declared and validated `metadata`.
Extending by inheritance what can be extended by composition is the fast road to a fork.

**What the comparison confirms we should not copy**, and it is worth writing down because it justifies the
bundle's cost: delegating state to the provider, `stripe_status` as the column of truth, proration computed by
Stripe, a loose charge with no SKU, and customer balance living in Stripe. All five are things the package does
today and will stop doing.

## 6. The five complete designs, audited

`X.1` through `X.5` are the right way to deliver: schema, types, service, invariants and specs together. **All
five are adopted**, with the six chaos specs `C13`–`C18` taken as written, and twenty-one defects corrected —
four of which stop the migration running and seven of which cost money. Their invariants `B41`–`B62` are
renumbered into the corpus's single sequence.

**Four that do not run.** All four are PostgreSQL syntax that does not exist:

- `ALTER TABLE … ADD COLUMN CONSTRAINT chk_cancelled_implies_grace CHECK (…)` (`X.1`) has neither a name nor a
  column type. It ships as a separate `ADD CONSTRAINT` action.
- `UNIQUE (tenant_id, code) WHERE deleted_at IS NULL` (`X.2`) and
  `CONSTRAINT unique_default_per_party UNIQUE (party_id) WHERE …` (`X.5`): **PostgreSQL does not accept
  `WHERE` on a `UNIQUE` constraint.** It is a `CREATE UNIQUE INDEX … WHERE`, exactly the correction `S6`
  already made for `NULLS NOT DISTINCT`. That the same error reappears in two separate designs is the signal
  that the PG 14 compatibility scan must also look for this shape.
- The `CHECK` that invariant `B50` promises (`requires_action` requires `action_deadline`) **is not in `X.3`'s
  schema**: the invariant exists in the table and not in the database.

**Seven that cost money.**

| Where | Defect | Consequence |
|---|---|---|
| `X.5` | The expiry job does `.where('kind','card').where('exp_year','<',y).orWhere(q => …)` and **the `orWhere` is not grouped** | It applies at top level: it expires methods of any kind and any status. The textbook `A and B or C` without parentheses, with a blast radius of "everyone's payment methods". And `.update()` returns a number, so the `for (const pm of expired)` emits no events at all |
| `X.2` | `value_minor` stores cents, a percentage **and** trial-extension days depending on `kind` | One column with three meanings is the pattern both adversarial panels in this repo have already caught. And `percentage: number` is a **float multiplying money**, against D5 |
| `X.2` | `max_uses_per_party` is declared and **nobody checks it**: the trigger only looks at the global | Dead configuration, which is defect `C5` again. A "one per customer" that limits nothing |
| `X.2` | `billing_document_promotions` has no unique on `(document_id, promotion_code_id)` | The same promotion enters a document twice, discounts twice and increments the counter twice |
| `X.3` | `action_payload jsonb` stores the provider's `clientSecret` **in clear** | It is the credential that **authorizes confirming the charge**, sitting unencrypted in the money database, against invariant 5. And this repo has an encryption satellite for exactly this |
| `X.3` | `billing_payment_confirmations.payload` stores "the data sent to the provider" append-only | Card authentication data, forever, against invariant 37 and the PCI scope we have for free. It ships redacted and allowlisted, not raw |
| `X.5` | `billing_details jsonb` commented "no sensitive PII" with the type `{ name, email, address }` right below it | Name, email and address **are** PII. The comment and the type contradict each other in the same block, and that ends as a GDPR finding |

**Five internal contradictions**, which are the most expensive kind because each shows green from one side:

- `X.1`: `chk_cancelled_implies_grace` requires every cancellation to have a grace window, and `cancelNow`
  cancels **without** one. The constraint forbids the operation the same document defines.
- `X.1`: `B42` says `grace_ends_at` is immutable once set, and the `commitment.resume` recipe clears it.
- `X.1`: `anchor_date NOT NULL DEFAULT CURRENT_DATE` over a table with rows gives **every historical commitment
  the deployment date** as its billing anchor, and `B43` freezes it there. An existing row's anchor derives
  from its current cycle; the `DEFAULT` is only for new ones.
- `X.5`: the spec "only one default per party" expects inserting a second `is_default = true` to **demote** the
  first, and what the unique index does is **reject** the insert. The spec asserts behaviour the schema does
  not give: `setDefault` does both writes in one transaction.
- `X.4`: `B56` claims preview and issue agree on identical inputs. **Not true** if a period boundary is crossed
  between them, a rate changes, a promotion runs out or a tax rule changes. Asserting it forces one of two bad
  things: a flaky spec, or an implementation that freezes stale prices. The honest — and commercially correct —
  answer is that **a preview is a quote with a validity**: it carries its timestamp and expiry, and if something
  changed at issue time, **it says so**. Its adversarial spec is not "they match", it is "change the price
  between the two calls and the issue flags it instead of hiding it".

**Five judgement corrections.**

- **Stackable promotion order cannot be the UUID.** "Lexicographic id order" is deterministic and
  **arbitrary**: the discount a customer receives ends up depending on a random identifier, and whoever creates
  the code influences the result. That is price-manipulation surface, which is the whole of round `R1`. The
  order is a **declared** integer on the promotion.
- **A generic trial does not grant "everything".** The example's `isEntitled` returns `true` for any feature
  while the trial lasts: a trial user with enterprise-plan features. It grants **a declared plan**, and the
  grant is audited, because freemium converting to revenue is exactly where support needs to know who gave what
  away and when.
- **Local expired-card rejection does not replace the provider.** Networks have automatic card updating, so a
  method that looks locally expired may charge perfectly well. Over-rejecting is not prudence, it is **a revenue
  regression** — the same defect shape this repo's adversarial panel already caught once with a 402. Only the
  unambiguously expired is rejected and the provider's answer wins.
- **`requires_action` cannot be both a boolean and a state.** `X.3` adds a `requires_action` column *and* a
  `'requires_action'` state: two representations of one fact that can disagree. The state stays.
- **A deadline expiry is not a terminal failure.** If the deadline passes and the provider confirms afterwards,
  the system holds local `failed` against remote success. Not a final state: a case for the transit account and
  for reconciliation, which is exactly what they exist for.

**Two successes worth naming**, because they are mechanism and not intention: `X.2`'s trigger that increments
the counter with `UPDATE … WHERE used_count < …` **is correct under concurrency** (PostgreSQL re-evaluates the
condition after releasing the row lock, so two simultaneous purchases do not both pass); and `X.4`'s
`readonly draft: true` is a type mark that makes it a compile error to pass a quote where something is
persisted — strengthened here to a branded type so it is not even structurally compatible.

And two minor notes: the `ts` fences use `--` for comments, which is SQL and not TypeScript, and this repo has
a gate that typechecks fences (`npm run test:docs-code`); and `X.9` promises "8 specs, 6 specs, 5 specs", which
is counting files, when the doctrine here is that **a spec that cannot say how much it looked at proves
nothing**. Count the anti-inert assertion, not the file.

## 7. The live code that contradicts the new doctrine head-on

`LEGAL_SUBSCRIPTION_TRANSITIONS`
([billing_service.ts:37-49](packages/billing/src/services/billing_service.ts#L37-L49)) is a correct total
`Record`, and it is also the alphabet `X.1`'s state machine must map onto. But its docblock says *"We never
refuse a provider-driven transition: the provider is the source of truth and a refusal would just leave us out
of sync. Illegal transitions log a warning"*. Once the ledger is the system of record, "never refuse, only
warn" becomes accepting a transition our own money declares impossible. The change is not free: refusing
**does** leave divergence with the provider, so the right answer is neither silent refusal nor silent
acceptance, but **turning the illegality into a reconciliation finding** that gets paged. The table stays, the
posture changes, and the docblock is rewritten in the same commit — because a docblock contradicting its code
is the defect this repo's adversarial panel has already caught twice.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Escrow release under a deferred settlement method | **closed** until finality | releasing on "payment ok" gives money away (row 5) |
| Preview assigning a number or persisting | **closed** | the `dryRun` mark makes the allocator and persistence fail |
| Local expired-card rejection | **open** — only the unambiguously expired | over-rejecting is a revenue regression disguised as prudence |
| Illegal provider-driven transition | **recorded as a reconciliation finding** | neither silently refused nor silently accepted |
| A jurisdiction requiring a verified tax ID | **closed** | the resolver refuses rather than assuming |

## What this does not buy you

Parity with Cashier on this list does not make the package equivalent to Cashier — it makes it **cost more**,
deliberately. Everything here is work Cashier never does because Stripe does it. The bundle's bet is that
owning the document is worth that cost; this section is where the cost is written down honestly rather than
hidden.

## Blast radius

Concentrated in waves 4 and 5. Proration (§3.1) is the single highest-leverage item: it is the commonest SaaS
event, and three items of `05` — frozen timezone, rounding residue, credit carry-forward — never pay off
without it.

## Honesty bound

The correction to `B56` is the shape of honesty this whole section argues for: preview and issue **cannot** be
guaranteed identical, and any design claiming otherwise is either flaky or freezing stale prices. What is
guaranteed is that a divergence is **stated**, not that it cannot happen.
