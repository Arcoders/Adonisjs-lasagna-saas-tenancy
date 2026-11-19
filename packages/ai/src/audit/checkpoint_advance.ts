/**
 * A checkpoint write is a PLANNED advance, and the plan is what carries the payload.
 *
 * ## What was wrong, and it was not the SQL
 *
 * `writeCheckpoint(tenantId, seq, checksum)` was an unconditional
 * `ON CONFLICT (tenant_id) DO UPDATE SET last_seq = EXCLUDED.last_seq`, and
 * `tenant:ai:audit:archive --to <an old date>` reaches it with an old tenant's tail. So the mark
 * the incremental verify seeds from could be LOWERED by an ordinary, documented operator action.
 * That is the load-bearing precondition for the anchored verify: anchor a tamper detector to a
 * mark anybody can rewind and the two-step erasure gets CHEAPER, not harder. Re-archive an old
 * window to drop the mark to seq 1200, truncate everything above 1200, and the chain verifies
 * green against its own anchor.
 *
 * ## Why the plan is a union rather than a boolean, and why the payload lives on one arm
 *
 * The obvious repair is the SQL clause alone, and it is the worse half of the fix. With only
 * `WHERE EXCLUDED.last_seq > ...` the rewinding UPDATE is filtered out, no row changes, the write
 * resolves, and the archive command prints "checkpoint advanced to seq 1200" exactly as it did
 * before. A monotonic mark plus a lying operator line is worse than the honest rewind it replaces,
 * because the operator now has a receipt for something that did not happen.
 *
 * So the three outcomes are a closed vocabulary of VALUES, {@link CHECKPOINT_PLAN_KINDS}, and the
 * payload a write needs is a field of the `advance` member ALONE. A caller cannot reach
 * `advanceCheckpoint` without narrowing, and a reporting table keyed on the kinds cannot omit an
 * outcome without failing to compile. The brand is what makes "obtainable only from the plan" true
 * rather than a convention: {@link CheckpointAdvance} carries a `unique symbol` property that is
 * declared here and never exported, so no other module can write one, and the cast that would
 * forge one is banned by `scripts/check-ai-checkpoint-monotonic.mjs`.
 *
 * ## What this module is NOT
 *
 * It holds no SQL, no client and no clock. The database refuses a rewind on its own, through the
 * `WHERE EXCLUDED` clause and the `BEFORE UPDATE` trigger stub `0008` installs on both checkpoint
 * tables, and that refusal is the one a superuser has to go out of their way to remove. This
 * module is what stops the package ASKING for one, which is a different question and the only one
 * a type can answer.
 */

/**
 * The three things a proposed checkpoint write can be. A closed array rather than a union written
 * inline, because the archive command reports through a `Record` keyed on it: a fourth outcome
 * then does not compile until it has an operator line, which is the half the first design left to
 * a `switch` whose `default:` arm would have absorbed it in silence.
 */
export const CHECKPOINT_PLAN_KINDS = ['advance', 'noop', 'rewind'] as const

export type CheckpointPlanKind = (typeof CHECKPOINT_PLAN_KINDS)[number]

/** The brand. Declared, never exported, and written only by {@link planCheckpointAdvance}. */
declare const CHECKPOINT_ADVANCE: unique symbol

/**
 * The payload a checkpoint write takes, and the only thing that satisfies it.
 *
 * It is deliberately not `{ seq, checksum }`: that shape is what every caller already holds, which
 * is precisely why the unconditional overwrite was expressible. A reader that takes this type can
 * only have been handed a value the planner produced from a comparison against what is stored.
 */
export interface CheckpointAdvance {
  readonly [CHECKPOINT_ADVANCE]: true
  readonly seq: number
  readonly checksum: string
}

/**
 * Where a tenant's mark stands now, as the two checkpoint tables report it. `undefined` is a
 * tenant that has never been archived or replicated, which is an advance from zero and not a
 * special case.
 */
export interface CheckpointStanding {
  readonly seq: number
}

/** What the caller wants the mark to become. */
export interface CheckpointCandidate {
  readonly seq: number
  readonly checksum: string
}

/**
 * The two numbers a refusal has to be able to state: where the mark stands, and where the caller's
 * segment ended. An operator reading "the checkpoint was not advanced" asks "then what is it"
 * immediately, and a line that cannot answer sends them to psql.
 *
 * Both non-advance arms carry both, which is what lets the command report them through one total
 * table instead of a per-arm cast. For `noop` the two are equal, and that is precisely what its
 * line says.
 */
export interface CheckpointStandoff {
  readonly at: number
  readonly proposed: number
}

/** A planned advance, or a named refusal to advance. */
export type CheckpointPlan =
  | { readonly kind: 'advance'; readonly advance: CheckpointAdvance; readonly from: number }
  | ({ readonly kind: 'noop' } & CheckpointStandoff)
  | ({ readonly kind: 'rewind' } & CheckpointStandoff)

/**
 * Compare what is stored against what is proposed, and mint the payload only for a real advance.
 *
 * Equality is `noop` rather than `advance`: re-archiving the same window is an ordinary idempotent
 * re-run, the mark already says what the caller wants it to say, and writing it again would reset
 * `updated_at` so the one column an operator reads to answer "when did this last move" would
 * report a move that did not happen.
 */
export function planCheckpointAdvance(
  current: CheckpointStanding | undefined,
  candidate: CheckpointCandidate
): CheckpointPlan {
  const at = current?.seq ?? 0
  if (candidate.seq > at) {
    return {
      kind: 'advance',
      from: at,
      // The one write of the brand in this package. Everything else in the module is a
      // comparison, which is why this cast is readable at a glance rather than buried: it is
      // the mint, and `check-ai-checkpoint-monotonic.mjs` holds that there is no second one.
      advance: { seq: candidate.seq, checksum: candidate.checksum } as CheckpointAdvance,
    }
  }
  if (candidate.seq === at) return { kind: 'noop', at, proposed: candidate.seq }
  return { kind: 'rewind', at, proposed: candidate.seq }
}

/**
 * What the database said about a write that was already planned.
 *
 * Three members and not a boolean, for the reason the rest of this rail exists: a driver that does
 * not report a row count must not be read as "it worked". `refused` is the clause or the trigger
 * doing its job under a concurrent run that is already ahead, and `unreadable` is this package
 * declining to claim either way. An operator line exists for all three.
 */
export const CHECKPOINT_WRITE_OUTCOMES = ['written', 'refused', 'unreadable'] as const

export type CheckpointWriteOutcome = (typeof CHECKPOINT_WRITE_OUTCOMES)[number]

/**
 * Read a driver's row count back as an outcome.
 *
 * `pg` answers `{ rowCount }`, a knex raw answers an array, and the fakes in this package answer
 * `{ rows: [] }`. None of those is wrong, and the one thing that must not happen is any of them
 * being read as a successful advance by default: an absent count is `unreadable`, which the
 * operator line says in words rather than smoothing into a number.
 */
export function writeOutcomeOf(result: unknown): CheckpointWriteOutcome {
  const count = (result as { rowCount?: unknown } | null | undefined)?.rowCount
  if (typeof count !== 'number' || !Number.isFinite(count)) return 'unreadable'
  return count > 0 ? 'written' : 'refused'
}
