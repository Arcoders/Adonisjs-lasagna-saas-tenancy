import { test } from '@japa/runner'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import type { WormLedgerRow } from '../../../../src/audit/worm_ledger_writer.js'
import {
  CANONICAL_WORM_FIELDS,
  CURRENT_CANONICAL_FORMAT,
  canonicalWormFields,
  wormChecksum,
  type CanonicalWormSource,
} from '../../../../src/audit/worm_canonical.js'
import type { WormChainKey } from '../../../../src/audit/worm_chain_key.js'

/**
 * WRM-08's byte golden over the canonical serialisation, which `13-audit-worm.md`'s fix order puts
 * before everything else in wave 8.
 *
 * WHY A BYTE GOLDEN AND NOT A ROUND-TRIP SPEC, which is the whole argument and is not this file's
 * invention. A refactor of the serialisation keeps every behavioural test green, because the writer
 * and the verifier change together and the new checksums are self-consistent: write a row, verify
 * it, intact. What breaks is every chain written BEFORE the refactor, and it breaks silently,
 * because a mismatch on an old row is indistinguishable from tampering, which is the one thing the
 * chain exists to report. A byte golden is the only spec that fails at the moment of the change
 * rather than months later in front of an auditor who cannot be told whether the row was altered or
 * the code was. `worm_ledger_chain.spec.ts` beside this file is the other half of the assertion:
 * reorder two fields and this file goes red while all eight of those tests stay green.
 *
 * THIS GOLDEN PINNED TODAY'S FORMAT, DEFECT INCLUDED, UNTIL WRM-08 LANDED, AND ONE OF THE TWO
 * DEFECTS IS GONE. The earlier version of this paragraph said WRM-08 "changes `seq` from a `number`
 * to a decimal string, adds a `format` id, adds WRM-10's `chain` as a ninth field and moves the field
 * list into `CANONICAL_WORM_FIELDS`. None of that has happened yet". All four have happened, in one
 * commit, so the format is born with the chain key rather than acquiring it, and the bytes below
 * moved at every record. The two records whose only purpose was to RECORD the `Number(seq)` collapse
 * now render differently from each other, which is the null arm of WRM-08's second mutant and is
 * asserted below rather than left to a reader of the fixture.
 *
 * ONE LOSSINESS IS STILL RECORDED RATHER THAN ASSERTED AS CORRECT. `new Date(occurredAt)
 * .toISOString()` truncates to milliseconds while `occurred_at` is `timestamptz`, which carries
 * microseconds, so the chain does not cover the sub-millisecond part of a row's own timestamp:
 * `occurred-at-micros` records that. It is not a chain break, because the write and the verify
 * truncate identically; it is a column whose content is partly outside the checksum, which is what
 * WRM-08's disposition map exists to make somebody declare, and `occurredAt`'s renderer in that map
 * is where the truncation is now written down.
 *
 * AND A THIRD THING THE COMPILER SAID WHILE THIS FILE WAS BEING WRITTEN, recorded because WRM-08's
 * disposition map is where it belongs. `canonicalWormFields` coalesces four of its eight fields,
 * `subjectHash ?? null`, `category ?? null`, `reason ?? null` and `metadata ?? {}`, and all four of
 * `WormLedgerRow`'s matching properties are REQUIRED: the first three are `string | null`, so their
 * coalescing is a no-op for every typed caller, and `metadata` is `Record<string, unknown>` with no
 * null in it at all, so `?? {}` defends against a value its own type forbids. The first draft of
 * `genesis-minimal` below omitted those four properties to exercise the defaults and `tsc` refused
 * it, TS2739, which is how this was found. The four branches are reachable only from a caller
 * `tsc` never saw, so they are a runtime posture for untyped hosts and not a default a declared row
 * can use. That is a small instance of the shape `01-diagnosis.md` names: a control written for a
 * state the type already excludes.
 *
 * REGENERATION IS A DELIBERATE ACT AND CANNOT PRODUCE A GREEN RUN. `WORM_CANONICAL_GOLDEN_REWRITE=1`
 * rewrites the fixture and then fails this test, so the new bytes arrive as a diff a reviewer reads
 * beside the change that moved them and never as a quiet pass. That is the posture
 * `check-api-report.mjs` and `take-census.mjs` already hold about their own writes, and the reason
 * it matters here is stated in WRM-08's own honesty bound: the day a fixture is generated is the
 * only day its contents are cheap to get wrong unnoticed.
 */

