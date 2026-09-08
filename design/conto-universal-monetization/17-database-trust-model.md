# 17 The database trust model: roles, ownership, privileges and row-level isolation

> **Derived:** this document closes audited findings `F4`, `F6`, `F7`, `F8`, `F25`, `F26`, `F29`, `F30`, `F31`
> and `F38`; it claims no range of the two source plans.

Three mechanisms in this bundle — the column-level `REVOKE` of invariant 77, the `SECURITY DEFINER` balance
writer, and `FORCE ROW LEVEL SECURITY` behind the `billing_customers` view — each assume the application is
**not** the owner of the money tables. Nothing in the corpus establishes that, no stub provisions it, no config
key names it, and no check looks at it. In a stock AdonisJS host there is exactly one database principal:
`DB_USER` in `config/database.ts`, spread across the central, `backoffice` and tenant-template connections, and
it is the principal `migration:run` uses. So the app **is** the owner, a column-level `REVOKE` over a
table-level grant is a no-op, and the doctor check that would notice inspects a catalog indistinguishable from
one that was never revoked.

This document decides the topology, and — more importantly — stops the money's most valuable guarantee from
depending on it. Invariant 9 says the balance has one writer. Today that is held by a privilege, which the
owner bypasses. The repo already learned this lesson one satellite over and wrote the answer down:
*"The triggers fire on every UPDATE/DELETE regardless of role (unlike REVOKE, which the table owner bypasses)"*
([create_worm_ledger_table.stub:44-48](packages/core/stubs/migrations/create_worm_ledger_table.stub#L44-L48)).
The single writer becomes a trigger first and a privilege second, in that order, and the two hold against
different adversaries.

---

## 1. Three principals, and where each name comes from

| Principal | What it does | Owns | Where its name comes from |
|---|---|---|---|
| **owner** | runs `migration:run`, owns every `billing_*` relation, owns the definer function and the view | the money schema | never named in config: it is whatever `pg_class.relowner` says, read back and compared |
| **app** | serves requests and jobs on `backofficeConnectionName` | nothing, **and is a member of nothing that does** | `conto.database.applicationRole`, **cross-checked at boot against `SELECT current_user`** |
| **sweep** | reads across tenants for reconciliation and the doctor, **on base tables only**; writes nothing | nothing | `conto.database.sweepRole` on `conto.database.sweepConnectionName`, same cross-check |

Two of the three names are **discovered rather than declared**, and that is the point. A declared role name
that nothing compares against the connecting principal validates the wrong subject: the doctor reports that
`conto_app` holds no grant on `balance` while the app connects as `postgres`, and every gate is green over a
host with no separation at all. `F4`'s proposal stops at the config key; the key alone is worse than useless.

The app role's name is still declared, because a migration has to write it into `GRANT … TO <role>` and
`current_user` inside a migration running as the owner is the wrong answer. So the key exists **and** boot
refuses when it disagrees with the principal that actually connects (invariant 87). The name goes through
[`assertSafeIdentifier`](packages/core/src/isthmus/guarded_identifier.ts#L52) before it reaches DDL — the same
`/^[a-zA-Z0-9_-]{1,63}$/`-in-NFKC gate every schema and table name already passes
([identifier.ts:9](packages/core/src/services/isolation/identifier.ts#L9)), reused rather than rebuilt. Its
cost is declared in the honesty bound: a role name PostgreSQL accepts but that regex does not is refused.

### 1.1 · The circularity trap, resolved by ownership rather than by luck

`F4` names it exactly: if the app role is revoked on the balance columns **and** owns the `SECURITY DEFINER`
function created by the same migration, the function runs as the revoked role and every entry write gets
`42501`. The function's rights are its owner's, so the function must be owned by the **owner** role, which
retains the privilege the app role gave up. That is not an instruction anyone can follow by hand; it is a fact
about the catalog, so it is checked as one: `pg_proc.proowner` for the balance writer must not resolve to the
app role, and the boot probe reads it alongside the table ownership. **There are exactly two definer functions
in this design** — the balance writer (§2.1.2) and the deferred double-entry checker (§2.1.3) — and
`pg_proc.proowner` is checked for both, because the second one is the whole reason
`conto_movement_integrity` isolates at all.

Two hardenings the corpus never states, and both are non-negotiable for a definer function:

- `SET search_path = pg_catalog, pg_temp` on the function, so an unqualified name in its body cannot be
  captured by a schema the caller controls. The body then **must** schema-qualify, and it gets the qualified
  name from [`qualifyBackofficeTable`](packages/core/src/utils/backoffice_table.ts#L22), never from a literal.
- `REVOKE EXECUTE … FROM PUBLIC`. PostgreSQL does not check `EXECUTE` when firing a trigger, so this changes
  nothing about the ledger path and everything about a definer function anyone can call directly.

The **guard** triggers of §2.1 are deliberately *not* `SECURITY DEFINER`, and neither is `0009`'s base-table
filler of §5. A function that only raises, or that only fills three columns of the row it was handed, needs no
elevated rights, and giving it some would add an escalation surface for nothing.

### 1.2 · The posture, and what boot does when the topology is wrong

```ts
// config.conto.database
readonly topology: 'two-role' | 'single-role'          // default 'two-role'
readonly applicationRole?: string                       // required under 'two-role' with `ledger` enabled
readonly acknowledgeSingleRoleDatabase?: boolean        // required `true` under 'single-role'
readonly sweepConnectionName?: string
readonly sweepRole?: string
```

`'two-role'` is the default and it **refuses boot** when the probe disagrees, with `database_topology_unsafe`.
`'single-role'` is the relaxation, and it follows the house rule for one: a paired
`acknowledge<X>` boolean plus a doctor row, the precedent being `acknowledgeUnscopedRetrieval`
(`00-foundation.md` §5.11). Under it, boot proceeds, invariant 88 still holds every balance in the engine, and
the doctor reports at `error` severity that invariant 77 is **not** held — not that it passed.

The refusal is affordable precisely because there is nothing to migrate: `14-execution-plan.md` §5 records that
the package has never been installed by anyone outside the demo app and the `examples/api` fixture. A
permissive default would be invisible forever; an acknowledged opt-out is a line in a config file a reviewer
can grep.

### 1.3 · One probe pass, not four

The first draft of this document grew four independent boot refusals — topology, `current_user`, the
platform-scope collision, the view — each with its own query and only the first with a timeout. That is the
same defect it refuses elsewhere: four things that read one connection at one instant and can disagree about
what they saw. They are **one pass**, `ContoTrustProbe`, resolved from the container like every other stateful
service (D8; core's architectural test already enforces it for the Map-backed ones) and consumed by both the
boot refusal and the doctor rows, because two implementations of one question drift and this corpus has the
receipt (`S8`).

The pass runs in `boot(app)`, after `assertContoConfig` (it queries a catalog, which a pure config validator
cannot), gated on `ledger` being in the resolved capability set, on the backoffice connection, under **one**
bound, `conto.operations.trustProbeTimeoutMs` (`DEFAULT_CONTO_TRUST_PROBE_TIMEOUT_MS` /
`MAX_CONTO_TRUST_PROBE_TIMEOUT_MS`, asserted with `assertBoundedInteger`), through the single `fail()` funnel.
Six round trips, one deadline over all of them: on the **backoffice** connection, the ownership and role sweep
of §2.4, core's RLS catalog sweep over the same table list, the column sweep of §2.4, the `current_user`
cross-check, the `tenants` collision query of §3 and the view query of §5; and on the **sweep** connection, when
`sweepPosture` is `sweep-role`, the second `current_user` cross-check invariant 87 requires.

**That sixth trip is on a second connection, and pretending otherwise would give away the argument.** The claim
this section is built on is one instant, not one socket: the pass has a single deadline, a single `fail()`
funnel and a single reported relation count, and it is consumed by the boot refusal and by the doctor rows from
one place. Invariant 87 cannot be answered on the backoffice connection at all, because the question is which
principal the *sweep* connection presents. A host with no sweep connection has no sixth trip, and the pass is
five.

**It reports how many relations it inspected, and inspecting zero while `ledger` is enabled is a refusal, not
a pass** — the lesson [`assertRowScopeTablesDeclared`](packages/core/src/services/isolation/rls_boot_probe.ts#L78)
already learned, where an empty table list made the whole claim pass unchecked.

**The RLS half is core's, extended, not rebuilt.**
[`probeRlsCatalog`](packages/core/src/services/isolation/rls_boot_probe.ts#L95) already runs
`FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = ? AND c.relkind = 'r' AND
c.relname = ANY(?)` and already returns `relrowsecurity`, `relforcerowsecurity`, `policyCount` and the
scope-column `NOT NULL` flag, and
[`assertRowScopeRlsPresent`](packages/core/src/services/isolation/rls_boot_probe.ts#L38) already throws when a
table is not ENABLED **and** FORCED **and** policied **and** `NOT NULL`-scoped. Conto's first draft specified a
second probe over that identical `FROM` clause while citing the file twice. It does not. Wave 0's ask to core
gains an item: `RlsCatalogRow` gains `policyRoles: readonly string[]` (from `pg_policy.polroles`) and the
`schema`/`connection` arguments already present are used against the **backoffice** connection rather than only
the central one. Everything conto adds — ownership, membership, column privileges, `tgenabled`, the view — is a
sibling query in the same pass, not a second copy of that one. **If core says no**, conto declares its own row
type and a scan pins the two `FROM` clauses against each other, per `03-ledger-and-data.md` §3's rule for asks.

### 1.4 · SUPERUSER and BYPASSRLS stop being a runbook entry

`00-foundation.md` §6 puts this in the honesty bound: *"RLS never defended against an operations session […]
That risk is role management, and it lands as a runbook entry, not as RLS."* That sentence stays true about a
human at a `psql` prompt. It is **not** true about the application's own role, which is a fact in
`pg_roles` and which the repo already reads in two places:
[pgvector_extension_check.ts:63](packages/core/src/services/doctor/checks/pgvector_extension_check.ts#L63) and
[ai_audit_check.ts:85](packages/ai/src/services/ai_audit_check.ts#L85), both at `warn`.

Conto reads the same row and refuses. The escalation from `warn` to a boot refusal has a reason rather than a
preference: for the AI trail a privileged app role costs you tamper-evidence on an audit log; for money it
costs you every engine guarantee at once, because a `BYPASSRLS` role reads across tenants and a `SUPERUSER`
role can `ALTER TABLE … DISABLE TRIGGER ALL`. The runbook entry survives for the human session, where nothing
in the database can help.

---

## 2. What actually holds the single writer

The tier inversion is the substance of this section. Ranked by what each mechanism holds against:

| Tier | Mechanism | Holds against |
|---|---|---|
| **engine** | `BEFORE INSERT/UPDATE` guard triggers on `billing_accounts`, keyed on depth **and** the writer's marker | any role, any ownership, the app, the owner, a bug in our own service, a trigger on any other table |
| **engine** | the writer's `ROW_COUNT` assertion | a materialisation that matched no row, which is how the platform leg was lost silently |
| **engine** | `REVOKE ALL` + a positive column `GRANT` allowlist | a compromised app credential, at a two-role host only |
| **engine** | FK from entries to accounts, `ON DELETE RESTRICT` | dropping **or truncating** an account that has history |
| **boot** | the one probe pass of §1.3 | a deploy that lost the separation, or a policy that lost `FORCE`; not a runtime `GRANT` |
| **scan** | the single-writer module scan | code that ships through the build |
| **detect** | the database-wide trigger-source sweep | a trigger anyone else added that writes the accounts table |

### 2.1 · The guard triggers, and what actually discriminates the writer

```sql
CREATE FUNCTION <schema>.conto_accounts_guard() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog, pg_temp AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.balance         IS DISTINCT FROM 0
    OR NEW.held_balance    IS DISTINCT FROM 0
    OR NEW.overdraft_floor IS DISTINCT FROM 0 THEN
      RAISE EXCEPTION 'an account is born at zero; the balance is written only by the entry trigger'
        USING ERRCODE = 'insufficient_privilege';
    END IF;
    RETURN NEW;
  END IF;
  IF (NEW.balance         IS DISTINCT FROM OLD.balance
   OR NEW.held_balance    IS DISTINCT FROM OLD.held_balance
   OR NEW.overdraft_floor IS DISTINCT FROM OLD.overdraft_floor)
     AND NOT (pg_trigger_depth() >= 2
              AND coalesce(current_setting('conto.balance_writer', true), '') = 'on') THEN
    RAISE EXCEPTION 'the materialised balance has one writer, the entry trigger; a direct UPDATE is refused'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END; $$;
```

**Every arm is `IS DISTINCT FROM` or `coalesce`d, and that is not style.** The first draft wrote the `INSERT`
arm as `NEW.balance <> 0 OR NEW.held_balance <> 0`. Executed on a live server: `NULL <> 0` is `NULL`, the `IF`
is not taken, `RETURN NEW`, and an explicit `NULL` walks past the mechanism invariant 88 names — while the
`UPDATE` arm two lines below was already correct. All three columns therefore carry **`NOT NULL DEFAULT 0`**, not
merely `DEFAULT 0`, and the arm is null-total anyway, because a column constraint and a trigger predicate that
disagree about `NULL` is how one of them stops holding without anyone editing it. The third column,
`overdraft_floor`, is `22-allocation-arithmetic.md` §4.2's; §2.2 says why it is guarded here and not there.

The same trap bit the depth arm during this repair and is worth the sentence it costs. Written as
`nullif(current_setting('conto.balance_writer', true), '') = 'on'`, the comparison is `NULL` when the marker is
unset; `NOT (true AND NULL)` is `NULL`; the `IF` falls through and **the write is admitted**. Verified on a live
server, and it fails open in exactly the case the arm exists for. `coalesce(…, '')` makes the comparison
`false` and the guard raise. The rule this document now follows everywhere: **inside a negated conjunction,
`current_setting(…, true)` is `coalesce`d, never `nullif`ed** — `nullif` belongs in the RLS predicates of §4.2,
where the three-valued result is what makes them fail closed, and nowhere else.

### 2.1.1 · The discriminator, restated honestly

`pg_trigger_depth()` alone was sold as unforgeable, and the narrow claim is true: there is no statement a client
can send that raises its own trigger depth, so a hand-typed `UPDATE … SET balance` arrives at depth 1 and is
refused. The claim that was **false** is the residual the first draft drew from it. Depth ≥ 2 arises from a
trigger on **any table in the session**, not from a trigger on `billing_accounts`. Verified on a live server: a
trigger on an unrelated table, firing at depth 1, issued `UPDATE billing_accounts SET balance = balance +
1000000` and the guard admitted it at depth 2. A doctor check over the trigger set of `billing_accounts` is
structurally incapable of seeing that trigger, so the mitigation the first draft offered was inspecting the
wrong set.

So the discriminator is a **conjunction**, and the second half is the transaction-local marker
`conto.balance_writer`, set by the balance writer of §2.1.2 around its `UPDATE` and cleared immediately after.
The first draft rejected exactly this GUC on its own as "a convention wearing a trigger's clothes", and that
rejection stands: a session can `set_config` the marker itself. What it cannot do is set the marker **and**
raise its own depth. Verified, all three directions:

| | Result |
|---|---|
| a trigger on an unrelated table, depth 2, no marker | **refused**, `42501` |
| a session setting the marker itself, depth 1 | **refused**, `42501` |
| the entry trigger, depth 2, marker set | admitted, both legs materialise |

This is defence in depth and it is labelled as such: neither half is a discriminator alone, and the residual is
now a host trigger that deliberately sets conto's private marker, which is no longer something anyone reaches
by accident. The detective half that matches the real set is in §2.4.

`ERRCODE = 'insufficient_privilege'` is `42501` deliberately, and it is the same code the WORM ledger's
append-only triggers raise
([create_worm_ledger_table.stub:51-57](packages/core/stubs/migrations/create_worm_ledger_table.stub#L51-L57)).
One code for "the database refused to let you write this", whether the refusal came from a grant or from a
trigger, means the service's `isDecidedPgError` narrowing does not have to know which mechanism was in force at
a given host — which is precisely the difference between a two-role and a single-role deployment.

The `INSERT` arm is `F25`'s open half, and it is open in all four statements of the mechanism in this corpus:
`03-ledger-and-data.md` L220, `08-invariants.md` L33 and L103, and `16-operational-checklist.md` L80 all say
`REVOKE UPDATE`, never `INSERT`. PostgreSQL treats the two column privileges separately, so an app role with
`INSERT` writes a wallet account born with a balance no entry ever produced, and none of the named `CHECK`s
(held ≤ balance, no voluntary overdraft) objects to a large positive fabrication. Both columns also carry
`NOT NULL DEFAULT 0`, so the ordinary creation path never names them and the guard never fires on it. The
`CHECK`s themselves — `held_balance >= 0` and the conditioning of `held <= balance` on the voluntary/external
overdraft split — belong to `22-allocation-arithmetic.md` and are consumed here, not restated: what this
section needs from them is only that **none of them objects to a fabricated positive balance**, which is why
the `INSERT` arm has to exist at all. `NOT NULL DEFAULT 0` is a column definition in `0011`, not a bound on the
arithmetic, so it stays here.

### 2.1.2 · The balance writer, and the defect this document introduced and now closes

The first draft specified the materialiser as a `SECURITY DEFINER` `AFTER INSERT` trigger that simply issues
`UPDATE billing_accounts SET balance = … WHERE id = NEW.account_id`, and paired it with the asymmetric policy of
§4.2. Built exactly as written and executed on a live server, that combination **silently drops the platform
leg's balance**. A tenant session with the GUC set to tenant A writes both legs of a commission; the server
reports `materialiser updated 1 row(s) for account 1` and `materialiser updated 0 row(s) for account 2`; final
balances are tenant 500, platform 0. Both entry rows commit, double entry balances in
`billing_ledger_entries`, and the platform's materialised balance stays zero forever with no error. `UPDATE` is
governed by `USING`, which admits only the session GUC's scope, and `SECURITY DEFINER` does not help because
`FORCE ROW LEVEL SECURITY` subjects the owner to the policy — the very property §4.2 leans on. The first
draft's sentence *"nothing reaches a materialised platform balance except through the entry trigger"* was true
in the wrong direction: nothing reached it, the entry trigger included.

Two changes close it, and the second is the one that matters.

```sql
CREATE FUNCTION <schema>.conto_materialise_balance() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp AS $$
DECLARE moved int; prev_scope text; prev_mark text;
BEGIN
  prev_scope := coalesce(current_setting('app.backoffice_tenant_id', true), '');
  prev_mark  := coalesce(current_setting('conto.balance_writer',      true), '');
  -- act in the scope of the ROW, not of the session: a movement legitimately spans two.
  PERFORM set_config('app.backoffice_tenant_id', NEW.tenant_id::text, true);
  PERFORM set_config('conto.balance_writer',     'on',                true);
  UPDATE <schema>."billing_accounts"
     SET balance = balance + NEW.amount, updated_at = now()
   WHERE id = NEW.account_id;
  GET DIAGNOSTICS moved = ROW_COUNT;
  PERFORM set_config('app.backoffice_tenant_id', prev_scope, true);
  PERFORM set_config('conto.balance_writer',     prev_mark,  true);
  IF moved <> 1 THEN
    RAISE EXCEPTION 'balance materialisation matched % account rows for the entry on account % (expected exactly 1)',
      moved, NEW.account_id USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END; $$;
```

1. **It scopes itself to the row, not to the session.** The entry's own `tenant_id` is the scope of the leg, so
   the writer sets the GUC to it for the length of one `UPDATE` and restores what it found. This is
   role-independent and topology-independent, which is why it was chosen over the alternative of a permissive
   `FOR UPDATE TO <owner role> USING (true)` policy: under `single-role` the owner **is** the app role, and such
   a policy would hand the request-serving session a standing scope-blind write path that no DDL act records.
   A policy that silently turns isolation off is worse than an owner who can `DROP POLICY`, because dropping one
   is an audited statement and a standing policy is a fact nobody looks at.

2. **`ROW_COUNT` is asserted, and the assertion is two guarantees at once.** The defect was a money defect
   because it was *silent*: a zero-row `UPDATE` is a successful statement. `moved <> 1` turns it into `42501`.
   And because the `UPDATE` ran with the GUC already set to the **entry's** scope, `ROW_COUNT = 1` is a proof
   that the account's scope equals the entry's scope — the policy's `USING` did the comparison. An entry
   tagged for one tenant pointing at another tenant's account cannot materialise, and cannot pass quietly
   either. The check the corpus would otherwise have written as a fourth trigger is a side effect of doing the
   arithmetic correctly.

Verified on a live server after the change: under a tenant GUC, both legs of a two-scope commission report one
row moved, the tenant account and the platform account both move by exactly their leg, the session's GUC is
the tenant's again after each leg, and the tenant session still reads only its own leg back.

**The restore holds the normal path, and the raising path does not need it.** If the `UPDATE` raises, the
`set_config` restores never run. An earlier draft wrote that up as a named residual, and the residual is not
real: every in-backend way to catch an error and carry on is a subtransaction, and a subtransaction's rollback
reverts the GUC settings made inside it.

> **Executed on PostgreSQL 14.24**, the corpus floor. A session at `conto.scope = 'ORIGINAL'` runs a plpgsql
> block that sets the GUC to `'DRIFTED'` and then raises, wrapped in an outer `EXCEPTION WHEN OTHERS` handler
> that swallows the error and continues. Inside that handler `current_setting` already reads `ORIGINAL`. The
> client-side equivalent, `SAVEPOINT` and `ROLLBACK TO SAVEPOINT` around the same two statements, reads
> `ORIGINAL` too. The exposure the earlier draft named, a host wrapping a money write in its own handler and
> carrying on, does not exist.
>
> The restore is still load-bearing, and the control is what says so. A `SECURITY DEFINER` function with a
> `SET search_path` clause that sets the GUC and returns *normally* leaks `DRIFTED` to its caller: the
> function-level `SET` clause reverts only the GUCs it names. So the restore covers the normal return and the
> subtransaction covers the raise.

### 2.1.3 · The deferred double-entry trigger, which the same asymmetry would have broken

The corpus checks double entry and single currency with a `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED`
that fires at `COMMIT` (`03-ledger-and-data.md` §5, `S1`). That trigger **re-reads the movement's legs**, and
under §4.2's `USING` a tenant session cannot see the platform one. Verified on a live server: written as an
ordinary invoker-rights function, the deferred checker sums a balanced two-scope commission as `-10` and raises
`P0001` on **every** movement that pays the platform. Same asymmetry, opposite symptom: the materialiser failed
open and silent, the checker fails closed and loud, and both would have shipped.

The rescope of §2.1.2 cannot fix this one, and the reason is worth stating because it decides the shape:
rescoping works when the operation is **per row and its scope is on the row**. The double-entry check is an
**aggregate spanning scopes**, and there is no single value of the GUC under which it is correct. So this
mechanism, alone in the design, buys its scope-blindness from a role:

```sql
CREATE POLICY conto_movement_integrity ON <schema>."billing_ledger_entries"
  FOR SELECT TO <owner role> USING (true);
```

and the deferred checker becomes `SECURITY DEFINER` owned by the **owner** role, so `current_user` inside it is
the owner and that policy is the one in force. Verified: a balanced two-scope commission commits, an
unbalanced one still raises `P0001`, and the app session still reads only its own legs back.

**What that policy costs, and the fact that holds it.** It is a standing scope-blind read of
`billing_ledger_entries` for the owner role. Verified on a live server, it reaches the app role in exactly one
case: when the app role is an **inheriting** member of the owner role, `pg_has_role(app, owner, 'USAGE')` is
true and the app session reads every scope's legs through this policy — 2 rows where a non-member reads 1. A
`NOINHERIT` member reads 1, and a non-member reads 1. So the policy is safe precisely because invariant 86
refuses a boot where the app role is a member of the owner role at all, and the two mechanisms are not
independent: **`conto_movement_integrity` is held by the membership clause of the trust probe.** Under
`single-role` the owner is the app role, the policy is a scope-blind read for the request-serving principal,
and that is one more thing `single-role` gives up — named here, in the fail postures and in the honesty bound,
per the rule that a guarantee true under one topology and false under the other must say so in the same
sentence.

### 2.2 · The grants, in the only order that works

**The corrected rule: `REVOKE ALL`, then `GRANT` a positive column allowlist. Never `GRANT` a table and then
`REVOKE` two columns.** A column-level `REVOKE` does not remove a table-level or ownership privilege — this was
verified against a live server during the audit and it is documented PostgreSQL behaviour — so the sequence the
corpus writes today is a no-op at every host, owner or not.

```sql
REVOKE ALL ON TABLE <schema>."billing_accounts" FROM <app_role>;
GRANT SELECT ON TABLE <schema>."billing_accounts" TO <app_role>;
GRANT INSERT (id, tenant_id, party_id, type, currency, status, created_at, updated_at)
  ON <schema>."billing_accounts" TO <app_role>;
GRANT UPDATE (status, updated_at) ON <schema>."billing_accounts" TO <app_role>;
-- DELETE is not granted. See §2.3.
```

**The column list above is illustrative, and the migration does not contain it.** The first draft claimed the
list was "derived from the same array invariant 13 already pins for the ledger's columns", and that array is
the wrong one: Invariant 13 pins **`billing_ledger_entries`**' columns, invariant 37 pins the payment-method
table's, and no reviewed column allowlist for `billing_accounts` exists anywhere in the corpus. Claiming to
derive from an array that is not there, and then writing eight names out underneath, made this document the
second copy it said did not exist.

So the array is declared here, once, as the thing `0011` and `0016` both read:

```ts
/** The reviewed column allowlist for `billing_accounts`, in ordinal order. */
export const CONTO_ACCOUNT_COLUMNS = [
  'id', 'tenant_id', 'party_id', 'type', 'currency', 'status',
  'balance', 'held_balance', 'overdraft_floor', 'created_at', 'updated_at',
] as const

/** The three the app role never writes. The GRANT list is the difference, computed. */
export const CONTO_ACCOUNT_MATERIALISED_COLUMNS = [
  'balance', 'held_balance', 'overdraft_floor',
] as const
```

**`overdraft_floor` is the third materialised column, and it is here because it is `22`'s.**
`22-allocation-arithmetic.md` §4.2 declares `overdraft_floor bigint NOT NULL DEFAULT 0` on this table, bounded
at `≤ 0`, *"maintained by the **same single writer** as `balance` and `held_balance`"*. That sentence is a
claim on three mechanisms in this document, and until this repair it was true of none of them: the array above
omitted the column, so invariant 96's both-directions pin would have gone red the day the column landed; the
materialised set omitted it, so the `GRANT` difference handed the app role write access to the one column that
decides whether an overdraft is allowed; and §2.1's guard trigger keyed only on `balance` and `held_balance`,
so a direct `UPDATE billing_accounts SET overdraft_floor = -100000` at depth 1 was admitted by any role. The
column belongs to `22`; the three mechanisms that have to know about it belong here.

`0011` creates the table from the first array and `0016` emits its `GRANT` from the set difference, so the two
cannot disagree, and a column added to the table without being added to the array is **ungranted** — which
fails loudly on first write rather than silently widening the app role's reach, the fail-closed parsing rule
`check-ai-invariant-5.mjs` landed on after its column regex silently dropped `raw_prompt_v2`. Invariant 96 pins
the array against `information_schema.columns` for the created table in both directions, because an allowlist
that has drifted from its table is an allowlist that grants by omission.

**`billing_movement_kinds` is the one money table whose grant story is *no write at all*, and it lands here
because both of its neighbours sent it away.** `21-outbound-containment.md` §1 creates the table and cites the
`REVOKE` as *"`22` §4.4's tier-1 row"*; `22-allocation-arithmetic.md` §4.4 correctly deleted its own privilege
story during the repair round and sent roles to this document, which then said nothing about the table. Three
documents pointing away from one mechanism leaves it written nowhere, so:

```sql
REVOKE ALL ON TABLE <schema>."billing_movement_kinds" FROM <app_role>;
GRANT SELECT ON TABLE <schema>."billing_movement_kinds" TO <app_role>;
-- No INSERT, UPDATE or DELETE, at any column. The vocabulary is seeded by a migration
-- and by the boot cross-check's reconciliation, both of which run as the owner.
```

The table joins the probe's table list for the same reason every other money table is on it, and it is the one
place in this design where the positive allowlist is empty rather than narrow. Note the ordering that makes
that true: `22` §4.4's guard trigger is the primary mechanism and holds against the owner, this grant is the
second layer and holds only under `two-role`, and the trigger deliberately does **not** guard `INSERT`, because
a declaration is inserted and never edited.

This also removes `F26`'s catalog trap at the source. With no table-level `INSERT`/`UPDATE` ever granted, there
is no `relacl` for a later `GRANT` to hide in behind an `attacl`, and `information_schema.column_privileges`'s
`coalesce(attacl, relacl, acldefault(...))` resolution stops being a place a privilege can hide. The probe
still uses `has_column_privilege`, for the reason in §2.4.

### 2.3 · `DELETE`, `TRUNCATE` and re-`INSERT`, which is less of a route than it looks

`F25` proposes a DELETE-refusing trigger. I am not building one, and the reason is arithmetic rather than
taste. An account **with** entries is held by the foreign key from `billing_ledger_entries.account_id`, declared
`ON DELETE RESTRICT` rather than left to the default so nobody later writes `CASCADE` and finds out from an
auditor; the mutation raises `23503`. An account **without** entries has a balance of zero by invariant 88, so
there is nothing worth fabricating by dropping and re-creating it. Under `two-role` the app role is granted no
`DELETE` at all, which closes that case a second time; under `single-role` the FK is the only layer, and it is
the layer that holds against the owner anyway. A fourth trigger would guard a state the FK already refuses, and
the corpus's own live defect 6 is a mechanism built twice.

**`TRUNCATE`, which the first draft never named at all.** Invariant 88 claims "regardless of role and of
ownership" and the fail-posture table had rows for a direct `UPDATE`, a non-zero `INSERT` and a `DELETE` and
none for the one verb that takes none of them. It is covered, and only transitively, which is why it now gets
the same paragraph `DELETE` got instead of being left to be rediscovered. Verified on a live server, as the
**owner**: `TRUNCATE billing_accounts` alone is refused — *"cannot truncate a table referenced in a foreign key
constraint"* — by the same `ON DELETE RESTRICT` FK from `billing_ledger_entries`; and `TRUNCATE
billing_accounts CASCADE` cascades to the entries table, where `0013`'s statement-level `BEFORE TRUNCATE`
trigger (*"all four, `TRUNCATE` included"*) raises `42501` and takes the whole statement with it. Two tiers,
neither of them a grant, both holding against the owner.

The consequence of it being transitive is stated rather than left implicit: **the day `billing_accounts` has no
dependent FK, `TRUNCATE` on it is open again.** So the FK is not merely an integrity constraint here, it is
load-bearing for invariant 89, and invariant 89's proof rows are three and not one — `DELETE` with entries,
`TRUNCATE` alone, `TRUNCATE … CASCADE` — because a proof that only exercises the verb the design remembered is
how the design forgets the other two.

### 2.4 · The doctor query, pinned

`F26` is right that the query is the whole check and the corpus never writes it. The first draft wrote one
query and it could not run over the table list it was specified to run over. Two things were wrong; both were
executed on a live server.

**It raised `42703` on the second table.** `has_column_privilege(role, oid, 'balance', 'UPDATE')` raises when
the relation has no such column: on a table without it the server answers `ERROR: column "balance" of relation
"t_nocol" does not exist`. The `WHERE` was `c.relname = ANY(?)` over the whole money table list, of which only
`billing_accounts` carries `balance`/`held_balance`. So the probe aborted on the first money table without
them — or the list was one table, in which case §1.3's "inspecting zero is a refusal" was a floor over a set of
one and invariant 86's ownership clause was unchecked for every relation but that one.

**And `pg_has_role(…, 'USAGE')` reads green in the deployment it was sold as catching.** Verified: with
`CREATE ROLE app_ni NOINHERIT; GRANT owner_r TO app_ni`, `pg_has_role('app_ni','owner_r','USAGE')` is **false**
while `'MEMBER'` is **true**; that same principal then issues `SET ROLE owner_r` and
`has_column_privilege(current_user,'accts','balance','UPDATE')` is true and the `UPDATE` succeeds. `'USAGE'`
answers "are the owner's privileges available *without* `SET ROLE`"; `'MEMBER'` answers "can this principal
*become* the owner". Only the second is the question. `'MEMBER'` is also the superset — an inheriting member
reads true for both — so it catches the inheriting case the first draft was reaching for **and** the
`NOINHERIT` case it missed.

So it is two queries in the one pass of §1.3, and each names only what it can answer.

**Query A — ownership, role and policy state, over the whole resolved table list.** It names no column, so it
cannot raise `42703`:

```sql
SELECT c.relname                                         AS table,
       c.relowner::regrole::text                         AS owner,
       pg_has_role(?, c.relowner, 'MEMBER')              AS app_is_or_can_become_owner,
       has_table_privilege(?, c.oid, 'INSERT')           AS table_insert,
       has_table_privilege(?, c.oid, 'UPDATE')           AS table_update,
       has_table_privilege(?, c.oid, 'DELETE')           AS table_delete
  FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
 WHERE n.nspname = ? AND c.relkind = ANY(?) AND c.relname = ANY(?)
```

**What Query A deliberately does not select is the RLS state**, and an earlier draft of this section did select
it: `relrowsecurity`, `relforcerowsecurity` and a `pg_policy` count, off the identical `FROM` clause. That is
the second copy §1.3 promises this document will not build, written into the section that promises it. Core's
`probeRlsCatalog` returns all three for the same schema and table list, and §1.3's ask to core adds the fourth,
`policyRoles` from `pg_policy.polroles`. Query A adds only what core's row has no reason to carry: who owns the
relation, whether the app principal is or can become that owner, and the three table-level privileges.

**Query B — column privileges, restricted by a join to `pg_attribute` rather than by hope.** The `attnum` form
takes the column that the join proved exists, so the query returns rows only for relations that carry the
column and raises on none of them:

```sql
SELECT c.relname, a.attname,
       has_column_privilege(?, c.oid, a.attnum, 'UPDATE') AS col_update,
       has_column_privilege(?, c.oid, a.attnum, 'INSERT') AS col_insert
  FROM pg_class c
  JOIN pg_namespace n  ON n.oid = c.relnamespace
  JOIN pg_attribute a  ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
 WHERE n.nspname = ? AND c.relkind = ANY(?)
   AND c.relname = ANY(?) AND a.attname = ANY(?)
```

Verified: query B over a three-table list where one table carries `balance` returns exactly that one row and no
error, where the literal-column form raised.

- **`has_column_privilege`, not `information_schema.column_privileges`.** The information-schema view reports
  *explicit grants*; the function answers the question that matters — can this role write this column, by any
  route, including a table-level grant, ownership, or membership in an owning group.
- **`relkind = ANY(?)`, bound, not the literal `'r'`.** The first draft pinned `'r'` in two places and coupled
  them with a sentence — *"partitioning the entries table must extend it to `('r','p')` in both places at
  once"* — which is precisely the shape `00-foundation.md` §5.8 forbids: a coupling between two constants is
  pinned by an architectural spec, never by a comment. So there is one constant,
  `CONTO_PROBED_RELKINDS = ['r', 'p'] as const`, bound into both queries and into core's probe, and a spec
  asserts all three call sites read it. Verified that this matters: a partitioned parent has `relkind = 'p'`,
  a probe filtering on `'r'` returns **zero** rows for it, and `ENABLE`/`FORCE ROW LEVEL SECURITY` both apply
  to the parent — so a partitioned money table under a correct policy would have read as "not found" and a
  partitioned money table under **no** policy would have read the same.

**Policy state, not policy existence — the `tgenabled` lesson applied where the first draft did not apply it.**
Invariant 91 was listed as held by `CREATE POLICY`, which is to say held by the statement that asserts it.
Nothing read `relrowsecurity`, `relforcerowsecurity` or `polroles` anywhere, even though
`ALTER TABLE … NO FORCE ROW LEVEL SECURITY` is the same owner action §"What this does not buy you" fears, and
even though core's `probeRlsCatalog` already returns the first three columns from the same `FROM` clause.
They come back on core's row, not on a second query of ours:
`assertRowScopeRlsPresent` already refuses on ENABLED / FORCED / at-least-one-policy, and the `policyRoles`
field §1.3 asks core to add is what carries `polroles`. It is compared against a **declared allowlist** of the
two policies in this design that are deliberately role-restricted, `conto_movement_integrity` (§2.1.3) and
`conto_sweep_read` (§4.2), rather than against a blanket "none". A blanket rule would have to be broken by the
design itself on its first day, and a rule broken on day one is a rule nobody trusts on day four hundred.

A second consumer reads `pg_trigger` for the guard trigger set **and its state**, and the predicate is
`tgenabled IN ('O','A')`. It is not `tgenabled <> 'D'`, which an earlier draft of this section wrote and which
`18-ledger-chain-and-verification.md` §7 asked to have narrowed. That ask is granted here, because this
document owns the predicate and the doctor row that reads it.

> **Executed on PostgreSQL 14.24**, the corpus floor, with `session_replication_role` at its default `origin`.
> One table, one `BEFORE UPDATE` guard raising `insufficient_privilege`, driven through all four states:
>
> | `tgenabled` | how it gets there | the guarded `UPDATE` |
> |---|---|---|
> | `O` | the default | refused |
> | `A` | `ENABLE ALWAYS TRIGGER` | refused |
> | `R` | `ENABLE REPLICA TRIGGER` | **succeeded**, balance went to 1000000 |
> | `D` | `DISABLE TRIGGER` | **succeeded**, balance went to 42 |
>
> So `<> 'D'` reads green over a guard that no longer fires, and `ENABLE REPLICA TRIGGER` is a one-statement
> disable that the catalog still shows as enabled. `IN ('O','A')` is the set that actually fires on the origin
> path. `23-the-invariant-ledger.md`'s description of `'R'` as "also enforcing" is contradicted by this run and
> is corrected there.

The same gap is what the existing
[audit_immutability_control.ts](packages/core/src/services/compliance/controls/audit_immutability_control.ts)
never checks: its query selects `t.tgname` and nothing else, so a disabled immutability trigger reads green in
shipped code today. That is a live repo defect, not an aside, and §7 files it as its own item.
A trigger that exists but is disabled is a trigger the catalog still lists, and a trigger set to replica is one
the catalog does not even list as disabled.

**And a third consumer that inspects the right set.** §2.1.1's residual is a trigger on *any* table that writes
the accounts table at depth 2, so the check that matches it enumerates every non-internal trigger **in the
database** whose function body mentions the accounts table, not the triggers attached to that table:

```sql
SELECT n.nspname, c.relname AS on_table, t.tgname, p.proname, t.tgenabled
  FROM pg_trigger t
  JOIN pg_class     c ON c.oid = t.tgrelid
  JOIN pg_namespace n ON n.oid = c.relnamespace
  JOIN pg_proc      p ON p.oid = t.tgfoid
 WHERE NOT t.tgisinternal AND p.prosrc ILIKE '%' || ? || '%'
```

Verified: run against the reproduction of §2.1.1 it returns both conto's own materialiser and the unrelated
host trigger the closed-set check could not see. It is an `error`-severity doctor row listing every trigger
outside conto's own published set, and it is **a detector, not a discriminator**: `prosrc` is source text, so a
trigger that builds the table name dynamically is invisible to it. That limit is in "What this does not buy
you" rather than in a footnote, because a detector sold as a closed set is how §2.1.1 went wrong the first
time.

---

## 3. The platform scope, decided once for the corpus

`partyTenantScope` returns *"the tenant the money belongs to, or `null` only for the platform"*
(`02-money-and-parties.md` §2) while invariant 33a demands a **non-null** `tenant_id` derived from that same
function on every money table. Platform rows are not hypothetical: the transit account is per provider, the
provider-fee expense account is the platform's, and wave 1b's `down()` *"refuses if any non-platform account
exists"*. Both of the corpus's exits fail — `NULL` leaves `UNIQUE (tenant_id, idempotency_key)` inert on the
declared PostgreSQL 14 floor and makes the row invisible to the policy; `NOT NULL` is defect `S3` reborn.

**The decision: a reserved, non-null platform scope, and a signature that cannot produce a null.**

```ts
export type TenantScope =
  | { readonly kind: 'tenant'; readonly tenantId: string }
  | { readonly kind: 'platform' }

export function partyTenantScope(p: Party): TenantScope      // total; never null
export function scopeColumnValue(s: TenantScope): string     // the ONLY writer of tenant_id

/**
 * The value a platform-scoped money row carries in `tenant_id`. Not host-tunable:
 * a host-chosen value could name a real tenant, and the collision is unrecoverable.
 */
export const CONTO_PLATFORM_SCOPE_ID = '00000000-0000-0000-0000-000000000000'
```

The discriminated return is what makes this structural rather than disciplined: there is no `null` for a caller
to write into a column, and `scopeColumnValue` is the single funnel — the same shape as `signedDelta` being the
one place a direction becomes a signed delta.

Three properties of the chosen value, each checked rather than assumed:

1. **It is a `uuid`**, so the column type does not change and the policy's `::text` cast keeps working.
2. **It satisfies `SAFE_IDENT`**, so `setTenantRlsGuc`'s `assertSafeIdentifier` accepts it as a GUC value
   ([rls.ts:74](packages/core/src/services/isolation/rls.ts#L74)). A random opaque sentinel would have to be
   audited against that regex; the nil UUID is already inside it.
3. **It is not a valid UUID v4** — the version nibble is `0`, and `UUID_V4`
   ([identifier.ts:1](packages/core/src/services/isolation/identifier.ts#L1)) demands `4`. Every built-in
   resolver gates on `isUuidV4`. But `resolver.ts:115-117` documents that a **custom** resolver may return an
   opaque non-UUID id, and `SAFE_IDENT` would accept the nil string, so this is a strong prior and not a
   guarantee. It is therefore checked: boot refuses with `platform_scope_collision` when the `tenants` table
   holds a row with that id, and a doctor row repeats the query, because a tenant created after boot is outside
   what boot can see. Conto does not own the `tenants` table, so this cannot be a `CHECK`; that tier drop is
   named here and again in the honesty bound.

A `vendor` whose `tenantId` is `null` resolves to `{ kind: 'platform' }`, which settles the secondary
ambiguity the audit flagged: a vendor the platform onboarded rather than a tenant is the platform's
counterparty, and its money is platform money. The alternative — throwing — would make a legal `Party` value
unrepresentable in the column every money table needs.

The proof that this is not decoration: two identical inserts of `(CONTO_PLATFORM_SCOPE_ID, key)` into the
idempotency-bearing table must raise `23505`. That row did not exist because the value being inserted did not
exist, which is how a structural hole hides behind a full-looking table.

### 3.1 · What the sentinel costs, which is a whole key space

That proof only asserts the safe direction, and the sentinel has a cost the first draft did not name. Every
platform row across every tenant and every provider now carries the **same** `tenant_id`, so
`UNIQUE (tenant_id, idempotency_key)` gives platform movements one **global** key space — which is what
Invariant 14 means by "never global" and what defect `S7` exists for. Verified on a live server: two
*unrelated* platform movements, one derived for tenant A and one for tenant B, deriving the same key string,
collide with `23505` and the second is lost, while the identical pair under tenant-scoped ids inserts twice and
is correctly kept apart.

That is not an argument against the sentinel — every alternative in §3 is worse — it is a **requirement it
places on the key**, and the key is not this document's to design. `20-movement-identity-and-the-outbox.md`
owns the derived idempotency key, and what this document needs from it is one property, stated so that document
can hold it or refuse it: **a platform-scoped movement's derived key carries the scope the movement originated
from.** With `tenant_id` pinned to a constant for those rows, the key is the only place the originating tenant
can still live, and uniqueness for the entire platform side of the ledger rests on it alone. The proof that
belongs beside the safe one is its inverse: two platform movements originating from different tenants,
otherwise identical, must **both** insert. It is listed in §4.5 and it fails today.

---

## 4. Row-level isolation, completed

Nine of the seventeen tables on the corpus's RLS list are created by channels that ship no RLS stub, and
eleven more money tables are absent from the list entirely — including `billing_provider_identities`, which is
the tenant-to-provider mapping invariant 3 resolves inbound events from, and `billing_payment_methods`, which
holds tokens and last four. The headline profile *SaaS issuing its own invoices* excludes `marketplace`, so
`0043` never runs there and the gap is not temporal, it is permanent.

### 4.1 · The list becomes a derived artifact

```ts
interface CapabilitySpec {
  // …requires, migrations, engines, entry as declared in 11-migrations.md §3
  /** Tables THIS channel creates that go under a policy. Required: an empty array must be WRITTEN. */
  readonly rlsTables: readonly string[]
  /** Tables this channel creates that deliberately do not, each with a written reason. */
  readonly rlsExempt: readonly { readonly table: string; readonly why: string }[]
}
```

The floor on that reason is `DEFAULT_CONTO_RLS_EXEMPT_REASON_CHARS` in `src/constants.ts`, read by the gate and
by its fixtures. The first draft wrote "≥20 characters" in the prose and "a 40-character reason" in the fixture
table, which is two numeric thresholds as literals in a gate and its test, and `00-foundation.md` §5.8 says
every numeric bound is a `DEFAULT_*`/`MAX_*` pair and no threshold is a literal in source. The fixture asserts
against the constant, so the two cannot drift into disagreeing about what a written reason is.

The gate — `scripts/check-conto-invariant-33.mjs`, named per `14-execution-plan.md` §7's own convention
(`scripts/check-conto-invariant-N.mjs`), which is what `F31` found missing — asserts **set equality in both
directions** per capability: every table the channel's stubs create appears exactly once across `rlsTables` and
`rlsExempt`, and every `rlsExempt` entry names a table the channel actually creates. A subset check would let a
forgotten table pass; the reverse check kills the stale exemption, which is the obsolete-entry rule
`AI_NO_SILENT_GUARD_ALLOWLIST` already enforces.

Its anti-inert floor: it reports capabilities walked, stubs parsed and tables classified, and a run that
classifies zero tables is red. Its `--self-test` ships four fixtures against a synthetic capability whose
channel creates `billing_fixture_control`:

| Fixture | Must |
|---|---|
| the table in neither list | be flagged, **naming the table** |
| the table in `rlsTables` | pass |
| the table in `rlsExempt` with a reason of `DEFAULT_CONTO_RLS_EXEMPT_REASON_CHARS` characters | pass |
| `rlsExempt` naming `billing_fixture_absent`, which the channel does not create | be flagged |

The three-fixture shape (one known-bad, two known-good) is
[check-backoffice-isolation.mjs:55-70](scripts/check-backoffice-isolation.mjs#L55-L70)'s; the fourth is the
one that guard lacks and that lets an exemption outlive its subject.

**Seven channels, not two milestones.** This reverses `11-migrations.md` §6.3, which chose two RLS stubs
because seven would be seven files. The cost argument was sound and the consequence is not: the 36-file profile
never reaches the second milestone. Four more stubs land (`commitments`, `usage`, `pricing`, `documents`), each
the tail of its own channel and each generated from that channel's `rlsTables` rather than hand-maintained, so
the price is four files and not four lists.

### 4.1.1 · What this gate cannot reach, and the tier that can

`subscriptions` declares `rlsTables: []` **and `rlsExempt: []`**. The first draft gave it two exemption rows,
for `billing_subscriptions` and `billing_processed_events`, and the gate's own reverse check would have flagged
both on its first run: the `subscriptions` channel's only stub is
`0044_rekey_billing_processed_events_by_provider`, which **creates nothing**, so neither table is a table that
channel creates. A worked example that fails its own gate is a gate nobody ran.

The deeper fact is the one that matters. `billing_customers`, `billing_subscriptions`,
`billing_processed_events` and `billing_usage_events` are created by today's pre-existing stubs `0001`–`0006`,
which belong to **no conto capability channel** (`11-migrations.md` §6: `subscriptions` owns four tables and
one new stub, and that stub alters rather than creates). A gate that walks capability stub source cannot reach
them by construction, and no count of "tables classified" will ever climb to them. This is where `F7` and `F30`
actually still live, and no build-tier scan closes it.

**So the runtime tier does, and it is the probe that already exists.** §1.3's pass runs on the backoffice
connection at boot. Its table list for the RLS half is **not** the capability scan's list — that is the list
that cannot see these four — it is the catalog's own answer: every relation in the backoffice schema whose name
matches the conto money prefix, whatever stub created it, at `relkind = ANY(CONTO_PROBED_RELKINDS)`. Core's
`assertRowScopeRlsPresent` then refuses on ENABLED / FORCED / at-least-one-policy / `NOT NULL` scope column.
That is F7's asked-for runtime oracle — *install the profile, fail on any `billing_*` relation with
`relrowsecurity = false`* — which the first draft declined while specifying a boot probe on that exact
connection.

The four inherited tables become rows in **one** literal, `CONTO_RLS_CATALOG_EXEMPTIONS`, checked by the probe
rather than by a stub scan, each with the reason it is there:

| Relation | Why it is not under a conto policy |
|---|---|
| `billing_subscriptions` | `tenant_id` is nullable (`N14`, `R7`); a policy over a nullable scope column returns zero rows for exactly the rows it would protect |
| `billing_processed_events` | same, and `0044` re-keys it by provider without making the column `NOT NULL` |
| `billing_usage_events` | created by `0005`, superseded by `billing_usage_ledger` in the `usage` channel; it is read-only history after wave 3 |
| `billing_customers` | after `0009` it is a **view**, so it takes no policy of its own; its isolation is `billing_provider_identities`' policy under `FORCE`. §5 |

The probe refuses on any money relation that is in neither the catalog's policied set nor this literal, and it
refuses on any literal row naming a relation that no longer exists — the same set equality in both directions
the build gate applies to channels, applied at the tier that can see these four. Two gates, two corpora, one
rule, and each says out loud which relations it cannot see.

### 4.2 · The policy conto writes, and where it diverges from core's

Core's stub is the base and is not rewritten: it already issues `ENABLE`, **`FORCE ROW LEVEL SECURITY`**
([enable_rls_backoffice_isolation.stub:58](packages/core/stubs/migrations/enable_rls_backoffice_isolation.stub#L58)),
and the fail-closed predicate `("tenant_id")::text = nullif(current_setting('app.backoffice_tenant_id', true), '')`.
`FORCE` is what makes the whole model work at a host where the owner reads the table, and it is why `F30`'s
"PG-15 trap" framing does not survive: `security_invoker` is not needed anywhere in this design.

Two deliberate divergences, each pinned by a spec comparing conto's emitted DDL against the inherited stub's —
the shape `contracts_testkit_ddl_matches_stubs.spec.ts` already uses to keep a helper's DDL from drifting from
a stub's:

1. **A missing table raises instead of being skipped.** Core's backoffice stub wraps each table in
   `IF to_regclass(…) IS NOT NULL`, because *"the satellite tables are individually opt-in, so a missing one is
   normal"* (`:52-53`). For conto it is not normal: the RLS stub is the tail of the channel that just created
   the tables, so a missing one is a bug and a silent skip is a migration that succeeded having applied zero
   policies. Conto copies the **tenant** stub's posture (`RAISE EXCEPTION`,
   `enable_rls_tenant_isolation.stub:54-56`) instead.
2. **`WITH CHECK` admits the platform scope; `USING` does not.**

```sql
CREATE POLICY conto_tenant_isolation ON <schema>."billing_ledger_entries"
  USING      (("tenant_id")::text = nullif(current_setting('app.backoffice_tenant_id', true), ''))
  WITH CHECK (nullif(current_setting('app.backoffice_tenant_id', true), '') IS NOT NULL
              AND (("tenant_id")::text = nullif(current_setting('app.backoffice_tenant_id', true), '')
                   OR ("tenant_id")::text = '<CONTO_PLATFORM_SCOPE_ID>'));
```

The asymmetry is forced by double entry. A commission movement writes a tenant-scoped debit and a
platform-scoped credit in one transaction; under a symmetric `WITH CHECK` the platform leg is refused and no
movement that pays the platform can ever commit. Admitting the platform scope on the write side lets a tenant
session **write into** the platform's ledger and never **read** it back, which is what the money model actually
requires.

**The `IS NOT NULL` conjunct is not decoration; without it the asymmetry converts a fail-closed write path
into a fail-open one.** Verified on a live server against the first draft's predicate: with
`app.backoffice_tenant_id` **unset entirely**, `INSERT … VALUES (…, '00000000-…')` **succeeds** while the
tenant-scoped insert in the same session is refused. `F8`'s adversarial verdict credited exactly that loud
failure — *"with the GUC unset every INSERT into billing_ledger_entries raises 42501"* — as the reason the
unwired-GUC impact was overstated, and the first draft removed the signal for platform rows: an unwired or
forgotten GUC would have quietly written platform-scoped money instead of raising. Guarding the platform arm on
the GUC being set restores it. Verified after the change: with the GUC unset the platform write is refused, and
with it set to tenant A both legs of the commission still commit. Note that `nullif` is deliberate **here** and
`coalesce` is deliberate in §2.1 — in a policy the three-valued result is what makes the predicate fail closed;
inside the guard's negated conjunction it is what made it fail open.

What the remaining asymmetry costs is a write surface, not money: the legs are built by a named recipe
(invariant 29), `addEntry` is private, the deferred double-entry trigger of §2.1.3 refuses an unbalanced
commit, and the balance writer of §2.1.2 means nothing reaches a materialised platform balance except through
the entry trigger — a sentence that is now true because §2.1.2 made it true, and was false when the first draft
wrote it. It is stated again in the honesty bound because it is the one place this design deliberately opens a
door.

**And the trap that would have made the view return nothing.** No conto policy carries a `TO <role>` clause on
the tenant-isolation path. Permissive policies union, and base-table access through a non-`security_invoker`
view is checked as the **view owner** — so a policy restricted `TO <app role>` simply would not apply when the
app reads through the view, no permissive policy would match, and every read would return zero rows with no
error. There are exactly two role-restricted policies in this design, `conto_movement_integrity` (§2.1.3) and
the sweep one, and both add rather than replace:
`CREATE POLICY conto_sweep_read ON <t> FOR SELECT TO <sweep role> USING (true)`, with no `WITH CHECK` and with
only `GRANT SELECT` behind it.

#### The rule applied to the design's own view, which is where the first draft stopped

Having derived that rule, the first draft did not apply it to the one view it ships. Verified on a live server:
the sweep role reads **2** rows directly from the base table under `conto_sweep_read`, and **0** rows through a
view owned by the owner role — the `TO <sweep role>` policy never applies there, only the GUC policy does, and
with the GUC unset (which is the sweep posture) that is zero rows, silently. §4.4 assigns the doctor's
money-table queries and per-provider reconciliation the `sweep-role` posture; §4.5's cross-check compares the
sweep count against the RLS-disabled count and would have passed, because it compares base tables and never
touches `billing_customers`; and §5 grants `SELECT` on the view to the app role only. Four mechanisms, all
green, over a sweep that reads nothing.

The resolution is the cheap one, because the expensive ones are worse. **A `sweep-role` sweep reads base
tables, never views**, and that is a rule with a mechanism rather than a note: `billing_customers` carries no
`GRANT SELECT` to the sweep role at all, so a sweep that reaches for the view gets `42501` at the first
statement instead of a plausible empty result. The alternatives were considered and declined — giving the view
`security_invoker` raises the floor to PostgreSQL 15 above the declared 14 (`S6`, `N8`), and giving the sweep
role its own GUC value means a second scope vocabulary for one reader. A refusal the operator sees beats a
zero the operator believes, which is the same argument §1.3 makes about inspecting zero tables.

**That `42501` is a `two-role` guarantee, and under `single-role` there is no refusal to be had.** Ruling 2 of
the repair round's shared decisions says a posture that holds under one topology and not the other must carry
the qualifier in its own sentence, and this is the posture that most needs it. Under `two-role` the mechanism
is exactly as described: the sweep principal is not the owner, it holds no `GRANT` on the view, and the read
raises `ERROR: permission denied for view billing_customers`. Under `single-role` the sweep principal **is**
the owner, ownership carries `SELECT` with no `GRANT` to withhold, and the view read succeeds and returns zero
rows silently, which is precisely the plausible empty result the rule exists to prevent. Withholding the grant
cannot help, because there is no grant in play.

So under `single-role` the base-table rule is not enforced by the database and has to be enforced above it: the
`sweep-role` posture is refused at boot for a `single-role` host unless `acknowledgeSingleRoleDatabase` is set,
and §7's topology doctor row carries the posture in its payload so an acknowledged host reads *unenforced*
rather than *green*. It is not a sixth doctor row: the condition it reports is the topology, which already has
one, and a second row over one condition is the drift this bundle is being repaired for. There is a worse repair
available and it is named here so nobody reaches for it later. Writing the policy `TO <the one role>` instead
would make the sweep work, and it would also hand the request-serving principal a standing scope-blind read of
every money table with the GUC unset, which is the cost §2.1.3 accepts for `conto_movement_integrity` alone,
multiplied by the whole table list.

### 4.3 · Who sets the GUC, and the accessor that makes it unavoidable

Nothing in the repo sets `app.backoffice_tenant_id`: the name appears in the stub and in one prose line of
`docs/start/concepts.md` and nowhere else. But the **setter already exists** for the sibling GUC and takes the
name as an option — [`withTenantRls(tenantId, fn, { gucName, connectionName })`](packages/core/src/services/isolation/rls.ts#L135),
binding all three arguments of `set_config` with `is_local = true`
([rls.ts:91](packages/core/src/services/isolation/rls.ts#L91)) so the value cannot survive a commit onto a
pooled connection. Conto **consumes it**; building a second GUC setter would be the duplication this bundle
exists to remove.

```ts
// src/ledger/scope.ts — the ONE place a money query acquires a connection.
export function withContoScope<T>(scope: TenantScope, fn: (ctx: ContoScopeContext) => Promise<T>): Promise<T>
```

**The parameter is a `TenantScope`, not a `Party`, and that is a correction rather than a preference.** The
first draft took a single `Party`, and a commission movement spans a tenant leg and a platform leg in **one**
transaction — so the signature invariant 92 calls the structural guarantee could not express the operation
Invariant 91 calls forced by double entry. It takes the scope directly, `partyTenantScope(p)` being how a caller
that holds a party gets one, and the transaction it opens sets the GUC **once**, to the session scope. The
platform leg is written inside that same transaction under the asymmetric `WITH CHECK`, and its balance is
materialised by the writer's own rescope (§2.1.2). There is no second GUC and no second transaction: the
scope-crossing lives entirely in the two triggers, which is the only place it can be audited.

`ContoScopeContext` hands back **repositories already bound to the transaction**, not a bare `trx`. That
matters because of a documented trap: a query inside `withTenantRls` that ignores the `trx` runs on a different
pooled connection where the GUC is unset and gets zero rows, *"no leak, but no data either"*
([rls.ts:117-121](packages/core/src/services/isolation/rls.ts#L117-L121)). If the callback never receives an
unbound model, there is nothing to forget, and the guarantee moves from a scan to a signature.

That is also the structural answer to `F29`. `check-backoffice-isolation.mjs` matches `<Model>.query(` and
accepts any occurrence of the string `tenant_id` within six lines, so `.find`, `.first`, a builder held past
the window, `.orderBy('tenant_id')` and a raw `db.from(qualifyBackofficeTable(…))` all pass. Extending the
regex would be a bigger proximity match. Instead the rule is a **closed set**: `qualifyBackofficeTable` and
every `BackofficeBaseModel` money model are imported by `src/ledger/scope.ts` and by nothing else in the money
modules. A closed set is decidable; a proximity match is a heuristic that has already been shown to be
permissive.

**Two things about that closed set are consumed, not specified here, because the first draft specified both
twice.**

- **The module list is `MONEY_CRITICAL_MODULES`.** `12-system-of-record.md` `SR2` already declares it as one
  `as const` literal with six consumers, precisely because four ad-hoc lists diverge and a money module that
  falls off one of them escapes six gates at once. The first draft wrote a fourth list —
  `src/ledger/`, `src/documents/`, `src/marketplace/`, `src/usage/` — which both **dropped** `src/money/` (the
  module `00-foundation.md` §5.7 names first) and **added** `src/usage/`, with no note that either moved, so a
  money model imported from `src/money/`, `src/commitments/`, `src/pricing/`, a command or a job satisfied the
  scan. This document writes no directory list. It names `MONEY_CRITICAL_MODULES` and is a **consumer** of it;
  if `src/usage/` is not on that literal, that is a patch to `12-system-of-record.md`, not a list here.
- **The closure scanner is invariant 63's.** `check-conto-import-closure.mjs` already ships a
  `Record<PublicEntry, readonly string[]>` with a counter and a per-entry child-process spec. The closed set
  above is an **entry in that Record**, not a second scanner. A second import-closure mechanism beside an
  existing one is the duplication this bundle exists to remove, and the first draft added one three sections
  after refusing a fourth trigger on that exact ground.

The GUC's **name** is core's, and it is a stub literal rather than an exported constant, which is a drift
surface. Wave 0's ask to core gains a third item alongside `B2`'s per-tenant selection and `B4`'s capability
publish: export `DEFAULT_BACKOFFICE_RLS_GUC` from `services/isolation/rls.ts` beside `DEFAULT_RLS_GUC` and have
the stub read it. **If core says no**, conto declares the constant itself and a scan pins it against the stub's
literal — the alternative is declared rather than assumed, per `03-ledger-and-data.md` §3's rule for asks.

### 4.4 · Every sweep declares a posture

Core's stub is explicit that a cross-tenant sweep *"needs the GUC UNSET — under this policy it would otherwise
return zero rows"* (`:26-29`), and conto is built on sweeps. So the posture becomes a total `Record` and a new
sweep without one does not compile:

```ts
export type SweepPosture = 'per-tenant' | 'sweep-role'
export const SWEEP_POSTURES: Record<ContoSweepId, SweepPosture>
```

| Sweep | Posture | Why |
|---|---|---|
| per-provider reconciliation | `sweep-role` | reads across every tenant; writes nothing. **Base tables only**, per §4.2 |
| the doctor's money-table queries | `sweep-role` | counts only. **Base tables only** — a `sweep-role` read of `billing_customers` is `42501`, by design, rather than a zero |
| the checkpoint refold | `per-tenant` | it **writes** a checkpoint, and the sweep role cannot |
| `tenant:conto:usage:reconcile` | `per-tenant` | writes rollups |
| the idempotency purger | `per-tenant` | deletes |

`validate_config.ts` refuses at boot when any sweep declares `sweep-role` while `sweepConnectionName` is unset,
through the single `fail()` funnel — the same shape as `routing` having to be a key of `configured`
(`04-extension-and-adoption.md` §6.2). A silent fallback to per-tenant iteration would be an O(tenants) cost
nobody chose. A per-tenant sweep visits `conto.operations.sweepBatchTenants` tenants per round
(`DEFAULT_CONTO_SWEEP_BATCH_TENANTS` / `MAX_CONTO_SWEEP_BATCH_TENANTS`).

### 4.5 · The proof that an unwired GUC is not green

Both existing RLS assertions in the corpus test only the negative direction — *"a query with no GUC sees no
other party's rows"* and catastrophe A8's *"zero rows and a named refusal"*. A system that folded zeros because
nobody wired the GUC satisfies the first and would fail the second only if the refusal fires. The positive
direction does not exist anywhere. The rows below are what has to be asserted, and they live in a
second literal of this document's own. That was an open question during the repair round and
`23-the-invariant-ledger.md` has since ruled on it in this document's favour; the end of this section records
the ruling and the obligations that came attached to it.

```ts
export interface RlsIsolationProof {
  readonly seededOwn: number        // > 0, asserted
  readonly seededOther: number      // > 0, asserted
  readonly seededPlatform: number   // > 0, asserted
  readonly spec: string             // existence checked on disk
}

/** Total over the money tables in the resolved capability set. A table with no proof does not compile. */
export const RLS_ISOLATION_PROOFS: Record<ContoMoneyTable, RlsIsolationProof>
```

The table name moved from a field to the key, which is what makes obligation 1 below mechanical rather than
aspirational: an array of rows carrying their own `table` can omit a table and still be a well-typed array.

Each row runs three reads on one seeded fixture: with the GUC set to tenant A the query returns **exactly**
`seededOwn` rows and every row's `tenant_id` is A; with it unset it returns zero **and** the named refusal
fires; with it set to `CONTO_PLATFORM_SCOPE_ID` it returns exactly `seededPlatform`. `seededOwn > 0` is the
anti-inert floor — a fixture that seeded nothing agrees with an unwired GUC, and that is the exact false green
this literal exists to make impossible. A fourth read runs the reconciliation sweep under the sweep role and
asserts the same count as with RLS disabled, **against the base table**, per §4.2's rule that a `sweep-role`
sweep never reads a view.

**Three of those reads would have passed while the platform defect of §2.1.2 was live**, and that is the more
important thing this section had wrong. Each read sets the GUC to one posture and checks that posture against
itself; none of them writes under a **tenant** GUC and then reads what the write did to the **platform** scope,
which is the only sequence §4.2's asymmetry actually creates. `seededOwn > 0` is a real anti-inert floor for
the read half and buys nothing at all against the write half. So the literal gains the direction that fails
today, and it is the direction, not the count, that is the proof:

| Proof | What it does | What it asserts |
|---|---|---|
| `writtenPlatformLegVisibleToItsOwnScope` | under a **tenant** GUC, write a two-leg commission through the recipe | read back under the platform GUC: a non-zero row count **and** the platform account's `balance` moved by exactly the platform leg's amount. Fails today: the count is right and the balance delta is zero |
| `unbalancedTwoScopeMovementStillRefused` | the same, with the legs deliberately not summing to zero | `P0001` at `COMMIT` from the deferred trigger of §2.1.3, proving scope-blindness did not cost the check |
| `platformWriteRefusedWithNoGuc` | GUC unset, insert a platform-scoped row | `42501`, the signal §4.2's first draft removed |
| `unrelatedPlatformMovementsBothInsert` | two platform movements originating from different tenants, otherwise identical | both insert. Fails today, and it is `20-movement-identity-and-the-outbox.md`'s key derivation that has to make it pass (§3.1) |

The first three are the balance defect's proof, its inverse and its guard. A guarantee whose failing proof is
written after the fix is a guarantee nobody can regress.

**On the literal's shape, `F31` asked for a fifth `DbGuaranteeProof` kind plus widening `expect` to
`PgErrorCode | 'zero-rows'`.** RLS's **write** half raises a real SQLSTATE — a `WITH CHECK` violation is
`42501`, verified — so it belongs in the existing proof literal as rows, needing only a `'policy'` kind, with
`expect` unchanged. Its **read** half fails by silence, and a guarantee whose failure mode is silence does not
sit well in a table whose contract is "this mutation raises this code".

That was an argument, not a ruling, and `23-the-invariant-ledger.md` has since made the ruling. It owns the
shape of `DbGuaranteeProof`; this document contributed the four rows above, the `'policy'` kind, and the need
for an outcome that is a row count rather than a SQLSTATE. Doc 21 reached the opposite conclusion and asked for
`expect` to be widened to `PgErrorCode | null`.

**The ruling: `expect` is not widened, and `RLS_ISOLATION_PROOFS` stands as a second literal.** The `'policy'`
kind is granted, so RLS's **write** half is rows in `DB_GUARANTEE_PROOFS` like any other mutation that raises.
The **read** half stays here, because the two literals are total over different things: `DB_GUARANTEE_PROOFS`'
contract is *"this mutation raises this code"* and `db-guarantee-mutation` injects a mutation and catches a
SQLSTATE, so a row whose expected outcome is *zero rows affected* is a row that harness cannot run at all.
Widening the field would make the type admit rows its own floor gate has to skip, which is one literal silently
meaning two things. Doc 21's losing argument is recorded there: one literal is easier to gate than two, and it
is right that a second literal is a second thing to keep total.

**Three obligations came with the grant, and they are this document's to meet**, because a second literal that
is weaker than the first is how the corpus ends up with the drift it is being repaired for:

1. `RLS_ISOLATION_PROOFS` is a **total `Record`** over the tables in the resolved capability set, not an array.
   A money table with no isolation proof does not compile, which is the same shape `SWEEP_POSTURES` uses in
   §4.4 and for the same reason.
2. Every row's `spec` path is **existence-checked on disk** by the same scan that checks `DoctorCheckSpec.spec`,
   so a proof that names a file nobody wrote is a build failure rather than a green row.
3. The floor is an **assertion, not a count**: the gate asserts set equality between the Record's keys and the
   resolved money table list, so a table added later widens the gate by derivation. No number is transcribed.

Doc 20 contributes two rows to this literal rather than to `DB_GUARANTEE_PROOFS`: its two conditional
`UPDATE … RETURNING` guarantees, whose posture is that matching zero rows **is** the refusal. They are the same
shape as the read half here and they fail the same way, by silence.

---

## 5. The `billing_customers` view

`0009` turns a table into a view over `billing_provider_identities`, and the corpus's only declared consequence
is a write-path note about `INSERT … ON CONFLICT`. Four things are undecided, and one of them loses a tenant.

**Ownership and rights.** The view is created by, and owned by, the **owner** role, and it takes no policy of
its own: its isolation is the base table's policy, evaluated as the view owner under `FORCE`, reading the
invoking transaction's GUC. View grants do not inherit from the table, so `0009` issues
`GRANT SELECT ON <schema>."billing_customers" TO <app_role>` explicitly. This is the asymmetry `F38` names
correctly: a corpus that specifies privileges down to the column for the balance says nothing at all about the
view.

**Writability, and the trigger that must NOT be an `INSTEAD OF` one.** `F38` says *"a plain view is not
writable"*. That is false for PostgreSQL — a single-table view with a `WHERE` clause and a column subset is
automatically updatable, verified. The first draft's diagnosis of what is missing was right: the view cannot
supply `party_id`, which invariant 49 makes `NOT NULL` and for which no default exists, and it cannot supply
`role` or `routing_state` in a way that would survive review as a column default on a money table. Verified —
an insert through the bare view fails with *"null value in column party_id … violates not-null constraint"*.

Its prescription was wrong, and it broke the very thing it had just proved the corpus was wrong about. Verified
on a live server, both directions:

| Shape | `INSERT … ON CONFLICT (tenant_id) DO NOTHING` | `… DO UPDATE` |
|---|---|---|
| auto-updatable view, **`BEFORE INSERT` trigger on the base table** | `INSERT 0 1` then `INSERT 0 0`, one base row | updates the base row |
| the same view with **`INSTEAD OF INSERT`** | `42P10` | `42P10` |

`ERROR: there is no unique or exclusion constraint matching the ON CONFLICT specification`. An `INSTEAD OF`
trigger detaches the view from the base table's unique constraint, so the conflict target cannot resolve. So
`0009` ships **no `INSTEAD OF` triggers at all.** It ships one `BEFORE INSERT … FOR EACH ROW` trigger on
`billing_provider_identities` that fills `party_id`, `role` and `routing_state` when they arrive `NULL`. That
satisfies the stated reason, keeps the view auto-updatable, and keeps `INSERT … ON CONFLICT` working through
it — verified end to end, including `DO UPDATE SET external_id = excluded.external_id`.

**That table now carries triggers from two documents, and the whole set is enumerated here because nobody
owned it.** `21-outbound-containment.md` §3.4 adds `conto_identity_primary_since` (`BEFORE UPDATE`) and
`billing_identity_no_delete` (`BEFORE DELETE`) to the same table. Different events, no shared mechanism, and
therefore nothing either document would have noticed: the failure mode of an unowned trigger set is not a
conflict, it is a fourth trigger nobody costed against the three already there. The set is **three**, and both
the trigger-state doctor row and §2.4's database-wide source sweep read all three:

| Trigger | Event | Owner document |
|---|---|---|
| the `NULL`-filling trigger above | `BEFORE INSERT` | this document, `0009` |
| `conto_identity_primary_since` | `BEFORE UPDATE` | `21-outbound-containment.md` §3.4 |
| `billing_identity_no_delete` | `BEFORE DELETE` | `21-outbound-containment.md` §3.4 |

There is deliberately no `BEFORE TRUNCATE` arm, and that gap is named rather than closed here. A `TRUNCATE` of
the identities table takes the view's contents with it and no per-row trigger sees it, which is the lesson
`create_worm_ledger_table.stub` already records. It is the identities table's version of the `TRUNCATE` posture
§2.3 gives `billing_accounts`, and unlike that one it is not held by a dependent foreign key.

**And it makes `03-ledger-and-data.md` wrong in the corpus's favour, which has to be said in the same edit.**
That document's "what this does not buy you" declares *"Postgres does not support `INSERT … ON CONFLICT` over
views"* as a cost of the swap. For the auto-updatable form that is **false**, and the only thing that would
have made it true is the mechanism the first draft was about to ship. The corpus was declaring a limitation it
did not have and then building the cause of it. Correcting that sentence is a patch to
`03-ledger-and-data.md`, listed as such, and it changes `0010` too: with no `INSTEAD OF` triggers to drop,
`0010` retires the base-table write path rather than a trigger set.

**The foreign key, which nobody mentions.** `03-ledger-and-data.md` §4 records that
`billing_subscriptions.tenant_id` references `billing_customers`' primary key with `ON DELETE SET NULL`, ten
lines above the three-step plan, and then never says what `0009` does with it. A table with a dependent FK
cannot become a view: `0009` as specified either fails on its first run or silently discards a documented
referential behaviour. It cannot be re-pointed at `billing_provider_identities`, whose uniqueness on
`tenant_id` is **partial** (`WHERE routing_state = 'primary' AND deleted_at IS NULL`) and a partial index is not
a valid FK target. The decision: `0009` drops the FK and re-points it at the `tenants` table when
`to_regclass` finds it on the backoffice connection; where it is not reachable, no FK is created and an
`error`-severity doctor row counts `billing_subscriptions` rows whose `tenant_id` names no live tenant. That
branch is an engine guarantee downgrading to a detector, it is forced by the swap, and it is in the open
tradeoffs rather than dressed up.

**What the re-pointed FK does and does not preserve**, because the first draft claimed it preserved "the
original `ON DELETE SET NULL` semantics the `tenant_destroy` listener depends on" and that is not what the
original did. The stub's own comment says the FK is nullable with `SET NULL` *"so the `tenant_destroy`
listener can drop a `billing_customers` **row** without violating the FK"* — the event is the deletion of a
customer row. The replacement fires on the deletion of a **tenant** row, which is a different event on a
different table. Both use the words `ON DELETE SET NULL` and they are not the same guarantee, and a swap that
keeps the clause while changing the event is exactly how a referential behaviour is lost in a rename.

After the swap: `tenant_destroy` no longer deletes a `billing_customers` row, because there is no such row to
delete — it deletes or soft-deletes the identity rows, and the subscription's `tenant_id` is nulled by the new
FK when the **tenant** goes, not when the customer does. The listener's step changes from "delete the customer
row and let `SET NULL` cascade" to "retire the identities; the tenant deletion nulls the subscriptions". That
is a change to the listener, it belongs in `0009`'s wave, and naming it here is the only reason anyone will
make it.

**It also adds a coupling the package did not have: a conto foreign key onto a host-owned table.** Until now
the package never referenced `tenants` from a `billing_*` constraint. That is a tenth row on the host adoption
contract (`04-extension-and-adoption.md` §3) beside the two-role database, and it is a genuinely different kind
of ask: the host must not drop or rename `tenants` while conto is installed, and the `to_regclass` branch above
is what makes the ask optional rather than a boot failure at a host whose tenant registry lives elsewhere.

**Deployment.** `11-migrations.md` §2–§3 make a capability publish its whole stub array at once and `MIG11`
makes a channel its own batch, so `0008`, `0009` and `0010` land in a single `migration:run` while `03`'s step 1
is the two words *"Dual write."* The dual-write phase is zero-length by construction. The resolution does not
fight the batch model, it removes the need for the phase:

| Stub | What it does | Why an unrolled instance survives |
|---|---|---|
| `0008` | creates identities **and backfills from `billing_customers` in the same migration** | no window between create and backfill |
| `0009` | swaps to a view **with the base-table `BEFORE INSERT` trigger, the re-pointed FK and the `GRANT` in the same file** | `ensureCustomer`'s exact write still lands, `ON CONFLICT` included, now in the identity table |
| `0010` | retires the write path through the view | **moves out of the `ledger` channel into an opt-in one** |

`0010` is the only step that can break a rolling deploy, so it is the only step that stops being automatic. It
becomes an opt-in channel on the `OPT_IN_BUNDLES` precedent, published when the doctor reports zero writes
arriving through the view over the retention window. Three deploys, expressed as two batches and an operator
decision, which is what the publishing machinery can actually express.

---

## 6. New invariants

Placeholders `NEW-17-a` through `NEW-17-k`; the integration pass assigned them **86–96**, append-only under
`D7`.

| # | Invariant | Held by | Tier |
|---|---|---|---|
| 86 | The application role owns no relation a conto channel creates, **is not a member of any role that owns one**, holds no privilege on the balance columns, and is neither `SUPERUSER` nor `BYPASSRLS` | one probe pass over `pg_class.relowner` / `pg_has_role(…, 'MEMBER')` / `has_column_privilege` by `attnum` / `pg_roles`, refusing `database_topology_unsafe`, plus the doctor row | boot |
| 87 | `conto.database.applicationRole` equals `current_user` on the backoffice connection, and `sweepRole` equals it on the sweep connection | the same probe pass, through `fail()` | boot |
| 88 | A materialised balance changes only from inside the entry trigger, and an account is born at zero — **regardless of role and of ownership** | `BEFORE INSERT/UPDATE` guard triggers on `billing_accounts` keyed on `pg_trigger_depth() >= 2` **and** the writer's transaction-local marker, `42501`; both columns `NOT NULL DEFAULT 0` and every arm `IS DISTINCT FROM` / `coalesce`d | engine |
| 89 | An account with entries cannot be deleted **or truncated** | FK `ON DELETE RESTRICT`, `23503`; `TRUNCATE` refused by the same FK and, under `CASCADE`, by `0013`'s statement trigger on entries, `42501`. The grant clause, the app role holding no `DELETE`, closes it a second time **under `two-role` only** | engine |
| 90 | Every table a conto channel creates in `backoffice` is in that capability's `rlsTables` or its `rlsExempt` with a written reason, and every exemption names a table the channel creates | `check-conto-invariant-33.mjs`, set equality both directions, four control fixtures, table-count floor | scan |
| 91 | Every conto money relation present in `backoffice` has RLS ENABLED and FORCED with at least one policy, or is a row of `CONTO_RLS_CATALOG_EXEMPTIONS`; no policy is role-restricted except the two declared ones; a write whose scope matches neither the session GUC nor the platform scope, or that arrives with no GUC at all, is refused | core's `probeRlsCatalog` / `assertRowScopeRlsPresent` extended with `polroles` and run over the **catalog's** money relations, plus the policy's `WITH CHECK`, `42501` | boot · engine |
| 92 | Every money query acquires its connection from `withContoScope(scope, …)`, which hands back bound repositories; `qualifyBackofficeTable` and the money models are imported nowhere else in `MONEY_CRITICAL_MODULES` | the accessor's signature, plus an **entry in invariant 63's** `check-conto-import-closure.mjs` Record | compile |
| 93 | Every cross-tenant sweep declares a posture, and a `sweep-role` posture with no sweep connection refuses at boot | total `Record<ContoSweepId, SweepPosture>` + `fail()` | compile · boot |
| 94 | `partyTenantScope` returns a discriminated scope and never a null, and no tenant carries the reserved platform scope id | the return type + `scopeColumnValue` as the only writer; boot probe and doctor row for the collision | compile · boot |
| 95 | The `billing_customers` view is owned by the owner role, carries **no** `INSTEAD OF` trigger, has its base table's `BEFORE INSERT` filler and an explicit `GRANT SELECT` to the app role and **not** to the sweep role, and holds no policy of its own | the same probe pass, over `pg_class` / `pg_trigger` / `has_table_privilege` | boot |
| 96 | `CONTO_ACCOUNT_COLUMNS` equals the created `billing_accounts` column set in both directions, and the app role's `GRANT` is its difference with `CONTO_ACCOUNT_MATERIALISED_COLUMNS` | schema spec against `information_schema.columns`, plus the column sweep of §2.4 | scan · boot |

Invariant 88 was used, in the first draft, to argue that invariant 77 leaves the six that **cannot be
retrofitted**: with the guard trigger in the engine from `0016`, *"the application role never could write one,
at any host, under any topology"*. **That claim is withdrawn, and its own first section is what withdraws it.**
Under the acknowledged `single-role` relaxation the application role **is** the owner, and "What this does not
buy you" says in its first sentence that such a principal can `ALTER TABLE … DISABLE TRIGGER ALL`. Both cannot
be true.

What survives is worth more than the shortened list was. Under `topology: 'two-role'`, invariant 88 holds against
the application role at every host, so the *guarantee* — not the privilege — is retrofittable there in the
sense `08-invariants.md` means: a balance written before the trigger existed can be reconstructed from the
entries, and no application-role write could have produced one afterwards. Under `single-role` it is not, and
the list does not get shorter. So the corrected statement is the qualified one: **Invariant 77 leaves the
non-retrofittable six under `two-role` and stays on it under `single-role`**, which is the rule this corpus now
holds everywhere — a guarantee that is true under one topology and false under the other says so in the same
sentence, or it is the most expensive kind of prose here.

---

---

## 7. What this document owes the house, and one defect it owes the repo

The first draft introduced nine exported symbols and an ace command and named none of the gates they trip.
A new public surface fires several at once (`00-foundation.md` §5.2, §5.4, §5.5), which is why it is sized `L`,
and a document that creates one without listing them has moved work rather than done it.

**The new public surface.** `TenantScope`, `partyTenantScope`, `scopeColumnValue`, `CONTO_PLATFORM_SCOPE_ID`,
`withContoScope`, `ContoScopeContext`, `SweepPosture`, `SWEEP_POSTURES`, `CONTO_ACCOUNT_COLUMNS`,
`CONTO_ACCOUNT_MATERIALISED_COLUMNS`, `CONTO_PROBED_RELKINDS`, `CONTO_RLS_CATALOG_EXEMPTIONS`,
`RlsIsolationProof` and `RLS_ISOLATION_PROOFS`. The last two were struck from this list during the repair
round, on the assumption that `23-the-invariant-ledger.md` would absorb them into `DB_GUARANTEE_PROOFS`; it
ruled the other way (§4.5), so they are back and they carry the same gates as the rest. Constants live
in `src/constants.ts`, the house location, not in `src/isthmus/`, which holds guard registries. They reach a
host through **one** new subpath, `/ledger`, which is `11-migrations.md`'s existing public entry for this
channel rather than a new one — and that subpath needs its `exports` entry **and** its `typesVersions` entry,
which the house rule requires as a pair because TypeScript resolves declaration files separately from runtime
imports, plus an `api-extractor run --local` to move the golden. Three gates, one item.

**The new ace command.** `tenant:conto:trust --print-sql` was one line in the honesty bound, and a command is
not one line. It carries: its `COMMAND_GATES` entry; its row in core's `commands_documented.spec.ts` inventory,
a gate belonging to **core**, so the ask is cross-package; its docs page and that page's entry in
`docs/.vitepress/config.ts`, itself traced; its exit-code row; and its advisory lock — which it does **not**
need, because it moves no money and writes nothing: it prints the `CREATE ROLE` / `ALTER TABLE … OWNER TO` /
`GRANT` statements derived from the resolved capability set's table list and exits. That "no lock, and why" is
itself the row, because a blank cell and a considered "none" look identical six months later.

**The two new error codes, with the three `Record` rows `E1` demands.** This document mints
`database_topology_unsafe` (§1.2) and `platform_scope_collision` (§3) and, until this repair, stated none of
the rows for either. `09-errors-and-types.md` `E1` requires all three per code, with a written reason for any
`null` guard, and a code missing them does not compile, at which point invariant 67 demands a producing test.
Codes are append-only under `D7`.

| Code | Status | Retryable | Guard | Produced by |
|---|---|---|---|---|
| `database_topology_unsafe` | 500 | **no** | `null` — *raised in `boot(app)`, before the HTTP server accepts a request, so there is no request for a guard to count. What reports it is the process refusing to start and §2.4's topology doctor row afterwards. Binding a request-path guard to a code no request can produce is the inert guard `E3` refuses.* | boot spec against a fixture whose probe reports the app role owning `billing_accounts` under `topology: 'two-role'`, and a second whose app role is a `MEMBER` of the owner |
| `platform_scope_collision` | 500 | **no** | `guard.conto_platform_scope_collision` — *this one is not boot-only. Boot refuses when `tenants` already holds `CONTO_PLATFORM_SCOPE_ID`, but §3 is explicit that a tenant created **after** boot is outside what boot can see, so the doctor row repeats the query and the same code is raised on the resolution path when a request arrives for that tenant. A code with a live request path gets a guard.* | boot spec seeding the nil UUID into the fixture's `tenants`; request spec resolving a tenant whose id is the sentinel |

Neither is retryable, and both say so for the same reason: they report a deployment that is wrong, not a
transient one. A retry budget spent on a topology that will still be wrong on the fourth attempt is a budget
that is not spent on the failure that would have cleared.

**The five new doctor rows**, with the ids they carry into `DOCTOR_CHECKS`. An earlier draft described them
by subject and minted no ids, which is not a row: `DOCTOR_CHECKS` is keyed by id, `23-the-invariant-ledger.md`'s
`L7` floors the spec count against the key count, and a row with no key cannot be either.

| Id | Severity | Capability | What it reports | Spec |
|---|---|---|---|---|
| `conto.database_topology` | error | `ledger` | the probe pass of §1.3: ownership, `MEMBER`, column privileges, `SUPERUSER`/`BYPASSRLS`, the relation count it inspected, and the sweep posture §4.2 leaves unenforced under `single-role` | `…/isolation_conto_database_topology_doctor.spec.ts` |
| `conto.balance_writer_tier` | error | `ledger` | whether invariant 9's single writer is at engine tier or has degraded to service tier, in those words rather than reporting a privilege that was never there as revoked | `…/isolation_conto_balance_writer_tier_doctor.spec.ts` |
| `conto.money_table_triggers_effective` | error | `ledger` | §2.4's trigger consumers: the guard set on `billing_accounts` under `tgenabled IN ('O','A')`, and the database-wide source sweep for a trigger anyone else added that writes the accounts table | `…/isolation_conto_money_table_triggers_doctor.spec.ts` |
| `conto.platform_scope_collision` | error | `ledger` | a `tenants` row carrying `CONTO_PLATFORM_SCOPE_ID`, which boot cannot see for a tenant created after it | `…/isolation_conto_platform_scope_collision_doctor.spec.ts` |
| `conto.orphan_billing_subscriptions` | error | `subscriptions` | ruling 3's gap: `billing_customers`, `billing_subscriptions`, `billing_processed_events` and `billing_usage_events` are created by stubs `0001`–`0006`, which belong to no conto capability channel, so no gate that walks capability stub source can reach them | `…/isolation_conto_orphan_subscription_tables_doctor.spec.ts` |

All five carry the path of the spec that proves them. `DoctorCheckSpec` has no `spec` field today and `GATE_IDS` has no
doctor-check-coverage floor, which is `F26`'s open second limb; **`23-the-invariant-ledger.md` owns adding
one**, and what this document contributes is five rows and the five spec paths they will carry. Pinning the
query, as §2.4 does, and leaving the mapping that would prove the query was implemented unpinned is half a
mechanism.

**And a defect in shipped code, filed rather than mentioned.**
`packages/core/src/services/compliance/controls/audit_immutability_control.ts` selects `t.tgname` and never
`t.tgenabled`, so a `tenant_audit_logs` immutability trigger that has been `ALTER TABLE … DISABLE TRIGGER`d
reads **satisfied** today, against `soc2:CC7.2`, `soc2:CC7.3`, `gdpr:art30`, `iso:A.8.15` and two HIPAA
citations. That is not context for conto's design; it is a live compliance control reporting green over the
state it exists to catch. It is an item in the execution plan with its own fix (select `t.tgenabled` and
require it to be `IN ('O','A')`, per §2.4's executed four-state table) and its own control fixture, which needs
**two** cases rather than one: a trigger put to `DISABLE` and a trigger put to `ENABLE REPLICA`, both of which
must drive the control red. The second case is the one a `<> 'D'` fix would still miss. It lands independently
of anything conto ships, because the house rule is that a finding is a defect to close now.

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Boot under `topology: 'two-role'` with the app role owning a money table | **closed** | `database_topology_unsafe`; the three mechanisms that assume separation would otherwise be inert with nothing saying so |
| Boot under `topology: 'single-role'` with `acknowledgeSingleRoleDatabase` unset | **closed** | a relaxed fail-closed default is acknowledged or it is not taken |
| Boot under `topology: 'single-role'` acknowledged | **open, and recorded** | the engine tier still holds every balance; the doctor reports invariant 77 as **not** held, at `error` |
| The trust probe inspecting zero tables while `ledger` is enabled | **closed** | a probe that cannot say how much it looked at cannot say it looked |
| A direct `UPDATE … SET balance`, by any role | **closed** | `42501` from the guard trigger, not from a grant |
| A trigger on **any** table writing the balance at depth ≥ 2 | **closed** | the writer's marker is not set, so the conjunction of §2.1.1 refuses; verified |
| An `INSERT` into `billing_accounts` with a non-zero **or `NULL`** balance | **closed** | `42501`; the arms are `IS DISTINCT FROM` and both columns are `NOT NULL DEFAULT 0` |
| A `DELETE` of an account with entries | **closed** | `23503` from the FK, against any role including the owner. The second layer, the app role holding no `DELETE` at all, is **`two-role` only** |
| `TRUNCATE billing_accounts` | **closed**, transitively | the dependent FK refuses it; under `CASCADE`, `0013`'s statement trigger on entries raises `42501`. It reopens the day that FK goes |
| The balance materialisation matching zero account rows | **closed** | `42501` from the writer's `ROW_COUNT` assertion; it was silent, and silence was the defect |
| A tenant session reading a platform-scoped row | **closed** | the policy's `USING` admits only the session GUC's scope |
| A tenant session **writing** a platform-scoped leg | **open, deliberately** | double entry cannot commit otherwise; bounded by the recipes, the deferred trigger and invariant 88 |
| Any write at all with the GUC unset, platform-scoped included | **closed** | the `WITH CHECK`'s `IS NOT NULL` conjunct; without it the platform arm was fail-open, verified |
| A `sweep-role` sweep reaching for `billing_customers`, **under `two-role`** | **closed** | no `GRANT SELECT` to the sweep role on the view, so it is `42501` and not a plausible zero |
| The same sweep under `single-role` | **open**, and refused at boot instead | the sweep principal owns the view, so `SELECT` comes with ownership and the read returns zero rows silently; §4.2 |
| The app role being a member of the role that owns a money table | **closed** at boot | `pg_has_role(…, 'MEMBER')`; `conto_movement_integrity` is scope-blind for the owner, so membership would hand it to the app |
| A scope-blind read of `billing_ledger_entries` under `single-role` | **open**, and named | the owner is the app role there, so `conto_movement_integrity` is a standing scope-blind read for the request-serving principal |
| A money query outside `withContoScope` | **closed** | there is no unbound repository to reach for; a raw path trips the closed-set scan at build |
| A sweep declaring `sweep-role` with no sweep connection | **closed** at boot | a silent per-tenant fallback is an O(tenants) cost nobody chose |
| A tenant whose id equals the platform scope id | **closed** at boot, **recorded** afterwards | conto does not own the `tenants` table, so this cannot be a `CHECK` |
| `billing_customers` written through the view before `0010` | **open by design** | that is what keeps an unrolled instance correct during the swap |
| An `rlsExempt` entry naming a table its channel does not create | **closed** at build | a stale exemption outliving its subject is how an allowlist stops meaning anything |

## What this does not buy you

**It does not stop the owner.** A principal that owns the money tables can `ALTER TABLE … DISABLE TRIGGER ALL`,
`DROP POLICY`, and then write whatever it likes. No mechanism inside the database stops its own owner, and
saying otherwise would be the invented enforcement story this rebuild exists to remove. What exists against the
owner is detection, and it is three-layered and named: the trigger-state doctor check (`tgenabled IN ('O','A')`,
a state the existing compliance control never inspects at all), the digest-sealed checkpoint failing to reconcile with
`ledger_drift` firing as a tampering alarm, and the hash chain's `verify()`. All three are observational. They
report; they do not refuse.

**A single-role host gets the engine tier and nothing above it.** Invariant 88, invariant 89 and invariant 91 hold.
Invariant 77 does not, in either clause, it does **not** leave the non-retrofittable six there, and the doctor
says so in those words rather than reporting a privilege that was never there as revoked. It also gets
`conto_movement_integrity` as a scope-blind read, per the paragraph above.

**The closed-set import scan holds only against code that ships through the build**, and only against code in
`packages/*/src/`. A host application's own raw query against a money table is outside every scan in this repo
— `check-backoffice-isolation.mjs`'s corpus is `packages/*/src/` and nothing else. RLS is what covers that
case, which is the whole argument for completing it rather than leaving nine tables outside a policy.

**`pg_trigger_depth()` over-permits, and the first draft under-stated by how much.** It answers "am I nested
inside a trigger", not "am I nested inside *this* trigger", and depth ≥ 2 arises from a trigger on **any table
in the session** — not, as the first draft said, from a trigger on `billing_accounts`. Verified: a trigger on
an unrelated table, at depth 1, drove the balance up by a million and the guard admitted it. PostgreSQL 14
offers no primitive that names the enclosing function, so §2.1.1 pairs the depth with a transaction-local
marker the writer sets, and that pairing is **defence in depth, not a discriminator**: a session can set the
marker, and a trigger can reach depth 2, but neither alone suffices. The residual is a host trigger that
deliberately sets `conto.balance_writer`. The detective half is §2.4's database-wide sweep of every trigger
whose function body mentions the accounts table, and that sweep is a **text match on `prosrc`**: a trigger that
builds the table name dynamically is invisible to it. It is a detector. Selling it as a closed set is what
this section is for.

**`conto_movement_integrity` buys scope-blindness with a role, and `single-role` pays for it.** The deferred
double-entry check spans two scopes and no single GUC value makes it correct, so it reads
`billing_ledger_entries` as the owner under a `FOR SELECT TO <owner role>` policy. Under `two-role` the owner
is not the request-serving principal and the cost is nil. Under `single-role` they are the same role, and the
policy is a standing scope-blind read of every tenant's ledger legs for the app session — which is more than
"the owner could drop the policy", because dropping one is a statement someone can find and a standing policy
is a fact nobody looks at. It is the reason invariant 86 refuses **membership** and not merely ownership:
verified, an inheriting member of the owner role reads every scope's legs through that policy where a
non-member and a `NOINHERIT` member read only their own.

**The role-name regex is narrower than PostgreSQL's.** `SAFE_IDENT` accepts `[a-zA-Z0-9_-]{1,63}` in NFKC form.
A role named with a dot, a space or a non-ASCII character is refused rather than quoted. That is the same
limitation the repo already accepts for schema and table names, taken knowingly rather than inherited quietly.

## Blast radius

Everything the database refuses. Invariant 88 and the policy set are created by `0016` and by the seven channel
tails, and every capability after wave 1b writes through them; a defect in the guard trigger's predicate is not
contained by a later wave, because the balances it did not protect are already materialised. The platform-scope
decision has a wider radius still: it fixes the value of a column on every money row ever written, it is
consumed by the idempotency index, by both halves of every policy and by every reconciliation query, and
`08-invariants.md` lists 33a among the six that cannot be retrofitted for exactly this reason. It must land in
wave 1a, before stub `0011` creates the first table that carries the column.

The topology decision reaches outside the package: it adds a ninth row to the host adoption contract
(`04-extension-and-adoption.md` §3) — a provisioned two-role database — and it is the first thing in this
bundle a host must do at the database rather than in a config file. A host that cannot do it is not refused;
it is acknowledged, and told exactly which invariant it has given up. §5's re-pointed foreign key adds a
**tenth**: a `billing_*` constraint referencing the host-owned `tenants` table, which the package has never
done before and which means the host cannot drop or rename that table while conto is installed. That one is
optional by construction — `to_regclass` decides — and the price of declining it is an engine guarantee
degrading to a doctor row, which is stated in §5 rather than discovered by an auditor.

## Honesty bound

**The package proves the topology; it does not provision it.** `CREATE ROLE`, `ALTER TABLE … OWNER TO` and the
initial `GRANT`s are acts a migration the application role runs cannot perform on itself — a migration cannot
make itself not the owner. So conto ships the probe, the refusal, the doctor row and a
`tenant:conto:trust --print-sql` that emits the exact statements **derived from the resolved capability set's
table list**, and the host's DBA runs them. Mechanism in the library, vocabulary and execution in the host's
hands. Anything else would be an enforcement story about a privilege the package does not have.

**The trust probe reads a catalog at one instant.** A `GRANT` issued after boot is caught by the doctor at its
next run and by the `db-guarantee-mutation` proof on the next CI run, not at the moment it happens. There is no
event in PostgreSQL 14 that fires on a privilege change, so this tier drop is arithmetic, not a preference.

**The platform-scope collision check is a probe, not a constraint.** Conto does not own the `tenants` table and
cannot put a `CHECK` on it. A tenant created after boot with the reserved id is caught by a doctor query, which
means it is caught late. The mitigating fact — that every built-in resolver gates on `isUuidV4` and the nil
UUID is not v4 — is a strong prior about the shipped resolvers and says nothing about a custom one.

**`billing_subscriptions` and `billing_processed_events` ship with no policy**, because their `tenant_id` is
nullable and a policy over a nullable scope column returns zero rows for exactly the rows it was meant to
protect. That is risk `R7` unresolved, declared as a row of `CONTO_RLS_CATALOG_EXEMPTIONS` with its reason
rather than hidden behind an empty array, and closing it means a `NOT NULL` backfill over the only tables a
mirror-mode host has. Note where the exemption now lives: not in the `subscriptions` channel's `rlsExempt`,
where the first draft put it and where the gate's own reverse check would have flagged it, because that
channel's single stub creates nothing.

**The balance writer's GUC restore was declared not exception-safe, and that declaration was wrong.** It saves
the session's scope, rescopes to the row's scope, updates, restores, and if the `UPDATE` raises the restores
never run. The draft named the exposure as a host that swallows the error in its own plpgsql
`EXCEPTION WHEN OTHERS` handler and carries on. Executed on 14.24, it does not happen: a plpgsql exception
block is a subtransaction and its rollback reverts the GUC set inside it, as does a client `SAVEPOINT` plus
`ROLLBACK TO SAVEPOINT`. Since those are the only two ways to catch an error in the backend and continue, the
window as described is closed by the server rather than by us. What remains true, and what the control proved,
is that a function that sets the GUC and returns normally does leak it, so the restore on the success path is
doing real work.

**The platform sentinel gives every platform movement one key space.** `UNIQUE (tenant_id, idempotency_key)` is
per-tenant for tenants and global for the platform, because `tenant_id` is a constant there. Verified: two
unrelated platform movements deriving the same key collide and one is silently swallowed. The mechanism that
saves it is not in this document — it is the derived key carrying its originating scope, in
`20-movement-identity-and-the-outbox.md` — and until that lands, this is a real hole with a named owner and a
failing proof, not a closed one.

**Two of this document's guarantees are held by another guarantee, not independently.**
`conto_movement_integrity`'s safety is held by invariant 86's membership clause, and invariant 89's `TRUNCATE` half
is held by the entries FK. Neither is wrong; both mean a change to the holder silently weakens the held, which
is the coupling `00-foundation.md` §5.8 says is pinned by a spec and never by a comment. Both couplings have a
spec named in §2.3 and §2.4 respectively, and if either spec is dropped the coupling is what goes quiet first.

**Nothing here is executed.** As `00-foundation.md` §6 says of the whole bundle: this is written, not approved,
and no behaviour in `C:\multitenancy-package` changes because this document exists. Every mechanism above is
the mechanism that *will* hold its invariant, and none of them holds anything until `0016` and the seven
channel tails land.
