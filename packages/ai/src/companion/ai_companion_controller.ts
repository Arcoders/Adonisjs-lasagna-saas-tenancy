import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { runAiGateChain } from '../access/gate_chain.js'
import { httpStreamTarget } from '../stream/stream_extension.js'
// From the kernel and no longer from the spine beside it: `stream_extension.ts` stopped declaring a
// second `RunExtension` when wave 6 moved the seam, so this takes sol's.
import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'
import type CompanionStreamRunner from './companion_stream.js'
import { type CompanionStreamResult } from './companion_stream.js'
import {
  companionTokenMac,
  companionUserMac,
  deriveAiCompanionMacKey,
  mintCompanionSession,
  readCompanionToken,
  verifyCompanionHandle,
} from './companion_token.js'
import { matchImageSignature, resolveVisionSettings } from '../images/image_gate.js'
import {
  auditPrincipalMac,
  type PrincipalMac,
  noopCompanionAuditSink,
  type AiCompanionAuditSink,
} from '../audit/audit_seam.js'
import { companionChannel, companionSourceHash } from './companion_session.js'
import type AiCompanionSessionStore from './companion_session.js'
import type AiCompanionLimiter from './companion_limiter.js'
import type AiCompanionBus from './companion_bus.js'
import type TenantLivenessWatcher from '../access/tenant_liveness_watcher.js'
import type AiRateLimiter from '../cost/ai_rate_limiter.js'
import { DISABLED_AI_RATE_LIMITER } from '../cost/ai_rate_limiter.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import type { AICompanionConfig, AiConfig } from '../config/define_config.js'
import type { CompanionSessionRecord } from './companion_envelope.js'
import {
  AI_COMPANION_HEADER,
  AI_COMPANION_HOOK_TIMEOUT_MS,
  AI_COMPANION_LEASE_TTL_FACTOR,
  AI_COMPANION_RATE_LIMIT_OP,
  AI_COMPANION_SESSION_HEADER,
  AI_COMPANION_SESSION_ID_MAX_LENGTH,
  DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE,
  DEFAULT_AI_COMPANION_PAYLOAD_BYTES,
  DEFAULT_AI_COMPANION_SESSION_TTL_MS,
  DEFAULT_AI_COMPANION_STREAMS_PER_USER,
  DEFAULT_AI_COMPANION_TOKEN_TTL_MS,
  DEFAULT_HEARTBEAT_MS,
  MAX_AI_COMPANION_HANDOFF_PER_MINUTE,
  MAX_AI_COMPANION_PAYLOAD_BYTES,
  MAX_AI_COMPANION_SESSION_TTL_MS,
  MAX_AI_COMPANION_STREAMS_PER_USER,
  MAX_AI_COMPANION_TOKEN_TTL_MS,
  aiCompanionPayloadMetric,
  aiCompanionSessionMetric,
} from '../config/constants.js'

/**
 * The two halves of a companion session: a desktop that waits, and a phone that
 * posts once.
 *
 * They are one controller because they are one feature with one set of bounds, and
 * two modules would have meant two copies of the settings resolution and two places
 * to keep the payload rules in step. They are two very different requests, though,
 * and the difference is worth stating: `attach` runs the full AI gate chain behind
 * the host's middleware, with a principal and a membership gate. `handoff` runs
 * outside all of that, authenticated by a single-use token and nothing else, which
 * makes it the only surface in this package an anonymous caller can reach.
 *
 * Everything about the handoff's ordering follows from that. The rate limit comes
 * first, because it is what keeps the token guard a detection signal rather than a
 * volume knob anybody can hold down. The token burn comes before the host's hooks,
 * so a caller with no valid capability can never make a deployment's own policy code
 * run at whatever rate it likes. And the bytes are read before the declared content
 * type is believed, because a declared type is whatever the client typed.
 *
 * Instantiated per request, stateless.
 */

