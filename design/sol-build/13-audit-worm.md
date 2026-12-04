# 13 Audit and the chain: one primitive, two consumers, and a verdict that cannot say no

`02-boundary.md` section 6 keeps audit in sol, because the promise that a cross-tenant escape is never
invisible cannot be conditional on a package being installed. This document specifies what sol keeps.

It also carries a correction to its own first reading, recorded rather than quietly fixed, because
the shape of that mistake is the shape this bundle is about.

## 1. What already ships

More than the inventory's summary suggests, and one part of it is better than this document's author
first assumed.

**The audit table is append-only at the database level.**
`stubs/migrations/create_tenant_audit_logs_table.stub` installs three triggers, on `UPDATE`, `DELETE`
and `TRUNCATE`, each raising an exception. Its comment gives the reason:

> Triggers fire on every UPDATE/DELETE regardless of role (unlike REVOKE, which the table owner can
> bypass).

That is the right control, chosen for the right reason, and it is the primary tamper protection.
Nothing in this document weakens it.

**`WormLedgerWriter`** is a real append-only hash chain: an advisory-locked read of the tenant's tail
inside a transaction, a `seq` derived from it, a checksum over the row plus the sequence plus the
previous checksum, and a bounded retry on a unique-violation. It imports only `node:` builtins, so it
stays importable without a booted application.

**`packages/crypto` composes it** for shred records, importing it from `/internal` and describing it
as "the shared core `WormLedgerWriter`". So the "one implementation, not a fork per satellite" claim
is already true for one satellite.

**The actor-id column is `text`, not `uuid`,** and its comment records why: a host's
`resolveAdminActor` may return an email or an integer, a `uuid` column silently rejected those, and
because the audit write is best-effort the failed INSERT was swallowed, "erasing attribution for the
most privileged actions". That is a defect already found and already fixed, and it is worth reading
before touching this surface.

**`AuditLogDestinationRegistry`** lets a host fan a row out to an external sink.

## 2. The gap

**One: the chain has a second implementation and core's own audit is not on either.**

**Observed**, by scanning for chain fields across every package: two implementations exist, core's
`worm_ledger_writer.ts` and the AI package's own across six files
(`ai_audit_writer.ts`, `ai_audit_reader.ts`, `audit_replication.ts`, `ai_audit_export.ts`,
`commands/ai_audit_export.ts`, `constants.ts`).

And **`AuditLogService.log()` chains nothing**. It is `TenantAuditLog.create({...})` at `:53`, and the
model declares eight columns: id, tenantId, actorType, actorId, action, metadata, ipAddress,
createdAt. No sequence, no checksum, no previous link.

*The correction.* My first reading of that was "core's audit rows have no tamper evidence", and it is
wrong. The triggers are the tamper evidence and they are stronger than a hash chain against the
attacker a hash chain usually targets, because they cannot be bypassed by the table owner. The real
finding is narrower and still real: **the chain is defense in depth against the trigger being
removed**, by a superuser, by a migration, or by a restore from a doctored backup, and the same
package ships the primitive and does not use it for its own audit.

That correction is recorded here rather than edited away because it is exactly the failure mode
`01-diagnosis.md` describes: a control that exists one layer away from where you are looking, so its
absence reads as an absence of protection. I made the same inference about core that core's authors
made about the plugin scope.

**Two: `verify()` returns `{ ok: true, checked }` from an unbounded, anchorless whole-table fold.**
Three different situations produce the same answer: the chain is intact, the chain is empty, and the
verifier walked a million rows and would have walked more. There is no anchor, so a verified prefix
cannot be recorded and re-verification always starts from zero. The docblock claims the platform has
one hash-chain implementation while the AI package's fork, which at least accepts a checkpoint seed,
is the better one on this axis.

**Three: `wormChecksum` is exported from nowhere.** **Observed:** `internal.ts:91-92` re-exports the
class and the `WormDb` type and nothing else, and no other barrel mentions the function. Conto's
design declares a fallback of importing `wormChecksum` from `/internal`, and that fallback **does not
compile today**. This is the forgotten-export class in its consequential form: not a type nobody can
name, but a documented recovery path that was never buildable.

**Four: the sink's absence is a bare `catch {}`.** `recordScopeBypass` in
`models/scope_bypass_audit.ts:71-81` swallows two different conditions in one catch: the container is
not booted, which is a unit test, and the service does not exist, which in core today cannot happen
and in a world with an audit satellite would. `02-boundary.md` keeps audit in sol precisely so the
second condition stays impossible, but the catch still cannot tell a write failure from an absent
service, and a write failure is the one an operator needs to know about.

**Five more, from the demand ledger rather than from reading core.** The compliance control that
reports on the immutability triggers reads their names and never their `tgenabled`, so a trigger
disabled in one statement still reports satisfied under six framework citations, and it makes that
claim about `tenant_audit_logs` while `worm_ledger`, which carries the same three triggers from its
own stub, is outside its scope entirely; that control leaves sol with the compliance satellite, so what
sol owes it is a reader it cannot misread. The audit destination sink returns `void`, so an off-box
anchor cannot be acknowledged, and both satellites have already written their own sink rather than use
it. The writer's tenancy-scope seam is optional and its absence means the caller is trusted. The
canonicaliser has no checked-in byte golden anywhere, so a refactor of it silently invalidates every
chain already written while every test stays green, and it takes `seq` as a `number` from a `bigint`
column the driver hands back as a string. And the unique-violation retry matches a bare SQLSTATE when
the driver already carries the constraint name. WRM-05 through WRM-09 take these in that order.

## 3. The invariants

**WRM-01. There is one chain implementation, and it is published.**

*Statement.* Sol's `/audit` publishes the writer, its row and entry types, `wormChecksum`, and the
verdict type. The AI package's fork is deleted and replaced by composition, as crypto already does.

*Altitude.* Replaces two implementations and prevents the third that Conto would have written.

*Mechanism.* Publication plus deletion. The mechanical half is a source scan asserting no package
outside sol declares a function computing a checksum over a previous-checksum field, which is
narrow enough to be precise and broad enough to catch a fork.

*Why the pattern becomes inexpressible.* A satellite needing a chain has one to import, on a public
subpath, with a golden. The reason the AI package forked was that the primitive was on a subpath
promising instability, and `03-abi.md`'s ABI-06 removes that subpath.

*Fail posture.* CI failure on a fork.

*Mutant.* Add a private chain implementation to a satellite: the scan goes red.

*Additive or breaking.* Breaking for `packages/crypto`'s import path and for the AI package's six
files. Crypto's is a crosswalk row; the AI package's is a rewrite that `design/ai-rebuild/09-audit-chain.md`
already plans for other reasons.

**WRM-02. Verification returns a verdict with a member for "I did not finish".**

*Statement.*

```ts
export type WormVerifyResult =
  | { readonly kind: 'intact'; readonly checked: number; readonly through: WormAnchor }
  | { readonly kind: 'empty' }
  | { readonly kind: 'broken'; readonly checked: number; readonly at: WormBreak }
  | { readonly kind: 'incomplete'; readonly checked: number; readonly through: WormAnchor
      readonly reason: 'row-budget' | 'time-budget' }
```

*Altitude.* Replaces `{ ok: true }`, and with it three situations collapsed into one answer. This is
`01-diagnosis.md`'s condition two on the audit surface: the return type had no room for "I could not
measure", so the reassuring value stood in for it.

*Mechanism.* An object union with `assertNever`, per `00-foundation.md`'s construct two. `verify`
takes a required budget, so an unbounded fold is not expressible, and returns an anchor so the next
run can resume.

*Why the pattern becomes inexpressible.* A verifier that stops early cannot report intact, because
`intact` is only constructible when the walk reached the tail.

*Fail posture.* `incomplete` is not a failure and is not a pass. The doctor reports it as a distinct
state, and an operator who has never seen `intact` learns that from the report rather than from a
green tick.

*Mutant.* Verify a chain longer than the row budget and assert `incomplete`, not `intact`.

*Guard.* A `Record` over the closed kind array at every consumer.

*Additive or breaking.* **Breaking, and crypto already consumes the writer.** The inventory flags
this as one of the six decisions that cannot wait, for exactly that reason.

**LANDED 2026-12-02, AND ONE FIELD OF THE STATEMENT ABOVE IS NULLABLE IN THE CODE.** There is no
crypto package in this tree, so the break is paid against the golden rather than against a consumer's
build, and `etc/sol.audit.api.md` is where it is visible: `WormVerifyBreak` deleted,
`WormVerifyResult` from an interface with an optional `break` to the five-member union,
`verify(tenantId?)` to `verify({ budget, chain? })`. `WormAnchor`, `WormBreak`, `WormVerifyBudget`
and `WORM_VERDICT_KINDS` publish beside them. **`incomplete`'s `through` is `WormAnchor | null`** and
the reason is in the code where a reader meets it: a time budget can expire between the query
returning and the first row being checked, so a required anchor would have to be INVENTED, and a
resume from a position the walk never reached skips a row. `null` is the explicit representation of
"no position reached" rather than a fold of it into one, and `checked: 0` says the same thing from
the other side. **A budget that admits nothing is REFUSED rather than answered**, which is what keeps
that arm narrow: admitted, `incomplete` with `checked: 0` would mean both "the walk ran out of time"
and "the walk was never allowed to start", which is the collapse this verdict exists one level up to
undo. The four witnesses are in `worm_ledger_chain.spec.ts` by name, the budget mutant among them.

**AND THE GUARD FIELD ABOVE PRODUCED AN R4 IN THE COMMIT THAT LANDED IT, WHICH IS WORTH MORE THAN THE
REST OF THIS PARAGRAPH.** It asks for "a `Record` over the closed kind array at every consumer", so
the commit published `WORM_VERDICT_KINDS` for consumers to build one over, and sol has no consumer:
the doctor line that reads a verdict is WRM-03's, a wave away. For one run the array was published,
exported through the barrel, printed in the golden and read by NOTHING, which is the shape
`01-diagnosis.md` counts 75 of in the old core, arriving in the pass that cites it. The reader it has
now is the one worth having rather than a use invented to clear the finding: a `Record` over the array
built in the spec, total, so a sixth verdict kind fails to compile there, held against the array's own
members in both directions, because a union's members are not enumerable and the compiler cannot close
that gap alone.

**THE SIXTH VERDICT KIND ARRIVED ON 2026-12-03 AND THE `Record` ABOVE IS WHERE IT WAS CAUGHT, which
is that paragraph's prediction arriving rather than a second one.** `unreadable` is not in the
statement above and could not have been: it was OBSERVED in the integration tier's first run, and the
state it reports is one this block's altitude argument covers exactly while its member list does not.
`verify` reads its chain with a direct `SELECT`, and ISO-13 gives a member of `IMMUTABLE_TABLES` a
tenant policy `FOR SELECT`, so a walk made on the connection a host SERVES with, outside any claim,
saw no row and returned `empty`: the value meaning "the chain has no rows" was standing in for "I
could not see", which is `{ ok: true }` standing in for "I could not measure" in the same function one
layer out. **The worse half was not the empty table**, and it is why the detection is a roster rather
than a flag on the empty arm: a session carrying ONE tenant's claim is shown that chain and no other,
so a fleet-wide walk read it end to end and returned `intact`, a green tick an auditor reads as "the
ledger verifies", reached with nothing going wrong and no budget spent. **The mechanism is a definer
read, `sol_worm_chains`, which is `sol_worm_tail` enumerated**: it names every chain and its tail, so
`empty` is now PROVEN by an empty roster and the walk reconciles the tail it reached in each chain
against the tail that exists. The leak is the one W3-09 already priced and no wider: a caller learns
which chains exist and how long each is, never what a row says. **It carries CHAIN KEYS and not an
anchor**, because a chain it could not see has no row to name, which is the third group
`worm_canonical_declaration.spec.ts` gained in the same commit. And its second reason is the host
whose install predates the function: `42883` is read as a verdict, `no-chain-route`, because a build
that answered `empty` there would be making the one claim this member exists to refuse. Nothing in
`packages/sol/src` calls `verify`, so the defect was in the published surface alone and no gate and no
unit claim could have reached it: every unit claim runs against a fake, and a fake hands back what it
was given whatever claim the session carries.

**WRM-03. Sol's own audit rows are chained, and the triggers stay.**

*Statement.* `AuditLogService.log()` writes through the WORM writer. The table gains `seq`,
`checksum` and `prev_checksum`. The three immutability triggers are unchanged.

*Altitude.* Replaces trusting one layer. The triggers stop tampering by anything short of a
superuser; the chain makes tampering by a superuser detectable.

*Mechanism.* Composition, exactly as crypto does it. `AuditLogService` takes the writer as a
dependency rather than calling `Model.create`.

*Why the pattern becomes inexpressible.* There is no unchained write path, because the service holds
a writer rather than a model.

*Fail posture.* This is the sharp one, and it changes an existing posture. The audit write is
best-effort today, and a chained append is transactional and advisory-locked, so it can fail in ways a
bare INSERT could not: lock contention, a retry exhausting its budget. **Recommended posture:
best-effort preserved, with the failure emitted as a high-severity Isthmus event**, because an audit
write that fails the request it is auditing turns an observability control into an availability
risk. Section 7 puts this to the user, since the opposite argument is respectable.

*Mutant.* Write an audit row by calling the model directly: the scan for `TenantAuditLog.create`
outside the service goes red.

*Guard.* The scan, plus a spec that a tampered row is detected by `verify`.

*Additive or breaking.* Additive to the table (three nullable columns, then backfilled), breaking for
anything constructing an audit row by hand.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). "Chained
through the writer" names a chain the writer cannot key for every row this table holds.
`tenant_audit_logs.tenant_id` is nullable in the old tree (`create_tenant_audit_logs_table.stub:12`),
and a row with no tenant is exactly the row this table exists for: a scope bypass, an admin action with
no tenant, and since `08-scope.md`'s SCP-05 every platform session's opening, refusal and closing. The
writer keys its chain on a tenant (`worm_ledger_writer.ts:61` and `:86`, `readonly tenantId: string`)
and its uniqueness on `(tenant_id, seq)`, which for a nullable column is no uniqueness at all:
**Observed**, PostgreSQL admits two rows at `seq` 1 with a null tenant under that constraint
(`_evidence/review-2026-09-16/engine/RESULT.txt`, section W). WRM-10 gives the chain its key, and the
columns the table gains become five, `chain_key`, `seq`, `checksum` and `prev_checksum`, and WRM-08's
`format`. **Corrected the same day** after the review's panel, which counted four and found that a
`NOT NULL` key cannot simply be added to a table that already holds rows: the migration adds
`chain_key` as a nullable column, fills it for every existing row from that row's tenant, `tenant:<id>`
or `platform`, and only then sets it `NOT NULL`, while where those rows stand in their chains stays
section 8's decision 3. **Extended 2026-09-17 by the review's third panel**, which ran the fill and found
it changes no row: the migration runs as the table's owner and `FORCE` binds the owner (WRM-11, the
review's O0b), so the fill `UPDATE` sees no row through the claim-bound policies and the later `SET NOT
NULL` fails with `23502` on every host whose table already holds rows. The fill migration therefore turns
`FORCE` off and disables the triggers around itself, on the provisioning connection, and restores both,
the way any owner-run maintenance on a chain table must; and row deletion is not a supported operation on
`IMMUTABLE_TABLES`, so a retention or erasure job that runs against one under `FORCE` deletes nothing and
must not read its own `DELETE 0` as success. Erasure of a subject's payload is crypto-shredding the row's
ciphertext, never deleting the chain row (panel 3, advocate-4).

**LANDED 2026-12-04 IN TWO COMMITS, AND THE MECHANISM IS ONE CHAIN IMPLEMENTATION WITH TWO SUBJECTS
RATHER THAN A SECOND WRITER.** The first commit extracted the mechanics, with the ledger as the only
subject and nothing changed, which three oracles say: the carried nine-hundred-line writer suite at
the suite's floor, WRM-08's byte golden untouched, and the integration tier green against PostgreSQL
17.3. The second adds this relation as the second subject. WRM-01's altitude argument is why it had
to be that shape, because writing the lock, the definer tail read, the sequence arithmetic, the link,
the bounded retry, the roster reconciliation and the verification walk again for `tenant_audit_logs`
would be the fork that invariant forbids, committed inside the package it is about. A subject names
its relation, its three definer functions, its lock prefix, its constraint and its column order, and
renders two things, the canonical text of a row at a position and of a stored row read back. It
cannot choose a RULE, which is the property that keeps two subjects from becoming two
implementations.

**SEVEN THINGS ARE THIS TREE'S RATHER THAN THE STATEMENT'S, AND THREE WERE MEASURED RATHER THAN
REASONED.**

1. **THE MUTANT THIS BLOCK NAMES DOES NOT COMPILE AND HAS NOT SINCE WAVE 4.** "Write an audit row by
   calling the model directly: the scan for `TenantAuditLog.create` outside the service goes red" was
   written against a tree where that static existed; ISO-02 narrows every Lucid static that could
   insert to `never` on a per-tenant shared-plane model, so the mutant is a type error at the call
   site. The scan keeps the rule as its second, for the day the narrowing is loosened, and its FIRST
   rule is the one with a subject the compiler cannot see: `auditAppendFunction` is published
   machinery, so any module in sol could build its own thirteen-argument call and choose the `seq`,
   the `checksum` and the `prev_checksum` itself, which writes a chained-LOOKING row that verifies
   `broken` at that position for ever with every gate green. The route is three modules wide and held
   in both directions.
2. **`AuditLogService` DID NOT CALL `Model.create` EITHER, AND WHAT IT DID CALL IS THE REAL SUBJECT.**
   It issued the definer function itself with six arguments and a row that joined no chain, which is
   what this invariant removes: the writer is the dependency now. The writer is built PER CALL rather
   than held, because nothing registers this service with a binding that could carry one and the
   object holds no state between appends; a held writer would carry whatever the configuration said
   at construction, which is ISO-10's defect one layer over.
3. **THE `format` ID IS SCOPED TO ITS RELATION AND THAT HAD TO BE SAID OUT LOUD.** `CANONICAL_FORMATS`
   is the shared vocabulary and each subject dispatches its own canonicaliser, so `'1'` names the
   ledger's serialisation on `worm_ledger` and this one on `tenant_audit_logs`, over different
   columns. That is what a per-table column means and it is coherent, since a row is only ever
   recomputed by the relation it is in, but a reader who assumed the id was global would read two
   rows as comparable when they are not. The byte golden is therefore per subject too, and the second
   one's header says which relation it is.
4. **`created_at` IS INSIDE THIS CHECKSUM AND THE LEDGER'S IS NOT.** The ledger carries `occurred_at`,
   the event's own time, and leaves `created_at` to the database default and outside its chain; this
   relation has ONE time column, so the writer supplies it and the row's time is covered. A column
   the database fills cannot be inside a checksum the writer computes before the insert, and a chain
   whose time is outside it is one a superuser can re-date without breaking.
5. **EVERY NULLABLE FIELD RENDERS THROUGH `JSON.stringify` AND THE LEDGER'S TENANT DOES NOT.**
   `worm_ledger.tenant_id` is `NOT NULL` so its value is always a string; this column is nullable,
   because a row with no tenant is exactly the row this table exists for, and a bare render would
   fold a null into the same bytes as an actor id whose value is the four characters `null`, which a
   host's `resolveAdminActor` can return. That is condition two inside the serialisation WRM-08
   exists to pin.
6. **THE COLUMNS ARE NULLABLE ON THE MODEL AND THE WRITER NEVER PRODUCES ONE**, which is section 8's
   decision 3 taken as recommended. The chain starts at the migration: a host that already holds rows
   gets `chain_key` filled, because the key is DERIVED from that row's own tenant and is a fact
   rather than an attestation, and `seq`, `format`, `checksum` and `prev_checksum` stay null on those
   rows, because computing a checksum over rows nobody can attest to is a chain that proves nothing
   while looking like one. The anchor row the backfill writes per chain is decision 3's "recorded
   anchor saying so", carrying how many rows precede it.
7. **DECISION 1 IS TAKEN IN THE HALF SOL CAN TAKE.** The recommendation is best-effort with a
   high-severity event; what sol cannot do is swallow the failure in `log()`, which answers a row and
   therefore has none to return, and the two shapes that would let it pretend otherwise are both
   worse than a throw, since a nullable return makes every caller handle an absence nobody checks and
   a fabricated row is evidence that does not exist. So the event fires on every audit append's
   failure rather than on one caller's, and whether the audited REQUEST fails is the call site's,
   which is where it belongs: `platform_audit_writer.ts` lets it propagate and `scope_bypass_audit.ts`
   catches deliberately, which is WRM-04.

**AND `CREATE OR REPLACE FUNCTION` WITH A DIFFERENT ARGUMENT LIST DOES NOT REPLACE ANYTHING**, which
is the sharpest hazard in this landing and had no witness until a plant asked for one. PostgreSQL
overloads on the argument types, so a host that took wave 4's six-argument append and then this
migration would hold TWO functions of that name, and a six-argument call would resolve to the one
that writes a row with no chain columns at all: an unchained row in a chained table, written by the
published service, with every gate green. The install therefore DROPS the legacy signature before
creating the chained one, the down statements drop both, and three cases hold the order, because the
order is the whole correctness of it.

**WRM-04. The sink's two failure conditions are distinguished.**

*Statement.* `recordScopeBypass`'s catch separates "the container is not booted" from "the write
failed". The first stays silent, because it is a unit test. The second emits. **Extended 2026-09-15 by
`09-isthmus.md` section 7, decision 6**, taken that day on the audit of 2026-09-14's finding 6
(`AUDIT-2026-09-14.md`), which names this block as the owner of the writer: the `action`
`recordScopeBypass` writes is `row.event`, derived from the registry row and never a second constant,
so a new row stores `isthmus:audit:scope:bypass` where the old core stored the constant
`SCOPE_BYPASS_ACTION`, spelled `scope:bypass` at `models/scope_bypass_audit.ts:5` and written at `:50`;
rows written before the rename keep `scope:bypass` and are never rewritten, because the table is
append-only at the database level and its triggers reject the `UPDATE` a rewrite would need (section
1); and a reader of `tenant_audit_logs` matches both spellings until the alias's removal date, a dated
instruction carried by the changelog entry that dates the alias, so the transition is a documented
window rather than a query that silently stops matching half the rows.

*Altitude.* Replaces one bare catch swallowing two conditions, and it is the smallest invariant here
with the largest name attached: the registry entry it backs promises that a cross-tenant escape is
"never invisible".

*Mechanism.* A typed check on the container resolution before the try, so the two conditions are
separated by control flow rather than by inspecting an error.

*Why the pattern becomes inexpressible.* There is no single catch covering both, because only one of
them is inside a try.

*Fail posture.* Fail-open on the bypass itself, which is correct: a legitimate `unscoped()` must not
break because auditing failed. The failure to record is a high-severity event.

*Mutant.* Break the audit write and assert the event fires and the bypass still proceeds.

*Guard.* `check-no-silent-catch.mjs`, whose allowlist entry for this catch is **revisited rather than
widened**, per the extraction plan's warning about exactly this line.

*Additive or breaking.* Additive.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`). The catch
swallows two conditions, and the limiter in front of it swallows a third. **Observed** in the old tree
(`_evidence/review-2026-09-16/old-tree/RESULT.md`, section 5): `recordScopeBypass` admits fifty events
per process in a ten-second window (`scope_bypass_audit.ts:12`) and counts the rest in
`suppressedInWindow`, which is written at four lines and read at none, so every bypass past the
fiftieth is neither recorded nor counted anywhere an operator can see, and the registry row's promise
that a cross-tenant escape is never invisible is false above that rate. The limiter stays, for the
reason its comment gives, and its dropped count becomes an outcome: when a window with a non-zero
dropped count rolls over, the next recorded bypass row carries that count in its metadata, and a
named-constant metric counts it per discipline rule 6, so a flood is one row that says how many it
stands for rather than fifty rows and a silence. Mutant: fire sixty bypasses in one window and assert
the next window's first row reports ten; null mutant, fire forty and assert no count appears.

**WRM-05. Sol publishes a reader that reports immutability-trigger enablement per table and per trigger over a closed vocabulary, so no consumer can report satisfied from a name.**

*Statement.* In the package sol replaces, `compliance/controls/audit_immutability_control.ts` names
three triggers at `:3-6`, scopes its query to `c.relname = 'tenant_audit_logs'` at `:33-42` with
`tgenabled` in neither the projection nor the predicate, and returns `status: 'satisfied'` at `:44-56`
on name presence alone, under the six framework citations at `:17-24`. **Sol does not own that
control.** `README.md`'s settled decisions move `compliance` out to a satellite and `20-execution.md`
lands it in wave 10, so what sol owns here is the input the control reads. Sol publishes, on `/audit`,
three closed arrays and one parser:

```ts
export const IMMUTABLE_TABLES = ['tenant_audit_logs', 'worm_ledger'] as const
export const IMMUTABILITY_TRIGGER_ROLES = ['update', 'delete', 'truncate'] as const
export const TRIGGER_ENABLEMENTS = ['O', 'D', 'R', 'A'] as const
export type TriggerEnablement = (typeof TRIGGER_ENABLEMENTS)[number]
```

