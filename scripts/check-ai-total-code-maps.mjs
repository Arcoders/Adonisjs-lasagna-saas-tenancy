#!/usr/bin/env node
// check-ai-total-code-maps: a kind-to-code map is a total `Record`, and the repair loop does not
// `break`.
//
// D3-I3 (X3): "A refusal names its own cause, and a classification is total over what the catch
// catches."
//
// WHAT THE COMPILER ALREADY DOES, so this guard does not claim it. `Record<CheckFailure, …>` is
// total by construction: a fourth `SchemaCheckErrorKind` fails the build on the arm object, and a
// missing arm fails it there too (watched, by deleting the `'schema'` arm: `TS2741: Property
// 'schema' is missing`). The same holds for `CODE_BY_ABORT`, whose key is
// `Exclude<StreamAbortReason, 'fragment_rejected'>`, so the conflated arm that named this host's
// bound and this host's output gate with ONE code is not a line anybody can write any more: the
// reason has no arm except through `overBound`. None of that needs a scan, and a scan that
// re-asserted it would be the redundant device this bundle punishes.
//
// WHAT NO TYPE REACHES is the annotation itself, and that is the whole of rules 1 and 2. Totality
// is a property of the ANNOTATION, not of the object: delete `: Record<CheckFailure, …>` and the
// compiler infers the object's own keys, so every member is present by definition and the map is
// total over nothing. That deletion is invisible to the build, invisible to every spec, and leaves
// a map that reads exactly as it does today. It is the cheapest way back into this defect.
//
// Four rules:
//
//   1. A KIND-TO-CODE MAP CARRIES A `Record<` ANNOTATION. Every `const CODE_BY_*` or `const *_ARMS`
//      declares one, and it is not `Partial<Record<…>>` (which admits a missing arm by design) and
//      not `Record<string, …>` (which admits any key and therefore constrains none).
//   2. AND NOTHING DEFAULTS PAST IT. An index into such a map followed by `??` re-creates the
//      fallback the totality exists to delete: the map goes total, the reader goes back to guessing,
//      and the compile error moves to a line nobody reads.
//   3. `extractWithRepair` DOES NOT `break`. The loop's one `break` was the client-hang-up exit,
//      and falling out of the loop reached the exhaustion return, which reports the PREVIOUS
//      attempt's rejection: a reader who navigated away was filed as a schema the model could not
//      satisfy. This is a control-flow rule and not a type one, in the design's own words, and the
//      scan is what stops the `break` coming back. One hit before the repair, zero after.
//   4. AND THE SUBJECTS ARE THERE. A map census of zero, or an `extractWithRepair` this scan cannot
//      find, is reported rather than passed over. Rules 1 to 3 all only forbid, so all three go
//      green the moment their subject moves out from under them.
//
// WHAT THIS CANNOT DO. Rule 1 reads a NAME: a map called something else opts out, and that is the
// honest bound rather than a gap worth hiding. It is narrow because the convention is real (all
// five maps in the package today match it, measured) and because the alternative, every object
// literal whose values are error codes, is a judgement a text scan makes wrongly. Rule 3 is scoped
// to one function by brace matching, so a `break` moved into a helper the loop calls is outside it;
// what the loop would then be doing is returning through that helper, which is the shape being
// asked for. And `continue` is deliberately NOT forbidden: the re-ask path is a `continue` and
// always was.
//
// Pure auditors exported for the self-test and the mutant corpus.

import { readFileSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { trackedFiles } from './lib/tracked-files.mjs'

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The loop whose exits decide what a failed extraction is reported as. */
export const REPAIR_LOOP = 'extractWithRepair'

/** The naming convention a kind-to-code map follows. See the header on what this cannot do. */
export const MAP_NAME = /^(?:CODE_BY_[A-Z0-9_]+|[A-Z0-9_]+_ARMS)$/

/**
 * Strip comments AND string contents, so a mention is never a declaration.
 *
 * The same judgement `check-ai-no-count-cast.mjs` makes and for the same reason: this rule's words
 * (`break`, `Partial<`, `CODE_BY_`) are words this guard's own header and the mutant corpus write
 * out as TEXT, and a defect written out as text is not a defect anywhere. Quotes are blanked rather
 * than removed so every line number and every other hit on the line survives.
 */
export function stripComments(text) {
  return text
    .replace(/\/\*[\s\S]*?\*\//g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, '')
    .replace(/'(?:[^'\\\n]|\\.)*'/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/"(?:[^"\\\n]|\\.)*"/g, (hit) => hit.replace(/[^\n]/g, ' '))
    .replace(/`(?:[^`\\]|\\.)*`/g, (hit) => hit.replace(/[^\n]/g, ' '))
}

/** Brace- or paren-match forward from an opening delimiter, returning the closing index. */
function matchForward(source, start, open, close) {
  let depth = 0
  for (let i = start; i < source.length; i++) {
    if (source[i] === open) depth++
    else if (source[i] === close) {
      depth--
      if (depth === 0) return i
    }
  }
  return -1
}

/**
 * The body of a named function declaration.
 *
 * THIS FUNCTION'S FIRST VERSION WAS GREEN OVER THE REAL DEFECT and the reason is the one worth
 * keeping. It took the first `{` after the function's name and brace-matched from there, which on
 * every function in this package that takes a single options object is the `{` of the PARAMETER
 * TYPE: `extractWithRepair(options: { … })`. So it matched the parameter type's braces, returned
 * that type as the "body", and rule 3 scanned a list of field declarations for the word `break`
 * while the loop it exists to read sat outside the span. The self-test passed 19/19 throughout,
 * because its fixture declared `extractWithRepair(options)` with a bare identifier: a fixture
 * unlike its subject in the one respect the subject is hard. It was found by planting the `break`
 * in the real file and watching this guard say OK.
 *
 * So the parameter list is matched as PARENS first, and only then is the body's `{` looked for. A
 * return annotation that is itself an object type (`): { a: string } {`) is skipped by the same
 * rule, recognised by the `:` in front of it.
 *
 * Returns `undefined` when the function is not in this source at all, which rule 4 reads as a
 * finding rather than as nothing to do.
 */
export function functionBody(source, name) {
  const head = new RegExp(`function\\s+${name}\\s*\\(`).exec(source)
  if (head === null) return undefined
  const paren = source.indexOf('(', head.index + head[0].length - 1)
  if (paren === -1) return undefined
  let cursor = matchForward(source, paren, '(', ')')
  if (cursor === -1) return undefined

  // Past the parameter list, the body is the next `{` that is not a return-type object literal.
  for (;;) {
    const open = source.indexOf('{', cursor + 1)
    if (open === -1) return undefined
    const before = source.slice(cursor + 1, open).replace(/\s+$/, '')
    if (!before.endsWith(':')) {
      const close = matchForward(source, open, '{', '}')
      return close === -1 ? undefined : source.slice(open, close + 1)
    }
    const skip = matchForward(source, open, '{', '}')
    if (skip === -1) return undefined
    cursor = skip
  }
}

/**
 * Every kind-to-code map declared in a source, with the annotation it carries.
 *
 * The annotation is everything between the name's colon and the `=`, which is what makes a
 * multi-line `Record<` (the arms map is one) read the same as a single-line one.
 */
export function declaredMaps(source) {
  const bare = stripComments(source)
  const found = []
  const decl = /(?:^|\n)\s*(?:export\s+)?const\s+([A-Za-z0-9_]+)\s*(:[\s\S]*?)?=\s*\{/g
  for (const hit of bare.matchAll(decl)) {
    const [, name, annotation] = hit
    if (!MAP_NAME.test(name)) continue
    found.push({ name, annotation: (annotation ?? '').replace(/^:/, '').trim() })
  }
  return found
}

/** Rule 1: the annotation is a `Record<`, and not one of the two that admit everything. */
export function checkMapsAreTotal(files) {
  const problems = []
  for (const file of files) {
    for (const map of declaredMaps(file.source)) {
      if (map.annotation.length === 0) {
        problems.push(
          `${file.path}: \`${map.name}\` is declared with NO type annotation, so the compiler ` +
            'infers the object it was written as and the map is total over its own keys. That is ' +
            'total over nothing: a kind added later is absent and nothing says so. The annotation ' +
            'is where the totality lives, which is why its deletion is what this rule is about.'
        )
        continue
      }
      if (!map.annotation.includes('Record<')) {
        problems.push(
          `${file.path}: \`${map.name}\` is annotated \`${map.annotation}\` with no \`Record<\`. ` +
            'A kind-to-code map states its key union so a new member is a compile error here ' +
            'rather than a refusal that reads as somebody else’s fault.'
        )
        continue
      }
      if (map.annotation.includes('Partial<')) {
        problems.push(
          `${file.path}: \`${map.name}\` is a \`Partial<\`, which admits a missing arm by design. ` +
            'The arm that goes missing is the one nobody thought of, and the reader then takes ' +
            'whatever its fallback is: on this rail that was the re-askable verdict, bought once ' +
            'per configured repair attempt and blamed on the model.'
        )
        continue
      }
      if (/Record<\s*string\s*,/.test(map.annotation)) {
        problems.push(
          `${file.path}: \`${map.name}\` is keyed on \`string\`, which admits any key and ` +
            'therefore constrains none. The key is the vocabulary being covered.'
        )
      }
    }
  }
  return problems
}

/** Rule 2: nothing defaults past a total map. */
export function checkNothingDefaultsPastAMap(files) {
  const problems = []
  for (const file of files) {
    const bare = stripComments(file.source)
    for (const hit of bare.matchAll(/\b(CODE_BY_[A-Z0-9_]+|[A-Z0-9_]+_ARMS)\s*\[[^\]\n]*\]\s*\?\?/g)) {
      problems.push(
        `${file.path}: reads \`${hit[1]}[…] ?? …\`, which defaults past the totality. The map ` +
          'goes total and the reader goes back to guessing, so the compile error a new member ' +
          'was supposed to cause lands on a line that silently has an answer already.'
      )
    }
  }
  return problems
}

