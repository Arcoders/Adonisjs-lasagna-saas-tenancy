# 16 Images: the smallest rail, and the one nobody had read

Wave 4. Four invariants, six ordering constraints, six confirmed locations: two high and four medium,
none critical. It is the smallest rail in the bundle and the one whose evidence is youngest, and the
second fact matters more than the first.

**This subsystem was read by nobody in the red team's first pass.** `HANDOFF.md` section 1 records the
coverage hole it closed: `compliance` (8 files) and `image-multimodal` (7) had no lens on them at all,
and `gates-and-chain` had two of three. Re-running the three produced **50 further findings, including
one critical**, and everything here descends from that late re-read. The adversarial review of the
repaired design then found what the re-read had also missed, and it was not small: **the image rail has
two consumers and the analysis designed it as though it had one.** The diagnosis survived that review
almost intact. The scope did not, and the invariant that carries the rail was rewritten around a
different carrier because of it. The other twelve rails were read three times before the design pass
began; this one was read once, late, and then corrected hard.

## 1. What already ships

The image path is not unguarded. It is missing one dimension and one consumer.

- **Three byte bounds ship and are enforced**: `maxImageBytes` per image, `maxImageBytesPerRequest`
  across the set with exactly one enforcement site (`image_gate.ts:344`), and `maxImagesPerRequest` on
  the count. `admitVisionRequest` (`image_gate.ts:196`) is the three-declaration admission, and it has
  **two** call sites, `ai_extract_controller.ts:460` and `ai_chat_controller.ts:812`. That count is
  section 4's subject.
- **A floor on geometry ships**, `minImageLongEdgePx`, tested at `image_gate.ts:375`. Control grep:
  `minImageLongEdgePx` returns **9** hits in `packages/ai/src`, so the search works, and every
  maximum-geometry symbol returns **0**.
- **The refusal type deliberately withholds the payload.** `ImagePrepareOutcome` is a discriminated
  union rather than a `PreparedImage` with an optional error, and its docblock (`image_prepare.ts:33-36`)
  says why: so a caller cannot read the bytes of a refusal. M2 is built around that posture, not through
  it.
- **A host cannot remove a built-in signature.** `resolveVisionSettings` concatenates host signatures
  ahead of `BUILTIN_AI_IMAGE_SIGNATURES` (`image_gate.ts:136-140`) and says so beside itself. M2's answer
  to the disarm is that guarantee, used rather than re-derived.
- **The declared-versus-measured comparison already exists**, in the conditional form all three lenses
  asked for, inside `checkPreparedShape` (`conformance.ts:406-437`) reading `readImageDimensions`
  (`image_gate.ts:416`) at `:427`. The problem is which building it is in.
- **The file that needs the fault map already performs the pattern correctly once.**
  `CODE_BY_ABORT: Record<StreamAbortReason, AIErrorCode>` (`ai_extract_controller.ts:1865`, consumed at
  `:952`) carries the argument verbatim at `:1855-1864`: total over the reason union by construction, so
  a new abort reason is a compile error rather than a refusal that quietly reads as somebody else's
  fault. M3 is an application of that, not an insight.
- **`aiMessage()` is already the sole minter of a parts-bearing message**, held by
  `check-ai-invariant-14.mjs`, which reddens on an object literal carrying a `parts:` key outside
  `content_parts.ts`; its anti-inert half is at `:18-20` and its comment stripper `isComment` at `:47-50`.
  M1 rides that scan and M4 reuses the stripper.
- **The bound-and-constant chain ships.** Vision fields route through `VISION_KEYS`
  (`validate_config.ts:748-756`) and `assertBound` (`:960-965`, five call sites at `:815-824`) into the
  single `fail()` choke, with the constants at `constants.ts:1432-1485`. Two new ceilings are four
  constants and two list entries, not a new mechanism.
- **The guard machinery ships whole**: the registry, `dispatchPolicy` documented at
  `ai_guard_registry.ts:52-63` with its `'broadcast'` default at `:926-929`, the `count-only` precedent
  `guard.ai_companion_token_invalid` at `:835`, and the emission matrix keyed `Record<AiGuardId, Recipe>`
  (`security_ai_guard_emission_matrix.spec.ts:139-141`), so a new id is a compile error until it has a
  recipe.
- **The fixtures are tied to the production parser.** `behavior_image_prepare.spec.ts`'s `png()` helper
  (`:17-25`) writes a real IHDR at the offsets `pngDimensions` (`image_gate.ts:432-435`) reads, and the
  spec imports `readImageDimensions` at `:2`. The reviewer ran that file: 16 passed.

## 2. The gap

**Nothing in this package ever asks whether an image is too big.** `admitPreparedImage`
(`image_gate.ts:362-383`) has exactly one geometry test, `longEdge < settings.minImageLongEdgePx` at
`:375`, so `{ width: 1e9, height: 1e9 }` returns `ok` and nothing objects. There is a floor and no ceiling
in either the per-image or the per-request direction, and the price is summed over exactly the dimension
nobody bounded.

**The byte re-total runs after every buffer is already resident.** `admitImageSet` can only execute once
the `for` loop at `ai_extract_controller.ts:1175-1211` has awaited every `prepareImage` and held every
returned buffer, so peak memory is `maxImagesPerRequest x maxImageBytes`, 16 MiB on defaults and 320 MiB
at the ceilings, whatever `maxImageBytesPerRequest` says. The panel's confirmed harm is memory and wire
together, unanimously, and the bound sits downstream of the accumulation it exists to prevent.

**And there are two rails, not one.** `ai_chat_controller.ts:811` is
`const images = requestImageParts(messages)` and `:848` hands that array to `enforceCostGate`.
`requestImageParts` (`content_parts.ts:126-130`) is a pure filter over `AIMessage.parts`, and nothing on
that path calls `admitImageBytes`, `admitImageSet`, `prepareImage` or `admitPreparedImage`: no byte bound,
no signature check, no count bound, no floor, no ceiling. The controller's comment at `:806-810` frames
this as forward compatibility, saying the thing it must never be is a check the next path that assembles
messages forgets to make, which is an invitation to exactly the path that would walk into it.

