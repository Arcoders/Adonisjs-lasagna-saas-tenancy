import { test } from '@japa/runner'
import {
  REFERENCE_FINDING_KINDS,
  REFUSING_FINDING_KINDS,
  declaredSubjectOf,
  deriveReferenceFindings,
} from '../../../../src/isolation/tenant_keys.js'
import { TENANT_KEY_DERIVATION_SQL } from '../../../../src/isolation/rls_boot_probe.js'
import type { ProtectedRelation } from '../../../../src/isolation/protected_relation.js'

/**
 * ISO-17: a reference between two per-tenant relations carries the tenant claim.
 *
 * WHAT THESE CASES ARE AND ARE NOT, said first because for this invariant the division is unusually
 * wide. ISO-17's subject is the ENGINE: that PostgreSQL applies a referential-integrity check with row
 * security bypassed, that a reference from tenant A's row to one of B's is accepted, that the same
 * reference to an id that exists for nobody is refused `23503` and is therefore an existence oracle,
 * and that `ON DELETE CASCADE` lets B's delete destroy A's row. None of that can be observed here and
 * none of it is asserted here. It was observed from zero on 2026-09-18 against a live cluster, the
 * evidence is in `_evidence/decision-17-2026-09-18/engine/`, and the fourteen planted shapes that
 * exercise the query against a real catalog are ISO-17's `spec` anchor, still declared debt in
 * `anchor-debt.json` because the fault-injection tier does not exist.
 *
 * WHAT IS LEFT IS STILL WORTH PINNING, and it is the half that decides what the engine's answer MEANS:
 * the vocabulary is closed and total, a finding kind nobody declared refuses rather than arriving as an
 * advisory, exactly two kinds refuse a boot, and the subject carries both planes with the tenant plane
 * answering `null` for a meaning it has no declaration to give. `scripts/check-tenant-keys.mjs` holds
 * the carried statement itself against the evidence, which is the other half no spec here can reach.
 */

const rel = (over: Partial<ProtectedRelation> = {}): ProtectedRelation => ({
  plane: 'backoffice',
  relation: 'invoices',
  tenantColumn: 'tenant_id',
  tenantNull: 'not-null',
  model: 'Invoice',
  ...over,
})

test.group('ISO-17 the vocabulary is closed and total', () => {
  test('every kind carries both fields, so none can be half declared', ({ assert }) => {
    for (const [kind, entry] of Object.entries(REFERENCE_FINDING_KINDS)) {
      assert.isBoolean(entry.refuses, `${kind} declares whether it refuses`)
      assert.isString(entry.reads, `${kind} says what it reads`)
      assert.isAbove(entry.reads.length, 40, `${kind}'s reads text is a sentence, not a label`)
    }
  })

  test('exactly two kinds refuse a boot, and they are the two ISO-17 names', ({ assert }) => {
    // The pair is the reference that does not carry the tenant column and the referential action that
    // writes it. Everything else is a shape a host can hold on purpose, like a deliberately
    // fleet-wide idempotency key, or cannot repair at all, like the unique constraint a partitioned
    // parent refuses outright, and discipline rule 8 is that a control which cannot be obeyed is not
    // a control.
    assert.deepEqual([...REFUSING_FINDING_KINDS].sort(), [
      'reference-action-writes-tenant',
      'reference-without-tenant',
    ])
  })

  test('the refusing set is DERIVED from the record and not a second list', ({ assert }) => {
    const fromRecord = Object.entries(REFERENCE_FINDING_KINDS)
      .filter(([, entry]) => entry.refuses)
      .map(([kind]) => kind)
    assert.deepEqual([...REFUSING_FINDING_KINDS].sort(), fromRecord.sort())
  })

  test('every kind the shipped statement can emit has a row', ({ assert }) => {
    // The same comparison `check-tenant-keys.mjs` rule 2 makes, here as well so a reader of the suite
    // sees it: the statement and the vocabulary are one declaration in two halves, and the gate is
    // what holds them when the suite is not running.
    const emitted = [
      ...new Set(
        [...TENANT_KEY_DERIVATION_SQL.matchAll(/SELECT (?:DISTINCT )?'([a-z-]+)'/g)].map(
          (m) => m[1] ?? ''
        )
      ),
    ]
    assert.isAbove(emitted.length, 0)
    for (const kind of emitted) {
      assert.property(REFERENCE_FINDING_KINDS, kind)
    }
    assert.lengthOf(Object.keys(REFERENCE_FINDING_KINDS), emitted.length)
  })
})

