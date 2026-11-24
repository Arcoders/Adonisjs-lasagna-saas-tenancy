import type { Mutant } from '../closed_patterns.js'

/**
 * D7, the compliance and erasure rail. Three patterns: D7-I5, the rail's own root, D7-I3, the
 * one judge per requirement, and D7-I4, the advisory obligation that is rehearsed rather than
 * skipped.
 *
 * The repair is `dc8f26f`: four hand-written purge sequences and the four `#gateOpen` calls that
 * followed the epoch rotation become one declared table, `AI_PURGE_STORES`, which the runner
 * iterates. These rows are the commit after it, for the reason D1-I1 already measured and wrote
 * down: the ledger asks that a rail write its pattern's mutant IN the commit that repairs it, and
 * `closedBy` names a commit, which a commit cannot do for itself. The window is one commit long and
 * the debt ledger is exact inside it.
 *
 * ## THIS MUTANT'S ORACLE IS A SPEC, AND `kind: 'none'` IS THE TRUTH RATHER THAN A SHRUG
 *
 * `requires: ['epoch']` on the `action_ledger` descriptor reproduces the shipped defect exactly: a
 * `backoffice` delete waiting on the cache-epoch rotation, so one Redis blip during a tenant
 * deletion abandons the rows permanently in a SHARED schema the tenant-schema drop does not reach.
 * No scanner catches it, and that was MEASURED rather than assumed: with the plant in,
 * `check-ai-purge-covers-stores.mjs` stays green, because `epoch` genuinely is in both plans and is
 * genuinely reachable, so its reachability walk has nothing to report. What goes red is
 * `security_backoffice_erasure_survives_a_redis_outage.spec.ts`, by absolute per-row verdict on both
 * the operator path and the lifecycle path, plus the rewritten behaviour spec and the
 * residency rule in `ai_purge_plan_is_total.spec.ts`. Five oracles, five AssertionErrors, none of
 * them a crash, which is the check D4 learned to make after a mutant reddened by TypeError.
 *
 * A SECOND PLANT OF THE SAME PATTERN *IS* CAUGHT BY A SCANNER AND IS DELIBERATELY NOT HERE.
 * Setting the descriptor's `run.tenant` cell to `null` makes `check-ai-purge-covers-stores.mjs` red
 * on both plans with "action_ledger is not in this plan at all", which is literally how the action
 * ledger went un-purged for its whole life. It is excluded because driving it from this corpus
 * needs an exported auditor shaped for the planter's `{ path, source }` list, and the rule it
 * reddens reads the migration stubs as well as the service, so the auditor would be a second
 * judgement written for the corpus rather than the one the guard ships. It was planted twice and
 * watched red twice, once before and once after prettier moved the indentation the parser's anchors
 * depend on, and both runs are recorded in `dc8f26f`'s message.
 *
 * ## WHAT THE PLANT FOUND IN THE INSTRUMENT, which is worth more than the mutant
 *
 * The first version of that scanner rule reported OK over the planted `null` cell. The comment
 * explaining WHY a cell is null sits between the value and the next key, so the comparison ended up
 * reading prose instead of the value. The plant SURVIVED, and a surviving plant means suspect the
 * witness before the fix. Comments are blanked before parsing now.
 */
