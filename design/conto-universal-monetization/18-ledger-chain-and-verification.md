# 18 The ledger chain, its canonical bytes, and who walks it

> **Derived:** this document closes audited findings `F3`, `F5`, `F23`, `F24`, `F42` and `F43`; it claims no
> range of the two source plans.

The corpus stakes tamper-evidence on a hash chain in six places — the golden rule, property 11, chaos family
E, `SR6`, the *ledger audit chain* compliance capability, and the `ledger_chain_broken` code — and constructs
it in none. This document constructs it, and it does so by **consuming the one link rule the platform already
has** rather than writing a third one, because a third link rule is live defect 6 repeated on the table that
holds money.

That claim is narrowed on purpose, because the wider one is not true. What §4 extracts and shares is the
**link rule** — `sha256(canonical + "\n" + prev)` and the tail→link derivation — and that is the part where a
divergence would be undetectable. The **verify walk** is a third fold: core's and AI's have already diverged
from each other (AI's has a real `seq >` lower bound and core's has none, §1), and conto's differs from both
again because it re-derives the leg digest per transaction (§5). Claiming one implementation where there are
three folds and one shared rule would be the same over-claim this document exists to remove elsewhere.

Three things are settled here before anything else, because every later decision hangs off them. The chain's
scope is the **transaction**, not the leg and not the account. The chain's link is written **inside the money
transaction**, on the money row, which is what forbids consuming core's writer as a writer and decides exactly
what conto takes from it instead. And the append **serializes under an advisory lock taken inside that
transaction** (§2a), which is the price of putting the link on the money row and is stated with its cost
rather than left to be discovered under load.

---

## 1. What already exists, verified, and what conto takes from it

Read from source, not from documentation. Nothing below is proposed; it ships today.