**The comparison the package needs is in the test building.** `admitReturnedImage`
(`image_prepare.ts:119-163`) reproduces four of `checkPreparedShape`'s checks, bytes present, positive
integer geometry, signature match, declared versus actual media type, and drops precisely the geometry
comparison; production adds the byte bound and the object-shape check the harness has no `settings` for.
Control grep: `readImageDimensions` appears at `image_gate.ts:416` (definition), `image_prepare.ts:29` and
`:73`, and `conformance.ts:20` and `:427`. Two implementations of image admission, and the complete one is
the one production never runs.

**Three states arrive spelled as one.** `image_prepare.ts:96` and `:97` collapse a caller abort into
`preparer_failed`, and `:157` returns `dimensions_missing` from the preparer path, which the controller's
`||` chain at `ai_extract_controller.ts:1186-1192` bills to the caller as a 400 when the fault is the host
seam's. Wrong in both directions is expensive: `image_prepare_failed` is a 503 (`ai_exception.ts:268`)
classified retryable (`:504`), so the collapse tells a suspended tenant to back off and try again while
naming a preparer that was working fine.

**And no image refusal is counted anywhere.** Control grep: `emitAiGuardEvent(` returns **87** hits in
`src` and **0** in `image_gate.ts`, `image_prepare.ts` or the extract image path, while
`ai_exception.ts:500-503` tells the reader a preparer returning junk shows up as a guard nobody can miss
rather than as a fatal code. On this rail that sentence is false.

Three corrections narrow this. **The chat rail is a code path, not a demonstrated exploit**:
`parseChatBody` (`ai_chat_controller.ts:2098-2111`) accepts string content only, so reaching `:811` today
needs a host assembling `AIMessage.parts` itself, and the reviewer established that no admission runs on
the path, explicitly not that a shipped configuration reaches it over HTTP. **A running byte total does
not restore the configured budget either**: the crossing image is fully resident when it is measured, so
peak becomes `maxImageBytesPerRequest + maxImageBytes`, 12 MiB on defaults and 48 MiB at the ceilings, a
large improvement and not the operator's number, which this document states rather than calling the row
fully covered. And **nothing checks the arithmetic's representability**: control grep, `MAX_SAFE_INTEGER`
in `cost_gate.ts` returns **0** hits, and `assertBound` validates each vision field in isolation, so a
host setting both new ceilings at their `MAX_*` can still drive `worstCaseMicros` past
`Number.MAX_SAFE_INTEGER` and into `reserve`. The fourth correction, why the reviewer's own repair to the
chat rail does not close it, is section 4's.

## 3. The invariants

M`n` is D11-I`n` in `analysis/D11-images-final.md`, so M3 is D11-I3 and other documents cross reference by
that id. All four analysis invariants are carried; none was dropped or merged.

### M1. An image becomes a message part, a provider payload or a price only as a value the admission minted

**Statement.** `image_gate.ts` gains a non-exported `declare const ADMITTED_IMAGE: unique symbol` and
`export interface AdmittedImagePart extends AIImagePart { readonly [ADMITTED_IMAGE]: 'admitted' }`. Its
sole constructor is `admitPreparedPart({ image, settings, sofar }): AdmittedPartVerdict`, where
`sofar: readonly AdmittedImagePart[]` is what this request already admitted. One pass checks per-image
bytes against `maxImageBytes`, per-image pixels against a new `settings.maxImagePixels`, the long-edge
floor moved in from `admitPreparedImage`, the dimensions-present arm, the running byte total against
`maxImageBytesPerRequest`, the running pixel total against a new `settings.maxImagePixelsPerRequest`, and
the count against `maxImagesPerRequest`. `admitPreparedImage` and `admitImageSet` are deleted;
`#prepareImages` calls the one function per iteration with the accumulator it already builds.
`AiMessageOptions.parts` (`content_parts.ts:50`) narrows to `readonly (AITextPart | AdmittedImagePart)[]`;
`CostImage` (`cost_gate.ts:68`) is deleted and `CostEstimateInput.images` and `CostGateInput.images` become
`readonly AdmittedImagePart[]`. Separately, `enforceCostGate` refuses a `worstCaseMicros` that is not
`Number.isSafeInteger` before `reserve`, with its own reason.

**Altitude.** One decision: an image is admitted once, on both dimensions, at both levels, and only the
admitted value travels. It replaces four filed patches, those asking for a maximum long edge and those
asking for a re-total after the loop, plus two siblings nobody filed, the per-image pixel bound and the
per-request pixel bound that is the dimension the price is summed over. It sits higher than the filings imply,
because `ai_extract_controller.ts:1207` is not the only place an image part can be born. **The carrier is
the part, so the bound goes on the part**, and the chat rail is reached without being named.

**Mechanism**, from the foundation's catalogue: **a branded type on a non-exported `unique symbol`**, **a
sole constructor**, and **a source scan in `npm run check`**, resting on the shipped
`check-ai-invariant-14.mjs`. Brand and both ceilings live in `image_gate.ts` beside the existing bounds.
Wiring lands at `extract_turns.ts:37-41`, `ai_extract_controller.ts:1204-1210` where the object literal
becomes the constructor's return, `:498` where the `images.map(...)` is deleted, and `cost_gate.ts:68`,
`:82`, `:317`, `:495`. The ceilings are `DEFAULT_*` and `MAX_*` pairs beside `constants.ts:1432-1485`,
added to `VISION_KEYS` and asserted through the existing `assertBound`, which already routes to `fail()`.
The neighbouring `AdmittedImage` (`ai_extract_controller.ts:163`), an upload whose bytes passed
`admitImageBytes` and whose geometry is unknown, is renamed `UploadedImage` in the same change: two types
one letter apart meaning "admitted at the front door" and "admitted for good" is how the next reader
reintroduces this.

