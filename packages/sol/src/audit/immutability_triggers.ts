import { IMMUTABLE_TABLES, type ImmutableTable } from './immutable_tables.js'

/**
 * WRM-05's reader: what the engine says about each immutability trigger on each chain table, per
 * table and per trigger, over closed vocabularies a consumer cannot widen by accident.
 *
 * WHAT IT REPLACES AND WHY IT IS A READER RATHER THAN A FIX. The package sol replaces carries
 * `compliance/controls/audit_immutability_control.ts`, which names three triggers, scopes its query
 * to `c.relname = 'tenant_audit_logs'`, puts `tgenabled` in neither the projection nor the predicate,
 * and returns `status: 'satisfied'` on the presence of the names, under six framework citations. Sol
 * does not own that control: `README.md`'s settled decisions move `compliance` out to a satellite and
 * `20-execution.md` lands it in wave 10. What sol owns is the INPUT the control reads, so this module
 * publishes observations and no verdict at all, and every consumer, in sol or in a satellite, has to
 * say what each observation means.
 *
 * THE TRIGGERS ARE FOUND BY WHAT THEY FIRE ON AND NEVER BY NAME, which is stronger than WRM-05 asks
 * for and is the correction of the old control's real defect rather than of its symptom. A name-keyed
 * projection is wrong in BOTH directions: it reports `no-such-trigger` for a host whose published stub
 * named its triggers differently, which is every host that took the stub before a rename, and it
 * reports a trigger as present when a trigger of that name fires on something else entirely. What
 * decides which slot a row lands in is `tgtype`, the catalog's own bitmask of timing, level and
 * commands, so the question this reader answers is "does anything refuse an UPDATE on this table",
 * which is the question the control was always trying to ask.
 *
 * AND THERE IS NO TRIGGER NAME IN THE OUTPUT, which WRM-05 requires in those words, so presence is
 * not a value a consumer can test. The consequence is carried in the refusal rather than hidden: when
 * the boot refuses a trigger's shape it names the TABLE and the COMMAND and not the trigger, because
 * the name belongs to the generator that renders it and what a host runs to repair the state is
 * `sol:audit:harden`, which needs no name from anybody.
 *
 * WHAT IT CANNOT SEE, and all three are measured rather than argued, in
 * `design/sol-build/_evidence/wave8-2026-12-01/RESULT-w4.txt` against PostgreSQL 17.3 with an owner
 * that is neither superuser nor `BYPASSRLS`. A trigger whose enablement is `'O'` does not fire in a
 * session whose `session_replication_role` is `replica`, and no projection of `pg_trigger` can see
 * that some past session had it set [W4-08, W4-09, W4-10]; `ENABLE ALWAYS` is the answer and
 * `TRIGGER_ENABLEMENTS` is what makes a consumer say so [W4-13]. A trigger recreated with a `WHEN`
 * clause reads `'A'` with an unchanged function digest and permits the write [W4-16, W4-18], which is
 * why {@link TriggerObservation} carries the shape and not the enablement alone. And the trigger
 * function's body can be replaced with `RETURN NEW`, leaving every column here reading clean while
 * the write goes through [W4-19, W4-20], which is why the digest is reported and not refused on. So
 * this reader reports what it observed and is not a proof of immutability; the layer that detects the
 * write that got through anyway is WRM-03's chain, which is the argument for having both.
 */

/**
 * The three mutating commands sol installs an immutability trigger for, which is the inner key of the
 * matrix below.
 *
 * It is the inner key and not a per-table aggregate because that is what makes the mechanism match
 * the fact on the ground: each chain-table stub installs three triggers, and a table whose `UPDATE`
 * trigger fires while its `DELETE` trigger is disabled has to be spellable or the reader cannot
 * report it. `insert` is deliberately absent, because an append is the one thing these tables admit.
 */
export const IMMUTABILITY_TRIGGER_ROLES = ['update', 'delete', 'truncate'] as const

/** One of {@link IMMUTABILITY_TRIGGER_ROLES}. */
export type ImmutabilityTriggerRole = (typeof IMMUTABILITY_TRIGGER_ROLES)[number]