/**
 * ## D7-I3, AND WHY ITS MUTANT SITS IN `attest.ts` RATHER THAN WHERE THE REPAIR LIVES
 *
 * The repair is `dd6a2da`: one `CAPABILITY_DECIDERS` table in a new `src/compliance/deciders.ts`
 * answers both the gate and the report, where `audit.chain`, `output.dlp` and `input.classifier`
 * each had two judges that could disagree.
 *
 * Rule 6 wants a mutant in a file the anchor census NAMES, and the census names neither
 * `src/compliance/deciders.ts`, which did not exist when the round was taken, nor
 * `src/compliance/generated_controls.ts`, which the round never filed. This is the same rule-6
 * squeeze D4 hit three times: a repair that EXTRACTS a control lands it in a file the census can
 * never name. What the census does name is `src/compliance/attest.ts`, and the attester is a
 * legitimate home for this pattern's mutant rather than a convenient one, because forwarding the
 * obligation's parameters to the judge is precisely the half of G3 the attester owns.
 *
 * ## THE ORACLE IS TWO SPECS, MEASURED WITH THIS PLANTED ALONE
 *
 * `check-ai-invariant-12.mjs` stays GREEN, and that was measured rather than assumed: its subject
 * is which module decides each capability, and the plant changes what is HANDED to the judge, not
 * who the judge is. `check-ai-location-anchors.mjs` stays green too, since the anchor text is
 * untouched. What reddens is `the attester forwards the parameters it was given to the judge`, in
 * `ai_capability_decidability_is_declared.spec.ts`, and `a detector the obligation requires and the
 * deployment lacks is action-needed`, in `behavior_ai_generated_control_reads_params.spec.ts`. Two
 * oracles in two tiers, both by AssertionError and neither by crash, which is the check D4 learned
 * to make after a mutant reddened by TypeError.
 *
 * ## THE SPEC `10-compliance-erasure.md` NAMES FOR THIS CANNOT BE AN ORACLE AT ALL
 *
 * G3 asks for the witness in `ai_generated_matrix_golden.spec.ts`, whose fixture it says should stop
 * being a strict superset of the requirement "so params-blindness is exhibitable at all". That
 * amendment is made and it is INERT: the spec sits in the `docs` architecture tier, which
 * `bin/test.ts` does not run while the documentation tree its siblings read is uncarried. The first
 * plant of this defect, at the `generated_controls.ts` call site, SURVIVED the whole suite for that
 * reason, and a surviving plant means suspect the witness before the fix.
 */
/**
 * ## D7-I2, THE DLP SLICE, AND WHY ITS TWO SITES ARE BOTH IN `posture.ts`
 *
 * The repair is `1990cfd`: `DeployPosture.outputDlp` becomes `{ kind: 'off' }` or `{ kind: 'on' }`
 * carrying the detectors and the EFFECTIVE action, resolved through the same
 * `runtime/dlp_action.ts` the output gate applies, and the `output.dlp` descriptor takes an
 * optional `action` a profile can require.
 *
 * Rule 4's two-sites floor is met rather than declared away, and the second site is the more
 * interesting of the two because it witnesses what the new type does NOT buy. The pattern's other
 * two filed locations can carry nothing: `ai_compliance_controls.ts:149` is the softening, whose
 * defect is present and whose anchor rule 1 therefore has nothing repaired to plant against, and
 * `ai_compliance_service.ts:466` is the counter split, which no rail has written.
 *
 * **THAT SENTENCE NAMED `ai_compliance_controls.ts:141` AS THIS PATTERN'S AND IT IS NOT, corrected
 * on 2026-11-23 when D7-I1 closed it.** The row is D7-I1's in `COVERAGE.md`, which claims every
 * location exactly once, and what blocked it was never `06-extraction.md`'s D3-I1 either: the fix
 * order puts G1's minted `DestinationReading` before G2's `ReplicationReading` members, and D3-I1
 * was the prerequisite of G1's extraction clause one row further down. Two facts sat on that line,
 * the literal `offsiteReplication: false` and the softening below it, and this docblock charged both
 * to one pattern. The correction is worth the paragraph because the two halves answered
 * differently: `:141` closed with D7-I1 and carries its first mutant, while `:149` is untouched by
 * design and its line is byte-identical, so the only thing D7 closing unblocks for THIS pattern is
 * nothing at all.
 *
 * ## THE SECOND PLANT IS WHY THE FIRST DOCBLOCK OF THIS CHANGE WAS TOO FLATTERING
 *
 * `types.ts` claimed, in its first version, that two members make a posture asserting an action
 * over an empty detector list unrepresentable. They do not. `{ kind: 'off', action: 'block' }` has
 * no spelling, and `{ kind: 'on', detectors: [], action: 'block' }` typechecks: the `detectors`
 * comment says never empty on that arm and the compiler does not. So one bad state is removed by
 * the type and the second is held by a witness, which is what the `off`-arm mutant is for. Found by
 * asking what mutant the pattern's second site would be, which is the same question that found
 * D4's self-declared-flag hole.
 */
