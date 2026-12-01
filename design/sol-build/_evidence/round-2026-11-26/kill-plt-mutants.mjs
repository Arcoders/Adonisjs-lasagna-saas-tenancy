/**
 * Wave 5's campaign: PLT-01, PLT-02, PLT-03, F26 and F81, one corpus for the whole wave.
 *
 * WHY ONE CAMPAIGN AND NOT FIVE. `19-verification.md` and discipline rule 8 ask for a mutant per
 * guard, and `kill-iso09-iso15-mutants.mjs` already carries two invariants in one file, which is the
 * precedent. Here the reason is stronger than precedent: the five subjects are one mechanism read
 * five ways. PLT-01 mints the capability, PLT-02 derives what it grants, PLT-03 asks where a query
 * holding it would go, and F26 and F81 are the two callback families that had to start passing
 * through the invoker before any of that reached them. A mutant in one is usually visible to another
 * one's oracle, and keeping them apart would hide exactly that.
 *
 * THE DIRECTORY CARRIES THE WAVE'S DATE AND NOT THE CAMPAIGN'S. PLT-01 landed in `eff71b8` and F26
 * with F81 in `08bc66d`, both on 2026-11-26; this file was written and run on 2026-12-01 with PLT-02
 * and PLT-03. The `round-` prefix is the layout rule 1 of `check-mutant-campaigns.mjs` discovers
 * campaigns by and nothing more, which the wave 6 campaign's own docblock says in those words.
 *
 * THIS DIRECTORY NAMES NO ROUND THAT WAS SAT. The round-and-record loop was closed by the user's
 * decision of 2026-11-07, "no mas rondas", so wave 5 has no lens and no reader. What that costs is
 * what section F of `WAVE-4-2026-11-07-the-nineteen-and-the-end-of-the-loop.md` says it costs: these
 * repairs rest on their witnesses and not on anybody having read them. A dead mutant is the strongest
 * substitute available, because a green spec proves a mechanism works today and a dead mutant proves
 * the spec would NOTICE if it stopped.
 *
 * THE FOUR ORACLES
 *   tsc     `npm run typecheck` in packages/sol. Four of PLT-01's claims and three of PLT-02's are
 *           compile claims, and a compile claim nobody plants is prose, which is the sentence
 *           `execute_extension.ts` carried falsely from wave 6 until wave 5 planted it.
 *   spec    `npm test` in packages/sol against a declared floor of five. The suite EXITS 1 on every
 *           run because that floor is five deliberate failures, so the exit code is not the signal
 *           and the tally is: a probe written in the pass of 2026-11-05 read the exit code as a kill
 *           and reported green over three real holes. A tally of floor+1 is re-run, because one
 *           known flake fires about one run in twelve.
 *   mint    `scripts/check-plugin-capability-mint.mjs`, PLT-01's scan, spawned directly.
 *   perm    `scripts/check-plugin-permissions.mjs`, PLT-02's scan, spawned directly.
 *
 * WHY TWO SCAN ORACLES RATHER THAN ONE. They answer different questions and the campaign needs to
 * tell which one fired. The mint scan holds the SEAM set, the mint's one entry and the absence of a
 * trust flag; the permission scan holds the enforcement table, the choke, the mint's derivation and
 * the two ratchets. Several mutants below are killed by the second while the first stays green, and
 * a single merged oracle would have reported those as "a scan went red", which is the shape D4
 * measured when a counter stood in for a locator.
 *
 * FIVE ARMS ARE EXPECTED TO SURVIVE, and four of them are claims about what must STAY GREEN: a
 * campaign that only plants failures cannot tell a gate that works from a gate that is red at
 * everything. Those four are the eleventh, twentieth, twenty-fourth and thirty-first, and a kill
 * there is the finding, which `expect: 'alive'` says.
 *
 * THE FIFTH IS DIFFERENT AND IS THE MOST USEFUL THING THIS CAMPAIGN PRODUCED. The thirty-fourth went
 * in as a `mustKill`, hard-coding the plane the firewall probe reads instead of reading the ambient
 * store, and it SURVIVED. Measuring why is worth more than the kill would have been: the probe's own
 * fail-closed guard refuses outright when its name is on the operator's allowlist, so `trusted` is
 * false at its mint without exception, so the store it reads can only ever say `read-only`. A
 * constant read and the constant are the same program, which is a null mutant wearing a mutant's
 * name. Its row carries the measurement and why the real form is kept anyway.
 *
 * WHAT NO ORACLE HERE CAN SEE, and each of these is a claim carried by review rather than by a case.
 *   1. POSTGRES REFUSING A WRITE. The read-only firewall has two layers and only one of them is in
 *      this package: `routeTenantPlane` decides which connection a query goes to, and the SELECT-only
 *      role is what denies the write. Nothing here opens a connection. `10-platform.md` section 7's
 *      third decision keeps both layers deliberately, and this campaign measures the first.
 *   2. A REAL PROVISIONING RUN OR A REAL REQUEST. F26's 25 call sites need an ace command or a queue
 *      job and F81's need an HTTP request; this package has a tier for neither. Both repairs are
 *      chokes for exactly that reason, so what the cases drive is the one function all the callers
 *      inherit from.
 *   3. THE CONSENT PROMPT. Adding `permissions` to the AI satellite's manifest means `configure` now
 *      asks before installing it, and a non-interactive install without `--accept-permissions` is a
 *      refusal. That path is an ace command with a TTY and is carried by `permissionsGranted`'s own
 *      specs, not by anything here.
 *   4. A THIRD-PARTY PLUGIN. Every `definePlugin` consumer in this workspace is first-party, which is
 *      the measurement `10-platform.md` section 2 rests its severity judgement on. The whole chain is
 *      a trap armed for the first third-party plugin, and a campaign cannot load one.
 *
 * Run:   node design/sol-build/_evidence/round-2026-11-26/kill-plt-mutants.mjs [--only <n>]
 * Ask:   node design/sol-build/_evidence/round-2026-11-26/kill-plt-mutants.mjs --dry-run
 */
import { readFileSync, writeFileSync } from 'node:fs'
import { spawnSync } from 'node:child_process'
import { join } from 'node:path'
import process from 'node:process'

const ROOT = join(import.meta.dirname, '..', '..', '..', '..')
const PKG = join(ROOT, 'packages', 'sol')
const SPEC_FAILURE_FLOOR = 5

