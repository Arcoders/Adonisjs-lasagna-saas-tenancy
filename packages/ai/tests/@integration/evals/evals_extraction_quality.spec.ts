import { test } from '@japa/runner'
import { admittedForTests } from '../../helpers/admitted_payload.js'
import {
  failLoudIfEvalSetRequired,
  evalSetRequired,
} from '../../../../sol/tests/helpers/eval_set.js'
import ClaudeProvider from '../../../src/egress/providers/claude_provider.js'
import { compileExtractSchema } from '../../../src/extraction/extract_schema.js'
import { buildExtractTurns } from '../../../src/extraction/extract_turns.js'
import {
  extractWithRepair,
  resolveExtractSettings,
  type StructuredOutputAttempt,
} from '../../../src/extraction/structured_output.js'
import {
  scoreExtraction,
  aggregateEvalScores,
  evalPrecision,
  evalRecall,
  type EvalDocumentScore,
} from '../../../src/testing/eval_score.js'
import { loadEvalCorpus, readEvalDocument, type EvalCase } from '../../helpers/eval_corpus.js'
import { EVAL_SCHEMAS } from './schemas.js'

/**
 * The evaluation tier: how well does a real model answer real documents whose
 * right answer somebody already checked.
 *
 * WHAT THIS MEASURES, AND WHAT IT DOES NOT. It measures the model, the schema and
 * the prompt: the turns are assembled by `buildExtractTurns`, the same function
 * the extract controller calls, and the answer is validated and re-asked by
 * `extractWithRepair`, the same loop. It does NOT measure the HTTP gates, the
 * budget, the audit chain or the router; those have their own tiers, and putting
 * them in the path here would mean a quota refusal scored as a model that could
 * not read an invoice.
 *
 * WHY IT IS NOT IN CI BY DEFAULT. It needs two things a normal machine does not
 * have: the documents, which are somebody's papers and therefore git-ignored, and
 * a provider key, which costs money per run. So it self-skips, and the skip is
 * loud where it matters: a job that owns a corpus sets `REQUIRE_EVAL_SET=1`, and
 * `bin/test.evals.ts` then turns any skip in the tier into a failure. A green run
 * that scored nothing is the one outcome this tier must never produce.
 *
 * WHAT THE NUMBERS ARE FOR. Two things, and the second is the one that keeps
 * being worth the cost. First, a regression gate: the floors in
 * `expected/floors.json` are the host's, per family, and a model that drops below
 * one fails the run. Second, a way to CHOOSE: point `EVAL_MODEL` at a different
 * model and the same corpus says which one is better at these documents, which no
 * published benchmark can answer and which only gets harder to answer as the
 * shortlist grows.
 */

const KEY = process.env.ANTHROPIC_API_KEY
const MODEL = process.env.EVAL_MODEL

/**
 * Both prerequisites, checked once, and named separately when missing.
 *
 * Separately because they are fixed by different people: a missing corpus is a
 * checkout that did not include one, a missing key is a job that was not given a
 * secret. Reporting "not ready" for both would send the reader to the wrong one.
 */
const corpus = loadEvalCorpus()
const missing: string[] = []
if (typeof KEY !== 'string' || KEY.length === 0) missing.push('ANTHROPIC_API_KEY is not set')
if (!corpus.ready) missing.push(corpus.reason)
const READY = missing.length === 0
const SKIP_REASON = `evaluation prerequisites missing: ${missing.join('; ')}`

