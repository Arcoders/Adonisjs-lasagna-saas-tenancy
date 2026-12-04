#!/usr/bin/env node
/**
 * F117's scan: a response status becomes a word in one place, and nowhere else compares it.
 *
 * WHAT F117 IS. `15-egress.md` section 1 names four escapes from this surface's failure taxonomy.
 * Three are about a dial that did not complete. The fourth is the opposite case and it had no
 * vocabulary at all: `safeFetch` RESOLVES a non-2xx response, because the status is the
 * destination's answer rather than a transport failure, so every caller decided for itself what a
 * 404, a 429 and a 302 meant. `safeFetch`'s own docblock claimed that "every caller treats a 3xx as
 * a terminal failure", which was enforced by nothing and read like a guarantee.
 *
 * THE REPAIR IS A PUBLISHED VOCABULARY AND THE REPAIR IS NOT A MECHANISM. `egressHttpClassOf` in
 * `packages/sol/src/egress/http_class.ts` is the one place a status becomes a word, and publishing
 * it changes nothing on its own: the two call sites in the satellite that compared
 * `res.status < 200 || res.status >= 300` were correct, and the next one written by hand would be
 * correct too, right up to the first author who writes `>= 400` and silently reclassifies every
 * 3xx. This gate is what makes the choke a choke.
 *
 * ## FOUR RULES
 *
 *   1. NO STATUS IS COMPARED AGAINST A NUMBER outside the classifier. The subject is a comparison
 *      whose left side reads `.status` or `.statusCode` and whose right side is a numeric literal,
 *      over every tracked `.ts` under a package's `src`. It is read off the parse tree rather than
 *      by text, for the reason `check-mutant-campaigns.mjs` gives about its own flag: this file's
 *      docblock names the forbidden spelling in order to explain it, and a commented-out comparison
 *      reads identically to a live one under `grep`.
 *   2. THE CLASSIFIER IS TOTAL OVER ITS OWN VOCABULARY, which is the half rule 1 cannot see: a
 *      function that compares statuses in the one admitted module and forgets a class is a hole no
 *      ban can reach. Every member of `EGRESS_HTTP_CLASSES` is returned by some arm of
 *      `egressHttpClassOf`, held in both directions, so a word with no arm and an arm with no word
 *      are both red.
 *   3. THE SATELLITE DOES NOT KEEP A SECOND COPY. `packages/ai` built this vocabulary first and the
 *      user's decision of 2026-12-04 is that the kernel owns the word while that package keeps its
 *      names, so its module must REACH the kernel's and not declare five strings of its own. The
 *      rule is the shape and not the filename: any module outside the kernel's that declares an
 *      array containing every one of the five classes is a second copy.
 *   4. THE DERIVATION IS NOT EMPTY. A renamed classifier, a moved module or a changed vocabulary
 *      leaves every rule above judging nothing and exiting 0 with a cheerful line, which is the
 *      `check-no-audit-forks.mjs` failure of wave 8: a clause that recognised the generic spellings
 *      and not `T[]` reported nothing over 664 files and read as "no forks".
 *
 * ## WHAT IT CANNOT TELL
 *
 * A status compared against a named constant (`if (res.status === TOO_MANY)`) passes rule 1, and so
 * does a comparison assembled through a variable. The rule catches the shape that gets written,
 * which is a literal beside a status, and it says so rather than implying it is a boundary. Rule 3
 * is a shape rule for the same reason: a package can still write four of the five classes plus a
 * sixth of its own, which is a different vocabulary rather than a second copy of this one, and
 * telling those apart is a judgement rather than a scan.
 *
 * Run:   node scripts/check-egress-http-class.mjs
 * Suite: node scripts/check-egress-http-class.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')

/** The one module that may compare a status to a number. */
export const CLASSIFIER_MODULE = 'packages/sol/src/egress/http_class.ts'

/** The function whose arms rule 2 holds against the vocabulary. */
export const CLASSIFIER = 'egressHttpClassOf'

/** The array rule 2 and rule 3 read. */
export const VOCABULARY = 'EGRESS_HTTP_CLASSES'

/** The property reads that make a comparison a status comparison. */
const STATUS_READS = new Set(['status', 'statusCode'])