/** Rule 3: the repair loop returns rather than breaking. */
export function checkRepairLoopDoesNotBreak(files) {
  const problems = []
  for (const file of files) {
    const bare = stripComments(file.source)
    const body = functionBody(bare, REPAIR_LOOP)
    if (body === undefined) continue
    const hits = [...body.matchAll(/\bbreak\b/g)]
    if (hits.length === 0) continue
    problems.push(
      `${file.path}: \`${REPAIR_LOOP}\` carries ${hits.length} \`break\`. Falling out of the loop ` +
        'reaches the exhaustion return, which reports the PREVIOUS attempt’s rejection, so a ' +
        'client that hung up between two attempts was filed as a schema the model could not ' +
        'satisfy. Return the refusal that actually happened instead. One hit before X3, zero ' +
        'after, and the spec that watched this path read only `ok` and `attempts`, so it was ' +
        'green over the whole defect.'
    )
  }
  return problems
}

/** Rule 4: the subjects rules 1 to 3 forbid things in are actually present. */
export function checkSubjectsArePresent(files) {
  const problems = []
  const maps = files.flatMap((file) => declaredMaps(file.source))
  if (maps.length === 0) {
    problems.push(
      'no kind-to-code map was found in the scanned set, so rules 1 and 2 examined nothing and ' +
        'this guard would report OK. Either the convention changed, in which case MAP_NAME moves ' +
        'with it, or the subject is gone.'
    )
  }
  if (!files.some((file) => functionBody(stripComments(file.source), REPAIR_LOOP) !== undefined)) {
    problems.push(
      `\`${REPAIR_LOOP}\` is not in the scanned set, so rule 3 examined nothing. It is the loop ` +
        'that decides how many priced calls a failed extraction costs.'
    )
  }
  return problems
}

/** The four rules over one corpus. */
export function auditTotalCodeMaps(files) {
  return [
    ...checkSubjectsArePresent(files),
    ...checkMapsAreTotal(files),
    ...checkNothingDefaultsPastAMap(files),
    ...checkRepairLoopDoesNotBreak(files),
  ]
}

