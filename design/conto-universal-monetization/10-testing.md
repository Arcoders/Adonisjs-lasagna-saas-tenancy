# 10 Testing: the happy path, and the catastrophes

> **Source:** P1 §9 L1294–1419 · P2 §23 `X1`–`X4` L650–788 · P2 §15 `M3` L1248–1277

Five tiers, and each wave declares which it owes. **A green run on a machine with no infrastructure proves
nothing**, which is the rule the whole of this document is arranged around.

---

## 1. The five tiers

**Properties** — the tier a ledger begs for and that no input document contemplated. Random sequences of valid
movements, with a fixed and reported seed, asserting what can **never** break: the sum of all accounts in a
closed system is zero; no voluntary balance is left negative; the chain verifies; the fold from zero and the
fold from the last checkpoint agree; and replaying the same sequence with the same keys moves no balance. Plus
a **golden ledger**: a recorded sequence with realistic shape and pinned final balances, which is what catches
the semantic regression properties cannot distinguish.

**Unit** (source-direct, no build). Pure auditors for each invariant against synthetic good and bad sources;
totality of every `Record`; entitlement total order with **three** elements (with two a broken comparator is
invisible); a rounding golden with hundreds of cells (amount × scale × mode); each rate model at its edges
(exactly at the allowance, one below, one above); reconstructed margin; `signedDelta` over the cartesian
product of types × directions; a country with no rate **refusing**; determinism of idempotency keys; and the
one-off payment state machine with its per-transition effect, `requires_action` included and **with no ledger
entry**. Plus three that come from Cashier parity: the **proration edge golden** (first day, last, a 28-day
month, two changes in one cycle, upgrade and downgrade), **preview and issue agreement** on identical inputs,
and **the same byte served** after changing the render template.

**Integration** (against **real Postgres**, running over `./build` — which matters: editing source and
re-running without rebuilding silently tests the previous version of the money arithmetic). Double entry under
the deferred trigger; the four immutability triggers **tested with raw SQL, bypassing the ORM**, because
proving the database refuses what the application would never send is precisely why they exist, each with an
**injected mutation**; sealed checkpoint against a full refold; the additive migrations in their three steps,
including the `down()` refusal; three-way reconciliation against the transit account; late and out-of-order
usage; and RLS enabled, checking a query with no GUC sees no other party's rows.

**Chaos** (`@integration/fault_injection`, a new tier with a spec-count floor) — §2 and §3.

**E2E against a real API and real Postgres.** Today all of conto's e2e evidence is **one checkout** inside
`satellites_coexistence.spec.ts:63-78`; there is no `billing` folder under
`examples/api/tests/@integration/e2e/` though there are ones for `ai` and `crypto`. This creates it, with two
rails: **deterministic and free**, on every CI run, with the full HTTP stack and `MockContoDriver` with
configurable capabilities, covering signed webhook, dunning, metering, consolidated invoice, escrow, payout
and capability-absent refusals; and **against the real Stripe API**, following the repo's existing convention
where `*_real_smoke.spec.ts` self-skip without a key and are **blocking** for Stripe. That rail covers what a
mock cannot: a test clock for a full cycle, authorize and capture of a deposit, a refund, a connected account,
and a card that **demands 3DS**, which is the only honest way to test `requires_action`. With **catalogue
seeding**: today these smokes depend on someone having created the prices by hand in the Stripe dashboard.

**Load**, only for what breaks under concurrency and failure at once: numbering under concurrent issuance,
payout against balance under burst, and balance folding over a large ledger.

---

## 2. `X1` · Conto has no chaos tier, and adding one is three edits a guard demands together

There is no `bin/test.fault.ts`, it is not in the root `test:fault` chain, and it is not in `ci.yml`'s
`[chaos]` step (today only core, crypto and AI). `check-chaos-tiers-in-ci.mjs` compares the two lists in both
directions and **fails if you do two of the three**. It was born precisely because the AI tier was in the root
chain and not in the workflow, *"so for the whole of its life it ran only on a maintainer's machine"*.

And the real trap is not the database: CI gives chaos the **same** `multitenancy_test` as integration. The
trap is **not giving the borrowed table back**. The proven pattern is to record whether the table existed
beforehand and restore **its existence**, not its rows — the append-only triggers forbid `DELETE` and
`TRUNCATE`, so a clean chain per run costs a `DROP` — with a **meta-spec pinning the restoration contract**.
Conto inherits both. And every spec self-skips without infrastructure, with `REQUIRE_FAULT_INFRA=1` in CI so
**a tier that skipped does not read as green**.

## 3. `X2` · The catalogue of catastrophes

