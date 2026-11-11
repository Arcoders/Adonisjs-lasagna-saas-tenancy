#!/usr/bin/env node
/**
 * EGR-01's scan: a response body is read through `readBounded` and not through `Response`'s own
 * buffering methods.
 *
 * WHAT IT IS FOR, after the correction that changed the rest of the invariant. EGR-01 originally put
 * the ceiling in a caller-side helper and said this scan "is what makes the parameter unavoidable,
 * since the response object is a standard `Response` and its methods cannot be removed". The audit
 * of 2026-09-14's finding 27 moved the ceiling into the transport's data loop and made `maxBytes`
 * REQUIRED, so the compiler is now what makes it unavoidable, and this scan protects the second
 * layer instead. Saying which is which matters, because a scan described as the primary control and
 * acting as a backstop is how a weak mechanism gets read as a strong one.
 *
 * THE TWO THINGS IT STILL BUYS, stated narrowly.
 *   1. A caller's own bound can be TIGHTER than the call's. The transport counts against the
 *      `maxBytes` of the dial; a reader that buffers has a number of its own, and `.json()` takes
 *      no number at all, so a site that reads that way has silently adopted the transport's.
 *   2. `readBounded` would otherwise be a helper nobody calls, which is `01-diagnosis.md`'s R4
 *      shape: resolved, documented and read by nobody. A scan that keeps the second layer in use is
 *      what stops it becoming decoration that everybody cites and nothing runs.
 *
 * WHAT IT CANNOT TELL, in the words this repository asks for. It judges the CALL and not the data
 * flow: a `.json()` on a response that never came from `safeFetch`, say one a host handed in, is
 * refused too, and a buffered read reached through an alias this scan cannot follow is admitted.
 * Following the flow needs the type checker and a whole-program build; the ledger below is what
 * keeps the false positives answerable, and the honest bound is that a NEW buffered read is red.
 * That is the same bargain `check-no-raw-transaction.mjs` struck on its own seam, where 35 call
 * sites against 3 made its ledger nearly all declaration.
 *
 * IT READS THE PARSE TREE AND NEVER A GREP, and this file is the reason: the docblocks of
 * `safe_fetch.ts` and of this gate both name all three methods in prose, so a text match reports
 * its own explanation. `check-backoffice-sweeps.mjs` rule 4 is where that lesson is written down.
 *
 * Run:   node scripts/check-bounded-reads.mjs
 * Suite: node scripts/check-bounded-reads.mjs --self-test
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import process from 'node:process'
import ts from 'typescript'

const ROOT = resolve(import.meta.dirname, '..')
const PACKAGES = 'packages'

/** The three ways a `Response` buffers its whole body with no number from the caller. */
export const BUFFERING_METHODS = ['arrayBuffer', 'text', 'json']

/**
 * The module that IS the second layer, which may of course buffer.
 *
 * It is one path and not a pattern, because the whole point of the helper is that there is one of
 * it: a second module admitted here would be a second answer to "how do I read a body", which is
 * the state the helper exists to end.
 */
export const HELPER_MODULE = 'packages/sol/src/egress/safe_fetch.ts'

/**
 * Buffered reads that stay, each with the reason it is not a ceiling anybody can move.
 *
 * Held in BOTH directions by rule 3, so a declaration whose call has since gone is red too and the
 * list can only shrink. A row here is not a loophole: it is a sentence somebody had to write about
 * a specific line, and `check-isthmus-pillar.mjs`'s own docblock says what that kind of row is and
 * is not worth.
 */
export const DECLARED_BUFFERED_READS = {
  // Empty on purpose, and the emptiness is the measurement. On the day this gate landed there was
  // exactly ONE buffered read of a `safeFetch` response in the workspace, in the OpenAI-compatible
  // embedding provider, and it is the site `FIXORDER.md` names when it says the buffered path
  // "leaves OpenAICompatibleEmbeddingProvider.embed OOMing on a 2 GB 200". It was converted to
  // `readBounded` in the same commit rather than declared, because a ledger whose first row is the
  // defect the gate was built for is a gate that has conceded before it started.
}

