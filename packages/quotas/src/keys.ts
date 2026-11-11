/**
 * The quota keyspace and the three atomic scripts the reservation engine runs.
 *
 * CARRIED from the frozen kernel's `src/services/quota/keys.ts`, which is a `departs` row of
 * `CARRY-MANIFEST.md` naming this package. Two things are left behind and one is changed:
 *
 *  - `QUOTA_CONSUME_LUA` and `tenantKeyPattern` do not land, because they belong to `consume`,
 *    `track` and `reset`, which no consumer in this tree calls. They are wave 10's with the
 *    rest of the engine.
 *  - `periodToday` no longer uses luxon. `toISOString` is UTC by definition and its first ten
 *    characters are the same `yyyy-MM-dd` luxon's format string produced, so the KEY FORMAT is
 *    byte-identical and no other reader of this keyspace can drift. What it buys is one fewer
 *    required peer on a package whose whole job is one Redis round trip.
 *
 * This module imports NOTHING, so it can be read and unit-tested by a process that has not
 * booted an app, which is where the key formats have to be assertable: `reset` depends on them
 * through a wildcard scan and the settle and read paths have to agree on them exactly.
 */

/** Rolling-day counter TTL: 48 hours, long enough for the previous UTC day's key to survive. */
export const ROLLING_TTL_SECONDS = 60 * 60 * 48

/**
 * How long a hold survives without being settled, in milliseconds. A live stream refreshes its
 * hold on every settle, so this only bounds a CRASHED stream's stranded budget: the expiry is
 * what reclaims an orphan left behind by a process that died mid-stream. A host overrides it
 * with `config.plans.reservationTtlMs`.
 */
export const DEFAULT_RESERVATION_TTL_MS = 120_000

/** The 48 hour GC backstop, in milliseconds, for a fully idle tenant's holds set and amount hash. */
export const RESERVATION_CONTAINER_TTL_MS = ROLLING_TTL_SECONDS * 1000

/**
 * The UTC calendar day an instant falls in. The counter resets at 00:00 UTC rather than on a
 * sliding window, so a tenant can spend its daily allowance on each side of midnight UTC.
 *
 * THE INSTANT IS A PARAMETER AND THAT IS NOT A CONVENIENCE. The frozen signature read the clock
 * itself, and a spec for it could only compute its expectation with the same expression the
 * function used, so a mutant that swapped the UTC derivation for a local one survived: the witness
 * mirrored the implementation, and on a host whose offset is small the two agree for most of the
 * day anyway. With the instant passed in, a fixed one pins the property.
 */
export function periodToday(at: Date = new Date()): string {
  return at.toISOString().slice(0, 10)
}

/**
 * The committed counter for an explicit UTC day.
 *
 * `settle` reuses the reservation's RESERVE-TIME day, so a stream that crosses 00:00 UTC keeps
 * charging the bucket it reserved against instead of splitting across the midnight boundary.
 */
export function committedKey(tenantId: string, day: string, quota: string): string {
  return `quota:${tenantId}:${day}:${quota}`
}

/** The committed counter for the day an instant falls in, which is what a usage read looks at first. */
export function rollingKey(tenantId: string, quota: string, at: Date = new Date()): string {
  return committedKey(tenantId, periodToday(at), quota)
}

/** The externally reported snapshot value, for a quota like seats or stored bytes. */
export function snapshotKey(tenantId: string, quota: string): string {
  return `quota:${tenantId}:snap:${quota}`
}

/** The sorted set of a tenant's live holds for one day and quota, scored by expiry. */
export function holdsKey(tenantId: string, day: string, quota: string): string {
  return `${committedKey(tenantId, day, quota)}:holds`
}

/** The hash of `worst:settled` records for a tenant's live holds. */
export function amtKey(tenantId: string, day: string, quota: string): string {
  return `${committedKey(tenantId, day, quota)}:amt`
}

/** The operator-global committed counter, shared across every tenant. */
export function opCommittedKey(day: string, quota: string): string {
  return `quota:op:${day}:${quota}`
}

/** The operator-global holds set. */
export function opHoldsKey(day: string, quota: string): string {
  return `${opCommittedKey(day, quota)}:holds`
}

