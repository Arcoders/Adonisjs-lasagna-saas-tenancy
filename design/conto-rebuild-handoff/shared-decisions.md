# Shared decisions for the repair round

The seven documents of the rebuild were written in parallel and collided. This file settles
every mechanism that more than one document claimed. It is binding. If your review asks you to
specify something this file assigns to another document, you **cite that document and consume
its mechanism**; you do not specify a second one. Duplication is the defect the user named by
name, and it is the corpus's own live defect 6.

Where this file says CONSUME, your document may state what it needs from the mechanism and what
would break without it. It may not redefine the shape, the table, the SQLSTATE or the literal.

---

## 1. Ownership table

| Shared mechanism | Claimed by | OWNER | Everyone else |
|---|---|---|---|
| `billing_movement_kinds` table, and the single `Record<KnownMovementKind, MovementFacets>` behind it | 21, 22 | **21-outbound-containment** | CONSUME. There is ONE table and ONE Record. It carries every per-kind facet the bundle needs, at minimum `outbound: boolean` (21) and the overdraft class, voluntary vs external (22). 22 states the overdraft facet it needs and reads it; it does not create the table. |
| The refusal for a movement kind that is not classified | 21 (FK `23503` + a plpgsql raise), 22 (`P0001`) | **21-outbound-containment** | ONE refusal: the real foreign key from the transaction's kind column to `billing_movement_kinds`, raising `23503`. Delete the plpgsql duplicate and the `P0001` variant. A second refusal for one condition is two things that can disagree. |
| `PG_ERROR_CODES` gaining `23502` and `23503` | 18, 21 | **18-ledger-chain-and-verification** | CONSUME by citation. |
| The shape of `DbGuaranteeProof` (`kind` gaining `'foreign-key'`/`'not-null'`, `expect` admitting a non-SQLSTATE outcome, any new field such as `object`/`constraintName`) | 17, 18, 21, 23 | **23-the-invariant-ledger** | CONSUME. 23 owns the proof literal's SHAPE because it owns the binding apparatus. Every other document contributes ROWS in that shape and says which fields it needs; if a needed field does not exist, say so and let 23 add it. Note for 23: doc 21 and doc 17 reached opposite conclusions on whether `expect` may carry `'zero-rows'`. Decide it once, in 23, and state the losing argument. |
| Every `CHECK` on `billing_accounts`'s balance columns, including `held_balance >= 0` and the conditioning of `held <= balance` | 21, 22 | **22-allocation-arithmetic** | CONSUME. 22 owns the arithmetic bounds on the materialised columns because it owns the voluntary/external split those bounds must be conditioned on. 21 states the bound the hold lifecycle needs and cites it. |
| The intent / outbox row written before an outbound provider call | 20, 21 | **20-movement-identity-and-the-outbox** | CONSUME. 21 says what the kill switch and the ceiling need to read from the intent, and when. It does not re-design the row. |
| The single list of money-critical modules | `00-foundation` §5.7, invariant 36, and doc 17 authored a third | **NOBODY — the integrator patches `12-system-of-record.md`** | `SR2` already declares `MONEY_CRITICAL_MODULES` as one `as const` literal with six consumers. Every document that needs a module list REFERENCES that literal by name and states which consumer it is. No document writes a directory list of its own, and no document silently adds or drops a directory. If your scope needs a directory the literal does not have, say so in `patchesNeededInExistingDocs`. |
| The import-closure mechanism | 17 (`NEW-17-g`), 18 (`CHAIN_WRITERS`) | **invariant 63's existing `check-conto-import-closure.mjs`** | CONSUME. Invariant 63 already ships a `Record<PublicEntry, readonly string[]>` with a counter and a per-entry child-process spec. Add an ENTRY to that Record. Do not add a second closure scanner. |
| The trigger-state check (`tgenabled`, not merely `tgname`) | 17, 18 | **17-database-trust-model** | CONSUME. One predicate, one doctor row. |
| The RLS set-equality gate over a capability's tables | 17 (`NEW-17-e`), 21 (`conto.outbound_controls_under_rls`) | **17-database-trust-model** | CONSUME. |
| A `spec` field on `DoctorCheckSpec`, or a `doctor-check-coverage` anti-inert floor | 17, 18, 20, 21, 23 all add doctor rows; none adds the binding | **23-the-invariant-ledger** | CONSUME. Every document contributing a doctor row states the spec path it will carry. |
| String to `Money` parsing | `02-money-and-parties` has `parseDecimal`; 19 adds `parseExact` | **19-exactness-at-the-boundaries** | 19 must decide ONE codec. Either `parseExact` subsumes `parseDecimal` and 19 says so in `patchesNeededInExistingDocs` with the deprecation date D7 demands, or `parseDecimal` stays and `parseExact` does not exist. Two string-to-Money paths is the "two error paths that diverge" defect `E6` already refuses. |
| Reduction over currency-tagged amounts | invariant 17 pins `MoneyBag` as the only reducer; 19 adds `addSigned`/`compareSigned` | **19-exactness-at-the-boundaries** | Either these are inside `MoneyBag`'s monopoly and 19 says how, or invariant 17 changes and 19 says so explicitly. A second reducer that nobody noticed is exactly the shape of the defect. |
| Migration stub ordinals and their rows in `11-migrations.md` §6 | 17, 18, 20, 21, 22 all add stubs; 20's are unnumbered | **NOBODY — the integrator assigns every ordinal** | Name your stub with its snake_case basename and its capability and leave the ordinal as `NNNN_`. The integrator assigns global ordinals, updates the inventory block, and recomputes the capability graph's per-profile file counts. Do not invent an ordinal: `MIG5` makes a renamed basename re-create a live table. |
| New `ContoErrorCode` values | 18, 19, 20, 21, 22, 23 | each document mints its own NAMES | But every new code MUST arrive with all three `E1` rows (`HTTP_STATUS`, `RETRYABILITY`, `GUARD_BINDING`) stated in your structured return, because a code without them does not compile and invariant 67 then demands a test. Codes are append-only. |
| New ace commands | 17 (`tenant:conto:trust`), 18 (`tenant:conto:ledger:verify`) | each keeps its own | But a new command is NOT one line in an honesty bound. It carries: its `COMMAND_GATES` entry, its row in core's `commands_documented.spec.ts` inventory, its docs page, its `docs/.vitepress/config.ts` entry, its exit-code row, and its advisory lock if it moves money. State all of them or drop the command. |
| The location of new constants | 23 proposed `src/isthmus/constants.ts` | **`src/constants.ts`** | That is the house location (`packages/ai/src/constants.ts`). `src/isthmus/` holds guard registries. |

