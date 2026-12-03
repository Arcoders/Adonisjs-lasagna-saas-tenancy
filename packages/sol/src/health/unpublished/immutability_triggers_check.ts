import {
  readImmutabilityTriggers,
  type TriggerCatalogReader,
} from '../../audit/immutability_triggers.js'
import {
  digestDisagreements,
  matrixVerdicts,
  slotAddress,
} from '../../audit/unpublished/immutability_trigger_verdict.js'
import { getConfig } from '../../config.js'
import { getActiveDriver } from '../../isolation/active_driver.js'
import { assertNever } from '../../sdk/assert_never.js'
import type { DiagnosisIssue, DoctorCheck } from '../types.js'

/**
 * WRM-05's line: whether each chain table's immutability triggers are in a state that refuses a
 * mutation, per table and per trigger, said out loud.
 *
 * WHY SOL HAS TO HAVE A CONSUMER AT ALL, which is the second panel's fatal finding against the first
 * draft of WRM-05 and the reason this file lands with the reader rather than after it. The reader's
 * only other consumers are the compliance satellite, which arrives in wave 10, and the reader's own
 * mutant. A published reader nobody calls is a control resolved, typed, documented and read by
 * nobody, which is the R4 shape `01-diagnosis.md` counts 75 of in the old core, and this wave has
 * already produced two of its own, `WORM_VERDICT_KINDS` and the retry's unattributed counter. So the
 * reader gets its consumer in the same commit.
 *
 * AND THE SET IT JOINS IS NOT OPT-IN IN THIS TREE, which three design documents say it is.
 * `boot/diagnostics_wiring.ts` registers every member of `builtInChecks` into `DoctorService` inside
 * the container factory, unconditionally, on every host that boots the provider: what a host opts
 * into is RUNNING the doctor. That was measured on 2026-12-02 while WRM-07's own line landed and it
 * is recorded here as well because WRM-05's honesty bound cites the weaker claim as a LIMIT of this
 * very reader. The residue that survives is narrower and still true: a host that never runs the
 * doctor never reaches the reader.
 *
 * THE VERDICT IS THIS FILE'S AND NOT THE READER'S, which is the whole altitude argument. WRM-05
 * publishes observations and no status, so saying what `'R'` means is a consumer's job: section 8's
 * decision 6 answers it, `'R'` is NOT satisfied, because a replica-mode trigger does not fire on a
 * primary, and the compliance satellite inherits that answer rather than re-deciding it. The `switch`
 * below is closed over the published array with `assertNever`, so a fifth enablement cannot arrive
 * without an answer here, which is exactly the compile error discipline rule 12 asks the array to
 * buy.
 *
 * `'O'` IS A WARNING AND NOT AN ERROR, AND THE REASON IS A MISTAKE THIS BUNDLE HAS ALREADY MADE FOUR
 * TIMES. `'O'` is what `CREATE TRIGGER` gives, so it is the state of every host that took either
 * chain-table stub, and the repair is `ALTER TABLE ... ENABLE ALWAYS TRIGGER`, which is the owner's to
 * run. Reporting it as an error would fail the doctor report of every existing host over a state they
 * cannot leave until that artefact ships, which is what the hardening pass of 2026-09-17 did four
 * times before its closing round found it. The states where the table is actually MUTABLE are errors:
 * no trigger, disabled, replica-only, conditional, or the wrong timing or level.
 *
 * THE DIGEST IS CARRIED AND NOT YET COMPARED, said here rather than left for a reader to notice. A
 * trigger function's body can be replaced with `RETURN NEW` while every other column reads clean and
 * the write goes through (**observed**, `_evidence/wave8-2026-12-01/RESULT-w4.txt` W4-19, W4-20), and
 * WRM-05 asks for that to be REPORTED rather than refused on, because the function's text belongs to
 * the host: the stubs were published into its migrations directory and sol never republishes one, so
 * a digest sol recorded could never match. The comparison this check can honestly make arrives with
 * the stub generator, which gives sol a rendering of its own to compare against; until then the digest
 * travels in `meta` where an operator and the wave-10 consumer can both see it.
 */

