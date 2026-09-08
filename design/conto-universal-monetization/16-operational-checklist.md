# 16 The operational checklist: what to do, when, and who runs it

> **Derived:** this document claims no source range. The rest of the bundle was split from two frozen plan
> files and its provenance is line-exact; this one is a **cross-cutting view** assembled from all sixteen, so
> `TRACEABILITY.md` declares it derived rather than covered. A doc that is neither claimed nor declared
> derived is an orphan, and the gate now fails on one.

The bundle is organised **by topic** — one document per thing a reviewer checks the same way. This is the
orthogonal view: **by when it applies and who runs it.** Both are needed and neither replaces the other.

**The vocabulary note, once:** everything designed here is `conto`; everything that exists today is cited as
`billing` (`00-foundation.md` §3). Table prefixes stay `billing_*` forever.

**And the rule this document holds itself to.** A checklist in prose is a promise. D2 says *force at compile
time before scanning, and scan before documenting* — so every section names **the typed literal that
single-sources it**, and this document is that literal's **second** consumer, tied by a bidirectional spec.
An item that falls off the list stops being a hole in a table and becomes a compile error. Today the tables
below are the specification; wave 0 builds the literals, and from then on the tables are checked against them.

---

# Part one — the eighty items, in the order they apply

<!-- count:checklist-items start -->

## 1. Before touching a money table — wave 0, the implementer

Without these, everything after is decorative.

| # | What to do | Why |
|---|---|---|
| 1 | **The api-extractor golden first of all.** `etc/conto.api.md` as the baseline of today's broken state | Added at the end it records as "no change" a state that already violates invariants |
| 2 | **`useUnknownInCatchVariables: true`** in conto's own `tsconfig.json`, with `isPgError()` as the only bridge | Today `catch (e)` gives `any`; `e.code === '23505'` compiles even when `e` is a string. Defect `T10` charges twice |
| 3 | **`no-explicit-any` + `no-non-null-assertion`** in `eslint.config.js` for the money modules | An `as MonetaryAmount` or a `!` on a balance are the two cheapest ways to lose a cent |
| 4 | **The guard registry with its fixed four-step act**: the literal entry, `emitContoGuardEvent` **before** the throw, a behavioural emission recipe, and `no_silent_conto_guard` staying green | A guard that exists and has never fired is a guard that lies |
| 5 | **`MockContoDriver` with configurable capabilities.** Today it returns `true` to everything | It is the entry gate of the whole hostile suite: without it no capability refusal can be tested |
| 6 | **Allowlist with a reason of ≥20 characters, and an obsolete entry is red** | Stops invisible debt of undocumented refusals accumulating |
| 7 | **`validate_config.ts` with a single `fail()` funnel.** Zero validation `throw`s outside it | A loose `throw` emits no guard and leaves no trace |
| 8 | **`check-conto-no-baked-pricing` + `check-conto-no-baked-tax`** | D1: nothing hardwired — not prices, not countries, not tax rates |

## 2. The property tier — the weapon no other system has

Single-sourced by the harness in `packages/satellite-test-kit/src/property/`. Detail in `10-testing.md` §6.

| # | Property to verify | How |
|---|---|---|
| 9 | **Sum zero in a closed system.** Random sequences of valid movements; every account summed must be zero | `forAll`, fixed seed printed on every run |
| 10 | **No voluntary balance goes negative** | Same harness, with the Postgres `CHECK` as the backstop |
| 11 | **The chain verifies** | The hash walk over a generated ledger |
| 11b | **Replaying the same sequence with the same keys moves no balance** | *(Correction: the source list merged this into 11. They are two properties, and there are **five**, not four)* |
| 12 | **Fold from zero equals fold from the last checkpoint** | Over large ledgers; catches drift in the materialisation |
| 13 | **The shrinker is greedy and guarantees no minimum** — declared as an honest limit | *(Correction: the source concludes "debugging is manual" and omits `--promote`, which is exactly what defuses it: a failing seed is promoted to a **pinned golden fixture in one command**, so the quality of the shrinking stops mattering)* |

## 3. The chaos tier — thirty-seven injected catastrophes

**House rule:** every spec injects at a **real seam**, never a mock, and asserts with a **counter** that the
injected failure is the one that happened. The full catalogue with its green condition per row is
`10-testing.md` §3; it is single-sourced by the `CATASTROPHES` matrix, which pins each row to a spec path
whose existence is checked on disk — the exact mould of `ai_threat_vector_coverage_matrix.spec.ts`.

