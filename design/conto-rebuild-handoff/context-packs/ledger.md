# Context pack — hash chain, audit/integrity machinery, test tiers

Repo: `C:/multitenancy-package`, branch `LASAGNA-140726/recover-crypto`, HEAD `e861abd`.
Every claim below was read from the file at the cited line. Anything I could not find is stated
as absent, with the exact search terms used.

**Scope note.** `design/conto-universal-monetization/` and `design/data-protection-satellites/`
are untracked design documents already in the tree. They are *proposals*, not mechanisms. Nothing
in this pack is sourced from them; where they are mentioned it is flagged explicitly.

---

## 0. The five things to read first

| # | Fact | Where |
|---|---|---|
| 1 | Core's WORM ledger canonical serialization is **NOT versioned**. No `fields_version` column, no field-set table. Changing `canonicalWormFields` invalidates **every historical row**. | `packages/core/src/services/worm_ledger_writer.ts:151-162` |
| 2 | The AI satellite **already solved that**, with a version marker persisted per row and a `Record<version, fn>` field-set table. That is the proven pattern to copy. | `packages/ai/src/services/ai_audit_writer.ts:248-309` |
| 3 | There are **three triggers plus one guard function** per append-only table, not four triggers. The repo's own guard counts four *checks* (function + UPDATE + DELETE + statement-level TRUNCATE). | `packages/core/stubs/migrations/create_worm_ledger_table.stub:49-79`; `scripts/check-ai-invariant-5.mjs:113-124` |
| 4 | **No outbox exists anywhere.** No transactional-outbox, no intent/effect queue at the repo level. The closest things are three *different* mechanisms (§7). | searched `outbox`, `transactional outbox`, `pending_effect`, `effect_ledger`, `dual write`, `dual-write` across `packages/**/*.ts` — zero hits |
| 5 | **`packages/satellite-test-kit/src/property/` does not exist**, and there is no property-testing library. | `ls` on that path: `No such file or directory`; searched `fast-check`, `fastCheck`, `jsverify`, `fc.assert` repo-wide — only two AI fuzz specs that hand-roll randomness, plus design docs |

---

## 1. `packages/core/src/services/worm_ledger_writer.ts` — full report

343 lines, read in full. It is the **generalized** hash chain: the docblock at `:6-8` says it was
"generalized from the AI audit writer's proven pattern so the platform has ONE hash-chain
implementation, not a fork per satellite." That claim is currently false in one respect: it is a
*second* implementation, not a replacement — `ai_audit_writer.ts` still carries its own copy, and
the two have since diverged (§3).

### 1.1 Column set (the single source of truth for INSERT binding order)

`worm_ledger_writer.ts:35-47`:

```ts
export const WORM_LEDGER_COLUMNS = [
  'id',
  'tenant_id',
  'seq',
  'checksum',
  'prev_checksum',
  'action',
  'subject_hash',
  'category',
  'reason',
  'metadata',
  'occurred_at',
] as const
```

`created_at` is deliberately omitted (`:32-34`): "it defaults to `now()` at the database and is not
part of the chain."

Input row shape, `:60-74`:

```ts
export interface WormLedgerRow {
  readonly tenantId: string
  /** The event kind, namespaced, e.g. 'crypto:shred:pending' | 'governance:consent:grant'. */
  readonly action: string
  /** A one-way hash of the data subject (non-PII), or null for a tenant-level event. */
  readonly subjectHash: string | null
  /** The governance category this event concerns, or null. */
  readonly category: string | null
  /** The legal basis / reason, for the audit trail, or null. */
  readonly reason: string | null
  /** Non-PII structured extras (counts, references). Canonicalized (sorted keys) in the checksum. */
  readonly metadata: Record<string, unknown>
  /** ISO event time, normalized into the checksum so it round-trips through timestamptz. */
  readonly occurredAt: string
}
```

Persisted entry adds the computed chain fields, `:77-82`:

```ts
export interface WormLedgerEntry extends WormLedgerRow {
  readonly id: string
  readonly seq: number
  readonly checksum: string
  readonly prevChecksum: string | null
}
```

**There is no amount, no currency, no account, no direction, no correlation id.** A money ledger
needs all of those. `metadata: Record<string, unknown>` is the only extension point, and it is
free-form jsonb — meaning a monetary amount put there is (a) not type-checked, (b) canonicalized
by `stableStringify` (so a JS `number` goes through `JSON.stringify`, with all that implies for
precision), and (c) invisible to any column-level constraint.

### 1.2 The canonical serialization, verbatim

`worm_ledger_writer.ts:137-143` (the stable JSON helper):

```ts
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}'
}
```

`worm_ledger_writer.ts:151-162` (the canonical field array):

```ts
export function canonicalWormFields(row: WormLedgerRow, seq: number): string {
  return JSON.stringify([
    row.tenantId,
    Number(seq),
    row.action,
    row.subjectHash ?? null,
    row.category ?? null,
    row.reason ?? null,
    stableStringify(row.metadata ?? {}),
    new Date(row.occurredAt).toISOString(),
  ])
}
```

Eight positional elements. Note element 7: `metadata` is stringified **into a string element**,
so the outer `JSON.stringify` double-encodes it. That is intentional and must be preserved
byte-for-byte by anything that reimplements this.

### 1.3 Checksum construction

`worm_ledger_writer.ts:165-169`:

```ts
export function wormChecksum(row: WormLedgerRow, seq: number, prevChecksum: string | null): string {
  return createHash('sha256')
    .update(canonicalWormFields(row, seq) + '\n' + (prevChecksum ?? ''), 'utf8')
    .digest('hex')
}
```

sha256 over `canonical + "\n" + prev`, hex. `prevChecksum === null` (genesis) contributes the
empty string, so the genesis row hashes `canonical + "\n"`. Column type is `char(64)`
(stub `:20-21`).

### 1.4 Is the canonical serialization VERSIONED? **No.**

Searched `worm_ledger_writer.ts` for `fields_version`, `version`, `v2`, `CANONICAL_FIELD_SETS`:
**zero hits.** Confirmed independently from three angles:

- `WORM_LEDGER_COLUMNS` (`:35-47`) has no `fields_version` entry.
- The migration stub (`packages/core/stubs/migrations/create_worm_ledger_table.stub:10-42`)
  creates no such column.
- `entryColumns()` (`:327-343`) binds eleven columns and no version.

`canonicalWormFields` is a single free function with no version parameter and no dispatch table.

**What happens to historical rows if `canonicalWormFields` changes.** Every stored row breaks,
silently and permanently, and the break is undetectable-as-a-cause:

1. `verify()` recomputes via `wormChecksum(rowFromDb(dbRow), seq, storedPrev)` (`:270`). A changed
   field array produces a different digest for a row that was never touched.
2. The break is reported as `reason: 'checksum'` (`:272`) — **the same code as deliberate
   tampering**. An operator reading `{ ok:false, reason:'checksum', seq:1 }` cannot tell a schema
   change from an attack.
3. It fails at `seq` 1, i.e. the walk reports the *oldest* row, so the report points as far away
   from the recent change as it is possible to point.
4. The table is append-only at the DB level (§2), so there is **no backfill escape hatch**: you
   cannot rewrite the historic checksums. The triggers fire "regardless of role" (stub `:44-48`).

The only currently-safe change to the chain is one that does not alter the eight serialized
positions — e.g. a new *value* in an existing column. The AI writer says this explicitly for its
own table at `ai_audit_writer.ts:100-105` and `:120-131`, and it is the same argument here.

Adding a version is therefore a **prerequisite, not a refinement**, for any conto design that
expects to add a field later. §3.2 has the exact shape to copy.

### 1.5 Advisory-lock strategy

`worm_ledger_writer.ts:27`:

```ts
const WORM_LEDGER_LOCK_PREFIX = 'worm_ledger:'
```

`worm_ledger_writer.ts:286-290`:

```ts
return await client.transaction(async (trx) => {
  // Serialize only this tenant's tail-read + insert; released at commit.
  await trx.rawQuery('SELECT pg_advisory_xact_lock(hashtext(?))', [
    `${WORM_LEDGER_LOCK_PREFIX}${row.tenantId}`,
  ])
```

Transaction-scoped (`_xact_`), so it releases at commit/rollback with no explicit unlock and no
leak on a thrown handler. Key space is `hashtext('worm_ledger:' + tenantId)`.

**Trap.** `hashtext()` returns `int4`. Two tenants whose prefixed ids collide in 32 bits share one
lock. That is *safe* (over-serialization, never under-serialization) but it is a throughput
property a money ledger's capacity model must account for, and it is invisible in the code. The
AI writer's constant docblock (`packages/ai/src/constants.ts:814`) claims tenants "never contend",
which is true of the *intent* and not of `int4`. `hashtext` is also an internal Postgres function
with no compatibility guarantee across major versions; nothing in the repo pins it.

**Second trap.** The AI chain uses prefix `'ai_audit:'` (`packages/ai/src/constants.ts:816`) and
the WORM chain `'worm_ledger:'`. These are *different lock namespaces on the same 32-bit space*.
A third chain (conto) must pick a third prefix; nothing enforces uniqueness, and a duplicated
prefix would silently cross-serialize two ledgers.

### 1.6 The UNIQUE constraint it relies on

`packages/core/stubs/migrations/create_worm_ledger_table.stub:40`:

```ts
table.unique(['tenant_id', 'seq'], 'worm_ledger_tenant_seq_uq')
```

Comment at `:37-39`: "the unique index serves the lookup AND guarantees no two rows share a
(tenant_id, seq)."

This is the only thing standing between the advisory lock and a forked chain. It is what the
retry (§1.9) catches via SQLSTATE `23505`.

### 1.7 The `verify()` walk and its break reasons

Break shape, `:85-95`:

