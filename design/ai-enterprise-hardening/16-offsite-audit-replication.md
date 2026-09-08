# 16 Off-site audit replication: move the evidence, not the threat (Wave 14)

STATUS: Bundle II, Wave 14. Shipped. Read `00-foundation.md` first; where this disagrees with it,
the foundation is right.

## 1. The gap this closes, stated without overselling it

The audit chain is hash-linked, and the database triggers refuse `UPDATE` / `DELETE` / `TRUNCATE`
for every role. What no trigger can refuse is a **superuser dropping the triggers**, the table, or
the box. Until this wave the honest answer to "and then?" was "the operator's external anchor, if
they wired one", which is detection at best and nothing at worst.

This wave does **not** make the chain harder to tamper with. It changes what can be **stated**.
After a run, a per-tenant checkpoint says: every row of this tenant up to `seq` N exists off this
box under receipt R, and its chain head was checksum C. That is the sentence an auditor asks for,
and it is one a loose file export cannot produce, because a file on disk records no high-water mark
and no confirmation.

The threat-model row for it is vector 22, and its residual is written in the same table: this moves
evidence, it does not prevent a drop.

## 2. Why it is not the `backup` satellite, and not a per-row fan-out

Three reasons against `backup`, each sufficient. It does `pg_dump`-shaped whole-tenant snapshots on
a schedule while this is a continuous chain-ordered append; coupling them makes chain integrity
depend on a backup schedule; and `backup` reaches S3 through `@aws-sdk/client-s3` behind a
`@ts-ignore`, which the AI package's zero-`@ts-ignore` discipline cannot adopt. So it lives in
`packages/ai` as a sink seam, and the library ships **no cloud SDK**.

Against a per-row fan-out there is one reason and it is decisive: **replicating inside the request
path would make an object-store blip a 503 on every AI call**. That is availability damage in
exchange for zero integrity, because the chain has already committed durably in Postgres by the time
anything could be fanned out. There is no synchronous mode and there will not be one.

Note that the best-effort `AuditLogDestinationRegistry` fan-out still exists and is untouched. It
hands rows to a destination but keeps no record of how far it got, so it cannot say *which* rows are
off-box. That difference is now visible in the attestation rather than blurred (§6).

## 3. The four things that had to be designed rather than hand-waved

### 3a. Sink first, checkpoint second, always

This is the entire feature and everything else is support. A checkpoint written before the sink
confirmed would claim rows are off-box that may never have left, and the lie is **permanent**: the
next run resumes from the number that row holds, so the unsent rows are never looked at again. A gap
created that way is invisible precisely to the mechanism meant to catch gaps.

The inverse risk is real and deliberately accepted. A sink that wrote the batch but whose receipt
was lost (a socket dropped after the PUT landed) leaves the mark behind, and the next run sends that
range again. A duplicate off-site batch is harmless: same bytes, same range, and the copy verifies
identically. A gap is not. When only one of the two can be avoided, this replicates twice rather
than never, and the flagship spec asserts that direction explicitly so nobody "fixes" it later.

A failed batch also **abandons that tenant** rather than trying the next range. The checkpoint is a
single high-water mark, not a set of confirmed ranges, so a later range confirmed over a failed one
would advance the mark straight past the hole and record the missing rows as off-site.

### 3b. Byte-identical to the export, which is load-bearing rather than tidy

The bytes handed to the sink are exactly what `tenant:ai:audit:export --format=ndjson` writes over
the same range, trailing newline included, produced by calling the **same two functions** the export
command calls. So the off-site copy re-walks under the existing `tenant:ai:audit:verify` discipline:
recompute each row's checksum, link through the exported `prevChecksum`, needing nothing live.

If replication invented its own serialization, the off-site copy would be a second format to trust
on its own terms, and "verify the copy the same way" would stop being true the first time either
side changed, without anything going red. That is also why
`DEFAULT_AI_AUDIT_REPLICATION_BATCH_SIZE = DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE` is a **coupled
constant pinned by a spec** (the `TOOL_ACTION_LEDGER_TTL_MS` precedent): a different batch size
produces different file boundaries off-site.

The byte-identity spec asserts against the export's own functions rather than a fixture, because a
fixture would drift the day either side changed and would quietly agree with whichever one broke.

### 3c. Resume on `seq`, never on a timestamp

`AiAuditQueryFilter` gained `fromSeq` (exclusive) for this, distinct from the existing `from`/`to`
wall-clock bounds. Two rows can share an `occurred_at` to the microsecond, so a time-based resume
either re-sends or **skips** one, and a skipped row is exactly the permanent gap this mechanism
exists to prevent. A non-integer `fromSeq` is dropped rather than bound, because `seq > NaN` matches
nothing in Postgres and would turn a caller's bug into "this tenant has no rows to replicate", the
one wrong answer this filter must never give.

### 3d. The receipt is stored, never parsed

An S3 version id, a WORM ledger digest and a URL have nothing in common, so guessing at their
structure would reject working destinations for no reason. The only questions asked are the ones
that decide whether the value can be stored and later shown to an auditor: is there one, is it a
string, is it bounded. The bound is not fussiness: the value is persisted, and an unbounded string
from an external system is how a checkpoint table becomes somewhere to put a megabyte.

