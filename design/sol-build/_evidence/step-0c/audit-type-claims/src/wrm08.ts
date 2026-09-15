// WRM-08: every column dispositioned + ordered array set-equal to the canonical keys.
export interface WormLedgerEntry {
  id: string; seq: string; tenantId: string; action: string; payload: string
  checksum: string; prevChecksum: string; format: string
}
type Disposition =
  | { readonly kind: 'canonical'; readonly render: (e: WormLedgerEntry) => string }
  | { readonly kind: 'excluded'; readonly why: string }
export const CHECKSUM_DISPOSITION = {
  id: { kind: 'excluded', why: 'surrogate' },
  seq: { kind: 'canonical', render: (e) => e.seq },
  tenantId: { kind: 'canonical', render: (e) => e.tenantId },
  action: { kind: 'canonical', render: (e) => e.action },
  payload: { kind: 'canonical', render: (e) => e.payload },
  checksum: { kind: 'excluded', why: 'output' },
  prevChecksum: { kind: 'excluded', why: 'link' },
  format: { kind: 'excluded', why: 'selector' },
} as const satisfies Record<keyof WormLedgerEntry, Disposition>
export const CANONICAL_WORM_FIELDS = ['tenantId', 'seq', 'action', 'payload'] as const satisfies readonly (keyof WormLedgerEntry)[]
type CanonicalKeys = { [K in keyof typeof CHECKSUM_DISPOSITION]: (typeof CHECKSUM_DISPOSITION)[K]['kind'] extends 'canonical' ? K : never }[keyof typeof CHECKSUM_DISPOSITION]
type Listed = (typeof CANONICAL_WORM_FIELDS)[number]
type MissingFromArray = Exclude<CanonicalKeys, Listed>
type ExtraInArray = Exclude<Listed, CanonicalKeys>
// both must be never for the build to pass
export const _setEqual: [MissingFromArray, ExtraInArray] extends [never, never] ? true : never = true