---

## 2. Rulings that override what a document already wrote

1. **Doc 22 has the role story backwards.** `17-database-trust-model` §1 settles the topology: under the
   default single-role host the application **is** the owner. Any document reasoning from "the app role
   cannot do X because it lacks the grant" is wrong unless it says "under `two-role`". Doc 22 re-derives
   this and inverts it; doc 21 reverses doc 17's `DbGuaranteeProof.expect` ruling without naming it.
   Doc 17's topology is the corpus's; every other document reasons from it.

2. **A guarantee that only holds under `two-role` must say so in the same sentence.** The bundle now has
   two deployment topologies. A fail posture that is true under one and false under the other, stated
   without the qualifier, is the most expensive kind of prose in this corpus.

3. **`billing_customers`, `billing_subscriptions`, `billing_processed_events` and `billing_usage_events`
   are created by the pre-existing stubs `0001`-`0006`, which belong to no conto capability channel.**
   Any gate that walks capability stub source cannot reach them. This is where `F7` and `F30` actually
   still live. Doc 17 owns deciding what covers them; every other document stops assuming they are covered.

4. **Nothing in this bundle may claim `INSERT ... ON CONFLICT` is impossible over a view.** It was verified
   on a live server that an auto-updatable view supports it and that adding an `INSTEAD OF` trigger is what
   breaks it. `03-ledger-and-data.md`'s claim is wrong and doc 17 owns correcting it.

---

## 3. Rules for this round

1. **Verify every PostgreSQL claim on a live server before you write it.** The review that found your
   defects did exactly that, and it is why its findings stand. A claim about `has_column_privilege`,
   `pg_has_role`, RLS `USING`/`WITH CHECK` asymmetry, `pg_trigger_depth()`, NULL comparison semantics,
   view updatability, `ON CONFLICT`, deferred-trigger visibility or `READ COMMITTED` behaviour that you
   have not run is not a claim, it is a guess. Say in your return which claims you executed.

2. **A review item may be wrong.** Your reviewer flagged one of its own findings as "not an error, for
   calibration". If you can refute an item with evidence, refute it in `rejectedReviewItems` with the
   evidence, and do not make the change. Cargo-culting a wrong instruction is worse than the defect.

3. **Fix in place. Do not rewrite the document.** Most of the design is sound; the panel said so. You are
   repairing named defects, closing collisions, and adding the house obligations that were missed. A
   wholesale rewrite loses the parts that were right and restarts the review clock.

4. **Do not touch any file but your own.** Six sibling documents are being repaired concurrently by six
   other agents against this same file.

5. **If a fix would introduce a new one-way door or a new public surface, say so** in the structured
   return, with the gates it trips. A new public entry trips three at once and is sized `L` for that reason.
