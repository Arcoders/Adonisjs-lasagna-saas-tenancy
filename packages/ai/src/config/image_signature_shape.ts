/**
 * The one predicate that decides whether a host's image-signature clause is a whole-byte hex
 * string, shared by the boot validator and by the matcher that has to agree with it.
 *
 * B1 (D10-I1)'s non-numeric half. `validate_config.ts` admitted a clause with a regex and an
 * even-length test, and `image_gate.ts`'s `matchesClauseAt` decided the same question again with
 * its own two conditions. They disagreed, and the disagreement was admitted at boot:
 * `{ offset: 0, hex: '  ' }` passes `/^[0-9a-fA-F\s]+$/`, survives the even-length test because
 * zero is even, and then matches no file ever, so a host's signature is a control that boots clean
 * and cannot fire. That is the shape this bundle is named after, two lines apart in two modules.
 *
 * ## WHY IT LIVES IN `config/` AND NOT IN `images/`
 *
 * `13-config-boot.md`'s B1 says this predicate is exported from the image gate and imported by the
 * validator, and **that direction is impossible in this tree**: `packages/ai/src/images/image_gate.ts`
 * is a named member of `check-ai-validate-config-is-leaf.mjs`'s FORBIDDEN set, so the import would
 * pull the whole image rail into the module closure of a file a host's boot reads, and a guard
 * exists to refuse exactly that. `AI_MODULE_GRAPH` says the same thing from the other side: there
 * is no `config -> images` edge, and the module graph is a ratchet.
 *
 * So the predicate goes where the shape is declared, which is this directory, and the gate imports
 * it across an edge that already exists. `config/tool_definition_shape.ts` is the same arrangement
 * for the same reason, and it is the precedent this file is named after: one checker, in the config
 * spine, read by the validator at boot and by the request path when it runs.
 */

/**
 * `true` when `hex` names a whole number of bytes the matcher can compare.
 *
 * Whitespace is allowed and stripped, which is what lets a host write `89 50 4e 47` and read it.
 * What is refused is every string that cannot address a byte: a non-string, an empty one, one that
 * is whitespace only, an odd number of digits, and anything outside the hex alphabet. The empty
 * case is the one the two old copies disagreed about and the only one that was reachable.
 */
export function isWholeByteHexClause(hex: unknown): boolean {
  if (typeof hex !== 'string') return false
  const clean = hex.replace(/\s+/g, '')
  if (clean.length === 0 || clean.length % 2 !== 0) return false
  return /^[0-9a-f]+$/i.test(clean)
}
