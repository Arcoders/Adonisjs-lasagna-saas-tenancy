# Decisions 16 and 17, 2026-09-18: what the engine checks with no policy, and the half of it that is takeable

`06-isolation.md` section 7's decisions 16 and 17 were opened and left open on the same day, by the
closing round of `DECISION-2026-09-18-mint-and-read.md`, each with its reason written down. Decision
17's reason was that it is larger than the pass that found it and that discipline rule 14 forbids
landing a mechanism of that size inside a closing round. Decision 16's was that no host had written the
entry it is about, and that a test invented before its cases is the hardwiring `00-foundation.md`
forbids. This is the pass those two reasons asked for, and its first job was to decide whether either
reason still holds.

Eight probes, 187 assertions, all green, sit in `_evidence/decision-17-2026-09-18/`. The defect of
decision 17 had never been measured in this bundle: the closing round that found it ran its own scripts
and committed none, so section B below is the first evidence of it here.

**It is not a record of a construct taken as proposed.** The pass proposed a rule with two halves, its
panel of five lenses broke the larger half in three independent places, and what is taken is the
smaller half with three restrictions the panel measured. The record keeps the proposal, the breakage
and the price in that order, because a reader who sees only the surviving clause learns nothing about
why the others are not there.

## A. The verdict

1. **Decision 17 is decided in its reference half, which is ISO-17, and declined in its uniqueness
   half, which becomes section 7's decision 18.** On a per-tenant shared-plane relation whose tenant
   column is `NOT NULL`, a foreign key to another such relation carries the tenant column on both sides
   at the same position, and no referential action on such a key writes that column.
2. **Decision 16 is decided, by refusing the recommendation it carried.** The test for a declared
   definer function is the attribute half of ISO-15's role test applied to `pg_proc.proowner` and not
   the whole of it, and the subject widens from the functions a host declares to the ones a relation
   carries.
3. **The defect is real, and narrower than the record that opened it said.** Two corrections, both
   measured: the engine redacts the key value from the error whenever row security applies to the
   caller, so what leaks per probe is one bit and not another tenant's value; and the row the cascade
   destroys always belongs to whoever planted the crossing reference.
4. **And it is wider in one place nobody had looked.** Where a per-tenant relation's surrogate primary
   key is guessable, `INSERT ... ON CONFLICT ... DO UPDATE ... WHERE` reads another tenant's VALUES.
   That is not closed by any key shape, it was not closed before this pass and it is not closed now;
   what changed is that the doctor says which relations are exposed to it.

## B. The defect, measured from zero

Everything in this section runs as an ordinary runtime role that is not a superuser, not `BYPASSRLS`,
not `REPLICATION` and owns nothing the policies protect [G1-A1, G1-A2], inside ONE tenant's claim, with
no platform session in existence and no role designated [G1-A4], against relations carrying this
bundle's tenant policy and `FORCE ROW LEVEL SECURITY`. The reads those policies govern behave: tenant A
sees one of its own rows and none of tenant B's three [G1-A3].

PostgreSQL applies a unique index, an exclusion constraint and a referential-integrity check with row
security bypassed. Four consequences follow for a per-tenant relation on the shared plane.

1. **One namespace for the fleet.** Tenant A cannot take a `slug` tenant B holds, `23505` [G1-B1],
   while a slug nobody holds is accepted [G1-B2], and that pair answers "does another tenant hold this
   value" one probe at a time. A still reads only its own rows throughout [G1-B4].
2. **A reference across the boundary is accepted.** A may write a row of its own whose foreign key
   names a row of B's that A cannot read [G1-C1, G1-C2], while the same write naming an id that exists
   for nobody is refused `23503` [G1-C3]: an existence oracle over another tenant's primary keys.
3. **The other tenant loses control of its own row.** After A's reference exists, B deletes every
   referencing row B can see [G1-D0] and still cannot delete its own row, `23503` [G1-D1], and the
   message names A's relation back at it [G1-D2].
4. **And under `ON DELETE CASCADE` the engine writes a row of another tenant.** B deleting its own row
   succeeds [G1-D3] and destroys a row carrying tenant A [G1-D4], inside B's claim, with no session, no
   grant and no designated connection.

