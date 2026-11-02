import type { PlatformGrant } from './platform_grants.js'

/**
 * ISO-14's vocabulary, and the one static beside it that says who may read a per-tenant relation
 * from outside every tenant.
 *
 * IT LANDS WITH ISO-01 AND NOT WITH ITS OWN RENDERER, which `06-isolation.md` section 4 requires in
 * those words: "ISO-14 lands with ISO-01's extension and before ISO-13's renderer, because the
 * renderer is a `Record` over its meanings". So the vocabulary and the two statics that are typed
 * over it arrive here, the registration choke requires them, and the policy renderer that turns each
 * meaning into SQL is ISO-13's, a step later in this wave. What that leaves is a declaration every
 * model owes with nothing yet reading it at the engine, which is the honest intermediate state and
 * the same one SCP-05's session was in for one commit.
 */

/**
 * What a null tenant column MEANS on a per-tenant shared-plane relation, as a closed array because
 * ISO-13's policy renderer is a total function over it.
 *
 * `not-null`: there is no null row. The column is `NOT NULL` and the tenant policy is the whole
 * tenant half.
 *
 * `unattributed`: a null row belongs to no tenant YET. No tenant reads or writes one; a platform
 * session reads it under the relation's grant and writes it only through ISO-13's unattributed write
 * transaction. Attributing such a row to a tenant is a NEW row written inside that tenant's scope,
 * never an update of the null row, because no policy admits one.
 *
 * `shared-default`: a null row is a default EVERY tenant reads and no tenant changes. `SELECT`
 * admits the null row or the tenant's own; insert, update and delete admit the tenant's own only, so
 * a tenant can neither plant a default nor turn its own row into one.
 *
 * At boot ISO-05's derivation compares each declaration with the column's nullability and refuses a
 * contradiction naming the relation, which is the half that makes this a declaration rather than a
 * comment. That comparison lands with ISO-05.
 */
export const TENANT_NULL_MEANINGS = ['not-null', 'unattributed', 'shared-default'] as const

/** One of {@link TENANT_NULL_MEANINGS}, declared as a value by every per-tenant shared-plane model. */
export type TenantNullMeaning = (typeof TENANT_NULL_MEANINGS)[number]

/**
 * Who may read this relation from a platform session, and nothing else.
 *
 * THE UNION IS EXCLUSIVE AND THAT IS THE POINT. A declaration carrying both a grant and a denial has
 * no representation, because the review's second panel registered a model declaring both and
 * measured what a renderer testing the grant first would do with it: turn a relation its author meant
 * to deny into a read across tenants. The `never` members are what make the two arms mutually
 * exclusive under `exactOptionalPropertyTypes`; removing either one turns the type probe red
 * (**observed**, `_evidence/review-2026-09-16/types/`).
 *
 * `grant` names a member of the platform grant registry SCP-05 landed, so a relation can only be
 * opened to a grant the deployment actually has, and ISO-13 renders the named grant into the
 * relation's platform policy. `denied` carries the reason instead, which api-extractor puts in the
 * golden: declining to open a relation is a reviewable diff rather than an absent line.
 */
export type PlatformRead =
  | { readonly grant: PlatformGrant; readonly denied?: never }
  | { readonly denied: string; readonly grant?: never }
