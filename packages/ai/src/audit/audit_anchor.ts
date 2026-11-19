import { qualifyBackofficeTable } from '@adonisjs-lasagna/sol/isolation'
import { AI_AUDIT_CHECKPOINT_TABLE, AI_AUDIT_REPLICATION_TABLE } from '../config/constants.js'
import type { AuditDb } from './ai_audit_writer.js'

/**
 * An anchor nothing can mint, and the reconciliation that is the only way to say "intact".
 *
 * ## The gap this closes, in one sentence
 *
 * `verify` returned `{ ok: true, checked }` from a fold that only ever visits rows that EXIST.
 * Truncate the tail, wipe a tenant's rows entirely, or empty the table, and the answer is the one an
 * intact chain gets. The detector was a hash walk with nothing outside the walked store to walk
 * toward, which is a property of the fold rather than a bug in it: no per-row check can notice a row
 * that is not there.
 *
 * ## Why the evidence is BRANDED, which is the review's fatal finding
 *
 * The first design specified the anchor as a plain structural interface,
 * `{ tenantId, seq, checksum, source }`, while branding `IsoInstant` one invariant earlier. The fold
 * already holds `prevTenant`, `prevSeq` and `prevChecksum`, so it could synthesize its own anchor
 * from the rows it had just walked, typecheck, and reproduce today's exact false green with the
 * boundary guard still passing because the member was PRESENT and merely a lie. That is trap four of
 * the bundle's own foundation, caught inside the design, and it is why the guard that checked for the
 * member's existence was deleted rather than reworded: an existence check on a type member is
 * precisely the form that keeps a promise while removing the evidence it was empty.
 *
 * So {@link AnchorSet} and {@link AnchorReconciliation} each carry a module-private `unique symbol`.
 * `audit_chain_verify.ts` imports neither minter nor any database type, holds no client, and
 * therefore cannot produce either: the only `intact` verdict that exists is one this module made out
 * of persisted marks. `scripts/check-ai-verify-anchored.mjs` bans the casts, because a cast is the
 * one thing a brand cannot refuse.
 *
 * ## The honesty bound, stated where the code is rather than only in the design
 *
 * This detects a truncation only on a deployment that HAS an anchor: one that runs
 * `tenant:ai:audit:archive`, has wired a replication sink, or has run verify at least twice. On a
 * deployment with none of those the verdict is `unanchored`, which is an improvement in
 * truthfulness and not a new detection. And both available anchors live in the same PostgreSQL
 * instance as the chain, on tables the same superuser can rewrite; only the replication receipt is
 * genuinely out of band.
 */

/** The brands. Declared, never exported, and written only in this module. */
declare const ANCHORED: unique symbol
declare const RECONCILED: unique symbol

/**
 * Where an anchor came from, as VALUES.
 *
 * `verify` is the third source and it ships from day one, which is the user's decision of
 * 2026-11-18: it gives an anchor to the deployments that run neither archive nor replication, and
 * declaring the member now means the union widens for nobody later. **It is the WEAK anchor and must
 * never be described as an equal one**: a clean verify writing its own checkpoint attests that the
 * chain folded cleanly on a host that could also have rewritten it, where a replication receipt is
 * the one mark that exists somewhere this box cannot reach.
 */
export const AI_ANCHOR_SOURCES = ['retention', 'replication', 'verify'] as const

export type AiAnchorSource = (typeof AI_ANCHOR_SOURCES)[number]

/** One persisted point a tenant's chain must still reach. */
export interface AuditAnchor {
  readonly tenantId: string
  readonly seq: number
  readonly checksum: string
  readonly source: AiAnchorSource
}

/**
 * Every anchor this deployment holds, minted only by {@link loadAnchorSet}.
 *
 * A `ReadonlyMap` keyed by tenant rather than a list, because what `reconcile` iterates is the KEYS:
 * an anchored tenant the walk never reached is the whole-tenant wipe, and no structure that only
 * lists the tenants the walk DID reach can express it.
 */
export interface AnchorSetShape {
  readonly byTenant: ReadonlyMap<string, AuditAnchor>
}

export type AnchorSet = { readonly [ANCHORED]: true } & AnchorSetShape

/** What a clean reconciliation says, and the only evidence an `intact` verdict can carry. */
export interface AnchorReconciliationShape {
  /** How many anchored tenants were reconciled against the walk. */
  readonly anchoredTenants: number
  /** The sources the anchors came from, so a reader can tell a receipt from a self-written mark. */
  readonly sources: readonly AiAnchorSource[]
  /** The highest seq any anchor claimed, which the walk reached or exceeded for every tenant. */
  readonly reachedThrough: ReadonlyMap<string, number>
}

/**
 * The branded reconciliation, which is the only evidence an `intact` verdict can carry.
 *
 * THE BRAND IS AN INTERSECTION AND NOT A MEMBER OF THE INTERFACE, which is a mechanical point with
 * one real consequence: a cast from the unbranded shape to the branded type is admitted, where a
 * cast from `{ ... }` to an interface that DECLARES a symbol member is refused as insufficient
 * overlap. So the mint is one `as` over a value the compiler has already checked the shape of,
 * which is `purge_intent.ts`'s arrangement and the reason its own scan exists.
 */
