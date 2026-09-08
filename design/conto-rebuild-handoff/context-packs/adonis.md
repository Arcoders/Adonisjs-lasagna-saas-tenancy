# Context pack — the house idiom, taken from `packages/ai`

Scope: the conventions a new `conto` (money-ledger) design must obey. Every claim below
was read in the file cited. Absences are stated explicitly with what was searched.

Repo: `C:/multitenancy-package`. Kernel = `packages/core`. Most rigorous satellite =
`packages/ai`. Money satellite today = `packages/billing`.

---

## 0. The headline gap: billing has almost none of this

Searched for, and **DID NOT FIND**, in `packages/billing`:

| Mechanism | `packages/ai` | `packages/billing` |
|---|---|---|
| Eager config validator with a single reject funnel | `src/validate_config.ts` (2646 lines) | **absent** — `ls packages/billing/src/validate*` → nothing; `grep -rn "assertBillingConfig"` → no hits |
| Guard registry / Isthmus | `src/isthmus/` (4 files) | **absent** — no `packages/billing/src/isthmus` directory |
| api-extractor golden | 7 configs + `etc/*.api.md` | **absent** — no `api-extractor*.json`, no `etc/` |
| Total `Record<Code, …>` for status + retryability | yes, two of them | **no** — a hand-maintained `Set` (see §9) |
| Config presets | `src/config_preset.ts` + `AI_PRESETS` | absent (and probably shouldn't be copied blind) |

**A conto design must therefore build all of these, not extend them.** The mould is in
`packages/ai`; billing is the thing being replaced, not the thing to imitate.

---

## 1. The `fail()` funnel — `packages/ai/src/validate_config.ts`

### Exact signature and what it emits

`packages/ai/src/validate_config.ts:164-169`:

```ts
function fail(message: string): never {
  emitAiGuardEvent('guard.ai_config_invalid', {
    metadata: { reason: message.slice(0, 64) },
  })
  throw new Error(message)
}
```

Its docstring (`:157-163`) states the rule verbatim:

> The single reject choke for config validation: every branch routes through
> here so the `guard.ai_config_invalid` emission cannot drift from the throw
> (one emit point instead of one per message). Config-phase trips usually have
> no wired emitter yet, so the dispatch lands in the counted no_emitter drop;
> the loud boot abort is the operator-facing signal.

Note the `.slice(0, 64)` — the reason is truncated before it can ride an event.

**Public re-export**, so code with container access routes through the SAME emit + throw
rather than a parallel one (`:177-179`):

```ts
export function failAiConfig(message: string): never {
  return fail(message)
}
```

`failAiConfig` is what `src/config_preset.ts:35` calls, and what the provider's
boot-time crypto-peer check calls.

### TRAP: the config-phase emission is invisible as an event

`emitAiGuardEvent` at config phase has no booted app, so the dispatch fails and is
counted in `dropped{no_emitter}` (`packages/core/src/sdk/guard_audit.ts:341-343`).
The counter moves; no listener ever fires. **The throw is the operator signal, not the
event.** Do not design a config-phase alerting path around the guard event.

### `assertBoundedInteger` and its siblings — the exact mould

`packages/ai/src/validate_config.ts:2618-2632`:

```ts
/** A tunable numeric knob, when present, must be a positive finite integer. */
function assertPositiveInteger(label: string, value: unknown): void {
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    fail(`[ai] config.ai.${label} must be a positive integer`)
  }
}

/** A tunable numeric knob, when present, must be a positive integer no larger than `max`. */
function assertBoundedInteger(label: string, value: unknown, max: number): void {
  if (value === undefined) return
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0 || value > max) {
    fail(`[ai] config.ai.${label} must be a positive integer <= ${max}`)
  }
}
```

Properties a designer must copy:
- `undefined` returns — the knob is optional, only a present-but-wrong value throws.
- `value: unknown`, not `number | undefined`. The runtime check is the contract; the
  type is not trusted (a host in plain JavaScript never sees it).
- Zero is refused by both (`<= 0`). If zero is a legal posture the design needs a
  *different* helper — see `assertExtractBound('maxRepairAttempts', …, 0, MAX)` at
  `:1144-1149`, whose comment says "Zero is allowed and means 'one attempt, no
  re-asks', which is a real posture".

Three **block-scoped range variants** exist because the message must name the block.
Do not generalise them into one; the house made them three on purpose:

- `assertBound(key, value, min, max)` — `:960-965`, message `[ai] config.ai.vision.${key} must be an integer between ${min} and ${max}`
- `assertDocumentBound(key, value, min, max)` — `:947-957`, `…config.ai.documents.${key}…`
- `assertExtractBound(key, value, min, max)` — `:1469-1479`, `…config.ai.extract.${key}…`

### How a `DEFAULT_*` / `MAX_*` pair is asserted

The pair lives in `constants.ts`; the *assertion* lives in `validate_config.ts` and
names the `MAX_` constant, never a literal. Canonical call
(`packages/ai/src/validate_config.ts:309`):

```ts
assertBoundedInteger('idempotencyTtlMs', config.idempotencyTtlMs, MAX_IDEMPOTENCY_TTL_MS)
```

and the companion tool-loop pairs at `constants.ts:837-841`:

```ts
export const DEFAULT_AI_MAX_TOOL_ROUNDS = 4
/** Hard ceiling on the tool-loop round count, regardless of config. */
export const MAX_AI_TOOL_ROUNDS = 8
```

**The rule, stated at `validate_config.ts:1085-1089`** (about the three reference
bounds), is the load-bearing sentence for a money design:

> The three reference bounds refuse at boot what the gate would otherwise clamp at
> request time. Both exist on purpose and they are not redundant: an operator who
> wrote 500 meant 500, and silently running 64 for the life of the deployment is
> how a budget stops being the number anybody believes. The clamp stays as the
> runtime backstop for a value that reaches the gate without passing through here.

So: **boot refuses, request-time clamps, and both ship.** Not one or the other.

The same posture is restated for the vision block at `:766-772`:
"Every bound is validated with a CEILING rather than merely clamped, so a host that
writes a number out of range learns at boot rather than discovering at runtime that
its number was quietly replaced by ours."

### Cross-field assertions on RESOLVED values

`:731-745`. Two TTLs are compared *after* defaults are applied, not as declared:

```ts
const sessionTtl = companion.sessionTtlMs ?? DEFAULT_AI_COMPANION_SESSION_TTL_MS
const tokenTtl   = companion.tokenTtlMs   ?? DEFAULT_AI_COMPANION_TOKEN_TTL_MS
if (tokenTtl >= sessionTtl) { fail(…) }
```

Comment (`:731-735`): "checked against the RESOLVED values rather than the declared
ones, so a host that sets only one of the two is judged on what will actually run."

A ledger design with a hold TTL vs a settlement TTL must do exactly this.

### Closed key sets — an unknown key aborts boot

`AI_CONFIG_KEYS` at `:194-233` is a `readonly string[]` of every accepted top-level key,
pinned against the `AiConfig` interface by
`contracts_ai_config_keys_match_interface.spec.ts`. Nested blocks each have their own:
`COMPANION_KEYS:646-656`, `VISION_KEYS:748-757`, `DOCUMENTS_KEYS:874-880`,
`EXTRACT_KEYS:968-984`.

The refusal message (`:271-279`) is worth copying verbatim in tone:

> `An unknown key is a typo more often than an extension, and a typo here leaves the
> option it was meant to set at its default with nothing to say so.`

### TRAP: the accepted-key list and the ADVERTISED list are different objects

`packages/ai/src/validate_config.ts:243`:

```ts
const ACCEPTED_HERE: readonly string[] = AI_CONFIG_KEYS.filter((key) => key !== 'preset')
```

Because `preset` is a real authoring field that must be *gone* by validation time.
Docstring `:236-242`: listing it as accepted "sends an operator off to add the key and
earn a second boot abort from the same call." A conto design with any authoring-time-only
field needs the same split.

---

## 2. `packages/ai/src/constants.ts` — how thresholds are declared

2307 lines. Every tunable is a named export with a JSDoc that says **what it bounds,
why that number, and how a host changes it**. No value is inlined at a call site.

Module docstring (`:1-7`):

> Everything the streaming spine treats as tunable lives here as a named constant
> with a sane default, so no value is inlined at a call site and a host can override
> it through `config.ai`. Provider-specific defaults (base URLs, models, the Anthropic
> version header) live next to their providers, not here.

### The three declaration shapes

**(a) Host-tunable default**, ending with the config path:

```ts
/**
 * Default per-request output token cap when neither the request nor
 * `config.ai.maxTokens` names one. Becomes the quota reservation's worst case,
 * so it is deliberately conservative. Tunable via `config.ai.maxTokens`.
 */
export const DEFAULT_AI_MAX_TOKENS = 1024          // constants.ts:26-30
```

**(b) `DEFAULT_` + `MAX_` pair**, where the MAX names the clamp target:

```ts
export const DEFAULT_MAX_TOOL_ARGS_CHARS = 8_000   // :903, "clamped to {@link MAX_TOOL_ARGS_CHARS}"
export const MAX_TOOL_ARGS_CHARS = 16_000          // :906, "Hard ceiling …, regardless of config."
```

**(c) The `Not host-tunable` convention.** The exact phrase, with the reason always
attached in the same sentence:

- `constants.ts:145-150`
  ```ts
  /**
   * Hard cap on the bytes of one cached idempotent response. A completed stream
   * over the cap simply is not cached (the stream itself is never aborted for
   * cache reasons). Not host-tunable: the cap protects the shared cache backend.
   */
  export const AI_IDEMPOTENCY_MAX_BYTES = 262_144
  ```
- `:212-217` — `AI_IDEMPOTENCY_KEY_MAX_LENGTH = 200`, "Not
  host-tunable: the bound protects the key-derivation input."
- `:673-674` — `AI_SOURCE_MAX_CHARS = 512`, "Hard bound on the `source` key length. Not host-tunable."
- `:908-909` — `MAX_TOOL_DEFS = 64`, "Not host-tunable."

**The rule the phrase encodes:** a bound is not host-tunable when it protects something
the host does not own — a *shared* backend, a *derivation input*, or a *process-memory*
residency. Stated most sharply at `:260-265` for `MAX_AI_OUTPUT_OVERLAP_CHARS`:

> The retained tail is post-redaction text held in process memory for the life of
> one stream, so it is bounded by mechanism rather than by a host's judgement.

There is a **fourth, softer form**: deliberately not a config option, with the reason
being config-surface cost. `AI_REDIS_SCAN_BATCH` at `:708-722`:

> Deliberately NOT a config option, unlike almost everything else in this file. A host
> cannot answer "how many keys per round trip" better than this number does, and every
> config key added is a validation rule, a documentation row and a typo that silently
> disables something. The named constant is the whole of the promise here: a purge
> never inlines a batch size in a branch.

### Traps in this file a money design will hit

**A published retention bound must be the MAX over every writer, and enforced.**
`AI_MAX_RESIDUAL_TTL_MS` at `:980-999`, derived not written:

```ts
export const AI_REVIEW_HOLD_TTL_MS = TOOL_CONFIRMATION_TTL_MS + AI_REVIEW_HOLD_TTL_MARGIN_MS  // :978
export const AI_MAX_RESIDUAL_TTL_MS = AI_REVIEW_HOLD_TTL_MS                                   // :999
```

Its docstring records the exact bug: the config validator capped
`ai.idempotencyTtlMs` at 5 min and *said why*, and then a review hold was given a
longer package-chosen lifetime that no host could see. "A host shrinking
`idempotencyTtlMs` to ten seconds for privacy changed nothing about the single most
content-dense thing the package stores." The fix: state the bound once as the maximum
over every writer, **enforce it** (`save`/`saveDurable` refuse a longer lifetime) and
pin it with an architectural spec.

Meanwhile `MAX_IDEMPOTENCY_TTL_MS` (`validate_config.ts:121-131`) is *exported* solely
so a spec can pin the ordering between the two "in files that never meet."

**Derive rather than write down two numbers that must relate.** `:965-978`:
"deriving is strictly stronger, because there are no longer two numbers to drift apart.
The spec stays anyway, to catch anyone who un-derives it."

**A ceiling can be wrong for a share of the world.** `AI_HOLD_ENVELOPE_BYTES_PER_CHAR`
(`:159-210`) was `2` and every CJK document (3 bytes/char) failed *after the provider
had been paid*. The docstring is a full derivation table. A money design that bounds a
byte budget from a character budget must do the same arithmetic.

**A permissive-detector inclusion rule.** `AI_DLP_DETECTORS` (`:275-298`) is
`Object.freeze([...] as const)` and the docstring states the rule rather than the list:

> a detector ships built-in only if a match is decidable by a checksum or a
> structural parse, so its false-positive rate is a property of the pattern rather
> than of the corpus. Names, addresses, dates of birth and "PHI" are not decidable
> that way and are deliberately absent […] A vendor prefix like `sk-` is excluded
> for the same reason: no checksum.

The paired action set (`:308`) ships `'observe'` as a documented rollout mode:
`AI_DLP_ACTIONS = Object.freeze(['mask', 'block', 'observe'] as const)`, default
`'block'` (`:313`).

**Metric names are written out, never interpolated.** `:373-383`:

```ts
export const AI_OUTPUT_DLP_METRICS = {
  'pan-luhn': 'ai_output_dlp_pan_luhn',
  …
} as const satisfies Record<AiDlpDetector, string>
```

Comment: "a metric name assembled at runtime is a metric family per input value
(invariant I11)."

---

## 3. The guard registry — `packages/ai/src/isthmus/`

Four files: `ai_guard_registry.ts` (937 lines, 47 entries),
`ai_guard_audit.ts`, `ai_metric_counters.ts`, `no_silent_ai_guard_allowlist.ts`.

### Why a satellite keeps its OWN registry

`ai_guard_registry.ts:8-34`:

> The kernel registry is closed to satellites by design (its id union derives
> from its own literal array and its CI gate scans core only), so the satellite
> keeps its own registry and dispatches the kernel's PUBLIC
> `IsthmusGuardTripped` event class, whose payload `id`/`event` are plain
> strings precisely so hosts can subscribe once without knowing every guard.
> The `ai_` class segment in ids and event names makes collision with kernel
> entries structurally impossible while staying inside the documented
> `isthmus:<pillar>:<class>:<outcome>` taxonomy.

Confirmed: `scripts/check-isthmus.mjs:35` — `const CORE = join(ROOT, 'packages/core')`;
lines 6-8 name only `packages/core/src/isthmus/registry.ts` and
`no_silent_guard_allowlist.ts`. **A conto registry gets its own file, its own
allowlist, and its own architectural spec.**

The docstring also lists **deliberate non-entries** (`:22-33`) — sites that refuse but
are not registered, each with a reason: a wrapper around a kernel guard that already
emits (double-counting), API-misuse errors that are not refusals of untrusted input, and
a compile-time `assertNever` backstop.

### The entry shape — every field

`ai_guard_registry.ts:36-72`:

```ts
/** ISO calendar date, e.g. '2026-07-02'. */
type IsoDate = `${number}-${number}-${number}`

interface AiGuardRegistryEntryShape {
  /** Stable id, `guard.ai_<name>`. This is what call sites pass to emitAiGuardEvent. */
  readonly id: `guard.ai_${string}`
  /** Every AI guard gates (rejects); the satellite has no seal or audit pillar entries. */
  readonly pillar: 'guard'
  /** Short bug-class tag for dashboards and triage. */
  readonly bugClass: string
  readonly failMode: IsthmusFailMode
  /** 'config' = trips at boot/registration and aborts the deploy; 'runtime' = per request. */
  readonly phase: IsthmusPhase
  readonly event: `isthmus:guard:ai_${string}:rejected`
  readonly severity: IsthmusSeverity
  readonly dispatchPolicy?: 'broadcast' | 'count-only'
  /** Required, non-empty: why this guard exists. */
  readonly evidence: IsthmusEvidence
  /** Path of the module containing the throw site(s), relative to packages/ai/. */
  readonly guardFile: string
  readonly reviewed: IsoDate
  /** Drives the 6-month review, matching the kernel registry's cadence. */
  readonly nextReview: IsoDate
}
```

The kernel types (`packages/core/src/types/isthmus.ts`):

```ts
export type IsthmusPillar       = 'guard' | 'seal' | 'audit'          // :9
export type IsthmusSeverity     = 'critical' | 'high' | 'warn' | 'info' // :12
export type IsthmusFailMode     = 'closed' | 'open'                    // :15
export type IsthmusPhase        = 'config' | 'runtime'                 // :21
export type IsthmusEvidenceKind = 'cve' | 'incident' | 'inherent-risk' | 'invariant' // :24
export type IsthmusDropReason   = 'rate_limited' | 'no_emitter' | 'metadata_bounded' // :34
export interface IsthmusEvidence {  // :37-40
  readonly kind: IsthmusEvidenceKind
  readonly ref: string
}
```

### How the id union is derived

`ai_guard_registry.ts:892-905`:

```ts
} as const satisfies readonly AiGuardRegistryEntryShape[]

/** Compile-time union of all registered AI guard ids. */
export type AiGuardId = (typeof AI_GUARD_REGISTRY)[number]['id']

/** A single registry entry, literal-narrowed. */
export type AiGuardRegistryEntry = (typeof AI_GUARD_REGISTRY)[number]

const BY_ID = new Map<AiGuardId, AiGuardRegistryEntry>(
  AI_GUARD_REGISTRY.map((entry) => [entry.id, entry])
)
```

`as const satisfies` — **not** a type annotation on the const. The distinction is
spelled out in `constants.ts:361-365` for `AI_PRESETS` and applies identically here:
`satisfies` on the literal makes an unknown cell a compile error while keeping the
literal types that make the id union exact; an annotation would widen and lose both.

### TRAP: an optional registry field is NOT on the derived union

`ai_guard_registry.ts:907-927`:

```ts
/**
 * The registry read as its SHAPE rather than as its literals.
 *
 * `as const satisfies` gives every entry a literal type carrying only the keys that
 * entry actually wrote, which is what makes the id union exact. The cost is that an
 * OPTIONAL field is not on the union at all unless every entry declares it, so a
 * reader asking "what is this guard's dispatch policy" cannot ask the union without
 * a cast. One widened view, assigned once, keeps that reader honest.
 */
const SHAPED: readonly AiGuardRegistryEntryShape[] = AI_GUARD_REGISTRY

export function aiGuardDispatchPolicy(id: AiGuardId): 'broadcast' | 'count-only' {
  return SHAPED.find((entry) => entry.id === id)?.dispatchPolicy ?? 'broadcast'
}
```

Note the default (`'broadcast'`) is spelled out in ONE place, "because a reader that
guessed differently would decide that a guard classified attacker-reachable may
broadcast after all" (`:918-924`).

Lookup with a loud miss (`:929-936`):

```ts
export function aiGuardEntry(id: AiGuardId): AiGuardRegistryEntry {
  const entry = BY_ID.get(id)
  if (!entry) { throw new Error(`[ai] unknown AI guard id: ${id}`) }
  return entry
}
```

### How an event is emitted BEFORE a throw

The satellite binds one instance of the shared kernel factory —
`packages/ai/src/isthmus/ai_guard_audit.ts:31-36`:

```ts
export const AI_GUARD_REJECTIONS_METRIC = 'ai_guard_rejections'

const audit = createGuardAudit<AiGuardId>({
  lookup: aiGuardEntry,
  metricName: AI_GUARD_REJECTIONS_METRIC,
})
```

and re-exports the emit with the contract in its docstring (`:65-74`):

```ts
/**
 * Record an AI guard trip: bump the counters, bridge the per-tenant metric,
 * then dispatch the public `IsthmusGuardTripped` event (best-effort,
 * rate-limited, fire-and-forget). Synchronous and it NEVER throws. Call it on
 * the line BEFORE the guard's throw, never after. Must not read config:
 * config-phase guards trip before the app exists.
 */
export function emitAiGuardEvent(id: AiGuardId, options: AiGuardEmitOptions = {}): void {
  audit.emit(id, options)
}
```

Three hard rules in that docstring: **synchronous**, **never throws**, **the line
before the throw**. Plus: **must not read config.**

Why a per-satellite instance (`ai_guard_audit.ts:17-27`): each gets its OWN windows
and counters, so "an AI-surface burst cannot consume the kernel's per-severity dispatch
budget (masking kernel seal/critical events), and AI trips never skew the kernel's
dropped counters." Also stated: AI guard trips **do NOT** appear in the kernel's
`multitenancy_isthmus_*` Prometheus counters.

The kernel emit path, `packages/core/src/sdk/guard_audit.ts:283-347`. Order matters and
is asserted in the comments:
1. `lookup(id)` first, so an unregistered id aborts **before any counter is bumped** (`:285-290`).
2. `bump(guardedCounts, …)`, `bump(rejectedCounts, id)` — monotonic, **before** the rate limiter (`:258-260`), so totals stay exact when dispatch drops.
3. per-tenant metric bridge, fire-and-forget, **only for tenantful trips** (`:296-302`).
4. `if (entry.dispatchPolicy === 'count-only' || emitOptions.dispatch === false) return` (`:309`) — **the registry field is genuinely read here**, verified; it is not inert.
5. rate limiter → `dropped{rate_limited}` (`:311-314`).
6. `boundMetadata` → `dropped{metadata_bounded}` (`:318-319`).
7. fire-and-forget dispatch wrapped in `Promise.resolve().then(…)` so even a **synchronously**-throwing dispatcher lands in the counted `dropped{no_emitter}` path (`:330-343`).
8. The whole body is inside `try { } catch { }` — "Auditing a rejection must never break the reject path" (`:344-346`).

Per-call override type, `guard_audit.ts:159-173`: `GuardEmitOptions { tenantId?, metadata?, dispatch? }`. Metadata values are `string | number | boolean | null` only.

### The `count-only` classification (why a money design will need it)

`ai_guard_registry.ts:51-63`:

> Set `'count-only'` for a guard an unauthenticated caller can trip at will. The
> trip is still fully recorded, because the counters and the per-tenant metric sit
> ahead of the limiter in the shared emit machinery, but it never broadcasts. That
> matters because the dispatch budget is shared PER SEVERITY across the whole
> satellite: without this, somebody hammering one open endpoint would exhaust the
> high-severity window and silence the other sixteen high guards for every tenant
> on the pod.

Exactly one AI entry uses it: `guard.ai_companion_token_invalid` (`:828-843`), the one
route reachable without a principal. **Any conto webhook endpoint is the same shape.**

### Entries that are NOT refusals (both deliberate, both flagged)

- `guard.ai_model_deprecated` (`:779-794`): `failMode: 'open'`. "It is the only guard
  here that refuses nothing… Fail-mode open on purpose: a warning whose failure could
  break the request it warns about would be a worse trade than the warning is worth."
- `guard.ai_injection_structural` (`:603-618`): "this guard is the one deliberate
  NEUTRALIZE-AND-OBSERVE divergence from the reject-semantics registry".
- `guard.ai_audit_chain_broken` (`:795-810`): "A SIGNAL guard (emits, does not throw)".

And the counter-rule, stated twice — `:684-698` and `:731-746`: **only a BLOCK trips a
guard**, because "a guard that fires without a refusal is how a reject counter stops
meaning rejections."

### The allowlist and its obsolete-entry rule

`packages/ai/src/isthmus/no_silent_ai_guard_allowlist.ts:13`:

```ts
export const AI_NO_SILENT_GUARD_ALLOWLIST: ReadonlyArray<{ path: string; why: string }> = [
```

Seven entries today. Docstring (`:1-12`): "every entry needs a written reason, and a
stale entry (path gone, or no refusal site left) fails the spec. […] Add an entry only
with a reason a reviewer can act on."

The reasons cluster into exactly two legitimate shapes, and a designer should expect
only these:
1. **Pure module a unit spec loads bare** — an emit would drag the Isthmus bus into it.
   `src/services/audit_replication.ts` (`:20`), `src/services/redis_keyspace.ts` (`:32`).
2. **A site relaying a refusal something upstream already counted** — re-emitting
   would double-count one rejection on two rails. `src/gateway/ai_extract_controller.ts`
   (`:24`), `src/services/embedding_ingestion_service.ts` (`:28`).

The enforcing spec is `packages/ai/tests/@architecture/boundaries/no_silent_ai_guard.spec.ts`.
Detector (`:26-48`): from each `throw new` line, look **forward** up to 4 non-comment
lines for `/refus/i`.

```ts
const THROW_LINE = /\bthrow new /
const REFUSAL = /refus/i
const WINDOW = 4
```

The obsolete-entry rule, `:76-85`:

```ts
test('the allowlist is not stale (paths exist and still contain a refusal site)', ({ assert }) => {
  for (const { path } of AI_NO_SILENT_GUARD_ALLOWLIST) {
    const full = join(AI_ROOT, path)
    assert.isTrue(existsSync(full), `allowlisted path no longer exists: ${path}`)
    const sites = refusalThrowSites(readFileSync(full, 'utf8'))
    assert.isAbove(sites.length, 0, `allowlisted path has no refusal site left: ${path}`)
  }
})
```

Plus a written-reason floor (`:87-95`): `assert.isAbove(entry.why.trim().length, 20, …)`.

And the registry-contract group (`:127-184`), four tests, all derived from the registry:
- every `guardFile` exists **and** contains the literal `emitAiGuardEvent('${entry.id}'` (`:128-139`);
- every `emitAiGuardEvent('…')` call anywhere in `src` references a registered id (`:141-154`);
- ids match `/^guard\.ai_[a-z_]+$/`, events match `/^isthmus:guard:ai_[a-z_]+:rejected$/`, no duplicates (`:156-168`);
- `evidence.ref.trim().length > 20`, both dates parse, `nextReview > reviewed` (`:170-183`).

**TRAP:** the detector is *keyed on the word "refuse"*. `embedding_ingestion_service.ts`
was invisible to the scan "until the code learned to say 'refusal' out loud" — the
allowlist entry itself says so (`no_silent_ai_guard_allowlist.ts:28`). A conto guard
whose message avoids the word is silently outside the scan.

### The self-test on the detector

`no_silent_ai_guard.spec.ts:97-124` — a `detector controls` test with `flagged` and
`clean` fixtures, asserting the detector both fires and does not over-fire. Every
detector in this house ships one.

---

## 4. `packages/ai/src/define_config.ts` — the config surface

### Shape

`AiConfig` is a plain `export interface` at `:1521`, ~236 lines of fields, each with a
JSDoc naming the default and the constant it comes from. Only two fields are required:
`allowedProviders: AIProviderName[]` (`:1548`) and, when `compliance` is present,
`applicableProfiles`. Everything else is `?` with a named-constant default.

Docstring (`:1514-1520`):

> Provider-agnostic: allow-list the providers a tenant may use, fill in the
> matching per-provider block, and pick a default. Every value is optional with
> a named-constant default except the allow-list and the blocks a provider
> needs, so nothing streaming-related is hardcoded.

### `SatelliteConfigRegistry` augmentation

`:1759-1778`:

```ts
/**
 * Augment core's open `SatelliteConfigRegistry` so `getConfig().ai` (and any
 * `MultitenancyConfig` consumer) is typed wherever the AI satellite is imported.
 * The augmentation lives in this package's compilation only, so core, which
 * never imports the AI satellite, keeps an `ai`-free public type. Mirrors the
 * billing / reporting satellites.
 */
declare module '@adonisjs-lasagna/saas-tenancy/types' {
  interface SatelliteConfigRegistry {
    /** Optional AI satellite. See {@link AiConfig}. */
    ai?: AiConfig
  }
}

export type MultitenancyConfigWithAi = MultitenancyConfig & { ai?: AiConfig }
```

**Both halves are mandatory and gated in CI.** `scripts/check-satellite-config-wiring.mjs:17-24`
holds a hard-coded table of six satellites, each requiring `define<X>Config` **and**
`MultitenancyConfigWith<X>` exported from `src/index.ts`. Renaming `billing` → `conto`
means editing that table (`packages/billing/src/index.ts`, `defineBillingConfig`,
`MultitenancyConfigWithBilling` at line 19) or the gate fails. The gate's docstring
records why it exists: "Before WS-7 there were four different patterns (reporting had
both, websockets had a provider-local type, billing/backup had neither)."

