# 15 Egress: leaving the process, and the ceiling that is only half built

Everything sol sends outward goes through one function. This document covers that function, the URL
vocabulary behind it, the abort signals that cut it short, and the two secret primitives that travel
with it. It also carries two primitives that are not about egress at all and that no other document
in the bundle has a claim on: the platform's decimal grammar, and the partitioning of the advisory
lock key space. They are here because `21-demand-coverage.md` assigns the loose primitives to this
document, and because both are shared vocabulary with more than one demander, which is
`00-foundation.md`'s second sentence about what sol owns.

The one substantive gap is a byte ceiling that one satellite bundle asked for and the other silently
depends on, which is the shape that produces two incompatible ceilings later. The two loose
primitives have the same shape one level down: each has two demanders, each is implemented once
somewhere it cannot be imported from, and each is one commit away from having two implementations.

## 1. What already ships

`safeFetch` is one of the better-built things in core.

- **A four-member failure taxonomy**, `'refused' | 'transient' | 'tls' | 'aborted'`, and its docblock
  argues for its own existence: `retryable` is a boolean and two different failures answer it with
  no, while an operator's remedy differs (fix the allowlist, versus fix the trust store). That is
  `01-diagnosis.md`'s condition two, already found and already fixed on this surface, by the people
  who wrote it. **Extended by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 27): found
  and fixed on the pinned path's connect-time failures, and the ledger anchors four escapes from it
  that this document had not named. F38: `trustedHostFetch` and `loopbackFetch` call the global
  `fetch` bare, **Observed** at `safe_fetch.ts:510` and `:517` in the package sol replaces, so on two
  of the four modes a DNS failure or a refused connection rejects with undici's raw `TypeError` and
  no `kind`. F97: a mid-body error passes through `res.on('error', reject)` at `:633` and a
  synchronous throw out of `transport(...)` at `:584` rejects bare, both bypassing
  `classifyTransportFailure`. F99: every socket-level code collapses into `network_error` at `:203`,
  so an operator cannot tell a dead port from broken DNS from a mid-transfer reset. F117: a non-2xx
  answer is outside the taxonomy, because `safeFetch` resolves the `Response`, and the docblock's
  "every caller treats a 3xx as a terminal failure" is enforced by nothing. This document handles
  none of the four. They are named open here rather than left implied, and wave 9 in
  `20-execution.md` carries them as items beside the ceiling. **THREE OF THE FOUR ARE CLOSED AS OF
  2026-12-04 and the sentence above is the document's statement rather than the tree's**, which is
  what this bundle's own opening section says to expect of a count. F99 landed in `95802bb` with a
  closed eight-member reason array and a committed campaign. F38 and F97 landed together, with the
  `kind` repair below, because all three are one property: the taxonomy reaches every route out of
  the module or it reaches none of them. `scripts/check-safe-fetch-classification.mjs` is what holds
  it, and the half worth knowing is that the frozen monorepo's guard of that name was measured
  INERT for F38 by the audit itself, because a rule that counts class checks in CALLERS cannot see a
  seam that never throws the class. F117 is the one still open and section 7 carries the decision it
  waits on. **AND A FIFTH ESCAPE WAS FOUND WHILE CLOSING THOSE TWO, which no document named**: the
  `kind` argument was OPTIONAL, defaulting to a ternary over `retryable`, so a throw that forgot it
  was not unclassified but classified in silence, and three total `Record`s in the AI satellite read
  that union. It is required now, and `retryable` is derived from it rather than passed beside it,
  on the measurement that no source file in any package of this workspace reads
  `SafeFetchError.retryable` at all. One ordering follows from EGR-02: if
  the answer to F117 is a member of the union, it lands with the fifth member and not after it,
  because the two total records the satellites compile go red once per member added late.
- **Pinned lookup**, `pinnedLookup` and `pinnedLookupAll`, so DNS rebinding between the check and the
  dial does not reach a different address.
- **`guard.outbound_fetch`** in the Isthmus registry, emitted on a refusal.
- **`TRUSTED_FETCH_HOSTS`** as a declared vocabulary rather than a literal in a branch.
- **`isInternalAddressLiteral`, `matchesDeclaredOrigin`, `validateExternalHttpsUrl`** published, so a
  satellite validates the same way core does.
- **`composeSignals` and `onRequestDisconnect`** for cancellation, used by the AI package's streaming
  spine.
- **Envelope primitives** (`sealV2WithKey`, `openV2WithKey`, `decryptWithAppKey`) and secret access
  (`readSecret`, `writeSecret`, `SECRET_CLASS`).
  The framework's `EncryptionManager` does not replace these, and section 7's decision 8 says why and
  when that is reviewed.

The two loose primitives ship, but not here and not reachably. The decimal grammar is in the AI
package at `schema_check.ts:124`, with its predicate at `:127` and its digit bound applied at `:133`
from `MAX_AI_EXACT_NUMERAL_DIGITS`, whose value and line the demand ledger could not read because
`constants.ts` is a file ripgrep reports as binary, which is `00-foundation.md`'s discipline rule 13
met in the wild. Nothing here depends on the number. Conto's `19-exactness-at-the-boundaries.md` §1.1
quotes the grammar's docblock, and the docblock argues its own case better than this document could:
every rejected form is a string a host's decimal library would either reject later or, worse,
coerce. Advisory locking ships twice in core, at `worm_ledger_writer.ts:27` and `:288` for the chain,
and at `tenant_ledger_reconcile.ts:28` and `:334` for the reconcile doctor. Both are competent code.
Neither is published, and neither knows the other is there.

## 2. The gap

**One: there is no byte ceiling, anywhere.** **Observed:** `safe_fetch.ts` contains no
`maxBytes`, no content-length check, and no call to `arrayBuffer`, `text` or `json`. It returns the
response and the caller buffers, so the ceiling can only exist at the caller. **Corrected by the audit
of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 27): the second half of that sentence was wrong, and
it put EGR-01's ceiling on the wrong side of the buffer. **Observed** at `safe_fetch.ts:624-628` in
the package sol replaces: the pinned transport, which is the default mode, pushes every chunk into
`chunks` at `:625` and `Buffer.concat`s them at `:628` before it constructs the `Response`, so the
caller receives a body that is already resident and a ceiling at the caller counts bytes the heap
already holds. That is F7, the ledger's critical on this surface, and its remedy is a byte counter
inside the `res.on('data')` loop that destroys the socket. The ceiling belongs in the transport's
data loop, which is where EGR-01 now puts it, with the caller-side helper kept as the second layer.

The consequence is the interesting part. `maxBytes` appears in eleven of the AI bundle's 58 files and
**zero** of Conto's 29, while the package Conto becomes already has five buffered call sites, one of
them on a user-supplied `--url`. One bundle is asking for the ceiling and the other is silently
depending on there not being one. That is exactly how sol grows an AI-flavoured `maxBytes` now and a
Conto-flavoured one in six months.

**Two: the failure union is published and total `Record`s are being written against it.**
`SafeFetchFailureKind` is exported from `/safe-fetch`, and two satellite rails compile exhaustive
maps over it. A fifth member added later reddens satellite code that has already shipped. The
inventory ranks adding that member as one of six decisions that cannot wait, and it is right for a
reason that is about ordering rather than about the member itself.

**Three: `isLoopbackUrl` is published by nothing.** **Observed:** it is declared at `url.ts:387`, used
by `safe_fetch.ts:445`, and appears in none of the twenty entry points' exported symbol sets. The AI
bundle's `05-egress.md` prescribes a fix that imports it, so **that fix does not compile today**. This
is the forgotten-export class with a consequence attached: not a type nobody can name, but a
documented repair that was never buildable.

**Four: the secret and envelope primitives are on `/internal`.** Three packages import them from a
subpath whose name asks them not to. `03-abi.md`'s ABI-06 deletes that subpath and `/secrets` is where
they land.

