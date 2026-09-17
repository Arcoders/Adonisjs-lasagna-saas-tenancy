// P4. The report's section 3.3 `LEGAL_COMBINATIONS` and `assertCombination`.
// Claims under test: the nested Record over closed arrays forces completeness (the report is right);
// the assertion is a runtime function, so a call site compiles whatever the ambient scope is (the
// report's "legal or it does not compile" is wrong for it).

const PLANES = ['tenant', 'backoffice', 'central', 'analytics'] as const
const REQUESTED = ['own', 'specific', 'all'] as const
type Plane = (typeof PLANES)[number]
type RequestedScope = (typeof REQUESTED)[number]
type RequiredScopeKind = 'active-tenant' | 'platform' | 'none'

// Completeness: a plane missing its row is a compile error.
// @ts-expect-error expects: Property 'analytics' is missing
export const MISSING_ROW: Record<Plane, Record<RequestedScope, RequiredScopeKind>> = {
  tenant: { own: 'active-tenant', specific: 'active-tenant', all: 'platform' },
  backoffice: { own: 'active-tenant', specific: 'active-tenant', all: 'platform' },
  central: { own: 'none', specific: 'none', all: 'none' },
}

// The table as the report writes it compiles.
export const LEGAL_COMBINATIONS: Record<Plane, Record<RequestedScope, RequiredScopeKind>> = {
  tenant: { own: 'active-tenant', specific: 'active-tenant', all: 'platform' },
  backoffice: { own: 'active-tenant', specific: 'active-tenant', all: 'platform' },
  central: { own: 'none', specific: 'none', all: 'none' },
  analytics: { own: 'active-tenant', specific: 'active-tenant', all: 'platform' },
}

type ActiveScope = { kind: 'active-tenant'; tenantId: string } | { kind: 'platform' } | { kind: 'none' }
declare function currentScope(): ActiveScope
export declare function assertCombination(plane: Plane, requested: RequestedScope, active: ActiveScope): void

// OBSERVED IF THIS FILE COMPILES: a fleet read on the tenant plane with no platform scope active is a
// call the compiler accepts; only the runtime throw stands between it and the query.
assertCombination('tenant', 'all', currentScope())
assertCombination('tenant', 'all', { kind: 'none' })
