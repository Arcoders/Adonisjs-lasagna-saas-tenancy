// LIF-07: const type parameters + template literal record keys.
type ParticipantId = string
type ErasureStoreId = string
type ErasureOutcome = { kind: 'erased' } | { kind: 'retained' } | { kind: 'failed' }
export function registerErasureParticipant<
  const I extends ParticipantId,
  const S extends readonly ErasureStoreId[],
>(participant: {
  readonly id: I
  readonly stores: S
  erase(): Promise<Record<`${I}:${S[number]}`, ErasureOutcome>>
}): void {}

registerErasureParticipant({
  id: 'ai',
  stores: ['embeddings', 'ledger'],
  async erase() { return { 'ai:embeddings': { kind: 'erased' }, 'ai:ledger': { kind: 'retained' } } },
})
registerErasureParticipant({
  id: 'ai',
  stores: ['embeddings', 'ledger'],
  // @ts-expect-error  LIF-07 mutant: a participant answering for one of two stores does not compile
  async erase() { return { 'ai:embeddings': { kind: 'erased' } } },
})
// the degraded population LIF-07 names: Object.fromEntries returns Record<string, T> and compiles
registerErasureParticipant({
  id: 'js',
  stores: ['a', 'b'],
  async erase() { return Object.fromEntries([["js:a", { kind: "erased" } as ErasureOutcome]]) as Record<string, ErasureOutcome> as any },
})