const FIXTURE = new URL('../../../fixtures/worm/canonical-golden.txt', import.meta.url)
const REWRITE = 'WORM_CANONICAL_GOLDEN_REWRITE'

interface GoldenRecord {
  /** Stable identifier, printed in the fixture and used by `prev` to link a record. */
  readonly label: string
  /** What this record is in the fixture to pin. A reviewer reads this beside the bytes. */
  readonly why: string
  readonly row: WormLedgerRow
  /**
   * The row's position in its chain, as exact decimal text.
   *
   * It was a `number` with a `seqText` beside it to show what `Number(seq)` had collapsed. There is
   * nothing left to show: the field IS the text the column holds, so the two records past 2^53 are
   * two values rather than one value printed two ways.
   */
  readonly seq: string
  /** The chain this record joins, which is the ninth canonical field. */
  readonly chain: WormChainKey
  /** The label whose checksum this record links to, or `null` for a genesis row. */
  readonly prev: string | null
}

/** The nine canonical fields of one record, which is what the canonicaliser is handed. */
const sourceOf = (record: GoldenRecord): CanonicalWormSource => ({
  ...record.row,
  seq: record.seq,
  chain: record.chain,
})

/** The chain every record but two joins, so a record's own line shows only what it varies. */
const TENANT_CHAIN: WormChainKey = { kind: 'tenant', tenantId: 'tenant-1' }

/** The base row every record overrides, so a record's own line shows only what it varies. */
function row(overrides: Partial<WormLedgerRow> = {}): WormLedgerRow {
  return {
    tenantId: 'tenant-1',
    action: 'audit:every-field',
    subjectHash: 'a'.repeat(64),
    category: 'marketing',
    reason: 'consent',
    metadata: {},
    occurredAt: '2026-07-04T10:00:00.000Z',
    ...overrides,
  }
}

