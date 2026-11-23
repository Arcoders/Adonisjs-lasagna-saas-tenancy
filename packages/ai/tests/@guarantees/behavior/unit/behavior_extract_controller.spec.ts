import { test } from '@japa/runner'
import { applyPayload, measure } from '../../../../src/stream/fragment_pipeline.js'
import AiExtractController from '../../../../src/extraction/ai_extract_controller.js'
import TenantLivenessWatcher from '../../../../src/access/tenant_liveness_watcher.js'
import AiIdempotencyService, {
  remainingLifetimeMs,
  type AiIdempotencyStore,
  type AiSharedRead,
  type AiSharedWrite,
} from '../../../../src/async/idempotency.js'
import AIException from '../../../../src/runtime/ai_exception.js'
import {
  AI_REVIEW_HOLD_TTL_MS,
  DEFAULT_AI_IDEMPOTENCY_TTL_MS,
  TOOL_CONFIRMATION_TTL_MS,
} from '../../../../src/config/constants.js'
import { fakeHttpContext } from '../../../helpers/fake_http_context.js'
import { MAX_AI_CALLER_MODEL_CHARS } from '../../../../src/audit/caller_bounds.js'
import { fakeTenant } from '../../../helpers/stream_doubles.js'
import type StreamExtensionService from '../../../../src/stream/stream_extension.js'
import type { StreamExtensionOptions } from '../../../../src/stream/stream_extension.js'
import type { CostMeter } from '../../../../src/cost/cost_gate.js'
import type AIProviderRegistry from '../../../../src/egress/ai_provider_registry.js'
import type { AiExtractionAuditEvent } from '../../../../src/audit/audit_seam.js'
import type { AiConfig } from '../../../../src/config/define_config.js'
import type { AIExtractReviewRule } from '../../../../src/config/review_rule.js'
import type AiActionLedger from '../../../../src/tools/action_ledger.js'
import {
  deriveAiExtractConfirmationMacKey,
  deriveAiToolConfirmationMacKey,
  hashToolArgs,
  mintToolConfirmation,
} from '../../../../src/tools/tool_confirmation.js'
import type { AIReference, AIReferenceContext } from '../../../../src/config/reference_resolver.js'
import type {
  AIProviderContract,
  AIStreamRequest,
  StreamFragment,
} from '../../../../src/config/ai_provider_contract.js'
import {
  claimsSharedTier,
  noSharedTier,
  noSharedWrite,
} from '../../../helpers/idempotency_doubles.js'

/**
 * The extraction end to end, with the provider and the spine as doubles.
 *
 * What is worth pinning here is not that a happy path works. It is the four
 * decisions the controller makes that nothing else in the package makes: the schema
 * comes from the host and a request only names one, an answer is never partial, the
 * re-ask is bounded and counted, and the audit row can say WHICH fields were
 * answered while being structurally unable to say what they said.
 */

const INVOICE = {
  name: 'invoice',
  description: 'A supplier invoice',
  schema: {
    type: 'object',
    properties: {
      number: { type: 'string' },
      total: { 'type': 'string', 'x-exact': true },
    },
    required: ['number', 'total'],
  },
}

/** The same invoice, with the purchase order marked as something the host can look up. */
const INVOICE_WITH_REF = {
  name: 'invoice',
  description: 'A supplier invoice',
  schema: {
    type: 'object',
    properties: {
      number: { type: 'string' },
      total: { 'type': 'string', 'x-exact': true },
      po: { 'type': 'string', 'x-ref': 'purchase-order' },
    },
    required: ['number', 'total', 'po'],
  },
}

/** A canary that must never reach an audit row or a guard event. */
const CANARY = 'CANARY-c0nf1dent1al-invoice-number-42'

function config(overrides: Partial<AiConfig> = {}): AiConfig {
  return {
    allowedProviders: ['claude'],
    authorizeAIAccess: () => true,
    extract: { schemas: { invoice: INVOICE } },
    ...overrides,
  } as unknown as AiConfig
}

/**
 * A provider that answers one forced tool call per turn, taking its argument text
 * from the queue. A turn with no queued answer replies in prose, which is how the
 * "the model never called the tool" path is driven.
 */
function fakeProvider(answers: readonly (string | null)[]): {
  provider: AIProviderContract
  requests: AIStreamRequest[]
} {
  const requests: AIStreamRequest[] = []
  const queue = [...answers]
  const provider = {
    name: 'claude',
    defaultModel: 'claude-test',
    capabilities: { streaming: true, tools: true, vision: true },
    async verifyConfig() {},
    async *stream(request: AIStreamRequest): AsyncIterable<StreamFragment> {
      requests.push(request)
      const answer = queue.shift() ?? null
      if (answer === null) {
        yield { data: 'I cannot read this document.', tokens: 3 }
        return
      }
      yield {
        data: '',
        tokens: 0,
        event: 'tool_call',
        toolCall: { id: 'call_1', name: 'invoice', arguments: answer },
      }
      yield { data: '', tokens: 7, event: 'usage' }
    },
  } as unknown as AIProviderContract
  return { provider, requests }
}

/** The spine, reduced to what a one-shot needs: run the producer, count what it emitted. */
/**
 * A refusal the spine can produce. BOTH shapes, because `failed_preflight` names two
 * situations and modelling only one is how a real defect stayed green.
 *
 * `afterDialing: false` is step 1: an open provider circuit, a tripped tenant breaker,
 * a reserve that said no. The producer is never iterated, nothing is sent, and the cost
 * hold is handed back whole, so nothing is owed.
 *
 * `afterDialing: true` is step 3, which returns the SAME tag when the run never
 * committed: the producer WAS iterated, the provider was reached, and the call threw or
 * refused before the first content fragment. `#settleAndRelease` has already run and
 * charged the per-request fee plus the whole estimated input charge. A double that only
 * ever produced the first shape let the controller report zero for money that moved.
 */
interface SpineRefusal {
  error: string
  afterDialing?: boolean
}

/**
 * What the double saw on the target it was handed. X7(b)'s witness reads this.
 *
 * `target` was `unknown` and the double ignored it entirely, which is why nothing in
 * this file could tell that the extract controller handed the one-shot a disconnect
 * signal that could never fire. The real spine reads it once per run
 * (`const disconnect = target.disconnect()`), so modelling that one line is what makes
 * the wiring observable from the request path instead of only from `runOneShot`'s own
 * unit spec.
 */
interface SpineWatch {
  disconnect?: { signal: AbortSignal; dispose: () => void }
  /**
   * Fired by the double right after it latches, which is the only moment a hang-up can
   * be observed. `runAiGateChain`'s `finally` calls `disposeHostSeamScope`, correctly,
   * so a spec that emits `close` after `extract` returns is emitting it at a request
   * that has already ended and watches nothing happen. That cost this case one run.
   */
  hangUpMidRun?: () => void
  /** Whether the latched signal was aborted once {@link hangUpMidRun} had fired. */
  abortedMidRun?: boolean
  /**
   * The currency hold this spine was handed, one entry per `stream()` call. X8's witness.
   *
   * The double ignored `options.cost` entirely, so nothing in this file could tell that every
   * repair attempt reserved the whole N-call aggregate. Recording the number is all it takes,
   * because the real spine's only use of it is `rail.reserve(tenant, plan.quota, hold)`.
   */
  holds?: number[]
}

function fakeSpine(refusal?: SpineRefusal, watch?: SpineWatch): StreamExtensionService {
  return {
    async stream(
      target: { disconnect(): { signal: AbortSignal; dispose: () => void } },
      produce: (signal: AbortSignal) => AsyncIterable<StreamFragment>,
      // THE DOUBLE READS THE REAL OPTION TYPE NOW, and that is a repair rather than tidying.
      // It declared the two fields it uses inline, so Q2 changing `StreamCostReservation` from a
      // copied `(quota, worstCase, meter)` triple to the opaque plan did not reach it: the
      // production type moved, every caller of the real spine stopped compiling, and this double
      // kept compiling against a shape that no longer exists. Seven cases then failed at RUNTIME
      // on `undefined.meter`, and a weaker assertion would have let them pass. A double that
      // re-declares what it doubles cannot be told that it changed.
      options: Pick<StreamExtensionOptions, 'validateFragment' | 'cost'>
    ) {
      // THE ONE LINE OF THE REAL SPINE THAT MAKES X7(b) OBSERVABLE, and it runs for every
      // case rather than only the disconnect one, because latching is what the real spine
      // does unconditionally and a double that only did it on demand would be modelling
      // the test instead of the subject.
      if (watch !== undefined) {
        watch.disconnect = target.disconnect()
        watch.hangUpMidRun?.()
        watch.abortedMidRun = watch.disconnect.signal.aborted
        // X8. One entry per call, because the hold is per call and that is the whole claim.
        if (options.cost !== undefined) (watch.holds ??= []).push(options.cost.hold)
      }
      // What the real spine settles, modelled rather than stubbed: `#settleCost` meters the
      // progress and settles it, and the engine records the figure clamped to the hold, which it
      // reports back as `cumulative - clampedBy`. It runs in a `finally`, so every arm below
      // reports through this.
      const settled = (tokens: number) =>
        options.cost === undefined
          ? undefined
          : Math.min(
              // The real settle's argument, not a bare token count: an extraction makes
              // one provider call per attempt, so it reports the one call the meter
              // prices by default. A double still passing the number the meter used to
              // take reads every field of the object as undefined and settles NaN,
              // which is how the shape of a settle stops being tested at all.
              options.cost.plan.meter({ outputTokens: tokens }),
              options.cost.plan.worstCaseMicros
            )

      if (refusal !== undefined) {
        if (refusal.afterDialing === true) {
          // Iterating the producer IS the dial. One pull is enough: the real arm is
          // "the provider was reached and nothing committed".
          const iterator = produce(new AbortController().signal)[Symbol.asyncIterator]()
          try {
            await iterator.next()
          } catch {
            /* the dial failed, which is the case being modelled */
          }
          return {
            outcome: 'failed_preflight' as const,
            error: refusal.error,
            // Zero output tokens, so this is meter(0): the fee plus the whole
            // estimated input charge, which the vendor bills and the rail debited.
            spentMicros: settled(0),
          }
        }
        // `settled(0)`, not a flat 0. The real spine reports `undefined` here when no
        // governor is wired — "nobody was pricing" rather than "priced at nothing" — and
        // this double kept the flat value the source stopped using. Both consumers happen
        // to decide the no-governor case from their own plan reference, so nothing reads
        // it wrongly today; a double that models the union incorrectly is how the next
        // caller gets told the wrong thing by its own tests.
        // Not `settled(0)`: that METERS, and metering folds in the request fee and the
        // whole estimated input charge, which is the POST-dial arm's answer. Nothing left
        // the process here and the reservation went back whole, so the spend really is
        // zero — but only for a caller that wired a governor. Without one the real spine
        // says `undefined`, "nobody was pricing", and this double said 0 to everyone.
        return {
          outcome: 'failed_preflight' as const,
          error: refusal.error,
          spentMicros: options.cost === undefined ? undefined : 0,
        }
      }
      let tokens = 0
      let fragments = 0
      // A REFUSED FRAGMENT ABORTS THE RUN, which is what the real spine does
      // (`stream_extension.ts`: `run.reason = 'fragment_rejected'` and `break`).
      // This double used to `continue`, so a gate that refused was a fragment that
      // silently did not happen and the run still reported `completed`. Every
      // abort-shaped property of this controller was therefore undrivable from
      // here, `fragment_rejected` included, which is the one reason the single
      // conflated code for the bound and the gate had no case against it.
      // MEASURED AND APPLIED, which is what `FragmentPipeline.admit` does. A double
      // that handed the gate a bare fragment would stop compiling against the real
      // option type, and that is the only reason this is here; what it buys beyond
      // compiling is that a gate rewriting a payload is observable from this file,
      // which is the property X1 exists for.
      for await (const fragment of produce(new AbortController().signal)) {
        const measured = options.validateFragment(measure(fragment))
        const admitted = measured === null ? null : applyPayload(measured)
        if (admitted === null) {
          return {
            outcome: 'aborted' as const,
            reason: 'fragment_rejected' as const,
            tokensSettled: tokens,
            fragments,
            lastEventId: undefined,
            modelVersion: 'claude-test-1',
            spentMicros: settled(tokens),
          }
        }
        tokens += admitted.tokens
        fragments += 1
      }
      return {
        outcome: 'completed' as const,
        tokensSettled: tokens,
        fragments,
        lastEventId: undefined,
        modelVersion: 'claude-test-1',
        spentMicros: settled(tokens),
      }
    },
  } as unknown as StreamExtensionService
}

