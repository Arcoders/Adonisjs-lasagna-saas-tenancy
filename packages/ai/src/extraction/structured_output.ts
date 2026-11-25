/**
 * Validating what the model wrote, which until now happened nowhere.
 *
 * The output rail this package already had is bytes and regular expressions: a
 * total bound and a set of decidable detectors looking for things that must not
 * leave. Nothing anywhere checked that a structured answer is the SHAPE the
 * caller asked for, because until an extraction existed, no answer had a shape;
 * chat answers prose and prose has none.
 *
 * An extraction does, so this is the missing half, and it is deliberately built
 * out of pieces that already existed rather than a new mechanism: the schema
 * subset the tool seam validates arguments with, the deadline every host
 * callback runs under, and the guard rail every refusal reports through.
 *
 * ## Three ways an answer is not an answer, and one that is not the answer's fault
 *
 * A model can fail to call the forced tool at all, it can call it with a value
 * that does not match the schema, and it can write a number where a field with
 * numeric consequence was declared a string. Those are three different
 * conversations with an operator, so they carry three codes rather than one:
 * the first is usually a prompt or a model that cannot do forced calls, the
 * second is a schema the model cannot satisfy, and the third is a cent about to
 * go missing. All three are re-askable, and all three are refusals once the
 * configured re-asks are spent. A fourth outcome is not the model's at all: the
 * host's own `parseOutput` timing out is an operator's rail not answering, and
 * folding that into "the model wrote garbage" would send somebody debugging a
 * model that was working.
 *
 * ## Why the re-ask is bounded and configurable rather than fixed
 *
 * Every re-ask is a whole priced call. One is the default because the second
 * attempt is where nearly all of the value is, and a host that knows its
 * documents can raise it to the ceiling. What never happens is an unbounded
 * loop, and what never comes back is a half-built object: an answer is complete
 * and valid, or it is a typed refusal.
 */
import type { AIErrorCode } from '../runtime/ai_exception.js'
import type { AIExtractConfig } from '../config/define_config.js'
import type { OutputParser } from '../config/output_parser.js'
import {
  DEFAULT_AI_EXTRACT_REPAIR_ATTEMPTS,
  DEFAULT_AI_MAX_EXTRACT_CHARS,
  DEFAULT_AI_OUTPUT_PARSE_TIMEOUT_MS,
  MAX_AI_EXTRACT_REPAIR_ATTEMPTS,
  MAX_AI_MAX_EXTRACT_CHARS,
  MAX_AI_OUTPUT_PARSE_TIMEOUT_MS,
} from '../config/constants.js'
import { AI_GUARD_METADATA_MAX_CHARS, emitAiGuardEvent } from '../guards/ai_guard_audit.js'
import type { CompiledExtractSchema } from './extract_schema.js'
import {
  runHostCallback,
  type HostCallFailure,
  type HostCallOutcome,
} from '../runtime/host_deadline.js'
import { WALK_ROOT } from './walk_depth.js'
import type { AdmittedPayload } from '../stream/one_shot.js'
import {
  auditExactness,
  deepSanitize,
  SchemaCheckError,
  type SchemaCheckErrorKind,
  validateAgainstSchema,
} from './schema_check.js'

/** The resolved, clamped extraction bounds. See {@link resolveExtractSettings}. */
export interface ExtractSettings {
  /** Bound on the raw answer text, applied BEFORE `JSON.parse`. */
  readonly maxOutputChars: number
  /** Re-asks allowed on top of the first attempt. */
  readonly maxRepairAttempts: number
  /** Deadline for the host's `parseOutput`, in ms. */
  readonly parseTimeoutMs: number
  /** The host validator, when it configured one. Absent means the shipped subset checker. */
  readonly parser: OutputParser | undefined
}

/**
 * Fold `config.ai.extract` into resolved bounds.
 *
 * Every bound is clamped toward strictness. Boot validation refuses an
 * out-of-range value first; this is what holds if it ever does not, and both
 * layers clamp the same direction.
 */
