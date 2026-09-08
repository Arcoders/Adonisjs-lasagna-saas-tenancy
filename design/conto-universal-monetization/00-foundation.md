# 00 Foundation: the constitution for the Conto monetization bundle

> **Source:** P1 §3 L109–147 · P1 §14 L1573–1582 · P1 §15 L1583–1596

This file is settled relative to the other topic docs. Where a topic doc disagrees with it, this file is
right. It states the governing doctrine, the verified baseline of what the satellite is **today** (so no wave
rebuilds a working control or assumes an apparatus that does not exist), the naming boundary the rename
draws, the discipline every wave holds to, the honesty bound, and the section template the topic docs are
measured against.

---

## 1. The governing doctrine (non-negotiable)

Eight rules, `D1` through `D8`. Every item in this bundle is expressed as one of them, never as a local
`try/catch` that swallows, never as an inline literal, never as a schema or table string literal.

**D1. Nothing hardwired.** Not provider prices, not countries, not tax rates, not commissions, not margins,
not meter names, not payment methods. Mechanism in the library, vocabulary in the host's data. Three scans
hold it up: `check-conto-no-baked-pricing`, `check-conto-no-baked-tax`, and the currency-literal one.

**D2. Force at compile time before scanning, and scan before documenting.** Every union of states, account
types, rate models, movement recipes and error codes ships as a total `Record<K, V>`: omitting a case is a
compile error. What the type cannot reach, a pure scan catches. What the scan cannot reach, an anti-drift
spec catches, with an **anti-inert floor** — a gate that cannot say how much it looked at cannot say it
looked.

**D3. The database is the last line of defence.** When the engine can hold the invariant, the engine holds
it. A bug in the service cannot create money if Postgres refuses the commit.

**D4. No error is silenced.** Every refusal goes through the guard registry and emits.
`check-no-silent-catch` already exists in the repo, and the satellite earns its
`no_silent_conto_guard.spec.ts` with control fixtures for the detector. All new code carries its
`Record<ContoErrorCode, …>` maps for status, retryability and guard binding.

**D5. Money does not float.** Minor-unit integers end to end, `bigint` in the database, input from a string
or from an integer, output as a formatted string. Never a multiplied `number`.

**D6. A currency is never converted,** and aggregating two is refused rather than estimated.

**D7. Additive before breaking, thought at ten years.** Discriminants open outward and closed inward;
versioned envelopes where an unknown version is **refused**; append-only identifiers that are never
renumbered nor reused; deprecation with a **date**, never withdrawal; named options in every public
signature; and an api-extractor golden so a break is a diff.

**D8. AdonisJS philosophy.** Everything resolves from the container, never instantiated by hand; config goes
through `defineConfig` with module augmentation; public surfaces are subpaths declared in `exports` **and**
`typesVersions`; commands are ace; domain effects are events; boot is `definePlugin` with its four hooks.

---

## 2. The verified baseline: what the satellite is today

Read from `packages/billing/src`, not from its documentation. The package's docs are deliberately
out of sync and in several places describe the architecture the authors want rather than the one the code
has, so **the code is the source of truth** and every claim below carries its `file:line`.