/** The resolved, clamped companion bounds. See {@link resolveCompanionSettings}. */
export interface CompanionSettings {
  readonly enabled: boolean
  readonly sessionTtlMs: number
  readonly tokenTtlMs: number
  readonly maxStreamsPerUser: number
  readonly payloadMaxBytes: number
  readonly handoffPerMinute: number
  /** Empty means every format the package can name from its leading bytes. */
  readonly acceptedMediaTypes: ReadonlySet<string>
  /** Derived from the heartbeat, never a second written number. */
  readonly leaseTtlMs: number
}

/**
 * Fold `config.ai.companion` into resolved bounds.
 *
 * Every value is clamped toward strictness here as well as refused at boot, which is
 * the two-layer discipline the vision settings already use: boot validation is what
 * a host sees, and this is what holds if a value ever reaches the request path
 * without having been through it.
 *
 * The lease TTL is DERIVED from the heartbeat rather than configured. A lease that
 * expires before the interval that refreshes it would drop a live stream's slot; a
 * second number a host could set independently is exactly how those two get out of
 * step.
 */
export function resolveCompanionSettings(
  companion: AICompanionConfig | undefined,
  heartbeatMs: number = DEFAULT_HEARTBEAT_MS
): CompanionSettings {
  return {
    enabled: companion?.enabled === true,
    sessionTtlMs: clamp(
      companion?.sessionTtlMs,
      DEFAULT_AI_COMPANION_SESSION_TTL_MS,
      MAX_AI_COMPANION_SESSION_TTL_MS
    ),
    tokenTtlMs: clamp(
      companion?.tokenTtlMs,
      DEFAULT_AI_COMPANION_TOKEN_TTL_MS,
      MAX_AI_COMPANION_TOKEN_TTL_MS
    ),
    maxStreamsPerUser: clamp(
      companion?.maxStreamsPerUser,
      DEFAULT_AI_COMPANION_STREAMS_PER_USER,
      MAX_AI_COMPANION_STREAMS_PER_USER
    ),
    payloadMaxBytes: clamp(
      companion?.payloadMaxBytes,
      DEFAULT_AI_COMPANION_PAYLOAD_BYTES,
      MAX_AI_COMPANION_PAYLOAD_BYTES
    ),
    handoffPerMinute: clamp(
      companion?.handoffPerMinute,
      DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE,
      MAX_AI_COMPANION_HANDOFF_PER_MINUTE
    ),
    acceptedMediaTypes: new Set(
      (companion?.acceptedMediaTypes ?? []).map((type) => type.toLowerCase())
    ),
    leaseTtlMs: heartbeatMs * AI_COMPANION_LEASE_TTL_FACTOR,
  }
}

function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < 1) return fallback
  return Math.min(value, ceiling)
}

export interface AiCompanionControllerDeps {
  store: AiCompanionSessionStore
  bus: AiCompanionBus
  limiter: AiCompanionLimiter
  runner: CompanionStreamRunner
  liveness: TenantLivenessWatcher
  config: AiConfig | undefined
  /** The host's APP_KEY, passed in so the MAC derivation stays a function of its inputs. */
  appKey: string | undefined
  /** The per-key request rate limiter. Default: a disabled limiter. */
  rateLimiter?: AiRateLimiter
  /** The attribution seam. Default: the no-op sink. */
  audit?: AiCompanionAuditSink | undefined
  /** Runs a host hook under a deadline with an AbortSignal. Required for the hook to be safe. */
  runExtension: RunExtension
  policyEngine?: AiPolicyEngine | undefined
  emitMetric?: ((tenantId: string, name: string, value: number) => void | Promise<void>) | undefined
}

/** What the desktop's POST body may carry. Everything else is ignored. */
interface AttachBody {
  /** A previously minted `<sessionId>.<mac>` handle, to resume rather than open. */
  readonly handle: string | null
}

/** What `authorize` resolved for the attach: who is asking, in the two forms needed. */
interface AttachIdentity {
  readonly principal: string
  readonly principalHash: PrincipalMac
  readonly userMac: string
  readonly macKey: Buffer
}

export default class AiCompanionController {
  constructor(private readonly deps: AiCompanionControllerDeps) {}

