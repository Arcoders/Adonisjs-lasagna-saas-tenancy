# The referential-integrity panel's evidence

This directory is the record of every claim `../../DECISION-2026-09-18-referential-integrity.md` marks
**observed**. Like the rest of `_evidence/`, it is a historical measurement and not a gate: nothing here
runs in `npm run check`, and a number quoted from a result file describes the day it was run, 2026-09-18.

Eight probes, 187 assertions, exit 0 on every one. The eighth was written after the others, by the
record's own behaviour-only closing round, to reproduce four of its findings before their fixes
were written and four more from the lens that was given a side. Each runs against a throwaway
PostgreSQL 17.3
cluster in its own database, with its own roles, and drops both at the start and again at the end. The
runtime role in every probe is `NOSUPERUSER NOBYPASSRLS NOREPLICATION NOCREATEROLE` and the first
assertion of the probes that measure a crossing proves it, because a bypass observed as a superuser
proves nothing. An assertion is cited in the design as `G<n>-<id>`, which is the identifier the run
prints. The tenant policy, `FORCE ROW LEVEL SECURITY` and the role attributes are copied from
`../decision-10-2026-09-18/engine/f6_round_findings.mjs` rather than written afresh "of the same shape",
which is the defect `check-record-closing-round.mjs` exists for.

| Probe | What it ran | Result |
|---|---|---|
| `engine/g1_ri_crosses.mjs` | The defect from zero: what a unique index, a foreign key and a cascade do inside one tenant's claim with no platform session in existence, and what the engine prints and redacts while doing it. Plus two volume channels beside them | `engine/g1_ri_crosses.txt`, 21 assertions |
| `engine/g2_keys_carry_tenant.mjs` | The answer against the same engine: the four crossings re-run with the tenant column in the keys, what the constraint must still do inside one tenant, and what survives it | `engine/g2_keys_carry_tenant.txt`, 18 assertions |
| `engine/g3_edges_and_staging.mjs` | The four places the answer is awkward: a nullable tenant column and what `MATCH FULL` does with it, the reference a composite key forbids, the staged migration a live host runs, and the other constraint kinds that bypass row security the same way | `engine/g3_edges_and_staging.txt`, 24 assertions |
| `engine/g4_definer_subjects.mjs` | Decision 16: what a declared `SECURITY DEFINER` function confers on its caller, inside a claim, by owner; and the two bounds on reading it, composition and the `ALTER FUNCTION` window | `engine/g4_definer_subjects.txt`, 8 assertions |
| `engine/g5_derivation_cost.mjs` | What the boot read costs over two hundred relations, 799 constraints and 600 indexes, and that the privilege clause holds at that size | `engine/g5_derivation_cost.txt`, 5 assertions |
| `engine/g6_mutants.mjs` | The panel's mutation lens reproduced: fourteen planted shapes, each measured three ways, what the engine does, what the first derivation answered and what the second does | `engine/g6_mutants.txt`, 53 assertions |
| `engine/g7_panel_findings.mjs` | The panel's host-facing and bypass findings, each reproduced before the fix was written: the nullable regressions, the partitioned parent, the referential action, the value oracle, the cascade's attribution and the definer functions nobody declares | `engine/g7_panel_findings.txt`, 28 assertions |
| `engine/g8_closing_round.mjs` | The closing round's own findings: the recommended repair disarming the refusal, the privilege filter walked past three ways, the referential action on the in-scope meaning, `ON UPDATE CASCADE`, the partitioned child with no staged repair, the search path that resolved every declared name to nothing, the lines a healthy host cannot clear, and what the shape costs a parent permanently | `engine/g8_closing_round.txt`, 30 assertions |

`engine/derivation.mjs` holds both versions of the boot read in one place, because three probes read it
and two copies is how they would drift. `DERIVATION_V1` is kept verbatim and never repaired: it is the
version this pass wrote on the morning of 2026-09-18, and `g6` measures what it answered.

## What this directory refuted, including three things the pass believed and two the panel reported

