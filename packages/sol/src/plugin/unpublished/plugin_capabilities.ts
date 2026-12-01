import { AsyncLocalStorage } from 'node:async_hooks'
import { isTrustedSatellite } from './plugin_env.js'
import { declaredPluginPermissions } from './plugin_declarations.js'
import { grantOf } from './plugin_permission_enforcement.js'
import type { PluginName } from '../../sdk/brands.js'
import type { PluginCapabilities, PluginGrants } from '../../types/plugin_capabilities.js'

/**
 * PLT-01's mint, and the one act that is both the mint and the entry.
 *
 * WHAT THIS REPLACES, because the shape of the defect is the whole reason for the shape of the fix.
 * `plugin_execution_scope.ts` published `pluginScope` with three members: `run` to enter a scope,
 * `current` to read it and `untrustedActive` to ask one question of it. Entering and invoking were
 * TWO acts and nothing tied them, so `run` had zero call sites in any `src/` while its own docblock
 * said "Core enters this scope whenever it invokes a plugin-supplied callback" and three production
 * controls read the scope it never entered. {@link enterPluginInvocation} is ONE act: it derives the
 * posture, installs it, and hands it to the body. There is no `run` to forget, because there is
 * nothing to enter that is not already the argument the body receives, and PLT-01's third parameter
 * on `TenantAuthorizer` is what makes the compiler ask for it at the invocation site.
 *
 * WHY THERE IS STILL AN ASYNCLOCALSTORAGE HERE, WHICH DIVERGES FROM PLT-01'S LETTER AND IS MEASURED
 * RATHER THAN ASSUMED. PLT-01 asks that "every `AsyncLocalStorage` read of trust" be removed, on the
 * reasoning that a plugin "holds nothing to call, because there is no other way to reach a
 * connection". There is: Lucid's adapter interface is `query(modelConstructor, options)` and has no
 * parameter a capability could travel in, so a plugin that imports a host model and calls
 * `User.all()` reaches the tenant's data through `tenant_adapter.ts`'s `modelConstructorClient` and
 * never through anything this object could hand it. Deleting the ambient read would therefore delete
 * the Postgres-enforced firewall for the path every query actually takes, while four documents went
 * on saying the plugin was contained, which is link three of `10-platform.md` section 2 recreated one
 * layer down. So the store survives and what changed is WHAT IT HOLDS: a capability whose posture is
 * a total two-member vocabulary derived from declarations, rather than a `{ plugin, trusted }` pair
 * behind a boolean that defaults to trust. PLT-01's block records the three halves of that: what
 * closes is forgettability and granularity, what does not close is the default direction, and the
 * acceptance bullet asking that no store carry a trust FLAG is held literally by
 * `scripts/check-plugin-capability-mint.mjs` rule 5.
 *
 * THE PIN IS INSTALLED ONLY FOR A NAMED INVOCATION, AND THAT IS NOT THE SAME CLAIM AS DECISION 4's.
 * `12-contracts.md` section 8's fourth decision, taken on 2026-09-15, makes the invoker's plugin
 * identity optional and says absence "mints the untrusted capability object, which is PLT-01's fail
 * posture, so no invocation runs unminted". That is honoured: the body of an unnamed invocation
 * receives the restrictive object and can do nothing with it. Installing that object as the ambient
 * pin is a different act with a different consequence, and the consequence was measured here:
 * `audit/audit_log_service.ts` runs every host audit destination through the invoker with no plugin
 * name, so an unconditional pin would route the host's own audit writes to a SELECT-only connection
 * and break the fan-out. Decision 4 recorded this cost as an attribution problem; it is a functional
 * break, and that correction is this module's. So an unnamed invocation gets the object and no pin,
 * because an unnamed invocation is one of sol's own seams and sol's code is trusted. What that
 * leaves open is a plugin seam sol forgot to NAME, which is the one failure this arrangement can
 * still have, and it is exactly what rule 3 of the scan exists to refuse.
 */
const als = new AsyncLocalStorage<PluginCapabilities>()