  /**
   * `POST /ai/companion`: the desktop's stream.
   *
   * On the gate chain like every other operation, because it is an authenticated,
   * tenant-scoped request and the chain is the one place the order of the gates
   * lives. Most of its stages are `null` and each one says why: a companion attach
   * chooses no provider, ships nothing anywhere and costs no money, so residency,
   * selection and pricing have nothing to judge.
   */
  async attach(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config
    const settings = resolveCompanionSettings(
      ai?.companion,
      ai?.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
    )
    // Filled in as the request learns them, so the failure row can say which session
    // a refusal was about even when the refusal happened before the stream existed.
    let sessionId: string | null = null
    let identity: AttachIdentity | null = null

    await runAiGateChain<AttachIdentity, AttachBody, null, null>({
      op: 'companion',
      ctx,
      config: ai,
      policyEngine: this.deps.policyEngine,
      liveness: this.deps.liveness,
      stages: {
        // The operation's own gate: a companion session has an OWNER, so an
        // unidentifiable caller is refused rather than degraded. Chat can fall back
        // to an anonymous stream; this cannot, because the per-user cap has no key
        // and a reattach has nobody to compare against.
        authorize: ({ tenant }) => {
          identity = this.#identify(ctx, tenant, ai)
          return Promise.resolve(identity)
        },
        validate: () => parseAttachBody(ctx.request.body()),
        // Nothing to replay: the stream IS the state, and re-running it is exactly
        // what a reconnect is supposed to do.
        replay: null,
        // No provider and no model. A companion stream never dials anything.
        select: null,
        // Residency governs where data may travel, and this data travels between two
        // devices of the same user through one Redis the deployment already runs.
        residency: null,
        // The cap is the control here, and it is a cross-replica lease rather than a
        // per-key window: refusing a fourth tab is about held sockets, not about a
        // rate. It is taken inside `perform`, where the session id that identifies
        // the lease exists.
        rateLimit: null,
        // Free. No tokens, no currency, nothing to hold.
        cost: null,
        // The row that matters is written when the stream ENDS, because what an
        // operator asks about later is whether the scan arrived. An intent row here
        // would say a desktop opened a channel, which the delivery row already
        // implies and the absence of which says nothing anybody asks.
        intent: null,
        perform: async ({ tenant, auth, body, signal }) => {
          const opened = await this.#openOrResume(tenant, auth, body, settings)
          sessionId = opened.sessionId
          const startedAt = Date.now()

          const admission = await this.deps.limiter.acquire({
            tenantId: tenant.id,
            userMac: auth.userMac,
            sessionId: opened.sessionId,
            cap: settings.maxStreamsPerUser,
            leaseTtlMs: settings.leaseTtlMs,
          })
          if (!admission.ok) {
            emitAiGuardEvent('guard.ai_companion_stream_cap', {
              tenantId: tenant.id,
              metadata: { live: admission.live, cap: admission.cap },
            })
            this.#emit(tenant.id, aiCompanionSessionMetric('refused'))
            throw new AIException(
              'companion_too_many_streams',
              'Refusing the request: this principal already holds the maximum number of ' +
                'companion streams. Close one and try again.'
            )
          }

          const result = await this.deps.runner.run({
            tenantId: tenant.id,
            sessionId: opened.sessionId,
            target: httpStreamTarget(ctx),
            record: opened.record,
            ready: opened.ready,
            channel: companionChannel(tenant.id, opened.sessionId),
            lease: admission.lease,
            lastEventId: ctx.request.header('last-event-id'),
            livenessSignal: signal,
            heartbeatMs: ai?.heartbeatMs,
          })

          await this.#auditStream(tenant.id, auth.principalHash, opened, result, startedAt)
        },
      },
      auditFailure: ({ tenant }, error) =>
        this.#auditFailure(tenant.id, identity, sessionId, error),
    })
  }