**Two corrections to the record that opened this decision, and the first narrows it.** The key value is
REDACTED from the error whenever row security applies to the caller [G1-B3], and the identical
violation on a relation with no row security prints it [G1-B3b]. So what leaks per probe is one bit,
existence, and not another tenant's value; any argument about this defect that quotes a leaked value is
wrong. **The second re-prices the fourth consequence.** With three tenants in the fixture, the row the
cascade destroys carries the tenant that PLANTED the reference and a third tenant is untouched
[G7-Z1], and a tenant cannot aim it elsewhere because it cannot write a row carrying another tenant
[G7-Z2]. So the engine does write a row of a tenant other than the one running the statement, and that
row always belongs to whoever created the crossing reference. What one tenant durably does to another
is the pin of G1-D1, a refused `DELETE`. The words "reaches a cross-tenant write" were carrying a
severity the measurement does not support, and both this record and `06-isolation.md`'s ISO-17 now say
which part is which.

**Two volume channels sit beside them and no key shape touches either.** `pg_class.reltuples` gives the
fleet-wide row count [G1-E1], which the previous record already named, and the identity sequence behind
a surrogate primary key is fleet-wide, so tenant A's own two consecutive ids count B's five inserts in
between [G1-E2]. The second is written nowhere in this design before today.

## C. What is taken

ISO-17, in `06-isolation.md`, and its two clauses are one invariant.

**The reference carries the tenant column.** `FOREIGN KEY (tenant_column, parent_id) REFERENCES parent
(tenant_column, id)`, which the parent answers with `UNIQUE (tenant_column, id)`. Measured against the
same engine that produced section B: the namespace separates [G2-F1] while still constraining inside
the tenant [G2-F1b]; the oracle closes completely, because the refusal for another tenant's row and the
refusal for a row that exists for nobody are ONE STRING [G2-F2, G2-F3]; the pin is gone [G2-F4]; the
cascade reaches only the same tenant [G2-F5, G2-F5b]; and the constraint still does its job inside one
tenant [G2-G1, G2-G2] while the policy still refuses a tenant that rewrites its own tenant column
[G2-G3] or claims another [G2-G4].

**And no referential action on such a key writes the tenant column.** This clause exists because the
first one creates the need for it, which is the finding the pass would not have reached alone: under a
single-column reference `ON DELETE SET NULL` nulls the reference and the tenant column survives
[G7-X1]; under the composite reference the same action nulls the TENANT column too [G7-X2], so a
tenant's delete of a row of its own publishes its child row to every tenant on a `shared-default`
relation [G7-X3, G7-X4]; and `ON DELETE SET DEFAULT` needs no nullable column at all and hands the row
to the tenant the column default names [G7-X5]. The repair is the engine's own column list,
`ON DELETE SET NULL (parent_id)`, PostgreSQL 15 and later [G7-X6].

**And the closing round then found that the repair disarms the check that recommends it**, which is the
worst finding of this pass and the one that most deserved a round. `ON DELETE` takes a column list and
`ON UPDATE` takes none: PostgreSQL refuses `ON UPDATE SET NULL (col)` with `0A000` [G8-BB2]. A
derivation reading the delete path's list as though it governed both answers nothing for
`ON DELETE SET NULL (parent_id) ON UPDATE SET NULL`, which is exactly what a host writes after reading
this record, and that constraint publishes a tenant's row to the fleet on an ordinary rewrite of the
parent's key [G8-BB1, G8-BB3, G8-BB4]. The two paths are now read separately [G8-BB5], the clause
covers every ISO-14 meaning rather than `shared-default` alone, because on `not-null` a
`SET DEFAULT` hands one tenant's row to the tenant the default names [G8-DD1, G8-DD2], and
`ON UPDATE CASCADE` is reported rather than refused, because it is the one write of the tenant column
that keeps a subtree consistent and no tenant can reach it [G8-EE1, G8-EE2, G8-EE3].

**Three restrictions, each measured against a host rather than reasoned.**