```ts
export interface WormVerifyBreak {
  readonly tenantId: string
  readonly seq: number
  readonly reason: 'gap' | 'prev_link' | 'checksum'
}

export interface WormVerifyResult {
  readonly ok: boolean
  readonly checked: number
  readonly break?: WormVerifyBreak
}
```

The read, `:239-249`:

```ts
async verify(tenantId?: string): Promise<WormVerifyResult> {
  const db = await this.deps.getDb()
  const client = db.connection(this.deps.connectionName)
  const where = tenantId ? 'WHERE tenant_id = ?' : ''
  const bindings = tenantId ? [tenantId] : []
  const res = await client.rawQuery(
    `SELECT ${WORM_LEDGER_COLUMNS.join(', ')} FROM ${this.#table} ${where} ORDER BY tenant_id ASC, seq ASC`,
    bindings
  )
```

The fold, `:251-278`. Per row: reset `prevSeq=0 / prevChecksum=null` at each `tenant_id` boundary;
then three checks in order, **first break wins and returns immediately**:

- `if (seq !== prevSeq + 1)` → `'gap'` (`:263-265`) — a deleted or missing row.
- `if (storedPrev !== prevChecksum)` → `'prev_link'` (`:266-269`) — a rewritten link.
- `if (recomputed !== String(dbRow.checksum))` → `'checksum'` (`:270-273`) — row content rewritten,
  **or the canonical function changed** (§1.4).

`checked` counts rows that passed, so on a break it is the count *before* the bad row.

Three properties a designer must plan around:

1. **No checkpoint seeding, no `seq >` lower bound.** `verify()` reads the **entire table**, every
   time, ordered by `(tenant_id, seq)`. The AI sibling has both (§3.4). For a money ledger this is
   the difference between an O(tail) nightly job and an O(all history) one.
2. **No CLI.** Grepped every `commands.json` in the repo: core has 37 commands
   (`packages/core/src/commands/commands.json`) and none is a WORM verify; crypto has exactly
   `tenant:crypto:rekek` and `tenant:crypto:shred`. Compare AI, which ships
   `tenant:ai:audit:verify`, `:export`, `:archive`, `:replicate`
   (`packages/ai/src/commands/commands.json:4,96,145,194`). **`WormLedgerWriter.verify()` is
   currently reachable only from code and tests.**
3. **No streaming.** Every row is materialized into a JS array (`rowsOf(res)`, `:171-175`) before
   the fold begins.

### 1.8 The scope check (the "ContextSeal" re-assertion)

Dependency, `:127-133`:

```ts
/**
 * The active tenancy scope id (the satellite ContextSeal). Raw queries bypass
 * the kernel ContextSeal, so the writer re-asserts the row tenant equals the
 * active scope. Absent, or returning undefined (a background job), trusts the
 * caller-supplied tenant.
 */
activeScopeTenantId?: () => string | undefined
```

Enforcement, `:216-221`:

```ts
const active = this.deps.activeScopeTenantId?.()
if (active !== undefined && active !== row.tenantId) {
  throw new WormLedgerScopeError(
    'Refusing a WORM ledger append: the row tenant does not match the active tenancy scope.'
  )
}
```

**Trap — the dependency is optional (`?`) and `undefined` means "trust the caller".** Two distinct
ways to end up with no cross-tenant check at all: omit `activeScopeTenantId` from the deps, or
supply one that returns `undefined`. Both are silent. There is no guard, lint rule or spec that
requires a caller to pass it. Compare the AI writer, where `activeScopeTenantId: () => string |
undefined` is **required** (`ai_audit_writer.ts:62`, no `?`) — so an AI caller must at least make
a decision. Core's is the weaker of the two, and it is the one conto would inherit.

The scope error is re-thrown unwrapped so it is distinguishable from a write failure (`:228`):

```ts
if (error instanceof WormLedgerScopeError) throw error
throw new WormLedgerWriteError('The WORM ledger row could not be written.', { cause: error })
```

Error classes, `:98-113`:

```ts
export class WormLedgerWriteError extends Error {
  readonly code = 'E_WORM_LEDGER_WRITE_FAILED'
  // name = 'WormLedgerWriteError'
}
export class WormLedgerScopeError extends Error {
  readonly code = 'E_WORM_LEDGER_SCOPE_MISMATCH'
  // name = 'WormLedgerScopeError'
}
```

### 1.9 The retry

`:28`: `const MAX_APPEND_ATTEMPTS = 3`.
`:177-179`:

```ts
function isUniqueViolation(error: unknown): boolean {
  return (error as { code?: string } | null)?.code === '23505'
}
```

`:284-321` — the loop wraps the whole transaction, so a retry re-takes the advisory lock,
re-reads the tail and re-links:

```ts
for (let attempt = 1; attempt <= MAX_APPEND_ATTEMPTS; attempt++) {
  try {
    return await client.transaction(async (trx) => { /* lock, tail-read, checksum, INSERT */ })
  } catch (error) {
    lastError = error
    // A seq collision means the advisory lock was bypassed (a replica, a missed
    // lock): re-read the tail and re-link rather than fail. The lock makes this
    // effectively unreachable; the retry keeps the chain gap-free.
    if (isUniqueViolation(error) && attempt < MAX_APPEND_ATTEMPTS) continue
    throw error
  }
}
throw lastError
```

**Trap.** `23505` is matched on the error *code only*, not on the constraint name. Any unique
violation from inside the transaction retries — including one from a constraint a future conto
schema adds (say `UNIQUE(tenant_id, idempotency_key)`). A duplicate-payment INSERT would be
retried three times and then thrown, when the correct behavior for an idempotency collision is to
return the existing row on the first conflict. Whatever conto builds must discriminate by
`constraint` name, not by code.

**Second trap.** Only `23505` retries. `40001` (serialization failure) and `40P01` (deadlock) fall
straight through to `WormLedgerWriteError`. Fail-closed, so it is safe, but it is a
503-under-contention posture, not a retry-under-contention one.

### 1.10 The INSERT itself, and the one place it differs from AI

`:302-310`:

```ts
const values = entryColumns(entry)
const placeholders = WORM_LEDGER_COLUMNS.map((c) =>
  c === 'metadata' ? '?::jsonb' : '?'
).join(', ')
await trx.rawQuery(
  `INSERT INTO ${this.#table} (${WORM_LEDGER_COLUMNS.join(', ')}) VALUES (${placeholders})`,
  WORM_LEDGER_COLUMNS.map((col) => values[col])
)
```

`metadata` is bound as `?::jsonb` after `JSON.stringify` (`:340`). AI's writer has no jsonb column
and uses a flat `AI_AUDIT_COLUMNS.map(() => '?')` (`ai_audit_writer.ts:574`).

### 1.11 Table naming and SQL safety

`:26`: `export const WORM_LEDGER_TABLE = 'worm_ledger'` — a **module constant**, not config. Only
the *schema* is configurable.

`:207`: `this.#table = qualifyBackofficeTable(deps.schemaName, WORM_LEDGER_TABLE)`.

`packages/core/src/utils/backoffice_table.ts:22-26`:

```ts
export function qualifyBackofficeTable(schema: string, table: string): string {
  assertSafeIdentifier(schema, 'backoffice schema name')
  assertSafeIdentifier(table, 'backoffice table name')
  return `"${schema}"."${table}"`
}
```

`assertSafeIdentifier` (`packages/core/src/isthmus/guarded_identifier.ts:53-60`) enforces
`/^[a-zA-Z0-9_-]{1,63}$/` in NFKC form and emits `guard.tenant_identifier` before throwing.

`scripts/check-no-hardcoded-backoffice.mjs` (in `npm run check`, `scripts/check.mjs:27`) fails the
build on a raw `backoffice.<table>` literal or a `.connection('backoffice')` outside two
allowlisted paths. **But `/stubs/`, `/tests/` and `examples/` are exempt wholesale**
(`check-no-hardcoded-backoffice.mjs:46-48`). See §2.3 for why that matters.

### 1.12 Wiring: it is NOT a core container singleton

The docblock at `:19-21` says "Stateful only through the injected db, so it is a container
singleton (never `new`-ed per request)." Grepped `packages/core/src/providers/multitenancy_provider.ts`
for `WormLedgerWriter` / `worm`: **no matches.** Core does not register it.

The one first-party consumer constructs it inline inside crypto's `CryptoService` singleton factory,
`packages/crypto/providers/crypto_provider.ts:89-96`:

```ts
const ledger = new WormShredLedger(
  new WormLedgerWriter({
    getDb: async () => (await makeDb()) as unknown as WormDb,
    connectionName: getConfig().backofficeConnectionName,
    schemaName: getConfig().backofficeSchemaName,
    activeScopeTenantId,
  })
)
```

Note this call site **does** pass `activeScopeTenantId` (from `tenancy.currentId()`, `:73`).

It is exported from the **`/internal`** subpath, not the public `/services` surface —
`packages/core/src/internal.ts:86-92`:

```ts
// The append-only hash-chain writer. Off the public surface in the freeze: it has
// no third-party need and is not a general-purpose logging API. The `crypto`
// satellite's shred audit is the one first-party consumer, composing it here for
// its fail-closed two-phase ledger. Imports only `node:` builtins, so it stays
// app.booted-safe.
export { default as WormLedgerWriter } from './services/worm_ledger_writer.js'
export type { WormDb } from './services/worm_ledger_writer.js'
```

Conto would import it the same way. Promoting it to `/services` triggers the api-extractor golden
and the `exports`/`typesVersions` pair (CLAUDE.md, "Subpath exports").

### 1.13 It is on the no-silent-guard allowlist

`packages/core/src/isthmus/no_silent_guard_allowlist.ts:18-21`:

