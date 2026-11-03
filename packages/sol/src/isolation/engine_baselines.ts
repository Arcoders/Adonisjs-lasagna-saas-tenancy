/**
 * ISO-16's record: the engine majors sol has adjudicated, and what each one's baseline says.
 *
 * `06-isolation.md`'s ISO-16 exists for one measured reason. ISO-15's layer two is total over every
 * vocabulary the catalog projects, and at least two vocabularies it depends on have no projection at
 * all. The boundary between a role the server pins and a role a host created is PostgreSQL's
 * `FirstNormalObjectId`, a C constant, and nothing in the catalog says what it is (**observed**,
 * `_evidence/hardening-2026-09-17/engine/e5_pinned_and_always.txt`, E5-T3). Privilege names are the
 * second: `has_table_privilege` raises `22023` on a name the engine does not know, so a privilege
 * PostgreSQL adds has no catalog row and no catalog column to be found in. Layer two is complete over
 * what the catalog projects, and this file is the refusal for what it does not.
 *
 * THE BASELINE FOR 17 IS COMPOSED AND NOT RETYPED, which is the one thing to understand before
 * editing it. The three sets major 17 records are the constants ISO-15 already carries, referenced
 * here rather than copied: a column added to `ROLE_ATTRIBUTE_VERDICTS` joins 17's baseline in the
 * same edit, and a second copy of fifteen pinned role names is a second place to be wrong. A SECOND
 * major cannot be composed that way and must carry its own literal sets, which is exactly what makes
 * the generator the thing a reviewer diffs: `ADJUDICATED_MAJORS` is data for every major but the one
 * the tree was measured on.
 *
 * WHAT THIS RECORD'S HONEST REACH IS, in ISO-16's own words: one. Every baseline here was derived
 * from PostgreSQL 17.3, the only major any evidence in this repository was measured against, so a
 * host on any other major is unadjudicated and says so. That is not a gap in this file. A baseline is
 * produced by initialising a throwaway cluster of a major and reading the same axes, which this tree
 * has no engine to do, and a baseline invented by reasoning about release notes would be a record
 * describing a cluster nobody ran. `check-isthmus-pillar.mjs` stands on the same footing and says so:
 * a gate cannot tell a derived row from a plausible one, and the only thing that makes a row here
 * honest is that a reader can diff it against the evidence it names.
 *
 * WHY THE PRIVILEGE VOCABULARY IS A TRIAL AND NOT A RECORD. An earlier version of ISO-16 carried a
 * privilege vocabulary per major, and that version errors rather than reporting: a set recorded for
 * 17 and evaluated on 16 aborts the read on `MAINTAIN`, which 17 added, with `22023`. So the
 * vocabulary is derived on the live cluster by trying each candidate and keeping the names the engine
 * accepts, which is self-adjudicating on every major and needs no record. What stays recorded is the
 * COUNT sol expects to survive the trial, so a major that adds a privilege is a difference this
 * invariant reports rather than a silence.
 */
import {
  AUTH_MEMBER_VERDICTS,
  PINNED_ROLES_17,
  ROLE_ATTRIBUTE_VERDICTS,
  adjudicatedNames,
} from './runtime_role_shape.js'
import type { RUNTIME_ROLE_SHAPE } from './runtime_role_shape.js'

/**
 * The sets one adjudicated major records, which are the sets ISO-15's per-major axes compare against.
 *
 * It is an interface rather than three loose constants because `ADJUDICATED_MAJORS` is a `Record` over
 * it: a major added with two of the four fields does not compile, which is the half of ISO-16's
 * mechanism that says "a major cannot be adjudicated without a baseline".
 */
export interface EngineBaseline {
  /** Axis 1, first catalog: the `pg_authid` columns this major has that sol adjudicates. */
  readonly roleColumns: readonly string[]
  /** Axis 1, second catalog: the same for `pg_auth_members`, which 16 put capability into. */
  readonly authMemberColumns: readonly string[]
  /** Axis 3: the roles this major pins, excluding the cluster-chosen bootstrap superuser. */
  readonly pinnedRoles: readonly string[]
  /**
   * How many table privilege names of {@link TABLE_PRIVILEGE_CANDIDATES} this major accepts.
   *
   * A count and not a set, for the reason the docblock above gives: the set is derived by trial
   * because a recorded one aborts the read, and the count is what makes the trial's answer
   * falsifiable rather than self-confirming.
   */
  readonly tablePrivileges: number
  /** Where the baseline came from, which is what a reviewer opens rather than trusts. */
  readonly derivedFrom: string
}

/**
 * Every table privilege name sol tries, which is the trial's input and not a recorded answer.
 *
 * Eight names, which is what PostgreSQL 17 accepts: the five ISO-15's layer one used to enumerate,
 * plus `REFERENCES`, `TRIGGER` and `MAINTAIN`. `MAINTAIN` is the one 17 added and is the reason the
 * trial exists at all. A name this list gains that no supported major knows is not a defect: the
 * trial drops it and the count comparison names the drop.
 */
export const TABLE_PRIVILEGE_CANDIDATES = [
  'SELECT',
  'INSERT',
  'UPDATE',
  'DELETE',
  'TRUNCATE',
  'REFERENCES',
  'TRIGGER',
  'MAINTAIN',
] as const

