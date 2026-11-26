import type { HttpContext } from '@adonisjs/core/http'
import type { TenantModelContract } from '@adonisjs-lasagna/sol/types'
import AIException, { type AIErrorCode } from '../runtime/ai_exception.js'
import { crossFence, emitAiGuardEvent, leaveAnonymousReach } from '../guards/ai_guard_audit.js'
import type { AiGuardReasonOf } from '../guards/ai_guard_registry.js'
import { runAiGateChain } from '../access/gate_chain.js'
import { httpStreamTarget } from '../stream/stream_extension.js'
// From the kernel and no longer from the spine beside it: `stream_extension.ts` stopped declaring a
// second `RunExtension` when wave 6 moved the seam, so this takes sol's.
import type { RunExtension } from '@adonisjs-lasagna/sol/sdk'
import { assertNever } from '@adonisjs-lasagna/sol/sdk'
import type CompanionStreamRunner from './companion_stream.js'
import { type CompanionStreamResult } from './companion_stream.js'
import {
  companionTokenMac,
  companionUserMac,
  deriveAiCompanionMacKey,
  mintCompanionSession,
  mintCompanionStreamId,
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
import {
  presentedSessionFingerprint,
  principalFingerprint,
  tenantWideFingerprint,
} from '../cost/ai_rate_limiter.js'
import type AiPolicyEngine from '../compliance/policy_engine.js'
import type { AiConfig } from '../config/define_config.js'
import {
  maxBase64CharsFor,
  resolveCompanionSettings,
  type CompanionSettings,
} from '../config/companion_settings.js'
import type { CompanionSessionRecord } from './companion_envelope.js'
import type { CompanionLease } from './companion_lease.js'
import {
  AI_COMPANION_ATTACH_RATE_LIMIT_OP,
  AI_COMPANION_HEADER,
  AI_COMPANION_HOOK_TIMEOUT_MS,
  AI_COMPANION_RATE_LIMIT_OP,
  AI_COMPANION_TENANT_RATE_LIMIT_OP,
  AI_COMPANION_SESSION_HEADER,
  AI_COMPANION_SESSION_ID_MAX_LENGTH,
  DEFAULT_HEARTBEAT_MS,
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

export interface AiCompanionControllerDeps {
  store: AiCompanionSessionStore
  bus: AiCompanionBus
  limiter: AiCompanionLimiter
  runner: CompanionStreamRunner
  liveness: TenantLivenessWatcher
  config: AiConfig | undefined
  /** The host's APP_KEY, passed in so the MAC derivation stays a function of its inputs. */
  appKey: string | undefined
  /**
   * The request rate limiter, REQUIRED, which is P1's third mechanism and the one with teeth.
   *
   * It was `rateLimiter?: AiRateLimiter` with the route falling back to
   * `?? DISABLED_AI_RATE_LIMITER`, so the one surface in this package an anonymous caller can
   * reach defaulted to the one object in it built to have no policy and a `{ count: 0 }` consumer.
   * `count > limit` was unreachable there whatever a host configured, which is why reading
   * `settings.handoffPerMinute` into a policy without this change would have shipped a bound that
   * was false on two independent counts.
   *
   * Required at construction means the compiler refuses every call site that omits it, and there
   * are two: `companion/routes/companion.ts` already passed one, and
   * `tests/helpers/companion_doubles.ts` now defaults one. What the compiler does NOT hold is a
   * future author re-marking this optional and restoring the `??`, which still compiles; that half
   * rests on `contracts_companion_deps_require_a_limiter.spec.ts`, a build-time oracle asserting
   * this member has no question token. It is named here so nobody reads "required field" as
   * covering both.
   */
  rateLimiter: AiRateLimiter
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

/**
 * Every code this surface refuses with, as a closed vocabulary.
 *
 * Eight of them are raised by the controller itself, two arrive from the rate limiter
 * (`check` renders them without this file ever constructing one) and `companion_unavailable`
 * arrives from the session store and the stream limiter when Redis is not answering. All eleven
 * reach the same exit, so all eleven have to be in the table that exit reads.
 *
 * `satisfies readonly AIErrorCode[]` rather than a plain `as const`, so a typo here is a compile
 * error rather than a row that matches no code and therefore gets the unclassified arm of
 * {@link companionRefusalDisposition} for ever. The vocabulary is package-internal and carries no
 * `(string & {})` tail, which is why a `Record` keyed on it is total in the way the catalogue
 * advertises.
 */
const COMPANION_REFUSAL_CODES = [
  'companion_denied',
  'companion_payload_too_large',
  'companion_payload_unreadable',
  'companion_payload_unsupported',
  'companion_session_invalid',
  'companion_token_invalid',
  'companion_too_many_streams',
  'companion_unavailable',
  'config_missing',
  'rate_limit_unavailable',
  'rate_limited',
] as const satisfies readonly AIErrorCode[]

type CompanionRefusalCode = (typeof COMPANION_REFUSAL_CODES)[number]

/**
 * What an exit is allowed to do with a refusal, in three zones rather than two.
 *
 * Two zones were the first design and the review refuted them: with only `'render'` and
 * `'render+count+audit'`, the rate-limit refusal has to choose between losing the counter an
 * operator watches and writing an audit row per refused request, and the second is the
 * database-write amplifier the whole point of bounding this endpoint is to avoid. A flood has to
 * cost the deployment nothing, and a counter costs nothing while a row does not.
 *
 * `'render'` is live rather than decorative, and its member is not a code: it is every refusal
 * raised before a tenant was resolved. See {@link AiCompanionController} and the exit, which names
 * it as the zone instead of leaving "we cannot count or audit this" to an unexplained branch.
 */
type CompanionRefusalDisposition = 'render' | 'render+count' | 'render+count+audit'

/**
 * What the exit does with each code. Keyed on the ARRAY and not on the derived type, so adding a
 * member to the vocabulary without saying what the exit does with it is a compile error.
 *
 * TWO ENTRIES CARRY A DECISION AND NOT A DESCRIPTION, and both are `'render+count'`:
 *
 * `rate_limited` and `rate_limit_unavailable`, because the limiter's whole job is to make a flood
 * free, and its no-row property used to be the physical position of a `return` outside the second
 * `try`. Any tidy that merged the two blocks would have routed it into the audit writer; this
 * table is what makes the property survive the tidy, which is why it lands before the limiter is
 * allowed to bite.
 *
 * `config_missing`, which is the SAME amplifier found at a second site while this table was being
 * written, and this is the one behavioural change here that is not additive. `appKey` is
 * `process.env.APP_KEY` read per request (`routes/companion.ts`, deliberately, so a rotation
 * reaches the next request), the handoff calls `#macKey()` inside the audited path, and the route
 * is the only one in this package an anonymous caller can reach. So a deployment in an APP_KEY
 * rotation window, or one that never set it, let an anonymous caller append to a hash-chained
 * audit table at whatever rate it liked, bounded only by a limiter whose default is
 * `DISABLED_AI_RATE_LIMITER`. The row carried no session, no principal and the same reason every
 * time, so what it bought an auditor was nothing and what it cost was the amplifier. The counter
 * still moves, and a 500 on every request is not a signal anybody needs an audit row to find.
 */
const COMPANION_REFUSAL_DISPOSITION: Record<
  (typeof COMPANION_REFUSAL_CODES)[number],
  CompanionRefusalDisposition
> = {
  companion_denied: 'render+count+audit',
  companion_payload_too_large: 'render+count+audit',
  companion_payload_unreadable: 'render+count+audit',
  companion_payload_unsupported: 'render+count+audit',
  companion_session_invalid: 'render+count+audit',
  companion_token_invalid: 'render+count+audit',
  companion_too_many_streams: 'render+count+audit',
  companion_unavailable: 'render+count+audit',
  config_missing: 'render+count',
  rate_limit_unavailable: 'render+count',
  rate_limited: 'render+count',
}

/**
 * What a refusal is ABOUT, carried on the refusal instead of beside it.
 *
 * This replaces an ambient `let sessionId` that the attach filled in as the request learned it,
 * which was right for one of the eight attach refusal sites and wrong for the other seven: an
 * attach refused for owner mismatch was audited as belonging to no session though the targeted
 * session id was in hand, because the assignment sat further down the method than the refusal.
 *
 * `{ kind: 'none' }` is a NAMED branch and not a nullable's default value, which is this corpus's
 * own root cause applied to its own fix. It is an **honest weak mechanism** and is labelled one:
 * what it buys is that a future author has to type it deliberately and carry a
 * `// refusal-subjectless-ok:` justification past `check-ai-companion-refusals-are-choked.mjs`.
 * It does not stop them.
 */
type RefusalSubject =
  | { readonly kind: 'session'; readonly sessionId: string }
  | { readonly kind: 'none' }

/**
 * The refusal this controller raises. Minted only by {@link companionRefusal}, which is held as
 * the sole constructor by the scan, so the subject cannot be omitted by constructing the exception
 * directly.
 */
class CompanionRefusal extends AIException {
  readonly subject: RefusalSubject

  constructor(code: CompanionRefusalCode, subject: RefusalSubject, message: string) {
    super(code, message)
    this.subject = subject
  }
}

/**
 * The one way this surface refuses.
 *
 * Module-level rather than a `#`-private method, so `parseAttachBody` and `resolveHandoffTenant`
 * can call it without moving into the class: `resolveHandoffTenant`'s own docblock argues it is
 * deliberately a free function and that argument stands. The scan therefore lands with zero
 * carve-outs rather than a two-entry allowlist.
 *
 * THE MESSAGE IS A PARAMETER AND NOT A TABLE ENTRY, which is a divergence from `14-companion.md`'s
 * abbreviated `companionRefusal(code, subject)` and is deliberate. Six sites legitimately refuse
 * with `companion_session_invalid` for six different reasons (a handle that did not verify, a
 * session that expired, a malformed handle, a tenant that did not resolve, an owner mismatch, a
 * write that found no session), and a message keyed on the code would have to pick one of the six
 * and be wrong five times. The message never reaches the wire either way: every exit sends
 * `{ error: <code> }`.
 */
function companionRefusal(
  code: CompanionRefusalCode,
  subject: RefusalSubject,
  message: string
): never {
  throw new CompanionRefusal(code, subject, message)
}

/** The session a refusal named, or `null` when it named none or did not come from this file. */
function refusalSessionId(error: AIException): string | null {
  return error instanceof CompanionRefusal && error.subject.kind === 'session'
    ? error.subject.sessionId
    : null
}

/**
 * The zone for a code, total over `AIErrorCode`.
 *
 * The second arm is NOT a default standing in for an absent answer. A code outside the vocabulary
 * is one no collaborator on this surface can raise, which rule 3 of
 * `check-ai-companion-refusals-are-choked.mjs` holds by scanning every code literal in
 * `src/companion/`; the arm exists because the exit's input is an `AIErrorCode` and a total
 * function cannot be written without it. It answers `'render+count+audit'` because if the
 * measurement ever goes wrong, losing an audit row is the worse of the two failures, and a code an
 * anonymous caller can drive is by construction one this vocabulary already names.
 */
function companionRefusalDisposition(code: AIErrorCode): CompanionRefusalDisposition {
  return isCompanionRefusalCode(code) ? COMPANION_REFUSAL_DISPOSITION[code] : 'render+count+audit'
}

const COMPANION_REFUSAL_CODE_SET: ReadonlySet<string> = new Set(COMPANION_REFUSAL_CODES)

function isCompanionRefusalCode(code: AIErrorCode): code is CompanionRefusalCode {
  return COMPANION_REFUSAL_CODE_SET.has(code)
}

/**
 * Whether the handoff got far enough to attribute anything.
 *
 * The tenant lives HERE and nowhere else in `handoff`, which is what makes the exit's reading
 * safe: there is no way to hold a tenant without the attribution having been set, because the
 * attribution is how you reach it. That is the difference between this and the ambient
 * `let sessionId` it sits beside in the diff. The subject of a refusal rides on the refusal; what
 * this carries is how far the request got, which no exception can know.
 */
type HandoffAttribution =
  | {
      readonly kind: 'tenant'
      readonly tenant: TenantModelContract
      readonly sessionId: string
      readonly sessionHash: string
    }
  | { readonly kind: 'unresolved' }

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
    // Filled in as the request learns it, so the failure row can say WHO a refusal was
    // about. Its sibling `let sessionId` is gone: a refusal's subject rides on the
    // refusal now, because tracking it out here was right for one of the eight attach
    // refusal sites and wrong for the other seven.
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
        // TWO CONTROLS AND NOT ONE, because the cap cannot bound what this does. The
        // cap is a cross-replica lease on HELD streams, taken inside `perform`, and a
        // principal who opens, hangs up and opens again is never over it: the lease
        // comes back the instant the stream ends while the session record it wrote
        // lives out its own TTL. So the rate a principal may open streams AT is a
        // per-key window and belongs here, before anything in `perform` runs.
        //
        // Keyed on `principalFingerprint(auth.userMac)`, which is a MAC over the
        // tenant and the principal keyed with the host's APP_KEY: there is no header
        // to rotate, and `authorize` above has already refused a caller this package
        // cannot identify, so the value exists by the time this stage is reached.
        //
        // `14-companion.md`'s P3 calls this an honest weak mechanism in those words. A
        // rate bound is not a type: it makes the churn expensive rather than
        // unwritable, and what makes it worth having anyway is that the thing it
        // bounds is a Redis record per attach that nobody is reading.
        rateLimit: async ({ tenant, auth }) => {
          await this.deps.rateLimiter.check({
            op: AI_COMPANION_ATTACH_RATE_LIMIT_OP,
            tenantId: tenant.id,
            fingerprint: principalFingerprint(auth.userMac),
          })
        },
        // Free. No tokens, no currency, nothing to hold.
        cost: null,
        // The row that matters is written when the stream ENDS, because what an
        // operator asks about later is whether the scan arrived. An intent row here
        // would say a desktop opened a channel, which the delivery row already
        // implies and the absence of which says nothing anybody asks.
        intent: null,
        perform: async ({ tenant, auth, body, signal }) => {
          // THE ADMISSION COMES FIRST NOW, and the identity above it is what made that
          // possible rather than a tidy of two statements. `acquire` used to be fed
          // `opened.sessionId`, a value that exists only after the session record has
          // been written and, on the resume branch, only after the presented handle has
          // verified, so the admission COULD NOT be taken before the write it exists to
          // prevent. A stream has its own id now, minted here, so the order the cap
          // needs is the order the types allow.
          const streamId = mintCompanionStreamId()
          const admission = await this.deps.limiter.acquire({
            tenantId: tenant.id,
            userMac: auth.userMac,
            streamId,
            cap: settings.maxStreamsPerUser,
            leaseTtlMs: settings.leaseTtlMs,
          })
          if (!admission.ok) {
            emitAiGuardEvent('guard.ai_companion_stream_cap', {
              tenantId: tenant.id,
              metadata: { live: admission.live, cap: admission.cap },
            })
            // The `refused` counter is NOT bumped here any more. It was the one attach
            // refusal site that moved it, which is finding 113: a wholly broken
            // deployment read as zero traffic. The exit bumps it for every refusal now,
            // so bumping it here too would double-count the one site that used to be
            // the only one counted at all.
            //
            // refusal-subjectless-ok: there is no session yet, which is the whole repair.
            // This refusal used to name `opened.sessionId`, and that id was truthful about
            // a record this very request had just written and would now abandon: the audit
            // row pointed at a session that existed only because the cap was consulted too
            // late. Nothing is open at this point, the refusal is about a PRINCIPAL holding
            // too many streams rather than about any one of them, and a stream id would name
            // the attach that was refused rather than a session an auditor can look up.
            companionRefusal(
              'companion_too_many_streams',
              { kind: 'none' },
              'Refusing the request: this principal already holds the maximum number of ' +
                'companion streams. Close one and try again.'
            )
          }

          // THE LEASE IS HANDED ON, AND GIVEN BACK IF THE SESSION NEVER OPENS. Taking the
          // admission first creates a liability the old order did not have: a resume that
          // refuses (a handle that does not verify, a session that has expired, a record
          // owned by somebody else) throws AFTER a slot has been taken, and the score would
          // hold that slot for a whole lease window. A desktop retrying a dead handle would
          // lock a real principal out of their own cap for no reason anybody could see. The
          // runner's `finally` owns the release from the line below this block onward, so
          // this is the one window where nothing else would.
          let opened: OpenedSession
          try {
            opened = await this.#openOrResume(tenant, auth, body, settings, admission.lease)
          } catch (error) {
            await admission.lease.release().catch(() => {})
            throw error
          }
          const startedAt = Date.now()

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
      // R7. One row, as before; an attach opens no intent at all, so the receipt is null here
      // on every path.
      auditFailureFor: ({ tenant }, _opened, error) => this.#exitAttach(tenant.id, identity, error),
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
   *
   * ONE `try` AND ONE EXIT, which is new. The sequence used to run inside two `try`
   * blocks with the tenant resolution outside both, so the route answered in three
   * different shapes: the rate-limit refusal rendered and returned, the rest rendered
   * with a counter and an audit row, and a tenant that did not resolve escaped to the
   * framework's renderer with neither. Whether a refusal wrote a row was decided by
   * which of the three it happened to be standing in, so a tidy merging the blocks
   * would silently have turned the limiter into a database-write amplifier.
   * `COMPANION_REFUSAL_DISPOSITION` is that decision as a table entry instead.
   */
  async handoff(ctx: HttpContext): Promise<void> {
    const ai = this.deps.config
    const settings = resolveCompanionSettings(
      ai?.companion,
      ai?.heartbeatMs ?? DEFAULT_HEARTBEAT_MS
    )
    const startedAt = Date.now()

    // How far the request got, and the only thing this method tracks across its exit.
    // Set once, immediately, and never read before it is set, because the tenant it
    // carries has no other home: `handoff` holds no `tenant` of its own.
    let attribution: HandoffAttribution = { kind: 'unresolved' }

    try {
      // Syntactic bounds first, with no guard emission and no store touched. A header
      // that is the wrong shape is not "a token that did not resolve", and treating it
      // as one would let anybody hold the detection counter up for free.
      const token = readCompanionToken(ctx.request.header(AI_COMPANION_HEADER))
      const sessionId = readSessionId(ctx.request.header(AI_COMPANION_SESSION_HEADER))
      if (token === null || sessionId === null) {
        // refusal-subjectless-ok: the headers did not parse, so there is no session id
        // for this refusal to name. It is also the one refusal on the route raised
        // before a tenant exists, which is what puts it in the `render` zone: no row
        // and no counter, exactly as before, and now because the exit cannot rather
        // than because a `return` sat where it did.
        companionRefusal(
          'companion_token_invalid',
          { kind: 'none' },
          'Refusing the handoff: the companion headers are not the shape this service mints.'
        )
      }

      const resolved: Extract<HandoffAttribution, { kind: 'tenant' }> = {
        kind: 'tenant',
        tenant: await resolveHandoffTenant(ctx),
        sessionId,
        sessionHash: companionSourceHash(sessionId),
      }
      attribution = resolved
      const { tenant, sessionHash } = resolved

      // Bounded before anything else that costs, in TWO buckets and in this order, which is P1.
      //
      // THE TENANT-WIDE ONE FIRST, BECAUSE IT IS THE ONLY ONE THAT HOLDS. The comment that used to
      // sit here argued the session bucket was safe because "a session id is minted by this
      // package", and that is true of a legitimate caller and false of the threat: the id arrives
      // in a request header, so N rotations are N virgin buckets and a configured
      // `handoffPerMinute` was unreachable by construction rather than rarely. The tenant bucket is
      // keyed on `tenantWideFingerprint()`, a constant, so there is nothing in it for a caller to
      // vary and every request this tenant receives on the route lands in one window.
      //
      // The session bucket stays and is consulted SECOND, because `handoffPerMinute` is published
      // as a per-session rate and a client hammering one real pairing is worth bounding. It is
      // layered under the bound above rather than relied on, and its fingerprint producer is named
      // `presentedSessionFingerprint` so that no reader mistakes what it is keyed on.
      //
      // Either refusal writes NO audit row, which is `COMPANION_REFUSAL_DISPOSITION`'s entry for
      // `rate_limited` rather than the position of a `return`. A row per refused request would turn
      // the limiter into an amplifier for database writes, which is the exact harm it exists to
      // prevent: the whole point of bounding this endpoint is that a flood costs the deployment
      // nothing. Both emissions are `count-only` by P2's audience record, so a flood cannot spend
      // the shared `warn` window either.
      await this.deps.rateLimiter.check({
        op: AI_COMPANION_TENANT_RATE_LIMIT_OP,
        tenantId: tenant.id,
        fingerprint: tenantWideFingerprint(),
      })
      await this.deps.rateLimiter.check({
        op: AI_COMPANION_RATE_LIMIT_OP,
        tenantId: tenant.id,
        fingerprint: presentedSessionFingerprint(sessionId),
      })

      const macKey = this.#macKey()
      const tokenMac = companionTokenMac(macKey, tenant.id, sessionId, token)
      // THE FENCE, and K5 of `12-conformance-and-guards.md` is what makes it one rather than a
      // name in a comment. `crossFence` is the sole wrapper of `claimToken`, held by
      // `check-ai-anonymous-route-scoped.mjs`, and the proof it mints on a successful claim is
      // the only thing that can disarm the anonymous-reach scope. Everything above this line is
      // reachable by anybody who can resolve a tenant, so its guards are counted and never
      // broadcast; everything below it cost a single-use token this package minted, so its guards
      // broadcast as they always did.
      const fence = await crossFence(() =>
        this.deps.store.claimToken({ tenantId: tenant.id, sessionId, tokenMac })
      )
      if (fence.kind === 'refused') {
        emitAiGuardEvent('guard.ai_companion_token_invalid', {
          tenantId: tenant.id,
          // `presented: true` and nothing else. The token itself never reaches a log
          // line, a span or a metric label, which is what keeps a leaked credential
          // from leaking a second time through the machinery that noticed it.
          metadata: { presented: true },
        })
        companionRefusal(
          'companion_token_invalid',
          { kind: 'session', sessionId },
          'Refusing the handoff: that pairing token has already been used, has expired, or ' +
            'was never minted for this session.'
        )
      }
      leaveAnonymousReach(fence.proof)

      const record = await this.deps.store.read({ tenantId: tenant.id, sessionId })
      if (record === undefined) {
        companionRefusal(
          'companion_session_invalid',
          { kind: 'session', sessionId },
          'Refusing the handoff: that session is not open. It expired, or it was erased.'
        )
      }
      if (record === null) {
        this.#emit(tenant.id, aiCompanionPayloadMetric('unreadable'))
        companionRefusal(
          'companion_payload_unreadable',
          { kind: 'session', sessionId },
          'The session was written by a different build of this service. Try again in a moment.'
        )
      }

      const payload = this.#admitPayload(ctx, tenant, sessionId, settings, ai)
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
        companionRefusal(
          outcome === 'unreadable' ? 'companion_payload_unreadable' : 'companion_session_invalid',
          { kind: 'session', sessionId },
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
      // A non-AIException is re-thrown untouched, the same reading `runAiGateChain` has:
      // a bug is not a refusal, and dressing one up as a tidy JSON error is how a 500
      // gets mistaken for a policy decision.
      if (!(error instanceof AIException)) throw error
      await this.#exitHandoff(ctx, attribution, error, startedAt)
    }
  }

  /**
   * The one exit for a handoff refusal. What it does is the table's entry, not this
   * method's shape.
   *
   * `unresolved` is the `render` zone and the zone is named rather than implied: there
   * is no tenant to bump a per-tenant counter against and nothing to attribute a row
   * to, so rendering is the only thing available, and reaching for a tenant here would
   * mean resolving one for a request that has already failed the cheapest check there
   * is. It is also why the zone has a live member with no code in it.
   */
  async #exitHandoff(
    ctx: HttpContext,
    attribution: HandoffAttribution,
    error: AIException,
    startedAt: number
  ): Promise<void> {
    if (attribution.kind === 'tenant') {
      const disposition = companionRefusalDisposition(error.aiCode)
      switch (disposition) {
        case 'render':
          break
        case 'render+count':
          this.#emit(attribution.tenant.id, aiCompanionPayloadMetric('refused'))
          break
        case 'render+count+audit':
          this.#emit(attribution.tenant.id, aiCompanionPayloadMetric('refused'))
          await this.#audit().append({
            tenantId: attribution.tenant.id,
            principalHash: null,
            // The refusal's own subject first, and the request's session only when the
            // refusal carried none, which is a collaborator's exception rather than one
            // of this file's. Both resolve to the same digest on this route; they come
            // apart on the attach, which is what the subject exists for.
            sessionHash: companionSourceHash(refusalSessionId(error) ?? attribution.sessionId),
            stage: 'handoff',
            outcome: 'failed_preflight',
            reason: error.aiCode,
            mediaType: null,
            rev: 0,
            occurredAt: new Date().toISOString(),
            latencyMs: Date.now() - startedAt,
          })
          break
        default:
          assertNever(disposition, 'companion refusal disposition')
      }
    }
    ctx.response.status(error.httpStatus).send({ error: error.aiCode })
  }

  /** Who is asking, in the three forms the rest of the attach needs. */
  #identify(
    ctx: HttpContext,
    tenant: TenantModelContract,
    ai: AiConfig | undefined
  ): AttachIdentity {
    const principal = resolvePrincipal(ctx, ai)
    if (principal === null) {
      // refusal-subjectless-ok: nothing has been opened or resumed at this point and no
      // handle has been presented, so there is no session this refusal could be about.
      companionRefusal(
        'companion_denied',
        { kind: 'none' },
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

  /**
   * Resume the session a handle names, or mint a new one.
   *
   * It takes the LEASE because its fresh-open branch writes, and `store.open` cannot be called
   * without one: the parameter is what carries the admission down to the write rather than
   * trusting the order of two statements in `perform`. The resume branch reads and needs no proof,
   * which is why the lease is threaded rather than checked here.
   */
  async #openOrResume(
    tenant: TenantModelContract,
    identity: AttachIdentity,
    body: AttachBody,
    settings: CompanionSettings,
    lease: CompanionLease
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
        lease,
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
      // refusal-subjectless-ok: the handle's MAC did not verify, so the session id
      // inside it was not minted for this principal and naming it would attribute the
      // refusal to a session this caller has no claim on. `sha256('')` is the truth.
      companionRefusal(
        'companion_session_invalid',
        { kind: 'none' },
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
      companionRefusal(
        'companion_session_invalid',
        { kind: 'session', sessionId: resolved.sessionId },
        'That session is no longer open. Start a new one.'
      )
    }
    if (record === null) {
      this.#emit(tenant.id, aiCompanionPayloadMetric('unreadable'))
      companionRefusal(
        'companion_payload_unreadable',
        { kind: 'session', sessionId: resolved.sessionId },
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
      // The session the caller TARGETED, which is round 1 location 116: the handle's MAC
      // verified, so the id in it is one this package minted and the record it names is
      // the one an auditor wants to see on the row. It used to be audited as belonging
      // to no session, because the ambient `let` that carried the subject was assigned
      // further down the attach than this refusal is raised.
      companionRefusal(
        'companion_session_invalid',
        { kind: 'session', sessionId: resolved.sessionId },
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
    sessionId: string,
    settings: CompanionSettings,
    ai: AiConfig | undefined
  ): { mediaType: string; data: string; byteLength: number } {
    const body = ctx.request.body() as Record<string, unknown> | null | undefined
    const data = body?.data
    if (typeof data !== 'string' || data.length === 0) {
      this.#refusePayload(tenant, sessionId, 'companion_payload_unsupported', 'no_data')
    }

    // The base64 length bounds the decode before it happens, so an over-length body is refused
    // without allocating the buffer it describes. The ceiling is DERIVED from the authoritative
    // byte bound by `maxBase64CharsFor` rather than restated here: this line used to compute
    // `Math.ceil((length * 3) / 4)` against the same number, which is the same relation rounded
    // independently, and it rounded so that a payload of exactly `payloadMaxBytes` was refused as
    // too large. It can now over-admit by at most two bytes' worth of characters and never
    // over-refuse, and the decoded check below is what settles those two bytes.
    if ((data as string).length > maxBase64CharsFor(settings.payloadMaxBytes)) {
      this.#refusePayload(tenant, sessionId, 'companion_payload_too_large', 'declared_length')
    }

    const bytes = Buffer.from(data as string, 'base64')
    if (bytes.length === 0) {
      this.#refusePayload(tenant, sessionId, 'companion_payload_unsupported', 'not_base64')
    }
    if (bytes.length > settings.payloadMaxBytes) {
      this.#refusePayload(tenant, sessionId, 'companion_payload_too_large', 'decoded_length')
    }

    // The host's own signature table first, then the built-ins, which is what lets a
    // deployment that already taught this package about a format not teach it twice.
    const signatures = resolveVisionSettings(ai?.vision).signatures
    const detected = matchImageSignature(new Uint8Array(bytes), signatures)
    if (detected === null) {
      this.#refusePayload(tenant, sessionId, 'companion_payload_unsupported', 'unknown_format')
    }
    const declared = (ctx.request.header('content-type') ?? '').split(';')[0]?.trim().toLowerCase()
    if (
      declared !== undefined &&
      declared.length > 0 &&
      declared !== 'application/json' &&
      declared !== detected
    ) {
      this.#refusePayload(tenant, sessionId, 'companion_payload_unsupported', 'declared_mismatch')
    }
    if (settings.acceptedMediaTypes.size > 0 && !settings.acceptedMediaTypes.has(detected!)) {
      this.#refusePayload(tenant, sessionId, 'companion_payload_unsupported', 'not_accepted')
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
      this.#refusePayload(tenant, sessionId, 'companion_denied', 'hook_error')
    }
    if (!allowed) {
      this.#refusePayload(tenant, sessionId, 'companion_denied', 'hook_denied')
    }
  }

  /**
   * One emission site for every payload refusal, so the guard cannot be forgotten.
   *
   * `reason` is typed FROM THE REGISTRY and not restated, which is B5 of `13-config-boot.md`
   * reaching one step back from the emit site. It was `string`, and that one parameter is what
   * made this guard's vocabulary open: every caller passes a literal, nine of them, and the
   * helper in the middle erased all nine. A helper that bounds a payload is exactly where a
   * vocabulary goes to die, so the type comes from the only place that enumerates it.
   */
  #refusePayload(
    tenant: TenantModelContract,
    sessionId: string,
    code: PayloadRefusal,
    reason: AiGuardReasonOf<'guard.ai_companion_payload_rejected'>
  ): never {
    emitAiGuardEvent('guard.ai_companion_payload_rejected', {
      tenantId: tenant.id,
      metadata: { reason, code },
    })
    companionRefusal(code, { kind: 'session', sessionId }, REFUSAL_MESSAGES[code])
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

  /**
   * The attach's exit, reached through `runAiGateChain`'s `auditFailure` for every
   * refusal the chain renders.
   *
   * It COUNTS now, which it never did: `ai_companion_sessions_total{outcome="refused"}`
   * moved from exactly one of the attach's refusal sites, the per-principal stream cap,
   * so a deployment refusing every attach read as zero traffic. That is round 1 location
   * 113. Which sites count and which write a row is `COMPANION_REFUSAL_DISPOSITION`'s
   * answer rather than this method's.
   *
   * ## D2-I3(c2): A NON-AIException NO LONGER WRITES NOTHING
   *
   * It used to return here, and the sentence this replaces said why: "a bug has no
   * refusal code to file". The code was never the point. An exception escaping
   * `CompanionStreamRunner.run` leaves this route with NO row at all, and that is the
   * one failure a companion row exists for: the whole feature lives in Redis under a
   * TTL of minutes, so once it passes there is no session, no payload and now no
   * attribution either, and "my scan never arrived" has no answer. The three sibling
   * operations have written this row for a wave, through `reason: code ?? 'error'`.
   *
   * THE INVARIANT ASKS FOR A REASON THAT "NAMES THE SOCKET FAILURE" AND THAT IS NOT
   * WRITABLE HONESTLY, so it is not written. What escapes `run` is any throw: a dead
   * socket on the header flush or the ready frame, and equally a bug in the runner or
   * in a collaborator it calls. Nothing at this seam can tell those apart, and a row
   * claiming the socket on a `TypeError` would be a trail stating something untrue,
   * which is the shape this bundle exists to remove rather than to add. What IS true is
   * carried by three fields that were already there: `stage: 'delivery'` says where,
   * `outcome: 'aborted'` says the stream ended with nothing delivered, and `'error'`
   * says the refusal had no code, exactly as it does on retrieve, embed and extract.
   *
   * The audit write stays the CONTROLLER's and does not move into the runner's
   * `finally`, which is the other half of (c2). A write there would replace the
   * in-flight exception with its own and reintroduce R12 in a new file; the
   * fire-and-forget metric is what moved instead.
   */
  async #exitAttach(
    tenantId: string,
    identity: AttachIdentity | null,
    error: unknown
  ): Promise<void> {
    if (!(error instanceof AIException)) {
      await this.#audit().append({
        tenantId,
        principalHash: identity?.principalHash ?? null,
        // No refusal to read a subject off, so the row belongs to no session, which is
        // the same digest the coded path writes when its refusal named none.
        sessionHash: companionSourceHash(''),
        stage: 'delivery',
        outcome: 'aborted',
        reason: 'error',
        mediaType: null,
        rev: 0,
        occurredAt: new Date().toISOString(),
        latencyMs: null,
      })
      return
    }
    const disposition = companionRefusalDisposition(error.aiCode)
    switch (disposition) {
      case 'render':
        return
      case 'render+count':
        this.#emit(tenantId, aiCompanionSessionMetric('refused'))
        return
      case 'render+count+audit':
        this.#emit(tenantId, aiCompanionSessionMetric('refused'))
        break
      default:
        assertNever(disposition, 'companion refusal disposition')
    }
    await this.#audit().append({
      tenantId,
      principalHash: identity?.principalHash ?? null,
      // The refusal's own subject. A refusal that named no session still gets a row, and
      // its hash is of the empty string so the column is never null on this op: an
      // operator joining on it sees a refusal that belongs to no session, which is the
      // truth for `handle_unverified`, for a missing principal and for a missing APP_KEY.
      //
      // THE ONE THING THIS LOSES, named rather than left to be discovered: an exception a
      // COLLABORATOR raised after a session was open, which is `companion_unavailable`
      // from the stream limiter in the window where `store.open` succeeded and Redis then
      // died, carries no subject and so lands as `sha256('')` where the ambient `let`
      // would have had the real id. That is the price of deleting a carrier which was
      // right for one of eight sites and wrong for seven, and it is the right side of the
      // trade rather than a free one.
      sessionHash: companionSourceHash(refusalSessionId(error) ?? ''),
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
      // refusal-subjectless-ok: the key this derivation needs is missing, so no session
      // id in hand has been bound to anything and naming one would claim otherwise. It
      // is also why this code is in the `render+count` zone: see the disposition table.
      companionRefusal(
        'config_missing',
        { kind: 'none' },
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
    // refusal-subjectless-ok: the body's handle is not a string this service could have
    // minted, so there is no session id to read out of it.
    companionRefusal(
      'companion_session_invalid',
      { kind: 'none' },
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
    // refusal-subjectless-ok: a session id may well have parsed, but with no tenant
    // there is no keyspace it names and nothing to attribute a row to, which is the
    // same reason this refusal sits in the `render` zone by way of the attribution.
    companionRefusal(
      'companion_session_invalid',
      { kind: 'none' },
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
