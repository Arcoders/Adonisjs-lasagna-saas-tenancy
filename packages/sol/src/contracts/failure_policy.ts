/**
 * CTR-08's failure postures: one closed array, and it imports NOTHING.
 *
 * WHAT MOVED AND WHY IT MOVED HERE. Until wave 6 this vocabulary was a bare two member union in
 * `src/observability/failure_policy.ts`, with no array behind it and no second reader able to derive
 * anything from it. `12-contracts.md`'s CTR-08 calls that the two vocabularies over one axis it
 * exists to end: `02-boundary.md`'s BND-03 declares a satellite's `whenAbsent` posture with THREE
 * members, section 4 of the contracts document already uses the third for `TenantCache`, and the
 * published union had two. The array is the single place that answers both, and it sits in
 * `src/contracts/` beside the tracer, the breaker, the cache and the queue because a vocabulary a
 * satellite has to import must not drag a module graph in behind it. `24-layout.md` gives this
 * directory to `/observability`, so the declaration is published from here directly rather than
 * through a binding: a value in `src/adapters/` would be refused by ABI-08, and nothing here is an
 * adapter.
 *
 * THE THIRD MEMBER IS A POSTURE AND NOT A FLAG, which is section 8's decision 4 and the reason this
 * lands as a break rather than as an addition. `fail-open-announced` is fail-open plus the operator
 * being told, and the telling is the mechanism rather than the decoration: without it the cache's
 * row in section 4's matrix would be a silent correctness downgrade, several pods serving stale
 * reads with nobody informed. An announce flag orthogonal to a two member posture would have let a
 * host configure "announced fail-closed", which means nothing, and would have left every consumer
 * reading two fields to learn one thing.
 *
 * WHAT THE ARRAY BUYS, stated narrowly because CTR-08 is explicit that it is easy to overstate.
 * Keying a total map on `(typeof FAILURE_POLICIES)[number]` says where the vocabulary lives; it is
 * NOT what keeps the map total, because the compiler keeps a `Record` total over the closed type
 * just as well, which the audit of 2026-09-14 compiled rather than read (`AUDIT-2026-09-14.md`,
 * finding 7). What the array genuinely buys is a set a boot validator can derive, so a posture
 * cannot be accepted from a host's config by one list and branched on by another, and a single
 * place to add a fourth member when the day comes.
 *
 * THE ONE SPELLING THAT COLLAPSES THIS, and it is the one `check-closed-record-keys.mjs` scans for.
 * Opening the alias with `(string & {})` keeps every `Record` total and costs only `switch`
 * exhaustiveness, which the compiler reports itself because `assertNever` over the branded remainder
 * does not typecheck. Opening it with a bare `| string` collapses the union to `string`, which lets
 * a `Record` accept `{}` and leaves a `switch` nothing to check, and no compiler will say a word.
 * That is the spelling the scan refuses, in this file and anywhere in the workspace that names the
 * alias beside a bare `string`.
 *
 * `whenAbsent` IS NOT IN THIS TREE YET and this file does not pretend otherwise. BND-03's field is
 * declared in `02-boundary.md` and nothing under `src/` carries it, so today the array serves one
 * axis and types the second the day that invariant lands. Saying so is cheaper than a reader
 * discovering it.
 */

// @sol-invariant CTR-08 record
// CTR-08's closed array and the union derived from it. The span covers BOTH, because the property
// this invariant asks for is that the two cannot drift: an array beside a hand-written union is the
// two vocabularies over one axis the block exists to end, and that is a defect of the PAIR rather
// than of either declaration. So declaring the union by hand, or adding a member to the array
// without the union following, moves this fragment's hash.
/**
 * Every posture a subsystem may take when a backing dependency such as Redis or PostgreSQL is
 * unavailable, closed and ordered from the strictest to the loudest.
 *
 * `fail-closed` rejects the request and preserves correctness, typically as a 503 with a
 * `Retry-After`. `fail-open` keeps the request available by skipping whatever the failed dependency
 * was for, which is the right answer wherever losing the check harms no data. `fail-open-announced`
 * does the same and guarantees the operator hears about it, because the degradation it covers is one
 * a host must not be able to silence.
 */
export const FAILURE_POLICIES = ['fail-closed', 'fail-open', 'fail-open-announced'] as const

/**
 * How a subsystem reacts when a backing dependency errors out, as the element type of
 * {@link FAILURE_POLICIES}.
 *
 * Declared from the array rather than beside it, so the two cannot drift: a member added to the
 * array is a member of this type in the same edit, and a consumer that branches on the value gets a
 * compile error at its `switch` until it decides what the new posture means. The type stays closed
 * on purpose. Sol owns the whole posture space, a host does not invent a fourth one, and opening it
 * so that the scan would bite would be inventing the hazard the guard then catches.
 */
export type FailurePolicy = (typeof FAILURE_POLICIES)[number]
// @sol-invariant-end CTR-08
