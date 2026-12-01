import { emitIsthmusEvent } from '../../isthmus/audit.js'
import { isthmusEntry } from '../../isthmus/registry.js'
import { tenancy } from '../../tenancy.js'
import type { LogOptions } from '../audit_log_service.js'

/**
 * The audit action recorded for every tenant-scope bypass, READ OFF THE REGISTRY ROW.
 *
 * WRM-04 requires that the `action` this module writes is `row.event` and "never a second constant",
 * and until 2026-12-01 this was that second constant: the literal `'scope:bypass'` lived here and an
 * independently hand-typed `event` lived on the row, so the two could disagree and nothing could
 * notice. They did disagree the moment `09-isthmus.md` section 1a decided the rename, which is how a
 * document and a shipped constant ended up naming the same event two ways for eleven weeks.
 *
 * Deriving it is half the mechanism and the other half is in `registry.ts`: `IsthmusEventName` has
 * no legacy arm any more, so the old spelling does not typecheck on any row and the rename cannot be
 * half-reverted. What this constant is for now is the ONE place a reader looks to see which column
 * value a bypass row carries, and it cannot drift from the taxonomy because it IS the taxonomy's
 * value.
 */
export const SCOPE_BYPASS_ACTION = isthmusEntry('audit.scope_bypass').event

// In-process fixed-window rate limit so a burst of bypasses (a loop calling
// unscoped() per tenant) cannot flood the audit log. Deliberately NOT
// Redis-backed: auditing a bypass must never depend on, or fail closed on, Redis.
// A per-process cap is enough to bound volume; the window resets lazily.
const WINDOW_MS = 10_000
const MAX_PER_WINDOW = 50
let windowStart = 0
let countInWindow = 0
let suppressedInWindow = 0

/**
 * What a closed window suppressed, waiting to be reported on the next row that is written.
 *
 * THIS IS THE READER `suppressedInWindow` NEVER HAD. The cross-tenant review measured it on the old
 * tree: the counter was written at four lines and read at NONE, so every bypass past the fiftieth in
 * a window was neither recorded nor counted anywhere an operator could reach, and the registry row's
 * promise that a cross-tenant escape is "never invisible" was false above that rate. It is the R4
 * shape this repository is named after, a value resolved and maintained with care and consumed by
 * nobody, sitting underneath a security promise.
 *
 * The limiter STAYS, for the reason its own comment gives: a flood must not be able to turn the audit
 * log into the denial of service it is there to record. What changes is that its dropped count
 * becomes an OUTCOME rather than a statistic. When a window with a non-zero count rolls over the
 * total is held here, and the next bypass row that is actually written carries it, so a flood is one
 * row saying how many it stands for instead of fifty rows and a silence.
 *
 * It accumulates rather than overwrites, because consecutive flooded windows would otherwise report
 * only the last one, and the quantity an operator needs is how many bypasses went unrecorded since
 * somebody last saw a row, not how many went unrecorded in whichever window happened to close last.
 */
let droppedAwaitingReport = 0

/**
 * Whether a bypass audit should be emitted now, under the fixed-window cap.
 * Pure-ish (takes `now`) so the limiter is unit-testable without faking time.
 */
export function allowScopeBypassAudit(now: number): boolean {
  if (now - windowStart >= WINDOW_MS) {
    // The rollover is the only place a window's suppressed count is final, so it is the only place
    // it can be handed on. Reading it at emit time instead would report the count of the window
    // still being filled, which is a number that has not finished happening.
    droppedAwaitingReport += suppressedInWindow
    windowStart = now
    countInWindow = 0
    suppressedInWindow = 0
  }
  if (countInWindow >= MAX_PER_WINDOW) {
    suppressedInWindow++
    return false
  }
  countInWindow++
  return true
}