> `src/services/worm_ledger_writer.ts` — "shared low-level WORM append primitive: its fail-closed
> throws (write failure, tenant-scope mismatch) are surfaced by the CALLER, which owns the domain
> guard — crypto shred maps a write failure to `guard.crypto_shred_unaudited` and aborts, and every
> future caller (governance, AI) emits its own guard. The writer has no listener or ops channel of
> its own; observability lives at the call site."

**Consequence for conto: a failed money-ledger append emits no Isthmus guard event by itself.**
Conto owns that emit. This is a deliberate contract, not an oversight, and the allowlist entry
names conto's future obligation ("every future caller ... emits its own guard").

---

## 2. The `worm_ledger` migration — exact DDL

Single source: `packages/core/stubs/migrations/create_worm_ledger_table.stub` (a `.stub` copied
into the host app by `node ace configure`). Materialized copies exist at
`examples/api/database/migrations/backoffice/0021_create_worm_ledger_table.ts` and
`apps/rental/database/migrations/backoffice/0020_create_worm_ledger_table.ts`; the crypto test
harness mirrors it as raw SQL in `packages/crypto/tests/helpers/real_crypto_pg.ts:130-134`.

### 2.1 Table, `:10-42`

```ts
this.schema.withSchema('backoffice').createTable(this.tableName, (table) => {
  table.uuid('id').primary().defaultTo(this.db.rawQuery('gen_random_uuid()').knexQuery)
  table.uuid('tenant_id').notNullable()

  table.bigInteger('seq').notNullable()
  table.specificType('checksum', 'char(64)').notNullable()
  table.specificType('prev_checksum', 'char(64)').nullable()

  table.string('action').notNullable()
  table.specificType('subject_hash', 'char(64)').nullable()
  table.string('category').nullable()
  table.string('reason').nullable()
  table.jsonb('metadata').notNullable().defaultTo('{}')

  table.timestamp('occurred_at', { useTz: true }).notNullable()
  table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())

  table.unique(['tenant_id', 'seq'], 'worm_ledger_tenant_seq_uq')
  table.index(['tenant_id', 'created_at'], 'worm_ledger_tenant_created_idx')
})
```

`table.string(...)` is knex's `varchar(255)` — so `action`, `category` and `reason` are each
capped at 255 with no explicit check. `seq` is `bigint`, which arrives from `pg` as a **string**;
the writer coerces with `Number(tail?.seq ?? 0) + 1` (`worm_ledger_writer.ts:297`) and
`Number(dbRow.seq)` (`:257`). Above 2^53 that coercion is lossy. Not reachable soon, but a money
ledger's seq is the thing an auditor counts.

### 2.2 The append-only triggers, verbatim, `:44-79`

Preamble comment (`:44-48`) — this is the sentence that explains crypto's two-phase design:

> Append-only, enforced at the database level so a compromised tenant role or a buggy controller
> cannot rewrite or erase evidence. The triggers fire on every UPDATE/DELETE regardless of role
> (unlike REVOKE, which the table owner bypasses). **This is why the two-phase shred marks
> COMMITTED by APPENDING a second row, never by UPDATE-ing the PENDING one.**

```sql
-- 1. the guard function
CREATE OR REPLACE FUNCTION backoffice.worm_ledger_no_mutate()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'worm_ledger is append-only; UPDATE/DELETE is forbidden'
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

-- 2. row-level UPDATE
DROP TRIGGER IF EXISTS worm_ledger_no_update ON backoffice.worm_ledger;
CREATE TRIGGER worm_ledger_no_update
BEFORE UPDATE ON backoffice.worm_ledger
FOR EACH ROW EXECUTE FUNCTION backoffice.worm_ledger_no_mutate();

-- 3. row-level DELETE
DROP TRIGGER IF EXISTS worm_ledger_no_delete ON backoffice.worm_ledger;
CREATE TRIGGER worm_ledger_no_delete
BEFORE DELETE ON backoffice.worm_ledger
FOR EACH ROW EXECUTE FUNCTION backoffice.worm_ledger_no_mutate();

-- 4. STATEMENT-level TRUNCATE
--    "TRUNCATE bypasses per-row triggers, so it needs its own statement-level
--     guard. Without this a single TRUNCATE would erase the whole ledger."
DROP TRIGGER IF EXISTS worm_ledger_no_truncate ON backoffice.worm_ledger;
CREATE TRIGGER worm_ledger_no_truncate
BEFORE TRUNCATE ON backoffice.worm_ledger
FOR EACH STATEMENT EXECUTE FUNCTION backoffice.worm_ledger_no_mutate();
```

All four statements run inside `this.defer(async (db) => {...})` (`:49`), i.e. after the schema
builder flushes. `down()` (`:82-90`) drops the three triggers and the function, then the table.

**Correction to the brief.** There are **three triggers and one function**, not four triggers.
The repo counts four *required checks* — `scripts/check-ai-invariant-5.mjs:113-124` lists
`REQUIRED_TRIGGERS` as `[the no_mutate function, BEFORE UPDATE, BEFORE DELETE, statement-level
BEFORE TRUNCATE]` — and `contracts_testkit_ddl_matches_stubs.spec.ts:142-155` calls it "the trigger
function + the three triggers". Any conto design doc saying "four triggers" will not match what
reviewers read in the DDL.

### 2.3 Trap: the stub hardcodes `backoffice`, the writer does not

The writer's whole `schemaName` dependency exists so a renamed backoffice schema is honored
(`worm_ledger_writer.ts:120-125`), and `check-no-hardcoded-backoffice.mjs` enforces that on
`src/`. But the **migration stub** writes `withSchema('backoffice')` and
`ON backoffice.worm_ledger` as literals, and `/stubs/` is exempt from that guard
(`check-no-hardcoded-backoffice.mjs:46-48`). On a host with `backofficeSchemaName: 'audit'` the
shipped migration creates `backoffice.worm_ledger` while the fail-closed writer queries
`"audit"."worm_ledger"` — every append 503s until the host hand-edits the copied migration.
Nothing detects this. Conto inherits the same shape if it copies the stub pattern.

### 2.4 Trap: `qualifyBackofficeTable` accepts `-` in an identifier

`assertSafeIdentifier` allows `[a-zA-Z0-9_-]`. `qualifyBackofficeTable` double-quotes, so a
hyphenated schema is technically valid SQL — but `withSchema('my-schema')` in a migration and a
`"my-schema"."worm_ledger"` in raw SQL only agree because of the quoting. Worth pinning in
conto's own config validation rather than relying on it.

---

## 3. `packages/ai/src/services/ai_audit_writer.ts` — the sibling chain, and the versioning cutover

708 lines. **This is the reference implementation. Copy its versioning, not core's.**

### 3.1 How it differs from the WORM writer

| Dimension | `worm_ledger_writer.ts` | `ai_audit_writer.ts` |
|---|---|---|
| Canonical fields | one un-versioned function, `:151-162` | `Record<version, fn>` table, `:268-306` |
| `fields_version` on the row | absent | required in the type (`:174`), persisted (`:233`), read back per row (`:419`) |
| Columns | 11 (`:35-47`) | 26 (`:213-240`) |
| Payload | free-form `jsonb metadata` | 20 typed non-PII columns, no jsonb |
| `activeScopeTenantId` | **optional** `?` (`:133`) | **required** (`:62`) |
| On scope mismatch | throws `WormLedgerScopeError` (`:218`) | emits `guard.ai_scope_mismatch` **then** throws `AIException('tenant_scope_mismatch')` (`:446-453`) |
| On write failure | throws `WormLedgerWriteError` (`:229`) | emits `guard.ai_audit_write_failed` then `AIException('audit_write_failed')`, 503 (`:463-472`) |
| Guard emits | none — allowlisted (§1.13) | both paths emit |
| External anchoring | none | `#anchorSafe` / `#anchor`, best-effort, `allSettled`, per-destination timeout (`:594-629`) |
| `verify()` incremental | no | yes — checkpoint seed + real `seq > ?` SQL bound (`:486-550`) |
| CLI | none | four ace commands |
| INSERT placeholders | `?::jsonb` for metadata (`:303-305`) | flat `?` (`:574`) |
| Advisory lock prefix | `'worm_ledger:'` (`:27`) | `'ai_audit:'` (`constants.ts:816`) |
| Retry | identical: 3 attempts, `23505` only | identical |
| Lock SQL | identical `pg_advisory_xact_lock(hashtext(?))` | identical |
| Tail read | identical `ORDER BY seq DESC LIMIT 1` | identical |
| Break reasons | identical `'gap' \| 'prev_link' \| 'checksum'` | identical |

The chain *mechanics* are byte-identical between the two. Everything conto would want that core
lacks is in the right-hand column.

### 3.2 The "canonical fields v2" cutover — **the proven pattern, verbatim**

`ai_audit_writer.ts:244-249`:

```ts
/**
 * The canonical field-set versions. Additive only: a published version is never
 * repurposed, so a row written in 2026 still verifies in 2036.
 */
export const AI_AUDIT_FIELDS_VERSIONS = [1, 2, 3] as const
export type AiAuditFieldsVersion = (typeof AI_AUDIT_FIELDS_VERSIONS)[number]
```

`ai_audit_writer.ts:251-309` — the dispatch table and the two rules that make it work:

