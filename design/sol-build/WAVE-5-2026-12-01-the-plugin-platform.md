# Wave 5: the plugin platform, and the permission that finally grants something

**State: wave 5 is closed.** `eff71b8` landed PLT-01 and `08bc66d` landed F26 with F81, both on
2026-11-26; PLT-02, PLT-03, the campaign, the anchors, the three awaited guards and this record close
it on 2026-12-01. Nothing is pushed and this repository has no remote. PLT-04 is not in this wave and
is not deferred by this wave: `14-metering.md` owns it and `20-execution.md` places it after two
satellite extractions have validated the recipe.

**Cadence at the close.** `build:all` and `typecheck` clean over five packages, `lint`, `knip:deps`,
32 goldens, `gate -- sol` and `gate -- ai`, both carry gates against the frozen monorepo at
`e861abd`, the AI anchor generator against the same tree, all 19 design gates, `npm run check` at
**124 guards** with the one red by declared debt, sol at **896 tests on its declared floor of five**
with the same five names, and the satellites at **11 + 14 + 37 + 3201**. `wave-edits.json` carries
109 rows and `ai-wave-edits.json` 322. The anchor floor is 34 and `CAMPAIGN_FLOOR` is 22.

**THE CLOSING CADENCE FOUND THREE THINGS AND ALL THREE WERE THIS PASS'S OWN**, which is the argument
for running it as one script rather than a command at a time. `lint` caught the two `@sol-invariant`
markers inserted into `define_plugin.ts` at column 0, where that pair sits inside the class body:
every existing marker in this package happens to be at module level, so the insertion script had no
reason to know, and `check-anchors.mjs`'s own reader is unanchored and could not have said so.
`check-ai-carried-diff.mjs` caught PLT-02's edit to the AI manifest: that file's eight carry rewrites
no longer reverse to its frozen blob, so the edit is declared in `ai-wave-edits.json` and the body is
read from `git show <landedCommit>:package.json`, which keeps the carry's anchor and makes the later
edit visible rather than folded into it. The third is in section D item 4.

**AND A FOURTH THING WAS NOT A FINDING AT ALL, WHICH IS WORTH MORE THAN IF IT HAD BEEN.** The first
register run came back with two red guards, and the second, `check-ai-mutants.mjs`, is green when run
on its own: 173 mutants over 95 patterns, 72 caught by a named guard, three still owing one. It went
red because **that guard PLANTS AND REVERTS mutants in `packages/ai` while it runs, and this pass was
editing files at the same time.** The tree was checked afterwards and held exactly the two intended
edits with nothing left planted, which is luck rather than a property: a plant and a concurrent edit
to the same file leave a tree that is neither state, and the gate that reports it is the one holding
the plant. This repository already carries the rule that a mutant campaign must never sit behind a
`timeout`, because `SIGTERM` leaves live mutations behind a green cadence. **This is its sibling: a
planting gate and a tree edit must not overlap, and a red from one that was running during an edit is
re-run before it is believed.** Nothing enforces it and nothing can, because the overlap is between a
process and a person.

## A. What the wave was for, in one paragraph

`10-platform.md` section 2 measures a chain of four links whose first was never connected.
`pluginScope.run` was the only way into the plugin execution scope and it had ZERO call sites in any
`src/`, so the three production controls that read that scope were live, correct code evaluating a
predicate false at every call; `plugin_permissions.ts` offered the inertest of them as its reason for
not enforcing a declared permission; and `plugin_doctor.ts` answered the operator's question "is
untrusted plugin code contained" by reading a config key. Every plugin loaded in this workspace is
first-party, so none of this was a live exploit. It was a trap armed for the first third-party plugin,
and the day somebody loaded one, four documents would have told them they were protected.

PLT-01 replaced links one and two with a capability the invocation carries. PLT-02 replaces link
three: declaring a permission is what grants it. PLT-03 replaces link four: the doctor exercises the
firewall instead of inferring it. F26 and F81 are the two callback families that had to start passing
through sol's invoker before any of that could reach them.

## B. PLT-02, and the measurement that gave it its shape

**The invariant reads as though a permission were one kind of thing, a grant the mint folds in, and
three of the four are not.** That is the whole reason `plugin_permission_enforcement.ts` is a table
rather than the `Record<kind, (caps) => void>` the block names:

