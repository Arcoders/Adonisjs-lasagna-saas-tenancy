# The cross-tenant review's evidence

This directory is the record of every claim `../../REVIEW-2026-09-16-cross-tenant.md` marks
**observed**. Like the rest of `_evidence/`, it is a historical measurement and not a gate: nothing
here runs in `npm run check`, and a number quoted from a result file describes the day it was run,
2026-09-16. Every script here was rewritten or extended the same day after the review's first panel,
and the result files are the output of the final version.

| Directory | What it ran | Result |
|---|---|---|
| `engine/` | `rls-platform-read.mjs` against a throwaway PostgreSQL 17.3 cluster, as a runtime role and a table owner that are both `NOSUPERUSER NOBYPASSRLS`: the old stub's backoffice policy (section O); the platform read clause the review adds as `06-isolation.md`'s ISO-13 and the session ledger of `08-scope.md`'s SCP-05, including partitions and view owners (N); the owner read of ISO-15, including roles the runtime role can become, predefined data roles, `REPLICATION` and the operating-system predefined roles, and the catalog reads the boot comparisons need (K); the nullable tenant column of ISO-14 (U, and D for its shared-default half); the chain tables' append path of `13-audit-worm.md`'s WRM-11 (A); the chain key of WRM-10 (W); where the session check runs (P); and seventeen planted mutants, three single-layer controls and three detection checks (M) | `RESULT.txt`, 107 assertions, exit 0, run twice from an empty database with identical output apart from timings |
| `types/` | Ten probe files under sol's compiler flags with TypeScript 5.9.3, `@adonisjs/lucid` 22.4.2 and `@adonisjs/core` 7.5.0, the same toolchain step 0c used. `run.mjs` checks that every `@ts-expect-error` fails on the next line, that every error on such a line carries the message its comment names, that the error count equals the directive count, that an unused directive is reported, and that removing a satellite's grant augmentation breaks every use of the grant. `mutate-run.mjs` plants seven defects in a copy and requires the verifier to go red on each | `RESULT.txt`, 38 directive claims and 2 controls, exit 0; `mutate-run.txt`, seven mutants red and the null mutant green |
| `old-tree/` | Greps and one script over the monorepo sol replaces, at `e861abd` | `RESULT.md` and `admin-get-audit.txt` |
| `.` | `mutate-check-crossrefs.mjs`, seventeen mutants of `check-crossrefs.mjs` rule 4: eight against its self-test, two against its wiring and seven against the documents, over a staged copy of `design/` | `mutate-check-crossrefs.txt`, every mutant red and the three null runs green |

## How to reproduce

**Engine.** Any PostgreSQL 16 or later (the run used 17.3; assertion W3 uses `UNIQUE NULLS NOT DISTINCT`,
which needs 15, and section K grants a role `WITH INHERIT FALSE`, which needs 16). The run on 2026-09-16
used a cluster created for it and discarded after:

```
initdb -D <dir> -U postgres --auth=trust -E UTF8 --locale=C
pg_ctl -D <dir> -o "-p 55497 -c listen_addresses=127.0.0.1" -l <dir>/server.log start
PGPORT=55497 PG_MODULE_FROM=<a directory whose node_modules carries pg>/package.json node engine/rls-platform-read.mjs
```

The script drops and recreates a database named `xt_review` and three roles named `app_rt`, `sol_owner`
and `k_bypass`, and grants and revokes `REPLICATION` and the predefined data roles on `app_rt`, so it
must not be pointed at a cluster that holds any of them for another purpose. Section P turns
`track_functions` on for the cluster and the script puts back the value the cluster had on exit, whether
the run passed or failed. It exits non-zero when any assertion does not hold. Section M of its output is
the mutant run: each mutant replaces one construct of the proposed design and the assertion states that
the property the construct carries breaks; where a property rests on two independent layers, a control
removes one layer and asserts the other still holds, and the mutant removes both.

**Types.** Copy `types/` elsewhere, `npm install`, then `node run.mjs` and `node mutate-run.mjs`. The
resolved versions on the day were TypeScript 5.9.3, `@adonisjs/lucid` 22.4.2 and `@adonisjs/core`
7.5.0; compare them before trusting a difference. `run.mjs` writes `tsconfig.run*.json`, `src-blank/`
and `src-control/` beside itself; they are its scratch and were not copied here. `mutate-run.mjs` works
in a temporary directory and removes it.

**Gate mutants.** From the repository root, `node
design/sol-build/_evidence/review-2026-09-16/mutate-check-crossrefs.mjs`. It copies the gate and
`design/` into temporary directories and never writes the tree.
