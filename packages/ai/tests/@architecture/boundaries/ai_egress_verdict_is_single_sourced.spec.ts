import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { auditedCorpus } from '../../../../../scripts/check-ai-invariant-9.mjs'
import { AI_ERROR_CODES } from '../../../src/runtime/ai_exception.js'

/**
 * W2's shape rule: a status is turned into a code in ONE function, and nowhere else.
 *
 * ## What the compiler already does, so this spec does not repeat it
 *
 * `HTTP_VERDICTS` is a `Record` over `EGRESS_HTTP_CLASSES` and `TRANSPORT_VERDICTS` is a `Record`
 * over the kernel's own `SAFE_FETCH_FAILURE_KINDS`, so a new class or a new transport kind with no
 * verdict is a compile error. None of that needs a scan.
 *
 * ## What only a scan can see
 *
 * The ternary reintroduced at a call site. `res.status === 429 ? 'rate_limited' :
 * 'provider_unavailable'` compiles, reads correctly, and makes every 4xx a provider-health code,
 * which feeds a breaker keyed by the API key that every tenant on it shares. Seven locations were
 * seven copies of it, two of them the same expression written twice under a comment saying they
 * must not diverge, and W2 is explicit that fixing them one at a time leaves the eighth free to be
 * written next month.
 *
 * **It is a red guard and says so.** A determined author can build the code string some other way,
 * and this spec would not see it. What the shape rule buys over the literal ban the review killed
 * is that it fires on the defect and stays silent on every legitimate vendor-vocabulary literal,
 * so it needs no exemption list, and an exemption list is how a rule like this gets hollowed out
 * one entry at a time.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))

/** The one module that may turn a status into a code. */
const CLASSIFIER = 'src/egress/egress_outcome.ts'

/**
 * A READ of a foreign response's status, in the spellings this package uses.
 *
 * THE NEGATIVE LOOKAHEAD IS THE WHOLE DIFFERENCE, AND ITS OWN FIRST RUN TAUGHT IT. Six lines
 * came back as violations and all six were of the form
 * `ctx.response.status(403).send({ error: 'companion_token_invalid' })`: writing OUR status with
 * our own code beside it, which is the opposite of the defect. A foreign status is read as a
 * PROPERTY and ours is set through a CALL, so the rule asks which one it is looking at instead
 * of carrying six exemptions.
 */
const STATUS_READ = new RegExp(
  String.raw`\b(?:res|response|probe|head)\s*\.\s*status\b(?!\s*\()` +
    String.raw`|\bstatus\s*(?:===|>=|<)`
)

/** The two-way question that stopped being enough once the vocabulary had five members. */
const PIN_PREDICATE = new RegExp(String.raw`\bisPinRefusal\s*\(`)
/** Comment lines are blanked, so prose about the rule is never a finding. */
function stripComments(source: string): string {
  return source
    .split('\n')
    .map((line) => {
      const trimmed = line.trim()
      return trimmed.startsWith('//') || trimmed.startsWith('*') || trimmed.startsWith('/*')
        ? ''
        : line
    })
    .join('\n')
}

/** Every `AIErrorCode` literal on a line, as a quoted string. */
function codeLiteralsOn(line: string): string[] {
  return AI_ERROR_CODES.filter((code) => line.includes(`'${code}'`))
}

interface Offender {
  readonly path: string
  readonly line: number
  readonly text: string
}

/** Lines that read a status AND name a code, outside the classifier. */
function offenders(files: Array<{ path: string; code: string }>): Offender[] {
  const found: Offender[] = []
  for (const file of files) {
    if (file.path.endsWith(CLASSIFIER)) continue
    file.code.split('\n').forEach((line, index) => {
      if (!STATUS_READ.test(line)) return
      if (codeLiteralsOn(line).length === 0) return
      found.push({ path: file.path, line: index + 1, text: line.trim() })
    })
  }
  return found
}

function shippedSources(): Array<{ path: string; code: string }> {
  const paths: string[] = auditedCorpus()
  return paths.map((path) => ({
    path,
    code: stripComments(readFileSync(join(REPO_ROOT, path), 'utf8')),
  }))
}