/**
 * Every value `pg_trigger.tgenabled` can hold, as the catalog spells them.
 *
 * `'O'` is origin, what `CREATE TRIGGER` gives and what fires outside a replica session; `'D'` is
 * disabled; `'R'` fires ONLY in a replica session, so on a primary it does not fire at all while
 * still being present and still not being disabled; `'A'` is always.
 *
 * IT IS PUBLISHED AS AN ARRAY BESIDE THE TYPE, per discipline rule 12, AND WRM-05's REASON FOR THAT
 * IS WRONG, WHICH WAS MEASURED RATHER THAN REASONED. The Mechanism field says publishing the array is
 * "what makes `Record<(typeof TRIGGER_ENABLEMENTS)[number], Verdict>` a compile error when a member
 * is added, where `Record<TriggerEnablement, Verdict>` over an open exported union would accept a
 * missing `'R'` in silence". Both forms were compiled with a member's arm removed and both give the
 * same `TS2741`, because {@link TriggerEnablement} is DERIVED from this array and is therefore the
 * identical closed union: there is no open union here for the second form to be loose over. The claim
 * would be true of a hand-written `type TriggerEnablement = 'O' | 'D' | 'R' | 'A'`, which is a type
 * that can drift from its array, and that is the spelling
 * `check-no-trigger-catalog-query-outside-reader.mjs` rule 4 forbids so that the argument stays true
 * of this module rather than being asserted about it.
 *
 * WHAT THE ARRAY DOES BUY, with the overclaim removed: a runtime value, which
 * {@link parseTriggerEnablement} needs to decide membership at the boundary and which a type cannot
 * provide, and one place a fifth member is added. Both are real and neither is the consumer's compile
 * error the block credits it with.
 */
export const TRIGGER_ENABLEMENTS = ['O', 'D', 'R', 'A'] as const

/** One of {@link TRIGGER_ENABLEMENTS}. */
export type TriggerEnablement = (typeof TRIGGER_ENABLEMENTS)[number]

/** When a trigger fires relative to the statement, as `tgtype`'s timing bits spell it. */
export const TRIGGER_TIMINGS = ['before', 'after', 'instead-of'] as const

/** One of {@link TRIGGER_TIMINGS}. */
export type TriggerTiming = (typeof TRIGGER_TIMINGS)[number]

/** Whether a trigger is consulted once per row or once per statement. */
export const TRIGGER_LEVELS = ['row', 'statement'] as const

/** One of {@link TRIGGER_LEVELS}. */
export type TriggerLevel = (typeof TRIGGER_LEVELS)[number]

/**
 * The level a refusing trigger must have for each command, which is an ENGINE FACT and not a choice.
 *
 * WRM-05's boot check is specified as requiring every trigger to be `BEFORE` and `FOR EACH ROW`, and
 * that is not satisfiable: `CREATE TRIGGER ... BEFORE TRUNCATE ... FOR EACH ROW` is refused with
 * `0A000`, "TRUNCATE FOR EACH ROW triggers are not supported" [W4-05], which is why both published
 * stubs already write the truncate guard `FOR EACH STATEMENT`. So the level is keyed per command, and
 * it is a `Record` over the closed role array rather than a conditional, so a fourth command cannot
 * join {@link IMMUTABILITY_TRIGGER_ROLES} without an answer here.
 */
export const REQUIRED_TRIGGER_LEVEL: Record<ImmutabilityTriggerRole, TriggerLevel> = {
  update: 'row',
  delete: 'row',
  truncate: 'statement',
}

/**
 * What the catalog said about one trigger slot, where absence has its own representation rather than
 * being folded into a value.
 *
 * FOUR MEMBERS AND NOT THE THREE WRM-05 WRITES, and the fourth is the one this tree forced. The
 * invariant's union is `found | no-such-trigger | unreadable`, and under it a host that has not yet
 * run the chain-table migration answers `no-such-trigger` for all six slots, which is true and
 * useless: the repair for "the table is not there" is `migration:run` and the repair for "the table
 * is there with no trigger" is `sol:audit:harden`, and a consumer handed one value for both has to go
 * and look. `no-such-relation` is the same distinction `ChainConstraintReadOutcome` already keeps
 * with its `no-table` member, for the same reason and in the same wave.
 *
 * THE SHAPE IS ON THIS ARM RATHER THAN IN A SECOND READER, and the choke is why. WRM-05's scan admits
 * exactly one module in sol naming `pg_trigger`, so a second projection for the boot's shape read
 * would need a second home for the identifier the scan exists to confine. One query answers both
 * questions, which also means the doctor's digest line and the boot's shape refusal cannot disagree
 * about what they read.
 */
