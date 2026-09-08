# 13 Config and boot: what the file admits, what boot derives, and the fields nobody reads

Wave 10 in `19-execution.md`, and it arrives late on purpose, because several of its refusals only
mean something once the rails they bound have landed. Fourteen locations, four high, eight medium,
two low, none critical, seven invariants, ten ordering constraints, three of them crossing rails.

Two things make it worth reading even though nothing in it is critical. **A config field is where a
control's bound is written down, and this is the rail where the R4 family lives: a value validated,
clamped, stored, documented and read by nothing.** The rail filed that shape three times, and making
it uncompilable rather than reviewable is what a config-domain invariant is the right owner of. And
this document carries the bundle's one withdrawn rebuttal, in section 4, where the config rail
rebutted a correct reviewer finding on the strength of a sibling rail's state that had already
changed in a process running alongside it. That is the corpus's own signature failure, each piece
reviewed as correct in isolation, reproduced inside the design pass.

## 1. What already ships

The validation layer is not primitive. Most of this rail's work is closing free choices inside a
structure that is already right.

- **One emit point for every refusal.** `fail()` (`validate_config.ts:164`) with `failAiConfig()` at
  `:177`, 244 `fail(` call sites against exactly one `throw new` in the file, and that throw is
  inside `fail()`. Every refusal added here routes through it, and nothing here reorganises the file
  into per-block modules with their own throws, which would dissolve the choke while every message
  still read correctly.
- **The bounded-admission shape exists and is used.** `assertBoundedInteger` at `:2627` with 22 call
  sites, against 140 exported `DEFAULT_*` and `MAX_*` constants in `constants.ts`, with
  `assertFraction` (`:2184-2192`) and `assertRange` beside it. B1 deletes the weak peers; it does not
  invent the strong one. A ceiling may be module local: `MAX_TASK_REQUIREMENTS = 16` is declared at
  `:1524`, and the duplicate refusal on `tasks.requires` at `:1735-1737` is the shape B1 copies.
- **Boot already judges a relation on resolved values**, `assertCompanionConfig` at `:736-745` with
  `assertSemanticIndexFits` (`:1846`) as a second instance. B2 extends that discipline rather than
  introducing it.
- **The AST technique for key lists ships and is already bidirectional.**
  `tests/@architecture/contracts/ai_config_keys_match_interface.spec.ts` parses `define_config.ts`
  with the `typescript` compiler API, asserts both directions, and carries an anti-empty-parse third
  test so a parse that matched nothing cannot read green. B3 generalises it.
- **The mount vocabulary is closed and the table is already total over it.** `AiRouteOperation` is a
  seven-member union with no `(string & {})` tail (`mount_gate.ts:29-36`), `AI_ROUTE_OPERATIONS` is
  its `as const satisfies` twin at `:51-59`, and `routes.ts:107` is already a `Record` over it. B5
  changes the value type, never the key. **The conditional skip is deliberate and documented**
  (`mount_gate.ts:83-84`, `routes.ts:44-45`), all three lenses agreed, and nothing here removes it.
- **The guard registry is a checked constant**, `as const satisfies` at `ai_guard_registry.ts:892`
  over the shape at `:39-70`, which is what makes B5's per-guard reason lookup resolve at all. It
  already carries the argument B5's posture split rests on: `guard.ai_companion_token_invalid` is
  `count-only` at `:835`, reasoned at `:838`. **A doctor check that reports a control as inert also
  ships**, `ai_provider_circuit_check.ts:75-88` with its verdict at `:81`, which B2 copies.
- **Boot validation is shape only, deliberately**: fifteen `typeof !== 'function'` checks, five paired
  `acknowledge<X>` booleans, and the rule that boot never inspects a hook's return value. B4 adds a
  parameter to a signature and a bound to a number; it does not call the host's hook at boot.
- **The mount is exercised for real.** `examples/api/start/routes.ts:88` mounts with a real chain and
  ten specs under `examples/api/tests/@integration/e2e/ai/` drive the mounted routes. The rail's own
  inert-guard sentence, "there is no test anywhere that has executed a successful mount", is
  **withdrawn**; section 4 records it, because it made B5 look more expensive than it is.
- **The scan family has a convention and it is not the neighbourhood's.** Zero of twelve
  `check-ai-invariant-*.mjs` carry a `--self-test`; the family ships a pure exported auditor plus a
  focused unit spec, stated at `check-ai-invariant-13.mjs:26-28`. Every scan here follows the family.

## 2. The gap

**The file offers six ways to admit a number and a seventh way to skip all six.** That is R14, and
the panel's correction is what raises the altitude. The rail first filed a two-helper split; the
review reproduced it as `assertPositiveInteger` at 25 call sites against `assertBoundedInteger` at
22, then found three more peer helpers, `assertDocumentBound` (`:947`), `assertBound` (`:960`) and
`assertExtractBound` (`:1469`), each hardcoding its own block prefix in the message while
`assertBoundedInteger` already takes the full dotted path as a label. Underneath all of them sit 19
`Number.isInteger(` sites, five inside helper bodies and **fourteen written inline**, plus three
`Number.isFinite(` sites. The rail's re-verification then corrected the review in both directions,
which is why the fix is a rule about the file rather than a list of knobs:

| Site | What is actually true |
|---|---|
| `validate_config.ts:2362` | `assertRateLimit` admits `limit` and `windowSeconds` inline, positive integer, no ceiling. `windowSeconds: 86_400` boots clean. |
| `validate_config.ts:845` | `clause.offset` on a host image signature: non-negative, no ceiling, walked per upload. |
| `validate_config.ts:430` | `profile.manifestVersion`, unbounded, and the review missed it. |
| `validate_config.ts:550-551` | The capability `positive-int` parameter, unbounded, and the review missed it. |
| `validate_config.ts:1809-1821` | `semanticCache.maxDistance` **is** bounded, `0 < x < 1`. The review listed it as ceiling-less and was wrong. It re-implements `assertFraction` byte for byte. |
| `validate_config.ts:2297-2308` | `embedding.dimension` **is** bounded by `MAX_EMBEDDING_DIM`, with the ceiling written into the branch instead of passed to a helper. |

The consequence that matters most is one line. `providerCircuit.volumeThreshold` (`:2176`) is
admitted by the weak helper with no ceiling, while `MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS = 512`
(`constants.ts:1370`) is what caps `entry.observations.length`. **`volumeThreshold: 1000` boots
clean, reads healthy in `tenant:doctor`, and the breaker can never trip**, with the metric flat at
zero, which is also what a healthy breaker looks like. `slowTtfbMs` on the next line (`:2177`) is
unbounded the same way and silently disables the latency arm; not a pack location, closed by the same
deletion.

**Two numbers that must agree are two knobs, writable into disagreement.** `retrieval.defaultLimit`
and `retrieval.maxLimit` are validated independently (`assertRetrievalConfig`, `:2237-2241`), so
`{ maxLimit: 5 }` with `defaultLimit` unset boots against a resolved default of 8, and
`{ defaultLimit: 5000, maxLimit: 5000 }` boots and runs a five thousand row ANN scan per request.
`MAX_RETRIEVAL_LIMIT = 50` (`constants.ts:680`) is documented as the default **for** `maxLimit`, not
a ceiling **on** it. Downstream the number is unbranded the whole way, and `RetrievalRequest.limit`
carries the docblock "already clamped to `maxLimit` by the caller", a docblock used as the control on
the exact field, while the clamp itself is written twice. The embedding
pair is the same shape with a worse consequence: `maxEmbeddingTokens` and `maxChunkChars` are
asserted positive on adjacent lines with no relation between them, and
**`behavior_ai_config.spec.ts:266-278` asserts that an eight-fold under-reservation is a valid
config**. `behavior_semantic_cache_config.spec.ts:38-41` does the same for
`{ enabled: true, maxDistance: 0.08 }` with `embedding` omitted, its `withCache` helper at `:20-27`
taking `embedding` as an optional argument. Neither spec merely misses its defect; each asserts the
defect state is correct, so the fix reads as a regression until they move.

**Nine hand-copied key walks against eight lists, and eleven nested blocks with no walk at all.**
`cost` (`:1882`) and `embedding` (`:2278`) are the filed locations; the panel's correction names the
rest. The residue is narrower than it looks and the narrowing is worth carrying, because TypeScript's
excess-property check already refuses a typo inside a literal written into `defineAiConfig`
(`define_config.ts:1798-1811`). What survives it is a block assembled in a variable, a spread, a
`Record` value, a cast, or a plain-JS host, exactly the residue the top-level walk was added for
after `maxPromtChars` booted clean (`validate_config.ts:185-188`). And `embedding` is the block where
a swallowed key leaves no runtime symptom at all, because `authorizeIngestion` is the one host
authorization hook whose absence fails **open** (`access_gate.ts:142-143`): the requests succeed,
which is what the host expected them to do only for authorized writers.

