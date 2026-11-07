# Wave 4, 2026-11-07: the nineteen roots, and the decision that ends the loop

This record closes a loop that had run four times. On 4, 5, 6 and 7 November a behaviour-only round
was sat over the previous day's repair pass, and every one of the four came back dirty: 27 findings,
then 20, then 21, then the 19 roots this record carries. In two of the four the repair pass had
CREATED defects of its own. The structural reason the loop could not close is written in
`check-record-closing-round.mjs`'s own docblock: a record that changes an invariant owes a round, and
the pass that repairs a round's findings is itself a change that owes one.

**The user ended it on 2026-11-07, in these words: "arreglamos todas y nos movemos no mas rondas".**
Fix all nineteen and move on. That decision is recorded here because it is the reason this record
exists without a round over its own repairs, and because the debt it creates is named in section F
rather than left for a reader to infer.

## A. What this pass is

Two commits. `e520c5a` landed the test-harness instrument described in section B. The pass that
follows it closes all nineteen roots of the round in section G, each with a witness that was watched
failing against a plant and restored.

The cadence on this tree: typecheck and `build:all` clean, the suite at its declared floor of five
over 639 tests, `npm run check` at 26 guards with the one red by declared debt, lint, `knip:deps`,
`gate -- sol`, 15 campaigns with 0 violations and all 18 design gates. The five red specs are
`isolation_provider_wiring.spec.ts`'s declared debt and are now printed BY NAME on every run.

## B. The oracle was fixed first, and it was broken in the same way it was built to fix

The floor of this suite is the oracle every plant in this repository is judged against, so it was
repaired before anything was judged against it.

`summariseUnitRun` printed a COUNT and never a NAME, so when the floor flickered from five failures
to six on a clean tree it could be measured four times and stay unidentified for a day: the one
reporter that would have named the sixth test is the reporter that crashes in `Youch.toANSI`. The
instrument now reads japa's `failedTestsTitles` from the runner's `.finally`, past the reporter.

**With it, the flicker was identified in one run, and it was not a second flake.** `f19aa7f` recorded
that "a SECOND, older flicker to 6 reproduces on the clean tree at `f74a0ad` (once in four runs) and
is NOT identified". It is the same defect that commit had just fixed. Measured by checking `f74a0ad`
out to a worktree, applying only the instrument's two files, and running the full suite twelve times:
three runs reported six failures and nine reported five, the five floor titles appear in 12 of 12,
`finding 10: a statement inside an EXPIRED scope is refused on the relation route` appears in exactly
3, and no other title ever appears. That case carried `horizonMs: 1` there and `f19aa7f` raised it to
50. The claim of a second flake rested on a measurement taken on a tree that still contained the
first, and 3-in-12 is the 1-in-4 the record reported.

At the new HEAD the suite ran clean at five over eight full runs and the owning group was hammered
forty times with no failure named, part of it under load. Absence over N runs bounds a flake rather
than proving it gone, and that is all this claims.

**And then the round broke the instrument, which is root 6.** Japa maintains `aggregates.failed` and
`failedTestsTitles` only in `#markTestAsFailed`; `#onGroupEnd` and `#onSuiteEnd` increment nothing. A
`group.teardown` that throws produced `0 failed`, no name, and output byte-identical to a clean
baseline, while a `group.setup` that throws merely made the total silently drop. The exit code carries
both and rescues nothing, because this suite exits 1 on every run by design. The tally line now
carries an uncounted-failure term, the hooks are named by their suite and group path, and `hasError`
is read as a last resort for a channel the fold does not know about.

## C. The five worst of the nineteen, in the order they bite a host

1. **A node that refused its tenant-isolation verification kept serving.** `ready` runs after the
   listen, and a throw there rejects `app.start()` into the starter kit's `process.exitCode = 1`
   catch, which does not exit while a listening socket holds the loop open. Measured: requests served
   after the refusal, `isReady: false`, `/readyz` answering 200, nine of eleven installers never run.
   The provider now closes the server and ends the process itself.