| # | Family | Rows | Where |
|---|---|---|---|
| 14–21 | **A · The database** | 8 | crash before `COMMIT` · `40P01` · `40001` · a real-race `23505` · `57014` in the allocator · misrouted `search_path` · unreachable ledger table · RLS with the GUC unset |
| 22–25 | **B · Redis and the queue** | 4 | Redis during `reserve` (fail-closed) · during `settle` (fail-open, watermark) · queue absent · advisory lock lost mid-command |
| 26–33 | **C · The provider** | 8 | redelivery × N · the same fact by two routes · confirmation after the deadline · `requires_action` · chargeback after payout · reported fee ≠ estimate · timeout then retry · signature out of window |
| 34–42 | **D · Concurrency** | 9 | two `confirmPayment` · two payouts · two purchases one release · single-use promotion · N invoices · card expiry during a charge · default method during renewal · grace expiring during `resume` · `tenant:purge-expired` with a payout in flight |
| 43–46 | **E · Corruption and tampering** | 4 | triggers disabled and re-enabled · `TRUNCATE` · **balance edited by hand (now `42501`)** · a column added to the chained table |
| 47–50 | **F · The process** | 4 | crash between ledger and provider · crash mid-command · rolling deploy with two canonicalisers · `settle` swallowed by the caller |

## 4. The database as the last line of defence — proved with raw SQL

Single-sourced by `DB_GUARANTEE_PROOFS` (Part two §A), which is why this section's six numbered items do not
match the proof count: item 53 is two proofs, the source list omitted two guarantees the corpus declares, and
the secure rebuild added thirty-two more. The literal is the count; this section is a reading of it.

| # | What to prove | How |
|---|---|---|
| 51 | **The deferred double-entry trigger.** Inserting a debit with no credit *inside* the transaction must **pass**; the `COMMIT` must **fail** | Raw SQL, bypassing Lucid. A per-row trigger is unsatisfiable — that is defect `S1` |
| 52 | **The single-currency trigger.** Two entries in different currencies in one transaction must fail at `COMMIT` | Injected mutation |
| 53 | **The immutability triggers.** `UPDATE` on a `billing_ledger_entries` row must be refused; `TRUNCATE` on the table must be refused | Raw SQL. **Two proofs, not one** |
| 54 | **The single writer of the balance.** The service attempting `UPDATE … SET balance` directly must fail | *(Correction: the source calls this a trigger with a scan as its mechanism. A scan refuses nothing at runtime. It is a **column privilege**: `REVOKE UPDATE (balance, held_balance)` from the application role, with the entry trigger running `SECURITY DEFINER`. Postgres answers `42501` — invariant 77)* |
| 55 | **Held never exceeds balance** | *(Correction: this is a `CHECK`, not a trigger — it raises `23514`, not `P0001`, and is proven differently)* |
| 56 | **Every guarantee with an injected mutation.** One that no test has fired is one we do not know exists | A control fixture per guarantee |

## 5. Concurrency — what only shows up in production

| # | Scenario | Test mechanism |
|---|---|---|
| 57 | Numbering under concurrent issuance | N child processes issue invoices; assert density with no gaps and no duplicates |
| 58 | Payout against balance under burst | N processes request payout at once; assert the sum of payouts ≤ available |
| 59 | Balance fold over a large ledger | Performance tier: assert the fold from the last checkpoint does not degrade to O(n) |
| 60 | Two purchases from one vendor, releasing one | Chaos: assert the escrow released is exactly that purchase's |
| 61 | Policy changing between purchase and release | Chaos: the commission is fixed at purchase (invariant 31), not at release |

## 6. Operations — what you do at three in the morning

Single-sourced by `DOCTOR_CHECKS` and `COMMAND_GATES` (Part two §B and §C).

| # | What to have | Where it lives |
|---|---|---|
| 62 | **The outbound kill switch.** Stops payouts and captures; charges and entries continue | Guard + runbook entry + spec |
| 63 | **The runbook entry "the money is wrong".** Freeze outbound, photograph, reconcile three ways, **never correct a balance by hand** | `docs/guides/satellites/conto-runbook.md` |
| 64 | **Two gauges, not a throughput panel.** Total unreconciled value, and the age of the oldest unreconciled transaction | Computed off the scrape path, cached |
| 65 | **`tenant:conto:doctor`** reports the checks of Part two §B | *(Correction: the source asks it for a `--dry-run` verified by digest. Invariant 68 applies to **destructive** commands; the doctor is read-only. `COMMAND_GATES` makes this structural: `destructive: false` means the spec does not demand a `--dry-run`)* |
| 66 | **Published exit codes.** Zero only if everything went well; a partial failure **does not** exit zero | Table in the runbook + bidirectional spec |
| 67 | **A named advisory lock per money command.** The second operator waits or gives up saying who holds it | `pg_advisory_lock` + a second-invocation spec |