test.group('Architectural: an egress verdict is single-sourced', () => {
  test('no module outside the classifier turns a status into a code', ({ assert }) => {
    const found = offenders(shippedSources())
    assert.deepEqual(
      found.map((o) => `${o.path}:${o.line}  ${o.text}`),
      [],
      [
        'These lines read a response status and name an AIErrorCode in the same breath:',
        ...found.map((o) => `  - ${o.path}:${o.line}`),
        '',
        'That is the shape W2 removed. Only provider_unavailable and rate_limited are',
        'PROVIDER-HEALTH codes, and only a health code is recorded on the circuit keyed',
        "by the API key's fingerprint, which every tenant on that key shares. A vendor",
        '400 or a rejected credential is permanently true and belongs to the caller.',
        'Call classifyEgressFailure({ kind: "http", status }) and throw its code.',
      ].join('\n')
    )
  })

  test('ANTI-INERT: the classifier is in the corpus and is where the codes live', ({ assert }) => {
    // Without this the rule above passes vacuously the day the classifier is deleted or moved,
    // which is how a guard outlives the thing it guards. It is also the case that would have
    // caught the first version of this spec: it skipped `CLASSIFIER` by a path suffix, and a
    // typo in that constant would have made every module exempt rather than none.
    const sources = shippedSources()
    const classifier = sources.find((file) => file.path.endsWith(CLASSIFIER))
    assert.isDefined(classifier, `${CLASSIFIER} is not in the scanned corpus`)
    const codes = classifier!.code
      .split('\n')
      .flatMap((line) => codeLiteralsOn(line))
      .filter((code, index, all) => all.indexOf(code) === index)
    assert.isAtLeast(
      codes.length,
      5,
      `${CLASSIFIER} names ${codes.length} code(s); the verdict tables moved or were emptied`
    )
  })

  test('and the rule reaches the files it is about', ({ assert }) => {
    const scanned = new Set(shippedSources().map((file) => file.path))
    for (const expected of [
      'packages/ai/src/egress/providers/base_provider.ts',
      'packages/ai/src/egress/providers/openai_compatible_embedding_provider.ts',
      'packages/ai/src/egress/provider_circuit.ts',
      'packages/ai/src/stream/stream_extension.ts',
      'packages/ai/src/retrieval/retrieval_service.ts',
    ]) {
      assert.isTrue(scanned.has(expected), `${expected} must be inside the scanned corpus`)
    }
  })

  test("no adapter under providers/ asks isPinRefusal, because that question is the classifier's", ({
    assert,
  }) => {
    // W2 ASKS FOR A NARROWER RULE THAN THIS AND THE DIVERGENCE IS DELIBERATE. Its text wants a
    // file containing `isPinRefusal(` under `providers/` to contain no other terminal verdict,
    // which admits the predicate as long as it is the only decision in the file. After this
    // commit no adapter needs it at all: `classifyEgressFailure` answers the five-way question,
    // and `isPinRefusal` is the two-way one that folded a TLS rejection and an abort into
    // "outage". So the rule here is that `providers/` does not ask it, which is checkable without
    // defining "terminal verdict" and cannot be satisfied by deleting the other arms.
    //
    // It stays legal OUTSIDE `providers/`: the ingestion service uses it to pick a SENTENCE for a
    // document fetch, where both arms land on the same code, and that is not a classification.
    const asking = shippedSources()
      .filter((file) => file.path.includes('/providers/'))
      .filter((file) => PIN_PREDICATE.test(file.code))
      .map((file) => file.path)
    assert.deepEqual(
      asking,
      [],
      [
        'These adapters ask isPinRefusal, which answers two questions about a five-member',
        'vocabulary:',
        ...asking.map((p) => `  - ${p}`),
        '',
        'A refusal and an outage were the two it could tell apart. A rejected TLS',
        'handshake, a caller hang-up and the byte ceiling all answered "not a refusal",',
        'so all three became provider_unavailable and fed the shared breaker.',
      ].join(String.fromCharCode(10))
    )
  })

  test('the rule is silent on a status in a MESSAGE, which is not a classification', ({
    assert,
  }) => {
    // The false positive that would force an exemption list, asserted as a property of the rule
    // rather than hoped for: every adapter puts the status in the sentence it throws, and a rule
    // that fired on that would be turned off within a week.
    const sentence = {
      path: 'packages/ai/src/egress/providers/fake_provider.ts',
      code: '      throw new AIException(verdict.code, `returned HTTP ${res.status}`)\n',
    }
    assert.isEmpty(offenders([sentence]))
  })

  test('and the providers/ rule FIRES on a fixture, because a plant there cannot compile', ({
    assert,
  }) => {
    // Measured rather than assumed: planting `isPinRefusal(` back into a real adapter does not
    // compile any more, because the import went with the switch, so the four cases that reddened
    // were the module failing to LOAD rather than this rule speaking. A fixture is what proves
    // the rule fires, and it is the same device the two cases below use.
    const adapter = {
      path: 'packages/ai/src/egress/providers/fake_provider.ts',
      code:
        '      if (isPinRefusal(error)) throw new AIException(verdict.code, msg)' +
        String.fromCharCode(10),
    }
    const flagged = [adapter]
      .filter((file) => file.path.includes('/providers/'))
      .filter((file) => PIN_PREDICATE.test(file.code))
    assert.lengthOf(flagged, 1)
  })

  test('and it FIRES on the ternary, which is the one line it exists for', ({ assert }) => {
    const ternary = {
      path: 'packages/ai/src/egress/providers/fake_provider.ts',
      code: "        res.status === 429 ? 'rate_limited' : 'provider_unavailable',\n",
    }
    assert.lengthOf(offenders([ternary]), 1)
  })
})
