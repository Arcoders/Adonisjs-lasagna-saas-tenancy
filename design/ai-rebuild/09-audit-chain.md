# 09 The audit chain: an anchor nothing can mint, and a mark that only moves forward

Ten locations: three high, six medium, and one low the cross-correlation pass raised to high because
the low one is the precondition for the highest. The diagnosis is one sentence. **The write half of
the audit chain shipped and is guarded; the consumption half was built, validated, documented, and
wired to nothing.** This rail owns the second of the five orderings in `19-execution.md` section 1,
argued in section 5 from the code rather than quoted. Its wave is 8.

## 1. What already ships

`design/ai-enterprise-hardening/00-foundation.md` section 3 lists audit consumption as an open gap
with "no read/query API, no export, no incremental verify, no retention story". `00-foundation.md`
section 3c corrects it at `e861abd`: the reader, `commands/ai_audit_archive.ts` and
`commands/ai_audit_replicate.ts` all ship, with two checkpoint tables. **A plan quoting that older
section verbatim would propose building a surface that exists.**

- **The append path is complete and guarded**: `guard.ai_audit_write_failed` on a write failure
  (`ai_audit_writer.ts:463`), canonical field sets already a `Record<AiAuditFieldsVersion, ...>`
  (`:268-305`) with `fieldsVersion` required at construction, and `AI_AUDIT_COLUMNS` already a closed
  `as const` array (`:212-240`) that three mechanisms below extend rather than replace. The rows are
  immutable at the database, not by convention:
  `stubs/migrations/0001_create_ai_audit_logs_table.stub:62-75` carries `RAISE EXCEPTION` triggers on
  UPDATE and DELETE, and A4 copies that pattern onto the checkpoint tables.
- **The read surface is gated and scoped twice**, by `authorizeAuditRead` (`gateway/access_gate.ts:92`)
  at `ai_audit_controller.ts:71-72` and `#assertScope` (`ai_audit_reader.ts:180-192`) over a tenant
  pinned at `:85`; `clampInt` (`:90-94`) already defaults a non-integer page and `fromSeq` is dropped
  rather than bound when absent (`:427-433`). A1 touches none of it, and `exportStream` (`:227-258`)
  is already a correct keyset pager, so A3's row-yielding half is extract-and-reuse.
- **The checkpoint table is written and its readers are mostly dead.** `writeCheckpoint` (`:299`) is
  called from `commands/ai_audit_archive.ts:143`; `readCheckpoint` (`:262`) has zero production callers
  and only a unit spec; `readCheckpoints` (`:276`) is referenced nowhere at all, not even by a spec.
  **`readReplicationCheckpoint` (`:317`) is live**, consumed at `services/ai_audit_replicator.ts:107`
  against a different table, so a rebuild that greps for "checkpoint" and prunes kills working off-site
  replication resume.
- **The critical guard is registered with no caller**, `guard.ai_audit_chain_broken` at
  `isthmus/ai_guard_registry.ts:795-810`, and A2 gives it one.
- **The kernel is the model for the anchoring rail**: core awaits its destinations inline
  (`packages/core/src/services/audit_log_service.ts:61`) and counts rejections (`:85-100`), and
  `executeExtension` rethrows a distinguishable `ExtensionTimeoutError`
  (`packages/core/src/services/extensions/execute_extension.ts:131-134`), which makes A6's `timedOut`
  split derivable rather than invented. Keyed derivation is equally in-house, six `hkdfSync` sites with
  `services/conversation_memory_service.ts:168` the tenant-scoped precedent, so A7 adds no cryptography.

## 2. The gap

**`verify` returns `{ ok: true, checked }` from a fold that only ever visits rows that exist**
(`ai_audit_writer.ts:549`). Truncate the tail, wipe a tenant's rows entirely, or empty the table, and
the answer is the one an intact chain gets. The detector is a hash walk with nothing outside the walked
store to walk toward.

The material that would fix it is persisted and ignored. Four consumption paths were dead when this
rail was first analysed, and the review found a fifth, the one a host would trust most:
`config.ai.audit.verify.schedule` is declared at `define_config.ts:348-355`, boot-validated through
`fail()` at `validate_config.ts:2087-2098`, documented as emitting the critical guard on a break, and
read by nothing. `providers/ai_provider.ts` has no scheduler wiring at all.

The second-order damage is what makes the first survivable. Both readers of the replication position
clamp "the replicated mark is above the surviving head" into "zero lag":
`Math.max(0, headSeq - replicatedSeq)` at `audit_replication.ts:153`, the clamp argued in the comment
at `:146-152`, and the doctor's query at `ai_audit_check.ts:145-155`. Worse than the clamp is the join:
that query's derived table is driven **from the chain table** (`:150-152`), so a wiped tenant produces
no row and is dropped before the `WHERE` is evaluated, `behind.length === 0`, and the doctor prints
"every tenant with AI audit rows is fully replicated off-site" (`:174-186`). Literally true,
operationally a lie, and it is the signal an operator believes over a new verdict.

