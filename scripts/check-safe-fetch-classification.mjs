#!/usr/bin/env node
/**
 * A `SafeFetchError` is never classified by its class alone, and every route out of the seam
 * throws one.
 *
 * ## THE CARRIED HALF, AND WHY IT WAS NOT ENOUGH
 *
 * The frozen monorepo shipped a guard of this name and it was a good one: `safeFetch` throws ONE
 * class for five different events, so `instanceof SafeFetchError` answers none of the questions a
 * caller has, and the shape reads correct, which is why it kept being written. Its rule is a COUNT,
 * because `instanceof` is legitimate as a NARROWING: a file may not contain more class checks than
 * decisions, where a decision is `isPinRefusal(` or a branch on `.kind`. That half is carried here
 * with its vocabulary widened to the five kinds this package now publishes.
 *
 * What the audit of 2026-09-14 measured about it is the reason this file has rules 1 and 2.
 * `FINDINGS.md`'s F38 row records that guard as **inert for that finding**: "it counts
 * `instanceof SafeFetchError` against decisions in callers and cannot see that the seam never
 * throws that class here". Two of the four modes called the global `fetch` with no `try`, so every
 * caller of a trusted-host dial was holding a raw `TypeError` and the guard was green over all of
 * them, correctly: there was no class check to count, because there was no class. A rule about
 * callers cannot see a seam that does not throw.
 *
 * So the subject here is the SEAM first and the callers second.
 *
 * ## RULE 1: every failure this module hands out is a `SafeFetchError`
 *
 * Off the parse tree, every `reject(...)` and every `controller.error(...)` in `safe_fetch.ts`
 * must be given a `new SafeFetchError(...)` or an `asSafeFetchError(...)`. Those are the two ways
 * a failure leaves this module, the promise and the stream, and before F97 the first of them had
 * two bare arms: `res.on('error', reject)` passed the raw error straight through, and a
 * synchronous throw out of the dial rejected with whatever the library threw.
 *
 * ## RULE 2: the global `fetch` is reached through one classified helper
 *
 * The two non-pinned modes share `classifiedFetch`, and rule 2 holds that every call to the global
 * `fetch` in this module sits inside it. Writing the `try` at each call site instead would pass
 * rule 1 and still be the F38 shape one commit later, because the third mode added would be
 * written by whoever adds it. This is the same argument EGR-03's rule 3 makes about a barrel star:
 * hold the property, not the spelling of the two places that have it today.
 *
 * ## RULE 4 IS THE ANTI-INERT RULE AND IT HAS TWO HALVES
 *
 * A corpus that reaches no package and a seam derivation that finds no calls both read green. The
 * frozen guard already refused an empty corpus, for a measured reason: its first version scanned
 * one package and could not see the four sites outside it. The half added here is the seam's own,
 * because `check-no-audit-forks.mjs` reported nothing over 664 files in wave 8 and read as "no
 * forks", and a gate whose subject has gone exits 0 with a cheerful line.
 *
 * ## What it cannot tell, said here rather than discovered later
 *
 * The count in rule 3 is a FLOOR and the frozen guard says so in its own words: a file with one
 * class check and one `isPinRefusal` satisfies it even when the class-check arm is the terminal
 * decision. The sharp version of that rule needs to know which verdict is harmful, which is
 * package-specific, and it lives in the AI satellite's own architecture tier. Rules 1 and 2 are not
 * floors: they are exact over one file, and that file is the only place in the workspace that
 * leaves the process.
 *
 * Run:   node scripts/check-safe-fetch-classification.mjs
 * Suite: node scripts/check-safe-fetch-classification.mjs --self-test
 */
import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')

/** The seam: the one module in this workspace that leaves the process. */
export const SEAM_MODULE = 'packages/sol/src/egress/safe_fetch.ts'

/** The cancellation module, whose disconnect tag rule 6 holds. */
export const SIGNALS_MODULE = 'packages/sol/src/egress/signals.ts'

/** EGR-04's disconnect tag: a class, so the attribution is an `instanceof` and not a match. */
export const DISCONNECT_TAG = 'RequestDisconnected'

/** The helper rule 2 requires every global `fetch` call to sit inside. */
export const CLASSIFIED_HELPER = 'classifiedFetch'

/** The two constructions rule 1 accepts as a classified failure. */
export const CLASSIFIERS = ['SafeFetchError', 'asSafeFetchError']

