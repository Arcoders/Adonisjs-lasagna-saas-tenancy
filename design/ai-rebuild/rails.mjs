/**
 * The rail map: which repaired analysis belongs to which topic document.
 *
 * This lived inside `build-coverage.mjs` and was retyped by anything else that needed it,
 * which is the shape of defect this bundle is about. It is one table now, imported by
 * every generator and gate, so a rail cannot be paired one way by the coverage table and
 * another way by the crosswalk.
 *
 * `11-host-seams.md` is deliberately absent. It is the cross-rail enumeration deliverable
 * and carries no domain of its own, so the coverage gate assigns it no locations and the
 * crosswalk gate does not check it as a rail. Its invariants name their source rail in
 * their own headings instead.
 */
export const DOMAIN_DOC = {
  D1: '05-egress.md',
  D2: '04-carrier.md',
  D3: '06-extraction.md',
  D4: '07-tools-hitl.md',
  D5: '08-cost-quota.md',
  D6: '09-audit-chain.md',
  D7: '10-compliance-erasure.md',
  D8: '14-companion.md',
  D9: '15-async-idempotency.md',
  D10: '13-config-boot.md',
  D11: '16-images.md',
  D12: '12-conformance-and-guards.md',
  D13: '17-chat-retrieval.md',
}
