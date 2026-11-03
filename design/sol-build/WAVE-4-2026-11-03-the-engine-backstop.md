# The engine backstop, in one commit

**2026-11-03.** ISO-09's default install, ISO-12, ISO-13, ISO-15 and ISO-03, landed together because
`06-isolation.md` section 4 requires them in one change and because each of the five is unusable
without the others. This record is what that commit did, what it found, and what it still owes.

## Why the five are one commit

ISO-13 gives the shared plane a door: a read across tenants is admitted only inside a recorded,
unexpired, unclosed and granted platform session, on a connection the host designated, at read
committed. Nothing in that sentence is worth anything on its own. ISO-09's default install is what
puts the policies on the relations in the first place, which `AUDIT-2026-09-14.md` finding 1 measured
a fresh host not getting at all. ISO-15 is what keeps the policies EVALUATED, because a serving role
that is a superuser, carries `BYPASSRLS`, or is a member of the relations' owner walks through every
one of them. ISO-12 is the door the request path uses, and it has to exist before ISO-13's door means
anything, because a shared relation read without a tenant predicate is the defect whether or not a
platform session exists. ISO-03 is the one read allowed past ISO-12's filter, and its signature takes
ISO-13's transaction, so it cannot be written until that type exists.

Landed apart, each would have a window in which it describes a mechanism the tree does not have.

## What landed

**ISO-13.** The two marks in `types/platform_session.ts`; the two mints as methods on
`PlatformSession`, delegating to `isolation/unpublished/platform_transaction.ts`; the renderer
`plane_migration.ts`, which is six plane functions, policies per relation over ISO-14's three
meanings, the append-only designated-roles relation, partitions and grants; `designated_roles.ts`,
whose seeding asks the engine `SELECT session_user` rather than reading a configured name; the stub
`create_platform_plane_functions.stub`; the boot guard reading `prosecdef`, `proconfig`, the claim
function's body and each policy's dependencies through `pg_depend`; and
`scripts/check-rls-scope-choke.mjs`, the scan both ISO-09 and ISO-13 had been naming since before it
existed.

**ISO-12.** `backoffice.table(trx, name)` with the two overloads chosen by the client's brand,
`relation_scope_hooks.ts` registered from the model registry at boot, and the two new patterns in
`check-no-hardcoded-backoffice.mjs`.

**ISO-09's default install.** `platformReadClause` in `PLANE_ROW_SCOPE`, the warning converted into a
refusal with its two flag paths, and `default_migration_plan.ts` deriving the plan from the built-in
drivers' own `protection` by unanimity rather than existence.

**ISO-15.** `runtime_role_shape.ts` with five axes, the SQL copied verbatim from the evidence of
2026-09-17; `unpublished/runtime_role_verdict.ts` comparing in both directions and splitting the two
flags; the reads of both layers in the probe; `isolation.runtimeRolePermitted`;
`acknowledgeServingRoleOwnsAuditChain`; and axis 5 declared as debt in
`packages/sol/isolation-axis.debt.json`.

**ISO-03.** `acrossTenants` as a free function, measured rather than chosen: a static on a mixin can
be shadowed by a subclass and that compiles. With it, `check-backoffice-sweeps.mjs` and a ledger that
is empty on purpose.

**Beside them.** `node ace sol:platform:designate` with `--reason`, `--withdraw` and `--list`; two
doctor lines, ISO-15's acknowledged findings and HLT-04's designated set; seven unit spec files;
eleven invariant markers that take ten rows out of `anchor-debt.json`; and three mutant campaigns,
fifty mutants, each killed by the oracle its row names.

## The five divergences from what the documents predicted

Each is written where a reader meets it rather than only here.

**One set site and two mints, not two set sites.** ISO-13's scan field asks for "exactly two set
sites" inside the mints' module, reading the two mints as the two sites. Written that way the claim's
name, the statement and the stamp are spelled twice in one file, and the failure that buys is a rename
applied to one of them: the two mints would present claims under two names, each refused by a policy
reading the other, with nothing in the package able to see it. So the statement is issued once and the
gate holds the property the other way round, one set site and exactly two exported functions reaching
it, so a third mint is as red as a set site elsewhere.

**The mints' module is `unpublished/` and the anchors moved with it.** The golden measured that in
`src/isolation/` the two mints, their arguments and the test seam were published API. ISO-13's `brand`
and `choke` anchors named the old path, so they were re-pointed here.

**The `choke` anchor's pattern was satisfied by prose.** It asked for `READ COMMITTED READ ONLY`
uppercase, which appears in that module only inside a docblock explaining what ISO-13 writes. The
executable statement is lower case, so the anchor would have resolved against a comment. It now names
`isolation level read committed read only`.

