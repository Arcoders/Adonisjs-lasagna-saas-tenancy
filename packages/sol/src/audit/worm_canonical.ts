import { createHash } from 'node:crypto'
import { assertNever } from '../sdk/assert_never.js'
import { renderChainKey } from './worm_chain_key.js'
import type { WormLedgerEntry } from './worm_ledger_writer.js'

/**
 * WRM-08: the canonical serialisation the chain checksum covers, declared rather than written out.
 *
 * WHY THIS MODULE EXISTS AND WHY IT IMPORTS A TYPE AND NOT A VALUE. The canonicaliser lived inside
 * `worm_ledger_writer.ts` as a function whose body WAS the field list, so the set of columns inside
 * the checksum was eight lines of an argument to `JSON.stringify` and nothing held it against the
 * columns the table has. A column added to {@link WormLedgerEntry} reached the writer, the table and
 * the verifier while falling outside the checksum, and every behavioural test stayed green: the
 * writer and the verifier agree with each other whatever they agree on. The import of
 * {@link WormLedgerEntry} is `import type`, which is erased, so the writer imports these values and
 * this module imports the writer's types with no cycle at runtime.
 *
 * THE RENDERER'S CONTRACT IS ONE RULE AND IT IS THE RENDERER'S JOB. Every entry in
 * {@link CHECKSUM_DISPOSITION} that is `canonical` returns a `string`, and the canonical text is
 * `JSON.stringify` of those strings in {@link CANONICAL_WORM_FIELDS}'s order, so the outer
 * serialisation is what delimits and escapes them. A renderer therefore has to make ABSENCE
 * unambiguous itself, and the three nullable fields do it the same way, through `JSON.stringify` of
 * their own value, so a null renders as the four characters `null` and a string renders quoted. The
 * device matters: a sentinel like the empty string would fold `subjectHash: null` and
 * `subjectHash: ''` into one checksum, which is `01-diagnosis.md`'s R6 inside the very serialisation
 * this invariant exists to pin.
 */

/** Every canonical format this build can render. A format is a name, so the column is `text`. */
export const CANONICAL_FORMATS = ['1'] as const

/** One of {@link CANONICAL_FORMATS}, which is what the `format` column stores. */
export type CanonicalFormat = (typeof CANONICAL_FORMATS)[number]

/**
 * The format every row this build writes is stamped with.
 *
 * It is a constant and not the last member of the array, because "the newest format" is a reading of
 * an array's order and the writer's format is a decision. Retiring a format is then two edits a
 * reviewer sees separately: the canonicaliser leaves {@link canonicalUnder}'s switch and the member
 * leaves the array, and WRM-08's retention rule is what says the first may not happen alone.
 */
export const CURRENT_CANONICAL_FORMAT: CanonicalFormat = '1'

/**
 * How one key of a chained entry relates to the checksum.
 *
 * IT TOOK A TYPE PARAMETER ON 2026-12-03, with `WormLedgerEntry` as the default, because WRM-03
 * gives sol a SECOND chained relation whose columns are its own: `tenant_audit_logs` carries an
 * actor, an address and no subject hash, so its disposition map is over its keys and not over the
 * ledger's. The default is what keeps the change off every existing reader, including a host writing
 * `ChecksumDisposition` by name, and the construct is unchanged: a `Record<keyof I, V>` with a
 * set-equality assertion over an ordered array, applied twice to two closed key sources.
 */
export type ChecksumDisposition<Entry = WormLedgerEntry> =
  | { readonly kind: 'canonical'; readonly render: (entry: Entry) => string }
  | { readonly kind: 'excluded'; readonly why: string }

