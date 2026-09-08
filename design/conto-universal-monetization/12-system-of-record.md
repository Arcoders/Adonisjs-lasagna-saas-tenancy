# 12 The day the system of record is us

> **Source:** P2 §26 `SR1`–`SR6` L1185–1247

This is the bundle's furthest-reaching consequence. Today the provider is the system of record and the package
mirrors it; from wave 5 we issue the document, and **that transition is one-way** — it cannot go back to
mirroring without losing fiscal traceability. The plan named it as a point of no return and left it there. Six
things follow from it, and none of them was written.

*(In the source these six are numbered 13.1–13.6, colliding with §13's own 13.1–13.5. They are renumbered
`SR1`–`SR6` here; the collision is recorded as finding D3 in `CLOSURE-RECORD.md`.)*

---

## `SR1` · A money defect is not fixed forward

The class decides the **procedure**, not the perceived severity:

| Class | How it is recognised | How it is closed |
|---|---|---|
| **Accounting** | it touched a confirmed entry or a sealed document | compensating entries **plus** a correction document in its own sequence. Never an `UPDATE`, never a redeploy "that fixes it" |
| **State** | it touched money not yet sealed (an orphaned hold, a miscalculated quote) | correctable forward, with its reconciliation finding |
| **Presentation** | it touched no money (the vendor portal paginates wrongly) | an ordinary bug |

This goes in the runbook beside "the money is wrong", because without the table the decision is taken by
whoever is on call at three in the morning.

## `SR2` · Not all of the package has the same radius, and the list is data

A bug in the vendor portal's read model is UX; one in `applyRate` is accounting. The corpus already scopes
things **ad hoc** — the eslint block (`TS3`), the `catch` scan list (`E5`), the `as` prohibition (`TS4`), the
module-scoped clock and randomness scan (`N13`) — and four parallel lists diverge. They are single-sourced:
`MONEY_CRITICAL_MODULES` as **one** `as const` literal, with **six consumers**: the eslint block, the catch
scan, the `as` scan, the clock/randomness scan, the property-tier requirement, and the mandatory-review list.
A new money module that is not on the list is exactly what nobody would see today.

## `SR3` · Mass correction is a command, not a console

"Four thousand invoices are wrong" is not fixed from `psql`, and over a hash-chained ledger doing so is
irreversible. `tenant:conto:documents:correct` enters the nine-circumstance matrix like any other command:
named advisory lock, resumable midway, batches with progress and a configurable size, `--dry-run` **verified
by digest**, the zero as an assertion in its spec, and **going through a named recipe** with its derived key.
It is the instrument of the incident, and that is why it is built before it is needed.

## `SR4` · The point of no return belongs to the host, not to the wave

A host is a mirror until the day it issues its first own document. That calls for a **declared cutover rite**:
reconcile to zero drift against the three bands, seal a checkpoint, **record the cutover in the WORM ledger**
with its date and its digest, and from that instant the provider's documents are historical and ours are
authoritative. Without the rite, a host becomes a system of record **by accident**, which is the worst of the
possible ways because nobody knows since when.

The mechanism, not just the ceremony: **the number allocator refuses to issue** if there is no cutover
recorded in the WORM ledger. That is risk `R13`.

## `SR5` · `Experimental` and system of record are incompatible

`stability.md:157` marks the package `Experimental` at 0.1.0 and the plan says this bundle *"should graduate
it"*. With `SR4` that stops being a should: **graduation goes before any host's first cutover**, and that is an
ordering edge the plan did not have. A package cannot tell an operator "this is experimental" and "this is
your accounting system" on the same page.

## `SR6` · Consistent and traceable is **not** correct

The library can make the accounts **consistent and traceable**: that debit equals credit, that every amount
can be reconstructed from its origin, and that nothing has been silently edited. It **cannot** make them
**correct**: it does not know whether the tax rate the host declares is the one its jurisdiction demands, nor
whether its recognition policy is the one its auditor accepts. That is the operator's property, and it is the
first thing an enterprise customer will assume backwards.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Issuing a document with no cutover recorded in the WORM ledger | **closed** — the allocator refuses | `SR4`: otherwise a host becomes a system of record by accident |
| Correcting a confirmed entry or a sealed document | **impossible** — the immutability triggers refuse the `UPDATE` | `SR1`: the correction is compensating entries plus a correction document |
| A money module absent from `MONEY_CRITICAL_MODULES` | **open, and that is the defect** | `SR2`: it silently escapes six gates at once, which is why the list is single-sourced |
| Graduating out of `Experimental` after a host's first cutover | **forbidden by ordering** | `SR5` |

## What this does not buy you

None of this prevents a money defect. It decides **what happens next**, which is the part that turns a
contained incident into an irreversible one. `SR1` is a procedure, not a control: nothing stops an engineer
opening `psql` except that the triggers refuse the `UPDATE` and the runbook says not to.

And `SR3`'s command does not make a mass correction safe. It makes it **auditable and resumable**, which is
the most that can be offered when four thousand documents are already wrong.

## Blast radius

`SR4` and `SR5` are ordering edges against wave 5, not features: getting them wrong does not break a build, it
produces a host that is a system of record with no recorded start date, or a package labelled experimental
holding someone's books. Both are discovered late by construction, which is why they are written here rather
than left to be noticed.

`SR2` has the widest quiet radius: four ad-hoc lists that diverge means a money module silently outside the
eslint block, the catch scan, the `as` scan, the clock scan, the property tier and the review list — all six at
once, and none of them complaining.

## Honesty bound

`SR6` **is** this bundle's honesty bound, and it is repeated in `00-foundation.md` because it is the single
claim most likely to be read backwards. Everything else in this corpus — the triggers, the hash chain, the
property tier, the reconciliation — buys consistency and traceability. Correctness is not on offer, and any
document here that seems to promise it is wrong.
