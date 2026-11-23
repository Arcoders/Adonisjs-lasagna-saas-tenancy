import { worstReplicationStanding } from '../audit/audit_replication.js'
import { resolveKeyPrefix } from '../runtime/redis_keyspace.js'
import type { ReplicationPosition, ReplicationStanding } from '../audit/audit_replication.js'
import type { AiRedisProbe } from '../runtime/redis_seam.js'

/**
 * What a compliance-facing reader may ASSERT about a runtime fact, and who is allowed to
 * assert it.
 *
 * ## The shape this closes
 *
 * `ai_compliance_controls.ts` wrote `offsiteReplication: false` as a literal, a few lines
 * of wiring away from a registry that knows the answer, so every attestation this package
 * produced read "no confirmed off-site copy" whatever the deployment did. The sibling
 * shape sat in the doctor probe: `redis?.options?.keyPrefix` folded "no prefix" into
 * "could not tell", while `resolveKeyPrefix` throws for exactly that case before it lets
 * a sweep run. Both are one author error: a reader AUTHORED a fact instead of looking it
 * up, and a boolean has no room to say it did not look.
 *
 * `01-diagnosis.md` family C calls that the variant that converts an inert control into a
 * false statement to a regulator, which is why it is worth a type rather than three
 * patches at three call sites. The correct producer existed in all three cases and was
 * simply not called.
 *
 * ## Why a brand, and why only on SOME members
 *
 * The first design typed the fact as `() => Promise<boolean>` and called the resolver
 * type a forcing function. It is not one: `async () => false` typechecks against it and
 * is this repository's own house idiom, eight occurrences in one golden spec. So the
 * assertion carries a brand instead, and the brand sits on the members that CLAIM
 * something about the deployment. `{ kind: 'unlooked', detail }` stays freely
 * constructible, deliberately and asymmetrically:
 *
 *   - degrading truthfully is the cheap move, so a control that cannot look writes one
 *     line and says so in a sentence an auditor reads;
 *   - forging an absence does not compile, because `{ kind: 'none' }` is an assertion
 *     ("this deployment has no audit destination") and needs the mint.
 *
 * That asymmetry is the whole mechanism. A plain boolean leaves `false` writable for
 * ever, which is the defect.
 *
 * ## What a brand cannot do, said here rather than implied
 *
 * It forces a value's SHAPE and never its derivation. {@link readAuditDestinations},
 * {@link readReplicationStanding} and {@link readKeyPrefix} computing the wrong reading
 * is caught by one spec each and by nothing structural. And a cast fabricates the brand,
 * which is a type-level claim the compiler accepts from anybody who asserts it, so
 * `scripts/check-ai-posture-reading-minted.mjs` holds the cast and the brand to this one
 * file.
 *
 * ## Why the minters live HERE and not beside their data
 *
 * `10-compliance-erasure.md` G1 puts each minter "beside its data", which would be
 * `audit/` for the destinations and the replication marks and `runtime/` for the key
 * prefix. `AI_MODULE_GRAPH` refuses it: `audit -> compliance` and `runtime -> compliance`
 * are not edges, and adding either closes a cycle in a runtime graph wave 1 deliberately
 * left acyclic. `runtime/dlp_action.ts` met the same refusal one rail earlier and its
 * docblock carries the answer this file reuses: of the two ways out, move the code or
 * declare the edge, the edge is the wrong one. So the three minters sit together in the
 * module that owns the claim, and each takes the SEAM it reads as a parameter, which is
 * what keeps the lookup real: a mint that was handed the answer would brand whatever it
 * was given.
 */

/**
 * The brand. Declared, never exported, and written in exactly one function below.
 *
 * `declare const` means the compiler believes it exists and the runtime never sees it, so
 * a branded value is an ordinary object at run time and the only cost of the arrangement
 * is the one cast in {@link looked}.
 */
declare const LOOKED_UP: unique symbol

/** Carried by every member a producer had to look something up to write. */
interface LookedUp {
  readonly [LOOKED_UP]: true
}

/**
 * A reading nobody took, and the one member of every reading that is NOT minted.
 *
 * `detail` is load-bearing rather than decoration: it is the sentence the report prints
 * for an `undecidable` verdict, so what a caller writes here is what an auditor reads.
 * "This control did not look up whether a destination is registered" is a true and
 * visibly deficient sentence; "no confirmed off-site copy" was a false one.
 */
export interface UnlookedReading {
  readonly kind: 'unlooked'
  readonly detail: string
}

/**
 * Whether this deployment has an audit destination registered, as a reading.
 *
 * `registered` carries the COUNT because the sentence an operator needs names how many
 * sinks the fan-out reaches, and because a count is the thing a reading cannot invent
 * without having called `list()`.
 */
export type DestinationReading =
  | (LookedUp & { readonly kind: 'registered'; readonly count: number })
  | (LookedUp & { readonly kind: 'none' })
  | UnlookedReading