export function resolveExtractSettings(extract: AIExtractConfig | undefined): ExtractSettings {
  return {
    maxOutputChars: clamp(
      extract?.maxOutputChars,
      DEFAULT_AI_MAX_EXTRACT_CHARS,
      MAX_AI_MAX_EXTRACT_CHARS
    ),
    maxRepairAttempts: clampFromZero(
      extract?.maxRepairAttempts,
      DEFAULT_AI_EXTRACT_REPAIR_ATTEMPTS,
      MAX_AI_EXTRACT_REPAIR_ATTEMPTS
    ),
    parseTimeoutMs: clamp(
      extract?.parseTimeoutMs,
      DEFAULT_AI_OUTPUT_PARSE_TIMEOUT_MS,
      MAX_AI_OUTPUT_PARSE_TIMEOUT_MS
    ),
    parser: extract?.parseOutput,
  }
}

/**
 * Why an answer was not accepted. Published OPEN at the edge (§5D) through the
 * error codes; inside the package it is closed and total, so a reason added
 * later is a compile error here rather than a silent default.
 *
 * Every member here is RE-ASKABLE: each one says the model wrote something this
 * schema refuses, and the next call may write something else. A refusal another
 * call cannot fix is a {@link TerminalRejection} instead, and the split is the
 * whole point rather than bookkeeping: the loop pays a provider once per member
 * of this union and never for a member of that one.
 */
export type StructuredOutputRejection = 'no_tool_call' | 'schema_invalid' | 'exactness_violated'

/** The code each rejection surfaces as. Total by construction. */
const CODE_BY_REJECTION: Record<StructuredOutputRejection, AIErrorCode> = {
  no_tool_call: 'output_tool_call_missing',
  schema_invalid: 'output_schema_invalid',
  exactness_violated: 'output_exactness_violated',
}

/**
 * A refusal no further priced call can repair, so the loop stops on it.
 *
 * `unavailable` was here alone and its early return read as a special case for
 * the host's validator. It never was one: it is the first member of this
 * vocabulary, and the second is what this rail adds. A host's own schema being
 * unenforceable is the same shape as the host's own validator not answering, and
 * the ONLY reason it used to be re-asked is that the catch below could not tell
 * it apart from a value the model got wrong.
 */
export type TerminalRejection = 'unavailable' | 'schema_unusable' | 'caller_aborted'

/**
 * The code each terminal refusal answers with. Total by construction, which is
 * what makes the loop's stop decision derive from this vocabulary rather than
 * from a hand-written condition that a fourth member would walk straight past.
 *
 * `caller_aborted` is in this vocabulary rather than in a `termination` field
 * beside it, which is where the design that specified this put it. A second field
 * saying why the loop stopped is derivable from this one and from `ok`, so it
 * would be the redundant device: two writers, one of which can disagree with the
 * other, for a fact the rejection already carries. `request_aborted` is also the
 * code the rest of this package already answers an abort with (`TOOL_ABORT_CAUSES`,
 * the egress classifier's `aborted` row), and NOT `tenant_scope_mismatch`, which
 * the design named: that one is a 500 documented as an internal invariant and
 * never a client fault, so a reader closing a tab would raise it.
 */
const CODE_BY_TERMINAL: Record<TerminalRejection, AIErrorCode> = {
  unavailable: 'output_parse_unavailable',
  schema_unusable: 'extract_schema_unusable',
  caller_aborted: 'request_aborted',
}

/**
 * What the catch around the shipped subset checker can actually catch.
 *
 * Not `SchemaCheckErrorKind`, which is what the first version of this map was
 * total over, and the difference is the defect: the checker's three kinds are
 * what it THROWS deliberately, and a catch also receives whatever else the call
 * raised. The map below is total over this union, so the unexpected throw has an
 * arm of its own instead of falling into the re-askable verdict by being last.
 */
type CheckFailure = SchemaCheckErrorKind | 'unknown_throw'

/**
 * What one call to the model produced, as the caller reports it to the loop.
 *
 * Two kinds, and there is deliberately no third for "the model declined". A
 * refusal is not a bad answer to ask again for: re-asking buys the same refusal
 * at full price, so the caller THROWS `output_stop_unexpected` (422, fatal)
 * rather than reporting it here. The distinction is worth stating because
 * `no_tool_call` is the tempting place to file it, and filing it there would
 * spend every configured re-ask on a model that already said no.
 */
