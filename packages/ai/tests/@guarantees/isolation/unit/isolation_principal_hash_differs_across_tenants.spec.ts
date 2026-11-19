import { test } from '@japa/runner'
import { createHash } from 'node:crypto'
import {
  AI_PRINCIPAL_DERIVATIONS,
  AI_PRINCIPAL_HASH_VERSION,
  auditPrincipalMac,
  auditSourceMac,
  principalMacSelectors,
} from '../../../../src/audit/audit_seam.js'
import { installTestPrincipalMacKey } from '../../../helpers/principal_mac_key.js'

/**
 * A7's isolation half: one principal under two tenants yields two digests.
 *
 * ## What was wrong, and it was pinned deliberately
 *
 * `hashAuditPrincipal(principal)` was a bare SHA-256 of the identifier, so the same person carried
 * the same digest in every tenant on the box. `security_audit_seam_non_pii_fields.spec.ts` asserted
 * exactly that property, which is why A7 names rewriting it as part of the invariant and calls it
 * the clearest evidence the property was deliberate rather than incidental.
 *
 * The consequence is a correlation an operator was never granted: `backoffice.ai_audit_logs` is one
 * shared table across every tenant, so a reader with query access could join one customer's
 * activity across tenants without ever holding an identifier. The digest is one-way, so the
 * identifier stays hidden, and that was the whole defence; what it never defended was EQUALITY,
 * which is the only question a correlation needs answered.
 *
 * ## What makes the fix a fix rather than a rename
 *
 * Two independent things, and this file pins both. The MAC is keyed, so a digest cannot be
 * recomputed by anybody who merely holds the identifier, and it is tenant-scoped, so equality
 * stops answering "the same person" across a boundary. Either one alone leaves half the defect:
 * a keyed but tenant-blind MAC still correlates for the key holder, and a tenant-scoped but
 * unkeyed hash is still computable by a guesser with a list of user ids.
 */
test.group('isolation: a principal digest does not cross a tenant boundary', (group) => {
  group.each.setup(() => {
    // The runner installs this already; it is re-installed here so the file passes in isolation
    // too, which is how a `--files` run of one spec reads it.
    installTestPrincipalMacKey()
  })

  test('one principal under two tenants gives two digests', ({ assert }) => {
    const inTenantA = auditPrincipalMac('11111111-1111-4111-8111-111111111111', 'user-7')
    const inTenantB = auditPrincipalMac('22222222-2222-4222-8222-222222222222', 'user-7')
    assert.notEqual(
      inTenantA,
      inTenantB,
      'equality across the boundary is the correlation this invariant closes'
    )
    assert.match(inTenantA, /^[0-9a-f]{64}$/)
    assert.match(inTenantB, /^[0-9a-f]{64}$/)
  })

  test('and the same principal in the same tenant is stable, or the trail cannot be read', ({
    assert,
  }) => {
    // The property the audit trail rests on, which the scoping must not take with it: two rows for
    // one person in one tenant have to carry one value, or "every row this principal touched" is a
    // question nobody can ask.
    const tenant = '11111111-1111-4111-8111-111111111111'
    assert.equal(auditPrincipalMac(tenant, 'user-7'), auditPrincipalMac(tenant, 'user-7'))
  })

  test('the digest is not computable from the identifier alone, which is the keyed half', ({
    assert,
  }) => {
    // The guesser's attack on the shipped derivation: hash a list of candidate user ids and
    // compare. It needed nothing but the identifier, so a one-way digest answered a question it
    // was never meant to answer.
    const tenant = '11111111-1111-4111-8111-111111111111'
    const guessed = createHash('sha256').update(`${tenant}\n${'user-7'}`, 'utf8').digest('hex')
    assert.notEqual(
      auditPrincipalMac(tenant, 'user-7'),
      guessed,
      'a tenant-scoped digest that is not KEYED is still computable by whoever holds the id'
    )
  })

  test('the source digest is scoped too, because a document key is somebody as well', ({
    assert,
  }) => {
    // `sourceHash` names a document rather than a person, and it is scoped on the same argument:
    // `s3://acme/contracts/2026-q1.pdf` is itself a disclosure, and two tenants ingesting the same
    // public URL would otherwise produce a joinable value across the boundary.
    assert.notEqual(
      auditSourceMac('11111111-1111-4111-8111-111111111111', 's3://doc/a.pdf'),
      auditSourceMac('22222222-2222-4222-8222-222222222222', 's3://doc/a.pdf')
    )
  })

  test('the ERASURE still reaches the old generation, which is what the selector set is for', ({
    assert,
  }) => {
    // The half the fix order exists to protect, stated as a property rather than as a comment: the
    // keyed digest is what new rows carry, and the erasure has to reach the rows written before it
    // too. So the selector list carries the v1 digest, which is tenant-blind, AND the current
    // one, which is not.
    const tenant = '11111111-1111-4111-8111-111111111111'
    const selectors = principalMacSelectors(tenant, 'user-7')
    assert.include(
      selectors as readonly string[],
      AI_PRINCIPAL_DERIVATIONS[1](tenant, 'user-7'),
      'a row written under version 1 must still be selectable, or its erasure matches nothing'
    )
    assert.include(
      selectors as readonly string[],
      AI_PRINCIPAL_DERIVATIONS[AI_PRINCIPAL_HASH_VERSION](tenant, 'user-7'),
      'and so must a row written under the current derivation'
    )
    assert.lengthOf(selectors, 2)
  })
})
