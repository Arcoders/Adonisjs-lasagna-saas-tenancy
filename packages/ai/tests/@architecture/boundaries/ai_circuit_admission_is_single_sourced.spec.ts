import { test } from '@japa/runner'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { auditedCorpus } from '../../../../../scripts/check-ai-invariant-9.mjs'

/**
 * W3's two residues: the brand has one declaration, and one function answers when the circuit next
 * admits.
 *
 * ## What the compiler already does
 *
 * `record(KEY, outcome)` does not compile, because no overload takes a key, and
 * `record({ admittedAt: Date.now(), holdsProbe: true }, outcome)` does not compile either, because
 * the brand key is a module-local `unique symbol` that is exported nowhere, so the object literal
 * is missing a property nothing outside that file can name. Under the first design's plain
 * interface both compiled, which `00-foundation.md` calls its fourth trap, caught inside this
 * bundle.
 *
 * ## What only a scan can see, and the second half is HONESTLY WEAKER
 *
 * The cast. `as ProviderAdmission` forges an admission, and W3 names it: forge a ticket in a
 * scratch file and the gate must fail without it. It is permitted inside the circuit's own module,
 * where the mint lives, and inside a spec, because `record` is total by contract and the only way
 * to hand it an argument no caller could construct is to lie to the compiler on purpose.
 *
 * And the retry-after half. A second computation of the same quantity is still writable: this rule
 * permits `openedAt +` only inside `#nextAdmitAtMs` and no `??` inside `#refuse`, and an author
 * writing `entry.openedAt` on one line and `+ openMs` on the next is NOT seen. W3 says so in those
 * words, and saying it here is what keeps the rule from reading stronger than it is.
 */

const REPO_ROOT = fileURLToPath(new URL('../../../../../', import.meta.url))

/** The module that owns the brand, the mint and the one computation. */
const CIRCUIT = 'src/egress/provider_circuit.ts'

/** The brand's name, as a cast would spell it. */
const BRAND = 'ProviderAdmission'

const CAST = new RegExp(String.raw`as\s+(?:unknown\s+as\s+)?${BRAND}\b`)

/** The declaration this rule requires to be unique. */
const DECLARATION = 'declare const PROVIDER_ADMISSION'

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

function shippedSources(): Array<{ path: string; code: string }> {
  const paths: string[] = auditedCorpus()
  return paths.map((path) => ({
    path,
    code: stripComments(readFileSync(join(REPO_ROOT, path), 'utf8')),
  }))
}

/**
 * The body of one private method of the circuit, by name, with comments stripped.
 *
 * IT FINDS THE DECLARATION AND NOT A CALL, which its own first run taught: a plain includes()
 * matched `this.#nextAdmitAtMs(` inside `retryAfterSeconds` and
 * `this.#refuse(` inside `admit`, so both rules read the wrong body and
 * reported a correct circuit as broken. A declaration begins its line and a call is reached
 * through `this.`. That is the fourth reader in this session to confuse the two.
 */
function methodBody(code: string, name: string): string {
  const lines = code.split('\n')
  const start = lines.findIndex((line) =>
    line.trimStart().startsWith(name + String.fromCharCode(40))
  )
  if (start < 0) return ''
  let depth = 0
  const body: string[] = []
  for (let index = start; index < lines.length; index += 1) {
    body.push(lines[index]!)
    for (const char of lines[index]!) {
      if (char === '{') depth += 1
      else if (char === '}') depth -= 1
    }
    if (depth <= 0 && body.length > 1) break
  }
  return body.join('\n')
}

test.group('Architectural: a circuit admission is single-sourced', () => {
  test('the brand is declared in exactly one module', ({ assert }) => {
    const declaring = shippedSources()
      .filter((file) => file.code.includes(DECLARATION))
      .map((file) => file.path)
    assert.lengthOf(
      declaring,
      1,
      `${DECLARATION} is declared in ${declaring.length} module(s): ${declaring.join(', ')}. ` +
        'A second declaration is a second brand, and a value carrying it would satisfy `record` ' +
        'while proving nothing about admission.'
    )
    assert.isTrue(declaring[0]!.endsWith(CIRCUIT))
  })

  test('nothing in src forges an admission with a cast', ({ assert }) => {
    const forging = shippedSources()
      .filter((file) => !file.path.endsWith(CIRCUIT))
      .filter((file) => CAST.test(file.code))
      .map((file) => file.path)
    assert.deepEqual(
      forging,
      [],
      [
        'These modules cast to ' + BRAND + ', which is the one thing the brand cannot refuse:',
        ...forging.map((p) => `  - ${p}`),
        '',
        'An admission is proof that the gate let this call through. A forged one lets an',
        'outcome be recorded against a state it was never admitted in, which in half-open',
        'closes the circuit on a verdict that predates the open decision. Call admit, or',
        'admissionFor in a double.',
      ].join('\n')
    )
  })

  test('only #nextAdmitAtMs computes when the circuit next admits', ({ assert }) => {
    const circuit = shippedSources().find((file) => file.path.endsWith(CIRCUIT))
    assert.isDefined(circuit, `${CIRCUIT} is not in the scanned corpus`)
    const code = circuit!.code
    const computations = code
      .split('\n')
      .map((line, index) => ({ line: line.trim(), at: index + 1 }))
      .filter((row) => row.line.includes('openedAt +'))
    assert.lengthOf(
      computations,
      1,
      `openedAt + appears on ${computations.length} line(s) (${computations
        .map((row) => row.at)
        .join(', ')}); three places used to answer this question and one of them widened the answer`
    )
    assert.include(methodBody(code, '#nextAdmitAtMs'), 'openedAt +')
  })

  test('and #refuse does not widen it with a fallback', ({ assert }) => {
    // The `??` that was there fired exactly when the entry had no `openedAt`, which means the
    // circuit is CLOSED, and nothing refuses from a closed circuit: the arm was unreachable and
    // its value was a whole open window regardless of where the real one stood.
    const circuit = shippedSources().find((file) => file.path.endsWith(CIRCUIT))
    const body = methodBody(circuit!.code, '#refuse')
    assert.notInclude(body, 'this.#settings.openMs', 'a refusal must not re-derive the window')
    assert.include(body, '#nextAdmitAtMs(', 'and it must read the one function that answers')
  })

  test('ANTI-INERT: the rule is reading a circuit that still has these parts', ({ assert }) => {
    // Every assertion above passes over a file that lost the method, the brand or both, which is
    // how a guard outlives the thing it guards. This is the case that fails instead.
    const circuit = shippedSources().find((file) => file.path.endsWith(CIRCUIT))
    assert.isDefined(circuit)
    for (const part of [DECLARATION, 'admissionFor', '#nextAdmitAtMs', 'holdsProbe']) {
      assert.include(circuit!.code, part, `${CIRCUIT} no longer contains ${part}`)
    }
    assert.isNotEmpty(methodBody(circuit!.code, '#refuse'))
  })
})
