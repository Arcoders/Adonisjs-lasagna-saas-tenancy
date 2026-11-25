/**
 * One admission for a host seam's declared contract version, where there were ten.
 *
 * K1 (D12-I1) of `design/ai-rebuild/12-conformance-and-guards.md`. The rail's diagnosis paragraph
 * is about this rule by name: it had eleven implementations when the document was written, and the
 * tree today has TEN, four inside `testing/conformance.ts` and six inside `config/validate_config.ts`
 * for the preparer, the parser, the reference resolver, the field predicate, the review rule and
 * the model catalog. The seventh validator copy is gone because `06-extraction.md`'s X7 refused
 * `config.ai.documents` at boot and deleted the per-key walk that held it, which is the one
 * correction to the document's arithmetic worth carrying: the count moves when a rail lands.
 *
 * ## THE TEN DID NOT AGREE, WHICH IS WHAT MAKES THIS A COLLAPSE AND NOT A TIDY-UP
 *
 * Measured rather than assumed: the validator's `assertContractVersion` refused a declared version
 * that is not a POSITIVE integer and the harness refused one that is not a NON-NEGATIVE integer.
 * So `contractVersion: 0` passed every conformance suite this package publishes and failed the
 * deploy, which is the shape `03-public-surface.md` calls the reason a checker must import the
 * production gate: "an unversioned tool-carrying provider passes conformance and fails the deploy".
 * The rule below is the boot one, because a deployment is held to the boot one and the harness must
 * not accept what the deploy refuses.
 *
 * ## WHAT IT IS NOT
 *
 * It is not the kernel's `checkContractCompat`, and the difference is deliberate rather than an
 * oversight. That function warns an OLDER declared version, because a billing driver built for an
 * older surface still runs degraded. A host seam is not that: `image_prepare.ts`,
 * `structured_output.ts` and `model_catalog.ts` each call code they did not write with a shape they
 * agreed on, and all five seams are at contract 1, so there is no older version to be lenient
 * about yet. What every one of the ten implementations did agree on is that a NEWER version aborts,
 * and that is what this carries. The provider registry keeps the kernel's function, because a
 * provider is versioned against `AI_CONTRACT_VERSION` and genuinely has older-version traffic.
 *
 * ## IT REFUTES A PARAGRAPH `assertContractVersion` LEFT BEHIND, and the refutation is cheap
 *
 * That function's docblock, which this one replaces, closed with the argument that "the
 * version-TOO-NEW arm stays at each site... folding them would have replaced six accurate messages
 * with one vague one". It does not: the seam and the implemented version are both PARAMETERS, so
 * each of the six boot callers still produces its own sentence naming its own path and its own
 * number, and the seventh caller, the conformance harness, produces the same sentence about the
 * fixture. What the argument was right about is that ONE message for six seams would be worse than
 * six; what it missed is that interpolation is not folding.
 */

/** What came of reading a seam's declared contract version. The refusal carries the sentence. */
export type SeamContractAdmission =
  | { readonly ok: true }
  | { readonly ok: false; readonly detail: string }

/**
 * Admit one seam's declared contract version.
 *
 * `seam` names the thing a reader has to go and fix, and both callers pass what their reader
 * recognises: the validator passes the config path (`config.ai.vision.preparer`) and the harness
 * passes the fixture's own word (`preparer`). An absent version is admitted and means the
 * pre-versioning shape, exactly as an unversioned provider registers.
 */
export function admitSeamContract(options: {
  readonly seam: string
  readonly declared: unknown
  readonly implemented: number
}): SeamContractAdmission {
  const { seam, declared, implemented } = options
  if (declared === undefined) return { ok: true }
  if (typeof declared !== 'number' || !Number.isInteger(declared) || declared < 1) {
    return {
      ok: false,
      detail: `${seam}.contractVersion, when set, must be a positive integer`,
    }
  }
  if (declared > implemented) {
    return {
      ok: false,
      detail:
        `${seam} declares contract version ${declared}, newer than the ${implemented} this ` +
        `satellite implements; upgrade the satellite rather than running against a seam it ` +
        `cannot read`,
    }
  }
  return { ok: true }
}