export const D7_MUTANTS = {
  'D7-I1': [
    {
      id: 'mut.ai_d7_i1_the_control_authors_its_own_destination_fact',
      pattern: 'D7-I1',
      location: 'packages/ai/src/services/ai_compliance_controls.ts',
      // The one line this location is filed on, after the repair: the reading the control
      // took, where the literal used to sit.
      anchor: 'offsiteReplication: destinations,',
      replacement: "offsiteReplication: { kind: 'none' } as DestinationReading,",
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-posture-reading-minted.mjs',
        auditor: 'auditPostureReadings',
      },
      severity: 'high',
      reviewed: '2026-11-23',
      closedBy: 'f20739d',
      why:
        'THE SHIPPED DEFECT, written in the one spelling the brand cannot refuse. `{ kind: "none" }` ' +
        'alone does not compile, measured: the brand property is missing and the typecheck names ' +
        'this line, which is the whole of the first clause. Through a CAST it compiles silently, ' +
        'because a brand is a type-level claim the compiler accepts from anybody who asserts it, ' +
        'and the state it restores is the shipped one: a host with audit destinations registered is ' +
        'attested as having none, so the decider can only ever take the refusing arm and every ' +
        'attestation reads "no confirmed off-site copy" whatever the deployment has. That is why ' +
        'this pattern needs a scan beside its type rather than instead of it. Measured with this ' +
        'planted ALONE: the typecheck is SILENT, rule 1 of the scan reddens naming this file, and ' +
        'two cases of behavior_ai_audit_replication_control.spec.ts redden by assertion, the ' +
        'registered case and the failed-lookup case.',
    },
    {
      id: 'mut.ai_d7_i1_the_posture_attests_the_flag_it_was_asked_for',
      pattern: 'D7-I1',
      location: 'packages/ai/src/compliance/posture.ts',
      // The conjunction, which is the whole repair at this location.
      anchor:
        "extractionBodyInspected: ai?.extract?.inspectBody === true && outputDlp.kind === 'on',",
      replacement: 'extractionBodyInspected: ai?.extract?.inspectBody === true,',
      caughtBy: {
        kind: 'none',
        ticket:
          'NO SCANNER, and the reason is the clause itself: G1 calls this an honest weak mechanism ' +
          'in those words, because a brand forces a value s shape and never its derivation. The ' +
          'plant keeps one owner for the predicate and keeps the two declared readers of the flag, ' +
          'so rules 3 and 4 of check-ai-posture-reading-minted.mjs stay green, and so does the ' +
          'typecheck: a boolean is a boolean. Measured with this planted ALONE, TWO oracles redden ' +
          'by assertion in behavior_extraction_dlp_posture_capability.spec.ts, "the posture reports ' +
          'what INSPECTS, not what the host asked for" and "the posture agrees with the gate about ' +
          'whether anything inspects". The first of those is the spec that USED to assert this ' +
          'plant as the contract, which is why the witness had to be rewritten rather than added.',
      },
      severity: 'high',
      reviewed: '2026-11-23',
      closedBy: 'f20739d',
      why:
        'THE SHIPPED DERIVATION, restored in the smallest edit that compiles, and it is the location ' +
        'the review called the weakest clause on the rail. `inspectBody === true` is the host ASKING ' +
        'for extraction bodies to be inspected; whether anything inspects them is the detector list, ' +
        'and `composeOutputGate` composes no inspector for an empty one however the flag is set. So ' +
        'the deployment this plant misreports is a real and cheap one to be in: turn the flag on, ' +
        'configure no detector, and the report tells a regulator that extraction bodies are ' +
        'inspected. `01-diagnosis.md` family C names this variant as the one that converts an inert ' +
        'control into a false statement, which is a worse failure than the inert control itself.',
    },
    {
      id: 'mut.ai_d7_i1_an_unresolvable_prefix_is_silence_again',
      pattern: 'D7-I1',
      location: 'packages/ai/src/services/ai_compliance_check.ts',
      // The head of the switch, so the plant can put the folded arm FIRST. A duplicate case
      // clause is legal TypeScript, which is what makes this the smallest edit that
      // reproduces the shipped silence while the repaired arm stays in the file.
      anchor: "switch (prefix.kind) {\n        case 'prefixed':",
      replacement:
        "switch (prefix.kind) {\n        case 'unresolvable':\n          return []\n        case 'prefixed':",
      caughtBy: {
        kind: 'none',
        ticket:
          'NO SCANNER, measured with this planted ALONE, and the three that could plausibly have ' +
          'moved all stay green for reasons worth recording: check-ai-posture-reading-minted.mjs, ' +
          'because the plant adds no second read of the prefix and removes no call, so this is a ' +
          'BEHAVIOUR rather than a spelling; check-ai-doctor-nonempty-verdict.mjs, because the ' +
          'repaired arm is still in the file and still produces the code its DOCTOR_CODES row ' +
          'declares, so the code census cannot see that the arm became unreachable; and the ' +
          'typecheck, because a duplicate case clause is legal and the function still returns on ' +
          'every path. What reddens is one case by assertion, "A PREFIX THAT CANNOT BE RESOLVED ' +
          'WARNS, where it used to be silence", in behavior_ai_compliance_check.spec.ts, which is ' +
          'this check s first spec of any kind.',
      },
      severity: 'medium',
      reviewed: '2026-11-23',
      closedBy: 'f20739d',
      why:
        'THE THIRD LOCATION, and the plant is the shipped behaviour rather than the shipped text, ' +
        'because the shipped text no longer compiles: `AiRedisProbe` has no `options` and ' +
        '`redis?.options?.keyPrefix` is TS2339, measured. What the two-state read DID is fold "no ' +
        'prefix is configured" into "the prefix is set to something no SCAN MATCH can use" and ' +
        'report both by returning the empty list, which in a doctor report is the shape of a clean ' +
        'bill of health. The second of those is the one value `resolveKeyPrefix` refuses to let a ' +
        'sweep run on, because every prefixed key is then missed and a right-to-erasure erases ' +
        'nothing while reporting success. This is the check whose whole job is making that posture ' +
        'visible, so the plant is the defect at its sharpest: the only reader that could have ' +
        'warned, silent.',
    },
  ],
  'D7-I2': [
    {
      id: 'mut.ai_d7_i2_the_posture_attests_the_action_it_prefers',
      pattern: 'D7-I2',
      location: 'packages/ai/src/compliance/posture.ts',
      // The resolver call, which is the one place the posture learns what a match does.
      anchor: "return { kind: 'on', detectors, action: resolveDlpAction(ai?.outputDlp?.onMatch) }",
      replacement: "return { kind: 'on', detectors, action: 'block' }",
      // THIS ROW GAINED A SCANNER FROM A LATER RAIL AND THE CATCH IS INCIDENTAL. B7 of
      // `13-config-boot.md` classifies `outputDlp.onMatch` as read by this module, and the
      // anchored line is the ONLY read of that identifier here: the other two mentions are both in
      // the docblock above it, which an AST reading does not count. So planting this defect
      // deletes the classified read and `check-ai-config-consumers.mjs` reddens by name.
      //
      // IT IS NOT A CONTROL FOR THIS INVARIANT. B7's rule answers "does anything still read this
      // config field", not "is the attested action the applied one", and a repair that resolved
      // the action from a different module would leave the defect catchable only by the spec. The
      // guard is named because this corpus holds that a `none` arm something catches must be
      // re-declared, so the declared-uncaught count falls when a guard really fires; the
      // measurement that follows in `why` is why the parity case is still the oracle to read.
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-config-consumers.mjs',
        auditor: 'checkReadRowsNameARealReader',
      },
      severity: 'high',
      reviewed: '2026-11-18',
      closedBy: '1990cfd',
      why:
        'THE SHIPPED COLLAPSE, restored in the smallest edit that compiles. The posture carried the ' +
        'configured detector NAMES and nothing else, so `onMatch: observe`, which counts every match ' +
        'and ships it to the client, was indistinguishable from `block` to every reader: a profile ' +
        'could require that output be inspected and could not require that a match be stopped, and ' +
        'the strongest obligation expressible was satisfied by a deployment that enforces nothing. ' +
        '`observe` is the documented rollout mode, so a deployment sits in it legitimately for ' +
        'weeks, which is exactly when a compliance report is read. This plant is that state with ' +
        'the new type kept: the field has the right shape and the value is a constant, which is how ' +
        'a second read of the same default would fail silently, and why the resolver has one ' +
        'home. ' +
        'THE PARITY CASE IS STILL THE ORACLE TO READ, which is the measurement this row carried ' +
        'as a ticket before it gained a scanner. Planted alone, ' +
        '`check-ai-location-anchors.mjs` stays GREEN, because the closed row for this location ' +
        'matches nothing either way and the plant does not write its old line back, and the ' +
        'typecheck is silent, because a literal action is a legal `AiDlpAction`. What reddens, ' +
        'all three by assertion in `security_output_dlp_action_is_attested.spec.ts`, is "an ' +
        'obligation requiring a block refuses a deployment that only observes", "the report says ' +
        'action-needed where it used to say satisfied" and "the attested action is the one the ' +
        'gate applies, for every member". The third is the one that matters: the first two ' +
        'compare the posture with an obligation, and only the parity case drives the real ' +
        '`composeOutputGate`, so it is the one that can tell an attested action from an applied ' +
        'one.',
    },
    {
      id: 'mut.ai_d7_i2_an_unconfigured_deployment_reports_an_action',
      pattern: 'D7-I2',
      location: 'packages/ai/src/compliance/posture.ts',
      // The `off` arm, which is the other half of the two-member decision. RE-ANCHORED BY
      // D7-I1, which moved this line: the engagement test is `outputDlpEngaged` in
      // `runtime/dlp_action.ts` now, because the gate composing an inspector and this arm
      // were two spellings of one condition with a docblock asserting in prose that they
      // agreed. The REPLACEMENT is byte-identical to the one this mutant shipped with, so
      // the state it plants is the same state and the two oracles below redden for the same
      // reason; what changed is that the old text is no longer what the file says.
      anchor: "if (!outputDlpEngaged(ai?.outputDlp)) return { kind: 'off' }",
      replacement: "if (detectors.length < 0) return { kind: 'off' }",
      // THIS MUTANT ACQUIRED A SCANNER FROM A LATER RAIL, which is what the `none` arm
      // exists to report rather than to hide: rule 5's anti-inert half would have gone red
      // over the `none` it used to carry. It was filed with two oracles and no guard, and
      // all three oracles it has now still redden, measured with this planted ALONE and the
      // typecheck still silent, because this is the state the two-member type does not
      // forbid: "a deployment with no detector refuses whatever action is asked for" in
      // `security_output_dlp_action_is_attested.spec.ts`, "hardened changes the observable
      // deploy posture" in `behavior_ai_preset_expands_into_real_blocks.spec.ts`, and "the
      // posture reports what INSPECTS, not what the host asked for", which is D7-I1's. What
      // is new is rule 3 of the scan named below: a detector-length test outside the one
      // owner is a red run in BOTH directions, so this plant trips it twice over, once for
      // the second spelling it writes and once for the call it removes.
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-posture-reading-minted.mjs',
        auditor: 'auditPostureReadings',
      },
      severity: 'high',
      reviewed: '2026-11-18',
      closedBy: '1990cfd',
      why:
        'THE RESIDUE THE TYPE DOES NOT HOLD, which is why this site exists rather than a declared ' +
        'floor exception. With the `off` arm unreachable, a deployment that configures no detector ' +
        'reports `kind: on` with an empty list and the pinned action, so the decider answers `holds` ' +
        'to an obligation requiring `block` on a deployment that inspects nothing: the flattering ' +
        'collapse again, one layer in from the one the first mutant restores. It is the smallest ' +
        'edit that compiles and the only one of this pattern that the gate cannot see at all, since ' +
        'the output gate composes no inspector for an empty list whatever the posture says.',
    },
  ],
  'D7-I3': [
    {
      id: 'mut.ai_d7_i3_the_attester_decides_without_the_obligation_params',
      pattern: 'D7-I3',
      location: 'packages/ai/src/compliance/attest.ts',
      // The whole call, because `(params, posture, null, posture)` is the one place the
      // attester hands its arguments to the judge and the shape is unique in the file.
      anchor: 'CAPABILITY_DECIDERS[descriptor.id](params, posture, null, posture)',
      replacement: 'CAPABILITY_DECIDERS[descriptor.id]({}, posture, null, posture)',
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is two specs and not a scanner, measured with this planted ALONE: ' +
          'check-ai-invariant-12.mjs stays GREEN, because its subject is WHO decides a capability ' +
          'and this plant changes what the judge is handed; check-ai-location-anchors.mjs stays ' +
          'green because no anchor text moves; and two oracles redden by assertion, "the attester ' +
          'forwards the parameters it was given to the judge" in ' +
          'ai_capability_decidability_is_declared.spec.ts and "a detector the obligation requires ' +
          'and the deployment lacks is action-needed" in ' +
          'behavior_ai_generated_control_reads_params.spec.ts. A scanner rule holding what those ' +
          'two hold would be the redundant device this bundle punishes.',
      },
      severity: 'high',
      reviewed: '2026-11-18',
      closedBy: 'dd6a2da',
      why:
        'This is the SHIPPED defect and not an invented one. `attestCapability` took `(id, posture)` ' +
        'with no parameters at all, so the report could not see `requirement.params` even in ' +
        'principle: the arm for `output.dlp` checked that SOME detector was enabled and never which ' +
        'one. A deployment running `pan-luhn` against an obligation requiring `jwt` was therefore ' +
        'reported `satisfied` in the generated compliance matrix while the gate refused every ' +
        'single request for that same obligation, which hands an operator two documents that cannot ' +
        'both be true and makes the matrix the more flattering of the two. No additive change could ' +
        'repair it, which is why the signature moved rather than gaining a branch. The plant is the ' +
        'residue of that shape: the parameters now arrive and are dropped one line before the judge ' +
        'reads them, which is the smallest edit that restores the old answer.',
    },
  ],
  'D7-I7': [
    {
      id: 'mut.ai_d7_i7_the_lease_gates_the_erasure_again',
      pattern: 'D7-I7',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      // The emission decision, which is the ONE place the lease is read. Putting a return
      // in front of it is the shipped branch rebuilt in the smallest possible edit.
      anchor: "const emission = acquisition.kind === 'held' ? 'deduped' : 'recorded'",
      replacement:
        "if (acquisition.kind === 'held') {\n" +
        '        return {\n' +
        '          tenantId: tenant.id,\n' +
        '          scope,\n' +
        "          steps: [{ step: 'epoch', status: 'skipped', code: 'purge_in_progress' }],\n" +
        '          ok: false,\n' +
        "          emission: 'deduped',\n" +
        '        }\n' +
        '      }\n' +
        "      const emission = acquisition.kind === 'held' ? 'deduped' : 'recorded'",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is TWO specs and not a scanner, measured with this planted ALONE and corrected ' +
          'after the first measurement: check-ai-purge-covers-stores stays GREEN, because every store ' +
          'is still in both plans and still reachable and its walk has nothing to report, and the two ' +
          'that redden do so by assertion. They are the rewritten concurrency case in ' +
          'behavior_ai_compliance_service.spec.ts and "a HELD lease does not stop either path from ' +
          'erasing" in security_backoffice_erasure_survives_a_redis_outage.spec.ts. THE FIRST VERSION ' +
          'OF THIS TICKET CLAIMED THREE AND NAMED THE WRONG ONES: every pre-existing case in that ' +
          'outage spec runs with an always-acquiring lease, so none of them reaches the `held` branch ' +
          'at all, and the plant left every one of them green. The second oracle exists because that ' +
          'measurement showed the lifecycle path, where the loss is permanent, had no witness under a ' +
          'held lease.',
      },
      severity: 'medium',
      reviewed: '2026-11-18',
      closedBy: 'fcdefdb',
      why:
        'THE SHIPPED BRANCH, rebuilt as the smallest edit that restores it. A held lease returned ' +
        'early with a FABRICATED step and purged nothing, which on the operator path is a confusing ' +
        'no-op and on the lifecycle path is permanent: by the time autoPurge runs the tenant schema ' +
        'is already dropped, so a per-tenant re-run has nothing to run against, and the rows in the ' +
        'SHARED backoffice schema outlive the tenant for ever. The plant is worth carrying because ' +
        'the repair is subtractive, and subtractive repairs are the easiest to undo by accident: ' +
        'somebody reading `emission` and wanting to "save the work" of a duplicate erasure writes ' +
        'exactly this. Two concurrent sweeps are the DECLARED cost of not writing it.',
    },
  ],
  'D7-I6': [
    {
      id: 'mut.ai_d7_i6_the_resolver_drops_include_deleted',
      pattern: 'D7-I6',
      location: 'packages/ai/src/commands/tenant_ai_purge.ts',
      // The argument, not the call: `findByIdOrFail` appears once in the file now and the
      // whole point is the second parameter.
      anchor: 'const tenant = await repo.findByIdOrFail(id, true)',
      replacement: 'const tenant = await repo.findByIdOrFail(id)',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-purge-intent-minted.mjs',
        auditor: 'auditPurgeIntent',
      },
      severity: 'high',
      reviewed: '2026-11-18',
      closedBy: '4b1ce26',
      why:
        'An erasure whose target has already been soft-deleted cannot find it, which is most of the ' +
        'population this command serves: a right-to-erasure request arrives after the account is ' +
        'gone far more often than before it. The shipped call passed no `includeDeleted` at all and ' +
        'sat in a catch that printed `error.message`, so the operator was told "Tenant not found" ' +
        'and the data stayed. This is the one G6 mutant a SCANNER catches rather than a spec, and ' +
        'that is the honest division: `includeDeleted` is OPTIONAL in core own contract, so no type ' +
        'can force this call site, and the guard reads the argument as text. Watched going red by ' +
        'planting exactly this.',
    },
    {
      id: 'mut.ai_d7_i6_a_cast_fabricates_the_intent',
      pattern: 'D7-I6',
      location: 'packages/ai/src/commands/tenant_ai_purge.ts',
      anchor: 'const summary = await compliance.purge(tenant, intent, {',
      replacement:
        "const widened = { scope: 'tenant', actor: intent.actor } as unknown as PurgeIntent\n" +
        '    const summary = await compliance.purge(tenant, widened, {',
      caughtBy: {
        kind: 'scanner',
        script: 'check-ai-purge-intent-minted.mjs',
        auditor: 'auditPurgeIntent',
      },
      severity: 'high',
      reviewed: '2026-11-18',
      closedBy: '4b1ce26',
      why:
        'THE SECOND SITE, and it is the one the brand cannot defend. A brand is a type-level claim ' +
        'the compiler accepts from anybody who asserts it, so a cast rebuilds the exact defect G6 ' +
        'repaired: an intent nobody parsed, carrying a scope nobody asked for, reaching the service ' +
        'through the one method that now accepts only minted intents. MEASURED: with this planted ' +
        'the TYPECHECK IS SILENT, which is precisely why the scan exists and is not the redundant ' +
        'device this bundle punishes. Two sites rather than a declared floor exception because the ' +
        'two are genuinely different holes, one in an argument and one in the type system, and ' +
        'repairing either while leaving the other is a state the corpus can express.',
    },
  ],
  'D7-I4': [
    {
      id: 'mut.ai_d7_i4_the_advisory_continue_comes_back',
      pattern: 'D7-I4',
      location: 'packages/ai/src/compliance/evaluate.ts',
      // The sink line, which is what replaced the `continue`. Anchored on the whole
      // expression because `refusedBy` and `wouldRefuseBy` both appear elsewhere in the
      // function and only this line chooses between them.
      anchor: "const sink = obligation.severity === 'advisory' ? wouldRefuseBy : refusedBy",
      replacement: "if (obligation.severity === 'advisory') continue\n    const sink = refusedBy",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is four specs and not a scanner, measured with this planted ALONE: no guard ' +
          'reads the evaluator at all, and the four that redden do it by assertion rather than by ' +
          'crash. Three are cases of behavior_advisory_rehearsal_records_what_would_refuse.spec.ts, ' +
          'the emission, the allowed-anyway reading of the decision, and the one-event-per-request ' +
          'case; the fourth is the emission matrix row for guard.ai_advisory_would_refuse, which ' +
          'goes red because its trip stops emitting. A scanner forbidding the word `continue` in ' +
          'this loop would pin a spelling rather than a rule, which is the mistake two of D4s ' +
          'guards already made and paid for.',
      },
      severity: 'medium',
      reviewed: '2026-11-18',
      closedBy: 'e601b93',
      why:
        'THIS IS THE SHIPPED LINE, restored verbatim, and the defect is an absence rather than a ' +
        'wrong answer. The evaluator pushed an advisory obligation onto `evaluated` and then ' +
        '`continue`d past it before a single decider ran, so the engine reported the rule as ' +
        'evaluated and computed nothing about it. An advisory severity exists precisely so a rule ' +
        'with a future date can be rehearsed against real traffic before it bites, and the one ' +
        'fact that requires, what the rule WOULD refuse, was the one fact nothing produced: an ' +
        'operator learned it on the day the rule started refusing. The plant is cheap to write by ' +
        'accident, which is the point of carrying it: the invariant is an honest weak mechanism in ' +
        "its own words, since nothing type-level makes 'skip the deciders' unwritable, and what " +
        'stands in the way is these four oracles plus a registry-declared guard with a production ' +
        'consumer on day one.',
    },
  ],
  'D7-I5': [
    {
      id: 'mut.ai_d7_i5_backoffice_delete_behind_the_epoch_gate',
      pattern: 'D7-I5',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      // Anchored on the store's own key as well as its fields: `residency: 'backoffice'` with
      // `requires: []` is also true of the `feedback` descriptor, so the key is what makes this
      // exactly one match, and the newlines are part of the anchor so a shorter line containing
      // it as a substring cannot take the edit.
      anchor: "action_ledger: {\n    residency: 'backoffice',\n    requires: [],",
      replacement: "action_ledger: {\n    residency: 'backoffice',\n    requires: ['epoch'],",
      caughtBy: {
        kind: 'none',
        ticket:
          'The oracle is a spec and not a scanner, measured with this planted ALONE: ' +
          'check-ai-purge-covers-stores.mjs stays GREEN, because `epoch` is in both plans and is ' +
          'reachable, so its walk has nothing to report; and five oracles redden, the residency ' +
          "rule in ai_purge_plan_is_total.spec.ts, the behaviour spec's step list, and all three " +
          'cases of security_backoffice_erasure_survives_a_redis_outage.spec.ts. A scanner rule ' +
          'holding what those specs hold would be the redundant device this bundle punishes.',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: 'dc8f26f',
      why:
        'Findings 1007 and 1013. The shipped service ran the cache-epoch rotation and then one ' +
        '`if (!gateOpen) return`, so the stores it protected were whichever ones were written ' +
        'below that line, and both `backoffice` deletes were. `backoffice` is SHARED, so unlike a ' +
        'tenant schema it is not carried away by `tenant:purge-expired`: a row keyed by ' +
        '`tenant_id` there outlives the tenant exactly the way a Redis key does, and forever. On ' +
        'the lifecycle path the loss is permanent, because by the time `autoPurge` runs the ' +
        'schema is already dropped and a per-tenant re-run has nothing left to re-run against. ' +
        'The precondition is per store and declared now, and the judgement it encodes is written ' +
        'once in the table: the epoch rotation is required by the stores whose content a cached ' +
        'answer can quote, which is memory, companion sessions and embeddings, and not by the ' +
        'correction and control records no answer quotes.',
    },
    {
      id: 'mut.ai_d7_i5_feedback_delete_behind_the_epoch_gate',
      pattern: 'D7-I5',
      location: 'packages/ai/src/services/ai_compliance_service.ts',
      anchor: "feedback: {\n    residency: 'backoffice',\n    requires: [],",
      replacement: "feedback: {\n    residency: 'backoffice',\n    requires: ['epoch'],",
      caughtBy: {
        kind: 'none',
        ticket:
          'Same oracle as its sibling and measured the same way, planted ALONE rather than ' +
          'together: check-ai-purge-covers-stores.mjs stays green, and the same five oracles redden, ' +
          "the residency rule in ai_purge_plan_is_total.spec.ts, the behaviour spec's step list, and " +
          'all three cases of security_backoffice_erasure_survives_a_redis_outage.spec.ts.',
      },
      severity: 'high',
      reviewed: '2026-11-15',
      closedBy: 'dc8f26f',
      why:
        "THE DEFECT'S SECOND STORE, and the reason this pattern has two sites rather than a declared " +
        'floor exception. The single `if (!gateOpen) return` blocked BOTH backoffice deletes, so ' +
        '`backoffice.ai_extraction_feedback` was abandoned by a Redis blip on exactly the same terms ' +
        'as the action ledger, and the analysis names both descriptors in its own mutant. Keeping ' +
        'them as two rows is what makes the pattern falsifiable per store: repairing one and leaving ' +
        'the other is a state the corpus can express and a one-row pattern could not.',
    },
  ],
} as const