const F = {
  mint: 'packages/sol/src/plugin/unpublished/plugin_capabilities.ts',
  enforcement: 'packages/sol/src/plugin/unpublished/plugin_permission_enforcement.ts',
  declarations: 'packages/sol/src/plugin/unpublished/plugin_declarations.ts',
  permissions: 'packages/sol/src/plugin/plugin_permissions.ts',
  grants: 'packages/sol/src/types/plugin_capabilities.ts',
  dispatcher: 'packages/sol/src/plugin/define_plugin.ts',
  invoker: 'packages/sol/src/sdk/execute_extension.ts',
  adapter: 'packages/sol/src/isolation/unpublished/tenant_adapter.ts',
  routing: 'packages/sol/src/isolation/unpublished/tenant_plane_routing.ts',
  probe: 'packages/sol/src/plugin/unpublished/plugin_firewall_probe.ts',
  doctor: 'packages/sol/src/plugin/unpublished/plugin_doctor_service.ts',
  hooks: 'packages/sol/src/sdk/hook_registry.ts',
  macros: 'packages/sol/src/http/request_macros.ts',
  authorizers: 'packages/sol/src/plugin/unpublished/authorizer_registry.ts',
  funnel: 'packages/sol/src/plugin/unpublished/plugin_core_access.ts',
  aiProvider: 'packages/ai/src/boot/ai_provider.ts',
  aiManifest: 'packages/ai/package.json',
  guardMint: 'scripts/check-plugin-capability-mint.mjs',
}

const KINDS_ARRAY = "  'db_write',\n] as const satisfies ReadonlyArray<PluginPermission['kind']>"
const UNION_LAST = "  | { readonly kind: 'db_write' }\n"
const SCOPE_ARM = "    case 'scheduler':\n    case 'network_external':\n    case 'db_write':\n      return null"