- **`db_write` is the only INVOCATION permission.** It is the `tenantPlane` of the capability PLT-01
  mints, so declaring it is what lets a trusted plugin's queries reach the writable connection, and
  withholding it routes them to the SELECT-only clone whatever the allowlist says.
- **`scheduler` and `data_change` are REGISTRATION permissions.** Their seams are not invoked inside a
  capability at all: a tick runs with no request and a subscriber runs after a commit, so there is no
  invocation whose posture could carry them. What a declaration buys is the right to register the
  seam, and `assertSeamPermitted` is the choke, so an undeclared seam fails the deploy.
- **`network_external` is UNMEDIATED, and that arm is what decides whether the construct is honest.**
  Sol mediates a plugin's egress by no mechanism in this package: a plugin runs in this process and
  holds its sockets, and what contains it is the worker's network policy, a deployment artefact
  nothing here reads. An arm that silently granted nothing would be the R4 shape this bundle is named
  after arriving inside the invariant written to remove one, so the row carries `at: 'unmediated'`
  with its reason and the count is a ratchet.

**AND THE RESIDUE RUNS THE OTHER WAY TOO, WHICH PLT-02'S OWN STATEMENT DOES NOT ADMIT.** The block
says "nothing can be granted that was not declared", and that is false of two of the three grants the
capability carries: no permission names `hostSingletons` or `sensitiveCapabilities`, so for those two
the allowlist alone opens the gate exactly as it did before. The capability has three grants, the
vocabulary has four permissions, and they meet in exactly one place. Requiring a declaration for the
other two would deny host singletons to every trusted satellite, so the fix is not a repair but a
wider vocabulary, which breaks every satellite manifest and is a decision this wave does not own.
`undeclaredGrants()` derives the set from the table and `UNDECLARED_GRANT_CEILING` is the second
ratchet, held in both directions, so the number is written where a reader meets it.

**The derivation in one sentence, which neither invariant states: trust opens the gate and the
declaration decides what comes through.** An untrusted plugin is contained whatever it declared, which
is PLT-01 and is why a declaration can never be an escalation. A trusted plugin gets a grant only if a
permission that opens it is in its declared set, which is PLT-02.

### The one real violation, and it was latent

**The AI satellite declares a `schedules` section and declared NO permissions at all, in neither the
spec nor `package.json#lasagnaSatellite.permissions`.** Its section returns an empty array unless
`ai.audit.verify.schedule` is set, so nothing had ever registered a schedule and the runtime choke
would have been armed for the first host to set a cron. That is the first thing PLT-02 found and it is
the measurement that the invariant is not inert. It is fixed in both places, which has a price worth
stating: `configure` gates the install from the manifest, so installing the AI satellite now asks for
consent and a non-interactive install without `--accept-permissions` is a refusal. That is the consent
gate working on a satellite that registers a scheduled tick, and it is a real change for every host
that installs it.

**The runtime choke and the CI guard are two layers with different reach and both are needed.** The
choke refuses the registration when it happens, which for a section that reads config is the first
host to set a key. `check-plugin-permissions.mjs` rule 2 is the static half and fails before a deploy
rather than at one.

### The `data_change` payload, which is the disclosure gap one layer in

`TenantDataChangeSubscription.models` is documented "Omit for all", and `permission.dataChange` cannot
disclose "all": `parsePluginPermission` rejects `data_change` with no models as meaningless, in those
words. So a plugin declaring `data_change:users` could subscribe with no filter and observe every
write to every tenant model under a declaration naming one. The payload is enforced as well as the
kind: a registration whose permission carries a scope must carry one too and it must be a subset, and
an absent scope is refused rather than widened. This is the half of PLT-02 that is breaking for a
plugin that subscribed to everything, and that is the right direction to break in.

## C. PLT-03, and why the decision had to leave the adapter

The line PLT-03 is named after is `readOnlyConfigured: config.plugins?.readOnly !== undefined` in
`commands/plugin_doctor.ts`, with one reader in `PluginDoctorService#readOnlyPosture`. Its whole
failure mode is that a host produces a green line by setting a key.

