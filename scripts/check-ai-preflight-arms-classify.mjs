#!/usr/bin/env node
// check-ai-preflight-arms-classify: a dependency rejection in the spine's pre-flight becomes a
// code through a NAMED classifier, never through a literal written at the catch.
//
// D2-I6 (C5): "A composer owns the fail posture of every seam its published guarantee depends on."
//
// ## THE DEFECT, AND IT IS A DIAGNOSIS AND NOT A STYLE
//
// `#preflight` had `catch { return { failed: 'provider_unavailable' } }` around the TENANT
// breaker's call. That breaker is sol's, over the tenant's own plane, so a tenant database sick
// enough to open it was reported to the client and to the operator as the PROVIDER being
// unavailable: the 503 spike sent somebody to the vendor's status page, which was green, and there
// was nothing left to look at. A code is a diagnosis, and a literal at a catch is a diagnosis
// nobody made.
//
// A classifier is not merely tidier. It has a NAME, so what it decides is readable in one place
// and testable without driving the whole pre-flight; it takes the error, so the two situations a
// breaker can be in can be told apart at all; and it returns the code space's type, so a code
// invented at a catch does not compile.
//
// ## WHY THE SUBJECT IS `#preflight`'s BODY ALONE
//
// The analysis says "parses `#preflight`'s body only", and that is the whole of the rule's reach
// rather than a shortcut. `{ failed: <literal> }` is the shape of the pre-flight result union and
// `#runStream` legitimately spells `outcome: 'failed_preflight'` with a relayed value a few lines
// later; a rule over the file would have to tell those apart, and a rule over the package would
// meet every controller's own refusal literals. One method, no exemption list.
//
// ## WHAT IT CANNOT DO
//
// It reads text. A classifier whose body is `return 'provider_unavailable'` for every input
// satisfies every rule here and decides nothing, which is why the behavioural half is two cases in
// `resilience_stream_extension.spec.ts` driving the two arms a breaker can be in. And it says
// nothing about the arms that are NOT catches: `#preflight`'s circuit arm already reads
// `error instanceof AIException ? error.aiCode : 'provider_circuit_open'`, which is a classifier
// inline, and rule 3 holds that one by its shape rather than pretending it is a call.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The module whose pre-flight this judges. */
export const SPINE = 'packages/ai/src/stream/stream_extension.ts'

/** The method whose body is the whole subject. */
export const METHOD = '#preflight'

/** Strip comments, so prose naming a code is never a verdict. */
export function stripComments(text) {
  return text
    .replace(/\r\n/g, '\n')
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
}

/**
 * `#preflight`'s body, from its opener to the next member at the same indent.
 *
 * By member openers rather than by balancing braces, for the reason the sibling guards state: a
 * brace counter over a file with template literals and object literals in default arguments is a
 * parser, and a parser that is slightly wrong reports the wrong body.
 */
export function preflightBody(source) {
  const open = new RegExp(`^ {2}async ${METHOD}\\(`, 'm').exec(source)
  if (open === null) return null
  const rest = source.slice(open.index + open[0].length)
  const next = /^ {2}(?:async )?[#A-Za-z_][\w]*\s*\(/m.exec(rest)
  return next === null ? rest : rest.slice(0, next.index)
}

/** Every `failed:` verdict in a body, with the text of its operand. */
export function failedVerdicts(body) {
  return [...body.matchAll(/failed:\s*([^,\n}]+)/g)].map((hit) => ({
    operand: (hit[1] ?? '').trim(),
    index: hit.index ?? 0,
  }))
}

