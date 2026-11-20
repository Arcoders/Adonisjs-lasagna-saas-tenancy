# The write that names its tier, and the reader that disagreed with it

**2026-11-20.** CTR-10 lands in `12-contracts.md` section 3, with its entrant, the AI satellite's
D9-I1, in `packages/ai`. Nothing is pushed; this repository has no remote.

This record exists because CTR-10 is a NEW invariant, and a new invariant is neither of the two
things `invariant-bodies.hash.json` knows how to clear: it is not an editorial edit, because it adds
a requirement, and it is not a moved body. The route the ledger leaves is the one ANC-08 took when it
was added: a provenance sentence naming a record, and the record owing a behaviour-only closing
round. Section C is that round.

## A. What landed, and what the audit had already filed

`AUDIT-2026-09-14.md`'s finding 22, priority 2, reads: "CTR-09 gives cache reads a mode and gives
writes none ... or the seam that CTR-09 exists to publish cannot carry its first consumer." It sat
for sixty-seven days and was found again from the other end, by that consumer discovering it had
nothing to read.

`TenantCache.write` answers `Promise<void>`. **Observed on `bentocache@1.6.1`**: `CacheStack.set`
writes the local layer, computes `l2Success`, uses it only to gate the invalidation-bus publish and
returns `true` regardless, and `RemoteCache#tryCacheOperation` swallows a remote fault into a fallback
exactly when the stack has a local layer to fall back on. So a dead shared layer produces a resolved
write that landed in one process, and the one caller whose correctness rests on the difference is a
GDPR response-cache purge.

CTR-10 is a second invariant rather than a widening of CTR-09 because that block's statement,
mechanism and mutant are all about a READ. It adds `writeShared`, answering a three-member tier, and
`sharedTier()`, answering whether a shared layer exists at all. The second member is the round's and
section C says why.

## B. The entrant, and why it lands in the same commit

CTR-09's guard field states the rule for its own mode and CTR-10 inherits it: the member lands in the
wave that lands a consumer entering it, carries no `@publishedFor` tag, and is deleted rather than
tagged if that consumer leaves. The entrant is D9-I1: `AiIdempotencyStore` gains `setShared` as a
required member, `#writeEntry` selects its write from a `Record<FailurePolicy, StoreWrite>` whose
fail-closed arm is the only one reaching it, `#currentEpoch` selects its read the same way, and
`bumpEpoch` writes through the tier-reporting seam.

**One divergence from the AI bundle's own N1 is recorded at the code rather than here.** That
invariant deletes `bumpEpoch`'s read-back, on the measured ground that "bentocache exposes no
L1-bypassing read: what is deleted is not a control but the appearance of one". B3 built one on
2026-11-20, so the premise is false in this tree and the read-back is kept. The two halves answer
different questions: the write's verdict says the shared layer ACCEPTED these bytes and the read says
it SERVES them.

## C. The closing round

**Behaviour-only closing round, 2026-11-20.** Four lenses, each in its own frozen git worktree at
`0490fa8` under `C:\lasagna-round`, with `node_modules` installed and no source file shared between
them. One lens was given a side and told to build the strongest case that the change made a running
host worse off, which is `00-foundation.md`'s discipline rule 14 as this repository has measured it
four times.

Forbidden to its lenses: findings about wording, prose, docblock style, counts, citations, spelling,
test naming, specification text and evidence scripts. One thing was asked for instead, a concrete
sequence of events in which the built system does something incorrect, with the host named, the calls
in order, and the wrong outcome; and a finding that would change a mechanism had to be REPRODUCED
before it could be claimed, with anything merely argued marked as such.

It returned 24 lens items deduplicating to **13 numbered findings**, twelve of them blocking. Every
blocking finding was reproduced by running. One lens had a live Redis and two had RESP stubs, which
is why section D exists.

1. **The fail-closed epoch read did not agree with its own writer.** **Confirmed**, by four lenses
   independently and proved by plant in two of them. A `shared-only` read on a host with no peer
   answers a MISS, which the AI's reader turned into the never-bumped epoch, so that host's
   fail-closed keyspace was pinned there and no purge could move it: `bumpEpoch` reported success
   and a paid, PII-bearing review hold stayed collectable for the rest of its TTL. On a host with
   `resilience.idempotency.policy: 'fail-closed'` one purge attempt also killed `Idempotency-Key`
   replay protection permanently, so every retry paid the provider again.
2. **The single-pod hatch was inert on every host that had the peer.** **Confirmed.** It was
   consulted only when judging a write, and the READ refused first, so the host class the hatch's own
   docblock was written for got nothing from it. Taken with item 1 the hatch was exactly inverted:
   unreachable where it was needed, and where it did fire it unlocked a purge that did not purge.
3. **A host with no cache peer lost its whole review-hold path.** **Confirmed.** `writeShared`
   answers `local-only` there by construction, so the fail-closed write refused unconditionally:
   every document needing human review returned 503 instead of 428, permanently, from the moment of
   upgrade, on a configuration this kernel advertises as supported, and asymmetrically, since the
   collect still worked.