**Exercising it means asking the thing that decides, and the thing that decides was four conditions
inside one `if` in the middle of `tenant_adapter.ts`'s `modelConstructorClient`, reachable only by
resolving a model against a live tenant connection.** A doctor that reimplemented those conditions
would have been a second copy of the decision, and the day the two disagreed the doctor would be
reporting on itself. So `routeTenantPlane` is now the only place the decision is made, the adapter
calls it on the query path and `probeTenantPlaneFirewall` calls it at doctor time, and what the doctor
reports is what the adapter will do.

**THE FOURTH OUTCOME WAS INVISIBLE AND IT IS THE REASON THE VOCABULARY IS FOUR MEMBERS.** `writable`,
`read-only` and `refuse` are the three arms the frozen `if` had. `unconfigured` is the fall-through it
never named: with no read-only role configured the whole branch is skipped, so a CONTAINED invocation
reaches the writable connection, and the only thing that said so was a doctor warning produced by
reading the same config key the branch read. Folding it into `writable` would have been an absence
sharing a representation with an answer, in the function written to remove one.

**The report gained three lines the frozen check could not produce.**
`plugin_read_only_unconfigured` survives with its code and its wording, because that diagnosis was
right and only its evidence was wrong, and its metadata now carries the routing it rests on.
`plugin_firewall_unreachable` is an error on a host that configured a role on a driver offering no
clone, where contained code is DENIED every query rather than contained. `plugin_firewall_mint_broken`
is the line PLT-03's own mutant asks for, and no configuration can produce it.

**The probe mints for a real plugin name, which is a hole with a refusal in front of it.** The mint
derives trust from `TRUSTED_SATELLITES`, so an operator who put the probe's name on the allowlist
would get a granting capability and a `writable` routing, and the doctor would then report sol's own
mint as broken. There is no reserved-name notion on this surface to make that impossible, so it is
asked rather than assumed: a probe whose premise failed reports the premise and not a firewall
verdict.

**And decision 4's own mitigation existed nowhere until this wave.** `12-contracts.md` section 8's
fourth decision made the invoker's plugin identity optional and recorded, as the cost, that an unnamed
invocation "is indistinguishable from an anonymous plugin, and the doctor line PLT-03 owns should
report every invocation that ran unnamed". It reports LABELS and not a count, because sol's own seams
are unnamed by design and the count is never zero, so a number would not be worth printing while a
label tells an operator whether what ran unattributed was the audit fan-out or a plugin seam sol
forgot to name. The label is recorded at the MINT and not at the invoker, so a second caller of the
mint cannot omit it, and the set is bounded with its overflow counted rather than dropped.

## D. What the instruments measured about themselves

This is the half of the wave worth re-reading, and three of the four items are about a control that
was weaker than its own description.

1. **PLT-02'S COMPILE CLAIM WAS TRUE BY ACCIDENT.** The block promises that "a new permission is a
   compile error until minting knows what it grants", and the table is keyed on the closed `as const`
   array because discipline rule 12 keeps a total map where the vocabulary lives. But
   `satisfies ReadonlyArray<PluginPermission['kind']>` is a SUBSET check, so a fifth member on the
   union with four in the array would have left the table total and the new permission granting
   nothing. Planted, with both `assertNever` arms handled and the array untouched, which is what a
   developer fixing the first two errors would do: `tsc` DID refuse it, at `assertSeamPermitted`'s
   `gating.includes(permission.kind)`, where the argument type of `Array.prototype.includes` caught
   what no line of the invariant was watching. **That is the right refusal from the wrong place.** Its
   message names neither the array nor the table, and spelling the same predicate
   `new Set(gating).has(...)`, which is what anybody optimising that loop would write, takes the error
   away. A compile claim resting on an `includes` arity is not a mechanism, so the completeness
   assertion is deliberate now and its diagnostic names the kind you forgot.
2. **A FUNCTION I WROTE FOR THE DOCTOR GAINED NO READER AND WAS DELETED RATHER THAN GIVEN ONE.**
   `routingLeavesPlaneWritable` answered "does this outcome leave a contained invocation able to
   write", which reads like exactly the question the doctor asks. The doctor branches per outcome
   explicitly, because each of the four needs a different code and a different severity, so the helper
   had nothing to do. A control with no reader is the R4 shape, and it does not stop being one because
   the control is four lines old.
