// P6. LIF-02's scope object carrying who opened it, instead of a fourth scope type.
// Claims under test: the actor is a required closed union; a consumer that must answer for every
// actor stops compiling when a member is added; an operator entry cannot be spelled without the
// session that granted it.
import type { PlatformSession } from './p2_grant_registry.js'

export type ScopeActor =
  | { readonly kind: 'tenant' }
  | { readonly kind: 'platform'; readonly session: PlatformSession }

declare const scopeBrand: unique symbol

export interface ActiveTenantScope {
  readonly [scopeBrand]: true
  readonly tenantId: string
  readonly entry: 'request' | 'job' | 'command' | 'tick'
  readonly expiresAt: number
  readonly actor: ScopeActor
}

declare function assertNever(x: never): never

// The audit writer's choice of row per actor is total.
export const ENTRY_AUDIT: Record<ScopeActor['kind'], 'none' | 'platform-tenant-entered'> = {
  tenant: 'none',
  platform: 'platform-tenant-entered',
}

export function attribute(scope: ActiveTenantScope): string {
  switch (scope.actor.kind) {
    case 'tenant':
      return 'tenant'
    case 'platform':
      return scope.actor.session.principal.kind === 'operator'
        ? `operator:${scope.actor.session.principal.id}`
        : `system:${scope.actor.session.principal.name}`
    default:
      return assertNever(scope.actor)
  }
}

// Mutant: a literal scope, with or without an actor, lacks the brand.
// @ts-expect-error expects: Property '[scopeBrand]' is missing
export const forged: ActiveTenantScope = { tenantId: 't', entry: 'request', expiresAt: 0, actor: { kind: 'tenant' } }

// Mutant: an operator actor without the session that granted it does not type.
// @ts-expect-error expects: Property 'session' is missing in type '{ kind: "platform"; }'
export const orphanActor: ScopeActor = { kind: 'platform' }

// Mutant: a third actor kind added to the union and not to the table.
type WiderActor = ScopeActor | { readonly kind: 'impersonator'; readonly user: string }
// @ts-expect-error expects: Property 'impersonator' is missing
export const WIDER_AUDIT: Record<WiderActor['kind'], 'none' | 'platform-tenant-entered'> = ENTRY_AUDIT