**The transaction's mode is SET and not opened.** ISO-13 writes the read mint as `BEGIN TRANSACTION
ISOLATION LEVEL READ COMMITTED READ ONLY`, one statement. Lucid issues its own `BEGIN` and offers no
read-only option, so the mode arrives as a `SET TRANSACTION` immediately after it, which PostgreSQL
accepts only before the transaction's first query and which therefore cannot be reordered without
failing.

**A fourth test seam was needed and it is `shared_plane_registry_seam.ts`.** `models/registry.ts` is a
process-global `Set` that only grows and has no reset, deliberately, so a spec cannot establish a known
registry; and one fixture every spec file registers at module scope is ISO-01's shadow witness, which
reads `undefined` for its plane on purpose. With it present every call of ISO-12's choke refuses, which
is ISO-01's third control working and left the choke with no witness for anything else. The refusal is
specced as its own property: one mis-declared model anywhere fails every shared-plane read closed,
naming the model.

## What this commit found already in the tree

Three defects predate it and two of them are SCP-05's.

**The resolver required pgcrypto and the ledger deliberately does not.** `plane_migration.ts` compared
the session secret with `encode(digest(v_secret, 'sha256'), 'hex')`. `digest` is pgcrypto, while
SCP-05's `create_platform_session_ledger.stub` writes and compares that digest with
`sha256(convert_to(...))` precisely so the ledger needs no extension. On any host without pgcrypto
every platform read failed at the mint's own assert with "function digest(text, unknown) does not
exist": the whole of ISO-13's read path, dead, on a default host, with every gate in this repository
green. Nothing could see it because the two spellings live in a stub and a renderer and there is no
integration tier to run them against each other. The two now agree by construction and
`plane_migration.spec.ts` reads the stub off disk to hold the pair.

**ISO-09's setter carried the spelling ISO-13 forbids by name.**
`isolation/unpublished/row_scope_guc.ts` issued `set_config(?, ?, ?)` with the transaction-local flag
bound as a parameter. That is the frozen monorepo's own shape at `services/isolation/rls.ts:91`, and
ISO-13's second scan subject exists to say it "is not carried across". It was `true` at every caller,
and what no mechanism could see is that a fourth caller makes it `false` and leaves the claim on a
pooled connection. The flag is now a literal in the SQL and only the name and the tenant id are bound.

**Two platform commands wrote central-plane relations unqualified.** `sol:platform:revoke` and
`sol:platform:roster:add` named their relations with no schema, so the write landed in whichever schema
headed the provisioning connection's `search_path`. It is the same absence-class defect ISO-10 closed
in two stubs and this commit found as a fourth in SCP-05's ledger stub, and no gate can see it because
ISO-10's scan looks for a hardcoded NAME and this shape is the absence of one.
`unpublished/central_table.ts` is the shared qualifier, unpublished so it adds no ABI.

## What the instruments found about themselves

**Six of the seven mutant campaigns restored on `SIGINT` alone.** The incident of 2026-11-03, in which
a `timeout` sent `SIGTERM` to a campaign and left five live mutations in four files with every gate
green, was repaired in `kill-iso02-mutants.mjs`, which is where it happened, and nowhere else. A repair
applied only where the incident landed is not a repair of the class. All seven now restore on `SIGINT`,
`SIGTERM`, `SIGHUP` and an uncaught exception, and each says in its own words that `SIGKILL` cannot be
covered.

**A campaign's exit code read through a pipe is the pipe's.** The first run of the ISO-13 campaign was
invoked as `node kill-iso13-mutants.mjs | tail -70`, which reported exit 0 over a run with two live
mutants and one mis-attributed kill. It is the same class as reading a gate through `tail`.

## The closing round

**Behaviour-only closing round, 2026-11-03.** Forbidden to its lenses: wording, prose quality, house voice, naming, citations, counts quoted in
prose, documentation, coverage percentages, missing tests taken as findings in themselves, doubles and
mocks.

**What this round WAS, stated before its findings, because the shape is weaker than this bundle's
convention and the gate cannot tell.** `WAVE-2-2026-10-31-the-carry.md` closed with four lenses in four
git worktrees, each a separate process, each required to paste the output of a command that reproduced
its claim. This round was not that. It was conducted by the same session that wrote the change, in one
worktree, as a sequence of adversarial probes against the finished state, each reproduced by running a
command whose output decided the finding. Three of the eight below came out of the mutant campaigns
rather than out of a probe, which is the strongest part of the round and the part least dependent on my
own reading; the rest are mine and carry the bias that implies. A reader deciding how much weight to
give this round should give the campaign findings more and the probes less, and
`check-record-closing-round.mjs` would have accepted a fabricated section with the same shape, which
its own docblock says out loud.

8 numbered findings.

1. **Confirmed, blocking, and fixed.** Rule 5 of `check-rls-scope-choke.mjs` was judging 1766
   characters of a 5789-character function body. `stripSqlNoise` removed string literals before `--`
   comments, as two chained replacements, and a regex cannot know that an apostrophe inside a comment
   is not a string: SQL comments in the renderer are English prose, and seven apostrophes across them
   each opened a phantom literal that consumed everything to the next one. `sha256` was not in what
   survived, so the region the rule exists to judge was never in its subject. Reproduced by printing
   the stripped length and testing membership; the ISO-13 campaign is what pointed at it, reporting
   M16 as killed by a spec and not by the gate written for it, while M17 two lines away was killed
   because `split_part` happened to fall in a surviving fragment. The replacement is a single
   left-to-right lexer, because reordering the two passes breaks the mirror case of a double dash
   inside a string literal, and both cases are now in the self-test. **A guard reporting success over
   a file it never opened is the shape this repository exists to refuse, and this was an instance of it
   inside the newest guard.**

2. **Confirmed and fixed.** Rules 2 and 3 skipped every file that was not `.ts`, and ISO-10's derived
   subject carries twelve `.stub` templates. Those are the migrations and the config template sol
   ships, and they run as the OWNER on the provisioning connection, which is the most privileged
   context in the package: a template that set the platform claim, or called `set_config` with a flag
   of its own, was outside every rule. Reproduced by listing the subject's stub files and confirming
   the loop's guard. No stub does either today, so this is a hole closed before it was a defect. The
   stub half is a text scan and the TypeScript half is an AST scan, which is stated in the gate rather
   than left to a reader.

3. **Confirmed and fixed.** `designated_roles_check` resolved the active driver outside its own
   `try`. `DoctorService` wraps each check and records `report.error`, so a throw does not abort the
   run; what it does is leave the run's STATUS `ok`, because a thrown check contributes no issue and
   `totals.platformError` stays zero. "This check could not run" would have read as "this check found
   nothing wrong" in the first field an operator looks at. Reproduced by reading the service's loop.
   Every exit from that check is now a finding or a deliberate empty list.

4. **Confirmed and fixed.** The ISO-15 doctor line warned on a correct host.
   `recordAcknowledgedRoleFindings` was called only inside `verify_row_scope_backstop.ts`'s
   `catalog === 'engine'` block, so a `sqlite-memory` host booted, read nothing because there is
   nothing to read, and recorded nothing: indistinguishable from a process that never booted, and
   reported as `runtime_role_posture_unknown`. A false warning on a host that is entirely right is how
   an operator learns to stop reading the report. The empty list is now written before the condition
   and the engine block overwrites it, and `runtime_role_report.spec.ts` holds the three states apart.

5. **Confirmed and fixed.** Two of the three SQL builders ISO-13's designation command uses had no
   witness at all. M19 and M20 of the ISO-13 campaign both came back ALIVE: the specs covered
   `seedDesignatedRoleSql`, which is a different function in a different module, and the three
   builders had moved to `unpublished/designated_role_writes.ts` when ABI-08 refused them as published
   API. A spec that covers the sibling of the thing under test is what a campaign is for.

6. **Withdrawn, and the prose it rested on corrected.** M14 of the ISO-03 and ISO-12 campaign swapped
   `??` for `||` on the registry seam's reader and came back ALIVE. It is an EQUIVALENT mutant: an
   empty array is truthy, so `[] || x` and `[] ?? x` both answer `[]`, and nothing observable differs.
   The seam's own docblock had claimed a falsiness test would fold an injected empty list into no
   injection, which is simply false; the claim is corrected, the mutant is withdrawn with its reason,
   and the slot now carries the mutant that does bite, the seam ignored altogether. **My reasoning was
   wrong and the campaign is what said so.**

7. **Confirmed, and it corrects the design upward.** M6 and M7 of the ISO-09 and ISO-15 campaign were
   declared as owed to the scan and are killed by the COMPILER. `PlatformReadClause` is a
   discriminated union whose `refused` arm carries no `claim` and no `functions`, so flipping the
   clause stops every reader compiling; and `claim` is declared as the literal type
   `'app.platform_session'`, not as `string`, so renaming it in the record does not build. The claim's
   name is pinned by the type system in the one place it is written, and the boot guard that compares
   the catalog against it is a second control rather than the only one. That also narrows what the
   published record costs, which finding 8 is about.

8. **Confirmed as a limit, not fixed, and stated in the gate.** ISO-13's first scan subject asks for
   "no exported binding whose value is the name", and the scan refuses exactly that. It does not
   refuse a published RECORD that reaches the claim through a property, and
   `PLANE_ROW_SCOPE.backoffice.platformReadClause.claim` is one, printed in
   `etc/sol.isolation.api.md`. What that costs was measured rather than assumed: the value the engine
   admits is `<secret>.<stamp>`, the secret is a `#` field of `PlatformSession` that no caller can
   read, so a holder of the name alone sets claims the engine refuses as malformed. Code that can
   obtain a secret is code that called the open function itself, which is ISO-13's first weak place,
   and that code can read the name out of `sol_platform_claim`'s body in the catalog. So the published
   record's marginal contribution to a forged claim is nothing, and finding 7 shows the name cannot be
   CHANGED there either. The honest statement of what rule 2 buys is therefore narrower than "the name
   is private": no path in sol SETS the claim outside the mints, which is the property the mode and the
   assert depend on.