/**
 * Every invocation that ran with no plugin name, by the label its invoker gave it.
 *
 * PLT-03'S HALF OF DECISION 4'S COST, and the reason this lives here rather than in the doctor. The
 * fourth decision of `12-contracts.md` section 8 made the invoker's plugin identity optional and
 * recorded the cost in one line: "a host seam such as the audit fan-out then runs under the untrusted
 * object and is indistinguishable from an anonymous plugin, and the doctor line PLT-03 owns should
 * report every invocation that ran unnamed". A count alone would not be worth printing, because sol's
 * own seams are unnamed by design and the number is therefore never zero. The LABEL is what makes it
 * actionable: an operator reading `audit-destination` sees sol's fan-out, and an operator reading a
 * label that looks like a plugin seam has found the one failure this arrangement can still have.
 *
 * RECORDED AT THE MINT AND NOT AT THE INVOKER, so a second caller of the mint cannot omit it: the
 * label is a parameter of the one act that derives a posture, which is the same argument PLT-01 makes
 * about the capability itself. The set is bounded by {@link MAX_UNNAMED_LABELS} because a label is a
 * caller-supplied string and an unbounded set keyed on one is a leak with a long fuse; the overflow is
 * counted rather than dropped silently, so the doctor can say the list is partial.
 */
const MAX_UNNAMED_LABELS = 64

const unnamedLabels = new Set<string>()
let unnamedOverflow = 0

/** What {@link enterPluginInvocation} recorded about unnamed invocations in this process. */
export function unnamedInvocations(): { labels: readonly string[]; overflowed: number } {
  return { labels: [...unnamedLabels], overflowed: unnamedOverflow }
}

/** Forget the unnamed-invocation record. For specs only, and named so that is unmistakable. */
export function resetUnnamedInvocationsForTest(): void {
  unnamedLabels.clear()
  unnamedOverflow = 0
}

function recordUnnamed(label: string): void {
  if (unnamedLabels.has(label)) return
  if (unnamedLabels.size >= MAX_UNNAMED_LABELS) {
    unnamedOverflow += 1
    return
  }
  unnamedLabels.add(label)
}

/**
 * Derive the posture for one invocation and run `fn` under it.
 *
 * THE ONE SANCTIONED ASSERTION, on the footing every other brand in this package states: the literal
 * is ANNOTATED before it is asserted, which is the rule SCP-04's record established after a required
 * field added to an interface left this package typechecking clean. An assertion does not check the
 * shape it asserts, so the annotation is what makes a member added to {@link PluginCapabilities} a
 * compile error here rather than a silently absent grant.
 *
 * The posture is derived and not passed, so no caller can ask for a capability it was not owed. A
 * caller supplies an identity and a label; what that identity may do is this function's answer and
 * nobody else's.
 *
 * PLT-02 PUT THE DECLARATION INTO THE DERIVATION, and the three lines below are written out one per
 * grant rather than folded, because that is what keeps the annotation load bearing: a fourth member
 * on {@link PluginGrants} is a missing-property error on this literal. Trust opens the gate and the
 * declaration decides what comes through, which {@link grantOf} carries with the measurement of what
 * each of the three grants actually derives from, since only one of them has a permission at all.
 */
// @sol-invariant PLT-01 choke
export function enterPluginInvocation<T>(
  plugin: PluginName | undefined,
  label: string,
  fn: (caps: PluginCapabilities) => T
): T {
  const trusted = plugin !== undefined && isTrustedSatellite(plugin)
  const declared = plugin === undefined ? [] : declaredPluginPermissions(plugin)
  const unbranded: PluginGrants = {
    plugin,
    tenantPlane: grantOf('tenantPlane', trusted, declared),
    hostSingletons: grantOf('hostSingletons', trusted, declared),
    sensitiveCapabilities: grantOf('sensitiveCapabilities', trusted, declared),
  }
  const caps = unbranded as PluginCapabilities
  // An unnamed invocation is one of sol's own seams: it receives the contained object and installs
  // no pin, for the reason the module docblock measures on the audit fan-out. Its label is recorded
  // so PLT-03's doctor can report it, which is decision 4's own stated mitigation.
  if (plugin === undefined) {
    recordUnnamed(label)
    return fn(caps)
  }
  return als.run(caps, () => fn(caps))
}
// @sol-invariant-end PLT-01

/**
 * The capability of the invocation currently executing, or `undefined` outside one.
 *
 * The three readers `10-platform.md` section 2's link two tabulates call this and ask the object
 * what they are owed, instead of asking a boolean whether to arm. `undefined` means no plugin
 * invocation is on the stack, which is sol's own code and the host's: see the module docblock for
 * why that default is trust and why PLT-01 does not close it.
 */
export function activePluginCapabilities(): PluginCapabilities | undefined {
  return als.getStore()
}
