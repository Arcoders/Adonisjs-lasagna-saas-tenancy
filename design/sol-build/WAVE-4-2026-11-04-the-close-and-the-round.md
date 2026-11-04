# The close of wave 4, and the one round over waves 3 and 4

**2026-11-04.** Wave 4's last four invariants landed in four commits on 2026-11-03 and 2026-11-04
with no dated record between them, and this is that record. It accounts for ISO-16, ISO-17, ABI-05
and ABI-03, for the campaign register and the traceability refusal that landed beside them, and it
carries the single behaviour-only closing round that the deadline of 2026-10-31 allows, taken over
waves 3 and 4 together rather than per commit.

**Read the round before planning anything against this tree.** It raised 27 findings, 20 of them
blocking, and none of them is fixed here. The headline is that the mechanism wave 4 exists to build
refuses the boot of a host that installed sol the documented way, and that two of the mechanisms
doing the most work can be deleted with every gate and the whole suite green. Wave 4 is landed; on
the evidence of this round it is not finished.

This record is written after the commits it describes rather than with them, which is a weakness and
is named here rather than left for a reader to notice. Until this file existed the only account of
those four commits was their own messages, a pointer paragraph in
`WAVE-4-2026-11-03-the-engine-backstop.md` and one editorial reason in
`invariant-bodies.hash.json`. The reason it was not written earlier is that
`check-record-closing-round.mjs` treats every record-shaped file in this bundle as one that owes a
behaviour-only round, so a record written before its round would either have carried a section no
panel had sat, which is the one thing that gate's own docblock says must never be done, or would have
turned the gate red for as long as it took to sit one. Writing the two together is the honest order,
and the cost is that the four commits went to disk accounted for by nothing.

## Why wave 3 has no record of its own, and what this one does about it

Wave 3's nine code commits have no dated record either, and this record does not pretend to be one.
What it does is carry the round of account for both waves, because the round is what the two waves
share: ISO-17 is breaking and touches the same relations as ISO-13 and ISO-15, so a panel sat before
it would have been judging a tree about to change in the same place, and a panel sat per commit would
have judged the scope machinery three times while it was still moving. The decision to run one round
over both waves is the deadline's, recorded on 2026-10-31, and this record is where it is discharged.

So a reader looking for what wave 3 did has the commit messages, the invariant blocks of
`07-lifecycle.md` and `08-scope.md`, and `DECISION-2026-11-01-anchor-places-and-scp-04-subjects.md`
for the three questions that blocked SCP-04. What they do not have is a narrative record, and that
remains owed.

## What landed

**ISO-16, `2b2d769`.** The engine major is adjudicated before layer one and layer two are judged.
Its subject was not hypothetical and the invariant found it in the tree: `PINNED_ROLES_17` was
compared against on every major, so a host on PostgreSQL 16 was measured against 17's recorded set
and the roles 17 added read as vanished, with nothing but the name of the constant able to notice.
Layer one's ledger privilege read enumerated five privilege names as SQL literals, so a serving role
holding `MAINTAIN` over the audit chain or over SCP-05's ledger held a privilege sol never asked
about. The recorded sets now come from the major's own baseline and the privilege vocabulary is
derived by trial against the live cluster.

The trial is a trial and not a record, which is ISO-16 correcting an earlier version of itself.
`has_table_privilege` raises `22023` on a privilege name the engine does not know, so a vocabulary
recorded for 17 and evaluated on 16 aborts the read rather than reporting a difference, and takes
the five names it does know down with it. What stays recorded is the count sol expects to survive,
so a major that adds or drops a privilege is a difference this invariant reports rather than a read
that dies. One statement per candidate, with the failure caught, because a single statement over the
whole array raises on the first unknown name.

On a major the flag admits, the three per-major axes do not run, and not running is a value the
report carries per axis rather than an empty difference. That is the half that makes the flag worth
having: comparing against another major's set would refuse under layer two's own posture, which names
no flag at all, so a version flag that admitted the read would hand the host straight to a refusal it
could not flag its way out of. The other three axes compare against sets that are not per-major and
run unchanged, which is why this is a weaker posture rather than an absent one, and one case pins
exactly that. Finding 21 of the round below measures one axis this argument does not cover.