### The preset mechanism — YES, it exists

`defineAiConfig` is **not an identity**. `:1780-1796`:

```ts
/**
 * It is not an identity, and that is the one thing worth knowing about it. It
 * expands `preset` into the blocks that name stands for and drops the key, which
 * makes this the single place a preset becomes real. A host that writes `preset`
 * into a bare object literal without coming through here does not get a quietly
 * unhardened deployment; it gets a boot that refuses, because the surviving key is
 * the evidence.
 *
 * Without a `preset` it returns the very object it was handed, so a host that
 * never asks for one pays nothing at all.
 */
export function defineAiConfig(config: AiConfig): AiConfig {
  return resolveAiPreset(config)
}
```

The vocabulary, `constants.ts:335-369`:

```ts
export const AI_PRESETS = Object.freeze({
  hardened: Object.freeze({
    injection: Object.freeze({ onError: 'closed', scanRetrieved: true } as const),
    outputDlp: Object.freeze({ detectors: AI_DLP_DETECTORS } as const),
  } as const),
  balanced: Object.freeze({} as const),
}) satisfies Record<string, Partial<AiConfig>>

export type AiPreset = keyof typeof AI_PRESETS
```

Four design decisions in that block a conto design must inherit or consciously reject
(`constants.ts:315-366`):

