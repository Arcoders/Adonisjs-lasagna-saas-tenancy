# Hardening, 2026-09-17: the cross-tenant review's own debt, measured and paid

Written 2026-09-17 against commit `416d83d` of this repository, and where it points into the package sol
replaces, against the old monorepo at `C:\multitenancy-package`, commit `e861abd`. The subject is not a
new proposal. It is four concerns the user raised about `REVIEW-2026-09-16-cross-tenant.md`, the record
committed the day before, with the instruction to validate them, confirm them, and leave the design
without gaps. Three of the four were confirmed and one was confirmed with its arithmetic corrected. While
adjudicating them, two sweeps over the bundle's own honesty bounds and its own decisions found twelve more
open holes, one of them larger than anything the user named, and three decisions standing on reasons their
own records had already refuted.

The words **observed**, **read** and **decided** carry the meaning `AUDIT-2026-09-14.md` gives them.
Everything marked observed has a script and its output in `_evidence/hardening-2026-09-17/`: five probes,
186 assertions, exit 0, against the same PostgreSQL 17.3 cluster the review of 2026-09-16 used.

## A. The verdict

**All four concerns hold, the design had more wrong with it than they said, and the two largest things
found are not the two the user named.** The four, in order.

The architecture report in `design/_inputs/` carried no trace of having been adjudicated, and its only
classification line said the opposite, that it required approval before wave 2. Confirmed, with the
arithmetic corrected: "five solutions of which four were wrong" is not what the review's table says. Of
the report's five numbered solutions two are refuted, one is adopted in corrected form, one was already
decided on 2026-09-15 and was incomplete rather than wrong, and one already existed. Of 97 adjudicated
claims, 18 carry a refutation in whole or in part. The review's own headline is "wrong about half of its
solution", and collapsing already-done into wrong erases the distinction the review works hardest to keep.
Both inputs now declare their state, `design/check-inputs-adjudicated.mjs` refuses one that does not, and
the three citations that pointed at a home directory outside the repository now point at the copy in the
tree.

Decision 13, reusing the backstop's decline flag for a runtime role that owns the chain tables, was the
weakest judgement in the review and it is now re-answered rather than defended. Confirmed and wider than
stated: one boolean waived three different guarantees, the shared plane's policies, the chain tables'
integrity, and SCP-05's session ledger authorization, and the design contradicted itself about whether the
flagged host booted at all, since WRM-11's privilege check named no flag and would have refused the very
host the next sentence admitted. The posture is now measured whole: eight statements on the runtime
connection, no superuser, both readers of WRM-05's shape answering satisfied over an emptied chain, the
tamper repeatable at will, and a migration that revokes the owner's DML inert because the owner grants it
back to itself. The separate owner becomes the default and an ordering on every host, and the audit chain
gets a decline flag of its own, separate from the row policies', so one boolean no longer waives three
guarantees. Two of decision 13's three reasons are answered rather than overruled: the second, a
saturated configuration budget, argued against a dedicated flag and never against the separate owner,
which costs no top-level field at all, and the third, cost and reversibility, was measured. **This pass
answered the decision twice, and the second answer was wrong.** It first removed the flag entirely, and
its own closing round then established that the split's first step needs a credential the host class this
decision names does not have: the serving role is the only role that can create the provisioning role, on
PostgreSQL 16 and later the creator becomes a transitive member of what it creates, the grantor of that
automatic grant is the bootstrap superuser, and reassigning an existing table is refused to the
provisioning role outright. A refusal with no flag therefore left that host with no bootable posture at
all, where before this pass it booted by setting one boolean. Section I, finding 1.

ISO-15's boot read was a closed enumeration and the concern understated it. Confirmed: three capabilities
were made real against a live cluster while all eleven of its reads answered clean, and the honesty
paragraph named only two of the three. ISO-15 now carries a second layer that compares whole sets in both
directions against a set recorded per engine major, so PostgreSQL's own vocabulary growing is a refusal
rather than a silence, and ISO-16 refuses an engine major sol has not adjudicated, which is the only
mechanism available for a vocabulary the catalog does not project. The record now also says why the first
pass enumerated, which the version of 2026-09-16 did not.

The blocking defect of the review's third panel was planted by the review itself, and the lesson is that
the round which caught it was held by a habit outside this repository. Confirmed, and corrected on one
point: the review did not fail to run its mechanisms, it ran 107 assertions, and the planted sentence sat
inside a paragraph carrying real observed markers, which is why two earlier panels read past it. The
rule is now `00-foundation.md`'s discipline rules 14 and 15, `19-verification.md`'s VRF-06, and
`check-record-closing-round.mjs`, whose rule 4 read fifteen analogies inside invariant fields, went red on
six, and stayed green on nine.

**The two largest things found were not named by the user.** The first is that a platform session's mint
opens a session for its own caller, so in-process code execution on any serving host is a whole-fleet read
with an attribution the attacker chooses. It was admitted in three places in the bundle and none of them
was a control, and the sweep ranked it above decision 13 on four arguments, the decisive one being that it
falsifies the reason the design gives for preferring engine constructs: ISO-13's mechanism opened "they are
what holds against code sol does not see", and all request-path code holds the runtime connection. That
sentence is corrected, the cheap half of the fix is taken, the construct that would narrow it is
`08-scope.md` section 7's decision 10, and it is left open with its price because taking it in this pass's
own closing round is what discipline rule 14 forbids. The second is that `09-isthmus.md`'s GRD-05 carries a
dual event emission whose only stated reason its own block refutes eleven lines below, which makes it a
mechanism with no consumer in a document whose GRD-02 says a guard nobody has watched fail is not a guard.
It is withdrawn.