**ISO-17, `beb8b39`.** PostgreSQL applies a unique index, an exclusion constraint and a referential
integrity check with row security bypassed, so nothing in `06-isolation.md` is consulted on any of
those paths. The boot now derives every reference the engine would resolve across the tenant
boundary, from the catalog, with two of sixteen finding kinds refusing and fourteen printed as doctor
lines.

The query is carried and not retyped, which is the thing to know before editing it. It is
`derivationV2` from the evidence of 2026-09-18, the version that pass's panel left standing,
generated into the tree by script with exactly two substitutions: the schema becomes a binding
rather than a string interpolated into the statement, and the declared subject arrives as three
parallel arrays rather than from the table the probes created. `scripts/check-tenant-keys.mjs`
reverses both and compares byte for byte, so "carried verbatim" is a control rather than a sentence
in a docblock, and a hand edit reports the first differing line of the statement.

The subject is the unfiltered set and that is the invariant. Inside the verifier, `relations` is
scoped filtered by the armed planes, which is the applied backstop migration, and ISO-17 says in so
many words that its subject is deliberately not that: a host that declined its row policies under
`acknowledgeNoBackofficeBackstop` declined policies and did not thereby decline referential
integrity. One boolean waiving a second guarantee is the conflation decision 13 spent a pass undoing.
It is also two sources rather than one, the shared plane from ISO-01's declarations and the tenant
plane under `rowscope-pg` from the driver's own column, both already answered by
`deriveScopedRelations`. Findings 2 and 5 of the round below are what this arrangement costs as
built.

**ABI-05, `beb8b39`.** The invariant requiring a removal date beside every `@deprecated` tag had no
gate, and its own subject was already in the tree and already violating it:
`src/audit/audit_log_service.ts` carried `@deprecated` with no date and the audit golden printed it.
`scripts/check-deprecation-dates.mjs` is that gate. One measurement corrects the invariant's own
sentence about the golden: api-extractor prints the tag and not its text, so `etc/sol.audit.api.md`
carries `// @public @deprecated` and no date at all, which means the golden makes the tag reviewable
and never the date. That is why the gate was needed rather than being a second reader for a fact the
golden already held.

**ABI-03, `9052ed9`.** The allowlist of third-party types admitted on the published surface stops
being, in the invariant's own words, "a partition declared in prose rather than an array a run
reads". The subject is the goldens and not the source, because api-extractor emits one import line
per foreign type a published signature reaches, so the nineteen goldens already are the answer to
what leaks, computed by the tool that defines the surface. A scan over `src` would have to resolve
every identifier itself and would disagree with the goldens on exactly the cases that matter, which
is a second reader for one fact.

Three measurements correct the block's own sentences and the block now carries them. The subject is
23 distinct pairs of module and type over 15 modules, not the 20 over 14 the decision of 2026-11-01
measured and not the 24 identifiers the block quoted, because waves 2 to 4 published more framework
surface while no run could see it. `QueryClientContract` reaches 11 of the goldens and `DateTime` 12,
re-measured against the goldens themselves on 2026-11-04 rather than quoted. The partition had a
third shape neither class predicted, which is one row: `node:net`'s `LookupFunction` is a platform
builtin that `engines.node` declares, and ABI-03's statement is about third-party types, so forcing
it into class one would apply "only shrinks" to something that cannot shrink while sol runs on Node,
and forcing it into class two would demand an invariant that hands over a type the runtime already
provides. It is a named partition of one rather than a silent exclusion, because a subject with a
silent exclusion is a subject nobody can audit.

The ratchet starts from what the surface holds, which is a choice. Sixteen of the 23 rows are
declared debt with a wave, because they have no invariant whose mechanism hands the type over.
Landing with an empty array would have been red over 23 pairs on the first run with no path to green,
which is the state a gate gets silenced in. What the gate buys from today is that a new pair is red,
and that a row which stopped being true is red too.