/**
 * Where the off-site copy stands, as a reading around D7-I2's {@link ReplicationStanding}.
 *
 * ONE ASSERTING MEMBER, because the standing is already a closed union of its own: what
 * this adds is that nobody can WRITE `{ kind: 'current' }` into a report without having
 * read the marks, which was the strongest sentence in the matrix and the cheapest to
 * forge.
 *
 * WHAT IT DELIBERATELY DOES NOT SPLIT. "No sink is configured" and "the read failed"
 * both land on `unlooked`, with different `detail`, which is the same collapse the
 * `standing === null` softening at `ai_compliance_controls.ts:149` carries today. That
 * row is D7-I2's and stays open: its four-member reading (`not-configured`, `unlooked`,
 * `nothing-committed`, `measured`) is that rail's work, and the fix order puts this mint
 * before it rather than inside it. An empty `positions` array still reads `current`
 * through `worstReplicationStanding`, which is the `nothing-committed` half of the same
 * row.
 */
export type ReplicationReading =
  | (LookedUp & { readonly kind: 'measured'; readonly standing: ReplicationStanding })
  | UnlookedReading

/**
 * What the Redis key prefix is, as a reading with the unresolvable case as a member.
 *
 * THREE MINTED MEMBERS AND NO FREE ONE, which is the one asymmetry this file does not
 * repeat. Its single consumer is the doctor probe, which has already PINGed by the time
 * it asks, and a probe that could not reach Redis reports that one branch earlier under
 * its own issue code. So there is no caller that has not looked, and inventing a member
 * for one would be a state nothing can reach.
 *
 * `unresolvable` is the case the shipped two-state read could not hold: a prefix that is
 * PRESENT but not a string makes every `SCAN MATCH` miss every prefixed key, which is a
 * right-to-erasure that erases nothing, and the doctor reported it as "no prefix set" by
 * returning the empty list.
 */
export type KeyPrefixReading =
  | (LookedUp & { readonly kind: 'prefixed'; readonly prefix: string })
  | (LookedUp & { readonly kind: 'unprefixed' })
  | (LookedUp & { readonly kind: 'unresolvable'; readonly detail: string })

/**
 * Brand one reading, which is the only cast in this arrangement.
 *
 * The SHAPE is still checked, and by the compiler rather than by this function: each
 * minter below annotates its return type, so `looked({ kind: 'registerd' })` fails to
 * typecheck on assignability even though the cast inside here would accept anything. That
 * is the X8 lesson applied before it is needed: annotate the type you construct, because
 * a cast stands in front of every check the compiler was willing to make.
 */
function looked<T>(reading: T): T & LookedUp {
  return reading as T & LookedUp
}

/** The audit destination registry, narrowed to the one method a reading needs. */
export interface AuditDestinationSource {
  list(): readonly { readonly name: string }[]
}

/**
 * What a key-prefix reading is taken from: a probe that answered, PLUS the `options` its
 * own seam no longer declares.
 *
 * The intersection is the point and it is not a workaround. `AiRedisProbe` lost
 * `options` so the doctor cannot do the two-state read any more, and this mint is the one
 * place the field is looked at; requiring the probe as well says the reading comes off a
 * connection somebody has reached rather than off any object carrying a lookalike field.
 * It is also what makes the call typecheck at all: a parameter with nothing but optional
 * properties is a weak type, and TypeScript refuses an argument sharing none of them.
 */
export type KeyPrefixSource = AiRedisProbe & {
  readonly options?: { readonly keyPrefix?: unknown }
}

/** The replicator, narrowed to what deciding a standing takes. */
export interface ReplicationSource {
  /** Whether a replication sink is wired at all. */
  readonly configured: boolean
  positions(): Promise<readonly ReplicationPosition[]>
}

/**
 * Read whether any host audit destination is registered.
 *
 * Resolved per call and never captured, because a host may register a destination in its
 * own `ready()`, after this package's provider has run.
 */
export function readAuditDestinations(registry: AuditDestinationSource): DestinationReading {
  const count = registry.list().length
  if (count > 0) return looked({ kind: 'registered' as const, count })
  return looked({ kind: 'none' as const })
}

/**
 * Read where the fleet's off-site copy stands.
 *
 * It does NOT catch: a `positions()` that throws is a failure the caller knows the shape
 * of, and `unlooked` is free precisely so the caller can say which lookup failed. A mint
 * that swallowed its own error would hand back an assertion-shaped value for a read that
 * never happened, which is the shape this file exists to make unwritable.
 */
export async function readReplicationStanding(
  source: ReplicationSource
): Promise<ReplicationReading> {
  if (!source.configured) {
    return {
      kind: 'unlooked',
      detail:
        'no replication sink is configured, so no row has been confirmed off-site and nothing ' +
        'was measured',
    }
  }
  return looked({
    kind: 'measured' as const,
    standing: worstReplicationStanding(await source.positions()),
  })
}

/**
 * Read the configured Redis key prefix, around the throw `resolveKeyPrefix` performs.
 *
 * The resolver is the sweep's own, which is what makes this reading worth taking: the
 * prefix the doctor reports is the prefix a purge would prepend, resolved by one function
 * rather than by a second read of the same field.
 */
export function readKeyPrefix(redis: KeyPrefixSource): KeyPrefixReading {
  let prefix: string
  try {
    prefix = resolveKeyPrefix(redis, 'the Redis-resident purge families')
  } catch (error) {
    return looked({
      kind: 'unresolvable' as const,
      detail: error instanceof Error ? error.message : String(error),
    })
  }
  if (prefix.length > 0) return looked({ kind: 'prefixed' as const, prefix })
  return looked({ kind: 'unprefixed' as const })
}
