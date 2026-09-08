# D6-audit-chain (final)

## Headline

The diagnosis is unchanged and I am not re-arguing it; what changed is that five of
seven mechanisms were convention wearing a type's clothes, and the reviewer was right
about every one. The biggest single change is D6-I2: `AiAuditAnchorEvidence` was a plain
structural interface, so the fold at `ai_audit_writer.ts:511-546` could mint its own
anchor out of `prevSeq`/`prevChecksum` and restore the exact false green — the R10 shape
my own analysis warned about. It is now a brand minted in one module from the checkpoint
tables, the verdict is produced only by a reconciliation over the ANCHOR SET'S KEYS (which
is what finally covers the wiped-tenant sweep), and `verify` is renamed so all twelve call
sites must be revisited. The verdict fold also moved out of the writer class into a free
function that holds no database client, which is what makes D6-I3's unbounded SELECT a
compile error rather than a grep. Three guards were deleted outright and rebuilt because
they were inert as specified: a ban pattern matching no SQL string in the tree, a key-set
comparison that proves a key is read but not that it is truncated, and a type-member
existence check. Two things the reviewer filed as missing work are now invariants of their
own (D6-I8, the above-head fingerprint), and one is folded into D6-I2
(`config.ai.audit.verify.schedule`, the fifth dead consumption path).

## Findings ledger

