import { BaseCommand, flags } from '@adonisjs/core/ace'
import type { CommandOptions } from '@adonisjs/core/types/ace'
import { getConfig } from '@adonisjs-lasagna/sol'
import { createWriteStream } from 'node:fs'
import { once } from 'node:events'
import type { Writable } from 'node:stream'
import AiAuditReader from '../ai_audit_reader.js'
import { auditEntryToRecord, csvHeader, toCsvRow, toNdjsonLine } from '../ai_audit_export.js'
import { parseCommandBounds } from '../audit_query.js'
import {
  planCheckpointAdvance,
  type CheckpointPlanKind,
  type CheckpointStandoff,
  type CheckpointWriteOutcome,
} from '../checkpoint_advance.js'

/**
 * Archive a tenant's AI audit segment, the DEFAULT retention path that
 * PRUNES NOTHING. It (1) verifies the tenant's chain, refusing if it is already broken;
 * (2) exports the segment to the operator's WORM/SIEM file in chain order; (3) persists
 * a signed high-water-mark checkpoint `{ tenantId, lastSeq, lastChecksum }` into the
 * additive `ai_audit_checkpoints` table. No `ai_audit_logs` row is ever touched, so the
 * append-only invariant holds and a later incremental verify seeds from the checkpoint.
 *
 * Physical pruning (partition DETACH) is a SEPARATE, superuser-gated, off-by-default
 * path and is deliberately NOT wired here: most hosts should archive-and
 * -keep. Fail-closed: the checkpoint is written only after the export succeeds and the
 * chain verifies, because detaching or trusting a segment that was never anchored would
 * silently destroy evidence.
 */
export default class AiAuditArchive extends BaseCommand {
  static readonly commandName = 'tenant:ai:audit:archive'
  static readonly description =
    'Archive a tenant AI audit segment: verify, export to WORM/SIEM in chain order, then advance a signed checkpoint (prunes nothing)'
  static readonly options: CommandOptions = { startApp: true }

  @flags.string({
    flagName: 'tenant',
    description: 'Tenant (uuid) to archive (required; a checkpoint is per-tenant)',
  })
  declare tenant?: string

  @flags.string({
    flagName: 'from',
    description: 'ISO 8601 lower bound on occurred_at (inclusive)',
  })
  declare from?: string

  @flags.string({ flagName: 'to', description: 'ISO 8601 upper bound on occurred_at (inclusive)' })
  declare to?: string

  @flags.string({
    flagName: 'format',
    default: 'ndjson',
    description: 'Export format: ndjson | csv',
  })
  declare format: string

  @flags.string({ flagName: 'out', description: 'The WORM/SIEM destination file (required)' })
  declare out?: string

