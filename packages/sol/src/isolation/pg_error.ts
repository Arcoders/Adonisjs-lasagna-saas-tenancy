/**
 * WRM-09: the one parser for a PostgreSQL error, and the one place a SQLSTATE is written.
 *
 * WHAT IT REPLACES, MEASURED IN THE FROZEN TREE. `worm_ledger_writer.ts:177-179` carried
 * `isUniqueViolation = (error as { code?: string } | null)?.code === '23505'`, consumed by a
 * three-attempt retry loop, and the old core had six ad-hoc probes of this shape with no shared
 * parser. Two things are wrong with that predicate and only one of them is the cast. It answers a
 * question nobody asked, "was something unique violated", where the loop needs "did MY OWN sequence
 * collide": a 23505 from any other constraint is retried three times against an append-only chain,
 * which spends the budget the real collision needs and can mask it. And the driver already carries
 * `constraint`, which core narrowed on nowhere.
 *
 * SO THE DISCRIMINATION IS IN THE SIGNATURE RATHER THAN AT THE CALL SITE. {@link retryOnConstraint}
 * takes the constraint it is willing to retry as a REQUIRED argument, so "is this a unique
 * violation" is not a question sol's own code can ask, and the next loop somebody writes inherits the
 * discrimination rather than the fix. That is the difference between repairing a predicate and
 * removing the shape: `&& constraint === '...'` at this one loop would have been the per-call-site
 * fix.
 *
 * AND THE PARSE IS A RESULT OBJECT, NOT A CAST. `parsePgError` answers a union whose `not-pg` member
 * has no `sqlstate` at all, so a caller cannot reach a SQLSTATE comparison without having parsed, and
 * `exactOptionalPropertyTypes` is cited here and only here, on `constraint?: string`, where an
 * explicit `constraint: undefined` is a type error: "the driver reported no constraint" cannot be
 * spelled two ways.
 *
 * WHERE HONESTY IS OWED, and `13-audit-worm.md` says it in the same words. `useUnknownInCatchVariables`
 * is `false`, so `catch (error)` is typed `any` and nothing in the type system objects to
 * `error.code`. `check-no-bare-sqlstate.mjs` makes the cheap spellings fail CI and the expensive ones
 * conspicuous; it does not make them impossible. A call site written
 * `catch (error) { if (error.code === PG_SQLSTATE.uniqueViolation) ... }`, importing the constant, has
 * no literal and no cast, and is caught only by the clause matching member access on a catch-bound
 * name; a value copied out of the catch binding into another variable first defeats even that. The
 * parser is the reason nobody has to write them, which is a weaker claim than inexpressibility and
 * the one the code supports.
 */

/**
 * Every SQLSTATE sol reads from an error, as a closed vocabulary.
 *
 * READING, NOT RAISING, is the boundary of this object and it is the reason the scan can exist. Sol
 * also WRITES SQLSTATEs, in `USING ERRCODE = '42501'` inside the DDL `plane_migration.ts` renders,
 * twenty-odd times; those are text the database reads, not a code sol compares, and folding the two
 * subjects together would have produced a scan whose first run needed an allowlist for its own
 * renderer. That is the hazard WRM-05's scan records about `pg_class`, met here from the other side.
 */
export const PG_SQLSTATE = {
  /** 23505: a unique or exclusion constraint was violated. */
  uniqueViolation: '23505',
  /** 42P01: the relation does not exist. */
  undefinedTable: '42P01',
  /** 3F000: the schema does not exist. */
  invalidSchemaName: '3F000',
  /** 22023: a parameter value the engine will not take, which `current_setting` of an unknown name is. */
  invalidParameterValue: '22023',
  /**
   * 42883: the function does not exist, which on this surface means the host's install predates it.
   *
   * It joined on 2026-12-03 with WRM-02's roster read. A host that took WRM-11's migration before
   * the roster function existed has no route for that read, and the honest answer is a verdict
   * saying so rather than an exception from a verifier: the alternative is the one claim the verdict
   * exists to refuse, that a chain this build could not enumerate is a chain with no rows.
   */
  undefinedFunction: '42883',
} as const

/** One of {@link PG_SQLSTATE}'s values. */
export type PgSqlState = (typeof PG_SQLSTATE)[keyof typeof PG_SQLSTATE]

/**
 * What an error turned out to be: a PostgreSQL error with a SQLSTATE, or not one at all.
 *
 * The `not-pg` member has no `sqlstate` property, which is what makes the parse unavoidable: there is
 * no shape on which reading a SQLSTATE compiles without the discrimination.
 */
