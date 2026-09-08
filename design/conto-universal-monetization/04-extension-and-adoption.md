# 04 Extension surfaces, and what a host must bring

> **Source:** P1 §5 header and §5.1 L179–206 · P1 §5d.3 L872–889 · P2 §18 `U1`–`U3` L789–828
>
> `U5` (§6) is **not source material**: it is a decision taken after the split, on 2026-08-27, and the sources
> design a single active driver throughout. It is marked here rather than blended in, so the `Source:` line
> keeps meaning what it says.

This is what lets a host extend without waiting for a release, and lets a maintainer add capabilities without
breaking anyone. It is also where "installable in any project" stops being a slogan: a package that silently
assumes what the host supplies is a package that fails in production instead of at boot.

---

## 1. The seven surfaces, and their contract version

Each surface is a **registry** with a `contractVersion`, resolved from the container, executed under
`executeExtension` (deadline + `AbortSignal` + explicit `failOpen`). Each needs its constant in
`constants.ts`, its row in `scripts/check-extension-contracts.mjs`, its section in
`docs/guides/extensibility.md` and its row in `docs/reference/contract-versions.md` — because that guard
already exists and already demands all four.

| Surface | Constant | What the host extends | Fail posture |
|---|---|---|---|
| Payment driver | `CONTO_CONTRACT_VERSION` (exists today) | charge, refund, pay out, authorize/capture, escrow | fail-closed |
| Rate models | `CONTO_RATE_MODEL_CONTRACT_VERSION` | arithmetic shapes beyond the seven that ship | fail-closed |
| Movement recipes | `CONTO_MOVEMENT_CONTRACT_VERSION` | money flows specific to the host's business | fail-closed |
| Tax resolver | `CONTO_TAX_CONTRACT_VERSION` | returns an **amount** per line, never a percentage | fail-closed: no decision, no document |
| Policy resolver | `CONTO_POLICY_CONTRACT_VERSION` | commission, margin, thresholds, payout calendar | fail-closed, memoised **per request** |
| Payout method | `CONTO_PAYOUT_CONTRACT_VERSION` | how a vendor receives money | fail-closed |
| Document renderer | `CONTO_DOCUMENT_RENDERER_CONTRACT_VERSION` | how a sealed document becomes the artifact the customer downloads | fail-closed: no artifact, no delivery, never half of one |

**The rule common to all seven, and the one that buys the ten years: the registry is closed inward and open
outward.** The union of known ids is derived from the literal via `as const satisfies`, so a total `Record`
forces every one to be covered; and the published type admits `(string & {})`, so a host id enters without
touching the library. An entry registered with a `contractVersion` **greater** than the package's is refused
at boot; a lesser one enters with a single warning. Never the other way round: accepting a version from the
future is accepting a shape we do not understand.

## 2. Composing without collisions

Seven open surfaces and several plugins registering into them is exactly where this repo's AI satellite
already suffered a defect: **the order of a config file deciding the outcome**. Three rules close it.

- **Registering the same id twice aborts boot, naming both origins.** Never last-wins, never
  first-wins-silently. A clash is an operator error and has to be visible on deploy day, not on the day of the
  strange charge.
- **Reserved namespace.** The library owns unprefixed ids; the host's carry their own (`acme:`). A guard
  checks both halves: that the library never publishes a prefixed id, and that an unprefixed host
  registration is refused. That is what lets the library add a new rate model in three years without standing
  on anyone's.
- **Every registered entry declares its `contractVersion`,** and a version greater than the package's is
  refused at boot.

---

## 3. `U1` · The host adoption contract

What the host brings, and what happens when it does not. The manifest already has somewhere to put this:
`env`, `install` and `configSnippet` on `lasagnaSatellite` — and this satellite is one of the few that
already fills them in. They grow with the contract, and **a bidirectional spec ties the table to the
manifest**.

| What the host supplies | If it is missing |
|---|---|
| `money.currencies` (code + minor-unit scale) | **boot refuses**: a currency without a scale is never assumed to be 2 |
| `businessModel` | **boot refuses**: it is a one-way door, and a default crosses it silently |
| Tax resolver | documents are **refused**; everything else works |
| Policy resolver (commission, thresholds, calendar) | the marketplace is **refused**; SaaS works |
| Payout method + its settlement finality | payouts are **refused** |
| Document renderer | sealing is **refused**: no artifact, no delivery |
| Its own movement recipes | none needed: the shipped set is enough for SaaS |
| `documents.placement` + a compatible driver | **boot refuses** if `'tenant'` is asked for without a tenant plane |

## 4. `U2` · Isolation driver neutrality

- **The ledger is driver-neutral.** It lives in `backoffice`, in the primary connection's schema, and never
  routes through `tableLocation`. It requires PostgreSQL on the primary (deferred constraint triggers,
  `pg_advisory_lock`, RLS); the **tenant** driver is free.