**The campaign register, `9df08b0`.** Item 2 of wave 4's owed list named its own absence as the
finding, and the cheap half of it landed here: `scripts/check-mutant-campaigns.mjs` discovers the
campaigns by walking `_evidence`, holds the total against a floor in both directions, and runs every
campaign's `--dry-run` from the guard register. It corrected its own item's wording three times.
There are fifteen campaigns and not the ten that item and three memories carried, because the count
was kept by hand. Three of them had no `--dry-run` at all, the round of 2026-10-31, which is the same
shape as a signal handler invented for later siblings and never retroported. And those same three
have no restore handlers either, which looked like the same finding again and is not, because they
mutate a copy under `tmpdir()` and never the tree, which was checked before it was called a defect.

It paid for itself in the next commit. Moving the axis-one comparison in ISO-16 left mutant M14 of
the ISO-09 and ISO-15 campaign pointing at code that no longer existed, and the register reported it
red in the same commit. That is the class which cost five dead anchors in silence for a day on
2026-11-02. The 294 mutants were re-summed on 2026-11-04 from the fifteen campaigns' own dry runs,
each exiting 0, rather than carried from a memory.

**The traceability refusal, `703ac23`.** `check-traceability.mjs` returned exit 1 both for "I saw the
sources and coverage is missing" and for "I could not see the source at all", which is the R6 shape
this repository is named after sitting in the one gate that reports whether a design is traced. It is
exit 2 now and says in words that nothing was judged. The question it was delegated as had no answer:
`CLAUDE.md` said the source existed under a `.SUPERSEDED.md` name, and a search of the whole of
`~/.claude` on 2026-11-03 found neither name, so the file is gone rather than superseded and there
was no canonical file to choose between. It is not made green and must not be, because conto and
billing are deferred by the decision of 2026-10-31 and the way back is a source somebody can read.

## What the repository's own gates refuted about these four commits

This is the part worth reading, because in each case a gate written earlier in the build rejected
what had just been written, and in each case the gate was right.

**ISO-08 refused ISO-17's statement by name.** It was first placed in `tenant_keys.ts`, and the
catalog field vocabulary has exactly one owner, `rls_boot_probe.ts`, so a literal naming `attnotnull`
anywhere else is a second catalog read. The statement moved there, beside ISO-15's axes, and the
carrier kept the vocabulary and the verdict. That is the split this package already used.

**SCP-04's ratchet refused ISO-17's new read.** It is a fourth `db.connection(` site in a module
whose ledger row declared three, and the row also gains the second plane, because the derivation runs
once per plane rather than once for the fleet. Declared with its reason rather than widened quietly.

**`check-carried-diff` rule 6 refused the ABI-05 repair.** `audit_log_service.ts` is one of the 186
bodies the carry landed, so wave 4 declares the edit in `wave-edits.json`. The carry's verdict did not
move, which is the guarantee chosen on 2026-11-01, and `CARRY-MANIFEST.md` gained one word in its
`Changed by` column.

**`check-anchors.mjs` refused ISO-16's boot marker in its other direction.** A marker that no
declaration asks for is red, so the marker first written on that boot read was withdrawn and the gap
is named in place rather than closed quietly, because giving the invariant a `derivation` anchor
edits an invariant body and owes a round of its own.

**Rule 5 of ABI-03's own gate refuted two of its own rows on its first two runs**, and it is the
finding of that commit. `@adonisjs/queue::Job` was filed as handed over by BGD-04 on a measurement
that matched the string `Job` inside `TenantJob`: that block names `TenantJob` twice and the
framework's bare `Job` never, and `TenantJob` is sol's own wrapper, so the evidence admitting the
framework's type was the very type meant to replace it. The rule now matches a word rather than a
substring, because a rule that accepts its own counter-example is worse than no rule, and the row
moved to declared debt. Then `BaseModel` was filed under ISO-01, whose block names only `LucidModel`,
the constructor side its `registerModel` constraint takes, while the class a consumer extends is
ISO-02's subject, whose block names it eleven times, and the row was re-pointed there.

## What the campaigns found that nothing else did

