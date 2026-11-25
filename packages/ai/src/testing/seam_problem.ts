/**
 * The carrier every conformance problem has to be, and the fold every seam outcome goes through.
 *
 * K1 and K2 (D12-I1, D12-I2) of `design/ai-rebuild/12-conformance-and-guards.md`. The governing
 * sentence of that rail is one line: **every behavioural checker imports the production admission
 * gate**, because a conformance checker that does not call the production rule is not a contract,
 * it is a second opinion. Under its eleven filed locations was one habit: the package wrote each
 * admission rule twice and the harness held the weaker copy.
 *
 * ## WHY A CARRIER AND NOT A NAME RULE
 *
 * The first draft of K1 forbade `conformance.ts` to declare a local matching
 * `(check|admit)[A-Za-z]*(Shape|Return|Page|Prepared)`, and the adversarial review defeated it
 * three ways in one line each: rename the function, write it as a `const`-arrow the `^function`
 * anchor does not match, or inline its body into the caller. Section 4 of that document records it
 * as one of FOUR mechanisms enforced by a name, all four deleted rather than reworded. What
 * replaces it is this type. Every accumulator in the harness is `SeamProblem[]`, a `string` is not
 * assignable to one, and no call site can build one, so a second copy of an admission rule cannot
 * reach the output whatever the enclosing function is called.
 *
 * ## NOMINAL BY A PRIVATE FIELD AND NOT BY A BRANDED SYMBOL
 *
 * K1 asks for a `problemBrand` `unique symbol` this module does not export. A class with a
 * `#private` field is nominal in TypeScript, gets the same property, and needs NO CAST, which is
 * what settles it: `declare const` gives a symbol no runtime value, so a mint writing
 * `{ [problemBrand]: true }` typechecks and throws `ReferenceError` on first use. That has
 * happened twice in this repository, to `ADMITTED_IMAGE` in D11 and to the semantic-cache plan in
 * D13, and the second time it was 126 red cases behind a clean `tsc --noEmit`. `token_ledger.ts`
 * reached the same conclusion for R1 and this is the same arrangement: the class is unexported,
 * {@link SeamProblem} names its instance type, and the two functions below are the only mints.
 *
 * ## AND A CAST IS STILL THE HOLE, WHICH THIS RAIL CLAIMED IT WAS NOT AND THEN MEASURED
 *
 * The first version of this docblock said "a cast is not the hole here that it is for every other
 * brand in this package... `{ label, message } as SeamProblem` does not compile at all, because a
 * private field has no structural spelling". **That is false, and planting it is how it was
 * found**: `problems.push({ label: 'x', message: 'y' } as SeamProblem)` inside
 * `conformance.ts` typechecks clean, because `as` asks only for sufficient overlap and the two
 * public members supply it. Section 7's honesty bound names exactly this class of claim, "all three
 * are standard TypeScript, none was executed", and the one that was executed was wrong.
 *
 * So what the private field buys is the half that is real: no object literal is ASSIGNABLE to a
 * `SeamProblem`, so `problems.push({ ... })` and a hand-written `string` are both compile errors,
 * which is the whole of the inexpressibility claim K1 makes about a second copy of an admission
 * rule reaching the output. What it does not buy is immunity from a cast, and that is the same one
 * hole `ADMITTED_IMAGE`, `FenceCrossed` and `AiIdempotencyScope` have. Rule 3 of
 * `scripts/check-ai-conformance-mints-problems.mjs` is therefore load-bearing rather than
 * belt-and-braces, and it was watched catching the plant above.
 *
 * ## WHAT THIS DOES NOT CLOSE, in the invariant's own words
 *
 * **It makes divergence inexpressible, not inadequacy.** A brand forces a shape and never a
 * behaviour, so nothing here forces the production rule a checker calls to be strong enough, and
 * where it is weak both halves are weak in the same way.
 */

/**
 * One problem, minted. Not exported, so no module but this one can produce a {@link SeamProblem}.
 *
 * The private field holds the rendered line rather than a token, which is the difference between
 * a brand that is load-bearing and one a linter calls an unused private member: the rendering is
 * decided once, at the mint, where the label and the message are both in hand.
 */
class MintedSeamProblem {
  readonly #rendered: string

  constructor(
    readonly label: string,
    readonly message: string
  ) {
    this.#rendered = label.length > 0 ? `${label}: ${message}` : message
  }

  /** The one line a host's `problems` array carries. */
  render(): string {
    return this.#rendered
  }
}

/**
 * A conformance problem.
 *
 * `label` says which fixture or which call produced it, `message` says what is wrong. The
 * published surface is still `string[]`, so this type does not reach a host: each exported
 * `check*Behavior` maps over its accumulator at the return.
 */
