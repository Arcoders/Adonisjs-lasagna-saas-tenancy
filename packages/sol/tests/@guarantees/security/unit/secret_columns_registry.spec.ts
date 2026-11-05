import { test } from '@japa/runner'
import {
  SECRET_AT_REST_COLUMNS,
  SECRET_CLASS,
  registerSecretColumn,
  secretAtRestColumns,
  writeSecretInContext,
  readSecret,
} from '../../../../src/secrets/secret_at_rest.js'
// The reset is imported from the seam and not from the module above, because `/secrets` publishes
// every module in `src/secrets/` and a test mutator beside the public functions is published API.
import { __resetSecretColumnsForTests } from '../../../../src/secrets/unpublished/secret_columns_seam.js'
import { classifySecretRotation } from '../../../../src/secrets/unpublished/secrets_rotation.js'

/**
 * The registration seam for secret-bearing columns sol does not own.
 *
 * WHY THIS FILE IS NEW AND WHAT THAT MEANS. Before 2026-11-05 nothing in this suite read
 * `secret_at_rest.ts` at all, which is part of how the gap below survived: `SECRET_AT_REST_COLUMNS`
 * named `tenant_webhooks` and `tenant_sso_configs`, two tables that LEFT with their satellite
 * packages, and `tenant:secrets:reencrypt` derived its work list from that array. The skipping was
 * never the defect, and `departed-relations.ledger.json` records why: an absent table holds no
 * secrets to re-encrypt, unlike an absent table in the RLS stub, which meant a policy nobody
 * applied. The defect was structural. A satellite could not declare its own column, so adding an
 * encrypted secret meant editing sol and shipping a sol release, and the registry was a
 * hand-written list in one package describing another's tables.
 */
/**
 * The write choke reads the PROCESS key and there is no key-explicit encrypt, which is deliberate:
 * `encrypt` resolves `APP_KEY` itself so no caller can be handed a key to encrypt under, and
 * `decryptWithAppKey` is key-explicit only because rotation has to try a retired key. So a spec that
 * exercises a real round trip has to supply the process key, and this one does it in the open rather
 * than by asking for a second encrypt form that exists for tests. It is the first spec in this suite
 * to call real crypto at all, which is part of how the gap above survived unseen.
 */
const TEST_APP_KEY = 'secret-columns-registry-spec-key-not-a-real-one'