function build(options: {
  answers: readonly (string | null)[]
  ai?: AiConfig
  audits?: AiExtractionAuditEvent[]
  /**
   * A store with a memory, for the tests where an answer is held and collected later.
   *
   * THE SEAM'S OWN TYPE and not a structural copy of it, as of 2026-11-20. The copy declared `get`
   * and `set` only, so when the seam gained `getShared` this option went on accepting a double
   * without one and the compiler had nothing to say: a shape written out by hand beside an
   * interface is a shape that stops matching it in silence. The ttl stays in the signature it
   * always had, which is the interface's own: it used to be dropped here, and that made every
   * entry's lifetime unobservable in the whole package and hid a challenge saved at the 60-second
   * replay window while its token advertised 300.
   */
  store?: AiIdempotencyStore
  /** Present only where human review is meant to be wired. */
  macKey?: Buffer
  ledger?: AiActionLedger
  /**
   * Makes the audit writer throw, which every extract spec in this package was
   * previously unable to do: the sink was a bare recorder, so the one ordering claim
   * `#hold` makes about it — that a row is written before anything collectable exists
   * — was exercised by nothing. The real writer is fail-closed and throws
   * `audit_write_failed` on any write failure.
   */
  failAuditOn?: AiExtractionAuditEvent['outcome']
  /** Makes the spine refuse. See SpineRefusal: both arms, not just the cheap one. */
  refusal?: SpineRefusal
  /** X7(b): lets a case read the disconnect wiring the controller handed the one-shot. */
  watch?: SpineWatch
}) {
  const { provider, requests } = fakeProvider(options.answers)
  const audits = options.audits ?? []
  const controller = new AiExtractController({
    stream: fakeSpine(options.refusal, options.watch),
    // `has` and `get` are what the router resolves a catalog entry's provider
    // through; `forTenant` is the no-catalog path. Both are wired so one harness
    // drives both, and so a test cannot pass by taking the branch it did not mean to.
    registry: {
      forTenant: () => provider,
      has: (name: string) => name === provider.name,
      get: (name: string) => (name === provider.name ? provider : undefined),
    } as unknown as AIProviderRegistry,
    idempotency: new AiIdempotencyService({
      store: options.store ?? {
        get: async () => undefined,
        getShared: noSharedTier,
        setShared: noSharedWrite,
        hasSharedTier: claimsSharedTier,
        set: async () => {},
      },
      macKey: Buffer.alloc(32, 7),
    }),
    ...(options.macKey ? { confirmationMacKey: options.macKey } : {}),
    ...(options.ledger ? { actionLedger: options.ledger } : {}),
    liveness: new TenantLivenessWatcher(),
    audit: {
      append: (event) => {
        if (options.failAuditOn !== undefined && event.outcome === options.failAuditOn) {
          throw new AIException('audit_write_failed', 'the audit store did not answer')
        }
        audits.push(event)
      },
    },
    config: options.ai ?? config(),
  })
  return { controller, requests, audits }
}

