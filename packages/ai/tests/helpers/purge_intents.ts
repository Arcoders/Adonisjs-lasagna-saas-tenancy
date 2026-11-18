import { parsePurgeIntent, type PurgeIntent } from '../../src/compliance/commands/purge_intent.js'
import type { ActorAttribution } from '../../src/compliance/types.js'

/**
 * Minted purge intents for specs, THROUGH THE REAL CONSTRUCTOR.
 *
 * A spec cannot build a `PurgeIntent` any other way, which is the point of the brand, and
 * these helpers deliberately do not work around it. They call `parsePurgeIntent` and
 * throw if it refuses, so a spec that asks for an intent the parser would reject fails
 * loudly here instead of testing a shape production cannot produce. That is the same
 * reason `check-ai-purge-intent-minted.mjs` bans the cast outside one file: a test double
 * that fabricates the brand would make every downstream assertion about a value no
 * operator can create.
 */

const OPERATOR: ActorAttribution = { kind: 'explicit', id: 'spec-operator' }

function mustMint(flags: { principal?: string; source?: string }, actor = OPERATOR): PurgeIntent {
  const parsed = parsePurgeIntent(flags, actor)
  if (!parsed.ok)
    throw new Error(`the spec asked for an intent the parser refuses: ${parsed.reason}`)
  return parsed.intent
}

/** A full-tenant erasure, attributed to an explicit operator. */
export function tenantIntent(actor?: ActorAttribution): PurgeIntent {
  return mustMint({}, actor)
}

/** A per-user erasure. The raw principal is what memory and companion sessions key off. */
export function userIntent(principal: string, actor?: ActorAttribution): PurgeIntent {
  return mustMint({ principal }, actor)
}

/** A per-source erasure for one ingested document. */
export function sourceIntent(source: string, actor?: ActorAttribution): PurgeIntent {
  return mustMint({ source }, actor)
}

/** An erasure nobody could be named for, which must still run. */
export const UNATTRIBUTED: ActorAttribution = {
  kind: 'unavailable',
  code: 'os_user_unreadable',
}
