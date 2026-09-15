// Discipline rule 12 / CTR-08: does Record over an OPEN union accept a missing member?
type OpenBranded = 'fail-closed' | 'fail-open' | (string & {})
type OpenBare = 'fail-closed' | 'fail-open' | string
// spelling 1: (string & {}) keeps the literals as required keys (TS 5.9 reports the missing member)
// @ts-expect-error  a missing literal member IS an error under the branded spelling
export const m1: Record<OpenBranded, number> = { 'fail-closed': 1 }
// spelling 2: bare | string collapses the union to string, so ANY object is accepted
export const m2: Record<OpenBare, number> = { 'fail-closed': 1 }
export const m3: Record<OpenBare, number> = {}
// and a closed switch with assertNever over the branded spelling: does a third literal reach default?
function assertNever(x: never): never { throw new Error(String(x)) }
export function decide(p: OpenBranded) {
  switch (p) {
    case 'fail-closed': return 1
    case 'fail-open': return 2
    // @ts-expect-error  the branded remainder is not never, so assertNever does not typecheck: exhaustiveness cannot be claimed over an open union
    default: return assertNever(p)
  }
}