## What landed after this commit, so that this record is not read as the end of the wave

Three commits follow it on 2026-11-03 and the wave is not closed by any of them. `9df08b0` closes
item 2 below and ISO-14's `record` anchor. The commit after it lands **ISO-16**, whose subject this
record's own axis work created: `PINNED_ROLES_17` was compared against on every major, so a cluster
that was not 17 was being measured against 17's answer, and the one thing that could have noticed was
the name of the constant. What remains of the wave by `06-isolation.md` section 4 is **ISO-17**, and
then the single review round the deadline of 2026-10-31 allows, taken over waves 3 and 4 together
rather than per step. The round is deliberately NOT taken per commit here: ISO-17 is breaking and
touches the same subject as ISO-13 and ISO-15, so a panel before it would be panelling a tree that is
about to change in the same place.

## What this commit still owes

Six items, each the user's to schedule rather than mine to close quietly.

1. **The fault-injection tier does not exist**, so four `spec` anchors stay declared debt in
   `anchor-debt.json`: ISO-03's sweep, ISO-12's raw-and-relation, ISO-13's `platform_read_engine` and
   ISO-15's `backstop_owner`. Everything those four would witness is a property of PostgreSQL, and
   this tree has no PostgreSQL. It is the largest single gap in this commit and no unit spec narrows
   it.