**ISO-16, fourteen mutants, three alive on the first run.** `probeRuntimeRoleShape` had no direct
witness at all and was exercised only through a fixture that always answers well, so the hardwired
version and the deleted refusal both lived. A third, M3, was equivalent, and it refuted a docblock
written that same morning: the claim that the mechanism had two controls of which neither alone was
enough was false, because the only axes the per-axis silence guard names are the only axes whose
comparisons live inside the adjudicated branch. The comment is corrected in place, the guard stays as
a belt against a future edge it is now honest about, and M3 is withdrawn as equivalent with that
reason recorded.

**ISO-17, thirteen mutants, one alive on the first run**, and that one is worth keeping. M2 collapsed
the per-plane filter, and the case written for that mechanism asserted the count of reads and their
schemas, both of which the mutant leaves intact. What it changes is the pairing: each read is handed
the other plane's relations too, those resolve to NULL against the wrong schema, and the derivation
reports them as `declared-relation-missing` while the real references go unjudged. The witness now
asserts the pairing.

Three more of ISO-17's boot mechanisms had no unit witness at all and were written before the
campaign rather than after it, which is the honest order when the author already expects them to
survive: that a refusing finding refuses, that the read is one per plane on that plane's own
connection, and that a host which declined its backstop is still read. The first version of that last
case tested the wrong host, one with no migration applied, which ISO-05 refuses outright, so ISO-17
not reading it is moot.

## What is published and read by nobody, said rather than hidden

`RuntimeRoleShape` is the projection ISO-16's sentence is about, and it was declared, published and
read by nothing before that commit. It is the R4 shape of `01-diagnosis.md` sitting inside the file
that holds ISO-15. ISO-16 narrows it and does not close it: the axis value is now a union whose
`notCompared` arm carries no difference, so no future reader can take silence for agreement, and the
mechanism a host actually depends on today is `engineAdjudicationLines`, which the boot emits and the
doctor prints through a path that already existed. Saying it is narrowed and not closed is the whole
point of writing it down.

## The closing round

**Behaviour-only closing round, 2026-11-04.** Forbidden to its lenses: wording, prose quality, house
voice, naming, citations, counts quoted in prose, documentation, docblocks, coverage percentages,
type-level tidiness, missing tests taken as findings in themselves, doubles and mocks, the design
documents' own accuracy, evidence scripts.

**What this round WAS, stated before its findings, because the shape matters and the gate cannot
tell.** Four lenses, four git worktrees, each a separate process detached at `9052ed9` and verified
to contain the code before any lens was told to trust a grep against it, with `node_modules`
junctioned so each could build, typecheck, run the suite and run the gates. The verification is not
ceremonial: a read-only panel on this repository once ran every grep against a tree that did not
contain the code and would have come back green and empty. One lens was given a side and told to
build the strongest case that these two waves left a real paying host worse off, which is the seat
that has produced the only blocking finding of a round twice here. Each lens was forbidden by writing
from `git checkout`, `git restore`, `git stash`, `git reset` and `git clean` in any form, after an
agent on this repository destroyed eight unstaged files with `git checkout -- .` in 2026-08; every
unstaged file in the main tree was copied to a scratch directory before any lens was launched.
Every finding below was adjudicated by the author by running something, not by reading the lens
report, and three were materially corrected in the process. There is no PostgreSQL in this
environment, so a claim that needs one says `Not judged` and carries the query.

The four lens reports and the briefing they were all given are committed verbatim at
`_evidence/round-2026-11-04/panel/`, so a reader can hold the findings below against what the lenses
actually wrote rather than against my summary of it. The briefing is there for the same reason: the
prohibitions a lens was given are the only thing that makes "behaviour-only" a fact rather than a
claim, and this gate cannot check them.

27 numbered findings, 20 of them blocking. **None is fixed in this commit**, which is a departure
from this bundle's convention that a round is the last edit before the gates. The reason is the size:
twenty blocking findings is a wave of work rather than a repair pass, several of them require a
decision that edits an invariant body and therefore owes its own round, and the choice between
fixing them and shipping on the deadline of 2026-10-31 is the user's and not mine. They are recorded
here against that decision.

