# 02 Money and parties: the two types everything else hangs from

> **Source:** P1 §5.2 L207–303 · P2 §4 `N3` L333–371

Two vocabularies, and both are load-bearing in a way that is easy to underestimate. `Money` is what makes D5
("money does not float") mechanical instead of aspirational. `Party` is what turns tenant isolation from
"remember to filter every query" into a **column the database can protect** — which is the root answer to
`T13`, `T14` and `S13` at once.

These land in wave **1a**, before a single ledger entry exists, because every table created after them needs
the column isolation hangs from.

---

## 1. Money

```ts
// src/money/money.ts — the ONLY module with money arithmetic.

/** Minor unit, integer, branded. Unsigned: for deltas there is `SignedMinor`. */
export type Minor = bigint & { readonly __brand: 'Minor' }
export type SignedMinor = bigint & { readonly __brand: 'SignedMinor' }

/** An amount ALWAYS travels with its currency. A bare amount does not exist. */
export interface Money { readonly currency: CurrencyCode; readonly minor: Minor }

/**
 * Money in. NEVER from a `number`: a `number` forces you to multiply, and
 * multiplying in floating point is exactly what D5 forbids. You enter from the
 * integer that is already in minor units, or from the text a human typed,
 * parsed without going through `Number`.
 */
export function fromMinor(currency: CurrencyCode, minor: bigint): Money
export function parseDecimal(currency: CurrencyCode, text: string): Money
/** Money out, for humans: a formatted string. There is no `toNumber`. */
export function format(m: Money, locale?: string): string

/** Total and always defined; crossing currencies is impossible, not improbable. */
export class MoneyBag {
  add(m: Money): MoneyBag
  entries(): readonly Money[]
  /** Refuses (`guard.conto_currency_mixed`) unless the bag holds exactly one currency. */
  toSingle(): Money
}
```

The minor-unit scale (JPY 0, EUR 2, KWD 3) is **not hardwired**: it is host data in
`config.conto.money.currencies`, and an undeclared currency is **refused**, never assumed to be 2. Rounding
modes *are* a closed algebra the library implements, because each one is arithmetic.

`SignedMinor` exists because of `S9` and `T6`: a difference has a sign, and forcing it through a non-negative
brand — or through an SQL domain with `CHECK (VALUE >= 0)` — violates the type by definition. Two brands, so
the compiler separates "an amount" from "a change in an amount".

### `UnitRate`: a unit price is not an amount