3. **THE ANCHOR TAXONOMY CANNOT REACH A MUTANT CAMPAIGN.** PLT-03's Guard field says the check "gets a
   mutant in the corpus per discipline rule 8", and it has one. An anchor cannot name it:
   `check-anchors.mjs`'s walk skips any directory whose name begins with `_evidence`, so every path
   under one is outside the only file set that gate reads. There are two homes for a mutant in this
   repository and only one of them is anchorable, which is why CFG-05's corpus sits under
   `packages/sol/tests/@architecture/mutants/`. What holds this campaign is
   `check-mutant-campaigns.mjs` rule 1, whose floor is held in both directions; what no instrument
   holds is the link between the invariant and the mutant, and PLT-03's block now carries it in prose.
4. **AND THE ANCHOR FLOOR IS A COUNT OF INVARIANTS AND NOT OF ANCHORS.** Thirteen anchors were
   declared across three blocks and the floor was raised by thirteen, to 43, and
   `build-invariants.mjs` refused it: `anchorFloor` counts blocks that declare anchors, so 31 plus
   three is 34. The gate caught a number nobody would have recomputed, which is what a ratchet is for.
5. **A MUTANT SURVIVED THE WHOLE SUITE AND THE EXPLANATION WAS THE WITNESS AGAIN.** Dropping the
   plugin from `#logAfterFailure`'s call left all 893 tests green. F26's row says an `after` failure
   "is logged with `phase` and `event` and never the plugin that registered it", and this wave's
   first witnesses asserted the plugin reaches the hook's CAPABILITY, which is the invocation side.
   Nothing read the log line, so the exact column the row is about could go missing again with every
   gate green. This is the second time in one wave that a plant survived and the suite was right:
   `08bc66d` found the first, where the macro attribution witness called the installer directly and
   never the facade. Three cases land for it, and they read `console.error` on purpose, because
   `#logAfterFailure` resolves the logger through `await import('@adonisjs/core/services/logger')`,
   which throws in a process that has not booted an app, so in this tier the fallback is the path
   actually taken rather than one nobody reaches.
6. **AND ONE MUTANT IS A NULL MUTANT WEARING A MUTANT'S NAME, which is worth more than the kill
   would have been.** Hard-coding the plane the firewall probe reads, instead of reading the ambient
   store, was written as a `mustKill` and survived. The reason is the probe's own fail-closed guard:
   it refuses outright when its name is on the operator's allowlist, so `trusted` is false at its
   mint without exception, so `grantOf('tenantPlane', false, ...)` returns the contained value
   without exception, and the store it reads can only ever say `read-only`. A constant read and the
   constant are the same program. It is kept in the real form rather than simplified, because the two
   stop being identical the moment PLT-02's derivation changes: a mint that granted an untrusted
   plugin the writable plane makes the real probe report `writable` and the doctor report
   `plugin_firewall_mint_broken`, and the literal reports a reachable firewall. PLT-01 already keeps a
   mutant on exactly this footing, the one that documents a green compile rather than a red one.
7. **TWO OF MY OWN PLANTS TESTED SOMETHING ELSE AND THE CAMPAIGN SAID SO RATHER THAN PASSING.** The
   two that add a seam to the dispatcher pointed it at `authorizer_registry.js`, which already routes
   its seam through the invoker, so the new seam read as ROUTED and the rule being tested had nothing
   to say: one was then killed by `tsc` alone and reported as "KILLED WITHOUT ITS OWN ORACLE", and
   the other, a null arm, DIED because a routed seam with a ledger row is exactly what that rule
   refuses. Both point at an unrouted module now. A third was killed by `tsc` for unreachable code
   rather than by its subject, because `allowed === null || true` leaves the rest of the loop body
   unreachable and this package compiles with `allowUnreachableCode` off. Believing any of those
   three reds would have committed a mutant that tests nothing, which is finding 2 of the D4 rail,
   and the only reason none of them did is that the verdict has an arm for a kill by the wrong oracle.

