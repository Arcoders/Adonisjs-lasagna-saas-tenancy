/**
 * The one place an image refusal becomes an HTTP answer.
 *
 * M3 of `16-images.md`. The refusal value already knows whose mistake it is: `IMAGE_FAULT` decides
 * that at the vocabulary's owner and both minters stamp it, so nothing here classifies anything.
 * What this module does is the one step the gate deliberately cannot do, turn a value into a
 * throw, and it does it once.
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
 */
import AIException from '../runtime/ai_exception.js'
import { CODE_BY_IMAGE_FAULT, type AIImageRefusal } from '../images/image_gate.js'

/**
 * Throw the answer this refusal already decided, optionally naming where it came from.
 *
 * `at` is a position label, not a reason: the body parser refuses per entry and `images[2]` is the
 * difference between a client fixing one picture and a client guessing. It is the seam's own
 * formatting rather than a prefix each call site builds, because the four sites this replaced
 * formatted the detail four ways and that is the habit underneath the defect.
 */
export function throwImageRefusal(refusal: AIImageRefusal, at?: string): never {
  const detail = at === undefined ? refusal.detail : `${at}: ${refusal.detail}`
  throw new AIException(CODE_BY_IMAGE_FAULT[refusal.fault], detail)
}
