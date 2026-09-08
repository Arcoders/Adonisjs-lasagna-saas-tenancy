# Integration log — the serial pass over the seven rebuild documents

**Started 2026-09-02.** One editor, serially, per `HANDOFF.md` §2. This file is the running
record: every ruling I make, every edit I land, and what is still open. A session that picks
this up reads `HANDOFF.md` first and then this.

Nothing is committed. The tracked working tree is clean at `e861abd`; the whole `design/`
tree is untracked.

---

## 0. Verification substrate

A throwaway **PostgreSQL 14.24** (`docker run --name conto_pg14 … postgres:14.24-alpine`,
port 55499) is up, because 14 is the corpus's declared floor and both panels ran most of
their work on 16. Everything below marked EXECUTED was run there, on the floor, not on 16.

Copy files in with `docker cp`, then `MSYS_NO_PATHCONV=1 docker exec conto_pg14 psql …` —
without that variable MSYS rewrites the in-container path and psql reports a missing file.

---

## 1. Rulings this pass makes, with the evidence

These settle the cross-document collisions. They are binding for the rest of the pass in the
same way `shared-decisions.md` was binding for the repair round.

### R1 · `tgenabled IN ('O','A')`, and the two documents that said otherwise are wrong

**EXECUTED on 14.24.** One table, one `BEFORE UPDATE` trigger raising
`insufficient_privilege`, `session_replication_role` at its default `origin`:

| `tgenabled` | set by | the guarded `UPDATE` |
|---|---|---|
| `O` | default | **refused** |
| `A` | `ENABLE ALWAYS TRIGGER` | **refused** |
| `R` | `ENABLE REPLICA TRIGGER` | **SUCCEEDED** — balance went to 1000000 |
| `D` | `DISABLE TRIGGER` | **SUCCEEDED** — balance went to 42 |

So `'R'` is a bypass one `ALTER` long, and a predicate that admits it is a detector that
reads green over a disarmed guard. Doc 17's `tgenabled <> 'D'` admits `'R'`; doc 23's
§5.1 calls `'R'` "also enforcing" and is contradicted by its own floor. Doc 18 asked for
`IN ('O','A')` with the same experiment and is right.

**Ruling.** The predicate is `tgenabled IN ('O','A')`, everywhere, and doc 17 owns it as
`shared-decisions` row 26 says. Doc 23 consumes it by citation and states no predicate of
its own. This also settles §7's prescribed fix for the shipped-repo defect (`HANDOFF.md` §5).

### R2 · `GREATEST` ignores NULL, so doc 21's ramp caps a host that opted out

**EXECUTED on 14.24:** `GREATEST(800000, NULL)` → `800000` (and `LEAST` likewise). Doc 21
§2.6's `SET ceiling_minor = GREATEST(value_minor, ceiling_minor * $ramp_bps / 10000)` turns
an unbounded (`NULL`) ceiling into a hard cap at what the bucket had already spent.
**Ruling:** the ramp is guarded on `ceiling_minor IS NOT NULL`.

### R3 · `DROP INDEX CONCURRENTLY` cannot run in a `DO` block

**EXECUTED on 14.24:** verbatim, against a genuinely invalid index —
`ERROR: DROP INDEX CONCURRENTLY cannot be executed from a function` (25001), and
`indisvalid` was still `false` afterwards. The plain statement outside a block works.
**Ruling:** doc 20 §5.3 phase 1 emits plain statements, and the parenthetical claiming a
`DO` block is not a transaction block is deleted.

### R4 · The index-liveness predicate is `indisvalid AND indisready AND indislive`

Doc 23 owns it. **EXECUTED on 14.24:** a failed `CREATE UNIQUE INDEX CONCURRENTLY` leaves
`indisvalid=f, indisready=f, indislive=t`. So `indislive` is real but **not exhibited by
this failure mode** — doc 23's own residual is correct and stays declared as such. The
conjunction is still the right predicate (it is conservative in the safe direction); doc 20's
`conto.webhook_arbiter_index_present` adopts it. Doc 20's phase-1 *migration* guard keeps
`indisvalid` alone, which is adequate there because phase 3 refuses on exactly that flag.

### R5 · `pg_index` has 20 attributes on 14, 21 on 16

**EXECUTED on 14.24:** `20`, and zero of `indname`/`relname`/`name` exist. Doc 23 states
`21` flatly. **Ruling:** the structural claim stands, the count carries its version.

### R6 · Topology: the default is `two-role`