Net change: two invariants, ISO-16 and VRF-06, from 133 to 135; two discipline rules, 14 and 15; two new
gates, `design/check-inputs-adjudicated.mjs` with 24 self-test cases and
`design/sol-build/check-record-closing-round.mjs` with 26; one new ledger,
`invariant-bodies.hash.json`, pinning all 135 blocks; one invariant restated whole, ISO-15; one carve-out
deleted, WRM-11's; one mechanism withdrawn, GRD-05's dual emission; one boot branch rewritten as a total
read with an empty subject, ISO-05's; three new acknowledgement flags, all inside the `isolation` block
and so none of them a top-level field; one new console command, `sol:audit:harden`; one decision
re-answered twice, `06-isolation.md`'s 13; three decisions added and left open, `06-isolation.md`'s 14
and 15 and `08-scope.md`'s 10; dated corrections in thirteen documents and in both files of
`design/_inputs/`; seven analogy disclosures; five evidence probes with 186 assertions; and one
behaviour-only closing round with 23 findings, six blocking, every one confirmed and applied. The demand
split is unchanged at 37 closed, 27 partial, 0 open and 4 declined.

## B. What was run

`_evidence/hardening-2026-09-17/engine/`, five probes against a throwaway PostgreSQL 17.3 cluster, each in
its own database and with its own roles, each dropping them at the start and again at the end and asserting
its own residue is empty. 186 assertions, exit 0 on every one. The runtime role in every probe is
`NOSUPERUSER NOBYPASSRLS NOREPLICATION`, and every probe's first assertion proves it, because a claim about
a bypass observed as a superuser proves nothing.

| Probe | What it establishes | Result |
|---|---|---|
| `e1_iso15_allowlist` | Whether ISO-15's denylist is detectably weaker than a permitted form, and whether a boot can notice PostgreSQL's vocabulary growing. Three capabilities made real with every one of ISO-15's eleven reads clean: a new role carrying a real capability, an `EXECUTE` grant on `pg_read_file` with no membership anywhere, and a `SECURITY DEFINER` function owned by a bypassing role in a schema ISO-06 does not read. The column-set comparison of a role-attribute catalog, in both directions. The cost of the `PUBLIC` comparison read, measured | 40 assertions |
| `e2_chain_owner` | WRM-11's carve-out reproduced in eight statements with no superuser, both readers satisfied afterwards, the tamper repeatable, the owner's revoke inert, and the confidentiality loss the carve-out did not name. The same six operations refused under a separate owner, fifteen further attacks refused, the chain still chaining, and the whole split provisioned by a role that is not a superuser | 62 assertions |
| `e3_open_attenuation` | That SCP-05's open function refuses nobody, that its principal and its grant are unconstrained strings at the engine, that nothing inside it can tell its callers apart, what a roster of provisioned principals closes and what it does not, and that a secret the mint must present is refuted in five steps | 44 assertions |
| `e4_adversary` | A fixture satisfying all three proposed hardenings, and then nine attacks against it. Eight blocked and reported as blocked with the reason: a temporary-schema shadow, a loopback through `postgres_fdw`, `COPY FROM PROGRAM`, `SET ROLE`, a runtime-owned definer function, an event trigger, `ALTER DEFAULT PRIVILEGES`, and recursion through the definer functions. One succeeded | 20 assertions |
| `e5_pinned_and_always` | The predefined-role axis, and whether an immutability trigger fires in a replica session. Two of this pass's own proposals refuted by running them | 20 assertions |

**Two of this pass's own proposals were refuted by running them, and that is the pass's own application of
the rule it wrote.** The first: the permitted form's predefined-role axis was designed to read the
dependency catalog for `deptype = 'p'`, which is the semantic read and needs no constant. PostgreSQL 14
removed the pinned-dependency rows, so on 17.3 there is not one such row in either `pg_shdepend` or
`pg_depend` and that read answers the empty set [E5-T1]. The axis is the OID threshold instead, which is a C
constant with no catalog projection, and that is the measured reason ISO-16 exists rather than a sentence
inside ISO-15. The second: the first version of that same read joined `pg_authid`, and a non-superuser
cannot read `pg_authid`'s rows, so the read went red with `42501` on its first run; the column set is
readable from `pg_attribute` while the values are not, which is E5-T9 and is now part of ISO-15's first
axis. Had either been written from the proposal rather than run, the design would carry a boot read that
cannot run.

## C. The four concerns, adjudicated

### C.1 The report nobody was told had been answered

**Confirmed, corrected.** Read: `design/_inputs/cross-tenant-analytics-y-tres-planos.md:5` classifies
itself as requiring approval before wave 2, and nothing in the file, and nothing in the directory, named
the record that adjudicated it. The link ran one way: `REVIEW-2026-09-16-cross-tenant.md:8` names the
report and says it adjudicates every claim, and the report named nothing. No gate under `design/` opened a
file in `design/_inputs/`, and the one gate that mentions the directory puts it in `SKIP_DIRS`.

Counted: sections C.1 to C.5 of the review adjudicate 97 rows, 6 in C.1, 31 in C.2, 24 in C.3, 19 in C.4
and 17 in C.5, and section C.6's 17 further rows each point back into those five rather than carrying a
verdict of their own. By kind: 23 confirmed outright, 3 confirmed with a non-refuting qualifier, 32
confirmed and corrected, 6 already decided, 13 refuted, 8 decided, 2 not adopted, 5 mixed and 5 outside
the declared vocabulary. So 18 of 97 carry a refutation in whole or in part and 7 describe a design that
had already changed.

The user's framing, four of five solutions wrong, is defensible only as "four of five not adopted as
written", and it collapses refuted into already-done. The report's own list at its lines 816 to 822 is
adjudicated in one row of the review, at its line 280: the session is adopted as corrected, the fourth
plane and the three query scopes are refuted, the backstop by default was already decided, and the
satellite exists.

The second input is worse off and was not part of the concern. `design/_inputs/el-core-tienes-estas-playful-nest.md`
has no adjudication anywhere, and the three documents that engage with a claim of it,
`design/core-readiness/HANDOFF.md:147`, `02-boundary.md:64` and `_evidence/MEASUREMENTS.md:110`, all cited
it at `~/.claude/plans/`, outside the repository, where no gate can follow and a rename is invisible. The
one instruction the tree gives about it, at `HANDOFF.md:147`, is to read it before acting on anything
above, written by a document that says in the same section that it never read it.

