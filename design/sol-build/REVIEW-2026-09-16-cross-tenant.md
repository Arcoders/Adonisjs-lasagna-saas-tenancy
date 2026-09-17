# Cross-tenant review, 2026-09-16: an architecture report, validated, corrected and applied

Written 2026-09-16 against commit `d687041` of this repository and, where the report or the design
points into the package sol replaces, against the old monorepo at `C:\multitenancy-package`, commit
`e861abd`. The subject is an architecture report titled "Cross-tenant analytics en el admin y los
límites del modelo de tres planos", handed over by the user with the instruction to validate it first,
then confirm and apply it without losing any detail. It is stored verbatim at
`design/_inputs/cross-tenant-analytics-y-tres-planos.md`, and every claim below is adjudicated against
that text.

The words **observed**, **read** and **decided** carry the meaning `AUDIT-2026-09-14.md` gives them.
Everything marked observed has a script and its output in `_evidence/review-2026-09-16/`.

This record was written, then put before three adversarial panels over two days, and rewritten after each
with every finding applied: a five-lens panel and a three-lens panel on 2026-09-16, and a two-lens
behaviour-only closing panel on 2026-09-17. Section I is their record, and the third found a blocking
defect the review itself had planted, a chain that breaks after its first append. Where an earlier version
said something a panel refuted, this version says the corrected thing and section I names the change;
nothing here was committed before the panels sat, so the corrections are applied in place rather than
appended.

## A. The verdict

**The report is right about the problem and wrong about half of its solution, and the part it gets
right is more urgent than it says.** Its central claim, that the design had no legitimate way for a
platform operator to read across tenants and no identity for whoever does, is confirmed by measurement,
and it is sharper than the report put it: on a host with the backoffice backstop that step 0b made the
default on 2026-09-15, **no spelling reads more than one tenant at all**, the legitimate sweep included,
because the policy the default installs answers zero rows to every read that carries no single tenant's
claim. That was a live contradiction inside the design, between ISO-03's acceptance and ISO-09's
default, and nothing in the audit of 2026-09-14 or in its execution saw it. The report's intuition,
"the two problems aggravate each other", is exactly this fact, found by reasoning rather than by running
the policy.

What the report proposes to do about it is a mix. Its platform session with operator identity,
capabilities, horizon and revocation is adopted, as `08-scope.md`'s SCP-05, with four corrections the
evidence forced: the operator is resolved by the host from a request sol's own middleware dispatched
and never passed by the caller, the grants are granted by a host authorizer and never asserted by the
caller, the grant vocabulary is closed by augmentation rather than opened with `(string & {})`, which
was compiled accepting a misspelt capability with no diagnostic, and the per-call horizon is kept and
capped. The engine route the report assumed and never specified is added as `06-isolation.md`'s ISO-13,
and it is the part that makes the session more than bookkeeping: the engine itself refuses a read across
tenants unless a recorded, unexpired, unclosed and granted session is claimed, by a secret no stored
value reveals, in the transaction that set it, at read committed, and it refuses every write to a
tenant's row from such a claim. The nullable tenant column the report raised, which is the audit's
finding 18 and was never routed, becomes `06-isolation.md`'s ISO-14.

Four of the report's proposals are refuted with evidence and not applied: the query-scope option
`Model.query({ scope })`, which was compiled against the real Lucid `BaseModel` and reopens every
unscoped spelling ISO-02 removed; the fourth `analytics` plane; the new analytics satellite with a
kernel contract, because that satellite already exists in the old tree as `@adonisjs-lasagna/reporting`
and is one of the nine that declare a `lasagnaSatellite` block (`_evidence/MEASUREMENTS.md:190`); and the
stored `freshness` column. Three of its framing claims describe the design as it was before 2026-09-15
and are already decided. Two of its proposed invariant ids, SCP-04 and ISO-12, were already taken by
invariants decided on 2026-09-15, and a third, ISO-13, named a decision ISO-09 already carries; the
review renumbered rather than overwrote.

The review also found sixteen things the report did not see, listed in section D, of which seven change
the design beyond the report's scope: the old tree's readers of tenant data never reached any control,
the bypass audit drops events past a rate into a counter nobody reads, the audit chain's uniqueness
does not hold for the null-tenant rows the platform session writes, a policy function that names its
ledger without a schema lets a runtime role forge a session through a temporary table and read the fleet
with no record left behind, the default backstop refuses every audit row written outside its own
tenant's claim because sol's own chain tables live on the shared plane, one relation on the old stub's
list cannot carry the stub's policy at all, and nothing anywhere says that the role the application
connects as must not own what the policies protect, which on a host built the way the old tree builds
one voids every engine control at once. It also closed a gap in one of this bundle's own gates, which
resolved no reference to a dated record.

Net change: six invariants, SCP-05, ISO-13, ISO-14, ISO-15, WRM-10 and WRM-11, from 127 to 133; thirteen
dated extensions to existing invariants in five documents (SCP-02, SCP-04, ISO-01, ISO-03, ISO-05,
ISO-09, ISO-12, LIF-02, WRM-03, WRM-04, WRM-07, WRM-08, HLT-04); dated corrections to text committed
before the review, among them ISO-03's marker retired, ISO-12's lookup set, ISO-05's and section 6's
reading of sol's own relations, WRM-09's constraint check, SCP-04's WORM writer plane and two bullets of
`08-scope.md` section 1; and dated additions to eight more files; sixteen
decisions recorded in four documents, plus the platform half of an older one, summarised in section F,
each taken under the user's instruction, reversible, with its alternative kept visible; one gate rule
hardened to fourteen self-test cases of its own and seventeen planted mutants; demand row 43 gains a
second cited invariant and stays partial; the demand split is unchanged at 37 closed, 27 partial, 0 open
and 4 declined.

## B. What was run

### B.1 The engine

`_evidence/review-2026-09-16/engine/rls-platform-read.mjs`, against a throwaway PostgreSQL 17.3
cluster, as a runtime role and a table owner both created `NOSUPERUSER NOBYPASSRLS`, whose first
assertion proves it is so. 107 assertions, exit 0, run twice from an empty database with identical output
apart from timings. The sections, as the output prints them:

| Section | What it establishes |
|---|---|
| O | The old stub's backoffice policy, which ISO-09 installs by default: a tenant reads its own rows; a read with the setting unset, and a read with it reset to `''` as the stub's comment advises, read zero; the owner, bound by `FORCE`, reads zero too; only a superuser reads both tenants; no spelling open to the runtime role reads two tenants; and the stub's loop fails with `42703` on a relation with no tenant column. |
| N | The platform read clause and the session ledger: no claim still reads zero; a live, granted session in the read mint reads every tenant; the mint cannot write (`25006`) and its mode and isolation cannot be changed (`25001`); in a read-write transaction a claim reads all, updates and deletes nothing, and an insert for another tenant violates the tenant policy; expired, closed, ungranted, unknown and malformed claims, a session's id, the stored hash, a claim set for the session, a claim given at connection start and a claim in a repeatable-read transaction each raise `42501` with their own message; the tenant path is unchanged; a session expiring mid-transaction, or closed from another connection, is refused at its next statement; a relation declared `denied` raises for a claim and serves its tenant; two claims in one transaction combine with `OR`; the runtime role holds no privilege on the ledger and its owner is refused updates, deletes and truncates on both tables; the runtime role can open a session for any principal through the function, which records it; the mint's assert is what refuses an expired claim over an empty relation, with one residue recorded; a temporary table shadowing the ledger and an operator the runtime role defines both forge nothing; a ten-hour horizon is capped at one hour; closing takes the secret; a partitioned relation serves through its parent and refuses its leaves; and a view the owner owns reads nothing without a claim. |
| K | Who keeps the backstop: the catalog read a boot runs on the runtime connection answers no fact on the fixture as required; with the runtime role made a member of the owner it names every relation, the functions and both schemas, and the member turns `FORCE` off and reads every tenant and the ledger; revoked, it is clean again; a superuser answers true; a `BYPASSRLS` role granted without inheritance is named and `SET ROLE` to it reads every tenant; the predefined data roles give it the ledger, a direct insert opens a ten-year session that reads every tenant, and the read lists the privileges; `REPLICATION` is reported and opens a replication connection that was refused without it; `pg_execute_server_program`, which no attribute above names, is reported and runs an operating-system program that was refused without it; and the same connection reads each policy's command, qualifier and check, and each function's dependency, definer flag, pinned path and claim name. |
| U and D | A nullable tenant column: under `unattributed`, a tenant never reads or writes a null row, and a platform session reads every row and inserts and deletes only null rows, refused without the write grant or the relation's own grant, each for its reason; under `shared-default`, a tenant reads the default and changes none, and can neither insert a null row nor update its own row to null, with one policy per command. |
| A | The audit table, as the old tree places it: under the old policy an admin row written outside its tenant's claim and a row with no tenant are refused, and only a row inside its own tenant's claim is admitted; with the runtime role holding no write privilege, one owner-defined append function and an insert policy scoped to the owner, all three appends the platform makes are written, a direct insert, update or delete is a privilege refusal, the insert privilege handed back still leaves a tenant's own row refused because the tenant policy is `SELECT` only, a tenant reads only its own rows, a session granted `audit:read` reads all seven, and an append inside the read mint is refused with `25006`; and on a chain table whose append reads the tail as the owner under `FORCE`, an owner-scoped `SELECT` policy is what lets successive appends chain to `seq` 1 then 2 while a tenant still reads only its own row, without which the second append collides. |
| W | The chain key: `UNIQUE (tenant_id, seq)` over a nullable tenant admits a duplicate position; an explicit key refuses it; `UNIQUE NULLS NOT DISTINCT` refuses it too; and the catalog gives a constraint's columns and type, which is what a boot check compares. |
| P | Where the check runs, measured: wrapped in a scalar subquery with literal arguments the function ran twice for a 20,003-row read (the mint's assert and the statement); as a bare call, and as a wrap whose argument reads the row, it ran 20,004 times. The counts are asserted; the times vary between runs and are printed only. The plan shows an `InitPlan` under an `OR` filter. |
| M | Seventeen planted mutants, each observed breaking the property it names: the platform policy `FOR ALL`; the stamp check removed; the expiry compared with `now()`; the closure check removed; the shared-default policy as one `FOR ALL`; the shared-default insert check admitting null; the shared-default update check admitting null; the unattributed insert policy removed; the relation's own grant dropped from the unattributed write check; the ledger named without its schema under a path that places the temporary schema after `pg_catalog`; the functions created with no `SET` clause; the audit table's insert privilege and its owner-scoped policy both handed to everyone; the chain table's tenant policy written `FOR ALL` with the insert privilege handed back; the chain table's owner-scoped read policy removed, so the definer tail read sees nothing under `FORCE` and the second append to a chain collides; the isolation check removed; a privilege granted on a leaf with the leaf's row security removed; and a view owned by a superuser. Three single-layer controls show each layered defence holding with one layer gone, and three detection checks show the boot's catalog reads seeing what a mutant changed. |

### B.2 The types

`_evidence/review-2026-09-16/types/`, ten probe files under sol's compiler flags with the toolchain step
0c used, TypeScript 5.9.3, `@adonisjs/lucid` 22.4.2 and `@adonisjs/core` 7.5.0. `run.mjs` passes only
when every `@ts-expect-error` fails on its next line, every error on that line carries the message its
comment names, and the error count equals the directive count, and it plants two controls: an unused
directive, which must be reported, and the satellite's grant augmentation removed, which must break
every use of that grant. 38 directive claims and 2 controls, exit 0. `mutate-run.mjs` plants seven
defects in a copy, a second error on a directive line, each of two brands removed, the typo taken out of
the typo probe, the session's constructor made public, and each of the two exclusive unions opened again,
and the verifier went red on each and green on the unmodified copy.

| Probe | What it settles |
|---|---|
| `p1_report_open_capabilities.ts` | The report's capability vocabulary accepts `'analytics:raed'` with no diagnostic, a `switch` over it cannot be exhaustive, and a total map keyed on the open type requires every literal and still reads a misspelt key. |
| `p2_*` | The grant registry with sol's four grants and a satellite's augmentation: a misspelt grant, an empty list, a non-numeric horizon, an operator id in a fresh source, a source carrying both shapes even when held in a variable, a request the caller built, a context the framework's factory built, a constructed session and a literal session are all refused; a non-fresh source carrying an id, a lookup through the request registry and a double cast compile, as recorded residues; the satellite's augmented grant reaches a total `Record` and an exhaustive `switch`. |
| `p3_query_scope_option.ts` | The report's `query({ scope })` against the real `BaseModel`: Lucid rejects the option as shipped; ISO-02's narrowing refuses the call; the report's override compiles `query()` with no scope, a fleet read with no session anywhere, a bare string as a tenant, and leaves `find` and `create` unscoped. |
| `p4_legal_combinations.ts` | The report's nested `Record` forces a missing plane row, and `assertCombination` is a runtime call a compiler accepts in any context. |
| `p5_platform_read_transaction.ts` | The sweep takes a platform read transaction as an argument and refuses a raw transaction, a scoped one, the unattributed write transaction, the session itself and a raw transaction with the session attached at runtime; the choke gives a scoped transaction its filtered builder with no unfiltered member, and refuses the other four; a double cast still compiles. |
| `p6_scope_actor.ts` | The scope's actor: a platform actor without its session and a literal scope do not type; a third actor kind breaks every total table. |
| `p7_scope_axis.ts` | The registration choke with `tenantNull` and `platformRead`: each missing declaration, a misspelt grant named by its own message, a declaration carrying a grant and a denial together, and a widened literal are refused. |
| `p8_worm_scope.ts` | The fourth write scope breaks the three-member posture table; a chain key cannot be `null`; a third chain kind stops the renderer compiling; the chain function takes the row's tenant alone, as written, which no directive tests. |

### B.3 The old tree

`_evidence/review-2026-09-16/old-tree/RESULT.md`, with the commands. In short: the admin's fourteen
`GET` handlers, twelve resolved by the script and two read by hand, write no audit row; the twelve that
return tenant data or state are ten per-tenant reads through services handed raw ids and two fleet
reads, the tenant list and the health report; one host middleware gates every route; a mutation with no
resolver writes a null actor; the admin is a satellite-shaped private package; `unscoped()` has no
production caller; the bypass event has no actor and its limiter drops silently; the backoffice stub's
comment prescribes a sweep its policy refuses, states the runtime-role requirement in prose only, and
lists a relation with no tenant column; reporting reads the shared plane through a raw connection,
records nothing, chooses between two sources without saying which, and is fed by a flush the old tree
pairs with a daily schedule, its monthly rollup opt-in and off by default; the two chain tables disagree
about whether a tenant can be null; the central and shared planes are two connections, while one role
runs the migrations, creates the tenant schemas and serves the requests; and nothing asks for a tenant
hierarchy.

### B.4 This bundle's own gate

`check-crossrefs.mjs` resolved references to numbered documents only, so the 105 references the
numbered documents carried to `AUDIT-2026-09-14.md` were checked by nothing, and this review was about
to add a second record cited from many places. Its rule 4 now resolves every record-shaped name inside
a backtick span, with a path, an anchor or no extension, and every `_evidence/` path, in every markdown
file of the bundle and under its evidence directory, and the run asserts it read every record and the
README. Its first version read the numbered documents only; the panel planted three gate mutants that
survived both its self-test and its real run, and six document spellings it never read.
`_evidence/review-2026-09-16/mutate-check-crossrefs.mjs` now plants seventeen mutants, eight against the
self-test, two against the gate's wiring and seven against a staged copy of `design/`, and all seventeen
go red while the three null runs stay green. Output in `mutate-check-crossrefs.txt`. The real run reads
every markdown file of the bundle, 39 on the day, and resolves every record reference and evidence path
in them; it prints both counts, which move with every edit and so are not copied here.

## C. The report, claim by claim

Verdicts: **confirmed**; **confirmed, corrected** (the substance holds and a detail does not);
**already decided** (the design changed before the report was read, with the date); **refuted**;
**decided** (a question the report put, answered in section F); **not adopted** (a proposal set aside,
with the reason). Locations are the report's own section numbers.

### C.1 Executive summary

| Where | Claim | Verdict and evidence |
|---|---|---|
| Summary, problem 1 | No legitimate way for an operator to see cross-tenant data; two escapes that work but are anonymous, one-off and actorless. | **Confirmed, corrected.** No legitimate way: confirmed, and on a default host no way at all (B.1, O). "Two escapes that work": refuted in both halves. `unscoped()` has no production caller in the old tree (B.3) and under the default backstop reads no per-tenant shared-plane row; `acrossTenants` is this bundle's design, not old code, and under the same default read zero rows too, which is new finding D.1. Anonymous and actorless: confirmed for the old event (`actorType: 'system'`, no id) and for the design as it stood, which gave both escapes a reason and nothing else. |
| Summary, problem 2 | The three-plane model is right as decomposition; the implementation confuses physical plane, inheritance position and query scope, producing four problems, one of them the audit's finding 1, a P1. | **Confirmed, corrected.** The decomposition: confirmed. Plane against inheritance: already decided on 2026-09-15 (ISO-01, mixins, `registerModel`). Plane against query scope: refuted as a confusion, since the design already carries scope per query as an argument (`forTenant(scope)`, `acrossTenants`), and refuted as a remedy (C.3). Finding 1 is a P1: confirmed. |
| Summary, common root | No concept of operator identity; with one, cross-tenant access becomes first-class, attributed, capability-bound and bounded in time. | **Confirmed, corrected.** The old tree has one, `resolveAdminActor`, in `packages/admin`, consulted for mutations only (B.3). The design promised "the actor-attribution seam" in `02-boundary.md` section 7 and no invariant carried it (D.6). The remedy is adopted as SCP-05. |
| Summary, recommendation | `PlatformScope` as a fourth scope mode, an analytics satellite materializing aggregates in shared tables, and a vocabulary separating physical plane from logical scope; one conceptual change. | **Confirmed, corrected, in part not adopted.** The session: adopted as SCP-05, not as a fourth scope type but as a session plus an actor on the one scope object (LIF-02's extension). The satellite: exists already (D.3). The vocabulary separation: already true of the design and kept in its argument form. It is not one change: it is six invariants and thirteen extensions, and the report's own section 3.7 prices it as the largest change in the bundle. |
| Summary, cost | One additional wave or an extension of waves 3 and 10, three decisions before wave 2, a partial redesign of the plane vocabulary touching ISO-01 to ISO-03. | **Confirmed, corrected.** No additional wave: waves 3, 4, 8 and 11 carry it. The report asks for three decisions here, five in section 1.8 and ten in appendix A; all are answered in section F. ISO-01 and ISO-03 are extended; ISO-02 is untouched, and the report's redesign that would have touched it is refuted. |
| Summary, risk of not acting | The admin migrates in wave 11 against an API that does not serve it, and the backoffice plane stays weak on every driver except `rowscope-pg` with explicit RLS; the two problems aggravate each other. | **Confirmed, corrected.** "Weak except `rowscope-pg`": already decided on 2026-09-15, the backstop is the default on all three PostgreSQL drivers, and `rowscope-pg`'s shared plane was opt-in too before that. "An API that does not serve it": for ten of the old admin's twelve reads of tenant data, refuted, since they are per tenant and route through `enterTenant`; for its other two, the tenant list and the health report, which read the fleet, and for any other read across tenants, confirmed and worse, since on a default host none works without a session. "Aggravate each other": confirmed, and it is D.1. |

### C.2 Part 1, cross-tenant analytics

| Where | Claim | Verdict and evidence |
|---|---|---|
| 1.1 | Five use cases (dashboard, comparison, deep dive, incident, compliance) with cardinalities, acceptable latencies and frequencies; none needs sub-100 ms on raw data; all need N greater than one; all are legitimate. | **Confirmed as requirements, not measured.** They are the report's product requirements. The old admin serves one of them, the deep dive, per tenant, and no aggregate; the reporting satellite serves dashboards and a top-N list (B.3). "All need N greater than one": the deep dive needs one tenant, which the report's own table says. The engine measurement (B.1, P) shows the session check adds a constant per statement rather than a cost per row; the latencies themselves were not measured. |
| 1.2 | The design has three planes (`TenantBaseModel`, `BackofficeBaseModel`, `CentralBaseModel`) and two escapes (`unscoped(fn, { reason })`, `acrossTenants(reason)`). | **Already decided, corrected.** Since 2026-09-15 the plane is `static plane`, with four base classes and four mixins (ISO-01); since the design was written `unscoped` is `unscoped(reason, fn)` with the reason required (SCP-02). The report quotes the old core's signature. |
| 1.2, `unscoped` | "Cruza tenants, one-off, auditado, contado." | **Refuted for the design, corrected for the tree.** In the design it crosses nothing (SCP-02's extension); in the tree it is audited under a limiter that stops recording past fifty per ten seconds, counting the rest where nothing reads the count, and nothing calls it (B.3). |
| 1.2 | The escapes are anonymous: no session, no identity, no capabilities, no horizon. | **Confirmed.** Old tree: B.3. Design as of `d687041`: a reason and nothing else on both. SCP-01's horizon bounded tenant scopes and nothing bounded a sweep. |
| 1.2, consequence 1 | The audit cannot group related accesses; a dashboard reading 100 tenants writes 100 uncorrelated lines. | **Confirmed, corrected.** Uncorrelated: confirmed. "100 lines": refuted, and the truth is worse. The old event is written once per outermost bypass and its limiter keeps fifty per ten seconds per process, dropping the rest into a counter no code reads (D.5). |
| 1.2, consequence 2 | Least privilege cannot be applied; any code with access to `unscoped` can read anything. | **Confirmed, corrected.** No distinction between operators: confirmed; the old admin's one host middleware gates every route alike (B.3, section 1). "Any code with `unscoped` can read anything": refuted for the design on a default host, where `unscoped` reads no per-tenant row; the old tree's real "read anything" path is the raw connection reporting uses (D.3). |
| 1.2, consequence 3 | "Who saw tenant X's data?" has no answer. | **Confirmed.** The old admin records none of its twelve reads of tenant data (B.3). SCP-05 answers it in two precisions (F, decision 15). |
| 1.2, consequence 4 | The admin has to reinvent all of this or lives with anonymous access. | **Confirmed.** The old admin wrote its own actor resolver and audit helper and still records no read (B.3). |
| 1.2, conclusion | The gap is identity, not isolation; isolation is fine. | **Confirmed, corrected.** Identity: confirmed. "Isolation is fine": refuted on two points, the default backstop's missing door (D.1) and its missing owner rule (D.16), both isolation defects. |
| 1.3 | Introduce `PlatformScope { kind, operator, capabilities, reason, horizon, sessionId }`, minted by `tenancy.runAsPlatform(operator, { capabilities, reason }, fn)`. | **Confirmed, corrected.** Adopted as SCP-05's `PlatformSession`, minted by `tenancy.runAsPlatform(source, { grants, reason, horizonMs }, fn)`. The operator is not an argument: the host resolves it from a request only sol's middleware can brand (probe `p2`: a caller-supplied id in a fresh source is an excess property, and a request or context the caller built lacks the brand), because an argument is whatever the caller says. "Capabilities" is renamed "grants", because this bundle already uses "capability" for the plugin capability object (`10-platform.md` PLT-01) and for the capability registry, and two things under one name is the defect the design keeps removing. The field types appendix B names, `OperatorId`, `PlatformAccessReason`, `Timestamp` and `SessionId`, become the principal's id string, a required reason string, the expiry and `PlatformSessionId`; a closed reason vocabulary waits for call sites, as `08-scope.md` decision 3 already says of `unscoped`'s reason. |
| 1.3, table against `unscoped` | Duration, identity, capabilities, correlation, audit (entry, queries, exit), revocable by closing. | **Confirmed, corrected.** Duration, identity, grants, correlation by session id, revocation: adopted. Revocation is enforced by the engine on the shared plane at read committed (B.1, N) and by the adapter's per-statement check in an operator's tenant scope, which is design; revoking another principal's session is an owner command, not a runtime call (`08-scope.md` decision 9). "Audit per query": not adopted (F, decision 15). |
| 1.3, table against `tenancy.run` | Scope, attribution, capabilities, typical use. | **Confirmed.** A platform session carries no tenant; a tenant scope entered by an operator carries the operator as its actor (LIF-02's extension). |
| 1.3, impersonation | Impersonation acts as the tenant, the platform scope acts as operator over tenants; orthogonal, both needed. | **Confirmed.** Impersonation stays a satellite (`02-boundary.md`), declares its own grant, `impersonation:start`, by augmentation, and its sessions are recorded through the same seam. |
| 1.4 | A closed vocabulary opened outward: ten capabilities, typed `(typeof PLATFORM_CAPABILITIES)[number] \| (string & {})`. | **Refuted as spelled.** Compiled: the open member accepts `'analytics:raed'` with no diagnostic, a `switch` over the union cannot be exhaustive, and a total map keyed on the open type still reads a misspelt key (probe `p1`). An authorization vocabulary cannot carry an opening. Replaced by `keyof PlatformGrantRegistry`, closed at every consumer and widened by the enforcing package's augmentation (probe `p2`). |
| 1.4, table | What each capability permits. | **Decided** (F, decision 1), each mapping written into `08-scope.md` decision 4: sol declares `shared-plane:read`, `shared-plane:write-unattributed`, `tenant:enter` and `audit:read`; `analytics:read` becomes reporting's `reporting:read`; `analytics:compare` is dropped; `tenant:list` and `tenant:read` are the admin's to declare if it wants them finer than `tenant:enter`; `tenant:support` is `tenant:enter`; `tenant:financial` is billing's; `tenant:pii` has no enforcer anywhere, since nothing in sol classifies personal data, and is left to the compliance satellite; `tenant:impersonate` becomes impersonation's `impersonation:start`; `audit:read` for one's own tenant is a tenant scope and not a grant; `audit:cross-tenant` is `shared-plane:read` with the chain tables' own grant, which is sol's `audit:read`. |
| 1.4, rule | Each capability has an owner, a reason and a falsification, or it is not a capability. | **Confirmed and kept.** It is what removed `analytics:compare`: a comparison is a read, and no code distinguishes them. |
| 1.5 | Analytics is a satellite by the membership test: T1 no, T2 yes (admin and satellite agree on a shape), T3 no; with a kernel contract, `AnalyticsReadContract`, "igual que metering". | **Confirmed, corrected.** Satellite: confirmed. T1 and T3 no: confirmed. T2 yes: refuted. The metering contract passes T2 because three satellites that do not depend on one another must name one reservation; an aggregate has one producer and one reader, and a reader depending on its producer's types is an ordinary dependency (`02-boundary.md` section 5's note). So no kernel contract, until a second independent producer exists. |
| 1.5, what it does | Consumes lifecycle, metering and audit events; materializes aggregates on the central plane or in an `analytics` schema; exposes queries; owns its own guards, doctor checks and migrations. | **Confirmed, corrected.** The existing reporting satellite reads `tenant_metrics` and, when a host enables it, a monthly rollup, rather than events, and exposes a service and a dashboard (B.3). Its own guards, checks and migrations: confirmed, as for every satellite. Placement: shared plane, not central, not a second schema (F, decision 9). |
| 1.5, what it does not do | Reads no raw tenant data, only events; writes no tenant schema; does not block the write path. | **Confirmed, corrected.** It writes no tenant schema and does not block writes. "Reads no raw tenant data": the existing satellite reads per-tenant shared-plane rows directly, which ISO-13 now admits under a grant; reading events instead is the satellite's design choice, not a kernel rule. |
| 1.5, "the platform scope gives the how, the satellite the where" | The session and the satellite split the problem. | **Confirmed**, with the where on the shared plane. |
| 1.5, guarantees | Eventually consistent (seconds to minutes); each aggregate has `asOf`; each has a `freshness` that says whether it is stale; stale is never served as fresh. | **Confirmed, corrected.** `asOf`, never serving stale as fresh, and the seconds-to-minutes target: kept as reporting's requirements, the last one recorded as a requirement the existing satellite does not meet, since its base is fed by a flush the old tree pairs with a daily schedule (`02-boundary.md` decision 4). `freshness`: kept as a value derived at read time from `asOf` and a declared maximum age, and refuted as the stored column appendix B makes it, since a stored `fresh` goes stale by the passage of time with no write to tell it. Today's `getDataAsOf()` answers `null` for no data, which becomes a result object. |
| 1.6, mode 1 | `AnalyticsTenantSummary.query().orderBy(...).limit(100)` inside the session; O(1), audited, correlated. | **Refuted as spelled.** On a per-tenant shared-plane model ISO-02 makes `query()` a type error (probe `p3`, and step 0c). The spelling is `acrossTenants(trx, reason)` inside `session.readTransaction`, audited once per session and relation. "O(1)" is a property of the rollup's size, not of the spelling. |
| 1.6, mode 2 | `tenancy.runAsOperator(tenantId, operator, fn)` inside the session enters the tenant's schema with operator attribution; the audit records "operator X read Order for tenant Y". | **Confirmed, corrected.** Adopted as `session.enterTenant(tenant, { accepts }, fn)`: the tenant is a classified model rather than a raw id, the operator is the session's rather than an argument, LIF-02's classifier and LIF-03's `accepts` apply, the scope's horizon cannot outlive the session, and the audit records the entry in the tenant's own chain. Per-model reads inside are not recorded one by one (F, decision 15). |
| 1.6, mode 3 | `AnalyticsTenantSummary.find(tenantA)` three times, in parallel, for a comparison. | **Refuted as spelled.** `find` is narrowed by ISO-02; the spelling is one `acrossTenants(trx, reason).whereIn(...)` in a read transaction. |
| 1.7 | Each session produces correlated events: entered, one read event with `tenantIds`, exited with duration; the compliance satellite reads the sequence; "who saw X" is a query over `sessionId` and `tenantIds`. | **Confirmed, corrected.** Correlated rows by session id: adopted, as WRM-07's closed outcome array `opened`, `refused`, `swept`, `tenant-entered` and `closed`, with each of the report's fields given a verdict in that block (`13-audit-worm.md`); names follow the taxonomy `isthmus:audit:platform:<outcome>` (`09-isthmus.md` section 1a). A read event carrying `tenantIds`: not adopted, since the kernel routes a sweep and does not read its result; sol writes one row per session and relation swept, and "who saw X" has an exact answer for entries and a superset for sweeps, which the compliance satellite reads the same way (`13-audit-worm.md` decision 10). The rows are never refused (WRM-07's platform member), reach the table through WRM-11's append function, which the default backstop would otherwise refuse (D.14), and join a declared platform chain (WRM-10), which the report's `seq` assumed without a key. |
| 1.8, decision 1 | Aggregates in `backoffice.analytics_*` ("the existing central plane") or in a separate `analytics.*` schema; recommended the separate schema, for retention, access and separation of concerns. | **Decided** (F, decision 9). Refuted premise: `backoffice.*` is the shared plane, not the central plane. The separate schema is not taken; retention is the satellite's pruning, access is ISO-13's per-relation grant, and the separation of concerns is the satellite's own relations on the shared plane. |
| 1.8, decision 2 | On write, on read, or hybrid; recommended hybrid, a job every N seconds, latency in seconds. | **Decided** as reporting's own decision (`02-boundary.md` decision 4), with the old tree described as it is: the default path aggregates on read over a base filled by a scheduled flush, and the monthly rollup is opt-in, off by default and whole-month only (B.3). The seconds-scale target is recorded as a requirement that satellite does not meet. |
| 1.8, decision 3 | Which capabilities; recommended starting with four. | **Decided** (F, decision 1). |
| 1.8, decision 4 | Does the session replace `unscoped` or coexist; recommended coexist, `unscoped` being "a legitimate sweep, once, with no identity". | **Decided**: coexist, with the reading refused. A legitimate sweep has an identity, the system principal of its ledger line; `unscoped` releases sol's scope seal and reads no per-tenant row (SCP-02's extension). |
| 1.8, decision 5 | Is the admin an app or a satellite; recommended: an app like `apps/rental`. | **Decided**, with the premise refuted: the admin declares a `lasagnaSatellite` manifest today (B.3), and it stays that shape (`02-boundary.md` decision 5). |
| 1.9 | Wave 3 adds SCP-04 (the platform scope) as an extension of LIF-02; waves 9 and 10 add the analytics satellite, eight instead of seven ("ya no son siete"), or a submodule inside wave 9; wave 11 migrates the admin; possibly a new wave between 9 and 10. | **Confirmed, corrected.** Wave 3: confirmed, as SCP-05, since SCP-04 is the scope-minted transaction decided on 2026-09-15; the report's own section 3.5 puts the same work in wave 2, and the review settled on 3. Analytics: refuted in every form, no eighth satellite, no submodule and no new wave; reporting migrates in wave 11. Admin in wave 11: confirmed, and it was already first there. |

### C.3 Part 2, the three-plane model

| Where | Claim | Verdict and evidence |
|---|---|---|
| 2.1, table | Tenant plane enforced by schema; backoffice by type and scan; central by nothing; with their natures ("dato de un tenant, compartido") and failure modes ("query desde contexto tenant"). | **Already decided, corrected.** Backoffice since 2026-09-15: the engine's row policy by default, with the type and scan beside it, and since this review a runtime role that cannot bypass it (ISO-15). The tenant plane's wall depends on the driver (ISO-05). The nature and failure-mode columns are descriptions and are accepted as such. |
| 2.1, alternatives | One plane loses the schema wall; two planes (tenant and central) mixes two natures; two planes (tenant and backoffice) puts platform data in backoffice with `tenant_id = null`, which is the absence-as-value family the bundle exists to remove. | **Confirmed.** And it is why ISO-14 makes a null tenant a declared meaning rather than a convention. |
| 2.1, conclusion | Three planes is right, and the design has four problems. | **Confirmed** on three planes. The four problems are adjudicated below. |
| 2.2 | The backoffice/central boundary is a judgement without a rule; the real rule is "tenant column means backoffice, none means central", written nowhere; a new engineer "has to decide twice". | **Confirmed, corrected.** Unwritten: confirmed. The proposed rule: refuted in its second half on the old tree's own layout, whose three shared-schema models without a tenant column are the host's tenant registry, a relation per-tenant through its parent, and a spec fixture, none of them central (`06-isolation.md` section 2, `_evidence/MEASUREMENTS.md:132-133`). The rule written instead, in ISO-01's extension, has two facts, a tenant column and the migration's owner, with a scan for each, and it leaves the through-parent relation and the registry's plane to `06-isolation.md`'s decisions 1 and 2, which stay open. |
| 2.2, examples | `TenantPlan`, `TenantMetric`, an assigned flag on backoffice; `PlanDefinition`, `MetricDefinition`, a defined flag on central. | **Confirmed, corrected.** The first three: confirmed. The second three: by the written rule a definition table a satellite owns is a platform-scoped shared-plane relation, not central; plan definitions are configuration in the old tree and the quota satellite's under `11-config-boot.md`'s CFG-03. |
| 2.2, consequences | A new engineer guesses; a nullable tenant column is ambiguous (finding 18); a hierarchy has no place; the distinction is of type, not location. | **Confirmed, corrected.** The guess: closed by the written rule and its scan. Finding 18: confirmed, never routed until now (D.12), closed by ISO-14. Hierarchy: decided (F, decision 8). "Of type, not location": half right; the planes are two connections today (B.3) and a plane is a logical axis the driver places (ISO-05). |
| 2.2, impact | Drift; a forgotten `tenant_id` is a silent bug. | **Confirmed.** The scan predicate "a shared-plane table with a tenant column declares the per-tenant scope" is the control. |
| 2.2, proposed text | Write the rule in `02-boundary.md`, including that a nullable column declares its null as "no tenant" (central in disguise) or "all tenants" (backoffice with a default). | **Confirmed, corrected.** Written in `06-isolation.md`, which owns declarations; the null meanings are ISO-14's `unattributed` and `shared-default`, and an unattributed row is not "central in disguise": it lives on the shared plane, readable only by a platform session. |
| 2.3 | The plane is a property of inheritance, decided when the model is written, and this is the root of the audit's finding 1. | **Already decided and refuted.** Plane as inheritance: removed on 2026-09-15. Root of finding 1: refuted, the audit names the root as treating the shared plane's boundary as a compile-time problem with an opt-in backstop. |
| 2.3 | Most data has more than one query mode: own, all, a job's; the design answers with `acrossTenants`, `forTenant(scope)` and `tenancy.run`; it works, but it is an escape plus a filter, not a mode. | **Confirmed, corrected.** The three modes: confirmed. "Not a mode": refuted for `forTenant` and for `acrossTenants`, both of which are per-query modes carried as arguments; what `acrossTenants` lacked was a principal, a grant, a horizon and an engine route, now ISO-03's extension and ISO-13. |
| 2.3, proposal | The model declares only `static plane`; the query declares `scope: 'own' \| 'specific' \| 'all'`; the adapter checks the combination; ISO-01 to ISO-03 change "in wave 2". | **Refuted, with the compiler's evidence** (probe `p3`). As shipped, Lucid rejects the option. To accept it, `query` must stay callable, so `query()` with no scope compiles again, which is the unscoped spelling ISO-02 removed; `query({ scope: 'all' })` compiles with no platform session anywhere, because the session is ambient state the type cannot see; `scope: 'specific'` takes a bare string as a tenant, which is a scope LIF-02 never classified; and `find`, `create` and the other fifteen narrowed statics take no scope, so section 2's 45 blind sites stay blind. The report's own section 3.5 places the same change in wave 4, not 2. |
| 2.3, advantages | Separates where from how; no escape for operators, tenants or jobs. | **Refuted.** The separation already exists; the proposal replaces a compile-time argument with a runtime check. |
| 2.3, disadvantages | A redesign; changes ISO-01 to ISO-03; adds a parameter to every query; the current design is defensible. | **Confirmed**, and the last point decides it. |
| 2.3, recommendation | "Consider seriously." | **Not adopted**, for the reasons above; its sound core, that a read across tenants must be a declared mode with authority, is adopted through ISO-03's extension, which takes the platform read transaction. |
| 2.4 | Lucid v7 schema classes extend `BaseModel`, a class cannot extend two bases, the audit's finding 4 fixes it with a static plane and mixins ("a mixin is the default form"), and the three-base-class model does not survive while the three-plane model does. | **Already decided.** Confirmed as a description of 2026-09-15's decision, with one spelling corrected: the report writes `compose(CustomerSchema, BackofficePlane)` for a per-tenant model, and the per-tenant mixin is `PerTenantBackofficePlane`. |
| 2.4 | The design treats the plane model and the base-class model as one. | **Refuted.** `06-isolation.md` section 1 as corrected says "the choice was never the class; the marker is the choice", and `00-foundation.md` carries "the compile-time choice in its target form". |
| 2.5, current matrix | Per driver and plane: schema-pg and database-pg backoffice "type plus scan (weak)"; rowscope-pg tenant "row predicate (weak without GUC)"; sqlite none. | **Already decided, corrected.** The backoffice cells changed on 2026-09-15. "Weak without GUC" for the `rowscope-pg` tenant plane is exact for the old tree, and ISO-09's setter pair is what closes it. |
| 2.5 | The backoffice plane is weak on every driver, which is finding 1. | **Confirmed** as of the audit, decided since. |
| 2.5, audit's fixed matrix | schema-pg "Schema + RLS", database-pg "Database + RLS", rowscope-pg "Row predicate + RLS" on both planes. | **Refuted in four cells**, named in ISO-05's extension: the shared plane under the three PostgreSQL drivers is one schema for every tenant, so its wall is the row policy alone, and the `rowscope-pg` tenant plane's row predicate is its RLS, one layer rather than two. |
| 2.5, what is missing (1) | A table of enforcement per plane and driver. | **Confirmed, corrected.** The table exists as `protection`, a record total over both closed arrays; it is now also rendered for the reader in ISO-05's extension, with the record as the authority. |
| 2.5, what is missing (2) | A rule for when a plane may be weak: never in production. | **Refuted.** An environment branch is what CFG-05 removed, because it gives the deliberate and the forgotten posture the same running system wherever tests run. The rule is discipline rule 7, a flag on a refusal in every environment, and the doctor now lists every plane whose protection is `none` (HLT-04's extension). |
| 2.5, what is missing (3) | A gate that the driver and plane pair is legal. | **Refuted as missing.** It exists three times: ISO-05's record, ISO-09's conditional type (compiled by the audit) and ISO-06's boot refusal. |
| 2.6 | Tenant hierarchy (agency, client, end user; groups; "tenant relationships") is not addressed; flatten or nest; decide before wave 2; if out, write it down; if in, a fourth plane or a sub-field. | **Decided** (F, decision 8): out, written down, with the reason that an agency is a customer and its reach is delegation between tenants, not a platform session; a tenant relationship is a platform-scoped relation its owner declares. |
| 2.6 | "You probably need it, because the admin that wants cross-tenant analytics also wants hierarchy." | **Not confirmed.** Nothing in the old admin, the reporting satellite, the core or the core-readiness inventory asks for it (B.3, section 11); the decision carries a reopening trigger. |

### C.4 Part 3, the unified architecture

| Where | Claim | Verdict and evidence |
|---|---|---|
| 3.1 | Both problems share one root: cross-tenant is treated as an escape, not a mode; the fix is a first-class mode (session, `scope: 'all'`, analytics satellite, audit attribution). | **Confirmed, corrected.** First-class mode: adopted as SCP-05 plus ISO-13. `scope: 'all'`: refuted (C.3). Analytics satellite: exists. Attribution: adopted. |
| 3.2, planes | Four physical planes, adding `analytics` with schema and RLS ("era tres"). | **Refuted, not adopted** (F, decision 9). |
| 3.2, scopes | Four scope modes: active tenant, platform, operator on tenant, unscoped ("era dos"). | **Confirmed, corrected.** One tenant scope object with an actor, one platform session, and `unscoped` as the release of sol's seal with no reach. An operator-on-tenant type would be the second handle the audit's section N argued the design out of. |
| 3.2, query scopes | Three: own, specific (a job naming a tenant), all (platform with `analytics:read`) ("era uno"). | **Refuted as spelled.** Two argument spellings: `forTenant(scope)`, where a job's "specific" tenant is its own scope's, and `acrossTenants(trx, reason)` for all. |
| 3.3 | One adapter reads the ambient scope, defaults the requested scope to `own`, asserts the combination and picks a connection per operator for backoffice reads. | **Refuted.** The default `own` is ambient; the assertion is runtime (probe `p4`); and the engine route is a claim inside a transaction, not a connection per operator. That there is one adapter is already true, and SCP-04's extension is where it learns the platform brands. |
| 3.3 | `LEGAL_COMBINATIONS` over closed arrays makes a new plane or scope a compile error. | **Confirmed** for a missing plane row, which probe `p4` plants; a missing requested-scope cell is the same construct and was not planted. The table itself is incoherent in two cells: `tenant.all` names a read that under `schema-pg` is N schemas and not one query, and `central.own` names a tenant scope on a plane with no tenant. |
| 3.4 | Each scope mode produces a distinguishable event, with a signature: `tenant.scope.entered`, `platform.scope.entered { operator, capabilities, reason }`, `operator.tenant.entered { operator, tenantId, reason }`, `unscoped.entered`; each cross-tenant query produces an event correlated by session. | **Confirmed, corrected.** Platform and operator entries: adopted under the Isthmus taxonomy as `opened` and `tenant-entered`, with the signature fields adopted as WRM-07's extension records them. A row for every tenant scope entry: not adopted, it is the tenant's own work and a row per request is volume with no reader. `unscoped`: already exists as `isthmus:audit:scope:bypass` (decided 2026-09-15). Per-query events: not adopted (F, decision 15). |
| 3.5 | Phases: wave 0b decision; wave 2 implements the session, operator scope, query scopes and assertion; wave 3 integrates with lifecycle, "LIF-02 mints the platform scope"; wave 4 integrates ISO-01 to ISO-03 with four planes and three scopes; waves 9 and 10 the analytics satellite; wave 11 the admin. | **Confirmed, corrected.** This review is the wave 0b decision. The session lands in wave 3, not 2, because its actor is a member of the brand wave 3 introduces. LIF-02 mints the tenant scope and not the session; `enterTenant` reaches LIF-02's classifier. Wave 4 carries ISO-13 and ISO-14, and ISO-15 starts in wave 3. No analytics wave. Wave 11 carries admin and reporting. |
| 3.6, SCP-04 | An operator session is a scope with identity, capabilities and horizon; falsifier: a scope without operator, capabilities or reason. | **Confirmed, corrected, renumbered SCP-05.** The falsifier is too weak: a brand already refuses a scope missing a field. The ones that matter are a session carrying a grant the host did not return, a claim read by the engine with no recorded row, and a claim forged from a stored value; SCP-05's mutants and ISO-13's run plant all three. |
| 3.6, ISO-12 | Plane and logical scope are legal or do not compile, by a nested `Record`; falsifier: `TenantMetric.query({ scope: 'all' })` without a platform scope. | **Refuted and renumbered away.** ISO-12 is the shared-plane choke decided on 2026-09-15. The claim's own falsifier holds against the proposal: that call compiles with no session (probe `p3`). |
| 3.6, ISO-13 | The backoffice plane has RLS by default on every driver but `sqlite-memory`, installed at configure unless declined; falsifier: a `schema-pg` host without the bundle reading across tenants without RLS. | **Already decided** as ISO-09's extension of 2026-09-15, including the decline flag and the boot refusal. The id is reused for the missing half, the door. |
| 3.6, ANL-01 | Each aggregate declares its freshness and its provenance, typed `asOf` and `freshness`. | **Confirmed, corrected, not a kernel invariant.** `asOf`, derived freshness and provenance, which source and which window an aggregate came from, are reporting's requirements (`02-boundary.md` decision 4); the old satellite chooses between two sources and returns neither (B.3). No `ANL` family is claimed: a family names a document in this repository, and reporting's design is not here. |
| 3.6, ANL-02 | Each analytics query is attributed to a platform scope, through `AnalyticsReadContract.query(scope, params)`. | **Confirmed, delivered in the kernel for every satellite, narrowed.** ISO-13 makes it true at the engine for every read of a per-tenant shared-plane relation, which is stronger than a contract one satellite implements. An aggregate stored with no tenant column is a platform-scoped relation with no policy and is outside it, which `06-isolation.md` decision 11 says in those words. |
| 3.7 | Two to three extra weeks in wave 2, one to two in 3, one to two in 4, two to three in 9 and 10; six to ten weeks total. | **Not adopted.** No duration in this bundle is measured, and `20-execution.md` section 8 refuses to carry one. |
| 3.7 | The ISO-01 to ISO-03 change touches 117 sites and is the most expensive in the bundle. | **Confirmed as to the count, not ranked.** The 117 sites are `06-isolation.md` section 2's measurement and ISO-02's subject, and `20-execution.md` wave 4 carries them; "the most expensive" is the report's judgement, and no document here ranks the changes. |
| 3.7, benefit | The admin migrates against an API that serves it; the backoffice has RLS by default; the audit captures who looked at whom; the four problems are solved. | **Confirmed, corrected.** Each is now true, the second since 2026-09-15; "who looked at whom" is exact for entries and a superset for sweeps. |
| 3.8 | Today an actorless `unscoped` lies by omission, a capability-less `acrossTenants` lies by permissiveness, and a scopeless `TenantMetric.query()` lies by ambiguity; the target stops all three. | **Confirmed for two, refuted for one.** The first two: confirmed and closed by SCP-05 and ISO-03's extension. The third: refuted, ISO-02 already makes that call a type error, and the report's own proposal is what would reopen it (probe `p3`). |
| 3.8 | "You cannot read cross-tenant without declaring it; you cannot read aggregates without knowing their freshness; you cannot ignore capabilities." | **Confirmed, corrected, narrowed.** The first and third are enforced by the compiler for sol's spellings and by the engine for every read of a per-tenant shared-plane relation through the runtime role; tenant-plane data across tenants goes through `enterTenant` on the HTTP path, while a host's own job that calls `tenancy.run` is recorded as the tenant's work (SCP-05's fifth limit). The second is reporting's requirement, not a kernel control. |
| 3.8, the quoted aim | "El objetivo del bundle es 'un codebase que no te miente...'". | **Not a quotation of this bundle.** No document under `design/` outside `_inputs` carries that sentence; the bundle's stated aim is `00-foundation.md`'s. |

### C.5 Appendices, conclusion and falsifier

| Where | Claim | Verdict and evidence |
|---|---|---|
| A, ten decisions | Planes; scope modes; query scopes; aggregate placement; on-write or on-read; capabilities; coexistence; RLS default or opt-in; hierarchy; admin shape. | **Decided**, each in section F. |
| B, snippets | `PlatformScope`, `runAsPlatform` with `horizon?: Duration`, `assertCombination`, `AnalyticsTenantSummary` with `static plane = 'analytics'`, a stored `freshness`, and `revenue`, `activeUsers` and `lastActivity` columns. | **Confirmed, corrected, in part refuted.** The first two are replaced by SCP-05's shapes, compiled as stand-ins, with the per-call horizon kept as `horizonMs` and capped. The third is refuted (C.4). The fourth is refuted in its plane and its stored freshness; its three business columns are the satellite's to choose and carry no verdict here. |
| C, references | Finding 1 "backoffice weak on every driver"; finding 2 "transaction bypass"; finding 4 "Lucid v7 schema classes"; finding 18 "nullable `tenant_id`"; finding 26 "pool defects carried across". | **Confirmed.** Finding 1's wording is a paraphrase of a finding about open spellings and an opt-in backstop. Finding 26 is cited and never used by the report. |
| D.1 | Do not use `acrossTenants` without a platform scope. | **Confirmed and enforced**: ISO-03's signature and ISO-13's engine. |
| D.2 | Do not put aggregates in the tenant schema. | **Confirmed.** They are shared-plane relations of the reporting satellite. |
| D.3 | Do not let the admin enter tenant schemas without attribution. | **Confirmed and enforced**: `enterTenant` records the entry in the tenant's chain, and a tenant scope opened by a request that resolved no tenant is refused without a platform actor (SCP-05). |
| D.4 | Do not make the platform scope a superuser. | **Confirmed and enforced**: the host grants a subset and unasked grants are dropped, a relation requires its own grant or refuses outright, the read mint is read-only and pinned to read committed, no tenant row can be written from a claim, a horizon and a closure bound it, agency delegation is kept out of it (F, decision 8), and the role the application connects as cannot itself be one (ISO-15). |
| D.5 | Do not make the admin "tenant 0". | **Confirmed.** The session carries no tenant, and the platform chain is a declared key rather than a sentinel tenant id (WRM-10). |
| D.6 | Do not confuse physical plane with logical scope. | **Confirmed**, and the report's own proposal is the confusion it warns against, since it moved scope into an ambient option. |
| D.7 | Do not confuse inheritance with declaration. | **Already decided** (2026-09-15). |
| D.8 | Do not leave the backoffice/central boundary unwritten. | **Confirmed and done**, in ISO-01's extension, with the report's rule corrected. |
| D.9 | Do not leave hierarchy undecided. | **Confirmed and done** (F, decision 8). |
| D.10 | Do not implement before the ten decisions are approved. | **Confirmed.** The decisions are taken under the user's instruction to confirm and apply, each reversible and each with its alternative visible, the same delegation step 0b used. |
| Conclusion | The thesis (three planes) is right, the implementation confused plane, inheritance and scope, and the design was blind to cross-tenant analytics with identity; the fix is the session, a fourth plane, three query scopes, RLS by default and an analytics satellite; one conceptual change; "No son parches. Son la arquitectura que el kernel necesita de todas formas.". | **Confirmed, corrected.** Thesis: confirmed. Blindness: confirmed and worse (D.1, D.16). Of the five parts: the session is adopted as corrected; the fourth plane and the three query scopes are refuted; RLS by default was already decided and now has its door and its owner rule; the satellite exists. "Not patches": confirmed for the session and the door, which the kernel needed regardless. |
| Falsifier (a) | If the admin can read cross-tenant without a platform scope, the report is wrong. | **Holds on a default host, within stated bounds.** At the engine for every read of a per-tenant shared-plane relation through the runtime role (B.1, O and N), and at the compiler for sol's spellings. Tenant-plane data is reached across tenants through `enterTenant`, and a request that resolved no tenant is refused a tenant scope without one; a job or command the host wrote that calls `tenancy.run` is outside the rule and is recorded as the tenant's work. It does not hold on a host that declined the backstop in writing, or whose runtime role bypasses it, which ISO-15 refuses unless the same flag is set and the doctor lists. |
| Falsifier (b) | If the backoffice plane can be read without RLS, the report is wrong. | **Holds** except under `acknowledgeNoBackofficeBackstop` or `sqlite-memory`, both listed by the doctor. A superuser, a `BYPASSRLS` role or a member of the owner passes through every row policy (B.1, K), and ISO-15 refuses to boot as one unless that same flag is set. |
| Falsifier (c) | If hierarchy has no place, the report is wrong. | **Holds**: its place is a written decision to keep it out, with a reopening trigger. |

### C.6 Statements that make no claim about the design

The panel listed the report's sentences that sections C.1 to C.5 had not adjudicated. Each gets a
clause here, so no sentence of the report is silently skipped.

| Where | Statement | Verdict |
|---|---|---|
| Summary | The admin "se sienta como un hack aunque no lo sea", for a use case that is legitimate and common. | A description of experience, not of the design; the legitimacy is accepted (C.2, 1.1). |
| 1.2 | `unscoped(fn, { reason })`: "cruza tenants, one-off, auditado, contado". | Adjudicated in C.2's `unscoped` row. |
| 1.5 | The satellite has its own guards, doctor checks and migrations; "igual que metering"; the scope gives the how and the satellite the where. | Adjudicated in C.2's rows for 1.5. |
| 1.7 | The compliance satellite reads the sequence; the query over `sessionId` and `tenantIds`. | Adjudicated in C.2's row for 1.7 and in `13-audit-worm.md` decision 10. |
| 1.8, decision 1 | "y separación de concerns". | Adjudicated in C.2's row for 1.8, decision 1. |
| 1.9 | "o dentro de la 9 como un submódulo"; "Ya no son siete". | Adjudicated in C.2's row for 1.9. |
| 2.1 | The "Naturaleza" and "Failure mode" columns. | Adjudicated in C.3's row for 2.1's table. |
| 2.2 | "tiene que decidir dos veces". | Adjudicated in C.3's row for 2.2. |
| 2.3 | "cambiar ISO-01 a ISO-03 en wave 2". | Adjudicated in C.3's proposal row, against the report's own 3.5. |
| 2.4 | "Un mixin es la forma por defecto"; `compose(CustomerSchema, BackofficePlane)`. | Adjudicated in C.3's row for 2.4. |
| 2.5 | "Row predicate (débil sin GUC)". | Adjudicated in C.3's current-matrix row. |
| 2.6 | "Tenant relationships". | Adjudicated in C.3's row for 2.6. |
| 3.2 | "(era tres) / (era dos) / (era uno)". | Adjudicated in C.4's rows for 3.2. |
| 3.3 | "Un solo adapter". | Adjudicated in C.4's first row for 3.3. |
| 3.8 | The quoted aim of the bundle. | Adjudicated in C.4's last row. |
| Appendix B | `revenue`, `activeUsers`, `lastActivity`. | Adjudicated in C.5's row for appendix B. |
| Conclusion | "No son parches. Son la arquitectura que el kernel necesita de todas formas." | Adjudicated in C.5's conclusion row. |

## D. What the report did not see

1. **The default backstop had no door, and the design contradicted itself about it.** Observed (B.1,
   O). ISO-03's acceptance asserted a sweep reads both tenants in the fault-injection tier; ISO-09's
   default policy, in the same tier, answers zero rows to any read without one tenant's claim. Every
   host with a sweep would have declined the backstop. Now ISO-13, and the ninth irreversible ordering
   in `20-execution.md`.
2. **The old stub's comment prescribes a sweep spelling its own policy refuses.** Observed (B.3, section
   6; B.1, O). The comment advises resetting the setting to `''` and says a sweep needs it unset; both
   read zero.
3. **The real readers of tenant data never reached any control.** Observed (B.3, sections 1, 4 and 7).
   `unscoped()` has no production caller in the monorepo; the admin reads tenant data through ten
   per-tenant handlers and services given raw tenant ids and the fleet through the repository and the
   doctor, and the reporting satellite, which is the analytics satellite the report proposes to build,
   reads the shared plane through a raw connection and records nothing.
4. **The admin records none of its reads, and records a null actor for a mutation.** Observed (B.3,
   sections 1 and 2). Twelve handlers over a tenant's data or state, ten per tenant and two over the
   fleet, zero audit rows.
5. **The bypass audit's limiter drops silently.** Observed (B.3, section 5). Past fifty per ten seconds
   per process, the escape is invisible and the dropped count is read by nothing. Now WRM-04's
   extension.
6. **The actor-attribution seam was prose.** Read. `02-boundary.md` section 7 promised it and no
   invariant, ABI row or crosswalk row carried it. Now SCP-05, with the section corrected.
7. **The audit chain's uniqueness does not hold for a null tenant.** Observed (B.1, W). WRM-03 chains
   `tenant_audit_logs`, whose tenant is nullable, under a tenant-keyed unique constraint. Now WRM-10.
8. **The obvious policies for a shared default are cross-tenant writes, three ways.** Observed (B.1, M).
   One `FOR ALL` policy admitting null rows lets any tenant delete the default all tenants read; an
   insert check admitting null lets a tenant plant one; an update check admitting null lets a tenant
   turn its own row into one. Now ISO-14's per-command policies.
9. **A policy check written as a bare call, or wrapped around the row, runs once per row.** Observed
   (B.1, P): 20,004 calls against 2. Now part of ISO-13's mechanism and a scan subject.
10. **An expiry compared with `now()` never expires inside a transaction.** Observed (B.1, M). Now
    ISO-13 compares with the wall clock.
11. **A row policy is not evaluated when a relation yields no row.** Observed (B.1, N). An expired
    claim over an empty relation read with no error until the mint's own assert was added; one residue
    remains and is recorded in ISO-13.
12. **The audit's finding 18 was never routed.** Read. No document mentioned it after the audit;
    step 0b's list did not name it. Now ISO-14.
13. **A policy function can be fooled through the caller's search path, in two ways, and the forged read
    leaves no record.** Observed (B.1, N and M). PostgreSQL searches a session's temporary schema first
    for a relation unless the search path places it, and any role may create a temporary table; and a
    function with no `SET` clause resolves an operator through the caller's path, where a role that
    owns a schema can define one. Found by attacking this review's own mechanism before the panel sat,
    in its first half; the panel showed the second half, and that the first run had credited the pinned
    path with the qualification's work. Now part of ISO-13's mechanism, its mutant list and a scan
    subject: every plane function qualifies every name and pins `SET search_path = pg_catalog, pg_temp`.
14. **The default backstop refuses the audit trail itself.** Observed (B.1, A; B.3, section 8). Both of
    sol's chain tables live in the shared schema in the old tree, the audit log behind a model that
    extends `BackofficeBaseModel` and on the old RLS stub's list, and every writer of the audit log
    writes outside its row's tenant claim: the admin, every bypass, and every platform session row. Under
    the policy the default installs, all of them are refused, and in the old tree both writers swallow
    the refusal. `06-isolation.md` section 6 had read the opposite from the design, that sol owns no
    per-tenant shared-plane relation. Found while attacking this review's own mechanism, since SCP-05
    writes rows with no tenant into that table. Now `13-audit-worm.md`'s WRM-11 and its decision 11, with
    two corrections in `06-isolation.md`.
15. **One relation on the old stub's list cannot carry the stub's policy.** Observed (B.3, sections 6 and
    10; B.1, O). `tenant_webhook_deliveries` has no tenant column and the stub lists it, so the stub
    fails at that relation on a host that installed the webhooks tables. Found by the panel. Now section
    2c of `06-isolation.md`, and the reason ISO-01's plane rule does not classify a relation that is
    per-tenant through its parent.
16. **Nothing says who owns the backstop.** Observed (B.1, K; B.3, sections 6 and 9). Every engine
    control this review adds, and the default backstop itself, holds only for a runtime role that is
    neither a superuser, nor `BYPASSRLS`, nor a member of the relations' owner; the old stub says the
    first two in a comment nothing reads, and the old tree creates the shared schema, runs its migrations
    and creates tenant schemas through the application's own connection. A member of the owner turns
    `FORCE` off and reads every tenant and the session ledger with no claim; a runtime role that can
    `SET ROLE` to a `BYPASSRLS` role, even without inheriting it, reads every tenant the same way; and
    one granted the predefined data roles holds every ledger privilege no `GRANT` names, and opens a
    ten-year session by inserting it; and `REPLICATION` opens a protocol no row policy governs. Found
    while applying the panel's findings, since every privilege the rewritten mechanism revokes is void
    for a runtime role that owns the table, and widened before the second panel sat. Now
    `06-isolation.md`'s ISO-15 and the eleventh ordering in `20-execution.md`.

## E. What was applied

| Document | Change |
|---|---|
| `08-scope.md` | Section 1's two bullets corrected; gap four; SCP-02 extended; SCP-04 extended for the two platform brands and corrected on the WORM writer's plane; **SCP-05** added; fix order, acceptance, honesty bound; decisions 4 to 9; and, from the third panel, the wave-3 is-open function, the explicit ledger revoke, and the console-only provisioning connection. |
| `06-isolation.md` | Section 2c, with the owner and the through-parent relation; ISO-01 extended (`tenantNull`, `platformRead`, the written plane rule, its three scan predicates and its two open decisions); ISO-03 extended (the platform read transaction, the acceptance contradiction), its marker retired and its anchor changed; ISO-05 extended (the rendered table, the four named cells, the weak-plane rule, the existing gates) and corrected (sol's own relations); ISO-09 extended (`PlaneRowScope` written once with `platformReadClause`, the functions' home, `guard.rls_guc_name` reading the functions); ISO-12 extended (the platform overload, the relation hooks) and corrected (the lookup set); **ISO-13**, **ISO-14** and **ISO-15** added; fix order, acceptance, honesty bound; decision 7 decided in its platform half; decisions 10 to 13; and, from the third panel, ISO-13's renderer gains the owner-scoped chain read, ISO-15 gains the operating-system predefined roles and the console-only provisioning connection, and decision 13's reason is corrected. |
| `07-lifecycle.md` | LIF-02 extended with the scope's actor, its horizon under a session, and the per-statement check. |
| `13-audit-worm.md` | WRM-03, WRM-04, WRM-07 and WRM-08 extended, WRM-07 with the outcome array and the field verdicts; WRM-09 corrected (the constraint read by its columns); **WRM-10** and **WRM-11** added; fix order, acceptance, honesty bound; decisions 8 to 11; and, from the third panel, WRM-11's owner-scoped chain read and explicit ledger revoke, its carve-out corrected to `no guard`, WRM-10's fill under `FORCE`, and WRM-05's read named as enablement not tamper-evidence. |
| `02-boundary.md` | Two rows in the membership table with their argument, including why metering passes T2 and reporting does not; section 6 corrected; section 7 corrected; honesty bound; decisions 4 and 5. |
| `03-abi.md` | The new names per entry point. |
| `09-isthmus.md` | The designed `audit.platform_session` row over the outcome array. |
| `11-config-boot.md` | The `platform` configuration block, the field count, and the provisioning connection, registered only in the `console` environment from the third panel. |
| `16-health-doctor.md` | HLT-04 extended with four derived lines, and the authorizer call removed; the flagged host's line reads `no guard` from the third panel. |
| `18-testing.md` | Six fault-injection specs, the engine run promoted, each in its wave and installing the renderer's output; the corpus is twenty-nine entries after the third panel. |
| `20-execution.md` | Waves 3, 4, 8 and 11; orderings 9, 10 and 11; the artefacts of waves 3, 4, 8 and 11; the wave-3 disjoint-role read and the owner chain read from the third panel. |
| `demand-coverage.map.json` | Row 43 cites SCP-05 beside BGD-01 and stays partial, with the note saying why. |
| `AUDIT-2026-09-14.md` | Section S. |
| `check-crossrefs.mjs` | Rule 4 added and hardened, fourteen self-test cases of its own and the subject assertion in `main`, mutation-tested. |
| `check-invariant-ids.mjs` | Exemptions for the engine run's assertion identifiers cited in the numbered documents, each read in context. |
| `README.md`, `CLAUDE.md`, `invariant-debt.json` | Counts, the anchor floor, and the pointer to this record. |
| Generated | `INVARIANTS.md` and `DEMAND-COVERAGE.md`, regenerated by their generators and not by hand. |

## F. Decisions taken

Every decision below was taken on 2026-09-16 by the orchestrator under the user's instruction to
validate the report, then confirm and apply it. Each is reversible, and each document that records one
keeps the alternative beside it.

1. **Grants** (`08-scope.md` decision 4): sol declares four, `shared-plane:read`,
   `shared-plane:write-unattributed`, `tenant:enter` and `audit:read`; satellites declare the rest by
   augmentation, and each of the report's ten capabilities has its landing written there; the report's
   rule of owner, reason and falsification is kept.
2. **Authorizer** (`08-scope.md` decision 5): required for operator sessions, no flag.
3. **Horizon and unit of work** (`08-scope.md` decision 6): one session per request or report run, five
   minutes by default, one hour at most, and a per-call `horizonMs` capped by the maximum.
4. **Coexistence** (`08-scope.md` decision 7): `unscoped` and the session coexist with non-overlapping
   jobs.
5. **Request-path rule** (`08-scope.md` decision 8): a tenant scope opened by a request that resolved no
   tenant needs a platform actor, and a request that resolved a tenant keeps today's seal.
6. **Revocation** (`08-scope.md` decision 9): another principal's session is ended by the owner's revoke
   command, never by the runtime role.
7. **The claim's home** (`06-isolation.md` decision 7, its platform half): the claim's name lives in one
   function body, and the boot guard reads it.
8. **Hierarchy** (`06-isolation.md` decision 10): out of sol; a row belongs to one tenant; agency reach
   is delegation between tenants and never a platform session; reopens on a measured consumer.
9. **Aggregates and planes** (`06-isolation.md` decision 11): three planes; aggregates are per-tenant
   shared-plane relations of the existing reporting satellite; no second shared schema.
10. **Secrets** (`06-isolation.md` decision 12): a relation carrying credentials declares
    `platformRead: { denied }`.
11. **The owner's flag** (`06-isolation.md` decision 13): a runtime role that bypasses the backstop is
    refused under the backstop's existing decline flag, with no new one. **Superseded 2026-09-17**
    (`HARDENING-2026-09-17-review-debt.md`). This item stood here unqualified while the decision it
    names had already been corrected in `06-isolation.md` and in section E of this record, so a reader
    of the seventeen decisions read a decision whose first reason the third panel had refuted. Both
    the reason and the decision are now replaced: the chain tables and the SCP-05 ledger get a separate
    owner on every host, their ownership is outside every flag, and a host whose serving role owns them
    does not boot. The second reason this item rested on, a saturated configuration budget, argued
    against a dedicated flag and never against the separate owner, which costs no field at all.
12. **Reporting** (`02-boundary.md` decision 4): the existing satellite, no kernel analytics contract,
    freshness derived at read time, provenance and no-data as result members, and a seconds-scale
    freshness recorded as unmet.
13. **The admin's shape** (`02-boundary.md` decision 5): a satellite-shaped private package, as today.
14. **Platform rows** (`13-audit-worm.md` decision 8): never refused.
15. **Audit granularity** (`13-audit-worm.md` decision 10): the five outcomes, rows per session, per
    session and relation swept, and per tenant entered; none per query.
16. **Chain key** (`13-audit-worm.md` decision 9): an explicit column.
17. **Chain tables** (`13-audit-worm.md` decision 11): both are sol's per-tenant shared-plane
    relations, the audit log `unattributed` and the ledger `not-null`, read across tenants under
    `audit:read` and written only through WRM-11.

Items 1 to 6 and 8 to 17 are the sixteen decisions of the verdict; item 7 is the half of an older open
decision this review closed.

The answers to the report's appendix A, in its order: three planes; one scope object with an actor,
one platform session, and `unscoped` with no reach; two argument spellings, `forTenant` and
`acrossTenants`; aggregates on the shared plane; reporting's own decision, with the old tree's actual
answer, on read over a daily base with an optional monthly rollup, recorded; four kernel grants and
satellite augmentation; coexist; the backstop is the default, decided 2026-09-15, and now has its door
and its owner rule; hierarchy out; the admin stays a satellite-shaped private package.

## G. What was not applied, and why

- The query-scope option and the adapter's combination assertion: refuted by compile (C.3, C.4).
- The fourth plane and the `analytics` schema: a satellite's convenience would become a member of a
  closed array every driver answers for, and a schema outside three derived subjects (F, decision 9).
- An eighth satellite, a new wave, and `AnalyticsReadContract`: the satellite exists, and the contract
  fails T2 (C.2).
- A stored `freshness` column: it goes stale with no write to say so (C.2).
- A per-query audit row carrying tenant ids: a write on every fleet read, and the kernel does not read
  results it routes (C.2, `13-audit-worm.md` decision 10).
- `ANL-01` and `ANL-02` as kernel invariants and an `ANL` family: no document here to own them; the
  substance is routed (C.4).
- Durations in weeks: not measured (C.4).
- "Never weak in production": an environment branch (C.3).
- Reusing the ids SCP-04, ISO-12 and ISO-13 for the report's meanings: SCP-04 and ISO-12 were taken,
  and the default the report called ISO-13 already lives in ISO-09.

## H. The honesty bound

- **The engine claims are observed on PostgreSQL 17.3, on one machine, with SQL written for this
  review**, and the run needs PostgreSQL 16 or later for one grant syntax. The rendered migrations, the
  two mints, the boot comparisons, the owner read's refusal, the scans and the adapter's per-statement
  check are design, and sol has no code. The measurement in B.1's section P is one run of one plan shape.
- **The type claims are observed against stand-ins**, with the real `BaseModel`, the real
  `TransactionClientContract` and the real `HttpContextFactory` where they matter, and never against
  sol, which does not exist.
- **Twelve of the admin's fourteen `GET` handlers were resolved by a script that reads method bodies
  by indentation**; the other two were read by hand. A handler that audits through a helper under
  another name would be miscounted; none was seen.
- **The four kernel grants, the request-path rule, the refusal of the query-scope option and the reuse
  of the decline flag are judgements**, argued from evidence and reversible. The reuse of the decline
  flag is the weakest of them: on a host that declines the backstop and connects as a role that owns the
  chain tables, the audit trail has no integrity guarantee at all, and the doctor says so; the stronger
  posture, a dedicated flag or a separate owner for the chain tables, is recorded in WRM-11 and decision
  13 as the option this pass did not take. **Closed 2026-09-17**
  (`HARDENING-2026-09-17-review-debt.md`): the separate owner is taken, on every host and under no flag,
  after the posture was measured whole rather than estimated, and that host no longer boots. The pass
  also found this bullet understated the hole twice, since the one flag waived the session ledger's
  authorization as well, and the owner-scoped tail-read policy the third panel added gave that host a
  confidentiality loss the bullet did not name.
- **ISO-15's boot read is a closed enumeration, not a proof of the absence of capability.** It names the
  privileged role attributes and predefined-role memberships PostgreSQL has today; a future predefined
  role, or a definer function owned by another privileged role in a schema it does not read, is a bypass
  it would not name until it is added to the list. **Answered 2026-09-17**
  (`HARDENING-2026-09-17-review-debt.md`), and it was worse than this bullet said. Three capabilities
  were made real against a live cluster while all eleven reads stayed clean, and only two of the three
  are named above: the third, an `EXECUTE` grant on `pg_read_file` with no role membership anywhere, was
  named by nothing here. ISO-15 now carries a second layer that compares whole sets in both directions
  against a recorded set, so PostgreSQL's own vocabulary growing is a refusal, and ISO-16 refuses an
  engine major sol has not adjudicated, which is the only mechanism available for a vocabulary the
  catalog does not project. This record's silence about **why** the first pass enumerated was part of the
  gap, and the reason is now written in ISO-15's weak field: the denylist was reachable in one query in
  one afternoon and the permitted form was not.
- **The report's use cases, latencies and frequencies were not measured.** They are recorded as its
  requirements, and the seconds-scale freshness as one the existing satellite does not meet.
- **A platform claim is a setting, and the mint runs as the runtime role.** A claim can no longer be
  copied from a stored value, carried out of its transaction or used to close another principal's
  session; any code holding the runtime role can still open a session for the principal and grants it
  names, and what it leaves is a ledger row naming them. Nothing in this bundle makes the open function
  refuse its own caller. **Measured 2026-09-17** (`HARDENING-2026-09-17-review-debt.md`), and ranked as
  the largest open hole in the design, above the decline flag this section calls its weakest judgement:
  the principal and the grant are both unconstrained strings at the engine, nothing inside the function
  can tell sol's mint from any other caller, and a roster of provisioned principals closes the
  vocabulary without changing one reachable row. The construct that narrows it is `08-scope.md`
  section 7's decision 10, and it is left open there with its price, because taking it in a closing
  round is what discipline rule 14 forbids.
- **The panels were the first second readers.** Section I records what the three found; this version is
  the one after all of them, and the third, a behaviour-only closing round, found a blocking defect the
  review itself had planted.

## I. The panel over this pass

**Round 1, 2026-09-16.** Five lenses sat over a frozen copy of the first version in a separate worktree,
each read-only against the tree and each allowed its own throwaway database and role on the review's
cluster: mechanism and bypass, cross-document contradiction, report coverage, instruments and mutants,
and evidence fidelity. They raised 67 numbered findings, 7 blocking, 34 important and 26 minor, and 16
more seen in passing. Every numbered finding was adjudicated in line against the tree, the old tree or
the engine, and every one was confirmed; none was refuted. Several lenses found the same defect from
different sides, and those were applied once.

The blocking findings, and what changed:

- **A partition's leaf was readable and deletable with no claim** (bypass). PostgreSQL applies policies
  and checks privileges on the relation a statement names, so a leaf granted directly bypassed its
  parent's policies. Now privileges on the parent only, row security on every leaf, and a boot read of
  the leaves; observed both ways, with a single-layer control.
- **A live session id was a claim anyone with the runtime role could read** (instruments), and the first
  version's harness granted that role select on the ledger. Now a secret the ledger stores only as a
  hash, a stamp that ties the claim to its transaction, a ledger reachable only through definer
  functions, and closing by secret; observed, with the forms a claim can no longer take.
- **Revocation mid-transaction held only at the host's default isolation** (fidelity, and bypass as
  important). Under repeatable read a closed session kept reading. Now the mints pin read committed and
  the check refuses any other level; observed, with the mutant.
- **SCP-04's sealed explicit-client branch refused every platform read** (contradiction). Now SCP-04's
  extension admits the two platform brands on the shared plane outside a tenant scope, and refuses them
  elsewhere.
- **The default backstop refused sol's own null-tenant audit rows** (contradiction and coverage). Already
  closed by WRM-11 in the tree when the panel sat on the frozen copy; the panel's further point, that an
  append inside the read mint fails with `25006`, is now asserted, and the writer uses its own
  transaction.
- **The plane rule rested on a misread count and classified a through-parent relation as platform**
  (coverage). Now the three column-less models are named as what they are, the rule leaves the
  through-parent relation and the registry's plane to their open decisions, and registration refuses a
  platform declaration on a model that belongs to a per-tenant one.

The important and minor findings, grouped: the renamed-claim guard read a place the claim is not, now it
reads the functions (observed); the scan counted three subjects in some places and four in others, and
missed session-level, startup and role-default claim spellings, formatted and indirect system sessions,
and fabricated request contexts, now four subjects read through the syntax tree, a literal source
required, and a request brand with a runtime registry; ISO-03's marker could no longer fail, now retired;
WRM-10 was placed before the pieces it depends on, assigned a bypass row to two chains, named its
disposition by column and checked its constraint by name, all corrected; the `chain_key` column could not
be added to a table with rows, now filled first; `enterTenant`'s scope could outlive its session, now
bounded and checked per statement; sweeps had no functions on a declined host, now the functions live
with the ledger; `unscoped` was still described as the cross-tenant route in two places, corrected; the
tenants relation was silently moved to the central plane, reverted; the shared-default checks missed two
cross-tenant writes and the unattributed write's relation grant was never exercised, both now asserted
with mutants; refusals were compared by SQLSTATE alone, now by message; the type verifier accepted extra
errors and one probe's fragment was too generic, both hardened and the verifier mutated; the report's
per-call horizon, outcome vocabulary, field-level audit verdicts, provenance, latency requirement, ten
capability mappings and T2 argument against metering were missing or unadjudicated, all written; the
admin's count was eleven where it is ten, the matrix's refuted cells were two where they are four, the
statics were sixteen where they are fifteen, the old-tree evidence counted untracked files, resolved
handlers and grep lines wrongly, and several citations pointed at the wrong section or document, all
corrected; the doctor called the host's authorizer, now it does not; the closures table lacked a truncate
trigger and the harness left `track_functions` on, both fixed; and rule 4 of `check-crossrefs.mjs` read
the numbered documents only and let three gate mutants live, now hardened and mutated seventeen times.

While applying these, the orchestrator found D.16, the missing owner rule, which no lens had raised,
and added ISO-15 with its own engine section.

**Round 2, the same day.** Three lenses sat over a frozen copy of the version after round 1, under the
same rules: behaviour, cross-document contradiction and evidence fidelity. Before it sat, the
orchestrator had widened ISO-15 with the roles a runtime role can become and the predefined data roles.
The lenses raised 31 numbered findings, 3 blocking, 10 important and 18 minor, and 14 more seen in
passing; four were raised by two lenses each. Every one was adjudicated in line and confirmed; none was
refuted.

The blocking findings: the generated invariant table on the frozen copy was stale, because two dated
notes were written after the last regeneration, which is the rule that the final gate pass follows the
last edit, learned again; and a type claim said the shared-plane choke refuses a scoped transaction it
accepts by design, and had never been observed for the four clients it does refuse, so the sentence is
corrected and the probe now asserts the four refusals.

The important findings, and what changed: the `platformRead` declaration and the session source were
not exclusive unions, so a model declaring a grant and a denial together registered and a source
carrying both shapes compiled, now both have `never` members, probe mutants and verifier mutants; the
chain tables' tenant policy has to be `SELECT` only, since the old stub's `FOR ALL` lets a tenant append
its own row past WRM-11's function once the privilege comes back, now stated and observed both ways;
ISO-15's decline flag and WRM-11's privilege check disagreed on a host whose runtime role owns the chain
tables, now that host is carved out in WRM-11; ISO-15, the platform mints and the platform audit rows
were placed in waves whose dependencies land later, now ISO-15 and the mints are in wave 4, the outcome
array in wave 3, and the rows are unchained until wave 8; SCP-05's scan would have flagged ISO-15's own
read, now a fifth exclusion; two citations named a section the run no longer has; and `CLAUDE.md`
claimed observation for what is design.

The minor findings: `REPLICATION` was not read, now it is, with a replication connection shown refused
and then admitted; the record's counts, the retired marker's and the lookup set's remaining phrases,
the WORM writer's plane and transaction, the direction of a membership test, an honesty bullet that
decision 6 answers, the corpus count, now twenty-seven, and the flag's reach, the waves between 4 and 8,
four assertions weaker than their sentences, now strengthened, the M11 wording, two old-tree reader
counts and a command, three quotations and two field names of the report, the limiter's wording, the
server version and the recreated role in the reproduction notes, the null-run count, and a derivation
no longer called observed. Passing items applied: the order-dependent role check, every serving
connection in ISO-15, the ledger on `sqlite-memory`, a spec anchor, a qualified example, `ScopeActor`
named, a handler count worded as handlers, `tenant_exec` as a wave item, and `track_functions` restored
to what the cluster had. Not acted on: the anchor of `across_tenants_sweep.spec.ts`, which sits under
`@guarantees` while ISO-03's guard names the fault-injection tier, is text of 2026-09-15 this review did
not write and is left to that invariant; and `EXPLAIN`'s row estimate, a cardinality hint the catalog's
statistics already give.

After round 2 the engine run has 103 assertions, sixteen planted mutants, three single-layer controls
and three detection checks, and the type probes 38 directive claims, 2 controls and seven verifier
mutants.

**Behaviour-only closing round, 2026-09-17.** Forbidden to its lenses: wording, counts, citations,
specs, evidence scripts. They raised 9 numbered findings, and each one's verdict is below. The section
that follows is this round's own record, written before `00-foundation.md`'s discipline rule 14 and
`19-verification.md`'s VRF-06 existed and restated in their declared shape on 2026-09-17 by
`HARDENING-2026-09-17-review-debt.md`, which is the pass that turned this round's habit into a rule.

1. WRM-11's chain tables break the WORM chain after the first append, because the definer tail read is
   bound by `FORCE` and returns nothing. Blocking. **Confirmed**, reproduced by the orchestrator before
   anything was written, and fixed by the owner-scoped read policy, observed as A10 and A11 with the
   owner read removed as mutant M17.
2. ISO-15's boot read is a denylist that misses the predefined roles which reach the operating system.
   Important. **Confirmed**, reproduced by granting `pg_execute_server_program` and running `COPY ...
   FROM PROGRAM` while the read stayed clean, K12.
3. WRM-11's flagged-host carve-out leaves the audit trail with no integrity while claiming the triggers
   as its guard. Important, raised by both lenses from opposite directions. **Confirmed**, and the
   carve-out itself was then removed on 2026-09-17 by the hardening pass, which measured the posture
   whole.
4. SCP-05's migration assumes an end state for the ledger's privileges rather than revoking them.
   Important. **Confirmed**: `ALTER DEFAULT PRIVILEGES` can leave the runtime role holding `INSERT`,
   which opens a session, so the migration revokes explicitly.
5. WRM-10's `chain_key` fill changes no row under `FORCE` and fails its `SET NOT NULL`. Important.
   **Confirmed**, and the fill migration now turns `FORCE` off and disables the triggers around itself.
6. Decision 9's premise, that request and job code cannot act as the owner, is unmet because the
   provisioning connection is an in-app Lucid connection the old tree opens from request code.
   Important. **Confirmed**, and the connection is now registered only in the `console` environment.
7. ISO-15 and the ledger owner are placed so that a default host's ledger is born owned by the runtime
   role and every upgraded host is refused at wave 4. Important. **Confirmed**, and wave 3 gains a
   `pg_has_role` read keeping the provisioning role disjoint from the serving roles.
8. WRM-05's reader reports trigger enablement at read time and not the absence of tampering, so it
   reads satisfied over a rewritten trail. Important. **Confirmed**, and named as enablement rather
   than tamper-evidence; the hardening pass of 2026-09-17 then closed one of its two routes with
   `ENABLE ALWAYS` and measured the other.
9. The wave-3 per-statement session check names no function that wave 3 creates. Minor. **Confirmed**,
   and SCP-05's wave-3 migration now creates the is-open definer function beside open and close.

Two lenses sat over a frozen copy of the
version after round 2, both forbidden every finding about wording, counts, citations, tests or evidence
scripts and asked only for a concrete sequence of events in which the built system does something wrong.
One attacked the final mechanisms by running them; the other was given a side, to build the strongest
case that the changes made after round 2 made the system worse for a real host. They raised nine numbered
findings, one blocking, seven important and one minor, and confirmed three round-2 decisions as holding.
Every finding was adjudicated against the live cluster or the design text, two of them reproduced by the
orchestrator in its own throwaway database before anything was written, and every one was confirmed; none
was refuted. The two lenses converged on the flagged-host carve-out from opposite directions.

The blocking finding, reproduced: WRM-11's chain tables, as written, break the WORM chain after the
first append. The tail read the chained writer needs runs through a definer function as the tables'
owner, and `FORCE` binds the owner (the review's own O0b), so with no owner-scoped read policy the tail
read returns nothing, every append computes `seq` 1, and the second append to a chain collides at `23505`
and fails the writer closed. It is the defect this design exists to catch, planted by the review itself
when it wrote "a definer function of the same shape" without seeing that `FORCE` blinds it. The fix is an
owner-scoped `FOR SELECT` policy the renderer emits for `IMMUTABLE_TABLES` members, so the tail read sees
the chain while the runtime role still reads only its own tenant; observed as A10 and A11 of the engine
run, with the owner read removed as mutant M17.

The important findings, and what changed. ISO-15's boot read was a denylist that missed the predefined
roles which reach the operating system, `pg_execute_server_program`, `pg_read_server_files` and
`pg_write_server_files`, which grant command execution and server-file access as the database's OS
account with no role attribute and no table privilege the read named; reproduced by granting the first
and running `COPY ... FROM PROGRAM` while the read stayed clean, now the read names membership in the
three and the guarantee is reframed as a closed enumeration of the privileged attributes and
predefined-role memberships, K12 of the run. The flagged-host carve-out WRM-11 introduced in round 2 was
found, by both lenses, to leave the audit trail with no integrity while claiming the triggers as its
guard: on that host the owner is request code and disables the triggers, rewrites history and restores
the posture while WRM-05 reads enabled, so WRM-11 now says the trail has no guarantee there, the doctor
line reads `no guard`, and decision 13's reason, that the distinction had no behaviour behind it, is
corrected, since a non-owner runtime role is refused every tamper and an owner is not. SCP-05's migration
now revokes the ledger explicitly from `PUBLIC` and the runtime role rather than assuming an end state,
because `ALTER DEFAULT PRIVILEGES` can leave the runtime role holding `INSERT`, which opens a session. The
`chain_key` fill of WRM-10 was found to change no row under `FORCE` and fail its `SET NOT NULL`, so the
fill migration turns `FORCE` off and disables the triggers around itself, and row deletion is named as
unsupported on the chain tables. The premise of decision 9, that request and job code cannot act as the
owner, was unmet because the provisioning connection is an in-app Lucid connection the old tree opens from
request code, so it is now registered only in the `console` environment and a serving boot that carries it
is refused. And ISO-15 and the ledger owner were placed so that a default host's ledger is born owned by
the runtime role and every upgraded host is refused at wave 4, so wave 3 gains a `pg_has_role` read that
keeps the provisioning role disjoint from the serving roles.

The minor finding: the wave-3 per-statement session check named no function that wave 3 creates, so
SCP-05's wave-3 migration now creates the is-open definer function beside open and close.

The three round-2 decisions the assigned lens tried and could not break, recorded as holding: the
exclusive unions of `platformRead` and the session source, which refuse a declaration or source carrying
both shapes across twelve spellings and admit the legitimate ones; revocation by the owner's command,
whose only real gap was the provisioning-connection premise above, now closed; and the chain tables'
`FOR SELECT` tenant policy, which costs no old-tree writer a write, since crypto only appends and no
package updates or deletes either table.

After round 3 the engine run has 107 assertions, seventeen planted mutants, three single-layer controls
and three detection checks, and the type probes are unchanged at 38 directive claims, 2 controls and seven
verifier mutants. This was the closing round: its findings are applied, no decision was reversed, and no
further panel sits over the result.