**Red team** sits here in the running order — five rounds, `RT1`–`RT5` — and it has no numbered items. It is
in Part two §E, and in `14-execution-plan.md` §2.1.

## 7. The gates that cannot be bought with happy paths

Single-sourced by `GATE_IDS` (Part two §D).

| # | Gate | Why it is the one that cannot be faked |
|---|---|---|
| 68 | **Invariant 67: every `ContoErrorCode` produced by ≥1 test** | Codes thrown during the run are collected and compared against the total union. A code with no test is red |
| 69 | **Every guard emitted by ≥1 test** | Behavioural emission matrix; a guard that exists and never fired lies |
| 70 | **Every database guarantee with an injected mutation** | If no test fired it, we do not know it exists |
| 71 | **Every scan with its control fixture** | A guard with a broken regex must not go green over files it never read |
| 72 | **`--dry-run` verified by digest** | Database before and after, identical. An untested `--dry-run` is a promise |
| 73 | **A spec-count floor in the chaos tier** | `allowEmpty: true` plus a typo in the glob is green and empty. The counter prevents it |
| 74 | **Bidirectional count spec** | Every number written next to "invariants" or "scans" is compared against the table that counts it |

## 8. Provider plurality — the operational half of `U5`

Single-sourced by `ContoProvidersConfig` and `ROLE_REQUIRED_CAPABILITIES`
(`04-extension-and-adoption.md` §6). These six are **appended, not interleaved**: the first seventy-four keep
the numbering of the list they were written from, because a checklist that renumbers itself cannot be
compared against the one someone is holding.

| # | What | Held by |
|---|---|---|
| 75 | **Every `routing` value is a key of `configured`** | boot, through the single `fail()` funnel. Never a lookup that returns `undefined` at the first checkout |
| 76 | **Every routed role's provider declares the capabilities that role requires** | boot cross-check naming the role **and** the missing capability — invariant 81, not a `payout` that fails at the end of the month |
| 77 | **Each provider's webhook verifies under its own secret and scheme**, and a body signed by another is refused | invariant 82. The path selects a verifier; it never grants authenticity, because anyone can type a path |
| 78 | **The idempotency key is `(provider, event_id)`**, and an event with no id is refused rather than stored under `''` | invariant 79 and the `0044` rekey. Today the collision path is a `debug` log and a `200`: the provider is told yes and the effect never happens |
| 79 | **Reconciliation, its checkpoint and its gauge are read per provider** | invariant 83, one doctor row per configured provider. An aggregate is exactly what hides the stale one |
| 80 | **A provider migration ends with one primary per `(tenant, role)`** — outgoing `draining`, incoming `primary` | invariant 80's deferred trigger for new writes, plus the doctor check for rows written before it existed |

<!-- count:checklist-items end -->

---

# Part two — the typed literals that single-source Part one

Six literals, each **closed inward and open outward** (D7), each a total `Record` (D2), each with more than
one consumer so it cannot diverge (`SR2`). None is instantiated by hand or imported by deep path: they resolve
from the container, and they travel on the `./commands` and `/testing` subpaths that already exist — **no new
public entry**, so the ten pinned entries stay ten, in `exports` **and** `typesVersions`.

## A. `PgErrorCode` and `DB_GUARANTEE_PROOFS` — D3 made checkable

```ts
// src/isthmus/pg_error_codes.ts — the SQLSTATEs this design DECIDES on.
export const PG_ERROR_CODES = [
  { code: '23505', name: 'unique_violation',       decides: 'T10 · invariant 14' },
  { code: '23514', name: 'check_violation',        decides: 'invariants 10, 26, 34' },
  { code: '40001', name: 'serialization_failure',  decides: 'catastrophe 16' },
  { code: '40P01', name: 'deadlock_detected',      decides: 'catastrophe 15' },
  { code: '42501', name: 'insufficient_privilege', decides: 'invariant 77' },
  { code: '57014', name: 'query_canceled',         decides: 'catastrophe 18' },
  { code: 'P0001', name: 'raise_exception',        decides: 'invariants 6, 8, 15' },
] as const satisfies readonly PgErrorSpec[]

export type PgErrorCode = (typeof PG_ERROR_CODES)[number]['code']

/** The ONLY bridge from `unknown` to a Postgres error (TS1). */
export function isPgError(e: unknown): e is PgError
/** Narrows to a code we decide on. Anything else is rethrown, never swallowed. */
export function isDecidedPgError(e: unknown): e is PgError & { readonly code: PgErrorCode }
```

