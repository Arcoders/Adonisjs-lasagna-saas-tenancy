import { test } from '@japa/runner'
import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname } from 'node:path'
import AuditChainWriter, { AUDIT_CHAIN_COLUMNS } from '../../../../src/audit/audit_chain_writer.js'
import {
  AUDIT_CHAIN_FIELDS,
  AUDIT_CHECKSUM_DISPOSITION,
  canonicalAuditChainFields,
  canonicalAuditChainSourceFromDb,
  type AuditChainEntry,
  type AuditChainRow,
} from '../../../../src/audit/audit_chain_canonical.js'
import { CURRENT_CANONICAL_FORMAT, chainLink } from '../../../../src/audit/worm_canonical.js'
import {
  WormLedgerScopeError,
  WormLedgerUnscopedError,
  WormLedgerWriteError,
} from '../../../../src/audit/chain_errors.js'
import { renderChainKey, type WormChainKey } from '../../../../src/audit/worm_chain_key.js'
import {
  AUDIT_CHAINS_FUNCTION_NAME,
  AUDIT_TAIL_FUNCTION_NAME,
  AUDIT_APPEND_FUNCTION_NAME,
} from '../../../../src/audit/unpublished/audit_append.js'
import type { WormDb, WormQueryClient } from '../../../../src/audit/worm_ledger_writer.js'
import {
  dropAuditChainInstall,
  renderAuditChainInstall,
} from '../../../../src/audit/audit_chain_install.js'
import {
  AUDIT_APPEND_LEGACY_SIGNATURE,
  AUDIT_APPEND_SIGNATURE,
  AUDIT_CHAINS_SIGNATURE,
  AUDIT_TAIL_SIGNATURE,
} from '../../../../src/audit/unpublished/audit_append.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import { ADVISORY_CLASSES } from '../../../../src/sdk/advisory_lock_key.js'

/**
 * WRM-03's chain, as the behaviour of the second subject over the one implementation.
 *
 * WHAT THIS FILE IS FOR AND WHAT IT DELIBERATELY DOES NOT RE-TEST. The lock, the tail read, the
 * sequence arithmetic, the link, the bounded retry, the roster reconciliation and the verification
 * walk are `unpublished/chain_core.ts`, once, and `worm_ledger_chain.spec.ts` is nine hundred lines
 * of claims about them. Repeating those here would be a second suite over one implementation, which
 * is the shape this bundle punishes one level up. What is THIS relation's and is therefore here: its
 * canonical text, its nullable tenant, its column order, its three definer function names, and the
 * two postures the service's caller can tell apart.
 *
 * THE FAKE MODELS THE THREE DEFINER FUNCTIONS AND NOT A TABLE, which is the ledger's own arrangement
 * and is here for the same reason: the runtime role holds `SELECT` on the relation and nothing else,
 * so a fake that answered a direct `INSERT` would model a privilege the production path deliberately
 * does not have.
 */

const SCHEMA = 'shared_renamed'
const CONNECTION = 'shared_conn'
const TENANT_1 = 'tenant-1'
const TENANT_2 = 'tenant-2'

/** The configuration the install renders against, deliberately NOT the production defaults. */
const CONFIG = {
  centralConnectionName: 'central_conn',
  centralSchemaName: 'central_renamed',
  backofficeConnectionName: CONNECTION,
  backofficeSchemaName: SCHEMA,
  isolation: { driver: 'schema-pg' },
} as unknown as MultitenancyConfig

/** A row as a caller writes it, with one knob per claim. */
function row(overrides: Partial<AuditChainRow> = {}): AuditChainRow {
  return {
    tenantId: TENANT_1,
    actorType: 'admin',
    actorId: 'operator-7',
    action: 'tenant:suspend',
    metadata: { reason: 'arrears' },
    ipAddress: '203.0.113.7',
    createdAt: '2026-07-04T10:00:00.000Z',
    ...overrides,
  }
}

const bySeqDesc = (a: Record<string, unknown>, b: Record<string, unknown>): number => {
  const left = BigInt(String(a.seq))
  const right = BigInt(String(b.seq))
  return left === right ? 0 : left < right ? 1 : -1
}

