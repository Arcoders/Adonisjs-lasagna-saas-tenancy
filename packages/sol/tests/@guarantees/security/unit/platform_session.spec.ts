import { test } from '@japa/runner'
import type { HttpContext } from '@adonisjs/core/http'
import PlatformEntryRefusedException from '../../../../src/exceptions/platform_entry_refused_exception.js'
import PlatformSessionRefusedException from '../../../../src/exceptions/platform_session_refused_exception.js'
import TenantLifecycleRefusedException from '../../../../src/exceptions/tenant_lifecycle_refused_exception.js'
import { setConfig } from '../../../../src/config.js'
import { __resetConfigForTests } from '../../../../src/testing/config_reset.js'
import {
  __resetPlatformSessionLedger,
  __setPlatformSessionLedgerForTests,
  assertPlatformSessionOpen,
  runAsPlatform,
} from '../../../../src/scope/platform_session.js'
import { admitTenantScope } from '../../../../src/scope/active_tenant_scope.js'
import { tenancy } from '../../../../src/tenancy.js'
import { __configureTenancyForTests } from '../../../../src/boot/tenancy_seam.js'
import BootstrapperRegistry from '../../../../src/scope/bootstrapper_registry.js'
import TenantLogContext from '../../../../src/observability/tenant_log_context.js'
import {
  __mintOperatorRequestForTests,
  __resetOperatorRequestRegistry,
  operatorRequestOf,
} from '../../../../src/http/operator_request.js'
import {
  __resetPlatformAuditWriter,
  __setPlatformAuditWriterForTests,
} from '../../../../src/audit/unpublished/platform_audit_writer.js'
import { MAX_PLATFORM_SESSION_HORIZON_MS } from '../../../../src/scope/horizon.js'
import type { PlatformSessionLedger } from '../../../../src/scope/platform_session.js'
import type { MultitenancyConfig } from '../../../../src/types/config.js'
import type { TenantModelContract } from '../../../../src/types/contracts.js'
import type { PlatformGrant } from '../../../../src/types/platform_grants.js'
import type { OperatorRequest, PlatformSession } from '../../../../src/types/platform_session.js'

/**
 * SCP-05's runtime half in wave 3: a platform session sol mints, the host attributes and authorizes,
 * and a horizon bounds.
 *
 * THE MUTANT THIS FILE IS WRITTEN AROUND IS NOT ONE THIS FILE IMAGINES. `08-scope.md`'s altitude
 * field measures it in the old tree: `packages/admin` resolves its actor per route for mutations,
 * records NOTHING for the twelve handlers that return a tenant's data or state, and writes
 * `actorId: null` for a mutation when no resolver is wired (**Observed**,
 * `_evidence/review-2026-09-16/old-tree/RESULT.md`, sections 1 and 2). Section 5's red-first case is
 * that state stated in its own vocabulary, and every test below is what replaces it: there is no path
 * to a cross-tenant read that does not first write a row naming who, with what authority, and until
 * when.
 *
 * WHY IT DRIVES `runAsPlatform` AND NOT THE PIECES. A spec that called the authorizer and the ledger
 * itself would pass with the mint's own ordering deleted, which is the shape `00-foundation.md` calls
 * a guard nobody has watched fail: the control has a spec, the spec fails when the control is
 * removed, and nothing in production enters the state the control reads. Every case here goes through
 * the one published door, so the ORDER of resolve, authorize, record, run is under test and not just
 * its parts.
 *
 * WHAT IT DOES NOT WITNESS, AND THE ORDERING IS THE REASON, in the same shape
 * `scoped_transaction.spec.ts` carries. Four things SCP-05's Guard field names are a wave away and
 * are not weakly asserted here instead:
 *
 *   - THE ENGINE HALF. The ledger's `SECURITY DEFINER` functions, the roster's intersection, the
 *     no-privilege end state and the expiry refused mid-flight are `platform_session_engine.spec.ts`
 *     in the fault-injection tier, which section 4 places in wave 4 because what it exercises is
 *     ISO-13 reading the ledger. The ledger here is a stand-in behind the module seam, so what these
 *     cases witness is the MINT's contract with a ledger and never the SQL. The engine claims that
 *     have been run were run by the review (`_evidence/review-2026-09-16/engine/RESULT.txt`) against
 *     PostgreSQL 17.3, not by this file.
 *   - THE TWO PLATFORM MINTS. `session.readTransaction` and `session.unattributedTransaction` are
 *     ISO-13's and land in wave 4 with SCP-04's adapter branch that admits their brands. So nothing
 *     here opens a transaction, and `scoped_transaction.spec.ts`'s two RECORDED LIMIT tests stay
 *     green on purpose: a backoffice client with no tenant scope is still refused in this tree,
 *     because nothing in this package can yet produce the value the widening would admit.
 *   - THE REQUEST PATH AND THE ADAPTER. `enterTenant` landed in this wave's second commit with the
 *     `ActiveTenantScope` member it sets, and its cases are at the end of this file; what is NOT
 *     here is either of its two readers in situ. The widened `seal.tenant_context` and the adapter's
 *     per-statement check are driven through the adapter and the resolver themselves, in
 *     `isolation/unit/platform_tenant_entry.spec.ts`, because what they are about is a request and a
 *     statement rather than a session. The cases below hold the question the adapter asks; that file
 *     holds the adapter asking it.
 *
 * THE COMPILE-FAILURE HALF IS A SEPARATE FILE, as it is for LIF-02 and SCP-04:
 * `platform_session_types.spec.ts` in the contracts tier carries the brands, the exclusive source
 * union and the grant vocabulary as type mutants, because a type error is not something a runtime
 * assertion can observe.
 */