**Five: the platform's one decimal grammar sits on a path no other package can import.** Read from
the demand ledger, not re-measured here: `EXACT_NUMERAL` is at
`packages/ai/src/gateway/schema_check.ts:124`, `isExactNumeral` at `:127`, and the bound at `:133`.
The AI package publishes seven subpaths and `gateway/schema_check.js` is not one, so Conto cannot
import the symbol and the only move available inside Conto is a second copy of the regular
expression. Two grammars for the same thing, in two packages, one character apart, on the path where
money enters. The demand also asks for something the current shape cannot give: the digit bound as an
argument, because the ceiling belongs to the surface that is exposed and the AI's bound is the AI's
number, not a property of decimal notation. Conto's `19-exactness-at-the-boundaries.md` §1.1 states
the move in the same terms and states its cost, that the AI package keeps its own signature as a
one-line wrapper.

**Six: two packages take advisory locks in one key space and nothing coordinates them.** The chain
writer takes `pg_advisory_xact_lock(hashtext(prefix + tenantId))` in the single-key space; the
reconcile doctor takes `pg_try_advisory_xact_lock(1)`, deliberately contending with Lucid's global
migration lock, and separately a two-key lock under `RECONCILE_LOCK_CLASS = 0x4c41`. Conto's design
adds a third scheme and its own document concedes the limit: its `ChainNamespace` bounds three chains
against each other, cannot reach its own per-command locks, which are session scoped and taken before
the transaction opens, and does not know either of core's two exist. It is worth being exact about
what a collision costs, because the demand row states it more loosely than the evidence supports. Two
distinct scopes hashing to one key over-serialize, which is a latency event and a deadlock risk for a
session that holds two locks in the other order, and Conto's document is right that this is never a
correctness failure on its own. The dangerous shape is the inverse: two writers that must share a key
deriving different ones, through a typo in a prefix, a renumbering half-deployed, or a lock silently
changing duration, which leaves a critical section unguarded while both sides believe it is held. A
convention cannot tell those apart. A partition can, because under it the first is confined to one
owner and the second is a compile error.

## 3. The invariants

**EGR-01. A buffered read has a required ceiling.**

*Statement.* `safeFetch` gains a buffering helper, `readBounded(response, maxBytes)`, and
`SafeFetchOptions` gains `maxBytes`. There is no default. A caller that buffers states its ceiling.
**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 27): `maxBytes` is a
required member of `SafeFetchOptions`, not an optional one, and the transport reads it. Every call
states its ceiling, and the transport stops reading at that ceiling, so the helper is the second
layer and no longer the only one.

*Altitude.* Replaces five call sites in one package and eleven prospective ones in another, and
prevents the two-ceiling outcome.

*Mechanism.* A required parameter, plus a source scan that `.arrayBuffer()`, `.text()` and `.json()`
do not appear on a `safeFetch` response outside `readBounded`. The scan is what makes the parameter
unavoidable, since the response object is a standard `Response` and its methods cannot be removed.
**Corrected by the audit of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 27): a ceiling that lives
only in the helper is enforced after the whole body is resident, because the pinned transport buffers
before it constructs the `Response`, which section 2 now records against `safe_fetch.ts:624-628`. So
the first layer is the transport. `maxBytes` is required on the options type, which is the
catalogue's optionality construct: a call without a ceiling does not compile. The pinned transport
counts bytes in its `res.on('data')` loop and, past the ceiling, calls `res.destroy()` and rejects
with `kind: 'too-large'` before any `Response` exists, so nothing past the ceiling is ever held. The
two non-pinned modes have no data loop of their own, because they call the global `fetch`; there the
same ceiling wraps `response.body` in a counting stream that cancels the body past the ceiling, so
that a required option is not read on two modes and ignored on two, which is the shape F38 measured
of the taxonomy on this same seam. `readBounded` stays as the second layer for the caller that
buffers, and it is the layer the scan protects. Neither the stream wrapper nor the destroy was
compiled by this pass; the pinned loop's shape is read from the source the ledger anchors.

*Why the pattern becomes inexpressible.* "I did not think about how big this could be" has no
spelling, because the helper requires the number and the scan catches the bypass. A satellite cannot
invent its own ceiling, because its own buffering does not pass the scan.

*Fail posture.* Fail-closed. Exceeding the ceiling aborts the read and throws with the new failure
kind from EGR-02, rather than truncating, because a truncated JSON body that happens to parse is worse
than a refusal.

*Mutant.* Buffer a response with `.text()` directly: the scan goes red. Serve a body larger than the
ceiling: the read must throw with `kind: 'too-large'`, not truncate. **Extended by the audit of
2026-09-14** (`AUDIT-2026-09-14.md`, finding 27), with the mutant that tells the two layers apart.
Serve a body of `maxBytes` plus one chunk from a fake server that counts what it managed to write
before its socket closed, against a caller that never calls `readBounded`: the count must not exceed
`maxBytes` plus one chunk, and the promise must reject with `kind: 'too-large'`. Third mutant, and not
a null one, since it must go red (**Corrected 2026-09-15**, by the panel over the audit's step 0b,
because the word was wrong): remove
the counter from the transport's data loop and keep `readBounded` intact. The two existing mutants
stay green, because the helper still refuses, and only the byte-count spec goes red, which is the
observation that the caller-side layer alone was never a memory ceiling. A ceiling that only makes
the spec pass by buffering first and refusing second is caught by the count, not by the refusal.

*Guard.* The scan, plus a fault-injection spec with an oversized body. **Extended by the audit of
2026-09-14** (`AUDIT-2026-09-14.md`, finding 27): two specs rather than one. The transport spec is
the byte-count spec the mutant field describes, and it is the one that fails when the ceiling is
enforced only after the body is resident; the caller spec exercises `readBounded` against an
oversized body already streamed. The compiler covers the required option at every call site. The
anchors below name the loop, the option and the scan.

*Anchors.*
- `optionality` `packages/sol/src/egress/safe_fetch.ts` must contain `maxBytes: number`
- `choke` `packages/sol/src/egress/safe_fetch.ts` must contain `res.destroy(`
- `scan` `scripts/check-bounded-reads.mjs` must contain `readBounded`
- `spec` `packages/sol/tests/@integration/fault_injection/safe_fetch_ceiling.spec.ts` must contain `too-large`

*Additive or breaking.* Breaking. An earlier reading of this block said additive to the options type
and breaking for the five current buffered sites, which must name a ceiling. **Corrected by the audit
of 2026-09-14** (`AUDIT-2026-09-14.md`, finding 27): with `maxBytes` required rather than optional,
every `safeFetch` call names a ceiling, buffered or streamed, so the break reaches every caller the
crosswalk lists for `safeFetch` and not only the five that buffer. That is the cost of a ceiling that
cannot be forgotten, and it lands in wave 9, before any satellite is written against the moved seam.

**EGR-02. The fifth failure kind lands before any satellite ships a total map over the union.**

*Statement.* `SafeFetchFailureKind` gains `'too-large'`. The union is published and closed, and its
closed twin is the array totality mechanisms key on.

*Altitude.* Not a fix. An ordering constraint, recorded as an invariant because getting it wrong is
expensive and getting it right is free.

*Mechanism.* The member plus `SAFE_FETCH_FAILURE_KINDS` as an `as const` array beside the type, so
`00-foundation.md`'s discipline rule 12 applies: consumers key `Record`s on the array, and the type
stays available for signatures.

*Why the ordering matters.* The union is already published and two rails are being written against
it. A member added after they ship turns their exhaustive maps red, in packages that were correct
when written. Adding it now costs one line in sol and one entry in each map that does not exist yet.

*Fail posture.* Not applicable, it is a type.

*Mutant.* Add a sixth kind and assert every consumer's map fails to compile.

*Additive or breaking.* Additive in form. Breaking in effect for any total map already written, which
today is none, which is the whole argument for doing it now.

**EGR-03. Every URL predicate the guard uses is published.**

*Statement.* `isLoopbackUrl` and the rest of `url.ts`'s predicates that `safeFetch` branches on are
exported from `/egress`.

*Altitude.* Replaces the case-by-case decision about which helper is public, which produced a
published guard whose own predicates are not.

*Mechanism.* A scan asserting that every function `safe_fetch.ts` imports from `url.ts` is exported
from `/egress`. Derived from the import list rather than from a list of names, per
`01-diagnosis.md`'s condition four.

*Why the pattern becomes inexpressible.* A satellite cannot need a predicate the guard uses and be
unable to name it, because the export set is derived from what the guard imports.

*Fail posture.* CI failure.

