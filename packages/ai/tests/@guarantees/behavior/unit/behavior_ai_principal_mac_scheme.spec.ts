import { test } from '@japa/runner'
import { createHash } from 'node:crypto'
import {
  AI_PRINCIPAL_DERIVATIONS,
  AI_PRINCIPAL_HASH_VERSION,
  installAiPrincipalMacKeyring,
  AI_PRINCIPAL_HASH_VERSIONS,
  auditLabelDigest,
  auditPrincipalMac,
  auditSourceMac,
  principalMacSelectors,
  storedPrincipalMac,
} from '../../../../src/audit/audit_seam.js'
import { installTestPrincipalMacKey } from '../../../helpers/principal_mac_key.js'

/**
 * A7's scheme half: the version travels with every digest, and the erasure asks with every live
 * derivation rather than with today's.
 *
 * WHAT IS BEING PROVED HERE AND WHAT IS NOT. The algorithm is not in this commit: version 1 is the
 * shipped bare, unkeyed SHA-256, so none of these cases can show a digest changing between
 * tenants, and the one that would is named below as owed rather than written green against a
 * derivation that ignores the tenant. What IS provable now is the shape the swap rests on, and
 * `09-audit-chain.md`'s fix-order row says in those words why that shape has to exist first:
 * `deleteByActor` and `countByActor` select rows by the STORED digest and `tenant:ai:purge
 * --principal` re-derives the selector at call time, so a derivation swapped underneath them
 * makes every erasure request match zero rows and report success.
 */