/**
 * THE VERDICT MOVED OUT OF THIS FILE ON 2026-12-03 AND THE REASON IS THE BOOT REFUSAL.
 * `triggerSlotVerdict` lived here while this check was WRM-05's only consumer. The hardening half
 * adds a second, the boot's shape refusal, and two consumers each deciding for themselves whether
 * `'R'` refuses a mutation could disagree: an operator whose boot passed and whose doctor reports a
 * finding has no way to tell which control is wrong. The judgement is shared now, in
 * `audit/unpublished/immutability_trigger_verdict.ts`, and what stays here is the POSTURE, which is
 * this consumer's alone: the boot refuses on `mutable` and tolerates `weak`, and this line reports
 * both.
 */

const immutabilityTriggersCheck: DoctorCheck = {
  name: 'audit_immutability_triggers',
  description:
    "Reports whether each chain table's immutability triggers are in a state that refuses a mutation, per table and per trigger.",

  async run(): Promise<DiagnosisIssue[]> {
    // THE DRIVER RESOLUTION IS INSIDE THE CATCH, which is the correction the closing round of
    // 2026-11-03 made to `designated_roles_check` and which applies verbatim here: `DoctorService`
    // records a thrown check as `report.error` and contributes no issue, so the run's STATUS stays
    // `ok` and "this check could not run" reads as "this check found nothing wrong" in the one field
    // an operator looks at first.
    let driver
    try {
      driver = await getActiveDriver()
    } catch (error) {
      return [
        {
          code: 'audit_immutability_triggers_undetermined',
          severity: 'warn',
          scope: 'platform',
          message:
            `sol could not resolve the active isolation driver, so this check cannot say whether ` +
            `this host has an engine to read triggers from: ` +
            `${error instanceof Error ? error.message : String(error)}. That is expected in a bare ` +
            `script and is a finding in a serving process.`,
        },
      ]
    }
    // SILENT ON A DRIVER WITH NO ENGINE, through the driver's own `protection` and never a driver
    // NAME compared here, which is ISO-06's rule. It is `none` rather than `!== 'row-scope'`, which
    // is `designated_roles_check`'s predicate, and the difference is deliberate: that check is about
    // a row policy and this one is about triggers, which are not row security, so a driver declaring
    // a schema or a database wall for the shared plane would still have a catalog to read.
    if (driver.protection.backoffice.backstop === 'none') return []

    const config = getConfig()
    // THE DB SERVICE IS RESOLVED LAZILY for the reason `designated_roles_check` records in its own
    // body: `@adonisjs/lucid/services/db` runs `await app.booted(...)` at module scope, so importing
    // it at the top of a file `built_in_checks.ts` reaches makes the whole check registry
    // unimportable in a bare process.
    const { default: db } = await import('@adonisjs/lucid/services/db')
    const connection = db.connection(
      config.backofficeConnectionName
    ) as unknown as TriggerCatalogReader

    const matrix = await readImmutabilityTriggers(connection, config.backofficeSchemaName)

    const mutable: string[] = []
    const weak: string[] = []
    const unknown: string[] = []
    const digests: Record<string, string> = {}

    // THE WALK IS THE SHARED ONE, so this line and the boot refusal visit the slots in the same
    // order and address them in the same words. A reader comparing a refusal against a doctor report
    // should not have to work out whether the two mean the same slot.
    for (const { table, role, observation, verdict } of matrixVerdicts(matrix)) {
      if (observation.kind === 'found') digests[`${table}.${role}`] = observation.bodyDigest
      const where = slotAddress(config.backofficeSchemaName, table, role)
      switch (verdict.kind) {
        case 'refusing':
          break
        case 'weak':
          weak.push(`${where}: ${verdict.why}`)
          break
        case 'mutable':
          mutable.push(`${where}: ${verdict.why}`)
          break
        case 'unknown':
          unknown.push(`${where}: ${verdict.why}`)
          break
        default:
          assertNever(verdict, 'immutability trigger slot verdict')
      }
    }

    const issues: DiagnosisIssue[] = []
    // THE THREE ISSUES ARE GROUPED BY VERDICT AND NOT BY SLOT, because six slots in the same state
    // are one finding with one repair and six codes an operator has to add up are the two-counters
    // shape WRM-06's receipt vocabulary avoided one surface over. Every slot's own sentence is in the
    // message, so nothing is lost by the grouping.
    if (mutable.length > 0) {
      issues.push({
        code: 'audit_immutability_triggers_mutable',
        severity: 'error',
        scope: 'platform',
        message:
          `${mutable.length} of this host's chain-table trigger slots are in a state that does NOT ` +
          `refuse the command they exist to refuse, so those rows can be rewritten or removed and ` +
          `the only remaining detection is WRM-03's checksum chain. ${mutable.join(' ')}`,
        meta: { slots: mutable, digests },
      })
    }
    if (weak.length > 0) {
      issues.push({
        code: 'audit_immutability_triggers_origin_only',
        severity: 'warn',
        scope: 'platform',
        message:
          `${weak.length} of this host's chain-table trigger slots refuse an ordinary write and are ` +
          `bypassed by a session whose replication role is 'replica', which is what a restore sets. ` +
          `${weak.join(' ')}`,
        meta: { slots: weak, digests },
      })
    }
    if (unknown.length > 0) {
      // "I COULD NOT LOOK" IS AN ISSUE AND NEVER AN EMPTY LIST, which is what WRM-05's fail posture
      // asks of sol's own consumer and what HLT-02 asks of any check: `no-such-relation` and
      // `unreadable` map to a finding and never to a pass. This tree has no `could-not-check`
      // severity, which is the vocabulary WRM-05's fail-posture field names: `DiagnosisSeverity` is
      // `info | warn | error` and a check that found nothing contributes no issue, so "never to
      // pass" is spelled by raising something here rather than by a fourth severity.
      issues.push({
        code: 'audit_immutability_triggers_unknown',
        severity: 'warn',
        scope: 'platform',
        message:
          `sol could not determine the state of ${unknown.length} of this host's chain-table ` +
          `trigger slots. That is not the same as finding them correct: until this read succeeds, ` +
          `nothing here says whether the audit trail is append-only. ${unknown.join(' ')}`,
        meta: { slots: unknown },
      })
    }

    // THE DIGEST LINE, IN THE ONE FORM THAT NEEDS NO STORED BASELINE. WRM-05 asks for the trigger
    // function's definition to be REPORTED when it differs from what sol rendered or from what this
    // host read last boot, and neither is available: the chain-table stubs are published into a
    // host's own migrations directory and sol never republishes one, so the function's text is the
    // host's and a digest sol rendered can never match it, and sol stores nothing between boots. What
    // IS available is the relationship the install itself creates: a table's three triggers all point
    // at that table's single `_no_mutate`, so three digests that disagree on one table is somebody
    // having repointed one. Two tables differing from each other is the normal state and is silent.
    //
    // A REPORT AND NEVER A REFUSAL, in the invariant's own words: a boot refusal on a state no
    // artefact sol publishes can reach is not a control, it is an outage. The route it watches stays
    // open, since replacing the body in place leaves every other column reading clean.
    for (const { table, digests: bodies } of digestDisagreements(matrix)) {
      issues.push({
        code: 'audit_immutability_trigger_bodies_disagree',
        severity: 'warn',
        scope: 'platform',
        message:
          `${config.backofficeSchemaName}.${table}'s immutability triggers point at ` +
          `${bodies.length} different function bodies, which sol's own install never produces: it ` +
          `renders one function per table and points all three triggers at it. Somebody has ` +
          `repointed or replaced one of them, which is tamper evidence rather than a misconfiguration. ` +
          `The digests are ${bodies.join(', ')}.`,
        meta: { table, digests: bodies },
      })
    }
    return issues
  },
}

export default immutabilityTriggersCheck
