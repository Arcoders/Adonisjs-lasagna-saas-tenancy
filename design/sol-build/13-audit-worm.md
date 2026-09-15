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
without a booted application, which section 1 records as a property worth keeping. Row 19 is disputed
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
core's eight elements in core's order with `seq` in position two. Order is not type-checkable and is
not claimed to be; the golden is what pins it. What is type-checked is that the array and the map's
`canonical` keys are the same set, in both directions, by an `Exclude`-to-`never` assertion consumed
by a `const`. Without it the array is closed against deletion and open against addition, and a new
audit column falls outside the checksum while the golden stays green, because the fixture row does not
carry it.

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
from anything, a constant is compared against what the database reports.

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

WRM-02 before WRM-01. The published verdict is a breaking type and crypto consumes it, so publishing the
writer with the old verdict and changing it afterwards is two breaks where one would do. This is one
of the six decisions the inventory says cannot wait, and it is why.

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

WRM-06 before WRM-01, for WRM-02's reason exactly. The sink's return type is a MAJOR contract-version bump on a
shipped surface, and publishing the sink under `/audit` with the void signature and changing it
afterwards is two breaks where one would do. The satellites' two forks are deleted in the same wave,
so the surface is published once in its final shape and the forks disappear at the moment the reason
for them does. The source scan that forbids a second registry of audit destinations is created in
WRM-06's wave and gains WRM-01's checksum clause in WRM-01's, rather than the other way round: a wave that lands
first cannot extend a scan a later wave introduces.

WRM-07 after WRM-01 and `03-abi.md`'s ABI-06. `WormLedgerWriterDeps` is unexported today, so making a field
required is a break no consumer package can see fail until the type is published. Landing it first
would mean the deployment that breaks is a host's, at runtime, rather than a build.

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

None of these five collides with another's guard, and one near-collision is worth recording because
the previous draft of this document shipped it. WRM-05's choke scan was written over `pg_trigger`,
`pg_class`, `pg_constraint` and `information_schema.`, and WRM-09's boot check reads `pg_constraint` from
sol, so the two invariants in this same section would have made each other red on the day the second
one landed, with a hand-maintained allowlist as the only repair. The scan is now scoped to `pg_trigger`
and `tgenabled`, which is what the trigger reader actually owns, and the other legitimate catalog
readers in sol are named in WRM-05's mechanism.

## 6. Acceptance

- Red first: `verify()` against a chain longer than any budget, asserting it currently answers
  `{ ok: true }`. That is the gap.
- `wormChecksum` is importable from `/audit`, and Conto's declared fallback compiles. Verified by
  compiling the import, which does not compile today.
- No package outside sol declares a chain implementation.
- A row updated by a superuser, with the trigger dropped, is detected by `verify` as `broken` with the
  sequence named. Fault-injection tier, since it needs a real PostgreSQL and a dropped trigger.
- The three triggers still reject an `UPDATE` after WRM-03's columns are added.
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
  into the array.
- `parseTriggerEnablement` returns `unknown` for a `tgenabled` value outside `TRIGGER_ENABLEMENTS`,
  and the observation for it is `unreadable`, not a verdict.
- `check-no-trigger-catalog-query-outside-reader.mjs` is green with WRM-09's boot check present, which is
  the assertion that the two scans in this document do not fight.
- A destination whose `write` returns `void` does not compile, one declaring
  `AUDIT_CONTRACT_VERSION` `1` is rejected at registration, and a plain-JavaScript sink returning
  `undefined` records a malformed receipt on first write rather than advancing an anchor.
- Constructing `WormLedgerWriterDeps` without `activeScope` does not compile; an append under
  `{ kind: 'unscoped' }` with no acknowledgement flag is refused with
  `guard.worm_unscoped_append_refused` emitted; an append under `{ kind: 'bypass' }` is written with
  the flag unset; and `check-worm-writer-scope-seam.mjs` goes red on a sol-side construction that
  passes anything other than `solActiveScope`.
- The canonical golden is byte-equal, and reordering two fields in `CANONICAL_WORM_FIELDS` reddens it
  while every chain spec stays green. Both halves are asserted.
- The golden's fixture carries a `seq` above `Number.MAX_SAFE_INTEGER` and a pair of rows differing
  only past 2^53, which requires `seq` to be a decimal string, and rendering `seq` through `Number`
  reddens the golden.
- Adding a column to `WormLedgerEntry` with a `canonical` disposition and a renderer, and leaving
  `CANONICAL_WORM_FIELDS` alone, fails the build at the set-equality assertion; adding the same column
  with no disposition entry fails it at `CHECKSUM_DISPOSITION`. The two are asserted separately
  because one mutant that reddens both attributes its failure to neither.
- A row carrying a format id this build cannot render verifies as `unverifiable`, not `broken`, and so
  does a row whose stored format id is not a member of `CANONICAL_FORMATS` at all.