test.group('AiExtractController', () => {
  test('a valid answer comes back as the declared object, with its attempt count', async ({
    assert,
  }) => {
    const { controller, audits } = build({
      answers: ['{"number":"F-2026-118","total":"1234.10"}'],
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE N 2026-118' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.deepEqual(responseFacade.sentBody, {
      schema: 'invoice',
      value: { number: 'F-2026-118', total: '1234.10' },
      attempts: 1,
    })
    // The intent row lands before the call, the settled row after it.
    assert.deepEqual(
      audits.map((event) => event.outcome),
      ['intent', 'completed']
    )
  })

  test('the forced tool carries the WIRE schema, with our own annotations stripped', async ({
    assert,
  }) => {
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":"1.00"}'],
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const tool = requests[0]!.tools![0]!
    assert.equal(tool.name, 'invoice')
    assert.deepEqual(requests[0]!.toolChoice, { name: 'invoice' })
    // `x-exact` is our keyword: a provider that validates tool schemas strictly
    // rejects what it does not know, so it must not travel.
    assert.notInclude(JSON.stringify(tool.inputSchema), 'x-exact')
    assert.include(JSON.stringify(tool.inputSchema), '"total"')
  })

  test('an answer that does not validate is asked for again, and the row counts both calls', async ({
    assert,
  }) => {
    const { controller, requests, audits } = build({
      // First answer writes the exact field as a number, which is the one mistake
      // this whole rail exists to catch.
      answers: ['{"number":"F-1","total":1234.10}', '{"number":"F-1","total":"1234.10"}'],
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.equal((responseFacade.sentBody as { attempts: number }).attempts, 2)
    assert.lengthOf(requests, 2)
    // The re-ask names the rule the model got wrong, and never the value.
    const reask = requests[1]!.messages.at(-1)!
    assert.include(reask.content, 'invoice')
    assert.notInclude(reask.content, '1234.1')
    const settled = audits.at(-1)!
    assert.equal(settled.attempts, 2, 'every attempt was a whole priced call')
  })

  test('an answer that never validates is a typed refusal, never a partial object', async ({
    assert,
  }) => {
    // Both attempts omit the required `total`, so the re-asks are spent and there is
    // no answer to hand back.
    const { controller, audits } = build({ answers: ['{"number":"F-1"}', '{"number":"F-1"}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'output_schema_invalid' })
    const failed = audits.at(-1)!
    assert.equal(failed.outcome, 'failed_preflight')
    assert.equal(failed.reason, 'output_schema_invalid')
  })

  test('behavior_extraction_redaction_reaches_the_answer', async ({ assert }) => {
    // X1'S RED-FIRST SPEC, AND THE SINGLE SENTENCE THIS RAIL EXISTS TO MAKE TRUE. A
    // host wires `redactOutput`, the model puts a secret in the forced tool call,
    // and the 200 body AND the cached idempotency entry both have to carry the
    // masked value.
    //
    // IT FAILED FOR A STRUCTURAL REASON RATHER THAN A THRESHOLD ONE. The answer was
    // `fragment.toolCall` captured inside `produce`, which runs strictly upstream of
    // every gate: the spine admits only what the producer already yielded, and the
    // value that became the body was `calls.find(...)` over that local array. So a
    // stage returning `null` refused the answer and a stage REWRITING a payload
    // changed nothing at all, while three published statements said otherwise,
    // including the config docblock that promises masked extractions.
    const store = memoryStore()
    const masking = build({
      // THE CANARY GOES IN A DECLARED FIELD, which took a correction: the first
      // fixture put it in `note`, which this schema does not declare, so the
      // whitelist in `walkObject` dropped it and the case passed its first
      // assertion for the wrong reason. A spec that proves a mask worked by
      // handing the mask something that was going to be deleted anyway proves
      // nothing, which is why the second assertion is there.
      answers: [`{"number":"${CANARY}","total":"1.00"}`],
      ai: config({
        redactOutput: (_ctx, _tenant, chunk: string) => chunk.replaceAll(CANARY, '[redacted]'),
      } as Partial<AiConfig>),
      store,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
      headers: { 'idempotency-key': 'k-redacted' },
    })

    await masking.controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    const body = JSON.stringify(responseFacade.sentBody)
    assert.notInclude(body, CANARY, 'the 200 body must not carry what the hook masked')
    assert.include(body, '[redacted]', 'and it must carry what the hook wrote')

    // THE SECOND HALF, which is the one no gate could reach before: the cached
    // entry replays the answer under an Idempotency-Key, so a mask that reaches the
    // body and not the cache is a mask that comes off on the retry.
    const cached = store.written().join('')
    assert.notInclude(cached, CANARY, 'the idempotency entry must not carry it either')
    assert.include(cached, '[redacted]')
  })

  test('behavior_extraction_hang_up_reaches_the_provider_call', async ({ assert }) => {
    // X7(b)'S WITNESS, and what it pins is a wire rather than a reaction. The extract
    // controller called `oneShotStreamTarget()` with no argument, the factory's
    // parameter was optional with a never-firing controller behind it, and `target`
    // itself had a `??` default one level up, so a client that navigated away
    // mid-extraction stopped the provider call in exactly NO deployment while the
    // factory's docblock said the disconnect wiring was real and deliberate. Three
    // layers of absence agreeing, which is why no single required parameter would have
    // closed it.
    //
    // THE SIGNAL HAS TO BE THE REQUEST'S AND NOT THE ONE ALREADY IN SCOPE, which is
    // the other half. `#extract` is handed `signal`, and that is the LIVENESS handle, a
    // process drain the spine receives separately and composes. Wiring it here would
    // file a deploy as a client hang-up, so the scope is threaded instead: its `signal`
    // is the kernel's `onRequestDisconnect` latch, which is what `emitClose` below
    // reaches.
    const watch: SpineWatch = {}
    const hangingUp = build({
      answers: ['{"number":"F-1","total":"1.00"}'],
      watch,
    })
    const { ctx, rawRequest } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })
    // MID-RUN, which is the only moment there is anything to see. The first version of
    // this case emitted `close` after `extract` returned and watched nothing happen,
    // because `runAiGateChain`'s `finally` releases the request's latch and it is right
    // to: a listener that outlives its request is what
    // `resilience_chat_client_disconnect_mid_stream.spec.ts` refuses. So the hang-up is
    // fired where a real one happens, with the provider call in flight. `writableEnded`
    // is false on this fake, which is what separates a hang-up from the ordinary
    // end-of-response close the latch must ignore.
    watch.hangUpMidRun = () => rawRequest.emitClose()

    await hangingUp.controller.extract(ctx)

    assert.isDefined(
      watch.disconnect,
      'the spine must have been handed a target with disconnect wiring'
    )
    assert.isTrue(
      watch.abortedMidRun,
      'a client hang-up must reach the signal the provider call is racing'
    )
  })

  test('a declared task on a no-catalog deployment is a 400, not a silent substitution', async ({
    assert,
  }) => {
    // X7(c)'S WITNESS. `#route` resolved the task BELOW its no-catalog early return, so on a
    // deployment that declares no `models` block none of `task_requirements.ts` ran at all:
    // `task` was read off the wire, validated by nobody, and the request was answered by
    // whatever `registry.forTenant` handed back. That is the silent substitution that
    // module's own docblock spends four paragraphs arguing against, surviving on the one
    // path that skipped it, and a typo in a client's task name is the likeliest way anybody
    // meets it.
    //
    // THE MECHANISM IS THAT THE BRANCH CANNOT BE WRITTEN, not that somebody remembered to
    // add a check. `#route` promises an `AdmittedTask`, whose brand key is a `unique symbol`
    // that `task_requirements.ts` does not export, so a branch which skips the resolver has
    // nothing to put in that field and does not compile. Deleting the `task:` line from
    // either return is `TS2741`.
    const noCatalog = build({ answers: ['{"number":"F-1","total":"1.00"}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice', task: 'invoice_extraction' },
      auth: { user: { id: 'u1' } },
    })

    await noCatalog.controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.lengthOf(noCatalog.requests, 0, 'and no provider call was paid for')
  })

  test('an oversized model is a 400 rather than a truncated line in the audit trail', async ({
    assert,
  }) => {
    // X5'S WITNESS, on the one surface of four this harness can drive end to end. All four
    // controllers carried `if (body.model !== undefined && (typeof body.model !== 'string' ||
    // body.model.length === 0))` and not one of them bounded the LENGTH, so an oversized name
    // passed every parser, reached the audit row, and was truncated there by
    // `boundAuditStrings`. The row then states, append-only and for ever, that this request asked
    // for a model it did not ask for.
    //
    // THE DESIGN'S SHARPEST CLAIM ABOUT THIS IS ALREADY FALSE OF THE TREE, which is why the
    // witness asserts a 400 and not an alarm. `06-extraction.md` says an oversized `model` raises
    // `22001` inside the append and fires `guard.ai_audit_write_failed`, the audit-outage alarm,
    // at a caller's choosing. `boundAuditStrings` closed that: it runs on the one append path,
    // before the checksum, so no caller value can stop a row existing or trip the alarm. What
    // survived is what the row SAYS.
    //
    // No provider call is made, which is the other half of the point: the refusal is at the
    // parser, so nothing is paid for.
    const bounded = build({ answers: ['{"number":"F-1","total":"1.00"}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: {
        schema: 'invoice',
        text: 'an invoice',
        model: 'm'.repeat(MAX_AI_CALLER_MODEL_CHARS + 1),
      },
      auth: { user: { id: 'u1' } },
    })

    await bounded.controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.lengthOf(bounded.requests, 0, 'and nothing was paid for')
  })

  test('a model AT the bound is accepted, so the refusal is not one character wide', async ({
    assert,
  }) => {
    // The other direction, which the harness can show cheaply: the registry's `forTenant` answers
    // for any name on this no-catalog path, so what this pins is that the PARSER let it through.
    const bounded = build({ answers: ['{"number":"F-2","total":"2.00"}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: {
        schema: 'invoice',
        text: 'an invoice',
        model: 'm'.repeat(MAX_AI_CALLER_MODEL_CHARS),
      },
      auth: { user: { id: 'u1' } },
    })

    await bounded.controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
  })

  test('and a no-catalog request that declares NO task still runs', async ({ assert }) => {
    // The other direction, and it is the reason the refusal is the resolver's own rather
    // than an `if (body.task !== undefined)` in the controller: a request that declared
    // nothing gets the operation's own name as its task, which is what every deployment had
    // before tasks existed. A refusal written by hand here would have been wider than the
    // rule it was enforcing, and nothing in this file would have said so.
    const noCatalog = build({ answers: ['{"number":"F-2","total":"2.00"}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await noCatalog.controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
  })

  test('the total bound and the output gate are two codes, not one', async ({ assert }) => {
    // ONE CODE NAMED BOTH OF THESE AND ITS OWN COMMENT SAID SO: `fragment_rejected`
    // mapped to `output_schema_invalid` under the words "the output gate refused
    // these bytes, or the answer crossed this host's total bound". The first is a
    // ceiling an operator raises and the second is a detector catching something
    // on its way out, and the code they shared named neither. Both arms are driven
    // here because `overBound` is the only thing that tells them apart, and a
    // cause reading the reason alone cannot see it.
    //
    // A prose answer, because that is the carrier the bound and the gate can
    // actually measure today. The tool-call payload is the SECOND carrier and
    // neither reaches it, which is X1's subject and not this case's.
    const overBound = build({
      answers: [null],
      ai: config({
        extract: { schemas: { invoice: INVOICE }, maxOutputChars: 4 },
      } as Partial<AiConfig>),
    })
    const first = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })
    await overBound.controller.extract(first.ctx)
    assert.equal(first.responseFacade.sentStatus, 502)
    assert.deepEqual(first.responseFacade.sentBody, { error: 'output_bound_exceeded' })

    // The same abort reason, a different cause: the host's own hook refuses the
    // fragment, so nothing crossed a bound and what stopped the answer was a gate.
    const refused = build({
      answers: [null],
      ai: config({ redactOutput: () => null } as Partial<AiConfig>),
    })
    const second = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })
    await refused.controller.extract(second.ctx)
    assert.equal(second.responseFacade.sentStatus, 502)
    assert.deepEqual(second.responseFacade.sentBody, { error: 'output_gate_refused' })
  })

  test('a model that never calls the tool is its own code', async ({ assert }) => {
    const { controller } = build({ answers: [null, null] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'output_tool_call_missing' })
  })

  test('a schema this deployment does not declare is a 400 naming the ones it does', async ({
    assert,
  }) => {
    const { controller, requests } = build({ answers: ['{}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'delivery_note', text: 'a document' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.lengthOf(requests, 0, 'an unknown schema never reaches a provider')
  })

  test('a request naming a prototype key is refused, not handed a function', async ({ assert }) => {
    const { controller, requests } = build({ answers: ['{}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'constructor', text: 'a document' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.lengthOf(requests, 0)
  })

  test('a body with neither text nor images is refused before anything is chosen', async ({
    assert,
  }) => {
    const { controller, requests } = build({ answers: ['{}'] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.lengthOf(requests, 0)
  })

  test('the audit row records which declared fields were answered, never their values', async ({
    assert,
  }) => {
    const { controller, audits } = build({
      answers: [`{"number":${JSON.stringify(CANARY)},"total":"9.99"}`],
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: CANARY },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const settled = audits.at(-1)!
    assert.equal(settled.outcome, 'completed')
    assert.equal(settled.fieldsDeclared, 2)
    assert.equal(settled.fieldsAnswered, 2)
    for (const event of audits) {
      assert.notInclude(JSON.stringify(event), CANARY, 'an audit row leaked document content')
    }
  })

  test('a partly answered document is counted as partly answered', async ({ assert }) => {
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"0.00"}', '{"number":"F-1","total":"0.00"}'],
      ai: config({
        extract: {
          schemas: {
            invoice: {
              name: 'invoice',
              schema: {
                type: 'object',
                properties: {
                  number: { type: 'string' },
                  total: { type: 'string' },
                  supplier: { type: 'string' },
                },
              },
            },
          },
        },
      } as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice with no supplier line' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const settled = audits.at(-1)!
    assert.equal(settled.fieldsDeclared, 3)
    assert.equal(settled.fieldsAnswered, 2)
  })

  test('a membership denial never reaches the schema lookup', async ({ assert }) => {
    const { controller, requests } = build({
      answers: ['{}'],
      ai: config({ authorizeAIAccess: () => false } as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await assert.rejects(() => controller.extract(ctx))
    assert.lengthOf(requests, 0)
  })

  test('the host preamble is spliced with the roles the host wrote', async ({ assert }) => {
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":"1.00"}'],
      ai: config({
        extract: {
          schemas: { invoice: INVOICE },
          prompt: [{ role: 'system', content: 'Amounts are in MAD.' }],
        },
      } as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const turns = requests[0]!.messages
    assert.equal(turns[0]!.role, 'system')
    assert.equal(turns[0]!.content, 'Amounts are in MAD.')
    assert.equal(turns[1]!.role, 'user')
  })

  test('a refusal from inside the call is answered, attributed, and never partial', async ({
    assert,
  }) => {
    const { provider } = fakeProvider([])
    const controller = new AiExtractController({
      stream: {
        async stream() {
          return { outcome: 'failed_preflight' as const, error: 'provider_circuit_open' as const }
        },
      } as unknown as StreamExtensionService,
      // `has` and `get` are what the router resolves a catalog entry's provider
      // through; `forTenant` is the no-catalog path. Both are wired so one harness
      // drives both, and so a test cannot pass by taking the branch it did not mean to.
      registry: {
        forTenant: () => provider,
        has: (name: string) => name === provider.name,
        get: (name: string) => (name === provider.name ? provider : undefined),
      } as unknown as AIProviderRegistry,
      idempotency: new AiIdempotencyService({
        store: {
          get: async () => undefined,
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          set: async () => {},
        },
        macKey: Buffer.alloc(32, 7),
      }),
      liveness: new TenantLivenessWatcher(),
      config: config(),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'provider_circuit_open' })
  })

  test('a bug is re-thrown rather than dressed up as a refusal', async ({ assert }) => {
    const { provider } = fakeProvider([])
    const controller = new AiExtractController({
      stream: {
        async stream() {
          throw new TypeError('the spine is broken')
        },
      } as unknown as StreamExtensionService,
      // `has` and `get` are what the router resolves a catalog entry's provider
      // through; `forTenant` is the no-catalog path. Both are wired so one harness
      // drives both, and so a test cannot pass by taking the branch it did not mean to.
      registry: {
        forTenant: () => provider,
        has: (name: string) => name === provider.name,
        get: (name: string) => (name === provider.name ? provider : undefined),
      } as unknown as AIProviderRegistry,
      idempotency: new AiIdempotencyService({
        store: {
          get: async () => undefined,
          getShared: noSharedTier,
          setShared: noSharedWrite,
          hasSharedTier: claimsSharedTier,
          set: async () => {},
        },
        macKey: Buffer.alloc(32, 7),
      }),
      liveness: new TenantLivenessWatcher(),
      config: config(),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'an invoice' },
      auth: { user: { id: 'u1' } },
    })

    await assert.rejects(() => controller.extract(ctx), /the spine is broken/)
  })

  test('an AIException carries the code the caller reads', ({ assert }) => {
    // The one status this file asserts by construction rather than over HTTP, so a
    // reader can see where the numbers above come from.
    assert.equal(new AIException('output_stop_unexpected', 'x').httpStatus, 422)
    assert.isFalse(new AIException('output_stop_unexpected', 'x').isRetryable())
  })
})

/**
 * The router, driven through the controller rather than in isolation.
 *
 * `behavior_model_router.spec.ts` owns the filters and the ranking as arithmetic.
 * What only this file can prove is the wiring: that the model the router chose is
 * the model the provider is actually dialed with, and that a task nobody declared
 * refuses before anything is priced.
 */
const ROUTED = config({
  models: {
    catalog: {
      resolve: () => ({
        models: [
          { id: 'routed-model', provider: 'claude', capabilities: ['tools'], status: 'active' },
        ],
      }),
    },
    tasks: { invoice_extraction: { requires: ['tools'] } },
  },
} as unknown as Partial<AiConfig>)

test.group('AiExtractController with a model catalog', () => {
  test('the provider is dialed with the model the router chose', async ({ assert }) => {
    // The bug this pins is the expensive kind and leaves no trace. The router picks
    // an entry, residency judges that entry and the cost gate prices it; sending the
    // client's own `model` field to the provider would then let the adapter fall back
    // to its default and dial a model nothing had gated or priced.
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":"10.00"}'],
      ai: ROUTED,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE', task: 'invoice_extraction' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.equal(requests[0]?.model, 'routed-model')
  })

  test('a task this deployment never declared is refused before anything is priced', async ({
    assert,
  }) => {
    // Not the general default. A request that asked for something specific and quietly
    // got the general answer comes back looking like an answer, and a typo in a
    // client's task name is the likeliest way that happens.
    const { controller, requests } = build({ answers: ['{}'], ai: ROUTED })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE', task: 'invoice_extractoin' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 400)
    assert.deepEqual(responseFacade.sentBody, { error: 'invalid_request' })
    assert.lengthOf(requests, 0, 'nothing was dialed')
  })

  test('a catalog with nothing capable answers 422, not a guess', async ({ assert }) => {
    const incapable = config({
      models: {
        catalog: {
          resolve: () => ({
            models: [{ id: 'text-only', provider: 'claude', capabilities: [], status: 'active' }],
          }),
        },
        tasks: { invoice_extraction: { requires: ['tools'] } },
      },
    } as unknown as Partial<AiConfig>)
    const { controller, requests } = build({ answers: ['{}'], ai: incapable })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE', task: 'invoice_extraction' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 422)
    assert.deepEqual(responseFacade.sentBody, { error: 'model_not_available' })
    assert.lengthOf(requests, 0)
  })

  test('a resolver that throws is not read as an empty catalog', async ({ assert }) => {
    // "The resolver is down" and "no model is capable" are different incidents with
    // different operator actions, and 503 versus 422 is how they stay apart.
    const broken = config({
      models: {
        catalog: {
          resolve: () => {
            throw new Error('catalog store down')
          },
        },
      },
    } as unknown as Partial<AiConfig>)
    const { controller } = build({ answers: ['{}'], ai: broken })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'model_catalog_unavailable' })
  })

  test('a catalog the package cannot read is a different incident again', async ({ assert }) => {
    const malformed = config({
      models: {
        catalog: { resolve: () => ({ models: [{ id: '', provider: 'claude' }] }) },
      },
    } as unknown as Partial<AiConfig>)
    const { controller } = build({ answers: ['{}'], ai: malformed })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 500)
    assert.deepEqual(responseFacade.sentBody, { error: 'model_catalog_invalid' })
  })
})

/**
 * References, wired.
 *
 * The gate itself is tested next door; what these pin is the wiring, which is the
 * part a refactor breaks silently. Reverting the call in `#extract` leaves every
 * other extraction test green: the answer still validates, the row still says
 * `completed`, and the only difference is that a purchase order belonging to nobody
 * now ships as a verified field.
 */
test.group('AiExtractController: references that have to exist', () => {
  const withResolver = (resolveReference: unknown, extra: Record<string, unknown> = {}) =>
    config({
      extract: {
        schemas: { invoice: INVOICE_WITH_REF },
        resolveReference,
        ...extra,
      },
    } as unknown as Partial<AiConfig>)

  const answer = '{"number":"F-1","total":"1.00","po":"PO-77"}'

  test('a resolved reference ships the answer, and the host is asked the right question', async ({
    assert,
  }) => {
    const asked: { kind: string; value: string; tenantId: string; schemaName: string }[] = []
    const { controller } = build({
      answers: [answer],
      ai: withResolver((reference: AIReference, context: AIReferenceContext) => {
        asked.push({
          kind: reference.kind,
          value: reference.value,
          tenantId: context.tenantId,
          schemaName: context.schemaName,
        })
        return true
      }),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.lengthOf(asked, 1)
    assert.equal(asked[0]!.kind, 'purchase-order')
    assert.equal(asked[0]!.value, 'PO-77')
    assert.equal(asked[0]!.schemaName, 'invoice')
    assert.equal(asked[0]!.tenantId, fakeTenant.id)
  })

  test('an identifier the host cannot find refuses the whole answer', async ({ assert }) => {
    const { controller, audits } = build({ answers: [answer], ai: withResolver(() => false) })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    // 502 and fatal, for the same reason output_schema_invalid is: the request was
    // well-formed, we were well-behaved, and the answer is not usable. Re-asking
    // buys the same identifier or an invented second one.
    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'reference_unresolved' })
    const failed = audits.at(-1)!
    assert.equal(failed.outcome, 'failed_preflight')
    assert.equal(failed.reason, 'reference_unresolved')
  })

  test('a lookup that will not answer is the host’s outage, not the model’s fault', async ({
    assert,
  }) => {
    const { controller } = build({
      answers: [answer],
      ai: withResolver(() => {
        throw new Error('connection pool exhausted')
      }),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'reference_check_unavailable' })
  })

  test('more references than the budget is refused, not truncated', async ({ assert }) => {
    // One marked field, three elements: the budget is about what the ANSWER carries.
    const listSchema = {
      name: 'invoice',
      schema: {
        type: 'object',
        properties: {
          lines: {
            type: 'array',
            items: {
              type: 'object',
              properties: { sku: { 'type': 'string', 'x-ref': 'part' } },
            },
          },
        },
        required: ['lines'],
      },
    }
    let calls = 0
    const ai = config({
      extract: {
        schemas: { invoice: listSchema },
        maxReferences: 2,
        resolveReference: () => {
          calls++
          return true
        },
      },
    } as unknown as Partial<AiConfig>)
    const { controller } = build({
      answers: ['{"lines":[{"sku":"A"},{"sku":"B"},{"sku":"C"}]}'],
      ai,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'reference_unresolved' })
    assert.equal(calls, 0, 'an answer over the budget costs no lookups at all')
  })

  test('the marks are inert with no resolver, and that default is on the record', async ({
    assert,
  }) => {
    // Fail-OPEN, and the only honest default: with no lookup there is no fact to
    // fail closed against, and refusing every extraction that carries an annotation
    // would punish a host for marking its schema up before wiring the query.
    const { controller } = build({
      answers: [answer],
      ai: config({
        extract: { schemas: { invoice: INVOICE_WITH_REF } },
      } as unknown as Partial<AiConfig>),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
  })

  test('the lookup runs once, after the re-asks rather than inside them', async ({ assert }) => {
    // A re-ask exists to fix a shape the model got wrong, and the model cannot fix
    // an identifier that does not exist. Running the lookup per attempt would put
    // the host's database on the retry path, which is how one document with a
    // thousand line items becomes N times a thousand queries.
    let calls = 0
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":1.0,"po":"PO-77"}', answer],
      ai: withResolver(() => {
        calls++
        return true
      }),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.lengthOf(requests, 2, 'the first answer was re-asked')
    assert.equal(calls, 1)
  })
})

/**
 * Cross-field rules, wired.
 *
 * The runner is tested next door. What these pin is the wiring and the ORDER, which
 * is the part a refactor breaks without failing anything else: rules run before
 * references, so an answer that does not hang together costs no database lookups.
 */
test.group('AiExtractController: rules the answer has to satisfy', () => {
  const answer = '{"number":"F-1","total":"10.00"}'

  const withRules = (predicates: unknown, extra: Record<string, unknown> = {}) =>
    config({
      extract: { schemas: { invoice: INVOICE }, predicates, ...extra },
    } as unknown as Partial<AiConfig>)

  test('a blocking rule that fails refuses, naming the rule', async ({ assert }) => {
    const { controller, audits } = build({
      answers: [answer],
      ai: withRules([{ name: 'lines-sum-to-total', onFail: 'block', check: () => false }]),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'predicate_failed' })
    const failed = audits.at(-1)!
    assert.equal(failed.outcome, 'failed_preflight')
    assert.equal(failed.reason, 'predicate_failed')
  })

  test('a warning rule that fails ships the answer anyway', async ({ assert }) => {
    const { controller } = build({
      answers: [answer],
      ai: withRules([{ name: 'vat-matches-rate', onFail: 'warn', check: () => false }]),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
  })

  test('a rule that throws is the deployment’s own failure, not the model’s', async ({
    assert,
  }) => {
    const { controller } = build({
      answers: [answer],
      ai: withRules([
        {
          name: 'lines-sum-to-total',
          onFail: 'block',
          check: () => {
            throw new TypeError('cannot read amount of undefined')
          },
        },
      ]),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'predicate_check_unavailable' })
  })

  test('rules run BEFORE references, so a failing rule costs no lookups', async ({ assert }) => {
    // The order of the checks is the order of the costs. A rule is arithmetic over an
    // object already in memory; a reference is a query against the host's database.
    let lookups = 0
    const ai = config({
      extract: {
        schemas: { invoice: INVOICE_WITH_REF },
        predicates: [{ name: 'lines-sum-to-total', onFail: 'block', check: () => false }],
        resolveReference: () => {
          lookups++
          return true
        },
      },
    } as unknown as Partial<AiConfig>)
    const { controller } = build({
      answers: ['{"number":"F-1","total":"1.00","po":"PO-77"}'],
      ai,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 502)
    assert.deepEqual(responseFacade.sentBody, { error: 'predicate_failed' })
    assert.equal(lookups, 0, 'the database was never dialed for an answer already refused')
  })

  test('a rule for another schema does not run', async ({ assert }) => {
    let ran = 0
    const ai = config({
      extract: {
        schemas: {
          invoice: INVOICE,
          delivery_note: {
            name: 'delivery_note',
            schema: { type: 'object', properties: { ref: { type: 'string' } } },
          },
        },
        predicates: [
          {
            name: 'notes-only',
            onFail: 'block',
            schemas: ['delivery_note'],
            check: () => {
              ran++
              return false
            },
          },
        ],
      },
    } as unknown as Partial<AiConfig>)
    const { controller } = build({ answers: [answer], ai })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.equal(ran, 0)
  })

  test('no rules declared changes nothing', async ({ assert }) => {
    const { controller } = build({ answers: [answer] })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
  })

  test('the rules run once, after the re-asks rather than inside them', async ({ assert }) => {
    let ran = 0
    const { controller, requests } = build({
      answers: ['{"number":"F-1","total":10.0}', answer],
      ai: withRules([
        {
          name: 'r',
          onFail: 'block',
          check: () => {
            ran++
            return true
          },
        },
      ]),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.lengthOf(requests, 2, 'the first answer was re-asked')
    assert.equal(ran, 1)
  })
})

/**
 * Human review: the answer is held, not refused, and the person who agrees gets back
 * the bytes they agreed to.
 *
 * The property every test here circles is the one the design was rebuilt around. The
 * provider contract carries no temperature and no seed, so re-extracting on the
 * confirming turn would be an independent sample: a person could approve one number
 * and the client receive another, and nothing in the system would notice. So the
 * answer is held and the second turn collects it, which is why several of these tests
 * queue a DIFFERENT second answer and assert it never appears.
 */
const REVIEW_KEY = deriveAiExtractConfirmationMacKey('an-app-key-for-review-specs-000!')

/** A store with a memory, so a held answer can actually be collected later. */
function memoryStore(
  options: {
    failGet?: (key: string) => boolean
    delayGetMs?: number
    failSet?: () => boolean
    delaySetMs?: number
  } = {}
) {
  const map = new Map<string, string>()
  // Every write's lifetime, kept in the order they were written. The double used to
  // declare `set` with THREE parameters, so the ttl argument was dropped on the floor
  // and no spec in the package could observe how long anything lived. That is how the
  // 428 challenge came to be saved at the 60-second replay window while the token it
  // carries lives 300 seconds, with the whole hold group green.
  const ttls: number[] = []
  // And every write's DEATH, as an absolute instant. A ttl alone cannot express "this
  // entry outlives the token it carries", because that property is about when the two
  // clocks started, not about how big either number is: a lifetime resolved a round
  // trip before the write and one resolved at the write differ by the round trip and
  // are both a plausible-looking ttl. Recording `now + ttl` at the moment of the `set`
  // is the only shape that lets an assertion compare an entry against a deadline.
  const deaths: number[] = []
  return {
    get: async (tenantId: string, key: string) => {
      // Reads cost time too, and that is load-bearing rather than realism for its own
      // sake. The epoch read sits between a lifetime resolved by the CALLER and the
      // write it applies to, so it is exactly the term a deadline resolved at the write
      // removes. With only the write delayed, the fixed code and the defect land within
      // microseconds of each other and no assertion can tell them apart.
      if (options.delayGetMs !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, options.delayGetMs))
      }
      // Per KEY, not wholesale. A store that fails every read cannot express a partial
      // outage, and an entry read reaches the epoch first, so a wholesale double sends
      // every one of these specs down the epoch branch and none down the branch it was
      // written for. Round 4 found three specs that had never reached their own subject
      // this way.
      if (options.failGet?.(key) === true) throw new Error('redis down')
      return map.get(`${tenantId}:${key}`)
    },
    // The shared tier, mirroring the same map: this double is the one with a memory, so the honest
    // answer is what that memory holds. It honours `failGet` the way the real adapter does, which
    // is by reporting the tier it could not reach rather than by throwing.
    getShared: async (tenantId: string, key: string): Promise<AiSharedRead> => {
      if (options.failGet?.(key) === true) return { tier: 'unreachable', reason: 'redis down' }
      return { tier: 'shared', value: map.get(`${tenantId}:${key}`) ?? null }
    },
    set: async (tenantId: string, key: string, payload: string, ttlMs: number) => {
      // A write that takes real time, so a lifetime anchored at the WRITE and one
      // anchored at the mint stop being the same number. Without it the challenge's
      // ttl is `TOOL_CONFIRMATION_TTL_MS` either way in a unit run, and an assertion
      // on the constant is green for both — including the version where a slow hold
      // write leaves the cached 428 outliving the token inside it.
      if (options.delaySetMs !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, options.delaySetMs))
      }
      if (options.failSet?.() === true) throw new Error('redis down')
      ttls.push(ttlMs)
      deaths.push(Date.now() + ttlMs)
      map.set(`${tenantId}:${key}`, payload)
    },
    // The shared-tier write, which is the one the durable hold path takes now. It records the same
    // ttl and the same death as `set`, because the lifetime assertions in this file are about what
    // the WRITE was told and must not care which of the two methods the policy selected; a double
    // that recorded only through `set` would have left every one of those cases green over a hold
    // nobody wrote. `failSet` answers `unknown` rather than throwing, mirroring the real adapter,
    // and `unknown` rather than `local-only` because a store that could not write has kept the
    // value nowhere.
    hasSharedTier: async () => true,
    setShared: async (
      tenantId: string,
      key: string,
      payload: string,
      ttlMs: number
    ): Promise<AiSharedWrite> => {
      if (options.delaySetMs !== undefined) {
        await new Promise((resolve) => setTimeout(resolve, options.delaySetMs))
      }
      if (options.failSet?.() === true) return { tier: 'unknown', reason: 'redis down' }
      ttls.push(ttlMs)
      deaths.push(Date.now() + ttlMs)
      map.set(`${tenantId}:${key}`, payload)
      return { tier: 'shared' }
    },
    ttls,
    deaths,
    /**
     * Everything written, for a case whose subject is the BYTES rather than the
     * timing. X1's redaction witness needs it: a mask that reaches the 200 body and
     * not the cached entry is a mask that comes off on the retry, and until this
     * accessor existed no spec in the package could look at what a replay would hand
     * back.
     */
    written: () => [...map.values()],
  }
}

/** A ledger double: the first claim on a key wins, later ones report a replay. */
function fakeLedger(options: { settleFails?: () => boolean } = {}) {
  const claimed: string[] = []
  const settled: string[] = []
  const ledger = {
    claim: async (_tenantId: string, effectKey: string) => {
      if (claimed.includes(effectKey)) {
        // The replay state is DERIVED from whether a settle actually landed, like the
        // real ledger's row. Hard-coding 'settled' made the claimed-but-unsettled row
        // unrepresentable, which is the state a failed settle leaves behind.
        return {
          kind: 'replay' as const,
          state: settled.includes(effectKey) ? ('settled' as const) : ('claimed' as const),
          result: settled.includes(effectKey) ? 'released' : null,
        }
      }
      claimed.push(effectKey)
      return { kind: 'claimed' as const }
    },
    settle: async (_tenantId: string, effectKey: string) => {
      if (options.settleFails?.()) {
        // What the real ledger throws: fail-closed, typed, retryable.
        throw new AIException(
          'tool_action_unavailable',
          'Refusing the action: its at-most-once record could not be written'
        )
      }
      // The real UPDATE is conditional on the row still being `claimed`, so it reports
      // whether THIS call moved it. Modelling that here rather than always returning
      // true is what lets a second release be told it was not the first: the double
      // has to have the property the caller now depends on.
      if (settled.includes(effectKey)) return false
      settled.push(effectKey)
      return true
    },
    fail: async () => {},
  } as unknown as AiActionLedger
  return { ledger, claimed, settled }
}

/** The rule every test below uses: anything over ten thousand needs a person. */
const OVER_LIMIT: AIExtractReviewRule = {
  name: 'total-over-approval-limit',
  when: (value) => Number(value.total) > 10_000,
  summarize: (value) => `Invoice ${String(value.number)} for ${String(value.total)} needs approval`,
}

/**
 * Loud fixed component, so a zero cannot be mistaken for an arithmetic accident.
 *
 * Named rather than inlined because the cases below compare an audited figure
 * AGAINST it. Written as a literal in the assertion, it made a comparison between
 * two literals — true forever, blind to the price book it claimed to be reading.
 */
const REQUEST_FEE_MICROS = 500

function reviewConfig(
  rules: readonly AIExtractReviewRule[] = [OVER_LIMIT],
  /**
   * A governor, off by default. It is a parameter rather than always-on because no spec
   * in this package crossed the two dimensions until now: the review configs wired no
   * `cost`, and every money case wired no `review`, so `#hold`'s `actualCostMicros` was
   * only ever observed as `null === null`. Hard-coding it to null, or to zero, or
   * deleting the sum that feeds it, left the whole suite green.
   */
  cost?: AiConfig['cost']
): AiConfig {
  return config({
    extract: { schemas: { invoice: INVOICE }, review: rules },
    ...(cost === undefined ? {} : { cost }),
  } as Partial<AiConfig>)
}

/** The price book the money group uses, so a held row is priced by the same rules. */
const REVIEW_PRICE_BOOK = {
  priceBook: () => ({
    inputMicrosPerKToken: 1_000,
    outputMicrosPerKToken: 2_000,
    requestMicros: REQUEST_FEE_MICROS,
  }),
} as unknown as AiConfig['cost']

test.group('AiExtractController: human review', () => {
  test('an answer over the threshold is held, and the challenge carries the host sentence', async ({
    assert,
  }) => {
    const { ledger } = fakeLedger()
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig(),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 428)
    const sent = responseFacade.sentBody as Record<string, unknown>
    assert.equal(sent.code, 'tool_confirmation_required')
    assert.equal(sent.schema, 'invoice')
    assert.deepEqual(sent.reasons, [
      {
        rule: 'total-over-approval-limit',
        summary: 'Invoice F-1 for 14500.00 needs approval',
      },
    ])
    assert.isString(sent.token)
    // The answer itself is NOT on the wire. A challenge that carried the object would
    // make the whole control decorative.
    assert.notInclude(JSON.stringify(sent), '"value"')
    // And the row says what really happened: the model ran, so this is neither a
    // completed answer nor a refusal that spent nothing.
    assert.deepEqual(
      audits.map((event) => event.outcome),
      ['intent', 'held_for_review']
    )
    assert.isAbove(audits[1]!.tokens, 0)
  })

  test('the confirming turn returns the HELD bytes and never calls the model again', async ({
    assert,
  }) => {
    const store = memoryStore()
    const { ledger, settled } = fakeLedger()
    // A second answer is queued and must never be seen. If the confirming turn
    // re-extracted, this is the value that would come back.
    const held = build({
      answers: ['{"number":"F-1","total":"14500.00"}', '{"number":"F-1","total":"99999.99"}'],
      ai: reviewConfig(),
      store,
      macKey: REVIEW_KEY,
      ledger,
    })
    const first = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })
    await held.controller.extract(first.ctx)
    const token = (first.responseFacade.sentBody as { token: string }).token

    const second = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
      headers: { 'x-ai-extract-confirmation': token },
    })
    await held.controller.extract(second.ctx)

    assert.equal(second.responseFacade.sentStatus, 200)
    assert.deepEqual(second.responseFacade.sentBody, {
      schema: 'invoice',
      value: { number: 'F-1', total: '14500.00' },
      attempts: 1,
    })
    // One provider call across both turns. This is the assertion the whole design
    // exists for: the person approved 14500.00 and the client received 14500.00.
    assert.lengthOf(held.requests, 1)
    assert.lengthOf(settled, 1)
  })

  test('a token from one document does not release another', async ({ assert }) => {
    const store = memoryStore()
    const { ledger } = fakeLedger()
    const held = build({
      answers: ['{"number":"F-1","total":"14500.00"}', '{"number":"F-2","total":"20000.00"}'],
      ai: reviewConfig(),
      store,
      macKey: REVIEW_KEY,
      ledger,
    })
    const first = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'DOCUMENT ONE' },
      auth: { user: { id: 'u1' } },
    })
    await held.controller.extract(first.ctx)
    const token = (first.responseFacade.sentBody as { token: string }).token

    // The token from document one, presented with document two's body. Without the
    // request digest in the binding this would hand back document one's data.
    const other = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'DOCUMENT TWO' },
      auth: { user: { id: 'u1' } },
      headers: { 'x-ai-extract-confirmation': token },
    })
    await held.controller.extract(other.ctx)

    // REWRITTEN WITH T1, and the new assertion is the stronger one. This used to assert
    // a 403 `tool_confirmation_invalid`, which T1 removes: a token that authorizes
    // nothing now means the same as no token, so the request is served down the
    // ordinary path. The property the title names is unchanged and is what is checked
    // here instead, directly: document ONE's data is not handed back. The old
    // assertion would have passed on a 403 from any cause at all, including one that
    // had nothing to do with the binding, while this one fails if the leak happens.
    // 428 and not 200: the ordinary path runs, document two's own total trips the same
    // review rule, and a FRESH challenge is issued for it. That is the behaviour the
    // review gate is for, reached here rather than short-circuited by a refusal.
    assert.equal(other.responseFacade.sentStatus, 428)
    const served = JSON.stringify(other.responseFacade.sentBody)
    // THE PROPERTY THE TITLE NAMES, asserted on the bytes: document one's figure is
    // nowhere in what document two's request received. The old assertion was a status
    // code, which would have passed on a 403 from any cause at all.
    assert.notInclude(served, '14500.00')
    // And the token it got back is its own, not the one it presented.
    assert.notInclude(served, token)
    // The declared price of the change: a real extraction ran rather than being
    // refused, so the provider was called twice.
    assert.lengthOf(held.requests, 2)
  })

  test('a rule that does not fire changes nothing at all', async ({ assert }) => {
    const { ledger } = fakeLedger()
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"90.00"}'],
      ai: reviewConfig(),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    assert.equal(responseFacade.sentStatus, 200)
    assert.deepEqual(
      audits.map((event) => event.outcome),
      ['intent', 'completed']
    )
  })

  test('a firing rule with the machinery unwired refuses, and does NOT ship the answer', async ({
    assert,
  }) => {
    // The failure that matters. A deployment with review declared but no key or no
    // ledger must not quietly fall back to returning the document.
    const { controller } = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig(),
      store: memoryStore(),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'tool_action_unavailable' })
  })

  test('a rule that throws is the host rail failing, not the answer failing', async ({
    assert,
  }) => {
    const { ledger } = fakeLedger()
    const { controller } = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig([
        {
          name: 'broken-rule',
          when: () => {
            throw new Error('the limits table is unreachable')
          },
          summarize: () => 'never rendered',
        },
      ]),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'review_check_unavailable' })
  })

  test('a summarizer that returns nothing refuses rather than showing a blank', async ({
    assert,
  }) => {
    const { ledger } = fakeLedger()
    const { controller } = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig([{ name: 'silent-rule', when: () => true, summarize: () => '' }]),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)
    assert.equal(responseFacade.sentStatus, 503)
    assert.deepEqual(responseFacade.sentBody, { error: 'review_check_unavailable' })
  })

  test('a refusal AFTER the model ran is audited with what it really spent', async ({ assert }) => {
    // Not strictly about review, and it is here because review is the third gate to
    // sit after the call. The failure row used to report zero tokens and zero cost on
    // the reasoning that a refusal spends nothing, which stopped being true the day
    // the ANSWER started being judged.
    const { ledger } = fakeLedger()
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig([
        {
          name: 'broken-rule',
          when: () => {
            throw new Error('down')
          },
          summarize: () => 'never rendered',
        },
      ]),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const failure = audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(failure)
    assert.isAbove(failure!.tokens, 0)
  })
})

