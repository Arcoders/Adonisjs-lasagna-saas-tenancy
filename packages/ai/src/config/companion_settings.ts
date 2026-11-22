import {
  AI_COMPANION_LEASE_TTL_FACTOR,
  DEFAULT_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
  DEFAULT_AI_COMPANION_HANDOFF_PER_MINUTE,
  DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
  DEFAULT_AI_COMPANION_PAYLOAD_BYTES,
  DEFAULT_AI_COMPANION_SESSION_TTL_MS,
  DEFAULT_AI_COMPANION_STREAMS_PER_USER,
  DEFAULT_AI_COMPANION_TOKEN_TTL_MS,
  DEFAULT_HEARTBEAT_MS,
  MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
  MAX_AI_COMPANION_HANDOFF_PER_MINUTE,
  MAX_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
  MAX_AI_COMPANION_PAYLOAD_BYTES,
  MAX_AI_COMPANION_SESSION_TTL_MS,
  MAX_AI_COMPANION_STREAMS_PER_USER,
  MAX_AI_COMPANION_TOKEN_TTL_MS,
} from './constants.js'
import type { AICompanionConfig } from './define_config.js'

/**
 * The companion's bounds, resolved in one place, in a module that imports nothing expensive.
 *
 * ## WHY THIS IS A LEAF AND NOT A METHOD ON THE CONTROLLER
 *
 * One fact had four readers and three answers. `resolveCompanionSettings` lived inside
 * `companion/ai_companion_controller.ts` and was called only from there, so neither the doctor check
 * nor the boot validator could reach it: `diagnostics/ai_companion_check.ts` gated on
 * `!== undefined` and interpolated the literal string `'the default'`, so a deployment that
 * configures nothing got a doctor row with no numbers in it, and `config/validate_config.ts`
 * restated the TTL defaults by hand. Both of those are what this module exists to let them stop
 * doing.
 *
 * They could not simply import the controller, and the reason is load rather than taste. That module
 * value-imports the gate chain, the token mint, the image gate, the audit seam, the session store
 * and the rate limiter. `validate_config.ts` calls itself eager, pure validation and is reached from
 * `config_preset.ts` and the public barrel, which means from a host's configuration file at boot, so
 * a reader added there would have given a config file a boot-time value edge onto the heaviest module
 * in the package.
 *
 * ## WHY `config/` AND NOT `companion/`, WHICH DIVERGES FROM WHAT P5 PREDICTED
 *
 * `14-companion.md` names `services/companion_settings.ts`, written before wave 1 gave this package
 * a module graph. Measured against that graph, `companion/` is the more expensive of the two homes
 * and `config/` costs nothing. `AI_MODULE_GRAPH` allows `companion -> config` and
 * `diagnostics -> config` already, and `TARGET_RULES` carries two rules this placement would
 * otherwise break: "config/ imports nothing in the package", which `validate_config.ts` reading a
 * `companion/` leaf would violate for a fourth time, and "diagnostics/ imports config/ and runtime/
 * only", which the doctor check reading one would violate for a second. Here all three readers are
 * either inside `config/` or already permitted to reach it, so the move adds NO edge at all.
 *
 * By subject it belongs here too: this folds `config.ai.companion` into resolved values and reads
 * nothing else. The consumer table that answers "what applies this bound" is the half that names
 * `companion/` modules, and it names them as strings rather than imports, so it is a census and not
 * an edge.
 *
 * Every value is clamped toward strictness here as well as refused at boot, which is the two-layer
 * discipline the vision settings already use: boot validation is what a host sees, and this is what
 * holds if a value ever reaches the request path without having been through it.
 */

/** The resolved, clamped companion bounds. See {@link resolveCompanionSettings}. */
export interface CompanionSettings {
  readonly enabled: boolean
  readonly sessionTtlMs: number
  readonly tokenTtlMs: number
  readonly maxStreamsPerUser: number
  readonly payloadMaxBytes: number
  /** Per session, and a session id is whatever the caller's header said. */
  readonly handoffPerMinute: number
  /** Per tenant across every session, keyed on a value no caller supplies. */
  readonly handoffPerTenantPerMinute: number
  /**
   * Attaches per minute one principal may make, keyed on their MAC.
   *
   * It bounds the RATE a principal opens streams at, which {@link maxStreamsPerUser} cannot: the
   * cap counts what is held at once and hands a slot back the moment a stream ends.
   */
  readonly attachPerUserPerMinute: number
  /** Empty means every format the package can name from its leading bytes. */
  readonly acceptedMediaTypes: ReadonlySet<string>
  /** Derived from the heartbeat, never a second written number. */
  readonly leaseTtlMs: number
}