Two more are inherited from the wave's first two commits and are recorded because they are the same
class. `check-plugin-capability-mint.mjs` rule 5 survived its first real-tree plant, because its member
reader read ONE interface body and stopped, so a `trusted` flag planted on `PluginGrants` was invisible:
the very split PLT-01 introduced to make the mint's annotation load bearing hid the flag one `extends`
away from the only place the rule looked. And **a plant survived the entire suite and the suite was
right**: dropping `name` from `registerTenantRequestMacro(entry, name)` left all 853 tests green,
because the attribution witness called the installer directly and never the facade. The explanation was
not the guard; it was the witness. That is why PLT-02's registration choke has witnesses that drive the
real `definePlugin` facade and not only `assertSeamPermitted`.

## E. The campaign, the anchors and the guards

**`design/sol-build/_evidence/round-2026-11-26/kill-plt-mutants.mjs` is one campaign for the whole
wave, 38 mutants over four oracles, of which 33 are expected to die and five to survive.** One file
rather than five, because the five subjects are one mechanism read five ways and a mutant in one is
usually visible to another's oracle; keeping them apart would have hidden exactly that. The directory
carries the wave's own date and not the campaign's, which is the layout rule
`check-mutant-campaigns.mjs` discovers campaigns by and nothing more. `CAMPAIGN_FLOOR` rises from 21
to 22 and is held in both directions.

Three things about its shape are deliberate, and each of the three earned itself during the run. A
`tsc` kill stands in for the suite rather than being reported beside a tally the runner never printed,
because the suite cannot run against a tree that does not compile and a mutant that goes red by
CRASHING rather than by assertion is a mutant that tests nothing: that arm is what caught two of the
three bad plants in item 7 of section D. Four of the five surviving arms are judged on ONE named
oracle, because each deliberately breaks something else, and the eleventh is the case in point: it
adds a dispatcher case with no entry type, so `assertNever` refuses it and `tsc` is red by design,
while what the arm is about is the scan staying green. And the spec oracle reads the failing TITLES
rather than only the tally, which `summariseUnitRun` prints past the reporter that crashes: a sixth
failure is otherwise indistinguishable from the one known flake, and five mutants in this corpus
killed with exactly six. The first version answered that with a second whole suite run and a repeated
coin flip; the names settle it in one run, and the detail line now says which failures were the
mutant's own rather than the floor's.

**Thirteen anchors were declared and twelve resolved.** The twelve are PLT-01's four, PLT-02's five and
PLT-03's three; the thirteenth is the `mutant` anchor item 3 of section D explains cannot exist. The
floor rises from 31 to 34.

**Three guards were awaited with `wave: 5` and this wave writes all three.**
`check-plugin-permissions.mjs` is PLT-02's and its awaited row understated its own subject: that row
said "a satellite's declared plugin permissions stay coherent between the two places they live", which
is rule 1 of five. The row also pointed at a file the carry manifest placed at
`src/sdk/plugin_permissions.ts`, while three committed documents and `plugin_doctor_service.ts` named
the guard in the present tense and deferred two whole rules to it by name; the guard itself had never
been carried. `check-plugin-keys.mjs` and `check-no-silent-catch.mjs` are in section G, because
neither is named in any document of this bundle and what they turned out to hold is not what their
rows said.

## F. What no round has read

**This wave has no round, by the user's standing decision of 2026-11-07 that ended the
round-and-record loop: "arreglamos todas y nos movemos, no mas rondas".** So everything in sections B
through E rests on its witnesses and on a dead mutant each, and not on a lens having read it. This
record is therefore admitted by a row in `check-record-closing-round.mjs`'s `NO_CLOSING_ROUND` list
rather than by a round it could cite, and that row is the visible diff the list's own docblock asks
for. **It is the first row that list has carried for a reason other than predating the rule, which
changes what the list means**, and that is the one decision in this wave a reader should weigh rather
than accept: the alternative was a record naming a round nobody sat, which the gate cannot detect and
which is the fabrication its docblock says it is powerless against.

**The 33 anchor markers pending review were left pending, including the twelve this wave added.**
`--accept-review` accepts every pending review and not only the caller's, so running it would have
cleared 21 signals belonging to other waves. "Has never been reviewed" is the true statement about
these twelve, and recording them as reviewed would have been the same fabrication one instrument over.

**Three things are open and are the user's, not debt to close in passing.**

