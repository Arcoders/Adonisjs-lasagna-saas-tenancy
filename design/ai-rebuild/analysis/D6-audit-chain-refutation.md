# D6-audit-chain — adversarial review

## Verdict summary

The diagnosis survives almost entirely: the "write half shipped, consumption half was
never wired" root is correct, the four dead paths are real (I re-ran the control greps),
the two inert guards the document self-reports are genuinely inert, and every "already
ships" row in the table checked out. What does **not** survive is the strength claimed
for the mechanisms. The single strongest objection is that **D6-I2 — the cluster-1 fix,
the document's headline, and one of the three the honesty bound calls "compile-error
strong" — is not compile-error strong at all**: `AiAuditAnchorEvidence` is specified as a
plain structural interface (`{ tenantId, seq, checksum, source }`), unlike `IsoInstant`
and `NormalizedAuditRow` which the same document brands. Nothing stops the walk at
`ai_audit_writer.ts:549` from constructing its anchor out of the last row it just walked
(`{ tenantId: tid, seq: prevSeq, checksum: prevChecksum, source: 'retention' }`), which is
verbatim the R10 shape the analysis itself warns against, restores the false green, and
leaves the named `@architecture/boundaries` guard ("the success member carries `anchor`")
fully green. Beyond that: D6-I3's grep guard bans a text pattern that matches **no SQL
string in the tree**, D6-I4 proposes a migration stub at an **ordinal that is already
taken** and names a guard that does not do what it says, and the document misses a
**fifth** dead consumption path — `config.ai.audit.verify.schedule`, boot-validated and
documented as emitting the critical guard, read by nothing.

## Per-invariant findings

### D6-I1: No handler reads `ctx.request` directly; a filter is a parsed value or a 400, and "present but not a string" is never "absent"