1. **Confirmed, blocking.** Three separate boot refusals name a repair the host cannot perform,
because the repair is a migration and AdonisJS boots every provider before it builds the migration
runner. `grep -rn "getEnvironment" packages/sol/src` returns exactly one hit,
`src/boot/scheduler_wiring.ts:28`, while the control grep for `assertIsolationPreconditions` returns
the choke's four, so the search works. `isolation_wiring.ts:113` awaits the choke unconditionally
with no environment read, and every Lucid migration command declares `startApp: true`. This is the
same shape that shipped here on 2026-09-18 and was found then by the lens that walks host classes.
Two lenses reached it independently.

2. **Confirmed, blocking.** ISO-17's refusal has neither of the two properties the design's own
closing round added to stop it being a deadlock. `grep -rn "acknowledgeUnkeyedTenantReferences"
packages/` returns nothing while the control grep for `acknowledgeUnadjudicatedEngineVersion` returns
three files, and the design names the missing flag in four places, among them `06-isolation.md:3699`,
which says in those words that without them the refusal is a deadlock. The refusing block reads only
`connectionOfPlane` and `schemaOfPlane` from the configuration.

3. **Confirmed, blocking.** A bare install cannot boot once its own default migrations are applied,
because the derived relation set is empty and `assertRowScopeTablesDeclared(relations, armedPlanes)`
takes no configuration and so reads no flag. The premise that says this branch is unreachable, at
`rls_boot_probe.ts:678`, is false in this tree: `registerModel` has no call site in
`packages/sol/src` outside docblocks and one error string, and `TenantAuditLog extends
BackofficeBaseModel`, which declares `static plane = 'backoffice'` and no `scope`, so it is not a
per-tenant shared-plane relation and could not be registered as one.

4. **Confirmed, blocking, and corrected from the lens's diagnosis.** Both migration stubs wave 4
added cannot be rendered by the stub engine that publishes them. The lens reported three
single-quoted `${schema}` strings; the real cause is that `@adonisjs/application` renders stubs
through tempura, which wraps the body in a template literal, so every bare `${` is interpolated at
publish time against the state object, and `configure.ts` passes `{}`. Driven through the real stubs
manager, `create_platform_session_ledger.stub` and `create_platform_plane_functions.stub` both fail
to prepare, while `add_maintenance_to_tenants_table.stub`, `create_tenants_table.stub` and
`enable_rls_backoffice_isolation.stub` prepare cleanly in both columns, which is the control that
makes the harness trustworthy. Three carried stubs fail identically at `42441a6` and at `9052ed9`,
so that part is a pre-existing class wave 4 joined rather than created. Both failing stubs are pushed
by `deriveDefaultMigrationPlan()` and published unconditionally by `configure.ts`. Nothing in this
repository compiles, lints, renders or tests a `.stub`, which the platform-sessions ledger file
already says about itself.

5. **Confirmed, blocking.** ISO-06's choke gate is one token wide. Two lenses planted two different
bypasses inside `deriveScopedRelations`'s own argument list rather than in the choke's, and in both
cases `check-rls-probe-choke.mjs` stayed green, its own 60-case self-test stayed green, all 22 guards
stayed green, the typecheck passed and the suite returned its exact floor of 5. The gate reads the
sole argument of `assertIsolationPreconditions` and the derivation's arguments are outside its
subject. On the two headline drivers one of those plants makes ISO-17's derivation iterate no planes
at all.

6. **Confirmed, blocking.** The call to `registerRelationScopeHooks(registeredModels())` in the
provider's boot has no witness of any kind. Replacing it with `void registerRelationScopeHooks`
leaves 22 guards green, the typecheck green and the suite at its floor, while every per-tenant
shared-plane model loses its `before:find`, `before:fetch` and `before:paginate` filters. The
function has a spec; the call site has none.

7. **Confirmed, blocking.** SCP-05's per-statement session check does not run on any of Lucid's
relation read paths. `related().query()`, `load()`, `attach()`, a pivot write and a `preload`'s second
statement all reach the database from inside an entered tenant scope without the ledger being asked,
measured by counting ledger round trips against statements. A session revoked out of process keeps
serving through all of them. This tree already contains the measurement that explains it, in
`relation_scope_hooks.ts:17`, which says a filter placed in the adapter misses the relation case;
ISO-12 acted on that and SCP-05 was placed in the adapter anyway.