1. **The key is REMOVED, so nothing downstream branches on a preset.** "there is no
   preset branch in the request path, and every gate reads the same fields it would
   read for a host that wrote them itself."
2. **A preset never changes content within a major version.** "Hardening `hardened` in
   a minor would re-configure a host that touched nothing and never asked… The
   committed golden is what holds that line, not the intention to remember."
3. **`Object.freeze` at every level, because the object is PUBLIC.** "Exported and
   mutable, one assignment before the config file runs turns `hardened` into its
   opposite with the word still sitting there: `onError` back to `'open'` is a value
   the validator accepts, and an emptied detector list is an explicitly legal posture,
   so nothing downstream would refuse the boot. The `as const` above says nothing about
   this; it is a compile-time claim and a host in plain JavaScript never sees it."
4. **`balanced` is empty on purpose** — "What the name buys is a host being able to
   write down that it looked at the question and chose today's behaviour."

The expander, `packages/ai/src/config_preset.ts:30-74`. Merge is **field-level, not
block-level** (`:52-61`), and uses `=== undefined` rather than `in` (`:64-68`)
"matching how core resolves its own defaults: a field written as an explicit
`undefined` takes the default, because the alternative is a host reading its own config
file and seeing a value that is not the one in effect."

Returns the **same reference** when there is no preset (`:32`).