/** Rule 1: no `failed:` verdict in the pre-flight is a bare string literal. */
export function checkNoLiteralVerdicts(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) {
    problems.push(
      `${SPINE} is not in the scanned set, so this guard would report OK having examined ` +
        'nothing. Its pre-flight is the whole subject.'
    )
    return problems
  }
  const body = preflightBody(stripComments(spine.source))
  if (body === null) {
    problems.push(
      `${SPINE}: no \`async ${METHOD}(\` member. It is the pre-flight gate; if it moved, move ` +
        'this guard with it rather than leaving the rule green over nothing.'
    )
    return problems
  }
  for (const verdict of failedVerdicts(body)) {
    if (/^'[a-z_]+'$/.test(verdict.operand)) {
      problems.push(
        `${SPINE}: \`${METHOD}\` answers \`failed: ${verdict.operand}\`, a literal written at the ` +
          'refusal. A code is a DIAGNOSIS: the tenant breaker arm said `provider_unavailable`, so ' +
          'a sick tenant plane was reported as a sick vendor and the 503 spike sent somebody to a ' +
          'status page that was green. Route it through a named classifier that takes the error, ' +
          'so the situations a dependency can be in can be told apart at all.'
      )
    }
  }
  return problems
}

/** Rule 2: anti-inert. The pre-flight still refuses, and it still has arms to judge. */
export function checkThePreflightStillRefuses(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) return problems
  const body = preflightBody(stripComments(spine.source))
  if (body === null) return problems

  const verdicts = failedVerdicts(body)
  if (verdicts.length < 3) {
    problems.push(
      `${SPINE}: \`${METHOD}\` answers ${verdicts.length} \`failed:\` verdict(s) and the shipped ` +
        'gate has at least three arms: the provider circuit, the tenant breaker and the ' +
        'reservations. Rule 1 is satisfied by a body that refuses nothing, so the count is what ' +
        'keeps it from passing over a gate somebody disarmed.'
    )
  }
  return problems
}

/**
 * Rule 3: the classifiers the verdicts name exist in this module and take the error.
 *
 * A verdict reading `classifyWhatever(error)` is only worth the function behind it, and a
 * classifier that takes no error cannot distinguish anything, which is the whole content of this
 * invariant's half of `#preflight`.
 */
export function checkTheClassifiersExist(files) {
  const problems = []
  const spine = files.find((file) => file.path === SPINE)
  if (spine === undefined) return problems
  const bare = stripComments(spine.source)
  const body = preflightBody(bare)
  if (body === null) return problems

  for (const verdict of failedVerdicts(body)) {
    const call = /^([A-Za-z_][\w]*)\(([^)]*)\)$/.exec(verdict.operand)
    if (call === null) continue // a ternary over the error, held by rule 1's shape rule
    const [, name, args] = call
    if (!new RegExp(`function ${name}\\(error: unknown\\): StreamPreflightError \\{`).test(bare)) {
      problems.push(
        `${SPINE}: \`${name}\` is named as a classifier and there is no ` +
          `\`function ${name}(error: unknown): StreamPreflightError {\` in this module. The ` +
          'return type is what stops a code being invented at the refusal, and the parameter is ' +
          'what lets two situations of one dependency be told apart.'
      )
      continue
    }
    if (!args.includes('error')) {
      problems.push(
        `${SPINE}: \`${verdict.operand}\` is handed no error, so the classifier decides on ` +
          'nothing and is a literal with a longer name.'
      )
    }
  }
  return problems
}

/** All three rules over one corpus. */
export function auditPreflightArms(files) {
  return [
    ...checkNoLiteralVerdicts(files),
    ...checkThePreflightStillRefuses(files),
    ...checkTheClassifiersExist(files),
  ]
}