`isDecidedPgError` is what makes `T10` structural rather than a convention: today the defect is
`e.code === '23505'` over an `any`; with the union closed, a code this design does **not** decide on cannot be
absorbed by accident.

```ts
export interface DbGuaranteeProof {
  readonly id: DbGuaranteeId
  /**
   * A unique index is none of the other three and fails differently: `23505`
   * at the statement, and it is the only kind a plain `INSERT` can violate by
   * racing another transaction rather than by being wrong on its own.
   */
  readonly kind: 'trigger' | 'check' | 'privilege' | 'unique-index'
  readonly table: `billing_${string}`
  readonly proves: InvariantId
  /** Raw SQL that MUST be rejected. Runs outside the ORM on purpose. */
  readonly mutation: string
  readonly expect: PgErrorCode
  /** Deferred guarantees raise at COMMIT; the rest at the statement. */
  readonly raisesAt: 'statement' | 'commit'
  /** The spec that fires it; existence checked on disk. */
  readonly spec: string
}
export const DB_GUARANTEE_PROOFS: Record<DbGuaranteeId, DbGuaranteeProof>
```

<!-- count:db-guarantee-proofs start -->

| Guarantee | Kind | Raises | At | Proves |
|---|---|---|---|---|
| Double entry per transaction | trigger (deferred) | `P0001` | `commit` | invariant 6 |
| One currency per transaction | trigger (deferred) | `P0001` | `commit` | invariant 6 |
| An entry's currency is its account's | trigger | `P0001` | `statement` | invariant 15 — *omitted by the source list* |
| Entries immutable to `UPDATE` | trigger | `P0001` | `statement` | invariant 8 |
| Entries immutable to `TRUNCATE` | trigger (statement) | `P0001` | `statement` | invariant 8 |
| The balance has one writer | **privilege** | `42501` | `statement` | invariant 77 |
| Held never exceeds balance | check | `23514` | `statement` | invariant 9 |
| No voluntary overdraft | check | `23514` | `statement` | invariant 10 — *omitted by the source list* |
| Idempotency is unique per tenant | **unique index** | `23505` | `statement` | invariant 14 — *no proof existed until `unique-index` was added; see below* |
| Webhook idempotency per `(provider, event_id)` | **unique index** | `23505` | `statement` | invariant 79 |
| At most one primary identity per `(tenant, role)` | **unique index** (partial) | `23505` | `statement` | invariant 80 |
| Exactly one primary whenever a live identity exists | trigger (deferred) | `P0001` | `commit` | invariant 80 |
| The chain link is never absent | not-null | `23502` | `statement` | invariant 97 (`18` §3a) |
| Two links cannot share a position | unique-index | `23505` | `statement` | invariant 97 (`18` §3a) |
| A link cannot cite a predecessor that does not exist | foreign-key | `23503` | `statement` | invariant 97 (`18` §3a) |
| The chain cannot fork | unique-index | `23505` | `statement` | invariant 97 (`18` §3a) |
| Only position 1 may have no predecessor | check | `23514` | `statement` | invariant 97 (`18` §3a) |
| A movement kind is classified before it is used | foreign-key | `23503` | `statement` | invariant 115 (`21` §1) |
| No outbound movement while a covering scope is halted | trigger (deferred) | `P0001` | `commit` | invariant 116 (`21` §2.3) |
| The outbound window's value ceiling | check | `23514` | `statement` | invariant 117 (`21` §3.1) |
| The outbound window's count ceiling | check | `23514` | `statement` | invariant 117 (`21` §3.1) |
| A resume carries its evidence | trigger | `P0001` | `statement` | invariant 118 (`21` §2.5) |
| The resume evidence is write-once | trigger | `P0001` | `statement` | invariant 118 (`21` §2.5) |
| The encumbrance equals its open holds | trigger (deferred) | `P0001` | `commit` | invariant 119 (`21` §4.2) |
| A capture never exceeds its authorization | check | `23514` | `statement` | invariant 119 (`21` §4.1) |
| The cooling-off on a re-pointed destination | trigger | `P0001` | `statement` | invariant 120 (`21` §3.4) |
| A predecessor identity cannot be deleted | trigger | `P0001` | `statement` | invariant 120 (`21` §3.4) |
| `primary_since` is engine-written | trigger | `P0001` | `statement` | invariant 120 (`21` §3.4) |
| No voluntary debit below the external floor | check | `23514` | `statement` | invariant 121 (`22` §4.2) |
| Held never goes negative | check | `23514` | `statement` | invariant 122 (`22` §4.3) |
| Held never exceeds the voluntary available | check | `23514` | `statement` | invariant 122 (`22` §4.3) |
| Cumulative voluntary return never exceeds the capture | check | `23514` | `statement` | invariant 123 (`22` §4.6) |
| A commission is within the bound its rate implies | check | `23514` | `statement` | invariant 124 (`22` §1.3) |
| A commission rate is within its own range | check | `23514` | `statement` | invariant 124 (`22` §1.3) |
| The classification table is declaration-only | trigger | `42501` | `statement` | invariant 125 (`22` §4.4) |
| The captured amount is immutable once set | trigger | `P0001` | `statement` | invariant 126 (`22` §4.5) |
| A citation matches its declared return contribution | trigger | `P0001` | `statement` | invariant 130 (`22` §4.5) |
| A movement cannot cite itself | check | `23514` | `statement` | invariant 130 (`22` §4.5) |
| A return's root cannot cross a tenant | trigger | `P0001` | `statement` | invariant 130 (`22` §4.5) |
| An intent is cited by at most one transaction | unique-index | `23505` | `statement` | invariant 108 (`20` §2.2) |
| A transaction cites an intent of its own tenant and key | foreign-key | `23503` | `statement` | invariant 108 (`20` §2.2) |
| Two intents cannot share one key | unique-index | `23505` | `statement` | invariant 107 (`20` §2.2) |
| Two intents cannot claim one transaction | unique-index (partial) | `23505` | `statement` | invariant 108 (`20` §2.2) |
| An RLS `WITH CHECK` refuses a foreign scope | policy | `42501` | `statement` | invariant 91 (`17` §4.2) |