const MUTANTS = [
  // ============================================================ PLT-01, the four compile claims
  {
    n: 1,
    mustKill: 'tsc',
    what: 'the capability dropped from the run the invoker hands the body',
    file: F.invoker,
    from: '    readonly caps: PluginCapabilities\n',
    to: '',
    why: "PLT-01's first compile claim. `12-contracts.md` section 8's fifth decision is taken as ONE OBJECT, so the capability rides `ExtensionRun`, and removing it has to break every reader rather than leave a body holding nothing. What fires is the mint's own annotation: `SolExtensionRun` still takes a `caps` it cannot put anywhere",
  },
  {
    n: 2,
    mustKill: 'tsc',
    what: 'a fourth grant added to PluginGrants with nothing deriving it',
    file: F.grants,
    from: '  /** Whether this invocation may provide or consume a `sensitive` capability. */\n',
    to: '  /** PLANTED. */\n  readonly plantedGrant: FunnelAccess\n  /** Whether this invocation may provide or consume a `sensitive` capability. */\n',
    why: "PLT-01's third compile claim and the correction wave 5 made to wave 6's false one. The mint ANNOTATES its literal before asserting it, so a member added to the interface is a missing-property error at the mint rather than a silently absent grant. The wave-6 variant of this claim was FALSE, measured by planting `readonly plantedMember: string` on `ExtensionResult` and watching the package typecheck clean: a source missing a member the branded target requires leaves the target assignable to the source, and `as` admits either direction. Both brands name their unbranded half now. PLT-02 added a second site: the posture map in the enforcement module is keyed on `keyof Omit<PluginGrants, 'plugin'>`, so this plant is red twice",
  },
  {
    n: 3,
    mustKill: 'tsc',
    what: 'a capability literal forged outside the one mint',
    file: F.funnel,
    from: '  const caps = activePluginCapabilities()\n',
    to: "  const caps = { plugin: undefined, tenantPlane: 'read-write', hostSingletons: 'granted', sensitiveCapabilities: 'granted' } as PluginGrants as unknown as ReturnType<typeof activePluginCapabilities>\n",
    why: "PLT-01's second compile claim, at the sharpest place to make it: a READER forging the object it is supposed to consult. The brand is a `unique symbol` the types module declares and does not export, so the literal is TS2741 on the brand and the double assertion needed to get past it is itself the finding: this is what an attempt to forge a capability looks like in source, and `check-plugin-capability-mint.mjs` can see it because it has to NAME the type",
  },
  {
    n: 4,
    mustKill: 'tsc',
    what: 'the invoker calling the mint with the frozen two-argument signature',
    file: F.invoker,
    from: '        const body = enterPluginInvocation(options.plugin, label, (caps) =>\n',
    to: '        const body = enterPluginInvocation(options.plugin, (caps) =>\n',
    why: 'TS2554, and the claim is that the mint and the entry are ONE ACT so there is nothing to forget. PLT-02 added the label to this call because PLT-03 reports every invocation that ran unnamed and a count would never be zero; what makes the label unforgettable is that it is a parameter of the mint rather than something the invoker records beside it',
  },

  // ============================================================ PLT-01, the scan against the tree
  {
    n: 5,
    mustKill: 'mint',
    what: 'a `trusted` flag planted on PluginGrants, which is the predicate coming back',
    file: F.grants,
    from: '  /** The plugin this object was minted for, or `undefined` for an unnamed invocation. */\n',
    to: '  /** PLANTED. */\n  readonly trusted: boolean\n  /** The plugin this object was minted for, or `undefined` for an unnamed invocation. */\n',
    why: "THE PLANT THAT SURVIVED THE GUARD'S FIRST VERSION, which is why it is in this corpus rather than in a comment. `10-platform.md` section 5 asks that no `AsyncLocalStorage` in sol carry a trust flag, and rule 5 holds it literally. Its member reader read ONE interface body and stopped, so the flag planted on `PluginGrants` was invisible: the store is typed `PluginCapabilities`, and the very split PLT-01 introduced to make the mint's annotation load bearing hid the flag one `extends` away from the only place the rule looked. The reader walks the base list now",
  },
  {
    n: 6,
    mustKill: 'mint',
    what: '`pluginScope` reintroduced under its own name',
    file: F.mint,
    from: 'export function activePluginCapabilities(): PluginCapabilities | undefined {\n',
    to: 'export const pluginScope = { untrustedActive: () => false }\n\nexport function activePluginCapabilities(): PluginCapabilities | undefined {\n',
    why: "`10-platform.md` section 5 asks for this by ABSENCE, and absence is worth a rule rather than a memory: the module was deleted, and a re-introduction under the same name restores the exact predicate PLT-01 exists to remove, defaulting to trust with no call site arming it. The planted body is the frozen one's shape, a boolean whose `false` means allow",
  },
  {
    n: 7,
    mustKill: 'mint',
    what: 'a new callback seam added to the dispatcher with no routing and no ledger row',
    file: F.dispatcher,
    from: "        case 'schedule': {\n",
    // The planted case names an UNROUTED module, `plugin_env.js`, and the first version named
    // `authorizer_registry.js`, which routes: rule 2 would then have read the new seam as routed and
    // had nothing to say, so the mutant would have been killed by some other rule and reported as a
    // pass. A mutant has to be in the state its claim describes, which is the state this one is for:
    // neither routed nor declared.
    to: "        case 'planted': {\n          const { isTrustedSatellite } = await import('./unpublished/plugin_env.js')\n          void isTrustedSatellite(name)\n          return\n        }\n        case 'schedule': {\n",
    why: "THE PROPERTY PLT-01's GUARD FIELD ENDS ON, and the only one its predicate can have in the wave that lands it: 'a new callback type added to `definePlugin` without a minting site fails CI'. The invariant's own correction of 2026-09-15 then says the scan cannot go green before middleware and the data-change subscriber are routed, which this wave does not do, so the residue is a LEDGER and this plant is the thing the ledger buys. The seam set is read out of the dispatcher's own `switch`, so the plant does not need a type to exist",
  },
  {
    n: 8,
    mustKill: 'mint',
    what: 'a ledger row left behind for a seam that IS routed',
    file: 'packages/sol/plugin-capability-mint.debt.json',
    from: '    "schedule": {',
    to: '    "requestMacro": {\n      "closedBy": "planted",\n      "why": "PLANTED: a declaration left behind by a seam somebody routed, which is how a ledger stops meaning anything. Rule 2 holds the ledger against the dispatcher in BOTH directions for exactly this."\n    },\n    "schedule": {',
    why: 'Rule 2 in the other direction, and it is the half that keeps a ledger honest rather than growing. A row for a seam that has since been routed is a licence nobody is using, and the ordering the ledger states in its own header is that a row LEAVES in the commit that routes its seam, which is the same ordering the AI bundle gives its mutant corpus and `module_graph.ts` gives its target rules',
  },
  {
    n: 9,
    mustKill: 'mint',
    what: 'the plugin identity dropped from the authorizer chain invoker call',
    file: F.authorizers,
    from: '            ...(plugin !== undefined ? { plugin } : {}),\n',
    to: '',
    why: "Rule 6, which asks whether a routed seam passes `plugin` on EVERY invoker call it makes rather than once. This is the one failure the arrangement can still have: an unnamed invocation installs no ambient pin, by the correction `plugin_capabilities.ts` measured on the audit fan-out, so a plugin seam sol forgot to name runs with the contained object and nothing pinned, and the three controls read `undefined` as core's own code",
  },
  {
    n: 10,
    mustKill: 'mint',
    what: 'the probe removed from MINT_CALLERS while it still calls the mint',
    file: F.guardMint,
    from: "  'src/plugin/unpublished/plugin_firewall_probe.ts',\n",
    to: '',
    why: "Rule 3, and PLT-03's half of it. The mint is the mint AND the entry in one act, so a second caller is a second way to install a capability: the probe is listed rather than exempted, with the reason `12-contracts.md` section 8's fifth decision gives, that the minter stays a standalone function precisely so the doctor can mint without running an extension. The rule is held in both directions, so a stale entry that widens the allowed set for free is red too",
  },
  {
    n: 11,
    expect: 'alive',
    what: 'NULL ARM: a new seam added to the dispatcher WITH a ledger row',
    file: F.dispatcher,
    from: "        case 'schedule': {\n",
    // THE FIRST VERSION OF THIS ARM DIED AND THE PLANT WAS WRONG, NOT THE GUARD. It pointed the new
    // case at `authorizer_registry.js`, which DOES route its seam through the invoker, so rule 2 saw
    // a seam that was both routed and declared and went red for exactly the reason it exists: a
    // declaration left behind by a seam somebody routed. A null arm for the ledger has to name an
    // UNROUTED module, which `plugin_env.js` is, so what the arm asserts is what it meant to assert.
    to: "        case 'planted': {\n          const { isTrustedSatellite } = await import('./unpublished/plugin_env.js')\n          void isTrustedSatellite(name)\n          return\n        }\n        case 'schedule': {\n",
    extra: [
      {
        file: 'packages/sol/plugin-capability-mint.debt.json',
        from: '    "schedule": {',
        to: '    "planted": {\n      "closedBy": "planted",\n      "why": "NULL ARM: the declared half of M7, so a kill here would mean the ledger buys nothing and M7\'s kill means nothing either."\n    },\n    "schedule": {',
      },
    ],
    why: "M7's null arm. If this DIED the ledger would be unusable, every seam would have to be routed in the wave that adds it, and M7's kill would be measuring a scan that is red at everything rather than a scan that is red at an undeclared seam. `tsc` is expected to go red here and that is not the oracle: `PluginBootEntry` has no `planted` member, so the dispatcher's `assertNever` refuses it, which is the closed-union guarantee doing its own job one layer away from this rule. What `expect: 'alive'` asserts is that the MINT SCAN stays green, so this arm is judged on its own oracle and the campaign reports a kill by any other as exactly that",
    nullArmOracle: 'mint',
  },

  // ============================================================ F26 and F81, the two seam families
  {
    n: 12,
    mustKill: 'spec',
    what: 'the frozen hook invocation restored, so a hook gets no run at all',
    file: F.hooks,
    from: '        await executeExtension(async (run) => run.complete(await hook(ctx, run)), {',
    to: '        await (hook as unknown as (c: typeof ctx) => Promise<void>)(ctx)\n        await executeExtension(async (run) => run.complete(undefined), {',
    why: "F26 verbatim: `HookRegistry.run` was `await hook(ctx)`, 'the one seam family with no deadline, no abort signal and no attribution, while the authorizer chain and the audit fan-out beside it had all three'. The subject is 25 call sites over eleven files, eight ace commands, two jobs and the healer, and all 25 reach this one `run`, which is why the repair is a choke. The invoker is left in place so the plant is only about what the hook receives",
  },
  {
    n: 13,
    mustKill: 'spec',
    what: 'the hook deadline dropped, which is F26 hang backstop',
    file: F.hooks,
    from: '          timeoutMs: deadlineMs,\n          ...(plugin !== undefined ? { plugin } : {}),',
    to: '          ...(plugin !== undefined ? { plugin } : {}),',
    why: "F26's own sentence is that a hanging `before:provision` hook blocks provisioning INDEFINITELY. The deadline is a HANG BACKSTOP and not a budget, which is why ten minutes is generous on purpose and a caller with a longer one passes its own; dropping it restores the indefinite block. There is no config field for it, because a knob with one reader inside this package and no host asking for it is the R4 shape `check-config-has-reader.mjs` refuses",
  },
  {
    n: 14,
    mustKill: 'spec',
    what: 'the before-hook posture flipped so a timeout no longer aborts the operation',
    file: F.hooks,
    from: "        if (phase === 'before') throw error\n",
    to: '',
    why: "The two phases keep the postures the frozen contract gave them and a timeout is just another throw: `before` propagates so an overrun aborts what it was holding, fail-closed, which is the direction F26's 'blocks provisioning indefinitely' asks for. Flipping it makes the deadline decorative, which is worse than not having one: the operation continues with a hook still running against it",
  },
  {
    n: 15,
    mustKill: 'spec',
    what: 'the after-hook failure logged without the plugin that registered it',
    file: F.hooks,
    from: '        await this.#logAfterFailure(phase, event, error, plugin)',
    to: '        await this.#logAfterFailure(phase, event, error, undefined)',
    why: "F26's attribution half, which the ledger row states as its complaint: an `after` failure 'is logged with `phase` and `event` and never the plugin that registered it'. That was STRUCTURAL rather than an oversight: the store held bare functions, so by the time `run` logged there was nothing left to ask. The store holds a pair now and this plant throws the answer away at the one place that has it",
  },
  {
    n: 16,
    mustKill: 'spec',
    what: 'the frozen macro memo restored: the value after the await instead of the promise before it',
    file: F.macros,
    from: '    self[memoKey] = inFlight\n',
    to: '    self[memoKey] = await inFlight\n',
    why: "THE BEST MUTANT IN THIS CORPUS, because it is F81 reproduced rather than imagined and it is one `await`. The memo is the IN-FLIGHT PROMISE written before the await, not the value written after it: two concurrent reads of `request.foo()` both passed a presence check against a slot nothing had written, so a plugin's resolver ran TWICE per request. The comment above that check explained with real care why it tests presence rather than truthiness, which is correct and is correct about sequential reads only, and the care is what made it survive the carry",
  },
  {
    n: 17,
    mustKill: 'spec',
    what: 'a rejected macro promise memoised, so one failure poisons every later read',
    file: F.macros,
    from: '    } catch (error) {\n      delete self[memoKey]\n      throw error\n    }',
    to: '    } catch (error) {\n      throw error\n    }',
    why: "The one way the promise form is weaker than the value form if written without this arm, and the reason it is in the corpus is that it is a defect the REPAIR would have introduced. A stored rejected promise makes every later read in the same request fail with the first read's error, including a read that would now succeed, and on an unawaited slot it is an unhandled rejection. Clearing the slot restores the frozen behaviour for the error path exactly",
  },
  {
    n: 18,
    mustKill: 'spec',
    what: 'the macro resolver called raw, outside the invoker',
    file: F.macros,
    from: '    const inFlight = executeExtension(async (run) => run.complete(await spec.resolve(this, run)), {',
    to: '    const inFlight = Promise.resolve(spec.resolve(this, undefined as never))\n    void ((_unused) => _unused)({',
    why: "F81's other half from the same ledger row: `spec.resolve` was 'called raw', so a plugin macro got no deadline, no signal and no attribution while the authorizer chain beside it had all three. The deadline here is the authorizer's 1000ms and not the hook's ten minutes, because a macro resolves DURING a request and shares the caller's latency budget",
  },
  {
    n: 19,
    mustKill: 'mint',
    what: 'the plugin name dropped from the macro installer at the dispatcher',
    file: F.dispatcher,
    from: '          registerTenantRequestMacro(entry, name)',
    to: '          registerTenantRequestMacro(entry)',
    why: "THE PLANT THAT SURVIVED THE ENTIRE SUITE, and it is the most useful thing wave 5 measured. Dropping `name` here left all 853 tests green: the macro attribution witness called the INSTALLER directly and never the facade, and the scan's other rules read the seam's own module and never the dispatcher that feeds it. So the plugin identity could be lost at the one place every registration passes through, and the only thing that would have noticed is an author reading a log line that said `host`. The explanation was not the guard; it was the witness. It is rule 7 now, held one-directionally because `capability` is declared unrouted and still threads its name for the boot-time trust gate",
  },
  {
    n: 20,
    expect: 'alive',
    what: 'NULL ARM: a hook author body that ignores its run',
    file: 'packages/sol/tests/@guarantees/behavior/unit/lifecycle_hook_bound.spec.ts',
    from: "    hooks.before('provision', recording(seen))",
    to: "    hooks.before('provision', (_c: never) => undefined)\n    hooks.before('provision', recording(seen))",
    why: "Both seams take a run as a new LAST parameter, which binds the INVOKER and not the author: a shorter callback stays assignable under TypeScript's arity rule, so this is additive for every hook any host has already written. If this arm DIED, wave 5 would be a breaking change for every host hook and the 'additive' claim in two commit messages would be false. It is the same claim PLT-01's fourth compile mutant documents on the authorizer side, the one that keeps a green compile rather than a red one",
    nullArmOracle: 'spec',
  },

  // ============================================================ PLT-02, the derivation
  {
    n: 21,
    mustKill: 'tsc',
    what: 'a fifth permission kind on the array with no enforcement row',
    file: F.permissions,
    from: KINDS_ARRAY,
    to: "  'db_write',\n  'planted_kind',\n] as const satisfies ReadonlyArray<PluginPermission['kind']>",
    why: "PLT-02's own stated mutant, verbatim: 'add a member to `PLUGIN_PERMISSIONS` with no minting entry: compile error'. The table `satisfies Record<PluginPermissionKind, PermissionEnforcement>` and the key type is `(typeof PLUGIN_PERMISSION_KINDS)[number]`, which is discipline rule 12's habit of keying a total map on the closed `as const` array. Note that the array is not where the union lives, so this plant also fails the `satisfies` above it, which is the subset direction working",
  },
  {
    n: 22,
    mustKill: 'tsc',
    what: 'a fifth permission kind on the UNION with the array left at four',
    file: F.permissions,
    from: UNION_LAST,
    to: "  | { readonly kind: 'db_write' }\n  | { readonly kind: 'planted_kind' }\n",
    extra: [
      {
        file: F.permissions,
        from: "    case 'db_write':\n      return 'db:write'",
        to: "    case 'db_write':\n      return 'db:write'\n    case 'planted_kind':\n      return 'planted:kind'",
      },
      { file: F.enforcement, from: SCOPE_ARM, to: SCOPE_ARM.replace("    case 'db_write':\n", "    case 'db_write':\n    case 'planted_kind':\n") },
    ],
    why: "THE DIRECTION PLT-02's COMPILE CLAIM DID NOT HAVE, and the measurement is why the assertion exists. `satisfies ReadonlyArray<PluginPermission['kind']>` is a SUBSET check and proves nothing about this direction, and the enforcement table is keyed on the ARRAY, so a fifth union member with four in the array leaves the table total and the new permission granting nothing. Both `assertNever` arms are handled here on purpose, because that is what a developer fixing the first two errors would do. Measured BEFORE the assertion landed: `tsc` DID refuse it, at `assertSeamPermitted`'s `gating.includes(permission.kind)`, where the argument type of `Array.prototype.includes` caught what no line of the invariant was watching. That is the right refusal from the wrong place: the message names neither the array nor the table, and spelling the same predicate `new Set(gating).has(...)` takes it away. A compile claim resting on an `includes` arity is not a mechanism, so `_everyPermissionKindIsListed` names the missing kind in its own diagnostic now",
  },
  {
    n: 23,
    mustKill: 'perm',
    what: 'the mint granting the tenant plane from a literal instead of the derivation',
    file: F.mint,
    from: "    tenantPlane: grantOf('tenantPlane', trusted, declared),",
    to: "    tenantPlane: trusted ? 'read-write' : 'read-only',",
    why: "THE MUTANT PLT-02 IS FOR, and the one the compiler cannot see. The mint's literal is ANNOTATED, so a grant that is MISSING is a compile error; a grant written as a literal has the same property count and the same compile result as a derived one, and it is precisely the posture `plugin_permissions.ts`'s deleted docblock described, 'routed to a read-only DB connection whether or not it declared `db:write`', with the sign flipped. Rule 4 of the permission scan reads the mint's object literal off the parse tree and asks whether each grant's initializer is a `grantOf(` CALL, which is why a text matcher would not do: this plant leaves every word of the docblock above it true",
  },
  {
    n: 24,
    expect: 'alive',
    what: 'NULL ARM: a fifth permission added with its row, its arms and its builder',
    file: F.permissions,
    from: UNION_LAST,
    to: "  | { readonly kind: 'db_write' }\n  | { readonly kind: 'planted_kind' }\n",
    extra: [
      {
        file: F.permissions,
        from: "    case 'db_write':\n      return 'db:write'",
        to: "    case 'db_write':\n      return 'db:write'\n    case 'planted_kind':\n      return 'planted:kind'",
      },
      { file: F.permissions, from: KINDS_ARRAY, to: "  'db_write',\n  'planted_kind',\n] as const satisfies ReadonlyArray<PluginPermission['kind']>" },
      { file: F.enforcement, from: SCOPE_ARM, to: SCOPE_ARM.replace("    case 'db_write':\n", "    case 'db_write':\n    case 'planted_kind':\n") },
      {
        file: F.enforcement,
        from: "  db_write: { at: 'invocation', grant: 'tenantPlane' },",
        to: "  db_write: { at: 'invocation', grant: 'tenantPlane' },\n  planted_kind: { at: 'invocation', grant: 'tenantPlane' },",
      },
      {
        file: F.guardPerm ?? 'scripts/check-plugin-permissions.mjs',
        from: "  dbWrite: { kind: 'db_write', wire: () => 'db:write' },",
        to: "  dbWrite: { kind: 'db_write', wire: () => 'db:write' },\n  planted: { kind: 'planted_kind', wire: () => 'planted:kind' },",
      },
    ],
    why: "M21's and M22's null arm, and it has to carry the GUARD's builder map as well as the code, because the permission scan's self-test holds `BUILDER_WIRE` total over the enforcement table: a vocabulary this repository cannot extend without a guard edit would make the ratchets unlowerable and both compile mutants would be measuring a vocabulary that is red at everything. If this arm died, PLT-02 would be a wall rather than a construct",
    nullArmOracle: 'perm',
  },
  {
    n: 25,
    mustKill: 'spec',
    what: 'the declaration ignored, so trust alone opens the plane again',
    file: F.enforcement,
    from: '  const declaring = permissionsDeclaringGrant(member)\n  if (declaring.length === 0) return posture.open\n',
    to: '  const declaring = permissionsDeclaringGrant(member)\n  return posture.open\n',
    why: "PLT-02's behaviour in one line: trust opens the gate and the DECLARATION decides what comes through. This plant restores exactly the posture the deleted docblock described, where the allowlist alone decided and the permission list was disclosure, and what notices is the witness that a trusted plugin declaring NOTHING keeps the read-only plane. Note the `declaring` binding is left in place, so lint's unused-variable rule is not the oracle",
  },
  {
    n: 26,
    mustKill: 'spec',
    what: 'a declaration treated as an escalation for an untrusted plugin',
    file: F.enforcement,
    from: '  const posture = PLUGIN_GRANT_POSTURE[member]\n  if (!trusted) return posture.contained\n',
    to: '  const posture = PLUGIN_GRANT_POSTURE[member]\n',
    why: 'The direction that would matter most if the two gates were interchangeable, and they are not: a declaration is a REQUEST and never an escalation, so a plugin off the allowlist that declares every permission in the vocabulary is still contained. Without this line a third-party plugin writes its own `permissions` section and grants itself the writable tenant plane, which is the whole third-party containment story inverted by one deleted guard clause',
  },
  {
    n: 27,
    mustKill: 'perm',
    what: 'the registration choke deleted from the schedule arm',
    file: F.dispatcher,
    from: "          this.#assertSeamPermitted('schedule')\n",
    to: '',
    why: "Rule 3 of the permission scan, and the reason it exists: deleting this call COMPILES, the suite's other plants stay red, and `scheduler` goes back to being disclosure. The gated set is read out of the enforcement table rather than listed in the guard, so a seam that gains a row and no call is red and a call naming a seam no row gates is red too. The behavioural witnesses in `plugin_permission_registration.spec.ts` are the other half, and they exist because of the F26 lesson one file over: a witness that drives the installer and never the facade stays green while the dispatcher loses the thing every registration passes through",
  },
  {
    n: 28,
    mustKill: 'spec',
    what: 'the `data_change` payload check skipped, so an unscoped subscription is admitted',
    file: F.enforcement,
    from: '    const allowed = declaredScope(permission)\n    if (allowed === null) continue\n',
    // THE FIRST VERSION OF THIS PLANT WAS KILLED BY `tsc` AND NOT BY ITS SUBJECT, which the campaign
    // reported as "KILLED WITHOUT ITS OWN ORACLE" rather than as a pass, and that distinction is the
    // whole reason the verdict has that arm. It read `allowed === null || true`, which makes the rest
    // of the loop body unreachable, and this package compiles with `allowUnreachableCode` off, so
    // `tsc` refused it and the suite never ran. Believing that red would have committed a mutant that
    // tests nothing, which is finding 2 of the D4 rail in this repository's own corpus. The plant now
    // admits exactly the defect it names, an UNSCOPED registration under a scoped declaration, and
    // leaves the subset check in place for a registration that does carry one.
    to: '    const allowed = declaredScope(permission)\n    if (allowed === null || scope === undefined) continue\n',
    why: "`TenantDataChangeSubscription.models` is documented 'Omit for all', and `permission.dataChange` cannot disclose 'all': `parsePluginPermission` rejects `data_change` with no models as meaningless in those words. So without the payload check a plugin declaring `data_change:users` subscribes with no filter and observes every write to every tenant model, which is the disclosure gap PLT-02 closes reappearing INSIDE the declaration. This is the half of PLT-02 that is breaking for a plugin that subscribed to everything, and that is the right direction to break in",
  },
  {
    n: 29,
    mustKill: 'perm',
    what: 'the AI satellite manifest permission removed while its spec keeps it',
    file: F.aiManifest,
    from: '    "permissions": [\n      "scheduler"\n    ],\n',
    to: '',
    why: "Rule 1, which is the AWAITED row's own stated subject: the two places a declaration lives have to agree. `configure` gates the INSTALL from the manifest while the mint derives the POSTURE from the spec, so a satellite declaring `scheduler` in code and nothing in its manifest installs with no consent prompt and still registers its tick. Nothing compared them before this guard: the doctor's docblock deferred the check to a CI guard by name, and the guard had never been carried",
  },
  {
    n: 30,
    mustKill: 'perm',
    what: 'the AI satellite declaring a schedules section with no permission in either place',
    file: F.aiProvider,
    from: '  permissions: [permission.scheduler()],\n',
    to: '',
    extra: [{ file: F.aiManifest, from: '    "permissions": [\n      "scheduler"\n    ],\n', to: '' }],
    why: "THE REAL VIOLATION THIS WAVE FOUND, restored as a mutant. The AI satellite declares a `schedules` section and declared NO permissions at all, in neither the spec nor the manifest, and its section returns an empty array unless `ai.audit.verify.schedule` is set: so the runtime choke was armed for the first host to set a cron, and nothing in this repository could have noticed. Rule 2 is the static half that fails before a deploy rather than at one, and this is the state of the tree at `08bc66d`",
  },
  {
    n: 31,
    expect: 'alive',
    what: 'NULL ARM: a satellite with no gated section and no permissions at all',
    file: F.enforcement,
    from: "  scheduler: { at: 'registration', seam: 'schedule' },",
    to: "  scheduler: { at: 'registration', seam: 'schedule' }, // PLANTED COMMENT, no rule may read this",
    why: "The arm that says the two scans read CODE and not prose, which is the mistake this wave made four times: a member reader that stopped at one interface, an arm reader that found `default` in `const { default: Registry }`, a case-body reader that found the word `name` in a comment saying the name is threaded, and a plant's inverse anchor that matched a docblock naming the old spelling. Both scans parse the TypeScript tree, so a comment appended to a row changes nothing, and three of the four satellites in this workspace declare no permissions and no gated section, which is the other half: PLT-02 is additive for them",
    nullArmOracle: 'perm',
  },

  // ============================================================ PLT-03, reachability
  {
    n: 32,
    mustKill: 'spec',
    what: 'the refuse arm falling through to the writable connection',
    file: F.routing,
    from: "      return input.driverOffersReadOnly ? 'read-only' : 'refuse'",
    to: "      return input.driverOffersReadOnly ? 'read-only' : 'writable'",
    why: "The posture of this seam is that contained code routes to the SELECT-only clone or is DENIED, never to the writable primary, and `no_silent_guard_allowlist.ts` carries a row explaining why that denial emits no audit event. This plant is the fail-open version: a driver with no per-tenant pool, which is `rowscope-pg` and `sqlite-memory`, would silently hand contained plugin code a writable connection. The doctor's own line moves with it, from an error to a green reachability claim, which is the second oracle on the same plant",
  },
  {
    n: 33,
    mustKill: 'spec',
    what: 'the unconfigured outcome folded into writable, which is the R6 shape',
    file: F.routing,
    from: "      if (!input.readOnlyConfigured) return 'unconfigured'",
    to: "      if (!input.readOnlyConfigured) return 'writable'",
    why: "The outcome the frozen `if` never named. With no role configured the whole branch was skipped, so a CONTAINED invocation reached the writable connection, and the only thing that said so was a doctor warning produced by reading the same config key the branch read. Folding it into `writable` is an absence sharing a representation with an answer, in the function written to remove one: the doctor would then report the mint BROKEN on every host that has not configured a role, which is the opposite of the truth and is how a real diagnosis gets switched off",
  },
  {
    n: 34,
    expect: 'alive',
    nullArmOracle: 'spec',
    what: 'DOCUMENTED SURVIVOR: the probe hard-coding the plane instead of reading the store',
    file: F.probe,
    from: '      activePlane: activePluginCapabilities()?.tenantPlane,',
    to: "      activePlane: 'read-only',",
    why: "IT WENT IN AS A `mustKill` AND IT SURVIVED, AND MEASURING WHY IS WORTH MORE THAN THE KILL. The claim was that hard-coding the plane would report a reachable firewall on a tree whose mint had stopped containing anything, which is `10-platform.md` section 2's link four rebuilt one layer in. In THIS package the two forms are observationally identical, and the probe's own fail-closed guard is what makes them so: the probe refuses outright when its name is on the allowlist, so `trusted` is false at its mint without exception, so `grantOf('tenantPlane', false, ...)` returns the contained value without exception, so the store it reads can only ever say `read-only`. A constant read and the constant are the same program, which is wave 0 of the AI bundle's own finding about a mutant at a site that still holds its defect: an edit is either the same code spelled differently, which is a null mutant wearing a mutant's name, or a guess at a repair. This is the first. It is KEPT in the real form rather than simplified to the literal, because the two stop being identical the moment PLT-02's derivation changes: a mint that granted an untrusted plugin the writable plane makes the real probe report `writable` and the doctor report `plugin_firewall_mint_broken`, and the literal reports a reachable firewall. So the read is the composition that catches a FUTURE break, and `10-platform.md`'s PLT-01 keeps a mutant on exactly this footing, the one that documents a green compile rather than a red one",
  },
  {
    n: 35,
    mustKill: 'spec',
    what: 'the trusted-probe-name refusal removed, so the probe answers on a failed premise',
    file: F.probe,
    from: "  if (isTrustedSatellite(FIREWALL_PROBE_PLUGIN)) {\n    return { kind: 'trustedProbeName', name: FIREWALL_PROBE_PLUGIN }\n  }\n",
    to: '',
    why: "The one hole in minting for a real plugin name, with a refusal in front of it. The mint derives trust from `TRUSTED_SATELLITES`, so an operator who put this name on the allowlist gets a GRANTING capability and a `writable` routing, which the doctor would then report as `plugin_firewall_mint_broken`: a false alarm on sol's own mint caused by an allowlist entry. There is no reserved-name notion on this surface to make that impossible, so it is asked rather than assumed, and a probe whose premise failed must not answer the question",
  },
  {
    n: 36,
    mustKill: 'spec',
    what: 'the broken-mint diagnosis downgraded to no issue at all',
    file: F.doctor,
    from: "    if (routing === 'writable') {\n      return [\n        {\n          code: 'plugin_firewall_mint_broken',",
    to: "    if (routing === 'writable') {\n      return []\n    }\n    if (false) {\n      return [\n        {\n          code: 'plugin_firewall_mint_broken',",
    why: "PLT-03's `Mutant` field verbatim: 'set `plugins.readOnly` and break the minting so the connection is writable: the check goes red where today it goes green'. This is the reporting half of it, and the reason it is a separate mutant from M34 is that the probe and the report are two things that can each stop being honest on their own. No configuration can produce that line, which is the property the whole invariant is for, and the issue carries `severity: 'error'` so it sets the command's exit code",
  },
  {
    n: 37,
    mustKill: 'spec',
    what: 'the unnamed-invocation record never written, so the doctor reports nothing',
    file: F.mint,
    from: '    recordUnnamed(label)\n',
    to: '',
    why: "`12-contracts.md` section 8's fourth decision recorded, as the cost of making the plugin identity optional, that 'a host seam such as the audit fan-out then runs under the untrusted object and is indistinguishable from an anonymous plugin, and the doctor line PLT-03 owns should report every invocation that ran unnamed'. Nothing had implemented it until this wave. It reports LABELS and not a count, because sol's own seams are unnamed by design and a count is never zero: a label is what tells an operator whether what ran unattributed was the audit fan-out or a plugin seam sol forgot to name",
  },
  {
    n: 38,
    mustKill: 'spec',
    what: 'the unnamed label set unbounded, so a caller-supplied string grows it forever',
    file: F.mint,
    from: '  if (unnamedLabels.size >= MAX_UNNAMED_LABELS) {\n    unnamedOverflow += 1\n    return\n  }\n',
    to: '',
    why: "A label is a caller-supplied string and `executeExtension`'s own `rateLimitKey` documentation shows how readily a tenant id ends up inside one, so an unbounded set keyed on a label is a leak with a long fuse. The overflow is COUNTED rather than dropped silently, which is the half that matters for the report: the doctor says the list is partial instead of reading as complete, and a bound whose cost nobody can see is the same absence-as-answer shape one layer down",
  },
]

