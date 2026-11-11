# PLAN 2026-11-11: executing the AI satellite as a DAG, across branches and agents

**This is an orchestration plan, not a design document.** It adds no invariant, changes no
invariant body and settles no open decision. It answers one question: given the bundle's own
ordering, what can run at the same time, on what branch, judged by which gates, and by which model.
Everything it asserts about the tree was measured on 2026-11-11 at `e912ccf`, and the measurements
are printed beside the claims so a reader can refute them cheaply.

## 1. The headline: ten of the thirteen rails are behind two edits in sol

`19-execution.md` section 1 carries five orderings that are "not preferences". **Two of them have
their first step in sol rather than in the AI, and neither has landed.** That is the single most
important fact for anybody about to fan out work.

| Ordering | Its first step | Where it lives | Measured state |
|---|---|---|---|
| 1, the quota reservation predicate | "Represent the inert form first" | sol `/metering`, MTR-01 to MTR-07 | `packages/sol/etc/sol.metering.api.md` declares ONE symbol, `QuotaExceededException`. The union, the parser, the rail interface and the three outcome vocabularies are wave 7's and absent |
| 4, the stream byte ceiling | `opts.maxBytes` on core's `safeFetch` | sol `/egress`, `SafeFetchOptions` | The interface declares nine fields, `allowedOrigins`, `allowLoopback`, `body`, `headers`, `method`, `signal`, `streaming`, `timeoutMs` and `trustedHost`. There is no `maxBytes` |

Those two sit under D5 and D1, and the nineteen cross-rail rows of `FIXORDER.md` carry them
outward: D1 blocks D2 and D3, D3 blocks D7, D11 and D12, D5 blocks D9, D10 and D13. **So ten of the
thirteen rails are downstream of two edits nobody has made.** Starting a rail agent on any of them
today produces exactly what its own ordering row predicts, which for ordering 4 is phrased in the
bundle as worse than doing nothing, because the obvious regression spec passes while the bytes are
still resident.

**One earlier reading is corrected here.** It was recorded that `/egress` already publishes
`isLoopbackUrl`, so the AI's egress rail does not wait on sol's wave 9. That is true of D1-I2's
re-point, which is unblocked, and false of D1-I1's byte ceiling, which is the half the ordering is
about. The rail is half open, and the open half is not the half that gates D2 and D3.

## 2. The three phases, and why only the third is a DAG

### Phase A: the carry. One agent, no parallelism, and the reason is not caution

`design/ai-rebuild` was written while `packages/ai` lived in the monorepo sol replaces. Its wave 1,
"the move", is the four pure-rename commits that restructure the package INTERNALLY into eighteen
rail-shaped modules. **The cross-repo carry is a layer the bundle does not model at all**, and it
has to happen first, because every node after it anchors to paths that do not yet exist here.

The bundle itself proves why this cannot be split across branches. Wave 1's own acceptance condition
is that the mutant corpus is re-anchored IN the commits that move the files, not after them, because
"between the two the corpus is inert while still reporting itself as a corpus". A carry split across
four branches has that property four times over, against a corpus that is the rebuild's whole work
list.

Measured scale, on the frozen tree at `e861abd`:

- **481 TypeScript files**: 165 under `src/`, 314 under `tests/`, 2 at the package root and
  `providers/`.
- **249 import sites over 12 distinct sol specifiers.**
- **96 of those 249 sites name an entry sol does not have**, which is the measurement that decides
  the shape of the re-point. It is an entry rewrite and not a package rename:

| Specifier the AI imports | Sites | Where it goes |
|---|---|---|
| `/services` | 68 | Split per symbol across `/observability`, `/metering`, `/audit`, `/isolation` and `/sdk`, by `CROSSWALK.md` |
| `/safe` | 16 | `/egress` |
| `/config` | 5 | `.`, which is where `getConfig` is published |
| `/internal` | 4 | `/sdk`, and the entry itself is DELETED by `03-abi.md` |
| `/signals` | 3 | `/egress`, where `composeSignals` and `onRequestDisconnect` are published |