2. **A nine- or ten-node fleet served exactly one tenant per process, for ever.** The newest-entry
   exclusion written for `connect()`'s tail was placed in `#victim`, which `atHardCeiling()` also
   calls at the TOP of `connect()`, before `add`/`touch`. On a pool of one the sole entry was the
   newest and could never be shed. The entry being admitted is now protected BY NAME.
3. **A host could not run the migration the refusal told it to run.** Five sibling assertions go
   through `refuseOrDefer`; the probe loop threw directly, so `migration:run` died on the very
   deferral that exists to let it through.
4. **sol's whole provider lifecycle dispatch was deletable in silence.** One spec mentioned
   `SolProvider` and all six of its tests drove `register()`. `void installer.ready` left the choke
   gate printing "ISO-06's choke holds", the suite at its exact floor and `npm run check` at exit 0.
5. **sol's own documented transaction spelling 500ed.** A savepoint's knex client is built with
   `Object.create(client.constructor.prototype)`, so it does not inherit the brand, and the widened
   compare refused it. The mint now brands each nested transaction with its parent's scope.

## D. The three invariant bodies this pass corrected

Each describes behaviour the repair of 2026-11-06 moved and whose block still carried the old
reading. They are corrected here, which is why this record exists at all.

- **ISO-06's fail posture** said a declared relation without its policy "fails the boot before the
  provider's `start` phase installs the request macro, so no request reaches an unprotected relation
  through a booted application". Both halves were false. The block now says where the refusal
  actually lands, that the window is at least four serial round trips rather than milliseconds, and
  that sol ends the process itself.
- **SCP-01's mechanism** said the horizon runs "on every query" without qualification. It is per
  PLANE with the central plane exempt, on SCP-04's own reasoning, and the round found the gate
  applied at two of its three sites.
- **SCP-04's compare** has widened to a transaction carrying no brand, and the block now carries both
  the premise it rests on, knex's `transacting` mark verified on every transaction shape a host can
  produce, and the savepoint that widening refused.

## E. What this pass got wrong first

- **`git checkout --` reverted a repair along with its plant.** The round's lenses were told to
  restore that way because every change of theirs was a plant; mine were not, and the connection-LRU
  repair had to be written twice. Every later plant used an inverse-edit script.
- **The savepoint brand bound `trx.transaction` unconditionally** and four existing specs went red at
  once, because a double exercising the compare has no reason to carry a nested-transaction opener.
  The instrument from section B named all four on the first run.
- **Making the SQL gate's keyword reader case-insensitive turned prose into a statement.** The gate's
  own self-test caught `'the select below is cheap'` on the first run. The lowercase reading is
  anchored at the verb now, and the union is a strict superset of what the gate saw before.
- **The SQL gate's own floor was set to 180 against a subject of 171**, because the over-matching
  version had briefly read 202. Its floor refused the run, which is what a floor is for.
- **Root 8's first witness failed with the fix in place**, because its double was a central-plane
  model with no `connection`. A real `CentralBaseModel` declares `static connection = 'public'` and
  returns before the fourth horizon site. The fix was right and the double was dishonest; making the
  double honest is what showed the fourth site is unreachable for that plane.
- **The shell substituted backticks inside `python -c` twice**, mangling a register entry and a code
  comment into sentences with words missing. Both were repaired with the editor. This is the third
  pass in a row to be bitten by it.

## F. The declared debt, which is what the user's decision costs

- **This pass has no round of its own, by the user's decision of 2026-11-07.** The four rounds before
  it each found defects the previous repair had created, in two cases defects of exactly the class
  the repair was closing. There is no reason to believe this pass is different in kind; there is only
  a decision that the loop costs more than it now returns. The nineteen repairs each carry a witness
  watched failing, which is the strongest thing available without a fifth round.