/** The operator-global amount hash. */
export function opAmtKey(day: string, quota: string): string {
  return `${opCommittedKey(day, quota)}:amt`
}

/**
 * Atomic reserve. HOLDS `worstCase` against BOTH the per-tenant daily budget AND the
 * operator-global ceiling, both or neither: if either would be exceeded, nothing is committed.
 * Reaps expired holds first, then derives the outstanding reserved amount from the live
 * members, so no scalar counter can leak.
 *
 * KEYS[1] tenant committed   KEYS[2] tenant holds   KEYS[3] tenant amt
 * KEYS[4] op committed       KEYS[5] op holds       KEYS[6] op amt
 * ARGV[1] tenant limit (-1 = unlimited)   ARGV[2] op limit (-1 = disabled)
 * ARGV[3] worstCase, a positive integer    ARGV[4] holdId   ARGV[5] now(ms)
 * ARGV[6] reservationTtl(ms)               ARGV[7] containerTtl(ms)
 * returns \{1, tEff, oEff\} placed, \{0, tEff, oEff, 't'|'g'\} refused, \{-1\} duplicate id
 */
export const QUOTA_RESERVE_LUA = `
local tLimit = tonumber(ARGV[1])
local oLimit = tonumber(ARGV[2])
local worst  = tonumber(ARGV[3])
local holdId = ARGV[4]
local now    = tonumber(ARGV[5])
local resTtl = tonumber(ARGV[6])
local ctTtl  = tonumber(ARGV[7])

if redis.call('ZSCORE', KEYS[2], holdId) then return {-1} end

local function reapAndSum(holdsK, amtK)
  -- Exclusive boundary: a member whose score EQUALS now is still live this
  -- instant (its ttl has not strictly elapsed), so only score < now is reaped.
  -- This keeps a degenerate reservationTtl of 0 from self-reaping into an
  -- over-grant.
  local dead = redis.call('ZRANGEBYSCORE', holdsK, '-inf', '(' .. now)
  if #dead > 0 then
    redis.call('ZREMRANGEBYSCORE', holdsK, '-inf', '(' .. now)
    local i = 1
    while i <= #dead do
      local j = math.min(i + 499, #dead)
      redis.call('HDEL', amtK, unpack(dead, i, j))
      i = j + 1
    end
  end
  local sum = 0
  local live = redis.call('ZRANGE', holdsK, 0, -1)
  for k = 1, #live do
    local rec = redis.call('HGET', amtK, live[k])
    if rec then
      local sep = string.find(rec, ':', 1, true)
      if sep then
        sum = sum + (tonumber(string.sub(rec, 1, sep - 1)) - tonumber(string.sub(rec, sep + 1)))
      end
    end
  end
  return sum
end

local tEff = tonumber(redis.call('GET', KEYS[1]) or '0') + reapAndSum(KEYS[2], KEYS[3])
local oEff = 0
if oLimit >= 0 then
  oEff = tonumber(redis.call('GET', KEYS[4]) or '0') + reapAndSum(KEYS[5], KEYS[6])
end

if tLimit >= 0 and (tEff + worst) > tLimit then return {0, tEff, oEff, 't'} end
if oLimit >= 0 and (oEff + worst) > oLimit then return {0, tEff, oEff, 'g'} end

local score = now + resTtl
local rec = worst .. ':0'
redis.call('ZADD', KEYS[2], score, holdId)
redis.call('HSET', KEYS[3], holdId, rec)
redis.call('PEXPIRE', KEYS[2], ctTtl)
redis.call('PEXPIRE', KEYS[3], ctTtl)
if oLimit >= 0 then
  redis.call('ZADD', KEYS[5], score, holdId)
  redis.call('HSET', KEYS[6], holdId, rec)
  redis.call('PEXPIRE', KEYS[5], ctTtl)
  redis.call('PEXPIRE', KEYS[6], ctTtl)
end
return {1, tEff + worst, oEff + worst}
`.trim()