**Why the pattern becomes inexpressible.** `parts.push({ kind: 'image', width, height, ... })` at
`ai_extract_controller.ts:1204` does not compile: an object literal is not an `AdmittedImagePart`, there is
no exported symbol to write for the brand key, and the only value of that type comes out of
`admitPreparedPart`. Nor does `aiMessage({ role: 'user', parts })` with an unbranded image part. With
`aiMessage()` the sole minter of a parts-bearing message, an image reaches a provider only through the
admission, on the extract rail, on the chat rail, and on the rail nobody has written yet.

**What is not closed**, three things. In these words: **a brand forces a shape, never a behaviour.** It
forces the part to have come from the admission, and forces neither the arithmetic to be right, nor the
ceiling to be a sensible number, nor anything downstream to re-check. Second, `sofar` is an ordinary array
parameter, so a literal `[]` every iteration defeats the running total; the scan forbids an array literal
there and an aliased `const none: AdmittedImagePart[] = []` defeats the scan, and the branded tally that
would close it is more ceremony than a four-line loop earns. Third, `requestImageParts` narrows through one
named exemption, sound only while `check-ai-invariant-14` holds `aiMessage()` as the sole minter, **so this
guard depends on another guard and says so**: the new scan asserts that rule still exists and reddens if it
is weakened.

**Fail posture.** Fail-closed, before the reservation, where the floor already sits. Past either pixel
bound is `above_max_resolution`; past either total is `request_pixels_exceeded` or `request_bytes_exceeded`.
**Deliberately no downscaling**, because silently shrinking a document scan is how a fluent invention
replaces an answer. Peak resident bytes become `maxImageBytesPerRequest + maxImageBytes` against today's
`maxImagesPerRequest x maxImageBytes`, which is a large improvement and not the configured budget. The
safe-integer refusal closes the overflow arm rather than narrowing it, for every rail and not only the two
with ceilings.

**Mutants.** Delete the per-image pixel clause and `security_image_admission.spec.ts`'s group
`security: geometry is checked before a call is spent` (`:164-190`, three tests today, all floor or
`dimensions_missing`) gains a case where a 182,000 by 182,000 image refuses with `above_max_resolution`.
Delete the running byte clause and a new `security_prepared_set_rebounds_both_dimensions.spec.ts` feeding
four images of `maxImageBytes` each must refuse **at the third, not after the fourth**: the position is what
distinguishes a running total from an end-of-loop one, and `security_image_admission.spec.ts:146-156` pins
that boundary only on ingress lengths and stays green with the defect planted. Delete the running pixel
clause and four images of `maxImagePixels` each must refuse. Restore `parts.push({ kind: 'image', ... })`
and typecheck fails at the push and again at `aiMessage`. Add `brandGeometry()` as a second minter inside
`image_gate.ts` and the scan reddens on the second stamp. Drive `worstCaseMicros` past
`Number.MAX_SAFE_INTEGER` and `resilience_cost_gate_refuses_an_unrepresentable_estimate` asserts a refusal
rather than a `reserve`. **Null mutant:** rename the local `parts` to `assembled` in `extract_turns.ts`,
reflow `admitPreparedPart`'s parameter list, add `// never construct an AdmittedImagePart here` in
`ai_chat_controller.ts`. The scan stays silent on all three, because it strips comments with
`check-ai-invariant-14.mjs`'s stripper and keys on the symbol rather than the words.

**Guard.** New `scripts/check-ai-image-single-admission.mjs` with `--self-test` and four rules:
`ADMITTED_IMAGE` appears in a construction position exactly once in `packages/ai/src/**`; no line names
`AdmittedImagePart` in an `as` or `satisfies` position, which catches the array and `as unknown as` forms
together, with one named exemption for `content_parts.ts`'s narrowing predicate and its soundness argument
beside it; no `admitPreparedPart(` call passes an array literal as `sofar`; and the anti-inert half, that
`admitPreparedPart` is reached and `check-ai-invariant-14.mjs`'s constructor rule still exists.

**Breaking at the published surface, in one shape, deliberately.** `aiMessage` (`index.ts:213`) and
`AiMessageOptions` (`:220`) are exported, so a host minting its own `AIImagePart` and passing it to
`aiMessage` stops compiling, and its route is `admitPreparedPart`, published alongside. `AIImagePart`
(`index.ts:192`) is unchanged and a host that only reads parts is unaffected, a branded part being
assignable to it; `AIImageRejectReason` (`index.ts:80`) stays open, so the three new members are source
compatible; both config fields are optional. A new public export historically trips five guards at once
here, and that cost is real. `03-public-surface.md` counts exactly one deliberate break and this is a second
movement of published text, so section 8 leaves the reconciliation with the user.

### M2. The declared-versus-measured comparison has one implementation, answers a three-member domain, and cannot be disarmed by a host signature

**Statement.** `image_gate.ts` exports
`compareDeclaredGeometry({ bytes, declared, signatures }): 'match' | 'mismatch' | 'unmeasurable'`. It
resolves the media type by signature, measures with `readImageDimensions`, and when that answers null
measures again against `BUILTIN_AI_IMAGE_SIGNATURES` alone before giving up. `admitReturnedImage` calls it
between the signature check (`image_prepare.ts:139-152`) and the geometry-presence check (`:154-161`) and
refuses `'mismatch'` with `preparer_geometry_mismatch`. `checkPreparedShape` (`conformance.ts:406-437`)
calls the same function with the built-in table and stops re-implementing the comparison.
`readImageDimensions` becomes callable only from `image_gate.ts` and `image_prepare.ts`.

**Altitude.** One location, and it is where the repo proves it knows the answer and keeps it in the wrong
building. Not "write a new check": there are two implementations of image admission and the complete one is
the one production never runs. The three-member return is not decoration, the domain being genuinely
three-valued, and per the foundation's first trap **widening a boolean into a truthy union forces nothing
here**, which is why the function never returns a boolean to be widened.

**Mechanism**, from the catalogue: **a source scan in `npm run check`**, plus a contract change. The scan
gains a rule that `readImageDimensions` may be called only from `image_gate.ts` and `image_prepare.ts`,
which today reports exactly the one call pair that must move. **The "it stays one implementation" half is an
honest weak mechanism, in those words.**