export type TriggerObservation =
  | {
      readonly kind: 'found'
      readonly enablement: TriggerEnablement
      readonly timing: TriggerTiming
      readonly level: TriggerLevel
      /**
       * Whether the trigger carries a `WHEN` clause, which is the one column that distinguishes a
       * trigger that refuses from one recreated `WHEN (false)`: that one reads `'A'`, carries an
       * unchanged function digest, and permits the write [W4-16, W4-18].
       */
      readonly conditional: boolean
      /**
       * A digest of the trigger function's body, which is tamper EVIDENCE and never a verdict.
       *
       * It is not compared against anything sol rendered, and the reason is WRM-05's own: the chain
       * table stubs are published into a host's migrations directory and sol never republishes one, so
       * the function's text belongs to the host and a digest sol recorded could never match it. What
       * it is good for is a difference from what the SAME host read at its last boot, which is the
       * route where the body is replaced with `RETURN NEW` and every other column here still reads
       * clean [W4-19, W4-20].
       */
      readonly bodyDigest: string
    }
  | { readonly kind: 'no-such-trigger' }
  | { readonly kind: 'no-such-relation' }
  | { readonly kind: 'unreadable'; readonly why: string }

/** The kinds {@link TriggerObservation} can take, closed, so a consumer's own map is checkable. */
export const TRIGGER_OBSERVATION_KINDS = [
  'found',
  'no-such-trigger',
  'no-such-relation',
  'unreadable',
] as const

/** One of {@link TRIGGER_OBSERVATION_KINDS}. */
export type TriggerObservationKind = (typeof TRIGGER_OBSERVATION_KINDS)[number]

/** One observation per table per trigger, which is what a consumer is handed and all it is handed. */
export type ImmutabilityTriggerMatrix = Record<
  ImmutableTable,
  Record<ImmutabilityTriggerRole, TriggerObservation>
>

/**
 * Parse `tgenabled` totally, so a fifth value the engine might report cannot reach a lookup the
 * compiler believes is exhaustive.
 *
 * THIS PARSER IS THE PART THE FIRST DRAFT OF WRM-05 DID NOT HAVE, and without it the closed
 * four-member vocabulary was a claim about a value nothing checked: `tgenabled` arrives from the
 * driver as a `string` and a cast at the seam would have put an unknown straight into a `Record` the
 * compiler read as total. It takes `unknown` rather than `string` for the reason WRM-08's format
 * parser records: a column holding a non-string answers here rather than being coerced, since
 * `String(...)` of almost anything is a string and some of those strings are members.
 */
export function parseTriggerEnablement(
  raw: unknown
):
  | { readonly kind: 'known'; readonly value: TriggerEnablement }
  | { readonly kind: 'unknown'; readonly raw: unknown } {
  if (typeof raw !== 'string') return { kind: 'unknown', raw }
  const found = (TRIGGER_ENABLEMENTS as readonly string[]).includes(raw)
  return found ? { kind: 'known', value: raw as TriggerEnablement } : { kind: 'unknown', raw }
}

/**
 * The bits of `pg_trigger.tgtype`, named once, from the engine's own `src/include/catalog/pg_trigger.h`.
 *
 * They are named rather than inlined because the three facts the shape read needs are each a different
 * bit and a magic number in a predicate is the one spelling a reader cannot check: `tgtype` 19 for a
 * `BEFORE UPDATE FOR EACH ROW` trigger and 34 for a `BEFORE TRUNCATE FOR EACH STATEMENT` one are
 * observations [W4-03] and not something anybody should have to decode twice.
 */
const TG_ROW = 1 << 0
const TG_BEFORE = 1 << 1
const TG_DELETE = 1 << 3
const TG_UPDATE = 1 << 4
const TG_TRUNCATE = 1 << 5
const TG_INSTEAD = 1 << 6

/** Which of sol's three roles a `tgtype` bitmask says the trigger fires on. */
const ROLE_BIT: Record<ImmutabilityTriggerRole, number> = {
  update: TG_UPDATE,
  delete: TG_DELETE,
  truncate: TG_TRUNCATE,
}

/** What a trigger's `tgtype` declares, or that the value was not one this build can decode. */
export type TriggerTypeParse =
  | {
      readonly kind: 'known'
      readonly timing: TriggerTiming
      readonly level: TriggerLevel
      readonly firesOn: readonly ImmutabilityTriggerRole[]
    }
  | { readonly kind: 'unknown'; readonly raw: unknown }

