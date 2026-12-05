import { test } from '@japa/runner'
import { spawnSync } from 'node:child_process'
import {
  isExactNumeral,
  MAX_EXACT_NUMERAL_DIGITS,
  type ExactNumeral,
} from '../../../../src/sdk/exact_numeral.js'

/**
 * EGR-05: one decimal grammar, and running it is the only way to get its verdict.
 *
 * ## THE REFUSALS ARE ONE TABLE AND NOT SIX ASSERTIONS, which the invariant asks for by name
 *
 * Its guard field wants "a table spec over the forms the grammar refuses (exponent, thousands
 * separator, leading plus, bare trailing dot, leading zero, and a numeral one digit over the
 * bound)", as one spec rather than six. The reason is the one this bundle gives for every table: six
 * assertions against six expected answers can be satisfied by six arms that are each right while the
 * REGULAR EXPRESSION is wrong in a seventh way nobody wrote down, and a table a reader can scan
 * against the pattern is the form that makes a missing row visible.
 *
 * ## WHY ONE CASE SPAWNS A PROCESS
 *
 * The acceptance list asks for "a spec that imports `isExactNumeral` and `ExactNumeral` from `/sdk`
 * and CALLS the predicate in a Node process with no application booted", and it says why the import
 * alone would not do: `check-entry-bare-import.mjs` already imports every entry, so an importing
 * spec would be a second fence behind a gate that reaches `/sdk` first. Exercising the symbol is the
 * part that gate cannot observe, because a module can import cleanly and still reach for a container
 * the moment somebody calls into it.
 */
