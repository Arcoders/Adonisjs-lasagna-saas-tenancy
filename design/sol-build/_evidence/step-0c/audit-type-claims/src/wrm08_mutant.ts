export interface Entry { a: string; b: string }
type D = { kind: 'canonical' } | { kind: 'excluded' }
export const DISP = { a: { kind: 'canonical' }, b: { kind: 'canonical' } } as const satisfies Record<keyof Entry, D>
export const FIELDS = ['a'] as const satisfies readonly (keyof Entry)[]
type Canon = { [K in keyof typeof DISP]: (typeof DISP)[K]['kind'] extends 'canonical' ? K : never }[keyof typeof DISP]
type Missing = Exclude<Canon, (typeof FIELDS)[number]>
// @ts-expect-error  WRM-08 mutant 4: 'b' is canonical and unlisted, so the assertion goes red
export const _eq: [Missing] extends [never] ? true : never = true