test.group('AiExtractController: the derivation trace', () => {
  test('a completed row accounts for the fields and the rules that ran', async ({ assert }) => {
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"90.00"}'],
      ai: config({
        extract: {
          schemas: { invoice: INVOICE },
          predicates: [
            { name: 'lines-sum-to-total', onFail: 'block', check: () => true },
            { name: 'vat-matches-rate', onFail: 'warn', check: () => false },
          ],
        },
      } as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: CANARY },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const completed = audits.find((event) => event.outcome === 'completed')
    assert.isString(completed!.derivation)
    const trace = JSON.parse(completed!.derivation!) as {
      fields: { path: string }[]
      rules: { name: string; verdict: string }[]
    }
    assert.deepEqual(
      trace.fields.map((field) => field.path),
      ['number', 'total']
    )
    // The warn that FAILED is on the record, which is the whole reason somebody
    // declares a warn instead of a block.
    assert.deepEqual(trace.rules, [
      { name: 'lines-sum-to-total', onFail: 'block', verdict: 'held' },
      { name: 'vat-matches-rate', onFail: 'warn', verdict: 'failed' },
    ] as unknown as { name: string; verdict: string }[])
    // The intent row precedes the answer, so it has nothing to account for.
    assert.isNull(audits.find((event) => event.outcome === 'intent')!.derivation)
    // And nothing the document said is anywhere in it.
    assert.notInclude(completed!.derivation!, CANARY)
    assert.notInclude(completed!.derivation!, 'F-1')
  })

  test('a held row names the review rule that fired, never its sentence', async ({ assert }) => {
    const { ledger } = fakeLedger()
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig(),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const held = audits.find((event) => event.outcome === 'held_for_review')
    const trace = JSON.parse(held!.derivation!) as { review: string[] }
    assert.deepEqual(trace.review, ['total-over-approval-limit'])
    // The sentence went to the person deciding and belongs to that moment. The amount
    // it named must not survive in the trail.
    assert.notInclude(held!.derivation!, '14500.00')
  })
})