**Applied.** The report carries an `> **Adjudicated.**` block in its first twelve lines, naming the record
and its sections, giving the review's arithmetic rather than the user's, and naming the five sections that
must not be implemented as written. The second input carries an `> **Not adjudicated.**` block that names
the three documents which engage with it. The three citations now name the copy in the tree.
`design/check-inputs-adjudicated.mjs` is the mechanism: six rules, the subject derived from
`readdirSync('design/_inputs')` so a file dropped in the directory fails on arrival rather than being
unnoticed, two legal states and no third, the pointer resolved against the filesystem, a named section
required to exist, the record required to answer back by naming the input's own path, and a home-directory
citation of an input that exists in the tree refused. Its rule on the declared null was rewritten once
during this pass: the first version refused a null whenever the tree cited the input, and it fired on
exactly the second input, which taught the distinction. Citing an input is not ruling on it, so the rule
now requires the null to name the documents that engage with it, which makes the honest null cheap and not
free.

**What the gate cannot tell**, in its own docblock: a real pointer from a fabricated one, for the same
reason `check-isthmus-pillar.mjs` cannot tell a copied registry row from an invented one. Both ends are
text a writer controls. It also cannot tell a partial adjudication from a complete one, cannot see that an
input was edited after it was adjudicated, and cannot tell an honest null from a verdict somebody is
avoiding.

### C.2 Decision 13, and the flag that waived three guarantees

**Confirmed, and wider than the concern stated.** The concern was that on a host which declines the
backstop and connects as a role owning the chain tables, the audit trail has no integrity guarantee and the
doctor only says so. Three things were found beyond it.

**One boolean waived three guarantees.** The SCP-05 session ledger and its closures are in ISO-15's
subject, and their facts were routed to the same shared-plane flag, so the flagged host also lost the
ledger's protection: the runtime role inserts directly into it, which is a self-minted session with any
principal, any grants and any horizon, reading every tenant. That is the review's own K9 escalation by
another route.

**The design contradicted itself about whether that host boots.** WRM-11's privilege boot check named no
flag and would have refused a host whose runtime role holds a write privilege on a chain table, and the
owner holds `INSERT` at minimum because the append function runs as it. So the check refused the host the
carve-out three lines below admitted, and no document said which.

**The carve-out was wider than it said.** On that host the owner-scoped `FOR SELECT` policy the third panel
added so the append function can read its chain's tail is the runtime role's own policy, so inside one
tenant's claim the runtime role reads every tenant's chain rows and the platform rows as well [E2-H0c].
The carve-out claimed an integrity loss and never named the confidentiality loss beside it.

**The posture, measured.** Eight statements on the runtime connection, no superuser anywhere: disable the
triggers, turn `FORCE` off, rewrite a row, delete a row, truncate, drop a policy, restore all six, and both
readers of WRM-05's shape answer satisfied over an emptied chain [E2-H1 to E2-H8]. Repeatable at will
[E2-H10]. A migration that revokes the owner's DML is not a control, because the owner revokes from itself
and grants it straight back [E2-H9].

**The split, measured.** A provisioning role that is not a superuser, carrying `CREATEROLE` and `CREATE` on
the database, does every step [E2-P1 to E2-P13], and it cannot create a superuser or a `BYPASSRLS` role
[E2-P12]. Under the split each of the six operations is refused with `42501` and its own message [E2-S1 to
E2-S6], fifteen further attacks are refused [E2-X1 to E2-X16], the chain still numbers 1 then 2 through the
owner tail read, the runtime role still reads only its own tenant and reads nothing with no claim [E2-C1,
E2-C2, E2-C3], and the boot read that decides it is one column of a query ISO-15 already issues [E2-B5a,
E2-B5b]. On PostgreSQL 16 and later the creator of a role becomes a member of it with admin option and
neither inherit nor set, so the provisioning role grants itself `SET` to act as the owner with no superuser
[E2-P2, E2-P3]; that membership belongs to the provisioning role and never to a serving one, so ISO-15's
membership read is unaffected.

**Applied.** ISO-15's flag routing splits: a fact about the shared plane's policies names that plane's
decline flag, and a fact about the ownership of `IMMUTABLE_TABLES`, the ledger or its closures names no
flag and refuses. WRM-11's carve-out and the doctor's `no guard` line are deleted, WRM-11's boot check
gains its ownership half, its fail posture says "with no flag to name", decision 13 is re-answered with all
three of its reasons addressed, `20-execution.md` gains ordering 12, and the review's section F item 11 and
its honesty bound carry the supersession, which is where a reader of the seventeen decisions lands and
where the third panel's correction had never reached.

**What it costs.** Every host built the way the old tree builds one, and both reference applications, must
split the provisioning role from the serving role before sol's first migration, and cannot declare their
way past it afterwards. The escape hatch is removed on purpose: today such a host boots by setting one
boolean.

### C.3 ISO-15, enumeration and the permitted form

**Confirmed, and the concern understated it in three ways.** Read: the read is a denylist on every axis,
three hand-named boolean columns, three hand-named operating-system roles by `rolname IN (...)`, and five
hand-named table privileges. The review states the weakness twice and gives no reason for the choice
anywhere in the bundle.

**Three capabilities were made real while every one of the eleven reads answered clean.** A role created
for the purpose, standing in for a predefined role a future PostgreSQL adds, carrying a real capability
[E1-2b, E1-2c]. An `EXECUTE` grant on `pg_read_file` made directly, with no role membership anywhere, which
reads a server file [E1-3d, E1-3e]; **this one is named by nothing in the review, and the membership reads
are structurally incapable of seeing it, because there is no membership**. And a `SECURITY DEFINER` function
owned by a `BYPASSRLS` role in a schema ISO-06 does not read, executable by the runtime role because
PostgreSQL grants `EXECUTE` on a new function to `PUBLIC`, which reads every tenant past `FORCE` [E1-4b,
E1-4c].

**A boot can notice the vocabulary growing, but only half of it, and the two halves are not
interchangeable.** The column set of a role-attribute catalog is itself a catalog read, so a comparison
against a recorded set names an attribute PostgreSQL added [E1-1e], stays silent when the sets agree
[E1-1f], and reports a recorded column that has vanished [E1-1g]. A **predefined role** adds no column, so
that comparison cannot see one; only the membership read can [E1-2d]. Neither substitutes for the other.