Two panel corrections narrow the claims. The array-shape hole at `ai_audit_controller.ts:59` is a
wrong-answer defect and not an isolation defect, because the tenant is pinned and re-asserted; and the
"violates a design principle" framing of the inline anchor await at `ai_audit_writer.ts:475` was refuted
outright, since the kernel awaits identically, leaving a contract mismatch with
`docs/guides/satellites/ai.md:1505-1508` as the whole residue. The panel also dropped the
"links a person across tenants" consequence of the unkeyed principal digest, because a per-tenant
`users.id` collides across tenants by construction; what survives is that the immutable row holds a
recoverable identifier, against `docs/guides/satellites/ai.md:1420-1423` saying it holds none.

## 3. The invariants

A*n* is D6-I*n* in `analysis/D6-audit-chain-final.md`, so A3 is D6-I3 and other documents cross
reference by that id. All eight are here; three carry the rail's weight and are fielded in full, the
rest compress into argued prose. Two new scans appear below, `scripts/check-ai-invariant-15.mjs` and
`-16.mjs`, taking the next free ordinals in a family that today holds twelve files numbered 1, 2, 4, 5
and 7 through 14; they are not a fifteenth and sixteenth published invariant.

### A1. One parser turns a request into an audit query, and a time bound is a branded value

`parseAuditQuery(ctx)` in a new `gateway/audit_query.ts` becomes the only producer of an audit query:
every input shape maps to a typed value or a thrown `AIException('invalid_request')`, with no "returned
undefined because I did not recognise the shape" arm. `narrow()` moves there and loses its
`typeof raw !== 'string'` early return (`ai_audit_controller.ts:59`). The mechanism is **a branded
type** plus **a source scan**: `AiAuditQueryFilter.from` and `.to` become `IsoInstant`, minted only by
`parseIsoInstant` over a module-private `unique symbol`, and `check-ai-invariant-15.mjs` bans
`request.input(` outside that module **with no allowlist**, possible only because all nine sites are in
one controller and all nine move. `request.body(` is deliberately not banned: seven legitimate sites
already feed `parse*Body` parsers, and an allowlist a new controller can be added to is not a
reintroduction guard.

The brand follows the type rather than the route, which is why the entry-point framing was wrong: it
also lands on `commands/ai_audit_export.ts:92-93` and `commands/ai_audit_archive.ts:112-113`, two
`@flags.string` producers binding straight into `occurred_at >= ?`, whose cheapest escape is
`as IsoInstant`, so this invariant does not exist without `check-ai-invariant-16.mjs`. Fail-closed: a
malformed filter is a 400 on an admin default-deny endpoint, never a widened query.

**Mutant:** plant the early return back and a new case driving
`fakeCtx({ outcome: ['completed','intent'] })` goes red on `calls.length === 0`, where the existing case
at `security_ai_audit_controller_gate.spec.ts:104-121` uses a plain string and stays green against
exactly that, which is the inert guard this replaces; separately re-widen the field to `string` and
`npm run gate -- ai` must fail, or the brand is decoration. **Null mutant:** rename the local `raw` to
`value` and add a comment naming the banned call. **Additive at HTTP**, breaking for a programmatic
caller of `AiAuditReader.query` and for the two commands, which is what a brand buys and an optional
field cannot. Closes `ai_audit_controller.ts:59`, `:80`, `:89`.

### A2. The intact verdict is minted by a reconciliation against persisted anchors, and the fold that walks the rows cannot mint one

**Statement.** `AiAuditVerifyResult` becomes a three-member union, `intact`, `unanchored`, `broken`.
`intact` carries a `reconciliation` produced by one function, `reconcile(anchors, walk)` in a new
`services/audit_anchor.ts`, and `AnchorSet` is minted only by `loadAnchorSet(deps)`, which reads the two
checkpoint tables. **`reconcile` iterates the anchor set's keys, not the walked tenants**: an anchored
tenant the walk never reached, or reached below its anchor, is `broken` with `reason: 'missing_head'`.
An empty anchor set is `unanchored`; zero rows is never `intact`. `AiAuditWriter.verify` is renamed to a
free function `verifyChain(pages, anchors)` in `services/audit_chain_verify.ts`, holding no client.

**Altitude.** One type change and one wiring change replace four patches, make the dead consumption
paths live as a by-product, and cover the whole-tenant wipe during an all-tenants sweep, which no
per-row fold can reach because it never visits a tenant that contributed nothing. The fifth dead path
goes with them, since `config.ai.audit.verify.schedule` becomes the provider's registration of the
scheduled verify.

**Mechanism**: **a sole constructor plus a source scan**, over **a branded type**, with
**`Record<(typeof CLOSED_ARRAY)[number], V>`** at the command. `ANCHORED` and `RECONCILED` are
module-private `unique symbol`s in `audit_anchor.ts`, `audit_chain_verify.ts` imports neither minter nor
any database type, and `check-ai-invariant-16.mjs` bans `as AnchorSet`, `as AnchorReconciliation` and
`as unknown as` naming them outside the minting module, which is the shipped `aiMessage()` plus
`check-ai-invariant-14.mjs` precedent applied to a verdict. `commands/ai_audit_verify.ts` reports through
a `Record` keyed on `AI_AUDIT_VERDICTS = ['intact','unanchored','broken'] as const`, each entry carrying
an exit code and an operator line, with no `switch`, because a `default:` arm absorbs a new member
instead of failing and `model_router.ts:772` is the in-tree example.