export type PgErrorParse =
  | { readonly kind: 'pg'; readonly sqlstate: string; readonly constraint?: string }
  | { readonly kind: 'not-pg' }

/**
 * Read an unknown thrown value as a PostgreSQL error.
 *
 * It takes `unknown` and not `any`, so every caller crosses the boundary here rather than at a cast
 * of its own, and it answers a `string` SQLSTATE rather than a {@link PgSqlState}: a code sol has no
 * constant for is still a code the database sent, and narrowing the field would have meant either
 * dropping such an error on the floor or inventing a member for it, which is the absence folded into
 * a value this bundle is named after. The comparison a caller then makes is against
 * {@link PG_SQLSTATE}, and that is where the vocabulary binds.
 */
export function parsePgError(error: unknown): PgErrorParse {
  if (error === null || typeof error !== 'object') return { kind: 'not-pg' }
  const code = (error as { code?: unknown }).code
  if (typeof code !== 'string' || !/^[0-9A-Z]{5}$/.test(code)) return { kind: 'not-pg' }
  const constraint = (error as { constraint?: unknown }).constraint
  return typeof constraint === 'string'
    ? { kind: 'pg', sqlstate: code, constraint }
    : { kind: 'pg', sqlstate: code }
}

/** What {@link retryOnConstraint} decided, and why, so a caller can report the reason it did not. */
export type RetryVerdict =
  | { readonly kind: 'retry' }
  | {
      readonly kind: 'surface'
      readonly why: 'not-pg' | 'other-sqlstate' | 'other-constraint' | 'no-constraint'
    }

/**
 * Whether a thrown value is MY constraint colliding, and therefore worth retrying.
 *
 * FAIL-CLOSED ON AMBIGUITY, which is WRM-09's fail posture and the clause with a cost. A 23505 whose
 * constraint is not the one named, and a 23505 with NO constraint reported at all, are both surfaced
 * rather than retried. The cost is named rather than hidden: if a driver upgrade stopped populating
 * `constraint`, appends under contention would stop retrying and start failing, so the `no-constraint`
 * verdict is a distinct member for a caller to report on rather than being folded into
 * `other-constraint`. That is what turns a gradual regression into a visible one, and it is why this
 * returns a verdict instead of a boolean.
 */
export function retryOnConstraint(error: unknown, constraint: PgConstraintName): RetryVerdict {
  const parsed = parsePgError(error)
  if (parsed.kind === 'not-pg') return { kind: 'surface', why: 'not-pg' }
  if (parsed.sqlstate !== PG_SQLSTATE.uniqueViolation) {
    return { kind: 'surface', why: 'other-sqlstate' }
  }
  if (parsed.constraint === undefined) return { kind: 'surface', why: 'no-constraint' }
  return parsed.constraint === constraint
    ? { kind: 'retry' }
    : { kind: 'surface', why: 'other-constraint' }
}

/**
 * Every constraint name sol is willing to retry on, as a closed vocabulary.
 *
 * WHY THE NAMES LIVE HERE AND WHAT THAT DOES NOT BUY. `13-audit-worm.md` WITHDREW the claim that a
 * shared constant makes a rename fail to compile, and the withdrawal is the interesting part:
 * migrations in this platform ship as STUBS published into the host, so a `.stub` is outside sol's
 * typecheck and a host's already-published copy created its constraint under whatever name shipped
 * that day. Single-sourcing the name here makes sol self-consistent and says nothing about any host.
 * What replaces the compile-time claim is a runtime control, `assertChainConstraintShape`, and it is
 * named as one rather than dressed as a derivation: nothing is computed, a constant is compared
 * against what `pg_constraint` reports.
 */
export const PG_RETRYABLE_CONSTRAINTS = {
  /** The ledger's chain position, `UNIQUE (chain_key, seq)`, which WRM-10 keys. */
  wormLedgerChainSeq: 'worm_ledger_chain_seq_uq',
  /**
   * The audit log's chain position, the same shape on the other chained relation.
   *
   * It joined on 2026-12-03 with WRM-03, and the COMPILER is what required it rather than a reader:
   * `ChainSubject.constraint` is `PgConstraintName`, so a second chained relation cannot pass its
   * own spelling in and has to join this vocabulary in the same diff as its subject. That was an
   * accident of the first draft, which declared the field `string` and did not compile, and it is a
   * better rule than the one intended.
   */
  tenantAuditLogsChainSeq: 'tenant_audit_logs_chain_seq_uq',
} as const

/** One of {@link PG_RETRYABLE_CONSTRAINTS}'s values. */
export type PgConstraintName =
  (typeof PG_RETRYABLE_CONSTRAINTS)[keyof typeof PG_RETRYABLE_CONSTRAINTS]