### TRAP: expansion must NOT happen in the provider

`config_preset.ts:21-25`:

> Deliberately NOT called from the provider: by then core has taken the same object
> through `deepFreeze`, and a second resolution there would leave `getConfig().ai` and
> `app.config.get('multitenancy').ai` disagreeing about what is configured.

Two read paths exist for config. Any write-back at boot desynchronises them.

And the refusal that makes the whole thing sound — `validate_config.ts:263-269`:

```ts
if (config.preset !== undefined) {
  fail(
    `[ai] config.ai.preset reached boot validation unresolved, so nothing it names is in ` +
      `effect. A preset is expanded where the config is authored: wrap the ai block in ` +
      `defineAiConfig({ ... }) from '@adonisjs-lasagna/ai'.`
  )
}
```

### The four out-of-line identity helpers

`:1798-1843`. The line between a helper and no helper is a **type-system property, not
taste** (`:1798-1811`):

> TypeScript's excess-property check already catches a typo in an object literal
> written directly inside `defineAiConfig`, so a helper wrapping `config.ai.cost`
> would repeat, at the cost of an import, a diagnostic the host already gets on the
> same line. That check is lost only when the value is assembled somewhere with no
> contextual type: an array element, a Record value, the constant a resolver returns.

Hence exactly four: `defineRegulatoryProfile` (`:1812`), `defineObligation` (`:1822`),
`defineModelCatalog` (`:1832`), `defineExtractSchema` (`:1841`).

---

## 5. `definePlugin` — the real signature

`packages/core/src/sdk/define_plugin.ts:126`:

```ts
export function definePlugin(spec: PluginSpec): SatelliteProviderConstructor
```

### TRAP: there are FIVE lifecycle hooks, not four

`define_plugin.ts:99-104`:

```ts
  // --- lifecycle escape hatches (map onto the provider phases) ---
  readonly bind?: (app: ApplicationService) => void | Promise<void>
  readonly boot?: (app: ApplicationService) => void | Promise<void>
  readonly ready?: (app: ApplicationService) => void | Promise<void>
  readonly start?: (app: ApplicationService) => void | Promise<void>
  readonly shutdown?: (app: ApplicationService) => void | Promise<void>
```

