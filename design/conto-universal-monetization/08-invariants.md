# 08 The invariants

> **Source:** P1 §6 L890–972, extended by P2 §16 with 71–76 and the splitting of 33
>
> **77 and 78–85 are post-split additions, not source material.** 77 came from escalating the single-writer
> guarantee from a scan to a column privilege; 78–83 from the plurality decision in
> `04-extension-and-adoption.md` `U5`; 84–85 from making the capability graph a mechanism rather than a table.
>
> **86–140 are the secure rebuild's**, and they claim no source range either. They come from documents `17`
> through `23`, which were written against the 45 audited findings; `REMEDIATION.md` maps each finding to the
> invariant that closes it.

A hundred and forty invariants in a single numbering, **142 rows** — invariant 33 occupies three, because as
written it was not implementable and it splits into 33a, 33b and 33c (`03-ledger-and-data.md`, `N14`).
1–85 are the original numbering; **86–140 arrived with the secure rebuild** (`17`–`23`) and were assigned in
one central pass, append-only under `D7`, never renumbered and never reused.

**The first five are behaviour the package already satisfies and that nobody ever wrote down**, so they land
green on the day they arrive — and that is the proof that the scan looks at what it says it looks at. A scan
that has never been green over correct code is a scan nobody has calibrated.

**Rule of form:** when the database can hold it, the engine holds it. A pure scan is left for what the engine
cannot reach — which module writes, what is called inside a transaction, which identifier enters a log. Not
every invariant earns a scan; writing a range in prose is exactly the drift the last row of `15-maintenance-bombs.md`
closes.

<!-- count:invariants start -->

