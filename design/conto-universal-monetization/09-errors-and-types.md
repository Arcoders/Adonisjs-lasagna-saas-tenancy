# 09 Errors and types: nothing silenced, nothing untyped

> **Source:** P1 §8 L1260–1293 · P2 §21 `E1`–`E7` L454–570 · P2 §22 `TS1`–`TS5` L571–649

Doctrine D4 says *"no error is silenced"* and leant on a guard that **does not look at billing**. This closes
it with mechanism instead of intention. Everything here lands in **wave 0**, before there is any money code to
retrofit — which is what makes it affordable.

---

## Part one: errors

### `E1` · Three total `Record`s over `ContoErrorCode`, not two

The plan asked for two. The third — and the one that does not exist today — is what makes D4 checkable.

| Map | What it forces | State today |
|---|---|---|
| `HTTP_STATUS: Record<ContoErrorCode, number>` | a code without a status does not compile | **does not exist**: the status is set case by case by the Stripe mapper |
| `RETRYABILITY: Record<ContoErrorCode, boolean>` | a code without a classification does not compile | **a hand-maintained `Set` of 16 out of 23** (`N1`) |
| `GUARD_BINDING: Record<ContoErrorCode, GuardId or null>` | which guard counts each code, or `null` **with a written reason** | does not exist |

The third one turns D4 into something checkable: a new code has to say **who counts it**, and `null` is a
valid answer only with its reason, exactly like the allowlist. Codes are **append-only**: added, never
renumbered, never reused.

Codes this design introduces: `double_entry_imbalance`, `double_entry_insufficient_legs`, `currency_mixed`,
`currency_unknown`, `insufficient_funds`, `overdraft_prevented`, `insufficient_available_funds`,
`payout_exceeds_available`, `escrow_insufficient`, `escrow_release_scope_invalid`, `commission_exceeds_total`,
`commission_currency_invalid`, `idempotency_conflict_parameters`, `movement_recipe_unknown`,
`rate_model_unknown`, `price_unknown`, `country_price_missing`, `tax_decision_missing`,
`tax_decision_invalid`, `document_immutable`, `sequence_exhausted`, `ledger_chain_broken`,
`balance_negative_external`, `account_not_found`, `contract_version_unsupported`,
`proration_window_invalid`, `discount_stacking_invalid`, `settlement_not_final`, `payment_requires_action`,
`document_artifact_missing`, `preview_cannot_persist`, `fiscal_identity_invalid`,
`provider_credit_balance_nonzero`, plus `document_placement_unsupported`,
`capability_migrations_missing` and `capability_migrations_orphaned`.

And five more that provider plurality introduces (`04-extension-and-adoption.md` `U5`), each earning its row
in the three `Record`s and its test under invariant 67: `provider_not_configured` (routing names a provider
absent from `configured`), `provider_capability_missing` (a routed role's provider cannot do what the role
requires), `provider_identity_ambiguous` (a `(tenant, role)` with zero or two primaries),
`provider_mismatch` (a lookup resolved an identity belonging to a different provider than the verified
event) and `webhook_event_id_missing` (an event with no id, which has no idempotency and is refused rather
than stored under `''`).

A **bidirectional spec** ties the union to the published table — which does not exist today and already let
`currency_mismatch` through (`N9`, live defect 4).

### `E2` · One funnel for configuration refusal

Traced from [`ai/src/validate_config.ts:131-146`](packages/ai/src/validate_config.ts#L131-L146): a
`fail(message): never` that emits `guard.conto_config_invalid` and throws, plus its public face
`failContoConfig` for the provider, which needs the container and cannot live in the pure validator. **Zero
validation `throw`s outside the funnel**, with its scan. Conto has no `validate_config.ts` today.

### `E3` · The guard registry, and the four-step act

Shape copied from `AI_GUARD_REGISTRY`: `id: 'guard.conto_<name>'`, `pillar`, `bugClass`, `failMode`, `phase`
(`'config'` aborts the deploy, `'runtime'` is per request), `event`, `severity`, `evidence` (mandatory,
non-empty), `guardFile`, `reviewed`, `nextReview` (six-month review). The union of ids derives from the
literal with `as const satisfies`. The mandatory `conto_` segment makes collision with the kernel registry
structurally impossible.

**Adding a guard is a fixed four-step act** and the spec demands all four: (1) the literal entry in the
registry, (2) `emitContoGuardEvent` **before** the throw, (3) a behavioural emission recipe in the matrix
spec, (4) `no_silent_conto_guard` stays green.

And the **thinness discipline**, which is half the value: an entry exists only for a guard that exists in
source and refuses input, with real evidence. Re-emitting a refusal another rail already counted **doubles the
number an operator alerts on**, which is worse than not emitting.

### `E4` · An allowlist with an actionable reason

`no_silent_conto_guard_allowlist.ts`, traced from `AI_NO_SILENT_GUARD_ALLOWLIST`: each entry is
`{ path, why }` with a `why` that is **a paragraph, not a line**, explaining why that refusal is not a new
guard. And the property that makes it useful: **an obsolete entry — a path that no longer exists, or one with
no refusal site inside — breaks the spec**, so invisible debt cannot accumulate.

### `E5` · `check-no-silent-catch` extended to conto, with two hardenings

Today it is a list of **eleven core files** (`SCOPED_FILES`) because *"a global ban is infeasible (55
`catch {` in 29 core files predate this)"*. Conto enters with its own list: `src/money/`, `src/ledger/`,
`src/pricing/`, `src/discounts/`, `src/documents/`, `src/marketplace/`, `src/payment_methods/`. With two
hardenings, because core's detector is **deliberately permissive** and in money that inverts:

1. **Promise `.catch(` is excluded on purpose.** Its own `--self-test` includes `foo().catch(() => undefined)`
   as a case that must **not** be flagged. In a money package, `requestPayout().catch(() => {})` is exactly the
   hole. Conto's variant flags a `.catch()` whose handler does not log, does not emit and does not rethrow
   (invariant 76).
2. **`\bthrow\b` anywhere in the body counts as handled**, so a comment containing the word "throw" disarms
   the detector. Core accepts that as *"the safe direction"*; in money the safe direction is the opposite, so
   rethrow detection is syntactic.

With its `--self-test` carrying core's eight controls plus the two new ones, and its count of files scanned on
the last line.

**Two things this scan does not cost, worth saying because they look expensive:** the twenty-character minimum
for a reason **is already imposed by core's detector** — `/silent-catch-ok:\s*\S.{19,}/`, a `\S` plus nineteen
— so `// silent-catch-ok: ok` does not pass today and nothing needs inventing; and the scope is **modules that
do not exist yet**, so the scan is **born green** and there is never a debt migration to pay. Provider drivers,
with their legitimate `catch`es, stay outside by design.

**And a hardening of form, not of regex:** in money modules the exception **does not live inline**. It goes to
`no_silent_conto_catch_allowlist.ts` with the property that makes the guard allowlist useful — **an obsolete
entry breaks the spec** — because twenty characters of inline reason are satisfied by twenty characters of
nothing, and a reviewed list is not.

### `E6` · No money function returns `null` to mean "failed"

Either it returns the value, or it throws a `ContoException` with its code. No `null`/`undefined` as an error
signal, and no `Result` types: introducing them alongside the exceptions the package already uses creates
**two error paths** that diverge, which is the same underlying defect as "two things measuring the same
thing". `null` is reserved for *legitimate absence* — there is no policy, there is no vendor identity — and
those cases are typed `T | null` in the signature, never as an exception.

### `E7` · Fail posture per path, written in a table

| Path | Posture | Why |
|---|---|---|
| Webhook signature verification | **closed** | an unverified event is not acted on |
| Quota reserve / budget gate | **closed** | already is; spending without measuring is the worst failure |
| `settle` (releasing the hold) | **open** | already is; hanging a stream off a network is worse |
| Recording usage in the ledger | **at-most-once at the seam**, closed in the sweep | `N5`: the caller swallows |
| Entry write | **closed** | an entry that could not be written is not invented |
| Host tax resolver | **closed** | no decision, no document |
| Host policy resolver | **closed** | no commission, no split |
| Document renderer | **closed** | no artifact, no delivery — never half of one |
| Telemetry and metrics | **open** | and they carry neither money nor identity |

**Two runbook entries that fall out of counting the waves.** The first: *"between a wave and its RLS
milestone, no administration tool touches `backoffice` without `tenant_id` in the GUC"* — with the warning
that RLS does **not** protect against a role with `BYPASSRLS` or `SUPERUSER`, so the real control over an
operations `psql` is the connection role, not the policy. The second was already there: *"the money is
wrong"*, with its order — freeze outbound, photograph, reconcile three ways, and **never correct a balance by
hand**.

Plus the **exit-code table** for the commands, published in the runbook and tied by a bidirectional spec: zero
**only** if everything went well, and a partial failure **does not** exit zero. This house has already seen a
green run exit 1; the inverse is worse, because CI takes it as good.

**And two observability decisions that are not a throughput panel.** What an operator needs at three in the
morning is **total unreconciled value** and **the age of the oldest unreconciled transaction** — the second is
what detects a process that stopped running. Both as gauges, computed off the scrape path and cached. Plus the
**outbound kill switch** (`05` §R). And `balance_negative_external` is not a refusal, it is a flagged state;
while `ledger_drift` stops being a normal operational error — with the single writer and the sealing, drift
becomes unreachable, and the code remains as a **tampering** alarm, which is paged, not retried.