- **A nullable tenant column is out of scope.** There the composite key is not a tighter check but no
  check: `MATCH SIMPLE` skips a key with any null, so an unattributed child may name a parent that
  exists for nobody, and that parent may then be deleted from under it, both of which the single-column
  key refused [G7-V1 to G7-V4]. `MATCH FULL` is not the repair, because it refuses the legitimate pair
  too [G3-J3, G3-J4]. A tenant cannot reach the unchecked branch in any case, since no ISO-14 meaning
  lets a tenant write a null tenant column [G3-J5], so what is at stake there is the integrity of rows
  the platform writes and not one tenant's isolation from another.
- **A partitioned relation is out of scope on either end.** A unique constraint on a partitioned table
  must contain every partition column, so the key the reference needs is refused `0A000` on a
  partitioned parent and the reference is then refused `42830` [G7-W1 to G7-W3]; and the workaround
  that makes the key legal drops per-tenant uniqueness across partitions while still containing the
  tenant column [G7-W4]. The closing round added the other end: on a partitioned CHILD the engine
  refuses `ADD CONSTRAINT ... NOT VALID` outright, `42809`, even over clean data [G8-FF1], so the
  staged repair does not exist there and a refusal would have had no exit at all. Both are reported
  and neither is refused.
- **Uniqueness is not part of it**, which section D carries.

**The mechanism is one catalog query at boot and nothing else.** No new declaration, no configuration
field, no flag. Its subject is ISO-01's declarations closed over `pg_inherits`, deliberately not
ISO-05's set filtered by the applied backstop migration, because a host that declined row policies did
not decline referential integrity and one boolean waiving a second guarantee is what decision 13 spent
a pass undoing. It reads the runtime role's own privileges, so a key no caller can collide with is not
in the report [G6-S3, G6-S4]. Two findings refuse a boot and every other is a doctor line. One read
over two hundred relations, 799 constraints and 600 indexes costs of the order of a tenth of a second
on one warm machine [G5-T1 to G5-T3]; the design quotes the order and not the figure.

**What the shape costs, permanently, which the first version of this record did not price.** The
parent's extra `UNIQUE (tenant_column, id)` cost 42 and 49 per cent of its write path on 100,000 rows,
in the two orders the measurement was run in, and 33 per cent of the relation's total size [G8-II1,
G8-II2]. That is paid on every per-tenant relation that is the parent of a reference, forever, and it
buys an index no query uses: it exists so the reference can name it.

**The refusal is reachable, and the staged path is measured end to end.** A host whose rows already
cross cannot add the constraint at all, `23503` [G3-L2]; `NOT VALID` adds it over the same data
[G3-L3], still refuses the next crossing row [G3-L4], and the catalog says it is unvalidated so a
doctor line can read it [G3-L5]; `VALIDATE` refuses until the host repairs [G3-L6] and passes after
[G3-L7]. The `NOT VALID` step takes a `ShareRowExclusiveLock` on the PARENT as well, so tenants writing
that relation meet `55P03` while it runs [G8-II3, G8-II4], which is a second live relation the
migration does not name.

## D. What the panel broke, and why the uniqueness half is declined

The pass proposed that every uniqueness constraint on a per-tenant relation carry the tenant column.
Three of the five lenses killed it independently, and the first of the three is the one that would have
shipped.

1. **It reports sol's own audit chain on every host, and the repair it points at is refused by sol's
   other boot check.** `13-audit-worm.md`'s WRM-10 requires the uniqueness on both chain tables to be
   `UNIQUE (chain_key, seq)`, and WRM-09's boot check finds the constraint by exactly those columns.
   Reproduced here: the first derivation names the chain table [G6-S1] while the constraint WRM-09
   requires is the one present [G6-S2]. That is the `platform.connectionName` shape of the previous
   pass, one day later: a construct that makes an already-decided posture unreachable.
2. **It removes a uniqueness a host holds today.** Widening a fleet-wide key to carry a NULLABLE tenant
   column admits a second row, because a btree treats nulls as distinct, and every tenant then reads
   two rows where the product guaranteed one [G7-U1 to G7-U3]. `UNIQUE NULLS NOT DISTINCT` would repair
   it and is the construct WRM-10 refused by name for its own reason, so the cheap repair reopens a
   decided question.
3. **On the only corpus this design measures against, it has no true positives and several false
   ones whose repair is a regression.** Every per-tenant natural key in the old tree already carries the
   tenant; every fleet-wide key is deliberate, and one of them, `billing_processed_events`'s primary key
   on the provider's event id, is an idempotency key whose per-tenant version would process one provider
   event once per tenant.