**The definer axis cannot be a predicate over owners.** The same construct owned by the relations' own
unprivileged owner reads zero rows, because `FORCE` binds that owner too, so no filter over owner
attributes separates the bypass from the safe helper and both appear in the read together [E1-4e, E1-4f].
It has to be a recorded allowlist of signatures, identified by more than a name, because `CREATE OR
REPLACE FUNCTION` keeps the name, the owner and the signature and changes the body.

**Applied.** ISO-15 keeps its eleven privileged facts, widens the definer read from two schemas to every
schema, and gains a second layer of six axes compared as whole sets in both directions against a set
recorded per engine major. `isolation.runtimeRolePermitted` is the host's declared exception, where the
host's word admits the entry and sol derives the verdict for what was declared, so nothing unadjudicated
passes and nothing adjudicated passes on assertion alone. ISO-16 is the version pin, for the two
vocabularies the catalog does not project: the pinned-role boundary, which is a C constant, and privilege
names, which have no catalog row. `16-health-doctor.md`'s HLT-04 derivation now reaches an `acknowledge`
key inside the `isolation` block, so a flag can live beside its subject without leaving the doctor's
report, and `11-config-boot.md` records that the field budget is a ratchet against sprawl and not an
argument about whether a guarantee exists.

**What it costs, and it is the honest weak half.** The permitted form refuses postures the denylist admits,
and three of them are legitimate: a runtime role that is a member of an application group role, which is
how many hosts manage grants; every managed provider, whose catalog grants differ from a fresh cluster's,
so the fifth axis refuses every managed host until a baseline exists, which is section 7's decision 15; and
a routine `CREATE EXTENSION`, which adds `pg_proc` rows and grants and refuses the next boot. That last is
the expensive one and it is the one to be honest about, because a gate that reddens after routine work is a
gate somebody silences. The membership axis over-reports too, measured: a grant made `WITH INHERIT FALSE,
SET FALSE` reaches no capability and is named anyway [E1-2f].

**And the bound that is not a hedge.** Against a party who can write the catalog this invariant proves
nothing, and nothing in sol can, because sol runs inside the cluster it is reading. The statement now names
who is not bound, what is still bound and where the residual window is, all three falsifiable.

### C.4 The defect the review planted, and the round that caught it

**Confirmed, corrected on one point.** No document in the bundle required, or mentioned, a behaviour-only
closing round, and the rule existed only as a habit in a file outside this repository. The correction: the
review did not simply fail to run its mechanism. It ran 107 assertions, and the sentence that planted the
defect sat inside a Statement paragraph carrying explicit observed citations to that run, tied to a
construct the run had observed by the words "a definer function of the same shape". That is why two
adversarial rounds over the same text read past it, and it is why the second rule matters as much as the
first.

**Generalised.** A mechanism described by analogy inherits the credibility of what it is compared to and
none of its evidence, and the import is invisible because the surrounding paragraph carries real markers.
Run against the tree, the scan for the five spellings discipline rule 15 names read fifteen analogies
inside invariant Statement, Mechanism and Altitude fields and found six that named neither an address nor
an absence of evidence, in ISO-10, LIF-07, WRM-11, MTR-04, TST-01 and TST-06. All six now name one. The
disclosure is required in the analogy's **own sentence** and not anywhere in the field, and that is the
rule's whole precision: a Mechanism of two hundred words almost always carries an observed marker
somewhere, and the sentence that leans on the analogy is exactly the one that was never run.

**Applied.** Discipline rules 14 and 15 in `00-foundation.md`, because that is the only file anybody is
instructed to read before writing anything. VRF-06 in `19-verification.md`, because a discipline rule has
no Fail posture and no Guard field and therefore no gate can point at it, while an invariant has seven
fields a generator checks and an address a demand row can cite. And
`design/sol-build/check-record-closing-round.mjs`, whose exemption list is `invariant-debt.json`'s
construct: the one record written before the rule existed is named there with its reason, the list can
only shrink, and a record that acquires a round loses its entry, so skipping the round for a new record is
an edit to the gate that a reviewer sees.

**What the gate cannot tell**, in its own docblock and in VRF-06's weak field: a real round from a
fabricated one, because a panel sits outside this tree and leaves no artefact a script can authenticate.
It forces a shape and never a fact. It also cannot tell whether a round declared behaviour-only was
behaviour-only in substance, whether a finding was reproduced before its fix was written, which is the
half of rule 14 that carries the most weight and has no mechanism at all, or whether an analogy it lets
through is sound rather than merely disclosed. And the phrase list is closed while the class of analogy is
not.

## D. What the concerns did not name

Two sweeps ran beside the four concerns, one over every honesty bound in the bundle and one over every
decision whose reason a later pass corrected. The first judged 252 candidate statements and reported 12 as
real open holes, meaning a concrete sequence of events in which a host running the built system is bitten,
as opposed to a bounded measurement caveat. The second read 208 and reported 3.

1. **The mint opens a session for its own caller, and this is the largest hole in the design.** Ranked
   above decision 13 on four arguments. Population: decision 13 bites the intersection of two declared
   conditions, and this bites every host that did everything right. Value at risk: every row of every
   per-tenant shared-plane relation that does not declare `platformRead: { denied }`, the chain tables
   included under `audit:read`, against the tamper-evidence of one log. And the argument that settles it,
   that it falsifies the bundle's own reason for preferring the mechanism it chose, since ISO-13's
   Mechanism opened "they are what holds against code sol does not see" and all request-path code holds
   the runtime connection. Measured [E3-R1b, E3-R1c, E3-R3, E3-D4] and attacked [E4-ATK1]: the adversary's
   fixture satisfied all three proposed hardenings, booted green, and read both tenants by opening a
   session as a provisioned principal whose id is not a secret. **Applied**: ISO-13's sentence is
   corrected, the mint stamps five engine-asserted columns and reads a roster the runtime role cannot
   write, and the roster is recorded as buying a closed principal and grant vocabulary and nothing about
   confidentiality. **Not applied**: the third connection, `08-scope.md` section 7's decision 10.