class FakeAuditChain {
  rows: Array<Record<string, unknown>> = []
  statements: string[] = []
  /**
   * The advisory lock KEYS, which the statements cannot carry.
   *
   * A mutant pointing this chain's lock at the ledger's prefix left the suite at its floor, because
   * the case asserting the prefix read the SQL text and the key is a `?` BINDING: the statement is
   * `SELECT pg_advisory_xact_lock(hashtext(?))` whatever the prefix is, so the assertion could not
   * fail. Recording the bindings is what makes that case a witness.
   */
  lockKeys: string[] = []
  /**
   * Every advisory lock the append took, as the statement and its bindings.
   *
   * `lockKeys` above records `bindings[0]`, which was the key text while the chain took ONE
   * single-key lock. EGR-07's allocator makes that two for one release, the retiring single-key
   * spelling and the allocated two-key one, and their first bindings are different kinds of thing:
   * the old one's is the key text and the new one's is the 32-bit class. A recorder that kept
   * reading `bindings[0]` would compare a number against a prefix, so the whole call is recorded
   * and the case below reads the part it is about.
   */
  lockCalls: Array<{ sql: string; bindings: readonly unknown[] }> = []
  /** Chains the DIRECT read hides while the roster still names them: the row policy, modelled. */
  hidden = new Set<string>()

  db(): WormDb {
    return { connection: () => this.#client() }
  }

  #client(): WormQueryClient {
    const self = this
    const client: WormQueryClient = {
      async rawQuery(sql: string, bindings: readonly unknown[] = []) {
        self.statements.push(sql)
        if (sql.includes('pg_advisory_xact_lock')) {
          self.lockKeys.push(String(bindings[0]))
          self.lockCalls.push({ sql, bindings })
          // `AS ok` is the allocated form's column and the writer reads it on a `try`; this chain
          // takes the `wait` form, which answers nothing, so an empty row set is what both get.
          return { rows: [] }
        }
        if (sql.includes(AUDIT_CHAINS_FUNCTION_NAME)) {
          const tails = new Map<string, Record<string, unknown>>()
          for (const r of [...self.rows].sort(bySeqDesc)) {
            if (!tails.has(String(r.chain_key))) tails.set(String(r.chain_key), r)
          }
          return {
            rows: [...tails].map(([chain, r]) => ({
              chain,
              tail_seq: r.seq,
              tail_checksum: r.checksum,
            })),
          }
        }
        if (sql.includes(AUDIT_TAIL_FUNCTION_NAME)) {
          const tail = self.rows.filter((r) => r.chain_key === bindings[0]).sort(bySeqDesc)[0]
          return { rows: tail ? [{ seq: tail.seq, checksum: tail.checksum }] : [] }
        }
        if (sql.includes(AUDIT_APPEND_FUNCTION_NAME)) {
          const [id, tenantId, chainKey, seq, format, checksum, prevChecksum] = bindings
          const [, , , , , , , actorType, actorId, action, metadata, ipAddress, createdAt] =
            bindings
          const inserted: Record<string, unknown> = {
            id,
            tenant_id: tenantId,
            chain_key: chainKey,
            seq,
            format,
            checksum,
            prev_checksum: prevChecksum,
            actor_type: actorType,
            actor_id: actorId,
            action,
            metadata: typeof metadata === 'string' ? JSON.parse(metadata) : metadata,
            ip_address: ipAddress,
            created_at: createdAt,
          }
          self.rows.push(inserted)
          return { rows: [inserted] }
        }
        if (sql.includes('ORDER BY chain_key')) {
          let rows = self.rows.filter((r) => !self.hidden.has(String(r.chain_key)))
          if (sql.includes('WHERE chain_key')) {
            rows = rows.filter((r) => r.chain_key === bindings[0])
          }
          rows = [...rows].sort(
            (a, b) => String(a.chain_key).localeCompare(String(b.chain_key)) || -bySeqDesc(a, b)
          )
          return { rows }
        }
        return { rows: [] }
      },
      async transaction(cb) {
        return cb(client)
      },
    }
    return client
  }
}

function writer(fake: FakeAuditChain, overrides: Partial<Parameters<typeof build>[1]> = {}) {
  return build(fake, overrides)
}

function build(
  fake: FakeAuditChain,
  overrides: {
    activeScope?: () =>
      | { kind: 'scoped'; tenantId: string }
      | { kind: 'unscoped' }
      | { kind: 'bypass'; released: string }
    acknowledgeUnscopedAuditAppends?: boolean
  } = {}
): AuditChainWriter {
  return new AuditChainWriter({
    getDb: async () => fake.db(),
    connectionName: CONNECTION,
    schemaName: SCHEMA,
    activeScope: overrides.activeScope ?? (() => ({ kind: 'unscoped' as const })),
    acknowledgeUnscopedAuditAppends: overrides.acknowledgeUnscopedAuditAppends ?? true,
  })
}