/**
 * Parse `tgtype` totally, which is the second boundary this module has and the one with more ways to
 * be wrong than the first.
 *
 * A bitmask is an integer, so "unknown" here is not an unlisted member but a value that is not an
 * integer at all, which is what the driver hands back for a column it could not read: `int2` arrives
 * as a `number` from `pg` and as something else from a driver that decodes differently, and either
 * way a `Number()` of it would turn `undefined` into `NaN` and `NaN & 1` into `0`, reporting a
 * statement-level `AFTER` trigger that fires on nothing. That is a value with no representation in
 * this union, so it has one.
 */
export function parseTriggerType(raw: unknown): TriggerTypeParse {
  const n = typeof raw === 'number' ? raw : typeof raw === 'string' ? Number(raw) : Number.NaN
  if (!Number.isInteger(n) || n < 0) return { kind: 'unknown', raw }
  const timing: TriggerTiming =
    (n & TG_INSTEAD) !== 0 ? 'instead-of' : (n & TG_BEFORE) !== 0 ? 'before' : 'after'
  const level: TriggerLevel = (n & TG_ROW) !== 0 ? 'row' : 'statement'
  const firesOn = IMMUTABILITY_TRIGGER_ROLES.filter((role) => (n & ROLE_BIT[role]) !== 0)
  return { kind: 'known', timing, level, firesOn }
}

/**
 * The minimal query surface the read needs, so the reader is drivable from a spec with no application.
 *
 * It is the same interface shape `ChainCatalogReader` has, declared separately rather than shared,
 * because sharing it would make this module import WRM-09's and put two invariants' boundaries in one
 * type whose next change is one of theirs.
 */
export interface TriggerCatalogReader {
  /**
   * Run a statement with positional `?` bindings, which is Lucid's spelling and not the driver's.
   *
   * It returns `unknown` rather than a row type because every driver in this platform answers a
   * different shape, an array or an object carrying `rows`, and narrowing it here would make the
   * interface a claim about one of them. {@link readImmutabilityTriggers} normalises both.
   */
  rawQuery(sql: string, bindings?: readonly unknown[]): Promise<unknown>
}

/**
 * Every non-internal trigger on the chain tables, with the four columns a shape read needs.
 *
 * `tgtype` IS PROJECTED RAW, because decoding a bitmask in SQL would put the bit meanings in a second
 * place and the engine's `pg_get_triggerdef` returns a sentence rather than a shape. `tgqual IS NOT
 * NULL` is projected rather than `tgqual`, because the expression tree is `pg_node_tree` and what
 * this reader needs to know is only whether there IS a condition [W4-17].
 */
function triggersSql(tableCount: number): string {
  return `
  SELECT c.relname AS relation,
         t.tgenabled::text AS tgenabled,
         t.tgtype AS tgtype,
         t.tgqual IS NOT NULL AS conditional,
         md5(p.prosrc) AS body_digest
    FROM pg_trigger t
    JOIN pg_class c ON c.oid = t.tgrelid
    JOIN pg_namespace n ON n.oid = c.relnamespace
    JOIN pg_proc p ON p.oid = t.tgfoid
   WHERE n.nspname = ? AND c.relname IN (${placeholders(tableCount)}) AND NOT t.tgisinternal`
}

/** Which of the chain tables exist, so an absent relation is not reported as an absent trigger. */
function relationsSql(tableCount: number): string {
  return `
  SELECT c.relname AS relation
    FROM pg_class c
    JOIN pg_namespace n ON n.oid = c.relnamespace
   WHERE n.nspname = ? AND c.relname IN (${placeholders(tableCount)}) AND c.relkind IN ('r', 'p')`
}

/**
 * `?, ?` for as many tables as the array holds, which is why the two queries are functions.
 *
 * AN `= ANY(?)` WITH ONE ARRAY BINDING WOULD HAVE BEEN SHORTER AND IS NOT WHAT THIS DRIVER DOES. Knex
 * expands an array binding into a comma-separated list rather than passing a PostgreSQL array, so
 * `ANY(?)` receives the first element and compares against a scalar: the query would have returned
 * `tenant_audit_logs`' triggers and silently reported `worm_ledger`'s as absent, which is a wrong
 * answer in the direction that reads as a finding. One placeholder per member, derived from the
 * array's own length, makes a third chain table join the predicate with no edit here.
 */
function placeholders(count: number): string {
  return Array.from({ length: count }, () => '?').join(', ')
}

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