/**
 * The element at `i`, or a failure naming the length.
 *
 * It is a reader and not a `!`, and that is not style. This package's abi-rigor pass of 2026-10-31
 * removed thirty non-null assertions from the satellite ABI as TYPE DESIGN, on the measurement that an
 * assertion states a property the compiler then stops checking; a spec that reached for one here would
 * be putting back the construct that pass took out. It also fails better: "no element 0; length 0" is
 * the assertion a reader wants when a row they expected was never written.
 */
function at<T>(values: readonly T[], i: number): T {
  const value = values[i]
  if (value === undefined) throw new Error(`no element ${i}; length is ${values.length}`)
  return value
}

/** The result of a `find`, or a failure naming what was looked for. */
function found<T>(value: T | undefined, what: string): T {
  if (value === undefined) throw new Error(`expected ${what} and there was none`)
  return value
}

/**
 * The error a promise rejected with, so a case can read the refusal's CLOSED VOCABULARY instead of
 * matching its message.
 *
 * The cases above use `assert.rejects(fn, /regex/)` and the ones below do not, which is a difference
 * worth one paragraph. A message is prose and the `refusal` member is a member of a closed set, and
 * this repository has now paid three times for a text match standing in for a reader: most recently
 * in SCP-04's own spec, where `SCOPED_TRANSACTION` matched inside the string
 * `'E_SCOPED_TRANSACTION_MISMATCH'` because `_` is a word character. A case that asserts
 * `refusal === 'session-closed'` cannot pass because the sentence happened to contain the word.
 */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise
  } catch (error) {
    return error
  }
  throw new Error('expected a rejection and the promise resolved')
}

/** The refusal member, read off a value the case has already asserted the type of. */
function asEntryRefusal(error: unknown): PlatformEntryRefusedException {
  if (!(error instanceof PlatformEntryRefusedException)) {
    throw new Error(`expected a PlatformEntryRefusedException and got ${String(error)}`)
  }
  return error
}

const TENANT_ID = '11111111-1111-4111-8111-111111111111'

/**
 * A tenant row, as LIF-02's classifier reads one: the id, the status and the soft-delete axis.
 *
 * It is a cast and not a Lucid model for the reason every other spec in this tree casts one: the
 * classifier reads three fields, and building a real model would need a connection this tier does
 * not have.
 */
function tenantModel(overrides: { status?: string; isDeleted?: boolean } = {}) {
  return {
    id: TENANT_ID,
    name: 'Tenant One',
    status: overrides.status ?? 'active',
    isDeleted: overrides.isDeleted ?? false,
  } as unknown as TenantModelContract
}

const OPERATOR_GRANTS = ['shared-plane:read', 'audit:read'] as const

/**
 * A context, as the registry reads one: by IDENTITY and never by its contents.
 *
 * It is an empty object because that is all the registry needs, and that is itself the point worth
 * recording. The `WeakMap` keys on the object, so a context with no properties is as good a key as a
 * real one, and a fabricated token carrying every property of a real request is still not a key. The
 * mechanism is provenance and not shape.
 */
const context = () => ({}) as unknown as HttpContext

/**
 * A ledger that records in memory and answers what it was asked for.
 *
 * THE DEFAULT ANSWERS THE FULL REQUESTED SET, so a case that wants to see the roster narrow a session
 * says so by overriding `granted`. The alternative, a stand-in that narrowed by default, would make
 * every unrelated case depend on the roster's behaviour.
 */
function ledgerStub(
  overrides: {
    granted?: readonly PlatformGrant[]
    expiresAt?: number
    openThrows?: Error
    closeThrows?: Error
    isOpenThrows?: Error
  } = {}
) {
  const opens: Array<Parameters<PlatformSessionLedger['open']>[0]> = []
  const closes: Array<Parameters<PlatformSessionLedger['close']>[0]> = []
  const asked: string[] = []
  // What `sol:platform:revoke` does from another process, which is the case the per-statement check
  // exists for and the one no in-process flag can see. A test calls `revoke()` and the session
  // object knows nothing about it, exactly as a serving process knows nothing about the owner's
  // command.
  const revoked = new Set<string>()

  const ledger: PlatformSessionLedger = {
    async open(args) {
      if (overrides.openThrows) throw overrides.openThrows
      opens.push(args)
      return {
        granted: overrides.granted ?? args.requested,
        expiresAt: overrides.expiresAt ?? Date.now() + args.horizonMs,
      }
    },
    async close(args) {
      if (overrides.closeThrows) throw overrides.closeThrows
      closes.push(args)
    },
    async isOpen(args) {
      if (overrides.isOpenThrows) throw overrides.isOpenThrows
      asked.push(args.id)
      return !revoked.has(args.id)
    },
  }

  return { ledger, opens, closes, asked, revoke: (id: string) => revoked.add(id) }
}

/** Every audit row the run wrote, in order, as `{ action, actorType, actorId, metadata }`. */
function auditSink() {
  const rows: Array<{
    action: string
    actorType: string
    actorId: string | null
    tenantId: string | null
    metadata: Record<string, unknown>
  }> = []
  __setPlatformAuditWriterForTests(async (row) => {
    rows.push(row)
  })
  return rows
}

/** The host's `platform` block, seeded through the real `setConfig` so the resolver runs for real. */
function host(platform: MultitenancyConfig['platform']): void {
  setConfig(
    {
      centralConnectionName: 'central',
      backofficeConnectionName: 'backoffice',
      backofficeSchemaName: 'backoffice',
      ...(platform ? { platform } : {}),
    } as MultitenancyConfig,
    { inProduction: false }
  )
}

/** An authorizer that grants exactly what it is given, which is the posture the null mutants use. */
const grantsAll: NonNullable<NonNullable<MultitenancyConfig['platform']>['authorize']> = ({
  grants,
}) => ({ kind: 'granted', grants: [...grants] })

/** A resolver that always answers with one operator. */
const resolvesTo =
  (id: string): NonNullable<NonNullable<MultitenancyConfig['platform']>['resolveOperator']> =>
  () => ({
    kind: 'operator',
    id,
  })

