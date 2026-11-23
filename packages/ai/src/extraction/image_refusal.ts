/**
 * The one place an image refusal becomes an HTTP answer, and the one place it is counted.
 *
 * M3 and M4 of `16-images.md`. The refusal value already knows whose mistake it is: `IMAGE_FAULT`
 * decides that at the vocabulary's owner and both minters stamp it, so nothing here classifies
 * anything. What this module does is the one step the gate deliberately cannot do, turn a value
 * into a throw, and it does it once.
 *
 * ## WHY IT IS A MODULE AND NOT A PRIVATE METHOD, which is where this diverges from the document
 *
 * `16-images.md` specifies "one private `#throwImageRefusal(refusal)`" on the extraction
 * controller. Three measurements moved it out, and each is worth more than the literal shape:
 *
 *   - **A private method on one of two controllers cannot be the seam.** The rail has two
 *     consumers, which is the finding the whole document was rebuilt around, and the chat rail
 *     reaches `extraction` and `images` in `AI_MODULE_GRAPH`. A method on the extract controller is
 *     reachable from exactly one of them.
 *   - **M4's scan has to find the emission INSIDE the converter.** A named module-level function is
 *     a location a scan can name; a `#`-private method body is a brace-matching exercise, and the
 *     scan that got it wrong would be the one that reports the emission present.
 *   - **The emission matrix is `Record<AiGuardId, TripRecipe>`**, so M4's guard id needs a recipe
 *     that trips it. Driving the controller for that needs a purpose-built harness, which the
 *     document itself flags as new work; an exported function needs none, and a witness that costs
 *     nothing is a witness that gets written.
 *
 * ## WHY IT IS IN `extraction/` AND NOT IN `images/`
 *
 * Not taste, a ratchet. `AI_MODULE_GRAPH` gives `images` exactly `config` and `runtime`, so an
 * `emitAiGuardEvent` call from there is a new `images -> guards` edge, and a new edge is the answer
 * this manifest exists to refuse: moving the code is the way out and declaring the edge is the bad
 * one. `image_gate.ts`'s own docblock says the same thing from the other side and said it first,
 * that every function there is pure and refusals come back as a value because "a pure module that
 * threw would have to reach the Isthmus bus from inside code that unit specs load bare".
 *
 * ## WHY THE TENANT IS REQUIRED AND NOT OPTIONAL
 *
 * M4's argument for the counter is that an operator has to be able to tell somebody probing with
 * forged IHDRs from a bound set below a real camera, and on a multitenant pod that question is
 * "which tenant". The kernel's emit path bridges the per-tenant metric only for a trip that carries
 * a tenant id, so an optional field would make the attribution a thing each call site remembers.
 * Both of this rail's refusal surfaces know their tenant, so the compiler asks for it.
 */
import AIException from '../runtime/ai_exception.js'
import { emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import { CODE_BY_IMAGE_FAULT, type AIImageRefusal } from '../images/image_gate.js'

/**
 * Throw the answer this refusal already decided, counting the trip on the way out.
 *
 * `at` is a position label, not a reason: the body parser refuses per entry and `images[2]` is the
 * difference between a client fixing one picture and a client guessing. It is the seam's own
 * formatting rather than a prefix each call site builds, because the four sites this replaced
 * formatted the detail four ways and that is the habit underneath the defect.
 *
 * **THE EMISSION IS NOT WRAPPED AND THAT IS NOT AN OVERSIGHT.** `emitAiGuardEvent` is documented
 * never to throw and the kernel's `emit` carries its own `try`, so a second `try` here would be a
 * control over a guarantee the sink already makes, in the one place a stray `catch` could swallow
 * the refusal itself. What M4 asks for, that a metrics bus being down must never turn a refusal
 * into a 500 or into an admission, is held by the sink and by the ORDER: the emit precedes the
 * throw, and the throw is the next statement.
 *
 * **WHAT RIDES IN THE METADATA IS TWO CLOSED VOCABULARIES**, `fault` over three members and
 * `reason` over seventeen, so neither is bounded and neither can be: there is no untrusted string
 * on this path, and `.slice(0, AI_GUARD_METADATA_MAX_CHARS)` over a word the package chose would be
 * a control against its own vocabulary. The detail, which interpolates sizes and media types, is
 * deliberately NOT in the payload.
 *
 * ## M4'S `expectMetadata` IS DECLINED, AND THE REASON WAS MEASURED RATHER THAN ARGUED
 *
 * `16-images.md` asks for an optional `expectMetadata` on the emission matrix's recipe contract,
 * used here to assert the VALUES of `fault` and `reason`, and says its mutant is "emit the wrong
 * fault and `expectMetadata` reddens, where without that addition it stays green". **For a
 * count-only guard that assertion is structurally inert.** `guard_audit.ts`'s `emit` bumps the
 * counters, bridges the per-tenant metric and then returns on
 * `entry.dispatchPolicy === 'count-only'`, BEFORE the metadata is bounded and before a payload
 * exists; the matrix asserts `lengthOf(captured, 0)` for exactly these ids, so there is nothing
 * with values on it to read. Planted and watched on 2026-11-23: hard-coding `fault: 'caller'` here
 * left all 139 cases of `security_ai_guard_emission_matrix.spec.ts` green.
 *
 * So the shared spec contract is left alone and the mutant is caught one layer earlier instead, by
 * `check-ai-image-fault-single-seam.mjs` rule 3, which forbids a literal `fault` anywhere and
 * names the line. That is stronger in two directions: it catches the same edit without running, and
 * it catches it in the two minters as well, where an `expectMetadata` could never have looked. The
 * reason there is nothing left for a value assertion to protect is the design above it: the fault
 * is READ off the refusal, so this site has no fault to choose.
 */
export function throwImageRefusal(options: {
  readonly refusal: AIImageRefusal
  readonly tenantId: string
  readonly at?: string
}): never {
  const { refusal, tenantId, at } = options
  const detail = at === undefined ? refusal.detail : `${at}: ${refusal.detail}`
  emitAiGuardEvent('guard.ai_image_refused', {
    tenantId,
    metadata: { fault: refusal.fault, reason: refusal.reason },
  })
  throw new AIException(CODE_BY_IMAGE_FAULT[refusal.fault], detail)
}
