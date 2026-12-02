Wave 8's engine measurements, in the order they were taken, and the one thing a reader has to know
before running either of them.

w1_immutable_insert_policy.mjs, run recorded in RESULT.txt
    Taken at f909848, BEFORE the repair. 15 claims, 4 red, and the four red ARE the finding: under
    the rendered default install no policy on a member of IMMUTABLE_TABLES is applicable to an
    INSERT, so every append is refused 42501 by row security, the one sol_audit_append performs as
    the owner included (W1-08, W1-09, W1-10), and W1-11b separates that refusal from "no claim was
    set". PostgreSQL 17.3, owner neither superuser nor BYPASSRLS.

w2_owner_append_repair.mjs, run recorded in RESULT-w2.txt
    Taken after the repair. 13 claims, all green. The three appends WRM-11's statement admits go
    through the definer function, the ledger's tail read still numbers the chain 1 then 2, the
    runtime role holding both the table and the sequence privilege is still refused by row security,
    neither the runtime role nor the owner can change or remove a chained row with the privileges in
    hand, and W2-12 drops the rendered policy and watches W1-10's refusal come back.

W1-03 AND W1-04 INVERT AT THE REPAIR, AND THAT IS WHY BOTH FILES ARE HERE UNEDITED. Those two claims
assert that NO rendered policy is applicable to an INSERT, which is the hole itself, so the repair
falsifies them. Re-run on the repaired tree w1 answers 2 red, W1-03 and W1-04, with all four of its
original findings green:

    ok   W1-08 the OWNER can append to worm_ledger ... :: got "ok"
    ok   W1-09 the OWNER can append to tenant_audit_logs :: got "ok"
    ok   W1-10 sol_audit_append's own INSERT succeeds inside a SECURITY DEFINER function ... :: got "ok"
    ok   W1-11b and the same owner, inside that same claim, can append to a MEMBER :: got "ok"
    w1: 2 claim(s) did not hold:
      - W1-03 and NO rendered policy for worm_ledger is applicable to an INSERT
      - W1-04 nor for tenant_audit_logs, though it declares `unattributed` and a granted platform read

So the probe that found the hole is also the one that measures it closed, read the other way round.
A probe whose expectations describe a defect is correct for exactly as long as the defect lasts, and
the honest way to carry that is a dated record plus this note rather than an edit to the claims: the
alternative, rewriting W1-03 and W1-04 to the post-repair expectation, would leave nothing in the
tree saying the hole was ever there. w2 is the probe to run from now on. Neither is a gate and
neither is run by the cadence; check-evidence-corpus.mjs states that the dated subdirectories are
out of its subject.

BOTH NEED A DATABASE AND A BUILD, and both refuse rather than measuring something else if the build
is absent. The cluster is the throwaway trust-auth one on port 55497, not any host's service:

    "/c/Program Files/PostgreSQL/17/bin/initdb.exe" -D "C:/lasagna-pg/data" -U postgres \
        --auth=trust --encoding=UTF8 --no-locale
    & 'C:\Program Files\PostgreSQL\17\bin\pg_ctl.exe' -D 'C:/lasagna-pg/data' `
        -o '-p 55497' -l 'C:/lasagna-pg/server.log' -w start *> 'C:\lasagna-pg\pgctl.out'
    npm run build:all
    cd design/sol-build/_evidence/wave8-2026-12-01/engine
    PGPORT=55497 node w2_owner_append_repair.mjs

pg_ctl start does not return the control in Git Bash if its output goes to a pipe, because the
postgres child inherits the pipe handle; redirect to a file. Nothing here carries a credential,
because there is none to carry.