**The pass's own derivation was wrong, and its probe could not see it.** The panel's mutation lens
handed the first version thirteen planted crossings and got back one finding, and that finding was a key
that is correct. The root cause is one expression: `generate_subscripts(i.indkey::int2[], 1)` over an
`int2vector` is zero based, so `indkey[s - 1]` reads a phantom null first and never reads the last key
column. That single defect produced three false positives on the old tree's real keys and a false green
on a covering index. What matters more than the defect is that `g4`'s fixture, written by this pass,
put the tenant column first in every good key and had no covering index, so all twelve of its
assertions passed over the bug. The probe did not miss a subtle case: it had no case that could see it.

**The uniqueness rule was declined after three lenses broke it**, which section D of the record
carries. The measurement that matters most is `G6-S1` with `G6-S2`: the rule reports the audit chain
sol itself owns, on every host, and the repair it points at is refused by `13-audit-worm.md`'s own boot
check.

**`G4-O3` was vacuous and is corrected.** It asserted that an owner-owned definer function reads
nothing, with no tenant claim set, where the policy denies everything and every function answers zero,
including one owned by a `BYPASSRLS` role. The assertions now set the claim, and the answer changed:
such a function reads what the caller would read, which is one row, not zero.

**A panel lens reported that `UNIQUE NULLS NOT DISTINCT` on a nullable tenant column lets one tenant
collide with another's default, and the severity is refuted here.** The collision needs a tenant able to
WRITE a null tenant column, and ISO-14's rendering gives none: under the policy that invariant requires,
the write is refused `42501` [G6-R1]. The lens wrote its own policy with one `USING` clause and no write
check, which is the mutant ISO-14 already carries in its own block.

**The closing round then broke the repaired derivation twice more, and both are in `g8`.** The repair
this design recommends on the delete path, a column list, silenced the check that recommends it, because
the first version read that list as though it governed the update path too, and PostgreSQL takes no
column list on `ON UPDATE` at all [G8-BB1 to G8-BB5]. And a partitioned CHILD is refused
`ADD CONSTRAINT ... NOT VALID` outright, `42809`, even over clean data [G8-FF1], so a refusal there had
no exit. Both are fixed in `derivation.mjs` and both are measured here first.

**A second lens reported a key that separates on a column the policy does not read, and the derivation
stays silent on it on purpose** [G6-R2a, G6-R2b]. The finding is real and it is ISO-13's subject: a
derived relation whose policies disagree with the renderer refuses the boot there. A second policy
reader here would be two mechanisms for one fact.

## What these probes do not establish

`g1` and `g2` measure one relation pair on one driver. Nothing here runs under `rowscope-pg`, where
ISO-05 derives the tenant plane into the same subject, and nothing here measures a host with more than
three tenants or a table large enough for the index build to matter. The cost figures of `g5` are one
warm cache on one machine; the design quotes their order.

No probe here exercises the doctor, the boot refusal, or the check-suite scan, because none of those
exists: they are design. What exists and was run is the engine's behaviour and the derivation.

## How to reproduce

Any PostgreSQL 16 or later, with `btree_gist` available; the runs on 2026-09-18 used 17.3, on a cluster
created for this pass and discarded after it:

```
initdb -D <dir> -U postgres --auth=trust -E UTF8 --locale=C
pg_ctl -D <dir> -o "-p 55497 -c listen_addresses=127.0.0.1" -l <dir>/server.log start
PGPORT=55497 PG_MODULE_FROM=<a directory whose node_modules carries pg>/package.json node engine/g1_ri_crosses.mjs
```

Each probe takes the same two environment variables and can be run in any order, but not two at once
with the same database name: a probe's opening `DROP DATABASE ... WITH (FORCE)` terminates the other
run's connections. The databases are `probe_g1` through `probe_g7` and the roles carry the matching
suffix.

**The cluster these ran against uses `trust` authentication.** A party who can reach the port connects
as any role and reads everything. That defeats the fixture and not the constructs: every claim here is
about what an ordinary runtime role reaches on its own connection, and a host with password
authentication is unaffected.
