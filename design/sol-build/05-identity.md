# 05 Identity: one authority, two halves, and one value meaning two things

Deciding which tenant a request belongs to is the first thing sol does and the thing every other
guarantee rests on. This surface is in better shape than the project's own documentation says, and
the one real defect is the family this bundle is named after.

## 1. What already ships

**There is one resolution authority, and it is the chain.** `extensions/request.ts:181` says so:

> There is no separate legacy switch to fall to any more: resolution has ONE authority (the chain),
> and the host-allowlist / UUID-border math lives in the resolvers alone.

This corrects two documents. `CLAUDE.md` still describes `resolveTenantId` as "the synchronous legacy
switch" with the chain as "the modern path", and an earlier draft of `00-foundation.md` listed
removing the switch as work. **Observed: the switch is gone.** A configuration naming a solitary
`resolverStrategy` builds a registry from it and resolves through the real chain, so the five
strategies are five resolvers rather than five branches.

That matters beyond the correction: the thing the old plan and the inventory would both have
scheduled as a wave has already been done, and a design pass that had only read the documentation
would have planned it again.

Also shipping and carried across:

- **`TenantResolverRegistry`**, seeded at boot, walked in order.
- **The UUID border inside the resolvers.** Every id the chain returns has passed the UUID check and
  is lowercase-canonical, so the attribution decision and the routed connection agree on one id. A
  non-UUID header value never becomes an attribution key.
- **`guard.resolver_chain`** and **`guard.resolution_safety`** in the Isthmus, the second raising
  configuration risks at boot.
- **A declared `trust` on every built-in resolver.** **Observed**, `services/resolvers/builtins.ts`:
  `header` (`:56`), `path` (`:119`) and `request-data` (`:181`) declare `trust: 'client'`, and
  `subdomain` (`:80`) and `domain-or-subdomain` (`:145`) declare `trust: 'host'`. A resolver whose id
  arrives in a header, a path segment or request data is client-controlled, and a swapped id is a
  cross-tenant read unless the host's `authorizeTenantAccess` hook rejects the principal.
  `trust: 'client'` is the value `11-config-boot.md`'s CFG-05 reads: a chain containing one, with no
  hook and no `acknowledgeNoMembershipGate`, does not boot in any environment, and a chain of
  host-trust resolvers alone does not trigger it. This bullet is added under the audit of 2026-09-14
  (`AUDIT-2026-09-14.md`, finding 3), whose evidence cites the path resolver's declaration at `:66`;
  **Observed**, that line is the header resolver's `return`, and the path resolver declares at `:119`.
- **Per-request memoisation** under a private `Symbol`, with `__setMemoizedTenant` as the single
  sanctioned test seam. `:439` records that a falsy result memoises once rather than recomputing on
  every read, which is a real bug already found and fixed.
- **`guard.tenant_identifier`**, the highest-severity guard in the registry, on the path where a
  tenant id reaches quoted PostgreSQL DDL and Redis key segments.

## 2. The gap

**One value carries two meanings on the synchronous half.**

There are two entry points into the same chain. `resolveTenant(request)` is async and returns a
string, a `{ domain }` envelope, or `undefined`. `resolveTenantId(request)` is its synchronous twin,
used by the three call sites that cannot await: the tenant adapter, the rate limiter and metrics.

The docblock states the consequence plainly:

> a `domain` hit yields no sync id (it needs an async repository lookup) and degrades to `undefined`.

So `undefined` means **either** "this request names no tenant" **or** "this request names a tenant by
custom domain and I would need a database round trip to tell you which". Those are opposite
situations. The first is a central-plane request. The second is a tenant request whose tenant the
synchronous caller cannot see.

Three consumers branch on that value:

- **The tenant adapter** treats `undefined` as no tenant, which for a custom-domain request means a
  model query does not route to the tenant. That path is protected: the adapter fails closed when the
  connection is missing. The failure is correct and the diagnosis an operator gets is not.
- **Rate limiting** attributes the hit to no tenant, so a custom-domain deployment's limits bucket
  differently from a subdomain deployment's, silently.
- **Metrics** attributes the same way, so a custom-domain tenant's usage is not counted against it.

This is `01-diagnosis.md`'s condition two, on the most-used path in the package: **the return type
has no room for "I know there is a tenant and I cannot name it synchronously".**

It is a smaller defect than the ones in `07-lifecycle.md` and `10-platform.md`, and it is here because
it is the same defect, on the surface where the family is easiest to see and cheapest to fix.

## 3. The invariants

**IDN-01. The synchronous resolver's inability to answer is its own result.**

*Statement.*

```ts
export type SyncTenantResolution =
  | { readonly kind: 'tenant'; readonly id: TenantId }
  | { readonly kind: 'none' }
  | { readonly kind: 'needs-async'; readonly by: 'domain' }
```

*Altitude.* Replaces three consumers each independently deciding what `undefined` means, and it
replaces the fourth consumer nobody has written yet.

*Mechanism.* An object union, per `00-foundation.md` section 5, because
`strict-boolean-expressions` is not enabled and a string union would let `if (id)` keep compiling.
Each of the three consumers gets a `Record` over the closed kind array, so a fourth kind is a compile
error at all three.

*Why the pattern becomes inexpressible.* A consumer cannot treat "resolvable only asynchronously" as
"absent", because they are different members and the compiler makes it handle both.

