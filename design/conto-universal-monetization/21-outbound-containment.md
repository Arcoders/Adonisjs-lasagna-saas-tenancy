# 21 Outbound containment: the switch, the ceiling, and the hold

> **Derived:** this document closes audited findings `F9`, `F32`, `F34`, `F35` and `F37`; it claims no range of
> the two source plans.

The corpus names an outbound kill switch as the containment control for every money incident, and the runbook
opens *"freeze outbound"*. Neither sentence is attached to anything. There is no invariant, no error code, no
doctor row, no gate and no wave requirement; the only named enforcement is a rule over `Record<ContoCommandName,
CommandGate>`, which reaches the nine ace commands and nothing else, and the only candidate seam on the service
path is `MovementRecipe.preflight?`, which `03-ledger-and-data.md` §1 declares optional and scopes to
*"preconditions that are **not** the engine's"*. An actuator wired to nothing is a runbook entry.

The other half is worse, because nothing points at it. Every outbound control the corpus does have is
**relative and per-movement** — invariant 26 (payout only against available), 44 (nothing released before
settlement is final), 50 (only withdrawable account types). A mis-parameterised `escrow.release` in a loop
satisfies all three on every single payout, reconciles perfectly against the provider, and leaves both operator
gauges reading zero, because they are reconciliation-shaped and a correctly-executed wrong payout reconciles.
The system is fully passive on outbound value. Nothing can ever tell an operator to reach for the switch that
does not work.

This document builds the detector, the actuator and the one state machine that can lose money without either
noticing: the hold, whose two terminal transitions can both commit today.

**The line the whole document is arranged around:** a bound tells you something is wrong, a switch stops it, and
they are different mechanisms with different lifetimes. The ceiling is engine-resident and unattended; the
switch is operator-held on the resume side and audited on both (§2.5 names the one automatic writer of the halt
side, which `18` §7 already decided). Neither substitutes for the other, and the corpus shipped only the second
one, in prose.

---

## 1. What "outbound" is, and why an enumeration in prose cannot answer it

`05-integrity-gaps.md` §R enumerates outbound as *"payouts and captures"*. That enumeration is wrong in both
directions. `refund.issue` is a `MovementKind` and it is money leaving the building; it is not in the list. A
capture takes a customer's money **in**, and it is. And `MovementKind` is open outward — `(string & {})` — so
any enumeration written down is stale the first time a host registers a kind.

Replace it with a facet the type system demands and the database carries.

**This document owns the table and the Record; `22-allocation-arithmetic.md` §4.4 consumes them.** The repair
round settled it: there is ONE `billing_movement_kinds` and ONE `Record<KnownMovementKind, MovementFacets>`
behind it, carrying every per-kind facet the bundle needs. This section adds `direction`; `22` §4.4 states and
reads the overdraft facet (`voluntary` vs `external`) and does not create a second table for it. Two tables
materialised from two Records, cross-checked by two boot functions and refusing an unknown kind two different
ways, is defect 6 wearing this document's own argument as a hat.

```ts
// src/ledger/movement_facets.ts
export type MovementDirection = 'inbound' | 'outbound' | 'internal'

export interface MovementFacets {
  /** Which way value crosses the platform boundary. Decides the CEILING and the SWITCH. */
  readonly direction: MovementDirection
  /** The overdraft class. Declared and read by `22` §4.4; carried here, not decided here. */
  readonly overdraftClass: OverdraftClass
  /** Whether the movement contributes to the returns fold. `22` §4.4 again. */
  readonly returnContribution: ReturnContribution
  /** Why, in a sentence a reviewer can disagree with. Non-empty, ≥ 20 characters. */
  readonly reason: string
}

export const MOVEMENT_FACETS: Record<KnownMovementKind, MovementFacets>
```

**One direction facet, not a direction plus a `haltable` boolean, and the earlier draft was wrong about this.**
That draft argued for two on the strength of the capture: a capture takes money *in*, so `direction` cannot stop
it, yet `05` §R was right to want it stopped. The argument is sound and the mechanism did not follow from it. In
the ten-row table below, `haltable` was identical to `direction === 'outbound'` on every row, because there is no
capture in `MovementKind` at all — a capture is a transition in `billing_payment_confirmations`, which `06` §3.2
declares *"**not a ledger movement**"*, and the gate of §2.3 sits on `billing_transactions`, which a capture never
writes. A column that has never once differed from a function of its neighbour is not a second answer; it is a
place for one to drift. It is deleted. Where `05` §R's capture half is actually closed is §5.4, and where it is
not is said there in as many words.

| Kind | `direction` | Why |
|---|---|---|
| `wallet.topup` | inbound | money arriving is never the thing to stop; the corpus's *"charges continue"* |
| `wallet.consume` | internal | between two of our own accounts; it crosses no boundary |
| `marketplace.purchase` | inbound | the charge half; the vendor's half is the release |
| `escrow.release` | outbound | value to a party outside the platform |
| `commission.charge` | internal | a transfer between platform accounts |
| `payout.request` | outbound | the canonical outbound movement |
| `refund.issue` | outbound | **money leaving, and absent from `05` §R's enumeration** |
| `reversal` | outbound | a reversal that returns money is outbound; one that returns a fee is not, so the recipe declares per kind, not per shape |
| `offline.receipt` | inbound | a receipt records money already arrived |
| `chargeback.absorb` | outbound | the money is already gone; the entry records the loss, and during an incident we want it recorded rather than halted — see the honesty bound |

**Compile tier.** `Record<KnownMovementKind, MovementFacets>` is total: a known kind with no facets does not
compile. That covers the library's own vocabulary and nothing else.

**Engine tier, for the vocabulary the compiler cannot see.** The Record is materialised into
`billing_movement_kinds (kind text PRIMARY KEY, direction text NOT NULL, overdraft_class text NOT NULL,
return_contribution text NOT NULL, declared_by text NOT NULL)` alongside the transactions table, and
`billing_transactions.kind` gains `REFERENCES billing_movement_kinds(kind)`. This is the same technique the
corpus already commits to for `NORMAL_BALANCE`, which `03-ledger-and-data.md` §1 describes as *"used by the
trigger (through the same table materialised in SQL)"* — consumed, not re-invented. The grant story for this table is
`17-database-trust-model.md` §2.2's: `REVOKE ALL` from the application role, then `GRANT SELECT` and nothing
else, which is the one place in that design where the positive allowlist is empty. It is cited here and not
restated. An earlier draft cited it to `22` §4.4, which had already handed roles to `17` during the repair
round, leaving three documents pointing away from a mechanism none of them wrote.

**The foreign key is the ONE refusal for an unclassified kind, and every other candidate is deleted.** A host
kind with no declared facets cannot have a transaction row at all: Postgres answers `23503` on constraint
`billing_transactions_kind_fkey`. The earlier draft raised a *synthetic* `23503` from plpgsql naming that same
constraint, and `22` §4.4 raised a `P0001 movement_kind_unclassified` from the entry trigger; both are gone. One
condition with three refusals is three things that can disagree, and in a design whose stated doctrine is
"discriminate by `constraint` name, not by code", a constraint name produced by two mechanisms with different
truth conditions is the worst of the three.

> **Executed on PostgreSQL 16.14** (throwaway schema, `GET STACKED DIAGNOSTICS`): inserting a transaction with
> `kind = 'vendor.bonus'` against a kinds table that does not carry it returns `SQLSTATE=23503
> CONSTRAINT=billing_transactions_kind_fkey`. The same foreign key also refuses `DELETE FROM
> billing_movement_kinds` for a kind that has transactions (`23503`, same constraint), so a kind cannot be
> silently declassified out from under its own history.