/**
 * Every key of {@link WormLedgerEntry}, dispositioned once, in one place.
 *
 * `satisfies Record<keyof WormLedgerEntry, ChecksumDisposition>` is what forces it: a column added to
 * the entry is a compile error HERE until somebody writes either how it renders or why it is out, and
 * `why` is a sentence a reviewer reads in the diff beside the column that arrived.
 *
 * WHAT THIS FORCES IS A DECLARATION AND NOT A CORRECT ONE, which is WRM-08's own honesty bound and
 * is repeated here because this is where somebody would overclaim it: a new column declared
 * `excluded` with a careless `why` is outside the checksum and compiles. What the map removes is the
 * SILENT case, where a column joins the table and nobody was asked.
 *
 * `format` IS EXCLUDED ON PURPOSE AND IT IS THE ONE EXCLUSION WITH AN ARGUMENT. A stored format id
 * flipped to another member of {@link CANONICAL_FORMATS} makes verification recompute the row under a
 * different canonicaliser and report `broken`, which is the correct answer, because editing a stored
 * row is exactly what the chain exists to report. Inside the checksum it would instead make the row
 * `broken` for a second reason and tell a reader nothing new.
 */
export const CHECKSUM_DISPOSITION = {
  tenantId: { kind: 'canonical', render: (e) => e.tenantId },
  seq: { kind: 'canonical', render: (e) => e.seq },
  action: { kind: 'canonical', render: (e) => e.action },
  subjectHash: { kind: 'canonical', render: (e) => JSON.stringify(e.subjectHash) },
  category: { kind: 'canonical', render: (e) => JSON.stringify(e.category) },
  reason: { kind: 'canonical', render: (e) => JSON.stringify(e.reason) },
  metadata: { kind: 'canonical', render: (e) => stableStringify(e.metadata) },
  occurredAt: { kind: 'canonical', render: (e) => new Date(e.occurredAt).toISOString() },
  chain: { kind: 'canonical', render: (e) => renderChainKey(e.chain) },
  id: {
    kind: 'excluded',
    why: 'a surrogate the writer mints per row, which carries no fact about the event and would make two otherwise identical rows differ for a reason no auditor can check',
  },
  checksum: {
    kind: 'excluded',
    why: 'the output of this very serialisation, so including it is not a choice but a circularity',
  },
  prevChecksum: {
    kind: 'excluded',
    why: 'the link is covered by being APPENDED to the canonical text rather than rendered inside it, which is what makes the chain a chain; rendering it here as well would hash the previous checksum twice and say nothing more',
  },
  format: {
    kind: 'excluded',
    why: 'a stored id flipped to another member of CANONICAL_FORMATS already reports `broken`, because verification then recomputes the row under a different canonicaliser, and that is the correct answer for an edited stored row',
  },
} as const satisfies Record<keyof WormLedgerEntry, ChecksumDisposition>

/**
 * The canonical fields IN ORDER, which is the half the type system cannot hold.
 *
 * `satisfies readonly (keyof WormLedgerEntry)[]` catches a stray name; nothing catches a wrong order,
 * and this block does not claim otherwise. The golden is what pins the order, which is the whole
 * argument for having a golden at all.
 *
 * EIGHT OF THESE ARE CORE'S, IN CORE'S ORDER, AND `chain` IS APPENDED NINTH. The position is a
 * choice: appending it leaves the eight where they were, so the golden's diff at the commit that
 * moved the bytes reads as eight positions re-rendered plus one arriving, rather than as nine
 * positions all moving.
 */
export const CANONICAL_WORM_FIELDS = [
  'tenantId',
  'seq',
  'action',
  'subjectHash',
  'category',
  'reason',
  'metadata',
  'occurredAt',
  'chain',
] as const satisfies readonly (keyof WormLedgerEntry)[]

/** One of {@link CANONICAL_WORM_FIELDS}. */
export type CanonicalWormField = (typeof CANONICAL_WORM_FIELDS)[number]

/** The keys {@link CHECKSUM_DISPOSITION} calls `canonical`, derived from the map rather than listed. */
type DispositionedCanonical = {
  [K in keyof typeof CHECKSUM_DISPOSITION]: (typeof CHECKSUM_DISPOSITION)[K] extends {
    kind: 'canonical'
  }
    ? K
    : never
}[keyof typeof CHECKSUM_DISPOSITION]