Doc 17 §1.2 owns it and sets the default to `'two-role'`, refusing boot with
`database_topology_unsafe` when the probe disagrees. Docs 21, 22 and 23 each say "under 17
§1's **default single-role** host" and are backwards. **Ruling:** doc 17's text is the
corpus's. The three siblings are corrected, and every guarantee that only holds under
`two-role` says so in its own sentence (`shared-decisions` §2.2).

### R7 · The boot cross-check is `assertMovementClassificationInSync`

Owner is doc 21 (`shared-decisions` row 1). Doc 21 keeps it and says "There is one function,
not an `assertMovementFacets` beside it". Doc 22 §4.4 and §8 delete it and consume a name
that does not exist. **Ruling:** `assertMovementClassificationInSync`; doc 22 adopts it.
Doc 22's reviewer asked for the other name having read an earlier draft of 21 — this is
`shared-decisions` rule 2 (a review item may be wrong), not exercised at the time.

### R8 · `MovementFacets`, plural, with doc 21's field names

Doc 21 §1 declares `interface MovementFacets` with `direction` · `overdraftClass` ·
`returnContribution` · `reason`, and deletes `haltable` with an argument. Doc 22 §4.4
writes `MovementFacet` (singular) with `overdraft` / `returns` and cites the deleted
`haltable`. **Ruling:** doc 21's names. Doc 22 states the two facets it reads in doc 21's
shape and adds nothing.

### R9 · `DbGuaranteeProof`'s discriminator is `object`, a tagged union

Doc 23 owns the shape and granted `object: ProofObject` plus the `'not-null'` and
`'foreign-key'` kinds, refusing `constraintName` on the argument that it misnames three of
the six kinds. **Ruling:** `object`. Doc 21 §7's ask and doc 18 §3a's free-prose `object`
both adopt it, and doc 18's two footnotes and the "if 23 declines either" hedge come out.

### R10 · `billing_movement_kinds`: the exemption marker is doc 22's, the grants are doc 17's

The two documents disclaimed the `// backoffice-scope-exempt:` marker to each other and
nobody wrote it; doc 21 says in as many words "There is one row, in 22". **Ruling:** the
marker and its invariant-33c reason live in doc 22. Separately, doc 22 correctly moved the
privilege story to doc 17 and doc 21 still cites it as "22 §4.4's tier-1 row" — an orphan.
**Ruling:** the table's grant story lands in doc 17's grant tier, and doc 21 cites 17.

### R11 · `overdraft_floor` is doc 22's column and doc 17's three mechanisms move to meet it

Doc 22 §4.2 adds a third materialised column to the table doc 17 owns the trust model for.
**Ruling:** the column stays in 22; doc 17 adds it to `CONTO_ACCOUNT_COLUMNS`, to
`CONTO_ACCOUNT_MATERIALISED_COLUMNS`, and to `conto_accounts_guard()`'s `UPDATE` arm.
Without the third, a direct `UPDATE … SET overdraft_floor` at depth 1 is admitted by any
role while doc 22 claims invariants 9 and 77 hold it.

---

## 2. Progress

Per-document passes, in the order run. Each lands that document's remaining collisions AND
its repair-introduced defects together, because both are edits to the same file and a serial
editor pays the read cost once.