/**
 * What a refusal reports as spent, one case per gate that can refuse AFTER the model
 * has been paid.
 *
 * There was a single test for this and it passed for the wrong reason. It drove a
 * REVIEW rule, and review is the one post-answer gate that runs outside `#extract`,
 * so it was the only case where the figures were ever assigned. Every other gate
 * throws from inside `#extract`, skipped the assignment, and audited an answer that
 * cost three model calls as zero tokens over zero attempts. A table with one row
 * covered the one row that worked.
 *
 * Each case here is a gate that refuses after at least one paid call, so each must
 * report tokens and attempts above zero. Reverting the meter to a binding assigned
 * from `#extract`'s return turns all of them red at once, which is the property the
 * old single test could not have.
 */
test.group('AiExtractController: a refusal after the model reports what it cost', () => {
  const REFUSALS = [
    {
      label: 'a blocking cross-field rule that fails',
      code: 'predicate_failed',
      answers: ['{"number":"F-1","total":"90.00"}'],
      extract: {
        schemas: { invoice: INVOICE },
        predicates: [{ name: 'lines-sum-to-total', onFail: 'block', check: () => false }],
      },
      minAttempts: 1,
    },
    {
      label: 'a cross-field rule that throws',
      code: 'predicate_check_unavailable',
      answers: ['{"number":"F-1","total":"90.00"}'],
      extract: {
        schemas: { invoice: INVOICE },
        predicates: [
          {
            name: 'lines-sum-to-total',
            onFail: 'block',
            check: () => {
              throw new Error('down')
            },
          },
        ],
      },
      minAttempts: 1,
    },
    {
      label: 'an identifier the host cannot find',
      code: 'reference_unresolved',
      answers: ['{"number":"F-1","total":"1.00","po":"PO-77"}'],
      extract: { schemas: { invoice: INVOICE_WITH_REF }, resolveReference: () => false },
      minAttempts: 1,
    },
    {
      label: 'a reference resolver that throws',
      code: 'reference_check_unavailable',
      answers: ['{"number":"F-1","total":"1.00","po":"PO-77"}'],
      extract: {
        schemas: { invoice: INVOICE_WITH_REF },
        resolveReference: () => {
          throw new Error('pool exhausted')
        },
      },
      minAttempts: 1,
    },
    {
      label: 'a repair loop that never produces a valid answer',
      code: 'output_schema_invalid',
      // Three answers the schema refuses: the first call plus every re-ask, all paid.
      answers: ['{"number":1}', '{"number":2}', '{"number":3}'],
      extract: { schemas: { invoice: INVOICE }, maxRepairAttempts: 2 },
      // The one case that proves attempts is counted per call and not per request.
      minAttempts: 2,
    },
  ] as const

  for (const refusal of REFUSALS) {
    test(`${refusal.label} is audited with the tokens and attempts it really used`, async ({
      assert,
    }) => {
      const { controller, audits } = build({
        answers: [...refusal.answers],
        ai: config({ extract: refusal.extract } as unknown as Partial<AiConfig>),
      })
      const { ctx } = fakeHttpContext({
        tenant: fakeTenant,
        body: { schema: 'invoice', text: 'FACTURE' },
        auth: { user: { id: 'u1' } },
      })

      await controller.extract(ctx)

      const failure = audits.find((event) => event.outcome === 'failed_preflight')
      assert.isDefined(failure, `expected a failure row for ${refusal.code}`)
      assert.equal(failure!.reason, refusal.code)
      assert.isAbove(failure!.tokens, 0, 'the model ran, so the row must not read zero tokens')
      assert.isAtLeast(
        failure!.attempts,
        refusal.minAttempts,
        'every started call is an attempt, including the one that was refused'
      )
    })
  }

  test('a refusal BEFORE the model is dialed still reports zero', async ({ assert }) => {
    // ANTI-INERT for the pair above. If the meter reported something on every path the
    // assertions would pass without meaning anything, so pin the other side: a schema
    // this deployment does not declare never reaches a provider, and zero is the truth.
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"90.00"}'],
      ai: config({ extract: { schemas: { invoice: INVOICE } } } as unknown as Partial<AiConfig>),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'nosuch', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const failure = audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(failure)
    assert.equal(failure!.tokens, 0)
    assert.equal(failure!.attempts, 0)
  })
})

/**
 * What the audit row says a refusal COST, with a governor actually configured.
 *
 * Every other controller group runs with `cost` absent, so `enforceCostGate` returns
 * null and `actualCostMicros` is null on every row: the branch that decides the number
 * is never evaluated by anything. That is not a gap in coverage, it is a gap in
 * meaning. Round 1 fixed the metering rule and its mutant survived a fully green
 * suite for exactly this reason; round 2 then found the fixed rule reading the wrong
 * counter, which the same blind spot hid a second time.
 *
 * So these wire a price book, and they assert money.
 */
