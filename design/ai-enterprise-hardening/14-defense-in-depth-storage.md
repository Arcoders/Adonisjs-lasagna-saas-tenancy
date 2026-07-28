# 14 Defense in depth at the storage layer: binding an embedding row to its tenant (Wave 12)

STATUS: implemented. This is the only wave in Bundle II that ships a per-tenant migration, so it is
also the only one whose landing needs a fleet-wide `tenant:migrate`. Read `00-foundation.md` first;
where this document disagrees with it, the foundation is right.

## 1. What already shipped

Embeddings were never weakly isolated. Three mechanisms were already in place and none of them is
replaced here:

- **Physical placement (I1).** `VectorStoreService` never names a schema. It asks the active
  isolation driver `tableLocation(tenant)` and runs the bare table name on that connection, so the
  row lands in the tenant's own schema or database. `check-ai-invariant-1.mjs` fails the build on a
  `public.embeddings` or a `tenant_${id}` literal.
- **The satellite ContextSeal.** Raw SQL bypasses the kernel seal (which fires inside the model
  adapter), so the store re-asserts that the request tenant equals the active tenancy scope before
  every query and trips `guard.ai_scope_mismatch` when it does not.
- **`rowscope-pg` refused outright.** An embedding inverts to its source text, so a shared table
  with a predicate is too weak a placement for it, and the store says so rather than degrading.

## 2. The gap

All three live in the application layer, and they answer questions the application answers from its
own state. Neither can see the failure this wave is about:

> **The connection is pointed at the wrong tenant's placement.** A `search_path` set wrong, a pooled
> connection reused across tenants, a driver configuration typo, a connection cached under a name
> that no longer routes where it did.