- **Inexpressibility holds**: **yes, and it is stronger than they claim** — but their
  scoping argument is wrong. The `IsoInstant` brand does make `{ from: <unparsed string> }`
  a compile error, and the `narrow()` non-string arm is genuinely total. However the claim
  that "those three are the ONLY `ctx.request.input(` call sites in `packages/ai/src`
  … so the parser is genuinely the whole surface" mistakes the request for the surface.
  The surface is `AiAuditQueryFilter`, and it has **two other unparsed producers**:
  `packages/ai/src/commands/ai_audit_export.ts:92-93` (`...(this.from !== undefined ? { from: this.from } : {})`,
  a `@flags.string` typed `string`, declared at :42/:45) and
  `packages/ai/src/commands/ai_audit_archive.ts:112-113`. Both bind straight into
  `occurred_at >= ?` via `#filterClauses`. The brand catches them at compile time — good —
  but nothing in the document tells the implementer they exist, and the cheapest
  resolution of the resulting compile error is `from: this.from as IsoInstant`, which
  re-opens the hole on the CLI path. There is no `as`-cast guard anywhere in this repo
  (I searched `scripts/` for cast/brand/any guards: zero), and `rowFromDb`
  (ai_audit_writer.ts:401-425) is a live precedent for casting freely.
  Their honest residual ("nothing stops a FUTURE controller from calling
  `ctx.request.input` again … a grep-based architectural spec, not a compile error") is
  accurate as written.
- **Rebuilds something that ships**: no. `clampInt` (ai_audit_reader.ts:90-94) does default
  a non-integer, so their decision not to re-fix `page`/`limit` is right; the
  `AI_AUDIT_OPS`/`AI_AUDIT_OUTCOMES` derivation is real (controller:41-42, reader:86-87).
  Control grep: `grep -rn "emitAiGuardEvent(" packages/ai/src` → **87** hits (the
  document says 87; my run agrees), against `grep -rn "request\.input(" packages/ai/src`
  → **9**, all in `ai_audit_controller.ts`.
- **Hardwires something**: no.
- **Mutant is real**: **half**. The array mutant is real: with
  `if (typeof raw !== 'string' …) return undefined` planted, `fakeCtx({ outcome: ['completed','intent'] })`
  drops the filter, the reader IS called, and `assert.lengthOf(calls, 0)` fails. The
  existing spec at `security_ai_audit_controller_gate.spec.ts:104-121` does use a plain
  string (`op: 'evil'`) and does stay green with the array bug — their self-report is
  accurate. But the **second** named mutant is mismatched: "separately widen `from` back
  to `string`" does not make "an unparseable `?from` is a 400 before any query" go red,
  because a widened field type with the controller still calling `parseIsoInstant`
  behaves identically. The brand's mutant is "does it still compile", not a spec.
- **Finding**: the named guard is **infeasible as specified**. `ai_request_input_is_parsed.spec.ts`
  is described as banning "`ctx.request.input(` / `request.body(` outside
  `gateway/audit_query.ts`". `request.body(` has **six** legitimate call sites today —
  ai_chat_controller.ts:357, ai_companion_controller.ts:218 and :605,
  ai_embed_controller.ts:136, ai_extract_controller.ts:421, ai_feedback_controller.ts:68,
  ai_retrieve_controller.ts:74 — every one of them a parsed body (`parseChatBody`,
  `parseEmbedBody`, …). The guard is red on day one, so it will be written with an
  allowlist naming those six files, and an allowlist a new controller can be added to is
  not the reintroduction guard the invariant claims. Separately, the ban pattern misses
  `ctx.request.param('id')` at ai_embed_controller.ts:311 and every
  `ctx.request.header(...)` read. Second, smaller finding: the two other filter producers
  above are unmentioned.

### D6-I2: A verify verdict is three-state and "intact" cannot be constructed without the anchor it was checked against

- **Inexpressibility holds**: **NO.** `AiAuditAnchorEvidence` is specified as a plain
  structural type — "`anchor: AiAuditAnchorEvidence` field naming the persisted
  `{ tenantId, seq, checksum, source: 'retention' | 'replication' }`". The document brands
  `IsoInstant` ("a nominal string type minted only by `parseIsoInstant`") and
  `NormalizedAuditRow` (`& { readonly [NORMALIZED]: true }`) and does **not** brand this
  one. So at `packages/ai/src/services/ai_audit_writer.ts:549`, the fold already holds
  `prevTenant`, `prevSeq` and `prevChecksum` (:511-513, updated at :545-546), and
  `return { verdict: 'intact', ok: true, checked, anchor: { tenantId: prevTenant!, seq: prevSeq, checksum: prevChecksum!, source: 'retention' } }`
  typechecks and reproduces today's exact false green over a truncated tail. That is
  precisely the failure the analysis names in its own R10 row ("an anchor derived from
  `MAX(seq)` over the table being verified would be a gate reading the same store the
  tamper edited") — the type as specified does not forbid it. The honesty bound's claim
  that "writing the defect does not typecheck" is therefore false for this invariant.
  Fix available: mint the evidence only from the `anchors` seam (a brand plus a private
  constructor), which the document already knows how to do twice.
- **Rebuilds something that ships**: no. Verified: `grep -rn "reportScheduledVerify" packages/ai/src`
  returns only its own definition (`ai_audit_anomaly_watcher.ts`, which GNU grep reports as
  "Binary file … matches" — see the note under *What I did not verify*), and
  `guard.ai_audit_chain_broken` is registered at `isthmus/ai_guard_registry.ts:796-810`,
  severity `critical`, with `guardFile: 'src/services/ai_audit_anomaly_watcher.ts'`.
  Wiring the existing emitter rather than registering a new guard is the right call.
  The early-return they flag is real: `if (result.ok || !result.break) return`
  (ai_audit_anomaly_watcher.ts:163), so fix-order row 3 is correct and load-bearing.
- **Hardwires something**: minor. `source: 'retention' | 'replication'` is a closed union,
  which is the house form — but it **collides with their own open decision 1**: if
  `verify` persists its own checkpoint on a clean walk, that is a third source not in the
  union, and the union will need widening in the same change the decision is taken.
- **Mutant is real**: **NO for the guard, yes for the spec.** The new behavioural spec
  (`security_ai_audit_verify_anchored.spec.ts`, delete rows above seq 40 with a checkpoint
  at 100) does go red against today's code — their claim that
  `behavior_ai_audit_verify.spec.ts` has no such case is accurate (I read all nine tests:
  five interior-tamper cases at :51-93 and four seeded cases at :96-141, none empty, none
  truncated). But the named **architectural** guard — "a new `@architecture/boundaries`
  spec asserting `AiAuditVerifyResult`'s success member carries `anchor`" — is an
  existence check on a type member. Plant the self-synthesized anchor above and that
  spec stays green: the member is present, it is just a lie. This is the
  "existence check that still finds the symbol" form.
- **Finding**: two. (1) The inexpressibility bypass above — the anchor must be
  brand-minted from the `anchors` seam or the whole cluster-1 mechanism reduces to a
  convention. (2) **The invariant does not cover the shape it is filed against for the
  all-tenants sweep.** `tenant:ai:audit:verify` with no `--tenant` is the documented
  default, and #182-impact and #191 both file the whole-tenant-wipe case at writer:549
  ("that tenant simply contributes no rows to the walk" / "an all-tenants verify never
  learns the tenant ever existed"). A single `anchor: AiAuditAnchorEvidence` on one result
  object cannot certify N tenants, and the fold at :514-548 never visits an anchored
  tenant that contributed zero rows. Closing this needs an explicit reconciliation pass
  over the anchor map's keys, which the mechanism does not specify and the mutant test
  does not exercise.

### D6-I3: There is exactly one way to read `ai_audit_logs`, and it is a keyset pager

- **Inexpressibility holds**: **NO**, on two counts, and one of them falsifies the
  invariant's statement rather than just its guard.
  (1) The absolute claim "every read of the chain table in `packages/ai/src` goes through
  one exported async generator" is contradicted on day one by
  `packages/ai/src/services/ai_audit_check.ts:71` (`SELECT to_regclass(?)` over
  `qualifyBackofficeTable(deps.schemaName, AI_AUDIT_TABLE)`) and **:145-155**
  (`SELECT h.tenant_id, h.head_seq - COALESCE(...) FROM (SELECT tenant_id, MAX(seq) AS head_seq FROM ${auditTable} GROUP BY tenant_id) h LEFT JOIN …`).
  Both are aggregates that a keyset pager cannot express and that must not be paged.
  So the invariant needs an allowlist for `ai_audit_check.ts`, and an allowlist is the
  thing the invariant exists to avoid.
  (2) The ban pattern is textually inert. They name "`FROM ${...AI_AUDIT_TABLE...}` / a
  literal `ai_audit_logs` in a `rawQuery`". **No SQL string in the tree has either
  shape.** The writer interpolates a private field (`FROM ${this.#table}`,
  ai_audit_writer.ts:506-508, with `#table` assigned once at :434), the reader does the
  same (:212, :247), and the doctor uses a local `const auditTable` (:145). `grep -rn "ai_audit_logs" packages/ai/src`
  returns **six hits, all in docblocks and comments** — zero in a query. A guard written
  to the letter of this invariant passes over the very SELECT it was written to ban.
- **Rebuilds something that ships**: no — and the "extract and reuse `exportStream`" call
  is right. Control grep: `grep -rn "DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE" packages/ai/src`
  resolves to the constant plus its users, and `exportStream` at
  ai_audit_reader.ts:227-258 is a correct keyset pager with the `(tenant_id, seq) > (?, ?)`
  cursor and a short-page early return.
- **Hardwires something**: no. `DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE` is already a
  `DEFAULT_*` constant.
- **Mutant is real**: for the performance spec, yes — the existing
  `performance_ai_audit_writer_bounded_queries.spec.ts` does not touch `verify`, so their
  "stays green" claim holds. For `check-ai-invariant-15.mjs --self-test`, **no**: with the
  ban pattern as written the self-test would be built around a synthetic string
  (`FROM ai_audit_logs`) that does not occur in the real file it claims to cover — the
  "synthetic source hand-typed with no tie to the real file" form. The correct ban is on
  a `rawQuery` whose template interpolates any binding whose initializer is
  `qualifyBackofficeTable(..., AI_AUDIT_TABLE)`, which is an AST question, not a grep one.
- **Finding**: the invariant's absolute statement is false against `ai_audit_check.ts:71,145`,
  and the guard's stated pattern matches nothing that exists. Both need restating before
  this is executable.

### D6-I4: A high-water mark can only move forward, and the database enforces it

- **Inexpressibility holds**: yes, with their stated residual (a superuser can drop the
  trigger). The `ON CONFLICT … WHERE EXCLUDED.last_seq > <table>.last_seq` plus a
  `BEFORE UPDATE` trigger is the right pair, and the 0001 stub does carry the
  `RAISE EXCEPTION` trigger pattern they point at.
- **Rebuilds something that ships**: no. Verified `writeCheckpoint`
  (ai_audit_reader.ts:299-309) is an unconditional `DO UPDATE SET last_seq = EXCLUDED.last_seq`,
  and the 0003 stub does say "Deliberately NOT append-only (unlike ai_audit_logs): a
  checkpoint is UPSERTED" at line 14.
- **Hardwires something**: **YES, and it collides.** The proposed
  `stubs/migrations/0007_ai_audit_checkpoints_monotonic.stub` uses an ordinal that is
  **already occupied**: `packages/ai/stubs/migrations/0007_create_ai_extraction_feedback_table.stub`
  ships today. Satellite stubs are published by `readdir().sort()` (documented in
  `scripts/check-migration-order.mjs:24-25`), so two `0007_` files is exactly the ordering
  hazard that script exists to catch. The new stub must be `0008_`.
- **Mutant is real**: **half.** The named unit mutant is self-defeating:
  "`writeCheckpoint(9) then writeCheckpoint(3) leaves the mark at 9` (drives the recording
  fake and asserts the SQL carries the `WHERE EXCLUDED` guard)". A recording fake cannot
  leave a mark anywhere — the only assertable half is the SQL substring, which is an
  existence check that a wrong-but-present guard (`WHERE EXCLUDED.last_seq > 0`) satisfies
  while the mark still rewinds. The existing spec they say stays green
  (`security_ai_audit_reader.spec.ts:218-232`) is exactly this shape today — it asserts
  `on conflict` is present and the bindings are `['t1', 9, 'def']`. The real-PG
  integration spec is the one that carries the weight, and it is genuinely new work.
- **Finding**: three. (1) Ordinal collision at `0007_`. (2) **The named guard does not
  exist as described**: "`scripts/check-satellite-migrations.mjs` already pins ordinal
  ordering for the new stub" is false — that script audits `lasagnaSatellite.perTenantMigrations`
  against tsconfig `include`/`outDir` (its own header, lines 3-16) and never looks at
  `stubs/migrations`. The script that reasons about publish order is
  `scripts/check-migration-order.mjs`, and it checks dependency order, not ordinal
  uniqueness. (3) **The fail posture is not delivered by either mechanism.** "A backdated
  `tenant:ai:audit:archive --to` run … now errors instead of destroying the record …
  and the command reports that the checkpoint was not advanced" — with the `WHERE
  EXCLUDED` clause the UPDATE is simply filtered out, no `BEFORE UPDATE` trigger fires,
  nothing raises, and `writeCheckpoint` returns `Promise<void>` discarding the rawQuery
  result (ai_audit_reader.ts:299-309). Reporting "not advanced" requires returning the
  row count and threading it into `ai_audit_archive.ts`, which the mechanism does not
  specify. As written this is a **discarded return value** — one of the named inert forms.

### D6-I5: The value the checksum covers and the value the INSERT binds are the same object

- **Inexpressibility holds**: mostly yes, with two caveats they do not state. The brand
  does make `entryColumns(<un-normalized row>)` a compile error, and that is a real
  mechanism. Caveat 1: `verify` calls `auditChecksum(rowFromDb(dbRow), seq, storedPrev)`
  at ai_audit_writer.ts:541, so re-typing `canonicalAuditFields` forces `rowFromDb`
  (:401) to become a **second minter** of the brand — at which point "produced only by
  `normalizeAuditRow`" is no longer true, and normalizing a row read back from the DB is
  a live hazard (it would truncate a stored value at verify time and mask exactly the
  divergence the invariant exists to catch). Caveat 2: `entry as NormalizedAuditRow`
  compiles, and this repo has no cast guard.
- **Rebuilds something that ships**: no. `nullableInt` (writer:311-317) truncs only the
  hashed copy; `entryColumns` (writer:680-706) binds `entry.estimatedCostMicros` raw.
  Their "closes it for all 26 columns" is right — `tokens`, `fragments`,
  `embeddingsCount`, `dimension`, `matchCount` all go through `Number(x) || 0` in
  `CANONICAL_FIELD_SETS[1]` (writer:268-289) and bind raw at :692-696.
  Their correction of the pack's docblock line (the "byte-identical" text is at :251-256
  on `CANONICAL_FIELD_SETS`, not on `nullableInt`) matches what I read.
- **Hardwires something**: no — `Math.trunc` matches the existing `nullableInt` idiom.
- **Mutant is real**: for the checksum spec, **yes**. For the guard, **NO**: "a
  `@architecture/boundaries` spec that every member of `AI_AUDIT_COLUMNS` is read from the
  normalized row (a key-set comparison, so a new column cannot be added to the INSERT
  without going through normalization)" is a key-set comparison — it proves the *key* is
  read off a normalized object, not that `normalizeAuditRow` *truncates* it. Add a
  27th numeric column, spread it through `normalizeAuditRow` untouched, and the key-set
  spec is green while the new column binds raw. This is the "structural scan asserting a
  validator is WIRED while the depth of what it measures is delegated" form, called out
  by name in the brief.
- **Finding**: the boundary guard is inert for the growth case the invariant exists to
  cover ("all 26 columns rather than the two the finding names"). It needs to compare the
  normalized output against the raw input field-by-field for every numeric column, not
  compare key sets. Secondary: the "additive" claim holds on the *public* surface
  (`src/index.ts:161,168` exports only `AiAuditRow`/`AiAuditEntry`/`AI_AUDIT_OPS`/`AI_AUDIT_OUTCOMES`;
  `auditChecksum` and `canonicalAuditFields` are not in `package.json` `exports`), but it
  understates the in-tree churn: ten spec files and `tests/helpers/real_audit_pg.ts:277`
  call `auditChecksum` with hand-built rows and would all stop compiling.

### D6-I6: The off-box anchoring rail has a declared posture and a counted outcome, and cannot be silent

- **Inexpressibility holds**: yes as far as they claim it, and their self-assessment
  ("D6-I6 is the weakest … it makes the failure OBSERVABLE, it does not make it
  impossible for an operator to ignore the counter") is accurate. The counting is
  mechanically sound: `executeExtension` **rethrows** (packages/core/src/services/extensions/execute_extension.ts:131-134),
  so `Promise.allSettled` at ai_audit_writer.ts:621 really does see rejections, and
  `ExtensionTimeoutError` is distinguishable, so a `timedOut` split is computable.
- **Rebuilds something that ships**: no. Verified: no `guard.ai_audit_anchor*` /
  `ai_audit_unanchored` exists anywhere in `packages/ai/src` or `scripts/`
  (control grep: `emitAiGuardEvent(` → 87 hits; the anchor patterns → 0). The kernel
  twin at `packages/core/src/services/audit_log_service.ts:85-100` does count rejections
  and warn with `{ failed, total }`, exactly as claimed. The registry has **51** entries,
  so no stale-ledger problem here.
- **Hardwires something**: no. `AI_AUDIT_ANCHOR_TIMEOUT_MS` is already a named constant,
  and `AI_AUDIT_ANCHOR_MODE_DEFAULT` follows the house form.
  One internal inconsistency: the Already-ships row says "do not invent a second
  accounting shape", and then the mechanism invents one — the kernel counts only
  `failed`/`total`, while `AnchorFanoutOutcome` adds `timedOut`. That is defensible, but
  it is not "copying the kernel".
- **Mutant is real**: **NO, twice.**
  (a) "point a destination at a `write()` that always rejects, and a second at one that
  exceeds the deadline … asserts `guard.ai_audit_anchor_failed` fired once with
  `failed: 2`". The file's existing double is `const runNow = <T>(fn: () => Promise<T>) => fn()`
  (behavior_ai_audit_anchor_best_effort.spec.ts:10), and the existing throwing destination
  throws **synchronously** from `write()` (:26-28). Under `runNow`, `fn()` throws inside
  the `destinations.map(...)` callback at ai_audit_writer.ts:620-627, so `Promise.allSettled`
  is never reached and the throw lands in the **outer** `#anchorSafe` catch. A new spec
  reusing this file's idiom would observe `failed: 0` plus one outer-catch emission, not
  `failed: 2`. It only counts correctly under the real async `executeExtension`. Likewise
  `timedOut` cannot be exercised by `runNow` at all, and a hand-rolled fake that rejects
  with a plain `Error` classifies as `failed`, not `timedOut` — so that field's assertion
  would be self-referential.
  (b) The prescribed fix trips the guard it extends. `scripts/check-no-silent-catch.mjs`'s
  `HANDLED` regex is
  `/\blogger\b|console\.|emitIsthmusEvent\(|emitMetric\(|warnMetrics\(|\bthrow\b|\?\.(?:error|warn|info|critical|fatal|debug)\(/`
  — it does **not** recognise `emitAiGuardEvent(`, which is the AI package's emission
  primitive (87 call sites). A catch body that emits `guard.ai_audit_anchor_failed` and
  nothing else is still reported as a silent catch. The regex must be widened in the same
  change, and the analysis does not say so.
- **Finding**: three. (1) and (2) above. (3) **The doc half of this invariant has no
  guard.** The Guard line names "`check-docs-code.mjs` catching the amended
  `docs/guides/satellites/ai.md:1506-1508` claim". That script "extracts every ```ts /
  ```typescript fence from docs/**/*.md and type-checks it" (its own header, lines 3-4);
  the claim in question is **prose** — "so a slow or throwing destination never affects
  the committed row or the request" at ai.md:1505-1508 — and no code fence is involved.
  Since the panel refuted the latency framing of #185 outright, this doc sentence is the
  entire surviving residue of location writer:475, and it would ship with nothing red if
  it drifted back.

### D6-I7: Principal attribution is a keyed, tenant-scoped MAC with an explicit version, and the raw-digest form is not callable

- **Inexpressibility holds**: **NO** at the level claimed. Removing the one-argument
  export does stop *that call*, and the 15 call sites are real
  (`grep -rn "hashAuditPrincipal" packages/ai/src` → 26 lines across 11 files, of which 15
  are calls). But two paths reconstruct the defect without touching `audit_seam.ts`:
  (1) `AiAuditRow.principalHash` is `readonly string | null` (ai_audit_writer.ts:156) and
  the writer binds whatever a caller puts there (`principal_hash: entry.principalHash`,
  :688) and hashes it (`row.principalHash ?? null`, :278). Any caller can compute a bare
  `createHash('sha256').update(principal).digest('hex')` in its own file and hand it over;
  nothing in the writer can tell a MAC from a digest.
  (2) The reintroduction guard is scoped to one file — "no `createHash('sha256')` over a
  bare principal in `src/gateway/audit_seam.ts`". There are **eleven** `createHash('sha256')`
  sites in `packages/ai/src` today, and one is already an unkeyed digest over an
  identifier-shaped value in a different file: `services/companion_session.ts:545`
  (`createHash('sha256').update(sessionId).digest('hex')`). A single-file guard cannot
  see a re-derivation written next to any of the other ten.
  Their honest limits (irreversible only for post-change rows, key-holder can still
  reverse) are accurate, and the fix-order row on `deleteByActor`/`countByActor`
  (vector_store_service.ts:389,494) / `tenant_ai_purge.ts:154` is correct and important —
  I confirmed the purge command derives the selector at call time.
- **Rebuilds something that ships**: no. The HKDF idiom is genuinely in-house
  (`grep -rn "hkdfSync" packages/ai/src` → 6 hits across 5 files, matching their count),
  and `conversation_memory_service.ts:168` is the tenant-scoped precedent they cite.
  `scripts/check-ai-invariant-5.mjs` does carry `'principal_hash'` in its
  `ALLOWED_COLUMNS` (line 79, enforced at :305-307), so their "must be taught about a
  version companion" note is right.
- **Hardwires something**: no. `hashVersion` is the anti-hardwiring mechanism.
- **Mutant is real**: for the isolation spec (same principal, two tenants, different
  digests), **yes**. For the architectural spec, **no** — see the single-file scope above;
  planting the defect in `ai_chat_controller.ts` leaves it green. Their observation that
  `security_audit_seam_non_pii_fields.spec.ts:134` pins the *opposite* property today is
  a good catch and correctly framed as evidence the current behaviour was deliberate.
- **Finding**: the "not callable" claim needs the row type to carry the brand too
  (`principalHash: PrincipalMac`), or the guard needs package-wide scope over
  `createHash('sha256')` with an allowlist keyed to non-identifier inputs. As specified,
  the raw-digest form is not *exported*, which is weaker than "not callable".

## Coverage quality audit

Not re-counting rows (they are machine-checked). Judging quality, four rows are covered
only nominally:

- **`ai_audit_writer.ts:475` → D6-I6.** After the panel refuted the design-principle
  framing of #185, the only surviving residue is the contract mismatch with
  `docs/guides/satellites/ai.md:1505-1508`. The invariant's answer is "amend the doc" plus
  a guard (`check-docs-code.mjs`) that structurally cannot read the amended sentence. So
  this location is covered by an unguarded prose edit.
- **`ai_audit_writer.ts:506` → D6-I3.** The mechanism whose guard bans a text pattern that
  occurs nowhere, and whose absolute statement is already violated by
  `ai_audit_check.ts:71,145`. The extract-and-reuse of `exportStream` is real work and
  will fix the OOM; the *invariant* around it will not hold.
- **`ai_audit_reader.ts:306` → D6-I4.** Covered in mechanism, but the stated fail posture
  ("errors … reports that the checkpoint was not advanced") is not produced by either
  half, the unit mutant is a SQL-substring existence check, and the migration ordinal
  collides with a shipped stub.
- **`ai_audit_writer.ts:549` → D6-I2.** Covered for the single-tenant seeded-truncation
  case only. The whole-tenant-wipe-during-an-all-tenants-sweep shape — filed at this same
  line by #182's impact reviewer and by #191's claim — is not reachable by a fold that
  only visits rows that exist, and a singular `anchor` field cannot certify a sweep. And
  the mechanism's inexpressibility is refuted above, so the *type* half of the coverage is
  currently a convention.

`audit_seam.ts:374 → D6-I7`, `writer:598 → D6-I6` and `writer:702 → D6-I5` are
substantively covered; the notes attached to each in their table are accurate, including
the correctly-scoped honesty bound on already-written digests.

## What the analysis MISSED

1. **A FIFTH dead consumption path, and it is the one a host would trust.**
   `config.ai.audit.verify.schedule` (define_config.ts:348-355) is boot-validated
   (validate_config.ts:2087-2098, through `fail()`) and its docblock promises: "If you
   prefer wiring the core scheduler, `schedule` is a VALIDATED cron field (never a source
   literal); a scheduled verify that finds a break emits `guard.ai_audit_chain_broken`
   (critical)." **Nothing consumes it.** A case-insensitive search for `schedul` across
   `packages/ai/src` and `packages/ai/providers` returns only the validator, docblocks and
   operator-facing message strings — no `TenantSchedulerService`, no `registerSchedule`,
   no reader of `audit.verify`. This is R4 in its purest form (validated, documented, read
   by nothing), it is the *only* place in the package that names "scheduled verify", and
   `reportScheduledVerify`'s own docblock is written for it. D6-I2 wires
   `reportScheduledVerify` into `src/commands/ai_audit_verify.ts` — the command path —
   which leaves this config field just as dead and its documented promise just as false.
   The document's headline says "four consumption paths are dead code"; it is five.

2. **The above-head fingerprint fix has no invariant.** The document's own headline calls
   the two clamps ("`Math.max(0, head - replicated)`" at audit_replication.ts:153 and the
   doctor's `WHERE h.head_seq > COALESCE(c.last_replicated_seq, 0)` at ai_audit_check.ts:154)
   the "second-order damage" and R6's second confirmation. It then appears **only** as a
   fix-order precondition. No invariant owns it: no mechanism, no fail posture, no guard,
   no mutant, no location row. Half of the document's own thesis is unassigned work.

3. **Fixing that `WHERE` clause is not enough, and the analysis's framing hides why.**
   The doctor's lag query (ai_audit_check.ts:148-155) is
   `FROM (SELECT tenant_id, MAX(seq) AS head_seq FROM ${auditTable} GROUP BY tenant_id) h
   LEFT JOIN ${replicationTable} c ON c.tenant_id = h.tenant_id`. The derived table `h` is
   driven **from the chain table** — the store the tamper edited. A tenant whose rows are
   all deleted produces no row in `h` at all and is dropped **before** the `WHERE` clause
   is evaluated, so relaxing the `WHERE` still cannot see a wholesale wipe. Worse, with no
   other tenant lagging, `behind.length === 0` and the check emits
   `ai_audit_replication_current`: *"every tenant with AI audit rows is fully replicated
   off-site"* (:180-186) — literally true and operationally a lie. The join must be driven
   from the replication checkpoint table (the one the delete left standing), which is a
   different fix from the one the fix-order row names.

4. **`check-no-silent-catch.mjs` will reject D6-I6's own fix** — its `HANDLED` regex has no
   arm for `emitAiGuardEvent(`. Detailed under D6-I6.

5. **Two more unparsed producers of `AiAuditQueryFilter.from`/`.to`** at
   `ai_audit_export.ts:92-93` and `ai_audit_archive.ts:112-113`, both `@flags.string`.
   D6-I1's brand catches them at compile time; the document does not mention them, and the
   cheapest way to silence the resulting error is an `as IsoInstant` cast.

6. **A false "already ships"-class claim inside D6-I4's Guard line**:
   "`scripts/check-satellite-migrations.mjs` already pins ordinal ordering for the new
   stub". It does not — that script audits per-tenant migration tsconfig wiring. Every row
   of the actual *Already ships* table, by contrast, checked out: I verified
   `authorizeAuditRead` (access_gate.ts:92), `#assertScope` (ai_audit_reader.ts:180-192),
   the derived `AI_AUDIT_OPS`/`AI_AUDIT_OUTCOMES` (controller:41-42, reader:86-87),
   `exportStream`'s keyset pager (:227-258), `clampInt` (:90-94), the `fromSeq`
   drop-not-bind (:427-433), the 0001 stub's `RAISE EXCEPTION` triggers,
   `guard.ai_audit_write_failed` (writer:463 + registry), the `guard.ai_audit_chain_broken`
   registry entry (ai_guard_registry.ts:796-810) with no production caller, the
   `Record<AiAuditFieldsVersion, …>` field sets (writer:268-305), the kernel's counted
   fan-out (core audit_log_service.ts:85-100), `check-no-silent-catch.mjs`'s eleven scoped
   core files (exact count correct), the `ai_audit` doctor check, and the HKDF idiom.
   That table is in good shape; the stale claim is in D6-I4's body.

7. **A caveat on the document's evidentiary method.** `packages/ai/src/services/ai_audit_anomaly_watcher.ts`
   and `packages/ai/src/constants.ts` contain literal NUL bytes inside template strings
   (e.g. the map key at anomaly_watcher.ts ~:130, `` `${trip.tenantId}\0${…}` `` written as
   a raw byte), so GNU grep classifies both as **binary** and prints "Binary file … matches"
   with no line and no count. The document's "`reportScheduledVerify` returns 1 (its own
   definition)" was read off exactly such a line. The conclusion happens to be right, but
   any future grep-based control over `packages/ai/src` that parses `file:line:content`
   will silently drop these two files — and `constants.ts` is where `AI_AUDIT_TABLE` is
   *defined*, i.e. the first file D6-I3's proposed guard must read. The established
   `check-ai-invariant-*.mjs` scripts use `readFileSync` and are immune; a guard written
   with `grep`/`rg` output would not be.

## What I did not verify

I read files; I ran no test suite, no `npm run check`, no `npm run gate`, no build. Every
line number and count above comes from reading the working tree at `e861abd` with
`packages/ai` clean apart from an untracked `bash.exe.stackdump`.

Specifically:
- I did **not** run `behavior_ai_audit_verify.spec.ts`, `security_ai_audit_controller_gate.spec.ts`,
  `behavior_ai_audit_anchor_best_effort.spec.ts` or any real-PG integration spec. My
  mutant verdicts are read off the spec sources (which I read in full) and the production
  sources they drive, not off a red/green run.
- I did **not** execute `scripts/check-no-silent-catch.mjs`; the `emitAiGuardEvent`
  conclusion is read off its `HANDLED` regex literal (lines ~38-46) and the fact that
  `emitAiGuardEvent(` matches none of its alternatives.
- I did **not** empirically confirm that qs turns `?outcome=a&outcome=b` into an array in
  this AdonisJS version; I took the panel's confirmed correction on that.
- I did **not** trace whether a *host* app could wire `config.ai.audit.verify.schedule`
  itself through core's scheduler; my claim is only that nothing in `packages/ai` reads
  it, which is what makes the field's docblock promise false as shipped.
- Control greps used: `grep -rn "emitAiGuardEvent(" packages/ai/src` → 87 (the
  known-good symbol, matching the document's own count) and
  `grep -rn "hkdfSync" packages/ai/src` → 6; against those,
  `readCheckpoints` → 1 src hit, `readCheckpoint(` → 1 src hit + 2 spec hits,
  `reportScheduledVerify` → 1 src file (binary-flagged) + 2 spec files,
  `seedFor` → 4 src hits (all inside the writer) + 3 spec hits,
  `request.input(` → 9, all in `ai_audit_controller.ts`,
  `hashAuditPrincipal` → 26 src lines / 11 files,
  `ai_audit_logs` literal in src → 6, all in comments,
  `createHash('sha256')` in src → 11.