/** One spelling for a path, so a row and a walked path compare on Windows too. */
const norm = (p) => String(p).split('\\').join('/')

/**
 * Every buffering call in a source, as `{ method, line }`, off the parse tree.
 *
 * It matches a member call whose property name is one of the three, which is deliberately wider
 * than "on a Response": the type is not available without a program, and a scan that guessed would
 * be a scan whose failures are arguments. `JSON.parse(...)` is NOT a hit, because it takes a string
 * somebody already bounded, which is exactly what `readBounded` returns.
 */
export function bufferingCalls(source, fileName = 'x.ts') {
  const file = ts.createSourceFile(fileName, source, ts.ScriptTarget.ESNext, true)
  const hits = []
  const visit = (node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isPropertyAccessExpression(node.expression) &&
      ts.isIdentifier(node.expression.name) &&
      BUFFERING_METHODS.includes(node.expression.name.text) &&
      node.arguments.length === 0
    ) {
      // `collector.text()` and `buffer.text()` are not responses, and neither is any zero-argument
      // method that happens to share a name. What distinguishes a response read is the RECEIVER,
      // and the one thing this scan can see about a receiver without a program is its spelling, so
      // the rule is narrowed to the receivers this workspace actually fetches into.
      const receiver = node.expression.expression
      const name = ts.isIdentifier(receiver)
        ? receiver.text
        : ts.isPropertyAccessExpression(receiver) && ts.isIdentifier(receiver.name)
          ? receiver.name.text
          : undefined
      if (name !== undefined && /^(res|response|resp)$/i.test(name)) {
        hits.push({
          method: node.expression.name.text,
          line: file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1,
        })
      }
    }
    ts.forEachChild(node, visit)
  }
  ts.forEachChild(file, visit)
  return hits
}

/** Every `.ts` under a directory, walked rather than listed. */
function walk(dir, out = []) {
  if (!existsSync(dir)) return out
  for (const name of readdirSync(dir)) {
    const at = join(dir, name)
    if (statSync(at).isDirectory()) {
      if (name === 'build' || name === 'node_modules') continue
      walk(at, out)
    } else if (name.endsWith('.ts')) out.push(at)
  }
  return out
}

// @sol-invariant EGR-01 scan
/** The judgement, over an injected map of path to source so the suite drives the real rules. */
export function judge(sources, declared = DECLARED_BUFFERED_READS, helper = HELPER_MODULE) {
  const violations = []
  const found = new Map()

  for (const [path, source] of sources) {
    if (norm(path) === norm(helper)) continue
    for (const hit of bufferingCalls(source, path)) {
      const key = `${norm(path)}:${hit.line}`
      found.set(key, hit)
      if (!Object.hasOwn(declared, key)) {
        violations.push(
          `${key}  buffers a response with .${hit.method}(), which takes no ceiling from the caller. Read it through readBounded(response, maxBytes), or declare this line in DECLARED_BUFFERED_READS with the reason it is not a ceiling anybody can move`
        )
      }
    }
  }

  // Rule 3's other direction: a declaration whose call has gone.
  for (const key of Object.keys(declared)) {
    if (!found.has(key)) {
      violations.push(
        `${key}  is declared in DECLARED_BUFFERED_READS and there is no buffering call there any more. The read went and the row stayed, so delete the row`
      )
    }
  }

  return { violations, reads: found.size, declared: Object.keys(declared).length }
}
// @sol-invariant-end EGR-01