Thirty-seven injected failures, grouped by what breaks. The ones marked **[new]** come from the closure pass;
the rest are the plan's twelve plus the corrected model's six plus the third pass's six, kept as written
because they are more concrete than any reformulation.

<!-- count:catastrophes start -->

**A. The database**

| Injected failure | Green condition |
|---|---|
| Crash between the entry and the `COMMIT` | the transaction does not exist and the provider did charge → **reconciliation finding**, never invented money |
| `deadlock_detected` (40P01) between two crossed transfers | one retries with backoff; neither writes half |
| `serialization_failure` (40001) | bounded retry, with its code and its metric |
| **[new]** a real-race `23505` on idempotency | caught via `isPgError` and resolved by reading the winning row — **never** surfaced as a raw Postgres error (defect T10) |
| `statement_timeout` inside the numbering allocator | the number is not consumed and the sequence leaves no gap |
| **[new]** a misrouted connection (another tenant's `search_path`) | Postgres refuses the write, the read matches nothing. Exact precedent: `embedding_connection_misroute.spec.ts` |
| An unreachable ledger table | **typed 503** and **zero provider calls**, never an opaque 500 |
| **[new]** RLS active with the GUC unset | zero rows and a named refusal, not a cross-tenant read |

**B. Redis and the queue**

| Injected failure | Green condition |
|---|---|
| Redis falls during `reserve` | fail-closed: the charge does not happen |
| **[new]** Redis falls during `settle` | fail-open, and the usage rail **loses nothing** because it reads the cumulative watermark (N4) |
| The queue is absent | `queue_unavailable` and the webhook is not lost (the database idempotency ledger already exists) |
| **[new]** the advisory lock is lost with the connection mid-command | the second operator does not enter concurrently; the command resumes without duplicating |

**C. The provider**

| Injected failure | Green condition |
|---|---|
| The same webhook redelivered × N | exactly one effect — and **the same id delivered by two different providers is two effects**, because the key is `(provider, event_id)` (invariant 79, finding D9) |
| **[new]** the same fact by two routes (platform and connected account) | exactly one effect, now that identity carries a role (B5) |
| Confirms **after** the local deadline | not a terminal failure: transit account plus reconciliation |
| `requires_action` on an authorization | **zero entries**; the renter does not see a deposit their bank never blocked |
| Chargeback **after** the payout | the external negative is recorded and flagged; it is not refused (C3) |
| **[new]** reported fee differs from the estimate | only the reported one is recorded; the estimate never writes |
| Timeout after having charged, then a retry | the derived key does not charge twice |
| Signature outside the window from clock skew | named refusal — as is **a body signed by one provider posted to another provider's path**, which the path never excuses (invariant 82) |

**D. Concurrency**

| Injected failure | Green condition |
|---|---|
| Two `confirmPayment` on the same transaction in `requires_action` | one wins, the other is an idempotent no-op |
| Two concurrent payouts against the same available balance | only one passes: the check is **inside** the debit transaction |
| Two purchases from one vendor, releasing one | it releases **its** purchase, not the whole escrow |
| A single-use promotion with two simultaneous purchases | one is sold; the counter decrements inside the transaction |
| N concurrent invoices | N consecutive numbers, no gaps and no duplicates |
| The card-expiry job while a charge uses that card | the charge does not break; the local rejection does not replace the provider |
| Default method changed during a renewal | two writes in one transaction; never two defaults |
| A grace window expiring exactly during a `resume` | a deterministic and declared outcome |
| **[new]** `tenant:purge-expired` with a payout in flight | the ledger survives (it lives in `backoffice`) and an identity with live money is not deleted |

**E. Corruption and tampering**

| Injected failure | Green condition |
|---|---|
| Disable and re-enable the triggers, then edit a row | the chain breaks and `verify()` catches it |
| `TRUNCATE` over the ledger | the fourth trigger, the statement-level one, refuses it |
| **[new]** a materialised balance edited by hand | as the application role, Postgres refuses with `42501` (invariant 77); done as the owner, the digest-sealed checkpoint does not reconcile and `ledger_drift` fires as a **tampering alarm**, not an operational error |
| **[new]** a column added to the chained table | `fields_version` absorbs it and old rows keep verifying |

**F. The process**

| Injected failure | Green condition |
|---|---|
| Crash between the ledger and the provider | three-way reconciliation decides it; nothing is guessed |
| Crash midway through a money command | resumable: what is done is sealed and what is pending stays pending |
| **[new]** a rolling deploy with two canonicaliser versions live at once | every row verifies under **its** `fields_version` |
| **[new]** `settle` swallowed by the caller's `catch {}` | the reconciliation sweep closes the hole and the age metric exposes it (N5) |

<!-- count:catastrophes end -->

**House rule for this tier:** every spec injects the failure at a **real seam** — not into a mock — and asserts
with a **counter** that the injected failure is the one that happened, not an incidental one. And **triggers
are tested with raw SQL, bypassing the ORM**.

The migration-channel family adds its own to this tier (`11-migrations.md` §4).

## 4. `X3` · Zero isolation and zero performance specs

Verified by directory: `tests/@guarantees/isolation/{unit,integration}` and
`tests/@guarantees/performance/{unit,integration}` are **empty**; conto has 55 specs against AI's 259, with 6
of 14 directories populated. **The first isolation specs are an entry gate for wave 1, not an improvement**,
and the performance tier covers the three things that break under concurrency and failure at once: numbering
under concurrent issuance, payout against balance under burst, and balance folding over a large ledger.

## 5. `X4` · The happy path, and the two gates that stop a green being faked

The happy path is neither optional nor the easy part: it is what a customer does every day. Per wave, with its
golden: the full subscription cycle with a test clock; the consolidated invoice with subscription, overage,
commission and one-off lines in **one** currency; proration at its edges; rounding across hundreds of cells;
each rate model at the allowance, one below and one above; `signedDelta` over the cartesian product; and the
split that sums exactly to the total.

And the two gates that stop that green being bought:

- **Every trigger with an injected mutation.** A trigger no test has fired is a trigger we do not know exists.
- **Every scan with its control fixture** that it *must* catch, so a guard with a broken regex does not go
  green over a file nobody read. That is exactly the failure the corpus predicted for its own
  `grep -riE "pan|cvv"`, which matches `panel` and `company`.

With the **merged coverage floor of 86/88/80** above everything: not a target, it is what CI already enforces,
and it is the real constraint on how much untested code fits in a wave.

**And the rule that stops that floor being bought, because a floor counts lines and cannot tell what colour
they are:** a `catch` in a money module **is exercised with the real failure, never with a double that
throws**. Error-path coverage for `src/money/`, `src/ledger/`, `src/documents/` and `src/marketplace/` comes
from the **integration and chaos** tiers, not from unit tests with mocks. It is viable precisely because the
floor is over **merged** coverage: a real-race `23505` with two concurrent transactions, a `40P01` with two
crossed transfers and a `statement_timeout` set with `SET statement_timeout` count the same as a unit test —
and they are the first three of catalogue A.

Put plainly, and written into the corpus so nobody confuses it: **86/88/80 is a floor, not the gate.** The
gates are invariant 67 (every code produced by a test), the emission matrix (every guard emitted by a test)
and the injected mutation per trigger. A package can sit at 90 % with every money `throw` intact; those three
do not allow it.

## 6. `M3` · The property tier, built in-house

It lives in `packages/satellite-test-kit/src/property/` so core, crypto and AI can use it too, and because
`satellite-test-kit` is dev-only — it already declares `fast-glob` as its own dependency — so it does not
touch the satellites' zero-`dependencies` posture. No `fast-check`: the user rejected an external library.

- **`rng.ts`** — PCG32, seeded from `PROPERTY_SEED` or a fixed default. The seed **is printed on every run and
  on every failure**: that is what makes a red reproducible.
- **`arbitrary.ts`** — `Arbitrary<T>` with `generate(rng)` and `shrink(value)`. Small closed combinators:
  `integer`, `bigintInRange`, `oneOf`, `record`, `array`, `frequency`.
- **`check.ts`** — `forAll(arb, predicate, { runs, seed })`. On failure it **shrinks by delta debugging**:
  removing movements and halving amounts are the two contractions a ledger almost always admits.
  **Honest limit: the shrinker is greedy and does not guarantee a minimum.**
- **`--promote`, which is the piece that defuses the shrinker's risk.** A failure reproduces with
  `PROPERTY_SEED=<seed>` and is **promoted to a golden fixture in one command**: the failing sequence is
  written as a recorded case. A red stops being a debugging session and becomes a pinned regression, and the
  quality of the shrinking stops being critical.
- **Anti-inert floor:** `forAll` returns how many cases it ran and the specs assert it.

**Build order, and it is not a detail:** the **golden ledger** first — a recorded sequence with realistic shape
and pinned balances — then the properties. The golden is the diagnostic; `forAll` is the smoke detector. The
other way round, the first red arrives before anything exists to compare it against.

## 7. The hostile suite, one per extension surface

The seven surfaces execute code that is not ours, so the happy path says nothing. One shared suite,
parameterised by surface, injects the extension that **throws**, the one that **hangs** past the deadline, the
one that returns **a shape that is not the shape**, the one that returns a **negative amount** or one in
another currency, the one that **mutates its input**, the one that **returns something different the second
time with the same input**, and the one declaring a `contractVersion` **from the future**. Every case must
produce a **named** refusal with its guard emitted: no raw exception, no hang, no silence. That is what
`executeExtension` with its deadline and `AbortSignal` buys, and it is the only thing that demonstrates it.

Drivers, in parallel, pass an **executable conformance suite** like the one the AI satellite already has for
its providers: capability honesty, signature-verification order, idempotency behaviour, and totality of the
error mapping. A third-party driver runs it and knows whether it fits, instead of discovering in production.
Its twin for hosts is `U3` in `04-extension-and-adoption.md`.

## 8. Ace commands: the matrix of circumstances

The satellite already ships nine (`tenant:conto:sync`, `:doctor`, `:replay`, `:sweep`, `:backfill`,
`:cleanup`, `:dlq:list`, `:pricing:validate`, `:test-webhook`) and this bundle adds its own. **Where they are
tested is not negotiable and is a classic error of this repo:** a command's execution coverage lives in
`examples/api/tests/@integration/e2e/`, **not** in the package's unit specs, because a command's module graph
imports a logger that does `await app.booted(...)` and blows up outside an Ignitor. A unit spec for a command
can only assert metadata.

Every command, new or existing, answers **nine circumstances** in writing, and each answer is a spec, not a
sentence in the help text:

| Circumstance | What is demanded |
|---|---|
| The satellite is not configured, or has not booted | a message saying what is missing and a **non-zero exit code**; never a raw stack trace |
| The database is not migrated, or is down | fails naming the missing migration; never creates anything half-way |
| It runs twice at once (two operators, or an overlapping cron) | a named advisory lock: the second **waits or gives up saying who holds it**, never runs in parallel over money |
| It is interrupted midway | resumable from where it was, without duplicating; what is done is sealed and what is pending stays pending |
| There is no row to process | finishes green saying zero, and **the zero is an assertion in the spec**, because a command that did nothing and one that found nothing look too alike |
| There are ten million rows | processes in batches with visible progress and does not eat memory; the batch size is an option, not a constant |
| It is destructive | it has `--dry-run`, and the `--dry-run` is **verified by digest** of the database before and after (invariant 68). An untested `--dry-run` is a promise |
| It moves money | it goes through a named recipe, respects the **outbound kill switch**, and writes no entry outside the ledger |
| It finishes | the exit code is the one the table says: zero only if everything went well, and a partial failure **does not** exit zero |

That last row has history in this house: a run with everything green once exited with code 1, and the inverse
is worse, because CI takes it as good. The exit-code table is published in the runbook and a bidirectional spec
ties it to the commands.

---

## Fail postures

The tier postures, which are different from the runtime ones in `09-errors-and-types.md`:

| Tier | Posture | Why |
|---|---|---|
| Chaos without infrastructure | **self-skips**, and `REQUIRE_FAULT_INFRA=1` in CI makes the skip **fail** | a tier that skipped must not read as green |
| Chaos borrowing a shared table | **must restore its existence**, pinned by a meta-spec | not giving the table back is what breaks every other e2e |
| Real-Stripe smokes with no key | **self-skip**, and are **blocking** for Stripe | the convention already exists in the repo |
| `forAll` running zero cases | **red** | an anti-inert floor, like every other gate here |

## What this does not buy you

The chaos tier proves that the enumerated failures produce a typed degrade. It does **not** prove the absence
of every other fault path: a failure this catalogue did not enumerate is uncovered until a spec for it joins.

The property tier proves properties over the sequences its generator produces. A shape it never generates is
not covered.

And the conformance suites (driver and host) prove wiring is coherent, never that the business rules behind it
are the ones a jurisdiction or an auditor requires.

## Blast radius

`X1` is the one item here that touches three files a guard checks together — the tier binary, the root chain
and `ci.yml` — so doing two of the three is a hard red. That is the guard working, and it is why the three
edits ship in one commit.

## Honesty bound

**A green chaos run on a machine with no infrastructure proves nothing.** Every spec is `.skip`-gated on a
readiness probe, and the suite passes empty by design. CI must assert the tier actually executed, which is what
`REQUIRE_FAULT_INFRA=1` is for — without it, the most reassuring output in this whole document is also the
most meaningless one.

And the integration tier runs against `./build`. Editing source and re-running without rebuilding tests the
previous version of the money arithmetic, in silence. In a ledger that is the worst possible kind of green.