/**
 * Take what closed windows suppressed, clearing it, so the count is reported exactly once.
 *
 * Taking rather than peeking is deliberate: a bypass row carrying a dropped count is the record that
 * those bypasses happened, so leaving the count in place would make the next row claim them again
 * and an operator counting rows would over-report. A caller that takes the count and then fails to
 * write its row loses it, which is the correct trade under WRM-04's fail-open posture and is why the
 * take happens after the limiter admits the event rather than before.
 */
export function takeDroppedScopeBypassCount(): number {
  const dropped = droppedAwaitingReport
  droppedAwaitingReport = 0
  return dropped
}

/** Test seam: reset the in-process limiter so a spec starts from a clean window. */
export function __resetScopeBypassAuditRateLimit(): void {
  windowStart = 0
  countInWindow = 0
  suppressedInWindow = 0
  droppedAwaitingReport = 0
}

/**
 * The audit entry for a scope bypass. Single-sources the action + metadata shape
 * so the emit path and its tests never drift. The `reason` is the caller's
 * attribution (`unscoped(fn, { reason })`); the tenant context is whatever was
 * active when the bypass opened.
 *
 * `dropped` is what closed windows suppressed and defaults to zero, and the key is ABSENT rather
 * than zero when nothing was dropped. That asymmetry is the point: a row carrying
 * `droppedInPreviousWindows: 0` would make an operator's query for flooded windows match every row
 * ever written, so the key's presence is the signal and its value is the magnitude.
 */
export function scopeBypassEntry(
  reason: string | undefined,
  tenantId: string | null,
  dropped = 0
): LogOptions {
  return {
    action: SCOPE_BYPASS_ACTION,
    tenantId,
    actorType: 'system',
    metadata:
      dropped > 0
        ? { reason: reason ?? null, droppedInPreviousWindows: dropped }
        : { reason: reason ?? null },
  }
}

function currentTenantIdSafe(): string | null {
  try {
    return tenancy.currentId() ?? null
  } catch {
    return null
  }
}

/**
 * Resolve the audit service, or answer `null` because this process has no booted container.
 *
 * THIS FUNCTION IS WRM-04'S WHOLE MECHANISM AND ITS RETURN TYPE IS THE CONTROL. The invariant asks
 * that "the container is not booted" and "the write failed" be separated "by control flow rather
 * than by inspecting an error", and the way that becomes true is that only ONE of them is inside a
 * try at the call site below. An unbooted container is a unit test and is not a finding, so it comes
 * back as `null` through a return and never as an exception; a failed write is a finding and is the
 * only thing the caller's catch can therefore be about.
 *
 * The alternative that was NOT taken is worth naming because it is the obvious one: catching both
 * and discriminating on the error's shape. That is what the old code was one step away from, it
 * re-reads a condition the caller already knew by construction, and it fails the moment AdonisJS
 * changes an error message. A `null` from a declared seam cannot be mistaken for a write failure by
 * any later edit, which is the difference between a control and a convention.
 *
 * The imports stay DYNAMIC, which is not laziness: `@adonisjs/core/services/app` throws on import in
 * a process with no app, so a static import here would make this module unimportable in exactly the
 * unit-test process whose silence this function exists to produce. That is EGR-06's subject and the
 * same reason `sdk/guard_audit.ts` resolves its event class lazily, where its docblock calls this
 * arrangement "the recordScopeBypass pattern" by name.
 */
async function resolveAuditSink(): Promise<{ log: (o: LogOptions) => Promise<unknown> } | null> {
  try {
    const { default: app } = await import('@adonisjs/core/services/app')
    const { default: AuditLogService } = await import('../audit_log_service.js')
    return await app.container.make(AuditLogService)
  } catch {
    // No booted container. A unit test, and deliberately not an event: emitting here would make
    // every unit test in every host that imports sol report a security finding.
    return null
  }
}