<!-- count:db-guarantee-proofs end -->

`raisesAt` is not decoration: it is what stops the double-entry spec being written wrong. **The debit alone
inside the transaction must pass, and the `COMMIT` must fail.** Without that in the type, someone reintroduces
`S1`. The two primary-identity rows are the same lesson twice over: at-most-one is an index that raises at the
statement, exactly-one is a deferred trigger that raises at the commit, and **swapping the primary is
legitimately two writes** — so a per-row rule would forbid the migration it exists to permit.

**And the fourth kind exposed a gap that was already there.** Adding `unique-index` for plurality made it
visible that **Invariant 14 — idempotency as database uniqueness scoped per tenant — had no proof at all**,
because the three original kinds had nowhere to put a unique constraint. It is the invariant this repo has
already shipped a bug against and migrated to fix (`0005`, `S7`/`T20`), and it was the one guarantee in the
table with nothing firing at it. Its row is added here rather than left for someone to notice later.

## B. `DOCTOR_CHECKS` — forty checks, fifteen of them scattered across eight documents before this table

Today the doctor carries an inline `interface CheckResult { name, status, message }` in `billing_doctor.ts`,
and what it checks is spread over 25 mentions in this corpus. **No single place says what the doctor
checks.** Single-sourced, following `MONEY_CRITICAL_MODULES` (`SR2`):

```ts
export interface DoctorCheckSpec {
  readonly id: `conto.${string}`
  readonly severity: 'error' | 'warn'
  /** `null` = always; otherwise only when the capability is enabled. */
  readonly capability: ContoCapability | null
  readonly runbook: RunbookAnchor
  /** Invariant 36 closed by type: no money read is ever routed to a replica. */
  readonly reads: 'primary'
  readonly threshold: keyof ContoOperationsConfig | null
}
export const DOCTOR_CHECKS: Record<DoctorCheckId, DoctorCheckSpec>
```

<!-- count:doctor-checks start -->