4. **`bumpEpoch`'s read-back asked an exclusivity question.** **Confirmed**, reproduced through the
   real `AiComplianceService`. It compared against the value THIS call wrote, so two concurrent
   purges of one tenant made the loser report `epoch: failed`; because memory, companion sessions and
   embeddings all declare `requires: ['epoch']`, a right-to-erasure run then deleted NOTHING of the
   person's data while the rotation it needed was already in place. On the tenant-deleted path no
   retry can succeed, because the schema is gone.
5. **`maxRetriesPerRequest: 1` made an ordinary cache write silently diverge the fleet.**
   **Confirmed.** A `TenantCache.write` spanning a 1.5 second Redis blip went from slow and correct,
   1534 ms with the value on the shared tier and the publish sent, to fast and wrong, 76 ms with
   nothing on the shared tier, no publish, no return value and no announcement. Host application
   code, not the AI path.
6. **The same option moved a pre-existing fatal window from about 11.3 seconds to about half a
   second.** **Confirmed.** `bentocache`'s `Bus` constructor fires `subscribe` as an un-awaited
   promise and the Redis transport rethrows, so a failed subscribe is an unhandled rejection nothing
   here can catch; Node's default is fatal. The rejection is not this change's and reproduces with
   the library's defaults, which the live-Redis lens established.
7. **The invalidation publish is not what a tier-reporting write promises.** **Confirmed** in
   mechanism, with a disclosed artificial reproduction. The publish is gated on the configured
   stack's own remote leg and `set` hides the result, so bytes can be on the shared tier with no
   invalidation sent.
8. **The doctor check was silent in exactly the state that breaks.** **Confirmed.** Its whole body
   reported only when the hatch was already set, while its stated purpose was that an operator should
   not meet the posture in production and reach for the nearest config field.
9. **The hatch's own sentence was unreachable in production.** **Confirmed.** The real
   `ResilienceService` catches any throw from `run` and raises its own exception under this policy,
   so the generic message shipped and the only operator-facing pointer to the escape hatch existed
   under the test double alone.
10. **A Redis outage was reported as a corrupt stored value.** **Confirmed.** `unreachable` folded to
    `null` and hit the branch written for a non-string, so a blip told an operator to go looking for a
    corrupt epoch. Before this rail the message was accurate.
11. **`tier: 'unknown'` is effectively dead with the library as installed.** **Confirmed** by two
    lenses. `CacheStack.set` never rejects and never answers `false`, so the only live producer is the
    satellite adapter's outer `catch`. The arm stays because the conservative reading demands it, and
    the sol fake's route to it models a state the library cannot be in.
12. **A refused purge was not the clean abort the compliance service claims.** **Confirmed.** The
    degraded write wrote its fallback map before answering, so a refusal left the epoch rotated for
    every fail-open reader of a purge the operator was told had failed.
13. **Four costs are not defects, and are declared where a reader meets them rather than repaired.**
    **Confirmed** as measurements and **Withdrawn** as findings: every approval collect pays a Redis round trip it used to answer from memory, the
    hold-write race window grew from microseconds to a round trip, the realized bound on a blackholed
    server is about four times `connectTimeout` rather than one, and the compile break on two
    published interfaces reaches no host today because nothing is published.

**Retracted, and the round was asked for these explicitly.** The healthy two-pod purge WORKS,
measured against a live Redis with two real cache instances, so the rail does what it says on a
healthy peer host. `maxRetriesPerRequest` does NOT break the bus subscriber: construction connects
nothing and a forty second idle produced no event with or without it. The new constants do NOT cause
the fatal rejection, which reproduces with the defaults. Fast-failing a cache READ is better and not
worse, since it previously hung first. Bus PUBLISHES are not lost during a blip, because the library
retries them; the harm is subscriber-side only. The extra round trip did not make the purge more
likely to fail; the fast-fail did. And the side-lens retracted the sharpest thing against its own
case: **the posture change is right in principle for a multi-pod host, because the pre-repair blip
write actually reached the shared tier after waiting rather than landing locally by luck.**

## D. What the round could not settle, and the disagreement worth keeping

**Two lenses attributed the floating rejection to the bus subscriber and the third, the only one with
a live Redis, isolated it to the configured stack's swallow path and retracted the bus attribution.**
All three agree the rejection is real, is the library's, and is pre-existing. The attribution is left
unsettled here rather than resolved by preferring a lens, because the repair taken, withdrawing
`maxRetriesPerRequest`, closes the window on either reading and does not depend on which is right.

Nothing in this repository can witness items 5, 6 or 12 as they were measured: there is no tier that
boots the real adapter against a real socket. The instruments the lenses wrote were about 150 lines
each, and `12-contracts.md`'s honesty bound already carries that debt for CTR-09.

## E. What the repair pass has no round of its own

Every item above was repaired in the two commits after `0490fa8`, and **this pass has no round of its
own**, by the user's standing decision of 2026-11-07 that ended the round-per-repair loop. So the
repairs rest on the witnesses they carry, each watched failing against a plant and restored by the
inverse edit, and not on a lens having read them. That is the same footing the pass of 2026-11-08
declared in its own section F, and it is the honest state rather than a silence: items 1 and 4 in
particular changed a mechanism after the round read it, and the cases that hold them were written
afterwards.
