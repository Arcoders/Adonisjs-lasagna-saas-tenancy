import { AI_SOURCES_FRAME_MAX_CHARS, AI_SOURCES_HASH_CHARS } from '../config/constants.js'
import type { VectorMatch } from '../services/vector_store_service.js'
import { SOURCES_EVENT } from '../runtime/sse_constants.js'
import type { StreamFragment } from '../config/ai_provider_contract.js'

/**
 * The retrieval provenance frame.
 *
 * A RAG answer arrives as prose with no way for the caller to tell which
 * documents it was built from. The store already knows: every chunk carries the
 * `source` it was ingested under and the `content_hash` of its text. Reporting
 * those costs nothing and turns an opaque answer into one a host can check.
 *
 * The line this deliberately does not cross: the library reports what it
 * RETRIEVED, and says nothing about whether the model used it. Scoring grounding
 * would mean bundling a model to judge one model with another, which trades a
 * quality risk for a supply-chain risk and would break the package's "no model
 * artifacts" property. A host with a grounding requirement now has the inputs to
 * enforce it; the library does not pretend to have enforced it for them.
 */

/** One retrieved chunk's provenance. Content-free: a key and a truncated digest. */
export interface RetrievedProvenance {
  readonly source: string
  readonly hash: string
}

/** Reduce matches to provenance, in retrieval (nearest-first) order. */
export function provenanceOf(matches: readonly VectorMatch[]): RetrievedProvenance[] {
  return matches.map((match) => ({
    source: match.source,
    hash: match.contentHash.slice(0, AI_SOURCES_HASH_CHARS),
  }))
}

/**
 * Build the `sources` SSE frame, or undefined when there is nothing to report.
 *
 * Bounded by construction rather than by trusting the inputs: `maxLimit` matches
 * of `AI_SOURCE_MAX_CHARS` each would be several times the per-fragment byte
 * bound, so entries are appended only while the serialized payload still fits and
 * the payload states how many were dropped. A truncated frame that says it is
 * truncated is honest; one that silently lists the first few reads as a complete
 * bibliography.
 *
 * `tokens: 0` because provenance is control, not generation. The event name is
 * deliberately not the default one, so `reconstructAssistantText` (which
 * allow-lists only the default event) never folds this frame into the persisted
 * assistant turn.
 */
export function buildSourcesFrame(
  provenance: readonly RetrievedProvenance[]
): StreamFragment | undefined {
  if (provenance.length === 0) return undefined

  const kept: RetrievedProvenance[] = []
  for (const entry of provenance) {
    if (serialize(kept.concat(entry), provenance.length).length > AI_SOURCES_FRAME_MAX_CHARS) break
    kept.push(entry)
  }
  // Every single entry is over the budget on its own: report the count rather
  // than nothing, because "12 documents, none nameable here" is still an answer.
  const data = serialize(kept, provenance.length)
  if (data.length > AI_SOURCES_FRAME_MAX_CHARS) {
    return { data: serialize([], provenance.length), event: SOURCES_EVENT, tokens: 0 }
  }
  return { data, event: SOURCES_EVENT, tokens: 0 }
}

/** The wire payload: the entries that fit, plus what the total actually was. */
function serialize(entries: readonly RetrievedProvenance[], total: number): string {
  return JSON.stringify({ retrieved: total, sources: entries })
}