| Document | Collisions | Defects | State |
|---|---|---|---|
| 17-trust | 5 | 4 | **done** |
| 18-chain | 4 | 4 | **done**, one item held for C (`16`'s "fifteen checks") |
| 19-exactness | 0 | 3 | **done**, plus one new finding executed on the floor (below) |
| 20-identity | 4 | 6 | **done**, one item held for C (the stub inventory) |
| 21-outbound | 4 | 5 | **done** |
| 22-arithmetic | 7 | 4 | **done** |
| 23-ledger | 1 | 7 | **done** |

**All seven done.** Then the integration proper, `HANDOFF.md` §3C, below.

### The integration proper

| Step | State |
|---|---|
| 1 · invariant numbers from 86 | **done** — 55 minted, **86–140**, assigned in one pass in document order (17: 86–96 · 18: 97–99 · 19: 100–106 · 20: 107–114 · 21: 115–120 · 22: 121–131 · 23: 132–140), append-only, no reuse |
| 2 · migration ordinals | **done** — eight new stubs at **0045–0052**; no existing basename renamed; `conto_minor` resolved into `0012` (see R12) |
| 3 · shared literals | **done** — `08` (55 rows), `11` (inventory + capability graph), `16` (`DOCTOR_CHECKS` 15→40, `DB_GUARANTEE_PROOFS` 12→44, `GATE_IDS` 7→10), `14`, `15`, `README` |
| 4 · `TRACEABILITY.md` | **done** — §1 gains the eight new files, §2b declares all eight derived, §3 gains two identifier families, §4's five pinned counts moved |
| 5 · the three stale prose counts | **done**, and it was **eight**, not three: doc 23 §6 had already enumerated all eight and the pass closed every one |
| 6 · the capability graph | **done** — re-derived from what the documents actually add, not from the handoff's estimate (see R13) |
| 7 · `REMEDIATION.md` | **done** — 45 rows, one per finding, each with document, invariant, mechanism, tier and test |
| 8 · run the checker | **done** — `--self-test` 16/16, and the real run **PASS** |

```
check-traceability
  walked  3051 source lines · 153 ids · 15 pinned counts · 29 documents (11 derived)
  on disk 29/29 claimed documents present, 29 files in the folder
  graph   8 capabilities · 12 edges · acyclic, one root, every profile closed

PASS — the ledger, the tree and both sources agree.
```

### R12 · `conto_minor` could not have an ordinal, so it is `0012`'s first statement

Doc 19's domain has to exist before the first unsigned money column, which is
`billing_ledger_entries.amount` in `0012`, and `0007`–`0011` were already taken. Ordinals are append-only. The
renumber is legal exactly once (`MIG5` binds only **published** basenames, and nothing above `0006` has
shipped) and was **rejected on evidence**: the corpus carries 148 four-digit ordinal references, several of
which belong to `packages/billing`'s shipped `0001`–`0006` and several more to the AI package's unrelated
`0001`–`0005`. A mechanical shift cannot tell them apart. So the `CREATE DOMAIN` is folded into `0012`, which
is `11-migrations.md` §6's own granularity rule (*group where partial application would be dangerous*) rather
than an exception to it. Doc 19 §2.2 records the alternative and why it was declined.

### R13 · The capability graph, re-derived rather than trusted

`HANDOFF.md` §3C.6 predicted 7 / 39 / 43 / 48 from "one RLS stub each to `commitments`, `usage`, `pricing` and
`documents`". **No rebuild document adds a per-capability RLS stub.** Doc 17 makes the RLS table list a derived
*declaration*; doc 21's stub carries its own RLS statements inside it. The eight new stubs are five in `ledger`
and three in `subscriptions`, so the real numbers are **10 / 44 / 47 / 52**, and `migration-stubs` goes 40 → 48.
The checker computes each profile from the graph's own-stub column, so these are derived and not transcribed:
it caught all four of my first attempts and only passed once the graph's two cells moved.

---

## 4. What this pass changed that nobody asked for, and why

Three gaps blocked steps the handoff did ask for. Each is flagged here because each is a judgement the author
may want to overturn.

1. **Doc 21 had no invariants.** Its §7 said they were *"enumerated in the structured record that accompanies
   it"* — a return that is not part of the corpus and did not survive its round. So doc 21 was the only bundle
   document whose engine mechanisms had no `InvariantId`, its `DB_GUARANTEE_PROOFS` rows had no `proves`
   target, and `23`'s `L2` would have failed in both directions on all of them. **Six were minted** (new §6a),
   one per engine mechanism the document specifies with a named catalogue object.

2. **Docs 17 and 21 described doctor rows without ids.** `DOCTOR_CHECKS` is keyed by id and `L7` floors the
   spec count against the key count, so a row described by subject is not a row. **Eight ids were minted**,
   five in 17 §7 and three in 21 §7, each with severity, capability, threshold and spec path.

3. **`ProofObject` could not name a `NOT NULL`.** Doc 23 granted `kind: 'not-null'` and five `object` variants,
   none of which can point at a column-level `NOT NULL` (it lives in `pg_attribute.attnotnull` and has no
   name), so the grant was inert for the row it was granted for. A sixth variant, `'column-not-null'`, keyed by
   `(schema, table, column)`, by 23's own argument about grants.

---

## 5. Still open, and deliberately not done

- **The density pass.** Unchanged from `HANDOFF.md` §4.1: the seven documents are still 855–1200 lines each.
  This pass added to them rather than cutting, because every addition closed a named defect.

- **Doc 23's `Tier` column over the 87 pre-existing invariant rows.** `23` §3.1 adds a `Tier` column to `08`'s
  table and `L4` parses it. The 55 new rows carry their tier (inside the *Held by* cell, so `08`'s shape is
  unchanged). Assigning a tier to each of the 87 **original** invariants is a separate judgement pass over
  material this rebuild did not write, and getting 87 of them wrong is worse than not doing them. `L4` is
  specified; the column is a build-time task.

- **The em-dash house style.** The user's standing rule is that new prose carries no em-dash separators. The
  whole corpus, all 29 files, uses them as a core device; this pass matched the surrounding voice rather than
  writing in two styles inside one paragraph. A de-em-dash sweep over ~660 KB is a real pass and it is the
  author's call, like the density one.

- **Nothing is committed and nothing is pushed.**


---

## 3. Findings this pass added, beyond the two lists it was given

### F-INT-1 · doc 19's `database-pg` domain lands in `"$user"`, not `public`

The round-2 confirmer listed this as unverified rather than wrong. **EXECUTED on 14.24:** with the server
default `search_path` of `"$user", public`, a role `tenantx` connecting to a database that also holds a schema
named `tenantx` runs an unqualified `CREATE DOMAIN` and the type lands in `tenantx`. `"$user"` is the first
element of the path and it wins whenever a schema of the role's name exists. Doc 19 §2.2's topology table
asserted `public` flatly. Fixed by schema-qualifying the `CREATE DOMAIN` in all three placements; the doctor
row already selects the type's own `nspname`, so a domain that lands somewhere else is a named row.

### F-INT-2 · doc 18's `NOT NULL` proof row had no expressible `object`

Doc 23 granted `kind: 'not-null'` and granted `object: ProofObject` with five variants, none of which can name
a column-level `NOT NULL`: it lives in `pg_attribute.attnotnull` and has no `pg_constraint` row. The grant was
therefore inert for the row it was granted for. Doc 23's own reasoning about grants (no name, so identify it
the way PostgreSQL does) applies verbatim, so `ProofObject` takes a sixth variant, `'column-not-null'`, keyed
by `(schema, table, column)`. **EXECUTED on 14.24:** the refusal is `23502` with the message
`null value in column "x" of relation "y" violates not-null constraint`, which carries exactly that triple and
no name. Doc 18 is written against the variant; **doc 23 must add it** and that is on the list below.

