import { test } from '@japa/runner'
import { BaseCommand, ListLoader } from '@adonisjs/core/ace'
import type { Kernel } from '@adonisjs/core/ace'
import TenantExec from '../../../../../src/commands/tenant_exec.js'
import { TENANT_REPOSITORY } from '../../../../../src/types/contracts.js'
import { MockTenantRepository } from '../../../../../src/testing/mock_repository.js'
import { buildTestTenant } from '../../../../../src/testing/builders.js'
import { setConfig } from '../../../../../src/config.js'
import { __resetConfigForTests } from '../../../../../src/testing/config_reset.js'
import { __configureTenancyForTests } from '../../../../../src/boot/tenancy_seam.js'
import BootstrapperRegistry from '../../../../../src/scope/bootstrapper_registry.js'
import TenantLogContext from '../../../../../src/observability/tenant_log_context.js'
import {
  __resetPlatformSessionLedger,
  __setPlatformSessionLedgerForTests,
} from '../../../../../src/scope/platform_session.js'
import {
  __resetPlatformAuditWriter,
  __setPlatformAuditWriterForTests,
} from '../../../../../src/audit/unpublished/platform_audit_writer.js'
import { MAX_PLATFORM_SESSION_HORIZON_MS } from '../../../../../src/scope/horizon.js'
import { disposeAceKernels, logged, runCommand } from '../../../../helpers/ace_harness.js'
import type { PlatformSessionLedger } from '../../../../../src/scope/platform_session.js'
import type { PlatformGrant } from '../../../../../src/types/platform_grants.js'
import type { MultitenancyConfig } from '../../../../../src/types/config.js'
import type { TenantMetadata, TenantModelContract } from '../../../../../src/types/contracts.js'

/**
 * `tenant:exec`, the one operator path sol routes itself, and the only command in this package that
 * opens a platform session.
 *
 * WHY THIS COMMAND IS CHEAPER TO WITNESS THAN ITS SIZE SUGGESTS, which is a measurement and not a
 * preference. The plan for it called for the host hooks `platform.resolveOperator` and
 * `platform.authorize` plus the central-plane ledger, which together would need a database and two
 * host decisions. None of that is reached: the source here is `{ system: ... }`, and
 * `platform_session.ts` returns before either hook for a system source, in `resolvePrincipal` and in
 * `authorize` respectively. So what stands between a spec and this command is the LEDGER, which
 * already has a seam, and the audit writer, which already has another. Both are module-level seams
 * in directories no entry publishes, which is the arrangement SCP-05 chose precisely so that a spec
 * can reach them and a host cannot.
 *
 * WHAT THE CASES BELOW HOLD. The session is opened with one grant and the platform maximum horizon,
 * which is the command's own decision and was written in a docblock no spec read. The two selection
 * paths are different code reached by different flags and they disagree about where the status
 * filter is applied. And the sweep's error handling folds failures that are not alike into one
 * shape, which is argued at the case that shows it rather than here.
 *
 * WHAT THEY STOP SHORT OF. The ledger is a stand-in, so nothing below witnesses that the central
 * plane's SQL grants what it says, caps a horizon it disagrees with, or refuses a revoked session at
 * the next statement. That is the fault-injection tier's subject, and
 * `platform_tenant_entry.spec.ts` carries the per-statement half against this same seam. No case
 * runs a real inner command either: `kernel.exec` is given the two commands declared in this file,
 * because what `tenant:exec` decides is which tenants an inner command runs for and what happens
 * when one fails, and a real inner command would add a second subject without sharpening the first.
 */
const TENANT_A = '11111111-1111-4111-8111-111111111111'
const TENANT_B = '22222222-2222-4222-8222-222222222222'

/** What the inner commands below recorded, reset per case so a count means this case's work. */
const inner: { ran: string[] } = { ran: [] }

class InnerOk extends BaseCommand {
  static readonly commandName = 'spec:ok'
  static readonly description = 'An inner command that succeeds and records that it ran'
  async run() {
    inner.ran.push('spec:ok')
  }
}

class InnerFails extends BaseCommand {
  static readonly commandName = 'spec:fails'
  static readonly description = 'An inner command that sets a non-zero exit code'
  async run() {
    inner.ran.push('spec:fails')
    this.exitCode = 7
  }
}