  /**
   * `POST /ai/companion/handoff`: the phone's one write.
   *
   * Deliberately NOT on the gate chain, and the reason is structural rather than
   * stylistic: the chain opens with the membership gate, and there is no principal on
   * this request for it to judge. Running it would mean either refusing every handoff
   * or acknowledging away the one control the chain exists to run. So this handler
   * writes its own short sequence, and the sequence is the security:
   *
   *  1. bound the headers, which costs nothing and refuses the cheapest attacks;
   *  2. resolve the tenant, which the rate-limit key needs;
   *  3. rate-limit, before anything that emits, stores or runs host code;
   *  4. burn the token, which is one atomic delete and is the fence;
   *  5. read the session, so the host's hook is given one that exists;
   *  6. inspect the bytes, because the declared type is a claim;
   *  7. run the host hook, then write.
   *
   * Steps 4 and 7 are in that order on purpose. The design's first draft ran the
   * host's hooks before the burn, which handed an anonymous caller an amplifier for
   * whatever lookup the host wrote in them.
   */
  async handoff(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config
    const settings = resolveCompanionSettings(
      ai?.companion,
      ai?.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
    )
    const startedAt = Date.now()

    // Syntactic bounds first, with no guard emission and no store touched. A header
    // that is the wrong shape is not "a token that did not resolve", and treating it
    // as one would let anybody hold the detection counter up for free.
    const token = readCompanionToken(ctx.request.header(AI_COMPANION_HEADER))
    const sessionId = readSessionId(ctx.request.header(AI_COMPANION_SESSION_HEADER))
    if (token === null || sessionId === null) {
      // Answered here rather than thrown, and with no audit row, because no tenant
      // has been resolved yet: there is nothing to attribute a row to, and reaching
      // for one would mean resolving a tenant for a request that has already failed
      // the cheapest check there is.
      ctx.response.status(403).send({ error: 'companion_token_invalid' })
      return
    }

    const tenant = await resolveHandoffTenant(ctx)
    const sessionHash = companionSourceHash(sessionId)

    // Bounded before anything else that costs. Keyed on the session rather than on
    // the caller, because the caller is anonymous and anything derived from them is
    // theirs to vary; a session id is minted by this package and a legitimate one
    // needs a handful of attempts at most.
    try {
      await (this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check({
        op: AI_COMPANION_RATE_LIMIT_OP,
        tenantId: tenant.id,
        fingerprint: sessionId,
      })
    } catch (error) {
      if (!(error instanceof AIException)) throw error
      // The one refusal on this route that writes NO audit row, and the exception is
      // deliberate. A row per refused request would turn the limiter into an
      // amplifier for database writes, which is the exact harm it is here to prevent:
      // the whole point of bounding this endpoint is that a flood costs the
      // deployment nothing. The counter behind `guard.ai_rate_limited` is what an
      // operator watches instead, and it is already bumped by the limiter itself.
      ctx.response.status(error.httpStatus).send({ error: error.aiCode })
      return
    }

    try {
      const macKey = this.#macKey()
      const tokenMac = companionTokenMac(macKey, tenant.id, sessionId, token)
      const burned = await this.deps.store.claimToken({ tenantId: tenant.id, sessionId, tokenMac })
      if (!burned) {
        emitAiGuardEvent('guard.ai_companion_token_invalid', {
          tenantId: tenant.id,
          // `presented: true` and nothing else. The token itself never reaches a log
          // line, a span or a metric label, which is what keeps a leaked credential
          // from leaking a second time through the machinery that noticed it.
          metadata: { presented: true },
        })
        throw new AIException(
          'companion_token_invalid',
          'Refusing the handoff: that pairing token has already been used, has expired, or ' +
            'was never minted for this session.'
        )
      }

      const record = await this.deps.store.read({ tenantId: tenant.id, sessionId })
      if (record === undefined) {
        throw new AIException(
          'companion_session_invalid',
          'Refusing the handoff: that session is not open. It expired, or it was erased.'
        )
      }
      if (record === null) {
        this.#emit(tenant.id, aiCompanionPayloadMetric('unreadable'))
        throw new AIException(
          'companion_payload_unreadable',
          'The session was written by a different build of this service. Try again in a moment.'
        )
      }

      const payload = this.#admitPayload(ctx, tenant, settings, ai)
      await this.#askHost(ctx, tenant, record, payload, sessionId)

      const outcome = await this.deps.store.attachPayload({
        tenantId: tenant.id,
        sessionId,
        payload: {
          mediaType: payload.mediaType,
          data: payload.data,
          byteLength: payload.byteLength,
          receivedAt: Date.now(),
        },
      })
      if (outcome !== 'written') {
        // A write that did not land is not an error the phone can act on differently,
        // but the reasons are different things to an operator, so the refusal code
        // stays honest and the metric names the reason ONLY when there is one.
        //
        // `no_session` deliberately emits nothing here. It is an ordinary expiry or a
        // key already gone, and the catch below counts it as `refused` like any other
        // refusal. Folding it into `tombstoned` would file every timed-out scan under
        // "an erasure swept this session", which is the one label on this family an
        // auditor might act on.
        if (outcome === 'unreadable' || outcome === 'tombstoned') {
          this.#emit(tenant.id, aiCompanionPayloadMetric(outcome))
        }
        throw new AIException(
          outcome === 'unreadable' ? 'companion_payload_unreadable' : 'companion_session_invalid',
          outcome === 'unreadable'
            ? 'The session was written by a different build of this service. Try again in a moment.'
            : 'Refusing the handoff: that session is no longer open.'
        )
      }

      // Announced last, because a channel message is a latency optimisation: a
      // desktop that never hears it still gets the payload from its own reconcile
      // read one heartbeat later. A publish that fails is not a failed handoff.
      await this.deps.bus
        .publish({
          channel: companionChannel(tenant.id, sessionId),
          message: String(record.rev + 1),
        })
        .catch(() => {})

      this.#emit(tenant.id, aiCompanionPayloadMetric('accepted'))
      await this.#audit().append({
        tenantId: tenant.id,
        principalHash: null,
        sessionHash,
        stage: 'handoff',
        outcome: 'completed',
        reason: null,
        mediaType: payload.mediaType,
        rev: record.rev + 1,
        occurredAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      })
      ctx.response.status(202).send({ accepted: true })
    } catch (error) {
      if (!(error instanceof AIException)) throw error
      this.#emit(tenant.id, aiCompanionPayloadMetric('refused'))
      await this.#audit().append({
        tenantId: tenant.id,
        principalHash: null,
        sessionHash,
        stage: 'handoff',
        outcome: 'failed_preflight',
        reason: error.aiCode,
        mediaType: null,
        rev: 0,
        occurredAt: new Date().toISOString(),
        latencyMs: Date.now() - startedAt,
      })
      ctx.response.status(error.httpStatus).send({ error: error.aiCode })
    }
  }

  /** Who is asking, in the three forms the rest of the attach needs. */
  #identify(
    ctx: HttpContext,
    tenant: TenantModelContract,
    ai: AiConfig | undefined
  ): AttachIdentity {
    const principal = resolvePrincipal(ctx, ai)
    if (principal === null) {
      throw new AIException(
        'companion_denied',
        'Refusing the request: a companion session belongs to a person, and this request ' +
          'carries no principal to own it. Wire config.ai.resolvePrincipal, or authenticate ' +
          'the request.'
      )
    }
    const macKey = this.#macKey()
    return {
      principal,
      principalHash: auditPrincipalMac(tenant.id, principal),
      userMac: companionUserMac(macKey, tenant.id, principal),
      macKey,
    }
  }

  /** Resume the session a handle names, or mint a new one. */
  async #openOrResume(
    tenant: TenantModelContract,
    identity: AttachIdentity,
    body: AttachBody,
    settings: CompanionSettings
  ): Promise<OpenedSession> {
    if (body.handle === null) {
      const minted = mintCompanionSession(identity.macKey, {
        tenantId: tenant.id,
        userMac: identity.userMac,
      })
      const record = await this.deps.store.open({
        tenantId: tenant.id,
        sessionId: minted.sessionId,
        tokenMac: minted.tokenMac,
        owner: identity.userMac,
        principalHash: identity.principalHash,
        sessionTtlMs: settings.sessionTtlMs,
        tokenTtlMs: settings.tokenTtlMs,
      })
      return {
        sessionId: minted.sessionId,
        record,
        ready: {
          sessionId: minted.sessionId,
          handle: minted.handle,
          expiresAt: record.expiresAt,
          token: minted.token,
        },
      }
    }

    // A handle whose MAC does not verify against THIS request's tenant and principal
    // is somebody presenting a read capability that was not minted for them. Both
    // halves are demanded, so a bare session id lifted from a log resolves to
    // nothing at all.
    const resolved = verifyCompanionHandle(identity.macKey, body.handle, {
      tenantId: tenant.id,
      userMac: identity.userMac,
    })
    if (resolved === null) {
      emitAiGuardEvent('guard.ai_companion_session_invalid', {
        tenantId: tenant.id,
        metadata: { reason: 'handle_unverified' },
      })
      throw new AIException(
        'companion_session_invalid',
        'Refusing the request: that session handle does not verify for this principal.'
      )
    }

    const record = await this.deps.store.read({
      tenantId: tenant.id,
      sessionId: resolved.sessionId,
    })
    // An expired session is ordinary operation and trips NO guard: the handle was
    // genuine, the session simply died. Only a handle that never verified is worth
    // an operator's attention.
    if (record === undefined) {
      throw new AIException(
        'companion_session_invalid',
        'That session is no longer open. Start a new one.'
      )
    }
    if (record === null) {
      this.#emit(tenant.id, aiCompanionPayloadMetric('unreadable'))
      throw new AIException(
        'companion_payload_unreadable',
        'That session was written by a different build of this service. Try again in a moment.'
      )
    }
    // The MAC already binds the handle to this principal, so this is the second
    // fence rather than the first. It matters on the day the MAC key is rotated
    // while sessions are live: a handle minted under the old key would fail to
    // verify, and a handle minted under the new one against a record somebody else
    // owns would fail here.
    if (record.owner !== identity.userMac) {
      emitAiGuardEvent('guard.ai_companion_session_invalid', {
        tenantId: tenant.id,
        metadata: { reason: 'owner_mismatch' },
      })
      throw new AIException(
        'companion_session_invalid',
        'Refusing the request: that session belongs to a different principal.'
      )
    }

    return {
      sessionId: resolved.sessionId,
      record,
      // No token on a resume. Two live write capabilities for one session would both
      // pass their own burn, so the second phone to post would silently overwrite the
      // first one's document.
      ready: {
        sessionId: resolved.sessionId,
        handle: body.handle,
        expiresAt: record.expiresAt,
        token: undefined,
      },
    }
  }

  /**
   * Decide what the phone actually sent, from the bytes.
   *
   * The declared content type is checked against the leading bytes and then
   * discarded: what is stored and delivered is what the bytes turned out to be. A
   * name is whatever the client typed, and this is the one place in the companion
   * flow that looks at the payload at all.
   */
  #admitPayload(
    ctx: HttpContext,
    tenant: TenantModelContract,
    settings: CompanionSettings,
    ai: AiConfig | undefined
  ): { mediaType: string; data: string; byteLength: number } {
    const body = ctx.request.body() as Record<string, unknown> | null | undefined
    const data = body?.data
    if (typeof data !== 'string' || data.length === 0) {
      this.#refusePayload(tenant, 'companion_payload_unsupported', 'no_data')
    }

    // The base64 length bounds the decode before it happens, so an over-length body
    // is refused without allocating the buffer it describes. Four base64 characters
    // carry three bytes, so this is an upper bound on what the decode can produce.
    if (Math.ceil(((data as string).length * 3) / 4) > settings.payloadMaxBytes) {
      this.#refusePayload(tenant, 'companion_payload_too_large', 'declared_length')
    }

    const bytes = Buffer.from(data as string, 'base64')
    if (bytes.length === 0) {
      this.#refusePayload(tenant, 'companion_payload_unsupported', 'not_base64')
    }
    if (bytes.length > settings.payloadMaxBytes) {
      this.#refusePayload(tenant, 'companion_payload_too_large', 'decoded_length')
    }

    // The host's own signature table first, then the built-ins, which is what lets a
    // deployment that already taught this package about a format not teach it twice.
    const signatures = resolveVisionSettings(ai?.vision).signatures
    const detected = matchImageSignature(new Uint8Array(bytes), signatures)
    if (detected === null) {
      this.#refusePayload(tenant, 'companion_payload_unsupported', 'unknown_format')
    }
    const declared = (ctx.request.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
    if (
      declared !== undefined &&
      declared.length > 0 &&
      declared !== 'application/json' &&
      declared !== detected
    ) {
      this.#refusePayload(tenant, 'companion_payload_unsupported', 'declared_mismatch')
    }
    if (settings.acceptedMediaTypes.size > 0 && !settings.acceptedMediaTypes.has(detected!)) {
      this.#refusePayload(tenant, 'companion_payload_unsupported', 'not_accepted')
    }

    return { mediaType: detected!, data: data as string, byteLength: bytes.length }
  }

  /** Ask the host, under a deadline, with the session it is being asked about. */
  async #askHost(
    ctx: HttpContext,
    tenant: TenantModelContract,
    record: CompanionSessionRecord,
    payload: { mediaType: string; byteLength: number },
    sessionId: string
  ): Promise<void> {
    const hook = this.deps.config?.companion?.authorizeHandoff
    if (typeof hook !== 'function') return

    let allowed: unknown
    try {
      allowed = await this.deps.runExtension(
        async (run) =>
          run.complete(
            await hook({
              contractVersion: 1,
              ctx,
              tenant,
              sessionId,
              principalHash: record.principalHash,
              mediaType: payload.mediaType,
              byteLength: payload.byteLength,
              signal: run.signal,
            })
          ),
        { label: 'ai.companion.authorizeHandoff', timeoutMs: AI_COMPANION_HOOK_TIMEOUT_MS }
      )
    } catch {
      // A hook that throws or overruns its deadline is a REFUSAL, never a 500. It is
      // the reading authorizeAIAccess already has, and it matters more here: this
      // hook is the only policy standing in front of an unauthenticated write, so a
      // failing membership backend must fail closed rather than surface as a bug.
      this.#refusePayload(tenant, 'companion_denied', 'hook_error')
    }
    if (!allowed) {
      this.#refusePayload(tenant, 'companion_denied', 'hook_denied')
    }
  }

  /** One emission site for every payload refusal, so the guard cannot be forgotten. */
  #refusePayload(tenant: TenantModelContract, code: PayloadRefusal, reason: string): never {
    emitAiGuardEvent('guard.ai_companion_payload_rejected', {
      tenantId: tenant.id,
      metadata: { reason, code },
    })
    throw new AIException(code, REFUSAL_MESSAGES[code])
  }

  async #auditStream(
    tenantId: string,
    principalHash: PrincipalMac,
    opened: OpenedSession,
    result: CompanionStreamResult,
    startedAt: number
  ): Promise<void> {
    await this.#audit().append({
      tenantId,
      principalHash,
      sessionHash: companionSourceHash(opened.sessionId),
      stage: 'delivery',
      outcome: result.outcome === 'delivered' ? 'completed' : 'aborted',
      reason: result.outcome,
      mediaType: null,
      rev: result.deliveredRev,
      occurredAt: new Date().toISOString(),
      latencyMs: Date.now() - startedAt,
    })
  }

  async #auditFailure(
    tenantId: string,
    identity: AttachIdentity | null,
    sessionId: string | null,
    error: unknown
  ): Promise<void> {
    if (!(error instanceof AIException)) return
    await this.#audit().append({
      tenantId,
      principalHash: identity?.principalHash ?? null,
      // A refusal before a session existed still gets a row, and its hash is of the
      // empty string so the column is never null on this op. An operator joining on
      // it sees a refusal that belongs to no session, which is the truth.
      sessionHash: companionSourceHash(sessionId ?? ''),
      stage: 'delivery',
      outcome: 'failed_preflight',
      reason: error.aiCode,
      mediaType: null,
      rev: 0,
      occurredAt: new Date().toISOString(),
      latencyMs: null,
    })
  }

  #macKey(): Buffer {
    const appKey = this.deps.appKey
    if (appKey === undefined || appKey.length === 0) {
      throw new AIException(
        'config_missing',
        'Refusing the request: APP_KEY is absent, so there is no key to bind a companion ' +
          'session to a principal with.'
      )
    }
    return deriveAiCompanionMacKey(appKey)
  }

  #audit(): AiCompanionAuditSink {
    return this.deps.audit ?? noopCompanionAuditSink
  }

  #emit(tenantId: string, name: string): void {
    const emit = this.deps.emitMetric
    if (!emit) return
    void Promise.resolve()
      .then(() => emit(tenantId, name, 1))
      .catch(() => {})
  }
}

