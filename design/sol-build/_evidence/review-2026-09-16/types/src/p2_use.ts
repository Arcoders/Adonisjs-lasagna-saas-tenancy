// P2, consumer half.
import type { HttpContext } from '@adonisjs/core/http'
import { HttpContextFactory } from '@adonisjs/core/factories/http'
import './p2_satellite_augments.js'
import {
  runAsPlatform,
  assertNever,
  PlatformSession,
  type OperatorRequest,
  type PlatformGrant,
} from './p2_grant_registry.js'

declare const request: OperatorRequest

// Null mutant: a kernel grant and the satellite's grant compile.
export const ok = runAsPlatform(
  { operator: { request } },
  { grants: ['shared-plane:read', 'reporting:read'], reason: 'dashboard', horizonMs: 60_000 },
  async (s) => s.id
)

// Mutant: the typo the report's spelling accepts is refused here.
export const typo = runAsPlatform(
  { operator: { request } },
  // @ts-expect-error expects: Type '"reporting:raed"' is not assignable to type 'keyof PlatformGrantRegistry'
  { grants: ['reporting:raed'], reason: 'dashboard' },
  async () => 1
)

// Mutant: an empty grant list does not compile, so "a session that may do nothing" is not spelled.
export const empty = runAsPlatform(
  { operator: { request } },
  // @ts-expect-error expects: Source has 0 element(s) but target requires 1
  { grants: [], reason: 'dashboard' },
  async () => 1
)

// Mutant: a horizon is a number of milliseconds, and the ledger caps it (the engine run's N20).
export const horizon = runAsPlatform(
  { operator: { request } },
  // @ts-expect-error expects: Type 'string' is not assignable to type 'number'
  { grants: ['tenant:enter'], reason: 'support', horizonMs: '5m' },
  async () => 1
)

// Mutant: a fresh literal carrying an operator id is an excess property.
export const forged = runAsPlatform(
  // @ts-expect-error expects: 'id' does not exist in type '{ readonly request: OperatorRequest; }'
  { operator: { request, id: 'alice' } },
  { grants: ['tenant:enter'], reason: 'support' },
  async () => 1
)

// Residue, OBSERVED IF THIS FILE COMPILES: the same object held in a variable is not fresh, so the id
// rides along. It names nobody, since the source type has no member for it and the host's resolver
// reads the request alone; the excess-property error above is a courtesy, not the control.
const named = { operator: { request, id: 'alice' } }
export const notFresh = runAsPlatform(named, { grants: ['tenant:enter'], reason: 'support' }, async () => 1)

// Mutant (panel 2): a source held in a variable that carries both shapes is refused.
const bothShapes = { operator: { request }, system: { entry: 'job' as const, name: 'nightly' } }
export const both = runAsPlatform(
  // @ts-expect-error expects: Types of property 'system' are incompatible
  bothShapes,
  { grants: ['tenant:enter'], reason: 'support' },
  async () => 1
)

// Mutant: a request the caller builds is not an operator request. It is held in a variable so the
// refusal is the brand's and not the excess-property check's, which a fresh literal would hit first.
const madeUpRequest = { auth: { user: { id: 'mallory' } } }
export const madeUp = runAsPlatform(
  // @ts-expect-error expects: Property '[requestBrand]' is missing
  { operator: { request: madeUpRequest } },
  { grants: ['tenant:enter'], reason: 'support' },
  async () => 1
)

// Mutant: a context the framework's own factory builds, with no cast, is not one either.
const fabricated: HttpContext = new HttpContextFactory().create()
export const factoryContext = runAsPlatform(
  // @ts-expect-error expects: Property '[requestBrand]' is missing
  { operator: { request: fabricated } },
  { grants: ['tenant:enter'], reason: 'support' },
  async () => 1
)

// Residue, OBSERVED IF THIS FILE COMPILES: the brand's one runtime source must answer for a context
// it never dispatched, because the factory above compiles and a lookup by context is all the type
// can ask for. The answer is a result object, so "not dispatched" is a member and not a null.
declare function operatorRequestOf(
  ctx: HttpContext
): { readonly kind: 'dispatched'; readonly request: OperatorRequest } | { readonly kind: 'not-dispatched' }
const looked = operatorRequestOf(fabricated)
export const throughTheLookup =
  looked.kind === 'dispatched'
    ? runAsPlatform({ operator: { request: looked.request } }, { grants: ['tenant:enter'], reason: 'support' }, async () => 1)
    : null

// Residue, OBSERVED IF THIS FILE COMPILES: a double cast fabricates the brand, as it does every brand.
export const doubleCast = runAsPlatform(
  { operator: { request: {} as unknown as OperatorRequest } },
  { grants: ['tenant:enter'], reason: 'support' },
  async () => 1
)

// Mutant: a session cannot be constructed or spelled as a literal.
// @ts-expect-error expects: Constructor of class 'PlatformSession' is private
export const constructed = new PlatformSession('id', { kind: 'operator', id: 'a' }, ['tenant:enter'], 0)
// @ts-expect-error expects: Property '[sessionBrand]' is missing
export const literal: PlatformSession = { id: 'x', principal: { kind: 'operator', id: 'a' }, grants: [], expiresAt: 0 }

// The satellite's member reaches totality: a map with the four kernel grants and without it does not
// compile...
// @ts-expect-error expects: Property '"reporting:read"' is missing
export const enforcedBy: Record<PlatformGrant, string> = {
  'shared-plane:read': 'sol ISO-13 platform policy',
  'shared-plane:write-unattributed': 'sol ISO-14 unattributed write policy',
  'tenant:enter': 'sol SCP-05 enterTenant',
  'audit:read': 'sol WRM-11 chain table policy',
}

// ...and a switch over the closed union is exhaustive, so a new member breaks it.
export function owner(g: PlatformGrant): string {
  switch (g) {
    case 'shared-plane:read':
    case 'shared-plane:write-unattributed':
    case 'tenant:enter':
    case 'audit:read':
      return 'sol'
    case 'reporting:read':
      return 'reporting'
    default:
      return assertNever(g)
  }
}