| Check | Severity | Capability | Threshold is host policy? |
|---|---|---|---|
| An externally-caused negative balance is flagged | warn | `ledger` | no |
| Document placement matches what was sealed | error | `documents` | no |
| Inert document tables under `placement: 'backoffice'` | warn | `documents` | no |
| `billing_customers` used as a raw table in the host's `app/` | warn | `ledger` | no |
| Age of the oldest immobile balance | warn | `marketplace` | **yes** |
| Distance between sealed checkpoints | warn | `ledger` | **yes** |
| Stubs declared but not published | error | — | no |
| Capability declared in config versus `adonis_schema` | error | — | no |
| Money tables outside the RLS policy | warn | `ledger` | no |
| `businessModel` recommendation computed from the data | warn | — | no |
| Age of the oldest unreconciled period, **per provider** | error | `usage` | **yes** |
| The balance-column grants are still revoked | error | `ledger` | no |
| A `(tenant, role)` with live identities and **no** primary | error | `ledger` | no |
| A configured provider with **zero** live identities | warn | — | no |
| A `draining` identity past the drain deadline | warn | `ledger` | **yes** |
| `conto.database_topology` (`17` §7) | error | `ledger` | no |
| `conto.balance_writer_tier` (`17` §7) | error | `ledger` | no |
| `conto.money_table_triggers_effective` (`17` §7) | error | `ledger` | no |
| `conto.platform_scope_collision` (`17` §7) | error | `ledger` | no |
| `conto.orphan_billing_subscriptions` (`17` §7) | error | `subscriptions` | no |
| `conto.ledger_chain_verify_age` (`18` §6) | error | `ledger` | **yes** |
| `conto.ledger_chain_full_walk_stale` (`18` §6) | warn | `ledger` | **yes** |
| `conto.ledger_chain_full_walk_overdue` (`18` §6) | error | `ledger` | **yes** |
| `conto.ledger_balance_refold` (`18` §7) | error | `ledger` | **yes** |
| `conto.ledger_chain_anchored` (`18` §7) | warn | `ledger` | **yes** |
| `conto.pg_type_parsers_intact` (`19` §3.4) | error | `ledger` | no |
| `conto.money_columns_domained` (`19` §2.2) | error | `ledger` | no |
| `conto.ai_price_book_exact` (`19` §1.3) | warn | `ledger` | no |
| `conto.tax_band_declared` (`19` §5.2) | warn | `documents` | no |
| `conto.intents_outcome_unknown` (`20` §2.3) | error | `ledger` | no |
| `conto.duplicate_occurrence_suspects` (`20` §1.4) | warn | `ledger` | **yes** |
| `conto.webhook_arbiter_index_present` (`20` §5.4) | error | `subscriptions` | no |
| `conto.superseded_events_rate` (`20` §4.5) | warn | `subscriptions` | **yes** |
| `conto.driver_protocol_review_due` (`20` §2.4) | warn | — | **yes** |
| `conto.intents_superseded_under_acknowledgement` (`20` §6) | warn | `ledger` | no |
| `conto.outbound_window_pressure` (`21` §3.5) | warn | `ledger` | **yes** |
| `conto.provider_authorization_blind` (`21` §5.3) | warn | — | no |
| `conto.account_open_holds` (`21` §4.2) | warn | `ledger` | **yes** |
| `conto.return_over_capture` (`22` §4.6) | error | `ledger` | no |
| `conto.engine_bindings_effective` (`23` §5.1) | error | `ledger` | no |

<!-- count:doctor-checks end -->

`reads: 'primary'` closed by type is invariant 36 held at compile time instead of by a scan. The four
thresholds live in `config.conto.operations`, each a `DEFAULT_*` / `MAX_*` pair in `constants.ts` asserted
with `assertBoundedInteger` — **no threshold is a literal in source** (`00-foundation.md` §5.8).

Three of the fifteen exist only because of plurality, and each answers a way it fails **quietly**: a
`(tenant, role)` with no primary means the next checkout has nowhere to go and finds out at the till; a
configured provider with no identities is a secret to rotate and an endpoint to defend with no revenue behind
it; and a `draining` identity past its deadline is a migration that stalled and that nobody is being billed
under. The per-provider reconciliation row replaces an aggregate that could show green while one provider had
not reconciled in a month.

## C. `COMMAND_GATES` — the nine circumstances, declarative

The corpus states a real problem: *a unit spec for a command can only assert metadata*, because a command's
module graph imports a logger that does `await app.booted(...)` and blows up outside an Ignitor. The way out
is to **make metadata enough**.

```ts
export type CommandOutcome = 'ok' | 'findings' | 'partial' | 'misconfigured'
export interface CommandGate {
  readonly destructive: boolean
  readonly movesMoney: boolean
  readonly lock: `conto.${string}` | null
  readonly batched: boolean
  readonly resumable: boolean
  readonly exitCodes: Readonly<Record<CommandOutcome, number>>
}
export const COMMAND_GATES: Record<ContoCommandName, CommandGate>
```

On the real ace mould, inventing nothing:

