# 05 The twenty gaps: balancing against the bank, not against yourself

> **Source:** P1 §5b L394–563, with the chaos-tier correction from P2 §16 (`N10`)

These are not style improvements. They are the things without which **the ledger balances against itself and
does not balance against the bank** — the most expensive and hardest-to-diagnose failure a money system has,
because everything looks fine until someone reconciles against a real statement six months later.

None of the input documents contained any of them.

<!-- count:integrity-gaps start -->

### A. Money in flight needs an account

Between "the provider says the charge succeeded" and "the bank credits it" there are days. Between "the ledger
records a payout" and "the vendor sees it" there are more. Unmodelled, that money **is in no account or in
two**, and every reconciliation against the provider shows permanent drift nobody can classify as real. It
needs a **transit account per provider** (`clearing`), and the rule: money enters transit when the provider
confirms and leaves when the statement settles it. Reconciliation stops comparing two numbers and starts
comparing three, which is what makes it decidable.

### B. Provider fees are money, and are not in the model

Stripe charges 100 and transfers 97.10. If the ledger records 100 of revenue it will **never** match the
statement, and the difference accumulates silently. Provider fees are their own expense account, recorded when
the provider reports them — not estimated — and the gross-to-net difference becomes explicable instead of
mysterious. No input document mentions them.

### C. The rounding residue has to go somewhere, and that somewhere must be declared

Splitting 100 three ways gives 33.33 three times with a cent left over. Every marketplace hits this in its
first month. The rule cannot be "whatever comes out": it is **largest-remainder allocation with a
deterministic, declared tiebreak** (for example, to the largest contributor, and on a tie by stable party
order), and the hard invariant is that **the parts sum exactly to the total**, checked in the split's own
constructor rather than in a test. Without it, one cent per transaction per vendor becomes a five-figure
accounting discrepancy in a year.

### D. Refunds and reversals are not an operation, they are a graph

`reverseTransaction` reverses the **whole** transaction and forbids a second. Reality has **partial and
multiple refunds** (sum bounded by the original, checked in the database) and **reversal of a reversal**: a
chargeback is lost and then won, and the money comes back. A boolean "already reversed" cannot express that.
It is a chain with its own invariant: the sum of everything refunded and reversed never exceeds what was
charged, and every link cites the previous one.

### E. The billing period has a timezone, and it cannot change afterwards

Usage at 23:30 UTC on the 31st belongs to a different month depending on whether the account sits in
Casablanca or Madrid. The zone is **per-account data**, and once a period has been billed it **freezes**:
changing it afterwards relabels already-billed facts and unbalances an issued document. It ships as a field
immutable after the first sealing, with its guard.

### F. A refund uses the original amount and currency, never the current ones

If the rate went up, if the account's currency changed, if the catalogue was edited: the refund looks at **the
original transaction**. It sounds obvious, and it is exactly what breaks when someone "reuses" the pricing
engine to compute the amount to give back.

### G. Credit balance carries forward

A credit note larger than the next invoice leaves a remainder. Unmodelled, it is either lost (robbing the
customer) or applied twice (robbing the platform). It is a balance in an account, not an adjustment on a
document.

### H. Idempotency keys cannot be deleted early

The table grows and someone will write a `cleanup`. Deleting a key **reopens the double-charge window** if the
provider can still retry. The minimum retention is the longest retry window of the configured providers, and a
guard stops the purger deleting anything younger. The satellite already holds the precedent:
`webhook.idempotencyTtlDays` is 90 *because* that is Stripe's window.

### I. The money nobody claims

A vendor with a balance below the payout minimum who stops trading accumulates a balance that is never paid
out and is not the platform's either. It is a real liability and in several jurisdictions it has legal
treatment. The library does not solve it, but it **has to be visible**: a doctor check reporting the age of the
oldest immobile balance, and a hook so the host applies its own policy.

### J. The hash chain does not admit new columns unless it was foreseen

Adding a column to a chained table breaks verification of everything before it, unless the canonical field set
is **versioned from day one**. The AI satellite already paid that toll with its canonical-fields v2 cutover.
This ledger is born with `fields_version` and with the `Record<version, canonical>` that makes a version
without a canonicalisation function a compile error. Adding it later is a data migration over money, which is
the migration nobody wants to run.

### K. The sealed checkpoint only helps if it is close

The balance fold is O(1) **relative to the last checkpoint**, not relative to the ledger. If nothing forces
sealing, the system degrades to O(n) with no alarm firing, and on the day it matters reconciliation takes
hours. It ships with a **declared maximum distance** between checkpoints, a metric of the real distance, and a
doctor check.

### L. `businessModel` is a one-way door

A host that starts on `saas` and moves to `marketplace` two years later has rows written under a narrower set
of engines. The change cannot be editing a string in config: it needs a declared migration and a guard that
refuses boot if there is data incompatible with the declared model. The silent alternative is a system that
works and bills wrongly.

### M. Never read money from a replica

The repo has `ReadReplicaService` with explicit routing. A reconciliation run against a lagging replica
**reports drift that does not exist** and will page someone at three in the morning for nothing; and an
available balance shown from a replica is a promise the system will not keep. Every money read goes to
primary, and a scan holds it. This is precisely the kind of optimisation someone adds in year three with the
best of intentions.

### N. Legal retention versus the right to erasure

