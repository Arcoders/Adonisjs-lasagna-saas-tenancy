# REMEDIATION — every audited finding, and the mechanism that closes it

> **Derived:** this file claims no range of the two source plans. It is the evidence artifact for the secure
> rebuild: 45 audited findings, each mapped to the document that closes it, the invariant it becomes, the
> mechanism and tier that hold it, and the test that would go red if it stopped holding.

**Why this file exists, stated before the table so it is not mistaken for bookkeeping.** The audit's verdict on
this corpus was that guarantees were *claimed* in prose and *held* by nothing, and that from the outside the
claim and the absence looked identical. A rebuild that answered that with seven more documents and no map would
have reproduced the defect at a larger scale: a reader would still have to take on trust that `F13` is closed,
and "closed" would still mean "somebody wrote about it". Every row below names the mechanism and the test, so
the claim is checkable by opening two files.

**How to read the verdict column.** It is the **audit's** verdict, from the adversarial refutation round, not
this pass's: 23 `confirmed`, 20 `partially-addressed`, 1 `refuted`. A `partially-addressed` finding overstated
something and the refuter said what; the rebuild answers the part that survived. `F27` is the refuted one and
its row says so rather than quietly dropping it, because a table of 44 rows in front of a 45-finding audit is
the kind of arithmetic this corpus keeps finding in itself.

**Invariant numbers are 86–140**, assigned in one central pass across documents `17` through `23`, append-only
under `D7`. A dash in that column means the finding is closed by a mechanism that is not itself an invariant: a
doctor row, a scan, a ruling, or a residual that is declared rather than closed.

