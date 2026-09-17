# The hardening pass's evidence

This directory is the record of every claim `../../HARDENING-2026-09-17-review-debt.md` marks
**observed**. Like the rest of `_evidence/`, it is a historical measurement and not a gate: nothing here
runs in `npm run check`, and a number quoted from a result file describes the day it was run, 2026-09-17.

Five probes, 186 assertions, exit 0 on every one. Each runs against a throwaway PostgreSQL 17.3 cluster in
its own database, with its own roles, and drops both at the start and again at the end; each asserts its
own residue is empty before exiting. The runtime role in every probe is `NOSUPERUSER NOBYPASSRLS
NOREPLICATION` and every probe's first assertion proves it, because a bypass observed as a superuser proves
nothing. An assertion is cited in the design as `E<n>-<id>`, which is the identifier the run prints.

| Probe | What it ran | Result |
|---|---|---|
| `engine/e1_iso15_allowlist.mjs` | Whether `06-isolation.md`'s ISO-15 denylist is detectably weaker than its permitted form. Three capabilities made real with all eleven of ISO-15's reads clean: a new role carrying a real capability, `EXECUTE` on `pg_read_file` granted with no membership anywhere, and a `SECURITY DEFINER` function owned by a `BYPASSRLS` role in a schema ISO-06 does not read. The column-set comparison of `pg_authid` and `pg_roles` in both directions, the transitive membership read, the `PUBLIC` comparison read with its cost, the definer read across every schema, and `rolconfig` beside `pg_db_role_setting` | `engine/e1_iso15_allowlist.txt`, 40 assertions |
| `engine/e2_chain_owner.mjs` | `13-audit-worm.md`'s WRM-11 carve-out reproduced in eight statements with no superuser, both readers of WRM-05's shape satisfied afterwards, the tamper repeatable, the owner's revoke inert, and the confidentiality loss the carve-out did not name. Then the split: the same six operations refused, fifteen further attacks refused, the chain still chaining, and the whole provisioning done by a role that is not a superuser | `engine/e2_chain_owner.txt`, 62 assertions |
| `engine/e3_open_attenuation.mjs` | That `08-scope.md`'s SCP-05 open function refuses nobody, that its principal and its grant are unconstrained strings at the engine, that nothing inside it can tell its callers apart, what a roster of provisioned principals closes and what it leaves, and that a secret the mint must present is refuted in five steps | `engine/e3_open_attenuation.txt`, 44 assertions |
| `engine/e4_adversary.mjs` | A fixture satisfying the three proposed hardenings, booting green, then nine attacks. Eight blocked and reported as blocked with the reason; one, a session opened as a provisioned principal, succeeded and read both tenants | `engine/e4_adversary.txt`, 20 assertions |
| `engine/e5_pinned_and_always.mjs` | The predefined-role axis of ISO-15's permitted form, and whether an immutability trigger fires in a session whose `session_replication_role` is `replica`. Two of the pass's own proposals refuted by running them | `engine/e5_pinned_and_always.txt`, 20 assertions |

## The two proposals this directory refuted

Worth reading before trusting a read copied out of a design document, because both were written from a
proposal and both went red on their first run.

`e5`'s section T was designed to read the set of roles the server pins from the dependency catalog, where
`deptype = 'p'`, which is the semantic read and needs no constant. PostgreSQL 14 removed the
pinned-dependency rows, so on 17.3 there is not one such row in either `pg_shdepend` or `pg_depend` and
that read answers the empty set (E5-T1). The axis is the OID threshold instead, 16384, which is a C
constant with no catalog projection, and that is the measured reason `06-isolation.md`'s ISO-16 is an
invariant rather than a sentence.

The first version of the same read joined `pg_authid`, and a non-superuser cannot read `pg_authid`'s rows,
so the read went red with `42501` on its first run. The column set is readable from `pg_attribute` while
the values are not, which is E5-T9 and is why ISO-15's first axis reads the columns from one catalog and
the values from another.

## How to reproduce

Any PostgreSQL 16 or later; the runs on 2026-09-17 used 17.3, the same cluster the review of 2026-09-16
used, created for that review and discarded after this pass:

```
initdb -D <dir> -U postgres --auth=trust -E UTF8 --locale=C
pg_ctl -D <dir> -o "-p 55497 -c listen_addresses=127.0.0.1" -l <dir>/server.log start
PGPORT=55497 PG_MODULE_FROM=<a directory whose node_modules carries pg>/package.json node engine/e1_iso15_allowlist.mjs
```

Each probe takes the same two environment variables and can be run in any order, but **not two at once
with the same database name**: a probe's opening `DROP DATABASE ... WITH (FORCE)` terminates the other
run's connections, which happened once during this pass and is recorded here so it does not read as a
failure of the probe. The databases are `probe_e1` through `probe_e5` and the roles are suffixed `_e1`
through `_e5`; none of them may be pointed at a cluster that holds any of those for another purpose. The
review of 2026-09-16 uses the database `xt_review` and the roles `app_rt`, `sol_owner` and `k_bypass`, and
no probe here touches them, which each probe's last assertion checks.

`e5` needs a superuser connection for one half of section G, because `session_replication_role` is `SUSET`
and a table's own non-superuser owner cannot set it (E5-G3). That is the point of the assertion rather
than a shortcut: the route it measures is a restore, and a restore is a privileged session.