| Fact | Evidence |
|---|---|
| A per-tenant sha256 chain with `seq` / `checksum` / `prev_checksum`, `UNIQUE(tenant_id, seq)` | [worm_ledger_writer.ts:34-46](packages/core/src/services/worm_ledger_writer.ts#L34-L46); [create_worm_ledger_table.stub:40](packages/core/stubs/migrations/create_worm_ledger_table.stub#L40) |
| The link rule: `sha256(canonical + "\n" + (prev ?? ""))`, hex, `char(64)` | [worm_ledger_writer.ts:165-169](packages/core/src/services/worm_ledger_writer.ts#L165-L169) |
| Tail-read and insert serialized under `pg_advisory_xact_lock(hashtext(prefix + tenantId))`, released at commit | [worm_ledger_writer.ts:286-296](packages/core/src/services/worm_ledger_writer.ts#L286-L296) |
| A bounded retry on `23505`, three attempts, so the lock being missed still leaves no gap | [worm_ledger_writer.ts:284-320](packages/core/src/services/worm_ledger_writer.ts#L284-L320) |
| `verify()` reporting the first break as `'gap' \| 'prev_link' \| 'checksum'`, with `checked` | [worm_ledger_writer.ts:239-278](packages/core/src/services/worm_ledger_writer.ts#L239-L278) |
| A versioned canonical field set — the pattern core lacks and AI has | [ai_audit_writer.ts:248-309](packages/ai/src/services/ai_audit_writer.ts#L248-L309) |
| An incremental verify with a real `seq > ?` lower bound seeded from a checkpoint | [ai_audit_writer.ts:493-533](packages/ai/src/services/ai_audit_writer.ts#L493-L533) |
| A position-marker table that says in its own migration that it is deliberately **not** append-only | [0003_create_ai_audit_checkpoints_table.stub:14-24](packages/ai/stubs/migrations/0003_create_ai_audit_checkpoints_table.stub#L14-L24) |
| Off-site replication that advances its mark **only on a confirmed receipt**, never on the request path | [ai_audit_replicator.ts:12-43](packages/ai/src/services/ai_audit_replicator.ts#L12-L43) |
| A doctor check that says out loud what the chain cannot buy under owner privilege | [ai_audit_check.ts:130-141](packages/ai/src/services/ai_audit_check.ts#L130-L141) |
| A signal guard for an already-detected break: emits, does not throw | [ai_guard_registry.ts:796-810](packages/ai/src/isthmus/ai_guard_registry.ts#L796-L810) |

And four absences, each established by search, each of which conto must answer rather than inherit:

- **Nothing calls `reportScheduledVerify`.** Grep over `packages/*/src` finds the function, its guard entry and
  its metric, and no production caller. AI's chain is walked by an operator who remembered to cron
  `tenant:ai:audit:verify`, and by nothing else. Conto does not get to assume that operator.
- **`WormLedgerWriter.verify()` has no CLI, no checkpoint seed and no lower bound**: it reads the whole table
  into a JS array every time ([worm_ledger_writer.ts:239-249](packages/core/src/services/worm_ledger_writer.ts#L239-L249)).
- **The one shipped trigger-existence detector looks at one table and does not look at `tgenabled`**
  ([audit_immutability_control.ts:3-45](packages/core/src/services/compliance/controls/audit_immutability_control.ts#L3-L45)).
  It reports `audit-immutability: satisfied` over a `worm_ledger` whose triggers were dropped, and over a
  `tenant_audit_logs` whose triggers are present and **disabled**. That second half is a defect in shipped
  code, not a scope limitation.
- **`activeScopeTenantId` is optional on core's writer** and `undefined` means *trust the caller*
  ([worm_ledger_writer.ts:127-133](packages/core/src/services/worm_ledger_writer.ts#L127-L133)), where AI's is
  required. Conto inherits the weaker of the two unless it says otherwise; it says otherwise.

---

## 2. `B18` · The chain scope, which is the hard question

A conto transaction writes N legs. Core's writer chains one row per tenant. Something has to decide what a
link *is*, and the three candidates fail differently.

**Per leg.** Rejected. It multiplies the serialization point by N without buying a detection the transaction
scope does not already have: removing every leg of a transaction from a per-leg chain leaves the same `seq`
gap that removing one link leaves. It also makes the chain length N× the transaction count on the one table
whose walk cost is the operational constraint (`05` §K), for a movement whose legs have no independent
existence — the deferred trigger makes a transaction with one surviving leg unable to commit at all.

**Per account.** Rejected, and it is the tempting one because it matches how a balance is folded. A transfer
touches two accounts, so a transfer would have to be a link in two chains that agree, which is a distributed
commit between two scopes inside one transaction: solvable, and solvable only by ordering the two lock
acquisitions, which is a deadlock class we would be inventing rather than closing. It also cannot express the
one question an auditor asks — *has anything in this tenant's ledger been edited* — without walking every
account's chain and reconciling their orders.

**Per tenant, one link per transaction.** Taken. `tenant_id` is already the isolation scope (33a), already the
advisory-lock key of both shipped chains, already what `verify()` groups by, and already non-null on every
money table by invariant. The atom of a movement is the transaction: the recipe derives one idempotency key
for it, the deferred trigger judges it whole, and a reversal cites it. One link per transaction makes the
chain exactly as long as the ledger's own history of decisions.

**Global, one chain per deployment.** Rejected in one line: every tenant's append would serialize behind every
other tenant's, and a per-tenant verify would become a filter over a global walk.

The consequence that decides everything in §3: **the link is a property of the transaction row, so it lives on
`billing_transactions`, not in a table beside it.** A separate chain table would mean two inserts that must
commit together, and the only way to make them commit together is for the chain writer to accept the money
transaction — which is precisely what core's writer cannot do, because it opens its own
([worm_ledger_writer.ts:286](packages/core/src/services/worm_ledger_writer.ts#L286)). A chain row written on a
different connection from the money row it witnesses is a chain that can be one row behind the ledger, forever,
after any crash. Putting the columns on the row removes the second write rather than coordinating it.

### 2a. What serializes the append, and what a `23505` costs once the link is inside the money transaction

Everything below was executed against PostgreSQL 14.24 in a throwaway schema, because the failure mode is a
concurrency claim and a concurrency claim nobody ran is a guess.

**Without a lock the race is real and it is fatal to the money command.** Two sessions under `READ COMMITTED`
read the same tail (`chain_seq = 2`, checksum `2…2`), both compute `chain_seq = 3` and the same `prev`. The
second blocks on the unique index until the first commits and then raises:

```
ERROR:  23505: duplicate key value violates unique constraint "tx_seq_uq"
DETAIL:  Key (tenant_id, chain_seq)=(1111…, 3) already exists.
```

and the very next statement in that session raises `25P02 current transaction is aborted, commands ignored
until end of transaction block`. That second line is the one that matters. Core can retry its `23505` because
its transaction contains nothing but the chain append ([worm_ledger_writer.ts:284-320](packages/core/src/services/worm_ledger_writer.ts#L284-L320));
conto's transaction contains the money. A `23505` on a chain constraint **poisons the whole money
transaction**, and there is no in-place retry — only a `SAVEPOINT` around the append, or a replay of the
entire command.

**The lock is taken, and the alternative is refused.** The append takes
`pg_advisory_xact_lock(hashtext(chainLockKey('conto_ledger:', tenantId)))` as the **first statement of the
money transaction, before the tail read**. Re-run of the same race with the lock in place: the second session
waited 3.44 s for the first to commit, then read the *new* tail (`4`, not `3`) and appended `5` with no
`23505` at all. The engine constraints of §3 stop being the concurrency control and go back to being what they
are — the backstop for a writer that bypassed the lock.

**The cost, stated rather than discovered.** `pg_advisory_xact_lock` releases at `COMMIT` and nowhere
earlier — verified: one advisory row in `pg_locks` inside the transaction, zero after `COMMIT`. So the lock is
held for the money transaction's **full duration, including the deferred double-entry trigger's evaluation at
`COMMIT`**. One tenant's money commands therefore run one at a time, and that tenant's ceiling is
`1 / transaction-duration`. This is strictly longer than core's hold, which covers a tail read and one
`INSERT`. It is the price of §2's decision and it is not recoverable by tuning; the only lever is making money
transactions short, which `05` §K already argues for on other grounds.

**The two-lock acquisition order, fixed here because §2 refused a deadlock class and would otherwise be
inventing one.** A money command holds two advisory locks in one 32-bit space: Invariant 69's named
per-command `pg_advisory_lock` (session-scoped, taken by the command before it opens a transaction) and this
chain lock (transaction-scoped, taken inside). The rule is a total order with no cycle to construct:

> **The chain lock is acquired LAST and released FIRST. No command lock, and no second chain lock, is ever
> acquired while a chain lock is held.**

That is one sentence and it is checkable: `check-conto-chain-primitives.mjs` rule 4 (§4a) fails a module that
calls `pg_advisory_lock` in the same function body after a `chainLockKey`. It is deliberately a total order
rather than a documented convention, because §2 rejected the per-account scope on exactly this ground.

**And the `23505` that survives the lock still needs a home.** With the lock, a chain `23505` means the lock
was bypassed — a second writer, a replica, a manual `psql` insert — not ordinary contention. It maps to a new
code, `ledger_chain_contention`: status **503**, retryability **retryable**, guard
`guard.conto_ledger_chain_contention`. The money command replays **from the top** in a fresh transaction,
bounded by `MAX_CONTO_CHAIN_APPEND_ATTEMPTS` (3, core's number and for core's reason). Replay is safe only
because the movement carries an idempotency key that the replay re-reads first, so an attempt that actually
committed returns the existing transaction rather than writing a second one — that mechanism belongs to
`20-movement-identity-and-the-outbox.md` and is **consumed here, not re-specified**. Without it this retry
would be a double-charge generator, and that dependency is the reason it is named rather than assumed.

---

## 3. The columns, and what the engine refuses

`billing_transactions` is born with five chain columns in stub `0012` — born, because a `NOT NULL` chain column
added after the first row is the same data migration over money that invariant 35 is listed among the six that
cannot be retrofitted for.

```
chain_seq            bigint      NOT NULL
chain_checksum       char(64)    NOT NULL
prev_chain_checksum  char(64)    NULL
fields_version       smallint    NOT NULL          -- no DEFAULT: see below
chain_locked_at      timestamptz NOT NULL DEFAULT now()   -- outside the canonical bytes
```

`fields_version` carries **no default**, unlike AI's `.notNullable().defaultTo(1)`
([0004_add_ai_audit_v2_columns.stub:38](packages/ai/stubs/migrations/0004_add_ai_audit_v2_columns.stub#L38)).
AI's default exists to backfill rows written before the column; conto has no such rows, and a default here
would let a row reach the table without a deliberate version — the exact thing the AI writer's own docblock
says the required field is for. `chain_locked_at` is deliberately outside the canonical bytes for the same
reason `created_at` is outside core's: it is the database's clock, not the event's.

`legs_digest` and `leg_count` are **deliberately not columns**, and §5 pays for that choice with a walk that
re-derives them.

Six engine guarantees, all PostgreSQL 14 syntax, all on the same table. Every row below was created and every
refusal below was provoked on a live PostgreSQL 14.24 in a throwaway schema; the SQLSTATEs are what the server
returned, not what the manual promises:

| # | Constraint | Refuses | SQLSTATE |
|---|---|---|---|
| 1 | `NOT NULL` on `chain_seq`, `chain_checksum`, `fields_version` | an insert with no link at all | `23502` |
| 2 | `UNIQUE (tenant_id, chain_seq)` | two links at one position | `23505` |
| 3 | `UNIQUE (tenant_id, chain_checksum)` | (and it is what constraint 4 references) | `23505` |
| 4 | `FOREIGN KEY (tenant_id, prev_chain_checksum) REFERENCES billing_transactions (tenant_id, chain_checksum)` | a link citing a predecessor that does not exist | `23503` |
| 5 | `UNIQUE (tenant_id, prev_chain_checksum)` | **a fork**: two links citing one predecessor | `23505` |
| 6 | `CHECK ((chain_seq = 1) = (prev_chain_checksum IS NULL))` | a genesis with a parent, or an orphan claiming to be one | `23514` |

Together those six make the shape of the chain a property Postgres holds: **exactly one linear list per
tenant, starting at 1, with no branch, no orphan and no reused position.** That is more than the finding asked
for. `F3` proposed `UNIQUE (scope, prev_hash)` alone, which is necessary and not sufficient on three counts,
and each of the three is worth naming because they are the shapes a reviewer will assume are covered: a
`prev_hash` naming a checksum no row carries passes a uniqueness check (constraint 4 closes it); two genesis
rows both carry `prev IS NULL` and Postgres 14 treats NULLs as distinct in a unique index, so they do not
collide (constraints 2 and 6 close it); and a link at position 5 citing position 2's checksum is unique in
`prev` only if position 3 has been removed first, which the immutability triggers already refuse.

Three of those are verified rather than reasoned. On 14.24: a second genesis for the same tenant raised
`23505` on `(tenant_id, chain_seq)` and **not** on `prev_chain_checksum`, confirming that constraint 5 does
not close two-genesis and constraints 2+6 do; a genesis for a *different* tenant with `prev` NULL again
inserted cleanly, confirming NULLs stay distinct; and `CREATE TABLE … UNIQUE NULLS NOT DISTINCT (a, b)` is a
`syntax error at or near "NULLS"` on 14, so the PG-15 escape is genuinely unavailable at the declared floor.
The composite self-FK is `MATCH SIMPLE`, so the genesis row's NULL `prev` satisfies it without a special
case — verified by the genesis insert succeeding against a table whose only rows are itself.

Constraint 6 is a comparison of two booleans over a `NOT NULL` column, so it can never evaluate to NULL and
can never pass by accident. Verified directly: `(2 = 1) = (NULL::char(64) IS NULL)` returns `f`, and
`… IS NULL` over that whole expression returns `f` — the three-valued trap does not exist here.

**Genesis is the absence of a parent, not a synthetic row.** There is no seeded row-zero: a genesis
transaction is a real money transaction with `chain_seq = 1` and `prev_chain_checksum IS NULL`, and its
checksum covers the empty string in the prev position, matching the shipped rule
([worm_ledger_writer.ts:167](packages/core/src/services/worm_ledger_writer.ts#L167)). A synthetic genesis row
would be a row in the money table that is not money, and every `SELECT` over the ledger would have to know to
skip it.

**What the engine cannot hold, stated rather than glossed.** Postgres will not recompute `chain_checksum`.
Doing so would require sha256 over the canonical bytes inside the database, which means a second
canonicaliser, in plpgsql, byte-identical to the TypeScript one forever — the duplication this document exists
to avoid, in the one place where a divergence would be undetectable until an audit. So the engine holds the
chain's *shape* and the service holds its *content*, and the content is what §5 and §6 are about. A bug in our
canonicaliser writes a self-consistent chain of wrong bytes and Postgres commits it; only the byte golden and
the walk catch that. That is the honest division and it is not a defect in the design, it is the boundary of
what the highest tier can reach.

### 3a. Five `DB_GUARANTEE_PROOFS` rows, each with its injected mutation

Gate 70 — *every database guarantee with an injected mutation* — structurally could not reach the chain,
because `DB_GUARANTEE_PROOFS` had no chain row. It has five now. Every mutation is raw SQL, run outside the
ORM on purpose, because the point is that Postgres refuses what the application would never send.

| Guarantee | Kind | Mutation (raw SQL, abbreviated) | Expect | At | Proves | `object` |
|---|---|---|---|---|---|---|
| A transaction cannot be written without a link | `'not-null'` | `INSERT … (tenant_id, …) VALUES (…)` omitting `chain_checksum` | `23502` | statement | invariant 97 | `{ catalogue: 'column-not-null', schema, table: 'billing_transactions', column: 'chain_checksum' }` |
| Two links cannot share a position | `'unique-index'` | `INSERT …` copying a live row's `chain_seq` with a fresh checksum | `23505` | statement | invariant 97 | `{ catalogue: 'index', schema, table: 'billing_transactions', name: 'billing_transactions_tenant_chain_seq_uq' }` |
| A link cannot cite a predecessor that does not exist | `'foreign-key'` | `INSERT …` with `prev_chain_checksum = repeat('f',64)` | `23503` | statement | invariant 97 | `{ catalogue: 'constraint', schema, table: 'billing_transactions', name: 'billing_transactions_prev_chain_fk' }` |
| The chain cannot fork | `'unique-index'` | `INSERT …` with the `prev_chain_checksum` of an existing successor | `23505` | statement | invariant 97 | `{ catalogue: 'index', schema, table: 'billing_transactions', name: 'billing_transactions_tenant_prev_chain_uq' }` |
| Only position 1 may have no predecessor | `'check'` | `INSERT …` with `chain_seq = 2, prev_chain_checksum = NULL` | `23514` | statement | invariant 97 | `{ catalogue: 'constraint', schema, table: 'billing_transactions', name: 'billing_transactions_genesis_ck' }` |

Every row carries `proves`, `object` and `spec`, because `DbGuaranteeProof` requires the first
(`16` §A: `readonly proves: InvariantId`), `23-the-invariant-ledger.md`'s invariant 138 requires the second, and
`16` §A requires the third. `proves` is invariant 97, the invariant minted in §3b — **an earlier draft of this
table had no `proves` column at all, which means those five rows could not have been authored and doc 23's
`L2` cross-check would have failed in both directions.** The `spec` path for all five is
`tests/@guarantees/integrity/integration/integrity_ledger_chain_engine_refusals.spec.ts`.

**Both asks this table made of `23-the-invariant-ledger.md` were granted, and the table above is written in
what it granted rather than in what it asked for.** An earlier draft carried `kind: check*` on the `NOT NULL`
row and `kind: unique-index†` on the foreign-key row, two footnotes explaining that neither was really true,
and a paragraph beginning *"If 23 declines either…"*. Doc 23 declined neither: `'not-null'` and
`'foreign-key'` are members of the `kind` union, and `object` exists as `ProofObject`, a tagged union over
`trigger` · `constraint` · `index` · `policy` · `grant`. So the footnotes are gone, the hedge is gone, and the
five `object` cells are values of that union instead of the free prose they were.

**The `NOT NULL` row needed one more thing from `ProofObject` than the grant shipped, and it is a variant
rather than a redesign.** A column-level `NOT NULL` has no name: it lives in `pg_attribute.attnotnull`, not in
`pg_constraint`, so none of the five granted variants can point at one and `kind: 'not-null'` would have been
granted into a field that cannot express it. That is the same argument doc 23 made about grants, which have no
name either and got their own variant identified the way PostgreSQL identifies one. A not-null is identified
the way PostgreSQL identifies **it**: by column.

```ts
| { readonly catalogue: 'column-not-null'; readonly schema: string; readonly table: string; readonly column: string }
```

Executed on PostgreSQL 14.24: the refusal is `23502` and its message is
`null value in column "chain_checksum" of relation "billing_transactions" violates not-null constraint`, which
carries exactly the triple the variant holds and no name at all. So the first row's `object` is
`{ catalogue: 'column-not-null', schema, table: 'billing_transactions', column: 'chain_checksum' }`. The
alternative was to declare the constraint as a named table `CHECK (chain_checksum IS NOT NULL)` and take
`23514`, which is nameable but replaces a column property the whole schema already uses with a one-off written
only to satisfy a proof literal. Shaping the schema to fit the registry is backwards; the registry is the
thing that has to fit.

`23502` and `23503` are **not in `PG_ERROR_CODES`** today, which matters more than it looks: `isDecidedPgError`
rethrows anything outside the union, so a foreign-key violation on the chain link would escape the money
`catch` as a raw Postgres error — defect `T10`'s exact shape, one code family over.

**Both rows are appended here, once, and `21-outbound-containment.md` consumes them by citation.** That
document also needs `23503` — for the real foreign key from a transaction's kind column to
`billing_movement_kinds` — and `PgErrorSpec` carries a single `decides` string, so two documents appending
`23503` with two different `decides` values is a merge conflict inside a closed total literal, which is the
exact drift the literal exists to prevent. One row, one `decides`, naming both:

```ts
{ code: '23502', name: 'not_null_violation',    decides: 'invariant 97 · the chain link is never absent' },
{ code: '23503', name: 'foreign_key_violation', decides: 'invariant 97 · the chain link cites a real predecessor; and 21 · an unclassified movement kind' },
```

### 3b. The invariants this document adds, and why there were none

`F3`'s residual hole was enumerated precisely and one item of it survived the first draft: *no invariant
asserting the chain.* Every "invariant" this document referenced was an existing one (35, 41, 63, 67, 69, 77),
so `DB_GUARANTEE_PROOFS`'s required `proves: InvariantId` had nothing to point at and `23`'s `L2` cross-check
failed in both directions. Three are minted.

| Id | Invariant | Mechanism | Tier |
|---|---|---|---|
| 97 | **Every money transaction carries a chain link, and per tenant those links form exactly one linear list starting at 1 with no branch, no orphan and no reused position** | the six constraints of §3, born with the table in stub `0012`, with the five `DB_GUARANTEE_PROOFS` mutations above | **engine** |
| 98 | **A published canonical field-set version's output bytes never change** — any change to them is a new version | the per-version byte golden of §5b, with a mutant canonicaliser as its control fixture | **4 · scan** |
| 99 | **Every tenant holding money rows has its chain walked on a bounded cadence, and the age of that walk is observable** | the declarative schedule of §6(1) + the two doctor rows of §6(2) and §6(4), whose absent-row semantics are errors | **3 · boot**, `doctor: true` |

The numeric ids were **not assigned here**, and that was right: the invariant table is append-only under `D7`
and six sibling documents were minting invariants in the same round, so an id picked in isolation collides.
The integrator assigned them in one pass across all seven documents, and this document's three landed at 97,
98 and 99, carried through `DB_GUARANTEE_PROOFS`'s `proves`, `PG_ERROR_CODES`'s `decides`, and the three
`TRACEABILITY.md` rows, one per invariant, citing `F3`, `F43` and `F23` respectively.

Invariant 97 is engine-tier and names a proof, so `23`'s `L2` passes in both directions. Invariants 98 and 99
are not engine-tier and name no proof, which `L2` permits and which is the correct answer: no constraint can
hold either of them.

**Their tier cells are written in `23-the-invariant-ledger.md`'s vocabulary, which an earlier draft of this
table was not.** It wrote `scan / spec` and `boot + observational`, and neither `spec` nor `observational` is a
member of `ENFORCEMENT_TIERS`, so `L4` would have failed on both rows with nothing saying what they should
have said instead. `23` §3.1 has since ruled: a spec **is** the scan tier by another name, and `observational`
is not a tier at all but the `doctor` field on the row. So 98 is `4 · scan`, and 99 is `3 · boot` with
`doctor: true` carrying the two rows that watch it after boot.

---

## 4. `N18` · One link rule, three consumers: the extraction, not a fourth copy

Wave 1b already promises that *"the hash chain's second copy is eliminated first: the allocator is generalised
once in core and consumed by all three"* (`14` §1b). §2 has just established that conto cannot consume the
*writer*, because the writer owns a transaction and the money transaction owns it instead. What conto consumes
is one tier lower and it is the only part that must not diverge:

```ts
// packages/core/src/services/chain/chain_link.ts — exported from `/internal`, like the writer.
export interface ChainTail  { readonly seq: bigint; readonly checksum: string }
export interface ChainLink  { readonly seq: bigint; readonly checksum: string; readonly prevChecksum: string | null }

/** sha256(canonicalBytes + "\n" + (prev ?? "")), hex. The ONE link rule on this platform. */
export function chainChecksum(canonicalBytes: string, prevChecksum: string | null): string

/** The tail→link rule: seq+1, prev = tail checksum, genesis when tail is absent. */
export function linkChain(canonicalBytes: string, tail: ChainTail | null): ChainLink

/** `hashtext` key derivation, so two chains cannot silently share a lock namespace. */
export function chainLockKey(namespace: ChainNamespace, scope: string): string
```

The seam takes **canonical bytes, never a row**. That single decision is what makes the extraction safe over
live data: `WormLedgerWriter` and `AiAuditWriter` keep their own canonicalisers, their own coercions and
therefore their own bytes, and the extraction cannot move a checksum that already exists. It is also what lets
conto disagree with core about a coercion that matters — core does `Number(seq)`
([worm_ledger_writer.ts:154](packages/core/src/services/worm_ledger_writer.ts#L154)) and reads `Number(dbRow.seq)`
back ([:257](packages/core/src/services/worm_ledger_writer.ts#L257)), and a money ledger's positions and
amounts do not go through a float (§5).

**The ask on core, and its declared alternative.** The extraction is a wave 0 item asked of core, on the mould
of `03` §B2's ask: one new module under `src/services/chain/`, both existing writers rewritten to call it,
exported from `/internal` so no public surface moves and no api-extractor golden changes. **If core says no**,
conto imports `wormChecksum` from `/internal` and re-exports nothing — accepting the coupling to a function
whose name says `worm` — and the maintenance bomb below is then keyed to that import instead. What conto does
**not** do under either answer is compute sha256 over a `prev` itself, anywhere.

`ChainNamespace` is a closed union of the three namespaces (`'worm_ledger:'`, `'ai_audit:'`,
`'conto_ledger:'`) with an architectural spec asserting they are pairwise distinct. **What that spec does and
does not catch is worth being exact about, because the paragraph it replaces claimed more.**
`pg_advisory_xact_lock(hashtext(...))` keys on an `int4` — verified: `pg_typeof(hashtext('conto_ledger:abc'))`
is `integer` — so all three namespaces share one 32-bit space and collisions are certain at scale. At 10 000
tenants across three namespaces the birthday probability of at least one colliding pair is around 10 %.

**A collision is a latency event, never a correctness event**, and that is why the spec is still worth
having and why it is not the mitigation. Two distinct keys hashing alike means two chains take *one* lock, so
both serialize: over-serialization, never under-serialization. The failure the spec does catch is the one that
is *systematic* rather than per-pair — a duplicated prefix, which cross-serializes two whole ledgers for
every tenant rather than for one unlucky pair. Naming the mechanism precisely matters because a reader who
believes distinct prefixes prevent `hashtext` collisions will size a capacity model on it.

Two residuals, stated rather than left for load: `hashtext` is an internal PostgreSQL function with no
cross-major compatibility guarantee and nothing in the repo pins it; and invariant 69's per-command session
locks live in the **same** `int4` space while sitting entirely outside `ChainNamespace`, so the union cannot
reach them — verified, a `pg_advisory_lock(k)` and a `pg_advisory_xact_lock(k)` on the same key resolve to a
single `pg_locks` row of `locktype = 'advisory'` with the same `classid/objid/objsubid`. The union bounds the
three chains against each other and nothing else.

The namespace constant carries *"Not host-tunable"*, because the space it protects is shared with two other
packages and a host does not own it.

### 4a. The maintenance bomb, re-keyed

`15-maintenance-bombs.md` maps *"a fourth copy of the hash chain"* to *"scan of the advisory lock outside the
allocator"*. `F42`'s premise that the gate is inert is **half right and the half matters**: a fourth copy
produced the ordinary way — copy-paste of the generalised writer — does take the lock and is caught. What walks
past is the shape that is actually dangerous, a writer that serializes with `FOR UPDATE` or with nothing at
all, which is live defect 5's shape. And the collision is real: Invariant 69 mandates a named
`pg_advisory_lock` per money command, so legitimate advisory locks outside the allocator exist **by design**,
which makes the scan born-red and therefore destined to be weakened, exactly as the `Date.now()` precedent
(`N13`) was.

The row is re-keyed to chain primitives rather than to locks.

**The import closure is not this document's to build.** An earlier draft declared a second closure literal
(`CHAIN_WRITERS`) scanned by a second script over the same modules — which is the duplication this bundle
exists to remove, one level up from the chain itself. `19-exactness-at-the-boundaries.md` §4.5 already states
that *"`moneyWire` is outside the declared import closure of the chain canonicaliser, which invariant 63's
`check-conto-import-closure.mjs` already enforces and already counts"*. So the closure is **consumed**:
Invariant 63's `Record<PublicEntry, readonly string[]>` gains one entry naming the modules permitted to import
`chainChecksum`, `linkChain` and anything matching `canonical*_fields`, and invariant 63's existing counter and
per-entry child-process spec cover it. One import-closure literal on this platform, not two. What that Record
needs and does not have is a key that is not a `PublicEntry` — the chain canonicaliser is internal — and that
shape question goes to the literal's owner rather than being solved by forking the scanner.

**`check-conto-chain-primitives.mjs`**, in `npm run check`, corpus from `readTrackedFiles`, three rules, none
of which duplicates invariant 63:

1. **No module outside invariant 63's chain-canonicaliser closure derives a chain link.** Textual matching on
   one statement is not enough, and the version this replaces proved it: `createHash('sha256')` with a `prev*`
   value in the *update chain* is defeated by two statements
   (`const input = previousChecksum + '\n' + body` then `createHash('sha256').update(input)`), by
   `createHash('sha512')`, by `crypto.subtle.digest`, and by any local `hash(a, b)` helper. So the rule is a
   **backward dataflow** one: for every call to a digest constructor (`createHash` with any algorithm,
   `crypto.subtle.digest`, `createHmac`) outside the closure, walk the argument expression back through
   same-scope `const` bindings and template literals, and flag it if any leaf is an identifier or property
   matching `/prev|previous|tail|head/i` **and** any leaf is a concatenation. Two statements, three
   statements or an intermediate helper all resolve to the same leaves.
2. No module outside the closure declares a function whose name matches `/chain|link/i` and which both reads a
   `MAX(seq)`-shaped expression and performs an `INSERT` in the same body — the lock-free-allocator shape,
   which rule 1 misses entirely when the hashing is delegated.
3. No migration stub outside a declared `CHAINED_TABLES` list creates a column matching
   `/prev_.*(checksum|hash)/` or `/chain_seq/`.
4. No module acquires a `pg_advisory_lock` in a function body **after** a `chainLockKey` call, which is §2a's
   lock order made checkable rather than conventional.

`CHAINED_TABLES` and the closure entry are both counted from their literals at gate time; **no prose in this
document states how many entries either has**, because a number written beside a literal reads correct after
the literal changes, which is the drift `23` exists to catch.

Its **control fixture is a lock-free fourth chain writer, written in the shape the old regex could not see**:
it reads a tail with `SELECT … ORDER BY seq DESC LIMIT 1 FOR UPDATE`, binds
`const input = previousChecksum + '\n' + body` on one line, calls `createHash('sha512').update(input)` on the
next, and inserts into a table with a `prev_checksum` column, taking no advisory lock anywhere. It is written
to defeat the previous rule on purpose: a fixture that only the current pattern can catch proves the pattern,
not the gate. It must be caught by rules 1, 2 and 3 independently, and the spec asserts **which rules fired**,
not merely that something did — a fixture caught by one rule while the other two are broken is a gate with two
dead rules and a green light.

Its **negative control** is a legitimate `pg_advisory_lock('conto.payout')` inside a money command, which must
**not** be flagged — because a gate that fires on invariant 69's own mechanism is a gate somebody will
allowlist into silence.

**Anti-inert floor.** Counting is necessary and it is not sufficient: files scanned, chained tables matched
and closure entries resolved can all be non-zero while rule 1 matches nothing, ever. So the floor is an
**assertion that the control fixture was caught, by name, on every run**, printed as a per-rule tally
(`rule 1: 1 hit in the fixture, 0 elsewhere`) and failing if any rule's fixture hit count is zero. The counts
are still printed, because a scan that cannot say how much it looked at cannot say it looked; they are just no
longer the whole floor.

---

## 5. `J18` · The canonical bytes, and the golden that pins them

Invariant 35 versions the field **set** with a total `Record<FieldsVersion, Canonical>`. `F43` is right that
this guards the version-to-function *mapping* and says nothing about the function's *output*: a refactor inside
one version — a bigint rendered `100` instead of `"100"`, microseconds instead of milliseconds, key order from
an object spread — changes the hash input of every historical row while the `Record` stays total, every scan
stays green, and the property tier writes and verifies with the same mutated build. Worse, the chaos tier drops
and rebuilds the chain each run by construction, so no row written by an older build ever survives into a
verification.

**v1's canonical array, positional and frozen:**

```ts
export const CONTO_CHAIN_FIELDS_VERSIONS = [1] as const
export type ContoChainFieldsVersion = (typeof CONTO_CHAIN_FIELDS_VERSIONS)[number]

export const CANONICAL_CHAIN_FIELDS: Record<
  ContoChainFieldsVersion,
  (row: ContoChainRow, seq: bigint) => readonly unknown[]
> = {
  1: (row, seq) => [
    1,                          // the version marker, FIRST
    row.tenantId,
    seq.toString(),             // a decimal string, never Number()
    row.transactionId,
    row.movementKind,
    row.contractVersion,
    row.idempotencyKey,
    row.currency,
    row.reversalOfTransactionId ?? null,   // nullable BY DOMAIN: only a reversal has one
    legsDigest(row.legs),       // re-derived, never read from a column: see below
    row.legs.length,
    new Date(row.occurredAt).toISOString(),
  ],
}
export const CONTO_CHAIN_FIELDS_VERSION: ContoChainFieldsVersion = 1
```

Three deliberate divergences from the AI mould, each with its reason. **v1 leads with its own marker**, where
AI's v1 does not and cannot ([ai_audit_writer.ts:286-292](packages/ai/src/services/ai_audit_writer.ts#L286-L292)):
AI's asymmetry is permanent because v1 predates the scheme, and conto is born versioned so it does not have to
inherit a wart. **Positions and amounts are decimal strings, never numbers.** `bigint` arrives from `pg` as a
string and `Number()` above 2^53 loses the low digits; D5 says money does not float, and a canonicaliser that
coerces is a canonicaliser that can lose a cent in the evidence while the ledger row itself is right. **An
unrecognised stored version is a distinct break**, not a fold to v1. AI reads an unknown version as v1 so it
fails the checksum
([ai_audit_writer.ts:386-390](packages/ai/src/services/ai_audit_writer.ts#L386-L390)); that is safe and it
produces the wrong diagnosis, because the operator reads `'checksum'` and cannot tell a rolling deploy from an
attack. Conto's break union is `'gap' | 'prev_link' | 'checksum' | 'unknown_fields_version'`, and the fourth
member is what makes catastrophe F's rolling-deploy row honest: an old node meeting a v2 row reports that it
cannot judge it, and does **not** report `ok`.

`reversalOfTransactionId` is in the array because a reversal and a fresh transaction carrying identical facets
must not hash alike, and it is the one member of v1 that is **null for most rows and non-null for some** —
which is what makes `absent is not zero` testable here at all (§5b).

`fields_version` carries `CHECK (fields_version >= 1)` and no upper bound. An upper bound is available and is
deliberately not taken: it would make every canonical-set version a schema migration on a table holding years
of rows, and — worse — during a rolling deploy it would make the *new* node's writes fail against the *old*
node's constraint, turning a version bump into an outage. The upper bound is held one tier down, by the total
`Record` at compile time and by the fail-closed read-back at verify time. That is a tier dropped, on purpose,
with the cost named.

### 5a. The legs, and the walk's real cost

`legsDigest(legs)` is `sha256` over
`JSON.stringify(legs.map(l => [l.accountId, l.direction, l.amountMinor.toString(), l.currency]))` with the
legs in the recipe's emitted order. The leg order is part of the digest because a reordered pair of legs is a
different transaction to anyone reading it.

**It is re-derived at verify time from `billing_ledger_entries`, and it is deliberately not a stored column.**
The tempting alternative — `legs_digest char(64)` and `leg_count integer` on `billing_transactions` — makes
the walk single-table and cheap, and it is wrong for one reason that is not about cost. The four immutability
triggers forbid `UPDATE`, `DELETE` and `TRUNCATE`; **they do not forbid `INSERT`.** A leg appended to an
already-committed transaction is permitted by every trigger in `0013`, and against a stored digest it is
invisible: the column still holds the old digest and the old count, and the chain verifies. Against a
re-derived digest the appended leg changes the recomputed digest and the walk reports `checksum` at that
transaction.

**The attack is narrower than "any appended leg", and stating it at full width would have been the same
over-claim this document keeps refusing.** `0013`'s immutability triggers are not the only thing in the
transaction's way. `0012`'s **deferred** double-entry trigger runs at `COMMIT` and raises `P0001` on a
transaction whose legs do not sum to zero (`16-operational-checklist.md` §203), which is the same fact §2 of
this document states as *"the deferred trigger makes a transaction with one surviving leg unable to commit at
all"*. So a single appended leg does not survive: it unbalances the transaction and the commit is refused.
What survives is a **balanced appended pair**, two legs that sum to zero, inserted against a transaction that
already committed.

That is still an attack, and it is still the one that decides the choice. A balanced pair moves real money
between two accounts and attributes it to a transaction an auditor has already reconciled: the ledger's own
double-entry invariant is satisfied, every immutability trigger is satisfied, the balances materialise, and
under a stored digest nothing anywhere disagrees. Narrowing the claim does not weaken the argument for
re-derivation, it removes the half of it that a reader could check and find false.

**So the walk is a join, and the bound has to be over what the join reads.** `verify()` reads

```sql
SELECT t.*, e.account_id, e.direction, e.amount, e.currency
  FROM billing_transactions t
  JOIN billing_ledger_entries e ON e.transaction_id = t.id AND e.tenant_id = t.tenant_id
 WHERE t.tenant_id = ? AND t.chain_seq > ?
 ORDER BY t.chain_seq ASC, e.leg_index ASC
```

**Two column names in that statement were wrong, and one of them was a column that does not exist anywhere.**

`e.amount_minor` is `e.amount`. `19-exactness-at-the-boundaries.md` §2.2 pins every unsigned money column in
every `billing_*` money table as `specificType('amount', 'conto_minor')` and adds
`billing_ledger_entries_amount_positive` on `amount` by that name. The TypeScript leg carries `amountMinor`
and the column is `amount`; a walk that selects a column the schema does not have fails at the first tenant,
and the digest it would have re-derived is the whole mechanism this section exists for.

`e.leg_index` **is** the right ordering key and it appeared in this one statement and in no schema, which is
worse than the wrong name: the re-derivation branch requires the recipe's emitted leg order to be persisted,
or the digest recomputed at verify time is not the digest that was hashed at write time. Without a persisted
order the join returns rows in whatever order the plan produces, so the same untampered transaction can
re-derive two different digests on two runs and report a break that is not there. So §3 adds the column, and
it is normative rather than implied:

```
billing_ledger_entries
  leg_index  smallint  NOT NULL   -- the recipe's emitted position, 0-based
  CONSTRAINT billing_ledger_entries_leg_index_uq UNIQUE (transaction_id, leg_index)
  CONSTRAINT billing_ledger_entries_leg_index_nonneg CHECK (leg_index >= 0)
```

The unique constraint is not decoration either. An appended balanced pair has to take `leg_index` values, and
every value below the transaction's leg count is already taken, so the pair either collides on `23505` or
lands at indices past the end, where it changes the re-derived digest exactly as intended. Reusing an index is
refused by the constraint and would have required an `UPDATE` the immutability triggers already forbid.

so its cost is entries, not transactions. `operations.chainWalkMaxRows` is therefore declared as a bound on
**entry rows read per run**, and the number of transactions a run covers is derived from it rather than
configured: a tenant whose transactions average two legs advances roughly twice as far per run as one
averaging four. **A run stops only at a transaction boundary**, so the watermark never lands mid-transaction
and a transaction is never half-verified. An earlier draft named this threshold as a bound on transactions
while specifying a walk whose cost is entries, which is a threshold that does not bound what it says.

`legs_digest` and `leg_count` also do not appear as columns in §3, which is what makes this consistent: there
is exactly one place either value exists, and it is the entries.

### 5b. The byte golden, on invariant 41's mould

Invariant 41 already carries this exact shape for documents — *"a spec that re-renders with a changed template
and demands the same byte"* — and the corpus applies it nowhere else. It applies here.

**Per published version, a checked-in fixture** at `tests/fixtures/chain/canonical_v<N>.json`, holding a
synthetic `ContoChainRow`, the pinned canonical string, and the pinned sha256. The row's field values are
chosen so that each plausible refactor moves a byte:

| Field | Fixture value | The refactor it catches |
|---|---|---|
| `seq` | `9007199254740993` (2^53 + 1) | a return to `Number(seq)`: it renders `…992` and the golden goes red |
| a leg's `amountMinor` | `9007199254740993` minor units | the same coercion on money, which is the one that costs a cent |
| `occurredAt` | `2026-03-01T00:00:00.123456Z` | milliseconds vs microseconds truncation |
| `currency` | `"XTS"` | — (a stable anchor so a whole-array shift is visible) |
| `idempotencyKey` | a key containing `"` and `\` | an escaping change in the serializer |
| `reversalOfTransactionId` | `null`, in a second fixture row whose `legs.length` is `0`-adjacent | *absent is not zero* — the rule AI states at `nullableInt` |
| `contractVersion` | `2` | a number rendered as a string, or the reverse |

Two rows an earlier draft promised are **gone, because v1's array cannot express them.** It listed a
"metadata-shaped nested object, keys authored `{b, a}`" against a switch from sorted keys to insertion order,
and v1 is flat: it has no nested object, so no key-order refactor could move a byte and the row pinned
nothing. A discriminator that cannot fire is worse than an absent one, because the table reads as coverage.
The key-order hazard is real, but it lives one level down — inside `legsDigest`, whose input is an array of
four-tuples — so it is pinned where it exists rather than where it reads well:

**A second golden, on the digest's own input.** `tests/fixtures/chain/legs_digest_v<N>.json` pins the exact
string handed to `sha256` for a three-leg fixture, and its discriminators are the ones the nesting admits: a
leg tuple reordered internally, the leg array reordered, an amount rendered as a number instead of a decimal
string, and a fourth leg appended. This is the fixture that would catch the appended-leg case of §5a if the
digest were ever re-derived by a second code path.

`"XTS"` rather than a real country's currency: it is the ISO 4217 code reserved for testing, so the anchor is
simultaneously a valid code the parser accepts and a code no jurisdiction issues. `D1` lists countries among
the things nothing hardwires, and a checked-in fixture pinning `"MAD"` is a real ISO code sitting in the
repository for no reason but that someone had to pick one.

The spec recomputes and asserts **byte equality on the canonical string and hex equality on the checksum**, per
version, and asserts that the number of fixtures it loaded equals `CONTO_CHAIN_FIELDS_VERSIONS.length` — so a
new version with no fixture is red rather than uncounted. Its **control fixture is a mutant canonicaliser**:
the spec's own self-test swaps positions 4 and 5 of the v1 array in a local copy and demands the golden fails,
because a golden nobody has seen go red is a golden that may be comparing a value to itself.

The rule the golden holds, which no type can: **any change to a published version's output bytes requires a new
version.** And the same golden is retrofitted to `worm_ledger` and `ai_audit_logs` as part of §4's extraction,
where it pins today's bytes. Pinning today's bytes does not prove the past was never broken — nothing can prove
that now — it prevents the next break, which is the whole of what a golden ever buys and is worth saying
plainly.

---

## 6. Who walks it in production

Today: nobody, on either shipped chain. The property tier walks a generated ledger, chaos row E walks a
deliberately broken one, and `DOCTOR_CHECKS` contains no chain check. An entry-row edit made consistent
with the balance leaves every live alarm green until an auditor asks, and the recovery point is then unknown.
This is the finding with the longest unbounded latency in the pack and it needs three mechanisms, not one,
because each covers what the others cannot see.

**(1) The cadence — a declarative schedule, tier: boot.** `definePlugin`'s `schedules` seam already fans a tick
out over active tenants through the tenant queue
([tenant_scheduler_service.ts:37-63](packages/core/src/services/tenant_scheduler_service.ts#L37-L63)), which
is exactly the per-tenant shape of a per-tenant chain:

```ts
schedules: () => [
  {
    kind: 'schedule',
    name: scheduleName('conto.chain.verify'),
    job: 'conto:chain:verify',
    everyMs: resolved.operations.chainVerifyIntervalMs,   // DEFAULT_/MAX_ pair
    jitterMs: DEFAULT_CONTO_CHAIN_VERIFY_JITTER_MS,       // 10k tenants must not fire in one instant
    deliveryGuarantee: 'reconciling',                     // a missed tick self-heals: the watermark moves further next time
    statuses: CONTO_CHAIN_VERIFY_STATUSES,                // see below: NOT the scheduler's default
  },
]
```

**`statuses` is set explicitly and that is the whole point of the line.** `SCHEDULER_ACTIVE_STATUSES` defaults
to `['active']` ([tenant_scheduler_service.ts:22](packages/core/src/services/tenant_scheduler_service.ts#L22)),
and a suspended or failed tenant still holds money history whose chain an auditor will ask about. Taking the
default would mean that suspending a tenant silently stops verifying its ledger, the same class of quiet stop
this whole section exists to close, arriving through a default nobody read.

```ts
export const CONTO_CHAIN_VERIFY_STATUSES = [
  'active', 'suspended', 'failed',
] as const satisfies readonly TenantStatus[]
```

**The `satisfies` clause is doing work, and an earlier draft of this line did not compile.** It wrote
`['active', 'suspended', 'draining']`. `TenantSchedule.statuses` is `readonly TenantStatus[]`
([tenant_scheduler_service.ts:49](packages/core/src/services/tenant_scheduler_service.ts#L49)) and
`TENANT_STATUSES` is `['provisioning', 'active', 'suspended', 'failed', 'deleted']`
([contracts.ts:30](packages/core/src/types/contracts.ts#L30)). There is no `'draining'` tenant status:
`draining` is the **provider identity's `routing_state`** from `03-ledger-and-data.md` and
`04-extension-and-adoption.md`, and the draft conflated a routing state with a tenant lifecycle state because
both words describe winding something down. Two vocabularies, one word, and the type system was the thing that
would have caught it.

The same draft also omitted `'failed'`, which is worse than the type error because it type-checks. A `failed`
tenant is one whose provisioning or migration broke; it holds every money row it had before it broke, and by
this paragraph's own argument it is among the tenants most likely to be in dispute. It is in the set.

`'provisioning'` and `'deleted'` are out, and for one reason rather than by omission: **there may be no schema
to walk.** A provisioning tenant's schema is being created and a deleted tenant's may be gone, so a walk
scheduled against either can fail on `to_regclass` rather than on a chain break, which is a false break in the
one report that must never cry wolf. Their absent watermark rows are exempt from (2) for that reason and no
other.

It is **not host-tunable**: the set of statuses whose money must remain verifiable is not a host policy, and a
host that could shrink it could switch off the verification of exactly the tenants an auditor will ask about.

**(2) The freshness gauge — a doctor check, tier: scan-at-runtime.** The schedule needs a queue, and a queue
that is not running fires nothing and says nothing. The doctor check is the backstop that works without one:
`conto.ledger_chain_verify_age`, severity **error**, capability `ledger`, `reads: 'primary'`, threshold
`operations.chainVerifyMaxAgeMs`, spec
`tests/@guarantees/integrity/integration/integrity_chain_verify_age_doctor.spec.ts`. It reads the verification
watermark's `verified_at` and reports past the threshold.

**And a missing row is an error, not an unaged green.** `billing_chain_verifications` is keyed
`tenant_id PRIMARY KEY` and written only by a walk that has run, so on a fresh install, on a tenant nobody has
ever walked, and after any restore that loses the marker table, **there is no row at all** — and a row that
does not exist is not "past" a max age. Written naively this check reads green on precisely the deployment it
exists to catch. So the rule is the one the anchor row already uses and this one previously did not: it reports
**the lag or the absence**. A tenant with at least one `billing_transactions` row and no
`billing_chain_verifications` row is an **error**, worded as *never walked* rather than as an age, because an
operator who reads "0 ms old" will believe the opposite of the truth. The spec's control fixture is a tenant
with money rows and the marker row deleted; a check that passes that fixture is the check this paragraph
replaces.

**(3) The walk itself, bounded.** Incremental from the last **verification watermark**, not from the balance
checkpoint. Those are two different claims and sharing one row is the defect the AI replicator's migration
already names: a balance checkpoint says *the fold up to here is sealed*; a verification watermark says *the
chain up to here verified*. A new table, deliberately **not** append-only because it is a position marker:

```
billing_chain_verifications
  tenant_id            uuid        PRIMARY KEY
  last_verified_seq    bigint      NOT NULL
  last_verified_checksum char(64)  NOT NULL
  verified_at          timestamptz NOT NULL DEFAULT now()
  full_walk_at         timestamptz NULL      -- the last COMPLETED walk from genesis
  full_walk_started_at timestamptz NULL      -- when the in-progress full walk left genesis
  full_walk_seq        bigint      NULL      -- how far that in-progress walk has got
```

**The last two columns are what make `--full` finishable, and without them the error row (4) declares is
unclearable.** A full walk starts at genesis with no seed and is capped at `chainWalkMaxRows` entry rows like
any other run. On a tenant whose ledger exceeds one batch that run stops mid-chain, `full_walk_at` stays
`NULL`, the next invocation starts at genesis again, and the two doctor rows page forever with no operator
action that can clear them. Meanwhile `COMMAND_GATES` declares the command `resumable: true` on the ground
that *"the watermark IS the resume point"*, which is true of the incremental walk and false of the one flag
that deliberately ignores the watermark.

So `--full` carries its own cursor, separate from `last_verified_seq` because it means something different: a
full walk in progress writes `full_walk_seq` at each batch boundary and resumes from it, and it sets
`full_walk_at = now()` and clears both in-progress columns **only when it reaches the tail**. A full walk that
is interrupted and re-invoked continues; one that is abandoned leaves a visible cursor rather than nothing.
That is also the fixture `16` §C asks for on any `resumable: true` command: interrupt the run midway, invoke
it again, and assert it neither restarts from genesis nor skips the segment it had not reached.

**What a resumed full walk does and does not promise, said here rather than discovered later.** Its guarantee
is *every row that existed when this walk left genesis*, which is why `full_walk_started_at` is recorded and
reported rather than being an implementation detail. An edit made to an already-walked segment while the walk
is still running is not caught by that pass; it is caught by the next one. A full walk that spans days on a
large tenant therefore has a detection latency measured from its **start**, not its finish, and the runbook
number in (4) is the interval between starts.

The walk reads `chain_seq > last_verified_seq` with a real SQL lower bound, capped at
`operations.chainWalkMaxRows` **entry rows** per run (§5a) so a 3 a.m. doctor run can never become a full table
scan. **The watermark advances only over a segment that verified** — never past a break, never on a partial
read — which is the fail-closed ordering `ai_audit_archive` already implements for its own checkpoint and the
inverse of the lie the replicator's docblock warns about.

**(4) The full walk, and the honest reason it must exist.** An incremental walk never revisits rows below the
watermark, so an edit to an old row is invisible to it *by construction*. `tenant:conto:ledger:verify --full`
walks from genesis with no seed and sets `full_walk_at`. Detection latency for a below-watermark edit is
therefore bounded by the full-walk cadence and by nothing else, and that sentence belongs in the runbook next
to the number, because an operator who believes the nightly incremental covers it has been told something
false.

**Two doctor rows, not one, because `DoctorCheckSpec` carries one severity and one threshold key.** `16` §B
declares `severity: 'error' | 'warn'` and `threshold: keyof ContoOperationsConfig | null`, both singular, so a
row reporting "warn then error past `chainFullWalkMaxAgeMs`" does not compile — it is two severities and, in
practice, two thresholds wearing one row. Rather than propose a type change to a literal this document does not
own, it splits:

| Check id | Severity | Capability | Threshold | Spec |
|---|---|---|---|---|
| `conto.ledger_chain_full_walk_stale` | warn | `ledger` | `operations.chainFullWalkWarnAgeMs` | `…/integrity_chain_full_walk_doctor.spec.ts` |
| `conto.ledger_chain_full_walk_overdue` | error | `ledger` | `operations.chainFullWalkMaxAgeMs` | `…/integrity_chain_full_walk_doctor.spec.ts` |

`chainVerifyMaxAgeMs > chainVerifyIntervalMs` has a sibling assertion here: `chainFullWalkMaxAgeMs` must exceed
`chainFullWalkWarnAgeMs`, on resolved values, or the warn row is unreachable and the error row is the only one
that ever fires — a two-row ladder collapsed to one rung by configuration is worse than one row, because the
table still reads as a ladder.

**And `full_walk_at IS NULL` is an ERROR on both rows, not an unaged green.** A NULL has no age. A deployment
that has never *completed* a `--full` is exactly the deployment whose below-watermark edits nobody has ever
looked for, and it is the state both rows exist to bound. The row is clearable, which it was not until the
resume cursor above existed: both rows carry `full_walk_started_at` and `full_walk_seq` in their payload, so a
walk that is genuinely working through a large ledger reads as an error **with visible progress** rather than
as a flat red an operator learns to ignore. A cursor that has not moved between two doctor runs is the signal
that the walk is not running at all, and it is legible without a new threshold key. *Absent is not zero* is a rule this document quotes from AI's
`nullableInt` in its own fixture table (§5b); it applies to a doctor row for the same reason it applies to a
canonical field, and an earlier draft applied it to one and not the other.

**(5) The command, with all six of its registration surfaces named.** `tenant:conto:ledger:verify` is a new ace
command, and `00-foundation.md` §5.4 says in terms that *"a new command breaks a gate belonging to CORE
(`commands_documented.spec.ts` lives in core's suite)"*. `F23`'s residual hole was literally *"the command
inventory contains no verify command"*, and a command added in prose without its registrations is that hole
with an extra sentence. So:

| Surface | What it gets |
|---|---|
| `ContoCommandName` union + `COMMAND_GATES` (`16` §C) | one entry; a command with no entry does not compile |
| `CommandGate` fields | `destructive: false`, `movesMoney: false`, `lock: null`, `batched: true` (so the spec demands a batch-size flag, which `--max-rows` is), `resumable: true` (two resume points, not one: `last_verified_seq` for an incremental run and `full_walk_seq` for `--full`, per (3)) |
| `exitCodes` | `{ ok: 0, findings: 1, partial: 1, misconfigured: 2 }` — `findings: 1` is a chain break, `partial: 1` is a run that hit `chainWalkMaxRows` before the tail |
| core's `commands_documented.spec.ts` inventory | one row; this is the CORE gate §5.4 names, and it goes red on the wave that adds the command, deliberately |
| docs page | `docs/reference/commands/tenant-conto-ledger-verify.md`, which `npm run test:integrity` requires for every ace command |
| `docs/.vitepress/config.ts` | its nav entry, per `00-foundation.md` §5.5, which is itself traced |

It takes **no advisory lock**: it is read-only and moves no money, so invariant 69 does not reach it. Two
concurrent `--full` runs on one tenant waste work and cannot corrupt anything, because the watermark advances
monotonically and only over a verified segment.

`ledger_chain_broken`'s posture, which the corpus declared as a code and never gave one: **paged, not retried,
and it does not engage the outbound kill switch.** The break is emitted as `guard.conto_ledger_chain_broken`
(critical, a signal guard on AI's precedent: it emits, it does not throw, because the walk already reported and
exited non-zero), and it is thrown as `ContoException('ledger_chain_broken')` by the two paths that must refuse
to build on it — advancing the verification watermark, and sealing a checkpoint.

**Both of those paths are background, and this document says so rather than letting the code's own rows imply
otherwise.** Its `HTTP_STATUS` row is `503` and its `RETRYABILITY` row is `fatal`, because `E1`'s three
`Record`s are total and every code must carry all three; but **no request path produces `ledger_chain_broken`,
so no load balancer ever reads that 503.** That is stated plainly because §7 argues one section later that a
code with an `HTTP_STATUS` row no request can produce is an inert row invariant 67's gate exists to prevent —
and an argument that applies to `ledger_drift` applies here verbatim. The difference that keeps this a code
rather than a guard-only signal is real and it is narrow: `ledger_drift` has no throwing producer at all, while
`ledger_chain_broken` has two, and a *throw* is what the watermark advance and the checkpoint seal need in
order to refuse. Invariant 67's test therefore exercises it through the seal path with a genuinely broken
fixture chain — the real producer, not a constructed exception thrown into the void — and the 503 row is
carried, unreachable, and labelled unreachable here so nobody builds a runbook on it.

**It does not auto-engage the kill switch, and that is a decision against the finding's instinct.** A chain
break is the one alarm here that a *benign* event can produce — a restore, a data migration, a canonicaliser
refactor that slipped past the golden. Freezing every payout on it converts an integrity signal into a payout
denial-of-service triggered by our own deploy. Drift does not have that property (§7), and drift is what
engages the switch.

---

## 7. `ledger_drift`, and the refold nobody was running

`ledger_drift` is the corpus's declared answer to the owner-tamper scenario and it is not a `ContoErrorCode`,
has no row in the three total `Record`s, and has no producer: `DOCTOR_CHECKS` contains only *distance
between sealed checkpoints*, which is staleness and not correctness. The immutability triggers sit on
`billing_ledger_entries`, so an `UPDATE … SET balance` on `billing_accounts` fires no trigger, satisfies the
`held ≤ balance` check, and is invisible to a three-way reconciliation that compares the transit account
against the provider and the bank — it touches none of those bands. Payout authorisation reads that
materialised figure. The gap is real and it is the most expensive one in the pack.

**`ledger_drift` becomes a guard, not an error code**, and this is a deliberate departure from the finding's
proposed fix. Nothing refuses a caller's request when drift is found: the detector is a background fold, and a
code with an `HTTP_STATUS` row no request can ever produce is precisely the inert row that invariant 67's gate
exists to prevent — it would be *satisfied* by a test that constructs the exception and throws it into the
void. `guard.conto_ledger_drift` is registered critical, phase runtime, with the refold named as its
`guardFile`, and D4 is satisfied by the emission rather than by a code nobody throws. The corpus's own sentence
— *"the code remains as a tampering alarm"* — is corrected to *the alarm remains, as a guard*.

**Two doctor rows produce it.**

*The refold*, `conto.ledger_balance_refold`, severity error, capability `ledger`, `reads: 'primary'`, threshold
`operations.refoldAccountsPerRun`, spec
`tests/@guarantees/integrity/integration/integrity_ledger_balance_refold_doctor.spec.ts`. Per account, fold the entries since the last sealed checkpoint and compare
against the stored `balance` and `held_balance`. Bounded: N accounts per run, ordered by staleness, N a
`DEFAULT_*` / `MAX_*` pair. The latency this buys is arithmetic and must be published, not implied: with A
accounts, S sampled per run and a cadence of C, the worst case before any given account is refolded is
`(A / S) × C`. That is a real number an operator can read and dislike, and it is the honest alternative to
implying continuous coverage.

*The sealing rule*, which closes what the finding could only suspect. The corpus never said how a checkpoint is
computed, and the silence is the defect: a seal that reads the stored column wraps a tampered figure in a fresh
valid digest, and the next refold agrees with itself. Specified here: **a checkpoint is sealed from a fold over
entries, never from the stored column, and a seal whose fold disagrees with the stored balance refuses** —
emitting `guard.conto_ledger_drift` and throwing rather than sealing. Tier: service, because the engine cannot
fold. The engine holds the two halves it can: `billing_balance_checkpoints` gains the four immutability
triggers (it has no immutability control specified anywhere today, while its non-reconciliation is chaos row
E's green condition), and each checkpoint row carries `chain_seq` and `chain_checksum` **NOT NULL**, the chain
head it was sealed at. Cross-witnessing is the point: a resealed checkpoint over an edited row must also carry
a chain head that verifies, so forging one now requires forging both.

**Those triggers go into `0015`, with the table, and not into `0013`.** An earlier draft put them in `0013`,
which is the migration that creates the ledger immutability triggers — and `11-migrations.md`'s wave-1 ledger
row orders `0013_create_billing_ledger_immutability_triggers` **two stubs before**
`0015_create_billing_balance_checkpoints_table`. `F24`'s adversarial verdict says it in one line, quoted
elsewhere in this document: *"0013 creates the triggers two stubs before 0015 creates the table."* Executed on
PostgreSQL 14.24, `CREATE TRIGGER … ON <table that does not exist yet>` raises

```
ERROR:  42P01: relation "conto_probe.billing_balance_checkpoints" does not exist
```

and Lucid wraps each migration in its own transaction, so `0013` rolls back and **the migration chain stops
dead** on every install and every upgrade. This was the document citing its own evidence and then contradicting
it, and it is the one defect here that is not a degradation but a hard stop.

**Drift *does* engage the outbound kill switch, where a chain break does not.** The asymmetry is not a
preference. A refold disagreement is arithmetic over rows that are present; a canonicaliser refactor cannot
produce one, a restore cannot produce one, and the only ordinary explanations are a write that bypassed the
single writer or a fold that is wrong. Charges and entries continue; payouts and captures stop. That is item
62's split, and drift is the condition it was written for.

**And the trigger-state check, which this document needs and does not own.** The adversary is the owner, and
the shipped compliance control asserts nothing useful against them: it names three trigger names on one table
and does not read `tgenabled` at all
([audit_immutability_control.ts:3-45](packages/core/src/services/compliance/controls/audit_immutability_control.ts#L3-L45)),
so a trigger that is present and disabled reads as *satisfied*. Chaos row E's first line stages an adversary
who disables exactly those triggers.

`17-database-trust-model.md` already declares this check as one of its three named observational layers
against the owner. **It is consumed, not duplicated.** An earlier draft of this document introduced a second
row, `conto.money_table_triggers_armed`, with a different and worse predicate; two doctor rows for one question
with incompatible SQL is the drift the bundle is being repaired for. One row, one predicate, one home, and the
home is 17.

What this document contributes to that row is the two things it needs and 17 cannot know:

**The table set.** The row must cover the tables the immutability triggers actually sit on:
`billing_transactions`, `billing_ledger_entries` and — after the fix above — `billing_balance_checkpoints`.
The earlier draft iterated `CHAINED_TABLES`, the list of tables permitted to carry chain columns, which under
§2's per-transaction scope **excludes `billing_ledger_entries` entirely** — the table the four triggers sit on
and the table `F5`'s and `F24`'s adversary edits. A check written to close a blind spot that skips the table
with the blind spot is worse than no check, because it reports coverage.

**The predicate, which needs tightening and this is the evidence for it.** `pg_trigger.tgenabled` has four
values, verified on 14.24 by creating one trigger in each state:

| `tgenabled` | Set by | Fires on an ordinary local `UPDATE`? | `<> 'D'` | `IN ('O','A')` |
|---|---|---|---|---|
| `O` | the default | yes | passes | passes |
| `A` | `ENABLE ALWAYS TRIGGER` | yes | passes | passes |
| `R` | `ENABLE REPLICA TRIGGER` | **no** | **passes** | refuses |
| `D` | `DISABLE TRIGGER` | no | refuses | refuses |

Both halves were executed. With only the `ALWAYS` trigger armed, an ordinary `UPDATE` raised the trigger's
exception — so `= 'O'` would **false-positive on a hardening step**, and a doctor row that pages on a
deployment that armed its triggers *harder* than default is a row somebody allowlists into silence, which is
the argument §4a makes against the old lock scan. With only the `REPLICA` trigger armed, the same `UPDATE`
succeeded silently and raised nothing; it raised only after `SET session_replication_role = replica`. So `'R'`
is a trigger that exists, is not disabled, satisfies `<> 'D'`, and **does not protect the money table on the
origin path**.

The ask on 17 was therefore one character-class narrower than the `<> 'D'` an earlier draft of that document
wrote: `tgenabled IN ('O','A')` for the money tables. **17 §2.4 granted it**, re-ran the four states on 14.24
and published the same table, so there is one predicate across the bundle and it is the narrow one. The
residual that ask was filed against is closed: an owner running
`ALTER TABLE billing_ledger_entries ENABLE REPLICA TRIGGER …` no longer passes the trust check. It is worth
recording why it nearly shipped, because the shape recurs: `<> 'D'` is the predicate you write when you are
thinking about the verb an attacker types, and `IN ('O','A')` is the one you write when you are thinking about
what the catalogue value means. Only the second survives a state nobody enumerated.

---

## 8. The owner problem, and the anchor

Everything above lives in the database that the acknowledged adversary controls. Chaos family E stages an
adversary with owner privilege who disables the triggers and edits a row, and asserts that `verify()` catches
it. That green condition is true for the one-column edit it names and **false for the adversary it stages**:
the same owner can update the edited row's `chain_checksum`, recompute the suffix with the open-source
canonicaliser, and reseal the checkpoint. After that the walk is green, the refold agrees, and `SR6`'s claim
that the library can prove *nothing has been silently edited* is refuted while every declared mechanism reports
clean.

There are exactly two honest responses and this document takes both.

**The anchor, tier: boot for its presence, open for its operation.** After the money transaction commits, the
chain **head** — `{ tenantId, chainSeq, chainChecksum, fieldsVersion, occurredAt }`, sixty-four hex characters
and no money — is handed to the host's declared anchor sink, awaited **inline on the request path after
commit**, fire-and-forget, `Promise.allSettled` across sinks, per-sink timeout
`CONTO_CHAIN_ANCHOR_TIMEOUT_MS`. This is `#anchorSafe`'s shape
([ai_audit_writer.ts:473-477](packages/ai/src/services/ai_audit_writer.ts#L473-L477)) and its rule is the same:
**never on the fail-closed path**, because the row is already durable and turning an object-store blip into a
503 on every charge is availability damage for zero integrity gain.

**Inline is stated once, here, and §9 is corrected to match it.** An earlier draft claimed `#anchorSafe`'s
shape in this section and justified the anchor timeout's non-tunability in §9 with *"the anchor runs on a
worker"*. Both cannot be true, and the difference is load-bearing: a host-lengthened deadline on a worker
stalls a worker pool, while the same deadline inline stalls **the request** and holds its connection past the
money command's own budget. Inline is the choice, and it carries a cost this document must name rather than
bury — every money command makes one off-box call after commit, so a tenant's charge rate is a request rate at
the anchor sink.

**The seam returns a receipt, and core's audit-destination registry cannot.** `AuditLogDestination.write`
returns `Promise<void> | void`
([audit_log_destination_registry.ts](packages/core/src/services/audit_log_destination_registry.ts)) — it is
write-only, and `Promise.allSettled` over N destinations cannot even say *which* one confirmed, so with two
sinks a mark would mean "at least one of them, maybe". Adding a return value to that interface is a major
`AUDIT_CONTRACT_VERSION` bump on a shipped public core surface. So the anchor does **not** route through that
registry. It declares its own sink on the shape that already returns a receipt,
`AiAuditReplicationSink`'s ([audit_seam.ts:352-369](packages/ai/src/gateway/audit_seam.ts#L352-L369)):

```ts
export interface ContoChainAnchorSink {
  readonly name: string
  /** Write the head off-box. Returns whatever the destination calls what it just wrote. */
  put(head: ContoChainHead): Promise<{ readonly receipt: string }>
  /** Read back the head this sink last accepted for a tenant. OPTIONAL, and §8's whole detection depends on it. */
  fetch?(tenantId: string): Promise<ContoChainHead | null>
}
```

Marks land in `billing_chain_anchors (tenant_id PK, last_anchored_seq, head_checksum, receipt, anchored_at)`,
advanced **only on a confirmed receipt**, with the replicator's ordering discipline quoted rather than
re-derived: sink first, mark second, and a duplicate off-site batch is harmless where a gap is not. The
receipt is bounded by `MAX_CONTO_CHAIN_RECEIPT_LENGTH` and judged by `validateReceipt`'s discipline
([audit_replication.ts:119-134](packages/ai/src/services/audit_replication.ts#L119-L134)) **before** the write:
absent, non-string, empty or over-long are all *the batch did not land*, so the mark does not move and the next
run resumes from the same place. An earlier draft declared `receipt varchar(512)` with no refusal rule at all,
which leaves a host-supplied string one `22001` away from failing the fail-open anchoring path, or silently
truncated into a receipt that is not the one the sink issued. The column width and the constant are one number
in `constants.ts`, not two that can disagree, and `512` is the shipped precedent's number
([0005_create_ai_audit_replication_checkpoints_table.stub:33](packages/ai/stubs/migrations/0005_create_ai_audit_replication_checkpoints_table.stub#L33)).

**`verify()` cross-checks the anchor — against the SINK, never against the local row.** This is the correction
that decides whether §8 buys anything at all. The only artefact holding an anchored head locally is
`billing_chain_anchors.head_checksum`, a table in the database §8's own staged adversary **owns**: not in the
immutability trigger set, and outside `CHAINED_TABLES`. An owner who disables the triggers, edits a row,
re-signs the suffix and reseals the checkpoint also runs `UPDATE billing_chain_anchors SET head_checksum = …`,
and a comparison against that row never fires. Cross-checking a local marker against a locally recomputed
value detects nothing whatever against the one adversary the anchor was built for.

So the comparison is against `sink.fetch(tenantId)`, and the design is honest about what follows from
`fetch` being optional:

- **`fetch` present.** After walking, compare the computed checksum at the sink-reported `seq` against the
  sink-reported head. A mismatch at a position whose local recompute succeeded is reported as
  `anchor_mismatch`, a fifth break reason with its own runbook entry. `billing_chain_anchors` is then what it
  actually is — a position marker and a receipt store, not evidence — and the doctor says so.
- **`fetch` absent.** `anchor_mismatch` is **unreachable**, and the doctor row reports the sink as
  *write-only*. The anchor still buys the receipt ("the head at seq N left this box under receipt R"), which
  is worth having and is not a detection. No chaos row asserts a detection in this configuration.

`ContoChainAnchorSink` is a new host seam, so `00-foundation.md` §5.9 applies in full: a boot check that
`put` is `typeof === 'function'` and, if `fetch` is present, that it is too; and a request-time fail-closed
consumer that treats a throwing or hanging `fetch` as *unknown*, never as *matched*.

**And the discriminator is weaker than an earlier draft claimed.** *"A mismatch at a position whose local
recompute succeeded cannot be a canonicaliser change, so it is a re-signed suffix"* excludes canonicaliser
changes correctly and **does not exclude a restore-then-replay**, which produces the identical signature: the
local recompute succeeds everywhere and the anchored head at seq K disagrees. This document's own *What this
does not buy you* says a restore is precisely what the anchor exists to detect, and §6 lists a restore among
the benign chain-break sources — so `anchor_mismatch` is keyed on a signature shared with the one benign event
the design most expects. The runbook entry therefore opens with the question the mechanism cannot answer —
*was this tenant's database restored since the anchored mark* — and the honest statement is that the anchor
separates tampering from a restore only when an operator can answer it. That is a runbook fact, not a
mechanism, and calling it a mechanism would be the second alarm nobody can act on.

**And the acknowledgement, because a default that a host can miss is not a default.** `config.conto.ledger`
carries `chainAnchor` (the destination declaration) and `acknowledgeUnanchoredLedger: boolean`. Boot **refuses**
when neither is present, through the single `fail()` funnel, emitting `guard.conto_config_invalid`. A host with
no off-site sink can still run — many hosts' threat model does not include their own DBA, and refusing them
outright would be a library deciding a risk it does not own — but it says so in its config file, and the doctor
carries `conto.ledger_chain_anchored` (severity **warn**, capability `ledger`, threshold
`operations.anchorMaxLagRows`, spec `…/integrity_chain_anchor_doctor.spec.ts`) reporting **the lag, the
absence, or a sink that cannot be read back** — three states, because the third is the one that decides whether
`anchor_mismatch` can ever fire and an operator reading only a lag would never learn it. On the mould of the
shipped
`ai_audit_no_offsite_replication` finding whose own wording is the honest one: *the hash chain and the
append-only triggers make tampering detectable, but a role that can DROP them takes the evidence with it.* This
is `00-foundation.md` §5.11's pattern — a relaxed fail-closed default carries a paired `acknowledge<X>` and a
doctor check — applied to the one place in the corpus where the adversary is the operator.

**The chaos rows are rewritten** rather than left promising a detection the mechanism cannot deliver. Family E's
owner row becomes two, and neither claims more than it holds:

| Injected failure | Green condition |
|---|---|
| As owner: disable triggers, edit a row, recompute the suffix, reseal the checkpoint — **with no anchor configured** | the walk is green **and the doctor reports the ledger is unanchored**. The spec asserts the limit is surfaced, not that the tampering is caught, because it is not |
| The same, **with a write-only sink** (`fetch` absent) — and the adversary also rewrites `billing_chain_anchors` | the walk is green, `anchor_mismatch` does **not** fire, **and the doctor reports the sink is write-only**. The spec asserts the limit, because a local marker the adversary owns detects nothing |
| The same, **with a `fetch`-capable sink whose stored head predates the edit** — and the adversary rewrites `billing_chain_anchors` as well | `anchor_mismatch` at the sink-reported seq, with the local recompute succeeding at that seq. The adversary rewriting the local mark must not change the outcome; that is what makes the comparison a detection rather than a fixture |
| A **restore** to a point before the anchored head, with no tampering at all | `anchor_mismatch` at the same position and with the same signature — asserted as an **expected false positive**, so the spec pins that the two are indistinguishable rather than letting a reader assume they are not |
| N concurrent recipes appending on one chain scope (family D, missing today) | the chain is linear: `count(*) = successful appends`, every checksum cited as `prev` exactly once, no `23505` escapes as a raw error, and no money command aborts — the advisory lock of §2a is what makes the last clause achievable |

The second and third rows are the repair of a fixture that used to be weaker than the threat model one line
above it. An earlier draft's green condition was *"the same, with an anchor whose mark predates the edit"* —
which quietly staged an adversary who edits the ledger and then leaves the anchor mark alone, while the row
directly above defined that adversary as one who reseals whatever stands in the way. The spec passed because
the fixture was polite. Both rows now have the adversary rewrite `billing_chain_anchors`, and the outcome is
allowed to differ only on whether the sink can be read back.

---

## 9. Thresholds, and where each one lives

No threshold is a literal in source. Each is a `DEFAULT_*` / `MAX_*` pair in `constants.ts`, with the `MAX_*`
imported into `validate_config.ts` and asserted through `assertBoundedInteger`.

| Config key | Constant pair | Bounds |
|---|---|---|
| `conto.operations.chainVerifyIntervalMs` | `DEFAULT_CONTO_CHAIN_VERIFY_INTERVAL_MS` / `MAX_…` | the schedule's tick |
| `conto.operations.chainVerifyMaxAgeMs` | `DEFAULT_CONTO_CHAIN_VERIFY_MAX_AGE_MS` / `MAX_…` | doctor error threshold on watermark age |
| `conto.operations.chainFullWalkWarnAgeMs` | `DEFAULT_CONTO_CHAIN_FULL_WALK_WARN_AGE_MS` / `MAX_…` | doctor **warn** threshold on `full_walk_at` |
| `conto.operations.chainFullWalkMaxAgeMs` | `DEFAULT_CONTO_CHAIN_FULL_WALK_MAX_AGE_MS` / `MAX_…` | doctor **error** threshold on `full_walk_at` |
| `conto.operations.chainWalkMaxRows` | `DEFAULT_CONTO_CHAIN_WALK_MAX_ROWS` / `MAX_…` | **entry** rows read per incremental walk (§5a) |
| `conto.operations.refoldAccountsPerRun` | `DEFAULT_CONTO_REFOLD_ACCOUNTS_PER_RUN` / `MAX_…` | accounts per refold run |
| `conto.operations.anchorMaxLagRows` | `DEFAULT_CONTO_ANCHOR_MAX_LAG_ROWS` / `MAX_…` | doctor threshold on anchor lag |
| — | `DEFAULT_CONTO_CHAIN_VERIFY_JITTER_MS` / `MAX_CONTO_CHAIN_VERIFY_JITTER_MS` | schedule jitter, so 10 000 tenants do not fire in one instant. A host with a small tenant count legitimately wants less spread, so it is tunable, bounded, and asserted `< chainVerifyIntervalMs` |
| — | `MAX_CONTO_CHAIN_RECEIPT_LENGTH` | **Not host-tunable**: it is the `billing_chain_anchors.receipt` column width, and a config key that could exceed the column would turn a long receipt into a `22001` on the mark write |
| — | `MAX_CONTO_CHAIN_APPEND_ATTEMPTS` | **Not host-tunable**: a chain `23505` under §2a's lock means the lock was bypassed, and letting a host raise the replay count turns a structural fault into a longer retry storm over money |
| — | `CONTO_CHAIN_ANCHOR_TIMEOUT_MS` | **Not host-tunable**: the anchor is awaited **inline on the request path after commit** (§8), so a host-lengthened deadline holds the request and its connection past the money command's own budget. A slow sink is a doctor finding, not a knob |
| — | `CONTO_CHAIN_LOCK_NAMESPACE` | **Not host-tunable**: the `hashtext` `int4` space is shared with two other packages |
| — | `CONTO_CHAIN_VERIFY_STATUSES` | **Not host-tunable**: which tenant statuses keep their money verified is not a host policy (§6(1)) |

Every constant is either a `DEFAULT_*` / `MAX_*` pair or carries *"Not host-tunable"* with its reason, which is
what `00-foundation.md` §5.8 requires and what an earlier draft did for every threshold except the jitter — a
bare constant used in §6's schedule block and absent from this table entirely, which is exactly the shape §9's
opening sentence forbids.

**Two cross-field assertions, on resolved values.** `chainVerifyMaxAgeMs` must exceed `chainVerifyIntervalMs`,
and `chainFullWalkMaxAgeMs` must exceed `chainFullWalkWarnAgeMs`, both compared **after** defaults are applied,
on the mould of AI's `tokenTtl >= sessionTtl` check
([validate_config.ts:731-745](packages/ai/src/validate_config.ts#L731-L745)) — a host that sets only one of a
pair is judged on what will actually run. Without the first the doctor pages on every run of a schedule that is
working perfectly, the row gets ignored, and then it is ignored on the night it means something. Without the
second the warn rung is unreachable and the ladder is a ladder in the table only.

---

## 10. Where the migrations land

The chain columns and their six constraints go into **`0012_create_billing_ledger_core_tables`**, born with the
table, because a `NOT NULL` chain column added later is the retrofit invariant 35 is on the list for. The chain
head columns on the checkpoint row **and its four immutability triggers** both go into **`0015`**, with the
table they protect — not into `0013`, which runs two stubs earlier and would raise `42P01` (§7).

The two new stubs are named and **unnumbered**: `0047_create_billing_chain_verifications_table` and
`0048_create_billing_chain_anchors_table`, both in the `ledger` capability channel. **The integrator assigns
every ordinal**, updates `11-migrations.md` §6's inventory block and recomputes the capability graph's
per-profile file counts. An earlier draft picked its own ordinals and reasoned about which range they fell in;
five sibling documents are adding stubs in the same round, and `MIG5` is explicit that a renamed basename
re-creates a live table, so a self-assigned ordinal is a data-loss bug wearing a numbering convention.

Neither table has an ordering dependency beyond existing before the first walk, so any ordinal after `0015`
works. Both are position markers and neither is append-only, and each says so in its own migration, following
the rule the AI checkpoint stub states out loud: **evidence tables are append-only; position markers are not.**

**Where the services live, because `D8`'s first clause is that everything resolves from the container.**
`billing_chain_verifications` and `billing_chain_anchors` are both stateful per-tenant markers with a service
in front of them, and core enforces container resolution architecturally for exactly this shape. Three
singletons are registered in conto's provider `register()` and resolved with `container.make`, never `new`-ed:
`ContoChainWriter` (the link derivation and the §2a lock, injected into the money recipes),
`ContoChainVerifier` (the walk, the watermark, the anchor cross-check — the one consumer of both marker
tables), and `ContoLedgerRefold` (§7's fold and the sealing rule). The anchor has no service of its own: it is
a method on `ContoChainVerifier` for reads and a call inside `ContoChainWriter` for writes, because a fourth
singleton holding one optional host sink is a registration nobody would resolve.

Two trap notes for whoever writes them, both verified in shipped code. The stubs will hardcode
`withSchema('backoffice')` while the writer honours `backofficeSchemaName`, and `/stubs/` is exempt from
`check-no-hardcoded-backoffice.mjs` — a renamed-backoffice host gets tables in one schema and queries against
another. And `isStubPublished` matches legacy un-namespaced files by basename, so a `conto` stub whose basename
collides with a satellite's already-published one is silently treated as published and its table is never
created. Neither is conto's to fix; both are conto's to survive.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Writing a link (the chain columns on the transaction row) | **closed** | it is the same `INSERT` as the money row: there is no second write to fail, and six engine constraints refuse a malformed one. This row is about **malformed** inputs and says nothing about concurrency; the next two rows do |
| Two correct concurrent money commands on one tenant | **serialized** | the §2a advisory lock, taken before the tail read and held to `COMMIT`. Verified on 14.24: the second command waits for the first and then reads the new tail. The cost is that a tenant's money commands do not overlap, for the transaction's full duration including deferred-trigger evaluation |
| A chain `23505` that survives the lock | **closed, then replayed** | it means the lock was bypassed, not that two commands raced. The `23505` aborts the whole money transaction (`25P02` on the next statement, verified), so there is no in-place retry: it maps to `ledger_chain_contention` (503, retryable) and the command replays from the top under its idempotency key, bounded at three attempts |
| A verify walk finding a break | **recorded** | emits `guard.conto_ledger_chain_broken`, pages, exits non-zero. It does not stop inbound money: a break is evidence about the past, and refusing today's charges does not mend it |
| Advancing the verification watermark over a break | **closed** | a mark that claims a broken segment verified is a permanent lie, and the next run starts above the hole |
| Sealing a checkpoint whose fold disagrees with the stored balance | **closed** | a fresh valid digest wrapped around a tampered figure is the mechanism defeating itself |
| A refold finding drift | **closed for outbound only** | payouts and captures stop, charges and entries continue. Drift has no benign explanation; a chain break does |
| Anchoring the head off-site | **open** | best-effort inline after commit, `allSettled`, bounded deadline. The row is already durable; a sink blip must not become a 503 on every charge |
| Reading the anchored head back for the cross-check | **open, and reported** | a throwing, hanging or absent `fetch` yields *unknown*, never *matched*. A sink that cannot be read back makes `anchor_mismatch` unreachable, and the doctor says so rather than the walk implying a detection it did not perform |
| Booting with neither an anchor destination nor `acknowledgeUnanchoredLedger` | **closed** | through the single `fail()` funnel. A host may run unanchored; it may not do so without having noticed |
| An unrecognised `fields_version` on a stored row | **closed** | reported as `unknown_fields_version`, never folded to v1 and never reported `ok` |

## What this does not buy you

**The engine holds the chain's shape, never its content.** Postgres refuses a fork, a gap, an orphan and a
dangling link. It cannot tell you that `chain_checksum` is the sha256 of the row, because recomputing it would
take a second canonicaliser written in plpgsql and kept byte-identical forever, which is the duplication that
would fail silently in the one place a divergence is undetectable. A bug in our canonicaliser produces a
self-consistent chain of wrong bytes and every constraint in §3 commits it happily.

**A watermark makes the walk cheap by not looking at what it has already looked at.** Rows below it are
unvisited between full walks, by construction. The full walk is the only thing that covers them and it is a
cadence, not a per-run cost.

**The chain proves nothing was edited. It says nothing about what was never written.** A movement that never
reached the ledger leaves a chain that verifies perfectly, and only reconciliation against the provider and the
bank can see it.

**A restore that loses the tail produces a chain that verifies.** The evidence of what was lost is exactly what
was lost; the anchor is the only artefact that can say the head moved backwards, and only if it ran before the
loss **and only if its sink can be read back** — a write-only sink stores the head somewhere nobody can ask.

**`anchor_mismatch` does not distinguish tampering from a restore.** Both produce a mismatch at a position
whose local recompute succeeded, which is the same signature. The runbook asks the operator; the mechanism
cannot.

**The local anchor row is not evidence.** `billing_chain_anchors` lives in the database the acknowledged
adversary owns and carries no immutability trigger. It is a position marker and a receipt store. Any comparison
that ends at that row proves only that the row agrees with itself.

**One link rule, three verify folds.** §4 shares the checksum derivation, which is where a divergence would be
undetectable. Core's walk, AI's walk and conto's walk remain three implementations that have already diverged
on their lower bound and now diverge again on whether the leg digest is re-derived. That is stated because §1's
opening claim used to imply otherwise.

**A tenant's money throughput is now bounded by its chain.** §2a's lock is held for the money transaction's
full duration, so one tenant's money commands run one at a time. This buys the chain and costs the concurrency,
and no configuration recovers it.

**The byte golden pins today's bytes.** Retrofitted to `worm_ledger` and `ai_audit_logs`, it prevents the next
break and proves nothing about the past, because nothing can now.

## Blast radius

The chain columns are on `billing_transactions`, so §3 is inside wave 1b's point of no return: the first
confirmed entry in production. Getting the canonical array wrong is recoverable by a version bump; getting the
*constraints* wrong is a migration over money. The extraction in §4 reaches beyond conto — it rewrites the
internals of two shipped writers with live rows in two host apps, which is why it ships with byte goldens for
both and why it is a wave 0 item rather than a wave 1b one. And `ledger_drift` moving from the code union to
the guard registry changes what an operator alerts on, so it lands with its runbook entry or it lands as a
guard nobody has wired.

**The boot refusal in §8 is a one-way door for EXISTING installs, and that is a sharper claim than the
precedent it is built on.** `00-foundation.md` §5.11's pattern — a relaxed fail-closed default carries a paired
`acknowledge<X>` and a doctor check — has so far been applied to *new* defaults, where nobody is running yet.
This one lands on installed hosts: **a running deployment that upgrades with neither `chainAnchor` nor
`acknowledgeUnanchoredLedger` set fails to boot.** That is correct behaviour and it is not a surprise anybody
should meet in production, so it carries three things or it does not ship: a named entry in the upgrade notes
for the wave, the config key in the release's breaking-change list, and a doctor row that fires on the version
*before* the refusal lands, telling a host to set one of the two while its deployment still boots. Without that
last one the mechanism is a boot failure delivered by a version bump.

**Two counted literals move and neither is this document's to edit.** `16-operational-checklist.md`'s
`DOCTOR_CHECKS` block and its `DB_GUARANTEE_PROOFS` block both sit inside count gates
(`<!-- count:doctor-checks -->`, `<!-- count:db-guarantee-proofs -->`), and this document adds five doctor rows
(chain verify age, full-walk stale, full-walk overdue, refold, anchor lag) and five proof rows. The counts and
the prose numbers around them both change, and `23`'s `doc-count-bidirectional` floor compares them in both
directions, so a document that appends rows and leaves the count blocks alone fails that gate rather than
drifting quietly. Every reference to "the fifteen doctor rows" has been removed from this document for the same
reason: a number written beside a literal in a document that is adding to that literal is wrong before it is
committed.

**And no `AUDIT_CONTRACT_VERSION` bump is needed**, which is worth stating because the obvious design would
have required one. §8 declares its own `ContoChainAnchorSink` rather than adding a return value to core's
shipped `AuditLogDestination`; that keeps the blast radius inside conto's config surface and off a public core
interface with third-party implementers. The cost of that choice is a second host seam to document alongside
core's audit destinations, and hosts wiring both will wire two.

## Honesty bound

**Tamper-evidence holds fully only below owner privilege.** Above it, and with no anchor configured, an
adversary who can disable a trigger can also re-sign the suffix and reseal the checkpoint, and every mechanism
in this document then reports clean. That is not a gap this design closes; it is the boundary of what any
control inside the database can hold, and the corpus's chaos green conditions have been rewritten so they stop
claiming otherwise.

**With an anchor configured, it holds to the extent the destination is outside the adversary's reach**, and the
library cannot know whether it is. It can see that a head left and a receipt came back. Whether the destination
is genuinely write-once, and whether the person who can drop a trigger can also rewrite the bucket, is the
operator's property — the same sentence the shipped AI check already tells its own operators, and it is not
softened here because money is involved.

**With an anchor whose sink is write-only, it holds nothing extra at all.** `anchor_mismatch` is unreachable
without a read-back, and the honest position is that such a deployment has bought a receipt and not a
detection. An earlier draft of §8 compared against a local table the adversary owns and reported that
comparison as the detection the anchor exists to buy; that was a mechanism that read well and held nothing, and
it is the reason this bound is now stated in three places rather than one.

**The refold's coverage is a sample, and its latency is `(A / S) × C`.** Continuous coverage is not on offer at
any account count worth having, and implying it would be worse than the number.

**None of this makes the accounts correct.** It makes them consistent and traceable, which is `SR6`, and it is
the claim most likely to be read backwards by the person who most needs to read it forwards.
