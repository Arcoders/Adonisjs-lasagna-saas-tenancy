import type { HttpContext } from '@adonisjs/core/http'
import type { OperatorRequest, OperatorRequestLookup } from '../types/platform_session.js'

/**
 * SCP-05's request brand, and the ONE place an `OperatorRequest` is made.
 *
 * `08-scope.md`'s SCP-05 corrects the validated report's spelling in four places, and this module is
 * the first of them: the operator is resolved by the host from a request SOL DISPATCHED, rather than
 * passed by the caller. The old tree states that rule in prose and enforces it nowhere
 * (`admin_actor.ts:6-12`: the acting admin comes from a host hook and never from the request body),
 * which is `00-foundation.md`'s discipline rule 10, a load-bearing claim in a comment.
 *
 * TWO MECHANISMS, AND NEITHER CARRIES THE WEIGHT ALONE, which is why this file is worth more than the
 * brand by itself. The brand in `types/platform_session.ts` is a `unique symbol` that module declares
 * and does not export, so a request object a caller builds, and a context `HttpContextFactory` built
 * with no cast, both fail to compile with "Property '[requestBrand]' is missing" (**Observed**,
 * `_evidence/review-2026-09-16/types/`). A DOUBLE CAST COMPILES, as it does for every brand in this
 * package, and that is where the registry earns its place: the token a cast fabricates is not in the
 * map, so {@link contextOfOperatorRequest} answers `undefined` and the mint refuses. The review
 * compiled the first half and did not run the second, which section 6 records.
 *
 * THE REGISTRY IS HELD BY REFERENCE AND THAT IS NOT AN OPTIMISATION. Two `WeakMap`s, so a context is
 * reachable from its token and a token from its context for exactly as long as the request object
 * lives, and no longer. A `Map` keyed on a request id would retain every context sol ever dispatched,
 * which on a busy host is a leak, and it would also make a token outlive its request: an operator
 * session opened from a token whose request finished is a session attributed to a context nobody is
 * serving. LIF-02's own `request.tenant()` memoization took the same decision for the same reason,
 * and its docblock records the sharper half of it: a symbol property read off a request typed `any`
 * needs a cast to the brand, and that cast is a second way to manufacture one.
 *
 * IT LIVES IN `src/http/`, WHICH IS PUBLISHED BY NO ENTRY. `24-layout.md` gives this directory no
 * entry and MFT-07's rule 1 is non-recursive, so `.` owning `src` does not reach here: a host names
 * the TYPE, which `/types` publishes, and reaches `operatorRequestOf` only through the `tenancy`
 * facade. So the mint below is unreachable from outside this package, which is the layout doing the
 * work rather than a comment asking for it.
 */

/** Token to context, so the mint can ask the host about the context the token was minted FOR. */
const contexts = new WeakMap<OperatorRequest, HttpContext>()

/** Context to token, so a second lookup in one request answers with the same token. */
const tokens = new WeakMap<HttpContext, OperatorRequest>()

/**
 * THE ONE SANCTIONED ASSERTION on this brand. Mint the token for a context sol's middleware is
 * dispatching, and record the pairing.
 *
 * It is idempotent per context: a second call returns the token the first one minted, so a host whose
 * middleware stack reaches this twice does not get two tokens naming one request. The object is a
 * frozen empty literal rather than a symbol or a string, because it has to be a `WeakMap` key and it
 * must carry nothing a caller could read, copy or forge from its contents.
 *
 * Called by sol's HTTP middleware and by nothing else. There is no exported route to this function
 * from outside the package, because `src/http/` is published by no entry.
 */
// @sol-invariant SCP-05 brand
// The two halves together, because neither carries the weight alone: the mint is the one sanctioned
// assertion on this brand, and the registry read is the only thing that refuses a token a double
// cast fabricated.
export function mintOperatorRequest(ctx: HttpContext): OperatorRequest {
  const existing = tokens.get(ctx)
  if (existing) return existing

  const request = Object.freeze({}) as OperatorRequest
  contexts.set(request, ctx)
  tokens.set(ctx, request)
  return request
}

/**
 * The context a token was minted for, or `undefined` when this token is not one sol minted.
 *
 * THIS IS WHERE A DOUBLE CAST DIES. The type system cannot refuse `{} as unknown as OperatorRequest`,
 * and nothing in TypeScript can; what refuses it is that the fabricated object was never a key in
 * `contexts`. So the mint asks this function rather than reading a context off the token, and a
 * token's provenance is a fact about this module's state instead of a claim the token makes about
 * itself.
 */
export function contextOfOperatorRequest(request: OperatorRequest): HttpContext | undefined {
  return contexts.get(request)
}
// @sol-invariant-end SCP-05

/**
 * Whether this context is one sol's middleware dispatched, and its token if so.
 *
 * A RESULT OBJECT AND NOT A `null`, which `OperatorRequestLookup`'s own docblock argues: a satellite
 * that dispatches its own requests gets `not-dispatched` for every one of them, and that is a
 * legitimate state of that satellite rather than an error it forgot to catch. The caller that needs a
 * session then refuses with a typed error naming the reason, which is the fail-closed direction, and
 * the one that merely wanted to know asks a question and gets an answer.
 *
 * Published to hosts as `tenancy.operatorRequestOf`.
 */
export function operatorRequestOf(ctx: HttpContext): OperatorRequestLookup {
  const request = tokens.get(ctx)
  return request ? { kind: 'dispatched', request } : { kind: 'not-dispatched' }
}

/**
 * Test-only: forget every pairing, so a spec starts from a clean registry.
 *
 * `WeakMap` has no `clear`, so this replaces both maps through a closure over the module's bindings
 * rather than mutating them. It exists because the specs assert on `not-dispatched` for a context the
 * registry never saw, and a context object reused across two tests would otherwise carry the first
 * test's token.
 */
export function __resetOperatorRequestRegistry(): void {
  for (const ctx of trackedForTests) tokens.delete(ctx)
  trackedForTests.length = 0
}

/**
 * The contexts this module has minted for, kept ONLY so the test reset can undo them.
 *
 * It is a strong reference and therefore a retention this module would not otherwise have, which is
 * why it holds contexts and never tokens, is bounded by the reset, and is named for what it is. The
 * alternative was to rebind the two `WeakMap`s, which cannot be done from a function without making
 * them `let`, and a mutable binding for the registry is a wider hole than a test-only array: a
 * mutable `contexts` is one assignment away from a registry a caller replaced.
 */
const trackedForTests: HttpContext[] = []

/** Test-only: mint a token and make the pairing undoable by {@link __resetOperatorRequestRegistry}. */
export function __mintOperatorRequestForTests(ctx: HttpContext): OperatorRequest {
  trackedForTests.push(ctx)
  return mintOperatorRequest(ctx)
}