- **Root 14 has no behavioural witness.** The orphan-schema outcome is a named diagnostic on a job
  with no test harness in this tier, and inventing one late was judged worse than naming the gap. The
  ORDERING it protects does have one. **HALF CLOSED 2026-11-08, and the half that is not closed now has
  an address.** The reason there was no harness is measured rather than general: `jobs/uninstall_tenant.ts`
  imports `@adonisjs/core/services/logger` in its module body, so it cannot be imported at all in a
  process that has not booted an application, which is one of the four modules
  `DECISION-2026-10-01-cross-entry-class.md` measured and which `15-egress.md`'s EGR-06 repairs in
  wave 9. So the diagnostic's CONTENT moved to `isolation/unpublished/orphaned_schema_report.ts`, a
  module that imports nothing, and three cases drive it: the flag an operator filters on, the reclaim
  command, and a thrown non-error reported rather than swallowed. That extraction also removed a
  duplicate this pass had itself created, since `commands/destroy_tenant.ts` had carried the same
  sentence for months and no case read either copy. What is still owed is a case that drives the job
  and watches the catch fire, and it waits on EGR-06 rather than on nothing.
- **The residual `ready` window is real and is not closed.** A request arriving between the listen and
  the verification still meets an unverified relation. The shape that closes it, arming the derivation
  and running it from the first tenant connection, is named in `isolation_wiring.ts` and not taken.
  **CLOSED 2026-11-08, and this bullet is kept because it is what the pass declared.** The shape named
  above is taken: `isolation/unpublished/isolation_verification_gate.ts` is armed in provider `start`,
  which is the last phase that precedes the listen, opened when ISO-06's choke returns, closed by any
  boot refusal before the socket shuts, and awaited at the head of every driver's `connect`. What it
  costs is that the first tenant connection of a cold process can wait for the four round trips root 16
  measured, instead of reading an unverified relation. Rules 10 to 12 of `check-rls-probe-choke.mjs`
  hold its four call sites, 113 self-test cases, and sixteen mutants in
  `_evidence/round-2026-11-07/kill-section-f-mutants.mjs` are each killed by their named oracle, one of
  them by the gate alone. The weak half is declared rather than hidden: an UNARMED gate is open, so a
  process that never installs sol's provider is unprotected and has no window to close either, and a
  driver a host writes in its own package is reached by no rule here.
- **Root 15 is a record and not a refusal.** A model imported lazily by a controller registers after
  the verification and is recorded in `lateUnverifiedRelations()` rather than refused, because
  `wireLateModel` runs in a module body that must not throw and cannot make a database round trip.
- **`check-traceability.mjs` still refuses with exit 2** and `check-docs-code` is still red by
  declared debt. Neither is this pass's subject.
- **A FOURTH hash moved in `invariant-bodies.hash.json` and it is not this pass's edit.** ABI-03's
  `hashes` entry read `5930375a48d85012` while its body hashes to `5a2bb7688fb2d560`, which is
  exactly the hash its own `editorial` row already declared. So the gate passed at HEAD on the
  editorial row while the `hashes` row beside it was stale, and `--record` synced it here.
  `03-abi.md` is untouched by this pass, which `git status` shows. It is small, and it is the kind of
  thing worth saying out loud in a ledger whose whole purpose is that an invariant's edit is a diff a
  reviewer sees: for one block, the two halves of that ledger disagreed and nothing reported it.

## G. Behaviour-only closing round, 2026-11-07

**Behaviour-only closing round, 2026-11-07.** Forbidden to its lenses: wording, house voice, comment
density, naming, formatting, counts, citations, document numbering, invariant-ID spelling, whether a
design document matches the code in prose, test naming, test organisation, missing coverage as such,
anything under `design/` except where a committed artefact is the input to a running gate, and "this
should have a spec" as a finding on its own. Four lenses in four worktrees in `C:\lasagna-round`, all
pinned to `e520c5a`, with every tree verified at 19320 lines over 43 subject files before any lens
read anything and verified pristine afterwards. One lens was given the side that the pass left a real
host worse off, and its position survived. The briefing and the four reports are committed verbatim
beside this record. Both premises the round was asked to verify by running came back TRUE: knex's
`transacting` mark is present on every transaction shape a host can produce, and
`AsyncLocalStorage` propagates across every await form, so no code rests on the retracted belief.
They raised 29 lens items which deduplicate to 19 numbered findings, six of them blocking and one
contested between two lenses, with 49 arguments retracted.

1. The `ready` refusal does not take the process down: the host serves on, never ready and
   half-initialised, with `/readyz` answering 200. **Confirmed** by two independent reproductions
   against the real `@adonisjs/application`, and re-derived here from the framework's own lifecycle.
   Blocking. Repaired by `stopServingAfterBootRefusal`.