`ready` is the fifth, and it is not decorative: it is where emitter subscriptions must
go. And `bind` maps to `register()`, not to a phase called "bind":

`define_plugin.ts:112-117` + the implementation `:132-174`:
- `register()` runs `spec.bind` (`:135-137`)
- `boot()` runs ABI backstops → native-addon check → every declarative section → `spec.boot` (`:139-161`)
- `start()` runs `spec.start` (`:163-165`)
- `ready()` runs `#subscribeDataChange()` then `spec.ready` (`:167-170`)
- `shutdown()` runs `spec.shutdown` (`:172-174`)

Every hook and every section resolver is wrapped: a throw becomes a
`PluginBootException` attributed to `{ plugin, phase }`, fail-closed
(`#runHook:309-323`, `#resolveSection:296-306`).

### The full `PluginSpec`

`:50-105`. Identity + ABI:

```ts
readonly name: string             // short registration slug (safe identifier), NOT the npm name
readonly version?: string         // informational only
readonly satelliteApi: number     // mirrors package.json#lasagnaSatellite.satelliteApi
readonly pluginApiVersion?: number
readonly packageName?: string     // npm name, human-facing ABI messages only
readonly permissions?: readonly PluginPermission[]  // only via the `permission.*` builders
readonly nativeAddons?: boolean
```

Declarative sections, all typed `PluginSection<T> = (app) => T | Promise<T>` (`:37`),
**always a function**, never a bare value, "so a section can read config or resolve a
dependency lazily and stay `app.booted`-safe":

```ts
readonly authorizers?          // Phase A, request-path
readonly middleware?
readonly requestMacros?
readonly provides?
readonly schedules?            // Phase B, workers
readonly provisionExtensions?
readonly onDataChange?         // Phase C, events — subscribed in ready(), not boot()
```

The boot dispatcher `switch`es on `entry.kind` with `default: assertNever(entry, …)`
(`:203-238`), so **adding a seam whose entry is not handled is a compile error**
(`:19-22`).

### How `packages/ai` uses it

`packages/ai/providers/ai_provider.ts:178-183`:

```ts
export default definePlugin({
  name: 'ai',
  packageName: '@adonisjs-lasagna/ai',
  // Mirrors package.json#lasagnaSatellite.satelliteApi.
  satelliteApi: 1,
  pluginApiVersion: LASAGNA_PLUGIN_API_VERSION,
```

imported as `import { definePlugin, LASAGNA_PLUGIN_API_VERSION } from '@adonisjs-lasagna/saas-tenancy/plugin'` (`:3`).

The division of labour is documented at `:150-172`:

- **`bind(app)` (= `register()`)** — `:185`. Only `app.container.singleton(Class, factory)`.
  Comment `:186`: "Stateful, Map-backed: resolved via container.make, never new-ed ad hoc."
  Nine singletons. Note the pattern: the factory reads
  `app.config.get<MultitenancyConfigWithAi>('multitenancy')?.ai` at **make time**, which
  is after boot validated it (`:198-199`).
- **`async boot(app)`** — `:702-705`:
  ```ts
  async boot(app) {
    const config = app.config.get<MultitenancyConfigWithAi>('multitenancy')
    assertAiConfig(config?.ai)
    await registerBuiltinProviders(app, config?.ai)
  ```
  then doctor-check registration.
- **`async ready(app)`** — `:987-997`. Emitter subscriptions + the guard metric sink:
  ```ts
  // Emitter subscriptions belong in ready(), resolved via container.make:
  // the emitter service module is unassigned until the booted hooks run
  // (the kernel's documented wireResolutionCacheInvalidation regression).
  const emitter = await app.container.make('emitter')
  …
  setAiGuardMetricSink(aiMetricSink(metrics))
  ```
- **`shutdown`** — tears the subscriptions and the metric sink back down. Teardown
  handles live in **provider-lifetime module variables** (`:173-176`), justified at
  `:169-172`: "AdonisJS constructs exactly one provider per app, so they are equivalent
  to the instance fields the raw provider used, shared between `ready` and `shutdown`."

`packages/ai` uses **no** declarative sections — only the four lifecycle hooks. A conto
design that wants `middleware`, `schedules` or `onDataChange` gets them declaratively and
should not hand-roll.

---

## 6. An ace command — exact class shape

`packages/ai/src/commands/tenant_ai_purge.ts`. Seven commands ship
(`ai_audit_archive`, `ai_audit_export`, `ai_audit_replicate`, `ai_audit_verify`,
`ai_compliance_capabilities`, `tenant_ai_purge`, plus `main.ts`).

```ts
import { BaseCommand, flags } from '@adonisjs/core/ace'          // :1
import type { CommandOptions } from '@adonisjs/core/types/ace'   // :2

export default class TenantAiPurge extends BaseCommand {         // :26
  static readonly commandName = 'tenant:ai:purge'                // :27
  static readonly description =                                  // :28-29
    'Erase a tenant, principal, or document AI data (memory + response cache + companion sessions + embeddings) for GDPR'
  static readonly options: CommandOptions = { startApp: true }   // :30

  @flags.string({ flagName: 'tenant', description: 'Tenant id (uuid) to purge (required)' })
  declare tenant?: string                                        // :32-33

  @flags.boolean({
    flagName: 'dry-run',
    default: false,
    description: 'Preview the counts and write nothing (no delete, no epoch bump)',
  })
  declare dryRun: boolean                                        // :45-50

  @flags.boolean({
    flagName: 'force',
    alias: 'y',
    default: false,
    description: 'Required for a full-tenant purge (skips the confirmation)',
  })
  declare force: boolean                                         // :52-58
```

Note: `static readonly` on all three; `declare` on every flag (decorators are enabled
repo-wide, `experimentalDecorators` + `emitDecoratorMetadata`); `flagName` is
kebab-case on the wire and the property is camelCase (`'dry-run'` → `dryRun`).

### Exit codes

**Never `process.exit`.** Assign `this.exitCode` and `return`
(`tenant_ai_purge.ts:73-89`, `:140`):

```ts
async run() {
  const ai = getConfig().ai
  if (!ai) {
    this.logger.error('config.ai is not configured; there is no AI data to purge.')
    this.exitCode = 1
    return
  }
  …
  this.#report(summary)
  this.exitCode = summary.ok ? 0 : 1
```

Confirmation prompt for the destructive scope only (`:114-123`): `await this.prompt.confirm(…)`,
and `--force` skips it. Per-user and per-source erasures do not require `--force` —
"they are the routine DSAR path" (`:112-113`).

### Registration — three places, hand-kept

1. `packages/ai/package.json:52-57`:
   ```json
   "adonisjs": {
     "configure": "./build/configure.js",
     "commands": ["./build/src/commands/main.js"]
   },
   ```
2. `packages/ai/src/commands/main.ts` — the loader: `getMetaData()` reads
   `./commands.json` (`:10`), `getCommand({commandName})` finds the row and
   `await import(new URL(command.filePath, import.meta.url).href)` (`:23-26`).
3. `packages/ai/src/commands/commands.json` — a **hand-maintained** mirror of every
   class's `commandName`, `description`, `help`, `namespace`, `aliases`, `flags[]`
   (each with `name`, `flagName`, `required`, `type`, `description`), `args`,
   `options`, and `filePath` (the **`.js`** name, e.g. `"ai_audit_verify.js"`).

The build script copies it: `package.json:80` ends with
`node -e "require('fs').cpSync('src/commands/commands.json','build/src/commands/commands.json')"`.

### TRAP: `commands.json` has NO drift guard in `packages/ai`

`grep -rln "commands.json" scripts/ packages/*/tests/@architecture/` returns only
`packages/core/tests/@architecture/docs/commands_documented.spec.ts` and
`packages/crypto/tests/@architecture/docs/docs_crypto_surface_documented.spec.ts`.
`grep -rn "commands.json" packages/ai/tests/` returns **nothing**. Adding a flag to an
AI command class and forgetting the JSON is silent. A conto design shipping commands
should add that guard rather than inherit the hole.

---

## 7. Events — how a satellite dispatches `BaseEvent` classes

### TRAP: `packages/ai` has NO events of its own

