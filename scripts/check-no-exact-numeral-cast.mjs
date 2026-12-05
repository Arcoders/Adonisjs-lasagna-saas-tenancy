#!/usr/bin/env node
/**
 * EGR-05's scan: the only way to obtain an `ExactNumeral` is to run the predicate.
 *
 * ## WHAT IT HOLDS AND WHY THERE ARE THREE SPELLINGS
 *
 * The brand's key is a `unique symbol` declared inside `sdk/exact_numeral.ts` and not exported, so
 * no other module can WRITE the type. That leaves exactly three ways to reach it from outside, and
 * each one is a different mistake:
 *
 *   - `as ExactNumeral`, the assertion, which says "trust me" about a string nobody checked.
 *   - `<ExactNumeral>`, the same assertion in the older spelling, which a scan looking for `as`
 *     would pass straight over.
 *   - `is ExactNumeral`, A SECOND TYPE PREDICATE, which is the one EGR-05 calls out as the sharp
 *     case: it is a legal second mint that no cast scan sees, and it reads like the real thing. The
 *     invariant's second mutant is exactly this, `function isMyNumeral(s: string): s is ExactNumeral`.
 *
 * ZERO EXEMPTIONS, which this gate can afford precisely because narrowing through the published
 * predicate is the one legitimate way to obtain the brand. There is no allowlist and no ledger, and
 * a row here could only ever say "this module reached the brand without running the grammar", which
 * is the violation itself.
 *
 * ## THE DECLARING MODULE IS ADMITTED BY NAME AND BY NOTHING ELSE
 *
 * It carries `is ExactNumeral` in the predicate's own signature, which is the mint. One admitted
 * file, derived from the invariant's own subject rather than from a list that could grow: rule 3
 * holds that the admitted module actually declares the brand, so moving the type and leaving the
 * exemption behind is red rather than a hole.
 *
 * ## WHAT IT CANNOT TELL, declared rather than discovered
 *
 * A value of type `any` is assignable to the brand with no cast at all, which EGR-05's honesty
 * bound states in its own words: `const amount: ExactNumeral = JSON.parse(body).amount` compiles and
 * this scan sees nothing. That is the shape the control will actually meet, and it is the reason the
 * invariant calls itself honestly weak. What this gate buys is that the two TEXTUAL escapes are a CI
 * failure rather than a review miss, and it says so instead of implying it is a boundary.
 *
 * A cast inside a string literal is NOT a cast, which is the same correction
 * `check-ai-no-count-cast.mjs` took in D9: the mutant corpus quotes forbidden spellings as DATA, and
 * a gate that read them would go red over the row that exists to prove it works. Comments and all
 * three quote forms are blanked before the match, with no admitted-file list.
 *
 * Run:   node scripts/check-no-exact-numeral-cast.mjs
 * Suite: node scripts/check-no-exact-numeral-cast.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'

const ROOT = resolve(import.meta.dirname, '..')

/** The one module that may spell the brand, because it declares it. */
export const DECLARING_MODULE = 'packages/sol/src/sdk/exact_numeral.ts'

/** The brand this gate protects. */
export const BRAND = 'ExactNumeral'

/** The three ways to reach the brand without running the grammar. */
export const FORBIDDEN = [
  { label: 'an assertion', pattern: new RegExp(`\\bas\\s+${BRAND}\\b`, 'g') },
  { label: 'an angle-bracket assertion', pattern: new RegExp(`<\\s*${BRAND}\\s*>`, 'g') },
  { label: 'a second type predicate', pattern: new RegExp(`\\bis\\s+${BRAND}\\b`, 'g') },
]

/**
 * Blank comments and string literals, keeping the file's length so line numbers survive.
 *
 * STRINGS GO TOO, and that is D9's correction rather than an oversight: a mutant corpus writes a
 * forbidden spelling out as text, so a gate that read inside quotes would be red over the data that
 * proves it works. The compiler reads six words of text; a cast inside a string literal is not a
 * cast anywhere.
 */
export function strip(source) {
  let out = ''
  let i = 0
  let state = 'code'
  let quote = ''
  while (i < source.length) {
    const c = source[i]
    const next = source[i + 1]
    if (state === 'code') {
      if (c === '/' && next === '/') {
        state = 'line'
        out += '  '
        i += 2
        continue
      }
      if (c === '/' && next === '*') {
        state = 'block'
        out += '  '
        i += 2
        continue
      }
      if (c === '"' || c === "'" || c === '`') {
        state = 'string'
        quote = c
        out += ' '
        i += 1
        continue
      }
      out += c
      i += 1
      continue
    }
    if (state === 'line') {
      if (c === '\n') {
        state = 'code'
        out += '\n'
      } else out += ' '
      i += 1
      continue
    }
    if (state === 'block') {
      if (c === '*' && next === '/') {
        state = 'code'
        out += '  '
        i += 2
        continue
      }
      out += c === '\n' ? '\n' : ' '
      i += 1
      continue
    }
    // state === 'string'
    if (c === '\\') {
      out += '  '
      i += 2
      continue
    }
    if (c === quote) {
      state = 'code'
      out += ' '
      i += 1
      continue
    }
    out += c === '\n' ? '\n' : ' '
    i += 1
  }
  return out
}