*Fail posture.* Per consumer, and they genuinely differ, which is the argument for the union rather
than against it. The adapter is **fail-closed**: `needs-async` refuses rather than falling through to
a central-plane query. Rate limiting is **fail-closed** to the strictest bucket, because attributing
a tenant request to the anonymous bucket is the direction that lets a tenant exceed its limit.
Metrics is **fail-open with a counter**, because dropping a metric must not fail a request, and the
counter is how an operator learns their custom-domain traffic is unattributed.

*Mutant.* Resolve a custom-domain request synchronously and assert the adapter refuses rather than
returning a central-plane client. Null mutant: a request with genuinely no tenant, which must still
reach the central plane.

*Guard.* The three `Record`s, plus a spec that the metrics counter increments.

*Additive or breaking.* Breaking. `resolveTenantId` is exported from the root barrel and is described
in its own docblock as "the package's single helper from request to tenant id", so this is a
crosswalk row. It has few external consumers: the demand set shows the three internal ones and no
satellite importing it.

**IDN-02. A custom-domain deployment is told, once, at boot.**

*Statement.* When the resolver chain contains a domain resolver, boot emits one diagnostic saying
that synchronous attribution will return `needs-async` for those requests and naming the three
consumers.

*Altitude.* Replaces an operator discovering, from a metrics dashboard six months later, that one
class of tenant is unattributed.

*Mechanism.* A boot-time derivation: the chain's composition is known at boot, so this is computed
rather than configured. `guard.resolution_safety` already raises configuration risks at boot and this
is one more.

*Why the pattern becomes inexpressible.* A deployment cannot be in this state silently, because the
condition is derivable from the chain and the check reads the chain.

*Fail posture.* Announce only, never refuse. A custom-domain deployment is supported and this is a
property of it, not an error.

*Mutant.* Configure a domain resolver and assert the diagnostic appears; configure only a subdomain
resolver and assert it does not.

*Additive or breaking.* Additive.

**IDN-03. The memoised tenant and the resolved id cannot disagree.**

*Statement.* The per-request memo holds the tenant model, and the synchronous id resolution reads the
memo when it is populated rather than re-walking the chain.

*Altitude.* Replaces the possibility that a request resolves one way through `request.tenant()` and
another through `resolveTenantId`, which is currently prevented by both reading the same chain and is
not enforced.

*Mechanism.* The memo becomes the authority once populated, and the chain is walked only to populate
it.

*Why this is weaker than it looks, stated.* Both paths already walk the same registry, so a
disagreement requires the chain to be non-deterministic within a request, which would require a
resolver reading mutable state. That is possible for a host-supplied resolver and it is not likely.
This invariant closes a hole nobody has fallen into, and its real value is that it removes one of the
two walks on the hot path.

*Fail posture.* Not applicable.

*Mutant.* A resolver returning a different id on its second call within one request: after IDN-03, the
second call never happens.

*Additive or breaking.* Additive.

## 4. Fix order

IDN-01 before IDN-02, because the diagnostic names the result kind.

IDN-03 independently, and it is the lowest priority item in this document.

## 5. Acceptance

- Red first: a spec resolving a custom-domain request through `resolveTenantId` and asserting it
  returns `undefined`, indistinguishable from a request with no tenant. It passes today.
- The three consumers are total over the resolution kinds, and adding a fourth kind fails to compile
  in all three.
- A custom-domain request under rate limiting buckets to the strict bucket, not the anonymous one.
- Boot emits exactly one diagnostic for a chain containing a domain resolver, and none otherwise.
- The metrics unattributed counter increments for a custom-domain request, and an operator can see it.

## 6. The honesty bound

- **The single-authority claim is observed**, from `extensions/request.ts:181`, and it corrects
  `CLAUDE.md`, which still describes a legacy switch. The correction to this bundle's own
  `00-foundation.md` is recorded there rather than silently edited.
- **The three synchronous consumers are named in the docblock and were not independently traced.**
  There may be a fourth.
- **The consequences listed in section 2 are inferred**, not observed. That a custom-domain request's
  rate limit buckets to the anonymous bucket follows from `undefined` reaching the limiter, and no
  test was run to see it happen. This is the claim in this document most likely to be wrong in
  detail, since the limiter may have its own fallback.
- **No claim about the UUID border was re-verified.** That every id has passed it is read from the
  docblock, and `guard.tenant_identifier` is the runtime backstop either way.

## 7. Open decisions owned by the user

1. **Should the adapter refuse, or should it resolve asynchronously?** `modelConstructorClient` is
   synchronous because Lucid's adapter interface is. Recommended: refuse, per IDN-01, since making it
   async is a Lucid-shaped change sol does not control. The cost is that a custom-domain deployment
   must ensure the middleware has run, which it must anyway.
2. **Is `needs-async` reachable for anything but `domain`?** Not today. Recommended: keep the `by`
   field a closed union with one member, so a second async-only resolver has somewhere to declare
   itself rather than reusing `domain`.
3. **Does `resolveTenantId` keep its name?** It returns a result object after IDN-01, so the name reads
   as a lie. Recommended: rename to `resolveTenantSync`, which is `00-foundation.md`'s fifth forcing
   construct: the old call site stops resolving, so a consumer cannot silently keep treating the
   result as an id.