test.group('EGR-05: the decimal grammar', () => {
  /**
   * The forms the grammar refuses, each with the reason it is refused.
   *
   * Every one of these is a string a host's decimal library would either reject later or, worse,
   * coerce, which is the argument the grammar's own docblock makes and the reason this is not
   * simply `Number.isFinite`.
   */
  const REFUSED: ReadonlyArray<readonly [string, string]> = [
    ['1e3', 'an exponent, which is where precision goes to die'],
    ['1E3', 'the same exponent in upper case'],
    ['1.5e-3', 'an exponent on a fractional value'],
    ['1,5', 'a thousands separator, which is a locale leaking into data'],
    ['1,500.00', 'the grouped form of the same'],
    ['+1.5', 'a leading plus, which is a model improvising'],
    ['1.', 'a bare trailing dot'],
    ['.5', 'a leading dot with no integer part'],
    ['01', 'a leading zero, which somebody downstream will resolve differently'],
    ['-01.5', 'a leading zero behind a sign'],
    ['', 'the empty string, which is not a numeral'],
    ['-', 'a sign with no digits'],
    ['1 000', 'a space as a separator'],
    ['0x10', 'a hexadecimal literal'],
    ['Infinity', 'a word Number() accepts and no ledger writes'],
    ['NaN', 'the other one'],
    ['1_000', "JavaScript's own numeric separator"],
    ['١٢٣', 'digits outside ASCII, which look like digits to a reader'],
  ]

  const ACCEPTED: readonly string[] = ['0', '-0', '1', '-1', '1.5', '-1.5', '0.5', '123456789.123']

  test('every refused form is refused, as one table', ({ assert }) => {
    for (const [text, why] of REFUSED) {
      assert.isFalse(isExactNumeral(text, { maxDigits: 20 }), `${JSON.stringify(text)}: ${why}`)
    }
  })

  test('every canonical form is accepted, so the grammar is not a refusal of everything', ({
    assert,
  }) => {
    // The null arm of the table. Without it a grammar that refused every string would read exactly
    // like a working one, which is the control the refusals cannot provide for themselves.
    for (const text of ACCEPTED) {
      assert.isTrue(isExactNumeral(text, { maxDigits: 20 }), `${text} is canonical`)
    }
  })

  test('the digit bound is counted over the whole numeral and refuses one digit past it', ({
    assert,
  }) => {
    // Digits and not characters, which is the half the regular expression does not bound. The sign
    // and the dot are not digits, so `-1.5` is two.
    assert.isTrue(isExactNumeral('-1.5', { maxDigits: 2 }))
    assert.isFalse(isExactNumeral('-1.55', { maxDigits: 2 }))
    assert.isTrue(isExactNumeral('1234567890', { maxDigits: 10 }))
    assert.isFalse(isExactNumeral('1234567890', { maxDigits: 9 }))
  })

  test('the bound is the CALLER argument, which is the whole point of moving the grammar', ({
    assert,
  }) => {
    // The demand asked for the bound as an argument because the ceiling belongs to the surface that
    // is exposed. The same string gets two answers from two surfaces, which is the property a
    // constant baked into the grammar could not have.
    const twelveDigits = '123456789012'
    assert.isTrue(isExactNumeral(twelveDigits, { maxDigits: 12 }))
    assert.isFalse(isExactNumeral(twelveDigits, { maxDigits: 11 }))
  })

  test('a bound above the ceiling THROWS rather than clamping', ({ assert }) => {
    // EGR-05's fail posture, and the reason it is a throw: a clamped parse and an in-bound parse
    // return the same answer for two different reasons, so a caller with a wrong idea about its own
    // surface would keep it.
    assert.throws(
      () => isExactNumeral('1', { maxDigits: MAX_EXACT_NUMERAL_DIGITS + 1 }),
      /is a ceiling and not a default/
    )
    assert.isTrue(isExactNumeral('1', { maxDigits: MAX_EXACT_NUMERAL_DIGITS }))
  })

  test('a bound that is not a positive integer throws, so a zero is not an accidental refusal', ({
    assert,
  }) => {
    for (const bad of [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.throws(() => isExactNumeral('1', { maxDigits: bad }), /positive integer/)
    }
  })

  test('the ceiling leaves room above every bound this workspace asks for', ({ assert }) => {
    // The AI package's own bound is 40 and it passes that through as an argument now. Asserted
    // rather than described, because the day somebody lowers this ceiling under a live caller's
    // bound is the day that caller starts throwing on every parse.
    assert.isAbove(MAX_EXACT_NUMERAL_DIGITS, 40)
  })

  test('the predicate NARROWS, which is what makes the brand reachable one legitimate way', ({
    assert,
  }) => {
    // The compile-time half, written so it is also a runtime assertion. If the predicate stopped
    // narrowing, the annotation below would stop compiling and `npm run typecheck` is the witness;
    // what this case adds is that the narrowed value is the SAME string, not a copy.
    const raw: string = '1.5'
    let amount: ExactNumeral | undefined
    if (isExactNumeral(raw, { maxDigits: 20 })) amount = raw
    assert.equal(amount, '1.5')
  })

  test('ACCEPTANCE: the predicate is imported AND CALLED in a process with no application', ({
    assert,
  }) => {
    // The acceptance line in `15-egress.md` section 5, and it spawns for the reason that line gives:
    // importing alone would be a second fence behind `check-entry-bare-import.mjs`, which reaches
    // `/sdk` first. A module can import cleanly and still reach for a container when called.
    const script = [
      "const sdk = await import('@adonisjs-lasagna/sol/sdk')",
      "if (sdk.isExactNumeral('1.5', { maxDigits: 20 }) !== true) process.exit(3)",
      "if (sdk.isExactNumeral('1e3', { maxDigits: 20 }) !== false) process.exit(4)",
      'if (typeof sdk.MAX_EXACT_NUMERAL_DIGITS !== "number") process.exit(5)',
    ].join('\n')
    // The child resolves `@adonisjs-lasagna/sol/sdk` through the workspace, so it inherits this
    // runner's cwd and walks up to the root `node_modules` exactly as a host would.
    const run = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
      cwd: process.cwd(),
      encoding: 'utf8',
      timeout: 30_000,
    })
    assert.equal(
      run.status,
      0,
      `a bare process could not call the predicate: ${run.stderr?.slice(0, 300) ?? ''}`
    )
  })
})