2. **The append function trusts its tenant argument, so a forged audit row chains and verifies.** The row
   cannot then be changed or removed, which is the property WRM-11 delivers, and the same permanence is
   what makes the forgery unfalsifiable. Applied: the stamping, which makes provenance engine-asserted.
   Not applied and recorded: the function reading the transaction's claims instead of its argument, which
   forbids one of the three appends WRM-11 admits and reorders wave 8; and a signature over a key the
   runtime role cannot read, which is a key-management design.
3. **A definer function in any schema but the two ISO-06 reads was an owner escalation the boot never
   named.** Closed, in the same query, as the widening of ISO-15's layer one. It was the cheapest closure
   on the list and it was observed as a live bypass [E1-4b].
4. **ISO-15 reads at boot only.** The reporting half is applied, a scheduled re-read emitting a registered
   guard on every doctor run. The refusing half is `06-isolation.md` section 7's decision 14, left open
   because a process that exits when a DBA grants a role is an availability property nobody here has asked
   an operator about.
5. **An immutability trigger does not fire in a replica session.** Closed by one keyword. `ENABLE ALWAYS`
   gives `tgenabled` the value `A`, which the catalog distinguishes and which fires regardless of
   `session_replication_role`, and the boot asserts it rather than reporting it [E5-G1 to E5-G7]. The
   route that stays open is the trigger function's body, replaced by its owner while every projection
   still reads `A` [E5-G8]; a digest of the function's definition is what sees that, and it is tamper
   evidence and not prevention [E5-G9].
6. **WRM-05's reader had no consumer a host cannot decline.** Closed: the boot reads `tgenabled` and the
   digest in the query WRM-11 already issues, which is discipline rule 4 applied to a fact the boot was
   one column away from.
7. **GRD-05's dual event emission has no consumer.** The only reason ever given for it, a host subscribed
   to the legacy spelling, is refuted eleven lines below it in its own block, and the measurement was
   re-run for this pass: over the old monorepo the legacy name appears in the registry and in one chaos
   spec and in no production dispatch site. Withdrawn, with the alias table, the `pins:` spec and the
   wave-8 item, in five places.
8. **ISO-05's empty-set boot failure was re-scoped on a premise the review then measured false, and kept
   on a replacement reason naming a host the check cannot see.** The branch requires the plane's migration
   to be applied, and the host the reason names has not applied it and is governed by the opposite rule
   eleven lines earlier. Withdrawn, and the bullet that still credited the removed control as the one
   thing a published-library host gets is corrected.
9. **Decision 13's correction had not reached the places a reader consults.** The review's section F item
   11 carried the decision unqualified while `06-isolation.md` carried its correction. Corrected in both
   the item and the honesty bound.

Four more the sweep reported and this pass did not take, each recorded here so the next pass starts from
the sweep rather than from nothing: a host's own per-tenant shared-plane relation is protected only if its
model is imported at boot, and no scan reaches a host that consumes a published sol; the erasure verdict
`complete` means complete over the participants that declared themselves, which is the bundle's own R6
shape surviving in its own top-level verdict; at least eleven scan-based mechanisms are scoped to sol's
workspace while the deployment question is undecided; and a remote WORM anchor sink can answer `accepted`
with a fabricated reference that nothing reconciles.

## E. What was applied

| Document | Change |
|---|---|
| `06-isolation.md` | **ISO-15 restated whole** in the permitted form, with layer one's definer read widened to every schema, layer two's six axes, the host's declared exceptions and the flag's split; **ISO-16 added**; ISO-13's Mechanism corrected on the reach of an engine construct and its first weak place measured and priced; ISO-05's re-scoping withdrawn and the published-library bullet corrected; ISO-10's analogy disclosed; decision 13 re-answered, decisions 14 and 15 added |
| `13-audit-worm.md` | WRM-11's carve-out deleted, its boot check given its ownership half, its fail posture given "no flag to name", its first weak place priced and the stamping applied, its mutants and guard extended; WRM-05 extended with `ENABLE ALWAYS`, the digest and the boot consumer; WRM-11's analogy disclosed |
| `08-scope.md` | SCP-05's third weak place measured, the stamping and the roster applied, the refute-rather-than-drop choice argued from its measurement; decision 10 added and left open |
| `09-isthmus.md` | GRD-05's alias table and dual dispatch withdrawn in five places, with the refutation that was already in the block |
| `16-health-doctor.md` | HLT-04's `no guard` line withdrawn, its flag derivation widened to the `isolation` block, and the scheduled re-read's guard added |
| `11-config-boot.md` | The two `isolation` members, and the correction of this bullet's own reasoning about the field budget |
| `19-verification.md` | **VRF-06 added** |
| `00-foundation.md` | **Discipline rules 14 and 15 added** |
| `20-execution.md` | Ordering 12 added; the wave-8 dual-emission item corrected |
| `07-lifecycle.md`, `14-metering.md`, `18-testing.md` | Four analogy disclosures, in LIF-07, MTR-04, TST-01 and TST-06 |
| `02-boundary.md`, `core-readiness/HANDOFF.md`, `_evidence/MEASUREMENTS.md` | The three external citations repointed at the copy in the tree |
| `design/_inputs/` | Both inputs given their declared state |
| `REVIEW-2026-09-16-cross-tenant.md` | Round 3 restated in the declared shape with a verdict per finding; section F item 11 superseded; two honesty bullets answered |
| New | `design/check-inputs-adjudicated.mjs`, `design/sol-build/check-record-closing-round.mjs`, `design/sol-build/invariant-bodies.hash.json`, `_evidence/hardening-2026-09-17/` |
| Generated | `INVARIANTS.md` and `DEMAND-COVERAGE.md`, by their generators and not by hand |