**And the two sister gates of invariant 67:** every `ContoErrorCode` produced by at least one test, and **every
guard emitted by at least one test** (behavioural emission matrix, traced from AI's). The first stops coverage
being bought with happy paths; the second stops a guard that exists and has never fired.

---

## Part two: types

Already in the root `tsconfig.json` and inherited: `strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `declaration` + `declarationMap`, `module`/`moduleResolution: NodeNext`. That is
already more than most repos carry. What is missing is what a money package needs.

### `TS1` · `useUnknownInCatchVariables: true`, in conto's own `tsconfig.json`

The root sets it to **`false`**, so today `catch (e)` gives `any`. Defect **T10** is literally *catching the
`23505` idempotency violation*, and with `any` this compiles:

```ts
try { await trx.insert(row) } catch (e) { if (e.code === '23505') return existing }  // e is `any`
```

If `e` arrives as a string, `e.code` is `undefined` and **the retry inserts a second charge**. Conto raises it
to `true` in its own config — a per-package override, so the rest of the repo is untouched — and adds **the
only permitted narrower**:

```ts
/** The ONLY bridge from `unknown` to a Postgres error. Every money catch goes through here. */
export function isPgError(e: unknown): e is { readonly code: string; readonly constraint?: string }
```

with its scan: in money modules, no property is read off a `catch` variable without passing a type predicate
(invariant 75). This is risk `R8` — it turns existing conto `catch`es red — and that is the objective, which
is why it lands in wave 0 before there is money code to fix.

### `TS2` · `noImplicitOverride` and `noFallthroughCasesInSwitch`

The root leaves `noImplicitOverride` out deliberately — *"it would leak into transitively-imported shared
files"* — so it goes in conto's config, where it does not leak. `noFallthroughCasesInSwitch` accompanies the
exhaustive-`switch` discipline: money `switch`es are total and end in `assertNever`, and a `case` falling
through to the next is an entry written twice.

**Declared out, with its reason:** `noPropertyAccessFromIndexSignature` — Lucid rows and provider payloads are
index-signature-shaped by nature, and enabling it produces noise without catching a money defect.

### `TS3` · `no-explicit-any` and `no-non-null-assertion` by file list

The mould exists and is exact: `eslint.config.js` already carries a block with **twenty-three core files**,
with the comment explaining why — *"a repo-wide ban would break existing code, so it is LOCAL to these
files"*. Conto adds its block with the money modules. An `any` in the pricing engine and a `!` on a balance are
the two cheapest ways to lose a cent per transaction.

### `TS4` · Zero `as` in money paths, with a lexical backstop spec

The corpus already caught three assertions that annul checking: `as Party`, which breaks the discriminated
union; `difference as MonetaryAmount`, which violates the non-negative brand; and `hydrateAccount`. The hard
rule: **an `as` in `src/money/` or `src/ledger/` is a failure**, and narrowing is done with type predicates.

With a **lexical backstop spec**, traced from `plugin_type_safety.spec.ts`, because an eslint rule is switched
off with an `// eslint-disable` on the adjacent line and a spec sees it. The spec counts how many files it
read.

### `TS5` · The type design, which is where it is actually won

- **Brands** on everything a bare `bigint` could impersonate: `Minor`, `SignedMinor`, `UnitRate`,
  `IdempotencyKey`, `DocumentNumber`, and the **quote** with a brand of its own — the plan wanted
  `readonly draft: true` and it is strengthened to a brand, so it is not even structurally compatible with
  what gets persisted.
- **Unions closed inward and open outward**: the `as const satisfies` literal derives the union of known ids,
  the total `Record<Known, …>` forces covering them, and the published type admits `(string & {})` so a host
  id enters without touching the library.
- **`assertNever` in every `switch`** over account type, movement kind, rate model, state and discount class.
  It is the compile-time exhaustiveness backstop, and for that very reason it is **not** a guard: it is
  unreachable by construction.
- **`readonly` on every public property and `ReadonlyArray` on every returned collection.** A host extension
  that mutates its input is one of the hostile-suite cases, and the type is the first line.
- **Named options in every public signature**, and the **api-extractor golden** that turns any break into a
  diff. Conto has **none** today; discovery is by glob, so adding it is files, not a script change.
- **`typesVersions` as well as `exports`** for the ten entries. Today there are 3 exports and 2
  `typesVersions` entries; forgetting half is this repo's classic error, because TypeScript resolves the
  `.d.ts` separately.

---

## Fail postures

The table in `E7` is this document's fail-posture section, and it is the canonical one for the whole corpus:
other docs restate rows from it rather than inventing their own. The one-line summary is that **everything
that decides money is closed and everything that observes it is open** — with one deliberate exception,
`settle`, which stays open because hanging a stream off a network is worse than losing a release, and whose
hole is closed by a sweep rather than by a posture (`N5`).

## What this does not buy you

Types stop classes of value being mixed. They do **not** stop a `Minor` carrying the wrong number
(`TS5`'s honest limit). Arithmetic is held by the property tier and the triggers; types hold confusions.

And `E1`'s three `Record`s force a new code to *declare* its status, retryability and guard. They cannot force
the declaration to be sensible: a code classified retryable that should not be retried compiles perfectly.

## Blast radius

Wave 0, and therefore everything. `TS1` in particular is the one change here that turns existing code red on
day one — deliberately, and that is why it goes before there is money code to migrate rather than after.

## Honesty bound

`E5`'s hardened `.catch()` detector is syntactic. It sees whether a handler logs, emits or rethrows; it cannot
see whether what it logs is useful. A handler that emits a guard with empty evidence passes the scan and fails
the reviewer — which is what `E3`'s mandatory non-empty `evidence` field is for, and why the thinness
discipline is stated as a rule rather than enforced by a regex.