`ls packages/ai/src/` shows no `events/` directory; `grep -rn "extends BaseEvent"` finds
zero hits in `packages/ai`. AI's *only* outward event is the kernel's shared
`IsthmusGuardTripped`, dispatched through `createGuardAudit`
(`packages/core/src/sdk/guard_audit.ts:242-245`):

```ts
const defaultDispatcher: GuardDispatcher = async (payload) => {
  const { default: IsthmusGuardTripped } = await import('../events/isthmus_guard_tripped.js')
  await IsthmusGuardTripped.dispatch(payload)
}
```

Note the **lazy `await import`** — "so importing this module never drags app machinery."
And "`BaseEvent.dispatch()` throws when the static emitter is unwired (no booted app);
the caller's catch absorbs that into `dropped{no_emitter}`" (`:236-241`).

Payload contract, `packages/core/src/types/isthmus.ts:42-53`: `id`, `pillar`, `bugClass`,
`severity`, `event` are **plain strings** so a host subscribes once without knowing
every guard; plus `tenantId: string | null` and bounded `metadata`.

### The BaseEvent mould, from billing

`packages/billing/src/events/billing/payment_failed.ts:1-23`:

```ts
import { BaseEvent } from '@adonisjs/core/events'

/**
 * Emitted on every `invoice.payment_failed`. The `final` flag distinguishes
 * dunning-step warnings from the terminal "we've given up" event. Most
 * mailer / downgrade integrations should hook on `final: true` to avoid
 * spamming a user during the retry window.
 */
export default class PaymentFailed extends BaseEvent {
  constructor(
    readonly payload: {
      tenantId: string
      invoiceId: string | null
      amount: number
      currency: string
      attempts: number
      final: boolean
      nextRetry: string | null
    }
  ) {
    super()
  }
}
```

Shape rules visible across all nine billing events: `default export`, `extends BaseEvent`,
a single `readonly payload: { … }` constructor parameter (inline object type, not a
named interface), `super()` with no arguments, `tenantId: string` always first, nullable
fields typed `| null` rather than `?`.

Dispatch is the static: `await PaymentFailed.dispatch({ … })`. Real call sites:

- `packages/billing/src/jobs/process_billing_event_job.ts:121-123` — **lazy import at the
  dispatch site**, the same technique the kernel dispatcher uses:
  ```ts
  const { default: BillingEventDeadLettered } =
    await import('../events/billing/billing_event_dead_lettered.js')
  await BillingEventDeadLettered.dispatch({ eventId, errorCode, details })
  ```
- `packages/billing/src/listeners/suspend_on_payment_failure_listener.ts:50` —
  re-dispatching a *kernel* event from a satellite listener:
  `await TenantSuspended.dispatch(tenant)`. Note this one takes the tenant model, not a
  payload object: the kernel tenant-lifecycle events have their own signature.

---

## 8. `package.json` — exports map, `typesVersions`, and their sync

`packages/ai/package.json:19-49`:

```json
"exports": {
  ".":         "./build/src/index.js",
  "./provider":"./build/providers/ai_provider.js",
  "./routes":  "./build/src/routes.js",
  "./tools":   "./build/src/tools.js",
  "./jobs":    "./build/src/jobs/index.js",
  "./commands":"./build/src/commands/main.js",
  "./testing": "./build/src/testing/index.js"
},
"typesVersions": {
  "*": {
    "provider": ["./build/providers/ai_provider.d.ts"],
    "routes":   ["./build/src/routes.d.ts"],
    "tools":    ["./build/src/tools.d.ts"],
    "jobs":     ["./build/src/jobs/index.d.ts"],
    "commands": ["./build/src/commands/main.d.ts"],
    "testing":  ["./build/src/testing/index.d.ts"]
  }
},
"main":  "./build/src/index.js",
"types": "./build/src/index.d.ts",
```

**Shape rules:** `exports` keys carry the leading `"./"`; `typesVersions` keys do **not**.
The root `"."` appears in `exports` only — `main`/`types` cover it. Each
`typesVersions` value is an **array of one**.

`lasagnaSatellite` block (`:58-78`) — the satellite manifest, and it duplicates values
that must agree with `providers/ai_provider.ts`:

```json
"lasagnaSatellite": {
  "name": "ai",
  "satelliteApi": 1,
  "pluginApiVersion": 1,
  "migrations": "stubs/migrations",
  "perTenantMigrations": "build/tenant_migrations",
  "migrationAliases": [{ "from": "…", "migration": "…" }],
  "minMergedCoverage": { "lines": 60, "functions": 60, "branches": 60 },
  "provider": "@adonisjs-lasagna/ai/provider",
  "commands": "@adonisjs-lasagna/ai/commands",
  "docs": "https://…"
}
```

### How the two halves are kept in sync

There is **no repo-wide gate that diffs `exports` against `typesVersions`.** What exists
is a **per-subpath assertion inside a docs-integrity spec**, and it is written that way
deliberately. `packages/ai/tests/@architecture/docs/docs_ai_surface_documented.spec.ts:454-473`:

```ts
test('the ./tools subpath is a real export, not just a documented one', ({ assert }) => {
  // The guide tells hosts to import from `@adonisjs-lasagna/ai/tools`. Both halves
  // of the export map must carry it: `exports` for runtime, `typesVersions` for the
  // declarations TypeScript resolves separately.
  const pkg = JSON.parse(read(PACKAGE_JSON)) as {
    exports?: Record<string, unknown>
    typesVersions?: Record<string, Record<string, string[]>>
  }
  // `Object.hasOwn`, not `assert.property`: chai reads a dot in the key as a nested
  // path, so `property(exports, './tools')` looks for `exports['']['/tools']` and
  // fails on an export map that is perfectly correct.
  assert.isTrue(Object.hasOwn(pkg.exports ?? {}, './tools'), 'package.json exports must expose ./tools')
  assert.isTrue(
    Object.hasOwn(pkg.typesVersions?.['*'] ?? {}, 'tools'),
    'package.json typesVersions must expose tools (TypeScript resolves declarations separately)'
  )
})
```

**Two traps here.** (1) The gate is per-subpath and opt-in: a *new* subpath added to
`exports` and forgotten in `typesVersions` is caught only if somebody writes this test
for it. (2) `assert.property` is unusable on these keys — chai treats the dot as a path.

The project CLAUDE.md states the rule as a convention: "When adding a new public
surface, update both `exports` AND `typesVersions` — TypeScript resolves declaration
files separately from runtime imports." A conto design should upgrade this from a
convention plus six ad-hoc assertions to a derived gate.

Also gated: `scripts/check-plugin-keys.mjs`, `scripts/check-peer-ranges.mjs`,
`scripts/check-lockfile-workspaces.mjs`. And per CLAUDE.md, a new workspace package needs
**four** edits or CI breaks: the `build:all` chain, a `build:<name>` script, and the
lockfile via `npm install --package-lock-only --legacy-peer-deps`.

---

## 9. api-extractor — config and golden

**Seven configs** in `packages/ai/`, one per published entry point:
`api-extractor.json` (main), `.commands.json`, `.jobs.json`, `.provider.json`,
`.routes.json`, `.testing.json`, `.tools.json`.

Base config, `packages/ai/api-extractor.json`:

```json
"mainEntryPointFilePath": "<projectFolder>/build/src/index.d.ts",
"apiReport": {
  "enabled": true,
  "reportFolder": "<projectFolder>/etc/",
  "reportTempFolder": "<projectFolder>/temp/"
},
"docModel": { "enabled": false },
"dtsRollup": { "enabled": false },
"tsdocMetadata": { "enabled": false },
"messages": {
  "compilerMessageReporting":  { "default": { "logLevel": "none" } },
  "extractorMessageReporting": { "default": { "logLevel": "none" } },
  "tsdocMessageReporting":     { "default": { "logLevel": "none" } }
}
```

Its own comment (`:8-13`) states the rule:

> This package publishes seven entry points and every one of them is a host
> contract, so each gets its own sibling config: the base only ever snapshots
> the main entry, and a surface nobody snapshots can break a host silently.
> Message reporting is silenced so the run produces the report rather than
> failing on release-tag hygiene, which the golden-diff does not police.

**Goldens** live at `packages/ai/etc/`: `ai.api.md`, `ai.commands.api.md`,
`ai.jobs.api.md`, `ai.provider.api.md`, `ai.routes.api.md`, `ai.testing.api.md`,
`ai.tools.api.md`. `temp/` is the scratch folder.