/**
 * The ledger, recording what the mint asked for so a case can read the command's own decision.
 *
 * `granted` answers with what was requested by default, because most cases below are about what the
 * COMMAND asks for. A case about a refusal narrows it per call instead, which is how a roster that
 * grants less than was asked is spelled here.
 */
function ledgerStub(
  overrides: {
    granted?: readonly PlatformGrant[]
    expiresAt?: (horizonMs: number) => number
  } = {}
) {
  const opened: {
    requested: readonly PlatformGrant[]
    reason: string
    horizonMs: number
    system?: { entry: string; name: string }
  }[] = []
  const closed: { cause: string; reason: string }[] = []
  const ledger: PlatformSessionLedger = {
    async open(args) {
      opened.push({
        requested: args.requested,
        reason: args.reason,
        horizonMs: args.horizonMs,
        ...(args.system === undefined ? {} : { system: args.system }),
      })
      return {
        granted: overrides.granted ?? args.requested,
        expiresAt: overrides.expiresAt
          ? overrides.expiresAt(args.horizonMs)
          : Date.now() + args.horizonMs,
      }
    },
    async close(args) {
      closed.push({ cause: args.cause, reason: args.reason })
    },
    async isOpen() {
      return true
    },
  }
  return { ledger, opened, closed }
}

/**
 * The audit rows the mint and `enterTenant` write, which is the per tenant half of the trail.
 *
 * It only COLLECTS, and that is load bearing rather than tidy: `recordPlatformAudit` wraps the whole
 * write in a `try` that swallows everything, which is WRM-03's posture for an audit sink, so an
 * assertion made in here would be caught by the code under test and the case would pass over it.
 */
type AuditRow = { action: string; tenantId: string | null }

function auditSink(): AuditRow[] {
  const rows: AuditRow[] = []
  __setPlatformAuditWriterForTests(async (row) => {
    rows.push({ action: row.action, tenantId: row.tenantId })
  })
  return rows
}

/** The entry rows, by the action the writer derives from the outcome name. */
const enteredRows = (rows: AuditRow[]) =>
  rows.filter((row) => row.action === 'isthmus:audit:platform:tenant-entered')

/**
 * The one element of `rows`, refusing anything else.
 *
 * `noUncheckedIndexedAccess` is on, so `rows[0]` is possibly undefined and a case that reads a field
 * off it does not compile. Asserting the length and then indexing would compile with a `!`, and this
 * is the same check done where the compiler can see it: a case that meant to find one row and found
 * three fails here with its own message instead of reading the first and passing.
 */
function only<T>(rows: readonly T[], what: string): T {
  if (rows.length !== 1) throw new Error(`expected exactly one ${what} and found ${rows.length}`)
  return rows[0] as T
}

function booted(): void {
  setConfig(
    {
      centralConnectionName: 'central',
      backofficeConnectionName: 'backoffice',
      backofficeSchemaName: 'backoffice',
      tenantSchemaPrefix: 'tenant_',
    } as MultitenancyConfig,
    { inProduction: false }
  )
}

/**
 * The container bindings and the inner commands a case runs against.
 *
 * THE TENANT ARRAY IS TYPED AND NOT INFERRED, which cost a typecheck to learn. The sibling command
 * specs write `ReturnType<typeof buildTestTenant>[]`, and `ReturnType` instantiates a generic with
 * its CONSTRAINT rather than its default, so that spelling yields `TenantModelContract<object>` and
 * `new MockTenantRepository(...)` then infers `TMeta` as `object`, which does not satisfy the
 * repository contract the container binding is declared with. The siblings compile because they type
 * `bind` structurally with `value: unknown`, which widens the binding instead of naming the meta.
 * This file needs the real `Kernel`, for `addLoader`, so the compiler sees the strong overload and
 * the array says what the builder actually produces.
 */
const wired = (seeded: TenantModelContract<TenantMetadata>[]) => ({
  bind: (kernel: Kernel) => {
    kernel.app.container.bindValue(TENANT_REPOSITORY, new MockTenantRepository(seeded))
    kernel.addLoader(new ListLoader([InnerOk, InnerFails]))
  },
})

