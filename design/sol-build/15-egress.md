# 15 Egress: leaving the process, and the ceiling that is only half built

Everything sol sends outward goes through one function. This document covers that function, the URL
vocabulary behind it, the abort signals that cut it short, and the two secret primitives that travel
with it.

The one substantive gap is a byte ceiling that one satellite bundle asked for and the other silently
depends on, which is the shape that produces two incompatible ceilings later.

## 1. What already ships

`safeFetch` is one of the better-built things in core.

- **A four-member failure taxonomy**, `'refused' | 'transient' | 'tls' | 'aborted'`, and its docblock
  argues for its own existence: `retryable` is a boolean and two different failures answer it with
  no, while an operator's remedy differs (fix the allowlist, versus fix the trust store). That is
  `01-diagnosis.md`'s condition two, already found and already fixed on this surface, by the people
  who wrote it.
- **Pinned lookup**, `pinnedLookup` and `pinnedLookupAll`, so DNS rebinding between the check and the
  dial does not reach a different address.
- **`guard.outbound_fetch`** in the Isthmus registry, emitted on a refusal.
- **`TRUSTED_FETCH_HOSTS`** as a declared vocabulary rather than a literal in a branch.
- **`isInternalAddressLiteral`, `matchesDeclaredOrigin`, `validateExternalHttpsUrl`** published, so a
  satellite validates the same way core does.
- **`composeSignals` and `onRequestDisconnect`** for cancellation, used by the AI package's streaming
  spine.
- **Envelope primitives** (`sealV2WithKey`, `openV2WithKey`, `decryptWithAppKey`) and secret access
  (`readSecret`, `writeSecret`, `SECRET_CLASS`).

## 2. The gap

**One: there is no byte ceiling, anywhere.** **Observed:** `safe_fetch.ts` contains no
`maxBytes`, no content-length check, and no call to `arrayBuffer`, `text` or `json`. It returns the
response and the caller buffers, so the ceiling can only exist at the caller.

The consequence is the interesting part. `maxBytes` appears in eleven of the AI bundle's 58 files and
**zero** of Conto's 29, while the package Conto becomes already has five buffered call sites, one of
them on a user-supplied `--url`. One bundle is asking for the ceiling and the other is silently
depending on there not being one. That is exactly how sol grows an AI-flavoured `maxBytes` now and a
Conto-flavoured one in six months.

**Two: the failure union is published and total `Record`s are being written against it.**
`SafeFetchFailureKind` is exported from `/safe-fetch`, and two satellite rails compile exhaustive
maps over it. A fifth member added later reddens satellite code that has already shipped. The
inventory ranks adding that member as one of six decisions that cannot wait, and it is right for a
reason that is about ordering rather than about the member itself.

**Three: `isLoopbackUrl` is published by nothing.** **Observed:** it is declared at `url.ts:387`, used
by `safe_fetch.ts:445`, and appears in none of the twenty entry points' exported symbol sets. The AI
bundle's `05-egress.md` prescribes a fix that imports it, so **that fix does not compile today**. This
is the forgotten-export class with a consequence attached: not a type nobody can name, but a
documented repair that was never buildable.

**Four: the secret and envelope primitives are on `/internal`.** Three packages import them from a
subpath whose name asks them not to. `03-abi.md`'s A6 deletes that subpath and `/secrets` is where
they land.

## 3. The invariants

**E1. A buffered read has a required ceiling.**

*Statement.* `safeFetch` gains a buffering helper, `readBounded(response, maxBytes)`, and
`SafeFetchOptions` gains `maxBytes`. There is no default. A caller that buffers states its ceiling.

*Altitude.* Replaces five call sites in one package and eleven prospective ones in another, and
prevents the two-ceiling outcome.

*Mechanism.* A required parameter, plus a source scan that `.arrayBuffer()`, `.text()` and `.json()`
do not appear on a `safeFetch` response outside `readBounded`. The scan is what makes the parameter
unavoidable, since the response object is a standard `Response` and its methods cannot be removed.

*Why the pattern becomes inexpressible.* "I did not think about how big this could be" has no
spelling, because the helper requires the number and the scan catches the bypass. A satellite cannot
invent its own ceiling, because its own buffering does not pass the scan.

*Fail posture.* Fail-closed. Exceeding the ceiling aborts the read and throws with the new failure
kind from E2, rather than truncating, because a truncated JSON body that happens to parse is worse
than a refusal.

*Mutant.* Buffer a response with `.text()` directly: the scan goes red. Serve a body larger than the
ceiling: the read must throw with `kind: 'too-large'`, not truncate.

*Guard.* The scan, plus a fault-injection spec with an oversized body.

*Additive or breaking.* Additive to the options type, breaking for the five current buffered sites,
which must name a ceiling.

**E2. The fifth failure kind lands before any satellite ships a total map over the union.**

*Statement.* `SafeFetchFailureKind` gains `'too-large'`. The union is published and closed, and its
closed twin is the array totality mechanisms key on.

*Altitude.* Not a fix. An ordering constraint, recorded as an invariant because getting it wrong is
expensive and getting it right is free.