**A host callback is awaited bare and hangs forever.** `injection_gate.ts:56` awaits the classifier
inside the `for` at `:52` with no deadline, and `detectorFailed` is set only on a throw (`:64`) or a
failed `isVerdict` (`:61`), so the fail-open policy the classifier's docblock promises at
`define_config.ts:1341-1346` cannot engage for a stall. The panel corrected the framing that made
this look singular: **it is not "the only host seam with no deadline"**. Nine call sites race through
`composeDeadlineSignal`, 19 hits across ten files, while six host callbacks are awaited bare,
`authorizeAIAccess` (`access_gate.ts:63`, `:108`, `:147`), `retrievalFilter` (`access_gate.ts:211`),
`authorizeTool` (`tool_gate.ts:416`), `resolveResidencyPosture` (`residency_gate.ts:93`),
`cost.priceBook` (`cost_gate.ts:575`) and the classifier. A seam is raced if and only if its config
block happens to carry one of the ten `*TimeoutMs` fields. `11-host-seams.md` owns that enumeration;
this rail owns its config half.

**A mount that registers nothing looks like a mount that registered everything.** `routes.ts:126`
returns early when `extract` has no schemas and the closure's return type is `void`, so the fact has
nowhere to go, and the walk cannot tell a named operation from a defaulted one either, because
`resolveAiRouteOperations(undefined)` returns the full set (`mount_gate.ts:353`). The demo proves
both halves: `examples/api/start/routes.ts:88` mounts with no `operations` against a config declaring
no `extract` block (`examples/api/config/multitenancy.ts:303-395`), so the skip path executes
silently on every e2e run today.

**Both middleware chains reach the router as whatever the host handed over.** `isAbsentAiMiddleware`
(`mount_gate.ts:135`) enumerates the shapes it thinks are absent at `:136-139`, and
`security_ai_routes_mount_refusal.spec.ts:80-87` iterates exactly `[undefined, null, '', []]` against
exactly that enumeration, a closed-world spec that can only confirm the implementation agrees with
itself. `false`, `0`, `{}`, `[false]`, `[undefined]`, `[null]` and `['']` all pass. Then
`routes.ts:168` writes `;(group as any).use(options.middleware)` and `routes.ts:96` writes
`;(handoff as any).use(options.companion!.handoffMiddleware)`. **The second is the anonymous handoff
route**, the one route this package mounts with no principal at all, and the rail's first design
never touched it. Under `acknowledgeNoMembershipGate: true` the mount gate's own warning
(`mount_gate.ts:152-155`) says the host chain is the only access control there is.

**And a control validated, clamped, stored, documented and read by nothing.**
`companion.handoffPerMinute` has six sites and no consumer: `define_config.ts:867`,
`validate_config.ts:655`, `:726-727`, `ai_companion_controller.ts:84`, and the clamp at `:130-131`
against a default of 12 (`constants.ts:2223`, ceiling 240 at `:2226`). The handoff route does consult
the limiter, at `ai_companion_controller.ts:336-340` with `op: AI_COMPANION_RATE_LIMIT_OP` against
the global `config.ai.rateLimit`; what is false is that `handoffPerMinute` governs it. Three
docblocks assert otherwise, at `routes/operations/companion.ts:71-73`,
`isthmus/ai_guard_registry.ts:838` and `ai_companion_controller.ts:330-334`.

Two panel corrections narrow what this rail may claim, and section 3 carries both.
`validate_config.ts:1969` is claimed for its **static half only**, because `resolveToolRegistry`
(`tool_gate.ts:39-73`) merges the static registry with per-request `resolveTools` output, so the set
reaching `.slice(0, MAX_TOOL_DEFS)` is a request-time fact and the missing drop signal is D4-I3's in
`07-tools-hitl.md`. And `routes/mount_gate.ts:299` is claimed for its **boot-time half only**, for
reasons section 4 revisits.

## 3. The invariants

B`n` is D10-I`n` in `analysis/D10-config-and-boot-final.md`, so B3 is D10-I3 and other documents
cross reference by that id.

### B1. A number is admitted through one of three helpers, and no other line in the file decides what a number is

**Statement.** `validate_config.ts` keeps exactly three numeric admission helpers,
`assertBoundedInteger(label, value, max)`, `assertRange(label, value, min, max)` and the shipped
`assertFraction`. `assertPositiveInteger`, `assertDocumentBound`, `assertBound` and
`assertExtractBound` are deleted, and the seven identical contract-version checks (`:803`, `:921`,
`:1035`, `:1067`, `:1349`, `:1455`, `:1576`) collapse into one `assertContractVersion`. Every `max`
argument is an identifier whose declaration is a `const` named `/^MAX_/`, never a literal, and
`Number.isInteger(` and `Number.isFinite(` appear nowhere outside those four helper bodies. Lists a
request path walks carry `assertBoundedList` under the same rule, `obligation.requires` gains the
duplicate refusal `tasks.requires` already has, and the one non-numeric admission a runtime module
also decides, the image-signature hex clause, is decided by a predicate the consuming module exports.

**Altitude.** Six pack locations, roughly twenty knobs the panel never filed, and the four unbounded
inline sites. The free choice is not between two helpers, it is between six admission shapes plus the
option of writing the check inline, which fourteen sites take. Deleting one helper closes 25 call
sites and leaves "coverage is whatever the last author reached for" intact.

**Mechanism**, from the catalogue: **renaming the symbol**, plus **a source scan in `npm run check`**.
Deleting `assertPositiveInteger` is the rename, so all 25 call sites fail to resolve and each must
name a ceiling to compile again, and `assertBoundedInteger('x', v)` does not typecheck because the
third parameter is required. Seven new `MAX_*` identifiers land in `constants.ts` for the obligation
list, the tool registry, the circuit's slow-TTFB bound, the image clause offset, the two rate-limit
fields and the profile manifest version, while `volumeThreshold` reuses
`MAX_AI_PROVIDER_CIRCUIT_OBSERVATIONS` rather than a fresh number, since 512 is what caps
`entry.observations.length` in the first place. A new exported `isWholeByteHexClause(hex: string): boolean`
in `gateway/image_gate.ts`, extracted from `matchesClauseAt` (`image_gate.ts:271-273`), is imported
at `validate_config.ts:848-853`. `scripts/check-ai-config-bounds.mjs` carries three rules: no
`Number.isInteger(` or `Number.isFinite(` outside the four helper bodies, no numeric literal in a
`max` or `min` argument position, no re-introduced two-parameter admission helper.

**Why the pattern becomes inexpressible.** For a knob validated through a helper it is a compile
error, and that half is real: after the rename there is no two-argument admission helper to call, so
"a knob admitted with no ceiling" has no spelling. **Honest weak mechanism for the rest, in those
words:** totality over the file is a scan and not a type, because nothing in TypeScript stops an
author writing `if (!Number.isInteger(x) || x <= 0) fail(...)` inline. What the scan buys is that the
inline form is a red build rather than a review question, and what the helper collapse buys is that
the scan needs **no exemption list**, since the seven contract-version copies were the only
legitimate inline population and each becomes one helper call. The census drops from fourteen sites
to seven and then to zero.

**What is not closed.** The scan is scoped to one file, so an admission that migrates into another
module leaves its jurisdiction entirely, and this rail's neighbours propose exactly such moves. The
ceiling rule proves an identifier named `MAX_*` was passed, never that its value is right. And the
hex arm is **wiring rather than a type**; what keeps its residue small is that `image_gate.ts` then
has one exported hex-clause predicate, which `matchesClauseAt` also calls.

**Fail posture.** Fail-closed at boot, breaking for a deployment running an out-of-range value today,
and that is the point rather than the cost.

**Mutant.** Restore `assertPositiveInteger('providerCircuit.volumeThreshold', ...)` at `:2176` and
`behavior_provider_circuit_config.spec.ts` gains a case asserting `{ volumeThreshold: 513 }` throws
naming both numbers, which must go red; deleting the third argument instead must fail
`npm run typecheck`. Write the inline form for a new knob anywhere in the file, and separately
replace a ceiling identifier with the literal `512`: the scan must go red on both. Restore the
parity-only hex test and a case asserting `{ mediaType: 'image/avif', match: [{ offset: 0, hex: '  ' }] }`
throws must go red, that value being admitted today at `:850-853` and refused by `image_gate.ts:272`.
**Null mutant:** delete the redundant `assertPositiveInteger('semanticCache.ttlMs', ...)` at `:1799`,
leaving the bounded call at `:1800` doing the work; rename `declaredVersion` inside
`assertContractVersion`; reflow `assertBoundedInteger`'s argument list; add a comment containing the
string `Number.isInteger` to an unrelated docblock. Nothing may flag any of the four, and the scan
reads comment-stripped source, which is why the last one is in the list.