```ts
/**
 * Table-driven from the first version bump rather than the third, deliberately. A
 * hand-written `if (version === 1)` branch grows one arm per schema change and
 * eventually one of them is subtly wrong; a `Record` keyed by the version union
 * makes a missing entry a compile error, and a v3 becomes one entry plus one
 * constant rather than a new branch in three call sites.
 *
 * v2 leads with the version marker itself, so flipping a persisted row's
 * `fields_version` breaks its checksum instead of silently re-interpreting it
 * under a field set it was never written with.
 */
export const CANONICAL_FIELD_SETS: Record<
  AiAuditFieldsVersion,
  (row: AiAuditRow, seq: number) => readonly unknown[]
> = {
  1: (row, seq) => [
    row.tenantId, Number(seq), row.op, row.outcome, row.reason ?? null,
    row.principalHash ?? null, row.sourceHash ?? null, row.provider ?? null,
    row.model ?? null, Number(row.tokens) || 0, Number(row.fragments) || 0,
    Number(row.embeddingsCount) || 0, Number(row.dimension) || 0,
    Number(row.matchCount) || 0, Boolean(row.idempotentReplay),
    new Date(row.occurredAt).toISOString(),
  ],
  2: (row, seq) => [
    2,
    ...CANONICAL_FIELD_SETS[1](row, seq),
    row.modelVersion ?? null,
    nullableInt(row.latencyMs),
    nullableInt(row.estimatedCostMicros),
    nullableInt(row.actualCostMicros),
    row.policyDigest ?? null,
  ],
  3: (row, seq) => [3, ...CANONICAL_FIELD_SETS[2](row, seq), row.derivation ?? null],
}

/** The current version every NEW row is written under. */
export const AI_AUDIT_FIELDS_VERSION: AiAuditFieldsVersion = 3
```

The **six rules** this encodes, each one load-bearing:

1. **The version is a positional element, first.** `2: (row, seq) => [2, ...v1, ...]`. Flipping a
   stored `fields_version` therefore breaks the checksum rather than re-reading the row under a
   set nobody wrote it with. Note v1 has *no* leading marker — it predates the scheme, and that
   asymmetry is permanent.
2. **Composition, not duplication.** v2 spreads v1; v3 spreads v2. A new version is one line.
3. **Additive only** — "a published version is never repurposed."
4. **Total `Record` over the union**, so adding a version to `AI_AUDIT_FIELDS_VERSIONS` without an
   implementation is a compile error.
5. **The row carries the version at write time and it is required.** `ai_audit_writer.ts:168-174`:

   ```ts
   /**
    * Which canonical field set this row's checksum covers. Written as the CURRENT
    * AI_AUDIT_FIELDS_VERSION and read back per row on verify, so historical
    * rows keep verifying under the field set they were written with. Required on
    * purpose: a row constructed without a deliberate version is a compile error.
    */
   readonly fieldsVersion: AiAuditFieldsVersion
   ```

6. **Read-back is fail-closed to v1, never trusting the stored value.** `:380-391`:

   ```ts
   /**
    * Read a persisted `fields_version` back as a known version. A row predating the
    * column reads NULL and is v1 by definition; an unrecognized value is ALSO
    * treated as v1 rather than trusted, so a tampered version cannot make a row
    * verify under a field set nobody wrote it with (it fails the checksum instead).
    */
   function fieldsVersionFromDb(raw: unknown): AiAuditFieldsVersion {
     const n = Number(raw ?? 1)
     return (AI_AUDIT_FIELDS_VERSIONS as readonly number[]).includes(n)
       ? (n as AiAuditFieldsVersion)
       : 1
   }
   ```

Dispatch is one line each way, `:325-334`:

```ts
export function canonicalAuditFields(row: AiAuditRow, seq: number): string {
  return JSON.stringify(CANONICAL_FIELD_SETS[row.fieldsVersion](row, seq))
}

export function auditChecksum(row: AiAuditRow, seq: number, prevChecksum: string | null): string {
  return createHash('sha256')
    .update(canonicalAuditFields(row, seq) + '\n' + (prevChecksum ?? ''), 'utf8')
    .digest('hex')
}
```

And the null-vs-zero rule, `:311-322` — directly relevant to money:

```ts
/**
 * Coerce a nullable numeric column to a stable canonical value. `null` stays
 * `null` (absent is not zero: an unpriced request and a free one must not hash
 * alike), and anything non-finite collapses to `null` rather than `NaN`, which
 * `JSON.stringify` would silently render as `null` anyway on one side and not the
 * other depending on the driver.
 */
function nullableInt(value: number | null): number | null {
  if (value === null || value === undefined) return null
  const n = Number(value)
  return Number.isFinite(n) ? Math.trunc(n) : null
}
```

### 3.3 The migration half of the cutover

`packages/ai/stubs/migrations/0004_add_ai_audit_v2_columns.stub:29-50`:

```ts
this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {
  table.smallint('fields_version').notNullable().defaultTo(1)
  table.string('model_version').nullable()
  table.integer('latency_ms').nullable()
  table.bigInteger('estimated_cost_micros').nullable()
  table.bigInteger('actual_cost_micros').nullable()
  table.specificType('policy_digest', 'char(64)').nullable()
})
```

The reasoning, `:10-28`, is the design argument to reuse wholesale:

> The checksum chain serializes a **FROZEN POSITIONAL array**, so adding a field is a deliberate
> version bump and never an edit. This is that one bump, and it carries every column the bundle
> needs at once: two more would mean two cutovers per tenant and a verify path that branches three
> ways.
>
> `fields_version` is what makes historical rows keep verifying. Every row written before this
> migration reads 1 (the column default), and the writer stamps 2 on everything after, so
> `tenant:ai:audit:verify` picks the field set per row rather than guessing from a cutover date.
> **Recording it ON THE ROW instead of in a per-tenant cutover table removes the window where a
> tenant's first v2 row lands before its cutover marker does**, and lets the all-tenants sweep
> stay a single query.
>
> ADD COLUMN with a constant default is metadata-only on PG 11+, so this is O(1) per table
> regardless of history size: no rewrite, no maintenance window.

Three operational properties fall out and should be stated in conto's design:
`.notNullable().defaultTo(1)` backfills existing rows to v1 **for free** on PG 11+; the
old rows' checksums are untouched; and there is no cutover timestamp anywhere.

v3 is the same move with one column,
`packages/ai/stubs/migrations/0006_add_ai_audit_derivation_column.stub:31-33`:

```ts
this.schema.withSchema('backoffice').alterTable(this.tableName, (table) => {
  table.text('derivation').nullable()
})
```

`:9-30` restates it: rows written before "carry `fields_version` 1 or 2 and keep verifying under
the set they were written with; the writer stamps 3 on everything after."

### 3.4 The incremental verify (what core's lacks)

`ai_audit_writer.ts:349-368`:

```ts
export interface AiAuditCheckpoint {
  readonly seq: number
  readonly checksum: string
}

export interface AiAuditVerifyOptions {
  seedFor?: (tenantId: string) => AiAuditCheckpoint | undefined
}
```

`:486-533` — the two-mode design, quoted because the asymmetry is the whole trick:

```ts
// A single-tenant seeded verify gets a real seq lower bound so the DB read cost is
// proportional to the tail, not to all history. An all-tenants sweep cannot
// put a per-tenant seq bound in one query, so it reads the table ordered and seeds
// (and skips pre-checkpoint rows) per tenant boundary in the fold below.
const singleSeed = tenantId ? opts?.seedFor?.(tenantId) : undefined
const clauses: string[] = []
const bindings: unknown[] = []
if (tenantId) { clauses.push('tenant_id = ?'); bindings.push(tenantId) }
if (singleSeed) { clauses.push('seq > ?'); bindings.push(singleSeed.seq) }
```

and at each tenant boundary:

```ts
const seed = opts?.seedFor?.(tid)
prevSeq = seed ? seed.seq : 0
prevChecksum = seed ? seed.checksum : null
seedSeq = seed ? seed.seq : 0
...
if (seq <= seedSeq) continue
```

The checkpoint is persisted in a **separate, deliberately mutable** table,
`packages/ai/stubs/migrations/0003_create_ai_audit_checkpoints_table.stub:19-24`:

```ts
this.schema.withSchema('backoffice').createTable(this.tableName, (table) => {
  table.uuid('tenant_id').primary()
  table.bigInteger('last_seq').notNullable()
  table.specificType('last_checksum', 'char(64)').notNullable()
  table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(this.now())
})
```

with the rule stated at `:14-18`: "**Deliberately NOT append-only** (unlike `ai_audit_logs`): a
checkpoint is UPSERTED forward as the chain advances, so no immutability triggers guard it."

That is the reusable distinction: **evidence tables are append-only; position markers are not**,
and each says so in its own migration.

### 3.5 External anchoring (best-effort, never on the fail-closed path)

`:473-477`:

```ts
// The canonical row is committed. External anchoring is best-effort and MUST
// NOT fail the request or re-trip the fail-closed guard (the row is durable).
await this.#anchorSafe(entry)
```

`:611-629` fans out to the kernel's `AuditLogDestinationRegistry` under
`Promise.allSettled` with a per-destination `AI_AUDIT_ANCHOR_TIMEOUT_MS = 2_000`
(`packages/ai/src/constants.ts:825`), through the injected bounded `runExtension`.
Both `getDestinations` and `runExtension` are optional; absent means no anchoring
(`:614`). `toAuditLogEntry` (`:639-675`) maps to `actorType: 'ai'` — a first-class core actor
type, with the warning at `:644-647` that "a SIEM rule keyed on `'system'` must be updated to
include `'ai'`".

### 3.6 The values-vs-types lesson worth stealing

`ai_audit_writer.ts:78-93` documents a real shipped defect a conto design will hit:

> They are arrays rather than a union written inline because the union is not the only thing that
> needs them: the query surface has to decide whether a caller's `?op=` and `?outcome=` are words
> this trail uses at all, and **a runtime check cannot read a type**. Written twice, they drift,
> and they did: the REST controller carried a hand-written copy of the outcomes that was three
> long while the writer produced five, so `?outcome=intent` matched nothing in its list, was
> dropped without a word, and answered with **every row in the trail**. The caller counting
> orphaned intent rows got a number that looked like an answer.