/**
 * Best-effort, rate-limited emission of a scope-bypass audit event. Never throws
 * and only does a single audit write: auditing a bypass must not be able to break
 * a legitimate cross-tenant operation.
 *
 * WHAT THE BARE CATCH COST, since this function's shape is the repair. Until 2026-12-01 the whole
 * body sat in one try with `catch {}` and the comment "auditing must never break a legitimate
 * bypass", which is true of the bypass and says nothing about the write. So a failed append was
 * indistinguishable from an unbooted container and both were silent, and the row this module backs
 * promises that a cross-tenant escape is "never invisible". That promise was false on any host whose
 * append was refused, with no event, no metric and no log line.
 *
 * AND IT WAS NOT HYPOTHETICAL. `AuditLogService.log()` throws when the append function returns no
 * row, which it documents as a failed append rather than an empty one, and `13-audit-worm.md`'s
 * wave 8 opens on the finding that no renderer in this tree emits the owner-scoped `INSERT` policy
 * WRM-11's statement requires: under `FORCE ROW LEVEL SECURITY` the engine admits an `INSERT` only
 * under a policy applicable to it, so on a default host every append to either chain table is
 * refused, `sol_audit_append`'s own included. The old catch is what made that refusal silent, which
 * is why WRM-04 is early in the fix order and why it is the only invariant in that document which
 * makes an existing promise true rather than making a good control better.
 */
export async function recordScopeBypass(reason?: string): Promise<void> {
  if (!allowScopeBypassAudit(Date.now())) return

  const audit = await resolveAuditSink()
  if (audit === null) return

  // The take sits after the limiter and after the resolve, so a count is only consumed by a row that
  // is about to be attempted. See `takeDroppedScopeBypassCount`.
  await appendBypassRow(audit, reason, takeDroppedScopeBypassCount())
}

/**
 * Write one bypass row through a resolved sink, reporting a failure instead of swallowing it.
 *
 * EXPORTED SO THE FAILURE ARM HAS A WITNESS AT ALL, which is the one thing about this repair that
 * could not be arranged by writing it well. `13-audit-worm.md`'s acceptance asks that
 * "`recordScopeBypass` with a broken sink emits `audit.sink_write_failed` and the `unscoped()` call
 * still succeeds", and in a unit process that is unreachable through `recordScopeBypass`: there is no
 * booted container, so `resolveAuditSink` answers `null` and the function returns before any write.
 * The arm would have been a branch nobody could enter, which is `06-isolation.md`'s ISO-04 shape and
 * the reason this repository's conventions say a guard must also be checked for REACHABILITY and not
 * only for going red. Splitting the write out is what makes the oracle able to hold it, and the
 * alternative, a seam on the resolver that lets a spec inject a sink, was refused: it would put a
 * test-only door in front of the one resolution whose failure is supposed to be silent.
 *
 * It also makes WRM-04's "no single catch covers both" true by construction rather than by reading.
 * There are two catches now, in two functions, and each is about exactly one condition: the one in
 * `resolveAuditSink` can only be an unbooted container and the one here can only be a failed write.
 * Neither is in a position to absorb the other's case, which is what the invariant asks for, and the
 * old single `catch {}` could not have been fixed by narrowing because both conditions were inside
 * the same try.
 */
export async function appendBypassRow(
  audit: { log: (o: LogOptions) => Promise<unknown> },
  reason: string | undefined,
  dropped: number
): Promise<void> {
  try {
    await audit.log(scopeBypassEntry(reason, currentTenantIdSafe(), dropped))
  } catch {
    // THE ONE CONDITION THIS CATCH CAN BE ABOUT. Fail-open on the bypass itself, which WRM-04's fail
    // posture requires: a legitimate `unscoped()` must not break because auditing failed. What is
    // new is that it is no longer silent. `emitIsthmusEvent` is synchronous and never throws, so
    // there is no second failure to handle here.
    emitIsthmusEvent('audit.sink_write_failed', {
      metadata: { reason: reason ?? null, droppedInPreviousWindows: dropped },
    })
  }
}