A **malformed receipt is a failure**, never a silent advance under a blank one. A checkpoint whose
receipt is empty makes exactly the claim the feature exists to support with none of the evidence.

## 4. Where the plan was wrong, and what shipped instead

The plan asked for a new `ComplianceControl` `ai-audit-offsite-replication` citing `soc2:CC7.2` and
`gdpr:art30`. **That contradicts Wave 11 and would fail `check-ai-no-baked-regulations`.** Wave 11's
whole point is that this library states what its pipeline can evidence and never which regulation
demands it; hardcoding two framework tokens would put named regulations back into library code, which
is the thing the user called non-negotiable.

So the control ships with `frameworks: []`, exactly like its three siblings, and the citations
arrive from host-authored profiles that cite the `audit.replication.offsite` capability. The plan's
intent (an operator sees this posture in the default report, and it is `satisfied` only when wired
**and** lag is 0) is fully preserved; only the source of the citation changed, and that is the whole
architecture of Wave 11.

The plan also predicted "34 to 35" guards; the registry was at 39 and is now 40.

## 5. The lag gauge, and why it carries no tenant label

`ai_audit_replication_lag_seq` exports two samples: `kind="worst"` (the highest lag of any tenant)
and `kind="tenants_behind"`. **No tenant label**, by the same rule as every other family in this
package: a scrape must never fan out per tenant. The alert an operator actually wants is "is
anything falling behind", which the maximum answers exactly; the per-tenant breakdown is a
`tenant:doctor` question, and the `ai_audit` check answers it there by name.

Two smaller decisions in it are worth recording. The family is **absent** rather than zero when no
sink is configured, because a 0 would read as "nothing is behind" when the truth is "nothing is
replicated at all". And the value is **cached, refreshed off the scrape path**: the underlying fact
is a database query, and a collector that awaited Postgres would make `/metrics` fail exactly when
the thing it reports on is unhealthy, taking the operator's view of everything else with it. A
failed refresh leaves the previous value standing rather than zeroing it, since a gauge dropping to
0 during a database blip is the one reading that could talk someone out of investigating.

## 6. The doctor check is the right home, and now says something new

The `ai_audit` check already warned that a superuser could drop the triggers, and that warning used
to end at a risk with no remedy. Replication is the remedy for the half of it that least privilege
cannot reach (someone who legitimately holds the higher role), so the two belong in one report. The
superuser warning now names the posture: rows confirmed off-site survive the drop, or nothing is
replicated and a drop takes the only copy.

Alongside it, one of `ai_audit_no_offsite_replication` (info), `ai_audit_replication_current`
(info), `ai_audit_replication_lagging` (warn, naming the worst tenant) or
`ai_audit_replication_unreadable` (warn, the configured-but-unmigrated state).

## 7. Fail postures

| Situation | Posture |
|---|---|
| No `replication` block (default) | Today's behavior byte for byte. Nothing runs, the gauge family is absent, the doctor reports info. |
| Command run with no sink wired | Exits non-zero and SAYS so. An operator who scheduled the cron before wiring the sink should learn it here, not from an audit. |
| Sink throws | Checkpoint not advanced, `guard.ai_audit_replication_failed`, exit non-zero, that tenant abandoned. |
| Sink hangs | Same, on a 30s per-batch deadline. A sink reaching an object store fails by hanging at least as often as by throwing, and an unbounded await is a cron that silently stops replicating while every gauge reads healthy. |
| Malformed / empty / oversized receipt | Same. Never a blank-receipt advance. |
| One tenant's destination is broken | Every other tenant still replicates. Deliberately not transactional across tenants: one bad destination must not un-confirm rows that genuinely landed elsewhere. |
| Checkpoint table not migrated | Doctor warns `ai_audit_replication_unreadable`; the run fails rather than pretending. |
| Sink recovers | The next run replicates the same range and the lag returns to 0. A fail-closed design that cannot be un-stuck is not fail-closed, it is broken, so the chaos spec asserts the recovery beside the refusal. |

## 8. Blast radius

AI only. One `backoffice` stub migration for the checkpoint table (**never** a change to the
append-only `ai_audit_logs`), one new command, one new guard (39 to 40), one new metric family, one
new config block, one new compliance control, threat vector 22. No core change and no new
`AIErrorCode`: nothing here is reachable from HTTP, so a code carrying a status and a retryability
would be describing a request that cannot happen.

The checkpoint lives in its **own table** rather than as columns on `ai_audit_checkpoints`. The two
are different claims: the archive mark says a segment was written to the operator's file, this one
says rows are provably off this machine. Sharing a row would let an archive run advance a number
replication never confirmed.

## 9. What this does not buy you

It does not prevent tampering. A superuser can still drop the table and the triggers; what changes
is that rows up to the last replicated `seq` exist somewhere they cannot reach.

Only if the destination is genuinely immutable. **The library cannot verify that and ships no cloud
SDK**, so a replicated copy is exactly as write-once as the bucket policy the operator wrote.

Rows written since the last run are unprotected, and that window is the cron interval. That is the
honest price of not replicating inside the request.

A receipt is whatever the sink returned: stored and reported, never validated. It proves the
destination answered, not that it kept anything.

And a confirmed checkpoint means rows were accepted off-box, not that anyone will ever read them.