/** The judgement over `{ path, code }` rows, kept pure so the self-test can hand it fixtures. */
export function judge(files, { declaringSource } = {}) {
  const violations = []
  for (const file of files) {
    if (file.path === DECLARING_MODULE) continue
    const code = strip(file.code)
    for (const { label, pattern } of FORBIDDEN) {
      pattern.lastIndex = 0
      for (const match of code.matchAll(pattern)) {
        const line = code.slice(0, match.index).split('\n').length
        violations.push(
          `${file.path}:${line} reaches \`${BRAND}\` through ${label} (\`${match[0].trim()}\`), so a ` +
            `string nobody ran the grammar over carries the brand. Narrow through ` +
            `\`isExactNumeral\` instead.`
        )
      }
    }
  }

  // RULE 2: ANTI-INERT. A corpus that reaches no file leaves the rule above judging nothing.
  if (files.length === 0) {
    violations.push('the corpus is empty, so this gate judged nothing.')
  }

  // RULE 3: the exemption is held against the fact that justifies it. Moving the brand and leaving
  // this gate's admitted path behind would make the mint unprotected and the gate silent.
  if (declaringSource !== undefined) {
    if (!declaringSource.includes(`type ${BRAND} =`)) {
      violations.push(
        `${DECLARING_MODULE} does not declare \`type ${BRAND}\`, so the one file this gate admits is ` +
          `not the mint any more and the mint is wherever the type went, unprotected.`
      )
    }
    if (!new RegExp(`\\bis\\s+${BRAND}\\b`).test(strip(declaringSource))) {
      violations.push(
        `${DECLARING_MODULE} carries no \`is ${BRAND}\` predicate, so the one legitimate way to obtain ` +
          `the brand is gone and every reader is left with the three spellings this gate forbids.`
      )
    }
  }
  return violations
}

/**
 * Sol's own compiled source and its tests.
 *
 * The TESTS are in, for `check-ai-no-count-cast.mjs`'s reason one package over: a fixture can
 * launder a value as well as a reader can, and a spec that casts its way to the brand is a spec
 * asserting on a value the grammar never saw.
 */
export function realFiles() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((p) => p.endsWith('.ts'))
    .filter((p) => /^packages\/[^/]+\/(src|tests|providers)\//.test(p))
    .filter((p) => !p.includes('/build/'))
  return tracked.map((path) => ({ path, code: readFileSync(join(ROOT, path), 'utf8') }))
}