/**
 * The array and the map's `canonical` keys are the same set, held in BOTH directions.
 *
 * Without this the array is closed against deletion and open against addition: a new audit column
 * given a `canonical` disposition and a renderer, with the array left alone, falls outside the
 * checksum while the golden stays green, because the golden's fixture rows do not carry it.
 *
 * THE TUPLE WRAPPERS ARE DEFENSIVE AND NOT LOAD-BEARING, AND THAT IS A MEASUREMENT RATHER THAN A
 * GUESS. `13-audit-worm.md` section 7 says the wave that lands this spelling owes a check on it, and
 * the check came back the opposite way round from the assumption it was run on. The assumption was
 * that written naked, `Exclude<A, B> extends never ? true : never`, the conditional distributes over
 * a `never` checked type and evaluates to `never` for the EMPTY case, so the assertion would fail
 * exactly when the sets agree: the control inverted. It does not. Distribution needs the checked type
 * to be a naked type PARAMETER, and `Exclude<A, B>` resolves to a concrete type before the outer
 * conditional sees it, so the naked spelling compiles when the sets agree and fails when they do not,
 * exactly as the wrapped one does. All three states were planted and watched: naked with the sets
 * agreeing compiles, naked with a mismatch fails `TS2322`, wrapped with the same mismatch fails
 * `TS2322` at the same line. The wrappers stay because `[X] extends [never]` is the spelling that is
 * correct in EVERY position rather than only in this one, so moving either constant inside a generic
 * later cannot silently invert it; what they do not buy is anything today, and saying otherwise would
 * be the dishonest strong mechanism `00-foundation.md` section 2 forbids.
 *
 * Both constants were watched failing against a planted mismatch in each direction, and the two
 * directions need DIFFERENT plants: a name in the array that the map calls `excluded` fires the first
 * one, and a `canonical` disposition the array lacks fires the second. A measurement of one says
 * nothing about the other.
 */
const _arrayFieldsAreAllDispositionedCanonical: [
  Exclude<CanonicalWormField, DispositionedCanonical>,
] extends [never]
  ? true
  : never = true
const _dispositionedCanonicalAreAllInTheArray: [
  Exclude<DispositionedCanonical, CanonicalWormField>,
] extends [never]
  ? true
  : never = true
void _arrayFieldsAreAllDispositionedCanonical
void _dispositionedCanonicalAreAllInTheArray

/** The fields of an entry a canonicaliser reads, which is every canonical field and nothing else. */
export type CanonicalWormSource = Pick<WormLedgerEntry, CanonicalWormField>

/** A stable JSON serialization with sorted keys, so jsonb key-reordering can't change the checksum. */
export function stableStringify(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null'
  if (Array.isArray(value)) return '[' + value.map(stableStringify).join(',') + ']'
  const obj = value as Record<string, unknown>
  const keys = Object.keys(obj).sort()
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(obj[k])).join(',') + '}'
}

/**
 * The canonical text of one row under format `1`.
 *
 * An array and not an object, so there is no key-order ambiguity, built from
 * {@link CANONICAL_WORM_FIELDS} and the map's renderers rather than from a literal list, which is the
 * point of the two declarations above.
 */
function canonicalFormat1(source: CanonicalWormSource): string {
  return JSON.stringify(
    CANONICAL_WORM_FIELDS.map((field) => {
      const disposition = CHECKSUM_DISPOSITION[field]
      // The narrowing is the set-equality assertion made local: every member of the array is
      // `canonical` in the map, which is what the two constants above hold, so this branch is the
      // only one reachable and the throw is there because a reader cannot see that from here.
      if (disposition.kind !== 'canonical') {
        throw new Error(
          `WRM-08: "${field}" is in CANONICAL_WORM_FIELDS and is not \`canonical\` in ` +
            `CHECKSUM_DISPOSITION. The two are held against each other at compile time in both ` +
            `directions, so reaching this means one of them was edited without the other and the ` +
            `assertion that holds them was removed with it.`
        )
      }
      return disposition.render(source as WormLedgerEntry)
    })
  )
}

/** A function from a row to its canonical text, which is what a format id names. */
export type Canonicaliser = (source: CanonicalWormSource) => string