```ts
export default class ContoDoctor extends BaseCommand {
  static readonly commandName = 'tenant:conto:doctor'
  static readonly description = 'Diagnose conto wiring, money-table policy and reconciliation age'
  static readonly options: CommandOptions = { startApp: true }

  /** Gate metadata, readable by an architectural spec WITHOUT an Ignitor. */
  static readonly gate = {
    destructive: false,   // ⟹ the spec does NOT demand --dry-run (corrects item 65)
    movesMoney: false,    // ⟹ does not consult the outbound kill switch
    lock: null,           // read-only
    batched: false,
    resumable: false,
    exitCodes: { ok: 0, findings: 1, partial: 1, misconfigured: 2 },
  } as const satisfies CommandGate

  @flags.boolean({ flagName: 'json', default: false, description: 'Emit JSON' })
  declare json: boolean
}
```

Six of the nine circumstances become checkable **without booting the app**: `destructive: true` requires the
class to declare a `--dry-run` flag; `movesMoney: true` requires `lock !== null` and a kill-switch
consultation; `batched: true` requires a batch-size flag; `exitCodes.ok` can only be `0`; and a new command
with no `COMMAND_GATES` entry **does not compile**. The three behavioural ones — interrupted midway, zero
rows, ten million rows — stay in `examples/api/tests/@integration/e2e/`, which is where the corpus already
puts them.

## D. `GATE_IDS` — the seven that cannot be bought

```ts
export const GATE_IDS = [...] as const satisfies readonly GateSpec[]
export type GateId = (typeof GATE_IDS)[number]['id']
```

<!-- count:gate-ids start -->

| `GateId` | Anti-inert floor it reports |
|---|---|
| `error-code-coverage` | how many codes were collected against the union size |
| `guard-emission-matrix` | how many guards emitted, against the registry size |
| `db-guarantee-mutation` | how many mutations were injected, against `DB_GUARANTEE_PROOFS` |
| `scan-control-fixture` | how many files each scan walked |
| `dry-run-digest` | how many destructive commands were digested before and after |
| `chaos-spec-floor` | how many chaos specs actually executed, not merely matched |
| `doc-count-bidirectional` | how many prose numbers were compared against their table |
| `doctor-check-coverage` | how many doctor `spec` paths resolved, against `Object.keys(DOCTOR_CHECKS).length` (`23` §4 `L7`) |
| `invariant-ledger-coverage` | how many `INVARIANT_LEDGER` rows were read, against the invariant table's row count (`23` §4 `L1`, `L2`) |
| `corpus-file-claim` | how many corpus files were claimed by the documents table or a reasoned ignore row, with an empty read counting as failure (`23` §4 `L6`) |

<!-- count:gate-ids end -->

Each floor exists for one reason: **a gate that cannot say how much it looked at cannot say it looked.**

## E. `WAVE_GATES` — what must be green before merging

```ts
export type WaveId = 'R' | '0' | '1a' | '1b' | '2' | '3' | '4' | '5' | '6' | '7' | '8'
export interface WaveGate {
  readonly mustBeGreen: readonly GateId[]
  readonly reversibility: 'soft' | 'soft-with-caveat' | 'hard'
  readonly pointOfNoReturn: string | null
  readonly capability: ContoCapability | null
}
export const WAVE_GATES: Record<WaveId, WaveGate>
```

**Eleven rows, not nine:** the source list does not split wave 1, and the closure does — `1a` and `1b` have
different points of no return. `reversibility` and `pointOfNoReturn` **derive** from the sizing table in
`14-execution-plan.md` §5; a bidirectional spec stops the two tables diverging.

<!-- count:wave-gates start -->