/**
 * Rule 1, over a module's parse tree. `admitted` is the classifier's own source.
 *
 * ## THE SUBJECT IS A BAND AND NOT EVERY NUMBER, AND THE FIRST RUN IS WHAT DECIDED THAT
 *
 * Written as "any status compared to a literal", this rule reported
 * `packages/ai/src/egress/egress_outcome.ts:152`, which is the satellite's own 401/403 arm: it
 * emits a credential-rejected guard event and answers `invalid_request` with the probe
 * `unauthorized`, a distinction FINER than the five classes carry, decided by that package's D1
 * rail. Reporting correct code is how a rule becomes an allowlist on its first day, which is the
 * shape `check-no-bare-sqlstate.mjs` was narrowed out of in wave 8 when it reported eleven
 * violations of which ten were not PostgreSQL at all.
 *
 * So the subject is in two halves and the second is DERIVED from the classifier rather than listed:
 *
 *   1a. A RANGE comparison (`<`, `<=`, `>`, `>=`) against a literal. That is the band decision
 *       itself, and it is what F117 is about: "is this 2xx" and "is this a 4xx" are the two
 *       questions the vocabulary exists to answer once.
 *   1b. An EQUALITY against a status the classifier itself singles out. `egressHttpClassOf` names
 *       408 and 429 as classes of their own, so `status === 429` anywhere else IS a second
 *       derivation of a class this vocabulary already has a word for. The set comes off the
 *       classifier's own equality arms, so a sixth single-status class joins this rule the day it
 *       lands, with no edit here.
 *
 * What that admits is an equality against a status the vocabulary does NOT name, which is a caller
 * reacting to one specific answer rather than re-deriving a band. 401 and 403 are exactly that, and
 * a module writing `status === 500 || status === 502 || status === 503` would get past this rule
 * while re-deriving the server band by hand. That is stated rather than closed: the forms that have
 * been written here are a band comparison and a named special case, and a rule that caught the
 * third shape would have to report the second.
 */