8. **Confirmed, blocking.** SCP-04's compare is reached only from the `options.client` branch, so
`ModelQueryBuilder.useTransaction(trx)` and `instance.$trx` both skip it entirely. A transaction
minted for tenant A reads and writes tenant A's connection from inside tenant B's scope with no
refusal and no `seal.tenant_context` event, which is F94 of the old core reproduced verbatim on the
current tree. The spec written for this case drives the check through `modelConstructorClient`, which
is the one route a real `useTransaction` never takes, so the control is reachable in the spec and not
in production. Two lenses reached it independently.

9. **Confirmed, blocking.** One plain `session` property on any Lucid client turns SCP-04's whole
compare off. `platformSessionOfClient` reads structurally, so any object whose `.session` has a
string `id`, an array `grants` and a number `expiresAt` returns early with no plane test, no active
scope test, no connection compare and no expiry test. The design states three conditions and a
tenant-plane refusal for this widening and none is implemented. It needs no cast, so the cast scan
that both SCP-04 and ISO-13 name as their limit does not see it.

10. **Confirmed, blocking.** SCP-01's horizon is never compared on the explicit-client route, because
`currentId()` sits below the `options.client` early return. Every query inside a `scope.transaction`
written the idiomatic way runs with no horizon comparison for as long as the transaction lives, which
is the whole of the bound SCP-01 exists to state. The brand even carries `expiresAt` and the compare
does not read it.

11. **Confirmed, blocking.** An expired platform session's `enterTenant` mints a tenant scope with a
fresh five-minute horizon, because it passes `horizonMs: this.expiresAt - Date.now()`, which is
negative, and the horizon helper discards a non-positive request and falls back to the default.
`enterTenant` checks only whether the session is closed, never whether it has expired. The guard is
right where it was written and wrong at the one call site that can hand it a negative number by
design.

12. **Confirmed, blocking.** The absolute connection ceiling admits without bound whenever a release
is declined. At the ceiling the admission is granted because a candidate victim exists, the shedding
happens afterwards, and `releaseWhenIdle` returns false for `busy` and for `unreadable`, so the net
effect of each admission is one more connection and none shed. With a ceiling of 5 a process reached
20 connections refusing nothing. The null run with a release that works stays at one connection,
which is the control. `unreadable` is the state F85 introduced, whose own docblock prices it as the
ceiling refusing new tenants with a 503.

13. **Confirmed, blocking.** The derived connection ceiling is counted in the wrong unit and read
from the wrong server. The share counts registered Lucid connections while `max_connections` counts
server sockets, and each registered connection is a knex pool of `{ min: 2, max: 10 }`; a grid of
2520 combinations gives 1043 admitted configurations whose fleet exceeds the server even at
`pool.min`. Separately the two numbers are read from `centralConnectionName` while the pool they
bound is cloned from `templateConnectionName`, which on a split-cluster host is a different server.
Only the final step, PostgreSQL refusing the connection, is `Not judged, needs an engine`.

14. **Confirmed, blocking.** A database briefly unreachable at boot permanently removes the only
absolute connection bound, on exactly the host the derivation exists for. The read is awaited once,
nothing re-derives, and on a host that set `deploymentNodes` and therefore did not hand-compute a
ceiling the result is no ceiling at all for the life of the process. The posture was chosen in
writing so that a database briefly down at boot would not stop the process from starting, and the
same `boot()` lets an earlier read throw, which is finding 1 again from the other side.

15. **Confirmed, blocking.** A model authored the documented default way, `compose(Schema,
TenantPlane)`, never receives sol's adapter or its plane's connection, because boot assigns both only
to the four classes in `SOL_BASE_MODELS`. Such a model keeps Lucid's own adapter and no connection,
so Lucid routes it to the host's primary connection and no refusal, no schema qualification, no
SCP-04 compare and no SCP-05 check runs on it. Measured by running the two loops boot runs with
sentinel values and reading both statics back off every registered fixture.