**Gate:** `scripts/check-api-report.mjs`. Discovery is by filename regex
(`:33`): `/^api-extractor(\.[^.]+)?\.json$/`, over every directory in `packages/`.
Semantics (`:19-23`):

> Per-entry opt-in: a package with no config is skipped, not failed. An entry
> whose declarations are missing (`build/src/.../*.d.ts`) is also skipped, so
> this never masquerades a "not built" as drift.

**TRAP:** the gate is opt-in in *both* directions. `packages/billing` has no
`api-extractor*.json` and no `etc/` at all, so it is silently skipped today — a conto
design gets zero public-surface protection until it drops the configs in. And the
"skip if not built" branch means running the gate without `npm run build:all` first
reports success having checked nothing.

Per memory of this repo: a new public core method also needs `api-extractor run --local`
to refresh the golden before CI will pass.

---

## 10. The error-code machinery — and YES, total `Record`s

`packages/ai/src/exceptions/ai_exception.ts` (618 lines). Three artefacts, in order.

### (a) The closed code list as a runtime array

`:9-140`:

```ts
/**
 * Stable, user-facing error codes for the AI satellite. Always match on the
 * `aiCode` rather than the message; messages may be rephrased, codes will not
 * change without a major bump. The list is a closed union: a new code is a
 * deliberate, reviewed addition, and every switch over it is `assertNever`-guarded.
 */
export const AI_ERROR_CODES = [
  'provider_unavailable',
  'provider_not_allowed',
  …
] as const

export type AIErrorCode = (typeof AI_ERROR_CODES)[number]
```

~90 codes. Grouped by concern with section comments (`// vector store`, `// ingestion`,
`// tool / function calling`). Crucially it is a **runtime array first**, union second —
so a spec can iterate it.

### (b) Status: a TOTAL `Record`

`:148`:

```ts
const STATUS_BY_CODE: Record<AIErrorCode, number> = {
  provider_unavailable: 503,
  provider_not_allowed: 403,
  over_budget: 402,
  cost_price_unknown: 402,
  cost_cap_exceeded: 402,
  rate_limited: 429,
  …
  tool_confirmation_required: 428,
  model_retired: 410,
  companion_payload_too_large: 413,
  companion_payload_unsupported: 415,
}
```

Read by (`:382-384`):

```ts
export function httpStatusForAiCode(code: AIErrorCode): number {
  return STATUS_BY_CODE[code]
}
```

Docstring `:374-381`: "This is the single source of truth for status mapping: the
gateway resolves a pre-flight failure to a status through here rather than a parallel
hand-maintained table… **Total over `AIErrorCode` by construction.**"

Almost every entry carries an inline comment justifying the status against its
neighbours. For a money design the most transferable ones:
- `:156-163` — all three cost refusals are 402; "A price the host cannot supply is
  deliberately NOT a 500: nothing is broken in the library."
- `:177-181` — `idempotency_key_reused: 422`, "the request is syntactically fine, the
  key just contradicts what it already stands for. Refusing beats the alternative of a
  silent cache miss, which would run both operations and leave the client believing it
  had retry safety."
- `:269-279` — the 502 family: "the request was well-formed, we were well-behaved, and
  the upstream model answered with something unusable. A 500 would blame us and a 4xx
  would blame the client, and an operator who reads either one goes looking in the
  wrong place."
- `:248-251` — `tool_confirmation_required: 428`, "missing the one precondition that
  matters, a human agreeing."

### (c) Retryability: a second TOTAL `Record`, and the docstring says why

`:402`:

```ts
const RETRYABILITY: Record<AIErrorCode, 'fatal' | 'retryable'> = { … }
```

`:386-401` is the sentence a conto designer most needs:

> Unlike the hand-maintained `Set` this replaced, it is a `Record<AIErrorCode, ...>`
> total over the code union exactly like {@link STATUS_BY_CODE}: **adding a code
> without classifying its retryability is now a compile error, not a silent
> default-to-retryable.** That closes the one footgun the old design documented
> in-line, where the two adjacent confirmation codes classify OPPOSITELY:
> `tool_confirmation_invalid` / `tool_confirmation_required` are `'fatal'` […] while
> `tool_action_unavailable` is `'retryable'`.

The split that matters most for money, `:430-437`:

> `idempotency_store_unavailable: 'retryable'` — the store being down is a state of
> the deployment, not of the request.
> `held_answer_too_large: 'fatal'` — Fatal, and the split from the line above exists
> for this word. Size is a property of the answer, so the same document produces the
> same oversized answer forever: a client following the documented
> `if (isRetryable()) retryLater(...)` pattern would pay the provider once per
> attempt, indefinitely, against a healthy store.

### (d) The exception class

`:582-617`:

```ts
export default class AIException extends Exception {
  static readonly status = 400
  static readonly code = 'E_AI'

  readonly aiCode: AIErrorCode
  readonly originalError?: unknown
  readonly retryAfterSeconds?: number

  constructor(
    aiCode: AIErrorCode,
    message: string,
    opts?: { cause?: unknown; retryAfterSeconds?: number }
  ) {
    super(message, { status: STATUS_BY_CODE[aiCode], code: 'E_AI' })
    this.aiCode = aiCode
    this.originalError = opts?.cause
    if (opts?.retryAfterSeconds !== undefined) this.retryAfterSeconds = opts.retryAfterSeconds
  }

  get httpStatus(): number { return STATUS_BY_CODE[this.aiCode] }
  isRetryable(): boolean { return RETRYABILITY[this.aiCode] === 'retryable' }
}
```

Key: **the constructor takes no status.** The status is derived from the code. Docstring
`:576-581`: the message "never carries an upstream provider body, key fragment, prompt
or response text… A raw cause may be attached for structured logs, redacted at the log
layer."

### The billing anti-pattern this replaced — read it before copying billing

`packages/billing/src/exceptions/billing_exception.ts`:

- `:8-31` — codes are a **bare union type**, no runtime array. Nothing can iterate them.
- `:56-73` — `const FATAL_CODES = new Set<BillingErrorCode>([...])`. **Not total.** A new
  code silently defaults to *retryable*, which for money means an unbounded retry loop.
- `:93-100` — status is a **per-throw-site option**:
  ```ts
  constructor(billingCode: BillingErrorCode, message: string, opts?: { status?: number; cause?: unknown }) {
    super(message, { ...(opts?.status !== undefined ? { status: opts.status } : {}), code: 'E_BILLING' })
  ```
  so the same code can get different statuses from different call sites
  (`:129`, `:135`, `:141`, `:147`, `:155`, `:163`, `:172`, `:180`, `:185`).

**Every one of these three is exactly the failure the AI docstrings say they fixed.**

---

## 11. Anti-inert floors — measuring how much a gate looked at

The repo has a named failure mode: *"a scan that found nothing and a scan that looked at
nothing produce the same output."* Real, repeated, and closed at several levels.

### (a) The root cause, and the shared corpus helper

`scripts/lib/tracked-files.mjs:1-30` — read this docstring in full before writing any
scanner:

> `**` is only magic when it stands as a whole path component, so
> `packages/ai/src/**/*.ts` requires a literal `/` after `src` and therefore matches at
> depth >= 2 ONLY. Every file sitting directly under the directory is dropped, and the
> scan reports a cheerful OK over a corpus it never read. In this repo that silently
> excluded `constants.ts`, `define_config.ts`, `index.ts`, `routes.ts`, `tools.ts` and
> `validate_config.ts` from ten AI guards, and `packages/<pkg>/src/*.ts` from every
> guard using `packages/**/src/**/*.ts` — 110 files across the workspace. Two pathspecs
> were not merely narrow but COMPLETELY inert, matching zero files.

Two enforced properties (`:21-29`): **no pathspec globbing ever** (callers name
directories, matching is plain JS), and **an empty corpus throws.**

The signature and both refusals (`:46-83`):