export function judgeModule(path, source, admitted, classBoundaries = new Set()) {
  const violations = []
  const sourceFile = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true)
  let comparisons = 0

  const visit = (node) => {
    if (ts.isBinaryExpression(node)) {
      const op = node.operatorToken.kind
      const ranged =
        op === ts.SyntaxKind.LessThanToken ||
        op === ts.SyntaxKind.GreaterThanToken ||
        op === ts.SyntaxKind.LessThanEqualsToken ||
        op === ts.SyntaxKind.GreaterThanEqualsToken
      const equality =
        op === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        op === ts.SyntaxKind.EqualsEqualsToken ||
        op === ts.SyntaxKind.ExclamationEqualsToken
      if (ranged || equality) {
        // AN IDENTIFIER NAMED `status` COUNTS AS WELL AS A PROPERTY READ, and that widening is
        // this gate's own anti-inert rule paying for itself on its first run. Written for a
        // property read alone it reported 0 admitted comparisons in the classifier, because
        // `egressHttpClassOf` compares its PARAMETER, and the same blindness is the cheapest way
        // around rule 1: `const { status } = res` and then `status >= 400` is the destructuring
        // every reviewer reads past. What stays outside is a comparison against a variable with
        // another name, which the docblock declares.
        const reads = (side) =>
          (ts.isPropertyAccessExpression(side) && STATUS_READS.has(side.name.text)) ||
          (ts.isIdentifier(side) && STATUS_READS.has(side.text))
        const literal = (side) => ts.isNumericLiteral(side)
        const hit =
          (reads(node.left) && literal(node.right)) || (reads(node.right) && literal(node.left))
        if (hit) {
          comparisons += 1
          const value = Number(
            (literal(node.right) ? node.right : node.left).getText()
          )
          const boundary = equality && classBoundaries.has(value)
          if (!admitted && (ranged || boundary)) {
            const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1
            const why = ranged
              ? 'so a status becomes a band without becoming a word'
              : `and ${value} is a class the vocabulary already names, so this is a second derivation of it`
            violations.push(
              `rule 1: ${path}:${line} compares \`${node.getText().slice(0, 50)}\`, ${why}. ` +
                `Call \`${CLASSIFIER}\` instead.`
            )
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)
  return { violations, comparisons }
}

/** Rule 2: every class the vocabulary names is returned by an arm, and no arm invents one. */
export function judgeTotality(source) {
  const violations = []
  const sourceFile = ts.createSourceFile(CLASSIFIER_MODULE, source, ts.ScriptTarget.Latest, true)
  const declared = []
  const returned = new Set()
  /**
   * The statuses the classifier singles out by equality, which rule 1b forbids elsewhere.
   *
   * DERIVED AND NOT LISTED: 408 and 429 are classes of their own today, and a sixth single-status
   * class joins rule 1b the day it lands here, with no edit in this file. A hand-written pair would
   * be the second copy this gate's own rule 3 forbids one level up.
   */
  const boundaries = new Set()
  let found = false

  const visit = (node) => {
    if (ts.isVariableDeclaration(node) && node.name.getText() === VOCABULARY && node.initializer) {
      const literal = ts.isAsExpression(node.initializer)
        ? node.initializer.expression
        : node.initializer
      if (ts.isArrayLiteralExpression(literal)) {
        for (const element of literal.elements) {
          if (ts.isStringLiteral(element)) declared.push(element.text)
        }
      }
    }
    if (
      (ts.isFunctionDeclaration(node) || ts.isVariableDeclaration(node)) &&
      node.name?.getText() === CLASSIFIER
    ) {
      found = true
      const inner = (child) => {
        if (ts.isReturnStatement(child) && child.expression && ts.isStringLiteral(child.expression)) {
          returned.add(child.expression.text)
        }
        if (
          ts.isBinaryExpression(child) &&
          (child.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
            child.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken)
        ) {
          for (const side of [child.left, child.right]) {
            if (ts.isNumericLiteral(side)) boundaries.add(Number(side.getText()))
          }
        }
        ts.forEachChild(child, inner)
      }
      ts.forEachChild(node, inner)
    }
    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  if (!found) {
    violations.push(
      `rule 2: \`${CLASSIFIER}\` was not found in ${CLASSIFIER_MODULE}, so nothing holds the ` +
        `vocabulary to its arms and rule 1 is banning a spelling with no choke behind it.`
    )
    return { violations, declared, returned: [...returned], boundaries }
  }
  if (declared.length === 0) {
    violations.push(
      `rule 2: \`${VOCABULARY}\` was not found in ${CLASSIFIER_MODULE}, so the classes are a set ` +
        `nobody declares.`
    )
  }
  for (const word of declared) {
    if (!returned.has(word)) {
      violations.push(
        `rule 2: the vocabulary names '${word}' and no arm of \`${CLASSIFIER}\` returns it, so a ` +
          `class exists that no status can reach.`
      )
    }
  }
  for (const word of returned) {
    if (!declared.includes(word)) {
      violations.push(
        `rule 2: an arm of \`${CLASSIFIER}\` returns '${word}' and the vocabulary does not name ` +
          `it, so a consumer's total Record cannot have a row for it.`
      )
    }
  }
  return { violations, declared, returned: [...returned], boundaries }
}

/** Rule 3: no module outside the classifier's declares an array holding all five classes. */
export function judgeSecondCopy(files, declared) {
  const violations = []
  if (declared.length === 0) return violations
  for (const file of files) {
    if (file.path === CLASSIFIER_MODULE) continue
    const sourceFile = ts.createSourceFile(file.path, file.code, ts.ScriptTarget.Latest, true)
    const visit = (node) => {
      if (ts.isArrayLiteralExpression(node)) {
        const words = node.elements
          .filter((e) => ts.isStringLiteral(e))
          .map((e) => e.text)
        if (words.length > 0 && declared.every((d) => words.includes(d))) {
          const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1
          violations.push(
            `rule 3: ${file.path}:${line} declares an array holding every class the kernel ` +
              `publishes, which is a second copy of ${VOCABULARY}. Re-export the kernel's.`
          )
        }
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
  return violations
}

export function judge({ classifier, files }) {
  const violations = []
  const totality = judgeTotality(classifier)
  violations.push(...totality.violations)

  let comparisons = 0
  for (const file of files) {
    const result = judgeModule(
      file.path,
      file.code,
      file.path === CLASSIFIER_MODULE,
      totality.boundaries
    )
    violations.push(...result.violations)
    comparisons += result.comparisons
  }
  violations.push(...judgeSecondCopy(files, totality.declared))

  // RULE 4, both halves. A vocabulary that has gone and a corpus that reaches no file are the two
  // ways every rule above judges nothing.
  if (files.length === 0) {
    violations.push('rule 4: the corpus is empty, so rules 1 and 3 judged nothing.')
  }
  if (totality.declared.length === 0 || totality.returned.length === 0) {
    violations.push(
      'rule 4: the classifier derivation is empty, so rule 2 judged nothing and rule 1 is a ban ' +
        'with no choke behind it.'
    )
  }
  return {
    violations,
    declared: totality.declared,
    boundaries: [...totality.boundaries],
    comparisons,
    files: files.length,
  }
}

/** Every tracked `.ts` under a package's `src`, which is where a status comparison would live. */
export function realFiles() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((p) => p.endsWith('.ts'))
    .filter((p) => /^packages\/[^/]+\/src\//.test(p))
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

  const classifier = [
    "export const EGRESS_HTTP_CLASSES = ['ok', 'timeout', 'rate_limited', 'client', 'server'] as const",
    'export function egressHttpClassOf(status) {',
    "  if (status >= 200 && status < 300) return 'ok'",
    "  if (status === 408) return 'timeout'",
    "  if (status === 429) return 'rate_limited'",
    "  if (status >= 400 && status < 500) return 'client'",
    "  return 'server'",
    '}',
  ].join('\n')

  const base = {
    classifier,
    files: [
      { path: CLASSIFIER_MODULE, code: classifier },
      {
        path: 'packages/ai/src/egress/providers/base_provider.ts',
        code: "if (egressHttpClassOf(res.status) !== 'ok') { throw x }",
      },
    ],
  }
  const red = (patch, needle) =>
    judge({ ...base, ...patch }).violations.some((v) => v.includes(needle))
  const green = (patch) => judge({ ...base, ...patch }).violations.length === 0

  say('the clean fixture is green', green({}))

  // RULE 1, which is F117's own shape: the comparison the two providers carried.
  say(
    "F117's shape: `res.status < 200 || res.status >= 300` is red",
    red(
      {
        files: [
          base.files[0],
          {
            path: 'packages/ai/src/egress/providers/base_provider.ts',
            code: 'if (res.status < 200 || res.status >= 300) { throw x }',
          },
        ],
      },
      'rule 1'
    )
  )
  say(
    'the reclassifying comparison a future author writes is red',
    red(
      { files: [base.files[0], { path: 'packages/ai/src/z.ts', code: 'if (r.status >= 400) fail()' }] },
      'rule 1'
    )
  )
  say(
    'a literal on the LEFT is the same violation',
    red(
      { files: [base.files[0], { path: 'packages/ai/src/z.ts', code: 'if (300 <= r.status) fail()' }] },
      'rule 1'
    )
  )
  say(
    '`statusCode` is the node spelling and is held too',
    red(
      { files: [base.files[0], { path: 'packages/sol/src/z.ts', code: 'if (res.statusCode >= 500) fail()' }] },
      'rule 1'
    )
  )
  say(
    'a destructured `status` is held, which is the cheapest way around a property-read rule',
    red(
      {
        files: [
          base.files[0],
          {
            path: 'packages/ai/src/z.ts',
            code: ['const { status } = res', 'if (status >= 400) fail()'].join('\n'),
          },
        ],
      },
      'rule 1'
    )
  )
  // RULE 1b, and the pair of cases below is the whole distinction this gate's first run bought.
  say(
    'an equality against a status the vocabulary NAMES as a class is red',
    red(
      { files: [base.files[0], { path: 'packages/ai/src/z.ts', code: 'if (r.status === 429) wait()' }] },
      'already names'
    )
  )
  say(
    'an equality against a status it does not name is admitted, which is the satellite 401/403 arm',
    green({
      files: [
        base.files[0],
        {
          path: 'packages/ai/src/egress/egress_outcome.ts',
          code: 'if (status === 401 || status === 403) return unauthorized',
        },
      ],
    })
  )
  // AND THE BOUNDARY SET IS DERIVED, which this case is the witness for: take 429 out of the
  // classifier and the same caller line stops being a second derivation of anything.
  say(
    'the boundary set follows the classifier rather than a list in this file',
    green({
      classifier: classifier
        .split('\n')
        .filter((line) => !line.includes("return 'rate_limited'"))
        .join('\n')
        .replace("'ok', 'timeout', 'rate_limited', 'client', 'server'", "'ok', 'timeout', 'client', 'server'"),
      files: [base.files[0], { path: 'packages/ai/src/z.ts', code: 'if (r.status === 429) wait()' }],
    })
  )
  say(
    'the classifier itself may compare, which is the whole point of admitting one module',
    green({})
  )
  say(
    'the message names the file and the line',
    judge({
      ...base,
      files: [base.files[0], { path: 'packages/ai/src/z.ts', code: '\n\nif (r.status >= 400) f()' }],
    }).violations.some((v) => v.includes('packages/ai/src/z.ts:3'))
  )
  // What a text scan cannot tell, and this is why the rule is an AST walk.
  say(
    'a comparison inside a comment is not a comparison',
    green({
      files: [
        base.files[0],
        { path: 'packages/ai/src/z.ts', code: '// never write res.status >= 400 here\nexport const x = 1' },
      ],
    })
  )
  say(
    'a status compared against a named constant passes, which the docblock declares',
    green({
      files: [base.files[0], { path: 'packages/ai/src/z.ts', code: 'if (r.status === TOO_MANY) wait()' }],
    })
  )
  say(
    'a response BUILDER call is not a comparison',
    green({
      files: [base.files[0], { path: 'packages/sol/src/z.ts', code: 'return response.status(204).send()' }],
    })
  )

  // RULE 2, the half rule 1 cannot see.
  say(
    'a class no arm returns is red',
    red(
      { classifier: classifier.replace("'server'] as const", "'server', 'redirect'] as const") },
      'no arm of'
    )
  )
  say(
    'an arm returning a word the vocabulary does not name is red',
    red({ classifier: classifier.replace("return 'server'", "return 'unknown'") }, 'does not name')
  )
  say(
    'a renamed classifier is red rather than silently unheld',
    red({ classifier: classifier.replace('egressHttpClassOf', 'classifyStatus') }, 'was not found')
  )
  say(
    'a vocabulary that has gone is red',
    red({ classifier: classifier.replace('EGRESS_HTTP_CLASSES', 'CLASSES') }, 'rule 2')
  )

  // RULE 3: the second copy the decision of 2026-12-04 forbids.
  say(
    'a package re-declaring all five classes is a second copy',
    red(
      {
        files: [
          base.files[0],
          {
            path: 'packages/ai/src/egress/egress_outcome.ts',
            code: "const MINE = ['ok', 'timeout', 'rate_limited', 'client', 'server'] as const",
          },
        ],
      },
      'rule 3'
    )
  )
  say(
    'a re-export is not a second copy',
    green({
      files: [
        base.files[0],
        {
          path: 'packages/ai/src/egress/egress_outcome.ts',
          code: "export { EGRESS_HTTP_CLASSES } from '@adonisjs-lasagna/sol/egress'",
        },
      ],
    })
  )
  say(
    'an array of four of the five is a different vocabulary and not a copy',
    green({
      files: [
        base.files[0],
        { path: 'packages/ai/src/z.ts', code: "const X = ['ok', 'timeout', 'client', 'server'] as const" },
      ],
    })
  )

  // RULE 4, both halves.
  say('an empty corpus is red', red({ files: [] }, 'rule 4'))
  say(
    'a classifier with no arms at all is red',
    red({ classifier: "export const EGRESS_HTTP_CLASSES = [] as const\nexport function egressHttpClassOf(s) { return x }" }, 'rule 4')
  )

  // THE LAST CASES ARE THE REAL WORKSPACE.
  const classifierPath = join(ROOT, CLASSIFIER_MODULE)
  if (!existsSync(classifierPath)) {
    say('the real classifier is present', false)
  } else {
    const real = judge({
      classifier: readFileSync(classifierPath, 'utf8'),
      files: realFiles(),
    })
    say(
      `the real workspace is clean (${real.violations.join(' | ') || 'no violations'})`,
      real.violations.length === 0
    )
    say(
      `the real derivation is not empty (${real.declared.length} class(es), ${real.files} file(s), ${real.comparisons} admitted comparison(s))`,
      real.declared.length > 0 && real.files > 0 && real.comparisons > 0
    )
  }

  console.log(`check-egress-http-class --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-egress-http-class: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const classifierPath = join(ROOT, CLASSIFIER_MODULE)
  if (!existsSync(classifierPath)) {
    console.error(
      `check-egress-http-class: refusing, ${CLASSIFIER_MODULE} is missing, so there is no choke to judge`
    )
    process.exit(2)
  }

  const result = judge({
    classifier: readFileSync(classifierPath, 'utf8'),
    files: realFiles(),
  })
  console.log(
    `check-egress-http-class: ${result.declared.length} class(es) over ${result.files} source file(s), ` +
      `${result.comparisons} status comparison(s) and all of them in ${CLASSIFIER_MODULE}`
  )
  for (const violation of result.violations) console.error(`VIOLATION  ${violation}`)
  if (result.violations.length > 0) {
    console.error(`check-egress-http-class: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-egress-http-class: a status becomes a word in one place, the vocabulary is total over its arms, and no package keeps a second copy'
  )
}
