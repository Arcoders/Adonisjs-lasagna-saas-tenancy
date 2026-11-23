import { test } from '@japa/runner'
import {
  MAX_AI_CALLER_MODEL_CHARS,
  callerModelRejection,
} from '../../../src/audit/caller_bounds.js'
import { AI_AUDIT_COLUMN_BOUNDS, boundAuditStrings } from '../../../src/audit/ai_audit_writer.js'
import { sampleAuditRow } from '../../helpers/fake_audit_db.js'

/**
 * X5 of `06-extraction.md` (D3-I5): no value a caller chose decides what an append-only audit row
 * says about them.
 *
 * NOTHING DROVE THE OLD RULE AT ALL, which is why this file exists rather than an amendment. The
 * four controllers each carried
 * `if (body.model !== undefined && (typeof body.model !== 'string' || body.model.length === 0))`,
 * and no spec in the suite reached any of them: the parse functions are module-private, and no
 * behavioural case sent a bad `model`. Four copies of one rule, none of them bounding the length,
 * and none of them observed.
 *
 * The split here is the rail's: this file holds the RULE and its derivation, one behavioural case
 * in `behavior_extract_controller.spec.ts` holds a surface end to end, and
 * `check-ai-caller-model-bounded.mjs` holds that all four surfaces go through the rule, since the
 * parsers cannot be called from a spec.
 */
/**
 * `sampleAuditRow` rather than a row written out here, which is the lesson this rail has already
 * met twice in a worse place: a shape re-declared beside the interface it doubles stops matching it
 * in silence, and two spine doubles were found failing at RUNTIME for exactly that.
 */
const row = (model: string) => sampleAuditRow({ tenantId: 't1', model })

test.group('contracts: a caller-chosen model fits the column that records it', () => {
  test('the bound IS the audit column width, derived and not declared beside it', ({ assert }) => {
    // X6's lesson one rail later. An independent literal here would advertise a maximum the trail
    // cannot hold the moment either number moves, and the two would be edited by different people
    // a year apart. `AI_AUDIT_COLUMN_BOUNDS` is itself held against the migration stubs in both
    // directions by `contracts_ai_audit_column_bounds.spec.ts`, so the chain from a request to a
    // `varchar` width is complete and every link in it is checked by something.
    assert.equal(MAX_AI_CALLER_MODEL_CHARS, AI_AUDIT_COLUMN_BOUNDS.model)
  })

  test('absent passes, blank and non-string refuse, with the reason the caller is told', ({
    assert,
  }) => {
    // Absent is a pass and not a gap: `model` is optional at every surface, and what is absent is
    // what the router resolves a default for.
    assert.isUndefined(callerModelRejection(undefined))
    assert.isUndefined(callerModelRejection('claude-opus-4-8'))
    assert.match(callerModelRejection('') ?? '', /non-empty string/)
    assert.match(callerModelRejection(42) ?? '', /non-empty string/)
    assert.match(callerModelRejection(null) ?? '', /non-empty string/)
  })

  test('a name AT the bound passes and one over it refuses, naming the figure', ({ assert }) => {
    // Both sides, because a bound tested from one side is a bound that could be off by one in
    // the direction nobody looked.
    assert.isUndefined(callerModelRejection('m'.repeat(MAX_AI_CALLER_MODEL_CHARS)))
    const rejection = callerModelRejection('m'.repeat(MAX_AI_CALLER_MODEL_CHARS + 1))
    assert.isDefined(rejection)
    assert.include(rejection!, String(MAX_AI_CALLER_MODEL_CHARS))
    // And it says WHY, because "must be at most 255 characters" on a model name reads as an
    // arbitrary limit until somebody says which column it is the width of.
    assert.include(rejection!, 'audit column')
  })

  test('THE SENTENCE THE BOUND EXISTS FOR: at the bound the trail records what was asked', ({
    assert,
  }) => {
    // The end-to-end claim, through the real writer bound rather than asserted about it. A name at
    // the ceiling survives `boundAuditStrings` untouched, so the row states what the caller asked
    // for; one character more is TRUNCATED, and the append-only trail would then say for ever that
    // this request asked for a model it did not ask for. That truncation is right at the writer,
    // whose job is that the row survives at all, and it is why the refusal belongs at the parser
    // where the caller is still there to be told.
    const exact = 'm'.repeat(MAX_AI_CALLER_MODEL_CHARS)
    assert.equal(boundAuditStrings(row(exact)).model, exact)

    const tooLong = `${exact}X`
    const bounded = boundAuditStrings(row(tooLong)).model
    assert.notEqual(bounded, tooLong, 'the writer truncates, which is why the parser refuses')
    assert.lengthOf(bounded!, MAX_AI_CALLER_MODEL_CHARS)
  })
})
