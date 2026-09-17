// P1. The report's capability vocabulary, spelled exactly as section 1.4 writes it.
// Claim under test: an authorization vocabulary opened with `(string & {})` accepts a misspelled
// capability silently, and a switch over it cannot be exhaustive.

export const PLATFORM_CAPABILITIES = [
  'analytics:read',
  'analytics:compare',
  'tenant:list',
  'tenant:read',
  'tenant:support',
  'tenant:financial',
  'tenant:pii',
  'tenant:impersonate',
  'audit:read',
  'audit:cross-tenant',
] as const

export type PlatformCapability = (typeof PLATFORM_CAPABILITIES)[number] | (string & {})

declare function runAsPlatform<T>(
  operator: string,
  options: { capabilities: readonly PlatformCapability[]; reason: string },
  fn: () => Promise<T>
): Promise<T>

// OBSERVED IF THIS FILE COMPILES: the typo 'analytics:raed' is accepted. No @ts-expect-error here on
// purpose; the build exiting 0 is the observation.
export const typoAccepted = runAsPlatform('alice', { capabilities: ['analytics:raed'], reason: 'r' }, async () => 1)

declare function assertNever(x: never): never

export function describe(c: PlatformCapability): string {
  switch (c) {
    case 'analytics:read':
    case 'analytics:compare':
    case 'tenant:list':
    case 'tenant:read':
    case 'tenant:support':
    case 'tenant:financial':
    case 'tenant:pii':
    case 'tenant:impersonate':
    case 'audit:read':
    case 'audit:cross-tenant':
      return c
    default:
      // The remainder is `string & {}`, not `never`, so exhaustiveness cannot be asserted.
      // @ts-expect-error expects: not assignable to parameter of type 'never'
      return assertNever(c)
  }
}

// A total map keyed on the open type itself still requires every literal (audit finding 7 confirmed
// again), which is why the opening reads as harmless...
// @ts-expect-error expects: Property '"audit:cross-tenant"' is missing
export const owners: Record<PlatformCapability, string> = {
  'analytics:read': 'reporting',
  'analytics:compare': 'reporting',
  'tenant:list': 'admin',
  'tenant:read': 'admin',
  'tenant:support': 'sol',
  'tenant:financial': 'billing',
  'tenant:pii': 'compliance',
  'tenant:impersonate': 'impersonation',
  'audit:read': 'sol',
}

// ...and it is not: OBSERVED IF THIS FILE COMPILES, a misspelt key reads through the same map.
export const misspeltLookup = owners['analytics:raed']