function selfTest() {
  let cases = 0
  let failures = 0
  const say = (name, ok) => {
    cases += 1
    if (!ok) {
      failures += 1
      console.error(`  FAIL  ${name}`)
    }
  }

  const declaring = [
    'declare const EXACT_NUMERAL: unique symbol',
    'export type ExactNumeral = string & { readonly [EXACT_NUMERAL]: true }',
    'export function isExactNumeral(text: string, options: { maxDigits: number }): text is ExactNumeral {',
    '  return true',
    '}',
  ].join('\n')

  const base = {
    files: [
      { path: DECLARING_MODULE, code: declaring },
      {
        path: 'packages/ai/src/x.ts',
        code: "if (isExactNumeral(raw, { maxDigits: 20 })) use(raw)",
      },
    ],
    declaringSource: declaring,
  }
  const red = (patch, needle) =>
    judge((patch.files ?? base.files), { declaringSource: patch.declaringSource ?? base.declaringSource }).some((v) =>
      v.includes(needle)
    )
  const green = (patch) =>
    judge((patch.files ?? base.files), {
      declaringSource: patch.declaringSource ?? base.declaringSource,
    }).length === 0

  say('the clean fixture is green', green({}))

  // THE INVARIANT'S OWN FIRST MUTANT.
  say(
    'an assertion outside the module is red',
    red(
      { files: [base.files[0], { path: 'packages/ai/src/x.ts', code: 'const a = raw as ExactNumeral' }] },
      'an assertion'
    )
  )
  say(
    'the angle-bracket spelling is red too, which an `as` scan would pass over',
    red(
      { files: [base.files[0], { path: 'packages/ai/src/x.ts', code: 'const a = <ExactNumeral>raw' }] },
      'angle-bracket'
    )
  )
  // THE INVARIANT'S SECOND MUTANT, which is the sharp one.
  say(
    'a second type predicate is red, because it is a legal mint no cast scan sees',
    red(
      {
        files: [
          base.files[0],
          {
            path: 'packages/ai/src/x.ts',
            code: 'function isMyNumeral(s: string): s is ExactNumeral { return true }',
          },
        ],
      },
      'a second type predicate'
    )
  )
  say(
    'a double assertion through unknown is still an assertion',
    red(
      {
        files: [
          base.files[0],
          { path: 'packages/ai/src/x.ts', code: 'const a = raw as unknown as ExactNumeral' },
        ],
      },
      'an assertion'
    )
  )
  // THE NULL MUTANT the invariant names: the legitimate narrowing stays green.
  say(
    "EGR-05's null mutant: narrowing through the predicate is green",
    green({
      files: [
        base.files[0],
        {
          path: 'packages/ai/src/x.ts',
          code:
            'const amount: ExactNumeral | undefined = isExactNumeral(raw, { maxDigits: 20 })\n' +
            '  ? raw\n  : undefined',
        },
      ],
    })
  )
  say(
    'an annotation alone is not a cast, which is the hole the honesty bound declares',
    green({
      files: [base.files[0], { path: 'packages/ai/src/x.ts', code: 'const a: ExactNumeral = parsed' }],
    })
  )

  // The strip, which is where the D9 correction lives.
  say(
    'a forbidden spelling inside a string literal is not a cast',
    green({
      files: [
        base.files[0],
        { path: 'packages/ai/tests/corpus.ts', code: "const mutant = { to: 'raw as ExactNumeral' }" },
      ],
    })
  )
  say(
    'a forbidden spelling inside a template literal is not a cast either',
    green({
      files: [
        base.files[0],
        { path: 'packages/ai/tests/corpus.ts', code: 'const m = `const a = raw as ExactNumeral`' },
      ],
    })
  )
  say(
    'a forbidden spelling in a line comment is not a cast',
    green({
      files: [
        base.files[0],
        { path: 'packages/sol/src/x.ts', code: '// never write raw as ExactNumeral here' },
      ],
    })
  )
  say(
    'a forbidden spelling in a block comment is not a cast',
    green({
      files: [
        base.files[0],
        { path: 'packages/sol/src/x.ts', code: '/**\n * never write raw as ExactNumeral here\n */' },
      ],
    })
  )
  say(
    'the strip keeps line numbers, so a report points at the right line',
    judge(
      [
        base.files[0],
        {
          path: 'packages/sol/src/x.ts',
          code: '// a comment\n\nconst a = raw as ExactNumeral',
        },
      ],
      { declaringSource: declaring }
    ).some((v) => v.includes('packages/sol/src/x.ts:3'))
  )
  say(
    'the declaring module may spell it, which is the mint',
    green({
      files: [{ path: DECLARING_MODULE, code: `${declaring}\nconst x = y as ExactNumeral` }],
    })
  )

  // RULE 2 and RULE 3.
  say('an empty corpus is red', red({ files: [] }, 'judged nothing'))
  say(
    'a declaring module that no longer declares the type is red',
    red(
      { declaringSource: declaring.replace('export type ExactNumeral =', 'export type Other =') },
      'does not declare'
    )
  )
  say(
    'a declaring module with no predicate left is red',
    red(
      { declaringSource: declaring.replace('text is ExactNumeral', 'boolean') },
      'carries no'
    )
  )

  // THE LAST CASES ARE THE REAL WORKSPACE.
  const declaringPath = join(ROOT, DECLARING_MODULE)
  if (!existsSync(declaringPath)) {
    say('the real declaring module is present', false)
  } else {
    const files = realFiles()
    const real = judge(files, { declaringSource: readFileSync(declaringPath, 'utf8') })
    say(`the real workspace is clean (${real.join(' | ') || 'no violations'})`, real.length === 0)
    say(`the real corpus is not empty (${files.length} file(s))`, files.length > 50)
  }

  console.log(`check-no-exact-numeral-cast --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-no-exact-numeral-cast: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const declaringPath = join(ROOT, DECLARING_MODULE)
  if (!existsSync(declaringPath)) {
    console.error(
      `check-no-exact-numeral-cast: refusing, ${DECLARING_MODULE} is missing, so there is no mint to protect`
    )
    process.exit(2)
  }

  const files = realFiles()
  const violations = judge(files, { declaringSource: readFileSync(declaringPath, 'utf8') })
  console.log(
    `check-no-exact-numeral-cast: ${files.length} source file(s) judged over ${FORBIDDEN.length} ` +
      `spelling(s), with ${DECLARING_MODULE} admitted as the mint`
  )
  for (const violation of violations) console.error(`VIOLATION  ${violation}`)
  if (violations.length > 0) {
    console.error(`check-no-exact-numeral-cast: ${violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-no-exact-numeral-cast: the brand is reached by running the grammar and by nothing else'
  )
}