/**
 * Monotonic cumulative settle. The caller passes the TOTAL used so far for a hold; the delta
 * since the prior settle is committed and the value is clamped to `[0, worst]`, so a
 * misreporting provider can never over-settle past the hold. A repeated or smaller total is a
 * no-op. A live hold refreshes its expiry, bounded to `now + reservationTtl` and never
 * accumulating. A hold already reaped by TTL returns a minus one, which is a benign no-op, since a
 * crashed stream is never charged.
 *
 * KEYS[1] tenant committed   KEYS[2] tenant holds   KEYS[3] tenant amt
 * KEYS[4] op committed       KEYS[5] op holds       KEYS[6] op amt
 * ARGV[1] cumulativeUsed     ARGV[2] now(ms)        ARGV[3] reservationTtl(ms)
 * ARGV[4] committedTtl(sec)  ARGV[5] opEnabled(1|0) ARGV[6] holdId
 * returns \{delta, newSettled, worst\}, or \{-1, 0, 0\} if the hold is gone
 */
export const QUOTA_SETTLE_LUA = `
local used   = tonumber(ARGV[1]) or 0
local now    = tonumber(ARGV[2])
local resTtl = tonumber(ARGV[3])
local ttlSec = tonumber(ARGV[4])
local opOn   = tonumber(ARGV[5])
local holdId = ARGV[6]

local rec = redis.call('HGET', KEYS[3], holdId)
if not rec then return {-1, 0, 0} end
local sep = string.find(rec, ':', 1, true)
if not sep then return {-1, 0, 0} end
local worst = tonumber(string.sub(rec, 1, sep - 1))
local prev  = tonumber(string.sub(rec, sep + 1))

if used < 0 then used = 0 end
if used > worst then used = worst end

-- Gate the operator side on ITS OWN live member. The op holds/amt are shared
-- across tenants, so another tenant's reserve can reap this hold's op member
-- (once its score passes) while this tenant's own amt still survives; charging
-- the shared op counter then would inflate the ceiling permanently.
local opLive = opOn == 1 and redis.call('ZSCORE', KEYS[5], holdId)

local score = now + resTtl
if used <= prev then
  redis.call('ZADD', KEYS[2], 'XX', score, holdId)
  if opLive then redis.call('ZADD', KEYS[5], 'XX', score, holdId) end
  return {0, prev, worst}
end

local delta = used - prev
local newRec = worst .. ':' .. used
redis.call('INCRBY', KEYS[1], delta)
redis.call('EXPIRE', KEYS[1], ttlSec)
redis.call('HSET', KEYS[3], holdId, newRec)
redis.call('ZADD', KEYS[2], 'XX', score, holdId)
if opLive then
  redis.call('INCRBY', KEYS[4], delta)
  redis.call('EXPIRE', KEYS[4], ttlSec)
  redis.call('HSET', KEYS[6], holdId, newRec)
  redis.call('ZADD', KEYS[5], 'XX', score, holdId)
end
return {delta, used, worst}
`.trim()

/**
 * Idempotent release. Drops the hold from both structures, freeing the unused remainder, which
 * is `worst` minus what was settled. A second call finds no member and frees 0, so a streaming
 * `finally` is safe under a double abort, where a client disconnect and a timeout both fire.
 *
 * KEYS[1] tenant holds   KEYS[2] tenant amt
 * KEYS[3] op holds       KEYS[4] op amt
 * ARGV[1] holdId         ARGV[2] opEnabled(1|0)
 * returns \{freed\}
 */
export const QUOTA_RELEASE_LUA = `
local holdId = ARGV[1]
local opOn = tonumber(ARGV[2])
local rec = redis.call('HGET', KEYS[2], holdId)
local freed = 0
if rec then
  local sep = string.find(rec, ':', 1, true)
  if sep then
    freed = tonumber(string.sub(rec, 1, sep - 1)) - tonumber(string.sub(rec, sep + 1))
    if freed < 0 then freed = 0 end
  end
  redis.call('ZREM', KEYS[1], holdId)
  redis.call('HDEL', KEYS[2], holdId)
end
-- The operator hold gets its own guard, OUTSIDE the tenant 'if rec' block: after
-- reset(tenant) DELs the tenant keys mid-stream the tenant rec is gone, but the
-- shared op hold must still be released so it stops consuming the ceiling.
if opOn == 1 and redis.call('HGET', KEYS[4], holdId) then
  redis.call('ZREM', KEYS[3], holdId)
  redis.call('HDEL', KEYS[4], holdId)
end
return {freed}
`.trim()