Trace it. The seal compares the request tenant to the active scope and finds tenant A asking for
tenant A: consistent. `tableLocation(tenant)` reports where tenant A's table *should* be: correct.
The query then runs on a connection that resolves tenant B's schema, and `SELECT ... FROM
ai_embeddings` returns tenant B's rows. Every check passed. Nothing is inconsistent from inside the
process, because the inconsistency is between the process and the database.

That is the residual after I1 and the ContextSeal, and it is not hypothetical: the kernel already
carries a `connection_identity_seal` for exactly this class of bug on its own connections. What is
missing is an assertion the *database* can make, so that being wrong is not one of the available
outcomes.

Be precise about what this does **not** cover, because the value of the wave depends on the
boundary being honest:

- It is **not** a defense against a compromised tenant credential. An attacker inside this tenant's
  placement can compute the binding from the tenant id exactly as the application does.
- It does **nothing** about vector inversion. The `embedding` column stays plaintext and
  approximately invertible, and it cannot be encrypted without losing ANN search.

## 3. The design

Every embedding row carries a `tenant_binding`, a CHECK constraint pins every row in one physical
table to one binding, and every statement the store issues names the binding it believes it is
acting for. A misrouted read then matches nothing and a misrouted write is refused by Postgres.

```sql
ALTER TABLE ai_embeddings ADD COLUMN IF NOT EXISTS tenant_binding char(64) NOT NULL DEFAULT '<binding>';
ALTER TABLE ai_embeddings ALTER COLUMN tenant_binding DROP DEFAULT;
ALTER TABLE ai_embeddings DROP CONSTRAINT IF EXISTS ai_embeddings_tenant_binding;
ALTER TABLE ai_embeddings ADD CONSTRAINT ai_embeddings_tenant_binding CHECK (tenant_binding = '<binding>') NOT VALID;
ALTER TABLE ai_embeddings VALIDATE CONSTRAINT ai_embeddings_tenant_binding;
```

### 3a. What the binding is, and what it is not

`sha256('lasagna:ai:embedding-tenant-binding:v1' || '\n' || tenantId)`, hex, 64 characters.

An earlier draft proposed `HMAC(HKDF(APP_KEY, 'embedding-binding'), tenantId)`. That was rejected on
two counts. The HMAC buys no secrecy, because the tenant id is already the schema name and anyone
who can read the table can read the id. And keying to `APP_KEY` couples every deployed CHECK
constraint literal to key rotation: after a rotation every constraint would pin a value the
application no longer computes, and healing that means a fleet-wide re-migration. A plain digest
under a frozen domain label has identical structural force at zero operational coupling.

The domain label is frozen and part of the digest, so the value cannot be confused with any of the
other SHA-256s this package computes over a tenant id or a principal. Changing the label re-bases
every deployed constraint at once, which makes it a migration rather than an edit.

**The binding is derived from the REQUEST tenant, never from what the driver reported.** This is the
load-bearing detail of the whole wave and it is easy to get backwards. Deriving it from
`tableLocation(tenant)` would be deriving it from the layer the misrouting bug lives in, so it would
always agree with itself and the flagship test would pass while proving nothing.

### 3b. No default survives

The column is added with a constant default so the backfill is free, and the default is dropped
immediately afterwards. A surviving default would let an INSERT that omits the column inherit the
binding of whatever table it landed in, which is the local table vouching for its own identity and
proves exactly nothing. Every writer has to state which tenant it believes it is writing for.

Dropping a default does not rewrite the table and does not disturb the value already recorded for
the backfilled rows: `ADD COLUMN ... DEFAULT <constant>` stores it in `pg_attribute.attmissingval`,
which is independent of the current default. That is an assumption load-bearing enough to be
asserted against a real Postgres rather than trusted, and it is.

### 3c. How a migration learns which tenant it is running for

Lucid hands a migration a query client, never a tenant: the migrator resolves files from a
connection, and the tenant object stays in the command that drove the run. The binding literal has
to come from somewhere, and the two obvious ways to smuggle a tenant in are both worse:

| Rejected | Why |
|---|---|
| An `AsyncLocalStorage` seeded from a `before:migrate` hook | Every path that migrates without running hooks breaks. `--dry-run` skips them, and so does the healer. A defense-in-depth column that breaks `tenant:migrate --dry-run` is a bad trade. |
| Parsing core's throwaway `__migpaths_*` migration connection name | Pins this package to an internal of core's migration runner, where a rename is silent until every constraint is pinned to a wrong literal. |

What ships instead: ask Postgres which placement this statement is running in
(`current_database()`, `current_schema()`), then ask the active driver what it *would have named*
that placement for a candidate tenant id, and accept the candidate only when the two agree. The
driver's namer is probed with a throwaway id to recover its prefix exactly, so a custom
`databasePrefix` on `database-pg` works without the AI package knowing the option exists. A near
miss recovers nothing and the migration fails loudly, rather than pinning a constraint to a literal
the application will never compute again.

### 3d. Migration cost, stated so nobody schedules a window they do not need

`ADD COLUMN NOT NULL DEFAULT <constant>` is metadata-only on PG 11+, so no row is rewritten. The
CHECK is added `NOT VALID` (a catalog write under ACCESS EXCLUSIVE, held for microseconds) and then
validated under SHARE UPDATE EXCLUSIVE, concurrent with reads and writes.

**Transactions are disabled on this migration deliberately.** Inside one transaction the ACCESS
EXCLUSIVE taken by `ADD CONSTRAINT` is held until commit, so the validation scan would run under it
and the `NOT VALID` split would buy nothing at all. Splitting the statements into separate
transactions is what makes the stated cost true. The price is that a run interrupted partway leaves
the column added and the constraint missing, so every statement is written to be re-runnable and the
doctor check reports precisely which of the four states a tenant is in.

A `tenant_id text` column with an application-level comparison was the other candidate and is worse
on both axes: it rewrites every row, and it puts the comparison back in the layer the bug lives in.

### 3e. Fail posture

| Path | Posture |
|---|---|
| Write to a misrouted table | Fail-CLOSED at the database. `check_violation` (SQLSTATE 23514) becomes `tenant_scope_mismatch`, **500**, fatal, plus `guard.ai_scope_mismatch`. A 500 rather than a 4xx because the caller did nothing wrong: the deployment routed them somewhere they do not belong. Nothing is written; the constraint aborts the statement inside the ingest transaction. |
| Read from a misrouted table | Fail-SAFE to zero rows, plus `guard.ai_scope_mismatch` from the probe described below. |
| Erasure aimed at a misrouted table | Zero rows deleted, plus the guard. The binding is in the DELETE predicate, so a purge for one tenant cannot destroy another's corpus. |
| Table has no binding column (an unmigrated tenant) | Fail-CLOSED. `undefined_column` becomes a typed `tenant_scope_mismatch` naming `tenant:migrate`, with **no** guard trip: a deployment gap is not a cross-tenant event and must not flood a critical-severity channel. |

The last row is a deliberate hard edge. A tenant that missed the migration has its AI embedding
calls refused rather than served unprotected, because a binding you can silently not have is not a
binding. `tenant:doctor` reports it per tenant before a request ever finds it.

### 3f. The misroute probe

The binding predicate makes a misrouted read return nothing, so isolation holds without anything
further. What it does not do on its own is tell anyone: retrieval simply goes quiet for one tenant,
which looks exactly like an empty corpus.

So after a read that found nothing, and only then, the store asks the table one question:
`SELECT tenant_binding FROM ai_embeddings LIMIT 1`. The CHECK guarantees every row in one physical
table carries the same binding, so a single unordered row settles it. A value that is not ours trips
`guard.ai_scope_mismatch` with the reason in the metadata and **never** the foreign binding itself,
which is a digest of another tenant's id on an event that fans out to plugin listeners.

The happy path pays nothing (the probe only runs on an empty result), and the probe is best-effort:
it reports something that already failed safe, so a probe that cannot run must never turn a correct
empty answer into an error.

## 4. Guards, the invariant and the doctor check

**No new guard registry entry.** `guard.ai_scope_mismatch` already means "this vector-store call is
reaching a tenant it should not", and adding a second id for the database-enforced half would split
one question across two alert streams. Its registry entry's `evidence.ref` is widened in the same
change and its review dates rolled, because a guard whose meaning grew without its evidence restated
is exactly the drift the registry exists to prevent.

**No new invariant.** `check-ai-invariant-1.mjs` is extended instead: every statement that reads or
writes `ai_embeddings` must carry the binding predicate, with a short exemption list where each
entry states its reason (the probe, which must read the table's own binding, and the DDL, which
creates it). The scan also fails when it matches **zero** statements, because a guard that quietly
stops matching is worse than no guard, and the control test that found that exact failure mode
during development is in the suite.

**New doctor check `ai_embedding_binding`.** Per tenant, it distinguishes the four states that need
different fixes: no table at all, a table with no binding column, a constraint left `NOT VALID`
(validation interrupted; new rows are checked, old ones were never proven), and a constraint pinning
a *different* tenant. The last is the finding the wave exists for, surfaced before a request finds
it. It never auto-fixes: the fix is a migration, and a doctor that silently runs DDL is a worse
problem than the one it solves.

**New threat-matrix row (vector 20).** "Misrouted connection reaching another tenant embeddings",
with both a red spec and a chaos spec, which is what the matrix requires of a vector that can
actually be attacked.

## 5. Tests

| Tier | What it proves |
|---|---|
| `security/unit/security_embedding_binding_misroute.spec.ts` | **Flagship.** A store whose table physically holds another tenant's rows: the search returns zero and trips the guard, the insert is refused `tenant_scope_mismatch`, the purge removes nothing, and the correctly-routed path is unchanged. Plus the totality check that every embeddings statement names the binding and binds this tenant's value. |
| `behavior/unit/behavior_embedding_binding_derivation.spec.ts` | The derivation (stable, distinct, domain-separated from a bare digest) and the placement inversion (schema-pg, database-pg, a custom prefix, a non-tenant placement, a near miss, a driver that cannot name placements). |
| `behavior/unit/behavior_ai_embedding_binding_check.spec.ts` | The four doctor states stay distinguishable, an unreachable tenant degrades to a warning without aborting the others, and the foreign binding never reaches a message. |
| `isolation/integration/isolation_embedding_binding_migration.spec.ts` | Against real Postgres, on a populated table: `relfilenode` is unchanged (metadata-only), the rows keep the backfilled value after the default is dropped, the constraint ends up VALIDATED, a foreign-binding INSERT raises 23514, and re-running the statements is a no-op. |
| `@integration/fault_injection/embedding_connection_misroute.spec.ts` | The fault injected as itself: two real tenants, two real migrated tables, and tenant A's store handed a connection that resolves tenant B's schema. Read, write and erasure all fail correctly against the real constraint. |
| `@architecture/contracts/contracts_embeddings_ddl_matches_migration.spec.ts` | The integration tier's table shape cannot drift from the shipped migrations. The four spec files that each carried a byte-identical copy of the DDL now share one builder, and that builder is pinned to the create migration's column list. |
| `examples/api/.../ai/ai_embedding_binding_migrated.spec.ts` | The part no other tier can reach: a real `tenant:migrate`, with a real driver and a real tenant, produces a validated constraint that differs per tenant, retrieval still works, and tenant B's table physically refuses a row carrying tenant A's binding. |

## 6. Rollback posture

**This wave does not revert cleanly, and that is stated here rather than discovered during an
incident.** A rolled-back binary stops sending the binding column, and the `NOT NULL` column with no
default makes every INSERT fail. The forward fix is the migration's own `down()`
(`embeddingBindingRollbackStatements`), which drops the constraint and then the column; both are
`IF EXISTS`, so it is safe to run against a fleet in mixed states. Roll the schema back, then the
binary, never the other way round.

## 7. Honesty bound

- Physical placement (I1) remains the isolation control. This turns a silent cross-tenant read into
  a loud zero-row answer plus a guard trip; it does not create isolation that was not there.
- **It does not defend a compromised tenant credential.** An attacker inside the tenant's own
  placement computes the binding from the tenant id exactly as the application does.
- **It does nothing about vector inversion.** The `embedding` column stays plaintext and
  approximately invertible, and encrypting it would lose ANN search.
- **A misroute onto an EMPTY table is invisible.** The probe asks the table what it holds, and an
  empty table cannot answer. Nothing leaks in that case, so the failure mode is a missing alert
  rather than a missing defense.
- The binding proves which tenant a row was *written for*, not that the write was authorized. Every
  authorization question upstream of the store is unchanged.
- A tenant that never ran the migration is refused rather than protected. That is the intended
  trade, and the doctor check exists so it is found before a request finds it.
