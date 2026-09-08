# 20 Movement identity, the outbox, and what makes a retry a retry

> **Derived:** this document closes audited findings `F11`, `F12`, `F13`, `F28`, `F39`, `F44` and `F45`; it
> claims no range of the two source plans.

`03-ledger-and-data.md` §1 opens with the sentence this document exists to make true: *"movement recipes: the
abstraction that closes idempotency."* It does not close it. The recipe derives a key from business inputs
alone, so two legitimately different movements with the same inputs derive one key; the key is enforced by a
unique index on a row that the crash it defends against has already rolled back; and the loser of the race is
resolved by reading the winning row without looking at its state, which is defect `T11` adopted as a posture.
Three holes in the same seam, and each of them ends with a customer charged twice or a refund reported as sent
and never sent.

The seam has four questions and the corpus answers one and a half of them.

| Question | Answered today | Answered here |
|---|---|---|
| Are these two calls the same movement? | by the business inputs alone | by the business inputs **and** a host-supplied occurrence identity, composed by the library |
| Did the provider already do it? | by a row that does not exist after a crash | by an intent committed **before** the driver call, carrying the key outward. Postgres cannot refuse a provider call, so the engine holds the ledger half and a fixtured scan holds the call-site half — §2.6 says which is which |
| The row already exists — now what? | *"resolved by reading the winning row"* | a total `Record<IntentState, IdempotentResolution>`; a non-terminal state is refused, never returned as success |
| These two events arrived out of order — which wins? | nothing, at the tenant grain; a read-then-write with a five-second slack at the subscription grain | a monotonic seniority key and a conditional **upsert** whose zero-row result **is** the refusal — at the subscription grain in wave 1a, and at the tenant grain only once §4.4's ask to core lands |

Nothing here is new construction where the repo already has the mechanism. The atomic set-if-absent, the
guarded claim that both checks and transitions in one statement, the four-member outcome union, and the
explicit refusal to smooth over an unknown outcome all ship today in `packages/ai` and `packages/billing`, and
every one of them is cited rather than redesigned.

---

## 1. `F12` · The occurrence identity, and the method that stops existing

### 1.1 The two questions a key must answer, and why one function cannot

An idempotency key answers *"is this the same movement?"*, which decomposes:

- **Retry-safety.** The same intent submitted twice must derive the same key. This is the direction `03` §1
  pins with *"a spec calls twice with the same inputs and demands the same key"*, and invariant 30 restates
  it.
- **Occurrence-completeness.** Two *different* intents must derive *different* keys. Nothing in the corpus
  pins this direction, and `05-integrity-gaps.md` §D mandates exactly the shape that breaks it: partial and
  multiple refunds. Two 10.00 refunds against one 100.00 charge are the same recipe, the same amount, the same
  currency and the same cited transaction (invariant 38). Byte-identical inputs, one key. The second insert
  takes a `23505`, the handler reads the winning row, and a refund the customer never receives is reported as
  success. The provider is never called, so reconciliation agrees with the ledger and the ledger agrees with
  itself.