export type StructuredOutputAttempt =
  /**
   * The forced tool came back; `raw` is its argument text, unparsed.
   *
   * `AdmittedPayload` AND NOT `string`, which is X1's inexpressibility claim at the
   * one line that matters: `{ kind: 'arguments', raw: call.arguments }` cannot be
   * written from a value the producer captured, because a plain `string` is not
   * assignable to the brand and the only mint is inside the one-shot collector,
   * which reads what the output gate RETURNED. Re-adding the capture is therefore
   * a compile error here as well as a scan violation there.
   */
  | { readonly kind: 'arguments'; readonly raw: AdmittedPayload }
  /** The model answered without calling the tool it was told to call. */
  | { readonly kind: 'no_tool_call'; readonly detail: string }

/** What one validation produced. A union, so a caller cannot read a value off a refusal. */
export type StructuredOutputValidation =
  | { readonly ok: true; readonly value: Record<string, unknown> }
  | {
      readonly ok: false
      readonly rejection: Exclude<StructuredOutputRejection, 'no_tool_call'>
      readonly problems: readonly string[]
    }
  /** Not a verdict on the answer: the host's own rail did not give one. */
  | { readonly ok: false; readonly rejection: TerminalRejection; readonly detail: string }

/** What the caller is handed to compose the re-ask with. */
export interface RepairInstruction {
  /** 1-based index of the attempt that failed. */
  readonly attempt: number
  readonly rejection: StructuredOutputRejection
  /** Field-level reasons, each naming a path and never echoing a value. */
  readonly problems: readonly string[]
  /** A ready-made turn for the model, bounded so a re-ask cannot inflate the prompt. */
  readonly instruction: string
}

/** The end of the whole exchange. `ok: false` carries the code the caller answers with. */
export type StructuredOutputResult =
  | {
      readonly ok: true
      readonly value: Record<string, unknown>
      /** How many calls it took, including the first. */
      readonly attempts: number
    }
  | {
      readonly ok: false
      readonly code: AIErrorCode
      /**
       * Why it stopped, and it is the ONE field that says so. A
       * {@link TerminalRejection} member is a refusal no further call can repair,
       * and the rest are the model's to fix.
       */
      readonly rejection: StructuredOutputRejection | TerminalRejection
      readonly detail: string
      readonly attempts: number
    }

/** Problems quoted back to the model. Past a handful the answer is wrong, not nearly right. */
const MAX_REPAIR_PROBLEMS = 5
/** Bound on the re-ask turn. It is prompt, and prompt is charged. */
const MAX_REPAIR_INSTRUCTION_CHARS = 800
/** Bound on a host validator's message before it is quoted into a problem. */
const MAX_PARSER_MESSAGE_CHARS = 120

/**
 * Validate one answer, and say which of the three ways it failed.
 *
 * Order matters and is not negotiable:
 *
 * 1. **Bound, then parse.** An answer past the bound is refused before
 *    `JSON.parse` sees it, the same rule the tool-input side follows.
 * 2. **Rebuild prototype-safely.** `__proto__`, `constructor` and `prototype`
 *    are dropped at every level before anything else looks at the value,
 *    including the host's validator.
 * 3. **Exactness, always.** Checked here, against the raw parsed value, because
 *    a host `parseOutput` supersedes the subset checker and this is the one rule
 *    that must not be superseded: by the time any validator runs, a number has
 *    already been through `JSON.parse` and the cent is gone.
 * 4. **Then the schema**, by the host's validator if it has one, by the shipped
 *    subset checker if it does not.
 */