export type SeamProblem = MintedSeamProblem

/**
 * The refusal arm of a production admission, which is the only thing {@link problemOf} accepts.
 *
 * Every refusal in this package carries a `detail`, because `06-extraction.md`'s X2 gave the four
 * host-seam callers one outcome shape. That is what lets the harness report production's own
 * sentence instead of paraphrasing it, and a paraphrase is what the eleven implementations were.
 */
export interface SeamRefusal {
  readonly ok: false
  readonly detail: string
}

/**
 * Mint a problem from a production refusal. The first of the two mints.
 *
 * It takes the REFUSAL and not a string, so a problem on this path cannot exist without an
 * admission having produced one.
 */
export function problemOf(label: string, refusal: SeamRefusal): SeamProblem {
  return new MintedSeamProblem(label, refusal.detail)
}

/**
 * Mint a problem the harness decides on its own. The second mint, and its call sites are a PINNED
 * LIST in `scripts/check-ai-conformance-mints-problems.mjs`.
 *
 * The list is what keeps this from being a door back to the state K1 closed. There are legitimate
 * harness-only problems: a fixture that cannot exhibit the failure its check names, a seam object
 * with no method on it at all, a declared geometry that disagrees with the fixture's own
 * expectation. None of those is an admission rule, because production never sees a fixture. What
 * the pinned list refuses is a NEW one appearing beside a production rule it is paraphrasing.
 */
export function harnessProblem(label: string, text: string): SeamProblem {
  return new MintedSeamProblem(label, text)
}

/** Render an accumulator for the published `string[]` return. */
export function renderProblems(problems: readonly SeamProblem[]): string[] {
  return problems.map((problem) => problem.render())
}

/**
 * Fold one seam outcome, with both arms required.
 *
 * K2 (D12-I2). `resolveOrExplain`, `prepareOrExplain` and `paginateOrExplain` were three copies of
 * one helper, written correctly twice and wrong once: the third returned `Promise<unknown>` and a
 * bare `null` from its catch, so `conformance.ts` could not tell a refusal from a resolver that
 * ANSWERED `null`, and a resolver answering `null` reached a `=== null` test written for a
 * refusal. The two correct copies pushed their problem before returning; the third was written
 * from memory.
 *
 * ## THE SENTINEL HALF IS GENUINELY INEXPRESSIBLE AND THE DISCARDED-ARM HALF IS NOT
 *
 * There is no `T | null` left for a resolved `null` to collide with: `resolveModelCatalog` returns
 * a `ModelCatalogOutcome`, so a resolver that answers `null` reaches `admitModelCatalog` and is
 * refused there, by the rule the router uses. The panel's mitigation that the seam is TYPED
 * `Promise<ModelCatalog>` is irrelevant in both directions, because this repository's own spec
 * bypasses it with `as never` and `row?.catalog ?? null` typechecks whenever a Lucid column is
 * `any`.
 *
 * The discarded-arm half is an **honest weak mechanism**, in those words: nothing in TypeScript
 * forbids a future `if (outcome.ok)` with no `else`. What this buys is that the four existing
 * sites go by compile error rather than by discipline, and that the correct form is now SHORTER
 * than the incorrect one. The scan that claimed to forbid the fifth is deleted rather than
 * reworded, because `const { ok } = outcome`, `outcome['ok']`, `== null` and
 * `!('detail' in outcome)` each defeat it in one line, and a scan four one-liners defeat is worse
 * than an honest absence: it reads as coverage in review and the absence does not.
 *
 * ## THE SIGNATURE, AND THE ONE PLACE IT DIVERGES FROM THE INVARIANT
 *
 * K2 writes `foldOutcome(outcome, { onOk, onRefused })`. `onRefused` receives an already-minted
 * problem, which needs a label, and a label belongs to the CALL rather than to the outcome: the
 * same `prepareImage` is called for the sample and for the rotated fixture and the two reports
 * have to be told apart. So the label is the first parameter.
 *
 * The OK arm is generic and UNCONSTRAINED, intersected at the parameter position rather than
 * written `Ok extends { ok: true }`, and that was measured rather than chosen. With the
 * constraint, TypeScript infers `Ok` as the constraint itself and `ok.image` does not resolve at
 * the call site; the `Extract<O, { ok: true }>` form resolves at every call site and needs a cast
 * inside the fold. This form needs neither.
 */
export function foldOutcome<Ok, R>(
  label: string,
  outcome: (Ok & { readonly ok: true }) | SeamRefusal,
  handlers: {
    readonly onOk: (ok: Ok & { readonly ok: true }) => R
    readonly onRefused: (problem: SeamProblem) => R
  }
): R {
  return outcome.ok ? handlers.onOk(outcome) : handlers.onRefused(problemOf(label, outcome))
}
