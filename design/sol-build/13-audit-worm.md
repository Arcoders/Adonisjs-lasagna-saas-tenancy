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

## 3. The invariants

**W1. There is one chain implementation, and it is published.**

*Statement.* Sol's `/audit` publishes the writer, its row and entry types, `wormChecksum`, and the
verdict type. The AI package's fork is deleted and replaced by composition, as crypto already does.

*Altitude.* Replaces two implementations and prevents the third that Conto would have written.

*Mechanism.* Publication plus deletion. The mechanical half is a source scan asserting no package
outside sol declares a function computing a checksum over a previous-checksum field, which is
narrow enough to be precise and broad enough to catch a fork.

*Why the pattern becomes inexpressible.* A satellite needing a chain has one to import, on a public
subpath, with a golden. The reason the AI package forked was that the primitive was on a subpath
promising instability, and `03-abi.md`'s A6 removes that subpath.

*Fail posture.* CI failure on a fork.

*Mutant.* Add a private chain implementation to a satellite: the scan goes red.

*Additive or breaking.* Breaking for `packages/crypto`'s import path and for the AI package's six
files. Crypto's is a crosswalk row; the AI package's is a rewrite that `design/ai-rebuild/09-audit-chain.md`
already plans for other reasons.

**W2. Verification returns a verdict with a member for "I did not finish".**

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

**W3. Sol's own audit rows are chained, and the triggers stay.**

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

**W4. The sink's two failure conditions are distinguished.**

*Statement.* `recordScopeBypass`'s catch separates "the container is not booted" from "the write
failed". The first stays silent, because it is a unit test. The second emits.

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

## 4. What does not change

Recorded so no wave proposes it.

- **`WormLedgerWriter` stays in sol.** The extraction plan's section 2.7 decided this and its
  reasoning holds: crypto composes it for shred records, and moving it to an audit satellite would
  give crypto a dependency on audit for reasons unrelated to shredding. It is a primitive, not the
  audit feature.
- **`create_worm_ledger_table` stays in sol.** Two consumers, so giving it one owner breaks the other.
- **The three immutability triggers stay**, unchanged, and W3 adds to them rather than replacing them.
- **The actor-id column stays `text`.** The comment explaining why is the record of a real defect and
  it is not cosmetic.

## 5. Fix order

W2 before W1. The published verdict is a breaking type and crypto consumes it, so publishing the
writer with the old verdict and changing it afterwards is two breaks where one would do. This is one
of the six decisions the inventory says cannot wait, and it is why.

W3 after W2, because it writes through the writer and would otherwise be written twice.

W4 independently, and early. It is small, additive, and it is the only invariant here that makes an
existing promise true rather than making a good control better.

## 6. Acceptance

- Red first: `verify()` against a chain longer than any budget, asserting it currently answers
  `{ ok: true }`. That is the gap.
- `wormChecksum` is importable from `/audit`, and Conto's declared fallback compiles. Verified by
  compiling the import, which does not compile today.
- No package outside sol declares a chain implementation.
- A row updated by a superuser, with the trigger dropped, is detected by `verify` as `broken` with the
  sequence named. Fault-injection tier, since it needs a real PostgreSQL and a dropped trigger.
- The three triggers still reject an `UPDATE` after W3's columns are added.
- `recordScopeBypass` with a broken sink emits `audit.sink_write_failed` and the `unscoped()` call
  still succeeds.

## 7. The honesty bound

- **Section 2's correction is the important part of this document's honesty.** My first reading
  concluded core's audit rows had no tamper protection. They have database triggers, which I found by
  reading the migration stub after writing the wrong claim. The claim was wrong for the same reason
  the findings in this bundle exist: the control was one layer away from where I was looking.
- **The two-implementation count is observed** by scanning for chain field names. A third
  implementation using different names would be missed.
- **`wormChecksum`'s absence from every barrel is observed.** The claim that Conto's fallback does
  not compile follows from that and was not compiled.
- **W3's failure-posture recommendation is a judgement**, and section 8 puts it to the user because
  the opposite case is real: an audit write that must succeed is a stronger guarantee and a worse
  availability property.
- **Nothing here was verified by planting a mutant**, including the claim that the triggers currently
  reject an UPDATE.
- The claim that the AI package's fork "at least accepts a checkpoint seed" is taken from the
  inventory and was not re-read.

## 8. Open decisions owned by the user

1. **Is the audit write best-effort or blocking after W3?** Recommended: best-effort with a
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