test.group('WRM-03, sol own audit rows are chained', () => {
  test('a row names its chain from its tenant and from nothing else', async ({ assert }) => {
    const fake = new FakeAuditChain()
    const w = writer(fake)
    const first = await w.append(row())
    const platform = await w.append(row({ tenantId: null }))
    const other = await w.append(row({ tenantId: TENANT_2 }))

    assert.deepEqual(first.chain, { kind: 'tenant', tenantId: TENANT_1 })
    // THE NULL IS WHY THIS TABLE COULD NOT BE CHAINED BEFORE WRM-10. A row with no tenant is exactly
    // the row this relation exists for, and under `UNIQUE (tenant_id, seq)` two of them both took
    // seq 1 and the engine admitted both: the null leaves the key and becomes a declared value.
    assert.deepEqual(platform.chain, { kind: 'platform' })
    assert.deepEqual(other.chain, { kind: 'tenant', tenantId: TENANT_2 })
  })

  test('each chain numbers from 1 and the second row links to the first', async ({ assert }) => {
    const fake = new FakeAuditChain()
    const w = writer(fake)
    const a1 = await w.append(row())
    const a2 = await w.append(row({ action: 'tenant:resume' }))
    const p1 = await w.append(row({ tenantId: null }))

    assert.deepEqual([a1.seq, a2.seq, p1.seq], ['1', '2', '1'])
    assert.equal(a1.prevChecksum, null)
    assert.equal(a2.prevChecksum, a1.checksum)
    assert.equal(p1.prevChecksum, null, 'the platform chain has its own genesis')
  })

  test('the checksum is this relation canonical text linked to the previous one', async ({
    assert,
  }) => {
    // NOT A RE-IMPLEMENTATION OF THE LINK, which would be a spec that agrees with the writer about
    // whatever they agree on: the expectation is computed through the same two published functions
    // the writer uses, so what this asserts is that the writer USES them, over the fields this
    // relation declares. The byte golden below is what pins what those fields are.
    const fake = new FakeAuditChain()
    const w = writer(fake)
    const entry = await w.append(row())
    const expected = chainLink(
      canonicalAuditChainFields(CURRENT_CANONICAL_FORMAT, {
        ...row(),
        chain: { kind: 'tenant', tenantId: TENANT_1 },
        seq: '1',
      }),
      null
    )
    assert.equal(entry.checksum, expected)
    assert.equal(entry.format, CURRENT_CANONICAL_FORMAT)
  })

  test('it writes through the three definer functions and never a direct statement', async ({
    assert,
  }) => {
    const fake = new FakeAuditChain()
    await writer(fake).append(row())
    const text = fake.statements.join('\n')
    assert.include(text, AUDIT_TAIL_FUNCTION_NAME)
    assert.include(text, AUDIT_APPEND_FUNCTION_NAME)
    assert.include(text, 'pg_advisory_xact_lock')
    // The privilege shape is the whole of WRM-11 and a direct write would make it decoration.
    assert.notInclude(text, 'INSERT INTO')
    // And the schema is the CONFIGURED one, which is ISO-10: a renamed shared schema is honoured.
    assert.include(text, `"${SCHEMA}"`)
  })

  test('the advisory lock is keyed on THIS chain and not on the ledger', async ({ assert }) => {
    // Two chained relations on one deployment must not serialise against each other: a shared
    // prefix would make every audit append wait on every ledger append to the same tenant.
    const fake = new FakeAuditChain()
    await writer(fake).append(row())
    // THE KEY AND NOT THE STATEMENT, which is this case's own repair: the first version read the
    // SQL, the key is a `?` binding, and the text is identical whatever the prefix is. A mutant
    // pointing this chain at `worm_ledger:` left it green.
    //
    // TWO LOCKS PER APPEND FOR ONE RELEASE, which is EGR-07's transition and the reason this case
    // is written against each lock's own binding rather than against a count. The allocated key
    // carries the class and the chain key; the retiring single-key spelling carries the prefixed
    // text. When the `legacy` carrier is deleted in the release after, the second assertion below
    // goes with it and the first one does not move, which is why they are separate.
    const allocated = fake.lockCalls.filter((c) => c.sql.includes('?, hashtext(?)'))
    const retiring = fake.lockCalls.filter((c) => !c.sql.includes('?, hashtext(?)'))
    assert.lengthOf(allocated, 1)
    assert.equal(allocated[0]?.bindings[0], ADVISORY_CLASSES.audit_chain)
    assert.isTrue(
      String(allocated[0]?.bindings[1]).length > 0,
      'the allocated lock carries the chain key as its scope'
    )
    assert.notInclude(String(allocated[0]?.bindings[1]), 'worm_ledger')

    assert.lengthOf(retiring, 1)
    assert.isTrue(
      String(retiring[0]?.bindings[0]).startsWith('tenant_audit_logs:'),
      `the retiring lock key was ${String(retiring[0]?.bindings[0])}`
    )
    assert.notInclude(String(retiring[0]?.bindings[0]), 'worm_ledger')

    // THE ORDER IS THE TRANSITION'S WHOLE VALUE: the old key is taken FIRST, so a node that has not
    // been restarted still blocks and is still blocked. Taken in the other order, a new node holds
    // the new key, waits on the old one, and an old node holding the old key waits on nothing: both
    // believe they hold the section.
    assert.isBelow(
      fake.lockCalls.findIndex((c) => !c.sql.includes('?, hashtext(?)')),
      fake.lockCalls.findIndex((c) => c.sql.includes('?, hashtext(?)')),
      'the retiring key must be taken before the allocated one'
    )
  })
})