- **`documents.placement: 'tenant'`** only under drivers whose `tableLocation()` yields a namespace of its
  own; the rest refuse at boot.
- This is declared on the security page and in the contract, not in a comment.

## 5. `U3` · The host conformance kit

The corpus already has conformance **for drivers**. Its twin **for hosts** was missing:
`runContoHostConformance({ config })`, published on `/testing`, which a third-party host runs in its own
suite. It asserts that every currency has a scale and a rate card in force; that the tax resolver returns an
**amount** and **refuses** an unknown jurisdiction; that the policy resolver is deterministic and memoised per
request; that every payout method declares its settlement finality; that the renderer produces bytes and a
digest, and that re-rendering with a changed template **does not** change the byte served; that every host
recipe derives its key purely; that host ids carry their prefix; and that `businessModel` agrees with the
data.

**With an anti-inert floor:** it reports how many surfaces and recipes it exercised, and a run of zero is red.

---

## 6. `U5` · Payment-provider plurality: the provider belongs to the identity, not to the installation

The claim this section makes good on is the one that decides whether this is a library or a Stripe wrapper:
**the commercial logic is ours and the financial execution is delegated.** How much to charge, to whom, when,
and what document to issue lives in our tables, audited. Who moves the card is a driver. That is only true if
a tenant can hold identities on more than one provider **at the same time** — a SaaS subscription charged
through one, marketplace collections through another — and if replacing one is a configuration change rather
than a flag day.

