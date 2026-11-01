/**
 * SCP-05's authorization vocabulary: the four grants sol's own code enforces, and the interface a
 * satellite widens to declare its own.
 *
 * `08-scope.md`'s SCP-05 makes a grant `keyof PlatformGrantRegistry`, which is the catalogue's first
 * construct with an INTERFACE as the closed key source rather than an `as const` array, and the
 * choice is argued rather than stylistic. An array closed by sol would make every satellite grant a
 * kernel edit; an open union, which is what the validated report proposed as ten names plus
 * `(string & {})`, accepts a misspelling with no diagnostic at all. The review compiled both:
 * `'analytics:raed'` is accepted by the report's spelling, and a `Record` keyed on that open type
 * stays total while reading a misspelt key, which is `00-foundation.md`'s discipline rule 12 met from
 * the other side (**Observed**, `_evidence/review-2026-09-16/types/RESULT.txt`).
 *
 * WHAT "CLOSED" MEANS FOR AN INTERFACE THAT IS OPEN BY DESIGN, because the two words look like a
 * contradiction and `13-audit-worm.md`'s WRM-08 already had to answer it once for
 * `keyof WormLedgerEntry`. The keys are closed at EACH CONSUMER'S COMPILE TIME, over the
 * augmentations that compilation includes. That is the same property an `as const` array has over the
 * files that declare it: a host that never installs the reporting satellite cannot spell
 * `reporting:read`, and one that installs it cannot misspell it. So an exhaustive `switch` compiles,
 * a `Record<PlatformGrant, V>` missing an augmented member fails, and removing a satellite's
 * augmentation breaks every use of its grant.
 *
 * EACH MEMBER IS DECLARED BY THE PACKAGE WHOSE CODE ENFORCES IT, which is section 7's decision 4 and
 * is what keeps this interface from growing into a permission catalogue nobody reads. The report
 * offered ten capabilities; four landed here because sol's own code is what refuses without them, and
 * the other six went to the packages that would do the refusing or were dropped. `analytics:compare`
 * was dropped outright under the report's own rule, which this document keeps: a grant has an owner, a
 * reason and a falsification or it is not a grant, and no code can tell a comparison from a read.
 * `tenant:pii` has no enforcer anywhere, because nothing in sol classifies personal data.
 *
 * The augmentation pattern is `SatelliteConfigRegistry`'s, which `11-config-boot.md` section 1
 * records:
 *
 * @example
 * ```ts
 *   declare module '@adonisjs-lasagna/saas-tenancy/types' {
 *     interface PlatformGrantRegistry {
 *       'reporting:read': true
 *     }
 *   }
 * ```
 */
// @sol-invariant SCP-05 constraint
// The vocabulary, the key type and the non-empty tuple, as one span. They are one mechanism: an
// interface closed at each consumer's compile time, `keyof` over it, and a tuple that makes the
// empty set unconstructible. Splitting them would let one move while the others held.
export interface PlatformGrantRegistry {
  /**
   * Read rows on the shared plane that belong to more than one tenant.
   *
   * Enforced by `06-isolation.md`'s ISO-13 in wave 4: its policies admit a read carrying no single
   * tenant's claim only inside an open session holding this grant. Falsified by a sweep that reads
   * two tenants' rows without it and is not refused.
   */
  'shared-plane:read': true

  /**
   * Write a shared-plane row that belongs to no single tenant, which is the half of a platform
   * session that is not a read at all.
   *
   * Enforced by ISO-13's `UnattributedWriteTransaction` in wave 4. It is separate from the read
   * because a sweep that reports is overwhelmingly more common than one that writes, and a grant
   * that bundled them would make every reporting principal a writer.
   */
  'shared-plane:write-unattributed': true

  /**
   * Enter one tenant's data as a platform principal, through `session.enterTenant`.
   *
   * Enforced by SCP-05's own `enterTenant`, which refuses without it. It is the grant whose use
   * leaves a row in the ENTERED TENANT's own audit chain, so a tenant can see who entered its data.
   * Falsified by an entry that succeeds without it.
   */
  'tenant:enter': true

  /**
   * Read sol's own audit chain across tenants.
   *
   * Enforced by `13-audit-worm.md`'s WRM-11, which puts the chain tables behind the platform read
   * clause, so reading them across tenants needs this grant beside `shared-plane:read`. Reading
   * ONE's OWN tenant's audit log is a tenant scope and not a grant, which is section 7's decision 4
   * in those words. It was added on 2026-09-16, the day WRM-11 landed, which is why section 6 says a
   * fifth may still be missing.
   */
  'audit:read': true
}

/**
 * One grant, over whatever the consuming compilation declares.
 *
 * `PlatformGrant` and not `string`, at every seam that carries one: the host's authorizer answer, the
 * session's own `grants`, the ledger's rows and the scan's ledger lines. A misspelling fails with "is
 * not assignable to type 'keyof PlatformGrantRegistry'", which the review observed.
 */
export type PlatformGrant = keyof PlatformGrantRegistry

/**
 * The grants a caller asks for, over the closed vocabulary and NON-EMPTY.
 *
 * The same construct, and the same reason, as LIF-03's `ScopeAdmissionSet`:
 * `readonly [PlatformGrant, ...PlatformGrant[]]` rather than `readonly PlatformGrant[]`, so
 * `grants: []` is a type error and not merely a value the mint refuses at runtime. SCP-05's own
 * Mutant field names it: "an empty tuple fails". A session with no grants is not a narrower session,
 * it is a session that cannot do anything and whose ledger row says nothing about why it was opened.
 */
export type PlatformGrantSet = readonly [PlatformGrant, ...PlatformGrant[]]
// @sol-invariant-end SCP-05