**It is a mirror of subscription state that never touches money movement.** Its own config says so in one
line: *"Plays platform-mode only (one provider account, tenants are subscribers)"*
([define_config.ts:16](packages/billing/src/define_config.ts#L16)). That sentence explains every absence at
once, and it is why the marketplace wave is **new construction, not adaptation**.

What it does well, and no wave rebuilds: three drivers behind a capability contract, verified signatures, a
database idempotency ledger with atomic claim, a queue, dunning, PII redaction, and a Stripe IP allowlist.

What is simply absent:

| Absent | Evidence |
|---|---|
| Ledger, accounts, entries — any double-entry primitive | zero such tables; every "ledger" mention in the code is a comment about the webhook idempotency table |
| Refunds, payouts, connected accounts, `authorize`/`capture`, escrow, `application_fee`, `transfer_data` | the Stripe driver never calls PaymentIntents or Charges |
| Tax calculation, invoice numbering, PDF | the invoice controller is a `302` to the provider-hosted PDF ([billing_invoice_controller.ts:65-66](packages/billing/src/controllers/billing_invoice_controller.ts#L65-L66)) |
| A second provider identity per tenant | `tenant_id` **is** the PRIMARY KEY (`0001_create_billing_customers_table.stub:20`: `table.uuid('tenant_id').primary()`) |
| Isolation specs | zero, in a package that will hold the money of N companies |

And the rigor apparatus the bundle assumes, which **does not exist**: no `src/validate_config.ts`, no
`src/isthmus/` guard registry, no `api-extractor.json` or golden, no `bin/test.fault.ts` chaos tier. Verified
by absence on disk. `FATAL_CODES` is still a hand-maintained `Set<BillingErrorCode>`
([billing_exception.ts:56-73](packages/billing/src/exceptions/billing_exception.ts#L56-L73)) covering 16 of
the 23 union members — the same defect the AI bundle killed in its own wave 0, with the fix already written
next door.

Two facts that constrain every wave: the package is marked **Experimental at 0.1.0**
([stability.md:157](docs/reference/stability.md#L157)), which is what makes the doctrine change and the
`billing_customers` narrowing payable; and its **merged coverage floor is 86/88/80**, the second highest in
the repo, enforced per package by CI. The floor is a constraint on how much untested code fits in a wave,
and it is not the gate — see §5.

---

## 3. The naming boundary the rename draws

Item zero renames the package to `@adonisjs-lasagna/conto` (`13-rename-to-conto.md`). Two vocabularies
therefore coexist in this bundle, and confusing them is how a reader loses an afternoon:

| Written as | Applies to |
|---|---|
| **`conto`** | everything this bundle *designs*: the package, `config.conto`, `tenant:conto:*`, `ContoException`, `ContoErrorCode`, `CONTO_*_CONTRACT_VERSION`, `guard.conto_*`, and scan names |
| **`billing`** | everything that *exists today*: real file paths (`packages/billing/src/...`), and every citation of shipped code |
| **`billing_*`** | **table prefixes, unchanged forever.** In this repo a table prefix describes the domain, not the package — `@adonisjs-lasagna/saas-tenancy` owns `tenant_*`. `conto_` would be the only brand-prefixed table set in the codebase |

The 23 values of `ContoErrorCode` (`'card_declined'`, `'invalid_signature'`, …) are **not renamed**: they are
domain vocabulary and append-only under D7. Only the type name and the field name change
(`billingCode` → `contoCode`).

---

## 4. Explicitly out of scope

Named here so no wave quietly grows one: currency conversion · a tax engine · per-country e-invoicing formats
(data and an export seam, never branches) · revenue recognition as an accounting policy · fraud risk scoring
(undecidable without a corpus, and already refused here for the AI equivalent) · the business semantics of
the tenant's catalogue · restructuring the package's directories (every `guardFile` and every scan is a path;
moving files is pure noise over critical files).

---

## 5. Discipline every wave holds to

1. **Every wave is an independent PR, red first** — a failing spec that states the gap, then the fix — gated
   by `npm run check` plus `npm run typecheck` (after `npm run build:all`) plus eslint and prettier.
2. **Per item:** the unit suite, `npm run gate -- conto`, `npm run check`, plus the golden if public surface
   moved. **Per wave:** `build:all && typecheck`, lint, `docs:code`, one commit per item, and the
   five-lens adversarial panel before each commit.
3. **Commits as `arcoders`, no Co-Authored-By trailer.** Nothing is pushed without the user's word. Comments
   in a human voice from the first draft.
4. **A new command breaks a gate belonging to CORE** (`commands_documented.spec.ts` lives in core's suite),
   and a new public surface trips five anti-drift gates at once. That is the system working, not an obstacle.
5. **New documentation pages need their entry in `docs/.vitepress/config.ts`**, which is itself traced.
6. **The coverage floor is a floor, not the gate.** A package can sit at 90 % with every money `throw`
   untouched. The gates are invariant 67 (every `ContoErrorCode` produced by at least one test), the emission
   matrix (every guard emitted by at least one test), and one injected mutation per trigger.
7. **A `catch` in a money module is exercised with the real failure, never with a double that throws.** Error-path
   coverage for `src/money/`, `src/ledger/`, `src/documents/` and `src/marketplace/` comes from the
   integration and chaos tiers. This is affordable precisely because the floor is over *merged* coverage.
8. **Every numeric bound is a `DEFAULT_*` / `MAX_*` pair in `constants.ts`**, with the `MAX_*` imported into
   `validate_config.ts` and asserted with `assertBoundedInteger` — the real mould, at
   [validate_config.ts:189](packages/ai/src/validate_config.ts#L189). Non-tunable hard caps carry
   *"Not host-tunable"* in their JSDoc. **No threshold is a literal in source**, and a TTL invariant that
   couples two constants is pinned by an architectural spec, never by a comment.
9. **Every new host seam ships BOTH a `typeof === 'function'` boot check AND a request-time fail-closed
   consumer.** Boot validation never inspects a hook's return value: the return-shape guarantee is the
   request-time gate. This is the established pattern next door for `RetrievalFilter` and `ResidencyResolver`.
10. **Every validation branch routes through `fail()`** in `validate_config.ts` — the single choke that emits
   `guard.conto_config_invalid` — never a bare throw.
11. **A relaxed fail-closed default carries a paired `acknowledge<X>` boolean and a doctor check**, so a host
   that opts out of a safety default does so visibly. The precedent is `acknowledgeUnscopedRetrieval`.

---

## 6. The honesty bound

- **The library can make the accounts consistent and traceable. It cannot make them correct.** Debit can be
  made to equal credit, every amount reconstructible from its origin, and nothing silently edited. Whether
  the tax rate the host declares is the one its jurisdiction demands, or whether its recognition policy is
  the one its auditor accepts, is the operator's property. This is the first thing an enterprise customer
  will assume backwards.
- **Reconciliation detects a discrepancy against the provider; it does not decide who is right.**
- **The ledger records what reached the sink.** What never arrived is not invented.
- **RLS never defended against an operations session.** The stub itself requires that the role *"must NOT
  have BYPASSRLS or SUPERUSER"*. That risk is role management, and it lands as a runbook entry, not as RLS.
- **A type stops classes of value being mixed; it does not stop a `Minor` carrying the wrong number.**
  Arithmetic is held by the property tier and the triggers. Types hold confusions.
- **This bundle is written, not approved, and nothing in it is executed.** No behaviour in
  `C:\multitenancy-package` changes because these documents exist.

---

## 7. The section template

Every topic doc opens with a `Source:` provenance line naming the exact line ranges of the two source plans
it was split from — that line is what makes the translation auditable by hand — and closes with these four,
so a reviewer checks each doc the same way:

1. **Fail postures** — which paths are fail-closed, which fail-open, and why each.
2. **What this does not buy you** — stated before someone assumes the opposite.
3. **Blast radius** — what breaks if this section is wrong.
4. **Honesty bound** — what the mechanism does NOT guarantee.