**Why the pattern becomes inexpressible.** `return { ok: true, checked }` at `ai_audit_writer.ts:549`
stops compiling: producing `intact` requires a reconciliation, whose only producer takes an `AnchorSet`,
whose only producer reads the checkpoint tables, and the fold now lives in a module that can construct
neither and holds no client to read them from. The anchor the review demonstrated, self-synthesized from
the fold's own `prevTenant`, `prevSeq` and `prevChecksum` (`:511-513,545-546`), is not assignable to a
branded type, and the cast that would rescue it fails `npm run check`. **It is not a mechanism against a
deployment that has never archived or replicated:** there the honest answer is `unanchored`, which is
what the type forces the code to say instead of `ok: true`.

**Fail posture.** `broken` is unconditionally fail-closed, exit 1 with `guard.ai_audit_chain_broken`,
because an anchor exists and the chain does not reach it, which has no benign reading. `unanchored` is
fail-open by default with its own line, its own JSON verdict and a `guard.ai_audit_unanchored` signal,
and the boot-validated `config.ai.audit.requireAnchoredVerify` (default `false`) makes it exit 1. Exit 1
by default would fire the documented nightly `verify --json || alert` on every deployment that has wired
neither rail, and an alert that fires every night is an alert an operator turns off; per the house rule
the relaxed arm carries the paired acknowledgement and the existing `ai_audit` doctor check.

**Mutant.** Rows to seq 40 against a checkpoint at seq 100 must report `broken` with
`{ seq: 100, reason: 'missing_head' }` and exit 1; two anchored tenants with one contributing zero rows
must report the same for the absent one, asserted separately because it is the case a row-fold cannot
reach; zero rows with one anchor is `broken`, with zero anchors `unanchored`. Then the compile mutant the
review demands: plant the synthesized reconciliation literal inside `audit_chain_verify.ts` and
`npm run gate -- ai` must fail, then plant it with `as AnchorReconciliation` and the scan's self-test must
fail; if either passes the invariant is a convention and must not ship. `behavior_ai_audit_verify.spec.ts`
stays green against all of them, its nine cases being five interior tampers (`:51-93`) and four seeded
walks (`:96-141`). **Null mutant:** rename `prevTenant` to `currentTenant` and add
`// an anchor is not an AnchorReconciliation` above the return.

**Guard and cost.** The four-step act for `guard.ai_audit_unanchored`, `check-ai-invariant-16.mjs`, the
`Record` over `AI_AUDIT_VERDICTS`, and `check-ai-invariant-15.mjs`'s validated-leaf clause, requiring
every leaf `validate_config.ts` refuses to have a non-validator reader. **Breaking** on the result type,
on the exit code in the `broken` case, and on the rename across all twelve call sites, two in production
and ten in specs; an additive `anchor?: ...` optional field leaves `{ ok: true, checked }` constructible,
which is the exact line the defect lives on. Closes `ai_audit_writer.ts:549`.

### A3. The chain has three declared read kinds, and the fold that verifies it holds no database client

**Statement.** Every `rawQuery` whose SQL names the chain table declares its kind, `paged`, `aggregate`
or `existence`, and the declaration is shape-checked. `paged` reads exist only in a new
`services/audit_chain_read.ts`, exporting one keyset generator at `DEFAULT_AI_AUDIT_EXPORT_BATCH_SIZE`
that `exportStream` and `.query` delegate to; the three reads that must not be paged keep their kinds,
`ai_audit_check.ts:71` (`to_regclass`) as `existence`, `ai_audit_check.ts:145-155` and
`ai_audit_reader.ts:385-392` as `aggregate`. This replaces "add a LIMIT to verify", which bounds one of
the three commands that reach it (`commands/ai_audit_verify.ts:37`, `commands/ai_audit_archive.ts:83`,
`ai_compliance_service.ts:436`) and leaves the next unbounded reader free to be written.

**Mechanism**, two constructs doing two jobs. The compile-forced half is **a field required at
construction**: `verifyChain(pages, anchors)` takes a page source and no `AuditDb`, no client and no
connection name, so **writing a SELECT there is not a lint failure, it is a compile error, because there
is nothing to call `rawQuery` on.** The scan half is `check-ai-invariant-15.mjs`, which **resolves
bindings before it looks for text**: for each file importing `AI_AUDIT_TABLE` it collects every
identifier assigned from `qualifyBackofficeTable(..., AI_AUDIT_TABLE)`, including `this.#table`, then
requires a `// chain-read: <kind>` marker with a reason on every `rawQuery` template interpolating one,
where `paged` is legal only inside `audit_chain_read.ts`, `aggregate` only where the SQL holds an
aggregate call and no `AI_AUDIT_COLUMNS`, and `existence` only for `to_regclass`.

**Why the pattern becomes inexpressible.** The unbounded verify SELECT becomes a compile error, and a new
unbounded row-yielding read elsewhere becomes a `npm run check` failure that cannot be silenced by picking
a different kind. What stays evadable is an author who assembles the table name in a way the resolver does
not recognise, which is why an unparseable construction in a file importing the constant is a violation
rather than a skip, and it sits in the known-uncaught set. Fail-closed on resources: a page boundary means
the fold makes progress and cannot exhaust memory before reporting.