A financial record is retained by legal obligation — typically seven to ten years — and a GDPR erasure request
cannot delete it. This repo has an encryption satellite with key destruction, so the collision is real and the
mechanism already exists. The posture, written rather than implied: money records are retained under the legal
obligation basis, are **pseudonymised** rather than deleted, and the identity is destroyed through the path
that already exists while the amount and its trace survive. Unsaid, someone eventually deletes rows from a
chained ledger, which is irreversible.

### O. PCI scope is a property you have to not lose

Today the package touches no card data: it uses hosted checkout and stores provider identifiers. That is what
keeps it out of PCI-DSS scope, and it is an enormous asset that is written down nowhere. Adding
`authorize`/`capture` **must not** change it: it always operates on provider tokens. It ships as an invariant
with its scan (no PAN, CVV or magnetic-track identifier in source or schema), and as a line on the security
page, because it is the first thing an enterprise customer asks.

### P. Compliance capabilities already have somewhere to live

The AI satellite has the capability manifest with validity dates and host profiles. Building a second
compliance system for money would be the copy the doctrine forbids. Conto **registers its capabilities in that
manifest** (ledger audit chain, financial retention, payment-data residency, absence of PCI scope), and if the
manifest is too tied to AI, the answer is to generalise it into core, not to duplicate it. That also makes
`tenant:compliance:report` cover money with no extra work.

### Q. Metrics: what matters is not throughput

A billing dashboard showing requests per second says nothing. The two numbers an operator needs at three in
the morning are **total unreconciled value** and **the age of the oldest unreconciled transaction**. The second
is what detects a process that stopped running, which is the most common failure and the most silent. Both as
gauges, computed off the scrape path and cached, following the pattern the AI satellite already uses for its
replication lag.

### R. An outbound kill switch

A kill switch that **stops outbound money without stopping inbound**: payouts and captures halt, charges and
entries continue. It is what lets an incident be contained without ceasing to bill, and it is the difference
between a bad hour and a lost day. With its guard, its runbook entry and its spec.

### S. Two traps in this repo to avoid by design

- **The AI chaos tier DROPs `backoffice.ai_audit_logs`**, after which every AI e2e answers 503 until someone
  reseeds. A conto chaos tier doing the same to the money tables would break every conto e2e identically.
  **And the trap is not the shared database** — CI gives chaos the same `multitenancy_test` as integration.
  The trap is **not giving the borrowed table back**. The proven pattern is to note whether the table existed
  beforehand and restore **its existence**, not its rows — the append-only triggers forbid `DELETE` and
  `TRUNCATE`, so a clean chain per run costs a `DROP` — with a **meta-spec pinning the restoration contract**.
- **The integration suite runs against `./build`**, so editing source and re-running without rebuilding tests
  stale code in silence. In a ledger that means "green against the previous version of the money arithmetic",
  which is the worst possible kind of green.

### T. Property-based testing, which is what a ledger is begging for

A ledger is the textbook case for property-based testing and none of the input documents mentions it. Random
sequences of valid movements are generated and the properties asserted to **never** break: the sum of all
accounts in a closed system is zero; no voluntary balance goes negative; the chain verifies; the fold from
zero and the fold from the last checkpoint agree; and replaying the same sequence with the same keys moves no
balance. With a fixed, reported seed, so a failure reproduces.

Complemented by a **golden ledger**: a recorded sequence of realistically-shaped events whose final balances
are pinned, which is what catches a semantic regression the properties cannot distinguish. And by the rule
that **triggers are tested with raw SQL, bypassing the ORM**: proving the database refuses what the
application would never send is precisely the point of having them.

<!-- count:integrity-gaps end -->

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Money read routed to a replica | **refused** (M) | a lagging replica reports drift that does not exist |
| Purging an idempotency key inside the retry window | **refused** (H) | deleting it reopens the double-charge window |
| Boot with data incompatible with the declared `businessModel` | **closed** (L) | the silent alternative is a system that bills wrongly |
| Outbound money during an incident | **stoppable** (R) | payouts and captures halt; charges and entries continue |
| Unclaimed balance (I) | **visible, not decided** | a doctor check plus a host hook; the library takes no position |

## What this does not buy you

Neither the transit account (A) nor provider fees (B) make reconciliation *automatic*. They make it
**decidable**: three numbers instead of two, and an explicable gross-to-net difference instead of a mysterious
one. Someone still has to look.

(I) is surfaced, never resolved — escheatment is jurisdiction-specific and the library has no standing to
apply a policy. (N) states a posture; it is not legal advice, and the operator's counsel has the final word.

## Blast radius

These twenty cut across every wave rather than living in one, which is exactly why they were easy to miss.
(J) and (E) are the two that cannot be retrofitted: `fields_version` added after the first chained row is a
data migration over money, and a timezone made immutable after periods have been billed cannot recover the
periods already mislabelled. Both must be right in wave 1b.

## Honesty bound

(O) is a property to preserve, not one to acquire: the package is out of PCI scope today, and the invariant
and its scan exist to stop a future wave losing it. They do not audit the host's own scope.

(T) proves properties over the sequences it generates. A shape the generator never produces is not covered,
and the in-house shrinker is greedy and does not guarantee a minimal counterexample — which is why a failing
seed is promoted to a pinned golden fixture rather than left as a reproduction recipe (`10-testing.md`).
