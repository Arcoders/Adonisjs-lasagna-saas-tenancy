// P2. The spelling proposed instead: a grant vocabulary closed at every consumer's compile time,
// and opened outward by interface augmentation from the package that enforces the grant.
// Claims under test: a misspelled grant is a compile error; a satellite adds a grant without sol
// shipping it; a total map and an exhaustive switch both see the satellite's member; the operator is
// named by nothing the caller writes, and the request it is resolved from carries a brand only sol's
// HTTP middleware mints.

// The four grants sol declares, because sol's own code enforces each of them.
export interface PlatformGrantRegistry {
  'shared-plane:read': true
  'shared-plane:write-unattributed': true
  'tenant:enter': true
  'audit:read': true
}

export type PlatformGrant = keyof PlatformGrantRegistry

export type PlatformPrincipal =
  | { readonly kind: 'operator'; readonly id: string }
  | { readonly kind: 'system'; readonly entry: 'request' | 'job' | 'command' | 'tick'; readonly name: string }

// The session is a class whose constructor is private and which carries a unique-symbol brand, so it
// is refused both as a construction and as a literal.
declare const sessionBrand: unique symbol

export class PlatformSession {
  declare readonly [sessionBrand]: true
  private constructor(
    readonly id: string,
    readonly principal: PlatformPrincipal,
    readonly grants: readonly PlatformGrant[],
    readonly expiresAt: number
  ) {}
}

// A request is an operator request only when sol's middleware registered it; the type is a
// unique-symbol brand and the runtime check is the middleware's registry of dispatched contexts.
declare const requestBrand: unique symbol

export interface OperatorRequest {
  readonly [requestBrand]: true
}

// Exclusive, so a source object carrying both shapes has no representation either.
export type PlatformSource =
  | { readonly operator: { readonly request: OperatorRequest }; readonly system?: never }
  | {
      readonly system: { readonly entry: 'request' | 'job' | 'command' | 'tick'; readonly name: string }
      readonly operator?: never
    }

export declare function runAsPlatform<T>(
  source: PlatformSource,
  options: {
    readonly grants: readonly [PlatformGrant, ...PlatformGrant[]]
    readonly reason: string
    readonly horizonMs?: number
  },
  fn: (session: PlatformSession) => Promise<T>
): Promise<T>

export declare function assertNever(x: never): never