test.group('behavior: A7 the principal MAC scheme', () => {
  test('version 1 still produces the bytes already in three tables, which is the constraint', ({
    assert,
  }) => {
    // The one assertion that must NEVER be relaxed. `principal_hash` is in the audit chain, the
    // action ledger and the embeddings `actor` column, and two of those are erasure selectors, so
    // a v1 digest that is not byte-identical to the shipped one makes every pre-A7 row
    // unreachable by the erasure that owes it. It is read off the REGISTRY rather than through
    // `auditPrincipalMac`, which this commit moved to version 2: the version that must not drift
    // is the one the old rows were written under, not the one new rows get.
    const shipped = createHash('sha256').update('user-123', 'utf8').digest('hex')
    assert.equal(AI_PRINCIPAL_DERIVATIONS[1]('tenant-a', 'user-123'), shipped)
  })

  test('version 1 ignores the tenant, which is the defect kept reachable rather than a property', ({
    assert,
  }) => {
    // Recorded rather than asserted as a guarantee, and kept BECAUSE it is the defect: a row
    // written under v1 carries a digest of the principal alone, so one person has one value
    // across every tenant on the box. What this case pins is that the old derivation is still
    // REACHABLE, because an erasure for a pre-A7 row has to be able to derive its selector.
    assert.equal(
      AI_PRINCIPAL_DERIVATIONS[1]('tenant-a', 'user-123'),
      AI_PRINCIPAL_DERIVATIONS[1]('tenant-b', 'user-123')
    )
  })

  test('the CURRENT derivation is keyed, so the digest is no longer the bare hash', ({
    assert,
  }) => {
    // The defect closed, stated where a reader of this file meets the version constant. A bare
    // digest of the identifier is computable by anybody holding the identifier, so it is a
    // one-way function that answers "is this that person?" to any guesser; an HMAC under
    // material only the deployment holds does not.
    assert.equal(AI_PRINCIPAL_HASH_VERSION, 2)
    const bare = createHash('sha256').update('user-123', 'utf8').digest('hex')
    assert.notEqual(auditPrincipalMac('tenant-a', 'user-123'), bare)
    assert.match(auditPrincipalMac('tenant-a', 'user-123'), /^[0-9a-f]{64}$/)
  })

  test('the keyed derivation REFUSES when no material is installed, and never falls back', ({
    assert,
  }) => {
    // The fail-closed edge, and the one case in this file that has to put the keyring back by
    // hand. A7 calls an unkeyed fallback the thing that would reintroduce the defect on exactly
    // the deployments least likely to notice, so there is no arm of the derivation that returns
    // one: with no material it throws, and boot refuses before any row is written.
    installAiPrincipalMacKeyring({})
    try {
      assert.throws(() => auditPrincipalMac('tenant-a', 'user-123'), /no key material/)
      assert.throws(
        () => principalMacSelectors('tenant-a', 'user-123'),
        /no key material/,
        'the selector set derives the keyed version too, so it refuses for the same reason'
      )
    } finally {
      installTestPrincipalMacKey()
    }
    assert.isString(auditPrincipalMac('tenant-a', 'user-123'))
  })
  test('the registry answers for every declared version, and the current one is declared', ({
    assert,
  }) => {
    // A `Record` over the closed list rather than a switch, so a version with no derivation is a
    // compile error at the one place that has to answer for it. This case is what keeps that true
    // of the VALUE as well: a key written as a string, or a member added to the list alone, type
    // as the same record and would leave a selector that cannot be derived.
    for (const version of AI_PRINCIPAL_HASH_VERSIONS) {
      assert.isFunction(
        AI_PRINCIPAL_DERIVATIONS[version],
        `version ${version} has no derivation, so no row written under it can be interpreted`
      )
    }
    assert.include(
      AI_PRINCIPAL_HASH_VERSIONS as readonly number[],
      AI_PRINCIPAL_HASH_VERSION,
      'the version every new digest is derived under must be one the registry answers for'
    )
    assert.deepEqual(
      Object.keys(AI_PRINCIPAL_DERIVATIONS).map(Number).sort(),
      [...AI_PRINCIPAL_HASH_VERSIONS].sort(),
      'a derivation no version names is a digest no row can be interpreted by'
    )
  })

  test('the selector set has one member per live derivation, derived and not listed', ({
    assert,
  }) => {
    // The property the erasure rests on, and the reason the selector is a LIST at three call
    // sites: an erasure derives at call time while the stores hold whatever derivation wrote each
    // row. With one derivation live this is a one-member list, and the case asserts the RELATION
    // rather than the number, so the day version 2 lands it fails if the selector stops growing
    // with the vocabulary.
    const selectors = principalMacSelectors('tenant-a', 'user-123')
    assert.lengthOf(selectors, AI_PRINCIPAL_HASH_VERSIONS.length)
    assert.deepEqual(
      [...selectors],
      AI_PRINCIPAL_HASH_VERSIONS.map((version) =>
        AI_PRINCIPAL_DERIVATIONS[version]('tenant-a', 'user-123')
      ),
      'every live derivation must appear, in the vocabulary order a reader can check'
    )
    assert.include(selectors as readonly string[], auditPrincipalMac('tenant-a', 'user-123'))
  })

  test('a null principal is null, and an anonymous row is not a digest of the empty string', ({
    assert,
  }) => {
    assert.isNull(auditPrincipalMac('tenant-a', null))
    assert.isNull(auditSourceMac('tenant-a', null))
    assert.isNull(storedPrincipalMac(null))
    assert.notEqual(
      auditPrincipalMac('tenant-a', ''),
      null,
      'the empty string is a principal somebody passed, which is a different fact from no principal'
    )
  })

  test('the LABEL digest is not tenant-scoped, and that is the decision rather than an omission', ({
    assert,
  }) => {
    // `schemaHash` is a digest of the declared schema's NAME, which is the host's own vocabulary
    // rather than a person. A keyed per-tenant digest of it would buy nothing against correlation
    // and cost the only property the field has: that two rows naming one schema carry one value.
    assert.equal(auditLabelDigest('invoice'), auditLabelDigest('invoice'))
    assert.equal(
      auditLabelDigest('invoice'),
      createHash('sha256').update('invoice', 'utf8').digest('hex')
    )
    assert.isNull(auditLabelDigest(null))
  })
})