/**
 * Fold `config.ai.companion` into resolved bounds.
 *
 * The lease TTL is DERIVED from the heartbeat rather than configured. A lease that expires before
 * the interval that refreshes it would drop a live stream's slot; a second number a host could set
 * independently is exactly how those two get out of step. It is the one relation in this block that
 * is genuinely function-of shaped, which is why the per-tenant handoff ceiling P1 adds is a
 * configured field instead: a per-session rate and a per-tenant rate bound two different
 * populations, so deriving the second from the first would cap a whole warehouse whenever an
 * operator hardened one phone.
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
    handoffPerTenantPerMinute: clamp(
      companion?.handoffPerTenantPerMinute,
      DEFAULT_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE,
      MAX_AI_COMPANION_HANDOFF_PER_TENANT_PER_MINUTE
    ),
    attachPerUserPerMinute: clamp(
      companion?.attachPerUserPerMinute,
      DEFAULT_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE,
      MAX_AI_COMPANION_ATTACH_PER_USER_PER_MINUTE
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

/**
 * For each resolved bound, the code that APPLIES it.
 *
 * ## WHAT IT MAKES INEXPRESSIBLE
 *
 * `keyof CompanionSettings` is closed by the interface above, so adding a resolved bound without
 * naming what applies it does not compile. That is the mechanism, and the defect it would have
 * caught is this rail's own: `handoffPerMinute` was resolved here, clamped here, refused at boot,
 * documented in `define_config.ts`, reported by the doctor check, and read by NOBODY. The grep for
 * a consumer answered zero for the life of the feature. Nothing in this package could notice,
 * because a bound nothing reads is well-typed.
 *
 * P1 also lists `docs/reference/configuration.md` among the places that field was published, and
 * that page does not exist in this repository: the documentation tree is wave 2's work for sol as
 * much as for this satellite, which is why `bin/test.ts` names the `docs` tier out and
 * `check-docs-code.mjs` is red in the guard register by design. So the public-surface half of this
 * bound is `define_config.ts` alone today, and the page gets its row when the tree arrives.
 *
 * ## WHY THIS TABLE COULD NOT BE WRITTEN BEFORE THIS COMMIT
 *
 * P5 specifies it and P5 shipped without it, deliberately, because the record is TOTAL and has no
 * entry meaning "nothing applies this". Born one commit earlier it would have had to carry a row
 * for `handoffPerMinute` naming a consumer that did not exist, which is either uncompilable or a
 * fabricated row leaving the gate green over the exact defect the table is for. It lands with P1,
 * in the commit that gives that field a real reader, and the first thing it did was go red on P1's
 * own new field until this row was written. That is P5's mutant (c) planted for real.
 *
 * ## THE ONE ENTRY THAT IS WEAKER THAN IT LOOKS, named rather than smoothed over
 *
 * `enabled` names `boot/routes.ts`, which is true about the BOUND and not about this resolved
 * VALUE: every applier of `enabled` reads `config.ai.companion.enabled` off the declared config
 * instead of calling the resolver, so `settings.enabled` itself has no reader. That is a second
 * instance of this rail's own shape that nobody filed, it is far milder than
 * `handoffPerMinute`'s because the bound IS applied, and it is recorded here rather than closed
 * because closing it means deciding whether the mount gate should resolve settings at all, which is
 * a question about boot and not about this table.
 *
 * ## WHAT IT DOES NOT PROVE
 *
 * That the named consumer is the ONLY one. The table proves a field has a named applier and
 * `ai_companion_bounds_have_consumers.spec.ts` proves the named file contains the named symbol;
 * neither can say a fifth reader has not appeared elsewhere. The entries are STRINGS rather than
 * imports on purpose, so this stays a census and adds no edge to the module graph.
 */
export const COMPANION_BOUND_CONSUMERS: Record<
  keyof CompanionSettings,
  { readonly file: string; readonly symbol: string }
> = {
  enabled: { file: 'src/boot/routes.ts', symbol: 'multitenancyAiRoutes' },
  sessionTtlMs: { file: 'src/companion/companion_session.ts', symbol: 'open' },
  tokenTtlMs: { file: 'src/companion/companion_session.ts', symbol: 'open' },
  maxStreamsPerUser: { file: 'src/companion/companion_limiter.ts', symbol: 'acquire' },
  payloadMaxBytes: {
    file: 'src/companion/ai_companion_controller.ts',
    symbol: 'maxBase64CharsFor',
  },
  handoffPerMinute: { file: 'src/cost/ai_rate_limiter.ts', symbol: 'resolveAiRateLimitPolicies' },
  handoffPerTenantPerMinute: {
    file: 'src/cost/ai_rate_limiter.ts',
    symbol: 'resolveAiRateLimitPolicies',
  },
  attachPerUserPerMinute: {
    file: 'src/cost/ai_rate_limiter.ts',
    symbol: 'resolveAiRateLimitPolicies',
  },
  acceptedMediaTypes: {
    file: 'src/companion/ai_companion_controller.ts',
    symbol: 'acceptedMediaTypes',
  },
  leaseTtlMs: { file: 'src/companion/companion_limiter.ts', symbol: 'leaseTtlMs' },
}

/**
 * The longest base64 string that can carry `maxBytes`, used to bound a decode before it happens.
 *
 * A FUNCTION OF THE AUTHORITATIVE BOUND RATHER THAN A SECOND READING OF IT, which is the whole
 * point. The handoff used to pre-filter with `Math.ceil((data.length * 3) / 4) > payloadMaxBytes`,
 * an independently rounded restatement of the same relation, and it rounded the wrong way: a
 * payload of exactly `payloadMaxBytes` encodes to `4 * ceil(262144 / 3)` = 349528 characters,
 * whose `ceil(349528 * 3 / 4)` is 262146, so the one payload the published bound promises to
 * accept was refused as too large. Deriving the character count from the byte count cannot make
 * that mistake, because there is only one relation and one place it is written.
 *
 * THE DIRECTION OF THE SLACK IS THE PROPERTY, and it is arithmetic rather than a test. Base64
 * carries three bytes in four characters, so `4 * ceil(maxBytes / 3)` is the exact padded length
 * of the largest admissible payload. A string that long decodes to at most `3 * ceil(maxBytes / 3)`
 * bytes, which exceeds `maxBytes` by at most two, so this filter can over-admit by two bytes'
 * worth and can NEVER over-refuse. The decode's own `bytes.length > payloadMaxBytes` check is what
 * settles those last two bytes, which is why the pre-filter is allowed to be loose in that
 * direction and not in the other: a cheap bound that refuses a legitimate payload is a bug, and a
 * cheap bound that admits two bytes too many is a buffer the real check then rejects.
 */
export function maxBase64CharsFor(maxBytes: number): number {
  return 4 * Math.ceil(maxBytes / 3)
}
