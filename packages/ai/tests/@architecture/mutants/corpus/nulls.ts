import type { NullMutant } from '../closed_patterns.js'

/**
 * The null arms: semantically irrelevant edits every auditor must leave alone.
 *
 * Without these the whole corpus passes against an auditor that returns a problem for every input,
 * which is the empty-grep rule turned on the protocol itself. One per mechanism the corpus names,
 * which today is two, `check-bounded-reads.mjs`'s `judge` and `check-ai-money-mint.mjs`'s
 * `checkNoForeignCast`, plus two that apply to every auditor.
 *
 * **EACH EDIT IS AS WIDE AS ITS SENTENCE.** An arm claiming to rename a local and renaming one of its
 * occurrences is a `ReferenceError` measuring the negation of its own claim. That has happened three
 * times in two days in this repository, in metering's M12, egress's M9 and the anchor census campaign's
 * N1, so the rule is written here rather than remembered.
 */
export const AI_NULL_MUTANTS: readonly NullMutant[] = [
  {
    id: 'nul.ai_comment_names_the_forbidden_call',
    location: 'packages/ai/src/providers/openai_compatible_embedding_provider.ts',
    anchor: 'return parseOpenAiEmbeddings(JSON.parse(bounded), model)',
    replacement:
      '// a comment naming res.json() and .text() and .arrayBuffer(), which are not calls\n' +
      '    return parseOpenAiEmbeddings(JSON.parse(bounded), model)',
    why:
      'THE SHARPEST NULL AVAILABLE AGAINST THIS MECHANISM, because the file it edits already proves ' +
      'the point: `check-bounded-reads.mjs` reads the parse tree rather than the text precisely ' +
      'because its own docblock and `safe_fetch.ts`’s both name all three buffering methods in ' +
      'prose. An auditor that flagged this comment would be a grep reporting its own explanation, ' +
      'which is the defect `check-mutant-campaigns.mjs` rule 2 was written for.',
  },
  {
    id: 'nul.ai_comment_names_the_forbidden_cast',
    location: 'packages/ai/src/gateway/cost_gate.ts',
    anchor: '  const calls = resolveCalls(input.calls)',
    replacement:
      '  // never write `as WholeMicros` here, and `<WholeTokens>x` is no better\n' +
      '  const calls = resolveCalls(input.calls)',
    why:
      'Q1\u2019s own null arm, and it is the sharpest one available against a cast rule, because the ' +
      'module it edits is the one the rule exists to watch: a scan that flagged a comment naming the ' +
      'forbidden cast would be a grep reporting its own explanation, which is the exact failure a ' +
      'guard of mine shipped in D4 when it read the comment describing a defect and reported OK over ' +
      'the defect. `check-ai-money-mint.mjs` blanks comments through the same `stripComments` helper ' +
      'the family uses, and this arm is what holds that it still does.',
  },
  {
    id: 'nul.ai_whitespace_reflow',
    location: 'packages/ai/src/services/ingestion_offload.ts',
    anchor: 'const parsed = parseQuotaReservation(value)',
    replacement: 'const parsed  =  parseQuotaReservation(value)',
    why:
      'Two extra spaces around an assignment. Nothing about any auditor’s subject can depend on ' +
      'interior whitespace, and an auditor that moves here is matching a text where it claims to be ' +
      'matching a construct, which is the same failure one layer down from the anchor census’s own ' +
      'rule that interior whitespace is NOT collapsed when an anchor is compared.',
  },
  {
    id: 'nul.ai_local_renamed_at_every_occurrence',
    location: 'packages/ai/src/services/ingestion_offload.ts',
    anchor:
      'const parsed = parseQuotaReservation(value)\n  if (parsed === undefined) return undefined\n  return parsed.tenantId === tenantId ? parsed : undefined',
    replacement:
      'const reservation = parseQuotaReservation(value)\n  if (reservation === undefined) return undefined\n  return reservation.tenantId === tenantId ? reservation : undefined',
    why:
      'A rename of a local at EVERY one of its four occurrences, which is why the anchor spans the ' +
      'three lines that hold them rather than the declaration alone. A narrower edit would leave the ' +
      'later reads pointing at a name that no longer exists, so the arm would be measuring whether an ' +
      'auditor notices a `ReferenceError` instead of whether it ignores a rename.',
  },
  {
    id: 'nul.ai_comment_names_the_forbidden_throw_and_the_subjectless_form',
    location: 'packages/ai/src/gateway/ai_companion_controller.ts',
    anchor: 'function companionRefusal(',
    replacement:
      "// this used to be a bare throw new AIException with { kind: 'none' } and no reason\n" +
      'function companionRefusal(',
    why:
      "P4's own null arm, and it names BOTH spellings its guard forbids in one comment, which is " +
      'what makes it the sharpest available here: rule 1 of ' +
      '`check-ai-companion-refusals-are-choked.mjs` bans `new AIException(` in this file and rule ' +
      '2 bans an unjustified subjectless refusal, so an auditor that moved on this line would be ' +
      'a grep reporting its own explanation twice over. It is placed above the choke rather than ' +
      'anywhere in the file on purpose: that is where a reader would actually write this sentence.',
  },
  {
    id: 'nul.ai_disposition_record_keys_reordered',
    location: 'packages/ai/src/gateway/ai_companion_controller.ts',
    anchor:
      "  companion_payload_too_large: 'render+count+audit',\n" +
      "  companion_payload_unreadable: 'render+count+audit',",
    replacement:
      "  companion_payload_unreadable: 'render+count+audit',\n" +
      "  companion_payload_too_large: 'render+count+audit',",
    why:
      'Two keys of `COMPANION_REFUSAL_DISPOSITION` swapped. A `Record` has no order and the ' +
      'compiler holds it total either way, so an auditor that moved here would be reading the ' +
      'table as a sequence, which is precisely the mistake the table exists to replace: the ' +
      'defect it closes was a decision encoded as the ORDER of two `try` blocks and the position ' +
      'of a `return`.',
  },
  {
    id: 'nul.ai_comment_names_the_old_base64_arithmetic',
    location: 'packages/ai/src/gateway/ai_companion_controller.ts',
    anchor: '    if ((data as string).length > maxBase64CharsFor(settings.payloadMaxBytes)) {',
    replacement:
      '    // this used to be Math.ceil((data.length * 3) / 4) > settings.payloadMaxBytes\n' +
      '    if ((data as string).length > maxBase64CharsFor(settings.payloadMaxBytes)) {',
    why:
      'THE SHARPEST NULL AVAILABLE AGAINST D8-I5, because the comment it adds is the defect ' +
      'written out in full at the exact line that used to carry it. P5 names this edit as its own ' +
      'null arm, and the reason it is safe is the reason the pattern has no scanner: neither ' +
      'guard this rail ships reads arithmetic. `check-ai-single-resolver.mjs` matches a `??` ' +
      'operand containing a `DEFAULT_AI_COMPANION_*` or `MAX_AI_COMPANION_*` identifier, and this ' +
      'comment contains neither; `check-ai-validate-config-is-leaf.mjs` reads import ' +
      'declarations and this file is not its entry. An auditor that moved here would be a grep ' +
      'reporting a sentence about the past, and the two witnesses are arithmetic over the ' +
      'response status, which a comment cannot change.',
  },
  {
    id: 'nul.ai_resolver_default_argument_renamed_at_every_occurrence',
    location: 'packages/ai/src/services/ai_companion_check.ts',
    anchor:
      '      const bounds = resolveCompanionSettings(companion, ai?.heartbeatMs)\n' +
      '      issues.push({\n' +
      "        code: 'ai_companion_bounds',\n" +
      "        severity: 'info',\n" +
      '        message:\n' +
      "          'multitenancy/ai: the companion handoff accepts a pairing token for ' +\n" +
      '          `${bounds.tokenTtlMs} ms and a payload of up to ${bounds.payloadMaxBytes} bytes, ` +\n' +
      '          `at up to ${bounds.handoffPerTenantPerMinute} handoffs per minute for the whole ` +\n' +
      '          `tenant and ${bounds.handoffPerMinute} per presented session, and one principal may ` +\n' +
      '          `hold ${bounds.maxStreamsPerUser} concurrent streams and open ` +\n' +
      '          `${bounds.attachPerUserPerMinute} per minute. A token is single-use and burned before ` +',
    replacement:
      '      const resolved = resolveCompanionSettings(companion, ai?.heartbeatMs)\n' +
      '      issues.push({\n' +
      "        code: 'ai_companion_bounds',\n" +
      "        severity: 'info',\n" +
      '        message:\n' +
      "          'multitenancy/ai: the companion handoff accepts a pairing token for ' +\n" +
      '          `${resolved.tokenTtlMs} ms and a payload of up to ${resolved.payloadMaxBytes} bytes, ` +\n' +
      '          `at up to ${resolved.handoffPerTenantPerMinute} handoffs per minute for the whole ` +\n' +
      '          `tenant and ${resolved.handoffPerMinute} per presented session, and one principal may ` +\n' +
      '          `hold ${resolved.maxStreamsPerUser} concurrent streams and open ` +\n' +
      '          `${resolved.attachPerUserPerMinute} per minute. A token is single-use and burned before ` +',
    why:
      'A LOCAL RENAMED, AND THE ARM IS AS WIDE AS ITS SENTENCE, which is the rule this file ' +
      'learned the hard way three times and has now had to apply TWICE to this one entry: P1 ' +
      'added two rate bounds to that message and P3 added a third, and each time rule 1 ' +
      'reported the anchor matching zero times and the arm grew with its subject rather than ' +
      'quietly measuring a span that no longer existed. That is the staleness this arm is ' +
      'built to make loud, met from the direction of the arm itself. ' +
      '`bounds` is read SIX times in the message immediately ' +
      'below, so renaming the declaration alone is a program that does not compile, and an arm ' +
      'that measures whether a scanner ignores a broken program measures nothing: no auditor ' +
      'here typechecks. The anchor is therefore the declaration and the replacement carries ' +
      'every read with it, which is why this entry is spelled out rather than inherited from ' +
      '`nul.ai_local_renamed_at_every_occurrence`. What it holds for D8-I5 is that neither of the ' +
      "rail's guards reads an identifier: the single-resolver rule keys on the CONSTANT family " +
      'and the `??` operator, not on what a caller names the answer.',
  },
  {
    id: 'nul.ai_a_comment_and_a_string_name_the_forbidden_word',
    location: 'packages/ai/src/gateway/structured_output.ts',
    anchor: '    attempts = attempt',
    replacement:
      '    // A break here would report the previous attempt, so this loop does not break.\n' +
      "    const forbidden = 'break'\n" +
      '    void forbidden\n' +
      '    attempts = attempt',
    why:
      "X3's arm, and it is the only shape its new scan can be fooled by. Rule 3 of " +
      '`check-ai-total-code-maps.mjs` forbids the word `break` inside `extractWithRepair`, and ' +
      'that word is one the loop’s own comments, this corpus and the guard’s own header all ' +
      'write out as text. So the arm names it TWICE, once in a comment and once in a string ' +
      'literal, because the guard strips both and a single form would leave half the stripping ' +
      'unmeasured. The two spare lines are what keep the arm as wide as its sentence: a bare ' +
      '`const` the compiler reads as unused is an error under this repo’s lint, so the `void` ' +
      'reads it and the planted file still compiles. The design’s other half for this arm, ' +
      'renaming the loop variable, is NOT here: `nul.ai_local_renamed_at_every_occurrence` ' +
      'already holds that no auditor reads an identifier, at a site whose occurrences are ' +
      'contiguous, while `attempt` has eight of them spread across the loop body with comments ' +
      'between, which is the rule-1 near miss recorded below for P4.',
  },
  {
    id: 'nul.ai_a_comment_and_a_string_name_the_three_forbidden_spellings',
    location: 'packages/ai/src/services/ai_compliance_controls.ts',
    anchor: "      const attestation = attestCapability(\n        'audit.replication.offsite',",
    replacement:
      '      // never write offsiteReplication: false here, nor { kind: none } as DestinationReading,\n' +
      '      // and the engagement test is not detectors.length either\n' +
      "      const forbidden = 'offsiteReplication: false, as KeyPrefixReading, detectors.length'\n" +
      '      void forbidden\n' +
      "      const attestation = attestCapability(\n        'audit.replication.offsite',",
    why:
      "G1's arm, and it names every spelling its scan forbids in the one file whose own history " +
      'is the reason the scan exists: this is where `offsiteReplication: false` was written as a ' +
      'literal. The three forms go in TWICE, once in a comment and once in a string literal, ' +
      'because `check-ai-posture-reading-minted.mjs` blanks both through its own `codeOnly` and a ' +
      'single form would leave half the stripping unmeasured. An auditor that moved here would be ' +
      'a grep reporting its own explanation, which is the failure a guard of mine shipped in D4 ' +
      'when it read the comment describing a defect and reported OK over the defect. The `void` ' +
      'is what keeps the arm as wide as its sentence: a bare `const` the compiler reads as unused ' +
      "is an error under this repository's lint, so the planted file still compiles. The design's " +
      'other half for this arm, renaming the local `attestation` to `verdict`, is NOT here: ' +
      '`nul.ai_local_renamed_at_every_occurrence` already holds that no auditor reads an ' +
      'identifier, at a site whose occurrences are contiguous, while this one has four spread ' +
      'across two functions with a comment between them, which is the rule-1 near miss recorded ' +
      'below for P4.',
  },
]