export type AnchorReconciliation = { readonly [RECONCILED]: true } & AnchorReconciliationShape

/** Where the walk got to, per tenant: what the fold contributes to a reconciliation. */
export interface ChainWalk {
  /** The highest contiguous, checksum-verified seq per tenant. Absent means the walk saw none. */
  readonly headByTenant: ReadonlyMap<string, number>
}

/**
 * What the chain itself says about each anchored tenant's anchor ROW.
 *
 * THE WALK CANNOT SUPPLY THIS AND THAT IS THE CORRECTION A FAILING WITNESS FORCED. A seeded verify
 * is bounded `seq > checkpoint.seq` in SQL so the read costs the tail rather than all history, so it
 * never sees the anchor's own row; seeding the walk's head from the checkpoint instead is CIRCULAR,
 * since the seed and the anchor are the same row of the same table. Measured: an anchor at seq 100
 * over a chain truncated to 40 certified itself and the verdict came back `intact`, which is the
 * exact false green this invariant exists to end, reintroduced by the incremental optimisation.
 *
 * So the evidence is a direct point read per anchored tenant, and it carries the stored CHECKSUM
 * rather than only existence, which is strictly stronger than "the walk got past seq N": it catches
 * a row rewritten at the anchor point, which a high-water mark alone cannot see.
 */
export interface AnchorEvidence {
  /** The stored checksum at each anchor's seq, or null when there is no such row. */
  readonly checksumAtAnchor: ReadonlyMap<string, string | null>
}

/**
 * Why a reconciliation refused. TWO members, and the second is a decision rather than a shape.
 *
 * `missing_head` is the anchor's row not being there: rows that were counted are gone, which is the
 * truncation and the wipe. `anchor_mismatch` is the row being there with a DIFFERENT checksum, which
 * is a rewrite at the anchor point. They are different facts and an operator does different things
 * about them, so they are different words: the first says look for what is missing, the second says
 * the mark and the chain disagree about a row that exists.
 */
export type AnchorMismatch = {
  readonly tenantId: string
  readonly seq: number
  readonly reason: 'missing_head' | 'anchor_mismatch'
}

/** A page source over the two checkpoint tables. The same tenancy pair the reader takes. */
export interface AnchorLoadDeps {
  getDb: () => Promise<AuditDb>
  connectionName: string
  schemaName: string
}

function rowsOf(res: unknown): Array<Record<string, unknown>> {
  if (Array.isArray(res)) return res as Array<Record<string, unknown>>
  const rows = (res as { rows?: unknown } | null)?.rows
  return Array.isArray(rows) ? (rows as Array<Record<string, unknown>>) : []
}

/**
 * Read every anchor this deployment holds, from the two checkpoint tables.
 *
 * THE DEAD READERS BECOME LIVE HERE, which is a by-product of the type change rather than a
 * separate repair: `readCheckpoints()` was referenced nowhere at all, not even by a spec, and
 * `readCheckpoint()` had a unit spec and zero production callers. The retention mark is the archive
 * command's, the replication mark is the replicate command's, and both are read in one pass because
 * a verdict assembled from two reads taken at different instants would report a lag that does not
 * exist.
 *
 * A HIGHER MARK WINS AND THE SOURCE FOLLOWS IT. A tenant can carry both, and they are different
 * claims: the retention mark says a segment was written to the operator's file, the replication mark
 * says rows are provably off this machine. The one that constrains the chain harder is the higher
 * seq, so that is the anchor, and `source` records which it was rather than averaging them into a
 * sentence neither supports.
 */
export async function loadAnchorSet(deps: AnchorLoadDeps): Promise<AnchorSet> {
  const client = (await deps.getDb()).connection(deps.connectionName)
  const retention = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_CHECKPOINT_TABLE)
  const replication = qualifyBackofficeTable(deps.schemaName, AI_AUDIT_REPLICATION_TABLE)

  const byTenant = new Map<string, AuditAnchor>()
  const take = (anchor: AuditAnchor) => {
    const held = byTenant.get(anchor.tenantId)
    if (held === undefined || anchor.seq > held.seq) byTenant.set(anchor.tenantId, anchor)
  }

  for (const row of rowsOf(
    // safe-sql: the table is qualified via qualifyBackofficeTable; no interpolated input.
    await client.rawQuery(`SELECT tenant_id, last_seq, last_checksum, source FROM ${retention}`)
  )) {
    take({
      tenantId: String(row.tenant_id),
      seq: Number(row.last_seq),
      checksum: String(row.last_checksum),
      // The column arrived with stub 0009 and older rows read NULL. `retention` is what they were:
      // the only writer of this table before the column existed was the archive command.
      source: anchorSourceFromDb(row.source, 'retention'),
    })
  }
  for (const row of rowsOf(
    // safe-sql: the table is qualified via qualifyBackofficeTable; no interpolated input.
    await client.rawQuery(
      `SELECT tenant_id, last_replicated_seq, head_checksum FROM ${replication}`
    )
  )) {
    take({
      tenantId: String(row.tenant_id),
      seq: Number(row.last_replicated_seq),
      checksum: String(row.head_checksum),
      source: 'replication',
    })
  }

  // THE MINT, and it is a cast because the brand is a TYPE-ONLY declaration: writing
  // `[ANCHORED]: true` as a property is a `ReferenceError` at runtime, which this module learned by
  // doing it. `check-ai-verify-anchored.mjs` is what holds that there is exactly one of these per
  // brand and that no other module writes either.
  return mintAnchorSet({ byTenant })
}