It goes **in the same stub as the transactions table**, under `11-migrations.md` §6's own granularity rule:
*group where partial application would be dangerous.* A transactions table with no kind vocabulary accepts any
string as a movement kind, which is the gap in miniature. (Ordinals are the integrator's; see §6.)

**Boot tier, both directions, through the function `22` §4.4 already names.**
`assertMovementClassificationInSync` compares `MOVEMENT_FACETS` plus the host registry against the table's rows
and refuses on any divergence, through the single `fail()` funnel: a kind in the Record with no row, a row with
no declaration, or a row whose `direction`, `overdraft_class` or `return_contribution` disagrees with its
declaration. It names the kind **and both values**, because "they disagree" sends an operator to read two files.
It carries `22` §4.4's **empty-table-is-a-violation floor** — modelled on
[`rls_boot_probe.ts:38-42,78-88`](packages/core/src/services/isolation/rls_boot_probe.ts#L38-L42) — because a
table that comes back empty from a restore passes an existence check and then makes every movement fail `23503`.
There is one function, not an `assertMovementFacets` beside it.

> **Control fixtures for the boot cross-check** (boot checks, so the fixtures are fixture apps, not source
> files). **Three**, one per divergence direction, and the third is the one the earlier draft was missing:
> (a) a fixture whose `billing_movement_kinds` carries `('wallet.topup', 'outbound', …)` against the Record's
> `'inbound'`; (b) a fixture with a row `('vendor.bonus', …)` the Record does not know; (c) a fixture whose table
> is **missing** the row for a kind the Record declares. Boot must refuse all three, naming `wallet.topup` with
> `outbound`/`inbound`, `vendor.bonus`, and the absent kind. (c) is the direction an inner join satisfies
> silently, and a fourth fixture — an empty table — must be refused by the floor rather than read as agreement.

---

## 2. The switch: engine-held state, read inside the same transaction as the debit

### 2.1 What it is not

The repo has two things that look like this and are neither.

`config.ai.tools.actionTools.enabled` ([tool_gate.ts:154](packages/ai/src/gateway/tool_gate.ts#L154)) is a real
kill switch with a real funnel — `assertActionAllowed` refuses every mutating tool with
`guard.ai_tool_action_disabled` before it can run. It is **config-tier**: flipping it is a deploy. For an AI
action that is right. For money it is not: an incident is measured in minutes and a deploy is measured in the
CI queue, and the one thing you cannot do while the books are wrong is ship code.

`CircuitBreakerService` ([circuit_breaker_service.ts](packages/core/src/services/circuit_breaker_service.ts)) is
automatic, failure-rate-driven, persisted in Redis with a one-hour TTL, and **self-heals through `HALF_OPEN`**.
A containment control that re-opens on a timer is an ungoverned resume with a scheduler. Neither is reused, and
saying so is the point: designing a second breaker would be defect 6.

### 2.2 The table, and why it is one table

```sql
-- 0049_create_billing_outbound_controls, capability `ledger` (see §6: ordinals are the integrator's)
CREATE TABLE backoffice.billing_outbound_controls (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scope_kind         text NOT NULL,                        -- 'platform' | 'tenant' | 'provider'
  tenant_id          uuid NOT NULL,                        -- scopeColumnValue(scope); the platform id for
                                                           -- the platform and provider scopes (17 §3)
  provider           text NOT NULL DEFAULT '',             -- '' except for the provider scope
  role               text NOT NULL DEFAULT '',             -- '' means every role
  currency           text NOT NULL DEFAULT '',             -- '' for the halt rows; a code for the bounds
  state              text NOT NULL DEFAULT 'open',         -- 'open' | 'halted'
  -- policy: what this scope may send when it is open
  window_seconds        integer NULL,
  value_ceiling_minor   bigint  NULL,
  count_ceiling         integer NULL,
  single_ceiling_minor  bigint  NULL,
  resume_ramp_bps       integer NULL,
  resume_ramp_until     timestamptz NULL,
  -- evidence: who, when, why. The audit reference is the WORM chain's REAL key (§2.5).
  halted_at              timestamptz NULL,
  halted_reason          text NULL,
  halted_audit_tenant_id uuid NULL,
  halted_audit_seq       bigint NULL,
  resumed_at             timestamptz NULL,
  resume_audit_tenant_id uuid NULL,
  resume_audit_seq       bigint NULL,
  CONSTRAINT billing_outbound_controls_scope_shape CHECK (
       (scope_kind = 'platform' AND tenant_id  = '<CONTO_PLATFORM_SCOPE_ID>' AND provider =  '')
    OR (scope_kind = 'tenant'   AND tenant_id <> '<CONTO_PLATFORM_SCOPE_ID>' AND provider =  '')
    OR (scope_kind = 'provider' AND tenant_id  = '<CONTO_PLATFORM_SCOPE_ID>' AND provider <> '')),
  CONSTRAINT billing_outbound_audit_pairs CHECK (
       (halted_audit_tenant_id IS NULL) = (halted_audit_seq IS NULL)
   AND (resume_audit_tenant_id IS NULL) = (resume_audit_seq IS NULL))
);
CREATE UNIQUE INDEX billing_outbound_controls_scope_uq
  ON backoffice.billing_outbound_controls (scope_kind, tenant_id, provider, role, currency);
CREATE INDEX billing_outbound_controls_halted_idx
  ON backoffice.billing_outbound_controls (scope_kind, tenant_id, provider) WHERE state = 'halted';
```

**`tenant_id` is `NOT NULL` and `scopeColumnValue` is its only writer.** `17-database-trust-model.md` §3
already decided this for the corpus: `partyTenantScope` is total and never null, `CONTO_PLATFORM_SCOPE_ID` is
the reserved `'00000000-0000-0000-0000-000000000000'`, `scopeColumnValue` is *"the ONLY writer of
`tenant_id`"*, and a boot probe covers the collision. An earlier draft of this table reintroduced the null that
decision abolished and then built an RLS argument on it; both are corrected here and in §6.

**Uniqueness has to be total over the scope key, and that is why the narrowing columns carry `''` rather than
`NULL`.** §2.2 leans on uniqueness twice — one boot upsert per scope needs an arbiter index, and "a bound is the
most specific" needs one row per specificity level — and neither has ground truth without it. A unique index
over nullable columns does not provide it, and `NULLS NOT DISTINCT` is PostgreSQL **15**, above the declared
14 floor. So `provider`, `role` and `currency` are `NOT NULL DEFAULT ''`, where `''` reads as *"every"*, and the
five-column index is a real key. The shape `CHECK` is what stops `''` from being used as a smuggled wildcard in
the wrong column.

> **Executed on PostgreSQL 16.14.** With nullable scope columns, two identical `('platform', NULL, NULL, NULL,
> NULL)` rows both inserted under a plain unique index over all five — the exact "two contradictory platform
> rows" hole — and `CREATE UNIQUE INDEX … NULLS NOT DISTINCT` then refused to build over the duplicate it had
> already let in. With the `''` sentinels, the second `('platform', <platform id>, '', '', '')` row is refused
> `23505 billing_outbound_controls_scope_uq`, a second `(platform, …, 'MAD')` bound likewise, while `(tenant,
> '', 'MAD')` and `(tenant, 'vendor', 'MAD')` coexist as different specificity levels, and a `'platform'` row
> carrying a real tenant id is refused `23514 billing_outbound_controls_scope_shape`.

**One table for the posture and the bound, because they answer one question:** what may this scope send right
now. Two tables would mean two boot upserts, two reads on the debit path and a third place for them to
disagree. The two halves resolve by **different rules**, and that is deliberate rather than sloppy:

- **A halt is the union.** Any covering scope halted halts the movement. `04-extension-and-adoption.md` §6.6
  already says it: *"an incident at one provider must not stop the other. 'All' is the union of the switches,
  never a separate concept."* A safety act composes by strictness.
- **A bound is the most specific.** `(tenant, role, currency)` overrides `(tenant, currency)` overrides
  `(platform, currency)`. A policy composes by specificity, because the narrower row is the more considered one.

**It is deliberately not append-only.** `ai_audit_checkpoints`
(`0003_create_ai_audit_checkpoints_table.stub:14-18`) states the distinction this borrows: *"Deliberately NOT
append-only (unlike `ai_audit_logs`): a checkpoint is UPSERTED forward."* Evidence tables are append-only;
position markers are not. The **evidence** of a flip lives in the WORM chain (§2.5), never in this row.

### 2.3 The gate, and why it sits on `billing_transactions`

```sql
CREATE OR REPLACE FUNCTION backoffice.conto_outbound_gate() RETURNS TRIGGER AS $$
DECLARE halted record;
BEGIN
  -- The kind's classification is not looked up defensively: the foreign key of §1 has
  -- already refused an unclassified kind, so the join cannot miss.
  IF (SELECT direction FROM backoffice.billing_movement_kinds WHERE kind = NEW.kind)
     IS DISTINCT FROM 'outbound' THEN
    RETURN NULL;
  END IF;
  IF NEW.provider IS NULL THEN
    RAISE EXCEPTION 'outbound movement % carries no provider attribution', NEW.kind
      USING ERRCODE = 'P0001', CONSTRAINT = 'billing_outbound_unattributed';
  END IF;
  SELECT scope_kind INTO halted FROM backoffice.billing_outbound_controls
   WHERE state = 'halted'
     AND (scope_kind = 'platform'
       OR (scope_kind = 'tenant'   AND tenant_id = NEW.tenant_id)
       OR (scope_kind = 'provider' AND provider  = NEW.provider))
   LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'outbound movement % refused: % scope halted', NEW.kind, halted.scope_kind
      USING ERRCODE = 'P0001', CONSTRAINT = 'billing_outbound_halted';
  END IF;
  RETURN NULL;
END; $$ LANGUAGE plpgsql;

CREATE CONSTRAINT TRIGGER conto_outbound_halt_gate
  AFTER INSERT ON backoffice.billing_transactions
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION backoffice.conto_outbound_gate();
```

**On `billing_transactions`, not on `billing_ledger_entries`.** A movement has one transaction row and two or
more entries, and only the transaction carries the kind. A trigger on entries would run twice per movement and
could not tell what kind of movement it was in.

**Deferred to `COMMIT`, and the earlier `BEFORE INSERT` was the design's own stated bug.** The fail-posture row
below says *"a preflight that passed and a `COMMIT` that lands after the halt are the same bug"* — and a
`BEFORE INSERT` trigger evaluates at `INSERT`, not at `COMMIT`, and takes no lock on the control row. A payout
inserted one millisecond before the halt commits five seconds after it, which is precisely the shape that
sentence condemns. `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` is the corpus's own answer for
invariants 6 and 80, and it is the right one here.

> **Executed on PostgreSQL 16.14, two concurrent sessions, `READ COMMITTED`.** Session A opened a transaction,
> inserted an outbound movement while every scope was open, and slept; session B committed a platform halt two
> seconds later; A then committed. Under the **deferred constraint trigger**, A's `COMMIT` was refused with
> `P0001 / billing_outbound_halted` and **zero rows landed**. With only the `BEFORE INSERT` gate on the same
> table and the same timing, A's `COMMIT` **succeeded** and the payout row was durable two seconds after the halt
> was live. The deferred trigger re-evaluates against a fresh snapshot at commit; the `BEFORE` trigger cannot.

**What the deferral costs, said plainly.** The refusal now arrives at `COMMIT` rather than at the statement, so
the service funnel of §2.4 — which consults the same state before it builds legs — is what gives the caller a
statement-time answer in the ordinary case, and the trigger is the backstop for the movement already in flight
when the halt lands. It also means the halt cannot be reported against a specific `INSERT`; it is reported
against the transaction, which is the unit that was actually refused.

**The null-provider refusal is not defensive noise.** A provider-scoped halt matches on
`provider = NEW.provider`; an outbound movement written with a null provider would be invisible to it. That is a
fail-open reachable by omission, and it is closed where the omission happens.

**Discrimination is by `constraint`, not by SQLSTATE.** `P0001` already carries three of the corpus's
guarantees, two of them on the same table, and `isPgError` is already typed
`e is { readonly code: string; readonly constraint?: string }` (`09-errors-and-types.md` `TS1`). The repo has
recorded this lesson once already: *"Whatever conto builds must discriminate by `constraint` name, not by
code."* No SQLSTATE is invented here, and — since the repair round — no constraint **name** is invented for a
second mechanism either.

**Cost, restated honestly.** The earlier draft said "two lookups per transaction row" and the real count on an
outbound movement is **four**: the foreign key's index probe on `billing_movement_kinds`, the deferred gate's
own read of the same row for `direction`, the halt probe behind the partial `state = 'halted'` index (empty in
the normal case), and the bucket write of §3.1. Two of those four are on every transaction, outbound or not;
the other two are outbound-only. A fifth — resolving the ceiling from `billing_outbound_controls` — happens
**once per window** and not per movement, and §3.1 says exactly how.

### 2.4 The service funnel ships too, and the reason both ship

The movement funnel consults the same state before it builds legs, so the operator-facing refusal is
`outbound_halted` with its guard and its `Retry-After`, and not a Postgres error surfacing through a mapper. The
trigger is the backstop for the day something reaches `INSERT` without passing the funnel.

This is the corpus's own doctrine about the config bounds, one level down:
[validate_config.ts:1085-1089](packages/ai/src/validate_config.ts#L1085-L1089) — *"Both exist on purpose and
they are not redundant."* The funnel gives the good message; the engine gives the guarantee.

### 2.5 Who may flip it, and how a resume is governed

One new ace command, `tenant:conto:outbound`, and it arrives with all six obligations rather than one line in an
honesty bound. It carries: its `COMMAND_GATES` entry (below); its row in core's `commands_documented.spec.ts`
inventory; its `commands.json` row; its docs page under `docs/reference/`; its entry in
`docs/.vitepress/config.ts`; and its exit-code row. It takes an advisory lock even though `movesMoney: false`,
because two concurrent flips on one scope are a lost update on the control row. `00-foundation.md` §5.4 already
rules on the cost: *"That is the system working, not an obstacle."*

```ts
static readonly gate = {
  destructive: true,    // ⟹ the spec demands --dry-run; the resume path is the destructive one
  movesMoney: false,    // ⟹ it consults no kill switch: it IS the kill switch
  lock: 'conto.outbound_control',
  batched: false,       // one scope per invocation, and §2.5's paragraph says why
  resumable: false,
  exitCodes: { ok: 0, findings: 1, partial: 1, misconfigured: 2 },
} as const satisfies CommandGate
```

`movesMoney: false` needs its sentence, because a reviewer will read the flag and object: the command moves no
money, and a command that consulted the switch it is turning off could never turn it back on.

**`batched: false` and `resumable: false` are decisions, and the earlier draft had copied the other pair.** A
flip writes at most one control row for one scope. Invariant 69's resumability spec and its mid-interruption
spec would have had no referent: there is no batch to resume into and no partial state to resume from. A command
that claims resumability it cannot demonstrate is a spec that passes by being unreachable.

`--reason` is required and floored at twenty characters, the same floor the guard allowlist already imposes and
for the same reason: twenty characters of nothing is still a choice someone had to type.

**The flip's evidence goes into the WORM chain, not into a movement recipe.** `F9` proposed a named recipe; a
recipe builds legs, and `TransactionBuilder` keeps `addEntry` private precisely so a single-legged transaction
cannot exist. A halt moves no money and has no legs. The row carries actions `conto:outbound:halt` and
`conto:outbound:resume`, with metadata carrying the scope, the reason digest, `current_user`,
`inet_client_addr()` and `application_name`.

**The seam is `chain_link.ts`, not `WormLedgerWriter`, and `18` §4 already ruled that.** An earlier draft here
appended through core's writer and cited its `/internal` export; `18-ledger-chain-and-verification.md` §4
settles the opposite — conto *"cannot consume the **writer**, because the writer owns a transaction and the
money transaction owns it instead"*, and what conto consumes is one tier lower: `chainChecksum`, `linkChain`
and `chainLockKey` from `packages/core/src/services/chain/chain_link.ts`. This document reverses nothing; it
consumes 18's seam and appends the flip's row under conto's own namespace and its own advisory-lock prefix.

**And the allowlist citation was simply wrong.** The earlier draft said
[`no_silent_guard_allowlist.ts:18-21`](packages/core/src/isthmus/no_silent_guard_allowlist.ts#L18-L21) "already
names conto as a future caller owing its own guard". Read at HEAD, that entry names *"(governance, AI)"* and
does not mention conto. The allowlist is parsed textually by `scripts/check-isthmus.mjs`, so conto's first
append owes **either** its own registered guard **or** its own allowlist row with its own written reason. It
owes a guard: `guard.conto_outbound_flip_unaudited`, emitted at the call site when the append fails, which is
the same contract crypto's shred already satisfies with `guard.crypto_shred_unaudited`.

**The audit reference is `(tenant_id, seq)`, because that is the chain's real key.** The earlier draft carried
bare `bigint` seq columns and then claimed the writer *"refuses to open a scope whose `resume_audit_seq` does
not resolve to a matching chain row"* — which resolves nothing, because `worm_ledger` is keyed
`UNIQUE(tenant_id, seq)` with `tenant_id NOT NULL`
([create_worm_ledger_table.stub:40](packages/core/stubs/migrations/create_worm_ledger_table.stub#L40)) and a
`seq` alone identifies no row. A resume citing seq 42 of an unrelated tenant's chain satisfied the check.

**Which tenant a platform- or provider-scope flip chains under: `scopeColumnValue(scope)`.** That is the same
funnel `17` §3 makes the only writer of `tenant_id`, so a platform or provider flip chains under
`CONTO_PLATFORM_SCOPE_ID` and a tenant flip under its own tenant. Every scope now has a chain to live in, and
the control row's `(audit_tenant_id, audit_seq)` pair is resolvable against a real key.

> **Executed on PostgreSQL 16.14.** Against a `worm_ledger`-shaped table holding
> `(<platform id>, 42, 'conto:outbound:resume')`, a resume citing `(<platform id>, 99)` is refused
> `P0001 / billing_outbound_resume_audited`; a resume citing `(<some other tenant>, 42)` — the case the bare
> `bigint` accepted — is refused with the same constraint; and a resume citing `(<platform id>, 42)` succeeds.

**The ordering is asymmetric, and the asymmetry is the interlock.** A halt writes the row first and audits
after: halting is the safe act and an unaudited halt is an annoyance, while a halt that did not happen because
its audit failed is the incident continuing. A **resume** audits first and flips after, exactly as the crypto
shred appends `PENDING` before it destroys anything: evidence precedes the dangerous direction.

**And the interlock is a transition trigger, because a per-row `CHECK` cannot hold a transition.** The earlier
draft's `CHECK (state = 'halted' OR halted_at IS NULL OR resume_audit_seq IS NOT NULL)` is a predicate over
three columns the same writer controls, and `UPDATE … SET state='open', halted_at=NULL` satisfies it. It is
replaced by `conto_outbound_control_evidence`, a `BEFORE UPDATE` trigger — the shape the WORM ledger itself
chose because it *"fires on every UPDATE/DELETE regardless of role (unlike REVOKE, which the table owner
bypasses)"*
([create_worm_ledger_table.stub:44-48](packages/core/stubs/migrations/create_worm_ledger_table.stub#L44-L48)).
It refuses two things a `CHECK` cannot see, because both are about `OLD`:

- clearing `halted_at` once set — `P0001`, constraint `billing_outbound_evidence_monotone`;
- a `halted → open` transition whose `(resume_audit_tenant_id, resume_audit_seq)` does not resolve to a chain
  row whose `action` is `conto:outbound:resume` and whose `tenant_id` is this row's `scopeColumnValue` —
  `P0001`, constraint `billing_outbound_resume_audited`.

> **Executed on PostgreSQL 16.14.** `UPDATE … SET state='open', halted_at=NULL` — the one-statement bypass —
> is refused `P0001 / billing_outbound_evidence_monotone`. The three resume cases above behave as stated. After
> a legitimate resume the row reads `state='open'` with `halted_at` still populated: the evidence of the halt
> survives the resume, which is the whole point of making the column write-once.

**Above that, the grant.** `state`, `halted_at`, `resumed_at` and the two audit pairs are revoked from the
application role, and the only writer is `conto_outbound_set_state(...)`, `SECURITY DEFINER`. A deploy cannot
resume. A service bug cannot resume. A rollback of the config cannot resume. The application role attempting it
gets `42501`.

**Who else may flip it: the refold, and `18` §3 already committed to that.** The switch is described here as
operator-held, and one non-operator writer exists by prior decision:
`18-ledger-chain-and-verification.md` §7 rules that *"Drift **does** engage the outbound kill switch, where a
chain break does not … payouts and captures stop."* That writer gets the same seat as the operator and no
special case: it calls `conto_outbound_set_state` with scope `platform`, `--reason` supplied as the drift
finding's own digest, and its audit row's action is `conto:outbound:halt` with metadata naming the refold that
produced it. It engages only; **nothing auto-resumes**, which is the asymmetry §2.1 refuses `CircuitBreakerService`
for. So "operator-held" is precise about the *resume* direction and imprecise about the halt direction, and this
paragraph is the correction.

> **Tier honesty, and the topology qualifier the corpus now requires.** The grant paragraph is engine-tier
> **only under the `two-role` topology**, and only if invariant 77's construction lands — the role name in host
> config, a second Lucid connection, the `SECURITY DEFINER` writer and the doctor check that the grant is still
> revoked. `17` §1.2 sets `topology` to **`two-role` by default** and refuses boot with
> `database_topology_unsafe` when the probe disagrees; `single-role` is the acknowledged relaxation, not the
> default, and an earlier draft of this blockquote had that backwards. Under a `single-role` host the
> application **is** the owner, so the `REVOKE` has no one to revoke from and that whole paragraph is
> service-tier there. The repo today has **zero** `REVOKE`, **zero** `SECURITY DEFINER` and no place in config
> to name a role. Invariant 77 already owes all of that; this consumes it and adds nothing. What does **not**
> depend on 77 or on the topology is the `conto_outbound_control_evidence` trigger, which fires regardless of
> role — so the degraded posture is the service tier plus a transition trigger that a table owner can only
> escape by dropping it, which is what `17` §2.4's trigger-state doctor row exists to notice, reading
> `tgenabled IN ('O','A')`. It is `17`'s row and not `18`'s: `18` §7 withdrew its own
> `conto.money_table_triggers_armed` during the repair round on the ruling that one question gets one predicate
> and one home, and the home is `17`. `IN ('O','A')` rather than `<> 'D'` matters here specifically, because
> `ALTER TABLE ... ENABLE REPLICA TRIGGER` leaves the evidence trigger listed, not disabled, and not firing.

### 2.6 What happens to outbound requested while the halt is on

**It is refused, not queued.** A queue of withheld payouts is the liquidity burst `F9` describes, and the burst
is worse than the refusal: it releases days of movements at once against balances and settlement-finality
windows computed days earlier.

Refusing is safe here for a structural reason that is worth stating, because it is the whole payoff of invariant
30. **The idempotency key is derived by the recipe from the business inputs, with no clock and no randomness.**
So a payout refused at 02:00 and re-requested at 09:00 derives the *same* key, and the database uniqueness on
`(tenant_id, idempotency_key)` makes the retry idempotent by construction. Nothing needs to remember the
refused request, because the caller can reproduce it exactly.

**The drain is the ceiling, reused, not a second mechanism.** A resume may declare `resume_ramp_bps` and
`resume_ramp_until`: while the ramp is live, a bucket opens with `value_ceiling_minor` scaled by the ramp in
basis points — integer arithmetic in bps, never a float sharing a column with an amount (invariant 58). Resuming
at 2,000 bps for six hours means the first six hours cannot exceed a fifth of the normal ceiling, enforced by
the same `CHECK` that enforces everything else. One mechanism, two uses; and an operator who resumes at full
throttle has to type the number that says so.

**And the resume must rewrite the buckets that are already open, or the ramp does nothing for up to a window.**
The ceiling is stamped on the bucket at open (§3.2) while the ramp lives on the control row, so a resume at
09:00 into a window opened at 08:01 would leave that bucket running at the **full** ceiling for fifty-nine
minutes — which is the liquidity burst §2.6 exists to prevent, arriving through the mechanism that was supposed
to prevent it. So `conto_outbound_set_state`, in the same transaction as the flip, issues:

```sql
UPDATE backoffice.billing_outbound_windows
   SET ceiling_minor = GREATEST(value_minor, ceiling_minor * $ramp_bps / 10000)
 WHERE window_start + make_interval(secs => window_seconds) > now()
   AND ceiling_minor IS NOT NULL          -- an unbounded bucket stays unbounded; see below
   AND <the resumed scope covers this bucket's (tenant_id, role, currency)>;
```

The `GREATEST` is not decoration. A bucket that has already spent more than the ramped ceiling would fail its
own `CHECK` on the rewrite, and the resume would be refused by the arithmetic it was trying to apply. Clamping
at what is already spent means the ramp's effect on a part-spent window is to refuse **everything further in
it**, which is the correct behaviour and is stronger than scaling.

**`ceiling_minor IS NOT NULL` is the whole repair of a cross-product neither half saw.** §3.1 made
`ceiling_minor` nullable so that `NULL` means unbounded under `acknowledgeUnboundedOutbound`, and this section
added the `GREATEST` clamp; each is right alone. **PostgreSQL's `GREATEST` ignores `NULL`s**, so
`GREATEST(800000, NULL)` is `800000`, not `NULL`. Without the guard, the first ramped resume silently converts
an acknowledged host's open bucket from unbounded to hard-capped at whatever it had already spent, and the very
next outbound movement into that window is refused `23514 / billing_outbound_window_value_ceiling`. That
directly contradicts §3.5's *"the acknowledgement drops exactly the bound it names and no other"*: the operator
opted out of the ceiling and the resume path put one back, lower than any ceiling they would have chosen.

> **Executed on PostgreSQL 14.24, the corpus floor.** `GREATEST(800000, NULL)` returns `800000` and
> `LEAST(800000, NULL)` returns `800000`: both ignore the `NULL` rather than propagating it, which is the
> opposite of an arithmetic operator's behaviour and is why this reads as safe.
>
> **Executed on PostgreSQL 16.14.** On a bucket at `value_minor = 800000` of `ceiling_minor = 1000000`, the
> naive `SET ceiling_minor = ceiling_minor * 2000 / 10000` is refused `23514 /
> billing_outbound_window_value_ceiling`. With the `GREATEST` clamp the rewrite succeeds at `ceiling_minor =
> 800000`, and the very next outbound movement into that window is refused `23514` on the same constraint — the
> ramp bites inside the current window rather than at the next boundary. The `ON CONFLICT … DO UPDATE` of §3.1
> never touches `ceiling_minor`, so the ramped value survives every subsequent movement in that bucket
> (verified: the ceiling read back `800000` after a conflicting insert carrying `1000000` in its `VALUES`).

**And the statement above is inert for the platform scope unless the windows table gets the additive policy
too, which is the scope a money incident actually halts.** §6 puts `billing_outbound_windows` under RLS and
says it *"takes 17's standard policy unchanged"*, whose `USING` is tenant-match-only; the additive
`TO <conto owner role> USING (true)` policy is given to `billing_outbound_controls` alone.
`conto_outbound_set_state` is `SECURITY DEFINER`, so it runs as the owner, and `FORCE ROW LEVEL SECURITY`
subjects the owner to the policy. Under the ace-command posture, which sets no tenant GUC, this `UPDATE`
therefore matches **zero rows, silently, with no error**; with a GUC set to one tenant it rewrites that
tenant's buckets and leaves every other tenant's at the full ceiling.

§6 derives exactly this failure for the controls table and then misses it for the windows table, and the
windows failure is the worse of the two because it is silent where the controls failure is `42501`. So the
windows table takes the additive policy as well:

```sql
-- Same shape, same reason: the SECURITY DEFINER resume runs as the owner, and FORCE binds the owner.
CREATE POLICY conto_outbound_window_writer ON <schema>."billing_outbound_windows"
  TO <conto owner role> USING (true) WITH CHECK (true);
```

The cost is the one §6 already accepts for the controls table and it is stated the same way: the owner role
gets a scope-blind write path to the windows table, reachable by an app-role session only through
`conto_outbound_set_state`. A resume that quietly ramps nothing is worse, because the operator has typed the
number that says they are throttling and the database has agreed and done nothing.

---

## 3. The ceiling: a bound, not a score

`00-foundation.md` §4 puts *"fraud risk scoring (undecidable without a corpus)"* out of scope, and that
exclusion is not reopened here. A ceiling needs no corpus, no history and no model: it is a number a host
declares, of exactly the shape the corpus already mandates for every other bound. What follows refuses; it does
not judge.

### 3.1 The bucket

```sql
CREATE TABLE backoffice.billing_outbound_windows (
  tenant_id      uuid NOT NULL,
  role           text NOT NULL,
  currency       text NOT NULL,
  window_seconds integer NOT NULL,
  window_start   timestamptz NOT NULL,
  value_minor    bigint NOT NULL DEFAULT 0,
  largest_minor  bigint NOT NULL DEFAULT 0,
  movement_count integer NOT NULL DEFAULT 0,
  ceiling_minor  bigint NULL,        -- NULL means unbounded: see the acknowledgement below
  ceiling_count  integer NOT NULL,
  single_minor   bigint NULL,        -- NULL means unbounded
  PRIMARY KEY (tenant_id, role, currency, window_seconds, window_start),
  CONSTRAINT billing_outbound_window_value_ceiling  CHECK (value_minor    <= ceiling_minor),
  CONSTRAINT billing_outbound_window_count_ceiling  CHECK (movement_count <= ceiling_count),
  CONSTRAINT billing_outbound_single_ceiling        CHECK (largest_minor  <= single_minor)
);
```

An `AFTER INSERT` trigger on `billing_transactions`, for `direction = 'outbound'` only, runs a fast path and a
slow path, and which one runs is what makes "stamped at open" literally true:

```sql
-- FAST PATH: the bucket exists. One UPDATE. No read of billing_outbound_controls at all.
UPDATE backoffice.billing_outbound_windows
   SET value_minor    = value_minor + NEW.amount_minor,
       largest_minor  = GREATEST(largest_minor, NEW.amount_minor),
       movement_count = movement_count + 1
 WHERE tenant_id = NEW.tenant_id AND role = NEW.role AND currency = NEW.currency
   AND window_seconds = $w AND window_start = $start;

IF NOT FOUND THEN
  -- SLOW PATH, once per window: resolve the bound by specificity, then open the bucket.
  --   (tenant, role, currency) → (tenant, '', currency) → (platform, role, currency) → (platform, '', currency)
  -- ORDER BY (tenant_id <> platform) DESC, (role <> '') DESC LIMIT 1, over billing_outbound_controls.
  INSERT INTO backoffice.billing_outbound_windows AS w (…, value_minor, largest_minor, movement_count,
                                                        ceiling_minor, ceiling_count, single_minor)
  VALUES (…, NEW.amount_minor, NEW.amount_minor, 1, $resolved_ceiling, $resolved_count, $resolved_single)
  ON CONFLICT (tenant_id, role, currency, window_seconds, window_start) DO UPDATE
     SET value_minor    = w.value_minor + EXCLUDED.value_minor,
         largest_minor  = GREATEST(w.largest_minor, EXCLUDED.value_minor),
         movement_count = w.movement_count + 1;
END IF;
```

**Where `$resolved_ceiling`, `$resolved_count` and `$resolved_single` come from, which the earlier draft never
said.** They are resolved from `billing_outbound_controls` by the specificity rule §2.2 already declares, and
the resolution runs **only on the slow path**. An earlier draft put them in the `VALUES` list of an
unconditional `INSERT … ON CONFLICT`, which evaluates them on every outbound movement — the third hot-path
lookup §3.2 claims the design avoids. The `UPDATE`-then-`INSERT` split is what makes the claim true rather than
aspirational, and it costs nothing: the `DO UPDATE` arm still handles two sessions opening the same bucket at
once.

> **Executed on PostgreSQL 16.14.** The `UPDATE`-first shape reports "opened the bucket" on the first movement
> of a window and "fast path, no controls read" on the second, and the value ceiling still fires as
> `23514 / billing_outbound_window_value_ceiling` **on the fast path** — the `CHECK` is on the row, so it does
> not care which statement moved it.

**The accounting is a trigger and not the funnel's job**, so no caller can forget to count. `INSERT … ON
CONFLICT DO UPDATE` is PostgreSQL 9.5; nothing here needs `MERGE`, which is 15 and above the declared floor.
The `CHECK`s re-evaluate on every `UPDATE` of the row, so the ceiling fires as `23514` inside the debit's own
transaction and takes the whole movement with it. Three ceilings, three constraint names.

**`largest_minor` is how a single-movement maximum lives in a table of aggregates.** Without it the per-window
ceiling subsumes the per-movement one and a single payout of the entire window allowance passes.

**What the ceilings resolve to under `acknowledgeUnboundedOutbound: true`, and why the columns are nullable.**
Under the acknowledgement there is no value ceiling to stamp. With the columns `NOT NULL` — as an earlier draft
had them — the escape hatch would make **every outbound movement fail `23502`** on the bucket insert: an opt-out
that halts outbound entirely is not an opt-out. So `ceiling_minor` and `single_minor` are nullable and `NULL`
means unbounded, which needs no special case anywhere: a `CHECK` whose comparison involves `NULL` evaluates to
`UNKNOWN`, and `UNKNOWN` satisfies a `CHECK`. `ceiling_count` stays `NOT NULL` because §3.3 keeps a count
ceiling required.

> **Executed on PostgreSQL 16.14.** A bucket row with `ceiling_minor = NULL` accepted `value_minor =
> 9223372036854775807` without complaint, while `movement_count` over its still-`NOT NULL` `ceiling_count` was
> refused `23514 / billing_outbound_window_count_ceiling` on the same row — so the acknowledgement drops exactly
> the bound it names and no other. On the same table with `ceiling_minor` re-declared `NOT NULL`, an insert that
> supplies no ceiling is refused `23502`, which is the failure the earlier draft shipped.

### 3.2 The four decisions inside that table

**Per currency, because D6 leaves no choice.** A ceiling that summed MAD and EUR would be exactly the
cross-currency aggregation the doctrine refuses rather than estimates. A host with two currencies declares two
ceilings, and there is no "total outbound" number anywhere in this design.

**Per `(tenant, role)`, because that is already the outbound axis.** Invariant 3: *"outbound by (tenant,
role)"*. Reusing it means the ceiling and the destination are keyed the same way.

**A tumbling bucket, not a rolling window, and the cost is stated.** A true rolling window requires scanning the
movement history inside the debit transaction: O(n) on the money path, and impossible as a `CHECK`. A tumbling
bucket is O(1) and holds in the engine. Its cost is real — an adversary who knows the boundary can spend the
allowance twice across it — and it is bought back by declaring **more than one window**: `config.conto.outbound.windows`
is a list, and a burst straddling the short window's boundary is not straddling the long one's at the same
instant. Two windows is the default posture; each writes its own bucket row in the same transaction.

**The ceiling is stamped on the bucket at open, not read live — and §3.1's `UPDATE`-first shape is what makes
that a fact rather than a phrase.** A `CHECK` cannot read config, and a trigger that resolved the bound per
movement would be the extra hot-path lookup this paragraph claims to avoid; the fast path does not read
`billing_outbound_controls` at all. The consequence is honest and must be said: **a ceiling change takes effect
at the next window boundary.** That is acceptable precisely because the switch exists — the ceiling is the
tripwire and the switch is the actuator, and an operator who needs an immediate effect reaches for the actuator.

**The one exception, and it is deliberate: a resume rewrites open buckets.** §2.6's ramp cannot wait for the
next boundary, because the burst it exists to prevent happens in the window that is already open. So
`conto_outbound_set_state` scales the live buckets in the same transaction as the flip, clamped at what is
already spent, and that is the only writer of `ceiling_minor` after open. A rule with one exception, named, is
better than a rule the resume path quietly breaks.

### 3.3 Where the numbers come from, and the four that have no default

`config.conto.outbound`:

| Key | Shape | Default / max |
|---|---|---|
| `windows[].seconds` | integer | `DEFAULT_OUTBOUND_WINDOW_SECONDS` 3600 / `MAX_OUTBOUND_WINDOW_SECONDS` 2 592 000 |
| `windows[].countCeiling` | integer | **no default — required** / `MAX_OUTBOUND_WINDOW_COUNT` 1 000 000 |
| `windows` length | array | `MAX_OUTBOUND_WINDOWS` 4 |
| `ceilings[currency].window` | **decimal string** | **no default — required** |
| `ceilings[currency].singleMovement` | **decimal string** | **no default — required** |
| `identityCoolingOffSeconds` | integer, 0 legal | **no default — required** / `MAX_…` 2 592 000 |
| `resumeRampBps` / `resumeRampSeconds` | integer | **no default — typed at the resume** / maxima 10 000 and 604 800 |
| `acknowledgeUnboundedOutbound` | boolean | `false` |

**Four numbers have no default, and the earlier draft was inconsistent about why.** It argued the value
ceiling has none because *"a default of 10,000 is a business decision in a currency the library does not
know"* — and then shipped `DEFAULT_OUTBOUND_WINDOW_COUNT` 500, `DEFAULT_OUTBOUND_IDENTITY_COOLING_OFF_SECONDS`
3600 and `DEFAULT_OUTBOUND_RESUME_RAMP_BPS` 2000, all default-**on** and all refusing money movement. The
currency is not what makes a number a business decision. "500 payouts an hour" is a claim about the host's
volume: a host doing 600 has its legitimate payouts refused with `23514` on day one and a host doing ten is
unbounded in practice. "No payout for an hour after the destination changed" is a customer-facing policy the
host never asked for and cannot see is on. And the drain rate after a money incident is the most
business-specific number in the document — §2.6 spends a paragraph on why an operator must type it, and a
default is precisely the thing that means they do not.

So the rule is applied evenly: **every number that refuses a movement is host-declared, and every number that
bounds a declared one keeps its `MAX_*`.** `windows[].seconds` keeps a default because an hour is a unit of
observation, not a refusal — it changes when the bucket rolls, never whether a payout is allowed. The ramp keeps
no default at all: it is typed at the resume, as an argument, which is where §2.6 already says the decision
belongs.

**`MAX_OUTBOUND_WINDOWS` is a bound on a list the host declares, and it needs its derivation.** Four is not a
policy about the host's risk; it is the point at which the per-movement cost of the ceiling stops being
constant, because each declared window is one more bucket row written in the debit's transaction. The number is
the count at which the slow path's resolution — once per window per key — is still amortised to nothing against
the fast path. State it that way in `constants.ts` or drop the cap; a cap on the mitigation §3.2 sells with no
stated derivation is a literal, not a bound.

**The escape is the paired acknowledgement `00-foundation.md` §5.11 already prescribes:**
`acknowledgeUnboundedOutbound: true` runs with no value ceiling and lights a permanent doctor row, exactly like
`acknowledgeUnscopedRetrieval`. It does **not** cover the count ceiling or the cooling-off, which stay required,
and §3.5 says what it does to the third gauge.

**And they never pass through `assertBoundedInteger`.** A money bound enters as a decimal **string** and is
validated by `parseDecimal` against the currency's declared minor-unit scale (D5: *"in from a string or an
integer"*). The `DEFAULT_*`/`MAX_*` pairs cover the dimensionless knobs — seconds, counts, basis points — which
is where that helper belongs.

### 3.4 The cooling-off, which is what "first-seen destination" actually reduces to

`F32` lists the absence of a first-seen-destination check. Most of that gap is already closed by mechanisms this
document must not duplicate: Invariant 50 restricts payouts to withdrawable account types, invariants 3 and 73
resolve the destination to the `(tenant, role)` identity whose `routing_state` is `primary`, and invariant 80
holds "at most one primary, and exactly one whenever a live identity exists" in the engine. The destination is
not free-form. What is unbounded is the **recency of a change** to it — the account-takeover shape, where the
payout destination is re-pointed and drained in the same session.

Same trigger, one more clause: an outbound movement is refused when the resolving identity's `primary_since` is
inside `identityCoolingOffSeconds` **and** the `(tenant, role)` pair has another identity row. The second
condition is what keeps a brand-new vendor's first payout working: a first primary has no predecessor to have
been re-pointed from. `billing_provider_identities` gains `primary_since timestamptz NOT NULL` in its own
unshipped stub, so this is a column and not a migration.

**Two mechanisms this needs that an earlier draft asserted as facts about the design rather than building.**

- **`primary_since` has a writer.** A column with no writer is a column that keeps whatever it was seeded with,
  so a re-point that leaves the old timestamp makes the cooling-off never fire — restoring the column is not
  restoring the fact. `conto_identity_primary_since`, a `BEFORE UPDATE` trigger on
  `billing_provider_identities`, sets `NEW.primary_since = now()` on any transition into
  `routing_state = 'primary'` and refuses any statement that sets it by hand while the state is unchanged
  (`P0001`, constraint `billing_identity_primary_since_engine_written`). Invariant 80 already holds "at most one
  primary" in the engine; this is the timestamp of the transition 80 already governs, written where 80 is.
- **The predecessor cannot be deleted.** The draft defended its second condition with *"nothing is deleted in
  this design, so the predecessor is still there to be found"*, and named no delete trigger, no
  `ON DELETE RESTRICT` and no revoked `DELETE`. An attacker who re-points the destination and removes the
  predecessor row makes the second condition false and the control answers "allowed" — the control's own
  bypass, one statement long. `billing_provider_identities` gets the append-only pattern's `BEFORE DELETE`
  trigger raising `P0001` on constraint `billing_identity_no_delete`, with retirement expressed as a
  `routing_state`, not an absence. That is the same argument the WORM ledger makes for its own deletes and the
  same one `03` makes for the ledger: a row that recorded a decision about someone's money is not deleted, it is
  superseded.

Constraint name `billing_outbound_identity_cooling_off`, `P0001`, at the statement.

**Both triggers land on a table this document does not own, and the whole trigger set is enumerated in `17`.**
`17-database-trust-model.md` §5 already puts a `BEFORE INSERT` trigger on `billing_provider_identities` to fill
`party_id`, `role` and `routing_state` when they arrive `NULL`. Adding a `BEFORE UPDATE` and a `BEFORE DELETE`
from here gives the table three triggers from two documents on three different events, which collide over
nothing and are therefore exactly the kind of thing neither document notices. `17` §5 carries the enumeration,
because `17` owns the table's trust model and its trigger-state doctor row has to know the full set to assert
over. It also names the gap the set does not cover, a `TRUNCATE` that no per-row trigger sees.

### 3.5 The third gauge

The corpus's two operator gauges — total unreconciled value, and the age of the oldest unreconciled transaction
— are both reconciliation-shaped, which is why a correctly-executed wrong payout is invisible to both. The third
gauge is **outbound value in the open window per `(tenant, role, currency)` against its ceiling**, in basis
points, and it is the only one that can be alarming while everything reconciles.

Its doctor row warns above `outboundWindowAlertBps` (host policy, `config.conto.operations`), which is what
finally makes the runbook's *"freeze outbound"* an instruction someone can be told to follow, rather than one
they think of afterwards.

**And it survives `acknowledgeUnboundedOutbound`, because the opt-out must not remove the detector.** A ratio
against a `NULL` ceiling has no denominator, so an acknowledged host would silently lose the one alarm this
document builds — and `F32`'s actual finding was the missing *detector*, not the missing bound. The gauge is
therefore two numbers, not one: **the ratio** where a ceiling exists, and **the absolute outbound value and
count in the open window per `(tenant, role, currency)`** always. Under the acknowledgement the doctor row
reports the absolute figures at `warn` with no threshold, next to the permanent acknowledgement row, saying in
as many words that this host declined the bound and therefore gets the number without a verdict on it. Losing
the bound is the host's decision; losing the ability to see is not on offer.

> **Injected mutations.** As raw SQL, outside the ORM, against the bucket row directly:
> `UPDATE … SET value_minor = ceiling_minor + 1` → `23514` / `billing_outbound_window_value_ceiling`;
> `SET movement_count = ceiling_count + 1` → `23514` / `…_count_ceiling`;
> `SET largest_minor = single_minor + 1` → `23514` / `…_single_ceiling`. Each at the statement.

---

## 4. The hold: two terminal outcomes that can both commit

`billing_account_holds` is created by `0014` in wave 1b and `held_balance` is maintained by the single writer,
while `authorize`/`capture`/`void` do not arrive until wave 7. Across that gap the corpus declares exactly two
hold-adjacent guarantees — `held <= balance` and no voluntary overdraft — and **neither bounds a double
release.** `held <= balance` still holds with a negative `held`; the overdraft `CHECK` is on available
(`balance − held`), which a negative `held` *inflates* rather than violates. So a 5,000 deposit captured for
1,200 at the moment the return desk voids it releases the hold twice, both movements are well-formed
double-entry transactions, the deferred trigger passes, and invariant 26 then checks an available figure that is
wrong.

And the corpus's after-the-fact net cannot see it either: a hold is *"**not** a ledger movement"*
(`15-maintenance-bombs.md` `U4`), so `held_balance` is not reconstructible from the entry stream and the
digest-sealed checkpoint refold never touches it.

### 4.1 The state machine, in `0014`

```ts
export const HOLD_STATES: Record<HoldState, { terminal: boolean; releasesHeld: boolean }> = {
  authorized: { terminal: false, releasesHeld: false },
  captured:   { terminal: true,  releasesHeld: true  },
  voided:     { terminal: true,  releasesHeld: true  },
  expired:    { terminal: true,  releasesHeld: true  },
}
```

`CHECK (state IN ('authorized','captured','voided','expired'))` in the DDL rather than a lookup table with a
foreign key — and the asymmetry with §1 is the point. `MovementKind` is open outward, so its vocabulary must
live in a table a host can add to; `HoldState` is closed inward, because a host does not invent a way for a
hold to end. Closed vocabularies belong in the `CHECK`; open ones need the table.

The transition is a **conditional `UPDATE`**, the technique the corpus already commits to for promotions
(invariants 52 and 60) and provider identities:

```sql
UPDATE backoffice.billing_account_holds
   SET state = 'captured', captured_minor = $2, settled_at = now(), terminal_movement_id = $3
 WHERE id = $1 AND state = 'authorized'
RETURNING id;
```

Zero rows is the refusal: `hold_not_open`, 409, fatal, with `guard.conto_hold_not_open`. The row lock is what
makes capture-versus-void a race exactly one side wins, and it needs no lock of ours.

Two more columns and their `CHECK`s: `amount_minor conto_minor NOT NULL`,
`captured_minor conto_minor NOT NULL DEFAULT 0`, `CHECK (captured_minor <= amount_minor)` and
`CHECK (captured_minor = 0 OR state = 'captured')`. The type is the domain rather than a plain `bigint`,
because `19-exactness-at-the-boundaries.md` §2.2 puts every **unsigned** money column in every `billing_*`
money table on `conto_minor` and reserves plain `bigint` for the signed ones. Both of these are unsigned by
definition, so a plain `bigint` here is a row in `conto.money_columns_domained`'s failure.

**And the sentence that used to follow those `CHECK`s was wrong about what they say.** It read "so a partial
capture releases the remainder", which describes an arithmetic the `CHECK`s do not permit: with
`captured_minor = 0` on every non-`captured` row, the term `amount_minor − captured_minor` in §4.2's fold is
`amount_minor` for every `authorized` hold and the subtraction is dead. What the state machine actually
describes is that **a partial capture is terminal and releases the whole encumbrance**: the hold leaves
`authorized`, so it leaves the fold entirely, and the uncaptured remainder stops being encumbered at that
instant rather than lingering as a smaller hold. That is the correct semantics for a card authorization — an
issuer does not leave a partial hold standing after a capture — and the fold is then a sum of `amount_minor`
over `authorized` holds. The `captured_minor` column stays, because the *captured amount* is a fact the
reconciler needs; it is simply not a term in the encumbrance.

### 4.2 The two engine tiers under it

**The `billing_accounts` bound is invariant 122, consumed, not redeclared.** An earlier draft added
`CHECK (held_balance >= 0)` "beside the existing `held <= balance`", with its own constraint name and its own
proof row. That is a second constraint for a guarantee `22-allocation-arithmetic.md` §4.3 already declares as
Normative. `22` owns every `CHECK` on the materialised balance columns because it owns the voluntary/external
split those bounds are conditioned on, and its version is strictly stronger: the unconditioned
`held <= balance` contradicts `C3`, which is exactly why 22 replaced it.

**And this paragraph quoted 22's superseded predicate under its pre-rename column names, which is worse than
not quoting it.** The draft wrote it as one conjunction,
`CHECK (held_minor >= 0 AND held_minor <= balance_minor - overdraft_floor_minor)`, and then used `held_minor`
throughout the fail-posture reasoning below. 22 §4.3 as it now stands declares **two separately named
constraints** over the columns `17-database-trust-model.md` §2.2 pins, not one conjunction over `_minor` names:

| 22's constraint | Predicate | Typed code |
|---|---|---|
| `billing_accounts_held_nonneg` | `held_balance >= 0` | `held_balance_negative` |
| `billing_accounts_held_within_available` | `held_balance = 0 OR held_balance <= balance - overdraft_floor` | `insufficient_available_funds` |

The split is not cosmetic and quoting the old form would have made this document's fail postures wrong. 22
separated them so the two predicates are **disjoint** at `held_balance = 0`, because a hold-free overdraft
otherwise violates both and PostgreSQL reports whichever constraint name sorts first, which decides the typed
code. A document reasoning from the conjunction cannot say which code its own double-release fail posture
produces.

What the hold lifecycle **needs**, stated so 22 can see whether it is met, is the first of those two:
`held_balance` refused below zero at the statement, in the engine, under both topologies, so that a second
release fails even if the conditional `UPDATE` above is bypassed entirely. That is
`billing_accounts_held_nonneg`, and 22 §4.3 marks it as the bound this section needs and cites. Nothing here
adds a constraint name, a column name or an eleventh proof row for it.

**A deferred fold.** `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` asserting, for every account the
transaction touched, that `held_balance` equals the sum of `amount_minor` over that account's `authorized` holds.
`P0001` at `COMMIT`, constraint `billing_held_balance_fold`. Deferred for the reason the corpus gives three
separate times: a capture is legitimately two writes and the intermediate state is legal — defect `S1` again.

This is what replaces, for holds, the refold the checkpoint gives entries. Its cost is a sum over one account's
open holds per commit, bounded by a partial index `(account_id) WHERE state = 'authorized'` and watched by a
doctor row on accounts whose open-hold count exceeds `maxOpenHoldsPerAccount`, so the per-commit cost cannot
grow silently into a latency incident.

**`held_balance`'s driver is `AFTER INSERT OR UPDATE OR DELETE`, and `AFTER UPDATE` alone was a real bug.**
It is written only by the `SECURITY DEFINER` writer of invariants 9 and 77, driven by a trigger on the hold row
— and an earlier draft fired that trigger on `UPDATE` only, so **creating** a hold never moved `held_balance` and
the deferred fold was red on the first authorize of every account. The service never writes it and gets `42501`
if it tries under `two-role`; under a `single-role` host the app is the owner and that half is service-tier.

> **Executed on PostgreSQL 16.14.** With the fold driven by `AFTER UPDATE`, inserting an `authorized` hold of
> 5 000 left `held_balance` at **0** — the fold disagrees with the holds on the very first authorize. With
> `AFTER INSERT OR UPDATE OR DELETE` on the same fixture, the same insert moved it to 6 200 and a `DELETE`
> moved it back to 5 000.

> **Injected mutations.** (a) Two sessions issue the conditional `UPDATE` concurrently against one
> `authorized` hold: exactly one reports a row, asserted on the row **count**, not on an error — there is no
> SQLSTATE, which is the field §7 asks `23` for. (b) invariant 122's mutation, cited from `22` §4.3 and not
> restated here. (c) Insert a second capture for a captured hold and commit → `P0001` /
> `billing_held_balance_fold`, at the commit.

> **What the fold does and does not survive, executed rather than argued.** Two sessions each released the same
> 5 000 hold with a **raw `UPDATE billing_accounts SET held_balance = held_balance - 5000`**, bypassing the
> conditional `UPDATE` entirely; A also captured the hold. A's commit passed its fold (0 against 0). B blocked
> on A's row lock, re-read the committed value, and B's deferred fold at `COMMIT` refused with
> `P0001 / billing_held_balance_fold`; the final `held_balance` was 0, not −5 000. So the third tier does hold
> against two bypassing writers, and the reason is mechanical rather than lucky: both writers must touch the
> same `billing_accounts` row to release a hold, that row's write lock serialises them, and a deferred trigger
> evaluates against a snapshot taken after the lock is granted. What it does **not** survive is a writer that
> rewrites the holds and the account *consistently* wrongly in one transaction — the fold checks agreement, not
> truth — and no document in this corpus states an isolation level for money writes, so this result is a
> property of `READ COMMITTED` plus that row lock and would need restating under any other level.

### 4.3 Why this cannot arrive in wave 7

Wave 7's stub inventory contains no `ALTER` on the hold table, and a published stub can never be
edited — so a state column added in wave 7 is a new counted file the gate-pinned inventory does not have. That
is the mechanical reason. The real one is `08-invariants.md`'s own test for retrofitting: a hold released twice
before the `CHECK` existed has already lost the answer, in the same way a row written with a null `party_id`
has. It joins the list that cannot be retrofitted.

---

## 5. The authorization, which is not a hold

`F35` claims the corpus states `requires_action` in two incompatible halves. **That premise is wrong and no fix
is designed for it.** `15-maintenance-bombs.md` bomb 20 reads *"a `requires_action` state that is **not** a
ledger movement, only an attempt against the transit account"*, and `06-product-parity.md` §3.2 reads *"An
explicit state, and **not a ledger movement**"* — the same sentence that uses the phrase denies it is a
movement, in four places consistently. Nor is the post-deadline limb right: under `05` §A money enters transit
*when the provider confirms*, so a late confirmation **is** a transit entry and the three-way fold does see it.

What is real is the inverse, and nothing in the corpus polls for it: **an `authorize` that succeeded at the
issuer whose `void` then failed leaves no local footprint at all.** An authorization never appears on a
settlement statement, so transit, reconciliation and both operator gauges are structurally blind to it.
`12-system-of-record.md` `SR1` classes *"an orphaned hold"* as correctable forward *"with its reconciliation
finding"*, and no described mechanism emits that finding.

**A hold and an authorization are different objects and the corpus conflates them.** `billing_account_holds`
encumbers a balance we hold. A provider authorization encumbers, at the issuer, money we never held. They have
different tables, different reconcilers and different blind spots.

### 5.1 `action_deadline` gets its `CHECK` and its consumer

`06` §6 diagnoses that *"the `CHECK` that invariant `B50` promises (`requires_action` requires
`action_deadline`) is not in `X.3`'s schema"* and promises the remedy. It never lands: the column is mandated
and no consumer is ever named — the corpus's own `C5` "dead configuration" defect, in its own remedy.

- **`CHECK (state <> 'requires_action' OR action_deadline IS NOT NULL)`** on
  `billing_payment_confirmations`, in the stub that creates it. `23514`, at the statement, constraint
  `billing_confirmations_deadline_required`.
- **The deadline is a host-policy threshold and therefore lives in `config.conto.operations`, not in
  `constants.ts`.** An earlier draft put `DEFAULT_AUTHORIZATION_ACTION_DEADLINE_SECONDS` in `constants.ts` under
  §5.8's rule, which is right for a *bound* and wrong for this: `F34`'s ask was a threshold a host tunes, "how
  long a customer has to finish a 3DS challenge before we void it" is a business answer, and §3.5's
  `outboundWindowAlertBps` is already in `config.conto.operations` for the same class of number. Two homes for
  one shape is how a corpus stops having a rule. So: `authorizationActionDeadlineSeconds` in
  `config.conto.operations`, no default, bounded by `MAX_AUTHORIZATION_ACTION_DEADLINE_SECONDS` 604 800 in
  `constants.ts` and asserted with `assertBoundedInteger`. The bound stays a constant; the policy does not.
- **The consumer is a pass on `tenant:conto:sweep`, not a tenth command.** The sweep is already batched,
  hourly and idempotent ([billing_sweep.ts](packages/billing/src/commands/billing_sweep.ts)). Two passes are
  added: void every `requires_action` past its deadline, and retry every unresolved `void_requested`.

**The sweep's gate becomes `destructive: true` and stays `movesMoney: false`, and that is a decision, not an
oversight.** A void is money *not* leaving. A switch that also stopped voids would turn a containment control
into a customer-harm amplifier: during the incident, the one thing you certainly want to keep doing is
releasing encumbrances you can no longer justify.

### 5.2 Intent before the network call, consumed from `20`

**`20-movement-identity-and-the-outbox.md` §2 owns the intent row, and this section builds no second one.** `F13`
— *"no outbound money call without a committed row"* — is already closed there, with the intent row, its
`provider` and `provider_key` columns, its dispatch state machine and its resume-dispatch posture. An earlier
draft of this section re-derived the same mechanism inside `billing_payment_confirmations.state` without citing
20, which is two intent mechanisms for one obligation and the same defect §1 was repaired for.

What this document needs **from** 20's row, stated so 20 can see whether it is met:

- **A dispatch state that is durable before the provider call in the `void` direction too, not only the
  `authorize` direction.** The residual §5 names is an `authorize` that succeeded whose `void` then failed; a
  void with no pre-call row is an absence rather than a state, and the sweep of §5.1 has nothing to retry.
- **The kill switch must be readable from the dispatch path.** The gate of §2.3 sits on `billing_transactions`,
  and a provider `authorize` writes no transaction. So the halt is consulted by the funnel before dispatch, at
  the service tier — and §5.4 says what holds it at the engine tier and what does not.
- **The ceiling reads nothing from the intent.** An authorization is not an outbound movement: no value leaves,
  so no bucket row is written and no window is charged. The capture that follows one is where the money is, and
  the capture writes a transaction.

`billing_payment_confirmations.state` therefore stays what wave 7 needs it to be — a total
`Record<ConfirmationState, …>` over `authorize_requested | requires_action | authorized | void_requested |
voided | captured | expired | failed` — as the **provider-facing projection** of 20's dispatch state, not as a
second durable-intent store. The precedent for the shape is two doors down twice over: crypto's shred appends
`PENDING` before the tombstone (`worm_shred_ledger.ts:27-52`), and the AI audit's `'intent'` outcome is *"the
durable pre-flight row written BEFORE an effect … An `intent` with no later settled row is exactly what a
crashed mid-effect looks like, which is the point"* (`ai_audit_writer.ts:148-153`). At a provider whose void is
not idempotent, an `already_voided` answer is mapped to success, which is the only mapping that converges.

### 5.3 The reconciliation band, and the part of it we cannot have

Where the driver can list open authorizations, reconciliation gains a fourth band — the provider's open list
against `billing_payment_confirmations` — **per provider**, as invariant 83 requires, with the existing
per-provider checkpoint shape.

Where it cannot, the band does not exist, and the honest answer is a visible blind spot rather than an invented
one: a `warn` doctor row per configured provider whose driver lacks the `authorization_list` capability, saying
in as many words that issuer-side survivors are undetectable for that provider. `MockContoDriver` gets the
capability configurable, which is what makes both halves testable at all.

The residual window that no mechanism closes: an `authorize` that succeeded at the issuer while our process died
**between** the intent write and the provider call is detected (the `authorize_requested` row ages into the
doctor check), but one that died **before** the intent write left no trace anywhere on our side, and only the
provider's list can find it. That is why the list capability matters and why its absence is reported rather than
absorbed.

### 5.4 Where `05` §R's capture half is closed, and where it is not

§1 deleted the `haltable` facet on the grounds that no capture is a `MovementKind` and the transaction gate
cannot see one. That is a correct diagnosis and it would be a dodge to leave it there, because `05` §R asked for
two things and this document was in danger of closing one and describing the other.

**The capture halt lands where captures live: a `BEFORE UPDATE` trigger on `billing_payment_confirmations`,
in the same wave as the table.** It refuses a transition into `state = 'captured'` while any scope covering
`(tenant_id, provider)` is halted — the same probe against `billing_outbound_controls`, the same union-of-scopes
rule, and the same constraint name `billing_outbound_halted`, because it is the same guarantee reaching a second
table rather than a second guarantee. `P0001`, at the statement.

**Three honest differences from the movement gate, none of them cosmetic.**

1. It is **not** deferred. A capture transition is a single `UPDATE` against a row the transaction already
   holds, so there is no "inserted before, committed after" window of the kind §2.3's deferral exists for; the
   row lock is the serialisation. A halt that commits between the `UPDATE` and the `COMMIT` does not stop that
   capture, and that is the stated limit rather than a claim.
2. It stops the **local** transition, not the money. If the provider call already succeeded, the capture has
   happened at the issuer and refusing the local write makes our book *disagree* with the provider rather than
   undo it. That is why the funnel consults the switch **before** dispatch and the trigger is the backstop, and
   why the sweep of §5.1 keeps running voids during a halt: the direction you must not block is the one that
   gives money back.
3. It does not touch `void`, `expire` or `fail`. §5.1 already argued that, and the trigger's condition names
   `'captured'` alone so the argument is visible in the predicate rather than only in prose.

**What is still not closed.** A capture that the provider executes while we are halted is undetected until
reconciliation; the halt reaches the decision to capture, never the issuer. `05` §R wanted captures stopped and
what this design stops is *our* captures, which is the most a library on this side of the network can offer.

---

## 6. What lands when

| Piece | Wave | Where it lives | Why not later |
|---|---|---|---|
| `MOVEMENT_FACETS`, the codes, the guards, the config block and its validators | 0 | source only | wave 0 is apparatus and there is no money code to retrofit |
| `billing_movement_kinds` + the `kind` foreign key | 1b | the transactions stub | a transactions table with no kind vocabulary accepts any string |
| `billing_outbound_controls`, `billing_outbound_windows`, the gate trigger, the evidence trigger, and **their own RLS statements** | 1b | **`0049_create_billing_outbound_controls`**, capability `ledger` | the first outbound movement is `refund.issue`, and it exists in 1b |
| `primary_since`, its writer trigger and the delete refusal on the identities table | 1b | the identities stub, unshipped | a column and a trigger, not a migration of their own |
| The hold state machine and the deferred fold (invariant 122 is `22`'s) | 1b | the holds stub | cannot be retrofitted; §4.3 |
| The `action_deadline` `CHECK`, the confirmation state machine, the capture-halt trigger | 7 | the confirmations stub | the authorization rail is wave 7 |
| The two sweep passes and the authorization band | 7 | source + `MockContoDriver` | they consume the wave-7 tables |

**One new stub.** It is `create_billing_outbound_controls` under the `ledger` capability. This document
invented no ordinal; the integration pass assigned it **`0049`**, in one pass over all eight stubs the bundle
adds. `MIG5` is why the *basename* is load-bearing: `isStubPublished` matches by basename and the numeric
prefix is not part of the identity, so a renamed basename makes an existing host re-create a table it already
has, and the prefix can be reassigned while the basename cannot.

**And the ordering claim an earlier draft made about `finalizeNewMigrations` is false.** It said *"the ordinal
is a review order; execution order comes from `finalizeNewMigrations` re-stamping in resolved-capability
order"*. The real code re-stamps in **publish order**, and publish order is sorted basenames:
`publishSatellite` builds its list from `(await readdir(stubsDir)).sort()`
([configure_kit.ts:471,478-486](packages/core/src/sdk/configure_kit.ts#L471)) and hands it to
`finalizeNewMigrations`, which stamps the i-th name `base + i` in exactly that order
([configure_kit.ts:392-429](packages/core/src/sdk/configure_kit.ts#L392-L429)). Its own docblock says the
prefix exists *"so that sort IS the dependency order"*, and `11-migrations.md` L209 says the same. A numerically
late stub therefore runs **late**, not in its capability's position.

**Which decides where the RLS statements go, and it is not somebody else's stub.** With the outbound tables
created by a stub the integrator will place after the ledger's, an RLS stub that ran earlier would
`ALTER TABLE` a table that does not exist yet — and every ledger host's `migration:run` would die. So the
outbound tables carry **their own** `ENABLE`/`FORCE`/`CREATE POLICY` statements in the same stub that creates
them, which is also `17` §4's own posture (*"the RLS stub is the tail of the channel that just created the
tables"*) applied to a channel of one. They appear in the `ledger` capability's `rlsTables`, and invariant 90's
set-equality-in-both-directions gate is what checks that; this document adds no second scanner and no doctor
row for it.

**Both tables go under the policy, and the earlier draft's exemption was factually wrong about its own table.**
It claimed `billing_outbound_controls` *"holds no amount, no account and no party"*. The table carries
`tenant_id`, `currency`, `value_ceiling_minor` and `single_ceiling_minor` — tenant-scoped, money-shaped values,
which is verbatim the test §6 applied to `billing_outbound_windows` before concluding *"invariant 33a
applies"*. Exempting it left tenant A's app-role session reading, and absent invariant 77 rewriting, tenant B's
outbound ceiling. `conto.outbound_controls_under_rls` is deleted with it: Invariant 90 already holds the rule at
build time with control fixtures and a table-count floor, and a runtime doctor row is the weaker of the two and
a second home for one answer.

**`billing_movement_kinds` stays exempt on `22`'s reason, not on a second one.** It is library vocabulary with
no `tenant_id` at all; `22` §4.4 already writes that exemption and its `backoffice-scope-exempt` reason. There
is one row, in 22.

**The controls table's policy is `17` §4's shape with the asymmetry mirrored, and the mirroring is forced.**
17's ledger policy admits the platform scope on the **write** side (`WITH CHECK`) so a commission's platform leg
can commit, and refuses it on the read side. This table needs the opposite: every session must **see** a
platform halt or the switch does not reach it, and no tenant session may **write** one or a tenant can turn the
platform's kill switch off.

```sql
CREATE POLICY conto_tenant_isolation ON <schema>."billing_outbound_controls"
  USING      (("tenant_id")::text = nullif(current_setting('app.backoffice_tenant_id', true), '')
              OR ("tenant_id")::text = '<CONTO_PLATFORM_SCOPE_ID>')
  WITH CHECK (("tenant_id")::text = nullif(current_setting('app.backoffice_tenant_id', true), ''));

-- Additive, role-restricted, the shape 17 §4 already uses for `conto_sweep_read`: it ADDS, never replaces.
CREATE POLICY conto_outbound_control_writer ON <schema>."billing_outbound_controls"
  TO <conto owner role> USING (true) WITH CHECK (true);
```

`billing_outbound_windows` takes 17's standard tenant-isolation policy **plus** the additive
`conto_outbound_window_writer` of §2.6. An earlier draft gave it the standard policy alone, on the reasoning
that it has no platform-scope rows, and that reasoning is right about rows and wrong about writers: the resume
ramp is issued by a `SECURITY DEFINER` function running as the owner, `FORCE` binds the owner, and the
tenant-only `USING` then matches nothing under the ace command's unset GUC. The `UPDATE` affects zero rows and
raises nothing. §2.6 has the executed detail.

> **Executed on PostgreSQL 16.14, as a `NOSUPERUSER NOBYPASSRLS` role against a table owned by a second
> `NOSUPERUSER` role, `FORCE ROW LEVEL SECURITY` on.** The app role SEES the platform halt (the gate can read
> it); `UPDATE … SET state='open' WHERE scope_kind='platform'` is refused `42501`; inserting a rival platform
> row is refused `42501`; writing its **own** tenant ceiling succeeds; and reaching for **another tenant's**
> ceiling is contained, but by two different outcomes depending on the verb, which a document whose doctrine is
> discrimination by code and constraint name has to state precisely: an `INSERT` of another tenant's row is
> refused `42501` from `WITH CHECK`, while an `UPDATE ... WHERE tenant_id = <other tenant>` returns `UPDATE 0`
> **silently**, because `USING` filters rows rather than raising on them. Tenant B's ceiling was unchanged
> either way, so containment holds; but the write path an application actually takes is the silent one, and an
> operator debugging it sees a successful statement that did nothing. The cross-tenant hole the exemption left
> open is closed in both directions; only one of them announces itself. The owner writes the platform halt under
> `FORCE` through the additive policy, and an app-role session reaches that write **only** by calling the
> `SECURITY DEFINER` `conto_outbound_set_state`, whose body runs as the owner. Two controls were verified
> negatively as well: with the platform clause **added** to `WITH CHECK` instead, any tenant session could flip
> the platform halt to `open` (verified: it did); and with the platform clause **absent** from `WITH CHECK`
> while `FORCE` is on, a non-superuser **owner** is refused `42501` too — which is why the additive
> `TO <owner>` policy exists rather than simply relying on ownership.

> **Topology qualifier, as `17` §1 requires in the same sentence.** All of the above holds under **`two-role`**.
> Under a **`single-role`** host, which `17` §1.2 makes the acknowledged relaxation rather than the default, the
> application *is* the owner, so `TO <conto owner role>` matches
> the application, the additive policy admits it, and the containment above is service-tier there. That is the
> same tier honesty §2.5 records for the `REVOKE`, and it is the same construction — invariant 77's — that both
> depend on.

---

## 6a. The invariants this document adds

**These were written into a structured return rather than into the document, and that was a mistake the
integration pass had to repair.** §7 below says the invariants *"are enumerated in the structured record that
accompanies it"*. That record is not part of the corpus, does not survive the round that produced it, and is
not what `08-invariants.md` reads. The consequence was concrete: this document is the only one in the bundle
whose engine mechanisms had no `InvariantId` to be cited by, so its `DB_GUARANTEE_PROOFS` rows had no
`proves` target and `23-the-invariant-ledger.md`'s `L2` cross-check would have failed in both directions on
every one of them. An invariant that lives outside the ledger is the shape this whole bundle is about.

Six, one per engine mechanism this document actually specifies with a named catalogue object. They were
minted as `NEW-21-a` through `NEW-21-f` and the integration pass assigned them **115–120**, in the same central
pass as the other six documents', append-only under `D7`.

| # | Invariant | Mechanism | Tier |
|---|---|---|---|
| 115 | **Every movement kind is classified before it can be used**, and the classification is a table the application cannot write | `MOVEMENT_FACETS` as a total `Record<KnownMovementKind, MovementFacets>` (compile) + `billing_movement_kinds` + the foreign key `billing_transactions_kind_fkey` answering `23503` + `assertMovementClassificationInSync` at boot, empty-table-is-a-violation | **2 · compile** + **1 · engine** + **3 · boot** |
| 116 | **No outbound movement commits while any scope covering it is halted**, and the check is inside the debit's own transaction | the deferred `CONSTRAINT TRIGGER` of §2.3 raising `P0001` on `billing_outbound_halted`; a `BEFORE INSERT` gate is the bug it replaces | **1 · engine** |
| 117 | **An outbound movement beyond its window's declared ceiling is refused at the statement**, per value and per count | `CHECK billing_outbound_window_value_ceiling` and `CHECK billing_outbound_window_count_ceiling` on `billing_outbound_windows`, both `23514`, with the bucket maintained by the `ON CONFLICT` upsert of §3.1 | **1 · engine** |
| 118 | **A resume carries evidence, and the evidence cannot be rewritten afterwards** | `P0001` on `billing_outbound_resume_audited` for a resume with no `(audit_tenant_id, audit_seq)`, plus the write-once `billing_outbound_evidence_monotone` trigger refusing a state flip that clears `halted_at` | **1 · engine** |
| 119 | **A hold has exactly one terminal transition, and the materialised encumbrance always equals its open holds** | the conditional `UPDATE … WHERE state='authorized' RETURNING` of §4.1 (zero rows **is** the refusal, so its proof is a row in `17`'s `RLS_ISOLATION_PROOFS` and not in `DB_GUARANTEE_PROOFS`) + the deferred `billing_held_balance_fold` at `COMMIT` + `CHECK (captured_minor <= amount_minor)` | **1 · engine** |
| 120 | **A re-pointed payout destination cannot receive until its cooling-off has elapsed, and the predecessor that dates it cannot be removed** | `P0001` on `billing_outbound_identity_cooling_off`, held up by `billing_identity_no_delete` (the predecessor cannot be deleted) and `billing_identity_primary_since_engine_written` (the date cannot be hand-written) | **1 · engine** |

Invariant 120 is three constraints under one invariant deliberately, and the reason is the one the review found:
the cooling-off's second condition is *"the predecessor is still there"*, so an attacker who deletes the
predecessor makes the condition false and the control answers *allowed*. The three are not independent
guarantees that happen to be adjacent; two of them exist only to keep the first from being bypassed in one
statement, and splitting them into three rows would let one be dropped in a wave without the ledger noticing.

---

## 7. What this asks of the shared literals

The error codes, guards, `DB_GUARANTEE_PROOFS` rows, doctor checks, gate id, catastrophes and the one command
this document adds are enumerated in the structured record that accompanies it, and the totals are the
integrator's to count once the seven documents are merged. The **invariants** are in §6a above rather than in
that record, for the reason §6a gives. (No numeral is written in front of a declared noun phrase here on
purpose: Invariant 136 scans every `.md` in this folder, including this one, and a count written in prose about
rows that live in a structured record is a number with nothing to check it against.)

**Nothing here changes the shape of a literal another document owns.** The repair round assigned the
`DbGuaranteeProof` shape to `23-the-invariant-ledger.md`, which owns the binding apparatus; this document
contributes rows and says which fields those rows need. Three:

- **A field naming the object that refused**, which `23` granted as **`object`** rather than under the name
  `constraintName` this document asked for. `P0001` already carries three of the corpus's guarantees, two of
  them on the same table, and this bundle adds several more across the same tables; a proof asserting only the
  SQLSTATE is green against the wrong trigger. `23` named this ask and answered it, and its reason for the
  other name is a good one: `constraintName` misnames four of the six catalogues it has to cover, including this
  document's own motivating case, since a `P0001` is raised by a plpgsql **trigger** and not by a constraint.
  So the field is `object: ProofObject`, a tagged union over `trigger`, `constraint`, `index`, `policy`,
  `grant` and `column-not-null`, and this document's `P0001` rows carry `{ catalogue: 'trigger', ... }`.
- **A `kind` that says the guarantee is a foreign key.** `18` §3a already asks 23 for this, alongside
  `'not-null'`, and already ships a foreign-key proof row; the `23503` refusal of §1 is a second row in the
  same shape, not a second request. `PG_ERROR_CODES` gaining `23502` and `23503` is likewise **18's** decision
  (`18` L170: *"Both rows are appended"*), consumed here by citation — an earlier draft of this section claimed
  the novelty and it was not this document's to claim.
- **A proof whose expected outcome is an affected-row count rather than a SQLSTATE**, for the conditional
  `UPDATE ... WHERE state='authorized' RETURNING` of §4.1. That transition is held by matching zero rows, which
  raises nothing, so a proof keyed on `expect: PgErrorCode` cannot express it. Granted, but not here: see
  below, it lands in `17`'s second literal rather than in a widened `expect`.

**And on the third, this document and `17` reached opposite conclusions, and `23` has since settled it against
this one.** An earlier draft here widened `expect` to `PgErrorCode | null`. `17` §4.5 had already considered
exactly that ask, granted half of it as a new `'policy'` kind, and refused the widening on stated grounds:
*"widening `expect` would force every other consumer to narrow against a value that can never occur for it.
Two literals, each total over what it can actually express."* `23` agreed with `17` and recorded this
document's losing argument, which was that one literal is easier to gate than two. What decided it is that
`db-guarantee-mutation` injects a mutation and catches a SQLSTATE, so a row whose expected outcome is *zero
rows affected* is a row that harness cannot execute at all; widening the field would make the type admit rows
its own floor gate has to skip.

So the conditional `UPDATE ... WHERE state='authorized' RETURNING` of §4.1 contributes its proof to `17`'s
second literal, `RLS_ISOLATION_PROOFS`, alongside `20-movement-identity-and-the-outbox.md`'s two zero-row
rows. This document's stake was always small: it needed the row-count proof expressible somewhere, and it is.

**The shared-literal changes an earlier draft omitted, enumerated here so the integrator is not the one to find
them:**

- **A new `ContoCapability` member, `authorization_list`** (§5.3's driver capability). A new member pulls
  invariant 4 (the total `Record<ContoCapability, …>`), invariant 81
  (`Record<PartyRole, readonly ContoCapability[]>`), invariant 84's capability graph and invariant 85's preset
  closure — four total literals, all of which stop compiling until it is added everywhere. It is the largest
  single ask in this document and it was previously unlisted.
- **A new `ConfirmationState` union** (§5.2) with its total `Record`, and whatever `06`'s wave-7 transition
  table must become to stay total over it.
- **A `config.conto.outbound` entry in the config validator `Record`** (invariant 27), plus the
  `authorizationActionDeadlineSeconds` and `outboundWindowAlertBps` entries in `config.conto.operations`.
- **Three new columns on `billing_transactions`** — `provider`, `amount_minor` and `role` — which the gate and
  the bucket trigger read and which the corpus's ledger does not currently have. `amount_minor` is
  `specificType('amount_minor', 'conto_minor')` and not a plain `bigint`: it is an unsigned money column on a
  `billing_*` money table, which is exactly what `19-exactness-at-the-boundaries.md` §2.2 puts on the domain,
  and a plain `bigint` here is a row in `conto.money_columns_domained`'s failure. `provider` and `role` are
  text and carry no domain. Invariant 13 pins that *"the
  ledger's columns are exactly a reviewed allowlist"*, so the allowlist and its scan move with them. An earlier
  draft added all three by implication and said nothing.
- **The `ledger` capability's `Own tables` cell**, 10 → 12, for `billing_outbound_controls` and
  `billing_outbound_windows`. `11` §6's other counts were patched; this cell was missed.
- **The `MONEY_CRITICAL_MODULES` consumer.** `src/ledger/movement_facets.ts` and the outbound service funnel
  are money-critical modules; `SR2`'s existing `as const` literal is referenced by name and no directory list
  is written here. If `src/ledger/` is not already in it, that is a patch to `12-system-of-record.md`, not a
  second list.
- **The three doctor rows this document contributes, with their ids and their `spec` paths**, per 23's
  `DoctorCheckSpec` binding. An earlier draft named them by subject only, and a row described but not keyed is
  not a row `DOCTOR_CHECKS` can hold:

  | Id | Severity | Capability | Threshold | Spec |
  |---|---|---|---|---|
  | `conto.outbound_window_pressure` | warn | `ledger` | `operations.outboundWindowAlertBps` | `…/behavior_conto_outbound_window_pressure_doctor.spec.ts` |
  | `conto.provider_authorization_blind` | warn | — | none | `…/behavior_conto_provider_authorization_blind_doctor.spec.ts` |
  | `conto.account_open_holds` | warn | `ledger` | `outbound.maxOpenHoldsPerAccount` | `…/behavior_conto_account_open_holds_doctor.spec.ts` |

  `conto.outbound_window_pressure` is the third gauge of §3.5 and it keeps reporting under
  `acknowledgeUnboundedOutbound`: the acknowledgement drops the bound, not the detector, so the row falls back
  to the **count** in the open window when there is no ceiling to be a ratio of.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| An outbound movement while any covering scope is halted | **closed at `COMMIT`**, inside the debit's transaction, by a deferred constraint trigger | a preflight that passed and a `COMMIT` that lands after the halt are the same bug — and a `BEFORE INSERT` gate *is* that bug, verified on a live server |
| A **capture** while a covering scope is halted | **closed at the statement**, on the confirmations table, **not** deferred | the capture is a single `UPDATE` under the row lock; a halt committing between that `UPDATE` and the `COMMIT` does not stop it (§5.4) |
| An outbound movement with no provider attribution | **closed** | a provider-scoped halt matches on the provider; a null one would be invisible to it |
| A movement kind with no declared classification | **closed** at the engine (`23503`, the foreign key) and at boot, in both directions plus an empty-table floor | an undeclared kind is neither outbound nor inbound, and refusing beats guessing |
| Outbound value or count over the window ceiling | **closed** (`23514`), retryable with the seconds to the bucket's end | the same request succeeds in the next window; the client is told when |
| A single outbound movement over the maximum | **closed**, **fatal** | size is a property of the request: the same request reproduces it forever, so a retry loop would pay a provider once per attempt |
| An outbound movement inside the identity cooling-off | **closed**, retryable | the destination was re-pointed minutes ago and the delay is the whole control |
| Deleting the predecessor identity to escape the cooling-off | **closed** at the engine (`P0001`, `billing_identity_no_delete`) | the control's second condition is only true while the predecessor exists, so the predecessor cannot be removed |
| Resuming a halted scope | **closed** unless `(audit_tenant_id, audit_seq)` resolves to a `conto:outbound:resume` row on **that scope's** chain | the audit precedes the dangerous direction, and a seq alone identifies no row |
| Clearing the evidence of a halt | **closed** at the engine, regardless of role and regardless of topology | `halted_at` is write-once under a `BEFORE UPDATE` trigger; a per-row `CHECK` could not see `OLD` |
| Halting when the audit append fails | **open**: the halt stands, unaudited, `guard.conto_outbound_flip_unaudited` is emitted and the doctor says so | a halt that did not happen because its evidence failed is the incident continuing |
| A second terminal transition on a hold | **closed** at the row lock, then at invariant 122, then at the deferred fold | one release is a race, two is arithmetic, and each tier catches a different bypass |
| A tenant session reading or rewriting another tenant's outbound ceiling | **closed** (`42501`) under RLS, **under `two-role`** | verified on a live server; under single-role the app is the owner and this is service-tier |
| An expired `requires_action` authorization | **swept**, never expired in place | the sweep voids it; a deadline nobody acts on is dead configuration |
| A `void` that fails after a successful `authorize` | **recorded and retried**, never dropped | `20`'s intent row is written before the call, so a failure is a state and not an absence |
| An issuer-side authorization with no local row at all | **open, and declared** | only the provider's list can find it; where the driver has no list, a doctor row says so per provider |

## What this does not buy you

**The ceiling is not a fraud control.** It bounds loss per window; it has no opinion about whether a payout
inside the bound is the right payout. A patient adversary under the ceiling is invisible to it, by construction,
and closing that would require the corpus this bundle has twice refused to require.

**The switch does not stop an operator with `psql`.** The gate trigger fires regardless of role — that is why it
is a trigger and not a `REVOKE`, following the WORM ledger's own argument
([create_worm_ledger_table.stub:44-48](packages/core/stubs/migrations/create_worm_ledger_table.stub#L44-L48)) —
but a role that **owns** the table can `ALTER TABLE … DISABLE TRIGGER`. That is role management, and it lands as
a runbook entry beside the identical limit the corpus already declares for RLS.

**The refusal is not a queue.** Nothing remembers what was refused during a halt. That is deliberate (§2.6) and
it means an operator watching a halt sees refusals, not a backlog to plan a release around. Reconstructing what
was attempted means reading the guard counters and the refusals' own metric, not a table.

**The window is a tumbling bucket.** A burst straddling a boundary can spend two windows' allowance in a short
interval, bounded by the longer window rather than by the short one.

**The halt does not reach the issuer.** §5.4's capture trigger stops *our* decision to capture; a provider that
executes one anyway is caught by reconciliation, later, and nothing in this document shortens that.

## Blast radius

The gate trigger is on the `INSERT` path of `billing_transactions`, which is every movement in the system, and
it is now **deferred**, which widens the radius rather than narrowing it: a defect in it fails every transaction
at `COMMIT` rather than at the offending statement, and a `COMMIT`-time failure is the one an application is
least likely to handle. That is the argument for it being twenty lines of plpgsql with two indexed lookups and
no arithmetic, for an early `RETURN NULL` on the non-outbound path so the ordinary movement pays one indexed
read, and for the funnel doing the message-writing.

The second radius is the deferred hold fold: it runs at `COMMIT` for every transaction that touched a hold, so
its cost is a property of how many open holds an account carries. The partial index and the
`maxOpenHoldsPerAccount` doctor row exist so that number is watched rather than discovered.

The third is `billing_movement_kinds` itself, which this document now owns for the whole bundle. It is read by
the compiler through `MOVEMENT_FACETS`, by the boot check in both directions, by the foreign key on every
transaction insert, by this document's gate for `direction` and by `22` §4.4's arithmetic for the overdraft
class. A wrong `direction` on one row silently removes a movement from the ceiling *and* from the switch; a
wrong overdraft class silently changes what an account may go negative by. That is the price of one table
instead of two, and it is the right price: two tables would have made those two answers disagree instead of
making one of them wrong. The `reason` field is not decoration — it is what makes a reviewer able to disagree
with a cell.

## Honesty bound

**Half the switch's engine tier is inherited, and it is the half that depends on the topology.** The revoked
columns, the `SECURITY DEFINER` writer and the RLS separation of §6 all rest on invariant 77's construction and
on `17` §1's **`two-role`** host, which is its default. Under an acknowledged **`single-role`** host the
application is the owner, and every
one of those degrades to service tier — not partly, entirely. The repo today has **zero** `REVOKE`, **zero**
`SECURITY DEFINER`, zero `CREATE ROLE` outside CI, and no place in host config to name a role. What survives
both the topology and 77 slipping is the `conto_outbound_control_evidence` trigger and the deferred gate, because
triggers fire regardless of role — and what defends *those* is `17` §2.4's trigger-state doctor row reading
`tgenabled IN ('O','A')`, not a mechanism in this document. (`18` §7 withdrew its own row for that question
during the repair round; one predicate, one home, and the home is `17`.) If 77 slips, §2.5 degrades to a deferred gate plus a
transition trigger, and this paragraph is the record that it did.

**The library cannot authenticate an operator.** It can make a flip attributable to a database role and
unforgeable after the fact — the chain row is append-only and the transition trigger refuses an unaudited open —
but "who turned payouts back on" is answered as far as `current_user` and the shell they ran the command in.
There is deliberately **no HTTP surface for the flip**: an admin endpoint that halts and resumes money movement
is a new attack surface for a control whose entire value is that it is hard to move.

**And the evidence store for a platform-scope flip is a table nobody can currently publish.** §2.5 chains the
flip's audit row under `scopeColumnValue(scope)` into core's `worm_ledger`, which resolves the "which tenant"
problem. What it does not resolve is that `create_worm_ledger_table.stub` **is in no `configure` bundle**: grep
finds the stub, two host copies placed by hand, and nothing else, and `check-migration-order.mjs` verifies
bundle→stub but never stub→bundle, so the orphan is invisible to CI. So the interlock's store must be published
by the outbound channel's own stub or by a core bundle that does not exist yet. Until one of those lands, the
resume interlock is a design with a dangling table, and that is a truer sentence than "the evidence lives in the
WORM chain".

**`chargeback.absorb` is marked outbound and it is the one row in §1's table a reviewer should push back on.**
The money is already gone; halting the entry only stops us recording the loss. It is outbound because during an
incident an operator may want no automatic writes at all against a book they are photographing, and the entry
survives as a provider fact to be recorded afterwards. Note what the repair round cost this cell: with the
`haltable` facet deleted, marking it outbound now also puts it under the **ceiling**, so a run of absorbed
chargebacks consumes a host's outbound allowance. That is a real consequence of collapsing two columns into one
and it is the price of not carrying a column that never differed. If the trade reads wrong to the reviewer, the
fix is one cell and one reason, which is exactly why the facet carries a reason.

**Nothing here detects a wrong payout.** It detects an *unusual volume* of payouts and it stops all of them on
request. A single, correctly-executed, wrongly-authorised payout inside every bound is indistinguishable from a
right one to every mechanism in this document, and reconciliation will agree with it. What changed is that
volume is now bounded and the bound is visible; what did not change is that someone still has to look.