**Guard.** `check-ai-config-bounds.mjs`, a pure exported auditor plus a focused unit spec, and the
four behavioural cases. **Breaking at boot, deliberately.** What the additive form cannot buy: an
operator running a permanently inert breaker has no way to find out, because the doctor reports it as
enabled, and a warning about a state that already looks healthy is ignorable by construction.

### B2. The number that reaches the SQL `LIMIT` is minted by one resolver, and a pair that must agree cannot be written into disagreement

**Statement.** `RetrievalLimit` is a branded number whose only producer is
`resolveRetrievalLimit(requested, retrieval)`, declared in `gateway/retrieval_limit.ts` with the
brand symbol **not exported**, and it is the declared type of every carrier the value travels on:
`RetrieveBody.limit` (`ai_retrieve_controller.ts:27`), `RetrievalRequest.limit`
(`retrieval_service.ts:32`) and `search`'s `opts.limit` (`vector_store_service.ts:348`). The resolver
replaces the two clamp copies and applies `Math.min(..., maxLimit)` on **both** branches. Relations
between two host-writable numbers live in `AI_DERIVED_BOUND_RELATIONS`, D3-I6's table in
`06-extraction.md`, evaluated after every block validates, on resolved values, per the rule
`assertCompanionConfig` states at `:736-745`. Three join it: `ordering`
(`retrieval.defaultLimit <= retrieval.maxLimit`), `derivation`
(`embedding.maxEmbeddingTokens >= ceil(embedding.maxChunkChars / cost.charsPerTokenEstimate)`, cross
block) and `requires-block` (`semanticCache.maxDistance` present with `config.ai.embedding` absent is
a `fail()`). `retrieval.maxLimit` gains an absolute ceiling `MAX_AI_RETRIEVAL_MAX_LIMIT`.

**Altitude.** Three pack locations, three panels, one decision: a derived quantity declared as a knob.
The review's correction raises the altitude rather than lowering it, because the retrieval fix is not
"clamp the fallback", it is that the number reaching the database has one producer and the pair
cannot be written into disagreement. Cluster 8 makes the same argument for the embedding pair and
raises its config half from medium to high, since fixing only the reserve site leaves a host free to
re-open the hole by lowering `maxEmbeddingTokens`.

**Mechanism**: **a branded or nominal type** on the carriers, plus the foundation's boot-time
derivation form, a relation table on resolved values that makes an inconsistent pair unconfigurable.
The brand sits on the carriers rather than on a parameter of the resolver's callers, which is what
makes it reach: `search` has exactly one caller (`retrieval_service.ts:133-136`), so afterwards no
unminted number can reach `LIMIT ?`. The embedding relation takes **D5-I3's divisor,
`cost.charsPerTokenEstimate`, not `MAX_AI_CHARS_PER_TOKEN`**, which is what makes it cross block and
therefore why it sits in the post-block pass: `assertEmbeddingConfig` runs at `:358` and
`assertCostConfig` at `:364`, and neither receives the other's block.
`DEFAULT_MAX_EMBEDDING_TOKENS_PER_CHUNK` becomes a derivation per D5-I3, replacing the free-standing
`512` at `constants.ts:475`. The `maxDistance` relation is paired with an
`acknowledgeInertSimilarityTier` boolean and a new `ai_semantic_cache` doctor check copying
`ai_provider_circuit_check.ts:75-88`; none exists today, and `semanticCache` appears in no file under
`services/` against fourteen `*_check.ts` files that do.

**Why the pattern becomes inexpressible.** `store.search(tenant, q, { limit: body.limit, ... })`
stops compiling once the carriers are branded, and so does building a `RetrievalRequest` from a raw
number, so the value reaching the database provably came from the resolver. For the pair, boot
refuses the configuration instead of accepting it and hoping a clamp catches it.

**What is not closed. The brand forces the path, not the clamp.** It does not make
`resolveRetrievalLimit` compute correctly and it does not stop `x as RetrievalLimit`, for which
`check-ai-config-bounds.mjs` carries a cast rule that an intermediate alias evades. The rail corrects
its own earlier text here: it called the ordering relation "for legibility rather than for safety"
and that was wrong, because with `defaultLimit <= maxLimit` refused on resolved values the unclamped
fallback branch **cannot** exceed `maxLimit`, so the boot relation is the safety mechanism and the
clamp is belt and braces. The `maxDistance` arm is the weakest of the three and stays so, a boot
check plus a doctor check and no type, and a future author can add a fourth knob with a conditional
consumer.

**Fail posture.** Fail-closed at boot for all three relations. The sharp edge D5-I3 flags and this
rail inherits: honestly sizing the embedding token hold means a `sourceUrl` ingest at the shipped
1 MiB `ingestionMaxBytes` starts answering 402 where it answered 202.

**Mutant.** Delete the `ordering` relation and a case asserting `{ maxLimit: 5 }` with `defaultLimit`
unset **fails** boot goes red, resolved default 8 against a resolved cap of 5. Delete
`MAX_AI_RETRIEVAL_MAX_LIMIT` and `{ defaultLimit: 5000, maxLimit: 5000 }` failing boot goes red. Pass
`body.limit` straight to `store.search` and `npm run typecheck` fails, while
`body.limit as unknown as RetrievalLimit` compiles and is caught by the cast rule. Restore the
unclamped fallback and `behavior_retrieval_limit.spec.ts` goes red on
`resolveRetrievalLimit(undefined, { defaultLimit: 200, maxLimit: 50 })`; **that spec constructs the
resolver's arguments directly and does not go through `assertAiConfig`, deliberately, because a pure
resolver is specified over its whole input domain and not over the domain boot admits**, and that
sentence belongs in its docblock so a later simplification cannot quietly remove the mutant's only
killer. Delete the `derivation` relation and a rewritten `behavior_ai_config.spec.ts:266-278` goes
red asserting `{ maxEmbeddingTokens: 256 }` with the default `maxChunkChars` fails boot; delete
`requires-block` and a rewritten `behavior_semantic_cache_config.spec.ts:38-41` goes red. **Null
mutant:** reorder `AI_DERIVED_BOUND_RELATIONS`, rename `fallback` to `configuredDefault` in the
resolver, add `{ defaultLimit: 8, maxLimit: 8 }` as a fourth accepted config in an unrelated spec.
Nothing may go red, and boot must succeed on `defaultLimit === maxLimit`, the boundary being `<=`.

**Guard.** `scripts/check-ai-bound-relations.mjs`, D3-I6's script with its corpus extended to the
three kinds here plus the cast rule, and the six specs. **Two shipped specs pin the defect and both
must be rewritten visibly**, per `19-execution.md` section 5, because each asserts the defect state
as the contract.

**Mixed.** The retrieval brand is additive at the public surface, `AIRetrievalConfig` being
unchanged, and a behaviour change for a self-contradictory config. The embedding relation is breaking
at boot and, through D5-I3's derived default, at runtime. The `maxDistance` relation is additive
behind the paired acknowledgement.

### B3. The accepted-key list of every block is generated from the interface including what it inherits, and a validator over a config-typed object consults one

**Statement.** There is one `assertKnownKeys(path, value, keys)` and the nine hand-copied walks are
deleted in its favour. The lists are generated from the `define_config.ts` AST into
`packages/ai/src/config_keys.generated.ts`, typed `Record<(typeof AI_CONFIG_BLOCKS)[number], KeySpec>`
where `KeySpec = { kind: 'closed'; keys: readonly string[] } | { kind: 'open'; reason: string }`. The
generator **resolves heritage clauses transitively**, so `AIEmbeddingConfig extends AIProviderConfig`
(`define_config.ts:111`, base at `:52-63`) contributes `apiKey`, `baseUrl`, `defaultModel`,
`allowedModels` and `apiVersion`. A field whose type resolves to an index-signature form is emitted
as `kind: 'open'` with the resolved type text as its reason, so an open key domain is recorded rather
than omitted and a parse failure stays distinguishable from a legitimately open domain. A function in
`validate_config.ts` whose parameter is typed by an interface reachable from `AiConfig` must call
`assertKnownKeys`.

**Altitude.** Two pack locations, and the panel's correction enumerates the rest: eleven further
nested blocks have no walk, against nine walks and eight lists. Patching two blocks leaves "coverage
is whatever the last author remembered" exactly as it was.