/**
 * Read a persisted source back as a known one.
 *
 * An unrecognised value falls back rather than being trusted, on the same footing
 * `fieldsVersionFromDb` stands on: a tampered word must not be able to make an anchor DESCRIBE
 * itself as something it is not, and the fallback is the weaker of the two claims.
 */
export function anchorSourceFromDb(raw: unknown, fallback: AiAnchorSource): AiAnchorSource {
  return (AI_ANCHOR_SOURCES as readonly string[]).includes(String(raw))
    ? (String(raw) as AiAnchorSource)
    : fallback
}

/**
 * Reconcile the anchors against the walk. **It iterates the ANCHOR SET'S KEYS, not the walk's.**
 *
 * That sentence is the mechanism. A fold over rows can only ever ask "is this row where it should
 * be", so a tenant that contributed NOTHING to an all-tenants sweep is invisible to it: the loop
 * body never runs for a tenant with no rows. Walking the anchors instead makes the absent tenant the
 * FIRST thing noticed, because its key is there and the walk has no head for it.
 *
 * Reaching BEYOND an anchor is fine and is the normal state: an anchor is a high-water mark and the
 * chain grows past it between runs. Reaching short of one is `missing_head`, and it has no benign
 * reading: a mark that cannot be reached says rows that were counted are not there.
 */
export function reconcile(
  anchors: AnchorSet,
  walk: ChainWalk,
  evidence: AnchorEvidence
):
  | { readonly ok: true; readonly reconciliation: AnchorReconciliation }
  | { readonly ok: false; readonly mismatch: AnchorMismatch } {
  const reachedThrough = new Map<string, number>()
  const sources = new Set<AiAnchorSource>()

  for (const [tenantId, anchor] of anchors.byTenant) {
    const atAnchor = evidence.checksumAtAnchor.get(tenantId) ?? null
    if (atAnchor === null) {
      return { ok: false, mismatch: { tenantId, seq: anchor.seq, reason: 'missing_head' } }
    }
    if (atAnchor !== anchor.checksum) {
      return { ok: false, mismatch: { tenantId, seq: anchor.seq, reason: 'anchor_mismatch' } }
    }
    // The walk's own head where it reached one, and the anchor's seq otherwise: a tenant whose
    // chain has nothing above its anchor is the ordinary up-to-date case, not a short walk.
    reachedThrough.set(tenantId, Math.max(walk.headByTenant.get(tenantId) ?? 0, anchor.seq))
    sources.add(anchor.source)
  }

  return {
    ok: true,
    // The second mint, and the only producer of the evidence an `intact` verdict carries.
    reconciliation: mintReconciliation({
      anchoredTenants: anchors.byTenant.size,
      sources: [...sources],
      reachedThrough,
    }),
  }
}

/**
 * The two places a brand is written in this package, and they are both here.
 *
 * Each takes the UNBRANDED shape, so the compiler has already checked everything except the claim
 * itself, and the claim is the one thing a type cannot check: somebody has to make it once. Keeping
 * that once inside these two functions, with `check-ai-verify-anchored.mjs` banning the spelling
 * anywhere else, is what the sole-constructor rule buys. It is the same arrangement
 * `purge_intent.ts` uses, for the same reason and with the same residue.
 */
function mintAnchorSet(shape: AnchorSetShape): AnchorSet {
  return shape as AnchorSet
}

function mintReconciliation(shape: AnchorReconciliationShape): AnchorReconciliation {
  return shape as AnchorReconciliation
}

/**
 * The anchor set narrowed to ONE tenant, for a single-tenant verify.
 *
 * It is a minting operation and lives here for that reason: a `--tenant` run reads only that
 * tenant's rows, so every other anchored tenant has no walk and no evidence, and reconciling
 * against them would report `missing_head` for every tenant the operator did not ask about. The
 * narrowing is deliberate rather than incidental, which is why it is a named function with this
 * paragraph instead of a filter at the call site: what it costs is that a single-tenant verify says
 * nothing about the rest of the fleet, and the all-tenants sweep is what covers them.
 */
export function scopeAnchorsTo(anchors: AnchorSet, tenantId: string): AnchorSet {
  const one = anchors.byTenant.get(tenantId)
  return mintAnchorSet({
    byTenant: new Map(one ? [[tenantId, one]] : []),
  })
}

/** Whether this deployment holds any anchor at all. An empty set is `unanchored`, never `intact`. */
export function isAnchored(anchors: AnchorSet): boolean {
  return anchors.byTenant.size > 0
}