test.group('WRM-03, the two refusals a caller can tell apart', () => {
  test('a row about another tenant written inside one tenant scope is refused', async ({
    assert,
  }) => {
    const fake = new FakeAuditChain()
    const w = writer(fake, { activeScope: () => ({ kind: 'scoped', tenantId: TENANT_2 }) })
    await assert.rejects(() => w.append(row({ tenantId: TENANT_1 })), /caller bug/)
    try {
      await w.append(row({ tenantId: TENANT_1 }))
      assert.fail('expected a refusal')
    } catch (error) {
      assert.instanceOf(error, WormLedgerScopeError)
    }
    assert.lengthOf(fake.rows, 0)
  })

  test('and no scope at all on a host that has not acknowledged it is a DIFFERENT refusal', async ({
    assert,
  }) => {
    // The two classes are what `chain_errors.ts` records being split for: a mismatch is a bug in the
    // caller and this is a POSTURE, which is why only one of them consults a flag. `AuditLogService`
    // is the caller that needed to tell them apart, and it cannot from one `code`.
    const fake = new FakeAuditChain()
    const w = writer(fake, { acknowledgeUnscopedAuditAppends: false })
    try {
      await w.append(row())
      assert.fail('expected a refusal')
    } catch (error) {
      assert.instanceOf(error, WormLedgerUnscopedError)
      assert.notInstanceOf(error, WormLedgerScopeError)
    }
    assert.lengthOf(fake.rows, 0)
  })

  test('a bypass is admitted with NO comparison, which is WRM-10 own acceptance', async ({
    assert,
  }) => {
    // The row IS the record of the scope having been dropped, so a comparison would refuse the one
    // row `02-boundary.md` promises is never invisible. A bypass about tenant B released from
    // tenant A joins B's chain, because the chain is about whose evidence it is.
    const fake = new FakeAuditChain()
    const w = writer(fake, {
      activeScope: () => ({ kind: 'bypass', released: TENANT_1 }),
      acknowledgeUnscopedAuditAppends: false,
    })
    const entry = await w.append(row({ tenantId: TENANT_2 }))
    assert.deepEqual(entry.chain, { kind: 'tenant', tenantId: TENANT_2 })
  })

  test('a database failure is fail-closed and names this relation', async ({ assert }) => {
    const w = new AuditChainWriter({
      getDb: async () => {
        throw new Error('db down')
      },
      connectionName: CONNECTION,
      schemaName: SCHEMA,
      activeScope: () => ({ kind: 'unscoped' }),
      acknowledgeUnscopedAuditAppends: true,
    })
    try {
      await w.append(row())
      assert.fail('expected a throw')
    } catch (error) {
      assert.instanceOf(error, WormLedgerWriteError)
      assert.include(String((error as Error).message), 'tenant_audit_logs')
    }
  })
})