export async function validateStructuredOutput(options: {
  readonly schema: CompiledExtractSchema
  readonly raw: string
  readonly settings: ExtractSettings
  readonly signal: AbortSignal
  readonly tenantId?: string | undefined
}): Promise<StructuredOutputValidation> {
  const { schema, raw, settings, signal, tenantId } = options

  const text = typeof raw === 'string' && raw.length > 0 ? raw : '{}'
  if (text.length > settings.maxOutputChars) {
    return invalid(schema, tenantId, [
      `the answer is longer than the ${settings.maxOutputChars}-character bound`,
    ])
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text)
  } catch {
    return invalid(schema, tenantId, ['the answer is not valid JSON'])
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    return invalid(schema, tenantId, ['the answer must be a JSON object'])
  }
  // THROUGH THE SAME CLASSIFIER THE CATCH BELOW USES, because this call can now
  // refuse. It is outside the `JSON.parse` try above, so before X4 gave the walk a
  // bound there was nothing here that could throw; with one, a value nested past
  // the ceiling would have left this function uncaught and arrived at the edge as
  // an untyped 500, which is the exact failure shape the bound exists to replace.
  // `classifyCheckFailure` routes it as `shape`, so it is re-askable: the schema is
  // fine and what came back too deep is the model's answer.
  let safe: Record<string, unknown>
  try {
    safe = deepSanitize(parsed, WALK_ROOT) as Record<string, unknown>
  } catch (error) {
    return CHECK_FAILURE_ARMS[classifyCheckFailure(error)](error, schema, tenantId)
  }

  const exactness = auditExactness({ schema: schema.schema, value: safe, path: schema.name })
  if (exactness.length > 0) {
    emitRejection(schema, tenantId, 'exactness_violated')
    return { ok: false, rejection: 'exactness_violated', problems: exactness }
  }

  if (settings.parser !== undefined) {
    return runHostParser(settings.parser, safe, options)
  }

  try {
    const value = validateAgainstSchema({
      schema: schema.schema,
      value: safe,
      path: schema.name,
    }) as Record<string, unknown>
    return { ok: true, value }
  } catch (error) {
    return CHECK_FAILURE_ARMS[classifyCheckFailure(error)](error, schema, tenantId)
  }
}

/**
 * Say which of the four things the catch above caught, and nothing else.
 *
 * Sole producer of {@link CheckFailure}, so there is one place where a throw
 * becomes a classification. The arm it cannot name is the one that matters: a
 * throw that is not a `SchemaCheckError` is `unknown_throw` by name rather than
 * by being whatever the last branch happened to be.
 */
function classifyCheckFailure(error: unknown): CheckFailure {
  return error instanceof SchemaCheckError ? error.kind : 'unknown_throw'
}

/**
 * What each classification means for the answer, and for the bill.
 *
 * Total over {@link CheckFailure} by construction, so a fourth
 * `SchemaCheckErrorKind` breaks the build on this object rather than defaulting
 * into the re-askable verdict. That default is the defect: `'schema'` means the
 * HOST declared something this checker cannot enforce and `'unknown_throw'`
 * means the checker itself broke, and neither becomes true on a second call, so
 * both used to be bought once per configured repair attempt and blamed on the
 * model. Only `'shape'` and `'exactness'` are the model's to fix.
 */
const CHECK_FAILURE_ARMS: Record<
  CheckFailure,
  (
    error: unknown,
    schema: CompiledExtractSchema,
    tenantId: string | undefined
  ) => StructuredOutputValidation
> = {
  shape: (error, schema, tenantId) =>
    invalid(schema, tenantId, [
      error instanceof SchemaCheckError ? error.message : 'the answer does not match the schema',
    ]),
  exactness: (error, schema, tenantId) => {
    emitRejection(schema, tenantId, 'exactness_violated')
    return {
      ok: false,
      rejection: 'exactness_violated',
      problems: [error instanceof SchemaCheckError ? error.message : 'an exact field was a number'],
    }
  },
  schema: (error, schema, tenantId) =>
    unusable(
      schema,
      tenantId,
      error instanceof SchemaCheckError
        ? error.message
        : `the ${schema.name} schema cannot be enforced`
    ),
  // Deliberately the same destination as `schema` and deliberately a separate
  // arm. What they share is that no further call can fix either; what differs is
  // who reads the detail, so folding them would be the collapse this rail exists
  // to undo one layer down.
  unknown_throw: (error, schema, tenantId) =>
    unusable(
      schema,
      tenantId,
      `checking the answer against ${schema.name} failed: ${messageOf(error)}`
    ),
}

/**
 * Run the host's validator on a leash, and believe only what it returns cleanly.
 *
 * A throw is how a parser refuses, so it is a re-askable rejection carrying the
 * parser's own message. A deadline is not a verdict: it says the rail is not
 * answering, which is an operator's problem and not the model's, so it stops the
 * exchange instead of spending another call on it.
 */