/** Fill every slot of the matrix with one answer, which is how both failure arms are built. */
function uniformMatrix(observation: TriggerObservation): ImmutabilityTriggerMatrix {
  const matrix = {} as ImmutabilityTriggerMatrix
  for (const table of IMMUTABLE_TABLES) {
    const perRole = {} as Record<ImmutabilityTriggerRole, TriggerObservation>
    for (const role of IMMUTABILITY_TRIGGER_ROLES) perRole[role] = observation
    matrix[table] = perRole
  }
  return matrix
}

/**
 * Read the catalog and report one observation per table per trigger.
 *
 * IT NEVER THROWS AND IT NEVER RETURNS A PARTIAL MATRIX, which is the fail-closed-on-absence posture
 * WRM-05 asks for carried by the type rather than by prose. A read that could not happen fills every
 * slot with `unreadable` and the reason the driver gave, so a consumer cannot mistake it for a host
 * with no triggers; a relation that is not there fills its own row with `no-such-relation`; and a
 * `tgenabled` or `tgtype` value this build cannot decode becomes `unreadable` for that slot alone
 * rather than reaching any lookup.
 *
 * A TRIGGER THAT FIRES ON TWO COMMANDS OCCUPIES TWO SLOTS, which falls out of keying on `tgtype` and
 * is correct: `BEFORE UPDATE OR DELETE` is one trigger refusing two things, and a reader that filed it
 * once would report `no-such-trigger` for whichever command it did not pick.
 */
export async function readImmutabilityTriggers(
  db: TriggerCatalogReader,
  schema: string
): Promise<ImmutabilityTriggerMatrix> {
  const tables = [...IMMUTABLE_TABLES]
  let triggerRows: Array<Record<string, unknown>>
  let present: Set<string>
  try {
    present = new Set(
      rowsOf(await db.rawQuery(relationsSql(tables.length), [schema, ...tables])).map((row) =>
        String(row.relation)
      )
    )
    triggerRows = rowsOf(await db.rawQuery(triggersSql(tables.length), [schema, ...tables]))
  } catch (error) {
    return uniformMatrix({
      kind: 'unreadable',
      why: error instanceof Error ? error.message : String(error),
    })
  }

  const matrix = {} as ImmutabilityTriggerMatrix
  for (const table of IMMUTABLE_TABLES) {
    const perRole = {} as Record<ImmutabilityTriggerRole, TriggerObservation>
    const absent: TriggerObservation = present.has(table)
      ? { kind: 'no-such-trigger' }
      : { kind: 'no-such-relation' }
    for (const role of IMMUTABILITY_TRIGGER_ROLES) perRole[role] = absent
    matrix[table] = perRole
  }

  for (const row of triggerRows) {
    const relation = String(row.relation)
    const perRole = matrix[relation as ImmutableTable]
    // A ROW FOR A RELATION THE ARRAY DOES NOT NAME IS DROPPED AND THAT CANNOT HAPPEN, because the
    // query binds the array as its own predicate. It is guarded anyway rather than cast, since the
    // alternative is writing into a `Record` slot the type says exists on the strength of a string.
    if (perRole === undefined) continue
    const type = parseTriggerType(row.tgtype)
    if (type.kind === 'unknown') {
      const why = `sol could not decode pg_trigger.tgtype for a trigger on "${relation}": ${JSON.stringify(row.tgtype)}`
      for (const role of IMMUTABILITY_TRIGGER_ROLES) perRole[role] = { kind: 'unreadable', why }
      continue
    }
    const enablement = parseTriggerEnablement(row.tgenabled)
    for (const role of type.firesOn) {
      perRole[role] =
        enablement.kind === 'known'
          ? {
              kind: 'found',
              enablement: enablement.value,
              timing: type.timing,
              level: type.level,
              conditional: row.conditional === true,
              bodyDigest: String(row.body_digest ?? ''),
            }
          : {
              kind: 'unreadable',
              why:
                `sol read a trigger on "${relation}" that fires on ${role.toUpperCase()}, and its ` +
                `pg_trigger.tgenabled is ${JSON.stringify(enablement.raw)}, which is not one of ` +
                `${TRIGGER_ENABLEMENTS.join(', ')}. An unrecognised enablement is reported as ` +
                `unreadable rather than as a verdict, because sol cannot say whether it fires.`,
            }
    }
  }

  return matrix
}