/*
 * P4'S THIRD NULL ARM IS NOT HERE AND THE REASON IS RULE 1, not an omission.
 *
 * `14-companion.md` names three null mutants for D8-I4 and the third is "rename `error` to
 * `refusal` in the catch". Two of them are above. The third cannot be expressed under this
 * protocol, and the near miss is worth more than the arm would have been: the handoff catch holds
 * three reads of its binding, the `catch (error)` clause and two statements, and a three-line
 * comment sits between the clause and the statements. Rule 1 of `check-ai-mutants.mjs` requires an
 * anchor to match in BOTH the raw and the comment-stripped source, so no contiguous anchor can
 * cover the clause and the reads at once.
 *
 * I WROTE THE NARROW FORM FIRST AND IT WAS THE EXACT MISTAKE THIS FILE'S OWN DOCBLOCK WARNS
 * ABOUT. Anchored on the two statements alone, it renames two of the three occurrences and leaves
 * the clause declaring `error`, so the planted file does not compile and the arm measures whether
 * a scanner ignores a broken program rather than whether it ignores a rename. It passed, because
 * no auditor here typechecks. The `why` I had written for it argued that the narrower edit was the
 * BETTER one, which is the negation of the rule it was breaking.
 *
 * Nothing is lost by the absence. `nul.ai_local_renamed_at_every_occurrence` already holds that no
 * auditor reads an identifier, at a site whose occurrences are contiguous and where the arm is as
 * wide as its sentence. This note is here so the next reader of P4's mutant list does not go
 * looking for a third arm and conclude somebody forgot it.
 */