/**
 * The published kinds a caller may branch on.
 *
 * Written out rather than imported from the package, because this guard runs before any build and
 * `safe_fetch.ts` is TypeScript. Rule 5 holds the list against the array the module declares, so a
 * sixth kind landing in sol without reaching this file is red here rather than quietly unmatched in
 * rule 3, which is the drift `check-error-codes.mjs` was pinning a number against in wave 8.
 */
export const KINDS = ['refused', 'transient', 'tls', 'aborted', 'too-large']

/**
 * The call shapes that hand a callback to a source of errors this module does not own.
 *
 * Rule 1b's subject, and it is deliberately short: these are the places a bare `reject` receives
 * whatever a socket, a stream or another promise raised. Passing `reject` to a local function is
 * not here, because that function's own handouts are judged by rule 1 in the same walk.
 */
const WIRING_METHODS = new Set(['on', 'once', 'addListener', 'then', 'catch', 'finally'])

const PREDICATE_CALL = /\bisPinRefusal\s*\(/g

/** `.kind === 'x'` or `case 'x':`, over the taxonomy's own vocabulary and never a bare `.kind`. */
function kindBranchPattern() {
  const alternatives = KINDS.map((k) => k.replace(/-/g, '\\-')).join('|')
  return new RegExp(`\\bkind\\s*===\\s*'(?:${alternatives})'|case\\s+'(?:${alternatives})'`, 'g')
}

/** Blank comment lines so prose ABOUT the rule never counts as a use of it. */
export function stripComments(source) {
  return source
    .split('\n')
    .map((line) => {
      const t = line.trim()
      return t.startsWith('//') || t.startsWith('*') || t.startsWith('/*') ? '' : line
    })
    .join('\n')
}

function count(source, re) {
  return [...source.matchAll(re)].length
}

/** The name of the function a node sits in, or null when it sits at the module top level. */
function enclosingFunctionName(node) {
  for (let parent = node.parent; parent; parent = parent.parent) {
    if (ts.isFunctionDeclaration(parent) || ts.isMethodDeclaration(parent)) {
      return parent.name ? parent.name.getText() : '<anonymous>'
    }
    if (ts.isVariableDeclaration(parent) && parent.initializer) {
      if (ts.isArrowFunction(parent.initializer) || ts.isFunctionExpression(parent.initializer)) {
        return parent.name.getText()
      }
    }
  }
  return null
}

/**
 * Rules 1, 2 and 5 over the seam's own parse tree.
 *
 * Returns the findings AND the counts, because rule 4 judges the counts: a walk that found no
 * handouts and no dials has stopped reading its subject, whatever it reports.
 */
export function judgeSeam(source, signalsSource = '') {
  const violations = []
  const sourceFile = ts.createSourceFile(SEAM_MODULE, source, ts.ScriptTarget.Latest, true)

  let handouts = 0
  let dials = 0
  const declaredKinds = []

  const visit = (node) => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression
      const isReject = ts.isIdentifier(callee) && callee.text === 'reject'
      const isStreamError =
        ts.isPropertyAccessExpression(callee) &&
        callee.name.text === 'error' &&
        callee.expression.getText() === 'controller'

      if (isReject || isStreamError) {
        handouts += 1
        const [first] = node.arguments
        const classified =
          first !== undefined &&
          ((ts.isNewExpression(first) &&
            CLASSIFIERS.includes(first.expression.getText().split('.').pop())) ||
            (ts.isCallExpression(first) &&
              CLASSIFIERS.includes(first.expression.getText().split('.').pop())))
        if (!classified) {
          const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1
          const shown = first === undefined ? '<no argument>' : first.getText().slice(0, 60)
          const spelling = isReject ? 'reject' : 'controller.error'
          violations.push(
            `rule 1: ${SEAM_MODULE}:${line} hands a failure out through \`${spelling}\` with ` +
              `\`${shown}\`, which is not a SafeFetchError. A caller of that route holds a foreign ` +
              `class, which is F38 and F97.`
          )
        }
      }

      // RULE 1b, AND MY OWN FIXTURE IS WHAT FOUND IT MISSING. `res.on('error', reject)` passes
      // `reject` as a VALUE and is not a call, so a rule that only read call arguments was blind to
      // the exact spelling F97 shipped. The subject is a bare handout wired to a source of foreign
      // errors: an event registration or a promise continuation. Handing `reject` to a function in
      // this module is not that shape, because that function's own handouts are judged above, and
      // `classifiedDial` does exactly that on purpose.
      if (ts.isPropertyAccessExpression(callee) && WIRING_METHODS.has(callee.name.text)) {
        for (const argument of node.arguments) {
          const bare =
            (ts.isIdentifier(argument) && argument.text === 'reject') ||
            (ts.isPropertyAccessExpression(argument) &&
              argument.name.text === 'error' &&
              argument.expression.getText() === 'controller')
          if (!bare) continue
          handouts += 1
          const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1
          violations.push(
            `rule 1: ${SEAM_MODULE}:${line} wires \`${argument.getText()}\` straight into ` +
              `\`${callee.getText()}\`, so whatever that source raises reaches a caller unclassified. ` +
              `This is F97's own spelling: it was \`res.on('error', reject)\`.`
          )
        }
      }

      if (ts.isIdentifier(callee) && callee.text === 'fetch') {
        dials += 1
        const owner = enclosingFunctionName(node)
        if (owner !== CLASSIFIED_HELPER) {
          const line = sourceFile.getLineAndCharacterOfPosition(node.getStart()).line + 1
          violations.push(
            `rule 2: ${SEAM_MODULE}:${line} calls the global fetch inside \`${owner ?? 'the module top level'}\` ` +
              `rather than inside \`${CLASSIFIED_HELPER}\`, so that route's failures are not classified.`
          )
        }
      }
    }

    // Rule 5: the kind vocabulary this guard matches on, against the one the module declares.
    if (
      ts.isVariableDeclaration(node) &&
      node.name.getText() === 'SAFE_FETCH_FAILURE_KINDS' &&
      node.initializer
    ) {
      const literal = ts.isAsExpression(node.initializer)
        ? node.initializer.expression
        : node.initializer
      if (ts.isArrayLiteralExpression(literal)) {
        for (const element of literal.elements) {
          if (ts.isStringLiteral(element)) declaredKinds.push(element.text)
        }
      }
    }

    ts.forEachChild(node, visit)
  }
  visit(sourceFile)

  if (declaredKinds.length > 0) {
    const unknown = declaredKinds.filter((k) => !KINDS.includes(k))
    const stale = KINDS.filter((k) => !declaredKinds.includes(k))
    for (const kind of unknown) {
      violations.push(
        `rule 5: the seam publishes the kind '${kind}' and this guard's KINDS does not list it, so ` +
          `rule 3 would not recognise a caller branching on it and would count the branch as no decision.`
      )
    }
    for (const kind of stale) {
      violations.push(
        `rule 5: this guard's KINDS lists '${kind}' and the seam no longer publishes it, so rule 3 ` +
          `is matching a vocabulary that has moved.`
      )
    }
  } else {
    violations.push(
      `rule 5: SAFE_FETCH_FAILURE_KINDS was not found in ${SEAM_MODULE}, so the vocabulary rule 3 ` +
        `matches on is held against nothing.`
    )
  }

  // RULE 6: EGR-04's attribution is by IDENTITY and never by a message.
  //
  // The abort reason is derived from which signal aborted, because sol minted the timeout and was
  // handed the caller's, and a disconnect is recognised by `instanceof RequestDisconnected`. The
  // version of that which READS A STRING is the one that gets written: the seam used to abort with
  // `new Error('client_disconnect')` and matching that message would have been a control deleted by
  // a reworded message, which is `00-foundation.md`'s rule about prose applied to a tag. So the
  // rule has two halves and both are about the SHAPE rather than about the words:
  //
  //   6a. Neither module compares a `.message` against anything. A message is for a person.
  //   6b. The disconnect tag is a class, so `signals.ts` declares it and the seam aborts with a
  //       `new` of it. A bare `new Error(` inside `onRequestDisconnect` is the regression.
  const abortSubjects = [
    { path: SEAM_MODULE, code: source },
    { path: SIGNALS_MODULE, code: signalsSource },
  ]
  for (const subject of abortSubjects) {
    if (subject.code === '') continue
    const file = ts.createSourceFile(subject.path, subject.code, ts.ScriptTarget.Latest, true)
    const walk = (node) => {
      if (
        ts.isBinaryExpression(node) &&
        (node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
          node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken) &&
        [node.left, node.right].some(
          (side) => ts.isPropertyAccessExpression(side) && side.name.text === 'message'
        )
      ) {
        const line = file.getLineAndCharacterOfPosition(node.getStart()).line + 1
        violations.push(
          `rule 6: ${subject.path}:${line} compares a \`.message\`, so an abort or a failure is ` +
            `attributed from text. A message is for a person; the control has to read a class or a ` +
            `signal.`
        )
      }
      ts.forEachChild(node, walk)
    }
    walk(file)
  }

  if (signalsSource !== '') {
    if (!signalsSource.includes(`class ${DISCONNECT_TAG} extends Error`)) {
      violations.push(
        `rule 6: ${SIGNALS_MODULE} does not declare \`class ${DISCONNECT_TAG} extends Error\`, so a ` +
          `client disconnect has no identity and the only thing left to attribute it by is its text.`
      )
    }
    if (!signalsSource.includes(`new ${DISCONNECT_TAG}()`)) {
      violations.push(
        `rule 6: ${SIGNALS_MODULE} declares \`${DISCONNECT_TAG}\` and never aborts with it, so the ` +
          `tag exists and the seam does not carry it, which reads exactly like the repair.`
      )
    }
    if (!source.includes(`instanceof ${DISCONNECT_TAG}`)) {
      violations.push(
        `rule 6: ${SEAM_MODULE} never asks \`instanceof ${DISCONNECT_TAG}\`, so nothing reads the ` +
          `tag and every disconnect is reported as the caller's own signal.`
      )
    }
  }

  return { violations, handouts, dials, declaredKinds }
}

