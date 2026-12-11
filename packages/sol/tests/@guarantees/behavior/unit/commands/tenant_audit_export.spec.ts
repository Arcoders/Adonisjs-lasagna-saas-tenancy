import { test } from '@japa/runner'
import TenantAuditExport from '../../../../../src/commands/tenant_audit_export.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'

/**
 * `tenant:audit:export`, whose first thirty lines are six REFUSALS, and every one of them encodes a
 * decision the body argues for in prose.
 *
 * ## WHY THE REFUSALS ARE THE VALUABLE PART
 *
 * All six return before the container is touched, before a stream is opened and before a row is
 * read, so they are reachable with no seam at all and they are what an operator actually meets. The
 * two that matter most are not input validation in any ordinary sense:
 *
 * `--tenant` and `--all-tenants` together is an ERROR rather than a precedence rule, and the body
 * says why: a precedence rule means one of the two authorities was silently ignored and the operator
 * cannot tell which read they got. One tenant reading its own chain and a platform session reading
 * the fleet are different authorities, not different scopes of one.
 *
 * Neither flag is an error too, so there is NO DEFAULT. That is the opposite of the usual shape,
 * where omitting a filter means "everything", and here "everything" is the whole fleet behind a
 * platform session holding `audit:read`. A default would have made the widest read the easiest one
 * to perform.
 *
 * And `--all-tenants` without `--reason` is refused because ISO-03 requires a sentence per sweep,
 * which is what a reviewer reads beside the platform session row this export writes. A refusal is
 * the only mechanism that can make a free-text field non-optional.
 *
 * ## WHAT IS NOT COVERED HERE AND WHY
 *
 * Everything after those refusals: the audit service lookup, the one-destination stream, the
 * backpressure-honouring `write`, the CSV and JSON serialisers and the platform session for the
 * fleet read. That path writes to a file or to stdout and reads rows through a session, which is
 * the integration tier's subject; witnessing it here would need a stream double and a session
 * double agreeing with each other, which proves the doubles. Named rather than left as a gap.
 */
test.group('tenant:audit:export, the six refusals before anything is opened', (group) => {
  group.teardown(() => disposeAceKernels())

  test('an unknown --format is refused, naming both accepted values', async ({ assert }) => {
    const run = await runCommand(TenantAuditExport, ['--tenant=t1', '--format=xml'])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'Unknown --format "xml"'))
    assert.isTrue(logged(run.logs, 'Use "json" or "csv"'))
  })

  test('--format is case insensitive, so JSON is not an unknown format', async ({ assert }) => {
    // `this.format.toLowerCase()` is the body's own normalisation, and an operator typing CSV
    // should not meet a refusal. It gets past the format arm and lands on the next one.
    const run = await runCommand(TenantAuditExport, ['--format=CSV'])

    assert.isFalse(logged(run.logs, 'Unknown --format'))
  })

  test('both authorities at once is an ERROR and not a precedence rule', async ({ assert }) => {
    const run = await runCommand(TenantAuditExport, ['--tenant=t1', '--all-tenants'])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'two different authorities'))
    assert.isTrue(logged(run.logs, 'Pass exactly one'))
  })

  test('NEITHER authority is an error too, so the widest read is not the default', async ({
    assert,
  }) => {
    const run = await runCommand(TenantAuditExport, [])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, 'There is no default'))
    assert.isTrue(logged(run.logs, 'platform session'))
  })

  test('an empty --tenant never reaches the body at all, because ace validates first', async ({
    assert,
  }) => {
    // MEASURED, AND IT CORRECTS WHAT THIS CASE FIRST ASSERTED. The body's guard is
    // `typeof this.tenant === 'string' && this.tenant.length > 0`, so an empty string would fall
    // into the no-authority arm. It cannot get there: ace's own `validate()` throws
    // `Missing value for option "tenant"` during `kernel.create`, before `run` is entered. So the
    // length half of that guard has NO SUBJECT from the command line and is reachable only by
    // constructing the command in process. That is worth pinning in both directions: the refusal
    // is ace's, not sol's, and a later reader removing the length check as dead would be right
    // about the CLI and wrong about a programmatic caller.
    await assert.rejects(
      () => runCommand(TenantAuditExport, ['--tenant=']),
      /Missing value for option "tenant"/
    )
  })

  test('--all-tenants without --reason is refused, because ISO-03 wants a sentence per sweep', async ({
    assert,
  }) => {
    const run = await runCommand(TenantAuditExport, ['--all-tenants'])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, '--all-tenants needs --reason'))
    assert.isTrue(logged(run.logs, 'ISO-03'))
  })

  test('a --reason of only whitespace does not satisfy it, which is what trim() is for', async ({
    assert,
  }) => {
    const run = await runCommand(TenantAuditExport, ['--all-tenants', '--reason=   '])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, '--all-tenants needs --reason'))
  })

  test('a malformed --from is refused by name, before any read happens', async ({ assert }) => {
    const run = await runCommand(TenantAuditExport, ['--tenant=t1', '--from=not-a-date'])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, '--from "not-a-date" is not a valid ISO 8601 date'))
  })

  test('a malformed --to is refused by its OWN name, so the operator knows which bound', async ({
    assert,
  }) => {
    // The flag name is a parameter of the parser rather than a literal, and this is the case that
    // tells the two bounds apart: a copied literal would name `from` here.
    const run = await runCommand(TenantAuditExport, [
      '--tenant=t1',
      '--from=2026-01-01',
      '--to=also-not-a-date',
    ])

    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, '--to "also-not-a-date" is not a valid ISO 8601 date'))
    assert.isFalse(logged(run.logs, '--from "2026-01-01"'))
  })

  test('the declared name and options are what the manifest and the kernel rely on', async ({
    assert,
  }) => {
    assert.equal(TenantAuditExport.commandName, 'tenant:audit:export')
    assert.isTrue(TenantAuditExport.options.startApp)
  })
})