Hence `AI_AUDIT_OPS` (`:94-106`) and `AI_AUDIT_OUTCOMES` (`:109-132`) are `as const` **arrays**,
with the union derived from them. Also note the repeated refrain at `:100-105`, `:120-124`,
`:126-131`: a new *value* in an existing column keeps the positional checksum byte-identical and
**owes no migration**. That is the cheap axis of extension in a frozen chain, and conto's event
taxonomy should be built to grow along it.

---

## 4. `ai_audit_logs` append-only triggers, verbatim

`packages/ai/stubs/migrations/0001_create_ai_audit_logs_table.stub:52-87`. Preamble (`:52-56`):

> Append-only, enforced at the database level so a compromised tenant role or a buggy controller
> cannot rewrite or erase evidence. The triggers fire on every UPDATE/DELETE regardless of role
> (unlike REVOKE, which the table owner bypasses). This replicates the kernel `tenant_audit_logs`
> trigger set in full, as I5 requires for a dedicated AI audit table.

```sql
CREATE OR REPLACE FUNCTION backoffice.ai_audit_logs_no_mutate()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'ai_audit_logs is append-only; UPDATE/DELETE is forbidden'
    USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS ai_audit_logs_no_update ON backoffice.ai_audit_logs;
CREATE TRIGGER ai_audit_logs_no_update
BEFORE UPDATE ON backoffice.ai_audit_logs
FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate();

DROP TRIGGER IF EXISTS ai_audit_logs_no_delete ON backoffice.ai_audit_logs;
CREATE TRIGGER ai_audit_logs_no_delete
BEFORE DELETE ON backoffice.ai_audit_logs
FOR EACH ROW EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate();

-- TRUNCATE bypasses per-row triggers, so it needs its own statement-level
-- guard. Without this a single TRUNCATE would erase the whole audit history.
DROP TRIGGER IF EXISTS ai_audit_logs_no_truncate ON backoffice.ai_audit_logs;
CREATE TRIGGER ai_audit_logs_no_truncate
BEFORE TRUNCATE ON backoffice.ai_audit_logs
FOR EACH STATEMENT EXECUTE FUNCTION backoffice.ai_audit_logs_no_mutate();
```

Byte-for-byte the WORM set with the table name swapped. Three identical copies of this pattern
exist in-tree (`tenant_audit_logs`, `ai_audit_logs`, `worm_ledger`) — see
`packages/core/stubs/migrations/create_tenant_audit_logs_table.stub:51,57,66`.

### 4.1 The guard that keeps it honest — `scripts/check-ai-invariant-5.mjs`

This file is the single best template for a conto integrity guard, and its 40-line preamble
(`:18-38`) documents three ways it went silently inert:

- It **named** its target stub; the file was renamed with an ordinal prefix, `existsSync` went
  false, `if (stub)` skipped the whole half, and the run **still printed a success line asserting
  the two things it had stopped checking**. "In that window seven columns reached the table
  without the reviewed edit."
- Classification by substring made a *sibling* stub whose comment merely quoted `'ai_audit_logs'`
  register as a second create stub and fail the gate on a correct tree. Fixed by reading the
  **DDL target** (`classify`, `:234-249`).
- Column parsing was `[a-z_]+`, which silently dropped names containing a digit, so
  `table.text('raw_prompt_v2')` passed. Now fail-closed: an unrecognised builder call counts as an
  unreviewed column (`:126-135`).

The three rules it landed on: **targets are discovered, not named** (`discoverAuditStubs`,
`:382-404`); **an empty target set is a violation, not a skip** (`auditDiscovery`, `:261-284`);
**parsing is fail-closed** (`NOT_A_COLUMN` deny-list rather than a column allow-list, `:136-151`).

Its `REQUIRED_TRIGGERS` (`:113-124`) is where the "four" comes from:

```js
const REQUIRED_TRIGGERS = [
  { label: 'the no_mutate function',
    re: /CREATE\s+OR\s+REPLACE\s+FUNCTION\s+backoffice\.ai_audit_logs_no_mutate/i },
  { label: 'a BEFORE UPDATE trigger', re: /BEFORE\s+UPDATE\s+ON\s+backoffice\.ai_audit_logs/i },
  { label: 'a BEFORE DELETE trigger', re: /BEFORE\s+DELETE\s+ON\s+backoffice\.ai_audit_logs/i },
  { label: 'a statement-level BEFORE TRUNCATE trigger',
    re: /BEFORE\s+TRUNCATE\s+ON\s+backoffice\.ai_audit_logs[\s\S]*?FOR\s+EACH\s+STATEMENT/i },
]
```

`ALLOWED_COLUMNS` (`:70-98`) is a 27-entry reviewed non-PII allowlist, checked **in both
directions** (`:306-319`): an unlisted column fails, and a listed-but-missing column fails too.
`columnOps` (`:187-209`) folds create+alters **in order**, treating `renameColumn` as
drop-then-add, because "a column could be renamed to a PII stem with the guard green."

Also note `auditSinkConstruction` (`:352-371`): it asserts sinks build an **annotated**
`const row: AiAuditRow = {…}` literal, and fails on `as AiAuditRow` casts or `...event` spreads —
because the excess-property check is the real barrier and both of those switch it off.

**`worm_ledger` has no equivalent guard.** Grepped `scripts/` for `worm`: only
`check-no-hardcoded-backoffice.mjs` (which mentions it in prose). There is no
`check-core-invariant-*` covering the WORM column allowlist or its trigger set. The only structural
pin is a **crypto-package test**, `packages/crypto/tests/@architecture/contracts/contracts_testkit_ddl_matches_stubs.spec.ts:128-156`,
which checks the stub against the crypto test harness mirror — not against the writer's
`WORM_LEDGER_COLUMNS` constant. So today, adding a column to `WORM_LEDGER_COLUMNS` without adding
it to the stub fails only at runtime.

### 4.2 Trap: the compliance detector covers exactly one table

`packages/core/src/services/compliance/controls/audit_immutability_control.ts:3-7`:

```ts
const TRIGGERS = [
  'tenant_audit_logs_no_update',
  'tenant_audit_logs_no_delete',
  'tenant_audit_logs_no_truncate',
]
```

`:33-45` queries `pg_trigger` for exactly `c.relname = 'tenant_audit_logs'`. Grepped the whole
`packages/core/src/services/compliance` tree for `worm_ledger` and `ai_audit_logs`: **no matches.**

So `tenant:compliance:report` reports `audit-immutability: satisfied` — with the evidence string
"All three BEFORE UPDATE/DELETE/TRUNCATE triggers are installed" (`:51-52`) — **even if the WORM
ledger's or a future conto ledger's triggers were dropped.** A money-ledger design that leans on
the existing compliance control for its "immutability is verified" story is leaning on a control
that never looks at it. The detector is correctly written otherwise (it binds `nspname` as a
parameter from `config.backofficeSchemaName`, `:27-41`, with a comment explaining why a hardcoded
`'backoffice'` would give a false verdict).

---

## 5. Test tiers

### 5.1 `packages/ai/bin/test.fault.ts`, verbatim (25 lines)

```ts
import 'reflect-metadata'
import { runIntegrationSuite, guaranteeGlobs, faultInfraRequired }
  from '@adonisjs-lasagna/satellite-test-kit'

await runIntegrationSuite({
  fixtureRoot: new URL('../../core/tests/fixtures/', import.meta.url),
  suiteGlobs: guaranteeGlobs().fault,
  allowEmpty: true,
  // A run that declared chaos mandatory must not report success having skipped the
  // faults. Local runs without infrastructure still self-skip, as they should.
  requireNoSkips: faultInfraRequired(),
})
```

`guaranteeGlobs().fault` resolves to `['tests/@integration/fault_injection/**/*.spec.ts']`
(`packages/satellite-test-kit/src/guarantees.ts:108`, default `faultDir = 'fault_injection'` at `:97`).
The fixture root is **core's** fixture app, shared by every satellite tier.

