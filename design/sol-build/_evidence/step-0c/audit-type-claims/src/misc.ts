// (a) truthiness on an object union compiles silently, which 00-foundation section 5 predicts
type RlsVerdict = { kind: 'protected' } | { kind: 'unprotected' } | { kind: 'not-found' }
declare function verdictFor(r: string): RlsVerdict
export function a() { if (verdictFor('x')) return 1; return 0 }
// (b) a string comparison against the object is a no-overlap error, which ISO-07 claims
export function b() {
  // @ts-expect-error  ISO-07: object vs string literal has no overlap
  return verdictFor('x') === 'protected'
}
// (c) CTR-05: the invoker is not assignable to a narrowed seam field
declare const runBrand: unique symbol
type ExtensionRun = { readonly [runBrand]: true; signal: AbortSignal; complete<T>(v: T): ExtensionResult<T> }
type ExtensionResult<T> = { readonly [runBrand]: true; value: T }
type RunExtension = <T>(body: (run: ExtensionRun) => Promise<ExtensionResult<T>>, opts: { label: string; timeoutMs: number }) => Promise<T>
declare const executeExtension: RunExtension
type NarrowSeam = { runExtension?: <T>(fn: () => Promise<T>, opts: { label: string; timeoutMs: number }) => Promise<T> }
// @ts-expect-error  CTR-05: the fill does not typecheck
export const narrowed: NarrowSeam = { runExtension: executeExtension }
type PreciseSeam = { runExtension?: RunExtension }
export const precise: PreciseSeam = { runExtension: executeExtension }  // null mutant
type AnySeam = { runExtension?: <T>(fn: () => Promise<any>, opts: { label: string; timeoutMs: number }) => Promise<T> }
export const anySeam: AnySeam = { runExtension: executeExtension }  // CTR-05 residue one: does it compile?
// (d) MFT-03: exactOptionalPropertyTypes does not touch optional PARAMETERS
export function publish(a: string, intent?: { kind: 'all' }) { return [a, intent] }
export const r1 = publish('x', undefined)   // legal, as MFT-03 says
type Sel = { kind: 'all' } | undefined
declare const maybe: Sel
export const r2 = publish('x', maybe)       // legal, the far likelier spelling
export function publishRequired(a: string, intent: { kind: 'all' } | { kind: 'selected' }) { return [a, intent] }
// @ts-expect-error  MFT-03: required, no undefined
export const r3 = publishRequired('x', maybe)
// (e) GRD-05: template literal id and derived pillar
const PILLARS = ['guard', 'seal', 'audit'] as const
type Pillar = (typeof PILLARS)[number]
type RowId = `${Pillar}.${string}`
type PillarOf<ID extends RowId> = ID extends `${infer P extends Pillar}.${string}` ? P : never
export function defineIsthmusRow<const ID extends RowId>(row: { id: ID; class: string; outcome: string }) {
  return { ...row, pillar: row.id.split('.')[0] as PillarOf<ID> }
}
export const row1 = defineIsthmusRow({ id: 'seal.scope_required', class: 'scope', outcome: 'tripped' })
export const p: 'seal' = row1.pillar
// @ts-expect-error  GRD-05: a prefix outside PILLARS does not typecheck
export const row2 = defineIsthmusRow({ id: 'seals.scope_required', class: 'scope', outcome: 'tripped' })
// @ts-expect-error  GRD-05: a hand-written pillar key is an excess property
export const row3 = defineIsthmusRow({ id: 'guard.x', class: 'c', outcome: 'o', pillar: 'seal' })
// (f) discipline rule 12: Record over an OPEN union accepts a missing member
type FailurePolicyOpen = 'fail-closed' | 'fail-open' | (string & {})
// (f) moved to rule12.ts
const FAILURE_POLICIES = ['fail-closed', 'fail-open', 'fail-open-announced'] as const
// @ts-expect-error  keyed on the closed array, a missing member is an error
export const closedMap: Record<(typeof FAILURE_POLICIES)[number], number> = { 'fail-closed': 1, 'fail-open': 2 }
// (g) PLT-01 / LIF-02 brand: an object literal cannot satisfy a unique-symbol brand
declare const capBrand: unique symbol
type Caps = { readonly [capBrand]: true; readonly db: { query(): void } }
// @ts-expect-error  brand cannot be fabricated by a literal
export const fake: Caps = { db: { query() {} } }
export const forged = {} as Caps   // but a cast can, which the bundle admits