*Mutant.* Add a predicate to `safe_fetch.ts`'s imports without exporting it.

*Guard.* `check-egress-predicates.mjs`, in `npm run check`, with four rules over the derived list and
no allowlist of any kind. Rule 1 holds every value binding against the `/egress` golden and reports
the type bindings apart, since a published signature naming an unpublished type is `03-abi.md`'s
ABI-08 and `resolvePinnedHttpsTarget` returns one on this seam. Rule 2 holds that `url.ts` exports the
name itself, so two homes for one predicate is red rather than invisible. **Rule 3 is the one that
keeps this mechanism self-maintaining and it is not about names**: the barrel reaches `url.ts` with
`export * from './url.js'`, which is why a predicate added tomorrow arrives already published, so a
named list in that barrel is red even though every name it lists is still published. Rule 4 refuses an
**empty** derivation, because a gate whose subject has gone exits 0 with a cheerful line, which is the
defect `WAVE-8-2026-12-04-the-audit-floor.md` section E item 2 measures in `check-no-audit-forks.mjs`.
Watched failing on the real package by this invariant's own mutant, an unexported `isQuarantinedUrl`
added to the import list, which turned rules 1 and 2 red together and went green on the inverse edit.

*Additive or breaking.* Additive.

**EGR-04. Cancellation is one vocabulary.**

*Statement.* `composeSignals` and `onRequestDisconnect` move to `/egress` beside the fetch they cut
short, and `safeFetch`'s `aborted` kind carries the reason: the caller's signal, the timeout, or the
client disconnecting.

*Altitude.* Replaces a caller inspecting an `AbortError` to work out who cancelled, which is the
same defect as the failure taxonomy this surface already fixed, one level down.

*Mechanism.* An `abortReason` field on the error, typed as a closed union. **Landed 2026-12-04, and
the requiredness is a pair of CONSTRUCTOR OVERLOADS rather than a fourth parameter.** A single
signature cannot say "required when the third argument is `'aborted'`": it needs either a generic
class, which puts a type parameter on every signature naming this error, or a union of argument
tuples the implementation then discriminates by hand. An overload pair says it directly and
`new SafeFetchError(code, message, 'aborted')` matches neither, which is what made the satellite's
own fixtures state which abort they meant. **And the publication half of this statement was already
true**: `composeSignals` and `onRequestDisconnect` were carried into `/egress` by wave 2 and the
golden records both, so the only part of EGR-04 that was ever owed is the reason.

*Why the pattern becomes inexpressible.* "Something aborted" cannot be reported without saying what,
because the field is required on that kind.

*Fail posture.* Fail-open on the reason: an abort with no identifiable source reports `'unknown'`,
which is a member, rather than being reported as a timeout.

*Mutant.* Abort via the caller's signal and assert the reason is not `'timeout'`. **Extended
2026-12-04 with the three the repair's own shape produces**, in
`_evidence/round-2026-12-04/kill-egr04-mutants.mjs`: the disconnect tag back to a bare `Error`,
which is the spelling that shipped and which the gate catches as well as the spec; the timeout
attributed from its EXISTENCE rather than from its firing, which reads correct and reports a timeout
for a call the caller cut short; and the clean-end check deleted, which turns every completed
streamed response into a client disconnect. Two more rows are declared NOT PLANTED with their
reasons, one because the fold it would plant is unreachable without an ambiguous needle and is held
by the exported derivation instead, and one because the compiler kills it.

*Guard.* `scripts/check-safe-fetch-classification.mjs` rule 6, in `npm run check`, plus the witness
`tests/@guarantees/behavior/unit/egress_abort_reason.spec.ts` and the campaign above. **The rule is
about IDENTITY and it exists because the alternative is what gets written**: the attribution reads
which signal aborted, and a disconnect is recognised by `instanceof RequestDisconnected`, so rule 6
refuses a `.message` comparison in either module and holds that the tag is a class, that the seam
aborts with it and that the seam READS it. The first version of that seam aborted with
`new Error('client_disconnect')`, and attributing on that string would have been a control a
reworded message deletes. What the rule cannot do is see an attribution assembled some other way,
and what the compiler cannot do is reach the `unknown` arm, which is why `abortReasonOf` is exported
on the same footing `connectionFailureReason` already stands on: an arm no test can construct
through the public seam would have shipped with no witness, which is ISO-04's shape read from the
inside.

*Additive or breaking.* Additive. **Corrected 2026-12-04: breaking for one construction shape**, and
only for code that constructs this error rather than reading it. The `aborted` kind now needs its
reason, which reached ten fixture sites across two packages through the required `kind` of the same
wave and two more here; nothing that reads `.kind`, `.retryable` or `.code` changes, and no
production caller outside this module constructs a `SafeFetchError` at all.

**EGR-05. There is one decimal grammar, and running it is the only way to get its verdict.**

*Statement.* `isExactNumeral(text, { maxDigits })` ships on `/sdk` beside `assertSafeIdentifier` and
`isUuidV4`. It is a type predicate, `text is ExactNumeral`, and the module that declares it is the
only place in sol where a predicate over that brand may be written. Core has nothing here today: the
grammar lives inside a satellite, at `schema_check.ts:124`, on a subpath that package does not
publish, and the AI package's copy, whose digit bound is baked into the grammar rather than passed,
becomes a one-line wrapper over sol's in the same change.

*Altitude.* Replaces the per-boundary decision about which decimal string to trust, at the three of
the four boundaries Conto's `19-exactness-at-the-boundaries.md` enumerates where a decimal string is
what crosses: host input, wire egress, and a value read back from the driver. The fourth, the sign
boundary, is held by `Minor`'s constructor and the `SignedMinor` bridge, and Conto's own table gives
its crossing value as any `bigint` including a negative one, which no string predicate reads. It also
replaces the second copy of the regular expression before it is written, which is the copy Conto's
own defect list says would sit one character away from the first and go unnoticed for a year.

*Mechanism.* Catalogue construct three, a branded type whose mint is private to its module: the
module exports the predicate and the type and no constructor. Beside it, catalogue construct six:
`check-no-exact-numeral-cast.mjs` forbids three spellings outside that module, `as ExactNumeral`,
`<ExactNumeral>` and `is ExactNumeral`, over sol's own compiled source, with **zero** exemptions,
which it can afford precisely because narrowing through the published predicate is the one legitimate
way to obtain the brand. It runs in `npm run check`. The digit bound is a required argument, not a
constant in the grammar, and `MAX_EXACT_NUMERAL_DIGITS` is the ceiling the argument may not exceed:
not host-tunable, because it bounds a parse reachable from an unauthenticated webhook body.

*Why this is honestly weak.* Three things it forces, and three it does not, because the difference is
the whole value of the block. It forces that a bare `string` is not assignable where the brand is
required, so a satellite's own regular expression cannot hand its output to a brand-typed parameter.
It forces that the two textual escapes, a cast and a second type predicate, are a CI failure rather
than a review miss. It forces that forgetting to check produces a call that does not compile rather
than an amount that does not round trip. What it does not force: a value of type `any` is assignable
to the brand with no cast and no scan hit, and `JSON.parse` of a webhook body yields exactly that,
which is the shape this control will actually meet, so `const amount: ExactNumeral = body.amount`
compiles under `strict`. Nor does the brand force adoption: **sol carries no money-typed seam of its
own.** Grepped the bundle for `decimal`, `amount`, `money` and `ExactNumeral`, and outside this
document the hits are posture prose in `02-boundary.md`, `14-metering.md` and `21-demand-coverage.md`
alone; `14-metering.md`'s `QuotaReservation` is units, not a decimal string. So the production path
that enters the state this brand reads is a consumer choosing to annotate its own boundary with it,
and Conto keeps compiling if it writes the second grammar and types it `string` throughout its own
codec. And the scan runs where it is installed: in sol's repository it is a boundary, in a satellite
repository it is a rule that bundle adopts. The demand asks for a published, bare-safe, bound-as-an-
argument predicate, and EGR-05 with EGR-06 delivers that. It does not deliver one grammar by construction.

*Fail posture.* The predicate returns `false` and the caller decides the refusal, which is right
because the refusal message belongs to the seam that was crossed. A `maxDigits` above
`MAX_EXACT_NUMERAL_DIGITS` throws at the call rather than clamping, since a clamped parse and an
in-bound parse would return the same answer for two different reasons, which is the shape where two
paths report one status, the one this document's own failure taxonomy exists to avoid.