The evals sibling `packages/ai/bin/test.evals.ts` is nearly identical with two documented
differences: `allowEmpty` stays **false** ("the specs are tracked, so a glob that matches nothing
means the glob is wrong"), and the gate is `evalSetRequired()` / `REQUIRE_EVAL_SET`.

### 5.2 The fault_injection trees that exist

- `packages/ai/tests/@integration/fault_injection/` — 12 specs: `ai_audit_replication_sink_down`,
  `ai_ingestion_queue_down`, `chat_audit_db_down_no_egress`, `client_disconnect_mid_tool_execution`,
  `companion_redis_down_mid_session`, `embedding_connection_misroute`, `provider_aborts_mid_tool_use`,
  `provider_brownout_trips_circuit`, `redis_down_during_tool_round_reserve`,
  `redis_down_request_path_reads_fail_open`, `tool_audit_db_down_action_fail_closed`,
  `tool_executor_backend_down`.
- `packages/crypto/tests/@integration/fault_injection/` — 4 specs, incl.
  **`worm_ledger_write_drops.spec.ts`** and `operation_lock_down.spec.ts`.
- `packages/core/tests/@integration/fault_injection/` — 10 specs, incl. `isthmus_audit_chaos`,
  `redis_outage_during_reserve`, `network_partition_trips_breaker`.
- **`packages/billing/tests/@integration/` contains only `drivers/`.** No `fault_injection`, no
  `evals`. `packages/billing/package.json` has no `test:fault:run` script. **The money satellite
  is the one with no chaos tier.**

`worm_ledger_write_drops.spec.ts:22-36` is the closest existing model for a money-integrity chaos
spec:

> The shred is two-phase: a PENDING WORM row is appended before the tombstone, and a COMMITTED
> marker after. The audit-before-delete order is the interlock that makes an erasure impossible to
> run unaudited. This injects a real database fault at the PENDING append (as if Postgres dropped
> the connection during the ledger INSERT) and asserts the fail-closed posture against real
> Postgres: the shred aborts (`shred_unaudited`) with nothing destroyed... The distinct
> crash-after-delete mode (a detectable PENDING orphan) is the resilience-tier
> `resilience_shred_committed_mark_fails` spec; this is the crash-before-delete mode.

Injection is through the **injected `ShredLedger` seam** (`:36`), leaving the real store, schema
and real `worm_ledger` table untouched. That seam-injection style is what makes the tier possible
at all.

### 5.3 How `REQUIRE_FAULT_INFRA` gates it — **two mechanisms, and the difference is the point**

`packages/satellite-test-kit/src/fault_infra.ts:1-49`. The preamble is worth reading in full;
the operative half (`:6-26`):

> The chaos tier injects real mid-flight faults, so every spec in it begins by checking that
> Postgres and Redis are actually there and self-skips when they are not... The cost of that
> kindness is that the tier's green is indistinguishable from the tier never having run: each
> self-skip is written as `assert.isTrue(true, 'skipped: no Postgres')`, an assertion that cannot
> fail, so a runner with no infra reports the whole tier passing while injecting no faults at all.
>
> **TWO MECHANISMS, and the difference matters.** This helper is the per-site one, and on its own
> it only covers the sites that call it — which is exactly how a claim that "a would-be self-skip
> is now a HARD failure" would be false for the nine files in the tier that gate with japa's
> `.skip(() => !ready)` instead. The tier-wide property comes from the OTHER mechanism:
> `runIntegrationSuite` takes `requireNoSkips`... and that fails the run if ANY test self-skipped
> for ANY reason.

```ts
const POLICY = requiredRun('REQUIRE_FAULT_INFRA', {
  proof: 'fault-injection proof',
  because:
    'A required chaos run must not self-skip: the faults are the test, and a tier ' +
    'that injected none is not a tier that passed.',
})

export function faultInfraRequired(): boolean { return POLICY.required() }
export function failLoudIfFaultInfraRequired(detail: string): void {
  POLICY.failLoudIfRequired(detail)
}
```

The shared factory, `packages/satellite-test-kit/src/required_run.ts:47-62` — three instances exist
(`REQUIRE_REAL_PG`, `REQUIRE_FAULT_INFRA`, `REQUIRE_EVAL_SET`):

```ts
export function requiredRun(envVar: string, copy: RequiredRunCopy): RequiredRunPolicy {
  function required(): boolean {
    const v = process.env[envVar]
    return v === '1' || v === 'true'
  }
  return {
    required,
    failLoudIfRequired(detail: string): void {
      if (!required()) return
      throw new Error(
        `${envVar} is set, but a ${copy.proof} cannot run: ${detail}. ` +
          `${copy.because} Refusing to pass by skipping.`
      )
    },
  }
}
```

Exactly `'1'` or `'true'`. Any other value (`'yes'`, `'TRUE'`, `1` as a number in some shells)
reads as **not required** — a fail-*open* default on the gate itself. Worth knowing before writing
a CI step by hand.

The tier-wide backstop, `packages/satellite-test-kit/src/runner_logic.ts:138-153`:

```ts
// A skipped test is HONEST about itself (unlike an `assert.isTrue(true)`), but a
// run that was declared mandatory and skipped half its files still reports success,
// and success is the thing being claimed falsely. Checked here, once, rather than
// in each spec: a per-spec assertion only covers the specs somebody remembered to
// wire, and the tier grew from 2 files to 11 without anyone re-wiring it.
const skipped = summary?.aggregates.skipped ?? 0
if (input.requireNoSkips === true && runnerEnded && skipped > 0) {
  return {
    code: 1,
    reason:
      `satellite-test-kit: ${skipped} test(s) self-skipped on a run that was declared ` +
      `mandatory. Whatever this tier could not reach IS the test, so a run that ` +
      `skipped it is not a run that passed. Provide what it needs, or do not declare ` +
      `the run mandatory.`,
  }
}
```

`decideExit` also fails a run that matched **zero** spec files unless `allowEmpty` (`:158-160`).

### 5.4 `scripts/check-optional-tiers-in-ci.mjs`

Compares the root `package.json` chain against the CI workflow **in both directions**, for both
optional tiers, and pins each tier's env posture. The table, `:43-63`:

```js
const TIERS = [
  { label: 'chaos', rootScript: 'test:fault', runScript: 'test:fault:run',
    stepName: '- name: Test (fault injection)', env: 'REQUIRE_FAULT_INFRA',
    envMustBeSet: true },
  { label: 'evaluation', rootScript: 'test:evals', runScript: 'test:evals:run',
    stepName: '- name: Test (model evaluation)', env: 'REQUIRE_EVAL_SET',
    envMustBeSet: false },
]
```

Why it exists (`:6-13`): "the AI package's chaos tier was added to the root chain and never to the
workflow, so for the whole of its life it ran only on a maintainer's machine and the CI step it
was supposed to be part of went green without it. **Nothing could notice, because a list nobody
compares is not a list, it is two lists.**"

The two tiers want **opposite** things (`:21-29`): the chaos step MUST set `REQUIRE_FAULT_INFRA=1`
(that job provisions PG and Redis, so a self-skip is a silent pass); the eval step MUST NOT set
`REQUIRE_EVAL_SET=1` (git-ignored corpus, paid provider key — arming it would make CI permanently
red).

Anti-inert on both sides (`:97-102`): an empty chained list or an empty CI list is itself a
failure, and an empty `TIERS` table is a failure (`:133`).

The current root chain (`package.json`):

```
"test:fault": "npm run build:all && npm run test:fault:run --workspace @adonisjs-lasagna/saas-tenancy && npm run test:fault:run --workspace @adonisjs-lasagna/crypto && npm run test:fault:run --workspace @adonisjs-lasagna/ai"
"test:evals": "npm run build:all && npm run test:evals:run --workspace @adonisjs-lasagna/ai"
```

**Consequence for conto: the moment `packages/conto` gets a `test:fault:run` script and is added
to the root `test:fault` chain, `npm run check` fails until `.github/workflows/ci.yml` lists it
too.** That is by design and is the cheapest way to make a new chaos tier real. `check.mjs` runs
this guard at `scripts/check.mjs:68`.

### 5.5 The property tier — **absent**

`packages/satellite-test-kit/src/` contains exactly:
`baseline_guard.ts`, `bootstrap.ts`, `eval_set.ts`, `fault_infra.ts`, `guarantee_tree.ts`,
`guarantees.ts`, `helpers.ts`, `index.ts`, `real_pg.ts`, `repo_root.ts`, `required_run.ts`,
`run_integration_suite.ts`, `runner_entries.ts`, `runner_logic.ts`, `spec_order.ts`.

**There is no `property/` directory.** `ls` returns `No such file or directory`.

Searched repo-wide for `fast-check`, `fastCheck`, `property-based`, `propertyBased`, `jsverify`,
`fc.assert`. Five files hit, none of them a property harness:

- `packages/ai/tests/@guarantees/isolation/integration/isolation_ai_cross_tenant_fuzz.spec.ts:20`
  and `isolation_tool_cross_tenant_fuzz.spec.ts:13` — describe themselves as "A property-based
  cross-tenant fuzz" in prose, but hand-roll their own randomness with no library.
- `design/conto-universal-monetization/{05-integrity-gaps,08-invariants,10-testing}.md` — the
  team's own untracked design docs. `10-testing.md:195` records: "**No `fast-check`: the user
  rejected an external library.**" `05-integrity-gaps.md:162` records: "A ledger is the textbook
  case for property-based testing and none of the input documents mentions it."

Also relevant: the guarantee taxonomy is closed and enforced.
`packages/satellite-test-kit/src/guarantees.ts:12-18` fixes `GUARANTEES` to
`isolation | security | behavior | resilience | performance`; `:27` fixes `HARNESS_LEAVES` to
`unit | integration`; `:40` fixes `INTEGRATION_TIERS` to
`drivers | fault_injection | e2e | evals`; `:48-54` fixes `TOP_LEVEL_DIRS`. Every package ships an
`assertGuaranteeTree` spec pinning its own layout (CLAUDE.md). **A "property" tier cannot be added
as a new top-level directory or a new `@integration/` sub-tier without editing this file and
every package's tree spec.** The path of least resistance is a `property/` *sub-folder* inside an
existing guarantee's `unit/` leaf, or a sixth `INTEGRATION_TIERS` entry with its own runner,
root-chain script and CI step (which `check-optional-tiers-in-ci.mjs` would then need a fourth
`TIERS` row for).

---

## 6. Money representation precedent in this repo

Not asked for directly, but a money-ledger designer will otherwise re-derive it wrong.

- **Integer minor units, always.** `estimated_cost_micros` / `actual_cost_micros` are
  `bigInteger` (`0004_add_ai_audit_v2_columns.stub:44-45`), described at `:39-43` as "Micro-units
  of the operator's accounting currency, **integer because the reserve rail floors and the Lua
  does integer arithmetic**."
- Billing's fiscal snapshot uses `bigInteger` cents:
  `subtotal_cents`, `tax_cents`, `total_cents`
  (`packages/billing/stubs/migrations-fiscal/0002_create_billing_invoice_snapshots_table.stub:29-31`).
- `bigInteger` arrives from `pg` as a **string**. The AI writer handles this explicitly —
  `numberFromDb` at `ai_audit_writer.ts:393-398` with the comment "a nullable numeric column read
  back through the driver (bigint arrives as a string)". Core's WORM writer has no equivalent
  because it has no numeric column. **Conto will need one, and above 2^53 `Number()` is lossy.**
- The AI package already treats a lost cent as a first-class integrity failure:
  `packages/ai/src/gateway/extract_schema.ts:183` — "that lost cent is a reconciliation that does
  not balance, not a formatting detail."

---

## 7. Presence / absence: outbox, outward idempotency keys, balance refold, drift detection

### 7.1 Outbox / intent pattern — **ABSENT as a pattern; three partial precedents exist**

Searched `packages/**/*.ts` (case-insensitive) for: `outbox`, `Outbox`, `OUTBOX`,
`transactional outbox`, `pending_effect`, `effect_ledger`, `dual write`, `dual-write`.
**Zero matches anywhere in the repository**, including design docs.

What exists instead, and none of these is an outbox:

**(a) The two-phase append (crypto shred) — an intent record, not a queue.**
`packages/crypto/src/services/worm_shred_ledger.ts:27-52`:

```ts
async appendPending(entry: ShredLedgerEntry): Promise<PendingShredEntry> {
  const appended = await this.writer.append({
    tenantId: entry.tenantId,
    action: 'crypto:shred:pending',
    subjectHash: hashSubject(entry.subjectId),
    category: entry.category,
    reason: entry.reason ?? null,
    metadata: {},
    occurredAt: new Date().toISOString(),
  })
  // The PENDING seq is what the COMMITTED marker references for reconciliation.
  return { id: String(appended.seq), tenantId: entry.tenantId }
}

async markCommitted(pending: PendingShredEntry): Promise<void> {
  // Append-only: a COMMITTED marker referencing the PENDING seq, never an UPDATE.
  await this.writer.append({
    tenantId: pending.tenantId,
    action: 'crypto:shred:committed',
    subjectHash: null, category: null, reason: null,
    metadata: { refSeq: Number(pending.id) },
    occurredAt: new Date().toISOString(),
  })
}
```

Docblock `:14-17`: "A crash between the two leaves a PENDING row with no COMMITTED marker, **which
a reconciliation pass detects**." Note carefully: the *shape* supports reconciliation; the
reconciliation pass itself is not in this repo (see §7.3). The two appends are **not in one
transaction** — each is its own `client.transaction`.

**(b) The AI audit `'intent'` outcome — the same idea inside a single table.**
`ai_audit_writer.ts:148-153`:

> `intent` is the durable pre-flight row written BEFORE an effect, and it is the only outcome that
> is not a result. **An `intent` with no later settled row is exactly what a crashed mid-effect
> looks like, which is the point.**

**(c) The AI action ledger — an at-most-once fence, explicitly NOT append-only.**
`packages/ai/stubs/migrations/0002_create_ai_action_ledger_table.stub`. The design reasoning
(`:10-22`) is directly transferable to a payment fence:

> The at-most-once fence for confirmed action (mutating) tools. One row per spent confirmation
> token. The response cache is side-effect-free on replay, but a stream that dies AFTER the effect
> fired and BEFORE it completed is never cached, so without this a retry would re-propose,
> re-confirm and mutate a second time...
>
> It is **NOT append-only, unlike the audit table**: a claimed row is updated once when the effect
> settles, so the triggers that protect the audit chain would be wrong here. **The audit row is
> the evidence; this row is the fence.**

Key columns and their reasoning (`:23-61`):

```ts
table.uuid('id').primary().defaultTo(this.db.rawQuery('gen_random_uuid()').knexQuery)
table.uuid('tenant_id').notNullable()
table.specificType('effect_key', 'char(64)').notNullable()
table.string('state').notNullable()
table.string('tool_name').notNullable()
table.text('result').nullable()
table.timestamp('expires_at', { useTz: true }).notNullable()
table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(this.now())
table.timestamp('settled_at', { useTz: true }).nullable()
table.unique(['effect_key'], 'ai_action_ledger_effect_key_uq')
table.index(['expires_at'], 'ai_action_ledger_expires_idx')
table.index(['tenant_id'], 'ai_action_ledger_tenant_idx')
```

- `:26-28` — "UNIQUE is the whole point: an INSERT conflict IS an atomic set-if-absent, so two
  concurrent claims on one token cannot both win, with no lock and no read-then-write race."
- `:30-35` — keyed by the **token**, not by `(tenant, principal, tool, args)`: "a deliberate
  repeat of the same action (booking the same car again) would look identical to a replay and
  vanish silently." **This is precisely the trap a payment-idempotency design walks into.**
- `:37-41` — "A row stuck at `'claimed'` means the process died mid-effect: the effect state is
  UNKNOWN, so a retry must not assume it is safe to re-run. **That is why there is no auto-retry.**"
- `:49-52` — TTL enforced in the query, not by the DB ("Postgres has none").

**Trap for conto:** `UNIQUE(['effect_key'])` here is **global, not per-tenant**. That is defensible
for a 64-hex MAC with a fresh nonce, and it is the opposite of the rule §7.2 records for billing.
Conto must decide per-table and say why, because the repo contains one shipped example of each.

**(d) The AI audit replicator — ordering discipline for a sink, and the nearest thing to
outbox reasoning in the repo.** `packages/ai/src/services/ai_audit_replicator.ts:12-43`:

> **Sink first, checkpoint second, always.** A checkpoint written before the sink confirmed would
> claim rows are off-box that may never have left, and that lie is permanent: the next run resumes
> from the number this row holds, so the unsent rows are never looked at again. A gap created this
> way is invisible precisely to the mechanism meant to catch gaps.
>
> The inverse risk is real and deliberately accepted. A sink that wrote the batch but whose receipt
> was lost leaves the checkpoint behind, and the next run sends that range again. A duplicate
> off-site batch is harmless — same bytes, same range, and the copy verifies identically. A gap is
> not. **When only one of the two can be avoided, this replicates twice rather than never.**
>
> On a failed batch the run abandons THAT TENANT immediately instead of trying the next range. The
> checkpoint is a single high-water mark, not a set of confirmed ranges, so a later range confirmed
> over a failed one would advance the mark straight past the hole.
>
> **Never on the request path.** Nothing here is reachable from an HTTP request, and that is a
> design position rather than an accident... Replicating on every audit write would turn an
> object-store blip into a 503 on every AI call, which is availability damage for zero integrity
> gain. **There is no synchronous mode and there will not be one.**

Its mark table, `packages/ai/stubs/migrations/0005_create_ai_audit_replication_checkpoints_table.stub:19-33`:

```ts
table.uuid('tenant_id').primary()
table.bigInteger('last_replicated_seq').notNullable()
table.specificType('head_checksum', 'char(64)').notNullable()
table.string('receipt', 512).notNullable()
table.timestamp('replicated_at', { useTz: true }).notNullable().defaultTo(this.now())
```

`:11-17` explains why it is **separate from** `ai_audit_checkpoints` rather than extra columns on
it: "The two are different claims... Sharing a row would let an archive run advance a number
replication never confirmed, and the one question this mark exists to answer is exactly which rows
are elsewhere." Bounded at 512 both in the app (`MAX_AI_AUDIT_RECEIPT_LENGTH`,
`packages/ai/src/constants.ts:1199`) and in the column, "so an external system cannot make this
table somewhere to put a megabyte."