| # | Invariant | Held by |
|---|---|---|
| 1 | No webhook is acted on before its signature is verified, and the comparison is timing-safe | order scan in every driver |
| 2 | A provider event produces at most one effect | atomic claim + uniqueness |
| 3 | The tenant resolves from the provider identity, never from request input — outbound by **(tenant, role)**, inbound by **(provider, external_id)** (invariants 73 and 78) | scan |
| 4 | A driver never fakes a capability it does not have | total `Record<ContoCapability, …>` + order scan |
| 5 | Neither PII nor secrets reach logs or persisted payloads | scan traced from `check-ai-no-prompt-logging` |
| 6 | **Double entry** per transaction, in a single currency | `CONSTRAINT TRIGGER` deferred to COMMIT |
| 7 | Every movement has at least two legs and two parties | the same trigger + private `addEntry` |
| 8 | A confirmed entry is immutable; reversing creates new entries | the four triggers, `TRUNCATE` included |
| 9 | **The balance is written by a single writer, the trigger, never by code**, and every materialization carries a digest-sealed checkpoint | `REVOKE UPDATE (balance, held_balance)` from the application role + a `SECURITY DEFINER` trigger + single-writer scan + refold spec + `CHECK` |
| 10 | No voluntary debit goes below zero; an externally-caused negative is always recorded and flagged | `CHECK` + guard + doctor |
| 11 | The ledger core touches no external provider | scan: no `fetch`, no driver, no `executeExtension` under `src/ledger/` |
| 12 | **The sign is decided by the account type**, in one function | `Record<AccountType, NormalBalance>` + `signedDelta` as the funnel |
| 13 | The ledger's columns are exactly a reviewed allowlist | scan traced from `check-ai-invariant-5` |
| 14 | Idempotency is database uniqueness **scoped per tenant**, never global | constraint + the `0005` migration precedent |
| 15 | An entry's currency matches its account's | trigger |
| 16 | Every amount is a minor-unit integer; **no entry from a `number` and no exit to a `number`** | constructor scan + signatures |
| 17 | A currency is never converted, and aggregating two is refused | `MoneyBag` as the only reducer + single-currency trigger |
| 18 | An entitlement is decided by a fold with a per-key operation, and its validity is explicit | `Record<CombineOp, Combiner>` + total order with a **three**-element spec + a type that demands the validity |
| 19 | One module sets an amount, and commissions and markup pass through it | half coverage, half funnel, traced from `check-ai-invariant-10` |
| 20 | Provider cost and customer price are separate facts; the margin is derived | scan + a spec that reconstructs it |
| 21 | An allowance exists only as an entitled value; nobody reads `plan.limits` to price overage | scan |
| 22 | Usage facts are append-only; pricing does not mutate them, and usage is measured in one place | scan + single-source spec |
| 23 | A document number comes from the single allocator and is never reused; **nothing external is called inside its transaction** | funnel scan + transaction-body scan |
| 24 | An issued document is immutable; a correction is a new document in its own sequence | triggers + scan |
| 25 | Tax is host data: a foreign decision is placed and its **structure** checked, never a rate computed | `check-conto-no-baked-tax` + the resolver returns an amount |
| 26 | Payout only against available and escrow only against held, checked **inside the same transaction** as the entry | constraint + funnel |
| 27 | Config is validated at boot by a total validator; an unknown policy aborts | `Record<keyof ContoConfig, Validator>` |
| 28 | Telemetry carries neither money nor identity | scan |
| 29 | **Every movement is a named recipe**; there are no entry lists assembled in a caller | `Record<MovementKind, Recipe>` + private `addEntry` |
| 30 | **The idempotency key is derived by the recipe from its inputs**; no clock and no randomness enters | scan **scoped by module** + determinism spec |
| 31 | The commission is fixed at purchase and travels with the transaction | scan + a "policy changes mid-flight" spec |
| 32 | An escrow is released per purchase, never per account balance | scan |
| 33a | Every money table in `backoffice` carries a **non-null** `tenant_id` derived from `partyTenantScope` and appears in the RLS stub the package publishes | schema scan + the new RLS gate |
| 33b | Every money table in the tenant schema carries **no** `tenant_id`: the schema *is* the scope | schema scan |
| 33c | Every new `backoffice-scope-exempt` marker carries a written reason and its row | allowlist traced from the guard allowlist |
| 34 | **The parts of a split sum exactly to the total**; the residue is allocated by largest remainder with a declared tiebreak | the split's own constructor checks it, plus property-based over random splits |
| 35 | **The ledger's canonical field set is versioned from the first row** | total `Record<FieldsVersion, Canonical>`: a version with no canonicaliser does not compile |
| 36 | **No money read is routed to a replica** | scan: `ReadReplicaService` is not imported from `src/ledger/`, `src/documents/` or `src/marketplace/` |
| 37 | **No card data enters source or schema**; always provider tokens, and the payment-method table has **exactly** its column allowlist (type, brand, last four, expiry, token, status) | PAN, CVV and track identifier scan + column allowlist traced from invariant 13 |
| 38 | **A refund or reversal cites the original transaction** and its cumulative sum never exceeds what was charged | constraint + scan: the pricing engine is not called from the refund path |
| 39 | **The idempotency purger never deletes below the longest configured retry window** | a comparison derived from config, not a literal |
| 40 | **An account's billing timezone is immutable once its first period is sealed** | trigger + guard |
| 41 | **A sealed document is served from the rendered artifact and its digest, never re-rendered** | stored digest + a spec that re-renders with a changed template and demands the same byte |
| 42 | **Discounts apply in a declared total order**, and none is a loose negative line: each declares which bases it moves | `Record<DiscountKind, Applier>` + three-element order spec + affected-base scan |
| 43 | **Proration is computed by the same engine that prices**, on the period's clock and zone, and by no provider once we issue the document | funnel scan + edge goldens + scan of the drivers' proration parameter |
| 44 | **A deferred settlement method releases no escrow and enables no payout until settlement is final** | per-method finality capability + `CHECK` of available against settled, not against charged |
| 45 | **Preview and issue share the path**, and preview assigns no number and persists nothing | a `dryRun` mark that makes the allocator fail + identical-input agreement spec |
| 46 | **Fiscal identity freezes into the document at the moment of sealing**, alongside the decision it produced | immutable column + trigger |
| 47 | **The provider's credit balance is declared unused**; a non-zero one is a reconciliation finding | reconciliation check + doctor, never a read that sums |
| 48 | **What leaves the building toward a provider is a reviewed field allowlist** | sync-payload scan, traced from invariant 5's |
| 49 | **A guest is a real party with a scope**; no money row is written with a null `party_id`, and merging two parties is an audited movement, never an `UPDATE` | `NOT NULL` on the column + merge recipe + forbidden-`UPDATE` scan |
| 50 | **Granted credit does not leave the system**: a payout is served only from withdrawable accounts | `Record<AccountType, boolean>` of withdrawability + `CHECK` on the payout path |
| 51 | **A trial with no payment commitment creates no commitment**: its validity lives on the party | scan: the generic-trial path does not write to `billing_commitments` |
| 52 | **A promotion's usage counter is decremented in the same transaction that applies the discount** | conditional `UPDATE … RETURNING` inside the transaction + concurrency spec |
| 53 | **A document records the fiscal verification state it was sealed under**, and a jurisdiction demanding verified makes the resolver refuse | immutable column + `Record<VerificationState, Posture>` |
| 54 | **Every published query scope carries the isolation scope** | model-scope scan + a spec that runs each with two parties and demands one is seen |
| 55 | **Cancel-with-window and cancel-now are different paths**, and `resume` is valid only inside a live window | two separate recipes + a `CHECK` that does not block `cancelNow` + out-of-recipe `UPDATE` scan |
| 56 | **An existing commitment's anchor derives from its cycle**, never from the deployment date, and is immutable after the first sealed document | explicit backfill in the migration + immutability trigger + spec over pre-existing rows |
| 57 | **A trial without commitment grants a declared plan, never "everything"**, and the grant is audited | signature demanding the plan + audit row, traced from the existing `admin:` attribution |
| 58 | **A percentage is an integer in basis points and never shares a column with an amount** | separate columns + per-`kind` `CHECK` + float scan in the discount engine |
| 59 | **No provider confirmation secret is persisted in clear**, and no authentication trace is stored raw | encryption through the crypto satellite + allowlist on the confirmations table |
| 60 | **A promotion applies at most once per document**, and the per-party limit is checked by the same mechanism as the global one | unique `(document_id, promotion_code_id)` + the same conditional `UPDATE` for both limits |
| 61 | **A preview is a quote with a validity**: if the price changed by issue time, the issue flags it instead of hiding it | timestamp and expiry on the quote + a spec that changes the price between the two calls |
| 62 | **A local payment-method rejection never replaces the provider's answer**: only the unambiguously expired is rejected | charge-path scan + spec of the card the provider does accept |
| 63 | **Every public entry declares its import closure** and nothing outside it enters its graph | `Record<PublicEntry, readonly string[]>` + `check-conto-import-closure.mjs` with a counter + per-entry child-process spec |
| 64 | **Sugar builds inputs, it never moves money**: every money path goes through a named recipe | scan: no `define*` module and no mixin imports `LedgerService` |
| 65 | **Registering the same id twice aborts boot naming both origins**; last never wins | check in the base registry + per-surface spec |
| 66 | **The library owns the unprefixed ids and the host owns its own, prefixed** | guard in both directions |
| 67 | **Every `ContoErrorCode` is produced by at least one test**, and a new one without a test breaks the gate | a collector of thrown codes during the run, compared against the total union |
| 68 | **Every destructive command has `--dry-run`, and the `--dry-run` is verified**: database digest before and after, identical | per-command spec, not a promise in the help text |
| 69 | **A command that moves money takes its named lock and is resumable**; two operators do not collide | `pg_advisory_lock` per command + second-invocation spec + mid-interruption spec |
| 70 | **Every extension surface passes the hostile suite** and produces a named refusal, never a hang and never silence | one shared suite parameterised by surface |
| 71 | **A `UnitRate` never enters a ledger entry**, and no module outside `src/money/` builds a `Money` from a multiplication | scan + `applyRate` as the only bridge |
| 72 | **Document placement is immutable once the first document is sealed** | trigger + guard + doctor, the exact sibling of 40 |
| 73 | **Opening a new relationship selects by (tenant, role)**, never by tenant alone, and takes the identity whose `routing_state` is `primary` | partial unique index + scan of the five lookups that do not filter by provider |
| 74 | **Usage is recorded as a cumulative watermark, never as a stream of deltas** | watermark table + a spec asserting a swallowed `settle` loses nothing |
| 75 | **No money `catch` reads a property without a type predicate** | `useUnknownInCatchVariables: true` + `isPgError` as the only narrower + module-scoped scan |
| 76 | **No money `.catch()` is mute**: its handler logs, emits or rethrows | the hardened `.catch(` detector, with its control fixture |
| 77 | **The application role never holds `UPDATE` on the materialised balance columns, and it is not the owner of the money tables** | column-level `REVOKE` in the migration + a doctor check that the grant is still revoked + a proof that the app role gets `42501` |
| 78 | **An inbound event resolves by (provider, external_id), never by `external_id` alone**, and one verified under a provider never resolves to an identity of another | unique `(provider, external_id)` + scan of the five lookups that do not filter by provider + a spec giving two providers the same `external_id` |
| 79 | **Webhook idempotency is unique per (provider, event_id)**, and an event with no id is refused rather than stored under an empty key | composite key + a spec that replays one id under two providers and demands **two** effects |
| 80 | **At most one `primary` identity per (tenant, role), and exactly one whenever a live identity exists** | partial unique index (`23505`) + `CONSTRAINT TRIGGER` deferred to COMMIT (`P0001`) |
| 81 | **Every routed role's provider declares the capabilities that role requires**, and the check runs at boot | total `Record<PartyRole, readonly ContoCapability[]>` + boot cross-check naming both the role and the missing capability |
| 82 | **The webhook path segment selects a verifier and never grants authenticity** | route scan + a spec posting a body signed by one provider to another provider's path |
| 83 | **Reconciliation, its checkpoint and its staleness gauge are per provider**; no check aggregates across providers | per-provider schema + one doctor row per configured provider, so a healthy one cannot mask a stale one |
| 84 | **The capability graph is acyclic, and the published stub list is derived from it** — never a hand-maintained transitive array | topological sort inside `resolveCapabilities` + `check-conto-capability-graph.mjs` with an injected-cycle control fixture |
| 85 | **Every `businessModel` preset and every documented host profile expands to a transitively closed capability set** | bidirectional spec comparing each preset against `resolveCapabilities`, and each published file count against the stub inventory |
| 86 | The application role owns no relation a conto channel creates, **is not a member of any role that owns one**, holds no privilege on the balance columns, and is neither `SUPERUSER` nor `BYPASSRLS` | one probe pass over `pg_class.relowner` / `pg_has_role(…, 'MEMBER')` / `has_column_privilege` by `attnum` / `pg_roles`, refusing `database_topology_unsafe`, plus the doctor row *(tier: boot; `17-database-trust-model.md`)* |
| 87 | `conto.database.applicationRole` equals `current_user` on the backoffice connection, and `sweepRole` equals it on the sweep connection | the same probe pass, through `fail()` *(tier: boot; `17-database-trust-model.md`)* |
| 88 | A materialised balance changes only from inside the entry trigger, and an account is born at zero — **regardless of role and of ownership** | `BEFORE INSERT/UPDATE` guard triggers on `billing_accounts` keyed on `pg_trigger_depth() >= 2` **and** the writer's transaction-local marker, `42501`; both columns `NOT NULL DEFAULT 0` and every arm `IS DISTINCT FROM` / `coalesce`d *(tier: engine; `17-database-trust-model.md`)* |
| 89 | An account with entries cannot be deleted **or truncated** | FK `ON DELETE RESTRICT`, `23503`; `TRUNCATE` refused by the same FK and, under `CASCADE`, by `0013`'s statement trigger on entries, `42501`. The grant clause, the app role holding no `DELETE`, closes it a second time **under `two-role` only** *(tier: engine; `17-database-trust-model.md`)* |
| 90 | Every table a conto channel creates in `backoffice` is in that capability's `rlsTables` or its `rlsExempt` with a written reason, and every exemption names a table the channel creates | `check-conto-invariant-33.mjs`, set equality both directions, four control fixtures, table-count floor *(tier: scan; `17-database-trust-model.md`)* |
| 91 | Every conto money relation present in `backoffice` has RLS ENABLED and FORCED with at least one policy, or is a row of `CONTO_RLS_CATALOG_EXEMPTIONS`; no policy is role-restricted except the two declared ones; a write whose scope matches neither the session GUC nor the platform scope, or that arrives with no GUC at all, is refused | core's `probeRlsCatalog` / `assertRowScopeRlsPresent` extended with `polroles` and run over the **catalog's** money relations, plus the policy's `WITH CHECK`, `42501` *(tier: boot · engine; `17-database-trust-model.md`)* |
| 92 | Every money query acquires its connection from `withContoScope(scope, …)`, which hands back bound repositories; `qualifyBackofficeTable` and the money models are imported nowhere else in `MONEY_CRITICAL_MODULES` | the accessor's signature, plus an **entry in invariant 63's** `check-conto-import-closure.mjs` Record *(tier: compile; `17-database-trust-model.md`)* |
| 93 | Every cross-tenant sweep declares a posture, and a `sweep-role` posture with no sweep connection refuses at boot | total `Record<ContoSweepId, SweepPosture>` + `fail()` *(tier: compile · boot; `17-database-trust-model.md`)* |
| 94 | `partyTenantScope` returns a discriminated scope and never a null, and no tenant carries the reserved platform scope id | the return type + `scopeColumnValue` as the only writer; boot probe and doctor row for the collision *(tier: compile · boot; `17-database-trust-model.md`)* |
| 95 | The `billing_customers` view is owned by the owner role, carries **no** `INSTEAD OF` trigger, has its base table's `BEFORE INSERT` filler and an explicit `GRANT SELECT` to the app role and **not** to the sweep role, and holds no policy of its own | the same probe pass, over `pg_class` / `pg_trigger` / `has_table_privilege` *(tier: boot; `17-database-trust-model.md`)* |
| 96 | `CONTO_ACCOUNT_COLUMNS` equals the created `billing_accounts` column set in both directions, and the app role's `GRANT` is its difference with `CONTO_ACCOUNT_MATERIALISED_COLUMNS` | schema spec against `information_schema.columns`, plus the column sweep of §2.4 *(tier: scan · boot; `17-database-trust-model.md`)* |
| 97 | **Every money transaction carries a chain link, and per tenant those links form exactly one linear list starting at 1 with no branch, no orphan and no reused position** | the six constraints of §3, born with the table in stub `0012`, with the five `DB_GUARANTEE_PROOFS` mutations above *(tier: engine; `18-ledger-chain-and-verification.md`)* |
| 98 | **A published canonical field-set version's output bytes never change** — any change to them is a new version | the per-version byte golden of §5b, with a mutant canonicaliser as its control fixture *(tier: 4 · scan; `18-ledger-chain-and-verification.md`)* |
| 99 | **Every tenant holding money rows has its chain walked on a bounded cadence, and the age of that walk is observable** | the declarative schedule of §6(1) + the two doctor rows of §6(2) and §6(4), whose absent-row semantics are errors *(tier: 3 · boot, `doctor: true`; `18-ledger-chain-and-verification.md`)* |
| 100 | Every exact amount entering from host data or a wire envelope passes one codec that admits a bigint or a canonical decimal string; a `number` in an exact position is refused | `parseExact` + `validate_config` + rate-card registration + the AI-bridge boot check + `check-conto-money-boundary` *(tier: boot + scan; `19-exactness-at-the-boundaries.md`)* |
| 101 | A `Minor` is never negative and a ledger entry amount is strictly positive, **in every schema a money column lives in** | `fromMinor` + `minorFromRow` refusals + the `conto_minor` domain, created per tenant schema and per tenant database (§2.2) + `CHECK (amount > 0)` + `conto.money_columns_domained` *(tier: engine; `19-exactness-at-the-boundaries.md`)* |
| 102 | `signedDelta` is the only producer of a `SignedMinor` and `toEntry` its only consumer; direction is never inferred from an amount's sign | `signedDelta(…, amount: Minor)` + `minorFromRow` refusing a leading `-`, which together make inversion unrepresentable *(tier: compile; `19-exactness-at-the-boundaries.md`)* |
| 103 | No published payload type on any of the five machine surfaces contains a `bigint`, a function, a `Map`, a `Set` or a `Date`; every exact amount leaves as a `MoneyWire` | `JsonSafe<T>` + `assertJsonSafe` under an `Exact` witness + the per-type coverage scan + the builder-calling stringify spec + the eslint coercion selectors *(tier: compile; `19-exactness-at-the-boundaries.md`)* |
| 104 | A driver value becomes a `Minor` only through `minorFromRow` (or a `SignedMinor` through `signedMinorFromRow`); money reads project `::text` | the two decorators + the literal-SQL cast scan + `foldQuery`'s import closure + the eslint block *(tier: scan; `19-exactness-at-the-boundaries.md`)* |
| 105 | Boot refuses unless **all four** columns of the round trip satisfy §3.4's acceptance table: the `int8` and `numeric` sentinels as a string or an equal `bigint`, the `text` sentinel as that string alone, and the control column as exactly `'conto'`. The refusal names the oid, the observed type and the parser | the four-column boot probe + `conto.pg_type_parsers_intact` *(tier: boot; `19-exactness-at-the-boundaries.md`)* |
| 106 | Host resolver amounts are validated in the bigint domain, never with a `Number`-domain predicate | the typed contract + `parseExact`, with the `conto_minor` domain and the `int8` column as the engine backstop *(tier: engine; `19-exactness-at-the-boundaries.md`)* |
| 107 | **A movement key is composed by the library** from kind, contract version, occurrence ref and the recipe's business digest; a recipe never returns a key | `MovementRecipe<I extends OccurrenceCarrier>` + `composeMovementKey` as the only builder + unique `(tenant_id, idempotency_key)` on the intent and the transaction *(tier: compile + engine; `20-movement-identity-and-the-outbox.md`)* |
| 108 | **No ledger transaction exists without a committed intent carrying its own key, in its own tenant** — and, separately and more weakly, no driver call site issues a call without first claiming a dispatch | the composite FK `(intent_id, tenant_id, idempotency_key)` (`23503`) + `UNIQUE (intent_id)` *(tier: engine for the ledger half; scan for the call-site half, with `check-conto-driver-call-sites.mjs` and its three fixtures; `20-movement-identity-and-the-outbox.md`)* |
| 109 | **A `23505` idempotency race is resolved by state**, and no non-terminal state is returned as success | total `Record<IntentState, IdempotentResolution>` *(tier: compile; `20-movement-identity-and-the-outbox.md`)* |
| 110 | **A dispatched intent is resumed only inside its driver's declared provider-key retention**, and a first dispatch is claimed at most once | two conditional `UPDATE … RETURNING` statements (§2.4); zero rows is the refusal in both *(tier: engine; `20-movement-identity-and-the-outbox.md`)* |
| 111 | **Every registered recipe derives its digest identically under an advanced clock and stubbed randomness, and touches no banned source** | boot probe over `NONDETERMINISTIC_SOURCES` with per-source invocation counters, over `RegisteredRecipe.probe`, through `failContoConfig` *(tier: boot; `20-movement-identity-and-the-outbox.md`)* |
| 112 | **Every state-mutating write driven by an inbound event, in the enumerated set of §4.5, is conditional on a monotonic seniority key**, and a superseded event is a recorded no-op. **Not held at the tenant grain until §4.4's core ask lands (wave 1a) or the fold does (wave 2)** | row-value comparison inside the `INSERT … ON CONFLICT … DO UPDATE … WHERE … RETURNING` + `guard.conto_event_superseded` + a both-directions scan over the enumerated target set *(tier: engine, per grain, per wave; `20-movement-identity-and-the-outbox.md`)* |
| 113 | **A receipt-stamped event never supersedes a provider-stamped one** | the per-event `occurred_at_source` column, with its `CHECK`, inside the comparison — **not** the driver's declaration, which is `'best-effort'` for two of three shipped drivers and so cannot decide a single delivery. `DriverProtocol.seniorityStamp` declares the expectation; the column decides the write *(tier: engine; `20-movement-identity-and-the-outbox.md`)* |
| 114 | **An additive unique index and the swap of the key it replaces are two stubs in two deploys**, and no source names an arbiter the resolved inventory does not back with a **valid** index | `check-conto-onconflict-arbiters.mjs` with its control fixture + `conto.webhook_arbiter_index_present` reading `indisvalid` *(tier: scan + observation; `20-movement-identity-and-the-outbox.md`)* |
| 115 | **Every movement kind is classified before it can be used**, and the classification is a table the application cannot write | `MOVEMENT_FACETS` as a total `Record<KnownMovementKind, MovementFacets>` (compile) + `billing_movement_kinds` + the foreign key `billing_transactions_kind_fkey` answering `23503` + `assertMovementClassificationInSync` at boot, empty-table-is-a-violation *(tier: 2 · compile + 1 · engine + 3 · boot; `21-outbound-containment.md`)* |
| 116 | **No outbound movement commits while any scope covering it is halted**, and the check is inside the debit's own transaction | the deferred `CONSTRAINT TRIGGER` of §2.3 raising `P0001` on `billing_outbound_halted`; a `BEFORE INSERT` gate is the bug it replaces *(tier: 1 · engine; `21-outbound-containment.md`)* |
| 117 | **An outbound movement beyond its window's declared ceiling is refused at the statement**, per value and per count | `CHECK billing_outbound_window_value_ceiling` and `CHECK billing_outbound_window_count_ceiling` on `billing_outbound_windows`, both `23514`, with the bucket maintained by the `ON CONFLICT` upsert of §3.1 *(tier: 1 · engine; `21-outbound-containment.md`)* |
| 118 | **A resume carries evidence, and the evidence cannot be rewritten afterwards** | `P0001` on `billing_outbound_resume_audited` for a resume with no `(audit_tenant_id, audit_seq)`, plus the write-once `billing_outbound_evidence_monotone` trigger refusing a state flip that clears `halted_at` *(tier: 1 · engine; `21-outbound-containment.md`)* |
| 119 | **A hold has exactly one terminal transition, and the materialised encumbrance always equals its open holds** | the conditional `UPDATE … WHERE state='authorized' RETURNING` of §4.1 (zero rows **is** the refusal, so its proof is a row in `17`'s `RLS_ISOLATION_PROOFS` and not in `DB_GUARANTEE_PROOFS`) + the deferred `billing_held_balance_fold` at `COMMIT` + `CHECK (captured_minor <= amount_minor)` *(tier: 1 · engine; `21-outbound-containment.md`)* |
| 120 | **A re-pointed payout destination cannot receive until its cooling-off has elapsed, and the predecessor that dates it cannot be removed** | `P0001` on `billing_outbound_identity_cooling_off`, held up by `billing_identity_no_delete` (the predecessor cannot be deleted) and `billing_identity_primary_since_engine_written` (the date cannot be hand-written) *(tier: 1 · engine; `21-outbound-containment.md`)* |
| 121 | **No voluntary movement leaves the balance below the account's external floor**, and the floor moves down only under an externally-classified movement that lowers the balance, and ratchets back toward zero on **any** movement that raises it | `billing_accounts_available_floor` + the single-writer trigger maintaining the floor + four injected mutations through the writer *(tier: 1 · engine; `22-allocation-arithmetic.md`)* |
| 122 | **Held never exceeds the voluntary available** (`balance − floor`) **and never goes negative**, so an admitted external negative does not make the sibling constraint unsatisfiable even on an account carrying a hold | `billing_accounts_held_within_available` + `billing_accounts_held_nonneg` + injected mutations, one of them with `held_balance > 0` before the external negative lands *(tier: 1 · engine; `22-allocation-arithmetic.md`)* |
| 123 | **Cumulative voluntary return never exceeds the capture**, enforced by a conditional `UPDATE … RETURNING` bound to the return's derived root, inside the return transaction, with `billing_transactions_returned_voluntary_bound` behind it | conditional write + `CHECK` + concurrency catastrophe + the write-site scan *(tier: 1 · engine; `22-allocation-arithmetic.md`)* |
| 124 | **A commission is a rounding of `gross × bps / 10000` and a function of the gross alone**, never of the partition | `Distributable` brand + `billing_transactions_commission_within_bps` bounding to `[floor, ceil]` in `numeric` + `billing_transactions_commission_bps_range` + the weights-independence property *(tier: 2 · compile, backed at 1 · engine; `22-allocation-arithmetic.md`)* |
| 125 | **Every movement kind declares its overdraft class and its return contribution, and neither is ever supplied by a caller** | `21-outbound-containment.md`'s `MovementFacets` `Record` and its `billing_movement_kinds` FK, consumed; plus this document's declaration-only guard triggers on that table (under `two-role`, additionally the grant allowlist of `17-database-trust-model.md` §2.2) *(tier: 2 · compile + 1 · engine; `22-allocation-arithmetic.md`)* |
| 126 | **The captured amount is immutable once set** | `conto_captured_immutable` `BEFORE UPDATE` trigger + injected mutation *(tier: 1 · engine; `22-allocation-arithmetic.md`)* |
| 127 | **The split residue goes to the largest remainder, then the larger exact share, then the smaller declared integer ordinal** — never to an identifier; the ordinals are a permutation of `0 … n−1`; and the weights are non-negative with a positive sum | required fields + three constructor refusals + comparator scan with its four-fixture control set + permutation property + named golden whose ids sort against its ordinals *(tier: 2 · compile; `22-allocation-arithmetic.md`)* |
| 128 | **A commission rule carries its rounding mode**; absent, it is refused at boot for config and at request time for a resolver's return | required field + `validate_config` `fail()` + request-time structural gate + two half-boundary goldens + the seeded bias spec *(tier: 2 · compile + 3 · boot; `22-allocation-arithmetic.md`)* |
| 129 | **A return's per-part allocation reproduces what each part received**: the negation rule for a full return, and an allocation over the remaining unreturned magnitude per part for a partial one | unsigned signature (invariant 102, consumed) + the negation property + the completeness property over random partial sequences *(tier: 2 · compile; `22-allocation-arithmetic.md`)* |
| 130 | **A movement's citation matches its declared return contribution, and a return carries a root the engine derived within its own tenant**, never one the caller supplied | the `billing_transactions_return_citation` conjunct of the tenant-scoped `BEFORE INSERT` derivation trigger, reading `return_contribution` from `billing_movement_kinds`, plus `billing_transactions_no_self_citation` and four injected mutations including the `chargeback.absorb`-with-no-parent row that must **succeed** *(tier: 1 · engine; `22-allocation-arithmetic.md`)* |
| 131 | **One rounding event per priced line**: a line prices from a single `applyRate` call over the aggregated quantity | funnel signature + call-site-and-repeat scan with four control fixtures + aggregation-agreement property *(tier: 2 · compile + 4 · scan; `22-allocation-arithmetic.md`)* |
| 132 | **Every invariant has exactly one `INVARIANT_LEDGER` row** declaring its tier, its artifacts and its specs, and every declared path exists on disk | total `Record<InvariantId, InvariantBinding>` + `L3` existence walk with two disagreeing floors *(tier: 2 · compile + 4 · scan; `23-the-invariant-ledger.md`)* |
| 133 | **`INVARIANT_IDS` equals the invariant table's first cells, member for member and in order** | `L1`, both directions, with a control fixture per direction *(tier: 4 · scan; `23-the-invariant-ledger.md`)* |
| 134 | **Every engine-tier invariant names a `DB_GUARANTEE_PROOFS` row**, every proof proves an engine-tier invariant, and a null proof is legal only while its wave is still ahead | `L2` + the wave comparison, so the excuse expires on a date rather than on a decision *(tier: 2 · compile + 4 · scan; `23-the-invariant-ledger.md`)* |
| 135 | **The invariant table's `Tier` cell parses into exactly the set of tiers its ledger row declares** | `L4`, set equality over parsed `**<ordinal> · <name>**` tokens, never a regex over prose; an unparseable cell is a failure *(tier: 4 · scan; `23-the-invariant-ledger.md`)* |
| 136 | **Every numeral written within two tokens before a declared noun phrase equals the rows of the block it counts**, or carries an exemption with a written reason; an exemption is red once the line it records — its own or a foreign one — stops making the claim | `L5` + the §4b exemption audit in both directions, all four rules + the anti-vacuity floor + markdown normalisation with a control fixture per shape *(tier: 4 · scan; `23-the-invariant-ledger.md`)* |
| 137 | **Every file in the corpus folder is claimed by the documents table or by a reasoned ignore row**, and a run that read zero files is a failure | `L6` set equality + the empty-corpus refusal *(tier: 4 · scan; `23-the-invariant-ledger.md`)* |
| 138 | **Every landed engine-tier guarantee names the catalogue object that holds it, in the shape that catalogue actually uses**, and a proof without one does not compile | required `object: ProofObject` on `DbGuaranteeProof` — a tagged union, because a grant has no name and is identified by `(grantor, grantee, privilege)` *(tier: 2 · compile; `23-the-invariant-ledger.md`)* |
| 139 | **Every doctor check names a spec that exists on disk**, and every `doctor` id a ledger row cites is a `DOCTOR_CHECKS` key | required `spec` on `DoctorCheckSpec` + `L7`, floored at `specs resolved == Object.keys(DOCTOR_CHECKS).length` *(tier: 2 · compile + 4 · scan; `23-the-invariant-ledger.md`)* |
| 140 | **An engine-tier row's missing proof expires on a wave rather than on a decision** | `L2`'s wave comparison over the declared `WAVE_ORDER`, floored at `excuses expired == 0`, with a wave-`1a` row evaluated at the wave-2 gate as its control fixture *(tier: 4 · scan; `23-the-invariant-ledger.md`)* |
<!-- count:invariants end -->

**86–140 are the secure-rebuild additions**, minted by documents `17` through `23` and numbered in one central
pass. Each row names the document that owns it, so the mechanism can be read where it was argued rather than
compressed into a cell.

---

## The six that cannot be retrofitted

Most of these can arrive late at some cost. Six cannot, and they are the reason waves 1a and 1b are gated
separately. *(The heading said "four" over five bullets: 77 was added without it being updated — the corpus's
own last maintenance bomb, a prose count drifting from what it counts, firing at small scale. Corrected here,
and 80 makes it six.)*

- **35** — `fields_version` added after the first chained row is a data migration over money.
- **40** — a timezone made immutable after periods have been billed cannot recover the periods already
  mislabelled.
- **33a** — a money table created without a non-null `tenant_id` has no column for isolation to hang from, and
  backfilling one over live money means deciding retroactively who each row belonged to.
- **49** — a row written with a null `party_id` has already lost the answer; merging later is a guess, not a
  movement.
- **77** — the moment the application role has written one balance directly, revoking the grant afterwards
  stops the next write and proves nothing about the ones already made.
- **80** — `routing_state` added after a tenant already holds two live identities on one role means deciding
  retroactively which of them was primary, and the rows do not carry the answer.

## Fail postures

The table's third column *is* the posture, read structurally: an invariant held by a `CHECK`, a trigger or a
total `Record` is **fail-closed by construction** — the write does not happen, or the code does not compile.
An invariant held by a scan is fail-closed **at build time** and silent at runtime. An invariant held by a
doctor check (10's external negative, 47's provider balance) is **observational**: it reports, it does not
refuse.

That distinction matters when reading a claim: 6, 8, 14, 15, 26, 79 and 80 are enforced by Postgres and hold
even against a bug in our own service. 11, 30, 36, 64, 78 and 82 are enforced by scans, and hold only against
code that ships through the build. 81 is enforced at boot, which is a third posture: it holds against a
deploy, not against a runtime edit.

## What this does not buy you

Counting invariants proves nothing, which is why this file also carries the mechanism column and why the
count is pinned by the gate. Two specific limits:

- **A scan with a broken pattern is green over a file nobody read.** Every scan ships with a control fixture
  it *must* catch — invariant 30's is the worked example, because a package-wide clock scan would have been
  born red against 25 legitimate `Date.now()` calls and then weakened (`N13`).
- **A trigger no test has fired is a trigger we do not know exists.** Each ships with an injected mutation.

## Blast radius

The numbering is **append-only** under D7: invariants are added, never renumbered and never reused. That is
why the split of 33 produced 33a/33b/33c rather than renumbering 34 onward — and why this table has 87 rows
for 85 invariants.

## Honesty bound

Invariants 1–5 are behaviour that already holds today; they are written down so that a future change cannot
silently remove them. Everything from 6 onward describes behaviour that **does not exist yet**. This is a
design table, not a compliance report: the entry in the third column is the mechanism that *will* hold the
invariant, and none of them holds anything until its wave lands.