*Mutant.* Write `const amount = raw as ExactNumeral` outside the declaring module: the scan goes red,
and it goes red for the cast rather than for the identifier, which the null mutant checks by writing
`const amount: ExactNumeral | undefined = isExactNumeral(raw, { maxDigits: 20 }) ? raw : undefined`
and watching it stay green. Second mutant, and it is the one that tests the fix rather than the
original claim: write `function isMyNumeral(s: string): s is ExactNumeral` in another module, which
is a legal second mint that no cast scan sees, and the extended scan goes red on the predicate
spelling. Third mutant: relax the grammar to admit `1e3` and the codec table spec goes red on the
exponent row.

*Guard.* The scan over the three spellings, a table spec over the forms the grammar refuses
(exponent, thousands separator, leading plus, bare trailing dot, leading zero, and a numeral one
digit over the bound), and a corpus mutant naming the scan, per `00-foundation.md`'s discipline rule
8. **Landed 2026-12-04 as `scripts/check-no-exact-numeral-cast.mjs` with 18 self-test cases, and
three things about it are measurements rather than restatements.** The brand is declared with a
`unique symbol` of its OWN rather than through `sdk/brands.ts`'s exported `Branded`, which is what
keeps the forbidden set at three spellings: `Branded<'ExactNumeral'>` would be a fourth name for the
same type that the scan does not match, so the private key is what makes the three exhaustive.
Comments and all three quote forms are blanked before the match, which is
`check-ai-no-count-cast.mjs`'s correction from D9 arriving here before it could cost anything: a
mutant corpus writes a forbidden spelling out as DATA, and a gate that read inside quotes would go
red over the row that proves it works. And a third rule holds the ONE admitted file against the fact
that justifies admitting it, that it declares the type and carries the predicate, so moving the brand
and leaving the exemption behind is red rather than a silent hole. The CORPUS mutant discipline rule 8
asks for is still owed for CFG-05's reason, since `packages/sol/tests/@architecture/mutants/` does
not exist and is declared anchor debt from wave 2; the campaign at
`_evidence/round-2026-12-04/kill-egr05-mutants.mjs` stands in its place, and it reads TWO oracles
because the invariant's three mutants do not answer to the same thing: a cast and a second predicate
change no behaviour at all and only the scan sees them, while a grammar relaxed to admit `1e3`
changes no text and only the table sees it. A campaign with one oracle would have reported two kills
it had not earned.

*What the landing measured about the satellite's copy.* The AI package's `isExactNumeral` is a
wrapper now, one line, as this block's statement says it becomes. Two facts about that are worth
having: its bound travels as the ARGUMENT this invariant asked for, so no value it accepted
yesterday is refused today, and its published signature is unchanged, so no call site reacted. The
grammar's characters are the ones that module had, carried rather than rewritten, which is what makes
this a move instead of a second implementation with the same name.

*Additive or breaking.* Additive. The AI package keeps its own signature and its behaviour and gains
a narrower return type, which no existing caller has to react to. Breaking only for the second
grammar Conto would otherwise ship, and only to the extent Conto chooses to type its codec with the
brand.

**EGR-06. A published entry point imports in a bare Node process, or the build is red.**

*Statement.* `check-entry-bare-import.mjs` imports every key of sol's `exports` map in a fresh Node
process with no AdonisJS application and no container, and reports one of three outcomes per entry: a
clean exit is green; a throw is red naming the entry and the error; and no exit within
`DEFAULT_BARE_IMPORT_DEADLINE_MS` is red naming the entry and the deadline. The third outcome is not
hypothetical and it is why the gate cannot be specified as "fails on a throw": a module whose top
level awaits a promise nothing will settle, because nothing booted the application, neither throws
nor lets the process exit. `/commands` is the one declared exception, with its reason named in the
gate: nothing imports it, ace resolves it by path after boot, and `18-testing.md:50` records that the
command module graph top-level awaits `app.booted`. **LANDED 2026-12-04 WITH NO EXCEPTION AT ALL, and
the row this statement reserves is the one its own honesty bound predicted would be abused.**
`/commands` imports cleanly: `commands/main.ts` resolves command modules through `commands.json` with
`await import()` at call time, which is the lazy shape the inexpressibility field below calls
invisible on purpose. So there is no exception list, no allowlist and no ledger, by the user's
decision of that day, and adding the first row is a decision somebody has to defend in a diff.
**AND THE THIRD OUTCOME IS REAL BUT NOT FOR THE CAUSE THIS PARAGRAPH GIVES**, measured on Node
24.15.0 while the gate's own suite was being written: a top level that awaits a promise nothing
settles is DETECTED by node, warned about as `Detected unsettled top-level await`, and exited **13**,
so it is red on the exit code and names its own cause. The deadline is reached by a module that holds
the event loop OPEN as well, with a timer or a listener, so the detector never fires. Both are red,
which is why this statement's verdict survives its prediction being wrong, and both are fixtures in
the gate's suite. Core today has the opposite property where it
hurts most: the `/services` barrel top-level loads `@adonisjs/redis` through `metrics_service.ts:1-2`,
which is the reason `14-metering.md`'s MTR-02 gives for the AI package hand-rolling a parser rather than
importing one, and the reason demand 30 asks for a subpath and not merely for a symbol.

*Altitude.* Replaces the per-symbol judgement "can a unit runner import this", which the demand
ledger asks four separate times, in rows 4, 30 and 31 and again as an open question about
`/exceptions`, and which no mechanism has ever answered. One gate answers it for every entry point at
once, including the ones nobody has thought of.

*Mechanism.* Catalogue construct six: one choke, plus a scan. The choke is the `exports` map, which
`03-abi.md`'s ABI-01 already made the gate's subject, so this gate reads the same list and cannot drift
from it the way a hand-written file list drifted in `eslint.config.js`. The scan is an execution, not
a parse: the import either completes in a process with no application, or it throws, or it does not
return. The deadline is a `DEFAULT_*` and `MAX_*` pair per `00-foundation.md`'s discipline rule 3,
because a deadline that is a literal in a branch is the defect this bundle is about at its smallest.

*Why the pattern becomes inexpressible, at import time, which is the only time this gate sees.* A
barrel cannot quietly acquire a top-level container import, because the commit that adds it is the
commit where that import runs in a process that has no container, and the process either throws or
stops. A new entry point arrives already covered, because the list is the map rather than a copy of
it. What has no bearing on this gate, said plainly rather than left for a reader to discover: a lazy
`await import('@adonisjs/redis/services/main')` inside a function body does not run at import time
and is invisible here, which is the correct answer, since a lazily loaded dependency is exactly the
shape that makes an entry point bare-safe.

*Fail posture.* CI failure, never runtime.

*Mutant.* Add `import '@adonisjs/redis/services/main'` to the top of the `/sdk` barrel: red, naming
`/sdk` and the throw. Second mutant, which tests the outcome the first cannot reach: give a barrel a
top-level `await` on a promise nothing settles, and the gate is red on the deadline, naming the
deadline, rather than hanging the run. Null mutant: `async function load() { await
import('@adonisjs/redis/services/main') }` in the same barrel, which parses, does not execute at
import time, and stays green. **Corrected and extended 2026-12-04**, in
`_evidence/round-2026-12-04/kill-egr06-mutants.mjs`, where all three are planted against the real
package and the second is planted TWICE. The shape written above is red by EXIT CODE and not by the
deadline, for the reason the statement now records, so the campaign carries it as written AND carries
the shape that actually hangs, a top level that starts a timer before it awaits. The null mutant is
planted as written and stays green. A fourth puts `@adonisjs/core/services/router` back at the top of
`health/routes.ts`, which is the regression this invariant exists to catch in the file it was found
in, and a mutant here dies by its own ENTRY and its own OUTCOME, because a gate with three verdicts
reporting the wrong one is a defect in the gate.