The remaining 153 sites name `/types`, `.`, `/sdk`, `/exceptions`, `/events`, `/health` and
`/plugin`, all of which exist.

- **Of the 77 `CROSSWALK.md` rows naming `ai` (421 sites): 67 rows and 382 sites are already
  published by their destination entry; 3 rows and 11 sites are wave 6's renames, where the
  generated crosswalk still carries the frozen spelling (`CircuitBreakerService` is now `breaker`,
  `TenantQueueService` is `queue`, `TelemetryService` is `tracer`); and 1 row and 6 sites are
  genuinely absent, `QuotaReservation`.** So the carry's re-point is unblocked except for six
  type-only sites, which are ordering 1 again.
- **Six files carry a NUL byte** (`src/constants.ts`, `src/services/ai_audit_anomaly_watcher.ts` and
  four security specs), so a census that greps them plainly reads zero lines while `grep -c` still
  answers. Read them by AST or with `grep -a`.

### Phase B: the two sol roots. Two branches, genuinely independent of each other

| Node | Subject | Touches | May run beside B2/B1 |
|---|---|---|---|
| **B1** | sol `/metering`: MTR-01 the union, MTR-02 the parser, MTR-03, MTR-06 and MTR-07 the three outcome vocabularies, MTR-04 the rail interface, MTR-05 the posture | `src/metering/`, `etc/sol.metering.api.md`, and the quotas satellite's `contract-debt.json`, which goes RED the moment MTR-01 lands and is the signal to delete the local declaration | Yes |
| **B2** | `maxBytes` on `SafeFetchOptions` and the buffered path's cap | `src/egress/`, `etc/sol.egress.api.md` | Yes |

They touch different entries, different goldens and different source directories, so they conflict
only in the single-writer files of section 4. B1 has an internal ordering the metering document
declares irreversible and a branch may not reorder: MTR-01 before MTR-02, because the parser parses
into the union, and MTR-01 with MTR-03 in the same change.

**B1 is also the node that retires the debt this repository took on 2026-11-11.** The quotas
satellite declares `QuotaReservation` against `02-boundary.md`, and
`check-satellite-contract-debt.mjs` admits that row only while sol's golden does not declare the
name. B1 turning that guard red is the mechanism working, not a regression, and B1 is not done until
the local declaration is deleted and its readers re-pointed.

### Phase C: the rails. This is the DAG

Topologically layered from the 19 CROSS rows of `FIXORDER.md`. **The layer says only which rails may
be in flight at once; inside a rail the wave order of `19-execution.md` stays authoritative.**

| Layer | Rails | Locations | Waits on |
|---|---|---|---|
| **L1** | D1 egress (29), D4 tools and HITL (14), D5 cost and quota (13), D6 audit chain (10) | 66 | D1 on B2, D5 on B1. D4 and D6 on nothing but Phase A |
| **L2** | D8 companion (12), D9 async and idempotency (9), D13 chat and retrieval (12) | 33 | D8 on D6-I7, D9 on D5-I1, D13 on D5-I3, D5-I9 and D6-I5 |
| **L3** | D2 carrier (19), D3 extraction (18), D10 config and boot (14) | 51 | D2 on D1-I1 and D8-I6, D3 on D1's ceiling and D9-I1, D10 on D5-I3, D5-I6 and a repaired D8-I1 |
| **L4** | D7 compliance and erasure (16), D11 images (6), D12 conformance and guards (11) | 33 | D7 on D9's store and D3-I1, D11 on D4-I5 and D3-I2, D12 on D3-I2 and D3-I7 |

**The widest layer is four, so four concurrent branches is the ceiling the dependencies allow, not
thirteen.** Anybody fanning out more is either running nodes whose prerequisites have not landed or
splitting one rail, and a rail split across branches reintroduces the inert-corpus window wave 1
names.