/**
 * Rule 3 over the callers: a file may not contain more class checks than decisions.
 *
 * ## THE DECISION SET IS DERIVED FROM THE NARROWING, which is a correction this rule's first run
 * paid for
 *
 * Written with the frozen guard's two decision forms, `isPinRefusal(` and a branch on a kind
 * literal, rule 3 reported three files of the AI satellite's own D1 rail: `egress_outcome.ts`,
 * `base_provider.ts` and `openai_compatible_embedding_provider.ts`. Every one of them is the shape
 * this rule exists to ASK FOR. They narrow with the class and then hand the error to
 * `classifyEgressFailure`, a total `Record` over the kernel's five kinds, which is strictly
 * stronger than any branch a reader could write. A rule that reports the best code in the
 * workspace is a rule about spellings, which is what `check-ai-invariant-7.mjs` was found to be in
 * wave 8, and the remedy there was the same as here: hold the property.
 *
 * So there are four decision forms, and two of them are derived rather than listed:
 *
 * 1. `isPinRefusal(` is called, which is the yes/no question this surface publishes.
 * 2. A branch on a kind literal, which is the frozen rule.
 * 3. **The narrowed name's own `.kind` is read somewhere in the file.** The identifier comes off
 *    the `instanceof` expression's left side, so no list of names like `error` or `err` is written
 *    down, and a bare `.kind` on something else never matches. That is the frozen guard's stated
 *    reason for refusing a loose `.kind` match: `.kind` is also how an AI content part says it is
 *    text rather than an image.
 * 4. **The file mentions `SAFE_FETCH_FAILURE_KINDS`**, which means it compiles something total over
 *    the whole vocabulary. A file that does cannot lose a kind silently, which is the failure every
 *    other form is a proxy for.
 *
 * The count stays a FLOOR and the frozen guard's own words for it still apply: a file with one
 * check and one decision satisfies it even when the class-check arm is the terminal one.
 */