**Mutant.** Give `verifyChain` a `getDb` parameter and plant back the verbatim
`SELECT ${AI_AUDIT_COLUMNS.join(', ')} FROM ${this.#table} ...` from `ai_audit_writer.ts:506-508`, which is
the scan's known-bad fixture, copied from the file it guards; then plant the same SELECT in
`ai_audit_check.ts` annotated `// chain-read: aggregate` and the scan must still go red on the column-list
test, which is the mutant proving the classification is not an allowlist. A new
`performance_ai_audit_verify_paged.spec.ts` asserts N limit-bearing statements for 2N+1 rows and zero
without a limit, where `performance_ai_audit_writer_bounded_queries.spec.ts` counts only one append's three
statements and stays green. **Null mutant:** rename `auditTable` to `chainTable` and add a comment naming
the banned shape; the resolver follows the rename and a comment is not a query site. **Guard:**
`check-ai-invariant-15.mjs` plus the paged spec. **Breaking only through A2**, whose rename it inherits.
Closes `ai_audit_writer.ts:506`.

### A4. A checkpoint write is a planned advance, its three outcomes each have an operator line, and the database refuses a rewind

**Statement.** `writeCheckpoint` and `writeReplicationCheckpoint` become
`advanceCheckpoint(tenantId, advance)`, where the payload is obtainable only from the `advance` member of
the union `planCheckpointAdvance(current, candidate)` returns, the upsert carries
`WHERE EXCLUDED.<seq> > <table>.<seq>`, and a `BEFORE UPDATE` trigger on each table raises when the new
seq is lower. One location, and it is the load-bearing precondition for A2, which is why cluster 1 raises
finding #189 from low to high. It also fixes the reporting defect underneath, since
`commands/ai_audit_archive.ts:142-147` awaits a `Promise<void>` and prints "checkpoint advanced to seq N"
whether or not anything advanced.

**Mechanism**: **`Record<(typeof CLOSED_ARRAY)[number], V>`** for the reporting, **a field required at
construction** for the write, plus DDL. `CHECKPOINT_PLAN_KINDS = ['advance','noop','rewind'] as const`;
the payload is a field of the `advance` member only, so `advanceCheckpoint` cannot be called without
narrowing, and the archive command builds its operator line from a `Record` over those kinds, so a new
kind, or a kind with no line, does not compile, with no `switch` and therefore no `default:` arm. The DDL
is a new additive stub `stubs/migrations/0008_ai_audit_checkpoints_monotonic.stub`, since `0007_` is taken
by the extraction-feedback stub and satellite stubs publish by `readdir().sort()`; nothing guards ordinal
uniqueness today, so this invariant adds that assertion to `scripts/check-migration-order.mjs`, which
already reads that directory. The 0003 stub's line 14 comment ("a checkpoint is UPSERTED forward") is
amended, since upserted forward is precisely the claim nothing enforced.

**Why the pattern becomes inexpressible.** An unconditional overwrite cannot be spelled, because the write
takes a value only the `advance` arm carries; a silent non-advance cannot be spelled, because the reporting
`Record` has entries for `noop` and `rewind` the compiler requires; and no SQL the package or an operator
issues lowers a mark. **The residual, plainly: a superuser can drop this trigger exactly as they can drop
the chain's, so this is impossible from inside the package and loud from outside, not impossible.**
Fail-closed on the record: a backdated `tenant:ai:audit:archive --to <old date>` still writes its file,
because the export is the operator's deliverable, and then reports in the `rewind` entry's own line that
the checkpoint was not advanced and what it still stands at.

**Mutant.** `planCheckpointAdvance({ seq: 9 }, { seq: 3 })` must return `kind: 'rewind'`, as a pure unit
test with no SQL text asserted; deleting the `rewind` entry from the message `Record`, or the member from
`CHECKPOINT_PLAN_KINDS`, must fail `npm run gate -- ai`; and a new
`security_ai_audit_checkpoint_monotonic_real_pg.spec.ts` advances to 9, issues a raw lowering UPDATE and
asserts the trigger raises. That last one carries the weight and has no unit substitute: the first design's
SQL-substring mutant is deleted rather than kept, because `security_ai_audit_reader.spec.ts:218-232` is
that shape today and stays green against a `WHERE EXCLUDED.last_seq > 0` that still rewinds. **Null
mutant:** rename `candidate` to `proposed` and add a comment naming the old unconditional `DO UPDATE SET`.
**Guard:** the real-PG spec, the `Record` over `CHECKPOINT_PLAN_KINDS`, and the ordinal assertion with its
own self-test. **Additive** on the published surface, since the reader's checkpoint methods are not in the
`exports` map; behaviourally breaking only for the backdated-archive flow, which is the defect. Closes
`ai_audit_reader.ts:306`.

### A5. A value cannot be bound into the chain table, or folded into its checksum, unless it went through a coercion minter