**This layering is deliberately conservative, and the cost is written down.** The 19 cross edges are
at INVARIANT granularity (`D5-I3`, `D1-I1`, `D8-I6`), not rail granularity, so a rail whose single
blocking invariant has already landed can start before the rest of its predecessor rail is finished.
Scheduling at that granularity buys real width, and `FIXORDER.md` names the exact invariant in every
row. It is not done here because it needs a reader who has the landed state in front of them, and a
plan that guesses it would be a plan that schedules work behind prerequisites it only assumed.

**Ordering 5 is the one that cannot be undone and it lands inside L4.** D7's erasure rail: repairing
the idempotency store is what turns the auto-purge gate fail-closed for the first time, and a Redis
blip during a tenant deletion then abandons two PostgreSQL deletes. Its failure mode is permanent,
unrecoverable retention of tool output in a shared schema. **That node is not a candidate for
parallel execution at all**, whatever the layer says: it runs alone, and it runs with the orchestrator
reading it.

## 3. Which model runs which node, and Fable runs nothing

The rule is the user's standing one: Sonnet for the mechanical, Haiku for narrow subagents, Opus for
the judgement, every switch announced, and **Fable excluded by instruction of 2026-11-11**. Never
pass `model: 'fable'` to the Agent tool and never select `claude-fable-5-1`.

| Model | Nodes it owns | Why this model and not the cheaper one |
|---|---|---|
| **Opus** (`claude-opus-5-5`, or Opus 5) | The orchestrator. B1's seven invariants. Every one of the five irreversible orderings. D7 in full. Any judgement about whether a surviving mutant accuses the witness, the fix or redundant code. Every record or ledger row that argues a decision. The single-writer files of section 4 | These are the nodes where a wrong call ships a worse system than the one being repaired, which is the bundle's own test for what may not be rushed. Three of this session's own findings were reversals of a plausible first reading, and each cost a measurement to catch |
| **Sonnet** (`claude-sonnet-5-5`) | Phase A's byte-identical carry. The 96 specifier re-points. The module move's literal rewrites, which `02-module-map.md` section 5 counts at 943 `src/<dir>/` occurrences. Golden regeneration. Formatting. Running a cadence and reporting its counts. The repetitive half of a spec file once its oracle is decided | High-volume, low-judgement, verifiable by a gate rather than by an argument. Each of these has a mechanical oracle: `check-rename-only.mjs`, a golden diff, tsc, or a count held against a floor |
| **Haiku** (`claude-haiku-5-5`) | Read-only sweeps whose answer is a list: which files import a specifier, whether a symbol appears in a golden, which rows of a ledger name a wave, census counts | The cost of a wrong answer is one re-run, and the answer is checkable by the agent that asked for it. Give these a file list and a question, never a decision |
| **Fable** | Nothing | Excluded by instruction |

**A node is never given a model one step cheaper than its judgement.** The failure this guards
against is already in this repository's history: the round of 2026-11-05 found five defects that the
repair pass of the day before had created, and the pass of 2026-11-06 got five of its own fixes or
witnesses wrong. Those are not volume errors.

## 4. The conflict surface, which is six files and not the code

Four concurrent branches do not collide in `packages/ai/src`. They collide in the files every node
wants to append a row to, and this is the practical reason a fan-out needs an owner:

- `scripts/guards.register.mjs`, one row per new or flipped guard.
- `packages/sol/wave-edits.json`, one row per edit to a carried body.
- `design/sol-build/anchor-debt.json`, the anchor ledger.
- `knip.json`, the root `package.json` and `.github/workflows/publish.yml`.

**The orchestrator owns all six.** A rail branch writes its code, its specs and its own package-local
ledgers, and hands the orchestrator the rows it needs appended. The alternative, four branches each
editing `guards.register.mjs`, is a guaranteed conflict in the one file whose corruption makes
`npm run check` report on a register nobody wrote.

Three shared commands are single-writer for the same reason, and two of them are destructive:

- **`--accept-review` and `--record` accept EVERY pending review, not the caller's**, so two agents
  running them concurrently erase each other's signals. One agent, never concurrently.
- **`check-api-report.mjs --update` writes goldens.** It writes nothing unless the whole run is
  clean, which is the good half, but two concurrent `--update` runs over one tree are two writers.