16. **Confirmed, blocking.** Every Lucid static on a composed model is a compile error under
`strictNullChecks` alone, so the authoring shape `06-isolation.md` names as the default has no query
surface. Ten statics fail with TS2684 or TS2769 while `truncate`, `save` and `delete` compile, which
is the combination that keeps finding 15 reachable. The cause is the mixins returning their anonymous
class type rather than `TBase`, not `exactOptionalPropertyTypes` as ISO-01's record attributed it.

17. **Confirmed, blocking.** ISO-02's narrowing is absent from a published authoring form. The
twenty-two `never` statics exist on two classes, and the type `registerModel` constrains by does not
require them, so a per-tenant shared-plane model written on `BackofficeBaseModel`, which sol
publishes, satisfies the constraint with all twenty-two statics callable. The planted model was named
by `check-model-declarations.mjs` as a per-tenant shared-plane relation in the gate's own output while
the gate stayed green, and the typecheck passed with both `@ts-expect-error` controls satisfied on
the covered form.

18. **Confirmed, blocking.** A healthy tenant refused by a narrow `accepts` set is reported as a
corrupt status row and the job is dead-lettered. When the tenant is serving and the door does not
accept `serve`, the mint fabricates `reason: 'unrecognised-status'` and `permanence: 'permanent'`, so
the job is dead-lettered with an alert, HTTP answers 403 and a command exits 3, over an active tenant,
with the one diagnostic reserved for corrupt or version-skewed data. The comment above that branch
asserts the case is unreachable, and `ScopeAdmissionSet` being a non-empty tuple is what makes it
reachable.

19. **Confirmed, blocking for the hosts that set the field.** The process ceiling changed what
`maxTenantConnectionsHardCeiling` bounds, from the tenant pool's own size to three plus every
registered pool including replicas, with no configuration change and no warning for this case. An
operator who followed the old docblock and set the ceiling as headroom above `maxTenantConnections`
now serves a fraction of the tenants that node served, and the symptom is a 503 while the pool is
below half its configured cap. Measured against the real `ConnectionLru` at both commits.

20. **Confirmed, blocking.** SCP-04 refuses the exact spelling sol's own published helper documents.
`withTenantRls` is published from `/isolation` and its docblock tells the caller to pass `trx` to
every tenant-scoped query inside `fn`, and `Model.query({ client: trx })` now throws
`E_SCOPED_TRANSACTION_MISMATCH` with status 500 because `withTenantRls` mints nothing. The ledger row
for that call site carries `"wave": 4` and says ISO-11's `RlsBoundTransaction` lands in wave 4; it
does not exist in the tree. The raw call site is declared debt and this behavioural consequence for
host code is in no ledger.

21. **Confirmed, not blocking.** ISO-16's privilege-trial count comparison, which the invariant adds
precisely so that a major adding a privilege is a difference it reports, sits inside the adjudicated
branch and so runs on PostgreSQL 17 alone, where it is a no-op. Off 17 it does not run, it is not a
member of the per-major axis set, so it is absent from the "did not compare" lines, and the flag line
tells the host that the other axes ran normally. The privilege trial also swallows every error rather
than only `22023`, so a name dropped for any other reason is a privilege layer one never asks about.

22. **Confirmed, not blocking.** Every PostgreSQL major except 17 refuses the boot unless the host
sets a configuration field that did not exist at `42441a6`. The refusal is correct on its own terms
and names its flag, and 16 and 15 are the two most widely deployed majors. It is recorded because the
host that meets findings 1, 3 and 22 in sequence meets three refusals before it learns the fourth is
unflaggable.

23. **Confirmed as a divergence in the code, not judged as a defect, needs an engine.** The verdict
is split because this gate's vocabulary has no word for an unjudged finding, which is worth noticing
in a bundle that elsewhere insists a panel result has three states and that collapsing them to two
lies in the dangerous direction. Every schema-qualified name in ISO-15's and ISO-17's statements
is resolved as an unquoted identifier, through `regnamespace` and `to_regclass`, while sol admits
mixed-case schema and relation names and quotes them everywhere else. If PostgreSQL downcases them as
expected, layer one aborts on a raw `3F000` and ISO-17 reports a declared relation as missing, which
is a warning, while ISO-05 reports the same relation fully protected. The four statements that settle
it are in the lens report; the admitted character class and the absence of any case folding in the
package are measured.