What is taken instead is a line and not a rule: the derivation reports, as an inventory the doctor
prints and never as a refusal, every unique key on a per-tenant relation that a caller can collide with
and that does not carry the tenant column. Section 7's decision 18 carries the question, the three
measurements, and the recommendation for the pass that answers it, which is that the fact belongs on the
model beside `tenantNull` and `platformRead` rather than in the host's configuration.

**And the exception list this pass wrote for that rule was withdrawn by the same panel.** It was an
`isolation.tenantKeyExceptions` of the shape `isolation.runtimeRolePermitted` has. That shape is
testable because sol derives the verdict for an entry's subject; for a key there is no second
derivation sol can run, so the reason string would be the whole control, which is `01-diagnosis.md`'s R4
shape wearing the name of the construct that refuses it. Two lenses reached that independently, which
is the convergence this project treats as a diagnosis rather than an opinion.

## E. Decision 16, answered by refusing its own recommendation

The recommendation on the table was that a declared definer function be tested by "the role test ISO-15
already spells", applied to its owner. **It is refused, and the measurement is what refuses it.** That
test asks, among other things, that the subject own none of the relations in ISO-05's derived set, and
`13-audit-worm.md`'s WRM-11 requires every append function to be owned by the chain table's owner. The
recommended test therefore refuses the shape the design itself requires, and it would refuse the entry
a host writes to keep a real reporting job alive.

What separates a dangerous declared function from a safe one is one ATTRIBUTE of its owner, measured
inside a tenant's claim: owned by a `BYPASSRLS` role it hands its caller every tenant's rows [G4-O1];
owned by an ordinary role, or by the relations' own owner under `FORCE`, it hands back exactly what the
caller already had [G4-O2, G4-O3]. So the test is the attribute half applied to `pg_proc.proowner`.

**The subject was the thing that was too narrow, and the panel found it by running.** A
`SECURITY DEFINER` trigger function owned by a `BYPASSRLS` role returns another tenant's data from an
ordinary insert, and nothing declares it anywhere, because it is attached to a relation rather than
listed [G7-AA1]; the read that sees it is the join ISO-15 already makes, pointed at `pg_trigger.tgfoid`
[G7-AA2]. ISO-15's axis 4 gains those functions. Two bounds are written beside it: the owner join reads
one function and a body is a call graph, so an ordinary owner whose function calls a bypassing one
confers the fleet while the join answers the ordinary role [G4-O4b]; and the owner is one
`ALTER FUNCTION` away at any moment [G4-O5], which is decision 14's window and not a new one.

**This pass's own probe had to be corrected before any of it counted.** The first version of G4-O2 and
G4-O3 asserted a zero with no claim set, where the policy denies everything and every function answers
zero, including one that bypasses everything. The panel's bypass lens caught it; the assertions now set
the claim and the answer changed from "reads nothing" to "reads what the caller would".

## F. What this pass found while looking for something else

- **The exempt surrogate key is not a one-bit oracle.** `INSERT ... ON CONFLICT (id) DO UPDATE ...
  WHERE <predicate over the conflicting row>` evaluates the predicate over a row the caller cannot read
  and answers `42501` or nothing, and a binary search over the same statement recovered another
  tenant's nine-character secret in full [G7-Y1 to G7-Y4]. It needs a guessable primary key and nothing
  else: no session, no grant, no reference and no unique key of this design's making. It is older than
  this pass and it is the residue that decides whether the rest of the file matters, which is why the
  doctor now reports a per-tenant relation whose surrogate key is sequential rather than random.
- **The only cascade sol itself ships that crosses tenants is outside every mechanism here.**
  `tenant_webhook_deliveries` carries `webhook_id ... REFERENCES tenant_webhooks (id) ON DELETE
  CASCADE` and no tenant column, so it cannot be declared per-tenant, is in nobody's derived set, and
  ISO-17 reports it and refuses nothing. That is section 7's decision 1, open since the first commit,
  and this pass sharpened it: it is no longer a question about a scope axis and a join, it is the repair
  for a live crossing.