**What the closing round then changed, on top of the table above.** ISO-15 gains the transitive-membership
paragraph and its flag, and its declared exceptions test what a role confers rather than where its OID
sits; ISO-16 gains the branch for a major it admits and derives its privilege vocabulary by trial; ISO-05's
withdrawal is written as a total read with an empty subject; decision 13 is re-answered a second time and
`20-execution.md`'s ordering 12 carries the bootstrap and the command; WRM-05 reads a trigger's shape
rather than its enablement and reports the function's digest rather than refusing on it, with
`sol:audit:harden` as the artefact and a flag while a host has not run it; WRM-11 and SCP-05 lose two
stamped columns and gain the reach the four that remain have; SCP-05's roster is seeded and narrows rather
than refusing; `11-config-boot.md` and `16-health-doctor.md` carry the three new `isolation` flags and the
not-compared lines; `22-manifest.md`'s MFT-08 discloses the analogy the first version of the scan let
through; and both gates are rewritten, with `invariant-bodies.hash.json` added, for the two blocking
findings against them.

## F. Decisions taken

Every decision below was taken on 2026-09-17 by the orchestrator under the user's instruction to validate
the four concerns, confirm them and leave the design without gaps. Each is reversible, and each document
that records one keeps the alternative beside it.

1. **The chain owner** (`06-isolation.md` decision 13, re-answered twice): the separate owner as the
   default and an ordering, the audit chain's ownership behind its own decline flag rather than the row
   policies', and the bootstrap a host must arrange written where the host meets it. The reading this
   pass took first and withdrew, a refusal with no flag, is recorded in the decision rather than in a
   footnote, because withdrawing it is the more useful fact: a refusal is stronger than a flag only where
   the posture it demands is reachable.
2. **The permitted form** (ISO-15): layer two is added beside layer one rather than replacing it, because
   the eleven privileged facts are cheap, are already observed, and name a bypass by the name an operator
   would recognise, while the set comparisons name a drift.
3. **The version pin** (ISO-16, new): a vocabulary with no catalog projection refuses an unadjudicated
   major under its own flag, and not under the shared plane's, because a host upgrading PostgreSQL has not
   declined its backstop.
4. **The host's exceptions** (`isolation.runtimeRolePermitted`): the host's word admits the entry and sol
   derives the verdict for its subject. The alternative, taking the host's word for the capability, is
   what makes an allowlist grow without review.
5. **The flag's home** (`16-health-doctor.md`'s HLT-04): the doctor's derivation follows the flags into the
   `isolation` block rather than the flags being pushed to the top level to reach the doctor.