This repo has already written that bug down, once, in a package that then refused it. The AI action ledger's
migration says it in the language of its own domain
([`0002_create_ai_action_ledger_table.stub:30-35`](packages/ai/stubs/migrations/0002_create_ai_action_ledger_table.stub#L30-L35)):
keyed by `(tenant, principal, tool, args)` instead of by the confirmation token, *"a deliberate repeat of the
same action (booking the same car again) would look identical to a replay and vanish silently."* Conto's
movement key is that same choice, made the other way, over money.

### 1.2 `OccurrenceRef`, and a type parameter that cannot be widened

```ts
// src/ledger/occurrence.ts
declare const OCCURRENCE: unique symbol
/** A host-supplied identity for one business occurrence. Stable across retries, distinct across intents. */
export type OccurrenceRef = string & { readonly [OCCURRENCE]: true }

export interface OccurrenceCarrier {
  readonly occurrence: OccurrenceRef
}

/**
 * The ONLY way to obtain an `OccurrenceRef`. Asserting rather than returning keeps the
 * call site's own variable narrowed, so a host writes `assertOccurrenceRef(orderId)` once
 * and passes `orderId` onward.
 */
export function assertOccurrenceRef(value: string): asserts value is OccurrenceRef
```

and the recipe's type parameter is constrained rather than free:

```ts
export interface MovementRecipe<I extends OccurrenceCarrier> {
  readonly kind: MovementKind
  readonly contractVersion: number
  /** The BUSINESS half of the key. Pure: no clock, no randomness. NOT the key. */
  businessDigest(input: I): string
  legs(input: I, ctx: MovementContext): readonly LedgerLeg[]
  preflight?(input: I, ctx: MovementContext): Promise<void>
}
```

A recipe whose input type has no `occurrence` does not satisfy the constraint and does not compile. That is
tier 2, and it is the only tier that can hold this half: the library cannot inspect a host's input type at
runtime, and by the time a call arrives the field is either there or it is not.

**The brand needs a door or the tier is decorative.** `OCCURRENCE` is a `declare const … unique symbol` that
is never exported, so a host cannot construct the type; absent an exported minter its realistic move is
`orderId as OccurrenceRef`, which compiles, satisfies the constraint, and re-creates the whole defect. So
`assertOccurrenceRef` is a **public entry**, not an internal helper, and it carries the full cost `D8` puts on
one: a `./ledger` subpath in **both** `exports` and `typesVersions`, an entry in invariant 63's existing
`Record<PublicEntry, readonly string[]>` inside `check-conto-import-closure.mjs` — the corpus has one closure
scanner and this adds a row to it, never a second — and the per-entry child-process spec that proves the
closure. Its closure is `node:crypto` and `src/constants.ts` and nothing else: the assertion must stay
importable before the provider boots, because a host validating an order id at the edge of a request has no
reason to have booted conto first.

The charset is declared rather than left to the reader, because §2.5 mints a ref containing `:` and a
guard written to a narrower alphabet would refuse the replay command at three in the morning:

```ts
// src/constants.ts
/** Not host-tunable: the bound protects the key-derivation input. */
export const CONTO_OCCURRENCE_REF_MAX_LENGTH = 200
/** Deliberately wider than a SQL identifier: a ref is hashed, never interpolated. */
export const CONTO_OCCURRENCE_REF_PATTERN = /^[A-Za-z0-9._:@/-]{1,200}$/
```

plus the NFKC-canonical check, for the reason
[`identifier.ts:11-21`](packages/core/src/services/isolation/identifier.ts#L11-L21) already gives next door: a
homoglyph is **rejected, never folded**, because folding is what makes two refs the host meant to keep apart
collide. `as OccurrenceRef` remains writable — nothing in TypeScript can stop a cast — but it is now a
deliberate bypass of an exported assertion rather than the only route available.

### 1.3 The recipe returns a digest, and the library composes the key

The finding's proposed fix stops at *"carry the occurrence as a branded field"*. That is not enough, because a
recipe whose `idempotencyKey(input)` receives an occurrence is still free to ignore it, and a host recipe
written before the field existed will ignore it by construction. So `idempotencyKey` **stops existing** on the
surface. The recipe contributes only the business half and the library composes:

```ts
// src/ledger/movement_key.ts — the ONE place a movement key is built.
export function composeMovementKey<I extends OccurrenceCarrier>(
  recipe: MovementRecipe<I>,
  input: I
): { readonly key: IdempotencyKey; readonly businessDigest: string } {
  assertOccurrenceRef(input.occurrence)          // length + charset, before it enters a hash
  // The recipe returns an arbitrary string. The library hashes it, so what reaches the
  // column is 64 hex characters BY CONSTRUCTION rather than by a host's good manners.
  const businessDigest = sha256Hex(recipe.businessDigest(input))
  const key = brand(
    sha256Hex(
      [recipe.kind, String(recipe.contractVersion), input.occurrence, businessDigest].join('\u0000')
    )
  )
  return { key, businessDigest }
}
```

Four properties follow, and the last two are the ones that matter. The occurrence cannot be omitted, because
the recipe never sees the key. `contractVersion` is inside the hash, so a recipe whose arithmetic changed
derives a different key rather than colliding with movements it no longer means.

**The recipe's digest is hashed before it is stored, and that is a correctness fix rather than tidiness.**
`businessDigest(input: I): string` constrains nothing about the return, and §2.2's column is `char(64)`.
Verified on a live PostgreSQL 16.14: an `INSERT` of a 65-character value into a `char(64)` column raises
`22001 string_data_right_truncation`, which is **not** in `PG_ERROR_CODES` and so is rethrown as a 500 — and
it is raised at **ledger-write time**, after the driver has already charged. In the other direction a short
return is blank-padded, and `'abc' = 'abc  '` over `char(64)` returns `TRUE`, so §1.4's
`(tenant_id, movement_kind, business_digest)` doctor check would quietly conflate two digests that differ only
in trailing whitespace. Hashing inside the composer removes both without asking the host for anything: the
recipe stays free to return whatever identifies its business inputs, and the column stays a fixed-width digest
of it. An explicit `::char(64)` **cast** truncates silently instead of raising — also verified — which is why
the repair sits upstream of the column rather than in a cast at the insert.

And **renaming the method is the
migration**: a host recipe written against `idempotencyKey` fails to compile rather than silently keeping its
own composition. Under `D7` that is a break, and it is affordable exactly once — the package is
`Experimental` at `0.1.0` ([`stability.md:157`](docs/reference/stability.md#L157)) and `MovementRecipe` does
not exist on disk yet, so there is nothing to deprecate with a date.

`CONTO_OCCURRENCE_REF_MAX_LENGTH = 200` is **not host-tunable**: the bound protects the key-derivation input,
which is the same reason and the same number as
[`AI_IDEMPOTENCY_KEY_MAX_LENGTH`](packages/ai/src/constants.ts#L212-L217). A host cannot make a hash input
safer by making it longer.

### 1.4 What `U1` obliges, and the one thing the library cannot check

`U1`'s table gains **two** rows, and the second is what makes §3.3's probe able to run at all.

**Ninth row — an occurrence identity per movement.** The host declares *where its uniqueness comes from*: an
order primary key, a checkout session id, a capture sequence number, a support ticket's refund line id. If it
is missing, the movement is **refused** with `movement_occurrence_missing`; there is no default, because every
default that is not a constant is a clock or a random, and both are invariant 30 violations wearing a
different hat.

**Tenth row — a sample input per recipe.** A recipe is registered with a factory that builds one representative
`I`, and a recipe registered without one does not compile. This is not ceremony: §3.3's purity probe and the
composer's regression spec both have to *call* `businessDigest`, and `I` is host-defined, so without a sample
the library holds a function it can never invoke. `03` §1's `MOVEMENT_RECIPES: Record<KnownMovementKind,
MovementRecipe<never>>` cannot express that — `MovementRecipe<never>` is a type whose input can never be
constructed — so registration closes over `I` at the call site and stores an **existential** the registry can
use without knowing the type:

```ts
// src/ledger/movements.ts
export interface RegisteredRecipe {
  readonly kind: MovementKind
  readonly contractVersion: number
  /** Both closures were built where `I` was still known, so the registry never needs it. */
  readonly probe: {
    digestOfSample(): string
    keyOfSample(occurrence: OccurrenceRef): IdempotencyKey
  }
}

export function registerMovementRecipe<I extends OccurrenceCarrier>(
  recipe: MovementRecipe<I>,
  sampleInput: (occurrence: OccurrenceRef) => I
): RegisteredRecipe
```

Closing over `I` at registration is the difference between a probe that runs and a probe that is described. It
also removes the loophole a `Record<KnownMovementKind, MovementRecipe<OccurrenceCarrier>>` would have opened:
TypeScript checks method-shorthand parameters **bivariantly** even under `strictFunctionTypes`, so a widened
registry type would have silently accepted a recipe whose `businessDigest` reads fields no `OccurrenceCarrier`
has. The existential has no free parameter to widen.

What the library holds and what it does not, stated so nobody reads the first as the second:

| Claim | Held by | Tier |
|---|---|---|
| Two distinct occurrences produce two keys | `composeMovementKey` + unique `(tenant_id, idempotency_key)` | engine |
| A recipe cannot drop the occurrence from its key | the recipe returns a digest, not a key | compile |
| A recipe can be exercised at all | `registerMovementRecipe`'s mandatory sample factory | compile |
| An occurrence ref is bounded and well-formed before it is hashed | the exported `assertOccurrenceRef` (§1.2), which **throws and emits nothing**; `composeMovementKey` emits `guard.conto_occurrence_ref_invalid` around the call | runtime |
| The host gave **distinct** refs to **distinct** business events | nothing | — |

**The split in the fourth row is not fussiness, it is the closure §1.2 commits to.** `assertOccurrenceRef` is
a public entry whose declared closure is `node:crypto` and `src/constants.ts` and nothing else, because a host
validating an order id at the edge of a request has no reason to have booted conto first. Emitting a guard
reaches the isthmus guard registry, which is a booted dispatch, and invariant 63's per-entry child-process
spec — the one §1.2 commits to by name — is exactly the thing that would fail on the extra import. So the
assertion throws a `ContoException` and the emit lives one frame out, in `composeMovementKey`, which by
definition runs inside a booted provider:

```ts
try { assertOccurrenceRef(input.occurrence) }
catch (e) { emit('guard.conto_occurrence_ref_invalid', …); throw e }
```

A host that calls the assertion directly at its own edge gets the refusal and no counter, which is correct: it
is refusing its own input before conto is involved. Every ref that reaches a movement goes through
`composeMovementKey`, so nothing the library processes is uncounted.

The last row is the honest one. A host that stamps every refund with the same constant re-creates the defect
inside its own code, and no mechanism on our side of the boundary can see it. What we can do is make the shape
visible: the doctor check `conto.duplicate_occurrence_suspects` counts intents that share a
`(tenant_id, movement_kind, business_digest)` under **different** occurrence refs inside
`conto.movements.duplicateOccurrenceWindowMs`, and the inverse — the same occurrence ref reused across
different digests. Both are legal and both are suspicious, so it is a `warn` that reports and refuses nothing.
Calling it prevention would be the theatre this rebuild removes. Its `spec` field — the binding
`23-the-invariant-ledger.md` owns and every contributed doctor row has to fill — is
`tests/@guarantees/behavior/integration/behavior_conto_duplicate_occurrence_doctor.spec.ts`.

### 1.5 The composer's regression guard, and why it is one assertion rather than a loop

The obvious mirror of invariant 30's determinism spec is: for every recipe in the registry, two inputs
identical except the occurrence ref must produce different keys. **That spec cannot fail, and shipping it
would be the worst kind of green.** §1.3 removed the recipe's ability to build a key at all;
`composeMovementKey` hashes `input.occurrence` unconditionally, so the assertion is true for every recipe by
construction, for all time, whatever the recipe does. It tests sha256. Wrapping it in a per-recipe loop with an
exercised-count floor makes it worse rather than better, because it dresses a tautology in the ceremony of a
coverage gate and a reviewer then reads N green recipe assertions as N facts about N recipes.

So the mirror is **one assertion over one function**, named for what it actually defends:

> `composeMovementKey` called twice with the same recipe and the same input except `occurrence` returns two
> different `key` values, and called twice with an identical input returns the same one.

That is a regression guard on the composer — the only real way this direction can break is someone dropping
`input.occurrence` from the hashed array — and it is stated as such rather than sold as coverage of the
registry. The registry-wide loop that *is* worth running is §3.3's probe, which asserts something a recipe can
genuinely get wrong.

---

## 2. `F13` · The intent: a durable row before the call, and a typed state after it

### 2.1 What already half-exists, and why neither candidate is the intent

`10-testing.md` §3's family A row 1 and family C row 7 cannot both be true. A1 says the crash between the entry
and the `COMMIT` leaves *"the transaction does not exist and the provider did charge"*; C7 says a retry after a
charge-then-timeout is stopped by *"the derived key"* — a key enforced by a unique index on the row A1 just
said was rolled back. Invariant 30 guarantees the retry re-derives the identical key, the index has nothing to
conflict with, and the driver charges again.

Three things in the tree look like the missing piece and are not:

- **The transit account** (`05` §A) is populated *"when the provider confirms"*, which is after the call. It
  records money in flight; it cannot fence a call that has not been made.
- **`billing_processed_events`** is inbound. `(provider, event_id)` dedupes what the provider sends us, not
  what we send the provider.
- **`AiActionLedger`** ([`action_ledger.ts`](packages/ai/src/services/action_ledger.ts)) is the right shape and
  the wrong package. It is not on AI's `exports` map and not re-exported from its index, so it is
  package-private — but that is a reason it cannot be **imported**, not a reason it should be **copied**, and
  the difference deserves the paragraph below rather than a clause.

**The extraction that is not being done, and why.** The honest third option is to lift the ledger into
`@adonisjs-lasagna/satellite-sdk`, which is how this repo has handled a mechanism two satellites need before
(the `/sdk` contract and toolkit). It is rejected here for a stated reason and the reason is scope, not
merit: extraction is a **new public surface on a third package**, which under `D8` trips the `exports` /
`typesVersions` pair, the api-extractor golden and invariant 63's import closure at once, and it drags AI's
shipped table into a shared schema contract on conto's wave-1b clock. What conto builds instead is a
**different table with a different key space** — an intent keyed by `(tenant_id, idempotency_key)` with a
seven-member state union, against AI's `(tenant, principal, tool, args)` with its own — so the shared artefact
would have been an interface with two implementations and no second caller. If a third caller ever appears,
extraction is the correct move and this paragraph is what says so; today it is a decision, recorded, with the
cost of getting it wrong being one migration of a table nobody else reads.

And one thing that is genuinely half of it, in the money package itself. `BillingService.reportUsage`
([`billing_service.ts:520-570`](packages/billing/src/services/billing_service.ts#L520-L570)) writes a keyed
audit row, calls the provider with that key, then flips the row to `'sent'`. That is an intent for one rail —
with the exact residual this design must not inherit: a crash between the successful provider call and
`audit.save()` leaves a `'pending'` row whose effect **did** happen, and the code survives only because Stripe
dedupes the resend.

**And it stays a second mechanism, declared as debt rather than dissolved in a sentence.** An earlier draft
said the usage rail "becomes a consumer of" the generalisation below. Nothing here makes that true: there is
no mapping from `billing_usage_events`' `'pending' | 'sent' | 'failed'` onto the seven-member `INTENT_STATES`,
no migration that drops the table or turns it into a view, and no wave that would run one. So the plain
statement instead: **after this design lands the money package has two intent tables, two state unions and two
idempotency-key columns**, `billing_usage_events` keeps its own, and the convergence is a wave-3 item on the
`usage` capability rather than a property of wave 1b. The reason to defer rather than fold now is that the
usage rail's key is a metering watermark (invariant 74) and not a movement occurrence, so folding it means
deciding what an occurrence *is* for a meter reading — a question this document does not answer and should not
pretend to. What it does buy is that the second mechanism is now written down where a reviewer counting
mechanisms will find it, which is the whole of `D6`'s ask.

### 2.2 `billing_movement_intents`

In `backoffice`, `tenant_id` non-null from `partyTenantScope` (invariant 33a), on the RLS list, reached through
`qualifyBackofficeTable` ([`backoffice_table.ts:22`](packages/core/src/utils/backoffice_table.ts#L22)).

| Column | Why it is there |
|---|---|
| `id uuid` PK | |
| `tenant_id uuid NOT NULL` | 33a: a money table without it has no column for isolation to hang from |
| `movement_kind text NOT NULL`, `contract_version int NOT NULL` | both are inside the key; storing them makes a key reconstructible without re-running the recipe |
| `idempotency_key text NOT NULL` | unique `(tenant_id, idempotency_key)`, never global (`S7`/`T20`, and the `0005` migration this repo already shipped to fix it) |
| `occurrence_ref text NOT NULL`, `business_digest char(64) NOT NULL` | the two halves, kept apart so the doctor check of §1.4 can compare one while holding the other. `char(64)` is safe **because §1.3 hashes the recipe's return before it gets here**, not because a host promised 64 characters |
| `provider text NOT NULL`, `provider_key text NOT NULL` | what is sent outward. Separate from `idempotency_key` because a provider bounds its own key space and a rotation must not rewrite ours |
| `state text NOT NULL` | §2.3 |
| `transaction_id uuid NULL` | partial unique `(transaction_id) WHERE transaction_id IS NOT NULL`. This holds **one direction**: at most one intent may point at a given transaction. The other direction is held on the other table, below |
| `provider_key_expires_at timestamptz NOT NULL` | §2.4. Stamped at **INSERT**, never at dispatch — the column is `NOT NULL` and a pending row has no `dispatched_at` to anchor to |
| `attempts int NOT NULL DEFAULT 0`, `dispatched_at`, `settled_at`, `created_at` | |
| `UNIQUE (id, tenant_id, idempotency_key)` | not a second identity: it is the **referenced side** of the composite foreign key below. `id` alone is already the primary key, so this index adds no constraint the table did not have; it exists so another table can cite all three columns at once |

**On the partial predicate, stated correctly because the earlier draft oversold it.** Verified on a live
server: a plain unique index accepts three NULL rows, because NULLs are distinct in a PG14-era unique index.
So `WHERE transaction_id IS NOT NULL` buys index size over a table whose rows are mostly unsettled; it is not
what makes the constraint work, and the document should not present it as such.

And the closing half, which is where the engine takes over from the service — three constraints on
`billing_transactions`, not one:

```sql
ALTER TABLE billing_transactions
  ADD COLUMN intent_id uuid NOT NULL,
  ADD CONSTRAINT billing_transactions_intent_uq UNIQUE (intent_id),
  ADD CONSTRAINT billing_transactions_intent_key_fk
      FOREIGN KEY (intent_id, tenant_id, idempotency_key)
      REFERENCES billing_movement_intents (id, tenant_id, idempotency_key);
```

`UNIQUE (intent_id)` is the missing half of "one intent, one transaction": the partial index above stops two
intents citing one transaction, and this stops two transactions citing one intent. Without it §2.6's claimed
`23505` had nothing behind it and would never have been raised.

**The composite foreign key is the root fix, and it is what `intent_id NOT NULL` alone was never going to
buy.** A plain `intent_id NOT NULL REFERENCES billing_movement_intents(id)` proves only that *an* intent
exists; nothing tied the transaction to the intent whose key was actually sent, so a service bug citing the
wrong intent row satisfied it. Citing `(intent_id, tenant_id, idempotency_key)` means the engine itself checks
that the transaction's own key equals the cited intent's, and that both belong to the same tenant. Verified on
a live PostgreSQL 16.14, with the two unique indexes above kept out of the way so the FK was the constraint
actually under test: an insert carrying intent A's id and intent B's key was refused with
`23503 foreign_key_violation` (`Key (intent_id, tenant_id, idempotency_key)=(…, …, key-D) is not present in
table intents`), the matching pair was accepted, and a transaction citing a nonexistent intent was refused
with the same code.

`23503 foreign_key_violation` is being added to `PG_ERROR_CODES` by
[`18-ledger-chain-and-verification.md`](18-ledger-chain-and-verification.md), which owns that literal. This
document is a **consumer**: it needs the code decided so a violation surfaces as a typed refusal rather than a
raw 500, and it does not restate the list. That is the opposite posture from `42P10` in §5.4, which this
document argues must stay undecided.

**What the FK still cannot see: state.** Also verified — a transaction citing an intent left in `pending`
satisfies the constraint, because a foreign key checks presence and never a column's value. So the engine
holds *"this transaction carries the key of the intent it cites, in its own tenant"*, and it does **not** hold
*"the intent it cites had been dispatched"*. That second half is §2.3's resolution table plus the scan, and
§2.6 and the invariant table both say so in those words rather than in stronger ones.

**This is the fifth entry in the "cannot be retrofitted" list.** A transaction row written before `intent_id`
existed has no column for the intent to hang from, and backfilling one over live money means inventing an
intent for a call whose outcome nobody recorded. Same argument as 33a, 49 and 77, and the same wave: 1b, before
the first confirmed entry.

### 2.3 The state union and the resolution `Record` — `F11`/`T11`, closed

`T11` is the one `T`-defect with no closure column, no invariant, no code and no spec, and the corpus then
adopts its behaviour twice as its declared posture. The failure is concrete and routine: a renter abandons a
3DS challenge, resubmits the identical booking, derives the identical key, the insert takes `23505`, the
handler reads back a row in `requires_action` — a charge that never happened, writing zero ledger entries — and
returns it as success. The vehicle is handed over. Neither side of the three-way reconciliation shows anything,
because nothing moved anywhere.

```ts
export const INTENT_STATES = [
  'pending', 'dispatched', 'settled', 'refused', 'requires_action', 'abandoned', 'outcome_unknown',
] as const
export type IntentState = (typeof INTENT_STATES)[number]

export type IdempotentResolution =
  | { readonly kind: 'return-settled' }
  | { readonly kind: 'first-dispatch' }
  | { readonly kind: 'resume-dispatch' }
  | { readonly kind: 'refuse'; readonly code: ContoErrorCode }

export const INTENT_RESOLUTION: Record<IntentState, IdempotentResolution> = {
  settled:         { kind: 'return-settled' },
  refused:         { kind: 'return-settled' },     // a terminal decline IS the answer; re-calling re-declines
  dispatched:      { kind: 'resume-dispatch' },    // the provider key is still ours; §2.4 bounds it
  pending:         { kind: 'first-dispatch' },     // nothing in flight yet; §2.4 says why these are two
  requires_action: { kind: 'refuse', code: 'payment_requires_action' },
  abandoned:       { kind: 'refuse', code: 'movement_intent_abandoned' },
  outcome_unknown: { kind: 'refuse', code: 'movement_intent_outcome_unknown' },
}

/** The statement each dispatching resolution runs. Total, so a new resolution cannot
 *  be added without deciding what SQL it sends. */
export const DISPATCH_STATEMENTS: Record<'first-dispatch' | 'resume-dispatch', DispatchStatement>
```

**`payment_requires_action` is reused rather than replaced, and that is not a style choice.** The code already
exists in `09-errors-and-types.md` §6's `ContoErrorCode` union, and `F11`'s adversarial verdict called it *"a
name in a list, not a rule"* — a code with no stated trigger condition anywhere. This is that condition, so
the code stops being a name and invariant 67's collector, which fails on any code no test produces, now has a
throw site to reach. Minting a near-synonym beside it would have left the original exactly as inert as the
verdict found it and added a second error path for one condition, which is the `E6` defect this corpus refuses
by name. Only two genuinely new codes are minted here, `movement_intent_abandoned` and
`movement_intent_outcome_unknown`, because neither state exists in the corpus today.

Total over the union: a state added without a resolution is a compile error, which is the whole reason the
union is an `as const` array first and a type second — the same values-versus-types lesson
[`ai_audit_writer.ts:78-93`](packages/ai/src/services/ai_audit_writer.ts#L78-L93) records after a hand-written
copy of an outcome list drifted three long against a writer that produced five.

`outcome_unknown` is the state the corpus does not have and needs most. A driver call that timed out with no
answer, or a process that died between the call and any record of it, leaves an outcome nobody knows. The AI
action ledger states the posture for exactly this case and it is adopted verbatim in spirit
([`action_ledger.ts:76-79`](packages/ai/src/services/action_ledger.ts#L76-L79)): *"the process died mid-effect,
so whether the mutation landed is UNKNOWN. Re-running it could double it and reporting success could invent
one."* So it refuses, a human decides, and `conto.intents_outcome_unknown` is a doctor check at severity
`error` with **no threshold** — one row is a finding, because one row is one customer whose money is in a state
nobody can name. Its `spec` is
`tests/@guarantees/resilience/integration/resilience_conto_outcome_unknown_doctor.spec.ts`.

`abandoned` is what frees an occurrence. An operator, or the sweep past
`conto.movements.intentSweepStaleMs`, marks a `requires_action` or `pending` intent abandoned; the caller then
mints a **new** occurrence ref and gets a new key. That is the answer to the finding's *"the obvious host fix
reopens `T-idem`"*: a fresh identity per **attempt** re-opens it, a fresh identity per **abandonment**, recorded
and audited, does not.

**The oracle that encodes `T11` is amended in the same breath, or `T11` stays open in the only place that
would catch it.** `10-testing.md:84`'s green condition reads *"a real-race `23505` on idempotency | caught via
`isPgError` and resolved by reading the winning row — never surfaced as a raw Postgres error"*, and
`01-context-and-defects.md:241` repeats it as a declared posture. A chaos spec written to that condition
catches the `23505`, reads the winning row, surfaces no raw Postgres error, **passes** — and returns a
`requires_action` intent as a success, which is `T11` itself. Reading the winning row is half of the
resolution; the corpus states the half that was never in question and omits the half that is the defect. Both
lines are amended to end *"…and resolved by reading the winning row **and dispatching on its state through
`INTENT_RESOLUTION`**, never surfaced as a raw Postgres error, and never returned as success from a
non-terminal state."* `03` §1's code fence is patched in the same set, since §1.3 renames the method it still
declares as `idempotencyKey`. This document amends `04` §6.8 and `14` §2 for the wave decision in §5.1; there
is no reason the oracle gets a lighter touch than the wave table, and the asymmetry in the earlier draft is
exactly how a finding gets marked closed while the thing that would detect it stays green.

### 2.4 The provider-side key, and its retention per driver

`05` §H fixes the *local* floor at *"the longest retry window of the configured providers"* — 90 days, because
that is Stripe's redelivery window. That is about how long **they** may resend to us. It says nothing about how
long **they** will honour a key **we** send, and those two numbers differ by two orders of magnitude: Stripe
forgets an idempotency key after 24 hours. Past that, `resume-dispatch` is not idempotent at all; it is a
second charge with extra steps.

The driver declares it, because it is a property of the provider's API and no host can change it. **One
declaration, not three.** An earlier draft grew a `DRIVER_IDEMPOTENCY` here, a `SENIORITY_STAMP` in §4.2 and a
`MIN_RETRY_WINDOW_MS` in §6 — three parallel `Record<ProviderName, …>` totalities in the document that opens
by promising not to build a second list. They collapse into one, and it hangs off the thing invariants 4 and
81 already walk at boot:

```ts
/**
 * Facts about a provider's PROTOCOL, as opposed to what it can do. Not host-tunable:
 * the provider owns every number here, and declaring a longer one does not make it longer.
 */
export interface DriverProtocol {
  /** How our key reaches the provider on an outbound call. */
  readonly idempotencyTransport: 'native-option' | 'header' | 'none'
  /** How long the provider honours a key WE send. 0 means undeclared, and 0 is fail-closed. */
  readonly idempotencyRetentionMs: number
  /**
   * Whether an inbound event carries the provider's OWN timestamp. Three-valued and not
   * two, because two of the shipped mappers try for one and fall back to receipt time
   * per event — see §4.2. The per-event truth lives in `occurred_at_source`; this is
   * what the driver can offer at best.
   */
  readonly seniorityStamp: 'always' | 'best-effort' | 'never'
  /** The provider's own redelivery window, the floor invariant 39 compares against (§6). */
  readonly minRetryWindowMs: number
}
```

`DriverProtocol` is a **member of the driver declaration** — the same object whose capability `Record`
Invariant 4 makes total and whose boot cross-check invariant 81 already runs against
`ROLE_REQUIRED_CAPABILITIES`. It is not a fourth side-table keyed by `ProviderName`, because a side-table is
precisely the shape that lets a driver ship while its facts stay behind. A new driver that omits it does not
compile, for the same reason and through the same totality a missing capability does not compile.

**Why these are not capabilities, since that is the obvious objection.** A capability answers *can this driver
do X* and gates routing: Invariant 81 refuses the deploy when the `vendor` role is routed at a driver with no
`payout`. These four answer *how does this driver behave when it does X*, they gate no routing, and a wrong
value here does not make anything impossible — it makes a resume silently wrong. Folding them into
`ContoCapability` would put a duration into a boolean vocabulary. Folding them into the driver **object** beside
the capability record is the fold that was actually available, and it is the one taken.

The shipped values, and the one that is a declared blank rather than a number:

| Driver | `idempotencyTransport` | `idempotencyRetentionMs` | `seniorityStamp` | Source |
|---|---|---|---|---|
| Stripe | `'native-option'` | 24 h | `'always'` | the key is passed as a native option ([`stripe_driver.ts:188`](packages/billing/src/drivers/stripe/stripe_driver.ts#L188)); the neutral event's `createdAt` is `event.created` with **no fallback** ([`stripe_webhook_mapper.ts:13`](packages/billing/src/drivers/stripe/stripe_webhook_mapper.ts#L13)) |
| Paddle | `'header'` | **0** | `'best-effort'` | it sends an `Idempotency-Key` header ([`paddle_driver.ts:95`](packages/billing/src/drivers/paddle/paddle_driver.ts#L95)) with the docblock *"Paddle Billing dedupes POSTs carrying the same Idempotency-Key"* — and **no retention is documented anywhere I can cite**, so the number is 0. `createdAt` is `occurred_at ?? now` ([`paddle_mapper.ts:150`](packages/billing/src/drivers/paddle/paddle_mapper.ts#L150)) |
| Lemon Squeezy | `'none'` | 0 | `'best-effort'` | *"Lemon Squeezy's JSON:API has no idempotency-key header"* ([`lemon_squeezy_driver.ts:118`](packages/billing/src/drivers/lemon_squeezy/lemon_squeezy_driver.ts#L118)), so there is no transport at all. `createdAt` is `created_at ?? now` ([`lemon_squeezy_mapper.ts:132`](packages/billing/src/drivers/lemon_squeezy/lemon_squeezy_mapper.ts#L132)) |

**`0` is the fail-closed value, and its cost is stated rather than hidden.** A driver whose retention is
undeclared can never take the `resume-dispatch` branch: the resume is a conditional write, and
`provider_key_expires_at` for a zero-retention driver is already in the past by the time anything reads it. So
**two of the three shipped drivers lose the resume machinery entirely** and every retry against them becomes a
new intent under a new occurrence ref, which is slower and correct, rather than a resumed dispatch, which
would be faster and a second charge. Inventing a plausible Paddle number to keep the machinery reachable is
the one thing that must not happen here, and writing `0` is what makes the absence visible in the table
instead of invisible in a literal.

**And a shipped constant that can drift out of agreement with reality gets a check, or §5.4 is arguing against
itself.** `conto.webhook_arbiter_index_present` exists in this document precisely because a value we ship can
stop matching the world; Stripe's 24 hours is the same class of value and, unlike the arbiter, a wrong value
here is a **second charge** rather than a loud 500. So `conto.driver_protocol_review_due`, severity `warn`,
capability `null`, reads the `reviewed` / `nextReview` pair that `E3`'s guard-registry shape already
establishes for exactly this reason and reports any `DriverProtocol` past its six-month review date. It cannot
detect that Stripe changed the window — nothing on our side can, short of a probe Stripe does not offer — and
it does not pretend to. It detects that nobody has looked. Its `spec` is
`tests/@architecture/contracts/contracts_conto_driver_protocol_reviewed.spec.ts`.

#### The first dispatch and the resume are two statements, and conflating them bricks a driver

The resume is not an `if` in the service; it is the engine deciding. But **the first dispatch is a different
decision from a resume**, and the earlier draft's single `state IN ('pending','dispatched')` statement gated
both — which, combined with a zero-retention driver, meant that driver could never issue a first charge at
all. Verified on a live server: with `provider_key_expires_at` stamped at insert and a zero window, the
combined statement returns zero rows for a `pending` row that has never been dispatched. The driver is
bricked, and the refusal names the wrong cause.

```sql
-- First dispatch. Claims the right to call, once. No window predicate: there is no
-- provider key in flight yet, so there is nothing for a retention window to bound.
UPDATE billing_movement_intents
   SET attempts = attempts + 1, dispatched_at = now(), state = 'dispatched'
 WHERE id = ? AND tenant_id = ? AND state = 'pending' AND dispatched_at IS NULL
RETURNING id
```

```sql
-- Resume. Only ever reached from INTENT_RESOLUTION's 'resume-dispatch', and only for a
-- row that HAS been dispatched, so the provider key it would reuse is a real one.
UPDATE billing_movement_intents
   SET attempts = attempts + 1, dispatched_at = now()
 WHERE id = ? AND tenant_id = ? AND state = 'dispatched'
   AND dispatched_at IS NOT NULL
   AND provider_key_expires_at > now()
RETURNING id
```

Both were executed on PostgreSQL 16.14 against a zero-retention intent. The first-dispatch statement returned
one row on the first run and **zero on the second**, so the split does not cost the at-most-once property that
made the single statement attractive: `dispatched_at IS NULL` is the same check-and-transition-in-one-statement
shape, over a different column. The resume returned zero rows, correctly, and the refusal is now
`provider_idempotency_expired` on a path where that is the true reason.

**The two statements are two resolutions, and an earlier draft made them one resolution and a service `if`.**
That draft mapped both `pending` and `dispatched` to `resume-dispatch` and had the service branch on the state
again to pick the SQL. It reads like a small thing and it dissolves the compile tier invariant 109 rests on: with
both states resolving to one member, the total `Record` no longer determines which statement runs, so a state
added later that maps to `resume-dispatch` **compiles** while the branch that actually picks the SQL is not
updated, and nothing anywhere holds that branch. Totality over a `Record` whose value does not decide the
behaviour is totality over the wrong thing.

So `pending` resolves to `first-dispatch`, `dispatched` to `resume-dispatch`, and `DISPATCH_STATEMENTS` is
total over the two. The state union stays seven members. A new state now has to name which of the two
statements it dispatches, and a new *kind* of dispatch cannot be added without a statement for it, which is
the property the split was supposed to buy in the first place.

Zero rows **is** the refusal in both statements — fatal, zero driver calls — and the shape is the one already
shipped one file over, in `ProcessBillingEventJob.#claim`
([`process_billing_event_job.ts:145-165`](packages/billing/src/jobs/process_billing_event_job.ts#L145-L165)),
whose docblock states the reason better than a restatement would: *"the UPDATE both checks and transitions in
one statement, so the decision is race-free even under concurrent deliveries."* A `SELECT` then an `if` then an
`UPDATE` is the read-then-write this repo has already migrated away from twice.

`provider_key_expires_at` is stamped at **INSERT**, as `now() + idempotencyRetentionMs`, because the column is
`NOT NULL` and a pending row has no `dispatched_at` to anchor to. That makes the window slightly conservative
— it starts running before the call rather than at it — which is the correct direction for a bound whose only
failure mode is being too long.

### 2.5 Replay, and `SR3`'s mass correction, past the window

`tenant:conto:replay` and `tenant:conto:documents:correct` (`SR3`) both re-issue movements, and both will
routinely run days after the original — which is days after the provider forgot the key. Two postures, and the
second exists because the first alone would make the incident command unusable:

1. **Default: refused.** A replay that would reissue an intent past `provider_key_expires_at` stops, naming the
   intent and the expiry. Fail-closed.
2. **`--acknowledge-new-provider-key`.** The operator declares that a second call is intended, the command mints
   a **new occurrence ref** (`<intent-id>:correction:<correction-epoch>`) and therefore a new key on both sides,
   and the new intent records `supersedes_intent_id`. Nothing is resumed under an expired key; a new movement is
   made, deliberately, with its own audit row. That is `00-foundation.md` §5.11's rule — *"a relaxed
   fail-closed default carries a paired `acknowledge<X>` boolean and a doctor check"* — applied to the one
   command that will be run at three in the morning by someone who has not slept.

**The doctor check that §5.11 pairs with the flag, which the earlier draft cited the rule for and then did not
ship.** `conto.intents_superseded_under_acknowledgement`, severity `warn`, capability `ledger`: it counts
intents carrying a non-null `supersedes_intent_id` within `conto.movements.supersessionReviewWindowMs`, broken
down by tenant. A relaxed default that leaves no counted trace is a relaxed default nobody can audit after the
incident, and the flag's whole justification is that the operator's decision be **visible**, not merely
possible. `warn` and not `error` because a deliberate correction is legitimate; what an operator needs is the
number, not a refusal. Its `spec` is
`tests/@guarantees/behavior/integration/behavior_conto_supersession_doctor.spec.ts`.

The minted ref is `<intent-id>:correction:<correction-epoch>`, and it fits `CONTO_OCCURRENCE_REF_PATTERN`
(§1.2) by construction: a UUID, two literal colons, the word `correction` and an integer, all inside a charset
that admits `:` **because this command exists**. That is the reason the charset is declared in §1.2 rather than
left to whoever writes `assertOccurrenceRef` — a narrower alphabet chosen for tidiness would make the replay
command refuse its own ref, at three in the morning, on the one path where nobody has the patience to read a
regex.

### 2.6 What the engine holds here, and what it cannot

The engine holds, stated as the constraints that actually raise:

| The engine refuses | Raised by | SQLSTATE |
|---|---|---|
| A ledger transaction citing no intent, or an intent that is not its own key's, or another tenant's | the composite FK `(intent_id, tenant_id, idempotency_key)` (§2.2) | `23503` |
| Two intents on one key | unique `(tenant_id, idempotency_key)` on the intent | `23505` |
| Two transactions on one intent | `UNIQUE (intent_id)` on `billing_transactions` (§2.2) | `23505` |
| Two intents claiming one transaction | the partial unique `(transaction_id) WHERE transaction_id IS NOT NULL` | `23505` |
| A resume past the provider's key retention | the conditional `UPDATE` of §2.4 | zero rows |
| A first dispatch attempted twice | `dispatched_at IS NULL` in the first-dispatch `UPDATE` | zero rows |

**Which literal each row lands in, because the two zero-row rows do not go where the other four do.** The
repair round told every document contributing engine rows to name the proof fields it needs and to file an
ask with `23-the-invariant-ledger.md` if a field is missing; this document contributed six rows and filed
nothing, and the two at the bottom are literally the `expect: 'zero-rows'` question that ruling told 23 to
settle once. It has been settled, and against widening: the four SQLSTATE rows are
`DB_GUARANTEE_PROOFS` rows, and the two zero-row rows are `RLS_ISOLATION_PROOFS` rows, which is
`17-database-trust-model.md` §4.5's second literal.

The reason is `23`'s and it is short: `db-guarantee-mutation` injects a mutation and catches a SQLSTATE, so a
row whose expected outcome is *zero rows affected* is a row that harness cannot execute at all. Widening
`expect` would make the type admit rows its own floor gate has to skip. The fields these six rows need are
`kind`, `expect`, `object`, `proves` and `spec`, all of which exist; the four SQLSTATE rows carry
`object` as `{ catalogue: 'constraint', … }` for the two foreign keys and `{ catalogue: 'index', … }` for the
two unique indexes, per invariant 138's tagged union.

Every row was executed on a live PostgreSQL 16.14. The row that was **wrong** in the earlier draft is the
third: it attributed "two transactions on one intent" to the partial unique index on the *intent* table, which
holds the opposite direction — verified, two transaction rows citing one intent were accepted with that index
in place — so the `23505` it named could never have been raised. That is now a real constraint on the real
table rather than an attribution.

The engine does **not** hold three things, and the difference between the second and what a reader might take
from the list above is the whole of `F13`:

- **The ordering of the two commits.** Nothing in Postgres can make "commit the intent, then call Stripe"
  atomic with "commit the ledger", which is `04`'s own *"nothing here is atomic across providers"*.
- **That the intent was in `dispatched` when the transaction was written.** A foreign key checks presence, not
  a column's value — verified: a transaction citing a still-`pending` intent satisfies the composite FK. So
  *"the cited intent had actually authorised a call"* is service-layer, held by §2.3's resolution table and by
  the scan of §5 below, at tier `scan` and not tier `engine`.
- **That a driver call happened at all before the ledger row.** The FK fires when the **ledger row** is
  written, which is strictly after the driver call. Postgres cannot refuse a Stripe call. What the engine
  holds is *"no ledger transaction without a matching intent"*, which is a materially weaker and different
  statement from *"no outbound call without a committed intent"*, and invariant 108 now says the weaker one.

What the intent buys is that the crash leaves a **durable, typed, findable** record instead of nothing, and
that the retry meets a state rather than an absence. The chaos spec is at the real seam: commit the intent, let
the driver report success, kill the connection before the ledger `COMMIT`, re-run, and assert with a
**counter** that `charge` was invoked exactly once.

**The scan half, with the control fixture the earlier draft gave every other scan and not this one.**
`check-conto-driver-call-sites.mjs` asserts that every call into a driver's `charge` / `refund` / `payout` is
preceded, in the same function, by the first-dispatch `UPDATE … RETURNING` — dataflow across an `await`, which
this house has already written down as a shape a scan matches badly. So it ships with the fixtures that say
what it can and cannot see, in both directions: a fixture calling `driver.charge(…)` with no preceding claim
**must be flagged**; a fixture with the claim immediately above **must pass**; and a third fixture, where the
claim lives in a *caller* one method up, is a **declared false negative with its own assertion** — the scan is
asserted to miss it, so the day someone widens the scan the assertion goes red and the limit gets revisited
deliberately. A scan whose blind spot is itself pinned is worth more than a scan whose blind spot is a
sentence, and this is the invariant this document spends the most on, so it is the one that least deserves an
unfixtured detector.

---

## 3. `F28` · Determinism across the host boundary

### 3.1 Why the two existing mechanisms cannot see a coarse clock

Invariant 30's scan is *"scoped by module"*, and `N13` fixes that module list as `src/ledger/movements.ts` and
everything deriving keys — package source. Movement recipes are one of the seven host extension surfaces
(`04` §1) and `MovementKind` admits `(string & {})`, so a host recipe's derivation is host code in the host's
`app/`, which no scan of `packages/` will ever walk. `03` §1's claim that the audited set is *"a small closed
set"* is refuted by the open-outward rule two documents later.

Two mechanisms do reach a host recipe, and neither can see the failure. `U3` asserts *"that every host recipe
derives its key purely"* — but it is opt-in, nothing in `U1`, the boot checks or the operational checklist
makes it a condition of adoption. Invariant 70's hostile suite injects *"the one that returns something
different the second time with the same input"* — a same-instant repeat call. Both are blind to
`hash(bookingId + dayBucket)`, a key a host writes *to be safe across days*, which passes every same-instant
comparison and charges the customer twice when a 23:59 timeout retries at 00:00.

### 3.2 The banned sources, as data with one control fixture each

One list, three consumers — the module scan, the boot probe, and the probe's own self-test — because four
ad-hoc lists is the defect `SR2` single-sources away.

```ts
export const NONDETERMINISTIC_SOURCES = [
  { id: 'date-now',      global: 'Date.now',                fixture: 'return String(Date.now())' },
  { id: 'date-ctor',     global: 'Date',                    fixture: 'return new Date().toISOString()' },
  { id: 'math-random',   global: 'Math.random',             fixture: 'return String(Math.random())' },
  { id: 'random-uuid',   global: 'crypto.randomUUID',       fixture: 'return crypto.randomUUID()' },
  { id: 'random-bytes',  global: 'crypto.getRandomValues',  fixture: 'return String(crypto.getRandomValues(new Uint8Array(1))[0])' },
  { id: 'perf-now',      global: 'performance.now',         fixture: 'return String(performance.now())' },
  { id: 'hrtime',        global: 'process.hrtime.bigint',   fixture: 'return String(process.hrtime.bigint())' },
] as const satisfies readonly NondeterministicSource[]
```

Each `fixture` is a recipe body the probe's self-test registers and **must** flag. A source added to the list
without a fixture does not compile; a fixture the probe fails to catch is a red build. That is the
control-fixture rule applied per row rather than once per scan, which is what stops a list growing a member the
detector never learned to see — the failure
[`check-ai-invariant-5.mjs:18-38`](scripts/check-ai-invariant-5.mjs#L18-L38) documents three separate ways of
going inert.

### 3.3 The registration probe: count the touch, not just compare the output

At boot, for every recipe in the registry — shipped and host-registered alike — the probe calls
`probe.digestOfSample()` (§1.4's `RegisteredRecipe`, which is the whole reason that existential exists: `I` is
host-defined, so without a sample factory closed over at registration the probe holds a function it can never
invoke) under a ladder of substituted globals, and asserts two things:

- **No banned source was touched at all.** Each substituted global counts its own invocations, and a non-zero
  count is a refusal even when the digest happened not to change. **This is the primary check**, and the
  ordering here is deliberate: a recipe that reads the clock and does not use it today is a recipe that will
  use it in the edit after next, and by then it derives keys for live money.
- **The digest is identical across every pass.** Under the counter above this is nearly redundant — a digest
  cannot vary with a clock the recipe never read — and it is kept for the one case the counter misses, a
  recipe reaching a banned source through an alias or a captured reference the substitution did not intercept.
  It is a backstop, and calling it the primary check would be selling the weaker of the two.

  The ladder it advances the clock across is **eight numbers**, and the earlier draft's claim that they are
  *"derived from calendar boundaries rather than written as a number"* was false: 1 ms, 1 s, 1 min, 1 h and
  1 d are boundaries, and 8 d, 32 d and 400 d are chosen magnitudes picked to overshoot a week, a month and a
  year. Written as numbers, they get the treatment foundation §5.8 puts on every numeric bound — a
  `DEFAULT_*`/`MAX_*` pair in `src/constants.ts` with the `MAX_*` asserted through `assertBoundedInteger`:

  ```ts
  // src/constants.ts
  /** Not host-tunable: each step must overshoot a plausible bucket, and a host shortening one blinds the probe. */
  export const DEFAULT_CONTO_PROBE_CLOCK_STEPS_MS = [
    1, 1_000, 60_000, 3_600_000, 86_400_000, 691_200_000, 2_764_800_000, 34_560_000_000,
  ] as const
  export const MAX_CONTO_PROBE_CLOCK_STEP_MS = 34_560_000_000   // 400 days
  ```

  A day-bucketed key breaks on pass five, a month-bucketed key on pass seven, a year-bucketed key on pass
  eight. Two randomness passes run with distinct fixed sequences.

Failure is `movement_recipe_nondeterministic`, phase `config`, through `failContoConfig` (`E2`), naming the
recipe id and the source it touched. **Boot is the only tier this can live at**, and the reason is a property
of the signature rather than a preference: `businessDigest` is synchronous, so the substitution window is a
single synchronous span with nothing else running, which is true at boot and false on the request path. The
engine cannot hold it — Postgres never sees the derivation — and a scan cannot hold it, because the code is not
in our corpus. Tier 3, and the tiers above it are unavailable rather than skipped.

`conto.movements.recipeProbeBudgetMs` bounds the whole sweep as a `DEFAULT_*`/`MAX_*` pair asserted with
`assertBoundedInteger`. A recipe that cannot derive a digest inside it is refused too: derivation is a hash over
fields, and one that takes measurable time is doing something a pure function does not do.

### 3.4 What the probe cannot see

It substitutes globals. A recipe that reads the clock through a host-injected service, a database `now()`, or
an HTTP call is invisible to it, and the digest stays stable across every pass because the external source did
not move during boot. `U1` therefore also states the rule in words — a time-bucketed or externally-sourced key
is a contract violation — and the words are a procedure, not a control. The residual is bounded by the same
sweep that bounds everything else: two intents sharing a business digest under different occurrence refs
(§1.4) is exactly what a drifting key looks like from the outside, and that is a detection.

---

## 4. `F39` · Webhook ordering: seniority as a conditional write

### 4.1 The premise, corrected before it is designed against

The finding says ordering protection does not exist. It exists, it is documented, and it is insufficient — and
designing a second one instead of hardening this one is the duplication `D6` records as the corpus's own live
defect. What ships today
([`0002_create_billing_subscriptions_table.stub:11-14`](packages/billing/stubs/migrations/0002_create_billing_subscriptions_table.stub#L11-L14)):
*"`last_event_at` is the ordering guard: handlers reject events older than `last_event_at - 5s`. Providers
don't guarantee delivery order; without it a stale `subscription.updated` could revive a canceled
subscription."* The implementation is
[`billing_service.ts:382-395`](packages/billing/src/services/billing_service.ts#L382-L395).

Five things are wrong with it, and each is a separate fix:

1. **It is a read-then-write.** `BillingSubscription.find()` then a later `row.save()` — two concurrent workers
   both read the old row, both pass the check, both write. The guard has a race inside it.
2. **The five-second slack.** `eventAt < existing.lastEventAt.minus({ seconds: 5 })` applies any event up to
   five seconds older than the last. Staleness is not a range.
3. **The grain is wrong for half the write.** The check is per subscription row; `assignPlan` at
   [`:484`](packages/billing/src/services/billing_service.ts#L484) is per tenant, against
   `tenant_plans.tenant_id` as PRIMARY KEY, and it runs **before** `row.save()` at `:486` with no seniority
   check of its own. Two subscriptions on one tenant stomp each other unconditionally.
4. **The discard is a `logger.warn` and nothing counts it.** A silent guard is one nobody can prove fired.
5. **It covers subscriptions only.** Refunds, invoices and disputes have no ordering rule at all.

### 4.2 The seniority key, and the ingredient the corpus would have got wrong

`billing_processed_events` gains `occurred_at timestamptz NOT NULL` and
`occurred_at_source text NOT NULL CHECK (occurred_at_source IN ('provider','receipt'))`, and every
state-mutating target **in §4.5's enumerated set** gains `(last_event_at, last_event_id)`.

The second column is not decoration, and it is **per event** rather than per driver — which is the correction
that came out of reading the three mappers rather than assuming them. The neutral event's `createdAt` is
provider-stamped for Stripe unconditionally, while for the other two it *tries* for the provider's stamp and
falls back to receipt time on a per-delivery basis:
[`paddle_mapper.ts:150`](packages/billing/src/drivers/paddle/paddle_mapper.ts#L150) and
[`lemon_squeezy_mapper.ts:132`](packages/billing/src/drivers/lemon_squeezy/lemon_squeezy_mapper.ts#L132) both
end `?? Math.floor(Date.now() / 1000)`. A receipt stamp on an out-of-order delivery is *arrival* order, which
is precisely the order being defended against; treating it as seniority would make the guard confidently
wrong. So the driver declares where its stamp comes from — through `DriverProtocol.seniorityStamp` (§2.4),
**not** through a registry of its own. This was a second `Record<ProviderName, …>` in the earlier draft and it
is now one field on the declaration the boot check already walks; the values are in §2.4's table.

And the rule the comparison enforces: **a receipt-stamped event never supersedes a provider-stamped one** —
decided by the stored `occurred_at_source` of the two rows, not by the driver's declaration, because under a
`'best-effort'` driver two deliveries of the same subscription can differ in which stamp they got. The driver
field is what tells an operator to expect it; the column is what decides the comparison. For a delivery whose
source is `'receipt'` the seniority key degrades to at-most-once (which invariant 79 already holds) plus a
doctor row, and that limit is declared rather than papered over. It is also the strongest argument in the
corpus for a driver to fetch the canonical object rather than trust the delivery.

### 4.3 The conditional write, and the `NULL` trap

**It has to be an upsert, not an `UPDATE`, and that is the difference between a guard and a regression.** An
`UPDATE … WHERE … RETURNING` matches zero rows in **two** completely different situations: the event is
superseded, and the subscription does not exist yet. §4.5 classifies zero rows as superseded, so under an
`UPDATE`-only statement the **first event for every new subscription** would be classified stale, emit
`guard.conto_event_superseded`, return `200`, and never create the row — a regression over shipped behaviour,
announced by a guard whose dashboard reading is *working as designed*. The statement therefore carries the
creation:

```sql
INSERT INTO billing_subscriptions
       (provider, provider_subscription_id, status, plan_name,
        current_period_start, current_period_end, raw,
        last_event_at, last_event_id, last_event_source)
VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
ON CONFLICT (provider_subscription_id) DO UPDATE
   SET status               = excluded.status,
       plan_name            = excluded.plan_name,
       current_period_start = excluded.current_period_start,
       current_period_end   = excluded.current_period_end,
       raw                  = excluded.raw,
       last_event_at        = excluded.last_event_at,
       last_event_id        = excluded.last_event_id,
       last_event_source    = excluded.last_event_source,
       updated_at           = now()
 WHERE (billing_subscriptions.last_event_at, billing_subscriptions.last_event_id)
     < (excluded.last_event_at,              excluded.last_event_id)
   AND NOT (excluded.last_event_source = 'receipt'
            AND billing_subscriptions.last_event_source = 'provider')
RETURNING provider_subscription_id
```

Now zero rows means exactly one thing: superseded.

**Three things in that statement are repairs to a version of it that could not create the row it exists to
create**, and all three were found by running the earlier draft against the shipped table rather than against
the table the draft assumed.

**The arbiter is the primary key, not `(provider, provider_subscription_id)`.** The earlier draft used the
pair and asserted *"the unique index the stub already carries"*. The stub carries no such index:
[`0002_create_billing_subscriptions_table.stub`](packages/billing/stubs/migrations/0002_create_billing_subscriptions_table.stub)
makes `provider_subscription_id` the **primary key alone**, and there is no `(provider, …)` unique index
anywhere in the repo. Executed on 14.24 against the shipped shape, the pair arbiter is
`ERROR: there is no unique or exclusion constraint matching the ON CONFLICT specification`, SQLSTATE **`42P10`**
— the exact code §5.4 argues must stay undecided so that it reaches a human as a loud 500. So the fix for a
silent lost subscription would have been a 500 on every subscription webhook.

Adding the composite index is not the repair either, and the reason is this document's own §5. The primary key
would still refuse a second row for the same id before any composite arbiter could help, so making the pair
work means **dropping and rebuilding the primary key on a live table**, which is precisely the `MIG12` rekey
§5.3 costs at four artefacts and a multi-phase migration. Paying that to change a conflict target, in the
document that explains why you do not casually change a conflict target, would be the argument eating itself.
The stub's own docblock already says the natural key is `provider_subscription_id` and that `provider` records
which driver owns it.

**Which leaves one hole, and it gets a named refusal rather than a note.** With the id alone as the arbiter, an
event from a second provider carrying an id that some first provider already used would silently rebind the
subscription to the new provider. So `provider` is frozen after creation:

```sql
-- BEFORE UPDATE (row). The provider that created a subscription owns it for life.
CREATE TRIGGER billing_subscriptions_provider_frozen ...
  -- RAISE ... USING ERRCODE = 'P0001', CONSTRAINT = 'billing_subscriptions_provider_frozen'
```

An id collision across providers is then a refusal an operator sees, on a named constraint, instead of a
subscription quietly changing hands. It is not merely a `CHECK`, because a `CHECK` cannot see the old row.

**The column list carries every `NOT NULL` column that has no default.** The earlier draft listed six columns.
Stub `0002` declares `current_period_start`, `current_period_end` and `raw` `notNullable()` with no default, so
even with a working arbiter the first event for a new subscription failed
`null value in column "current_period_start" … violates not-null constraint`, **`23502`**, executed. Only the
SQLSTATE had changed; the row still did not get created. All three come off the same webhook payload the
mapper already parses.

**And `last_event_source` is on the target table, not only on `billing_processed_events`.** §4.2 states the
rule *"a receipt-stamped event never supersedes a provider-stamped one"* and says it is *"decided by the
stored `occurred_at_source` of the two rows"*. The earlier draft gave the target only
`(last_event_at, last_event_id)`, so the stored source was not there to decide with and the rule was stated
and not built. The third column and the second `WHERE` conjunct are that rule, literally: it vetoes a
receipt-stamped event over a provider-stamped row and constrains nothing else, because the rule is a veto and
not a precedence order. Its default is `'receipt'`, the weaker value, so rows written before the column
existed make no claim they cannot support.

> **Executed on PostgreSQL 14.24, the corpus floor**, against the shipped `0002` shape plus this document's
> stub, in a throwaway schema since dropped. Five cases, in order: the first event for a new subscription
> **created** it and returned one row; a newer event **applied** and returned one row; the stale redelivery of
> the first returned **zero rows** with the row left at the newer state; a *newer but receipt-stamped* event
> over a provider-stamped row returned **zero rows**, which is the §4.2 rule firing; and a second provider
> claiming the same id **raised** `billing_subscriptions_provider_frozen` rather than rebinding, with the row
> unchanged afterwards.

Row-value comparison is PostgreSQL 14 syntax and needs no floor raise. It gives a total order with a
**declared** tiebreak — lexicographic on `event_id` when two stamps are equal — instead of a five-second
tolerance, and the write and the check are one statement, so the race in §4.1 item 1 is gone.

**The tiebreak needs a collation or it is not a total order.** `last_event_id` is `text`, so a bare `<`
compares under the database collation. Verified: on a server whose `datcollate` is `en_US.utf8` — the common
default, and the collation of the demo database in this repo — the four ids `evt_A1`, `evt_a1`, `evt-A1`,
`evt_B1` order as `evt_a1 < evt-A1 < evt_A1 < evt_B1`, while under `COLLATE "C"` they order
`evt-A1 < evt_A1 < evt_B1 < evt_a1`. Two servers therefore resolve the same tie in opposite directions, and a
`REINDEX` after a libc upgrade can change which of two same-instant money events won. Since the column exists
*solely* for the tie case, that is not a corner. So the column is declared with its collation, and the
comparison inherits it (verified: `pg_attribute.attcollation` on that column resolves to `C`, and the row
comparison then orders under `C` without a per-query clause):

```sql
last_event_id text NOT NULL DEFAULT '' COLLATE "C"
```

The trap that would have shipped otherwise: a row comparison against a `NULL` yields `NULL`, not `TRUE`
(verified), so the very first event for a row would match nothing and be discarded forever. `last_event_at` is
therefore `NOT NULL DEFAULT '-infinity'::timestamptz` and `last_event_id` `NOT NULL DEFAULT ''` — with the
sentinels in place the same comparison returns `TRUE`, also verified. The existing column is already
`notNullable()` (stub `:65`), so the migration adds the sibling and the default rather than a backfill over
live rows. The sentinels are belt-and-braces beside the upsert: the upsert means a NULL row never exists to
compare against, and the defaults mean that if one ever does — a row inserted by a path this design does not
own — it loses to everything instead of winning against nothing.

### 4.4 The tenant-grain half, which is an ask to core

`tenant_plans` belongs to core (`configure.ts:78-98`, bundle `quotas`), and `QuotaService.assignPlan`
([`quota_service.ts:183-213`](packages/core/src/services/quota_service.ts#L183-L213)) is a read-then-write with
no seniority input at all. Conto writing seniority columns into a core table would be conto owning core's
schema, which is the same "two lists" defect in a new place.

**The ask, stated at its real size, because the earlier draft described a different and much smaller one.** It
is three changes in another package, not an additive field:

1. **A signature change**, which really is additive. `assignPlan`'s options bag gains
   `sourceEvent?: { at: DateTime; id: string }`, and the bag is already optional (`opts?: { source?, expiresAt? }`,
   verified at [`quota_service.ts:183-213`](packages/core/src/services/quota_service.ts#L183-L213)), so no
   caller changes. This is the only part that was ever `D7`-cheap.
2. **A core migration.** `tenant_plans` has `tenant_id` (PK), `plan_name`, `source`, `assigned_at`,
   `expires_at` and nothing else. "The write becomes conditional on the same tuple" needs two seniority
   columns on a **core** table, which is exactly what the paragraph above rejects as conto owning core's
   schema — so the columns are core's, added by core, in core's own stub, and conto only passes values into
   them.
3. **A rewrite of the write path.** `assignPlan` persists through `existing.save()`, a Lucid model write that
   cannot carry a `WHERE`. A conditional write means a raw `UPDATE … WHERE (last_event_at, last_event_id) < (?, ?)`
   — with the same `COLLATE "C"` pin as §4.3 — plus whatever the resolution-cache invalidation around
   `assignPlan` currently assumes about `save()` having run.

That is a conversation about core's schema and core's persistence layer, on core's release clock, and calling
it an options-bag field is how an ask gets agreed to in a meeting and discovered in a sprint. **Wave: it
belongs in wave 0** with `B2`'s per-tenant fold and `11`'s `migrationCapabilities`, because wave 0 is where
the conversations with core live — but wave 0 is graded `soft` with no migrations (`11` §6), and item 2 is a
migration, so if this lands as written wave 0's zero-migration property goes with it. §5.1 refuses exactly
that trade for the rekey; it is refused here too. **The core columns land in wave 1a**, alongside the rekey,
and wave 0 carries only the conversation.

**If core says no**, the declared alternative: conto stops calling `assignPlan` from the webhook path
altogether and writes its own entitlement grant (invariant 18's fold), leaving `tenant_plans` a projection
refreshed from the fold rather than a target two webhooks race for. That is more work and a better boundary; it
is the fallback rather than the default only because the fold does not exist until wave 2 and the stomp is
happening today.

**And until one of those lands, invariant 112 does not hold at the tenant grain, stated in the invariant itself
rather than here.** The subscription grain closes in wave 1a with §4.3's upsert. The tenant grain — which is
the live defect `F39` actually quotes, *"a tenant's plan is decided by whichever webhook arrived last"* —
closes in wave 1a **only if** core takes the ask, and in wave 2 otherwise. Writing invariant 112 unqualified at
tier `engine` while conceding two paragraphs earlier that the stomp is happening today is the shape of claim
this rebuild exists to remove. `CLOSURE-RECORD.md` gains a row for live defect 1 naming both the wave and the
condition, which is the other half of `F39`'s ask and was missing entirely.

### 4.5 A superseded event is recorded, never silent

`guard.conto_event_superseded` emits on every zero-row conditional write, with `dispatchPolicy: 'count-only'`
because a webhook endpoint is reachable by anyone who can guess a URL and a burst must not consume the
severity's dispatch budget for every tenant on the pod — the classification
[`ai_guard_registry.ts:51-63`](packages/ai/src/isthmus/ai_guard_registry.ts#L51-L63) exists for exactly this
shape. It **emits and does not throw**: nothing is refused to the caller, the provider correctly gets its
`200`, and re-delivering would not help. The precedent for a signal guard is `guard.ai_audit_chain_broken`
([`:795-810`](packages/ai/src/isthmus/ai_guard_registry.ts#L795-L810)), and it is cited because the registry's
own rule is that only a block trips a guard — this blocks an effect, it just does not block a response.

There is no `ContoErrorCode` for it, deliberately: nothing throws, and a code that no `throw` produces would
fail invariant 67's collector on the day it was added.

**Which write sites this covers, said as a list rather than as "every".** Invariant 112 is held partly by a scan
of the handler write sites, and a scan whose target set is *"every state-mutating write driven by an inbound
event"* has no closed corpus to count against — so the D2 anti-inert floor that every other scan in this
document carries is **not available here**, and that is declared rather than quietly skipped. What is
available is an enumerated set, which the scan checks in both directions: a write to a table in the set with
no conditional clause is flagged, and a table in the set with no write site at all is also flagged, because
the second is how a set goes stale.

| Target | Grain | Covered from |
|---|---|---|
| `billing_subscriptions` | `(provider, provider_subscription_id)` | wave 1a, §4.3 |
| `tenant_plans` | `tenant_id` | wave 1a **if** core takes §4.4's ask, wave 2 otherwise |
| `billing_provider_identities` | `(provider, external_id)` | wave 1b, when the table exists |
| `billing_commitments` | commitment id | wave 2 |

Refunds, invoices and disputes are **not** on this list and §4.1 item 5 is not closed by this document: they
write ledger transactions, which are append-only and defended by the movement key, so they have no
last-writer-wins state to reorder. If a later wave gives any of them mutable state, it gets a row here, and
the both-directions check is what makes the omission noisy rather than silent.

`conto.superseded_events_rate`, severity `warn`, capability `subscriptions`, counts
`guard.conto_event_superseded` emissions per provider per `conto.webhooks.supersessionRateWindowMs`, against
no threshold — it is a gauge for the operator, and a rate that jumps is the shape of a provider that started
redelivering or a clock that moved. It is defined here rather than only in the Honesty bound, where the
earlier draft left it as a name in a closing paragraph. Its `spec` is
`tests/@guarantees/behavior/integration/behavior_conto_superseded_rate_doctor.spec.ts`.

---

## 5. `F45` · The rekey, decided once, and how a live arbiter is swapped

### 5.1 The wave: **1a**, and `04` §6.8 and `14` §2 are patched to cite it

Three documents disagree: `04` §6.8 and `14` §2 place the `(provider, event_id)` rekey in wave 0, while
`11` §6's inventory says *"wave 0 is apparatus, 0 migrations"* and files `0044` under wave 1. The disagreement
is not cosmetic, because wave 0 is graded `soft` with no point of no return in both the sizing table and
`WAVE_GATES`, and that grading is false for a wave that swaps a primary key on a live table.

Decided: **wave 1a**, and the other two documents cite `11` §6 rather than restating it. Three reasons. `11`
§6 is the inventory, the stub already has an ordinal and is already counted, and the capability that owns the
table is `subscriptions`. Wave 0's zero-migration property is load-bearing for its `soft` grading, and buying
one repair by inverting a whole wave's reversibility is a bad trade. And 1a is where the per-provider webhook
route lands (`04` §6.8 puts `routing_state` there), so the rekey and the only code that needs it ship in the
same wave instead of a wave apart. Wave 0 declaring invariant 79 while wave 1a holds it is the corpus's normal
shape — `08`'s honesty bound already says every invariant from 6 onward *"describes behaviour that does not
exist yet."*

### 5.2 Four artefacts move, one is in Redis, and one is not an artefact at all

The finding names the `ON CONFLICT (event_id)` arbiter. There are more, and two of them are the ones a deploy
plan would miss:

| # | Artefact | Where |
|---|---|---|
| 1 | `ON CONFLICT (event_id) DO NOTHING` | [`billing_webhook_controller.ts:45`](packages/billing/src/controllers/billing_webhook_controller.ts#L45) |
| 2 | Six single-value lookups on the primary key | controller `:55`; job `:70`, `:115`, `:162`; `billing_service.ts:604`; `billing_replay.ts:36` |
| 3 | The claim's `WHERE event_id = ?` | [`process_billing_event_job.ts:150`](packages/billing/src/jobs/process_billing_event_job.ts#L150) |
| 4 | **The queue payload `{ eventId }`** | dispatched at controller `:81`, consumed at job `:40`. Jobs enqueued before the roll are sitting in Redis and are consumed **after** it |

Artefact 4 is why a two-phase code/migration dance is not enough. The job payload widens to
`{ provider?: string; eventId: string }` and the worker accepts both shapes for one full retention window
before `provider` becomes required — additive first, narrowing later, which is `D7` applied to a wire format
rather than to a type.

#### The one that is not an artefact: Lucid cannot express a composite primary key

An earlier draft filed *"the `.find()`-shaped model contract"* as a fifth artefact, one row among five. It is
not an artefact, and filing it as one is what let it look editable. **Lucid's `BaseModel.primaryKey` is a
single column name.** `find()` and `findOrFail()` take a single value, and `save()`, `delete()` and `refresh()`
all key off `$primaryKeyValue`. There is no composite form, so after the rekey `BillingProcessedEvent` cannot
express its own key, and this is the only consequence of the rekey that cannot be fixed by editing a query.

The two exits, and neither is free:

- **Keep `primaryKey = 'event_id'`.** The property is now non-unique, so `find(eventId)` returns whichever row
  Postgres hands back first. For a webhook ledger that is potentially **another provider's event** — which is
  defect `78`'s shape (`(provider, external_id)` resolution collapsed to `external_id` alone) reintroduced by
  the fix for defect `79`. This exit is refused.
- **Take `BillingProcessedEvent` off the Lucid access path for keyed reads.** The five keyed call sites in
  artefact 2 become `query().where('provider', p).where('event_id', e).first()`, which Lucid expresses
  perfectly well; only the `primaryKey`-derived conveniences go. `save()` on a loaded instance still works —
  Lucid builds its `WHERE` from `$primaryKeyValue`, so an instance loaded by a two-column query must be
  updated through a `query().where(…).update(…)` as well, or it writes against a non-unique predicate.
  `primaryKey` stays declared as `event_id` **with a docblock saying it is not unique and must not be used**,
  because Lucid requires the property to exist and a silently wrong one is worse than a loudly annotated one.

**This exit is taken**, and it is why artefact 2 is six call sites rather than a rename. It is also the reason
the composite-PK swap earns a phase of its own in §5.3 instead of riding along with the index build: the
migration is the cheap half.

### 5.3 `MIG12` · the rule for swapping a live unique arbiter

`11` §4's trap table gets a twelfth row, because `03` §4a already says *"additively: composite unique index,
backfill, then swap the primary key"* and that sentence is a sequence of **migrations**, not a sequence of
**deploys**, and the difference is the whole defect.

| Phase | Ships as | Content |
|---|---|---|
| 1 | migration `0044` | Build `(provider, event_id)` unique, `CONCURRENTLY`, **guarded on `pg_index.indisvalid` rather than on `IF NOT EXISTS`** — see below. `disableTransactions = true`, so `MIG7`'s idempotency rule applies to every statement. No backfill: `provider` is already `notNullable()` (stub `:24`) and `(provider, event_id)` is trivially unique while `event_id` alone is the key, so the build cannot fail on duplicates in this instance |
| 2 | **a separate deploy**, code only | The four artefacts of §5.2 and the model-contract exit above. Both arbiters are valid throughout: old instances resolve `(event_id)`, new instances resolve `(provider, event_id)` |
| 3 | `0052_swap_billing_processed_events_primary_key` (capability `subscriptions`), **a third deploy** | `ALTER COLUMN event_id SET NOT NULL` (a no-op, stated because a dropped PK is easy to assume drops it too), `DROP CONSTRAINT billing_processed_events_pkey`, `ADD CONSTRAINT … PRIMARY KEY USING INDEX billing_processed_events_provider_event_uq` |

**There is no fourth phase, and the earlier draft's was a phantom.** It read *"drop the old single-column
unique index"*. Verified on a live server: `DROP CONSTRAINT billing_processed_events_pkey` drops the
constraint's backing index with it, and the stub creates the key as `table.string('event_id').primary()` with
no separate single-column unique index anywhere — after phase 3 the only index on the table is the composite
one, now renamed to `billing_processed_events_pkey` by `ADD CONSTRAINT … USING INDEX` (Postgres says so in a
`NOTICE`). Phase 4 had nothing to drop. That matters beyond tidiness: the rule below was presented as *made
structural* by the split into two stubs, and a phantom fourth row is what made a three-step sequence look like
it instantiated a four-row rule.

The `SET NOT NULL` in phase 3 really is a no-op, and for the reason the earlier draft gave: verified,
`pg_attribute.attnotnull` on `event_id` stays `true` after `DROP CONSTRAINT … pkey`. It is written anyway
because "a dropped primary key drops the NOT NULL" is a belief people hold, and a one-line no-op is cheaper
than the migration that discovers otherwise.

**The rule, stated so it survives this instance:** *an additive index and the swap of the key it replaces are
two stubs in two deploys, never one, and the code that changes arbiter deploys strictly between them.*
Splitting `0044` into `0044` plus the phase-3 stub is what makes the rule structural rather than a note in a
runbook: two stubs cannot run in one deploy, and one stub cannot be made to.

#### `IF NOT EXISTS` is the wrong idempotency for `CONCURRENTLY`, and `MIG7` walks straight into it

`MIG7`'s rule is *"every conto migration setting `disableTransactions = true` is written idempotent
(`IF NOT EXISTS` on each object)"*, and its stated proof is *"a chaos spec that runs it twice and demands
convergence"*. Over `CREATE UNIQUE INDEX CONCURRENTLY` that combination is a trap, and it is the one this
document's own rule pushes it into.

Verified end to end on PostgreSQL 16.14: a `CONCURRENTLY` build that fails — duplicate rows, a deadlock, a
cancelled session — leaves a **persistent index bearing that exact name** with `indisvalid = false` and
`indisready = false`. Re-running `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS` then reports
`NOTICE: relation "…" already exists, skipping` and **exits successfully**, leaving `indisvalid` still false —
so `MIG7`'s convergence spec is green over a broken object. Three deploys later, phase 3's
`ADD CONSTRAINT … PRIMARY KEY USING INDEX` fails with `ERROR: index "…" is not valid`. The documented repair
for a partial failure is a no-op that preserves the thing it was supposed to repair.

So phase 1 is written against the catalog rather than against the name:

```ts
// Phase 1, in the stub's `up()`. Three statements, each sent on its own, because
// the second one cannot be sent from inside anything.
const invalid = await this.db.rawQuery(
  `SELECT 1 FROM pg_index i JOIN pg_class c ON c.oid = i.indexrelid
    WHERE c.relname = ? AND NOT i.indisvalid`,
  ['billing_processed_events_provider_event_uq']
)
if (invalid.rows.length > 0) {
  await this.db.rawQuery('DROP INDEX CONCURRENTLY billing_processed_events_provider_event_uq')
}
await this.db.rawQuery(
  `CREATE UNIQUE INDEX CONCURRENTLY IF NOT EXISTS billing_processed_events_provider_event_uq
     ON billing_processed_events (provider, event_id)`
)
```

**The decision goes in the migration, not in a `DO` block, and an earlier draft of this passage put it in one.**
`DROP INDEX CONCURRENTLY` cannot be executed from a function, and a `DO` block is a function. Executed
verbatim on PostgreSQL 14.24, the corpus floor, against a genuinely invalid index:
`ERROR: DROP INDEX CONCURRENTLY cannot be executed from a function`, SQLSTATE **`25001`**, with
`CONTEXT: SQL statement "DROP INDEX CONCURRENTLY …" / PL/pgSQL function inline_code_block`, and `indisvalid`
still `false` afterwards. So the repair for the failure mode this whole subsection is about failed on exactly
the path it was written for, and the parenthetical claiming *"the `DO` block is not a transaction block"* was
answering the wrong objection: the restriction is not about transaction blocks, it is about functions.

The plain statement, sent on its own, works: executed on 14.24 it dropped the invalid index, the rebuild
returned `indisvalid = true`, and the phase-3 promotion succeeded. Which is why the `IF EXISTS` test moves up
into TypeScript, where a conditional is free and every statement reaches the server as a top-level statement.
`disableTransactions = true` is still required, and still for the reason it always was: `CONCURRENTLY` of
either kind cannot run inside a transaction block.

**`MIG7`'s neighbourhood gets the qualifier, not just this stub.** The rule becomes: *idempotent means the
re-run converges on a **valid** object, and for anything built `CONCURRENTLY` that means an `indisvalid` check
and a drop-and-rebuild, never `IF NOT EXISTS` alone.* And `MIG7`'s convergence spec gains the case that
matters: run the migration, **fail the build deliberately** (a duplicate row, removed before the re-run), run
it again, and assert `indisvalid` — because a convergence spec over a healthy database is blind to the only
failure mode `CONCURRENTLY` has.

This is also what makes `conto.webhook_arbiter_index_present` (§5.4) worth anything. An invalid index is
present in `pg_index` while backing nothing, so a check that asks *whether the arbiter is backed by a live
unique index* must read the liveness flags, not merely `relname`. It reads
**`indisvalid AND indisready AND indislive`**, which is `23-the-invariant-ledger.md`'s predicate and not a
second one: 23 owns the index-liveness question and live-verified that `indisvalid` alone is *"right about the
symptom and wrong about the mechanism"*, since a unique index with `indisvalid = false` and
`indisready = true` still raises `23505` while `indisready = false` lets both rows land.

Phase 1's guard above keeps `indisvalid` alone, deliberately, and the two are not in conflict. Phase 1 is
asking *"will phase 3 refuse this index?"*, and phase 3 refuses on exactly that flag (`index "…" is not
valid`), so widening the migration's test would make it drop and rebuild indexes phase 3 would have accepted.
The doctor row is asking a different question, *"is this arbiter actually enforcing?"*, and that one needs all
three. One flag for the question it answers.

The roll window is affordable here for a reason worth writing down rather than assuming. During phase 2 an old
instance inserting under `ON CONFLICT (event_id)` would no-op against a row with the same id under a *different*
provider, losing that event. That window is empty in practice because a second provider does not carry money
until wave 7 (`04` §6.8), so the rekey ships years before the only configuration that makes the window real. If
that ordering ever changes, the roll needs a maintenance window and this paragraph is the thing that says so.

### 5.4 `42P10` stays undecided, and the precondition gets a check

The finding asks for `42P10` in `PG_ERROR_CODES`. **Rejected**, and the corpus's own posture is the reason:
*"anything else is rethrown, never swallowed."* A wrong `ON CONFLICT` arbiter is a deploy-ordering bug, which is
the exact class that must reach a human as a loud 500 rather than be absorbed by a narrower. A rethrown `42P10`
is a logged 500 and the provider retries for days against a roll of minutes; making it decided would trade a
noisy recoverable failure for a quiet one.

What it earns instead is detection **before** the first webhook rather than at it:
`conto.webhook_arbiter_index_present`, severity `error`, capability `null`, which asks `pg_index` whether the
arbiter the shipped controller names is backed by a live unique index — reading `indisvalid`, not merely the
index's name, for the reason §5.3 verified: a failed `CONCURRENTLY` build leaves an index that is present and
backs nothing. The doctor is observational — it reports and refuses nothing — and that is stated rather than
implied. The engine cannot hold this: Postgres has no way to know which arbiter our source will name next
deploy. Its `spec` is
`tests/@guarantees/resilience/integration/resilience_conto_arbiter_index_doctor.spec.ts`, and that spec is
written against an **invalid** index rather than a missing one, because a check that only ever meets a missing
index would pass on the day it mattered.

### 5.5 The pairing guard, and its control fixture

`check-conto-onconflict-arbiters.mjs`, registered in `scripts/check.mjs`, corpus from
`readTrackedFiles(root, { subject, dirs })` so an empty corpus throws
([`tracked-files.mjs:75-81`](scripts/lib/tracked-files.mjs#L75-L81)). It extracts every `ON CONFLICT (…)`
arbiter in conto source and asserts each column set is backed by a unique index the resolved stub inventory
creates. **Control fixture:** a source string carrying `ON CONFLICT (event_id) DO NOTHING` against a fixture
inventory declaring only `(provider, event_id)` — must be flagged; and the same source against an inventory
declaring both — must pass, so the detector is proven not to over-fire. It prints how many files it walked and
how many arbiters it found, and zero arbiters over a non-empty corpus is itself a failure, because a regex that
stopped matching and a codebase with no `ON CONFLICT` look identical from the outside.

**And the blind spot in "the resolved stub inventory", which is not this guard's fault and must not be papered
over.** `billing_processed_events` is created by the **pre-existing** stubs `0001`–`0006`, which belong to no
conto capability channel at all. A gate that walks capability stub source therefore cannot see the index those
stubs create — it can see `0044`'s composite index, which is in `subscriptions`, and it cannot see the
single-column primary key `0001`–`0006` created. So during phase 2, when both arbiters are legitimately valid,
the guard can confirm the new one and not the old one, and after phase 3 it confirms the only one that
remains. That is survivable here because the arbiter this document cares about is the composite one, but the
general hole is real and it is `17-database-trust-model.md`'s to decide (per the bundle's ownership ruling:
those tables are where `F7` and `F30` still live). This guard's inventory is therefore
`resolveCapabilities(c).stubs` **plus the six pre-existing stubs, listed explicitly**, and the list being
explicit is what makes a seventh pre-existing stub a red build rather than a silent gap.

Tier 4: it holds against code that ships through the build and is silent at runtime, which is precisely why
§5.4's doctor check exists beside it rather than instead of it.

---

## 6. `F44` · The purger's floor: the residual, stated precisely

Most of this finding does not survive contact with the layer beneath it. A post-purge redelivery re-derives the
same movement key (invariant 30, and now §1.3), the append-only `billing_transactions` is never purged, and the
second insert takes its `23505` — so the claimed duplicate charge that balances and hides until bank
reconciliation does not occur **for movements**. Dropping a provider from `configured` removes its route
entirely, so its redelivery `404`s rather than double-effecting.

Three things do survive, and the third is one this document **created**:

- **Invariant 39's comparison has no lower bound.** Retry windows are tier-D host policy, a `DEFAULT_*`/`MAX_*`
  pair, and `assertBoundedInteger` bounds only from above — so a host writing 7 days keeps invariant 39 green
  while the purger deletes keys the provider can still redeliver. Each shipped driver therefore declares
  `minRetryWindowMs` as a field on `DriverProtocol` (§2.4) — **not** a third `Record<ProviderName, …>`, which
  is what an earlier draft added — **not host-tunable** for the same reason, and invariant 39 compares against
  `max(host value, driver minimum)`.
- **Webhook effects that write no ledger transaction** — an entitlement grant, a document issued — have no
  derived key to fall back on. Those are exactly the writes §4.3 makes conditional on a seniority key, which
  makes a post-purge redelivery a recorded no-op rather than a second effect. The two findings close each
  other, which is why they are in one document.
- **The purger can now delete a row `tenant:conto:replay` still needs, and §2.5 made that sharper rather than
  moot.** The finding's second half asked for a purger that refuses to delete events still reachable by
  replay, and it was not addressed. It matters more after §2.5, not less: replay now mints a *new* occurrence
  ref past the provider window, so a replayable event whose intent row was purged replays as a **genuinely
  new movement** with no record of what it supersedes — `supersedes_intent_id` points at a row that no longer
  exists. So the purge predicate gains a floor of its own:

  ```sql
  DELETE FROM billing_movement_intents
   WHERE created_at < now() - ?::interval          -- the retention the host declared
     AND created_at < now() - ?::interval          -- max(host, driver minRetryWindowMs)
     AND state IN ('settled', 'refused', 'abandoned')
  ```

  The state clause is the part worth reading twice: `outcome_unknown` and `requires_action` are **never**
  purged on age, at any retention, because an unknown outcome does not become known by getting old and a row
  nobody has resolved is the one row an operator will come looking for. That makes the table's growth
  unbounded in exactly the case where unbounded growth is the correct behaviour, and
  `conto.intents_outcome_unknown` (§2.3, `error`, no threshold) is what keeps that from being a leak nobody
  notices.

  **The chaos spec the finding named, added:** purge at exactly the floor, redeliver the same
  `(provider, event_id)`, green condition **one total effect** — with the case run twice, once at the floor
  minus a second (nothing purged, the redelivery is a `23505`) and once at the floor plus a second (the row is
  gone, the redelivery is a new intent and the seniority write of §4.3 makes it a recorded no-op). One
  assertion at the boundary proves nothing about which side of it the behaviour changes on.

---

## New invariants

Placeholders `NEW-20-a` through `NEW-20-h`; the integration pass assigned them **107–114**, append-only under
`D7`.

| # | Invariant | Held by | Tier |
|---|---|---|---|
| 107 | **A movement key is composed by the library** from kind, contract version, occurrence ref and the recipe's business digest; a recipe never returns a key | `MovementRecipe<I extends OccurrenceCarrier>` + `composeMovementKey` as the only builder + unique `(tenant_id, idempotency_key)` on the intent and the transaction | compile + engine |
| 108 | **No ledger transaction exists without a committed intent carrying its own key, in its own tenant** — and, separately and more weakly, no driver call site issues a call without first claiming a dispatch | the composite FK `(intent_id, tenant_id, idempotency_key)` (`23503`) + `UNIQUE (intent_id)` | **engine** for the ledger half; **scan** for the call-site half, with `check-conto-driver-call-sites.mjs` and its three fixtures |
| 109 | **A `23505` idempotency race is resolved by state**, and no non-terminal state is returned as success | total `Record<IntentState, IdempotentResolution>` | compile |
| 110 | **A dispatched intent is resumed only inside its driver's declared provider-key retention**, and a first dispatch is claimed at most once | two conditional `UPDATE … RETURNING` statements (§2.4); zero rows is the refusal in both | engine |
| 111 | **Every registered recipe derives its digest identically under an advanced clock and stubbed randomness, and touches no banned source** | boot probe over `NONDETERMINISTIC_SOURCES` with per-source invocation counters, over `RegisteredRecipe.probe`, through `failContoConfig` | boot |
| 112 | **Every state-mutating write driven by an inbound event, in the enumerated set of §4.5, is conditional on a monotonic seniority key**, and a superseded event is a recorded no-op. **Not held at the tenant grain until §4.4's core ask lands (wave 1a) or the fold does (wave 2)** | row-value comparison inside the `INSERT … ON CONFLICT … DO UPDATE … WHERE … RETURNING` + `guard.conto_event_superseded` + a both-directions scan over the enumerated target set | engine, per grain, per wave |
| 113 | **A receipt-stamped event never supersedes a provider-stamped one** | the per-event `occurred_at_source` column, with its `CHECK`, inside the comparison — **not** the driver's declaration, which is `'best-effort'` for two of three shipped drivers and so cannot decide a single delivery. `DriverProtocol.seniorityStamp` declares the expectation; the column decides the write | engine |
| 114 | **An additive unique index and the swap of the key it replaces are two stubs in two deploys**, and no source names an arbiter the resolved inventory does not back with a **valid** index | `check-conto-onconflict-arbiters.mjs` with its control fixture + `conto.webhook_arbiter_index_present` reading `indisvalid` | scan + observation |

**Invariant 108 was relabelled, and the relabel is the honest half of `F13`.** An earlier draft carried it at
tier `engine` under the sentence *"no outbound provider call is issued without a committed intent"*. Postgres
cannot refuse a Stripe call: the foreign key fires when the **ledger row** is written, which is strictly after
the driver call. So the engine holds the narrower statement about ledger rows — strengthened, since the
composite FK now also pins *which* intent and *which* tenant — and the flagship statement about outbound calls
is held by a scan whose blind spot is pinned by its own fixture (§2.6). A reader closing `F13` off this table
now closes it against what the mechanisms do.

Invariant 108 joins the six that cannot be retrofitted: a transaction row written before `intent_id` existed has
no column for the intent to hang from, and inventing one after the fact means guessing which call it belonged
to.

## Fail postures

| Path | Posture | Why |
|---|---|---|
| A movement input with no occurrence ref | **closed** | `movement_occurrence_missing`. There is no default, because every default that is not a constant is a clock or a random |
| A ledger transaction citing no intent, the wrong intent, or another tenant's | **closed**, by `23503` | the composite FK checks that the transaction's own key equals the cited intent's. Verified on a live server |
| Two transactions on one intent | **closed**, by `23505` | `UNIQUE (intent_id)` on `billing_transactions`. Not the intent table's partial index, which holds the other direction |
| An **outbound call** with no committed intent | **scan only, and this row is the honest one** | Postgres cannot refuse a Stripe call: the FK fires when the ledger row is written, after the call. Held by `check-conto-driver-call-sites.mjs`, whose blind spot is pinned by a fixture asserting it |
| Resolving a race onto `requires_action` | **closed** | `payment_requires_action` — the existing code, now with a throw site. `T11`: a charge that never happened is not a success |
| Resolving a race onto `pending` | **resumed as a first dispatch** | `pending` means nothing was sent yet, so the first-dispatch statement claims it; a second claim gets zero rows |
| Resolving a race onto `outcome_unknown` | **closed**, and paged | re-running could double it, reporting success could invent it; a human decides |
| Resume past the provider's key retention, or against a driver whose retention is undeclared | **closed** | `provider_idempotency_expired`, zero driver calls. The window is the provider's, not ours, and an undeclared window is zero |
| Replay or `SR3` correction past that retention | **closed by default**, openable with `--acknowledge-new-provider-key` and a new occurrence ref | the incident command must remain usable, visibly |
| A recipe that touches a banned source | **closed at boot** | `movement_recipe_nondeterministic`; the deploy does not come up |
| A superseded inbound event | **recorded no-op** | nothing is refused to the caller, the provider gets its `200`, and `guard.conto_event_superseded` counts it |
| A delivery whose `occurred_at_source` is `'receipt'` | **at-most-once only, declared, per event** | seniority degrades to invariant 79 plus a doctor row rather than pretending arrival order is event order. Per event, because two of three drivers fall back per delivery rather than always |
| Two intents sharing a digest under different occurrence refs | **observed** | a `warn` doctor row. Both shapes are legal; calling it prevention would be false |

## What this does not buy you

**It does not make the movement atomic with the provider.** There is no two-phase commit with Stripe and there
will not be one. The intent converts a crash from an absence into a durable typed record, so the retry meets a
state instead of nothing — that is the entire claim, and anyone reading it as "the double charge is impossible"
has read one word too many.

**It does not verify the host's occurrence identity.** The library holds the mapping from occurrence to key and
the engine holds the uniqueness of the key. Whether the host handed two distinct business events two distinct
refs is the host's property, detected at best.

**The probe substitutes globals.** A recipe reading the clock through an injected service, a `SELECT now()` or
an HTTP call passes every pass.

**Seniority is only as good as the stamp, and the stamp varies per delivery.** Two of the three shipped
mappers fall back to receipt time when the provider's own timestamp is absent, so a subscription can have one
provider-stamped event and one receipt-stamped one; for the receipt-stamped delivery the whole of §4 degrades
to at-most-once, which the corpus already had. The declaration in `DriverProtocol` is `'best-effort'` for both
of them and that word is doing real work: it means *sometimes*, and no aggregate over the driver can tell you
which time.

**It does not converge the usage rail.** `billing_usage_events` keeps its own intent table, its own
`'pending' | 'sent' | 'failed'` and its own idempotency key after this lands. That is two mechanisms for one
concern, declared in §2.1 as a wave-3 debt with the reason it is not folded now, rather than dissolved in a
sentence saying the rail "becomes a consumer of" this one.

**Two of the three shipped drivers cannot resume a dispatch.** Paddle's provider-key retention is undocumented
and Lemon Squeezy sends no key at all, so both declare `0` and every retry against them is a new intent under
a new occurrence ref. That is correct and it is slower, and it is a property of what those providers publish
rather than of this design.

**Invariant 112 does not hold at the tenant grain yet.** §4.4's stomp is happening today and closes in wave 1a
only if core takes an ask that includes a migration on core's table, and in wave 2 otherwise.

## Blast radius

Invariant 108 reaches every movement in the system, because `intent_id NOT NULL` is on `billing_transactions` and
every recipe writes one. Getting it wrong in wave 1b is not a bug to fix forward: it is `03`'s point of no
return, and the column cannot be added after the first confirmed entry without inventing history. The
composite FK widens that: `billing_transactions` must carry `idempotency_key` and `tenant_id` in the same row
as `intent_id`, which it does, and `billing_movement_intents` must carry the three-column unique that the FK
references — so the two tables' shapes are now coupled and neither can be altered alone.

`assertOccurrenceRef` is a **new public entry**, and under `D8` that is the expensive kind of change: a
`./ledger` subpath in `exports` **and** `typesVersions`, an entry in invariant 63's closure `Record`, the
api-extractor golden, and the per-entry child-process spec. Three gates at once, which is why `07`'s sizing
puts a public entry at `L`. It is also a **one-way door** in the sense that matters: once a host imports it,
the brand's minting surface is public API and the charset in `CONTO_OCCURRENCE_REF_PATTERN` becomes a
compatibility promise — narrowing it later breaks host code that was compiling.

The composition change in §1.3 is the widest *authoring* radius: every recipe in the library and every recipe a
host has written changes its method name and its return meaning. That is deliberate — a rename is a compile
error and a silent semantic change is not — and it is affordable only while the package is `Experimental` and
`MovementRecipe` does not exist on disk. After the first host ships a recipe, this becomes a deprecation with a
date, and the window closes at wave 1b.

The rekey's radius is four artefacts plus a model-contract change across three deploys, and phase 3 landing
before phase 2 has fully rolled gives every un-rolled instance a `42P10` on the webhook route. That is the
loudest failure in this document and the only one whose blast radius is measured in minutes rather than in
rows. The quiet one beside it is phase 1 failing its `CONCURRENTLY` build and being "repaired" by a re-run
that skips: nothing goes red for three deploys, and then phase 3 refuses. That is why phase 1 reads
`indisvalid` rather than a name.

**The migration stubs this document adds, by basename and capability, with no ordinals.** Global ordinals are
assigned by the integrator against `11` §6's inventory — this document deliberately invents none, because
`MIG5` makes a renamed basename re-create a live table and a guessed ordinal is how a basename gets renamed:

| Basename | Capability | Wave |
|---|---|---|
| `0045_create_billing_movement_intents_table` | `ledger` | 1b |
| `0046_add_intent_id_to_billing_transactions` (the column, `UNIQUE (intent_id)` and the composite FK, together — a column with the constraint still open is not a constraint) | `ledger` | 1b |
| `0050_add_occurred_at_to_billing_processed_events` (`occurred_at`, `occurred_at_source`) | `subscriptions` | 1a |
| `0051_add_seniority_to_billing_subscriptions` (`last_event_id` with its `COLLATE "C"`, `last_event_source` with its `CHECK`, the `last_event_at` default, and the `billing_subscriptions_provider_frozen` trigger of §4.3) | `subscriptions` | 1a |
| `0052_swap_billing_processed_events_primary_key` (§5.3 phase 3) | `subscriptions` | 1a |

Five stubs. The pinned `<!-- count:migration-stubs -->` total in `11` §6 and the per-profile file counts
beneath it are **the integrator's to recompute**, not this document's to predict: five sibling documents add
stubs against the same block concurrently, so any number written here is a number that cannot be right. An
earlier draft wrote one. The seniority columns on `tenant_plans` are **not** in this list: they are core's
table and core's stub (§4.4).

## Honesty bound

**The intent proves a call was authorised, never that it happened.** `dispatched` means we asked; only the
provider knows whether it heard. The three-way reconciliation of `05` §A is still what settles it, and
`00-foundation.md` §6 already says reconciliation *"detects a discrepancy; it does not decide who is right."*

**`outcome_unknown` is not a failure mode this design removes — it is one it names.** Every distributed money
system has that state; the difference between this one and the corpus as written is that here it has a column,
a doctor row at severity `error` with no threshold, and a refusal, instead of being resolved by reading a row
and hoping.

**The purity probe is a boot check, and a boot check holds against a deploy, not against a runtime edit.** A
host that hot-patches a recipe after boot gets no second probe, and there is no mechanism here that would give
it one.

**`conto.duplicate_occurrence_suspects` and `conto.superseded_events_rate` are gauges an operator reads, not
gates that stop anything.** They exist because the two failures they watch are silent by construction, and a
silent failure with a number beside it is the most this layer can honestly offer. Both are defined in the body
— §1.4 and §4.5 — with their thresholds and their `spec` paths, because a check that exists only as a name in
a closing paragraph is a check nobody will ever write.

**Every PostgreSQL claim in this document was executed against a live server before it was written.** The
server was PostgreSQL **16.14** with `datcollate = en_US.utf8`, and the corpus's declared floor is **14** —
which nothing in this repo enforces and against which CI has never run (`N8`). Everything relied on here is
PG-14-era behaviour: row-value comparison, NULLs distinct in a unique index, `char(n)` blank-padding and
`22001`, `INSERT … ON CONFLICT … DO UPDATE … WHERE`, composite foreign keys, `indisvalid` after a failed
`CONCURRENTLY` build, and `ADD CONSTRAINT … PRIMARY KEY USING INDEX`. Nothing here uses `MERGE` (15),
`NULLS NOT DISTINCT` (15) or `security_invoker` (15). But *verified on 16* is not *verified on 14*, and the
distance between them is exactly the gap `N8` names, so that is what this bound says rather than the stronger
thing it would be nicer to say.

**Six doctor checks and one guard are a lot to add to a corpus that has fifteen.** `conto.intents_outcome_unknown`,
`conto.duplicate_occurrence_suspects`, `conto.webhook_arbiter_index_present`,
`conto.superseded_events_rate`, `conto.driver_protocol_review_due` and
`conto.intents_superseded_under_acknowledgement`, plus `guard.conto_event_superseded` and
`guard.conto_occurrence_ref_invalid`. Two of them exist because a rule in `00-foundation.md` demands them
(§5.11's acknowledge pairing, `E3`'s review dates) and four because the failure they watch is otherwise
invisible. Each names its `spec` path, which is the binding `23-the-invariant-ledger.md` owns; none of them
refuses anything, and a reader who counts six new observations and no new refusals has counted correctly.