`entryColumns` returns `Record<(typeof AI_AUDIT_COLUMNS)[number], AuditBind>` and every entry of
`CANONICAL_FIELD_SETS` returns `readonly AuditBind[]`, where `AuditBind` carries a module-private `unique
symbol` and is produced only by five minters in the writer, one of them today's `nullableInt` (`:311-317`).
The same minter runs on both sides of every column, so the hashed value and the bound value come from one
expression, which closes `writer:702` for all 26 columns rather than the two the finding names: `tokens`,
`fragments`, `embeddings_count`, `dimension`, `match_count`, `latency_ms` and `occurred_at` are coerced in
the canonical fold (`:268-289`) and bound raw at `:680-706`. `estimated_cost_micros: entry.estimatedCostMicros`
stops compiling because a bare `number | null` is not an `AuditBind`, and so does `Number(row.tokens) || 0`
inside a field set. **The growth case is closed by the compiler:** a 27th column cannot be added to either
side without a minter, which the deleted key-set guard could not do, and the `as AuditBind` escape is closed
by `check-ai-invariant-16.mjs`, whose single exemption is `rowFromDb`'s readback line.

It does not force picking the right column's value, since
`estimated_cost_micros: auditNullableInt(entry.actualCostMicros)` typechecks, and that half stays a spec
assertion in `security_ai_audit_chain_checksum.spec.ts`. Fail-open on the value and fail-loud on the
contract, because refusing here turns a host price-book typo into a 503 on every chat and extraction against
that model, which is today's behaviour and worse than recording a value one micro smaller. **Mutants:** bind
the raw value, or a 27th numeric column raw, and `npm run gate -- ai` must fail; the same with a cast and the
scan must fail; append a row with `estimatedCostMicros: 12.5` and the bound value must be `12`. **Null
mutant:** rename `entry` to `row` and swap two adjacent lines of an unordered `Record`. **Additive:**
`AiAuditRow`, `rowFromDb`, `auditChecksum` and `canonicalAuditFields` keep their exact signatures, so the
nine spec files calling `auditChecksum` with hand-built rows keep compiling. Closes `ai_audit_writer.ts:702`.

### A6. The anchoring rail has a declared posture and a counted outcome (honest weak mechanism)

`#anchor` returns `{ attempted, failed, timedOut }`, `#anchorSafe` cannot have an empty catch, and a
non-zero `failed` emits `guard.ai_audit_anchor_failed` plus an `ai_audit_anchor_failures` counter. The
on-request-path posture becomes a named policy on the seam, `AI_AUDIT_ANCHOR_MODE_DEFAULT` with a
boot-validated `config.ai.audit.anchorMode` defaulting to `'inline'` to match the kernel, rather than an
implicit property of where an `await` sits.

**This is an honest weak mechanism, in those words.** It makes the failure observable and makes an empty
catch on this file a `npm run check` failure. It does not make it impossible for an operator to ignore the
counter, and it does not make a broken destination impossible. What it buys is that a permanently broken
SIEM destination stops being invisible on a default deployment with no OTel SDK, which is what the empty
catch at `ai_audit_writer.ts:596-601` and the discarded settle at `:621` produce today, swallowing the
`getDestinations()` and `registry.list()` throws that escape core's telemetry span entirely. The fail-open
on the fan-out is unchanged and now explicit, since the canonical row is already durable and failing the
request buys no integrity. The doc half is scan-enforced, not compile-forced: `check-docs-code.mjs`
typechecks fenced code and structurally cannot read the prose at `docs/guides/satellites/ai.md:1505-1508`,
so that sentence is replaced by one naming `AI_AUDIT_ANCHOR_MODE_DEFAULT`'s literal value, held by a
docs-table pin.

**Mutants:** one rejecting destination and one resolving past the deadline, driven through
`runLikeExtension`, a new async double, must produce the guard once with `{ failed: 1, timedOut: 1 }`; a
throwing `getDestinations` must produce the same guard with `attempted: 0`; a contracts-tier spec must pin
that double against `executeExtension`, without which the `timedOut` assertion is self-referential; and
restoring the empty catch must redden the widened scan. `behavior_ai_audit_anchor_best_effort.spec.ts`
asserts only that the append still resolves, and its `runNow` double (`:10`) with a synchronously throwing
`write()` (`:26-28`) cannot even reach the settle at `:620-627`, so it stays green against all of them and
is reported as an inert guard, not as coverage. **Additive**: `anchorMode` defaults to today's behaviour.
Closes `ai_audit_writer.ts:598` and `:475`.

### A7. A principal digest that is not a tenant-scoped keyed MAC is not assignable to an audit row

`hashAuditPrincipal(principal)` becomes `auditPrincipalMac(tenantId, principal)`, an HMAC-SHA256 over the
tenant id and the principal under a `deriveAiAuditPrincipalMacKey(appKey)` HKDF with the key handle injected
as a seam, and every persisted digest carries a `hashVersion`. Three constructs each do a different job.
**Renaming the symbol** closes the 15 call sites across 11 files at once. **A branded type on the row
field** closes the path the review found underneath, which renaming alone cannot reach:
`AiAuditRow.principalHash` becomes `readonly PrincipalMac | null` and `sourceHash` `SourceMac | null`,
minted only in `gateway/audit_seam.ts`, because any caller could otherwise compute a bare
`createHash('sha256')` digest in its own file and hand it to the row, which the writer binds raw at `:688`
and hashes at `:278`, and nothing in the writer can tell a MAC from a digest. **A source scan** closes the
cast, and the first design's single-file `createHash` spec is deleted rather than weakened, since there are
eleven such sites across ten files.