function run() {
  const files = [{ path: SPINE, source: readFileSync(join(repoRoot, SPINE), 'utf8') }]
  const problems = auditPreflightArms(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-preflight-arms-classify: ${problems.length} D2-I6 violation(s):\n  ` +
        problems.join('\n  ')
    )
    process.exit(1)
  }
  const body = preflightBody(stripComments(files[0].source)) ?? ''
  console.log(
    `check-ai-preflight-arms-classify: OK (${failedVerdicts(body).length} pre-flight refusal(s), ` +
      'none a literal written at the catch, each classifier declared and handed the error).'
  )
}

function selfTest() {
  let pass = 0
  let fail = 0
  const check = (label, ok) => {
    if (ok) pass++
    else {
      fail++
      console.error(`  FAIL ${label}`)
    }
  }

  const classifier = (name) =>
    `function ${name}(error: unknown): StreamPreflightError {\n` +
    "  return 'provider_unavailable'\n}\n"
  const spine = (body) => [
    {
      path: SPINE,
      source:
        'class S {\n' +
        `  async ${METHOD}(options: O): Promise<R> {\n` +
        body +
        '  }\n\n' +
        '  async #releaseCost(id: string): Promise<void> {}\n' +
        '}\n' +
        classifier('classifyBreakerError') +
        classifier('classifyReserveError'),
    },
  ]
  const CLEAN =
    '    try {\n      admission = this.#circuit.admit(k)\n' +
    "    } catch (error) {\n      return { failed: error instanceof AIException ? error.aiCode : 'provider_circuit_open' }\n    }\n" +
    '    try {\n      await this.#breaker.run(id)\n' +
    '    } catch (error) {\n      return { failed: classifyBreakerError(error) }\n    }\n' +
    '    try {\n      return { reservation: await r() }\n' +
    '    } catch (error) {\n      return { failed: classifyReserveError(error) }\n    }\n'

  check('the clean corpus passes', auditPreflightArms(spine(CLEAN)).length === 0)

  check(
    '1 A BARE LITERAL AT THE CATCH FAILS, which is the shipped defect',
    checkNoLiteralVerdicts(
      spine(
        CLEAN.replace(
          '    } catch (error) {\n      return { failed: classifyBreakerError(error) }\n    }\n',
          "    } catch {\n      return { failed: 'provider_unavailable' }\n    }\n"
        )
      )
    ).some((p) => p.includes('a literal written at the refusal'))
  )
  check(
    '1 a literal in a COMMENT is not a verdict',
    checkNoLiteralVerdicts(
      spine(`    // this used to read failed: 'provider_unavailable'\n${CLEAN}`)
    ).length === 0
  )
  check(
    "1 the method missing entirely fails rather than passing over nothing",
    checkNoLiteralVerdicts([
      { path: SPINE, source: 'class S {\n  async #other(): Promise<void> {}\n}\n' },
    ]).some((p) => p.includes(`no \`async ${METHOD}(\``))
  )
  check(
    '1 the spine missing from the set fails',
    auditPreflightArms([{ path: 'packages/ai/src/other.ts', source: 'const x = 1\n' }]).some((p) =>
      p.includes('examined nothing')
    )
  )

  check(
    '2 ANTI-INERT: a pre-flight that refuses less than three ways fails',
    checkThePreflightStillRefuses(
      spine(
        '    try {\n      await this.#breaker.run(id)\n' +
          '    } catch (error) {\n      return { failed: classifyBreakerError(error) }\n    }\n'
      )
    ).some((p) => p.includes('1 `failed:` verdict(s)'))
  )
  check(
    '2 a pre-flight that refuses NOTHING fails, which rule 1 would pass',
    checkNoLiteralVerdicts(spine('    return { reservation: await r() }\n')).length === 0 &&
      checkThePreflightStillRefuses(spine('    return { reservation: await r() }\n')).some((p) =>
        p.includes('0 `failed:` verdict(s)')
      )
  )

  check(
    '3 A CLASSIFIER THAT DOES NOT EXIST FAILS',
    checkTheClassifiersExist(
      spine(CLEAN.replace('classifyBreakerError(error)', 'classifyNothing(error)'))
    ).some((p) => p.includes('`classifyNothing` is named as a classifier'))
  )
  check(
    '3 A CLASSIFIER HANDED NO ERROR FAILS, because it decides on nothing',
    checkTheClassifiersExist(
      spine(CLEAN.replace('classifyBreakerError(error)', 'classifyBreakerError()'))
    ).some((p) => p.includes('handed no error'))
  )
  check(
    '3 a classifier with the wrong return type fails, since the type is what bans an invented code',
    checkTheClassifiersExist([
      {
        path: SPINE,
        source: spine(CLEAN)[0].source.replace(
          'function classifyBreakerError(error: unknown): StreamPreflightError {',
          'function classifyBreakerError(error: unknown): string {'
        ),
      },
    ]).some((p) => p.includes('`classifyBreakerError` is named as a classifier'))
  )
  check(
    '3 the inline ternary over the error is NOT judged as a missing classifier',
    checkTheClassifiersExist(spine(CLEAN)).length === 0
  )

  console.log(`check-ai-preflight-arms-classify self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