/** A session this request is going to stream, however it came by it. */
interface OpenedSession {
  readonly sessionId: string
  readonly record: CompanionSessionRecord
  readonly ready: {
    readonly sessionId: string
    readonly handle: string
    readonly expiresAt: number
    readonly token?: string | undefined
  }
}

type PayloadRefusal =
  | 'companion_payload_too_large'
  | 'companion_payload_unsupported'
  | 'companion_denied'

const REFUSAL_MESSAGES: Record<PayloadRefusal, string> = {
  companion_payload_too_large:
    'Refusing the handoff: that payload is larger than this deployment accepts.',
  companion_payload_unsupported:
    'Refusing the handoff: the leading bytes are not a format this deployment accepts. The ' +
    'declared content type is not consulted.',
  companion_denied: 'Refusing the handoff: this deployment declined it.',
}

/** Parse the desktop's body. One optional field, and everything else ignored. */
function parseAttachBody(raw: unknown): AttachBody {
  const body = (raw ?? {}) as Record<string, unknown>
  const handle = body.handle
  if (handle === undefined || handle === null) return { handle: null }
  if (typeof handle !== 'string' || handle.length === 0) {
    throw new AIException(
      'companion_session_invalid',
      'Refusing the request: handle, when set, must be the string this service minted.'
    )
  }
  return { handle }
}