const RECORDS: readonly GoldenRecord[] = [
  {
    label: 'genesis-minimal',
    why: 'the three declared nulls rendering as JSON null, an empty metadata rendering as the string "{}", and a genesis row whose prev-link is the empty string',
    row: {
      tenantId: 'tenant-1',
      action: 'audit:genesis',
      subjectHash: null,
      category: null,
      reason: null,
      metadata: {},
      occurredAt: '2026-07-04T10:00:00.000Z',
    },
    seq: '1',
    chain: TENANT_CHAIN,
    prev: null,
  },
  {
    label: 'every-field',
    why: 'the nine field positions with every optional field present, and the newline that separates the canonical string from the prev checksum',
    row: row(),
    seq: '2',
    chain: TENANT_CHAIN,
    prev: 'genesis-minimal',
  },
  {
    label: 'metadata-key-order',
    why: "`stableStringify`'s `Object.keys().sort()`, written here in reverse so the fixture shows the sorted output and not the authored order",
    row: row({ metadata: { zulu: 1, mike: 2, alpha: 3 } }),
    seq: '3',
    chain: TENANT_CHAIN,
    prev: 'every-field',
  },
  {
    label: 'metadata-nested',
    why: 'the recursion: a nested object, an array, a null, a boolean, a number, an empty object and an empty array',
    row: row({
      metadata: {
        nested: { b: 2, a: 1 },
        list: [3, 'two', null, true],
        nothing: null,
        emptyObject: {},
        emptyList: [],
      },
    }),
    seq: '4',
    chain: TENANT_CHAIN,
    prev: 'metadata-key-order',
  },
  {
    label: 'metadata-unicode-and-escapes',
    why: 'the sort is by UTF-16 code unit and not by locale, and `JSON.stringify` leaves non-ASCII unescaped while escaping a quote, a backslash and a newline',
    row: row({
      metadata: {
        Z: 'upper zed',
        a: 'lower a',
        z: 'lower zed',
        É: 'E acute',
        é: 'e acute',
        escaped: 'a "quote", a \\ backslash and a\nnewline',
      },
    }),
    seq: '5',
    chain: TENANT_CHAIN,
    prev: 'metadata-nested',
  },
  {
    label: 'occurred-at-micros',
    why: '`new Date(...).toISOString()` truncates to milliseconds, so the microseconds a `timestamptz` column carries are outside the checksum',
    row: row({ occurredAt: '2026-07-04T10:00:00.123456Z' }),
    seq: '6',
    chain: TENANT_CHAIN,
    prev: 'metadata-unicode-and-escapes',
  },
  {
    label: 'occurred-at-offset',
    why: 'an offset timestamp normalises to Z, so this record renders the same instant as `genesis-minimal` from different input text',
    row: row({ occurredAt: '2026-07-04T12:00:00.000+02:00' }),
    seq: '7',
    chain: TENANT_CHAIN,
    prev: 'occurred-at-micros',
  },
  {
    label: 'seq-past-2-53-high',
    why: 'the first half of the pair `Number(seq)` USED to collapse: a bigint position above `Number.MAX_SAFE_INTEGER`',
    row: row({ action: 'audit:big-seq' }),
    seq: '9007199254740993',
    chain: TENANT_CHAIN,
    prev: null,
  },
  {
    label: 'seq-past-2-53-low',
    why: "the second half: a DIFFERENT position, whose bytes were identical to the record above until WRM-08's string `seq` separated them",
    row: row({ action: 'audit:big-seq' }),
    seq: '9007199254740992',
    chain: TENANT_CHAIN,
    prev: null,
  },
  {
    label: 'platform-chain',
    why: "the ninth field's OTHER rendering, `platform`, which the ledger's own writer cannot produce because `worm_ledger` declares a NOT NULL tenant: this record is the only thing in the tree that pins it until WRM-03 chains the nullable-tenant table",
    row: row({ action: 'audit:platform-row' }),
    seq: '1',
    chain: { kind: 'platform' },
    prev: null,
  },
  {
    label: 'tenant-id-named-platform',
    why: "the prefix earning its keep: a tenant whose id is the literal text `platform` renders `tenant:platform`, which is not the platform chain's `platform`, so the two spaces cannot collide by naming a tenant",
    row: row({ tenantId: 'platform', action: 'audit:collision-attempt' }),
    seq: '1',
    chain: { kind: 'tenant', tenantId: 'platform' },
    prev: null,
  },
]

/**
 * Render the fixture. The header is part of the pinned bytes on purpose: a reviewer who changes what
 * the file says about itself is changing the specification, and the diff should say so.
 */
