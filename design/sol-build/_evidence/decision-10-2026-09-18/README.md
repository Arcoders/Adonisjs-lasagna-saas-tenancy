# The decision-10 panel's evidence

This directory is the record of every claim `../../DECISION-2026-09-18-mint-and-read.md` marks
**observed**. Like the rest of `_evidence/`, it is a historical measurement and not a gate: nothing here
runs in `npm run check`, and a number quoted from a result file describes the day it was run, 2026-09-18.

Six probes, 105 assertions, exit 0 on every one. The sixth was written after the others, by the
record's own behaviour-only closing round, to adjudicate four of its findings by running them rather
than taking them on a lens's report. Each runs against a throwaway PostgreSQL 17.3 cluster
in its own database, with its own roles, and drops both at the start and again at the end. The runtime
role in every probe is `NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE` and each probe's first
assertion proves it, because a bypass observed as a superuser proves nothing. An assertion is cited in
the design as `F<n>-<id>`, which is the identifier the run prints. The fixture DDL is copied from
`../hardening-2026-09-17/engine/e3_open_attenuation.mjs` rather than written afresh "of the same shape",
which is the defect `check-record-closing-round.mjs` exists for.

| Probe | What it ran | Result |
|---|---|---|
| `engine/f1_mint_split.mjs` | Decision 10's construct as the decision writes it. What PostgreSQL grants on a function before anybody writes a `GRANT`; whether the split stops the mint or the read; the variant the decision did not name, with `session_user` inside the engine's own check; who may create the third role and what a serving role carrying `CREATEROLE` does to the split; the boot read that makes the posture detectable, and the one-role host; and whether ISO-15's axis 4 can see a host that granted the mint back | `engine/f1_mint_split.txt`, 48 assertions |
| `engine/f2_designated_set.mjs` | Where the set of designated roles lives. The boot after an upgrade with the set empty; who may write the set; what the clause costs per check, isolated from the round trips that hide it; and what the role name rendered into the function charges for designating a second process | `engine/f2_designated_set.txt`, 12 assertions |
| `engine/f3_webhook_survives.mjs` | Whether the replacement construct keeps the capability `08-scope.md`'s decision 8 requires in a serving process: the signup flow and the provider webhook. The mint, its ledger row, the per-tenant read, the refused fleet read, and the attributed entry that stays open | `engine/f3_webhook_survives.txt`, 8 assertions |
| `engine/f4_guc_enumeration.mjs` | How big the hole is, measured from the other end: what request-path code reaches with no session, no claim and no mint in existence, and what a designated read reaches that enumeration cannot | `engine/f4_guc_enumeration.txt`, 10 assertions |
| `engine/f5_axis5_gap.mjs` | Whether `dblink_connect_u`, granted to a reporting role, hands request-path code a backend whose `session_user` is the designated role, and whether ISO-15 names that capability | `engine/f5_axis5_gap.txt`, 11 assertions |
| `engine/f6_round_findings.mjs` | Four findings of the closing round, run rather than read: that the seeding trusted a configured name while the clause compares `session_user`, that designating a role is not granting it the plane, what the clause did and did not reach on the unattributed write path, and whether an append-only designation answers who withdrew a role and when | `engine/f6_round_findings.txt`, 16 assertions |

## What this directory refuted, including two things the panel reported and one the pass believed

Worth reading before trusting a claim copied out of a design document or out of a panel's report.

**The decision's own closing sentence is false.** It reads "Request-path code in a tenant-facing process
then meets `42501` on the function rather than an engine that admits its read". The engine admits the
read: the same session secret presented on the runtime connection reads every tenant and the whole
table (F1-C2, F1-C2b). The split moves the mint and not the read.

**The decision's premise is larger and differently shaped than the decision says**, and this is the
result the pass turns on. Request-path code does not need a platform session to read a second tenant.
The tenant GUC is not a secret and the tenant registry is a central-plane table the application reads
to do its job, so one loop over it reaches every tenant with no session in existence, no ledger row and
no refusal (F4-G4, F4-G5, F4-G6). What a session and its clause govern is the read that carries no
tenant claim at all: one statement instead of N, reaching rows no registry enumerates (F4-H3).

**The closing round's reading of the unattributed write path was half wrong, and the half it got right
mattered.** It reported that the clause, written on the read function alone, left the whole unattributed
write path open. An `INSERT` needs no visibility and was indeed admitted from an undesignated connection
(F6-Q2), and is refused once the clause is on both functions (F6-Q3). A `DELETE ... WHERE` must see the
rows it deletes, so the read clause already refused it (F6-Q1): the finding's delete half is refuted by
the engine.