test.group('ISO-17 a finding nobody declared refuses rather than reporting', () => {
  test('a known kind comes back typed, with its severity and its sentence', ({ assert }) => {
    const found = deriveReferenceFindings([
      { finding: 'reference-without-tenant', obj: 'invoices_customer_id_fkey' },
      { finding: 'unique-key-fleet-wide', obj: 'invoices_number_key' },
    ])
    assert.lengthOf(found, 2)
    assert.equal(found[0]!.kind, 'reference-without-tenant')
    assert.equal(found[0]!.object, 'invoices_customer_id_fkey')
    assert.isTrue(found[0]!.refuses)
    assert.isFalse(found[1]!.refuses)
    assert.include(found[0]!.reads, 'row security bypassed')
  })

  test('an undeclared kind THROWS, naming it', ({ assert }) => {
    // This is the point of the function and not a guard against bad data. The failure it closes is a
    // `UNION ALL` arm added to the statement with no row in the record: under a lookup that tolerated
    // it, the new finding would reach the boot carrying `refuses: false` by default and print as a
    // doctor line, so a shape somebody added BECAUSE it was dangerous would report as an advisory.
    assert.throws(
      () => deriveReferenceFindings([{ finding: 'reference-invented-later', obj: 'x' }]),
      /reference-invented-later/
    )
  })

  test('and so does an empty or missing kind, rather than defaulting to advisory', ({ assert }) => {
    assert.throws(() => deriveReferenceFindings([{ obj: 'x' }]), /does not declare/)
    assert.throws(() => deriveReferenceFindings([{ finding: '', obj: 'x' }]), /does not declare/)
  })

  test('no rows is no findings, which is the answer on a correct host', ({ assert }) => {
    assert.deepEqual([...deriveReferenceFindings([])], [])
  })

  test('a kind that is a property of Object.prototype is not a declared kind', ({ assert }) => {
    // `Object.hasOwn` and not `in` or a truthy lookup, because `constructor` and `toString` answer on
    // any object literal: a derivation returning one of those would otherwise be accepted and read as
    // a kind whose `refuses` field is a function.
    assert.throws(
      () => deriveReferenceFindings([{ finding: 'constructor', obj: 'x' }]),
      /does not declare/
    )
    assert.throws(
      () => deriveReferenceFindings([{ finding: 'toString', obj: 'x' }]),
      /does not declare/
    )
  })
})

test.group('ISO-17 the subject is both planes', () => {
  test('the three arrays are parallel and in the relation order', ({ assert }) => {
    const subject = declaredSubjectOf([
      rel({ relation: 'invoices', tenantColumn: 'tenant_id' }),
      rel({ relation: 'tax_rates', tenantColumn: 'org_id', tenantNull: 'shared-default' }),
    ])
    assert.deepEqual([...subject.relations], ['invoices', 'tax_rates'])
    assert.deepEqual([...subject.tenantColumns], ['tenant_id', 'org_id'])
    assert.deepEqual([...subject.tenantNulls], ['not-null', 'shared-default'])
  })

  test('a tenant-plane relation answers NULL for a meaning it has no declaration to give', ({
    assert,
  }) => {
    // ISO-14's meaning is a shared-plane declaration, because ISO-01 gives the tenant plane no scope
    // axis at all. The statement's column is nullable for exactly that reason, and the value is read
    // only to say what an action that nulls the tenant column COSTS, which is a sentence about the
    // shared plane. A `null` there suppresses a cost sentence rather than changing a verdict.
    const subject = declaredSubjectOf([
      rel({ plane: 'tenant', relation: 'orders', tenantColumn: 'tenant_id' }),
      rel({ plane: 'backoffice', relation: 'invoices' }),
    ])
    assert.deepEqual([...subject.tenantNulls], [null, 'not-null'])
    // The column still travels, because it is the one the driver is configured with and it is what
    // the key has to carry.
    assert.deepEqual([...subject.tenantColumns], ['tenant_id', 'tenant_id'])
  })

  test('an empty subject is an empty subject and not a missing one', ({ assert }) => {
    const subject = declaredSubjectOf([])
    assert.deepEqual([...subject.relations], [])
    assert.deepEqual([...subject.tenantColumns], [])
    assert.deepEqual([...subject.tenantNulls], [])
  })
})

test.group('ISO-17 the carried statement is the measured one', () => {
  test('it binds the subject rather than reading the probes table', ({ assert }) => {
    // The two substitutions this package makes to the measured body, asserted here as well as in the
    // gate, because they are the only licensed difference and a reader of the suite should see what
    // they are.
    assert.notInclude(TENANT_KEY_DERIVATION_SQL, 'public.sol_declared')
    // `?` and not `$n`: finding 1 of the round of 2026-11-06. knex substitutes `?` and `:name` only,
    // so the `$n` these two lines used to assert meant the statement threw `Expected 4 bindings, saw
    // 0` before reaching a socket. The five-binding call site is witnessed below.
    assert.include(TENANT_KEY_DERIVATION_SQL, 'unnest(?::text[], ?::text[], ?::text[])')
    assert.include(TENANT_KEY_DERIVATION_SQL, '?::regnamespace')
    // The schema appears twice and `?` is positional, so the binding count is five. Asserted as a
    // COUNT of placeholders rather than trusting the call site, because knex matches the two and a
    // statement whose `?` count drifts from its caller's array is the defect this whole group is
    // about.
    assert.equal(TENANT_KEY_DERIVATION_SQL.split('?').length - 1, 5)
  })

  test('and it resolves a declared name schema-qualified, never through search_path', ({
    assert,
  }) => {
    // The clause whose absence is this whole invariant answering silently green. ISO-15 empties
    // `search_path` for the duration of its own axes, and an unqualified `to_regclass` there resolves
    // every declared name to NULL, so the derivation would find no relation to judge on a host that
    // has the defect.
    assert.include(TENANT_KEY_DERIVATION_SQL, 'to_regclass')
    assert.include(TENANT_KEY_DERIVATION_SQL, "(? || '.' || relname)")
  })

  test('it reads a constraint once, at conparentid = 0', ({ assert }) => {
    // A partition inherits its parent's constraint as a row of its own, and the first version of this
    // derivation judged the partitioned case as a plain one and named it once per partition.
    assert.include(TENANT_KEY_DERIVATION_SQL, 'conparentid = 0')
  })
})