**Mechanism**: **`Record<(typeof CLOSED_ARRAY)[number], V>`** plus **a source scan in `npm run check`**.
`AI_CONFIG_BLOCKS` is a closed `as const` array of block names, so a new nested block with no
`KeySpec` entry does not compile, the same construct `security_ai_guard_emission_matrix.spec.ts` uses
for guard ids and `routes.ts:107` uses for mount sites. `scripts/generate-ai-config-keys.mjs`
produces the file and `npm run check` regenerates and diffs. The shipped contract spec's
anti-empty-parse third test becomes an **anti-incomplete-parse** test asserting by name that the
generated `embedding` list contains `apiKey`. The presence rule lives in `check-ai-config-bounds.mjs`
keyed on the parameter's declared type rather than on the function name, so `assertRateLimit`
(`:2355`), `assertProfile` (`:419`), `assertObligation` (`:455`) and `assertToolDefinition` (`:1997`)
are all in scope, none of which matches `assert*Config(`.

**Why the pattern becomes inexpressible.** A new nested block ships with a generated key list whether
or not its author thought about it, and drift between a list and its interface is a red check in both
directions. The exemption for an open key domain is not written by a person either, it is **computed
from the declaration**, which is what `extract.schemas` (`define_config.ts:637`) and `models.tasks`
(`:1182`) are, and a host converting a block from an interface to a `Record` silently loses its key
walk with the generator diff showing it.

**What is not closed. Nothing forces a validator to consult the right list**, and that is an honest
weak mechanism in those words: `assertKnownKeys('cost', cost, KEYS.embedding)` typechecks and the
scan sees a call. What the scan buys is that a validator with **no** call is a red build, which is
the failure that actually shipped nine times. The cheap rule that would close it, requiring the first
argument's literal and the `KEYS.<name>` member to be the same identifier, is deliberately deferred
and recorded rather than claimed, because it is a rule about the fix rather than about the defect;
the type-level alternative, a brand per block, is twenty or more non-exported symbols for a typo
class nobody has hit.

**Fail posture.** Fail-closed at boot, breaking for a deployment carrying a typo, which is the
population that most needs to be told, and a warning would be ignorable where the failure is silent
success.

**Mutant.** Plant `cost: { priceBook, currency: 'USD', maxRequestMicro: 50_000 }`, singular, assembled
in a variable, and `behavior_ai_cost_config.spec.ts` gains a case asserting boot names the key and
the accepted list, red when `assertKnownKeys` is removed from `assertCostConfig`. Add a field to
**`AIProviderConfig`** without regenerating and the contract spec goes red for `embedding`, `claude`,
`deepseek` and `kimi` at once, the mutant that kills the incomplete-parse failure and the stale-list
failure with one edit. Delete the heritage resolution and the anti-incomplete-parse test goes red
naming `apiKey`. Add a nested block with no `AI_CONFIG_BLOCKS` entry and `npm run typecheck` fails.
Rename `assertRateLimit` to `assertRateLimitBlock` and delete its `assertKnownKeys` call, and the
presence rule goes red because it never read the name. **Null mutant:**
`behavior_ai_config.spec.ts:266-278`, an embedding block carrying `apiKey`, `baseUrl`,
`defaultModel`, `dimension` and `maxEmbeddingTokens`, must stay green through the whole change;
reorder the generated keys within a block and regenerate, and the diff guard stays green because the
generator emits sorted keys; rename the local `key` inside `assertKnownKeys`; add a docblock naming
`assertKnownKeys` to a validator that does not need one.

**Guard.** The generalised `ai_config_keys_match_interface.spec.ts`, the presence rule, and the
generator diff in `npm run check`. **Breaking at boot** for hosts with an existing typo, additive for
everyone else.

### B4. The injection classifier receives a deadline signal in its signature, and its failure domain has three members

`InjectionClassifier`'s third argument object gains a **required** `readonly signal: AbortSignal`,
`AIInjectionConfig` gains `classifierTimeoutMs` bounded by `MAX_AI_INJECTION_TIMEOUT_MS` through B1's
`assertBoundedInteger` in `assertInjectionConfig` (`validate_config.ts:2202-2220`), the await at
`injection_gate.ts:56` goes through the shipped `composeDeadlineSignal` and `raceDeadline`, and the
classifier's outcome reaches the gate as one total union,
`{ verdict } | { failed: 'threw' | 'malformed' | 'timeout' }`, so `onError` applies to the whole
`failed` member rather than being reconstructed from a bare catch. The classifier is one entry in
D5-I6's `HOST_CALLBACKS`, whose classification becomes
`{ kind: 'raced'; timeoutField: string } | { kind: 'synchronous' }`. **Altitude:** one pack location,
and the design fact underneath is that config carries exactly ten `*TimeoutMs` fields and a seam is
raced if and only if its block happens to have one, so this invariant is the config half of stopping
that being a convention. The runtime half and the other five bare-awaited callbacks are D5-I6's, and
`11-host-seams.md` carries the enumeration as S1 and this invariant as S3. **It ships no second
script.**

**Mechanism**: **a field required at construction**, applied to a function parameter, plus D5-I6's
derived-corpus scan. Non-optional arguments must be supplied, so
`classifier(ctx, tenant, { text, origin })` at `injection_gate.ts:56` stops compiling until a signal
is in scope, which forces `enforceInjectionClassifier` to take one and forces its two callers
(`ai_chat_controller.ts:559`, `:1624`) to thread the request signal. **Inexpressible:** a call site
awaiting this classifier with no `AbortSignal` anywhere in scope is a compile error everywhere, by
construction rather than by review, the same construct D5-I6 lands for `ModelPriceResolver`.

**What is not closed.** The first design claimed `AiHostSeam` would become "the only way to declare a
host callback", and **that claim is withdrawn**: a bare `export type X = (ctx, tenant, input) => ...`
stays legal, which is exactly how `InjectionClassifier` is spelled at `define_config.ts:1348-1352`,
so the declaration half is a scan over `define_config.ts` and not a type. What that scan buys over an
exemption list is that absence from the table is the failure and the one classification that could
have been a free choice is machine-checked against the declared return type:
`AIToolHostDefinition.handler` (`:1423`, `=> Promise<unknown>`) cannot be exempted by anybody's
judgement, while `RedactOutput` (`:1269-1273`, `=> string | null`) and `summarizeArgs` (`:1449`,
`=> string`) are exempt by their own signatures. Raced-ness itself is a proximity rule inside that
scan, so an author can hold a signal and still await bare, which `11-host-seams.md` labels an honest
weak mechanism and this document agrees. And the classifier stays fail-open by design, so nothing
here makes it a boundary.

**Fail posture:** fail-open for the classifier and unchanged, because the docblock at
`define_config.ts:1341-1346` is right that a moderation outage must not deny traffic; what changes is
that a timeout **reaches** that decision instead of being an unbounded wait. Fail-closed at boot for
an out-of-range `classifierTimeoutMs`. **Mutant:** a classifier returning a promise that never
settles, with `classifierTimeoutMs: 50` and `onError: 'open'`, and a new
`behavior_injection_gate.spec.ts` case asserting the request proceeds within the deadline with
`detectorFailed` set and reason `classifier_timeout`; today it hangs forever, which is itself the
proof no such spec exists. Delete the `raceDeadline` at `:56` and `check-ai-host-seams-raced.mjs`
fails; classify `AIToolHostDefinition.handler` as `{ kind: 'synchronous' }` and it fails on the
declared `Promise` return; remove `signal` from the argument object and `npm run typecheck` fails at
`injection_gate.ts:56`. **Null mutant:** rename the local `raw` to `answer` in
`enforceInjectionClassifier`, move the comment above the race, reorder the `HOST_CALLBACKS` entries,
add a `classifierTimeoutMs` mention to an unrelated docblock; nothing may go red. **Guard:** D5-I6's
scan plus the first and third mutant specs. **Additive:** an existing host function ignoring the new
property still satisfies the widened type and `classifierTimeoutMs` is optional with a default, so
the behaviour change is that a hanging classifier yields the fail-open outcome its own docblock
promises instead of holding the request.

### B5. A mount reports what it registered, the walk knows what the host asked for, and a guard reason is a declared word

**Statement.** The mount table becomes `Record<AiRouteOperation, () => AiMountOutcome>`, where
`AiMountOutcome = { readonly registered: readonly string[] } | { readonly skipped: AiMountSkipReason }`
and `AiMountSkipReason = 'extract_no_schemas' | 'companion_disabled'` is a closed union.
`resolveAiRouteOperations` returns `{ mounted, named: 'all' | ReadonlySet<AiRouteOperation> }`, so
"the host explicitly named this operation" is a value rather than an inference. An operation in
`named` that returns `skipped` logs a warning and emits a new `guard.ai_route_mount_incomplete`; an
accumulated `registered` set that is empty throws with reason `operations_none_registered`, matching
the refusal `resolveAiRouteOperations` already writes for an empty list at `mount_gate.ts:366-375`.
Separately and for the whole package: every `AI_GUARD_REGISTRY` entry declares a required `reasons`
tuple, and `emitAiGuardEvent` is narrowed so a reason outside its guard's tuple does not compile.

