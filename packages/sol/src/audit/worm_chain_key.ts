import { assertNever } from '../sdk/assert_never.js'

/**
 * WRM-10's chain key: the chain a row joins, as a closed value with no member for "no chain".
 *
 * WHAT THIS REPLACES IS A PER-TABLE DECISION NOBODY TOOK. The old tree chained one table,
 * `worm_ledger`, whose tenant column is `NOT NULL`, so "what does a missing tenant mean to the
 * chain" never came up; the table WRM-03 chains next, `tenant_audit_logs`, has a nullable one, and
 * every bypass row, every tenantless admin action and every platform session row lands in it with no
 * tenant at all. Under `UNIQUE (tenant_id, seq)` those rows are not one chain but no chain: two of
 * them take `seq` 1 and the engine admits both, because a null is distinct from a null in a unique
 * index (**observed**, `_evidence/review-2026-09-16/engine/RESULT.txt`, section W). The option not
 * taken is `UNIQUE NULLS NOT DISTINCT`, which also refuses the duplicate, observed on 17.3, and which
 * keeps the null AS the key and ties the chain's integrity to a server version.
 *
 * SO THE NULL LEAVES THE KEY AND BECOMES A DECLARED VALUE. `platform` is a chain somebody named, with
 * a row in the table and a position in it, and {@link WormChainKey} has no third state to mean "I do
 * not know which chain this is". That is `01-diagnosis.md`'s condition two taken out of a unique
 * index: the absence was being represented by the same thing as an answer.
 */
// @sol-invariant WRM-10 exhaustive
// WRM-10's closed value, which is the catalogue's second construct: the union has no member for "no
// chain" and `renderChainKey` below is the one place a key becomes bytes, so a third chain kind stops
// compiling at that `switch` rather than rendering as `undefined` into a `NOT NULL` column. The marker
// arrives with wave 8's record and not with the commit that wrote this file, which is the row's own
// lesson landing on the row: `anchor-debt.json` said "a file this wave writes" while the wave had
// already written it, and a debt row cannot tell a path waiting for a step from a path waiting for a
// marker nobody placed.
export type WormChainKey =
  | { readonly kind: 'tenant'; readonly tenantId: string }
  | { readonly kind: 'platform' }

/** The members of {@link WormChainKey}, so a reader has the vocabulary without reading the union. */
export const WORM_CHAIN_KINDS = ['tenant', 'platform'] as const

/** One of {@link WORM_CHAIN_KINDS}. */
export type WormChainKind = (typeof WORM_CHAIN_KINDS)[number]

/**
 * The `chain_key` column's value: `tenant:<id>` or `platform`.
 *
 * A closed `switch` with `assertNever` in the default, which is `00-foundation.md`'s second
 * construct: a third chain kind stops compiling HERE, at the one place that turns a key into bytes,
 * rather than rendering as `undefined` into a `NOT NULL` column and failing the insert at the
 * database with a message about a constraint.
 *
 * THE PREFIX IS NOT DECORATION. Without it a tenant whose id is the literal text `platform` would
 * render into the platform chain, which is a cross-chain collision reachable by naming a tenant, and
 * the id is a host-supplied string. With it the two spaces cannot meet, because `platform` carries no
 * colon and `tenant:platform` is not `platform`.
 */
export function renderChainKey(chain: WormChainKey): string {
  switch (chain.kind) {
    case 'tenant':
      return `tenant:${chain.tenantId}`
    case 'platform':
      return 'platform'
    default:
      return assertNever(chain, 'WORM chain key')
  }
}
// @sol-invariant-end WRM-10

/**
 * The chain a row joins, derived from the tenant the row names and from NOTHING ELSE.
 *
 * This is the whole of WRM-10's derivation and it is one function so that the rule has one place to
 * be wrong in. A row that names a tenant joins that tenant's chain whichever write-scope member
 * wrote it, a bypass row about tenant B written from tenant A's scope included; a row that names no
 * tenant joins the platform chain, whoever wrote it. The first version of that rule, which the
 * cross-tenant review's panel refuted the same day, derived the key from the WRITE SCOPE, which
 * assigned a bypass row to both chains at once: the scope says who was writing and the chain is about
 * whose evidence it is.
 *
 * WHAT THE TYPE DOES NOT DECIDE is whether a writer called this at all. A writer that renders a
 * tenant's row into the platform chain compiles, and only this function and the spec that holds it
 * stand in the way. That is stated rather than dressed up: the key makes "a chained row with no
 * chain" unrepresentable and leaves "a chained row in the wrong chain" expressible.
 */
export function chainKeyOf(tenantId: string | null | undefined): WormChainKey {
  return tenantId === null || tenantId === undefined
    ? { kind: 'platform' }
    : { kind: 'tenant', tenantId }
}

/**
 * The chain a stored `chain_key` names, or a refusal naming the value.
 *
 * It exists for the same reason WRM-08's format parser does, one column over: the column is `text`,
 * so what comes back out of it is a `string` and not a member of anything. A verifier that split on
 * the colon and trusted the halves would read a hand-edited `tenant:` as a tenant whose id is the
 * empty string, and `platform:x` as the platform chain, both of which are rows this renderer cannot
 * produce. Reading is total over the column's type and refuses rather than inventing.
 */
export function parseChainKey(
  raw: unknown
):
  | { readonly kind: 'known'; readonly value: WormChainKey }
  | { readonly kind: 'unknown'; readonly raw: unknown } {
  if (typeof raw !== 'string') return { kind: 'unknown', raw }
  if (raw === 'platform') return { kind: 'known', value: { kind: 'platform' } }
  if (raw.startsWith('tenant:') && raw.length > 'tenant:'.length) {
    return { kind: 'known', value: { kind: 'tenant', tenantId: raw.slice('tenant:'.length) } }
  }
  return { kind: 'unknown', raw }
}