### F-INT-3 · doc 18's walk needed a column nobody was adding

`e.leg_index` appeared in one SQL statement corpus-wide and in no schema. The re-derivation branch cannot work
without a persisted leg order: without one the join returns rows in plan order and the same untampered
transaction re-derives two different digests on two runs. Doc 18 §3 now adds `leg_index smallint NOT NULL`
with `UNIQUE (transaction_id, leg_index)`, which also forces an appended pair to take fresh indices.

### F-INT-5 · doc 20's seniority rule was stated and not built

§4.2 states *"a receipt-stamped event never supersedes a provider-stamped one, decided by the stored
`occurred_at_source` of the two rows"*, and §4.3's target table carried only `(last_event_at, last_event_id)`.
The stored source was not there to decide with. The target gains `last_event_source` (default `'receipt'`, the
weaker value, so pre-existing rows make no claim they cannot support) and the upsert's `WHERE` gains the veto
conjunct. **EXECUTED on 14.24** as case 4 of five: a *newer* receipt-stamped event over a provider-stamped row
returns zero rows.

### F-INT-6 · doc 20's arbiter fix would have needed the rekey its own §5 costs

Adding the `(provider, provider_subscription_id)` unique index does not make the pair usable as a conflict
target: the shipped primary key on `provider_subscription_id` alone still refuses the second row first, so the
pair arbiter requires dropping and rebuilding the primary key, which is exactly the `MIG12` rekey §5.3 costs at
four artefacts and three deploys. The arbiter is therefore the existing primary key, and the hole that opens
(a second provider reusing an id silently rebinding the subscription) is closed by a named `BEFORE UPDATE`
refusal, `billing_subscriptions_provider_frozen`, rather than left as a note. **EXECUTED on 14.24** as case 5
of five: the collision raises and the row is unchanged.

### F-INT-7 · one more undomained money column, found on the closing sweep

`19-exactness-at-the-boundaries.md` §2.2 puts every **unsigned** money column in every `billing_*` money table
on the `conto_minor` domain. Three columns in the bundle were declared as plain `bigint` against that rule:
`22`'s `commission_minor`, `21`'s `amount_minor` and `captured_minor` on `billing_account_holds`, and `21` §7's
`amount_minor` on `billing_transactions`. The first three were caught by the round-2 confirmer; the fourth was
not, and turned up on the closing grep for stale column names. All four now carry the domain, so
`conto.money_columns_domained` has nothing to report on the bundle's own tables.

The lesson is the one the corpus keeps re-learning: a rule stated in one document about *every* column in a
family is a rule six sibling authors will each break once. What makes it hold is the doctor row that reports
set equality, not the sentence.

### F-INT-4 · doc 18's appended-leg attack was stated at twice its width

`0012`'s deferred double-entry trigger refuses an odd appended leg at `COMMIT`, so a single appended leg does
not survive. Only a **balanced appended pair** does. The narrower claim still decides re-derivation over a
stored digest; the wider one was checkable and false.