const read = (rel) => readFileSync(join(ROOT, rel), 'utf8')
const write = (rel, text) => writeFileSync(join(ROOT, rel), text, 'utf8')

/** The compile oracle. */
function runTsc() {
  const out = spawnSync('npm', ['run', 'typecheck', '--silent'], {
    cwd: PKG,
    encoding: 'utf8',
    shell: true,
  })
  return out.status !== 0
}

/**
 * The known flake's title, which is the one name that may appear as a sixth failure on a clean tree.
 *
 * `project_sol_floor_flake_identified` measured it at about one run in twelve and measured that the
 * sixth name is ALWAYS this test. That is what makes reading names worth more than reading a tally:
 * a tally of six is either a kill or the flake, and the name settles it in one run instead of two.
 */
const KNOWN_FLAKE = "the entered scope's horizon is no later than the session's expiry"

/**
 * The five titles the declared floor is made of, so a detail line can name what the MUTANT added.
 *
 * They are the single-kernel refusal specs that wave 1 landed and that the hoisted-layout cases
 * cannot satisfy in this tree, which is why the floor is five and not zero. Listing them is what
 * turns "7 failed" into "7 failed, and here are the two that are yours".
 */
const FLOOR_NAMES = [
  'it registers when the application cannot',
  'the two answers come from the application root and from nothing else',
  'a hoisted application that can resolve the legacy kernel is refused at register()',
  'an ISOLATED application that can resolve it is refused too',
  'an application without it registers cleanly, under either layout',
]