test.group('ai extraction quality against the golden set', (group) => {
  group.tap((t) => t.timeout(180_000))

  /**
   * The readiness gate itself, and it is a REAL test rather than a formality.
   *
   * The other two tests below use japa's `.skip()`, which is what makes the
   * tier-wide `requireNoSkips` backstop able to see them: a skip is counted, and
   * under REQUIRE_EVAL_SET the runner fails the whole run on any count above
   * zero. That backstop needs no per-spec wiring and cannot be outgrown when a
   * fourth spec lands here.
   *
   * This one is never skipped, and its job is the message. `requireNoSkips` can
   * only say "something skipped"; this says WHICH prerequisite was missing, which
   * is the difference between a job whose secret was not wired and a checkout
   * that has no corpus. They are fixed by different people.
   *
   * The assertion is not decorative: with the gate armed, reaching it at all
   * means `failLoudIfEvalSetRequired` did not throw, so readiness must hold. If
   * that helper were ever gutted to a no-op, this is what goes red.
   */
  test('a required run has both prerequisites, and says which is missing', ({ assert }) => {
    failLoudIfEvalSetRequired(SKIP_REASON)
    assert.isTrue(
      evalSetRequired() ? READY : true,
      'REQUIRE_EVAL_SET is set and the run is not ready, yet the fail-loud gate let it through'
    )
  })

  test('every family clears the floor its owner declared', async ({ assert }) => {
    // Narrowed by the skip below, restated for the compiler.
    if (!corpus.ready) return

    const provider = new ClaudeProvider({ apiKey: KEY as string })
    const settings = resolveExtractSettings(undefined)
    const scores: EvalDocumentScore[] = []

    for (const item of corpus.cases) {
      scores.push(await runCase(item, provider, settings))
    }

    const report = aggregateEvalScores(scores)

    // Printed before the assertions, so a failing run shows the whole picture
    // rather than only the family that tripped first.
    for (const [family, counts] of report.byFamily) {
      const p = evalPrecision(counts)
      const r = evalRecall(counts)
      console.log(
        `  ${family}: precision=${format(p)} recall=${format(r)} ` +
          `(hits ${counts.hits}, wrong ${counts.wrong}, missed ${counts.misses}, ` +
          `spurious ${counts.spurious}, exact drift ${counts.exactMismatches})`
      )
    }

    for (const [family, counts] of report.byFamily) {
      const floor = corpus.floors.get(family)
      // `loadEvalCorpus` already refuses an unfloored family; this is the second
      // half of that rule, at the point where skipping one would be invisible.
      assert.isDefined(floor, `family "${family}" has no declared floor`)
      if (floor === undefined) continue

      const precision = evalPrecision(counts)
      const recall = evalRecall(counts)
      assert.isNotNull(
        precision,
        `family "${family}" scored nothing; a corpus entry that asserts no field cannot fail`
      )
      assert.isNotNull(recall, `family "${family}" had no expected value to find`)
      assert.isAtLeast(
        precision ?? 0,
        floor.minPrecision,
        `family "${family}" precision ${format(precision)} is below its floor ${floor.minPrecision}`
      )
      assert.isAtLeast(
        recall ?? 0,
        floor.minRecall,
        `family "${family}" recall ${format(recall)} is below its floor ${floor.minRecall}`
      )
    }
  }).skip(() => !READY, SKIP_REASON)

  test('no declared field drifts numerically', async ({ assert }) => {
    if (!corpus.ready) return

    const provider = new ClaudeProvider({ apiKey: KEY as string })
    const settings = resolveExtractSettings(undefined)
    const scores: EvalDocumentScore[] = []
    for (const item of corpus.cases) scores.push(await runCase(item, provider, settings))

    // Its own assertion because it has its own cure. A field marked `x-exact`
    // that came back a cent out is not a comprehension failure to be prompted
    // away; it is a number that went through a float, and no floor should be able
    // to absorb it.
    const drifted = aggregateEvalScores(scores)
      .documents.flatMap((doc) => doc.fields.map((field) => ({ doc: doc.document, field })))
      .filter((entry) => entry.field.exact && entry.field.outcome === 'wrong')
      .map((entry) => `${entry.doc}:${entry.field.at}`)

    assert.deepEqual(drifted, [], `exact fields came back changed: ${drifted.join(', ')}`)
  }).skip(() => !READY, SKIP_REASON)
})

/** Ask the model about one document and score the answer. */
async function runCase(
  item: EvalCase,
  provider: ClaudeProvider,
  settings: ReturnType<typeof resolveExtractSettings>
): Promise<EvalDocumentScore> {
  const declaration = EVAL_SCHEMAS[item.schema]
  if (declaration === undefined) {
    throw new Error(
      `eval corpus: ${item.name} names the schema "${item.schema}", which is not in ` +
        `tests/@integration/evals/schemas.ts`
    )
  }
  const schema = compileExtractSchema(declaration)
  const document = readEvalDocument(item.documentPath)

  const result = await extractWithRepair({
    schema,
    settings,
    signal: AbortSignal.timeout(120_000),
    call: async ({ repair }): Promise<StructuredOutputAttempt> => {
      const turns = buildExtractTurns({
        text: document.text,
        prompt: undefined,
        schema,
        images: document.images,
        repair,
      })
      const calls: { name: string; arguments: string }[] = []
      for await (const fragment of provider.stream(
        {
          messages: turns,
          ...(MODEL !== undefined && MODEL.length > 0 ? { model: MODEL } : {}),
          maxTokens: 4096,
          tools: [
            {
              name: schema.name,
              description: schema.description ?? `Answer with the fields of ${schema.name}`,
              // The wire schema, never the declared one: `x-exact` is ours, and a
              // provider that validates tool schemas strictly rejects what it does
              // not know. Same rule the controller follows.
              inputSchema: schema.wireSchema,
            },
          ],
          toolChoice: { name: schema.name },
        },
        AbortSignal.timeout(120_000)
      )) {
        if (fragment.event === 'tool_call' && fragment.toolCall) calls.push(fragment.toolCall)
      }

      const call = calls.find((c) => c.name === schema.name)
      if (call === undefined) {
        return { kind: 'no_tool_call', detail: 'the model answered without calling the tool' }
      }
      // `admittedForTests` AND NOT the collector, which is the honest reading of what
      // this harness is: it dials a real provider and scores extraction QUALITY, with
      // no spine, no output gate and no bound in the loop at all. So the payload here
      // genuinely passed nothing, and saying so with the stand-in mint is truer than
      // standing up a collector to launder it through. What X1's minting protects is
      // the request path, and the request path has its own witnesses.
      return { kind: 'arguments', raw: admittedForTests(call.arguments) }
    },
  })

  // A model that never produced a valid answer is not an unscorable document: it
  // answered nothing, which is every declared field missed. Throwing here would
  // let one stubborn document hide the score of the whole corpus.
  const actual = result.ok ? result.value : undefined
  return scoreExtraction({
    document: item.name,
    schema,
    expected: {
      family: item.family,
      schema: item.schema,
      value: item.value,
      ...(item.comparisons ? { comparisons: item.comparisons } : {}),
    },
    actual,
  })
}

/** A ratio for a human, and `n/a` for the null that means nothing was measured. */
function format(value: number | null): string {
  return value === null ? 'n/a' : value.toFixed(3)
}