Today it is not true, and the gap had never been written down. `billing_provider_identities` carries a
`provider` column and a unique `(provider, external_id)`, so **the schema is already plural**. The runtime is
not: `driver: BillingDriverChoice` is a single value
([define_config.ts:24](packages/billing/src/define_config.ts#L24)), `getActiveBillingDriver()` returns
`registry.active()` over one `#activeName`, there is one webhook controller, and the config's own docblock
says *"Plays platform-mode only (one provider account, tenants are subscribers)"*. A schema that admits N
under a runtime that admits one is a design that has not chosen, and a reader is entitled to assume either
half. This section chooses, and the rest of the corpus is made to agree with it.

### 6.1 · Resolution and selection are different questions

Running them together is how a config file ends up deciding which tenant an event belongs to — which is
Invariant 3 inverted.

| | The question | The answer | Where the answer comes from |
|---|---|---|---|
| **Resolution** | An event arrived, or a relationship already exists. Whose is it? | `(provider, external_id)` → identity → `(tenant, role)` | **the row.** Never config, never request input |
| **Selection** | A relationship must be opened and no identity exists yet. Which provider? | `routing[role]`, which then becomes the identity that is written | **host policy**, declared in config |

Resolution is an invariant. Selection is a policy. **Only selection is configurable**, and it is consulted
exactly once per relationship — when the identity is created, never again afterwards. An identity that already
exists is never re-routed by a config change, and that is what stops editing a config file from moving a
customer between providers behind the operator's back.

### 6.2 · Config: a registry plus a routing policy

```ts
export interface ContoProvidersConfig {
  /** Every provider this installation can talk to. An empty map is refused at boot. */
  readonly configured: Readonly<Record<ProviderName, ProviderInstanceConfig>>
  /** Which provider a NEW relationship of each role is opened against. */
  readonly routing: Readonly<Record<PartyRole, ProviderName>>
}
```

`routing` is a **total** `Record<PartyRole, ProviderName>`: a role added without a routing decision does not
compile. Every value must be a key of `configured`, checked in `validate_config.ts` through the single
`fail()` funnel (`E2`) — never by a lookup that returns `undefined` at the first checkout, which is the same
class of defect as reading a plan limit nobody declared.

**A single-provider host keeps working unchanged, and that is D7 rather than politeness.** `driver: 'stripe'`
normalises to `{ configured: { stripe }, routing: { subscriber: 'stripe', vendor: 'stripe' } }`. It is
deprecated **with a date**, never withdrawn. And `validate_config.ts` runs over the **resolved** object, so
the normalisation cannot dodge a validation — the rule `07-public-surface.md` §2 already states for postures,
applied here for the same reason.

### 6.3 · Capability is per provider, and a mismatch fails the deploy

Invariant 4 already says a driver never fakes a capability it does not have. Plurality adds a failure mode it
did not have: routing the `vendor` role to a provider whose driver has no `payout`. That has to break the
deploy, not the first payout of the month.

```ts
/** What each role needs of whatever provider serves it. Total: a new role must declare. */
export const ROLE_REQUIRED_CAPABILITIES: Record<PartyRole, readonly ContoCapability[]>
```

Boot cross-checks the driver behind `routing[role]` against it and refuses naming **both** the role and the
missing capability. This is `U1`'s posture applied to providers: what the host must bring, and what happens
when it does not.

### 6.4 · One endpoint per provider, and the path proves nothing

`/conto/webhooks/:provider`. The segment **selects the verifier**; it never grants authenticity. Authenticity
is the signature, checked with that provider's own secret and its own scheme, before anything else happens
(invariant 1). Only then does the event reach resolution.

Two attacks closed explicitly, because both are cheap to get wrong and neither is observable under a single
provider:

- **A body signed by provider A, posted to provider B's path,** is refused by signature. Never *"the path said
  Stripe, so treat it as Stripe"* — that would make a URL segment, which anyone can type, the thing that
  decides how a payload is trusted.
- **An event verified under A never resolves to an identity of B.** Every lookup is keyed by
  `(provider, external_id)`, never by `external_id` alone. The unique index already spells this out; the code
  does not — **five lookups do not filter by `provider`** (`03-ledger-and-data.md` §4).

### 6.5 · Two live identities on one role, and the cutover that buys

The partial unique index `(tenant_id, provider, role) WHERE deleted_at IS NULL` already permits
`(t, stripe, vendor)` and `(t, lemonsqueezy, vendor)` to be live at once. That is exactly what makes
"replaceable without a flag day" real — and it creates the ambiguity it then has to answer: which of the two
does the **next** checkout open against?

Not a boolean. `is_primary = false` leaves the reader guessing whether the row is retired, broken, or halfway
through a migration, and those need different operational responses.

```
routing_state: 'primary' | 'draining'
```

- **`primary`** — new relationships open here.
- **`draining`** — still receives events, still bills what already exists, opens nothing new.

Held by the database, both halves, because D3 says so:

- **At most one primary** per `(tenant, role)`: partial unique index
  `(tenant_id, role) WHERE routing_state = 'primary' AND deleted_at IS NULL` → `23505`, at the statement.
- **Exactly one whenever any live identity exists**: not expressible as an index, so a
  `CONSTRAINT TRIGGER … DEFERRABLE INITIALLY DEFERRED` checks at `COMMIT` that every `(tenant, role)` the
  transaction touched, if it has live rows at all, has exactly one primary → `P0001`, at the commit. Same
  mould as double entry and for the same reason: the intermediate state inside the transaction is legitimate
  and only the end state is not. Per-row it would be unsatisfiable — defect `S1`, again.

A provider migration then has a shape instead of being a project: mark the outgoing identity `draining`, open
the incoming one `primary`, let the existing commitments run out. Nothing is deleted, the ledger keeps its
original external references, and **both** providers keep reconciling, because reconciliation is per provider.

### 6.6 · What becomes per-provider, and what deliberately does not

| Becomes per provider | Why |
|---|---|
| Endpoint, secret, signature scheme, IP allowlist | they are different protocols, not one protocol with a flag |
| The webhook idempotency key | the id spaces are unrelated and one of them is synthesised — `03-ledger-and-data.md` §4, finding D9 |
| Reconciliation, its checkpoint, its staleness gauge | you reconcile Stripe against Stripe. One healthy provider must never mask another that has not reconciled in a month |
| The transit (`clearing`) account | **already the case**: `05-integrity-gaps.md` §A says *"a transit account per provider"*, written before plurality was decided |
| The outbound kill switch | an incident at one provider must not stop the other. "All" is the union of the switches, never a separate concept |
| Retry windows, hence the idempotency purger's floor (invariant 39) | it is already derived from *"the longest retry window of the configured providers"* — plural in the source, singular in the runtime |

| Stays single | Why |
|---|---|
| The ledger, its accounts and its entries | the provider is an **external reference** on the outward-facing entry, never a partition of the books |
| `Money`, the currency rules, D6 | two providers settling in two currencies are two currencies. Still never a conversion |
| Movement recipes | a sale is the same movement whoever swiped the card. That *is* the claim |
| Documents and numbering | the invoice is ours, and it was already never the provider's |

**The second table is the point of the section.** If plurality reached the ledger it would have failed: two
sets of books that have to agree with each other is precisely the defect this bundle exists to prevent. The
provider is allowed to be plural exactly because it is confined to the seam.

### 6.7 · Which tier each part is

| Part | Tier | Why |
|---|---|---|
| `ProviderName` | **A** — closed algebra, open outward via `(string & {})` | a new provider needs a driver, i.e. code that does not exist. Which is exactly what `BillingDriverChoice` already is today |
| `PartyRole`, `routing_state`, `ROLE_REQUIRED_CAPABILITIES` | **A** | a new role needs recipes and a capability declaration; a new routing state needs a trigger branch |
| `routing` — which provider serves which role | **D** — host policy | a commercial decision that changes without a release |
| Credentials, endpoints, retry windows, the drain deadline | **D** | `config.conto.providers` and `config.conto.operations`, each a `DEFAULT_*`/`MAX_*` pair with no literal in source |

### 6.8 · Where it lands

Not one wave, and naming which piece goes where is half the value:

| Piece | Wave | Why not later |
|---|---|---|
| `config.conto.providers`, the routing validation, the capability cross-check | **0** | `validate_config.ts` and the capability contract are built there. Bolted on afterwards they are a second validator, which is a second thing to keep in agreement |
| `(provider, event_id)` on the idempotency ledger, and one route per provider | **0** | it **repairs invariant 2**, which wave 0 declares and scans. The table exists today, so it is a migration over live rows: additive index, backfill, swap |
| `routing_state` with its index and its deferred trigger | **1a** | `billing_provider_identities` is created there. Retrofitting `routing_state` over live identities means deciding retroactively which one was primary — the same class as invariants 35, 40, 49 and 77 |
| Per-provider reconciliation and its gauge | **1b** | reconciliation arrives with the ledger |
| A second provider actually carrying money in production | **7** | the marketplace is what motivates it. Everything above is the shape that makes that a configuration change rather than a rewrite |

---

## Fail postures

Every one of the seven surfaces is **fail-closed**, and that is the whole point of the table in §1: they
execute code that is not ours. The two postures worth restating because they surprise people:

- **Tax resolver: closed.** Without a decision there is no document. The library never estimates a rate.
- **Policy resolver: closed, and memoised per request.** Memoising per request rather than globally is what
  stops a policy changing mid-transaction — the other half of that guarantee is invariant 31, which fixes the
  commission at purchase so it travels with the transaction.
- **`routing` naming a provider absent from `configured`: closed at boot.** A routing table pointing at
  credentials nobody supplied is a checkout that fails at the till.
- **A routed role whose provider lacks a required capability: closed at boot**, naming the role and the
  capability. Not at the first payout.
- **A webhook body whose signature does not verify under the provider its path names: closed**, and the path
  never substitutes for the signature.

The hostile suite (`10-testing.md`) is what proves these postures rather than asserting them: for each
surface it injects an extension that throws, one that hangs past the deadline, one that returns the wrong
shape, one that returns a negative or foreign-currency amount, one that mutates its input, one that returns
something different the second time with the same input, and one declaring a `contractVersion` from the
future. Every case must produce a **named** refusal with its guard emitted — never a raw exception, never a
hang, never silence.

## What this does not buy you

The contract in `U1` says what the host must supply, not whether what it supplied is *correct*. A tax
resolver that returns a confidently wrong amount passes every check here: the library verifies structure
(finite integer, coherent sign, lines summing to the total) and never policy.

`U3` proves a host's wiring is coherent. It does not prove the host's business rules are the ones its
jurisdiction or its auditor requires.

And four limits of `U5`, because "the provider is a commodity" is the sentence in this bundle most likely to
be read further than it goes:

- **A provider is a commodity at the seam, not at the customer.** Draining one and opening another moves
  *new* relationships. It does not move the card on file: payment instruments and mandates are not portable
  between providers, so every existing subscriber has to authorise again somewhere. The library can drain and
  re-open; **it cannot move a mandate.** This is the assumption most likely to be made backwards, and it is
  the reason `draining` exists at all rather than a straight switch.
- **Nothing here is atomic across providers.** There is no two-phase commit between two vendors' APIs. A flow
  touching both is two movements with a reconciliation between them, by design.
- **The same sale does not cost the same through either.** Fee structures differ, and the ledger records what
  each provider reported rather than normalising them (`05-integrity-gaps.md` §B). Comparing margin across
  providers is the operator's arithmetic, not ours.
- **Plurality is an operational cost, not a free option.** Two providers is two secrets to rotate, two rate
  limits, two status pages and two reconciliations. That is why the doctor reports a configured provider with
  no live identities: an unused provider is attack surface and audit surface with no revenue behind it.

## Blast radius

Contained per surface, and deliberately so — that is what `failOpen` being explicit per surface buys. A broken
tax resolver stops documents and nothing else; a broken policy resolver stops the marketplace and leaves SaaS
running. The one exception is the registry itself: a duplicate-id abort stops boot entirely, which is the
intended behaviour.

## Honesty bound

An extension is refused for *shape*, not for *meaning*. `executeExtension` bounds how long it may take and
what it may return; it cannot tell a correct commission from a plausible one.

And the `(string & {})` escape that keeps the unions open outward is a type-level convenience, not a
guarantee: a host id enters the type freely, and whether the library behaves sensibly for it depends entirely
on the host having registered a real implementation behind it.

And `U5` decides a question the sources left open; it does not prove the decision is carried out. Every
mechanism in §6 is specification. What is **verified today** is the gap it answers: the plural schema, the
singular runtime, and the five lookups that do not filter by provider — each with its `file:line`. What the
runtime does after wave 0 is a claim about work nobody has started.