/** One suite run, reduced to its tally and the titles the harness printed. */
function specTally() {
  const out = spawnSync('npm', ['test', '--silent'], { cwd: PKG, encoding: 'utf8', shell: true })
  const text = `${out.stdout ?? ''}${out.stderr ?? ''}`
  const tally = /sol test harness: (\d+) tests, (\d+) passed, (\d+) failed/.exec(text)
  if (tally === null) return undefined
  const names = [...text.matchAll(/sol failing test: (.+)/g)].map((m) => m[1].trim())
  return { failed: Number(tally[3]), names }
}

/**
 * The spec oracle. The suite EXITS 1 on every run, because its floor is five deliberate failures, so
 * the exit code is not the signal and the tally is. A probe written in the pass of 2026-11-05 read
 * that exit code as a kill and reported green over three real holes. A tally of floor+1 is re-run,
 * because one known flake fires about one run in twelve and its sixth name is always the same test.
 */
function runSpecs() {
  const first = specTally()
  if (first === undefined) {
    return { killed: true, detail: 'the runner printed no tally, so the suite did not run' }
  }
  if (first.failed <= SPEC_FAILURE_FLOOR) {
    return { killed: false, detail: `${first.failed} failed against a floor of ${SPEC_FAILURE_FLOOR}` }
  }
  // THE NAMES SETTLE A SIX, which the first version of this oracle could not do and which cost it a
  // second whole suite run on every near-miss. `summariseUnitRun` prints every failing title past the
  // reporter that crashes, so a sixth failure that IS the known flake is distinguishable from a
  // sixth that is the plant, in one run and by name rather than by a repeated coin flip.
  const extra = first.names.filter(
    (name) => name !== KNOWN_FLAKE && !FLOOR_NAMES.includes(name)
  )
  if (first.failed === SPEC_FAILURE_FLOOR + 1 && first.names.includes(KNOWN_FLAKE)) {
    return {
      killed: false,
      detail: `${first.failed} failed and the sixth name is the known flake, so the floor holds`,
    }
  }
  if (first.names.length === 0) {
    // No names at all with a tally above the floor means the harness printed a count it could not
    // attribute, which is a finding about the harness rather than about the mutant, so it reads as a
    // kill: a campaign must not score a mutant on a run it cannot explain.
    const second = specTally()
    return {
      killed: true,
      detail:
        `${first.failed} failed with no titles printed, re-run gave ${second?.failed ?? 'nothing'}; ` +
        'scored as a kill because a run this campaign cannot explain is not evidence of survival',
    }
  }
  return {
    killed: true,
    detail:
      `${first.failed} failed against a floor of ${SPEC_FAILURE_FLOOR}; the mutant's own: ` +
      `${extra.slice(0, 3).join(' | ') || '(none beyond the floor and the known flake)'}`,
  }
}

