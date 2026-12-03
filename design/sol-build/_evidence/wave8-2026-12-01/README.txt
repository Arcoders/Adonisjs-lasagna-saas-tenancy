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

w3_ledger_definer_route.mjs, run recorded in RESULT-w3.txt
    Taken after WRM-11's ledger half landed. 16 claims, all green. The install renders all three
    definer functions; the two ledger ones are owned by a non-superuser owner, are SECURITY DEFINER
    and carry the pinned search_path; the runtime role appends three rows through the route with no
    claim set at all and the chain numbers 1, 2 and 1 across two chains; a stale append is refused
    40001; and a direct INSERT, UPDATE, DELETE or TRUNCATE by the runtime role is a privilege refusal
    while SELECT still works. W3-09 is the LEAK the user's two-function decision of 2026-12-02 buys,
    measured rather than argued: the runtime role can read another chain's tail. W3-11 is its bound,
    that the tail read returns a seq and a checksum and never a row's contents.

    IT FOUND A DEFECT NO UNIT SPEC COULD. The first run came back 42804, "structure of query does not
    match function result type", on all three appends: the table's `checksum` and `prev_checksum` are
    `char(64)` and the functions declared their OUT columns `text`, which `RETURN QUERY` compares
    exactly. Five casts fixed it. A unit suite over a fake had every one of those claims green,
    because a fake has no result-type check, so this is the clearest instance in the wave of what the
    missing integration tier costs.

w4_trigger_shape.mjs, run recorded in RESULT-w4.txt
    Taken BEFORE WRM-05's reader existed. 23 claims, all green, and it is the one probe here that
    measures the ENGINE rather than sol: what `tgenabled`, `tgtype` and `tgqual` hold for the
    triggers the two published stubs create, what `ENABLE ALWAYS` changes, and whether the routes
    past them that WRM-05 names are real on this cluster. Three of its claims are corrections of the
    design. A TRUNCATE trigger declared `FOR EACH ROW` is refused `0A000` [W4-05], so WRM-05's boot
    check as written, "a trigger per mutating command, BEFORE, FOR EACH ROW", is not a state any host
    can be in and the level has to be keyed per command. The chain table's own non-superuser OWNER
    cannot set `session_replication_role` [W4-07], so the replica route needs a superuser session,
    which is what a restore is. And a host can hand that route to an ordinary runtime role with
    `GRANT SET ON PARAMETER session_replication_role`, which exists from PostgreSQL 15, which nothing
    in sol can see, and which `ENABLE ALWAYS` is then the only thing in the way of [W4-22, W4-23].

    IT INSTALLS THE STUBS' OWN TRIGGER TEXT, COPIED, WHICH IS NOT THE RULE THE OTHER PROBES FOLLOW.
    w1, w2, w3 and w5 all drive something sol publishes, because a mutant of a renderer can only
    redden a probe that installs what the renderer emits. There is no renderer for these triggers:
    they are hand-written in the two `.stub` files, which is the state WRM-05's stub generator
    replaces, so the copy is this measurement's own limit and the probe says so in its header. The
    sibling that drives the generator belongs to the hardening half.

    THREE OF ITS CLAIMS CAME BACK RED FIRST AND ALL THREE WERE THE PROBE. The table was empty by the
    time they ran, because an earlier claim deletes the whole chain, and a `BEFORE UPDATE FOR EACH
    ROW` trigger is not consulted about a statement that matches no row: `UPDATE ... SET action = 'x'`
    therefore SUCCEEDS and reads exactly like a trigger that permitted the write. That is the
    inert-witness shape, three times in one file, and the repair is at the root rather than per claim:
    `attempt` reports the ROW COUNT as well as the outcome, every claim about a row-level trigger
    asserts it, and `seed(n)` guarantees a subject and asserts what it seeded.

w5_trigger_reader.mjs, run recorded in RESULT-w5.txt
    Taken after WRM-05's reader half landed. 16 claims, all green, driving the BUILT
    `readImmutabilityTriggers` through a thin `?`-to-`$n` adapter over `pg`. It is here because a fake
    cannot answer the question: a column aliased wrongly, a binding order the driver reads differently
    or a wrong bit in the `tgtype` decoder passes every unit assertion in the package, which is what
    w3 of this same wave paid for when `RETURN QUERY` compared `char(64)` against `text`. All four
    members of `TRIGGER_ENABLEMENTS` are read from a real catalog across claims 5, 8 and 9; claim 1
    is the fourth observation member separating a relation that does not exist from one with no
    trigger; claim 7 measures that the two stubs' functions have DIFFERENT digests, which refutes
    `13-audit-worm.md`'s sentence, in two places, that both stubs share one `worm_ledger_no_mutate`;
    and claims 12 and 13 are what keying on `tgtype` rather than on a name buys, a trigger firing on
    two commands filling two slots and a `BEFORE INSERT` trigger filling none.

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

w4 is the exception: it needs the database and NOT the build, because its subject is the engine and
the two stubs' copied text rather than anything sol compiles. w5 needs both and refuses with exit 2
without the build, like w2 and w3.

pg_ctl start does not return the control in Git Bash if its output goes to a pipe, because the
postgres child inherits the pipe handle; redirect to a file. Nothing here carries a credential,
because there is none to carry.