**Altitude.** One pack location, filed against the wrong altitude in every framing. All three lenses
converged on "the skip is deliberate and documented, the defect is the missing diagnostic", and the
reason there is no diagnostic is not an omitted `logger.warn`: the closure's return type cannot carry
one and the walk cannot tell a named operation from a defaulted one. The review found the third half,
which is bigger than the location: this domain adds four reason strings to a vocabulary **no gate in
the repo checks**, across 87 `emitAiGuardEvent(` call sites carrying 92 free-form reason literals,
with `guard.ai_route_mount` alone holding ten reasons and nothing pinning one of them.

**Mechanism**: **`Record<(typeof CLOSED_ARRAY)[number], V>`** and **a field required at construction**.
`AiRouteOperation` is verified closed, so the shipped `Record` over it is genuinely total and the
foundation's second trap does not apply. `AiMountOutcome` and `AiMountSkipReason` live in
`routes/mount_gate.ts`, the pure module, so the union unit-tests without the router; the accumulation
is `routes.ts:107-166`. `reasons` becomes a required member of `AiGuardRegistryEntryShape`
(`ai_guard_registry.ts:39-70`); the registry is already `as const satisfies` (`:892`), so
`ReasonOf<Id> = Extract<AiGuardRegistryEntry, { id: Id }>['reasons'][number]` resolves and
`emitAiGuardEvent<Id extends AiGuardId>` narrows `metadata.reason` at the AI wrapper
(`ai_guard_audit.ts:72`) without touching the kernel's `GuardEmitOptions`. `guard.ai_route_mount`
keeps `failMode: 'closed'` and `severity: 'high'` (`:110`, `:113`) for refusals, and the permissive
notice gets its own entry with `failMode: 'open'` and `severity: 'medium'`, because a high closed
guard is the wrong posture for a notice.

**Why the pattern becomes inexpressible.** A closure that registers nothing and returns nothing does
not typecheck, the union having no empty member, so the author must choose a named skip reason, and a
new skip condition with no reason is a compile error until the union widens. A reason not declared on
its guard's entry is a compile error at the emit site, and a guard registered with no `reasons` does
not compile at all.

**What is not closed. Nothing stops an author returning `{ registered: ['/chat'] }` from a closure
that registered nothing**, and that residue is covered by the integration cases below and by nothing
else, which is why they are a prerequisite of the invariant rather than its garnish. The narrowing
lives at the AI wrapper, so an emission reaching the kernel emitter directly is unnarrowed. And the
table's totality is conditional on `AiRouteOperation` staying closed: give it the `(string & {})`
tail that nine other published unions carry and the `Record` degenerates into an index signature,
exactly as the foundation's second trap describes, with the closed twin at `mount_gate.ts:51-59` the
defence available the day that changes.

**Fail posture.** Fail-closed for the zero-route end state, a throw matching the refusal it
reproduces, and observable but permissive for a single skipped operation. The asymmetry is the
panel's: a 404 for a feature the config switched off is intended behaviour, so refusing the whole
boot over one skipped operation is the noise that gets guards disabled.

**Mutant.** `multitenancyAiRoutes({ middleware: 'auth', operations: ['extract'] })` against a
`config.ai` with no `extract.schemas`, on an isolated router fixture, must throw and emit
`guard.ai_route_mount` with reason `operations_none_registered`; `operations: ['chat', 'extract']` on
the same config must mount `/chat`, log one warning, and fire exactly one
`guard.ai_route_mount_incomplete` with reason `operation_skipped`. Emit `guard.ai_route_mount` with
the string `'operation_skiped'`, or delete `reasons` from any registry entry, and `npm run typecheck`
fails. **Null mutant, and this one is already running in the repo:**
`examples/api/start/routes.ts:88` mounts with no `operations` against a demo config declaring no
`extract` block, so `extract` is skipped on every e2e run, and that boot must emit **no** warning and
**no** `guard.ai_route_mount_incomplete`, because the host named nothing. If it does, `named` was
never threaded and the diagnostic fires for operations nobody asked for. Also reorder a `reasons`
tuple and rename the local `mount` to `mountTable`; neither may fail anything.

**Guard.** The two integration cases, the two typecheck mutants, and the demo's silent skip asserted
as a case under `examples/api/tests/@integration/e2e/ai/`. **Additive at the public surface**,
`AiMountOutcome` being internal to `routes/` and `MultitenancyAiRoutesOptions` unchanged, with
`reasons` a required field on an internal registry shape that is not a host-authored value. Breaking
at boot for the one deployment shape that today gets a silent pile of 404s.

### B6. Both middleware chains are admitted by a total parse, and `routes.ts` may not name the raw option

`isAbsentAiMiddleware`'s enumeration of absent shapes is replaced by
`parseAiMiddleware(value: unknown): { ok: true; chain: readonly AiMiddlewareEntry[] } | { ok: false; reason: 'absent' | 'not_an_entry' }`,
admitting exactly the three shapes `AiMiddlewareEntry` names, a non-empty string, a function, and an
object carrying a `handle` function, and refusing every other value section 2 lists as passing
today, element-wise cases included. **Both** raw sinks route through it:
`assertAiMountAllowed` (`mount_gate.ts:175`) widens to carry the parsed chain for `routes.ts:168`,
and `assertCompanionMountAllowed` (`:299-302`) widens the same way for `routes.ts:96`, the anonymous
handoff route. `isAbsentAiMiddleware` stays exported (`src/index.ts:256`) and answers only its own
question, `parse.ok === false && parse.reason === 'absent'`, with `parseAiMiddleware` published
beside it, because folding the two failure members into one boolean tells a host pre-checking a
malformed chain that it is absent, which is absence conflated with a value reintroduced at the public
surface by the fix for a hand-rolled foreign contract.

**Altitude:** one pack location with two filings, and the disagreement between them is the argument.
One lens traced `RouteGroup.use(false)` into the middleware runner and concluded the falsy entry
reads as end of chain, another concluded the mount merely succeeds with a chain the router cannot
run. Both are downstream of one decision, a hand-rolled shape check over a type owned by someone else
that enumerates the values it thinks are bad instead of the values it knows are good, and under a
total parse the disagreement stops mattering, which is why this invariant is deliberately designed
not to depend on the router's behaviour.

**Mechanism**: **one choke every path must traverse**, plus **a source scan in `npm run check`**. The
parse replaces the predicate at `mount_gate.ts:135`, both refusal arms route through it keeping the
existing `guard.ai_route_mount` reasons and adding `middleware_invalid` and
`companion_middleware_invalid` to that guard's declared tuple from B5, and the scan rule is narrow
and decidable: in `packages/ai/src/routes.ts` the member expressions `options.middleware` and
`options.companion.handoffMiddleware` may appear **only** as arguments to the two `assert*MountAllowed`
calls. Two identifiers, one file.

**Why the pattern becomes inexpressible, and the honest downgrade. The claim that this is enforced by
the type system alone is withdrawn; it was the strongest sentence in the first draft and it is
false.** `options` is the function parameter and stays in scope for the whole of
`multitenancyAiRoutes`, and the `as any` the router's typings require is precisely the construct that
makes `(group as any).use(options.middleware)` compile. "Cannot be written" is false. **"Is not
written, at two call sites, by construction, pinned by a scan"** is true, and that is the claim. What
the parse buys at the type level is real and narrower: the value handed to `group.use` is typed
`readonly AiMiddlewareEntry[]`, so the sink no longer accepts `unknown`, and re-widening it takes a
deliberate second `as any` that the scan sees. **What is not closed:** the scan matches member
expressions in one file, so a destructured alias or a computed access is a spelling it does not see,
and a chain assembled inside a helper module is outside its jurisdiction; the router's own handling
of a falsy entry stays unverified, deliberately.

**Fail posture:** fail-closed, and this is the one location in the rail where fail-closed is not
merely tidier. Under `acknowledgeNoMembershipGate: true` the mount gate's own warning
(`mount_gate.ts:152-155`) states the host chain is the only access control, so a chain the router
silently skips in that posture is an unauthenticated, cost-bearing mount, and on the companion route
it is worse because that route carries no principal at all by design.

**Mutant.** Restore the four-value enumeration and `security_ai_routes_mount_refusal.spec.ts` gains a
case iterating `[false, 0, {}, [false], [undefined], [null], ['']]` asserting each refuses with reason
`middleware_invalid`, which goes red. That is a real mutant and not a restatement, because the
current spec at `:80-87` iterates exactly `[undefined, null, '', []]` against exactly the
implementation's own enumeration (`mount_gate.ts:136-139`). The same iteration against
`companion.handoffMiddleware` must refuse with `companion_middleware_invalid`, and that is the case
that goes red on today's `routes.ts:96`. `isAbsentAiMiddleware(false) === true` and
`parseAiMiddleware(false)` reporting `reason: 'not_an_entry'` rather than `'absent'`, both through
the public barrel. Write `;(group as any).use(options.middleware)` back at `routes.ts:168` and the
scan rule goes red. **Null mutant:** rename the local `parse` to `chainParse`, move the
`assertCompanionMountAllowed` call three lines up, add a comment containing the words
`options.middleware` above the group; none may fail the scan, which reads comment-stripped source and
matches member expressions rather than text.