1. **`network_external` grants nothing and sol cannot make it grant anything in process.** The honest
   containment is the worker's network policy, which is a deployment artefact. Whether sol should
   refuse to boot a plugin that declares it on a host that cannot prove a policy exists is a question
   about deployment that this package cannot answer by itself.
2. **Two of the capability's three grants have no permission to declare them.** Closing it means a
   wider permission vocabulary and a break in every satellite manifest, so the ratchet records the
   number and nothing in this wave proposes the vocabulary.
3. **Installing the AI satellite now requires consent.** It declares `scheduler` because it registers
   one, which is correct, and it means a CI install of that satellite needs `--accept-permissions` or
   `LASAGNA_ACCEPT_PERMISSIONS=1` where it did not before.

## G. The two guards nothing had specified

Both rows were awaited since wave 1 with a one-line reason, and neither guard is named in any document
of this bundle, so what each one holds was decided by measuring the tree rather than by reading a
block. Each one's header carries what it holds, what it cannot, and what went wrong first.

**`check-plugin-keys.mjs` was named in the present tense by the module it polices, and that is the
finding.** `jobs/unpublished/plugin_keys.ts` opens with "Both are `lasagna.`-namespaced, so the
`check-plugin-keys` guard fails the build if either literal is constructed anywhere else", and no such
guard existed: a load-bearing docblock claim naming a control by filename with nothing behind it,
which is `01-diagnosis.md` section 7's habit at its most expensive because the sentence is checkable
and nobody checked it. The awaited row read "every scheduler identifier that must stay coherent", and
the module says why coherence is the subject: "idempotent upsert and dispatch depend on the producer
(the scheduler service) and the consumer (the worker firing the tick) computing the SAME id."

Two of its five rules are worth naming here. **Rule 1 strips COMMENTS and keeps STRINGS**, which is
the opposite of every other scan in this repository and is forced by the subject: the thing being
counted is a string literal, while the home module's own docblock names both literals in prose, so a
raw read finds two of each at home and a strip that blanked strings would find none anywhere. **Rule 2
is the half rule 1 cannot see**: a tick job named `lasagna.TenantSchedulerTick2` passes rule 1 cleanly,
because the literal rule 1 polices is absent from it, and the schedule then points at a job no worker
has registered, which is the quieter failure and the worse one. Rule 5 partitions the module's exports
into policed and declared-unpoliced, with `schedulerJobId`'s exemption carrying the module's own
argument for it, so a new builder is red until somebody decides.

**`check-no-silent-catch.mjs`'s awaited row asked for a ban, and a ban would have been reverted in a
week.** The row read "bans a silently swallowed catch on the plugin-platform seam files". Measured over
the derived subject: seven catches do not answer and all seven are the correct posture, three of them
load bearing. `plugin_env.ts` drops a malformed `TRUSTED_SATELLITES` entry because an operator typo
must not brick the deploy and the fail-closed default means a dropped entry can only REMOVE reach;
`capability_requirement.ts` swallows the announcement of a missing capability because an announcement
that cannot be made must not fail the work it describes; and four more degrade a pre-boot container or
config read to the uncached path. So the rule is that a catch either ANSWERS or is a row with its
reason, which is the shape `isthmus/no_silent_guard_allowlist.ts` already has one directory over and
which makes a posture reviewable instead of forbidden.

Three things it measured are worth keeping. **The subject is derived from the dispatcher** by importing
`seamTable` and `resolveSpecifier` from `check-plugin-capability-mint.mjs` rather than parsing the same
`switch` twice, so a new seam's module joins the subject with no edit here and the two gates cannot
disagree about what the builder surface is. **An answer has a third shape a callee vocabulary cannot
see**: `capability_requirement.ts` returns `{ kind: 'absent', because: 'the application service could
not be loaded' }`, an absence that carries its reason, which is the exact opposite of this corpus's R6
habit, so a cruder rule would have punished the construct the bundle exists to encourage. And **four of
the seven admitted rows are not plugin code at all**, because the derived subject is the MODULE the
dispatcher imports rather than the function: `request_macros.ts` joins it whole and brings its
tenant-resolution helpers with it. Narrowing it would have meant a call graph deciding what "on the
seam" means, and a rule whose subject is decided by a heuristic is one nobody can predict.