async function runHostParser(
  parser: OutputParser,
  safe: Record<string, unknown>,
  options: {
    readonly schema: CompiledExtractSchema
    readonly settings: ExtractSettings
    readonly signal: AbortSignal
    readonly tenantId?: string | undefined
  }
): Promise<StructuredOutputValidation> {
  const { schema, settings, signal, tenantId } = options
  const call = await runHostCallback({
    parent: signal,
    timeoutMs: settings.parseTimeoutMs,
    label: 'parseOutput',
    work: (deadline) => parser.parse({ value: safe, schemaName: schema.name, signal: deadline }),
  })
  if (!call.ok) return PARSER_ARMS[call.cause](call, schema, tenantId)

  // K1 (D12-I1). ONE ADMISSION, CALLED FROM HERE AND FROM THE HARNESS. `conformance.ts:582`
  // checked that a parser's return is an object and stopped there, and nothing on either side
  // noticed a parser that ERASES the answer: `runHostParser` already held the input as `safe` and
  // never compared the two. `admitParserReturn` is where the comparison lives, so the harness
  // reports what a request path refuses rather than a paraphrase of a third of it.
  const admission = admitParserReturn({ input: safe, returned: call.value })
  if (!admission.ok) {
    // THE TWO REFUSALS HAVE DIFFERENT DESTINATIONS AND THAT IS A DECISION, not a shape. The
    // not-an-object arm keeps `invalid`, which is where it already went and is a re-askable
    // verdict. `answer_erased` goes to `unusable`, whose docblock says why in words that fit it
    // exactly: "the bug is a deployment's declaration, the operator who reads it is whoever edits
    // that file". A parser that erases the answer erases it again on the next attempt, so routing
    // it to the re-askable arm would buy a paid re-ask per configured repair and blame the model
    // for the host's parser, which is the correction `CHECK_FAILURE_ARMS` records one screen up.
    return admission.reason === 'returned_not_object'
      ? invalid(schema, tenantId, [admission.detail])
      : unusable(schema, tenantId, admission.detail)
  }
  if (admission.kind === 'kept') return { ok: true, value: safe }
  // Deep, not shallow: a host validator may build a nested object, and the
  // whole return becomes the answer, so drop any dangerous key at EVERY level
  // (symmetric with the sanitize applied on the way in).
  //
  // Inside the SAME classifier the rest of this function uses, because the walk can
  // refuse now: a host that returns something nested past the ceiling would
  // otherwise leave here uncaught.
  try {
    return { ok: true, value: deepSanitize(admission.value, WALK_ROOT) as Record<string, unknown> }
  } catch (error) {
    return CHECK_FAILURE_ARMS[classifyCheckFailure(error)](error, schema, tenantId)
  }
}

/** Why {@link admitParserReturn} refuses what a host parser handed back. */
export type ParserReturnRefusal = 'returned_not_object' | 'answer_erased'

/**
 * What came of a host parser's return value. `kept` is the parser accepting what it was given.
 *
 * THREE ARMS AND NOT A `Record<string, unknown> | null`, which is K2's subject one module over: a
 * `null` standing for "accept the input" is a sentinel doubling as a value, and the next reader
 * writing `if (value === null)` cannot tell it from a parser that answered `null` on purpose.
 */
export type ParserReturnAdmission =
  | { readonly ok: true; readonly kind: 'kept' }
  | { readonly ok: true; readonly kind: 'replaced'; readonly value: Record<string, unknown> }
  | { readonly ok: false; readonly reason: ParserReturnRefusal; readonly detail: string }