*Guard.* The gate itself, in `npm run check`, plus a corpus mutant naming it. **The gate landed on
2026-12-04 with 21 self-test cases, six of which SPAWN**, because a gate whose runner is asserted
only through fixtures has never been watched doing the one thing it does: the three outcomes are
exercised against three real modules in a scratch directory, which is also the only way the deadline
branch is reached at all. The corpus mutant is still owed and for the reason VRF-01 already carries:
`packages/sol/tests/@architecture/mutants/` does not exist, it is CFG-05's declared anchor debt from
wave 2, so the campaign above is what stands in its place.

*Additive or breaking.* Additive as a script. It may be red on day one for `.` if sol's activation
barrel follows Adonis's `services/main` idiom of a top-level `await app.booted`, and under the
deadline rule that day-one prediction is checkable rather than a hang somebody triages as CI flake.
That is a design consequence to resolve by putting the accessor behind a call, not an exception to
grant, and resolving it is what makes `getConfig`, the second most imported symbol in the platform,
reachable from a unit runner. **Measured on 2026-12-04: `.` is GREEN and two others were not.** The
day-one reds were `/health` and `/jobs`, and the prediction's remedy is the one that was taken, with
the accessor behind a call in both. For `/jobs` that is a dynamic import inside a function,
`jobLogger()`, acquired once per method so no call site moved. For `/health` it could not be, because
`multitenancyRoutes()` is synchronous and a host calls it at the top level of its routes file, so the
router is PUSHED into a seam by the provider's diagnostics installer instead, on the shape
`config_store.ts` already uses and for its measured reason about the `build/` and `src/` copies of one
module. **The script is additive and one of its repairs is not**: a host calling that helper with
sol's provider unregistered used to get three routes that mounted and failed at request time, and now
gets a refusal at the call naming the provider to register, which is the same fact discovered at boot
rather than by a probe. The plan of 2026-10-01 that predicted this named four modules, of which
`services/tenant_logger.ts` is a false positive, since `services/app` is two lines with no top-level
await, and it missed `tenant_scheduler_tick_job.ts`. The real axis is not "imports a service" but
"imports a service whose own top level awaits `app.booted`", which is `services/logger`,
`services/router` and `lucid/services/db`.

**EGR-07. An advisory lock key is minted from an allocated owner or it does not exist.**

*Statement.* Sol publishes the pure half on `/sdk`, beside the identifier helpers: `AdvisoryLockKey`,
a branded value whose only mint is `advisoryLockKey(owner, scope)`, the closed array
`ADVISORY_LOCK_OWNERS`, and EGR-08's `ADVISORY_FOREIGN_KEYS`. It publishes the acquiring half on
`/isolation`, because a symbol that takes a database client belongs beside the driver seam and not on
a bare-safe subpath. Neither half adds a key to the `exports` map, so `03-abi.md`'s ABI-01 keeps its
subject. An `owner` is a member of `ADVISORY_LOCK_OWNERS` and its 32-bit class comes from a total
`Record` over that array; a satellite that is not in sol's array declares an owner and a class in its
manifest, inside a declared satellite band that is disjoint from sol's by construction, and the boot
assertion over the union of both refuses a duplicate naming the two rows. Acquisition goes through
two functions and no others. `takeAdvisoryLock(client, key, { contention })` holds for the
transaction; `withAdvisoryLock(client, key, { contention }, fn)` holds for the session and releases
in a `finally`, so a session lock on a pooled connection has no spelling that leaks it. `contention`
is `'wait' | 'try'`, and the four statements sol emits for a minted key are a total `Record` over the
closed cross product of duration and contention: `pg_advisory_xact_lock`,
`pg_try_advisory_xact_lock`, `pg_advisory_lock` and `pg_try_advisory_lock`, each in the two-key form,
`(class, hashtext(scope))`. Sol mints nothing in the single-key space. The only single-key statements
sol emits are EGR-08's `rendezvousLock` over a declared foreign row, and the `legacy` carrier that
section 4 opens for exactly one release. Core today takes
`pg_advisory_xact_lock(hashtext(WORM_LEDGER_LOCK_PREFIX + tenantId))` in the single-key space at
`worm_ledger_writer.ts:288` and a two-key lock under `RECONCILE_LOCK_CLASS = 0x4c41` at
`tenant_ledger_reconcile.ts:339-341`, and neither call site knows the other exists.

*Altitude.* Replaces a per-package prefix convention, which is exactly what Conto's `ChainNamespace`
is, and which its own document measures as roughly a ten per cent chance of at least one colliding
pair at ten thousand tenants across three namespaces. It also replaces the scan
`15-maintenance-bombs.md` keys to "an advisory lock outside the allocator", which is born-red and
therefore destined to be weakened, because Conto's invariant 69 mandates legitimate per-command locks
outside the allocator. Those locks are the reason the choke carries both durations:
`18-ledger-chain-and-verification.md:136-137` states they are session scoped
`pg_advisory_lock`, taken by the command before it opens a transaction. A choke that emitted only the
transaction form would convert them into locks released by their own statement, which is a money
command that believes it holds a lock nobody holds. Under this invariant those locks are inside the
choke, in the duration they were written in, and the scan has nothing legitimate to forgive.

*Mechanism.* Four constructs, each doing a different job, and one boot assertion that is not a
construct and is named as an assertion. Catalogue construct three for the key: a brand with a private
mint, so a number of the right magnitude and the wrong provenance is unrepresentable at either
acquiring function. Catalogue construct one twice: `Record<(typeof ADVISORY_LOCK_OWNERS)[number],
AdvisoryClass>`, so a new owner without a class is a compile error, and a total `Record` over the
duration and contention pair to the four SQL function names, so a fifth combination cannot be emitted
without a row. Catalogue construct four for the outcome, below. Catalogue construct six for the
bypass: `check-advisory-lock-choke.mjs` matches the regular expression `pg_(try_)?advisory` case
insensitively, which is what catches `pg_try_advisory_xact_lock`, the spelling core actually writes
and which the literal `pg_advisory` does not contain, and it asserts the match occurs in exactly one
module. The same scan forbids `as AdvisoryLockKey`, `<AdvisoryLockKey>` and `is AdvisoryLockKey`
outside the allocator, since a cast and a second type predicate are the two ways to reach the brand
without an owner. Its subject is stated so nobody has to allowlist it later: sol's compiled source
and its migrations, `.ts`, `.js` and `.sql` under `src/` and `database/`, and not design documents,
which carry the literal by the dozen in this bundle and in Conto's. It runs in `npm run check`. The
partition itself is arithmetic rather than probabilistic: two owners differ in `classid`, so no pair
of scopes under different owners can reach one lock, whatever `hashtext` does to them. That two
owners differ is a boot refusal over the allocation table, not a property of the `Record`, which
forces only that every owner has a class.

*Why the pattern becomes inexpressible.* Three holes, not two, and each has its own closer. A number
is not an `AdvisoryLockKey`, so an unallocated key has no unbranded spelling and the compiler closes
that one. A lock taken as a string in a raw query is invisible to the compiler, and the regular
expression closes that one, in both the blocking and the try families. A cast or a hand-written type
predicate reaches the brand without an owner and is invisible to both, and the same scan's brand
spellings close that one. None of the three is another's second fence: the compiler cannot see a lock
hidden in SQL text, the scan cannot see a key minted under the wrong owner, and neither sees a
provenance laundered through a cast. What remains outside is a satellite repository that has not
installed the scan, which is adoption and not a hole in sol. The state is entered on every chained
audit append, which is `worm_ledger_writer.ts:288` today, on every doctor reconcile, and on every
Conto money command under invariant 69, so this is not `06-isolation.md`'s ISO-04 shape: there is no
production path that reaches a lock without passing here.

*Fail posture.* Fail-closed on acquisition, and the outcome is a discriminated union with one closed
`status` field, per catalogue construct four, so `{ acquired: true, unavailable: true }` has no
representation and a truthiness test on the call is not silently always true in a repository with no
`strict-boolean-expressions` rule. Under `contention: 'try'` the result is `{ status: 'acquired' } |
{ status: 'contended', owner, scope } | { status: 'unavailable', reason }`. Under `'wait'` it is the
two members a blocking acquisition can produce, `acquired` and `unavailable`, because a call that
waits cannot report contention and offering a member no call site can reach is how a vocabulary rots.
The partition is what makes `contended` actionable: with owners separated by class, a contender can
only be another holder of the same owner's scope, so the operator's next question is answerable.

