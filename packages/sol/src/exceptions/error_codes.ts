/**
 * CTR-07's error codes: one closed array, and it imports NOTHING.
 *
 * WHAT THIS EXISTS FOR, measured rather than asserted. Every failure sol raises already carried a
 * stable code, and every one of them lived as `static readonly code` on its own class, so the only
 * way to learn a code was to import the class AS A VALUE. `12-contracts.md`'s CTR-07 measured what
 * that costs downstream: `packages/ai` retypes two of them by hand at `stream_extension.ts:969-970`
 * rather than import an exception class it does not otherwise need. A satellite matching on a code
 * should not have to pull a class, its base class and that base's module graph in behind it, and this
 * module is what makes the vocabulary importable on its own. It imports nothing, so its transitive
 * graph is empty, which is the property the acceptance criterion names and the reason a satellite can
 * take it at any cost it likes.
 *
 * THE SET IS THE TREE'S AND NOT A WISH LIST. The 39 members below were read off the parse tree on
 * 2026-11-11, one per `code` property declared by a class under `packages/*\/src`, which is how
 * `check-error-codes.mjs` holds it: every member is declared by at least one class and every declared
 * code is a member, in both directions. So this array cannot drift into a vocabulary of codes nobody
 * raises, which would be a published list that promises failures that cannot happen.
 *
 * FOUR CODES SOL NAMES AND DOES NOT RAISE ARE DELIBERATELY ABSENT, and the gate holds them out by
 * name. `E_UNABLE_ACQUIRE_LOCK` and `E_UNABLE_RELEASE_LOCK` are Lucid's migration lock codes, which
 * `lifecycle/tenant_healer.ts` compares against so that lock contention does not quarantine a healthy
 * tenant, and `E_UNMANAGED_DB_CONNECTION` is Lucid's too, listed in `observability/dependency_outage.ts`
 * among the signatures that mean a connection is gone. Those are codes sol CATCHES. Putting a code
 * another package owns into sol's own vocabulary would be publishing a promise about somebody else's
 * failure, and the day Lucid renamed it sol's array would be wrong with every gate green.
 *
 * THERE IS NO PERMANENCE TABLE HERE AND THERE IS NOT GOING TO BE ONE. CTR-07's fallback, section 8's
 * decision 7, "ship the array alone", is the outcome, and as of wave 9 it is the outcome for a
 * MEASURED reason rather than a scheduling one.
 *
 * **THE PARAGRAPH THIS REPLACES SAID THE READER WAS "wave 8's and is not in this tree", AND BOTH
 * HALVES WERE WRONG.** BGD-02's worker retry decision belongs to `17-background.md`, which is wave
 * NINE, and the reader is in this tree and always was: `jobs/unpublished/job_refusal.ts`'s
 * `JOB_REFUSAL` is a total `Record<RefusalPermanence, JobRefusalOutcome>` and
 * `jobs/unpublished/tenant_job.ts` reads it at `JOB_REFUSAL[error.permanence]`. So the edit this
 * paragraph was waiting for had already happened, under LIF-02, and the wave it named does not own
 * it. That is two stale facts in the sentence that justified an absence.
 *
 * **AND THE DERIVATION CTR-07 AND BGD-02 BOTH SPECIFY IS REFUTED BY THE CODE IT WOULD GOVERN**,
 * measured 2026-12-05, which is why the fallback is now permanent rather than pending. Both blocks
 * ask that a refusal's permanence be derived from `SOL_ERROR_META[code].permanence` so that "a
 * refusal whose permanence disagrees with its code is unconfigurable". A lifecycle refusal's
 * permanence is not a property of its code: `middleware/unpublished/tenant_lifecycle_disposition.ts`
 * assigns it from the TENANT'S STATE, six times, and all six carry the same code. `soft-deleted`,
 * `suspended` and `deleted-status` are permanent; `provisioning`, `failed` and `unrecognised-status`
 * are retryable. A per-code table would collapse all six into one verdict, and it is wrong in both
 * directions: it would dead-letter a provisioning tenant's job, which is a race that resolves
 * itself, or retry a suspended tenant's job for ever, which is a host configuration problem an
 * operator has to see. The tree's arrangement is the correct one and that module argues it in place,
 * that "the permanence and the reason travel as DATA, so a transport switches on `permanence`
 * through a total `Record`".
 *
 * So the coupling CTR-07's seventh construct wants is satisfied by there being NO per-code
 * permanence for a refusal to disagree with, and the one-vocabulary half is satisfied by
 * `REFUSAL_PERMANENCE` being the only permanence array in the package. `ERROR_PERMANENCE` is NOT
 * declared here, and declaring it would be the second copy of the axis that BGD-02's own statement
 * forbids in words. `scripts/check-one-permanence-vocabulary.mjs` is what holds that from here on.
 *
 * WHAT IS NOT CONSTRAINED, said plainly because CTR-07 asks for it and this wave did not take it.
 * The block's mechanism is that "a class declares `static readonly code: SolErrorCode`, which makes a
 * code outside the array a type error at the class". That is not done: the 37 declaring modules are
 * untouched. Measured first, because the reason is a cost and not a preference: 29 of those 37 are
 * carry landing rows, so the one-token edit would owe 28 new `design/sol-build/wave-edits.json`
 * declarations carrying the same sentence 28 times, which is the trade
 * `scripts/check-mutant-campaigns.mjs`'s own docblock argues against in its own subject. What the
 * gate buys instead is BOTH directions, which the annotation alone cannot: a member no class declares
 * is as red as a class whose code is not a member. The annotation stays worth adding and costs
 * nothing to add later, because `satisfies` preserves the literal type and changes no golden, so a
 * later wave can take it without a published break.
 */