test.group('AiExtractController: what a refusal cost, with a governor wired', () => {
  const withCost = (extract: unknown) =>
    config({
      extract,
      cost: {
        priceBook: () => ({
          inputMicrosPerKToken: 1_000,
          outputMicrosPerKToken: 2_000,
          requestMicros: REQUEST_FEE_MICROS,
        }),
      },
    } as unknown as Partial<AiConfig>)

  test('each repair attempt holds LESS, so a wallet that can afford the request is not denied', async ({
    assert,
  }) => {
    // X8'S WITNESS, and the plant SURVIVED without it: pinning the controller at
    // `nextCallHold(plan.cost, 1)`, which is the shipped over-hold exactly, left all 2925 cases
    // green. The arithmetic has a contracts spec; nothing proved the controller passes its
    // ATTEMPT NUMBER, which is where the defect was.
    //
    // WHAT THE DEFECT IS. `worstCaseMicros` is what all N calls can commit, and every attempt
    // reserved it. Attempt one holds the whole aggregate, settles what it actually spent and gives
    // the rest back; attempt two then asks for the whole aggregate again against a wallet short by
    // what attempt one spent, and is refused a request the gate had already approved for N. The
    // hold and the aggregate were two quantities sharing one number, which reads as correct right
    // up to the moment the two jobs disagree.
    //
    // The double records what it was handed, because the real spine's only use of the figure is
    // `rail.reserve(tenant, plan.quota, hold)`, and a fake rail asserting a refusal would be
    // asserting a rail's arithmetic rather than this controller's wiring.
    const watch: SpineWatch = {}
    const { controller } = build({
      // Three answers that all fail validation, so all three attempts run and each one holds.
      answers: ['{"number":1}', '{"number":2}', '{"number":3}'],
      ai: withCost({ schemas: { invoice: INVOICE }, maxRepairAttempts: 2 }),
      watch,
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const holds = watch.holds ?? []
    assert.lengthOf(holds, 3, 'three attempts, three holds')
    assert.isAbove(holds[0]!, holds[1]!, 'attempt two holds less than attempt one')
    assert.isAbove(holds[1]!, holds[2]!, 'and attempt three less again')
  })

  test('a spine refusal before any byte is audited at zero, not at the request fee', async ({
    assert,
  }) => {
    // The defect round 2 found. `attempts` is incremented at the top of the call
    // closure, before the spine is asked anything, so a refusal that never dialed
    // still looked like one attempt, and `meter(0)` is the request fee plus the whole
    // estimated input charge. During a five-minute provider outage a thousand refused
    // extractions wrote a thousand charges nobody made, onto an append-only trail,
    // beside the estimate they are the only check on.
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"90.00"}'],
      ai: withCost({ schemas: { invoice: INVOICE } }),
      refusal: { error: 'provider_circuit_open' },
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const failure = audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(failure)
    assert.equal(failure!.reason, 'provider_circuit_open')
    assert.equal(failure!.actualCostMicros, 0, 'a call that never left the process costs nothing')
    // The two counters disagreeing IS the fix: one attempt was started, zero dialed.
    // Without this line the case passes for a controller that simply never counts.
    assert.equal(failure!.attempts, 1, 'the attempt was started, which is what attempts means')
    assert.isNotNull(failure!.estimatedCostMicros)
  })

  test('a refusal the spine made AFTER dialing is audited at what it was charged', async ({
    assert,
  }) => {
    // Round 3's finding, and the inverse of round 2's. `failed_preflight` is returned a
    // second time from step 3 of the spine whenever the run never committed — after the
    // producer dialed the provider and the call threw, timed out, or came back with a
    // refusal stop before the first content fragment. `#settleAndRelease` has already
    // run by then and charged meter(0): the per-request fee plus the whole estimated
    // input charge. The vendor bills it and the tenant's budget is debited.
    //
    // The fix that stopped over-reporting refusals that never dialed started
    // under-reporting these, which is the direction that hides money: across a provider
    // incident every request that actually reached the provider records zero, and the
    // reconciliation cannot close. The spine now reports what it settled instead of the
    // controller guessing from a tag that cannot answer.
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"90.00"}'],
      ai: withCost({ schemas: { invoice: INVOICE } }),
      refusal: { error: 'provider_unavailable', afterDialing: true },
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const failure = audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(failure)
    assert.equal(failure!.reason, 'provider_unavailable')
    assert.isAbove(
      failure!.actualCostMicros ?? 0,
      0,
      'the provider was reached and the rail was debited, so the row must not read zero'
    )
    // Pinning the VALUE, not just "above zero", is what stops a later change from
    // reporting some other positive number and still passing. 531 is the 500-micro
    // request fee plus the estimated input charge for this prompt: `meter(0)` is not
    // the fee alone, which is the whole reason a zero-token call is not a free one.
    assert.equal(failure!.actualCostMicros, 531)
    // The input side, read from the ROW rather than restated as arithmetic. The line
    // that used to sit here was `isAbove(531 - 500, 0)`, which is `31 > 0`: two
    // literals, unfalsifiable by any change to this package, and carrying a message
    // claiming to guard exactly the property it could not see. Deleting the whole
    // input side of the price book left it green. It is the same class of thing this
    // suite deleted two of next door, written as arithmetic instead of as `X >= X`.
    assert.isAbove(
      failure!.actualCostMicros ?? 0,
      REQUEST_FEE_MICROS,
      'meter(0) is the fee PLUS the estimated input charge, which is why a zero-token call is not free'
    )
    assert.equal(failure!.tokens, 0, 'nothing was produced, which is why meter(0) applies')
  })

  test('a repair loop reports the SUM of what each attempt spent', async ({ assert }) => {
    // Two properties in one case, because they fail together and neither had a guard.
    //
    // The sum: `spend.micros` accumulates with `+=`, and nothing pinned that. Changing
    // it to `=` keeps only the last attempt and stays green against every other case
    // here, since they all make exactly one call.
    //
    // And the reason summing is right at all: the per-request fee is charged per CALL,
    // so three attempts owe it three times. Any expression of the form
    // `meter(totalTokens)` folds it in once and cannot produce this number — which is
    // what the completed and held rows were still computing after the failure row had
    // been moved off it.
    const { controller, audits } = build({
      answers: ['{"number":1}', '{"number":2}', '{"number":3}'],
      ai: withCost({ schemas: { invoice: INVOICE }, maxRepairAttempts: 2 }),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const failure = audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(failure)
    assert.equal(failure!.reason, 'output_schema_invalid')
    assert.isAtLeast(failure!.attempts, 3, 'three paid calls, which is the point of the case')

    // Each attempt settles the fee plus its own input charge, so the total is strictly
    // more than any single attempt and strictly more than one metering of the tokens.
    const perAttemptFloor = REQUEST_FEE_MICROS
    assert.isAtLeast(
      failure!.actualCostMicros ?? 0,
      perAttemptFloor * 3,
      'the fee is owed once per call, so keeping only the last attempt under-reports it'
    )
  })

  test('the hold covers every attempt the request is allowed to make', async ({ assert }) => {
    // The invariant, stated as the two rows can show it: what the request RESERVED is
    // never less than what its attempts SETTLED. It was false for every repair loop,
    // and the reason it never showed is that the output side of the estimate usually
    // dwarfs the rest. A long document inverts that, which is the ordinary shape of an
    // extraction: 24 000 characters of invoice against a 1024-token answer, so the
    // input charge and the request fee are most of the bill and both are owed once per
    // CALL. `settle` clamps to the reservation, so the overrun does not overspend, it
    // stops being recorded: the budget reads healthy while the tenant is billed past a
    // ceiling the gate presents as per-request.
    const document = 'FACTURE '.repeat(3_000)

    // One attempt, priced and settled. The baseline both halves are measured against.
    const single = build({
      answers: ['{"number":"F-1","total":"90.00"}'],
      ai: withCost({ schemas: { invoice: INVOICE }, maxRepairAttempts: 0 }),
    })
    const first = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: document },
      auth: { user: { id: 'u1' } },
    })
    await single.controller.extract(first.ctx)
    assert.equal(first.responseFacade.sentStatus, 200)
    const once = single.audits.find((event) => event.outcome === 'completed')
    assert.isDefined(once)
    assert.equal(once!.attempts, 1)

    // The same document and the same price book, allowed three attempts and using all
    // three. Nothing about the prompt the gate priced has changed: the cost stage runs
    // once, before any attempt, so the per-call figure is identical to the run above.
    const looped = build({
      answers: ['{"number":1}', '{"number":2}', '{"number":3}'],
      ai: withCost({ schemas: { invoice: INVOICE }, maxRepairAttempts: 2 }),
    })
    const second = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: document },
      auth: { user: { id: 'u1' } },
    })
    await looped.controller.extract(second.ctx)
    const thrice = looped.audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(thrice)
    assert.equal(thrice!.attempts, 3)

    // Three calls cost three times one call, exactly, because each one settles the fee
    // plus the whole input charge plus its own output.
    assert.equal(
      thrice!.actualCostMicros,
      (once!.actualCostMicros ?? 0) * 3,
      'each attempt is a whole priced call, so three of them cost three times one'
    )
    // So the estimate has to scale the same way. This is the equality the old spelling
    // could not produce: it scaled the output term alone and left the fee and the input
    // charge reserved once.
    assert.equal(
      thrice!.estimatedCostMicros,
      (once!.estimatedCostMicros ?? 0) * 3,
      'the reservation for three attempts is three whole calls, not one call with a longer answer'
    )
    assert.isAtLeast(
      thrice!.estimatedCostMicros ?? 0,
      thrice!.actualCostMicros ?? 0,
      'a request may never commit more than the reservation the gate admitted it on'
    )
    // Anti-inert: the case is only worth anything while the fixed side dominates. If a
    // later change shrinks the document or inflates the output cap, the equality above
    // starts holding for the broken arithmetic too and this stops guarding anything.
    assert.isAbove(
      (once!.actualCostMicros ?? 0) * 2,
      (once!.estimatedCostMicros ?? 0) - (once!.actualCostMicros ?? 0),
      'the fixed side must outweigh the unused output allowance, or the case cannot fail'
    )
  })

  test('a COMPLETED row after re-asks reports the sum too, not one metering', async ({
    assert,
  }) => {
    // The case that separates the two expressions, and the reason the previous one
    // could not: with a single call, `meter(tokens)` and "what the spine settled" are
    // the same number, so every other case here passes either way. A repair loop that
    // eventually SUCCEEDS is the shape where they diverge — three calls, three fees —
    // and it lands on the completed row, which is the row that kept the old derivation
    // after the failure row had been moved off it.
    const { controller, audits } = build({
      answers: ['{"number":1}', '{"number":2}', '{"number":"F-1","total":"90.00"}'],
      ai: withCost({ schemas: { invoice: INVOICE }, maxRepairAttempts: 2 }),
    })
    const { ctx, responseFacade } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)
    assert.equal(responseFacade.sentStatus, 200)

    const completed = audits.find((event) => event.outcome === 'completed')
    assert.isDefined(completed)
    assert.equal(completed!.attempts, 3)
    assert.isAtLeast(
      completed!.actualCostMicros ?? 0,
      REQUEST_FEE_MICROS * 3,
      'three calls owe the per-request fee three times; one metering folds it in once'
    )
  })

  test('a refusal after a real call is audited at what the call actually spent', async ({
    assert,
  }) => {
    // ANTI-INERT for the case above: if the meter reported zero on every path, the
    // assertion there would hold for a broken implementation. A blocking rule refuses
    // AFTER the model answered, so this row must carry a positive figure.
    const { controller, audits } = build({
      answers: ['{"number":"F-1","total":"90.00"}'],
      ai: withCost({
        schemas: { invoice: INVOICE },
        predicates: [{ name: 'lines-sum-to-total', onFail: 'block', check: () => false }],
      }),
    })
    const { ctx } = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })

    await controller.extract(ctx)

    const failure = audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(failure)
    assert.equal(failure!.reason, 'predicate_failed')
    assert.isAbove(
      failure!.actualCostMicros ?? 0,
      0,
      'the provider was dialed and answered, so the row owes the fee and the input'
    )
  })
})

/**
 * A held turn 1 under the client's own `Idempotency-Key`.
 *
 * `perform` returned straight after the hold, so nothing was ever written under the
 * caller's key, and the one request most likely to involve a slow human round trip
 * was the one request with no retry safety at all. A 428 lost to a dropped connection
 * cost a second extraction, a second `held_for_review` row, and a second token minted
 * over an independently sampled answer, so which number the person approved depended
 * on which of the two tokens they were shown.
 */