  async run() {
    const ai = getConfig().ai
    if (!ai || ai.audit?.enabled === false) {
      this.logger.log('AI audit is disabled (config.ai.audit.enabled = false); nothing to archive.')
      return
    }
    if (!this.tenant) {
      this.logger.error('--tenant <uuid> is required (a checkpoint is per-tenant).')
      this.exitCode = 1
      return
    }
    if (!this.out) {
      this.logger.error('--out <file> is required (the durable WORM/SIEM destination).')
      this.exitCode = 1
      return
    }
    const format = this.format.toLowerCase()
    if (format !== 'ndjson' && format !== 'csv') {
      this.logger.error(`Unknown --format "${this.format}". Use "ndjson" or "csv".`)
      this.exitCode = 1
      return
    }

    // The bounds are parsed BEFORE anything is opened or read, because a mistyped date should cost
    // an operator a line rather than a half-written file. A1 brands them, so this is not
    // politeness: `exportStream` takes `IsoInstant` and a raw flag does not compile.
    const bounds = parseCommandBounds({ from: this.from, to: this.to })
    if (!bounds.ok) {
      this.logger.error(bounds.reason)
      this.exitCode = 1
      return
    }

    const reader = await this.app.container.make(AiAuditReader)

    // 1. Verify before archiving: never anchor a chain that is already broken.
    //
    // THE VERIFY MOVED TO THE READER AND THE VERDICT IS A WORD NOW, which changes what this refusal
    // can say. `broken` refuses, as it always did, and `unanchored` does NOT: a deployment with no
    // anchor is exactly the deployment this command is about to give one, so refusing here would
    // make the first archive run of every host impossible. That is the one place in this rail where
    // `unanchored` is a reason to proceed rather than a reason to stop.
    const verify = await reader.verifyChain(this.tenant)
    if (verify.verdict === 'broken') {
      this.logger.error(
        `Refusing to archive tenant ${this.tenant}: the chain is BROKEN at seq ` +
          `${verify.break.seq} (${verify.break.reason}). Investigate the tamper before archiving.`
      )
      this.exitCode = 1
      return
    }

    // 2. Export the segment in chain order, tracking the high-water mark.
    const stream: Writable = createWriteStream(this.out)
    let streamError: Error | undefined
    stream.on('error', (err: Error) => {
      streamError = err
    })
    const write = async (chunk: string) => {
      if (streamError) throw streamError
      if (!stream.write(chunk)) await once(stream, 'drain')
    }

    let count = 0
    let lastSeq = 0
    let lastChecksum: string | null = null
    try {
      if (format === 'csv') await write(`${csvHeader()}\n`)
      for await (const batch of reader.exportStream({
        tenantId: this.tenant,
        ...bounds.bounds,
      })) {
        for (const entry of batch) {
          const record = auditEntryToRecord(entry)
          await write(format === 'csv' ? `${toCsvRow(record)}\n` : `${toNdjsonLine(record)}\n`)
          lastSeq = entry.seq
          lastChecksum = entry.checksum
          count++
        }
      }
      stream.end()
      await new Promise<void>((resolve, reject) => {
        stream.on('finish', () => resolve())
        stream.on('error', reject)
      })
    } catch (error: any) {
      stream.destroy()
      this.logger.error(`AI audit archive export failed: ${error?.message ?? 'unknown'}`)
      this.exitCode = 1
      return
    }

    if (count === 0 || lastChecksum === null) {
      this.logger.log(
        `No rows in the requested segment for tenant ${this.tenant}; no checkpoint written.`
      )
      return
    }

    // 3. Advance the signed checkpoint (additive; never a chain row), through the plan.
    //
    // THE EXPORT IS THE OPERATOR'S DELIVERABLE AND IT IS ALREADY WRITTEN, which is why a
    // backdated run still gets its file and then reads a line saying the mark did not move. The
    // alternative, refusing the whole command, would mean an operator cannot export an old window
    // at all, and the export is not what the attack rewinds.
    const archived = `Archived ${count} row(s) for tenant ${this.tenant} to ${this.out} (${format}). No rows were pruned.`
    const plan = planCheckpointAdvance(await reader.readCheckpoint(this.tenant), {
      seq: lastSeq,
      checksum: lastChecksum,
    })

    if (plan.kind === 'advance') {
      const wrote = await reader.advanceCheckpoint(this.tenant, plan.advance, 'retention')
      this.logger.log(`${archived} ${CHECKPOINT_WRITE_LINES[wrote](plan.from, plan.advance.seq)}`)
      if (wrote !== 'written') this.exitCode = 1
      return
    }

    this.logger.log(`${archived} ${CHECKPOINT_REFUSAL_LINES[plan.kind](plan)}`)
    if (plan.kind === 'rewind') this.exitCode = 1
  }
}

/**
 * One operator line per outcome that is NOT an advance, as a `Record` over the closed vocabulary
 * minus the arm the command narrows itself.
 *
 * The point is what does NOT compile. A fourth plan kind fails the build here, because `Exclude`
 * is taken over the same closed array the planner returns, and so does a kind whose line somebody
 * forgot. A `switch` would have absorbed either in a `default:` arm and printed whatever that arm
 * says, which on this subject is "checkpoint advanced" over a checkpoint that did not move. That
 * was the shipped defect: `writeCheckpoint` resolved to `void`, the success line was
 * unconditional, and the one case an operator most needs to see, a backdated archive whose mark
 * went nowhere, read exactly like the normal one.
 *
 * There is no `advance` entry on purpose. Its line is the write outcome's, below, and an entry
 * here would be prose no run can reach, which is the dead control this rail exists to remove
 * rather than add.
 */
const CHECKPOINT_REFUSAL_LINES: Record<
  Exclude<CheckpointPlanKind, 'advance'>,
  (standoff: CheckpointStandoff) => string
> = {
  noop: (standoff) =>
    `The checkpoint already stands at seq ${standoff.at}, so it was left alone: this segment ends ` +
    `where the last archive did, which is an idempotent re-run and not a fault.`,
  rewind: (standoff) =>
    `THE CHECKPOINT WAS NOT ADVANCED. It stands at seq ${standoff.at} and this segment ends at ` +
    `seq ${standoff.proposed}, which is BEHIND it, so advancing would lower the mark an ` +
    `incremental verify anchors to. The export above is complete; re-run without a backdated ` +
    `--to to move the mark.`,
}

/** The same discipline for what the database said, so an unreadable row count is not a success. */
const CHECKPOINT_WRITE_LINES: Record<CheckpointWriteOutcome, (from: number, to: number) => string> =
  {
    written: (from, to) => `Checkpoint advanced from seq ${from} to seq ${to}.`,
    refused: (from, to) =>
      `The checkpoint was NOT advanced to seq ${to}: the database refused the write, which means ` +
      `another run moved the mark past seq ${from} while this one was exporting. The export above ` +
      `is complete and nothing is lost; re-run to pick up from the new mark.`,
    unreadable: (_from, to) =>
      `The checkpoint write to seq ${to} was issued and the driver reported no row count, so ` +
      `whether the mark moved is UNKNOWN. Read ai_audit_checkpoints before relying on it: this ` +
      `command will not report an advance it cannot see.`,
  }
