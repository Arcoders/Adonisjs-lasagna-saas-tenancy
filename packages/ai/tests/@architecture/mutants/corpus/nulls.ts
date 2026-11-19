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
]