test.group('AiExtractController: a lost challenge is replayed, not re-extracted', () => {
  const holdWith = (
    answers: readonly string[],
    // DERIVED from the double rather than restated. A second copy of this shape is how
    // an option the store grows stays invisible to every case that goes through here.
    storeOptions: Parameters<typeof memoryStore>[0] = {},
    buildOptions: { failAuditOn?: AiExtractionAuditEvent['outcome'] } = {}
  ) => {
    const { ledger } = fakeLedger()
    const store = memoryStore(storeOptions)
    return {
      ...build({
        answers: [...answers],
        ai: reviewConfig(),
        store,
        macKey: REVIEW_KEY,
        ledger,
        ...buildOptions,
      }),
      store,
    }
  }

  const ask = (headers?: Record<string, string>) =>
    fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
      ...(headers ? { headers } : {}),
    })

  test('the same key replays the same challenge and the same token', async ({ assert }) => {
    // The second answer must never be seen. If the retry re-extracted, the token would
    // be minted over 99999.99 and the person would approve a different number.
    const held = holdWith([
      '{"number":"F-1","total":"14500.00"}',
      '{"number":"F-1","total":"99999.99"}',
    ])

    const first = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(first.ctx)
    assert.equal(first.responseFacade.sentStatus, 428)
    const token = (first.responseFacade.sentBody as { token: string }).token

    const retry = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(retry.ctx)

    assert.equal(retry.responseFacade.sentStatus, 428, 'the challenge replays as a challenge')
    assert.deepEqual(retry.responseFacade.sentBody, first.responseFacade.sentBody)
    assert.equal((retry.responseFacade.sentBody as { token: string }).token, token)
    // The assertion the whole thing is for: one call to the provider across both turns.
    assert.lengthOf(held.requests, 1)
    // And exactly one hold on the record, not two.
    assert.lengthOf(
      held.audits.filter((event) => event.outcome === 'held_for_review'),
      1
    )
  })

  test('the challenge is kept as long as the answer it points at, not for the replay window', async ({
    assert,
  }) => {
    // Round 2's critical finding. Saving the challenge at all was the first fix; it
    // was then saved through the ordinary best-effort path, which hard-codes the
    // service's 60-second replay window, while the token it carries advertises 300
    // seconds and the hold it addresses lives 360. So the retry protection expired
    // four minutes before the thing it protects, and a 428 lost at t=90s replayed as
    // a whole second extraction: a second charge, a second held_for_review row, and a
    // second token over an independently sampled answer, with the FIRST token still
    // verifying — the binding is over tenant, principal, schema and body, identical
    // for both mints. Two live capabilities over two different numbers.
    //
    // No configuration closed it either: the host knob tops out at exactly the token's
    // life, and raising it lengthens the window for every response on the service.
    //
    // The first correction over-shot and gave the challenge the HOLD's lifetime, which
    // is longer than the token's on purpose. That served a 428 whose token had already
    // expired: presented, skipped by the verifier, and answered with a fatal 403 while
    // the answer was still collectable — a wasted human approval on top of the
    // extraction. The entry is worth what the token inside it is worth.
    //
    // The second correction is the anchor. `TOOL_CONFIRMATION_TTL_MS` starts the clock
    // at the WRITE, and the token started its at the mint; everything in between (the
    // fail-closed hold write, and formerly an audit insert) was time the entry outlived
    // it by. So the write's lifetime is what is LEFT of the token, and the store here
    // takes 40ms per write precisely so the two stop being the same number.
    const held = holdWith(['{"number":"F-1","total":"14500.00"}'], {
      delaySetMs: 40,
      delayGetMs: 200,
    })
    const attempt = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(attempt.ctx)

    // Two writes, two different lifetimes, and the difference is the point: the answer
    // has to outlive the token, and the challenge must not.
    assert.lengthOf(held.store.ttls, 2)
    assert.equal(held.store.ttls[0], AI_REVIEW_HOLD_TTL_MS, 'the hold keeps its full life')
    const challengeTtl = held.store.ttls[1]!
    assert.isBelow(
      challengeTtl,
      TOOL_CONFIRMATION_TTL_MS,
      'anchored at the write, this is exactly the constant and the entry outlives its token'
    )

    // The property itself, and it names no constant. The entry must die no later than
    // the token it carries, and not meaningfully before it either: the challenge is
    // read from the response, so this compares what the STORE was told against what the
    // CLIENT was promised, with nothing in between that a mutation could satisfy by
    // agreeing with itself.
    //
    // The previous pair of assertions was a ten-second-wide band around a forty
    // millisecond effect, so `Date.now() + 9_000` at the resolution site passed both
    // while making the cached 428 expire nine seconds BEFORE its token — a retry in
    // that gap misses the cache and runs a second paid extraction with a second live
    // confirmation, which is the double mint this entry exists to prevent.
    const promised = (attempt.responseFacade.sentBody as { expiresAt: number }).expiresAt
    // 120ms sits between the two worlds and is derived from neither. Resolved at the
    // write, the entry dies one WRITE latency past the token (40ms here) — the residue
    // of a store that speaks in durations, which no code in this package can remove.
    // Resolved by the caller, as it was, it dies one write AND one epoch READ past it
    // (240ms here), because the read happens in between. The gap between 40 and 240 is
    // what this case exists to see, so the store is told to make both cost real time.
    assert.isAtMost(
      held.store.deaths[1]!,
      promised + 120,
      'the cached challenge must not outlive the token it hands out'
    )
    assert.isAtLeast(
      held.store.deaths[1]!,
      promised - 250,
      'nor die meaningfully before it, which would silently reopen the double mint'
    )
    // The ordering read from what the STORE received, not from the constants. The
    // version of this line that compared `AI_REVIEW_HOLD_TTL_MS` against
    // `TOOL_CONFIRMATION_TTL_MS` asserted nothing about the controller at all: the
    // first is DEFINED as the second plus a margin, so it reduced to "the margin is
    // positive" and would have held with both call sites writing the wrong numbers.
    assert.isAbove(
      held.store.ttls[0]!,
      challengeTtl,
      'the answer has to outlive the token, or an approval lands on nothing'
    )
  })

  test('what is left of the token is what the entry gets, and nothing left refuses', ({
    assert,
  }) => {
    // The branch the case above cannot reach: five minutes would have to pass between
    // two adjacent lines of `#hold`. It is a free function for exactly that reason —
    // an unreachable branch is the shape of thing this package keeps finding broken,
    // and here it is three arguments and three cases.
    assert.equal(remainingLifetimeMs(1_000, 400), 600)

    // Zero and past-zero both refuse. Clamping instead would be worse than it looks:
    // several stores read a ttl of 0 as "no expiry", so the entry the retention bound
    // most wants reaped would be the one that never is.
    for (const now of [1_000, 1_200]) {
      let code = 'DID NOT THROW'
      try {
        remainingLifetimeMs(1_000, now)
      } catch (error) {
        code = error instanceof AIException ? error.aiCode : `NOT AN AIException: ${error}`
      }
      assert.equal(code, 'tool_action_unavailable', `at now=${now}`)
    }
    assert.isTrue(new AIException('tool_action_unavailable', 't').isRetryable())
  })

  test('one extraction is billed on one row, even when the challenge write then fails', async ({
    assert,
  }) => {
    // Round 6, found by five independent reviewers and introduced by round 5's own fix.
    //
    // Moving the `held_for_review` append above the challenge write was right, and the
    // reviewers that walked every failure boundary agreed. But it created a pairing that
    // could not happen before: the settling row lands, the challenge write throws, and
    // the gate chain's `auditFailure` reports the SAME mutable meter again. Two rows, one
    // extraction, the same non-zero figure — and the row set carries no correlation
    // column, so nothing tells an operator they are one request. Summing
    // `actual_cost_micros` against the vendor invoice then over-bills the tenant by the
    // whole cost of every extraction that hit the window, in a burst, correlated with a
    // Redis incident.
    //
    // `actual_cost_micros` is counted once. `#release` and `#replay` both hard-code zero
    // with that reason written at the line; this is the one site that could not know
    // whether it was first.
    const { ledger } = fakeLedger()
    let writes = 0
    const held = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig([OVER_LIMIT], REVIEW_PRICE_BOOK),
      // The hold lands; the challenge does not. That is the window.
      store: memoryStore({ failSet: () => ++writes > 1 }),
      macKey: REVIEW_KEY,
      ledger,
    })
    await held.controller.extract(ask({ 'idempotency-key': 'k-1' }).ctx)

    const settling = held.audits.find((event) => event.outcome === 'held_for_review')
    const failure = held.audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(settling, 'the row was written before the challenge, on purpose')
    assert.isDefined(failure, 'and the challenge write failed after it')

    assert.isAtLeast(
      settling!.actualCostMicros!,
      REQUEST_FEE_MICROS,
      'the settling row carries the money, because it got there first'
    )
    assert.equal(
      failure!.actualCostMicros,
      0,
      'and the failure row accounts for none of it a second time'
    )
    // Zero, not null: null means no governor ever priced this, which is a different
    // claim and one an operator reconciling a bill reads differently. Both are asserted
    // because pinning only the first is satisfied by returning null.
    assert.isNotNull(failure!.actualCostMicros)

    // The property itself, stated as the sum an operator would actually compute.
    const billed = held.audits.reduce((total, event) => total + (event.actualCostMicros ?? 0), 0)
    assert.equal(
      billed,
      settling!.actualCostMicros,
      'the trail must bill one extraction once, whatever rows it took to describe it'
    )
  })

  test('a held answer reports what it actually cost, when a governor is wired', async ({
    assert,
  }) => {
    // The dimension nothing crossed. Every review case in this file wired no `cost`, and
    // every money case wired no `review`, so the `held_for_review` row's own
    // `actualCostMicros` was only ever compared as null against null. Three separate
    // mutations of the source survived that: returning null from the cost helper,
    // hard-coding zero into this row, and deleting the `+=` that accumulates the spend.
    //
    // A held answer is the one row on this path that carries the money, because the
    // release row deliberately records zero — counted once, on the hold. So if this row
    // is wrong, the extraction is unpriced everywhere, against a quota already debited.
    const { ledger } = fakeLedger()
    const held = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig([OVER_LIMIT], REVIEW_PRICE_BOOK),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    await held.controller.extract(ask({ 'idempotency-key': 'k-1' }).ctx)

    const row = held.audits.find((event) => event.outcome === 'held_for_review')
    assert.isDefined(row, 'the answer was held, so there is a row to price')
    assert.isNotNull(row!.actualCostMicros, 'a governor priced this call; null means nobody did')
    // At least the fixed fee, read from the price book rather than restated: the model
    // ran and the provider was paid, so any figure below the per-request charge is one
    // that lost the call. Zero and null are the two values the surviving mutations
    // produced, and both are excluded here.
    assert.isAtLeast(row!.actualCostMicros!, REQUEST_FEE_MICROS)
  })

  test('an audit outage leaves nothing collectable, because the row comes first', async ({
    assert,
  }) => {
    // The ordering claim `#hold` makes, driven rather than asserted about itself.
    //
    // The previous commit put the audit append LAST so that the challenge write became
    // the last thing that could fail, reasoning that a row announcing a review nobody
    // was offered is worse than no row. The mirror is worse and it is reachable:
    // `auditFailure` writes nothing when the failing code is `audit_write_failed`, so
    // an outage AFTER the challenge had landed left no row of either kind while the
    // client walked away with a live token in a durably cached 428. The retry replays
    // it, a person approves, `#release` succeeds, and the trail reads intent ->
    // replayed -> completed: a release with no request. `held_for_review` is also the
    // only row on this path carrying the extraction's cost, model, latency and
    // derivation, so the money vanished with it against a debited quota.
    //
    // With the append first, an audit outage refuses BEFORE the address the client
    // would come back to exists, so there is nothing to collect and no token in play.
    const held = holdWith(
      ['{"number":"F-1","total":"14500.00"}'],
      {},
      {
        failAuditOn: 'held_for_review',
      }
    )
    const attempt = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(attempt.ctx)

    assert.equal(attempt.responseFacade.sentStatus, 503)
    assert.equal(attempt.responseFacade.sends, 1, 'and the 428 never went out ahead of the refusal')
    // ONE write reached the store: the hold. The challenge — the address a retry would
    // be served from — was never written, so the retry re-extracts into a fresh and
    // fully audited hold instead of collecting an answer nothing recorded.
    assert.lengthOf(
      held.store.ttls,
      1,
      'the challenge must not be stored once the row that accounts for it could not be'
    )
    assert.lengthOf(
      held.audits.filter((event) => event.outcome === 'held_for_review'),
      0,
      'the append is what failed, so of course no row landed'
    )
    // And no failure row either, which is correct rather than an oversight: the writer
    // already tripped its own guard, and re-auditing an audit outage only double-trips
    // it. That is exactly why the ordering has to do the work — with the append last,
    // this same silence covered a capability that HAD been handed out.
    assert.lengthOf(
      held.audits.filter((event) => event.outcome === 'failed_preflight'),
      0
    )
  })

  test('a challenge the store will not take refuses, instead of promising a retry', async ({
    assert,
  }) => {
    // The write half of the double mint, and the half that was left undone. Hardening
    // the READ of this entry closed the retry path from one side; the write stayed on
    // `save`, which returns void after silently skipping an outage OR an oversized
    // payload. So the client was handed a 428 inviting a retry that nothing had agreed
    // to serve, and the retry re-extracted: a second charge, a second hold, a second
    // live token over an independently sampled answer.
    //
    // The oversized case is not even intermittent — a host with long review summaries
    // loses retry safety on every 428 it ever sends, with nothing anywhere saying so.
    let writes = 0
    const held = holdWith(['{"number":"F-1","total":"14500.00"}'], {
      // The HOLD lands; the challenge does not. That ordering is the one that matters:
      // it is the state where an answer exists, a token was minted for it, and the
      // address the client would come back to was never written.
      failSet: () => ++writes > 1,
    })

    const first = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(first.ctx)

    assert.equal(first.responseFacade.sentStatus, 503)
    assert.deepEqual(first.responseFacade.sentBody, { error: 'idempotency_store_unavailable' })
    // ONE send. `sentStatus` and `sentBody` keep only the LAST write, so a version that
    // sent the 428 first and then refused over the top reads identically here — and the
    // defect is precisely that the client would already be holding the token. This
    // package has been bitten by that shape once before, in `#release`, which is why
    // the facade counts at all; a guard about "refused INSTEAD of delivered" that reads
    // the last state rather than counting is not a guard.
    assert.equal(
      first.responseFacade.sends,
      1,
      'the challenge must never go out before the store has agreed to keep it'
    )
    assert.lengthOf(
      held.audits.filter((event) => event.outcome === 'held_for_review'),
      1,
      'the row was written first, on purpose: evidence before capability'
    )
    // The ordering, and it is the opposite of what the previous commit chose. Putting
    // the append last made the challenge write the last thing that could fail, so no
    // row could ever announce a review nobody was offered — but the mirror is reachable
    // and worse: `auditFailure` writes nothing when the code is `audit_write_failed`,
    // so an audit outage after the challenge landed left NO row of either kind while
    // the client held a live token, and the eventual release audited as a release with
    // no request. Over-reporting a control that fired is the conservative direction for
    // an audit trail; under-reporting one inverts what the trail is for. The money
    // still shows up either way, because the spend meter is written when the spend
    // happens rather than assembled from a return value that a throw skips.
    const failure = held.audits.find((event) => event.outcome === 'failed_preflight')
    assert.isDefined(failure)
    assert.equal(failure!.reason, 'idempotency_store_unavailable')
    assert.isAtLeast(failure!.tokens, 1, 'the model ran, and the row has to say so')
  })

  test('an ordinary answer still gets the ordinary replay window', async ({ assert }) => {
    // ANTI-INERT. Handing every write the review lifetime would satisfy the case above
    // and would quietly six-fold the retention of every cached answer in the
    // deployment, which is the opposite mistake and the one a DPO would find.
    const store = memoryStore()
    const { controller } = build({
      answers: ['{"number":"F-1","total":"1.00"}'],
      store,
    })
    await controller.extract(ask({ 'idempotency-key': 'k-2' }).ctx)

    assert.deepEqual(store.ttls, [DEFAULT_AI_IDEMPOTENCY_TTL_MS])
    assert.notEqual(store.ttls[0], AI_REVIEW_HOLD_TTL_MS)
  })

  test('a store that cannot answer on the RETRY refuses, rather than extracting twice', async ({
    assert,
  }) => {
    // The sibling read that was left fail-open when the hold's was fixed, and the more
    // dangerous of the two. A blip on the retry path reads as "no challenge was
    // cached", so the whole chain runs again: a second provider charge, a second
    // held_for_review row, and a second token minted over an independently sampled
    // answer while the first is still spendable. Two live capabilities over two
    // different numbers is exactly what caching the challenge was introduced to stop.
    let down = false
    const held = holdWith(
      ['{"number":"F-1","total":"14500.00"}', '{"number":"F-1","total":"99999.99"}'],
      {
        failGet: () => down,
      }
    )

    await held.controller.extract(ask({ 'idempotency-key': 'k-1' }).ctx)
    assert.lengthOf(held.requests, 1)

    down = true
    const retry = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(retry.ctx)

    assert.equal(retry.responseFacade.sentStatus, 503)
    assert.deepEqual(retry.responseFacade.sentBody, { error: 'idempotency_store_unavailable' })
    assert.lengthOf(held.requests, 1, 'the provider must not be dialed a second time')
    assert.lengthOf(
      held.audits.filter((event) => event.outcome === 'held_for_review'),
      1,
      'and there must not be a second hold to approve'
    )
  })

  test('a store that cannot answer during a release is a retryable outage, not a dead token', async ({
    assert,
  }) => {
    // The hold is WRITTEN fail-closed because there is no useful degraded mode for
    // "come back for something we did not keep", and was then READ on the replay
    // cache's fail-open policy, whose degraded value is null. `#release` cannot tell
    // that null from an expired entry, so it took the fatal branch: a 403 telling the
    // person the answer is gone and the document must be submitted again, burning a
    // paid extraction and a human decision while the hold sat in the store,
    // collectable, for another four minutes. A blip is now a 503 and the same token
    // works a moment later.
    let down = false
    const held = holdWith(['{"number":"F-1","total":"14500.00"}'], { failGet: () => down })

    const first = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(first.ctx)
    const token = (first.responseFacade.sentBody as { token: string }).token

    down = true
    const release = ask({ 'x-ai-extract-confirmation': token })
    await held.controller.extract(release.ctx)

    assert.equal(release.responseFacade.sentStatus, 503)
    assert.deepEqual(release.responseFacade.sentBody, {
      error: 'idempotency_store_unavailable',
    })

    // And the token is still good: the whole point of not answering 403.
    down = false
    const retry = ask({ 'x-ai-extract-confirmation': token })
    await held.controller.extract(retry.ctx)
    assert.equal(retry.responseFacade.sentStatus, 200)
  })

  test('the replayed token still releases the answer that was held', async ({ assert }) => {
    // The challenge is only worth replaying if what comes back still works. Collect
    // with the token from the RETRY, which is the one a client that lost the first
    // response would actually hold.
    const held = holdWith([
      '{"number":"F-1","total":"14500.00"}',
      '{"number":"F-1","total":"99999.99"}',
    ])

    const first = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(first.ctx)
    const retry = ask({ 'idempotency-key': 'k-1' })
    await held.controller.extract(retry.ctx)
    const token = (retry.responseFacade.sentBody as { token: string }).token

    const release = ask({ 'x-ai-extract-confirmation': token })
    await held.controller.extract(release.ctx)

    assert.equal(release.responseFacade.sentStatus, 200)
    assert.deepEqual(release.responseFacade.sentBody, {
      schema: 'invoice',
      value: { number: 'F-1', total: '14500.00' },
      attempts: 1,
    })
    assert.lengthOf(held.requests, 1)
  })

  test('a DIFFERENT document under the same key is refused, never handed the challenge', async ({
    assert,
  }) => {
    // ANTI-INERT. Saving the challenge must not turn the key into a wildcard: the
    // stored `op` binds the request digest, so a second document under a reused key is
    // the ordinary conflict, not a free token for an answer it never produced.
    const held = holdWith([
      '{"number":"F-1","total":"14500.00"}',
      '{"number":"F-2","total":"14500.00"}',
    ])

    await held.controller.extract(ask({ 'idempotency-key': 'k-1' }).ctx)

    const other = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'A DIFFERENT DOCUMENT' },
      auth: { user: { id: 'u1' } },
      headers: { 'idempotency-key': 'k-1' },
    })
    await held.controller.extract(other.ctx)

    assert.equal(other.responseFacade.sentStatus, 422)
    assert.deepEqual(other.responseFacade.sentBody, { error: 'idempotency_key_reused' })
  })

  test('no key means no replay, and the model runs again', async ({ assert }) => {
    // The other direction: idempotency is opt-in per request, and a caller that sends
    // no key gets what it asked for rather than a cached challenge it never addressed.
    const held = holdWith([
      '{"number":"F-1","total":"14500.00"}',
      '{"number":"F-2","total":"14500.00"}',
    ])

    await held.controller.extract(ask().ctx)
    await held.controller.extract(ask().ctx)

    assert.lengthOf(held.requests, 2)
  })
})