This is `N3`, and it cuts across waves 3, 4 and 6 at once. `Money` is an integer in minor units. A price of
**€0.000003 per token is not representable**: in cents it rounds to zero. And this is not hypothetical — the
AI satellite **already prices**, in micros and with `number`
([define_config.ts:500-506](packages/ai/src/define_config.ts#L500-L506)), against a currency that is an opaque
unvalidated label. Its own docblock says it: *"in cents every ordinary request would round to zero."* The
seven rate models of wave 4 **multiply a unit price by a quantity**, and the plan had no type for the
multiplicand.

```ts
/**
 * A price PER UNIT. Not money: it is the multiplicand. `scale` is the number of
 * EXTRA decimals below its currency's minor unit, declared by the rate card and
 * bounded by MAX_RATE_SCALE. A micro of a two-decimal currency is scale 4, and
 * that is declared, never assumed.
 */
export interface UnitRate {
  readonly currency: CurrencyCode
  readonly scaled: bigint
  readonly scale: number
}

/**
 * The ONLY bridge. Multiplies in exact integers and rounds ONCE, at the line
 * boundary, with the mode the rate declares. Takes an integer quantity:
 * rounding per unit and then summing is the classic overcharge, and here it is
 * impossible by signature.
 */
export function applyRate(rate: UnitRate, quantity: bigint, rounding: RoundingMode): Money
```

Two mechanisms carry it. A scan asserts that **no module outside `src/money/` builds a `Money` from a
multiplication**, and that a `UnitRate` never enters a ledger entry (invariant 71). And the bridge to the AI
meter is checked at boot: `config.ai.cost.currency` must be a currency **declared** in
`config.conto.money.currencies`, or startup refuses with `currency_unknown` rather than billing in a label
nobody defined.

`UnitRate` lands in wave **1a**, beside `money/`, not in wave 4 where pricing lives. That is risk `R3`: if it
arrives late, wave 3 bills in `Money` and every per-token price is already zero.

---

## 2. Party

```ts
// src/ledger/party.ts
export type PartyKind = 'tenant' | 'user' | 'guest' | 'vendor' | 'platform' | (string & {})

export type Party =
  | { readonly kind: 'tenant'; readonly tenantId: string }
  | { readonly kind: 'user'; readonly userId: string; readonly tenantId: string }
  /**
   * A purchase with no account, which in B2C is the majority. It is a REAL
   * party with a scope and an id of its own, not a hole: a null `party_id` is
   * exactly defect T13, where every tenant ends up sharing one wallet. The
   * email is NOT the identity (that would be PII inside the ledger, invariant
   * 13): it lives in the host's own records, and if the guest registers later,
   * merging is an explicit, audited movement — never an UPDATE of the
   * `party_id` on rows of money.
   */
  | { readonly kind: 'guest'; readonly guestId: string; readonly tenantId: string }
  | { readonly kind: 'vendor'; readonly vendorId: string; readonly tenantId: string | null }
  | { readonly kind: 'platform' }

/** Stable and total. `assertNever` keeps the switch closed inward. */
export function partyKey(p: Party): string

/**
 * The party's isolation scope. Returns the tenant the money belongs to, or
 * `null` only for the platform. This is what feeds the `tenant_id` column of
 * every money table, and therefore what brings `backoffice` RLS and
 * `check-backoffice-isolation` to reach this satellite at all.
 */
export function partyTenantScope(p: Party): string | null
```

`partyTenantScope` is the root answer to `T13`, `T14` and `S13` simultaneously: isolation stops depending on
every query remembering to filter, and becomes a column Postgres knows how to protect. The union is closed
inward (a total `Record` must cover every known kind) and open outward (`(string & {})` lets a host add one
without touching the library) — D7 in its smallest form.

**A guest is never a null `party_id`.** The tempting shortcut is to write the transaction with
`party_id = null` and resolve it later by claim. That is literally `T13`, and it collides head-on with
Invariant 33a, which requires a non-null `tenant_id` derived from `partyTenantScope` on every money table. A
null in the column isolation hangs from is not a placeholder: it is isolation switched off during the window
in which money is being written. The correct form costs the same — a real party, created immediately, with an
opaque id — and the difference is that one leaves a trace of two identities merging while the other rewrites
history.

---

## Fail postures

| Path | Posture | Why |
|---|---|---|
| Undeclared currency at boot | **closed** | a currency with no declared minor-unit scale is never assumed to be 2 |
| `MoneyBag.toSingle()` over mixed currencies | **closed** | aggregating two currencies is refused, never estimated (D6) |
| `parseDecimal` on unparseable text | **closed** | throws a `ContoException`; no money function returns `null` to mean "failed" (E6) |
| AI cost currency not in `conto.money.currencies` | **closed** at boot | `currency_unknown`, rather than billing into an undefined label |

## What this does not buy you

The brands stop classes of value being mixed. They do **not** stop a `Minor` carrying the wrong number:
`applyRate` can be handed the wrong rate and will faithfully compute the wrong amount. Arithmetic is held by
the property tier and the triggers (`10-testing.md`); types hold confusions.

Nor does `partyTenantScope` isolate anything by itself. It supplies the column; RLS, the `CHECK`s and
`check-backoffice-isolation` are what enforce it, and those land in wave 1b — see `03-ledger-and-data.md`.

## Blast radius

Total. Every table created after wave 1a carries the `tenant_id` this module derives, and every amount in the
system passes through these constructors. A defect here is not contained by a later wave; it is baked into
every row already written. That is why wave 1a exists as its own gated delivery, and why `1b` — the first
confirmed entry — is the hard point of no return rather than this.

## Honesty bound

`UnitRate` makes a sub-cent price representable and rounds once at the line boundary. It does not decide
*where* the line boundary is; that is a pricing decision, declared per rate card in wave 4. Round at a
different boundary and you get a different, equally exact, answer.

An account is not a verified legal identity. `Party` says which tenant money belongs to; it makes no claim
that the party is who they say they are.