plus the `TriggerObservation` type, `parseTriggerEnablement`, and `readImmutabilityTriggers()`, which
returns `Record<(typeof IMMUTABLE_TABLES)[number], Record<(typeof IMMUTABILITY_TRIGGER_ROLES)[number],
TriggerObservation>>`. A consumer never sees a trigger name, so presence is not a value it can test.
The two table names are not a design choice, they are the two stubs: `create_tenant_audit_logs_table`
installs three triggers on `UPDATE`, `DELETE` and `TRUNCATE`, and `create_worm_ledger_table:44-79`
installs the same three plus the `worm_ledger_no_mutate` function they share. The demand's first
clause, that the control cover the chain tables it makes a claim about, is answered by the second
member of the array rather than by a sentence.

**BOTH HALVES LANDED 2026-12-03, AND SEVEN THINGS IN THIS BLOCK ARE THIS TREE'S RATHER THAN THE
DESIGN'S OR ARE WRONG. Each is recorded where a reader meets it as well as here.** The reader half is
the three arrays, the two parsers, the matrix and its doctor consumer; the hardening half is the
generator with its `ENABLE ALWAYS`, the boot's shape refusal,
`isolation.acknowledgeUnhardenedAuditTriggers` and `sol:audit:harden`.

**AND THE GENERATOR IS A REPAIR OF A SHIPPED DEFECT, WHICH THIS BLOCK DOES NOT SAY AND IS THE REASON
THE SECOND HALF IS NOT COSMETIC.** The extension of 2026-09-17 asks the renderer to emit
`ALTER TABLE ... ENABLE ALWAYS TRIGGER` and NEITHER published stub ever did: both wrote their function
and their three `CREATE TRIGGER` statements out by hand, which is the axis declared twice discipline
rule 3 refuses, and `CREATE TRIGGER` gives `tgenabled = 'O'`. So on every host that took either
migration an `UPDATE` or a `DELETE` inside a session whose `session_replication_role` is `replica`
rewrote or removed a chained row with no trigger in the way, which is observed on this cluster
(`_evidence/wave8-2026-12-01/RESULT-w4.txt`, W4-08 to W4-10) and which the renderer now closes
(`RESULT-w6.txt`, W6-09). Two further facts that extension did not have: the replica route needs a
SUPERUSER session, because `session_replication_role` is `SUSET` and the chain table's own
non-superuser owner is refused it [W4-07, W4-21], and a host can hand the route to an ordinary runtime
role with `GRANT SET ON PARAMETER session_replication_role`, which exists from PostgreSQL 15, which
nothing in sol can see, and which `ENABLE ALWAYS` is then the only thing in the way of [W4-22, W4-23].

**THE REFUSAL NAMES THE TABLE AND THE COMMAND, NOT THE TRIGGER, which is item 5 below arriving as a
consequence rather than a choice.** It also refuses on `mutable` ALONE and reports `weak`, which is
the `'O'` every existing host carries: a refusal there would brick every host that took the migration
over a state only the table's owner can change, which is the mistake the hardening pass of 2026-09-17
made four times before its closing round found it. The acknowledgement admits the boot and does NOT
make the state clean, so an acknowledged host still gets every sentence, in a warning rather than in
the refusal [W6-14].

**THE DIGEST IS REPORTED IN THE ONE FORM THAT NEEDS NO STORED BASELINE, which is narrower than this
block asks for and is the only version available.** The field below wants the function's definition
reported when it differs from what sol rendered or from what the host read at its last boot, and
neither exists: the stubs are published into a host's own migrations directory and sol never
republishes one, which this block's own verdict field says, so a digest sol rendered can never match
the host's text; and sol stores nothing between boots. What the install itself creates is the
relationship that IS checkable: one function per table with all three of its triggers pointing at it,
so three digests that disagree on one table is somebody having repointed one. Two tables differing
from each other is the normal state and is silent.

1. **THE BOOT CHECK AS SPECIFIED IS NOT SATISFIABLE, which is an engine fact and not a preference.**
   The field below requires "a trigger per mutating command, `BEFORE`, `FOR EACH ROW`", and
   `CREATE TRIGGER ... BEFORE TRUNCATE ... FOR EACH ROW` is refused with `0A000`, "TRUNCATE FOR EACH
   ROW triggers are not supported" (**observed**, `_evidence/wave8-2026-12-01/RESULT-w4.txt` W4-05),
   which is why both published stubs already write the truncate guard `FOR EACH STATEMENT`. So the
   level is keyed per command in a `REQUIRED_TRIGGER_LEVEL` `Record` over the role array, and a
   fourth command cannot join without an answer.
2. **`TriggerObservation` HAS A FOURTH MEMBER, `no-such-relation`.** Under the three-member union
   above, a host that has not run the chain-table migration answers `no-such-trigger` for all six
   slots, which is true and useless: the repair for "the relation is not there" is `migration:run`
   and for "it is there with no trigger" is `sol:audit:harden`. That is the same distinction
   `ChainConstraintReadOutcome` keeps with its `no-table` member, in the same wave, and folding the
   two is the shape this document is named after.
3. **THE MECHANISM FIELD'S DISCIPLINE-RULE-12 ARGUMENT IS FALSE AND WAS MEASURED, NOT REASONED.** It
   credits publishing the array with making a consumer's `Record<(typeof TRIGGER_ENABLEMENTS)[number],
   Verdict>` a compile error where `Record<TriggerEnablement, Verdict>` "over an open exported union
   would accept a missing `'R'` in silence". Compiled both ways with one arm removed, both give
   `TS2741`, because `TriggerEnablement` is DERIVED from the array and is the identical closed union.
   What the array does buy, with the overclaim removed, is a runtime value the parser needs for
   membership and one place a fifth member is added. The claim is true only of a hand-written union
   that can drift from its array, so rule 4 of the scan forbids exactly that spelling and the
   argument is held rather than asserted.
4. **THE TWO STUBS DO NOT SHARE ONE FUNCTION, which the statement above and section 7 both say they
   do.** Each declares its own, `tenant_audit_logs_no_mutate` and `worm_ledger_no_mutate`, and the
   reader reports two different body digests for them (**observed**, W5-07). The line
   `create_worm_ledger_table:44-79` is also a reference to the frozen tree and not to this one.
5. **THE READER KEYS ON `tgtype` AND NEVER ON A TRIGGER NAME, which is stronger than this block asks
   and repairs the old control's real defect rather than its symptom.** A name-keyed projection is
   wrong in both directions: it reports `no-such-trigger` for a host whose published stub named its
   triggers differently, which is every host that took a stub before a rename, and it reports a
   trigger as present when a trigger of that name fires on something else. The consequence is that
   the shape refusal the hardening half lands names the TABLE and the COMMAND and not the trigger,
   where this block says "naming the table and the trigger": the name belongs to the generator, and
   what a host runs to repair the state needs no name from anybody. A trigger firing on two commands
   correctly occupies two slots (**observed**, W5-12), and a `BEFORE INSERT` trigger occupies none
   (W5-13).
6. **THERE IS NO `could-not-check` SEVERITY IN THIS TREE, so the fail-posture field's mapping is
   spelled differently.** `DiagnosisSeverity` is `info | warn | error` and a check that found nothing
   contributes no issue, so "maps both to `could-not-check` and never to `pass`" is carried by
   RAISING an issue for `no-such-relation` and `unreadable` rather than by a fourth severity. The
   vocabulary the field names is HLT-02's own and arrives with `16-health-doctor.md` in wave 9.
7. **SOL'S CONSUMER IS IN `builtInChecks` AND SECTION 8's DECISION 7 CANNOT BE TAKEN AS WRITTEN,
   WHICH IS THE ONE OF THE SEVEN STILL OWED TO THE USER.** That decision chooses between opt-in and
   opt-out on the premise that `builtInChecks` is an opt-in set, and in this tree
   `boot/diagnostics_wiring.ts` registers every member of it unconditionally in the container
   factory, so there is no opt-in register to put a check in: outside the list means no consumer at
   all, which is the R4 the second panel called fatal against the first draft of this invariant, and
   the decision's own stated cost. The check is in the list, the decision's surviving
   counter-argument is what argues for that, and the premise correction is recorded in
   `built_in_checks.ts` where a reader meets it. What the user may still reverse is the placement;
   what cannot be restored is the premise.

*Altitude.* Replaces one control's query and, with it, the family `16-health-doctor.md`'s HLT-02 names on
the doctor surface: a reader that reports on a runtime property by reading something adjacent to it.
There the adjacent thing was a config key. Here it is the trigger's name, and the property is whether
the trigger fires. Fixing the control alone would leave the second instance of the shape free to be
written next week in a package that has its own copy of the query. Publishing the reader, and making
the reader's return type carry enablement per trigger rather than a status per table, is what fixes
the family: any consumer, in sol or in a satellite, is handed observations and has to say what each
one means.

*Mechanism.* Construct one three times, plus a total parser at the boundary, plus construct six for
the choke, plus a boot-time derivation of the migration stub from the table array. The outer `Record`
is keyed on `IMMUTABLE_TABLES`, so a table sol declares immutable has no observation until the reader
produces one. The inner `Record` is keyed on `IMMUTABILITY_TRIGGER_ROLES`, which is what makes the
mechanism match the fact on the ground: each of the two stubs installs three triggers, on `UPDATE`,
`DELETE` and `TRUNCATE`, and a table whose `UPDATE` trigger fires while its `DELETE` trigger is
disabled has to be spellable or the reader cannot report it. The third `Record` is the one a consumer
writes, and it is keyed on `TRIGGER_ENABLEMENTS` rather than on the exported type, per discipline rule
12: publishing the array beside the type is what makes `Record<(typeof TRIGGER_ENABLEMENTS)[number],
Verdict>` a compile error when a member is added, where `Record<TriggerEnablement, Verdict>` over an
open exported union would accept a missing `'R'` in silence. That gap is exactly demand 50's shape on
`FailurePolicy` and this document is not going to open a second one.

`TriggerObservation` is `{ kind: 'found'; enablement: TriggerEnablement } | { kind: 'no-such-trigger' }
| { kind: 'unreadable'; why: string }`, so absence has its own representation rather than being folded
into a value. The boundary is a total parser beside the type, on `14-metering.md`'s MTR-02 model:
`parseTriggerEnablement(raw: unknown): { kind: 'known'; value: TriggerEnablement } | { kind: 'unknown';
raw: unknown }`, and an `unknown` becomes `{ kind: 'unreadable' }` rather than reaching any `Record`.
That parser is the part the first draft of this invariant did not have, and without it the closed
four-member vocabulary was a claim about a value nothing checked: `tgenabled` arrives from the driver
as `string`, and a cast at the seam would have put a fifth value straight into a lookup the compiler
believed was total.

The choke is `readImmutabilityTriggers()`, and `check-no-trigger-catalog-query-outside-reader.mjs`
fails when any file in sol outside that module matches `pg_trigger` or `tgenabled`. The scan is scoped
to the two identifiers this reader owns, and the reason is stated rather than left to be discovered by
the first person it breaks: catalog reads are legitimate elsewhere in sol. WRM-09's boot check reads
`pg_constraint` for the ledger table, and the RLS boot probe reads `pg_class`, `pg_namespace` and the
`pg_policies` view, which demands 18, 55 and 56 ask sol to publish and widen rather than delete. A scan
forbidding `pg_class` or `pg_constraint` across sol would be red on the day it landed and the only
repair available would be a hand-maintained allowlist, which is the 24-file lint-scope shape
`00-foundation.md` section 5 measures as a defect of the corpus this bundle exists to leave behind.

Finally, the migration stub sol generates for its own two tables is generated from `IMMUTABLE_TABLES`,
which is construct seven and the only part of WRM-05 that forces membership rather than observation: a
table cannot receive triggers from sol without being in the array, because the array is what the stub
generator iterates.

**Extended 2026-09-17 by the review's third panel.** The reader reports enablement at read time, which is
not evidence that no tampering happened: a role that owns a chain table disables the trigger, rewrites a
row and re-enables it between two reads, and the reader reads `satisfied` over the rewritten trail
(panel 3, attack-2). On a host ISO-15 admits, the runtime role is not that owner, so the disable is
refused and the reader's `satisfied` carries its ordinary weight; since 2026-09-17 ISO-15 admits no other
host, so there is no host on which the owner is request code and the sentence about a flagged host that
stood here is withdrawn with WRM-11's carve-out.

**Extended 2026-09-17 by the hardening pass** (`HARDENING-2026-09-17-review-debt.md`), which ran the two
routes this field had named and could not see, and closed one of them with a keyword. A trigger whose
`tgenabled` is `O`, which is what `CREATE TRIGGER` gives and what every reader here has read, **does not
fire in a session whose `session_replication_role` is `replica`**, which is what `pg_restore` sets and
what several migration tools set: in such a session an update rewrote a chained row and a delete removed
one, with no trigger in the way, while the projection afterwards read exactly as it had before
(**observed**, `_evidence/hardening-2026-09-17/engine/e5_pinned_and_always.txt`, E5-G4, E5-G5 and E5-G6).
The same table with its triggers created `ENABLE ALWAYS` refuses both, and `tgenabled` then reads `A`,
which the catalog distinguishes, so a read can tell which of the two it has [E5-G1]. So the renderer emits
`ALTER TABLE ... ENABLE ALWAYS TRIGGER` for every trigger on every member of `IMMUTABLE_TABLES`. It costs
the ordinary path nothing: outside a replica session both forms refuse alike [E5-G2].
`session_replication_role` is `SUSET`, so a non-superuser table owner cannot set it [E5-G3] and the route
needs a privileged session, which is what a restore is.

**What the boot reads about a trigger, corrected the same day by this pass's own closing round, which
defeated the first version of it.** Reading `tgenabled` and a digest of the trigger function is not
enough, because neither describes what the trigger fires on. The round dropped both triggers on a chain
table and recreated them with `WHEN (false)`, re-enabled them `ALWAYS`, and then rewrote a chained row
and deleted the genesis row: `tgenabled` still read `A`, the function's digest was byte-identical because
the function was never touched, and both conditions the first version refused on were satisfied while the
chain was mutable. So the boot reads the trigger's **shape** and not its enablement alone: for every
member of `IMMUTABLE_TABLES` it requires a trigger per mutating command, `BEFORE`, `FOR EACH ROW`, with
`tgenabled` equal to `A` and **no `WHEN` clause at all**, read from `tgtype` and `tgqual` in the same
query, and it names the table and the trigger otherwise. A total read over the trigger's declared
properties has no room for a trigger that is present, enabled always, correctly digested and inert.

**And the function's text is not a boot refusal, because it is not sol's text.** The same round found that
the digest half, as the first version wrote it, refuses a host that has been running for months: the two
chain-table stubs were published into that host's own migrations directory long ago, and WRM-05's own
verdict field says sol never republishes a stub a host already published, so the digest sol records can
never match a function whose body is the host's, and one added comment changes the digest while the
function refuses exactly what it refused before [E5-G9]. A boot refusal on a state no artefact sol
publishes can reach is not a control, it is an outage. So the digest is a **doctor line and not a
refusal**: it reports that the trigger function's definition differs from the one sol rendered, or that
it differs from what the same host read at its last boot, which is tamper evidence and is written here in
those words. The route it watches stays open: the function's owner replaces the body with `RETURN NEW`,
the `ALWAYS` trigger fires and permits, and every projection still reads `A` [E5-G8].

**What a host that predates this does, and the artefact that gets it there.** The shape refusal is
reachable only if a host can satisfy it, and `ALTER TABLE ... ENABLE ALWAYS TRIGGER` is the owner's to
run while the owner's credentials live only in the `console` environment after this pass's split. So sol
ships the artefact rather than the refusal alone: `sol:audit:harden`, a console command that renders and
runs the shape migration for every member of `IMMUTABLE_TABLES` on the provisioning connection, reports
what it changed, and is idempotent. The refusal is paired with `13-audit-worm.md`'s
`isolation.acknowledgeUnhardenedAuditTriggers`, which a host sets while it has not run the command and which the
doctor lists beside the trigger shapes it found, so the sequence is a boot that says what to run rather
than a deploy that fails with no route. `20-execution.md`'s twelfth ordering sequences the command before
the refusal lands.

**A consumer the host does not choose, from the same pass.** WRM-05's reader had no consumer a host cannot
decline: the doctor's built-in set is opt-in and the compliance satellite arrives in wave 10, so on a host
that enabled neither, nothing ever called it and the control could be present, correct and never reached,
which is the reachability failure `00-foundation.md`'s discipline rule 8 names and which this document's
honesty bound had recorded about itself. The boot already reads the catalog for every member of
`IMMUTABLE_TABLES` under WRM-11's privilege and ownership check, so it reads each trigger's shape in the
same query, `tgtype`, `tgqual` and `tgenabled`, and refuses the boot when a member carries no trigger for
a mutating command, one that is not `BEFORE` and `FOR EACH ROW`, one whose `tgenabled` is not `A`, or one
carrying a `WHEN` clause, naming the table and the trigger, under
`isolation.acknowledgeUnhardenedAuditTriggers` while the host has not yet run `sol:audit:harden`. The trigger
function's definition is read in the same query and **reported** rather than refused on, for the reason
the shape paragraph above gives. That is discipline rule 4 applied to a fact the boot was one column away
from, and it makes the periodic doctor line a report beside a posture the boot names.

*Why the pattern becomes inexpressible.* There is no trigger name in the reader's output, so there is
nothing to test for presence, and there is no aggregate per table, so "the triggers are fine" is not a
sentence a consumer can form without saying something about each of the three, on each of the two
tables. The cheaper fix that this forecloses is a boolean `enabled` computed as `tgenabled !== 'D'`,
which is inert-guard form three, two paths and one status: it collapses `'R'` into enabled, and a
trigger in replica mode fires only when the session's replication role is `replica`, so on a primary it
does not fire at all while still being present and still not being disabled. A consumer holding a
`TriggerObservation` has to say what `'R'` means, and because `TRIGGER_ENABLEMENTS` is published as a
closed array the consumer's own `Record` does not compile until it does.

*Fail posture.* Fail-closed on absence of information, and the type is what carries it rather than
prose: `no-such-trigger` and `unreadable` are members, so a reader that could not look returns a value
that cannot be mistaken for one that looked. Sol's own consumer, the opt-in doctor check added by the
companion edit to `16-health-doctor.md`, maps both to `could-not-check` and never to `pass`, which is
what `16-health-doctor.md`'s HLT-02 requires of any check. What the compliance satellite's report does with
them is that bundle's posture and not sol's, which is stated rather than assumed.

*Mutant.* `ALTER TABLE tenant_audit_logs DISABLE TRIGGER <the DELETE trigger>`, then call the reader
and assert the `delete` slot is `{ kind: 'found'; enablement: 'D' }` while the `update` and `truncate`
slots are still `'O'`, and that `worm_ledger`'s three slots are untouched. Null mutant: re-enable and
assert all six read `'O'`. The pair needs a real PostgreSQL, so it lives in the fault-injection tier.
Second mutant, for the vocabulary: add a member to `TRIGGER_ENABLEMENTS` and assert the doctor check's
`Record` fails to compile; null mutant, add its arm and the build is green. Note what the first mutant
is deliberately not: dropping the trigger would go red on presence, which is the check that already
works today, and the mutant would then have failed for a reason other than the one claimed, which is
inert-guard form four. Note also what changed from the first draft of this mutant: disabling one
trigger and asserting a single per-table verdict was a mutant whose outcome the declared type could not
represent, which is form four from the other direction.

*Guard.* The compiler for the three `Record`s and for the parser's union,
`check-no-trigger-catalog-query-outside-reader.mjs` for the choke, and the mutant pairs in the
fault-injection tier and the typecheck. Three honest limits. First, the scan's subject is sol's tree,
so a satellite that issues its own catalog query is outside it and has to run the equivalent scan in
its own package, which the compliance bundle must adopt and which nothing here forces it to. Second,
the scan is name-shaped over two identifiers, and a query assembled from string fragments would pass
it. Third, and this is the one the second panel was right to call fatal in the previous draft: **there
is no consumer of this reader in sol until the companion edit to `16-health-doctor.md` lands, and that
consumer is opt-in.** `16-health-doctor.md` records `builtInChecks` as an opt-in set and its open
decision 2 recommends it stay opt-in, so the previous draft's sentence that "sol enters the state that
reads it on every doctor run" was false in two ways at once, and it is withdrawn. The true statement is
narrower: the state the reader reads is entered easily, since `pg_restore --disable-triggers` disables
every trigger on the table for the duration of a load and a restore that did not finish leaves the
table in exactly that state, and any table owner reaches it in one statement; the paths that read it
are the fault-injection mutant, a host that registers the built-in check, and the compliance satellite
in wave 10. That is the form-eleven answer and it is not a comfortable one.

*Additive or breaking.* Additive to sol's type surface, and a migration change: new symbols on
`/audit`, which is an addition to `03-abi.md`'s entry table and therefore a golden change, plus the
stub generator that derives the triggers from `IMMUTABLE_TABLES`, which replaces two hand-written stubs
with one generated pair. The blast radius of the stub change is the point WRM-09 makes about stubs in
general and it applies here: migrations ship as stubs published into the host, so a host that already
published `create_tenant_audit_logs_table` never receives a regenerated one, and for that host the
reader reports whatever its already-published copy created. That is the correct behaviour and it is
worth saying out loud, because it means the reader can report `no-such-trigger` on a host sol never
had a chance to fix. **Breaking to the compliance report's verdict**, in the compliance satellite's own
wave: a host whose triggers are present but disabled flips from satisfied to action-needed, which is
the whole point of row 10, and it is a break a compliance report can deliver to somebody who was not
expecting one.

**WRM-06. An audit destination acknowledges, and a sink that returns nothing is unregistrable.**

*Statement.* Core's `audit_log_destination_registry.ts:40` declares
`write(entry: AuditLogEntry): Promise<void> | void` under `AUDIT_CONTRACT_VERSION = 1` at `:9`,
enforced at registration by `extension_registry.ts:94-96`, and both satellites have declared their own
sink rather than use it: `AiAuditReplicationSink` in the AI package's gateway seam, and
`ContoChainAnchorSink` copied from it. Sol's destination returns a receipt. `write` is
`Promise<AuditSinkReceipt>`, where the receipt is
`{ kind: 'accepted'; through: WormAnchor; remote: RemoteAnchorRef } | { kind: 'rejected'; reason:
AuditSinkRejection } | { kind: 'deferred'; retryAfterMs: number }`, and `AUDIT_CONTRACT_VERSION` goes
to `2`.

**LANDED 2026-12-02, AND THE MUTANT FOUND THIS BLOCK WRONG ABOUT ITS OWN RUNTIME CONTROL.** The
Mechanism field below says "`assertRegistrable`'s contract-version check refuses a destination
declaring `1` at runtime for a host that is not type-checked", and it does not: `assertContractCompat`
fails a declared version NEWER than the surface and **warns** on an older one, for the reason
`sdk/contract_version.ts` gives in its own docblock, that the surface may have changed under an older
extension which still runs degraded. The invariant's second mutant asked for the refusal, was planted,
and came back GREEN, which is how the claim was found. The refusal is real now and it is an **override
on this surface**, in `register`, with the argument written there: a MAJOR bump is the statement that
the signature is incompatible, so a v1 destination returns `void`, cannot answer on any host, and
admitting it with a warning means every row it is handed is reported as a malformed receipt for the
life of the process. The shared rule is deliberately NOT changed, because `compareContractVersion` is
published and reaches the isolation registry and the plugin API for a reason that is this surface's
alone. An **undeclared** version stays a warning, also deliberately: refusing it would refuse a sink
that returns a perfectly good receipt, and what catches one that does not is the parser below.

**AND THE PARSER VALIDATES EVERY WRITE WHERE THIS BLOCK ASKS FOR THE FIRST ONE.** The field below says
"the first write from each destination is therefore probed for a receipt shape", which costs one
`typeof` per destination rather than per row. What landed checks every receipt, because a first-write
probe cannot see the case that matters: a sink returning a well-formed receipt once and garbage
afterwards passes the probe and is then read as `undefined.kind` for the life of the process, which is
the exact silence the receipt exists to remove. The cost is a handful of property reads on a path that
already awaited a network write under `executeExtension`'s timeout, so the cheaper version buys
nothing measurable and gives up the case it was for. An `accepted` receipt is checked down to its
anchor and its remote id, since folding a receipt that claims acceptance with no usable position into
success would reintroduce the swallow one field in.

*Altitude.* Replaces two forks and prevents the third. This is WRM-01's altitude argument one surface
over, and the evidence is the same shape: two satellites independently rejected the published surface
for the same reason, which is not two mistakes, it is one missing member on a return type. The
per-call-site fix would be for each satellite to keep its own sink and document why; the altitude fix
is that the published sink can say what happened, so there is nothing left to fork over.

*Mechanism.* A result object rather than a bare return, construct four, and here it forces at the type
level rather than only at the call site: `Promise<void>` is not assignable to
`Promise<AuditSinkReceipt>`, so a write-only destination fails to register at compile time, and
`assertRegistrable`'s contract-version check refuses a destination declaring `1` at runtime for a host
that is not type-checked. The anti-fork half is a second clause on the scan WRM-01's wave introduces: no
package outside sol declares a registry of audit destinations, meaning a collection type whose members
carry a `write` taking an audit entry. The direction matters and the fix order below states it: WRM-06's
wave creates that scan, and WRM-01's wave adds the checksum clause to it.

*Why the pattern becomes inexpressible, and what stays expressible.* The silent swallow is gone: there
is no member meaning "written, or not, I did not look", and `Promise<void>` no longer type-checks, so
a destination that does not answer cannot be registered by a type-checked host. The anchor a
replication checkpoint advances to is a field of the `accepted` member, so a checkpoint cannot be
advanced by a caller holding only a rejection. What remains expressible is stated rather than implied,
because the first draft of this field claimed more than the type delivers. A sink can still lie:
`RemoteAnchorRef` is a structural type with no brand and no private constructor, so
`return { kind: 'accepted', through: entry.anchor, remote: { id: 'noop' } }` compiles. The receipt
turns a silent swallow into a typed assertion an auditor can read back against the remote, which is a
real improvement and is not inexpressibility. A plain-JavaScript host is weaker still: a sink
declaring contract version `2` and returning `undefined` passes `assertRegistrable`, whose checks are
name collision, `typeof` and contract version, and the caller then reads `receipt.kind` as
`undefined`. The first write from each destination is therefore probed for a receipt shape, and a
malformed receipt is treated as `rejected` with its own metric, so the plain-JavaScript case fails
loudly rather than silently. Three residues are left standing. The scan's second clause is
name-shaped, and a determined fork under different names would pass it. The lying sink is caught by
reconciliation against the remote and by nothing in the type system. And the scan's second clause has
no subject in this tree at all until a satellite package exists beside sol, so it cannot go red before
the wave that creates one, which is the same limit WRM-05's scan carries and is stated here for the same
reason. The scan is not what stops the fork. Removing the reason to fork is, and the scan only makes
the cheap version of it visible.

*Fail posture.* Fail-open on the audited request, consistent with section 8's decision one: a
`rejected` receipt does not fail the request that produced the row. It does two other things, and they
are the point. No anchor advances, so an off-box anchor that was never acknowledged can no longer be
mistaken for one that was, and a high-severity Isthmus event fires per discipline rule six. The
`deferred` member exists so a rate-limited remote is not reported as a rejection, which would be two
paths and one status again.

**THE SPLIT BETWEEN THE TWO ISTHMUS ROWS IS A DECISION THIS FIELD DOES NOT MAKE, taken 2026-12-02.**
It asks for a high-severity event on a rejection and for the malformed case to have "its own metric",
and what landed is ONE row for every answer that is not acceptance, `audit.sink_rejected`, carrying
the reason in its metadata, plus a SEPARATE row for `deferred`. The reason is this field's own:
`malformed-receipt` is a MEMBER of `AUDIT_SINK_REJECTIONS` rather than a fourth path, so a row of its
own would turn one question, did this destination take the row, into two counters an operator has to
add up, while `deferred` is not a rejection at all and an operator alerting on refused rows must not
be woken by a throttle. `audit.sink_deferred` is `info` rather than `high` for the same reason, and it
is emitted at all because sol advances no anchor for a deferral, so a chain of them is an off-box copy
quietly falling behind.

**AND SOL ADVANCES NO ANCHOR TODAY, which is measured rather than assumed.** Nothing in
`packages/sol/src` holds a replication checkpoint, so `through`'s consumer is a host's or a
satellite's. The field is still not decoration: leaving it out until sol had a checkpoint would break
this surface twice, once for the receipt and once for the field a checkpoint needs. What sol does with
the member is refuse to read a non-`accepted` receipt as success and report which one it got.

**THE SURFACE HAD NO BEHAVIOURAL WITNESS IN THIS PACKAGE AT ALL, measured the same day.**
`packages/sol/tests` held no spec naming `AuditLogDestination`, `AuditLogDestinationRegistry` or the
fan-out, so a published extension surface a host wires its observability into was carried,
typechecked and read by no test, which is the same hole the WORM writer had at the opening of this
wave and has the same cause: wave 2's carry subject never included test files. **What that bullet
said next was that the break therefore reached nothing in this repository, and the build refuted it
the same hour**: see the fix order's re-point, where the correction belongs. The fan-out's own
branches needed `reportSinkReceipt` to be EXPORTED to be reachable
at all, because `#fanOut` resolves the registry through `app.container.make` and returns early in a
unit process; that is WRM-04's `appendBypassRow` decision applied again, and a seam on the container
was refused for the same reason, that it puts a test-only door in front of the one resolution whose
failure must stay silent.