/** A scan oracle, spawned directly with no shell between: a pipe hands back the pipe's own code. */
function runScan(script, label) {
  const scan = spawnSync(process.execPath, [join('scripts', script)], {
    cwd: ROOT,
    encoding: 'utf8',
  })
  return {
    killed: scan.status !== 0,
    detail: scan.status === 0 ? `${label} is unchanged` : `${label} went red`,
  }
}

const only = process.argv.includes('--only')
  ? Number(process.argv[process.argv.indexOf('--only') + 1])
  : undefined
const selected = only === undefined ? MUTANTS : MUTANTS.filter((m) => m.n === only)

const TOUCHED = [
  ...new Set([
    ...Object.values(F),
    'packages/sol/plugin-capability-mint.debt.json',
    'scripts/check-plugin-permissions.mjs',
    'packages/sol/tests/@guarantees/behavior/unit/lifecycle_hook_bound.spec.ts',
  ]),
]

const originals = new Map()
for (const rel of TOUCHED) originals.set(rel, read(rel))
const restore = () => {
  for (const [rel, text] of originals) write(rel, text)
}

/**
 * Restore on every signal a run of this file actually receives, and not on `SIGINT` alone.
 *
 * What killed the run of 2026-11-03 was a `timeout`, which sends `SIGTERM`, and nothing was
 * listening: five live mutations in four files sat behind a green cadence. `SIGHUP` joins them
 * because a run started from a shell that goes away gets that one, and `uncaughtException` because an
 * oracle that throws mid-campaign leaves the same mess as a kill. It cannot cover `SIGKILL`, which no
 * process can, so the rule a reader should take is the one the tree cannot enforce: never put a
 * campaign behind a timeout, and if one is interrupted, read the diff before trusting a gate.
 */
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    restore()
    process.exit(130)
  })
}
process.on('uncaughtException', (error) => {
  restore()
  console.error(`restored the tree after an uncaught error: ${error?.message ?? error}`)
  process.exit(1)
})