| Finding | Audit verdict | Closed by | Invariant | Mechanism · tier | Test that would go red |
|---|---|---|---|---|---|
| `F1` | partially-addressed · high · critical-money-loss | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §4.2 | 121 | the `overdraft_floor` column, ratcheted by the single writer, with `billing_accounts_available_floor` refusing a voluntary debit below it — **engine** | `…/behavior_conto_overdraft_floor.spec.ts`, plus §8 catastrophe row 1: a chargeback that must be recorded on the same account a payout was refused on |
| `F2` | partially-addressed · high · critical-money-loss | [`19-exactness-at-the-boundaries.md`](./19-exactness-at-the-boundaries.md) §1.3 | 100, 105 | `exactComponent()` at the AI cost seam, converting a host `number` only after `Number.isInteger` and the safe-integer bound, then through `parseExact` — **compile + runtime** | `…/behavior_conto_price_book_catalogue.spec.ts` and the fractional-component request golden |
| `F3` | partially-addressed · high · integrity | [`18-ledger-chain-and-verification.md`](./18-ledger-chain-and-verification.md) §3, §5a | 97 | six named constraints on `billing_transactions` plus the re-derived leg digest — **engine** | `…/integrity_ledger_chain_engine_refusals.spec.ts`, five injected mutations |
| `F4` | confirmed · high · security | [`17-database-trust-model.md`](./17-database-trust-model.md) §1.2, §2.1 | 86, 88 | the `topology` config with `database_topology_unsafe` at boot, and `conto_accounts_guard()` holding against the owner — **boot + engine** | `…/isolation_conto_database_topology_doctor.spec.ts` and the depth-1 direct-`UPDATE` mutation |
| `F5` | confirmed · high · critical-money-loss | [`18-ledger-chain-and-verification.md`](./18-ledger-chain-and-verification.md) §7 | 99 | `conto.ledger_balance_refold` and `conto.ledger_chain_anchored`, with `ledger_drift` gaining a producer — **observational, and said to be** | `…/integrity_chain_verify_age_doctor.spec.ts` with the marker row deleted |
| `F6` | confirmed · critical · critical-money-loss | [`17-database-trust-model.md`](./17-database-trust-model.md) §3 | 94 | `CONTO_PLATFORM_SCOPE_ID`, the nil UUID, satisfying `SAFE_IDENT` and non-null — **engine + boot** | the two-identical-platform-inserts `23505` proof, and the boot collision spec |
| `F7` | partially-addressed · high · security | [`17-database-trust-model.md`](./17-database-trust-model.md) §4.1, §7 | 90 | the RLS table list as a derived artifact, plus `conto.orphan_billing_subscriptions` for the four tables stubs `0001`–`0006` create — **scan + observational** | `…/isolation_conto_orphan_subscription_tables_doctor.spec.ts` |
| `F8` | partially-addressed · high · security | [`17-database-trust-model.md`](./17-database-trust-model.md) §4.3, §4.5 | 92, 93 | `withContoScope` as the only connection acquirer, and `RLS_ISOLATION_PROOFS` asserting the **positive** direction with a seeded-count floor — **compile + engine** | the four proofs of §4.5, including `writtenPlatformLegVisibleToItsOwnScope`, which fails before the fix |
| `F9` | confirmed · critical · critical-money-loss | [`21-outbound-containment.md`](./21-outbound-containment.md) §2 | 116, 118 | `billing_outbound_controls` read by a deferred constraint trigger inside the debit transaction itself, with an audited, evidence-bearing resume — **engine** | the `billing_outbound_halted` mutation and the three injected bucket mutations |
| `F10` | confirmed · critical · critical-money-loss | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §4.6 | 123 | the conditional `UPDATE … RETURNING` counting both halves against `captured_minor`, behind `billing_transactions_returned_voluntary_bound` — **engine** | the two-concurrent-returns row-count proof and the family-D concurrency catastrophe |
| `F11` | confirmed · critical · critical-money-loss | [`20-movement-identity-and-the-outbox.md`](./20-movement-identity-and-the-outbox.md) §2.3 | 109 | `INTENT_RESOLUTION`, a total `Record<IntentState, IdempotentResolution>`, so no non-terminal state is returned as success — **compile** | the `23505`-race chaos spec, amended in `10-testing.md` to dispatch on state |
| `F12` | confirmed · critical · critical-money-loss | [`20-movement-identity-and-the-outbox.md`](./20-movement-identity-and-the-outbox.md) §1 | 107 | `OccurrenceRef` as a branded field the recipe cannot drop, with `composeMovementKey` the only builder — **compile + engine** | the two-occurrences-two-keys golden and the `assertOccurrenceRef` refusals |
| `F13` | confirmed · critical · critical-money-loss | [`20-movement-identity-and-the-outbox.md`](./20-movement-identity-and-the-outbox.md) §2 | 108, 110 | `billing_movement_intents` written and committed before the driver call, with the composite FK and the two dispatch statements — **engine** | the kill-the-connection-before-`COMMIT` chaos spec asserting `charge` invoked exactly once |
| `F14` | partially-addressed · low · integrity | [`23-the-invariant-ledger.md`](./23-the-invariant-ledger.md) §4 | 132, 134 | `WAVE_GATES.mustBeGreen` as the gate with `wave` on each proof row, so the markdown column is a rendering — **compile** | the `L2` bidirectional cross-check with an injected missing row |
| `F15` | confirmed · high · math-correctness | [`19-exactness-at-the-boundaries.md`](./19-exactness-at-the-boundaries.md) §1.2, §1.4 | 100, 101 | one codec, `parseExact`, plus the `conto_minor` domain and `CHECK (amount > 0)` — **engine** | the five refusal rows of §1.2 and the domain mutation |
| `F16` | partially-addressed · medium · math-correctness | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §1.3, §3.3 | 124, 131 | the `Distributable` brand with two constructors, plus `check-conto-invariant-131.mjs` and its declared blind spot — **compile + scan** | the property test: the platform leg is a function of `(gross, bps)` and independent of the weights |
| `F17` | partially-addressed · medium · math-correctness | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §1.1, §1.2 | 124 | commission-before-split, decided and stated normatively, with the two `CHECK`s bounding what the row can carry — **engine** | the `10000 / 50 / 51` and `10000 / 50 / 48` refusals, both executed |
| `F18` | confirmed · medium · math-correctness | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §2.1 | 127 | the residue rule declared normatively: largest remainder, then the larger exact share, then the smaller declared ordinal — **compile + property** | the split goldens, including the negative case that loses a cent |
| `F19` | partially-addressed · medium · critical-money-loss | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §3.1 | 128 | `CommissionRule` carrying its rounding mode, refused at boot for config and at request time for a resolver — **boot + runtime** | the bias test of §3.2, which is what stops a mode being declared and not implemented |
| `F20` | confirmed · high · math-correctness | [`19-exactness-at-the-boundaries.md`](./19-exactness-at-the-boundaries.md) §4 | 103 | the wire codec; the second leg is **declared open** in the honesty bound rather than claimed — **compile** | the no-`bigint`-on-a-published-payload scan over the five machine surfaces |
| `F21` | confirmed · high · math-correctness | [`19-exactness-at-the-boundaries.md`](./19-exactness-at-the-boundaries.md) §3 | 104, 105 | `minorFromRow` as the only hydration funnel, plus the four-column driver parser probe at boot — **boot + compile** | the `as_numeric` row, which reads green on a host whose every aggregate money read is lossy |
| `F22` | partially-addressed · medium · test-gap | [`23-the-invariant-ledger.md`](./23-the-invariant-ledger.md) §6 | 136 | the prose-numeral pass with its exemption table and the four rules that stop it being weakened — **scan** | the eight drift rows of §6, every one executed as a control fixture |
| `F23` | confirmed · high · integrity | [`18-ledger-chain-and-verification.md`](./18-ledger-chain-and-verification.md) §6(5) | 99 | `tenant:conto:ledger:verify` with all six registration surfaces named, and two resume points — **boot + observational** | the interrupted-midway e2e spec `16` §C demands of any `resumable: true` command |
| `F24` | confirmed · high · security | [`18-ledger-chain-and-verification.md`](./18-ledger-chain-and-verification.md) §5a | 97 | the leg digest re-derived at verify time, with `leg_index` persisted and uniquely constrained — **engine** | the balanced-appended-pair mutation, which a stored digest cannot see |
| `F25` | confirmed · high · security | [`17-database-trust-model.md`](./17-database-trust-model.md) §2.3 | 89 | the `ON DELETE RESTRICT` FK from entries, and the `0013` statement-level `BEFORE TRUNCATE` trigger — **engine** | three proof rows, not one: `DELETE` with entries, `TRUNCATE` alone, `TRUNCATE … CASCADE` |
| `F26` | partially-addressed · medium · integrity | [`17-database-trust-model.md`](./17-database-trust-model.md) §2.4, §7 | 96 | the two pinned probe queries, plus the five doctor rows each carrying a `spec` path — **boot + observational** | `…/isolation_conto_money_table_triggers_doctor.spec.ts`, with a disabled and a replica-enabled trigger |
| `F27` | refuted · none · security | [`23-the-invariant-ledger.md`](./23-the-invariant-ledger.md) §4 | — | **refuted.** What the refutation teaches is recorded instead: the finding read a rendering as the gate | none owed; §4 states why |
| `F28` | partially-addressed · medium · critical-money-loss | [`20-movement-identity-and-the-outbox.md`](./20-movement-identity-and-the-outbox.md) §3 | 111 | the banned-source list as data with one control fixture each, and a registration probe that counts the touch — **scan + boot** | the three banned-source fixtures, each of which must be flagged |
| `F29` | partially-addressed · medium · security | [`17-database-trust-model.md`](./17-database-trust-model.md) §4.3 | 92 | the closed set: `qualifyBackofficeTable` and every money model imported by `src/ledger/scope.ts` and nothing else — **scan** | the closed-set import scan, with the proximity-match counterexamples as fixtures |
| `F30` | confirmed · high · security | [`17-database-trust-model.md`](./17-database-trust-model.md) §7 | — | the shared-decisions ruling-3 gap named and given a doctor row rather than an assumed cover — **observational** | the same orphan-tables spec as `F7` |
| `F31` | partially-addressed · medium · integrity | [`17-database-trust-model.md`](./17-database-trust-model.md) §4.5 | — | `RLS_ISOLATION_PROOFS`, ruled by `23` to stand as a second literal with three obligations attached — **engine + scan** | the total `Record`, the existence-checked `spec`, and the set-equality floor |
| `F32` | confirmed · high · critical-money-loss | [`21-outbound-containment.md`](./21-outbound-containment.md) §3 | 117 | `billing_outbound_windows` with its two `CHECK`s, and the third operator gauge — **engine + observational** | the value-ceiling and count-ceiling mutations, and `conto.outbound_window_pressure` |
| `F33` | partially-addressed · medium · math-correctness | [`19-exactness-at-the-boundaries.md`](./19-exactness-at-the-boundaries.md) §5.2 | — | the tax half: a declared band, with `conto.tax_band_declared` when it is absent — **observational** | `…/behavior_conto_tax_band_declared.spec.ts` |
| `F34` | confirmed · medium · critical-money-loss | [`21-outbound-containment.md`](./21-outbound-containment.md) §3.4 | 120 | the cooling-off, held up by the delete refusal and the engine-written `primary_since` — **engine** | the three mutations of §3.4, including deleting the predecessor to escape the control |
| `F35` | partially-addressed · medium · integrity | [`21-outbound-containment.md`](./21-outbound-containment.md) §5 | — | the authorization rail: `action_deadline` with its `CHECK` and its consumer, and the band the `05` §R capture half needs — **engine** | the `action_deadline` mutation, and §5.4 stating where the capture half is *not* closed |
| `F36` | partially-addressed · medium · math-correctness | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §4.4 | 125 | `OverdraftClass` gaining `inverse_of_cited`, so a reversal takes both facets from the row it cites — **compile + engine** | the reversal-with-null-citation refusal and the two-facet boot cross-check |
| `F37` | confirmed · high · critical-money-loss | [`21-outbound-containment.md`](./21-outbound-containment.md) §4 | 119 | the hold state machine as a conditional `UPDATE`, plus the deferred `billing_held_balance_fold` — **engine** | the two-concurrent-releases mutation, where the raw bypass is still caught at `COMMIT` |
| `F38` | confirmed · medium · critical-money-loss | [`17-database-trust-model.md`](./17-database-trust-model.md) §2.1.2 | 88 | the balance writer rescoping to the **row**, with its `ROW_COUNT` assertion — **engine** | the two-scope commission proof, which fails before the fix with the platform leg silently at zero |
| `F39` | confirmed · high · critical-money-loss | [`20-movement-identity-and-the-outbox.md`](./20-movement-identity-and-the-outbox.md) §4 | 112, 113 | the seniority upsert on `(last_event_at, last_event_id)` with a `COLLATE "C"` tiebreak and the receipt-over-provider veto — **engine** | the five executed cases of §4.3, run on the floor version against the shipped table |
| `F40` | confirmed · medium · test-gap | [`22-allocation-arithmetic.md`](./22-allocation-arithmetic.md) §4.3 | 122 | the held bound split into two separately named, disjoint constraints — **engine** | the three refusals, each asserted on its constraint **name** and not on `23514` |
| `F41` | partially-addressed · low · math-correctness | [`19-exactness-at-the-boundaries.md`](./19-exactness-at-the-boundaries.md) §2.2 | 101 | the `conto_minor` domain, schema-qualified, with `conto.money_columns_domained` iterating the driver own axis — **engine + observational** | `…/isolation_conto_minor_domain_present.spec.ts`, with the `database-pg` connection list |
| `F42` | partially-addressed · medium · integrity | [`18-ledger-chain-and-verification.md`](./18-ledger-chain-and-verification.md) §4 | — | the link rule extracted into the core `chain_link.ts` and consumed, rather than copied — **compile** | the shared-allocator spec, and the `hashtext` residual stated rather than hidden |
| `F43` | confirmed · medium · test-gap | [`18-ledger-chain-and-verification.md`](./18-ledger-chain-and-verification.md) §5b | 98 | the per-version byte golden, on the invariant 41 mould — **scan** | the pinned canonical string and sha256, with a mutant canonicaliser as the control |
| `F44` | partially-addressed · low · critical-money-loss | [`20-movement-identity-and-the-outbox.md`](./20-movement-identity-and-the-outbox.md) §6 | — | the purger floor, stated precisely as a residual rather than claimed — **observational** | `…/resilience_conto_outcome_unknown_doctor.spec.ts` |
| `F45` | partially-addressed · medium · integrity | [`20-movement-identity-and-the-outbox.md`](./20-movement-identity-and-the-outbox.md) §5 | 114 | `MIG12`: the additive index and the key swap are two stubs in two deploys, `0044` and `0052` — **engine + scan** | `check-conto-onconflict-arbiters.mjs`, and the `indisvalid` convergence spec that fails the build deliberately |