test.group('SCP-05 the platform session', (group) => {
  group.each.setup(() => {
    __resetConfigForTests()
    __resetOperatorRequestRegistry()
    // `enterTenant` binds a real `AsyncLocalStorage` store and runs the bootstrapper lifecycle, so
    // the two singletons behind that are injected rather than resolved from a container this tier
    // does not boot. It is the same seam `scoped_transaction.spec.ts` uses for the log context, with
    // the registry beside it because the bind path runs both.
    __configureTenancyForTests({
      logCtx: new TenantLogContext(),
      registry: new BootstrapperRegistry(),
    })
    return () => {
      __resetPlatformSessionLedger()
      __resetPlatformAuditWriter()
      __resetConfigForTests()
      __resetOperatorRequestRegistry()
      __configureTenancyForTests({})
    }
  })

  // ---------------------------------------------------------------------------------------------
  // The request registry: the half of the request brand a cast cannot fabricate.
  // ---------------------------------------------------------------------------------------------

  test('a context sol never dispatched answers not-dispatched', ({ assert }) => {
    assert.equal(operatorRequestOf(context()).kind, 'not-dispatched')
  })

  test('a context sol dispatched answers with its token, and the same token twice', ({
    assert,
  }) => {
    const ctx = context()
    const first = __mintOperatorRequestForTests(ctx)

    const lookup = operatorRequestOf(ctx)
    assert.equal(lookup.kind, 'dispatched')
    // One token per request. A middleware stack that reaches the mint twice must not produce two
    // tokens naming one request, because then one request could open two sessions it did not mean to.
    assert.strictEqual(lookup.kind === 'dispatched' ? lookup.request : undefined, first)
  })

  test('a FABRICATED token is refused at the mint, which is what a double cast reaches', async ({
    assert,
  }) => {
    // The type system cannot refuse `{} as unknown as OperatorRequest` and nothing in TypeScript can,
    // which SCP-05's fourth honest limit says in those words. What refuses it is that the object was
    // never a key in the registry, so this case is the one that makes the brand's runtime half real
    // rather than asserted.
    host({ resolveOperator: resolvesTo('ops-1'), authorize: grantsAll })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()

    const forged = {} as unknown as OperatorRequest

    await assert.rejects(
      () =>
        runAsPlatform(
          { operator: { request: forged } },
          { grants: ['audit:read'], reason: 'incident 1' },
          async () => 'never'
        ),
      /not dispatched by sol/
    )

    assert.equal(rows.length, 1)
    assert.equal(at(rows, 0).metadata.refusal, 'not-dispatched')
  })

  // ---------------------------------------------------------------------------------------------
  // The two host hooks, and what a missing one costs.
  // ---------------------------------------------------------------------------------------------

  // @sol-invariant SCP-05 spec
  // The three hook postures section 5 names first: no authorizer, no resolver, and an anonymous
  // resolution. Each one is a refusal with no acknowledgement flag, which is section 7’s decision 5.
  test('an operator session with no platform.authorize is refused NAMING the hook', async ({
    assert,
  }) => {
    // Section 7's decision 5: the authorizer is required and there is no acknowledgement flag,
    // because there is no weaker posture to choose in writing. The refusal names the hook because
    // that is the one thing the operator reading it can act on.
    host({ resolveOperator: resolvesTo('ops-1') })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()
    const ctx = context()
    const request = __mintOperatorRequestForTests(ctx)

    await assert.rejects(
      () =>
        runAsPlatform(
          { operator: { request } },
          { grants: ['audit:read'], reason: 'incident 1' },
          async () => 'never'
        ),
      /platform\.authorize/
    )

    assert.equal(at(rows, 0).metadata.refusal, 'missing-hook')
    // The row names the operator the resolver DID answer with, so a refusal for want of an authorizer
    // still says who was asking.
    assert.equal(at(rows, 0).actorId, 'ops-1')
  })

  test('an operator session with no platform.resolveOperator is refused naming that hook', async ({
    assert,
  }) => {
    host({ authorize: grantsAll })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()
    const request = __mintOperatorRequestForTests(context())

    await assert.rejects(
      () =>
        runAsPlatform(
          { operator: { request } },
          { grants: ['audit:read'], reason: 'incident 1' },
          async () => 'never'
        ),
      /platform\.resolveOperator/
    )

    assert.equal(at(rows, 0).metadata.refusal, 'missing-hook')
    // Nobody was resolved, so the row names the anonymous principal rather than inventing one.
    assert.equal(at(rows, 0).actorId, null)
  })

  test('an anonymous resolution is refused, because there is nobody to attribute to', async ({
    assert,
  }) => {
    host({ resolveOperator: () => ({ kind: 'anonymous' }), authorize: grantsAll })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()
    const request = __mintOperatorRequestForTests(context())

    await assert.rejects(
      () =>
        runAsPlatform(
          { operator: { request } },
          { grants: ['audit:read'], reason: 'incident 1' },
          async () => 'never'
        ),
      PlatformSessionRefusedException
    )

    assert.equal(at(rows, 0).metadata.refusal, 'anonymous')
  })
  // @sol-invariant-end SCP-05

  test("the authorizer's refusal carries its own why into the row and the exception", async ({
    assert,
  }) => {
    host({
      resolveOperator: resolvesTo('ops-1'),
      authorize: () => ({ kind: 'refused', why: 'not on call' }),
    })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()
    const request = __mintOperatorRequestForTests(context())

    await assert.rejects(
      () =>
        runAsPlatform(
          { operator: { request } },
          { grants: ['audit:read'], reason: 'incident 1' },
          async () => 'never'
        ),
      /not on call/
    )

    assert.equal(at(rows, 0).metadata.refusal, 'authorizer-refused')
    assert.equal(at(rows, 0).metadata.why, 'not on call')
  })

  test('sol asks the host with the context the TOKEN was minted for, never one a caller passes', async ({
    assert,
  }) => {
    // The first of the four places SCP-05 corrects the validated report's spelling. The old tree
    // states the rule in a comment (`admin_actor.ts:6-12`) and enforces it nowhere; this case is the
    // enforcement, and it is the reason `runAsPlatform` takes a token instead of a context.
    const asked: unknown[] = []
    const ctx = context()
    host({
      resolveOperator: (seen) => {
        asked.push(seen)
        return { kind: 'operator', id: 'ops-1' }
      },
      authorize: grantsAll,
    })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()
    const request = __mintOperatorRequestForTests(ctx)

    await runAsPlatform(
      { operator: { request } },
      { grants: ['audit:read'], reason: 'incident 1' },
      async () => 'ok'
    )

    assert.lengthOf(asked, 1)
    assert.strictEqual(at(asked, 0), ctx)
  })

  // ---------------------------------------------------------------------------------------------
  // The intersection rule.
  // ---------------------------------------------------------------------------------------------

  test('the session carries only the grants both asked for AND returned', async ({ assert }) => {
    host({
      resolveOperator: resolvesTo('ops-1'),
      // A grant the caller did not ask for, which SCP-05's Mutant field names: an authorizer that
      // answers with a principal's whole entitlement must not widen the session to it.
      authorize: () => ({
        kind: 'granted',
        grants: ['shared-plane:read', 'tenant:enter', 'shared-plane:write-unattributed'],
      }),
    })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()
    const request = __mintOperatorRequestForTests(context())

    const grants = await runAsPlatform(
      { operator: { request } },
      { grants: ['shared-plane:read', 'audit:read'], reason: 'incident 1' },
      async (session) => session.grants
    )

    assert.deepEqual([...grants], ['shared-plane:read'])
  })

  test('NULL MUTANT: an authorizer that grants a subset yields exactly that subset', async ({
    assert,
  }) => {
    host({
      resolveOperator: resolvesTo('ops-1'),
      authorize: () => ({ kind: 'granted', grants: ['audit:read'] }),
    })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()
    const request = __mintOperatorRequestForTests(context())

    const grants = await runAsPlatform(
      { operator: { request } },
      { grants: [...OPERATOR_GRANTS], reason: 'incident 1' },
      async (session) => session.grants
    )

    assert.deepEqual([...grants], ['audit:read'])
  })

  test('an authorizer granting NONE of the asked grants refuses rather than opening an empty session', async ({
    assert,
  }) => {
    // An empty intersection is a refusal and not a narrow session: a session carrying nothing cannot
    // do anything, and its ledger row would record an authority that was never granted, which reads
    // as a successful authorization to anyone auditing it later.
    host({
      resolveOperator: resolvesTo('ops-1'),
      authorize: () => ({ kind: 'granted', grants: ['tenant:enter'] }),
    })
    const { ledger, opens } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    auditSink()
    const request = __mintOperatorRequestForTests(context())

    await assert.rejects(
      () =>
        runAsPlatform(
          { operator: { request } },
          { grants: ['audit:read'], reason: 'incident 1' },
          async () => 'never'
        ),
      PlatformSessionRefusedException
    )

    assert.lengthOf(opens, 0)
  })

  test('the roster withholding a grant opens with the intersection and records BOTH sets', async ({
    assert,
  }) => {
    // The hardening pass's closing round took this over dropping silently and over refusing the whole
    // session. The case that settled it: an on-call operator whose roster row carries `audit:read`
    // asks for `audit:read` and `tenant:enter` during an incident, and refusing outright gives them
    // nothing rather than the read they were entitled to.
    host({ resolveOperator: resolvesTo('ops-1'), authorize: grantsAll })
    __setPlatformSessionLedgerForTests(ledgerStub({ granted: ['audit:read'] }).ledger)
    const rows = auditSink()
    const request = __mintOperatorRequestForTests(context())

    const grants = await runAsPlatform(
      { operator: { request } },
      { grants: ['audit:read', 'tenant:enter'], reason: 'incident 1' },
      async (session) => session.grants
    )

    assert.deepEqual([...grants], ['audit:read'])

    const refused = rows.find((r) => r.action.endsWith(':refused'))
    assert.exists(refused, 'the withheld grant is recorded rather than dropped silently')
    assert.deepEqual(found(refused, 'a refused row').metadata.withheld, ['tenant:enter'])

    const opened = rows.find((r) => r.action.endsWith(':opened'))
    assert.deepEqual(found(opened, 'an opened row').metadata.granted, ['audit:read'])
    assert.deepEqual(found(opened, 'an opened row').metadata.requested, [
      'audit:read',
      'tenant:enter',
    ])
  })

  // ---------------------------------------------------------------------------------------------
  // A system source.
  // ---------------------------------------------------------------------------------------------

  test('a system source needs no hooks at all, and its principal is its ledger name', async ({
    assert,
  }) => {
    // Its grants are chosen by the code that opens it, so there is no host decision to ask for; what
    // stands in for the authorizer is the ledger line and the roster. A host that wired nothing can
    // still run sol's own cross-tenant work, which is why the `platform` block is honestly optional.
    host(undefined)
    const { ledger, opens } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    const rows = auditSink()

    const principal = await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'nightly chain verify' },
      async (session) => session.principal
    )

    assert.deepEqual(principal, { kind: 'system', name: 'audit-chain-verify' })
    assert.equal(at(opens, 0).system?.name, 'audit-chain-verify')

    const opened = rows.find((r) => r.action.endsWith(':opened'))
    assert.equal(found(opened, 'an opened row').actorType, 'system')
    assert.equal(found(opened, 'an opened row').actorId, 'audit-chain-verify')
  })

  // ---------------------------------------------------------------------------------------------
  // The ledger row, and what a failure to write it costs.
  // ---------------------------------------------------------------------------------------------

  test('the ledger row is written BEFORE fn runs its first statement', async ({ assert }) => {
    host(undefined)
    const { ledger, opens } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    auditSink()

    let openedWhenFnRan = -1
    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async () => {
        openedWhenFnRan = opens.length
      }
    )

    assert.equal(openedWhenFnRan, 1)
  })

  test('a ledger that will not take the row REFUSES the session and never runs fn', async ({
    assert,
  }) => {
    // Fail-closed, and it is the opposite of the closure posture on purpose: the ledger row is the
    // precondition ISO-13's policy reads, so a session that could exist unwritten is one the engine
    // would refuse in the middle of the caller's work.
    host(undefined)
    __setPlatformSessionLedgerForTests(
      ledgerStub({ openThrows: new Error('no connection') }).ledger
    )
    const rows = auditSink()

    let ran = false
    await assert.rejects(
      () =>
        runAsPlatform(
          { system: { entry: 'tick', name: 'audit-chain-verify' } },
          { grants: ['shared-plane:read'], reason: 'verify' },
          async () => {
            ran = true
          }
        ),
      PlatformSessionRefusedException
    )

    assert.isFalse(ran)
    assert.equal(at(rows, 0).metadata.refusal, 'ledger-unavailable')
  })

  test('the session reads its grants and expiry back from the LEDGER, not from its own arithmetic', async ({
    assert,
  }) => {
    // The open function caps the horizon again in SQL, which is the enforcement that counts because it
    // runs for any caller holding the runtime role (**Observed** [N20]: ten hours becomes one). A mint
    // that trusted its own arithmetic would carry an `expiresAt` the engine disagrees with, and the
    // engine is what refuses.
    const cappedByTheLedger = Date.now() + 60_000
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub({ expiresAt: cappedByTheLedger }).ledger)
    auditSink()

    const expiresAt = await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify', horizonMs: 10 * 60 * 60 * 1000 },
      async (session) => session.expiresAt
    )

    assert.equal(expiresAt, cappedByTheLedger)
  })

  test('a ten-hour horizon is clamped by sol before the ledger ever sees it', async ({
    assert,
  }) => {
    host(undefined)
    const { ledger, opens } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify', horizonMs: 10 * 60 * 60 * 1000 },
      async () => 'ok'
    )

    assert.isAtMost(at(opens, 0).horizonMs, MAX_PLATFORM_SESSION_HORIZON_MS)
  })

  // ---------------------------------------------------------------------------------------------
  // The close, on every way out.
  // ---------------------------------------------------------------------------------------------

  test('the session closes when fn RESOLVES, with the settled cause', async ({ assert }) => {
    host(undefined)
    const { ledger, closes } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async () => 'ok'
    )

    assert.lengthOf(closes, 1)
    assert.equal(at(closes, 0).cause, 'settled')
  })

  test('the session closes when fn THROWS, and the original error is what propagates', async ({
    assert,
  }) => {
    // The review's panel found the first version letting an operator's tenant scope outlive a closed
    // session, which is why the close is in a settle path and not after the call. And the caller's own
    // error has to survive it: a close that replaced the exception would hide the incident inside the
    // mechanism that exists to record it.
    host(undefined)
    const { ledger, closes } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    auditSink()

    await assert.rejects(
      () =>
        runAsPlatform(
          { system: { entry: 'tick', name: 'audit-chain-verify' } },
          { grants: ['shared-plane:read'], reason: 'verify' },
          async () => {
            throw new Error('the sweep blew up')
          }
        ),
      /the sweep blew up/
    )

    assert.lengthOf(closes, 1)
    assert.equal(at(closes, 0).cause, 'threw')
  })

  test('fn may close early, and the settle path does NOT close a second time', async ({
    assert,
  }) => {
    // A close is a state and not an event, so the second call is a no-op. Without that, a `fn` that
    // closed early and then threw would fail inside sol's own settle path.
    host(undefined)
    const { ledger, closes } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async (session) => {
        await session.close('done early')
        await session.close('done early again')
      }
    )

    assert.lengthOf(closes, 1)
    assert.equal(at(closes, 0).cause, 'closed-early')
  })

  test('a close that FAILS does not fail the caller, and says the session stands to its horizon', async ({
    assert,
  }) => {
    // SCP-05's fail posture, and the asymmetry with the open is the right way round: a session that
    // could not be closed expires at its horizon instead of now, which is a bounded over-grant and not
    // an unbounded one. Throwing here would replace the caller's own result with this failure.
    host(undefined)
    __setPlatformSessionLedgerForTests(
      ledgerStub({ closeThrows: new Error('connection lost') }).ledger
    )
    const rows = auditSink()

    const result = await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async () => 'the work still finished'
    )

    assert.equal(result, 'the work still finished')
    const closed = rows.find((r) => r.action.endsWith(':closed'))
    assert.match(String(found(closed, 'a closed row').metadata.reason), /closure row failed/)
    assert.match(String(found(closed, 'a closed row').metadata.reason), /stands until its horizon/)
  })

  // ---------------------------------------------------------------------------------------------
  // What the session does NOT expose.
  // ---------------------------------------------------------------------------------------------

  test('the secret is 64 hex characters and reaches the ledger, and is on no published member', async ({
    assert,
  }) => {
    host(undefined)
    const { ledger, opens } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    auditSink()

    const seen = await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async (session) => ({
        keys: Object.keys(session),
        json: JSON.stringify(session),
        id: session.id,
      })
    )

    assert.match(at(opens, 0).secret, /^[0-9a-f]{64}$/)

    // "Never serializes and never exposes" has to mean this to be worth stating: a `#` field is
    // unreachable by every enumeration, by `JSON.stringify`, and by a spread. The id IS public and is
    // a different value, so nothing an audit row stores opens anything.
    assert.notInclude(seen.keys, 'secret')
    assert.notInclude(seen.json, at(opens, 0).secret)
    assert.notEqual(seen.id, at(opens, 0).secret)
  })

  test('the audit row carries the session ID and never the secret', async ({ assert }) => {
    host(undefined)
    const { ledger, opens } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    const rows = auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async () => 'ok'
    )

    const serialised = JSON.stringify(rows)
    assert.notInclude(serialised, at(opens, 0).secret)
    assert.include(serialised, at(opens, 0).id)
  })

  test("the session's grants are frozen, so a holder cannot widen what it may do", async ({
    assert,
  }) => {
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async (session) => {
        assert.isTrue(Object.isFrozen(session.grants))
        assert.throws(() => {
          ;(session.grants as PlatformGrant[]).push('tenant:enter')
        })
      }
    )
  })

  // ---------------------------------------------------------------------------------------------
  // The audit trail's own posture.
  // ---------------------------------------------------------------------------------------------

  test('every outcome writes under isthmus:audit:platform:<outcome>', async ({ assert }) => {
    // The event names are LITERALS until wave 10 registers `09-isthmus.md`'s `audit.platform_session`
    // row, which SCP-05 says in those words. `emitIsthmusEvent` is not the route: its id is typed off
    // the registry and `isthmusEntry` throws for a name no row declares.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async () => 'ok'
    )

    assert.deepEqual(
      rows.map((r) => r.action),
      ['isthmus:audit:platform:opened', 'isthmus:audit:platform:closed']
    )
  })

  test('a FAILING audit sink does not fail the session, which is WRM-03 posture', async ({
    assert,
  }) => {
    // The opposite of the ledger's posture, and the distinction is the point: the ledger row is what
    // the engine reads and what refuses, and these rows are the trail. A broken audit sink must not
    // turn an authorized cross-tenant read into an incident.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    __setPlatformAuditWriterForTests(async () => {
      throw new Error('the sink is down')
    })

    const result = await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async () => 'ok'
    )

    assert.equal(result, 'ok')
  })

  test('the reason the caller gave reaches the ledger row and the audit row', async ({
    assert,
  }) => {
    host(undefined)
    const { ledger, opens } = ledgerStub()
    __setPlatformSessionLedgerForTests(ledger)
    const rows = auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'incident 4821' },
      async () => 'ok'
    )

    assert.equal(at(opens, 0).reason, 'incident 4821')
    assert.equal(at(rows, 0).metadata.reason, 'incident 4821')
  })

  test('an operator session is attributed to the operator and not to the system', async ({
    assert,
  }) => {
    // The old tree wrote `actorType: 'system'` with no actor id for `unscoped()`'s event, and
    // `actorId: null` for an admin mutation with no resolver wired. There is no path here that reaches
    // a row with no principal, because the mint refuses before it writes one.
    host({ resolveOperator: resolvesTo('ops-7'), authorize: grantsAll })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()
    const request = __mintOperatorRequestForTests(context())

    await runAsPlatform(
      { operator: { request } },
      { grants: ['audit:read'], reason: 'incident 4821' },
      async () => 'ok'
    )

    assert.equal(at(rows, 0).actorType, 'admin')
    assert.equal(at(rows, 0).actorId, 'ops-7')
  })

  test('no platform row names a tenant, because a platform session belongs to none', async ({
    assert,
  }) => {
    // `tenant-entered` is the one outcome whose row names a tenant, and its writer is `enterTenant`.
    // This run enters none, so every row it writes is tenant-less, and the case below that reads the
    // entry row is the other half of the same claim.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()

    await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['shared-plane:read'], reason: 'verify' },
      async () => 'ok'
    )

    for (const row of rows) assert.isNull(row.tenantId)
  })

  // ---------------------------------------------------------------------------------------------
  // `enterTenant`: the one door a platform principal reaches a tenant's data through.
  // ---------------------------------------------------------------------------------------------

  test('enterTenant without tenant:enter is refused, and nothing is entered', async ({
    assert,
  }) => {
    // SCP-05's Mutant field: "Call `session.enterTenant` without `tenant:enter`: typed refusal". The
    // grant check is HERE and not at the LIF-02 door, which is why `tenancy.run` takes no actor: the
    // mint sets whatever actor it is handed, so this method is the only route to a platform one.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()
    let ran = false

    const error = await rejection(
      runAsPlatform(
        { system: { entry: 'tick', name: 'audit-chain-verify' } },
        { grants: ['shared-plane:read'], reason: 'verify' },
        (session) =>
          session.enterTenant(tenantModel(), { accepts: ['serve'] }, async () => {
            ran = true
          })
      )
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(asEntryRefusal(error).refusal, 'missing-grant')
    assert.isFalse(ran, 'fn must not run when the session may not enter')
    assert.isUndefined(
      rows.find((r) => r.action.endsWith(':tenant-entered')),
      'a refused entry writes no entry row'
    )
  })

  test('the scope enterTenant mints carries THIS session as its actor', async ({ assert }) => {
    // The member and its reader land together, which is the rule `types/scope.ts` states for this
    // exact field: a field with no reader is the R4 shape. What reads it is the adapter's
    // per-statement check and the widened seal, and what sets it is this and nothing else.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()

    const { actor, session } = await runAsPlatform(
      { system: { entry: 'command', name: 'tenant-exec' } },
      { grants: ['tenant:enter'], reason: 'node ace tenant:exec db:seed' },
      (platform) =>
        platform.enterTenant(tenantModel(), { accepts: ['serve'] }, async () => ({
          actor: tenancy.currentScope()?.actor,
          session: platform,
        }))
    )

    assert.equal(actor?.kind, 'platform')
    assert.equal(
      actor?.kind === 'platform' ? actor.session : undefined,
      session,
      'the actor must carry the very session object, not a copy of its id'
    )
  })

  test('an ordinary door mints the TENANT actor, so the two are distinguishable', ({ assert }) => {
    // The null mutant of the case above, and the reason `ScopeActor` is a union rather than an
    // optional session: "this is the tenant's own work" is a thing the scope SAYS.
    const scope = admitTenantScope({
      tenant: tenantModel(),
      entry: 'job',
      accepts: ['serve'],
    })
    assert.deepEqual(scope.actor, { kind: 'tenant' })
  })

  test("the entered scope's horizon is no later than the session's expiry", async ({ assert }) => {
    // SCP-05's own words. The session here expires in one minute and the scope's default horizon is
    // five, so a scope that took the default would outlive the authority that opened it.
    host(undefined)
    const expiresAt = Date.now() + 60_000
    __setPlatformSessionLedgerForTests(ledgerStub({ expiresAt }).ledger)
    auditSink()

    const scopeExpiry = await runAsPlatform(
      { system: { entry: 'command', name: 'tenant-exec' } },
      { grants: ['tenant:enter'], reason: 'exec' },
      (session) =>
        session.enterTenant(
          tenantModel(),
          { accepts: ['serve'] },
          async () => tenancy.currentScope()?.expiresAt
        )
    )

    assert.isNumber(scopeExpiry)
    assert.isAtMost(
      scopeExpiry ?? Number.POSITIVE_INFINITY,
      expiresAt,
      'the scope must not outlive the session'
    )
  })

  test('the entry row names the tenant, the principal and the accepts set', async ({ assert }) => {
    // `tenant-entered` is the one outcome whose row names a tenant, which is what puts the entry in
    // THAT tenant's own chain once WRM-03 chains the audit table in wave 8. Unchained until then.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()

    await runAsPlatform(
      { system: { entry: 'command', name: 'tenant-exec' } },
      { grants: ['tenant:enter'], reason: 'node ace tenant:exec db:seed' },
      (session) =>
        session.enterTenant(tenantModel(), { accepts: ['serve', 'suspended'] }, async () => 'ok')
    )

    const entered = found(
      rows.find((r) => r.action.endsWith(':tenant-entered')),
      'a tenant-entered row'
    )
    assert.equal(entered.tenantId, TENANT_ID)
    assert.equal(entered.actorType, 'system')
    assert.equal(entered.actorId, 'tenant-exec')
    assert.deepEqual(entered.metadata['accepts'], ['serve', 'suspended'])
    assert.equal(entered.metadata['reason'], 'node ace tenant:exec db:seed')
  })

  test('the entry row is written BEFORE fn runs, so a refusal inside fn is attributable', async ({
    assert,
  }) => {
    // SCP-05: "the scope, the rows written inside it and every refusal name who entered". A row
    // written on the way out would miss exactly the runs worth reading.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()

    let enteredWhenFnRan = 0
    await runAsPlatform(
      { system: { entry: 'command', name: 'tenant-exec' } },
      { grants: ['tenant:enter'], reason: 'exec' },
      (session) =>
        session.enterTenant(tenantModel(), { accepts: ['serve'] }, async () => {
          enteredWhenFnRan = rows.filter((r) => r.action.endsWith(':tenant-entered')).length
        })
    )

    assert.equal(enteredWhenFnRan, 1)
  })

  test('LIF-02 still classifies, so a platform actor does not widen WHICH states may be entered', async ({
    assert,
  }) => {
    // The half of SCP-05 that is easy to get wrong in the generous direction. A session widens WHO
    // may enter a tenant; the accepts set still decides which tenants may be entered at all, and a
    // suspended tenant behind `['serve']` is refused by the same door that refuses a host's job.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()

    const error = await rejection(
      runAsPlatform(
        { system: { entry: 'command', name: 'tenant-exec' } },
        { grants: ['tenant:enter'], reason: 'exec' },
        (session) =>
          session.enterTenant(
            tenantModel({ status: 'suspended' }),
            { accepts: ['serve'] },
            async () => 'ok'
          )
      )
    )

    assert.instanceOf(error, TenantLifecycleRefusedException)
  })

  test('the entered scope names the door the SESSION was opened at', async ({ assert }) => {
    // SCP-03's vocabulary has four doors and the scope has to name one. The session already knows
    // which: a system source carries its `entry` in the ledger line the scan holds, and an operator
    // source is a request by construction. Guessing here would put the wrong door in LIF-04's
    // refusal event and in every log line of the run.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()

    const entry = await runAsPlatform(
      { system: { entry: 'tick', name: 'audit-chain-verify' } },
      { grants: ['tenant:enter'], reason: 'nightly' },
      (session) =>
        session.enterTenant(
          tenantModel(),
          { accepts: ['serve'] },
          async () => tenancy.currentScope()?.entry
        )
    )

    assert.equal(entry, 'tick')
  })

  test('an operator session enters at the request door and attributes to the operator', async ({
    assert,
  }) => {
    host({ resolveOperator: resolvesTo('ops-7'), authorize: grantsAll })
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    const rows = auditSink()
    const ctx = context()
    __mintOperatorRequestForTests(ctx)
    const lookup = operatorRequestOf(ctx)
    assert.equal(lookup.kind, 'dispatched')
    if (lookup.kind !== 'dispatched') return

    const entry = await runAsPlatform(
      { operator: { request: lookup.request } },
      { grants: ['tenant:enter'], reason: 'incident 4821' },
      (session) =>
        session.enterTenant(
          tenantModel(),
          { accepts: ['serve'] },
          async () => tenancy.currentScope()?.entry
        )
    )

    assert.equal(entry, 'request')
    const entered = found(
      rows.find((r) => r.action.endsWith(':tenant-entered')),
      'a tenant-entered row'
    )
    assert.equal(entered.actorType, 'admin')
    assert.equal(entered.actorId, 'ops-7')
  })

  test('a session closed by its own holder cannot then enter a tenant', async ({ assert }) => {
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()

    const error = await rejection(
      runAsPlatform(
        { system: { entry: 'command', name: 'tenant-exec' } },
        { grants: ['tenant:enter'], reason: 'exec' },
        async (session) => {
          await session.close('done early')
          return session.enterTenant(tenantModel(), { accepts: ['serve'] }, async () => 'ok')
        }
      )
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(asEntryRefusal(error).refusal, 'session-closed')
  })

  test('an EXPIRED session cannot enter a tenant, and does not mint a fresh horizon', async ({
    assert,
  }) => {
    // FINDING 11 OF THE ROUND OF 2026-11-04, and it was worse than a missing check. `enterTenant`
    // tested `missing-grant` and `#closed` and never whether the session had simply run out. The mint
    // it then calls is handed `horizonMs: this.expiresAt - Date.now()`, which for an expired session
    // is NEGATIVE, and `horizon.ts`'s `usable()` discards a non-positive request and falls back to
    // the configured default. So an expired session did not merely enter a tenant: it minted a scope
    // with a FRESH five-minute horizon, and the subtraction written to make the scope die with the
    // session is exactly what granted it a new one.
    //
    // The ledger answers a PAST `expiresAt`, which is how a real session reaches this state: the
    // horizon is the ledger's answer and not the caller's request, so a session held across its own
    // expiry is the ordinary case rather than a contrived one.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub({ expiresAt: Date.now() - 1_000 }).ledger)
    auditSink()

    let ran = false
    const error = await rejection(
      runAsPlatform(
        { system: { entry: 'command', name: 'tenant-exec' } },
        { grants: ['tenant:enter'], reason: 'exec' },
        async (session) =>
          session.enterTenant(tenantModel(), { accepts: ['serve'] }, async () => {
            ran = true
            return 'ok'
          })
      )
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(asEntryRefusal(error).refusal, 'session-expired')
    // THE SECOND HALF IS WHAT MAKES THIS MORE THAN A REFUSAL TEST. With the refusal removed the
    // callback runs, so asserting that it never ran is what pins the defect rather than the message:
    // before the fix that callback ran inside a tenant's data, with five fresh minutes, under an
    // authority that had already ended.
    assert.isFalse(ran, 'the callback must never have run')
  })

  // ---------------------------------------------------------------------------------------------
  // The per-statement check, at the function the adapter calls. The adapter's own wiring is in
  // `tenant_adapter_platform_statements.spec.ts`; what these cases hold is the question it asks.
  // ---------------------------------------------------------------------------------------------

  test('the per-statement check asks the LEDGER and not the session object', async ({ assert }) => {
    // The whole reason this costs a round trip. The in-process flag catches a `fn` that closed its
    // own session; what no flag can see is `sol:platform:revoke`, which writes the closure row from
    // the provisioning connection in another process, and that is section 7's decision 9.
    host(undefined)
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    await runAsPlatform(
      { system: { entry: 'command', name: 'tenant-exec' } },
      { grants: ['tenant:enter'], reason: 'exec' },
      async (session) => {
        await assertPlatformSessionOpen(session, TENANT_ID)
        await assertPlatformSessionOpen(session, TENANT_ID)
      }
    )

    assert.equal(stub.asked.length, 2, 'the ledger is asked once per statement, not once per scope')
  })

  test('a session revoked from another process stops the next statement', async ({ assert }) => {
    host(undefined)
    const stub = ledgerStub()
    __setPlatformSessionLedgerForTests(stub.ledger)
    auditSink()

    const error = await rejection(
      runAsPlatform(
        { system: { entry: 'command', name: 'tenant-exec' } },
        { grants: ['tenant:enter'], reason: 'exec' },
        async (session) => {
          // One statement passes.
          await assertPlatformSessionOpen(session, TENANT_ID)
          // The owner revokes. Nothing in this process is told.
          stub.revoke(session.id)
          await assertPlatformSessionOpen(session, TENANT_ID)
        }
      )
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(asEntryRefusal(error).refusal, 'session-closed')
  })

  test('a ledger that will not answer REFUSES the statement rather than admitting it', async ({
    assert,
  }) => {
    // The posture is the open's and not the closure's: the row is the authority, so a statement that
    // cannot confirm the authority has none. Admitting it because the database was busy would turn
    // an outage into a cross-tenant read.
    host(undefined)
    __setPlatformSessionLedgerForTests(
      ledgerStub({ isOpenThrows: new Error('central connection refused') }).ledger
    )
    auditSink()

    const error = await rejection(
      runAsPlatform(
        { system: { entry: 'command', name: 'tenant-exec' } },
        { grants: ['tenant:enter'], reason: 'exec' },
        (session) => assertPlatformSessionOpen(session, TENANT_ID)
      )
    )

    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(asEntryRefusal(error).refusal, 'session-unreadable')
  })

  test('a FABRICATED platform actor is refused, which is what a double cast reaches', async ({
    assert,
  }) => {
    // The brand cannot refuse a double cast, as no brand in this package can. What refuses it is
    // that the class is module-private to the mint, so a value that is not an instance of it was
    // minted by nothing. The structural alternative, reading the id off the actor and asking the
    // ledger about THAT, would have admitted this the moment the id named a real open session,
    // which is the hole the review's first panel found.
    host(undefined)
    __setPlatformSessionLedgerForTests(ledgerStub().ledger)
    auditSink()

    const forged = {
      id: 'a-real-looking-session-id',
      principal: { kind: 'system', name: 'tenant-exec' },
      grants: ['tenant:enter'],
      reason: 'forged',
      expiresAt: Date.now() + 60_000,
      close: async () => {},
      enterTenant: async () => undefined,
    } as unknown as PlatformSession

    const error = await rejection(assertPlatformSessionOpen(forged, TENANT_ID))
    assert.instanceOf(error, PlatformEntryRefusedException)
    assert.equal(asEntryRefusal(error).refusal, 'session-closed')
  })
})