export function judgeCallers(corpus) {
  const branch = kindBranchPattern()
  const violations = []
  for (const file of corpus) {
    const sourceFile = ts.createSourceFile(file.path, file.code, ts.ScriptTarget.Latest, true)
    let checks = 0
    const narrowedNames = new Set()
    const kindReadOn = new Set()

    const visit = (node) => {
      if (
        ts.isBinaryExpression(node) &&
        node.operatorToken.kind === ts.SyntaxKind.InstanceOfKeyword &&
        node.right.getText() === 'SafeFetchError'
      ) {
        checks += 1
        narrowedNames.add(node.left.getText())
      }
      if (ts.isPropertyAccessExpression(node) && node.name.text === 'kind') {
        kindReadOn.add(node.expression.getText())
      }
      ts.forEachChild(node, visit)
    }
    visit(sourceFile)

    // Form 4 acquits the file: something in it is total over the published vocabulary.
    if (checks === 0 || file.code.includes('SAFE_FETCH_FAILURE_KINDS')) continue

    const narrowedKindReads = [...narrowedNames].filter((name) => kindReadOn.has(name)).length
    const decisions =
      count(file.code, PREDICATE_CALL) + count(file.code, branch) + narrowedKindReads
    if (decisions < checks) {
      violations.push(
        `rule 3: ${file.path} checks \`instanceof SafeFetchError\` ${checks} time(s) and makes ` +
          `${decisions} decision(s) with isPinRefusal, a kind branch or a read of the narrowed ` +
          `value's own kind, so at least one arm acts on the class alone and cannot tell a refusal ` +
          `from an outage.`
      )
    }
  }
  return violations
}