*Mechanism.* The member plus `SAFE_FETCH_FAILURE_KINDS` as an `as const` array beside the type, so
`00-foundation.md`'s discipline rule 12 applies: consumers key `Record`s on the array, and the type
stays available for signatures.

*Why the ordering matters.* The union is already published and two rails are being written against
it. A member added after they ship turns their exhaustive maps red, in packages that were correct
when written. Adding it now costs one line in sol and one entry in each map that does not exist yet.

*Fail posture.* Not applicable, it is a type.

*Mutant.* Add a sixth kind and assert every consumer's map fails to compile.

*Additive or breaking.* Additive in form. Breaking in effect for any total map already written, which
today is none, which is the whole argument for doing it now.

**E3. Every URL predicate the guard uses is published.**

*Statement.* `isLoopbackUrl` and the rest of `url.ts`'s predicates that `safeFetch` branches on are
exported from `/egress`.

*Altitude.* Replaces the case-by-case decision about which helper is public, which produced a
published guard whose own predicates are not.

*Mechanism.* A scan asserting that every function `safe_fetch.ts` imports from `url.ts` is exported
from `/egress`. Derived from the import list rather than from a list of names, per
`01-diagnosis.md`'s condition four.

*Why the pattern becomes inexpressible.* A satellite cannot need a predicate the guard uses and be
unable to name it, because the export set is derived from what the guard imports.

*Fail posture.* CI failure.

*Mutant.* Add a predicate to `safe_fetch.ts`'s imports without exporting it.

*Additive or breaking.* Additive.

**E4. Cancellation is one vocabulary.**

*Statement.* `composeSignals` and `onRequestDisconnect` move to `/egress` beside the fetch they cut
short, and `safeFetch`'s `aborted` kind carries the reason: the caller's signal, the timeout, or the
client disconnecting.

*Altitude.* Replaces a caller inspecting an `AbortError` to work out who cancelled, which is the
same defect as the failure taxonomy this surface already fixed, one level down.

*Mechanism.* An `abortReason` field on the error, typed as a closed union.

*Why the pattern becomes inexpressible.* "Something aborted" cannot be reported without saying what,
because the field is required on that kind.

*Fail posture.* Fail-open on the reason: an abort with no identifiable source reports `'unknown'`,
which is a member, rather than being reported as a timeout.

*Mutant.* Abort via the caller's signal and assert the reason is not `'timeout'`.

*Additive or breaking.* Additive.

## 4. Fix order

E2 first, and this is the one ordering here that cannot be reversed. Adding the union member is free
today and expensive after either satellite ships a total map. E1 then adds the throw site that uses
it.

E3 before the AI bundle is executed, since `05-egress.md`'s prescribed fix depends on it. It is one
line and it unblocks a document.

E1 after E2, because its throw needs the kind.

E4 independently.

## 5. Acceptance

- Red first: a spec importing `isLoopbackUrl` from a public subpath. It does not compile today.
- A response larger than `maxBytes` throws `kind: 'too-large'` and does not truncate. Fault-injection
  tier, against a real oversized body.
- No `.text()`, `.json()` or `.arrayBuffer()` on a `safeFetch` response outside `readBounded`,
  anywhere in the workspace.
- Every predicate `safe_fetch.ts` imports from `url.ts` is exported from `/egress`, asserted by the
  derived scan.
- `SAFE_FETCH_FAILURE_KINDS` has five members and every consumer's map is total over it.
- The five buffered sites in the package that becomes Conto each name a ceiling.

## 6. The honesty bound

- **The absence of any byte ceiling is observed** by scanning `safe_fetch.ts`. The claim that Conto's
  package has five buffered call sites, one on a user-supplied `--url`, is taken from the inventory
  and was not re-counted.
- **`isLoopbackUrl`'s absence from every entry point is observed** through `abi-supply.mjs`. The claim
  that the AI bundle's fix therefore does not compile follows from that and was not compiled.
- **The four-member union and the eleven-versus-zero `maxBytes` split are read** from source and from
  the inventory respectively.
- **E1's scan is the weakest mechanism in this document.** A caller can buffer a response it obtained
  from `safeFetch` in a way the scan does not recognise, for instance by passing it through a
  variable across functions. The scan catches the common shape and it is not a boundary. Stated here
  rather than left implied, per `00-foundation.md`'s rule that an honest weak mechanism is usable.
- Nothing here was verified by planting a mutant.

## 7. Open decisions owned by the user

1. **Does `maxBytes` have a default?** Recommended: no. A default ceiling is a number picked once for
   a caller nobody had in mind, and it is either too small for a legitimate large download or too
   large to be a control. Requiring it costs five edits today.
2. **Does the ceiling apply to streaming reads too?** Recommended: a separate option with a separate
   name, because a stream's bound is about total bytes over time and the AI package's streaming spine
   already has its own windowing. Conflating them would give one number two meanings.
3. **Does `/secrets` publish the envelope primitives, or do they go to a crypto satellite?** They are
   used by `packages/crypto` and `packages/ai`. Recommended: sol publishes them. They are primitives
   with two consumers, which is the same argument that keeps `WormLedgerWriter` in sol, and moving
   them would make `ai` depend on `crypto` for reasons unrelated to encryption.