- **A mutant campaign rewrites sources and the build.** Never two at once, never while another agent
  edits the tree, and never behind a `timeout`, which leaves mutants alive while everything reads
  green.
- **`npm install` at the root mutates the shared lockfile**, which `check-lockfile-workspaces.mjs`
  then holds against the workspace globs.

## 5. Worktrees, branches and the trap that voids a whole round

**No worktree goes under `C:\Users\abdou`, and that includes the session scratchpad.**
`C:\Users\abdou\node_modules\node\bin\node.exe` exists and is v24.1.0; Node resolution walks up the
directory tree, so npm puts that shim on the PATH ahead of nvm's, and because 33 guards test
`import.meta.main`, which begins to exist in 24.2.0, **`npm run check` exits 2 having examined
nothing** while `node --version` in the same shell says v24.15.0. The round of 2026-11-04 was run
with four worktrees in the scratchpad and every lens that ran `npm run check` read that. Worktrees go
in `C:\lasagna-ai\<node>`, beside the convention `C:\lasagna-round` already set.

Ask the failing process for its own binary before believing anything:
`npm exec -- node -e "console.log(process.execPath, process.version)"`.

When removing a worktree, unlink any junction BEFORE deleting the tree, or a recursive delete that
follows the junction takes the real `node_modules` with it.

Branches are local and nothing is pushed: this repository has no remote and the standing rule is
that nothing goes out without the user's word. One branch per node, named `ai/<rail>-<subject>`, for
example `ai/d1-wire`, `ai/d5-cost`, and `sol/metering-contract` and `sol/egress-maxbytes` for Phase
B. A node merges to `master` only with its full cadence green, and the orchestrator does the merge
so the six files of section 4 have one writer.

**Before starting, and before merging, run `ListAgents` and `git log --oneline -5`.** Other sessions
work on this repository: on 2026-09-29 two sessions did the same two steps in parallel.

## 6. The gate contract every node passes before it merges

Non-negotiable order and exact commands, because two of these have cost a run:

1. `npm run build:all` **before** `npm run check`, or `check-api-report.mjs` is red over
   declarations it judges from a stale build.
2. `npm run typecheck`, `npm run lint`, `npm run knip:deps`.
3. `npm test` for sol: the floor is **five failures over 736** and the five are named. Count runs
   with `grep "sol test harness"`, read names with `grep "sol failing test"`, and put the `2>&1`
   INSIDE the command, because the tally goes to stderr.
4. `npm run test:satellites`: metrics 11, compliance 14, quotas 28.
5. `npm run check`: **35 guards, one red by declared debt.** Read the COUNT a guard prints before
   believing its green; a gate can pass over zero subjects, which happened on 2026-11-11 over 399
   files.
6. `npm run gate -- <package>`.
7. The 18 design gates, each run unpiped. **Never pipe a gate and read `$?`**, which once reported 0
   over a generator that was refusing.
8. `node scripts/check-carried-diff.mjs --corpus 'C:\multitenancy-package'` **with the quotes**, or
   bash eats the backslash and the gate refuses with exit 2.
9. The node's own mutant campaign, with a NULL ARM. A null arm that dies accuses the witness of
   over-specifying; a mutant that survives has three causes and the third is that the code is
   redundant.

## 7. What this plan does not do

- **It launches no agent and starts no node.** Phase A is executable today; Phase C's L1 is not,
  for the reason in section 1.
- It schedules at RAIL granularity, not at the invariant granularity the 112 constraints support, and
  section 2 says what that costs.
- It does not re-derive the bundle's wave order, which stays authoritative inside a rail.
- It does not model the AI's own 183 locations, 5 of them critical, beyond their rail totals. Those
  live in `round1-locations.json`, gated by `build-coverage.mjs`, and the carry must preserve their
  file paths or the corpus they anchor stops resolving.
- **No round has been sat on this plan**, which a plan does not owe, and no invariant body moved. The
  round-and-record loop is closed by the decision of 2026-11-07.