/**
 * Admit what a host's `parseOutput` handed back, which nothing admitted before.
 *
 * K1's fourth gap row, and the only one whose production side DID NOT EXIST: the table reads
 * "`conformance.ts:582` | `admitParserReturn`, which does not exist", and the consequence it names
 * is that "a parser that erases the answer is caught by neither side". The harness checked that
 * the return was an object; `runHostParser` checked the same thing and then sanitised; and the
 * whole return becomes the answer, so a parser that hands back `{}` replaces an extraction with
 * nothing and the only signal is an empty audit row.
 *
 * ## THE RULE IS DELIBERATELY THE WEAK ONE, AND IT IS WEAKER THAN K1 WROTE IT
 *
 * Not deep equality. `config/output_parser.ts` explicitly permits a parser to coerce, restructure
 * and add derived fields, so any predicate strong enough to call a transform wrong would refuse
 * the documented use of the seam. What is left is the one case no legitimate transform produces:
 * the answer going away, which is an object with zero own keys where the input carried some.
 *
 * **K1 NAMES A SECOND CLAUSE AND THE TREE REFUTES IT.** The invariant reads "a returned object
 * with zero own keys where `input` carried keys, OR ONE DROPPING EVERY TOP-LEVEL KEY of `input`,
 * is `answer_erased`", and the second half refuses exactly the restructure the seam documents. The
 * witness shipped before this rail: `behavior_structured_output.spec.ts`'s "what it returns is
 * sanitized on the way back too" hands the parser `{"number":"A-1","total":"1.00"}` and accepts
 * `{"ok":true,"nested":{...}}`, which shares no top-level key with its input and is a parser doing
 * its job. Implemented as written, that case went red. So there is one clause, and the second is
 * recorded here rather than softened in silence.
 *
 * ## WHAT IS NOT CLOSED, and K1 says so in its own residues
 *
 * A parser that MISTRANSLATES the answer, key-preserving and type-correct and semantically wrong,
 * is caught by nothing here and by nothing in production, because no predicate over an input and
 * an output pair separates a legitimate transform from a wrong one. And a brand forces a shape,
 * never a behaviour: this being the rule on BOTH sides means that where it is weak, both halves
 * are weak in the same way.
 */
export function admitParserReturn(options: {
  readonly input: Record<string, unknown>
  readonly returned: unknown
}): ParserReturnAdmission {
  const { input, returned } = options
  // Nothing back is the documented way to accept the value as given, and it is an ADMISSION with
  // its own member rather than a value that happens to be falsy.
  if (returned === undefined || returned === null) return { ok: true, kind: 'kept' }
  if (typeof returned !== 'object' || Array.isArray(returned)) {
    return {
      ok: false,
      reason: 'returned_not_object',
      detail: 'parseOutput must return an object',
    }
  }
  const expected = Object.keys(input).length
  if (expected > 0 && Object.keys(returned as Record<string, unknown>).length === 0) {
    return {
      ok: false,
      reason: 'answer_erased',
      detail:
        `parseOutput returned an object with no keys at all for an answer that carried ` +
        `${expected}; the return REPLACES the answer, so this erases the extraction rather ` +
        `than validating it`,
    }
  }
  return { ok: true, kind: 'replaced', value: returned as Record<string, unknown> }
}

/**
 * What each cause means for an answer the host's validator never finished judging.
 *
 * Total over {@link HostCallFailure}, and the three destinations are all different,
 * which is the argument for the union being three members rather than two. The
 * `catch` this replaces tested `signal.aborted || deadline.aborted` and answered
 * ONE rejection for both, varying only the sentence; the third case fell past it
 * into the re-askable arm, which is right for a parser that refuses and wrong for
 * anything else that could come out of the same `catch`.
 *
 * `caller_aborted` reaches a terminal rejection that X3 had already put in the
 * vocabulary for the repair loop's own abort exit, so the two paths that mean "the
 * reader left" now answer one code. `seam_deadline` is the host's rail not
 * answering, which is what `output_parse_unavailable` was always for. And
 * `seam_threw` stays the re-askable rejection carrying the parser's own message,
 * because a throw is how a `parseOutput` refuses and that is this seam's
 * documented contract.
 */
const PARSER_ARMS: Record<
  HostCallFailure,
  (
    call: Extract<HostCallOutcome<unknown>, { ok: false }>,
    schema: CompiledExtractSchema,
    tenantId: string | undefined
  ) => StructuredOutputValidation
> = {
  caller_aborted: (call) => ({
    ok: false,
    rejection: 'caller_aborted',
    detail: call.detail,
  }),
  seam_deadline: (call) => ({ ok: false, rejection: 'unavailable', detail: call.detail }),
  seam_threw: (call, schema, tenantId) => {
    const message = call.error instanceof Error ? call.error.message : ''
    return invalid(schema, tenantId, [
      message.length > 0
        ? `parseOutput rejected the answer: ${message.slice(0, MAX_PARSER_MESSAGE_CHARS)}`
        : 'parseOutput rejected the answer',
    ])
  },
}