*Mutant.* Register a destination whose `write` returns `void`: compile error. Null mutant: the same
destination returning an `accepted` receipt registers. Runtime mutant, because a host may be plain
JavaScript: register a destination declaring `AUDIT_CONTRACT_VERSION` `1` and assert
`assertRegistrable` rejects it, which also exercises demand 47's reachability question instead of
assuming the admission check runs. Third mutant, for the residue this invariant now admits: register a
plain-JavaScript sink declaring `2` that returns `undefined`, and assert the first write records a
malformed receipt and emits, rather than advancing an anchor.

*Guard.* The compiler, the registration check, the receipt-shape probe on first write, and the scan
clause, whose emptiness before a satellite exists is stated in the field above rather than left for a
reader to notice. Production reachability: the state the receipt exists to distinguish is entered the
first time a host registers an off-box destination, which is the only reason the registry exists at
all, and `rejected` is entered on the first network failure to that destination. This is not a control
waiting for an exotic state.

*Additive or breaking.* **Breaking**, and it is a MAJOR bump of a contract version on a shipped
surface. `03-abi.md`'s ABI-07 derives that this surface must carry a version and fails when it has none;
the number `2` is an authored decision and ABI-07 does not derive it, which is worth saying because the
first draft credited ABI-07 with more than it does. Both satellite forks are deleted in the same wave,
which is where the break is paid and why it is paid once.

**WRM-07. The chain writer's tenancy-scope seam is required, and "no active scope" is a value the host states rather than an omission.**

*Statement.* Core's `worm_ledger_writer.ts:127-133` declares
`activeScopeTenantId?: () => string | undefined`, consumed at `:216-221` where the writer re-asserts
that the row's tenant equals the active scope and absent means the caller-supplied tenant is trusted;
the AI package's equivalent at `ai_audit_writer.ts:60` is non-optional. Sol's `WormLedgerWriterDeps`
declares `activeScope: () => WormWriteScope` as a required field, where `WormWriteScope` is
`{ kind: 'scoped'; tenantId: TenantId } | { kind: 'unscoped' } | { kind: 'bypass'; released: TenantId }`.
Sol also ships `solActiveScope`, the canonical implementation reading `withTenantScope`'s current id,
because the seam must stay injectable: the writer imports only `node:` builtins so it stays importable
without a booted application, which section 1 records as a property worth keeping.

**LANDED 2026-12-02, AND FOUR THINGS IN THE THREE SENTENCES ABOVE ARE THIS TREE'S RATHER THAN THE
DESIGN'S.** There is no `TenantId` brand in this repository, so both members carry a `string`:
`WormLedgerRow.tenantId` is a `string`, every chain key is derived from one, and inventing a brand
here would publish a type nothing else in sol speaks. `withTenantScope` is the wrong reader and it
names the wrong KIND of thing: in this tree it is the Lucid model mixin at `scoping.ts:139`, which
applies the tenant filter and holds no id, so `solActiveScope` reads `tenancy.currentScope()` and
`tenancy.currentId()`, the accessors SCP-01 landed with its first reader. "The writer imports only
`node:` builtins" was false of the carried body before this invariant touched it, which is worth
saying because it is the premise of the sentence it sits in: `worm_ledger_writer.ts` imports five
sibling modules, `backoffice_table.ts`, `isthmus/audit.ts`, `pg_error.ts`, `immutable_tables.ts` and
`worm_chain_key.ts`, plus `node:crypto`. The property that actually holds is the one the premise was
reaching for, and it was MEASURED rather than assumed before the seam module was written: the built
`audit/index.js`, `tenancy.js`, `scoping.js` and `worm_ledger_writer.js` all import cleanly in a bare
`node` process, so `solActiveScope` lives beside the writer in `/audit` and costs that entry nothing
it did not already have. And the fourth member, `{ kind: 'platform'; session: PlatformSessionId }`
from the extension below, landed with the other three rather than a step later, because the union is
one declaration and splitting it would have published a three-member type for one commit.

**A SECOND REQUIRED FIELD LANDED BESIDE THE SEAM AND THE INVARIANT DOES NOT NAME IT.**
`acknowledgeUnscopedAuditAppends` is a `boolean` on `WormLedgerWriterDeps`, required, because the
fail posture below is a host's decision and the writer cannot read sol's configuration: it is
constructible in a process that has booted no application, which is the property the seam exists to
preserve. Making it required rather than optional is this invariant's own argument applied to its own
flag, since an omitted acknowledgement and a declined one are the same state and that is the
collapse WRM-07 removes. The config key it mirrors is a top-level key of `MultitenancyConfig`, so
`AcknowledgementFlag` picks it up by `keyof`. Row 19 is disputed
between the two satellite lenses, and this invariant is correct under either lens: one lens asks for it
and the other holds there is nothing to ask for, so nothing is being overruled. Sol keeps the stronger
of the two forms it inherits, rather than letting WRM-01's deletion of the fork decide by attrition.

*Altitude.* Replaces a per-deployment question, "did this host wire the seam?", with a compile-time
one, and it separates three situations the current type folds into a single `undefined`: the seam that
was never wired, the scope that is genuinely absent because the append is not happening inside a
request, and the scope the caller dropped on purpose, which is the one case where the absence is
itself the thing being audited.

*Mechanism.* A closed union consumed with `assertNever`, construct two, on a required property, plus
a single choke with a source scan, construct six, on sol's own construction of the deps. The field is
required under `strict`, so it can be neither omitted nor satisfied with an explicit `undefined`, and
its return type has no member meaning "I have no answer", so a host with no scope in hand writes
`{ kind: 'unscoped' }`, which is a statement rather than a silence. The third member is what keeps the
fail posture below from eating the one append it must never eat: `recordScopeBypass` runs precisely
when the scope has been dropped, so "there is no scope because the caller dropped it on purpose" must
not be the same value as "there is no scope because we are in a cron job". The scan,
`check-worm-writer-scope-seam.mjs`, fails when any construction of `WormLedgerWriterDeps` inside sol
passes anything other than `solActiveScope`, so sol's own call sites cannot quietly answer the question
with a value they already hold. The doctor reports whether the registered writer's seam is
`solActiveScope` by reference identity, which is what makes a host that substituted its own visible
rather than merely permitted.

**THE SCAN LANDED WITH FOUR RULES AND THE ONE THIS PARAGRAPH SPECIFIES HAS NO SUBJECT, 2026-12-02.**
`packages/sol/src` holds no `new WormLedgerWriter` anywhere: the writer is published and a host
constructs it, and the only constructions in this repository are in its own spec. So rule 1 cannot go
red here until WRM-03 makes `AuditLogService` hold one, which is the same limit WRM-06's anti-fork
clause carries and is stated for the same reason. The other three have subjects today and one of them
is not in this block at all, which is the addition worth reading: **rule 4 holds the DECLARATION
required**, because the compiler enforces requiredness at every construction and never at the
declaration, so one `?` added to `activeScope` restores the carried hole in every host at once, every
construction still compiles, every test still passes, and the only thing that moves is one character
in a golden nobody is obliged to read as a security change. Rule 2 holds that
`isCanonicalWormSeam` compares with `===` against the single declaration of `solActiveScope`, since a
check reading a function's name or a property a host could set reports canonical for a seam that
answers anything, which is inert-guard form two one layer up from the echo this block is about. Rule
3 forbids the carried spelling `activeScopeTenantId` anywhere in sol including the tests. And rule
1's subject is `src` and NOT the tests, for the reason the register row recorded before the guard
existed: the mutants below construct the writer with a seam that is deliberately not the canonical
one, so a rule over the test tree would redden the witnesses it exists to protect.

**NOTHING REGISTERS A WRITER WITH SOL, SO THE DOCTOR READS A REPORT AND NOT A REGISTRY.** The clause
above says "the registered writer's seam" and there is no registration: building a container binding
whose only consumer is the doctor line that reads it would be the R4 shape one layer up. The writer
reports what it was handed, in `audit/unpublished/worm_seam_report.ts`, which imports NOTHING so the
writer's module graph does not grow a dependency on the scope reader it must stay independent of, and
the comparison happens in the check, which already holds both ends. The report answers three ways and
not two, the way `isolation/unpublished/runtime_role_report.ts` does: `undefined` means no writer was
constructed in this process, which is ordinary in a bare script and a finding in a serving one, and
is not the same as a host that wired its own seam.

The first draft cited `exactOptionalPropertyTypes`, construct eight, for this field. That was a
decorative citation and it is withdrawn: the flag changes behaviour only for properties declared with
`?`, and on a required property it forces nothing that `strict` does not already force.

*Why this is honestly weak.* One half of this is genuinely inexpressible and the other half is only
made conspicuous, and the previous draft claimed the first for both. The unwired seam has no
representation left: the current type carries three situations in one value and only one of them is
safe to trust the caller in, so one becomes a compile error and the other two become named members,
and `assertNever` on the union stops a fourth situation reaching a default branch. What is not closed
is the echo. The seam is `() => WormWriteScope` with no argument and no provenance constraint on the
`tenantId`, so a host that does not want its cron jobs refused writes
`activeScope: () => ({ kind: 'scoped', tenantId: row.tenantId })` and the writer's comparison at the
consumption site then compares a value against itself. That is inert-guard form two, the tautological
guard, and it reproduces the anchor's own sentence, "absent means the caller-supplied tenant is
trusted", behind a seam that looks wired. Branding the tenant id with request-scope provenance would
close it and is refused for a reason: the only constructor of such a brand would be sol's own scope
reader, which makes the seam pointless, and the seam exists because the writer must stay importable
without a booted application. So the mechanisms available are the scan, which forbids the echo inside
sol, and the doctor's identity report, which makes a host's substitution a line in a report rather
than an invisible choice. Both make the echo conspicuous. Neither makes it impossible.

*Fail posture.* Fail-closed by default on `unscoped`: an append arriving under `{ kind: 'unscoped' }`
is refused unless the host has set `acknowledgeUnscopedAuditAppends`, per discipline rule seven, the
refusal routes through the writer's single failure function per discipline rule five, and it emits the
named constant `guard.worm_unscoped_append_refused` with a registry row of its own, per discipline
rule six, so an operator can tell a refused cron append from a broken sink. The flag has a doctor check
so the weaker posture is chosen visibly rather than silently. **`bypass` is never refused**, by
construction rather than by the flag, because the row it carries is the one `02-boundary.md` promises
is never invisible and a fail-closed default that refuses it would turn that promise into an event,
which is exactly what WRM-04 is there to avoid. Section 8 records the `unscoped` posture as the user's
decision with refusal as the recommended default, because the argument on the other side is real and
this document should not settle it by fiat.

*Mutant.* Construct the writer without `activeScope`: compile error. Null mutant: construct it with
the seam and it compiles. Runtime mutant for the posture: append with the seam answering
`{ kind: 'unscoped' }` and the flag unset, assert the append is refused and
`guard.worm_unscoped_append_refused` fires, then set the flag and assert the append proceeds and the
acknowledgement is what the doctor reports. Third mutant, for the interaction: call `unscoped()` with
the flag unset and assert the scope-bypass audit row is still written, under `{ kind: 'bypass' }`,
rather than being refused. Fourth mutant, for the scan: wire a sol-side construction of the deps with
an inline `() => ({ kind: 'scoped', tenantId: row.tenantId })` and assert
`check-worm-writer-scope-seam.mjs` goes red; null mutant, restore `solActiveScope` and it goes green.

*Guard.* The compiler for the seam, `assertNever` for the union,
`check-worm-writer-scope-seam.mjs` for sol's own call sites, the doctor check for the flag and for the
seam's identity, and the third mutant for the exemption. Production reachability, and it is the reason
the posture is a decision rather than an obvious call: `{ kind: 'unscoped' }` is entered by every
append made outside an HTTP request, which is every scheduled job, every CLI command and every
migration that writes an audit row. `{ kind: 'bypass' }` is entered by every outermost `unscoped()`
call. Both are common states, not corners, so a fail-closed default is a real operational choice and
not a free one.

*Additive or breaking.* **Breaking** on `WormLedgerWriterDeps`. The break is invisible to type-checking
in consumer packages while that type is unexported, so this lands after WRM-01 and `03-abi.md`'s ABI-06 have
published it. Landing it before them would be a breaking change that nothing outside sol can see fail,
which is the worst of both.

**Extended 2026-09-16 by the cross-tenant review** (`REVIEW-2026-09-16-cross-tenant.md`).
`WormWriteScope` gains a fourth member, `{ kind: 'platform'; session: PlatformSessionId }`, for the
rows `08-scope.md`'s SCP-05 writes. A platform row is **never refused**, by construction and for the
same reason `bypass` is not: it is the record of an access across tenants, and a fail-closed default
that refused it would turn the promise this document exists to keep into an event. When a platform
session is active, a `bypass` row carries that session's id and principal instead of an anonymous
`system` actor.

The rows are a closed vocabulary, `PLATFORM_AUDIT_OUTCOMES = ['opened', 'refused', 'swept',
'tenant-entered', 'closed'] as const`, each written as the event `isthmus:audit:platform:<outcome>` of
`09-isthmus.md`'s `audit.platform_session` row, and their payloads are a `Record` over that array, so a
sixth outcome does not compile until it says what it carries. `opened` carries the session id, the
principal's kind and id, the granted grants, the reason, the expiry and, for a system source, its entry
and name. `refused` carries the principal as resolved, or `anonymous`, the grants asked for, the reason,
and which refusal it was: a missing hook, a request sol did not dispatch, an anonymous resolution, or
the authorizer's `refused` with its `why`. `swept` is written once per session and relation, at the
first sweep of that relation, and carries the session id, the relation, the relation's grant and the
reason the sweep gave. `tenant-entered` carries the session id, the principal, the accepted
dispositions and the reason, and it is the one outcome whose row names a tenant, so it is written under
`{ kind: 'scoped' }` into that tenant's chain, and the tenant's own audit trail says who entered its
data. `closed` carries the session id, the cause, one of `settled`, `threw`, `closed-early` and
`revoked`, and the session's duration in milliseconds.

The validated report proposed these rows in its section 1.7 and its section 3.4, and each of its fields
has a verdict here. `action` is adopted, as the outcome under the Isthmus taxonomy rather than as a
dotted name. `seq` is adopted, as the row's position in the chain WRM-10 keys, which the report assumed
without a key.
`sessionId` is adopted as the session id, which is not the secret the engine's claim carries.
`operator` is adopted as the principal, which is an operator or a system entry and not always a
person. `capabilities` is adopted as the grants. `reason` is adopted on every outcome. `ts` is the
row's own write time, which the table already carries. `durationMs` is adopted on `closed`.
`tenantIds` on a sweep row is refused, because the kernel routes a sweep's query and does not read its
result, so a list of the tenants a sweep returned is something only the reading satellite can record;
on a `tenant-entered` row the single tenant is the row's own tenant.

The platform chain is WRM-10's and a row joins it by naming no tenant, which is every outcome except
`tenant-entered`. The writer appends in its own transaction on the shared plane's connection, which
`08-scope.md`'s SCP-04 correction declares in `check-no-raw-transaction.mjs`'s ledger, and never inside
the session's platform read transaction: that transaction is read-only and refuses the append with
`25006` (**Observed**, `_evidence/review-2026-09-16/engine/RESULT.txt`, section A), and a read-write
platform transaction would tie the audit row's fate to the read's commit.

**Observed** by the review's type probe: a posture table keyed on the three members this block had stops
compiling when the fourth is added, and the chain renderer stops compiling when a third chain kind is
added. That the key is derived from the row's tenant alone is how the probe's function is written, and
no directive would fail if it were derived otherwise, so that clause is design. The member lands in
WRM-07's own step in wave 8, after WRM-01 and before WRM-03 chains the audit table; the outcome array
and its payload record land earlier, in wave 3 with SCP-05, whose rows the audit service writes
unchained until WRM-03 chains them.
**Corrected the same day** after the review's panel, which found the first version of this paragraph
placing the member inside WRM-02's step, before the type it extends is published, and deriving the chain
from the write scope where the probe derived it from the row.

**WRM-08. The canonical serialisation is pinned by bytes, every column is dispositioned, and a row this build cannot render is unverifiable rather than broken.**

*Statement.* Core's `worm_ledger_writer.ts:151-162`, `canonicalWormFields(row: WormLedgerRow, seq:
number)`, is unversioned, takes `seq` as a parameter rather than as a field of the row, and coerces
`Number(seq)` at `:154` and `Number(dbRow.seq)` at `:257`; the column is `bigint`, which the driver
hands back as a string, so those two calls are a lossy coercion sol removes rather than inherits. No
fixture in core's suite pins the canonicaliser's output bytes. Sol checks in a byte golden over the
canonicaliser, in sol's own suite, stores a `format` id on every chained row, carries `seq` as a
decimal string end to end, and adds a fifth member to WRM-02's verdict:
`{ kind: 'unverifiable'; checked: number; at: WormBreak; reason: 'unknown-canonical-format' }`.

*Altitude.* Replaces a behavioural test of the chain, which cannot see this defect at all, and that is
the argument for a byte golden rather than a round-trip spec. A refactor that changes the serialisation
keeps every behavioural test green, because the writer and the verifier change together and the new
checksums are self-consistent: write a row, verify it, intact. What breaks is every chain written
before the refactor, and it breaks silently, because a mismatch on an old row is indistinguishable
from tampering, which is the one thing the chain exists to report. A byte golden is the only spec that
fails at the moment of the change rather than months later in front of an auditor who cannot be told
whether the row was altered or the code was.

*Mechanism.* Five parts, and the first two are what the two previous drafts got wrong in opposite
directions. First, the type question is settled rather than left ambiguous, because both previous
drafts wrote `keyof WormRow` without saying which row that was and neither reading was satisfiable.
There is one persisted type, `WormLedgerEntry`, which extends the caller-supplied `WormLedgerRow` with
`id`, `seq`, `checksum`, `prevChecksum` and sol's new `format`. `seq` is a field of the entry and is a
decimal `string`, not a `number`, with the driver's numeric parsing left off for that column.

Second, every key of the entry is dispositioned, once, in one map:

```ts
type ChecksumDisposition =
  | { readonly kind: 'canonical'; readonly render: (e: WormLedgerEntry) => string }
  | { readonly kind: 'excluded'; readonly why: string }

export const CHECKSUM_DISPOSITION = { /* one entry per key */ }
  as const satisfies Record<keyof WormLedgerEntry, ChecksumDisposition>
