import type { PlatformSessionId } from '../types/platform_session.js'

/**
 * WRM-07's vocabulary: the four situations a chain append can be made in, as values.
 *
 * WHAT THIS REPLACES, and the carried type is the evidence. `WormLedgerWriterDeps` declared
 * `activeScopeTenantId?: () => string | undefined` and the writer compared its answer against the
 * row's tenant, so THREE different situations arrived as one `undefined`: a host that never wired
 * the seam, an append genuinely made outside any request, and an append made after a caller dropped
 * the scope on purpose. The first must not be trusted, the second is ordinary, and in the third the
 * absence IS the thing being audited. One value for three situations is R6, and the carried
 * docblock's own words for what it did with them were "trusts the caller-supplied tenant", which is
 * the strongest of the three answers applied to all three.
 *
 * THE ARRAY IS PUBLISHED BESIDE THE TYPE, per `00-foundation.md`'s discipline rule 12, and it is the
 * half that makes a consumer's own table checkable: `Record<WormWriteScopeKind, Verdict>` over a
 * closed array is a compile error when a fifth member arrives, where the same `Record` over an
 * exported union would accept a missing arm in silence. That gap is demand 50's shape on
 * `FailurePolicy` and WRM-05 refuses to open a second one.
 *
 * TWO SPELLINGS DIVERGE FROM THE INVARIANT AND BOTH ARE THE TREE'S RATHER THAN A CHOICE. WRM-07
 * writes the first member as `{ kind: 'scoped'; tenantId: TenantId }`, and there is no `TenantId`
 * brand in this repository: `WormLedgerRow.tenantId` is `string`, every chain key is derived from a
 * `string`, and inventing a brand here would be a new published type nothing else in sol speaks. The
 * fourth member's `session` is a `PlatformSessionId`, which is `/types`' own alias for the id SCP-05
 * mints, and naming it is a cross-entry reference ABI-08's ledger records rather than a leak.
 */
export const WORM_WRITE_SCOPE_KINDS = ['scoped', 'unscoped', 'bypass', 'platform'] as const

/** The four situations, as a closed union over {@link WORM_WRITE_SCOPE_KINDS}. */
export type WormWriteScopeKind = (typeof WORM_WRITE_SCOPE_KINDS)[number]

/**
 * What the writer's tenancy-scope seam answers. Every member is a STATEMENT: there is no member
 * meaning "I have no answer", which is what makes the seam's omission a compile error rather than a
 * posture a host reaches by not writing a field.
 *
 * `bypass` and `platform` are never refused, by construction rather than by a flag, and the reason is
 * the same for both: the row each one carries is the record of a cross-tenant access, which
 * `02-boundary.md` promises is never invisible, so a fail-closed default that refused it would turn
 * the promise this document exists to keep into an event. `unscoped` is the only member the posture
 * applies to, and section 8's decision 4 is why it is a decision and not an obvious call: every
 * scheduled job, CLI command and migration that writes an audit row is in that state.
 */
export type WormWriteScope =
  | {
      /** An append made inside a request's tenancy scope, which the writer compares the row against. */
      readonly kind: 'scoped'
      readonly tenantId: string
    }
  | {
      /** No scope, stated rather than omitted: a cron job, a CLI command, a migration. */
      readonly kind: 'unscoped'
    }
  | {
      /**
       * The scope was dropped on purpose and this row is the record of it. `released` is the tenant
       * whose scoping was dropped, which is what makes the row attributable: a bypass with nothing to
       * attribute it to is `unscoped`, because nothing was released.
       */
      readonly kind: 'bypass'
      readonly released: string
    }
  | {
      /** An append made inside one of SCP-05's platform sessions, carrying that session's id. */
      readonly kind: 'platform'
      readonly session: PlatformSessionId
    }

/**
 * Whether a scope refuses an append under WRM-07's fail-closed default, as a pure function of the
 * scope and the host's acknowledgement.
 *
 * IT IS A FUNCTION AND NOT A BRANCH IN THE WRITER so the posture has a witness with no database and
 * no writer at all: a spec reads all four members against both values of the flag and the eight
 * answers are a table rather than a path through `append`. The `switch` over the four members stays
 * in the writer and is closed with `assertNever`, which is where a fifth member has to be handled.
 *
 * IT RETURNS A BOOLEAN AND NOT A TYPE PREDICATE, and the first version wrote
 * `scope is Extract<WormWriteScope, { kind: 'unscoped' }>`, which the compiler accepts and which is
 * false in one direction: with the flag set the answer is `false` for an `unscoped` scope, so the
 * narrowing on the `else` branch would have told every later reader that the scope cannot be
 * `unscoped` exactly when it is. A predicate has to be true of the type whenever it returns true, and
 * this one is about the host's configuration as much as about the value.
 */
export function unscopedAppendRefused(scope: WormWriteScope, acknowledged: boolean): boolean {
  return scope.kind === 'unscoped' && !acknowledged
}
