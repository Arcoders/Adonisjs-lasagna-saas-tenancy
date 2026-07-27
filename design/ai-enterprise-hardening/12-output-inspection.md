# 12 Output inspection: a sliding window, and five detectors that can actually decide (Wave 10)

STATUS: Bundle II, Wave 10. Shipped. Read `00-foundation.md` first; where this disagrees with it,
the foundation is right.

## 1. What already shipped

The output side of the gateway was two things. A mandatory per-fragment byte bound
(`AI_FRAGMENT_MAX_CHARS`, 16 KB), applied on the only response path there is, pinned by invariant I8
and its source-scan guard. And an optional host hook, `config.ai.redactOutput`, composed after the
bound, fail-closed on a throw or a non-string return, running at the single fragment choke point so
the bytes it produced were also the bytes the idempotency cache and conversation memory stored.

Both of those are correct and neither is removed here.

## 2. The gap

**The gate was stateless per fragment, so a pattern split across two fragments was invisible to any
inspector at all.**

That is worth stating precisely, because it is easy to read as a limitation of the host's hook and
it is not. It is a property of the gate. A model that streams

```
fragment 1: "your card is 4111 1111 "
fragment 2: "1111 1111, expiring 04/29"
```

hands the inspector two strings, neither of which contains a card number. Any inspector, a host's
regex or a library's checksum, sees exactly what the gate shows it, and the gate showed it half a
secret twice. The existing docstring said so honestly ("a pattern split across two fragments can be
missed"), which made it a documented hole rather than an unknown one, but a documented hole in a
shipped mechanism is still a defect. The fix therefore lands whether or not anything else in this
wave is configured.

The second gap is narrower and was a deliberate earlier choice worth revisiting: the package shipped
**no built-in output detectors at all**, so a host with an ordinary requirement ("do not stream a
private key to a browser") had to write and maintain the pattern themselves.

## 3. The design

### 3a. The window, shipped unconditionally

`createOutputWindow` ([output_window.ts](../../packages/ai/src/gateway/output_window.ts)) keeps a
bounded tail of what it already emitted and hands `overlap + fragment` to the inspector. The
composition in [output_gate.ts](../../packages/ai/src/gateway/output_gate.ts) becomes three stages:

```
bound -> window( detectors -> host redactOutput ) -> bound
```

The bound is still first and last, for the reason it always was: an inspector can expand a chunk,
and a host hook can return anything at all. With neither detectors nor a hook configured the
composer returns the bare bound, so that path is byte-for-byte what it was, with no window and no
allocation per fragment.

**The one hard edge, fail-closed.** If the inspector's return does not start with the overlap it was
given, it rewrote bytes that are already on the socket. Those cannot be un-sent, and emitting the
remainder would deliver the leading half of a secret followed by a mask of its trailing half, which
is worse than either masking it or not. The stream aborts and `guard.ai_output_window_diverged` says
why. In practice this is what a cross-fragment match under `'mask'` does, and it is the honest
outcome for that case rather than a workaround for it.

**The retained overlap is post-redaction emitted text.** This is a real limit, not a detail. Once a
match is masked, the tail carried forward holds the mask token rather than the original bytes, so a
second secret overlapping the masked span is evaluated against altered context. Retaining the
pre-redaction text instead would mean holding un-redacted secrets in process memory for longer than
the moment they passed through, which is the worse trade for a package whose whole posture is that
sensitive bytes are transient. It is decided deliberately and pinned by a spec so nobody "improves"
it later. The tail is bounded, never persisted, never logged and never a span attribute, which the
existing no-prompt-logging scan and Wave 9's I11 content-free-telemetry invariant both already
enforce.

`DEFAULT_AI_OUTPUT_OVERLAP_CHARS = 256` (a JWT segment, a PEM header and a spaced PAN all fit, and
the re-scan stays O(overlap) per fragment). `MAX_AI_OUTPUT_OVERLAP_CHARS = 4096`.

**The novelty rule.** A match lying wholly inside the overlap was already acted on last pass: under
`'block'` the stream would have ended, under `'mask'` the overlap now holds the mask token, and
under `'observe'` counting it again would inflate exactly the rate an operator is tuning against.
Only a match reaching at least one newly arrived character counts.

### 3b. Built-in detectors

Wave 3 declined to ship a semantic prompt-injection ruleset, on the grounds that a regex claiming to
decide "is this an injection" lies about what it can know. That reasoning does not transfer here,
and the difference is the entire justification for shipping detectors at all. State the inclusion
rule rather than the list:

> A detector ships built-in only if a match is decidable by a checksum or a structural parse, so its
> false-positive rate is a property of the pattern rather than of the corpus.

Five qualify: `pan-luhn`, `iban-mod97`, `private-key-block`, `jwt`, `aws-access-key-id`. IBAN is
harvested from the user's reference implementation, but as `iban-mod97` rather than its bare
`/[A-Z]{2}\d{2}…/` shape: the mod-97 check is what earns it a place, and the unchecked pattern is
exactly the kind the rule rejects.

Anything needing a dictionary, a locale or a model is **not shipped** and stays the host's through
`redactOutput`. That is the direct answer to the brief's PII/PHI ask: **PHI is not decidable by a
checksum, so a PHI regex would be precisely the theater the constitution forbids.** A bare `sk-`
vendor prefix is excluded for the same reason. The reference implementation's own detector set is
the worked counter-example: its `phone` matches any ten digits, its `passport` matches most order
numbers, and its `dob` matches any date, so on a corpus of invoices it would block most responses,
and a control people turn off protects nothing.

The detectors are pure total functions over a string. They cannot fail and they cannot be
configured, which is exactly why they are built in rather than behind a seam: there is nothing here
for a host to own.

**Config.** `config.ai.outputDlp`: `detectors` (opt-in by naming, absent means none), `onMatch`
(default `'block'`), `overlapChars`. Every entry is validated against the closed vocabulary at boot
and the failure **names the offending entry**, because a mistyped detector is a control the operator
believes is running and is not, which is strictly worse than never having configured it.
`'observe'` is the documented rollout mode.

### 3c. Provenance, folded in

RAG answers arrived as prose with no way to tell which documents produced them. The store already
knows: every chunk carries the `source` it was ingested under and the `content_hash` of its text.
The search projection now returns both, and a RAG turn emits one `sources` SSE frame before the
model's first token. It is bounded by construction (entries are dropped to fit and the payload
carries the true total), it is not the default event so it never becomes part of the persisted
assistant turn, and it is written by the spine as a `preamble` that bypasses the DLP window
deliberately: it is library-serialized JSON built from tenant corpus keys, not model output, and
running it through the window would put library bytes in the overlap and let a document name
containing digits abort an answer. It also never sets time-to-first-fragment, so writing one cannot
make a stalled provider look healthy to the Wave 7 circuit.

The library reports what it **retrieved** and says nothing about whether the answer used it. Scoring
grounding would mean bundling a model to judge a model, which trades a quality risk for a
supply-chain risk and would break this package's "no model artifacts" property.

## 4. Guards, metrics and the invariant

Two registry entries, taking the AI guard registry to 38:

| Guard | Severity | Trips when |
|---|---|---|
| `guard.ai_output_window_diverged` | high | An inspector rewrote bytes already on the wire |
| `guard.ai_output_dlp_blocked` | warn | A built-in detector matched under `onMatch: 'block'` |

Only a **block** trips the DLP guard. `'mask'` and `'observe'` change or count bytes without
refusing anything, and a guard that fires without a refusal is how a reject counter stops meaning
rejections.

One new Prometheus family, `ai_output_dlp_total{detector}`, derived from the closed detector
vocabulary rather than written out five times, so its cardinality is a compile-time property. The
`ai.output_guard` span gains a `dlp_matches` attribute, which required adding one key to the I11
allow-list, which is the friction that guard exists to impose.

**No new invariant, but I8's guard is extended.** "The bound applies first and last" used to be
self-evident from six lines of code; it is now a property of a composition with a stateful stage in
the middle, and the ways to break it are ordinary-looking edits. Moving the inspection after the
second bound, or dropping the re-bound because "the window only shrinks text" (masking can grow it,
and a host hook can return anything), would both leave every test green while an inspector could
emit past the byte cap. `check-ai-invariant-8` now asserts the composer's shape structurally, and
treats a missing or renamed composer as a violation rather than as nothing to check.

## 5. Tests

The flagship is red-first: `security_output_dlp_split_fragment.spec.ts` drives the same PAN split
the same way with `overlapChars: 0` and with the default, and asserts it passes in the first case
and aborts in the second. The same shape for a PEM header and a JWT. Per-detector positive **and
negative** fixtures live in `security_output_dlp_detectors.spec.ts`, and the negatives carry most of
the weight: a sixteen-digit order number that fails Luhn, an IBAN-shaped product code, a dotted
identifier that is not a JWT, an `AKIA` string one character short. Those are the corpus a bad
detector would block, and each has to pass clean.

Also pinned: the divergence abort under both a masking detector and a positional host hook, the
idempotent-hook case that must NOT abort, observe mode not re-counting through the overlap, detector
ordering before the host hook, the bound applying first and last, and that the retained tail stays
at `overlapChars` across 10 000 fragments.

## 6. Honesty bound

This is not a DLP product. Five decidable patterns are not "PII detection", and names, addresses,
dates of birth and locale-specific identifiers are not detected and will not be. PHI is out of scope
by principle, not oversight.

The window bounds split-evasion **at `overlapChars`**; a pattern spread wider still evades, and
raising the overlap raises the cost rather than the guarantee. Under `'mask'`, a `private-key-block`
whose body streams past the window has only its armour masked, which is why `'block'` is the
default. `'mask'` changes what the client, the idempotency cache and conversation memory all see,
and none of the three unspends the provider tokens the model already produced.

None of this is the isolation control. I4 (a tenant-pure context) and the I8 bound are the
guarantee; an inspector cannot detect a leak that a tenant-pure context already makes impossible.

The `sources` frame reports retrieval, not grounding. A host with a grounding requirement now has
the inputs to enforce it; the library does not pretend to have enforced it for them.