test.group('WRM-03, verification over this relation', () => {
  test('the chain it wrote verifies intact and the walk reports what it checked', async ({
    assert,
  }) => {
    const fake = new FakeAuditChain()
    const w = writer(fake)
    await w.append(row())
    await w.append(row({ action: 'tenant:resume' }))
    const verdict = await w.verify({ budget: { rows: 100, ms: 10_000 } })
    assert.equal(verdict.kind, 'intact')
    assert.equal(verdict.kind === 'intact' ? verdict.checked : -1, 2)
  })

  test('a rewritten row is broken at its own position', async ({ assert }) => {
    const fake = new FakeAuditChain()
    const w = writer(fake)
    await w.append(row())
    await w.append(row({ action: 'tenant:resume' }))
    // The tamper a superuser past the triggers makes, modelled: the stored action no longer
    // canonicalises to the bytes the checksum covers.
    const second = fake.rows[1] as Record<string, unknown>
    second.action = 'tenant:nothing'
    const verdict = await w.verify({ budget: { rows: 100, ms: 10_000 } })
    assert.equal(verdict.kind, 'broken')
    assert.deepEqual(
      verdict.kind === 'broken' ? { seq: verdict.at.seq, reason: verdict.at.reason } : {},
      { seq: '2', reason: 'checksum' }
    )
  })

  test('and a chain the session cannot SEE is unreadable rather than empty', async ({ assert }) => {
    // WRM-02's sixth verdict over this relation, which needs it more than the ledger does: this
    // tenant column is nullable, so a session carrying one tenant's claim sees neither the platform
    // chain nor any other tenant's.
    const fake = new FakeAuditChain()
    const w = writer(fake)
    await w.append(row())
    fake.hidden.add(renderChainKey({ kind: 'tenant', tenantId: TENANT_1 }))
    const verdict = await w.verify({ budget: { rows: 100, ms: 10_000 } })
    assert.equal(verdict.kind, 'unreadable')
    assert.deepEqual(verdict.kind === 'unreadable' ? verdict.chains : [], [`tenant:${TENANT_1}`])
  })
})

test.group('WRM-03, the install replaces wave 4 append rather than shadowing it', () => {
  test('the unchained six-argument function is DROPPED before the chained one is created', ({
    assert,
  }) => {
    // THE MOST DANGEROUS THING IN THIS CHANGE AND IT HAD NO WITNESS UNTIL A PLANT ASKED FOR ONE.
    // `CREATE OR REPLACE FUNCTION` with a DIFFERENT argument list does not replace anything:
    // PostgreSQL overloads on the argument types. A host that took wave 4's migration and then this
    // one would hold TWO functions of this name, and a six-argument call would resolve to the one
    // that writes a row with no chain columns at all, which is an unchained row in a chained table
    // written by the published service with every gate green. So the ORDER is the assertion.
    setConfig(CONFIG)
    try {
      const statements = [...renderAuditChainInstall(['app_role'])]
      const legacy = statements.findIndex(
        (s) => s.includes('DROP FUNCTION') && s.includes(AUDIT_APPEND_LEGACY_SIGNATURE)
      )
      const created = statements.findIndex(
        (s) => s.includes('CREATE OR REPLACE FUNCTION') && s.includes(AUDIT_APPEND_FUNCTION_NAME)
      )
      assert.isAbove(legacy, -1, 'the legacy signature is dropped at all')
      assert.isAbove(created, -1, 'and the chained one is created')
      assert.isBelow(legacy, created, 'and the drop comes FIRST, or the host ends with both')
    } finally {
      __resetConfigForTests()
    }
  })

  test('and the down statements drop BOTH signatures, not only the current one', ({ assert }) => {
    // A host that rolled this back after taking both would otherwise be left with the unchained
    // function ALONE, which is the one state worse than having neither: the service's call would
    // resolve to it and write unchained rows into a chained table.
    setConfig(CONFIG)
    try {
      const text = [...dropAuditChainInstall()].join(' ')
      assert.include(text, AUDIT_APPEND_SIGNATURE)
      assert.include(text, AUDIT_APPEND_LEGACY_SIGNATURE)
      assert.include(text, AUDIT_TAIL_FUNCTION_NAME)
      assert.include(text, AUDIT_CHAINS_FUNCTION_NAME)
    } finally {
      __resetConfigForTests()
    }
  })

  test('the runtime role gets EXECUTE on all three of this chain functions', ({ assert }) => {
    setConfig(CONFIG)
    try {
      const text = [...renderAuditChainInstall(['app_role'])].join(' ')
      // THE STATEMENTS ARE BUILT FROM THE SAME CONSTANTS AND COMPARED WHOLE, which is a correction of
      // this case's first version rather than a style: it matched with a `RegExp` built from a
      // template literal, where `\(` is just `(` and therefore a GROUP, so the pattern expected no
      // parentheses at all and failed on a function whose argument list is empty. An exact string is
      // not escapable-wrong, and the signature is the one the GRANT has to spell anyway.
      const route: ReadonlyArray<readonly [string, string]> = [
        [AUDIT_APPEND_FUNCTION_NAME, AUDIT_APPEND_SIGNATURE],
        [AUDIT_TAIL_FUNCTION_NAME, AUDIT_TAIL_SIGNATURE],
        [AUDIT_CHAINS_FUNCTION_NAME, AUDIT_CHAINS_SIGNATURE],
      ]
      for (const [name, signature] of route) {
        const fn = `"${SCHEMA}"."${name}"(${signature})`
        // The REVOKE from PUBLIC is not decoration: PostgreSQL grants `EXECUTE` on a new function to
        // PUBLIC with no GRANT anybody wrote, which the hardening of 2026-09-17 measured as a live
        // bypass in its own right.
        assert.include(text, `REVOKE ALL ON FUNCTION ${fn} FROM PUBLIC`)
        assert.include(text, `GRANT EXECUTE ON FUNCTION ${fn} TO "app_role"`)
      }
      assert.include(text, 'REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON')
    } finally {
      __resetConfigForTests()
    }
  })
})