It does not make the digest un-reversible for the key holder, and it does not retroactively protect digests
already written. Fail-closed at boot: the derivation requires `APP_KEY` and a missing key routes through
`fail()`, because a fallback to an unkeyed hash would reintroduce the defect on exactly the deployments
least likely to notice. **Mutants:** assign a bare digest to the row field in `ai_chat_controller.ts`, and
again with `as PrincipalMac`, and the gate and the scan must fail in turn;
`isolation_principal_hash_differs_across_tenants.spec.ts` must show one principal under two tenant ids
yielding different digests, where `security_audit_seam_non_pii_fields.spec.ts:134` asserts the opposite
today, and rewriting it is part of this invariant and the clearest evidence the current property was pinned
deliberately. **Breaking, and the one place in this rail where additive is not available**: an additive
"also store a keyed digest" leaves the reversible one in the immutable row forever, and it must not land as
a naked algorithm swap. Closes `gateway/audit_seam.ts:374`.

### A8. "The replicated mark is above the surviving head" is its own value, and the query that would show it is driven from the mark

`replicationLag(position)` returning a number becomes `replicationStanding(position)` returning a closed
union of objects, `{ kind: 'current' }`, `{ kind: 'behind', rows }` and `{ kind: 'above_head', excess }`,
and both `readReplicationPositions` (`ai_audit_reader.ts:385-392`) and the doctor's lag query
(`ai_audit_check.ts:145-155`) are driven from the replication checkpoint table with the chain aggregate on
the outer side, so a tenant whose rows are gone still produces a row. The doctor gains an
`ai_audit_replication_above_head` issue at severity `error`. This is the second-order damage the first
design named in its own headline and then left unassigned, and it is what makes A2 believable in the field:
an operator whose verify says `broken` otherwise reads the doctor, sees "fully replicated off-site", and
believes the doctor.

The mechanism is **renaming the symbol** over a closed union of objects. The rename makes all four call
sites fail to resolve (`worstReplicationLag` at `audit_replication.ts:166`, `laggingTenantCount` at `:173`,
the gauge, the doctor check), and returning objects rather than a number means the arithmetic that hid the
state, `Math.max(0, headSeq - replicatedSeq)` at `:153` and `if (lag > worst)` at `:166`, does not
typecheck, so every call site must decide what to do with `above_head` instead of inheriting a clamp.
**This is deliberately not a widened string union**: the repo enables no `strict-boolean-expressions`, so a
widened truthy union keeps compiling and becomes silently always-true, per `00-foundation.md` rule 11.
**The query half is spec-enforced and says so**: nothing in TypeScript sees a join direction, so a rewrite
back to driving from the chain table is caught only by the real-PG spec, and only when the integration tier
runs.

Fail-closed on reporting, because rows confirmed off-site and now gone from this box have no benign reading
a gauge should smooth over. **Mutants:** restore the `Math.max` body, or add a fourth member with no doctor
line, and neither must compile; `security_ai_audit_above_head_real_pg.spec.ts` replicates two tenants,
deletes every row of tenant A with the triggers disabled, and requires the doctor to report the above-head
issue for A and **not** `ai_audit_replication_current`, with `headSeq` coming back `null` rather than
absent through the gauge. That spec is red today. **Breaking** on the name and return type, deliberately,
so every call site re-decides. Closes `audit_replication.ts:153`, `ai_audit_check.ts:154` and
`ai_audit_reader.ts:385`, none of which is a pack location: this invariant exists because the review found
them unassigned.

## 4. What the adversarial review changed

**The rail's headline mechanism was forgeable in one object literal.** The anchor evidence was specified as
a plain structural interface, `{ tenantId, seq, checksum, source }`, while the same document branded
`IsoInstant` one invariant earlier. The fold at `ai_audit_writer.ts:549` already holds `prevTenant`,
`prevSeq` and `prevChecksum` (`:511-513`, updated at `:545-546`), so it could synthesize its own anchor from
the rows it had just walked, typecheck, and reproduce today's exact false green, with the named boundary
guard still green because the member was present and merely a lie. That is trap four of `00-foundation.md`
section 4, caught live inside this design, and the guard was deleted rather than reworded, because an
existence check on a type member is precisely the form that keeps a promise while removing the evidence it
was empty.

**A totality argument that walked into a read-back.** The first design branded the audit row, so that
`canonicalAuditFields` could only be handed a normalized one. But `verify` calls
`auditChecksum(rowFromDb(dbRow), seq, storedPrev)` at `ai_audit_writer.ts:541`, so branding the row makes
`rowFromDb` a second minter, and normalizing a row read back from the database would truncate a stored value
at verify time and **mask the very divergence the invariant exists to catch**. The brand moved off the row
and onto the bound value, which is why four signatures stay exactly as they are.