**Why the pattern becomes inexpressible.** It does not, and the design says so. What changed is that the
replacement argument now holds, and it buys three things a review note does not: a second implementation
becomes a red build, which is the drift that produced the defect; the harness and production share one
verdict function by construction, so `behavior_image_preparer_conformance.spec.ts:103`, green today and
about the harness, becomes a test of the shared comparator; and the built-in fallback removes the
config-level disarm, so the fail posture is true rather than aspirational.

**What is not closed.** Nothing in TypeScript stops a future author deleting the comparison from
`admitReturnedImage` again; the scan sees a call site, not a missing call, and the defence against deletion
is one behavioural mutant. On the other side a format genuinely outside the built-in table stays
unmeasurable, which is a real format nobody can measure rather than a config trick, and it is bounded by
M1's ceilings and not by this invariant.

**Fail posture.** Fail-closed conditionally. `'unmeasurable'` leaves the declaration standing, so a host
that registered a signature for a format outside the built-in table still gets its AVIF accepted. This is
defence in depth against a **buggy or hostile** preparer, and the hostile half is now reachable: host
signatures are consulted first (`image_gate.ts:136-140`), so a host could register
`{ mediaType: 'image/x-anything', match: [{ offset: 0, hex: '89504e470d0a1a0a' }] }` over the PNG magic to
make every PNG measure null, and the built-in second pass refuses to be disarmed by it. The refusal is
attributed to the host seam under M3, never to the caller, because a client cannot influence a declared
geometry.

**Mutants.** Delete the comparison from `admitReturnedImage` and `behavior_image_prepare.spec.ts` gains a
preparer returning `png(512, 384)` while declaring 100,000 by 100,000, which must refuse with
`preparer_geometry_mismatch`. Its neighbour at `:184-199`, titled so that a well-behaved preparer wins over
the header, declares 512 by 384 against a 512 by 384 fixture, so it is structurally incapable of exhibiting
this defect while its title asserts the trust that is the bug; it must keep passing while the new case goes
red. Then the disarm mutant the first design had no answer to: register the PNG-magic signature above and
repeat the case, and the refusal must still fire. Add a `readImageDimensions` call to a third module and the
scan reddens. **Null mutant:** rename `measured` to `header` inside the comparator, reflow
`checkPreparedShape`'s problem string, name `readImageDimensions` in a comment in `ai_chat_controller.ts`.
None may flag.

**Guard.** The call-site rule, plus `behavior_image_preparer_conformance.spec.ts:103` re-pointed at the
shared comparator.

**Additive.** `PreparedImage` (`types/image_preparer.ts:48-54`) is published and unchanged; what changes is
what the package does when a host violates a contract the type's own docblock states, that dimensions are
required (`:47`). A conforming preparer sees no difference, and the harness verdict is unchanged because for
the harness the signature table is the built-in table and the second pass is a no-op.
`compareDeclaredGeometry` stays package internal unless the conformance surface re-exports it.

### M3. The image rail's refusal codes are a closed set, and fault is a property of the refusal value rather than a decision at the throw site

**Statement.** `image_gate.ts` gains `AI_IMAGE_REJECT_CODES` as a closed `as const` array, the twelve
members it owns today plus `request_aborted`, `above_max_resolution`, `request_pixels_exceeded`,
`preparer_geometry_mismatch` and `preparer_declared_no_dimensions`, with
`type AIImageRejectCode = (typeof AI_IMAGE_REJECT_CODES)[number]`. The published `AIImageRejectReason` stays
`AIImageRejectCode | (string & {})`, verbatim; `AIImageAdmission.reason` and `ImagePrepareOutcome.reason`
narrow to the closed code. Beside the vocabulary live `IMAGE_FAULT: Record<AIImageRejectCode, ImageFault>`
with `ImageFault = 'caller' | 'host_seam' | 'indeterminate'` and
`CODE_BY_IMAGE_FAULT: Record<ImageFault, AIErrorCode>`. `reject()` (`image_gate.ts:389`) and `refuse()`
(`image_prepare.ts:175`) stamp `fault: IMAGE_FAULT[reason]` into the refusal value, **so a refusal cannot
exist without a fault**. The controller gets one private `#throwImageRefusal(refusal)`, and the `||` chain
at `ai_extract_controller.ts:1186-1192` plus the hard-coded codes at `:1172`, `:1201` and `:1982` all become
calls to it.

**Altitude.** Three locations filed as four claims, split by the cross-correlation pass into two bug classes,
an abort collapse and a wrong attribution, which is why a per-claim fix produces two patches to the same six
lines. Both are one decision: **fault attribution was written as an inline disjunction at the consumer
instead of as a property of the vocabulary at its owner**, short by one member in one direction
(`dimensions_missing`, reachable only from the host preparer) and over-broad by one in the other
(`preparer_failed` absorbing a liveness revocation). The claim is downgraded from an insight to an
application, because `CODE_BY_ABORT` already performs it correctly in the same file, and the application
lands **at the owner**: both maps live in `image_gate.ts` beside the vocabulary, not 674 lines away in the
controller.

**Mechanism**, from the catalogue: **`Record<(typeof CLOSED_ARRAY)[number], V>` totality**, plus a contract
change, plus a count scan and a `Record`-keyed behavioural matrix. `dimensions_missing` splits by origin,
the upload path keeping it mapped to `caller` while `admitReturnedImage` (`image_prepare.ts:157`) emits a
new `preparer_declared_no_dimensions` mapped to `host_seam`. The abort arm at `image_prepare.ts:96-98`
returns `request_aborted` mapped to `indeterminate`, fed by the `HostCallFailure` cause D3-I2 lands in
`06-extraction.md`, of whose nine named consumers `image_prepare.ts:84-99` is one, so no second abort
classifier is built here. `CODE_BY_IMAGE_FAULT` maps `caller` to `invalid_request`, `host_seam` to
`image_prepare_failed`, and `indeterminate` to `tenant_scope_mismatch`, D3-I2's answer, matching
`CODE_BY_ABORT.tenant_suspended` (`ai_extract_controller.ts:1868`), so the two domains give one answer.

