import { test } from '@japa/runner'
// The I13 guard is a repo-root script (it runs in `npm run check`); import its
// pure auditor to exercise the rule that JSON crossing into the gateway is
// schema-validated rather than believed.
import { auditOutputValidation } from '../../../../../scripts/check-ai-invariant-13.mjs'

/** The validator module has to be present or the whole scan is vacuous. */
const validatorModule = {
  path: 'packages/ai/src/extraction/schema_check.ts',
  source: 'export function validateAgainstSchema(options) {}',
}

/** Two callers, so the anti-inert half is satisfied. */
const toolCaller = {
  path: 'packages/ai/src/tools/tool_input.ts',
  source: "JSON.parse(text)\nreturn validateAgainstSchema({ schema, value, path: 'arguments' })",
}
const outputCaller = {
  path: 'packages/ai/src/extraction/structured_output.ts',
  source: "JSON.parse(text)\nreturn validateAgainstSchema({ schema, value, path: 'out' })",
}

/** The self-written envelopes the scan exempts by name, so it does not report them stale. */
const idempotency = {
  path: 'packages/ai/src/async/idempotency.ts',
  source: 'const parsed = JSON.parse(raw)',
}
const outputDlp = {
  path: 'packages/ai/src/extraction/output_dlp.ts',
  source: 'const parsed = JSON.parse(Buffer.from(segment, "base64url").toString("utf8"))',
}
/** The companion session record: written by this package, versioned, read totally. */
const companion = {
  path: 'packages/ai/src/companion/companion_envelope.ts',
  source: 'value = JSON.parse(raw)',
}
/** The extraction reads back an answer it serialized itself, after validating it. */
const extraction = {
  path: 'packages/ai/src/extraction/ai_extract_controller.ts',
  source: 'ctx.response.status(cached.status).send(JSON.parse(cached.body))',
}

const baseline = [
  validatorModule,
  toolCaller,
  outputCaller,
  idempotency,
  outputDlp,
  extraction,
  companion,
]

test.group('architectural: I13 output-validation guard', () => {
  test('the validator plus two callers plus the named envelopes passes', ({ assert }) => {
    assert.deepEqual(auditOutputValidation(baseline, []), [])
  })

  test('a gateway module that parses model JSON without validating is a violation', ({
    assert,
  }) => {
    // The shape a fifth operation would add by hand: parse the answer, return the
    // object, and nothing anywhere checked it was the answer that was asked for.
    const problems = auditOutputValidation(
      [
        ...baseline,
        {
          path: 'packages/ai/src/gateway/ai_summarise_controller.ts',
          source: 'const answer = JSON.parse(raw)\nreturn response.json(answer)',
        },
      ],
      []
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /without validating it against a schema/)
  })

  test('the exactness audit counts as validating', ({ assert }) => {
    // A module may hand the schema check to the host's parseOutput and still be
    // doing its job, as long as the exactness walk ran.
    assert.deepEqual(
      auditOutputValidation(
        [
          ...baseline,
          {
            path: 'packages/ai/src/gateway/other_op.ts',
            source: 'const v = JSON.parse(raw)\nauditExactness({ schema, value: v, path: "x" })',
          },
        ],
        []
      ),
      []
    )
  })

  test('a parse OUTSIDE the gateway is not this scan’s business', ({ assert }) => {
    // Wire decoding, queue payloads and stored metadata are other invariants'
    // problems; a scan that grew to cover them would need an allowlist so long
    // that nobody would read it.
    assert.deepEqual(
      auditOutputValidation(
        [
          ...baseline,
          {
            path: 'packages/ai/src/egress/wire/anthropic_sse.ts',
            source: 'const value = JSON.parse(data)',
          },
        ],
        []
      ),
      []
    )
  })

  test('a commented-out parse is not a parse', ({ assert }) => {
    assert.deepEqual(
      auditOutputValidation(
        [
          ...baseline,
          { path: 'packages/ai/src/gateway/notes.ts', source: '// never JSON.parse(raw) here' },
        ],
        []
      ),
      []
    )
  })

  test('an allowlist entry that no longer parses anything is reported stale', ({ assert }) => {
    // Otherwise the entry stops describing anything and the next module to take
    // that path inherits an exemption nobody granted.
    const problems = auditOutputValidation(
      [validatorModule, toolCaller, outputCaller, outputDlp, extraction, companion],
      []
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /no longer parses JSON in the gateway/)
  })

  test('a missing validator module fails rather than passing vacuously', ({ assert }) => {
    const problems = auditOutputValidation(
      [toolCaller, outputCaller, idempotency, outputDlp, extraction, companion],
      []
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /missing; I13 has no validator/)
  })

  test('one caller means the generalisation was undone', ({ assert }) => {
    const problems = auditOutputValidation(
      [validatorModule, toolCaller, idempotency, outputDlp, extraction, companion],
      []
    )
    assert.lengthOf(problems, 1)
    assert.match(problems[0] ?? '', /fewer than two callers/)
  })
})