test.group('WRM-03, the canonical declaration', () => {
  test('every key of the entry is dispositioned and the array is the canonical set', ({
    assert,
  }) => {
    // The compile-time halves are two assertions in the module itself; this is the runtime reading
    // of the same pair, which is what catches a map edited with the assertions removed.
    const canonical = Object.entries(AUDIT_CHECKSUM_DISPOSITION)
      .filter(([, d]) => d.kind === 'canonical')
      .map(([k]) => k)
      .sort()
    assert.deepEqual([...AUDIT_CHAIN_FIELDS].sort(), canonical)
    assert.lengthOf(
      Object.values(AUDIT_CHECKSUM_DISPOSITION).filter((d) => d.kind === 'excluded'),
      4,
      'id, checksum, prevChecksum and format, each with its reason'
    )
  })

  test('every nullable field renders so that null, the empty string and the TEXT null all differ', ({
    assert,
  }) => {
    // PER FIELD AND THROUGH ITS OWN RENDERER, which is this case's second repair and the reason it
    // is worth reading. The first version compared two whole canonical TEXTS, and a mutant changing
    // ONE field's render from `JSON.stringify` to `String` left it green: the other fields still
    // differed, so the overall texts still differed and the fold was masked. A whole-text comparison
    // cannot attribute a fold to a field, which is "a counter is not a locator" in another costume.
    //
    // THE THREE VALUES ARE THE THREE THAT MUST NOT MEET. `String(null)` is `'null'` and `String('')`
    // is `''`, so null against empty separates under BOTH renderers and proves nothing; what
    // `JSON.stringify` separates and `String` folds is a null against an actor id, an address or a
    // tenant whose value is the four characters `null`, which a host's `resolveAdminActor` can
    // return and which `01-diagnosis.md` calls condition two inside a serialisation.
    const nullable = ['tenantId', 'actorId', 'ipAddress'] as const
    for (const field of nullable) {
      const disposition = AUDIT_CHECKSUM_DISPOSITION[field]
      assert.equal(disposition.kind, 'canonical', `${field} must be inside the checksum`)
      if (disposition.kind !== 'canonical') continue
      const renderField = (value: string | null) =>
        disposition.render({ ...row(), [field]: value } as unknown as AuditChainEntry)
      const asNull = renderField(null)
      const asEmpty = renderField('')
      const asText = renderField('null')
      assert.notEqual(asNull, asEmpty, `${field}: null and the empty string fold into one`)
      assert.notEqual(asNull, asText, `${field}: null and the TEXT "null" fold into one`)
      assert.notEqual(asEmpty, asText, `${field}: the empty string and the TEXT "null" fold`)
    }
  })

  test('and metadata renders an absent object apart from an empty one', ({ assert }) => {
    // The fourth nullable field, whose two confusable values are `null` and `{}` rather than a text.
    const disposition = AUDIT_CHECKSUM_DISPOSITION.metadata
    assert.equal(disposition.kind, 'canonical')
    if (disposition.kind !== 'canonical') return
    const renderMetadata = (metadata: Record<string, unknown> | null) =>
      disposition.render({ ...row(), metadata } as unknown as AuditChainEntry)
    assert.notEqual(renderMetadata(null), renderMetadata({}))
  })

  test('a stored row read back canonicalises to the same bytes it was written with', ({
    assert,
  }) => {
    const chain: WormChainKey = { kind: 'tenant', tenantId: TENANT_1 }
    const source = { ...row(), chain, seq: '7' }
    const written = canonicalAuditChainFields(CURRENT_CANONICAL_FORMAT, source)
    // The driver's shapes: a `Date` for the timestamp, a string for the bigint, an object for jsonb.
    const readBack = canonicalAuditChainSourceFromDb(
      {
        tenant_id: TENANT_1,
        seq: '7',
        actor_type: 'admin',
        actor_id: 'operator-7',
        action: 'tenant:suspend',
        metadata: { reason: 'arrears' },
        ip_address: '203.0.113.7',
        created_at: new Date('2026-07-04T10:00:00.000Z'),
      },
      chain
    )
    assert.equal(canonicalAuditChainFields(CURRENT_CANONICAL_FORMAT, readBack), written)
  })

  test('the chain is taken from the stored key and never re-derived from the tenant', ({
    assert,
  }) => {
    // What makes verification mean anything: re-deriving the key would recompute the one the writer
    // SHOULD have written, so a row whose stored `chain_key` says `platform` while its `tenant_id`
    // names a tenant would verify clean, which is the one disagreement the column exists to show.
    const asStored = canonicalAuditChainSourceFromDb(
      { tenant_id: TENANT_1, seq: '1', actor_type: 'admin', action: 'x', created_at: 'now' },
      { kind: 'platform' }
    )
    assert.deepEqual(asStored.chain, { kind: 'platform' })
    assert.equal(asStored.tenantId, TENANT_1)
  })

  test('the column list is the table order and carries created_at, unlike the ledger', ({
    assert,
  }) => {
    assert.deepEqual([...AUDIT_CHAIN_COLUMNS].slice(0, 7), [
      'id',
      'tenant_id',
      'chain_key',
      'seq',
      'format',
      'checksum',
      'prev_checksum',
    ])
    assert.include([...AUDIT_CHAIN_COLUMNS], 'created_at')
  })
})