### 7.2 A provider idempotency key passed outward — **PRESENT, in billing, with a shipped bug already fixed**

`packages/billing/src/services/billing_service.ts:496-580` is the canonical implementation. The
default key and the tenant-scoped lookup (`:520-532`):

```ts
const timestamp = opts?.timestamp ?? DateTime.utc()
const minuteBucket = Math.floor(timestamp.toSeconds() / 60)
const idempotencyKey = opts?.idempotencyKey ?? `${tenant.id}:${meter.eventName}:${minuteBucket}`

// Idempotency is always anchored per tenant: the DB constraint is
// UNIQUE(tenant_id, idempotency_key), so the lookup MUST scope by tenant too.
// A host that supplies its own (non-tenant-prefixed) idempotencyKey would
// otherwise read or collide with a different tenant's row.
let audit = await BillingUsageEvent.query()
  .where('tenantId', tenant.id)
  .where('idempotencyKey', idempotencyKey)
  .first()
if (audit?.status === 'sent') return
```

The insert-race recovery (`:546-558`), then the outward call (`:561-565`):

```ts
try {
  await audit.save()
} catch (err) {
  // Lost the INSERT race against a concurrent report for the SAME tenant +
  // key. Re-read scoped by tenant so we adopt that row, never another
  // tenant's collision.
  audit = await BillingUsageEvent.query()
    .where('tenantId', tenant.id).where('idempotencyKey', idempotencyKey).first()
  if (!audit) throw err
  if (audit.status === 'sent') return
}

await driver.reportUsage!(customer.providerCustomerId, meter, quantity, {
  idempotencyKey,
  timestampSeconds: Math.floor(timestamp.toSeconds()),
})
```

The provider contract makes it non-optional on the way out —
`packages/billing/src/contracts/billing_provider_contract.ts:81-87`:

```ts
/** ...the remote call (idempotently, keyed by `idempotencyKey`). */
opts: Required<Pick<UsageOptions, 'idempotencyKey' | 'timestampSeconds'>>
```

Stripe passes it as a native option (`packages/billing/src/drivers/stripe/stripe_driver.ts:188`),
Paddle as an `Idempotency-Key` **header** (`packages/billing/src/drivers/paddle/paddle_driver.ts:95`):

```ts
...(opts?.idempotencyKey ? { 'Idempotency-Key': opts.idempotencyKey } : {}),
```

Other outward keys are **derived, deterministic, and not tenant-prefixed** — e.g.
`` `tenant:${tenant.id}:create-customer` `` (`stripe_driver.ts:111`, `paddle_driver.ts:142`) and
`` `subscription:${providerSubscriptionId}:change-plan:${opts.priceId}` `` (`stripe_driver.ts:239`,
`paddle_driver.ts:205`).