**Half the thesis was unassigned work.** The above-head clamps appeared only as a fix-order precondition,
with no mechanism, no guard, no mutant and no location row; they are now A8, and the review extended the
diagnosis to the join direction. One finding was rebutted on its numbers, that ten spec files plus
`tests/helpers/real_audit_pg.ts:277` would stop compiling: it is nine files, and under the re-mechanisation
above none of them stop compiling. And one methodological finding changed how every guard here is written:
`packages/ai/src/constants.ts` and `services/ai_audit_anomaly_watcher.ts` each contain two literal NUL
bytes, so GNU grep reports them as binary with no line and no count, and `constants.ts` is where
`AI_AUDIT_TABLE` is defined, so every scan specified here is `readFileSync`-based with a self-test case
asserting it still matches inside a fixture containing a NUL byte.

## 5. Fix order

| What must land first | What it must land before | Why the obvious order is worse |
|---|---|---|
| **A4, the planned monotonic checkpoint** | **A2, the anchored verify** | **The second of the five orderings in `19-execution.md` section 1.** `writeCheckpoint` is an unconditional `DO UPDATE SET last_seq = EXCLUDED.last_seq` today (`ai_audit_reader.ts:299-309`) and any `tenant:ai:audit:archive --to <old date>` run reaches it. Anchor the tamper detector to that mark first and an attacker gets a **cheaper two-step erasure than the one being closed**: re-archive an old window to drop the mark to seq 1200, then truncate everything above 1200, and the chain verifies green against its own anchor. The wrong order converts a detector that cannot see truncation into one that certifies it. |
| A4's plan union and its reporting `Record` | A4's `WHERE EXCLUDED` clause alone | With only the SQL clause the rewinding UPDATE is filtered out, no trigger fires, the write returns `Promise<void>` discarding the row count, and the archive command still prints "checkpoint advanced to seq N". A monotonic mark plus a lying operator line is worse than the honest rewind it replaces. |
| A2's brands and `check-ai-invariant-16.mjs` | Any part of A2's verdict union | A verdict whose `intact` arm takes a structural `{ tenantId, seq, checksum, source }` is satisfied by the fold's own locals, reproducing today's false green while the type, the spec and the boundary guard all read green. Shipping the union before the brand is strictly worse than shipping nothing: it retires three high findings without closing them. |
| A3's move of the fold to a client-free free function | A3's `check-ai-invariant-15.mjs` | Scan first and `ai_audit_writer.ts:506` must be annotated `paged` when it is not paged, or `aggregate` while carrying the 26-column list, and the scan refuses both. The other order is a red gate with nothing available to fix it. |
| A6's widening of `check-no-silent-catch.mjs`'s `HANDLED` regex, and making that script package-aware | A6's scope-list addition | Verified at `scripts/check-no-silent-catch.mjs:44-45`: no `emitAiGuardEvent(` arm, so a catch body emitting the new guard and nothing else is still reported as silent, and the script joins every scoped path against `CORE`, so an AI file cannot be listed at all first. Either way this invariant's own fix fails the gate it introduces. |
| A8, all three sites | Claiming A2 closes tail truncation | Both readers clamp above-head into zero lag, the clamp argued in writing at `audit_replication.ts:146-152`, and the doctor's derived table is driven from the chain table, so a wiped tenant is dropped before the `WHERE` is evaluated and the check prints "fully replicated off-site". Until all three report the third state, the strongest corroborating signal contradicts the new verdict. |
| A stored-key or `hashVersion` scheme and a backfill decision | A7's algorithm change | `VectorStoreService.deleteByActor` (`services/vector_store_service.ts:494`) and `countByActor` (`:389`) select rows by the stored digest, and `tenant:ai:purge --principal` (`commands/tenant_ai_purge.ts:154`) derives the selector at call time. Swapping the derivation first makes every GDPR erasure request match zero rows and report success: fail-open, silent, and strictly worse than the correlation defect it closes. |
| A1 | nothing in this rail | Independent and the cheapest, and the only defect here reachable over HTTP. Larger than first scoped: it also touches `commands/ai_audit_export.ts:92-93` and `commands/ai_audit_archive.ts:112-113`. |
| Nothing | Assuming A5 closed the price contract | Integrality on `isPriceComponent` (`gateway/cost_gate.ts:456`) belongs to the cost rail, where `ModelPrice`'s docblock (`define_config.ts:513-517`) requires integers and the narrower checks finite and non-negative only. A5 removes both failure modes at the audit boundary regardless of order, so this is a hand-off, flagged so `08-cost-quota.md` does not assume this rail closed it. |

Two constraints cross into other rails and live in their tables. `14-companion.md` must not touch the
companion's `principalHash` site ahead of A7's sequencing, for the erasure reason above. And
`17-chat-retrieval.md`'s `ClientText` lands after A5, because A5 owns the name `auditText` at the writer
with a fail-open truncate posture while the chat rail's bound is refuse-never-truncate at the parser.

## 6. Acceptance

Red first, each spec stating the gap before its fix exists: `security_ai_audit_verify_anchored.spec.ts`
reports `broken` with `reason: 'missing_head'` for a truncated tail, for an anchored tenant contributing
zero rows to a sweep and for zero rows against one anchor, and `unanchored` at exit 0 for zero rows against
zero anchors, all red today because `behavior_ai_audit_verify.spec.ts` holds five interior tampers and four
seeded walks and not one truncation, wipe or empty case;
`security_ai_audit_checkpoint_monotonic_real_pg.spec.ts`, where a raw lowering UPDATE raises;
`security_ai_audit_above_head_real_pg.spec.ts`, where the doctor reports the above-head issue for the wiped
tenant and not `ai_audit_replication_current`; the array-shape case in
`security_ai_audit_controller_gate.spec.ts`; `isolation_principal_hash_differs_across_tenants.spec.ts` plus
the visible rewrite of `security_audit_seam_non_pii_fields.spec.ts:134`, announced in its own PR description
per `19-execution.md` section 5; `resilience_ai_audit_anchor_failures_observable.spec.ts` with its
contracts-tier pin against `executeExtension`; and `performance_ai_audit_verify_paged.spec.ts`.