/**
 * `--dry-run` checks only that every mutation target is still present, and runs no oracle.
 *
 * It exists because this module's runner is TOP LEVEL, so anything that imports it runs the whole
 * campaign, and because it is the cheap answer to "does this campaign still measure the code it
 * names", which is the question nothing in `npm run check` asks of a campaign's targets.
 */
if (process.argv.includes('--dry-run')) {
  let missing = 0
  for (const mutant of selected) {
    for (const edit of [{ file: mutant.file, from: mutant.from }, ...(mutant.extra ?? [])]) {
      const source = read(edit.file)
      const hits = source.split(edit.from).length - 1
      if (hits !== 1) {
        console.log(
          `${hits === 0 ? 'MISSING' : `AMBIGUOUS(${hits})`}  M${mutant.n}  ${edit.file}  ` +
            `${JSON.stringify(edit.from.slice(0, 70))}`
        )
        missing += 1
      }
    }
  }
  console.log(
    missing === 0
      ? `dry run: all ${selected.length} mutant(s) name code that is there exactly once`
      : `dry run: ${missing} target(s) absent or ambiguous, so the campaign has stopped measuring what it names`
  )
  process.exit(missing === 0 ? 0 : 1)
}

const results = []
console.log(`PLT campaign: ${selected.length} mutant(s), four oracles, four null arms\n`)