6. **The roster records both sets rather than dropping a grant or refusing a session**
   (`08-scope.md`'s SCP-05). Dropping was refused on measurement, because it surfaces over an empty
   relation as the number zero with no error, which is the shape this bundle exists to remove. Refusing
   the whole session was this pass's first answer and its closing round refused that too: an operator
   asking for one grant more than their roster row carries got nothing rather than what they held. The
   session opens with the intersection and the row carries what was asked and what was granted.
7. **The mint stays where it is, for now** (`08-scope.md` decision 10, left open): the construct that
   narrows the largest hole in the design changes the configuration surface and two satellites' deployment,
   and discipline rule 14 forbids landing it in this pass's own closing round.
8. **The dual emission is withdrawn** (`09-isthmus.md`'s GRD-05): the rename stands on the derivation, and
   the carry stands on nothing.
9. **The re-scoping is withdrawn** (ISO-05): a boot branch kept for a host the branch cannot see is the
   reachability failure discipline rule 8 names.
10. **Two rules and two gates, not one** (discipline rules 14 and 15, VRF-06, and the two gates): the round
    and the analogy are two halves of one event and each needs its own subject.

## G. What was not applied, and why

- **The third connection for the mint** (`08-scope.md` decision 10). It is the fix for the largest hole
  here and it is left for a pass with a panel over it. Not taking it is choosing to carry the hole
  knowingly, which is written in ISO-13's weak place 1 and in SCP-05's third, and the roster and the
  stamping are recorded as buying attribution and vocabulary and not confidentiality.
- **The append function reading the transaction's claims.** It forbids one of the three appends WRM-11
  admits and moves sol's own audit writer inside a platform session on paths where it is outside one,
  which reorders wave 8.
- **A signature over the chain rows.** A key-management design, refused for this pass and recorded.
- **The refusing half of the post-boot re-read** (`06-isolation.md` decision 14). An availability property
  nobody has asked an operator about.
- **A dedicated `acknowledgeRuntimeRoleOwnsBackstop`.** It produces exactly the host the refusal removes,
  and its only effect is a more precise line on a report that refuses nothing.
- **A baseline per PostgreSQL minor** rather than per major. The baseline count would then follow the
  release cadence rather than the vocabulary.
- **The four sweep items of section D's last paragraph.** Each is a wave's fraction or a decision the user
  owns, and none of them is in the four concerns' path.

## H. The honesty bound

- **The engine claims are observed on PostgreSQL 17.3, on one machine, with SQL written for this pass.**
  The rendered migrations, the boot comparisons, the per-major baselines, the doctor's re-read, the
  stamping, the roster and the scans are design, and sol has no code. Every probe drops its own database
  and roles and asserts its residue is empty; none of them touched the review's evidence.
- **Layer two of ISO-15 is total over the vocabularies the catalog projects and not over capability.** A
  new role attribute, a new predefined role, a definer function, a catalog grant and a role-level setting
  are each a refusal. A privilege name PostgreSQL adds is not, which is why ISO-16 exists, and a party who
  can write the catalog defeats all of it, which is why the statement names that party.
- **Only one major was baselined.** Every number in layer two's recorded sets comes from one 17.3 cluster
  on one machine, so ISO-16's `ADJUDICATED_MAJORS` has one member on the day it lands and every other
  major is a refusal until somebody runs the generator against it. That is the fail posture working, and
  it is also the whole of the evidence.
- **No managed provider was measured.** Whether RDS, Cloud SQL, Azure, Neon or Supabase permits a
  non-superuser to own a `SECURITY DEFINER` function, and what their catalog grants differ by, is
  unmeasured here and is decision 15. What was measured is that a role with `CREATEROLE` and `CREATE` on
  the database, and nothing else, does the whole split on a vanilla cluster.
- **The two sweeps are judgements over 460 statements.** Their ranking of the mint's hole above decision 13
  is argued in four parts and is a judgement, not a measurement; what is measured is that the reachable
  rows do not change when a roster is added, and that an adversary's fixture satisfying all three
  hardenings still read both tenants.
- **`check-record-closing-round.mjs` forces a shape and never a round**, and
  `check-inputs-adjudicated.mjs` forces a pointer and never its truth. Both say so in their own docblocks,
  and both are in the same position `check-isthmus-pillar.mjs` is: do not close a red run by writing the
  sentence the gate reads.
- **Six analogy disclosures are disclosures and not verifications.** Naming the address an analogy leans
  on makes the import visible; it does not make the imported claim true. ISO-01's scope twin remains an
  uncompiled claim, honestly labelled, and the first compile of wave 2 is what settles it.
- **This record's own two refuted proposals are the evidence for its fourth concern.** The predefined-role
  read and the attribute read were both written from a design and both went red on their first run. Two
  refutations in one pass is not a claim that the rest was run; it is the reason the rest was.
- **And the closing round's six blocking findings are the larger evidence for the same concern, against
  this pass.** Four of them are one mistake in four places: a boot refusal written with no flag on a
  state a real host cannot leave. The pass that wrote discipline rule 14 needed rule 8 applied to itself,
  by a lens that was given a side and told to attack it, and a neutral reader would not have found them
  because a neutral reader defers to the mechanism most recently written. What that costs the reader of
  this record is worth saying plainly: every sentence in sections A through H was written before the
  round sat, and the ones the round refuted are corrected in place with the correction named, so a claim
  here that carries no correction is a claim three lenses did not break rather than a claim nobody tried.
- **The round's own reach.** It could not boot a PostgreSQL 16 or 18 cluster, so finding 2 is argued from
  the mechanism and the measured element sets; it measured no managed provider; and its scripts live in a
  session scratchpad rather than in `_evidence/`, so what survives of them is what section I records and
  what section B's five probes already carry. Three lenses over one afternoon is not a proof of absence,
  and the six blocking findings are the reason to say so: the same round a day earlier would have found
  them in the review of 2026-09-16 as well.

## I. The closing round

**Behaviour-only closing round, 2026-09-17.** Forbidden to its lenses: wording, counts, citations,
specs, evidence scripts. They raised 23 numbered findings, six of them blocking, and every one was
confirmed; none was refuted. Three lenses sat over the applied tree, each allowed its own database and
roles on the review's cluster: one attacking the mechanisms this pass landed by building and running
them, one given a side and told to make the strongest case that the pass left a real host worse off, and
one whose subject was the behaviour of the two gates the pass added. What is cited below as observed is
either one of section B's five probes or a reproduction this round ran itself and this record names as
the round's.

**This round changed the pass more than the pass changed the design.** Six blocking findings, four of
which say one thing in four places: the pass wrote boot refusals with no flag on states a real host
cannot leave, so a design that set out to remove an escape hatch nobody needed had installed four walls a
host cannot climb. That is `00-foundation.md`'s discipline rule 8 failing inside the pass that wrote
discipline rule 14, and it is the reason the rule is worth its cost.

1. **The chain-owner split is unreachable on exactly the host class decision 13 names as its cost.**
   Blocking. `pg_has_role` is transitive; on PostgreSQL 16 and later the creator of a role becomes a
   member of it with admin option granted by the bootstrap superuser; so a host whose only credential is
   its serving role becomes a member of the chain owner by performing the split, ISO-15 then names it,
   and the serving role cannot revoke the automatic grant. Reassigning an existing table is refused for
   the same reason, which no invariant had said. **Confirmed**, reproduced end to end, and the pass's
   second answer of the day, a refusal with no flag, is withdrawn:
   `isolation.acknowledgeServingRoleOwnsAuditChain` exists, the bootstrap is written into
   `20-execution.md`'s ordering 12, and decision 13 records why a flag is back.
2. **ISO-16's flag admits the version read and hands the host to an unflaggable refusal.** Blocking.
   Three of layer two's axes compare against a set recorded per major, only 17 is baselined, and the
   design stated neither branch. **Confirmed**, and ISO-16 now says that on an admitted major those three
   axes do not compare, that not comparing is a value the projection and the doctor carry, and that the
   privilege vocabulary is derived by trial rather than recorded, since a recorded one raises `22023`
   rather than reporting.
3. **A routine monitoring grant makes the fleet unbootable with no flag and no declaration available.**
   Blocking. `GRANT pg_read_all_stats TO app` is what PostgreSQL's own documentation prescribes, confers
   nothing over any tenant row, leaves every layer-one read clean, and flips axis 2 to non-empty; the
   declaration that would admit it was refused for naming a role the server pins. **Confirmed**, and the
   declared-exception test is now what a role confers on the subject rather than where its OID sits, so
   `pg_read_all_stats` is declarable and `pg_read_all_data` is not.
4. **WRM-05's new refusals are states no sol artefact can reach on the hosts they bite.** Blocking. A
   host that published the chain-table stubs long ago carries `tgenabled` `O` and its own function text,
   and WRM-05's own verdict says sol never republishes a stub a host already published. **Confirmed**,
   and three things changed: the enablement refusal is paired with
   `isolation.acknowledgeUnhardenedAuditTriggers`, sol ships `sol:audit:harden` as the artefact that
   satisfies it, and the function-text digest is a doctor report rather than a boot refusal, because the
   text belongs to the host.
5. **An invariant can be rewritten in place with no record, so no closing round is ever owed.** Blocking.
   The obligation was derived from the provenance sentence, which is text the author of the change
   writes, so the whole class of in-place edit owed nothing; the lens landed a five-line ISO-15 edit that
   let a host withdraw an axis from the comparison, with all nine gates green, and then booted a host
   with a measured bypass through the withdrawn axis. **Confirmed**, and `invariant-bodies.hash.json`
   now pins every block's body: an edit either names a record, which then owes a round, or declares
   itself editorial with a reason, and either way it is a diff a reviewer sees.
6. **Two spellings silenced the obligation even when a record was written, and one was a filename.**
   Blocking. A period between the provenance date and the record's name made the line invisible, and a
   record named with its date last was not a record to either gate. **Confirmed**, and the record set is
   now derived by exclusion rather than matched against a filename shape, while the provenance scan
   tolerates prose between the date and the name.
7. **The provenance stamping records the function's owner and a caller-settable string.** Important, and
   raised independently by two lenses. `current_user` inside a `SECURITY DEFINER` function is the
   definer, so it reads the same on a genuine and a forged row and on every row forever, and
   `application_name` is set by the runtime role at will. **Confirmed**, both columns are gone, and what
   the four that remain buy is written with the reach they have: they separate connections and hosts, and
   they do not separate sol's own writer from other code in the same process.
8. **The immutability boot check is defeated by trigger redefinition.** Important. Recreated `ENABLE
   ALWAYS` with `WHEN (false)`, the trigger reads `A`, the function's digest is byte-identical, and the
   owner rewrites a chained row and deletes the genesis row. **Confirmed**, and the boot now reads the
   trigger's shape, `tgtype`, `tgqual` and `tgenabled`, and refuses a `WHEN` clause.
9. **The roster refuses every platform session on the first boot, sol's own verify included.** Important.
   No seeding path was written and no serving process can write the roster. **Confirmed**, and the
   migration seeds it from `platform-sessions.ledger.json`, which already names every system call site
   with its grants.
10. **The roster refuses a whole session where the authorizer already narrows.** Important. An operator
    asking for one grant more than their row carries got nothing rather than what they held.
    **Confirmed**, and the open function now opens with the intersection and records both the requested
    and the granted set, with the difference emitted; dropping silently stays refused on the measurement
    that refused it.
11. **The closing round had to be the last section of a record or the gate reported nonsense.**
    Important. The round's section ran to the end of the file, so every numbered line in every later
    section was read as one of its findings, and the cheapest way out was to make the record lie about
    what its round found. **Confirmed**, and a round now ends at the next heading.
12. **A round declaring zero findings and then listing three blocking ones passed.** Important. The
    count and the verdict rules were keyed to a numbered list, so findings written as bullets did not
    exist. **Confirmed**, and items are counted whether numbered or bulleted, with the declared count
    required to match.
13. **An input could declare itself adjudicated by a numbered topic document.** Important, and it is the
    finding that made the two gates compose. One appended sentence in a fix-order section satisfied every
    rule while nothing had ruled on a single claim. **Confirmed**, and an adjudication must now name a
    record, which then owes a behaviour-only round.
14. **Both link rules were blind to this repository's own citation style.** Important. A citation
    anchored to a line was invisible in one direction and a false red in the other, so the fix a
    maintainer would reach for first is to stop anchoring or to stop the gate. **Confirmed**, and both
    directions now accept a line anchor.
15. **An input that is not top-level markdown was as unnoticed as before the gate existed.** Important.
    A `.txt` or a subdirectory passed in silence, and the subdirectory case was counted among the tree's
    own design files. **Confirmed**, and the subject is now every file under the directory, recursively.
16. **The analogy rule reddens prose that imports nothing, and was discharged by the word `compiler`.**
    Important. **Confirmed** in both halves: the stem that discharged `22-manifest.md`'s MFT-08 is gone
    and that block now names its address, and the over-reporting is written into the gate's docblock and
    into VRF-06 as a known false-positive class with the honest discharge named, because a rule that
    trains authors to sprinkle evidence markers is the habit discipline rule 15 exists to remove.
17. **The clause that raises a fabricated adjudication's price vanished when the declaration wrapped.**
    Minor, and the wrapping is this bundle's own line length. **Confirmed**, and the clause is read over
    the whole blockquote rather than one line.
18. **The answer-back was satisfied from inside a code fence, including on a line denying it.** Minor.
    **Confirmed**, and fenced code and HTML comments are stripped before the scan.
19. **The obligation was read out of whole invariant blocks, so section prose created one.** Minor.
    ISO-16 reported two provenance matches naming a record that never touched it. **Confirmed**, and a
    block now ends at the next heading as well as at the next block.
20. **The new gate was the only file under `design/` that `grep` will not print lines from.** Minor, and
    the most embarrassing of the twenty-three: two raw NUL bytes, in the pass that cites discipline rule
    13 and counts seven such files in the old core. **Confirmed**, the eighth is gone, and the sentinel
    is a private-use code point.
21. **The reassignment path needs a superuser and the pass claimed it needed none.** Minor, and the same
    fact as finding 1 from the attacking side. **Confirmed**, and ordering 12 states the requirement
    rather than the measurement's from-scratch case.
22. **ISO-05's withdrawal replaced an unreachable report with an unreachable refusal.** Minor, one
    paragraph after citing the reachability rule that condemns both. **Confirmed**, and the branch is now
    written as a total read with an empty subject rather than as a control anybody relies on.
23. **ISO-15 named `CREATE EXTENSION` as its expensive cost when the expensive one is a membership
    grant.** Minor. A grant arrives with no deploy and drains a fleet pod by pod. **Confirmed**, and the
    cost paragraph names the action operators actually perform.

**What the lenses tried and could not break**, recorded because a refuted attack is evidence too. Under
the split, fifteen operations against a chain table from the runtime role were refused, and the attacking
lens added no successful tamper to them. The adversarial probe of section B built a fixture satisfying all
three proposed hardenings and defeated one of nine attack surfaces, the one this record already names as
the largest hole, with the other eight reported as blocked with their reasons. And the assigned lens went
looking for the host that GRD-05's withdrawn dual emission protected, re-ran the measurement over the old
monorepo, found that no production file ever dispatched the legacy spelling, and reported that the
withdrawal harms nobody.

**What this round did not cover**, in its own words: it could not boot a PostgreSQL 16 or 18 cluster,
since only 17.3 was available, so finding 2's refusal is argued from the mechanism and the measured
element sets rather than run end to end; and no managed provider was measured, which is
`06-isolation.md` section 7's decision 15 and stays open. Two classes of finding the round declared out of
scope and did not report: prose-logic defects in ISO-16's weak field, and the arithmetic and citations of
the dated correction paragraphs, both of which earlier rounds cover and both of which this round was
forbidden.

This was the closing round. Its findings are applied, one decision of the pass was reversed, finding 1's,
and no further panel sits over the result.