```

A column added to `WormLedgerEntry` is a compile error at that map until somebody says either how it
renders or why it is out, and `why` is a string a reviewer reads in the diff. `id`, `checksum`,
`prevChecksum` and `format` are `excluded`, with `format` excluded on purpose: a stored format id
flipped to another member of `CANONICAL_FORMATS` makes verification recompute under a different
canonicaliser and report `broken`, which is the correct answer, since editing a stored row is exactly
what the chain exists to report.

Third, the ordered array is `CANONICAL_WORM_FIELDS`, declared
`as const satisfies readonly (keyof WormLedgerEntry)[]` so a stray name is a compile error, carrying
core's eight elements in core's order with `seq` in position two. Order is not type-checkable and is not
claimed to be; the golden is what pins it. **Extended 2026-09-16** by the cross-tenant review
(`REVIEW-2026-09-16-cross-tenant.md`): nine elements once WRM-10 lands, the ninth being `chain`, whose
position the golden pins like the others, and whose disposition is `canonical`. What is type-checked is
that the array and the map's `canonical` keys are the same set, in both directions, by an
`Exclude`-to-`never` assertion consumed by a `const`. Without it the array is closed against deletion and
open against addition, and a new audit column falls outside the checksum while the golden stays green,
because the fixture row does not carry it.

Fourth, the golden is a checked-in fixture compared byte for byte over a `Buffer`, not a parsed
comparison, because a parsed comparison is insensitive to exactly the changes at issue: key order,
separator choice, numeric formatting and Unicode normalisation. The fixture's contents are part of this
invariant rather than an implementation detail: it carries at least one row whose `seq` is above
`Number.MAX_SAFE_INTEGER` and one pair of rows differing only past 2^53. Those rows are constructible
only because `seq` is a string, which is why the type change is in this field and not in a footnote:
with `seq` typed `number` the two rows are the same literal and `String(seq)` and `String(Number(seq))`
emit identical bytes, so the second mutant below could not go red and the whole fixture would be
decoration. Whether any production chain reaches that length is unmeasured, and the fixture rows cost
nothing either way.

Fifth, the format id is parsed at the database boundary and then dispatched, in that order, because
the boundary is the same shape as WRM-05's and gets the same treatment:
`parseCanonicalFormat(raw: unknown): { kind: 'known'; value: CanonicalFormat } | { kind: 'unknown';
raw: unknown }`, whose `unknown` branch is the only constructor of
`{ kind: 'unverifiable'; reason: 'unknown-canonical-format' }`. Only a `known` value reaches
`Record<(typeof CANONICAL_FORMATS)[number], Canonicaliser>` with `assertNever`, construct one, so a
build that no longer contains an old format cannot quietly recompute an old row with the current one.
Without the parser the stored id arrives typed `string`, `noUncheckedIndexedAccess` adds no `undefined`
to a mapped type with literal keys, and `CANONICALISERS[stored as CanonicalFormat] ?? current` is one
line away, which recomputes an unknown-format row with the current canonicaliser and reports it as
`broken`: the false accusation of tampering the fail posture calls the worst outcome available.

*Why the pattern becomes inexpressible, and where it forces only a declaration.* A serialisation change
cannot be a silent change, because the fixture's bytes are in the diff and the reviewer is looking at
the exact thing that changed, and a column added to the entry cannot reach the writer without reaching
the disposition map. If the change is intended, the deliverable is a new format id and a second golden,
with the old canonicaliser retained; deleting it is then also visible in the diff. WRM-02's `Record` over
the closed verdict kinds carries the last part: adding the fifth member is a compile error at every
consumer, so nobody can keep a reader that has no way to say "I could not recompute this row". The
honest limit is that the disposition map forces a **declaration**, not a correct one: a new column
declared `excluded` with a careless `why` is outside the checksum and compiles. What the map removes is
the silent case, where a column joins the table and nobody was asked. That is a smaller claim than the
previous draft's and it is the one the type actually supports.

One further limit belongs here rather than in a footnote: `Record<keyof WormLedgerEntry, V>` is
construct one's shape with `keyof` an interface as the closed key source rather than an `as const`
array, and the catalogue in `00-foundation.md` section 5 lists only the array form. It forces the same
thing for the same reason, and discipline rule 12's caution does not apply, because an interface's keys
are closed where an exported union's members are deliberately not. Since section 5 says a document may
claim a compile-time forcing function "only with one of these", this document names the difference
rather than citing construct one and hoping nobody checks, and the companion edits record that a ninth
row in the catalogue is owed to `00-foundation.md`, which is that document's change and not this one's.

*Fail posture.* `unverifiable` is neither intact nor broken, and it is reported on its own line for the
same reason `incomplete` is in WRM-02. Reporting an unrenderable row as broken would be a false accusation
of tampering, which is a worse failure than admitting the build cannot answer, and it is the failure
an operator is least equipped to unpick.

*Mutant.* Reorder two fields in `CANONICAL_WORM_FIELDS`: the golden goes red on bytes while every chain
spec stays green. Both halves are the assertion. The green half is what makes the golden the only
control that sees this class, and a mutant that also reddened the chain specs would mean the golden was
redundant. Second mutant: render `seq` through `Number` rather than from its decimal string, and assert
the golden goes red, which it can only do because of the fixture rows and the string type named in the
mechanism. Null mutant for it: restore the decimal rendering and the golden is byte-equal. Third
mutant: write a row under format `1`, remove `1` from `CANONICAL_FORMATS`, verify, and assert
`unverifiable` rather than `broken`. Fourth mutant, for the set-equality assertion and isolated from
the disposition map on purpose: add a column to `WormLedgerEntry`, give it a `canonical` disposition
with a renderer, and leave `CANONICAL_WORM_FIELDS` alone; assert the build fails at the set-equality
assertion. Null mutant: add the name to the array and the build is green. The previous draft's version
of this mutant added the column and nothing else, which reddened the disposition map and the assertion
in the same compilation, so it could not attribute its failure to the control it named, which is
inert-guard form four. Fifth mutant, for the map itself: add the column with no disposition entry and
assert the build fails at `CHECKSUM_DISPOSITION`. Sixth mutant, for the parser: write a `format` value
outside `CANONICAL_FORMATS` directly into the column and assert `unverifiable` with
`reason: 'unknown-canonical-format'`, not `broken`.

*Guard.* The golden runs in sol's own unit suite, which is the part of the demand that matters: a
fixture living inside conto would pin core's canonicaliser from a suite that does not gate a change to
it, so the refactor it exists to catch would land green. Reachability, in three parts. The golden's
state is entered by any refactor of the writer and by every deployment holding rows written before one.
The disposition map's state is entered by every column ever added to the audit tables, which WRM-03 is
already doing. The `unverifiable` member was **unreachable in the previous draft** and the parser is
what changes that: with one format in existence, a build that cannot render a stored id arises either
when somebody deletes a retained canonicaliser, which the retention rule forbids, or when the stored
value is not a member of the vocabulary at all, which a hand-edited or corrupted row reaches without
anybody breaking a rule. The second path is why the parser is a mechanism and not a formality. The
claims in the altitude and mutant fields that a refactor "keeps every behavioural test green" are
readings, not observations, and `19-verification.md`'s VRF-03 is where they become observations; the
companion edit below adds the row, and until that row exists the green half of the first mutant is a
reading like the rest of the bundle.

*Additive or breaking.* **Breaking on `WormVerifyResult`'s consumers** and **breaking on
`WormLedgerEntry`**, and additive in the rest: a fixture, a spec, a disposition map, and a `format`
column with a default. Two breaks, and both are paid inside WRM-02's wave rather than separately. The
verdict break is the one WRM-02 already makes. The entry break is `seq` moving from `number` to a decimal
string, which is a change to a type WRM-01 publishes, so it lands before or with the publication rather
than after it, for WRM-07's reason exactly: a break nothing outside sol can see fail is the worst kind.

**LANDED 2026-12-02, IN ONE COMMIT WITH WRM-02 AND WRM-10, SO THE FORMAT IS BORN WITH THE CHAIN KEY.**
`CANONICAL_WORM_FIELDS` carries nine elements with `chain` appended ninth, `CHECKSUM_DISPOSITION` is
total over the entry's thirteen keys with four excluded, `CANONICAL_FORMATS` is `['1']`,
`parseCanonicalFormat` is the only constructor of `unverifiable`, and `canonicalUnder` dispatches
through a `switch` with `assertNever` rather than a `Record` lookup, for the reason this block names:
`CANONICALISERS[stored] ?? current` is one line away from a lookup and no distance at all from a
`switch`. The golden moved at every record and `WORM_CANONICAL_GOLDEN_REWRITE=1` rewrote it and failed
the run, so the bytes arrived as a reviewed diff.

**SECTION 7's OWED `tsc` CHECK ON THE TWO SPELLINGS IS ANSWERED, AND THE ANSWER IS THE OPPOSITE OF THE
ASSUMPTION IT WAS RUN ON.** `as const satisfies Record<keyof WormLedgerEntry, ChecksumDisposition>`
compiles and forces what it says: a column with no entry fails at the map with `TS1360` and nothing
else. The set-equality assertion was written `[Exclude<A, B>] extends [never]` on the belief that the
naked `Exclude<A, B> extends never ? true : never` INVERTS, distributing over a `never` checked type
and failing exactly when the sets agree. **It does not.** Distribution needs the checked type to be a
naked type PARAMETER, and `Exclude<A, B>` resolves before the outer conditional sees it, so all three
states were planted and measured: naked with the sets agreeing compiles, naked with a mismatch fails
`TS2322`, wrapped with the same mismatch fails `TS2322` at the same line. The wrappers stay because
`[X] extends [never]` is correct in every position rather than only in this one, and the code says in
those words that they buy nothing today. **The two directions also need DIFFERENT plants**, which the
mutant field did not say: a name in the array the map calls `excluded` fires one constant and a
`canonical` disposition the array lacks fires the other.

**AND THE FOURTH MUTANT HAD TO BE RE-CUT, WHICH IS THIS BLOCK'S OWN WARNING LANDING ON ITS OWN
MUTANT.** Written as one swap, adding the `canonical` disposition without adding the column to
`WormLedgerEntry`, it reddened the map at `TS2353` AND the assertion at `TS2322` in the same
compilation, which is the inert-guard form four this field already names about the PREVIOUS draft's
version. It is two swaps now, and the column is OPTIONAL: required, it reddens every construction of
an entry as well, so the run could not say whether the control under test caught anything. With the
column optional and declared, mutant 4 fails at the assertion alone and mutant 5 at the map alone.

**WRM-09. The unique-violation retry names the constraint it retries, and an unrecognised 23505 is surfaced rather than retried.**

*Statement.* Core's `worm_ledger_writer.ts:177-179`, `isUniqueViolation`, is
`(error as { code?: string } | null)?.code === '23505'`, consumed by the three-attempt loop at
`:282-320`, and the driver already carries `constraint` while core narrows on it nowhere, across six
ad-hoc probes in its source with no shared parser. Sol has one parser,
`parsePgError(error): { kind: 'pg'; sqlstate: PgSqlState; constraint?: string } | { kind: 'not-pg' }`,
and the retry predicate takes the constraint it is willing to retry as a required argument, read from
one constants module.

*Altitude.* Replaces six ad-hoc probes with one parser, and replaces a predicate that answers a
question nobody asked, "was something unique violated", with the one the loop actually needs, "did my
own sequence collide". The per-call-site fix is to add `&& constraint === '...'` at this one loop; the
altitude fix is that the question cannot be asked without naming a constraint, so the next loop
somebody writes inherits the discrimination.

*Mechanism.* Two constructs, one runtime check, and one claim withdrawn. A result object rather than a
bare cast, construct four: `parsePgError` returns a union whose `not-pg` member has no `sqlstate`, so
the retry predicate cannot be reached without a parse. A single choke with a source scan, construct
six: `check-no-bare-sqlstate.mjs` fails, anywhere outside the parser and constants modules, on four
clauses. On any five-character SQLSTATE-shaped string literal. On any type assertion whose target names
`code`, `sqlstate` or `constraint`. On any member access named `.code`, `.sqlstate` or `.constraint` on
a value bound by a `catch`. And, the clause the previous draft credited itself with and did not have,
on any string literal in the constraint argument position of the retry predicate, so
`retryOnConstraint(parsed, 'worm_ledger_tenant_seq_uniq')` fails CI and only an identifier imported
from the constants module passes. Without that fourth clause the sentence "the constants module is the
only place a constraint name may be written" was prose: a constraint name is longer than five
characters, is not an assertion and is not a catch-bound member access, so it passed all three of the
clauses that existed. The residue the fourth clause does not cover is a constraint name written inside
a raw SQL string somewhere else in sol, which no name-shaped scan over identifiers can see.
`exactOptionalPropertyTypes`, construct eight, is cited here and only here, on `constraint?: string`,
where it does real work: an explicit `constraint: undefined` is a type error, so "the driver reported
no constraint" cannot be spelled two ways.

**Withdrawn: the claim that a shared constant makes a rename fail to compile.** That is single-sourcing,
not construct seven, and there is no derived second value; worse, migrations in this platform ship as
stubs published into the host, which is why demands 53 and 54 exist at all, so a `.stub` is outside
sol's typecheck and a host's already-published copy created the constraint under whatever name shipped
that day. What replaces the claim is a runtime control and it is named as one rather than dressed as a
construct: a boot-time check reads `pg_constraint` for the ledger table and **fails boot** when no
constraint exists under the expected name, so a rename that reached the stub and not the constant, or
the constant and not a host's existing table, is a boot failure rather than a silent no-retry. That is
discipline rule 4's boot-time shape check, which `00-foundation.md` section 5 does not list among the
eight, and calling it a derivation would be the same overclaim in a new coat: nothing here is computed
from anything, a constant is compared against what the database reports. **Corrected 2026-09-16** by
the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`): the check compares the constraint's
columns and type, read from `pg_constraint.conkey` and `contype`, and not its name, under WRM-10; a name
alone passes a host that renamed an old `(tenant_id, seq)` constraint to the expected name, and the name
this block uses as its example, `worm_ledger_tenant_seq_uniq`, is not even the old stub's, which is
`worm_ledger_tenant_seq_uq` (`create_worm_ledger_table.stub:40`).

*Why the pattern becomes inexpressible, and where it is only made harder.* The predicate has no
signature that can be called without saying which constraint, so "is this a unique violation" is not a
question sol's own code can ask. Asking the error object directly is where honesty is owed:
`00-foundation.md` section 5 records that `useUnknownInCatchVariables` is `false`, so `catch (error)`
is typed `any` and nothing in the type system objects to `error.code`. A scan over an `any`-typed catch
cannot be complete, and this one is not: a call site written
`catch (error) { if (error.code === PG_UNIQUE_VIOLATION) ... }`, importing the constant, has no literal
and no cast, and is caught only by the third clause, the one matching member access on a
catch-bound name. A value copied out of the catch binding into another variable first defeats even
that. The scan makes the cheap spellings fail CI and makes the expensive ones conspicuous; it does not
make them impossible, and the parser is the reason nobody has to write them.

*Fail posture.* Fail-closed on ambiguity. A 23505 whose constraint is not the sequence constraint, and
a 23505 with no constraint reported at all, are not retried; they are surfaced. Retrying an unrelated
collision three times against an append-only chain spends the budget the real collision needs and can
mask it. The availability cost of that choice is named rather than hidden: if a driver upgrade stopped
populating `constraint`, appends under contention would stop retrying and start failing, so the parser
emits a named-constant metric for "23505 with no constraint" and the doctor reports it, per discipline
rule six. That is what turns a gradual regression into a visible one.

*Mutant.* Add a second unique constraint to the ledger table, violate it, and assert the write
surfaces rather than consuming three attempts. Null mutant: violate the sequence constraint and assert
the retry still happens. Both need a real PostgreSQL, and the pair is worth having precisely because
the two statements differ only in which constraint they hit, which is the exact discrimination the
current predicate cannot make. Second mutant, for the boot check: drop the expected constraint and
assert boot fails naming it, rather than the writer silently never retrying. Third mutant, for the
fourth scan clause: pass the constraint name as a string literal at the retry call site and assert
`check-no-bare-sqlstate.mjs` goes red; null mutant, import the constant and it goes green.

*Guard.* The scan, the boot check, and the two mutant pairs. Production reachability, and this one
needs an honest answer rather than a confident one: the 23505 path itself is live, because the retry
loop exists for collisions that happen. The new branch, the unrecognised constraint, is unreachable
today, since the ledger table carries one unique constraint. It becomes reachable the day somebody adds
a second, and that is the argument for landing it before then rather than after: a control added in the
same change as the constraint it discriminates is a control nobody has watched fail. The boot check's
state, by contrast, is reachable on any host whose already-published stub named the constraint
differently, which is a state sol cannot see from here and cannot rule out.

*Additive or breaking.* Additive to sol's types, and **operationally breaking for a host whose existing
ledger table carries the constraint under a different name**, which now fails boot instead of silently
never retrying. That is the intended behaviour and it is still a break, and it is the reason the boot
failure message names the constraint it looked for rather than saying the check failed.

**LANDED 2026-12-02, AND WHAT IT DRAGGED IN IS WRM-10's FAIL POSTURE.** `isolation/pg_error.ts` holds
`PG_SQLSTATE`, `parsePgError`, `retryOnConstraint` and `PG_RETRYABLE_CONSTRAINTS`;
`audit/chain_constraint.ts` holds the boot check as a pure verdict over catalog rows and
`audit/unpublished/chain_constraint_read.ts` reads the catalog; `scripts/check-no-bare-sqlstate.mjs`
is the scan with its four clauses and 22 self-test cases. The retry answers a FOUR-member verdict
rather than a boolean, which is what makes the fail posture's named cost reportable at all: the
frozen predicate answered `false` to "another constraint", "another SQLSTATE" and "no constraint
reported" alike, and the third of those is the one that regresses in silence.

**TWO OF THE SCAN'S FOUR CLAUSES ARE NARROWER THAN THIS BLOCK WRITES THEM, AND THE NARROWING IS A
MEASUREMENT.** Clauses 2 and 3 are written here over "`code`, `sqlstate` or `constraint`". Run that
way over this tree the first time, the gate reported ELEVEN violations of which TEN were not
PostgreSQL at all, because `code` is Node's universal error property: six `as { code?: string }`
assertions reading an `ERR_*` or an `ECONN*`, and one site labelling a health failure with whatever
code it finds. Declaring ten rows on the first run of a rule about PostgreSQL is the
allowlist-on-day-one shape WRM-05's own scan records avoiding by being scoped to `pg_trigger` rather
than to `pg_class`. So the subject is `sqlstate` and `constraint`, which are PostgreSQL's and nobody
else's, plus `.code` where the COMPARISON says the value is a SQLSTATE, which is clause 1's literal or
a reference to `PG_SQLSTATE`; that second form is the one spelling clause 1 cannot see, because
importing the constant leaves no literal behind, and this block already names it as the residue.
**The eleventh violation was real and is repaired rather than declared**: `rls_boot_probe.ts` compared
`(error as { code?: unknown })?.code !== '22023'`, a cast asserting a shape it did not check against a
SQLSTATE in no vocabulary.

**AND CLAUSE 1 IS ABOUT READING A SQLSTATE AND NOT ABOUT RAISING ONE**, which is what let it land with
no allowlist. Sol WRITES `USING ERRCODE = '42501'` twenty-odd times inside the DDL `plane_migration.ts`
renders; those are text the database reads, not a code sol compares against an error it caught. The
clause requires the literal to sit in a comparison or a `case`, and one `=` inside a template literal
is neither.

**THE BOOT CHECK IS SPLIT INTO A VERDICT AND A READ, AND THAT SPLIT IS WHY ITS THREE REFUSALS HAVE
WITNESSES.** This block says the check needs a real PostgreSQL; the verdict does not. `chain_constraint.ts`
is a pure function over `{ name, contype, columns }` rows, so a spec hands it the absent constraint,
the renamed old one and the wrong type without a database, and the engine-shaped part is the catalog
query alone. **A fourth outcome had to be invented and it is not a verdict**: a read that FAILS is
none of the three states this check refuses on, so refusing on it would name a constraint over a
database that did not answer, and passing silently would be R6. It warns, with what the driver said,
and the correction `06-isolation.md` records for the derived connection ceiling on 2026-11-05 is OWED
here too and declared rather than built: nothing looks again, because the path that proves the
database is back is a tenant connection and this check has no claim on one. A ledger table that does
not exist is `no-table` and refuses nothing, since a host that has not run the migration has no chain
to protect and refusing would make sol unbootable on a fresh install before its own migrations ran.

**ONE PLANT SURVIVED AND THAT IS THE MOST USEFUL THING IN THE PASS.** Deleting the writer's emission
of `guard.worm_retry_unattributed` left the whole suite at its floor of five: the one arm of this
block's fail posture that can regress without anybody noticing had no witness at all. The emission is
the whole of "that is what turns a gradual regression into a visible one", and an emission nobody
reads is the R4 shape one layer in. Four tests read the counter now, through the same
`snapshotIsthmusCounters().rejected` shape `behavior_scope_bypass_audit.spec.ts` already uses, and the
re-planted mutant dies by name. **The fake that reaches that arm got it wrong first too**: it wrapped
the connection's `rawQuery` and handed the transaction callback the UNWRAPPED client, so the writer,
which does every statement inside `client.transaction(...)`, was never intercepted at the one seam
under test. That showed up as four reds rather than four greens, which is the direction that gets
looked at.

**WRM-10. A chained row names the chain it joins as a closed value, and a nullable column is never a
chain key.**