/**
 * The byte golden for THIS relation's canonicaliser.
 *
 * IT IS A SECOND GOLDEN AND NOT A SECOND SECTION OF THE LEDGER'S, because the `format` id is scoped
 * to its relation: `'1'` names the ledger's serialisation on `worm_ledger` and this one on
 * `tenant_audit_logs`, over different columns. One fixture holding both would read as one format
 * with two meanings, which is the confusion `audit_chain_canonical.ts`'s header exists to prevent.
 *
 * Everything else is `worm_canonical_golden.spec.ts`'s arrangement, deliberately: the header is part
 * of the pinned bytes, regeneration is `AUDIT_CHAIN_GOLDEN_REWRITE=1` and then a deliberate FAILURE
 * so the new bytes arrive as a reviewed diff, and the fixture is written as a Buffer so no newline
 * translation can make a Windows golden unmatchable on a Linux runner.
 */
const FIXTURE = new URL('../../../fixtures/audit/chain-golden.txt', import.meta.url)
const REWRITE = 'AUDIT_CHAIN_GOLDEN_REWRITE'

interface GoldenRecord {
  readonly label: string
  readonly why: string
  readonly seq: string
  readonly chain: WormChainKey
  readonly prev: string | null
  readonly row: AuditChainRow
}

const RECORDS: readonly GoldenRecord[] = [
  {
    label: 'genesis',
    why: 'the first row of a tenant chain, with every nullable field populated',
    seq: '1',
    chain: { kind: 'tenant', tenantId: TENANT_1 },
    prev: null,
    row: row(),
  },
  {
    label: 'linked',
    why: 'the second row of the same chain, so the link is part of the pinned bytes',
    seq: '2',
    chain: { kind: 'tenant', tenantId: TENANT_1 },
    prev: 'genesis',
    // ITS TIME DIFFERS FROM THE GENESIS RECORD'S, which the variance test below demanded: every
    // record carried `row()`'s one timestamp, so `createdAt` was pinned at a single value and a
    // renderer that ignored it would have kept the fixture byte-equal. That is the limit WRM-08's
    // own bullet records about a golden, caught here by the test written for it rather than later.
    row: row({
      action: 'tenant:resume',
      metadata: { reason: 'paid' },
      createdAt: '2026-07-04T11:30:45.250Z',
    }),
  },
  {
    label: 'platform-nulls',
    why: 'a row with NO tenant, no actor id, no address and no metadata, which is the row this relation exists for',
    seq: '1',
    chain: { kind: 'platform' },
    prev: null,
    row: row({
      tenantId: null,
      actorType: 'system',
      actorId: null,
      ipAddress: null,
      metadata: null,
    }),
  },
  {
    label: 'empty-strings',
    why: 'the same shape with EMPTY STRINGS instead of nulls, which must not render identically: the pair is the R6 this serialisation refuses',
    seq: '2',
    chain: { kind: 'platform' },
    prev: 'platform-nulls',
    row: row({ tenantId: '', actorType: 'system', actorId: '', ipAddress: '', metadata: {} }),
  },
  {
    label: 'past-2-53',
    why: 'a seq above Number.MAX_SAFE_INTEGER, which requires the decimal string WRM-08 moved to',
    seq: '9007199254740993',
    chain: { kind: 'tenant', tenantId: TENANT_2 },
    prev: null,
    row: row({ tenantId: TENANT_2 }),
  },
  {
    label: 'past-2-53-neighbour',
    why: 'its neighbour, differing only past 2^53: these two records must NOT render the same bytes',
    seq: '9007199254740994',
    chain: { kind: 'tenant', tenantId: TENANT_2 },
    prev: 'past-2-53',
    row: row({ tenantId: TENANT_2 }),
  },
]