- A 23505 on a second unique constraint surfaces on the first attempt rather than consuming three;
  boot fails when the ledger table has no constraint under the expected name; and passing the
  constraint name as a string literal at the retry call site reddens
  `check-no-bare-sqlstate.mjs`.

## 7. The honesty bound

- **Section 2's correction is the important part of this document's honesty.** My first reading
  concluded core's audit rows had no tamper protection. They have database triggers, which I found by
  reading the migration stub after writing the wrong claim. The claim was wrong for the same reason
  the findings in this bundle exist: the control was one layer away from where I was looking.
- **The two-implementation count is observed** by scanning for chain field names. A third
  implementation using different names would be missed.
- **`wormChecksum`'s absence from every barrel is observed.** The claim that Conto's fallback does
  not compile follows from that and was not compiled.
- **WRM-03's failure-posture recommendation is a judgement**, and section 8 puts it to the user because
  the opposite case is real: an audit write that must succeed is a stronger guarantee and a worse
  availability property.
- **Nothing here was verified by planting a mutant**, including the claim that the triggers currently
  reject an UPDATE.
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
- **Nothing in WRM-05 to WRM-09 was compiled, run or measured.** Every anchor in them is the demand ledger's
  or the conto context pack's, carried forward, and the mechanisms are proposals whose mutants nobody
  has planted. Two spellings in particular are unverified against `tsc` and the wave that lands them
  owes the check: WRM-08's `as const satisfies Record<keyof WormLedgerEntry, ChecksumDisposition>`, whose
  literal `kind` values have to survive the `satisfies` for the set-equality assertion to be
  computable, and the set-equality assertion itself.
- **Nothing forces a table that carries immutability triggers into `IMMUTABLE_TABLES`.** The `Record`
  forces an observation for every member of the array; it does not force membership. For sol's own two
  tables the migration stub is generated from the array, so a table cannot get triggers from sol
  without being in it, and that half is a derivation, stated in WRM-05's mechanism where it belongs rather
  than only here. A table a host adds triggers to by hand is outside every mechanism in WRM-05, and calling
  that "by construction" would be the dishonest strong claim `00-foundation.md` section 2 forbids.
- **Sol has no consumer of `readImmutabilityTriggers()` that a host cannot decline.** The doctor check
  the companion edit adds is a built-in, and `16-health-doctor.md` records `builtInChecks` as an opt-in
  set with its open decision 2 recommending it stay that way. The compliance consumer arrives in wave
  10. An earlier draft of WRM-05 said the reader is reached "on every doctor run" and that was false; the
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
- **WRM-05's scan covers sol's tree only**, so a satellite that assembles its own catalog query is outside
  it, and the scan is name-shaped over `pg_trigger` and `tgenabled`, so a query built from string
  fragments passes it. It is deliberately not scoped to `pg_class`, `pg_constraint` or
  `information_schema.`, because WRM-09's boot check and the RLS boot probe read those legitimately, and a
  scan that forbade them would have been repaired by an allowlist on the day it landed.
- **WRM-06's receipt does not make a lying sink unrepresentable.** `RemoteAnchorRef` is structural, so a
  destination can return `accepted` with a fabricated remote reference and nothing in the type system
  objects. What the receipt forbids is the silent one, and what catches the lying one is
  reconciliation against the remote, which this document does not specify. WRM-06's anti-fork scan clause
  also has no subject until a satellite package exists beside sol, so it cannot go red before that
  wave, which is the same limit WRM-05's scan carries.
- **WRM-07 removes the omission and does not remove the echo.** A required seam cannot be left unwired, and
  a host can still answer `{ kind: 'scoped' }` with the row's own tenant, which makes the writer's
  comparison compare a value against itself: inert-guard form two, reproducing the anchor's "absent
  means the caller-supplied tenant is trusted" behind a seam that looks wired. The scan forbids that
  spelling inside sol and the doctor reports whether the seam is sol's own `solActiveScope` by
  identity. Both make it conspicuous. Neither makes it impossible, and branding the tenant id is
  refused in the invariant with the reason.
- **WRM-08's golden does not exist yet.** Until the fixture is generated, the claim that today's
  canonicaliser is stable is an assumption. The fixture is what converts it into a measurement, and
  the day it is generated is the only day its contents are cheap to get wrong unnoticed.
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
7. **Is sol's immutability doctor check opt-in, like every other built-in check, or is it the first
   opt-out one?** Recommended: opt-in, consistent with `16-health-doctor.md`'s open decision 2, and the
   cost of that recommendation is stated rather than buried: a host that registers nothing never reads
   `readImmutabilityTriggers()` at all, so between WRM-05's wave and wave 10 sol publishes a reader whose
   only guaranteed consumer is its own mutant. The case for the other answer is that this particular
   check reads a control the package's own migrations installed, so a host that took the migration and
   declines the check is in a state sol created and cannot see.