function render(): string {
  const checksums = new Map<string, string>()
  const lines: string[] = [
    '# The canonical serialisation of `canonicalWormFields`, pinned by bytes.',
    '#',
    '# Generated by tests/@guarantees/security/unit/worm_canonical_golden.spec.ts, which is also the',
    '# only judge of it. Do not edit this file by hand: set WORM_CANONICAL_GOLDEN_REWRITE=1 and run',
    '# the suite, which rewrites it and then FAILS, so the new bytes arrive as a reviewed diff.',
    '#',
    '# Every byte here is the specification, the header included. A record whose `canonical` line',
    '# moves is a serialisation change, and every chain written before it stops verifying.',
    '#',
    '# The `format` line is the id these bytes belong to. A serialisation change that is INTENDED is',
    '# a new format id with a second golden and the old canonicaliser retained, which is why the id',
    '# is printed per record rather than once at the top: a fixture that mixes formats is the state',
    '# this file has to be able to express before it is ever in it.',
    '',
  ]

  for (const record of RECORDS) {
    const prevChecksum = record.prev === null ? null : (checksums.get(record.prev) ?? null)
    if (record.prev !== null && prevChecksum === null) {
      throw new Error(
        `The golden record "${record.label}" links to "${record.prev}", which is not an earlier ` +
          `record. A record may only link backwards, because the chain it models is append-only.`
      )
    }
    const source = sourceOf(record)
    const canonical = canonicalWormFields(CURRENT_CANONICAL_FORMAT, source)
    const checksum = wormChecksum(CURRENT_CANONICAL_FORMAT, source, prevChecksum)
    checksums.set(record.label, checksum)

    lines.push(
      `[${record.label}]`,
      `why: ${record.why}`,
      `format: ${CURRENT_CANONICAL_FORMAT}`,
      `seq: ${record.seq}`,
      `chain: ${record.chain.kind === 'tenant' ? `tenant ${record.chain.tenantId}` : 'platform'}`,
      `prev: ${record.prev === null ? '(none)' : `${record.prev} = ${prevChecksum}`}`,
      `canonical: ${canonical}`,
      `checksum: ${checksum}`,
      ''
    )
  }

  return lines.join('\n')
}

/** The first byte at which two buffers differ, or -1 when they are equal. */
function firstDifference(a: Buffer, b: Buffer): number {
  const limit = Math.min(a.length, b.length)
  for (let i = 0; i < limit; i++) if (a[i] !== b[i]) return i
  return a.length === b.length ? -1 : limit
}

/** The 1-indexed line and the two differing texts at a byte offset, for a failure message. */
function lineAt(buffer: Buffer, offset: number): { line: number; text: string } {
  const head = buffer.subarray(0, offset).toString('utf8')
  const line = head.split('\n').length
  const text = buffer.toString('utf8').split('\n')[line - 1] ?? ''
  return { line, text }
}