const twoTenants = () => [
  buildTestTenant({ id: TENANT_A, name: 'Alpha', status: 'active' }),
  buildTestTenant({ id: TENANT_B, name: 'Beta', status: 'suspended' }),
]

test.group('tenant:exec opens one platform session for the whole sweep', (group) => {
  group.each.setup(() => {
    inner.ran = []
    __resetConfigForTests()
    booted()
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    return () => {
      __configureTenancyForTests({})
      __resetPlatformSessionLedger()
      __resetPlatformAuditWriter()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('the session asks for exactly one grant and the platform maximum horizon', async ({
    assert,
  }) => {
    // Both of these are the command's own written decisions and nothing read them until now. The
    // horizon matters because the alternative it rejected, a fresh horizon per tenant, is what the
    // code it replaced did, so a long sweep could never expire.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    await runCommand(TenantExec, ['spec:ok', '--dry-run'], wired(twoTenants()))

    const session = only(stub.opened, 'opened session')
    assert.deepEqual([...session.requested], ['tenant:enter'])
    assert.deepEqual(session.system, { entry: 'command', name: 'tenant-exec' })

    // THE HORIZON IS A BAND AND NOT A NUMBER, and the reason is in the mint rather than in this
    // case. `horizonFor` builds an absolute expiry from `Date.now()` and then converts it back to a
    // duration by subtracting a SECOND `Date.now()`, so the figure handed to the ledger is the
    // maximum less whatever milliseconds passed between the two reads. Asserting equality passed
    // twice here and then failed at 3599999, which is the flake this band removes. It is harmless in
    // production, because the ledger caps the horizon again in SQL and the mint reads the row back
    // rather than trusting this number, and it is worth stating because the value looks exact.
    //
    // The band is still tight enough to be a real assertion: the alternative the command rejected is
    // the five-minute default, which is two orders of magnitude away.
    assert.isAtMost(session.horizonMs, MAX_PLATFORM_SESSION_HORIZON_MS)
    assert.isAbove(session.horizonMs, MAX_PLATFORM_SESSION_HORIZON_MS - 50)
  })

  test('a dry run opens the session anyway and enters no tenant', async ({ assert }) => {
    // Deliberate, and the reason is in the command: an operator whose roster row lacks
    // `tenant:enter` finds out from a dry run rather than from the first real sweep.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(TenantExec, ['spec:ok', '--dry-run'], wired(twoTenants()))

    assert.lengthOf(stub.opened, 1, 'the session is opened')
    assert.deepEqual(inner.ran, [], 'and the inner command never ran')
    assert.isTrue(logged(run.logs, '[dry-run]'))
    assert.isTrue(logged(run.logs, '2 succeeded, 0 failed, 2 visited'))
    assert.deepEqual(enteredRows(rows), [], 'no tenant was entered')
  })

  test('the reason carries the inner command and its forwarded arguments verbatim', async ({
    assert,
  }) => {
    // The ledger line is the only review a system session gets, so what it records has to name the
    // code that ran and not merely the command that opened it.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    await runCommand(TenantExec, ['spec:ok', 'users', '--dry-run'], wired(twoTenants()))

    assert.equal(only(stub.opened, 'opened session').reason, 'node ace tenant:exec spec:ok users')
  })
})

/**
 * The two selection paths, which are different code reached by the presence of one flag.
 *
 * `--tenant` goes through `repo.whereIn` and then filters by status IN MEMORY; no flag goes through
 * `repo.each`, which is given the statuses and applies them in the QUERY. The results agree here and
 * the asymmetry is still worth pinning, because the in-memory arm can only narrow what `whereIn`
 * returned and `whereIn` takes no statuses, so the two arms answer the same question through
 * different numbers of rows.
 */
test.group('tenant:exec selection', (group) => {
  group.each.setup(() => {
    inner.ran = []
    __resetConfigForTests()
    booted()
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    return () => {
      __configureTenancyForTests({})
      __resetPlatformSessionLedger()
      __resetPlatformAuditWriter()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('with no flag it walks the whole population and enters every tenant', async ({ assert }) => {
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(TenantExec, ['spec:ok'], wired(twoTenants()))

    assert.deepEqual(inner.ran, ['spec:ok', 'spec:ok'], 'the inner command ran once per tenant')
    assert.lengthOf(enteredRows(rows), 2, 'and each entry is its own audit row')
    assert.deepEqual(
      enteredRows(rows).map((row) => row.tenantId),
      [TENANT_A, TENANT_B],
      'each row names the tenant it entered, which is what puts it in that tenant trail'
    )
    assert.isTrue(logged(run.logs, '2 succeeded, 0 failed, 2 visited'))
  })

  test('--status restricts the whole-population walk through the query', async ({ assert }) => {
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(TenantExec, ['spec:ok', '--status=active'], wired(twoTenants()))

    assert.deepEqual(
      enteredRows(rows).map((row) => row.tenantId),
      [TENANT_A],
      'the suspended tenant was never asked for'
    )
    assert.isTrue(logged(run.logs, '1 succeeded, 0 failed, 1 visited'))
  })

  test('--tenant REPEATED names its targets, and --status then narrows them in memory', async ({
    assert,
  }) => {
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:ok', `--tenant=${TENANT_A}`, `--tenant=${TENANT_B}`, '--status=suspended'],
      wired(twoTenants())
    )

    assert.deepEqual(
      enteredRows(rows).map((row) => row.tenantId),
      [TENANT_B],
      'the status filter is applied after the lookup and still decides'
    )
    assert.isTrue(logged(run.logs, '1 succeeded, 0 failed, 1 visited'))
  })

  test('a COMMA list in --tenant targets both of the tenants it names', async ({ assert }) => {
    // THE WITNESS FOR A SHIPPED DEFECT REPAIRED ON 2026-12-11, and it is the spelling the command's
    // own help text recommends: "--tenant=<id>  repeat or pass a comma list to target specific
    // tenants". `@flags.array` does not split on commas, so `tenantsIds` used to be the single
    // string "a,b" and `repo.whereIn` of that matched no tenant.
    //
    // WHAT MADE IT R6 RATHER THAN A WRONG FLAG, which is why the repair was worth eight files. The
    // run was a SUCCESS: it exited 0 and reported "0 succeeded, 0 failed, 0 visited", which reads
    // exactly like a correct sweep of a fleet in which no tenant matched. A selection that was
    // never parsed and a fleet with nothing to select gave the same answer, so an operator who
    // typed the documented form was told their filter did not apply rather than that it was not
    // understood.
    //
    // The blast radius was measured and not guessed: TWELVE commands declare this array flag and
    // EIGHT handed the array straight to a repository lookup with no split. `tenant:exec` was the
    // only one of the twelve whose help text promised the comma form, so the two defensible
    // repairs were one file of prose or eight of behaviour, and the user took the eight on
    // 2026-12-11 on the measurement that the old behaviour targets NOTHING and therefore no working
    // flow can depend on it. Reverting the split in this file kills this case and leaves the
    // repeated-flag case below green, which is what gives it a subject.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:ok', `--tenant=${TENANT_A},${TENANT_B}`],
      wired(twoTenants())
    )

    assert.deepEqual(
      enteredRows(rows).map((row) => row.tenantId),
      [TENANT_A, TENANT_B],
      'both named tenants were entered from one comma-separated value'
    )
    assert.deepEqual(inner.ran, ['spec:ok', 'spec:ok'])
    assert.isTrue(logged(run.logs, '2 succeeded, 0 failed, 2 visited'))
  })

  test('a comma list with a trailing separator drops the empty id rather than looking one up', async ({
    assert,
  }) => {
    // The half of the repair a split alone does not give. `"a,".split(",")` yields an empty string,
    // and an empty tenant id is a lookup for a tenant that cannot exist, so it is filtered out. A
    // trailing comma is what a shell leaves behind often enough to be worth the assertion.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:ok', `--tenant=${TENANT_A},`],
      wired(twoTenants())
    )

    assert.deepEqual(
      enteredRows(rows).map((row) => row.tenantId),
      [TENANT_A]
    )
    assert.isTrue(logged(run.logs, '1 succeeded, 0 failed, 1 visited'))
  })

  test('--status splits a comma list too, which it did before the --tenant repair', async ({
    assert,
  }) => {
    // Kept because it is what the repair was argued FROM: `#parseStatuses` has always split commas
    // by hand, so the two array flags on this one class disagreed about their own format, and that
    // asymmetry inside a single file was the strongest evidence that the promise was meant.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    await runCommand(TenantExec, ['spec:ok', '--status=active,suspended'], wired(twoTenants()))

    assert.lengthOf(
      enteredRows(rows),
      2,
      'both statuses were understood from one comma-separated value'
    )
  })

  test('--limit stops the sweep and the tenants past it are never entered', async ({ assert }) => {
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(TenantExec, ['spec:ok', '--limit=1'], wired(twoTenants()))

    assert.lengthOf(enteredRows(rows), 1)
    assert.isTrue(logged(run.logs, '1 succeeded, 0 failed, 1 visited'))
  })

  test('a NEGATIVE --limit means no limit, which no flag description says', async ({ assert }) => {
    // `#hitLimit` reads `this.limit >= 0` before comparing, so a negative value disables the check
    // rather than stopping at once or being refused. An operator who types `--limit=-1` expecting
    // "one from the end" sweeps the whole fleet, and the flag's own description promises only that
    // it stops after N. This is the absence-as-value shape the package is written against, held
    // here because the arithmetic is the only place it is stated.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(TenantExec, ['spec:ok', '--limit=-1'], wired(twoTenants()))

    assert.lengthOf(enteredRows(rows), 2, 'every tenant was entered')
    assert.isTrue(logged(run.logs, '2 succeeded, 0 failed, 2 visited'))
  })
})

/**
 * What the sweep does when something goes wrong, which is where its one real defect lives.
 *
 * Every failure inside `handle` is caught by one `catch` and reported as `<tenant> cross <message>`,
 * so three failures that are not alike read identically: the inner command exited non-zero, the
 * AUTHORITY ran out, and the inner command does not exist. The first is this command's business and
 * the other two are not, and the cases below hold the difference by reading what actually happened
 * rather than the line that was printed.
 */
test.group('tenant:exec error handling', (group) => {
  group.each.setup(() => {
    inner.ran = []
    __resetConfigForTests()
    booted()
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    return () => {
      __configureTenancyForTests({})
      __resetPlatformSessionLedger()
      __resetPlatformAuditWriter()
      __resetConfigForTests()
    }
  })
  group.teardown(() => disposeAceKernels())

  test('a clean sweep reports 0, because ace normalises it below the harness', async ({
    assert,
  }) => {
    // THIS CASE EXISTS BECAUSE IT FAILED FIRST, and what it refuted is a claim in the harness this
    // repository landed yesterday. `ace_harness.ts` said that `exitCode` comes back "as written by
    // the command rather than normalised", so "a command that never touches it leaves `undefined`"
    // and folding that into 0 "would erase the difference between succeeded and said nothing".
    //
    // The harness does not normalise and the FRAMEWORK already did: `BaseCommand.exec` runs
    // `this.exitCode = this.exitCode ?? 0` on the success path and `?? 1` on the throwing one, so
    // every command has a number before the harness reads the field. The distinction the docblock
    // says it keeps was collapsed one layer below it, which makes `undefined` unreachable through
    // `runCommand` and the union in `CommandRun` an absence that cannot occur. `tenant:exec` itself
    // only ever writes 1, so without ace's line a clean run really would have been `undefined`.
    //
    // The docblock is corrected in the same commit and this case is what holds the correction.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    const run = await runCommand(TenantExec, ['spec:ok'], wired(twoTenants()))

    assert.equal(run.exitCode, 0, 'ace wrote the 0 that the command never wrote')
  })

  test('one failing tenant aborts the sweep, says so, and exits 1', async ({ assert }) => {
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    const run = await runCommand(TenantExec, ['spec:fails'], wired(twoTenants()))

    assert.equal(run.exitCode, 1)
    assert.deepEqual(inner.ran, ['spec:fails'], 'the second tenant was never reached')
    assert.isTrue(logged(run.logs, 'exit code 7'))
    assert.isTrue(logged(run.logs, 'aborted on first failure'))
  })

  test('--continue-on-error walks past the failure and still exits 1', async ({ assert }) => {
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:fails', '--continue-on-error'],
      wired(twoTenants())
    )

    assert.equal(run.exitCode, 1)
    assert.deepEqual(inner.ran, ['spec:fails', 'spec:fails'], 'both tenants were attempted')
    assert.isTrue(logged(run.logs, '0 succeeded, 2 failed, 2 visited'))
    assert.isFalse(logged(run.logs, 'aborted on first failure'))
  })

  test('a session granted nothing reports an AUTHORITY refusal as the tenants failing', async ({
    assert,
  }) => {
    // THE FINDING, AND IT IS THE R4 SHAPE RATHER THAN A MISSING CHECK, which is why it is worth a
    // case. A roster that does not carry `tenant:enter` does not refuse the session:
    // `runAsPlatform` writes a `refused` row naming `roster-missing` and the grants WITHHELD, and
    // then mints the session with the intersection anyway, deliberately and with its reasoning in
    // place. So the truth is resolved, recorded and sitting in the trail, and the one surface the
    // operator is looking at says two tenants failed. Nothing reads the row.
    //
    // The cost is not cosmetic. `enterTenant` refuses per tenant, so under `--continue-on-error`
    // the sweep re-attempts a refusal once per tenant in the fleet, and the condition it is
    // re-attempting was settled before the first tenant was read.
    const stub = ledgerStub({ granted: [] })
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:ok', '--continue-on-error'],
      wired(twoTenants())
    )

    assert.deepEqual(inner.ran, [], 'nothing ran, because the authority was never there')
    assert.deepEqual(enteredRows(rows), [], 'and no tenant was entered')
    assert.equal(run.exitCode, 1)
    assert.isTrue(
      logged(run.logs, '0 succeeded, 2 failed, 2 visited'),
      'reported as two tenant failures rather than as one refusal'
    )
    // The half that makes it R4 and not an absence: the accurate account exists.
    assert.lengthOf(
      rows.filter((row) => row.action === 'isthmus:audit:platform:refused'),
      1,
      'the trail says roster-missing while the console says the tenants failed'
    )
  })

  test('an EXPIRED session is reported the same way, once per remaining tenant', async ({
    assert,
  }) => {
    // The second half of the same shape, and the worse one. The session's horizon is what the ledger
    // answered, so a ledger that hands back an expiry already in the past makes every entry refuse
    // with `session-expired`. That is not a tenant failing either, and it is the one condition the
    // sweep could usefully act on, since no later tenant can succeed once the hour is gone.
    const stub = ledgerStub({ expiresAt: () => Date.now() - 1 })
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:ok', '--continue-on-error'],
      wired(twoTenants())
    )

    assert.deepEqual(inner.ran, [])
    assert.deepEqual(enteredRows(rows), [])
    assert.equal(run.exitCode, 1)
    assert.isTrue(logged(run.logs, '0 succeeded, 2 failed, 2 visited'))
  })

  test('the session closes as SETTLED even when every tenant failed', async ({ assert }) => {
    // `runAsPlatform` settles on how `fn` returned, and the sweep returns normally after writing
    // `exitCode`, so a run in which nothing succeeded closes with the same cause as a clean one. It
    // is defensible, since the sweep did complete, and it means the ledger's close cause is not a
    // place to look for whether the work happened. Written down because it is the kind of thing a
    // reader assumes the other way round.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:fails', '--continue-on-error'],
      wired(twoTenants())
    )

    assert.equal(run.exitCode, 1)
    assert.equal(only(stub.closed, 'close').cause, 'settled')
  })

  test('an inner command that does not exist reports one failure per tenant', async ({
    assert,
  }) => {
    // The third face of the same `catch`, and the cheapest to meet by accident: a typo in the
    // command name is a property of the invocation, known before the fleet is read, and it arrives
    // as one error line per tenant. On a fleet of a thousand that is a thousand lines, none of which
    // says that no such command exists.
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    const rows = auditSink()

    const run = await runCommand(
      TenantExec,
      ['spec:nosuch', '--continue-on-error'],
      wired(twoTenants())
    )

    assert.equal(run.exitCode, 1)
    assert.lengthOf(enteredRows(rows), 2, 'both tenants were entered before the command was sought')
    assert.isTrue(logged(run.logs, '0 succeeded, 2 failed, 2 visited'))
  })
})