/**
 * Every error code sol itself raises, closed and alphabetical.
 *
 * Alphabetical and not grouped by subsystem, because a group is a second taxonomy that has to be
 * maintained and that a reader cannot verify: the subsystem is already in the code's own name and in
 * the module that declares it. Alphabetical means a new member has exactly one correct position and
 * a diff shows it.
 */
export const SOL_ERROR_CODES = [
  // Added by the AI carry of 2026-11-11, which is the first commit where a package other than sol
  // declares a class under `packages/*/src` and so the first where this array is the FLEET's
  // vocabulary rather than the kernel's. `AIException` raises it, and `check-error-codes.mjs` rule 1
  // is what demanded it: a code a class declares and this array does not carry is a failure a caller
  // can receive and cannot look up.
  'E_AI',
  'E_CAPABILITY_ABSENT',
  'E_CAPABILITY_COLLISION',
  'E_CAPABILITY_TRUST',
  'E_CENTRAL_ROUTE_VIOLATION',
  'E_CIRCUIT_OPEN',
  'E_DEPENDENCY_UNAVAILABLE',
  'E_EXTENSION_COLLISION',
  'E_EXTENSION_TIMEOUT',
  'E_INVALID_TENANT_IDENTIFIER',
  'E_ISOLATION_CONFIG',
  'E_ISTHMUS_TENANT_MISMATCH',
  'E_MISSING_TENANT_HEADER',
  'E_PLANE_UNDECLARED',
  'E_PLATFORM_ENTRY_REFUSED',
  'E_PLATFORM_SESSION_REFUSED',
  'E_PLUGIN',
  'E_PLUGIN_AUTHORIZER',
  'E_PLUGIN_BOOT',
  'E_PLUGIN_MIDDLEWARE',
  'E_RATE_LIMIT_UNAVAILABLE',
  'E_REQUEST_MACRO_COLLISION',
  'E_ROW_SCOPE_BOUND_MISMATCH',
  'E_SCHEDULER_TICK',
  'E_SCOPED_TRANSACTION_MISMATCH',
  'E_SHARED_PLANE_RELATION',
  'E_TENANT_ACCESS_FORBIDDEN',
  'E_TENANT_COLUMN_UNDECLARED',
  'E_TENANT_CONNECTION_LIMIT',
  'E_TENANT_HEADER_DOMAIN_MISMATCH',
  'E_TENANT_LIFECYCLE_REFUSED',
  'E_TENANT_MAINTENANCE',
  'E_TENANT_NOT_FOUND',
  'E_TENANT_NOT_READY',
  'E_TENANT_QUOTA_EXCEEDED',
  'E_TENANT_SCOPE_EXPIRED',
  'E_TENANT_SUSPENDED',
  'E_TOO_MANY_REQUESTS',
  'E_UNAUTHORIZED_CORE_ACCESS',
  'E_WORM_LEDGER_SCOPE_MISMATCH',
  'E_WORM_LEDGER_UNSCOPED_REFUSED',
  'E_WORM_LEDGER_WRITE_FAILED',
] as const

/**
 * A code sol raises, as the element type of {@link SOL_ERROR_CODES}.
 *
 * Declared from the array rather than beside it, so the two cannot drift, and kept CLOSED: a host
 * does not invent a sol error code, and a host's own failures carry the host's own codes. Matching on
 * one is the reason this type is published, so narrowing a `catch` with it is the intended use and a
 * `Record` over it is total by construction.
 */
export type SolErrorCode = (typeof SOL_ERROR_CODES)[number]

/**
 * The same vocabulary ADDRESSABLE BY NAME, which is the half this module's own first paragraph
 * promised and did not deliver.
 *
 * WHAT WAS MISSING, measured by the AI carry of 2026-11-11. That paragraph says this module exists so
 * a satellite matching on a code does not have to import an exception class, its base class and that
 * base's module graph behind it, and it names `packages/ai`'s two hand-retyped literals as the cost.
 * But it published only the ARRAY and the TYPE, and neither lets a caller NAME a member: the AI still
 * had to spell `'E_TENANT_QUOTA_EXCEEDED'`, and `check-error-codes.mjs` rule 3 refuses exactly that.
 * For one of the two there was no other route at all: `E_DEPENDENCY_UNAVAILABLE` is declared by
 * `exceptions/unpublished/dependency_unavailable_exception.ts`, so the class is not importable either
 * and the literal was the only spelling that existed.
 *
 * DERIVED AND NOT WRITTEN OUT, so there is one list and not two. The keys are the codes without their
 * `E_` prefix, computed from the array, and the mapped type below makes the result exact rather than
 * `Record<string, string>`: `SOL_ERROR.TENANT_QUOTA_EXCEEDED` is typed as that literal, so a
 * comparison against it narrows the same way the literal did. A member added to the array above
 * appears here with no edit, and a key nobody declared cannot appear at all.
 */
export const SOL_ERROR = Object.freeze(
  Object.fromEntries(SOL_ERROR_CODES.map((code) => [code.slice('E_'.length), code]))
) as { readonly [C in SolErrorCode as C extends `E_${infer Name}` ? Name : never]: C }