- **A definer trigger function is a definer function.** Section E.
- **`pg_stats` is closed by PostgreSQL itself** where row security is active, which the bypass lens
  established with a positive control rather than by reading. Recorded because a reader of section B
  would reasonably assume the planner's statistics leak values, and on a relation carrying `ENABLE` and
  `FORCE` they do not.

## G. The honesty bound

- **On the corpus this design measures against, ISO-17 refuses nothing today, and that is a statement
  about one driver.** The old tree holds two foreign keys: one whose referencing column is the tenant
  column itself, and one on a relation with no tenant column at all. It is also `schema-pg`, where a
  tenant's relations live in a schema of their own and carry no tenant column, so this invariant has no
  subject there by construction. Under `rowscope-pg` every business relation is per-tenant and every
  reference between two of them is in scope: on a thirty-relation schema that is fifty-seven refusals
  on the first boot and twenty-nine index builds. A reader who meets only the first number prices this
  invariant at nothing, which is why both are here.
- **One machine, one major.** PostgreSQL 17.3, on a cluster created for this pass and discarded after
  it. `ON DELETE SET NULL` with a column list is PostgreSQL 15 and later, so a host on an older major
  has the vector of section C and not the repair.
- **The derivation cannot tell a key that is fleet-wide on purpose from one that forgot the tenant**,
  which is why the uniqueness half is an inventory. It also cannot prove what an expression index
  depends on, and it accepts a key that contains the tenant column without proving that the containment
  separates anything, which G7-W4 shows it does not on a partitioned relation.
- **It reads a registry and the engine reads a database.** A relation no model declared is reported and
  not refused, and until section 7's decision 1 lands that report is the whole of what this design does
  about the one crossing it ships.
- **Nothing here is code.** The boot read, its refusals, the doctor's lines and the check-suite scan are
  design; what was run is the engine's behaviour, the two versions of the derivation against a live
  catalog, and the fourteen planted shapes of `_evidence/decision-17-2026-09-18/engine/g6_mutants.mjs`.

## H. The closing round

**Behaviour-only closing round, 2026-09-18.** Forbidden to its lenses: specifications and tests
including the absence of one, test doubles, fixtures, comments, docblocks, documentation, naming,
wording, house voice, types, gates and their self-tests, counts, cross-references, anchors, tables, file
names, formatting, and anything about the shape of this record rather than the behaviour of a host. One
lens was given a side and told to build the strongest case that this pass left a real host worse off and
should be reverted; one ran against a live PostgreSQL 17.3 and tried to make the engine do what ISO-17
says it will not; one walked five host classes through the finished text with the credential each holds.
They raised 32 numbered findings. Three are blocking and each of the three would have shipped: a refusal
that fires inside the command that applies its own repair, a repair that disarms the check recommending
it, and a subject that omits the one driver where the crossing is live. Every finding that changed a
mechanism was reproduced in `_evidence/decision-17-2026-09-18/engine/g8_closing_round.mjs` before the
fix was written, and four were withdrawn by the lens that raised them.

