// P8. WRM-07's WormWriteScope with the member the review adds, and WRM-10's chain key.
// Claims under test: a platform row is its own member, never refused, total at every consumer; a
// chain key is a closed union with no member for "no chain"; and the chain a row joins is derived from
// the tenant the row names, whatever scope wrote it.

export type WormWriteScope =
  | { readonly kind: 'scoped'; readonly tenantId: string }
  | { readonly kind: 'unscoped' }
  | { readonly kind: 'bypass'; readonly released: string }
  | { readonly kind: 'platform'; readonly session: string }

export type WormChainKey = { readonly kind: 'tenant'; readonly tenantId: string } | { readonly kind: 'platform' }

type Posture = 'write' | 'refuse-unless-acknowledged' | 'never-refused'

export const APPEND_POSTURE: Record<WormWriteScope['kind'], Posture> = {
  scoped: 'write',
  unscoped: 'refuse-unless-acknowledged',
  bypass: 'never-refused',
  platform: 'never-refused',
}

declare function assertNever(x: never): never

// The row's own tenant decides: a row about tenant X joins X's chain whichever member wrote it, and a
// row about no tenant joins the platform chain. The scope is WRM-07's business, not the key's.
export function chainKeyOf(rowTenant: string | null): WormChainKey {
  return rowTenant === null ? { kind: 'platform' } : { kind: 'tenant', tenantId: rowTenant }
}

export function renderChainKey(k: WormChainKey): string {
  switch (k.kind) {
    case 'tenant':
      return `tenant:${k.tenantId}`
    case 'platform':
      return 'platform'
    default:
      return assertNever(k)
  }
}

// Mutant: the table as WRM-07 had it, three members, no longer covers the union.
// @ts-expect-error expects: Property 'platform' is missing
export const OLD_POSTURE: Record<WormWriteScope['kind'], Posture> = {
  scoped: 'write',
  unscoped: 'refuse-unless-acknowledged',
  bypass: 'never-refused',
}

// Mutant: a chain key cannot be spelled as "no key".
// @ts-expect-error expects: Type 'null' is not assignable to type 'WormChainKey'
export const noKey: WormChainKey = null

// Mutant: a third chain kind stops the renderer compiling until it is rendered.
type WiderKey = WormChainKey | { readonly kind: 'deployment' }
export function renderWider(k: WiderKey): string {
  switch (k.kind) {
    case 'tenant':
      return `tenant:${k.tenantId}`
    case 'platform':
      return 'platform'
    default:
      // @ts-expect-error expects: Argument of type '{ readonly kind: "deployment"; }' is not assignable to parameter of type 'never'
      return assertNever(k)
  }
}