*Mutant.* Call `takeAdvisoryLock(client, 0x4c41 as unknown as AdvisoryLockKey, { contention: 'try' })`:
the scan goes red on the cast, and it is a well formed call, so it fails for provenance and not for
arity or for a bigint meeting a number. Null mutant: the same call with
`advisoryLockKey('worm_ledger', scope)`, which stays green. Second mutant, the one that tests the
scan's spelling: write `client.rawQuery('select pg_try_advisory_xact_lock(1)')`, which is core's own
line, in a module that is not the allocator, and watch it go red; a scan keyed on the literal
`pg_advisory` stays green on it, which is what made the earlier draft's guard inert. Third mutant:
`client.rawQuery('select pg_advisory_lock(1)')`, red on the blocking family, with the null mutant
being a legitimate `takeAdvisoryLock` call moved into a new package, which stays green because the
scan keys on the spelling and not on the location. Fourth mutant: give two owners the same class
number, or register a satellite owner outside the satellite band, and the boot assertion fails naming
both rows.

*Guard.* The choke scan, the boot-time injectivity assertion over the union of the allocation table
and the registered satellite owners, and the `pg_locks` integration spec EGR-08's guard describes. Plus a
corpus mutant naming the scan. **Landed 2026-12-04 as `scripts/check-advisory-lock-choke.mjs`, 16
self-test cases, with the assertion called from `foundation_wiring`'s `boot` and 20 cases in
`tests/@guarantees/isolation/unit/advisory_lock_allocator.spec.ts`.** Four things the landing
measured, each where a reader meets it. The assertion runs in the FIRST installer's boot rather than
anywhere later, because a satellite registers during its own register or boot and the kernel's
foundation boots before any of them: a check that ran later is a check a satellite could pass by
registering after it. Rule 1 admits the allocation table only inside a declared row's `statement:`
property, which this gate's own first run forced: EGR-08 asks each foreign row to carry the exact
statement that meets it, so Lucid's lock is DATA in the pure module, and a rule that admitted the
whole file would admit a raw lock hiding beside it. Rule 3 is the half rule 1 cannot state, that the
choke emits at least one lock, since a tree where NOTHING emits one passes a ban and is either a
deleted choke or a renamed one with every caller's serialisation gone. And **the inventory is wider
than this document's**: section 2 names two core sites and sol had THREE statements, the chain's
single-key lock, the rendezvous and the two-key reconcile lock, while `packages/ai` takes three more
that no document names, at `audit/ai_audit_writer.ts:812` and `retrieval/vector_store_service.ts:263`
and `:530`. The scan's subject is sol, which is what this invariant states and what its honesty bound
settles, so those three are the satellite's adoption and are named in the wave record rather than
closed here; until they move, the collision this invariant is about is live between that package and
sol. The CORPUS mutant is still owed for CFG-05's reason, `tests/@architecture/mutants/` not
existing, and `_evidence/round-2026-12-04/kill-egr07-egr08-mutants.mjs` stands in its place with six
mutants over two oracles, because a raw lock and a cast change no behaviour any spec can observe
while the transition's order, the boot assertion and the session release are behaviour.

*Additive or breaking.* Breaking, and breaking in the way the compiler cannot see. Both existing keys
change value: the WORM chain lock leaves the single-key space, and the reconcile class moves inside
the family band. A changed lock key across a rolling deploy means a node on the old key and a node on
the new key do not exclude each other, which is a critical section that both sides believe is held.
Section 4 carries the transition, it is typed rather than optional, and it is not skippable.

**EGR-08. The keys sol does not own are declared too, and the deliberate collision is a rendezvous.**

*Statement.* The registry carries a second table, `ADVISORY_FOREIGN_KEYS`, whose rows are keys taken
by parties sol does not control, each row carrying as a discriminant the space it lives in, the 64
bit single-key space or the two-key space, and the exact statement that meets it. Lucid's global
migration lock is its first row and it is a single-key row: the ledger anchors it as
`pg_try_advisory_xact_lock(1)`, one argument, which PostgreSQL records with `objsubid = 1`.
`rendezvousLock(row)` is the only sol function that emits a single-key statement, it emits the one
the row names, and it exists so that meeting a foreign key on purpose is a different call with a
different name from minting one. The doctor's reconcile check, which today writes that literal at
`tenant_ledger_reconcile.ts:334` in order to lose a race with a running migration on purpose, calls
`rendezvousLock(FOREIGN.lucidMigration)` instead.

*Altitude.* Replaces a literal `1` whose meaning lives in the comment beside it, and with it the
reader's assumption that every collision in this key space is a bug. One of them is the point.

*Mechanism.* Catalogue construct five is the control that fires, and it fires on every call: two
mints with different names and disjoint argument types, `advisoryLockKey(owner, scope)` over sol's
table and `rendezvousLock(row)` over the foreign one, so deleting the rendezvous row makes the
doctor's call fail to resolve rather than pass as a no-op, and so no argument that names an owner can
produce a foreign key or the reverse. Beside it, and weaker, a boot assertion comparing sol's class
band against the foreign table's two-key rows.

*Why this is honestly partial.* The renamed mints do make the accidental collision unspellable inside
sol's source: the only way to reach a key outside sol's band is to name a row in a table that says
who owns that key and why we are meeting them there, and EGR-07's scan closes the raw-SQL route around
both mints. The boot assertion is a different matter and it is inert today, which is said here rather
than discovered in a year. It fires only on a foreign row in the two-key space, and the only foreign
row this design declares is in the single-key space, so at every production boot it iterates an empty
set. That is `06-isolation.md`'s ISO-04 shape, in the document that argues ISO-04's shape has been avoided,
and the honest description is that it is a floor carried for a table that will grow rather than a
control doing work now. It is worth carrying because the second foreign row is the one nobody will
think about, and it is worth naming because a reader who counts it as live has miscounted EGR-08's
controls by one.

*Fail posture.* Boot refusal on an overlap, when one becomes possible. At runtime the posture is
EGR-07's, unchanged, and the rendezvous is issued with `contention: 'try'`, so losing is an outcome and
not an exception.

*Mutant.* Delete the rendezvous row and the doctor's call fails to resolve, which is catalogue
construct five doing the work: the removal cannot pass as a no-op. Null mutant for that one: rename
the row and update the single call site, which compiles and stays green. Second mutant, for the boot
assertion, and it plants a state production does not currently construct, which is exactly why the
block calls it a floor: declare a foreign row in the two-key space whose class falls inside sol's
band and boot fails naming both. Null mutant: declare the same row outside the band and boot
succeeds.

*Guard.* **The rename landed 2026-12-04 and the `pg_locks` observation below is OWED rather than
written**, which is this block's own distinction between the control that fires on every call and the
floor carried for a table that will grow: `rendezvousLock` is the doctor's only route to Lucid's key
now, the row carries the statement and the space, and deleting the row makes that call fail to
resolve, all of which the unit cases hold. What they cannot hold is that the two spaces are really
disjoint, which is the assumption EGR-07 rests on and which only an engine can answer. The boot
assertion, plus an integration spec written as two observations a try-lock can
actually produce, because a failed `pg_try_advisory_*` neither waits nor registers and therefore
leaves no `pg_locks` row to compare. First: a fixture session takes Lucid's key in the single-key
form and the spec records the `classid`, `objid` and `objsubid` triple; the fixture releases; the
doctor calls `rendezvousLock(FOREIGN.lucidMigration)` and the spec records its triple; the two are
equal, which is what "we met" means and what a spec that only asserted a failed acquisition could not
distinguish from any unrelated holder of any key. Second: with the fixture holding, the doctor's
result is `contended` and not `acquired`. The `objsubid` column is the one that separates the two
spaces, and a spec that omitted it would read the same for "we met" and "we passed each other in
adjacent key spaces".

*Anchors.*
- `choke` `packages/sol/src/isolation/advisory_lock.ts` must contain `rendezvousLock`
- `spec` `packages/sol/tests/@integration/fault_injection/advisory_lock_spaces.spec.ts` must contain `objsubid`