**Guard:** the rewritten refusal spec, which today cannot fail on this, the barrel spec, and the
raw-option scan rule. **Additive for every TypeScript host**, because
`AiRouteMiddleware = AiMiddlewareEntry | AiMiddlewareEntry[]` (`mount_gate.ts:16`) already excludes
`false` at compile time, so nothing that compiles today changes; breaking only for a JS host or an
`as any`, which is precisely the threat model the same file names for the sibling option at
`mount_gate.ts:355-357`. Publishing `parseAiMiddleware` adds a public symbol and moves the
api-extractor golden.

### B7. Every field a config interface declares is classified by who reads it, and the classification does not compile away

The AST pass that generates B3's key lists also generates `AI_CONFIG_FIELDS`, every fully qualified
field path reachable from `AiConfig` with heritage resolved, and `packages/ai/src/config_consumers.ts`
declares `Record<(typeof AI_CONFIG_FIELDS)[number], FieldConsumer>` where
`FieldConsumer = { kind: 'read'; module: string } | { kind: 'validate_only'; why: string } | { kind: 'resolved_only'; resolver: string; why: string }`.
A field with no entry does not compile, and a `kind: 'read'` entry whose named module does not mention
the field's identifier is a red `npm run check`. **The required-when-enabled rule for
`companion.handoffPerMinute`, the third mount-time precondition and `acknowledgeUnlimitedHandoff` are
all deleted.**

**Altitude:** R4 is the severest pattern in this domain and the rail filed it three times,
`handoffPerMinute`, `maxDistance` and `volumeThreshold`. The first answer was a mount-time question
about one field, and the review killed it correctly, because `handoffPerMinute` already resolves to a
shipped default of 12 and the rule would have broken every companion deployment to restate a number
that exists. The altitude the location actually needs is one level up and one stage earlier, not "did
the host set this number" but "does anything read it", asked of every field at build time, which
closes `handoffPerMinute` and the roughly twenty knobs nobody has checked.

**Mechanism**: **`Record<(typeof CLOSED_ARRAY)[number], V>`** over the generated `AI_CONFIG_FIELDS`,
plus **a source scan in `npm run check`**. The `Record` is the compile-forced half, so a new config
field cannot be added without classifying it and `handoffPerMinute` cannot stay unclassified; the
scan half checks a `kind: 'read'` entry's module mentions the identifier, in comment-stripped source.
**The boundary with D3-I7 is stated so the two scans do not collide.** D3-I7, in `06-extraction.md`,
landed an import-graph reachability scan over **modules** and explicitly retracted the identifier-read
version for being green on the very file it was written for. An import-graph scan cannot see this
defect, because `ai_companion_controller.ts` is reachable. This is a per-field classification at a
different granularity, and its weak half is scoped far more narrowly than D3-I7's was, one named
module per field rather than "somewhere on a request path". **Inexpressible:** a config field nobody
classified stops compiling, and that is the half that is a type.

**What is not closed. Nothing forces the classification to be true.** An author can write
`{ kind: 'read', module: 'services/ai_rate_limiter.ts' }` for a field that module never reads, and
the check passes the day the wiring lands and passes wrongly the day somebody re-reads a different
policy instead; a mention inside a dead branch counts as a mention, which is the distinction that
cost D3-I7 a rewrite, and nothing decidable short of dataflow analysis closes it. What the mechanism
buys is that the false statement has to be **written down as a sentence** next to three shipped
docblocks that already assert it, instead of being the absence of a thought, and that
`{ kind: 'resolved_only' }`, clamped into a settings object and read by nothing, becomes a category
an author chooses on purpose. It also classifies **config fields and not injected dependencies**, so
it does not see the same root wearing a dependency-injection costume; section 4 says who does.

**Fail posture:** build time only, since nothing here changes a boot or a request. **Mutant:** add a
field to any config interface with no entry and `npm run typecheck` fails; classify
`companion.handoffPerMinute` as `{ kind: 'read', module: 'src/services/ai_rate_limiter.ts' }` while
that module does not mention the identifier and `check-ai-config-consumers` goes red, which is
verified as the state today across its six sites and no consumer; delete `settings.payloadMaxBytes`'s
read site in the companion controller and the same scan goes red for a field that is genuinely
consumed, which is what proves the scan is not vacuous. **Null mutant:** reorder the entries of
`config_consumers.ts`, rename a local inside `resolveCompanionSettings`, and add a comment naming
`handoffPerMinute` to `ai_rate_limiter.ts`; the last must **not** turn the scan green, because a
comment is not a read. **Guard:** `scripts/check-ai-config-consumers.mjs`, a pure exported auditor
plus a focused unit spec, and the typecheck mutants. **Fully additive:** nothing in the config
surface changes shape, and `handoffPerMinute` keeps its type, its default and its ceiling.

## 4. What the adversarial review changed

Four of seven mechanisms were forcing nothing, and one was forcing the wrong thing hard enough to
break every valid embedding config. That is the rail's own count, and it is why this document is a
third draft.

**The generator would have refused the block it was written for, behind a green guard.** B3 rested on
an AST technique the repo already ships, and that technique reads `node.members`. Since
`AIEmbeddingConfig extends AIProviderConfig` (`define_config.ts:111`), the generated `embedding` list
would have omitted `apiKey`, `baseUrl`, `defaultModel`, `allowedModels` and `apiVersion`, and
`apiKey` is required and read at `validate_config.ts:2389`. `assertKnownKeys('embedding', ...)`
against that list refuses **every valid embedding config**, while the generator-diff guard reads
green throughout because it diffs the generated file against a fresh run of the same incomplete
parse: an existence check that finds the symbol and not the form.
`AIToolHostDefinition extends AIToolDefinition` (`:1422`) is the second instance.

**Three mechanisms were claimed as types and are scans**, and the document now says which half is
which rather than letting the strong half's grammar cover the weak one: B1's totality over the file,
B4's declaration half, and B6's "the raw option cannot reach the router", which was the first draft's
proudest sentence while `options` never leaves scope. **One invariant was cut at the root**, B7's
required-when-enabled rule, and replaced by the per-field classification the location actually needed.
Two whole controls came out of gaps the review found rather than out of the rail's filings: the
guard-reason vocabulary in B5, and the second raw middleware sink at `routes.ts:96`, the anonymous
companion route, which is the strictly worse half of B6's defect.

**Two rebuttals held on evidence.** The claim that generating the key lists hardwires the provider
vocabulary is refuted by the tree: `claude`, `deepseek` and `kimi` are declared members of
`interface AiConfig` (`define_config.ts:1549-1553`) rather than values of `AIProviderName`, and the
shipped contract spec already fails in both directions, so adding a provider block today is a
two-file edit blocked by a green spec and generating the list makes it a one-file edit, which is
strictly looser. The open half of `AIProviderName` lives in `allowedProviders` and is exercised right
now at `examples/api/config/multitenancy.ts:304`, `allowedProviders: ['mock']` with no top-level
`mock` block, because `assertProviderBlock` runs only for `BUILTIN_PROVIDERS`
(`validate_config.ts:296-300`). Separately, the objection that totality needs an exemption list for
`extract.schemas` and `models.tasks` is answered by computing the exemption from the declaration,
with the one concession taken: an open field is emitted explicitly rather than omitted, so a parse
failure stays distinguishable from an open domain.

**And the rail withdrew a false statement about its own evidence.** "There is no test anywhere that
has executed a successful mount" is wrong and withdrawn; the demo mounts for real and ten e2e specs
drive the mounted routes. The true statement is narrower and it is what B5 is built on: no spec
asserts on a mount **outcome**, and the skip path is executed silently by the demo on every run. That
correction made B5 cheaper, not dearer, because the harness already exists.

**The bundle-wide pass then corrected a count this document was asking the bundle to pin.** Open
decision 4 said the two corpora "overlap on `companion.handoffPerMinute`", one field, and recommended
a pin written to match. They overlap on **seven** fields at `e861abd`, and on eight once
`14-companion.md`'s P1 lands: `AICompanionConfig` declares nine (`define_config.ts:815-868`) against
`CompanionSettings`'s eight (`ai_companion_controller.ts:78-89`). The direction survives, because
keeping both corpora and pinning them was the right answer and the boundary this rail computed between
them is unchanged, but the scope did not: a spec written to the sentence as it stood would have pinned
one key and left `enabled`, `payloadMaxBytes` and `acceptedMediaTypes` free to drift, each carrying
exactly the same divergence risk. `handoffPerMinute` was only the field this rail happened to be
arguing about, because it is the R4 instance. The decision now names the seven, names the three fields
that sit on one side only, and states the pin as a walk over both sides.