**Why the pattern becomes inexpressible.** Forward it is a real compile error: a member added to
`AI_IMAGE_REJECT_CODES` with no `IMAGE_FAULT` entry does not typecheck, and **the key is the closed
`as const` twin and never the published open union**, the foundation's second trap answered in one line.
Backward it is a compile error **only because the internal `reason` fields are narrowed**; both types are
package internal, control grep returning **0** hits for `AIImageAdmission` and `ImagePrepareOutcome` in
`index.ts` against `AIImageRejectReason` at `index.ts:80`, so the narrowing is free. There is no `switch`
and no `default:` arm anywhere in this mechanism, because a `default:` absorbs the member it exists to
catch.

**What is not closed.** In these words: **the totality over the vocabulary is a compile error; the totality
over the throw sites is not.** Every refusal carries a fault, and nothing stops a future author writing
`new AIException('invalid_request', refusal.detail)` by hand next to `#throwImageRefusal`. That half rests
on a refactor plus two weaker instruments, a count scan on one literal and a behavioural matrix over the
five refusal paths, and the `'invalid_request'` half cannot be counted at all, that literal being used
legitimately throughout the controller.

**Fail posture.** Fail-closed on the request, unchanged, every one of these already refusing.
**Fail-honest on the attribution**, which is the change. `indeterminate` must not map to
`image_prepare_failed`, because that code is a 503 (`ai_exception.ts:268`) classified retryable (`:504`), so
today a tenant suspended mid-prepare is told to back off and try again while a preparer that was working
fine is named in the audit row.

**Mutants.** Map `request_aborted` back to `host_seam` and `behavior_image_prepare.spec.ts:229-246` must be
**rewritten first and then go red**: as written it asserts `reason === 'preparer_failed'`, the same
assertion as the throwing-preparer test at `:216`, so it does not merely fail to catch the bug, it pins it,
and a careless author will fix it back. The rewrite asserts `reason === 'request_aborted'` and that
`IMAGE_FAULT['request_aborted']` is `'indeterminate'`. Rename `preparer_declared_no_dimensions` back to
`dimensions_missing` and a new `behavior_image_fault_attribution.spec.ts`, driving all five refusal paths
through the controller against a `Record<AIImageRejectCode, { status: number; fault: ImageFault }>`,
reddens: a preparer omitting width and height must yield 503 and not 400, where
`behavior_image_prepare.spec.ts:298-307` asserts the reason today and never the classification. Delete one
key from `IMAGE_FAULT` and `npm run gate -- ai` fails to typecheck. Restore a hard-coded throw at `:1172`
and the count scan reddens on the `'image_prepare_failed'` file count while the matrix's `admitImageSet`
case reddens on the status. **Null mutant:** reorder `AI_IMAGE_REJECT_CODES`, rename
`#throwImageRefusal`'s parameter, put `'image_prepare_failed'` in a comment in `ai_chat_controller.ts`.
Neither the typecheck, the count scan nor the matrix may react.

**Guard.** The compiler for the vocabulary totality; `scripts/check-ai-image-fault-single-seam.mjs`,
asserting `'image_prepare_failed'` appears in exactly one `packages/ai/src` file, where today it appears in
`ai_extract_controller.ts` and `ai_exception.ts`, so the count moves from 2 to 1 and the scan has a real
before and after; and the behavioural matrix, the only instrument covering the `'invalid_request'` half.
Plus `ai_error_codes_documented` picking up the new code, and `docs/reference/exceptions.md:118`, which
today tells the reader `image_prepare_failed` means the host's preparer failed, hung past its deadline, or
handed back something that is not the image it promised, becoming true rather than aspirational.

**Additive** at the published surface. `AIImageRejectReason` keeps its open shape verbatim, and a host
switching on `'dimensions_missing'` from the preparer path now reaches its `default`, the documented
contract of an open union. **Related prose must be deleted in the same change**, because a promise with no
mechanism is an intention: `types/image_preparer.ts:41-43` and `gateway/host_deadline.ts:56-58` both say the
signal fires on client disconnect, false on this path since `gate_chain.ts:324` seeds the parent from the
liveness handle and `TenantLivenessWatcher` aborts only on `TenantSuspended` and `TenantDeleted`
(`services/tenant_liveness_watcher.ts:19`); and the copy-pasted comment at `image_prepare.ts:93-95`
describes the fix rather than the code, and can finally be true.

### M4. No image is refused silently, and the refusal is a registered count-only guard emitted at the one conversion seam

**Statement.** `AI_GUARD_REGISTRY` gains `guard.ai_image_refused` with `dispatchPolicy: 'count-only'`, and
`emitAiGuardEvent('guard.ai_image_refused', { fault, reason })` is called inside `#throwImageRefusal`, the
single converter M3 creates, best-effort, before the throw. `AI_NO_SILENT_GUARD_ALLOWLIST`'s entry for
`src/gateway/ai_extract_controller.ts` (`no_silent_ai_guard_allowlist.ts:23-25`) has its image sentence
**deleted** and is re-narrowed to the `failed_preflight` relay it was really written for. Counter names are
named constants beside `src/isthmus/ai_metric_counters.ts`.

**Altitude.** It closes no location by itself and is the precondition for two. M1's three refusals are new
400s on a rail with no counter at all, so a ceiling shipped without this is a ceiling nobody can tune: an
operator cannot distinguish somebody probing with forged IHDRs from a bound set below a real camera. It also
discharges the promise the package already makes its reader at `ai_exception.ts:500-503`.