for (const mutant of selected) {
  const edits = [{ file: mutant.file, from: mutant.from, to: mutant.to }, ...(mutant.extra ?? [])]
  let applicable = true
  for (const edit of edits) {
    const source = read(edit.file)
    // Exactly once, which is the rule the deletion incident of this wave produced: a plant anchored
    // on an empty string inserts at position 0 and cannot be inverted, and a plant anchored on a
    // string that appears twice changes the wrong one, which is finding 7 of the wave 4 record.
    if (source.split(edit.from).length - 1 !== 1) {
      applicable = false
      break
    }
    write(edit.file, source.replace(edit.from, edit.to))
  }

  if (!applicable) {
    restore()
    results.push({ ...mutant, verdict: 'NO LONGER APPLICABLE' })
    console.log(`  M${mutant.n}  NO LONGER APPLICABLE  ${mutant.what}`)
    continue
  }

  const killers = []
  const details = []
  if (runTsc()) {
    killers.push('tsc')
    details.push('typecheck failed')
  }
  // The suite cannot run against a tree that does not compile, so a tsc kill stands in for it rather
  // than being reported beside a tally the runner never printed. That distinction is D4's finding 2
  // in this corpus: a mutant that goes red by CRASHING rather than by assertion is a mutant that
  // tests nothing, and believing its red would commit it.
  if (killers.length === 0) {
    const spec = runSpecs()
    if (spec.killed) {
      killers.push('spec')
      details.push(spec.detail)
    }
  } else {
    details.push('the suite was not run, because the tree does not compile')
  }
  const mintScan = runScan('check-plugin-capability-mint.mjs', 'check-plugin-capability-mint')
  if (mintScan.killed) {
    killers.push('mint')
    details.push(mintScan.detail)
  }
  const permScan = runScan('check-plugin-permissions.mjs', 'check-plugin-permissions')
  if (permScan.killed) {
    killers.push('perm')
    details.push(permScan.detail)
  }

  restore()

  const detail = `${killers.length === 0 ? 'nothing fired' : killers.join(' + ')}: ${details.join('; ')}`
  // A null arm asserts the opposite of a mutant: it is a claim about what must STAY GREEN. Three of
  // the four are judged on ONE oracle, because the plant deliberately breaks something else: M11
  // adds a dispatcher case with no entry type, so `assertNever` refuses it and tsc is red by design,
  // and what the arm is about is the SCAN staying green. Reporting that as a dead null arm would be
  // the campaign measuring the wrong thing, which is the mistake it exists to catch elsewhere.
  const verdict =
    mutant.expect === 'alive'
      ? mutant.nullArmOracle === undefined
        ? killers.length === 0
          ? 'survived (null arm)'
          : `NULL ARM DIED (${killers.join(' + ')})`
        : killers.includes(mutant.nullArmOracle)
          ? `NULL ARM DIED (${mutant.nullArmOracle} fired)`
          : `survived (null arm, judged on ${mutant.nullArmOracle})`
      : killers.length === 0
        ? 'ALIVE'
        : killers.includes(mutant.mustKill)
          ? 'killed'
          : `KILLED WITHOUT ITS OWN ORACLE (${killers.join(' + ')}, needs ${mutant.mustKill})`
  results.push({ ...mutant, verdict, killers, detail })
  console.log(`  M${mutant.n}  ${verdict.padEnd(46)} ${mutant.what}${detail ? `  [${detail}]` : ''}`)
}

const alive = results.filter((r) => r.verdict === 'ALIVE')
const wrong = results.filter((r) => r.verdict.startsWith('KILLED WITHOUT'))
const nullDied = results.filter((r) => r.verdict.startsWith('NULL ARM DIED'))
const stale = results.filter((r) => r.verdict === 'NO LONGER APPLICABLE')

console.log(
  `\nPLT campaign: ${results.length} judged, ${alive.length} alive, ${wrong.length} killed by the wrong oracle, ` +
    `${nullDied.length} null arm(s) died, ${stale.length} no longer applicable`
)
for (const r of [...alive, ...wrong, ...nullDied, ...stale]) {
  console.log(`\nM${r.n}  ${r.verdict}\n  ${r.what}\n  ${r.why ?? ''}`)
}
process.exit(alive.length + wrong.length + nullDied.length + stale.length === 0 ? 0 : 1)
