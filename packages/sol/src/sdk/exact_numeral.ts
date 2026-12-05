/**
 * The platform's one decimal grammar, and the only way to get its verdict is to run it.
 *
 * ## WHY THIS IS IN THE KERNEL AT ALL
 *
 * EGR-05. The grammar shipped inside a satellite, at `packages/ai/src/extraction/schema_check.ts`,
 * on a subpath that package does not publish, so a second consumer could not import it and the only
 * move available to one was a second copy of the regular expression. Two grammars for the same thing
 * in two packages, one character apart, on the path where money enters. The demand also asked for
 * something the shape it had could not give: the digit bound as an ARGUMENT, because the ceiling
 * belongs to the surface that is exposed and the AI's bound is the AI's number rather than a
 * property of decimal notation.
 *
 * ## WHAT THE GRAMMAR REFUSES, AND WHY EACH ONE
 *
 * Deliberately narrower than what `Number()` accepts, and the argument is the satellite's own,
 * carried with the code: an exponent is where precision goes to die and no ledger writes one; a
 * thousands separator is a locale leaking into data; a leading plus and a bare trailing dot are a
 * model improvising; a leading zero is an ambiguity somebody downstream will resolve differently
 * from whoever wrote it. Every one of them is a string a host's decimal library would either reject
 * later or, worse, coerce.
 *
 * ## HOW HONESTLY WEAK THIS IS, which EGR-05 states and this docblock repeats where a reader meets it
 *
 * Three things it forces. A bare `string` is not assignable where {@link ExactNumeral} is required,
 * so a satellite's own regular expression cannot hand its output to a brand-typed parameter. The two
 * textual escapes, a cast and a second type predicate, are a CI failure through
 * `scripts/check-no-exact-numeral-cast.mjs` rather than a review miss. And forgetting to check
 * produces a call that does not compile rather than an amount that does not round trip.
 *
 * Three it does not. A value of type `any` is assignable to the brand with no cast and no scan hit,
 * and `JSON.parse` of a webhook body yields exactly that, which is the shape this control will
 * actually meet. The brand attests the GRAMMAR and not a particular digit bound, so a value minted
 * at forty digits is assignable where twenty was meant and a tighter surface re-mints rather than
 * trusting it. And sol carries no money-typed seam of its own, so nothing here adopts it: the
 * production path that enters the state this brand reads is a consumer choosing to annotate its own
 * boundary with it.
 */

/**
 * The brand's key, declared here and NOT exported, which is what makes this module the only mint.
 *
 * It is a `unique symbol` of its own rather than `Branded<'ExactNumeral'>` from `brands.js`, and
 * that is a decision with one reason: `Branded` is exported, so another module could spell the type
 * as `Branded<'ExactNumeral'>` and cast to it, and `check-no-exact-numeral-cast.mjs` looks for the
 * three spellings that name `ExactNumeral`. A private key leaves a cast naming this type as the only
 * way to reach it from outside, which is exactly the set the scan holds.
 */
declare const EXACT_NUMERAL: unique symbol

/**
 * A string that has been RUN through {@link isExactNumeral} and passed.
 *
 * There is no constructor. The predicate narrows, which is the one legitimate way to obtain this
 * type, and that is what lets the scan beside it carry zero exemptions.
 */
export type ExactNumeral = string & { readonly [EXACT_NUMERAL]: true }

/**
 * The most digits any caller may ask for, and it is not host-tunable.
 *
 * NOT A PRECISION AND NOT A RECOMMENDATION. The ceiling bounds the WORK: this predicate walks the
 * string, and the thing it exists to refuse is a megabyte of digits arriving from an
 * unauthenticated webhook body, which is the path EGR-05 says the bound exists for. So it sits
 * comfortably above every measured need in this workspace, the widest of which is the AI package's
 * forty, and far below anything that costs. A surface that wants a tighter bound passes one, which
 * is what the required argument is for; a surface that wants a wider one is asking for a parse this
 * module will not perform.
 */
export const MAX_EXACT_NUMERAL_DIGITS = 64

/**
 * A canonical decimal numeral: an optional minus, an integer part with no leading zeros, and an
 * optional fractional part.
 *
 * Carried from `packages/ai/src/extraction/schema_check.ts:137` unchanged, which is the point of
 * EGR-05: the same characters, in one place, with the satellite's own function becoming a wrapper
 * over this one in the same change.
 */
const CANONICAL_DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/

/** How many digits a numeral carries, which is the half the regular expression does not bound. */
function digitCount(text: string): number {
  let digits = 0
  for (const char of text) {
    if (char >= '0' && char <= '9') digits += 1
  }
  return digits
}

/**
 * Whether `text` is a canonical decimal numeral of at most `maxDigits` digits.
 *
 * ## A `maxDigits` ABOVE THE CEILING THROWS RATHER THAN CLAMPING
 *
 * EGR-05's fail posture, and the reason is the one this bundle keeps meeting: a clamped parse and an
 * in-bound parse return the same answer for two different reasons, which is one representation
 * serving two facts. A caller asking for a hundred digits has a wrong idea about its own surface,
 * and silently giving it sixty-four would leave that idea in place.
 *
 * ## THE REFUSAL IS THE CALLER'S, WHICH IS WHY THIS RETURNS A BOOLEAN
 *
 * The message belongs to the seam that was crossed: a webhook body, a model's answer and a value
 * read back from a driver each have a different thing to say to a different audience, and a
 * predicate that threw would make this module choose for all three.
 */
export function isExactNumeral(text: string, options: { maxDigits: number }): text is ExactNumeral {
  const { maxDigits } = options
  if (!Number.isInteger(maxDigits) || maxDigits < 1) {
    throw new RangeError(
      `isExactNumeral: maxDigits must be a positive integer, received ${String(maxDigits)}`
    )
  }
  if (maxDigits > MAX_EXACT_NUMERAL_DIGITS) {
    throw new RangeError(
      `isExactNumeral: maxDigits ${maxDigits} is above MAX_EXACT_NUMERAL_DIGITS ` +
        `(${MAX_EXACT_NUMERAL_DIGITS}), which is a ceiling and not a default, so it is refused ` +
        `rather than clamped`
    )
  }
  if (!CANONICAL_DECIMAL.test(text)) return false
  const digits = digitCount(text)
  return digits > 0 && digits <= maxDigits
}