**Mechanism**, from the catalogue: **a source scan in `npm run check`**, plus the repo's guard act, four
steps and now five with the mutant. The registry literal carries `pillar: 'guard'`,
`bugClass: 'untrusted-input'`, `failMode: 'closed'`, `phase: 'runtime'`, `severity: 'warn'`,
`dispatchPolicy: 'count-only'`, a non-empty `evidence`, `reviewed` and `nextReview`, and
`guardFile: 'src/gateway/ai_extract_controller.ts'`. The recipe goes in the emission matrix, which is
`Record<AiGuardId, Recipe>`, so a new id is a compile error until it has one. Two additions the review
forced, neither one clause: the recipe contract gains an optional `expectMetadata` and this row uses it to
assert the **values** of `fault` and `reason`, where the matrix today asserts `id`, `severity`, `event`,
`pillar` and a 64-character metadata bound (`:1443-1466`) and never the values; and driving the extract
controller needs a purpose-built harness, as the only comparable precedent does (`companionHarness()`, four
recipes at `:1230-1310`). That is new harness work and a change to a shared spec contract, stated rather
than implied.

**Why the pattern becomes inexpressible.** It does not, and the first design's claim that
`no_silent_ai_guard` holds it was **empty for this file**: `no_silent_ai_guard.spec.ts:58` is
`if (ALLOWED_FILES.has(rel)) continue` and this controller is allowlisted, its written reason recording the
opposite design decision in as many words, that the image gate verdicts arrive as `invalid_request` from a
rail with no guard of its own by design. **Honest weak mechanism.** What the repair buys is that removing
the entry re-arms the first group for the file and the registry-contract test asserts the `guardFile` emits
its own id.

**What is not closed, and the review is right on both halves.** That contract test
(`no_silent_ai_guard.spec.ts:128-139`) is `assert.include(src, "emitAiGuardEvent('<id>'")`, a raw string
search with no comment filter, so **commenting the call out keeps it green**. And the first group's clause
is `REGISTERED_FILES.has(rel) && src.includes('emitAiGuardEvent(')`, file level, so one emit anywhere in a
2,000-line controller satisfies every refusal site in it. The new scan closes both **for this id only**, by
stripping comments before searching and requiring the emit inside `#throwImageRefusal`, and closes neither
for the other 50 registry ids: a repo-wide inert-guard finding surfaced by this rail and recorded in section
7 rather than fixed here.

**Fail posture.** Fail-open on the telemetry, fail-closed on the request. The emission is best-effort and
wrapped: a metrics bus that is down must never turn a refusal into a 500 or, worse, into an admission.
`count-only` is deliberate and its reason goes in `evidence`: M1 creates three caller-reachable 400s on an
authenticated route, and the dispatch budget is shared per severity across the whole satellite
(`ai_guard_registry.ts:52-63`), so the default `'broadcast'` (`:926-929`) would hand any tenant user a volume
knob on the `warn` window for every tenant on the pod. The trip is still counted and still bridged to the
per-tenant metric, so the alert is on the counter, and the route's rate limiter keeps the counter a signal.

**Mutants.** Delete the `emitAiGuardEvent` call and the matrix row and `no_silent_ai_guard.spec.ts:128-139`
both redden. **Comment the call out** instead and `no_silent_ai_guard` stays green, which is the point,
while the new scan reddens because it strips comments first: that is the mutant proving the scan is
load-bearing rather than decorative. Emit the wrong fault, `'caller'` for a
`preparer_declared_no_dimensions`, and `expectMetadata` reddens, where without that addition it stays green.
Restore the allowlist's image sentence and the scan reddens on an entry claiming a rail has no guard for a
file that now has one. **Null mutant:** reorder the registry literal's fields, reflow the `evidence.ref`
string, add a second unrelated `emitAiGuardEvent` to the same controller. None may flag.

**Guard.** `scripts/check-ai-image-guard-emits.mjs` with `--self-test`, folded into
`check-ai-image-fault-single-seam.mjs` if it stays small, plus `no_silent_ai_guard`, the emission matrix and
`ai_runbook_covers_guards`, all of which already exist and already gate. **Additive**: one registry id, one
counter, one allowlist entry narrowed, no type moved.

## 4. What the adversarial review changed

This is the third draft, and the review that produced it had a default verdict of refute. Four corrections
earn the space: three are the bundle's discipline catching the bundle, and the fourth is a mechanism that
did not compile.

**A false control grep hid an entire consumer, and the design was built on it.** The first draft's "already
ships" row for `admitVisionRequest` reported the grep as definition plus one consumer. The tree has two,
`ai_extract_controller.ts:460` and `ai_chat_controller.ts:812`, and the second is the unadmitted chat rail.
That wrong row was the evidence used to conclude the rail had one consumer, so the invariant branded the
cost gate's input, which reaches the rail that was seen and not the rail that was not. **This is the same
miscount class `00-foundation.md` section 3c corrects in the previous bundle's ledger, and here it did
design damage rather than cosmetic damage.**

**And the reviewer's own repair did not close it either.** The review proposed making `CostGateInput.images`
non-optional so the compile error could not be discharged by deleting the property. But `images: []` is
assignable to any readonly array, so the discharge becomes an empty literal rather than a deleted line, and
requiring the field forces exactly that literal onto four text-only callers, making it the house idiom
before anyone reaches an image. **The repair was to move the brand off the consumer and onto the carrier**:
the thing that travels is an image part, so the brand hangs off `aiMessage()`, the constructor the package
already made sole and already scans, and it reaches the chat rail and the next rail without either being
named. Nothing at `ai_chat_controller.ts:848` has to change and nothing can be deleted to escape.

**A mechanism stated as "a compile error in both directions" did not typecheck in one of them.** The first
draft indexed `IMAGE_FAULT[prepared.reason]` where `prepared.reason` is the **open** union, because
`ImagePrepareOutcome` declares it that way at `image_prepare.ts:49` and the invariant promised the published
type stayed verbatim. Indexing a closed `Record` with an open-union-widened string is an error, not a
lookup, and typing the local `reject` and `refuse` parameters constrains emission and constrains nothing
about the field a consumer reads. Narrowing the two internal `reason` fields makes the claim true, is free
because both types are package internal, and is now written into the mechanism rather than assumed by it.