*Statement.* `WormLedgerEntry` gains `chain: WormChainKey`, where `WormChainKey` is
`{ kind: 'tenant'; tenantId: TenantId } | { kind: 'platform' }`, rendered by one function into a
`chain_key text NOT NULL` column as `tenant:<id>` or `platform`. The chain a row joins is derived from
the tenant the row names and from nothing else: a row that names a tenant joins that tenant's chain
whichever write-scope member wrote it, a bypass row about tenant B included, and a row that names no
tenant, a platform row under WRM-07's fourth member, a tenantless bypass or admin action, joins the
platform chain. The uniqueness WRM-09's retry depends on is `UNIQUE (chain_key, seq)`. The writer
serializes a chain's tail read and append on an advisory lock keyed on the chain key: until
`15-egress.md`'s EGR-07 allocator lands in wave 9, with the old writer's own single-key spelling,
`pg_advisory_xact_lock(hashtext(prefix || chain_key))` (`worm_ledger_writer.ts:287-289` keys it on the
tenant today), and from wave 9 through `advisoryLockKey('worm_ledger', chainKey)`, the WORM key EGR-07
already names. WRM-09's boot check finds the constraint by what it is, a unique constraint whose columns
are exactly `chain_key` and `seq`, read from `pg_constraint.contype` and `conkey`, and not by its name,
since a host's table may carry the old `(tenant_id, seq)` constraint under whatever name its stub
shipped. Added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`), and corrected
the same day after its panel, which found the first version assigning a bypass row to both chains,
keying the lock through an allocator that lands a wave later, naming the disposition by its column
rather than its field, and checking the constraint by name.

*Altitude.* Replaces the per-table decision about what a missing tenant means to the chain, which the
old tree never took because its one chained table, `worm_ledger`, has a `NOT NULL` tenant, while the
table WRM-03 chains next has a nullable one. It also replaces the option of making the null the key,
which is `01-diagnosis.md`'s condition two written into a unique index.

*Mechanism.* The catalogue's second construct: the renderer is a closed `switch` with `assertNever`, so a
third chain kind stops compiling there, and `WormChainKey` has no member for "no chain". **Observed** by
the review's type probe: `null` is refused as a key, and a third kind stops the renderer compiling; the
derivation from the row's tenant alone is the probe's function as written, which no directive tests, and
the mutant field's spec is what would. The engine half is a `NOT NULL` column under a unique
constraint, **Observed** against PostgreSQL 17.3 (`_evidence/review-2026-09-16/engine/RESULT.txt`,
section W): `UNIQUE (tenant_id, seq)` over a nullable tenant admits two rows at `seq` 1 of the null
chain, `UNIQUE (chain_key, seq)` refuses the second with `23505`, and the catalog read a boot check
needs returns the constraint's columns and type as `{ cols: ['chain_key', 'seq'], contype: 'u' }`.
PostgreSQL 15's `UNIQUE NULLS NOT DISTINCT` also refuses the duplicate, observed on 17.3, and is not
taken, because it keeps the null as the key and ties the chain's integrity to a server version.
`CHECKSUM_DISPOSITION` under WRM-08, keyed on the entry's fields, disposes of `chain` as `canonical`,
rendered through the same function as the column, so the chain a row claims to belong to is inside its
checksum, and `CANONICAL_WORM_FIELDS` carries nine elements where WRM-08 counted core's eight, the ninth
being `chain`, whose position the golden pins.

*Why the pattern becomes inexpressible, and what stays expressible.* A chained row with no chain has no
representation in the type and no row in the table, and two rows at one position of one chain have no
row either. What the key does not decide is whether a writer computed it honestly: a writer that renders
a tenant's row into the platform chain compiles, and only the derivation's single function and its spec
stand in its way. And every row that names no tenant, across the whole deployment, serializes on one
lock: the platform chain is one tail, so its append rate is bounded by one lock's throughput, which is
acceptable for session openings, closings and sweeps and would not be for a per-request row, which is
why section 8's decision 10 writes none.

*Fail posture.* Compile failure for a key with no chain, `23505` at the engine for a duplicate position,
which WRM-09 retries only for its own constraint, and boot failure when no unique constraint over
exactly `(chain_key, seq)` exists.

*Mutant.* Red first, against the old shape: a nullable tenant under `UNIQUE (tenant_id, seq)` takes two
rows at `seq` 1 (observed). Render the platform chain as `null`: compile failure (observed). Add a third
chain kind without rendering it: compile failure (observed). Drop the unique constraint: WRM-09's boot
check refuses. Rename the old `(tenant_id, seq)` constraint to the expected name on a fixture table
that also has `chain_key`: the boot check still refuses, since the columns are wrong. Move `chain` to
`excluded` in the disposition map: WRM-08's golden goes red. Derive the key from the write scope rather
than the row, and write a bypass row about tenant B from tenant A's scope: the spec that asserts the row
joins B's chain goes red. Null mutant: two chains, one tenant and the platform, each take `seq` 1.

*Guard.* The compiler; `worm_chain_key.spec.ts` in the fault-injection tier, which is the review's
section W promoted and creates the constraint from the stub's rendered output; WRM-09's boot check with
a spec for the misnamed constraint; and WRM-08's golden.

*Anchors.*
- `exhaustive` `packages/sol/src/audit/worm_chain_key.ts` must contain `WormChainKey`
- `spec` `packages/sol/tests/@integration/fault_injection/worm_chain_key.spec.ts` must contain `chain_key`

*Additive or breaking.* Breaking on `WormLedgerEntry`, which gains a required field, and on the
`worm_ledger` and `tenant_audit_logs` tables, which gain a column filled from each existing row's tenant
before it becomes `NOT NULL` (WRM-03's extension) and a unique constraint over it; all of it is paid in
WRM-02's wave beside WRM-08's two breaking halves, so the canonical format those halves introduce is
born with the key. The golden section 5 takes first, over today's canonicaliser, is unaffected, since it
pins the format that existed before any of the three.

**THE TYPE AND CANONICAL HALVES LANDED 2026-12-02 AND THE ENGINE HALF HAS NOT.** `WormChainKey` lives
in `packages/sol/src/audit/worm_chain_key.ts` with `renderChainKey`, `chainKeyOf` and `parseChainKey`;
`WormLedgerEntry` carries `chain`; the canonical array carries it ninth; the writer derives it from
the row's tenant alone, keys its advisory lock on it rather than on the tenant, and reads it back from
the stored column. The migration stub renders `chain_key text NOT NULL` with
`UNIQUE (chain_key, seq)`. **What is still owed is the half a unit suite cannot witness**: the backfill
over a table that already holds rows, WRM-09's boot check reading `pg_constraint.conkey` and `contype`,
and the engine measurements, all of which are this wave's next step beside WRM-11's ledger half.

Three things diverge from the paragraphs above and each is in the code where a reader meets it.
**`parseChainKey` is a reader this block never named**, and it is needed for the same reason WRM-08's
format parser is one column over: `chain_key` is `text`, so what comes back out of it is a `string` and
not a member of anything, and a verifier that split on the colon and trusted the halves would read a
hand-edited `tenant:` as a tenant whose id is the empty string and `platform:x` as the platform chain.
Its refusal is a fifth reason on WRM-02's `unverifiable` verdict, `unknown-chain-key`, which WRM-08's
own list could not have carried because this column did not exist when it was written. **The chain is
read from the STORED column and never re-derived from `tenant_id`**, which is the half that makes
verification mean anything: re-deriving would recompute the key the writer SHOULD have written and hash
that, so a row whose stored `chain_key` says `platform` while its `tenant_id` names a tenant would
verify clean, which is the one disagreement the column exists to make visible. The mutant for it is
re-derivation at verify, watched reddening two tests by name. **And the platform arm is unreachable
from the ledger's own writer**, because `worm_ledger` declares a `NOT NULL` tenant, so the only thing
in the tree that pins `platform`'s rendering is a golden record put there for it, until WRM-03 chains
the nullable-tenant table. That is ISO-04's shape named rather than hidden.

**Extended 2026-09-18 by the referential-integrity pass**
(`DECISION-2026-09-18-referential-integrity.md`), because that pass first proposed a rule this
invariant contradicts and three of its five lenses found it independently. The rule was that every
uniqueness constraint on a per-tenant shared-plane relation carries ISO-01's declared tenant column; the
uniqueness here is `UNIQUE (chain_key, seq)` and WRM-09's boot check requires exactly those columns, so
on every host, from its first boot, one boot read would have reported what the other requires, and the
repair would have re-opened the defect this invariant closed (**observed**,
`_evidence/decision-17-2026-09-18/engine/g6_mutants.txt`, G6-S1 and G6-S2). The uniqueness rule is
declined for that reason among three, which `06-isolation.md` section 7's decision 18 carries. What
this invariant owes in return is the sentence that says why the chain key is not the defect it looked
like: `chain_key` is rendered from the row's tenant alone, so two rows that collide on it are the same
tenant's, and the runtime role holds `SELECT` on a member of `IMMUTABLE_TABLES` and nothing else, so
no caller can collide with it at all. ISO-17's inventory reads that privilege rather than a list of
table names, which is why these two relations are absent from it without being named in it, and why
granting the runtime role `INSERT` on one brings the line back [G6-S3, G6-S4]. **That holds on a host
whose chain tables have the owner this invariant asks for, and not on the one class of host that
declines it.** Under `isolation.acknowledgeServingRoleOwnsAuditChain` the serving role owns them, so it
holds the write privilege by ownership and both chain keys appear in ISO-17's inventory as a permanent
line whose only inferable repair WRM-09 refuses (**observed**,
`_evidence/decision-17-2026-09-18/engine/g8_closing_round.txt`). ISO-17's eleventh weak place carries
it, and it is written here too because the sentence above is this invariant's and a reader meets it
here first.

**WRM-11. A row reaches a chain table through one append function the table's owner defines, the
runtime role holds no write privilege on the table, and the engine admits the append whatever claim
the writing transaction carries.**

*Statement.* The subject is `IMMUTABLE_TABLES`, WRM-05's array, so the rule reaches every table sol
chains and no other. Both members are per-tenant shared-plane relations sol owns: in the old tree
`tenant_audit_logs` is created in the `backoffice` schema with a nullable tenant
(`create_tenant_audit_logs_table.stub:12`) behind a model that extends `BackofficeBaseModel`
(`models/satellites/tenant_audit_log.ts`), and it is on the old RLS stub's table list
(`enable_rls_backoffice_isolation.stub:35`); `worm_ledger` is created in the same schema with a
`NOT NULL` tenant (`create_worm_ledger_table.stub:12`). Under `06-isolation.md`'s ISO-01 extension they
declare `tenantNull: 'unattributed'` and `'not-null'` respectively, and both declare
`platformRead: { grant: 'audit:read' }`, a grant sol declares because sol enforces it. For each member,
the runtime role holds `SELECT` and nothing else, `INSERT`, `UPDATE`, `DELETE` and `TRUNCATE` explicitly
revoked (`REVOKE ALL` from `PUBLIC` and from the role the runtime connection's configuration names,
written into the migration and not left to an assumed end state, since `ALTER DEFAULT PRIVILEGES` on the
schema can grant DML on a table created after it and `08-scope.md`'s SCP-05 migration therefore revokes
the ledger the same way; panel 3, advocate-2); every append goes through one function per table,
`sol_audit_append(...)` for the audit log and the writer's own for the ledger, each `SECURITY DEFINER`,
owned by the table's owner, which `06-isolation.md`'s ISO-15 keeps a different role from the runtime role
and one the runtime role is not a member of, created with `SET search_path = pg_catalog, pg_temp` and
every name in its body qualified, `EXECUTE` revoked from `PUBLIC` and granted to the runtime role; the
table's only `INSERT` policy is scoped `TO` the owner; its tenant policy is `FOR SELECT` only, never the
old stub's `FOR ALL`, which ISO-09's default install therefore does not put on either member; its second
`SELECT` policy is `06-isolation.md`'s ISO-13 platform policy under `audit:read`; and a third `SELECT`
policy, scoped `TO` the owner with `USING (true)`, lets the append function read the chain's tail,
because that function runs as the owner and `FORCE` binds the owner (the review's O0b), so without it the
tail read returns no row under the two claim-bound policies, every append computes `seq` 1, and the
second append to any chain collides at `23505`, which fails the chained writer closed and loses every row
after the first (**observed**, `_evidence/review-2026-09-16/engine/RESULT.txt`, A10 and A11: successive
appends chain to `seq` 1 then 2 while the runtime role still reads only its own tenant, and the owner
read removed is mutant M17). That owner read does not widen what the runtime role sees, since it is
scoped to the owner and ISO-15 keeps the runtime role out of the owner. The tail read WRM-03's chained
writer needs before an append is that same owner-defined definer read, since a chain's last row may
belong to a claim the writing transaction does not carry, and it is never a function the runtime role may
call for a tail, which would report every chain's length. ISO-13's renderer emits no platform `INSERT` or
`DELETE` policy for a member of this array, whatever its `tenantNull`, because the renderer reads the
array, and it emits the owner-scoped `INSERT` policy this paragraph requires, which it did NOT do between
wave 4 and 2026-12-01: with that policy missing and `FORCE` binding the owner, the engine admitted no
append to either chain table at all and refused every one `42501`, the one `sol_audit_append` performs as
the owner included, which is this invariant's own floor refusing the rows it exists to keep (**observed**,
`_evidence/wave8-2026-12-01/RESULT.txt`, W1-08 to W1-10 with W1-11b separating that refusal from an absent
claim; repaired and re-measured in `_evidence/wave8-2026-12-01/RESULT-w2.txt`). The clause was right and
unenforced for eleven weeks, and what hid it is in section 7: the renderer's own spec asserted the
policy's ABSENCE as correct, over rendered text that no engine in this repository executes.
A boot check reads `has_table_privilege` for the runtime role on every member and refuses the boot
when the role holds any write privilege, naming the table and the privilege, and it reads `relowner` and
`pg_has_role(current_user, relowner, 'MEMBER')` in the same query and refuses when the runtime role owns a
member or is a member of its owner, naming the table and the ownership. The privilege refusal names no
flag. The ownership refusal names `06-isolation.md`'s `acknowledgeServingRoleOwnsAuditChain`, its own and
not the shared plane's, because the closing round over this pass established that the split's first step
needs a credential the host class that flag serves does not have; ISO-15 carries that reasoning.
**Rewritten 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`). Until that date this paragraph carved
out one host shape on purpose, the host whose runtime role owns the chain tables, admitted it under the
shared plane's decline flag, called it the weakest posture sol admits and said the audit trail there had
no integrity guarantee at all. The carve-out is deleted: such a host is no longer a carve-out inside this
invariant but a declared posture with its own flag and its own doctor line, and
`06-isolation.md`'s section 7 decision 13 carries the argument. On that host both losses stand
together, the integrity and the confidentiality of the chain, which the carve-out named only half of.
Three things forced it. The carve-out
contradicted the privilege check in the sentence above it, which named no flag and would have refused the
very host the next sentence admitted, so the design did not say whether that host booted at all. The
posture it admitted was total and cheap to exercise: eight statements on the runtime connection, no
superuser anywhere, and both readers of WRM-05's shape answer satisfied over an emptied chain afterwards
(**observed**, `_evidence/hardening-2026-09-17/engine/e2_chain_owner.txt`, E2-H1 to E2-H8), with the
tamper repeatable at will [E2-H10] and a migration that revokes DML from the owner inert, since the owner
revokes from itself and grants it straight back [E2-H9]. And the carve-out was wider than it said: on that
host the owner-scoped `FOR SELECT` policy the third panel added for the tail read is the runtime role's
own policy, so inside one tenant's claim the runtime role reads every tenant's chain rows and the platform
rows too [E2-H0c], which is a confidentiality loss the paragraph never named while claiming only an
integrity one. Under the split every one of the six operations is refused with `42501` and its own message
[E2-S1 to E2-S6], fifteen further attempts from the runtime role are each refused [E2-X1 to E2-X16], the
chain still numbers 1 then 2 through the owner tail read and the runtime role still reads only its own
tenant [E2-C1, E2-C2, E2-C3], and no superuser is needed to provision any of it [E2-P1 to E2-P13]. The
option not taken, kept visible, is a dedicated flag for the audit trail, which would produce exactly the
host this refusal removes and whose only effect would be a more precise line on a report that refuses
nothing; `06-isolation.md`'s decision 13 records the choice. Added 2026-09-16 by the cross-tenant review
(`REVIEW-2026-09-16-cross-tenant.md`), found while attacking the review's own mechanism: `08-scope.md`'s
SCP-05 writes rows with no tenant into this table. **Extended 2026-09-17 by the review's third panel**:
the owner-scoped tail-read policy is that panel's, which found the chain would collide at its second
append, and so were the carve-out and the `no guard` doctor line that the same day's hardening pass then
removed.

*Altitude.* Replaces the append spelling every writer of the audit table uses, which a row policy
refuses for any row written outside its own tenant's claim, and it replaces the best-effort catch that
hides that refusal. **Observed** (`_evidence/review-2026-09-16/engine/RESULT.txt`, section A): under the
backoffice policy the old stub ships and ISO-09 installs by default, an admin row for tenant A written
outside A's claim, which is how `packages/admin` writes every row it writes, is refused, and so is a
row with no tenant, which is every bypass row, every tenantless admin row and every platform session
row; the only admitted spelling is a row for the tenant whose claim the transaction already carries.
In the old tree both writers swallow the refusal (`packages/admin/src/controllers/helpers.ts:70-84`
turns it into one `admin.audit.write_failed` log line, `models/scope_bypass_audit.ts:78-80` drops it
with no line at all), so a host that applied the opt-in bundle lost the audit row of every
administrative action and every escape, with a log line for the first and nothing for the second.
Under this bundle's default, every host would have done so from its first boot.

*Mechanism.* Three engine constructs and a derivation, all observed in section A of the review's run
under a table owner that is neither superuser nor `BYPASSRLS`, since a superuser bypasses row security
even under `FORCE` and would prove nothing. Privilege: the runtime role's direct insert is refused as a
privilege, and its update and delete are refused the same way, each observed in that section. A single
choke at the engine: the
definer function writes a row for tenant A outside any claim, a row with no tenant, and a row for tenant
B inside A's claim, which are the three appends the platform's writers make. A role-scoped policy:
handing the insert privilege back to the runtime role alone still leaves it refused, now as a
row-security refusal and not a privilege one, for a row about another tenant [M8] and for the tenant's own
row inside its own claim [M8b], so the two layers are independent; removing both lets tenant A write a row
attributed to tenant B with no function in the way [M9]. The second layer holds only because the tenant
policy is `FOR SELECT`: written `FOR ALL`, as the old stub writes it, it admits tenant A's own row the
moment the privilege comes back [M16]. The derivation is the
catalogue's seventh construct: the grants, the policies and the functions are rendered for exactly the
members of `IMMUTABLE_TABLES`, so a third chained table is covered on the day it is added to the array,
and WRM-05 already makes the array the only way a table receives sol's triggers. Reads keep their
shape: tenant A reads its own audit rows and neither B's nor the platform rows, and a session granted
`audit:read` reads all of them.

*Why this is honestly weak, in two places.* What becomes inexpressible is a write to a chain table by
the runtime role through any path but the append function, and an append the table's own row policy
would have refused. Two things stay expressible. The function takes the row's tenant as an argument, so
code that can call it can write a row attributed to any tenant; the row cannot then be changed or
removed, since the role holds no such privilege and WRM-05's triggers refuse it anyway, and it is
chained, so it is visible for good, but it is written, and WRM-07's comparison of the row's tenant with
the active scope runs in sol's writer before the call and not in the function. And a host whose
migrations run as a superuser owns the function as a superuser, which bypasses row security, so the
scoped policy says nothing there and the privilege is the only layer. **Corrected the same day**: the
first version said the boot check reports the owner it finds, which is a report and not a control;
`06-isolation.md`'s ISO-15 now refuses to boot either host unless it declined the shared plane's backstop
in writing, and lists it in the doctor when it did. **Corrected again 2026-09-17**
(`HARDENING-2026-09-17-review-debt.md`): the host whose application connects as the owner, or as a member
of it, which this field named as having neither layer, no longer boots at all and no flag admits it, so
that clause is withdrawn with the carve-out. The superuser-owner clause stands, because ISO-15 refuses a
serving role that is a superuser and says nothing about the role a host's migrations historically ran as;
what the split now forces is that the owner is the provisioning role, and ISO-15 reads whether that owner
is privileged rather than trusting the name.

The first of the two things that stay expressible is the larger, and it is now priced rather than merely
admitted. Code that can call the append function writes a row attributed to any tenant, and because the
row is chained by the function's own tail read it carries a correct predecessor hash and position, so
WRM-03's verify passes over it and nothing distinguishes it from a real row. Permanence is the property
this invariant delivers and authenticity was never claimed, and the same permanence is what makes a forged
row unfalsifiable. What the hardening pass took is the step that costs no privilege change: the function
stamps `session_user`, `pg_backend_pid()`, `inet_client_addr()` and `clock_timestamp()` into columns the
caller cannot supply, and WRM-08's disposition map declares each new column, which is the existing
mechanism rather than a new one. **Corrected the same day by this pass's closing round**, which built the
split posture and forged a row through the function: the first version stamped `current_user`, which
inside a `SECURITY DEFINER` function is the function's owner and reads the same on a genuine row and a
forged one and on every row forever, and `application_name`, which the runtime role sets to any string
with no privilege, so the forged row and the genuine row carried identical values in every column this
paragraph had called engine-asserted. Both are gone. What the four remaining columns buy is stated with
the reach they have: they separate a row written from another host, another connection or another moment,
and they do not separate sol's writer from other code in the same process, so a reader who finds them
agreeing has learned that the two rows came from the same place and not that either is genuine. A row
carrying five columns that read as engine-asserted while the principal is caller-chosen is worse for a
reader than four that say what they are, which is why the correction is a deletion and not an addition. What it did not take, and records as the option not taken, is the step
that would make the attribution an engine refusal: the function reading the transaction's own claims
instead of trusting its tenant argument, refusing a tenant that is neither the transaction's tenant claim
nor covered by a platform claim holding a declared write grant. That forbids the third of the three
appends the statement above admits, a row for tenant B inside A's claim, so every writer that legitimately
writes about another tenant would have to hold a platform claim first, which moves sol's own audit writer
inside SCP-05's session on paths where today it is outside one and reorders wave 8. The third step, a
signature the function computes with a key the runtime role cannot read, is a key-management design and is
refused for this pass.

*Fail posture.* The audited request keeps WRM-03's best-effort posture: an append that fails emits a
high-severity event and does not fail the request, and the failure it can no longer meet is a claim
refusal, because the function is admitted whatever claim the transaction carries. Boot failure, with no
flag to name, when the runtime role holds a write privilege on a member of the array. Boot failure under
`06-isolation.md`'s `acknowledgeServingRoleOwnsAuditChain` when the runtime role owns a member or is a
member of its owner, and the doctor's line for that flag reads `no guard`. Boot failure under
`isolation.acknowledgeUnhardenedAuditTriggers` when a member's trigger shape is not what the shape paragraph above
requires. The trigger function's definition is reported and never refused on, because its text belongs to
the host.