1. **The boot refusal fires inside `migration:run`, which is the only documented way to apply its
repair, so the host can neither boot nor migrate.** **Confirmed** by reading the framework: the command
declares `startApp: true` and the kernel runs `app.boot()` for exactly that flag. Every sibling refusal
in this bundle ships the escape this one declined, and this is the shape that produced four of the six
blocking findings of 2026-09-17. Answered in two parts: the refusal's subject is a serving process, the
`console` environment ISO-15 already reads, so every `ace` command boots and the doctor prints the
findings where an operator can act on them; and `isolation.acknowledgeUnkeyedTenantReferences` is the
flag discipline rule 7 requires, a posture and not the per-constraint list the same round withdrew.
2. **The repair this record recommends disarms the check that recommends it.** **Confirmed** by running
it [G8-BB1 to G8-BB5]. `ON DELETE` takes a column list and `ON UPDATE` takes none, `0A000`, so a
derivation reading the delete path's list as though it governed both answers nothing for
`ON DELETE SET NULL (parent_id) ON UPDATE SET NULL`, and that constraint publishes a tenant's row to the
fleet on an ordinary rewrite of the parent's key. The two paths are now read separately.
3. **Under `rowscope-pg` the tenant plane is outside the subject entirely, which is the plane where the
row predicate is the whole wall.** **Confirmed** by running the crossing there and getting neither a
refusal nor a line. ISO-01 declares a scope only on the shared plane, so a subject read from its
declarations alone omits every tenant-plane relation on that driver. The subject now reads two sources,
the declaration on the shared plane and the driver's configured column on the tenant plane.
4. **On ISO-17's own `not-null` subject a referential action that writes the tenant column only
reported, and `ON DELETE SET DEFAULT` hands one tenant's row to another.** **Confirmed** by running it
[G8-DD1, G8-DD2]. The clause was keyed on ISO-14's meaning, which put its only reachable subject in the
population the statement excludes. It is now keyed on the shape instead: a key that carries the tenant
column and is wider than it.
5. **A partitioned CHILD has no staged repair at all**, `42809` on `ADD CONSTRAINT ... NOT VALID` even
over clean data. **Confirmed** [G8-FF1]. A refusal there had no exit, so a partitioned relation on
either end is reported and never refused.
6. **The declared relation names resolved through `search_path`, and ISO-15 empties it for its own
reads**, so the whole invariant answered silently green on a host with the defect. **Confirmed**
[G8-GG1, G8-GG2]. Names are resolved schema-qualified.
7. **`ON UPDATE CASCADE` writes the tenant column by definition and the action test did not read it.**
**Confirmed** by running it [G8-EE1 to G8-EE3]. No tenant can reach it, since rewriting a parent's
tenant column is refused by the policy, so it is reported rather than refused, and the report is what
stops a passing boot from meaning that no action writes the column.
8. **The privilege read that keeps a key out of the inventory is walked past three ways**, by a
`SECURITY DEFINER` function, which is the shape WRM-11 mandates, by an auto-updatable view, and by a
definer trigger. **Confirmed** [G8-CC1 to G8-CC6]. Bounded rather than repaired: the inventory refuses
nothing, so a line it misses is a line, and ISO-17's eighth weak place says so.
9. **The staged path was missing its last step and it is the one with the widest lock.** **Confirmed**
[G8-JJ3, G8-JJ4]: the old single-column reference is still refused after the composite one is added, and
dropping it takes `ACCESS EXCLUSIVE` on both relations.
10. **The `NOT VALID` step locks the PARENT, a second live relation the migration does not name.**
**Confirmed** [G8-II3, G8-II4]: tenants writing it meet `55P03` for its duration.
11. **The in-place index build stops the CHILD's writes as well**, because a child insert locks the
parent for its own check. **Confirmed** by the lens and written into the ordering.
12. **A cancelled concurrent build leaves an invalid index, the retry fails `42P07`, and the repair is a
`DROP INDEX` this design never mentions.** **Confirmed**, and written down.
13. **The attach step can be removed from the staged path.** **Confirmed** [G8-JJ6]: a composite
reference is accepted against a plain unique index with no constraint attached, so
`CREATE UNIQUE INDEX CONCURRENTLY` alone suffices and one exclusive lock is not paid. The only finding
of this round that made the design smaller.
14. **The line this record called the one to read first had no producer.** **Confirmed** [G8-JJ1,
G8-JJ2]: the surrogate exemption treated a sequence and a random default alike, so a per-tenant relation
keyed by `increments()`, which is what the framework's own scaffold writes, produced no finding. A
`surrogate-key-sequential` kind now produces it, on the root and not once per partition.
15. **ISO-15's widened definer subject would refuse an ordinary audit trigger with no exit.**
**Confirmed**: such a function's owner is commonly the role that ran the migration, and the only repair
is an ownership change that often destroys the reason it is definer. It reports rather than refusing.
16. **The same pass wrote two different subjects for the same question**, ISO-17 reading ISO-01's
declarations and ISO-15's widening reading ISO-05's filtered set, so a host that declined the backstop
kept every refusal and lost the new protection. **Confirmed** by reading the two texts side by side, and
they are now one rule.
17. **A declared column the relation does not carry downgraded a refusal to a report.** **Confirmed**
[G8-HH4]. It is its own finding now, and the derivation fails closed on it.
18. **The refusal named the same constraint once per partition plus once for the root.** **Confirmed**,
and the read now takes the top-level constraint only.
19. **A partitioned relation's primary key produced one inventory line per partition, growing by one a
day on a daily-partitioned relation.** **Confirmed** [G8-HH1]. The surrogate test counts the partition
columns as part of the key rather than against it, because the engine requires them there.
20. **The corpus's own deliberate detach printed a line no host could ever clear.** **Confirmed**
[G8-HH2]: a reference whose whole key is the tenant column on an `unattributed` relation is that
meaning working as declared, and it is no longer a finding.
21. **The corpus's one tenant-column reference would have refused the boot of every host that ran the
billing stubs under one of the two declarations it may carry, and the repair this record names does not
repair it**, because the referencing column IS the tenant column. **Confirmed** against the version it
was run on, and **resolved** by finding 4's change: that shape is now reported on every meaning, and the
two repairs that would clear it are product decisions, breaking tenant deletion or destroying the audit
row the stub keeps on purpose.
22. **On a host that owns its own audit chain the two chain keys enter the inventory, their only
inferable repair is refused by WRM-09, and the audited role can clear the line by revoking its own write
privilege.** **Confirmed** by running all three. ISO-17's eleventh weak place and WRM-10's own paragraph
carry it.
23. **On a host that declined the backstop, ISO-17 applies in full and buys the integrity half only**,
since a plain `SELECT` there already returns every tenant's rows. **Confirmed** as a reading of the two
postures together, and stated rather than changed: the pin and the cascade are integrity and are what
that host is paying for.
24. **The first report of a stock install is four kinds over seven objects and not one names anything
the host wrote.** **Confirmed** by building the install and running the read. Two of the permanent lines
were removed by findings 19 and 20; what is left is stated in the ninth weak place rather than
suppressed, because each of them is a real fact about a real relation.
25. **A fresh install's very first report names every declared relation missing**, because the first
command a new project runs boots the application before the migrations exist. **Confirmed**, transient,
and recorded.
26. **A reference that leaves the shared plane's schema is invisible in both directions.**
**Confirmed**, and it is the tenth weak place.
27. **A bare `ON DELETE SET NULL` over a `NOT NULL` tenant column is accepted at DDL time and turns the
parent's own delete into a permanent `23502`.** **Confirmed** [G8-JJ7, G8-JJ8], and it is an argument
for the refusal rather than against it: the host learns at a boot instead of at its first tenant
deletion.
28. **The parent's extra index costs its write path and a third of its size, permanently.**
**Confirmed** [G8-II1, G8-II2], with one correction to the lens that raised it: the time moves with
cache order between runs, so only the size is quoted and the time is printed beside it.
29. **A nondeterministic collation on one side of the key and not the other makes the reference resolve
between two tenant strings that differ.** **Confirmed**, and recorded as a limit rather than a defect,
because the relation's policy reads the same column and the two tenants are already one tenant at the
engine before any key is consulted.
30. **`SET row_security = off` is permitted to the ordinary runtime role.** **Confirmed**, and it is
fail closed: every later statement against a protected relation raises `42501` rather than returning
rows. It is recorded because the setting is session scoped and survives on a pooled connection, so
request-path code that sets it takes a backend out of service for every tenant that borrows it next.
31. **Four arguments were withdrawn by the lenses that raised them**, and they are here because a round
that reports only what broke teaches half of what it learned. The corpus's billing reference does not
refuse under the declaration its own stub describes; the engine's referential-integrity triggers do not
feed ISO-15's definer read, since none of them is `SECURITY DEFINER`; a child-side write-path cost of
three hundred per cent flipped sign when the two arms were swapped and was cache order; and a
lock-queue pile-up on the parent did not reproduce, because the `NOT VALID` add queues on the child
first. **Withdrawn**, all four, by the lens that measured them.
32. **The round found no case where the composite key fails to close what section C claims it closes.**
**Refuted**, which is the finding the mechanism owed: the oracle's two refusals stay one string, a
tenant still cannot write a row carrying another tenant, the pin and the cascade stay inside one tenant,
an ordinary tenant cannot drop the index or disable the triggers or defer the constraint, `COPY` is
refused under row security, a writable CTE is not a route, and `MERGE` and `ON CONFLICT` add nothing
beyond the surrogate-key oracle this record already states.