2. `#victim`'s newest-entry exclusion is mis-scoped to the pre-admission check, so the shed loses its
   only victim and a ceiling of 4 serves one tenant for ever. **Confirmed** by two lenses with a
   pre-fix control, and the arithmetic re-derived independently from the module's own docblock.
   Blocking. The admitted entry is protected by name now.
3. A host cannot run the migration the refusal prescribes, because the probe loop is the one refusal
   in that function not routed through `refuseOrDefer`. **Confirmed**, reproduced three ways, and the
   un-deferred call read directly. Blocking.
4. sol's provider lifecycle dispatch is deletable in silence; no spec drives `boot`, `start` or
   `ready`. **Confirmed** by four plants, and by reading that exactly one spec names the provider.
   Blocking.
5. `useTransaction(trx)`, the spelling sol's own docblock recommends, is refused on a savepoint and
   on two further routes. **Confirmed**; the mechanism follows from the mint's own docblock, and the
   route count is the lens's own and was not treated as exhaustive. Blocking.
6. The harness instrument cannot see a group-level failure, so a `group.teardown` throw is
   byte-identical to a clean run. **Confirmed** and refined by a probe here: the teardown channel
   reads `0 failed` and the setup channel silently drops the total. Blocking, and it was a defect in
   this pass's own instrument.
7. `unservable` on the retry path installs nothing and disarms, leaving no bound for the life of the
   process. **Confirmed**; the two lenses disagreed on severity and the mechanism is not in dispute.
   The retry stays armed now, because raising `max_connections` needs no sol restart.
8. SCP-01's plane gate reached two of three sites: `queryForInstance` still compared
   unconditionally. **Confirmed** by two lenses independently. Non-blocking, since that read was
   refused before the widening too.
9. The new `$n` gate is green over real shipped statements by three independent routes: case
   sensitivity, a keyword list missing `CREATE TRIGGER`, and a one-argument call. **Confirmed**; the
   case blindness and the four lowercase statements were re-measured here. Non-blocking, since a
   sweep found no live `$n` behind it.
10. `check-rls-probe-choke`'s rules 8 and 9 read no host, so both per-statement installs can move
    into `ready`, after the listen, with everything green. **Confirmed** by the plant, which also
    exposed that the gate's own clean fixture modelled the wrong arrangement.
11. The config gate's read universe is 787 names, 766 of them from one rule that two blocks need, so
    twenty of fifty plausible block names collide. **Confirmed** with a measured control.
12. The config seam clears its record on a second `defineConfig`, and a spread drops the mark that
    tells a resolved object from a host's literal. **Confirmed**; the first is fail-open and the
    second reinstates a boot refusal for a host that declared nothing.
13. `grep -c "sol test harness"` can answer 2 for one run, which this pass's own new docblock denied.
    **Confirmed**. The other emitters say `sol harness note:` now, so the claim is a fact rather than
    an intention.
14. The stamp-before-drop order creates a state invisible to the very check the code names as its
    mitigation, and the job writes none of the three outcomes the equivalent command writes.
    **Confirmed** by reading four readers. Its repair has no behavioural witness; see section F.
15. The subject is still incomplete for a lazily imported model, which registers after the
    verification and is never derived. **Confirmed**, reproduced. The two host shapes are mutually
    exclusive and each had a gap.
16. The `ready` window is not "milliseconds": at least four serial round trips, bounded by knex's 60
    second acquire timeout, and widest on exactly the hosts that reach it. **Confirmed** by reading;
    not reproduced end to end, since no lens had a database.
17. The new gate's self-test printed a hardcoded case count, and its register row carried no floor.
    **Confirmed**: three cases deleted and the line still read 36, which was itself wrong about a
    suite of 33. It counts now and the register holds it against a floor through a stamp.
18. `check-departed-relations` never examines a string literal inside a `${...}` hole, which is
    undeclared and is this package's own idiom for a qualified name. **Confirmed**; no departed name
    is in a hole today.
19. A `?` inside a template hole counts as a knex placeholder, so rule 2 can agree on a wrong count
    in both directions. **Confirmed**; zero occurrences today, and the weakest item of the nineteen.