/**
 * The order in which a release refuses.
 *
 * `settle` fails closed with a typed 503 and the gate chain RENDERS an AIException as
 * the response, so settling AFTER the send meant writing a second response over one
 * already on the wire and skipping the `completed` row. The trail recorded a failure
 * for a delivery that had happened, and the claim stayed at `claimed` until the ledger
 * TTL reaped it, leaving no evidence at all.
 */
test.group('AiExtractController: a release refuses before it delivers', () => {
  const holdAndRelease = async (settleFails: () => boolean) => {
    const { ledger, settled } = fakeLedger({ settleFails })
    const harness = build({
      answers: ['{"number":"F-1","total":"14500.00"}'],
      ai: reviewConfig(),
      store: memoryStore(),
      macKey: REVIEW_KEY,
      ledger,
    })
    const first = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })
    await harness.controller.extract(first.ctx)
    const token = (first.responseFacade.sentBody as { token: string }).token
    const release = () =>
      fakeHttpContext({
        tenant: fakeTenant,
        body: { schema: 'invoice', text: 'FACTURE' },
        auth: { user: { id: 'u1' } },
        headers: { 'x-ai-extract-confirmation': token },
      })
    return { ...harness, settled, release }
  }

  test('a settle that fails refuses instead of delivering, and writes no completed row', async ({
    assert,
  }) => {
    const h = await holdAndRelease(() => true)
    const attempt = h.release()
    await h.controller.extract(attempt.ctx)

    assert.equal(attempt.responseFacade.sentStatus, 503)
    assert.deepEqual(attempt.responseFacade.sentBody, { error: 'tool_action_unavailable' })
    // ONCE. Reading only the final state cannot tell a refusal from a delivery that was
    // overwritten by one: sending the answer and then settling wrote 200 and then 503
    // over it, and every assertion above still passed. The count is what makes this
    // guard bite, and it is the whole defect in one number.
    assert.equal(attempt.responseFacade.sends, 1, 'the answer must not go out before the settle')
    assert.lengthOf(
      h.audits.filter((event) => event.outcome === 'completed'),
      0
    )
  })

  test('a retry after a failed settle finishes the claimed row and is the FIRST release', async ({
    assert,
  }) => {
    // The half that keying on `claim.kind` alone got wrong. The first attempt claimed
    // and could not settle, so the row sits at `claimed`; only a later attempt reading
    // the replay verdict can finish it, and that delivery is the first to complete, not
    // a repeat of one.
    let broken = true
    const h = await holdAndRelease(() => broken)
    await h.controller.extract(h.release().ctx)
    broken = false

    const retry = h.release()
    await h.controller.extract(retry.ctx)

    assert.equal(retry.responseFacade.sentStatus, 200)
    assert.deepEqual(retry.responseFacade.sentBody, {
      schema: 'invoice',
      value: { number: 'F-1', total: '14500.00' },
      attempts: 1,
    })
    assert.lengthOf(h.settled, 1)
    const completed = h.audits.filter((event) => event.outcome === 'completed')
    assert.lengthOf(completed, 1)
    assert.equal(completed[0]!.reason, 'review_released')
  })

  test('a release AFTER a settled one is reported as a repeat', async ({ assert }) => {
    // ANTI-INERT for the reason above. `review_released_again` still has to happen for
    // the case it was written for, or the distinction is decorative.
    const h = await holdAndRelease(() => false)
    await h.controller.extract(h.release().ctx)
    const second = h.release()
    await h.controller.extract(second.ctx)

    assert.equal(second.responseFacade.sentStatus, 200)
    const completed = h.audits.filter((event) => event.outcome === 'completed')
    assert.lengthOf(completed, 2)
    assert.deepEqual(
      completed.map((event) => event.reason),
      ['review_released', 'review_released_again']
    )
    // Settled exactly once across both, which is what the fence is for.
    assert.lengthOf(h.settled, 1)
  })

  test('two releases at the same instant produce ONE first delivery', async ({ assert }) => {
    // The case the sequential pair above cannot reach, and the one the claim's verdict
    // gets wrong. A double-clicked approve, or a client retrying on timeout while the
    // first request is still in flight: both `claim` calls resolve before either
    // settles, so the loser's replay verdict reads `claimed` — the winner's row, not
    // yet settled — and deriving "was I first" from that has both answering yes. One
    // hold then reconciles against two first deliveries.
    //
    // Only the conditional UPDATE can arbitrate, so this asserts the reasons rather
    // than the count: two `completed` rows is correct and expected, because both
    // requests really did deliver the bytes. What must not happen is two of them
    // claiming to be the delivery that finished the hold.
    const h = await holdAndRelease(() => false)
    const first = h.release()
    const second = h.release()

    await Promise.all([h.controller.extract(first.ctx), h.controller.extract(second.ctx)])

    assert.equal(first.responseFacade.sentStatus, 200)
    assert.equal(second.responseFacade.sentStatus, 200)

    const reasons = h.audits
      .filter((event) => event.outcome === 'completed')
      .map((event) => event.reason)
    assert.lengthOf(reasons, 2)
    assert.lengthOf(
      reasons.filter((reason) => reason === 'review_released'),
      1,
      'exactly one delivery finished the hold, whatever the read said'
    )
    assert.lengthOf(
      reasons.filter((reason) => reason === 'review_released_again'),
      1
    )
    assert.lengthOf(h.settled, 1)
  })
})

/**
 * A rule is a question, not an edit.
 *
 * The rules used to receive the live extracted object with nothing stopping a write.
 * The derivation trace, the answered-field count and the serialized answer are all
 * taken from that object, so a rule that normalised a field in passing made the
 * account and the answer two snapshots of different things.
 */
test.group('AiExtractController: host rules cannot rewrite the answer', () => {
  const withPredicate = (
    schema: Record<string, unknown>,
    answer: string,
    check: (value: Record<string, unknown>) => boolean
  ) => {
    const harness = build({
      answers: [answer],
      ai: config({
        extract: {
          schemas: { invoice: schema },
          predicates: [{ name: 'rule-under-test', onFail: 'block', check }],
        },
      } as unknown as Partial<AiConfig>),
    })
    const call = fakeHttpContext({
      tenant: fakeTenant,
      body: { schema: 'invoice', text: 'FACTURE' },
      auth: { user: { id: 'u1' } },
    })
    return { ...harness, call }
  }

  const NESTED = {
    name: 'invoice',
    description: 'An invoice whose identifiers sit one level down',
    schema: {
      type: 'object',
      properties: {
        head: {
          type: 'object',
          properties: { number: { type: 'string' } },
          required: ['number'],
        },
      },
      required: ['head'],
    },
  }

  test('a rule that writes to the answer is the deployment own failure', async ({ assert }) => {
    const h = withPredicate(INVOICE, '{"number":"F-1","total":"90.00"}', (value) => {
      // The realistic shape of this mistake: normalise before comparing.
      value.total = String(value.total).trim()
      return true
    })
    await h.controller.extract(h.call.ctx)

    assert.equal(h.call.responseFacade.sentStatus, 503)
    assert.deepEqual(h.call.responseFacade.sentBody, { error: 'predicate_check_unavailable' })
    const failure = h.audits.find((event) => event.outcome === 'failed_preflight')
    assert.equal(failure!.reason, 'predicate_check_unavailable')
  })

  test('nested objects are frozen too, not just the top level', async ({ assert }) => {
    // ANTI-INERT for the depth. A shallow freeze would leave every nested object
    // writable, which is exactly where a line-items normaliser writes.
    const h = withPredicate(NESTED, '{"head":{"number":"F-1"}}', (value) => {
      const head = value.head as Record<string, unknown>
      head.number = 'REWRITTEN'
      return true
    })
    await h.controller.extract(h.call.ctx)

    assert.equal(h.call.responseFacade.sentStatus, 503)
    assert.deepEqual(h.call.responseFacade.sentBody, { error: 'predicate_check_unavailable' })
  })

  test('a rule that only reads is unaffected, and the answer ships unchanged', async ({
    assert,
  }) => {
    // The other direction, so the freeze cannot be mistaken for "rules are broken now".
    const h = withPredicate(
      INVOICE,
      '{"number":"F-1","total":"90.00"}',
      (value) => Number(value.total) < 1_000
    )
    await h.controller.extract(h.call.ctx)

    assert.equal(h.call.responseFacade.sentStatus, 200)
    assert.deepEqual(h.call.responseFacade.sentBody, {
      schema: 'invoice',
      value: { number: 'F-1', total: '90.00' },
      attempts: 1,
    })
  })
})
