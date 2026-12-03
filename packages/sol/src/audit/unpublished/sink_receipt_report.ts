import { emitIsthmusEvent } from '../../isthmus/audit.js'
import { parseAuditSinkReceipt, type AuditSinkReceipt } from '../audit_sink_receipt.js'

/**
 * WRM-06. Read one destination's answer and report it, returning the receipt the fan-out counts.
 *
 * THE RECEIPT WAS DISCARDED BEFORE THIS AND THAT IS THE DEFECT. The carried fan-out awaited
 * `destination.write(entry)` and looked only at whether the promise rejected, which is all a
 * `Promise<void> | void` could tell it: a sink whose remote REFUSED the row and a sink that stored it
 * were the same outcome, and nothing anywhere said which. Every non-`accepted` answer is reported
 * with its own reason now, per discipline rule six, so an off-box anchor that was never acknowledged
 * cannot be mistaken for one that was.
 *
 * EVERY VALUE GOES THROUGH THE PARSER AND NOT THE TYPE, because a host may be plain JavaScript:
 * `assertRegistrable` checks a name, a `typeof` and a contract version, so a sink declaring contract
 * `2` and returning `undefined` registers and `receipt.kind` reads `undefined`. The parser turns that
 * into `malformed-receipt`, a member of the rejection vocabulary rather than a fourth path, so there
 * is one shape to report.
 *
 * IT LIVES IN `unpublished/` AND IS EXPORTED, AND BOTH HALVES ARE WRM-04's PRECEDENT IN THIS SAME
 * FILE FAMILY. Exported, because `#fanOut` reaches the registry through `app.container.make`, so in
 * a unit process there is no container, the fan-out returns before any destination is called, and
 * every branch below would have had NO witness at all. Unpublished, because a function whose reason
 * to be exported is a test must not grow sol's ABI: it sat in `audit_log_service.ts` for one run of
 * the golden, which printed it on `/audit`, and that is a test-only door on a published surface and
 * a symbol ABI-04 would later report as imported by nobody. `appendBypassRow` is the same shape and
 * the same directory, one invariant over.
 *
 * THE REST OF WRM-04's REASONING APPLIES UNCHANGED. `#fanOut` reaches the registry
 * through `app.container.make`, so in a unit process there is no container, the fan-out returns
 * before any destination is called, and every branch below would have had NO witness at all: that is
 * the inert-witness shape, and it is how `appendBypassRow` came to be exported one commit family
 * over. A seam on the container was refused for the same reason it was there: it puts a test-only
 * door in front of the one resolution whose failure must stay silent. This function takes the three
 * values it needs and nothing else, so a spec drives all four outcomes with no application.
 */
export function reportSinkReceipt(
  destination: string,
  row: { readonly tenantId: string | null; readonly action: string },
  value: unknown
): AuditSinkReceipt {
  const receipt = parseAuditSinkReceipt(value)
  if (receipt.kind === 'accepted') return receipt
  if (receipt.kind === 'deferred') {
    emitIsthmusEvent('audit.sink_deferred', {
      tenantId: row.tenantId,
      metadata: {
        destination,
        action: row.action,
        retryAfterMs: String(receipt.retryAfterMs),
      },
    })
    return receipt
  }
  emitIsthmusEvent('audit.sink_rejected', {
    tenantId: row.tenantId,
    metadata: { destination, action: row.action, reason: receipt.reason },
  })
  return receipt
}