*Mutant.* Red first, holding under the old policy: an admin row written outside its tenant's claim and a
row with no tenant are refused (observed). Hand the insert privilege back alone: still refused, by row
security (observed), and so is tenant A's own row (observed). Hand it back and write the insert policy
for everyone: tenant A writes a row for tenant B (observed). Hand it back and write the tenant policy
`FOR ALL`: tenant A writes its own row with no function in the way (observed). Grant the runtime role
`INSERT` on `worm_ledger` in a fixture: the boot check refuses naming the table and the privilege. Make
the runtime role the owner of `worm_ledger` in a fixture: the boot refuses naming the table and the
ownership, and with the refusal disabled the same role disables the triggers, rewrites the chain and
restores the posture while the reader answers satisfied [E2-H1 to E2-H8]; owned by a separate role, every
one of those six is refused [E2-S1 to E2-S6]. Create a member's triggers without `ALWAYS`: the boot
refuses naming the trigger, and with the refusal disabled a replica session rewrites a chained row
[E5-G4]. Recreate a member's triggers `ENABLE ALWAYS` with `WHEN (false)`: the shape read refuses naming
the `WHEN` clause, and with the refusal disabled the owner rewrites a chained row and deletes the genesis
row while `tgenabled` reads `A` and the function's digest is byte-identical, which is the mutant the
first version of this check passed. Replace the trigger function's body with `RETURN NEW`: the doctor's
line reports the definition differs, the boot does not refuse, and the trigger fires and permits while
`tgenabled` still reads `A` [E5-G8]. **Drop the rendered owner-scoped `INSERT` policy on a member**: every
append to it is refused `42501`, the one the definer function performs as the owner included, and nothing
in the package reports it, which is this invariant's floor refusing its own rows (**observed** twice, once
as the state of the tree at `f909848` in `_evidence/wave8-2026-12-01/RESULT.txt` W1-08 to W1-10, and once
as a plant against the repaired renderer in `RESULT-w2.txt` W2-12). **Write that policy `FOR ALL` rather
than `FOR INSERT`**: every append claim passes identically and the migration role can rewrite and empty
the chain, which W2-11 is what separates. **Delete the two statements the renderer emits for it**:
`plane_migration.spec.ts` goes red on two cases by name, the member's four-policy case and the
exactly-one-insert-applicable count, which was watched. Null mutant: the
three appends of the statement succeed through the function and the reads keep their shape (observed,
W2-05 to W2-07, with the ledger's tail read still numbering the chain 1 then 2 at W2-08).

*Guard.* `audit_append_engine.spec.ts` in the fault-injection tier, which is section A of the review's
run promoted and which, like the other engine specs, first proves its runtime role and the table's
owner are neither superuser nor `BYPASSRLS`; the boot check with a spec per privilege, one for the
ownership refusal and one for the trigger verdict; `chain_owner_split.spec.ts` in the same tier, which is
`_evidence/hardening-2026-09-17/engine/e2_chain_owner.mjs` promoted, with the eight-statement tamper as
its red-first case and the fifteen refusals as its green one; ISO-13's function scan, whose search-path
subject covers these functions; and corpus entries for the two layer mutants, the two single-layer
controls, the ownership mutant and the two trigger mutants.

*Anchors.*
- `derivation` `packages/sol/src/audit/audit_chain_install.ts` must contain `IMMUTABLE_TABLES`
- `choke` `packages/sol/src/audit/unpublished/audit_append.ts` must contain `SECURITY DEFINER`
- `spec` `packages/sol/tests/@integration/fault_injection/audit_append_engine.spec.ts` must contain `has_table_privilege`

**The first two were re-pointed 2026-12-01 and the prose sits below the list rather than above it,
because `check-anchors.mjs` reads `*Anchors.*` as a line of its own and then every line until the first
blank one as a bullet, so a sentence between the field and its list deletes the whole field: the first
version of this note did exactly that and the gate reported the one of the three rows that carries
declared debt as an anchor no document declares, which is a true message about a cause two lines away.**
The first two named `packages/sol/src/audit/chain_table_grants.ts`, a file no wave was ever going to
write: wave 4 landed this invariant's audit-log half in `audit/audit_chain_install.ts`, which is the
published face a migration stub on a host's disk can import, and in `audit/unpublished/audit_append.ts`,
which owns the DDL, because MFT-07 forbids a published entry re-exporting from outside the directory it
owns. Both rows read as ordinary declared debt for eleven weeks while the mechanism they name was already
in the tree under two other names, which is ANC-08's subject one step in: the place was admissible, so
nothing could tell a path waiting for a wave from a path waiting for nobody. The spec row is unchanged and
still debt, because what it waits on is the integration tier this wave's third step builds rather than a
file this tree will never have, and its engine half is measured outside the suite meanwhile in
`_evidence/wave8-2026-12-01/`.

*Additive or breaking.* Breaking. Every writer of either table goes through its function, which for sol
is the writer WRM-01 publishes and for a host or satellite that inserted audit rows by hand is a lost
privilege; the tables' grants change on every host; and the migration that creates each table creates
its function and its policies beside it.

**THE LEDGER HALF LANDED 2026-12-02, AND IT IS TWO FUNCTIONS RATHER THAN ONE BY THE USER'S DECISION OF
THAT DATE.** Wave 4 landed the audit log's route and DECLARED through `AUDIT_APPEND_COVERS` that it
had not landed the ledger's, which is the only reason the gap was findable: `worm_ledger` reached its
rows with a direct `SELECT` for the tail and a direct `INSERT` as the RUNTIME role, the exact shape
this invariant removes. `audit/unpublished/worm_append.ts` holds `sol_worm_tail` and
`sol_worm_append`, `AUDIT_APPEND_COVERS` names both tables and `chainTablesWithOwnWriter()` is empty,
and the migration stub needed NO edit to install the new pair, because every statement it issues comes
from `renderAuditChainInstall`.

**THE FORK THIS BLOCK DOES NOT SETTLE FOR THE LEDGER, with the two options not taken and their
prices.** The text above resolves it for `tenant_audit_logs`, which is unchained until WRM-03 and
whose function therefore "takes the row as the unchained writer writes it today". The ledger is
chained, and sol computes the checksum in TypeScript over a canonical text whose SECOND field is
`seq`, so a caller cannot compute a checksum for a `seq` a function has not chosen yet. The shape
`_evidence/hardening-2026-09-17/engine/e2_chain_owner.mjs` proved, P7 to C3, has the function assign
`seq` itself, which needs the checksum computed in plpgsql and would put the canonical serialisation
in the tree TWICE with WRM-08's byte golden pinning one of them, which is the drift that invariant
exists to prevent. Taking `seq` out of the checksum would mean swapping two rows of one chain is no
longer a checksum break, leaving the gap check and the `prev_checksum` link as the only controls.
**So the price of what was taken is a leak, and it is measured rather than argued**: `sol_worm_tail`
is a definer read the runtime role may call for a chain it NAMES, so it reports that chain's length,
which is what this block's own sentence worries about. `_evidence/wave8-2026-12-01/RESULT-w3.txt`
W3-09 is that leak observed, and W3-11 is its bound, that the function returns a `seq` and a checksum
and never a row's contents, on a relation whose rows the row policy still protects. **And the append
re-reads the tail and refuses with `40001` if it moved** [W3-10], which is what keeps two round trips
from being a hole: the advisory lock makes it near-unreachable, and the outcome it refuses is the one
worth refusing for, since a row whose `prev_checksum` names something that is no longer its
predecessor verifies as a `prev_link` break for ever and is indistinguishable from tampering.

**AND THE ENGINE FOUND A DEFECT NO UNIT SPEC COULD, which is the clearest instance in this wave of
what the missing integration tier costs.** The first run of that probe came back `42804`, "structure
of query does not match function result type", on all three appends: the table's `checksum` and
`prev_checksum` are `char(64)` and both functions declared their OUT columns `text`, which
`RETURN QUERY` compares exactly. Five casts fixed it. Every one of those claims was green against the
unit suite's fake, because a fake has no result-type check, so a route that could not have written a
single row on any host read as working in 980 tests.

## 4. What does not change

Recorded so no wave proposes it.

- **`WormLedgerWriter` stays in sol.** The extraction plan's section 2.7 decided this and its
  reasoning holds: crypto composes it for shred records, and moving it to an audit satellite would
  give crypto a dependency on audit for reasons unrelated to shredding. It is a primitive, not the
  audit feature.
- **`create_worm_ledger_table` stays in sol.** Two consumers, so giving it one owner breaks the other.
- **The three immutability triggers stay**, unchanged, and WRM-03 adds to them rather than replacing them.
- **The actor-id column stays `text`.** The comment explaining why is the record of a real defect and
  it is not cosmetic.

## 5. Fix order

**RE-POINTED 2026-12-01, AT THE OPENING OF WAVE 8, AND FIVE OF THE ORDERINGS BELOW RESTED ON A
PUBLICATION THAT HAS ALREADY HAPPENED.** Each was written against a tree where sol's writer was
unexported and `packages/crypto` consumed it, and neither is true here. The carry published the whole
writer surface and `etc/sol.audit.api.md` is the committed golden that proves it: `wormChecksum` at
`:252`, `WormVerifyResult` at `:334`, `WormLedgerWriterDeps` with its optional `activeScopeTenantId`
at `:308`, `canonicalWormFields` at `:109` and `AUDIT_CONTRACT_VERSION` at `:15`. And no package in
this repository consumes any of it: there is no `packages/crypto`, and a scan of the four satellites
for the writer, the checksum, the verdict and the relation name finds nothing. So every "two breaks
where one would do" argument below is one break now, paid inside wave 8 against zero consumers in
this tree, and the reader that notices is the golden rather than a consumer's build. Each paragraph
says which half of it survives rather than being rewritten, because the argument was right on the day
it was written and what moved was the subject.

**THE OWNER-SCOPED `INSERT` POLICY BEFORE EVERY OTHER STEP IN THIS WAVE, and it is a repair of what
wave 4 shipped rather than an invariant's own step.** WRM-11's statement reads "the table's only
`INSERT` policy is scoped `TO` the owner", and no renderer in this tree emits one.
`renderRegisteredRelationPolicies` gives a member of `IMMUTABLE_TABLES` `ENABLE` and `FORCE ROW LEVEL
SECURITY`, a tenant policy `FOR SELECT`, the owner read `FOR SELECT TO CURRENT_USER USING (true)` and
ISO-13's platform read `FOR SELECT`, and it skips the platform write branch for a member on purpose.
`FORCE` binds the owner, inside a `SECURITY DEFINER` function as anywhere else, and the engine admits
an `INSERT` only under a policy applicable to `INSERT`, so on a default host every append to either
chain table is refused by row security, the `INSERT` that `sol_audit_append` performs as the owner
included. That is the audit floor refusing the rows it exists to keep. **OBSERVED 2026-12-01 AND THEN
REPAIRED, so this ordering is discharged and the paragraph is kept for what it got wrong.** It was
derived, from the rendered statements and the engine's documented rule, and why nothing here noticed
is the second half of the finding: the renderer's spec asserted `FOR SELECT`, the owner read and no
platform write for a member, which pinned the absence as correct over rendered text that no engine in
this repository executes. `f909848` observed it, against PostgreSQL 17.3 with an owner that is neither
superuser nor `BYPASSRLS`, installing the renderer's own output rather than hand-written SQL:
`_evidence/wave8-2026-12-01/RESULT.txt` is the run, four claims red of fifteen, and the four are the
finding. The repair is one policy, `FOR INSERT TO CURRENT_USER WITH CHECK (true)`, and
`RESULT-w2.txt` is the thirteen claims that hold after it, W2-12 dropping the policy again and
watching the refusal come back. **The measurement made the finding WIDER than this paragraph states
it**, which is the one correction worth carrying out of the step: the `!immutable` conjunct costs a
member TWO insert routes and not one, since the same declaration on a non-member renders a tenant
policy `FOR ALL` whose `WITH CHECK` is itself applicable to an insert plus `platformInsert` [W1-05],
so the branch narrows one policy and skips another. What it precedes was stated narrowly rather than
widely, because the wider claim was written first and the very next step refuted it: it precedes every
step that writes a row and every engine measurement this wave makes, and it does not precede WRM-08's
byte golden, whose subject is the canonicaliser alone and which this section puts before everything.
The floor was broken while the policy was missing, so the repair was the first step that could be
taken rather than the first step in the list. **And it cost two invariant bodies exactly as predicted**,
ISO-13's, whose statement enumerates what the renderer emits, and WRM-11's, whose anchors came with
it; both are declared in `invariant-bodies.hash.json`'s editorial list, because the round-and-record
loop is closed by the user's decision of 2026-11-07 and this step has no record of its own.

**WRM-01's DELETION HALF IS ROUTED TO WAVE 10 BY THE USER'S DECISION OF 2026-12-01, and its
publication half is already done.** `/audit` publishes the writer, its row and entry types,
`wormChecksum` and the verdict, all of them in the committed golden, so what wave 8 owes WRM-01 is
the scan and not the publication. The deletion is re-routed because the evidence its altitude
argument rested on has reversed. That argument was written when the AI package's fork was the worse
of the two, and `design/ai-rebuild/09-audit-chain.md`'s rail has since closed eight invariants over
it: persisted anchors, a paged chain read, a monotonic checkpoint, a keyed principal MAC seam, a bind
mint, a replication standing reader and a query parser, with five guards of its own. Sol's primitive
carries none of them, so deleting that fork in wave 8 would delete the better implementation in
favour of the one this document is still repairing. What lands here is the scan with the AI package's
chain as a DECLARED row carrying its reason, which is the shape `raw-transaction.debt.json` and
`mutant-coverage.debt.json` already have: a new fork is red, the existing one is named with its owner
and its wave, and nothing is quiet. The honest unification is sol's primitive growing what that rail
proved necessary and the satellite then composing it, which is a wave of its own and is named here so
it is not lost between the two.

WRM-02 before WRM-01. The published verdict is a breaking type and crypto consumes it, so publishing the
writer with the old verdict and changing it afterwards is two breaks where one would do. This is one
of the six decisions the inventory says cannot wait, and it is why. **Satisfied by the carry rather
than reversed, 2026-12-01**: the writer landed published, verdict included, in its
`{ ok, checked, break? }` shape, so the first of the two breaks is already in the golden and wave 8
pays the second one alone. What this ordering buys here is nothing, and what replaces it is WRM-02
before WRM-03, which stands below on its own reason.

WRM-03 after WRM-02, because it writes through the writer and would otherwise be written twice.

WRM-04 independently, and early. It is small, additive, and it is the only invariant here that makes an
existing promise true rather than making a good control better.

WRM-08's golden before everything, including WRM-01. The fixture exists to prove that a refactor of the writer
did not change its output bytes, and WRM-01 moves the module to a published subpath while WRM-02 changes its
verdict type. A golden checked in after those two lands proves that nothing changed since the change,
which is the one thing nobody needed proved. WRM-08's two breaking halves are the exception and land inside
WRM-02's wave: the fifth verdict member, because `WormVerifyResult` is a breaking type with a live consumer
and it should break once, and `seq` moving from a number to a decimal string, because that is a change
to a type WRM-01 publishes and a break nothing outside sol can see fail is worse than a break it can.
**The first half of this is stronger here and the second is already paid, 2026-12-01.** WRM-01 does
not move the module in this tree, because the carry published it, so "a golden checked in after those
two lands" is a golden checked in after WRM-02 alone, and the canonicaliser whose bytes it pins is
itself published at `etc/sol.audit.api.md:109`. The golden still goes first and for the reason given:
it is the only control that sees a serialisation change, and the day it is generated is the only day
its contents are cheap to get wrong unnoticed.

WRM-06 before WRM-01, for WRM-02's reason exactly. The sink's return type is a MAJOR contract-version bump on a
shipped surface, and publishing the sink under `/audit` with the void signature and changing it
afterwards is two breaks where one would do. The satellites' two forks are deleted in the same wave,
so the surface is published once in its final shape and the forks disappear at the moment the reason
for them does. The source scan that forbids a second registry of audit destinations is created in
WRM-06's wave and gains WRM-01's checksum clause in WRM-01's, rather than the other way round: a wave that lands
first cannot extend a scan a later wave introduces. **Re-pointed 2026-12-01 in three places.** The
contract version is already published at `1`, so the MAJOR bump is one break and not the second of
two. There are no two satellite forks to delete, because `packages/crypto` and Conto are not in this
tree and the AI satellite's sinks are a different surface, six per-domain `append(event)` writers
into its own chain rather than a registry of off-box destinations.

**THE SECOND SENTENCE OF THAT RE-POINT WAS WRONG AND THE COMPILER SAID SO ON 2026-12-02, which makes
it the sharpest thing WRM-06 measured.** There WAS a fork to delete and it was in the AI satellite:
`packages/ai/src/audit/ai_audit_writer.ts` declared `AuditAnchorDestination` as
`{ readonly name: string; write(entry: AuditLogEntry): Promise<void> | void }`, the kernel's v1
destination contract written out again, exposed as `list(): readonly AuditAnchorDestination[]` under
a docblock calling itself "the kernel `AuditLogDestinationRegistry`, narrowed", while
`boot/ai_provider.ts:657` assigned the kernel's REAL registry into it. The re-point's scan looked for
the writer, the checksum, the verdict and the relation name, which are four names, and this is a
fifth; it is also a different surface from the six `append(event)` writers, which is what made the
sentence read as covering it. What found it is `npm run build:all` failing in the AI package the
moment the kernel's return type changed, which is this invariant's whole altitude argument arriving
as a build error rather than as prose: a structural copy cannot track a contract, so a change to the
contract either breaks it loudly or diverges from it quietly, and only the first of those is worth
having. The fork is an ALIAS to the kernel's type now, in the same commit, which is where WRM-06's
Additive-or-breaking field says the deletion belongs; `AuditAnchorRegistry` keeps its narrowing to
`list()`, because a read-only view is not a second registry and the reason for it stands, that
value-importing the kernel's registry class would drag a container binding into a writer the request
path loads. **And the satellite's fan-out was counting a refusal as a successful anchor**, which was
correct while `write` returned `void` and would have thrown away the control this invariant adds one
package over, so it counts a non-`accepted` receipt as failed. Four fakes in two AI specs answered
nothing and now answer a receipt, which is the same break reaching the only place in this repository
that could see it. And both clauses land in one wave,
this one, so the ordering between them is internal: the registry clause is written first and the
checksum clause joins the same scan, with the AI chain's declared row beside them.

WRM-07 after WRM-01 and `03-abi.md`'s ABI-06. `WormLedgerWriterDeps` is unexported today, so making a field
required is a break no consumer package can see fail until the type is published. Landing it first
would mean the deployment that breaks is a host's, at runtime, rather than a build. **Satisfied
already, 2026-12-01**: ABI-06 deleted `/internal` in the carry and `/audit` publishes
`WormLedgerWriterDeps` with `activeScopeTenantId?: () => string | undefined` on it, so the type is
visible and making its successor required is a break a build and a golden can both see. What survives
is WRM-07 before WRM-03, since WRM-03's chained rows are the first writer of the platform chain.

WRM-05 in two places, and this is the correction that matters most in this section. The half sol owns, the
reader with its three closed arrays and the stub generator that derives the triggers from
`IMMUTABLE_TABLES`, lands before WRM-03, because WRM-03 adds `seq`, `checksum` and `prev_checksum` to
`tenant_audit_logs` and the reader's covered set is the two tables that carry triggers today,
`tenant_audit_logs` and `worm_ledger`, both of which are already in the array. WRM-03 adds no table, so
nothing joins the set and no window opens in which a report makes a claim about a table nobody read.
Landing WRM-05 first is still the right order, because the generated stub is what WRM-03's migration extends.
The half sol does not own, the compliance control that consumes the reader and maps observations to
verdicts, lands in wave 10 with the compliance satellite, because `README.md`'s settled decisions move
compliance out of sol and `20-execution.md` puts it last in that wave. Between WRM-05's wave and wave 10
the reader exists, sol's own doctor check is opt-in, and the old control still reports on names. That
is a window this document names rather than discovers, and it is the reason row 10 is routed `partial`
and not `closed`.

WRM-09 before WRM-03 as well, and for a plainer reason: WRM-03 puts sol's own audit rows through the writer, so
whichever retry policy the writer holds at that moment is the one the audit path inherits.

WRM-10 inside WRM-02's wave, beside WRM-08's breaking halves, and before WRM-03, because WRM-03 chains a
table with a nullable tenant and cannot be written until the chain has a key for the null. Its lock
takes the old writer's single-key spelling over the chain key in wave 8 and moves to `15-egress.md`'s
EGR-07 allocator with every other advisory lock in wave 9, since the allocator does not exist a wave
earlier. WRM-07's platform member lands in WRM-07's own step, after WRM-01 publishes the type it
extends, and WRM-07 lands before WRM-03, whose chained audit rows are the first writer of the platform
chain. Added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`), and corrected
the same day after its panel, which found the first version placing the platform member inside
WRM-02's step, before WRM-01, and keying the lock through the wave-9 allocator.

WRM-11 in the same change as `06-isolation.md`'s ISO-09 default install, in wave 4, and never after it:
the default installs the row policy on both chain tables, and without the append function every audit
row written outside its tenant's claim is refused from the first boot. `IMMUTABLE_TABLES` moves in the
same change, ahead of WRM-05's reader and stub generator, because WRM-11's derivation and ISO-13's
renderer read it in wave 4. The two chain tables differ in what they need before wave 8. The ledger's
writer already chains, so its definer tail read and chained append land in wave 4 too: under the
default policy its own tail read, run outside any claim, would see no row and collide at `seq` 1 on
every append. The audit log is unchained until WRM-03, so its append function takes the row as the
unchained writer writes it today, and its tail read lands with WRM-03 in wave 8. Added 2026-09-16 by the
cross-tenant review, and corrected the same day after its second panel. **CORRECTED 2026-12-01, AND
THE LEDGER'S HALF DID NOT LAND IN WAVE 4.** Wave 4 landed the audit log's half and declared the
asymmetry rather than smoothing it over: `AUDIT_APPEND_COVERS` is `['tenant_audit_logs']`,
`chainTablesWithOwnWriter()` answers `worm_ledger`, and the privilege statements name
`tenant_audit_logs` alone. So `worm_ledger` has no definer function, no definer tail read and no
privilege revoke today, and `worm_ledger_writer.ts` still reads its tail with a direct `SELECT` and
appends with a direct `INSERT` as the runtime role. Wave 8 inherits that half, which makes it the one
step here whose ordering was written for a wave that has already closed, and it lands beside WRM-10
because the lock, the tail read and the chain key are one change to one function.

None of these five collides with another's guard, and one near-collision is worth recording because
the previous draft of this document shipped it. WRM-05's choke scan was written over `pg_trigger`,
`pg_class`, `pg_constraint` and `information_schema.`, and WRM-09's boot check reads `pg_constraint` from
sol, so the two invariants in this same section would have made each other red on the day the second
one landed, with a hand-maintained allowlist as the only repair. The scan is now scoped to `pg_trigger`
and `tgenabled`, which is what the trigger reader actually owns, and the other legitimate catalog
readers in sol are named in WRM-05's mechanism.

## 6. Acceptance

- Red first: `verify()` against a chain longer than any budget, asserting it currently answers
  `{ ok: true }`. That is the gap. **Met 2026-12-02, and the red-first half could not be sat in the
  shape this line writes it**, which is worth the clause: `{ ok: true }` has no budget, so "a chain
  longer than any budget" is not a state the old signature could be IN, and a spec asserting it would
  have had to pass a budget the type did not take. What the red-first half was instead is the
  compiler: `verify(tenantId?)` with `{ ok, checked, break? }` and two specs reading `.ok` off it, all
  of which stopped compiling in the commit that landed the union, which is WRM-02's own "a compile
  error at every consumer" arriving as the measurement. The green half is
  `a chain longer than the row budget answers 'incomplete', not 'intact'`, by name.
- `wormChecksum` is importable from `/audit`, and Conto's declared fallback compiles. **Met by the
  carry and not by this wave, recorded 2026-12-01**: ABI-06 deleted `/internal`, `/audit` publishes
  the function, and `etc/sol.audit.api.md` carries it at `:252`, so the clause "which does not
  compile today" was true of the frozen tree and is false of this one. There is no Conto package here
  to compile the fallback in, which is the half still owed and which travels with that satellite.
- Red first for the owner-scoped `INSERT` policy, against a real PostgreSQL whose table owner is
  neither superuser nor `BYPASSRLS`: under the rendered default install an append to each member of
  `IMMUTABLE_TABLES` is refused by row security, `sol_audit_append`'s own `INSERT` included. After
  the repair the three appends of WRM-11's statement succeed, a direct `INSERT`, `UPDATE` or `DELETE`
  by the runtime role is still refused, and the renderer's spec asserts the policy's presence where
  it asserted its absence. **Met 2026-12-01**, in `_evidence/wave8-2026-12-01/`: w1 red first at
  `f909848`, w2 green after the repair, and `plane_migration.spec.ts` carrying both halves of the
  third clause, the four policies a member gets by name and the count of insert-applicable policies at
  one. **One word of this line was wrong and the measurement is in `RESULT-w2.txt` rather than a
  correction here**: "refused" is true of the `INSERT`, which raises `42501` because its `WITH CHECK`
  fails, and it is not true in that sense of the `UPDATE` and the `DELETE`, which row security makes
  INVISIBLE instead, so the command succeeds and affects no row. Asserting `42501` on those two would
  have been an assertion that can never hold, read as a finding; W2-10 and W2-11 assert the effect
  instead, zero rows changed and zero removed with the privileges granted, for the runtime role and
  for the owner. W2-11 is also what separates the repair from its lazier spelling, since a policy
  written `FOR ALL TO CURRENT_USER WITH CHECK (true)` passes every append claim identically and hands
  the migration role the chain to rewrite.
- `worm_ledger` reaches its rows through one definer function and a definer tail read, as
  `tenant_audit_logs` already does, and the runtime role holds `SELECT` on it and nothing else. That
  is WRM-11's ledger half, which wave 4 declared rather than landed. **Met 2026-12-02**, observed in
  `_evidence/wave8-2026-12-01/RESULT-w3.txt`: sixteen claims, the three appends through the route
  with no claim set, the chain numbering across two chains, and a direct `INSERT`, `UPDATE`, `DELETE`
  or `TRUNCATE` by the runtime role each a privilege refusal while `SELECT` still answers. **This line
  says "one definer function and a definer tail read" and it is two FUNCTIONS**, by the user's
  decision of that date, because the tail read has to be callable before the checksum exists; the
  price is W3-09's leak and the `40001` refusal at W3-10, both recorded in WRM-11's own block.
- No package outside sol declares a chain implementation.
- A row updated by a superuser, with the trigger dropped, is detected by `verify` as `broken` with the
  sequence named. Fault-injection tier, since it needs a real PostgreSQL and a dropped trigger.
  **Met 2026-12-03, in the tier this line names, which exists as of that day**:
  `tests/@integration/fault_injection/worm_chain_key.spec.ts` appends two rows through the published
  writer, disables the triggers as a SUPERUSER, which is the only role that may, rewrites the second
  row, restores the triggers through the renderer and watches `verify` answer `broken` at `seq` 2 with
  reason `checksum`. **Three things the line does not say and the run forced.** The tamper itself is
  asserted, outcome and row count, because a `BEFORE UPDATE FOR EACH ROW` trigger is not consulted
  about a statement that matches no row, so an UPDATE that changed nothing reads exactly like one the
  trigger permitted: that is w4's lesson arriving for a fourth time, in this file, on its first run.
  The restore has to go through `renderImmutabilityTriggers`, because `ENABLE TRIGGER USER` is legal
  and `ENABLE ALWAYS TRIGGER USER` is a syntax error, so the only statement that puts a table back
  into the state sol installs is the one sol renders. And the walk has to be made on a session that
  can SEE the rows, which is the finding section 7 now carries.
- The three triggers still reject an `UPDATE` after WRM-03's columns are added. **Met 2026-12-04**,
  in `tests/@integration/fault_injection/audit_append_engine.spec.ts` against PostgreSQL 17.3 with
  the five columns on the fixture's table: the runtime role's `UPDATE` is `42501`, a privilege
  refusal before row security is consulted at all, and the owner's succeeds affecting ZERO rows,
  because `FORCE` binds the owner and the renderer emits no policy applicable to an `UPDATE`, so no
  row is visible and the trigger is never reached. The row survives both, which is asserted, and the
  seed is asserted before either, because an `UPDATE` that matches no row never consults a row-level
  trigger and reads exactly like one that permitted the write.
- **WRM-03's own acceptance, added 2026-12-04 because this section had no line for the invariant that
  gives the relation a chain at all.** `AuditLogService.log()` appends through a chain writer, every
  row carries `chain_key`, `seq`, `format`, `checksum` and `prev_checksum`, a row naming no tenant
  joins the platform chain, a row about tenant B written inside tenant A's claim joins B's, each
  chain numbers from 1 independently, the second row of a chain links to the first, and the chain the
  writer wrote verifies `intact` through a session that can see it. **Met against the engine** in the
  integration tier, twelve claims including the three appends WRM-11 admits, and in
  `audit_chain.spec.ts` over a fake for the shapes an engine cannot be made to produce. Six plants,
  each killed by the oracle it names, and TWO of them found inert witnesses in those very specs: a
  whole-text comparison that could not attribute a null-fold to a FIELD, and a lock-prefix assertion
  reading the SQL when the key is a `?` binding, so the statement was identical whatever the prefix
  was. Both are repaired per field and per binding.
- **The install DROPS wave 4's six-argument append before creating the chained one, and the down
  statements drop both. Added and met 2026-12-04, and this line exists because a plant asked for
  it.** `CREATE OR REPLACE FUNCTION` with a different argument list does not replace anything:
  PostgreSQL overloads on the argument types, so a host that took both migrations would hold two
  functions of one name and a six-argument call would resolve to the one that writes a row with no
  chain columns, which is an unchained row in a chained table written by the published service with
  every gate green. The mutant that removes the drop is killed by the case that asserts the ORDER.
- The generator emits `ENABLE ALWAYS` for every trigger on every member of `IMMUTABLE_TABLES`, the two
  published stubs render it rather than writing their own, running the install twice changes nothing,
  and a host whose triggers are the carried `'O'` is repaired by `sol:audit:harden` rather than
  refused. **Added and met 2026-12-03** in `_evidence/wave8-2026-12-01/RESULT-w6.txt`, fourteen claims
  driving the BUILT renderer against PostgreSQL 17.3: the twenty statements run in one transaction,
  every slot then reads `'A'` with no `WHEN` clause at the level its command needs, the boot verdict
  read off that catalog is `refusing`, a second run is a no-op, and the replica session that bypassed
  the carried stub is refused with both rows surviving. **It is added because this section had no line
  for the half of WRM-05 that WRITES anything**, which is how both stubs came to omit `ENABLE ALWAYS`
  for the life of the package with every gate green.
- A chain table that admits a mutation refuses the boot, naming the table and the command; the carried
  `'O'` is reported and never refused on; a relation that does not exist and a catalog that could not
  be read are each reported and neither is a pass; and
  `isolation.acknowledgeUnhardenedAuditTriggers` admits the boot while still reporting every slot.
  **Added and met 2026-12-03**, with the pure verdict witnessed over matrices no real catalog would
  produce and the refusal watched firing against a tampered engine [W6-01, W6-10, W6-13, W6-14].
  **Two things this line does not ask for and the landing needed.** The refusal names the COMMAND and
  not the trigger, because WRM-05 forbids a trigger name in the reader's output and the name belongs
  to the generator; and the verdict is ONE module with two consumers,
  `audit/unpublished/immutability_trigger_verdict.ts`, because a boot and a doctor line each deciding
  for themselves what `'R'` means could disagree, and an operator whose boot passed and whose doctor
  reports a finding has no way to tell which control is wrong.
- `sol:audit:harden` has a row in `commands.json` that names a module which exists and a class that
  agrees with it. **Added and met 2026-12-03, and it found three defects that are not WRM-05's.**
  Nothing in sol opened that manifest, which is the state the AI rebuild's tools rail found all six of
  that package's rows in, where every ace command it published failed to load because `filePath` is
  resolved against the manifest's own directory. Sol's rows resolve by luck of placement rather than by
  care, so `command_manifest.spec.ts` holds all thirty in both directions, and its first run found
  three descriptions that disagreed with the classes they name: `backoffice:setup`, which runs
  migrations the manifest did not mention, `tenant:secrets:reencrypt`, which covers an axis the
  manifest called a precondition, and `tenant:repl`, whose manifest copy listed services it does not
  preload. The manifest's copy is what `node ace list` prints and the class's is what `--help` prints,
  so each told an operator two different things about one command. **And the spec cannot import a
  command at all**: every one value-imports `@adonisjs/lucid/services/db`, which runs
  `await app.booted(...)` at module scope, so it compares declaration TEXT and nothing in this
  repository has ever RUN an ace command, which is the integration tier's gap and not this file's.
- `recordScopeBypass` with a broken sink emits `audit.sink_write_failed` and the `unscoped()` call
  still succeeds.
- Red first for WRM-05, and it is stated against sol rather than against a package this repository does
  not contain: with a table's `DELETE` trigger present and disabled, assert that nothing in sol can
  report per-trigger enablement. That is red on the reader's absence and green when the reader lands.
  It needs a real PostgreSQL, because `ALTER TABLE ... DISABLE TRIGGER` is the only way to reach the
  state. The other half of the gap, that the compliance control answers satisfied against that same
  table, is a wave-10 acceptance line owed to the compliance bundle and is recorded in section 7 so it
  is not lost.
- `readImmutabilityTriggers()` returns one observation per table per trigger role, verified by adding
  a member to `IMMUTABLE_TABLES` and observing the compile error, by adding a member to
  `IMMUTABILITY_TRIGGER_ROLES` and observing a second, and by adding a member to
  `TRIGGER_ENABLEMENTS` and observing a third at the doctor check's `Record`. What is not asserted
  here, and is stated in section 7 instead: nothing forces a table a host adds triggers to by hand
  into the array. **Met 2026-12-03, and the THIRD of the three compile observations is the one that
  came back refuting the reason it was asked for**: adding a member to `TRIGGER_ENABLEMENTS` does not
  need to reach the doctor check's `Record` to fail, because the check is a closed `switch` with
  `assertNever` rather than a map, so the error is at the `assertNever` call and names the unhandled
  member. The two `Record` observations hold as written. The matrix's totality is asserted
  behaviourally as well, over both published arrays in both directions, because a `Record` built by a
  loop can be total in the type and short at runtime.
- `parseTriggerEnablement` returns `unknown` for a `tgenabled` value outside `TRIGGER_ENABLEMENTS`,
  and the observation for it is `unreadable`, not a verdict. **Met 2026-12-03, with the clause this
  line does not ask for and the signature does**: the parser takes `unknown` rather than `string`, so
  a column holding a non-string answers `unknown` instead of being coerced, which is WRM-08's format
  parser's lesson one boundary over, since `String(...)` of a great many things is a string and some
  of those are members. And there is a SECOND boundary this line has no clause for and the shape read
  forced: `parseTriggerType` over `tgtype`, where `unknown` is not an unlisted member but a value that
  is not an integer, because `Number(undefined)` is `NaN` and `NaN & 1` is `0`, which would report an
  `AFTER` statement trigger that fires on nothing, a well-formed answer about a value never read.
- `check-no-trigger-catalog-query-outside-reader.mjs` is green with WRM-09's boot check present, which is
  the assertion that the two scans in this document do not fight. **Met 2026-12-03, and the assertion
  is a RULE rather than a run**, because a scan that is narrow only while nobody widens it is held by
  nothing: rule 3 of that gate requires `audit/unpublished/chain_constraint_read.ts` to read at least
  one of `pg_class`, `pg_constraint`, `pg_namespace`, `pg_policies` or `information_schema.` AND
  requires the gate to report nothing against it, so widening the subject to any of them turns rule 3
  red in the same run, and deleting WRM-09's catalog read turns it red too rather than leaving the
  assertion standing over nothing. It was watched going red against a planted widening to
  `pg_constraint`.
- The reader reports per table and per trigger against a REAL catalog, over all four members of
  `TRIGGER_ENABLEMENTS`, including one trigger disabled on one table while the others are not. **Added
  and met 2026-12-03** in `_evidence/wave8-2026-12-01/RESULT-w5.txt`, sixteen claims against
  PostgreSQL 17.3 through the built module, and it is added because the three lines above it are all
  satisfiable by a fake: a column aliased wrongly, a binding order the driver reads differently or a
  wrong bit in the `tgtype` decoder passes every assertion a fake can make, which is what w3 of this
  same wave paid for when `RETURN QUERY` compared `char(64)` against `text` and three appends that
  could not write a row on any host read green over 980 tests.
- A destination whose `write` returns `void` does not compile, one declaring
  `AUDIT_CONTRACT_VERSION` `1` is rejected at registration, and a plain-JavaScript sink returning
  `undefined` records a malformed receipt on first write rather than advancing an anchor. **Met
  2026-12-02, and the middle clause was FALSE of the mechanism this document named for it.** The
  compile half is three `@ts-expect-error` claims in `audit_sink_types.spec.ts`, which is the only
  form of that test that cannot rot, since a directive over a line that compiles is itself an error.
  The registration half needed a refusal to be BUILT: the shared contract rule warns on an older
  declared version rather than failing, so the mutant came back green and the refusal is now an
  override in `register` with its argument there. The third half is the parser, which checks every
  write and not the first, and whose malformed answer is a member of the rejection vocabulary rather
  than a fourth path. **One acceptance this line does not ask for and the landing needed**: the
  surface had no behavioural witness in this package at all, so `audit_sink_receipt.spec.ts` is the
  first spec in `packages/sol/tests` to name `AuditLogDestination` or its registry.
- Constructing `WormLedgerWriterDeps` without `activeScope` does not compile; an append under
  `{ kind: 'unscoped' }` with no acknowledgement flag is refused with
  `guard.worm_unscoped_append_refused` emitted; an append under `{ kind: 'bypass' }` is written with
  the flag unset; and `check-worm-writer-scope-seam.mjs` goes red on a sol-side construction that
  passes anything other than `solActiveScope`. **Met 2026-12-02, and the red-first half of the first
  clause is the compiler rather than a spec**: making both deps fields required stopped the writer's
  two construction sites compiling in the commit that landed the union, which is the break arriving
  as the measurement. The last clause is exercised by the scan's own self-test and not by the real
  package, because `packages/sol/src` contains no construction to make red: that is declared in the
  guard's header and in its register row rather than left to be discovered, and WRM-03 is the step
  that gives rule 1 a subject. **One acceptance the line does not ask for and the landing needed**:
  `solActiveScope`'s own derivation has a spec of its own, `worm_scope_seam.spec.ts`, because the
  writer's suite drives the seam as a stub and would have stayed green against any ORDER of the four
  questions. The order is the only real decision in the seam, since `unscoped(fn)` leaves
  `currentId()` answering, so a reader asking about the tenant first reports an ordinary `scoped`
  append for the row whose whole subject is that the scoping was dropped.
- The canonical golden is byte-equal, and reordering two fields in `CANONICAL_WORM_FIELDS` reddens it
  while every chain spec stays green. Both halves are asserted. **Met 2026-12-02**, and the green half
  is the one that had no subject before `ef8d232` carried the behavioural suite: the plant reddens the
  golden and leaves all 948 other tests, the twenty-odd chain tests included, exactly where they were.
- The golden's fixture carries a `seq` above `Number.MAX_SAFE_INTEGER` and a pair of rows differing
  only past 2^53, which requires `seq` to be a decimal string, and rendering `seq` through `Number`
  reddens the golden. **Met 2026-12-02**, and it reddens a second thing the fixture cannot say: the
  pair's own test, which until this commit asserted that the two records render IDENTICAL bytes and
  now asserts that they differ.
- Adding a column to `WormLedgerEntry` with a `canonical` disposition and a renderer, and leaving
  `CANONICAL_WORM_FIELDS` alone, fails the build at the set-equality assertion; adding the same column
  with no disposition entry fails it at `CHECKSUM_DISPOSITION`. The two are asserted separately
  because one mutant that reddens both attributes its failure to neither. **Met 2026-12-02 and the
  separation had to be BUILT rather than observed**: the first cut of the first mutant added the
  disposition without adding the column, which reddens the map at `TS2353` and the assertion at
  `TS2322` in one compilation. The column is declared OPTIONAL on the entry now, so no literal moves
  and the only thing that can object is the control under test; mutant 4 fails at `TS2322` alone,
  mutant 5 at `TS1360` alone.
- A row carrying a format id this build cannot render verifies as `unverifiable`, not `broken`, and so
  does a row whose stored format id is not a member of `CANONICAL_FORMATS` at all. **Met 2026-12-02**,
  with a third case this line did not ask for and the parser's own signature does: a `format` column
  holding a non-string answers the same way rather than being coerced, because `String(1)` is `'1'`,
  which IS a member, so a parser taking `string` would accept a numeric column as the format it is
  not. And a FOURTH verdict of the same class, `unknown-chain-key`, which WRM-10's text column has for
  the same reason and which WRM-08's list could not have named.
- A 23505 on a second unique constraint surfaces on the first attempt rather than consuming three;
  boot fails when the ledger table has no constraint under the expected name; and passing the
  constraint name as a string literal at the retry call site reddens
  `check-no-bare-sqlstate.mjs`.
- Red first for WRM-10, against the old shape and holding today
  (`_evidence/review-2026-09-16/engine/RESULT.txt`, section W): two rows at `seq` 1 with a null tenant
  under `UNIQUE (tenant_id, seq)`. After WRM-10: the same pair under `UNIQUE (chain_key, seq)` is refused
  with `23505`, a platform row and a tenant row each take `seq` 1 of their own chains, a row naming no
  tenant joins the platform chain whichever member wrote it, a bypass row about tenant B written from
  tenant A's scope joins B's chain, the migration over a table that already holds rows fills `chain_key`
  before setting it `NOT NULL`, and a boot over a table whose `(tenant_id, seq)` constraint carries the
  expected name is refused because its columns are wrong. Added 2026-09-16 by the cross-tenant review.
- An append under WRM-07's platform member is written with `acknowledgeUnscopedAuditAppends` unset, and a
  bypass row written inside a platform session carries that session's id and principal. Each of the five
  platform outcomes writes a row carrying its declared payload, and an outcome added to the array without
  a payload fails to compile. An append attempted inside the session's read transaction is refused with
  `25006`, which the writer never does, since it appends in its own transaction. Sixty bypasses in one
  window make the next window's first row report ten dropped, and forty report none. Added 2026-09-16 by
  the cross-tenant review.
- **THE INTEGRATION TIER THREE OF THE LINES ABOVE NAME EXISTS AS OF 2026-12-03, and building it is
  what closed WRM-10's and WRM-11's spec anchors**, which had been declared debt in
  `anchor-debt.json` since the day those invariants were written. It is the user's decision of
  2026-12-02 built as stated, a thin harness with no application fixture:
  `tests/helpers/integration_pg.ts` is the one module in this package that imports `pg`, and what
  makes an app unnecessary is that every writer sol publishes takes its database through a
  two-method seam, so a `pg.Client` with `rawQuery` and `transaction` spelled onto it IS a
  `WormQueryClient` and the REAL writer runs against the REAL engine. It REFUSES with exit 2 when it
  cannot reach a cluster and fails a run in which anything was SKIPPED, with no env var for either,
  which inverts the carried arrangement that `real_pg.ts` and `fault_infra.ts` describe and whose
  cost their own headers state in the words "green is not the same as verified". Eleven claims over
  two files, eleven green against PostgreSQL 17.3 with an owner the fixture proves is neither
  superuser nor `BYPASSRLS` before any claim runs. **And its first run found two things no unit
  spec could**: sol writes its raw statements for Lucid, which takes `?`, so a `pg.Client` answered
  `42601` on the writer's own tail read, and `verify` reads the table directly, so on the connection
  a host serves with it answers `empty` over a populated chain. The first is the harness's and is
  repaired in it; the second is the published surface's, was repaired the same day with WRM-02's
  sixth verdict kind and a definer roster, and section 7 carries both the finding and what the
  repair does not reach.
- Red first for WRM-11, holding today under the backoffice policy
  (`_evidence/review-2026-09-16/engine/RESULT.txt`, section A): an admin row written outside its tenant's
  claim and a row with no tenant are refused. After WRM-11, in the fault-injection tier, with a table
  owner and a runtime role the spec proves are neither superuser nor `BYPASSRLS`: the three appends go
  through the function; a direct insert, update or delete by the runtime role is a privilege refusal;
  the insert privilege handed back alone is still a row-security refusal, for tenant B's row and for
  tenant A's own; the tenant policy written `FOR ALL` with the privilege back admits A's own row, which is
  why it is `FOR SELECT`; tenant A reads only its own
  audit rows; a session granted `audit:read` reads all of them; and a boot with the runtime role holding
  `INSERT` on either chain table refuses naming both. Added 2026-09-16 by the cross-tenant review.

## 7. The honesty bound

- **Section 2's correction is the important part of this document's honesty.** My first reading
  concluded core's audit rows had no tamper protection. They have database triggers, which I found by
  reading the migration stub after writing the wrong claim. The claim was wrong for the same reason
  the findings in this bundle exist: the control was one layer away from where I was looking.
- **The two-implementation count is observed** by scanning for chain field names. A third
  implementation using different names would be missed.
- **Five of section 5's orderings were satisfied by the carry rather than by a wave, and they read as
  binding until 2026-12-01.** Each named a publication that had not happened and a consumer,
  `packages/crypto`, that this repository does not contain. The re-point sits beside each one rather
  than being collected here, and what it cost is one reading: an ordering that reads as binding and
  is already met is indistinguishable from one that still binds, and the only way to tell them apart
  was to open the golden.
- **WRM-11 is half-landed and the unlanded half is the ledger's.** Wave 4 landed the audit log's
  append route, so section 5 places in wave 4 a step wave 8 is going to perform. `AUDIT_APPEND_COVERS`
  declaring the asymmetry is the only reason it was findable, which is the argument for declaring an
  asymmetry rather than smoothing it over.
- **The owner-scoped `INSERT` policy was missing, was observed missing on 2026-12-01, and is emitted
  now.** This bullet said it was derived rather than observed, which was true for one day. What makes
  it still worth a bullet is the thing that hid it, because that is not repaired by this step and
  cannot be: the renderer's spec asserted the absence as CORRECT, over rendered text that no engine in
  this repository executes, so the control and the defect agreed with each other and a reader of
  either would have found nothing. The engine half is measured in `_evidence/wave8-2026-12-01/` and
  not inside the suite, because the tier that could run it is the bullet below this one. The limit
  that survives: the same spec now asserts the policy's PRESENCE over the same unexecuted text, so
  what holds the two together is a dated probe a reader has to choose to run, and `README.txt` beside
  it is the only thing that says so.
- **The repair is a policy on a relation sol creates and says nothing about a relation a host
  created.** `IMMUTABLE_TABLES` is the subject, the migration stub is generated from it, and WRM-05's
  own bullet above already records that nothing forces a table carrying immutability triggers into the
  array. A host that chained a table of its own, or that applied the wave-4 install and then wrote its
  own policies, is outside this repair exactly as it was outside the hole.
- **Wave 8's acceptance is mostly engine-shaped and this repository has no tier that can run it.**
  `guaranteeGlobs` returns `unit` alone, `packages/sol/tests/@integration/` does not exist, and
  `runIntegrationSuite`, which `real_pg.ts`, `fault_infra.ts` and `required_run.ts` each name in the
  present tense as the mechanism that makes a self-skipped tier fail rather than pass, exists nowhere
  in this tree. The AI satellite's four real-PG audit specs are carried, typecheck and are selected
  by no runner. So WRM-05's and WRM-09's mutant pairs and WRM-10's and WRM-11's specs have no harness
  to be red in, and building one is wave 8's work by the user's decision of 2026-12-01 rather than a
  line this document may assume.
- **Two of WRM-10's and WRM-11's five anchors named a file this tree will not have, and they were
  re-pointed on 2026-12-01; the other three name files later steps write.** WRM-11's `derivation` and
  `choke` pointed at `packages/sol/src/audit/chain_table_grants.ts` while wave 4 had landed the
  mechanism in `audit/audit_chain_install.ts` and `audit/unpublished/audit_append.ts`, so both now
  name those and both resolve, which took two rows out of `anchor-debt.json` and put two marked spans
  into the source. The three that stay are debt for a reason that is not a wrong name: WRM-10's
  `exhaustive` names `audit/worm_chain_key.ts`, which this wave's second step writes, and the two
  `spec` rows name `packages/sol/tests/@integration/`, which its third step builds. **What this cost
  is one reading and the lesson is the gate's and not the anchors'**: a declared-debt row says "no
  file yet" and cannot say whether anybody is ever going to write one, so for eleven weeks two rows
  waiting for nobody sat beside three waiting for a wave and read identically. The debt reasons now
  name the step rather than the wave, which is the cheapest thing that distinguishes them and is still
  prose a gate cannot check.
- **`check-anchors.mjs` reads `*Anchors.*` as a line of its own, and a sentence above the list deletes
  the field.** Found by doing it: the first version of WRM-11's re-point note sat between the field and
  its bullets, the parser took the field's first non-bullet line as the end of the list, and the gate
  reported the one of the three rows that carries declared debt as "an anchor no document declares",
  which is a true message about a cause two lines away. The note sits below the list now. It is the
  same class as the two guards the AI rebuild's tools rail measured pinning a spelling rather than a
  rule, read from the document's side: a field whose SHAPE is load-bearing while nothing but the
  parser states the shape.
- **`wormChecksum`'s absence from every barrel is observed.** The claim that Conto's fallback does
  not compile follows from that and was not compiled.
- **WRM-03's failure-posture recommendation is a judgement**, and section 8 puts it to the user because
  the opposite case is real: an audit write that must succeed is a stronger guarantee and a worse
  availability property. **TAKEN IN THE HALF SOL CAN TAKE, 2026-12-04**, and the divergence is in the
  block: `log()` answers a row, so a failed append has none to return, and the two shapes that would
  let it swallow the failure are both worse than a throw. What the recommendation asked for and this
  landing gives is that the failure is never SILENT, from every audit append rather than from one
  caller, and whether the audited REQUEST fails is the call site's.
- **THREE THINGS WRM-03's LANDING DOES NOT REACH, 2026-12-04.** A host that never runs the backfill
  keeps an audit table with no chain columns, where the published service's append fails at the
  database naming a column that does not exist: that is loud rather than silent, which is the right
  posture, and it is not a working one. The pre-chain rows of a host that DOES run it are unchained
  by decision 3, so the chain's guarantee begins at the anchor row and the rows before it are
  protected by the triggers alone, which is the layering this invariant's altitude already describes
  with one layer missing for that prefix. And the chain says nothing about a row that was never
  written: a caller that swallows `log()`'s throw loses the row and keeps the event, which is why the
  event exists, and nothing here can tell a row nobody tried to write from one nobody wanted.
- **THE SCAN'S FIRST RULE IS NAME-SHAPED, which is the limit it shares with every scan in this
  document.** A module that assembled the append function's name by concatenation reaches it
  unseen. What answers that is the engine rather than the scan: the runtime role holds `EXECUTE` on
  the function and no privilege on the relation, so a hand-rolled call still cannot write a row the
  policies refuse, and what it CAN do is choose a position the chain never agreed to, which `verify`
  then reports at that `seq` for ever. The scan makes the correct route the only spelled one and does
  not make the other unrepresentable.
- **Nothing here was verified by planting a mutant when this document was written**, including the
  claim that the triggers currently reject an UPDATE, which is still unplanted. What HAS been planted
  since, and is listed so this bullet stops being read as covering the whole document: WRM-04's five
  on 2026-12-01; the owner-scoped `INSERT` policy twice, as the state of the tree at `f909848` and as
  a plant against the repaired renderer; WRM-08's field reorder, its `Number(seq)` rendering, its two
  compile-time controls in isolation and its set-equality assertion in both directions; and WRM-10's
  re-derivation at verify. **This list was already one commit stale when it was written and is
  corrected rather than extended**: `c0c40d3` planted seven over WRM-09, each killed by a named
  oracle, one of which SURVIVED and found that the emission of `guard.worm_retry_unattributed` had no
  witness at all. WRM-07 has seven of its own as of 2026-12-02: the seam made optional again, the
  unscoped refusal turned into a pass, the emission deleted while the refusal stayed, `bypass` joined
  to the refused arm, the scoped comparison dropped, the seam's four questions reordered so the
  tenant is asked before the bypass, and `isCanonicalWormSeam` judged by name. Two of the seven are
  killed by the scan alone and five by a test named in the plant script. **WRM-05's reader half has
  TWELVE as of 2026-12-03**, which corrects this bullet's last sentence rather than extending it: the
  enablement parser accepting any string, the `tgtype` parser masking a non-integer, the fourth
  observation member folded away, a failed read returning a partial matrix, the vocabulary written as
  a literal union, the `WHEN` clause not consulted, the level compared uniformly to `row`, decision
  6 reversed so `'R'` counts as refusing, `'O'` reported as an error, `unreadable` treated as
  refusing, the doctor check assembling its own projection, and the scan's own subject widened to
  `pg_constraint`. Nine die by a test printed by name and three by a guard. **Mutant 4's typecheck is
  CLEAN and that is the finding in the set**: `return {} as ImmutabilityTriggerMatrix` compiles,
  because an assertion does not check the shape it asserts, so the only oracle for a reader that
  returns a partial matrix is a spec that counts the slots. That is the same hole SCP-04's record
  named about its mint's literal, one surface over. **WRM-06 has eight as of the
  same day**: the carried `void` signature restored, which dies by the typecheck because the compile
  claims' directives go unused AND the null arm stops compiling; the contract version left at `1`,
  which dies twice; the older-version refusal dropped; the parser trusting whatever a sink returned;
  an `accepted` receipt taken at its word with no anchor; a deferral reported as a rejection; the
  rejection emission deleted while the verdict stays; and the declared fork's ledger row renamed,
  which fires BOTH of that ledger's directions at once, the undeclared fork and the row standing over
  nothing. WRM-01, WRM-03 and WRM-05 have none.
- The claim that the AI package's fork "at least accepts a checkpoint seed" is taken from the
  inventory and was not re-read.
- **WRM-01 to WRM-04 were written before the demand ledger was routed, and at that moment five rows this
  document owns were covered by nothing**: 10, 17, 19, 60 and 61. WRM-06 through WRM-09 close 17, 19, 60 and
  61. **Row 10 is routed `partial`, not closed**, and the reason is structural rather than a lapse of
  effort: the control the demand names lives in the compliance satellite, which leaves sol, so sol can
  publish the reader that makes the control able to be right and cannot make the control use it. The
  ordering is worth a reader's attention rather than being tidied away, because the first four
  invariants were derived from reading core and the last five were derived from what two satellites
  said they needed, and those are different evidence with different failure modes.
- **Nothing in WRM-05 to WRM-09 was compiled, run or measured, AND THE SET IS NOW EMPTY as of
  2026-12-03.** WRM-08 left it that day, WRM-09 left it with `c0c40d3`, which planted seven mutants
  over it, WRM-07 left it with the commit that landed the seam, which planted seven of its own, and
  WRM-06 left it with the commit that landed the receipt, which planted eight and found this document
  wrong about its own runtime control. **AND WRM-05 LEFT IT TOO, BOTH HALVES, ON 2026-12-03**, which
  empties the set this bullet has carried since the document was written. Three dated runs against
  PostgreSQL 17.3 with an owner that is neither superuser nor `BYPASSRLS`, in
  `_evidence/wave8-2026-12-01/`: `RESULT-w4.txt`, twenty-three claims on the ENGINE before any of this
  existed, which is what the stubs' triggers read as, that a per-row TRUNCATE trigger is refused
  `0A000`, the replica-session route and that no projection of `pg_trigger` can see it happened, that
  `ENABLE ALWAYS` is idempotent and answers that route, that one trigger disabled on one table is a
  state only a per-trigger reader can report, the inert trigger, the replaced function body, and
  `GRANT SET ON PARAMETER` as the one way a host hands the replica route to request-path code;
  `RESULT-w5.txt`, sixteen on the READER driven through the built module; and `RESULT-w6.txt`,
  fourteen on the GENERATOR's own output run in a transaction, the boot verdict read off the catalog it
  produced, its idempotence, the three tampered shapes each refusing with their own repair named, the
  down statements, and the acknowledgement admitting the boot while still reporting every slot. What
  no run here reaches is the COMMAND: nothing in this repository has ever executed an ace command,
  because every one value-imports `@adonisjs/lucid/services/db`, which throws `booted` in a bare
  process, so `sol:audit:harden` is held by the renderer's own measurements and by a spec over its
  manifest row, and not by having been run. **WRM-08's two owed `tsc` checks are done and one of them
  refuted the reason it was asked for.** The `as const satisfies Record<keyof WormLedgerEntry,
  ChecksumDisposition>` compiles and its literal `kind` values do survive the `satisfies`, so the
  set-equality assertion is computable from the map, which is what the check was for. The assertion
  itself was written `[Exclude<A, B>] extends [never]` on the belief that the naked form inverts over
  an empty `Exclude`; planted in all three states, it does not, because distribution needs a naked
  type parameter. So the wrapper is defensive rather than load-bearing, the code says so, and the
  cost of the belief was one paragraph written as a measurement before it was one.
- **Nothing forces a table that carries immutability triggers into `IMMUTABLE_TABLES`.** The `Record`
  forces an observation for every member of the array; it does not force membership. For sol's own two
  tables the migration stub is generated from the array, so a table cannot get triggers from sol
  without being in it, and that half is a derivation, stated in WRM-05's mechanism where it belongs rather
  than only here. A table a host adds triggers to by hand is outside every mechanism in WRM-05, and calling
  that "by construction" would be the dishonest strong claim `00-foundation.md` section 2 forbids.
- **Sol has no consumer of `readImmutabilityTriggers()` that a host cannot decline.** **THAT IS FALSE
  AS OF 2026-12-03 AND THE BULLET IS KEPT FOR THE CORRECTION UNDERNEATH IT.** The consumer exists,
  `health/unpublished/immutability_triggers_check.ts`, and it is in `builtInChecks`, which every host
  that boots the provider registers; what it reports is a VERDICT, since the reader deliberately
  publishes none, so the `'R'` answer of section 8's decision 6 lives there and the compliance
  satellite inherits it in wave 10 rather than re-deciding it. The residue that survives is the one
  that always mattered: a host that never runs the doctor never reaches the reader. The doctor check
  the companion edit adds is a built-in, and `16-health-doctor.md` records `builtInChecks` as an opt-in
  set with its open decision 2 recommending it stay that way. The compliance consumer arrives in wave
  10. **THE PREMISE OF THIS BULLET IS FALSE OF THIS TREE AND IT WAS MEASURED ON 2026-12-02 WHILE
  LANDING WRM-07's OWN DOCTOR LINE.** `boot/diagnostics_wiring.ts` registers every member of
  `builtInChecks` into `DoctorService` inside the container factory, unconditionally, on every host
  that boots the provider: what a host opts into is RUNNING the doctor at all, and what the two
  checks excluded in that list's docblock are opting out of is the list itself. So a check added
  there is reached by every doctor run, which is a stronger reachability claim than this bullet or
  `16-health-doctor.md`'s decision 2 makes. The residue that survives the correction is the one that
  always mattered and is narrower: a host that never runs the doctor never reaches the reader, and
  between WRM-05's wave and wave 10 the only guaranteed consumer is still the reader's own mutant. An earlier draft of WRM-05 said the reader is reached "on every doctor run" and that was false; the
  correction is left visible because a control whose reachability was asserted rather than traced is
  what `06-isolation.md`'s ISO-04 records happening in core.
- **Reading `tgenabled` does not prove the trigger fired**, and there are two ways past the reader that
  it cannot see. A session with `session_replication_role` set to `replica` suppresses a trigger whose
  `tgenabled` is `'O'`, and no projection of `pg_trigger` can see that some past session had it set.
  And both stubs point their three triggers at one shared function, `worm_ledger_no_mutate`, whose body
  can be replaced with `RETURN NEW` by anyone who could disable a trigger, leaving all six observations
  reading `'O'`. WRM-05 makes a reader report what it observed instead of what it assumed. It does not make
  any consumer a proof of immutability, and the layer that detects the write that got through anyway is
  WRM-03's chain, which is the argument for having both.
  **BOTH ROUTES ARE OBSERVED NOW, THERE IS A THIRD, AND THE SENTENCE ABOUT THE SHARED FUNCTION IS
  WRONG, 2026-12-03.** The replica route and the replaced body were reproduced on this cluster
  (`_evidence/wave8-2026-12-01/RESULT-w4.txt`, W4-08 to W4-10 and W4-19 to W4-20). There is no ONE
  shared function: each stub declares its own, so a replaced body leaves THREE observations reading
  clean and not six, which is a narrower claim and the same hole. Two facts the bullet did not have:
  the replica route needs a SUPERUSER session, because `session_replication_role` is `SUSET` and the
  chain table's own non-superuser owner is refused it (W4-07, W4-21), and a host can hand that route
  to request-path code with `GRANT SET ON PARAMETER session_replication_role`, which exists from
  PostgreSQL 15, which nothing in sol can see, and which `ENABLE ALWAYS` is then the only thing in the
  way of (W4-22, W4-23). The THIRD route is the one that makes the shape read necessary rather than
  thorough: a trigger recreated `WHEN (false)` reads `'A'`, carries an unchanged function digest, and
  permits the write (W4-16 to W4-18), so enablement and a digest together say nothing about whether a
  trigger fires.
- **WRM-05's scan covers sol's tree only**, so a satellite that assembles its own catalog query is outside
  it, and the scan is name-shaped over `pg_trigger` and `tgenabled`, so a query built from string
  fragments passes it. **LANDED 2026-12-03 WITH FOUR RULES RATHER THAN ONE, and both halves of this
  bullet stand with two things added.** It is over `tgtype` and `tgqual` as well, which are the two
  columns the shape read needs. Rule 2 holds the other direction, that the reader still names all
  four, so a choke that has stopped being one is red rather than vacuously green. Rule 3 is this
  bullet's own next sentence turned into a rule: a subject that is narrow only because nobody has
  widened it is held by nothing, so the gate asserts that WRM-09's catalog read reads one of the five
  relations it does NOT own AND that the gate reports nothing against it, which makes a widening to
  `pg_constraint` red in the same run. Rule 4 holds the enablement vocabulary against being written as
  a literal union. **Rule 4 is not the rule the gate first had and the first one was red on correct
  code**, which is recorded in the gate's own header: written as a ban on a chain-table trigger NAME,
  it reported four violations over `sol_platform_designated_no_delete`, SCP-05's append-only guard on
  a relation that is not a chain table at all, and it could not have told the hardening half's
  generator from a consumer either. It is deliberately not scoped to `pg_class`, `pg_constraint` or
  `information_schema.`, because WRM-09's boot check and the RLS boot probe read those legitimately, and a
  scan that forbade them would have been repaired by an allowlist on the day it landed.
- **`verify` HAD NO ROUTE TO THE ROWS ON A DEFAULT HOST AND ANSWERED `empty` RATHER THAN SAYING SO.
  OBSERVED 2026-12-03 in the integration tier's first run and REPAIRED THE SAME DAY, and the bullet
  is kept in the tense it was written in because the repair is the only reason the rest of it reads
  as history.** `verify` reads its chain with a direct `SELECT` against the table, and a member of
  `IMMUTABLE_TABLES` is reachable by the runtime role only through ISO-13's tenant policy, which
  requires that chain's claim to be set on the reading session. So a walk made on the connection a
  host serves with, outside any claim, sees NO row and returns `{ kind: 'empty' }`, which is the
  verdict that means the chain has no rows. Measured both ways in
  `tests/@integration/fault_injection/worm_chain_key.spec.ts`: the same two rows, written by the same
  writer, verify `intact` with `checked: 2` through the owner's session and `empty` through the
  runtime role's, whose own `count(*)` on the table answers 0 while the owner's answers 2. **It is
  WRM-02's own argument one layer out.** That invariant replaced `{ ok: true }` because the value
  meaning intact was standing in for "I could not measure"; `empty` is now standing in for "I could
  not see", which is the same collapse in the same function with a bigger vocabulary. **Nothing in
  `packages/sol/src` calls `verify`**, so the defect is in the published surface a host reaches
  rather than in a path sol runs, which is why no gate and no unit claim could see it: every unit
  claim runs against a fake, and a fake hands back what it was given whatever claim the session
  carries. **THE REPAIR LANDED THE SAME DAY AND IT IS A ROSTER RATHER THAN A FLAG ON THE EMPTY ARM**,
  because the empty table was not the worse half: a session carrying ONE tenant's claim read that
  chain end to end and returned `intact` over one chain of however many exist, a green tick an
  auditor reads as "the ledger verifies", reached with nothing going wrong and no budget spent.
  `sol_worm_chains` is a definer read that names every chain and its tail, which is `sol_worm_tail`
  enumerated and carries W3-09's leak and no wider, so `empty` is PROVEN by an empty roster and the
  walk reconciles the tail it reached in each chain against the tail that exists. The sixth verdict
  is `unreadable`, carrying the CHAIN KEYS rather than an anchor, since a chain it could not see has
  no row to name, and its second reason is the host whose install predates the function, where
  `42883` is read as `no-chain-route` rather than as an exception from a verifier. **What the repair
  does NOT reach is a host that never runs the migration again**: the roster function arrives with
  `renderAuditChainInstall`, so a host that took WRM-11's migration before 2026-12-03 and never
  re-runs it gets `no-chain-route` on every walk, which is the honest answer and not a working one.
  The claim in the tier's spec was written as the state of the tree before the repair and now asserts
  the repair, which is the w1 to `0e078b1` shape inside one day rather than across two commits.
- **WRM-06's receipt does not make a lying sink unrepresentable.** `RemoteAnchorRef` is structural, so a
  destination can return `accepted` with a fabricated remote reference and nothing in the type system
  objects. What the receipt forbids is the silent one, and what catches the lying one is
  reconciliation against the remote, which this document does not specify. WRM-06's anti-fork scan clause
  also has no subject until a satellite package exists beside sol, so it cannot go red before that
  wave, which is the same limit WRM-05's scan carries. **THE SECOND HALF OF THAT IS NO LONGER TRUE
  AND WAS MEASURED ON 2026-12-02.** Four satellites exist beside sol, so the clause is checkable
  rather than hypothetical. `check-no-audit-forks.mjs` carries it with WRM-01's checksum clause, one
  file as the fix order asks, and WRM-01's clause finds exactly one fork, the declared row in
  `packages/sol/audit-forks.debt.json`. **Clause 1 found its subject on the day it landed, and it
  took TWO repairs to the gate before it could see it, neither of which its own self-test caught.**
  The fork is the one the fix order's re-point is corrected for above. First, the clause recognised
  `Array<T>`, `Record<K, T>` and the other generic spellings and NOT `T[]`, which is the commoner
  form in this corpus and the one the real fork used, so it reported nothing over 664 files and read
  as "no satellite forks this contract". Second, and worse, the ledger was keyed by FILE while its
  rows carry a `clause` field: the one row, admitted for clause 2 on `ai_audit_writer.ts`, silently
  excused clause 1 in that same file, which is the file clause 1's violation was sitting in. So the
  gate would have reported nothing about the one fork this invariant is about, in the one file it had
  a row for, and a self-test case asserted that behaviour as if it were intended. The exemption is
  per (file, clause) now, which is the correction ISO-10's ledger took on 2026-12-01 for the same
  reason in the same words, and the repaired clause was watched going red on the fork before it was
  repaired in the tree. The limit that survives is the one both invariants state and no scan can fix:
  both clauses are name-shaped, so a chain calling its fields `digest` and `ancestor` is invisible.
- **WRM-07 removes the omission and does not remove the echo.** A required seam cannot be left unwired, and
  a host can still answer `{ kind: 'scoped' }` with the row's own tenant, which makes the writer's
  comparison compare a value against itself: inert-guard form two, reproducing the anchor's "absent
  means the caller-supplied tenant is trusted" behind a seam that looks wired. The scan forbids that
  spelling inside sol and the doctor reports whether the seam is sol's own `solActiveScope` by
  identity. Both make it conspicuous. Neither makes it impossible, and branding the tenant id is
  refused in the invariant with the reason. **Landed 2026-12-02, and the doctor half is weaker than
  this bullet implies in one way worth naming.** The check reports the seams of writers constructed IN
  THIS PROCESS, since nothing registers a writer with sol, so a host whose doctor runs in a separate
  process from its serving workers reads a report about the doctor's own process and gets the "no
  writer was constructed here" answer rather than a finding about the host. That answer is distinct
  from a clean one and says what it does not know, which is the honest version of the limit, and the
  two converge the moment sol holds a writer of its own, which is WRM-03.
- **WRM-08's golden exists, and it has now MOVED once, deliberately.** This bullet said it did not
  exist; `ef8d232` generated it over the carried canonicaliser on 2026-12-01 and the commit of
  2026-12-02 regenerated it, because `seq` becoming a decimal string and `chain` joining the fields
  are both serialisation changes and the fixture's whole purpose is that such a change is a reviewed
  diff. What the two days bought is the pair: the first fixture is what the second one's diff is read
  against, and a golden generated only after the change would have proved that nothing changed since
  the change. **The limit the move exposes is the one the fixture cannot close**: a golden pins the
  bytes of the rows it CARRIES, so a field every record leaves at one value is pinned at that value
  only, and a renderer that ignored it would keep the fixture byte-equal. There is a test holding
  every member of `CANONICAL_WORM_FIELDS` against the records in that direction now, and it is a test
  rather than a type because the array cannot see what a fixture varies.
- **WRM-08's disposition map forces a declaration, not a correct one.** A new column declared `excluded`
  with a careless reason is outside the checksum and compiles. The silent case is what the map removes.
- **WRM-08 uses a compile-time construct the catalogue does not carry**, `Record<keyof Interface, V>` with
  a set-equality assertion over an ordered array. It is construct one's shape with a different closed
  key source and it is named as such in the invariant rather than cited as construct one. A ninth row
  in `00-foundation.md` section 5 is owed, and it is that document's change to make.
- **WRM-09's scan cannot be complete**, because `useUnknownInCatchVariables` is `false` and the catch
  binding is `any`. The spellings it still misses are named in the invariant rather than left for a
  reader to find, and the fourth clause it gained, on a string literal in the retry predicate's
  constraint position, does not cover a constraint name written inside a raw SQL string.
- **WRM-09's boot check is discipline rule 4, not construct seven.** Nothing is derived; a constant is
  compared against `pg_constraint`. The previous draft withdrew a construct-seven citation and then
  called the replacement a derivation, which was the same overclaim twice.
- **That the driver populates `constraint` on a unique violation is the ledger row's claim, not an
  observation made here.** WRM-09's fail-closed branch is built for it being absent, which is the right
  posture either way, and the metric on that branch is how the assumption gets tested in production
  rather than in a document.
- **Row 19 is carried as decided, not as agreed.** Two lenses read the same conto document and reached
  opposite conclusions about whether the demand exists at all. WRM-07 does not settle that reading and
  cannot. It takes the position that the stronger of the two inherited forms is the one sol keeps,
  which is correct under either lens because the lens that sees no demand is indifferent rather than
  opposed, and section 8 puts the posture that follows from it to the user.
- **Two acceptance lines are owed to bundles this document cannot edit.** The compliance bundle owes
  the wave-10 line asserting its control answers action-needed for a present but disabled trigger, and
  `00-foundation.md` owes the catalogue row named above. Both are named here so they are visible rather
  than assumed.
- **WRM-11's engine half is observed and its writer half is read.** Added 2026-09-16 by the cross-tenant
  review. The grants, the definer function, the role-scoped policy and the reads were run against
  PostgreSQL 17.3 with an owner that is neither superuser nor `BYPASSRLS`, and so was the refusal of an
  append inside a read-only platform transaction; the definer tail read, the boot check and the
  renderer's reading of `IMMUTABLE_TABLES` are design. Whether a managed PostgreSQL lets a host's
  migration role own a `SECURITY DEFINER` function was not checked for any provider.
- **WRM-10's engine half is observed and its writer half is read.** Added 2026-09-16 by the cross-tenant
  review. The unique-constraint behaviour and the catalog read of a constraint's columns and type were
  run against PostgreSQL 17.3; the renderer, the derivation from the row's tenant, the lock keyed on the
  chain, the backfill and the disposition of `chain` are design. From wave 9 the lock goes through
  EGR-07's allocator, whose key derivation for a string was not re-read for this block. The platform
  chain is one tail for the deployment, so every row naming no tenant waits on one lock; its rate was
  not measured, and section 8's decision 10 keeps it to session-level rows for that reason.
- **The platform outcomes and their payloads are design.** Added the same day. The report's fields were
  given a verdict each, and no row was written by sol; `09-isthmus.md` records the Isthmus row for wave
  10 and does not type it.
- **Three claims in WRM-05, WRM-08 and WRM-09 are "would stay green" claims and only one of them has a row in
  `19-verification.md`'s VRF-03 table**, whose table is hand-listed and whose count appears in five
  sentences that the table does not generate. The companion edit adds WRM-08's and names all five. Until
  VRF-03's count is derived rather than written, a document that adds a ninth claim reddens nothing, which
  is the hand-listed-scope shape `00-foundation.md` section 5 measures on the lint file list.

## 8. Open decisions owned by the user

1. **Is the audit write best-effort or blocking after WRM-03?** Recommended: best-effort with a
   high-severity event. An audit write that fails its own request converts an observability control
   into an availability risk, and the immutability triggers plus the chain already make undetected
   tampering hard. The counter-argument, that an unrecorded privileged action is worse than a failed
   request, applies to a narrow class of actions, and the middle option is a per-action flag which is
   a third posture nobody would maintain.
2. **Does `verify`'s budget default, or is it required?** Recommended: required, with no default. A
   default budget is a number somebody picks once and nobody revisits, and the caller always knows
   more than sol does about how long it may spend.
3. **Are the three new columns backfilled, or does the chain start at the migration?** Recommended:
   the chain starts at the migration, with a recorded anchor saying so, so `verify` reports `intact`
   from that point rather than `broken` at row one. Backfilling would compute checksums over rows
   nobody can attest to, which is a chain that proves nothing while looking like one.
4. **Is an append with no active tenancy scope refused, or allowed under an acknowledgement flag?**
   This is the decision WRM-07 leaves open, and it is the live half of the disputed row 19. Recommended:
   `unscoped` refused by default, allowed under `acknowledgeUnscopedAuditAppends` with a doctor check,
   per discipline rule seven; `bypass` never refused, which is not part of the decision and is stated
   so the decision cannot silently take it. The cost of the recommended default is real and should be
   read before agreeing: every scheduled job, CLI command and migration that writes an audit row is
   unscoped, so the default posture rejects a large and legitimate class of appends until the host
   either passes a scope or acknowledges that it will not. The reason `bypass` is carved out by
   construction is that `recordScopeBypass` writes exactly when the scope has been dropped, so a
   fail-closed default over a two-member union would refuse the one row `02-boundary.md` promises is
   never invisible and hand it to WRM-04's fail-open path as an event. A decision that silently disables
   the bundle's headline promise is not the same decision as one that inconveniences cron jobs. The
   counter-argument to the flag is that it will be set on day one by every host and will then mean
   nothing, which is a fair description of what happens to acknowledgement flags. It is still better
   than the current state, where the same posture is reached by omitting a field, and the doctor's
   identity report on the seam is what keeps the third option, answering `scoped` with the caller's own
   tenant, from being the quiet way around this decision.
5. **Does a `rejected` receipt from an off-box destination fail the audited request?** Recommended: no,
   for decision one's reason, and the receipt's value is that the anchor does not advance and the event
   fires. A host running an off-box anchor for a regulator may want the opposite, and the honest way to
   offer that is per destination at registration rather than as a global posture, because a fleet with
   two destinations will want two answers.
6. **Does `tgenabled = 'R'` count as satisfied?** Recommended: no. A replica-mode trigger does not fire
   on a primary, so reporting it as satisfied is the exact defect row 10 names, one level further in.
   The case for the other answer is a deployment whose writes arrive through logical replication, where
   `'R'` is the mode that fires and `'O'` is the one that does not. Sol has no way to know which of
   those a host is, which is why this is the user's decision and not a default sol can derive. The
   decision is recorded here because sol publishes the vocabulary as a closed array; the `Record` that
   implements it lives in the compliance satellite, and that bundle inherits this answer rather than
   re-deciding it. The array is what makes the inheritance checkable: a satellite that forgets `'R'`
   does not compile.
   **TAKEN AS RECOMMENDED 2026-12-03, and the `Record` that implements it is in SOL as well as in the
   satellite**, because the reader needed a consumer in this package and a verdict is what a consumer
   gives: `health/unpublished/immutability_triggers_check.ts` answers `mutable` for `'R'`, in a closed
   `switch` with `assertNever` rather than a `Record`, with the reason in the message an operator
   reads. So the satellite inherits a decision sol has already implemented once rather than a sentence,
   which is strictly better for it than this paragraph anticipated.
7. **Is sol's immutability doctor check opt-in, like every other built-in check, or is it the first
   opt-out one?** Recommended: opt-in, consistent with `16-health-doctor.md`'s open decision 2, and the
   cost of that recommendation is stated rather than buried: a host that registers nothing never reads
   `readImmutabilityTriggers()` at all, so between WRM-05's wave and wave 10 sol publishes a reader whose
   only guaranteed consumer is its own mutant. The case for the other answer is that this particular
   check reads a control the package's own migrations installed, so a host that took the migration and
   declines the check is in a state sol created and cannot see.
   **THIS DECISION'S PREMISE IS FALSE OF THIS TREE AND IT IS THEREFORE NOT THE DECISION IT LOOKS LIKE,
   measured 2026-12-02 and acted on 2026-12-03.** `boot/diagnostics_wiring.ts` registers every member
   of `builtInChecks` into `DoctorService` inside the container factory, unconditionally, on every
   host that boots the provider, so there is no opt-in register for a check to go in: what a host opts
   into is RUNNING the doctor, and what the two checks excluded from that list are opting out of is
   the list itself. "Opt-in" as this decision describes it is therefore not on offer, and the nearest
   thing to it is leaving the check outside the list, which is not opt-in but NO CONSUMER, which is
   the R4 the second panel called fatal against the first draft of this invariant and is the cost this
   decision states in its own words. The check is in the list. The surviving half of this decision is
   its own counter-argument, which argues for exactly that, and what is left for the user is the
   placement rather than the premise. The sibling decision this one was made "consistent with",
   `16-health-doctor.md`'s open decision 2, rests on the same false premise and is that document's to
   correct in wave 9.

Items 8 to 11 were added 2026-09-16 by the cross-tenant review (`REVIEW-2026-09-16-cross-tenant.md`),
each decided that day by the orchestrator under the user's instruction to confirm and apply the
validated report, reversible, with the alternative kept visible.

8. **Is a platform session's row ever refused?** Decided: never, by construction, for decision 4's
   reason about `bypass`: it is the record of an access across tenants, so refusing it by default would
   hide the one thing this document keeps visible. The alternative kept visible is to treat it as an
   `unscoped` append, which the default refuses, which would make every platform session depend on a
   host having set `acknowledgeUnscopedAuditAppends`.
9. **Is the chain key an explicit column, or `UNIQUE NULLS NOT DISTINCT` over the tenant?** Decided: the
   explicit column, because it makes the platform chain a declared value, keeps the null out of the key,
   and does not tie the chain's integrity to PostgreSQL 15 or later. The alternative kept visible is the
   constraint option, which the review observed working on 17.3, and which would leave the null as the
   key.
10. **Which rows does a platform session write, and does the audit trail answer "who saw tenant X"?**
    Decided: one row when a session opens, is refused or closes, one row per session and relation
    swept, and one row in the entered tenant's own chain for every `enterTenant`; sol writes no row per
    query. So the question has two answers of different precision: every session that entered X,
    exactly, from X's chain; and every session that swept a relation holding X's rows while it was open,
    as a superset, since the kernel does not read a sweep's result to learn which tenants it contained.
    A satellite that needs the exact set for a sweep records the tenant ids it returned, in its own rows.
    The five rows are WRM-07's closed outcome array, `opened`, `refused`, `swept`, `tenant-entered` and
    `closed`, with the payloads and the per-field verdicts that block's extension writes. The report's
    compliance question, sessions whose tenant ids contain X, is answered for entries by X's own chain
    and for sweeps by joining the `swept` rows to the relations that hold X's rows. The alternative kept
    visible is the report's row per query carrying the tenant ids read, which puts a write on every read
    of the fleet and asks the kernel to inspect results it only routes.
11. **On which plane do the two chain tables live, and who reads them across tenants?** Decided: both are
    per-tenant shared-plane relations sol owns, which is where the old tree already puts them, and
    `08-scope.md`'s SCP-04 had left `worm_ledger`'s plane to this document. `tenant_audit_logs` declares
    `tenantNull: 'unattributed'`, since a row with no tenant is a platform row no tenant should read;
    `worm_ledger` declares `'not-null'`; both declare `platformRead: { grant: 'audit:read' }`, which makes
    `audit:read` a fourth grant sol declares, and both are written only through WRM-11. The alternative
    kept visible is to place both on the central plane, out of the backstop's reach, which would leave a
    tenant's own audit rows readable by any code on the central connection and would make "a tenant reads
    its own audit trail" a filter somebody has to remember again.
