/**
 * CTR-05's measured defect, reproduced against the old core: the ledger's narrow seam
 * field `runExtension?: <T>(fn: () => Promise<T>, opts: {...}) => Promise<T>` accepts
 * `executeExtension` today, so a body that was never handed the signal is aborted by it.
 * This file is EXPECTED to compile: it is the null mutant's "today" half.
 */
import { executeExtension } from '@old-core/services/extensions/execute_extension.js'

export type LedgerSeamField = <T>(fn: () => Promise<T>, opts: { label: string; timeoutMs: number }) => Promise<T>

export const filledToday: LedgerSeamField = executeExtension