| Wave | What must be green before merging | Reversibility | Point of no return |
|---|---|---|---|
| **R** | `configure` on an old host publishes **zero** and skips six; the nine command rows in core's `commands.json`; `--with=billing` still resolves | soft | — |
| **0** | `npm run check` (63 guards plus the new ones); `api-extractor` with no diff; the chaos tier in CI; `validate_config.ts` with one `fail()`; every registry guard with ≥1 emission; every scan with its control fixture | soft | — |
| **1a** | `UnitRate` and `applyRate` with their rounding golden; `partyTenantScope` with the first isolation spec; the identity backfill losing nothing | soft-with-caveat | switching `billing_customers` to a view |
| **1b** | Every `DB_GUARANTEE_PROOFS` row whose wave has landed is green with raw SQL and injected mutations, `42501` included; `MockContoDriver` with configurable capabilities; the RLS stub `0020` published | **hard** | **the first confirmed entry in production** |
| **2** | The `active → cancelling → ended` machine; a generic trial writing no commitment; published scopes exercised with two parties; the cycle anchor derived, never `DEFAULT CURRENT_DATE` | soft → hard | the first commitment with money |
| **3** | The usage rail on cumulative watermarks, never deltas; `settle` fail-open documented; `tenant:conto:usage:reconcile` with its age metric, at a cadence under 48 h | soft | — (additive: you stop reading it) |
| **4** | Proration at its edges (first day, last, a 28-day month, two changes in a cycle); discounts with a total order and their residue; a single-use promotion under concurrency; `UnitRate` never in an entry | soft | — (prices are data with validity) |
| **5** | A sealed document with its digest, rendered once; preview as a quote with validity and expiry; fiscal identity frozen; credit notes in their own sequence | **hard** | **the first number issued** |
| **6** | The wallet as a fold of entries; `wallet` versus `credit` withdrawability; auto-recharge as one more `Commitment` | **hard** | the first customer balance |
| **7** | Escrow released per purchase, never per balance; `authorize`/`capture`/`void` with `requires_action` as a state and **no** ledger entry; settlement finality per method; the vendor portal served from checkpoints | **hard** | **the first payout** |
| **8** | Five red-team rounds with findings closed at the root; the hostile suite on all seven extension surfaces; the 37-catastrophe catalogue green | soft | — |

<!-- count:wave-gates end -->

## F. Red team, `RT1`–`RT5`

Five rounds with the `money` lens as the principal one. Each finding goes through a refutation pass **biased
to `refuted=true`**, because an invented finding costs more than a missed one, and survivors are closed **at
the root**: the deliverable is not correcting the value, it is the gate that stops it bending again. What each
round hunts is in `14-execution-plan.md` §2.1.

The prefix is `RT` and not `R` because `R1`–`R19`, plus `R2b`, are the **risks**. Two vocabularies sharing one letter in
one document is the collision invariant 66 forbids; it is finding D6.

---

# The golden rule

> **A balance corrected by hand over a hash-chained ledger destroys the only evidence of what happened.**

That is why the runbook says **freeze, photograph, reconcile, never touch**. And it is why the outbound kill
switch exists: so the incident lasts hours rather than days, and so the evidence survives the panic.

---

## Fail postures

This document introduces no runtime path of its own; its postures are the ones it single-sources. The three
worth restating because they are the ones an operator meets first:

| Path | Posture | Where |
|---|---|---|
| Outbound money during an incident | **stoppable without stopping inbound** | item 62 |
| A destructive command with no verified `--dry-run` | **closed** — it does not ship | item 72 |
| A doctor check reading from a replica | **impossible by type** (`reads: 'primary'`) | §B |

## What this does not buy you

A checklist does not execute itself. Every item here is work someone still has to do; what the typed literals
buy is that a **forgotten** item becomes a compile error rather than a quiet omission.

And Part two is **specification, not code**. Today this document is the literals' only incarnation. Wave 0
builds them, and only then does "a new command with no `COMMAND_GATES` entry does not compile" become true
rather than intended.

## Blast radius

`WAVE_GATES` is the one with reach beyond this document: it derives from the sizing table in
`14-execution-plan.md` §5, and if the two drift, a wave merges without a gate someone believed was green. That
is what the bidirectional spec is for, and it is the same defect class as the count drift that produced
findings D7 and the last bomb in `15-maintenance-bombs.md`.

## Honesty bound

**Four of the source list's items were wrong and are corrected here in place** — 11 and 13 understate the
property tier, 54 calls a scan a trigger, 65 asks a read-only command for a `--dry-run`. The corrections are
marked inline rather than applied silently, because a checklist someone wrote and a checklist someone edited
without saying so are different documents.

**And two guarantees the source list omitted** — invariant 10 (no voluntary overdraft) and invariant 15 (an
entry's currency is its account's) — have proofs here. That the list could omit two database guarantees while
looking complete is the argument for `DB_GUARANTEE_PROOFS` being a total `Record` rather than a table someone
maintains by hand. A **third** omission surfaced later, and from a different direction: Invariant 14 had no
proof because the `kind` union had no member for a unique constraint. A total `Record` catches a missing
*row*; it cannot catch a missing *kind*, and that is the honest limit of this mechanism.

**Items 75–80 are newer than the rest and land differently.** The first seventy-four were validated against a
list someone wrote by hand; these six were derived from a decision (`U5`) taken after the split, so nothing
independent has checked them. They are written down at the same rigor and with less corroboration, and saying
which is which matters more than the tables looking uniform.