function run() {
  const files = trackedFiles(repoRoot, {
    subject: 'ai src (D3-I3)',
    dirs: ['packages/ai/src'],
  }).map((rel) => ({ path: rel, source: readFileSync(join(repoRoot, rel), 'utf8') }))

  const problems = auditTotalCodeMaps(files)
  if (problems.length > 0) {
    console.error(
      `check-ai-total-code-maps: ${problems.length} D3-I3 violation(s):\n  ` + problems.join('\n  ')
    )
    process.exit(1)
  }
  const maps = files.flatMap((file) => declaredMaps(file.source))
  console.log(
    `check-ai-total-code-maps: OK (${files.length} file(s); ${maps.length} kind-to-code map(s) ` +
      `annotated \`Record<\`, nothing defaults past one, and ${REPAIR_LOOP} does not break).`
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

  const MAP = "const CODE_BY_TERMINAL: Record<TerminalRejection, AIErrorCode> = {\n  a: 'b',\n}\n"
  // THE PARAMETER OBJECT TYPE IS NOT DECORATION HERE. The first version of this fixture declared
  // `extractWithRepair(options)` with a bare identifier, and that is the whole reason this suite
  // passed 19/19 while rule 3 was green over the shipped `break`: the subject takes a single
  // options object, so the first `{` after its name belongs to the parameter type, and a fixture
  // without one cannot exercise the span this rule has to find. The real signature is reproduced,
  // multi-line and with a nested function type, because that is the shape that broke it.
  const LOOP =
    'export async function extractWithRepair(options: {\n' +
    '  readonly schema: CompiledExtractSchema\n' +
    '  readonly call: (input: { readonly attempt: number }) => Promise<Attempt>\n' +
    '}): Promise<StructuredOutputResult> {\n' +
    '  for (let attempt = 1; attempt <= total; attempt++) {\n' +
    '    if (attempt > 1 && signal.aborted) {\n' +
    '      return terminal(1)\n' +
    '    }\n' +
    '    if (outcome.ok) continue\n' +
    '  }\n' +
    '  return done\n' +
    '}\n'
  const src = (body) => ({ path: 'packages/ai/src/extraction/structured_output.ts', source: body })
  const clean = () => src(MAP + LOOP)

  check('the clean corpus passes', auditTotalCodeMaps([clean()]).length === 0)

  // Rule 1, the four shapes an annotation can lose its teeth in.
  check(
    'A MAP WITH NO ANNOTATION FAILS, which is the cheapest way back into this defect',
    auditTotalCodeMaps([src("const CODE_BY_TERMINAL = {\n  a: 'b',\n}\n" + LOOP)]).some((p) =>
      p.includes('NO type annotation')
    )
  )
  check(
    'an annotation with no `Record<` fails',
    auditTotalCodeMaps([
      src("const CODE_BY_TERMINAL: CodeMap = {\n  a: 'b',\n}\n" + LOOP),
    ]).some((p) => p.includes('no `Record<`'))
  )
  check(
    'a `Partial<Record<…>>` fails, since it admits the arm nobody thought of',
    auditTotalCodeMaps([
      src(
        'const CODE_BY_TERMINAL: Partial<Record<TerminalRejection, AIErrorCode>> = {\n}\n' + LOOP
      ),
    ]).some((p) => p.includes('Partial<'))
  )
  check(
    'a `Record<string, …>` fails, since any key is admitted and none is covered',
    auditTotalCodeMaps([
      src("const CODE_BY_TERMINAL: Record<string, AIErrorCode> = {\n  a: 'b',\n}\n" + LOOP),
    ]).some((p) => p.includes('keyed on `string`'))
  )
  check(
    'a MULTI-LINE annotation passes, which the arms map needs',
    auditTotalCodeMaps([
      src(
        'const CHECK_FAILURE_ARMS: Record<\n  CheckFailure,\n  (e: unknown) => V\n> = {\n  a: f,\n}\n' +
          LOOP
      ),
    ]).length === 0
  )
  check(
    'an `export const` map is read too',
    auditTotalCodeMaps([src('export ' + MAP + LOOP)]).length === 0
  )
  check(
    'a map that is not named by the convention is OUT OF SCOPE, which is the honest bound',
    auditTotalCodeMaps([src("const codes = {\n  a: 'b',\n}\n" + MAP + LOOP)]).length === 0
  )

  // Rule 2.
  check(
    'DEFAULTING PAST A TOTAL MAP FAILS',
    auditTotalCodeMaps([
      src(MAP + LOOP + "const c = CODE_BY_ABORT[outcome.reason] ?? 'provider_unavailable'\n"),
    ]).some((p) => p.includes('defaults past the totality'))
  )
  check(
    'an ordinary index with no default passes',
    auditTotalCodeMaps([src(MAP + LOOP + 'const c = CODE_BY_ABORT[outcome.reason]\n')]).length === 0
  )

  // Rule 3.
  check(
    'A `break` IN THE REPAIR LOOP FAILS, and this is the shipped defect',
    auditTotalCodeMaps([
      src(MAP + LOOP.replace('return terminal(1)', 'break')),
    ]).some((p) => p.includes('carries 1 `break`'))
  )
  check(
    '`continue` is NOT forbidden, because the re-ask path is one',
    auditTotalCodeMaps([clean()]).length === 0
  )
  check(
    'a `break` OUTSIDE the loop is not this rule’s business',
    auditTotalCodeMaps([
      src(MAP + LOOP + 'function other() {\n  for (;;) {\n    break\n  }\n}\n'),
    ]).length === 0
  )
  check(
    'A `break` IN THE PARAMETER TYPE’S BRACES IS NOT THE BODY, which is how rule 3 came to ' +
      'read a field list while the loop sat outside its span',
    functionBody(
      'function extractWithRepair(options: { readonly note: string }) {\n  break\n}\n',
      REPAIR_LOOP
    ) === '{\n  break\n}'
  )
  check(
    'a return type that is an OBJECT LITERAL is skipped rather than read as the body',
    functionBody(
      'function extractWithRepair(o: { a: 1 }): { ok: boolean } {\n  break\n}\n',
      REPAIR_LOOP
    ) === '{\n  break\n}'
  )
  check(
    'and the real multi-line signature yields a body carrying the loop, not the parameter fields',
    (functionBody(LOOP, REPAIR_LOOP) ?? '').includes('for (let attempt')
  )

  // Rule 4, both halves.
  check(
    'ANTI-INERT: no map in the set fails rather than passing over nothing',
    auditTotalCodeMaps([src(LOOP)]).some((p) => p.includes('no kind-to-code map'))
  )
  check(
    'ANTI-INERT: no repair loop in the set fails too',
    auditTotalCodeMaps([src(MAP)]).some((p) => p.includes('not in the scanned set'))
  )

  // The strings and comments half, which this guard's own header needs.
  check(
    'a `break` inside a COMMENT in the loop is not a `break`',
    auditTotalCodeMaps([
      src(MAP + LOOP.replace('return terminal(1)', '// break was here\n      return terminal(1)')),
    ]).length === 0
  )
  check(
    'a map declaration quoted in a STRING is not a declaration, which the corpus writes out',
    auditTotalCodeMaps([
      src(MAP + LOOP + "const row = 'const CODE_BY_X = {'\n"),
    ]).length === 0
  )
  check(
    'a `Partial<` named in a DOCBLOCK is not an annotation',
    auditTotalCodeMaps([
      src('/**\n * never a Partial<Record<K, V>> here\n */\n' + MAP + LOOP),
    ]).length === 0
  )
  check(
    'the blanking keeps line structure, so a real `break` beside a quoted one is still found',
    auditTotalCodeMaps([
      src(MAP + LOOP.replace('return terminal(1)', "const s = 'break'\n      break")),
    ]).some((p) => p.includes('`break`'))
  )

  console.log(`check-ai-total-code-maps self-test: ${pass}/${pass + fail} cases passed`)
  if (fail > 0) process.exit(1)
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes('--self-test')) selfTest()
  else run()
}