/** Rule 4: a corpus that reaches no package, or a seam walk that found nothing, is a violation. */
export function judgeReach(corpus, seam, mustReach) {
  const violations = []
  if (corpus.length === 0) {
    violations.push(
      'rule 4: the caller corpus is empty, so rule 3 judged nothing. A broken `git ls-files` or a ' +
        'changed filter reads exactly like a clean repository.'
    )
  }
  const reached = new Set(corpus.map((f) => f.path.split('/').slice(0, 2).join('/')))
  for (const pkg of mustReach) {
    if (!reached.has(pkg)) {
      violations.push(
        `rule 4: the corpus does not reach ${pkg}, which imports this class, so the rule has stopped ` +
          `reading the package the mistake lives in.`
      )
    }
  }
  if (seam.handouts === 0) {
    violations.push(
      'rule 4: no `reject(...)` or `controller.error(...)` was found in the seam, so rule 1 judged ' +
        'nothing. The handout spelling moved and this gate did not notice.'
    )
  }
  if (seam.dials === 0) {
    violations.push(
      'rule 4: no call to the global `fetch` was found in the seam, so rule 2 judged nothing. The ' +
        'two non-pinned modes reach the network some other way now, or they are gone.'
    )
  }
  return violations
}

export function judge({ seamSource, signalsSource = '', corpus, mustReach }) {
  const seam = judgeSeam(seamSource, signalsSource)
  return {
    seam,
    violations: [
      ...seam.violations,
      ...judgeCallers(corpus),
      ...judgeReach(corpus, seam, mustReach),
    ],
  }
}

/**
 * Every tracked `.ts` that mentions the class, minus the places where `instanceof` is the point.
 *
 * No pathspec glob: `git ls-files 'packages/**' + '/*.ts'` silently drops depth-1 files, which is
 * how a previous corpus came to be missing `routes.ts` and `index.ts`. Ask for everything and
 * filter here, which is also `check-corpus-pathspecs.mjs`'s own rule.
 */
