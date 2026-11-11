import { createHash } from 'node:crypto'
import type { Obligation } from './types.js'

/**
 * The policy digest: a SHA-256 over the canonicalized content of the obligations
 * that were in force for a request.
 *
 * It goes on the audit row and into the compliance report, so that years later an
 * auditor can prove which policy version was actually in force at the moment of a
 * given call, rather than which policy is in the config file today.
 *
 * **The digest covers the full obligation content, not just the ids.** Hashing ids
 * alone is the tempting shortcut and it is wrong: two profiles that share obligation
 * ids but differ in parameters, thresholds or effective windows would produce an
 * identical digest, and the audit trail would then claim the same policy was in force
 * when it was not. A digest that can lie is worse than no digest, because it is
 * believed.
 *
 * Non-PII by construction: the output is a hash, and the input is regulation text
 * references and parameters, so invariant I5 holds.
 */

/**
 * A deterministic JSON serialization. Object keys are sorted at every depth, so two
 * structurally identical parameter objects that were built in a different order hash
 * alike. `undefined` collapses to `null` rather than disappearing, because a key
 * dropped on one side and present-but-empty on the other must not hash the same.
 */
function canonicalJson(value: unknown): string {
  if (value === null || value === undefined) return 'null'
  if (typeof value === 'number') return Number.isFinite(value) ? JSON.stringify(value) : 'null'
  if (typeof value === 'boolean' || typeof value === 'string') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`
  if (typeof value === 'object') {
    const keys = Object.keys(value as Record<string, unknown>).sort()
    const body = keys
      .map((k) => `${JSON.stringify(k)}:${canonicalJson((value as Record<string, unknown>)[k])}`)
      .join(',')
    return `{${body}}`
  }
  // A function or a symbol in a parameter object is a host authoring mistake that
  // boot rejects. Collapsing it to null keeps this function total.
  return 'null'
}

/**
 * One obligation as a positional array, the same shape discipline the audit chain's
 * canonical fields use: positional so there is no key-order ambiguity, and every
 * field coerced so the string is byte-identical whichever side built it.
 */
function canonicalObligation(obligation: Obligation): readonly unknown[] {
  const requires = obligation.requires
    .map((r) => [r.capability, canonicalJson(r.params ?? {})] as const)
    .slice()
    .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
  return [
    obligation.id,
    obligation.framework,
    obligation.citation,
    obligation.title,
    obligation.effectiveFrom ?? null,
    obligation.effectiveUntil ?? null,
    obligation.severity ?? 'mandatory',
    requires,
  ]
}

/**
 * The digest over a set of obligations, stable under reordering.
 *
 * An empty set yields `null` rather than the hash of nothing: a request governed by no
 * obligation is not the same fact as a request governed by an empty profile, and a
 * null column says "ungoverned" where a hex string would say "governed by something",
 * which is the one thing the reader must not get wrong.
 */
export function policyDigest(obligations: readonly Obligation[]): string | null {
  if (obligations.length === 0) return null
  const canonical = obligations
    .map((o) => canonicalJson(canonicalObligation(o)))
    .slice()
    .sort()
  return createHash('sha256').update(canonical.join('\n'), 'utf8').digest('hex')
}