---

## What this table does not claim

**It does not claim that a closed finding is a shipped guarantee.** Every row points at a design document. The
mechanisms are specified, several were executed against a live PostgreSQL 14.24 during the rebuild and again
during the integration pass, and none of them is code in this repository yet. The wave gates in
[`16-operational-checklist.md`](./16-operational-checklist.md) are what turn a row here into a merge condition.

**Seven rows carry a dash in the invariant column, and that is the honest answer rather than a gap.** `F27` is
refuted. `F30`, `F33` and `F44` are closed by observation, and each says so in its own document's honesty
bound: a doctor row reports, it does not refuse. `F31` is closed by a ruling about a literal's shape, and `F35`
and `F42` by mechanisms belonging to a wave-7 rail and to core respectively. Minting an invariant for each of
those would have made the ledger longer and the corpus no safer, which is the theatre the rebuild set out to
remove.

**Two findings are closed in halves, and both halves are stated.** The first leg of `F20`, no machine wire
encoding, is closed in [`19-exactness-at-the-boundaries.md`](./19-exactness-at-the-boundaries.md) §4; its
second leg, invariant 35 versioning the chain's field set but never the byte encoding, is
[`18-ledger-chain-and-verification.md`](./18-ledger-chain-and-verification.md) §5b's byte golden. The tax half
of `F33` is `19` §5.2 and its remaining half is named in that document's honesty bound.

**And the mapping is one-to-one by construction.** Each of the 45 findings is claimed by exactly one document's
`Derived:` line, and no finding is claimed twice. That was verified rather than assumed. A finding claimed by
two documents is two mechanisms for one condition, which is the corpus's own live defect 6; a finding claimed
by none is the orphan the traceability gate exists to catch.
