/**
 * Where a model's rows live, and, on the shared plane, whose they are: the two closed vocabularies
 * `03-abi.md` section 3's `/types` row publishes as "the `Plane` and `ScopeAxis` vocabularies the
 * model statics are typed over".
 *
 * It left `src/models/unpublished/isolation_kind.ts` under `24-layout.md`'s rule 9, because
 * `/audit` and `/models` both name it in a published signature while the reader beside it is
 * nobody's to call.
 *
 * THE FILE IS STILL CALLED `isolation_kind.ts` AND THE TYPE IS NOT, which is worth one sentence
 * because a reader will notice. This path is a landing destination of wave 2's carry, and rule 3 of
 * `check-carried-diff.mjs` requires every one of the 280 to have its file: a deleted carried file was
 * green before that gate and is red now, with no declaration that admits one. So ISO-01 renames the
 * vocabulary and not the path, and `24-layout.md`'s rules are about directories rather than file
 * names. The name on the disk is the old vocabulary's; the name in the type system is the one every
 * model and every reader uses.
 */

/**
 * The three planes, as a closed array rather than a bare union, because ISO-05's derivation and
 * ISO-09's per-plane record key on it and a union cannot be iterated.
 *
 * The order is the routing order a reader expects and nothing depends on it.
 */
export const ISOLATION_PLANES = ['tenant', 'backoffice', 'central'] as const

/**
 * Where a model's rows live, declared on the model rather than inferred from which base class it
 * extends:
 *   - `tenant`:     per-tenant storage, routed by the active `IsolationDriver`
 *   - `backoffice`: the shared backoffice schema (satellite and cross-tenant data)
 *   - `central`:    the central/default connection (the tenants registry itself)
 *
 * ISO-01: every model declares `static plane` as a VALUE, and there is no default. The four base
 * classes and the four plane mixins of `/models` write it, so an author writes it by hand only when
 * using neither; `planeOf` is the one read, and it refuses an undeclared plane rather than answering
 * `'tenant'`, which is the line the old core's `isolation_kind.ts:24` answered with and the reason
 * this invariant exists.
 */
export type Plane = (typeof ISOLATION_PLANES)[number]

/**
 * The two planes a scope mints a transaction for, which is `08-scope.md`'s SCP-04 in a type.
 *
 * Its statement is "the only way to open a transaction against the tenant plane or the backoffice
 * plane", and it says of the third plane that "a raw `db.transaction()` stays legal there", because a
 * central-plane relation is the deployment's own and there is no scope for a client to belong to. So
 * the set is derived with `Exclude` rather than written as a second array: a fourth plane joins
 * {@link ISOLATION_PLANES} and arrives here without an edit, and the day the central plane stops
 * being the exception the exclusion is the one line that says so.
 *
 * It is a type and not an array because nothing iterates it. ISO-09's record keys on the whole plane
 * array and answers for the central plane with its second member, which is the place the three planes
 * are enumerated.
 */
export type ScopedPlane = Exclude<Plane, 'central'>

/**
 * Whose a shared-plane relation's rows are. The shared plane is the only plane that owes an axis: a
 * tenant-plane relation lives inside one tenant's storage and needs no column to say so, and a
 * central-plane relation is the deployment's own.
 *
 * `per-tenant` carries a tenant column, and ISO-05 derives the protected set from exactly these
 * declarations. `platform` carries a written reason instead, which api-extractor puts in the golden,
 * so adding a platform-scoped table to the shared schema is a reviewable diff rather than a missing
 * line.
 */
export const SCOPE_AXES = ['per-tenant', 'platform'] as const

/** One of {@link SCOPE_AXES}, declared as a value on every shared-plane model (ISO-01). */
export type ScopeAxis = (typeof SCOPE_AXES)[number]