/** Every workspace source the rule is about: production code, never tests. */
function readSources() {
  const out = new Map()
  const base = join(ROOT, PACKAGES)
  if (!existsSync(base)) return out
  for (const pkg of readdirSync(base)) {
    for (const sub of ['src', 'providers']) {
      for (const abs of walk(join(base, pkg, sub))) {
        out.set(norm(relative(ROOT, abs)), readFileSync(abs, 'utf8'))
      }
    }
  }
  return out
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
  const one = (source) => new Map([['packages/p/src/a.ts', source]])
  const red = (sources, needle, declared = {}) =>
    judge(sources, declared).violations.some((v) => v.includes(needle))

  for (const method of BUFFERING_METHODS) {
    say(
      `a .${method}() on a response is refused`,
      red(one(`const x = await res.${method}()`), `.${method}()`)
    )
  }
  say(
    'a response spelled `response` is refused too',
    red(one('const x = await response.json()'), '.json()')
  )
  say(
    'a response reached through a property is refused',
    red(one('const x = await this.res.json()'), '.json()')
  )
  say(
    'the receiver is matched case-insensitively',
    red(one('const x = await Response.json()'), '.json()')
  )

  say(
    'a receiver that is not a response is NOT refused, which is the false positive that matters',
    judge(one('const x = collector.text()')).violations.length === 0
  )
  say(
    'JSON.parse of a bounded string is not a buffered read',
    judge(one("const x = JSON.parse(await readBounded(res, 10))")).violations.length === 0
  )
  say(
    'a readBounded call is not a buffered read',
    judge(one('const x = await readBounded(res, 10)')).violations.length === 0
  )
  say(
    'a method with arguments is not one of the three',
    judge(one("const x = res.text('utf8')")).violations.length === 0
  )
  say(
    'the method name in PROSE is not a call, which a grep would take',
    judge(one('// read it with res.json() one day\nconst x = 1')).violations.length === 0
  )
  say(
    'the method name in a STRING is not a call either',
    judge(one("const x = 'res.json()'")).violations.length === 0
  )

  say(
    'the helper module may buffer, because it IS the second layer',
    judge(new Map([[HELPER_MODULE, 'const x = await res.text()']])).violations.length === 0
  )
  say(
    'a declared line is admitted',
    judge(one('const x = await res.json()'), { 'packages/p/src/a.ts:1': {} }).violations.length === 0
  )
  say(
    'a declaration whose call has gone is red, so the list only shrinks',
    red(one('const x = 1'), 'The read went and the row stayed', { 'packages/p/src/a.ts:1': {} })
  )
  say(
    'the line number in the message is the call site',
    judge(one('const a = 1\nconst b = 2\nconst x = await res.json()')).violations[0].includes(':3')
  )

  // THE LAST CASE IS THE REAL WORKSPACE, because a suite over its own fixtures proves the
  // judgement is consistent and never that it is about this repository.
  const real = judge(readSources())
  say(`the real workspace is clean (${real.violations.join(' | ') || 'no violations'})`, real.violations.length === 0)

  console.log(`check-bounded-reads --self-test: ${cases} case(s), ${failures} failure(s)`)
  return failures === 0 ? 0 : 1
}

if (import.meta.main) {
  const [major, minor] = process.versions.node.split('.').map(Number)
  if (major < 24 || (major === 24 && minor < 2)) {
    console.error(
      `check-bounded-reads: node ${process.versions.node} does not have import.meta.main, so this guard would exit 0 having examined nothing. Needs >=24.2.0.`
    )
    process.exit(2)
  }

  if (process.argv.includes('--self-test')) process.exit(selfTest())

  const sources = readSources()
  if (sources.size === 0) {
    console.error(
      'check-bounded-reads: refusing, no workspace source was found under packages/*/{src,providers}, so there is nothing to judge'
    )
    process.exit(2)
  }
  const result = judge(sources)
  console.log(
    `packages: ${sources.size} production file(s) judged, ${result.reads} buffered read(s) found, ` +
      `${result.declared} declared, helper ${HELPER_MODULE}`
  )
  for (const violation of result.violations) console.error(`VIOLATION  ${violation}`)
  if (result.violations.length > 0) {
    console.error(`check-bounded-reads: ${result.violations.length} violation(s)`)
    process.exit(1)
  }
  console.log(
    'check-bounded-reads: every response body is read through readBounded, and every declared exception still has its call'
  )
}