**THE CHOKE ROW IS HERE BECAUSE `check-anchors.mjs` REFUSED A SPEC ALONE, and the refusal is right.**
The first version of this field declared the spec and nothing else, and the gate answered that an
invariant whose verdict is breaking and whose every anchor is OBSERVING rests on nothing: a spec is
not a mechanism. What forces EGR-08 is the pair of differently named mints, so the choke row names
the function that emits a declared row's statement, and deleting it is what makes the doctor's call
fail to resolve rather than pass as a no-op. The observing row stands beside it rather than instead
of it.

**The anchors are declared on 2026-12-05, the day the spec they name landed, and the spec row names
`objsubid` on purpose.** That column is the whole of what separates the two advisory spaces, so an anchor on the
file alone would survive a spec that asserted a successful acquisition and nothing about WHICH key
was taken, which is the difference this invariant's guard field spends a paragraph on. It is the one
anchor either of these two blocks carries, because the rest of what they claim is held by the choke
scan and by the unit cases, and an anchor into a file a gate already reads is a second fence.

*Additive or breaking.* Breaking for the doctor's single call site, and deliberately so: the rename
is what forces the intent to be restated rather than inherited. Additive as a table. The order of
those two sentences is load-bearing, because `build-invariants.mjs` classifies the block on the first
word after the field label and the migration list is built from that classification.

## 4. Fix order

EGR-02 first, and this is the one ordering here that cannot be reversed. Adding the union member is free
today and expensive after either satellite ships a total map. EGR-01 then adds the throw site that uses
it.

EGR-03 before the AI bundle is executed, since `05-egress.md`'s prescribed fix depends on it. It is one
line and it unblocks a document.

EGR-01 after EGR-02, because its throw needs the kind.

EGR-04 independently.

EGR-06 before EGR-05, because EGR-06 is the only thing that turns the phrase "bare-safe" in demand 30 into a
fact, and because a gate is cheapest to land while the barrel it measures is small. A gate that first
runs after the symbol arrives has never been watched fail, which `00-foundation.md`'s discipline rule
8 says is not yet a guard.

EGR-07 and EGR-08 land in one commit, and the transition is the part that cannot be skipped. A changed
advisory key is invisible to the compiler and fatal across a rolling deploy, so for exactly one
release the acquiring functions take a third argument, `legacy`, and take both locks, the old one
first. That argument is required and discriminated, `{ kind: 'none' } | { kind: 'key', value:
LegacyAdvisoryKey }`, and it is required for a reason `exactOptionalPropertyTypes` cannot supply: an
absent optional field spells "this owner has no legacy key" and "somebody forgot to say" identically,
and the second of those is the one that leaves the rolling deploy's critical section unguarded. With
the field required, a call site that never learned about the transition does not compile.
`LegacyAdvisoryKey` is a second brand with its own mint in the same choke module, over a table of
retiring keys that names each one's old statement and space, which is what makes the old single-key
WORM key spellable for one release without opening a hole in `AdvisoryLockKey`. The table, the brand
and the argument are deleted together in the release after, and that deletion is what closes the
window rather than a note in a changelog.

## 5. Acceptance

- Red first: a spec importing `isLoopbackUrl` from a public subpath. It does not compile today.
- A response larger than `maxBytes` throws `kind: 'too-large'` and does not truncate. Fault-injection
  tier, against a real oversized body.
- No `.text()`, `.json()` or `.arrayBuffer()` on a `safeFetch` response outside `readBounded`,
  anywhere in the workspace.
- Every predicate `safe_fetch.ts` imports from `url.ts` is exported from `/egress`, asserted by the
  derived scan.
- `SAFE_FETCH_FAILURE_KINDS` has five members and every consumer's map is total over it.
- The five buffered sites in the package that becomes Conto each name a ceiling.
- A spec that imports `isExactNumeral` and `ExactNumeral` from `/sdk` and **calls the predicate** in
  a Node process with no application booted. Importing alone would be a second fence behind
  `check-entry-bare-import.mjs`, which reaches `/sdk` first; exercising the symbol is the part that
  gate cannot observe.
- `1e3`, `+1.5`, `1,5`, `1.`, `01` and a numeral one digit over the stated bound are each refused, as
  one table spec rather than six assertions.
- No `as ExactNumeral`, `<ExactNumeral>` or `is ExactNumeral` outside the module that declares the
  predicate, anywhere in sol's source, with no exemption list.
- `check-entry-bare-import.mjs` is green over every key of the `exports` map except `/commands`; red
  naming `/sdk` when `@adonisjs/redis/services/main` is added to that barrel's top level; and red
  naming the deadline, rather than hanging, for a barrel that top-level awaits a promise nothing
  settles.
- The choke scan matches `pg_(try_)?advisory` case insensitively over sol's `.ts`, `.js` and `.sql`
  sources and reports exactly one module. It is believed only when `check-no-control-bytes.mjs` is
  green, because the failure `00-foundation.md`'s discipline rule 13 describes is a scan that reads
  matched line content over a file grep calls binary; a count of files and a count of lines both
  still answer, so the count's shape is not the protection.
- The same scan reports no `as AdvisoryLockKey`, `<AdvisoryLockKey>` or `is AdvisoryLockKey` outside
  the allocator module.
- Two owners sharing a class number fails at boot naming both, and a satellite-registered owner whose
  class falls outside the satellite band fails at boot naming the row.
- In `pg_locks`, with a fixture session holding Lucid's key in the single-key form: the doctor's
  `rendezvousLock` result is `contended`, not `acquired`. With the fixture released: the triple
  `classid`, `objid`, `objsubid` recorded for the doctor's rendezvous lock equals the triple recorded
  for the fixture, and sol's own minted locks carry the `objsubid` of the two-key space. This is the
  item that turns EGR-07's central assumption into an observation, and it is written as two observations
  because a failed try-lock leaves no row to compare.

## 6. The honesty bound

- **The absence of any byte ceiling is observed** by scanning `safe_fetch.ts`. The claim that Conto's
  package has five buffered call sites, one on a user-supplied `--url`, is taken from the inventory
  and was not re-counted.
- **`isLoopbackUrl`'s absence from every entry point is observed** through `abi-supply.mjs`. The claim
  that the AI bundle's fix therefore does not compile follows from that and was not compiled.
- **The four-member union and the eleven-versus-zero `maxBytes` split are read** from source and from
  the inventory respectively.
- **EGR-01's scan is the weakest mechanism in this document.** A caller can buffer a response it obtained
  from `safeFetch` in a way the scan does not recognise, for instance by passing it through a
  variable across functions. The scan catches the common shape and it is not a boundary. Stated here
  rather than left implied, per `00-foundation.md`'s rule that an honest weak mechanism is usable.
- Nothing here was verified by planting a mutant.
- **Demands 30 and 58 were covered by nothing in this bundle until EGR-05 through EGR-08 were written.**
  `DEMAND-COVERAGE.md` carried both as open rows against a declared ceiling of 29 absent demands, and
  the ceiling comes down by two in the same change that adds these blocks, or the gate is passing on
  a number that no longer describes the bundle.
- **The files and lines for the two loose primitives are inherited from three different sources and
  one of them is a note about what could not be read.** The demand ledger carries
  `schema_check.ts:124`, `:127` and `:133`, and core's two advisory sites. Conto's
  `19-exactness-at-the-boundaries.md` §1.1 carries the grammar's docblock, the AI wrapper's signature
  and the not-host-tunable argument, and its `18-ledger-chain-and-verification.md` carries the
  session-scoped shape of invariant 69's locks. `DEMANDS.md` carries
  `MAX_AI_EXACT_NUMERAL_DIGITS`'s value and line under "what I could not verify", because
  `constants.ts` is reported as binary, so this document states neither. Nothing here was re-measured,
  and none of those paths exists in this repository: they describe the package sol replaces.
- **Sol publishes no money-typed seam today, so EGR-05's brand forces nothing until a consumer adopts
  it.** Grepped this bundle for `decimal`, `amount`, `money` and `ExactNumeral`: outside this document
  the hits are posture prose, and `14-metering.md`'s one money-adjacent contract is in units. EGR-05 is a
  published choke plus a scan, not a type that closes a path sol itself walks, and demand 30's closure
  is closure of the publication ask, not of Conto's typing discipline.