**The shipped bug worth quoting to the team.** The constraint was originally
`UNIQUE(idempotency_key)` **globally**, so a host supplying its own non-tenant-prefixed key could
have one tenant's usage report collide with another's and silently lose the second billable event.
The fix migration is `examples/api/database/migrations/backoffice/0015_fix_billing_usage_events_unique_per_tenant.ts:22-33`
(shipped as `packages/billing/stubs/migrations/0005_fix_billing_usage_events_unique_per_tenant.stub`):

```sql
DROP CONSTRAINT IF EXISTS billing_usage_events_idempotency_key_unique;
...
ADD CONSTRAINT billing_usage_events_tenant_id_idempotency_key_unique
UNIQUE (tenant_id, idempotency_key);
```

The correct shape is now `table.unique(['tenant_id', 'idempotency_key'])`
(`0014_create_billing_usage_events_table.ts:26`). Contrast with `ai_action_ledger`'s deliberately
**global** unique (§7.1c): the difference is whether the key is host-supplied (scope it) or a
system-minted MAC with a nonce (global is fine).

Note also the residual defect in `reportUsage`: `audit.status` transitions `'pending' → 'sent'`
after the provider call returns (`:566-570`). A crash between the successful Stripe call and
`audit.save()` leaves a `'pending'` row whose effect **did** happen. The retry path re-sends with
the same key, so Stripe dedupes — the local record is what is wrong, not the money. But a conto
design cannot rely on the provider having that property for every rail.

### 7.3 Balance refold / drift detection — **ABSENT**

Searched `packages/*/src/**/*.ts` (case-insensitive) for `\bbalance\b`, `runningTotal`,
`running_total`, `refold`, `reFold`. Every hit is unrelated:

- `packages/billing/src/testing/mock_stripe.ts:45,62,81,320` and
  `stripe_driver.ts:317` — Stripe's `balance.retrieve()` API, used only by the health check.
- `packages/billing/src/drivers/paddle/paddle_mapper.ts:110` — a Paddle response field.
- `packages/ai/src/define_config.ts:629`, `gateway/extract_schema.ts:183`,
  `gateway/schema_check.ts:29` — the word "balance" in prose about extracted amounts.

**There is no stored balance, no running total, no re-derivation of a total from a chain, and no
comparison of a derived total against a stored one, anywhere in `packages/`.**

Searched for `drift`, `reconcile`, `recompute`, `mismatch` in `packages/billing/src`. One hit that
is actually about drift, `packages/billing/src/commands/billing_doctor.ts:121`:

> `${driver.name} driver has no 'subscription_list' capability — `tenant:billing:sync`
> **forward drift-recovery (provider → mirror)** is unavailable; only the reverse pass (orphaned
> plans) runs

That is **mirror-vs-provider** drift (does our subscription row match Stripe's), not
**ledger-internal** drift (do the entries fold to the stated balance). Different problem.

The nearest thing to internal drift detection in the whole repo is `verify()` on the two chains
(§1.7, §3.4) — which checks *linkage*, not *arithmetic*. A chain can verify perfectly while
summing to the wrong number.

`billing_invoice_snapshots` is the reconciliation *read model*, and its docblock is careful about
what it is not (`0002_create_billing_invoice_snapshots_table.stub:6-18`):

> An **append-only** read model of provider invoices for reporting and reconciliation only — the
> provider stays the system of record. There is NO local invoice numbering and NO tax calculation
> ... `UNIQUE (provider, provider_invoice_id)` makes the populate idempotent: a webhook redelivery
> trips the constraint and the dispatcher swallows the unique-violation.

**Trap.** It calls itself "append-only" but the migration (`:22-38`) creates **no triggers and no
hash chain** — no `no_mutate` function, no `seq`, no `checksum`. "Append-only" here means "the
code only inserts", enforced by nothing. This is exactly the phrase a conto reviewer will read as
a guarantee. Compare `worm_ledger` and `ai_audit_logs`, where the same words are backed by DDL.
Also note it is the only backoffice satellite table here that is **not tenant-scoped in its unique
key**: `UNIQUE(provider, provider_invoice_id)` with `tenant_id` merely `.nullable()`.

---

## 8. Consolidated trap list

| # | Trap | Anchor |
|---|---|---|
| 1 | `canonicalWormFields` is un-versioned; changing it breaks all history irreversibly and reports as `'checksum'` at `seq` 1 — indistinguishable from tampering | `worm_ledger_writer.ts:151-162, 270-273` |
| 2 | `activeScopeTenantId` is **optional** on the WORM writer; omitting it silently disables the cross-tenant check. AI's is required. | `worm_ledger_writer.ts:133` vs `ai_audit_writer.ts:62` |
| 3 | Retry matches SQLSTATE `23505` only by code, not constraint name — a future `UNIQUE(tenant_id, idempotency_key)` would be retried 3× instead of returning the existing row | `worm_ledger_writer.ts:177-179, 313-320` |
| 4 | `40001`/`40P01` do **not** retry; they become `WormLedgerWriteError` (503 posture under contention) | `worm_ledger_writer.ts:318` |
| 5 | `pg_advisory_xact_lock(hashtext(...))` is `int4` — cross-tenant collisions are possible; `hashtext` is an internal PG function with no cross-major guarantee; the two chains use two prefixes in one 32-bit space with nothing enforcing uniqueness | `worm_ledger_writer.ts:288-290`; `constants.ts:814-816` |
| 6 | The migration stub hardcodes `backoffice` while the writer honors `backofficeSchemaName`; `/stubs/` is exempt from the guard, so a renamed-schema host 503s with nothing detecting it | stub `:10,60-77`; `check-no-hardcoded-backoffice.mjs:46-48` |
| 7 | `audit-immutability` compliance control checks **only** `tenant_audit_logs`; it reports "satisfied" regardless of `worm_ledger`/`ai_audit_logs`/conto triggers | `audit_immutability_control.ts:3-7, 33-45` |
| 8 | `worm_ledger` has **no** `check-*-invariant` guard (no column allowlist, no trigger pin in `scripts/`). Its only structural pin is a crypto **test** against a test harness mirror. | `scripts/` grep for `worm`; `contracts_testkit_ddl_matches_stubs.spec.ts:128-156` |
| 9 | `WormLedgerWriter.verify()` has **no CLI and no checkpointing** — it reads the whole table into memory every time | `worm_ledger_writer.ts:239-249`; every `commands.json` |
| 10 | `billing_invoice_snapshots` calls itself "append-only" with **no triggers backing it**, and its unique key is not tenant-scoped | fiscal stub `:7, 22-38` |
| 11 | `ai_action_ledger.effect_key` is **globally** unique while `billing_usage_events` was migrated **away** from global to per-tenant. Both are in-tree; picking the wrong precedent is a cross-tenant collision or a false replay. | action-ledger stub `:57`; `0015_fix_billing_usage_events_unique_per_tenant.ts:29-33` |
| 12 | `REQUIRE_*` gates accept exactly `'1'` or `'true'`; anything else silently means "not required" | `required_run.ts:48-51` |
| 13 | A chaos tier that self-skips is a **false green**. Per-spec `failLoudIf*` covers only wired sites; the tier-wide property comes from `requireNoSkips` alone | `fault_infra.ts:6-26`; `runner_logic.ts:138-153` |
| 14 | Adding a `test:fault:run` to the root chain without a matching CI step fails `npm run check` — deliberate, but it will surprise the first person to add conto's chaos tier | `check-optional-tiers-in-ci.mjs:104-113` |
| 15 | `bigInteger` reads back as a **string** from `pg`; `Number()` on `seq` is already unguarded in the WORM writer | `worm_ledger_writer.ts:257, 297`; cf. `ai_audit_writer.ts:393-398` |
| 16 | The guarantee tree is a closed taxonomy pinned per package; a new "property" tier cannot be dropped in as a directory | `guarantees.ts:12-54` |
| 17 | `worm_ledger` is on the no-silent-guard allowlist: a failed append emits **no** Isthmus guard. The caller owns that emit, and the allowlist entry already names conto as a future caller owing one. | `no_silent_guard_allowlist.ts:18-21` |

---

## 9. What conto must build that does not exist

Stated as absences so nobody specifies a duplicate or assumes a gift:

1. **A versioned canonical serialization for the WORM chain.** Copy `CANONICAL_FIELD_SETS` +
   `fields_version` + `fieldsVersionFromDb` from `ai_audit_writer.ts`. Do not fork the writer a
   third time without resolving the "ONE hash-chain implementation" claim at
   `worm_ledger_writer.ts:6-8`, which is already untrue with two.
2. **Monetary columns and their canonicalization.** No amount/currency/direction/account column
   exists on either chain. Integer minor units is the house convention (§6); `nullableInt`'s
   "absent is not zero" rule (`ai_audit_writer.ts:311-322`) is the one to copy.
3. **A verify CLI, and checkpointing for it.** `tenant:ai:audit:verify` /`:archive` /`:export`
   /`:replicate` are the four-command shape to mirror.
4. **An outbox, if the design needs one.** Nothing to reuse. The transferable material is the
   replicator's ordering discipline (§7.1d) and the action ledger's atomic set-if-absent (§7.1c).
5. **Balance refold / arithmetic drift detection.** Nothing exists. `verify()` proves linkage, not
   sums.
6. **A `check-conto-invariant-*` guard.** `check-ai-invariant-5.mjs` is the template, including
   its three anti-inertness rules. Register it in `scripts/check.mjs`.
7. **A chaos tier for the money satellite.** Billing has none today; core, crypto and ai do.
   Adding one means: a `bin/test.fault.ts`, a `test:fault:run` script, a root `test:fault` link,
   and a CI step — all four, or `check-optional-tiers-in-ci.mjs` fails.
8. **A property tier, if wanted.** No harness, no library, and (per the team's own
   `design/conto-universal-monetization/10-testing.md:195`) an external library was rejected.
9. **Extension of the compliance control** to cover any new append-only table (§4.2), or an
   explicit decision not to.