Green when the four compile mutants (A1's re-widened `from`, A2's synthesized reconciliation, A4's deleted
`rewind` entry, A5's raw-bound 27th column) each fail `npm run gate -- ai`; the two new scans are in
`npm run check` with `--self-test` green including the NUL-byte fixture, and `check-migration-order.mjs`
refuses a duplicate ordinal; `guard.ai_audit_chain_broken` has a production caller for the first time and
the three new guards each pass the five-step guard act, mutant included; and all ten locations are closed
with the known-uncaught rows recorded rather than absorbed.

## 7. The honesty bound

**A2 only detects a tail truncation on a deployment that has an anchor**: one that runs
`tenant:ai:audit:archive`, has wired a replication sink, or under open decision 1 has run verify at least
twice. On a deployment with none of those the verdict becomes `unanchored` rather than a false `intact`,
which is an improvement in truthfulness, not a new detection. Both available anchors live in the same
PostgreSQL instance as the chain, on tables the same superuser can rewrite; only the replication receipt is
genuinely out of band, which is why `docs/guides/satellites/ai-security.md:55` is right that detection whose
only copy is on the dropped box is not evidence.

Five of the eight mechanisms are compile-error strong at the point the defect lives, and each leans on
`check-ai-invariant-16.mjs` to close the `as` cast, because this repo has no cast or brand guard today and
`rowFromDb` (`ai_audit_writer.ts:401-425`) is a live precedent for casting freely. So where this document
says compile error, the honest full sentence is **compile error plus one source scan that must ship in the
same change**. A3 is half compile-forced and half a scan; A8 is compile-forced for the clamp and
spec-enforced for the join direction; A6 is an honest weak mechanism that makes a broken SIEM destination
observable and does not make it impossible to ignore; and A7 protects only rows written after it lands,
since `ai_audit_logs` is append-only and every export or replicated batch already off-box keeps the
cross-deployment correlator forever.

Three shipped guards here are inert today and are reported as such rather than as coverage:
`security_ai_audit_controller_gate.spec.ts:104-121` refuses a malformed filter using a plain string and stays
green with the array-shape defect planted; `behavior_ai_audit_anchor_best_effort.spec.ts` asserts every
failure mode is survivable while asserting nothing about it being visible; and
`behavior_ai_audit_verify.spec.ts` says nothing about the three high findings at `writer:549`. Four guards
named in the first design are deleted rather than reworded, because each kept a promise while removing the
evidence it was empty. And `services/companion_session.ts:545` computes an unkeyed digest over a session id:
it is outside this rail's pack and is recorded as known-uncaught with no mechanism rather than absorbed into
a package-wide `createHash` rule this rail has not scoped, because a rail that claims a rule it has not
scoped is how this corpus got here.

The bound that binds the whole bundle holds here without exception. **Every claim in this document that a
guard goes red, that a mutant fails the gate, or that a shipped spec stays green was read from spec source
and production source during the design pass. Not one was verified by planting the mutant and watching.** No
suite, no `npm run check`, no `npm run gate` and no build was run. Converting those readings into
observations is work item one of `18-verification.md`, and until then the mechanism half of this rail is a
set of hypotheses with file and line numbers attached. Line numbers are from `e861abd` and drift as waves
land.

## 8. Open decisions owned by the user

1. **Does a clean verify write its own checkpoint, making `'verify'` a live third anchor source?**
   `AI_ANCHOR_SOURCES = ['retention','replication','verify'] as const` ships with the member from day one,
   so the decision widens no union later. Recommended: take it, because it gives an anchor to the
   deployments that run neither archive nor replication, and the `source` field keeps a self-written anchor
   distinguishable from a receipt. It is the weaker anchor and must never be described as an equal one.
2. **Does `parseIsoInstant` refuse Postgres timestamptz special literals** (`now`, `infinity`, `yesterday`)?
   The panel reclassified these from a second defect to contract looseness. Recommended: refuse them, since
   a filter meaning "now" returns different answers to two identical audit queries.
3. **What key material backs A7's MAC.** Deriving under `deriveAiAuditPrincipalMacKey(appKey)` rotates the
   derivation with `APP_KEY`, so `hashVersion` alone does not survive a rotation for the erasure selectors
   that re-derive at call time. Recommended: a stored per-deployment key handle carried alongside
   `hashVersion`, with an explicit decision on whether old rows are dual-written or left at version 1.
4. **Does `unanchored` stay exit 0 by default?** A2 sets `config.ai.audit.requireAnchoredVerify` to `false`
   and argues it. Recommended: keep the default, with the paired acknowledgement and the doctor check the
   house rule on relaxed fail-closed defaults requires.