function render(): string {
  const checksums = new Map<string, string>()
  const lines: string[] = [
    '# The canonical serialisation of `canonicalAuditChainFields`, pinned by bytes.',
    '#',
    '# Generated by tests/@guarantees/security/unit/audit_chain.spec.ts, which is also the only',
    '# judge of it. Do not edit this file by hand: set AUDIT_CHAIN_GOLDEN_REWRITE=1 and run the',
    '# suite, which rewrites it and then FAILS, so the new bytes arrive as a reviewed diff.',
    '#',
    '# Every byte here is the specification, the header included. A record whose `canonical` line',
    '# moves is a serialisation change, and every audit chain written before it stops verifying.',
    '#',
    '# THIS IS `tenant_audit_logs` AND NOT `worm_ledger`. The `format` id is scoped to its relation,',
    '# so `1` here names a different text from `1` in tests/fixtures/worm/canonical-golden.txt: the',
    '# columns are different and a row is only ever recomputed by the relation it is in.',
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
    const source = { ...record.row, chain: record.chain, seq: record.seq }
    const canonical = canonicalAuditChainFields(CURRENT_CANONICAL_FORMAT, source)
    const checksum = chainLink(canonical, prevChecksum)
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

test.group('WRM-03, the canonical serialisation is pinned by bytes', () => {
  test('the committed fixture is byte-equal to what this build renders', ({ assert }) => {
    const rendered = Buffer.from(render(), 'utf8')
    if (process.env[REWRITE]) {
      mkdirSync(dirname(fileURLToPath(FIXTURE)), { recursive: true })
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
          `with ${REWRITE}=1, and its absence is a finding rather than a reason to skip.`
      )
      return
    }
    assert.equal(
      committed.toString('utf8'),
      rendered.toString('utf8'),
      'the canonical serialisation moved; read the diff before regenerating the golden'
    )
  })

  test('the two records past 2^53 do NOT render the same bytes', ({ assert }) => {
    // The null arm of WRM-08's second half, applied to this relation: a `seq` rendered through
    // `Number` would collapse these two onto one value and therefore onto one checksum.
    const a = RECORDS.find((r) => r.label === 'past-2-53')
    const b = RECORDS.find((r) => r.label === 'past-2-53-neighbour')
    assert.isDefined(a)
    assert.isDefined(b)
    const textOf = (r: GoldenRecord) =>
      canonicalAuditChainFields(CURRENT_CANONICAL_FORMAT, { ...r.row, chain: r.chain, seq: r.seq })
    assert.notEqual(textOf(a as GoldenRecord), textOf(b as GoldenRecord))
  })

  test('and the nulls and the empty strings do not either', ({ assert }) => {
    const a = RECORDS.find((r) => r.label === 'platform-nulls') as GoldenRecord
    const b = RECORDS.find((r) => r.label === 'empty-strings') as GoldenRecord
    const textOf = (r: GoldenRecord) =>
      canonicalAuditChainFields(CURRENT_CANONICAL_FORMAT, { ...r.row, chain: r.chain, seq: r.seq })
    assert.notEqual(textOf(a), textOf(b))
  })

  test('every member of the field array appears in a record that varies it', ({ assert }) => {
    // The limit a golden cannot close on its own, which WRM-08's own bullet records: a field every
    // record leaves at one value is pinned at that value only, and a renderer that ignored it would
    // keep the fixture byte-equal. This is the test rather than a type, because the array cannot see
    // what a fixture varies.
    const values = new Map<string, Set<string>>()
    for (const field of AUDIT_CHAIN_FIELDS) values.set(field, new Set())
    for (const record of RECORDS) {
      const source = { ...record.row, chain: record.chain, seq: record.seq } as AuditChainEntry
      for (const field of AUDIT_CHAIN_FIELDS) {
        const disposition = AUDIT_CHECKSUM_DISPOSITION[field]
        if (disposition.kind !== 'canonical') continue
        values.get(field)?.add(disposition.render(source))
      }
    }
    for (const [field, seen] of values) {
      assert.isAbove(
        seen.size,
        1,
        `every record renders "${field}" the same way, so it is unpinned`
      )
    }
  })
})