/**
 * The canonicaliser a stored format names, total over {@link CanonicalFormat}.
 *
 * A `switch` with `assertNever` rather than a `Record` lookup, because the lookup's failure
 * mode is the one WRM-08 names as the worst outcome available: `CANONICALISERS[stored] ?? current` is
 * one line away, `noUncheckedIndexedAccess` adds no `undefined` to a mapped type with literal keys,
 * and that line recomputes an unknown-format row under today's canonicaliser and reports it
 * `broken`, which is a false accusation of tampering. A `switch` has no `??` to reach for.
 */
export function canonicalUnder(format: CanonicalFormat, source: CanonicalWormSource): string {
  switch (format) {
    case '1':
      return canonicalFormat1(source)
    default:
      return assertNever(format, 'WORM canonical format')
  }
}

/**
 * The canonical serialization the checksum covers, under the format the caller names.
 *
 * The format is a REQUIRED first argument and has no default, which is the difference between this
 * and what it replaces. The old signature took `(row, seq)` and rendered under whatever the build
 * happened to do, so a verifier walking old rows had nothing to pass and no way to be wrong on
 * purpose.
 */
export function canonicalWormFields(format: CanonicalFormat, source: CanonicalWormSource): string {
  return canonicalUnder(format, source)
}

/**
 * The chain's LINK rule, which is the one thing no chained relation may spell for itself.
 *
 * sha256 over a canonical text with the previous checksum APPENDED after a newline, which is what
 * `prevChecksum`'s exclusion from {@link CHECKSUM_DISPOSITION} says from the other side: the link is
 * covered by being appended rather than by being rendered inside the text, and that is what makes
 * the chain a chain. The newline is part of the format.
 *
 * IT IS A FUNCTION OF ITS OWN AS OF 2026-12-03, because WRM-03 gives sol a SECOND chained relation
 * and `wormChecksum` below takes a `CanonicalWormSource`, which is the ledger's row and nothing
 * else. The mechanics the two relations share call this; `wormChecksum` is the ledger's named entry
 * into it and is unchanged for every caller, which is what keeps the published surface still. Had
 * the shared module restated the rule instead, the chain's definition would have been in two places
 * and discipline rule 3 is this bundle's name for what happens next.
 */
export function chainLink(canonicalText: string, prevChecksum: string | null): string {
  return createHash('sha256')
    .update(canonicalText + '\n' + (prevChecksum ?? ''), 'utf8')
    .digest('hex')
}

/**
 * The chain checksum for a LEDGER row: {@link chainLink} over this relation's canonical text.
 *
 * The format is a REQUIRED first argument and has no default, which is the difference between this
 * and what it replaced: the old signature rendered under whatever the build happened to do, so a
 * verifier walking old rows had nothing to pass and no way to be wrong on purpose.
 */
export function wormChecksum(
  format: CanonicalFormat,
  source: CanonicalWormSource,
  prevChecksum: string | null
): string {
  return chainLink(canonicalUnder(format, source), prevChecksum)
}

/**
 * The format a stored row claims, or a refusal carrying the raw value.
 *
 * PARSED AT THE BOUNDARY AND DISPATCHED AFTER, IN THAT ORDER, which is the same treatment WRM-05's
 * `tgenabled` gets and for the same reason. Without this the stored id arrives typed `string` and the
 * only thing standing between it and today's canonicaliser is somebody's discipline. The `unknown`
 * branch is the ONLY constructor of WRM-02's `unverifiable` verdict, and what makes that verdict
 * reachable with one format in existence is not a deleted canonicaliser, which the retention rule
 * forbids, but a stored value that is not a member of the vocabulary at all: a hand-edited row, a
 * restore from a build that had a second format, or a corrupted column reaches it without anybody
 * breaking a rule.
 */
export function parseCanonicalFormat(
  raw: unknown
):
  | { readonly kind: 'known'; readonly value: CanonicalFormat }
  | { readonly kind: 'unknown'; readonly raw: unknown } {
  if (typeof raw !== 'string') return { kind: 'unknown', raw }
  const match = (CANONICAL_FORMATS as readonly string[]).includes(raw)
  return match ? { kind: 'known', value: raw as CanonicalFormat } : { kind: 'unknown', raw }
}