test.group('WRM-08, the canonical serialisation is pinned by bytes', () => {
  test('the committed fixture is byte-equal to what this build renders', ({ assert }) => {
    const rendered = Buffer.from(render(), 'utf8')

    if (process.env[REWRITE]) {
      mkdirSync(dirname(fileURLToPath(FIXTURE)), { recursive: true })
      // `writeFileSync` with a Buffer performs no newline translation, which matters on Windows:
      // a golden written through a text-mode write would carry CRLF and the bytes a Linux runner
      // renders would never match it again.
      writeFileSync(FIXTURE, rendered)
      assert.fail(
        `${REWRITE} was set, so the golden was rewritten (${rendered.length} bytes) and this run ` +
          `is deliberately NOT a pass. Read the diff, commit it beside the change that moved the ` +
          `bytes, and run the suite again without the variable.`
      )
      return
    }

    let committed: Buffer
    try {
      committed = readFileSync(FIXTURE)
    } catch {
      assert.fail(
        `The golden fixture is missing at ${fileURLToPath(FIXTURE)}. It is generated by this spec ` +
          `with ${REWRITE}=1, and its absence is a finding rather than a reason to skip: a byte ` +
          `golden that is not there pins nothing.`
      )
      return
    }

    const offset = firstDifference(committed, rendered)
    if (offset !== -1) {
      const was = lineAt(committed, offset)
      const now = lineAt(rendered, offset)
      assert.fail(
        `The canonical serialisation changed. First difference at byte ${offset}, line ${was.line}.\n` +
          `  committed: ${was.text}\n` +
          `  rendered : ${now.text}\n` +
          `Every chain written before this change stops verifying, and a mismatch on an old row is ` +
          `indistinguishable from tampering. If the change is intended, WRM-08's deliverable is a ` +
          `new format id with a second golden and the old canonicaliser retained, not a rewritten ` +
          `fixture.`
      )
    }

    assert.equal(Buffer.compare(committed, rendered), 0)
  })

  test('the two records past 2^53 render DIFFERENT bytes, which is the lossiness WRM-08 removed', ({
    assert,
  }) => {
    const high = RECORDS.find((r) => r.label === 'seq-past-2-53-high')!
    const low = RECORDS.find((r) => r.label === 'seq-past-2-53-low')!

    // THIS TEST IS THE NULL ARM OF WRM-08's SECOND MUTANT AND IT USED TO ASSERT THE OPPOSITE. Until
    // the string `seq` landed it read "render identical bytes", because `Number(seq)` collapsed the
    // two positions onto one value: two different rows of one chain shared a canonical text and
    // therefore a checksum, so swapping them was invisible to `verify`. The mutant is rendering
    // `seq` through `Number` again, and what it reddens is the golden plus this test.
    assert.notEqual(high.seq, low.seq)
    assert.equal(BigInt(high.seq) - BigInt(low.seq), 1n)
    assert.equal(
      Number(high.seq),
      Number(low.seq),
      'and JavaScript still cannot tell them apart, which is why the field is text and not a number'
    )
    assert.notEqual(
      canonicalWormFields(CURRENT_CANONICAL_FORMAT, sourceOf(high)),
      canonicalWormFields(CURRENT_CANONICAL_FORMAT, sourceOf(low)),
      'two different chain positions must not canonicalise to the same bytes'
    )
    assert.notEqual(
      wormChecksum(CURRENT_CANONICAL_FORMAT, sourceOf(high), null),
      wormChecksum(CURRENT_CANONICAL_FORMAT, sourceOf(low), null),
      'nor to the same checksum'
    )
  })

  test('the ninth field pins both chain renderings, and a tenant cannot name its way into the platform chain', ({
    assert,
  }) => {
    // The ledger's writer cannot produce a platform row, because `worm_ledger` declares a NOT NULL
    // tenant, so `platform-chain` is the only thing in the tree that pins that arm of the renderer
    // until WRM-03 chains `tenant_audit_logs`. And `tenant-id-named-platform` is why the prefix
    // exists: without it a tenant whose id is the text `platform` would render into the platform
    // chain, which is a cross-chain collision reachable by naming a tenant.
    const platform = RECORDS.find((r) => r.label === 'platform-chain')!
    const named = RECORDS.find((r) => r.label === 'tenant-id-named-platform')!
    assert.notEqual(
      canonicalWormFields(CURRENT_CANONICAL_FORMAT, sourceOf(platform)),
      canonicalWormFields(CURRENT_CANONICAL_FORMAT, sourceOf(named))
    )
    assert.include(
      canonicalWormFields(CURRENT_CANONICAL_FORMAT, sourceOf(named)),
      'tenant:platform'
    )
  })

  test('every canonical field appears in the fixture, so no field is pinned by nothing', ({
    assert,
  }) => {
    // The weakness a golden has on its own: it pins the bytes of the rows it carries, and a field
    // every record leaves at its default is pinned at that default only. This holds the fixture
    // against `CANONICAL_WORM_FIELDS` in the direction the array cannot: a tenth field added to it
    // with no record varying it reddens here rather than silently riding along.
    for (const field of CANONICAL_WORM_FIELDS) {
      const values = new Set(
        RECORDS.map((r) => {
          const source = sourceOf(r) as Record<string, unknown>
          return JSON.stringify(source[field])
        })
      )
      assert.isAbove(
        values.size,
        1,
        `no golden record varies "${field}", so its position in the canonical text is pinned at one value and a renderer that ignored it would keep this fixture byte-equal`
      )
    }
  })

  test('a record may only link backwards, so the fixture models an append-only chain', ({
    assert,
  }) => {
    const seen = new Set<string>()
    for (const record of RECORDS) {
      if (record.prev !== null) {
        assert.isTrue(
          seen.has(record.prev),
          `"${record.label}" links to "${record.prev}", which is not an earlier record`
        )
      }
      assert.isFalse(seen.has(record.label), `duplicate golden record label "${record.label}"`)
      seen.add(record.label)
    }
  })
})