```ts
export function trackedFiles(root, { subject, dirs = [], extensions = ['.ts'], match, exclude }) {
  if (typeof subject !== 'string' || subject.length === 0) {
    throw new Error('trackedFiles: `subject` is required; it names the corpus in the empty-corpus failure')
  }
  if (dirs.length === 0 && typeof match !== 'function') {
    throw new Error(`trackedFiles(${subject}): give at least one of \`dirs\` or \`match\`, or this scans the whole repo`)
  }
  for (const dir of dirs) {
    if (dir.includes('*')) {
      throw new Error(
        `trackedFiles(${subject}): "${dir}" looks like a glob. Directories only. A \`**\` pathspec ` +
          'silently drops every file at depth 1, which is the hole this module exists to close; ' +
          'use `match` for a shape a directory prefix cannot express.'
      )
    }
  }
  …
  if (paths.length === 0) {
    throw new Error(
      `trackedFiles(${subject}): matched no tracked files. A scan with an empty corpus reports ` +
        'success having read nothing, so it is refused here rather than passed on. Check the ' +
        `directories (${dirs.join(', ') || 'none'}) and extensions (${extensions.join(', ')}).`
    )
  }
```

Plus `readTrackedFiles(root, options)` (`:86-91`) returning `{ path, source }[]`.

### (b) A floor on the HELPER's own adoption

`scripts/check-corpus-pathspecs.mjs:41-43` and `:89-102`:

```ts
/** The helper every corpus must come from, and the floor that keeps it from going unused. */
const HELPER = 'scripts/lib/tracked-files.mjs'
const MIN_HELPER_CALLERS = 12

/**
 * Audit that the helper is actually load-bearing. A shared corpus module nobody calls
 * is the same inert control as a guard with an empty subject: it reads as protection
 * while every scanner quietly rolls its own pathspec again.
 */
export function auditHelperAdoption(files) {
  const callers = files.filter(({ source }) => /from '\.(?:\/lib)?\/tracked-files\.mjs'/.test(source))
  if (callers.length >= MIN_HELPER_CALLERS) return []
  return [
    `${HELPER}: only ${callers.length} scanner(s) take their corpus from the shared helper, ` +
      `below the floor of ${MIN_HELPER_CALLERS}. Either the helper is being abandoned one ` +
      `scanner at a time, or the floor is stale and should move with a reason.`,
  ]
}
```

And the meta-lesson, `:22-24`: "The lesson had already been learned once, in a comment in
`check-safe-fetch-classification.mjs`, and carried nowhere. That is what makes this a
guard rather than another comment: **the fix belongs on the door, not on the value.**"

### (c) Tripwire floors on a docs scan

`packages/ai/tests/@architecture/docs/ai_runbook_covers_guards.spec.ts:49-56`:

```ts
/**
 * Tripwire floors. They are not targets: each one sits well under the real number
 * and exists so a parser that silently stops matching fails loudly instead of
 * reporting an empty set as a clean bill of health.
 */
const MIN_SECTIONS = 12
const MIN_DOCTOR_CHECKS = 10
const MIN_DISTINCT_FAMILIES = 8
```

with the rule stated at `:33-35`: **"Every scan here carries a counter, because this
repo has already shipped a docs scan whose regex matched one pair in the whole corpus
and read green for it. A gate that cannot say how much it matched cannot say it matched
anything."**

And the *derived* subject, never a written-down list (`:58-61`):

```ts
/** The guards an entry is mandatory for. Derived, never a written-down list. */
const MUST_APPEAR = AI_GUARD_REGISTRY.filter(
  (entry) => entry.severity === 'high' || entry.severity === 'critical'
).map((entry) => entry.id as string)
```

### (d) Required-marker floors on a migration scan

`scripts/check-crypto-invariant-2.mjs:113-124`:

```ts
/**
 * The wrapped-DEK migration markers that MUST each resolve to a real file. A rename,
 * a moved dir, or a typo in a marker would make the glob match zero files and the
 * guard pass silently, the repo's documented "dead guard" failure mode (inv-4 once
 * shipped false-green because its runner read zero files). The floor turns that into
 * a loud failure.
 */
export const REQUIRED_MIGRATION_MARKERS = [PER_TENANT_MATCH, ROWSCOPE_MATCH]

export function missingMigrationMarkers(files) {
  return REQUIRED_MIGRATION_MARKERS.filter((m) => !files.some((f) => f.path.includes(m)))
}
```

### (e) Presence floors before a scan may pass

- `scripts/check-ai-invariant-13.mjs:118` — `` `${VALIDATOR_MODULE}: missing; I13 has no validator to enforce it and the scan would pass vacuously` ``
- `scripts/check-ai-invariant-14.mjs:81-86` — the same, plus the *usage* half: `` `no call to aiMessage() anywhere in packages/ai/src: the I14 constructor is inert` ``
- `scripts/check-crypto-invariant-11.mjs:88` — "without it this guard would pass vacuously."
- `scripts/check-ai-invariant-1.mjs:189-193` — "Zero means the directory moved and the scan went inert."
- `scripts/check-ai-architecture-doc.mjs:45` — "Anti-inert. Either list going empty would make every comparison below vacuously [true]"
- `scripts/check-ai-no-baked-regulations.mjs:165-167` — cross-checks that an exemption path is *in the scanned corpus*; `check-ai-invariant-10.mjs:228` fails an exemption "not in the scanned corpus. Drop [it]."
- `scripts/check-backoffice-isolation.mjs:81-92` — plain counter, printed: `` console.log(`check-backoffice-isolation: scanned ${scanned} files`) ``

### (f) Self-tests on the detector itself

`scripts/check-satellite-config-wiring.mjs:35-47` ships `--self-test` with a good and a
bad fixture, asserting the bad one is flagged *fully* (`.length !== 2`). The japa
equivalent is `no_silent_ai_guard.spec.ts:97-124`.

### The transferable checklist for a conto gate

1. Corpus comes from `readTrackedFiles(root, { subject, dirs })` — never a `**` pathspec.
2. The gate prints or asserts **how much it matched**.
3. Every list it compares against has a floor, sitting under the real number.
4. Every subject it must cover is **derived** from source, not written down.
5. Every allowlist entry is checked for staleness (path exists, condition still present) and for a non-stub reason.
6. The detector has a self-test with a positive and a negative fixture.

---

## 12. Bonus, and directly on point: the money-precision seam

`packages/ai` already solved "a model wrote a number and the cent is gone." A conto
design will meet the identical problem at every JSON boundary.

`packages/ai/src/gateway/schema_check.ts:72,84`:

```ts
export const EXACT_KEYWORD = 'x-exact'
export const REF_KEYWORD   = 'x-ref'
```

The grammar (`:124`) and its bound (`constants.ts:1647`):

```ts
const EXACT_NUMERAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/
export const MAX_AI_EXACT_NUMERAL_DIGITS = 40
```

```ts
export function isExactNumeral(text: string): boolean {   // :127-134
  if (!EXACT_NUMERAL.test(text)) return false
  let digits = 0
  for (const char of text) { if (char >= '0' && char <= '9') digits += 1 }
  return digits > 0 && digits <= MAX_AI_EXACT_NUMERAL_DIGITS
}
```

No exponent, no separators, no leading zeros, no leading plus, no bare trailing dot
(`:120-122`: "Every one of them is a string a host's decimal library would either reject
later or, worse, **coerce**.")

The rule that cannot be superseded, `:330-343`:

> This exists because a host `parseOutput` supersedes the subset checker, which is what
> makes it an escape hatch worth having, and the exactness rule is the one thing that
> must not be superseded. Not out of distrust: by the time a host validator sees the
> value, `JSON.parse` has already turned `1234.10` into a float and the cent is gone.
> No validator, ours or theirs, can get it back. So the mark is checked against the RAW
> parsed value first, always.

```ts
export function auditExactness(options: {
  readonly schema: unknown
  readonly value: unknown
  readonly path: string
}): string[]                                              // :344-352
```

The two failure messages (`:364-378`):
- marked exact and **arrived as a JSON number** → "its precision was already lost in the parse; an exact field must be written as a string"
- marked exact and a string that is not a plain decimal numeral

Bounded independently of the host schema (`:392-397`): `const MAX_AUDIT_DEPTH = 32` —
"this walk runs before it on a value that is not [host-authored], so it declines to
follow a schema deeper than anything real."

And the scope disclaimer, `schema_check.ts:36-38`: "This package does no domain
arithmetic and is not going to; what it does is decline to destroy precision on the way
through, which is the one thing only it can do." A conto design should state the
converse boundary just as plainly.

The guard, the code and the status all exist:
`guard.ai_output_schema_invalid` (registry `:699-714`, severity `warn`, "the last one is
why this is fail-closed rather than a warning at the foot of an answer: `JSON.parse`
turns 1234.10 into a float before any validator can look, so a cent is already gone");
code `output_exactness_violated` → **502**, `'fatal'`.