24. **Confirmed, not blocking.** F87's lease is never taken on the one host its divergence was written
for. The lease moved from `connect()` to `bindTenantScope` because `request.tenant()` mints a scope no
door unwinds on a route group with no guard middleware, and the consequence is that on exactly that
host no lease is taken at all, so the connection is an eligible eviction victim during a live request.
Measured against the real driver and the real binder, with the guarded path as the control.

25. **Confirmed, not blocking.** A host or satellite carrying its own isolation driver stops booting,
because the contract version went from 2 to 5 and the registry throws rather than warns, with no flag,
and then holds even a current claim against two new assertions. The refusal is correct on its own
terms and the host class is narrow.

26. **Confirmed, not blocking.** A host that adopts `registerModel` to escape finding 3 gets a 500 on
every existing unscoped backoffice read, which is the invariant working as designed. It is recorded
because it completes a pincer: the host that avoids finding 3 by registering its models buys this
instead, and no document describes either as a migration step.

27. **Refuted as a regression, confirmed as still open.** The assigned-side lens argued that SCP-05
made a host less safe by creating an attributed, authorised-looking audit trail an attacker controls.
The forgeable half is real, but an adversary who can run in-process code already reads the whole fleet
with no session in existence, through `tenancy.run`, which was equally true at `42441a6`. The host is
not worse off and the trail is real against every lesser adversary. The decision of 2026-09-18 already
measured that the mint was never the route; what these waves add is machinery whose wording points a
reader away from the hole rather than at it.

**What the lenses retracted, which is the section that saves fixes.** Twenty-two arguments were built
and then killed by measurement, and four of them would have cost real work. `ActiveTenantScope` losing
`structuredClone` reaches no host, because nothing clones it and a host that did would get a loud
`DataCloneError`. The grant intersection handles empty, superset, duplicate and mis-cased answers
fail-closed. `paginate` does not escape the session gate, because the `clone` wrapper works and was
measured working. `isolation.deploymentNodes: 0` does not divide by zero, because an earlier
installer's bounds check enforces a minimum of 1. And one lens caught itself manufacturing a false
positive: its Python heredoc rewrote a whole file from LF to CRLF, the campaign gate went red on a
line its edit never touched, and it nearly reported that as the gate catching its bypass, which would
have been a confident wrong finding in the direction that says this repository is safer than it is.
That is the control-byte class `CLAUDE.md` warns about, found by a lens inside the round that exists
to find it.

## What this record corrects in a committed document

`CLAUDE.md` says the two platform mints, `session.readTransaction` and
`session.unattributedTransaction`, "are not here and four documents say so", and that the two recorded
limit tests in `scoped_transaction.spec.ts` stay green here and go red in wave 4. They landed in
`036983a`: the methods are at `src/scope/platform_session.ts:360` and `:374` and the interface
publishes both. One lens built an argument on that paragraph and had to retract it, which is the cost
of a stale sentence in the file every session reads first.

## What this wave still owes

The seven `spec` anchors of the fault-injection tier, all of them wave 4's and all of them in
`anchor-debt.json`, measured on 2026-11-04 against 33 debt rows in total. Everything they would
witness is a property of PostgreSQL and this tree has no PostgreSQL, which is also why findings 13
and 23 above are not fully judged. The expensive half of the campaign register, a gate that runs a
campaign to completion rather than its dry run, is not scheduled and nothing watches what a dry run
cannot see. ISO-16 and ISO-17 have no `derivation` anchor for their boot read, and giving them one
edits an invariant body and owes its own round. ABI-05 owes the retirement horizon its gate suggests
and does not impose. ISO-09 and ISO-10 have no `Anchors` field. The 26 `partial` rows of
`DEMAND-COVERAGE.md` are still rows that read as covered while no gate can tell whether the invariant
answers the demand. And wave 3 still owes a narrative record.

Above all of those it owes the twenty blocking findings of the round, which are not fixed here.