2. **No gate runs the mutant campaigns**, so a campaign's anchors rot in silence. This commit
   re-pointed one of them, ISO-02's M16, which my own setter fix broke; ISO-07 broke five on 2026-11-02
   and ISO-10 broke one on 2026-11-03. The cheap half is a register row that runs every campaign's
   `--dry-run`, and it is cheap enough that its absence is now the finding.

   **CLOSED 2026-11-03 by `scripts/check-mutant-campaigns.mjs`**, the user having assigned it this
   wave, and three things it measured correct this item's own wording. There are **thirteen**
   campaigns and not the ten this record and three memories carried, because the count was kept by
   hand; the gate discovers them by walking `_evidence` and holds the total against a floor in both
   directions, so a campaign that leaves is red and one that joins without the floor is red too.
   **Three of the thirteen had no `--dry-run` at all**, the round of 2026-10-31, which is the same
   shape as the signal handler this record's finding 6 found in six files: a flag invented for the
   later siblings and never retroported. They have it now. And the three have **no restore handlers
   either**, which looked like finding 6 again and is not: they mutate a copy under `tmpdir()` and
   never the tree, so there is nothing to restore. That distinction cannot be derived from a source
   scan without reading dataflow, so it is declared in the gate's `POSTURE` table and held in both
   directions, and what the gate cannot prove is that a `scratch` campaign writes nowhere else.

   Rule 2 is a source test and the gate says why in its own docblock rather than leaving it to a
   reader: a campaign that does not understand the flag does not refuse it, it ignores it and plants
   its mutants for real, so the flag cannot be discovered by trying it. The read is an AST walk,
   because this file's own docblock names the flag in order to explain it. **The expensive half is
   still not here and is not scheduled**: no gate runs a campaign to completion, which is over twenty
   minutes each, and what a dry run cannot see is an oracle that has stopped being able to kill
   anything. 32 self-test cases, one of which came from mutating the new gate by hand after the suite
   was green: widening the `argv` test left every case green, because all of them attacked the comment
   half, and a campaign that merely printed the flag would have been spawned for real.
3. **ISO-09 and ISO-10 carry no `Anchors` field**, so neither has a marker resolving against it and
   `check-no-hardcoded-backoffice.mjs` is named by ISO-12's anchor rather than by ISO-10's own.
4. **ABI-05's subject is here and violated**: `src/audit/audit_log_service.ts:35` carries
   `@deprecated` with no removal date and the audit golden prints it.
5. **ABI-03's scan has a name and no file.** The decision of 2026-11-01 named it
   `check-abi-foreign-types.mjs` and left it unwritten and unscheduled.
6. **Axis 5 of ISO-15 is declared debt** in `packages/sol/isolation-axis.debt.json`, and its cost is
   measured: `EXECUTE` on `pg_read_file` granted directly to the runtime role reads a file off the
   server with every fact in layer one clean.
