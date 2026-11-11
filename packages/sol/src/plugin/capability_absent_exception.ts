import PluginException from './plugin_exception.js'

/**
 * Thrown when a capability a consumer declared it REQUIRES is not in the registry and the posture
 * it declared for that absence is `fail-closed`.
 *
 * ## Why this is an exception and not an `undefined`
 *
 * `consume(key)` answers `undefined` for a capability nobody provided, which is right for its
 * callers: a plugin composing optionally has to be able to ask. `14-metering.md`'s MTR-05 is about
 * the other kind of consumer, the one whose work is not allowed to proceed without the capability,
 * and for that one an `undefined` is a value it can ignore by accident. The invariant's own words:
 * "a satellite cannot silently admit unmetered work, because the capability's absence is a typed
 * refusal rather than an undefined it can ignore".
 *
 * ## The message names the install, because that is the only action the operator has
 *
 * `12-contracts.md` section 4 already settled this shape for `TenantQueue`, whose fail-closed row
 * reads "a clear failure at the first `dispatch()`. Losing jobs silently is worse than not
 * starting. The message names the `npm i`." A capability absence is the same event one level up: a
 * package the host did not install, discovered at the first call rather than at boot, because the
 * registry is populated by whichever plugins the host registered.
 *
 * A 503 and not a 500, for the reason the status is load bearing: nothing is broken, something is
 * not installed, and a client retrying after the operator installs it will succeed.
 */
export default class CapabilityAbsentException extends PluginException {
  static status = 503
  static code = 'E_CAPABILITY_ABSENT'
}

export { CapabilityAbsentException }