**A rewrite that would have silently disarmed three shipped conformance checks was deleted rather than
reworded.** The first draft had the harness call `prepareImage`, on the argument that afterwards there would
be exactly one place the comparison could live. It cannot: `checkAbortHonored` (`conformance.ts:478-497`)
hands an already-aborted signal and would become structurally unable to fail, the outer catch answering a
refusal whether or not the preparer honored it; `checkMetadataStripped` (`:448`) and the EXIF-orientation
check (`:368-374`) need the returned `PreparedImage`, which `ImagePrepareOutcome` deliberately withholds on
refusal; and `prepareImage` needs `VisionSettings` the harness does not have. **A multi-problem report and a
first-refusal gate are not interchangeable**, and the replacement removes more duplication than the rewrite
would have: one exported pure comparator both callers use, with the signature table as a parameter.

A fourth correction reordered the fix order, section 5's third row. The first draft put the counter before
the vocabulary, and its own emission-site specification defeated its argument: the emission sat at the
`prepareImage` refusal while M1's refusals throw elsewhere, so the counter would have counted one refusal
family out of four and been believed.

## 5. Fix order

Six constraints, two crossing rails, generated into `FIXORDER.md`. The wave placement is
`19-execution.md`'s wave 4, and the first row is that wave's own internal rule applied to this rail.

| Must land first | Before | Why the obvious order is worse |
|---|---|---|
| **The tool rail's ledger arm, T5 in `07-tools-hitl.md`** | **M3's `request_aborted` vocabulary addition** | The eight-defect abort collapse spans `tool_executor`, `image_gate`, `image_prepare`, `reference_gate` and `structured_output`, and **only the tool-executor arm has a mutation behind it**. This rail's arm is a vocabulary addition. Doing the cheap ones first closes a cluster on paper while the arm that writes a definite failure verdict about an in-flight mutation is still writing it. `19-execution.md` states the same rule for the wave. |
| **D3-I2, X2 in `06-extraction.md`** | **M3's abort arm** | M3 maps a cause to a fault; it does not produce the cause. `image_prepare.ts:84-99` is one of X2's nine named consumers, and mapping `caller_aborted` to `tenant_scope_mismatch` is D3's decision, which closes an open decision here rather than inventing a second answer. Carried from the review: X2's own inexpressibility claim was refuted and it now rests on a rename plus a scan, so this dependency is on a mechanism that changed shape. If it slips, M3 lands with a `HostCallFailure`-shaped local discrimination in `image_prepare.ts` only, deleted when X2 arrives, never a fifth copy of the hand-rolled catch prologue that already exists four times. |
| **M3, the closed vocabulary and the single conversion seam** | **M4, the emission, and M1, the three new refusal codes** | M4's whole claim is one emission site, and emitting from the `||` chain gives four sites today (`:1172`, `:1191`, `:1201`, `:1982`) and a fifth the day someone adds a reason, the shape that produced the misattribution in the first place. And M1 introduces three new codes: born onto the open union with fault still decided per site, two would be billed to the caller by the chain's omission, the same defect happening again during the fix for the other one. **This row reverses the first design's order.** |
| **M4, `guard.ai_image_refused`** | **M1, the pixel ceilings** | The obvious order ships the security fix first, but M1 introduces three brand-new 400s on a rail with zero telemetry, so the first deployment cannot tell a forged-header probe from a bound set below a real camera. Ship the counter, watch the rate at an effectively infinite bound, then bring the bound onto observed traffic. |
| **M1, a ceiling at the admission both paths funnel through** | **M2, re-measuring the preparer's declared geometry** | Stated by the cluster: the geometry-verification fix in isolation does not close the unbounded-geometry defects, because `readImageDimensions` reads the same forgeable header the no-preparer path already trusts. Landing M2 first produces a rail that now verifies geometry and is still unbounded on the no-preparer path, and the verification reads, in a changelog and in a review, as though the geometry problem is closed. That retires the finding without retiring the defect. |
| **M1's published-surface change**, `aiMessage` narrowed and `admitPreparedPart` exported | The api-extractor golden refresh and the docs rows | A new public surface trips five guards at once here, and `api-extractor run --local` must run in the same change or CI fails on a golden that no longer matches. Refreshing the golden first would approve a surface the code has not shipped. (Inferred from the repo's history, not a panel finding.) |

## 6. Acceptance

- **Red first**, one case:
  `admitPreparedPart({ image: { width: 182_000, height: 182_000, ... }, settings, sofar: [] })` refuses with
  `above_max_resolution`. Today the equivalent geometry returns `ok` and nothing objects.
- `security_prepared_set_rebounds_both_dimensions.spec.ts` refuses at the **third** image of four, not after
  the fourth. The position is the assertion.
- `parts.push({ kind: 'image', ... })` fails `npm run gate -- ai` at the push and at `aiMessage`, and a
  second minter inside `image_gate.ts` reddens `check-ai-image-single-admission.mjs`.
- A preparer returning a 512 by 384 PNG while declaring 100,000 by 100,000 refuses with
  `preparer_geometry_mismatch`, **and still refuses with a host PNG-magic signature registered**.
  `behavior_image_prepare.spec.ts:184-199` stays green throughout: it is this wave's regression guard, not
  incidental.
- `behavior_image_prepare.spec.ts:229-246` is rewritten **in its own announced commit** before it can go
  red, because as written it pins the defect with the same assertion as `:216`. `19-execution.md` section 5
  is where that rule lives.
- A preparer omitting width and height yields 503 and not 400, driven through
  `behavior_image_fault_attribution.spec.ts`, whose case table is keyed on the closed code array so an added
  code with no driven case is a compile error in the spec.
- Deleting a key from `IMAGE_FAULT` fails typecheck, and `'image_prepare_failed'` appears in exactly one
  `packages/ai/src` file.
- Commenting out the guard emission keeps `no_silent_ai_guard` green and reddens
  `check-ai-image-guard-emits.mjs`. Both halves are the acceptance, the first being what the second exists
  to cover.
- The new scans are registered in `scripts/check.mjs`, each with its positive mutant red and its null mutant
  silent, and the api-extractor golden is refreshed in the same change as the surface move.
- Six locations closed, and `COVERAGE.md` still reads 183 of 183.