/**
 * Ask, validate, and ask again a bounded number of times.
 *
 * The model call is the caller's: it passes `call`, which does whatever that
 * operation does (assemble the turn, force the tool, drain the stream) and
 * reports back only what happened. That keeps this loop pure enough to test
 * against every failure ordering without a provider, and keeps the decision that
 * matters — how many times we are willing to pay — in one readable place.
 *
 * A client that hangs up stops the loop rather than buying a re-ask nobody will
 * read.
 */
export async function extractWithRepair(options: {
  readonly schema: CompiledExtractSchema
  readonly settings: ExtractSettings
  readonly signal: AbortSignal
  readonly tenantId?: string | undefined
  readonly call: (input: {
    readonly attempt: number
    readonly repair: RepairInstruction | null
  }) => Promise<StructuredOutputAttempt>
}): Promise<StructuredOutputResult> {
  const { schema, settings, signal, tenantId, call } = options
  const total = 1 + settings.maxRepairAttempts

  let repair: RepairInstruction | null = null
  let attempts = 0

  for (let attempt = 1; attempt <= total; attempt++) {
    if (attempt > 1 && signal.aborted) {
      // A `return` and not a `break`, which is the whole repair. `signal` here is
      // the liveness handle, so this branch means the CLIENT went away between two
      // attempts; falling out of the loop reached the exhaustion return below,
      // which reports whatever the PREVIOUS attempt was refused for. So a reader
      // who navigated away was filed as a schema the model could not satisfy, with
      // an attempt count to match, and nothing downstream could tell them apart.
      return terminal(
        'caller_aborted',
        `the caller went away after ${attempts} attempt(s)`,
        attempts
      )
    }
    attempts = attempt

    const produced = await call({ attempt, repair })
    if (produced.kind === 'no_tool_call') {
      emitRejection(schema, tenantId, 'no_tool_call', attempt)
      repair = composeRepair(schema, attempt, 'no_tool_call', [produced.detail])
      continue
    }

    const outcome = await validateStructuredOutput({
      schema,
      raw: produced.raw,
      settings,
      signal,
      tenantId,
    })
    if (outcome.ok) return { ok: true, value: outcome.value, attempts: attempt }
    // One exit for every refusal another call cannot repair, and which ones those
    // are is read off `CODE_BY_TERMINAL` rather than listed here. The condition was
    // `=== 'unavailable'` and that is why the host-schema fault was re-asked: it
    // was a terminal refusal with nothing to match it, so it fell through to the
    // re-ask below and was bought once per configured attempt.
    if (isTerminal(outcome)) return terminal(outcome.rejection, outcome.detail, attempt)
    repair = composeRepair(schema, attempt, outcome.rejection, outcome.problems)
  }

  // Nothing was ever asked (a zero-attempt configuration cannot happen: the total
  // is one plus a non-negative bound), so `repair` always describes the last failure.
  const last = repair
  const rejection = last?.rejection ?? 'schema_invalid'
  return {
    ok: false,
    code: CODE_BY_REJECTION[rejection],
    rejection,
    detail: describeExhaustion(schema, rejection, attempts, last?.problems ?? []),
    attempts,
  }
}

/**
 * Is this refusal one no further priced call can repair?
 *
 * Answered from {@link CODE_BY_TERMINAL} and not from a list written here, which
 * is what makes a new terminal member reach the loop's exit by existing. The
 * predicate is the narrowing half: without it the `detail` arm and the
 * `problems` arm are both `ok: false` and a caller reads whichever field the
 * compiler lets it.
 */
function isTerminal(
  outcome: Extract<StructuredOutputValidation, { ok: false }>
): outcome is Extract<StructuredOutputValidation, { rejection: TerminalRejection }> {
  return Object.hasOwn(CODE_BY_TERMINAL, outcome.rejection)
}

/** The one shape a terminal stop takes, so its code and its rejection cannot disagree. */
function terminal(
  rejection: TerminalRejection,
  detail: string,
  attempts: number
): StructuredOutputResult {
  return { ok: false, code: CODE_BY_TERMINAL[rejection], rejection, detail, attempts }
}