/** Bound a presented session id before it is ever used to build a key. */
function readSessionId(raw: string | string[] | undefined): string | null {
  if (typeof raw !== 'string') return null
  const id = raw.trim()
  if (id.length === 0 || id.length > AI_COMPANION_SESSION_ID_MAX_LENGTH) return null
  // Key-safe by construction. A colon would let a caller address a key family it was
  // never given, which is the class of bug tenant segmentation exists to prevent.
  if (!/^[A-Za-z0-9._-]+$/.test(id)) return null
  return id
}

/**
 * The tenant for the phone's request.
 *
 * The same `request.tenant()` macro every other route uses, so the resolver chain a
 * deployment configured (a subdomain, a header, a path segment) works here unchanged.
 * It cannot go through `resolveRequestTenant`, though, because that helper emits
 * `guard.ai_access` on a miss and this route never runs the access gate: reporting an
 * access-gate refusal for a route that has no access gate would put a misleading
 * entry in front of whoever is triaging.
 */
async function resolveHandoffTenant(ctx: HttpContext): Promise<TenantModelContract> {
  const request = ctx.request as HttpContext['request'] & {
    tenant?: () => Promise<TenantModelContract | null>
  }
  const tenant = typeof request.tenant === 'function' ? await request.tenant() : null
  if (!tenant) {
    throw new AIException(
      'companion_session_invalid',
      'Refusing the handoff: no tenant could be resolved for this request.'
    )
  }
  return tenant
}

/** The principal for attribution and ownership, or null when none is resolvable. */
function resolvePrincipal(ctx: HttpContext, ai: AiConfig | undefined): string | null {
  const raw = ai?.resolvePrincipal
    ? ai.resolvePrincipal(ctx)
    : (ctx as { auth?: { user?: { id?: unknown } } }).auth?.user?.id
  if (raw === null || raw === undefined) return null
  const principal = String(raw)
  return principal.length > 0 ? principal : null
}