## 7. Honesty bound

**This rail's coverage is younger than the rest of the corpus and should be read that way.** Its seven files
had no lens on them until the coverage hole was re-run, and the design that came out of that re-read was
then found to have missed a second consumer entirely. Two of its four invariants were substantially
rewritten by the review rather than refined by it. Nothing here is less verified than the other rails; there
has simply been less time looking at it.

**A brand forces a shape, never a behaviour.** M1's mechanism is three parts and only the first is a type
error: the brand forces provenance, the sole constructor forces where the value is minted, and the scan
stops a second stamp or a cast. None forces the ceiling to be a sensible number, and only M4's counter tells
anybody. **M2 is an honest weak mechanism in those words**: nothing stops a future author deleting the
comparison again, what holds it is the removal of the second implementation plus a call-site scan plus a
re-pointed green spec, and its built-in-table fallback rests on a reading of `resolveVisionSettings`
(`image_gate.ts:136-140`) with no host-signature configuration tested. **M3's totality is over the
vocabulary and not over the throw sites**, and **M4's scan closes the commented-out-emit hole for one guard
id out of 51.**

Five rows stay open as known-uncaught, each with what would close them:

- **`images: []` passed to `enforceCostGate` on a rail that carries images.** M1 makes the consequence
  smaller, an admitted image priced at zero rather than an unadmitted image sent, not absent. Closing it
  needs the price's image term derived from the assembled turns rather than from a parallel argument, which
  is blocked by `cost_gate.ts:63-66`'s deliberate rule that the estimator must never reach the bytes, and by
  the extract rail pricing before its turns are built.
- **An aliased empty array in the `sofar` position**, which restarts the running total silently. A branded
  tally threaded verdict to verdict would close it, and is more ceremony than a four-line loop earns.
- **A forged header inside a plausible ceiling.** Nothing in the package decodes an image and nothing should:
  there is no native dependency, and a hand-rolled decoder over untrusted bytes is a worse defect than the
  one it closes. The bound makes the error bounded, not zero. A real decoder in the host's `ImagePreparer` is
  the documented recommendation already (`image_prepare.ts:54-61`), and M2's rail then holds it to its
  declaration.
- **Every other refusal in `ai_extract_controller.ts` that emits no guard**, and **a commented-out emit for
  any of the other 50 registered ids.** The second is a repo-wide inert-guard finding surfaced by this rail:
  adding the comment strip to `no_silent_ai_guard.spec.ts:128-139` is a one-file change touching all 51 ids
  at once, it needs its own re-gate, and if any rail owns it, it is `12-conformance-and-guards.md` rather
  than this one.
- **The whole image rail outside the unit tier.** Control grep: `images` in
  `examples/api/tests/@integration/e2e/` matches only `boot_misconfig.spec.ts`. Every guard here is a unit
  spec plus a scan, and M3's mutant plants a wrong HTTP code, so an e2e case posting an oversized-geometry
  image and a mis-declaring preparer, asserting 400 and 503, is the cheap thing that would make the
  behavioural matrix a test of the response rather than of the mapping.

**On image cost, this rail inherits a blind spot rather than creating one.** `04-carrier.md` excludes `parts`
from the re-sent turn's character meter, pinned to invariant I14, because `content` is the textual projection
of `parts` and an image contributes no priced text deliberately. Nothing here changes that: the image price
is a separate geometry term through `enforceCostGate`, and M1 bounds the geometry rather than re-pricing the
text. **If the exclusion becomes wrong, it becomes wrong for I14 first**, and `04-carrier.md` is where it
would be reopened.

Two claims would most benefit from a compiler and neither was run: that narrowing `AiMessageOptions.parts`
produces the error at `ai_extract_controller.ts:1204` rather than somewhere upstream in the array's
inference, and that `extract_turns.ts:37-41`'s local narrows cleanly rather than needing annotation churn.
`06-extraction.md` earned its strongest claim by running `tsc` on a two-line probe; this one deserves the
same before it is executed.

And the bound that binds the whole bundle applies here without exception. **Every claim in this document
that a guard goes red, that a spec stays green, or that a mutant is caught was read from spec source during
the design pass. Not one was verified by planting the mutant and watching the run.** Converting those
readings into observations is work item one of `18-verification.md`, and until that is done the mechanism
half of this rail is a set of hypotheses with file and line numbers attached.

## 8. Open decisions owned by the user

1. **The number.** `DEFAULT_AI_MAX_IMAGE_PIXELS` is the one decision that cannot be made from the code and
   the one that can break a working deployment: a 108 MP phone image is roughly 1.1e8 pixels. Recommended:
   ship M4's counter one release ahead at an effectively infinite bound and choose the default off the
   observed p99. Picking a number now is the hardwiring the house rules forbid, dressed as caution.
2. **The second published-surface movement.** `03-public-surface.md` counts exactly one deliberate break, the
   two refusal unions opened outward, and M1 is a second movement: `aiMessage` narrowed and
   `admitPreparedPart` newly exported. Recommended: take it in the same minor with `api-extractor run
   --local` in that change, and treat the reconciliation as the user's, exactly as `05-egress.md` does for
   its own second movement. The additive alternative, leaving `AiMessageOptions.parts` wide and holding the
   admission with a scan alone, gives up the compile error that is the whole mechanism.
3. **Reversing a reviewed decision.** `AI_NO_SILENT_GUARD_ALLOWLIST`'s entry for the extract controller is
   somebody's written, reviewed judgement that the image verdicts have no guard by design. M4 reverses it.
   Recommended: take the reversal, argued on the record here rather than merged as a mechanical consequence,
   and review it as a reversal.
4. **400 versus 413 for a ceiling refusal.** Recommended: 400, unchanged. A new code is a docs row, a
   documented-code spec and a golden movement for a marginal gain in precision.
5. **Whether the repo-wide comment-strip fix to `no_silent_ai_guard.spec.ts` is taken in this wave.**
   Recommended: not here. It touches all 51 guard ids and needs its own re-gate, and this rail's own scan
   already covers the id it introduces.