| # | Reviewer finding (short) | Accepted / Rebutted | What changed, or the evidence that refutes it |
|---|---|---|---|
| 1 | D6-I1's named guard bans `request.body(`, which has legitimate parsed call sites, so it ships with an allowlist | **Accepted** | Confirmed: 7 sites (`ai_chat_controller.ts:357`, `ai_companion_controller.ts:218,605`, `ai_embed_controller.ts:136`, `ai_extract_controller.ts:421`, `ai_feedback_controller.ts:68`, `ai_retrieve_controller.ts:74`). The `request.body(` clause is **deleted**. The scan now bans `ctx.request.input(` only — 9 hits, all in `ai_audit_controller.ts`, all of which move into `gateway/audit_query.ts`, so the post-change count outside that file is **zero with no allowlist**. `request.param(`/`request.header(` are declared out of scope in the guard's own header, with the reason (they return a typed single value, not qs's four-shape union). |
| 2 | "Those three are the ONLY `ctx.request.input(` sites … so the parser is the whole surface" mistakes the request for the surface | **Accepted** | The surface is `AiAuditQueryFilter`. Confirmed two more unparsed producers: `commands/ai_audit_export.ts:92-93` and `commands/ai_audit_archive.ts:112-113`, both `@flags.string` bound straight into `#filterClauses`. D6-I1 now names them as required call sites of `parseIsoInstant`, and its Location note says so. |
| 3 | The cheapest way to silence the brand's compile error is `as IsoInstant`, and this repo has no cast guard (`rowFromDb` casts freely) | **Accepted** | Verified: no cast/brand guard in `scripts/`. New `scripts/check-ai-invariant-16.mjs` (brand integrity) bans `as <AuditBrand>` and `as unknown as` naming any audit brand anywhere in `packages/ai`, except lines carrying `// brand-readback-ok: <≥20 chars of reason>` — which is exactly the one legitimate case (`rowFromDb` re-minting from a DB row). This guard is shared by D6-I1, D6-I2, D6-I5 and D6-I7. |
| 4 | D6-I1's second mutant ("widen `from` back to `string`") does not make the named spec go red — the brand's mutant is "does it compile" | **Accepted** | Replaced. The brand's mutant is now stated as a **compile mutant** (`{ from: ctx.request.input('from') }` must fail `npm run gate -- ai`), and the behavioural mutant is a different edit: make `parseIsoInstant` accept any non-empty string, which makes the new `?from=2026-13-45` case go red. |
| 5 | **D6-I2 is not compile-error strong**: `AiAuditAnchorEvidence` is structural, so the fold can synthesize `{ tenantId: prevTenant!, seq: prevSeq, checksum: prevChecksum!, source: 'retention' }` and typecheck | **Accepted — the fatal one** | Verified against `ai_audit_writer.ts:511-513,545-546`: those three locals are in scope at the `return` on :549. Re-mechanised: `AnchorSet` and `AnchorReconciliation` are branded with module-private `unique symbol`s, minted only in a new `services/audit_anchor.ts` (`loadAnchorSet` reads the two checkpoint tables; `reconcile` is the sole producer of the `intact` arm). The verdict fold moved to `services/audit_chain_verify.ts` as a free function that imports neither minter and holds no client. Backed by the cast guard in row 3, which is what makes "sole constructor" real rather than polite. |
| 6 | D6-I2's `@architecture/boundaries` guard ("the success member carries `anchor`") is an existence check on a type member and stays green against the synthesized anchor | **Accepted** | Guard deleted, not reworded. Replaced by two things presence cannot satisfy: the cast guard (row 3), and a behavioural spec whose fake `AnchorSet` is minted from a fake checkpoint table, so a synthesized anchor is not obtainable inside the spec either. |
| 7 | D6-I2 does not cover the whole-tenant wipe during an all-tenants sweep: a singular `anchor` cannot certify N tenants, and the fold never visits a tenant with zero rows | **Accepted** | This was the real hole. `reconcile` now iterates the **anchor set's keys**, not the walked tenants: an anchored tenant the walk never reached, or reached below its anchor, is `broken / reason: 'missing_head'`. Its own mutant (positive B) drives two tenants with one wiped entirely. |
| 8 | `source: 'retention' \| 'replication'` collides with open decision 1 (a verify-written checkpoint is a third source) | **Accepted** | The union becomes the closed array `AI_ANCHOR_SOURCES = ['retention','replication','verify'] as const` with `'verify'` present from day one and unused until decision 1 is taken, and `Record<(typeof AI_ANCHOR_SOURCES)[number], …>` for the operator lines, so a fourth source is a compile error rather than a silent absorb. |
| 9 | D6-I3's absolute statement is false: `ai_audit_check.ts:71` (`to_regclass`) and `:145-155` (a `MAX(seq) … GROUP BY` aggregate) are chain reads a keyset pager cannot express | **Accepted** | Verified both, plus a **third the review did not name**: `ai_audit_reader.ts:385-392` (`readReplicationPositions`) has the identical aggregate shape and feeds the gauge. The invariant is restated from "one way to read" to a **closed vocabulary of read kinds** (`paged` / `aggregate` / `existence`), declared per site and shape-checked, so a new row-yielding read cannot be declared an aggregate. |
| 10 | D6-I3's ban pattern (`FROM ${…AI_AUDIT_TABLE…}` / literal `ai_audit_logs`) matches **no SQL string in the tree** | **Accepted** | Verified: `grep -rn "ai_audit_logs" packages/ai/src` → 6 hits, every one a docblock or comment. Every query interpolates a binding (`${this.#table}` at writer:506-508 and reader:212,247; `${auditTable}` at check:150-152). The guard now resolves BINDINGS first: it finds every identifier assigned from `qualifyBackofficeTable(…, AI_AUDIT_TABLE)` — including `this.#table` — and only then looks for `rawQuery` templates interpolating them. A file that imports `AI_AUDIT_TABLE` and yields no binding is a violation, not a skip. |
| 11 | D6-I3's `--self-test` would be built on a synthetic string that does not occur in the real file | **Accepted** | The self-test now carries the **verbatim** `verify` SELECT from `ai_audit_writer.ts:506-508` as its known-bad fixture and the verbatim `to_regclass` probe from `ai_audit_check.ts:71` as a known-good one, plus binding-resolution cases. A fixture copied from the file it guards is checkable by eye against that file. |
| 12 | D6-I4 proposes `0007_…` and `packages/ai/stubs/migrations/0007_create_ai_extraction_feedback_table.stub` already ships | **Accepted** | Verified by `ls`: ordinals 0001–0007 are all taken. The stub becomes **`0008_ai_audit_checkpoints_monotonic.stub`**. And because nothing guards ordinal uniqueness, D6-I4 adds that assertion to `scripts/check-migration-order.mjs`, which already reads that directory. |
| 13 | D6-I4's guard line is false: `check-satellite-migrations.mjs` audits `perTenantMigrations` tsconfig wiring, not stub ordinals | **Accepted** | Verified from the script's own header (lines 3-16: source dir / tsconfig `include` / `outDir` agreement). It never reads `stubs/migrations`. The claim is deleted; row 12 names the real script and the real addition. |
| 14 | D6-I4's fail posture is delivered by neither half: `WHERE EXCLUDED` filters the UPDATE silently, no trigger fires, `writeCheckpoint` returns `Promise<void>`, and the archive command prints "checkpoint advanced" regardless — a discarded return value | **Accepted** | Verified at `ai_audit_reader.ts:299-309` and `commands/ai_audit_archive.ts:142-147` (`await reader.writeCheckpoint(...)` then an unconditional `checkpoint advanced to seq ${lastSeq}`). Re-mechanised so the reporting is compile-forced: `planCheckpointAdvance(current, candidate)` returns a closed union (`advance` / `noop` / `rewind`), the advance VALUE is a field of the `advance` member only, and the archive command's operator line comes from `Record<(typeof CHECKPOINT_PLAN_KINDS)[number], (p) => string>`. A new kind, or a kind with no line, does not compile. |
| 15 | D6-I4's unit mutant is a SQL-substring existence check that `WHERE EXCLUDED.last_seq > 0` would satisfy | **Accepted** | Deleted. The unit half is now a pure-function test of `planCheckpointAdvance` (real inputs, real verdicts, no SQL text asserted), and the SQL/DDL half is carried entirely by the real-PG integration spec. The reviewer is also right that `security_ai_audit_reader.spec.ts:218-232` is that same inert shape today. |
| 16 | D6-I5: re-typing `canonicalAuditFields` forces `rowFromDb` to become a second minter, and normalizing a read-back row would mask the very divergence the invariant exists to catch | **Accepted, and it changed the whole mechanism** | Verified: `verify` calls `auditChecksum(rowFromDb(dbRow), seq, storedPrev)` at `ai_audit_writer.ts:541`. The brand moved off the ROW and onto the BOUND VALUE. `entryColumns` returns `Record<(typeof AI_AUDIT_COLUMNS)[number], AuditBind>` and `CANONICAL_FIELD_SETS` entries return `readonly AuditBind[]`, both fed by the same five minters. `AiAuditRow`, `rowFromDb`, `auditChecksum` and `canonicalAuditFields` keep their exact signatures. |
| 17 | D6-I5: `entry as NormalizedAuditRow` compiles and this repo has no cast guard | **Accepted** | Same fix as row 3 — `check-ai-invariant-16.mjs` covers `AuditBind` alongside the other audit brands. |
| 18 | D6-I5's boundary guard is a key-set comparison: add a 27th numeric column, spread it through untouched, and the guard is green while the column binds raw | **Accepted** | The key-set spec is deleted. The `Record<…, AuditBind>` VALUE type is the replacement: a 27th column cannot be added to `entryColumns` at all without passing through a minter, because a bare `number \| null` is not assignable to `AuditBind`. The growth case is closed by the compiler instead of by a scan, and it has its own mutant (D6-I5 positive D). |
| 19 | D6-I5 understates the in-tree churn: "ten spec files and `tests/helpers/real_audit_pg.ts:277` call `auditChecksum` with hand-built rows and would all stop compiling" | **Rebutted on the count; and the re-mechanisation dissolves the substance** | `grep -rln auditChecksum packages/ai/tests` returns **nine files, not eleven**: `behavior_ai_audit_field_versions`, `behavior_ai_audit_verify`, `behavior_ai_audit_writer_appends`, `security_ai_audit_chain_checksum`, `security_ai_audit_export_rewalk`, `security_ai_policy_audit_digest`, `security_audit_seam_tool_non_pii_fields`, `security_derivation_trace_value_free`, and `tests/helpers/real_audit_pg.ts` (40 call lines total). More importantly the objection is moot under row 16: `auditChecksum(row: AiAuditRow, seq, prev)` is untouched, so **zero** of those nine stop compiling. |
| 20 | D6-I6's mutant is unreal: the file's `runNow` double plus a synchronously-throwing `write()` means the throw escapes the `destinations.map` callback before `Promise.allSettled`, so the spec would observe `failed: 0` and one outer-catch emission | **Accepted** | Verified at `behavior_ai_audit_anchor_best_effort.spec.ts:10,26-28` against `ai_audit_writer.ts:620-627`: `run(() => Promise.resolve(dest.write(logEntry)), …)` with `run = fn => fn()` throws out of the map callback. The mutant is rewritten around `runLikeExtension`, a new async double pinned against `executeExtension`'s contract, and the sync-throw case is kept as a separate third mutant that must produce the outer-catch emission. |
| 21 | D6-I6's own fix trips the guard it extends: `check-no-silent-catch.mjs`'s `HANDLED` regex has no arm for `emitAiGuardEvent(` | **Accepted** | Verified against the literal at `scripts/check-no-silent-catch.mjs:44-45` (`\blogger\b\|console\.\|emitIsthmusEvent\(\|emitMetric\(\|warnMetrics\(\|\bthrow\b\|\?\.(?:error\|warn\|info\|critical\|fatal\|debug)\(`). Widening `HANDLED` and adding a self-test case is now step one of D6-I6's mechanism, and it has its own fix-order row. I also found a second prerequisite the review did not name: the script joins every scoped path against `CORE` (`join(CORE, rel)`), so it must become package-aware before an AI file can be listed at all. |
| 22 | D6-I6's doc half has no guard: `check-docs-code.mjs` typechecks ```ts fences and the claim at `ai.md:1505-1508` is prose | **Accepted** | Verified from the script's own header (lines 3-4). The prose is no longer the deliverable: the sentence is replaced by a statement of the posture that names the literal value of `AI_AUDIT_ANCHOR_MODE_DEFAULT`, and a docs-table pin requires that page to contain it. A drift back to "never affects the request" leaves the value unstated and the scan red. That is scan-enforced, and I say so rather than calling it a guard on the prose. |
| 23 | D6-I6 says "do not invent a second accounting shape" and then adds `timedOut`, which the kernel does not have | **Accepted in substance, rebutted in framing** | The kernel counts `{ failed, total }` (`packages/core/src/services/audit_log_service.ts:85-100`) — confirmed, and the internal inconsistency is real. But `timedOut` is not a new accounting shape: `executeExtension` rethrows a distinguishable `ExtensionTimeoutError` (`packages/core/src/services/extensions/execute_extension.ts:131-134`), which the reviewer verified itself, so the split is derivable from the same `allSettled` array. What changed is the claim: the invariant now says it **extends** the kernel's counting, and the Already-ships note is corrected. |
| 24 | D6-I7's "not callable" is really "not exported": `AiAuditRow.principalHash` is `readonly string \| null`, so any caller can compute a bare digest in its own file and hand it over | **Accepted** | Verified at `ai_audit_writer.ts:156` (the field), `:278` (hashed as `row.principalHash ?? null`) and `:688` (bound raw). `principalHash` becomes `PrincipalMac \| null` and `sourceHash` becomes `SourceMac \| null`, both branded and minted only by `auditPrincipalMac` / `auditSourceMac`. A bare `createHash(...).digest('hex')` is a `string` and no longer assignable. |
| 25 | D6-I7's reintroduction guard is scoped to one file; there are eleven `createHash('sha256')` sites in `packages/ai/src`, one already an unkeyed digest over an identifier (`services/companion_session.ts:545`) | **Accepted** | Verified: 11 sites across 10 files. The single-file spec is deleted. The brand (row 24) is the mechanism, since a digest computed anywhere cannot reach the row field. `companion_session.ts:545` is outside this domain's pack and is recorded in Known-uncaught with a `caughtBy: {kind:'none'}` entry rather than quietly absorbed into a rule I have not scoped. |
| 26 | **MISSED**: a fifth dead consumption path — `config.ai.audit.verify.schedule`, boot-validated through `fail()`, documented as emitting the critical guard, read by nothing | **Accepted** | Verified: declared at `define_config.ts:348-355`, validated at `validate_config.ts:2087-2098`, and `grep -rn "audit\.verify" packages/ai/src packages/ai/providers` returns only the validator's own five lines. `providers/ai_provider.ts` contains no scheduler wiring (its two `schedul` hits are comment prose). D6-I2 now consumes it, and its guard gains a clause that every leaf `validate_config.ts` refuses must have a non-validator reader. The headline's "four dead paths" was wrong; it is five. |
| 27 | **MISSED**: the above-head fingerprint (`audit_replication.ts:153`, `ai_audit_check.ts:154`) appears only as a fix-order precondition — no invariant, no mechanism, no guard, no mutant, no location row | **Accepted** | Half my own thesis was unassigned work. It is now **D6-I8**, with its own mechanism (a renamed symbol returning a closed union), its own guard, and its own positive and null mutants. |
| 28 | **MISSED**: fixing the `WHERE` clause is not enough — the derived table `h` is driven FROM the chain table, so a wiped tenant is dropped before the `WHERE` is evaluated and the check prints `ai_audit_replication_current` ("every tenant … is fully replicated off-site") | **Accepted, and extended** | Verified at `ai_audit_check.ts:148-155` and the `behind.length === 0` arm at `:174-186`. And the same shape sits at `ai_audit_reader.ts:385-392`, which the review did not name and which feeds the exported gauge — so it is three sites, not two. D6-I8 drives both queries from the replication checkpoint table. |
| 29 | **MISSED**: `constants.ts` and `ai_audit_anomaly_watcher.ts` contain literal NUL bytes, so GNU grep reports them as binary and any guard parsing `file:line:content` silently drops them — and `constants.ts` is where `AI_AUDIT_TABLE` is defined | **Accepted, independently verified** | `node -e "readFileSync(f).filter(x=>x===0).length"` → `src/constants.ts` **2**, `src/services/ai_audit_anomaly_watcher.ts` **2**, `src/services/ai_audit_writer.ts` **0**. Both new scripts and the `check-migration-order.mjs` addition are specified as `readFileSync` + `trackedFiles()` (the established `check-ai-invariant-*` idiom), and each carries a self-test case asserting it still matches inside a fixture containing a NUL byte, so a future rewrite to `grep`/`rg` output fails the self-test rather than going quietly blind. |
| 30 | Coverage-quality audit: four rows (`writer:475`, `writer:506`, `reader:306`, `writer:549`) are covered only nominally | **Accepted** | All four are re-mechanised above (rows 22; 9-11; 12-15; 5-7) and their Location-coverage notes are rewritten to say what is now actually forced and what is not. |
| 31 | "What I did not verify": no test suite, no `npm run check`, no build was run | **Accepted as a bound on both of us** | I also ran no suite and no build. Every claim here is read off the tree at `e861abd` with `packages/ai` clean, plus the greps and the one byte count quoted inline. Restated in the Honesty bound. |

## Invariants

### D6-I1: The only thing that turns a request into an `AiAuditQueryFilter` is one total parser, and a time bound is a branded value

- **Statement**: `AiAuditController.list` receives an `AiAuditQuery` from one total parser,
  `parseAuditQuery(ctx): AiAuditQuery` in a new `packages/ai/src/gateway/audit_query.ts` —
  total in the sense that every input shape maps to a typed value or a thrown
  `AIException('invalid_request')`, with no "returned undefined because I did not recognise
  the shape" arm. `narrow()` moves into that module and loses its `typeof raw !== 'string'`
  early return (`ai_audit_controller.ts:59`): a present non-string is refused with the same
  400 it already throws for an unrecognised value, and only `undefined` or the empty string
  means absent. `AiAuditQueryFilter.from`/`.to` are re-typed from `string` to `IsoInstant`,
  a branded string minted only by `parseIsoInstant`.
- **Altitude argument**: one parser and one brand replace five per-parameter fixes and close
  three of the pack's ten locations. The brand's reach is wider than the request: it also
  lands on `commands/ai_audit_export.ts:92-93` and `commands/ai_audit_archive.ts:112-113`,
  the two `@flags.string` producers of the same filter that the first design did not know
  existed — so the fix follows the TYPE rather than the entry point, which is exactly why
  the entry-point framing was wrong.
- **Mechanism** (**a branded / nominal type**, plus **a source scan in `npm run check`**):
  `IsoInstant = string & { readonly [ISO_INSTANT]: true }` with a module-private
  `unique symbol`; `parseIsoInstant` is the sole minter. The brand is what makes
  `{ from: ctx.request.input('from') }` and `{ from: this.from }` compile errors at all
  three producers. The scan is the `request.input` clause of
  `scripts/check-ai-invariant-15.mjs`: no `request.input(` anywhere in `packages/ai/src`
  outside `gateway/audit_query.ts`, **with no allowlist**, because after the move the count
  is zero. `request.body(` is deliberately NOT banned (7 legitimate sites, every one already
  feeding a `parse*Body` total parser) and `request.param(`/`request.header(` are out of
  scope, both with the reason in the script header. The `as IsoInstant` escape is closed by
  `scripts/check-ai-invariant-16.mjs`, shared with I2/I5/I7.
- **Why the pattern becomes inexpressible**: `?outcome[]=x` cannot be silently dropped,
  because the only path from a request to a filter runs through a function whose non-string
  arm throws — there is no `return undefined` left to reach. A raw date string cannot reach
  `occurred_at >= ?`, because the field's type is `IsoInstant`, the only minter is
  `parseIsoInstant`, and a cast to the brand fails `npm run check`. The residual is honest
  and narrow: a future controller could read the request through `request.body()` or
  `request.param()` and construct a filter, which the scan does not see; the brand still
  catches the `from`/`to` half of that, and nothing catches an `op` read that way.
- **Fail posture**: fail-closed on the request — a malformed filter is a 400, never a widened
  query. The file's own docblock (:44-53) already makes this argument for two of five
  parameters. The endpoint is admin-gated default-deny (`authorizeAuditRead`, :71-72), so
  refusing costs an authorized operator a retype and buys a count that means what it says.
- **Mutant test**:
  *Positive A (shape)*: plant `if (typeof raw !== 'string' || raw.length === 0) return undefined`
  back at the head of the narrower. Red: a new case in
  `tests/@guarantees/security/unit/security_ai_audit_controller_gate.spec.ts` —
  `a repeated ?outcome=a&outcome=b is a 400, never an unfiltered 200`, driving
  `fakeCtx({ outcome: ['completed','intent'] })` and asserting `calls.length === 0`. The
  existing case at :104-121 uses a STRING (`op: 'evil'`) and stays green with this planted,
  which is the inert guard this replaces.
  *Positive B (brand, compile)*: change `AiAuditQueryFilter.from` back to `string` and pass
  `ctx.request.input('from')` through. `npm run gate -- ai` must fail. If it passes, the
  brand is not load-bearing and the invariant is a convention.
  *Positive C (parser)*: make `parseIsoInstant` accept any non-empty string. Red:
  `an unparseable ?from is a 400 before any query`.
  *Positive D (guard)*: add `const x = ctx.request.input('op')` back to
  `ai_audit_controller.ts`. `check-ai-invariant-15 --self-test` and the check run go red.
  *Null mutant*: rename the local `raw` to `value` throughout `narrow`, reflow the `filter`
  object literal over more lines, and add the comment
  `// this used to call ctx.request.input('from') directly` above the parser. All four
  guards stay silent and the suite stays green.
- **Guard**: `scripts/check-ai-invariant-15.mjs` (the `request.input(` clause) and
  `scripts/check-ai-invariant-16.mjs` (the `as IsoInstant` clause), both wired into
  `scripts/check.mjs`, both `readFileSync`-based, both with `--self-test`.
- **Additive or breaking**: additive at HTTP (a previously-dropped shape becomes a 400).
  Breaking for a programmatic caller of `AiAuditReader.query({ from: '…' })` and for the two
  ace commands, which now call `parseIsoInstant`. That is what the brand buys and an
  optional field cannot: a `string` field can always be filled from an unparsed value.
- **Closes**: packages/ai/src/gateway/ai_audit_controller.ts:59,
  packages/ai/src/gateway/ai_audit_controller.ts:80,
  packages/ai/src/gateway/ai_audit_controller.ts:89

### D6-I2: The `intact` verdict is minted by a reconciliation against persisted anchors, and the fold that walks the rows cannot mint one

- **Statement**: `AiAuditVerifyResult` becomes a three-member discriminated union
  (`intact` / `unanchored` / `broken`). The `intact` member carries
  `reconciliation: AnchorReconciliation`, a **branded** value produced by exactly one
  function, `reconcile(anchors: AnchorSet, walk: WalkSummary)` in a new
  `packages/ai/src/services/audit_anchor.ts`. `AnchorSet` is itself branded and minted only
  by `loadAnchorSet(deps)`, which reads `ai_audit_checkpoints` and
  `ai_audit_replication_checkpoints`. `reconcile` iterates the ANCHOR SET'S KEYS: an
  anchored tenant the walk never reached, or reached below its anchor, is
  `broken / reason: 'missing_head'`. An empty anchor set is `unanchored`. Zero rows is never
  `intact`. `AiAuditWriter.verify` is **renamed** to a free function
  `verifyChain(pages, anchors)` in `services/audit_chain_verify.ts`, which receives no
  database client.
- **Altitude argument**: one type change plus one wiring change replaces four patches (#168,
  #182, #191, the anchor half of #183), makes the dead consumption paths live as a
  by-product, and — because `reconcile` walks the anchor keys rather than the rows — covers
  the wiped-tenant case in an all-tenants sweep, which no per-row fold can reach. It also
  consumes the **fifth** dead path: `config.ai.audit.verify.schedule` becomes the provider's
  registration of the scheduled verify, which is the caller `reportScheduledVerify`'s
  docblock was written for.
- **Mechanism** (**a sole constructor plus a source scan**, over **a branded type**, plus
  **`Record<(typeof CLOSED_ARRAY)[number], V>`** at the command): `declare const ANCHORED:
  unique symbol` and `declare const RECONCILED: unique symbol` are module-private to
  `services/audit_anchor.ts`; `AnchorSet` and `AnchorReconciliation` are exported types with
  `loadAnchorSet` and `reconcile` as sole minters. `services/audit_chain_verify.ts` exports
  `verifyChain(pages: ChainPageSource, anchors: AnchorSet): Promise<AiAuditVerifyResult>`,
  imports no db type and no minter, so it can neither forge a brand nor issue SQL.
  `scripts/check-ai-invariant-16.mjs` bans `as AnchorSet` / `as AnchorReconciliation` /
  `as unknown as` naming them, outside `audit_anchor.ts` — this is the precedent pair
  `aiMessage()` + `check-ai-invariant-14.mjs`, applied to a verdict.
  `commands/ai_audit_verify.ts` reports through
  `Record<(typeof AI_AUDIT_VERDICTS)[number], { exitCode: 0 | 1; line: (r) => string }>` over
  `AI_AUDIT_VERDICTS = ['intact','unanchored','broken'] as const`. There is deliberately no
  `switch`, because a `switch` with a `default:` arm absorbs a new member instead of failing
  — `model_router.ts:772` is the in-tree example of that trap.
  `AI_ANCHOR_SOURCES = ['retention','replication','verify'] as const` from day one.
  `reportScheduledVerify`'s `if (result.ok || !result.break) return`
  (`ai_audit_anomaly_watcher.ts:163`) is rewritten onto the verdict in the same change.
- **Why the pattern becomes inexpressible**: `return { ok: true, checked }` at
  `ai_audit_writer.ts:549` stops compiling. Producing the `intact` member requires an
  `AnchorReconciliation`, whose only producer takes an `AnchorSet`, whose only producer reads
  the checkpoint tables — and the fold lives in a module that can construct neither and holds
  no client to read them from. The self-synthesized
  `{ tenantId: prevTenant!, seq: prevSeq, checksum: prevChecksum! }` the review demonstrated
  is not assignable to a branded type, and the cast that would make it assignable fails
  `npm run check`. This is a compile-error mechanism for the empty set, the truncated tail
  and the wiped tenant. It is NOT a mechanism against a deployment that has never archived or
  replicated: there the honest answer is `unanchored`, which is what the type now forces the
  code to say instead of `ok: true`.
- **Fail posture**: `broken` is unconditionally fail-closed (exit 1,
  `guard.ai_audit_chain_broken` emitted) — an anchor exists and the chain does not reach it,
  which has no benign reading. `unanchored` is fail-open by default (exit 0) with a distinct
  human line, a distinct JSON `verdict` and a `guard.ai_audit_unanchored` signal; a
  boot-validated `config.ai.audit.requireAnchoredVerify` (default `false`) makes it exit 1.
  Making `unanchored` exit 1 by default would fire the documented nightly
  `verify --json || alert` on every deployment that has wired neither archive nor
  replication, which is most of them, and an alert that fires every night is an alert an
  operator turns off — trading a false green for a false red loses the control either way.
  Per the house rule on relaxed fail-closed defaults, the relaxed arm carries the paired
  config acknowledgement and is reported by the existing `ai_audit` doctor check.
- **Mutant test**:
  *Positive A (tail truncation)*: fake rows for tenant T up to seq 40, fake checkpoint row at
  `{ seq: 100, checksum }`. New
  `tests/@guarantees/security/unit/security_ai_audit_verify_anchored.spec.ts` must report
  `{ verdict: 'broken', break: { tenantId: 'T', seq: 100, reason: 'missing_head' } }` and
  `tenant:ai:audit:verify` must exit 1.
  *Positive B (wiped tenant in a sweep)*: two anchored tenants, one contributing zero rows.
  Same verdict for the absent one. Asserted separately from A because it is the case a
  row-fold cannot reach and the case the first design missed.
  *Positive C (empty everything)*: zero rows with one anchor → `broken`. Zero rows with zero
  anchors → `unanchored`, exit 0, `guard.ai_audit_unanchored` emitted.
  *Positive D (brand, compile — the one the review demands)*: inside
  `audit_chain_verify.ts`, plant
  `return { verdict: 'intact', ok: true, checked, reconciliation: { tenantId: prevTenant!, seq: prevSeq, checksum: prevChecksum!, source: 'retention' } }`.
  `npm run gate -- ai` must fail. Then plant it again with `as AnchorReconciliation`:
  `check-ai-invariant-16 --self-test` and the check run must fail. If either passes, the
  whole invariant is a convention and must not ship.
  *Positive E (schedule)*: delete the provider's registration of
  `config.ai.audit.verify.schedule`. `check-ai-invariant-15`'s validated-leaf clause goes red
  (a leaf `validate_config.ts` refuses with no non-validator reader).
  Today `tests/@guarantees/behavior/unit/behavior_ai_audit_verify.spec.ts` has no case for A,
  B or C — its nine cases are five interior tampers (:51-93) and four seeded walks (:96-141)
  — so it stays fully green with every one of them planted.
  *Null mutant*: rename `prevTenant` to `currentTenant` throughout the fold, add
  `// an anchor is not an AnchorReconciliation` above the return, and reflow the verdict
  literal across three lines. Guards silent, suite green.
- **Guard**: the four-step guard act for `guard.ai_audit_unanchored` (`AI_GUARD_REGISTRY`
  literal, literal `emitAiGuardEvent` at the emission site, a recipe in
  `security_ai_guard_emission_matrix.spec.ts`, `no_silent_ai_guard.spec.ts` stays green);
  `scripts/check-ai-invariant-16.mjs`; the `Record` over `AI_AUDIT_VERDICTS`;
  `check-ai-invariant-15`'s validated-leaf clause. `guard.ai_audit_chain_broken` is NOT
  re-registered — it exists at `isthmus/ai_guard_registry.ts:795-810`, severity critical,
  with no production caller, and this invariant is what gives it one.
- **Additive or breaking**: breaking on the result type and on the command's exit code in the
  `broken` case, which is the point. The rename breaks all twelve call sites (two production,
  ten in specs) deliberately: an additive `anchor?: …` optional field leaves
  `{ ok: true, checked }` constructible, which is the exact line the defect lives on.
- **Closes**: packages/ai/src/services/ai_audit_writer.ts:549

### D6-I3: The chain has three declared read kinds, and the fold that verifies it holds no database client

- **Statement**: every `rawQuery` in `packages/ai/src` whose SQL names the chain table
  declares its kind — `paged`, `aggregate` or `existence` — and the declaration is
  shape-checked. `paged` reads exist only in a new `services/audit_chain_read.ts`, which
  exports one keyset generator `chainPages(client, table, filter, batchSize)` at
  `DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE`; `AiAuditReader.exportStream` (:227-258, already a
  correct pager) and `.query` delegate to it. `aggregate` and `existence` are the three reads
  that exist and must not be paged: `ai_audit_check.ts:71` (`to_regclass`),
  `ai_audit_check.ts:145-155` and `ai_audit_reader.ts:385-392` (both `MAX(seq) … GROUP BY`).
  `verifyChain` folds over a `ChainPageSource` and never holds more than one page.
- **Altitude argument**: replaces "add a LIMIT to verify" — which bounds one of the three
  commands that reach it (`ai_audit_verify.ts:37`, `ai_audit_archive.ts:83`,
  `ai_compliance_service.ts:436`) and leaves the next unbounded reader free to be written —
  with a classification every chain read must pass. The row-yielding half is
  extract-and-reuse of a pager that already ships, not new code.
- **Mechanism** (**a field required at construction**, plus **a source scan in
  `npm run check`**): the compile-forced half is that `verifyChain(pages, anchors)` is a free
  function in `services/audit_chain_verify.ts` taking a `ChainPageSource` and no `AuditDb`,
  no client and no connection name. Writing a SELECT there is not a lint failure, it is a
  compile error: there is nothing to call `rawQuery` on. That is what makes the pack's actual
  location unwritable.
  The scan half is `scripts/check-ai-invariant-15.mjs`, in the established style
  (`readFileSync` + `trackedFiles`, discovered targets, empty target set is a violation,
  unparseable construction is a violation not a skip, `--self-test`). It resolves BINDINGS
  before it looks for text: for each file importing `AI_AUDIT_TABLE`, it collects every
  identifier assigned from `qualifyBackofficeTable(…, AI_AUDIT_TABLE)` — `const auditTable =
  …`, `this.#table = …` — then finds every `rawQuery` template interpolating one of them and
  requires a `// chain-read: <kind> — <≥20 chars of reason>` marker, with: `paged` only inside
  `audit_chain_read.ts`; `aggregate` only if the SQL contains an aggregate call and does NOT
  contain `AI_AUDIT_COLUMNS`; `existence` only for `to_regclass`. This is a per-site
  declaration with a checked shape, not a file allowlist: a row-yielding SELECT declared
  `aggregate` fails on the column-list test wherever it is written.
- **Why the pattern becomes inexpressible**: two constructs doing two jobs, and I am naming
  which does what. The unbounded verify SELECT becomes a compile error (no client in scope).
  A NEW unbounded row-yielding read elsewhere in the package becomes a `npm run check`
  failure that cannot be silenced by picking a different kind. What remains evadable: an
  author who builds the table name in a way the binding resolver does not recognise — which
  is why an unparseable construction in a file importing the constant is a violation rather
  than a skip, and why the scan must not read `grep` output. `constants.ts`, where
  `AI_AUDIT_TABLE` is defined, contains two NUL bytes and GNU grep reports it as binary with
  no line and no count.
- **Fail posture**: fail-closed on resources — a page boundary means the fold makes progress
  and cannot OOM before reporting; a page read that throws surfaces as a failed verify
  (exit 1), not a partial green.
- **Mutant test**:
  *Positive A (compile + scan)*: give `verifyChain` a `getDb` parameter and plant back the
  verbatim `SELECT ${AI_AUDIT_COLUMNS.join(', ')} FROM ${this.#table} ${where} ORDER BY
  tenant_id ASC, seq ASC` from `ai_audit_writer.ts:506-508`. That exact string is the scan's
  known-bad fixture, copied from that file, so `check-ai-invariant-15 --self-test` and the
  check run both go red.
  *Positive B (mis-declaration)*: plant the same SELECT in `ai_audit_check.ts` annotated
  `// chain-read: aggregate — …`. The scan must still go red, on the column-list test. This
  is the mutant that proves the classification is not an allowlist.
  *Positive C (paging)*: new
  `tests/@guarantees/performance/unit/performance_ai_audit_verify_paged.spec.ts` asserts the
  recording fake saw N `LIMIT`-bearing statements for 2N+1 rows and zero statements without a
  limit. The existing `performance_ai_audit_writer_bounded_queries.spec.ts` counts only the
  three statements of one APPEND and stays green with the mutant.
  *Positive D (NUL immunity)*: the self-test asserts the scan still resolves a binding in a
  fixture containing a literal NUL byte, so a future rewrite onto `grep`/`rg` output fails
  the self-test instead of going quietly blind on `constants.ts`.
  *Null mutant*: rename `auditTable` to `chainTable` in `ai_audit_check.ts`, reflow the
  `to_regclass` call over two lines, and add
  `// not a paged read; SELECT ... FROM ai_audit_logs would be` above it. The scan stays
  silent — the binding resolver follows the rename, and a comment is not a query site.
- **Guard**: `scripts/check-ai-invariant-15.mjs` wired into `scripts/check.mjs`, plus the
  paged-verify performance spec.
- **Additive or breaking**: breaking on `verify`'s location and signature — but that break is
  D6-I2's, not this one's. Given I2, this invariant adds no further break.
- **Closes**: packages/ai/src/services/ai_audit_writer.ts:506

### D6-I4: A checkpoint write is a planned advance, the plan's three outcomes each have an operator line, and the database refuses a rewind

- **Statement**: `AiAuditReader.writeCheckpoint` / `writeReplicationCheckpoint` are replaced
  by `advanceCheckpoint(tenantId, advance: CheckpointAdvance)`, where `CheckpointAdvance` is
  obtainable only from the `advance` member of the union returned by
  `planCheckpointAdvance(current, candidate)`. The upsert carries
  `WHERE EXCLUDED.<seq> > <table>.<seq>`, and a `BEFORE UPDATE` trigger on each table raises
  when the new seq is lower — mirroring the trigger set already on `ai_audit_logs`
  (`stubs/migrations/0001_create_ai_audit_logs_table.stub:62-75`).
- **Altitude argument**: one location but it is the load-bearing precondition for D6-I2,
  which is why cluster 1 raises #189 low → high. It replaces two per-call-site fixes with one
  property of what a checkpoint IS, and it fixes the reporting defect the review found
  underneath: today `ai_audit_archive.ts:142-147` prints "checkpoint advanced to seq N"
  whether or not anything advanced, and would keep printing it after a `WHERE EXCLUDED`
  clause silently filtered the UPDATE out.
- **Mechanism** (**`Record<(typeof CLOSED_ARRAY)[number], V>`** for the reporting, **a field
  required at construction** for the write, plus DDL):
  `CHECKPOINT_PLAN_KINDS = ['advance','noop','rewind'] as const`; `planCheckpointAdvance`
  returns a union over it; the branded `CheckpointAdvance` payload is a field of the
  `advance` member only, so `advanceCheckpoint` cannot be called without narrowing.
  `commands/ai_audit_archive.ts` builds its operator line from
  `Record<(typeof CHECKPOINT_PLAN_KINDS)[number], (p) => string>` — a new kind, or a kind
  with no line, does not compile, and there is no `switch` and therefore no `default:` arm.
  The DDL is a new additive stub **`stubs/migrations/0008_ai_audit_checkpoints_monotonic.stub`**;
  `0007_` is taken by `0007_create_ai_extraction_feedback_table.stub`, and since satellite
  stubs publish by `readdir().sort()`, two `0007_` files are exactly the ordering hazard the
  repo already worries about. Because nothing guards ordinal uniqueness today
  (`check-migration-order.mjs` checks dependency order; `check-satellite-migrations.mjs`
  audits `perTenantMigrations` tsconfig wiring and never reads `stubs/migrations`), this
  invariant adds a uniqueness assertion to `check-migration-order.mjs`, which already reads
  that directory. The 0003 stub's comment ("Deliberately NOT append-only … a checkpoint is
  UPSERTED forward", line 14) is amended: upserted forward is precisely the claim nothing
  enforced.
- **Why the pattern becomes inexpressible**: an unconditional overwrite cannot be spelled,
  because the write takes a value only the `advance` arm carries; a silent non-advance cannot
  be spelled, because the reporting table has entries for `noop` and `rewind` that the
  compiler requires. At the database, no SQL the package or an operator issues lowers a mark:
  a rewinding UPDATE raises, the way a chain-row UPDATE raises today. The residual, stated
  honestly: a superuser can drop this trigger exactly as they can drop the chain's, so this
  is "impossible from inside the package and loud from outside", not "impossible".
- **Fail posture**: fail-closed on the record. A backdated
  `tenant:ai:audit:archive --to <old date>` still writes its file — the export is the
  operator's deliverable — and then reports, in the `rewind` entry's own line, that the
  checkpoint was NOT advanced and what it still stands at. The command exits 0 (the archive
  succeeded) and the record of what was already archived survives.
- **Mutant test**:
  *Positive A (plan)*: `planCheckpointAdvance({ seq: 9, checksum: 'x' }, { seq: 3, … })` must
  return `kind: 'rewind'`. New unit spec, pure function, real inputs, no SQL text asserted.
  *Positive B (reporting, compile)*: delete the `rewind` entry from the message `Record`.
  `npm run gate -- ai` must fail. Delete the `rewind` MEMBER from `CHECKPOINT_PLAN_KINDS` and
  the same must happen at the plan function.
  *Positive C (DDL, real PG)*: new
  `tests/@guarantees/security/integration/security_ai_audit_checkpoint_monotonic_real_pg.spec.ts`,
  in the same family as `security_ai_audit_immutability_real_pg.spec.ts`: advance to 9, then
  issue a raw lowering UPDATE, and assert the trigger raises. This spec carries the weight;
  there is no unit substitute, and the SQL-substring unit mutant the first design named has
  been deleted rather than kept, because `security_ai_audit_reader.spec.ts:218-232` is that
  same shape today and stays green against a `WHERE EXCLUDED.last_seq > 0` that still rewinds.
  *Positive D (ordinal)*: add a second `0008_` stub. The extended
  `check-migration-order.mjs --self-test` goes red.
  *Null mutant*: rename the parameter `candidate` to `proposed`, reflow the upsert string
  concatenation, and add `// this used to be an unconditional DO UPDATE SET last_seq`.
  Nothing goes red.
- **Guard**: the real-PG integration spec; the `Record` over `CHECKPOINT_PLAN_KINDS`; the
  ordinal-uniqueness assertion added to `scripts/check-migration-order.mjs` (with its own
  self-test case, `readFileSync`-based).
- **Additive or breaking**: additive to the published surface (the reader's checkpoint
  methods are not in `package.json` `exports`); behaviourally breaking only for the
  backdated-archive flow, which is the defect.
- **Closes**: packages/ai/src/services/ai_audit_reader.ts:306

### D6-I5: A value cannot be bound into the chain table, or folded into its checksum, unless it went through a coercion minter

- **Statement**: `entryColumns` returns `Record<(typeof AI_AUDIT_COLUMNS)[number], AuditBind>`
  and every entry of `CANONICAL_FIELD_SETS` returns `readonly AuditBind[]`, where `AuditBind`
  is a branded union produced only by five minters in `ai_audit_writer.ts`: `auditText`,
  `auditInt`, `auditNullableInt` (today's `nullableInt`, :311-317), `auditBool`,
  `auditInstant`. The same minter is used on both sides for every column, so the value the
  checksum covers and the value the INSERT binds are produced by the same expression.
- **Altitude argument**: closes `writer:702` for all 26 columns rather than the two cost ones
  the finding names. `tokens`, `fragments`, `embeddings_count`, `dimension`, `match_count`,
  `latency_ms` and `occurred_at` have the identical shape today — the canonical fold coerces
  (`Number(row.tokens) || 0`, `nullableInt`, `new Date(…).toISOString()` at :268-289) and
  `entryColumns` binds raw (:680-706). One value type replaces a per-column audit, and unlike
  the key-set spec the review killed, it holds for column 27.
- **Mechanism** (**`Record<(typeof CLOSED_ARRAY)[number], V>`** with a **branded** value type,
  plus **a source scan** for casts): `AI_AUDIT_COLUMNS` is already the closed `as const` array
  and `entryColumns` is already keyed on it (:681) — the change is the VALUE type, from
  `unknown` to `AuditBind`. `declare const BOUND: unique symbol` is module-private;
  `AuditBind = (string | number | boolean | null) & { readonly [BOUND]: true }`.
  `scripts/check-ai-invariant-16.mjs` bans `as AuditBind` / `as unknown as` naming it.
  **`AiAuditRow`, `rowFromDb`, `auditChecksum` and `canonicalAuditFields` keep their exact
  signatures**, which is the change forced by the review: a row-level brand would make
  `rowFromDb` (:401-425) a second minter, and normalizing a row read back from the database
  would truncate a stored value at verify time and mask the very divergence this exists to
  catch.
- **Why the pattern becomes inexpressible**: `estimated_cost_micros: entry.estimatedCostMicros`
  does not compile — a bare `number | null` is not an `AuditBind`. Neither does
  `Number(row.tokens) || 0` inside a field set. There is no code path in which the persisted
  bind and the hashed value can be produced by different expressions, and a 27th column
  cannot be added to either side without passing through a minter. That is a compile-error
  mechanism, and it is the growth case the review found the first design's guard blind to.
  What it does NOT force: picking the RIGHT column's value —
  `estimated_cost_micros: auditNullableInt(entry.actualCostMicros)` typechecks. That half
  stays a spec assertion and I am not calling it forced. It also does not stop a host price
  book from supplying a fractional `requestMicros`; it stops the fraction from producing
  either failure the finding describes.
- **Fail posture**: fail-open on the value (truncate and persist) and fail-loud on the
  contract (a `guard.ai_price_not_integer` from the cost gate — a cross-domain hand-off,
  below). The row is written by the fail-closed pre-flight `intent` path immediately before
  egress, so refusing here converts a host price-book typo into a 503 on every chat and
  extraction against that model, which is the CURRENT behaviour and is worse than recording a
  value one micro smaller. Truncation is already the canonical answer (`nullableInt`); this
  only makes persistence agree with it.
- **Mutant test**:
  *Positive A (compile)*: change `entryColumns` to bind `entry.estimatedCostMicros` raw.
  `npm run gate -- ai` must fail. Change `CANONICAL_FIELD_SETS[1]` back to
  `Number(row.tokens) || 0`. Same.
  *Positive B (cast)*: bind `entry.estimatedCostMicros as AuditBind`.
  `check-ai-invariant-16 --self-test` and the check run go red.
  *Positive C (behaviour)*: `security_ai_audit_chain_checksum.spec.ts` gains
  `a fractional cost is persisted and hashed identically` — append a row with
  `estimatedCostMicros: 12.5`, read the recording fake's INSERT bindings, assert the bound
  value is `12` and that a verify over a row carrying `12` returns intact. With A planted the
  bound value is `12.5` and the assert fails.
  *Positive D (growth — the one the review demands)*: add a 27th numeric column to
  `AI_AUDIT_COLUMNS` and to `entryColumns`, binding it raw. Must not compile. The deleted
  key-set spec could not answer this.
  *Null mutant*: rename the parameter `entry` to `row` in `entryColumns`, swap the order of
  the adjacent `provider` and `model` lines (the Record is unordered and the INSERT binds by
  `AI_AUDIT_COLUMNS` order), and add
  `// entry.estimatedCostMicros used to be bound raw here`. Nothing goes red and the checksum
  spec stays green.
- **Guard**: the compiler (the Record's value type), `scripts/check-ai-invariant-16.mjs`, and
  `security_ai_audit_chain_checksum.spec.ts`. The `@architecture/boundaries` key-set spec the
  first design named is deleted, not weakened.
- **Additive or breaking**: additive. `AiAuditRow` (the public input type) is unchanged and
  the brand is internal to the writer, so the nine files under `packages/ai/tests` that call
  `auditChecksum` with hand-built rows (40 call lines) keep compiling — which is the
  difference between this mechanism and the row-level brand the review objected to.
- **Closes**: packages/ai/src/services/ai_audit_writer.ts:702

### D6-I6: The anchoring rail has a declared posture and a counted outcome, and its failure cannot be silent

- **Statement**: `#anchor` returns
  `AnchorFanoutOutcome = { attempted: number; failed: number; timedOut: number }`,
  `#anchorSafe` cannot have an empty catch, and a non-zero `failed` emits the registered
  `guard.ai_audit_anchor_failed` plus an `ai_audit_anchor_failures` counter. The rail's
  on-request-path posture is a named policy on the seam — `AI_AUDIT_ANCHOR_MODE_DEFAULT`, an
  `'inline' | 'detached'` boot-validated `config.ai.audit.anchorMode`, default `'inline'` to
  match the kernel — not an implicit property of where the `await` sits.
- **Altitude argument**: covers both anchoring locations (`writer:598` #184 and `writer:475`
  #185) with one decision. The panel refuted the "design principle violated" framing of #185
  — the inline await mirrors the kernel exactly
  (`packages/core/src/services/audit_log_service.ts:61,85-91`) — so the residue of that
  finding is a CONTRACT mismatch (`docs/guides/satellites/ai.md:1505-1508` promises a
  destination "never affects … the request") plus the absence of a stated posture. Naming the
  posture answers both without a second mechanism.
- **Mechanism** (**a source scan in `npm run check`**, plus an **honest weak mechanism** for
  the operator half): step one is widening `scripts/check-no-silent-catch.mjs`'s `HANDLED`
  regex with an `emitAiGuardEvent\(` arm and adding a self-test case for it — without that,
  this invariant's own fix is reported as a silent catch, because the current literal
  (:44-45) recognises `emitIsthmusEvent(` and not the AI package's 87-call-site primitive.
  Step two makes the script package-aware: it currently joins every scoped path against
  `CORE`, so an AI file cannot be listed at all until that changes. Step three adds
  `packages/ai/src/services/ai_audit_writer.ts` to the scope list. The outcome type and the
  counted emission live at `ai_audit_writer.ts:593-628`, **extending** (not copying) the
  kernel's counted fan-out at `audit_log_service.ts:85-100` with a `timedOut` split, which is
  derivable because `executeExtension` rethrows a distinguishable `ExtensionTimeoutError`
  (`packages/core/src/services/extensions/execute_extension.ts:131-134`).
  `AI_AUDIT_ANCHOR_MODE_DEFAULT` and `AI_AUDIT_ANCHOR_FAILURES_METRIC` go in
  `packages/ai/src/constants.ts`; `anchorMode` validates through `fail()` in
  `validate_config.ts`. The doc half: the prose at `ai.md:1505-1508` is replaced by a
  statement of the posture that names `AI_AUDIT_ANCHOR_MODE_DEFAULT`'s literal value, and the
  docs-table pin requires that page to contain it, because `check-docs-code.mjs` typechecks
  ```ts fences and structurally cannot read a sentence.
- **Why the pattern becomes inexpressible**: **Honest weak mechanism**: this makes the failure
  OBSERVABLE and makes an empty catch on this file a `npm run check` failure. It does not make
  it impossible for an operator to ignore the counter, and it does not make a broken
  destination impossible. What it does buy: a permanently broken SIEM destination stops being
  invisible on a default deployment with no OTel SDK — which is the state `#anchorSafe`'s
  empty catch (:596-601) and `#anchor`'s discarded `allSettled` (:621) produce today, and
  which also swallows the `getDestinations()` and `registry.list()` throws that escape the
  telemetry span entirely. And the deliberate fail-open decision becomes explicit and
  configurable rather than implicit in where an `await` was written. The argument for a
  counter over a throw is unchanged: the canonical row is already durable, so failing the
  request buys no integrity.
- **Fail posture**: fail-open on the request (unchanged and deliberate: the row is committed
  before the fan-out), fail-loud on observability. The relaxation is explicit rather than
  implicit, which is the whole change.
- **Mutant test**:
  *Positive A (counted arms)*: one destination whose `write()` returns a rejected promise and
  one whose promise resolves past the deadline, driven through `runLikeExtension` — a NEW
  async double that mirrors `executeExtension`'s contract (always returns a promise, rejects
  with `ExtensionTimeoutError` past the deadline). New
  `tests/@guarantees/resilience/unit/resilience_ai_audit_anchor_failures_observable.spec.ts`
  asserts `guard.ai_audit_anchor_failed` fired once with `{ failed: 1, timedOut: 1 }` and the
  counter incremented. The file's existing `runNow = fn => fn()`
  (`behavior_ai_audit_anchor_best_effort.spec.ts:10`) with a synchronously-throwing `write()`
  (:26-28) CANNOT exercise this: the throw escapes the `destinations.map` callback at
  `writer:620-627` before `Promise.allSettled` is reached. The review found this and it is why
  the double is new work rather than reuse of the file's idiom.
  *Positive B (outer catch)*: `getDestinations` itself throws — the case :596-601 swallows
  with no trace of any kind, and the case the sync-throw double actually produces. Must emit
  the same guard with `attempted: 0`.
  *Positive C (double contract)*: a spec in `tests/@architecture/contracts/` asserting
  `runLikeExtension` and core's `executeExtension` agree on the two properties the counting
  depends on. Without it the `timedOut` assertion is self-referential, which was the review's
  objection and stands.
  *Positive D (silent catch)*: restore `catch { /* best-effort */ }`.
  `check-no-silent-catch --self-test` must flag it, AND its self-test must carry an
  `emitAiGuardEvent`-only catch body it does NOT flag; a run of the widened script over
  `ai_audit_writer.ts` must be red before the emission is added and green after.
  The existing `behavior_ai_audit_anchor_best_effort.spec.ts` asserts only that the append
  still resolves, so it stays green with every mutant above; I report it as an inert guard for
  this property, not as coverage.
  *Null mutant*: rename `destinations` to `sinks`, reflow the `allSettled` call over fewer
  lines, and add `// this catch used to be empty`. `check-no-silent-catch` stays silent (the
  body still emits) and the resilience spec stays green.
- **Guard**: the four-step guard act for `guard.ai_audit_anchor_failed`; the widened,
  package-aware `scripts/check-no-silent-catch.mjs`; the docs-table pin on
  `AI_AUDIT_ANCHOR_MODE_DEFAULT`; the `executeExtension` contract spec.
- **Additive or breaking**: additive. `anchorMode` defaults to today's behaviour;
  `'detached'` is new capability, not a changed default.
- **Closes**: packages/ai/src/services/ai_audit_writer.ts:598,
  packages/ai/src/services/ai_audit_writer.ts:475

### D6-I7: A principal digest that is not a tenant-scoped keyed MAC is not assignable to an audit row

- **Statement**: `hashAuditPrincipal(principal)` is replaced by
  `auditPrincipalMac(tenantId, principal): PrincipalMac | null`, computed as
  `HMAC-SHA256(key, tenantId + '\n' + principal)` under a `deriveAiAuditPrincipalMacKey(appKey)`
  HKDF — the pattern already in-house at `services/conversation_memory_service.ts:168`.
  `AiAuditRow.principalHash` is re-typed from `readonly string | null` to
  `readonly PrincipalMac | null`, and `sourceHash` likewise to `SourceMac | null`. Every
  persisted digest carries a `hashVersion`, so a re-key is a new version alongside the old
  rather than a silent invalidation.
- **Altitude argument**: one location but 15 call sites across 11 files, all of which today
  produce a globally-comparable digest over an enumerable domain. Renaming the function closes
  them all at once and closes the `sourceHash` uses in the same move; branding the ROW FIELD
  closes the path the review found underneath, which renaming alone cannot reach.
- **Mechanism** (**a branded / nominal type** on the row field, plus **renaming the symbol**,
  plus **a source scan**): `PrincipalMac` and `SourceMac` are branded with module-private
  `unique symbol`s in `gateway/audit_seam.ts`, minted only by `auditPrincipalMac` /
  `auditSourceMac`, keyed through an HKDF handle injected as a seam so a command and a request
  path derive the same value (`gateway/idempotency.ts:167-180`,
  `gateway/companion_token.ts:50` are the in-house precedents; `hkdfSync` appears 6 times
  across 5 files, so this is no new crypto). The rename means every existing call site fails to
  resolve. The brand means the review's bypass — `createHash('sha256').update(principal).digest('hex')`
  computed in a caller's own file and handed to `AiAuditRow.principalHash` (`writer:156,278,688`)
  — is a `string` and does not assign. `rowFromDb`'s readback carries `// brand-readback-ok:`
  and is the one exemption `check-ai-invariant-16.mjs` allows. The first design's single-file
  `no createHash('sha256') in audit_seam.ts` spec is deleted: there are 11 `createHash('sha256')`
  sites in `packages/ai/src` and a one-file scan cannot see a re-derivation next to any of the
  other ten.
- **Why the pattern becomes inexpressible**: the unkeyed, un-scoped digest stops compiling at
  the definition (no exported one-argument hasher) AND at the destination (the row field is
  branded), so there is no "compute it yourself and hand it over" path left. What it does NOT
  do, plainly: it does not make the digest un-reversible for a party holding the key (the
  operator), and it does not retroactively protect digests already in
  `ai_audit_logs.principal_hash`, in NDJSON exports or in replicated batches. It removes the
  cross-deployment correlator from rows written after the change.
- **Fail posture**: fail-closed at boot — the derivation requires `APP_KEY`, and a missing key
  routes through `fail()` in `validate_config.ts` rather than falling back to an unkeyed hash.
  A fallback would reintroduce the defect on exactly the deployments least likely to notice.
- **Mutant test**:
  *Positive A (assignment, compile — the one the review demands)*: in `ai_chat_controller.ts`,
  compute `createHash('sha256').update(principal).digest('hex')` and assign it to the audit
  row's `principalHash`. `npm run gate -- ai` must fail. The deleted single-file spec stayed
  green against exactly this.
  *Positive B (cast)*: the same with `as PrincipalMac`. `check-ai-invariant-16 --self-test`
  and the check run go red.
  *Positive C (scoping)*: new
  `tests/@guarantees/isolation/unit/isolation_principal_hash_differs_across_tenants.spec.ts`
  asserting the same principal under two tenant ids yields different digests.
  Today `security_audit_seam_non_pii_fields.spec.ts:134` asserts the OPPOSITE — that the
  event's `principalHash` equals `hashAuditPrincipal('user-1')` computed with no tenant — and
  must be rewritten as part of this invariant, which is itself the clearest evidence the
  current property was pinned deliberately.
  *Null mutant*: rename the `principal` parameter to `subject` inside `auditPrincipalMac`,
  reflow the HKDF call, and add `// this used to be a bare createHash('sha256') digest`.
  Nothing goes red.
- **Guard**: `scripts/check-ai-invariant-16.mjs`; the isolation spec; and
  `scripts/check-ai-invariant-5.mjs`'s non-PII column allowlist (which carries
  `'principal_hash'` at line 79, enforced at :305-307) extended so that any new `*_hash`
  column names the minter that produces it.
- **Additive or breaking**: BREAKING, and the one place in this domain where additive is not
  available. `docs/guides/satellites/ai.md:1420-1423` ("There is no PII for GDPR erasure to
  chase into the immutable log") and the `audit_seam.ts:13-15` docblock are false today for the
  default principal (`ctx.auth?.user?.id`), and an additive "also store a keyed digest" leaves
  the reversible one in the immutable row forever. See the fix-order row: this MUST NOT land as
  a naked algorithm swap, because `VectorStoreService.deleteByActor` and
  `tenant:ai:purge --principal` select stored rows BY this digest.
- **Closes**: packages/ai/src/gateway/audit_seam.ts:374

### D6-I8: "The replicated mark is above the surviving head" is its own value, and the query that would show it is driven from the mark, not from the chain

- **Statement**: `replicationLag(position): number` is replaced by
  `replicationStanding(position): ReplicationStanding`, a closed union
  `{ kind: 'current' } | { kind: 'behind', rows: number } | { kind: 'above_head', excess: number }`.
  `AiAuditReader.readReplicationPositions` (:385-392) and the doctor's lag query
  (`ai_audit_check.ts:145-155`) are both driven from the replication checkpoint table with the
  chain aggregate on the outer side, so a tenant whose rows are gone still produces a row. The
  doctor gains an `ai_audit_replication_above_head` issue at severity `error`.
- **Altitude argument**: this is the "second-order damage" my own headline named and then left
  unassigned — the review was right that half the thesis had no invariant, no mechanism, no
  guard and no mutant. Two clamps and one join shape collapse a distinct third state into
  "healthy"; one union and one join direction fix all three. It is also what makes D6-I2
  believable in the field: without it, an operator whose verify says `broken / missing_head`
  reads the doctor, sees "every tenant with AI audit rows is fully replicated off-site"
  (`ai_audit_check.ts:174-186`), and believes the doctor.
- **Mechanism** (**renaming the symbol**, over a closed union of OBJECTS; the query half is
  spec-enforced and I say so): renaming `replicationLag` → `replicationStanding` makes all four
  call sites fail to resolve (`worstReplicationLag` :166, `laggingTenantCount` :173, the gauge,
  the doctor check). Returning a union of objects rather than a number means the arithmetic that
  hid the state — `Math.max(0, headSeq - replicatedSeq)` at `audit_replication.ts:153` and
  `if (lag > worst)` at :166 — does not typecheck, so each call site must decide what to do
  with `above_head` instead of inheriting a clamp. This is deliberately not a widened string
  union: the repo enables no `strict-boolean-expressions` (`eslint.config.js` extends
  `@adonisjs/eslint-config`), so a widened truthy union would keep compiling and be silently
  always-true; a union of objects breaks arithmetic and comparison at every site, and the
  rename breaks resolution even where the value is only passed along. The doctor's operator
  lines come from `Record<(typeof REPLICATION_STANDING_KINDS)[number], …>`.
  The SQL half is a query rewrite (drive from `${replicationTable}`, `LEFT JOIN` the aggregate
  over the chain, `head_seq` nullable) plus the four-step guard act for the new doctor issue.
- **Why the pattern becomes inexpressible**: the clamp becomes unwritable — there is no `number`
  to `Math.max` and no `>` to compare, so "replicated mark above head" cannot be folded into
  zero on the way to a gauge or a report. What is NOT forced, plainly: a future author rewriting
  either query to drive from the chain table again. Nothing in TypeScript sees a join direction.
  That is spec-enforced, and it is listed in Known-uncaught rather than claimed here.
- **Fail posture**: fail-closed on reporting. `above_head` is an `error`-severity doctor issue
  and emits `guard.ai_audit_replication_above_head`, because rows were confirmed off-site and
  are now gone from this box, which has no benign reading a gauge should smooth over.
- **Mutant test**:
  *Positive A (clamp, compile)*: restore
  `return Math.max(0, position.headSeq - position.replicatedSeq)` as the body. Must not compile
  against the declared return type. Restore the whole `replicationLag` function under its old
  name and point one call site at it: the rename means the other three fail to resolve.
  *Positive B (union)*: add a fourth member to `ReplicationStanding` without a doctor line. The
  `Record` over `REPLICATION_STANDING_KINDS` does not compile.
  *Positive C (query, real PG)*: new
  `tests/@guarantees/security/integration/security_ai_audit_above_head_real_pg.spec.ts` —
  insert rows for two tenants, replicate both, then delete every row of tenant A with the
  triggers disabled. The doctor must report `ai_audit_replication_above_head` for A and must NOT
  report `ai_audit_replication_current`. With the join driven from the chain table (today's
  shape at `ai_audit_check.ts:150-152`), tenant A produces no row in `h`, `behind.length === 0`,
  and the check prints "every tenant with AI audit rows is fully replicated off-site". This spec
  is red today and is the only thing that catches a rewrite back.
  *Positive D (gauge)*: the same fixture through `readReplicationPositions` — `headSeq` must
  come back `null` for A, not absent.
  *Null mutant*: rename `position` to `pos` throughout `audit_replication.ts`, reflow the union
  onto one line, and add `// replicationLag used to clamp this with Math.max(0, ...)`. Nothing
  goes red.
- **Guard**: the real-PG spec (C and D); the `Record` over `REPLICATION_STANDING_KINDS`; the
  four-step guard act for `guard.ai_audit_replication_above_head`.
- **Additive or breaking**: breaking on `replicationLag`'s name and return type, deliberately,
  since every call site must re-decide. Additive at the doctor (a new issue code) and at the
  gauge (`headSeq` becomes nullable in `ReplicationPosition`).
- **Closes**: packages/ai/src/services/audit_replication.ts:153,
  packages/ai/src/services/ai_audit_check.ts:154,
  packages/ai/src/services/ai_audit_reader.ts:385 — none of which are pack locations. This
  invariant exists because the review found them unassigned.

## Fix-order constraints

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| D6-I4 (planned, monotonic checkpoint) | D6-I2 (anchored verify) | Cluster 1 raises #189 low → high for exactly this. Anchoring the tamper detector to a mark any `tenant:ai:audit:archive --to <old date>` run can rewind hands an attacker a cheaper two-step erasure than the one being closed: re-archive an old window to drop the mark to seq 1200, then truncate everything above 1200, and the chain verifies green AGAINST ITS OWN ANCHOR. Landing I2 first converts a detector that cannot see truncation into one that actively certifies it. |
| D6-I4's plan union AND its reporting `Record` | The `WHERE EXCLUDED` clause alone | The review's finding 14. With only the SQL clause the rewinding UPDATE is filtered out, no `BEFORE UPDATE` trigger fires, `writeCheckpoint` returns `Promise<void>` discarding the row count, and `ai_audit_archive.ts:142-147` still prints "checkpoint advanced to seq N". Shipping the SQL first produces a monotonic mark and a lying operator line, which is worse than the honest rewind it replaces. |
| D6-I2's brands (`AnchorSet` / `AnchorReconciliation`, minted only in `audit_anchor.ts`) AND `check-ai-invariant-16.mjs` | Any part of D6-I2's verdict union | The review's fatal finding. A verdict union whose `intact` arm takes a structural `{ tenantId, seq, checksum, source }` is satisfied by the fold's own `prevSeq`/`prevChecksum` (`writer:511-513,545-546`), reproducing today's false green while the type, the spec and the boundary guard all read green. Shipping the union before the brand is strictly worse than shipping nothing: it retires three high findings without closing them. |
| D6-I3's move of the fold to a client-free free function | D6-I3's `check-ai-invariant-15.mjs` | The scan classifies chain reads; the compile force removes the one this pack is filed against. Shipping the scan first means annotating `writer:506` as a `paged` read that is not paged, or as an `aggregate` carrying the 26-column list — the scan refuses both, so it cannot land until the read is gone. The other order is a red gate with nothing available to fix it. |
| D6-I6's widening of `check-no-silent-catch.mjs`'s `HANDLED` regex, and making the script package-aware | D6-I6's scope-list addition | The review's finding 21, verified at `scripts/check-no-silent-catch.mjs:44-45`: no `emitAiGuardEvent(` arm, so a catch body that emits the new guard and nothing else is still reported as silent. And the script joins every scoped path against `CORE`, so an AI path cannot be listed at all first. Adding the file to the scope list before either fix makes this invariant's own fix fail the gate it introduces. |
| D6-I8 (the above-head fingerprint, all three sites) | Claiming D6-I2 closes tail truncation | Both readers clamp "replicated mark above surviving head" to "zero lag / fully replicated", each with a written rationale (`audit_replication.ts:146-152` argues the clamp explicitly). Worse, per review finding 28: the doctor's derived table is driven FROM the chain table, so a wiped tenant is dropped before the `WHERE` is evaluated and `behind.length === 0` prints "fully replicated off-site". Until all three report the third state, the strongest corroborating signal contradicts the new verdict, and the operator will believe the doctor. |
| A stored-salt / `hashVersion` scheme and a backfill decision | D6-I7's algorithm change | `VectorStoreService.deleteByActor` (`services/vector_store_service.ts:494`) and `countByActor` (:389) select tenant rows by the stored digest, and `tenant:ai:purge --principal` (`commands/tenant_ai_purge.ts:154`) derives the selector at call time. Swapping the derivation first makes every GDPR erasure request match zero rows and report success — fail-open, silent, and strictly worse than the correlation defect it closes. |
| D6-I1 | nothing in this domain | Independent and the cheapest. Worth landing early because it is the only invariant here whose defect is reachable over HTTP. It is slightly larger than first scoped: per review finding 2 it now also touches `ai_audit_export.ts:92-93` and `ai_audit_archive.ts:112-113`. |
| Cross-domain hand-off: integrality on `isPriceComponent` (`gateway/cost_gate.ts:456`) | — | D6-I5 removes both failure modes at the audit boundary regardless of order, so this is not a blocker. It belongs to the cost-gate domain: `ModelPrice`'s own docblock (`define_config.ts:513-517`) requires integers and the narrower checks finite + non-negative only. Flagged so the cost domain does not assume D6 closed it. |

## Location coverage

| Location (file:line) | Invariant | Note |
|---|---|---|
| packages/ai/src/gateway/ai_audit_controller.ts:59 | D6-I1 | Fully covered. The array/object shape hole on `op`/`outcome`/`principalHash` becomes a 400 through a parser with no `return undefined` arm. The panel's "no cross-tenant leak" correction is respected: `tenantId` stays pinned at :85 and the reader re-asserts scope at `#assertScope`, so this is a wrong-answer fix, not an isolation fix. Changed since the first design: the reintroduction guard no longer bans `request.body(` (7 legitimate parsed sites) and therefore ships with no allowlist. |
| packages/ai/src/gateway/ai_audit_controller.ts:80 | D6-I1 | Fully covered. `parseIsoInstant` refuses `2026-13-45` with 400 and also refuses Postgres's timestamptz special literals (`now`, `infinity`, `yesterday`), which the panel reclassified as a contract-looseness note rather than a second defect — see open decision 4 in the analysis on whether refusing them is desired. |
| packages/ai/src/gateway/ai_audit_controller.ts:89 | D6-I1 | Fully covered; same mechanism as :80. The `IsoInstant` brand is what stops a future caller re-widening `AiAuditQueryFilter.from` to `string` — and, per review finding 2, it also lands on `ai_audit_export.ts:92-93` and `ai_audit_archive.ts:112-113`, two unparsed producers the first design did not know about. The `as IsoInstant` escape the review named is closed by `check-ai-invariant-16.mjs`, not left open. |
| packages/ai/src/gateway/audit_seam.ts:374 | D6-I7 | Covered for rows written after the change, and now covered against the review's bypass: `AiAuditRow.principalHash` is branded, so a bare digest computed in a caller's own file does not assign. NOT covered: digests already in `ai_audit_logs.principal_hash` (the table is append-only by design, so they cannot be rewritten) and in exports or replicas already off-box. That residue is irreducible and is stated in the honesty bound. |
| packages/ai/src/services/ai_audit_reader.ts:306 | D6-I4 | Covered in three parts where the first design covered one: the SQL clause, the `BEFORE UPDATE` trigger in stub **0008** (0007 is taken by the extraction-feedback stub), and — new, from review finding 14 — the plan union plus the reporting `Record`, without which the write silently no-ops while the archive command still prints "checkpoint advanced". The replication mark is hardened too, though the panel showed its rewind is unreachable through the replicator's single caller. |
| packages/ai/src/services/ai_audit_writer.ts:475 | D6-I6 | Covered as a posture + contract decision, not as a latency removal; the panel refuted the "violates a design principle" framing (the kernel awaits identically at `audit_log_service.ts:61`) and the default stays inline. Changed since the first design: the guard for the doc half is no longer `check-docs-code.mjs`, which only typechecks ```ts fences and structurally cannot read the prose at ai.md:1505-1508. The doc now states the posture by naming `AI_AUDIT_ANCHOR_MODE_DEFAULT`'s literal value, held by a docs-table pin. That is scan-enforced, not compile-forced, and the honest weak label on D6-I6 covers it. |
| packages/ai/src/services/ai_audit_writer.ts:506 | D6-I3 | Covered by a compile error rather than a grep: the fold moves to a free function holding no database client, so the unbounded SELECT cannot be written there at all. The package-wide half is the three-kind read scan, restated after the review showed the original ban pattern matched no SQL string in the tree and the original absolute statement was already false against `ai_audit_check.ts:71,145` — and, unnamed by the review, `ai_audit_reader.ts:385`. |
| packages/ai/src/services/ai_audit_writer.ts:549 | D6-I2 | Covered for tail truncation, whole-tenant wipe (including during an all-tenants sweep, which the first design missed — `reconcile` walks the ANCHOR KEYS, not the rows) and the empty-set conflation, wherever an anchor exists. The `intact` arm is now brand-minted, so the review's self-synthesized-anchor bypass does not typecheck and the cast that would rescue it fails `npm run check`. On an unanchored deployment the verdict becomes `unanchored` rather than a false `intact`: a change from a wrong answer to an honest one, not a new detection. |
| packages/ai/src/services/ai_audit_writer.ts:598 | D6-I6 | Fully covered for observability, including the `getDestinations()`/`registry.list()` throws that escape core's telemetry span entirely into this empty catch. Changed since the first design: the mutant is real now — the existing `runNow` double plus a synchronously-throwing `write()` cannot reach `Promise.allSettled`, so the counted arms need an async double pinned against `executeExtension`'s contract — and the fix's two prerequisites on `check-no-silent-catch.mjs` are in the mechanism rather than discovered at execution time. |
| packages/ai/src/services/ai_audit_writer.ts:702 | D6-I5 | Covered at the audit boundary for all 26 columns AND for column 27, which the first design's key-set guard could not see. The brand moved off the row and onto the bound value, which is what avoids making `rowFromDb` a second minter that would truncate a read-back value at verify time and mask the divergence. The upstream contract hole (a host price book may still return a fractional `requestMicros` that `isPriceComponent` accepts) is a cost-domain hand-off, recorded in fix-order. |

## Known-uncaught

| Location or pattern | Why no mechanism closes it today | What would |
|---|---|---|
| `services/companion_session.ts:545` — `createHash('sha256').update(sessionId).digest('hex')`, an unkeyed digest over an identifier-shaped value | Outside this domain's pack. D6-I7's brand protects the AUDIT row's fields; it says nothing about a session-id digest in another subsystem. Named here rather than absorbed into D6-I7, because a domain that claims a package-wide `createHash` rule it has not scoped is how this corpus got here. | A package-wide `createHash('sha256')` classification scan with the same three-kind discipline D6-I3 uses (`identifier` must be a MAC; `content` / `fingerprint` may be a digest), scoped and self-tested against all 11 sites. Mutant corpus: `caughtBy: {kind:'none'}`, ticket. |
| A future rewrite of the doctor's lag query or `readReplicationPositions` back to driving from the chain table | Nothing in TypeScript sees a join direction. D6-I8's union forces every CONSUMER to handle `above_head`, but a query that never emits the row leaves the third member simply unreached. | Only D6-I8's real-PG spec catches it, and only when the integration tier runs. A stronger form would be a database-level constraint that PG itself checks; I do not have one that expresses "this join must be driven from the checkpoint table". `caughtBy: {kind:'spec'}`, tier named. |
| Picking the wrong column's value inside `entryColumns` — `estimated_cost_micros: auditNullableInt(entry.actualCostMicros)` | D6-I5's `AuditBind` forces the COERCION, not the field selection. Both expressions have the same type. | Twenty-six per-column phantom types would force it and would be unmaintainable. The honest control is the readback assertion in `security_ai_audit_chain_checksum.spec.ts`. `caughtBy: {kind:'spec'}`. |
| A future controller that reads the request through `request.body()` or `request.param()` and builds an `AiAuditQueryFilter` | D6-I1's scan bans `request.input(` only, because `request.body(` has 7 legitimate parsed sites and banning it would ship an allowlist a new controller can be added to — which is not a reintroduction guard. | The `IsoInstant` brand still catches the `from`/`to` half at compile time. Nothing catches an `op` or `outcome` read that way. Closing it needs the `parse*Body` convention itself pinned (every `request.body()` call site's result must flow into a function named `parse*`), which is an AST question. `caughtBy: {kind:'none'}` for the non-branded fields. |
| An author who constructs the chain table name in a way `check-ai-invariant-15.mjs`'s binding resolver does not recognise | The resolver follows `qualifyBackofficeTable(…, AI_AUDIT_TABLE)` assignments; a name assembled some other way is invisible to it. | The invariant-5 discipline mitigates rather than closes it: an unparseable construction in a file importing `AI_AUDIT_TABLE` is a violation, not a skip, so the evasion must also avoid importing the constant — at which point `check-no-hardcoded-backoffice.mjs`'s `backoffice.<table>` rule fires. Two guards in series, neither total. |
| An operator who sees `guard.ai_audit_anchor_failed` and the `ai_audit_anchor_failures` counter and ignores both | D6-I6 is an honest weak mechanism by construction: the append stays fail-open on the fan-out because the canonical row is already durable, so nothing in the process can force the operator's hand. | Failing the request on a fan-out error, which trades an availability regression for zero integrity gain — deliberately not done. `caughtBy: {kind:'none'}` for the ignore case; the emission itself is spec-covered. |
| Every digest already written to `ai_audit_logs.principal_hash`, and every NDJSON export or replicated batch already off-box | The table is append-only by construction and the off-box copies are not ours to rewrite. | Nothing. Stated in the honesty bound, not counted as coverage. |
| A superuser who drops the D6-I4 triggers, exactly as they can drop the chain's | The same threat model the verify docblock names at `ai_audit_writer.ts:483-485`. | Off-site replication with an out-of-band receipt, which the package already ships and `docs/guides/satellites/ai-security.md:55` already argues for. D6-I8 is what makes its absence visible instead of printing "fully replicated off-site". |

## Honesty bound

Five of the eight mechanisms are compile-error strong at the point the defect lives: D6-I1's
`IsoInstant` brand, D6-I2's `AnchorSet`/`AnchorReconciliation` brands minted in one module by a
fold that holds no client, D6-I4's plan union plus its reporting `Record`, D6-I5's
`Record<(typeof AI_AUDIT_COLUMNS)[number], AuditBind>`, and D6-I7's branded row field. Each of
those five leans on `scripts/check-ai-invariant-16.mjs` to close the `as` cast, because this repo
has no cast or brand guard today and `rowFromDb` (`ai_audit_writer.ts:401-425`) is a live
precedent for casting freely — so where I say "compile error", the honest full sentence is
"compile error plus one source scan that must ship in the same change". D6-I3 is half
compile-forced (a fold with no client cannot issue SQL) and half a source scan. D6-I8 is
compile-forced for the clamp and spec-enforced for the join direction. D6-I6 is an honest weak
mechanism and says so in those words: it makes a broken SIEM destination observable, it does not
make it impossible to ignore, and the deliberate fail-open on the fan-out is unchanged.

None of these mechanisms rests on a widened boolean, a `Record` keyed on an open published union,
or a `switch` with a `default:` arm. That is deliberate: this repo enables no
`strict-boolean-expressions` (`eslint.config.js` extends `@adonisjs/eslint-config` and adds its
own `rules:` blocks, none of them that one), so a boolean widened to a string union keeps
compiling and becomes silently always-true; `AiRouteCriterion` carries `(string & {})` and is
deliberately open, so totality is keyed on closed `as const` twins throughout
(`AI_AUDIT_VERDICTS`, `AI_ANCHOR_SOURCES`, `CHECKPOINT_PLAN_KINDS`,
`REPLICATION_STANDING_KINDS`, and `AI_AUDIT_COLUMNS`, which already ships in that form at
`ai_audit_writer.ts:212-240`); and `model_router.ts:772` is the in-tree reminder of what a
`default:` arm absorbs.

The load-bearing limit on the whole domain is unchanged and I am not softening it: **D6-I2 only
detects a tail truncation on a deployment that has an anchor** — one that runs
`tenant:ai:audit:archive`, has wired a replication sink, or (under open decision 1) has run
verify at least twice. On a deployment with none of those, the verdict becomes `unanchored`
instead of a false `intact`, which is an improvement in truthfulness, not a new detection. Both
available anchors live in the same PostgreSQL instance as the chain, on tables the same superuser
can rewrite; only the replication RECEIPT is genuinely out-of-band, which is why
`docs/guides/satellites/ai-security.md:55` is right that "detection whose only copy is on the
dropped box is not evidence".

D6-I7 protects only rows written after it lands. `ai_audit_logs` is append-only by construction,
so every digest already written stays an unkeyed SHA-256, and every NDJSON export or replicated
batch already off-box keeps the cross-deployment correlator forever. The panel dropped the "links
a person across tenants" consequence and I keep it dropped: in a schema-per-tenant deployment a
per-tenant `users.id` collides across tenants by construction, so an equal `principal_hash` is as
likely to be two people as one. The claim that survives is the docblock's own — the immutable row
does hold a recoverable identifier.

Three guards in this domain are inert today and I report them as such rather than as coverage:
`security_ai_audit_controller_gate.spec.ts:104-121` refuses a malformed filter using a STRING and
stays green with the array-shape defect planted; `behavior_ai_audit_anchor_best_effort.spec.ts`
asserts every failure mode of the anchoring rail is survivable while asserting nothing about it
being visible, and its `runNow` double cannot even reach the code path a counted outcome would
measure; and `behavior_ai_audit_verify.spec.ts` contains five interior-tamper cases and four
seeded walks and not one truncation, wipe or empty-set case, so its green says nothing about the
three high findings at `writer:549`. Four more guards named in the first design have been DELETED
rather than reworded, because each kept a promise while removing the evidence that it was empty:
the `request.body(` ban (allowlist on day one), the `anchor`-member existence check (green
against a synthesized anchor), the `AI_AUDIT_COLUMNS` key-set comparison (green against a
raw-bound 27th column), and the single-file `createHash` spec (green against a digest computed in
any of the other ten files).

Finally, a methodological bound that applies to this document as much as to the review. I ran no
test suite, no `npm run check`, no `npm run gate`, no build. Every claim here is read off the
working tree at `e861abd` with `packages/ai` clean, plus the greps and one byte count quoted
inline. The byte count matters: `packages/ai/src/constants.ts` and
`packages/ai/src/services/ai_audit_anomaly_watcher.ts` each contain two literal NUL bytes, so GNU
grep classifies both as binary and prints no line and no count — and `constants.ts` is where
`AI_AUDIT_TABLE` is defined, i.e. the first file D6-I3's guard must read. Every guard specified
here is `readFileSync`-based with a self-test case asserting it still matches inside a fixture
containing a NUL byte, so a rewrite onto `grep`/`rg` output fails the self-test instead of going
quietly blind. Any "no caller" claim in the original analysis that was read off a `grep -rn` line
about those two files should be re-run with `readFileSync` before anyone acts on it; the
conclusions happen to be right, but the method was not sound and I am not going to pretend it was.