**And section 7 did not say the words.** The honesty bound names the weak half of every one of the
seven mechanisms individually and concretely, which is the harder thing to write, and none of those
seven clauses used the phrase `honest weak mechanism`, which is what the foundation's convention and
`README.md` section 7 count by. A reader auditing the bundle with that grep would have read this rail
as claiming seven mechanisms with no labelled weak half at all. The label is added to the sentence
that introduces the clauses and the clauses themselves are untouched, because replacing them with a
keyword would trade the best disclosure this rail has for the keyword. `README.md`'s count is over
invariant sections and does not move: this rail's three are B1, B3 and B4.

### The withdrawn rebuttal, and why it is the most instructive thing in the bundle

One reviewer finding was rebutted and the rebuttal was wrong. **This document withdraws it.**

The finding was that after the companion rail's D8-I1 lands, B7's first-form mount precondition asks
a question whose answer is always yes. The rail rebutted it on a single premise, stated three times
in the analysis: that D8-I1's "the policy is never absent" property had itself been refuted and
**that the companion rail had no repaired design**, so `ai_companion_controller.ts:336` would go on
reading `(this.deps.rateLimiter ?? DISABLED_AI_RATE_LIMITER).check(...)` against an optional dep at
`:157-158` and a limiter built with `policy: undefined` (`ai_rate_limiter.ts:146-149`).

The premise was false when it was written. The companion rail was repaired in the same batch, in a
process running alongside this one. **D8-I1's repaired form makes `AiCompanionControllerDeps.rateLimiter`
a required constructor field and deletes the `?? DISABLED_AI_RATE_LIMITER` at `:336`**, so the route
cannot reach the one limiter in the package built to have no policy and a `{ count: 0 }` consumer,
and a re-added `??` on a non-optional field is dead code. The reviewer was right. Three consequences
follow, and they are written here rather than left in a ledger:

1. **The fix-order row changes meaning.** It read "a repaired D8-I1, which does not exist". D8-I1
   exists, and `19-execution.md` puts it in wave 9, one wave before this one, so the constraint is
   satisfied by the wave order rather than left open. The row survives as a **guard against
   reordering**: if this rail ever lands first, the honest entry for `companion.handoffPerMinute` is
   `{ kind: 'resolved_only', resolver: 'gateway/ai_companion_controller.ts' }`, which is true, is
   uncomfortable to write next to three docblocks that say otherwise, and is what an operator would
   want the build to keep saying.
2. **The location's closure is joint, and this document says so.** `COVERAGE.md` is generated and
   still names B7 as the owner of `routes/mount_gate.ts:299`; that attribution stands and must not be
   hand-edited. What changes is the claim underneath it. The confirmed framing, "the shipped default
   installs no bound", is closed by D8-I1's wiring in wave 9, in `14-companion.md`. What B7 closes,
   and what nothing else in the corpus closes, is the recurrence: after wave 10 the field's unread
   state is a compile error, and the roughly twenty unchecked knobs are classified for the first
   time.
3. **Two known-uncaught rows are rewritten as the reviewer had them.** The handoff limiter's bucket
   key, `fingerprint: sessionId` read from a client header at `ai_companion_controller.ts:318` before
   `claimToken` at `:356` proves the session was ever minted, is no longer "nothing reaches it":
   D8-I1 brands the fingerprint with three server-derived producers and makes the tenant-wide bucket
   the primary bound, and the surviving residue is the one D8 records itself, that
   `sessionFingerprint(headerValue)` still compiles because a brand forces a derivation's shape and
   never its provenance. And the optional-dependency row, an injected dep whose default is the
   disabled form of a control, is closed for this field by the required constructor field, oracled by
   a ts-morph contract spec asserting the property has no question token. What stays uncaught is the
   **class**, because that oracle is pinned to one field and nothing forbids the next controller dep
   whose absence quietly disables a control. B7 does not see it either, since it classifies config
   fields and not dependencies.

`19-execution.md` section 3 records this alongside the three other cross-rail constraints that named
a rail being repaired concurrently, one of which also needed correcting. The lesson is not that
parallel design was wrong. It is that a rebuttal resting on a sibling's **state** rather than on the
tree has a shelf life, and that a bundle whose thesis is "each piece was reviewed as correct in
isolation" was always going to reproduce that failure at least once. `FIXORDER.md` is generated from
the analyses and still carries the row with its withdrawn premise; this document is where the
correction lives, exactly as `19-execution.md` says.

## 5. Fix order

Ten constraints, generated into `FIXORDER.md`. Three cross into other rails.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **B3's heritage-resolving generator, with the anti-incomplete-parse test naming `apiKey`** | Any `assertKnownKeys` call added to a validator over an interface with an `extends` clause | The hardest ordering in the rail. A generator reading `node.members` emits an `embedding` list without `apiKey`, so the walk **refuses every valid embedding config**, on the block B3 names as its highest-consequence member, while the diff guard reads green because it diffs a parse against itself. Landing the walk before the parse is fixed is a boot-breaking regression protected by its own guard. |
| **B5's `reasons` field and the narrowed `emitAiGuardEvent`** | Any new guard reason from B4, B5 or B6 | A reason is free-form metadata today: no enumeration on the registry entry, `TRIP_MATRIX` keyed by guard id with one recipe each, and the only assertion anywhere a 64-character bound (`security_ai_guard_emission_matrix.spec.ts:1393-1397`). Adding five reasons first means adding five strings no gate can distinguish from typos to a vocabulary of 92, then retro-fitting the type over a corpus already wrong. |
| B6 (parse both chains) | B5 (typed mount outcome) | B5 makes the mount report `registered` and log it. If `options.middleware` can still be `false` or `[null]` at `routes.ts:168`, that success line is printed over a group whose chain the router either skips or cannot run: a confident success report on top of an illegible per-request failure, worse than today's silence. B6 also widens both `assert*MountAllowed` returns, which B5 edits, so the second order edits them twice. |
| B3 (unknown-key totality) | B1 and B2's new refusals for `cost`, `embedding`, `retrieval`, `tools`, `providerCircuit` and `rateLimit` | Those refusals turn silent configs into boot aborts. In a block with no key walk, the cheapest way a host makes a boot abort go away is to mistype the field they were told to fix, `maxChunkChars` becoming `maxChunkChar`, which restores the default, passes boot, and leaves them believing they complied. |
| **D5-I3's reserve-site derivation** (`08-cost-quota.md`, closing `embedding_ingestion_service.ts:280`) | It lands **with** B2's embedding relation, never after, **and B2 adopts D5-I3's divisor**, `cost.charsPerTokenEstimate` | Cluster 8: the two halves must be fixed together and the config half is the root. The boot relation alone bounds `maxChunkChars` and does nothing for the `sourceUrl` path, which pushes the whole fetched document as one text with no `maxChunkChars` check (`embedding_ingestion_service.ts:144`). The divisor is this rail's own correction: on `charsPerTokenEstimate: 2` the currency side reads chars over 2 while the token side reads chars over 4, D5-I3's own title violated by the boot check meant to enforce it. |
| **D5-I6's `check-ai-host-seams-raced.mjs` and the race at `injection_gate.ts:56`** (`11-host-seams.md`) | B4's `classifierTimeoutMs` field | Shipping the field first produces a knob that is documented, bounded at boot, resolved, and read by nothing. That is the R4 family, and **this pack already contains that exact shape three times**. A timeout field with no race is worse than no field, because the operator now believes the classifier is bounded. `11-host-seams.md` owns the enumeration and carries this invariant as S3. |
| **D8-I1's required `rateLimiter` field and fingerprint brand** (`14-companion.md`, wave 9) | B7 classifying `companion.handoffPerMinute` as `{ kind: 'read' }` | **This row's premise was corrected; section 4 records the withdrawal.** D8-I1 is repaired and lands in wave 9, so the ordering holds by the wave order and the row survives as a guard against reordering. Land B7's table first and the honest entry is `{ kind: 'resolved_only' }`, because classifying a field as read on the strength of an unlanded design reproduces the failure D3-I7 retracted its first scan for: a green build over a field still read by nothing. |
| The bucket-key fix, keying the handoff limiter on something an anonymous caller cannot vary (today `fingerprint: sessionId` at `ai_companion_controller.ts:318`, read before `claimToken` at `:356`) | Any change making `handoffPerMinute` the handoff's live bound | Wiring the number in while the bucket key is a client-chosen header manufactures a brand-new R4: a control the build asserts is consumed, the doctor reports as present, and N header rotations defeat by producing N buckets. Cluster 2 says it directly. |
| The dispatch-policy fix, `guard.ai_rate_limited` being left `broadcast` at `isthmus/ai_guard_registry.ts:219-232` | The same change that makes the handoff limit fire | Once the limit fires it fires from anonymous traffic on this route and exhausts the shared per-severity dispatch window, the precise harm the file's own argument at `:838` says count-only telemetry exists to prevent for the sibling guard. |
| B2's `maxDistance` refusal | Nothing, but note it makes the semantic-cache double count unreachable rather than fixed | With `maxDistance` set and no embedding block, `ai_semantic_cache_miss` is emitted twice per shareable request (`ai_chat_controller.ts:519`, `:1728`), against the invariant stated at `:512-516`. Refusing the config removes the only configuration that reaches it, so the double count survives as latent code with a now-false comment at `:1724`. The gate at `ai_chat_controller.ts:740` is D13-I3's, in `17-chat-retrieval.md`, and must move in the same change or the next config that reaches it re-opens the defect. |