/** The re-ask turn: what was wrong, and the one rule a model gets wrong most. */
function composeRepair(
  schema: CompiledExtractSchema,
  attempt: number,
  rejection: StructuredOutputRejection,
  problems: readonly string[]
): RepairInstruction {
  const quoted = problems.slice(0, MAX_REPAIR_PROBLEMS).join('; ')
  const exactness =
    schema.exactFields.length > 0
      ? ` These fields must be written as strings, digits and decimal point only, never as ` +
        `numbers: ${schema.exactFields.join(', ')}.`
      : ''
  const head =
    rejection === 'no_tool_call'
      ? `The previous answer did not call the ${schema.name} tool`
      : `The previous answer was not accepted`
  const instruction =
    `${head}: ${quoted}. Answer again by calling the ${schema.name} tool with every field ` +
    `exactly as its schema declares it.${exactness}`
  return {
    attempt,
    rejection,
    problems,
    instruction: instruction.slice(0, MAX_REPAIR_INSTRUCTION_CHARS),
  }
}

function describeExhaustion(
  schema: CompiledExtractSchema,
  rejection: StructuredOutputRejection,
  attempts: number,
  problems: readonly string[]
): string {
  const tail = problems.slice(0, MAX_REPAIR_PROBLEMS).join('; ')
  if (rejection === 'no_tool_call') {
    return `the model did not call the ${schema.name} tool in ${attempts} attempt(s): ${tail}`
  }
  if (rejection === 'exactness_violated') {
    return (
      `the model wrote a number where ${schema.name} declares an exact field, in ${attempts} ` +
      `attempt(s): ${tail}`
    )
  }
  return `the answer did not match ${schema.name} in ${attempts} attempt(s): ${tail}`
}

function invalid(
  schema: CompiledExtractSchema,
  tenantId: string | undefined,
  problems: readonly string[]
): StructuredOutputValidation {
  emitRejection(schema, tenantId, 'schema_invalid')
  return { ok: false, rejection: 'schema_invalid', problems }
}

/**
 * The host's own declaration cannot be enforced, so no answer can be judged.
 *
 * Its own guard rather than a fourth `rejection` value under
 * `guard.ai_output_schema_invalid`, and the registry entry for that one says why
 * in its own words: the three reasons share it "because they are one class of
 * event (the model's answer was not usable)". This is not that class. The bug is
 * a deployment's declaration, the operator who reads it is whoever edits that
 * file, and leaving it on the model's counter is what let a schema nothing could
 * enforce look like a model that would not comply.
 */
function unusable(
  schema: CompiledExtractSchema,
  tenantId: string | undefined,
  detail: string
): StructuredOutputValidation {
  emitAiGuardEvent('guard.ai_extract_schema_unusable', {
    ...(tenantId !== undefined ? { tenantId } : {}),
    metadata: { schema: schema.name.slice(0, AI_GUARD_METADATA_MAX_CHARS) },
  })
  return { ok: false, rejection: 'schema_unusable', detail }
}

/** A throw's message, bounded, for a detail a client reads. Never the value. */
function messageOf(error: unknown): string {
  const message = error instanceof Error ? error.message : ''
  return message.length > 0
    ? message.slice(0, MAX_PARSER_MESSAGE_CHARS)
    : 'the checker raised something with no message'
}

/**
 * Report the trip. The metadata is the schema name, the reason and the attempt
 * number: all three are ours or the host's, and none of them is content. The
 * field paths stay out even though they are schema-declared, because a schema
 * key can be as telling as a value once it is in a dashboard.
 */
function emitRejection(
  schema: CompiledExtractSchema,
  tenantId: string | undefined,
  rejection: StructuredOutputRejection,
  attempt = 1
): void {
  emitAiGuardEvent('guard.ai_output_schema_invalid', {
    ...(tenantId !== undefined ? { tenantId } : {}),
    metadata: { schema: schema.name.slice(0, AI_GUARD_METADATA_MAX_CHARS), rejection, attempt },
  })
}

/** A positive bound: absent or nonsense takes the default, and everything clamps down. */
function clamp(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 1) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}

/** The same, for a bound whose zero is meaningful: zero re-asks is a real choice. */
function clampFromZero(value: number | undefined, fallback: number, ceiling: number): number {
  const v = value ?? fallback
  if (!Number.isInteger(v) || v < 0) return Math.min(fallback, ceiling)
  return Math.min(v, ceiling)
}