**A panel lens reported that neither ISO-15 axis names `dblink_connect_u`, and that was wrong.** It is
itself a `SECURITY DEFINER` function, so axis 4, which has read every schema since 2026-09-17, names it
and the boot refuses (F5-A3). What survives is a reading of the document and not a measurement, and it
is stated in the record: ISO-15 spells a subject test for a declared ROLE and none for a declared
DEFINER FUNCTION, which is the entry a host keeps a reporting job alive with. F5-A6 to F5-A10 measure
what such an entry confers, including that the restricted `dblink` is refused `2F003` for want of a
password while the unrestricted variant is not (F5-A10), so the finding is not an artefact of this
cluster's `trust` authentication.

**PostgreSQL 17 grants the creator of a role ADMIN and not SET.** The pass's opening reading, and a
looser paraphrase of `06-isolation.md`'s ISO-15, had it that a serving role which creates the mint role
reaches it directly. Measured: the automatic grant carries `admin_option` alone, and the first
`SET ROLE` is refused (F1-E1, F1-E1c). The escalation is real and it takes a second statement, the
holder granting itself the SET option on its own admin option (F1-E1d, F1-E3b2), which is what ISO-15's
prose already said and the reading had flattened.

**The first fixture created its definer functions on the superuser connection**, which makes every one
of them a superuser-owned `SECURITY DEFINER` function: the live bypass ISO-15's own E1-4b measured. It
was caught by F1-D0 answering `postgres` where the assertion expected the owner, and the functions are
created under `SET ROLE` to the owner from that point on.

**Two cost measurements were thrown away before either reached the design.** The first timed whole
transactions from the client and produced a band: at 2.5 ms per transaction three round trips dominate,
and the form carrying the extra clause measured *faster* than the form without it, which is the tell. The
second moved the timing server side and read `0.00 us`, because both `clock_timestamp()` calls sat in one
target list and were evaluated after the scan. The third form, in the file, calls the check 20000 times
in one statement with a varying argument and subtracts a baseline statement of the same shape. Its result
is that **the clause is not separable from noise on this machine**: across runs the difference measured
between 4 microseconds faster and 37 slower than no clause at all, so the design quotes no figure for it
(F2-W1, F2-W2).

## What these probes do not establish, and a reader should not take from them

The panel's mutation lens ran nine mutants against `f1` and six of them left it green. Three of its
findings are limits of the instrument and are recorded here rather than argued away.

`f1`'s `inPlatform` helper hard-codes `READ COMMITTED READ ONLY`, so **no probe here exercises ISO-13's
write half**: the platform policy written `FOR ALL` instead of `FOR SELECT` leaves `f1` at 48 green while
a platform session updates another tenant's row. Nothing in this directory is evidence about that half.

**`f1` reads no fixture state.** It asserts nothing about `relrowsecurity`, `relforcerowsecurity`,
`pg_policy` or `proowner`, so section C's conclusion that its rows came through the platform policy rests
on the DDL a reader checks and not on an assertion. The lens checked all four by hand in the recorded
fixture and they hold; `f4-G2`, added afterwards, is the control `f1` lacked, and reads zero rows with no
GUC and no claim.

**Six of ISO-13's seven refusal clauses are never exercised.** Deleting them from the check function
leaves `f1` at 48 green. The clauses are carried in the fixture because it was copied from `e3`, and `e3`
is where they were measured.

## How to reproduce

Any PostgreSQL 16 or later; the runs on 2026-09-18 used 17.3, on a cluster created for this pass and
discarded after it, since the cluster the review of 2026-09-16 and the hardening pass of 2026-09-17 used
no longer exists:

```
initdb -D <dir> -U postgres --auth=trust -E UTF8 --locale=C
pg_ctl -D <dir> -o "-p 55497 -c listen_addresses=127.0.0.1" -l <dir>/server.log start
PGPORT=55497 PG_MODULE_FROM=<a directory whose node_modules carries pg>/package.json node engine/f1_mint_split.mjs
```

Each probe takes the same two environment variables and can be run in any order, but **not two at once
with the same database name**: a probe's opening `DROP DATABASE ... WITH (FORCE)` terminates the other
run's connections. The databases are `probe_f1`, `probe_f4`, `probe_f6`, `probe_f7`, `probe_f8` and `probe_f9`, and
the roles carry the matching suffix; the panel's own two runs used `probe_f3` and `probe_f5` beside them,
which is why the numbering has gaps.

**The cluster these ran against uses `trust` authentication.** A party who can reach the port connects
directly as the designated role, or as `postgres`, and reads everything. That defeats the fixture and not
the construct: the construct's claim is about a connection whose `session_user` is the ordinary runtime
role, and a host with password authentication is unaffected. It is recorded here because a win that
depends on `trust` must never be read as a win against a real host, and `f5`'s A10 is the assertion that
separates the two.

**One assertion in `f2` was written wrong and the run caught it.** Its residue check asserted that no
role of any *other* run existed on the cluster, and went red because a panel probe legitimately held
`app_rt_f5` at that moment. A residue assertion is about what its own run leaves behind; the rewritten
form checks its own roles and its own database, which is what `f2`'s Z1 and Z2 now do.