- **A value of type `any` is assignable to `ExactNumeral`.** `const amount: ExactNumeral =
  JSON.parse(body).amount` compiles and the cast scan sees nothing, which matters because the
  unauthenticated webhook body is the path the bound exists for. The brand closes the bare `string`,
  the cast and the second predicate. It does not close `any`.
- **Each scan runs in the repository where it is installed.** "Anywhere in the workspace" in this
  document, as in EGR-01's, names the post-migration workspace and not this tree, which contains no
  source at all. In sol's own repository these scans are boundaries; in a satellite's they are rules
  that bundle adopts, and the AI package's wrapper is a coordinated release rather than a commit sol
  can make.
- **EGR-08's boot overlap assertion is inert today** and EGR-08 says so in its own body. The foreign table has
  one row, it is in the single-key space, and the assertion reads the two-key space. It is carried as
  a floor for a table that will grow. The control in EGR-08 that fires on every call is the pair of
  differently named mints.
- **A satellite's owner allocation is a boot refusal, not a compile error.** Sol's own owners are a
  closed array with a total `Record`, so a missing class does not compile. A satellite cannot extend
  another package's closed array, so it declares its owner and class in its manifest inside a reserved
  band and injectivity is asserted at boot over the union. That is fail-early and it is weaker, and
  the alternative, a row per known satellite in sol's array, would make every new satellite wait for a
  sol release.
- **EGR-07 rests on PostgreSQL's single-key and two-key advisory spaces being disjoint.** That is
  documented behaviour and it is not measured here. The acceptance item that reads `objsubid` is what
  would turn it into an observation, and if it turned out false, EGR-07 degrades to Conto's prefix
  scheme, which over-serializes rather than under-serializes and is therefore a slower system rather
  than a wrong one.
- **`hashtext` is an internal PostgreSQL function with no cross-major compatibility guarantee** and
  nothing in the platform pins it. EGR-07 does not fix that. It confines the consequence to one owner's
  scopes, where before it was shared by every package that took a lock.
- **Two scopes under one owner can still hash alike and over-serialize.** That is unchanged and it is
  a latency event. What is removed is its ability to cross a package boundary.
- **The `ExactNumeral` brand attests the grammar, not a particular digit bound.** A value minted at
  forty digits is assignable where twenty was meant, so a surface with a tighter bound re-mints
  rather than trusting the brand. Said out loud because a brand read as attesting more than it does
  is worse than no brand at all.
- **EGR-06's exemption for `/commands` is a hand-named entry**, and it is the one list left standing in
  this document. It is one row with a stated reason, and the reason is checkable, but a list of one
  is still a list and the next entry added to it will be added by somebody in a hurry.

## 7. Open decisions owned by the user

1. **Does `maxBytes` have a default?** Recommended: no. A default ceiling is a number picked once for
   a caller nobody had in mind, and it is either too small for a legitimate large download or too
   large to be a control. Requiring it costs five edits today. **Amended by the audit of 2026-09-14**
   (`AUDIT-2026-09-14.md`, finding 27): the recommendation stands and the cost does not. Once the
   ceiling is counted in the transport's data loop, `maxBytes` is a required member of every
   `safeFetch` call and not only of the five buffering sites, which is what EGR-01's verdict field
   now says two sections above; the five edits become every call site the crosswalk lists.
2. **Does the ceiling apply to streaming reads too?** Recommended: a separate option with a separate
   name, because a stream's bound is about total bytes over time and the AI package's streaming spine
   already has its own windowing. Conflating them would give one number two meanings.
3. **Does `/secrets` publish the envelope primitives, or do they go to a crypto satellite?** They are
   used by `packages/crypto` and `packages/ai`. Recommended: sol publishes them. They are primitives
   with two consumers, which is the same argument that keeps `WormLedgerWriter` in sol, and moving
   them would make `ai` depend on `crypto` for reasons unrelated to encryption.
4. **Does the advisory renumbering ship dual-locked, or in a maintenance window?** Recommended: dual
   locked for one release, per section 4. A window is simpler and it asks an operator to take an
   outage for a change no user asked for, and the dual lock costs one extra lock acquisition on a
   path that already holds one.
5. **Does sol forbid the single-key advisory form outright?** Recommended: sol MINTS nothing in the
   single-key space, and writes a single-key statement only through `rendezvousLock` over a row in
   `ADVISORY_FOREIGN_KEYS`, plus the `legacy` carrier for the one transition release. The blanket
   form of this rule, "sol writes only the two-key form", reads stronger and is not implementable:
   Lucid's migration lock is a single-key lock, so a rendezvous with it that emitted the two-key form
   would never contend, would always report acquired, and would let reconciliation run beside a
   migration with no observable difference from success. Stated as a rule about minting, the choke
   scan can express it and the foreign table is what an unknown third party's lock is measured
   against.
6. **Does a satellite get an owner in sol's array, or a band it registers into?** Recommended: a
   reserved band with a boot-time injectivity assertion, per EGR-07. The alternative couples every new
   satellite's first lock to a sol release, and this design's whole argument against Conto's
   `ChainNamespace` is that a shared space needs an allocator, not that it needs one gatekeeper.
7. **Does `maxDigits` have a ceiling sol owns?** Recommended: yes, `MAX_EXACT_NUMERAL_DIGITS`, not
   host-tunable, refused rather than clamped. This is the same answer as decision 1 with the sign
   reversed and for the same reason: the caller states the bound because the caller knows the
   surface, and sol states the maximum because sol knows the parser.
8. **Does `/secrets` keep the `enc_v2` envelope, or adopt the framework's `EncryptionManager`?** Asked
   by the audit of 2026-09-14 (`AUDIT-2026-09-14.md`, finding 10). **Decided 2026-09-15**, by the
   orchestrator under the user's delegation and reversible, taking the first branch of the finding's
   recommendation and scheduling the second: the envelope stays, for now, and the decision is reviewed
   on 2027-03-15, a date this pass proposed and the user owns, against the two conditions
   below. Three observed reasons. First, the framework's `decrypt` returns `null` when it cannot
   decrypt (`@boringnode/encryption`, `decrypt<T>(value, purpose?): T | null`, and the framework's
   documentation says it "returns `null` rather than throwing exceptions when decryption fails"),
   while `openV2WithKey` and `decryptStrict` throw on any value that is not their ciphertext. A
   null-returning decrypt on a secret seam is the fail-open shape the old core's
   `no_lenient_decrypt_on_secrets.spec.ts` exists to forbid, and it names the SSO `client_secret` bug
   it came from; adopting the manager puts that shape back on the secret path unless it is wrapped,
   and the wrapper is `openV2WithKey` under another name. Second, `sealV2WithKey(plaintext, dek, keyId)`
   seals under a caller-supplied 32-byte DEK, which is the seam `packages/crypto`'s per-subject field
   encryption is built on (`crypto_service.ts:140` and `:162`, `framed_envelope.ts:7`,
   `encrypted_column.ts:18`); the manager encrypts with the first key of a named driver's configured
   array, and neither its signature nor its documentation offers a per-call key, so replacing the seam
   would mean a driver per DEK, which is a driver per row. Third, the framing
   `enc_v2:<keyId>:<iv>:<tag>:<cipher>` is on disk in two satellites' data, crypto's columns and the AI
   conversation memory that `decryptWithAppKey` re-reads on rotation (`ai_provider.ts:1310`), so a
   format change is a migration in tables sol does not own. What the framework does better is real and
   is recorded so the review has its terms: named drivers with a key array that rotates by
   configuration, `purpose` binding, which is the framework's spelling of `SECRET_CLASS`'s domain
   separation, a deterministic `aessiv` driver for equality over ciphertext, and `chacha20`. The
   review on 2027-03-15 retires the envelope through `04-crosswalk.md`'s XWK-02 shape, a dated
   deprecation and one release in which `openV2WithKey` reads both formats, if both conditions hold:
   the framework's `decrypt` has a strict variant, or its `null` is unreachable from sol's seam without
   a wrapper sol would own anyway; and either the manager accepts a per-call key or `packages/crypto`
   no longer needs one. Until then decision 3 above stands as written and the primitives publish from
   `/secrets`. What this decision does not do: it does not adopt the manager for `readSecret` and
   `writeSecret` alone, because two formats on one seam is the state the review would then have to
   unwind.