test.group('the secret-at-rest column registry', (group) => {
  group.each.setup(() => {
    const previousAppKey = process.env.APP_KEY
    process.env.APP_KEY = TEST_APP_KEY
    __resetSecretColumnsForTests()
    return () => {
      __resetSecretColumnsForTests()
      // Restored rather than deleted, because an absent key and a key set to the empty string are
      // not the same thing to `requireAppKey`, and a spec that leaves process state behind is one
      // whose neighbours pass or fail depending on file order.
      if (previousAppKey === undefined) delete process.env.APP_KEY
      else process.env.APP_KEY = previousAppKey
    }
  })

  test("sol's own columns are in the answer, mapped to their class context", ({ assert }) => {
    // The baseline half. The caller gets one shape whichever side a row came from, which is why
    // `secretAtRestColumns()` maps `cls` to its context rather than handing back two kinds of row.
    const rows = secretAtRestColumns()
    assert.lengthOf(rows, SECRET_AT_REST_COLUMNS.length)
    for (const { table, column, cls } of SECRET_AT_REST_COLUMNS) {
      const found = rows.find((r) => r.table === table && r.column === column)
      assert.isDefined(found, `${table}.${column} must be in the answer`)
      assert.equal(found!.context, SECRET_CLASS[cls])
    }
  })

  test('a satellite registers its own column and the tool covers it', ({ assert }) => {
    // THE WHOLE POINT. This is the call a satellite makes in its own module body, the way a model
    // calls `registerModel`, and it is what lets the rotation tool reach a column sol has never
    // heard of. The context is the SATELLITE'S, because `SecretClass` is a closed map sol owns and a
    // satellite's secret could never be a member of it.
    registerSecretColumn({
      table: 'tenant_integrations',
      column: 'api_token',
      context: 'integrations:api_token:v1',
    })
    const rows = secretAtRestColumns()
    const found = rows.find((r) => r.table === 'tenant_integrations')
    assert.isDefined(found)
    assert.equal(found!.context, 'integrations:api_token:v1')
    assert.lengthOf(rows, SECRET_AT_REST_COLUMNS.length + 1)
  })

  test('a registered row WINS over a baseline row for the same column', ({ assert }) => {
    // Which is the path by which sol's two legacy rows eventually leave: the package that owns the
    // table is the one that knows what its ciphertext is separated under, and the ledger row for
    // `tenant_webhooks` names exactly this as the condition that removes it.
    registerSecretColumn({
      table: 'tenant_webhooks',
      column: 'secret',
      context: 'webhooks-satellite:secret:v3',
    })
    const rows = secretAtRestColumns()
    assert.lengthOf(rows, SECRET_AT_REST_COLUMNS.length, 'it replaces rather than duplicates')
    const found = rows.find((r) => r.table === 'tenant_webhooks')
    assert.equal(found!.context, 'webhooks-satellite:secret:v3')
  })

  test('registering twice with the SAME context is one row, because a double load is not a mistake', ({
    assert,
  }) => {
    const row = { table: 'tenant_integrations', column: 'api_token', context: 'i:t:v1' }
    registerSecretColumn(row)
    registerSecretColumn({ ...row })
    assert.lengthOf(
      secretAtRestColumns().filter((r) => r.table === 'tenant_integrations'),
      1
    )
  })

  test('registering the same column under a DIFFERENT context is REFUSED', ({ assert }) => {
    // Not tidiness. Two contexts for one column means ciphertext written under one cannot be read
    // under the other, and the rotation tool would re-encrypt the column under whichever row it read
    // last, which turns a rotation into a secret nobody can decrypt. Fail at registration, where a
    // developer is reading a stack trace, rather than at the next rotation over real data.
    registerSecretColumn({ table: 'tenant_integrations', column: 'api_token', context: 'i:t:v1' })
    assert.throws(
      () =>
        registerSecretColumn({
          table: 'tenant_integrations',
          column: 'api_token',
          context: 'i:t:v2',
        }),
      /already registered under/
    )
  })

  test("sol's own two classes stay separate domains, which is the property the seam inherits", ({
    assert,
  }) => {
    const written = writeSecretInContext('s3cret', SECRET_CLASS.webhookSecret)
    assert.equal(readSecret(written, 'webhookSecret'), 's3cret')
    assert.throws(() => readSecret(written, 'ssoClientSecret'))
  })

  test('a REGISTERED context is a real crypto domain, read back through the tool that walks it', ({
    assert,
  }) => {
    // THE ANTI-INERT HALF, and the reason the seam takes a context at all rather than a free-text
    // label. `readSecret` cannot witness this, because its parameter is a `SecretClass` and a
    // satellite's context is by construction not one, so the oracle here is
    // `classifySecretRotation`: the function `tenant:secrets:reencrypt` actually classifies every
    // stored value with, taking the context from the registry row. That makes this a witness for
    // the whole path rather than for the primitive underneath it.
    const context = 'integrations:api_token:v1'
    registerSecretColumn({ table: 'tenant_integrations', column: 'api_token', context })
    const written = writeSecretInContext('s3cret', context)

    // Under its OWN context the tool sees a value already at the target and skips it, which is also
    // what makes a second rotation run idempotent for a satellite's column.
    assert.deepEqual(
      classifySecretRotation(written, TEST_APP_KEY, TEST_APP_KEY, context),
      { action: 'current' },
      'a registered column already at its target context is an idempotent skip'
    )

    // Under ANOTHER context no attempt recovers it, so the tool reports `failed` rather than
    // handing back a plaintext. That refusal is the domain separation: were the context ignored,
    // this would come back as `current` or as a recovered plaintext, and registering a column would
    // have bought coverage while losing the isolation that made the registry worth having.
    assert.deepEqual(
      classifySecretRotation(written, TEST_APP_KEY, TEST_APP_KEY, 'other-satellite:token:v1'),
      { action: 'failed' },
      'a value written under one registered context is not recoverable under another'
    )
  })
})