/**
 * The majors sol records a baseline for, keyed by major number.
 *
 * ISO-16's mechanism in one declaration: a baseline cannot be added without a major and a major
 * cannot be adjudicated without a baseline, because this is the only place either exists. The keys
 * are what a refusal lists and what {@link adjudicationOf} compares against, so there is no second
 * list of supported majors anywhere.
 */
// @sol-invariant ISO-16 record
// ISO-16's record: the majors sol adjudicates, as a total `Record` whose values are the per-major
// baselines ISO-15's axes 1, 3 and 5 compare against. A baseline cannot be added without a major and a
// major cannot be adjudicated without a baseline, because this declaration is the only place either
// exists; `unpublished/runtime_role_verdict.ts` is what reads it and refuses.
export const ADJUDICATED_MAJORS = {
  17: {
    roleColumns: adjudicatedNames(ROLE_ATTRIBUTE_VERDICTS),
    authMemberColumns: adjudicatedNames(AUTH_MEMBER_VERDICTS),
    pinnedRoles: PINNED_ROLES_17,
    tablePrivileges: 8,
    derivedFrom: '_evidence/hardening-2026-09-17/engine, read on PostgreSQL 17.3',
  },
} as const satisfies Record<number, EngineBaseline>

// @sol-invariant-end ISO-16

/** The recorded majors, ascending, so a refusal and a doctor line read one list. */
export const RECORDED_MAJORS = Object.keys(ADJUDICATED_MAJORS)
  .map((key) => Number(key))
  .sort((a, b) => a - b)

/**
 * Which of ISO-15's layer-two axes compare against a set recorded per major.
 *
 * Axes 1 and 3 here, and axis 5 when `isolation-axis.debt.json`'s row leaves, because axis 5's
 * catalog grants are per major too. The other three compare against sets that are not per-major, run
 * unchanged on any major, and are most of what layer two is for, which is why an unadjudicated major
 * is a weaker posture rather than no posture.
 *
 * It is typed on the axis keys, so an axis renamed in `RUNTIME_ROLE_SHAPE` does not compile here.
 */
export const PER_MAJOR_AXES: readonly (keyof typeof RUNTIME_ROLE_SHAPE)[] = ['axis1', 'axis3']

/**
 * The major of a `server_version_num`, which is the engine's own integer and not a parsed string.
 *
 * PostgreSQL has reported `server_version_num` as `major * 10000 + minor` since 10, and as
 * `major * 10000 + middle * 100 + minor` before it, where the major was the first NUMBER rather than
 * the first component. Both divide to a usable major here: 170003 gives 17, and 90603 gives 9, which
 * is unadjudicated and refused by name. There is no arm for a version this cannot read, because a
 * non-numeric `server_version_num` is not a state PostgreSQL has.
 */
export function majorOf(serverVersionNum: number): number {
  return Math.trunc(serverVersionNum / 10000)
}

/**
 * Whether sol has adjudicated the major this cluster reports, as a union with no third state.
 *
 * A DISCRIMINATED UNION AND NOT A NULLABLE BASELINE, which is ISO-16's own answer to the version of
 * it that was written first. A `baseline | null` makes "unadjudicated" and "adjudicated with nothing
 * recorded" the same value, which is `01-diagnosis.md`'s R6 shape in the one place that decides
 * whether three comparisons run. Here the `false` arm carries no baseline at all, so a caller cannot
 * read one off an unadjudicated major, and the refusal has the version and the recorded majors
 * because both arms carry them.
 */
export type EngineAdjudication =
  | {
      readonly adjudicated: true
      readonly major: number
      readonly serverVersionNum: number
      readonly baseline: EngineBaseline
    }
  | {
      readonly adjudicated: false
      readonly major: number
      readonly serverVersionNum: number
      readonly recorded: readonly number[]
    }

/** ISO-16's boot-time derivation: one number in, one adjudication out. */
export function adjudicationOf(serverVersionNum: number): EngineAdjudication {
  const major = majorOf(serverVersionNum)
  const baseline = (ADJUDICATED_MAJORS as Record<number, EngineBaseline | undefined>)[major]
  return baseline === undefined
    ? { adjudicated: false, major, serverVersionNum, recorded: RECORDED_MAJORS }
    : { adjudicated: true, major, serverVersionNum, baseline }
}

/**
 * The refusal ISO-16 fails closed with, as a sentence rather than as a thrown error.
 *
 * The caller throws, because the same text is what the doctor prints when the flag admits the major,
 * and a refusal whose wording differs between the boot and the report is two descriptions of one
 * state. It names the version it READ and not the major it derived, because an operator comparing it
 * against `SELECT version()` needs the number the engine gave.
 */
export function unadjudicatedEngineMessage(adjudication: EngineAdjudication): string {
  return (
    `sol read server_version_num ${adjudication.serverVersionNum}, so this cluster is PostgreSQL ` +
    `major ${adjudication.major}, and sol records a baseline for ` +
    `${RECORDED_MAJORS.join(', ')} only. ISO-15's per-major axes (${PER_MAJOR_AXES.join(', ')}) ` +
    `compare against a set recorded per major and there is no such set for ${adjudication.major}, ` +
    `so they cannot run. Comparing against another major's set would report every element that ` +
    `major added or dropped. Set isolation.acknowledgeUnadjudicatedEngineVersion to boot with those ` +
    `axes declared as not compared, which is a weaker posture this host chose, or derive a baseline ` +
    `for ${adjudication.major} and record it in engine_baselines.ts`
  )
}