## 6. Acceptance

- `check-ai-config-bounds.mjs` and `check-ai-config-consumers.mjs` are registered in
  `scripts/check.mjs`, each a pure exported auditor with a focused unit spec, each with its positive
  mutant red and its null mutant silent.
- Three specs are red first: `behavior_provider_circuit_config.spec.ts` on `{ volumeThreshold: 513 }`,
  `behavior_retrieval_limit.spec.ts` on the unclamped fallback with the docblock sentence that keeps
  it constructing the resolver's arguments directly, and `behavior_injection_gate.spec.ts` on the
  never-settling classifier, which today hangs.
- `security_ai_routes_mount_refusal.spec.ts` iterates the admit-list cases against **both** chains,
  the companion case being the one that is red on today's `routes.ts:96`, and the two mount cases run
  on an isolated router fixture with the demo's silent skip asserted as an e2e case that emits
  nothing.
- `behavior_ai_config.spec.ts:266-278` and `behavior_semantic_cache_config.spec.ts:38-41` are
  rewritten in their own PR description rather than folded into a diff, because each asserts the
  defect state as the contract.
- The generated `embedding` key list contains `apiKey`, asserted by name, and boot refuses
  `{ maxLimit: 5 }` with `defaultLimit` unset and `{ defaultLimit: 5000, maxLimit: 5000 }` while
  still accepting `defaultLimit === maxLimit`.
- `npm run typecheck` fails on a config field with no `config_consumers.ts` entry, a nested block
  with no `AI_CONFIG_BLOCKS` entry, a registry entry with no `reasons`, a misspelled reason at an
  emit site, and a field added to `AIProviderConfig` without regenerating.
- The api-extractor golden is refreshed in the same change that publishes `parseAiMiddleware`.
- Fourteen locations closed, and `COVERAGE.md` still reads 183 of 183.

## 7. Honesty bound

Every mechanism here carries a labelled weak half, each an **honest weak mechanism** in the
foundation's words, and they are not the same weak half. **B1's numeric rule is a compile error for
helper call sites and a scan for the file**, that scan governs one file, and its hex arm is wiring
rather than a type. **B2's brand forces the path and not the clamp**, its safety coming from the
boot relation, and its `maxDistance` arm is a boot check plus a doctor check and nothing more. **B3
makes the key list total by construction and cannot make a validator consult the right one.** **B4's
signal is a compile error and its raced-ness is a scan**, with the "one way to declare a host
callback" claim withdrawn outright. **B5's union is a compile error for a closure that returns
nothing and a spec for a closure that returns a lie**, and the reason narrowing lives at the AI
wrapper rather than at the kernel emitter. **B6 is a total function plus a scan**, and its "the type
system alone" claim is withdrawn. **B7's classification is a compile error and its truth is a
grep.**

Boot cannot see a request-time fact, and two locations say so rather than pretending otherwise.
`validate_config.ts:1969` is claimed for the static registry only, the drop signal being D4-I3's in
`07-tools-hitl.md`, and `routes/mount_gate.ts:299` is claimed for its boot-time half, with the wiring
and the bucket key belonging to `14-companion.md` as section 4 records.

This rail did not verify `@adonisjs/http-server`'s handling of `RouteGroup.use(false)`, the runtime
call graph inside `ai_rate_limiter.ts`, D5-I3's embedding arithmetic, D3-I6's relation-table shape or
D3-I7's reachability scan. B6 is deliberately designed not to depend on the first, and the rest are
read in their repaired form and taken as landed. Anchors are from `e861abd` and will drift as waves
land.

Two residues are recorded rather than closed, so the next author cannot walk into them: a validator
consulting the wrong generated list, which a cheap identifier-matching rule would catch and which is
deferred because it is a rule about the fix rather than about the defect, and `x as RetrievalLimit`
at any call site, for which nothing stronger than a scan exists in TypeScript.

And the bound binding the whole bundle applies here without exception. **Every claim in this document
that a guard goes red, that a spec stays green, or that a mutant is caught was read from spec source
during the design pass. Not one was verified by planting the mutant and watching the run.**
Converting those readings into observations is work item one of `18-verification.md`, and until that
is done the mechanism half of this rail is a set of hypotheses with file and line numbers attached.

## 8. Open decisions owned by the user

1. **Does `semanticCache.maxDistance` move under `AIEmbeddingConfig`, or stay a boot relation plus a
   doctor check?** Recommended: stay, behind the paired `acknowledgeInertSimilarityTier` boolean and
   the new `ai_semantic_cache` check. Moving it is a published-type break for a knob with one
   conditional consumer, and the additive form is honest about being the rail's weakest mechanism.
   Revisit the day a second conditionally-consumed knob appears, because two is a pattern.
2. **Is the embedding derivation taken with its runtime edge?** Recommended yes, landed with D5-I3
   and never separately. It is breaking at boot and, through the derived default, at runtime: a
   `sourceUrl` ingest at the shipped 1 MiB `ingestionMaxBytes` starts answering 402 where it answered
   202. That is an honest reservation replacing a silent eight-fold under-reservation, and the
   release note has to say so in those terms.
3. **Is `parseAiMiddleware` published?** Recommended yes. `isAbsentAiMiddleware` is already exported
   at `src/index.ts:256`, and leaving only the boolean is what forces a host pre-checking a chain to
   read "absent" for "malformed". It adds a public symbol and moves the api-extractor golden.
4. **Do B7's `AI_CONFIG_FIELDS` classification and the companion rail's `COMPANION_BOUND_CONSUMERS`
   stay two corpora?** They answer different questions, one over declared config fields and one over
   resolved settings, and **the overlap is seven fields today, not one**. `AICompanionConfig` declares
   nine (`define_config.ts:815-868`) and `CompanionSettings` declares eight
   (`ai_companion_controller.ts:78-89`); the intersection by name is `enabled`, `sessionTtlMs`,
   `tokenTtlMs`, `maxStreamsPerUser`, `payloadMaxBytes`, `handoffPerMinute` and `acceptedMediaTypes`,
   and it becomes eight once `14-companion.md`'s P1 adds `handoffPerTenantPerMinute` as a config field
   and P5 resolves it, which is why P5's unconditional doctor row interpolates it off the resolver.
   Three fields sit on one side only: `AI_CONFIG_FIELDS` alone carries `companion.authorizeHandoff`
   and `companion.acknowledgeNoCompanionGate`, which are declared config and never become resolved
   settings, and `COMPANION_BOUND_CONSUMERS` alone carries `leaseTtlMs`, derived from the heartbeat at
   `ai_companion_controller.ts:138` and never a config field. Recommended: keep both and pin them over
   that whole set rather than over one field. The architectural spec walks both sides, the `companion.`
   slice of `AI_CONFIG_FIELDS` and `keyof CompanionSettings`, requires a key present on both to name
   the same module in `config_consumers.ts` and in `COMPANION_BOUND_CONSUMERS`, and requires a key
   present on one side only to be one of those three by name, so a fourth exemption cannot be added
   silently. `handoffPerMinute` is only the field this rail argued about, because it is the R4
   instance; `enabled`, `payloadMaxBytes` and `acceptedMediaTypes` carry the same divergence risk and
   a pin written to one key would not see them. What the pin buys is that the two tables cannot
   disagree about which module reads a field, never that either of them is true, and B7's residue
   already says why. Two peer tables offered as a free choice is R14's own root, which B1 exists to
   close, and this bundle should not ship the pattern it is closing. P5 in `14-companion.md` owns the
   other half of this decision.
5. **Do any of the new boot refusals ship as a warning first?** Recommended no. B1, B2 and B3 each
   refuse a configuration that boots today, and in all three the failure they replace is silent
   success: an inert breaker that reads healthy, an under-reservation that looks like a working
   budget, a swallowed key on the one hook whose absence fails open. A warning about a state that
   already looks healthy is the definition of an ignorable control. What the user owns is the
   announcement rather than the posture: one release note naming every newly refused shape, published
   with the wave rather than after it.