export function realCorpus() {
  const tracked = execFileSync('git', ['ls-files', '-z'], { cwd: ROOT, encoding: 'utf8' })
    .split('\0')
    .filter(Boolean)
    .filter((p) => p.endsWith('.ts'))
    .filter((p) => !p.includes('/build/'))
    // A spec's job may legitimately be to construct one and assert on the class.
    .filter((p) => !/(^|\/)tests?\//.test(p) && !p.endsWith('.spec.ts'))
    // The definition site: `isPinRefusal` itself is the one place `instanceof` IS the decision.
    .filter((p) => p !== SEAM_MODULE)

  const files = []
  for (const path of tracked) {
    const raw = readFileSync(join(ROOT, path), 'utf8')
    if (!raw.includes('SafeFetchError') && !raw.includes('isPinRefusal')) continue
    files.push({ path, code: stripComments(raw) })
  }
  return files
}

/**
 * The packages whose source imports this class today, held so the corpus cannot stop reaching them.
 *
 * IT IS ONE PACKAGE AND NOT TWO, which is a measurement rather than an omission. Sol's only mention
 * of `SafeFetchError` in `src` is the seam itself, which the corpus excludes by construction
 * because that is the one file where `instanceof` IS the decision. So listing `packages/sol` here
 * would require a file that does not exist and the rule would be red for ever on a true statement,
 * which is how an anti-inert rule gets deleted. Rules 1, 2, 4 and 5 are what read sol, and they
 * read the one file in it that matters.
 */
export const MUST_REACH = ['packages/ai']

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

  const cleanSeam = [
    "export const SAFE_FETCH_FAILURE_KINDS = ['refused', 'transient', 'tls', 'aborted', 'too-large'] as const",
    'async function classifiedFetch(url, init) {',
    '  try {',
    '    return await fetch(url, init)',
    '  } catch (error) {',
    '    throw asSafeFetchError(error, url)',
    '  }',
    '}',
    'function dial(url) {',
    '  return new Promise((resolve, reject) => {',
    "    res.on('error', (err) => reject(asSafeFetchError(err, url)))",
    "    reject(new SafeFetchError('code', 'message', 'refused'))",
    '  })',
    '}',
    'function attribute(reason) {',
    '  return reason instanceof RequestDisconnected ? 1 : 2',
    '}',
    'function wrap(response) {',
    "  controller.error(new SafeFetchError('code', 'message', 'too-large'))",
    '}',
  ].join('\n')

  // EGR-04's half of the fixture: the tag, the seam that aborts with it, and the reader.
  const cleanSignals = [
    'export class RequestDisconnected extends Error {',
    "  readonly abortReason = 'client-disconnect' as const",
    '}',
    'export function onRequestDisconnect(ctx) {',
    '  const onClose = () => {',
    '    if (!res.writableEnded) controller.abort(new RequestDisconnected())',
    '  }',
    '}',
  ].join('\n')

  const base = {
    seamSource: cleanSeam,
    signalsSource: cleanSignals,
    corpus: [
      { path: 'packages/sol/src/x.ts', code: 'if (e instanceof SafeFetchError) isPinRefusal(e)' },
      { path: 'packages/ai/src/y.ts', code: "if (e instanceof SafeFetchError && e.kind === 'tls') {}" },
    ],
    mustReach: MUST_REACH,
  }
  const red = (patch, needle) =>
    judge({ ...base, ...patch }).violations.some((v) => v.includes(needle))
  const green = (patch) => judge({ ...base, ...patch }).violations.length === 0

  say('the clean fixture is green', green({}))

  // RULE 1, which is F97's own shape: the bare reject the pinned path used to carry.
  say(
    "F97's first half: `res.on('error', reject)` is red",
    red({ seamSource: cleanSeam.replace("(err) => reject(asSafeFetchError(err, url))", 'reject') }, 'rule 1')
  )
  say(
    'a reject handed the raw error is red',
    red({ seamSource: cleanSeam.replace('reject(asSafeFetchError(err, url))', 'reject(err)') }, 'rule 1')
  )
  say(
    'a reject handed a foreign error class is red',
    red(
      { seamSource: cleanSeam.replace('reject(asSafeFetchError(err, url))', "reject(new TypeError('x'))") },
      'rule 1'
    )
  )
  say(
    'a reject with no argument at all is red',
    red({ seamSource: cleanSeam.replace('reject(asSafeFetchError(err, url))', 'reject()') }, 'rule 1')
  )
  say(
    'a stream errored with a raw error is red',
    red(
      {
        seamSource: cleanSeam.replace(
          "controller.error(new SafeFetchError('code', 'message', 'too-large'))",
          'controller.error(err)'
        ),
      },
      'rule 1'
    )
  )
  say(
    'the message names the line and the spelling, so a reader does not have to search',
    judge({
      ...base,
      seamSource: cleanSeam.replace('reject(asSafeFetchError(err, url))', 'reject(err)'),
    }).violations.some((v) => v.includes(`${SEAM_MODULE}:`) && v.includes('reject')),
  )

  say(
    'a promise continuation handed a bare reject is red too',
    red({ seamSource: cleanSeam + '\nfunction p(x) { return x.catch(reject) }\n' }, 'rule 1')
  )
  // THE NULL ARM FOR RULE 1b, AND IT IS THE ONE THIS MODULE DEPENDS ON. `classifiedDial` hands
  // `reject` to the executor it was given, which is a function in this same file whose own handouts
  // rule 1 judges. A rule that flagged every bare `reject` argument would have gone red on the
  // repair, which is the mistake `check-ai-entrykey-no-joiner.mjs` made in D9 from the other side.
  say(
    'handing reject to a local function is not a wiring violation',
    green({ seamSource: cleanSeam + '\nfunction outer(dial) { dial(resolve, reject) }\n' })
  )

  // RULE 2, which is F38's own shape: the global fetch called outside the one helper.
  say(
    "F38's shape: a bare `fetch` outside the helper is red",
    red(
      {
        seamSource:
          cleanSeam + '\nasync function trustedHostFetch(url, opts) {\n  return fetch(url, opts)\n}',
      },
      'rule 2'
    )
  )
  say(
    'the rule 2 message names the function that dials',
    judge({
      ...base,
      seamSource:
        cleanSeam + '\nasync function loopbackFetch(url, opts) {\n  return fetch(url, opts)\n}',
    }).violations.some((v) => v.includes('loopbackFetch')),
  )
  say(
    'a fetch at the module top level is red and says so',
    judge({
      ...base,
      seamSource: cleanSeam + '\nconst warm = fetch(url)\n',
    }).violations.some((v) => v.includes('module top level')),
  )
  say(
    'an arrow-bound helper counts as its variable name, so a refactor to `const` is not a hole',
    judge({
      ...base,
      seamSource: cleanSeam.replace(
        'async function classifiedFetch(url, init) {',
        'const classifiedFetch = async (url, init) => {'
      ),
    }).violations.length === 0,
  )
  // A method named `fetch` on a double is NOT the global fetch, which a text scan cannot tell.
  say(
    'a `deps.fetch(...)` call is not the global fetch and is not rule 2 material',
    green({ seamSource: cleanSeam + '\nfunction viaDeps(d) { return d.fetch(url) }\n' })
  )

  // RULE 3, carried from the frozen guard with its vocabulary widened.
  say(
    'a caller that checks the class and decides nothing is red',
    red(
      { corpus: [...base.corpus, { path: 'packages/ai/src/z.ts', code: 'if (e instanceof SafeFetchError) fatal()' }] },
      'rule 3'
    )
  )
  say(
    'a caller that branches on too-large is making a decision',
    green({
      corpus: [
        ...base.corpus,
        { path: 'packages/ai/src/z.ts', code: "if (e instanceof SafeFetchError && e.kind === 'too-large') {}" },
      ],
    })
  )
  say(
    'a `case` label over a kind counts as a decision',
    green({
      corpus: [
        ...base.corpus,
        { path: 'packages/ai/src/z.ts', code: "if (e instanceof SafeFetchError) switch (e.kind) { case 'tls': }" },
      ],
    })
  )
  say(
    'two class checks against one decision is red, because the count is the rule',
    red(
      {
        corpus: [
          {
            path: 'packages/sol/src/x.ts',
            code: 'if (e instanceof SafeFetchError) isPinRefusal(e)\nif (f instanceof SafeFetchError) fatal()',
          },
          ...base.corpus.slice(1),
        ],
      },
      'rule 3'
    )
  )
  say(
    'a file that never mentions the class is not judged',
    green({ corpus: [...base.corpus, { path: 'packages/sol/src/q.ts', code: 'export const x = 1' }] })
  )
  // FORM 3, which is the satellite's real shape: narrow, then read the narrowed value's own kind.
  say(
    'narrowing and reading the narrowed value own kind is a decision',
    green({
      corpus: [
        ...base.corpus,
        {
          path: 'packages/ai/src/z.ts',
          code: 'if (error instanceof SafeFetchError) { throw new X(MESSAGES[error.kind]) }',
        },
      ],
    })
  )
  // AND WHAT MAKES FORM 3 DERIVED RATHER THAN LOOSE: a `.kind` read on something else is not it.
  say(
    "a `.kind` read on a DIFFERENT value does not acquit the class check",
    red(
      {
        corpus: [
          ...base.corpus,
          {
            path: 'packages/ai/src/z.ts',
            code: "if (error instanceof SafeFetchError) { fatal(part.kind === 'image') }",
          },
        ],
      },
      'rule 3'
    )
  )
  // FORM 4: a file total over the published vocabulary cannot lose a kind, so it is acquitted.
  say(
    'a file that compiles something total over the kind array is acquitted',
    green({
      corpus: [
        ...base.corpus,
        {
          path: 'packages/ai/src/z.ts',
          code:
            'const M: Record<(typeof SAFE_FETCH_FAILURE_KINDS)[number], string> = {}\n' +
            'if (error instanceof SafeFetchError) fatal()',
        },
      ],
    })
  )

  // RULE 4, both halves.
  say('an empty corpus is red', red({ corpus: [] }, 'rule 4'))
  say(
    'a corpus that stops reaching the satellite is red',
    red({ corpus: [base.corpus[0]] }, 'packages/ai')
  )
  say(
    'a seam with no handouts is red',
    red({ seamSource: "export const SAFE_FETCH_FAILURE_KINDS = ['refused', 'transient', 'tls', 'aborted', 'too-large'] as const\nasync function classifiedFetch(u, i) { return await fetch(u, i) }" }, 'rule 4')
  )
  say(
    'a seam with no dial is red',
    red(
      { seamSource: cleanSeam.replace('return await fetch(url, init)', 'return await deps.go(url, init)') },
      'no call to the global `fetch`'
    )
  )

  // RULE 5, the drift this guard would otherwise hide.
  say(
    'a sixth kind in the seam and not in this guard is red',
    red(
      {
        seamSource: cleanSeam.replace(
          "'too-large'] as const",
          "'too-large', 'server-said-no'] as const"
        ),
      },
      'rule 5'
    )
  )
  say(
    'a kind this guard lists and the seam has dropped is red',
    red({ seamSource: cleanSeam.replace("'tls', ", '') }, 'rule 5')
  )
  say(
    'a seam with no kind array at all is red rather than silently unmatched',
    red({ seamSource: 'function classifiedFetch(u, i) { return fetch(u, i) }\nreject(new SafeFetchError())' }, 'rule 5')
  )

  // RULE 6, EGR-04's attribution. The first mutant is the state the seam actually shipped in.
  say(
    "the disconnect aborting with a bare Error is red, which is the spelling that was there",
    red(
      {
        signalsSource: cleanSignals.replace(
          'new RequestDisconnected()',
          "new Error('client_disconnect')"
        ),
      },
      'never aborts with it'
    )
  )
  say(
    'a seam that never reads the tag is red, because every disconnect becomes the caller signal',
    red(
      {
        seamSource: cleanSeam
          .split('\n')
          .filter((line) => !line.includes('instanceof RequestDisconnected'))
          .join('\n'),
      },
      'never asks'
    )
  )
  say(
    'a tag that is not a class is red',
    red(
      { signalsSource: cleanSignals.replace('class RequestDisconnected extends Error', 'const RequestDisconnected = 1') },
      'does not declare'
    )
  )
  say(
    'attributing from a message is red in the seam',
    red(
      { seamSource: `${base.seamSource}\nif (err.message === 'client_disconnect') return 1\n` },
      'rule 6'
    )
  )
  say(
    'attributing from a message is red in the cancellation module too',
    red(
      { signalsSource: `${cleanSignals}\nconst d = reason.message === 'client_disconnect'\n` },
      'compares a `.message`'
    )
  )
  say(
    'a message that is merely BUILT is not a comparison',
    green({ seamSource: `${base.seamSource}\nconst m = err.message + ' extra'\n` })
  )
  say(
    'rule 6 is silent when there is no cancellation module to read, so a partial tree is not red',
    green({ signalsSource: '' })
  )

  // Comments are prose about the rule and never a use of it.
  say(
    'prose naming `instanceof SafeFetchError` in a comment is not a class check',
    green({
      corpus: [
        ...base.corpus,
        {
          path: 'packages/sol/src/doc.ts',
          code: stripComments('// never write instanceof SafeFetchError here\nexport const x = 1'),
        },
      ],
    })
  )

  // THE LAST CASES ARE THE REAL PACKAGE, because a suite over fixtures proves the judgement is
  // consistent and never that it is about this repository.
  const seamPath = join(ROOT, SEAM_MODULE)
  if (!existsSync(seamPath)) {
    say('the real seam is present', false)
  } else {
    const real = judge({
      seamSource: readFileSync(seamPath, 'utf8'),
      signalsSource: readFileSync(join(ROOT, SIGNALS_MODULE), 'utf8'),
      corpus: realCorpus(),
      mustReach: MUST_REACH,
    })
    say(
      `the real workspace is clean (${real.violations.join(' | ') || 'no violations'})`,
      real.violations.length === 0
    )
    say(
      `the real seam derivation is not empty (${real.seam.handouts} handout(s), ${real.seam.dials} dial(s))`,
      real.seam.handouts > 0 && real.seam.dials > 0
    )
  }

  console.log(`check-safe-fetch-classification --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-safe-fetch-classification: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const seamPath = join(ROOT, SEAM_MODULE)
  for (const required of [SEAM_MODULE, SIGNALS_MODULE]) {
    if (!existsSync(join(ROOT, required))) {
      console.error(
        `check-safe-fetch-classification: refusing, ${required} is missing, so there is nothing to judge`
      )
      process.exit(2)
    }
  }

  const result = judge({
    seamSource: readFileSync(seamPath, 'utf8'),
    signalsSource: readFileSync(join(ROOT, SIGNALS_MODULE), 'utf8'),
    corpus: realCorpus(),
    mustReach: MUST_REACH,
  })
  const corpusSize = realCorpus().length
  console.log(
    `check-safe-fetch-classification: ${result.seam.handouts} handout(s) and ${result.seam.dials} dial(s) ` +
      `in ${SEAM_MODULE}, ${result.seam.declaredKinds.length} published kind(s), ${corpusSize} caller file(s)`
  )
  for (const violation of result.violations) console.error(`VIOLATION  ${violation}`)
  if (result.violations.length > 0) {
    console.error(`check-safe-fetch-classification: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-safe-fetch-classification: every route out of the seam throws the class, and no caller acts on it alone'
  )
}
